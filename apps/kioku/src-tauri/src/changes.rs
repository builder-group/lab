//! Agent suggestions, grouped in change sets.
//!
//! An agent connected through `kioku mcp` never writes pages. Each write becomes a suggestion in its
//! session's change set, `.git/kioku/changes/<id>.json`, with the content stored as blobs in git's object
//! database. Nothing here is committed. The person keeps or discards each change: keeping writes the content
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
    /// Why, from the first suggestion for the file; later ones that built on it add notes
    pub reason: String,
    /// Reasons for single changes: one per find/replace edit, and one per later suggestion that built on this one
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub notes: Vec<Note>,
    pub status: FileStatus,
    /// Set once part of an edit was kept, so undoing the rest still counts as kept
    #[serde(default)]
    pub partly_kept: bool,
    /// The change set whose pending suggestion for this file the agent built on, so `base` is that
    /// suggestion's text rather than the page's
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub builds_on: Option<String>,
}

/// A reason for part of a suggestion. `find` and `replace` are the edit's texts, so review can show the reason
/// beside the change that holds them; a note without them is about the whole file.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub find: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replace: Option<String>,
    pub reason: String,
}

impl Note {
    fn general(reason: &str) -> Note {
        return Note {
            find: None,
            replace: None,
            reason: reason.to_string(),
        };
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeSet {
    pub id: String,
    /// The agent's name, such as "Claude Code"
    pub agent: String,
    pub session: String,
    /// The name the agent gave the set, or else the reason given with its first suggestion
    pub title: String,
    /// Set once the agent named the set, so later reasons don't replace its title
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub named: bool,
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
    /// Reasons of single edits within it
    pub notes: Vec<Note>,
    /// A name for the whole change set, such as "Bring over the Notion views"
    pub change_set: Option<String>,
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

/// Adds a suggestion to the agent's change set. A second suggestion for the same file replaces the first.
/// When the agent built on its own pending suggestion, the change keeps the content the first was based on and
/// its reasons, so the person still sees one change from what they had. A suggestion that leaves the file as it
/// was is dropped, and withdraws the one it built on: the returned set then has nothing pending for the path.
pub fn suggest(root: &Path, agent: &Agent, suggestion: Suggestion) -> Result<ChangeSet, String> {
    let proposed = match &suggestion.text {
        Some(text) => Some(store_text(root, text)?),
        None => suggestion.base.clone(),
    };
    return locked(root, || {
        let existing_set = session_set(root, &agent.session)?;
        let is_new_set = existing_set.is_none();
        let mut set = existing_set.unwrap_or_else(|| ChangeSet {
            id: set_id(&agent.session),
            agent: agent.name.clone(),
            session: agent.session.clone(),
            title: suggestion.reason.clone(),
            named: false,
            created: now(),
            updated: now(),
            files: Vec::new(),
        });
        let mut base = suggestion.base.clone();
        let mut operation = suggestion.operation;
        let mut reason = suggestion.reason.clone();
        let mut notes = suggestion.notes.clone();
        let mut builds_on = others_pending_in(&list(root)?, &agent.session, &suggestion.path)
            .into_iter()
            .find(|(_, f)| f.proposed.is_some() && f.proposed == suggestion.base)
            .map(|(other, _)| other.id);
        if let Some(existing) = set
            .files
            .iter()
            .find(|f| f.path == suggestion.path && f.status == FileStatus::Pending)
        {
            if existing.proposed.is_some() && existing.proposed == suggestion.base {
                base = existing.base.clone();
                if existing.operation == Operation::Create && operation == Operation::Edit {
                    operation = Operation::Create;
                }
                reason = existing.reason.clone();
                notes = built_on_notes(existing, &suggestion);
                builds_on = existing.builds_on.clone();
            }
        }
        if let Some(name) = suggestion.change_set.as_deref().map(str::trim) {
            if !name.is_empty() {
                set.title = name.to_string();
                set.named = true;
            }
        }
        set.files
            .retain(|f| !(f.path == suggestion.path && f.status == FileStatus::Pending));
        if operation == Operation::Edit && base == proposed {
            if !is_new_set {
                set.updated = now();
                save(root, &set)?;
            }
            return Ok(set);
        }
        set.files.push(FileChange {
            path: suggestion.path.clone(),
            operation,
            base,
            proposed,
            to: suggestion.to.clone(),
            reason,
            notes,
            status: FileStatus::Pending,
            partly_kept: false,
            builds_on,
        });
        if !set.named && set.pending().count() == 1 {
            set.title = suggestion.reason.clone();
        }
        set.updated = now();
        save(root, &set)?;
        return Ok(set);
    });
}

/// The notes of a suggestion that builds on `existing`: the earlier ones whose edit is still in the text, then
/// the new ones. A suggestion without edit notes adds its reason as a note about the whole file.
fn built_on_notes(existing: &FileChange, suggestion: &Suggestion) -> Vec<Note> {
    let text = suggestion.text.as_deref().unwrap_or_default();
    let earlier = if existing.notes.is_empty() {
        vec![Note::general(&existing.reason)]
    } else {
        existing.notes.clone()
    };
    let later = if suggestion.notes.is_empty() {
        vec![Note::general(&suggestion.reason)]
    } else {
        suggestion.notes.clone()
    };
    let mut notes: Vec<Note> = Vec::new();
    for note in earlier.into_iter().chain(later) {
        // An edit that only removes is gone once its text is back
        let is_gone = match (note.find.as_deref(), note.replace.as_deref()) {
            (Some(find), Some("")) => !find.is_empty() && text.contains(find),
            (_, Some(replace)) => !text.contains(replace),
            _ => false,
        };
        if !is_gone && !notes.contains(&note) {
            notes.push(note);
        }
    }
    return notes;
}

/// The pending change to `rel` in the agent's change set
pub fn pending_for(root: &Path, session: &str, rel: &str) -> Result<Option<FileChange>, String> {
    return Ok(session_set(root, session)?.and_then(|set| {
        set.files
            .into_iter()
            .find(|f| f.path == rel && f.status == FileStatus::Pending)
    }));
}

/// Pending changes to `rel` in other sessions' change sets, newest first
pub fn others_pending(
    root: &Path,
    session: &str,
    rel: &str,
) -> Result<Vec<(ChangeSet, FileChange)>, String> {
    return Ok(others_pending_in(&list(root)?, session, rel));
}

fn others_pending_in(sets: &[ChangeSet], session: &str, rel: &str) -> Vec<(ChangeSet, FileChange)> {
    return sets
        .iter()
        .filter(|set| set.session != session)
        .filter_map(|set| {
            let file = set.pending().find(|f| f.path == rel)?;
            return Some((set.clone(), file.clone()));
        })
        .collect();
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
                (Some(current), Some(base)) => match merge(root, current, base, &proposed)? {
                    Some(merged) => merged,
                    None => return Err(conflict_message(root, set, file)?),
                },
                (Some(_), None) => return Err(format!("{rel} already exists")),
                (None, Some(_)) => return Err(format!("{rel} was deleted since the suggestion")),
            };
            files::write_bytes(root, rel, &content)?;
        }
        Operation::Delete => {
            if current.is_some() && current != file.base {
                return Err(format!(
                    "{rel} changed since the suggestion to delete it. Discard it, or delete the page yourself."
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

/// Three-way merge of the person's `current` text and the agent's `proposed` text, both from `base`. `None`
/// when they change the same or neighbouring lines.
fn merge(
    root: &Path,
    current: &str,
    base: &str,
    proposed: &str,
) -> Result<Option<Vec<u8>>, String> {
    let output = git::run_bytes(
        root,
        &["merge-file", "-p", "--object-id", current, base, proposed],
        None,
    )?;
    return Ok(output.ok.then_some(output.stdout));
}

/// Read by the app, which then offers to keep the suggestion on top
pub const ON_TOP_HINT: &str = "Keep it on top";

/// Why keeping `file` conflicts, naming the other change sets involved
fn conflict_message(root: &Path, set: &ChangeSet, file: &FileChange) -> Result<String, String> {
    let rel = file.path.as_str();
    let sets = list(root)?;
    let named = |other: &ChangeSet| format!("\u{201c}{}\u{201d} from {}", other.title, other.agent);
    if let Some(other) = file
        .builds_on
        .as_deref()
        .and_then(|id| sets.iter().find(|s| s.id == id))
        .filter(|other| other.pending().any(|f| f.path == rel))
    {
        return Ok(format!(
            "This suggestion for {rel} builds on {}, which waits for review. Keep that one first, or discard this one.",
            named(other)
        ));
    }
    let kept: Vec<String> = sets
        .iter()
        .filter(|other| other.id != set.id)
        .filter(|other| {
            other
                .files
                .iter()
                .any(|f| f.path == rel && (f.status == FileStatus::Kept || f.partly_kept))
        })
        .map(named)
        .collect();
    if !kept.is_empty() {
        return Ok(format!(
            "You kept {} in {rel}, and this suggestion was made without it and changes lines next to it. {ON_TOP_HINT} to merge it into {rel} as it is now, or discard it.",
            kept.join(" and ")
        ));
    }
    return Ok(format!(
        "{rel} changed since the agent read it, and the suggestion overlaps those changes. Discard it, or ask the agent to suggest it again."
    ));
}

/// Keeps a suggestion that conflicts with what is in the file now, such as another change set's suggestion
/// kept first: merged again against the current file, where changes next to each other both apply. Returns
/// `false` when it changes the same lines as the file's newer text: then nothing is written, and the
/// suggestion moves onto the current file, so review shows what it would replace there.
pub fn keep_on_top(root: &Path, id: &str, rel: &str) -> Result<bool, String> {
    return with_pending(root, id, rel, |set, file| {
        if !matches!(file.operation, Operation::Edit | Operation::Create) {
            return Err("Only edits and new pages can be kept on top".to_string());
        }
        let Some(current) = disk_blob(root, rel)? else {
            return Err(format!("{rel} no longer exists"));
        };
        let proposed = file
            .proposed
            .clone()
            .ok_or("The suggestion has no content")?;
        let base = match &file.base {
            Some(base) => base.clone(),
            None => store_text(root, "")?,
        };
        let (merged, is_clean) = merge_on_top(root, &current, &base, &proposed)?;
        let merged = store_text(root, &merged)?;
        let mut rebased = file.clone();
        rebased.operation = Operation::Edit;
        rebased.base = Some(current.clone());
        rebased.proposed = Some(merged.clone());
        rebased.builds_on = None;
        if is_clean || merged == current {
            apply(root, set, &rebased, Some(merged))?;
            file.status = FileStatus::Kept;
            return Ok(true);
        }
        *file = rebased;
        return Ok(false);
    });
}

/// A changed run of lines: base lines `start..end` become `lines`
#[derive(Debug, Clone, PartialEq)]
struct Hunk {
    start: usize,
    end: usize,
    lines: Vec<String>,
}

/// The changes from blob `from` to blob `to`, whose text is `to_text`, by line from `git diff -U0`
fn line_hunks(root: &Path, from: &str, to: &str, to_text: &str) -> Result<Vec<Hunk>, String> {
    let output = git::run(
        root,
        &[
            "diff",
            "-U0",
            "--text",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--diff-algorithm=histogram",
            from,
            to,
        ],
    )?;
    if !output.ok {
        return Err(output.stderr);
    }
    let lines: Vec<&str> = to_text.split_inclusive('\n').collect();
    // `start,count`, where a missing count is 1
    let range = |text: &str| -> (usize, usize) {
        let mut parts = text.splitn(2, ',');
        let start = parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
        let count = parts.next().and_then(|n| n.parse().ok()).unwrap_or(1);
        return (start, count);
    };
    let mut result = Vec::new();
    for header in output.stdout.lines().filter(|l| l.starts_with("@@ ")) {
        let mut fields = header.split(' ').skip(1);
        let (Some(old), Some(new)) = (fields.next(), fields.next()) else {
            continue;
        };
        let (old_start, old_count) = range(old.trim_start_matches('-'));
        let (new_start, new_count) = range(new.trim_start_matches('+'));
        // A count of 0 means lines are added after line `start`
        let start = if old_count == 0 {
            old_start
        } else {
            old_start - 1
        };
        let first = if new_count == 0 { 0 } else { new_start - 1 };
        result.push(Hunk {
            start,
            end: start + old_count,
            lines: lines
                .iter()
                .skip(first)
                .take(new_count)
                .map(|l| l.to_string())
                .collect(),
        });
    }
    return Ok(result);
}

/// Three-way merge by lines in which only changes to the same lines conflict, not ones next to each other as
/// in `git merge-file`. Returns the text and whether nothing conflicted; see `merge_hunks` for conflicts.
fn merge_on_top(
    root: &Path,
    current: &str,
    base: &str,
    proposed: &str,
) -> Result<(String, bool), String> {
    let read = |id: &str| -> Result<String, String> {
        return Ok(String::from_utf8_lossy(&read_blob(root, id)?).to_string());
    };
    let (current_text, base_text, proposed_text) = (read(current)?, read(base)?, read(proposed)?);
    let ours = line_hunks(root, base, current, &current_text)?;
    // A change both made applies once
    let theirs: Vec<Hunk> = line_hunks(root, base, proposed, &proposed_text)?
        .into_iter()
        .filter(|h| !ours.contains(h))
        .collect();
    let base_lines: Vec<&str> = base_text.split_inclusive('\n').collect();
    return Ok(merge_hunks(&base_lines, ours, theirs));
}

/// Applies the file's (`ours`) and the suggestion's (`theirs`) changes to `base`. Where both change the same
/// lines, the suggestion's text of that run wins; where both add lines at one place, the file's come first.
fn merge_hunks(base: &[&str], ours: Vec<Hunk>, theirs: Vec<Hunk>) -> (String, bool) {
    let overlaps = |a: &Hunk, b: &Hunk| -> bool {
        return match (a.start == a.end, b.start == b.end) {
            (true, true) => a.start == b.start,
            (true, false) => b.start < a.start && a.start < b.end,
            (false, true) => a.start < b.start && b.start < a.end,
            (false, false) => a.start < b.end && b.start < a.end,
        };
    };
    let mut all: Vec<(bool, Hunk)> = ours
        .into_iter()
        .map(|h| (false, h))
        .chain(theirs.into_iter().map(|h| (true, h)))
        .collect();
    // Lines added at a place go before a change starting there
    all.sort_by_key(|(is_theirs, h)| (h.start, h.end, *is_theirs));
    let mut clusters: Vec<Vec<(bool, Hunk)>> = Vec::new();
    for (is_theirs, hunk) in all {
        let joins = clusters.last().is_some_and(|cluster| {
            cluster
                .iter()
                .any(|(side, other)| *side != is_theirs && overlaps(other, &hunk))
        });
        match clusters.last_mut() {
            Some(cluster) if joins => cluster.push((is_theirs, hunk)),
            _ => clusters.push(vec![(is_theirs, hunk)]),
        }
    }
    let emit = |out: &mut String, from: usize, to: usize| {
        for line in &base[from.min(base.len())..to.min(base.len())] {
            out.push_str(line);
        }
    };
    let mut out = String::new();
    let mut is_clean = true;
    let mut cursor = 0;
    for cluster in clusters {
        let start = cluster.iter().map(|(_, h)| h.start).min().unwrap_or(cursor);
        let end = cluster.iter().map(|(_, h)| h.end).max().unwrap_or(cursor);
        emit(&mut out, cursor, start);
        cursor = end;
        if cluster.len() == 1 {
            out.extend(cluster[0].1.lines.iter().map(String::as_str));
            continue;
        }
        is_clean = false;
        let is_both_adding = cluster.iter().all(|(_, h)| h.start == h.end);
        let sides: &[bool] = if is_both_adding {
            &[false, true]
        } else {
            &[true]
        };
        for side in sides {
            let mut pos = start;
            for (_, hunk) in cluster.iter().filter(|(s, _)| s == side) {
                emit(&mut out, pos, hunk.start);
                out.extend(hunk.lines.iter().map(String::as_str));
                pos = hunk.end;
            }
            if !is_both_adding {
                emit(&mut out, pos, end);
            }
        }
    }
    emit(&mut out, cursor, base.len());
    return (out, is_clean);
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

/// Files with kept suggestions not in a version yet
pub fn attributed_paths(root: &Path) -> std::collections::HashSet<String> {
    return load_attribution(root).into_keys().collect();
}

/// The title of the change set whose kept suggestions are `paths`, when they all come from one session that has
/// one, for the message of their version
pub fn kept_title(root: &Path, paths: &[String]) -> Option<String> {
    let map = load_attribution(root);
    let mut sessions = paths.iter().filter_map(|p| map.get(p)).flatten();
    let first = sessions.next()?;
    if sessions.any(|by| by.session != first.session) {
        return None;
    }
    let set = list(root)
        .ok()?
        .into_iter()
        .find(|set| set.session == first.session)?;
    let title = set.title.trim();
    return (!title.is_empty()).then(|| title.to_string());
}

/// The agents whose kept suggestions are among `paths` and not in a version yet
pub fn attributed_agents(root: &Path, paths: &[String]) -> Vec<String> {
    let map = load_attribution(root);
    let mut agents: Vec<String> = Vec::new();
    for by in paths.iter().filter_map(|p| map.get(p)).flatten() {
        if !agents.contains(&by.agent) {
            agents.push(by.agent.clone());
        }
    }
    return agents;
}

/// The agents, among those attributed for `rel` until the next version, whose kept suggestion for it has every
/// one of `lines`, so a block of unsaved lines can be credited to the agent that wrote them
pub fn agents_with_lines(root: &Path, rel: &str, lines: &[&str]) -> Vec<String> {
    let attributed = attributed_agents(root, &[rel.to_string()]);
    if attributed.is_empty() {
        return Vec::new();
    }
    let mut agents: Vec<String> = Vec::new();
    for set in list(root).unwrap_or_default() {
        if !attributed.contains(&set.agent) || agents.contains(&set.agent) {
            continue;
        }
        let kept = set
            .files
            .iter()
            .find(|f| f.path == rel && (f.status == FileStatus::Kept || f.partly_kept));
        let Some(proposed) = kept.and_then(|f| f.proposed.as_deref()) else {
            continue;
        };
        let Ok(Some(text)) = git::read_blob(root, proposed) else {
            continue;
        };
        let suggested: Vec<&str> = text.lines().collect();
        if lines.iter().all(|line| suggested.contains(line)) {
            agents.push(set.agent.clone());
        }
    }
    return agents;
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
                notes: Vec::new(),
                change_set: None,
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
            notes: Vec::new(),
            status: FileStatus::Pending,
            partly_kept: false,
            builds_on: None,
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
                notes: Vec::new(),
                change_set: None,
            },
        )
        .unwrap();

        assert_eq!(second.files.len(), 1);
        assert_eq!(second.files[0].base, original);
        // Both reasons stay: the first as the file's, the second as a note
        assert_eq!(second.files[0].reason, "Tidy the note");
        let reasons: Vec<&str> = second.files[0]
            .notes
            .iter()
            .map(|n| n.reason.as_str())
            .collect();
        assert_eq!(reasons, ["Tidy the note", "Also the last line"]);
        keep(root, &second.id, "Note.md").unwrap();
        assert_eq!(read(root), "one\nTWO\nTHREE\n");
    }

    #[test]
    fn edit_notes_stay_while_their_text_does() {
        let dir = workspace();
        let root = dir.path();
        let note = |find: &str, replace: &str, reason: &str| Note {
            find: Some(find.to_string()),
            replace: Some(replace.to_string()),
            reason: reason.to_string(),
        };
        let first = suggest(
            root,
            &agent(),
            Suggestion {
                path: "Note.md".to_string(),
                operation: Operation::Edit,
                base: disk_blob(root, "Note.md").unwrap(),
                text: Some("ONE\nTWO\nthree\n".to_string()),
                to: None,
                reason: "Shout".to_string(),
                notes: vec![note("one", "ONE", "First"), note("two", "TWO", "Second")],
                change_set: Some("Make it loud".to_string()),
            },
        )
        .unwrap();
        let second = suggest(
            root,
            &agent(),
            Suggestion {
                path: "Note.md".to_string(),
                operation: Operation::Edit,
                base: first.files[0].proposed.clone(),
                text: Some("ONE\nTwo\nTHREE\n".to_string()),
                to: None,
                reason: "Less of it".to_string(),
                notes: vec![note("TWO", "Two", "Softer"), note("three", "THREE", "Last")],
                change_set: None,
            },
        )
        .unwrap();

        let reasons: Vec<&str> = second.files[0]
            .notes
            .iter()
            .map(|n| n.reason.as_str())
            .collect();
        assert_eq!(reasons, ["First", "Softer", "Last"]);
        assert_eq!(second.title, "Make it loud");
    }

    #[test]
    fn a_suggestion_that_changes_nothing_is_dropped() {
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        let unchanged = |base: Option<String>| Suggestion {
            path: "Note.md".to_string(),
            operation: Operation::Edit,
            base,
            text: Some("one\ntwo\nthree\n".to_string()),
            to: None,
            reason: "Nothing".to_string(),
            notes: Vec::new(),
            change_set: None,
        };

        let set = suggest(root, &agent(), unchanged(base)).unwrap();
        assert_eq!(set.pending().count(), 0);
        assert!(list(root).unwrap().is_empty());

        // Going back to the original text withdraws the earlier suggestion
        let first = edit(root, "one\nTWO\nthree\n");
        let set = suggest(root, &agent(), unchanged(first.files[0].proposed.clone())).unwrap();
        assert_eq!(set.pending().count(), 0);
        assert!(open_sets(root).unwrap().is_empty());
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
            notes: Vec::new(),
            change_set: None,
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
                notes: Vec::new(),
                change_set: None,
            },
        )
        .unwrap();
        keep(root, &set.id, "Renamed.md").unwrap();
        assert!(!root.join("Renamed.md").exists());
    }

    const SCHEMA: &str =
        "properties:\n  - name: Status\n    type: select\n    options: [Reading, Done]\n";

    /// A workspace with a database.yaml, and a suggestion for it from `session`
    fn schema_suggestion(
        root: &Path,
        session: &str,
        base: Option<String>,
        text: &str,
    ) -> ChangeSet {
        let agent = Agent {
            name: "Claude Code".to_string(),
            session: session.to_string(),
        };
        return suggest(
            root,
            &agent,
            Suggestion {
                path: "Books/database.yaml".to_string(),
                operation: Operation::Edit,
                base,
                text: Some(text.to_string()),
                to: None,
                reason: format!("From {session}"),
                notes: Vec::new(),
                change_set: Some(format!("Set {session}")),
            },
        )
        .unwrap();
    }

    fn schema_workspace() -> (tempfile::TempDir, Option<String>) {
        let dir = workspace();
        let root = dir.path();
        files::write(root, "Books/database.yaml", SCHEMA).unwrap();
        trust::trust_current(root, &["Books/database.yaml".to_string()]).unwrap();
        let base = disk_blob(root, "Books/database.yaml").unwrap();
        return (dir, base);
    }

    fn read_schema(root: &Path) -> String {
        return fs::read_to_string(root.join("Books/database.yaml")).unwrap();
    }

    #[test]
    fn keeping_on_top_merges_a_suggestion_next_to_another_kept_one() {
        let (dir, base) = schema_workspace();
        let root = dir.path();
        let options = SCHEMA.replace("[Reading, Done]", "[Reading, Done, Dropped]");
        let views = format!("{SCHEMA}views:\n  - name: Inbox\n    columns: [Status]\n");
        let first = schema_suggestion(root, "a", base.clone(), &options);
        let second = schema_suggestion(root, "b", base, &views);

        keep(root, &first.id, "Books/database.yaml").unwrap();
        let error = keep(root, &second.id, "Books/database.yaml").unwrap_err();

        assert!(
            error.contains(ON_TOP_HINT) && error.contains("Set a"),
            "{error}"
        );
        assert_eq!(read_schema(root), options);
        assert!(keep_on_top(root, &second.id, "Books/database.yaml").unwrap());
        assert_eq!(
            read_schema(root),
            format!("{options}views:\n  - name: Inbox\n    columns: [Status]\n")
        );
        assert!(open_sets(root).unwrap().is_empty());
        let trailers = trailers(root, &["Books/database.yaml".to_string()]);
        assert!(
            trailers.contains("Kioku-Session: a") && trailers.contains("Kioku-Session: b"),
            "{trailers}"
        );
    }

    #[test]
    fn keeping_on_top_of_the_same_lines_moves_the_suggestion_onto_the_file_for_review() {
        let (dir, base) = schema_workspace();
        let root = dir.path();
        let first = schema_suggestion(
            root,
            "a",
            base.clone(),
            &SCHEMA.replace("[Reading, Done]", "[Reading, Done, Dropped]"),
        );
        let second = schema_suggestion(
            root,
            "b",
            base,
            &format!(
                "{}views:\n  - name: Inbox\n",
                SCHEMA.replace("[Reading, Done]", "[Reading, Finished]")
            ),
        );
        keep(root, &first.id, "Books/database.yaml").unwrap();
        let kept = read_schema(root);

        assert!(!keep_on_top(root, &second.id, "Books/database.yaml").unwrap());

        // Nothing written; the suggestion now shows against the file as it is
        assert_eq!(read_schema(root), kept);
        let set = open_sets(root).unwrap().remove(0);
        let file = set.pending().next().unwrap();
        assert_eq!(file.base, disk_blob(root, "Books/database.yaml").unwrap());
        let proposed = git::read_blob(root, file.proposed.as_deref().unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(
            proposed,
            format!(
                "{}views:\n  - name: Inbox\n",
                SCHEMA.replace("[Reading, Done]", "[Reading, Finished]")
            )
        );
        keep(root, &set.id, "Books/database.yaml").unwrap();
        assert_eq!(read_schema(root), proposed);
    }

    #[test]
    fn a_suggestion_can_build_on_another_sessions_pending_one() {
        let (dir, base) = schema_workspace();
        let root = dir.path();
        let options = SCHEMA.replace("[Reading, Done]", "[Reading, Done, Dropped]");
        let first = schema_suggestion(root, "a", base, &options);
        let both = format!("{options}views:\n  - name: Inbox\n");
        let second = schema_suggestion(root, "b", first.files[0].proposed.clone(), &both);
        assert_eq!(
            second.files[0].builds_on.as_deref(),
            Some(first.id.as_str())
        );
        assert_eq!(
            others_pending(root, "b", "Books/database.yaml")
                .unwrap()
                .len(),
            1
        );

        let error = keep(root, &second.id, "Books/database.yaml").unwrap_err();
        assert!(
            error.contains("builds on") && error.contains("Set a"),
            "{error}"
        );

        keep(root, &first.id, "Books/database.yaml").unwrap();
        keep(root, &second.id, "Books/database.yaml").unwrap();
        assert_eq!(read_schema(root), both);
    }

    #[test]
    fn line_merge_only_conflicts_on_the_same_lines() {
        let base = ["a\n", "b\n", "c\n"];
        let hunk = |start, end, lines: &[&str]| Hunk {
            start,
            end,
            lines: lines.iter().map(|l| l.to_string()).collect(),
        };
        // Changing b and adding after c, or before b, are both fine
        let (text, is_clean) = merge_hunks(
            &base,
            vec![hunk(1, 2, &["B\n"])],
            vec![hunk(3, 3, &["d\n"])],
        );
        assert_eq!((text.as_str(), is_clean), ("a\nB\nc\nd\n", true));
        let (text, is_clean) = merge_hunks(
            &base,
            vec![hunk(1, 2, &["B\n"])],
            vec![hunk(1, 1, &["x\n"])],
        );
        assert_eq!((text.as_str(), is_clean), ("a\nx\nB\nc\n", true));
        // The same line: the suggestion's text
        let (text, is_clean) = merge_hunks(
            &base,
            vec![hunk(1, 2, &["B\n"])],
            vec![hunk(1, 3, &["Z\n"])],
        );
        assert_eq!((text.as_str(), is_clean), ("a\nZ\n", false));
        // Both adding at one place: the file's lines first
        let (text, is_clean) = merge_hunks(
            &base,
            vec![hunk(3, 3, &["d\n"])],
            vec![hunk(3, 3, &["e\n"])],
        );
        assert_eq!((text.as_str(), is_clean), ("a\nb\nc\nd\ne\n", false));
    }

    #[test]
    fn a_removing_edits_note_stays_while_its_text_is_gone() {
        let dir = workspace();
        let root = dir.path();
        let removal = Note {
            find: Some("two\n".to_string()),
            replace: Some(String::new()),
            reason: "Not needed".to_string(),
        };
        let first = suggest(
            root,
            &agent(),
            Suggestion {
                path: "Note.md".to_string(),
                operation: Operation::Edit,
                base: disk_blob(root, "Note.md").unwrap(),
                text: Some("one\nthree\n".to_string()),
                to: None,
                reason: "Shorter".to_string(),
                notes: vec![removal.clone()],
                change_set: None,
            },
        )
        .unwrap();
        let later = |base: Option<String>, text: &str| Suggestion {
            path: "Note.md".to_string(),
            operation: Operation::Edit,
            base,
            text: Some(text.to_string()),
            to: None,
            reason: "Louder".to_string(),
            notes: Vec::new(),
            change_set: None,
        };

        let second = suggest(
            root,
            &agent(),
            later(first.files[0].proposed.clone(), "ONE\nthree\n"),
        )
        .unwrap();
        assert!(second.files[0].notes.contains(&removal));

        let third = suggest(
            root,
            &agent(),
            later(second.files[0].proposed.clone(), "ONE\ntwo\nthree\n"),
        )
        .unwrap();
        assert!(!third.files[0].notes.contains(&removal));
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
