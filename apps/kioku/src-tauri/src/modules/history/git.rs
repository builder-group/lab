//! Versions in git: saving them, listing them, blame and branches. Sync with a remote is `modules::sync`. Running git,
//! status and blobs are `environment::git`.
//!
//! Paths in and out are relative to the workspace, as in `environment::git`.

use crate::common::timing::lap;
use crate::environment::git::{
    self, run, run_ok, run_with_env, run_with_input, try_has_commits, FileState, IndexFile,
};
use crate::environment::workspace;
use kioku_format::names;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::Path;

pub fn commit(root: &Path, paths: &[String], message: &str) -> Result<(), String> {
    return commit_with(root, paths, &[], message);
}

/// Like `commit`, with the files in `blobs` saved as the given blob ids instead of as they are on disk, `None` for a
/// file the version deletes. The blobs must be stored, as the trust record's are.
///
/// The version is the last one with only these files changed, built in an index of its own: what the person staged
/// with git, also elsewhere in the checkout around a workspace inside one, stays staged and out of the version, and
/// changes waiting for review stay out too. Built with git's plumbing, so no hook runs and no file is read but these.
/// Git's own index then has these files as the version has them, as after a commit in a terminal.
///
/// A file iCloud moved off this Mac to free space looks deleted, so a version leaves it out (`is_evicted`).
pub fn commit_with(
    root: &Path,
    paths: &[String],
    blobs: &[(String, Option<String>)],
    message: &str,
) -> Result<(), String> {
    let paths: Vec<String> = paths
        .iter()
        .filter(|path| !is_evicted(root, path))
        .cloned()
        .collect();
    let blobs: Vec<(String, Option<String>)> = blobs
        .iter()
        .filter(|(path, blob)| blob.is_some() || !is_evicted(root, path))
        .cloned()
        .collect();
    let (paths, blobs) = (paths.as_slice(), blobs.as_slice());
    if paths.is_empty() && blobs.is_empty() {
        return Err("Nothing to save".to_string());
    }
    let parent = git::rev(root, "HEAD^{commit}")?;
    let index = IndexFile::new(root)?;
    let in_index = |args: &[&str], input: Option<&[u8]>| -> Result<String, String> {
        let output = run_with_env(root, args, input, &[index.env()])?;
        if !output.ok {
            return Err(output.stderr);
        }
        return Ok(output.stdout);
    };
    let reading = lap("commit: tree");
    if parent.is_some() {
        in_index(&["read-tree", "HEAD"], None)?;
    }
    // On stdin, since thousands of paths, such as a first version of a big import, exceed the argument limit
    let mut all: Vec<&str> = paths.iter().map(String::as_str).collect();
    all.extend(blobs.iter().map(|(path, _)| path.as_str()));
    let list = |paths: &[&str]| -> Vec<u8> {
        return paths.iter().flat_map(|p| p.bytes().chain([0])).collect();
    };
    let from_stdin = ["--pathspec-from-file=-", "--pathspec-file-nul"];
    if !paths.is_empty() {
        let mut add = vec!["add", "-A"];
        add.extend(from_stdin);
        in_index(&add, Some(&list(&all[..paths.len()])))?;
    }
    if !blobs.is_empty() {
        // An executable file stays one, as `git add` keeps it
        let executable: HashSet<String> = if parent.is_some() {
            executables(&in_index(&["ls-files", "-s", "-z"], None)?)
        } else {
            HashSet::new()
        };
        // Unlike other paths, `--index-info`'s start at the checkout's top
        let prefix = workspace::get(root).prefix()?;
        let mut info = Vec::new();
        for (path, blob) in blobs {
            let mode = if executable.contains(path) {
                "100755"
            } else {
                "100644"
            };
            let line = match blob {
                Some(id) => format!("{mode} {id}\t{prefix}{path}\0"),
                None => format!("0 {}\t{prefix}{path}\0", "0".repeat(40)),
            };
            info.extend_from_slice(line.as_bytes());
        }
        in_index(&["update-index", "-z", "--index-info"], Some(&info))?;
    }
    let tree = in_index(&["write-tree"], None)?.trim().to_string();
    drop(reading);
    let unchanged = match &parent {
        Some(_) => git::rev(root, "HEAD^{tree}")?,
        None => Some(
            run_ok(root, &["hash-object", "-t", "tree", "--stdin"])?
                .trim()
                .to_string(),
        ),
    };
    if unchanged.as_deref() == Some(tree.as_str()) {
        return Err("Nothing to save".to_string());
    }
    let message = cleaned(message);
    let mut args: Vec<&str> = identity_args(root);
    args.extend(["commit-tree", tree.as_str(), "-m", message.as_str()]);
    if let Some(parent) = &parent {
        args.extend(["-p", parent.as_str()]);
    }
    let commit = run_ok(root, &args)?.trim().to_string();
    let subject = message.lines().next().unwrap_or_default();
    let reflog = match parent {
        Some(_) => format!("commit: {subject}"),
        None => format!("commit (initial): {subject}"),
    };
    // Moves the branch only from the version the tree was built on, so a version saved meanwhile is never lost
    let old = parent.unwrap_or_default();
    run_ok(root, &["update-ref", "-m", &reflog, "HEAD", &commit, &old])?;
    let resetting = lap("commit: git's index");
    let mut reset = vec!["reset", "-q"];
    reset.extend(from_stdin);
    let output = run_with_input(root, &reset, Some(&list(&all)))?;
    if !output.ok {
        return Err(format!(
            "The version is saved, but git's index wasn't brought up to it: {}",
            output.stderr
        ));
    }
    // So `status` doesn't read the files again each time, as the reset kept no file times; a git that holds the
    // index meanwhile only costs that
    let _ = run(root, &["update-index", "-q", "--refresh"]);
    drop(resetting);
    pack_when_due(root);
    return Ok(());
}

/// Packs the repository's loose objects once there are many, as `git commit` does after each commit with git's
/// `gc --auto`, which a version built with git's plumbing never runs. Unpacked, every object is a file of its own,
/// and in a big workspace that has had thousands of them since its first version, reading many objects, such as a
/// version's tree or a page's history, opens a file for each. Git decides when: below its own threshold, thousands
/// of loose objects, this costs a look at one folder; past it git packs in a process of its own and this returns at
/// once, whatever the person's settings say about waiting for it. Git's gc only prunes objects nothing reaches for
/// two weeks, and Kioku's records keep theirs reachable, see `environment::keep`.
fn pack_when_due(root: &Path) {
    let _ = run(
        root,
        &["-c", "gc.autoDetach=true", "gc", "--auto", "--quiet"],
    );
}

/// The executable files in `ls-files -s -z` output, whose records are `<mode> <id> <stage>\t<path>`
pub fn executables(out: &str) -> HashSet<String> {
    return out
        .split('\0')
        .filter_map(|record| record.split_once('\t'))
        .filter(|(meta, _)| meta.starts_with("100755 "))
        .map(|(_, path)| path.to_string())
        .collect();
}

/// A message as `git commit -m` keeps it: without trailing spaces, leading or trailing empty lines, and with runs
/// of empty lines as one
fn cleaned(message: &str) -> String {
    let mut lines: Vec<&str> = Vec::new();
    for line in message.lines().map(str::trim_end) {
        let follows_empty = lines.last().is_none_or(|last| last.is_empty());
        if line.is_empty() && follows_empty {
            continue;
        }
        lines.push(line);
    }
    while lines.last().is_some_and(|line| line.is_empty()) {
        lines.pop();
    }
    return lines.join("\n");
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
    /// The files it holds changes made outside Kioku in, by their paths in this version, from `Kioku-Outside:`
    /// trailers
    pub outside: Vec<String>,
    /// The files it changed, each by the path it had in this version. A list of versions holds the first
    /// `LISTED_FILES` of each; a version read on its own holds them all.
    pub files: Vec<VersionFile>,
    /// How many files it changed, also those left out of `files`
    pub file_count: usize,
    /// Of `file_count`, the pages and databases, the one unit History counts in: pages' `.md` files and databases'
    /// settings, without the images and other files beside them
    pub page_count: usize,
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

/// The name versions are saved under without a git `user.name`. Note: the app's name, `APP_NAME`
const GIT_NAME: &str = "Kioku";
/// Who versions are saved by where git has no `user.name`, as `GIT_NAME`, and the email where it has none
const GIT_NAME_ARG: &str = "user.name=Kioku";
const GIT_EMAIL_ARG: &str = "user.email=kioku@localhost";

// An import changes thousands of files in one version. A list of versions needs only the first ones; a version
// opened on its own reads the rest.
const LISTED_FILES: usize = 100;

// Each record starts with \x1e and ends its fields with \x1f, then lists its files, all ended by NULs
const LOG_FORMAT: &str =
    "--format=%x1e%H%x1f%an%x1f%at%x1f%s%x1f%(trailers:key=Kioku-Agent,valueonly,separator=%x1d)%x1f%(trailers:key=Kioku-Outside,valueonly,separator=%x1d)%x1f";

/// Options that name versions after the app, `GIT_NAME`, where git has no `user.name`, and give an email where it has
/// none, for git commands that make a commit
pub fn identity_args(root: &Path) -> Vec<&'static str> {
    let mut args = Vec::new();
    if configured_user(root).is_none() {
        args.extend(["-c", GIT_NAME_ARG]);
    }
    // A name set in Settings comes without an email, which git would otherwise guess or refuse
    if !configured(root, "user.email") {
        args.extend(["-c", GIT_EMAIL_ARG]);
    }
    return args;
}

/// The name versions are saved under: git's `user.name`, or the app's `GIT_NAME` when there is none
pub fn user_name(root: &Path) -> String {
    return configured_user(root).unwrap_or_else(|| GIT_NAME.to_string());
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
    if limit == 0 || !try_has_commits(root)? {
        return Ok(Vec::new());
    }
    // One file's history: the first page from the top, a later one from the whole history
    if let Some(rel) = rel {
        let versions = followed(root, rel, before.map_or(limit, |_| usize::MAX))?;
        let start = match before {
            Some(id) => match versions.iter().position(|v| v.id == id) {
                Some(at) => at + 1,
                None => return Ok(Vec::new()),
            },
            None => 0,
        };
        return Ok(versions
            .into_iter()
            .skip(start)
            .take(limit)
            .map(|mut version| {
                version.files.truncate(LISTED_FILES);
                return version;
            })
            .collect());
    }
    let paths = workspace_paths(root)?;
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

/// The version that last changed the file or folder at `rel`, `None` while it is in none. Only the newest version
/// of its history, so no rename before it is looked for.
pub fn last(root: &Path, rel: &str) -> Result<Option<Version>, String> {
    if !try_has_commits(root)? {
        return Ok(None);
    }
    let out = run_ok(
        root,
        &[
            "log",
            "-z",
            "--name-status",
            "--relative",
            LOG_FORMAT,
            "-n1",
            "--",
            rel,
        ],
    )?;
    return Ok(out
        .split('\x1e')
        .find_map(|record| parse_version(record, LISTED_FILES)));
}

/// The version that added the file at `rel`, followed back through its renames, `None` while it is in none. A file
/// deleted and added again counts from its first adding, and a copy, such as a page made from a template, from the
/// copy.
pub fn added(root: &Path, rel: &str) -> Result<Option<Version>, String> {
    if !try_has_commits(root)? {
        return Ok(None);
    }
    return Ok(followed(root, rel, usize::MAX)?
        .into_iter()
        .rfind(|version| version.files.iter().any(|f| f.state == "added")));
}

/// Up to `limit` versions of one file, newest first, each with only that file, followed back through its renames as
/// `git log --follow` follows them: the versions that changed it at its path, and where one added it, the path the
/// version renamed it from, whose versions before it come next. A rename is looked for only among the files that
/// version deleted. `--follow` compares the file with every file of the version, for copies too, reading each, which
/// in a big workspace takes as long as the rest of the history together; a copy, such as a page made from a
/// template, is a file of its own here, its history starting at the copy.
fn followed(root: &Path, rel: &str, limit: usize) -> Result<Vec<Version>, String> {
    let mut versions: Vec<Version> = Vec::new();
    let mut path = rel.to_string();
    let mut start: Option<String> = None;
    while versions.len() < limit {
        let left = format!("-n{}", limit - versions.len());
        let mut args = vec!["log", "-z", "--name-status", "--relative", LOG_FORMAT];
        if limit != usize::MAX {
            args.push(left.as_str());
        }
        if let Some(start) = &start {
            args.push(start.as_str());
        }
        args.extend(["--", path.as_str()]);
        let out = run_ok(root, &args)?;
        let mut renamed = None;
        for record in out.split('\x1e') {
            let Some(mut version) = parse_version(record, usize::MAX) else {
                continue;
            };
            let is_added = version
                .files
                .iter()
                .any(|f| f.path == path && f.state == "added");
            if is_added {
                if let Some(from) = renamed_from(root, &version.id, &path)? {
                    version = with_files(
                        version,
                        vec![VersionFile {
                            path: path.clone(),
                            state: "modified",
                            from: Some(from.clone()),
                        }],
                    );
                    renamed = Some((from, format!("{}^", version.id)));
                }
            }
            versions.push(version);
            if renamed.is_some() || versions.len() >= limit {
                break;
            }
        }
        let Some((from, parent)) = renamed else {
            break;
        };
        path = from;
        start = Some(parent);
    }
    return Ok(versions);
}

// The files a rename is looked for among in one call; a version deleting more is read in parts of this size
const RENAME_SOURCES: usize = 500;

/// The path the version `id` renamed the file at `rel` from, `None` when it added it otherwise: the file it deleted
/// that is most like it, at least half the same, as git's rename detection scores them
fn renamed_from(root: &Path, id: &str, rel: &str) -> Result<Option<String>, String> {
    let deleted = run_ok(
        root,
        &[
            "diff-tree",
            "-r",
            "-z",
            "--no-commit-id",
            "--name-only",
            "--relative",
            "--diff-filter=D",
            id,
        ],
    )?;
    let deleted: Vec<&str> = deleted.split('\0').filter(|p| !p.is_empty()).collect();
    let mut best: Option<(u32, String)> = None;
    for part in deleted.chunks(RENAME_SOURCES) {
        let mut args = vec![
            "diff-tree",
            "-r",
            "-z",
            "--no-commit-id",
            "--name-status",
            "--relative",
            "-M",
            id,
            "--",
            rel,
        ];
        args.extend(part.iter().copied());
        let out = run_ok(root, &args)?;
        let mut fields = out.split('\0').filter(|f| !f.is_empty());
        while let Some(status) = fields.next() {
            let Some(score) = status.strip_prefix('R') else {
                fields.next();
                continue;
            };
            let (Some(from), Some(to)) = (fields.next(), fields.next()) else {
                break;
            };
            let score = score.parse().unwrap_or(0);
            if to == rel && best.as_ref().is_none_or(|(b, _)| score > *b) {
                best = Some((score, from.to_string()));
            }
        }
    }
    return Ok(best.map(|(_, from)| from));
}

/// A log's pathspec for the whole workspace: only the versions that changed its folder when it is one inside a
/// checkout
fn workspace_paths(root: &Path) -> Result<Vec<&'static str>, String> {
    return Ok(if workspace::get(root).prefix()?.is_empty() {
        Vec::new()
    } else {
        vec!["--", "."]
    });
}

/// One version by its commit id, with all its files. With `rel`, it is the version as that file's history lists it,
/// holding only the file, by the path it had then.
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
    // The file's history, since its path at `id` may differ from `rel` after a rename
    return Ok(followed(root, rel, usize::MAX)?
        .into_iter()
        .find(|version| version.id == id));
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
    if !try_has_commits(root)? {
        return Ok(unsaved());
    }
    let range = format!("{from},{to}");
    let output = run_with_input(
        root,
        &[
            "blame",
            // The lines as written, never a conversion the repository's attributes name
            "--no-textconv",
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
    if fields.len() < 6 {
        return None;
    }
    let files = parse_name_status(files.trim_start_matches('\n'));
    let mut version = with_files(
        Version {
            id: fields[0].to_string(),
            author: fields[1].to_string(),
            time: fields[2].parse().unwrap_or(0),
            message: fields[3].to_string(),
            agents: unique_values(fields[4]),
            outside: unique_values(fields[5]),
            files: Vec::new(),
            file_count: 0,
            page_count: 0,
            added: 0,
            modified: 0,
            deleted: 0,
        },
        files,
    );
    version.files.truncate(max_files);
    return Some(version);
}

/// `version` holding only `files`, counted again
fn with_files(version: Version, files: Vec<VersionFile>) -> Version {
    let count = |state: &str| files.iter().filter(|f| f.state == state).count();
    let (added, deleted) = (count("added"), count("deleted"));
    return Version {
        file_count: files.len(),
        page_count: files.iter().filter(|f| counts_as_page(&f.path)).count(),
        added,
        modified: files.len() - added - deleted,
        deleted,
        files,
        ..version
    };
}

/// Whether a file of a version counts as a page in History: a page, or a database's settings
fn counts_as_page(path: &str) -> bool {
    return names::is_page(path) || names::is_database_file(path);
}

/// Values of one trailer, once each in order: agent names from `Kioku-Agent:`, which a version keeps once per session,
/// so the same agent often appears several times, or paths from `Kioku-Outside:`
fn unique_values(trailers: &str) -> Vec<String> {
    let mut values: Vec<String> = Vec::new();
    for value in trailers
        .split('\x1d')
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        if !values.iter().any(|known| known == value) {
            values.push(value.to_string());
        }
    }
    return values;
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

/// Whether the file at `path` is gone only because iCloud keeps it in the cloud, leaving `.<name>.icloud` in its place,
/// so saving it as deleted would delete it on every device
fn is_evicted(root: &Path, path: &str) -> bool {
    let full = root.join(path);
    if full.exists() {
        return false;
    }
    let Some(name) = full.file_name() else {
        return false;
    };
    let mut placeholder = std::ffi::OsString::from(".");
    placeholder.push(name);
    placeholder.push(".icloud");
    return full.with_file_name(placeholder).exists();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::environment::git::{init_if_needed, status};
    use std::fs;

    #[test]
    fn versions_without_a_git_name_are_saved_under_the_app_name() {
        assert_eq!(GIT_NAME, crate::environment::configs::app::APP_NAME);
        assert_eq!(GIT_NAME_ARG, format!("user.name={GIT_NAME}"));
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
    fn a_version_packs_the_loose_objects_once_there_are_many() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        // Git's threshold set low enough for a test: past it, a few loose objects in the one folder git counts
        run_ok(root, &["config", "gc.auto", "1"]).unwrap();
        let paths: Vec<String> = (0..1200).map(|n| format!("{n}.md")).collect();
        for (n, path) in paths.iter().enumerate() {
            fs::write(root.join(path), format!("{n}\n")).unwrap();
        }
        commit(root, &paths, "Many").unwrap();
        let loose = || -> usize {
            let counted = run_ok(root, &["count-objects"]).unwrap();
            return counted.split(' ').next().unwrap().parse().unwrap();
        };
        // Packed in a process of its own, so the version didn't wait for it
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(60);
        while loose() > 0 || root.join(".git/gc.pid").exists() {
            assert!(
                std::time::Instant::now() < deadline,
                "{} objects are still loose",
                loose()
            );
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert!(status(root).unwrap().is_empty());
    }

    #[test]
    fn a_version_of_given_blobs_keeps_an_executable_file_executable() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_if_needed(root).unwrap();
        fs::write(root.join("run.sh"), "echo one\n").unwrap();
        fs::set_permissions(root.join("run.sh"), fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(root.join("Note.md"), "a\n").unwrap();
        commit(root, &["run.sh".into(), "Note.md".into()], "Start").unwrap();

        let script = run_with_input(root, &["hash-object", "-w", "--stdin"], Some(b"echo two\n"))
            .unwrap()
            .stdout;
        let note = run_with_input(root, &["hash-object", "-w", "--stdin"], Some(b"b\n"))
            .unwrap()
            .stdout;
        let blobs = [
            ("run.sh".to_string(), Some(script.trim().to_string())),
            ("Note.md".to_string(), Some(note.trim().to_string())),
        ];
        commit_with(root, &[], &blobs, "Edit").unwrap();

        let tree = run_ok(root, &["ls-tree", "HEAD"]).unwrap();
        assert!(tree.contains("100755 blob"), "{tree}");
        assert!(
            tree.lines()
                .any(|l| l.starts_with("100644") && l.ends_with("Note.md")),
            "{tree}"
        );
    }

    #[test]
    fn agents_appear_once_per_version() {
        assert_eq!(
            unique_values("Claude Code\x1dClaude Code\x1d Codex \x1dClaude Code"),
            vec!["Claude Code".to_string(), "Codex".to_string()]
        );
        assert!(unique_values("").is_empty());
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
