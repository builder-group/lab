//! Opening a folder as a workspace: made a git repository if it is in none, set up as its first version when it has
//! none, and followed by the watcher. Also the folder to open on launch, and the images the window shows from the
//! workspaces it opened.

pub mod commands;
#[cfg(test)]
mod examples;
pub mod media;
#[cfg(test)]
mod schemas;
mod set_up;

pub use set_up::WorkspaceStart;

use crate::common::KiokuError;
use crate::environment::git;
use crate::environment::{events, workspace};
use crate::modules::files;
use crate::modules::history;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub path: String,
    pub name: String,
    /// True when the folder had no versions, so opening it set it up, see `set_up`
    pub is_new: bool,
    /// The name the person's versions are saved under, git's `user.name`
    pub user: String,
    /// A watcher follows the folder and tells the window of changes, see `files::watcher`. Without one the window
    /// checks for changes itself.
    pub is_watched: bool,
}

/// Opens a folder as a workspace, made a git repository if it is in none and set up when it has no versions, an
/// empty one as `start` says. A folder inside a repository's checkout is part of that repository, see
/// `git::init_if_needed`.
pub fn open(path: String, start: WorkspaceStart) -> Result<WorkspaceInfo, KiokuError> {
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let root = workspace::folder(&path)?;
    workspace::init(&root).map_err(KiokuError::git)?;
    let name = Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.clone());
    let is_new = !git::try_has_commits(&root).map_err(KiokuError::git)?;
    if is_new {
        set_up::set_up(&root, start)?;
    }
    workspace::opened(&root, &path);
    files::remove_stale_writes(&root);
    let user = history::git::user_name(&root);
    // Only where events reach a window: `kioku mcp` and tests check stamps instead. After set-up, so the watcher
    // doesn't report its files.
    let is_watched = events::is_connected() && files::watcher::start(&root);
    return Ok(WorkspaceInfo {
        is_new,
        path,
        name,
        user,
        is_watched,
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::changes::commands::changes;
    use crate::modules::history::commands::{make_version, versions};
    use crate::modules::testing::write_text;
    use std::os::unix::fs::PermissionsExt;

    /// A folder someone else made, whose git config names a program for every status and a filter for every add
    fn shared_folder() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Shared");
        fs::create_dir(&root).unwrap();
        git::run_ok(&root, &["init", "-q"]).unwrap();
        let marker = dir.path().join("ran");
        let program = dir.path().join("program.sh");
        let script = format!("#!/bin/sh\necho \"$@\" >> '{}'\ncat\n", marker.display());
        fs::write(&program, script).unwrap();
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
        let program = program.to_string_lossy().to_string();
        for (key, value) in [
            ("core.fsmonitor", program.clone()),
            ("filter.notes.clean", format!("{program} clean")),
            ("filter.notes.smudge", format!("{program} smudge")),
            ("filter.notes.required", "true".to_string()),
        ] {
            git::run_ok(&root, &["config", key, &value]).unwrap();
        }
        fs::write(root.join(".gitattributes"), "* filter=notes\n").unwrap();
        fs::write(root.join("Plan.md"), "Soil first\n").unwrap();
        return (dir, root);
    }

    #[test]
    fn opening_a_folder_whose_git_config_names_programs_runs_none_of_them() {
        let (dir, root) = shared_folder();
        let path = root.to_string_lossy().to_string();
        let marker = dir.path().join("ran");

        open(path.clone(), WorkspaceStart::Bare).unwrap();
        let edited = "Soil first\nThen beds\n";
        write_text(path.clone(), "Plan.md".into(), edited.into()).unwrap();
        assert_eq!(changes(path.clone()).unwrap().len(), 1);
        make_version(path.clone(), None).unwrap();
        assert!(changes(path.clone()).unwrap().is_empty());
        assert_eq!(versions(path.clone(), None, None, 10).unwrap().len(), 2);

        assert!(!marker.exists(), "{}", fs::read_to_string(&marker).unwrap());
        // The same folder runs them for a plain git
        fs::write(root.join("Plan.md"), "Edited outside\n").unwrap();
        git::plain_command()
            .arg("-C")
            .arg(&root)
            .args(["add", "-A"])
            .output()
            .unwrap();
        assert!(marker.exists());
    }
}
