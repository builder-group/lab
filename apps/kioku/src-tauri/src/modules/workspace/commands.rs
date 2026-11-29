//! The app's commands for opening a workspace

use crate::common::KiokuError;
use crate::modules::agents;
use crate::modules::workspace::{self, WorkspaceInfo};

/// Opens a folder as a workspace, see `workspace::open`, and remembers it for `kioku mcp`
#[tauri::command(async)]
#[specta::specta]
pub fn open_workspace(path: String) -> Result<WorkspaceInfo, KiokuError> {
    let info = workspace::open(path)?;
    // So `kioku mcp` finds the workspace while the app is closed
    agents::mcp::remember_workspace(&info.path);
    return Ok(info);
}

/// Folder to open on launch, from `kioku <folder>` or `KIOKU_WORKSPACE`
#[tauri::command]
#[specta::specta]
pub fn launch_workspace() -> Result<Option<String>, KiokuError> {
    let from_args = std::env::args().skip(1).find(|a| !a.starts_with('-'));
    return Ok(from_args.or_else(|| std::env::var("KIOKU_WORKSPACE").ok()));
}
