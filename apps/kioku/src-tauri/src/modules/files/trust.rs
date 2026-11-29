//! Tells the person's own edits apart from changes made outside the app.
//!
//! Every write the app makes records the file's blob id as trusted, and stores the blob in git's
//! object database so it can be restored. A file whose content on disk differs from its last
//! version and from its trusted blob was changed by something else: an agent, another editor, a
//! script. Those changes wait for review. The record is `trusted.json` in the workspace's local folder
//! (`Workspace::local_dir`), so it is never committed or synced.
//!
//! No write records a file with an outside change as the person's or an agent's, since that would make
//! the change theirs without review. `pages::apply` refuses such writes, or, for link rewrites after a
//! rename, writes them but leaves them for review.
//!
//! The record changes only under the workspace's lock, `environment::workspace::locked`, which the app
//! and `kioku mcp` share. Functions here that take it say so; the rest are for a caller holding it.

use crate::environment::workspace::{self, locked};
use crate::modules::history::git::{self, FileState};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

const DELETED: &str = "deleted";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    /// Made in the app
    You,
    /// Made by anything else while the app was open or closed
    Outside,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub path: String,
    pub state: FileState,
    pub origin: Origin,
    /// Blob spec of the content to compare against, `None` when there was no file before
    pub base: Option<String>,
    /// Blob id of the content on disk now, `None` when the file was deleted
    pub id: Option<String>,
    /// Blob id in the last version, for `recheck_outside`
    #[serde(skip)]
    head: Option<String>,
}

impl Change {
    /// Blob id of the file in the last version, `None` for a file added since
    pub fn head(&self) -> Option<&str> {
        return self.head.as_deref();
    }
}

fn store_path(root: &Path) -> PathBuf {
    return workspace::local_dir(root).join("trusted.json");
}

fn load(root: &Path) -> BTreeMap<String, String> {
    return fs::read_to_string(store_path(root))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
}

fn save(root: &Path, map: &BTreeMap<String, String>) -> Result<(), String> {
    let path = store_path(root);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    // Write then rename, so a crash or the changes poll never sees half a record
    let step = path.with_extension("json.tmp");
    fs::write(&step, json).map_err(|e| e.to_string())?;
    return fs::rename(&step, &path).map_err(|e| e.to_string());
}

/// Records the current content of `rels` as made by the person, taking the lock, for tests
#[cfg(test)]
pub fn trust_current(root: &Path, rels: &[String]) -> Result<(), String> {
    return locked(root, || record(root, rels));
}

/// `trust_current` for a caller that holds the lock already
pub fn record(root: &Path, rels: &[String]) -> Result<(), String> {
    let mut map = load(root);
    let (present, deleted): (Vec<String>, Vec<String>) = rels
        .iter()
        .cloned()
        .partition(|rel| root.join(rel).exists());
    let ids = git::store_files(root, &present)?;
    if ids.len() != present.len() {
        return Err("git didn't store every file".to_string());
    }
    map.extend(present.into_iter().zip(ids));
    map.extend(deleted.into_iter().map(|rel| (rel, DELETED.to_string())));
    return save(root, &map);
}

/// Records outside changes the person reviewed as theirs: each path whose content is still the blob id
/// they reviewed, `None` for a deletion. Returns the paths that changed since, which stay for review.
pub fn trust_reviewed(
    root: &Path,
    reviewed: &[(String, Option<String>)],
) -> Result<Vec<String>, String> {
    return locked(root, || trust_reviewed_locked(root, reviewed));
}

fn trust_reviewed_locked(
    root: &Path,
    reviewed: &[(String, Option<String>)],
) -> Result<Vec<String>, String> {
    let mut map = load(root);
    let mut present = Vec::new();
    for (rel, _) in reviewed {
        if crate::modules::files::resolve(root, rel)?.is_file() {
            present.push(rel.clone());
        }
    }
    // Stored, so Undo of a later outside change can bring this content back. In one git call per 500, since "Start
    // versions" keeps every file of a folder.
    let ids = git::store_files(root, &present)?;
    if ids.len() != present.len() {
        return Err("git didn't store every file".to_string());
    }
    let stored: HashMap<String, String> = present.into_iter().zip(ids).collect();
    let mut skipped = Vec::new();
    for (rel, id) in reviewed {
        let current = stored.get(rel).cloned();
        if current != *id {
            skipped.push(rel.clone());
            continue;
        }
        map.insert(
            rel.clone(),
            id.clone().unwrap_or_else(|| DELETED.to_string()),
        );
    }
    save(root, &map)?;
    return Ok(skipped);
}

/// Records `id`, a stored blob, as the person's text of `rel`: the part of an outside change they kept, while the
/// rest waits for review against it. The caller holds the lock.
pub fn trust_blob_locked(root: &Path, rel: &str, id: &str) -> Result<(), String> {
    let mut map = load(root);
    map.insert(rel.to_string(), id.to_string());
    return save(root, &map);
}

/// The blob spec the change of `rel` is against, as `changes` gives it: the person's own last text for an outside
/// change, else the last version. `None` when an outside change brought back a file the person deleted.
pub fn base_of(root: &Path, rel: &str, origin: Origin) -> Option<String> {
    return match (origin, load(root).get(rel)) {
        (Origin::Outside, Some(trusted)) if trusted != DELETED => Some(trusted.clone()),
        (Origin::Outside, Some(_)) => None,
        _ => Some(format!("HEAD:{rel}")),
    };
}

/// Whether `rel` has a change made outside the app waiting for review
pub fn has_outside_change(root: &Path, rel: &str) -> Result<bool, String> {
    let current = if root.join(rel).is_file() {
        git::hash_files(root, &[rel.to_string()])?
            .pop()
            .unwrap_or_default()
    } else {
        DELETED.to_string()
    };
    if load(root).get(rel) == Some(&current) {
        return Ok(false);
    }
    // Not the person's, so it is an outside change when git sees a change at all: not ignored, not as last saved
    return Ok(!git::status_of(root, &[rel.to_string()])?.is_empty());
}

/// Files that differ from the last version, and whether each is the person's. Safe to run without the
/// app's lock, followed by `recheck_outside` under it.
pub fn changes(root: &Path) -> Result<Vec<Change>, String> {
    let map = load(root);
    let entries = git::status(root)?;
    if entries.is_empty() {
        return Ok(Vec::new());
    }
    let present: Vec<String> = entries
        .iter()
        .filter(|e| e.state != FileState::Deleted)
        .map(|e| e.path.clone())
        .collect();
    let hashes = git::hash_files(root, &present)?;
    let mut hash_of: HashMap<String, String> = present.into_iter().zip(hashes).collect();
    // One `ls-tree` for every file, instead of one `rev-parse` each
    let mut head = git::head_blob_ids(root)?;

    let changes = entries
        .into_iter()
        .map(|entry| {
            let current = if entry.state == FileState::Deleted {
                DELETED.to_string()
            } else {
                hash_of.remove(&entry.path).unwrap_or_default()
            };
            let trusted = map.get(&entry.path);
            let head = head.remove(&entry.path);
            return classify(entry.path, entry.state, current, trusted, head);
        })
        .collect();
    return Ok(changes);
}

fn classify(
    path: String,
    state: FileState,
    current: String,
    trusted: Option<&String>,
    head: Option<String>,
) -> Change {
    let origin = if trusted == Some(&current) {
        Origin::You
    } else {
        Origin::Outside
    };
    let base = match (origin, trusted) {
        (Origin::Outside, Some(t)) if t != DELETED => Some(t.clone()),
        (Origin::Outside, Some(_)) => None,
        _ => head.as_ref().map(|_| format!("HEAD:{path}")),
    };
    return Change {
        id: (current != DELETED).then(|| current.clone()),
        path,
        state,
        origin,
        base,
        head,
    };
}

/// Checks the outside changes in `list` again against the files and trust record as they are now. `changes`
/// runs without the app's lock, so an app write landing during it can look like an outside change; this
/// runs under the lock and only rehashes those files.
pub fn recheck_outside(root: &Path, list: Vec<Change>) -> Result<Vec<Change>, String> {
    return locked(root, || recheck_outside_locked(root, list));
}

fn recheck_outside_locked(root: &Path, list: Vec<Change>) -> Result<Vec<Change>, String> {
    let map = load(root);
    let present: Vec<String> = list
        .iter()
        .filter(|c| c.origin == Origin::Outside && root.join(&c.path).is_file())
        .map(|c| c.path.clone())
        .collect();
    let hashes = git::hash_files(root, &present)?;
    let mut hash_of: HashMap<String, String> = present.into_iter().zip(hashes).collect();
    let checked = list
        .into_iter()
        .filter_map(|change| {
            if change.origin != Origin::Outside {
                return Some(change);
            }
            let current = hash_of
                .remove(&change.path)
                .unwrap_or_else(|| DELETED.to_string());
            if Some(&current) == change.head.as_ref()
                || (current == DELETED && change.head.is_none())
            {
                return None;
            }
            let state = match (current == DELETED, change.head.is_some()) {
                (true, _) => FileState::Deleted,
                (false, true) => FileState::Modified,
                (false, false) => FileState::Added,
            };
            let trusted = map.get(&change.path);
            return Some(classify(change.path, state, current, trusted, change.head));
        })
        .collect();
    return Ok(checked);
}

/// Drops records of files that match their last version, which is then the baseline. Run after every commit
/// and pull, so a record never points at content older than what came from another device.
#[cfg(test)]
pub fn prune_clean(root: &Path) -> Result<(), String> {
    let dirty: std::collections::HashSet<String> =
        git::status(root)?.into_iter().map(|e| e.path).collect();
    return locked(root, || retain(root, &dirty));
}

/// `prune_clean` for a caller that holds the lock
pub fn prune_clean_locked(root: &Path) -> Result<(), String> {
    let dirty: std::collections::HashSet<String> =
        git::status(root)?.into_iter().map(|e| e.path).collect();
    return retain(root, &dirty);
}

fn retain(root: &Path, dirty: &std::collections::HashSet<String>) -> Result<(), String> {
    let mut map = load(root);
    let before = map.len();
    map.retain(|path, _| dirty.contains(path));
    if map.len() != before {
        save(root, &map)?;
    }
    return Ok(());
}

/// Paths among `paths` whose content on disk is still the person's own, so a save never commits an edit
/// that arrived after the change list was read
pub fn still_yours(root: &Path, paths: &[String]) -> Result<Vec<String>, String> {
    let yours: std::collections::HashSet<String> = changes(root)?
        .into_iter()
        .filter(|c| c.origin == Origin::You)
        .map(|c| c.path)
        .collect();
    return Ok(paths
        .iter()
        .filter(|p| yours.contains(*p))
        .cloned()
        .collect());
}

/// Puts a file back to its trusted content, or its last version when the app never wrote it, byte for byte. Taking
/// the lock, for tests; the app reverts through `pages::apply`.
#[cfg(test)]
pub fn undo(root: &Path, rel: &str) -> Result<(), String> {
    return locked(root, || undo_locked(root, rel));
}

/// `undo` for a caller that holds the lock
pub fn undo_locked(root: &Path, rel: &str) -> Result<(), String> {
    let map = load(root);
    let restore = match map.get(rel) {
        Some(value) if value == DELETED => None,
        Some(oid) => Some(git::read_blob_bytes(root, oid)?.ok_or_else(|| {
            format!("Can't find your last version of {rel}, so it was left as it is")
        })?),
        None => git::read_blob_bytes(root, &format!("HEAD:{rel}"))?,
    };
    match restore {
        Some(content) => crate::modules::files::write_bytes(root, rel, &content)?,
        None => {
            if root.join(rel).exists() {
                crate::modules::files::remove(root, rel)?;
            }
        }
    }
    return record(root, &[rel.to_string()]);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        git::init_if_needed(dir.path()).unwrap();
        crate::modules::files::write(dir.path(), "Note.md", "one\n").unwrap();
        trust_current(dir.path(), &["Note.md".to_string()]).unwrap();
        git::commit(dir.path(), &["Note.md".to_string()], "Start").unwrap();
        return dir;
    }

    fn origin_of(root: &Path, rel: &str) -> Option<Origin> {
        return changes(root)
            .unwrap()
            .into_iter()
            .find(|c| c.path == rel)
            .map(|c| c.origin);
    }

    #[test]
    fn app_writes_are_yours_and_other_writes_are_outside() {
        let dir = workspace();
        let root = dir.path();

        crate::modules::files::write(root, "Note.md", "two\n").unwrap();
        trust_current(root, &["Note.md".to_string()]).unwrap();
        assert_eq!(origin_of(root, "Note.md"), Some(Origin::You));

        fs::write(root.join("Note.md"), "three\n").unwrap();
        assert_eq!(origin_of(root, "Note.md"), Some(Origin::Outside));

        fs::write(root.join("Agent.md"), "hi\n").unwrap();
        assert_eq!(origin_of(root, "Agent.md"), Some(Origin::Outside));
    }

    #[test]
    fn undo_restores_your_last_edit_not_the_last_version() {
        let dir = workspace();
        let root = dir.path();

        crate::modules::files::write(root, "Note.md", "mine\n").unwrap();
        trust_current(root, &["Note.md".to_string()]).unwrap();
        fs::write(root.join("Note.md"), "agent\n").unwrap();
        fs::write(root.join("New.md"), "agent\n").unwrap();

        undo(root, "Note.md").unwrap();
        undo(root, "New.md").unwrap();

        assert_eq!(fs::read_to_string(root.join("Note.md")).unwrap(), "mine\n");
        assert!(!root.join("New.md").exists());
        assert_eq!(origin_of(root, "Note.md"), Some(Origin::You));
    }

    #[test]
    fn undo_restores_files_that_are_not_text_byte_for_byte() {
        let dir = workspace();
        let root = dir.path();
        let image: &[u8] = &[
            0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x80,
        ];
        let saved: &[u8] = &[0x89, b'P', b'N', b'G', 0x00, 0xc3, 0x28, 0xa0, 0xa1];
        crate::modules::files::write_bytes(root, "logo.png", saved).unwrap();
        git::commit(root, &["logo.png".to_string()], "Logo").unwrap();
        crate::modules::files::write_bytes(root, "mine.png", image).unwrap();
        trust_current(root, &["mine.png".to_string()]).unwrap();
        fs::write(root.join("logo.png"), "agent\n").unwrap();
        fs::write(root.join("mine.png"), "agent\n").unwrap();

        // From the last version, and from the person's own last write
        undo(root, "logo.png").unwrap();
        undo(root, "mine.png").unwrap();

        assert_eq!(fs::read(root.join("logo.png")).unwrap(), saved);
        assert_eq!(fs::read(root.join("mine.png")).unwrap(), image);
    }

    #[test]
    fn keeping_reviewed_changes_skips_files_that_changed_since() {
        let dir = workspace();
        let root = dir.path();
        fs::write(root.join("Note.md"), "agent\n").unwrap();
        fs::write(root.join("Other.md"), "agent\n").unwrap();
        let id_of = |rel: &str| {
            return changes(root)
                .unwrap()
                .into_iter()
                .find(|c| c.path == rel)
                .and_then(|c| c.id);
        };
        let reviewed = vec![
            ("Note.md".to_string(), id_of("Note.md")),
            ("Other.md".to_string(), id_of("Other.md")),
        ];
        // The agent writes again after the person read the diff
        fs::write(root.join("Other.md"), "agent again\n").unwrap();

        let skipped = trust_reviewed(root, &reviewed).unwrap();

        assert_eq!(skipped, vec!["Other.md".to_string()]);
        assert_eq!(origin_of(root, "Note.md"), Some(Origin::You));
        assert_eq!(origin_of(root, "Other.md"), Some(Origin::Outside));
    }

    #[test]
    fn a_recheck_clears_app_writes_that_landed_meanwhile() {
        let dir = workspace();
        let root = dir.path();
        fs::write(root.join("Note.md"), "two\n").unwrap();
        let list = changes(root).unwrap();
        assert_eq!(list[0].origin, Origin::Outside);
        // The app writes and records the file between the poll's read and its recheck
        crate::modules::files::write(root, "Note.md", "three\n").unwrap();
        trust_current(root, &["Note.md".to_string()]).unwrap();

        let checked = recheck_outside(root, list).unwrap();

        assert_eq!(checked[0].origin, Origin::You);
        assert_eq!(checked[0].base.as_deref(), Some("HEAD:Note.md"));
    }

    #[test]
    fn outside_changes_are_found_but_ignored_and_saved_files_are_not() {
        let dir = workspace();
        let root = dir.path();
        crate::modules::files::write(root, ".gitignore", "Private/\n").unwrap();
        trust_current(root, &[".gitignore".to_string()]).unwrap();
        fs::create_dir(root.join("Private")).unwrap();
        fs::write(root.join("Private/Diary.md"), "secret\n").unwrap();
        assert!(!has_outside_change(root, "Note.md").unwrap());
        assert!(!has_outside_change(root, "Private/Diary.md").unwrap());
        assert!(!has_outside_change(root, "New.md").unwrap());

        fs::write(root.join("Note.md"), "agent\n").unwrap();
        assert!(has_outside_change(root, "Note.md").unwrap());
        trust_current(root, &["Note.md".to_string()]).unwrap();
        assert!(!has_outside_change(root, "Note.md").unwrap());
    }

    #[test]
    fn a_pull_resets_the_baseline_to_the_new_version() {
        let dir = workspace();
        let root = dir.path();

        // Another device's version lands as a commit, as after a pull
        fs::write(root.join("Note.md"), "remote\n").unwrap();
        git::run_ok(
            root,
            &[
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-qam",
                "Remote",
            ],
        )
        .unwrap();
        prune_clean(root).unwrap();

        fs::write(root.join("Note.md"), "agent\n").unwrap();
        undo(root, "Note.md").unwrap();
        assert_eq!(
            fs::read_to_string(root.join("Note.md")).unwrap(),
            "remote\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_and_nested_repositories_stay_out_of_changes() {
        let dir = workspace();
        let root = dir.path();
        std::os::unix::fs::symlink(".", root.join("loop")).unwrap();
        fs::create_dir(root.join("nested")).unwrap();
        git::run_ok(&root.join("nested"), &["init", "-q"]).unwrap();
        fs::write(root.join("Note.md"), "agent\n").unwrap();

        let paths: Vec<String> = changes(root).unwrap().into_iter().map(|c| c.path).collect();
        assert_eq!(paths, vec!["Note.md".to_string()]);
    }

    /// `cargo test --release -- --ignored --nocapture changes_of_many_files`
    #[test]
    #[ignore]
    fn changes_of_many_files_stay_fast() {
        let dir = workspace();
        let root = dir.path();
        let paths: Vec<String> = (0..2000).map(|i| format!("Notes/Page {i}.md")).collect();
        for path in &paths {
            crate::modules::files::write(root, path, "first\n").unwrap();
        }
        trust_current(root, &paths).unwrap();
        git::commit(root, &paths, "Many").unwrap();
        for path in &paths {
            fs::write(root.join(path), "changed outside\n").unwrap();
        }

        let start = std::time::Instant::now();
        let list = changes(root).unwrap();
        let elapsed = start.elapsed();

        // The part the app's poll runs under its lock
        let start = std::time::Instant::now();
        let checked = recheck_outside(root, list).unwrap();
        let locked = start.elapsed();

        println!(
            "changes of {} files: {elapsed:?}, recheck under the lock: {locked:?}",
            checked.len()
        );
        assert_eq!(checked.len(), 2000);
        assert!(elapsed.as_secs_f64() < 2.0, "{elapsed:?}");
    }

    #[test]
    fn saving_a_version_leaves_outside_changes_out() {
        let dir = workspace();
        let root = dir.path();

        crate::modules::files::write(root, "Mine.md", "a\n").unwrap();
        trust_current(root, &["Mine.md".to_string()]).unwrap();
        fs::write(root.join("Note.md"), "agent\n").unwrap();

        git::commit(root, &["Mine.md".to_string()], "Add mine").unwrap();

        let left: Vec<String> = changes(root).unwrap().into_iter().map(|c| c.path).collect();
        assert_eq!(left, vec!["Note.md".to_string()]);
    }
}
