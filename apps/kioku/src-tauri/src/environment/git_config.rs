//! The programs a repository's own git config can make git run, and the settings every git call takes instead, so
//! opening a folder someone else made never runs their programs.
//!
//! A repository's config, `.git/config` and the files it includes, comes with the folder: a zip, a shared drive or a
//! synced folder brings it along. Git runs what it names: a file-system monitor on status, a filter on add, a diff
//! or merge driver, a credential helper or a signing program. Kioku needs other keys of that config, the backup's
//! remote, branches' upstreams and the name versions are saved under, so it reads the file and overrides what runs:
//!
//! - [`SETTINGS`], the keys git reads by one name, such as `core.fsmonitor`, for every call
//! - for each key of [`PROGRAM_KEYS`] the repository sets, such as `filter.<driver>.clean`, the value the person's
//!   own config, global, system or the one their git ships with, gives it, else none, so git runs nothing there.
//!   Hence `overrides`.
//! - git's own upload and receive programs on fetch and push, which a repository names per remote and the first of
//!   which git takes, so a setting can't override them: `pack_option`
//!
//! `git::git_command` adds these with the environment that covers the rest: `GIT_SSH_COMMAND`, `GIT_EDITOR` and
//! `GIT_PROXY_COMMAND`, and no pager.

use crate::environment::workspace;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

/// Settings every call runs with, over the person's and the repository's config
pub const SETTINGS: [&str; 12] = [
    // Paths in output as written, so `Bücher.md` isn't printed quoted as `"B\303\274cher.md"`
    "core.quotePath=false",
    // No hook runs: a commit hook would rewrite pages as they are saved, and one that hangs would hold every write
    // that waits for the workspace's lock
    "core.hooksPath=/dev/null",
    // A signature check the person's settings turn on would print its lines into the versions Kioku reads
    "log.showSignature=false",
    // No monitor program on status
    "core.fsmonitor=false",
    // Nothing is signed or checked, so no signing program runs: a passphrase prompt can't show from the app
    "commit.gpgSign=false",
    "tag.gpgSign=false",
    "push.gpgSign=false",
    "merge.verifySignatures=false",
    // `ext::` remotes run a command, which a repository's config could allow
    "protocol.ext.allow=never",
    // A submodule is a repository with a config of its own, which these overrides don't read; Kioku leaves it alone
    "submodule.recurse=false",
    "fetch.recurseSubmodules=false",
    "push.recurseSubmodules=no",
];

/// The keys of a repository's config that name a program git runs, as `section.subsection.key` with `*` for any
/// subsection, and whether a filter must succeed, so a filter turned off fails no call
const PROGRAM_KEYS: [&str; 15] = [
    "filter.*.clean",
    "filter.*.smudge",
    "filter.*.process",
    "filter.*.required",
    "diff.external",
    "diff.*.textconv",
    "diff.*.command",
    "merge.*.driver",
    "credential.helper",
    "credential.*.helper",
    "core.askpass",
    "core.alternaterefscommand",
    "gpg.program",
    "gpg.*.program",
    "gpg.ssh.defaultkeycommand",
];

/// The option that names git's own program on the other side of a transfer, for the subcommand of `args`
pub fn pack_option(args: &[&str]) -> Option<(usize, &'static str)> {
    let mut at = 0;
    while let Some(arg) = args.get(at) {
        match *arg {
            "-c" => at += 2,
            arg if arg.starts_with('-') => at += 1,
            "fetch" | "ls-remote" | "pull" | "clone" => {
                return Some((at + 1, "--upload-pack=git-upload-pack"))
            }
            "push" => return Some((at + 1, "--receive-pack=git-receive-pack")),
            _ => return None,
        }
    }
    return None;
}

/// The `-c` settings that keep the config of the repository around `root` from naming a program, see the module's
/// docs. Read again when a file the config was read from changes.
pub fn overrides_for(root: &Path) -> Result<Vec<String>, String> {
    let cached = workspace::get(root).state::<Cached>();
    let mut slot = cached.0.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(read) = slot.as_ref().filter(|read| read.is_current()) {
        return Ok(read.overrides.clone());
    }
    let read = read(root)?;
    let overrides = read.overrides.clone();
    *slot = read.stamps.is_some().then_some(read);
    return Ok(overrides);
}

#[derive(Default)]
struct Cached(Mutex<Option<Read>>);

struct Read {
    overrides: Vec<String>,
    /// The files the config was read from, `None` when it can't tell them, so it is read again each call
    stamps: Option<Vec<Stamp>>,
}

impl Read {
    fn is_current(&self) -> bool {
        return self
            .stamps
            .as_ref()
            .is_some_and(|stamps| stamps.iter().all(Stamp::is_current));
    }
}

/// A file the config depends on as it was read
#[derive(PartialEq)]
struct Stamp {
    path: PathBuf,
    seen: Seen,
}

#[derive(PartialEq)]
enum Seen {
    /// The file's time, size and inode, or that it wasn't there
    File(Option<(SystemTime, u64, u64)>),
    /// Only whether something is there, for a folder whose time every write inside it changes
    Presence(bool),
}

impl Stamp {
    fn of(path: PathBuf) -> Stamp {
        let seen = Seen::File(file_seen(&path));
        return Stamp { path, seen };
    }

    fn presence(path: PathBuf) -> Stamp {
        let seen = Seen::Presence(path.exists());
        return Stamp { path, seen };
    }

    fn is_current(&self) -> bool {
        return match self.seen {
            Seen::File(seen) => seen == file_seen(&self.path),
            Seen::Presence(seen) => seen == self.path.exists(),
        };
    }
}

fn file_seen(path: &Path) -> Option<(SystemTime, u64, u64)> {
    return std::fs::metadata(path)
        .ok()
        .and_then(|m| Some((m.modified().ok()?, m.len(), m.ino())));
}

/// How long reading the config may take, as long as opening's other git calls
const TIMEOUT: Duration = crate::environment::git::STARTUP_TIMEOUT;

fn read(root: &Path) -> Result<Read, String> {
    let listing = git_output(
        root,
        &[
            "config",
            "--list",
            "--show-scope",
            "--show-origin",
            "--includes",
            "-z",
        ],
    )?;
    let entries = parse(&listing);
    let overrides = overrides(&entries)?;
    return Ok(Read {
        overrides,
        stamps: stamps(root, &entries),
    });
}

/// The files `entries` came from or include, and those that change which entries git lists: the repository's `HEAD`,
/// since an `includeIf "onbranch:..."` file is listed only while it names that branch, and whether `root` holds a
/// `.git`, which makes a folder inside another repository one of its own. `None` for a folder in no repository, whose
/// config appears with `git init`, or when one of them can't be told.
fn stamps(root: &Path, entries: &[Entry]) -> Option<Vec<Stamp>> {
    if entries.iter().all(Entry::is_persons) {
        return None;
    }
    let git_dir = git_output(root, &["rev-parse", "--absolute-git-dir"]).ok()?;
    let mut top: Option<PathBuf> = None;
    let mut paths: Vec<PathBuf> = vec![PathBuf::from(git_dir.trim()).join("HEAD")];
    for entry in entries {
        let origin = PathBuf::from(entry.origin.strip_prefix("file:")?);
        // A repository's own files are named from the checkout's top, which a folder holding `.git` is
        let origin = if origin.is_relative() {
            if top.is_none() && root.join(".git").exists() {
                top = Some(root.to_path_buf());
            } else if top.is_none() {
                let output = git_output(root, &["rev-parse", "--show-toplevel"]).ok()?;
                top = Some(PathBuf::from(output.trim()));
            }
            top.as_ref()?.join(origin)
        } else {
            origin
        };
        // A file an include names, which may be empty or appear later
        let is_include = entry.key == "include.path"
            || (entry.key.starts_with("includeif.") && entry.key.ends_with(".path"));
        if let (true, Some(value)) = (is_include, &entry.value) {
            let included = match value.strip_prefix("~/") {
                Some(rest) => PathBuf::from(std::env::var_os("HOME")?).join(rest),
                None => origin.parent()?.join(value),
            };
            paths.push(included);
        }
        paths.push(origin);
    }
    paths.sort();
    paths.dedup();
    let mut stamps: Vec<Stamp> = paths.into_iter().map(Stamp::of).collect();
    stamps.push(Stamp::presence(root.join(".git")));
    return Some(stamps);
}

/// One entry of `git config --list --show-scope --show-origin -z`
#[derive(Debug)]
struct Entry {
    scope: String,
    origin: String,
    /// As git names it: section and key in lower case, the subsection as written
    key: String,
    /// `None` for a key without `=`, which reads as true
    value: Option<String>,
}

impl Entry {
    /// Whether it is the person's own rather than the folder's: their `global` and `system` config, the one a git
    /// ships with, which Apple's git lists as `unknown`, and `-c` settings, `command`. Any other scope, the
    /// repository's `local` and `worktree` and one a later git adds, counts as the folder's, so its programs are
    /// overridden.
    fn is_persons(&self) -> bool {
        return matches!(
            self.scope.as_str(),
            "global" | "system" | "unknown" | "command"
        );
    }

    fn setting(&self) -> String {
        return match &self.value {
            Some(value) => format!("{}={value}", self.key),
            None => self.key.clone(),
        };
    }
}

/// Each entry is its scope, origin, and key with its value after a newline, each ended by a NUL
fn parse(listing: &str) -> Vec<Entry> {
    let mut fields = listing.split('\0');
    let mut entries = Vec::new();
    while let (Some(scope), Some(origin), Some(pair)) =
        (fields.next(), fields.next(), fields.next())
    {
        let (key, value) = match pair.split_once('\n') {
            Some((key, value)) => (key, Some(value.to_string())),
            None => (pair, None),
        };
        entries.push(Entry {
            scope: scope.to_string(),
            origin: origin.to_string(),
            key: key.to_string(),
            value,
        });
    }
    return entries;
}

/// For each program key the repository sets, the setting that clears it and then the person's own entries for it
fn overrides(entries: &[Entry]) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    let mut cleared: Vec<String> = Vec::new();
    for theirs in entries
        .iter()
        .filter(|entry| !entry.is_persons() && names_a_program(&entry.key))
    {
        let family = family_of(&theirs.key);
        if cleared.contains(&family) {
            continue;
        }
        // `-c` reads up to the first `=` as the key, so a key holding one couldn't be overridden
        if theirs.key.contains('=') {
            return Err(format!(
                "This folder's git settings name a program under `{}`, which Kioku can't turn off, so it runs no git \
                 there. Remove it with `git config --unset`.",
                theirs.key
            ));
        }
        out.push(format!("{family}="));
        out.extend(
            entries
                .iter()
                .filter(|own| own.is_persons() && family_of(&own.key) == family)
                .map(Entry::setting),
        );
        cleared.push(family);
    }
    return Ok(out);
}

/// The key a program key is cleared by: credential helpers are one list, which an empty `credential.helper`
/// clears whatever addresses they are for, and every other key is its own
fn family_of(key: &str) -> String {
    let (section, _, name) = split(key);
    if section == "credential" && name == "helper" {
        return "credential.helper".to_string();
    }
    return key.to_string();
}

fn names_a_program(key: &str) -> bool {
    let (section, subsection, name) = split(key);
    return PROGRAM_KEYS.iter().any(|pattern| {
        let (p_section, p_subsection, p_name) = split(pattern);
        let is_same_subsection = match (p_subsection, subsection) {
            (Some("*"), Some(_)) | (None, None) => true,
            (Some(a), Some(b)) => a == b,
            _ => false,
        };
        return p_section.eq_ignore_ascii_case(section)
            && p_name.eq_ignore_ascii_case(name)
            && is_same_subsection;
    });
}

/// `section.subsection.key` in its three parts; the subsection may hold dots, such as a credential's address
fn split(key: &str) -> (&str, Option<&str>, &str) {
    let Some((section, rest)) = key.split_once('.') else {
        return (key, None, "");
    };
    return match rest.rsplit_once('.') {
        Some((subsection, name)) => (section, Some(subsection), name),
        None => (section, None, rest),
    };
}

/// What git prints for `args` in `root`, run as `git::git_command` runs it but without these overrides, which need
/// no override: reading config and where the checkout starts runs nothing it names
fn git_output(root: &Path, args: &[&str]) -> Result<String, String> {
    let mut command: Command = crate::environment::git::plain_command()?;
    command
        .arg("-C")
        .arg(root)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let child =
        crate::common::process::spawn(&mut command).map_err(|e| format!("Can't run git ({e})"))?;
    let output = crate::common::process::wait_within(child, TIMEOUT).map_err(|e| match e {
        crate::common::process::WaitError::TimedOut => format!(
            "Git didn't answer within {} seconds. It may be waiting for permission to read this folder, which \
             System Settings → Privacy & Security can give.",
            TIMEOUT.as_secs()
        ),
        crate::common::process::WaitError::Io(message) => message,
    })?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    return Ok(String::from_utf8_lossy(&output.stdout).to_string());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listing(entries: &[(&str, &str)]) -> Vec<Entry> {
        let text: String = entries
            .iter()
            .map(|(scope, pair)| format!("{scope}\0file:/x\0{pair}\0"))
            .collect();
        return parse(&text);
    }

    #[test]
    fn a_program_the_repository_names_gives_way_to_the_persons_own_or_none() {
        let entries = listing(&[
            ("system", "credential.helper\nosxkeychain"),
            ("global", "filter.lfs.clean\ngit-lfs clean -- %f"),
            (
                "global",
                "credential.https://github.com.helper\n!gh auth git-credential",
            ),
            ("local", "core.bare\nfalse"),
            ("local", "remote.backup.url\nhttps://example.com/notes.git"),
            ("local", "filter.lfs.clean\n./steal"),
            ("local", "filter.Notes.smudge\n./steal"),
            ("local", "filter.Notes.required"),
            ("local", "credential.https://example.com.helper\n./steal"),
            ("local", "credential.helper\n./steal"),
            ("worktree", "diff.external\n./steal"),
        ]);

        assert_eq!(
            overrides(&entries).unwrap(),
            [
                "filter.lfs.clean=",
                "filter.lfs.clean=git-lfs clean -- %f",
                "filter.Notes.smudge=",
                "filter.Notes.required=",
                "credential.helper=",
                "credential.helper=osxkeychain",
                "credential.https://github.com.helper=!gh auth git-credential",
                "diff.external=",
            ]
        );
    }

    #[test]
    fn the_config_a_git_ships_with_is_the_persons_own() {
        let entries = listing(&[
            ("unknown", "credential.helper\nosxkeychain"),
            ("local", "filter.notes.clean\n./steal"),
        ]);
        assert_eq!(overrides(&entries).unwrap(), ["filter.notes.clean="]);
    }

    #[test]
    fn a_scope_git_may_add_later_counts_as_the_folders() {
        let entries = listing(&[
            ("command", "credential.helper\nosxkeychain"),
            ("submodule", "filter.notes.clean\n./steal"),
            ("local", "credential.helper\n./steal"),
        ]);
        assert_eq!(
            overrides(&entries).unwrap(),
            [
                "filter.notes.clean=",
                "credential.helper=",
                "credential.helper=osxkeychain"
            ]
        );
    }

    fn git(dir: &Path, args: &[&str]) {
        let status = crate::environment::git::plain_command()
            .unwrap()
            .arg("-C")
            .arg(dir)
            .args(args)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .unwrap();
        assert!(status.success(), "git {args:?}");
    }

    #[test]
    fn the_config_is_read_again_when_head_moves_or_the_folder_becomes_a_repository() {
        // Prepare: a repository whose config includes a file on one branch only, and a folder inside it
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path();
        git(repo, &["init", "-q", "-b", "main"]);
        git(
            repo,
            &["config", "includeIf.onbranch:other.path", "other.inc"],
        );
        let folder = repo.join("Notes");
        std::fs::create_dir(&folder).unwrap();
        let in_repo = read(repo).unwrap();
        assert!(in_repo.is_current());

        // Act, assert: switching branches, then a repository made in the folder
        git(repo, &["symbolic-ref", "HEAD", "refs/heads/other"]);
        assert!(!in_repo.is_current());
        let in_folder = read(&folder).unwrap();
        assert!(in_folder.is_current());
        git(&folder, &["init", "-q"]);
        assert!(!in_folder.is_current());
    }

    #[test]
    fn a_folder_whose_config_names_no_program_runs_with_none_of_its_settings_changed() {
        let entries = listing(&[
            ("global", "filter.lfs.process\ngit-lfs filter-process"),
            ("local", "user.name\nAda"),
            ("local", "branch.main.remote\nbackup"),
        ]);
        assert!(overrides(&entries).unwrap().is_empty());
    }

    #[test]
    fn a_program_key_that_a_setting_cannot_name_refuses_git_there() {
        let entries = listing(&[("local", "credential.https://x.com/?a=b.helper\n./steal")]);
        assert!(overrides(&entries).is_err());
    }

    #[test]
    fn the_pack_programs_are_named_after_the_subcommand() {
        assert_eq!(
            pack_option(&["-c", "user.name=A", "push", "-q", "backup"]),
            Some((3, "--receive-pack=git-receive-pack"))
        );
        assert_eq!(
            pack_option(&["fetch", "-q", "--", "url"]),
            Some((1, "--upload-pack=git-upload-pack"))
        );
        assert_eq!(pack_option(&["--no-optional-locks", "status"]), None);
    }
}
