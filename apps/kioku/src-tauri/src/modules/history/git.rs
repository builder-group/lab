//! Thin wrapper over the `git` command line.
//!
//! Note: the CLI is used instead of libgit2 so pushes and pulls reuse the person's own git
//! credentials (Keychain helper, SSH agent) without any setup in the app.
//!
//! Git runs in the workspace's folder, which may be a folder inside a repository's checkout. Paths in and out are
//! relative to the workspace: arguments are relative to the folder git runs in already, `<rev>:<path>` specs get
//! `./`, and output that git writes from the checkout's top has `--relative` or loses the workspace's prefix.

use crate::environment::workspace;
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::time::{Duration, Instant};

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
    return run_bytes_within(root, args, input, None);
}

/// Git calls that opening a workspace waits on. A git that doesn't answer, such as one waiting for macOS to
/// allow reading the folder, fails after this instead of keeping the window waiting.
pub const STARTUP_TIMEOUT: Duration = Duration::from_secs(15);

/// Like `run`, failing when git hasn't finished within `timeout`
pub fn run_within(root: &Path, args: &[&str], timeout: Duration) -> Result<GitOutput, String> {
    let output = run_bytes_within(root, args, None, Some(timeout))?;
    return Ok(GitOutput {
        ok: output.ok,
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: output.stderr,
    });
}

fn run_bytes_within(
    root: &Path,
    args: &[&str],
    input: Option<&[u8]>,
    timeout: Option<Duration>,
) -> Result<GitBytes, String> {
    let mut command = Command::new("git");
    command
        // Paths are file names, never patterns: `What next?.md` must not match `What nextX.md`
        .arg("--literal-pathspecs")
        // Paths in output as written, so `Bücher.md` isn't printed quoted as `"B\303\274cher.md"`
        .args(["-c", "core.quotePath=false"])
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
    let output = match timeout {
        Some(timeout) => wait_within(child, timeout).map_err(|e| match e {
            WaitError::TimedOut => format!(
                "Git didn't answer within {} seconds. It may be waiting for permission to read this folder, \
                 which System Settings → Privacy & Security can give.",
                timeout.as_secs()
            ),
            WaitError::Io(message) => message,
        })?,
        None => child.wait_with_output().map_err(|e| e.to_string())?,
    };
    return Ok(GitBytes {
        ok: output.status.success(),
        stdout: output.stdout,
        stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
    });
}

fn read_all(pipe: Option<impl Read + Send + 'static>) -> std::thread::JoinHandle<Vec<u8>> {
    return std::thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(mut pipe) = pipe {
            let _ = pipe.read_to_end(&mut bytes);
        }
        return bytes;
    });
}

enum WaitError {
    TimedOut,
    Io(String),
}

/// Waits for `child` and its output, killing it when it runs longer than `timeout`
fn wait_within(mut child: Child, timeout: Duration) -> Result<Output, WaitError> {
    // Read while waiting, so a full pipe can't block the child
    let stdout = read_all(child.stdout.take());
    let stderr = read_all(child.stderr.take());
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(WaitError::TimedOut);
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(e) => return Err(WaitError::Io(e.to_string())),
        }
    };
    return Ok(Output {
        status,
        stdout: stdout.join().unwrap_or_default(),
        stderr: stderr.join().unwrap_or_default(),
    });
}

pub fn run_ok(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = run(root, args)?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(output.stdout);
}

/// Where a folder sits in git
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Place {
    /// The checkout's own git folder: `.git` at its top, or `.git/worktrees/<name>` in the repository's common
    /// folder for a linked worktree
    pub git_dir: PathBuf,
    /// The path from the checkout's top to the folder, ending in `/`, empty at the top
    pub prefix: String,
}

/// Where `root` sits in git, `None` when it is in no repository
pub fn place(root: &Path) -> Result<Option<Place>, String> {
    let output = run_within(
        root,
        &["rev-parse", "--absolute-git-dir", "--show-prefix"],
        STARTUP_TIMEOUT,
    )?;
    if !output.ok {
        return Ok(None);
    }
    let mut lines = output.stdout.lines();
    let Some(git_dir) = lines.next().filter(|l| !l.is_empty()) else {
        return Ok(None);
    };
    return Ok(Some(Place {
        git_dir: PathBuf::from(git_dir),
        prefix: lines.next().unwrap_or_default().to_string(),
    }));
}

/// Makes `root` a repository unless it is in one. A folder inside another repository's checkout is part of that
/// repository and gets none of its own, unless the repository ignores it, as a project does with its `.local`.
pub fn init_if_needed(root: &Path) -> Result<bool, String> {
    if let Some(place) = place(root)? {
        // So a test whose temporary folder lands inside Kioku's own checkout never saves versions there
        #[cfg(test)]
        assert!(
            place.prefix.is_empty() || !is_own_checkout(root),
            "A test workspace is inside Kioku's own repository; set TMPDIR outside it"
        );
        if place.prefix.is_empty() {
            return Ok(false);
        }
        if !is_ignored(root, &place.prefix)? {
            return Ok(false);
        }
    }
    let output = run_within(root, &["init", "-q", "-b", "main"], STARTUP_TIMEOUT)?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(true);
}

/// Whether the repository around `root` ignores it, `prefix` being its path in the checkout
fn is_ignored(root: &Path, prefix: &str) -> Result<bool, String> {
    let top = run_ok(root, &["rev-parse", "--show-toplevel"])?;
    // Without `run`'s `--literal-pathspecs`, which `check-ignore` refuses. From the checkout's top, with the
    // folder's trailing `/`, so patterns for folders match it.
    let child = Command::new("git")
        .arg("-C")
        .arg(top.trim())
        .args(["check-ignore", "-q", "--", prefix])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Can't run git. Is it installed? ({e})"))?;
    let output = wait_within(child, STARTUP_TIMEOUT).map_err(|e| match e {
        WaitError::TimedOut => "Git didn't answer whether the folder is ignored".to_string(),
        WaitError::Io(message) => message,
    })?;
    // 0 when ignored, 1 when not, anything else an error
    return match output.status.code() {
        Some(0) => Ok(true),
        Some(1) => Ok(false),
        _ => Err(String::from_utf8_lossy(&output.stderr).trim().to_string()),
    };
}

#[cfg(test)]
fn is_own_checkout(root: &Path) -> bool {
    let top = |dir: &Path| {
        run(dir, &["rev-parse", "--show-toplevel"])
            .ok()
            .map(|o| o.stdout.trim().to_string())
    };
    return top(root) == top(Path::new(env!("CARGO_MANIFEST_DIR")));
}

/// Whether `root` is inside a repository's checkout
pub fn is_repository(root: &Path) -> bool {
    return run(root, &["rev-parse", "--is-inside-work-tree"])
        .is_ok_and(|o| o.ok && o.stdout.trim() == "true");
}

/// `spec` with a `<rev>:<path>` path made relative to the workspace, as git reads `<rev>:./<path>`. Blob ids pass
/// through.
fn in_workspace(spec: &str) -> String {
    return match spec.split_once(':') {
        Some((rev, path)) if !rev.is_empty() && !path.starts_with("./") => {
            format!("{rev}:./{path}")
        }
        _ => spec.to_string(),
    };
}

pub fn has_commits(root: &Path) -> bool {
    return try_has_commits(root).unwrap_or(false);
}

/// Whether the repository has a version, failing when git can't tell, such as when it doesn't answer
pub fn try_has_commits(root: &Path) -> Result<bool, String> {
    let output = run_within(
        root,
        &["rev-parse", "--verify", "-q", "HEAD"],
        STARTUP_TIMEOUT,
    )?;
    // `-q` prints nothing and exits with 1 when there is no HEAD yet
    if !output.ok && !output.stderr.is_empty() {
        return Err(output.stderr);
    }
    return Ok(output.ok);
}

/// Blob id of the file as it is on disk now, also storing it so the content can be restored later
pub fn store_file(root: &Path, rel: &str) -> Result<String, String> {
    let out = run_ok(root, &["hash-object", "-w", "--", rel])?;
    return Ok(out.trim().to_string());
}

/// Stores `bytes` as the content of `rel` would be stored, through the filters `.gitattributes` gives that path, and
/// returns its blob id
pub fn store_bytes_at(root: &Path, rel: &str, bytes: &[u8]) -> Result<String, String> {
    let path = format!("--path={rel}");
    let output = run_bytes(root, &["hash-object", "-w", "--stdin", &path], Some(bytes))?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(String::from_utf8_lossy(&output.stdout).trim().to_string());
}

/// Blob ids of several files on disk, without storing them
pub fn hash_files(root: &Path, rels: &[String]) -> Result<Vec<String>, String> {
    return hash_many(root, rels, false);
}

/// `store_file` of several files, with one git call per 500
pub fn store_files(root: &Path, rels: &[String]) -> Result<Vec<String>, String> {
    return hash_many(root, rels, true);
}

fn hash_many(root: &Path, rels: &[String], is_stored: bool) -> Result<Vec<String>, String> {
    let mut ids = Vec::with_capacity(rels.len());
    // In chunks, so thousands of paths stay below the argument length limit
    for chunk in rels.chunks(500) {
        let mut args = if is_stored {
            vec!["hash-object", "-w", "--"]
        } else {
            vec!["hash-object", "--"]
        };
        args.extend(chunk.iter().map(|s| s.as_str()));
        let out = run_ok(root, &args)?;
        ids.extend(out.lines().map(|l| l.trim().to_string()));
    }
    return Ok(ids);
}

/// Content of `spec`, either a blob id or `<rev>:<path>`, as text to show, or `None` when it doesn't
/// exist. Bytes that aren't UTF-8 are replaced, so never write this back; `read_blob_bytes` is exact.
pub fn read_blob(root: &Path, spec: &str) -> Result<Option<String>, String> {
    return Ok(read_blob_bytes(root, spec)?.map(|b| String::from_utf8_lossy(&b).to_string()));
}

/// Content of `spec` exactly as stored, or `None` when it doesn't exist: a `<rev>:<path>` whose version has no such
/// file, or there is no such version yet, or a blob id git doesn't have. Any other failure, such as a damaged object
/// or a blob the version names but git can't find, is an error, so a caller never takes it for a file that isn't
/// there and deletes the file.
pub fn read_blob_bytes(root: &Path, spec: &str) -> Result<Option<Vec<u8>>, String> {
    let spec = in_workspace(spec);
    let output = run_bytes(root, &["cat-file", "blob", &spec], None)?;
    if output.ok {
        return Ok(Some(output.stdout));
    }
    // `rev-parse` finds a version's file without reading it, failing without a word when there is none, and
    // `cat-file -e` tells a blob git doesn't have from one it has but can't unpack
    let names_nothing = if spec.contains(':') {
        let found = run(root, &["rev-parse", "-q", "--verify", &spec])?;
        !found.ok && found.stderr.is_empty()
    } else {
        !run(root, &["cat-file", "-e", &spec])?.ok
    };
    if names_nothing {
        return Ok(None);
    }
    return Err(format!("Git can't read {spec}: {}", output.stderr));
}

/// Blob id of `rel` in the last version, `None` when it has no such file
pub fn head_blob_id(root: &Path, rel: &str) -> Option<String> {
    let spec = in_workspace(&format!("HEAD:{rel}"));
    return run(root, &["rev-parse", "-q", "--verify", &spec])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string());
}

/// Blob id of every file in the last version by path, from one `git ls-tree`
pub fn head_blob_ids(root: &Path) -> Result<HashMap<String, String>, String> {
    if !has_commits(root) {
        return Ok(HashMap::new());
    }
    // Only the workspace's folder, with paths from it
    let out = run_ok(root, &["ls-tree", "-r", "-z", "HEAD"])?;
    let mut ids = HashMap::new();
    // Each record is `<mode> <type> <id>\t<path>`
    for record in out.split('\0') {
        let Some((meta, path)) = record.split_once('\t') else {
            continue;
        };
        let mut fields = meta.split(' ');
        if let (Some(_), Some("blob"), Some(id)) = (fields.next(), fields.next(), fields.next()) {
            ids.insert(path.to_string(), id.to_string());
        }
    }
    return Ok(ids);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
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
    return status_of(root, &[]);
}

/// Like `status`, for only `paths` when there are any
pub fn status_of(root: &Path, paths: &[String]) -> Result<Vec<StatusEntry>, String> {
    if paths.is_empty() {
        return status_in(root, &[]);
    }
    let mut entries = Vec::new();
    // In chunks, so thousands of paths stay below the argument length limit: `status` reads no pathspec file
    for chunk in paths.chunks(500) {
        entries.extend(status_in(root, chunk)?);
    }
    return Ok(entries);
}

fn status_in(root: &Path, paths: &[String]) -> Result<Vec<StatusEntry>, String> {
    let mut args = vec![
        // Without refreshing the index, so the changes poll never holds git's index lock
        "--no-optional-locks",
        "status",
        "--porcelain=v1",
        "-z",
        "--untracked-files=all",
        "--no-renames",
    ];
    args.push("--");
    if paths.is_empty() {
        args.push(".");
    } else {
        args.extend(paths.iter().map(|p| p.as_str()));
    }
    // The changes poll runs this from the start; a big first status takes longer than opening's other calls
    let output = run_within(root, &args, STARTUP_TIMEOUT * 2)?;
    if !output.ok {
        return Err(output.stderr);
    }
    let out = output.stdout;
    // Porcelain paths start at the checkout's top
    let prefix = workspace::get(root).prefix();
    let mut entries = Vec::new();
    for record in out.split('\0').filter(|r| r.len() > 3) {
        let (code, path) = record.split_at(3);
        let code = code.trim();
        let Some(path) = path.strip_prefix(prefix.as_str()) else {
            continue;
        };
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
        args.extend(["-c", "user.name=Kioku", "-c", "user.email=kioku@localhost"]);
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
    /// The files it changed, at most `VERSION_FILES`, each by the path it had in this version
    pub files: Vec<VersionFile>,
    /// How many files it changed, also those left out of `files`
    pub file_count: usize,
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

// An import changes thousands of files in one version; showing it needs only the first ones
const VERSION_FILES: usize = 100;

/// The name versions are saved under: git's `user.name`, or "Kioku" when there is none
pub fn user_name(root: &Path) -> String {
    return configured_user(root).unwrap_or_else(|| "Kioku".to_string());
}

fn configured_user(root: &Path) -> Option<String> {
    return run(root, &["config", "user.name"])
        .ok()
        .filter(|o| o.ok)
        .map(|o| o.stdout.trim().to_string())
        .filter(|name| !name.is_empty());
}

pub fn log(root: &Path, rel: Option<&str>, limit: usize) -> Result<Vec<Version>, String> {
    if !has_commits(root) {
        return Ok(Vec::new());
    }
    let limit_arg = format!("-n{limit}");
    // Each record starts with \x1e and ends its fields with \x1f, then lists its files, all ended by NULs
    let mut args = vec![
        "log",
        "-z",
        "--name-status",
        "--relative",
        "--format=%x1e%H%x1f%an%x1f%at%x1f%s%x1f%(trailers:key=Kioku-Agent,valueonly,separator=%x1d)%x1f",
        limit_arg.as_str(),
    ];
    let in_folder = !workspace::get(root).prefix().is_empty();
    match rel {
        Some(rel) => args.extend(["--follow", "--", rel]),
        // Only versions that changed the workspace's folder, when it is one inside a checkout
        None if in_folder => args.extend(["--", "."]),
        None => {}
    }
    let out = run_ok(root, &args)?;
    let versions = out.split('\x1e').filter_map(parse_version).collect();
    return Ok(versions);
}

/// One version by its commit id
pub fn version(root: &Path, id: &str) -> Result<Option<Version>, String> {
    let out = run_ok(
        root,
        &[
            "log",
            "-z",
            "--name-status",
            "--relative",
            "--format=%x1e%H%x1f%an%x1f%at%x1f%s%x1f%(trailers:key=Kioku-Agent,valueonly,separator=%x1d)%x1f",
            "-n1",
            id,
        ],
    )?;
    return Ok(out.split('\x1e').find_map(parse_version));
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

fn parse_version(record: &str) -> Option<Version> {
    let (header, files) = record.split_once('\0').unwrap_or((record, ""));
    let fields: Vec<&str> = header.split('\x1f').collect();
    if fields.len() < 5 {
        return None;
    }
    let files = parse_name_status(files.trim_start_matches('\n'));
    return Some(Version {
        id: fields[0].to_string(),
        author: fields[1].to_string(),
        time: fields[2].parse().unwrap_or(0),
        message: fields[3].to_string(),
        agents: unique_agents(fields[4]),
        file_count: files.len(),
        files: files.into_iter().take(VERSION_FILES).collect(),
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
    use std::fs;

    #[cfg(unix)]
    #[test]
    fn a_command_that_hangs_fails_after_its_timeout() {
        let child = Command::new("sleep")
            .arg("5")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let started = Instant::now();
        assert!(matches!(
            wait_within(child, Duration::from_millis(100)),
            Err(WaitError::TimedOut)
        ));
        assert!(started.elapsed() < Duration::from_secs(2));

        let dir = tempfile::tempdir().unwrap();
        init_if_needed(dir.path()).unwrap();
        assert_eq!(try_has_commits(dir.path()), Ok(false));
        assert!(try_has_commits(&dir.path().join("missing")).is_err());
    }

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
    fn head_blob_ids_list_every_file_of_the_last_version() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        fs::create_dir(root.join("Bücher")).unwrap();
        fs::write(root.join("Bücher/Dune.md"), "a\n").unwrap();
        commit(root, &["Bücher/Dune.md".to_string()], "Add").unwrap();

        let ids = head_blob_ids(root).unwrap();

        assert_eq!(
            ids.get("Bücher/Dune.md"),
            head_blob_id(root, "Bücher/Dune.md").as_ref()
        );
        assert_eq!(ids.len(), 1);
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

        let versions = log(root, None, 10).unwrap();
        let followed = log(root, Some("Books.md"), 10).unwrap();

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
    }
}
