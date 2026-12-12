//! `kioku serve`: the command table over HTTP for the web build and the e2e tests, in debug builds only.
//!
//! - `POST /invoke/<command>` calls a command of `commands.rs` with the JSON arguments Tauri's `invoke` sends,
//!   camelCase by the Rust argument names. It answers with the command's JSON result, or `{"error": KiokuError}`
//!   with a non-2xx status: 400 for arguments that don't fit, 404 for an unknown command, 500 for the command's own
//!   error.
//! - `GET /events` streams the events modules raise, such as an import's progress, as server-sent events.
//!   `?profile=<id>` names the browser's settings, whose changes go only to streams of the same profile. Events
//!   sent to every stream are numbered, `seq`; a stream's first message is the number sent before it opened, and each
//!   answer of `/invoke/` says in `X-Kioku-Events` how many had been sent by then, so the window can tell an event
//!   on its way from a call's answer, for the e2e tests' `whenIdle`.
//! - `GET /file/<path>` serves an image of an opened workspace, and `GET /file/<page>?src=<link>` the one a page
//!   links, like the app's `kioku-file:` protocol.
//!
//! The web build reaches it through Tauri's IPC mock, see `src/environment/host/bridge.ts`, so it runs the same
//! generated client as the app. It listens on 127.0.0.1 only. Browsers may call it only from the Vite dev origin:
//! requests with another `Origin`, or a `Host` other than this address, are refused, so a web page can't reach it
//! through DNS rebinding.

use super::commands;
use crate::common::KiokuError;
use crate::environment::configs::app;
use crate::environment::events;
use crate::modules::agents::{self, connect::ConnectResult};
use crate::modules::device_settings;
use crate::modules::device_settings::commands::{DeviceSettingChanged, SettingChange};
use crate::modules::workspace::{self, media, WorkspaceStart};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use tauri_specta::Event;
use tiny_http::{Header, Method, Request, Response, Server};

/// Runs the bridge until the process ends, see `cli::serve` for its arguments
pub fn serve(config: Config) -> Result<(), String> {
    let address = format!("127.0.0.1:{}", config.port);
    let server = Server::http(&address).map_err(|e| format!("Can't listen on {address}: {e}"))?;
    println!("Kioku bridge on http://{address}, for {}", config.origin);
    events::connect(broadcast);
    crate::modules::import::notion_api::secret::keep_in_memory();
    // Embeds in the browser build play YouTube through the same page as the app's
    crate::modules::link_previews::player::start(vec![config.origin.clone()]);
    let bridge = Arc::new(Bridge {
        routes: routes(&config),
        config,
    });
    for request in server.incoming_requests() {
        let bridge = bridge.clone();
        // Commands such as sync can take seconds, so one doesn't hold up the others
        std::thread::spawn(move || handle(request, &bridge));
    }
    return Ok(());
}

/// Where the bridge listens and whom it answers
pub struct Config {
    /// Its port on 127.0.0.1
    pub port: u16,
    /// The one origin browsers may call it from, Vite's dev server
    pub origin: String,
    /// What `launch_workspace` answers
    pub workspace: Option<String>,
}

impl Default for Config {
    fn default() -> Config {
        return Config {
            port: 1461,
            origin: "http://localhost:1460".to_string(),
            workspace: std::env::var("KIOKU_WORKSPACE").ok(),
        };
    }
}

struct Bridge {
    config: Config,
    routes: HashMap<String, Route>,
}

// MARK: - Routes

/// A command as the bridge calls it: its arguments' names as the window sends them, and the call
pub struct Route {
    name: String,
    args: Vec<String>,
    call: Call,
}

impl Route {
    pub fn new((function, call): (&specta::datatype::Function, Call)) -> Route {
        return Route {
            name: function.name().to_string(),
            args: function
                .args()
                .iter()
                .map(|(name, _)| camel_case(name))
                .collect(),
            call,
        };
    }

    #[cfg(test)]
    pub fn name(&self) -> &str {
        return &self.name;
    }
}

/// Calls a command with its arguments in order, each read by name from the JSON object the window sent
pub type Call = Box<dyn Fn(&[String], Map<String, Value>) -> Result<Value, Failure> + Send + Sync>;

pub enum Failure {
    /// The arguments don't fit the command
    Arguments(KiokuError),
    /// The command's own error
    Command(Value),
}

/// The bridge's call of a command function, whatever its number of arguments
pub fn call<Args>(command: impl Command<Args>) -> Call {
    return command.into_call();
}

pub trait Command<Args> {
    fn into_call(self) -> Call;
}

macro_rules! command_with {
    ($($arg:ident),*) => {
        impl<F, T, $($arg),*> Command<($($arg,)*)> for F
        where
            F: Fn($($arg),*) -> Result<T, KiokuError> + Send + Sync + 'static,
            T: Serialize,
            $($arg: DeserializeOwned,)*
        {
            // The arguments are named by their type parameters, and a command without any leaves `names` and
            // `args` unused
            #[allow(non_snake_case, unused_mut, unused_variables)]
            fn into_call(self) -> Call {
                return Box::new(move |names, mut args| {
                    let mut names = names.iter();
                    $(let $arg: $arg = argument(&mut args, names.next())?;)*
                    // A panic, a bug, answers as the app's handler does, see `commands::answer`
                    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self($($arg),*)));
                    return answer(result.unwrap_or_else(|_| Err(KiokuError::bug())));
                });
            }
        }
    };
}

command_with!();
command_with!(A1);
command_with!(A1, A2);
command_with!(A1, A2, A3);
command_with!(A1, A2, A3, A4);
command_with!(A1, A2, A3, A4, A5);
command_with!(A1, A2, A3, A4, A5, A6);
command_with!(A1, A2, A3, A4, A5, A6, A7);

/// One argument, `null` when the window left it out, as Tauri reads an `Option` it wasn't sent
fn argument<A: DeserializeOwned>(
    args: &mut Map<String, Value>,
    name: Option<&String>,
) -> Result<A, Failure> {
    let name = name.map(String::as_str).unwrap_or_default();
    let value = args.remove(name).unwrap_or(Value::Null);
    return serde_json::from_value(value)
        .map_err(|e| Failure::Arguments(KiokuError::invalid(format!("{name}: {e}"))));
}

/// A command's result as the bridge sends it. Like Tauri, the error goes to the window as it serializes, a
/// `KiokuError` with its kind and message, which `typedError` in `src/environment/host/errors.ts` throws.
fn answer<T: Serialize>(result: Result<T, KiokuError>) -> Result<Value, Failure> {
    let error = match result {
        Ok(value) => match serde_json::to_value(value) {
            Ok(value) => return Ok(value),
            Err(e) => KiokuError::from(e.to_string()),
        },
        Err(error) => error,
    };
    return Err(Failure::Command(to_json(&error)));
}

fn to_json(error: &KiokuError) -> Value {
    return serde_json::to_value(error)
        .unwrap_or_else(|_| json!({ "kind": "io", "message": error.message }));
}

/// The command table, with the commands the bridge answers its own way
fn routes(config: &Config) -> HashMap<String, Route> {
    let mut routes: HashMap<String, Route> = commands::routes()
        .into_iter()
        .map(|route| (route.name.clone(), route))
        .collect();
    let mut replace = |name: &str, call: Call| {
        let route = routes
            .get_mut(name)
            .expect("Replaces a command of the table");
        route.call = call;
    };
    // The folder comes from `serve`'s arguments, not from the process's first argument
    let folder = config.workspace.clone();
    replace(
        "launch_workspace",
        self::call(move || Ok::<_, KiokuError>(folder.clone())),
    );
    // Opens without remembering the folder for `kioku mcp`, so a test's workspace never becomes an agent's, but for
    // Home, which reads only workspaces opened on this device
    replace(
        "open_workspace",
        self::call(|path: String, start: Option<WorkspaceStart>| {
            let info = workspace::open(path, start.unwrap_or_default())?;
            workspace::remembered::remember(&app::state_dir(), &info.path);
            return Ok::<_, KiokuError>(info);
        }),
    );
    // The browser's own settings, see `settings_dir`
    replace(
        "device_settings",
        Box::new(|_, mut args| {
            let (_, dir) = settings_dir(&mut args)?;
            let settings = device_settings::load(&dir);
            return answer(Ok::<_, KiokuError>(settings));
        }),
    );
    replace(
        "set_device_setting",
        Box::new(|names, mut args| {
            let (profile, dir) = settings_dir(&mut args)?;
            let change: SettingChange = argument(&mut args, names.first())?;
            if !change.is_latest() {
                return answer(Ok::<_, KiokuError>(()));
            }
            let saved = device_settings::set(
                &dir,
                &change.key,
                change.scope.as_deref(),
                change.value.clone(),
            );
            if let Err(error) = saved {
                return answer(Err::<(), _>(KiokuError::from(error)));
            }
            if let Ok(payload) = serde_json::to_value(DeviceSettingChanged(change)) {
                send(DeviceSettingChanged::NAME, payload, Some(&profile));
            }
            return answer(Ok::<_, KiokuError>(()));
        }),
    );
    // A tour of the browser's own, beside its settings, so tests taking it side by side never share one
    replace(
        "tour_folder",
        Box::new(|_, mut args| {
            let (_, dir) = settings_dir(&mut args)?;
            // Opening makes the tour's folder, in a parent that must be there
            if let Err(error) = std::fs::create_dir_all(&dir) {
                return answer(Err::<String, _>(KiokuError::from(error.to_string())));
            }
            let folder = dir.join(workspace::commands::TOUR_FOLDER);
            return answer(Ok::<_, KiokuError>(folder.to_string_lossy().to_string()));
        }),
    );
    // Leaves Claude Code's settings alone and answers with the setup to copy
    replace(
        "connect_agent",
        self::call(|root_path: String, read_only: bool| {
            let setup = agents::commands::agent_setup(root_path, read_only)?;
            return Ok::<_, KiokuError>(ConnectResult::NotFound { setup });
        }),
    );
    return routes;
}

/// The folder of the settings a browser keeps through the bridge, by the `profile` the window sends with the call: one
/// per browser profile, so each e2e test, a browser context of its own, starts from the defaults and never sees
/// another's changes. They live in a folder of this run, under `KIOKU_STATE_DIR`, or in a temporary one, never with
/// the app's.
fn settings_dir(args: &mut Map<String, Value>) -> Result<(String, PathBuf), Failure> {
    let profile = args
        .remove("profile")
        .and_then(|profile| profile.as_str().map(str::to_string))
        .filter(|profile| {
            (1..=64).contains(&profile.len())
                && profile
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-')
        })
        .ok_or_else(|| Failure::Arguments(KiokuError::invalid("profile: letters, digits and -")))?;
    static ROOT: OnceLock<PathBuf> = OnceLock::new();
    let root = ROOT.get_or_init(|| {
        let state = std::env::var("KIOKU_STATE_DIR")
            .ok()
            .filter(|dir| !dir.trim().is_empty());
        if let Some(state) = state.filter(|_| !cfg!(test)) {
            return PathBuf::from(state).join("browser-settings");
        }
        return tempfile::Builder::new()
            .prefix("kioku-serve-settings-")
            .tempdir()
            .map(|dir| dir.keep())
            .unwrap_or_else(|_| std::env::temp_dir().join("kioku-serve-settings"));
    });
    let dir = root.join(&profile);
    return Ok((profile, dir));
}

fn invoke(bridge: &Bridge, command: &str, body: &str) -> Result<Value, (u16, Value)> {
    let Some(route) = bridge.routes.get(command) else {
        let error = KiokuError::not_found(format!("Unknown command {command}"));
        return Err((404, to_json(&error)));
    };
    let args = if body.trim().is_empty() {
        Map::new()
    } else {
        serde_json::from_str(body)
            .map_err(|e| (400, to_json(&KiokuError::invalid(e.to_string()))))?
    };
    return (route.call)(&route.args, args).map_err(|failure| match failure {
        Failure::Arguments(error) => (400, to_json(&error)),
        Failure::Command(error) => (500, error),
    });
}

/// `root_path` → `rootPath`, as Tauri and the generated bindings name arguments
fn camel_case(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut upper = false;
    for c in name.chars() {
        if c == '_' {
            upper = !out.is_empty();
        } else if upper {
            out.extend(c.to_uppercase());
            upper = false;
        } else {
            out.push(c);
        }
    }
    return out;
}

// MARK: - Events

/// An open `/events` stream and the settings profile it named; a closed one is dropped at the next event
struct Stream {
    sender: Sender<String>,
    profile: Option<String>,
}

static STREAMS: Mutex<Vec<Stream>> = Mutex::new(Vec::new());
// How many events went to every stream, each one's `seq`; counted under `STREAMS`'s lock, in the order they're sent
static SENT: AtomicU64 = AtomicU64::new(0);

fn broadcast(name: &str, payload: Value) {
    send(name, payload, None);
}

/// Sends an event to every stream, or with `profile` only to the streams of that settings profile
fn send(name: &str, payload: Value, profile: Option<&str>) {
    if let Ok(mut streams) = STREAMS.lock() {
        // An event of one profile isn't numbered, since the other streams never see it
        let seq = if profile.is_none() {
            SENT.fetch_add(1, Ordering::SeqCst) + 1
        } else {
            SENT.load(Ordering::SeqCst)
        };
        let message = format!(
            "data: {}\n\n",
            json!({ "event": name, "payload": payload, "seq": seq })
        );
        streams.retain(|stream| {
            let is_for = profile.is_none_or(|p| stream.profile.as_deref() == Some(p));
            return !is_for || stream.sender.send(message.clone()).is_ok();
        });
    }
}

/// Holds the request's connection open and writes each event to it until the browser goes away
fn stream_events(request: Request, config: &Config, profile: Option<String>) {
    let (sender, receiver) = channel();
    if let Ok(mut streams) = STREAMS.lock() {
        let seq = SENT.load(Ordering::SeqCst);
        let _ = sender.send(format!("data: {}\n\n", json!({ "seq": seq })));
        streams.push(Stream { sender, profile });
    }
    let mut writer = request.into_writer();
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\n\
         Access-Control-Allow-Origin: {}\r\nVary: Origin\r\n\r\n",
        config.origin
    );
    if writer
        .write_all(head.as_bytes())
        .and_then(|_| writer.flush())
        .is_err()
    {
        return;
    }
    for message in receiver {
        if writer
            .write_all(message.as_bytes())
            .and_then(|_| writer.flush())
            .is_err()
        {
            return;
        }
    }
}

// MARK: - HTTP

fn handle(mut request: Request, bridge: &Bridge) {
    let config = &bridge.config;
    let origin = header(&request, "Origin");
    let host = header(&request, "Host");
    let hosts = [
        format!("127.0.0.1:{}", config.port),
        format!("localhost:{}", config.port),
    ];
    let is_known_host = host.as_ref().is_some_and(|h| hosts.contains(h));
    // Requests without an Origin come from local tools, such as the e2e tests, not from web pages
    let is_allowed_origin = origin.as_ref().is_none_or(|o| *o == config.origin);
    if !is_known_host || !is_allowed_origin {
        respond(request, 403, &json!({ "error": "Not allowed" }), config);
        return;
    }

    let url = request.url().to_string();
    match (request.method(), url.strip_prefix("/invoke/")) {
        (Method::Options, Some(_)) => {
            let response = with_cors(Response::empty(204), config);
            let _ = request.respond(response);
        }
        (Method::Post, Some(command)) => {
            let command = command.to_string();
            let mut body = String::new();
            if let Err(e) = request.as_reader().read_to_string(&mut body) {
                let error = to_json(&KiokuError::invalid(e.to_string()));
                respond(request, 400, &json!({ "error": error }), config);
                return;
            }
            let (status, value) = match invoke(bridge, &command, &body) {
                Ok(value) => (200, value),
                Err((status, error)) => (status, json!({ "error": error })),
            };
            // Read after the command, so it counts every event the command sent
            let sent = SENT.load(Ordering::SeqCst).to_string();
            let response = Response::from_string(value.to_string())
                .with_status_code(status)
                .with_header(make_header("Content-Type", "application/json"))
                .with_header(make_header("X-Kioku-Events", &sent));
            let _ = request.respond(with_cors(response, config));
        }
        (Method::Get, None) if url == "/" => respond(request, 200, &json!("Kioku bridge"), config),
        (Method::Get, None) if url == "/events" || url.starts_with("/events?") => {
            let profile = url
                .split_once('?')
                .and_then(|(_, query)| query.split('&').find_map(|p| p.strip_prefix("profile=")))
                .map(str::to_string);
            stream_events(request, config, profile);
        }
        // Media in pages, like the app's `kioku-file:` protocol
        (Method::Get, None) if url.starts_with("/file/") => {
            let encoded = &url["/file/".len()..];
            let answer = media::answer_encoded(encoded, header(&request, "Range").as_deref());
            if answer.status == 404 {
                let message = String::from_utf8_lossy(&answer.body).to_string();
                respond(request, 404, &json!({ "error": message }), config);
                return;
            }
            let mut response = Response::from_data(answer.body).with_status_code(answer.status);
            for (name, value) in answer.headers {
                response = response.with_header(make_header(name, &value));
            }
            let _ = request.respond(response);
        }
        _ => respond(request, 404, &json!({ "error": "Not found" }), config),
    }
}

fn header(request: &Request, name: &'static str) -> Option<String> {
    return request
        .headers()
        .iter()
        .find(|h| h.field.equiv(name))
        .map(|h| h.value.as_str().to_string());
}

fn respond(request: Request, status: u16, value: &Value, config: &Config) {
    let response = Response::from_string(value.to_string())
        .with_status_code(status)
        .with_header(make_header("Content-Type", "application/json"));
    // The client may have gone away, and there's no one else to tell
    let _ = request.respond(with_cors(response, config));
}

fn with_cors<R: Read>(response: Response<R>, config: &Config) -> Response<R> {
    return response
        .with_header(make_header("Access-Control-Allow-Origin", &config.origin))
        .with_header(make_header("Access-Control-Allow-Methods", "POST"))
        .with_header(make_header("Access-Control-Allow-Headers", "Content-Type"))
        .with_header(make_header(
            "Access-Control-Expose-Headers",
            "X-Kioku-Events",
        ))
        .with_header(make_header("Vary", "Origin"));
}

fn make_header(name: &str, value: &str) -> Header {
    return Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("Valid header");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calls_the_command_table_by_name_with_camel_case_arguments() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        let config = Config {
            workspace: Some("/tmp/launch".to_string()),
            ..Config::default()
        };
        let bridge = Bridge {
            routes: routes(&config),
            config,
        };
        let call = |command: &str, args: Value| invoke(&bridge, command, &args.to_string());
        let info = call("open_workspace", json!({ "path": root })).unwrap();
        assert_eq!(info["isNew"], json!(true));
        let write = json!({ "rootPath": root, "path": "Note.md", "content": "Hi\n" });
        assert_eq!(call("write_text", write), Ok(json!("written")));
        let read = json!({ "rootPath": root, "path": "Note.md" });
        assert_eq!(call("read_text", read), Ok(json!("Hi\n")));
        let changes = call("changes", json!({ "rootPath": root })).unwrap();
        assert_eq!(changes[0]["agents"], json!([]));
        let missing = json!({ "rootPath": root, "path": "Missing.md" });
        let (status, error) = call("read_text", missing).unwrap_err();
        assert_eq!(status, 500);
        assert_eq!(error["kind"], json!("notFound"));
        assert!(error["message"].is_string());

        assert_eq!(
            call("launch_workspace", json!({})),
            Ok(json!("/tmp/launch"))
        );
        let connect = call(
            "connect_agent",
            json!({ "rootPath": root, "readOnly": false }),
        )
        .unwrap();
        assert_eq!(connect["kind"], json!("notFound"));

        // Each browser profile has settings of its own
        let change = json!({ "key": "theme", "value": "dark", "source": "w", "serial": 2 });
        let set = json!({ "profile": "a-1", "change": change });
        assert_eq!(call("set_device_setting", set), Ok(Value::Null));
        let a = call("device_settings", json!({ "profile": "a-1" })).unwrap();
        assert_eq!(a, json!({ "theme": "dark" }));
        // An earlier change that arrives late is dropped
        let late = json!({ "key": "theme", "value": "light", "source": "w", "serial": 1 });
        call(
            "set_device_setting",
            json!({ "profile": "a-1", "change": late }),
        )
        .unwrap();
        let a = call("device_settings", json!({ "profile": "a-1" })).unwrap();
        assert_eq!(a, json!({ "theme": "dark" }));
        let b = call("device_settings", json!({ "profile": "b-2" })).unwrap();
        assert_eq!(b, json!({}));
        let escape = json!({ "profile": "../app" });
        assert_eq!(call("device_settings", escape).unwrap_err().0, 400);

        assert_eq!(invoke(&bridge, "nope", "").unwrap_err().0, 404);
        assert_eq!(invoke(&bridge, "read_text", "{}").unwrap_err().0, 400);
    }

    #[test]
    fn names_arguments_like_tauri() {
        assert_eq!(camel_case("root_path"), "rootPath");
        assert_eq!(camel_case("source_path"), "sourcePath");
        assert_eq!(camel_case("path"), "path");
    }
}
