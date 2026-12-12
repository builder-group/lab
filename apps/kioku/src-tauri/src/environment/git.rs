//! Thin wrapper over the `git` command line: running git, where a folder sits in git, making a repository, which
//! files differ from the last version, and the blobs that hold file content. Every module that reads or stores a
//! file's content in git goes through it. Saving versions, listing them, blame and sync are `history::git`.
//!
//! Note: the CLI is used instead of libgit2 so pushes and pulls reuse the person's own git
//! credentials (Keychain helper, SSH agent) without any setup in the app.
//!
//! Git runs in the workspace's folder, which may be a folder inside a repository's checkout. Paths in and out are
//! relative to the workspace: arguments are relative to the folder git runs in already, `<rev>:<path>` specs get
//! `./`, and output that git writes from the checkout's top has `--relative` or loses the workspace's prefix.

use crate::common::process::{spawn, wait_within, Reading, WaitError, STOP_GRACE};
use crate::environment::{git_config, workspace};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::io::{Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, OnceLock};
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
    return run_bytes_within(root, args, input, CALL_TIMEOUT, &[]);
}

/// Like `run_with_input`, with `env` set for git, such as `GIT_INDEX_FILE` for a tree built beside the real index
pub fn run_with_env(
    root: &Path,
    args: &[&str],
    input: Option<&[u8]>,
    env: &[(&str, &str)],
) -> Result<GitOutput, String> {
    let output = run_bytes_within(root, args, input, CALL_TIMEOUT, env)?;
    return Ok(GitOutput {
        ok: output.ok,
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: output.stderr,
    });
}

/// Git calls that opening a workspace waits on. A git that doesn't answer, such as one waiting for macOS to
/// allow reading the folder, fails after this instead of keeping the window waiting.
pub const STARTUP_TIMEOUT: Duration = Duration::from_secs(15);

/// Every other git call but a transfer, which `run_streamed` runs. Many run under the workspace's lock, so a git that
/// hangs, such as one reading a file that isn't on the Mac yet, is ended after this and its call fails, instead of
/// holding every save of every process. Long enough for the slowest local call, storing many large files at once.
pub const CALL_TIMEOUT: Duration = Duration::from_secs(120);

/// How long a transfer may say nothing before it counts as hung. Git tells how far it is every second or so, and is
/// quiet longer only while the remote works through what it was sent.
pub const TRANSFER_SILENCE: Duration = Duration::from_secs(5 * 60);

/// Like `run`, failing when git hasn't finished within `timeout`
fn run_within(root: &Path, args: &[&str], timeout: Duration) -> Result<GitOutput, String> {
    let output = run_bytes_within(root, args, None, timeout, &[])?;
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
    timeout: Duration,
    env: &[(&str, &str)],
) -> Result<GitBytes, String> {
    #[cfg(test)]
    faults::check(args)?;
    #[cfg(test)]
    let timeout = faults::shortened(timeout);
    let mut command = git_command(root, args, env)?;
    command
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = spawn(&mut command).map_err(|e| format!("Can't run git ({e})"))?;
    // Written from a thread while the output is read, so git never waits on a full stdout while Kioku waits on a
    // full stdin, as `cat-file --batch-check` does with thousands of ids
    let writer = match (input, child.stdin.take()) {
        (Some(bytes), Some(stdin)) => Some(write_all(stdin, bytes.to_vec())),
        _ => None,
    };
    // A git past its deadline is ended, so its call fails rather than hold up the workspace's lock
    let output = wait_within(child, timeout).map_err(|e| match e {
        WaitError::TimedOut => format!(
            "Git didn't answer `git {}` within {} seconds. It may be waiting for permission to read this folder, \
             which System Settings → Privacy & Security can give, or for a file that isn't on this Mac yet.",
            command_name(args),
            timeout.as_secs()
        ),
        WaitError::Io(message) => message,
    })?;
    // A git that stops reading early, such as one that failed or was stopped, closes the pipe. Its exit status and
    // message tell what happened, so a failed write only counts when git says it succeeded.
    if let Some(writer) = writer {
        let written = writer.join().unwrap_or(Ok(()));
        if let (true, Err(e)) = (output.status.success(), written) {
            return Err(format!("Git didn't take all it was given ({e})"));
        }
    }
    return Ok(GitBytes {
        ok: output.status.success(),
        stdout: output.stdout,
        stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
    });
}

/// The git command `args` run, such as `hash-object`, past the options before it
fn command_name<'a>(args: &[&'a str]) -> &'a str {
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        match *arg {
            "-c" => {
                args.next();
            }
            arg if arg.starts_with('-') => {}
            arg => return arg,
        }
    }
    return "";
}

/// `git` with `args` in `root`, set up as every call runs it: the settings and environment that keep the
/// repository's config from running a program, see `git_config`, and what Kioku reads git's answers by
fn git_command(root: &Path, args: &[&str], env: &[(&str, &str)]) -> Result<Command, String> {
    let theirs = git_config::overrides_for(root)?;
    let mut args = args.to_vec();
    if let Some((at, option)) = git_config::pack_option(&args) {
        args.insert(at, option);
    }
    let mut command = plain_command()?;
    command
        // A pager runs only for a terminal, which Kioku's git never has; this says so for any setting
        .arg("--no-pager")
        .args(git_config::SETTINGS.iter().flat_map(|setting| ["-c", setting]))
        .args(theirs.iter().flat_map(|setting| ["-c", setting.as_str()]))
        .arg("-C")
        .arg(root)
        .args(args)
        // Fail instead of waiting for a password prompt nobody can see. Git Credential Manager's sign-in window
        // shows only where a caller allows it, such as connecting a backup.
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        // A remote that stops answering fails the call instead of holding it: SSH gives up on a silent server,
        // and HTTPS on a transfer slower than 1 KB/s for a minute. Set here, it also wins over the repository's
        // `core.sshCommand`.
        .env(
            "GIT_SSH_COMMAND",
            "ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=4",
        )
        .env("GIT_HTTP_LOW_SPEED_LIMIT", "1000")
        .env("GIT_HTTP_LOW_SPEED_TIME", "60")
        // Kioku never has git open an editor, and `git://` remotes connect without a proxy program, so the
        // repository's `core.editor` and `core.gitProxy` run nothing
        .env("GIT_EDITOR", ":")
        .env("GIT_PROXY_COMMAND", "")
        // Paths are file names, never patterns: `What next?.md` must not match `What nextX.md`
        .env("GIT_LITERAL_PATHSPECS", "1")
        .envs(env.iter().copied())
        // Git's own words in English whatever language Kioku was started in, such as `kioku mcp` from a German
        // shell, since sync and blame read some of them. Set last, so no caller changes them.
        .env("LC_ALL", "C")
        .env("LANGUAGE", "C");
    return Ok(command);
}

/// `git` without the variables a git that started Kioku sets, such as `kioku mcp` run from a hook, which would point
/// every call at another repository, index or configuration, and with git's words in English. Fails with
/// `GIT_MISSING` when the Mac has no git.
pub fn plain_command() -> Result<Command, String> {
    let Some(binary) = binary() else {
        return Err(GIT_MISSING.to_string());
    };
    let mut command = Command::new(binary);
    #[cfg(test)]
    command.envs(faults::inherited());
    for name in INHERITED_REPOSITORY_ENV {
        command.env_remove(name);
    }
    command.env("LC_ALL", "C").env("LANGUAGE", "C");
    return Ok(command);
}

/// What every git call fails with when the Mac has no git, saying how to get one
pub const GIT_MISSING: &str = "Kioku needs git to save your notes and their versions, and this Mac has none. \
    Install Apple's Command Line Tools by running `xcode-select --install` in Terminal, or git from Homebrew, \
    then open Kioku again.";

/// The git every call runs, looked up on the first call and kept once found
fn binary() -> Option<&'static Path> {
    static FOUND: OnceLock<PathBuf> = OnceLock::new();
    if let Some(found) = FOUND.get() {
        return Some(found);
    }
    let found = find_binary(
        std::env::var_os("PATH").as_deref(),
        &is_executable,
        &has_command_line_tools,
    )?;
    return Some(FOUND.get_or_init(|| found));
}

/// Where git is: on `PATH`, then Homebrew's places, which an app started from Finder doesn't have on its `PATH`. Apple's
/// `/usr/bin/git` counts only with the Command Line Tools installed: without them it is a stub that asks to install
/// them and fails.
fn find_binary(
    path: Option<&OsStr>,
    is_executable: &dyn Fn(&Path) -> bool,
    has_command_line_tools: &dyn Fn() -> bool,
) -> Option<PathBuf> {
    let stub = Path::new(APPLE_GIT);
    let on_path: Vec<PathBuf> = path
        .map(|path| {
            std::env::split_paths(path)
                .map(|dir| dir.join("git"))
                .collect()
        })
        .unwrap_or_default();
    let found = on_path
        .into_iter()
        .chain(["/opt/homebrew/bin/git", "/usr/local/bin/git"].map(PathBuf::from))
        .find(|candidate| candidate != stub && is_executable(candidate));
    if found.is_some() {
        return found;
    }
    return (is_executable(stub) && has_command_line_tools()).then(|| stub.to_path_buf());
}

const APPLE_GIT: &str = "/usr/bin/git";

fn is_executable(path: &Path) -> bool {
    return std::fs::metadata(path)
        .map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
        .unwrap_or(false);
}

/// Whether Apple's developer tools are installed, which `/usr/bin/git` runs. `xcode-select -p` answers at once and
/// never shows the install dialog.
fn has_command_line_tools() -> bool {
    return Command::new("/usr/bin/xcode-select")
        .arg("-p")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success());
}

/// What git sets for the repository a command of its runs in, the variables git itself clears before it runs a
/// command in another repository
const INHERITED_REPOSITORY_ENV: [&str; 15] = [
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_CONFIG",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_PARAMETERS",
    "GIT_DIR",
    "GIT_GRAFT_FILE",
    "GIT_IMPLICIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_NO_REPLACE_OBJECTS",
    "GIT_OBJECT_DIRECTORY",
    "GIT_PREFIX",
    "GIT_REPLACE_REF_BASE",
    "GIT_SHALLOW_FILE",
    "GIT_WORK_TREE",
];

/// What `run_streamed` fails with when it was stopped
pub const STOPPED: &str = "Stopped";

/// Like `run_with_env`, for a long transfer such as a first backup: each progress line git writes to stderr, such
/// as `Writing objects:  40% (4/10), 1.2 MiB`, goes to `on_progress` as it comes, and setting `stop` ends git and
/// everything it started, failing with `STOPPED`. Pass `--progress` for git to write progress without a terminal.
///
/// A transfer has no deadline, but one that says nothing for `silence` is ended, and answers that it timed out as git
/// answers it. Without `silence` only `stop` ends it.
pub fn run_streamed(
    root: &Path,
    args: &[&str],
    env: &[(&str, &str)],
    stop: &AtomicBool,
    silence: Option<Duration>,
    on_progress: &mut dyn FnMut(&str),
) -> Result<GitOutput, String> {
    #[cfg(test)]
    faults::check(args)?;
    let mut command = git_command(root, args, env)?;
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Its own process group, so stopping it also stops the pack and transport processes git starts
        .process_group(0);
    let mut child = spawn(&mut command).map_err(|e| format!("Can't run git ({e})"))?;
    let stdout = Reading::of(child.stdout.take());
    let lines = read_lines(child.stderr.take());
    let mut stderr = Vec::new();
    let mut heard_at = Instant::now();
    let status = loop {
        if stop.load(Ordering::Relaxed) {
            stop_group(&mut child);
            return Err(STOPPED.to_string());
        }
        match lines.recv_timeout(Duration::from_millis(50)) {
            Ok(line) => {
                heard_at = Instant::now();
                if is_progress(&line) {
                    on_progress(&line);
                } else {
                    stderr.push(line);
                }
            }
            // Git closed stderr as it ended
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                break child.wait().map_err(|e| e.to_string())?;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                let quiet = heard_at.elapsed();
                // Something git left running can keep stderr open after it ended
                if quiet >= STOP_GRACE {
                    if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
                        break status;
                    }
                }
                if silence.is_some_and(|silence| quiet >= silence) {
                    stop_group(&mut child);
                    return Ok(GitOutput {
                        ok: false,
                        stdout: String::new(),
                        stderr: format!("`git {}` timed out", command_name(args)),
                    });
                }
            }
        }
    };
    let stdout = stdout
        .finish(Instant::now() + STOP_GRACE)
        .unwrap_or_default();
    return Ok(GitOutput {
        ok: status.success(),
        stdout: String::from_utf8_lossy(&stdout).to_string(),
        stderr: stderr.join("\n"),
    });
}

/// Git's stderr in lines as they come. Progress rewrites its line with `\r`, so that ends a line too.
fn read_lines(pipe: Option<impl Read + Send + 'static>) -> mpsc::Receiver<String> {
    let (send, receive) = mpsc::channel();
    std::thread::spawn(move || {
        let Some(mut pipe) = pipe else {
            return;
        };
        let mut line = Vec::new();
        let mut buffer = [0u8; 4096];
        while let Ok(read) = pipe.read(&mut buffer) {
            if read == 0 {
                break;
            }
            for &byte in &buffer[..read] {
                if byte == b'\r' || byte == b'\n' {
                    let text = String::from_utf8_lossy(&line).trim().to_string();
                    line.clear();
                    if !text.is_empty() && send.send(text).is_err() {
                        return;
                    }
                } else {
                    line.push(byte);
                }
            }
        }
        let text = String::from_utf8_lossy(&line).trim().to_string();
        if !text.is_empty() {
            let _ = send.send(text);
        }
    });
    return receive;
}

/// A line of git's progress, such as `Writing objects:  40% (4/10)` or `remote: Resolving deltas: 100% (3/3)`,
/// which never explains a failure
fn is_progress(line: &str) -> bool {
    let line = line.strip_prefix("remote: ").unwrap_or(line);
    return line.contains("% (")
        || line.starts_with("Enumerating objects")
        || line.starts_with("Total ")
        || line.starts_with("Delta compression");
}

/// Ends `child` and the processes it started in its group
fn stop_group(child: &mut Child) {
    // SAFETY: a plain signal to the group this call made, by the id the system gave it
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Writes `bytes` to git's stdin, then closes it so git knows the input ended. A pipe git closed early isn't an
/// error here; the caller reads why from git's exit.
fn write_all(
    mut pipe: impl Write + Send + 'static,
    bytes: Vec<u8>,
) -> std::thread::JoinHandle<std::io::Result<()>> {
    return std::thread::spawn(move || {
        let written = pipe.write_all(&bytes);
        drop(pipe);
        return match written {
            Err(e) if e.kind() == std::io::ErrorKind::BrokenPipe => Ok(()),
            other => other,
        };
    });
}

pub fn run_ok(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = run(root, args)?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(output.stdout);
}

/// A git index of its own in the workspace's local folder, for building a tree without touching the index the
/// person stages in, removed when dropped. Pass `env()` to each git call that uses it.
pub struct IndexFile {
    path: String,
}

impl IndexFile {
    pub fn new(root: &Path) -> Result<IndexFile, String> {
        static MADE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let folder = workspace::local_dir(root)?;
        std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        // One per call, as listing sync conflicts runs without the workspace's lock and `kioku mcp` is another
        // process
        let n = MADE.fetch_add(1, Ordering::Relaxed);
        let name = format!("index-{}-{n}", std::process::id());
        return Ok(IndexFile {
            path: folder.join(name).to_string_lossy().to_string(),
        });
    }

    pub fn env(&self) -> (&str, &str) {
        return ("GIT_INDEX_FILE", self.path.as_str());
    }
}

impl Drop for IndexFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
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
    // Without literal pathspecs, which `check-ignore` refuses. From the checkout's top, with the folder's trailing
    // `/`, so patterns for folders match it.
    let output = run_bytes_within(
        Path::new(top.trim()),
        &["check-ignore", "-q", "--", prefix],
        None,
        STARTUP_TIMEOUT,
        &[("GIT_LITERAL_PATHSPECS", "0")],
    )?;
    // 0 when ignored, 1 without a word when not, anything else an error
    if !output.ok && !output.stderr.is_empty() {
        return Err(output.stderr);
    }
    return Ok(output.ok);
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

/// The object `spec` names, such as `HEAD`, `origin/main^{commit}` or `HEAD:Plan.md`, `None` when nothing has that
/// name, such as a branch without versions yet. Fails when git can't tell, so no caller takes a git that didn't
/// answer for a name that names nothing.
pub fn rev(root: &Path, spec: &str) -> Result<Option<String>, String> {
    let spec = in_workspace(spec);
    let output = run_within(
        root,
        &["rev-parse", "-q", "--verify", &spec],
        STARTUP_TIMEOUT,
    )?;
    if output.ok {
        return Ok(Some(output.stdout.trim().to_string()));
    }
    // `-q` fails without a word when nothing has that name
    if output.stderr.is_empty() {
        return Ok(None);
    }
    return Err(output.stderr);
}

/// Whether the repository has a version, failing when git can't tell
pub fn try_has_commits(root: &Path) -> Result<bool, String> {
    return Ok(rev(root, "HEAD")?.is_some());
}

/// `try_has_commits` for what only shows, where a git that doesn't answer reads as no versions. Nothing that changes
/// files or records decides by it.
pub fn has_commits(root: &Path) -> bool {
    return try_has_commits(root).unwrap_or(false);
}

/// Whether the commit `ancestor` is `of` or one of its ancestors, failing when git can't tell
pub fn is_ancestor(root: &Path, ancestor: &str, of: &str) -> Result<bool, String> {
    let output = run(root, &["merge-base", "--is-ancestor", ancestor, of])?;
    // 0 when it is, 1 without a word when it isn't, anything else an error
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

/// Stores `bytes` as a blob as they are and returns its id
pub fn store_bytes(root: &Path, bytes: &[u8]) -> Result<String, String> {
    let output = run_bytes(root, &["hash-object", "-w", "--stdin"], Some(bytes))?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(String::from_utf8_lossy(&output.stdout).trim().to_string());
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

/// Git's line merge of three blobs by their ids, `git merge-file -p` of `[current, base, other]` with `flags` such
/// as `--theirs` or `--union`: `ok` when it was clean, and otherwise stdout holds the merge with conflict markers, or
/// nothing when git failed.
///
/// The blobs go through files in a temporary folder rather than `--object-id`, which needs git 2.43 while the git of
/// macOS's Command Line Tools stayed on 2.39. Each side is labeled with its id, as `--object-id` labels it.
pub fn merge_blobs(root: &Path, sides: [&str; 3], flags: &[&str]) -> Result<GitBytes, String> {
    let dir = tempfile::Builder::new()
        .prefix("kioku-merge-")
        .tempdir()
        .map_err(|e| format!("Can't make a folder to merge in ({e})"))?;
    let mut files = Vec::with_capacity(3);
    for (name, id) in ["current", "base", "other"].into_iter().zip(sides) {
        let bytes = read_blob_bytes(root, id)?.ok_or_else(|| format!("Git has no blob {id}"))?;
        let file = dir.path().join(name);
        std::fs::write(&file, bytes).map_err(|e| format!("Can't write {name} to merge ({e})"))?;
        files.push(file.to_string_lossy().to_string());
    }
    let mut args = vec!["merge-file", "-p"];
    args.extend_from_slice(flags);
    for id in sides {
        args.extend(["-L", id]);
    }
    args.extend(files.iter().map(String::as_str));
    return run_bytes(root, &args, None);
}

/// Blob id of `rel` in the last version, `None` when it has no such file or there is no version yet
pub fn head_blob_id(root: &Path, rel: &str) -> Result<Option<String>, String> {
    return rev(root, &format!("HEAD:{rel}"));
}

/// Blob id of every file in the last version by path, from one `git ls-tree`
pub fn head_blob_ids(root: &Path) -> Result<HashMap<String, String>, String> {
    if !try_has_commits(root)? {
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
    /// Blob id of the file in the last version, `None` for a file added since
    pub head: Option<String>,
}

/// How the hidden file a write goes through before it is renamed over its file starts, see `files::write_bytes`
pub const WRITING_PREFIX: &str = ".kioku-write-";

/// Whether `path` is such a file, which is gone a moment later and never a change
fn is_being_written(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    return name.starts_with(WRITING_PREFIX);
}

/// Files that differ from the last version, untracked files included, without files being written
pub fn status(root: &Path) -> Result<Vec<StatusEntry>, String> {
    return status_of(root, &[]);
}

/// Like `status`, for only `paths` when there are any
pub fn status_of(root: &Path, paths: &[String]) -> Result<Vec<StatusEntry>, String> {
    if paths.is_empty() {
        return status_in(root, &[]);
    }
    if paths.len() <= STATUS_PATHS {
        return status_in(root, paths);
    }
    // Git matches every file of the workspace against every path it is given, and `status` reads no pathspec file, so
    // thousands of paths, such as a property renamed across a big database, read the whole status once and keep the
    // entries at or below them
    let wanted: HashSet<&str> = paths.iter().map(String::as_str).collect();
    let mut entries = status_in(root, &[])?;
    entries.retain(|entry| {
        return std::iter::successors(Some(entry.path.as_str()), |path| {
            return path.rsplit_once('/').map(|(parent, _)| parent);
        })
        .any(|path| wanted.contains(path));
    });
    return Ok(entries);
}

/// The most paths `status_of` gives git as pathspecs
const STATUS_PATHS: usize = 500;

fn status_in(root: &Path, paths: &[String]) -> Result<Vec<StatusEntry>, String> {
    let mut args = vec![
        // Without refreshing the index, so the changes poll never holds git's index lock
        "--no-optional-locks",
        "status",
        // The second format names each changed file's blob in the last version, so no `ls-tree` is needed for it
        "--porcelain=v2",
        "-z",
        "--untracked-files=all",
        "--no-renames",
        // A submodule isn't a page, and its status would run git in it under its own config
        "--ignore-submodules=all",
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
    let prefix = workspace::get(root).prefix()?;
    let mut entries = Vec::new();
    for record in out.split('\0') {
        let Some(status) = status_record(record) else {
            continue;
        };
        let Some(path) = status.path.strip_prefix(prefix.as_str()) else {
            continue;
        };
        // Nested repositories (reported as `dir/` or as a submodule) and symlinks aren't pages and can't be hashed as
        // files
        let is_link = std::fs::symlink_metadata(root.join(path))
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false);
        if status.is_submodule || path.ends_with('/') || is_link || is_being_written(path) {
            continue;
        }
        let state = if status.code.contains('D') {
            FileState::Deleted
        } else if status.code == "?" || status.code.contains('A') {
            FileState::Added
        } else {
            FileState::Modified
        };
        entries.push(StatusEntry {
            path: path.to_string(),
            state,
            head: status.head,
        });
    }
    return Ok(entries);
}

/// One record of `status --porcelain=v2 -z`, see git-status(1)
struct StatusRecord<'a> {
    /// `XY` with `.` for unchanged, or `?` for an untracked file
    code: &'a str,
    path: &'a str,
    head: Option<String>,
    is_submodule: bool,
}

/// A record of `status --porcelain=v2 -z`: `1 XY sub mH mI mW hH hI path` for a changed file, `u XY sub m1 m2 m3 mW h1
/// h2 h3 path` for an unmerged one, `? path` for an untracked one. `None` for anything else, such as the original
/// path of a rename, which `--no-renames` leaves out.
fn status_record(record: &str) -> Option<StatusRecord<'_>> {
    let (kind, rest) = record.split_once(' ')?;
    let (fields, head_at) = match kind {
        "?" => {
            return Some(StatusRecord {
                code: "?",
                path: rest,
                head: None,
                is_submodule: false,
            })
        }
        "1" => (7, 5),
        "u" => (9, 7),
        _ => return None,
    };
    let parts: Vec<&str> = rest.splitn(fields + 1, ' ').collect();
    let path = *parts.get(fields)?;
    // A file in no version has an id of only zeros
    let head = parts
        .get(head_at)
        .filter(|id| !id.bytes().all(|b| b == b'0'))
        .map(|id| id.to_string());
    return Some(StatusRecord {
        code: parts[0],
        path,
        head,
        is_submodule: parts.get(1).is_some_and(|sub| sub.starts_with('S')),
    });
}

/// Git calls a test makes fail, as a git that doesn't answer under load would, or acts just before, as another app
/// writing meanwhile would
#[cfg(test)]
pub mod faults {
    use std::cell::RefCell;
    use std::time::Duration;

    /// An action and the arguments of the call it runs before
    type Before = (Vec<String>, Box<dyn FnOnce()>);

    thread_local! {
        // Per thread, so tests running at once don't fail each other's calls
        static FAILING: RefCell<Vec<Vec<String>>> = const { RefCell::new(Vec::new()) };
        // The git calls on this thread while a `Counting` lives, for tests that count what an action costs
        static COUNTED: RefCell<Option<Vec<String>>> = const { RefCell::new(None) };
        // What to do once just before the first call that starts with a prefix
        static BEFORE: RefCell<Vec<Before>> = RefCell::new(Vec::new());
        // Variables git calls on this thread get as if Kioku had been started with them
        static INHERITED: RefCell<Vec<(String, String)>> = const { RefCell::new(Vec::new()) };
        // The longest a git call on this thread may take while a `Hurrying` lives
        static DEADLINE: RefCell<Option<Duration>> = const { RefCell::new(None) };
    }

    /// Gives every git call on this thread at most `deadline`, so a test of a git that hangs ends soon, while the
    /// guard lives
    #[must_use]
    pub fn hurry(deadline: Duration) -> Hurrying {
        DEADLINE.with_borrow_mut(|d| *d = Some(deadline));
        return Hurrying;
    }

    pub struct Hurrying;

    impl Drop for Hurrying {
        fn drop(&mut self) {
            DEADLINE.with_borrow_mut(|d| *d = None);
        }
    }

    pub(super) fn shortened(timeout: Duration) -> Duration {
        return DEADLINE.with_borrow(|d| d.map_or(timeout, |d| d.min(timeout)));
    }

    /// Gives git calls on this thread `vars` as if Kioku had been started with them, such as from a shell in
    /// another language, while the guard lives
    #[must_use]
    pub fn inherit(vars: &[(&str, &str)]) -> Inheriting {
        let vars = vars.iter().map(|(k, v)| (k.to_string(), v.to_string()));
        INHERITED.with_borrow_mut(|inherited| inherited.extend(vars));
        return Inheriting;
    }

    pub struct Inheriting;

    impl Drop for Inheriting {
        fn drop(&mut self) {
            INHERITED.with_borrow_mut(Vec::clear);
        }
    }

    pub(super) fn inherited() -> Vec<(String, String)> {
        return INHERITED.with_borrow(Clone::clone);
    }

    /// Runs `action` once, just before the first git call on this thread whose arguments start with `prefix`
    pub fn before(prefix: &[&str], action: impl FnOnce() + 'static) {
        let prefix: Vec<String> = prefix.iter().map(|arg| arg.to_string()).collect();
        BEFORE.with_borrow_mut(|before| before.push((prefix, Box::new(action))));
    }

    fn starts_with(args: &[&str], prefix: &[String]) -> bool {
        return prefix.len() <= args.len() && prefix.iter().zip(args).all(|(p, a)| p == a);
    }

    /// Counts the git processes this thread starts from now on, until the guard is dropped
    #[must_use]
    pub fn count() -> Counting {
        COUNTED.with_borrow_mut(|counted| *counted = Some(Vec::new()));
        return Counting;
    }

    pub struct Counting;

    impl Counting {
        /// The calls so far, each as its arguments, and starts again
        pub fn take(&self) -> Vec<String> {
            return COUNTED
                .with_borrow_mut(|counted| counted.replace(Vec::new()).unwrap_or_default());
        }
    }

    impl Drop for Counting {
        fn drop(&mut self) {
            COUNTED.with_borrow_mut(|counted| *counted = None);
        }
    }

    /// Fails each git call on this thread whose arguments start with `prefix`, while the guard lives
    #[must_use]
    pub fn fail(prefix: &[&str]) -> Failing {
        let prefix: Vec<String> = prefix.iter().map(|arg| arg.to_string()).collect();
        FAILING.with_borrow_mut(|failing| failing.push(prefix.clone()));
        return Failing(prefix);
    }

    pub struct Failing(Vec<String>);

    impl Drop for Failing {
        fn drop(&mut self) {
            FAILING.with_borrow_mut(|failing| {
                if let Some(at) = failing.iter().position(|p| *p == self.0) {
                    failing.remove(at);
                }
            });
        }
    }

    pub(super) fn check(args: &[&str]) -> Result<(), String> {
        COUNTED.with_borrow_mut(|counted| {
            if let Some(counted) = counted {
                counted.push(args.join(" "));
            }
        });
        let action = BEFORE.with_borrow_mut(|before| {
            let at = before
                .iter()
                .position(|(prefix, _)| starts_with(args, prefix))?;
            return Some(before.remove(at).1);
        });
        if let Some(action) = action {
            action();
        }
        let fails = FAILING.with_borrow(|failing| {
            return failing.iter().any(|prefix| starts_with(args, prefix));
        });
        if fails {
            return Err(format!("Git didn't answer `git {}`", args.join(" ")));
        }
        return Ok(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::history::git::commit;
    use std::fs;

    #[test]
    fn git_is_found_where_an_app_started_from_finder_has_it() {
        let installed = |paths: &'static [&'static str]| {
            move |p: &Path| paths.iter().any(|i| Path::new(i) == p)
        };
        let finder_path = OsStr::new("/usr/bin:/bin:/usr/sbin:/sbin");
        let homebrew = installed(&["/usr/bin/git", "/opt/homebrew/bin/git"]);
        assert_eq!(
            find_binary(Some(finder_path), &homebrew, &|| true),
            Some(PathBuf::from("/opt/homebrew/bin/git"))
        );
        // A git on PATH comes first, such as one a terminal's PATH names
        let own = installed(&["/Users/a/bin/git", "/opt/homebrew/bin/git"]);
        assert_eq!(
            find_binary(Some(OsStr::new("/Users/a/bin:/usr/bin")), &own, &|| false),
            Some(PathBuf::from("/Users/a/bin/git"))
        );
        // Apple's git only with the Command Line Tools, since without them it is a stub that asks to install them
        let apple = installed(&["/usr/bin/git"]);
        assert_eq!(
            find_binary(Some(finder_path), &apple, &|| true),
            Some(PathBuf::from(APPLE_GIT))
        );
        assert_eq!(find_binary(Some(finder_path), &apple, &|| false), None);
        assert_eq!(find_binary(None, &installed(&[]), &|| true), None);
    }

    #[test]
    fn git_answers_in_english_whatever_language_kioku_was_started_in() {
        let dir = tempfile::tempdir().unwrap();
        init_if_needed(dir.path()).unwrap();
        let _german = faults::inherit(&[
            ("LANG", "de_DE.UTF-8"),
            ("LC_ALL", "de_DE.UTF-8"),
            ("LC_MESSAGES", "de_DE.UTF-8"),
            ("LANGUAGE", "de"),
        ]);

        // A message sync reads, which a git with translations gives in German otherwise
        let output = run(dir.path(), &["ls-remote", "./nowhere"]).unwrap();

        assert!(!output.ok);
        assert!(
            output
                .stderr
                .contains("Could not read from remote repository"),
            "{}",
            output.stderr
        );
    }

    #[test]
    fn a_git_that_hangs_is_ended_and_its_call_fails() {
        use std::os::unix::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        init_if_needed(dir.path()).unwrap();
        // A file whose reading never ends, as one that isn't on the Mac yet can be
        let stuck = dir.path().join("Stuck.md");
        let name = std::ffi::CString::new(stuck.to_string_lossy().as_bytes()).unwrap();
        // SAFETY: a path as a C string, and the mode of the pipe made there
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
        let _hurry = faults::hurry(Duration::from_millis(300));
        let started = std::time::Instant::now();

        let stored = store_file(dir.path(), "Stuck.md");

        let message = stored.unwrap_err();
        assert!(message.contains("`git hash-object`"), "{message}");
        assert!(started.elapsed() < Duration::from_secs(5));
        // No git reads the pipe any more: opening it to write without waiting finds no reader
        let opened = fs::OpenOptions::new()
            .write(true)
            .custom_flags(libc::O_NONBLOCK)
            .open(&stuck);
        assert_eq!(opened.unwrap_err().raw_os_error(), Some(libc::ENXIO));
    }

    #[test]
    fn a_transfer_that_says_nothing_is_ended_and_answers_that_it_timed_out() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let (here, remote) = (dir.path().join("here"), dir.path().join("backup.git"));
        fs::create_dir(&here).unwrap();
        init_if_needed(&here).unwrap();
        fs::write(here.join("Plan.md"), "a\n").unwrap();
        commit(&here, &["Plan.md".to_string()], "Add").unwrap();
        let remote = remote.to_string_lossy().to_string();
        run_ok(&here, &["init", "-q", "--bare", &remote]).unwrap();
        // A backup that takes the upload and never answers
        let hook = Path::new(&remote).join("hooks/pre-receive");
        fs::create_dir_all(hook.parent().unwrap()).unwrap();
        fs::write(&hook, "#!/bin/sh\nexec sleep 60\n").unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        let started = Instant::now();

        let pushed = run_streamed(
            &here,
            &["push", "--progress", &remote, "main"],
            &[],
            &AtomicBool::new(false),
            Some(Duration::from_secs(3)),
            &mut |_| {},
        )
        .unwrap();

        assert!(!pushed.ok);
        assert!(pushed.stderr.contains("timed out"), "{}", pushed.stderr);
        assert!(started.elapsed() < Duration::from_secs(30));
    }

    #[test]
    fn whether_there_are_versions_fails_when_git_can_not_tell() {
        let dir = tempfile::tempdir().unwrap();
        init_if_needed(dir.path()).unwrap();
        assert_eq!(try_has_commits(dir.path()), Ok(false));
        assert!(try_has_commits(&dir.path().join("missing")).is_err());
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
            head_blob_id(root, "Bücher/Dune.md").unwrap().as_ref()
        );
        assert_eq!(ids.len(), 1);
    }

    #[test]
    fn a_git_that_started_kioku_points_no_call_at_its_repository() {
        let other = tempfile::tempdir().unwrap();
        init_if_needed(other.path()).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        fs::write(root.join("Plan.md"), "a\n").unwrap();
        // As a hook that runs `kioku mcp` passes them on
        let git_dir = other.path().join(".git");
        std::env::set_var("GIT_DIR", &git_dir);
        std::env::set_var("GIT_INDEX_FILE", git_dir.join("index"));

        let saved = commit(root, &["Plan.md".to_string()], "Plan");
        let is_ignored = is_ignored(root, "Plan.md");

        std::env::remove_var("GIT_DIR");
        std::env::remove_var("GIT_INDEX_FILE");
        saved.unwrap();
        assert_eq!(is_ignored, Ok(false));
        assert!(head_blob_id(root, "Plan.md").unwrap().is_some());
        assert_eq!(try_has_commits(other.path()), Ok(false));
    }

    #[test]
    fn status_leaves_out_files_being_written() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        fs::create_dir(root.join("Projects")).unwrap();
        fs::write(root.join("Projects/Plan.md"), "a\n").unwrap();
        fs::write(root.join("Projects/.kioku-write-1-2"), "a\n").unwrap();

        let paths: Vec<String> = status(root).unwrap().into_iter().map(|e| e.path).collect();

        assert_eq!(paths, vec!["Projects/Plan.md".to_string()]);
    }

    #[test]
    fn status_of_more_paths_than_git_is_given_keeps_only_those_at_or_below_them() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        fs::create_dir_all(root.join("Tasks")).unwrap();
        fs::create_dir_all(root.join("Notes/Old")).unwrap();
        let tasks: Vec<String> = (0..STATUS_PATHS + 100)
            .map(|i| format!("Tasks/Task {i}.md"))
            .collect();
        for task in &tasks {
            fs::write(root.join(task), "a\n").unwrap();
        }
        fs::write(root.join("Tasks/Unasked.md"), "a\n").unwrap();
        fs::write(root.join("Notes/Old/Plan.md"), "a\n").unwrap();
        fs::write(root.join("Notes Old.md"), "a\n").unwrap();
        let mut asked = tasks.clone();
        asked.push("Notes".to_string());

        let mut paths: Vec<String> = status_of(root, &asked)
            .unwrap()
            .into_iter()
            .map(|e| e.path)
            .collect();

        paths.sort();
        let mut expected = tasks;
        expected.push("Notes/Old/Plan.md".to_string());
        expected.sort();
        assert_eq!(paths, expected);
    }
}
