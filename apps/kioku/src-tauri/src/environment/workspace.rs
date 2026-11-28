//! The workspaces this run opened, and the lock the app's commands share.

use crate::modules::files;
use crate::modules::history::git;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

// Serializes commands that read or write the trust record, so two quick saves can't race. Every write also runs
// under `trust::locked`, the cross-process records lock that agents' writes through `kioku mcp` hold too, so an
// agent's write never lands between a command's check of a file and its write.
pub static LOCK: Mutex<()> = Mutex::new(());

pub fn root(path: &str) -> Result<PathBuf, String> {
    let root = PathBuf::from(path);
    if !root.is_dir() {
        return Err(format!("{path} is not a folder"));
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
pub fn open_workspace(path: String) -> Result<WorkspaceInfo, String> {
    let info = open(path)?;
    // So `kioku mcp` finds the workspace while the app is closed
    crate::modules::agents::mcp::remember_workspace(&info.path);
    return Ok(info);
}

/// Opens a folder as a workspace, made a git repository if it isn't one
pub fn open(path: String) -> Result<WorkspaceInfo, String> {
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let root = root(&path)?;
    git::init_if_needed(&root)?;
    let name = Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.clone());
    let is_new = !git::try_has_commits(&root)?;
    if let Ok(mut opened) = OPENED.lock() {
        let path = path.trim_end_matches('/').to_string();
        if !opened.contains(&path) {
            opened.push(path);
        }
    }
    let user = git::user_name(&root);
    return Ok(WorkspaceInfo {
        is_new,
        path,
        name,
        user,
    });
}

// Workspaces opened in this run, the only ones `media_file` serves from
static OPENED: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// An image in a page, by its absolute path as the editor shows it, for the `kioku-file:` protocol and the
/// bridge's `/file/`. Only files inside a workspace opened in this run, and only media, see `files::read_media`.
pub fn media_file(file: &str) -> Result<(Vec<u8>, &'static str), String> {
    let opened = OPENED.lock().map_err(|e| e.to_string())?.clone();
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
pub fn launch_workspace() -> Result<Option<String>, String> {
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
        let unopened = format!("{}/photo.png", other.path().to_string_lossy());
        assert!(media_file(&unopened).is_err());
    }

    fn fs_write(dir: &Path, name: &str) {
        std::fs::write(dir.join(name), b"png").unwrap();
    }
}
