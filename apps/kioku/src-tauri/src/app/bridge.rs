//! `kioku serve`: the command table over HTTP for the web build and the e2e tests, in debug builds only.
//!
//! - `POST /invoke/<command>` calls a command of `commands.rs` with the JSON arguments Tauri's `invoke` sends,
//!   camelCase by the Rust argument names. It answers with the command's JSON result, or `{"error": KiokuError}`
//!   with a non-2xx status: 400 for arguments that don't fit, 404 for an unknown command, 500 for the command's own
//!   error.
//! - `GET /events` streams the events modules raise, such as an import's progress, as server-sent events.
//! - `GET /file/<path>` serves an image of an opened workspace, like the app's `kioku-file:` protocol.
//!
//! The web build reaches it through Tauri's IPC mock, see `src/environment/host/bridge.ts`, so it runs the same
//! generated client as the app. It listens on 127.0.0.1 only. Browsers may call it only from the Vite dev origin:
//! requests with another `Origin`, or a `Host` other than this address, are refused, so a web page can't reach it
//! through DNS rebinding.

use super::commands;
use crate::common::KiokuError;
use crate::environment::events;
use crate::modules::agents::{self, connect::ConnectResult};
use crate::modules::workspace::{self, media};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use tiny_http::{Header, Method, Request, Response, Server};

const DEFAULT_PORT: u16 = 1461;
const DEFAULT_ORIGIN: &str = "http://localhost:1460";

/// Runs the bridge until the process ends. Usage: `kioku serve [--port 1461] [--origin <url>] [folder]`.
/// The folder, or `KIOKU_WORKSPACE`, is what `launch_workspace` answers.
pub fn serve(args: &[String]) -> Result<(), String> {
    let config = Config::parse(args)?;
    let address = format!("127.0.0.1:{}", config.port);
    let server = Server::http(&address).map_err(|e| format!("Can't listen on {address}: {e}"))?;
    println!("Kioku bridge on http://{address}, for {}", config.origin);
    events::connect(|name, payload| broadcast(name, payload));
    // Embeds in the browser build play YouTube through the same page as the app's
    crate::modules::links::player::start(vec![config.origin.clone()]);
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

struct Config {
    port: u16,
    origin: String,
    workspace: Option<String>,
}

impl Config {
    fn parse(args: &[String]) -> Result<Config, String> {
        let mut config = Config {
            port: DEFAULT_PORT,
            origin: DEFAULT_ORIGIN.to_string(),
            workspace: std::env::var("KIOKU_WORKSPACE").ok(),
        };
        let mut args = args.iter();
        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--port" => {
                    let value = args.next().ok_or("--port needs a number")?;
                    config.port = value
                        .parse()
                        .map_err(|_| format!("{value} is not a port"))?;
                }
                "--origin" => {
                    config.origin = args.next().ok_or("--origin needs a URL")?.clone();
                }
                other if other.starts_with('-') => return Err(format!("Unknown option {other}")),
                folder => config.workspace = Some(folder.to_string()),
            }
        }
        return Ok(config);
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
            #[allow(non_snake_case, unused_mut, unused_variables)]
            fn into_call(self) -> Call {
                return Box::new(move |names, mut args| {
                    let mut names = names.iter();
                    $(let $arg: $arg = argument(&mut args, names.next())?;)*
                    return answer(self($($arg),*));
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
    // Opens without remembering the folder for `kioku mcp`, so a test's workspace never becomes an agent's
    replace("open_workspace", self::call(workspace::open));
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

// Open `/events` streams; a closed one is dropped at the next event
static STREAMS: Mutex<Vec<Sender<String>>> = Mutex::new(Vec::new());

fn broadcast(name: &str, payload: Value) {
    let message = format!("data: {}\n\n", json!({ "event": name, "payload": payload }));
    if let Ok(mut streams) = STREAMS.lock() {
        streams.retain(|stream| stream.send(message.clone()).is_ok());
    }
}

/// Holds the request's connection open and writes each event to it until the browser goes away
fn stream_events(request: Request, config: &Config) {
    let (sender, receiver) = channel();
    if let Ok(mut streams) = STREAMS.lock() {
        streams.push(sender);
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
            match invoke(bridge, &command, &body) {
                Ok(value) => respond(request, 200, &value, config),
                Err((status, error)) => {
                    respond(request, status, &json!({ "error": error }), config)
                }
            }
        }
        (Method::Get, None) if url == "/" => respond(request, 200, &json!("Kioku bridge"), config),
        (Method::Get, None) if url == "/events" => stream_events(request, config),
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
        .with_header(make_header("Vary", "Origin"));
}

fn make_header(name: &str, value: &str) -> Header {
    return Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("Valid header");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_port_origin_and_folder() {
        let args = [
            "--port",
            "1463",
            "--origin",
            "http://localhost:1462",
            "/tmp/notes",
        ]
        .map(String::from);
        let config = Config::parse(&args).unwrap();
        assert_eq!(config.port, 1463);
        assert_eq!(config.origin, "http://localhost:1462");
        assert_eq!(config.workspace.as_deref(), Some("/tmp/notes"));
    }

    #[test]
    fn calls_the_command_table_by_name_with_camel_case_arguments() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        let config = Config::parse(&["/tmp/launch".to_string()]).unwrap();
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
        assert_eq!(changes[0]["origin"], json!("you"));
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
