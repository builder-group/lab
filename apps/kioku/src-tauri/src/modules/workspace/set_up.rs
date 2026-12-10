//! Setting up a folder without versions as one version, under the workspace's lock, so `kioku mcp` never writes
//! between its steps. No file that is there is ever written over.
//!
//! - **An empty folder**, ignoring hidden files such as `.git`, starts as `WorkspaceStart` says. `WorkspaceStart::Sample` is the example
//!   workspace, `seed/`: a short tour, one page per part of Kioku under "Welcome to Kioku", a reading list, and an
//!   `AGENTS.md` of its layout. `WorkspaceStart::Bare`, for
//!   an import, is a `kioku.yaml` and an `AGENTS.md` alone. Agents' tools and the file format are `kioku mcp`'s
//!   `get_guide`.
//! - **A folder with files**, such as an Obsidian vault or an unzipped export, keeps them as they are, and its visible
//!   files become the person's first version. A new `.gitignore` lists the hidden files found, such as `.obsidian/`
//!   or `.env`, so they stay out of versions. Hidden files a `.gitignore` already there doesn't ignore stay for the
//!   person to keep or leave.

use crate::common::KiokuError;
use crate::environment::git::{self, FileState};
use crate::environment::workspace;
use crate::modules::files::{self, trust};
use crate::modules::history;
use kioku_format::names::{database_file, database_of};
use kioku_format::versions::Family;
use serde::Deserialize;
use std::collections::BTreeSet;
use std::path::Path;

/// What an empty folder starts with when it is opened as a workspace
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum WorkspaceStart {
    /// The example workspace: the tour of Kioku and a reading list
    #[default]
    Sample,
    /// `kioku.yaml` and `AGENTS.md` alone, for a workspace an import fills
    Bare,
}

/// A bare workspace's guide for agents, which the person fills in as the workspace grows
const BARE_GUIDE: &str = "# Workspace guide for agents

How this workspace is laid out, the person's to change as it grows. Its pages are Markdown with a few additions of Kioku's: `:::toggle` holds blocks, `{color=red}` says how something looks, and ` ```kioku.view ` shows a database. Kioku's `get_guide` and [the format](https://github.com/builder-group/lab/tree/develop/apps/kioku/crates/kioku-markdown) say the rest.

Every page's title is `title:` in its frontmatter, and its file name a slug of the title.
";

/// What a new `kioku.yaml` says of the workspace's pages, to whoever opens the folder without Kioku
const PAGES_NOTE: &str = "\
# The pages here are Markdown with a few additions of Kioku's, such as :::toggle, {color=red} and ```kioku.view:
# https://github.com/builder-group/lab/tree/develop/apps/kioku/crates/kioku-markdown
";

/// The example workspace, by path. The guide's source isn't named `AGENTS.md`, which agents working on Kioku would
/// read as their own.
pub(super) const SEED: &[(&str, &str)] = &[
    ("AGENTS.md", include_str!("seed/agents-guide.md")),
    (".gitignore", ".DS_Store\n"),
    ("kioku.yaml", include_str!("seed/kioku.yaml")),
    (
        "welcome-to-kioku.md",
        include_str!("seed/welcome-to-kioku.md"),
    ),
    (
        "reading-list/database.yaml",
        include_str!("seed/reading-list/database.yaml"),
    ),
    (
        "reading-list/four-thousand-weeks.md",
        include_str!("seed/reading-list/four-thousand-weeks.md"),
    ),
    (
        "reading-list/piranesi.md",
        include_str!("seed/reading-list/piranesi.md"),
    ),
    (
        "reading-list/the-dispossessed.md",
        include_str!("seed/reading-list/the-dispossessed.md"),
    ),
    (
        "welcome-to-kioku/agents.md",
        include_str!("seed/welcome-to-kioku/agents.md"),
    ),
    (
        "welcome-to-kioku/backup.md",
        include_str!("seed/welcome-to-kioku/backup.md"),
    ),
    (
        "welcome-to-kioku/databases-and-views.md",
        include_str!("seed/welcome-to-kioku/databases-and-views.md"),
    ),
    (
        "welcome-to-kioku/images-and-files.md",
        include_str!("seed/welcome-to-kioku/images-and-files.md"),
    ),
    (
        "welcome-to-kioku/links-and-search.md",
        include_str!("seed/welcome-to-kioku/links-and-search.md"),
    ),
    (
        "welcome-to-kioku/pages-and-blocks.md",
        include_str!("seed/welcome-to-kioku/pages-and-blocks.md"),
    ),
    (
        "welcome-to-kioku/versions-and-history.md",
        include_str!("seed/welcome-to-kioku/versions-and-history.md"),
    ),
];

/// A file that isn't text by its path, as a start writes it
type SeedFile = (&'static str, &'static [u8]);

/// The example workspace's files that aren't text: the tour's PDF, recording and file, and the image and icon its
/// bookmark and the poster its embed keep beside the page, so the tour shows them offline
pub(super) const SEED_FILES: &[SeedFile] = &[
    (
        "welcome-to-kioku/images-and-files/lake-at-dawn.svg",
        include_bytes!("seed/welcome-to-kioku/images-and-files/lake-at-dawn.svg"),
    ),
    (
        "welcome-to-kioku/images-and-files/morning-chime.m4a",
        include_bytes!("seed/welcome-to-kioku/images-and-files/morning-chime.m4a"),
    ),
    (
        "welcome-to-kioku/images-and-files/packing-list.pdf",
        include_bytes!("seed/welcome-to-kioku/images-and-files/packing-list.pdf"),
    ),
    (
        "welcome-to-kioku/images-and-files/trip-budget.csv",
        include_bytes!("seed/welcome-to-kioku/images-and-files/trip-budget.csv"),
    ),
    // The bookmark's and the embed's previews, which `scripts/tour-media.ts` draws
    (
        "welcome-to-kioku/images-and-files/great-wave.png",
        include_bytes!("seed/welcome-to-kioku/images-and-files/great-wave.png"),
    ),
    (
        "welcome-to-kioku/images-and-files/globe.png",
        include_bytes!("seed/welcome-to-kioku/images-and-files/globe.png"),
    ),
    (
        "welcome-to-kioku/images-and-files/meadow-at-sunrise.png",
        include_bytes!("seed/welcome-to-kioku/images-and-files/meadow-at-sunrise.png"),
    ),
];

/// Sets up the folder at `root` as its first version, unless it has one by now; an empty one starts as `start` says
pub fn set_up(root: &Path, start: WorkspaceStart) -> Result<(), KiokuError> {
    return workspace::locked(root, || {
        // Opened by another process meanwhile
        if git::try_has_commits(root).map_err(KiokuError::git)? {
            return Ok(());
        }
        let (paths, message) = if files::list(root)?.is_empty() {
            (seed(root, start)?, "Create workspace")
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
/// written, and the rows of the example's database while its `database.yaml` is as it was. Notion's import asks
/// before adding its pages beside any others.
pub fn own_pages(root: &Path) -> Result<usize, KiokuError> {
    let unchanged = |path: &str| {
        let seed = SEED.iter().find(|(seed, _)| *seed == path);
        return seed
            .is_some_and(|(_, text)| files::read(root, path).ok().as_deref() == Some(*text));
    };
    let example_folders: Vec<&str> = SEED
        .iter()
        .filter_map(|(path, _)| database_of(path))
        .filter(|folder| unchanged(&database_file(folder)))
        .collect();
    let count = files::list(root)?
        .into_iter()
        .filter(|entry| !entry.is_dir && entry.path.ends_with(".md") && entry.path != "AGENTS.md")
        .filter(|entry| !unchanged(&entry.path))
        .filter(|entry| {
            let folder = kioku_format::names::parent(&entry.path);
            return !example_folders.contains(&folder);
        })
        .count();
    return Ok(count);
}

/// Writes the files `start` begins with that aren't there, and answers their paths
fn seed(root: &Path, start: WorkspaceStart) -> Result<Vec<String>, String> {
    let (texts, files): (Vec<(&str, String)>, &[SeedFile]) = match start {
        WorkspaceStart::Sample => (
            SEED.iter()
                .map(|(path, text)| (*path, text.to_string()))
                .collect(),
            SEED_FILES,
        ),
        WorkspaceStart::Bare => (
            vec![
                ("AGENTS.md", BARE_GUIDE.to_string()),
                (
                    ".gitignore",
                    ".DS_Store
"
                    .to_string(),
                ),
                (
                    "kioku.yaml",
                    format!("{}{PAGES_NOTE}", Family::Workspace.tag_line()),
                ),
            ],
            &[],
        ),
    };
    let mut written = Vec::new();
    for (path, text) in texts {
        if !is_there(root, path) {
            files::write(root, path, &text)?;
            written.push(path.to_string());
        }
    }
    for (path, bytes) in files {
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
    use crate::modules::changes::agent_edits;
    use crate::modules::changes::commands::changes;
    use crate::modules::testing::{agent, agent_write, Edit};
    use crate::modules::workspace::{open, WorkspaceStart};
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
        open(text(root), WorkspaceStart::Sample).unwrap();
        assert_eq!(own_pages(root).unwrap(), 0);
        // A row of the example's reading list is the example's too
        files::write(root, "reading-list/middlemarch.md", "A slow read\n").unwrap();
        assert_eq!(own_pages(root).unwrap(), 0);
        files::write(root, "Plans.md", "Next year\n").unwrap();
        files::write(root, "welcome-to-kioku.md", "Edited\n").unwrap();
        assert_eq!(own_pages(root).unwrap(), 2);

        let other = tempfile::tempdir().unwrap();
        fs::write(other.path().join("Notes.md"), "Mine\n").unwrap();
        open(text(other.path()), WorkspaceStart::Sample).unwrap();
        assert_eq!(own_pages(other.path()).unwrap(), 1);
    }

    #[test]
    fn an_empty_folder_gets_the_example_workspace_as_one_version() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join(".DS_Store"), "").unwrap();
        assert!(open(text(root), WorkspaceStart::Sample).unwrap().is_new);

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
        assert!(!open(text(root), WorkspaceStart::Sample).unwrap().is_new);
        assert_eq!(versions(root), ["Create workspace"]);
    }

    #[test]
    fn an_empty_folder_opened_bare_gets_its_settings_and_guide_alone() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert!(open(text(root), WorkspaceStart::Bare).unwrap().is_new);

        assert_eq!(tracked(root), [".gitignore", "AGENTS.md", "kioku.yaml"]);
        assert_eq!(versions(root), ["Create workspace"]);
        assert_eq!(
            fs::read_to_string(root.join("kioku.yaml")).unwrap(),
            format!("{}{PAGES_NOTE}", Family::Workspace.tag_line())
        );
        assert!(!root.join("welcome-to-kioku.md").exists());
        assert_eq!(own_pages(root).unwrap(), 0);
        assert!(changes(text(root)).unwrap().is_empty());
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
        open(text(root), WorkspaceStart::Sample).unwrap();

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
    fn a_first_version_holds_more_paths_than_one_git_call_can_name() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        // Paths about 700 bytes long, nested as deep as a Notion export's, together over the 1 MiB argument length
        // limit, so `status` and `add` must take them in parts or from stdin
        let part = |name: &str| format!("{name} {}", "0123456789abcdef".repeat(12));
        let folder = [part("Projects"), part("Meeting notes"), part("Garden")].join("/");
        fs::create_dir_all(root.join(&folder)).unwrap();
        let count = 2_000;
        for i in 0..count {
            let name = format!("{} {i:05}.md", part("Weekly sync"));
            fs::write(root.join(&folder).join(name), "Notes\n").unwrap();
        }

        open(text(&root), WorkspaceStart::Sample).unwrap();

        assert_eq!(tracked(&root).len(), count + 1);
        assert_eq!(versions(&root), ["Start versions"]);
        assert!(changes(text(&root)).unwrap().is_empty());
    }

    #[test]
    fn an_agents_write_during_set_up_waits_for_it() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        // Enough files that set-up holds the lock for a while
        let folder = "Projects/Meeting notes";
        fs::create_dir_all(root.join(folder)).unwrap();
        for i in 0..300 {
            let name = format!("Weekly sync {i:03}.md");
            fs::write(root.join(folder).join(name), "Notes\n").unwrap();
        }

        let opening = {
            let path = text(&root);
            std::thread::spawn(move || open(path, WorkspaceStart::Sample))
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
        assert_eq!(saved.len(), 301);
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
