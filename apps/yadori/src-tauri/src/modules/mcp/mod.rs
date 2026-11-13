//! `yadori mcp`: the app binary as a local stdio MCP server. The stdio process has no window. It answers what needs no
//! window itself, and bridges the rest over a per-user Unix socket to the running app, whose front end runs it on the open
//! project, so each edit shows live with Undo. See `docs/agents.md`.

pub mod agent_menu;
pub mod commands;
mod connect;
mod guides;
mod host;
mod protocol;
pub mod read_tools;
mod socket;
pub mod stdio;

pub use host::{McpClientsEvent, McpNoticeEvent, McpRequestEvent, McpState};
