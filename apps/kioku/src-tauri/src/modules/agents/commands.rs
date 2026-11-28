//! The app's commands for connecting an agent.

use crate::common::KiokuError;
use crate::modules::agents::connect::{self, AgentSetup, ConnectResult};

#[tauri::command(async)]
#[specta::specta]
pub fn connect_agent(root_path: String) -> Result<ConnectResult, KiokuError> {
    return Ok(connect::connect(&root_path)?);
}

#[tauri::command(async)]
#[specta::specta]
pub fn agent_setup(root_path: String) -> Result<AgentSetup, KiokuError> {
    return Ok(connect::setup(&root_path)?);
}
