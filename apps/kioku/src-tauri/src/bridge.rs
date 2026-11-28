//! `kioku serve`: the app's commands over HTTP for the web build and the e2e tests, in debug builds only.
//!
//! `POST /invoke/<command>` takes the same camelCase JSON arguments as Tauri's `invoke` and answers with
//! the command's JSON result, or `{"error": "…"}` with a non-2xx status. It listens on 127.0.0.1 only.
//! Browsers may call it only from the Vite dev origin: requests with another `Origin`, or a `Host`
//! other than this address, are refused, so a web page can't reach it through DNS rebinding.

use crate::commands;
use serde_json::{json, Value};
use std::io::Read;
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
    let config = std::sync::Arc::new(config);
    for request in server.incoming_requests() {
        let config = config.clone();
        // Commands such as sync can take seconds, so one doesn't hold up the others
        std::thread::spawn(move || handle(request, &config));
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

fn handle(mut request: Request, config: &Config) {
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
                respond(request, 400, &json!({ "error": e.to_string() }), config);
                return;
            }
            match invoke(&command, &body, config) {
                Ok(value) => respond(request, 200, &value, config),
                Err((status, message)) => {
                    respond(request, status, &json!({ "error": message }), config)
                }
            }
        }
        (Method::Get, None) if url == "/" => respond(request, 200, &json!("Kioku bridge"), config),
        // Images in pages, like the app's `kioku-file:` protocol
        (Method::Get, None) if url.starts_with("/file/") => {
            let encoded = &url["/file/".len()..];
            let file = percent_encoding::percent_decode_str(encoded).decode_utf8_lossy();
            match commands::media_file(&file) {
                Ok((bytes, kind)) => {
                    let response = Response::from_data(bytes)
                        .with_header(make_header("Content-Type", kind))
                        .with_header(make_header(
                            "Content-Security-Policy",
                            "default-src 'none'; style-src 'unsafe-inline'",
                        ));
                    let _ = request.respond(response);
                }
                Err(message) => respond(request, 404, &json!({ "error": message }), config),
            }
        }
        _ => respond(request, 404, &json!({ "error": "Not found" }), config),
    }
}

/// Calls one command with its JSON arguments, mirroring `generate_handler!` in `lib.rs`
fn invoke(command: &str, body: &str, config: &Config) -> Result<Value, (u16, String)> {
    let args: Value = if body.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(body).map_err(|e| (400, e.to_string()))?
    };
    // Note: arguments are named like the `ipc` wrappers in `commands.rs`, which Tauri turns into camelCase
    macro_rules! route {
        ($( $name:ident ( $( $arg:ident : $ty:ty ),* $(,)? ) ),* $(,)?) => {
            match command {
                // The folder comes from `serve`'s arguments here, not from the process's first argument
                "launch_workspace" => Ok(json!(config.workspace)),
                // Without a window to report progress to
                "import_notion" => {
                    #[derive(serde::Deserialize)]
                    #[serde(rename_all = "camelCase")]
                    struct Args { root_path: String, source_path: String }
                    let Args { root_path, source_path } =
                        serde_json::from_value(args).map_err(|e| (400, e.to_string()))?;
                    let result = commands::import_notion(root_path, source_path, &|_| {})
                        .map_err(|e| (500, e))?;
                    serde_json::to_value(result).map_err(|e| (500, e.to_string()))
                }
                $(
                    stringify!($name) => {
                        #[derive(serde::Deserialize)]
                        #[serde(rename_all = "camelCase")]
                        struct Args { $( $arg: $ty ),* }
                        let Args { $( $arg ),* } =
                            serde_json::from_value(args).map_err(|e| (400, e.to_string()))?;
                        let result = commands::$name($( $arg ),*).map_err(|e| (500, e))?;
                        serde_json::to_value(result).map_err(|e| (500, e.to_string()))
                    }
                )*
                _ => Err((404, format!("Unknown command {command}"))),
            }
        };
    }
    return route!(
        open_workspace(path: String),
        list_files(root_path: String),
        read_text(root_path: String, path: String),
        write_text(root_path: String, path: String, content: String),
        remove_path(root_path: String, path: String),
        rename_path(root_path: String, from: String, to: String),
        changes(root_path: String),
        keep_changes(root_path: String, changes: Vec<commands::ReviewedChange>),
        undo_change(root_path: String, path: String),
        revert_change(root_path: String, path: String),
        read_blob(root_path: String, spec: String),
        save_version(root_path: String, paths: Vec<String>, message: String),
        make_version(root_path: String, name: Option<String>, is_own_only: bool),
        version_message(root_path: String),
        branches(root_path: String),
        switch_branch(root_path: String, branch: String),
        versions(root_path: String, path: Option<String>),
        sync_status(root_path: String),
        set_remote(root_path: String, url: String),
        sync(root_path: String),
        query_rows(root_path: String, query: crate::index::RowQuery),
        search(root_path: String, text: String, limit: u32),
        page_icons(root_path: String),
        last_edit(root_path: String, path: String),
        block_edit(root_path: String, path: String, text: String, from: usize, to: usize),
        // The browser can't hand over a path, so it sends the file's bytes
        add_file(root_path: String, folder: String, name: String, bytes: Vec<u8>),
        suggestions(root_path: String),
        keep_suggestion(root_path: String, set: String, path: String),
        keep_suggestion_on_top(root_path: String, set: String, path: String),
        undo_suggestion(root_path: String, set: String, path: String),
        keep_suggestion_part(root_path: String, set: String, path: String, text: String),
        undo_suggestion_part(root_path: String, set: String, path: String, text: String),
        agent_setup(root_path: String),
        link_row(
            root_path: String,
            folder: String,
            path: String,
            property: String,
            target: String,
            linked: bool,
        ),
    );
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
    fn invokes_commands_with_camel_case_arguments() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        let config = Config::parse(&[]).unwrap();
        let call = |command: &str, args: Value| invoke(command, &args.to_string(), &config);
        let info = call("open_workspace", json!({ "path": root })).unwrap();
        assert_eq!(info["isNew"], json!(true));
        let write = json!({ "rootPath": root, "path": "Note.md", "content": "Hi\n" });
        assert_eq!(call("write_text", write), Ok(Value::Null));
        let read = json!({ "rootPath": root, "path": "Note.md" });
        assert_eq!(call("read_text", read), Ok(json!("Hi\n")));
        let changes = call("changes", json!({ "rootPath": root })).unwrap();
        assert_eq!(changes[0]["origin"], json!("you"));
        assert_eq!(invoke("nope", "", &config).unwrap_err().0, 404);
        assert_eq!(invoke("read_text", "{}", &config).unwrap_err().0, 400);
    }
}
