//! The backup remote, `origin`: where syncing stands, checking an address before connecting it, fetching, bringing
//! the other device's versions in and pushing. Fetching and pushing talk to the network and run without the
//! workspace's lock; `pull` changes files and runs under it.

use crate::environment::git::{has_commits, run, run_ok, run_with_env, run_with_input, status};
use crate::modules::files::trust;
use crate::modules::sync::failure::{self, Failure};
use crate::modules::sync::merge;
use serde::Serialize;
use std::path::Path;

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
    /// Edits here not in a version yet, in files the other device changed too
    Unsaved { paths: Vec<String> },
    /// Changes made outside Kioku waiting for review, in files the other device changed too
    Review { paths: Vec<String> },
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
    if !has_commits(root) {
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
        .find(|name| {
            let reference = format!("refs/heads/{name}");
            return run(root, &["rev-parse", "-q", "--verify", &reference])
                .map(|o| o.ok)
                .unwrap_or(false);
        })
        .map(String::from);
}

pub fn current_branch(root: &Path) -> Result<String, String> {
    return Ok(run_ok(root, &["symbolic-ref", "--short", "HEAD"])?
        .trim()
        .to_string());
}

// MARK: - Connecting

/// Checks that `url` is a repository this Mac can reach and that it can hold this workspace's backup: empty, or
/// already this workspace's. Allows Git Credential Manager's sign-in window, the only call that does.
pub fn check(root: &Path, url: &str) -> Result<(), String> {
    if url.starts_with('-') || url.chars().any(char::is_whitespace) {
        return Err("That doesn't read as a repository address. It looks like https://github.com/you/notes.git or git@github.com:you/notes.git.".to_string());
    }
    let env = [("GCM_INTERACTIVE", "auto")];
    let output = run_with_env(root, &["ls-remote", "--heads", "--", url], None, &env)?;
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
    if heads.is_empty() || !has_commits(root) {
        return Ok(());
    }
    // A repository with versions must share this workspace's history, such as one another device backs up to
    let branch = current_branch(root)?;
    let wanted = format!("refs/heads/{branch}");
    let Some((tip, _)) = heads.iter().find(|(_, name)| *name == wanted) else {
        return Err(not_this_workspace());
    };
    let fetched = run(root, &["fetch", "-q", "--", url, &wanted])?;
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

/// Fetches the remote's versions, returning the result to report when that fails
pub fn fetch(root: &Path) -> Result<Option<SyncResult>, String> {
    let url = remote_url(root).unwrap_or_default();
    let fetch = run(root, &["fetch", "-q", "--prune", REMOTE])?;
    return Ok(
        (!fetch.ok).then(|| SyncResult::from_failure(failure::classify(&fetch.stderr, &url)))
    );
}

/// What `pull` leaves to do
#[derive(Debug)]
pub enum Pull {
    Done(SyncResult),
    Push { pulled: bool },
}

/// Brings the fetched versions in: a fast-forward when only the other device saved versions, else a merge with
/// both devices' versions as its parents. Files change only when every conflict is resolved and no edit here that
/// isn't in a version yet is in a file the merge changes. Only local steps, no network.
pub fn pull(root: &Path) -> Result<Pull, String> {
    let branch = current_branch(root)?;
    let remote_ref = format!("{REMOTE}/{branch}");
    let Some(theirs) = rev(root, &remote_ref) else {
        return Ok(Pull::Push { pulled: false });
    };
    if !has_commits(root) {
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
    let ours = rev(root, "HEAD").ok_or("No version here")?;
    if is_ancestor(root, &theirs, &ours) {
        return Ok(Pull::Push { pulled: false });
    }
    let target = if is_ancestor(root, &ours, &theirs) {
        theirs
    } else {
        let merged = merge::merge(root, &ours, &theirs)?;
        if !merged.conflicts.is_empty() {
            return Ok(Pull::Done(SyncResult::Conflict {
                files: merged.conflicts.len() as u32,
            }));
        }
        merge::commit_merge(root, &merged.tree, &ours, &theirs, MERGE_MESSAGE)?
    };
    if let Some(waiting) = move_to(root, &target)? {
        return Ok(Pull::Done(waiting));
    }
    return Ok(Pull::Push { pulled: true });
}

/// Moves the branch and the files to `target`, a version after the current one, keeping every edit not in a
/// version. Returns what waits for the person instead when such an edit is in a file `target` changes.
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
        let changes = trust::changes(root)?;
        let is_outside = overlap.iter().any(|path| {
            changes
                .iter()
                .any(|c| c.path == *path && c.origin == trust::Origin::Outside)
        });
        return Ok(Some(if is_outside {
            SyncResult::Review { paths: overlap }
        } else {
            SyncResult::Unsaved { paths: overlap }
        }));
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
    if total > upload_part_bytes() {
        if let Some(failure) = push_in_parts(root, &url, &outgoing)? {
            return Ok(Some(failure));
        }
    }
    let push = run(root, &["push", "-q", "-u", REMOTE, &branch])?;
    return Ok((!push.ok).then(|| failure::classify(&push.stderr, &url)));
}

/// GitHub refuses a file over 100 MB
const GITHUB_LARGEST_FILE: u64 = 100 * 1024 * 1024;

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
fn push_in_parts(root: &Path, url: &str, files: &[Outgoing]) -> Result<Option<Failure>, String> {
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
    for (n, part) in parts.iter().enumerate() {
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
        let push = run(root, &["push", "-q", "--force", REMOTE, &refspec])?;
        if !push.ok {
            return Ok(Some(failure::classify(&push.stderr, url)));
        }
        parent = Some(commit);
    }
    return Ok(None);
}

const UPLOAD_BRANCH: &str = "kioku-upload";

/// Deletes the upload branch from the remote after a push in parts. Not finding it is fine.
pub fn remove_upload_branch(root: &Path) {
    let has_branch = rev(root, &format!("{REMOTE}/{UPLOAD_BRANCH}")).is_some();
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
    let mut all: Vec<&str> = Vec::new();
    let has_user = run(root, &["config", "user.name"])
        .map(|o| o.ok)
        .unwrap_or(false);
    if !has_user {
        all.extend(["-c", "user.name=Kioku", "-c", "user.email=kioku@localhost"]);
    }
    all.extend(args);
    return Ok(run_ok(root, &all)?.trim().to_string());
}

fn rev(root: &Path, name: &str) -> Option<String> {
    let spec = format!("{name}^{{commit}}");
    return run(root, &["rev-parse", "-q", "--verify", &spec])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string());
}

fn is_ancestor(root: &Path, ancestor: &str, of: &str) -> bool {
    return run(root, &["merge-base", "--is-ancestor", ancestor, of])
        .map(|o| o.ok)
        .unwrap_or(false);
}
