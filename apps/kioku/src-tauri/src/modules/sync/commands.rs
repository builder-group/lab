//! The app's commands for backing up: connecting a remote, syncing, and the conflicts a sync leaves for the person.

use crate::common::KiokuError;
use crate::environment::git::{self, FileState};
use crate::environment::log;
use crate::environment::workspace::{self, root};
use crate::modules::changes::agent_edits;
use crate::modules::files::{self, trust, version};
use crate::modules::sync::failure::{self, Failure};
use crate::modules::sync::merge::{self, Conflict, Keep};
use crate::modules::sync::remote::{self, Pull, SyncResult, SyncStatus, MERGE_MESSAGE};
use crate::modules::sync::repair;
use crate::modules::sync::sizes::{self, FileSize};
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::names;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::atomic::Ordering;

/// What adding a file of `size` bytes means for the workspace's backup, see `sizes::file_size`
#[tauri::command]
#[specta::specta]
pub fn file_size_for_backup(root_path: String, size: u64) -> Result<FileSize, KiokuError> {
    return Ok(sizes::file_size(&root(&root_path)?, size));
}

#[tauri::command]
#[specta::specta]
pub fn sync_status(root_path: String) -> Result<SyncStatus, KiokuError> {
    return remote::sync_status(&root(&root_path)?).map_err(KiokuError::git);
}

/// Connects the repository at `url` as the backup, after checking this Mac can reach it and that it is empty or
/// already this workspace's, then syncs, sending `BackupProgress` while it uploads. A connect that fails or is
/// stopped with `stop_connecting` keeps no remote and is refused with what happened in words, as `invalid`. One
/// that ends waiting for the person, such as on pages changed on both devices, stays connected.
#[tauri::command]
#[specta::specta]
pub fn connect_backup(root_path: String, url: String) -> Result<SyncResult, KiokuError> {
    let root = root(&root_path)?;
    let url = url.trim();
    if url.is_empty() {
        return Err(KiokuError::invalid("Paste the repository's address"));
    }
    let stop = remote::stop_flag(&root);
    stop.store(false, Ordering::Relaxed);
    let stopped = || {
        KiokuError::invalid(
            "Stopped connecting. Nothing is backed up yet, and Kioku didn't keep the address.",
        )
    };
    let checked = remote::check(&root, url);
    if stop.swap(false, Ordering::Relaxed) {
        return Err(stopped());
    }
    checked.map_err(KiokuError::invalid)?;
    remote::set_remote(&root, url).map_err(KiokuError::git)?;
    let result = sync_now(&root);
    let is_stopped = stop.swap(false, Ordering::Relaxed);
    let host = failure::host_of(url);
    let failed = match &result {
        _ if is_stopped => Some(stopped().message),
        Ok(SyncResult::Offline { .. }) => Some(format!(
            "Lost the connection to {host} while backing up. Check the internet connection, then connect again."
        )),
        Ok(SyncResult::SignIn { message } | SyncResult::Failed { message }) => {
            Some(message.clone())
        }
        Ok(_) => None,
        Err(e) => {
            // Git's own words are for whoever looks into it, not the person connecting
            log::note(format_args!("Connecting a backup failed: {}", e.message));
            Some(format!(
                "Couldn't back up to {host}. Nothing was kept; try connecting again."
            ))
        }
    };
    if let Some(message) = failed {
        remote::remove_remote(&root).map_err(KiokuError::git)?;
        return Err(KiokuError::invalid(message));
    }
    return result;
}

/// Stops a `connect_backup` that is running for the workspace, such as a long first upload
#[tauri::command]
#[specta::specta]
pub fn stop_connecting(root_path: String) -> Result<(), KiokuError> {
    remote::stop_flag(&root(&root_path)?).store(true, Ordering::Relaxed);
    return Ok(());
}

/// Stops backing up: versions stay on this Mac, and the repository keeps what it has
#[tauri::command]
#[specta::specta]
pub fn stop_backup(root_path: String) -> Result<(), KiokuError> {
    return remote::remove_remote(&root(&root_path)?).map_err(KiokuError::git);
}

/// Fetches, brings the other device's versions in and pushes. Holds the lock only for the local steps, so saves
/// don't wait for the network. When the other device pushed in between, it goes round once more.
#[tauri::command]
#[specta::specta]
pub fn sync(root_path: String) -> Result<SyncResult, KiokuError> {
    let root = root(&root_path)?;
    // A stop meant for a connect that ended before it arrived
    remote::stop_flag(&root).store(false, Ordering::Relaxed);
    return sync_now(&root);
}

fn sync_now(root: &Path) -> Result<SyncResult, KiokuError> {
    let root = root.to_path_buf();
    if remote::remote_url(&root).is_none() {
        return Ok(SyncResult::Synced { pulled: false });
    }
    if version::is_newer(&root) {
        return Ok(SyncResult::Failed {
            message: remote::NEWER.to_string(),
        });
    }
    let mut pulled_before = false;
    for attempt in 0..2 {
        if let Some(failure) = remote::fetch(&root).map_err(KiokuError::git)? {
            return Ok(failure);
        }
        let pulled = match locked_change(&root, || remote::pull(&root))? {
            Pull::Done(result) => return Ok(result),
            Pull::Push { pulled, moved } => {
                if let Some((from, to)) = moved {
                    repair::local_edits(&root, &from, &to).map_err(KiokuError::git)?;
                }
                pulled || pulled_before
            }
        };
        match push_now(&root, pulled)? {
            PushEnd::Behind if attempt == 0 => pulled_before = pulled,
            PushEnd::Behind => return Ok(SyncResult::from_failure(Failure::Behind)),
            PushEnd::Done(result) => return Ok(result),
        }
    }
    unreachable!();
}

enum PushEnd {
    Done(SyncResult),
    Behind,
}

fn push_now(root: &Path, pulled: bool) -> Result<PushEnd, KiokuError> {
    return match remote::push(root).map_err(KiokuError::git)? {
        None => {
            remote::remove_upload_branch(root);
            Ok(PushEnd::Done(SyncResult::Synced { pulled }))
        }
        Some(Failure::Behind) => Ok(PushEnd::Behind),
        Some(failure) => Ok(PushEnd::Done(SyncResult::from_failure(failure))),
    };
}

/// Runs a step that changes files through git under the workspace's lock, then brings the index and the records up
/// to date, since git changed the files
fn locked_change<T>(
    root: &Path,
    step: impl FnOnce() -> Result<T, String>,
) -> Result<T, KiokuError> {
    return workspace::locked(root, || {
        let result = step();
        after_git_changed_files(root);
        return result.map_err(KiokuError::git);
    });
}

/// Brings the index and the records up to date after git changed files, under the workspace's lock. What git did
/// stands either way, so a record that fails to prune is only logged: its entries match the version and the next
/// change prunes them.
fn after_git_changed_files(root: &Path) {
    // The index reads changed pages by their stamps before the watcher tells of them
    files::fresh::rescan(root);
    let pruned =
        trust::prune_clean_locked(root).and_then(|()| agent_edits::prune_attribution_locked(root));
    if let Err(error) = pruned {
        log::note(format_args!(
            "Kioku's records weren't pruned after a sync: {error}"
        ));
    }
}

// MARK: - Conflicts

/// The files a sync couldn't merge, each changed on both devices: this device's versions are `ours`, the other
/// device's `theirs`, and `base` the last version both had
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncConflicts {
    pub ours: String,
    pub theirs: String,
    pub base: Option<String>,
    pub files: Vec<ConflictFile>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFile {
    /// From the workspace's folder
    pub path: String,
    /// What this device did to it since `base`
    pub here: FileState,
    /// What the other device did to it
    pub there: FileState,
    /// Both sides are text, so they show and can be edited
    pub is_text: bool,
    /// Both sides have the file and it can have a copy, unlike a `database.yaml` or `kioku.yaml`
    pub can_keep_both: bool,
}

/// The conflicts between this device's versions and the other device's as last fetched, `None` without any
#[tauri::command]
#[specta::specta]
pub fn sync_conflicts(root_path: String) -> Result<Option<SyncConflicts>, KiokuError> {
    let root = root(&root_path)?;
    let Some((ours, theirs)) = diverged(&root)? else {
        return Ok(None);
    };
    let merged = merge::merge(&root, &ours, &theirs).map_err(KiokuError::git)?;
    if merged.conflicts.is_empty() {
        return Ok(None);
    }
    let prefix = workspace::get(&root).prefix().map_err(KiokuError::git)?;
    let base = git::run(&root, &["merge-base", &ours, &theirs])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string());
    let mut files = Vec::new();
    for conflict in &merged.conflicts {
        let Some(path) = conflict.path.strip_prefix(prefix.as_str()) else {
            return Err(KiokuError::invalid(format!(
                "{} is outside this workspace's folder and changed on both devices. Resolve it with git.",
                conflict.path
            )));
        };
        let name = names::name_of(path);
        let is_settings = names::is_database_file(path) || name == SETTINGS_FILE;
        files.push(ConflictFile {
            path: path.to_string(),
            here: state_of(conflict, &conflict.ours),
            there: state_of(conflict, &conflict.theirs),
            is_text: is_text(&root, conflict),
            can_keep_both: conflict.ours.is_some() && conflict.theirs.is_some() && !is_settings,
        });
    }
    return Ok(Some(SyncConflicts {
        ours,
        theirs,
        base,
        files,
    }));
}

/// The text to start from when the person edits a conflict: both devices' text, merged where it merges
#[tauri::command]
#[specta::specta]
pub fn conflict_draft(
    root_path: String,
    ours: String,
    theirs: String,
    path: String,
) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let conflict = find_conflict(&root, &ours, &theirs, &path)?;
    return merge::draft(&root, &conflict).map_err(KiokuError::git);
}

/// What the person chose for a file in conflict
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ConflictChoice {
    pub path: String,
    pub keep: ConflictKeep,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum ConflictKeep {
    /// This Mac's file
    Here,
    /// The other device's file
    There,
    /// This Mac's file, and the other device's as a copy beside it
    Both,
    /// The text the person wrote
    Edited { text: String },
}

/// How resolving conflicts ended: the sync's result, and where Keep both put the other device's copies
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Resolved {
    pub result: SyncResult,
    /// From the workspace's folder, such as `Daily/2026-11-30 (other device).md`
    pub copies: Vec<String>,
}

/// Saves the merge with each conflict resolved as chosen, both devices' versions as its parents, brings the files
/// to it and pushes. Refused when this Mac saved a version since the person looked, so a choice never applies to
/// pages they didn't see.
#[tauri::command]
#[specta::specta]
pub fn resolve_conflicts(
    root_path: String,
    ours: String,
    theirs: String,
    choices: Vec<ConflictChoice>,
) -> Result<Resolved, KiokuError> {
    let root = root(&root_path)?;
    let prefix = workspace::get(&root).prefix().map_err(KiokuError::git)?;
    let mut copies = Vec::new();
    let result = resolve_and_push(&root, &ours, &theirs, &choices, &mut copies)?;
    let copies = copies
        .iter()
        .filter_map(|path| path.strip_prefix(prefix.as_str()).map(String::from))
        .collect();
    return Ok(Resolved { result, copies });
}

fn resolve_and_push(
    root: &Path,
    ours: &str,
    theirs: &str,
    choices: &[ConflictChoice],
    copies: &mut Vec<String>,
) -> Result<SyncResult, KiokuError> {
    let root = root.to_path_buf();
    let prefix = workspace::get(&root).prefix().map_err(KiokuError::git)?;
    let resolved = workspace::locked(&root, || {
        version::check(&root)?;
        let head = git::run_ok(&root, &["rev-parse", "HEAD"]).map_err(KiokuError::git)?;
        if head.trim() != ours {
            return Err(KiokuError::invalid(
                "This Mac saved a version while you chose. Look at the pages again.",
            ));
        }
        let keeps: Vec<(String, Keep)> = choices
            .iter()
            .map(|choice| {
                let keep = match &choice.keep {
                    ConflictKeep::Here => Keep::Ours,
                    ConflictKeep::There => Keep::Theirs,
                    ConflictKeep::Both => Keep::Both,
                    ConflictKeep::Edited { text } => Keep::Text(text.clone()),
                };
                return (format!("{prefix}{}", choice.path), keep);
            })
            .collect();
        let (tree, made) = merge::resolve(&root, ours, theirs, &keeps)?;
        *copies = made;
        let message = format!("{MERGE_MESSAGE}\n\n{}", choices_text(choices));
        let commit =
            merge::commit_merge(&root, &tree, ours, theirs, &message).map_err(KiokuError::git)?;
        let moved = remote::move_to(&root, &commit);
        after_git_changed_files(&root);
        return moved.map_err(KiokuError::git);
    })?;
    if let Some(waiting) = resolved {
        return Ok(waiting);
    }
    return match push_now(&root, true)? {
        PushEnd::Done(result) => Ok(result),
        // The other device synced again meanwhile: the next sync merges that in and pushes both
        PushEnd::Behind => sync_now(&root),
    };
}

/// A line per choice for the merge's message, such as `Groceries.md: kept this Mac's`
fn choices_text(choices: &[ConflictChoice]) -> String {
    return choices
        .iter()
        .map(|choice| {
            let kept = match choice.keep {
                ConflictKeep::Here => "kept this Mac's",
                ConflictKeep::There => "kept the other device's",
                ConflictKeep::Both => "kept both",
                ConflictKeep::Edited { .. } => "edited",
            };
            return format!("{}: {kept}", choice.path);
        })
        .collect::<Vec<_>>()
        .join("\n");
}

/// HEAD and the remote's branch when each has versions the other lacks
fn diverged(root: &Path) -> Result<Option<(String, String)>, KiokuError> {
    if remote::remote_url(root).is_none() {
        return Ok(None);
    }
    let found = || -> Result<Option<(String, String)>, String> {
        let Some(ours) = remote::commit_of(root, "HEAD")? else {
            return Ok(None);
        };
        let branch = remote::current_branch(root)?;
        let Some(theirs) = remote::commit_of(root, &format!("{}/{branch}", remote::REMOTE))? else {
            return Ok(None);
        };
        if git::is_ancestor(root, &ours, &theirs)? || git::is_ancestor(root, &theirs, &ours)? {
            return Ok(None);
        }
        return Ok(Some((ours, theirs)));
    };
    return found().map_err(KiokuError::git);
}

fn find_conflict(
    root: &Path,
    ours: &str,
    theirs: &str,
    path: &str,
) -> Result<Conflict, KiokuError> {
    let prefix = workspace::get(root).prefix().map_err(KiokuError::git)?;
    let full = format!("{prefix}{path}");
    let merged = merge::merge(root, ours, theirs).map_err(KiokuError::git)?;
    return merged
        .conflicts
        .into_iter()
        .find(|c| c.path == full)
        .ok_or_else(|| KiokuError::not_found(format!("{path} isn't in conflict any more")));
}

fn state_of(conflict: &Conflict, side: &Option<String>) -> FileState {
    return match (&conflict.base, side) {
        (None, _) => FileState::Added,
        (Some(_), None) => FileState::Deleted,
        (Some(_), Some(_)) => FileState::Modified,
    };
}

/// Whether every side there is reads as text: UTF-8 without NUL bytes, at most a few MB
fn is_text(root: &Path, conflict: &Conflict) -> bool {
    let sides = [&conflict.ours, &conflict.theirs];
    return sides.into_iter().flatten().all(|blob| {
        let Ok(Some(bytes)) = git::read_blob_bytes(root, blob) else {
            return false;
        };
        return bytes.len() <= 8 * 1024 * 1024
            && !bytes.contains(&0)
            && std::str::from_utf8(&bytes).is_ok();
    });
}
