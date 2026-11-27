use crate::changes::{self, ChangeSet};
use crate::connect::{self, AgentSetup, ConnectResult};
use crate::files::{self, FileEntry};
use crate::git::{self, SyncResult, SyncStatus, Version};
use crate::index::{self, RowPage, RowQuery, SearchHit};
use crate::trust::{self, Change};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

// The app's commands as plain functions, so the Tauri wrappers in `ipc` below and the dev bridge in
// `bridge.rs` run the same code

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

pub fn open_workspace(path: String) -> Result<WorkspaceInfo, String> {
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
pub fn launch_workspace() -> Option<String> {
    let from_args = std::env::args().skip(1).find(|a| !a.starts_with('-'));
    return from_args.or_else(|| std::env::var("KIOKU_WORKSPACE").ok());
}

pub fn list_files(root_path: String) -> Result<Vec<FileEntry>, String> {
    return files::list(&root(&root_path)?);
}

pub fn read_text(root_path: String, path: String) -> Result<String, String> {
    return files::read(&root(&root_path)?, &path);
}

pub fn write_text(root_path: String, path: String, content: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    files::write(&root, &path, &content)?;
    return trust::trust_current(&root, &[path]);
}

pub fn remove_path(root_path: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let below = files::files_below(&root, &path)?;
    files::remove(&root, &path)?;
    return trust::trust_current(&root, &below);
}

pub fn rename_path(root_path: String, from: String, to: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let source = files::resolve(&root, &from)?;
    let target = files::resolve(&root, &to)?;
    // On case-insensitive disks `Note.md` exists when renaming `note.md` to it, and that's the same file
    let is_case_change = from.to_lowercase() == to.to_lowercase();
    if target.exists() && !is_case_change {
        return Err(format!("{to} already exists"));
    }
    let before = files::files_below(&root, &from)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if is_case_change {
        let step = source.with_extension("kioku-rename");
        std::fs::rename(&source, &step).map_err(|e| e.to_string())?;
        std::fs::rename(&step, &target).map_err(|e| e.to_string())?;
    } else {
        std::fs::rename(&source, &target).map_err(|e| e.to_string())?;
    }
    let mut touched = before;
    touched.extend(files::files_below(&root, &to)?);
    return trust::trust_current(&root, &touched);
}

pub fn changes(root_path: String) -> Result<Vec<Change>, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return trust::changes(&root(&root_path)?);
}

pub fn keep_changes(root_path: String, paths: Vec<String>) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return trust::trust_current(&root(&root_path)?, &paths);
}

pub fn undo_change(root_path: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return trust::undo(&root(&root_path)?, &path);
}

pub fn read_blob(root_path: String, spec: String) -> Result<Option<String>, String> {
    return git::read_blob(&root(&root_path)?, &spec);
}

pub fn save_version(root_path: String, paths: Vec<String>, message: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let paths = trust::still_yours(&root, &paths)?;
    // Kept agent suggestions name their agent and session in the version
    let trailers = changes::trailers(&root, &paths);
    let message = if trailers.is_empty() {
        message
    } else {
        format!("{message}\n\n{trailers}")
    };
    git::commit(&root, &paths, &message)?;
    trust::prune_clean(&root)?;
    return changes::prune_attribution(&root);
}

pub fn versions(root_path: String, path: Option<String>) -> Result<Vec<Version>, String> {
    return git::log(&root(&root_path)?, path.as_deref(), 200);
}

pub fn sync_status(root_path: String) -> Result<SyncStatus, String> {
    return git::sync_status(&root(&root_path)?);
}

pub fn set_remote(root_path: String, url: String) -> Result<(), String> {
    return git::set_remote(&root(&root_path)?, url.trim());
}

pub fn sync(root_path: String) -> Result<SyncResult, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let result = git::sync(&root)?;
    trust::prune_clean(&root)?;
    changes::prune_attribution(&root)?;
    return Ok(result);
}

pub fn query_rows(root_path: String, query: RowQuery) -> Result<RowPage, String> {
    let root = root(&root_path)?;
    return index::with_index(&root, |conn| index::query_rows(conn, &root, &query));
}

pub fn search(root_path: String, text: String, limit: u32) -> Result<Vec<SearchHit>, String> {
    let root = root(&root_path)?;
    return index::with_index(&root, |conn| index::search(conn, &root, &text, limit));
}

// MARK: - Agent suggestions, see changes.rs

/// Change sets with suggestions waiting for review, newest first
pub fn suggestions(root_path: String) -> Result<Vec<ChangeSet>, String> {
    return changes::open_sets(&root(&root_path)?);
}

pub fn keep_suggestion(root_path: String, set: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return changes::keep(&root(&root_path)?, &set, &path);
}

pub fn undo_suggestion(root_path: String, set: String, path: String) -> Result<(), String> {
    return changes::undo(&root(&root_path)?, &set, &path);
}

/// Keeps one part of a suggested edit: `text` is the base with only that part applied
pub fn keep_suggestion_part(
    root_path: String,
    set: String,
    path: String,
    text: String,
) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return changes::keep_part(&root(&root_path)?, &set, &path, &text);
}

/// Undoes one part of a suggested edit: `text` is the suggestion without that part
pub fn undo_suggestion_part(
    root_path: String,
    set: String,
    path: String,
    text: String,
) -> Result<(), String> {
    return changes::undo_part(&root(&root_path)?, &set, &path, &text);
}

pub fn connect_agent(root_path: String) -> Result<ConnectResult, String> {
    return connect::connect(&root_path);
}

pub fn agent_setup(root_path: String) -> Result<AgentSetup, String> {
    return connect::setup(&root_path);
}

/// Thin Tauri wrappers, invoked from `src/environment/host/tauri.ts`. Async ones run off the main thread.
pub mod ipc {
    use super::*;

    #[tauri::command]
    pub async fn open_workspace(path: String) -> Result<WorkspaceInfo, String> {
        let info = super::open_workspace(path)?;
        // So `kioku mcp` finds the workspace while the app is closed
        crate::mcp::remember_workspace(&info.path);
        return Ok(info);
    }

    #[tauri::command]
    pub fn launch_workspace() -> Option<String> {
        return super::launch_workspace();
    }

    #[tauri::command]
    pub async fn list_files(root_path: String) -> Result<Vec<FileEntry>, String> {
        return super::list_files(root_path);
    }

    #[tauri::command]
    pub async fn read_text(root_path: String, path: String) -> Result<String, String> {
        return super::read_text(root_path, path);
    }

    #[tauri::command]
    pub async fn write_text(
        root_path: String,
        path: String,
        content: String,
    ) -> Result<(), String> {
        return super::write_text(root_path, path, content);
    }

    #[tauri::command]
    pub async fn remove_path(root_path: String, path: String) -> Result<(), String> {
        return super::remove_path(root_path, path);
    }

    #[tauri::command]
    pub async fn rename_path(root_path: String, from: String, to: String) -> Result<(), String> {
        return super::rename_path(root_path, from, to);
    }

    #[tauri::command]
    pub async fn changes(root_path: String) -> Result<Vec<Change>, String> {
        return super::changes(root_path);
    }

    #[tauri::command]
    pub async fn keep_changes(root_path: String, paths: Vec<String>) -> Result<(), String> {
        return super::keep_changes(root_path, paths);
    }

    #[tauri::command]
    pub async fn undo_change(root_path: String, path: String) -> Result<(), String> {
        return super::undo_change(root_path, path);
    }

    #[tauri::command]
    pub async fn read_blob(root_path: String, spec: String) -> Result<Option<String>, String> {
        return super::read_blob(root_path, spec);
    }

    #[tauri::command]
    pub async fn save_version(
        root_path: String,
        paths: Vec<String>,
        message: String,
    ) -> Result<(), String> {
        return super::save_version(root_path, paths, message);
    }

    #[tauri::command]
    pub async fn versions(root_path: String, path: Option<String>) -> Result<Vec<Version>, String> {
        return super::versions(root_path, path);
    }

    #[tauri::command]
    pub async fn sync_status(root_path: String) -> Result<SyncStatus, String> {
        return super::sync_status(root_path);
    }

    #[tauri::command]
    pub async fn set_remote(root_path: String, url: String) -> Result<(), String> {
        return super::set_remote(root_path, url);
    }

    #[tauri::command]
    pub async fn sync(root_path: String) -> Result<SyncResult, String> {
        return super::sync(root_path);
    }

    #[tauri::command]
    pub async fn query_rows(root_path: String, query: RowQuery) -> Result<RowPage, String> {
        return super::query_rows(root_path, query);
    }

    #[tauri::command]
    pub async fn search(
        root_path: String,
        text: String,
        limit: u32,
    ) -> Result<Vec<SearchHit>, String> {
        return super::search(root_path, text, limit);
    }
    #[tauri::command]
    pub async fn suggestions(root_path: String) -> Result<Vec<ChangeSet>, String> {
        return super::suggestions(root_path);
    }

    #[tauri::command]
    pub async fn keep_suggestion(
        root_path: String,
        set: String,
        path: String,
    ) -> Result<(), String> {
        return super::keep_suggestion(root_path, set, path);
    }

    #[tauri::command]
    pub async fn undo_suggestion(
        root_path: String,
        set: String,
        path: String,
    ) -> Result<(), String> {
        return super::undo_suggestion(root_path, set, path);
    }

    #[tauri::command]
    pub async fn keep_suggestion_part(
        root_path: String,
        set: String,
        path: String,
        text: String,
    ) -> Result<(), String> {
        return super::keep_suggestion_part(root_path, set, path, text);
    }

    #[tauri::command]
    pub async fn undo_suggestion_part(
        root_path: String,
        set: String,
        path: String,
        text: String,
    ) -> Result<(), String> {
        return super::undo_suggestion_part(root_path, set, path, text);
    }

    #[tauri::command]
    pub async fn connect_agent(root_path: String) -> Result<ConnectResult, String> {
        return super::connect_agent(root_path);
    }

    #[tauri::command]
    pub async fn agent_setup(root_path: String) -> Result<AgentSetup, String> {
        return super::agent_setup(root_path);
    }
}
