//! Agent suggestions, grouped in change sets.
//!
//! An agent connected through `kioku mcp` never writes pages. Each write becomes a suggestion in its
//! session's change set, `.git/kioku/changes/<id>.json`, with the content stored as blobs in git's object
//! database. Nothing here is committed. The person keeps or undoes each change: keeping writes the content
//! as their own edit, three-way merged when the page changed since the agent read it, and records who
//! suggested it in `.git/kioku/attribution.json`, so the next version's commit carries `Kioku-Agent:` and
//! `Kioku-Session:` trailers.

use crate::{files, git, trust};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Operation {
    Edit,
    Create,
    Rename,
    Delete,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FileStatus {
    Pending,
    Kept,
    Undone,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    pub operation: Operation,
    /// Blob id of the content the agent changed, `None` for a new page
    pub base: Option<String>,
    /// Blob id of the suggested content, `None` for a delete
    pub proposed: Option<String>,
    /// The new path of a rename
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    pub reason: String,
    pub status: FileStatus,
    /// Set once part of an edit was kept, so undoing the rest still counts as kept
    #[serde(default)]
    pub partly_kept: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeSet {
    pub id: String,
    /// The agent's name, such as "Claude Code"
    pub agent: String,
    pub session: String,
    /// The reason given with the first suggestion
    pub title: String,
    /// Unix seconds
    pub created: i64,
    pub updated: i64,
    pub files: Vec<FileChange>,
}

impl ChangeSet {
    pub fn pending(&self) -> impl Iterator<Item = &FileChange> {
        return self
            .files
            .iter()
            .filter(|f| f.status == FileStatus::Pending);
    }
}

/// Who is suggesting: one change set per agent session
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Agent {
    pub name: String,
    pub session: String,
}

/// One suggestion, as an MCP tool hands it over
#[derive(Debug, Clone)]
pub struct Suggestion {
    pub path: String,
    pub operation: Operation,
    pub base: Option<String>,
    /// The suggested text, `None` for a delete or rename
    pub text: Option<String>,
    pub to: Option<String>,
    pub reason: String,
}

fn kioku_dir(root: &Path) -> PathBuf {
    return root.join(".git").join("kioku");
}

fn changes_dir(root: &Path) -> PathBuf {
    return kioku_dir(root).join("changes");
}

fn now() -> i64 {
    return SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
}

/// Runs `work` holding a lock file, so the app and agent processes never interleave reads and writes
fn locked<T>(root: &Path, work: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let dir = changes_dir(root);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(kioku_dir(root).join("changes.lock"))
        .map_err(|e| e.to_string())?;
    file.lock().map_err(|e| e.to_string())?;
    let result = work();
    let _ = file.unlock();
    return result;
}

/// Every change set, newest first. Files that don't parse are skipped.
pub fn list(root: &Path) -> Result<Vec<ChangeSet>, String> {
    let Ok(entries) = fs::read_dir(changes_dir(root)) else {
        return Ok(Vec::new());
    };
    let mut sets: Vec<ChangeSet> = entries
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "json"))
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .filter_map(|s| serde_json::from_str(&s).ok())
        .collect();
    sets.sort_by(|a, b| b.updated.cmp(&a.updated).then(b.id.cmp(&a.id)));
    return Ok(sets);
}

/// Change sets with something still waiting for review
pub fn open_sets(root: &Path) -> Result<Vec<ChangeSet>, String> {
    return Ok(list(root)?
        .into_iter()
        .filter(|s| s.pending().next().is_some())
        .collect());
}

fn set_path(root: &Path, id: &str) -> Result<PathBuf, String> {
    let is_safe = !id.is_empty()
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !is_safe {
        return Err(format!("No change set {id:?}"));
    }
    return Ok(changes_dir(root).join(format!("{id}.json")));
}

fn load(root: &Path, id: &str) -> Result<ChangeSet, String> {
    let text =
        fs::read_to_string(set_path(root, id)?).map_err(|_| format!("No change set {id:?}"))?;
    return serde_json::from_str(&text).map_err(|e| e.to_string());
}

fn save(root: &Path, set: &ChangeSet) -> Result<(), String> {
    let path = set_path(root, &set.id)?;
    let json = serde_json::to_string_pretty(set).map_err(|e| e.to_string())?;
    // Write then rename, so the app's poll never reads half a file
    let step = path.with_extension("json.tmp");
    fs::write(&step, json).map_err(|e| e.to_string())?;
    return fs::rename(&step, &path).map_err(|e| e.to_string());
}

/// The file name for a session's change set
fn set_id(session: &str) -> String {
    let id: String = session
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '_'
            }
        })
        .take(80)
        .collect();
    return if id.is_empty() {
        format!("set-{}", now())
    } else {
        id
    };
}

/// The session's change set, if it made one
pub fn session_set(root: &Path, session: &str) -> Result<Option<ChangeSet>, String> {
    let path = set_path(root, &set_id(session))?;
    if !path.exists() {
        return Ok(None);
    }
    return load(root, &set_id(session)).map(Some);
}

/// Stores `text` as a blob and returns its id
pub fn store_text(root: &Path, text: &str) -> Result<String, String> {
    let output = git::run_with_input(
        root,
        &["hash-object", "-w", "--stdin"],
        Some(text.as_bytes()),
    )?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(output.stdout.trim().to_string());
}

/// Blob id of a file on disk, stored so it can be read back later, or `None` when there is no file
pub fn disk_blob(root: &Path, rel: &str) -> Result<Option<String>, String> {
    let path = files::resolve(root, rel)?;
    if !path.is_file() {
        return Ok(None);
    }
    return git::store_file(root, rel).map(Some);
}

fn read_blob(root: &Path, id: &str) -> Result<Vec<u8>, String> {
    return git::read_blob_bytes(root, id)?.ok_or_else(|| format!("Missing content {id}"));
}

/// Adds a suggestion to the agent's change set. A second suggestion for the same file replaces the first,
/// keeping the content the first was based on when the agent built on its own suggestion.
pub fn suggest(root: &Path, agent: &Agent, suggestion: Suggestion) -> Result<ChangeSet, String> {
    let proposed = match &suggestion.text {
        Some(text) => Some(store_text(root, text)?),
        None => suggestion.base.clone(),
    };
    return locked(root, || {
        let mut set = session_set(root, &agent.session)?.unwrap_or_else(|| ChangeSet {
            id: set_id(&agent.session),
            agent: agent.name.clone(),
            session: agent.session.clone(),
            title: suggestion.reason.clone(),
            created: now(),
            updated: now(),
            files: Vec::new(),
        });
        let mut base = suggestion.base.clone();
        let mut operation = suggestion.operation;
        if let Some(existing) = set
            .files
            .iter()
            .find(|f| f.path == suggestion.path && f.status == FileStatus::Pending)
        {
            // Building on its own pending suggestion: the person still sees one change from what they had
            if existing.proposed.is_some() && existing.proposed == suggestion.base {
                base = existing.base.clone();
                if existing.operation == Operation::Create && operation == Operation::Edit {
                    operation = Operation::Create;
                }
            }
        }
        if operation == Operation::Edit && base == proposed {
            return Err("The suggestion changes nothing".to_string());
        }
        set.files
            .retain(|f| !(f.path == suggestion.path && f.status == FileStatus::Pending));
        set.files.push(FileChange {
            path: suggestion.path.clone(),
            operation,
            base,
            proposed,
            to: suggestion.to.clone(),
            reason: suggestion.reason.clone(),
            status: FileStatus::Pending,
            partly_kept: false,
        });
        if set.pending().count() == 1 {
            set.title = suggestion.reason.clone();
        }
        set.updated = now();
        save(root, &set)?;
        return Ok(set);
    });
}

/// The pending change to `rel` in the agent's change set
pub fn pending_for(root: &Path, session: &str, rel: &str) -> Result<Option<FileChange>, String> {
    return Ok(session_set(root, session)?.and_then(|set| {
        set.files
            .into_iter()
            .find(|f| f.path == rel && f.status == FileStatus::Pending)
    }));
}

/// Applies `edit` to the pending file `rel` of change set `id`, saving the set afterwards
fn with_pending<T>(
    root: &Path,
    id: &str,
    rel: &str,
    edit: impl FnOnce(&ChangeSet, &mut FileChange) -> Result<T, String>,
) -> Result<T, String> {
    return locked(root, || {
        let mut set = load(root, id)?;
        let snapshot = set.clone();
        let file = set
            .files
            .iter_mut()
            .find(|f| f.path == rel && f.status == FileStatus::Pending)
            .ok_or_else(|| format!("No suggestion for {rel} waiting for review"))?;
        let result = edit(&snapshot, file)?;
        set.updated = now();
        save(root, &set)?;
        return Ok(result);
    });
}

/// Keeps a suggested change: writes it as the person's edit
pub fn keep(root: &Path, id: &str, rel: &str) -> Result<(), String> {
    return with_pending(root, id, rel, |set, file| {
        apply(root, set, file, file.proposed.clone())?;
        file.status = FileStatus::Kept;
        return Ok(());
    });
}

/// Undoes a suggested change. Nothing on disk changes, since suggestions were never written.
pub fn undo(root: &Path, id: &str, rel: &str) -> Result<(), String> {
    return with_pending(root, id, rel, |_, file| {
        file.status = if file.partly_kept {
            FileStatus::Kept
        } else {
            FileStatus::Undone
        };
        return Ok(());
    });
}

/// Keeps part of a suggested edit: `text` is the content the agent read with only that part applied
pub fn keep_part(root: &Path, id: &str, rel: &str, text: &str) -> Result<(), String> {
    let part = store_text(root, text)?;
    return with_pending(root, id, rel, |set, file| {
        if file.operation != Operation::Edit {
            return Err("Only edits can be kept in parts".to_string());
        }
        apply(root, set, file, Some(part.clone()))?;
        file.base = Some(part);
        file.partly_kept = true;
        if file.base == file.proposed {
            file.status = FileStatus::Kept;
        }
        return Ok(());
    });
}

/// Undoes part of a suggested edit: `text` is the suggestion without that part
pub fn undo_part(root: &Path, id: &str, rel: &str, text: &str) -> Result<(), String> {
    let rest = store_text(root, text)?;
    return with_pending(root, id, rel, |_, file| {
        if file.operation != Operation::Edit {
            return Err("Only edits can be undone in parts".to_string());
        }
        file.proposed = Some(rest);
        if file.base == file.proposed {
            file.status = if file.partly_kept {
                FileStatus::Kept
            } else {
                FileStatus::Undone
            };
        }
        return Ok(());
    });
}

/// Writes `proposed` for `file` to disk as the person's edit
fn apply(
    root: &Path,
    set: &ChangeSet,
    file: &FileChange,
    proposed: Option<String>,
) -> Result<(), String> {
    let rel = file.path.as_str();
    // Keeping writes the result as the person's, which would make the outside change theirs unreviewed
    let targets = [Some(rel), file.to.as_deref()];
    for path in targets.into_iter().flatten() {
        if trust::has_outside_change(root, path)? {
            return Err(format!(
                "{path} changed outside Kioku. Review that change first, then keep the suggestion."
            ));
        }
    }
    let current = disk_blob(root, rel)?;
    let mut touched = vec![rel.to_string()];
    match file.operation {
        Operation::Edit | Operation::Create => {
            let proposed = proposed.ok_or("The suggestion has no content")?;
            let content = match (&current, &file.base) {
                (None, None) => read_blob(root, &proposed)?,
                (Some(current), _) if *current == proposed => read_blob(root, &proposed)?,
                (Some(current), Some(base)) if current == base => read_blob(root, &proposed)?,
                (Some(current), Some(base)) => merge(root, rel, current, base, &proposed)?,
                (Some(_), None) => return Err(format!("{rel} already exists")),
                (None, Some(_)) => return Err(format!("{rel} was deleted since the suggestion")),
            };
            files::write_bytes(root, rel, &content)?;
        }
        Operation::Delete => {
            if current.is_some() && current != file.base {
                return Err(format!(
                    "{rel} changed since the suggestion to delete it. Undo it, or delete the page yourself."
                ));
            }
            if current.is_some() {
                files::remove(root, rel)?;
            }
        }
        Operation::Rename => {
            let to = file.to.as_deref().ok_or("The rename has no new name")?;
            let target = files::resolve(root, to)?;
            if target.exists() {
                return Err(format!("{to} already exists"));
            }
            let source = files::resolve(root, rel)?;
            if !source.is_file() {
                return Err(format!("{rel} no longer exists"));
            }
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            fs::rename(&source, &target).map_err(|e| e.to_string())?;
            touched.push(to.to_string());
        }
    }
    trust::trust_current(root, &touched)?;
    return attribute(root, &touched, set);
}

/// Three-way merge of the person's `current` text and the agent's `proposed` text, both from `base`
fn merge(
    root: &Path,
    rel: &str,
    current: &str,
    base: &str,
    proposed: &str,
) -> Result<Vec<u8>, String> {
    let output = git::run_bytes(
        root,
        &["merge-file", "-p", "--object-id", current, base, proposed],
        None,
    )?;
    if !output.ok {
        return Err(format!(
            "{rel} changed since the agent read it, and the suggestion overlaps those changes. Undo it, or ask the agent to suggest it again."
        ));
    }
    return Ok(output.stdout);
}

// MARK: - Attribution

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attribution {
    pub agent: String,
    pub session: String,
}

fn attribution_path(root: &Path) -> PathBuf {
    return kioku_dir(root).join("attribution.json");
}

fn load_attribution(root: &Path) -> BTreeMap<String, Vec<Attribution>> {
    return fs::read_to_string(attribution_path(root))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
}

fn save_attribution(root: &Path, map: &BTreeMap<String, Vec<Attribution>>) -> Result<(), String> {
    let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    let path = attribution_path(root);
    let step = path.with_extension("json.tmp");
    fs::write(&step, json).map_err(|e| e.to_string())?;
    return fs::rename(&step, &path).map_err(|e| e.to_string());
}

fn attribute(root: &Path, paths: &[String], set: &ChangeSet) -> Result<(), String> {
    let mut map = load_attribution(root);
    let by = Attribution {
        agent: set.agent.clone(),
        session: set.session.clone(),
    };
    for path in paths {
        let list = map.entry(path.clone()).or_default();
        if !list.contains(&by) {
            list.push(by.clone());
        }
    }
    return save_attribution(root, &map);
}

/// Commit trailers for the agents whose kept suggestions are among `paths`
pub fn trailers(root: &Path, paths: &[String]) -> String {
    let map = load_attribution(root);
    let mut seen: Vec<&Attribution> = Vec::new();
    for by in paths.iter().filter_map(|p| map.get(p)).flatten() {
        if !seen.contains(&by) {
            seen.push(by);
        }
    }
    return seen
        .iter()
        .map(|by| format!("Kioku-Agent: {}\nKioku-Session: {}", by.agent, by.session))
        .collect::<Vec<_>>()
        .join("\n");
}

/// Drops attribution of files that match their last version, after a commit or pull
pub fn prune_attribution(root: &Path) -> Result<(), String> {
    let mut map = load_attribution(root);
    if map.is_empty() {
        return Ok(());
    }
    let dirty: std::collections::HashSet<String> =
        git::status(root)?.into_iter().map(|e| e.path).collect();
    let before = map.len();
    map.retain(|path, _| dirty.contains(path));
    if map.len() != before {
        save_attribution(root, &map)?;
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        git::init_if_needed(dir.path()).unwrap();
        files::write(dir.path(), "Note.md", "one\ntwo\nthree\n").unwrap();
        trust::trust_current(dir.path(), &["Note.md".to_string()]).unwrap();
        git::commit(dir.path(), &["Note.md".to_string()], "Start").unwrap();
        return dir;
    }

    fn agent() -> Agent {
        return Agent {
            name: "Claude Code".to_string(),
            session: "session-1".to_string(),
        };
    }

    fn edit(root: &Path, text: &str) -> ChangeSet {
        let base = disk_blob(root, "Note.md").unwrap();
        return suggest(
            root,
            &agent(),
            Suggestion {
                path: "Note.md".to_string(),
                operation: Operation::Edit,
                base,
                text: Some(text.to_string()),
                to: None,
                reason: "Tidy the note".to_string(),
            },
        )
        .unwrap();
    }

    fn read(root: &Path) -> String {
        return fs::read_to_string(root.join("Note.md")).unwrap();
    }

    fn origin(root: &Path) -> Option<trust::Origin> {
        return trust::changes(root)
            .unwrap()
            .into_iter()
            .find(|c| c.path == "Note.md")
            .map(|c| c.origin);
    }

    #[test]
    fn suggestions_wait_without_touching_the_page() {
        let dir = workspace();
        let root = dir.path();
        let set = edit(root, "one\nTWO\nthree\n");

        assert_eq!(read(root), "one\ntwo\nthree\n");
        assert_eq!(set.title, "Tidy the note");
        assert_eq!(set.agent, "Claude Code");
        assert_eq!(open_sets(root).unwrap().len(), 1);
        // A suggestion isn't an outside change: the page on disk is still the person's
        assert_eq!(origin(root), None);
    }

    #[test]
    fn keep_writes_the_suggestion_as_your_edit_with_trailers() {
        let dir = workspace();
        let root = dir.path();
        let set = edit(root, "one\nTWO\nthree\n");

        keep(root, &set.id, "Note.md").unwrap();

        assert_eq!(read(root), "one\nTWO\nthree\n");
        assert_eq!(origin(root), Some(trust::Origin::You));
        assert!(open_sets(root).unwrap().is_empty());
        let trailers = trailers(root, &["Note.md".to_string()]);
        assert_eq!(
            trailers,
            "Kioku-Agent: Claude Code\nKioku-Session: session-1"
        );
    }

    #[test]
    fn keep_merges_when_the_page_changed_since() {
        let dir = workspace();
        let root = dir.path();
        let set = edit(root, "one\ntwo\nTHREE\n");
        files::write(root, "Note.md", "ONE\ntwo\nthree\n").unwrap();
        trust::trust_current(root, &["Note.md".to_string()]).unwrap();

        keep(root, &set.id, "Note.md").unwrap();

        assert_eq!(read(root), "ONE\ntwo\nTHREE\n");
    }

    #[test]
    fn keep_refuses_a_conflict_and_leaves_the_page() {
        let dir = workspace();
        let root = dir.path();
        let set = edit(root, "one\nagent\nthree\n");
        files::write(root, "Note.md", "one\nmine\nthree\n").unwrap();
        trust::trust_current(root, &["Note.md".to_string()]).unwrap();

        let error = keep(root, &set.id, "Note.md").unwrap_err();

        assert!(error.contains("overlaps"), "{error}");
        assert_eq!(read(root), "one\nmine\nthree\n");
        assert_eq!(open_sets(root).unwrap()[0].pending().count(), 1);
    }

    #[test]
    fn keep_refuses_while_the_page_has_an_outside_change() {
        let dir = workspace();
        let root = dir.path();
        let set = edit(root, "one\nTWO\nthree\n");
        fs::write(root.join("Note.md"), "one\ntwo\nthree\nfrom another app\n").unwrap();

        let error = keep(root, &set.id, "Note.md").unwrap_err();

        assert!(error.contains("changed outside Kioku"), "{error}");
        assert_eq!(read(root), "one\ntwo\nthree\nfrom another app\n");
        assert_eq!(origin(root), Some(trust::Origin::Outside));
        assert_eq!(open_sets(root).unwrap()[0].pending().count(), 1);
    }

    #[test]
    fn keep_writes_files_that_are_not_text_byte_for_byte() {
        let dir = workspace();
        let root = dir.path();
        let image: Vec<u8> = vec![
            0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x80,
        ];
        let id = git::run_with_input(root, &["hash-object", "-w", "--stdin"], Some(&image))
            .unwrap()
            .stdout
            .trim()
            .to_string();
        let mut set = edit(root, "one\nTWO\nthree\n");
        // As if the agent suggested a new image
        set.files.push(FileChange {
            path: "Images/logo.png".to_string(),
            operation: Operation::Create,
            base: None,
            proposed: Some(id),
            to: None,
            reason: "Add the logo".to_string(),
            status: FileStatus::Pending,
            partly_kept: false,
        });
        save(root, &set).unwrap();

        keep(root, &set.id, "Images/logo.png").unwrap();

        assert_eq!(fs::read(root.join("Images/logo.png")).unwrap(), image);
    }

    #[test]
    fn undo_discards_the_suggestion() {
        let dir = workspace();
        let root = dir.path();
        let set = edit(root, "rewritten\n");

        undo(root, &set.id, "Note.md").unwrap();

        assert_eq!(read(root), "one\ntwo\nthree\n");
        assert!(open_sets(root).unwrap().is_empty());
        assert_eq!(list(root).unwrap()[0].files[0].status, FileStatus::Undone);
    }

    #[test]
    fn parts_keep_and_undo_one_change_at_a_time() {
        let dir = workspace();
        let root = dir.path();
        let set = edit(root, "ONE\ntwo\nTHREE\n");

        keep_part(root, &set.id, "Note.md", "ONE\ntwo\nthree\n").unwrap();
        assert_eq!(read(root), "ONE\ntwo\nthree\n");
        assert_eq!(open_sets(root).unwrap().len(), 1);

        undo_part(root, &set.id, "Note.md", "ONE\ntwo\nthree\n").unwrap();
        assert_eq!(read(root), "ONE\ntwo\nthree\n");
        assert_eq!(list(root).unwrap()[0].files[0].status, FileStatus::Kept);
    }

    #[test]
    fn building_on_a_pending_suggestion_keeps_one_change() {
        let dir = workspace();
        let root = dir.path();
        let original = disk_blob(root, "Note.md").unwrap();
        let first = edit(root, "one\nTWO\nthree\n");
        let proposed = first.files[0].proposed.clone();

        let second = suggest(
            root,
            &agent(),
            Suggestion {
                path: "Note.md".to_string(),
                operation: Operation::Edit,
                base: proposed,
                text: Some("one\nTWO\nTHREE\n".to_string()),
                to: None,
                reason: "Also the last line".to_string(),
            },
        )
        .unwrap();

        assert_eq!(second.files.len(), 1);
        assert_eq!(second.files[0].base, original);
        keep(root, &second.id, "Note.md").unwrap();
        assert_eq!(read(root), "one\nTWO\nTHREE\n");
    }

    #[test]
    fn create_rename_and_delete_apply_on_keep() {
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        let suggestion = |path: &str, operation, text: Option<&str>, to: Option<&str>| Suggestion {
            path: path.to_string(),
            operation,
            base: if operation == Operation::Create {
                None
            } else {
                base.clone()
            },
            text: text.map(str::to_string),
            to: to.map(str::to_string),
            reason: "Reorganize".to_string(),
        };
        suggest(
            root,
            &agent(),
            suggestion("Ideas/New.md", Operation::Create, Some("new\n"), None),
        )
        .unwrap();
        let set = suggest(
            root,
            &agent(),
            suggestion("Note.md", Operation::Rename, None, Some("Renamed.md")),
        )
        .unwrap();

        keep(root, &set.id, "Ideas/New.md").unwrap();
        keep(root, &set.id, "Note.md").unwrap();
        assert_eq!(
            fs::read_to_string(root.join("Ideas/New.md")).unwrap(),
            "new\n"
        );
        assert!(root.join("Renamed.md").exists() && !root.join("Note.md").exists());

        let renamed = disk_blob(root, "Renamed.md").unwrap();
        let set = suggest(
            root,
            &agent(),
            Suggestion {
                path: "Renamed.md".to_string(),
                operation: Operation::Delete,
                base: renamed,
                text: None,
                to: None,
                reason: "Not needed".to_string(),
            },
        )
        .unwrap();
        keep(root, &set.id, "Renamed.md").unwrap();
        assert!(!root.join("Renamed.md").exists());
    }

    #[test]
    fn saving_a_version_carries_the_trailers_and_forgets_them() {
        let dir = workspace();
        let root = dir.path();
        let set = edit(root, "one\nTWO\nthree\n");
        keep(root, &set.id, "Note.md").unwrap();

        crate::commands::save_version(
            root.to_string_lossy().to_string(),
            vec!["Note.md".to_string()],
            "Edit Note".to_string(),
        )
        .unwrap();

        let body = git::run_ok(root, &["log", "-1", "--format=%B"]).unwrap();
        assert!(body.contains("Kioku-Agent: Claude Code"), "{body}");
        let versions = git::log(root, None, 1).unwrap();
        assert_eq!(versions[0].message, "Edit Note");
        assert!(trailers(root, &["Note.md".to_string()]).is_empty());
    }
}
