//! What a new row added in a view starts with, the same for every layout: the values the view's filters ask for, so
//! the row shows in the view it was added to, and in a group the group's value, as Notion gives them. A filter reads
//! here as the query reads it, so `today` is the day the view shows and `$this` the page showing it.

use crate::modules::database::dates;
use crate::modules::database::query::{Filter, FilterNode, FilterOp};
use crate::modules::database::schema::{Kind, Schema, StatusGroup};
use chrono::NaiveDate;
use kioku_format::links::target_for;
use kioku_format::views::THIS_PAGE;
use serde::Deserialize;
use serde_json::{Map, Value};

/// Where a row is added: the view's filters as its query has them, the group it was added in, and the page showing
/// the view
#[derive(Debug, Clone, Default, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NewRowPlace {
    /// The database folder
    pub database: String,
    /// The view's filters in the index's form, as `query_rows` takes them
    #[serde(default)]
    pub filters: Vec<FilterNode>,
    /// The group the row was added in, such as a board's column; `None` outside a group
    #[serde(default)]
    #[specta(optional)]
    pub group: Option<NewRowGroup>,
    /// The page showing the view, which a relation filter `contains: $this` means
    #[serde(default)]
    #[specta(optional)]
    pub this: Option<String>,
    /// `YYYY-MM-DD` in the person's time zone, for relative dates; the computer's date when missing
    #[serde(default)]
    #[specta(optional)]
    pub today: Option<String>,
}

/// A group of a grouped view, as the query answered it
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NewRowGroup {
    /// The property the view groups by
    pub property: String,
    /// The group's value, `null` for the group of rows without one
    #[specta(type = specta_typescript::Unknown)]
    pub value: Value,
}

/// The properties a new row added at `place` starts with. A filter sets a value where it names one the row can
/// hold: `is` a value, a date's `today`, a status's `in_group` its group's first option, a multi-select's
/// `contains` an item, and a relation's `contains` a link, `$this` to the page showing the view. Of several values
/// the first counts, and `any:` sets nothing, since any one of its conditions would do. A group with a value gives
/// it over the filters'; the group without one leaves what they set. Computed properties get nothing.
pub fn values(schema: &Schema, place: &NewRowPlace, today: NaiveDate) -> Map<String, Value> {
    let mut values = Map::new();
    for node in &place.filters {
        from_filters(schema, node, place.this.as_deref(), today, &mut values);
    }
    if let Some(group) = &place.group {
        if let Some((name, value)) = group_value(schema, group) {
            values.insert(name, value);
        }
    }
    return values;
}

fn from_filters(
    schema: &Schema,
    node: &FilterNode,
    this: Option<&str>,
    today: NaiveDate,
    values: &mut Map<String, Value>,
) {
    match node {
        FilterNode::All { all } => {
            for node in all {
                from_filters(schema, node, this, today, values);
            }
        }
        FilterNode::Any { .. } => {}
        FilterNode::Condition(filter) => {
            if let Some((name, value)) = from_filter(schema, filter, this, today) {
                values.insert(name, value);
            }
        }
    }
}

fn from_filter(
    schema: &Schema,
    filter: &Filter,
    this: Option<&str>,
    today: NaiveDate,
) -> Option<(String, Value)> {
    let property = schema.property(filter.property.as_deref()?)?;
    let value = match &filter.value {
        Value::Array(items) => items.first()?.clone(),
        value => value.clone(),
    };
    if matches!(value, Value::Null | Value::Object(_) | Value::Array(_)) || value == "" {
        return None;
    }
    let set = match (filter.op, &property.kind) {
        (FilterOp::Is, Kind::Date) => {
            let text = value.as_str()?;
            match dates::relative_day(text, today) {
                Some(day) => Value::String(day.format("%Y-%m-%d").to_string()),
                None => value,
            }
        }
        (FilterOp::Is | FilterOp::Contains, Kind::MultiSelect(_)) => Value::Array(vec![value]),
        (FilterOp::Is, kind) if !kind.is_computed() => value,
        (FilterOp::InGroup, Kind::Status(options)) => {
            let group = StatusGroup::parse(value.as_str()?)?;
            let (option, _) = options.iter().find(|(_, of)| *of == group)?;
            Value::String(option.clone())
        }
        (
            FilterOp::Is | FilterOp::Contains,
            Kind::Relation {
                match_date: None, ..
            },
        ) => {
            let text = value.as_str()?;
            let target = if text == THIS_PAGE { this? } else { text };
            Value::Array(vec![Value::String(format!("[[{}]]", target_for(target)))])
        }
        _ => return None,
    };
    return Some((property.name.clone(), set));
}

/// The value a row in `group` has for the property the view groups by: a list's item, a checkbox's state, or the
/// option itself. `None` for the group without a value, and for a property worked out on reading.
fn group_value(schema: &Schema, group: &NewRowGroup) -> Option<(String, Value)> {
    let property = schema.property(&group.property)?;
    if group.value.is_null() || group.value == "" {
        return None;
    }
    let value = match &property.kind {
        Kind::Checkbox => Value::Bool(group.value == true || group.value == 1),
        Kind::MultiSelect(_)
        | Kind::Relation {
            match_date: None, ..
        } => Value::Array(vec![group.value.clone()]),
        kind if kind.is_computed() => return None,
        _ => group.value.clone(),
    };
    return Some((property.name.clone(), value));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::database::schema::Property;
    use serde_json::json;

    fn tasks() -> Schema {
        let property = |name: &str, kind: Kind| Property {
            name: name.into(),
            kind,
        };
        return Schema {
            properties: vec![
                property(
                    "Status",
                    Kind::Status(vec![
                        ("Not started".into(), StatusGroup::Todo),
                        ("Doing".into(), StatusGroup::Doing),
                        ("Done".into(), StatusGroup::Done),
                    ]),
                ),
                property(
                    "Tags",
                    Kind::MultiSelect(vec!["Home".into(), "Work".into()]),
                ),
                property("Due", Kind::Date),
                property("Urgent", Kind::Checkbox),
                property(
                    "Project",
                    Kind::Relation {
                        database: "projects".into(),
                        reverse: None,
                        match_date: None,
                    },
                ),
                property("Created", Kind::Created),
            ],
            ..Schema::default()
        };
    }

    fn place(filters: Value, group: Option<(&str, Value)>) -> NewRowPlace {
        return NewRowPlace {
            database: "tasks".into(),
            filters: serde_json::from_value(filters).unwrap(),
            group: group.map(|(property, value)| NewRowGroup {
                property: property.into(),
                value,
            }),
            this: Some("weeks/2026-w44.md".into()),
            today: None,
        };
    }

    fn day(text: &str) -> NaiveDate {
        return NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    fn values_at(place: &NewRowPlace) -> Value {
        return Value::Object(values(&tasks(), place, day("2026-10-14")));
    }

    #[test]
    fn a_new_row_gets_what_the_views_filters_ask_for() {
        let filters = json!([
            { "property": "Tags", "op": "contains", "value": ["Work", "Home"] },
            { "property": "Due", "op": "is", "value": "tomorrow" },
            { "all": [{ "property": "Status", "op": "in_group", "value": "doing" }] },
            { "any": [{ "property": "Urgent", "op": "is", "value": true }] },
            { "property": "Project", "op": "contains", "value": "$this" },
            { "property": "Created", "op": "is", "value": "today" },
            { "property": null, "op": "contains", "value": "Plan" }
        ]);
        assert_eq!(
            values_at(&place(filters, None)),
            json!({
                "Tags": ["Work"],
                "Due": "2026-10-15",
                "Status": "Doing",
                "Project": ["[[weeks/2026-w44]]"]
            })
        );
    }

    #[test]
    fn a_card_on_a_board_gets_its_columns_value_over_the_filters() {
        let filters = json!([
            { "property": "Status", "op": "is", "value": "Done" },
            { "property": "Tags", "op": "contains", "value": "Home" }
        ]);
        let in_column = place(filters.clone(), Some(("Status", json!("Doing"))));
        assert_eq!(
            values_at(&in_column),
            json!({ "Status": "Doing", "Tags": ["Home"] })
        );
        // The column without a value gives none, so what the filters ask for stays, as in a table's group
        let in_no_status = place(filters, Some(("Status", Value::Null)));
        assert_eq!(
            values_at(&in_no_status),
            json!({ "Status": "Done", "Tags": ["Home"] })
        );
    }

    #[test]
    fn a_groups_value_takes_the_form_its_property_holds() {
        let in_group = |property: &str, value: Value| {
            return values_at(&place(json!([]), Some((property, value))));
        };
        assert_eq!(in_group("Tags", json!("Work")), json!({ "Tags": ["Work"] }));
        assert_eq!(in_group("Urgent", json!(1)), json!({ "Urgent": true }));
        assert_eq!(in_group("Urgent", json!(false)), json!({ "Urgent": false }));
        assert_eq!(in_group("Created", json!("2026-10-14")), json!({}));
        assert_eq!(in_group("Tags", json!("")), json!({}));
    }
}
