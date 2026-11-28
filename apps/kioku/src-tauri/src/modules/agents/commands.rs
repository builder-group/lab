//! The app's commands for connecting an agent.

use crate::modules::agents::connect::{self, AgentSetup, ConnectResult};

#[tauri::command(async)]
#[specta::specta]
pub fn connect_agent(root_path: String) -> Result<ConnectResult, String> {
    return connect::connect(&root_path);
}

#[tauri::command(async)]
#[specta::specta]
pub fn agent_setup(root_path: String) -> Result<AgentSetup, String> {
    return connect::setup(&root_path);
}
