//! What changed on disk since the index, the folder walk and the parsed `database.yaml` files last looked, while a
//! watcher follows the workspace.
//!
//! Without a watcher, as in `kioku mcp` and tests, the index and the walk check every file's and folder's stamp
//! before each query, so nothing is missed. With one, `files::watcher` and the app's own writes name the paths that
//! changed, and a query reads only those. `rescan` falls back to the stamps once, for when the watcher lost track
//! of single changes or git changed files in this process.

use crate::environment::workspace;
use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;

// Kept in the workspace's entry of the registry
#[derive(Default)]
struct Fresh(Mutex<State>);

#[derive(Default)]
struct State {
    is_watched: bool,
    pages: Pending,
    folders: Pending,
    schemas: Pending,
}

/// What a reader has to look at again
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Pending {
    /// Everything, by its stamps
    pub all: bool,
    /// Workspace-relative paths of files and folders that changed, a folder's meaning anything below it
    pub paths: HashSet<String>,
}

impl Pending {
    pub fn is_empty(&self) -> bool {
        return !self.all && self.paths.is_empty();
    }
}

/// Which list of changes a reader takes
#[derive(Debug, Clone, Copy)]
pub enum Reader {
    /// The index's pages table
    Pages,
    /// The cached walk of folders, see `index::folders`
    Folders,
    /// The parsed `database.yaml` files, see `database::schema`
    Schemas,
}

fn with_state<T>(root: &Path, work: impl FnOnce(&mut State) -> T) -> T {
    let fresh = workspace::get(root).state::<Fresh>();
    let mut state = fresh.0.lock().unwrap_or_else(|e| e.into_inner());
    return work(&mut state);
}

/// A watcher follows the workspace from now on. Everything is checked by its stamps once, for what changed before.
pub fn watch_started(root: &Path) {
    with_state(root, |state| {
        state.is_watched = true;
        state.pages.all = true;
        state.folders.all = true;
        state.schemas.all = true;
    });
}

/// No watcher follows the workspace any more, so every query checks the stamps again
pub fn watch_stopped(root: &Path) {
    with_state(root, |state| *state = State::default());
}

/// Files or folders changed, by the app or seen by the watcher
pub fn changed<'a>(root: &Path, paths: impl IntoIterator<Item = &'a String>) {
    with_state(root, |state| {
        if !state.is_watched {
            return;
        }
        for path in paths {
            state.pages.paths.insert(path.clone());
            state.folders.paths.insert(path.clone());
            state.schemas.paths.insert(path.clone());
        }
    });
}

/// Anything may have changed: the next query checks every stamp, once
pub fn rescan(root: &Path) {
    with_state(root, |state| {
        if state.is_watched {
            state.pages.all = true;
            state.folders.all = true;
            state.schemas.all = true;
        }
    });
}

/// What `reader` has to look at, emptied for the next time; `None` while no watcher follows the workspace, when the
/// reader checks every stamp
pub fn take(root: &Path, reader: Reader) -> Option<Pending> {
    return with_state(root, |state| {
        if !state.is_watched {
            return None;
        }
        let pending = match reader {
            Reader::Pages => &mut state.pages,
            Reader::Folders => &mut state.folders,
            Reader::Schemas => &mut state.schemas,
        };
        return Some(std::mem::take(pending));
    });
}

/// Whether `reader` has everything to check by its stamps, without taking it
pub fn is_all(root: &Path, reader: Reader) -> bool {
    return with_state(root, |state| match reader {
        Reader::Pages => state.pages.all,
        Reader::Folders => state.folders.all,
        Reader::Schemas => state.schemas.all,
    });
}

/// Puts back what a reader took and couldn't finish
pub fn put_back(root: &Path, reader: Reader, pending: Pending) {
    with_state(root, |state| {
        if !state.is_watched {
            return;
        }
        let into = match reader {
            Reader::Pages => &mut state.pages,
            Reader::Folders => &mut state.folders,
            Reader::Schemas => &mut state.schemas,
        };
        into.all |= pending.all;
        into.paths.extend(pending.paths);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::index::{folders, read, search, Scope};
    use crate::modules::testing::workspace;
    use std::fs;

    fn found(root: &Path, text: &str) -> Vec<String> {
        return read(root, Scope::All, |conn| search(conn, text, 10))
            .unwrap()
            .into_iter()
            .map(|hit| hit.path)
            .collect();
    }

    #[test]
    fn while_watched_reads_only_the_named_files_and_else_every_stamp() {
        let (dir, root) = workspace();
        let root = Path::new(&root);
        watch_started(root);
        assert_eq!(found(root, "felt"), vec!["Journal.md"]);

        // Nothing named it, so no query looks at it
        fs::write(dir.path().join("Quiet.md"), "Unnoticed beans\n").unwrap();
        assert!(found(root, "unnoticed").is_empty());
        assert!(!folders::pages(root).unwrap().contains(&"Quiet.md".into()));
        changed(root, &["Quiet.md".to_string()]);
        assert_eq!(found(root, "unnoticed"), vec!["Quiet.md"]);
        assert!(folders::pages(root).unwrap().contains(&"Quiet.md".into()));

        // A folder named means everything below it
        fs::remove_dir_all(dir.path().join("Goals")).unwrap();
        changed(root, &["Goals".to_string()]);
        assert!(found(root, "term").iter().all(|p| !p.starts_with("Goals/")));
        assert!(folders::databases(root).unwrap() == vec!["Pillars".to_string()]);

        fs::write(dir.path().join("Later.md"), "Rescanned peas\n").unwrap();
        rescan(root);
        assert_eq!(found(root, "rescanned"), vec!["Later.md"]);

        // Without a watcher every query checks the stamps
        watch_stopped(root);
        fs::write(dir.path().join("Stamped.md"), "Stamped leeks\n").unwrap();
        assert_eq!(found(root, "stamped"), vec!["Stamped.md"]);
    }
}
