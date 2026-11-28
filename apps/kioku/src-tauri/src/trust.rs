//! Tells the person's own edits apart from changes made outside the app.
//!
//! Every write the app makes records the file's blob id as trusted, and stores the blob in git's
//! object database so it can be restored. A file whose content on disk differs from its last
//! version and from its trusted blob was changed by something else: an agent, another editor, a
//! script. Those changes wait for review. The record lives in `.git/kioku/trusted.json`, so it is
//! never committed or synced.

use crate::git::{self, FileState};
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

const DELETED: &str = "deleted";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    /// Made in the app
    You,
    /// Made by anything else while the app was open or closed
    Outside,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub path: String,
    pub state: FileState,
    pub origin: Origin,
    /// Blob spec of the content to compare against, `None` when there was no file before
    pub base: Option<String>,
    /// Blob id of the content on disk now, `None` when the file was deleted
    pub id: Option<String>,
}

fn store_path(root: &Path) -> PathBuf {
    return root.join(".git").join("kioku").join("trusted.json");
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

/// Records the current content of `rels` as made by the person
pub fn trust_current(root: &Path, rels: &[String]) -> Result<(), String> {
    let mut map = load(root);
    for rel in rels {
        let value = if root.join(rel).exists() {
            git::store_file(root, rel)?
        } else {
            DELETED.to_string()
        };
        map.insert(rel.clone(), value);
    }
    return save(root, &map);
}

pub fn changes(root: &Path) -> Result<Vec<Change>, String> {
    let map = load(root);
    let entries = git::status(root)?;
    let present: Vec<String> = entries
        .iter()
        .filter(|e| e.state != FileState::Deleted)
        .map(|e| e.path.clone())
        .collect();
    let hashes = git::hash_files(root, &present)?;
    let mut hash_of = present.into_iter().zip(hashes);

    let mut changes = Vec::new();
    for entry in entries {
        let current = if entry.state == FileState::Deleted {
            DELETED.to_string()
        } else {
            hash_of.next().map(|(_, h)| h).unwrap_or_default()
        };
        let trusted = map.get(&entry.path);
        let origin = if trusted == Some(&current) {
            Origin::You
        } else {
            Origin::Outside
        };
        let head = git::head_blob_id(root, &entry.path).map(|_| format!("HEAD:{}", entry.path));
        let base = match (origin, trusted) {
            (Origin::Outside, Some(t)) if t != DELETED => Some(t.clone()),
            (Origin::Outside, Some(_)) => None,
            _ => head,
        };
        changes.push(Change {
            id: (current != DELETED).then(|| current.clone()),
            path: entry.path,
            state: entry.state,
            origin,
            base,
        });
    }
    return Ok(changes);
}

/// Drops records of files that match their last version, which is then the baseline. Run after every commit
/// and pull, so a record never points at content older than what came from another device.
pub fn prune_clean(root: &Path) -> Result<(), String> {
    let dirty: std::collections::HashSet<String> =
        git::status(root)?.into_iter().map(|e| e.path).collect();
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

/// Puts a file back to its trusted content, or its last version when the app never wrote it, byte for byte
pub fn undo(root: &Path, rel: &str) -> Result<(), String> {
    let map = load(root);
    let restore = match map.get(rel) {
        Some(value) if value == DELETED => None,
        Some(oid) => Some(git::read_blob_bytes(root, oid)?.ok_or_else(|| {
            format!("Can't find your last version of {rel}, so it was left as it is")
        })?),
        None => git::read_blob_bytes(root, &format!("HEAD:{rel}"))?,
    };
    match restore {
        Some(content) => crate::files::write_bytes(root, rel, &content)?,
        None => {
            if root.join(rel).exists() {
                crate::files::remove(root, rel)?;
            }
        }
    }
    return trust_current(root, &[rel.to_string()]);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        git::init_if_needed(dir.path()).unwrap();
        crate::files::write(dir.path(), "Note.md", "one\n").unwrap();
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

        crate::files::write(root, "Note.md", "two\n").unwrap();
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

        crate::files::write(root, "Note.md", "mine\n").unwrap();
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
        crate::files::write_bytes(root, "logo.png", saved).unwrap();
        git::commit(root, &["logo.png".to_string()], "Logo").unwrap();
        crate::files::write_bytes(root, "mine.png", image).unwrap();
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
        git::init_if_needed(&root.join("nested")).unwrap();
        fs::write(root.join("Note.md"), "agent\n").unwrap();

        let paths: Vec<String> = changes(root).unwrap().into_iter().map(|c| c.path).collect();
        assert_eq!(paths, vec!["Note.md".to_string()]);
    }

    #[test]
    fn saving_a_version_leaves_outside_changes_out() {
        let dir = workspace();
        let root = dir.path();

        crate::files::write(root, "Mine.md", "a\n").unwrap();
        trust_current(root, &["Mine.md".to_string()]).unwrap();
        fs::write(root.join("Note.md"), "agent\n").unwrap();

        git::commit(root, &["Mine.md".to_string()], "Add mine").unwrap();

        let left: Vec<String> = changes(root).unwrap().into_iter().map(|c| c.path).collect();
        assert_eq!(left, vec!["Note.md".to_string()]);
    }
}
