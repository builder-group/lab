//! Notion's views as Kioku's: the layout, filters, sorts, grouping and shown properties, for a database's saved
//! views and for linked views in pages. What Kioku's views can't say is written as a YAML comment above the view,
//! so nothing is lost silently.

use super::schema::{group_named, Kind, Schema};
use kioku_format::database;
use kioku_format::views::{ViewType, THIS_PAGE};
use kioku_format::yaml::{Hash, Yaml};
use serde_json::Value;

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
    pub notes: Vec<String>,
}

/// Where a view shows: `this` names the page holding a linked view, for filters on relations to it (`$this`)
pub struct Scope<'a> {
    pub schema: &'a Schema,
    pub this: Option<&'a str>,
    /// A row as a relation filter naming it holds it: its full path without `.md`, as links name pages
    pub row_ref: &'a dyn Fn(&str) -> Option<String>,
    /// A person's name by their user id, for a filter on people, which Kioku keeps as names
    pub person_of: &'a dyn Fn(&str) -> Option<String>,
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
    let kind = match (ViewType::parse(notion_type), notion_type) {
        (Some(kind), _) => kind,
        (None, "timeline" | "calendar") => {
            out.notes
                .push(format!("a {notion_type} in Notion, a table here"));
            ViewType::Table
        }
        (None, other) => return Err(format!("{other} views")),
    };
    out.entries.push(("type".to_string(), text(kind.name())));
    let config = &view["configuration"];

    let mut filters = Vec::new();
    if !view["filter"].is_null() {
        filters.extend(filter_items(&view["filter"], scope, &mut out.notes));
    }
    // A quick filter with a condition filters the view like any other
    for (key, condition) in view["quick_filters"].as_object().into_iter().flatten() {
        if condition.as_object().is_some_and(|c| !c.is_empty()) {
            let mut condition = condition.clone();
            condition["property"] = Value::String(key.clone());
            filters.extend(filter_items(&condition, scope, &mut out.notes));
        }
    }
    if !filters.is_empty() {
        out.entries
            .push(("filter".to_string(), Yaml::Array(filters)));
    }

    let mut sorts = Vec::new();
    for sort in view["sorts"].as_array().into_iter().flatten() {
        let order = if sort["direction"] == "descending" {
            "descending"
        } else {
            "ascending"
        };
        let key = sort["property"].as_str();
        // Notion keeps a sort on a property since deleted, and ignores it
        if key.is_some_and(|key| scope.schema.find(key).is_none()) {
            continue;
        }
        match key.and_then(|key| scope.schema.view_name(key)) {
            Some(property) => sorts.push(map(&[
                ("property", text(&property)),
                ("order", text(order)),
            ])),
            None => out.notes.push(format!("sorted by {}", describe(sort))),
        }
    }
    if !sorts.is_empty() {
        out.entries.push(("sort".to_string(), Yaml::Array(sorts)));
    }

    let group = &config["group_by"];
    if let Some(property) = group["property_id"].as_str() {
        match scope.schema.view_name(property) {
            Some(property) => {
                let mut entries = vec![("property", text(&property))];
                if group["hide_empty_groups"].as_bool() == Some(true) {
                    entries.push(("hide_empty", Yaml::Boolean(true)));
                }
                out.entries.push(("group_by".to_string(), map(&entries)));
                match group["group_by"].as_str() {
                    Some("group") => out
                        .notes
                        .push("grouped by status group, here by each status".to_string()),
                    Some(
                        by @ ("relative" | "day" | "week" | "month" | "year" | "alphabet_prefix"),
                    ) => out
                        .notes
                        .push(format!("grouped by {by}, here by each value")),
                    _ => {}
                }
            }
            None => out
                .notes
                .push("grouped by a property that isn't imported".to_string()),
        }
    }
    if !config["sub_group_by"].is_null() && config.get("sub_group_by").is_some() {
        out.notes.push("sub-grouped in Notion".to_string());
    }

    // A timeline's table, beside its bars, shows its own properties, and none while Notion hides the table
    let shown = if notion_type == "timeline" {
        &config["table_properties"]
    } else {
        &config["properties"]
    };
    let properties = if notion_type == "timeline" && config["show_table"].as_bool() == Some(false) {
        Some(Vec::new())
    } else {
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
    if kind == ViewType::Gallery {
        gallery_settings(config, scope, &mut out);
    }
    Ok(out)
}

/// A shown column of a Notion view, by the name Kioku's view gives it
struct Column {
    name: String,
    is_title: bool,
    width: Option<i64>,
    wrap: Option<bool>,
}

/// The shown columns of a view's `properties`, in Notion's order, the title as `Name`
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

/// A table's `wrap`, the columns whose text wraps, each by its own setting else the view's Wrap all columns, and
/// `widths`, each column's width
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
}

/// A gallery's `preview`, the picture on each card, and its `card_size`, Notion's Card preview and Card size
fn gallery_settings(config: &Value, scope: &Scope, out: &mut View) {
    let cover = &config["cover"];
    let preview = match cover["type"].as_str() {
        Some("page_cover") => Some("cover".to_string()),
        Some("page_content") => Some("content".to_string()),
        Some("none") => Some("none".to_string()),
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
        None if !cover.is_null() => out.notes.push(format!("card preview {}", describe(cover))),
        None => {}
    }
    // Medium is a gallery's size without `card_size`
    if let Some(size @ ("small" | "large")) = config["cover_size"].as_str() {
        out.entries.push(("card_size".to_string(), text(size)));
    }
}

fn describe(value: &Value) -> String {
    value.to_string()
}

/// A Notion filter as items of Kioku's `filter:` list, which rows must all match
fn filter_items(filter: &Value, scope: &Scope, notes: &mut Vec<String>) -> Vec<Yaml> {
    if let Some(all) = filter["and"].as_array() {
        return all
            .iter()
            .flat_map(|f| filter_items(f, scope, notes))
            .collect();
    }
    if let Some(any) = filter["or"].as_array() {
        let mut items = Vec::new();
        for f in any {
            let inner = filter_items(f, scope, notes);
            match inner.len() {
                0 => {
                    // One alternative Kioku can't say would make the others too strict
                    return Vec::new();
                }
                1 => items.extend(inner),
                _ => items.push(map(&[("all", Yaml::Array(inner))])),
            }
        }
        return vec![map(&[("any", Yaml::Array(items))])];
    }
    condition(filter, scope, notes).into_iter().collect()
}

fn condition(filter: &Value, scope: &Scope, notes: &mut Vec<String>) -> Option<Yaml> {
    if filter.get("timestamp").is_some() {
        notes.push(format!("filtered by {}", describe(filter)));
        return None;
    }
    let key = filter["property"].as_str()?;
    let Some(prop) = scope.schema.find(key) else {
        notes.push(format!(
            "filtered by a property it doesn't have: {}",
            describe(filter)
        ));
        return None;
    };
    let Some(name) = scope.schema.view_name(key) else {
        notes.push(format!("filtered by {}, which isn't imported", prop.source));
        return None;
    };
    let object = filter.as_object()?;
    let (kind, inner) = object.iter().find(|(k, _)| k.as_str() != "property")?;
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
                notes.push(format!("filtered by {}", describe(filter)));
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
        notes.push(format!("filtered by {name} {op} {value}"));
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
        ("relation", "contains") => {
            let page = value.as_str().map(super::fetch::id)?;
            if scope.this == Some(page.as_str()) {
                ("contains", text(THIS_PAGE))
            } else {
                match (scope.row_ref)(&page) {
                    Some(row) => ("contains", text(&row)),
                    None => return fail(),
                }
            }
        }
        // `group_equals` is the status-group beta's; views without it name a group as `equals`, below
        ("status", "group_equals") => {
            let group = value.as_str().and_then(|g| group_named(&prop.def, g));
            match group {
                Some(group) => ("in_group", text(group.name())),
                None => return fail(),
            }
        }
        ("status", "equals") => {
            // Without the beta, a group's name that is no option's names the group
            let name = value.as_str().unwrap_or_default();
            let is_option = prop.def["status"]["options"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|o| o["name"].as_str() == Some(name));
            match group_named(&prop.def, name) {
                Some(group) if !is_option => ("in_group", text(group.name())),
                _ => ("is", scalar(value)?),
            }
        }
        (_, "equals") if is_date => ("is", Yaml::String(date(value)?)),
        (_, "equals") => ("is", scalar(value)?),
        (_, "does_not_equal") => ("is_not", scalar(value)?),
        ("people", "contains") => {
            let person = value.as_str().map(super::fetch::id);
            match person.and_then(|p| (scope.person_of)(&p)) {
                Some(name) => ("contains", text(&name)),
                None => return fail(),
            }
        }
        ("people", _) => return fail(),
        (_, "contains") => ("contains", scalar(value)?),
        (_, "greater_than") => ("above", scalar(value)?),
        (_, "less_than") => ("below", scalar(value)?),
        (_, op @ ("before" | "after" | "on_or_before" | "on_or_after")) => match date(value) {
            Some(day) => (op, Yaml::String(day)),
            None => return fail(),
        },
        (_, "this_week") => ("within", text("this_week")),
        (_, "past_week") => ("within", text("past_7_days")),
        (_, "past_month") => ("within", text("past_30_days")),
        (_, "past_year") => ("within", text("past_year")),
        (_, "next_week") => ("within", text("next_7_days")),
        (_, "next_month") => ("within", text("next_30_days")),
        _ => return fail(),
    };
    return Some(map(&[("property", text(&name)), (operator, value)]));
}

/// A view's lines in `database.yaml`'s `views:` list, its notes as comments above it
pub fn saved_view_lines(view: &View) -> Vec<String> {
    let mut out = Vec::new();
    for note in &view.notes {
        out.push(format!("  # From Notion: {}", note.replace('\n', " ")));
    }
    let mut entries = Hash::new();
    entries.insert(text("name"), text(&view.name));
    entries.extend(view.entries.iter().map(|(k, v)| (text(k), v.clone())));
    // The item's first line starts at its dash, and the lines under it are indented already
    let item = format!("  {}", database::write_item(&Yaml::Hash(entries), 2, false));
    out.extend(item.lines().map(str::to_string));
    out
}

/// A ` ```kioku-view ` block with a tab for each view, as a Notion linked view with tabs. `database:` at the top
/// is the first tab's, and a tab of another database names its own.
pub fn tabs_yaml(tabs: &[(String, View)]) -> String {
    let mut out = String::new();
    for (_, view) in tabs {
        for note in &view.notes {
            out.push_str(&format!(
                "# From Notion, {}: {}\n",
                view.name.replace('\n', " "),
                note.replace('\n', " ")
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

/// A ` ```kioku-view ` block's YAML: the database, its saved view or the view itself, with its notes as comments
pub fn block_yaml(folder: &str, saved: Option<&str>, view: Option<&View>) -> String {
    let mut out = String::new();
    for note in view.map(|v| v.notes.as_slice()).unwrap_or_default() {
        out.push_str(&format!("# From Notion: {}\n", note.replace('\n', " ")));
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

/// A filter's date as a view writes it: a relative day, or the day a date or time starts with
fn date(value: &Value) -> Option<String> {
    let text = value.as_str()?;
    match text {
        "today" | "tomorrow" | "yesterday" => Some(text.to_string()),
        _ if text.as_bytes().get(4) == Some(&b'-') => text.get(..10).map(str::to_string),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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
