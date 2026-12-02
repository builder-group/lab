//! The order the sidebar shows pages in, kept in their parent: `order:` in the frontmatter of the page that holds
//! them, `Trips.md` for the pages in `Trips/`, and `order:` in `kioku.yaml` for the top level. It lists names, the
//! titles of pages and the names of folders and databases. Listed ones come first in that order, and the rest after
//! them by title; a name that names nothing there is skipped. See `docs/decisions/order-in-the-parent.md`.
//!
//! `Op::Place` writes it, and a rename or move follows it (`pages::rename`). Both change only the list's lines
//! through the frontmatter writer. The rules for the list itself are `kioku_format::order`'s; this module reads
//! and writes it on disk.

pub use kioku_format::order::{kept, renamed, shortest, unlisted, without};

use crate::modules::files::names::is_database;
use crate::modules::files::FileEntry;
use crate::modules::pages::favorites;
use kioku_format::frontmatter::{self, Refusal};
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::names::{fold, is_page, join, name_of, parent, strip_md};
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
    if is_database(root, folder) {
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
            if !is_database(root, &path) {
                folders.push(path);
            }
        }
    }
    return out;
}

/// `entries`, every file and folder of the workspace, in the order the sidebar lists them: each folder's entries
/// sorted as its `order:` and title order say (`kioku_format::order::sort`), right after the folder, and a page's
/// folder of subpages next to the page, which share a name
pub fn listed(root: &Path, entries: Vec<FileEntry>) -> Vec<FileEntry> {
    let orders = all(root);
    let mut by_folder: HashMap<String, Vec<FileEntry>> = HashMap::new();
    for entry in entries {
        by_folder
            .entry(parent(&entry.path).to_string())
            .or_default()
            .push(entry);
    }
    let mut out = Vec::new();
    push_folder(&mut out, &mut by_folder, &orders, "");
    return out;
}

fn push_folder(
    out: &mut Vec<FileEntry>,
    by_folder: &mut HashMap<String, Vec<FileEntry>>,
    orders: &HashMap<String, Vec<String>>,
    folder: &str,
) {
    let Some(mut entries) = by_folder.remove(folder) else {
        return;
    };
    let order = orders.get(folder).map(Vec::as_slice).unwrap_or_default();
    kioku_format::order::sort(&mut entries, order, |entry| {
        let name = name_of(&entry.path);
        return if entry.is_dir { name } else { strip_md(name) };
    });
    for entry in entries {
        let (path, is_dir) = (entry.path.clone(), entry.is_dir);
        out.push(entry);
        if is_dir {
            push_folder(out, by_folder, orders, &path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::files;

    #[test]
    fn lists_each_folder_as_its_order_and_title_order_say_after_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        for (path, text) in [
            ("kioku.yaml", "order: [Trips, Reading]\n"),
            ("Notes.md", ""),
            ("Reading/Book.md", ""),
            ("Trips.md", "---\norder: [porto, Gone, évora]\n---\n"),
            ("Trips/Lisbon.md", ""),
            ("Trips/Porto.md", ""),
            ("Trips/Faro.md", ""),
            ("Trips/Évora.md", ""),
            ("Trips/2026-12-01.md", ""),
        ] {
            let file = dir.path().join(path);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, text).unwrap();
        }

        let entries = listed(dir.path(), files::list(dir.path()).unwrap());

        let paths: Vec<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        assert_eq!(
            paths,
            [
                "Trips",
                "Trips/Porto.md",
                "Trips/Évora.md",
                "Trips/2026-12-01.md",
                "Trips/Faro.md",
                "Trips/Lisbon.md",
                "Trips.md",
                "Reading",
                "Reading/Book.md",
                "kioku.yaml",
                "Notes.md"
            ]
        );
    }
}
