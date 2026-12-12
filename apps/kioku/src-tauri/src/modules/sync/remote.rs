//! The backup remote, `origin`: where syncing stands, checking an address before connecting it, fetching, bringing
//! the other device's versions in and pushing. Fetching and pushing talk to the network and run without the
//! workspace's lock; `pull` changes files and runs under it.

use crate::environment::git::{
    self, is_ancestor, run, run_ok, run_streamed, run_with_input, status, try_has_commits,
    TRANSFER_SILENCE,
};
use crate::environment::{events, workspace};
use crate::modules::changes::agent_edits;
use crate::modules::history::git::identity_args;
use crate::modules::sync::failure::{self, Failure};
use crate::modules::sync::merge;
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::versions;
use serde::Serialize;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

pub const REMOTE: &str = "origin";

/// The message of a version that brings another device's versions together with this one's
pub const MERGE_MESSAGE: &str = "Synced with another device";

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub remote: Option<String>,
    /// Versions on this computer that the remote doesn't have yet, all of them without a remote
    pub ahead: u32,
    /// Versions on the remote, as of the last sync, that this computer doesn't have yet
    pub behind: u32,
    /// The branch versions are saved on, shown at the tip of the version graph; `None` on a detached HEAD
    pub branch: Option<String>,
    /// Whether `branch` is the workspace's main one: the remote's HEAD, else `main` or `master`. Also true
    /// when there's no telling, so the footer names a branch only when it is clearly another one.
    pub is_default_branch: bool,
}

/// How a sync ended
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum SyncResult {
    /// `pulled` is true when versions from the remote changed files here
    Synced { pulled: bool },
    /// No network or no answer from the remote: versions wait here and the next sync takes them
    Offline { message: String },
    /// Files both devices changed in ways that don't merge, waiting for the person to choose
    Conflict { files: u32 },
    /// Edits here not in a version yet, the person's or credited ones, in files the other device changed too
    Unsaved { paths: Vec<String> },
    /// The remote turned down this Mac's credentials, with what to do
    SignIn { message: String },
    /// Anything else the person has to act on, in plain words
    Failed { message: String },
}

impl SyncResult {
    pub fn from_failure(failure: Failure) -> SyncResult {
        return match failure {
            Failure::Offline(message) => SyncResult::Offline { message },
            Failure::SignIn(message) => SyncResult::SignIn { message },
            Failure::Failed(message) => SyncResult::Failed { message },
            Failure::Behind => SyncResult::Failed {
                message: "The other device synced at the same time. Kioku tries again on its own."
                    .to_string(),
            },
        };
    }
}

pub fn remote_url(root: &Path) -> Option<String> {
    return run(root, &["remote", "get-url", REMOTE])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string())
        .filter(|url| !url.is_empty());
}

pub fn sync_status(root: &Path) -> Result<SyncStatus, String> {
    let remote = remote_url(root);
    let branch = current_branch(root).ok().filter(|b| !b.is_empty());
    let is_default_branch = match (&branch, default_branch(root)) {
        (Some(branch), Some(default)) => *branch == default,
        _ => true,
    };
    if !try_has_commits(root)? {
        return Ok(SyncStatus {
            remote,
            ahead: 0,
            behind: 0,
            branch,
            is_default_branch,
        });
    }
    let counts = match (&remote, &branch) {
        (Some(_), Some(branch)) => {
            let range = format!("HEAD...{REMOTE}/{branch}");
            Some(run(root, &["rev-list", "--left-right", "--count", &range])?).filter(|o| o.ok)
        }
        _ => None,
    };
    let (ahead, behind) = if let Some(counts) = counts {
        let mut parts = counts
            .stdout
            .split_whitespace()
            .map(|n| n.parse().unwrap_or(0));
        (parts.next().unwrap_or(0), parts.next().unwrap_or(0))
    } else {
        // No remote, or never pushed: everything is ahead
        let all = run_ok(root, &["rev-list", "--count", "HEAD"]).unwrap_or_default();
        (all.trim().parse().unwrap_or(0), 0)
    };
    return Ok(SyncStatus {
        remote,
        ahead,
        behind,
        branch,
        is_default_branch,
    });
}

/// The remote's HEAD when a clone or `remote set-head` recorded it, else `main` or `master` when one exists
fn default_branch(root: &Path) -> Option<String> {
    let remote_head = run(
        root,
        &["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"],
    )
    .ok()
    .filter(|o| o.ok)
    .and_then(|o| o.stdout.trim().strip_prefix("origin/").map(String::from));
    if remote_head.is_some() {
        return remote_head;
    }
    return ["main", "master"]
        .into_iter()
        .find(|name| git::rev(root, &format!("refs/heads/{name}")).is_ok_and(|b| b.is_some()))
        .map(String::from);
}

pub fn current_branch(root: &Path) -> Result<String, String> {
    return Ok(run_ok(root, &["symbolic-ref", "--short", "HEAD"])?
        .trim()
        .to_string());
}

// MARK: - Connecting

/// Checks that `url` is a repository this Mac can reach and that it can hold this workspace's backup: empty, or
/// already this workspace's. Allows Git Credential Manager's sign-in window, the only call that does, so it waits
/// as long as the person takes there, and fails with `git::STOPPED` when they stop connecting.
pub fn check(root: &Path, url: &str) -> Result<(), String> {
    if url.starts_with('-') || url.chars().any(char::is_whitespace) {
        return Err("That doesn't read as a repository address. It looks like https://github.com/you/notes.git or git@github.com:you/notes.git.".to_string());
    }
    let stop = stop_flag(root);
    let env = [("GCM_INTERACTIVE", "auto")];
    let ls_remote = ["ls-remote", "--heads", "--", url];
    let output = run_streamed(root, &ls_remote, &env, &stop, None, &mut |_| {})?;
    if !output.ok {
        return Err(match failure::classify(&output.stderr, url) {
            Failure::Offline(_) => format!(
                "Can't reach {}. Check the internet connection and the address, then try again.",
                failure::host_of(url)
            ),
            Failure::SignIn(message) | Failure::Failed(message) => message,
            Failure::Behind => output.stderr,
        });
    }
    let heads: Vec<(&str, &str)> = output
        .stdout
        .lines()
        .filter_map(|line| line.split_once('\t'))
        .collect();
    if heads.is_empty() || !try_has_commits(root)? {
        return Ok(());
    }
    // A repository with versions must share this workspace's history, such as one another device backs up to
    let branch = current_branch(root)?;
    let wanted = format!("refs/heads/{branch}");
    let Some((tip, _)) = heads.iter().find(|(_, name)| *name == wanted) else {
        return Err(not_this_workspace());
    };
    let fetch = ["fetch", "--progress", "--", url, &wanted];
    let fetched = run_streamed(
        root,
        &fetch,
        &[],
        &stop,
        Some(TRANSFER_SILENCE),
        &mut |_| {},
    )?;
    if !fetched.ok {
        return Err(failure_message(&fetched.stderr, url));
    }
    let related = run(root, &["merge-base", "HEAD", tip])?;
    if !related.ok {
        return Err(not_this_workspace());
    }
    return Ok(());
}

fn not_this_workspace() -> String {
    return "This repository already holds something else. Use a new, empty repository, or the one this workspace is backed up to.".to_string();
}

fn failure_message(stderr: &str, url: &str) -> String {
    return match failure::classify(stderr, url) {
        Failure::Offline(message) | Failure::SignIn(message) | Failure::Failed(message) => message,
        Failure::Behind => stderr.to_string(),
    };
}

pub fn set_remote(root: &Path, url: &str) -> Result<(), String> {
    if remote_url(root).is_some() {
        run_ok(root, &["remote", "set-url", REMOTE, url])?;
    } else {
        run_ok(root, &["remote", "add", REMOTE, url])?;
    }
    return Ok(());
}

pub fn remove_remote(root: &Path) -> Result<(), String> {
    if remote_url(root).is_some() {
        run_ok(root, &["remote", "remove", REMOTE])?;
    }
    return Ok(());
}

// MARK: - Syncing

/// Fetches the remote's versions, returning the result to report when that fails. Fails with `git::STOPPED` when
/// the person stops connecting.
pub fn fetch(root: &Path) -> Result<Option<SyncResult>, String> {
    let url = remote_url(root).unwrap_or_default();
    let stop = stop_flag(root);
    let fetch = run_streamed(
        root,
        &["fetch", "--progress", "--prune", REMOTE],
        &[],
        &stop,
        Some(TRANSFER_SILENCE),
        &mut |_| {},
    )?;
    return Ok(
        (!fetch.ok).then(|| SyncResult::from_failure(failure::classify(&fetch.stderr, &url)))
    );
}

// MARK: - Stopping and progress

/// Whether the person asked to stop connecting the workspace's backup, which the long git calls of a sync check.
/// Kept in the workspace's entry of the registry, so every way of writing its path finds the same flag.
#[derive(Default)]
struct SyncStop(Arc<AtomicBool>);

/// The flag that stops `root`'s checks, fetches and pushes while it is set
pub fn stop_flag(root: &Path) -> Arc<AtomicBool> {
    return workspace::get(root).state::<SyncStop>().0.clone();
}

/// How far an upload of versions is, sent as `backup-progress` events while a sync pushes: "Uploading 3.1 GB… 40%"
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct BackupProgress {
    /// The workspace's folder, as the window opened it
    pub root: String,
    /// The size of the files the upload holds, from those in versions the remote doesn't have yet
    pub bytes: usize,
    /// How much is sent, 0 to 100, `None` while git is still getting the upload ready
    pub percent: Option<u8>,
}

/// Tells the window how far an upload of `total` bytes is, `sent` before this push and `push_bytes` in it, from
/// git's progress `line`
fn report(root: &Path, total: u64, sent: u64, push_bytes: u64, line: Option<&str>) {
    let percent = line.and_then(writing_percent).map(|p| {
        let done = sent + push_bytes * u64::from(p) / 100;
        return (done * 100 / total.max(1)).min(100) as u8;
    });
    events::emit(&BackupProgress {
        root: root.to_string_lossy().to_string(),
        bytes: total as usize,
        percent,
    });
}

/// The percentage of `Writing objects:  40% (4/10), 1.20 MiB | 2.00 MiB/s`, `None` for any other line
fn writing_percent(line: &str) -> Option<u8> {
    let rest = line.strip_prefix("Writing objects:")?;
    let (number, _) = rest.trim_start().split_once('%')?;
    return number.trim().parse().ok();
}

/// What `pull` leaves to do
#[derive(Debug)]
pub enum Pull {
    Done(SyncResult),
    /// `moved` is the versions the pull moved the branch from and to, `None` when it didn't
    Push {
        pulled: bool,
        moved: Option<(String, String)>,
    },
}

/// What a sync says where either side is in a version of the format this build doesn't know
pub const NEWER: &str =
    "A newer Kioku saved this workspace on another device. Update Kioku on this one to sync.";

/// Whether the workspace as of the commit `id` is in a version of the format this build doesn't know
fn is_newer_at(root: &Path, id: &str) -> Result<bool, String> {
    let prefix = workspace::get(root).prefix()?;
    let settings = run(root, &["show", &format!("{id}:{prefix}{SETTINGS_FILE}")])?;
    return Ok(settings.ok && versions::is_newer(&settings.stdout));
}

/// Brings the fetched versions in: a fast-forward when only the other device saved versions, else a merge with
/// both devices' versions as its parents. Files change only when every conflict is resolved and no edit here that
/// isn't in a version yet is in a file the merge changes. Only local steps, no network.
pub fn pull(root: &Path) -> Result<Pull, String> {
    let branch = current_branch(root)?;
    let remote_ref = format!("{REMOTE}/{branch}");
    let Some(theirs) = commit_of(root, &remote_ref)? else {
        return Ok(Pull::Push {
            pulled: false,
            moved: None,
        });
    };
    // Also where it would only add versions: a folder in a version this build doesn't know is never written
    if is_newer_at(root, &theirs)? {
        return Ok(Pull::Done(SyncResult::Failed {
            message: NEWER.to_string(),
        }));
    }
    // Only a branch that surely has no versions may take the remote's: one whose versions git didn't list in time
    // would lose them from the branch
    if !try_has_commits(root)? {
        // A folder without versions joins the backup. Git refuses if a local file would be overwritten.
        let checkout = run(root, &["checkout", "-q", "-B", &branch, &remote_ref])?;
        if !checkout.ok {
            return Ok(Pull::Done(SyncResult::Failed {
                message: checkout.stderr,
            }));
        }
        run(root, &["branch", "-q", "-u", &remote_ref]).ok();
        return Ok(Pull::Done(SyncResult::Synced { pulled: true }));
    }
    let ours = commit_of(root, "HEAD")?.ok_or("No version here")?;
    if is_ancestor(root, &theirs, &ours)? {
        return Ok(Pull::Push {
            pulled: false,
            moved: None,
        });
    }
    let target = if is_ancestor(root, &ours, &theirs)? {
        theirs
    } else {
        let merged = merge::merge(root, &ours, &theirs)?;
        if !merged.conflicts.is_empty() {
            return Ok(Pull::Done(SyncResult::Conflict {
                files: merged.conflicts.len() as u32,
            }));
        }
        let tree = merge::repaired(root, &ours, &theirs, &merged.tree)?;
        merge::commit_merge(root, &tree, &ours, &theirs, MERGE_MESSAGE)?
    };
    if let Some(waiting) = move_to(root, &target)? {
        return Ok(Pull::Done(waiting));
    }
    return Ok(Pull::Push {
        pulled: true,
        moved: Some((ours, target)),
    });
}

/// Moves the branch and the files to `target`, a version after the current one, keeping every edit not in a
/// version. Returns what waits for the person instead when such an edit is in a file `target` changes, with the
/// outside changes among them credited, so the version saved before the next sync holds them. The caller holds the
/// workspace's lock.
pub fn move_to(root: &Path, target: &str) -> Result<Option<SyncResult>, String> {
    let incoming = run_ok(
        root,
        &["diff", "--name-only", "--relative", "-z", "HEAD", target],
    )?;
    let incoming: Vec<&str> = incoming.split('\0').filter(|p| !p.is_empty()).collect();
    let dirty: Vec<String> = status(root)?.into_iter().map(|e| e.path).collect();
    let overlap: Vec<String> = incoming
        .iter()
        .filter(|path| dirty.iter().any(|d| d == *path))
        .map(|p| p.to_string())
        .collect();
    if !overlap.is_empty() {
        agent_edits::credit_outside_at(root, &overlap)?;
        return Ok(Some(SyncResult::Unsaved { paths: overlap }));
    }
    let moved = run(root, &["merge", "--ff-only", "-q", target])?;
    if !moved.ok {
        return Ok(Some(SyncResult::Failed {
            message: moved.stderr,
        }));
    }
    return Ok(None);
}

/// Pushes local versions, in parts when they are too large for one upload, returning why when that fails.
/// `Failure::Behind` means the remote has new versions, which the caller pulls before pushing again.
pub fn push(root: &Path) -> Result<Option<Failure>, String> {
    let url = remote_url(root).unwrap_or_default();
    let branch = current_branch(root)?;
    let outgoing = outgoing(root)?;
    if failure::host_of(&url) == "github.com" {
        let too_large: Vec<String> = outgoing
            .iter()
            .filter(|o| o.size > GITHUB_LARGEST_FILE)
            .map(|o| o.path.clone())
            .collect();
        if !too_large.is_empty() {
            return Ok(Some(Failure::Failed(failure::too_large_message(
                &too_large,
            ))));
        }
    }
    let total: u64 = outgoing.iter().map(|o| o.size).sum();
    report(root, total, 0, 0, None);
    let mut sent = 0;
    if total > upload_part_bytes() {
        match push_in_parts(root, &url, &outgoing, total)? {
            Parts::Failed(failure) => return Ok(Some(failure)),
            Parts::Sent(bytes) => sent = bytes,
        }
    }
    let push = push_reporting(
        root,
        &["push", "--progress", "-u", REMOTE, &branch],
        (total, sent, total - sent),
    )?;
    return Ok((!push.ok).then(|| failure::classify(&push.stderr, &url)));
}

/// A push that reports how far it is, `bytes` being the whole upload's size, what parts before sent and what this
/// push holds. Stops when the person stops connecting.
fn push_reporting(
    root: &Path,
    args: &[&str],
    bytes: (u64, u64, u64),
) -> Result<git::GitOutput, String> {
    let (total, sent, push_bytes) = bytes;
    let stop = stop_flag(root);
    return run_streamed(
        root,
        args,
        &[],
        &stop,
        Some(TRANSFER_SILENCE),
        &mut |line| {
            if writing_percent(line).is_some() {
                report(root, total, sent, push_bytes, Some(line));
            }
        },
    );
}

/// GitHub refuses a file over 100 MB
pub const GITHUB_LARGEST_FILE: u64 = 100 * 1024 * 1024;

/// GitHub refuses an upload over 2 GB, so larger backups go up in parts of at most 1 GB. `KIOKU_UPLOAD_PART_BYTES`
/// sets another size, for tests.
fn upload_part_bytes() -> u64 {
    return std::env::var("KIOKU_UPLOAD_PART_BYTES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(1024 * 1024 * 1024);
}

/// A file in versions the remote doesn't have yet
struct Outgoing {
    blob: String,
    /// From the checkout's top
    path: String,
    size: u64,
}

/// The files in versions here that the remote has none of yet, by blob, with their sizes
fn outgoing(root: &Path) -> Result<Vec<Outgoing>, String> {
    let has_remote_versions = run(root, &["for-each-ref", "--count=1", "refs/remotes/origin"])
        .map(|o| o.ok && !o.stdout.trim().is_empty())
        .unwrap_or(false);
    let mut args = vec!["rev-list", "--objects", "HEAD"];
    if has_remote_versions {
        args.extend(["--not", "--remotes=origin"]);
    }
    let listed = run_ok(root, &args)?;
    let mut paths = std::collections::HashMap::new();
    let mut ids = Vec::new();
    for line in listed.lines() {
        if let Some((id, path)) = line.split_once(' ') {
            paths.insert(id.to_string(), path.to_string());
            ids.extend_from_slice(id.as_bytes());
            ids.push(b'\n');
        }
    }
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let check = &[
        "cat-file",
        "--batch-check=%(objectname) %(objecttype) %(objectsize)",
    ];
    let output = run_with_input(root, check, Some(&ids))?;
    if !output.ok {
        return Err(output.stderr);
    }
    let mut files = Vec::new();
    for line in output.stdout.lines() {
        let mut fields = line.split(' ');
        let (Some(id), Some("blob"), Some(size)) = (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        files.push(Outgoing {
            blob: id.to_string(),
            path: paths.get(id).cloned().unwrap_or_default(),
            size: size.parse().unwrap_or(0),
        });
    }
    return Ok(files);
}

/// Uploads the outgoing files in parts below the upload limit before the versions themselves, each part a commit of
/// its files on a branch of its own, `kioku-upload`, built on the part before. The versions' push then sends only
/// what the parts left out, and the branch is deleted after.
fn push_in_parts(root: &Path, url: &str, files: &[Outgoing], total: u64) -> Result<Parts, String> {
    let limit = upload_part_bytes();
    let mut parts: Vec<Vec<&Outgoing>> = vec![Vec::new()];
    let mut size = 0;
    for file in files {
        if size + file.size > limit && !parts.last().is_some_and(Vec::is_empty) {
            parts.push(Vec::new());
            size = 0;
        }
        size += file.size;
        parts.last_mut().unwrap().push(file);
    }
    let mut parent: Option<String> = None;
    let mut sent = 0;
    for (n, part) in parts.iter().enumerate() {
        let part_bytes: u64 = part.iter().map(|file| file.size).sum();
        let entries: Vec<(String, Option<String>)> = part
            .iter()
            .map(|file| (format!("part/{}", file.blob), Some(file.blob.clone())))
            .collect();
        let tree = tree_of(root, &entries)?;
        let message = format!("Upload part {} of {}", n + 1, parts.len());
        let mut args = vec!["commit-tree", tree.as_str(), "-m", message.as_str()];
        if let Some(parent) = &parent {
            args.extend(["-p", parent.as_str()]);
        }
        let commit = with_identity(root, &args)?;
        let refspec = format!("{commit}:refs/heads/{UPLOAD_BRANCH}");
        let push = push_reporting(
            root,
            &["push", "--progress", "--force", REMOTE, &refspec],
            (total, sent, part_bytes),
        )?;
        if !push.ok {
            return Ok(Parts::Failed(failure::classify(&push.stderr, url)));
        }
        sent += part_bytes;
        parent = Some(commit);
    }
    return Ok(Parts::Sent(sent));
}

/// How uploading in parts ended
enum Parts {
    /// Every part is on the remote, with the bytes they held
    Sent(u64),
    Failed(Failure),
}

const UPLOAD_BRANCH: &str = "kioku-upload";

/// Deletes the upload branch from the remote after a push in parts. Not finding it is fine.
pub fn remove_upload_branch(root: &Path) {
    let has_branch =
        commit_of(root, &format!("{REMOTE}/{UPLOAD_BRANCH}")).is_ok_and(|c| c.is_some());
    if has_branch {
        run(root, &["push", "-q", REMOTE, "--delete", UPLOAD_BRANCH]).ok();
    }
}

/// A tree of `entries` alone
fn tree_of(root: &Path, entries: &[(String, Option<String>)]) -> Result<String, String> {
    let empty = run_ok(root, &["hash-object", "-t", "tree", "-w", "--stdin"])?;
    return merge::tree_with_entries(root, empty.trim(), entries);
}

fn with_identity(root: &Path, args: &[&str]) -> Result<String, String> {
    let mut all = identity_args(root);
    all.extend(args);
    return Ok(run_ok(root, &all)?.trim().to_string());
}

/// The commit `name` points at, `None` when there's no such branch
pub fn commit_of(root: &Path, name: &str) -> Result<Option<String>, String> {
    return git::rev(root, &format!("{name}^{{commit}}"));
}
