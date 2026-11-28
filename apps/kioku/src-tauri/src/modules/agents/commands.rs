//! The app's commands for connecting an agent.

use crate::modules::agents::connect::{self, AgentSetup, ConnectResult};

pub fn connect_agent(root_path: String) -> Result<ConnectResult, String> {
    return connect::connect(&root_path);
}

pub fn agent_setup(root_path: String) -> Result<AgentSetup, String> {
    return connect::setup(&root_path);
}
