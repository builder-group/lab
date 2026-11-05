//! `yadori mcp`: serves MCP on stdin and stdout. Stdout carries only the protocol. Guides, the Catalog and adding a part
//! run right here and need no window; everything else reaches the open app over the socket.

use super::guides;
use super::protocol::{McpServer, ToolReply, ToolRouter};
use super::read_tools::{self, AppContext, ProjectView};
use super::socket::{self, WireRequest};
use crate::modules::catalog::search::{self, CatalogQuery};
use crate::modules::catalog::user_pack::{self, Submission};
use crate::modules::packs::{load_all, PackFolders};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use yadori_core::{parse_project, Pack};

pub const APP_NOT_OPEN: &str = "Yadori isn't open, or Enable MCP is off in its Agent menu. Open Yadori and turn on Enable MCP, then try again. With the app closed, get_guide, search_catalog and add_part work, and get_state, check, suggest and simulate work when you pass `file`.";
/// How soon a running client shows as connected after the app opens or Enable MCP goes on
const PRESENCE_RETRY: Duration = Duration::from_secs(2);

/// The app, as far as tools need it: reached over the socket, or a stub in tests
pub trait AppLink {
    /// Err when the app isn't there to answer
    fn call(&mut self, client: Option<&str>, tool: &str, arguments: Value) -> Result<ToolReply, ()>;
}

/// One socket connection per call, so the app can quit and reopen in between
struct SocketLink {
    path: PathBuf,
    session: String,
    next_id: u32,
}

impl AppLink for SocketLink {
    fn call(&mut self, client: Option<&str>, tool: &str, arguments: Value) -> Result<ToolReply, ()> {
        self.next_id += 1;
        let request = WireRequest {
            id: self.next_id,
            session: self.session.clone(),
            client: client.map(str::to_string),
            tool: tool.to_string(),
            arguments,
        };
        let response = socket::send(&self.path, &request).map_err(|_| ())?;
        return Ok(ToolReply {
            content: response.content,
            is_error: response.is_error,
        });
    }
}

pub struct Router<L: AppLink> {
    pub link: L,
    pub folders: PackFolders,
}

impl<L: AppLink> ToolRouter for Router<L> {
    fn call(&mut self, client: Option<&str>, tool: &str, arguments: Value) -> ToolReply {
        return match tool {
            "get_guide" => self.get_guide(&arguments),
            "search_catalog" => self.search_catalog(&arguments),
            "add_part" => self.add_part(client, &arguments),
            "get_state" | "check" | "suggest" | "simulate" => self.read_tool(client, tool, &arguments),
            // Only the app has the commands and the rendering
            _ => self.link.call(client, tool, arguments).unwrap_or_else(|()| ToolReply::error(APP_NOT_OPEN)),
        };
    }
}

impl<L: AppLink> Router<L> {
    fn packs(&self) -> Vec<Pack> {
        return load_all(&self.folders).into_iter().filter_map(|load| load.pack).collect();
    }

    fn get_guide(&self, arguments: &Value) -> ToolReply {
        if let Some(article) = arguments.get("article").and_then(Value::as_str) {
            return match guides::pack_article(&self.packs(), article) {
                Ok(text) => ToolReply::text(text),
                Err(message) => ToolReply::error(message),
            };
        }
        return match guides::guide(arguments.get("topic").and_then(Value::as_str)) {
            Ok(text) => ToolReply::text(text),
            Err(message) => ToolReply::error(message),
        };
    }

    fn search_catalog(&self, arguments: &Value) -> ToolReply {
        let packs = self.packs();
        if arguments.get("isPortKindsListed").and_then(Value::as_bool).unwrap_or(false) {
            return ToolReply::json(&search::port_kinds(&packs));
        }
        if let Some(id) = arguments.get("id").and_then(Value::as_str) {
            return match search::details(&packs, id) {
                Some(details) => ToolReply::json(&details),
                None => ToolReply::error(format!("No part `{id}` in the Catalog. Search for it by name, or add it with add_part.")),
            };
        }
        let text = |key: &str| arguments.get(key).and_then(Value::as_str).map(str::to_string);
        let number = |key: &str| arguments.get(key).and_then(Value::as_u64).map(|value| value as usize);
        let query = CatalogQuery {
            text: text("query"),
            category: text("category"),
            port_kind: text("portKind"),
            behaviour: text("behaviour"),
            material_kind: text("materialKind"),
            pack: text("pack"),
            limit: number("limit"),
            offset: number("offset"),
        };
        return ToolReply::json(&json!(search::search(&packs, &query)));
    }

    fn add_part(&mut self, client: Option<&str>, arguments: &Value) -> ToolReply {
        let Some(part) = arguments.get("part") else {
            return ToolReply::error_json(&json!({ "issues": [{ "code": "missing-argument", "path": "part", "message": "add_part needs `part`", "fix": "See get_guide add-part." }] }));
        };
        let Some(svg) = arguments.get("svg") else {
            return ToolReply::error_json(&json!({ "issues": [{ "code": "missing-argument", "path": "svg", "message": "add_part needs `svg`", "fix": "Give the drawing, or null for a part with nothing to draw, such as a cable. See get_guide art." }] }));
        };
        let submission = Submission {
            part: part.clone(),
            svg: svg.as_str().map(str::to_string),
            port_kinds: arguments.get("portKinds").cloned(),
            image_path: arguments.get("imagePath").and_then(Value::as_str).map(PathBuf::from),
            reference_image_path: arguments.get("referenceImagePath").and_then(Value::as_str).map(PathBuf::from),
            is_replacing: arguments.get("replace").and_then(Value::as_bool).unwrap_or(false),
            is_validate_only: arguments.get("validateOnly").and_then(Value::as_bool).unwrap_or(false),
        };
        let accepted = match user_pack::submit(&self.folders, submission) {
            Ok(accepted) => accepted,
            Err(rejected) => return ToolReply::error_json(&json!(rejected)),
        };
        let mut reply = json!(accepted);
        if accepted.is_written {
            let told = self.link.call(client, socket::CATALOG_CHANGED_TOOL, json!({ "partId": accepted.part_id }));
            reply["inCatalog"] = json!(matches!(told, Ok(ToolReply { is_error: false, .. })));
            reply["isAppOpen"] = json!(told.is_ok());
            reply["next"] = json!(format!("Add it to the project with run_command: {{ \"name\": \"catalog.add\", \"input\": {{ \"partId\": \"{}\" }} }}. Check it with preview {{ \"partId\": \"{}\" }}.", accepted.part_id, accepted.part_id));
        }
        return ToolReply::json(&reply);
    }

    fn read_tool(&mut self, client: Option<&str>, tool: &str, arguments: &Value) -> ToolReply {
        let view = match self.project_view(client, arguments) {
            Ok(view) => view,
            Err(reply) => return reply,
        };
        let packs = self.packs();
        let answer = match tool {
            "get_state" => read_tools::get_state(&view, &packs, arguments),
            "check" => Ok(read_tools::check(&view.project, &packs, arguments)),
            "suggest" => Ok(read_tools::suggest(&view.project, &packs, arguments)),
            _ => read_tools::simulate(&view.project, &packs, arguments),
        };
        return match answer {
            Ok(value) => ToolReply::json(&value),
            Err(message) => ToolReply::error(message),
        };
    }

    /// The file when one is named, the open app's project otherwise
    fn project_view(&mut self, client: Option<&str>, arguments: &Value) -> Result<ProjectView, ToolReply> {
        if let Some(file) = arguments.get("file").and_then(Value::as_str) {
            let text = std::fs::read_to_string(file).map_err(|error| ToolReply::error(format!("Can't read {file}: {error}")))?;
            let project = parse_project(&text).map_err(|issues| ToolReply::error_json(&json!({ "message": format!("{file} isn't a valid project"), "issues": issues })))?;
            return Ok(ProjectView { project, app: None, file: Some(file.to_string()) });
        }
        let reply = self.link.call(client, socket::SNAPSHOT_TOOL, json!({})).map_err(|()| ToolReply::error(APP_NOT_OPEN))?;
        if reply.is_error {
            return Err(reply);
        }
        let text = reply.content.first().and_then(|block| block["text"].as_str()).unwrap_or_default();
        let snapshot: Snapshot = serde_json::from_str(text).map_err(|error| ToolReply::error(format!("The app answered in a shape this binary doesn't know: {error}")))?;
        let project = parse_project(&snapshot.project.to_string()).map_err(|issues| ToolReply::error_json(&json!({ "message": "The open project isn't valid", "issues": issues })))?;
        return Ok(ProjectView { project, app: Some(snapshot.context), file: snapshot.file });
    }
}

/// What the app sends for the read tools. Selection and camera aren't part of a project, so they come beside it.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    project: Value,
    file: Option<String>,
    #[serde(flatten)]
    context: AppContext,
}

/// Keeps the app told this client is connected, for as long as this process runs. Ending the process hangs up, which is
/// how the app learns the client left.
fn keep_presence(path: PathBuf, session: String, client: Option<String>) {
    thread::spawn(move || {
        let request = WireRequest {
            id: 0,
            session,
            client,
            tool: socket::PRESENCE_TOOL.to_string(),
            arguments: Value::Null,
        };
        loop {
            let _ = socket::hold_presence(&path, &request);
            thread::sleep(PRESENCE_RETRY);
        }
    });
}

/// Serves until stdin closes. Returns the process's exit code.
pub fn run() -> i32 {
    let seconds = SystemTime::now().duration_since(UNIX_EPOCH).map(|value| value.as_secs()).unwrap_or_default();
    let path = socket::socket_path();
    let session = format!("{seconds}-{}", std::process::id());
    let mut server = McpServer::new(Router {
        link: SocketLink {
            path: path.clone(),
            session: session.clone(),
            next_id: 0,
        },
        folders: PackFolders::of_this_binary(),
    });
    let mut has_presence = false;
    let stdin = io::stdin();
    let mut stdout = io::stdout().lock();
    for line in stdin.lock().lines() {
        let Ok(line) = line else {
            return 1;
        };
        if line.trim().is_empty() {
            continue;
        }
        if let Some(reply) = server.handle_line(&line) {
            if writeln!(stdout, "{reply}").and_then(|()| stdout.flush()).is_err() {
                return 1;
            }
        }
        if !has_presence && server.is_initialized() {
            has_presence = true;
            keep_presence(path.clone(), session.clone(), server.client_name().map(str::to_string));
        }
    }
    return 0;
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use yadori_core::project::Project;

    /// No app at all
    struct Closed;

    impl AppLink for Closed {
        fn call(&mut self, _client: Option<&str>, _tool: &str, _arguments: Value) -> Result<ToolReply, ()> {
            return Err(());
        }
    }

    /// An app holding `project`, recording what it's asked
    struct Open {
        project: Project,
        calls: Vec<String>,
    }

    impl AppLink for Open {
        fn call(&mut self, _client: Option<&str>, tool: &str, arguments: Value) -> Result<ToolReply, ()> {
            self.calls.push(format!("{tool} {arguments}"));
            if tool == socket::SNAPSHOT_TOOL {
                return Ok(ToolReply::json(&json!({ "project": self.project, "file": "open.yadori", "selection": [], "activeCanvasId": null, "isDirty": false, "canUndo": false, "canRedo": false, "connectedAgents": [] })));
            }
            return Ok(ToolReply::text("from the app"));
        }
    }

    fn folders() -> PackFolders {
        return PackFolders {
            bundled: Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("../packs")),
            user: None,
        };
    }

    fn closed() -> Router<Closed> {
        return Router { link: Closed, folders: folders() };
    }

    fn text(reply: &ToolReply) -> &str {
        return reply.content[0]["text"].as_str().unwrap();
    }

    const SAMPLE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/sample-van.yadori");

    #[test]
    fn with_the_app_closed_the_tools_that_need_it_say_so_clearly() {
        for tool in ["list_commands", "run_command", "preview", "get_state", "check", "suggest", "simulate"] {
            let reply = closed().call(None, tool, json!({}));
            assert!(reply.is_error, "{tool}");
            assert_eq!(text(&reply), APP_NOT_OPEN, "{tool}");
        }
    }

    #[test]
    fn with_the_app_closed_guides_and_the_catalog_still_answer() {
        let guide = closed().call(None, "get_guide", json!({}));
        assert!(!guide.is_error);
        assert!(text(&guide).contains("# "));
        let found = closed().call(None, "search_catalog", json!({ "query": "battery" }));
        assert!(!found.is_error);
        assert!(text(&found).contains("core-sample/battery"));
    }

    #[test]
    fn with_the_app_closed_read_tools_work_on_a_file() {
        for tool in ["get_state", "check", "suggest", "simulate"] {
            let reply = closed().call(None, tool, json!({ "file": SAMPLE }));
            assert!(!reply.is_error, "{tool}: {}", text(&reply));
        }
        let missing = closed().call(None, "check", json!({ "file": "/no/such.yadori" }));
        assert!(missing.is_error);
        assert!(text(&missing).contains("/no/such.yadori"));
    }

    #[test]
    fn with_the_app_open_read_tools_use_its_project_and_edits_go_through_it() {
        let mut router = Router {
            link: Open { project: Project::empty(), calls: Vec::new() },
            folders: folders(),
        };
        let state = router.call(None, "get_state", json!({}));
        let state: Value = serde_json::from_str(text(&state)).unwrap();
        assert_eq!(state["project"]["source"], "open app");
        assert_eq!(state["project"]["file"], "open.yadori");
        assert_eq!(text(&router.call(None, "run_command", json!({ "name": "edit.undo" }))), "from the app");
        assert_eq!(router.link.calls.len(), 2);
    }

    #[test]
    fn add_part_needs_both_its_arguments() {
        let reply = closed().call(None, "add_part", json!({ "svg": null }));
        assert!(reply.is_error);
        assert!(text(&reply).contains("missing-argument"));
        let reply = closed().call(None, "add_part", json!({ "part": {} }));
        assert!(text(&reply).contains("`svg`"));
    }

    #[test]
    fn a_guide_or_article_it_doesnt_have_lists_what_it_does() {
        let reply = closed().call(None, "get_guide", json!({ "topic": "nope" }));
        assert!(reply.is_error);
        assert!(text(&reply).contains("add-part"));
        assert!(closed().call(None, "get_guide", json!({ "article": "nope" })).is_error);
    }
}
