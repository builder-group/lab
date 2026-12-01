//! The order the sidebar shows pages in, kept in their parent: `order:` in the frontmatter of the page that holds
//! them, `Trips.md` for the pages in `Trips/`, and `order:` in `kioku.yaml` for the top level. It lists names, the
//! titles of pages and the names of folders and databases. Listed ones come first in that order, and the rest after
//! them by title; a name that names nothing there is skipped. See `docs/decisions/order-in-the-parent.md`.
//!
//! `Op::Place` writes it, and a rename or move follows it (`pages::rename`). Both change only the list's lines
//! through the frontmatter writer.

use crate::modules::files::layout::{DATABASE_FILE, SETTINGS_FILE};
use crate::modules::files::names::{fold, is_page, join, strip_md};
use crate::modules::pages::favorites;
use crate::modules::pages::frontmatter::{self, Refusal};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

pub const KEY: &str = "order";

/// The file that keeps the order of what is in `folder`: `kioku.yaml` for the top level, and the page of the
/// folder's name beside it otherwise. `None` for a plain folder without one, which lists by title, and for a
/// database, whose rows are ordered by its views.
pub fn holder(root: &Path, folder: &str) -> Option<String> {
    if folder.is_empty() {
        return Some(SETTINGS_FILE.to_string());
    }
    if root.join(folder).join(DATABASE_FILE).is_file() {
        return None;
    }
    let page = format!("{folder}.md");
    return root.join(&page).is_file().then_some(page);
}

/// The names in the order kept in `path`'s text, `holder`'s file
pub fn read(path: &str, text: &str) -> Result<Vec<String>, Refusal> {
    let list = if path == SETTINGS_FILE {
        favorites::settings_list(text, KEY)?
    } else {
        match frontmatter::read(text)?.get(KEY) {
            Some(Value::Array(list)) => list.clone(),
            _ => Vec::new(),
        }
    };
    return Ok(list
        .into_iter()
        .filter_map(|item| match item {
            Value::String(name) => Some(name),
            Value::Number(number) => Some(number.to_string()),
            _ => None,
        })
        .collect());
}

/// `path`'s text with `list` as its order, changing only the list's lines, and without the key when it is empty
pub fn with_list(path: &str, text: &str, list: &[String]) -> Result<String, Refusal> {
    let items: Vec<Value> = list
        .iter()
        .map(|name| Value::String(name.clone()))
        .collect();
    if path == SETTINGS_FILE {
        return favorites::with_settings_list(text, KEY, &items);
    }
    return frontmatter::set_list(text, KEY, &items);
}

/// The names of the pages, folders and databases in `folder`, each once: a page and its folder of subpages are one
pub fn children(root: &Path, folder: &str) -> Vec<String> {
    let Ok(entries) = fs::read_dir(root.join(folder)) else {
        return Vec::new();
    };
    let mut seen = HashSet::new();
    let mut names = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
        if name.starts_with('.') || (!is_dir && !is_page(&name)) {
            continue;
        }
        let title = if is_dir {
            name.as_str()
        } else {
            strip_md(&name)
        };
        if seen.insert(fold(title)) {
            names.push(title.to_string());
        }
    }
    return names;
}

/// `order` with only the names of `children`, as the children are named, each once. A name matches without case or
/// accents, as names on disk compare.
pub fn kept(order: &[String], children: &[String]) -> Vec<String> {
    let by_fold: HashMap<String, &String> = children.iter().map(|c| (fold(c), c)).collect();
    let mut seen = HashSet::new();
    return order
        .iter()
        .filter_map(|name| by_fold.get(&fold(name)).copied())
        .filter(|name| seen.insert(fold(name)))
        .cloned()
        .collect();
}

/// Whether the names are in the order the sidebar gives them without an `order:`: by title without case or accents,
/// and newest first for dated names such as a journal's `2026-12-01`
pub fn is_by_title(names: &[String]) -> bool {
    return names.windows(2).all(|pair| {
        if is_dated(&pair[0]) {
            return pair[0] >= pair[1];
        }
        return fold(&pair[0]) <= fold(&pair[1]);
    });
}

fn is_dated(name: &str) -> bool {
    let bytes = name.as_bytes();
    return bytes.len() > 4 && bytes[..4].iter().all(u8::is_ascii_digit) && bytes[4] == b'-';
}

/// The shortest start of `shown`, a folder's names in the order the sidebar should show them, that gives that order
/// as `order:`: it still holds every name of `listed`, the list before, and the names after it are in title order.
/// So a drop changes the list only by the page it placed and the pages it passed, and the list stays absent while
/// the order is the titles'.
pub fn shortest<'a>(shown: &'a [String], listed: &[String]) -> &'a [String] {
    let listed: HashSet<String> = listed.iter().map(|name| fold(name)).collect();
    let mut end = shown
        .iter()
        .rposition(|name| listed.contains(&fold(name)))
        .map_or(0, |at| at + 1);
    while !is_by_title(&shown[end..]) {
        end += 1;
    }
    return &shown[..end];
}

/// The names of `children` that `listed` doesn't hold, other than `name`, in the order the sidebar gives them
pub fn unlisted(children: &[String], listed: &[String], name: &str) -> Vec<String> {
    let name = fold(name);
    let listed: HashSet<String> = listed.iter().map(|n| fold(n)).collect();
    let mut rest: Vec<String> = children
        .iter()
        .filter(|c| fold(c) != name && !listed.contains(&fold(c)))
        .cloned()
        .collect();
    rest.sort_by(|a, b| match is_dated(a) {
        true => b.cmp(a),
        false => fold(a).cmp(&fold(b)),
    });
    return rest;
}

/// `list` without `name`, and empty when what is left says nothing beyond title order among `children`, so a page
/// moved out, or a drop undone, leaves its parent as it was before. `None` when `list` doesn't hold `name`.
pub fn without(list: &[String], name: &str, children: &[String]) -> Option<Vec<String>> {
    let name = fold(name);
    let kept: Vec<String> = list.iter().filter(|n| fold(n) != name).cloned().collect();
    if kept.len() == list.len() {
        return None;
    }
    let rest = unlisted(children, &kept, &name);
    let shown: Vec<String> = self::kept(&kept, children)
        .into_iter()
        .chain(rest)
        .collect();
    if is_by_title(&shown) {
        return Some(Vec::new());
    }
    return Some(kept);
}

/// `order` with `from` named `to`, `None` when it doesn't list `from`
pub fn renamed(order: &[String], from: &str, to: &str) -> Option<Vec<String>> {
    let from = fold(from);
    if !order.iter().any(|name| fold(name) == from) {
        return None;
    }
    return Some(
        order
            .iter()
            .map(|name| {
                if fold(name) == from {
                    to.to_string()
                } else {
                    name.clone()
                }
            })
            .collect(),
    );
}

/// The order of every folder that has one, by folder, `""` for the top level, for the sidebar. Databases' rows and
/// what is below them aren't in the sidebar, so their folders aren't read.
pub fn all(root: &Path) -> HashMap<String, Vec<String>> {
    let mut out = HashMap::new();
    let mut folders = vec![String::new()];
    while let Some(folder) = folders.pop() {
        if let Some(path) = holder(root, &folder) {
            let list = fs::read_to_string(root.join(&path))
                .ok()
                .and_then(|text| read(&path, &text).ok())
                .unwrap_or_default();
            if !list.is_empty() {
                out.insert(folder.clone(), list);
            }
        }
        let Ok(entries) = fs::read_dir(root.join(&folder)) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
            if !is_dir || name.starts_with('.') {
                continue;
            }
            let path = join(&folder, &name);
            if !root.join(&path).join(DATABASE_FILE).is_file() {
                folders.push(path);
            }
        }
    }
    return out;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(list: &[&str]) -> Vec<String> {
        return list.iter().map(|s| s.to_string()).collect();
    }

    #[test]
    fn keeps_only_names_that_are_there_once_as_they_are_named() {
        let children = names(&["Lisbon", "Porto", "Day trips"]);
        assert_eq!(
            kept(&names(&["porto", "Gone", "Lisbon", "PORTO"]), &children),
            names(&["Porto", "Lisbon"])
        );
    }

    #[test]
    fn renames_an_entry_without_case_or_accents() {
        let order = names(&["Lisbon", "Porto"]);
        assert_eq!(
            renamed(&order, "lisbon", "Lisboa"),
            Some(names(&["Lisboa", "Porto"]))
        );
        assert_eq!(renamed(&order, "Faro", "Lagos"), None);
    }
}
