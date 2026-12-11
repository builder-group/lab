//! The app's commands for connecting an agent.

use crate::common::KiokuError;
use crate::environment::configs::app;
use crate::environment::workspace::root;
use crate::modules::agents::connect::{self, AgentSetup, ConnectResult};
use crate::modules::agents::seen;

#[tauri::command(async)]
#[specta::specta]
pub fn connect_agent(root_path: String, read_only: bool) -> Result<ConnectResult, KiokuError> {
    root(&root_path)?;
    return Ok(connect::connect(&root_path, read_only)?);
}

#[tauri::command(async)]
#[specta::specta]
pub fn agent_setup(root_path: String, read_only: bool) -> Result<AgentSetup, KiokuError> {
    root(&root_path)?;
    return Ok(connect::setup(&root_path, read_only)?);
}

/// The agents that have used the workspace through `kioku mcp`, by name, from this Mac's records
#[tauri::command(async)]
#[specta::specta]
pub fn agents_seen(root_path: String) -> Result<Vec<String>, KiokuError> {
    return Ok(seen::agents(&app::state_dir(), &root(&root_path)?));
}
