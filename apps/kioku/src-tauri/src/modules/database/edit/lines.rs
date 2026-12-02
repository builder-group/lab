//! The writer of every edit of a `database.yaml`: `rewrite(text, next)` gives the file the content `next`, changing
//! only the lines of what differs, as a rename changes only the names it renames (`database::scalars`).
//!
//! - A mapping written in block style keeps every entry that stays as written, byte for byte, with its comments. An
//!   entry that goes takes its lines with it, a new one is written where it belongs among the others, and one that
//!   changes is changed further inside where it is a block mapping or list itself, else written again.
//! - A list written in block style keeps the items that stay at its start and end, and an item that only moved keeps
//!   its text. The items between are changed as a mapping is, or written again.
//! - Anything else that changes, such as a value or a flow list like `[A, B]`, is written again with its key, in the
//!   style people write by hand: lists of names as `[A, B]`, options as `- { name: A, color: red }`, and the rest
//!   one item per line.
//!
//! The result must read as `next`, or the edit is refused rather than written wrong.

use super::super::scalars::{self, Scalar, Seg};
use kioku_format::yaml;
use yaml_rust2::{Yaml, YamlLoader};

/// `text` with the content `next`, changing only the lines of what differs. Fails when `text` doesn't read as
/// YAML, or the change can't be made in its lines.
pub fn rewrite(text: &str, next: &Yaml) -> Result<String, String> {
    let refused =
        || "database.yaml can't be changed line by line here. Change it by hand.".to_string();
    let has_end = text.is_empty() || text.ends_with('\n');
    let base = if has_end {
        text.to_string()
    } else {
        format!("{text}\n")
    };
    let old = read(&base)?;
    if old == *next {
        return Ok(text.to_string());
    }
    let out = match (&old, next) {
        // A file without content, such as one holding only comments, gets the content after them
        (Yaml::Null, Yaml::Hash(entries)) => {
            let mut out = base.clone();
            for (key, value) in entries {
                out.push_str(&entry_text(&key_name(key).ok_or_else(refused)?, value, 0));
            }
            out
        }
        (Yaml::Hash(old), Yaml::Hash(new)) => {
            let file = File::read(&base)?;
            let mut edits = Vec::new();
            file.diff_map(&[], old, new, &mut edits)
                .map_err(|()| refused())?;
            apply(&base, edits)
        }
        _ => return Err(refused()),
    };
    let out = if has_end {
        out
    } else {
        out.strip_suffix('\n').unwrap_or(&out).to_string()
    };
    return if yaml::to_json(&out).is_ok_and(|read| read == json_of(next)) {
        Ok(out)
    } else {
        Err(refused())
    };
}

/// The first document of `text`, `Null` for none
pub fn read(text: &str) -> Result<Yaml, String> {
    let docs = YamlLoader::load_from_str(text).map_err(|e| e.to_string())?;
    return Ok(docs.into_iter().next().unwrap_or(Yaml::Null));
}

/// A YAML value as JSON, as `kioku_format::yaml::to_json` reads it, to compare what was written with what was meant
fn json_of(value: &Yaml) -> serde_json::Value {
    use serde_json::Value;
    return match value {
        Yaml::String(s) => Value::String(s.clone()),
        Yaml::Integer(i) => Value::from(*i),
        Yaml::Real(s) => s
            .parse::<f64>()
            .ok()
            .and_then(serde_json::Number::from_f64)
            .map_or_else(|| Value::String(s.clone()), Value::Number),
        Yaml::Boolean(b) => Value::Bool(*b),
        Yaml::Array(items) => Value::Array(items.iter().map(json_of).collect()),
        Yaml::Hash(map) => Value::Object(
            map.iter()
                .filter_map(|(k, v)| Some((key_name(k)?, json_of(v))))
                .collect(),
        ),
        Yaml::Null | Yaml::Alias(_) | Yaml::BadValue => Value::Null,
    };
}

/// A mapping's key as the name scalars are found by
pub fn key_name(key: &Yaml) -> Option<String> {
    return match key {
        Yaml::String(s) | Yaml::Real(s) => Some(s.clone()),
        Yaml::Integer(i) => Some(i.to_string()),
        Yaml::Boolean(b) => Some(b.to_string()),
        _ => None,
    };
}

/// A change of the text: what `range` holds becomes `text`
struct Edit {
    range: std::ops::Range<usize>,
    text: String,
}

fn apply(text: &str, mut edits: Vec<Edit>) -> String {
    // From the end, so each range still means what it meant; insertions at one place keep the order they were made in
    let mut order: Vec<usize> = (0..edits.len()).collect();
    order.sort_by(|a, b| {
        let (a_at, b_at) = (edits[*a].range.start, edits[*b].range.start);
        return b_at.cmp(&a_at).then(b.cmp(a));
    });
    let mut out = text.to_string();
    for i in order {
        let edit = std::mem::take(&mut edits[i].text);
        out.replace_range(edits[i].range.clone(), &edit);
    }
    return out;
}

/// The file as written: its text and where each of its scalars is
struct File<'a> {
    text: &'a str,
    scalars: Vec<Scalar>,
}

/// Where a mapping's entry is written: its key's first byte, the start of the key's line, and the end of its last
/// line, with the key's column. `is_compact` for the first key of a list item, `- name: A`, whose line starts with the
/// item's dash.
struct EntrySpan {
    key: usize,
    line: usize,
    end: usize,
    col: usize,
    is_compact: bool,
    /// Whether its value is written as a flow list, `[A, B]`
    is_flow_list: bool,
}

/// Where a list item is written: from the start of its dash's line to the end of its last line
struct ItemSpan {
    line: usize,
    end: usize,
    dash: usize,
}

impl File<'_> {
    fn read(text: &str) -> Result<File<'_>, String> {
        return Ok(File {
            text,
            scalars: scalars::scalars(text)?,
        });
    }

    /// The entries of the mapping at `path` changed from `old` to `new`
    fn diff_map(
        &self,
        path: &[Seg],
        old: &yaml_rust2::yaml::Hash,
        new: &yaml_rust2::yaml::Hash,
        edits: &mut Vec<Edit>,
    ) -> Result<(), ()> {
        let mut spans = Vec::with_capacity(old.len());
        for (key, value) in old {
            let name = key_name(key).ok_or(())?;
            let span = self.entry(path, &name).ok_or(())?;
            match new.get(key) {
                None if span.is_compact => return Err(()),
                None => edits.push(Edit {
                    range: self.with_blank_before(span.line, span.end),
                    text: String::new(),
                }),
                Some(next) if next != value => {
                    let mut inner = Vec::new();
                    let mut at = path.to_vec();
                    at.push(Seg::Key(name.clone()));
                    if self.diff(&at, value, next, &mut inner).is_ok() {
                        edits.extend(inner);
                    } else {
                        edits.push(Edit {
                            range: span.key..span.end,
                            text: entry_text_in(&name, next, span.col, span.is_flow_list),
                        });
                    }
                }
                Some(_) => {}
            }
            spans.push((key, span));
        }
        let col = spans.first().map(|(_, span)| span.col).ok_or(())?;
        let last_end = spans.iter().map(|(_, span)| span.end).max().ok_or(())?;
        let keys: Vec<&Yaml> = new.keys().collect();
        for (i, key) in keys.iter().enumerate() {
            if old.contains_key(key) {
                continue;
            }
            let name = key_name(key).ok_or(())?;
            let value = &new[*key];
            // Before the next key that stays, else after the last entry
            let before = keys[i + 1..].iter().find_map(|later| {
                return spans
                    .iter()
                    .find(|(k, span)| k == later && !span.is_compact)
                    .map(|(_, span)| span.line);
            });
            let mut text = " ".repeat(col) + &entry_text(&name, value, col);
            // A new section of the file gets a blank line before it, like the sections people write by hand
            let is_section = matches!(value, Yaml::Hash(h) if !h.is_empty())
                || matches!(value, Yaml::Array(a) if !a.is_empty());
            if path.is_empty() && before.is_none() && is_section {
                text.insert(0, '\n');
            }
            let at = before.unwrap_or(last_end);
            edits.push(Edit {
                range: at..at,
                text,
            });
        }
        return Ok(());
    }

    /// The value at `path` changed from `old` to `new` inside it, `Err` where it is written again as a whole
    fn diff(&self, path: &[Seg], old: &Yaml, new: &Yaml, edits: &mut Vec<Edit>) -> Result<(), ()> {
        return match (old, new) {
            (Yaml::Hash(old), Yaml::Hash(new)) if self.is_block_map(path) => {
                self.diff_map(path, old, new, edits)
            }
            (Yaml::Array(old), Yaml::Array(new)) if self.item(path, 0).is_some() => {
                self.diff_seq(path, old, new, edits)
            }
            _ => Err(()),
        };
    }

    fn diff_seq(
        &self,
        path: &[Seg],
        old: &[Yaml],
        new: &[Yaml],
        edits: &mut Vec<Edit>,
    ) -> Result<(), ()> {
        let spans: Vec<ItemSpan> = (0..old.len())
            .map(|i| self.item(path, i))
            .collect::<Option<_>>()
            .ok_or(())?;
        let dash = spans[0].dash;
        let is_flow_items = spans
            .iter()
            .any(|span| self.text[span.line + span.dash..].starts_with("- {"));
        let fresh = |value: &Yaml| " ".repeat(dash) + &item_text_of(value, dash, is_flow_items);
        let list_end = spans[spans.len() - 1].end;

        // Items that only moved keep their text
        if old.len() == new.len() && is_permutation(old, new) {
            let mut unused: Vec<usize> = (0..old.len()).collect();
            let text = new
                .iter()
                .map(|value| {
                    let at = unused.iter().position(|i| old[*i] == *value).unwrap_or(0);
                    let span = &spans[unused.remove(at)];
                    return self.text[span.line..span.end].to_string();
                })
                .collect();
            edits.push(Edit {
                range: spans[0].line..list_end,
                text,
            });
            return Ok(());
        }
        let matched = matched_items(old, new);
        for (i, span) in spans.iter().enumerate() {
            if !matched.contains(&Some(i)) {
                edits.push(Edit {
                    range: span.line..span.end,
                    text: String::new(),
                });
            }
        }
        for (j, value) in new.iter().enumerate() {
            let Some(i) = matched[j] else {
                // Before the next item that stays, else after the last
                let at = matched[j + 1..]
                    .iter()
                    .flatten()
                    .next()
                    .map_or(list_end, |i| spans[*i].line);
                edits.push(Edit {
                    range: at..at,
                    text: fresh(value),
                });
                continue;
            };
            if old[i] == *value {
                continue;
            }
            let mut inner = Vec::new();
            let mut at = path.to_vec();
            at.push(Seg::Index(i));
            if self.diff(&at, &old[i], value, &mut inner).is_ok() {
                edits.extend(inner);
            } else {
                edits.push(Edit {
                    range: spans[i].line..spans[i].end,
                    text: fresh(value),
                });
            }
        }
        return Ok(());
    }

    /// The lines from `start` to `end`, with the blank lines before them where they are last or a blank line follows,
    /// so a section that goes takes the blank line that set it apart
    fn with_blank_before(&self, start: usize, end: usize) -> std::ops::Range<usize> {
        let rest = &self.text[end..];
        let is_apart = rest.trim().is_empty() || rest.starts_with('\n');
        let mut from = start;
        while is_apart && from > 0 && self.text[..from].ends_with("\n\n") {
            from -= 1;
        }
        return from..end;
    }

    fn is_block_map(&self, path: &[Seg]) -> bool {
        return self.scalars.iter().any(|s| is_key_of(s, path));
    }

    /// Where the entry `key` of the block mapping at `path` is written
    fn entry(&self, path: &[Seg], key: &str) -> Option<EntrySpan> {
        let scalar = self
            .scalars
            .iter()
            .find(|s| is_key_of(s, path) && s.value == key)?;
        let line = line_start(self.text, scalar.start);
        let lead = &self.text[line..scalar.start];
        let is_compact = !lead.chars().all(|c| c == ' ');
        if is_compact && !is_dash_lead(lead) {
            return None;
        }
        let col = scalar.start - line;
        let (key_span, _) = scalars::replacement(self.text, scalar, &scalar.value).ok()?;
        let line_end = line_end(self.text, key_span.end);
        let colon = key_span.end + self.text[key_span.end..line_end].find(':')?;
        let rest = without_comment(&self.text[colon + 1..line_end]);
        // A list written under its key at the key's own indent, `key:` then `- item`, belongs to the entry
        let end = block_end(self.text, line_end, col, rest.trim().is_empty());
        return Some(EntrySpan {
            key: scalar.start,
            line: if is_compact { scalar.start } else { line },
            end,
            col,
            is_compact,
            is_flow_list: rest.trim_start().starts_with('['),
        });
    }

    /// Where item `index` of the block list at `path` is written, `None` when the list isn't a block list or the item
    /// starts on a line of its own after its dash
    fn item(&self, path: &[Seg], index: usize) -> Option<ItemSpan> {
        let first = self
            .scalars
            .iter()
            .filter(|s| {
                return s.path.len() > path.len()
                    && s.path.starts_with(path)
                    && s.path[path.len()] == Seg::Index(index);
            })
            .map(|s| s.start)
            .min()?;
        let line = line_start(self.text, first);
        let lead = &self.text[line..first];
        if !is_dash_lead(lead) {
            return None;
        }
        let dash = lead.find('-')?;
        let end = block_end(self.text, line_end(self.text, first), dash, false);
        return Some(ItemSpan { line, end, dash });
    }
}

/// Whether `new` holds the items of `old` in another order
fn is_permutation(old: &[Yaml], new: &[Yaml]) -> bool {
    let mut unused: Vec<&Yaml> = old.iter().collect();
    return old != new
        && new.iter().all(|value| {
            let Some(at) = unused.iter().position(|item| *item == value) else {
                return false;
            };
            unused.remove(at);
            return true;
        });
}

/// For each item of `new`, the item of `old` it is, in order: the same item, else one with its `name:`, such as a
/// property whose settings changed
fn matched_items(old: &[Yaml], new: &[Yaml]) -> Vec<Option<usize>> {
    let name = |item: &Yaml| match item {
        Yaml::Hash(map) => map.get(&Yaml::String("name".to_string())).cloned(),
        _ => None,
    };
    let mut next = 0;
    return new
        .iter()
        .map(|value| {
            let rest = next..old.len();
            let found = rest.clone().find(|i| old[*i] == *value).or_else(|| {
                let wanted = name(value)?;
                return rest
                    .clone()
                    .find(|i| name(&old[*i]).as_ref() == Some(&wanted));
            })?;
            next = found + 1;
            return Some(found);
        })
        .collect();
}

/// Whether a scalar is a key, written in block style, of the mapping at `path`
fn is_key_of(scalar: &Scalar, path: &[Seg]) -> bool {
    return scalar.is_key
        && !scalar.is_in_flow
        && scalar.path.len() == path.len() + 1
        && scalar.path.starts_with(path);
}

/// Whether what comes before a list item's first scalar on its line is its dash: `  - `, or `- { ` for an item in
/// flow style
fn is_dash_lead(lead: &str) -> bool {
    let Some(rest) = lead.trim_start_matches(' ').strip_prefix('-') else {
        return false;
    };
    return rest.starts_with(' ')
        && rest
            .trim_start_matches(' ')
            .trim_start_matches(['{', '[', ' '])
            .is_empty();
}

fn line_start(text: &str, at: usize) -> usize {
    return text[..at].rfind('\n').map_or(0, |i| i + 1);
}

/// The end of the line `at` is on, after its line break
fn line_end(text: &str, at: usize) -> usize {
    return text[at..].find('\n').map_or(text.len(), |i| at + i + 1);
}

fn without_comment(rest: &str) -> &str {
    return match rest.find(" #") {
        Some(at) => &rest[..at],
        None if rest.trim_start().starts_with('#') => "",
        None => rest,
    };
}

/// The end of a block whose first line ends at `from`: the lines after it indented more than `col`, and with
/// `is_list_at_col` also list items at `col`, through the last of them with text, so comments and blank lines after
/// it stay outside
fn block_end(text: &str, from: usize, col: usize, is_list_at_col: bool) -> usize {
    let mut end = from;
    let mut at = from;
    while at < text.len() {
        let next = line_end(text, at);
        let line = text[at..next].trim_end_matches(['\n', '\r']);
        let content = line.trim_start_matches(' ');
        let indent = line.len() - content.len();
        if !content.is_empty() && !content.starts_with('#') {
            let is_item =
                is_list_at_col && indent == col && (content == "-" || content.starts_with("- "));
            if indent <= col && !is_item {
                break;
            }
            end = next;
        }
        at = next;
    }
    return end;
}

// MARK: - Writing values

/// The keys whose lists of names are written `[A, B]` where they are new, as the spec writes them, a view's columns
/// among them; other lists are written one item per line, so a later change of one item is one line
const FLOW_KEYS: &[&str] = &["options", "on", "columns"];

/// An entry as people write it by hand, its first line without indent and the lines under it indented from `col`
pub fn entry_text(key: &str, value: &Yaml, col: usize) -> String {
    return entry_text_in(key, value, col, FLOW_KEYS.contains(&key));
}

/// `entry_text`, a list of names written `[A, B]` with `is_flow`, as it was written before
fn entry_text_in(key: &str, value: &Yaml, col: usize, is_flow: bool) -> String {
    let key_text = key_text(key, false);
    let inner = " ".repeat(col + 2);
    return match value {
        Yaml::Hash(entries) if !entries.is_empty() => {
            let mut out = format!("{key_text}:\n");
            for (k, v) in entries {
                out.push_str(&inner);
                out.push_str(&entry_text(&key_name(k).unwrap_or_default(), v, col + 2));
            }
            out
        }
        Yaml::Array(items) if !items.is_empty() && !(is_flow && is_inline_list(items)) => {
            let mut out = format!("{key_text}:\n");
            for item in items {
                out.push_str(&inner);
                out.push_str(&item_text_of(item, col + 2, key == "options"));
            }
            out
        }
        _ => format!("{key_text}: {}\n", inline(value, false)),
    };
}

/// A list item as people write it, from its dash: a mapping with its first key on the dash's line, or in flow style
/// with `is_flow`, as options are written
fn item_text_of(value: &Yaml, dash: usize, is_flow: bool) -> String {
    let Yaml::Hash(entries) = value else {
        return format!("- {}\n", inline(value, false));
    };
    let is_flat = entries
        .values()
        .all(|v| !matches!(v, Yaml::Hash(_) | Yaml::Array(_)));
    if entries.is_empty() || (is_flow && is_flat) {
        return format!("- {}\n", inline(value, false));
    }
    let mut out = "- ".to_string();
    for (i, (k, v)) in entries.iter().enumerate() {
        if i > 0 {
            out.push_str(&" ".repeat(dash + 2));
        }
        out.push_str(&entry_text(&key_name(k).unwrap_or_default(), v, dash + 2));
    }
    return out;
}

/// A key: Kioku's own, such as `on:` of a repeat, plain as they are written, others as a string is
fn key_text(key: &str, in_flow: bool) -> String {
    let is_word = !key.is_empty() && key.chars().all(|c| c.is_ascii_lowercase() || c == '_');
    if is_word && !matches!(key, "null" | "true" | "false") {
        return key.to_string();
    }
    return yaml::string_scalar(key, in_flow);
}

/// Whether a list is of plain values short enough for one line, `[A, B]`
fn is_inline_list(items: &[Yaml]) -> bool {
    let is_flat = items
        .iter()
        .all(|v| !matches!(v, Yaml::Hash(_) | Yaml::Array(_)));
    return is_flat && inline(&Yaml::Array(items.to_vec()), false).len() <= 80;
}

/// A value on one line: a scalar, `[A, B]` or `{ name: A, color: red }`
fn inline(value: &Yaml, in_flow: bool) -> String {
    return match value {
        Yaml::String(s) => yaml::string_scalar(s, in_flow),
        Yaml::Real(s) => s.clone(),
        Yaml::Integer(i) => i.to_string(),
        Yaml::Boolean(b) => b.to_string(),
        Yaml::Array(items) => {
            let items: Vec<String> = items.iter().map(|item| inline(item, true)).collect();
            format!("[{}]", items.join(", "))
        }
        Yaml::Hash(entries) if entries.is_empty() => "{}".to_string(),
        Yaml::Hash(entries) => {
            let entries: Vec<String> = entries
                .iter()
                .map(|(k, v)| {
                    let key = key_text(&key_name(k).unwrap_or_default(), true);
                    return format!("{key}: {}", inline(v, true));
                })
                .collect();
            format!("{{ {} }}", entries.join(", "))
        }
        Yaml::Null | Yaml::Alias(_) | Yaml::BadValue => "null".to_string(),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `text` read, changed by `change`, and written back
    fn edited(text: &str, change: impl FnOnce(&mut yaml_rust2::yaml::Hash)) -> String {
        let Yaml::Hash(mut doc) = read(text).unwrap() else {
            panic!("not a mapping");
        };
        change(&mut doc);
        return rewrite(text, &Yaml::Hash(doc)).unwrap();
    }

    fn s(text: &str) -> Yaml {
        return Yaml::String(text.to_string());
    }

    const FILE: &str = "\
# Books I read
title: Reading list
properties:
  - name: Status # what it is at
    type: select
    options: [To read, Reading, Done]
  - name: Author
    type: text

views:
  - name: All books
  - name: Finished
    filter:
      - property: Status
        is: Done
";

    #[test]
    fn a_new_entry_is_written_where_it_belongs_and_the_rest_stays_byte_for_byte() {
        let out = edited(FILE, |doc| {
            let Yaml::Array(properties) = &mut doc[&s("properties")] else {
                panic!()
            };
            let Yaml::Hash(author) = &mut properties[1] else {
                panic!()
            };
            author.insert(s("format"), s("full"));
        });
        assert_eq!(
            out,
            FILE.replace("    type: text\n", "    type: text\n    format: full\n")
        );
    }

    #[test]
    fn a_new_list_item_is_written_like_the_items_beside_it() {
        let out = edited(FILE, |doc| {
            let Yaml::Array(views) = &mut doc[&s("views")] else {
                panic!()
            };
            let mut view = yaml_rust2::yaml::Hash::new();
            view.insert(s("name"), s("Board"));
            view.insert(s("type"), s("board"));
            views.push(Yaml::Hash(view));
        });
        assert_eq!(out, format!("{FILE}  - name: Board\n    type: board\n"));
    }

    #[test]
    fn a_removed_entry_takes_its_lines_and_a_changed_flow_list_is_written_again() {
        let out = edited(FILE, |doc| {
            let Yaml::Array(properties) = &mut doc[&s("properties")] else {
                panic!()
            };
            properties.remove(1);
            let Yaml::Hash(status) = &mut properties[0] else {
                panic!()
            };
            let options = vec![s("To read"), s("Reading"), s("Done"), s("Gave up")];
            status.insert(s("options"), Yaml::Array(options));
        });
        let expected = FILE
            .replace("  - name: Author\n    type: text\n", "")
            .replace(
                "[To read, Reading, Done]",
                "[To read, Reading, Done, Gave up]",
            );
        assert_eq!(out, expected);
    }

    #[test]
    fn options_with_settings_are_written_in_flow_style() {
        let out = edited(FILE, |doc| {
            let Yaml::Array(properties) = &mut doc[&s("properties")] else {
                panic!()
            };
            let Yaml::Hash(status) = &mut properties[0] else {
                panic!()
            };
            let mut reading = yaml_rust2::yaml::Hash::new();
            reading.insert(s("name"), s("Reading"));
            reading.insert(s("color"), s("blue"));
            let options = vec![s("To read"), Yaml::Hash(reading), s("Done")];
            status.insert(s("options"), Yaml::Array(options));
        });
        assert!(out.contains(
            "    options:\n      - To read\n      - { name: Reading, color: blue }\n      - Done\n"
        ));
    }

    #[test]
    fn items_that_move_keep_their_text() {
        let out = edited(FILE, |doc| {
            let Yaml::Array(views) = &mut doc[&s("views")] else {
                panic!()
            };
            views.swap(0, 1);
        });
        assert_eq!(
            out,
            FILE.replace(
                "  - name: All books\n  - name: Finished\n    filter:\n      - property: Status\n        is: Done\n",
                "  - name: Finished\n    filter:\n      - property: Status\n        is: Done\n  - name: All books\n"
            )
        );
    }

    #[test]
    fn a_change_inside_a_list_changes_only_its_lines() {
        let out = edited(FILE, |doc| {
            let Yaml::Array(views) = &mut doc[&s("views")] else {
                panic!()
            };
            let Yaml::Hash(finished) = &mut views[1] else {
                panic!()
            };
            let Yaml::Array(filter) = &mut finished[&s("filter")] else {
                panic!()
            };
            let mut rating = yaml_rust2::yaml::Hash::new();
            rating.insert(s("property"), s("Rating"));
            rating.insert(s("at_least"), Yaml::Integer(4));
            filter.push(Yaml::Hash(rating));
            finished.insert(s("calculate"), {
                let mut calculate = yaml_rust2::yaml::Hash::new();
                calculate.insert(s("Rating"), s("sum"));
                Yaml::Hash(calculate)
            });
        });
        assert_eq!(
            out,
            format!(
                "{FILE}      - property: Rating\n        at_least: 4\n    calculate:\n      Rating: sum\n"
            )
        );
    }

    #[test]
    fn a_new_section_goes_at_the_end_after_a_blank_line_and_a_file_without_an_end_line_keeps_none()
    {
        let text = "title: Notes\nproperties:\n  - name: Due\n    type: date";
        let out = edited(text, |doc| {
            let mut repeat = yaml_rust2::yaml::Hash::new();
            repeat.insert(s("default"), s("Daily"));
            doc.insert(s("templates"), Yaml::Hash(repeat));
        });
        assert_eq!(out, format!("{text}\n\ntemplates:\n  default: Daily"));
    }

    #[test]
    fn a_list_written_at_its_keys_indent_is_one_entry() {
        let text = "properties:\n- name: Due\n  type: date\nviews:\n- name: All\n";
        let out = edited(text, |doc| {
            doc.remove(&s("properties"));
        });
        assert_eq!(out, "views:\n- name: All\n");
    }
}
