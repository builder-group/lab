//! Thin Tauri wrappers, invoked from `src/environment/host/tauri.ts`. Async ones run off the main thread.

use super::commands::{self, DiscardedPart, ReviewedChange};
use crate::environment::workspace::WorkspaceInfo;
use crate::modules::agents::connect::{AgentSetup, ConnectResult};
use crate::modules::changes::commands::{Discarded, FileChange};
use crate::modules::files::commands::Wrote;
use crate::modules::files::FileEntry;
use crate::modules::history::commands::LastEdit;
use crate::modules::history::git::{SyncResult, SyncStatus, Version};
use crate::modules::import::{ImportSummary, Progress};
use crate::modules::index::{RowPage, RowQuery, SearchHit};
use std::collections::HashMap;

#[tauri::command]
pub async fn open_workspace(path: String) -> Result<WorkspaceInfo, String> {
    let info = commands::open_workspace(path)?;
    // So `kioku mcp` finds the workspace while the app is closed
    crate::modules::agents::mcp::remember_workspace(&info.path);
    return Ok(info);
}

#[tauri::command]
pub fn launch_workspace() -> Option<String> {
    return commands::launch_workspace();
}

#[tauri::command]
pub async fn list_files(root_path: String) -> Result<Vec<FileEntry>, String> {
    return commands::list_files(root_path);
}

#[tauri::command]
pub async fn read_text(root_path: String, path: String) -> Result<String, String> {
    return commands::read_text(root_path, path);
}

#[tauri::command]
pub async fn write_text(
    root_path: String,
    path: String,
    content: String,
    base: Option<String>,
) -> Result<Wrote, String> {
    return commands::write_text(root_path, path, content, base);
}

#[tauri::command]
pub async fn save_page(
    root_path: String,
    path: String,
    content: String,
    base: Option<String>,
) -> Result<Wrote, String> {
    return commands::save_page(root_path, path, content, base);
}

#[tauri::command]
pub async fn discard_change(root_path: String, path: String) -> Result<Discarded, String> {
    return commands::discard_change(root_path, path);
}

#[tauri::command]
pub async fn discard_parts(
    root_path: String,
    path: String,
    seen: String,
    parts: Vec<DiscardedPart>,
) -> Result<(), String> {
    return commands::discard_parts(root_path, path, seen, parts);
}

#[tauri::command]
pub async fn remove_path(root_path: String, path: String) -> Result<(), String> {
    return commands::remove_path(root_path, path);
}

#[tauri::command]
pub async fn rename_path(root_path: String, from: String, to: String) -> Result<(), String> {
    return commands::rename_path(root_path, from, to);
}

#[tauri::command]
pub async fn changes(root_path: String) -> Result<Vec<FileChange>, String> {
    return commands::changes(root_path);
}

#[tauri::command]
pub async fn keep_changes(
    root_path: String,
    changes: Vec<ReviewedChange>,
) -> Result<Vec<String>, String> {
    return commands::keep_changes(root_path, changes);
}

#[tauri::command]
pub async fn undo_change(root_path: String, path: String) -> Result<(), String> {
    return commands::undo_change(root_path, path);
}

#[tauri::command]
pub async fn revert_change(root_path: String, path: String) -> Result<(), String> {
    return commands::revert_change(root_path, path);
}

#[tauri::command]
pub async fn read_blob(root_path: String, spec: String) -> Result<Option<String>, String> {
    return commands::read_blob(root_path, spec);
}

#[tauri::command]
pub async fn save_version(
    root_path: String,
    paths: Vec<String>,
    message: String,
) -> Result<(), String> {
    return commands::save_version(root_path, paths, message);
}

#[tauri::command]
pub async fn make_version(root_path: String, name: Option<String>) -> Result<usize, String> {
    return commands::make_version(root_path, name);
}

#[tauri::command]
pub async fn version_message(root_path: String) -> Result<Option<String>, String> {
    return commands::version_message(root_path);
}

// Not async, so calls run in the order the window sends them
#[tauri::command]
pub fn version_on_close(root_path: Option<String>) {
    commands::version_on_close(root_path);
}

#[tauri::command]
pub async fn branches(root_path: String) -> Result<Vec<String>, String> {
    return commands::branches(root_path);
}

#[tauri::command]
pub async fn switch_branch(root_path: String, branch: String) -> Result<(), String> {
    return commands::switch_branch(root_path, branch);
}

#[tauri::command]
pub async fn versions(root_path: String, path: Option<String>) -> Result<Vec<Version>, String> {
    return commands::versions(root_path, path);
}

#[tauri::command]
pub async fn sync_status(root_path: String) -> Result<SyncStatus, String> {
    return commands::sync_status(root_path);
}

#[tauri::command]
pub async fn set_remote(root_path: String, url: String) -> Result<(), String> {
    return commands::set_remote(root_path, url);
}

#[tauri::command]
pub async fn sync(root_path: String) -> Result<SyncResult, String> {
    return commands::sync(root_path);
}

#[tauri::command]
pub async fn query_rows(root_path: String, query: RowQuery) -> Result<RowPage, String> {
    return commands::query_rows(root_path, query);
}

#[tauri::command]
pub async fn link_row(
    root_path: String,
    folder: String,
    path: String,
    property: String,
    target: String,
    linked: bool,
) -> Result<String, String> {
    return commands::link_row(root_path, folder, path, property, target, linked);
}

#[tauri::command]
pub async fn search(root_path: String, text: String, limit: u32) -> Result<Vec<SearchHit>, String> {
    return commands::search(root_path, text, limit);
}
#[tauri::command]
pub async fn page_icons(root_path: String) -> Result<HashMap<String, String>, String> {
    return commands::page_icons(root_path);
}

#[tauri::command]
pub async fn last_edit(root_path: String, path: String) -> Result<Option<LastEdit>, String> {
    return commands::last_edit(root_path, path);
}

#[tauri::command]
pub async fn block_edit(
    root_path: String,
    path: String,
    text: String,
    from: usize,
    to: usize,
) -> Result<Option<LastEdit>, String> {
    return commands::block_edit(root_path, path, text, from, to);
}

#[tauri::command]
pub async fn copy_file(
    root_path: String,
    folder: String,
    source: String,
) -> Result<String, String> {
    return commands::copy_file(root_path, folder, source);
}

#[tauri::command]
pub async fn connect_agent(root_path: String) -> Result<ConnectResult, String> {
    return commands::connect_agent(root_path);
}

#[tauri::command]
pub async fn agent_setup(root_path: String) -> Result<AgentSetup, String> {
    return commands::agent_setup(root_path);
}

/// Runs on a blocking thread and reports progress as `import-progress` events
#[tauri::command]
pub async fn import_notion(
    app: tauri::AppHandle,
    root_path: String,
    source_path: String,
) -> Result<ImportSummary, String> {
    use tauri::Emitter;
    let work = move || {
        let progress = |p: Progress| {
            let _ = app.emit("import-progress", p);
        };
        return commands::import_notion(root_path, source_path, &progress);
    };
    return tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?;
}
