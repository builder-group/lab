//! The app's end of the socket. A connection thread emits a tool call to the front end and waits for `mcp_respond`.

use super::agent_menu;
use crate::modules::project::access::FileAccess;
use super::socket::{self, WireRequest, WireResponse};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_specta::Event;

/// How long a call waits for its turn. An app showing a dialog never answers.
const TURN_TIMEOUT: Duration = Duration::from_secs(60);
/// How long a call that has started gets to finish, as one can be waiting on the person
const RUNNING_TIMEOUT: Duration = Duration::from_secs(300);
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

/// Calls the front end hasn't answered. Taking one back and starting one can't both succeed, so a call that said it was
/// cancelled never runs after all.
#[derive(Default)]
struct PendingCalls {
    calls: Mutex<HashMap<u32, PendingCall>>,
}

struct PendingCall {
    sender: Sender<FrontEndReply>,
    is_started: bool,
}

impl PendingCalls {
    fn add(&self, request_id: u32, sender: Sender<FrontEndReply>) {
        if let Ok(mut calls) = self.calls.lock() {
            calls.insert(request_id, PendingCall { sender, is_started: false });
        }
    }

    /// The front end's turn has come to run it. False when it was already given up on, and it must not run.
    fn begin(&self, request_id: u32) -> bool {
        return self.calls.lock().is_ok_and(|mut calls| calls.get_mut(&request_id).map(|call| call.is_started = true).is_some());
    }

    fn respond(&self, request_id: u32, reply: FrontEndReply) {
        let call = self.calls.lock().ok().and_then(|mut calls| calls.remove(&request_id));
        if let Some(call) = call {
            let _ = call.sender.send(reply);
        }
    }

    /// Takes a call that hasn't started back. False when it has, so it may still change the project.
    fn cancel_unless_started(&self, request_id: u32) -> bool {
        let Ok(mut calls) = self.calls.lock() else {
            return false;
        };
        if calls.get(&request_id).is_some_and(|call| call.is_started) {
            return false;
        }
        calls.remove(&request_id);
        return true;
    }

    fn forget(&self, request_id: u32) {
        if let Ok(mut calls) = self.calls.lock() {
            calls.remove(&request_id);
        }
    }

    /// Waits for the answer and says plainly what became of the call when none comes, so an agent knows whether to try again
    fn wait(&self, request_id: u32, receiver: &Receiver<FrontEndReply>, turn: Duration, running: Duration) -> FrontEndReply {
        if let Ok(reply) = receiver.recv_timeout(turn) {
            return reply;
        }
        if self.cancel_unless_started(request_id) {
            // It may have answered in the moment before it was taken back
            return receiver.try_recv().unwrap_or_else(|_| text_reply("Yadori didn't get to this call in time, so it was cancelled and nothing changed. It may be waiting for the person, such as on a dialog. It's safe to try again."));
        }
        let answer = receiver.recv_timeout(running);
        self.forget(request_id);
        return answer.unwrap_or_else(|_| text_reply("This call started and hasn't finished, so it may still change the project. Look with get_state before trying again."));
    }
}

#[derive(Default)]
struct Shared {
    is_serving: AtomicBool,
    is_front_end_ready: AtomicBool,
    next_request: AtomicU32,
    pending: PendingCalls,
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
        self.shared.pending.respond(request_id, reply);
    }

    /// The front end is about to run this call. False when it was already cancelled.
    pub fn begin(&self, request_id: u32) -> bool {
        return self.shared.pending.begin(request_id);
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
    if request.tool == "run_command" {
        app.state::<FileAccess>().grant_named_in(&request.arguments);
    }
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
    shared.pending.add(request_id, sender);
    let event = McpRequestEvent {
        request_id,
        tool: request.tool.clone(),
        arguments_json: request.arguments.to_string(),
        client: request.client.clone(),
    };
    if let Err(error) = event.emit(app) {
        shared.pending.forget(request_id);
        return text_reply(format!("Yadori couldn't take the call: {error}"));
    }
    return shared.pending.wait(request_id, &receiver, TURN_TIMEOUT, RUNNING_TIMEOUT);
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

    fn answer() -> FrontEndReply {
        return FrontEndReply { content: vec![json!({ "type": "text", "text": "done" })], is_error: false };
    }

    fn text_of(reply: &FrontEndReply) -> String {
        return reply.content[0]["text"].as_str().unwrap_or_default().to_string();
    }

    const SHORT: Duration = Duration::from_millis(20);

    #[test]
    fn a_call_whose_turn_never_came_is_cancelled_and_then_cant_start() {
        let pending = PendingCalls::default();
        let (sender, receiver) = mpsc::channel();
        pending.add(1, sender);
        let reply = pending.wait(1, &receiver, SHORT, SHORT);
        assert!(reply.is_error);
        assert!(text_of(&reply).contains("cancelled and nothing changed"));
        assert!(!pending.begin(1));
    }

    #[test]
    fn a_call_that_started_is_waited_for_and_its_real_answer_comes_back() {
        let pending = std::sync::Arc::new(PendingCalls::default());
        let (sender, receiver) = mpsc::channel();
        pending.add(1, sender);
        assert!(pending.begin(1));
        let late = pending.clone();
        let thread = thread::spawn(move || {
            thread::sleep(SHORT * 3);
            late.respond(1, answer());
        });
        let reply = pending.wait(1, &receiver, SHORT, Duration::from_secs(5));
        thread.join().unwrap();
        assert!(!reply.is_error);
        assert_eq!(text_of(&reply), "done");
    }

    #[test]
    fn a_call_still_running_past_every_wait_says_it_may_yet_change_the_project() {
        let pending = PendingCalls::default();
        let (sender, receiver) = mpsc::channel();
        pending.add(1, sender);
        assert!(pending.begin(1));
        let reply = pending.wait(1, &receiver, SHORT, SHORT);
        assert!(reply.is_error);
        assert!(text_of(&reply).contains("may still change the project"));
        assert!(!text_of(&reply).contains("safe to try again"));
    }

    #[test]
    fn a_long_client_name_is_cut() {
        let mut clients = ConnectedClients::default();
        clients.join("a".to_string(), Some("x".repeat(500)), None);
        assert_eq!(clients.names()[0].len(), MAX_CLIENT_NAME);
    }
}
