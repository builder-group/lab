use crate::files::{self, FileEntry};
use crate::git::{self, SyncResult, SyncStatus, Version};
use crate::trust::{self, Change};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

// Serializes commands that read or write the trust record, so two quick saves can't race
static LOCK: Mutex<()> = Mutex::new(());

fn root(path: &str) -> Result<PathBuf, String> {
    let root = PathBuf::from(path);
    if !root.is_dir() {
        return Err(format!("{path} is not a folder"));
    }
    return Ok(root);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub path: String,
    pub name: String,
    /// True when the folder has no versions yet, so the app should set it up
    pub is_new: bool,
}

#[tauri::command]
pub async fn open_workspace(path: String) -> Result<WorkspaceInfo, String> {
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let root = root(&path)?;
    git::init_if_needed(&root)?;
    let name = Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.clone());
    return Ok(WorkspaceInfo {
        is_new: !git::has_commits(&root),
        path,
        name,
    });
}

/// Folder to open on launch, from `kioku <folder>` or `KIOKU_WORKSPACE`
#[tauri::command]
pub fn launch_workspace() -> Option<String> {
    let from_args = std::env::args().skip(1).find(|a| !a.starts_with('-'));
    return from_args.or_else(|| std::env::var("KIOKU_WORKSPACE").ok());
}

#[tauri::command]
pub async fn list_files(root_path: String) -> Result<Vec<FileEntry>, String> {
    return files::list(&root(&root_path)?);
}

#[tauri::command]
pub async fn read_text(root_path: String, path: String) -> Result<String, String> {
    return files::read(&root(&root_path)?, &path);
}

#[tauri::command]
pub async fn write_text(root_path: String, path: String, content: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    files::write(&root, &path, &content)?;
    return trust::trust_current(&root, &[path]);
}

#[tauri::command]
pub async fn remove_path(root_path: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let below = files::files_below(&root, &path)?;
    files::remove(&root, &path)?;
    return trust::trust_current(&root, &below);
}

#[tauri::command]
pub async fn rename_path(root_path: String, from: String, to: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let target = files::resolve(&root, &to)?;
    if target.exists() {
        return Err(format!("{to} already exists"));
    }
    let before = files::files_below(&root, &from)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::rename(files::resolve(&root, &from)?, &target).map_err(|e| e.to_string())?;
    let mut touched = before;
    touched.extend(files::files_below(&root, &to)?);
    return trust::trust_current(&root, &touched);
}

#[tauri::command]
pub async fn changes(root_path: String) -> Result<Vec<Change>, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return trust::changes(&root(&root_path)?);
}

#[tauri::command]
pub async fn keep_changes(root_path: String, paths: Vec<String>) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return trust::trust_current(&root(&root_path)?, &paths);
}

#[tauri::command]
pub async fn undo_change(root_path: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return trust::undo(&root(&root_path)?, &path);
}

#[tauri::command]
pub async fn read_blob(root_path: String, spec: String) -> Result<Option<String>, String> {
    return git::read_blob(&root(&root_path)?, &spec);
}

#[tauri::command]
pub async fn save_version(
    root_path: String,
    paths: Vec<String>,
    message: String,
) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return git::commit(&root(&root_path)?, &paths, &message);
}

#[tauri::command]
pub async fn versions(root_path: String, path: Option<String>) -> Result<Vec<Version>, String> {
    return git::log(&root(&root_path)?, path.as_deref(), 200);
}

#[tauri::command]
pub async fn sync_status(root_path: String) -> Result<SyncStatus, String> {
    return git::sync_status(&root(&root_path)?);
}

#[tauri::command]
pub async fn set_remote(root_path: String, url: String) -> Result<(), String> {
    return git::set_remote(&root(&root_path)?, url.trim());
}

#[tauri::command]
pub async fn sync(root_path: String) -> Result<SyncResult, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return git::sync(&root(&root_path)?);
}
