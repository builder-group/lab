//! The app's end of the socket. A connection thread emits a tool call to the front end and waits for `mcp_respond`.

use super::agent_menu;
use super::socket::{self, WireRequest, WireResponse};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::AppHandle;
use tauri_specta::Event;

/// An app showing a dialog never answers
const TOOL_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_CLIENT_NAME: usize = 64;

/// A tool call for the front end to run. Answered with `mcp_respond`.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct McpRequestEvent {
    pub request_id: u32,
    pub tool: String,
    /// JSON of the tool's arguments
    pub arguments_json: String,
    /// What the agent calls itself
    pub client: Option<String>,
}

/// The front end's answer
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontEndReply {
    pub content: Vec<Value>,
    #[serde(default)]
    pub is_error: bool,
}

/// Which agents are connected changed. `clients` holds what each calls itself, one per connection.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct McpClientsEvent {
    pub clients: Vec<String>,
}

/// Something the Agent menu has to say, as native menus have nowhere to say it
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct McpNoticeEvent {
    pub text: String,
    pub is_error: bool,
}

#[derive(Default)]
pub struct McpState {
    shared: Arc<Shared>,
}

/// The stdio processes holding a presence connection, by session. Sorted, so the names read the same every time.
#[derive(Default)]
struct ConnectedClients {
    sessions: BTreeMap<String, (String, Option<UnixStream>)>,
}

impl ConnectedClients {
    fn join(&mut self, session: String, client: Option<String>, stream: Option<UnixStream>) {
        let name: String = client.unwrap_or_default().chars().take(MAX_CLIENT_NAME).collect();
        self.sessions.insert(session, (name, stream));
    }

    fn leave(&mut self, session: &str) {
        self.sessions.remove(session);
    }

    fn names(&self) -> Vec<String> {
        return self.sessions.values().map(|(name, _)| name.clone()).collect();
    }

    /// Hangs up on everyone, so each stdio process finds the socket gone and tries again until it's back
    fn hang_up(&mut self) {
        for (_, stream) in self.sessions.values() {
            if let Some(stream) = stream {
                let _ = stream.shutdown(Shutdown::Both);
            }
        }
        self.sessions.clear();
    }
}

#[derive(Default)]
struct Shared {
    is_serving: AtomicBool,
    is_front_end_ready: AtomicBool,
    next_request: AtomicU32,
    pending: Mutex<HashMap<u32, Sender<FrontEndReply>>>,
    clients: Mutex<ConnectedClients>,
}

impl Shared {
    fn client_names(&self) -> Vec<String> {
        return self.clients.lock().map(|clients| clients.names()).unwrap_or_default();
    }

    fn announce_clients(&self, app: &AppHandle) {
        let _ = McpClientsEvent { clients: self.client_names() }.emit(app);
        agent_menu::refresh(app);
    }
}

impl McpState {
    pub fn set_front_end_ready(&self) {
        self.shared.is_front_end_ready.store(true, Ordering::SeqCst);
    }

    pub fn is_serving(&self) -> bool {
        return self.shared.is_serving.load(Ordering::SeqCst);
    }

    pub fn client_names(&self) -> Vec<String> {
        return self.shared.client_names();
    }

    /// Hands the front end's answer to the connection waiting for it
    pub fn respond(&self, request_id: u32, reply: FrontEndReply) {
        let sender = self.shared.pending.lock().ok().and_then(|mut pending| pending.remove(&request_id));
        if let Some(sender) = sender {
            let _ = sender.send(reply);
        }
    }

    /// Starts the socket, or leaves it when it already runs. Fails when another window owns it.
    pub fn start(&self, app: &AppHandle) -> Result<(), String> {
        if self.is_serving() {
            return Ok(());
        }
        let path = socket::socket_path();
        let listener = socket::bind(&path).map_err(|error| error.to_string())?;
        self.shared.is_serving.store(true, Ordering::SeqCst);
        let shared = self.shared.clone();
        let app = app.clone();
        thread::spawn(move || {
            for stream in listener.incoming() {
                if !shared.is_serving.load(Ordering::SeqCst) {
                    break;
                }
                let Ok(stream) = stream else {
                    continue;
                };
                let shared = shared.clone();
                let app = app.clone();
                thread::spawn(move || serve(stream, &shared, &app));
            }
        });
        return Ok(());
    }

    pub fn stop(&self) {
        if !self.shared.is_serving.swap(false, Ordering::SeqCst) {
            return;
        }
        let path = socket::socket_path();
        // Wakes the accept loop so it sees the flag and drops the listener
        let _ = UnixStream::connect(&path);
        let _ = fs::remove_file(&path);
        if let Ok(mut clients) = self.shared.clients.lock() {
            clients.hang_up();
        }
    }
}

fn serve(stream: UnixStream, shared: &Shared, app: &AppHandle) {
    let peer = stream.try_clone().ok();
    let mut held = None;
    let _ = socket::serve_connection(stream, |request| {
        if request.tool != socket::PRESENCE_TOOL {
            return handle_request(app, shared, &request);
        }
        held = Some(request.session.clone());
        if let Ok(mut clients) = shared.clients.lock() {
            clients.join(request.session, request.client, peer.as_ref().and_then(|stream| stream.try_clone().ok()));
        }
        shared.announce_clients(app);
        return WireResponse { id: request.id, content: vec![], is_error: false };
    });
    if let Some(session) = held {
        if let Ok(mut clients) = shared.clients.lock() {
            clients.leave(&session);
        }
        shared.announce_clients(app);
    }
}

fn handle_request(app: &AppHandle, shared: &Shared, request: &WireRequest) -> WireResponse {
    let reply = ask_front_end(app, shared, request);
    return WireResponse {
        id: request.id,
        content: reply.content,
        is_error: reply.is_error,
    };
}

fn ask_front_end(app: &AppHandle, shared: &Shared, request: &WireRequest) -> FrontEndReply {
    if !shared.is_serving.load(Ordering::SeqCst) {
        return text_reply("MCP is off. Turn on Enable MCP in Yadori's Agent menu, then try again.");
    }
    if !shared.is_front_end_ready.load(Ordering::SeqCst) {
        return text_reply("Yadori is still starting. Try again in a moment.");
    }
    let request_id = shared.next_request.fetch_add(1, Ordering::SeqCst);
    let (sender, receiver) = mpsc::channel();
    if let Ok(mut pending) = shared.pending.lock() {
        pending.insert(request_id, sender);
    }
    let event = McpRequestEvent {
        request_id,
        tool: request.tool.clone(),
        arguments_json: request.arguments.to_string(),
        client: request.client.clone(),
    };
    if let Err(error) = event.emit(app) {
        return text_reply(format!("Yadori couldn't take the call: {error}"));
    }
    let answer = receiver.recv_timeout(TOOL_TIMEOUT);
    if let Ok(mut pending) = shared.pending.lock() {
        pending.remove(&request_id);
    }
    return answer.unwrap_or_else(|_| text_reply("Yadori didn't answer in time. It may be waiting for the person, such as on a dialog."));
}

fn text_reply(message: impl Into<String>) -> FrontEndReply {
    return FrontEndReply {
        content: vec![json!({ "type": "text", "text": message.into() })],
        is_error: true,
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_who_is_connected_by_session() {
        let mut clients = ConnectedClients::default();
        assert!(clients.names().is_empty());
        clients.join("b".to_string(), Some("codex".to_string()), None);
        clients.join("a".to_string(), Some("claude-code".to_string()), None);
        clients.join("c".to_string(), None, None);
        assert_eq!(clients.names(), ["claude-code", "codex", ""]);
        clients.leave("a");
        clients.leave("gone");
        assert_eq!(clients.names(), ["codex", ""]);
        clients.hang_up();
        assert!(clients.names().is_empty());
    }

    #[test]
    fn a_long_client_name_is_cut() {
        let mut clients = ConnectedClients::default();
        clients.join("a".to_string(), Some("x".repeat(500)), None);
        assert_eq!(clients.names()[0].len(), MAX_CLIENT_NAME);
    }
}
