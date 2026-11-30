//! `favorites:` in `kioku.yaml`: pages by file path and databases by folder, in the order the sidebar shows them.
//! `Op::SetFavorite` adds or removes one, and a rename or move points them at the new place (`pages::rename`). Both
//! change the file through the frontmatter writer, the one writer of YAML lines, so only the list's lines change and
//! the file's other keys, comments, order and quotes stay as written. `Op::SetSettings` writes the file's other keys,
//! such as `name:`, and `Op::SetPropertyType` the types of `properties:`, the same way.

use crate::modules::pages::frontmatter::{self, Refusal};
use serde::Deserialize;
use serde_json::{Map, Value};

const KEY: &str = "favorites";

/// The key of the workspace's property types for pages outside a database, one per name, see
/// docs/decisions/plain-page-properties.md
const PROPERTIES: &str = "properties";

/// The types a property of a page outside a database can have, those that need no database, in Notion's order
pub const PLAIN_TYPES: [&str; 9] = [
    "text",
    "number",
    "select",
    "multi_select",
    "date",
    "checkbox",
    "url",
    "email",
    "phone",
];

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

/// The favourites in the text of a `kioku.yaml`, `Refusal::Unreadable` when it doesn't read as settings
pub fn read(text: &str) -> Result<Vec<Value>, Refusal> {
    return settings_list(text, KEY);
}

/// The text with `list` as its favourites, one per line when the file has none yet, and without the key when the
/// list is empty
pub fn with_list(text: &str, list: &[Value]) -> Result<String, Refusal> {
    return with_settings_list(text, KEY, list);
}

/// The list under `key` in the text of a `kioku.yaml`, empty without one, such as `favorites:` or the top level's
/// `order:` (`pages::order`)
pub fn settings_list(text: &str, key: &str) -> Result<Vec<Value>, Refusal> {
    let settings = frontmatter::read(&Wrapped::new(text).text)?;
    return Ok(match settings.get(key) {
        Some(Value::Array(list)) => list.clone(),
        _ => Vec::new(),
    });
}

/// The text of a `kioku.yaml` with `list` under `key`, changing only the list's lines, and without the key when the
/// list is empty
pub fn with_settings_list(text: &str, key: &str, list: &[Value]) -> Result<String, Refusal> {
    let wrapped = Wrapped::new(text);
    let written = frontmatter::set_list(&wrapped.text, key, list)?;
    return Ok(wrapped.unwrap(&written));
}

/// The text of a `kioku.yaml` with the keys of `set`, such as `name:`, changing only their lines, and without those
/// set to `null`
pub fn with_settings(text: &str, set: &Map<String, Value>) -> Result<String, Refusal> {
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

#[cfg(test)]
mod tests {
    use super::*;

    fn list(paths: &[&str]) -> Vec<Value> {
        return paths.iter().map(|p| Value::String(p.to_string())).collect();
    }

    #[test]
    fn writes_only_the_lists_lines() {
        let text = "kioku: workspace@1\n# pinned\ntheme: dark # by hand\n";
        let added = with_list(text, &list(&["LifeOS.md", "Projects"])).unwrap();
        assert_eq!(
            added,
            format!("{text}favorites:\n  - LifeOS.md\n  - Projects\n")
        );
        assert_eq!(read(&added).unwrap(), list(&["LifeOS.md", "Projects"]));
        assert_eq!(with_list(&added, &[]).unwrap(), text);
        // A file of nothing else but favourites is left empty
        assert_eq!(with_list("favorites:\n  - A.md\n", &[]).unwrap(), "");
        assert_eq!(
            with_list("favorites: [A.md] # starred", &list(&["A.md", "B.md"])).unwrap(),
            "favorites: [A.md, B.md] # starred"
        );
    }

    #[test]
    fn a_setting_changes_only_its_line() {
        let text = "kioku: workspace@1\n# pinned\nfavorites: [A.md]\n";
        let mut set = Map::new();
        set.insert("name".into(), Value::String("Garden notes".into()));
        let named = with_settings(text, &set).unwrap();
        assert_eq!(named, format!("{text}name: Garden notes\n"));
        set.insert("name".into(), Value::Null);
        assert_eq!(with_settings(&named, &set).unwrap(), text);
    }

    #[test]
    fn a_property_type_changes_only_its_line() {
        let text = "kioku: workspace@1\n# types\nproperties:\n  Due: date # by hand\n  Mood: { type: select, options: [Good] }\nname: Garden\n";
        let to = |kind: &str| TypeChange::Type { to: kind.into() };
        let typed = with_property_type(text, "Owner", &to("text")).unwrap();
        assert_eq!(
            typed,
            "kioku: workspace@1\n# types\nproperties:\n  Due: date # by hand\n  Mood: { type: select, options: [Good] }\n  Owner: text\nname: Garden\n"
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
            with_property_type("kioku: workspace@1\n", "Due", &to("date")).unwrap(),
            "kioku: workspace@1\nproperties:\n  Due: date\n"
        );
        assert_eq!(
            with_property_type("properties:\n  Due: date\n", "Due", &back).unwrap(),
            ""
        );
    }

    #[test]
    fn refuses_a_file_that_does_not_read() {
        assert_eq!(read("theme: [unclosed"), Err(Refusal::Unreadable));
        assert!(with_list("theme: [unclosed", &list(&["A.md"])).is_err());
    }
}
