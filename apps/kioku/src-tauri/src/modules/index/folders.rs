//! Where the workspace's pages and databases are, for the index and the schemas. Walking every folder takes
//! longer than a database query in a big workspace, so the last walk is kept and a folder is read again only
//! once its stamp changed: adding, removing or renaming an entry changes the folder's. While a watcher follows the
//! workspace, only the folders it names are read again, and the others aren't checked at all, see `fresh.rs`.

use crate::environment::workspace;
use crate::modules::files::layout::DATABASE_FILE;
use crate::modules::files::names::is_page;
use crate::modules::index::fresh::{self, Reader};
use crate::modules::index::{stamp_of, Stamp};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

// The last walk, kept in the workspace's entry of the registry
#[derive(Default)]
struct Walk(Mutex<HashMap<PathBuf, Folder>>);

struct Folder {
    /// `None` while the folder changed too recently to trust its stamp, see `is_settled`
    stamp: Option<Stamp>,
    /// Workspace-relative, empty for the root
    path: String,
    subfolders: Vec<PathBuf>,
    pages: Vec<String>,
    has_database: bool,
}

/// Workspace-relative folders below the root holding a `database.yaml`
pub fn databases(root: &Path) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    walk(root, |folder| {
        if folder.has_database && !folder.path.is_empty() {
            out.push(folder.path.clone());
        }
    })?;
    return Ok(out);
}

/// Every page in the workspace, workspace-relative
pub fn pages(root: &Path) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    walk(root, |folder| {
        for name in &folder.pages {
            out.push(if folder.path.is_empty() {
                name.clone()
            } else {
                format!("{}/{name}", folder.path)
            });
        }
    })?;
    return Ok(out);
}

/// Visits every folder, skipping hidden entries and links like `files::list`
fn walk(root: &Path, mut visit: impl FnMut(&Folder)) -> Result<(), String> {
    let walk = workspace::get(root).state::<Walk>();
    let mut guard = walk.0.lock().map_err(|e| e.to_string())?;
    let folders = &mut *guard;
    // Folders the watcher named, and every folder above the files it named, since a folder moved or renamed with
    // its files, such as a database, is named only by its files; `None` checks every folder's stamp
    let named: Option<HashSet<PathBuf>> = match fresh::take(root, Reader::Folders) {
        Some(pending) if !pending.all && !pending.paths.contains("") => Some(
            pending
                .paths
                .iter()
                .flat_map(|path| {
                    let mut above = vec![root.join(path), root.to_path_buf()];
                    let mut at = path.as_str();
                    while let Some((parent, _)) = at.rsplit_once('/') {
                        above.push(root.join(parent));
                        at = parent;
                    }
                    return above;
                })
                .collect(),
        ),
        _ => None,
    };
    let mut is_changed = false;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let is_known = match &named {
            Some(named) => folders.contains_key(&dir) && !named.contains(&dir),
            None => false,
        };
        if is_known {
            if let Some(folder) = folders.get(&dir) {
                visit(folder);
                stack.extend(folder.subfolders.iter().cloned());
            }
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&dir) else {
            continue;
        };
        let stamp = stamp_of(&meta);
        let is_read = named.is_none() && folders.get(&dir).is_some_and(|f| f.stamp == Some(stamp));
        if !is_read {
            let folder = read_folder(root, &dir, stamp);
            folders.insert(dir.clone(), folder);
            is_changed = true;
        }
        let Some(folder) = folders.get(&dir) else {
            continue;
        };
        visit(folder);
        stack.extend(folder.subfolders.iter().cloned());
    }
    // Folders no longer reached, such as removed ones, are dropped; nothing is gone while none changed
    if is_changed {
        let mut reached = HashSet::new();
        let mut stack = vec![root.to_path_buf()];
        while let Some(dir) = stack.pop() {
            if let Some(folder) = folders.get(&dir) {
                stack.extend(folder.subfolders.iter().cloned());
            }
            reached.insert(dir);
        }
        folders.retain(|dir, _| reached.contains(dir));
    }
    return Ok(());
}

fn read_folder(root: &Path, dir: &Path, stamp: Stamp) -> Folder {
    let mut folder = Folder {
        stamp: is_settled(stamp).then_some(stamp),
        path: crate::modules::files::relative(root, dir),
        subfolders: Vec::new(),
        pages: Vec::new(),
        has_database: false,
    };
    let Ok(read) = fs::read_dir(dir) else {
        return folder;
    };
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if name.starts_with('.') || file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            folder.subfolders.push(entry.path());
        } else if name == DATABASE_FILE {
            folder.has_database = true;
        } else if is_page(&name) {
            folder.pages.push(name);
        }
    }
    return folder;
}

/// A stamp taken over a second after the change, so a second change within the file system's time
/// resolution can't hide behind it
pub fn is_settled(stamp: Stamp) -> bool {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as i64)
        .unwrap_or(0);
    return now - stamp.0.max(stamp.1) > 1_000_000_000;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_and_databases_added_or_removed_after_a_walk_are_seen() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str| {
            let full = dir.path().join(path);
            fs::create_dir_all(full.parent().unwrap()).unwrap();
            fs::write(full, "Text\n").unwrap();
        };
        let sorted = |mut list: Vec<String>| {
            list.sort();
            return list;
        };
        write("Books/database.yaml");
        write("Books/Piranesi.md");
        write("Notes.md");
        write(".hidden/Secret.md");
        write("Books/cover.png");
        assert_eq!(databases(dir.path()).unwrap(), ["Books"]);
        assert_eq!(
            sorted(pages(dir.path()).unwrap()),
            ["Books/Piranesi.md", "Notes.md"]
        );

        // Once the stamps are over a second old, walks keep what they read until a folder changes
        std::thread::sleep(std::time::Duration::from_millis(1100));
        pages(dir.path()).unwrap();
        write("Work/Projects/database.yaml");
        write("Work/Projects/Kiln.md");
        fs::remove_file(dir.path().join("Notes.md")).unwrap();
        assert_eq!(
            sorted(databases(dir.path()).unwrap()),
            ["Books", "Work/Projects"]
        );
        assert_eq!(
            sorted(pages(dir.path()).unwrap()),
            ["Books/Piranesi.md", "Work/Projects/Kiln.md"]
        );
    }

    #[test]
    fn a_folder_renamed_with_its_files_is_seen_from_their_paths_alone() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("Trips/Untitled")).unwrap();
        fs::write(root.join("Trips/Untitled/database.yaml"), "views: []\n").unwrap();
        fresh::watch_started(root);
        assert_eq!(databases(root).unwrap(), ["Trips/Untitled"]);

        // As `pages::apply` names a rename: the moved files, not the folder that holds the renamed one
        fs::rename(root.join("Trips/Untitled"), root.join("Trips/Japan")).unwrap();
        let moved = [
            "Trips/Untitled/database.yaml".to_string(),
            "Trips/Japan/database.yaml".to_string(),
        ];
        fresh::changed(root, &moved);
        assert_eq!(databases(root).unwrap(), ["Trips/Japan"]);
        fresh::watch_stopped(root);
    }
}
