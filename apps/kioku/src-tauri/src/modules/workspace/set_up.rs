//! Setting up a folder without versions as one version, under the workspace's lock, so `kioku mcp` never writes
//! between its steps. No file that is there is ever written over.
//!
//! - **An empty folder**, ignoring hidden files such as `.git`, gets the example workspace, `seed/`: a short tour,
//!   one page per part of Kioku under "Welcome to Kioku", a journal and weekly reviews made by their repeating
//!   templates, a reading list, and an `AGENTS.md` of its layout. Agents' tools and the file format are
//!   `kioku mcp`'s `get_guide`.
//! - **A folder with files**, such as an Obsidian vault or an unzipped export, keeps them as they are, and its visible
//!   files become the person's first version. A new `.gitignore` lists the hidden files found, such as `.obsidian/`
//!   or `.env`, so they stay out of versions. Hidden files a `.gitignore` already there doesn't ignore stay for the
//!   person to keep or leave.

use crate::common::KiokuError;
use crate::environment::git::{self, FileState};
use crate::environment::workspace;
use crate::modules::files::layout::DATABASE_FILE;
use crate::modules::files::{self, trust};
use crate::modules::history;
use std::collections::BTreeSet;
use std::path::Path;

/// The example workspace, by path. The guide's source isn't named `AGENTS.md`, which agents working on Kioku would
/// read as their own.
pub(super) const SEED: &[(&str, &str)] = &[
    ("AGENTS.md", include_str!("seed/agents-guide.md")),
    (".gitignore", ".DS_Store\n"),
    ("kioku.yaml", include_str!("seed/kioku.yaml")),
    (
        "Welcome to Kioku.md",
        include_str!("seed/Welcome to Kioku.md"),
    ),
    (
        "Welcome to Kioku/Pages and blocks.md",
        include_str!("seed/Welcome to Kioku/Pages and blocks.md"),
    ),
    (
        "Welcome to Kioku/Databases and views.md",
        include_str!("seed/Welcome to Kioku/Databases and views.md"),
    ),
    (
        "Welcome to Kioku/Links and search.md",
        include_str!("seed/Welcome to Kioku/Links and search.md"),
    ),
    (
        "Welcome to Kioku/Images and files.md",
        include_str!("seed/Welcome to Kioku/Images and files.md"),
    ),
    (
        "Welcome to Kioku/Versions and history.md",
        include_str!("seed/Welcome to Kioku/Versions and history.md"),
    ),
    (
        "Welcome to Kioku/Agents.md",
        include_str!("seed/Welcome to Kioku/Agents.md"),
    ),
    (
        "Welcome to Kioku/Backup.md",
        include_str!("seed/Welcome to Kioku/Backup.md"),
    ),
    (
        "Journal/database.yaml",
        include_str!("seed/Journal/database.yaml"),
    ),
    (
        "Reviews/database.yaml",
        include_str!("seed/Reviews/database.yaml"),
    ),
    (
        "Templates/Journal/Daily.md",
        include_str!("seed/Templates/Journal/Daily.md"),
    ),
    (
        "Templates/Reviews/Weekly review.md",
        include_str!("seed/Templates/Reviews/Weekly review.md"),
    ),
    (
        "Reading list/database.yaml",
        include_str!("seed/Reading list/database.yaml"),
    ),
    (
        "Reading list/The Dispossessed.md",
        include_str!("seed/Reading list/The Dispossessed.md"),
    ),
    (
        "Reading list/Piranesi.md",
        include_str!("seed/Reading list/Piranesi.md"),
    ),
    (
        "Reading list/Four Thousand Weeks.md",
        include_str!("seed/Reading list/Four Thousand Weeks.md"),
    ),
];

/// The example workspace's files that aren't text: the tour's PDF, recording and file, and the image and icon its
/// bookmark and the poster its embed keep beside the page, so the tour shows them offline
pub(super) const SEED_FILES: &[(&str, &[u8])] = &[
    (
        "Welcome to Kioku/Images and files/Lake at dawn.svg",
        include_bytes!("seed/Welcome to Kioku/Images and files/Lake at dawn.svg"),
    ),
    (
        "Welcome to Kioku/Images and files/Packing list.pdf",
        include_bytes!("seed/Welcome to Kioku/Images and files/Packing list.pdf"),
    ),
    (
        "Welcome to Kioku/Images and files/Morning chime.m4a",
        include_bytes!("seed/Welcome to Kioku/Images and files/Morning chime.m4a"),
    ),
    (
        "Welcome to Kioku/Images and files/Trip budget.csv",
        include_bytes!("seed/Welcome to Kioku/Images and files/Trip budget.csv"),
    ),
    (
        "Welcome to Kioku/Images and files/en.wikipedia.org The_Great_Wave_off_Kanagawa.jpg",
        include_bytes!("seed/Welcome to Kioku/Images and files/en.wikipedia.org The_Great_Wave_off_Kanagawa.jpg"),
    ),
    (
        "Welcome to Kioku/Images and files/en.wikipedia.org.ico",
        include_bytes!("seed/Welcome to Kioku/Images and files/en.wikipedia.org.ico"),
    ),
    (
        "Welcome to Kioku/Images and files/youtube.com aqz-KE-bpKQ.jpg",
        include_bytes!("seed/Welcome to Kioku/Images and files/youtube.com aqz-KE-bpKQ.jpg"),
    ),
];

/// Sets up the folder at `root` as its first version, unless it has one by now
pub fn set_up(root: &Path) -> Result<(), KiokuError> {
    return workspace::locked(root, || {
        // Opened by another process meanwhile
        if git::try_has_commits(root).map_err(KiokuError::git)? {
            return Ok(());
        }
        let (paths, message) = if files::list(root)?.is_empty() {
            (seed(root)?, "Create workspace")
        } else {
            (existing(root)?, "Start versions")
        };
        if !paths.is_empty() {
            history::git::commit(root, &paths, message).map_err(KiokuError::git)?;
        }
        trust::prune_clean_locked(root)?;
        return Ok(());
    });
}

/// How many pages the workspace has of its own, not counting the example's as set up: the tour's pages as they were
/// written, and the journal and reviews of the example's databases while those are as they were. Notion's import asks
/// before adding its pages beside any others.
pub fn own_pages(root: &Path) -> Result<usize, KiokuError> {
    let unchanged = |path: &str| {
        let seed = SEED.iter().find(|(seed, _)| *seed == path);
        return seed
            .is_some_and(|(_, text)| files::read(root, path).ok().as_deref() == Some(*text));
    };
    let example_folders: Vec<&str> = SEED
        .iter()
        .filter_map(|(path, _)| path.strip_suffix(&format!("/{DATABASE_FILE}")))
        .filter(|folder| unchanged(&format!("{folder}/{DATABASE_FILE}")))
        .collect();
    let count = files::list(root)?
        .into_iter()
        .filter(|entry| !entry.is_dir && entry.path.ends_with(".md") && entry.path != "AGENTS.md")
        .filter(|entry| !unchanged(&entry.path))
        .filter(|entry| {
            let folder = files::names::parent(&entry.path);
            return !example_folders.contains(&folder);
        })
        .count();
    return Ok(count);
}

/// Writes the example workspace's files that aren't there, and answers their paths
fn seed(root: &Path) -> Result<Vec<String>, String> {
    let mut written = Vec::new();
    for (path, text) in SEED {
        if !is_there(root, path) {
            files::write(root, path, text)?;
            written.push(path.to_string());
        }
    }
    for (path, bytes) in SEED_FILES {
        if !is_there(root, path) {
            files::write_bytes(root, path, bytes)?;
            written.push(path.to_string());
        }
    }
    return Ok(written);
}

/// Writes a `.gitignore` of the hidden files if there is none, and answers the paths a first version holds
fn existing(root: &Path) -> Result<Vec<String>, String> {
    if !is_there(root, ".gitignore") {
        let hidden: BTreeSet<String> = git::status(root)?
            .iter()
            .filter_map(|entry| hidden_entry(&entry.path))
            .filter(|entry| entry != ".DS_Store")
            .collect();
        let lines: Vec<&str> = std::iter::once(".DS_Store")
            .chain(hidden.iter().map(String::as_str))
            .collect();
        files::write(root, ".gitignore", &format!("{}\n", lines.join("\n")))?;
    }
    let paths = git::status(root)?
        .into_iter()
        .filter(|entry| entry.state != FileState::Deleted)
        .map(|entry| entry.path)
        .filter(|path| path == ".gitignore" || hidden_entry(path).is_none())
        .collect();
    return Ok(paths);
}

/// The `.gitignore` line for a path with a hidden part: a hidden folder as `name/`, a hidden file by its path
fn hidden_entry(path: &str) -> Option<String> {
    let parts: Vec<&str> = path.split('/').collect();
    let index = parts.iter().position(|part| part.starts_with('.'))?;
    let is_folder = index < parts.len() - 1;
    let entry = parts[..=index].join("/");
    return Some(if is_folder {
        format!("{entry}/")
    } else {
        entry
    });
}

/// Whether anything is at `path`, a file that isn't text or a link too
fn is_there(root: &Path, path: &str) -> bool {
    return root.join(path).symlink_metadata().is_ok();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::changes::commands::changes;
    use crate::modules::history::agent_edits;
    use crate::modules::testing::{agent, agent_write, Edit};
    use crate::modules::workspace::open;
    use std::fs;
    use std::fs::TryLockError;
    use std::time::{Duration, Instant};

    fn text(root: &Path) -> String {
        return root.to_string_lossy().to_string();
    }

    fn tracked(root: &Path) -> Vec<String> {
        let out = git::run_ok(root, &["ls-tree", "-r", "--name-only", "HEAD"]).unwrap();
        return out.lines().map(String::from).collect();
    }

    fn versions(root: &Path) -> Vec<String> {
        let out = git::run_ok(root, &["log", "--format=%s"]).unwrap();
        return out.lines().map(String::from).collect();
    }

    #[test]
    fn counts_only_pages_beyond_the_example_as_the_workspaces_own() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        open(text(root)).unwrap();
        assert_eq!(own_pages(root).unwrap(), 0);
        // A day of the example's journal is the example's too
        files::write(root, "Journal/2026-12-01.md", "Slept well\n").unwrap();
        assert_eq!(own_pages(root).unwrap(), 0);
        files::write(root, "Plans.md", "Next year\n").unwrap();
        files::write(root, "Welcome to Kioku.md", "Edited\n").unwrap();
        assert_eq!(own_pages(root).unwrap(), 2);

        let other = tempfile::tempdir().unwrap();
        fs::write(other.path().join("Notes.md"), "Mine\n").unwrap();
        open(text(other.path())).unwrap();
        assert_eq!(own_pages(other.path()).unwrap(), 1);
    }

    #[test]
    fn an_empty_folder_gets_the_example_workspace_as_one_version() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join(".DS_Store"), "").unwrap();
        assert!(open(text(root)).unwrap().is_new);

        let mut seeded: Vec<String> = SEED
            .iter()
            .map(|(path, _)| path.to_string())
            .chain(SEED_FILES.iter().map(|(path, _)| path.to_string()))
            .collect();
        seeded.sort();
        assert_eq!(tracked(root), seeded);
        assert_eq!(versions(root), ["Create workspace"]);
        assert!(changes(text(root)).unwrap().is_empty());

        // Opened again, it is the person's workspace as it is
        assert!(!open(text(root)).unwrap().is_new);
        assert_eq!(versions(root), ["Create workspace"]);
    }

    #[test]
    fn a_folder_with_files_keeps_them_as_the_persons_first_version() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for (path, text) in [
            ("Notes.md", "My notes\n"),
            ("Projects/Plan.md", "Plan\n"),
            (".obsidian/app.json", "{}\n"),
            ("Projects/.env", "KEY=1\n"),
        ] {
            files::write(root, path, text).unwrap();
        }
        open(text(root)).unwrap();

        assert_eq!(
            tracked(root),
            [".gitignore", "Notes.md", "Projects/Plan.md"]
        );
        assert_eq!(versions(root), ["Start versions"]);
        assert_eq!(
            fs::read_to_string(root.join(".gitignore")).unwrap(),
            ".DS_Store\n.obsidian/\nProjects/.env\n"
        );
        assert_eq!(
            fs::read_to_string(root.join("Notes.md")).unwrap(),
            "My notes\n"
        );
        assert!(!root.join("AGENTS.md").exists());
        assert!(changes(text(root)).unwrap().is_empty());
    }

    #[test]
    fn an_agents_write_during_set_up_waits_for_it() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        // Names as long as a Notion export's, together far over the argument length limit, so the first version
        // also shows that `status` and `add` take any number of paths
        let folder = "Projects 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d/Meeting notes 9f8e7d6c5b4a39281706f5e4d3c2b1a0";
        fs::create_dir_all(root.join(folder)).unwrap();
        for i in 0..20_000 {
            let name =
                format!("Weekly sync on the garden and the budget {i:05} 0123456789abcdef.md");
            fs::write(root.join(folder).join(name), "Notes\n").unwrap();
        }

        let opening = {
            let path = text(&root);
            std::thread::spawn(move || open(path))
        };
        // Once set-up holds the lock, as `kioku mcp` would find it
        let lock = workspace::local_dir(&root).unwrap().join("records.lock");
        let started = Instant::now();
        loop {
            let held = fs::File::open(&lock)
                .is_ok_and(|file| matches!(file.try_lock(), Err(TryLockError::WouldBlock)));
            if held {
                break;
            }
            assert!(!opening.is_finished(), "Set-up ended before the write");
            assert!(started.elapsed() < Duration::from_secs(60));
            std::thread::sleep(Duration::from_millis(1));
        }
        let edit = Edit::Text {
            base: None,
            text: "Packing\n".to_string(),
        };
        agent_write(&root, &agent("s1"), "Trip.md", edit, "Why", None).unwrap();
        assert!(git::has_commits(&root));
        opening.join().unwrap().unwrap();

        let saved = tracked(&root);
        assert_eq!(saved.len(), 20_001);
        assert!(!saved.contains(&"Trip.md".to_string()));
        assert_eq!(versions(&root), ["Start versions"]);
        let paths: Vec<String> = changes(text(&root))
            .unwrap()
            .into_iter()
            .map(|c| c.change.path)
            .collect();
        assert_eq!(paths, ["Trip.md"]);
        assert!(agent_edits::attribution(&root)
            .unwrap()
            .contains_key("Trip.md"));
    }
}
