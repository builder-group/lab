//! The schema's edits: `properties:` of a `database.yaml`, and the `templates:` section

use super::{kept_order, list_mut, set_key, string, word, TOP_ORDER};
use crate::modules::database::definition::{OptionColor, Period, PropertyType, Repeat};
use crate::modules::database::schema::StatusGroup;
use kioku_format::database::is_title_name;
use kioku_format::database::{OPTION_KEYS, PROPERTY_KEYS, TEMPLATE_KEYS};
use kioku_format::frontmatter::is_reserved_key;
use serde::Deserialize;
use std::collections::BTreeMap;
use yaml_rust2::yaml::Hash;
use yaml_rust2::Yaml;

/// A property's setting beside its name, type and options, by its key in `database.yaml`
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum Setting {
    /// A number's `number`, `percent` or `currency`, or a date's `full`, `short`, `relative` or `iso`
    Format,
    Currency,
    /// A relation's database, by folder or name
    Database,
    /// The name of the side a relation adds to its database
    Reverse,
    /// A rollup's relation, the property of the related rows it reads and how it combines them
    Relation,
    Property,
    Function,
    Formula,
}

impl Setting {
    fn key(self) -> &'static str {
        return match self {
            Setting::Format => "format",
            Setting::Currency => "currency",
            Setting::Database => "database",
            Setting::Reverse => "reverse",
            Setting::Relation => "relation",
            Setting::Property => "property",
            Setting::Function => "function",
            Setting::Formula => "formula",
        };
    }
}

/// An option of a select, multi-select or status property
#[derive(Debug, Clone, PartialEq, Deserialize, specta::Type)]
pub struct PropertyOption {
    pub name: String,
    /// A status option's group, To-do when missing
    #[serde(default)]
    #[specta(optional)]
    pub group: Option<StatusGroup>,
    #[serde(default)]
    #[specta(optional)]
    pub color: Option<OptionColor>,
}

/// The options a new status starts with, like Notion's
const STATUS_OPTIONS: [(&str, StatusGroup); 3] = [
    ("Not started", StatusGroup::Todo),
    ("In progress", StatusGroup::Doing),
    ("Done", StatusGroup::Done),
];

pub fn add(
    doc: &mut Hash,
    title: &str,
    name: &str,
    kind: PropertyType,
    settings: &BTreeMap<Setting, Option<String>>,
) -> Result<(), String> {
    check_free(doc, title, name)?;
    let mut item = Hash::new();
    item.insert(string("name"), string(name));
    item.insert(string("type"), word(kind));
    apply_settings(&mut item, settings);
    if kind == PropertyType::Status {
        let options = default_status_options();
        set_options(&mut item, kind, &options);
    }
    list_mut(doc, "properties", TOP_ORDER).push(Yaml::Hash(item));
    return Ok(());
}

pub fn duplicate(doc: &mut Hash, title: &str, name: &str, copy: &str) -> Result<(), String> {
    check_free(doc, title, copy)?;
    let at = index(doc, title, name)?;
    let properties = list_mut(doc, "properties", TOP_ORDER);
    let Yaml::Hash(mut item) = properties[at].clone() else {
        unreachable!("`index` finds mappings");
    };
    set_key(&mut item, "name", Some(string(copy)), PROPERTY_KEYS);
    item.remove(&string("reverse"));
    properties.insert(at + 1, Yaml::Hash(item));
    super::page::list_after(doc, name, copy);
    return Ok(());
}

pub fn set(
    doc: &mut Hash,
    title: &str,
    name: &str,
    kind: Option<PropertyType>,
    settings: &BTreeMap<Setting, Option<String>>,
    options: Option<&[PropertyOption]>,
) -> Result<(), String> {
    let at = index(doc, title, name)?;
    let properties = list_mut(doc, "properties", TOP_ORDER);
    let Yaml::Hash(item) = &mut properties[at] else {
        unreachable!("`index` finds mappings");
    };
    if let Some(kind) = kind {
        retype(item, kind);
    }
    apply_settings(item, settings);
    if let Some(options) = options {
        let kind = type_of(item);
        if !kind.is_some_and(PropertyType::has_options) {
            return Err(format!("{name} has no options to set"));
        }
        set_options(item, kind.unwrap_or(PropertyType::Select), options);
    }
    return Ok(());
}

/// Takes the property out, and out of `page:` and every view naming it
pub fn remove(doc: &mut Hash, title: &str, name: &str) -> Result<(), String> {
    let at = index(doc, title, name)?;
    list_mut(doc, "properties", TOP_ORDER).remove(at);
    super::page::forget_property(doc, name);
    if let Some(Yaml::Array(views)) = doc.get_mut(&string("views")) {
        for view in views.iter_mut() {
            if let Yaml::Hash(view) = view {
                super::views::forget_property(view, name);
            }
        }
    }
    return Ok(());
}

/// The index of the property `name` in `properties:`
fn index(doc: &Hash, title: &str, name: &str) -> Result<usize, String> {
    let found = match doc.get(&string("properties")) {
        Some(Yaml::Array(items)) => items.iter().position(|item| {
            return matches!(item, Yaml::Hash(h) if h.get(&string("name")).and_then(Yaml::as_str) == Some(name));
        }),
        _ => None,
    };
    return found.ok_or_else(|| format!("{title} has no property {name}."));
}

fn check_free(doc: &Hash, title: &str, name: &str) -> Result<(), String> {
    return check_name(title, name, index(doc, title, name).is_ok());
}

/// Refuses a name a property of the database `title` can't get: one `is_taken` by another, the title's, or one a
/// page's own keys may have
pub fn check_name(title: &str, name: &str, is_taken: bool) -> Result<(), String> {
    if name.trim().is_empty() || name != name.trim() {
        return Err("A property's name can't be empty or start or end with a space.".to_string());
    }
    if is_reserved_key(name) {
        return Err("A property's name can't start with $.".to_string());
    }
    if is_taken || is_title_name(name) {
        return Err(format!("{title} has a property called {name} already."));
    }
    return Ok(());
}

fn type_of(item: &Hash) -> Option<PropertyType> {
    return match item.get(&string("type")) {
        None | Some(Yaml::Null) => Some(PropertyType::Text),
        Some(value) => value.as_str().and_then(PropertyType::parse),
    };
}

/// Which `format:` a type reads: a number's or a date's
fn format_family(kind: PropertyType) -> Option<bool> {
    return match kind {
        PropertyType::Number | PropertyType::Formula | PropertyType::Rollup => Some(true),
        PropertyType::Date | PropertyType::Created | PropertyType::Edited => Some(false),
        _ => None,
    };
}

/// A new type for the property, taking out the settings it doesn't read and carrying its options over
fn retype(item: &mut Hash, kind: PropertyType) {
    let previous = type_of(item);
    let options = options_of(item);
    set_key(item, "type", Some(word(kind)), PROPERTY_KEYS);
    let drop = |item: &mut Hash, keys: &[&str]| {
        for key in keys {
            item.remove(&string(key));
        }
    };
    if kind != PropertyType::Relation {
        drop(item, &["database", "reverse"]);
    }
    if kind != PropertyType::Rollup {
        drop(item, &["relation", "property", "function"]);
    }
    if kind != PropertyType::Formula {
        drop(item, &["formula"]);
    }
    if previous.and_then(format_family) != format_family(kind) || format_family(kind).is_none() {
        drop(item, &["format"]);
    }
    if format_family(kind) != Some(true) {
        drop(item, &["currency"]);
    }
    if !kind.has_options() {
        drop(item, &["options"]);
    } else if previous != Some(kind) && !options.is_empty() {
        // Each option keeps its color; a status puts the others' in To-do
        let carried: Vec<PropertyOption> = options
            .into_iter()
            .map(|option| PropertyOption {
                group: (kind == PropertyType::Status)
                    .then(|| option.group.unwrap_or(StatusGroup::Todo)),
                ..option
            })
            .collect();
        item.remove(&string("options"));
        set_options(item, kind, &carried);
    } else if kind == PropertyType::Status && options.is_empty() {
        set_options(item, kind, &default_status_options());
    }
}

fn apply_settings(item: &mut Hash, settings: &BTreeMap<Setting, Option<String>>) {
    for (setting, value) in settings {
        let value = value.as_deref().filter(|v| !v.is_empty()).map(string);
        set_key(item, setting.key(), value, PROPERTY_KEYS);
    }
}

fn default_status_options() -> Vec<PropertyOption> {
    return STATUS_OPTIONS
        .iter()
        .map(|(name, group)| PropertyOption {
            name: name.to_string(),
            group: Some(*group),
            color: None,
        })
        .collect();
}

/// The options as written, an option without a group in To-do
fn options_of(item: &Hash) -> Vec<PropertyOption> {
    let Some(Yaml::Array(options)) = item.get(&string("options")) else {
        return Vec::new();
    };
    return options
        .iter()
        .filter_map(|option| {
            let (name, map) = match option {
                Yaml::Hash(map) => (scalar_text(map.get(&string("name"))?)?, Some(map)),
                other => (scalar_text(other)?, None),
            };
            let text = |key: &str| map?.get(&string(key))?.as_str();
            return Some(PropertyOption {
                name,
                group: text("group").and_then(StatusGroup::parse),
                color: text("color").and_then(OptionColor::parse),
            });
        })
        .collect();
}

fn scalar_text(value: &Yaml) -> Option<String> {
    return super::lines::key_name(value);
}

/// `options:` as `options` lists them, each written as before where it was there: a name alone where it has no color
/// and no group but To-do, else `{ name: A, group: doing, color: red }` with what else it had
fn set_options(item: &mut Hash, kind: PropertyType, options: &[PropertyOption]) {
    let is_status = kind == PropertyType::Status;
    let written: Vec<Yaml> = match item.get(&string("options")) {
        Some(Yaml::Array(items)) => items.clone(),
        _ => Vec::new(),
    };
    let find = |name: &str| {
        return written.iter().find(|w| match w {
            Yaml::Hash(map) => {
                map.get(&string("name")).and_then(scalar_text).as_deref() == Some(name)
            }
            other => scalar_text(other).as_deref() == Some(name),
        });
    };
    let items = options
        .iter()
        .map(|option| {
            let old = find(&option.name);
            let is_map = matches!(old, Some(Yaml::Hash(_)));
            let group = option.group.unwrap_or(StatusGroup::Todo);
            // A name alone is in To-do, so a new status option says its group
            let is_plain = !is_map
                && option.color.is_none()
                && (!is_status || (old.is_some() && group == StatusGroup::Todo));
            if is_plain {
                return string(&option.name);
            }
            let mut map = match old {
                Some(Yaml::Hash(map)) => map.clone(),
                _ => Hash::new(),
            };
            set_key(&mut map, "name", Some(string(&option.name)), OPTION_KEYS);
            let group = is_status.then(|| word(group));
            set_key(&mut map, "group", group, OPTION_KEYS);
            set_key(&mut map, "color", option.color.map(word), OPTION_KEYS);
            // An option left with only its name is written as the name
            if map.len() == 1 {
                return string(&option.name);
            }
            return Yaml::Hash(map);
        })
        .collect();
    let old = item.get(&string("options")).cloned();
    let value = kept_order(old.as_ref(), Yaml::Array(items));
    set_key(item, "options", Some(value), PROPERTY_KEYS);
}

// MARK: - Templates

/// Sets the template New starts from
pub fn set_default_template(doc: &mut Hash, template: Option<&str>) {
    let mut section = section(doc);
    set_key(&mut section, "default", template.map(string), TEMPLATE_KEYS);
    put_section(doc, section);
}

pub fn set_repeat(doc: &mut Hash, template: &str, repeat: Option<&Repeat>) {
    let mut section = section(doc);
    let mut list = match section.get(&string("repeat")) {
        Some(Yaml::Array(items)) => items.clone(),
        _ => Vec::new(),
    };
    let at = list.iter().position(|item| {
        return matches!(item, Yaml::Hash(h) if h.get(&string("template")).and_then(Yaml::as_str) == Some(template));
    });
    match (at, repeat) {
        (Some(at), None) => {
            list.remove(at);
        }
        (Some(at), Some(repeat)) => {
            list[at] = kept_order(Some(&list[at]), repeat_yaml(template, repeat))
        }
        (None, Some(repeat)) => list.push(repeat_yaml(template, repeat)),
        (None, None) => {}
    }
    let list = (!list.is_empty()).then_some(Yaml::Array(list));
    set_key(&mut section, "repeat", list, TEMPLATE_KEYS);
    put_section(doc, section);
}

fn repeat_yaml(template: &str, repeat: &Repeat) -> Yaml {
    let mut out = Hash::new();
    out.insert(string("template"), string(template));
    out.insert(string("every"), word(repeat.every));
    if repeat.every == Period::Week {
        let days = repeat
            .weekdays
            .clone()
            .unwrap_or_default()
            .into_iter()
            .map(word)
            .collect::<Vec<_>>();
        let days = if days.is_empty() {
            vec![string("monday")]
        } else {
            days
        };
        out.insert(string("on"), Yaml::Array(days));
    }
    if let Some(day) = repeat
        .day
        .filter(|d| repeat.every == Period::Month && *d != 1)
    {
        out.insert(string("on"), Yaml::Integer(i64::from(day)));
    }
    if let Some(at) = &repeat.at {
        out.insert(string("at"), string(at));
    }
    return Yaml::Hash(out);
}

/// `templates:`, empty when missing
fn section(doc: &Hash) -> Hash {
    return match doc.get(&string("templates")) {
        Some(Yaml::Hash(section)) => section.clone(),
        _ => Hash::new(),
    };
}

/// Puts `templates:` back, or takes it out once empty, rather than leaving `{}`
fn put_section(doc: &mut Hash, section: Hash) {
    let value = (!section.is_empty()).then_some(Yaml::Hash(section));
    set_key(doc, "templates", value, TOP_ORDER);
}
