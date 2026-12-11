//! The types of the properties of pages outside a database: `properties:` of the workspace's `kioku.yaml`, a list as a
//! `database.yaml`'s, changed by the same rules

use super::{from_json, kept_order, lines, list_mut, properties, set_key, string, word};
use crate::modules::database::definition::PropertyType;
use serde::Deserialize;
use serde_json::Value;
use yaml_rust2::yaml::Hash;
use yaml_rust2::Yaml;

/// A change of one of the workspace's property types, `properties:` in `kioku.yaml`, see `Op::SetPropertyType`
#[derive(Debug, Clone, PartialEq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum TypeChange {
    /// Its type, keeping its options while the new type has options too
    Type { to: PropertyType },
    /// An option added at the end of its options. A name without a type becomes a select.
    AddOption { option: String },
    /// The entry as it was before another change, `null` taking it out, for an undo
    Entry {
        #[specta(type = Option<specta_typescript::Unknown>)]
        entry: Option<Value>,
    },
}

const PROPERTIES: &str = "properties";

/// The entry of the property `name` in `properties:` of `doc`, a `kioku.yaml` as JSON, as written
pub fn entry<'a>(doc: &'a Value, name: &str) -> Option<&'a Value> {
    let mut entries = doc.get(PROPERTIES)?.as_array()?.iter();
    return entries.find(|entry| entry["name"] == name);
}

/// The text of a `kioku.yaml` with `change` made to the type of `name`, changing only that entry's lines
pub fn in_settings(text: &str, name: &str, change: &TypeChange) -> Result<String, String> {
    let mut doc = match lines::read(text)? {
        Yaml::Hash(doc) => doc,
        Yaml::Null => Hash::new(),
        _ => return Err("kioku.yaml holds no keys such as `name:`".to_string()),
    };
    let found = properties::find(&doc, name);
    let entries = list_mut(&mut doc, PROPERTIES, &[]);
    let added = |kind: PropertyType| {
        let mut entry = Hash::new();
        entry.insert(string("name"), string(name));
        entry.insert(string("type"), word(kind));
        return Yaml::Hash(entry);
    };
    match (change, found.map(|at| &mut entries[at])) {
        (TypeChange::Type { to }, Some(Yaml::Hash(entry))) => properties::retype(entry, *to),
        (TypeChange::Type { to }, _) => entries.push(added(*to)),
        (TypeChange::AddOption { option }, Some(Yaml::Hash(entry))) => {
            properties::add_option(entry, option);
        }
        (TypeChange::AddOption { option }, _) => {
            let mut entry = added(PropertyType::Select);
            if let Yaml::Hash(entry) = &mut entry {
                properties::add_option(entry, option);
            }
            entries.push(entry);
        }
        (TypeChange::Entry { entry: None }, Some(_)) => {
            entries.remove(found.unwrap_or_default());
        }
        (TypeChange::Entry { entry: None }, None) => {}
        (TypeChange::Entry { entry: Some(entry) }, Some(slot)) => {
            *slot = kept_order(Some(slot), from_json(entry));
        }
        (TypeChange::Entry { entry: Some(entry) }, None) => entries.push(from_json(entry)),
    }
    if entries.is_empty() {
        set_key(&mut doc, PROPERTIES, None, &[]);
    }
    return lines::rewrite(text, &Yaml::Hash(doc));
}
