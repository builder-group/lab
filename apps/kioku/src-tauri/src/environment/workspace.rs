//! The workspaces this run uses, by root, with the state modules keep for each, and the lock every change of a
//! workspace's files runs under.
//!
//! The registry holds one `Workspace` per folder, keyed by its canonical path, made on first use: by the app's
//! commands, `kioku mcp` or a test. Modules keep their own state for a workspace in it with `Workspace::state`, such
//! as the index's connection or the parsed schemas, so the state's type stays private to its module.

use crate::common::KiokuError;
use crate::modules::files;
use crate::modules::history::git;
use serde::Serialize;
use std::any::{Any, TypeId};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

pub struct Workspace {
    /// Canonical, the registry's key
    pub root: PathBuf,
    /// The path the window opened it under, which the editor's image paths start with. `None` until it is opened in
    /// this run: only then does `media_file` serve its images.
    opened_as: Mutex<Option<String>>,
    /// Its edits become a version when the window closes or the app quits, see `history::commands::close_version`
    pub version_on_close: AtomicBool,
    state: Mutex<HashMap<TypeId, Arc<dyn Any + Send + Sync>>>,
}

impl Workspace {
    /// The module state of type `T` for this workspace, made with `T::default()` on first use
    pub fn state<T: Default + Send + Sync + 'static>(&self) -> Arc<T> {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let slot = state
            .entry(TypeId::of::<T>())
            .or_insert_with(|| Arc::new(T::default()));
        return slot
            .clone()
            .downcast::<T>()
            .expect("Each slot holds its own type");
    }
}

// The registry, by canonical root
static WORKSPACES: LazyLock<Mutex<HashMap<PathBuf, Arc<Workspace>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// The registry's entry for the workspace at `root`
pub fn get(root: &Path) -> Arc<Workspace> {
    let key = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    let mut workspaces = WORKSPACES.lock().unwrap_or_else(|e| e.into_inner());
    let workspace = workspaces.entry(key.clone()).or_insert_with(|| {
        return Arc::new(Workspace {
            root: key,
            opened_as: Mutex::new(None),
            version_on_close: AtomicBool::new(false),
            state: Mutex::new(HashMap::new()),
        });
    });
    return workspace.clone();
}

/// Every workspace this run used
pub fn all() -> Vec<Arc<Workspace>> {
    let workspaces = WORKSPACES.lock().unwrap_or_else(|e| e.into_inner());
    return workspaces.values().cloned().collect();
}

/// Runs `work` holding `.git/kioku/records.lock`, the one lock for changing a workspace's files and the records of
/// who changed them. The app's commands and `kioku mcp` are separate processes and take it alike, so a write never
/// lands between another's check of a file and its write. It is a file lock, so it also orders threads of one
/// process. Not reentrant: `work` must not call a function that takes it.
pub fn locked<T, E: From<String>>(
    root: &Path,
    work: impl FnOnce() -> Result<T, E>,
) -> Result<T, E> {
    let dir = root.join(".git").join("kioku");
    fs::create_dir_all(&dir).map_err(|e| E::from(e.to_string()))?;
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join("records.lock"))
        .map_err(|e| E::from(e.to_string()))?;
    file.lock().map_err(|e| E::from(e.to_string()))?;
    let result = work();
    let _ = file.unlock();
    return result;
}

pub fn root(path: &str) -> Result<PathBuf, KiokuError> {
    let root = PathBuf::from(path);
    if !root.is_dir() {
        return Err(KiokuError::not_found(format!("{path} is not a folder")));
    }
    return Ok(root);
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub path: String,
    pub name: String,
    /// True when the folder has no versions yet, so the app should set it up
    pub is_new: bool,
    /// The name the person's versions are saved under, git's `user.name`
    pub user: String,
}

/// Opens a folder as a workspace, made a git repository if it isn't one, and remembers it for `kioku mcp`
#[tauri::command(async)]
#[specta::specta]
pub fn open_workspace(path: String) -> Result<WorkspaceInfo, KiokuError> {
    let info = open(path)?;
    // So `kioku mcp` finds the workspace while the app is closed
    crate::modules::agents::mcp::remember_workspace(&info.path);
    return Ok(info);
}

/// Opens a folder as a workspace, made a git repository if it isn't one
pub fn open(path: String) -> Result<WorkspaceInfo, KiokuError> {
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let root = root(&path)?;
    git::init_if_needed(&root).map_err(KiokuError::git)?;
    let name = Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.clone());
    let is_new = !git::try_has_commits(&root).map_err(KiokuError::git)?;
    let workspace = get(&root);
    *workspace
        .opened_as
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = Some(path.trim_end_matches('/').to_string());
    let user = git::user_name(&root);
    return Ok(WorkspaceInfo {
        is_new,
        path,
        name,
        user,
    });
}

/// Marks `root` as the workspace whose edits become a version on close, `None` for none
pub fn set_version_on_close(root: Option<&Path>) {
    let chosen = root.map(get);
    for workspace in all() {
        let is_chosen = chosen.as_ref().is_some_and(|c| Arc::ptr_eq(c, &workspace));
        workspace
            .version_on_close
            .store(is_chosen, Ordering::SeqCst);
    }
}

/// An image in a page, by its absolute path as the editor shows it, for the `kioku-file:` protocol and the
/// bridge's `/file/`. Only files inside a workspace opened in this run, and only media, see `files::read_media`.
pub fn media_file(file: &str) -> Result<(Vec<u8>, &'static str), String> {
    let opened: Vec<String> = all()
        .iter()
        .filter_map(|w| w.opened_as.lock().ok().and_then(|o| o.clone()))
        .collect();
    let inside = opened
        .iter()
        .filter(|root| !root.is_empty())
        .find_map(|root| {
            let rel = file.strip_prefix(root.as_str())?.strip_prefix('/')?;
            return Some((root, rel));
        });
    let Some((root, rel)) = inside else {
        return Err(format!("{file} is outside the workspace"));
    };
    return files::read_media(Path::new(root), rel);
}

/// Folder to open on launch, from `kioku <folder>` or `KIOKU_WORKSPACE`
#[tauri::command]
#[specta::specta]
pub fn launch_workspace() -> Result<Option<String>, KiokuError> {
    let from_args = std::env::args().skip(1).find(|a| !a.starts_with('-'));
    return Ok(from_args.or_else(|| std::env::var("KIOKU_WORKSPACE").ok()));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing::*;

    #[test]
    fn serves_images_only_from_opened_workspaces() {
        let (dir, root) = workspace();
        files::write_bytes(dir.path(), "Pillars/Health/photo.png", b"png").unwrap();
        let photo = format!("{root}/Pillars/Health/photo.png");
        assert_eq!(media_file(&photo).unwrap().1, "image/png");
        assert!(media_file(&format!("{root}/Journal.md")).is_err());
        assert!(media_file(&format!("{root}/../photo.png")).is_err());

        let other = tempfile::tempdir().unwrap();
        fs_write(other.path(), "photo.png");
        // Used, as by `kioku mcp`, but not opened
        get(other.path());
        let unopened = format!("{}/photo.png", other.path().to_string_lossy());
        assert!(media_file(&unopened).is_err());
    }

    #[test]
    fn one_entry_per_folder_however_its_path_is_written() {
        let (dir, root) = workspace();
        let linked = std::env::temp_dir().join(format!("kioku-link-{}", std::process::id()));
        let _ = fs::remove_file(&linked);
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.path(), &linked).unwrap();
        let a = get(Path::new(&root));
        let b = get(&dir.path().join("."));
        assert!(Arc::ptr_eq(&a, &b));
        #[cfg(unix)]
        assert!(Arc::ptr_eq(&a, &get(&linked)));
        let _ = fs::remove_file(&linked);
    }

    fn fs_write(dir: &Path, name: &str) {
        std::fs::write(dir.join(name), b"png").unwrap();
    }
}
