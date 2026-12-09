//! What a view shows and the query of its rows, for the window and `kioku mcp` alike, by the format spec's views
//! (section 7.5) and the body spec's view block:
//!
//! - **A view block** shows its saved view with the block's filters added, and its layout, sort, grouping, columns,
//!   sub-grouping, dragged order and widths replacing the view's where the block sets them; `group_by: none` turns
//!   grouping off, sub-groups too.
//! - **Layouts fill in** what a view leaves out: a board without `group_by` groups by its first `status` property,
//!   else its first `select`, and a view without `columns` shows as many properties as its layout does
//!   (`ViewType::default_columns`). Only a table calculates, and a `sub_group` shows only inside a `group_by`, by
//!   another property, in a layout that has sub-groups (`ViewType::sub_groups`).
//! - **The query** leaves out a condition without a value yet, which hides nothing, and the filters, sorts and
//!   calculations of properties the database no longer has; a dragged order orders the rows its sorts tie.

use crate::modules::database::definition::{
    Database, DatabaseProperty, DatabaseView, FilterGroup, GroupSort, PropertyType, ViewFilter,
    ViewFilterNode, ViewGroupBy,
};
use crate::modules::database::query::{
    Calculation, Filter, FilterNode, FilterOp, GroupBy, RowQuery, Sort,
};
use crate::modules::database::view_blocks::BlockView;
use kioku_format::views::ViewType;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The title column's name in views, filters and sorts
pub const TITLE: &str = "Name";

/// A property as a view's rules read it: its name and type
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct ViewProperty {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: PropertyType,
}

/// What a view's rules read of its database: its own properties, the reverse sides other databases add, and its saved
/// views
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct ViewDatabase {
    pub properties: Vec<ViewProperty>,
    pub reverse: Vec<ViewProperty>,
    pub views: Vec<DatabaseView>,
}

impl From<&Database> for ViewDatabase {
    fn from(database: &Database) -> ViewDatabase {
        let properties = |list: &[DatabaseProperty]| {
            return list
                .iter()
                .map(|p| ViewProperty {
                    name: p.name.clone(),
                    kind: p.kind,
                })
                .collect();
        };
        return ViewDatabase {
            properties: properties(&database.properties),
            reverse: properties(&database.reverse),
            views: database.views.clone(),
        };
    }
}

/// Which view to show
#[derive(Debug, Clone, PartialEq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum ViewSource {
    /// A saved view by name: every row without one, or with a name the database has no view of
    Saved { name: Option<String> },
    /// A view as the window shows it, with changes not written yet
    Shown { view: DatabaseView },
    /// One view of a ` ```kioku-view ` block, with the saved view it names
    Block { block: BlockView },
}

/// What a view shows: the view as its layout shows it, the properties it shows, and its rows' query
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct ViewQuery {
    /// The view with a block's settings over its saved view's, a board's grouping filled in, and without
    /// calculations where its layout has none
    pub view: DatabaseView,
    /// The properties it shows, in order: its `columns`, or the first its layout shows without them
    pub columns: Vec<String>,
    /// Its rows' query, from the first row and without a limit, which the caller sets
    pub query: RowQuery,
}

/// What `source` shows of the database at `folder`, see the module. `this` is the page showing it, which `$this`
/// means, `today` the person's day and `search` the words typed in the view's search.
pub fn view_query(
    folder: &str,
    database: &ViewDatabase,
    source: &ViewSource,
    this: Option<String>,
    today: Option<String>,
    search: Option<String>,
) -> ViewQuery {
    let view = layout_view(database, composed(database, source));
    let columns = shown_columns(database, &view);
    let query = row_query(folder, database, &view, this, today, search);
    return ViewQuery {
        view,
        columns,
        query,
    };
}

/// The view `source` names, a block's composed with its saved view
fn composed(database: &ViewDatabase, source: &ViewSource) -> DatabaseView {
    let saved = |name: Option<&str>| {
        return name
            .and_then(|name| database.views.iter().find(|v| v.name == name))
            .cloned()
            .unwrap_or_else(DatabaseView::all);
    };
    return match source {
        ViewSource::Saved { name } => saved(name.as_deref()),
        ViewSource::Shown { view } => view.clone(),
        ViewSource::Block { block } => with_block(saved(block.view.as_deref()), block),
    };
}

/// `saved` with a block's settings: its filters added, and the rest replacing the view's where the block sets it
fn with_block(saved: DatabaseView, block: &BlockView) -> DatabaseView {
    let groups: Vec<FilterGroup> = saved
        .groups
        .iter()
        .flatten()
        .chain(block.groups.iter().flatten())
        .cloned()
        .collect();
    let widths = match &block.widths {
        Some(own) => Some(
            saved
                .widths
                .iter()
                .flatten()
                .chain(own)
                .map(|(name, width)| (name.clone(), *width))
                .collect(),
        ),
        None => saved.widths.clone(),
    };
    return DatabaseView {
        kind: block.kind.or(saved.kind),
        filters: saved
            .filters
            .iter()
            .chain(&block.filters)
            .cloned()
            .collect(),
        groups: (!groups.is_empty()).then_some(groups),
        sorts: block.sorts.clone().unwrap_or_else(|| saved.sorts.clone()),
        group_by: if block.is_ungrouped {
            None
        } else {
            block.group_by.clone().or_else(|| saved.group_by.clone())
        },
        sub_group: if block.is_ungrouped {
            None
        } else {
            block.sub_group.clone().or_else(|| saved.sub_group.clone())
        },
        columns: block.columns.clone().or_else(|| saved.columns.clone()),
        order: block.order.clone().or_else(|| saved.order.clone()),
        widths,
        ..saved
    };
}

/// `view` with what its layout fills in: a board's grouping by its first status, else select, property, and no
/// calculations where the layout has no foot
fn layout_view(database: &ViewDatabase, view: DatabaseView) -> DatabaseView {
    let layout = view.kind.unwrap_or(ViewType::Table);
    let mut view = view;
    if layout == ViewType::Board && view.group_by.is_none() {
        let first = [PropertyType::Status, PropertyType::Select]
            .iter()
            .find_map(|kind| all(database).find(|p| p.kind == *kind));
        view.group_by = first.map(|p| ViewGroupBy {
            property: p.name.clone(),
            hide_empty: None,
            hidden: None,
            sort: None,
            colors: None,
        });
    }
    // A sub-group shows only inside groups, by another property the database has
    let is_sub_grouped = match (&view.group_by, &view.sub_group) {
        (Some(group), Some(sub)) if layout.sub_groups() => {
            sub.property != group.property && property_type(database, &sub.property).is_some()
        }
        _ => false,
    };
    if !is_sub_grouped {
        view.sub_group = None;
    }
    // Whether empty groups hide, as the view says or else its layout does, so the window shows what it decided
    for group in [&mut view.group_by, &mut view.sub_group]
        .into_iter()
        .flatten()
    {
        group.hide_empty = Some(group.hides_empty(Some(layout)));
    }
    if !layout.calculates() {
        view.calculate = None;
    }
    return view;
}

/// The properties `view` shows, in order: its `columns` the database has, or the first its layout shows
fn shown_columns(database: &ViewDatabase, view: &DatabaseView) -> Vec<String> {
    if let Some(columns) = &view.columns {
        return columns
            .iter()
            .filter(|name| all(database).any(|p| &p.name == *name))
            .cloned()
            .collect();
    }
    let count = view
        .kind
        .unwrap_or(ViewType::Table)
        .default_columns()
        .unwrap_or(usize::MAX);
    return all(database).take(count).map(|p| p.name.clone()).collect();
}

/// The database's own properties, then the reverse sides other databases add
fn all(database: &ViewDatabase) -> impl Iterator<Item = &ViewProperty> {
    return database.properties.iter().chain(&database.reverse);
}

/// The query of `view`'s rows, see the module
fn row_query(
    folder: &str,
    database: &ViewDatabase,
    view: &DatabaseView,
    this: Option<String>,
    today: Option<String>,
    search: Option<String>,
) -> RowQuery {
    // A condition, sort or calculation of a property the database no longer has is left out. Reverse sides count as
    // its properties, so a view of the rows related to the page showing it filters by the side they don't store.
    let declared = |name: &str| name == TITLE || property_type(database, name).is_some();
    let mut filters: Vec<FilterNode> = view
        .filters
        .iter()
        .filter(|f| declared(&f.property))
        .filter_map(|f| condition(database, f))
        .collect();
    for group in view.groups.iter().flatten() {
        filters.push(group_node(database, group));
    }
    let sorts: Vec<Sort> = view
        .sorts
        .iter()
        .filter(|s| declared(&s.property))
        .map(|s| Sort {
            property: property(&s.property),
            descending: s.descending,
        })
        .collect();
    let grouping = |g: &ViewGroupBy| GroupBy {
        property: property(&g.property),
        hide_empty: g.hides_empty(view.kind),
        // In option order unless the view sorts its groups by their text
        descending: match g.sort {
            Some(GroupSort::Ascending) => Some(false),
            Some(GroupSort::Descending) => Some(true),
            _ => None,
        },
    };
    let group_by = view.group_by.as_ref().map(grouping);
    let sub_group = view.sub_group.as_ref().map(grouping);
    let calculate = view
        .calculate
        .iter()
        .flatten()
        .filter(|(name, _)| declared(name))
        .map(|(name, function)| Calculation {
            property: property(name),
            function: function.clone(),
        })
        .collect();
    // A dragged order is Notion's manual order: the rows' order while the view has no sort, and the order of rows its
    // sorts tie
    let order = view.order.clone().filter(|order| !order.is_empty());
    let search = search
        .map(|words| words.trim().to_string())
        .filter(|words| !words.is_empty());
    return RowQuery {
        folder: folder.to_string(),
        path: None,
        filters,
        sorts,
        group_by,
        sub_group,
        order,
        offset: 0,
        limit: 0,
        this,
        today,
        search,
        calculate,
    };
}

/// The index's name for a view's property: `None` for the title
fn property(name: &str) -> Option<String> {
    return (name != TITLE).then(|| name.to_string());
}

/// A property's type: the database's own, else that of the reverse side another database adds by its name
fn property_type(database: &ViewDatabase, name: &str) -> Option<PropertyType> {
    return all(database).find(|p| p.name == name).map(|p| p.kind);
}

fn group_node(database: &ViewDatabase, group: &FilterGroup) -> FilterNode {
    let nodes = |items: &[ViewFilterNode]| {
        return items
            .iter()
            .filter_map(|item| match item {
                ViewFilterNode::Group(group) => Some(group_node(database, group)),
                ViewFilterNode::Condition(filter) => condition(database, filter),
            })
            .collect();
    };
    return match group {
        FilterGroup::Any { any } => FilterNode::Any { any: nodes(any) },
        FilterGroup::All { all } => FilterNode::All { all: nodes(all) },
    };
}

/// A view's condition as the index runs it; `None` while it has no value yet, which hides nothing, as in Notion
fn condition(database: &ViewDatabase, filter: &ViewFilter) -> Option<FilterNode> {
    let value = match filter.op {
        FilterOp::IsEmpty | FilterOp::IsNotEmpty => Value::Null,
        _ => {
            let kind = property_type(database, &filter.property).unwrap_or(PropertyType::Text);
            filter_value(kind, &filter.value)?
        }
    };
    return Some(FilterNode::Condition(Filter {
        property: property(&filter.property),
        op: filter.op,
        value,
    }));
}

/// Whether a view's condition still waits for its value, like a filter just added in Notion, which hides nothing:
/// none, an empty text or an empty list
pub fn waits_for_value(value: &Value) -> bool {
    return match value {
        Value::Null => true,
        Value::String(text) => text.is_empty(),
        Value::Array(items) => items.is_empty(),
        _ => false,
    };
}

/// A condition's value as the index compares it, `None` while it waits for one (`waits_for_value`), also a list of
/// such values or a range missing an end. A number property's text reads as its number, and a checkbox's as checked
/// or not.
fn filter_value(kind: PropertyType, value: &Value) -> Option<Value> {
    if waits_for_value(value) {
        return None;
    }
    match value {
        Value::Array(items) => {
            let items: Vec<Value> = items
                .iter()
                .filter_map(|item| filter_value(kind, item))
                .filter(|item| !item.is_object())
                .collect();
            return (!items.is_empty()).then_some(Value::Array(items));
        }
        Value::Object(span) if span.contains_key("start") || span.contains_key("end") => {
            let end = |key: &str| {
                span.get(key)
                    .and_then(Value::as_str)
                    .filter(|d| !d.is_empty())
            };
            return (end("start").is_some() && end("end").is_some()).then(|| value.clone());
        }
        _ => {}
    }
    if kind == PropertyType::Checkbox {
        return Some(Value::Bool(
            value == &Value::Bool(true) || value.as_str() == Some("true"),
        ));
    }
    return match value {
        Value::Number(_) | Value::Bool(_) => Some(value.clone()),
        Value::String(text) if kind == PropertyType::Number => text
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite())
            .and_then(serde_json::Number::from_f64)
            .map(Value::Number),
        Value::String(_) => Some(value.clone()),
        other => Some(Value::String(other.to_string())),
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn database(properties: Value, views: Value) -> ViewDatabase {
        return serde_json::from_value(json!({
            "properties": properties,
            "reverse": [{ "name": "Notes", "type": "relation" }],
            "views": views,
        }))
        .unwrap();
    }

    fn books() -> ViewDatabase {
        return database(
            json!([
                { "name": "Status", "type": "select" },
                { "name": "Rating", "type": "number" },
                { "name": "Finished", "type": "date" },
                { "name": "Done", "type": "checkbox" },
                { "name": "Week", "type": "relation" },
            ]),
            json!([{
                "name": "Open",
                "filters": [{ "property": "Status", "op": "is", "value": "Open" }],
                "sorts": [{ "property": "Name", "descending": false }],
                "groupBy": { "property": "Status", "hideEmpty": false },
                "columns": ["Status"],
                "widths": { "Name": 280 },
            }]),
        );
    }

    fn shown(view: Value) -> ViewSource {
        return ViewSource::Shown {
            view: serde_json::from_value(view).unwrap(),
        };
    }

    fn block(block: Value) -> ViewSource {
        let mut fields =
            json!({ "database": "Books", "view": null, "filters": [], "isUngrouped": false });
        let own = block.as_object().unwrap().clone();
        fields.as_object_mut().unwrap().extend(own);
        return ViewSource::Block {
            block: serde_json::from_value(fields).unwrap(),
        };
    }

    fn shows(database: &ViewDatabase, source: ViewSource) -> ViewQuery {
        return view_query("Books", database, &source, None, None, None);
    }

    fn query(database: &ViewDatabase, source: ViewSource) -> Value {
        return serde_json::to_value(shows(database, source).query).unwrap();
    }

    #[test]
    fn a_grouping_that_doesnt_say_hides_empty_groups_as_its_layout_does() {
        let grouped = |kind: Value| {
            let view = shows(
                &books(),
                shown(
                    json!({ "name": "By status", "type": kind, "filters": [], "sorts": [],
                    "groupBy": { "property": "Status" } }),
                ),
            );
            let hides = view.view.group_by.and_then(|g| g.hide_empty);
            assert_eq!(view.query.group_by.map(|g| g.hide_empty), hides);
            return hides;
        };
        // A table's groups are sections, which hide while empty; a board's are its columns, which show
        assert_eq!(grouped(Value::Null), Some(true));
        assert_eq!(grouped(json!("list")), Some(true));
        assert_eq!(grouped(json!("board")), Some(false));
    }

    #[test]
    fn a_condition_without_a_value_and_a_removed_property_hide_nothing() {
        let q = query(
            &books(),
            shown(json!({
                "name": "Mixed",
                "filters": [
                    { "property": "Rating", "op": "above", "value": "3" },
                    { "property": "Status", "op": "is", "value": null },
                    { "property": "Status", "op": "is", "value": "" },
                    { "property": "Status", "op": "is", "value": [""] },
                    { "property": "Finished", "op": "between", "value": { "start": "2026-01-01", "end": "" } },
                    { "property": "Gone", "op": "is", "value": "x" },
                    { "property": "Name", "op": "contains", "value": "dune" },
                    { "property": "Done", "op": "is", "value": "true" },
                    { "property": "Finished", "op": "is_empty", "value": "ignored" },
                ],
                "sorts": [
                    { "property": "Status", "descending": false },
                    { "property": "Gone", "descending": false },
                    { "property": "Name", "descending": true },
                ],
            })),
        );
        assert_eq!(
            q["filters"],
            json!([
                { "property": "Rating", "op": "above", "value": 3.0 },
                { "property": null, "op": "contains", "value": "dune" },
                { "property": "Done", "op": "is", "value": true },
                { "property": "Finished", "op": "is_empty", "value": null },
            ])
        );
        assert_eq!(
            q["sorts"],
            json!([
                { "property": "Status", "descending": false },
                { "property": null, "descending": true },
            ])
        );
        assert_eq!(q["limit"], json!(0));
    }

    #[test]
    fn nested_groups_grouping_the_showing_page_and_the_day_reach_the_index() {
        let source = shown(json!({
            "name": "Inbox",
            "type": "list",
            "filters": [],
            "groups": [{ "any": [
                { "property": "Status", "op": "is_empty", "value": null },
                { "property": "Name", "op": "contains", "value": "<<" },
                { "property": "Status", "op": "is", "value": null },
                { "all": [{ "property": "Notes", "op": "contains", "value": "$this" }] },
            ] }],
            "sorts": [],
            "groupBy": { "property": "Status", "hideEmpty": true, "sort": "descending" },
        }));
        let answer = view_query(
            "Books",
            &books(),
            &source,
            Some("life-hub.md".into()),
            Some("2026-12-02".into()),
            Some("  dune ".into()),
        );
        let q = serde_json::to_value(answer.query).unwrap();
        assert_eq!(
            q["filters"],
            json!([{ "any": [
                { "property": "Status", "op": "is_empty", "value": null },
                { "property": null, "op": "contains", "value": "<<" },
                { "all": [{ "property": "Notes", "op": "contains", "value": "$this" }] },
            ] }])
        );
        assert_eq!(
            q["groupBy"],
            json!({ "property": "Status", "hideEmpty": true, "descending": true })
        );
        assert_eq!(q["this"], json!("life-hub.md"));
        assert_eq!(q["today"], json!("2026-12-02"));
        assert_eq!(q["search"], json!("dune"));
    }

    #[test]
    fn a_condition_sort_and_calculation_on_a_reverse_side_reach_the_index() {
        // Notes is the side another database stores, as a view of the rows related to the page showing it filters
        let source = block(json!({
            "filters": [{ "property": "Notes", "op": "contains", "value": "$this" }],
            "sorts": [{ "property": "Notes", "descending": true }],
        }));
        let answer = view_query(
            "Books",
            &books(),
            &source,
            Some("notes/reading-log.md".into()),
            None,
            None,
        );
        let q = serde_json::to_value(answer.query).unwrap();
        assert_eq!(
            q["filters"],
            json!([{ "property": "Notes", "op": "contains", "value": "$this" }])
        );
        assert_eq!(
            q["sorts"],
            json!([{ "property": "Notes", "descending": true }])
        );
        assert_eq!(q["this"], json!("notes/reading-log.md"));
        let counted = shown(json!({
            "name": "Counted", "filters": [], "sorts": [], "calculate": { "Notes": "count" },
        }));
        assert_eq!(
            query(&books(), counted)["calculate"],
            json!([{ "property": "Notes", "function": "count" }])
        );
    }

    #[test]
    fn a_dragged_order_orders_the_rows_and_then_the_ties_of_a_sort() {
        let board = json!({
            "name": "Pipeline", "type": "board", "filters": [], "sorts": [],
            "groupBy": { "property": "Status", "hideEmpty": false }, "order": ["Piranesi", "Dune"],
        });
        assert_eq!(
            query(&books(), shown(board.clone()))["order"],
            json!(["Piranesi", "Dune"])
        );
        // A sort comes first, and rows it ties keep the dragged order, as Notion's manual order breaks its ties
        let mut sorted = board;
        sorted["sorts"] = json!([{ "property": "Rating", "descending": true }]);
        let q = query(&books(), shown(sorted));
        assert_eq!(
            q["sorts"],
            json!([{ "property": "Rating", "descending": true }])
        );
        assert_eq!(q["order"], json!(["Piranesi", "Dune"]));
    }

    #[test]
    fn a_board_groups_by_its_first_status_else_its_first_select() {
        let board =
            || shown(json!({ "name": "Board", "type": "board", "filters": [], "sorts": [] }));
        let with = |properties: Value| database(properties, json!([]));
        let grouped = |db: &ViewDatabase| shows(db, board()).view.group_by.map(|g| g.property);
        let select = json!({ "name": "Kind", "type": "select" });
        let status = json!({ "name": "Stage", "type": "status" });
        assert_eq!(
            grouped(&with(json!([select.clone(), status]))),
            Some("Stage".into())
        );
        assert_eq!(grouped(&with(json!([select]))), Some("Kind".into()));
        assert_eq!(
            grouped(&with(json!([{ "name": "Note", "type": "text" }]))),
            None
        );
        // A grouping written in the view stays, and a table isn't grouped
        let written = shown(json!({
            "name": "Board", "type": "board", "filters": [], "sorts": [],
            "groupBy": { "property": "Rating", "hideEmpty": true },
        }));
        assert_eq!(
            shows(&books(), written).view.group_by.unwrap().property,
            "Rating"
        );
        let table = shown(json!({ "name": "Table", "filters": [], "sorts": [] }));
        assert_eq!(shows(&books(), table).view.group_by, None);
    }

    #[test]
    fn a_view_without_columns_shows_as_many_as_its_layout_and_only_a_table_calculates() {
        let view = |kind: &str| {
            return shown(json!({
                "name": "View", "type": kind, "filters": [], "sorts": [],
                "calculate": { "Rating": "sum", "Gone": "count" },
            }));
        };
        let table = shows(&books(), view("table"));
        // Every property, the reverse sides after the database's own
        assert_eq!(
            table.columns,
            ["Status", "Rating", "Finished", "Done", "Week", "Notes"]
        );
        assert_eq!(
            serde_json::to_value(&table.query).unwrap()["calculate"],
            json!([{ "property": "Rating", "function": "sum" }])
        );
        let list = shows(&books(), view("list"));
        assert_eq!(list.columns, ["Status", "Rating", "Finished"]);
        assert_eq!(list.view.calculate, None);
        assert!(list.query.calculate.is_empty());
        // A gallery's cards show their title only, as Notion's
        assert!(shows(&books(), view("gallery")).columns.is_empty());
        // Columns written in the view, without those the database no longer has
        let written = shown(json!({
            "name": "View", "type": "list", "filters": [], "sorts": [], "columns": ["Week", "Gone", "Status"],
        }));
        assert_eq!(shows(&books(), written).columns, ["Week", "Status"]);
    }

    #[test]
    fn a_saved_view_is_shown_by_its_name_and_every_row_without_one() {
        let open = shows(
            &books(),
            ViewSource::Saved {
                name: Some("Open".into()),
            },
        );
        assert_eq!(open.view.name, "Open");
        assert_eq!(open.columns, ["Status"]);
        let all = shows(&books(), ViewSource::Saved { name: None });
        assert_eq!(all.view, DatabaseView::all());
    }

    #[test]
    fn a_block_adds_its_filters_to_its_saved_views_and_replaces_the_rest_it_sets() {
        let own = shows(
            &books(),
            block(json!({
                "view": "Open",
                "filters": [{ "property": "Week", "op": "contains", "value": "$this" }],
            })),
        );
        assert_eq!(
            serde_json::to_value(&own.view.filters).unwrap(),
            json!([
                { "property": "Status", "op": "is", "value": "Open" },
                { "property": "Week", "op": "contains", "value": "$this" },
            ])
        );
        assert_eq!(own.view.sorts.len(), 1);
        assert_eq!(own.view.group_by.as_ref().unwrap().property, "Status");

        // Its sort, layout, grouping, columns, order and widths replace the saved view's
        let replaced = shows(
            &books(),
            block(json!({
                "view": "Open",
                "type": "board",
                "sorts": [{ "property": "Status", "descending": true }],
                "groupBy": { "property": "Rating", "hideEmpty": true },
                "columns": [],
                "order": ["Kiln", "Shed"],
                "widths": { "Status": 120 },
            })),
        );
        assert_eq!(replaced.view.kind, Some(ViewType::Board));
        assert!(replaced.view.sorts[0].descending);
        assert_eq!(replaced.view.group_by.unwrap().property, "Rating");
        assert_eq!(replaced.columns, Vec::<String>::new());
        assert_eq!(
            replaced.view.order,
            Some(vec!["Kiln".into(), "Shed".into()])
        );
        assert_eq!(
            replaced
                .view
                .widths
                .unwrap()
                .into_iter()
                .collect::<Vec<_>>(),
            [("Name".to_string(), 280), ("Status".to_string(), 120)]
        );

        // `group_by: none` turns the saved view's grouping off, and a block without a view shows every row
        let off = shows(
            &books(),
            block(json!({ "view": "Open", "isUngrouped": true })),
        );
        assert_eq!(off.view.group_by, None);
        assert_eq!(off.view.columns, Some(vec!["Status".into()]));
        let all = shows(&books(), block(json!({})));
        assert_eq!(all.view.name, "All");
        assert!(all.view.filters.is_empty());
    }
}
