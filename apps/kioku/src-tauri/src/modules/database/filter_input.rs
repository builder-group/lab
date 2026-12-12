//! Filters and sorts as agents write them to `query_database`: database.yaml's sentence form
//! (`{"property": "Status", "is": "Done"}`) or the index's own (`{"property": "Status", "op": "is", "value": "Done"}`).
//! Each is checked against the database, so a typo is an error naming it rather than a filter that quietly
//! matches nothing or is skipped.

use crate::common::format_words;
use crate::modules::database::dates;
use crate::modules::database::definition::{GroupSort, OpenPagesIn, SortDirection, ViewType};
use crate::modules::database::query::FilterOp;
use crate::modules::database::schema::{Kind, Schema, StatusGroup};
use crate::modules::database::view_query;
use kioku_format::title::TITLE_KEY;
use kioku_format::views::is_other_layout;
use serde_json::{json, Value};

/// Operators as database.yaml writes them, and the index's name for each. A view reads the first of them its
/// condition has.
pub const OPERATORS: &[(&str, &str)] = &[
    ("is", "is"),
    ("is_not", "is_not"),
    ("contains", "contains"),
    ("does_not_contain", "does_not_contain"),
    ("starts_with", "starts_with"),
    ("ends_with", "ends_with"),
    ("above", "above"),
    ("below", "below"),
    ("at_least", "on_or_after"),
    ("at_most", "on_or_before"),
    ("after", "above"),
    ("before", "below"),
    ("on_or_after", "on_or_after"),
    ("on_or_before", "on_or_before"),
    ("between", "between"),
    ("within", "within"),
    ("in_group", "in_group"),
    ("is_empty", "is_empty"),
];

/// Whether a condition written with `op` compares its property's values, so that its value may name an option:
/// any operator but a status group's and emptiness's
pub fn compares_values(op: &str) -> bool {
    return OPERATORS.iter().any(|(name, _)| *name == op) && !matches!(op, "in_group" | "is_empty");
}

/// The index's operator by its name
pub fn operator(name: &str) -> Option<FilterOp> {
    return serde_json::from_value(Value::String(name.to_string())).ok();
}

fn operator_list() -> String {
    return OPERATORS
        .iter()
        .map(|(name, _)| *name)
        .collect::<Vec<_>>()
        .join(", ");
}

/// A filter in the index's form. `folder` names the database in errors while it has no title.
pub fn filter(schema: &Schema, folder: &str, node: &Value) -> Result<Value, String> {
    return checked_filter(schema, folder, node, false);
}

/// `filter`, where a view's condition may wait for its value, like a filter just added in Notion: it hides
/// nothing until it has one
fn checked_filter(
    schema: &Schema,
    folder: &str,
    node: &Value,
    is_view: bool,
) -> Result<Value, String> {
    let Some(item) = node.as_object() else {
        return Err(format!(
            "A filter is an object such as {{\"property\": \"Status\", \"is\": \"Done\"}}, not {node}"
        ));
    };
    for group in ["any", "all"] {
        if let Some(items) = item.get(group) {
            let Some(items) = items.as_array() else {
                return Err(format!("`{group}` takes a list of filters"));
            };
            let nested = items
                .iter()
                .map(|n| checked_filter(schema, folder, n, is_view))
                .collect::<Result<Vec<_>, _>>()?;
            return Ok(json!({ group: nested }));
        }
    }
    let property = property(schema, folder, item.get("property"))?;
    let label = property.as_deref().unwrap_or(TITLE_KEY);
    let (written, mut value) = match item.get("op") {
        Some(op) => {
            let Some(op) = op.as_str() else {
                return Err(format!("`op` is an operator name, not {op}"));
            };
            let value = item.get("value").cloned().unwrap_or(Value::Null);
            (op.to_string(), value)
        }
        None => {
            let keys: Vec<&String> = item.keys().filter(|k| *k != "property").collect();
            let Some(key) = keys.first() else {
                return Err(format!(
                    "The filter on {label} has no operator. Use one of: {}.",
                    operator_list()
                ));
            };
            if keys.len() > 1 {
                let names: Vec<&str> = keys.iter().map(|k| k.as_str()).collect();
                return Err(format!(
                    "The filter on {label} has more than one operator ({}). Give each condition its own filter.",
                    names.join(", ")
                ));
            }
            (key.to_string(), item[key.as_str()].clone())
        }
    };
    let Some(mut op) = OPERATORS
        .iter()
        .find(|(name, _)| *name == written)
        .map(|(_, op)| *op)
    else {
        return Err(format!(
            "Unknown operator {written:?} in the filter on {label}. Use one of: {}.",
            operator_list()
        ));
    };
    let is_waiting = view_query::waits_for_value(&value);
    if op == "is_empty" {
        match value {
            Value::Bool(true) => {}
            Value::Bool(false) => op = "is_not_empty",
            _ => {
                return Err(format!(
                    "The filter \"{label} is_empty\" takes true or false"
                ));
            }
        }
        value = Value::Null;
    } else if is_waiting && is_view {
        return Ok(json!({ "property": property, "op": op, "value": Value::Null }));
    } else if is_waiting {
        return Err(format!("The filter \"{label} {written}\" needs a value"));
    }
    if value.is_array() && !matches!(op, "is" | "is_not" | "contains" | "does_not_contain") {
        return Err(format!(
            "The filter \"{label} {written}\" takes one value; a list works with is, is_not, contains and does_not_contain"
        ));
    }
    let kind = property
        .as_deref()
        .and_then(|name| schema.property(name))
        .map(|p| &p.kind);
    let text = value.as_str().unwrap_or_default();
    match op {
        "in_group" => {
            if !matches!(kind, Some(Kind::Status(_))) {
                return Err(format!(
                    "in_group works on status properties, and {label} isn't one"
                ));
            }
            if StatusGroup::parse(text).is_none() {
                return Err(format!(
                    "{value} isn't a status group. Use todo, doing or done."
                ));
            }
        }
        "within" => {
            if !dates::WINDOWS.contains(&text) {
                return Err(format!(
                    "{value} isn't a relative date for within. Use one of: {}.",
                    dates::WINDOWS.join(", ")
                ));
            }
        }
        "above" | "below" | "on_or_after" | "on_or_before" | "is" | "is_not"
            if kind.is_some_and(Kind::is_date) =>
        {
            if !is_day(text) {
                return Err(format!(
                    "{value} isn't a day for {label}. Write YYYY-MM-DD, or {}; for a period use within.",
                    format_words::listed(&relative_days(), "or")
                ));
            }
        }
        "between" => {
            if !kind.is_some_and(Kind::is_date) {
                return Err(format!("between works on dates, and {label} isn't one"));
            }
            let side = |key: &str| value.get(key).and_then(Value::as_str).unwrap_or_default();
            if !is_day(side("start")) || !is_day(side("end")) {
                return Err(format!(
                    "between takes {{ start, end }}, each a day such as 2026-12-01 or today, not {value}"
                ));
            }
        }
        _ => {}
    }
    return Ok(json!({ "property": property, "op": op, "value": value }));
}

/// Notes on the values a filter compares a select, multi-select or status property with that aren't among its
/// options, with the options it has. Such a value is no error, since a row may hold a value another app wrote, but
/// one an agent mistyped matches nothing, so its answer says so.
pub fn values_not_options(schema: &Schema, node: &Value) -> Vec<String> {
    let mut notes = Vec::new();
    for group in ["any", "all"] {
        if let Some(items) = node.get(group).and_then(Value::as_array) {
            for item in items {
                notes.extend(values_not_options(schema, item));
            }
            return notes;
        }
    }
    let Some(name) = node.get("property").and_then(Value::as_str) else {
        return notes;
    };
    let Some(options) = schema.property(name).and_then(|p| p.kind.options()) else {
        return notes;
    };
    let compared = match node.get("op").and_then(Value::as_str) {
        Some(op) => compares_values(op).then(|| node.get("value")).flatten(),
        None => node
            .as_object()
            .and_then(|item| item.iter().find(|(key, _)| compares_values(key)))
            .map(|(_, value)| value),
    };
    let values: Vec<&str> = match compared {
        Some(Value::String(value)) => vec![value.as_str()],
        Some(Value::Array(values)) => values.iter().filter_map(Value::as_str).collect(),
        _ => Vec::new(),
    };
    for value in values {
        if !value.is_empty() && !options.iter().any(|option| option == value) {
            let listed: Vec<&str> = options.iter().map(String::as_str).collect();
            notes.push(format!(
                "{value:?} isn't an option of {name}, whose options are {}.",
                format_words::listed(&listed, "and")
            ));
        }
    }
    return notes;
}

/// A day a date filter takes: `YYYY-MM-DD`, or a relative day such as today or one_week_ago
fn is_day(text: &str) -> bool {
    return relative_days().contains(&text) || dates::parse_text(text).is_some();
}

/// The words of the relative days a date filter takes
fn relative_days() -> Vec<&'static str> {
    return dates::RELATIVE_DAYS.iter().map(|day| day.name).collect();
}

/// A sort in the index's form, a mapping of `property` and `direction`
pub fn sort(schema: &Schema, folder: &str, sort: &Value) -> Result<Value, String> {
    let Some(written) = sort.as_object() else {
        return Err(format!(
            "A sort is {{\"property\": \"Date\", \"direction\": \"descending\"}}, not {sort}"
        ));
    };
    let property = property(schema, folder, sort.get("property"))?;
    let label = property.as_deref().unwrap_or(TITLE_KEY);
    if let Some(key) = written
        .keys()
        .find(|key| *key != "property" && *key != "direction")
    {
        return Err(format!(
            "A sort has `property` and `direction`, not `{key}`: {{\"property\": \"{label}\", \"direction\": \"descending\"}}"
        ));
    }
    let direction = match sort.get("direction") {
        None => Some(SortDirection::Ascending),
        Some(word) => word.as_str().and_then(SortDirection::parse),
    };
    return match direction {
        Some(direction) => Ok(json!({ "property": property, "direction": direction.name() })),
        None => Err(format!(
            "The sort on {label} goes ascending or descending, not {}",
            sort["direction"]
        )),
    };
}

/// The property `name` names, as a filter's or sort's does, `None` for the title: an error lists the database's
/// properties when it has none of that name
pub fn named_property(schema: &Schema, folder: &str, name: &str) -> Result<Option<String>, String> {
    return property(schema, folder, Some(&Value::String(name.to_string())));
}

/// The property a filter or sort names: `None` for the title, which views call `title`
fn property(
    schema: &Schema,
    folder: &str,
    value: Option<&Value>,
) -> Result<Option<String>, String> {
    let name = match value {
        None | Some(Value::Null) => return Ok(None),
        Some(Value::String(name)) => name.as_str(),
        Some(other) => return Err(format!("`property` is a name, not {other}")),
    };
    if schema.property(name).is_some() {
        return Ok(Some(name.to_string()));
    }
    if name == TITLE_KEY {
        return Ok(None);
    }
    return Err(format!(
        "{} has no property {name:?}. {}",
        database_name(schema, folder),
        property_list(schema)
    ));
}

/// How errors name the database: its title, or its folder while it is untitled
fn database_name<'a>(schema: &'a Schema, folder: &'a str) -> &'a str {
    return if schema.title.trim().is_empty() {
        folder
    } else {
        &schema.title
    };
}

/// "Its properties are title, Status, …", reverse sides and computed ones included
fn property_list(schema: &Schema) -> String {
    let names: Vec<&str> = schema.properties.iter().map(|p| p.name.as_str()).collect();
    let others = if names.is_empty() {
        String::new()
    } else {
        format!(", {}", names.join(", "))
    };
    return format!("Its properties are title{others}.");
}

/// Checks a view in database.yaml or a ```kioku.view block as written there: its type, and the properties its
/// filter, sort, group_by and columns name
pub fn view(schema: &Schema, folder: &str, view: &Value) -> Result<(), String> {
    let Some(view) = view.as_object() else {
        return Err(format!(
            "A view is a mapping such as `name: Inbox`, not {view}"
        ));
    };
    if let Some(written) = view.get("type").filter(|k| !k.is_null()) {
        let is_layout = written
            .as_str()
            .is_some_and(|name| ViewType::parse(name).is_some() || is_other_layout(name));
        if !is_layout {
            return Err(format!(
                "{written} isn't a view type. Use {}.",
                crate::common::format_words::view_types()
            ));
        }
    }
    match view.get("order") {
        None | Some(Value::Null) => {}
        Some(Value::Array(items)) if items.iter().all(Value::is_string) => {}
        Some(other) => {
            return Err(format!(
                "`order` is a list of the rows' file names in the order they show, not {other}"
            ))
        }
    }
    match view.get("filter") {
        None | Some(Value::Null) => {}
        Some(Value::Array(items)) => {
            for item in items {
                checked_filter(schema, folder, item, true)?;
            }
        }
        Some(group @ Value::Object(_)) => {
            checked_filter(schema, folder, group, true)?;
        }
        Some(other) => return Err(format!("`filter` is a list of conditions, not {other}")),
    }
    match view.get("sort") {
        None | Some(Value::Null) => {}
        Some(Value::Array(items)) => {
            for item in items {
                sort(schema, folder, item)?;
            }
        }
        Some(other) => {
            return Err(format!(
                "`sort` is a list such as [{{property: Date, direction: descending}}], not {other}"
            ))
        }
    }
    for key in ["group_by", "sub_group_by"] {
        grouping(schema, folder, key, view.get(key))?;
    }
    match view.get("open") {
        None | Some(Value::Null) => {}
        Some(Value::String(open)) if OpenPagesIn::parse(open).is_some() => {}
        Some(other) => {
            return Err(format!(
                "`open` is side_peek, center_peek or full_page, not {other}"
            ))
        }
    }
    match view.get("limit") {
        None | Some(Value::Null) => {}
        Some(limit)
            if limit
                .as_u64()
                .is_some_and(|n| n > 0 && u32::try_from(n).is_ok()) => {}
        Some(other) => {
            return Err(format!(
                "`limit` is how many rows show before Load more, such as 25, not {other}"
            ))
        }
    }
    for key in ["date", "end_date"] {
        match view.get(key) {
            None | Some(Value::Null) => {}
            Some(name) => {
                property(schema, folder, Some(name))?;
            }
        }
    }
    check_names(schema, folder, "columns", view.get("columns"))?;
    // `wrap: true` wraps every column, `false` none
    if !matches!(view.get("wrap"), Some(Value::Bool(_))) {
        check_names(schema, folder, "wrap", view.get("wrap"))?;
    }
    for key in ["show_vertical_lines", "show_page_icon"] {
        match view.get(key) {
            None | Some(Value::Null | Value::Bool(_)) => {}
            Some(other) => return Err(format!("`{key}` is true or false, not {other}")),
        }
    }
    match view.get("frozen_columns") {
        None | Some(Value::Null) => {}
        Some(count) if count.as_u64().is_some_and(|n| u32::try_from(n).is_ok()) => {}
        Some(other) => {
            return Err(format!(
                "`frozen_columns` is how many columns from the title stay in place, such as 2, not {other}"
            ))
        }
    }
    match view.get("widths") {
        None | Some(Value::Null) => {}
        Some(Value::Object(widths)) => {
            let not_px = widths
                .iter()
                .find(|(_, width)| width.as_u64().is_none_or(|w| w == 0 || w > u64::from(u32::MAX)));
            if let Some((name, width)) = not_px {
                return Err(format!(
                    "`widths` gives a column its width in px, such as `{name}: 120`, not {width}"
                ));
            }
            let names = widths.keys().map(|name| Value::String(name.clone())).collect();
            check_names(schema, folder, "widths", Some(&Value::Array(names)))?;
        }
        Some(other) => {
            return Err(format!(
                "`widths` maps property names to widths in px, such as {{ title: 280, Status: 120 }}, not {other}"
            ))
        }
    }
    return Ok(());
}

/// A view's `group_by:` or `sub_group_by:`, `key`, names a property the database has, in one of its forms
fn grouping(schema: &Schema, folder: &str, key: &str, value: Option<&Value>) -> Result<(), String> {
    match value {
        None | Some(Value::Null) => {}
        Some(name @ Value::String(_)) => {
            property(schema, folder, Some(name))?;
        }
        Some(Value::Object(group)) => {
            if group.get("property").is_none_or(Value::is_null) {
                return Err(format!(
                    "`{key}` names a property, such as `property: Status`"
                ));
            }
            property(schema, folder, group.get("property"))?;
            if !matches!(group.get("sort"), None | Some(Value::Null))
                && group
                    .get("sort")
                    .and_then(Value::as_str)
                    .and_then(GroupSort::parse)
                    .is_none()
            {
                return Err(format!(
                    "`sort` in `{key}` is manual, ascending or descending"
                ));
            }
            if !matches!(
                group.get("colors"),
                None | Some(Value::Null | Value::Bool(_))
            ) {
                return Err(format!("`colors` in `{key}` is true or false"));
            }
            if !matches!(
                group.get("hide"),
                None | Some(Value::Null | Value::Array(_))
            ) {
                return Err(format!(
                    "`hide` in `{key}` is a list of the groups a view hides, such as [Done, null]"
                ));
            }
        }
        Some(other) => {
            return Err(format!(
                "`{key}` is a property name, `property: Status` or none, not {other}"
            ))
        }
    }
    return Ok(());
}

/// A view's list of property names, `columns:` or `wrap:`, names only properties the database has
fn check_names(
    schema: &Schema,
    folder: &str,
    key: &str,
    names: Option<&Value>,
) -> Result<(), String> {
    match names {
        None | Some(Value::Null) => {}
        Some(Value::Array(items)) => {
            let unknown: Vec<String> = items
                .iter()
                .filter(|item| {
                    let name = item.as_str().unwrap_or_default();
                    return name != TITLE_KEY && schema.property(name).is_none();
                })
                .map(|item| match item {
                    Value::String(name) => format!("{name:?}"),
                    other => other.to_string(),
                })
                .collect();
            if !unknown.is_empty() {
                let what = if unknown.len() == 1 {
                    "a property"
                } else {
                    "properties"
                };
                return Err(format!(
                    "`{key}` names {what} {} doesn't have: {}. {}",
                    database_name(schema, folder),
                    unknown.join(", "),
                    property_list(schema)
                ));
            }
        }
        Some(other) => {
            return Err(format!(
                "`{key}` is a list of property names such as [Status, Date], not {other}"
            ))
        }
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::database::schema;

    fn schema() -> Schema {
        return schema::parse(
            "properties:\n  - name: Status\n    type: status\n    options:\n      - { name: Doing, group: doing }\n  - name: Date\n    type: date\n  - name: Rating\n    type: number\n",
        );
    }

    fn check(node: Value) -> Result<Value, String> {
        return filter(&schema(), "Media", &node);
    }

    #[test]
    fn reads_the_sentence_form_like_database_yaml() {
        assert_eq!(
            check(json!({ "property": "Date", "on_or_after": "today" })).unwrap(),
            json!({ "property": "Date", "op": "on_or_after", "value": "today" })
        );
        assert_eq!(
            check(json!({ "property": "Date", "after": "2026-11-01" })).unwrap()["op"],
            json!("above")
        );
        assert_eq!(
            check(json!({ "property": "title", "is_empty": false })).unwrap(),
            json!({ "property": null, "op": "is_not_empty", "value": null })
        );
        let nested = check(json!({ "any": [
            { "property": "Status", "in_group": "doing" },
            { "property": "Rating", "op": "above", "value": 3 }
        ] }))
        .unwrap();
        assert_eq!(nested["any"][1]["op"], json!("above"));
    }

    #[test]
    fn names_what_it_does_not_know() {
        let error = check(json!({ "property": "Stauts", "is": "Doing" })).unwrap_err();
        assert!(
            error.contains("\"Stauts\"") && error.contains("Status, Date, Rating"),
            "{error}"
        );
        let error = check(json!({ "property": "Status", "equals": "Doing" })).unwrap_err();
        assert!(
            error.contains("\"equals\"") && error.contains("on_or_after"),
            "{error}"
        );
        let error = check(json!({ "property": "Date", "within": "next_decade" })).unwrap_err();
        assert!(error.contains("past_365_days"), "{error}");
        for (op, value) in [("is_not_empty", json!(true)), ("is_empty", json!("yes"))] {
            assert!(
                check(json!({ "property": "Date", op: value })).is_err(),
                "{op}"
            );
        }
        let error = check(json!({ "property": "Date", "after": "next week" })).unwrap_err();
        assert!(error.contains("today"), "{error}");
        let error = check(json!({ "property": "Rating", "in_group": "doing" })).unwrap_err();
        assert!(error.contains("status"), "{error}");
        assert!(check(json!({ "property": "Status", "is": "" })).is_err());
    }

    #[test]
    fn checks_lists_and_spans_of_days() {
        assert_eq!(
            check(json!({ "property": "Rating", "at_least": 3 })).unwrap()["op"],
            json!("on_or_after")
        );
        check(json!({ "property": "Status", "is_not": ["Doing", "Done"] })).unwrap();
        check(json!({ "property": "Date", "between": { "start": "today", "end": "2026-12-31" } }))
            .unwrap();
        let error =
            check(json!({ "property": "Date", "between": { "start": "today" } })).unwrap_err();
        assert!(error.contains("start, end"), "{error}");
        let error = check(json!({ "property": "Rating", "above": [1, 2] })).unwrap_err();
        assert!(error.contains("one value"), "{error}");
        assert!(check(json!({ "property": "Status", "is": [] })).is_err());
    }

    #[test]
    fn views_name_unknown_columns_groups_and_sorts() {
        let schema = schema();
        let check = |view: Value| view_check(&schema, view);
        check(json!({ "name": "Inbox", "type": "gallery", "columns": ["title", "Status"], "group_by": "Status",
            "filter": { "any": [{ "property": "Status", "in_group": "doing" }] } }))
        .unwrap();
        let error = check(json!({ "columns": ["Status", "Score"] })).unwrap_err();
        assert!(
            error.contains("\"Score\"") && error.contains("title, Status, Date, Rating"),
            "{error}"
        );
        assert!(check(json!({ "group_by": { "property": "Stage" } }))
            .unwrap_err()
            .contains("\"Stage\""));
        assert!(check(json!({ "sort": [{ "property": "Year" }] }))
            .unwrap_err()
            .contains("\"Year\""));
        assert!(check(json!({ "type": "kanban" }))
            .unwrap_err()
            .contains("table, board, list"));
        check(json!({ "type": "board", "group_by": { "property": "Status", "hide": ["Doing", null] } })).unwrap();
        check(json!({ "open": "center_peek", "wrap": ["Status"],
            "group_by": { "property": "Status", "sort": "descending", "colors": false } }))
        .unwrap();
        assert!(check(json!({ "open": "popup" }))
            .unwrap_err()
            .contains("side_peek"));
        assert!(check(json!({ "wrap": ["Notes"] }))
            .unwrap_err()
            .contains("`wrap`"));
        check(json!({ "wrap": true, "show_vertical_lines": false, "show_page_icon": false }))
            .unwrap();
        assert!(check(json!({ "show_page_icon": "no" }))
            .unwrap_err()
            .contains("`show_page_icon`"));
        check(json!({ "widths": { "title": 280, "Status": 120 }, "frozen_columns": 2 })).unwrap();
        assert!(check(json!({ "frozen_columns": -1 }))
            .unwrap_err()
            .contains("`frozen_columns`"));
        assert!(check(json!({ "widths": { "Notes": 120 } }))
            .unwrap_err()
            .contains("`widths`"));
        assert!(check(json!({ "widths": { "Status": "wide" } })).is_err());
        assert!(check(json!({ "group_by": { "property": "Status", "sort": "newest" } })).is_err());
        // A filter just added waits for its value without a problem, inside groups too
        check(json!({ "filter": [{ "property": "Status", "is": null },
            { "any": [{ "property": "Rating", "above": "" }] }] }))
        .unwrap();
    }

    fn view_check(schema: &Schema, value: Value) -> Result<(), String> {
        return view(schema, "Media", &value);
    }

    #[test]
    fn sorts_take_an_order_or_a_flag() {
        let schema = schema();
        assert_eq!(
            sort(
                &schema,
                "Media",
                &json!({ "property": "Date", "direction": "descending" })
            )
            .unwrap(),
            json!({ "property": "Date", "direction": "descending" })
        );
        assert_eq!(
            sort(&schema, "Media", &json!({ "property": "title" })).unwrap(),
            json!({ "property": null, "direction": "ascending" })
        );
        // Each mistake named with how to write it, the property's own name in the example
        let key = sort(
            &schema,
            "Media",
            &json!({ "property": "Date", "order": "newest" }),
        )
        .unwrap_err();
        assert!(
            key.contains("not `order`") && key.contains("\"property\": \"Date\""),
            "{key}"
        );
        let direction = sort(
            &schema,
            "Media",
            &json!({ "property": "Date", "direction": "up" }),
        )
        .unwrap_err();
        assert_eq!(
            direction,
            "The sort on Date goes ascending or descending, not \"up\""
        );
    }
}
