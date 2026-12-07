//! The file list the window keeps: every file and folder of the workspace in the order the sidebar lists them
//! (`listed`), and how a write changed it (`change`). A write that makes, moves or deletes pages and folders answers
//! its change (`Listed`), so the window lists what it did at once, rather than guess until it reads the list again.

use crate::common::timing::lap;
use crate::modules::files::{self, FileEntry};
use crate::modules::index;
use crate::modules::pages::apply::Moved;
use crate::modules::pages::{order, shown};
use chrono::Local;
use kioku_format::names::{join, name_of, parent, strip_md};
use kioku_format::order::Child;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::path::Path;

/// Every file and folder of the workspace, in the order the sidebar lists them, see `listed`
pub fn entries(root: &Path) -> Result<Vec<FileEntry>, String> {
    let walking = lap("file list: walk");
    let list = files::list(root)?;
    drop(walking);
    let titling = lap("file list: titles");
    let titles = titles(root);
    drop(titling);
    let _sorting = lap("file list: orders and sort");
    return Ok(listed(root, list, &titles));
}

/// `entries`, every file and folder of the workspace, in the order the sidebar lists them: each folder's entries
/// sorted as its `order:` and title order say (`kioku_format::order::sort`), right after the folder, and a page's
/// folder of subpages next to the page, which share a name and its title. `titles` are the pages' and databases'
/// titles by path, as `index::titles` reads them; an entry without one sorts by its name.
pub fn listed(
    root: &Path,
    entries: Vec<FileEntry>,
    titles: &HashMap<String, String>,
) -> Vec<FileEntry> {
    let orders = order::all(root);
    let mut by_folder: HashMap<String, Vec<FileEntry>> = HashMap::new();
    for entry in entries {
        by_folder
            .entry(parent(&entry.path).to_string())
            .or_default()
            .push(entry);
    }
    let mut out = Vec::new();
    push_folder(&mut out, &mut by_folder, &orders, titles, "");
    return out;
}

fn push_folder(
    out: &mut Vec<FileEntry>,
    by_folder: &mut HashMap<String, Vec<FileEntry>>,
    orders: &HashMap<String, Vec<String>>,
    titles: &HashMap<String, String>,
    folder: &str,
) {
    let Some(mut entries) = by_folder.remove(folder) else {
        return;
    };
    let order = orders.get(folder).map(Vec::as_slice).unwrap_or_default();
    sort(&mut entries, order, titles);
    for entry in entries {
        let (path, is_dir) = (entry.path.clone(), entry.is_dir);
        out.push(entry);
        if is_dir {
            push_folder(out, by_folder, orders, titles, &path);
        }
    }
}

/// Sorts one folder's entries, given in `files::list`'s order, as the sidebar lists them
fn sort(entries: &mut [FileEntry], order: &[String], titles: &HashMap<String, String>) {
    kioku_format::order::sort(entries, order, |entry| {
        let name = match entry.is_dir {
            true => name_of(&entry.path),
            false => strip_md(name_of(&entry.path)),
        };
        // A folder sorts as its page, which shares its name, else as the database it is
        let title = match entry.is_dir {
            true => titles
                .get(&format!("{}.md", entry.path))
                .or_else(|| titles.get(&entry.path)),
            false => titles.get(&entry.path),
        };
        return Child::new(name, title.map_or(name, String::as_str));
    });
}

// The titles the list sorts by; without the index, pages sort by their names rather than fail to list
fn titles(root: &Path) -> HashMap<String, String> {
    return index::read(root, index::Scope::All, |conn| shown::titles(conn, root))
        .unwrap_or_default();
}

// `titles` of what is right in `folders`
fn titles_in(root: &Path, folders: &[&str]) -> HashMap<String, String> {
    return index::read(root, index::Scope::All, |conn| {
        shown::titles_in(conn, root, folders)
    })
    .unwrap_or_default();
}

/// How a write changed the file list, for the window to list at once, with the titles and icons of what it lists, so
/// the window needn't read the whole list again
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TreeChange {
    /// Paths no longer there, each with everything below it
    pub gone: Vec<String>,
    /// Files and folders there, in the order the sidebar lists them: those the write made or moved there, everything
    /// below such a folder, and the folders they are in, which the window keeps where it lists them
    pub entries: Vec<PlacedEntry>,
    /// The titles and icons of the pages and databases among `entries`, as `page_titles` and `page_icons` give them
    pub names: shown::Names,
}

/// A file or folder, and where the sidebar's order puts it in its folder
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PlacedEntry {
    #[serde(flatten)]
    pub entry: FileEntry,
    /// The path of the entry before it in its folder, `None` for the first
    pub after: Option<String>,
}

/// A write's answer for the window, with how it changed the file list
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Listed<T> {
    #[serde(flatten)]
    pub answer: T,
    pub tree: TreeChange,
}

impl<T> Listed<T> {
    /// `answer` with how the file list is now at `paths`, see `change`
    pub fn at(root: &Path, answer: T, paths: &[String]) -> Listed<T> {
        return Listed {
            answer,
            tree: change(root, paths),
        };
    }
}

// The answer is what callers in Rust read, such as a command's tests
impl<T> std::ops::Deref for Listed<T> {
    type Target = T;

    fn deref(&self) -> &T {
        return &self.answer;
    }
}

/// The paths `moves` moved from and to, for `change`
pub fn moved(moves: &[Moved]) -> Vec<String> {
    return moves
        .iter()
        .flat_map(|m| [m.from.clone(), m.to.clone()])
        .collect();
}

/// How the file list is now at `paths`, files and folders a write made, moved or deleted: each one gone, as the
/// topmost of its folders that is gone with it, or there, with the folders it is in and, for a folder, everything
/// below it, placed as `listed` places them
pub fn change(root: &Path, paths: &[String]) -> TreeChange {
    let mut gone = BTreeSet::new();
    let mut there: HashMap<String, FileEntry> = HashMap::new();
    for path in paths {
        let mut at = String::new();
        for part in path.split('/').filter(|part| !part.is_empty()) {
            at = join(&at, part);
            if there.contains_key(&at) {
                continue;
            }
            let Some(entry) = files::entry(root, &at) else {
                gone.insert(at.clone());
                break;
            };
            there.insert(at.clone(), entry);
        }
        if there.get(path.as_str()).is_some_and(|entry| entry.is_dir) {
            for below in files::list_in(root, path).unwrap_or_default() {
                there.insert(below.path.clone(), below);
            }
        }
    }
    let gone: Vec<String> = gone
        .iter()
        .filter(|path| !gone.iter().any(|g| path.starts_with(&format!("{g}/"))))
        .cloned()
        .collect();
    if there.is_empty() {
        return TreeChange {
            gone,
            ..TreeChange::default()
        };
    }
    // Each folder holding an entry, with all it holds in the sidebar's order, which places the entry among them
    let folders: BTreeSet<&str> = there.keys().map(|path| parent(path)).collect();
    let titling = lap("file list change: titles");
    let titles = titles_in(root, &folders.iter().copied().collect::<Vec<_>>());
    drop(titling);
    let mut sorted: HashMap<&str, Vec<FileEntry>> = HashMap::new();
    for folder in folders {
        let mut entries = files::children(root, folder).unwrap_or_default();
        entries.sort_by_cached_key(|entry| entry.path.to_lowercase());
        sort(&mut entries, &order::of(root, folder), &titles);
        sorted.insert(folder, entries);
    }
    let mut entries = Vec::new();
    push_placed(&mut entries, &sorted, &there, "");
    let naming = lap("file list change: names");
    let paths: Vec<&str> = entries.iter().map(|e| e.entry.path.as_str()).collect();
    let names = index::read(root, index::Scope::All, |conn| {
        return shown::names_of(conn, root, &paths, Local::now().date_naive());
    })
    .unwrap_or_default();
    drop(naming);
    return TreeChange {
        gone,
        entries,
        names,
    };
}

// Every entry of `there` in `folder` and below it, in the sidebar's order, each with the one before it
fn push_placed(
    out: &mut Vec<PlacedEntry>,
    sorted: &HashMap<&str, Vec<FileEntry>>,
    there: &HashMap<String, FileEntry>,
    folder: &str,
) {
    let Some(children) = sorted.get(folder) else {
        return;
    };
    let mut after: Option<&str> = None;
    for child in children {
        if let Some(entry) = there.get(&child.path) {
            out.push(PlacedEntry {
                entry: entry.clone(),
                after: after.map(str::to_string),
            });
            if entry.is_dir {
                push_placed(out, sorted, there, &entry.path);
            }
        }
        after = Some(&child.path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(root: &Path, path: &str, text: &str) {
        let file = root.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    fn placed(change: &TreeChange) -> Vec<(&str, Option<&str>)> {
        return change
            .entries
            .iter()
            .map(|e| (e.entry.path.as_str(), e.after.as_deref()))
            .collect();
    }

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
            write(dir.path(), path, text);
        }

        let entries = listed(
            dir.path(),
            files::list(dir.path()).unwrap(),
            &HashMap::new(),
        );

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

    #[test]
    fn places_what_a_write_made_where_the_whole_list_lists_it() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join(".git")).unwrap();
        for (path, text) in [
            ("kioku.yaml", "order: [Trips, Notes]\n"),
            ("Notes.md", ""),
            ("Trips.md", "---\norder: [Porto]\n---\n"),
            ("Trips/Porto.md", ""),
            ("Trips/Lisbon.md", ""),
            ("Trips/Lisbon/Food.md", ""),
            ("Trips/Lisbon/Sights.md", ""),
            ("Books/database.yaml", "title: Books\n"),
        ] {
            write(dir.path(), path, text);
        }

        let change = change(dir.path(), &["Trips/Lisbon".to_string()]);

        assert!(change.gone.is_empty());
        assert_eq!(
            placed(&change),
            [
                ("Trips", None),
                ("Trips/Lisbon", Some("Trips/Porto.md")),
                ("Trips/Lisbon/Food.md", None),
                ("Trips/Lisbon/Sights.md", Some("Trips/Lisbon/Food.md")),
            ]
        );
        // Each entry comes right after the one before it in the whole list, in its folder
        let whole: Vec<String> = entries(dir.path())
            .unwrap()
            .into_iter()
            .map(|e| e.path)
            .collect();
        for entry in &change.entries {
            let at = whole.iter().position(|p| *p == entry.entry.path).unwrap();
            let before = whole[..at]
                .iter()
                .rev()
                .find(|p| parent(p) == parent(&entry.entry.path))
                .cloned();
            assert_eq!(entry.after, before, "{}", entry.entry.path);
        }
    }

    // The window lists a write's change from its answer alone, so the answer names what it lists as a read would
    #[test]
    fn names_what_it_lists_as_the_titles_and_icons_read_name_it() {
        let dir = tempfile::tempdir().unwrap();
        crate::modules::testing::opened(dir.path());
        write(dir.path(), "Trips.md", "---\ntitle: Trips\nicon: 🧭\n---\n");
        write(
            dir.path(),
            "Trips/Lisbon.md",
            "---\ntitle: Lisbon in @2026-12-05\n---\n",
        );
        write(
            dir.path(),
            "Trips/Books/database.yaml",
            "title: Reading\nicon: 📚\n",
        );

        let change = change(
            dir.path(),
            &["Trips/Lisbon.md".to_string(), "Trips/Books".to_string()],
        );

        let today = Local::now().date_naive();
        let all = index::read(dir.path(), index::Scope::All, |conn| {
            return Ok((
                shown::page_titles(conn, dir.path(), today)?,
                shown::icons(conn, dir.path())?,
            ));
        })
        .unwrap();
        for path in ["Trips", "Trips/Lisbon.md", "Trips/Books"] {
            assert_eq!(
                change.names.titles.shown.get(path),
                all.0.shown.get(path),
                "{path}"
            );
            assert_eq!(
                change.names.titles.written.get(path),
                all.0.written.get(path),
                "{path}"
            );
            assert_eq!(change.names.icons.get(path), all.1.get(path), "{path}");
        }
        assert!(change.names.titles.written.contains_key("Trips/Lisbon.md"));
        assert!(change.names.icons.contains_key("Trips/Books"));
    }

    #[test]
    fn answers_the_topmost_folder_gone_with_a_path() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "Notes.md", "");
        write(dir.path(), "Trips/Porto.md", "");

        let change = change(
            dir.path(),
            &[
                "Archive/Old/Gone.md".to_string(),
                "Archive/Old".to_string(),
                "Trips/Lisbon.md".to_string(),
            ],
        );

        assert_eq!(change.gone, ["Archive", "Trips/Lisbon.md"]);
        assert_eq!(placed(&change), [("Trips", Some("Notes.md"))]);
    }
}
