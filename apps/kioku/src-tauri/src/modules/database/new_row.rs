//! What a new row added in a view starts with, the same for every layout: the values the view's filters ask for, so
//! the row shows in the view it was added to, and in a group the group's value, as Notion gives them. A filter reads
//! here as the query reads it, so `today` is the day the view shows and `$this` the page showing it. A filter on a
//! reverse side asks for a link the new row can't hold, since the other row stores it (format spec, section 7.3): it
//! gives the link to write there, so a row added in a view of the rows related to a page is related to it.

use crate::modules::database::dates;
use crate::modules::database::query::{Filter, FilterNode, FilterOp};
use crate::modules::database::schema::{Kind, Schema, StatusGroup};
use chrono::NaiveDate;
use kioku_format::links::target_for;
use kioku_format::views::THIS_PAGE;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;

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
    /// The sub-group inside `group` the row was added in, such as a board's row of columns; `None` outside one
    #[serde(default)]
    #[specta(optional)]
    pub sub_group: Option<NewRowGroup>,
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

/// What a new row added in a view starts with
#[derive(Debug, Clone, Default, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NewRowValues {
    /// Its values by property
    #[specta(type = HashMap<String, specta_typescript::Unknown>)]
    pub properties: Map<String, Value>,
    /// The links other rows get to it through the reverse sides the view's filters name, written in those rows
    pub links: Vec<RowLink>,
}

/// A link to a new row from another row, through a reverse side of the new row's database, as `link_row` takes one:
/// written in `target`, which holds the relation
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RowLink {
    /// The reverse side
    pub property: String,
    /// The row of the database declaring the relation, by its path
    pub target: String,
}

/// What a new row added at `place` starts with. A filter sets a value where it names one the row can hold: `is` a
/// value, a date's `is`, `on_or_before` or `on_or_after` its day, a relative day as the day, a status's `in_group` its group's first option, a multi-select's
/// `contains` an item, and a relation's `contains` a link, `$this` to the page showing the view. A reverse side's
/// `is` or `contains` gives a link from the row it names, `$this` the page showing the view when that is a row of
/// the database declaring the relation; `row` finds a row of a database by its name, as a relation's link names
/// it. Of several values the first counts, and `any:` sets nothing, since any one of its conditions would do. A
/// group with a value gives it over the filters'; the group without one leaves what they set. Other computed
/// properties get nothing.
pub fn values(
    schema: &Schema,
    place: &NewRowPlace,
    today: NaiveDate,
    row: &dyn Fn(&str, &str) -> Option<String>,
) -> NewRowValues {
    let mut values = NewRowValues::default();
    let found = Found {
        schema,
        this: place.this.as_deref(),
        today,
        row,
    };
    for node in &place.filters {
        found.read(node, &mut values);
    }
    for group in place.group.iter().chain(&place.sub_group) {
        if let Some((name, value)) = group_value(schema, group) {
            values.properties.insert(name, value);
        }
    }
    return values;
}

/// What the filters read: the database, the page showing the view, the day and how a row is found by its name
struct Found<'a> {
    schema: &'a Schema,
    this: Option<&'a str>,
    today: NaiveDate,
    row: &'a dyn Fn(&str, &str) -> Option<String>,
}

impl Found<'_> {
    /// What `node` asks for, added to `values`
    fn read(&self, node: &FilterNode, values: &mut NewRowValues) {
        match node {
            FilterNode::All { all } => {
                for node in all {
                    self.read(node, values);
                }
            }
            FilterNode::Any { .. } => {}
            FilterNode::Condition(filter) => {
                if let Some(link) = self.link(filter) {
                    if !values.links.contains(&link) {
                        values.links.push(link);
                    }
                } else if let Some((name, value)) =
                    from_filter(self.schema, filter, self.this, self.today)
                {
                    values.properties.insert(name, value);
                }
            }
        }
    }

    /// The link a reverse side's condition asks for, from the row its value names
    fn link(&self, filter: &Filter) -> Option<RowLink> {
        let property = self.schema.property(filter.property.as_deref()?)?;
        let Kind::Reverse { database, .. } = &property.kind else {
            return None;
        };
        if !matches!(filter.op, FilterOp::Is | FilterOp::Contains) {
            return None;
        }
        let value = match &filter.value {
            Value::Array(items) => items.first()?,
            value => value,
        };
        let text = value.as_str().filter(|text| !text.is_empty())?;
        let target = if text == THIS_PAGE {
            // Only a row of the database declaring the relation can hold its link
            let this = self.this?;
            let folder = this.rsplit_once('/').map_or("", |(folder, _)| folder);
            (folder == database).then(|| this.to_string())?
        } else {
            (self.row)(database, text)?
        };
        return Some(RowLink {
            property: property.name.clone(),
            target,
        });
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
        // The day itself is on or before and on or after it, so a row added in a view of the days up to today is today's
        (FilterOp::Is | FilterOp::OnOrBefore | FilterOp::OnOrAfter, Kind::Date) => {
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
        (FilterOp::Is | FilterOp::Contains, Kind::Relation { .. }) => {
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
        Kind::MultiSelect(_) | Kind::Relation { .. } => Value::Array(vec![group.value.clone()]),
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
                    },
                ),
                property("Created", Kind::Created),
                property(
                    "Week",
                    Kind::Reverse {
                        database: "weeks".into(),
                        relation: "Tasks".into(),
                    },
                ),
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
            sub_group: None,
            this: Some("weeks/2026-w44.md".into()),
            today: None,
        };
    }

    fn day(text: &str) -> NaiveDate {
        return NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    fn values_at(place: &NewRowPlace) -> Value {
        return Value::Object(values(&tasks(), place, day("2026-10-14"), &|_, _| None).properties);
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
    fn a_date_filter_up_to_or_from_a_day_gives_that_day() {
        // As Notion's: a row added in a view of the days up to today or from today on is dated today, so it shows there
        let dated = |op: &str, value: &str| {
            let filters = json!([{ "property": "Due", "op": op, "value": value }]);
            return values_at(&place(filters, None));
        };
        assert_eq!(
            dated("on_or_before", "today"),
            json!({ "Due": "2026-10-14" })
        );
        assert_eq!(
            dated("on_or_after", "today"),
            json!({ "Due": "2026-10-14" })
        );
        assert_eq!(
            dated("on_or_after", "2026-11-02"),
            json!({ "Due": "2026-11-02" })
        );
        // No one day is the day before or after, so those leave the date empty
        assert_eq!(dated("below", "today"), json!({}));
        assert_eq!(dated("above", "today"), json!({}));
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

    #[test]
    fn a_reverse_side_gives_a_link_from_the_row_it_names() {
        let row = |database: &str, name: &str| -> Option<String> {
            return (database == "weeks" && name == "Week 45").then(|| "weeks/2026-w45.md".into());
        };
        let at = |filters: Value, this: &str| {
            let mut place = place(filters, None);
            place.this = Some(this.into());
            return values(&tasks(), &place, day("2026-10-14"), &row);
        };
        let this_week = json!([{ "property": "Week", "op": "contains", "value": "$this" }]);
        let added = at(this_week.clone(), "weeks/2026-w44.md");
        assert_eq!(
            added.links,
            [RowLink {
                property: "Week".into(),
                target: "weeks/2026-w44.md".into()
            }]
        );
        // The new row holds no value for the side it doesn't store
        assert_eq!(added.properties, Map::new());
        // A page that is no row of the declaring database can't hold the link
        assert!(at(this_week, "notes/plan.md").links.is_empty());
        // A row by its name, `is` as `contains`, once however often the filters ask; none from `any:`
        let named = json!([
            { "property": "Week", "op": "is", "value": ["Week 45"] },
            { "all": [{ "property": "Week", "op": "contains", "value": "Week 45" }] },
            { "any": [{ "property": "Week", "op": "contains", "value": "$this" }] },
            { "property": "Week", "op": "contains", "value": "Nowhere" },
            { "property": "Week", "op": "does_not_contain", "value": "$this" }
        ]);
        assert_eq!(
            at(named, "weeks/2026-w44.md").links,
            [RowLink {
                property: "Week".into(),
                target: "weeks/2026-w45.md".into()
            }]
        );
    }
}
