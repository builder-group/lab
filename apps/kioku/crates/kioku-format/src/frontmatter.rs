//! A page's frontmatter: the YAML between `---` lines at its top, which holds the page's properties.
//!
//! Kioku reads it with the YAML 1.2 core schema, so dates stay text and `yes` stays a word. It changes it line by
//! line: setting, removing or renaming a property rewrites only that property's lines, and every other byte stays as
//! written, comments, key order, quoting, line endings, block or flow lists and keys Kioku doesn't know alike. A
//! changed value keeps the form it had: its quotes, its list style, the space after its colon and a comment after it.
//! Items of a block list that stay are kept line by line.
//!
//! Every change is read back before it is answered: the properties must be the old ones with only the change made,
//! and the body must be the same, or the change is refused with [`Refusal::Unsafe`] rather than written.
//!
//! A value is written by the format spec's "YAML values". A property's string that YAML 1.1 reads as a date,
//! `Due: 2026-12-04`, is written plain, since a property without a type reads as a date by its value. The page's own
//! keys that hold text, `title`, `icon`, `cover`, `aliases` and `order`, quote it: `title: "2026-12-04"`.
//!
//! Where frontmatter starts and ends is the page body's rule, `kioku_markdown::frontmatter`.
//!
//! ```
//! use kioku_format::frontmatter;
//! use serde_json::{json, Map};
//!
//! let page = "---\nStatus: Draft # by hand\nTags: [a, b]\n---\nBody\n";
//! let set = Map::from_iter([("Status".to_string(), json!("Done"))]);
//! let changed = frontmatter::set(page, &set, &[]).unwrap();
//! assert_eq!(changed, "---\nStatus: Done # by hand\nTags: [a, b]\n---\nBody\n");
//! assert_eq!(frontmatter::read(&changed).unwrap()["Tags"], json!(["a", "b"]));
//! ```

use crate::dates::{self, DateValue};
use crate::order;
use crate::title::{ALIASES_KEY, TITLE_KEY};
use crate::yaml::{self, scalar, Dates, Quote};
use serde_json::{Map, Value};
use std::fmt;
use yaml_rust2::Yaml;

/// The key of when a page was made: a day `2026-11-27` or a local time `2026-11-27T10:00`
pub const CREATED_KEY: &str = "created";

/// The key of a locked page, `locked: true`, left out otherwise
pub const LOCKED_KEY: &str = "locked";

/// The key of a page shown at the window's full width, `full_width: true`, left out for the reading width
pub const FULL_WIDTH_KEY: &str = "full_width";

/// The page's own keys, which say how the page looks or sorts and aren't its properties, in the order a writer
/// writes them: the format spec's "Frontmatter"
pub const OWN_KEYS: [&str; 9] = [
    TITLE_KEY,
    "icon",
    "cover",
    "cover_position",
    order::KEY,
    CREATED_KEY,
    FULL_WIDTH_KEY,
    LOCKED_KEY,
    ALIASES_KEY,
];

/// The page's own keys whose values are text, so a value that YAML 1.1 reads as a date is quoted
const TEXT_KEYS: [&str; 5] = [TITLE_KEY, "icon", "cover", ALIASES_KEY, order::KEY];

/// Why a frontmatter can't be changed
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum Refusal {
    /// The frontmatter doesn't read as YAML properties, such as a half-typed edit by hand, so changing a property
    /// could drop the others
    Unreadable,
    /// The change would read back as something else than meant, such as in YAML this writer doesn't take apart
    Unsafe,
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Refusal::Unreadable => "the frontmatter isn't a YAML mapping",
            Refusal::Unsafe => "the change wouldn't read back as written",
        })
    }
}

impl std::error::Error for Refusal {}

/// A text split at its frontmatter: an opening line `---`, the YAML, and the next line that is `---`
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Split<'a> {
    /// The opening `---` line with its line ending, and the text's byte order mark before it when it has one
    pub open: &'a str,
    /// The YAML between the two lines, each line with its line ending
    pub yaml: &'a str,
    /// The closing `---` line, with its line ending unless the text ends there
    pub close: &'a str,
    /// The text after the closing line
    pub body: &'a str,
}

/// The text's frontmatter and body, `None` when it has no frontmatter
#[must_use]
pub fn split(text: &str) -> Option<Split<'_>> {
    let front = kioku_markdown::frontmatter(text)?;
    let body = front.body(text);
    Some(Split {
        open: &text[..front.yaml.start],
        yaml: front.yaml.of(text),
        close: &text[front.yaml.end..body],
        body: &text[body..],
    })
}

/// Whether the text's first line opens a frontmatter: `---` after a byte order mark, with a line ending. Opened and
/// never closed, it is no frontmatter, [`split`] answers `None` and the line reads as a rule, so a check that tells
/// the writer asks this.
///
/// ```
/// use kioku_format::frontmatter;
///
/// assert!(frontmatter::is_opened("---\nStatus: Done\n"));
/// assert!(frontmatter::split("---\nStatus: Done\n").is_none());
/// assert!(!frontmatter::is_opened("---"));
/// ```
#[must_use]
pub fn is_opened(text: &str) -> bool {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    text.strip_prefix("---")
        .is_some_and(|rest| rest.starts_with(['\n', '\r']))
}

/// The byte order mark that starts `text`, as Windows editors write it, or `""`. It stays first, before a frontmatter.
fn bom(text: &str) -> &'static str {
    if text.starts_with('\u{feff}') {
        "\u{feff}"
    } else {
        ""
    }
}

/// A page's properties and its body. Frontmatter that doesn't read as YAML properties reads as none.
#[must_use]
pub fn parse(text: &str) -> (Map<String, Value>, &str) {
    match split(text) {
        Some(split) => (properties(split.yaml).unwrap_or_default(), split.body),
        None => (Map::new(), text),
    }
}

/// When the page was made by its `created:`, a day or a local day and time, read as a date value reads it. It wins
/// over anything else a reader knows of when the page was made, such as the version that added it. `None` without
/// the key or for a value that isn't one day or moment.
///
/// ```
/// use kioku_format::frontmatter;
/// use serde_json::{json, Map};
///
/// let page = Map::from_iter([("created".to_string(), json!("2026-11-27T10:00"))]);
/// assert!(frontmatter::created(&page).unwrap().has_time);
/// assert_eq!(frontmatter::created(&Map::from_iter([("created".to_string(), json!("soon"))])), None);
/// ```
#[must_use]
pub fn created(properties: &Map<String, Value>) -> Option<DateValue> {
    dates::parse_text(properties.get(CREATED_KEY)?.as_str()?)
}

/// The properties of a page's text
///
/// # Errors
///
/// [`Refusal::Unreadable`] when its frontmatter doesn't read as YAML properties.
pub fn read(text: &str) -> Result<Map<String, Value>, Refusal> {
    match split(text) {
        Some(split) => properties(split.yaml).ok_or(Refusal::Unreadable),
        None => Ok(Map::new()),
    }
}

/// Sets each of `set` and removes each of `remove`, keeping every other byte. A `null` in `set` removes the
/// property too. A property the page doesn't have yet is added at the end of its frontmatter, which is made when
/// the page has none, and a frontmatter left with no lines is taken away.
///
/// # Errors
///
/// [`Refusal::Unreadable`] when the frontmatter doesn't read as YAML properties, [`Refusal::Unsafe`] when the change
/// wouldn't read back as meant.
pub fn set(text: &str, set: &Map<String, Value>, remove: &[String]) -> Result<String, Refusal> {
    set_with_empty(text, set, remove, &[])
}

/// `set`, and keeps each of `empty` as a property with no value, written `Name:` as Obsidian writes one: a property a
/// page has before it has a value, or whose value was cleared
///
/// # Errors
///
/// As [`set`].
pub fn set_with_empty(
    text: &str,
    set: &Map<String, Value>,
    remove: &[String],
    empty: &[String],
) -> Result<String, Refusal> {
    let mut expected = read(text)?;
    let mut doc = Doc::new(text);
    for key in empty {
        if expected.get(key) != Some(&Value::Null) {
            doc.set_empty(key);
        }
        expected.insert(key.clone(), Value::Null);
    }
    for (key, value) in set {
        if value.is_null() {
            expected.remove(key);
            doc.remove(key);
        } else {
            // A value that reads the same stays as written, whatever its quotes or list style
            if expected.get(key) != Some(value) {
                doc.set(key, value);
            }
            expected.insert(key.clone(), value.clone());
        }
    }
    for key in remove {
        expected.remove(key);
        doc.remove(key);
    }
    checked(text, doc.finish(), &expected)
}

/// `set` of one list, which a property new to the text gets one item per line, like a list of links. An empty list
/// removes the property.
///
/// # Errors
///
/// As [`set`].
pub fn set_list(text: &str, key: &str, items: &[Value]) -> Result<String, Refusal> {
    let mut expected = read(text)?;
    let mut doc = Doc::new(text);
    let value = Value::Array(items.to_vec());
    if items.is_empty() {
        expected.remove(key);
        doc.remove(key);
    } else if doc.find(key).is_none() {
        let key_text = yaml::key(key, Quote::Plain, false);
        let lines = block_list(&key_text, items, doc.newline, dates_of(key));
        doc.lines.extend(lines);
        expected.insert(key.to_string(), value);
    } else {
        if expected.get(key) != Some(&value) {
            doc.set(key, &value);
        }
        expected.insert(key.to_string(), value);
    }
    checked(text, doc.finish(), &expected)
}

/// Sets the entry `name` of the mapping under the property `key` to `value`, `None` taking it out, such as one type in
/// `properties:` of `kioku.yaml`. In a mapping of one entry per line only the entry's lines change, and it is written
/// on one line, a mapping as `{ type: select, options: [A] }`; a key whose value is another form, such as a flow
/// mapping, is written again as a whole. A key without a mapping yet gets one, and goes when its last entry does.
///
/// # Errors
///
/// As [`set`], and [`Refusal::Unsafe`] when `key` holds something other than a mapping.
pub fn set_entry(
    text: &str,
    key: &str,
    name: &str,
    value: Option<&Value>,
) -> Result<String, Refusal> {
    let mut expected = read(text)?;
    let mut entries = match expected.get(key) {
        Some(Value::Object(entries)) => entries.clone(),
        None | Some(Value::Null) => Map::new(),
        Some(_) => return Err(Refusal::Unsafe),
    };
    match value {
        Some(value) => entries.insert(name.to_string(), value.clone()),
        None => entries.remove(name),
    };
    let mut doc = Doc::new(text);
    if entries.is_empty() {
        expected.remove(key);
        doc.remove(key);
    } else {
        expected.insert(key.to_string(), Value::Object(entries.clone()));
        if !doc.set_entry(key, name, value) {
            doc.set(key, &Value::Object(entries));
        }
    }
    checked(text, doc.finish(), &expected)
}

/// Renames the property `from` to `to`, keeping its value's lines and how its key is quoted. A value already under
/// `to` gives way to the renamed one. The text as it is when it has no `from`.
///
/// # Errors
///
/// As [`set`].
pub fn rename_key(text: &str, from: &str, to: &str) -> Result<String, Refusal> {
    let mut expected = read(text)?;
    let Some(value) = expected.remove(from) else {
        return Ok(text.to_string());
    };
    if from == to {
        return Ok(text.to_string());
    }
    expected.insert(to.to_string(), value);
    let mut doc = Doc::new(text);
    doc.remove(to);
    doc.rename(from, to);
    checked(text, doc.finish(), &expected)
}

/// Renames the option `from` of `property` to `to`, as its value or an item of its list; `None` removes it, and the
/// property with it when no item is left. The text as it is when the property doesn't have the option.
///
/// # Errors
///
/// As [`set`].
pub fn rename_option(
    text: &str,
    property: &str,
    from: &str,
    to: Option<&str>,
) -> Result<String, Refusal> {
    let properties = read(text)?;
    let next = match properties.get(property) {
        Some(Value::String(value)) if value == from => to.map(|to| Value::String(to.to_string())),
        Some(Value::Array(items)) if items.iter().any(|item| item.as_str() == Some(from)) => {
            let items: Vec<Value> = items
                .iter()
                .filter_map(|item| match (item.as_str(), to) {
                    (Some(value), Some(to)) if value == from => Some(Value::String(to.to_string())),
                    (Some(value), None) if value == from => None,
                    _ => Some(item.clone()),
                })
                .collect();
            (!items.is_empty()).then_some(Value::Array(items))
        }
        _ => return Ok(text.to_string()),
    };
    let mut change = Map::new();
    change.insert(property.to_string(), next.unwrap_or(Value::Null));
    set(text, &change, &[])
}

/// `after` when it reads as `expected` with the body of `before`, so no change ever writes more or less than it
/// says. A change these lines can't make, such as of a key inside a flow mapping, leaves `after` as `before`, which
/// then doesn't read as `expected`.
fn checked(before: &str, after: String, expected: &Map<String, Value>) -> Result<String, Refusal> {
    // The byte order mark stays first, before a frontmatter or not
    let body = |text: &str| split(text).map_or(text.len() - bom(text).len(), |s| s.body.len());
    let is_same_body = bom(before) == bom(&after)
        && before[before.len() - body(before)..] == after[after.len() - body(&after)..];
    if !is_same_body || read(&after).as_ref() != Ok(expected) {
        return Err(Refusal::Unsafe);
    }
    Ok(after)
}

// MARK: - Reading YAML

/// The properties of a frontmatter's YAML, `None` when it isn't a mapping
fn properties(text: &str) -> Option<Map<String, Value>> {
    match yaml::first(text).ok()? {
        None | Some(Yaml::Null) => Some(Map::new()),
        Some(Yaml::Hash(hash)) => Some(
            hash.into_iter()
                .filter_map(|(k, v)| Some((yaml::key_json(k)?, yaml::value_json(v))))
                .collect(),
        ),
        Some(_) => None,
    }
}

/// One YAML value written on its own, such as a list item's text
fn value_of(text: &str) -> Option<Value> {
    Some(yaml::value_json(yaml::first(text).ok()??))
}

/// How a value of `key` writes a string YAML 1.1 reads as a date, see the module's docs
fn dates_of(key: &str) -> Dates {
    if TEXT_KEYS.contains(&key) {
        Dates::Quoted
    } else {
        Dates::Plain
    }
}

/// `text` with `key` set to `value`: where it is, else as the first key, as a writer orders the page's own keys in a
/// page it makes
pub(crate) fn set_first(text: &str, key: &str, value: &Value) -> Result<String, Refusal> {
    let mut expected = read(text)?;
    let mut doc = Doc::new(text);
    if doc.find(key).is_some() {
        doc.set(key, value);
    } else {
        let key_text = yaml::key(key, Quote::Plain, false);
        let lines = fresh(&key_text, value, doc.newline, dates_of(key));
        doc.lines.splice(0..0, lines);
    }
    expected.insert(key.to_string(), value.clone());
    checked(text, doc.finish(), &expected)
}

// MARK: - Lines

/// `yaml`, a YAML mapping on its own such as a fenced block's body, with `change` made line by line as [`set`]
/// makes it: a key with `Some` value set, one with `None` removed. Every value is text, so a string YAML 1.1 reads as
/// a date is quoted. A key new to it goes after the last key before it in `order`, keys not in `order` coming last,
/// or first when none is.
///
/// # Errors
///
/// [`Refusal::Unreadable`] when `yaml` isn't a mapping, [`Refusal::Unsafe`] when the change wouldn't read back as
/// meant.
pub(crate) fn set_mapping(
    yaml: &str,
    change: &[(&str, Option<Value>)],
    order: &[&str],
) -> Result<String, Refusal> {
    let mut expected = properties(yaml).ok_or(Refusal::Unreadable)?;
    let mut doc = Doc {
        text: yaml,
        split: None,
        newline: newline_of(yaml),
        lines: lines_of(yaml).map(str::to_string).collect(),
        text_values: true,
    };
    // A last line without its line ending gets one, so a key can follow it
    if let Some(last) = doc.lines.last_mut() {
        if without_eol(last).len() == last.len() {
            last.push_str(doc.newline);
        }
    }
    for (key, value) in change {
        let Some(value) = value else {
            expected.remove(*key);
            doc.remove(key);
            continue;
        };
        if expected.get(*key) != Some(value) {
            if doc.find(key).is_some() {
                doc.set(key, value);
            } else {
                doc.insert(key, value, order);
            }
        }
        expected.insert((*key).to_string(), value.clone());
    }
    let after = doc.lines.concat();
    if properties(&after).as_ref() != Some(&expected) {
        return Err(Refusal::Unsafe);
    }
    Ok(after)
}

/// A page's frontmatter as lines to change, each with its line ending
struct Doc<'a> {
    text: &'a str,
    split: Option<Split<'a>>,
    /// The line ending of new lines: the frontmatter's, or the text's first for a page without one
    newline: &'static str,
    lines: Vec<String>,
    /// Every value is text, as in a fenced block's body, so a string that reads as a date is quoted
    text_values: bool,
}

impl<'a> Doc<'a> {
    fn new(text: &'a str) -> Doc<'a> {
        let split = split(text);
        let first = split.as_ref().map_or(text, |s| s.open);
        let lines = split.as_ref().map_or(Vec::new(), |s| {
            lines_of(s.yaml).map(str::to_string).collect()
        });
        Doc {
            text,
            split,
            newline: newline_of(first),
            lines,
            text_values: false,
        }
    }

    /// How a value of `key` writes a string that reads as a date
    fn dates(&self, key: &str) -> Dates {
        if self.text_values {
            Dates::Quoted
        } else {
            dates_of(key)
        }
    }

    /// `name` new, after the last property before it in `order`, else first
    fn insert(&mut self, name: &str, value: &Value, order: &[&str]) {
        let rank = |key: &str| order.iter().position(|k| *k == key).unwrap_or(order.len());
        let mut at = 0;
        for start in 0..self.lines.len() {
            if let Some(key) = key_of(&self.lines[start]) {
                if rank(&key.name) < rank(name) {
                    at = self.extent(start);
                }
            }
        }
        let key = yaml::key(name, Quote::Plain, false);
        let lines = fresh(&key, value, self.newline, self.dates(name));
        self.lines.splice(at..at, lines);
    }

    /// The text with the changed lines
    fn finish(self) -> String {
        let is_empty = self.lines.iter().all(|line| line.trim().is_empty());
        match self.split {
            // Taken away once its last property is, not when it had none to begin with
            Some(split) if is_empty && !split.yaml.trim().is_empty() => {
                format!("{}{}", bom(split.open), split.body)
            }
            Some(split) => format!(
                "{}{}{}{}",
                split.open,
                self.lines.concat(),
                split.close,
                split.body
            ),
            None if self.lines.is_empty() => self.text.to_string(),
            None => format!(
                "{bom}---{nl}{}---{nl}{}",
                self.lines.concat(),
                &self.text[bom(self.text).len()..],
                bom = bom(self.text),
                nl = self.newline
            ),
        }
    }

    /// The lines of the first property named `name`: its key's line and the lines its value goes on to
    fn find(&self, name: &str) -> Option<Entry> {
        for (start, line) in self.lines.iter().enumerate() {
            let Some(key) = key_of(line) else {
                continue;
            };
            if key.name == name {
                return Some(Entry {
                    start,
                    end: self.extent(start),
                    key,
                });
            }
        }
        None
    }

    /// The end of the property starting at `start`: indented lines and list items below it, with blank lines and
    /// comments between them, but not the ones after its last line
    fn extent(&self, start: usize) -> usize {
        let mut end = start + 1;
        for (i, line) in self.lines.iter().enumerate().skip(start + 1) {
            let content = without_eol(line);
            let is_item =
                content.starts_with('-') && content[1..].chars().next().is_none_or(is_blank);
            let is_indented = content.starts_with(is_blank) && !content.trim().is_empty();
            if is_item || is_indented {
                end = i + 1;
            } else if !content.trim().is_empty() && !content.starts_with('#') {
                break;
            }
        }
        end
    }

    fn set(&mut self, name: &str, value: &Value) {
        match self.find(name) {
            Some(entry) => {
                let lines = self.changed(&entry, value);
                self.lines.splice(entry.start..entry.end, lines);
            }
            None => {
                let key = yaml::key(name, Quote::Plain, false);
                let lines = fresh(&key, value, self.newline, self.dates(name));
                self.lines.extend(lines);
            }
        }
    }

    /// The property with no value, `Name:`, in place of its lines or at the end
    fn set_empty(&mut self, name: &str) {
        match self.find(name) {
            Some(entry) => {
                let line = &self.lines[entry.start];
                let eol = eol_of(line, self.newline);
                let empty = format!("{}:{eol}", &line[..entry.key.end]);
                self.lines.splice(entry.start..entry.end, [empty]);
            }
            None => {
                let key = yaml::key(name, Quote::Plain, false);
                self.lines.push(format!("{key}:{}", self.newline));
            }
        }
    }

    fn remove(&mut self, name: &str) {
        if let Some(entry) = self.find(name) {
            self.lines.drain(entry.start..entry.end);
        }
    }

    /// `set_entry` in a mapping of one entry per line below `key`'s line, made when there is no `key`. `false` when
    /// `key` holds anything else, such as a flow mapping, so the caller writes it as a whole.
    fn set_entry(&mut self, key: &str, name: &str, value: Option<&Value>) -> bool {
        let line_of = |indent: &str, eol: &str, value: &Value| {
            let key = yaml::key(name, Quote::Plain, false);
            let value = scalar(value, Quote::Plain, false, Dates::Plain);
            format!("{indent}{key}: {value}{eol}")
        };
        let Some(entry) = self.find(key) else {
            if let Some(value) = value {
                let eol = self.newline;
                let head = format!("{}:{eol}", yaml::key(key, Quote::Plain, false));
                self.lines.extend([head, line_of("  ", eol, value)]);
            }
            return true;
        };
        let head = without_eol(&self.lines[entry.start]);
        let rest = head[entry.key.after_colon..].trim_start_matches(is_blank);
        if !rest.is_empty() && !rest.starts_with('#') {
            return false;
        }
        let eol = eol_of(&self.lines[entry.start], self.newline).to_string();
        let is_entry_line = |line: &str| {
            let content = without_eol(line);
            !content.trim().is_empty() && !content.trim_start().starts_with('#')
        };
        let children = entry.start + 1..entry.end;
        let indent = self.lines[children.clone()]
            .iter()
            .find(|line| is_entry_line(line))
            .map_or("  ".to_string(), |line| {
                let content = without_eol(line);
                content[..content.len() - content.trim_start_matches(is_blank).len()].to_string()
            });
        // Each entry's first line, at the mapping's indent; anything else there, such as a list, is written whole
        let mut found = None;
        let mut next_entry = Vec::new();
        for i in children.clone() {
            let line = &self.lines[i];
            if !is_entry_line(line) {
                continue;
            }
            let at_indent =
                line.starts_with(&indent) && !line[indent.len()..].starts_with(is_blank);
            if !at_indent {
                continue;
            }
            let Some(child) = key_of(&line[indent.len()..]) else {
                return false;
            };
            next_entry.push(i);
            if child.name == name && found.is_none() {
                found = Some(i);
            }
        }
        match found {
            Some(start) => {
                // The entry's lines run to the next entry, without the blank lines and comments before it
                let next = next_entry
                    .iter()
                    .copied()
                    .find(|&i| i > start)
                    .unwrap_or(entry.end);
                let end = (start + 1..next)
                    .rev()
                    .find(|&i| is_entry_line(&self.lines[i]))
                    .map_or(start + 1, |i| i + 1);
                let eol = eol_of(&self.lines[start], &eol).to_string();
                let lines = value.map(|value| line_of(&indent, &eol, value));
                self.lines.splice(start..end, lines);
            }
            None => {
                if let Some(value) = value {
                    self.lines.insert(entry.end, line_of(&indent, &eol, value));
                }
            }
        }
        true
    }

    fn rename(&mut self, from: &str, to: &str) {
        if let Some(entry) = self.find(from) {
            let line = &self.lines[entry.start];
            let key = yaml::key(to, entry.key.quote, false);
            self.lines[entry.start] = format!("{key}{}", &line[entry.key.end..]);
        }
    }

    /// The property's lines with `value`, in the form its old value had where that form can hold it
    fn changed(&self, entry: &Entry, value: &Value) -> Vec<String> {
        let line = &self.lines[entry.start];
        let eol = eol_of(line, self.newline);
        let lines = &self.lines[entry.start..entry.end];
        let dates = self.dates(&entry.key.name);
        match (form_of(lines, entry), value) {
            (
                Form::Scalar {
                    before,
                    quote,
                    after,
                },
                v,
            ) if !v.is_array() && !v.is_object() => {
                vec![format!("{before}{}{after}", scalar(v, quote, false, dates))]
            }
            (Form::Flow { before, after }, Value::Array(_)) => {
                vec![format!(
                    "{before}{}{after}",
                    scalar(value, Quote::Plain, false, dates)
                )]
            }
            (
                Form::Block {
                    head,
                    indent,
                    items,
                },
                Value::Array(values),
            ) if !values.is_empty() => {
                let mut out = vec![head];
                out.extend(block_items(&items, values, &indent, eol, dates));
                out
            }
            _ => fresh(&line[..entry.key.end], value, eol, dates),
        }
    }
}

/// A property's lines among the frontmatter's
struct Entry {
    start: usize,
    end: usize,
    key: Key,
}

/// A property's key on its first line
struct Key {
    name: String,
    quote: Quote,
    /// Where the key's text ends, before the colon
    end: usize,
    /// Where the line goes on after the colon
    after_colon: usize,
}

/// How a property's value is written, for writing a new value the same way
enum Form {
    /// On the key's line: what comes before it, its quotes, and what follows it, such as a comment
    Scalar {
        before: String,
        quote: Quote,
        after: String,
    },
    /// A flow list `[a, b]` on the key's line
    Flow { before: String, after: String },
    /// A list of one item per line below the key's line
    Block {
        head: String,
        indent: String,
        items: Vec<Item>,
    },
    /// Anything else, such as a nested mapping or text on several lines, written again as a whole
    Other,
}

/// A line of a block list
struct Item {
    /// Blank lines and comments right above it, which go where it goes
    lead: Vec<String>,
    line: String,
    value: Option<Value>,
    /// The line up to its value, such as `  - `
    before: String,
    quote: Quote,
    /// What follows the value, such as a comment, with the line ending
    after: String,
}

fn form_of(lines: &[String], entry: &Entry) -> Form {
    let line = &lines[0];
    let content = without_eol(line);
    let eol = &line[content.len()..];
    let rest = &content[entry.key.after_colon..];
    let start = entry.key.after_colon + (rest.len() - rest.trim_start_matches(is_blank).len());
    let value = &content[start..];
    if value.is_empty() || value.starts_with('#') {
        return block_of(line, &lines[1..]).unwrap_or(Form::Other);
    }
    if lines.len() > 1 {
        return Form::Other;
    }
    if value.starts_with('[') {
        return match flow_end(value) {
            Some(end) if is_rest(&value[end..]) => Form::Flow {
                before: content[..start].to_string(),
                after: format!("{}{eol}", &value[end..]),
            },
            _ => Form::Other,
        };
    }
    match token(value) {
        Some((quote, end)) => Form::Scalar {
            before: content[..start].to_string(),
            quote,
            after: format!("{}{eol}", &value[end..]),
        },
        None => Form::Other,
    }
}

/// A block list below `head`, `None` when the lines are something else
fn block_of(head: &str, lines: &[String]) -> Option<Form> {
    let mut items = Vec::new();
    let mut lead = Vec::new();
    let mut indent: Option<String> = None;
    for line in lines {
        let content = without_eol(line);
        if content.trim().is_empty() || content.trim_start().starts_with('#') {
            lead.push(line.clone());
            continue;
        }
        let spaces = content.len() - content.trim_start_matches(is_blank).len();
        let after_dash = content[spaces..].strip_prefix('-')?;
        if !after_dash.starts_with(is_blank) {
            return None;
        }
        if indent.get_or_insert_with(|| content[..spaces].to_string()) != &content[..spaces] {
            return None;
        }
        let start = content.len() - after_dash.trim_start_matches(is_blank).len();
        let (quote, end) = token(&content[start..])?;
        items.push(Item {
            lead: std::mem::take(&mut lead),
            line: line.clone(),
            value: value_of(&content[start..start + end]),
            before: content[..start].to_string(),
            quote,
            after: line[start + end..].to_string(),
        });
    }
    Some(Form::Block {
        head: head.to_string(),
        indent: indent?,
        items,
    })
}

/// The lines of a block list holding `values`: an item that stays keeps its line, a changed one takes the place
/// and form of the one it replaces, and a new one is written with the list's indent
fn block_items(
    items: &[Item],
    values: &[Value],
    indent: &str,
    eol: &str,
    dates: Dates,
) -> Vec<String> {
    let mut used = vec![false; items.len()];
    let kept: Vec<Option<usize>> = values
        .iter()
        .map(|value| {
            let found =
                (0..items.len()).find(|&i| !used[i] && items[i].value.as_ref() == Some(value));
            if let Some(i) = found {
                used[i] = true;
            }
            found
        })
        .collect();
    let mut out = Vec::new();
    for (i, value) in values.iter().enumerate() {
        if let Some(k) = kept[i] {
            out.extend(items[k].lead.iter().cloned());
            out.push(items[k].line.clone());
        } else if i < items.len() && !used[i] {
            used[i] = true;
            let item = &items[i];
            out.extend(item.lead.iter().cloned());
            out.push(format!(
                "{}{}{}",
                item.before,
                scalar(value, item.quote, false, dates),
                item.after
            ));
        } else {
            out.push(format!(
                "{indent}- {}{eol}",
                scalar(value, Quote::Plain, false, dates)
            ));
        }
    }
    out
}

/// A property written new: a list of links one per line, so each shows as its own line in a diff, and other
/// values on the key's line
fn fresh(key: &str, value: &Value, eol: &str, dates: Dates) -> Vec<String> {
    let is_link = |item: &Value| {
        item.as_str()
            .is_some_and(|s| s.starts_with("[[") && s.ends_with("]]"))
    };
    match value {
        Value::Array(items) if !items.is_empty() && items.iter().all(is_link) => {
            block_list(key, items, eol, dates)
        }
        _ => vec![format!(
            "{key}: {}{eol}",
            scalar(value, Quote::Plain, false, dates)
        )],
    }
}

/// A list property written new, one item per line
fn block_list(key: &str, items: &[Value], eol: &str, dates: Dates) -> Vec<String> {
    let mut lines = vec![format!("{key}:{eol}")];
    lines.extend(
        items
            .iter()
            .map(|item| format!("  - {}{eol}", scalar(item, Quote::Plain, false, dates))),
    );
    lines
}

// MARK: - Taking lines apart

/// The key of a property's first line: a line at the left edge with a plain, single- or double-quoted key and a colon
fn key_of(line: &str) -> Option<Key> {
    let content = without_eol(line);
    let first = content.chars().next()?;
    if first.is_whitespace() || first == '#' || first == '?' {
        return None;
    }
    if first == '-' && content[1..].chars().next().is_none_or(is_blank) {
        return None;
    }
    let (name, quote, end) = match first {
        '"' => {
            let end = closing_double(content)? + 1;
            match value_of(&content[..end])? {
                Value::String(name) => (name, Quote::Double, end),
                _ => return None,
            }
        }
        '\'' => {
            let end = closing_single(content)? + 1;
            (content[1..end - 1].replace("''", "'"), Quote::Single, end)
        }
        _ => {
            let colon = content
                .char_indices()
                .find(|&(i, c)| c == ':' && content[i + 1..].chars().next().is_none_or(is_blank))?
                .0;
            let name = content[..colon].trim_end();
            (name.to_string(), Quote::Plain, name.len())
        }
    };
    let rest = &content[end..];
    let colon = end + (rest.len() - rest.trim_start_matches(is_blank).len());
    if !content[colon..].starts_with(':') {
        return None;
    }
    let after_colon = colon + 1;
    if !content[after_colon..].is_empty() && !content[after_colon..].starts_with(is_blank) {
        return None;
    }
    Some(Key {
        name,
        quote,
        end,
        after_colon,
    })
}

/// A scalar at the start of `value`: its quotes and where it ends, `None` for anything else, such as a flow
/// collection, a block scalar or an anchor, or a quoted scalar followed by more than a comment
fn token(value: &str) -> Option<(Quote, usize)> {
    let (quote, end) = match value.chars().next()? {
        // An empty string needs its quotes, so they say nothing of how its next value is written
        _ if value.starts_with("\"\"") || value.starts_with("''") => (Quote::Plain, 2),
        '"' => (Quote::Double, closing_double(value)? + 1),
        '\'' => (Quote::Single, closing_single(value)? + 1),
        c if "[]{}|>&*!%@`,".contains(c) => return None,
        _ => {
            let end = value
                .char_indices()
                .find(|&(i, c)| c == '#' && value[..i].ends_with(is_blank))
                .map_or(value.len(), |(i, _)| i);
            (Quote::Plain, value[..end].trim_end().len())
        }
    };
    is_rest(&value[end..]).then_some((quote, end))
}

/// Where a flow list that starts `value` ends, after its `]`
fn flow_end(value: &str) -> Option<usize> {
    let mut depth = 0;
    let mut quote: Option<char> = None;
    let mut chars = value.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        match (quote, c) {
            (Some('"'), '\\') => {
                chars.next();
            }
            (Some('\''), '\'') if chars.peek().map(|&(_, n)| n) == Some('\'') => {
                chars.next();
            }
            (Some(q), c) if c == q => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '[' | '{') => depth += 1,
            (None, ']' | '}') => {
                depth -= 1;
                if depth == 0 {
                    return Some(i + 1);
                }
            }
            _ => {}
        }
    }
    None
}

/// Whether what follows a value on its line is only blanks and a comment
fn is_rest(rest: &str) -> bool {
    let trimmed = rest.trim_start_matches(is_blank);
    trimmed.is_empty() || (trimmed.starts_with('#') && trimmed.len() < rest.len())
}

fn closing_double(text: &str) -> Option<usize> {
    let mut chars = text.char_indices().skip(1);
    while let Some((i, c)) = chars.next() {
        match c {
            '\\' => {
                chars.next();
            }
            '"' => return Some(i),
            _ => {}
        }
    }
    None
}

fn closing_single(text: &str) -> Option<usize> {
    let mut chars = text.char_indices().skip(1).peekable();
    while let Some((i, c)) = chars.next() {
        if c == '\'' {
            if chars.peek().map(|&(_, n)| n) == Some('\'') {
                chars.next();
            } else {
                return Some(i);
            }
        }
    }
    None
}

fn is_blank(c: char) -> bool {
    c == ' ' || c == '\t'
}

/// The lines of `text`, each with its line ending: `\n`, `\r\n` or a lone `\r`
fn lines_of(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = text;
    std::iter::from_fn(move || {
        if rest.is_empty() {
            return None;
        }
        let end = rest.find(['\n', '\r']).map_or(rest.len(), |at| {
            at + if rest[at..].starts_with("\r\n") { 2 } else { 1 }
        });
        let (line, after) = rest.split_at(end);
        rest = after;
        Some(line)
    })
}

/// The line ending of `text`'s first line, `\n` when it has none
pub(crate) fn newline_of(text: &str) -> &'static str {
    let first = lines_of(text).next().unwrap_or("");
    match &first[without_eol(first).len()..] {
        "\r\n" => "\r\n",
        "\r" => "\r",
        _ => "\n",
    }
}

fn without_eol(line: &str) -> &str {
    let line = line.strip_suffix('\n').unwrap_or(line);
    line.strip_suffix('\r').unwrap_or(line)
}

fn eol_of<'b>(line: &'b str, default: &'b str) -> &'b str {
    let eol = &line[without_eol(line).len()..];
    if eol.is_empty() {
        default
    } else {
        eol
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Frontmatter as people, agents, the importer and other apps write it
    const CORPUS: &[(&str, &str)] = &[
        (
            "comments",
            "---\n# Reading notes\nStatus: Reading # since May\nAuthor: Ursula K. Le Guin\n\n# rated out of 5\nRating: 4\n---\nThe ansible chapter.\n",
        ),
        (
            "crlf",
            "---\r\nStatus: Reading\r\nTags:\r\n  - Fiction\r\n  - Space\r\n---\r\nBody\r\n",
        ),
        (
            "quoted keys",
            "---\n\"Due date\": 2026-11-27\n'Owner''s pick': Ada\n\"A: b\": 1\n---\n",
        ),
        (
            "block lists",
            "---\nTags:\n  - Friend # met at work\n  - Neighbor\nPillars:\n- \"[[Health]]\"\n- \"[[Career]]\"\nEmail: bo@example.org\n---\nNotes\n",
        ),
        (
            "flow lists",
            "---\nTags: [Writing, 'Home', \"Money\"] # top three\nScore: 7\n---\n",
        ),
        (
            "unicode",
            "---\nicon: 🧭\nTítulo: Café ☕\nTags: [日本, Ü]\n---\n# Überblick\n",
        ),
        (
            "unknown keys",
            "---\nStatus: Reading\nmeta:\n  source: notion\n  id: 3\nNotes: |\n  line one\n\n  line two\naliases: &a [x, y]\n---\nBody\n",
        ),
        ("empty", "---\n---\nBody\n"),
        ("missing", "Just text\n"),
        ("missing, crlf", "Just text\r\nand more\r\n"),
    ];

    fn case(name: &str) -> &'static str {
        CORPUS.iter().find(|(n, _)| *n == name).unwrap().1
    }

    fn set_one(text: &str, key: &str, value: Value) -> String {
        let set = Map::from_iter([(key.to_string(), value)]);
        set_text(text, &set)
    }

    fn set_text(text: &str, set: &Map<String, Value>) -> String {
        super::set(text, set, &[]).unwrap()
    }

    fn removed(text: &str, key: &str) -> String {
        super::set(text, &Map::new(), &[key.to_string()]).unwrap()
    }

    #[test]
    fn a_first_line_of_three_dashes_opens_a_frontmatter_closed_or_not() {
        for opened in [
            "---\n",
            "---\r\nA: 1\n",
            "---\rA: 1\r---\r",
            "\u{feff}---\nA: 1\n",
        ] {
            assert!(is_opened(opened), "{opened:?}");
        }
        for not in ["", "---", "--- \n", "----\n", "Intro\n---\n", " ---\n"] {
            assert!(!is_opened(not), "{not:?}");
        }
        // Every frontmatter of the corpus is closed, so it opens exactly where split finds one
        for (name, text) in CORPUS {
            assert_eq!(split(text).is_some(), is_opened(text), "{name}");
        }
    }

    #[test]
    fn an_empty_property_is_written_with_no_value_and_keeps_its_place() {
        let empty = |text: &str, key: &str| {
            set_with_empty(text, &Map::new(), &[], &[key.to_string()]).unwrap()
        };
        // New at the end, as Obsidian writes a property without a value
        let text = "---\nStatus: Reading # since May\nRating: 4\n---\nBody\n";
        assert_eq!(
            empty(text, "Due date"),
            "---\nStatus: Reading # since May\nRating: 4\nDue date:\n---\nBody\n"
        );
        // Cleared where it is, a list's items with it, and set again in the same place
        let cleared = empty(case("block lists"), "Tags");
        assert_eq!(
            cleared,
            "---\nTags:\nPillars:\n- \"[[Health]]\"\n- \"[[Career]]\"\nEmail: bo@example.org\n---\nNotes\n"
        );
        assert_eq!(read(&cleared).unwrap()["Tags"], Value::Null);
        assert!(set_one(&cleared, "Tags", json!(["Friend"]))
            .starts_with("---\nTags: [Friend]\nPillars:"));
        // Already empty: nothing changes
        assert_eq!(empty(&cleared, "Tags"), cleared);
        assert_eq!(empty(case("crlf"), "Due"), "---\r\nStatus: Reading\r\nTags:\r\n  - Fiction\r\n  - Space\r\nDue:\r\n---\r\nBody\r\n");
    }

    #[test]
    fn every_case_reads_and_stays_as_written_when_nothing_changes() {
        for (name, text) in CORPUS {
            let properties = read(text).unwrap_or_else(|_| panic!("{name} reads"));
            // Each property set to its own value
            for (key, value) in &properties {
                assert_eq!(&set_one(text, key, value.clone()), text, "{name}: {key}");
            }
            // A property it doesn't have, removed, and renamed
            assert_eq!(&removed(text, "Nope"), text, "{name}");
            assert_eq!(&rename_key(text, "Nope", "Other").unwrap(), text, "{name}");
            // Added and removed again: only a frontmatter that was empty doesn't come back
            let added = set_one(text, "Added", json!("x"));
            assert_ne!(&added, text, "{name}");
            let back = removed(&added, "Added");
            if *name == "empty" {
                assert_eq!(back, "Body\n");
            } else {
                assert_eq!(&back, text, "{name}");
            }
        }
    }

    #[test]
    fn setting_changes_only_the_value_and_keeps_its_comment_and_quotes() {
        let text = case("comments");
        assert_eq!(
            set_one(text, "Status", json!("Done")),
            "---\n# Reading notes\nStatus: Done # since May\nAuthor: Ursula K. Le Guin\n\n# rated out of 5\nRating: 4\n---\nThe ansible chapter.\n"
        );
        assert_eq!(
            set_one(text, "Rating", json!(5)),
            text.replace("Rating: 4", "Rating: 5")
        );
        // A value that would read as something else is quoted, and a quoted one keeps its quotes
        assert_eq!(
            set_one(text, "Rating", json!("5")),
            text.replace("Rating: 4", "Rating: \"5\"")
        );
        assert_eq!(
            set_one("---\nAnswer: 'No'\n---\n", "Answer", json!("Done")),
            "---\nAnswer: 'Done'\n---\n"
        );
        assert_eq!(
            set_one(
                "---\nAnswer:   \"Reading\"\n---\n",
                "Answer",
                json!("It's \"done\"")
            ),
            "---\nAnswer:   \"It's \\\"done\\\"\"\n---\n"
        );
        for (value, written) in [
            (json!("yes"), "\"yes\""),
            (json!("10:30"), "\"10:30\""),
            (json!("2026-11-27"), "2026-11-27"),
            (json!("[[Health]]"), "\"[[Health]]\""),
            (json!("Two\nlines"), "\"Two\\nlines\""),
            (json!(true), "true"),
            (json!(2.5), "2.5"),
            (
                json!({"start": "2026-12-01", "end": "2026-12-03"}),
                "{ start: 2026-12-01, end: 2026-12-03 }",
            ),
        ] {
            assert_eq!(
                set_one("---\nA: x\n---\n", "A", value.clone()),
                format!("---\nA: {written}\n---\n"),
                "{value}"
            );
        }
    }

    #[test]
    fn values_that_a_reader_would_turn_into_another_type_are_quoted() {
        for text in [
            "0x1F", "1e3", ".inf", "10:30", "y", "On", "~", "", " padded",
        ] {
            assert_eq!(
                set_one("", "A", json!(text)),
                format!("---\nA: {}\n---\n", yaml::double(text))
            );
        }
        // A property's date stays plain, the page's own text keys quote one
        assert_eq!(
            set_one("", "Due", json!("2026-11-30")),
            "---\nDue: 2026-11-30\n---\n"
        );
        assert_eq!(
            set_one("", "title", json!("2026-11-30")),
            "---\ntitle: \"2026-11-30\"\n---\n"
        );
        assert_eq!(
            set_one("---\ntitle: x\n---\n", "title", json!("2026-11-30")),
            "---\ntitle: \"2026-11-30\"\n---\n"
        );
        assert_eq!(
            set_one("", "aliases", json!(["2026-11-30", "Mon"])),
            "---\naliases: [\"2026-11-30\", Mon]\n---\n"
        );
    }

    #[test]
    fn lone_carriage_returns_end_lines_as_in_the_body() {
        let text = "---\rStatus: Reading\rTags: [a]\r---\rBody\r";
        assert_eq!(read(text).unwrap()["Status"], json!("Reading"));
        assert_eq!(
            set_one(text, "Status", json!("Done")),
            "---\rStatus: Done\rTags: [a]\r---\rBody\r"
        );
        assert_eq!(
            set_one(text, "Rating", json!(4)),
            "---\rStatus: Reading\rTags: [a]\rRating: 4\r---\rBody\r"
        );
        assert_eq!(
            set_one("Just text\rmore\r", "A", json!(1)),
            "---\rA: 1\r---\rJust text\rmore\r"
        );
    }

    #[test]
    fn removing_takes_only_the_property_s_lines() {
        let text = case("comments");
        assert_eq!(
            removed(text, "Author"),
            "---\n# Reading notes\nStatus: Reading # since May\n\n# rated out of 5\nRating: 4\n---\nThe ansible chapter.\n"
        );
        assert_eq!(
            removed(case("block lists"), "Tags"),
            "---\nPillars:\n- \"[[Health]]\"\n- \"[[Career]]\"\nEmail: bo@example.org\n---\nNotes\n"
        );
        // A null in `set` removes too, and the last property takes the frontmatter with it, unless comments stay
        assert_eq!(
            set_one("---\nA: 1\n---\nBody\n", "A", Value::Null),
            "Body\n"
        );
        assert_eq!(
            removed("---\n# keep\nA: 1\n---\nBody\n", "A"),
            "---\n# keep\n---\nBody\n"
        );
    }

    #[test]
    fn crlf_stays_crlf() {
        let text = case("crlf");
        assert_eq!(
            set_one(text, "Status", json!("Done")),
            "---\r\nStatus: Done\r\nTags:\r\n  - Fiction\r\n  - Space\r\n---\r\nBody\r\n"
        );
        assert_eq!(
            set_one(text, "Tags", json!(["Fiction", "Classic"])),
            "---\r\nStatus: Reading\r\nTags:\r\n  - Fiction\r\n  - Classic\r\n---\r\nBody\r\n"
        );
        assert_eq!(
            set_one(text, "Rating", json!(4)),
            "---\r\nStatus: Reading\r\nTags:\r\n  - Fiction\r\n  - Space\r\nRating: 4\r\n---\r\nBody\r\n"
        );
        assert_eq!(
            set_one(case("missing, crlf"), "A", json!(1)),
            "---\r\nA: 1\r\n---\r\nJust text\r\nand more\r\n"
        );
        assert_eq!(
            rename_key(text, "Tags", "Genres").unwrap(),
            text.replace("Tags:", "Genres:")
        );
    }

    #[test]
    fn quoted_keys_are_found_and_keep_their_quotes() {
        let text = case("quoted keys");
        assert_eq!(
            set_one(text, "Due date", json!("2026-12-01")),
            "---\n\"Due date\": 2026-12-01\n'Owner''s pick': Ada\n\"A: b\": 1\n---\n"
        );
        assert_eq!(
            set_one(text, "Owner's pick", json!("Bo")),
            "---\n\"Due date\": 2026-11-27\n'Owner''s pick': Bo\n\"A: b\": 1\n---\n"
        );
        assert_eq!(
            rename_key(text, "Owner's pick", "Lead's pick").unwrap(),
            "---\n\"Due date\": 2026-11-27\n'Lead''s pick': Ada\n\"A: b\": 1\n---\n"
        );
        assert_eq!(
            rename_key(text, "A: b", "C").unwrap(),
            "---\n\"Due date\": 2026-11-27\n'Owner''s pick': Ada\n\"C\": 1\n---\n"
        );
        // A new key that needs quotes gets them
        assert_eq!(
            set_one("---\n---\n", "Time: start", json!("9")),
            "---\n\"Time: start\": \"9\"\n---\n"
        );
        assert_eq!(
            rename_key("---\nOld: 1\n---\n", "Old", "#tag").unwrap(),
            "---\n\"#tag\": 1\n---\n"
        );
    }

    #[test]
    fn block_lists_keep_the_lines_of_items_that_stay() {
        let text = case("block lists");
        assert_eq!(
            set_one(text, "Tags", json!(["Friend", "Mentor"])),
            text.replace("  - Neighbor\n", "  - Mentor\n")
        );
        assert_eq!(
            set_one(text, "Tags", json!(["Friend", "Neighbor", "Mentor"])),
            text.replace("  - Neighbor\n", "  - Neighbor\n  - Mentor\n")
        );
        // Items at the key's own indent stay there, and new links are quoted like the others
        assert_eq!(
            set_one(
                text,
                "Pillars",
                json!(["[[Health]]", "[[Career]]", "[[Wealth]]"])
            ),
            text.replace("- \"[[Career]]\"\n", "- \"[[Career]]\"\n- \"[[Wealth]]\"\n")
        );
        // One link is written as a value, and links are one per line
        assert_eq!(
            set_one(text, "Pillars", json!("[[Health]]")),
            text.replace(
                "Pillars:\n- \"[[Health]]\"\n- \"[[Career]]\"\n",
                "Pillars: \"[[Health]]\"\n"
            )
        );
        assert_eq!(
            set_one(
                "---\nPillar: \"[[Health]]\"\n---\n",
                "Pillar",
                json!(["[[Health]]", "[[Career]]"])
            ),
            "---\nPillar:\n  - \"[[Health]]\"\n  - \"[[Career]]\"\n---\n"
        );
        // Other lists are written as flow lists, and an empty one stays as `[]`
        assert_eq!(
            set_one("---\nA: x\n---\n", "A", json!(["x", "z"])),
            "---\nA: [x, z]\n---\n"
        );
        assert_eq!(
            set_one(text, "Tags", json!([])),
            text.replace(
                "Tags:\n  - Friend # met at work\n  - Neighbor\n",
                "Tags: []\n"
            )
        );
    }

    #[test]
    fn flow_lists_stay_flow_lists() {
        let text = case("flow lists");
        assert_eq!(
            set_one(text, "Tags", json!(["Writing", "Home", "Money", "Fitness"])),
            "---\nTags: [Writing, Home, Money, Fitness] # top three\nScore: 7\n---\n"
        );
        assert_eq!(
            set_one(text, "Score", json!(8)),
            "---\nTags: [Writing, 'Home', \"Money\"] # top three\nScore: 8\n---\n"
        );
    }

    #[test]
    fn unicode_keys_and_values() {
        let text = case("unicode");
        assert_eq!(
            set_one(text, "Título", json!("Crème brûlée")),
            "---\nicon: 🧭\nTítulo: Crème brûlée\nTags: [日本, Ü]\n---\n# Überblick\n"
        );
        assert_eq!(set_one(text, "icon", json!("🌱")), text.replace("🧭", "🌱"));
        assert_eq!(
            rename_option(text, "Tags", "Ü", Some("Ö")).unwrap(),
            text.replace("[日本, Ü]", "[日本, Ö]")
        );
    }

    #[test]
    fn unknown_keys_and_nested_values_stay() {
        let text = case("unknown keys");
        assert_eq!(
            set_one(text, "Status", json!("Done")),
            text.replace("Status: Reading", "Status: Done")
        );
        // A nested value is written again as a whole
        assert_eq!(
            set_one(text, "meta", json!("none")),
            text.replace("meta:\n  source: notion\n  id: 3\n", "meta: none\n")
        );
        assert_eq!(
            set_one(text, "Added", json!(1)),
            text.replace("---\nBody", "Added: 1\n---\nBody")
        );
    }

    #[test]
    fn empty_and_missing_frontmatter_is_made() {
        assert_eq!(
            set_one(case("empty"), "Status", json!("Done")),
            "---\nStatus: Done\n---\nBody\n"
        );
        assert_eq!(
            set_one(case("missing"), "Status", json!("Done")),
            "---\nStatus: Done\n---\nJust text\n"
        );
        assert_eq!(set_one("", "A", json!(1)), "---\nA: 1\n---\n");
        // A divider at the top of a page without frontmatter stays its text
        let divider = "---\nNot frontmatter\n";
        let added = set_one(divider, "A", json!(1));
        assert_eq!(added, "---\nA: 1\n---\n---\nNot frontmatter\n");
        assert_eq!(parse(&added).1, divider);
    }

    #[test]
    fn renaming_a_key_keeps_its_value_s_lines() {
        let text = case("block lists");
        assert_eq!(
            rename_key(text, "Tags", "Labels").unwrap(),
            text.replace("Tags:", "Labels:")
        );
        // A value left under the new name gives way to the renamed one
        assert_eq!(
            rename_key("---\nOld: 1\nNew: 2\n---\n", "Old", "New").unwrap(),
            "---\nNew: 1\n---\n"
        );
    }

    #[test]
    fn renaming_an_option_changes_only_its_item() {
        let text = case("block lists");
        assert_eq!(
            rename_option(text, "Tags", "Neighbor", Some("Local")).unwrap(),
            text.replace("  - Neighbor\n", "  - Local\n")
        );
        // The item's comment stays with it
        assert_eq!(
            rename_option(text, "Tags", "Friend", Some("Pal")).unwrap(),
            text.replace("  - Friend # met at work\n", "  - Pal # met at work\n")
        );
        assert_eq!(
            rename_option(text, "Tags", "Neighbor", None).unwrap(),
            text.replace("  - Neighbor\n", "")
        );
        // A value, removed with the property when it was the last
        let select = case("comments");
        assert_eq!(
            rename_option(select, "Status", "Reading", Some("Started")).unwrap(),
            select.replace("Status: Reading", "Status: Started")
        );
        assert_eq!(
            rename_option("---\nTags: [A]\nB: 1\n---\n", "Tags", "A", None).unwrap(),
            "---\nB: 1\n---\n"
        );
        assert_eq!(
            rename_option(select, "Status", "Done", Some("Finished")).unwrap(),
            select
        );
    }

    #[test]
    fn frontmatter_that_cant_be_read_or_changed_is_refused() {
        let broken = "---\nStatus: Reading\nAuthor: [Herbert\n---\nNotes\n";
        assert_eq!(read(broken), Err(Refusal::Unreadable));
        assert_eq!(
            super::set(
                broken,
                &Map::from_iter([("Status".into(), json!("Done"))]),
                &[]
            ),
            Err(Refusal::Unreadable)
        );
        assert_eq!(read("---\n- a\n- b\n---\n"), Err(Refusal::Unreadable));
        assert_eq!(read("---\n# only a comment\n---\n"), Ok(Map::new()));
        // YAML these lines don't take apart is refused rather than written wrong
        let flow = "---\n{Status: Reading}\n---\n";
        assert_eq!(read(flow).unwrap()["Status"], json!("Reading"));
        let set = Map::from_iter([("Status".into(), json!("Done"))]);
        assert_eq!(super::set(flow, &set, &[]), Err(Refusal::Unsafe));
        assert_eq!(rename_key(flow, "Status", "State"), Err(Refusal::Unsafe));
    }

    #[test]
    fn splits_at_the_first_closing_line() {
        let text = "---\nA: 1\n----\n---\nBody\n---\nMore\n";
        let split = split(text).unwrap();
        assert_eq!(split.yaml, "A: 1\n----\n");
        assert_eq!(split.body, "Body\n---\nMore\n");
        assert!(super::split("---\nA: 1\n").is_none());
        assert_eq!(super::split("---\nA: 1\n---").unwrap().body, "");
        // Empty frontmatter is frontmatter, as the body reads it
        let empty = super::split("---\n---\n# Heading\n").unwrap();
        assert_eq!((empty.yaml, empty.body), ("", "# Heading\n"));
    }

    #[test]
    fn parse_keeps_dates_as_text_and_types_numbers() {
        let (props, body) = parse("---\nFinished: 2026-10-12\nRating: 4.5\nOn: yes\n---\nText\n");
        assert_eq!(
            Value::Object(props),
            json!({"Finished": "2026-10-12", "Rating": 4.5, "On": "yes"})
        );
        assert_eq!(body, "Text\n");
        assert!(parse("---\n---\nNot frontmatter\n").0.is_empty());
    }

    #[test]
    fn a_byte_order_mark_stays_first_before_one_frontmatter() {
        // As a Windows editor saves it
        let page = "\u{feff}---\nTerm: Short\n---\nNotes\n";
        let long = set_one(page, "Term", json!("Long"));
        assert_eq!(long, "\u{feff}---\nTerm: Long\n---\nNotes\n");
        // Without the last property the frontmatter goes, and a new one comes after the mark
        let bare = removed(&long, "Term");
        assert_eq!(bare, "\u{feff}Notes\n");
        assert_eq!(set_one(&bare, "Term", json!("Short")), page);
    }
}
