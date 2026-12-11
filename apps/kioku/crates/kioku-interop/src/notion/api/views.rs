//! Notion's views as Kioku's: the layout, filters, sorts, grouping and shown properties, for a database's saved
//! views and for linked views in pages. What Kioku's views can't say is a `Note`: a YAML comment above the view, and
//! a line of the report, so nothing is lost silently.

use super::blocks::plain;
use super::schema::{group_named, group_options, is_status_option, Kind, Schema};
use chrono::NaiveDateTime;
use kioku_format::database::{self, GroupSort};
use kioku_format::dates::{RELATIVE_DAYS, WINDOWS};
use kioku_format::names::stem_of;
use kioku_format::order;
use kioku_format::views::{ViewType, THIS_PAGE};
use kioku_format::yaml::{Hash, Yaml};
use serde_json::Value;
use std::cmp::Ordering;

/// A string as YAML
fn text(value: &str) -> Yaml {
    Yaml::String(value.to_string())
}

/// A mapping of `entries` in their order
fn map(entries: &[(&str, Yaml)]) -> Yaml {
    Yaml::Hash(entries.iter().map(|(k, v)| (text(k), v.clone())).collect())
}

/// A JSON number as YAML
fn number(n: &serde_json::Number) -> Yaml {
    match n.as_i64() {
        Some(i) => Yaml::Integer(i),
        None => Yaml::Real(n.to_string()),
    }
}

/// A view in Kioku's form, with notes on what didn't fit
#[derive(Debug, Clone, Default)]
pub struct View {
    pub name: String,
    pub entries: Vec<(String, Yaml)>,
    pub notes: Vec<Note>,
}

impl View {
    /// The comments above the view
    fn comments(&self) -> impl Iterator<Item = &str> {
        self.notes.iter().filter_map(|n| n.comment.as_deref())
    }
}

/// Something of a view that isn't as it was in Notion
#[derive(Debug, Clone)]
pub struct Note {
    /// What the report counts it as, one of the sentences below
    pub kind: &'static str,
    /// What Notion had, for the comment above the view, where a person could set it again
    pub comment: Option<String>,
}

fn note(kind: &'static str, comment: impl Into<String>) -> Note {
    Note {
        kind,
        comment: Some(comment.into()),
    }
}

// What the report counts notes as, in the words of someone who knows Notion

const TIMELINE: &str = "Timelines, which Kioku shows as tables";
const CALENDAR: &str = "Calendars, which Kioku shows as tables";
const QUICK_FILTER: &str = "Quick filters, now filters of the view itself";
const FILTER: &str = "Filters Kioku doesn't have, left out";
const FILTER_PERSON: &str = "Filters on a person whose name no row shows, left out";
const FILTER_TIME: &str = "Filters on when rows were made or edited, left out";
const FILTER_PROPERTY: &str = "Filters on a property that wasn't imported, left out";
const FILTER_OR: &str =
    "\"Or\" filters with a condition left out, so the view shows fewer rows than in Notion";
const FILTER_STATUS: &str = "Filters on a status named as its group, read as the group";
const SORT: &str =
    "Sorts by when rows were made or edited, or by a property that wasn't imported, left out";
const GROUP: &str = "Groups by a property that wasn't imported, left out";
const GROUP_BY: &str =
    "Groups by a date's week, month or year, a text's first letter or a status's group, now by each value";
const GROUP_SORT: &str = "Groups in the reverse order of their statuses, now in their order";
const SUB_GROUP: &str = "Sub-groups in galleries, left out";
const CARD_PREVIEW: &str = "Card previews Kioku doesn't have, left out";
const CARD_FIT: &str = "Card previews showing the whole image, now cropped to the card";

/// Where a view shows: `this` names the page holding a linked view, for filters on relations to it (`$this`)
pub struct Scope<'a> {
    pub schema: &'a Schema,
    pub this: Option<&'a str>,
    /// A row as a relation filter naming it holds it: its full path without `.md`, as links name pages
    pub row_ref: &'a dyn Fn(&str) -> Option<String>,
    /// A person's name by their user id, for a filter on people, which Kioku keeps as names
    pub person_of: &'a dyn Fn(&str) -> Option<String>,
    /// The rows a view shows in Notion's order, by the view's id, `None` where Notion didn't answer them
    pub rows_of: &'a dyn Fn(&str) -> Option<Vec<Row<'a>>>,
}

/// A row a view shows, as its `order:` reads it
#[derive(Debug, Clone, Copy)]
pub struct Row<'a> {
    /// Its title's words, which orders rows before their paths do
    pub title: &'a str,
    /// Its path, whose file name `order:` names it by
    pub path: &'a str,
    /// When its `created:` says it was made, which orders rows before their titles do
    pub made: Option<NaiveDateTime>,
    /// Notion's values of its properties, by their names in Notion
    pub properties: &'a Value,
}

/// The layout Kioku shows a Notion view's `type` in, `None` for one it has no counterpart of, such as a form or a
/// chart. A timeline and a calendar stay what they are, and show as tables.
pub fn layout(notion_type: &str) -> Option<ViewType> {
    ViewType::parse(notion_type)
        .or_else(|| matches!(notion_type, "timeline" | "calendar").then_some(ViewType::Table))
}

/// The view, `None` for a layout Kioku has no counterpart of, such as a form or a chart
pub fn convert(view: &Value, scope: &Scope) -> Result<View, String> {
    let name = view["name"].as_str().unwrap_or("View").trim().to_string();
    let name = if name.is_empty() {
        "View".to_string()
    } else {
        name
    };
    let notion_type = view["type"].as_str().unwrap_or("table");
    let mut out = View {
        name,
        ..View::default()
    };
    // Notion names the layouts both have as Kioku does
    let Some(kind) = layout(notion_type) else {
        return Err(format!("{notion_type} views"));
    };
    let config = &view["configuration"];
    out.entries.push(("type".to_string(), text(notion_type)));
    if ViewType::parse(notion_type).is_none() {
        out.notes.push(Note {
            kind: match notion_type {
                "timeline" => TIMELINE,
                _ => CALENDAR,
            },
            comment: None,
        });
        // The properties its rows are placed by
        let dates = [
            ("date", "date_property_id"),
            ("end_date", "end_date_property_id"),
        ];
        for (key, notion_key) in dates {
            let property = config[notion_key]
                .as_str()
                .and_then(|id| scope.schema.view_name(id));
            if let Some(property) = property {
                out.entries.push((key.to_string(), text(&property)));
            }
        }
    }

    let mut filters = Vec::new();
    if !view["filter"].is_null() {
        filters.extend(filter_items(&view["filter"], scope, &mut out.notes));
    }
    // A quick filter with a condition filters the view like any other
    for (key, condition) in view["quick_filters"].as_object().into_iter().flatten() {
        if condition.as_object().is_some_and(|c| !c.is_empty()) {
            let mut condition = condition.clone();
            condition["property"] = Value::String(key.clone());
            let items = filter_items(&condition, scope, &mut out.notes);
            if !items.is_empty() {
                out.notes.push(Note {
                    kind: QUICK_FILTER,
                    comment: None,
                });
            }
            filters.extend(items);
        }
    }
    if !filters.is_empty() {
        out.entries
            .push(("filter".to_string(), Yaml::Array(filters)));
    }

    let mut sorts = Vec::new();
    // The Notion names of the properties Kioku's sorts sort by, in which rows they tie have equal values
    let mut sorted_by = Vec::new();
    // Whether a sort is only noted, so Kioku's order isn't Notion's whatever `order:` says
    let mut is_sort_noted = false;
    for sort in view["sorts"].as_array().into_iter().flatten() {
        let order = if sort["direction"] == "descending" {
            "descending"
        } else {
            "ascending"
        };
        let key = sort["property"]
            .as_str()
            .or_else(|| timestamp_property(sort, scope.schema));
        // Notion keeps a sort on a property since deleted, and ignores it
        if key.is_some_and(|key| scope.schema.find(key).is_none()) {
            continue;
        }
        match key.and_then(|key| Some((scope.schema.view_name(key)?, scope.schema.find(key)?))) {
            Some((property, prop)) => {
                sorts.push(map(&[
                    ("property", text(&property)),
                    ("order", text(order)),
                ]));
                sorted_by.push(prop.source.clone());
            }
            None => {
                out.notes
                    .push(note(SORT, format!("sorted by {}", describe(sort))));
                is_sort_noted = true;
            }
        }
    }
    if !sorts.is_empty() {
        out.entries.push(("sort".to_string(), Yaml::Array(sorts)));
    }

    // Notion's Group and Sub-group, Kioku's `group_by` and `sub_group`, which a gallery doesn't show
    let levels = [
        ("group_by", "group_by", "grouped"),
        ("sub_group", "sub_group_by", "sub-grouped"),
    ];
    for (key, notion_key, done) in levels {
        let group = &config[notion_key];
        if group.is_null() {
            continue;
        }
        let Some(property) = group["property_id"].as_str() else {
            out.notes.push(note(GROUP, format!("{done} in Notion")));
            continue;
        };
        if key == "sub_group" && !kind.sub_groups() {
            out.notes.push(note(
                SUB_GROUP,
                format!("{done} in Notion, which a {kind} here doesn't show"),
            ));
            continue;
        }
        let Some(property) = scope.schema.view_name(property) else {
            out.notes.push(note(
                GROUP,
                format!("{done} by a property that isn't imported"),
            ));
            continue;
        };
        let mut entries = vec![("property", text(&property))];
        // Written where Notion's differs from what the layout does without `hide_empty:`
        let hide_empty = group["hide_empty_groups"].as_bool() == Some(true);
        if hide_empty != kind.hides_empty_groups() {
            entries.push(("hide_empty", Yaml::Boolean(hide_empty)));
        }
        match group_sort(group) {
            Ok(Some(sort)) => entries.push(("sort", text(sort.name()))),
            Ok(None) => {}
            Err(comment) => out
                .notes
                .push(note(GROUP_SORT, format!("{done} {comment}"))),
        }
        out.entries.push((key.to_string(), map(&entries)));
        match group["group_by"].as_str() {
            Some("group") => out.notes.push(note(
                GROUP_BY,
                format!("{done} by status group, here by each status"),
            )),
            Some(by @ ("relative" | "day" | "week" | "month" | "year" | "alphabet_prefix")) => {
                out.notes.push(note(
                    GROUP_BY,
                    format!("{done} by {by}, here by each value"),
                ))
            }
            _ => {}
        }
    }

    // A timeline's table, beside its bars, shows its own properties, and only the title while Notion hides the
    // table or the view doesn't say, as a timeline's table shows by default. The API leaves out `show_table` and
    // `table_properties`, or the whole configuration, for a timeline whose table was never set.
    let properties = if notion_type == "timeline" {
        let table = &config["table_properties"];
        match config["show_table"].as_bool() != Some(false) && table.is_array() {
            true => Some(columns_of(table, scope)),
            false => Some(Vec::new()),
        }
    } else {
        let shown = &config["properties"];
        shown.as_array().map(|_| columns_of(shown, scope))
    };
    if let Some(properties) = properties {
        let shown = properties
            .iter()
            .filter(|c| !c.is_title)
            .map(|c| text(&c.name))
            .collect();
        out.entries
            .push(("columns".to_string(), Yaml::Array(shown)));
        if kind == ViewType::Table {
            table_settings(&properties, config, &mut out);
        }
    }
    match kind {
        ViewType::Gallery => gallery_settings(config, scope, &mut out),
        ViewType::Board => board_settings(config, &mut out),
        _ => {}
    }
    // With a sort Kioku can't say, a list would hold the rows in Notion's order on the day of the import and put rows
    // made since after them
    let rows = view["id"]
        .as_str()
        .filter(|_| !is_sort_noted)
        .and_then(|view| (scope.rows_of)(view))
        .unwrap_or_default();
    let order = manual_order(&rows, &sorted_by);
    if !order.is_empty() {
        let order = order.iter().map(|title| text(title)).collect();
        out.entries.push(("order".to_string(), Yaml::Array(order)));
    }
    Ok(out)
}

/// A grouping's `sort:`, where Notion's differs from the order Kioku's groups come in without one: options in their
/// order, other values from A to Z. Notion's status groups are `ascending` in the order of their options, as its new
/// boards are, so `Err` says what Notion had for those reversed, which Kioku doesn't have.
fn group_sort(group: &Value) -> Result<Option<GroupSort>, &'static str> {
    let sort = group["sort"]["type"].as_str().and_then(GroupSort::parse);
    match (group["type"].as_str(), sort) {
        (Some("status"), Some(GroupSort::Descending)) => Err("in the reverse order of its options"),
        (Some("select" | "multi_select"), Some(GroupSort::Ascending)) => {
            Ok(Some(GroupSort::Ascending))
        }
        (Some("status"), _) | (_, None | Some(GroupSort::Manual | GroupSort::Ascending)) => {
            Ok(None)
        }
        (_, Some(GroupSort::Descending)) => Ok(Some(GroupSort::Descending)),
    }
}

/// The property a sort by Notion's created or edited time sorts by: the database's own property of that Notion type,
/// whose values the import keeps as Notion's times
fn timestamp_property<'s>(sort: &Value, schema: &'s Schema) -> Option<&'s str> {
    let timestamp = sort["timestamp"].as_str()?;
    schema
        .props
        .iter()
        .find(|p| p.def["type"] == timestamp)
        .map(|p| p.id.as_str())
}

/// `order:` for the rows a view shows, given in Notion's order, as far as Kioku wouldn't order them so anyway. Rows
/// Kioku's sorts tie, the properties `sorted_by` names having equal values, come in `order:`'s order, and the rows it
/// doesn't name after them in the order they were made, by `created:`, then by title and path, a row without
/// `created:` last, as the import's version made it. So of each run of tied rows, every row of a view without sorts,
/// it lists the rows before those already in that order.
fn manual_order(rows: &[Row], sorted_by: &[String]) -> Vec<String> {
    let key = |row: &Row| -> Vec<Value> {
        sorted_by
            .iter()
            .map(|name| sort_value(&row.properties[name.as_str()]))
            .collect()
    };
    // Whether Kioku puts `a` before `b`, or either first, without `order:`
    let is_in_order = |a: &Row, b: &Row| {
        let made = |row: &Row| (row.made.is_none(), row.made);
        match made(a).cmp(&made(b)) {
            Ordering::Less => true,
            Ordering::Greater => false,
            Ordering::Equal => order::is_by_title(&[
                order::Child::new(a.path, a.title),
                order::Child::new(b.path, b.title),
            ]),
        }
    };
    let mut order: Vec<String> = Vec::new();
    let mut start = 0;
    while start < rows.len() {
        let run_key = key(&rows[start]);
        let end = rows[start..]
            .iter()
            .position(|row| key(row) != run_key)
            .map_or(rows.len(), |n| start + n);
        // Where the run's last stretch in Kioku's own order starts
        let mut in_order_from = end - 1;
        while in_order_from > start && is_in_order(&rows[in_order_from - 1], &rows[in_order_from]) {
            in_order_from -= 1;
        }
        for row in &rows[start..in_order_from] {
            order.push(stem_of(row.path).to_string());
        }
        start = end;
    }
    order
}

/// What a sort compares of a property's Notion value, the same for values it ties: a text's words, else the value
fn sort_value(property: &Value) -> Value {
    let kind = property["type"].as_str().unwrap_or_default();
    match kind {
        "title" | "rich_text" => Value::String(plain(&property[kind])),
        _ => property[kind].clone(),
    }
}

/// A shown column of a Notion view, by the name Kioku's view gives it
struct Column {
    name: String,
    is_title: bool,
    width: Option<i64>,
    wrap: Option<bool>,
}

/// The shown columns of a view's `properties`, in Notion's order, the title as `title`
fn columns_of(properties: &Value, scope: &Scope) -> Vec<Column> {
    properties
        .as_array()
        .into_iter()
        .flatten()
        .filter(|p| p["visible"].as_bool() != Some(false))
        .filter_map(|p| {
            let key = p["property_id"].as_str()?;
            let name = scope.schema.view_name(key)?;
            Some(Column {
                name,
                is_title: scope.schema.find(key)?.kind == Kind::Title,
                width: p["width"].as_i64(),
                wrap: p["wrap"].as_bool(),
            })
        })
        .collect()
}

/// A table's `wrap`, the columns whose text wraps, each by its own setting else the view's Wrap all columns,
/// `widths`, each column's width, `show_vertical_lines` where Notion's are hidden, and `frozen_columns` where more than
/// the title stay in place
fn table_settings(columns: &[Column], config: &Value, out: &mut View) {
    let wraps_all = config["wrap_cells"].as_bool() == Some(true);
    let wrap: Vec<Yaml> = columns
        .iter()
        .filter(|c| c.wrap.unwrap_or(wraps_all))
        .map(|c| text(&c.name))
        .collect();
    if !wrap.is_empty() {
        out.entries.push(("wrap".to_string(), Yaml::Array(wrap)));
    }
    let widths: Hash = columns
        .iter()
        .filter_map(|c| Some((text(&c.name), Yaml::Integer(c.width?))))
        .collect();
    if !widths.is_empty() {
        out.entries.push(("widths".to_string(), Yaml::Hash(widths)));
    }
    if config["show_vertical_lines"].as_bool() == Some(false) {
        let hidden = ("show_vertical_lines".to_string(), Yaml::Boolean(false));
        out.entries.push(hidden);
    }
    // The last frozen column, -1 in nearly every view, as none was frozen by hand: there as with the title frozen alone
    // Kioku's default stands, which keeps it in place
    if let Some(last) = config["frozen_column_index"].as_i64().filter(|n| *n > 0) {
        let frozen = ("frozen_columns".to_string(), Yaml::Integer(last + 1));
        out.entries.push(frozen);
    }
}

/// A board's cards have no picture in Kioku, where Notion's have one by its Card preview
fn board_settings(config: &Value, out: &mut View) {
    let cover = &config["cover"];
    if !cover.is_null() && cover["type"] != "none" {
        let comment = format!("card preview {}", describe(cover));
        out.notes.push(note(CARD_PREVIEW, comment));
    }
}

/// A gallery's `preview`, the picture on each card, and its `card_size`, Notion's Card preview and Card size, and
/// where its cards open
fn gallery_settings(config: &Value, scope: &Scope, out: &mut View) {
    // Notion's API doesn't answer a view's Open pages in, and a gallery opens its pages in the center peek unless it
    // was changed, where a table, board or list opens them in the side peek, Kioku's default
    out.entries.push(("open".to_string(), text("center_peek")));
    let cover = &config["cover"];
    // Notion's API leaves `cover` out of a gallery whose Card preview is None
    let preview = match cover["type"].as_str() {
        Some("page_cover") => Some("cover".to_string()),
        Some("page_content") => Some("content".to_string()),
        Some("none") => Some("none".to_string()),
        None if cover.is_null() => Some("none".to_string()),
        Some("property") => {
            let key = cover["property_id"].as_str().unwrap_or_default();
            match scope.schema.find(key).map(|p| &p.kind) {
                Some(Kind::Value(database::PropertyType::Files)) => scope.schema.view_name(key),
                _ => None,
            }
        }
        _ => None,
    };
    match preview {
        Some(preview) => out.entries.push(("preview".to_string(), text(&preview))),
        None => {
            let comment = format!("card preview {}", describe(cover));
            out.notes.push(note(CARD_PREVIEW, comment));
        }
    }
    // Notion's Fit image, whose other setting crops the picture, as Kioku does
    if config["cover_aspect"] == "contain" {
        out.notes
            .push(note(CARD_FIT, "card preview fits the whole image"));
    }
    // Medium is a gallery's size without `card_size`
    if let Some(size @ ("small" | "large")) = config["cover_size"].as_str() {
        out.entries.push(("card_size".to_string(), text(size)));
    }
}

fn describe(value: &Value) -> String {
    value.to_string()
}

/// A Notion filter as items of Kioku's `filter:` list, which rows must all match. A condition Kioku can't say is left
/// out and noted, also an alternative of an `or`, whose others stay: the view then shows fewer rows than Notion's
/// rather than every row, and the note says which alternative is missing.
fn filter_items(filter: &Value, scope: &Scope, notes: &mut Vec<Note>) -> Vec<Yaml> {
    if let Some(all) = filter["and"].as_array() {
        return all
            .iter()
            .flat_map(|f| filter_items(f, scope, notes))
            .collect();
    }
    if let Some(any) = filter["or"].as_array() {
        let mut items = Vec::new();
        let mut is_narrowed = false;
        for f in any {
            let inner = filter_items(f, scope, notes);
            match inner.len() {
                0 => is_narrowed = true,
                1 => items.extend(inner),
                _ => items.push(map(&[("all", Yaml::Array(inner))])),
            }
        }
        if items.is_empty() {
            return Vec::new();
        }
        if is_narrowed {
            notes.push(note(
                FILTER_OR,
                "one of an \"or\" filter's conditions is left out, so the view shows only the rows the others match",
            ));
        }
        return vec![map(&[("any", Yaml::Array(items))])];
    }
    condition(filter, scope, notes).into_iter().collect()
}

/// A Notion condition as Kioku's, `None` for one Kioku can't say, which is always noted with what Notion had
fn condition(filter: &Value, scope: &Scope, notes: &mut Vec<Note>) -> Option<Yaml> {
    let noted = notes.len();
    let read = read_condition(filter, scope, notes);
    if read.is_none() && notes.len() == noted {
        let comment = format!("filtered by {}", describe(filter));
        notes.push(note(FILTER, comment));
    }
    read
}

fn read_condition(filter: &Value, scope: &Scope, notes: &mut Vec<Note>) -> Option<Yaml> {
    if filter.get("timestamp").is_some() {
        let comment = format!("filtered by {}", describe(filter));
        notes.push(note(FILTER_TIME, comment));
        return None;
    }
    let key = filter["property"].as_str()?;
    let Some(prop) = scope.schema.find(key) else {
        let comment = format!(
            "filtered by a property it doesn't have: {}",
            describe(filter)
        );
        notes.push(note(FILTER_PROPERTY, comment));
        return None;
    };
    let Some(name) = scope.schema.view_name(key) else {
        let comment = format!("filtered by {}, which isn't imported", prop.source);
        notes.push(note(FILTER_PROPERTY, comment));
        return None;
    };
    let object = filter.as_object()?;
    let (kind, inner) = object.iter().find(|(k, _)| k.as_str() != "property")?;
    if kind == "rollup" {
        if let Some(linked) = rollup_of_pages(&name, &prop.kind, inner, scope) {
            return linked;
        }
    }
    // Formulas and rollups hold the condition one level down
    let inner = match kind.as_str() {
        "formula" | "rollup" => inner
            .as_object()
            .and_then(|o| o.values().next())
            .cloned()
            .unwrap_or(Value::Null),
        _ => inner.clone(),
    };
    let (op, value) = inner.as_object().and_then(|o| o.iter().next())?;
    // A view's filter can name several options at once: equal to any of them, or to none
    if let Some(values) = value.as_array() {
        let is_nested = matches!(kind.as_str(), "formula" | "rollup");
        let group = match op.as_str() {
            "equals" | "contains" if !is_nested => "any",
            "does_not_equal" | "does_not_contain" if !is_nested => "all",
            _ => {
                let comment = format!("filtered by {}", describe(filter));
                notes.push(note(FILTER, comment));
                return None;
            }
        };
        let mut items = Vec::new();
        for value in values {
            let mut one = filter.clone();
            one[kind.as_str()] = serde_json::json!({ op.as_str(): value });
            items.push(condition(&one, scope, notes)?);
        }
        return match items.len() {
            0 => None,
            1 => items.pop(),
            _ => Some(map(&[(group, Yaml::Array(items))])),
        };
    }
    let mut fail = || {
        let left_out = if kind == "people" {
            FILTER_PERSON
        } else {
            FILTER
        };
        let comment = format!("filtered by {name} {op} {value}");
        notes.push(note(left_out, comment));
        None
    };
    let scalar = |value: &Value| -> Option<Yaml> {
        match value {
            Value::String(s) => Some(text(s)),
            Value::Number(n) => Some(number(n)),
            Value::Bool(b) => Some(Yaml::Boolean(*b)),
            _ => None,
        }
    };
    let is_date = matches!(kind.as_str(), "date" | "created_time" | "last_edited_time")
        || inner.get("past_week").is_some();
    let (operator, value): (&str, Yaml) = match (kind.as_str(), op.as_str()) {
        (_, "is_empty") => ("is_empty", Yaml::Boolean(true)),
        (_, "is_not_empty") => ("is_empty", Yaml::Boolean(false)),
        ("checkbox", "equals") => ("is", scalar(value)?),
        ("checkbox", "does_not_equal") => ("is", Yaml::Boolean(value.as_bool() != Some(true))),
        ("relation", op @ ("contains" | "does_not_contain")) => match page_value(value, scope) {
            Some(page) => (op, page),
            None => return fail(),
        },
        // `group_equals` is the status-group beta's; views without it name a group as `equals`, below
        ("status", "group_equals") => {
            let group = value.as_str().and_then(|g| group_named(&prop.def, g));
            match group {
                Some(group) => ("in_group", text(group.name())),
                None => return fail(),
            }
        }
        // Without the beta, a filter names an option or a group alike. Notion's offers a status's groups, and its
        // default options are named as its groups, so a name of both reads as the group, noted.
        ("status", "equals" | "does_not_equal") => {
            let named = value.as_str().unwrap_or_default();
            match group_named(&prop.def, named) {
                Some(group) => {
                    if is_status_option(&prop.def, named) {
                        let comment = format!(
                            "{named} is a status and a status group in Notion; the filter on {} reads it as the group",
                            prop.name
                        );
                        notes.push(note(FILTER_STATUS, comment));
                    }
                    if op == "equals" {
                        ("in_group", text(group.name()))
                    } else {
                        // Kioku has no operator for "not in this group", so none of its statuses
                        let options = group_options(&prop.def, named);
                        if options.is_empty() {
                            return None;
                        }
                        let options = options.iter().map(|o| text(o)).collect();
                        ("is_not", Yaml::Array(options))
                    }
                }
                None if op == "equals" => ("is", scalar(value)?),
                None => ("is_not", scalar(value)?),
            }
        }
        (_, "equals") if is_date => ("is", Yaml::String(date(value)?)),
        (_, "equals") => ("is", scalar(value)?),
        (_, "does_not_equal") => ("is_not", scalar(value)?),
        ("people", op @ ("contains" | "does_not_contain")) => {
            let person = value.as_str().map(super::fetch::id);
            match person.and_then(|p| (scope.person_of)(&p)) {
                Some(name) => (op, text(&name)),
                None => return fail(),
            }
        }
        ("people", _) => return fail(),
        // Notion's words for these are Kioku's
        (_, op @ ("contains" | "does_not_contain" | "starts_with" | "ends_with")) => {
            (op, scalar(value)?)
        }
        (_, "greater_than") => ("above", scalar(value)?),
        (_, "less_than") => ("below", scalar(value)?),
        (_, "greater_than_or_equal_to") => ("at_least", scalar(value)?),
        (_, "less_than_or_equal_to") => ("at_most", scalar(value)?),
        (_, op @ ("before" | "after" | "on_or_before" | "on_or_after")) => match date(value) {
            Some(day) => (op, Yaml::String(day)),
            None => return fail(),
        },
        (_, "this_week") => ("within", within("this_week")),
        (_, "past_week") => ("within", within("past_7_days")),
        // A calendar month, whichever length it has, where Kioku's `past_30_days` and `next_30_days` are 30 days
        (_, "past_month") => ("between", between("one_month_ago", "today")),
        (_, "past_year") => ("within", within("past_year")),
        (_, "next_week") => ("within", within("next_7_days")),
        (_, "next_month") => ("between", between("today", "one_month_from_now")),
        (_, "next_year") => ("within", within("next_year")),
        _ => return fail(),
    };
    return Some(map(&[("property", text(&name)), (operator, value)]));
}

/// A period `within` takes, as the format names it
fn within(name: &str) -> Yaml {
    debug_assert!(WINDOWS.contains(&name), "{name}");
    text(name)
}

/// The days `between` takes, both relative to today and included
fn between(start: &str, end: &str) -> Yaml {
    map(&[("start", text(start)), ("end", text(end))])
}

/// A relation filter's page as Kioku names it: `$this` for the page holding the view, else the row by its full path
fn page_value(value: &Value, scope: &Scope) -> Option<Yaml> {
    let page = value.as_str().map(super::fetch::id)?;
    if scope.this == Some(page.as_str()) {
        return Some(text(THIS_PAGE));
    }
    (scope.row_ref)(&page).map(|row| text(&row))
}

/// A filter on a rollup that shows related pages, `{"any": {"relation": {"contains": <page>}}}`, as a `show`
/// rollup's `contains` or `does_not_contain` of that page, which the format matches as a relation's (spec, section
/// 7.6). `None` for another rollup filter, which reads as one level down; `Some(None)` for one Kioku can't say.
fn rollup_of_pages(name: &str, kind: &Kind, inner: &Value, scope: &Scope) -> Option<Option<Yaml>> {
    let (each, condition) = inner.as_object()?.iter().next()?;
    let relation = condition.get("relation")?;
    let operator = match each.as_str() {
        "any" => "contains",
        "none" => "does_not_contain",
        _ => return Some(None),
    };
    let is_shown = matches!(kind, Kind::Rollup { function, .. } if *function == "show");
    let value = relation.get("contains").filter(|_| is_shown);
    Some(
        value
            .and_then(|value| page_value(value, scope))
            .map(|page| map(&[("property", text(name)), (operator, page)])),
    )
}

/// A view's lines in `database.yaml`'s `views:` list, its notes as comments above it
pub fn saved_view_lines(view: &View) -> Vec<String> {
    let mut out = Vec::new();
    for comment in view.comments() {
        out.push(format!("  # From Notion: {}", comment.replace('\n', " ")));
    }
    let mut entries = Hash::new();
    entries.insert(text("name"), text(&view.name));
    entries.extend(view.entries.iter().map(|(k, v)| (text(k), v.clone())));
    // The item's first line starts at its dash, and the lines under it are indented already
    let item = format!("  {}", database::write_item(&Yaml::Hash(entries), 2, false));
    out.extend(item.lines().map(str::to_string));
    out
}

/// A ` ```kioku.view ` block with a tab for each view, as a Notion linked view with tabs. `database:` at the top
/// is the first tab's, and a tab of another database names its own.
pub fn tabs_yaml(tabs: &[(String, View)]) -> String {
    let mut out = String::new();
    for (_, view) in tabs {
        for comment in view.comments() {
            out.push_str(&format!(
                "# From Notion, {}: {}\n",
                view.name.replace('\n', " "),
                comment.replace('\n', " ")
            ));
        }
    }
    let shared = tabs.first().map(|(d, _)| d.as_str()).unwrap_or_default();
    let items = tabs
        .iter()
        .map(|(folder, view)| {
            let mut entries = Hash::new();
            entries.insert(text("name"), text(&view.name));
            if folder != shared {
                entries.insert(text("database"), text(folder));
            }
            entries.extend(view.entries.iter().map(|(k, v)| (text(k), v.clone())));
            Yaml::Hash(entries)
        })
        .collect();
    let mut block = Hash::new();
    block.insert(text("database"), text(shared));
    block.insert(text("tabs"), Yaml::Array(items));
    out.push_str(&database::write(&block));
    out
}

/// A ` ```kioku.view ` block's YAML: the database, its saved view or the view itself, with its notes as comments
pub fn block_yaml(folder: &str, saved: Option<&str>, view: Option<&View>) -> String {
    let mut out = String::new();
    for comment in view.into_iter().flat_map(View::comments) {
        out.push_str(&format!("# From Notion: {}\n", comment.replace('\n', " ")));
    }
    let mut block = Hash::new();
    block.insert(text("database"), text(folder));
    if let Some(saved) = saved {
        block.insert(text("view"), text(saved));
    }
    if let Some(view) = view {
        block.extend(view.entries.iter().map(|(k, v)| (text(k), v.clone())));
    }
    out.push_str(&database::write(&block));
    out
}

/// A filter's date as a view writes it: a relative day, `today` or `one_month_ago`, which Notion and the format name
/// alike, or the day a date or time starts with
fn date(value: &Value) -> Option<String> {
    let text = value.as_str()?;
    if RELATIVE_DAYS.iter().any(|day| day.name == text) {
        return Some(text.to_string());
    }
    if text.as_bytes().get(4) == Some(&b'-') {
        return text.get(..10).map(str::to_string);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::notion::api::schema::Prop;
    use kioku_format::database::PropertyType;
    use serde_json::json;

    /// A made-up Days database: a title, a date, a status with Notion's default options and groups, a relation to
    /// weeks and a rollup showing each week's term
    fn days() -> Schema {
        let prop = |id: &str, name: &str, kind: Kind, def: Value| Prop {
            id: id.into(),
            source: name.into(),
            name: name.into(),
            kind,
            def,
        };
        let status = json!({ "status": {
            "options": [
                { "id": "1", "name": "Not started" }, { "id": "2", "name": "In progress" },
                { "id": "3", "name": "Paused" }, { "id": "4", "name": "Done" }, { "id": "5", "name": "Dropped" },
            ],
            "groups": [
                { "name": "To-do", "option_ids": ["1"] }, { "name": "In progress", "option_ids": ["2", "3"] },
                { "name": "Complete", "option_ids": ["5", "4"] },
            ],
        } });
        Schema {
            props: vec![
                prop("title", "Name", Kind::Title, json!({})),
                prop("d", "Date", Kind::Value(PropertyType::Date), json!({})),
                prop("s", "Stage", Kind::Value(PropertyType::Status), status),
                prop(
                    "w",
                    "Week",
                    Kind::Relation {
                        target: "weeks".into(),
                        reverse: Some("Days".into()),
                    },
                    json!({}),
                ),
                prop(
                    "t",
                    "Term",
                    Kind::Rollup {
                        relation: "Week".into(),
                        property: "Term".into(),
                        function: "show",
                    },
                    json!({}),
                ),
            ],
        }
    }

    /// A linked view with `filter`, on the page `term-page`, as the block Kioku writes
    fn block(filter: Value) -> String {
        let schema = days();
        let row_ref = |page: &str| (page == "spring").then(|| "terms/spring".to_string());
        let person_of = |_: &str| None;
        let rows_of = |_: &str| None;
        let scope = Scope {
            schema: &schema,
            this: Some("termpage"),
            row_ref: &row_ref,
            person_of: &person_of,
            rows_of: &rows_of,
        };
        let view = convert(
            &json!({ "name": "Recent", "type": "table", "filter": filter }),
            &scope,
        )
        .unwrap();
        block_yaml("days", None, Some(&view))
    }

    #[test]
    fn a_date_filter_takes_notions_relative_days_and_periods() {
        let yaml = block(json!({ "and": [
            { "property": "d", "date": { "on_or_after": "one_month_ago" } },
            { "property": "d", "date": { "before": "one_week_from_now" } },
            { "property": "d", "date": { "next_year": {} } },
        ] }));
        assert_eq!(
            yaml,
            "database: days\ntype: table\nfilter:\n  - property: Date\n    on_or_after: one_month_ago\n  - property: Date\n    before: one_week_from_now\n  - property: Date\n    within: next_year\n"
        );
    }

    #[test]
    fn an_or_keeps_the_conditions_kioku_can_say_and_notes_the_rest() {
        let yaml = block(json!({ "or": [
            { "property": "d", "date": { "on_or_after": "one_week_ago" } },
            { "property": "title", "title": { "contains": "<<" } },
            { "property": "d", "date": { "after": "someday" } },
        ] }));
        assert_eq!(
            yaml,
            "# From Notion: filtered by Date after \"someday\"\n# From Notion: one of an \"or\" filter's conditions is left out, so the view shows only the rows the others match\ndatabase: days\ntype: table\nfilter:\n  - any:\n      - property: Date\n        on_or_after: one_week_ago\n      - property: title\n        contains: \"<<\"\n"
        );
        // Without a condition Kioku can say, the whole `or` goes, noted
        let none = block(json!({ "or": [{ "property": "d", "date": { "after": "someday" } }] }));
        assert_eq!(
            none,
            "# From Notion: filtered by Date after \"someday\"\ndatabase: days\ntype: table\n"
        );
    }

    #[test]
    fn a_condition_that_cant_be_read_is_noted_with_what_notion_had() {
        let yaml = block(json!({ "and": [
            { "date": { "after": "2026-12-01" } },
            { "property": "d" },
            { "property": "d", "date": "today" },
        ] }));
        assert_eq!(
            yaml,
            "# From Notion: filtered by {\"date\":{\"after\":\"2026-12-01\"}}\n# From Notion: filtered by {\"property\":\"d\"}\n# From Notion: filtered by {\"date\":\"today\",\"property\":\"d\"}\ndatabase: days\ntype: table\n"
        );
    }

    #[test]
    fn a_status_named_as_its_group_reads_as_the_group_noted() {
        let yaml = block(json!({ "and": [
            { "property": "s", "status": { "equals": "In progress" } },
            { "property": "s", "status": { "equals": "Complete" } },
            { "property": "s", "status": { "equals": "Paused" } },
        ] }));
        assert_eq!(
            yaml,
            "# From Notion: In progress is a status and a status group in Notion; the filter on Stage reads it as the group\ndatabase: days\ntype: table\nfilter:\n  - property: Stage\n    in_group: doing\n  - property: Stage\n    in_group: done\n  - property: Stage\n    is: Paused\n"
        );
    }

    #[test]
    fn a_status_that_isnt_in_a_group_is_none_of_the_groups_statuses() {
        let yaml = block(json!({ "and": [
            { "property": "s", "status": { "does_not_equal": "Complete" } },
            { "property": "s", "status": { "does_not_equal": "Paused" } },
        ] }));
        assert_eq!(
            yaml,
            "database: days\ntype: table\nfilter:\n  - property: Stage\n    is_not:\n      - Done\n      - Dropped\n  - property: Stage\n    is_not: Paused\n"
        );
        // One named as a status too reads as the group, as `equals` does, noted
        let yaml = block(
            json!({ "property": "s", "status": { "does_not_equal": ["In progress", "Complete"] } }),
        );
        assert_eq!(
            yaml,
            "# From Notion: In progress is a status and a status group in Notion; the filter on Stage reads it as the group\ndatabase: days\ntype: table\nfilter:\n  - all:\n      - property: Stage\n        is_not:\n          - In progress\n          - Paused\n      - property: Stage\n        is_not:\n          - Done\n          - Dropped\n"
        );
    }

    #[test]
    fn a_month_is_to_the_same_day_of_the_month_not_30_days() {
        let yaml = block(json!({ "and": [
            { "property": "d", "date": { "past_month": {} } },
            { "property": "d", "date": { "next_month": {} } },
        ] }));
        assert_eq!(
            yaml,
            "database: days\ntype: table\nfilter:\n  - property: Date\n    between:\n      start: one_month_ago\n      end: today\n  - property: Date\n    between:\n      start: today\n      end: one_month_from_now\n"
        );
    }

    #[test]
    fn a_filter_takes_every_condition_kioku_has_too() {
        let yaml = block(json!({ "and": [
            { "property": "title", "title": { "starts_with": "W" } },
            { "property": "title", "title": { "does_not_contain": "old" } },
            { "property": "w", "relation": { "does_not_contain": "spring" } },
            { "property": "w", "rollup": { "number": { "greater_than_or_equal_to": 2 } } },
        ] }));
        assert_eq!(
            yaml,
            "database: days\ntype: table\nfilter:\n  - property: title\n    starts_with: W\n  - property: title\n    does_not_contain: old\n  - property: Week\n    does_not_contain: terms/spring\n  - property: Week\n    at_least: 2\n"
        );
    }

    #[test]
    fn a_rollup_of_related_pages_filters_by_the_page_it_lists() {
        let yaml = block(json!({ "and": [
            { "property": "t", "rollup": { "any": { "relation": { "contains": "termpage" } } } },
            { "property": "t", "rollup": { "none": { "relation": { "contains": "spring" } } } },
            { "property": "t", "rollup": { "every": { "relation": { "contains": "spring" } } } },
        ] }));
        assert_eq!(
            yaml,
            "# From Notion: filtered by {\"property\":\"t\",\"rollup\":{\"every\":{\"relation\":{\"contains\":\"spring\"}}}}\ndatabase: days\ntype: table\nfilter:\n  - property: Term\n    contains: $this\n  - property: Term\n    does_not_contain: terms/spring\n"
        );
    }

    /// The view in Kioku's form, of the database's own
    fn converted(view: Value) -> View {
        let schema = days();
        let row_ref = |_: &str| None;
        let person_of = |_: &str| None;
        let rows_of = |_: &str| None;
        let scope = Scope {
            schema: &schema,
            this: None,
            row_ref: &row_ref,
            person_of: &person_of,
            rows_of: &rows_of,
        };
        convert(&view, &scope).unwrap()
    }

    /// The view's `key:` as Kioku writes it, `None` without one
    fn entry(view: &View, key: &str) -> Option<Yaml> {
        let entry = view.entries.iter().find(|(k, _)| k == key);
        entry.map(|(_, value)| value.clone())
    }

    /// The view's `columns:` as Kioku writes it, `None` without one
    fn columns(view: Value) -> Option<Yaml> {
        entry(&converted(view), "columns")
    }

    /// Days with Notion's created time kept as the date `Made`
    fn days_made() -> Schema {
        let mut schema = days();
        schema.props.push(Prop {
            id: "m".into(),
            source: "Made".into(),
            name: "Made".into(),
            kind: Kind::Stored("date", "made in Notion".into()),
            def: json!({ "type": "created_time" }),
        });
        schema
    }

    /// A view of Days, `sorts` and `id` `v1`, as Kioku writes it, with rows, `(title, stage, created)`, that Notion
    /// shows in this order; `created` is the row's `created:`, `""` for none
    fn days_view(schema: &Schema, sorts: Value, rows: &[(&str, &str, &str)]) -> View {
        let properties: Vec<Value> = rows
            .iter()
            .map(|(title, stage, created)| {
                json!({
                    "Name": { "type": "title", "title": [{ "plain_text": title }] },
                    "Stage": { "type": "status", "status": { "name": stage, "color": "blue" } },
                    "Made": { "type": "created_time", "created_time": created },
                })
            })
            .collect();
        let shown: Vec<Row> = rows
            .iter()
            .zip(&properties)
            .map(|((title, _, created), properties)| Row {
                title,
                path: title,
                made: NaiveDateTime::parse_from_str(created, "%Y-%m-%dT%H:%M").ok(),
                properties,
            })
            .collect();
        let row_ref = |_: &str| None;
        let person_of = |_: &str| None;
        let rows_of = |view: &str| (view == "v1").then(|| shown.clone());
        let scope = Scope {
            schema,
            this: None,
            row_ref: &row_ref,
            person_of: &person_of,
            rows_of: &rows_of,
        };
        let view = json!({ "id": "v1", "name": "Routine", "type": "table", "sorts": sorts });
        convert(&view, &scope).unwrap()
    }

    /// The `order:` Kioku writes for a view of Days whose rows Notion shows in this order, see `days_view`
    fn order(sorts: Value, rows: &[(&str, &str, &str)]) -> Vec<String> {
        let view = days_view(&days_made(), sorts, rows);
        let order = view.entries.into_iter().find(|(key, _)| key == "order");
        match order.map(|(_, order)| order) {
            Some(Yaml::Array(titles)) => titles
                .iter()
                .map(|t| t.as_str().unwrap().to_string())
                .collect(),
            _ => Vec::new(),
        }
    }

    #[test]
    fn a_views_manual_order_lists_only_the_rows_kiokus_own_order_wouldnt_place() {
        // Without sorts or `created:`, Kioku orders by title: the rows before the last stretch in title order
        let untimed = [
            ("Water plants", "", ""),
            ("Stretch", "", ""),
            ("Coffee", "", ""),
            ("Journal", "", ""),
        ];
        assert_eq!(order(Value::Null, &untimed), ["Water plants", "Stretch"]);
        assert!(order(
            Value::Null,
            &[("Coffee", "", ""), ("journal", "", ""), ("Stretch", "", "")]
        )
        .is_empty());
        // By `created:` first: rows Notion shows in the order they were made need no list, whatever their titles
        let made = [
            ("Water plants", "", "2026-01-01T08:00"),
            ("Coffee", "", "2026-01-02T08:00"),
            ("Stretch", "", "2026-01-02T08:00"),
            ("Journal", "", ""),
        ];
        assert!(order(Value::Null, &made).is_empty());
        // Rows made in one minute go by title
        let swapped = [made[0], made[2], made[1], made[3]];
        assert_eq!(order(Value::Null, &swapped), ["Water plants", "Stretch"]);
        // A row without `created:` comes after those with one
        let first = [made[3], made[0], made[1], made[2]];
        assert_eq!(order(Value::Null, &first), ["Journal"]);
    }

    #[test]
    fn a_views_manual_order_orders_only_the_rows_its_sorts_tie() {
        let by_stage = json!([{ "property": "s", "direction": "ascending" }]);
        let rows = [
            ("Water plants", "In progress", ""),
            ("Stretch", "In progress", ""),
            ("Coffee", "In progress", ""),
            ("Archive notes", "Done", ""),
            ("Budget review", "Done", ""),
        ];
        assert_eq!(order(by_stage.clone(), &rows), ["Water plants", "Stretch"]);
        // Rows the sort sets apart keep their place by it, whatever their titles
        let apart = [("Water plants", "Not started", ""), ("Coffee", "Done", "")];
        assert!(order(by_stage, &apart).is_empty());
    }

    #[test]
    fn a_sort_by_notions_created_time_sorts_by_the_property_that_keeps_it_else_no_order_is_written()
    {
        let by_created = json!([{ "timestamp": "created_time", "direction": "descending" }]);
        let rows = [
            ("Water plants", "", "2026-01-02T08:00"),
            ("Coffee", "", "2026-01-01T08:00"),
        ];
        let view = days_view(&days_made(), by_created.clone(), &rows);
        let sort = view.entries.iter().find(|(key, _)| key == "sort");
        assert_eq!(
            sort.map(|(_, sort)| sort.clone()),
            Some(Yaml::Array(vec![map(&[
                ("property", text("Made")),
                ("order", text("descending"))
            ])]))
        );
        assert!(view.notes.is_empty());
        // Without such a property the sort is noted, and an order of the day of the import isn't written
        let view = days_view(&days(), by_created, &rows);
        assert!(!view.notes.is_empty());
        assert!(!view
            .entries
            .iter()
            .any(|(key, _)| key == "order" || key == "sort"));
    }

    #[test]
    fn a_sub_grouped_view_keeps_its_sub_group_except_in_a_gallery() {
        let schema = days();
        let row_ref = |_: &str| None;
        let person_of = |_: &str| None;
        let rows_of = |_: &str| None;
        let scope = Scope {
            schema: &schema,
            this: None,
            row_ref: &row_ref,
            person_of: &person_of,
            rows_of: &rows_of,
        };
        let configuration = json!({
            "group_by": { "property_id": "s", "type": "status", "group_by": "option" },
            "sub_group_by": { "property_id": "w", "type": "relation", "hide_empty_groups": true },
        });
        let board = json!({ "name": "Pipeline", "type": "board", "configuration": configuration });
        let view = convert(&board, &scope).unwrap();
        let entry = |key: &str| {
            view.entries
                .iter()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.clone())
        };
        assert_eq!(entry("group_by"), Some(map(&[("property", text("Stage"))])));
        assert_eq!(
            entry("sub_group"),
            Some(map(&[
                ("property", text("Week")),
                ("hide_empty", Yaml::Boolean(true))
            ]))
        );
        assert!(view.notes.is_empty());
        let gallery = json!({ "name": "Cards", "type": "gallery", "configuration": configuration });
        let view = convert(&gallery, &scope).unwrap();
        assert!(!view.entries.iter().any(|(k, _)| k == "sub_group"));
        // A gallery hides empty groups unless it says, so Notion's showing them is written
        let group_by = view.entries.iter().find(|(k, _)| k == "group_by");
        assert_eq!(
            group_by.map(|(_, v)| v.clone()),
            Some(map(&[
                ("property", text("Stage")),
                ("hide_empty", Yaml::Boolean(false))
            ]))
        );
        assert_eq!(
            view.comments().collect::<Vec<_>>(),
            ["sub-grouped in Notion, which a gallery here doesn't show"]
        );
    }

    #[test]
    fn a_gallery_opens_its_cards_in_the_center_peek_and_without_a_cover_has_no_card_preview() {
        let schema = days();
        let row_ref = |_: &str| None;
        let person_of = |_: &str| None;
        let rows_of = |_: &str| None;
        let scope = Scope {
            schema: &schema,
            this: None,
            row_ref: &row_ref,
            person_of: &person_of,
            rows_of: &rows_of,
        };
        let entry = |view: Value, key: &str| {
            let view = convert(&view, &scope).unwrap();
            view.entries
                .iter()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.clone())
        };
        let gallery = |configuration: Value| json!({ "name": "Cards", "type": "gallery", "configuration": configuration });
        // Notion's API leaves `cover` out where Card preview is None, and Notion's gallery then shows no band
        assert_eq!(
            entry(gallery(json!({ "cover_size": "large" })), "preview"),
            Some(text("none"))
        );
        assert_eq!(
            entry(
                gallery(json!({ "cover": { "type": "page_content" } })),
                "preview"
            ),
            Some(text("content"))
        );
        // The API doesn't say where a view opens its pages, and a gallery's open in Notion's center peek
        assert_eq!(entry(gallery(json!({})), "open"), Some(text("center_peek")));
        let table = json!({ "name": "All", "type": "table", "configuration": {} });
        assert_eq!(entry(table, "open"), None);
    }

    #[test]
    fn a_groups_sort_comes_over_where_kiokus_groups_would_come_in_another_order() {
        let sort = |kind: &str, sort: &str| {
            let view = converted(
                json!({ "name": "Pipeline", "type": "board", "configuration": {
                "group_by": { "property_id": "s", "type": kind, "sort": { "type": sort } },
            } }),
            );
            let group = entry(&view, "group_by").unwrap();
            (group["sort"].as_str().map(str::to_string), view.notes.len())
        };
        assert_eq!(sort("select", "ascending"), (Some("ascending".into()), 0));
        assert_eq!(sort("select", "descending"), (Some("descending".into()), 0));
        assert_eq!(sort("select", "manual"), (None, 0));
        // Kioku's groups of dates come first to last anyway
        assert_eq!(sort("date", "ascending"), (None, 0));
        assert_eq!(sort("date", "descending"), (Some("descending".into()), 0));
        // Notion's ascending statuses are in the order of their options, as a new board's are
        assert_eq!(sort("status", "ascending"), (None, 0));
        assert_eq!(sort("status", "descending"), (None, 1));
    }

    #[test]
    fn what_a_view_shows_that_kioku_doesnt_is_noted() {
        let kinds = |view: Value| {
            let view = converted(view);
            view.notes.iter().map(|n| n.kind).collect::<Vec<_>>()
        };
        let view = |kind: &str, configuration: Value| json!({ "name": "All", "type": kind, "configuration": configuration });
        let cover = json!({ "cover": { "type": "page_cover" }, "cover_aspect": "contain" });
        assert_eq!(kinds(view("board", cover.clone())), [CARD_PREVIEW]);
        assert_eq!(kinds(view("gallery", cover)), [CARD_FIT]);
        assert!(kinds(view(
            "board",
            json!({ "cover": null, "cover_aspect": "cover" })
        ))
        .is_empty());
        // A quick filter filters the view itself here, which needs no comment
        let quick = json!({ "name": "All", "type": "table", "quick_filters": { "d": { "date": { "equals": "today" } } } });
        assert_eq!(kinds(quick.clone()), [QUICK_FILTER]);
        assert_eq!(converted(quick).comments().count(), 0);
    }

    #[test]
    fn a_table_hides_its_vertical_lines_as_in_notion() {
        let lines = |shown: bool| {
            let table = json!({ "properties": [], "show_vertical_lines": shown });
            entry(
                &converted(json!({ "name": "All", "type": "table", "configuration": table })),
                "show_vertical_lines",
            )
        };
        assert_eq!(lines(false), Some(Yaml::Boolean(false)));
        assert_eq!(lines(true), None);
    }

    #[test]
    fn a_table_keeps_the_columns_frozen_past_its_title() {
        let frozen = |last: i64| {
            let table = json!({ "properties": [], "frozen_column_index": last });
            let view = json!({ "name": "All", "type": "table", "configuration": table });
            entry(&converted(view), "frozen_columns")
        };
        assert_eq!(frozen(2), Some(Yaml::Integer(3)));
        assert_eq!([frozen(-1), frozen(0)], [None, None]);
    }

    #[test]
    fn a_timelines_table_shows_only_the_title_unless_notion_says_which_properties() {
        let title_only = Some(Yaml::Array(Vec::new()));
        let timeline = |configuration: Value| json!({ "name": "Plan", "type": "timeline", "configuration": configuration });
        // As most timelines come: no table settings, or no configuration at all
        assert_eq!(
            columns(timeline(
                json!({ "type": "timeline", "date_property_id": "d" })
            )),
            title_only
        );
        assert_eq!(columns(timeline(Value::Null)), title_only);
        assert_eq!(
            columns(timeline(json!({ "show_table": false, "table_properties": [
                { "property_id": "s", "visible": true },
            ] }))),
            title_only
        );
        assert_eq!(
            columns(timeline(json!({ "show_table": true, "table_properties": [
                { "property_id": "title", "visible": true },
                { "property_id": "s", "visible": true },
                { "property_id": "d", "visible": false },
            ] }))),
            Some(Yaml::Array(vec![text("Stage")]))
        );
        // A table without `properties` shows every one
        assert_eq!(columns(json!({ "name": "All", "type": "table" })), None);
    }

    #[test]
    fn a_filter_date_is_its_day_and_one_that_isnt_a_date_is_left_out() {
        assert_eq!(
            date(&json!("2026-12-04T09:30:00Z")).as_deref(),
            Some("2026-12-04")
        );
        assert_eq!(date(&json!("today")).as_deref(), Some("today"));
        // A date the API answers wrong is left out, never cut inside a character
        assert_eq!(date(&json!("2026-12-0é")), None);
        assert_eq!(date(&json!("2026-1")), None);
    }
}
