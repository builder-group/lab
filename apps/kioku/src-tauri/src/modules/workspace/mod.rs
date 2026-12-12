//! Opening a folder as a workspace: made a git repository if it is in none, set up as its first version when it has
//! none, and followed by the watcher. Also the folder to open on launch, the images the window shows from the
//! workspaces it opened, and what Home shows of a workspace, open or not.

pub mod commands;
#[cfg(test)]
mod examples;
pub mod glimpse;
pub mod media;
pub mod remembered;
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
/// `git::init_if_needed`. A missing folder is made in its parent folder, which must be there; see `check_folder` for
/// the folders refused.
pub fn open(path: String, start: WorkspaceStart) -> Result<WorkspaceInfo, KiokuError> {
    check_folder(Path::new(&path))?;
    if !Path::new(&path).exists() {
        fs::create_dir(&path).map_err(|e| e.to_string())?;
    }
    let root = workspace::folder(&path)?;
    workspace::init(&root).map_err(KiokuError::git)?;
    let name = Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.clone());
    let is_new = !git::try_has_commits(&root).map_err(KiokuError::git)?;
    // One a newer Kioku saved is only shown, so it starts no versions either
    if is_new && !files::version::is_newer(&root) {
        set_up::set_up(&root, start)?;
    }
    workspace::opened(&root, &path);
    files::remove_stale_writes(&root);
    if events::is_connected() {
        refresh_git_index(&root);
    }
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

/// Brings git's index up to the files' times once, on another thread. A workspace cloned or copied, such as from a
/// backup on a new device, has an index whose files were written in the same second as it, so every `git status`, which
/// Kioku runs without refreshing it, reads those files again until the first version. It holds the workspace's lock,
/// as a version's own refresh of the index does, so the two never meet; on a workspace whose index is current it only
/// checks the files' times.
fn refresh_git_index(root: &Path) {
    let root = root.to_path_buf();
    std::thread::spawn(move || {
        let _ = workspace::locked(&root, || -> Result<(), String> {
            git::run(&root, &["update-index", "-q", "--refresh"])?;
            return Ok(());
        });
    });
}

/// Refuses a folder that can't be a workspace, whoever names it, since opening one makes it a repository and saves
/// every file in it as its first version: a path that isn't a full one or climbs with `..`, the disk's root or a
/// folder right in it, such as `/Users`, a mounted disk's root, the home folder and the folders holding it, and a
/// missing folder whose parent is missing too
fn check_folder(path: &Path) -> Result<(), KiokuError> {
    let shown = path.display();
    let is_full = path.is_absolute()
        && path
            .components()
            .all(|part| !matches!(part, std::path::Component::ParentDir));
    if !is_full {
        return Err(KiokuError::invalid(format!(
            "{shown} isn't a full path to a folder"
        )));
    }
    // As the disk has it, through symbolic links such as /var to /private/var
    let real = match fs::canonicalize(path) {
        Ok(real) => real,
        Err(_) => {
            let parent = path.parent().and_then(|p| fs::canonicalize(p).ok());
            let (Some(parent), Some(name)) = (parent, path.file_name()) else {
                return Err(KiokuError::not_found(format!(
                    "The folder {shown} would be made in isn't there"
                )));
            };
            parent.join(name)
        }
    };
    // A mounted disk's root, `/Volumes/<name>` on macOS, is a whole disk too
    let is_top = real
        .parent()
        .is_none_or(|parent| parent.parent().is_none() || parent == Path::new("/Volumes"));
    let holds_home = std::env::home_dir()
        .and_then(|home| fs::canonicalize(home).ok())
        .is_some_and(|home| home.starts_with(&real));
    if is_top || holds_home {
        return Err(KiokuError::invalid(format!(
            "{shown} holds the home folder or the whole disk, and Kioku opens only a folder inside it as a workspace"
        )));
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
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
    fn a_folder_that_holds_the_home_folder_or_the_disk_is_never_a_workspace() {
        let home = std::env::home_dir().unwrap();
        let refused = [
            "/".to_string(),
            "/Users".to_string(),
            home.to_string_lossy().to_string(),
            format!("{}/notes/../..", home.display()),
            "notes".to_string(),
        ];
        let volume = cfg!(target_os = "macos").then(|| "/Volumes/Kioku Backup".to_string());
        for path in refused.into_iter().chain(volume) {
            let error = open(path.clone(), WorkspaceStart::Bare).unwrap_err();
            assert_eq!(error.kind, ErrorKind::Invalid, "{path}");
        }

        let dir = tempfile::tempdir().unwrap();
        let deep = dir
            .path()
            .join("missing/notes")
            .to_string_lossy()
            .to_string();
        let error = open(deep.clone(), WorkspaceStart::Bare).unwrap_err();
        assert_eq!(error.kind, ErrorKind::NotFound);
        assert!(!dir.path().join("missing").exists());
        let new = dir.path().join("Notes").to_string_lossy().to_string();
        assert!(open(new, WorkspaceStart::Bare).unwrap().is_new);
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
            .unwrap()
            .arg("-C")
            .arg(&root)
            .args(["add", "-A"])
            .output()
            .unwrap();
        assert!(marker.exists());
    }
}
