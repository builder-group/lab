//! When pages were last edited, which an `edited` property shows: when the file was last changed, or the last version
//! that changed it was made where that is earlier, see `edited_at`.
//!
//! Which version changed a file last takes a `git log` of the whole history, half a second in a workspace of three
//! thousand versions, which a view's every read would wait for. So the workspace's times are kept while the app runs,
//! and a version saved since is read alone.

use crate::environment::git;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};

/// When a file that is as its last version has it was last edited, from when that version was made and the file was
/// last changed: the file's own time, which saving the version leaves as it is, unless it is later than the version,
/// as a clone, a checkout or a pull leaves it
pub fn edited_at(version: i64, file: i64) -> i64 {
    return version.min(file);
}

/// When the pages of one folder were last edited
pub struct Edits {
    versions: Arc<HashMap<String, i64>>,
    /// The files changed since their last version
    changed: HashSet<String>,
}

impl Edits {
    /// Without git or versions every time comes from the files
    pub fn read(root: &Path, folder: &str) -> Edits {
        let versions = last_versions(root);
        let changed = if versions.is_empty() {
            HashSet::new()
        } else {
            // The workspace's own folder is no path to ask git about
            let paths = [folder.to_string()];
            git::status_of(root, if folder.is_empty() { &[] } else { &paths })
                .map(|entries| entries.into_iter().map(|e| e.path).collect())
                .unwrap_or_default()
        };
        return Edits { versions, changed };
    }

    /// When the page at `path` was last edited, in seconds since the epoch; `modified` is its file's time, in
    /// nanoseconds
    pub fn at(&self, path: &str, modified: i64) -> i64 {
        let changed = modified / 1_000_000_000;
        return match self.versions.get(path) {
            Some(at) if !self.changed.contains(path) => edited_at(*at, changed),
            _ => changed,
        };
    }
}

/// The times kept of a workspace's files, as of its version `head`
struct Kept {
    head: String,
    times: Arc<HashMap<String, i64>>,
}

static KEPT: LazyLock<Mutex<HashMap<PathBuf, Kept>>> = LazyLock::new(Mutex::default);

/// When the last version that changed each file was made, in seconds since the epoch. Empty without versions, and
/// when git doesn't answer.
fn last_versions(root: &Path) -> Arc<HashMap<String, i64>> {
    let Ok(Some(head)) = git::rev(root, "HEAD") else {
        return Arc::default();
    };
    // Held while git reads, so a page whose views ask at once reads the history once
    let mut all = KEPT.lock().unwrap_or_else(|e| e.into_inner());
    // After another branch or a rewritten history the times kept may be of versions that are gone
    let kept = all.get(root).filter(|kept| {
        return kept.head == head || git::is_ancestor(root, &kept.head, &head).unwrap_or(false);
    });
    let (range, mut times) = match kept {
        Some(kept) if kept.head == head => return kept.times.clone(),
        Some(kept) => (format!("{}..{head}", kept.head), (*kept.times).clone()),
        None => (head.clone(), HashMap::new()),
    };
    let args = [
        "log",
        "-z",
        "--format=%x1e%ct",
        "--name-only",
        "--no-renames",
        "--relative",
        &range,
        "--",
        ".",
    ];
    let Ok(log) = git::run_ok(root, &args) else {
        return Arc::default();
    };
    for version in log.split('\x1e') {
        let mut fields = version.split('\0');
        let Some(at) = fields.next().and_then(|at| at.trim().parse::<i64>().ok()) else {
            continue;
        };
        for file in fields {
            let file = file.trim_start_matches('\n');
            if !file.is_empty() {
                let last = times.entry(file.to_string()).or_insert(at);
                *last = at.max(*last);
            }
        }
    }
    let times = Arc::new(times);
    let kept = Kept {
        head,
        times: times.clone(),
    };
    all.insert(root.to_path_buf(), kept);
    return times;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::environment::git::faults;
    use crate::modules::testing::{save_version, workspace, write_text};

    #[test]
    fn a_page_was_edited_when_its_file_changed_or_by_its_last_version_and_each_version_is_read_once(
    ) {
        let (dir, root) = workspace();
        let write = |path: &str, text: &str| {
            write_text(root.clone(), path.into(), text.into()).unwrap();
        };
        let save = |path: &str| save_version(root.clone(), vec![path.into()], "Save".into());
        // A file's time later than any version's, as a clone leaves it
        let modified = 9_000_000_000_000_000_000;
        let read = |path: &str, at: i64| Edits::read(dir.path(), "Books").at(path, at);
        let at = |path: &str| read(path, modified);
        write("Books/Dune.md", "Sand\n");
        write("Books/Ångström \"x\".md", "Light\n");
        assert_eq!(at("Books/Dune.md"), 9_000_000_000);
        save("Books/Dune.md").unwrap();
        let saved = at("Books/Dune.md");
        assert!(saved < 9_000_000_000);
        assert_eq!(at("Books/Ångström \"x\".md"), 9_000_000_000);
        // Saved a while after it was edited, which is when it was edited still
        assert_eq!(read("Books/Dune.md", 7_000_000_000), 7);

        // A version saved since is read alone, and none again
        save("Books/Ångström \"x\".md").unwrap();
        let runs = faults::count();
        assert!(at("Books/Ångström \"x\".md") < 9_000_000_000);
        assert_eq!(at("Books/Dune.md"), saved);
        let logs: Vec<String> = runs
            .take()
            .into_iter()
            .filter(|run| run.starts_with("log"))
            .collect();
        assert_eq!(logs.len(), 1, "{logs:?}");
        assert!(logs[0].contains(".."), "{logs:?}");

        // Typed in since its version
        write("Books/Dune.md", "Sand and spice\n");
        assert_eq!(at("Books/Dune.md"), 9_000_000_000);

        // Back on a version from before, whose history lost the last one
        save("Books/Dune.md").unwrap();
        assert!(
            git::run(dir.path(), &["reset", "--hard", "HEAD~2"])
                .unwrap()
                .ok
        );
        assert_eq!(at("Books/Ångström \"x\".md"), 9_000_000_000);
        assert_eq!(at("Books/Dune.md"), saved);
    }
}
