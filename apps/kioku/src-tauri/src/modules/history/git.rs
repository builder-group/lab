//! Versions in git: saving them, listing them, blame, branches and sync with a remote. Running git, status and blobs
//! are `environment::git`.
//!
//! Paths in and out are relative to the workspace, as in `environment::git`.

use crate::environment::git::{has_commits, run, run_ok, run_with_input, status, FileState};
use crate::environment::workspace;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

pub fn commit(root: &Path, paths: &[String], message: &str) -> Result<(), String> {
    return commit_with(root, paths, &[], message);
}

/// Like `commit`, with the files in `blobs` saved as the given blob ids instead of as they are on disk, `None` for a
/// file the version deletes
pub fn commit_with(
    root: &Path,
    paths: &[String],
    blobs: &[(String, Option<String>)],
    message: &str,
) -> Result<(), String> {
    if paths.is_empty() && blobs.is_empty() {
        return Err("Nothing to save".to_string());
    }
    // Stage exactly the given paths, so changes still waiting for review stay out of the version
    run_ok(root, &["reset", "-q"]).ok();
    if !paths.is_empty() {
        // On stdin, since thousands of paths, such as a first version of a big import, exceed the argument limit
        let mut list = Vec::new();
        for path in paths {
            list.extend_from_slice(path.as_bytes());
            list.push(0);
        }
        let add = &["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"];
        let output = run_with_input(root, add, Some(&list))?;
        if !output.ok {
            return Err(output.stderr);
        }
    }
    // Unlike other paths, `--cacheinfo`'s starts at the checkout's top
    let prefix = workspace::get(root).prefix();
    for (path, blob) in blobs {
        match blob {
            Some(id) => {
                let info = format!("100644,{id},{prefix}{path}");
                run_ok(root, &["update-index", "--add", "--cacheinfo", &info])?;
            }
            None => {
                run_ok(root, &["update-index", "--force-remove", "--", path])?;
            }
        }
    }

    // Note: signing is off because a passphrase prompt can't show from the app
    let mut args: Vec<&str> = vec!["-c", "commit.gpgsign=false"];
    if configured_user(root).is_none() {
        args.extend(["-c", "user.name=Kioku"]);
    }
    // A name set in Settings comes without an email, which git would otherwise guess or refuse
    if !configured(root, "user.email") {
        args.extend(["-c", "user.email=kioku@localhost"]);
    }
    args.extend(["commit", "-q", "-m", message]);
    run_ok(root, &args)?;
    return Ok(());
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub id: String,
    pub message: String,
    pub author: String,
    /// Unix seconds
    pub time: i64,
    /// Agents whose writes are in this version, from `Kioku-Agent:` trailers
    pub agents: Vec<String>,
    /// The files it changed, each by the path it had in this version. A list of versions holds the first
    /// `LISTED_FILES` of each; a version read on its own holds them all.
    pub files: Vec<VersionFile>,
    /// How many files it changed, also those left out of `files`
    pub file_count: usize,
    /// Of `file_count`, the files it added
    pub added: usize,
    /// Of `file_count`, the files it edited, renames included
    pub modified: usize,
    /// Of `file_count`, the files it deleted
    pub deleted: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct VersionFile {
    pub path: String,
    /// `added`, `modified` or `deleted`, like a change
    #[specta(type = FileState)]
    pub state: &'static str,
    /// The path before, when this version renamed the file
    pub from: Option<String>,
}

// An import changes thousands of files in one version. A list of versions needs only the first ones; a version
// opened on its own reads the rest.
const LISTED_FILES: usize = 100;

// Each record starts with \x1e and ends its fields with \x1f, then lists its files, all ended by NULs
const LOG_FORMAT: &str =
    "--format=%x1e%H%x1f%an%x1f%at%x1f%s%x1f%(trailers:key=Kioku-Agent,valueonly,separator=%x1d)%x1f";

/// The name versions are saved under: git's `user.name`, or "Kioku" when there is none
pub fn user_name(root: &Path) -> String {
    return configured_user(root).unwrap_or_else(|| "Kioku".to_string());
}

fn configured(root: &Path, key: &str) -> bool {
    return run(root, &["config", key])
        .is_ok_and(|output| output.ok && !output.stdout.trim().is_empty());
}

fn configured_user(root: &Path) -> Option<String> {
    return run(root, &["config", "user.name"])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string())
        .filter(|name| !name.is_empty());
}

/// Up to `limit` versions, newest first, of the workspace or, with `rel`, of one file followed through its renames.
/// With `before`, a version's id, they are the ones after it in that order, so a long history reads page by page;
/// none when that version is no longer in the history, such as after a branch switch.
pub fn log(
    root: &Path,
    rel: Option<&str>,
    before: Option<&str>,
    limit: usize,
) -> Result<Vec<Version>, String> {
    if !has_commits(root) || limit == 0 {
        return Ok(Vec::new());
    }
    // One file's history, which `own_records` ends at a copy, paged here: the first page from the top, a later one
    // from the whole history
    if let Some(rel) = rel {
        let first = format!("-n{limit}");
        let mut args = vec!["log", "-z", "--name-status", "--relative", LOG_FORMAT];
        if before.is_none() {
            args.push(first.as_str());
        }
        args.extend(log_paths(root, Some(rel)));
        let out = run_ok(root, &args)?;
        let records = own_records(&out);
        let start = match before {
            Some(id) => match records.iter().position(|r| record_id(r) == Some(id)) {
                Some(at) => at + 1,
                None => return Ok(Vec::new()),
            },
            None => 0,
        };
        return Ok(records
            .into_iter()
            .skip(start)
            .filter_map(|record| parse_version(record, LISTED_FILES))
            .take(limit)
            .collect());
    }
    let paths = log_paths(root, rel);
    // Counted from the top rather than walking from `before`, so versions merged from another branch that are
    // older than `before` still follow it, as they did in the page before
    let skip = match before {
        Some(id) => {
            let mut args = vec!["log", "--format=%H"];
            args.extend(paths.iter().copied());
            match run_ok(root, &args)?.lines().position(|line| line == id) {
                Some(at) => at + 1,
                None => return Ok(Vec::new()),
            }
        }
        None => 0,
    };
    let skip_arg = format!("--skip={skip}");
    let limit_arg = format!("-n{limit}");
    let mut args = vec![
        "log",
        "-z",
        "--name-status",
        "--relative",
        LOG_FORMAT,
        skip_arg.as_str(),
        limit_arg.as_str(),
    ];
    args.extend(paths.iter().copied());
    let out = run_ok(root, &args)?;
    let versions = out
        .split('\x1e')
        .filter_map(|record| parse_version(record, LISTED_FILES))
        .collect();
    return Ok(versions);
}

/// The version that added the file at `rel`, followed back through its renames, `None` while it is in none. A file
/// deleted and added again counts from its first adding, and a copy, such as a page made from a template, from the
/// copy.
pub fn added(root: &Path, rel: &str) -> Result<Option<Version>, String> {
    if !has_commits(root) {
        return Ok(None);
    }
    let mut args = vec![
        "log",
        "-z",
        "--name-status",
        "--relative",
        "--diff-filter=AC",
        LOG_FORMAT,
    ];
    args.extend(log_paths(root, Some(rel)));
    let out = run_ok(root, &args)?;
    return Ok(own_records(&out)
        .into_iter()
        .filter_map(|record| parse_version(record, LISTED_FILES))
        .last());
}

/// The records of one file's log that are its own, newest first. `--follow` follows copies as well as renames, so
/// a page made from a template would list the template's versions as its own and offer to restore them. Its
/// history ends at the version that copied it, which made the page.
fn own_records(out: &str) -> Vec<&str> {
    let mut records = Vec::new();
    for record in out.split('\x1e') {
        records.push(record);
        let files = record.split_once('\0').map(|(_, f)| f).unwrap_or_default();
        if files.trim_start_matches('\n').starts_with('C') {
            break;
        }
    }
    return records;
}

/// A record's version id, its first field
fn record_id(record: &str) -> Option<&str> {
    let (header, _) = record.split_once('\0').unwrap_or((record, ""));
    return header.split('\x1f').next().filter(|id| !id.is_empty());
}

/// A log's pathspec: one file followed through its renames, or only the versions that changed the workspace's
/// folder when it is one inside a checkout
fn log_paths<'a>(root: &Path, rel: Option<&'a str>) -> Vec<&'a str> {
    return match rel {
        Some(rel) => vec!["--follow", "--", rel],
        None if !workspace::get(root).prefix().is_empty() => vec!["--", "."],
        None => Vec::new(),
    };
}

/// One version by its commit id, with all its files. With `rel`, it is the version as that file's history lists
/// it, holding only the file, by the path it had then.
pub fn version(root: &Path, id: &str, rel: Option<&str>) -> Result<Option<Version>, String> {
    let Some(rel) = rel else {
        let args = [
            "log",
            "-z",
            "--name-status",
            "--relative",
            LOG_FORMAT,
            "-n1",
            id,
        ];
        let out = run_ok(root, &args)?;
        return Ok(out
            .split('\x1e')
            .find_map(|record| parse_version(record, usize::MAX)));
    };
    // The file's whole history, since its path at `id` may differ from `rel` after a rename
    let mut args = vec!["log", "-z", "--name-status", "--relative", LOG_FORMAT];
    args.extend(log_paths(root, Some(rel)));
    let out = run_ok(root, &args)?;
    return Ok(own_records(&out)
        .into_iter()
        .filter(|record| record_id(record) == Some(id))
        .find_map(|record| parse_version(record, usize::MAX)));
}

/// A line of `git blame`: the version that last changed it, `None` when that change isn't in a version
#[derive(Debug, Clone, PartialEq)]
pub struct BlameLine {
    pub commit: Option<String>,
    /// Unix seconds of the version, 0 for a change not in one
    pub time: i64,
    pub text: String,
}

/// Blames lines `from` to `to`, counted from 1, of `contents` as the text of `rel`, such as a page as the editor
/// holds it before it is written. A file that is in no version yet has every line unsaved.
pub fn blame(
    root: &Path,
    rel: &str,
    contents: &str,
    from: usize,
    to: usize,
) -> Result<Vec<BlameLine>, String> {
    let lines: Vec<&str> = contents.lines().collect();
    let to = to.min(lines.len());
    if from == 0 || from > to {
        return Ok(Vec::new());
    }
    let unsaved = || {
        lines[from - 1..to]
            .iter()
            .map(|text| BlameLine {
                commit: None,
                time: 0,
                text: text.to_string(),
            })
            .collect()
    };
    if !has_commits(root) {
        return Ok(unsaved());
    }
    let range = format!("{from},{to}");
    let output = run_with_input(
        root,
        &[
            "blame",
            "--porcelain",
            "-L",
            &range,
            "--contents",
            "-",
            "--",
            rel,
        ],
        Some(contents.as_bytes()),
    )?;
    if !output.ok {
        // Such as a page that isn't in the last version
        return if output.stderr.contains("no such path") {
            Ok(unsaved())
        } else {
            Err(output.stderr)
        };
    }
    return Ok(parse_blame(&output.stdout));
}

/// `git blame --porcelain`: per line a header naming its commit, the commit's details the first time it shows,
/// then the line after a tab
fn parse_blame(out: &str) -> Vec<BlameLine> {
    let mut times: HashMap<String, i64> = HashMap::new();
    let mut lines = Vec::new();
    let mut commit = String::new();
    for line in out.lines() {
        if let Some(text) = line.strip_prefix('\t') {
            let is_saved = !commit.bytes().all(|b| b == b'0');
            lines.push(BlameLine {
                commit: is_saved.then(|| commit.clone()),
                time: if is_saved {
                    times.get(&commit).copied().unwrap_or(0)
                } else {
                    0
                },
                text: text.to_string(),
            });
        } else if let Some(time) = line.strip_prefix("author-time ") {
            times.insert(commit.clone(), time.trim().parse().unwrap_or(0));
        } else if let Some(id) = line
            .split(' ')
            .next()
            .filter(|id| id.len() >= 40 && id.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            commit = id.to_string();
        }
    }
    return lines;
}

/// A record of `LOG_FORMAT`, holding its first `max_files` files and counting them all
fn parse_version(record: &str, max_files: usize) -> Option<Version> {
    let (header, files) = record.split_once('\0').unwrap_or((record, ""));
    let fields: Vec<&str> = header.split('\x1f').collect();
    if fields.len() < 5 {
        return None;
    }
    let files = parse_name_status(files.trim_start_matches('\n'));
    let count = |state: &str| files.iter().filter(|f| f.state == state).count();
    let (added, deleted) = (count("added"), count("deleted"));
    return Some(Version {
        id: fields[0].to_string(),
        author: fields[1].to_string(),
        time: fields[2].parse().unwrap_or(0),
        message: fields[3].to_string(),
        agents: unique_agents(fields[4]),
        file_count: files.len(),
        added,
        modified: files.len() - added - deleted,
        deleted,
        files: files.into_iter().take(max_files).collect(),
    });
}

/// Agent names from `Kioku-Agent:` trailers, once each in order: a version keeps one trailer per session, so the
/// same agent often appears several times
fn unique_agents(trailers: &str) -> Vec<String> {
    let mut agents: Vec<String> = Vec::new();
    for agent in trailers
        .split('\x1d')
        .map(str::trim)
        .filter(|a| !a.is_empty())
    {
        if !agents.iter().any(|known| known == agent) {
            agents.push(agent.to_string());
        }
    }
    return agents;
}

/// `--name-status -z` output: each file's status and path, or for a rename or copy its old and new paths
fn parse_name_status(text: &str) -> Vec<VersionFile> {
    let mut files = Vec::new();
    let mut parts = text.split('\0').filter(|p| !p.is_empty());
    while let (Some(status), Some(path)) = (parts.next(), parts.next()) {
        let file = |state, from: Option<&str>, path: &str| VersionFile {
            path: path.to_string(),
            state,
            from: from.map(str::to_string),
        };
        files.push(match status.chars().next() {
            Some('R') => match parts.next() {
                Some(to) => file("modified", Some(path), to),
                None => break,
            },
            Some('C') => match parts.next() {
                Some(to) => file("added", None, to),
                None => break,
            },
            Some('A') => file("added", None, path),
            Some('D') => file("deleted", None, path),
            _ => file("modified", None, path),
        });
    }
    return files;
}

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

pub fn sync_status(root: &Path) -> Result<SyncStatus, String> {
    let remote = run(root, &["remote", "get-url", "origin"])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string());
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
    let counts = match remote {
        Some(_) => Some(run(
            root,
            &["rev-list", "--left-right", "--count", "HEAD...@{u}"],
        )?)
        .filter(|o| o.ok),
        None => None,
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

/// The local branches by name
pub fn branches(root: &Path) -> Result<Vec<String>, String> {
    let out = run_ok(
        root,
        &["for-each-ref", "--format=%(refname:short)", "refs/heads"],
    )?;
    return Ok(out.lines().map(String::from).collect());
}

/// Checks out a local branch, which git refuses when a change here would be overwritten
pub fn switch_branch(root: &Path, branch: &str) -> Result<(), String> {
    // Only a listed name, so it can never be read as an option or a path
    if !branches(root)?.iter().any(|b| b == branch) {
        return Err(format!("There's no branch {branch}"));
    }
    run_ok(root, &["checkout", "-q", branch, "--"])?;
    return Ok(());
}

pub fn set_remote(root: &Path, url: &str) -> Result<(), String> {
    let exists = run(root, &["remote", "get-url", "origin"])
        .map(|o| o.ok)
        .unwrap_or(false);
    if exists {
        run_ok(root, &["remote", "set-url", "origin", url])?;
    } else {
        run_ok(root, &["remote", "add", "origin", url])?;
    }
    return Ok(());
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum SyncResult {
    /// `pulled` is true when versions from the remote changed files here
    Synced {
        pulled: bool,
    },
    Offline {
        message: String,
    },
    Conflict {
        message: String,
    },
    Failed {
        message: String,
    },
}

/// Pulls the remote's versions on top of local ones, then pushes. The app runs the three steps itself in
/// `commands::sync`, so only `pull` holds its lock and saves don't wait for the network.
#[cfg(test)]
pub fn sync(root: &Path) -> Result<SyncResult, String> {
    if let Some(failure) = fetch(root)? {
        return Ok(failure);
    }
    return match pull(root)? {
        Pull::Done(result) => Ok(result),
        Pull::Push { pulled } => Ok(push(root)?.unwrap_or(SyncResult::Synced { pulled })),
    };
}

/// What `pull` leaves to do
pub enum Pull {
    Done(SyncResult),
    Push { pulled: bool },
}

/// Fetches the remote's versions, returning the result to report when that fails
pub fn fetch(root: &Path) -> Result<Option<SyncResult>, String> {
    let fetch = run(root, &["fetch", "-q", "origin"])?;
    return Ok((!fetch.ok).then(|| classify_failure(fetch.stderr)));
}

/// Puts local versions on top of the fetched ones. Only local steps, no network.
pub fn pull(root: &Path) -> Result<Pull, String> {
    let branch = current_branch(root)?;
    let remote_ref = format!("origin/{branch}");
    let remote_has_branch = run(root, &["rev-parse", "-q", "--verify", &remote_ref])
        .map(|o| o.ok)
        .unwrap_or(false);
    if !has_commits(root) {
        if !remote_has_branch {
            return Ok(Pull::Done(SyncResult::Synced { pulled: false }));
        }
        // A folder without versions joins the backup. Git refuses if a local file would be overwritten.
        let checkout = run(root, &["checkout", "-q", "-B", &branch, &remote_ref])?;
        if !checkout.ok {
            return Ok(Pull::Done(SyncResult::Conflict {
                message: checkout.stderr,
            }));
        }
        run(root, &["branch", "-q", "-u", &remote_ref]).ok();
        return Ok(Pull::Done(SyncResult::Synced { pulled: true }));
    }
    let before = run_ok(root, &["rev-parse", "HEAD"])?;
    if remote_has_branch {
        // Unsaved files the remote also changed would come back with conflict markers after the autostash,
        // which git still reports as success, so those wait for a version first
        let incoming = run_ok(
            root,
            &[
                "diff",
                "--name-only",
                "--relative",
                "-z",
                "HEAD",
                &remote_ref,
            ],
        )?;
        let dirty: Vec<String> = status(root)?.into_iter().map(|e| e.path).collect();
        let overlap: Vec<&str> = incoming
            .split('\0')
            .filter(|path| dirty.iter().any(|d| d == path))
            .collect();
        if !overlap.is_empty() {
            return Ok(Pull::Done(overlap_conflict(&overlap)));
        }
        if let Some(conflict) = rebase(root, &remote_ref)? {
            return Ok(Pull::Done(conflict));
        }
    }
    let pulled = run_ok(root, &["rev-parse", "HEAD"])? != before;
    return Ok(Pull::Push { pulled });
}

/// Pushes local versions, returning the result to report when that fails
pub fn push(root: &Path) -> Result<Option<SyncResult>, String> {
    let branch = current_branch(root)?;
    let push = run(root, &["push", "-q", "-u", "origin", &branch])?;
    return Ok((!push.ok).then(|| classify_failure(push.stderr)));
}

fn current_branch(root: &Path) -> Result<String, String> {
    return Ok(run_ok(root, &["symbolic-ref", "--short", "HEAD"])?
        .trim()
        .to_string());
}

fn overlap_conflict(paths: &[&str]) -> SyncResult {
    return SyncResult::Conflict {
        message: format!(
            "Changed here and on another device: {}. Save or review those changes, then sync again.",
            paths.join(", ")
        ),
    };
}

/// Rebases onto `remote_ref` with unsaved changes stashed, returning a conflict to report when it fails.
/// When the unsaved changes can't go back cleanly, git still succeeds but leaves conflict markers and the
/// stash behind, so that is checked too and reported instead of success.
fn rebase(root: &Path, remote_ref: &str) -> Result<Option<SyncResult>, String> {
    let stashes_before = stash_count(root);
    let rebase = run(root, &["rebase", "-q", "--autostash", remote_ref])?;
    if !rebase.ok {
        run(root, &["rebase", "--abort"]).ok();
        return Ok(Some(SyncResult::Conflict {
            message: rebase.stderr,
        }));
    }
    let unmerged = run_ok(
        root,
        &["diff", "--name-only", "--relative", "-z", "--diff-filter=U"],
    )?;
    let unmerged: Vec<&str> = unmerged.split('\0').filter(|p| !p.is_empty()).collect();
    let is_stash_left = stash_count(root) > stashes_before;
    if unmerged.is_empty() && !is_stash_left {
        return Ok(None);
    }
    // Clears the unmerged state so saving works again. The marked files then differ from what the person
    // last wrote, so they wait for review, and Undo brings back the person's text.
    run(root, &["reset", "-q"]).ok();
    if unmerged.is_empty() {
        return Ok(Some(SyncResult::Conflict {
            message: "Unsaved changes here met changes from another device. They are kept in git's stash; review your pages, then sync again.".to_string(),
        }));
    }
    return Ok(Some(overlap_conflict(&unmerged)));
}

fn stash_count(root: &Path) -> usize {
    return run(root, &["stash", "list"])
        .map(|o| o.stdout.lines().count())
        .unwrap_or(0);
}

fn classify_failure(stderr: String) -> SyncResult {
    let lower = stderr.to_lowercase();
    let offline = [
        "could not resolve host",
        "network is unreachable",
        "timed out",
        "failed to connect",
    ]
    .iter()
    .any(|needle| lower.contains(needle));
    if offline {
        return SyncResult::Offline { message: stderr };
    }
    return SyncResult::Failed { message: stderr };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::environment::git::init_if_needed;
    use std::fs;

    /// Two computers sharing one remote, each with a first version synced
    fn two_devices() -> (tempfile::TempDir, std::path::PathBuf, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let remote = dir.path().join("remote.git");
        run_ok(
            dir.path(),
            &[
                "init",
                "-q",
                "--bare",
                "-b",
                "main",
                remote.to_str().unwrap(),
            ],
        )
        .unwrap();
        let a = dir.path().join("a");
        let b = dir.path().join("b");
        for device in [&a, &b] {
            fs::create_dir(device).unwrap();
            init_if_needed(device).unwrap();
            set_remote(device, remote.to_str().unwrap()).unwrap();
        }
        fs::write(a.join("Note.md"), "one\n").unwrap();
        commit(&a, &["Note.md".to_string()], "Start").unwrap();
        assert!(matches!(
            sync(&a).unwrap(),
            SyncResult::Synced { pulled: false }
        ));
        assert!(matches!(
            sync(&b).unwrap(),
            SyncResult::Synced { pulled: true }
        ));
        return (dir, a, b);
    }

    #[test]
    fn sync_pulls_and_keeps_unsaved_edits_to_other_files() {
        let (_dir, a, b) = two_devices();
        fs::write(a.join("Note.md"), "two\n").unwrap();
        commit(&a, &["Note.md".to_string()], "Edit").unwrap();
        sync(&a).unwrap();

        fs::write(b.join("Other.md"), "unsaved\n").unwrap();
        assert!(matches!(
            sync(&b).unwrap(),
            SyncResult::Synced { pulled: true }
        ));
        assert_eq!(fs::read_to_string(b.join("Note.md")).unwrap(), "two\n");
        assert_eq!(fs::read_to_string(b.join("Other.md")).unwrap(), "unsaved\n");
    }

    #[test]
    fn sync_stops_before_unsaved_edits_meet_remote_ones() {
        let (_dir, a, b) = two_devices();
        fs::write(a.join("Note.md"), "from a\n").unwrap();
        commit(&a, &["Note.md".to_string()], "Edit").unwrap();
        sync(&a).unwrap();

        fs::write(b.join("Note.md"), "unsaved on b\n").unwrap();
        assert!(matches!(sync(&b).unwrap(), SyncResult::Conflict { .. }));
        assert_eq!(
            fs::read_to_string(b.join("Note.md")).unwrap(),
            "unsaved on b\n"
        );
    }

    #[test]
    fn sync_stops_before_unsaved_edits_meet_remote_ones_in_non_ascii_names() {
        let (_dir, a, b) = two_devices();
        let name = "Bücher 📚.md";
        fs::write(a.join(name), "one\n").unwrap();
        commit(&a, &[name.to_string()], "Add").unwrap();
        sync(&a).unwrap();
        sync(&b).unwrap();
        fs::write(a.join(name), "from a\n").unwrap();
        commit(&a, &[name.to_string()], "Edit").unwrap();
        sync(&a).unwrap();

        fs::write(b.join(name), "unsaved on b\n").unwrap();
        let result = sync(&b).unwrap();

        assert!(
            matches!(&result, SyncResult::Conflict { message } if message.contains(name)),
            "{result:?}"
        );
        assert_eq!(fs::read_to_string(b.join(name)).unwrap(), "unsaved on b\n");
    }

    #[test]
    fn a_rebase_leaving_conflict_markers_reports_a_conflict() {
        let (_dir, a, b) = two_devices();
        fs::write(a.join("Note.md"), "from a\n").unwrap();
        commit(&a, &["Note.md".to_string()], "Edit").unwrap();
        sync(&a).unwrap();
        fetch(&b).unwrap();
        fs::write(b.join("Note.md"), "unsaved on b\n").unwrap();

        // Past the overlap check, as when it misses a path
        let result = rebase(&b, "origin/main").unwrap();

        assert!(
            matches!(&result, Some(SyncResult::Conflict { message }) if message.contains("Note.md")),
            "{result:?}"
        );
        let unmerged = run_ok(&b, &["diff", "--name-only", "--diff-filter=U"]).unwrap();
        assert!(unmerged.is_empty(), "{unmerged}");
        assert_eq!(stash_count(&b), 1);
    }

    #[test]
    fn saving_treats_paths_as_names_not_patterns() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        fs::write(root.join("What next?.md"), "a\n").unwrap();
        fs::write(root.join("What nextX.md"), "b\n").unwrap();
        commit(root, &["What next?.md".to_string()], "Add").unwrap();
        let left: Vec<String> = status(root).unwrap().into_iter().map(|e| e.path).collect();
        assert_eq!(left, vec!["What nextX.md".to_string()]);
    }

    #[test]
    fn agents_appear_once_per_version() {
        assert_eq!(
            unique_agents("Claude Code\x1dClaude Code\x1d Codex \x1dClaude Code"),
            vec!["Claude Code".to_string(), "Codex".to_string()]
        );
        assert!(unique_agents("").is_empty());
    }

    #[test]
    fn versions_list_their_files_with_renames_and_agents() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        fs::write(root.join("Bücher.md"), "Dune\nPiranesi\nHyperion\n").unwrap();
        fs::write(root.join("Old.md"), "a\n").unwrap();
        commit(root, &["Bücher.md".into(), "Old.md".into()], "Add").unwrap();
        fs::rename(root.join("Bücher.md"), root.join("Books.md")).unwrap();
        fs::remove_file(root.join("Old.md")).unwrap();
        let paths = ["Bücher.md", "Books.md", "Old.md"].map(String::from);
        commit(root, &paths, "Rename\n\nKioku-Agent: Claude Code").unwrap();

        let versions = log(root, None, None, 10).unwrap();
        let followed = log(root, Some("Books.md"), None, 10).unwrap();

        assert_eq!(versions[0].agents, vec!["Claude Code".to_string()]);
        assert_eq!(
            versions[0].files,
            vec![
                VersionFile {
                    path: "Books.md".into(),
                    state: "modified",
                    from: Some("Bücher.md".into())
                },
                VersionFile {
                    path: "Old.md".into(),
                    state: "deleted",
                    from: None
                }
            ]
        );
        assert_eq!(versions[1].message, "Add");
        assert_eq!(versions[1].file_count, 2);
        assert_eq!(followed.len(), 2);
        assert_eq!(followed[1].files[0].path, "Bücher.md");
        let first = version(root, &followed[1].id, Some("Books.md")).unwrap();
        assert_eq!(
            first.map(|v| v.files[0].path.clone()).as_deref(),
            Some("Bücher.md")
        );
    }

    #[test]
    fn a_copied_file_starts_its_history_at_the_copy() {
        // Prepare: a template with versions of its own, then a page made from it
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        let template = "## Morning\n\n- [ ] Plan\n\n## Evening\n\n- [ ] Review\n";
        fs::create_dir_all(root.join("Templates")).unwrap();
        fs::write(root.join("Templates/Daily.md"), template).unwrap();
        commit(root, &["Templates/Daily.md".into()], "Add template").unwrap();
        fs::write(
            root.join("Templates/Daily.md"),
            format!("{template}\nNotes\n"),
        )
        .unwrap();
        commit(root, &["Templates/Daily.md".into()], "Edit template").unwrap();
        fs::write(root.join("2026-11-30.md"), format!("{template}\nNotes\n")).unwrap();
        commit(root, &["2026-11-30.md".into()], "Add daily").unwrap();

        // Act
        let history = log(root, Some("2026-11-30.md"), None, 10).unwrap();
        let made = added(root, "2026-11-30.md").unwrap().unwrap();

        // Assert
        let messages: Vec<&str> = history.iter().map(|v| v.message.as_str()).collect();
        assert_eq!(messages, vec!["Add daily"]);
        assert_eq!(made.message, "Add daily");
        assert_eq!(history[0].files[0].state, "added");
        let before = log(root, Some("2026-11-30.md"), Some(&history[0].id), 10).unwrap();
        assert!(before.is_empty());
    }

    #[test]
    fn versions_read_page_by_page_after_a_version() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        for n in 1..=5 {
            fs::write(root.join("Plan.md"), format!("{n}\n")).unwrap();
            commit(root, &["Plan.md".into()], &format!("V{n}")).unwrap();
        }
        let messages = |versions: Vec<Version>| -> Vec<String> {
            return versions.into_iter().map(|v| v.message).collect();
        };

        let first = log(root, None, None, 2).unwrap();
        let next = log(root, None, Some(&first[1].id), 2).unwrap();
        let last = log(root, None, Some(&next[1].id), 2).unwrap();

        assert_eq!(messages(first), ["V5", "V4"]);
        assert_eq!(messages(next), ["V3", "V2"]);
        assert_eq!(messages(last), ["V1"]);
        assert!(log(root, None, Some("0123abcd"), 2).unwrap().is_empty());
    }

    #[test]
    fn a_version_of_many_files_counts_them_all_and_reads_them_whole() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        fs::write(root.join("Old.md"), "a\n").unwrap();
        fs::write(root.join("Kept.md"), "a\n").unwrap();
        commit(root, &["Old.md".into(), "Kept.md".into()], "Start").unwrap();
        let mut paths: Vec<String> = (0..500).map(|n| format!("Import/Page {n}.md")).collect();
        fs::create_dir(root.join("Import")).unwrap();
        for path in &paths {
            fs::write(root.join(path), "imported\n").unwrap();
        }
        fs::remove_file(root.join("Old.md")).unwrap();
        fs::write(root.join("Kept.md"), "b\n").unwrap();
        paths.extend(["Old.md".into(), "Kept.md".into()]);
        commit(root, &paths, "Import").unwrap();

        let listed = log(root, None, None, 1).unwrap().remove(0);
        let whole = version(root, &listed.id, None).unwrap().unwrap();

        assert_eq!((listed.added, listed.modified, listed.deleted), (500, 1, 1));
        assert_eq!(listed.file_count, 502);
        assert_eq!(listed.files.len(), LISTED_FILES);
        assert_eq!(whole.files.len(), 502);
    }
}
