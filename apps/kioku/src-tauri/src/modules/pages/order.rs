//! The order the sidebar shows pages in, kept in their parent: `order:` in the frontmatter of the page that holds
//! them, `Trips.md` for the pages in `Trips/`, and `order:` in `kioku.yaml` for the top level. It lists names, the
//! titles of pages and the names of folders and databases. Listed ones come first in that order, and the rest after
//! them by title; a name that names nothing there is skipped. See `docs/decisions/order-in-the-parent.md`.
//!
//! `Op::Place` writes it, and a rename or move follows it (`pages::rename`). Both change only the list's lines
//! through the frontmatter writer. The rules for the list itself are `kioku_format::order`'s; this module reads
//! and writes it on disk.

pub use kioku_format::order::{kept, renamed, shortest, unlisted, without};

use crate::modules::pages::favorites;
use kioku_format::frontmatter::{self, Refusal};
use kioku_format::layout::{DATABASE_FILE, SETTINGS_FILE};
use kioku_format::names::{fold, is_page, join, strip_md};
use kioku_format::order::KEY;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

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
