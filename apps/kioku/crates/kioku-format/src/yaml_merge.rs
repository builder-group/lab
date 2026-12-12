//! Three-way merge of YAML as Kioku writes it, entry by entry, for a page's frontmatter and a `database.yaml` that
//! two devices changed in nearby lines. Git merges line by line, so two pages added to the same `order:`, or two
//! views added at the end of `views:`, conflict there although they don't touch each other.
//!
//! A mapping is cut into its keys' entries, each the key's line and the lines indented under it. An entry only one
//! side changed takes that side's text, byte for byte. An entry both changed merges further when both are:
//!
//! - lists of plain values, flow (`[A, B]`) or one per line, by value
//! - lists of mappings with a `name:`, such as properties and views, by name, each item merged as a mapping
//! - mappings, key by key
//!
//! A list both reordered keeps both sides' moves, see `merge_sequence`. Anything else both changed, such as one value
//! set to two different things, is a conflict for the person, and so is a list whose items can't be told apart. The text Kioku can't take apart,
//! such as a document that isn't a block mapping, is a conflict too.

use std::collections::HashSet;
use std::fmt;

/// Both sides changed the same thing in different ways, or a text isn't YAML this merge takes apart: the person
/// decides
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Conflict;

impl fmt::Display for Conflict {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("both sides changed the same entry in different ways")
    }
}

impl std::error::Error for Conflict {}

/// `ours` and `theirs` merged from `base`, each a YAML block mapping's text
///
/// ```
/// use kioku_format::yaml_merge::merge_mapping;
///
/// let base = "order: [Lisbon, Porto]\n";
/// let ours = "order: [Lisbon, Porto, Faro]\n";
/// let theirs = "order: [Madeira, Lisbon, Porto]\n";
/// assert_eq!(merge_mapping(base, ours, theirs).unwrap(), "order: [Madeira, Lisbon, Porto, Faro]\n");
/// assert!(merge_mapping("a: 1\n", "a: 2\n", "a: 3\n").is_err());
/// ```
///
/// # Errors
///
/// [`Conflict`] when both change the same thing in different ways, or a text isn't a block mapping.
pub fn merge_mapping(base: &str, ours: &str, theirs: &str) -> Result<String, Conflict> {
    mapping(base, ours, theirs).ok_or(Conflict)
}

fn mapping(base: &str, ours: &str, theirs: &str) -> Option<String> {
    let base = Mapping::read(base)?;
    let ours_map = Mapping::read(ours)?;
    let theirs_map = Mapping::read(theirs)?;
    let lead = merge_text(Some(base.lead), Some(ours_map.lead), Some(theirs_map.lead))?;
    let keys = |m: &Mapping| m.entries.iter().map(|e| e.0.clone()).collect::<Vec<_>>();
    let order = merge_sequence(&keys(&base), &keys(&ours_map), &keys(&theirs_map))?;
    let is_removed_and_changed = base.entries.iter().any(|(key, text)| {
        let changed = |side: &Mapping| side.get(key).is_some_and(|t| t != *text);
        !order.contains(key) && (changed(&ours_map) || changed(&theirs_map))
    });
    if is_removed_and_changed {
        return None;
    }
    let mut out = lead.unwrap_or_default().to_string();
    for key in &order {
        let merged = merge_entry(base.get(key), ours_map.get(key), theirs_map.get(key))?;
        if let Some(text) = merged {
            out.push_str(&text);
            ensure_line_end(&mut out);
        }
    }
    // An entry kept from one side may have been last there, without a line ending, and then lead to another
    if !ours.ends_with('\n') && !theirs.ends_with('\n') && out.ends_with('\n') {
        out.pop();
    }
    Some(out)
}

/// A block mapping's text: what comes before its first key, such as comments, and each key's entry
struct Mapping<'a> {
    lead: &'a str,
    entries: Vec<(String, &'a str)>,
}

impl<'a> Mapping<'a> {
    fn read(text: &'a str) -> Option<Mapping<'a>> {
        let mut lead_end = None;
        let mut entries: Vec<(String, usize)> = Vec::new();
        let mut at = 0;
        for line in text.split_inclusive('\n') {
            let is_inside = line.starts_with([' ', '\t', '#']) || line.trim().is_empty();
            if !is_inside {
                let key = key_of(line)?;
                if entries.iter().any(|(k, _)| *k == key) {
                    return None;
                }
                lead_end.get_or_insert(at);
                entries.push((key, at));
            }
            at += line.len();
        }
        let lead_end = lead_end.unwrap_or(text.len());
        let mut cut = Vec::with_capacity(entries.len());
        for (i, (key, start)) in entries.iter().enumerate() {
            let end = entries.get(i + 1).map_or(text.len(), |(_, next)| *next);
            cut.push((key.clone(), &text[*start..end]));
        }
        Some(Mapping {
            lead: &text[..lead_end],
            entries: cut,
        })
    }

    fn get(&self, key: &str) -> Option<&'a str> {
        self.entries.iter().find(|(k, _)| k == key).map(|e| e.1)
    }
}

/// The key of a line that starts an entry, `None` when it doesn't read as `key:` or `"key":`
fn key_of(line: &str) -> Option<String> {
    let line = line.trim_end();
    if line.starts_with(['-', '[', '{', '&', '*', '!', '|', '>', '%', '@', '`']) {
        return None;
    }
    if let Some(quote) = line.chars().next().filter(|c| *c == '"' || *c == '\'') {
        let rest = &line[1..];
        let close = rest.find(quote)?;
        let after = &rest[close + 1..];
        return (after.starts_with(':')).then(|| rest[..close].to_string());
    }
    let colon = line
        .match_indices(':')
        .map(|(i, _)| i)
        .find(|i| line[i + 1..].is_empty() || line[i + 1..].starts_with([' ', '\t']))?;
    Some(line[..colon].trim().to_string())
}

/// One entry merged, `Some(None)` when it is removed, `None` for a conflict
fn merge_entry(
    base: Option<&str>,
    ours: Option<&str>,
    theirs: Option<&str>,
) -> Option<Option<String>> {
    if let Some(text) = merge_text(base, ours, theirs) {
        return Some(text.map(str::to_string));
    }
    let (Some(ours), Some(theirs)) = (ours, theirs) else {
        // Removed on one side and changed on the other
        return None;
    };
    merge_value(base, ours, theirs).map(Some)
}

/// The three-way choice for texts that only one side changed, `None` when both changed them differently
fn merge_text<'a>(
    base: Option<&'a str>,
    ours: Option<&'a str>,
    theirs: Option<&'a str>,
) -> Option<Option<&'a str>> {
    if ours == theirs || theirs == base {
        return Some(ours);
    }
    if ours == base {
        return Some(theirs);
    }
    None
}

/// An entry's value in one of the forms that merge further than by its text
enum Value<'a> {
    /// `key: [A, B]`, by each item's text
    Flow(Vec<&'a str>),
    /// `key:` and a `- ` item per line or per group of lines
    Block { indent: usize, items: Vec<&'a str> },
    /// `key:` and keys indented under it
    Nested { indent: usize, text: String },
}

/// An entry both sides changed, merged when its value takes apart on every side, `None` otherwise
fn merge_value(base: Option<&str>, ours: &str, theirs: &str) -> Option<String> {
    let (head, ours_value) = value_of(ours)?;
    let (_, theirs_value) = value_of(theirs)?;
    let base_value = match base {
        Some(base) => Some(value_of(base)?.1),
        None => None,
    };
    match (ours_value, theirs_value) {
        (Value::Flow(o), Value::Flow(t)) => {
            let b = match base_value {
                Some(Value::Flow(b)) => b,
                None => Vec::new(),
                Some(_) => return None,
            };
            let items = merge_items(&b, &o, &t, plain_key)?;
            let ending = if ours.ends_with("\r\n") { "\r\n" } else { "\n" };
            Some(format!("{head} [{}]{ending}", items.join(", ")))
        }
        (Value::Block { indent, items: o }, Value::Block { items: t, .. }) => {
            let b = match base_value {
                Some(Value::Block { items, .. }) => items,
                None => Vec::new(),
                Some(_) => return None,
            };
            let keyed = |item: &str| item_key(item, indent);
            let items = merge_items(&b, &o, &t, keyed)?;
            let merged = items
                .iter()
                .map(|item| item.to_string())
                .collect::<Vec<_>>();
            let merged = merge_named_items(&b, &o, &t, merged, indent)?;
            let first_line = ours.split_inclusive('\n').next().unwrap_or(ours);
            Some(format!("{first_line}{}", merged.concat()))
        }
        (Value::Nested { indent, text: o }, Value::Nested { text: t, .. }) => {
            let b = match base_value {
                Some(Value::Nested { text, .. }) => text,
                None => String::new(),
                Some(_) => return None,
            };
            let merged = mapping(&b, &o, &t)?;
            let first_line = ours.split_inclusive('\n').next().unwrap_or(ours);
            Some(format!("{first_line}{}", indented(&merged, indent)))
        }
        _ => None,
    }
}

/// The entry's key line up to its colon, and its value
fn value_of(entry: &str) -> Option<(&str, Value<'_>)> {
    let mut lines = entry.split_inclusive('\n');
    let first = lines.next()?;
    let colon = first.find(':')?;
    let head = &first[..=colon];
    let rest = first[colon + 1..].trim();
    let body = &entry[first.len()..];
    let body_lines: Vec<&str> = body
        .split_inclusive('\n')
        .filter(|l| !l.trim().is_empty())
        .collect();
    if rest.starts_with('[') {
        if !body_lines.is_empty() {
            return None;
        }
        return Some((head, Value::Flow(flow_items(rest)?)));
    }
    if !rest.is_empty() && !rest.starts_with('#') {
        return None;
    }
    let first_body = body_lines.first()?;
    let indent = first_body.len() - first_body.trim_start_matches(' ').len();
    if first_body.trim_start().starts_with("- ") || first_body.trim() == "-" {
        return Some((
            head,
            Value::Block {
                indent,
                items: block_items(body, indent)?,
            },
        ));
    }
    if indent == 0 {
        return None;
    }
    let text = dedented(body, indent)?;
    Some((head, Value::Nested { indent, text }))
}

/// The items of a one-line flow list such as `[A, "B, c"]`, each as written, `None` for nested lists or mappings
fn flow_items(text: &str) -> Option<Vec<&str>> {
    let text = text.split(" #").next().unwrap_or(text).trim();
    let inner = text.strip_prefix('[')?.strip_suffix(']')?;
    let mut items = Vec::new();
    let mut quote: Option<char> = None;
    let mut start = 0;
    for (i, c) in inner.char_indices() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '[' | ']' | '{' | '}') => return None,
            (None, ',') => {
                items.push(inner[start..i].trim());
                start = i + 1;
            }
            _ => {}
        }
    }
    let last = inner[start..].trim();
    if !last.is_empty() || !items.is_empty() {
        items.push(last);
    }
    if items.iter().any(|item| item.is_empty()) {
        return None;
    }
    Some(items)
}

/// The `- ` items of a block list at `indent`, each with the lines under it
fn block_items(body: &str, indent: usize) -> Option<Vec<&str>> {
    let mut starts = Vec::new();
    let mut at = 0;
    for line in body.split_inclusive('\n') {
        let line_indent = line.len() - line.trim_start_matches(' ').len();
        let trimmed = line.trim_start();
        let starts_item =
            line_indent == indent && (trimmed.starts_with("- ") || trimmed.trim() == "-");
        if starts_item {
            starts.push(at);
        } else if starts.is_empty() && !line.trim().is_empty() {
            return None;
        } else if !line.trim().is_empty() && line_indent <= indent && !trimmed.starts_with('#') {
            // A line as far left as the dashes that isn't an item
            return None;
        }
        at += line.len();
    }
    let mut items = Vec::new();
    for (i, start) in starts.iter().enumerate() {
        let end = starts.get(i + 1).copied().unwrap_or(body.len());
        items.push(&body[*start..end]);
    }
    Some(items)
}

/// What tells a block list's item apart: its `name:` for a mapping, else its text when it is one line. A mapping
/// without a name has no key, so a list of them merges only when one side alone changed it.
fn item_key(item: &str, indent: usize) -> Option<String> {
    let first = item.lines().next()?;
    let value = first[indent..].trim_start_matches('-').trim();
    if let Some(name) = value.strip_prefix("name:") {
        return Some(format!("name:{}", unquoted(name.trim())));
    }
    let is_one_line = item.lines().filter(|l| !l.trim().is_empty()).count() == 1;
    if is_one_line && key_of(value).is_none() {
        return Some(format!("={}", unquoted(value)));
    }
    None
}

fn plain_key(item: &str) -> Option<String> {
    Some(unquoted(item).to_string())
}

fn unquoted(text: &str) -> &str {
    let text = text.trim();
    for quote in ['"', '\''] {
        if let Some(inner) = text.strip_prefix(quote).and_then(|t| t.strip_suffix(quote)) {
            return inner;
        }
    }
    text
}

/// A list's items merged by key: the order and membership from `merge_sequence`, each item as the side that has
/// it changed has it. An item both changed is left as ours here and merged by `merge_named_items`.
fn merge_items<'a>(
    base: &[&'a str],
    ours: &[&'a str],
    theirs: &[&'a str],
    key: impl Fn(&str) -> Option<String>,
) -> Option<Vec<&'a str>> {
    let keyed = |items: &[&'a str]| -> Option<Vec<(String, &'a str)>> {
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for item in items {
            let k = key(item)?;
            if !seen.insert(k.clone()) {
                return None;
            }
            out.push((k, *item));
        }
        Some(out)
    };
    let (b, o, t) = (keyed(base)?, keyed(ours)?, keyed(theirs)?);
    let keys = |items: &[(String, &str)]| items.iter().map(|i| i.0.clone()).collect::<Vec<_>>();
    let order = merge_sequence(&keys(&b), &keys(&o), &keys(&t))?;
    let find = |items: &[(String, &'a str)], k: &str| items.iter().find(|i| i.0 == k).map(|i| i.1);
    let is_removed_and_changed = b.iter().any(|(k, text)| {
        let changed = |side: &[(String, &'a str)]| find(side, k).is_some_and(|t| t != *text);
        !order.contains(k) && (changed(&o) || changed(&t))
    });
    if is_removed_and_changed {
        return None;
    }
    let mut out = Vec::new();
    for k in order {
        let (bi, oi, ti) = (find(&b, &k), find(&o, &k), find(&t, &k));
        match merge_text(bi, oi, ti) {
            Some(Some(item)) => out.push(item),
            Some(None) => {}
            // Both changed it: kept as ours, for `merge_named_items` to merge or refuse
            None => out.push(oi?),
        }
    }
    Some(out)
}

/// A block list after `merge_items`, with each item both sides changed merged as a mapping, `None` when one can't be
fn merge_named_items(
    base: &[&str],
    ours: &[&str],
    theirs: &[&str],
    merged: Vec<String>,
    indent: usize,
) -> Option<Vec<String>> {
    let key = |item: &str| item_key(item, indent);
    let find = |items: &[&str], k: &str| {
        items
            .iter()
            .find(|i| key(i).as_deref() == Some(k))
            .map(|i| i.to_string())
    };
    let mut out = Vec::with_capacity(merged.len());
    for item in merged {
        let k = key(&item)?;
        let (b, o, t) = (find(base, &k), find(ours, &k), find(theirs, &k));
        let is_both_changed = o.is_some() && t.is_some() && o != t && o != b && t != b;
        if !is_both_changed {
            out.push(item);
            continue;
        }
        if !k.starts_with("name:") {
            return None;
        }
        let as_mapping =
            |text: &str| -> Option<String> { dedented(&undashed(text, indent), indent + 2) };
        let b = match &b {
            Some(b) => as_mapping(b)?,
            None => String::new(),
        };
        let merged = mapping(&b, &as_mapping(o.as_deref()?)?, &as_mapping(t.as_deref()?)?)?;
        out.push(dashed(&indented(&merged, indent + 2), indent));
    }
    Some(out)
}

/// An item with its dash turned into a space, so its lines line up as a mapping
fn undashed(item: &str, indent: usize) -> String {
    let mut text = item.to_string();
    text.replace_range(indent..indent + 1, " ");
    text
}

/// The opposite of `undashed`: a dash where the first line's indent ends
fn dashed(text: &str, indent: usize) -> String {
    let mut text = text.to_string();
    if text.len() > indent + 1 {
        text.replace_range(indent..indent + 1, "-");
    }
    text
}

/// Each line without its first `indent` spaces, `None` when a line has fewer
fn dedented(text: &str, indent: usize) -> Option<String> {
    let pad = " ".repeat(indent);
    let mut out = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        if line.trim().is_empty() {
            out.push_str(line.trim_start_matches(' '));
        } else {
            out.push_str(line.strip_prefix(pad.as_str())?);
        }
    }
    Some(out)
}

fn indented(text: &str, indent: usize) -> String {
    let pad = " ".repeat(indent);
    let mut out = String::with_capacity(text.len() + indent * 8);
    for line in text.split_inclusive('\n') {
        if !line.trim().is_empty() {
            out.push_str(&pad);
        }
        out.push_str(line);
    }
    out
}

fn ensure_line_end(text: &mut String) {
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
}

/// The keys of a merged sequence in order. A key is in it when both sides have it, or one side added it; one that
/// either side removed is gone. The keys both kept merge by their moves: those neither side moved keep base's order,
/// and each key a side moved goes right after the key before it on that side, this side's move winning where both
/// moved the same key, so two devices that dragged different rows both keep their drop. A key one side added goes
/// before the key after it on that side, or last when it was last there.
fn merge_sequence(base: &[String], ours: &[String], theirs: &[String]) -> Option<Vec<String>> {
    let set = |list: &[String]| list.iter().cloned().collect::<HashSet<String>>();
    let (in_base, in_ours, in_theirs) = (set(base), set(ours), set(theirs));
    let is_kept = |k: &String| in_ours.contains(k) && in_theirs.contains(k);
    let order_in = |list: &[String]| -> Vec<String> {
        list.iter()
            .filter(|k| in_base.contains(*k) && is_kept(k))
            .cloned()
            .collect()
    };
    let (order_b, order_o, order_t) = (order_in(base), order_in(ours), order_in(theirs));
    let moved_o = moved(&order_b, &order_o);
    let moved_t: HashSet<String> = moved(&order_b, &order_t)
        .into_iter()
        .filter(|k| !moved_o.contains(k))
        .collect();
    let mut out: Vec<String> = order_b
        .iter()
        .filter(|k| !moved_o.contains(*k) && !moved_t.contains(*k))
        .cloned()
        .collect();
    place_moved(&mut out, &order_t, &moved_t);
    place_moved(&mut out, &order_o, &moved_o);
    for side in [ours, theirs] {
        for (i, k) in side.iter().enumerate() {
            if in_base.contains(k) || out.contains(k) {
                continue;
            }
            let before = side[i + 1..]
                .iter()
                .find_map(|n| out.iter().position(|o| o == n));
            out.insert(before.unwrap_or(out.len()), k.clone());
        }
    }
    Some(out)
}

/// The keys of `side`, a reordering of `base`, that moved: those outside a longest run both have in the same order
fn moved(base: &[String], side: &[String]) -> HashSet<String> {
    let at: std::collections::HashMap<&String, usize> =
        base.iter().enumerate().map(|(i, k)| (k, i)).collect();
    let places: Vec<usize> = side.iter().filter_map(|k| at.get(k).copied()).collect();
    // The longest increasing run of base's places, by patience sorting: the smallest end of a run of each length
    let mut ends: Vec<usize> = Vec::new();
    let mut previous: Vec<Option<usize>> = vec![None; places.len()];
    for (i, place) in places.iter().enumerate() {
        let length = ends.partition_point(|&end| places[end] < *place);
        previous[i] = length.checked_sub(1).map(|l| ends[l]);
        if length == ends.len() {
            ends.push(i);
        } else {
            ends[length] = i;
        }
    }
    let mut stays = HashSet::new();
    let mut next = ends.last().copied();
    while let Some(i) = next {
        stays.insert(i);
        next = previous[i];
    }
    side.iter()
        .enumerate()
        .filter(|(i, _)| !stays.contains(i))
        .map(|(_, k)| k.clone())
        .collect()
}

/// Puts each of `moved` into `out` right after the nearest key before it in `side` that `out` has, else first
fn place_moved(out: &mut Vec<String>, side: &[String], moved: &HashSet<String>) {
    for (i, k) in side.iter().enumerate() {
        if !moved.contains(k) {
            continue;
        }
        let after = side[..i]
            .iter()
            .rev()
            .find_map(|p| out.iter().position(|o| o == p));
        out.insert(after.map_or(0, |at| at + 1), k.clone());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn merged(base: &str, ours: &str, theirs: &str) -> Option<String> {
        merge_mapping(base, ours, theirs).ok()
    }

    #[test]
    fn pages_added_to_an_order_on_both_devices_are_all_kept() {
        let base = "icon: 🌱\norder: [Lisbon, Porto]\n";
        let ours = "icon: 🌱\norder: [Lisbon, Porto, Day trips]\n";
        let theirs = "icon: 🌱\norder: [Lisbon, Madeira, Porto]\n";
        assert_eq!(
            merged(base, ours, theirs).as_deref(),
            Some("icon: 🌱\norder: [Lisbon, Madeira, Porto, Day trips]\n")
        );
    }

    #[test]
    fn a_page_moved_on_one_device_and_another_added_on_the_other_both_hold() {
        let base = "order:\n  - A\n  - B\n  - C\n";
        let ours = "order:\n  - C\n  - A\n  - B\n";
        let theirs = "order:\n  - A\n  - B\n  - C\n  - D\n";
        assert_eq!(
            merged(base, ours, theirs).as_deref(),
            Some("order:\n  - C\n  - A\n  - B\n  - D\n")
        );
    }

    #[test]
    fn rows_dragged_on_both_devices_both_keep_their_place() {
        let base = "order:\n  - a\n  - b\n  - c\n  - d\n  - e\n";
        // This device moved e to the top, the other moved b after d
        let ours = "order:\n  - e\n  - a\n  - b\n  - c\n  - d\n";
        let theirs = "order:\n  - a\n  - c\n  - d\n  - b\n  - e\n";
        assert_eq!(
            merged(base, ours, theirs).as_deref(),
            Some("order:\n  - e\n  - a\n  - c\n  - d\n  - b\n")
        );
        // Flow lists merge the same way
        assert_eq!(
            merged(
                "order: [A, B, C]\n",
                "order: [C, A, B]\n",
                "order: [B, A, C]\n"
            )
            .as_deref(),
            Some("order: [C, B, A]\n")
        );
    }

    #[test]
    fn a_row_dragged_on_both_devices_lands_where_this_device_put_it_once() {
        let base = "order:\n  - a\n  - b\n  - c\n  - d\n";
        let ours = "order:\n  - c\n  - a\n  - b\n  - d\n";
        let theirs = "order:\n  - a\n  - b\n  - d\n  - c\n  - e\n";
        assert_eq!(
            merged(base, ours, theirs).as_deref(),
            Some("order:\n  - c\n  - a\n  - b\n  - d\n  - e\n")
        );
    }

    #[test]
    fn moves_merge_in_a_long_list() {
        let names: Vec<String> = (0..2000).map(|i| format!("row-{i}")).collect();
        let text = |list: &[String]| {
            format!(
                "order:\n{}",
                list.iter()
                    .map(|n| format!("  - {n}\n"))
                    .collect::<String>()
            )
        };
        let mut ours = names.clone();
        let moved = ours.remove(1500);
        ours.insert(3, moved);
        let mut theirs = names.clone();
        let moved = theirs.remove(10);
        theirs.push(moved);
        let mut expected = ours.clone();
        let moved = expected.remove(expected.iter().position(|n| n == "row-10").unwrap());
        expected.push(moved);
        assert_eq!(
            merged(&text(&names), &text(&ours), &text(&theirs)),
            Some(text(&expected))
        );
    }

    #[test]
    fn different_properties_changed_on_each_device_merge_by_key() {
        let base = "status: Draft\ntags: [garden]\n";
        let ours = "status: Done\ntags: [garden]\n";
        let theirs = "status: Draft\ntags: [garden]\nrating: 4\n";
        assert_eq!(
            merged(base, ours, theirs).as_deref(),
            Some("status: Done\ntags: [garden]\nrating: 4\n")
        );
    }

    #[test]
    fn one_value_set_to_two_things_is_a_conflict() {
        assert_eq!(
            merged("status: Draft\n", "status: Done\n", "status: Paused\n"),
            None
        );
    }

    #[test]
    fn a_value_removed_on_one_side_and_changed_on_the_other_is_a_conflict() {
        assert_eq!(merged("a: 1\nb: 2\n", "a: 1\n", "a: 1\nb: 3\n"), None);
        assert_eq!(
            merged("a: 1\nb: 2\n", "a: 1\n", "a: 1\nb: 2\n").as_deref(),
            Some("a: 1\n")
        );
    }

    #[test]
    fn views_and_properties_added_on_both_devices_merge_by_name() {
        let base = "properties:\n  - name: Status\n    type: select\n\nviews:\n  - name: All\n";
        let ours = "properties:\n  - name: Status\n    type: select\n  - name: Author\n    type: text\n\nviews:\n  - name: All\n";
        let theirs = "properties:\n  - name: Status\n    type: select\n\nviews:\n  - name: All\n  - name: Finished\n    filter:\n      - property: Status\n        is: Done\n";
        let result = merged(base, ours, theirs).unwrap();
        assert_eq!(
            result,
            "properties:\n  - name: Status\n    type: select\n  - name: Author\n    type: text\n\nviews:\n  - name: All\n  - name: Finished\n    filter:\n      - property: Status\n        is: Done\n"
        );
    }

    #[test]
    fn one_view_changed_in_different_keys_on_each_device_merges_inside_the_view() {
        let base = "views:\n  - name: All\n    sort: Title\n";
        let ours = "views:\n  - name: All\n    sort: Rating\n";
        let theirs = "views:\n  - name: All\n    sort: Title\n    layout: board\n";
        assert_eq!(
            merged(base, ours, theirs).as_deref(),
            Some("views:\n  - name: All\n    sort: Rating\n    layout: board\n")
        );
    }

    #[test]
    fn options_added_to_a_select_on_both_devices_are_all_kept() {
        let base = "properties:\n  - name: Status\n    options: [To read, Done]\n";
        let ours = "properties:\n  - name: Status\n    options: [To read, Reading, Done]\n";
        let theirs = "properties:\n  - name: Status\n    options: [To read, Done, Dropped]\n";
        assert_eq!(
            merged(base, ours, theirs).as_deref(),
            Some("properties:\n  - name: Status\n    options: [To read, Reading, Done, Dropped]\n")
        );
    }

    #[test]
    fn unnamed_items_both_changed_are_a_conflict() {
        let base = "filter:\n  - property: Status\n    is: Done\n";
        let ours = "filter:\n  - property: Status\n    is: Reading\n";
        let theirs = "filter:\n  - property: Status\n    is: Dropped\n";
        assert_eq!(merged(base, ours, theirs), None);
    }

    #[test]
    fn quoted_items_keep_their_quotes() {
        let base = "order: [\"Plans, 2027\"]\n";
        let ours = "order: [\"Plans, 2027\", A]\n";
        let theirs = "order: [B, \"Plans, 2027\"]\n";
        assert_eq!(
            merged(base, ours, theirs).as_deref(),
            Some("order: [B, \"Plans, 2027\", A]\n")
        );
    }
}
