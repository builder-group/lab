//! A data source's properties as `database.yaml` declares them, and a row's values as its frontmatter holds them.
//!
//! Types, options with their colors and order, status groups, number formats, relations with their other side,
//! rollups and formulas come from the schema. A formula Kioku's language doesn't read, a rollup whose function it
//! doesn't have, and created and edited times keep their values as stored properties, listed in the report.

use super::Rules;
use crate::notion::values::{date_range, yaml_date, yaml_number, DateValue};
use kioku_format::database::{NumberFormat, PropertyType, StatusGroup};
use kioku_format::title::TITLE_KEY;
use kioku_format::yaml::{self, Hash, Yaml};
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct Prop {
    pub id: String,
    /// The name in Notion
    pub source: String,
    /// The name in Kioku
    pub name: String,
    pub kind: Kind,
    /// The schema's entry
    pub def: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Kind {
    Title,
    /// Stored in the frontmatter as this Kioku type
    Value(PropertyType),
    Relation {
        target: String,
        reverse: Option<String>,
    },
    /// The other side of a two-way relation, declared by the target as `reverse:`
    ReverseOf,
    Rollup {
        relation: String,
        property: String,
        function: &'static str,
    },
    Formula(String),
    /// Computed in Notion, kept here as the values it had, with why
    Stored(&'static str, String),
    Dropped(String),
}

#[derive(Debug, Clone, Default)]
pub struct Schema {
    pub props: Vec<Prop>,
}

impl Schema {
    /// The property a view or formula names, by id or by name. A data source writes ids URL-encoded, `Iq%3FS`, and
    /// its views as they are, `Iq?S`.
    pub fn find(&self, key: &str) -> Option<&Prop> {
        let decode = |id: &str| {
            percent_encoding::percent_decode_str(id)
                .decode_utf8_lossy()
                .into_owned()
        };
        let decoded = decode(key);
        self.props
            .iter()
            .find(|p| p.id == key || decode(&p.id) == decoded)
            .or_else(|| self.props.iter().find(|p| p.source == key))
    }

    /// The name a view's condition, sort or column uses: `title` for the title
    pub fn view_name(&self, key: &str) -> Option<String> {
        let prop = self.find(key)?;
        match &prop.kind {
            Kind::Title => Some(TITLE_KEY.to_string()),
            Kind::Dropped(_) => None,
            _ => Some(prop.name.clone()),
        }
    }
}

/// The schema of a data source, with names for Kioku and types decided. `imported` tells whether a relation's
/// target data source is imported.
pub fn read(source: &Value, imported: &dyn Fn(&str) -> bool, rules: &dyn Rules) -> Schema {
    let mut entries: Vec<(&String, &Value)> = source["properties"]
        .as_object()
        .map(|m| m.iter().collect())
        .unwrap_or_default();
    entries.sort_by_key(|(name, _)| name.to_lowercase());
    let mut props: Vec<Prop> = Vec::new();
    for (source_name, def) in entries {
        let kind_name = def["type"].as_str().unwrap_or_default();
        let name = crate::notion::property_name(source_name);
        let kind = match kind_name {
            "title" => Kind::Title,
            "rich_text" | "unique_id" | "place" | "created_by" | "last_edited_by" => {
                Kind::Value(PropertyType::Text)
            }
            "files" => Kind::Value(PropertyType::Files),
            "number" => Kind::Value(PropertyType::Number),
            "select" => Kind::Value(PropertyType::Select),
            "multi_select" | "people" => Kind::Value(PropertyType::MultiSelect),
            "status" => Kind::Value(PropertyType::Status),
            "date" => Kind::Value(PropertyType::Date),
            "checkbox" => Kind::Value(PropertyType::Checkbox),
            "url" => Kind::Value(PropertyType::Url),
            "email" => Kind::Value(PropertyType::Email),
            "phone_number" => Kind::Value(PropertyType::Phone),
            "created_time" | "last_edited_time" => Kind::Stored(
                "date",
                "Kioku's created and edited times come from versions, so Notion's are kept as dates".to_string(),
            ),
            "relation" => {
                let target = def["relation"]["data_source_id"]
                    .as_str()
                    .map(super::fetch::id)
                    .unwrap_or_default();
                if imported(&target) {
                    Kind::Relation {
                        target,
                        reverse: None,
                    }
                } else {
                    Kind::Dropped("its database isn't shared with the integration".to_string())
                }
            }
            "formula" => {
                let expression = def["formula"]["expression"].as_str().unwrap_or_default();
                Kind::Formula(expression.to_string())
            }
            "rollup" => Kind::Rollup {
                relation: def["rollup"]["relation_property_id"]
                    .as_str()
                    .unwrap_or_default()
                    .to_string(),
                property: def["rollup"]["rollup_property_id"]
                    .as_str()
                    .unwrap_or_default()
                    .to_string(),
                function: "",
            },
            "button" => Kind::Dropped("buttons have no value".to_string()),
            other => Kind::Dropped(format!("Kioku has no {other} property")),
        };
        props.push(Prop {
            id: def["id"].as_str().unwrap_or(source_name).to_string(),
            source: source_name.clone(),
            name,
            kind,
            def: def.clone(),
        });
    }
    let mut schema = Schema { props };
    let renames: Vec<(String, String)> = schema
        .props
        .iter()
        .map(|p| {
            let name = if p.kind == Kind::Title {
                TITLE_KEY.to_string()
            } else {
                p.name.clone()
            };
            (p.source.clone(), name)
        })
        .collect();
    let ids: Vec<(String, String)> = schema
        .props
        .iter()
        .map(|p| (p.id.clone(), p.source.clone()))
        .collect();
    for n in 0..schema.props.len() {
        if let Kind::Formula(expression) = &schema.props[n].kind {
            let expression = rename_props(&property_refs(expression, &ids), &renames);
            schema.props[n].kind = match rules.check_formula(&expression) {
                Ok(_) => Kind::Formula(expression),
                Err(why) => Kind::Stored(
                    "text",
                    format!(
                        "Kioku's formulas don't read `{}`: {why}",
                        schema.props[n].def["formula"]["expression"]
                            .as_str()
                            .unwrap_or_default()
                    ),
                ),
            };
        }
    }
    schema
}

/// Notion's API writes some properties in an expression by id, `{{notion:block_property:<id>:<data source>:<…>}}`;
/// each becomes `prop("Name")` of the database's property with that id. One the database doesn't have stays, so
/// the formula doesn't parse and keeps its values.
fn property_refs(expression: &str, ids: &[(String, String)]) -> String {
    const START: &str = "{{notion:block_property:";
    let mut out = String::with_capacity(expression.len());
    let mut rest = expression;
    while let Some(at) = rest.find(START) {
        out.push_str(&rest[..at]);
        let after = &rest[at + START.len()..];
        let Some(end) = after.find("}}") else {
            rest = &rest[at..];
            break;
        };
        let id = after[..end].split(':').next().unwrap_or_default();
        match ids.iter().find(|(p, _)| p == id) {
            Some((_, name)) => out.push_str(&format!("prop(\"{}\")", name.replace('"', "\\\""))),
            None => out.push_str(&rest[at..at + START.len() + end + 2]),
        }
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    out
}

/// `prop("Old")` as `prop("New")` for every property whose name changed in Kioku, the title as `title`
fn rename_props(expression: &str, renames: &[(String, String)]) -> String {
    let mut out = expression.to_string();
    // Placeholders first, so a rename to a name another property had isn't renamed again
    for (n, (from, to)) in renames.iter().enumerate() {
        if from != to {
            out = out.replace(&format!("prop(\"{from}\")"), &format!("prop(\"\u{0}{n}\")"));
        }
    }
    for (n, (_, to)) in renames.iter().enumerate() {
        out = out.replace(&format!("prop(\"\u{0}{n}\")"), &format!("prop(\"{to}\")"));
    }
    out
}

/// Rollups named by their relation's and target's Kioku names, with Kioku's function; kept as values otherwise
pub fn resolve_rollups(schemas: &mut HashMap<String, Schema>) {
    let snapshot = schemas.clone();
    for schema in schemas.values_mut() {
        let lookup = schema.clone();
        for prop in &mut schema.props {
            let Kind::Rollup {
                relation, property, ..
            } = &prop.kind
            else {
                continue;
            };
            let function =
                rollup_function(prop.def["rollup"]["function"].as_str().unwrap_or_default());
            let relation_prop = lookup.find(relation);
            let target = relation_prop.and_then(|r| match &r.kind {
                Kind::Relation { target, .. } => Some(target.clone()),
                Kind::ReverseOf => r.def["relation"]["data_source_id"]
                    .as_str()
                    .map(super::fetch::id),
                _ => None,
            });
            let target_name = target
                .as_ref()
                .and_then(|t| snapshot.get(t))
                .and_then(|s| s.view_name(property));
            prop.kind = match (relation_prop, target_name, function) {
                (Some(relation), Some(target_name), Some(function)) => Kind::Rollup {
                    relation: relation.name.clone(),
                    property: target_name,
                    function,
                },
                (_, _, None) => Kind::Stored(
                    "text",
                    format!(
                        "Kioku's rollups have no `{}`",
                        prop.def["rollup"]["function"].as_str().unwrap_or_default()
                    ),
                ),
                _ => Kind::Stored(
                    "text",
                    "its relation or property isn't imported".to_string(),
                ),
            };
        }
    }
}

fn rollup_function(notion: &str) -> Option<&'static str> {
    Some(match notion {
        "count" => "count",
        "count_values" | "not_empty" => "count_values",
        "sum" => "sum",
        "average" => "average",
        "min" | "earliest_date" => "min",
        "max" | "latest_date" => "max",
        "checked" => "checked",
        "unchecked" => "unchecked",
        "percent_checked" => "percent_checked",
        "show_original" | "show_unique" => "show",
        _ => return None,
    })
}

/// Notion's currency formats by ISO code
fn currency(format: &str) -> Option<&'static str> {
    Some(match format {
        "dollar" => "USD",
        "australian_dollar" => "AUD",
        "canadian_dollar" => "CAD",
        "singapore_dollar" => "SGD",
        "euro" => "EUR",
        "pound" => "GBP",
        "yen" => "JPY",
        "ruble" => "RUB",
        "rupee" => "INR",
        "won" => "KRW",
        "yuan" => "CNY",
        "real" => "BRL",
        "lira" => "TRY",
        "rupiah" => "IDR",
        "franc" => "CHF",
        "hong_kong_dollar" => "HKD",
        "new_zealand_dollar" => "NZD",
        "krona" => "SEK",
        "norwegian_krone" => "NOK",
        "mexican_peso" => "MXN",
        "rand" => "ZAR",
        "new_taiwan_dollar" => "TWD",
        "danish_krone" => "DKK",
        "zloty" => "PLN",
        "baht" => "THB",
        "forint" => "HUF",
        "koruna" => "CZK",
        "shekel" => "ILS",
        "chilean_peso" => "CLP",
        "philippine_peso" => "PHP",
        "dirham" => "AED",
        "colombian_peso" => "COP",
        "riyal" => "SAR",
        "ringgit" => "MYR",
        "leu" => "RON",
        "argentine_peso" => "ARS",
        "uruguayan_peso" => "UYU",
        "peruvian_sol" => "PEN",
        _ => return None,
    })
}

/// The status group of each option, by the group's place: Notion's first group is to do, its second doing, and
/// the rest done, whatever their names
pub fn status_groups(def: &Value) -> HashMap<String, StatusGroup> {
    let mut out = HashMap::new();
    let options: HashMap<String, String> = def["status"]["options"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|o| {
            Some((
                o["id"].as_str()?.to_string(),
                o["name"].as_str()?.to_string(),
            ))
        })
        .collect();
    for (n, group) in def["status"]["groups"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
    {
        let kioku = group_kind(n);
        for option in group["option_ids"].as_array().into_iter().flatten() {
            if let Some(name) = option.as_str().and_then(|o| options.get(o)) {
                out.insert(name.clone(), kioku);
            }
        }
    }
    out
}

pub fn group_kind(n: usize) -> StatusGroup {
    match n {
        0 => StatusGroup::Todo,
        1 => StatusGroup::Doing,
        _ => StatusGroup::Done,
    }
}

/// The status group a group's name in Notion means, by its place among the property's groups
pub fn group_named(def: &Value, name: &str) -> Option<StatusGroup> {
    let groups = def["status"]["groups"].as_array()?;
    let n = groups.iter().position(|g| {
        g["name"]
            .as_str()
            .is_some_and(|g| g.eq_ignore_ascii_case(name))
    })?;
    Some(group_kind(n))
}

/// The options of a status group by its name in Notion, in the property's order
pub fn group_options(def: &Value, name: &str) -> Vec<String> {
    let group = def["status"]["groups"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|g| {
            g["name"]
                .as_str()
                .is_some_and(|g| g.eq_ignore_ascii_case(name))
        });
    let ids: Vec<&Value> = group
        .and_then(|g| g["option_ids"].as_array())
        .into_iter()
        .flatten()
        .collect();
    def["status"]["options"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|o| ids.contains(&&o["id"]))
        .filter_map(|o| o["name"].as_str().map(str::to_string))
        .collect()
}

/// Whether a status has an option of this name
pub fn is_status_option(def: &Value, name: &str) -> bool {
    let mut options = def["status"]["options"].as_array().into_iter().flatten();
    options.any(|o| o["name"].as_str() == Some(name))
}

/// The property as `database.yaml` declares it, or `None` for one that isn't declared
pub fn declaration(
    prop: &Prop,
    folder_of: &dyn Fn(&str) -> Option<String>,
    stored_type: PropertyType,
) -> Option<Yaml> {
    let text = |value: &str| Yaml::String(value.to_string());
    let mut out = Hash::new();
    out.insert(text("name"), text(&prop.name));
    let mut set = |key: &str, value: Yaml| {
        out.insert(text(key), value);
    };
    let option = |option: &Value, group: Option<StatusGroup>| -> Option<Yaml> {
        let mut fields = Hash::new();
        fields.insert(text("name"), text(option["name"].as_str()?));
        if let Some(group) = group {
            fields.insert(text("group"), text(group.name()));
        }
        if let Some(color) = option["color"].as_str() {
            fields.insert(text("color"), text(color));
        }
        Some(Yaml::Hash(fields))
    };
    match &prop.kind {
        Kind::Title | Kind::ReverseOf | Kind::Dropped(_) => return None,
        Kind::Value(kind) => {
            set("type", text(kind.name()));
            let notion = prop.def["type"].as_str().unwrap_or_default();
            let options: Vec<Yaml> = match notion {
                "select" | "multi_select" => prop.def[notion]["options"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|o| option(o, None))
                    .collect(),
                "status" => {
                    let groups = status_groups(&prop.def);
                    prop.def["status"]["options"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|o| {
                            let group = o["name"].as_str().and_then(|n| groups.get(n)).copied();
                            option(o, Some(group.unwrap_or(StatusGroup::Todo)))
                        })
                        .collect()
                }
                _ => Vec::new(),
            };
            if !options.is_empty() {
                set("options", Yaml::Array(options));
            }
            if notion == "number" {
                let format = prop.def["number"]["format"].as_str().unwrap_or_default();
                if format == "percent" {
                    set("format", text(NumberFormat::Percent.name()));
                } else if let Some(code) = currency(format) {
                    set("format", text(NumberFormat::Currency.name()));
                    set("currency", text(code));
                }
            }
        }
        Kind::Relation { target, reverse } => {
            set("type", text(PropertyType::Relation.name()));
            set("database", text(&folder_of(target)?));
            if let Some(reverse) = reverse {
                set("reverse", text(reverse));
            }
        }
        Kind::Rollup {
            relation,
            property,
            function,
        } => {
            set("type", text(PropertyType::Rollup.name()));
            set("relation", text(relation));
            set("property", text(property));
            set("function", text(function));
        }
        Kind::Formula(expression) => {
            set("type", text(PropertyType::Formula.name()));
            set("formula", text(expression));
        }
        Kind::Stored(..) => set("type", text(stored_type.name())),
    }
    Some(Yaml::Hash(out))
}

/// What a row's property holds, as YAML for its frontmatter
pub enum Stored {
    Yaml(String),
    /// A text, as Notion's rich text
    Text(Value),
    /// Page ids a relation links
    Links(Vec<String>),
    /// Files by their key, URL and name; a file elsewhere, linked rather than held by Notion, has no key
    Files(Vec<(Option<String>, String, String)>),
    None,
}

/// A page property's value in Kioku's frontmatter form. `date` writes Notion's dates in the person's time zone.
pub fn value(
    prop: &Prop,
    value: &Value,
    page: &str,
    date: &dyn Fn(&str) -> Option<DateValue>,
) -> Stored {
    let kind = value["type"].as_str().unwrap_or_default();
    let inner = &value[kind];
    if matches!(
        prop.kind,
        Kind::Title | Kind::ReverseOf | Kind::Dropped(_) | Kind::Rollup { .. } | Kind::Formula(_)
    ) {
        return Stored::None;
    }
    let text = |text: String| -> Stored {
        if text.is_empty() {
            return Stored::None;
        }
        Stored::Yaml(yaml::string_scalar(&text, false))
    };
    match kind {
        "rich_text" => Stored::Text(inner.clone()),
        "number" => inner
            .as_f64()
            .map(|n| Stored::Yaml(yaml_number(n)))
            .unwrap_or(Stored::None),
        "select" | "status" => inner["name"]
            .as_str()
            .map(|n| text(n.to_string()))
            .unwrap_or(Stored::None),
        "multi_select" => list(
            inner
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|o| o["name"].as_str()),
        ),
        "people" => list(
            inner
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|o| o["name"].as_str()),
        ),
        "date" => date_value(inner, date),
        "checkbox" => Stored::Yaml(inner.as_bool().unwrap_or(false).to_string()),
        "url" | "email" | "phone_number" => inner
            .as_str()
            .map(|s| text(s.to_string()))
            .unwrap_or(Stored::None),
        "created_time" | "last_edited_time" => inner
            .as_str()
            .and_then(date)
            .map(|time| Stored::Yaml(yaml_date(&time)))
            .unwrap_or(Stored::None),
        "created_by" | "last_edited_by" => inner["name"]
            .as_str()
            .map(|n| text(n.to_string()))
            .unwrap_or(Stored::None),
        "unique_id" => match inner["number"].as_f64() {
            Some(number) => match inner["prefix"].as_str() {
                Some(prefix) => text(format!("{prefix}-{}", yaml_number(number))),
                None => text(yaml_number(number)),
            },
            None => Stored::None,
        },
        "place" => inner["name"]
            .as_str()
            .or(inner["address"].as_str())
            .map(|s| text(s.to_string()))
            .unwrap_or(Stored::None),
        "relation" => Stored::Links(
            inner
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|r| r["id"].as_str().map(super::fetch::id))
                .collect(),
        ),
        "files" => Stored::Files(
            inner
                .as_array()
                .into_iter()
                .flatten()
                .enumerate()
                .filter_map(|(n, file)| {
                    let url = super::fetch::file_url(file)?;
                    let key = (file["type"] == "file")
                        .then(|| super::fetch::file_key(page, &format!("{}-{n}", prop.id)));
                    let name = file["name"]
                        .as_str()
                        .map(str::to_string)
                        .unwrap_or_else(|| super::blocks::file_name_of(&url));
                    Some((key, url, name))
                })
                .collect(),
        ),
        "formula" => match inner["type"].as_str() {
            Some("number") => inner["number"]
                .as_f64()
                .map(|n| Stored::Yaml(yaml_number(n)))
                .unwrap_or(Stored::None),
            Some("boolean") => {
                Stored::Yaml(inner["boolean"].as_bool().unwrap_or(false).to_string())
            }
            Some("date") => date_value(&inner["date"], date),
            Some("string") => inner["string"]
                .as_str()
                .map(|s| text(s.to_string()))
                .unwrap_or(Stored::None),
            _ => Stored::None,
        },
        "rollup" => match inner["type"].as_str() {
            Some("number") => inner["number"]
                .as_f64()
                .map(|n| Stored::Yaml(yaml_number(n)))
                .unwrap_or(Stored::None),
            Some("date") => date_value(&inner["date"], date),
            Some("array") => {
                let items: Vec<String> = inner["array"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|item| {
                        let kind = item["type"].as_str()?;
                        match &item[kind] {
                            Value::Array(rich) if kind == "title" || kind == "rich_text" => {
                                Some(super::blocks::plain(&Value::Array(rich.clone())))
                            }
                            Value::Number(n) => Some(n.to_string()),
                            Value::String(s) => Some(s.clone()),
                            other => other["name"].as_str().map(str::to_string),
                        }
                    })
                    .filter(|s| !s.is_empty())
                    .collect();
                text(items.join(", "))
            }
            _ => Stored::None,
        },
        _ => Stored::None,
    }
}

fn list<'a>(items: impl Iterator<Item = &'a str>) -> Stored {
    let items: Vec<String> = items.map(|s| yaml::string_scalar(s, true)).collect();
    if items.is_empty() {
        return Stored::None;
    }
    Stored::Yaml(format!("[{}]", items.join(", ")))
}

fn date_value(inner: &Value, date: &dyn Fn(&str) -> Option<DateValue>) -> Stored {
    let Some(start) = inner["start"].as_str().and_then(date) else {
        return Stored::None;
    };
    let end = inner["end"].as_str().and_then(date);
    Stored::Yaml(yaml_date(&date_range(start, end)))
}

/// The Kioku type a stored computed property gets, from the values the rows have
pub fn stored_type(values: &[Value]) -> PropertyType {
    let mut kinds = values.iter().filter_map(|v| {
        let kind = v["type"].as_str()?;
        let inner = &v[kind];
        let result = match kind {
            "formula" | "rollup" => inner["type"].as_str()?,
            "created_time" | "last_edited_time" => "date",
            _ => return None,
        };
        let is_empty = match result {
            "date" => {
                inner["date"].is_null() && !matches!(kind, "created_time" | "last_edited_time")
            }
            "number" => inner["number"].is_null(),
            "string" => inner["string"].as_str().is_none_or(str::is_empty),
            _ => false,
        };
        (!is_empty).then_some(result)
    });
    let Some(first) = kinds.next() else {
        return PropertyType::Text;
    };
    let same = kinds.all(|k| k == first);
    match (first, same) {
        ("number", true) => PropertyType::Number,
        ("boolean", true) => PropertyType::Checkbox,
        ("date", true) => PropertyType::Date,
        _ => PropertyType::Text,
    }
}

/// Pairs the two sides of each two-way relation: the side whose rows link fewer pages on average is stored, with
/// the other one as its `reverse:`. `links` counts a property's links across its data source's rows and its rows.
pub fn pair_relations(
    schemas: &mut HashMap<String, Schema>,
    links: &dyn Fn(&str, &str) -> (usize, usize),
    folder_of: &dyn Fn(&str) -> String,
) {
    let mut sources: Vec<String> = schemas.keys().cloned().collect();
    sources.sort();
    for source in sources {
        let count = schemas[&source].props.len();
        for n in 0..count {
            let prop = schemas[&source].props[n].clone();
            let Kind::Relation {
                target,
                reverse: None,
            } = &prop.kind
            else {
                continue;
            };
            let relation = &prop.def["relation"];
            if relation["type"] != "dual_property" {
                continue;
            }
            let Some(other_id) = relation["dual_property"]["synced_property_id"].as_str() else {
                continue;
            };
            let Some(other) = schemas.get(target).and_then(|s| {
                s.props.iter().position(|p| {
                    p.id == other_id
                        || p.id
                            == percent_encoding::percent_decode_str(other_id).decode_utf8_lossy()
                })
            }) else {
                continue;
            };
            let other_prop = schemas[target].props[other].clone();
            if !matches!(other_prop.kind, Kind::Relation { reverse: None, .. })
                || (*target == source && other_prop.id == prop.id)
            {
                continue;
            }
            let average = |(total, rows): (usize, usize)| total as f64 / rows.max(1) as f64;
            let mine = average(links(&source, &prop.id));
            let theirs = average(links(target, &other_prop.id));
            let mine_first = (folder_of(&source), prop.name.clone())
                <= (folder_of(target), other_prop.name.clone());
            let keep_mine = mine < theirs || (mine == theirs && mine_first);
            let (keep_source, keep, drop_source, drop, reverse_name) = if keep_mine {
                (
                    source.clone(),
                    n,
                    target.clone(),
                    other,
                    other_prop.name.clone(),
                )
            } else {
                (target.clone(), other, source.clone(), n, prop.name.clone())
            };
            if let Some(schema) = schemas.get_mut(&keep_source) {
                if let Kind::Relation { reverse, .. } = &mut schema.props[keep].kind {
                    *reverse = Some(reverse_name);
                }
            }
            if let Some(schema) = schemas.get_mut(&drop_source) {
                schema.props[drop].kind = Kind::ReverseOf;
            }
        }
    }
}
