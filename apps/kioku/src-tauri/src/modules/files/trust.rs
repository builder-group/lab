//! Tells the person's own edits apart from changes made outside the app.
//!
//! Every write the app makes records the file's blob id as trusted, and stores the blob in git's
//! object database so it can be restored. A file whose content on disk differs from its last
//! version and from its trusted blob was changed by something else: another editor, a script, a cloud folder, an
//! agent writing files directly. Kioku can't tell which, so `agent_edits::credit_outside` credits such a change to
//! "Outside Kioku" as soon as it sees it, from what Kioku last knew of the file (`Outside`), and records the file as
//! trusted, so the change waits in Changes as an agent's does. The record is `trusted.json` in the workspace's local
//! folder (`Workspace::local_dir`), so it is never committed or synced, and `environment::keep` keeps the blobs it names.
//!
//! A file the person or an agent deleted keeps what was deleted, `deleted:<blob>`, so Changes lists the deletion
//! and Revert brings the file back as it was, also one never in a version. When what was deleted was a change not
//! recorded yet, the entry also keeps the entry before it, `deleted:<blob>:<entry before>`, empty for none. Plain
//! `deleted` keeps nothing. A deletion of a file the last version doesn't have is `deleted-new:<blob>`, in the same
//! form: no version can hold it, so versions and syncs keep it, and it stays in Changes, Trash and Undo until the
//! person brings the file back or lets it go with Delete forever (`forget_new_deletions`).
//!
//! The record changes only under the workspace's lock, `environment::workspace::locked`, which the app
//! and `kioku mcp` share. Functions here that take it say so; the rest are for a caller holding it.

use crate::environment::git::{self, FileState};
use crate::environment::keep;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::Path;

const RECORD: &str = "trusted";
/// Larger files are hashed by git rather than read into memory, see `outside_changes`
const IN_PROCESS_BYTES: u64 = 8 * 1024 * 1024;
const DELETED: &str = "deleted";
/// How a deletion's entry starts: of a file in the last version, or of one no version has, which only the entry keeps
const DELETED_IN_VERSION: &str = "deleted:";
const DELETED_NEW: &str = "deleted-new:";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    /// Made in the app
    You,
    /// Made by anything else while the app was open or closed, and not credited yet, see `outside_in`
    Outside,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub path: String,
    pub state: FileState,
    /// Whose it is. The window gets changes once outside ones are credited, and reads authors from the credits.
    #[serde(skip)]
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

    /// Whether a version can hold this change: not a deletion of a file that was never in one, which only the record
    /// knows of
    pub fn is_in_git(&self) -> bool {
        return self.state != FileState::Deleted || self.head.is_some();
    }
}

fn is_deleted(entry: &str) -> bool {
    return entry == DELETED || entry.starts_with(DELETED_IN_VERSION) || is_new_deletion(entry);
}

/// Whether `entry` is a deletion of a file no version has, which only the entry keeps
fn is_new_deletion(entry: &str) -> bool {
    return entry.starts_with(DELETED_NEW);
}

/// What a deletion's entry keeps: the blob that was deleted, and the entry before it when that blob was an outside
/// change
fn kept(entry: &str) -> Option<(&str, Option<&str>)> {
    let rest = entry
        .strip_prefix(DELETED_IN_VERSION)
        .or_else(|| entry.strip_prefix(DELETED_NEW))?;
    return Some(match rest.split_once(':') {
        Some((blob, before)) => (blob, Some(before)),
        None => (rest, None),
    });
}

/// The blob ids an entry names, for `environment::keep`
fn blobs_of(entry: &str, out: &mut BTreeSet<String>) {
    if !is_deleted(entry) {
        out.insert(entry.to_string());
        return;
    }
    if let Some((blob, before)) = kept(entry) {
        out.insert(blob.to_string());
        if let Some(before) = before.filter(|b| !b.is_empty()) {
            blobs_of(before, out);
        }
    }
}

/// Whether `current`, a blob id or `None` for no file, is the person's own by their entry
fn is_yours(entry: Option<&String>, current: Option<&str>) -> bool {
    return match (entry, current) {
        (Some(entry), Some(current)) => entry == current,
        (Some(entry), None) => is_deleted(entry),
        (None, _) => false,
    };
}

fn load(root: &Path) -> Result<BTreeMap<String, String>, String> {
    return keep::read(root, RECORD);
}

fn save(root: &Path, map: &BTreeMap<String, String>) -> Result<(), String> {
    let mut blobs = BTreeSet::new();
    for entry in map.values() {
        blobs_of(entry, &mut blobs);
    }
    return keep::write(root, RECORD, map, blobs);
}

/// Records the current content of `rels` as made by the person, taking the lock, for tests
#[cfg(test)]
pub fn trust_current(root: &Path, rels: &[String]) -> Result<(), String> {
    return crate::environment::workspace::locked(root, || record(root, rels));
}

/// `trust_current` for a caller that holds the lock already. A file that is gone is recorded as deleted, keeping
/// nothing; `record_deleted` keeps what was deleted.
pub fn record(root: &Path, rels: &[String]) -> Result<(), String> {
    let mut map = load(root)?;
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

/// Records files the app just wrote as made by the person, by the bytes it wrote. Another app can write a file
/// between the app's write and this record, and that write stays an outside change; reading the file back would
/// record it as the person's. In one git call per 500 files: a file still as written is stored from disk, any other
/// from its bytes. The caller holds the lock.
pub fn record_written(root: &Path, written: &[(String, &[u8])]) -> Result<(), String> {
    let mut map = load(root)?;
    let present: Vec<String> = written
        .iter()
        .filter(|(rel, _)| root.join(rel).is_file())
        .map(|(rel, _)| rel.clone())
        .collect();
    let ids = git::store_files(root, &present)?;
    if ids.len() != present.len() {
        return Err("git didn't store every file".to_string());
    }
    let on_disk: HashMap<String, String> = present.into_iter().zip(ids).collect();
    for (rel, bytes) in written {
        let id = match on_disk.get(rel) {
            Some(id) if *id == crate::modules::files::blob_id(bytes) => id.clone(),
            // Changed or gone since it was written, or filtered by `.gitattributes`, which `--path` applies too
            _ => git::store_bytes_at(root, rel, bytes)?,
        };
        map.insert(rel.clone(), id);
    }
    return save(root, &map);
}

/// Records files just deleted, each with the blob it was, stored. Each keeps that blob, and a file whose blob was
/// an outside change also the entry before it. A file the last version doesn't have gets a `deleted-new:` entry,
/// which versions and syncs keep. The caller holds the lock.
pub fn record_deleted(root: &Path, deleted: &[(String, String)]) -> Result<(), String> {
    let mut map = load(root)?;
    let head = if deleted.is_empty() {
        HashMap::new()
    } else {
        git::head_blob_ids(root)?
    };
    for (rel, blob) in deleted {
        let before = map.get(rel).cloned();
        let is_yours = match &before {
            Some(entry) => entry == blob,
            // Never written by Kioku, so the person's when it is the last version
            None => head.get(rel) == Some(blob),
        };
        let kind = if head.contains_key(rel) {
            DELETED_IN_VERSION
        } else {
            DELETED_NEW
        };
        let entry = if is_yours {
            format!("{kind}{blob}")
        } else {
            format!("{kind}{blob}:{}", before.unwrap_or_default())
        };
        map.insert(rel.clone(), entry);
    }
    return save(root, &map);
}

/// Records files by blob ids already stored, such as outside changes once credited. The caller holds the lock.
pub fn record_ids(root: &Path, ids: &[(String, String)]) -> Result<(), String> {
    if ids.is_empty() {
        return Ok(());
    }
    let mut map = load(root)?;
    map.extend(ids.iter().cloned());
    return save(root, &map);
}

/// The blob spec a change is against: for an outside change the person's own last text, `None` when they had
/// deleted the file; for a deletion of the person's what it deleted, when the entry keeps it; else the last
/// version, `None` when `in_head` says it has no such file
fn base(
    path: &str,
    origin: Origin,
    entry: Option<&String>,
    is_gone: bool,
    in_head: bool,
) -> Option<String> {
    let entry = entry.map(String::as_str);
    if origin == Origin::Outside {
        if let Some(entry) = entry {
            return (!is_deleted(entry)).then(|| entry.to_string());
        }
    }
    if let Some((blob, _)) = entry.filter(|_| is_gone).and_then(kept) {
        return Some(blob.to_string());
    }
    return in_head.then(|| format!("HEAD:{path}"));
}

/// The blob spec the change of `rel` is against, as `changes` gives it
pub fn base_of(root: &Path, rel: &str, origin: Origin) -> Result<Option<String>, String> {
    let map = load(root)?;
    let is_gone = !root.join(rel).exists();
    // A spec of a file that isn't in the last version reads as no text
    return Ok(base(rel, origin, map.get(rel), is_gone, true));
}

/// The blob id of the file at `rel` when it is still `entry`, the record's, worked out without git; `None` when it is
/// another, too big to read, or not a file. Equal to git's id, which applies `.gitattributes` filters, since the
/// record took git's id of what the app wrote.
fn as_written(root: &Path, rel: &str, entry: Option<&String>) -> Option<String> {
    let entry = entry.filter(|e| !is_deleted(e))?;
    let path = root.join(rel);
    let is_small = path
        .metadata()
        .is_ok_and(|m| m.is_file() && m.len() <= IN_PROCESS_BYTES);
    let id = is_small
        .then(|| std::fs::read(&path).ok())
        .flatten()
        .map(|bytes| crate::modules::files::blob_id(&bytes))?;
    return (id == *entry).then_some(id);
}

/// A change made outside Kioku that isn't credited yet, with what Kioku last knew of its file, which the credit's
/// `before` starts from
#[derive(Debug, Clone, PartialEq)]
pub struct Outside {
    pub path: String,
    /// The blob Kioku last wrote, or the last version's for a file it never wrote, `None` when there was no file
    pub known: Option<String>,
}

/// What Kioku last knew of a file: its entry's blob, no file after a deletion, else the last version's, `head`
fn known(entry: Option<&String>, head: Option<String>) -> Option<String> {
    return match entry {
        Some(entry) if is_deleted(entry) => None,
        Some(entry) => Some(entry.clone()),
        None => head,
    };
}

/// The outside changes among `rels` not credited yet. A file still as the app wrote it is told without git, as each
/// save asks; the rest take one `git status` and one hash for all of them, since a rename across a database's rows
/// asks about thousands.
pub fn outside_changes(root: &Path, rels: &[String]) -> Result<Vec<Outside>, String> {
    let map = load(root)?;
    let unsure: Vec<String> = rels
        .iter()
        .filter(|rel| as_written(root, rel, map.get(*rel)).is_none())
        .cloned()
        .collect();
    if unsure.is_empty() {
        return Ok(Vec::new());
    }
    // What git lists is changed at all: not ignored, not as last saved
    let listed = git::status_of(root, &unsure)?;
    let present: Vec<String> = listed
        .iter()
        .filter(|e| root.join(&e.path).is_file())
        .map(|e| e.path.clone())
        .collect();
    let hashes = git::hash_files(root, &present)?;
    let hash_of: HashMap<String, String> = present.into_iter().zip(hashes).collect();
    let mut found = Vec::new();
    for entry in listed {
        let trusted = map.get(&entry.path);
        let current = hash_of.get(&entry.path).map(String::as_str);
        let is_last_version = current.is_some() && current == entry.head.as_deref();
        if is_yours(trusted, current) || is_last_version {
            continue;
        }
        found.push(Outside {
            known: known(trusted, entry.head),
            path: entry.path,
        });
    }
    return Ok(found);
}

/// The outside changes of `list`, each with what Kioku last knew of its file, for `agent_edits::credit_outside`. Their
/// entries in `list` become what they are once credited: the person's, against the last version, or against what
/// the deletion keeps.
pub fn outside_in(root: &Path, list: &mut [Change]) -> Result<Vec<Outside>, String> {
    if list.iter().all(|c| c.origin != Origin::Outside) {
        return Ok(Vec::new());
    }
    let map = load(root)?;
    let mut found = Vec::new();
    for change in list.iter_mut().filter(|c| c.origin == Origin::Outside) {
        let known = known(map.get(&change.path), change.head.clone());
        change.origin = Origin::You;
        change.base = match (&change.id, &known) {
            (None, Some(known)) => Some(known.clone()),
            _ => change
                .head
                .is_some()
                .then(|| format!("HEAD:{}", change.path)),
        };
        found.push(Outside {
            path: change.path.clone(),
            known,
        });
    }
    return Ok(found);
}

/// Files that differ from the last version, and whether each is the person's, with the deletions the record keeps
/// of files that were never in a version. Safe to run without the app's lock, followed by `recheck_outside` under
/// it.
pub fn changes(root: &Path) -> Result<Vec<Change>, String> {
    // A file `status` lists can be renamed or deleted before it is hashed, such as a page renamed as its title is
    // left, which fails the hash; the list is then read again from the start
    let mut tries = 1;
    loop {
        match changes_listed(root) {
            Err(Listing::Moved) if tries < CHANGES_TRIES => tries += 1,
            Err(Listing::Moved) => {
                return Err("Files kept moving while the changes were read".into())
            }
            Err(Listing::Failed(error)) => return Err(error),
            Ok(changes) => return Ok(changes),
        }
    }
}

// Reading the changes again a few times at most while files move under it
const CHANGES_TRIES: usize = 3;

enum Listing {
    /// A file `status` listed was gone before it was hashed
    Moved,
    Failed(String),
}

impl From<String> for Listing {
    fn from(error: String) -> Self {
        return Listing::Failed(error);
    }
}

fn changes_listed(root: &Path) -> Result<Vec<Change>, Listing> {
    let map = load(root)?;
    let entries = git::status(root)?;
    let kept = kept_deletions(root, &map, &entries);
    if entries.is_empty() {
        return Ok(kept);
    }
    // A file still as the app wrote it is told without git, as most changed files are while the person types; git's
    // own id, which applies `.gitattributes` filters, decides the rest
    let mut hash_of: HashMap<String, String> = HashMap::new();
    let mut unknown = Vec::new();
    for entry in entries.iter().filter(|e| e.state != FileState::Deleted) {
        match as_written(root, &entry.path, map.get(&entry.path)) {
            Some(id) => {
                hash_of.insert(entry.path.clone(), id);
            }
            None => unknown.push(entry.path.clone()),
        }
    }
    let hashes = git::hash_files(root, &unknown).map_err(|error| {
        let is_moved = unknown.iter().any(|path| !root.join(path).is_file());
        return if is_moved {
            Listing::Moved
        } else {
            Listing::Failed(error)
        };
    })?;
    hash_of.extend(unknown.into_iter().zip(hashes));

    let mut changes: Vec<Change> = entries
        .into_iter()
        .map(|entry| {
            let current = (entry.state != FileState::Deleted)
                .then(|| hash_of.remove(&entry.path).unwrap_or_default());
            let trusted = map.get(&entry.path);
            return classify(entry.path, entry.state, current, trusted, entry.head);
        })
        // A file as the last version has it is no change, also where git's index is behind the version, as when
        // another git held the index while a version was saved
        .filter(|change| change.id.is_none() || change.id != change.head)
        .collect();
    changes.extend(kept);
    return Ok(changes);
}

/// Deletions the record keeps of files git doesn't list, which were never in a version
fn kept_deletions(
    root: &Path,
    map: &BTreeMap<String, String>,
    listed: &[git::StatusEntry],
) -> Vec<Change> {
    let listed: HashSet<&str> = listed.iter().map(|e| e.path.as_str()).collect();
    return map
        .iter()
        .filter(|(path, _)| !listed.contains(path.as_str()) && is_gone(root, path))
        .filter_map(|(path, entry)| {
            let (blob, _) = kept(entry)?;
            return Some(Change {
                path: path.clone(),
                state: FileState::Deleted,
                origin: Origin::You,
                base: Some(blob.to_string()),
                id: None,
                head: None,
            });
        })
        .collect();
}

/// Paths with a change not in a version yet, as `changes` lists them, without telling whose
pub fn changed_paths(root: &Path) -> Result<HashSet<String>, String> {
    let map = load(root)?;
    let entries = git::status(root)?;
    let kept = kept_deletions(root, &map, &entries);
    return Ok(entries
        .into_iter()
        .map(|e| e.path)
        .chain(kept.into_iter().map(|c| c.path))
        .collect());
}

/// `current` is the blob id on disk, `None` for no file
fn classify(
    path: String,
    state: FileState,
    current: Option<String>,
    trusted: Option<&String>,
    head: Option<String>,
) -> Change {
    let origin = if is_yours(trusted, current.as_deref()) {
        Origin::You
    } else {
        Origin::Outside
    };
    let base = base(&path, origin, trusted, current.is_none(), head.is_some());
    return Change {
        id: current,
        path,
        state,
        origin,
        base,
        head,
    };
}

/// Checks the outside changes in `list` again against the files and trust record as they are now. `changes`
/// runs without the app's lock, so an app write landing during it can look like an outside change; this runs
/// under the lock, which the caller holds, and only rehashes those files.
pub fn recheck_outside(root: &Path, list: Vec<Change>) -> Result<Vec<Change>, String> {
    let map = load(root)?;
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
            let current = hash_of.remove(&change.path);
            if current == change.head {
                return None;
            }
            let state = match (current.is_none(), change.head.is_some()) {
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

/// Drops records of files that match their last version, which is then the baseline, and of deletions a version now
/// holds. Deletions of files no version has stay, since only their entry keeps them. Run after every commit and pull,
/// so a record never points at content older than what came from another device.
#[cfg(test)]
pub fn prune_clean(root: &Path) -> Result<(), String> {
    let dirty: HashSet<String> = git::status(root)?.into_iter().map(|e| e.path).collect();
    return crate::environment::workspace::locked(root, || retain(root, &dirty));
}

/// `prune_clean` for a caller that holds the lock
pub fn prune_clean_locked(root: &Path) -> Result<(), String> {
    let dirty: HashSet<String> = git::status(root)?.into_iter().map(|e| e.path).collect();
    return retain(root, &dirty);
}

fn retain(root: &Path, dirty: &HashSet<String>) -> Result<(), String> {
    let mut map = load(root)?;
    let before = map.len();
    map.retain(|path, entry| {
        return dirty.contains(path) || (is_new_deletion(entry) && is_gone(root, path));
    });
    if map.len() != before {
        save(root, &map)?;
    }
    return Ok(());
}

/// Whether nothing is at `rel` on disk
fn is_gone(root: &Path, rel: &str) -> bool {
    return !root.join(rel).exists();
}

/// Lets go of the deletions of `paths` that no version has, when the person deletes them forever: their entries go,
/// and with them the blobs' ref, so the files are gone from Changes, Trash and Undo. Answers the paths let go. The
/// caller holds the lock.
pub fn forget_new_deletions(root: &Path, paths: &[String]) -> Result<Vec<String>, String> {
    let mut map = load(root)?;
    let gone: Vec<String> = paths
        .iter()
        .filter(|path| map.get(*path).is_some_and(|e| is_new_deletion(e)) && is_gone(root, path))
        .cloned()
        .collect();
    if gone.is_empty() {
        return Ok(gone);
    }
    for path in &gone {
        map.remove(path);
    }
    save(root, &map)?;
    return Ok(gone);
}

/// The entry of `rel`, `None` when the record has none, for a Discard's copy of the file (`changes::discarded`)
pub fn entry(root: &Path, rel: &str) -> Result<Option<String>, String> {
    return Ok(load(root)?.remove(rel));
}

/// Sets the entry of `rel` as `entry` gave it, or drops it for `None`, for the Undo of a Discard, which puts the file
/// back as it was. The caller holds the lock.
pub fn put_entry(root: &Path, rel: &str, entry: Option<String>) -> Result<(), String> {
    let mut map = load(root)?;
    match entry {
        Some(entry) => map.insert(rel.to_string(), entry),
        None => map.remove(rel),
    };
    return save(root, &map);
}

/// The blob ids an entry names, for a record that keeps entries, such as `changes::discarded`
pub fn entry_blobs(entry: &str) -> BTreeSet<String> {
    let mut blobs = BTreeSet::new();
    blobs_of(entry, &mut blobs);
    return blobs;
}

/// Brings back a deleted file whose entry keeps it, as it was deleted, with the entry it had before: the person's
/// content, or an outside change that waits for review again. `None` when the file is there or its entry keeps
/// nothing. The caller holds the lock.
pub fn bring_back_locked(root: &Path, rel: &str) -> Result<Option<Vec<u8>>, String> {
    if crate::modules::files::resolve(root, rel)?.exists() {
        return Ok(None);
    }
    let mut map = load(root)?;
    let Some((blob, before)) = map
        .get(rel)
        .and_then(|entry| kept(entry))
        .map(|(blob, before)| (blob.to_string(), before.map(String::from)))
    else {
        return Ok(None);
    };
    let content = git::read_blob_bytes(root, &blob)?
        .ok_or_else(|| format!("Can't find {rel} as it was deleted, so it wasn't brought back"))?;
    crate::modules::files::write_bytes(root, rel, &content)?;
    match before.as_deref() {
        None => map.insert(rel.to_string(), blob),
        Some("") => map.remove(rel),
        Some(before) => map.insert(rel.to_string(), before.to_string()),
    };
    save(root, &map)?;
    return Ok(Some(content));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::environment::workspace::locked;
    use crate::modules::history;
    use std::fs;

    /// A workspace whose one page, Note.md, is in its first version
    fn note_in_a_version() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        git::init_if_needed(dir.path()).unwrap();
        crate::modules::files::write(dir.path(), "Note.md", "one\n").unwrap();
        trust_current(dir.path(), &["Note.md".to_string()]).unwrap();
        history::git::commit(dir.path(), &["Note.md".to_string()], "Start").unwrap();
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
        let dir = note_in_a_version();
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
    fn a_write_by_another_app_before_the_record_stays_outside() {
        let dir = note_in_a_version();
        let root = dir.path();

        // The app writes, another app writes over it before the app records its write
        crate::modules::files::write(root, "Note.md", "mine\n").unwrap();
        fs::write(root.join("Note.md"), "other app\n").unwrap();
        locked(root, || {
            record_written(root, &[("Note.md".to_string(), b"mine\n")])
        })
        .unwrap();

        assert_eq!(origin_of(root, "Note.md"), Some(Origin::Outside));
        let base = changes(root).unwrap()[0].base.clone().unwrap();
        assert_eq!(
            git::read_blob(root, &base).unwrap().as_deref(),
            Some("mine\n")
        );
    }

    #[test]
    fn an_outside_change_knows_what_kioku_last_had_of_its_file() {
        let dir = note_in_a_version();
        let root = dir.path();
        crate::modules::files::write(root, "Mine.md", "mine\n").unwrap();
        trust_current(root, &["Mine.md".to_string()]).unwrap();
        let blob = |rel: &str| git::hash_files(root, &[rel.to_string()]).unwrap().pop();
        let mine = blob("Mine.md");
        let head = git::head_blob_id(root, "Note.md").unwrap();

        // The person's own last text, the last version's for a file Kioku never wrote, and no file for a new one
        fs::write(root.join("Mine.md"), "other app\n").unwrap();
        fs::write(root.join("Note.md"), "other app\n").unwrap();
        fs::write(root.join("New.md"), "other app\n").unwrap();
        let known = |rel: &str| {
            let mut found = outside_changes(root, &[rel.to_string()]).unwrap();
            return found.pop().map(|o| o.known);
        };
        assert_eq!(known("Mine.md"), Some(mine.clone()));
        assert_eq!(known("Note.md"), Some(head.clone()));
        assert_eq!(known("New.md"), Some(None));

        // A listed change says the same, and is the person's once it is credited, against the last version
        let mut list = changes(root).unwrap();
        let found = outside_in(root, &mut list).unwrap();
        assert_eq!(found.len(), 3);
        assert!(list.iter().all(|c| c.origin == Origin::You));
        let note = list.iter().find(|c| c.path == "Note.md").unwrap();
        assert_eq!(note.base.as_deref(), Some("HEAD:Note.md"));
        let mine_found = found.iter().find(|o| o.path == "Mine.md").unwrap();
        assert_eq!(mine_found.known, mine);
    }

    #[test]
    fn a_recheck_clears_app_writes_that_landed_meanwhile() {
        let dir = note_in_a_version();
        let root = dir.path();
        fs::write(root.join("Note.md"), "two\n").unwrap();
        let list = changes(root).unwrap();
        assert_eq!(list[0].origin, Origin::Outside);
        // The app writes and records the file between the poll's read and its recheck
        crate::modules::files::write(root, "Note.md", "three\n").unwrap();
        trust_current(root, &["Note.md".to_string()]).unwrap();

        let checked = locked(root, || recheck_outside(root, list)).unwrap();

        assert_eq!(checked[0].origin, Origin::You);
        assert_eq!(checked[0].base.as_deref(), Some("HEAD:Note.md"));
    }

    #[test]
    fn outside_changes_are_found_but_ignored_and_saved_files_are_not() {
        let dir = note_in_a_version();
        let root = dir.path();
        crate::modules::files::write(root, ".gitignore", "Private/\n").unwrap();
        trust_current(root, &[".gitignore".to_string()]).unwrap();
        fs::create_dir(root.join("Private")).unwrap();
        fs::write(root.join("Private/Diary.md"), "secret\n").unwrap();
        let is_outside = |rel: &str| {
            !outside_changes(root, &[rel.to_string()])
                .unwrap()
                .is_empty()
        };
        assert!(!is_outside("Note.md"));
        assert!(!is_outside("Private/Diary.md"));
        assert!(!is_outside("New.md"));

        fs::write(root.join("Note.md"), "agent\n").unwrap();
        assert!(is_outside("Note.md"));
        trust_current(root, &["Note.md".to_string()]).unwrap();
        assert!(!is_outside("Note.md"));
    }

    #[test]
    fn a_pull_resets_the_baseline_to_the_new_version() {
        let dir = note_in_a_version();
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

        // An outside change after it starts from the pulled text, so its Discard never brings back older content
        fs::write(root.join("Note.md"), "agent\n").unwrap();
        let known = outside_changes(root, &["Note.md".to_string()]).unwrap()[0]
            .known
            .clone();
        assert_eq!(known, git::head_blob_id(root, "Note.md").unwrap());
        assert_eq!(
            git::read_blob(root, &known.unwrap()).unwrap().as_deref(),
            Some("remote\n")
        );
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_and_nested_repositories_stay_out_of_changes() {
        let dir = note_in_a_version();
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
        let dir = note_in_a_version();
        let root = dir.path();
        let paths: Vec<String> = (0..2000).map(|i| format!("Notes/Page {i}.md")).collect();
        for path in &paths {
            crate::modules::files::write(root, path, "first\n").unwrap();
        }
        trust_current(root, &paths).unwrap();
        history::git::commit(root, &paths, "Many").unwrap();
        for path in &paths {
            fs::write(root.join(path), "changed outside\n").unwrap();
        }

        let start = std::time::Instant::now();
        let list = changes(root).unwrap();
        let elapsed = start.elapsed();

        // The part the app's poll runs under its lock
        let start = std::time::Instant::now();
        let checked = locked(root, || recheck_outside(root, list)).unwrap();
        let held = start.elapsed();

        println!(
            "changes of {} files: {elapsed:?}, recheck under the lock: {held:?}",
            checked.len()
        );
        assert_eq!(checked.len(), 2000);
        assert!(elapsed.as_secs_f64() < 2.0, "{elapsed:?}");
    }

    #[test]
    fn saving_a_version_leaves_outside_changes_out() {
        let dir = note_in_a_version();
        let root = dir.path();

        crate::modules::files::write(root, "Mine.md", "a\n").unwrap();
        trust_current(root, &["Mine.md".to_string()]).unwrap();
        fs::write(root.join("Note.md"), "agent\n").unwrap();

        history::git::commit(root, &["Mine.md".to_string()], "Add mine").unwrap();

        let left: Vec<String> = changes(root).unwrap().into_iter().map(|c| c.path).collect();
        assert_eq!(left, vec!["Note.md".to_string()]);
    }
}
