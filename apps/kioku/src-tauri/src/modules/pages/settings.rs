//! The workspace's settings in `kioku.yaml`: read for the window, and every write of the file, which `pages::apply`
//! makes. `favorites:` lists pages by file path and databases by folder, in the order the sidebar shows them:
//! `Op::SetFavorite` adds or removes one, and a rename or move points them at the new place (`pages::rename`).
//! `Op::SetSettings` writes keys such as `name:`, `Op::SetPropertyType` the types of `properties:`, and
//! `pages::order` the top level's `order:`. Each goes through the frontmatter writer, the one writer of YAML lines, so
//! only the changed key's lines change and the file's other keys, comments, order and quotes stay as written.

use crate::modules::database::definition::{self, DatabaseProperty};
use kioku_format::frontmatter::{self, Refusal};
use kioku_format::versions;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

const KEY: &str = "favorites";

/// The key of the workspace's name
const NAME: &str = "name";

/// The key of the workspace's property types for pages outside a database, one per name, see
/// docs/decisions/plain-page-properties.md
const PROPERTIES: &str = "properties";

/// A change of one of the workspace's property types, `properties:` in `kioku.yaml`, see `Op::SetPropertyType`
#[derive(Debug, Clone, PartialEq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum TypeChange {
    /// `Name: type`, keeping its options while the new type has options too
    Type { to: String },
    /// An option added at the end of its options. A name without a type becomes a select.
    AddOption { option: String },
    /// The entry as it was before another change, `null` taking it out, for an undo
    Entry {
        #[specta(type = Option<specta_typescript::Unknown>)]
        entry: Option<Value>,
    },
}

/// The entry of `name` in `properties:` of a `kioku.yaml`'s text, as written, `None` without one
pub fn property_type(text: &str, name: &str) -> Result<Option<Value>, Refusal> {
    let settings = frontmatter::read(&Wrapped::new(text).text)?;
    return Ok(settings
        .get(PROPERTIES)
        .and_then(|types| types.get(name))
        .cloned());
}

/// The text of a `kioku.yaml` with `change` made to the type of `name`, changing only that entry's line
pub fn with_property_type(text: &str, name: &str, change: &TypeChange) -> Result<String, Refusal> {
    let has_options = |kind: &str| kind == "select" || kind == "multi_select";
    let entry = property_type(text, name)?;
    let next = match change {
        TypeChange::Type { to } => match entry {
            Some(Value::Object(mut map)) if has_options(to) && map.contains_key("options") => {
                map.insert("type".to_string(), Value::String(to.clone()));
                Value::Object(map)
            }
            _ => Value::String(to.clone()),
        },
        TypeChange::AddOption { option } => {
            let option = Value::String(option.clone());
            match entry {
                Some(Value::Object(mut map)) => {
                    let mut options = match map.remove("options") {
                        Some(Value::Array(options)) => options,
                        _ => Vec::new(),
                    };
                    options.push(option);
                    map.insert("options".to_string(), Value::Array(options));
                    Value::Object(map)
                }
                entry => {
                    let kind = match entry {
                        Some(Value::String(kind)) => kind,
                        _ => "select".to_string(),
                    };
                    let mut map = Map::new();
                    map.insert("type".to_string(), Value::String(kind));
                    map.insert("options".to_string(), Value::Array(vec![option]));
                    Value::Object(map)
                }
            }
        }
        TypeChange::Entry { entry } => match entry {
            Some(entry) => entry.clone(),
            None => {
                let wrapped = Wrapped::new(text);
                let written = frontmatter::set_entry(&wrapped.text, PROPERTIES, name, None)?;
                return Ok(wrapped.unwrap(&written));
            }
        },
    };
    let wrapped = Wrapped::new(text);
    let written = frontmatter::set_entry(&wrapped.text, PROPERTIES, name, Some(&next))?;
    return Ok(wrapped.unwrap(&written));
}

/// The favorites in the text of a `kioku.yaml`, `Refusal::Unreadable` when it doesn't read as settings
pub fn favorites(text: &str) -> Result<Vec<Value>, Refusal> {
    return key_list(text, KEY);
}

/// The text with `list` as its favorites, one per line when the file has none yet, and without the key when the
/// list is empty
pub fn with_favorites(text: &str, list: &[Value]) -> Result<String, Refusal> {
    return with_key_list(text, KEY, list);
}

/// The list under `key` in the text of a `kioku.yaml`, empty without one, such as `favorites:` or the top level's
/// `order:` (`pages::order`)
pub fn key_list(text: &str, key: &str) -> Result<Vec<Value>, Refusal> {
    let settings = frontmatter::read(&Wrapped::new(text).text)?;
    return Ok(match settings.get(key) {
        Some(Value::Array(list)) => list.clone(),
        _ => Vec::new(),
    });
}

/// The text of a `kioku.yaml` with `list` under `key`, changing only the list's lines, and without the key when the
/// list is empty
pub fn with_key_list(text: &str, key: &str, list: &[Value]) -> Result<String, Refusal> {
    let wrapped = Wrapped::new(text);
    let written = frontmatter::set_list(&wrapped.text, key, list)?;
    return Ok(wrapped.unwrap(&written));
}

/// The text of a `kioku.yaml` with the keys of `set`, such as `name:`, changing only their lines, and without those
/// set to `null`
pub fn with_keys(text: &str, set: &Map<String, Value>) -> Result<String, Refusal> {
    let wrapped = Wrapped::new(text);
    let written = frontmatter::set(&wrapped.text, set, &[])?;
    return Ok(wrapped.unwrap(&written));
}

/// A settings file as a page's frontmatter, so the frontmatter writer can change it
struct Wrapped {
    text: String,
    ending: &'static str,
    /// Whether the file doesn't end with a line ending, which the wrapping adds before the closing `---`
    is_open_ended: bool,
}

impl Wrapped {
    fn new(text: &str) -> Wrapped {
        let ending = if text.contains("\r\n") { "\r\n" } else { "\n" };
        let is_open_ended = !text.is_empty() && !text.ends_with('\n');
        let separator = if is_open_ended { ending } else { "" };
        return Wrapped {
            text: format!("---{ending}{text}{separator}---{ending}"),
            ending,
            is_open_ended,
        };
    }

    /// The settings file of a written frontmatter, which is gone when the writer took its last line away
    fn unwrap(&self, written: &str) -> String {
        let open = format!("---{}", self.ending);
        let Some(inner) = written
            .strip_prefix(&open)
            .and_then(|rest| rest.strip_suffix(&open))
        else {
            return String::new();
        };
        let inner = if self.is_open_ended {
            inner.strip_suffix(self.ending).unwrap_or(inner)
        } else {
            inner
        };
        return inner.to_string();
    }
}

// MARK: - Reading

/// The workspace's settings in `kioku.yaml`, as the window shows them
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSettings {
    /// `name:`, the workspace's name; its folder's name shows without one
    pub name: Option<String>,
    /// `favorites:`, pages by file path and databases by folder, in the sidebar's order
    pub favorites: Vec<String>,
    /// `properties:`, the types of the properties of pages outside a database, see `definition::plain_types`
    pub property_types: Vec<DatabaseProperty>,
    /// A newer Kioku saved the workspace, so the window shows it and changes nothing, see `files::version`
    pub is_newer: bool,
}

/// The settings in the text of a `kioku.yaml`; a file that doesn't read has none
pub fn read(text: &str) -> WorkspaceSettings {
    let keys = frontmatter::read(&Wrapped::new(text).text).unwrap_or_default();
    return WorkspaceSettings {
        name: name_of(&keys),
        favorites: favorites_of(&keys),
        property_types: definition::plain_types(text),
        is_newer: versions::is_newer(text),
    };
}

fn name_of(settings: &Map<String, Value>) -> Option<String> {
    let name = settings.get(NAME)?.as_str()?.trim();
    return (!name.is_empty()).then(|| name.to_string());
}

fn favorites_of(settings: &Map<String, Value>) -> Vec<String> {
    return match settings.get(KEY) {
        Some(Value::Array(list)) => list
            .iter()
            .filter_map(|item| item.as_str().map(str::to_string))
            .collect(),
        _ => Vec::new(),
    };
}

/// What a change to `kioku.yaml` does, for Changes and History to say in words
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum SettingsChange {
    /// Pages and databases added to or taken out of Favorites, by path
    Favorites {
        added: Vec<String>,
        removed: Vec<String>,
    },
    /// The same favorites in another order
    FavoritesReordered,
    /// The top level's `order:`, the sidebar's order
    Order,
    Name {
        before: Option<String>,
        after: Option<String>,
    },
    /// The type of a property of pages outside a database, `None` where it has none
    PropertyType {
        name: String,
        // Boxed, as the other changes are much smaller
        before: Option<Box<DatabaseProperty>>,
        after: Option<Box<DatabaseProperty>>,
    },
    /// Keys Kioku doesn't name, or what `properties:` holds beyond types
    Other,
}

/// What the change from `before` to `after`, two texts of `kioku.yaml`, does. Nothing when either doesn't read, or
/// only comments and formatting changed, which only the YAML shows.
pub fn describe_change(before: &str, after: &str) -> Vec<SettingsChange> {
    let read = |text: &str| frontmatter::read(&Wrapped::new(text).text);
    let (Ok(old), Ok(new)) = (read(before), read(after)) else {
        return Vec::new();
    };
    let mut changes = Vec::new();
    let (old_favorites, new_favorites) = (favorites_of(&old), favorites_of(&new));
    let not_in = |list: &[String], other: &[String]| -> Vec<String> {
        return list
            .iter()
            .filter(|p| !other.contains(p))
            .cloned()
            .collect();
    };
    let added = not_in(&new_favorites, &old_favorites);
    let removed = not_in(&old_favorites, &new_favorites);
    if !added.is_empty() || !removed.is_empty() {
        changes.push(SettingsChange::Favorites { added, removed });
    } else if old_favorites != new_favorites {
        changes.push(SettingsChange::FavoritesReordered);
    }
    if old.get(kioku_format::order::KEY) != new.get(kioku_format::order::KEY) {
        changes.push(SettingsChange::Order);
    }
    let (old_name, new_name) = (name_of(&old), name_of(&new));
    if old_name != new_name {
        changes.push(SettingsChange::Name {
            before: old_name,
            after: new_name,
        });
    }
    let types = property_type_changes(before, after);
    let is_types_only = !types.is_empty() || old.get(PROPERTIES) == new.get(PROPERTIES);
    changes.extend(types);
    let known = [
        versions::KEY,
        KEY,
        kioku_format::order::KEY,
        NAME,
        PROPERTIES,
    ];
    let is_other_changed = old
        .keys()
        .chain(new.keys())
        .filter(|key| !known.contains(&key.as_str()))
        .any(|key| old.get(key) != new.get(key));
    if is_other_changed || !is_types_only {
        changes.push(SettingsChange::Other);
    }
    return changes;
}

/// Each property whose type changed, in the order of the file after, then those taken out
fn property_type_changes(before: &str, after: &str) -> Vec<SettingsChange> {
    let old = definition::plain_types(before);
    let new = definition::plain_types(after);
    let find =
        |list: &[DatabaseProperty], name: &str| list.iter().find(|p| p.name == name).cloned();
    let names = new
        .iter()
        .chain(old.iter().filter(|p| find(&new, &p.name).is_none()))
        .map(|p| p.name.clone());
    return names
        .filter_map(|name| {
            let (before, after) = (find(&old, &name), find(&new, &name));
            return (before != after).then(|| SettingsChange::PropertyType {
                name,
                before: before.map(Box::new),
                after: after.map(Box::new),
            });
        })
        .collect();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_name_favorites_and_property_types() {
        let workspace = read("format: 1\nname: \" Garden \"\nfavorites: [life-hub.md, 7, Projects]\nproperties:\n  Due: date\n");
        assert_eq!(workspace.name.as_deref(), Some("Garden"));
        assert_eq!(workspace.favorites, ["life-hub.md", "Projects"]);
        assert_eq!(workspace.property_types.len(), 1);
        assert_eq!(read("name: [unclosed").favorites, Vec::<String>::new());
        assert_eq!(read("name: \"  \"\n").name, None);
    }

    #[test]
    fn says_a_property_type_change_as_one_rather_than_other_settings() {
        let before = "format: 1\nproperties:\n  Status: select\n  Due: date\n";
        let after = "format: 2\nproperties:\n  Status: text\n  Due: date\n";

        let changes = describe_change(before, after);

        assert_eq!(changes.len(), 1);
        let SettingsChange::PropertyType {
            name,
            before,
            after,
        } = &changes[0]
        else {
            panic!("{changes:?}");
        };
        assert_eq!(name, "Status");
        assert_eq!(
            before.as_ref().unwrap().kind,
            definition::PropertyType::Select
        );
        assert_eq!(after.as_ref().unwrap().kind, definition::PropertyType::Text);
    }

    #[test]
    fn says_favorites_the_order_the_name_and_other_keys() {
        let before = "favorites: [A.md, B.md]\norder: [A, B]\nname: Old\n";
        let after = "favorites: [B.md, C.md]\norder: [B, A]\nname: New\ntheme: dark\n";

        assert_eq!(
            describe_change(before, after),
            [
                SettingsChange::Favorites {
                    added: vec!["C.md".into()],
                    removed: vec!["A.md".into()]
                },
                SettingsChange::Order,
                SettingsChange::Name {
                    before: Some("Old".into()),
                    after: Some("New".into())
                },
                SettingsChange::Other
            ]
        );
        assert_eq!(
            describe_change(
                "favorites: [A.md, B.md]\n",
                "favorites: [B.md, A.md] # moved\n"
            ),
            [SettingsChange::FavoritesReordered]
        );
        assert_eq!(describe_change("name: A # old\n", "name: A\n"), []);
        assert_eq!(describe_change("name: [unclosed", "name: A\n"), []);
    }

    fn list(paths: &[&str]) -> Vec<Value> {
        return paths.iter().map(|p| Value::String(p.to_string())).collect();
    }

    #[test]
    fn writes_only_the_lists_lines() {
        let text = "format: 1\n# pinned\ntheme: dark # by hand\n";
        let added = with_favorites(text, &list(&["life-hub.md", "Projects"])).unwrap();
        assert_eq!(
            added,
            format!("{text}favorites:\n  - life-hub.md\n  - Projects\n")
        );
        assert_eq!(
            favorites(&added).unwrap(),
            list(&["life-hub.md", "Projects"])
        );
        assert_eq!(with_favorites(&added, &[]).unwrap(), text);
        // A file of nothing else but favorites is left empty
        assert_eq!(with_favorites("favorites:\n  - A.md\n", &[]).unwrap(), "");
        assert_eq!(
            with_favorites("favorites: [A.md] # starred", &list(&["A.md", "B.md"])).unwrap(),
            "favorites: [A.md, B.md] # starred"
        );
    }

    #[test]
    fn a_setting_changes_only_its_line() {
        let text = "format: 1\n# pinned\nfavorites: [A.md]\n";
        let mut set = Map::new();
        set.insert("name".into(), Value::String("Garden notes".into()));
        let named = with_keys(text, &set).unwrap();
        assert_eq!(named, format!("{text}name: Garden notes\n"));
        set.insert("name".into(), Value::Null);
        assert_eq!(with_keys(&named, &set).unwrap(), text);
    }

    #[test]
    fn a_property_type_changes_only_its_line() {
        let text = "format: 1\n# types\nproperties:\n  Due: date # by hand\n  Mood: { type: select, options: [Good] }\nname: Garden\n";
        let to = |kind: &str| TypeChange::Type { to: kind.into() };
        let typed = with_property_type(text, "Owner", &to("text")).unwrap();
        assert_eq!(
            typed,
            "format: 1\n# types\nproperties:\n  Due: date # by hand\n  Mood: { type: select, options: [Good] }\n  Owner: text\nname: Garden\n"
        );
        // Options stay while the new type has some
        let multi = with_property_type(text, "Mood", &to("multi_select")).unwrap();
        assert!(multi.contains("  Mood: { type: multi_select, options: [Good] }\n"));
        let plain = with_property_type(text, "Mood", &to("text")).unwrap();
        assert!(plain.contains("  Mood: text\n"));
        let option = TypeChange::AddOption {
            option: "Bad".into(),
        };
        let added = with_property_type(text, "Mood", &option).unwrap();
        assert!(added.contains("  Mood: { type: select, options: [Good, Bad] }\n"));
        let due = with_property_type(text, "Due", &option).unwrap();
        assert!(due.contains("  Due: { type: date, options: [Bad] }\n"));
        // An undo puts the entry back as it was, or takes it out
        let back = TypeChange::Entry { entry: None };
        assert_eq!(with_property_type(&typed, "Owner", &back).unwrap(), text);
        assert_eq!(
            with_property_type("format: 1\n", "Due", &to("date")).unwrap(),
            "format: 1\nproperties:\n  Due: date\n"
        );
        assert_eq!(
            with_property_type("properties:\n  Due: date\n", "Due", &back).unwrap(),
            ""
        );
    }

    #[test]
    fn refuses_a_file_that_does_not_read() {
        assert_eq!(favorites("theme: [unclosed"), Err(Refusal::Unreadable));
        assert!(with_favorites("theme: [unclosed", &list(&["A.md"])).is_err());
    }
}
