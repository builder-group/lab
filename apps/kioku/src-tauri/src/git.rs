//! Thin wrapper over the `git` command line.
//!
//! Note: the CLI is used instead of libgit2 so pushes and pulls reuse the person's own git
//! credentials (Keychain helper, SSH agent) without any setup in the app.

use serde::Serialize;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

pub struct GitOutput {
    pub ok: bool,
    pub stdout: String,
    pub stderr: String,
}

pub fn run(root: &Path, args: &[&str]) -> Result<GitOutput, String> {
    return run_with_input(root, args, None);
}

pub fn run_with_input(
    root: &Path,
    args: &[&str],
    input: Option<&[u8]>,
) -> Result<GitOutput, String> {
    let mut command = Command::new("git");
    command
        .arg("-C")
        .arg(root)
        .args(args)
        // Fail instead of waiting for a password prompt nobody can see
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_SSH_COMMAND", "ssh -o BatchMode=yes")
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|e| format!("Can't run git. Is it installed? ({e})"))?;
    if let (Some(bytes), Some(mut stdin)) = (input, child.stdin.take()) {
        stdin.write_all(bytes).map_err(|e| e.to_string())?;
    }
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    return Ok(GitOutput {
        ok: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
    });
}

pub fn run_ok(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = run(root, args)?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(output.stdout);
}

pub fn init_if_needed(root: &Path) -> Result<bool, String> {
    if root.join(".git").exists() {
        return Ok(false);
    }
    run_ok(root, &["init", "-q", "-b", "main"])?;
    return Ok(true);
}

pub fn has_commits(root: &Path) -> bool {
    return run(root, &["rev-parse", "--verify", "-q", "HEAD"])
        .map(|o| o.ok)
        .unwrap_or(false);
}

/// Blob id of the file as it is on disk now, also storing it so the content can be restored later
pub fn store_file(root: &Path, rel: &str) -> Result<String, String> {
    let out = run_ok(root, &["hash-object", "-w", "--", rel])?;
    return Ok(out.trim().to_string());
}

/// Blob ids of several files on disk, without storing them
pub fn hash_files(root: &Path, rels: &[String]) -> Result<Vec<String>, String> {
    if rels.is_empty() {
        return Ok(Vec::new());
    }
    let mut args = vec!["hash-object", "--"];
    args.extend(rels.iter().map(|s| s.as_str()));
    let out = run_ok(root, &args)?;
    return Ok(out.lines().map(|l| l.trim().to_string()).collect());
}

/// Content of `spec`, either a blob id or `<rev>:<path>`, or `None` when it doesn't exist
pub fn read_blob(root: &Path, spec: &str) -> Result<Option<String>, String> {
    let output = run(root, &["cat-file", "blob", spec])?;
    if !output.ok {
        return Ok(None);
    }
    return Ok(Some(output.stdout));
}

pub fn head_blob_id(root: &Path, rel: &str) -> Option<String> {
    let spec = format!("HEAD:{rel}");
    return run(root, &["rev-parse", "-q", "--verify", &spec])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string());
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FileState {
    Added,
    Modified,
    Deleted,
}

pub struct StatusEntry {
    pub path: String,
    pub state: FileState,
}

/// Files that differ from the last version, untracked files included
pub fn status(root: &Path) -> Result<Vec<StatusEntry>, String> {
    let out = run_ok(
        root,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=all",
            "--no-renames",
        ],
    )?;
    let mut entries = Vec::new();
    for record in out.split('\0').filter(|r| r.len() > 3) {
        let (code, path) = record.split_at(3);
        let code = code.trim();
        let state = if code.contains('D') {
            FileState::Deleted
        } else if code == "??" || code.contains('A') {
            FileState::Added
        } else {
            FileState::Modified
        };
        entries.push(StatusEntry {
            path: path.to_string(),
            state,
        });
    }
    return Ok(entries);
}

pub fn commit(root: &Path, paths: &[String], message: &str) -> Result<(), String> {
    if paths.is_empty() {
        return Err("Nothing to save".to_string());
    }
    // Stage exactly the given paths, so changes still waiting for review stay out of the version
    run_ok(root, &["reset", "-q"]).ok();
    let mut add = vec!["add", "-A", "--"];
    add.extend(paths.iter().map(|s| s.as_str()));
    run_ok(root, &add)?;

    let has_identity = run(root, &["config", "user.name"])
        .map(|o| o.ok && !o.stdout.trim().is_empty())
        .unwrap_or(false);
    // Note: signing is off because a passphrase prompt can't show from the app
    let mut args: Vec<&str> = vec!["-c", "commit.gpgsign=false"];
    if !has_identity {
        args.extend(["-c", "user.name=Kioku", "-c", "user.email=kioku@localhost"]);
    }
    args.extend(["commit", "-q", "-m", message]);
    run_ok(root, &args)?;
    return Ok(());
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub id: String,
    pub message: String,
    pub author: String,
    /// Unix seconds
    pub time: i64,
}

pub fn log(root: &Path, rel: Option<&str>, limit: usize) -> Result<Vec<Version>, String> {
    if !has_commits(root) {
        return Ok(Vec::new());
    }
    let limit_arg = format!("-n{limit}");
    let mut args = vec![
        "log",
        "--format=%H%x1f%an%x1f%at%x1f%s%x1e",
        limit_arg.as_str(),
    ];
    if let Some(rel) = rel {
        args.extend(["--follow", "--", rel]);
    }
    let out = run_ok(root, &args)?;
    let versions = out
        .split('\x1e')
        .filter_map(|record| {
            let fields: Vec<&str> = record.trim().split('\x1f').collect();
            if fields.len() < 4 {
                return None;
            }
            return Some(Version {
                id: fields[0].to_string(),
                author: fields[1].to_string(),
                time: fields[2].parse().unwrap_or(0),
                message: fields[3].to_string(),
            });
        })
        .collect();
    return Ok(versions);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub remote: Option<String>,
    /// Versions on this computer that the remote doesn't have yet
    pub ahead: u32,
    /// Versions on the remote, as of the last sync, that this computer doesn't have yet
    pub behind: u32,
}

pub fn sync_status(root: &Path) -> Result<SyncStatus, String> {
    let remote = run(root, &["remote", "get-url", "origin"])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string());
    if remote.is_none() || !has_commits(root) {
        return Ok(SyncStatus {
            remote,
            ahead: 0,
            behind: 0,
        });
    }
    let counts = run(
        root,
        &["rev-list", "--left-right", "--count", "HEAD...@{u}"],
    )?;
    let (ahead, behind) = if counts.ok {
        let mut parts = counts
            .stdout
            .split_whitespace()
            .map(|n| n.parse().unwrap_or(0));
        (parts.next().unwrap_or(0), parts.next().unwrap_or(0))
    } else {
        // Never pushed: everything is ahead
        let all = run_ok(root, &["rev-list", "--count", "HEAD"]).unwrap_or_default();
        (all.trim().parse().unwrap_or(0), 0)
    };
    return Ok(SyncStatus {
        remote,
        ahead,
        behind,
    });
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum SyncResult {
    Synced,
    Offline { message: String },
    Conflict { message: String },
    Failed { message: String },
}

/// Pulls the remote's versions on top of local ones, then pushes
pub fn sync(root: &Path) -> Result<SyncResult, String> {
    let fetch = run(root, &["fetch", "-q", "origin"])?;
    if !fetch.ok {
        return Ok(classify_failure(fetch.stderr));
    }
    let branch = run_ok(root, &["rev-parse", "--abbrev-ref", "HEAD"])?
        .trim()
        .to_string();
    let remote_ref = format!("origin/{branch}");
    let remote_has_branch = run(root, &["rev-parse", "-q", "--verify", &remote_ref])
        .map(|o| o.ok)
        .unwrap_or(false);
    if remote_has_branch {
        let rebase = run(root, &["rebase", "-q", "--autostash", &remote_ref])?;
        if !rebase.ok {
            run(root, &["rebase", "--abort"]).ok();
            return Ok(SyncResult::Conflict {
                message: rebase.stderr,
            });
        }
    }
    let push = run(root, &["push", "-q", "-u", "origin", &branch])?;
    if !push.ok {
        return Ok(classify_failure(push.stderr));
    }
    return Ok(SyncResult::Synced);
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
