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

/// Like `GitOutput`, with stdout as bytes, for file content that may not be text
pub struct GitBytes {
    pub ok: bool,
    pub stdout: Vec<u8>,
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
    let output = run_bytes(root, args, input)?;
    return Ok(GitOutput {
        ok: output.ok,
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: output.stderr,
    });
}

pub fn run_bytes(root: &Path, args: &[&str], input: Option<&[u8]>) -> Result<GitBytes, String> {
    let mut command = Command::new("git");
    command
        // Paths are file names, never patterns: `What next?.md` must not match `What nextX.md`
        .arg("--literal-pathspecs")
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
    return Ok(GitBytes {
        ok: output.status.success(),
        stdout: output.stdout,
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

/// Content of `spec`, either a blob id or `<rev>:<path>`, as text to show, or `None` when it doesn't
/// exist. Bytes that aren't UTF-8 are replaced, so never write this back; `read_blob_bytes` is exact.
pub fn read_blob(root: &Path, spec: &str) -> Result<Option<String>, String> {
    return Ok(read_blob_bytes(root, spec)?.map(|b| String::from_utf8_lossy(&b).to_string()));
}

/// Content of `spec` exactly as stored, or `None` when it doesn't exist
pub fn read_blob_bytes(root: &Path, spec: &str) -> Result<Option<Vec<u8>>, String> {
    let output = run_bytes(root, &["cat-file", "blob", spec], None)?;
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
        // Nested repositories (reported as `dir/`) and symlinks aren't pages and can't be hashed as files
        let is_link = std::fs::symlink_metadata(root.join(path))
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false);
        if path.ends_with('/') || is_link {
            continue;
        }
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
    /// Agents whose suggestions the person kept in this version, from `Kioku-Agent:` trailers
    pub agents: Vec<String>,
}

pub fn log(root: &Path, rel: Option<&str>, limit: usize) -> Result<Vec<Version>, String> {
    if !has_commits(root) {
        return Ok(Vec::new());
    }
    let limit_arg = format!("-n{limit}");
    let mut args = vec![
        "log",
        "--format=%H%x1f%an%x1f%at%x1f%s%x1f%(trailers:key=Kioku-Agent,valueonly,separator=%x1d)%x1e",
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
                agents: fields
                    .get(4)
                    .map(|t| {
                        t.split('\x1d')
                            .map(|a| a.trim().to_string())
                            .filter(|a| !a.is_empty())
                            .collect()
                    })
                    .unwrap_or_default(),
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

/// Pulls the remote's versions on top of local ones, then pushes
pub fn sync(root: &Path) -> Result<SyncResult, String> {
    let fetch = run(root, &["fetch", "-q", "origin"])?;
    if !fetch.ok {
        return Ok(classify_failure(fetch.stderr));
    }
    let branch = run_ok(root, &["symbolic-ref", "--short", "HEAD"])?
        .trim()
        .to_string();
    let remote_ref = format!("origin/{branch}");
    let remote_has_branch = run(root, &["rev-parse", "-q", "--verify", &remote_ref])
        .map(|o| o.ok)
        .unwrap_or(false);
    if !has_commits(root) {
        if !remote_has_branch {
            return Ok(SyncResult::Synced { pulled: false });
        }
        // A folder without versions joins the backup. Git refuses if a local file would be overwritten.
        let checkout = run(root, &["checkout", "-q", "-B", &branch, &remote_ref])?;
        if !checkout.ok {
            return Ok(SyncResult::Conflict {
                message: checkout.stderr,
            });
        }
        run(root, &["branch", "-q", "-u", &remote_ref]).ok();
        return Ok(SyncResult::Synced { pulled: true });
    }
    let before = run_ok(root, &["rev-parse", "HEAD"])?;
    if remote_has_branch {
        // Unsaved files the remote also changed would come back with conflict markers after the autostash,
        // which git still reports as success, so those wait for a version first
        let incoming = run_ok(root, &["diff", "--name-only", "HEAD", &remote_ref])?;
        let dirty: Vec<String> = status(root)?.into_iter().map(|e| e.path).collect();
        let overlap: Vec<&str> = incoming
            .lines()
            .filter(|path| dirty.iter().any(|d| d == path))
            .collect();
        if !overlap.is_empty() {
            return Ok(SyncResult::Conflict {
                message: format!(
                    "Changed here and on another device: {}. Save or review those changes, then sync again.",
                    overlap.join(", ")
                ),
            });
        }
        let rebase = run(root, &["rebase", "-q", "--autostash", &remote_ref])?;
        if !rebase.ok {
            run(root, &["rebase", "--abort"]).ok();
            return Ok(SyncResult::Conflict {
                message: rebase.stderr,
            });
        }
    }
    let pulled = run_ok(root, &["rev-parse", "HEAD"])? != before;
    let push = run(root, &["push", "-q", "-u", "origin", &branch])?;
    if !push.ok {
        return Ok(classify_failure(push.stderr));
    }
    return Ok(SyncResult::Synced { pulled });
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
}
