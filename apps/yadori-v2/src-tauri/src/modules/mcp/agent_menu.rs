//! The Agent menu: a status line, Connect Claude Code, Connect Codex, Copy Command and Enable MCP. It works entirely here;
//! the front end only hears what to say.

use super::commands::{is_enabled, running_binary, set_enabled};
use super::connect::{self, AgentTool, ConnectOutcome, Connections};
use super::host::{McpNoticeEvent, McpState};
use tauri::menu::{CheckMenuItem, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, Wry};
use tauri_specta::Event;

const STATUS: &str = "agent.status";
const CONNECT_CLAUDE: &str = "agent.connect-claude";
const CONNECT_CODEX: &str = "agent.connect-codex";
const COPY_COMMAND: &str = "agent.copy-command";
const ENABLE: &str = "agent.enable";
const COPIED: &str = "Copied. Paste it into Terminal, or ask your agent to run it. Then start a new session.";

pub fn build(app: &AppHandle) -> tauri::Result<Submenu<Wry>> {
    return Submenu::with_items(
        app,
        "Agent",
        true,
        &[
            &MenuItem::with_id(app, STATUS, status_words(false, false, &[]), false, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, CONNECT_CLAUDE, connect_words(AgentTool::Claude, false), true, None::<&str>)?,
            &MenuItem::with_id(app, CONNECT_CODEX, connect_words(AgentTool::Codex, false), true, None::<&str>)?,
            &MenuItem::with_id(app, COPY_COMMAND, "Copy Command", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &CheckMenuItem::with_id(app, ENABLE, "Enable MCP", true, false, None::<&str>)?,
        ],
    );
}

/// Handles this menu's items. False when `id` isn't one of them.
pub fn on_menu_event(app: &AppHandle, id: &str) -> bool {
    match id {
        CONNECT_CLAUDE => toggle_connection(app, AgentTool::Claude),
        CONNECT_CODEX => toggle_connection(app, AgentTool::Codex),
        COPY_COMMAND => copy_command(app),
        ENABLE => toggle_enabled(app),
        _ => return false,
    }
    return true;
}

fn toggle_connection(app: &AppHandle, tool: AgentTool) {
    let app = app.clone();
    // The tool can take seconds, and this is the main thread
    std::thread::spawn(move || {
        let is_connected = match tool {
            AgentTool::Claude => connections(&app).claude,
            AgentTool::Codex => connections(&app).codex,
        };
        let outcome = home(&app).and_then(|home| {
            if is_connected {
                connect::disconnect(tool, &home)
            } else {
                running_binary().and_then(|binary| connect::connect(tool, &home, &binary))
            }
        });
        match outcome {
            Ok(ConnectOutcome::Copied) => notify(&app, COPIED, false),
            Ok(ConnectOutcome::Done) if is_connected => notify(&app, &format!("Disconnected. New sessions in {} won't list Yadori.", tool.name()), false),
            Ok(ConnectOutcome::Done) => {
                // A command someone connects needs MCP on just the same
                let _ = set_enabled(&app, true);
                notify(&app, &format!("Connected. Start a new session in {} to use Yadori.", tool.name()), false);
            }
            Err(message) => notify(&app, &message, true),
        }
        refresh(&app);
    });
}

fn copy_command(app: &AppHandle) {
    match running_binary().and_then(|binary| connect::copy_server_command(&binary)) {
        Ok(()) => notify(app, "Copied. Add it to your agent as a local stdio MCP server.", false),
        Err(message) => notify(app, &message, true),
    }
}

fn toggle_enabled(app: &AppHandle) {
    let is_on = !is_enabled(app);
    match set_enabled(app, is_on) {
        Ok(()) => notify(app, if is_on { "MCP is on: agents on this Mac can use Yadori while it's open." } else { "MCP is off." }, false),
        Err(message) => notify(app, &format!("MCP couldn't {}: {message}", if is_on { "start" } else { "stop" }), true),
    }
    refresh(app);
}

fn notify(app: &AppHandle, text: &str, is_error: bool) {
    let _ = McpNoticeEvent { text: text.to_string(), is_error }.emit(app);
}

fn home(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    return app.path().home_dir().map_err(|error| error.to_string());
}

fn connections(app: &AppHandle) -> Connections {
    let (Ok(home), Ok(binary)) = (home(app), running_binary()) else {
        return Connections::default();
    };
    return connect::connections(&home, &binary);
}

/// Brings the menu's words in line with what's true. Native menus are safe to change from any thread: Tauri hands it over.
pub fn refresh(app: &AppHandle) {
    let Some(menu) = app.menu() else {
        return;
    };
    let is_on = is_enabled(app);
    let state = app.state::<McpState>();
    let found = connections(app);
    if let Some(MenuItemKind::Submenu(agent)) = menu.items().ok().and_then(|items| items.into_iter().find(|item| matches!(item, MenuItemKind::Submenu(submenu) if submenu.text().is_ok_and(|text| text == "Agent")))) {
        set_text(&agent, STATUS, &status_words(is_on, state.is_serving(), &state.client_names()));
        set_text(&agent, CONNECT_CLAUDE, &connect_words(AgentTool::Claude, found.claude));
        set_text(&agent, CONNECT_CODEX, &connect_words(AgentTool::Codex, found.codex));
        if let Some(MenuItemKind::Check(item)) = agent.get(ENABLE) {
            let _ = item.set_checked(is_on);
        }
    }
}

fn set_text(menu: &Submenu<Wry>, id: &str, text: &str) {
    if let Some(MenuItemKind::MenuItem(item)) = menu.get(id) {
        let _ = item.set_text(text);
    }
}

fn connect_words(tool: AgentTool, is_connected: bool) -> String {
    return format!("{} {}", if is_connected { "Disconnect" } else { "Connect" }, tool.name());
}

fn status_words(is_on: bool, is_serving: bool, clients: &[String]) -> String {
    if !is_on {
        return "MCP is off".to_string();
    }
    if !is_serving {
        return "MCP isn't running".to_string();
    }
    return match clients {
        [] => "No agent connected".to_string(),
        [only] => format!("{} connected", client_name(only)),
        many => format!("{} agents connected", many.len()),
    };
}

/// A known client by its product name, anything else as it calls itself
pub fn client_name(client: &str) -> String {
    let lower = client.to_ascii_lowercase();
    if lower.contains("claude") {
        return "Claude Code".to_string();
    }
    if lower.contains("codex") {
        return "Codex".to_string();
    }
    return if client.is_empty() { "An agent".to_string() } else { client.to_string() };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_status_line_says_whats_true() {
        assert_eq!(status_words(false, false, &[]), "MCP is off");
        assert_eq!(status_words(true, false, &[]), "MCP isn't running");
        assert_eq!(status_words(true, true, &[]), "No agent connected");
        assert_eq!(status_words(true, true, &["claude-code".to_string()]), "Claude Code connected");
        assert_eq!(status_words(true, true, &["codex-mcp-client".to_string()]), "Codex connected");
        assert_eq!(status_words(true, true, &["".to_string()]), "An agent connected");
        assert_eq!(status_words(true, true, &["a".to_string(), "b".to_string()]), "2 agents connected");
    }

    #[test]
    fn a_row_reads_what_a_click_will_do() {
        assert_eq!(connect_words(AgentTool::Claude, false), "Connect Claude Code");
        assert_eq!(connect_words(AgentTool::Codex, true), "Disconnect Codex");
    }
}
