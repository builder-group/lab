//! The workspace's settings in `kioku.yaml`: read for the window, and every write of the file, which `pages::apply`
//! makes. `favorites:` names pages and databases as links do, by path without `.md`, in the order the sidebar shows
//! them: `Op::SetFavorite` adds or removes one, and a rename or move points them at the new place (`pages::rename`).
//! `Op::SetSettings` writes keys such as `name:`, `Op::SetPropertyType` the types of `properties:`, and
//! `pages::order` the top level's `order:`. Each goes through the frontmatter writer, the one writer of YAML lines, so
//! only the changed key's lines change and the file's other keys, comments, order and quotes stay as written.

use crate::modules::database::definition::{self, DatabaseProperty};
use crate::modules::database::edit::{self, TypeChange};
use kioku_format::frontmatter::{self, Refusal};
use kioku_format::versions;
use serde::Serialize;
use serde_json::{Map, Value};
use std::path::Path;

const KEY: &str = "favorites";

/// The key of the workspace's name
const NAME: &str = "name";

/// The key of the workspace's property types for pages outside a database, one per name, see
/// docs/decisions/plain-page-properties.md
const PROPERTIES: &str = "properties";

/// The entry of `name` in `properties:` of a `kioku.yaml`'s text, as written, `None` without one
pub fn property_type(text: &str, name: &str) -> Result<Option<Value>, Refusal> {
    let settings = frontmatter::read(&Wrapped::new(text).text)?;
    return Ok(edit::plain_entry(&Value::Object(settings), name).cloned());
}

/// The text of a `kioku.yaml` with `change` made to the type of `name`, changing only that entry's lines
pub fn with_property_type(text: &str, name: &str, change: &TypeChange) -> Result<String, Refusal> {
    return edit::in_settings(text, name, change).map_err(|_| Refusal::Unsafe);
}

/// The path of the page or database the entry `name` of `favorites:` names, read as a link's target is: the page
/// there, else the database's folder
pub fn favorite_path(root: &Path, name: &str) -> String {
    let page = format!("{name}.md");
    return if root.join(&page).is_file() {
        page
    } else {
        name.to_string()
    };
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
    /// `favorites:` in the sidebar's order, pages by their file's path and databases by their folder's
    pub favorites: Vec<String>,
    /// `properties:`, the types of the properties of pages outside a database, see `definition::plain_types`
    pub property_types: Vec<DatabaseProperty>,
    /// A newer Kioku saved the workspace, so the window shows it and changes nothing, see `files::version`
    pub is_newer: bool,
}

/// The settings in the text of the `kioku.yaml` at `root`; a file that doesn't read has none
pub fn read(root: &Path, text: &str) -> WorkspaceSettings {
    let keys = frontmatter::read(&Wrapped::new(text).text).unwrap_or_default();
    return WorkspaceSettings {
        name: name_of(&keys),
        favorites: favorites_of(&keys)
            .iter()
            .map(|name| favorite_path(root, name))
            .collect(),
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

/// What the change from `before` to `after`, two texts of the `kioku.yaml` at `root`, does. Nothing when either doesn't read, or
/// only comments and formatting changed, which only the YAML shows.
pub fn describe_change(root: &Path, before: &str, after: &str) -> Vec<SettingsChange> {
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
            .map(|name| favorite_path(root, name))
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
    use crate::modules::database::definition::PropertyType;

    #[test]
    fn reads_the_name_favorites_and_property_types() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("life-hub.md"), "").unwrap();
        let read = |text: &str| super::read(dir.path(), text);
        let workspace = read("format: 1\nname: \" Garden \"\nfavorites: [life-hub, 7, projects]\nproperties:\n  - { name: Due, type: date }\n");
        assert_eq!(workspace.name.as_deref(), Some("Garden"));
        assert_eq!(workspace.favorites, ["life-hub.md", "projects"]);
        assert_eq!(workspace.property_types.len(), 1);
        assert_eq!(read("name: [unclosed").favorites, Vec::<String>::new());
        assert_eq!(read("name: \"  \"\n").name, None);
    }

    #[test]
    fn says_a_property_type_change_as_one_rather_than_other_settings() {
        let before = "format: 1\nproperties:\n  - { name: Status, type: select }\n  - { name: Due, type: date }\n";
        let after = "format: 2\nproperties:\n  - { name: Status, type: text }\n  - { name: Due, type: date }\n";

        let changes = describe_change(Path::new(""), before, after);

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
        assert_eq!(before.as_ref().unwrap().kind, PropertyType::Select);
        assert_eq!(after.as_ref().unwrap().kind, PropertyType::Text);
    }

    #[test]
    fn says_favorites_the_order_the_name_and_other_keys() {
        let describe_change = |before, after| super::describe_change(Path::new(""), before, after);
        let before = "favorites: [A, B]\norder: [A, B]\nname: Old\n";
        let after = "favorites: [B, C]\norder: [B, A]\nname: New\ntheme: dark\n";

        assert_eq!(
            describe_change(before, after),
            [
                SettingsChange::Favorites {
                    added: vec!["C".into()],
                    removed: vec!["A".into()]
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
            describe_change("favorites: [A, B]\n", "favorites: [B, A] # moved\n"),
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
        let added = with_favorites(text, &list(&["life-hub", "projects"])).unwrap();
        assert_eq!(
            added,
            format!("{text}favorites:\n  - life-hub\n  - projects\n")
        );
        assert_eq!(favorites(&added).unwrap(), list(&["life-hub", "projects"]));
        assert_eq!(with_favorites(&added, &[]).unwrap(), text);
        // A file of nothing else but favorites is left empty
        assert_eq!(with_favorites("favorites:\n  - A\n", &[]).unwrap(), "");
        assert_eq!(
            with_favorites("favorites: [A] # starred", &list(&["A", "B"])).unwrap(),
            "favorites: [A, B] # starred"
        );
    }

    #[test]
    fn a_setting_changes_only_its_line() {
        let text = "format: 1\n# pinned\nfavorites: [A]\n";
        let mut set = Map::new();
        set.insert("name".into(), Value::String("Garden notes".into()));
        let named = with_keys(text, &set).unwrap();
        assert_eq!(named, format!("{text}name: Garden notes\n"));
        set.insert("name".into(), Value::Null);
        assert_eq!(with_keys(&named, &set).unwrap(), text);
    }

    #[test]
    fn a_property_type_changes_only_its_lines() {
        let text = "format: 1\n# types\nproperties:\n  - name: Due # by hand\n    type: date\n  - { name: Mood, type: select, options: [Good] }\nname: Garden\n";
        let to = |to: PropertyType| TypeChange::Type { to };
        let typed = with_property_type(text, "Owner", &to(PropertyType::Text)).unwrap();
        let added = "options: [Good] }\n  - { name: Owner, type: text }\nname";
        assert_eq!(typed, text.replace("options: [Good] }\nname", added));
        // Options stay while the new type has some
        let multi = with_property_type(text, "Mood", &to(PropertyType::MultiSelect)).unwrap();
        let mood = |text: &str| property_type(text, "Mood").unwrap().unwrap().to_string();
        assert_eq!(
            mood(&multi),
            r#"{"name":"Mood","options":["Good"],"type":"multi_select"}"#
        );
        let plain = with_property_type(text, "Mood", &to(PropertyType::Text)).unwrap();
        assert_eq!(mood(&plain), r#"{"name":"Mood","type":"text"}"#);
        let option = TypeChange::AddOption {
            option: "Bad".into(),
        };
        let added = with_property_type(text, "Mood", &option).unwrap();
        let written = "  - name: Mood\n    type: select\n    options: [Good, Bad]\n";
        assert!(added.contains(written), "{added}");
        assert_eq!(
            with_property_type("format: 1\n", "Owner", &option).unwrap(),
            "format: 1\n\nproperties:\n  - name: Owner\n    type: select\n    options: [Bad]\n"
        );
        // An undo puts the entry back as it was, or takes it out
        let back = TypeChange::Entry { entry: None };
        assert_eq!(with_property_type(&typed, "Owner", &back).unwrap(), text);
        let was = TypeChange::Entry {
            entry: property_type(text, "Due").unwrap(),
        };
        let number = with_property_type(text, "Due", &to(PropertyType::Number)).unwrap();
        assert_eq!(number, text.replace("type: date", "type: number"));
        assert_eq!(with_property_type(&number, "Due", &was).unwrap(), text);
        let first = with_property_type("format: 1\n", "Due", &to(PropertyType::Date)).unwrap();
        assert_eq!(
            with_property_type(&first, "Due", &back).unwrap(),
            "format: 1\n"
        );
        let due = "properties:\n  - name: Due\n    type: date\n";
        assert_eq!(with_property_type(due, "Due", &back).unwrap(), "");
    }

    #[test]
    fn refuses_a_file_that_does_not_read() {
        assert_eq!(favorites("theme: [unclosed"), Err(Refusal::Unreadable));
        assert!(with_favorites("theme: [unclosed", &list(&["A"])).is_err());
    }
}
