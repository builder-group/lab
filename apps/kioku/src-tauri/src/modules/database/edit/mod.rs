//! Every change of a `database.yaml` but the renames, as typed edits the window and `Op::EditDatabase` send: what
//! to change, never the file's text. A rename of a property or an option touches rows and other databases too, so
//! those are `Op::RenameProperty` and `Op::RenameOption` (`property_rename`, `option_rename`).
//!
//! An edit reads the file, changes what it is about (`properties` for the schema, `page` for how a row's page shows it,
//! `views` for the views, `templates` for New's template and what repeats), and writes it with `lines::rewrite`, which
//! changes only the lines of what changed and refuses a file whose text can't be changed so. Comments, the order of
//! keys and keys Kioku doesn't read stay as written.

mod blocks;
mod lines;
mod page;
mod plain;
mod properties;
pub use properties::STATUS_START;
mod templates;
mod views;

pub use blocks::{in_block, in_page, ViewBlockEdit};
pub use plain::{entry as plain_entry, in_settings, TypeChange};
pub use properties::{check_name as check_property_name, PropertyOption, Setting};
use views::Place;
pub use views::ViewPatch;

use super::definition::{PropertyType, PropertyVisibility, Repeat};
use super::schema::Schemas;
use kioku_format::yaml;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use yaml_rust2::yaml::Hash;
use yaml_rust2::Yaml;

/// A change of one database's `database.yaml`. Properties and views are named as `read_database` names them.
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DatabaseEdit {
    // MARK: Properties
    /// A new property at the end, with its type's settings; a status starts with Notion's three options,
    /// and every row without one at the first, "Not started"
    AddProperty {
        name: String,
        #[serde(rename = "type")]
        kind: PropertyType,
        #[serde(default)]
        #[specta(optional)]
        settings: BTreeMap<Setting, Option<String>>,
    },
    /// A copy of a property's settings and options under the name `copy`, right after it, without the other side of a
    /// relation, which names one property only. Rows keep no values.
    DuplicateProperty { name: String, copy: String },
    /// Changes a property: its type, then its settings, `null` or `""` taking one out, then its options in order.
    /// Options carry over between select, multi-select and status, which puts each in To-do; other types drop them,
    /// and settings the new type doesn't read go.
    SetProperty {
        name: String,
        #[serde(rename = "type", default)]
        #[specta(optional)]
        kind: Option<PropertyType>,
        #[serde(default)]
        #[specta(optional)]
        settings: BTreeMap<Setting, Option<String>>,
        #[serde(default)]
        #[specta(optional)]
        options: Option<Vec<PropertyOption>>,
    },
    /// Takes a property out, and out of `page:` and its views' columns, sorts, grouping, filters, widths and
    /// calculations. Rows keep their values. Rollups and formulas reading it, of any database, are left as they are
    /// and named in `DatabaseEdited::broken`, as Notion leaves them broken.
    RemoveProperty { name: String },

    // MARK: A row's page
    /// The order a row's page lists its properties in, reverse sides included
    SetPageOrder { order: Vec<String> },
    /// When a row's page shows a property, its own or a reverse side
    SetVisibility {
        name: String,
        visibility: PropertyVisibility,
    },

    // MARK: Views
    /// A new view at the end named `name`: a copy of the view `like` when given, with `patch` set
    AddView {
        name: String,
        #[serde(default)]
        #[specta(optional)]
        like: Option<String>,
        #[serde(default)]
        #[specta(optional)]
        patch: ViewPatch,
    },
    /// Sets what `patch` has of a view, its name included, leaving the rest as written
    SetView { name: String, patch: ViewPatch },
    /// Puts a view before the view `before`, or at the end without one
    MoveView {
        name: String,
        #[serde(default)]
        #[specta(optional)]
        before: Option<String>,
    },
    /// Takes a view out; the last one stays
    RemoveView { name: String },

    // MARK: The database's look and templates
    /// `icon:`, an emoji or an image path; `null` takes it out
    SetIcon { icon: Option<String> },
    /// `cover:` and `cover_position:`, from 0 for the image's top to 1 for its bottom; `null` takes either out
    SetCover {
        cover: Option<String>,
        position: Option<f64>,
    },
    /// The template New starts from, by its name in `_templates/`; `null` for an empty page
    SetDefaultTemplate { template: Option<String> },
    /// How a template repeats, in place of its repeat if it has one; `null` stops it repeating
    SetRepeat {
        template: String,
        repeat: Option<Repeat>,
    },
}

/// What an edit did: the file's text before and after, for the window's Undo, and what it left broken
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseEdited {
    pub before: String,
    pub after: String,
    /// Rollups and formulas that read a removed property, of this database and others
    pub broken: Vec<BrokenProperty>,
    /// The rows a new status starts, see `DatabaseEdit::AddProperty`
    pub started: Vec<StartedRow>,
}

/// A row a new status gave its first option
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct StartedRow {
    pub path: String,
    pub value: String,
}

/// A property that reads one that is gone, such as a rollup of another database
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BrokenProperty {
    /// Its database's folder
    pub database: String,
    /// Its database's title
    pub title: String,
    pub property: String,
}

/// The new text of `folder`'s `database.yaml`, `text`, with `edit` made. `schemas` are the workspace's databases as
/// they are, before the edit. Fails with a message for the person where the edit doesn't fit the file, such as a
/// name taken already, or the file's text can't be changed line by line.
pub fn in_file(
    text: &str,
    folder: &str,
    schemas: &Schemas,
    edit: &DatabaseEdit,
) -> Result<String, String> {
    let json = yaml::to_json(text).map_err(|e| e.to_string())?;
    let mut doc = match lines::read(text)? {
        Yaml::Hash(doc) => doc,
        Yaml::Null => Hash::new(),
        _ => return Err("database.yaml holds no keys such as `properties:`".to_string()),
    };
    let title = schemas
        .get(folder)
        .map_or_else(|| folder.to_string(), |s| s.title.clone());
    let place = Place::Database(folder);
    match edit {
        DatabaseEdit::AddProperty {
            name,
            kind,
            settings,
        } => properties::add(
            &mut doc,
            &title,
            name,
            *kind,
            &written_settings(settings, schemas),
        )?,
        DatabaseEdit::DuplicateProperty { name, copy } => {
            properties::duplicate(&mut doc, &title, name, copy)?;
        }
        DatabaseEdit::SetProperty {
            name,
            kind,
            settings,
            options,
        } => properties::set(
            &mut doc,
            &title,
            name,
            *kind,
            &written_settings(settings, schemas),
            options.as_deref(),
        )?,
        DatabaseEdit::RemoveProperty { name } => properties::remove(&mut doc, &title, name)?,
        DatabaseEdit::SetPageOrder { order } => {
            let properties = schemas.get(folder).map_or(&[][..], |s| &s.properties);
            let unordered: Vec<&str> = properties.iter().map(|p| p.name.as_str()).collect();
            page::set_order(&mut doc, &unordered, order);
        }
        DatabaseEdit::SetVisibility { name, visibility } => {
            page::set_visibility(&mut doc, name, *visibility);
        }
        DatabaseEdit::AddView { name, like, patch } => {
            views::add(
                &mut doc,
                &json,
                place,
                schemas,
                name,
                like.as_deref(),
                patch,
            )?;
        }
        DatabaseEdit::SetView { name, patch } => {
            views::set(&mut doc, &json, place, schemas, name, patch)?;
        }
        DatabaseEdit::MoveView { name, before } => {
            views::move_to(&mut doc, &json, place, name, before.as_deref())?;
        }
        DatabaseEdit::RemoveView { name } => views::remove(&mut doc, &json, place, name)?,
        DatabaseEdit::SetIcon { icon } => {
            set_key(&mut doc, "icon", icon.as_deref().map(string), TOP_ORDER);
        }
        DatabaseEdit::SetCover { cover, position } => {
            set_key(&mut doc, "cover", cover.as_deref().map(string), TOP_ORDER);
            let position = position.and_then(|p| serde_json::Number::from_f64(p.clamp(0.0, 1.0)));
            set_key(
                &mut doc,
                "cover_position",
                position.map(|p| number(&p)),
                TOP_ORDER,
            );
        }
        DatabaseEdit::SetDefaultTemplate { template } => {
            templates::set_default_template(&mut doc, template.as_deref());
        }
        DatabaseEdit::SetRepeat { template, repeat } => {
            templates::set_repeat(&mut doc, template, repeat.as_ref());
        }
    }
    return lines::rewrite(text, &Yaml::Hash(doc));
}

/// `settings` as a property is written with, a relation's database by its folder's path
fn written_settings(
    settings: &BTreeMap<Setting, Option<String>>,
    schemas: &Schemas,
) -> BTreeMap<Setting, Option<String>> {
    let mut settings = settings.clone();
    if let Some(Some(database)) = settings.get_mut(&Setting::Database) {
        *database = schemas.written_folder(database);
    }
    return settings;
}

/// `text`, `folder`'s `database.yaml`, with the color `option` of `property` shows in written as its `color:` when
/// it has none, so a rename keeps it: an option without one takes a color picked from its name
/// (`definition::option_colors`). `text` as it is when the option has its own color or isn't there.
pub fn with_color_kept(
    text: &str,
    folder: &str,
    schemas: &Schemas,
    property: &str,
    option: &str,
) -> Result<String, String> {
    let Some(read) = schemas.definition(folder) else {
        return Ok(text.to_string());
    };
    let Some(shown) = read.properties.iter().find(|p| p.name == property) else {
        return Ok(text.to_string());
    };
    let written = shown.colors.clone().unwrap_or_default();
    let colors = shown.option_colors.clone().unwrap_or_default();
    let options = shown.options.clone().unwrap_or_default();
    if written.contains_key(option) || !options.iter().any(|o| o == option) {
        return Ok(text.to_string());
    }
    let groups = shown.groups.clone().unwrap_or_default();
    let options = options
        .iter()
        .map(|name| PropertyOption {
            name: name.clone(),
            group: groups.get(name).copied(),
            color: if name == option {
                colors.get(name).copied()
            } else {
                written.get(name).copied()
            },
        })
        .collect();
    let edit = DatabaseEdit::SetProperty {
        name: property.to_string(),
        kind: None,
        settings: BTreeMap::new(),
        options: Some(options),
    };
    return in_file(text, folder, schemas, &edit);
}

/// The top-level keys in the order a new one is put among them: what the file is first, so it opens with that
const TOP_ORDER: &[&str] = kioku_format::database::TOP_KEYS;

// MARK: - Values

fn string(text: &str) -> Yaml {
    return Yaml::String(text.to_string());
}

/// A typed value, such as a property's type, as the word `database.yaml` writes it
fn word(value: impl Serialize) -> Yaml {
    let value = serde_json::to_value(value).unwrap_or_default();
    return string(value.as_str().unwrap_or_default());
}

fn number(n: &serde_json::Number) -> Yaml {
    return match n.as_i64() {
        Some(i) => Yaml::Integer(i),
        None => Yaml::Real(n.to_string()),
    };
}

/// A JSON value, such as a filter's, as YAML; a day span keeps `start` before `end`
fn from_json(value: &Value) -> Yaml {
    return match value {
        Value::Null => Yaml::Null,
        Value::Bool(b) => Yaml::Boolean(*b),
        Value::Number(n) => number(n),
        Value::String(s) => string(s),
        Value::Array(items) => Yaml::Array(items.iter().map(from_json).collect()),
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort_by_key(|key| (key.as_str() != "start", key.as_str() != "end"));
            let mut out = Hash::new();
            for key in keys {
                out.insert(string(key), from_json(&map[key]));
            }
            Yaml::Hash(out)
        }
    };
}

/// `value` where `old` was: a mapping keeps `old`'s order of keys, and a new key goes before the key `value` puts
/// after it, else last, so a change of one value changes only its line
fn kept_order(old: Option<&Yaml>, value: Yaml) -> Yaml {
    return match (old, value) {
        (Some(Yaml::Hash(old)), Yaml::Hash(new)) => {
            let keys: Vec<Yaml> = new.keys().cloned().collect();
            // Each new key by the key it goes before
            let anchor = |key: &Yaml| {
                let at = keys.iter().position(|k| k == key).unwrap_or(keys.len());
                return keys[at + 1..]
                    .iter()
                    .find(|k| old.contains_key(*k))
                    .cloned();
            };
            let added: Vec<&Yaml> = keys.iter().filter(|k| !old.contains_key(*k)).collect();
            let mut new = new;
            let mut out = Hash::new();
            for (key, old_value) in old {
                let Some(next) = new.remove(key) else {
                    continue;
                };
                for before in added.iter().filter(|k| anchor(k).as_ref() == Some(key)) {
                    if let Some(value) = new.remove(*before) {
                        out.insert((*before).clone(), value);
                    }
                }
                out.insert(key.clone(), kept_order(Some(old_value), next));
            }
            out.extend(new);
            Yaml::Hash(out)
        }
        (Some(Yaml::Array(old)), Yaml::Array(new)) => Yaml::Array(
            new.into_iter()
                .enumerate()
                .map(|(i, item)| kept_order(old.get(i), item))
                .collect(),
        ),
        (_, value) => value,
    };
}

/// The mapping `key` at the top of the file, such as `page:`, empty when missing
fn section(doc: &Hash, key: &str) -> Hash {
    return match doc.get(&string(key)) {
        Some(Yaml::Hash(section)) => section.clone(),
        _ => Hash::new(),
    };
}

/// Puts the mapping `key` back, or takes it out once empty, rather than leaving `{}`
fn put_section(doc: &mut Hash, key: &str, section: Hash) {
    let value = (!section.is_empty()).then_some(Yaml::Hash(section));
    set_key(doc, key, value, TOP_ORDER);
}

/// Sets `key` of `map` to `value`, or takes it out for `None`. A new key goes before the first key `order` puts after
/// it, else at the end.
fn set_key(map: &mut Hash, key: &str, value: Option<Yaml>, order: &[&str]) {
    let at = string(key);
    let Some(value) = value else {
        map.remove(&at);
        return;
    };
    if let Some(slot) = map.get_mut(&at) {
        let old = std::mem::replace(slot, Yaml::Null);
        *slot = kept_order(Some(&old), value);
        return;
    }
    let rank = |name: &str| order.iter().position(|k| *k == name);
    let own = rank(key).unwrap_or(usize::MAX);
    let before = map.keys().position(|k| {
        return k.as_str().and_then(rank).is_some_and(|other| other > own);
    });
    let Some(before) = before else {
        map.insert(at, value);
        return;
    };
    let entries: Vec<(Yaml, Yaml)> = std::mem::take(map).into_iter().collect();
    for (i, (k, v)) in entries.into_iter().enumerate() {
        if i == before {
            map.insert(at.clone(), value.clone());
        }
        map.insert(k, v);
    }
}

/// The items of the list `key` of `map`, made an empty list when it is missing or something else
fn list_mut<'a>(map: &'a mut Hash, key: &str, order: &[&str]) -> &'a mut Vec<Yaml> {
    if !matches!(map.get(&string(key)), Some(Yaml::Array(_))) {
        set_key(map, key, Some(Yaml::Array(Vec::new())), order);
    }
    let Some(Yaml::Array(items)) = map.get_mut(&string(key)) else {
        unreachable!("the list was just set");
    };
    return items;
}

#[cfg(test)]
mod tests;
