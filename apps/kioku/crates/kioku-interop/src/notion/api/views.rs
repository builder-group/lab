//! Notion's views as Kioku's: the layout, filters, sorts, grouping and shown properties, for a database's saved
//! views and for linked views in pages. What Kioku's views can't say is written as a YAML comment above the view,
//! so nothing is lost silently.

use super::schema::{group_named, Kind, Schema};
use kioku_format::views::{ViewType, THIS_PAGE};
use kioku_format::yaml;
use serde_json::Value;

/// A YAML value with its keys in the order they're written
#[derive(Debug, Clone, PartialEq)]
pub enum Y {
    /// Already YAML, such as a number or a word of the format like `descending`
    Scalar(String),
    /// A string, quoted where it is written as YAML needs it there
    Text(String),
    Map(Vec<(String, Y)>),
    List(Vec<Y>),
}

impl Y {
    pub fn text(text: &str) -> Y {
        return Y::Text(text.to_string());
    }

    /// A scalar as YAML, `None` for a map or list. `in_flow` is for an item of a flow list.
    fn scalar(&self, in_flow: bool) -> Option<String> {
        return match self {
            Y::Scalar(scalar) => Some(scalar.clone()),
            Y::Text(text) => Some(yaml::string_scalar(text, in_flow)),
            Y::Map(_) | Y::List(_) => None,
        };
    }

    fn map(entries: &[(&str, Y)]) -> Y {
        return Y::Map(
            entries
                .iter()
                .map(|(k, v)| (k.to_string(), v.clone()))
                .collect(),
        );
    }
}

/// `key: value` lines at `indent` spaces
pub fn emit_entries(entries: &[(String, Y)], indent: usize, out: &mut Vec<String>) {
    let pad = " ".repeat(indent);
    for (key, value) in entries {
        if let Some(scalar) = value.scalar(false) {
            out.push(format!("{pad}{key}: {scalar}"));
            continue;
        }
        match value {
            Y::Scalar(_) | Y::Text(_) => {}
            Y::List(items) if items.iter().all(|i| i.scalar(true).is_some()) => {
                let items: Vec<String> = items.iter().filter_map(|i| i.scalar(true)).collect();
                out.push(format!("{pad}{key}: [{}]", items.join(", ")));
            }
            Y::List(items) => {
                out.push(format!("{pad}{key}:"));
                emit_list(items, indent + 2, out);
            }
            Y::Map(entries) => {
                out.push(format!("{pad}{key}:"));
                emit_entries(entries, indent + 2, out);
            }
        }
    }
}

fn emit_list(items: &[Y], indent: usize, out: &mut Vec<String>) {
    let pad = " ".repeat(indent);
    for item in items {
        if let Some(scalar) = item.scalar(false) {
            out.push(format!("{pad}- {scalar}"));
            continue;
        }
        match item {
            Y::Scalar(_) | Y::Text(_) => {}
            Y::Map(entries) => {
                let mut lines = Vec::new();
                emit_entries(entries, indent + 2, &mut lines);
                if let Some(first) = lines.first_mut() {
                    *first = format!("{pad}- {}", &first[indent + 2..]);
                }
                out.extend(lines);
            }
            Y::List(items) => {
                out.push(format!("{pad}-"));
                emit_list(items, indent + 2, out);
            }
        }
    }
}

/// A view in Kioku's form, with notes on what didn't fit
#[derive(Debug, Clone, Default)]
pub struct View {
    pub name: String,
    pub entries: Vec<(String, Y)>,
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
    out.entries
        .push(("type".to_string(), Y::Scalar(kind.name().to_string())));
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
        out.entries.push(("filter".to_string(), Y::List(filters)));
    }

    let mut sorts = Vec::new();
    for sort in view["sorts"].as_array().into_iter().flatten() {
        let order = if sort["direction"] == "descending" {
            "descending"
        } else {
            "ascending"
        };
        let property = sort["property"]
            .as_str()
            .and_then(|p| scope.schema.view_name(p));
        match property {
            Some(property) => sorts.push(Y::map(&[
                ("property", Y::text(&property)),
                ("order", Y::Scalar(order.to_string())),
            ])),
            None => out.notes.push(format!("sorted by {}", describe(sort))),
        }
    }
    if !sorts.is_empty() {
        out.entries.push(("sort".to_string(), Y::List(sorts)));
    }

    let group = &config["group_by"];
    if let Some(property) = group["property_id"].as_str() {
        match scope.schema.view_name(property) {
            Some(property) => {
                let mut entries = vec![("property", Y::text(&property))];
                if group["hide_empty_groups"].as_bool() == Some(true) {
                    entries.push(("hide_empty", Y::Scalar("true".to_string())));
                }
                out.entries.push(("group_by".to_string(), Y::map(&entries)));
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

    if let Some(properties) = config["properties"].as_array() {
        let shown: Vec<Y> = properties
            .iter()
            .filter(|p| p["visible"].as_bool() != Some(false))
            .filter_map(|p| p["property_id"].as_str())
            .filter(|p| scope.schema.find(p).is_some_and(|p| p.kind != Kind::Title))
            .filter_map(|p| scope.schema.view_name(p))
            .map(|p| Y::text(&p))
            .collect();
        out.entries.push(("columns".to_string(), Y::List(shown)));
    }
    return Ok(out);
}

fn describe(value: &Value) -> String {
    return value.to_string();
}

/// A Notion filter as items of Kioku's `filter:` list, which rows must all match
fn filter_items(filter: &Value, scope: &Scope, notes: &mut Vec<String>) -> Vec<Y> {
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
                _ => items.push(Y::map(&[("all", Y::List(inner))])),
            }
        }
        return vec![Y::map(&[("any", Y::List(items))])];
    }
    return condition(filter, scope, notes).into_iter().collect();
}

fn condition(filter: &Value, scope: &Scope, notes: &mut Vec<String>) -> Option<Y> {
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
    let Some((kind, inner)) = object.iter().find(|(k, _)| k.as_str() != "property") else {
        return None;
    };
    // Formulas and rollups hold the condition one level down
    let inner = match kind.as_str() {
        "formula" | "rollup" => inner
            .as_object()
            .and_then(|o| o.values().next())
            .cloned()
            .unwrap_or(Value::Null),
        _ => inner.clone(),
    };
    let Some((op, value)) = inner.as_object().and_then(|o| o.iter().next()) else {
        return None;
    };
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
            _ => Some(Y::map(&[(group, Y::List(items))])),
        };
    }
    let mut fail = || {
        notes.push(format!("filtered by {name} {op} {value}"));
        None
    };
    let date = |value: &Value| -> Option<String> {
        let text = value.as_str()?;
        return match text {
            "today" | "tomorrow" | "yesterday" => Some(text.to_string()),
            _ if text.len() >= 10 && text.as_bytes()[4] == b'-' => Some(text[..10].to_string()),
            _ => None,
        };
    };
    let scalar = |value: &Value| -> Option<Y> {
        return match value {
            Value::String(s) => Some(Y::text(s)),
            Value::Number(n) => Some(Y::Scalar(n.to_string())),
            Value::Bool(b) => Some(Y::Scalar(b.to_string())),
            _ => None,
        };
    };
    let is_date = matches!(kind.as_str(), "date" | "created_time" | "last_edited_time")
        || inner.get("past_week").is_some();
    let (operator, value): (&str, Y) = match (kind.as_str(), op.as_str()) {
        (_, "is_empty") => ("is_empty", Y::Scalar("true".to_string())),
        (_, "is_not_empty") => ("is_empty", Y::Scalar("false".to_string())),
        ("checkbox", "equals") => ("is", scalar(value)?),
        ("checkbox", "does_not_equal") => {
            ("is", Y::Scalar((value.as_bool() != Some(true)).to_string()))
        }
        ("relation", "contains") => {
            let page = value.as_str().map(super::fetch::id)?;
            if scope.this == Some(page.as_str()) {
                ("contains", Y::Scalar(THIS_PAGE.to_string()))
            } else {
                match (scope.row_ref)(&page) {
                    Some(row) => ("contains", Y::text(&row)),
                    None => return fail(),
                }
            }
        }
        // `group_equals` is the status-group beta's; views without it name a group as `equals`, below
        ("status", "group_equals") => {
            let group = value.as_str().and_then(|g| group_named(&prop.def, g));
            match group {
                Some(group) => ("in_group", Y::Scalar(group.to_string())),
                None => return fail(),
            }
        }
        ("status", "equals") => {
            // Without the beta, a group's name that is no option's names the group
            let text = value.as_str().unwrap_or_default();
            let is_option = prop.def["status"]["options"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|o| o["name"].as_str() == Some(text));
            match group_named(&prop.def, text) {
                Some(group) if !is_option => ("in_group", Y::Scalar(group.to_string())),
                _ => ("is", scalar(value)?),
            }
        }
        (_, "equals") if is_date => ("is", Y::Scalar(date(value)?)),
        (_, "equals") => ("is", scalar(value)?),
        (_, "does_not_equal") => ("is_not", scalar(value)?),
        ("people", "contains") => {
            let person = value.as_str().map(super::fetch::id);
            match person.and_then(|p| (scope.person_of)(&p)) {
                Some(name) => ("contains", Y::text(&name)),
                None => return fail(),
            }
        }
        ("people", _) => return fail(),
        (_, "contains") => ("contains", scalar(value)?),
        (_, "greater_than") => ("above", scalar(value)?),
        (_, "less_than") => ("below", scalar(value)?),
        (_, op @ ("before" | "after" | "on_or_before" | "on_or_after")) => match date(value) {
            Some(day) => (op, Y::Scalar(day)),
            None => return fail(),
        },
        (_, "this_week") => ("within", Y::Scalar("this_week".to_string())),
        (_, "past_week") => ("within", Y::Scalar("past_7_days".to_string())),
        (_, "past_month") => ("within", Y::Scalar("past_30_days".to_string())),
        (_, "past_year") => ("within", Y::Scalar("past_year".to_string())),
        (_, "next_week") => ("within", Y::Scalar("next_7_days".to_string())),
        (_, "next_month") => ("within", Y::Scalar("next_30_days".to_string())),
        _ => return fail(),
    };
    return Some(Y::map(&[("property", Y::text(&name)), (operator, value)]));
}

/// A view's lines in `database.yaml`'s `views:` list, its notes as comments above it
pub fn saved_view_lines(view: &View) -> Vec<String> {
    let mut out = Vec::new();
    for note in &view.notes {
        out.push(format!("  # From Notion: {}", note.replace('\n', " ")));
    }
    let mut entries = vec![("name".to_string(), Y::text(&view.name))];
    entries.extend(view.entries.iter().cloned());
    let mut lines = Vec::new();
    emit_entries(&entries, 4, &mut lines);
    if let Some(first) = lines.first_mut() {
        *first = format!("  - {}", &first[4..]);
    }
    out.extend(lines);
    return out;
}

/// A ` ```kioku-view ` block's YAML
/// A ` ```kioku-view ` block with a tab for each view, as a Notion linked view with tabs. `database:` at the top
/// is the first tab's, and a tab of another database names its own.
pub fn tabs_yaml(tabs: &[(String, View)]) -> String {
    let mut lines = Vec::new();
    for (_, view) in tabs {
        for note in &view.notes {
            lines.push(format!(
                "# From Notion, {}: {}",
                view.name.replace('\n', " "),
                note.replace('\n', " ")
            ));
        }
    }
    let shared = tabs.first().map(|(d, _)| d.as_str()).unwrap_or_default();
    let items = tabs
        .iter()
        .map(|(database, view)| {
            let mut entries = vec![("name".to_string(), Y::text(&view.name))];
            if database != shared {
                entries.push(("database".to_string(), Y::text(database)));
            }
            entries.extend(view.entries.iter().cloned());
            return Y::Map(entries);
        })
        .collect();
    let entries = vec![
        ("database".to_string(), Y::text(shared)),
        ("tabs".to_string(), Y::List(items)),
    ];
    emit_entries(&entries, 0, &mut lines);
    return lines.iter().map(|l| format!("{l}\n")).collect();
}

pub fn block_yaml(database: &str, saved: Option<&str>, view: Option<&View>) -> String {
    let mut lines = Vec::new();
    for note in view.map(|v| v.notes.as_slice()).unwrap_or_default() {
        lines.push(format!("# From Notion: {}", note.replace('\n', " ")));
    }
    let mut entries = vec![("database".to_string(), Y::text(database))];
    if let Some(saved) = saved {
        entries.push(("view".to_string(), Y::text(saved)));
    }
    if let Some(view) = view {
        entries.extend(view.entries.iter().cloned());
    }
    emit_entries(&entries, 0, &mut lines);
    return lines.iter().map(|l| format!("{l}\n")).collect();
}
