//! Filters and sorts as agents write them to `query_database`: database.yaml's sentence form
//! (`{"property": "Status", "is": "Done"}`) or the index's own (`{"property": "Status", "op": "is", "value": "Done"}`).
//! Each is checked against the database, so a typo is an error naming it rather than a filter that quietly
//! matches nothing or is skipped.

use crate::modules::database::dates;
use crate::modules::database::definition::ViewType;
use crate::modules::database::schema::{Kind, Schema, StatusGroup};
use crate::modules::index::FilterOp;
use serde_json::{json, Value};

/// Operators as database.yaml writes them, and the index's name for each. A view reads the first of them its
/// condition has.
pub const OPERATORS: &[(&str, &str)] = &[
    ("is", "is"),
    ("is_not", "is_not"),
    ("contains", "contains"),
    ("above", "above"),
    ("below", "below"),
    ("after", "above"),
    ("before", "below"),
    ("on_or_after", "on_or_after"),
    ("on_or_before", "on_or_before"),
    ("within", "within"),
    ("in_group", "in_group"),
    ("is_empty", "is_empty"),
    ("is_not_empty", "is_not_empty"),
];

/// The index's operator by its name
pub fn operator(name: &str) -> Option<FilterOp> {
    return serde_json::from_value(Value::String(name.to_string())).ok();
}

/// `OPERATORS` with the index's operators typed, in order
pub fn operators() -> Vec<(String, FilterOp)> {
    return OPERATORS
        .iter()
        .filter_map(|(name, op)| Some((name.to_string(), operator(op)?)))
        .collect();
}

fn operator_list() -> String {
    return OPERATORS
        .iter()
        .map(|(name, _)| *name)
        .collect::<Vec<_>>()
        .join(", ");
}

/// A filter in the index's form. `folder` names the database in errors.
pub fn filter(schema: &Schema, folder: &str, node: &Value) -> Result<Value, String> {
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
                .map(|n| filter(schema, folder, n))
                .collect::<Result<Vec<_>, _>>()?;
            return Ok(json!({ group: nested }));
        }
    }
    let property = property(schema, folder, item.get("property"))?;
    let label = property.as_deref().unwrap_or("Name");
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
    // `is_empty: false` reads as "is not empty"
    if op == "is_empty" && value == json!(false) {
        op = "is_not_empty";
    }
    if op == "is_empty" || op == "is_not_empty" {
        value = Value::Null;
    } else if value.is_null() || value == json!("") {
        return Err(format!("The filter \"{label} {written}\" needs a value"));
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
            let is_day = dates::RELATIVE_DAYS.contains(&text) || dates::parse_text(text).is_some();
            if !is_day {
                return Err(format!(
                    "{value} isn't a day for {label}. Write YYYY-MM-DD, or today, yesterday or tomorrow; for a period use within."
                ));
            }
        }
        _ => {}
    }
    return Ok(json!({ "property": property, "op": op, "value": value }));
}

/// A sort in the index's form, from `order: descending` or `descending: true`
pub fn sort(schema: &Schema, folder: &str, sort: &Value) -> Result<Value, String> {
    let property = property(schema, folder, sort.get("property"))?;
    let descending = match (sort.get("descending"), sort.get("order")) {
        (Some(Value::Bool(descending)), _) => *descending,
        (None, Some(Value::String(order))) if order == "descending" => true,
        (None, Some(Value::String(order))) if order == "ascending" => false,
        (None, None) => false,
        _ => {
            return Err(format!(
                "A sort is {{\"property\": \"Rating\", \"order\": \"descending\"}}, not {sort}"
            ))
        }
    };
    return Ok(json!({ "property": property, "descending": descending }));
}

/// The property a filter or sort names: `None` for the title, which views call `Name`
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
    if name == "Name" {
        return Ok(None);
    }
    return Err(format!(
        "{folder} has no property {name:?}. {}",
        property_list(schema)
    ));
}

/// "Its properties are Name (the title), Status, …", reverse sides and computed ones included
fn property_list(schema: &Schema) -> String {
    let names: Vec<&str> = schema.properties.iter().map(|p| p.name.as_str()).collect();
    let others = if names.is_empty() {
        String::new()
    } else {
        format!(", {}", names.join(", "))
    };
    return format!("Its properties are Name (the title){others}.");
}

/// Checks a view in database.yaml or a ```kioku-view block as written there: its type, and the properties its
/// filter, sort, group_by and columns name
pub fn view(schema: &Schema, folder: &str, view: &Value) -> Result<(), String> {
    let Some(view) = view.as_object() else {
        return Err(format!(
            "A view is a mapping such as `name: Inbox`, not {view}"
        ));
    };
    if let Some(written) = view.get("type").filter(|k| !k.is_null()) {
        if written.as_str().and_then(ViewType::parse).is_none() {
            return Err(format!(
                "{written} isn't a view type. Use table, board, list or gallery."
            ));
        }
    }
    match view.get("order") {
        None | Some(Value::Null) => {}
        Some(Value::Array(items)) if items.iter().all(Value::is_string) => {}
        Some(other) => {
            return Err(format!(
                "`order` is a list of page titles in the order they show, not {other}"
            ))
        }
    }
    match view.get("filter") {
        None | Some(Value::Null) => {}
        Some(Value::Array(items)) => {
            for item in items {
                filter(schema, folder, item)?;
            }
        }
        Some(group @ Value::Object(_)) => {
            filter(schema, folder, group)?;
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
                "`sort` is a list such as [{{property: Date, order: descending}}], not {other}"
            ))
        }
    }
    match view.get("group_by") {
        None | Some(Value::Null) => {}
        Some(Value::String(none)) if none == "none" => {}
        Some(name @ Value::String(_)) => {
            property(schema, folder, Some(name))?;
        }
        Some(Value::Object(group)) => {
            if group.get("property").is_none_or(Value::is_null) {
                return Err("`group_by` names a property, such as `property: Status`".to_string());
            }
            property(schema, folder, group.get("property"))?;
            if !matches!(
                group.get("hidden"),
                None | Some(Value::Null | Value::Array(_))
            ) {
                return Err(
                    "`hidden` in `group_by` is a list of the groups a board hides, such as [Done, null]"
                        .to_string(),
                );
            }
        }
        Some(other) => {
            return Err(format!(
                "`group_by` is a property name, `property: Status` or none, not {other}"
            ))
        }
    }
    match view.get("columns") {
        None | Some(Value::Null) => {}
        Some(Value::Array(items)) => {
            let unknown: Vec<String> = items
                .iter()
                .filter(|item| {
                    let name = item.as_str().unwrap_or_default();
                    return name != "Name" && schema.property(name).is_none();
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
                    "`columns` names {what} {folder} doesn't have: {}. {}",
                    unknown.join(", "),
                    property_list(schema)
                ));
            }
        }
        Some(other) => {
            return Err(format!(
                "`columns` is a list of property names such as [Status, Date], not {other}"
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
            check(json!({ "property": "Name", "is_empty": false })).unwrap(),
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
        let error = check(json!({ "property": "Date", "within": "next_year" })).unwrap_err();
        assert!(error.contains("past_year"), "{error}");
        let error = check(json!({ "property": "Date", "after": "next week" })).unwrap_err();
        assert!(error.contains("today"), "{error}");
        let error = check(json!({ "property": "Rating", "in_group": "doing" })).unwrap_err();
        assert!(error.contains("status"), "{error}");
        assert!(check(json!({ "property": "Status", "is": "" })).is_err());
    }

    #[test]
    fn views_name_unknown_columns_groups_and_sorts() {
        let schema = schema();
        let check = |view: Value| view_check(&schema, view);
        check(json!({ "name": "Inbox", "type": "gallery", "columns": ["Name", "Status"], "group_by": "none",
            "filter": { "any": [{ "property": "Status", "in_group": "doing" }] } }))
        .unwrap();
        let error = check(json!({ "columns": ["Status", "Score"] })).unwrap_err();
        assert!(
            error.contains("\"Score\"") && error.contains("Name (the title), Status, Date, Rating"),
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
        check(json!({ "type": "board", "group_by": { "property": "Status", "hidden": ["Doing", null] } })).unwrap();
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
                &json!({ "property": "Date", "order": "descending" })
            )
            .unwrap(),
            json!({ "property": "Date", "descending": true })
        );
        assert_eq!(
            sort(&schema, "Media", &json!({ "property": "Name" })).unwrap(),
            json!({ "property": null, "descending": false })
        );
        assert!(sort(
            &schema,
            "Media",
            &json!({ "property": "Date", "order": "newest" })
        )
        .is_err());
    }
}
