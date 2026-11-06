use super::guides;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const SERVER_NAME: &str = "yadori";
const LATEST_PROTOCOL: &str = "2025-06-18";
const SUPPORTED_PROTOCOLS: [&str; 3] = ["2024-11-05", "2025-03-26", LATEST_PROTOCOL];
const INSTRUCTIONS: &str = "Yadori designs a van's wiring and plumbing: parts on a canvas, connections between ports, a parts list and a budget, checked by deterministic analysis. \
Call get_guide first, then get_state. Change the project only through run_command, never by editing the file. Every call shows live in the person's window as one Undo step. \
When they say \"this\" or \"these\", read get_state's selection. To add a missing part from a link, follow get_guide add-part. \
Never present a guess as a fact: what you can't confirm stays null, and a check answering not verified is not a pass. Never tell the person a system is safe. \
get_guide, search_catalog and add_part work with the app closed, as do get_state, check, suggest and simulate when given a `file`.";

/// One tool call's answer. `content` holds MCP content blocks.
#[derive(Debug, Clone, PartialEq)]
pub struct ToolReply {
    pub content: Vec<Value>,
    pub is_error: bool,
}

impl ToolReply {
    pub fn text(text: impl Into<String>) -> Self {
        return Self {
            content: vec![json!({ "type": "text", "text": text.into() })],
            is_error: false,
        };
    }

    pub fn error(text: impl Into<String>) -> Self {
        return Self {
            content: vec![json!({ "type": "text", "text": text.into() })],
            is_error: true,
        };
    }

    pub fn json(value: &Value) -> Self {
        return Self::text(value.to_string());
    }

    pub fn error_json(value: &Value) -> Self {
        return Self::error(value.to_string());
    }
}

/// Where a listed tool goes
pub trait ToolRouter {
    fn call(&mut self, client: Option<&str>, tool: &str, arguments: Value) -> ToolReply;
}

#[derive(Debug, Deserialize)]
struct RpcRequest {
    #[serde(default)]
    id: Option<Value>,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Debug, Serialize)]
struct RpcError {
    code: i32,
    message: String,
}

/// The JSON-RPC side of the server: one request line in, at most one response line out
pub struct McpServer<R: ToolRouter> {
    router: R,
    client: Option<String>,
    is_initialized: bool,
}

impl<R: ToolRouter> McpServer<R> {
    pub fn new(router: R) -> Self {
        return Self { router, client: None, is_initialized: false };
    }

    pub fn is_initialized(&self) -> bool {
        return self.is_initialized;
    }

    /// What the client calls itself, once it has said hello
    pub fn client_name(&self) -> Option<&str> {
        return self.client.as_deref();
    }

    /// The response to one line, None for a notification. An array is a JSON-RPC batch.
    pub fn handle_line(&mut self, line: &str) -> Option<String> {
        let value: Value = match serde_json::from_str(line) {
            Ok(value) => value,
            Err(error) => return Some(failure(Value::Null, -32700, format!("Parse error: {error}"))),
        };
        if let Value::Array(items) = value {
            let replies: Vec<String> = items.into_iter().filter_map(|item| self.handle_value(item)).collect();
            return (!replies.is_empty()).then(|| format!("[{}]", replies.join(",")));
        }
        return self.handle_value(value);
    }

    fn handle_value(&mut self, value: Value) -> Option<String> {
        let request: RpcRequest = match serde_json::from_value(value) {
            Ok(request) => request,
            Err(error) => return Some(failure(Value::Null, -32600, format!("Invalid request: {error}"))),
        };
        let id = request.id?;
        let result = match request.method.as_str() {
            "initialize" => Ok(self.initialize(&request.params)),
            "ping" => Ok(json!({})),
            "tools/list" => Ok(json!({ "tools": tool_definitions() })),
            "tools/call" => self.call_tool(&request.params),
            other => Err(RpcError {
                code: -32601,
                message: format!("Method not found: {other}"),
            }),
        };
        return Some(match result {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }).to_string(),
            Err(error) => failure(id, error.code, error.message),
        });
    }

    fn initialize(&mut self, params: &Value) -> Value {
        self.is_initialized = true;
        self.client = params.pointer("/clientInfo/name").and_then(Value::as_str).map(str::to_string);
        let requested = params.get("protocolVersion").and_then(Value::as_str).unwrap_or(LATEST_PROTOCOL);
        let version = if SUPPORTED_PROTOCOLS.contains(&requested) { requested } else { LATEST_PROTOCOL };
        return json!({
            "protocolVersion": version,
            "capabilities": { "tools": {} },
            "serverInfo": { "name": SERVER_NAME, "version": env!("CARGO_PKG_VERSION") },
            "instructions": INSTRUCTIONS,
        });
    }

    fn call_tool(&mut self, params: &Value) -> Result<Value, RpcError> {
        let Some(tool) = params.get("name").and_then(Value::as_str) else {
            return Err(RpcError {
                code: -32602,
                message: "tools/call needs a tool name".to_string(),
            });
        };
        if !tool_definitions().iter().any(|definition| definition["name"] == tool) {
            return Err(RpcError {
                code: -32602,
                message: format!("Unknown tool: {tool}"),
            });
        }
        let arguments = params.get("arguments").cloned().unwrap_or(json!({}));
        if let Some(problem) = argument_problem(tool, &arguments) {
            return Ok(json!({ "content": [{ "type": "text", "text": problem }], "isError": true }));
        }
        let client = self.client.clone();
        let reply = self.router.call(client.as_deref(), tool, arguments);
        return Ok(json!({ "content": reply.content, "isError": reply.is_error }));
    }
}

fn failure(id: Value, code: i32, message: String) -> String {
    return json!({ "jsonrpc": "2.0", "id": id, "error": RpcError { code, message } }).to_string();
}

/// What's wrong with a call's arguments, as a misspelled one would otherwise be ignored and the call answer something else
fn argument_problem(tool: &str, arguments: &Value) -> Option<String> {
    let definitions = tool_definitions();
    let properties = definitions.iter().find(|definition| definition["name"] == tool)?["inputSchema"]["properties"].as_object()?;
    let known = || properties.keys().map(String::as_str).collect::<Vec<_>>().join(", ");
    let Some(given) = arguments.as_object() else {
        return Some(format!("`{tool}` takes its arguments as an object. It takes: {}.", known()));
    };
    let unknown: Vec<&str> = given.keys().map(String::as_str).filter(|key| !properties.contains_key(*key)).collect();
    if unknown.is_empty() {
        return None;
    }
    return Some(format!("`{tool}` has no argument {}, and nothing ran. It takes: {}.", unknown.iter().map(|key| format!("`{key}`")).collect::<Vec<_>>().join(", "), known()));
}

const FILE_ARGUMENT: &str = "A .yadori file to read instead of the project open in the app. Needed when the app is closed.";

/// The tools an agent sees. A new command needs no new tool: `run_command` reaches it.
pub fn tool_definitions() -> Vec<Value> {
    return vec![
        tool(
            "get_guide",
            "How Yadori works, by topic. Read overview first. With `article`, a Guide article from a pack, named by a formula or rule ID from a check's working.",
            json!({
                "topic": { "type": "string", "enum": guides::TOPICS, "description": "Defaults to overview" },
                "article": { "type": "string", "description": "A formula or rule ID, such as `voltage-drop`" }
            }),
            &[],
            true,
        ),
        tool(
            "get_state",
            "The project in short: canvases, counts, the selection resolved with ports and connections, checks in summary and the budget. Ask for more with `include`; `placements` gives each part's `box` and each port's place on the canvas, in millimetres, and the way it faces. Narrow it with `canvasId`, `ids`, `query`, `limit` and `offset`, so a large project doesn't flood you. When the person says \"this\", read `selection`.",
            json!({
                "file": { "type": "string", "description": FILE_ARGUMENT },
                "include": { "type": "array", "items": { "type": "string", "enum": ["project", "selection", "checks", "budget", "materials", "parts", "placements", "runs", "joints", "frames", "groups", "notes", "packs"] }, "description": "Defaults to project, selection, checks and budget" },
                "canvasId": { "type": "string", "description": "Only what's on this canvas" },
                "ids": { "type": "array", "items": { "type": "string" }, "description": "Only these IDs in the listed sections" },
                "query": { "type": "string", "description": "Only entries whose name, label or ID has these words" },
                "detail": { "type": "boolean", "description": "Parts with their whole definition, and runs with their route. Pair with `ids`, as definitions are long." },
                "limit": { "type": "integer", "description": "Per section. Defaults to 50, at most 500." },
                "offset": { "type": "integer" }
            }),
            &[],
            true,
        ),
        tool(
            "list_commands",
            "Every edit there is. With no arguments, names and one line each. Pass `names` or a `prefix` such as `part.` for each command's input schema. Needs the app open.",
            json!({
                "names": { "type": "array", "items": { "type": "string" } },
                "prefix": { "type": "string" }
            }),
            &[],
            true,
        ),
        tool(
            "run_command",
            "Runs one command, or several as one edit. The call makes one Undo step, shown in the person's window with what changed lit up. The reply says `changed`, the Undo step and the checks after it. What you state, confirm or dismiss is recorded as an agent's, and `finding.dismiss` on an error only proposes it: the error stays open until the person accepts. `edit.undo` and `edit.redo` are commands too. A bad input answers with the problem and the command's shape, and nothing changes. Needs the app open.",
            json!({
                "name": { "type": "string", "description": "One command, from list_commands" },
                "input": { "type": "object", "description": "Its input" },
                "commands": { "type": "array", "items": { "type": "object", "properties": { "name": { "type": "string" }, "input": { "type": "object" } }, "required": ["name"] }, "description": "Several commands as one edit: the first failure stops them and nothing changes" },
                "label": { "type": "string", "description": "What this edit does, in a few words, shown to the person with its Undo" }
            }),
            &[],
            false,
        ),
        tool(
            "check",
            "The checks on the project, each with its summary, working (inputs, method, numbers) and source. Not verified means something is unknown and is never a pass. No finding is never a statement that the system is safe. `dismissal` says who dismissed a check and why: with `isDismissed` false on an error it's your proposal, still open until the person accepts it. `statedByAgent` lists what an agent stated.",
            json!({
                "file": { "type": "string", "description": FILE_ARGUMENT },
                "severity": { "type": "array", "items": { "type": "string", "enum": ["error", "warning", "not-verified", "info"] } },
                "ruleId": { "type": "string" },
                "placementId": { "type": "string" },
                "runId": { "type": "string" },
                "isDismissedIncluded": { "type": "boolean", "description": "Defaults to true. A dismissed check stays listed as dismissed." },
                "limit": { "type": "integer", "description": "Defaults to 50, at most 500" },
                "offset": { "type": "integer" }
            }),
            &[],
            true,
        ),
        tool(
            "suggest",
            "Suggested values such as wire sizes and fuse ratings, each with its working. A value a person picked by hand is never overwritten: `isHandPicked` says one exists. Applying a suggestion is an ordinary run_command.",
            json!({
                "file": { "type": "string", "description": FILE_ARGUMENT },
                "kind": { "type": "string" },
                "runId": { "type": "string" },
                "placementId": { "type": "string" },
                "limit": { "type": "integer" },
                "offset": { "type": "integer" }
            }),
            &[],
            true,
        ),
        tool(
            "simulate",
            "Current and flow per connection, value at each port and the state of each device, for what's switched on. `on`, `off` and `isAllOn` try a scenario without changing the project. To keep one, use the command scenario.setOn.",
            json!({
                "file": { "type": "string", "description": FILE_ARGUMENT },
                "on": { "type": "array", "items": { "type": "string" }, "description": "Placements to switch on, on top of what's on" },
                "off": { "type": "array", "items": { "type": "string" }, "description": "Placements to switch off" },
                "isAllOn": { "type": "boolean", "description": "Start with every placement on" },
                "runIds": { "type": "array", "items": { "type": "string" }, "description": "Only these connections" },
                "limit": { "type": "integer" },
                "offset": { "type": "integer" }
            }),
            &[],
            true,
        ),
        tool(
            "search_catalog",
            "Finds parts available to add, across the packs, each with the size it takes on the canvas and where its ports land from its top-left. Pass `id` for one part's whole definition and drawing, or `isPortKindsListed` for every kind of connection. Add a found part with the command catalog.add.",
            json!({
                "query": { "type": "string", "description": "Words in the name, brand, model, category or behaviours" },
                "id": { "type": "string" },
                "category": { "type": "string" },
                "portKind": { "type": "string" },
                "behaviour": { "type": "string" },
                "materialKind": { "type": "string", "description": "Such as `cable` or `hose`" },
                "pack": { "type": "string" },
                "isPortKindsListed": { "type": "boolean" },
                "limit": { "type": "integer", "description": "Defaults to 20, at most 200" },
                "offset": { "type": "integer" }
            }),
            &[],
            true,
        ),
        tool(
            "add_part",
            "Puts a part into the person's own pack, so it's in the Catalog at once. Follow get_guide add-part. The part is rejected, with every problem and how to fix it, when its drawing doesn't match its body, holds text or logos or elements outside the allowed list, a port is outside the body, an unknown is left out instead of being null, or a fact has no source. A rejected part writes nothing.",
            json!({
                "part": { "type": "object", "description": "The part definition. `id` is a short name, `art` is set for you." },
                "svg": { "type": ["string", "null"], "description": "The drawing, or null for a part with nothing to draw, such as a cable" },
                "portKinds": { "type": "object", "description": "New domains and kinds this part brings: { domains, kinds }" },
                "referenceImagePath": { "type": "string", "description": "A person's own photo on this Mac, the one the drawing was made from. Without it, part.referenceImage links one." },
                "imagePath": { "type": "string", "description": "A person's own photo on this Mac, kept as the part's image" },
                "replace": { "type": "boolean", "description": "Update a part already in the pack" },
                "validateOnly": { "type": "boolean", "description": "Check everything and write nothing" }
            }),
            &["part", "svg"],
            false,
        ),
        tool(
            "preview",
            "An image, using the app's own rendering, so you can see your work. Pass `svg` to look at a drawing before add_part (with `ports` to see where they land), `partId` for a part in the Catalog or on the parts list, or nothing for the canvas, optionally around `ids`. Needs the app open.",
            json!({
                "svg": { "type": "string" },
                "ports": { "type": "array", "items": { "type": "object", "properties": { "id": { "type": "string" }, "x": { "type": "number" }, "y": { "type": "number" } } } },
                "partId": { "type": "string" },
                "canvasId": { "type": "string" },
                "ids": { "type": "array", "items": { "type": "string" }, "description": "Placements or connections to frame" },
                "width": { "type": "integer", "description": "Pixels. Defaults to 1024, at most 2048." }
            }),
            &[],
            true,
        ),
    ];
}

fn tool(name: &str, description: &str, properties: Value, required: &[&str], is_read_only: bool) -> Value {
    return json!({
        "name": name,
        "description": description,
        "inputSchema": { "type": "object", "properties": properties, "required": required, "additionalProperties": false },
        "annotations": { "readOnlyHint": is_read_only },
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct Recorder {
        calls: Vec<(Option<String>, String, Value)>,
    }

    impl ToolRouter for Recorder {
        fn call(&mut self, client: Option<&str>, tool: &str, arguments: Value) -> ToolReply {
            self.calls.push((client.map(str::to_string), tool.to_string(), arguments));
            return ToolReply::text("done");
        }
    }

    fn server() -> McpServer<Recorder> {
        return McpServer::new(Recorder::default());
    }

    fn line(value: Value) -> Value {
        let mut server = server();
        return serde_json::from_str(&server.handle_line(&value.to_string()).unwrap()).unwrap();
    }

    #[test]
    fn says_hello_in_the_clients_version_and_learns_its_name() {
        let mut server = server();
        let reply = server.handle_line(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2024-11-05", "clientInfo": { "name": "claude-code" } } }).to_string()).unwrap();
        let reply: Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(reply["result"]["protocolVersion"], "2024-11-05");
        assert_eq!(reply["result"]["serverInfo"]["name"], "yadori");
        assert!(reply["result"]["instructions"].as_str().unwrap().contains("selection"));
        assert!(server.is_initialized());
        assert_eq!(server.client_name(), Some("claude-code"));
    }

    #[test]
    fn answers_an_unknown_version_with_its_own() {
        let reply = line(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "1999-01-01" } }));
        assert_eq!(reply["result"]["protocolVersion"], LATEST_PROTOCOL);
    }

    #[test]
    fn lists_a_small_fixed_set_of_tools_with_valid_schemas() {
        let reply = line(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }));
        let tools = reply["result"]["tools"].as_array().unwrap();
        let names: Vec<&str> = tools.iter().map(|tool| tool["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["get_guide", "get_state", "list_commands", "run_command", "check", "suggest", "simulate", "search_catalog", "add_part", "preview"]);
        for tool in tools {
            assert_eq!(tool["inputSchema"]["type"], "object");
            assert!(!tool["description"].as_str().unwrap().is_empty());
        }
    }

    #[test]
    fn hands_a_listed_tool_to_the_router_with_the_client_name() {
        let mut server = server();
        server.handle_line(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "clientInfo": { "name": "codex" } } }).to_string());
        let reply = server.handle_line(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "check", "arguments": { "limit": 1 } } }).to_string()).unwrap();
        assert!(reply.contains("\"isError\":false"));
        assert_eq!(server.router.calls, [(Some("codex".to_string()), "check".to_string(), json!({ "limit": 1 }))]);
    }

    #[test]
    fn refuses_an_argument_it_doesnt_take_and_runs_nothing() {
        let mut server = server();
        let reply = server.handle_line(&json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "get_state", "arguments": { "includes": ["runs"], "limit": 5 } } }).to_string()).unwrap();
        let reply: Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(reply["result"]["isError"], true);
        let text = reply["result"]["content"][0]["text"].as_str().unwrap();
        assert!(text.contains("`includes`"), "{text}");
        assert!(text.contains("include"), "{text}");
        assert!(server.router.calls.is_empty());
    }

    #[test]
    fn every_tool_says_it_takes_only_what_it_lists() {
        for tool in tool_definitions() {
            assert_eq!(tool["inputSchema"]["additionalProperties"], false, "{}", tool["name"]);
            let name = tool["name"].as_str().unwrap();
            let known: serde_json::Map<String, Value> = tool["inputSchema"]["properties"].as_object().unwrap().keys().map(|key| (key.clone(), Value::Null)).collect();
            assert_eq!(argument_problem(name, &Value::Object(known)), None, "{name}");
            assert!(argument_problem(name, &json!({ "nope": 1 })).is_some(), "{name}");
            assert!(argument_problem(name, &json!(["nope"])).is_some(), "{name}");
        }
    }

    #[test]
    fn refuses_a_tool_it_doesnt_list_so_wire_only_names_are_out_of_reach() {
        for name in ["__snapshot", "__presence", "nope"] {
            let reply = line(json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": name } }));
            assert_eq!(reply["error"]["code"], -32602, "{name}");
        }
    }

    #[test]
    fn a_notification_has_no_reply_and_bad_input_a_named_error() {
        let mut server = server();
        assert_eq!(server.handle_line(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }).to_string()), None);
        let reply: Value = serde_json::from_str(&server.handle_line("{ not json").unwrap()).unwrap();
        assert_eq!(reply["error"]["code"], -32700);
        let reply = line(json!({ "jsonrpc": "2.0", "id": 4, "method": "resources/list" }));
        assert_eq!(reply["error"]["code"], -32601);
    }

    #[test]
    fn answers_a_batch_with_a_batch() {
        let mut server = server();
        let reply = server.handle_line(&json!([{ "jsonrpc": "2.0", "id": 1, "method": "ping" }, { "jsonrpc": "2.0", "method": "notifications/initialized" }, { "jsonrpc": "2.0", "id": 2, "method": "ping" }]).to_string()).unwrap();
        let reply: Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(reply.as_array().unwrap().len(), 2);
    }
}
