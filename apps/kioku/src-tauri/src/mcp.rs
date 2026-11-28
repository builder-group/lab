//! `kioku mcp`: an MCP server on stdin and stdout for agents such as Claude Code.
//!
//! It runs without the app: reading goes straight to the workspace's files and index, and every write
//! becomes a suggestion in the session's change set (see `changes.rs`), which the person reviews in the
//! app. There is no tool to apply a suggestion. The workspace is `KIOKU_WORKSPACE`, or the one last opened
//! in the app.

use crate::changes::{self, Agent, ChangeSet, FileStatus, Note, Operation, Suggestion};
use crate::schema::{Schemas, DATABASE_FILE};
use crate::{files, filter_input, index};
use rmcp::handler::server::{router::tool::ToolRouter, wrapper::Parameters};
use rmcp::model::{CallToolResult, ContentBlock, Implementation, ServerCapabilities, ServerConfig};
use rmcp::schemars::{self, JsonSchema};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{tool, tool_handler, tool_router, ServerHandler, ServiceExt};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use yaml_rust2::{Yaml, YamlLoader};

const INSTRUCTIONS: &str = "Kioku is the person's notes app: Markdown pages and databases in a git repository. \
Call get_guide first. Every write tool makes a suggestion that the person keeps or discards in Kioku; nothing changes \
on disk until they keep it, so never edit the workspace's files directly. Give every suggestion a short reason. \
read_page returns base_id, which suggest_edit needs.";

const RULES: &str = "# Working in Kioku

- Read with list_pages, read_page, search and query_database.
- Change pages only with suggest_edit, create_page, suggest_rename and suggest_delete. Each is a suggestion the person reviews in Kioku, and nothing changes until they keep it. There is no tool to apply one.
- Pass the base_id from read_page to suggest_edit. read_page shows your own pending suggestions, so you can build on them: a second suggestion for a page, made from that base_id, joins the first as one change and keeps its reasons. A suggestion that leaves a page as it was is dropped.
- Other sessions' suggestions waiting for a page are listed in read_page's `others_pending`. Yours doesn't include them, so keeping both can conflict where they change the same or neighbouring lines, such as two edits at the end of a database.yaml. To build on one, read the page with include_pending: true and suggest from that base_id; the person then sees only your change.
- create_page makes pages, and also the YAML files Kioku reads: `kioku.yaml` and a database's `database.yaml`, with their text as body. A path without an extension becomes a page.
- Views you add or change in a database.yaml or a ```kioku-view block are checked like query_database's filters: unknown properties in filter, sort, group_by and columns, unknown views and databases are errors listing what exists.
- Prefer small find/replace edits over full text, and keep the page's wording and formatting where you weren't asked to change it. Give an edit its own `reason` when it differs from the suggestion's; the person sees it beside that change.
- Set database properties with `properties`, such as {\"Status\": \"Done\"}; null removes one.
- A page's icon and cover are `icon` (an emoji) and `cover` in its frontmatter, set like properties: {\"icon\": \"🧭\"}. A database's are top-level keys of its database.yaml.
- Give every suggestion a short reason, written for the person: what changes and why. Name your change set once with `change_set`, such as \"Bring over the Notion views\"; otherwise it is named after your first reason.
- change_set_status shows what the person kept or undid.
- Editing files directly also shows up for review, but without your name or reasons. Use the tools.

# Dates

A date in text is a mention, like Notion's @Today: `@` and an ISO date. A day `@2026-12-02`, a day and time `@2026-12-02T09:30`, or a range `@2026-11-23/2026-11-29`, each end with or without a time. The app shows it as Today, Tomorrow, Yesterday or the day, so write the date, never the words. Dates are in the person's time zone. The `@` starts a word: `me@2026-12-02.com` stays text, as does anything in code. A page mention is a page link, `[[Page]]`.

# Templates

A database's templates are pages in `Templates/<database folder name>/`, such as `Templates/Journal/Daily.md`, made with create_page. A template's frontmatter presets a new row's properties and its body becomes the row's body. `templates:` in the database's database.yaml names the default one and the ones that repeat:

```yaml
templates:
  default: Daily # New starts from Templates/<database name>/Daily.md
  repeat:
    - template: Daily
      every: day # day, week, month, quarter or year
    - template: Weekly review
      every: week
      on: [monday] # days of the week; for a month, the day of the month: on: 1
      at: '08:00' # optional: due from this time of day
      title: 'Review {{week}}' # optional: the page's name, {{date:iso}} for a day by default
```

The app makes each repeat's page for today or the current period when it is due, named by `title`, and sets the database's first date property to the day or period. Variables fill in when a page is made, in frontmatter and body: `{{date}}` (27 November 2026), `{{date:iso}}` (2026-11-27), `{{weekday}}`, `{{week}}` (2026-W48), `{{month}}` (2026-11), `{{quarter}}` (2026-Q4), `{{year}}` and `{{title}}`. `@{{date:iso}}` in a template is a mention of the day the page is made for, so each daily mentions its own day. A ```kioku-view block in a template that filters on `this` means the new page.

# Colours and attributes

Notion's colours and a callout's emoji are Pandoc attributes, `{key=value}`:

- Text: `[some text]{color=red}` or `[some text]{background=yellow}`, and `==text==` for a plain highlight.
- A block: `{color=blue}` or `{background=gray}` after a space at the end of its first line: `A line {color=blue}`, `## Plans {background=gray}`, `- Item {color=green}`, `> Quoted {color=gray}`, `<details><summary>More {color=purple}</summary>`.
- A callout: `> [!note] Title {background=red icon=🌱}`, or `> [!tip] {icon=🌱}` without a title, then its body on `> ` lines. The kind (note, tip, important, warning, caution) stays in `[!…]` and sets its emoji; `icon` gives it another. Its background is Notion's gray unless it has one.

Colours: default, gray, brown, orange, yellow, green, blue, purple, pink, red. A block or text has a colour or a background, not both. Quote values with spaces: `icon=\"a b\"`. Keep attributes you don't know as they are written.

# Views

Views live in a database's database.yaml under `views:`, and a page shows one with a ```kioku-view block. Both read like sentences:

```yaml
views:
  - name: Upcoming
    type: gallery # table, list or gallery
    filter:
      - property: Date
        on_or_after: today
      - any:
          - property: Stage
            in_group: doing
          - property: Name
            contains: '<<'
    sort:
      - property: Date
        order: ascending
    group_by:
      property: Status
      hide_empty: true
    columns: [Status, Date] # shown properties in order
```

A ```kioku-view block takes `database:` (its folder) and `view:` (a saved view's name), and the same `type`, `filter`, `sort`, `group_by` and `columns`: its filter adds to the view's, the others replace the view's for that block. `group_by: none` turns a view's grouping off. `this` in a filter is the page showing the block.

Filter operators: is, is_not, contains, above, below (numbers), after, before, on_or_after, on_or_before (dates: YYYY-MM-DD, today, yesterday or tomorrow), within (today, yesterday, tomorrow, this_week, last_week, next_week, this_month, last_month, this_quarter, last_quarter, past_7_days, past_30_days, past_90_days, next_7_days, next_30_days, this_year, past_year), in_group (todo, doing or done), is_empty (true or false). `Name` is the title. query_database takes the same filters.
";

// MARK: - Workspace and identity

/// Where the app remembers the last workspace, so `kioku mcp` finds it with the app closed
fn state_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("KIOKU_STATE_DIR") {
        return PathBuf::from(dir);
    }
    let home = PathBuf::from(std::env::var("HOME").unwrap_or_default());
    return home
        .join("Library")
        .join("Application Support")
        .join("com.buildergroup.kioku.dev");
}

/// Remembers the workspace the app opened
pub fn remember_workspace(path: &str) {
    let dir = state_dir();
    // Note: losing this only means an agent asks for KIOKU_WORKSPACE, so a failed write isn't an error
    if std::fs::create_dir_all(&dir).is_ok() {
        let _ = std::fs::write(dir.join("last-workspace"), path);
    }
}

pub fn workspace() -> Result<PathBuf, String> {
    let path = std::env::var("KIOKU_WORKSPACE")
        .ok()
        .filter(|p| !p.trim().is_empty())
        .or_else(|| std::fs::read_to_string(state_dir().join("last-workspace")).ok())
        .map(|p| PathBuf::from(p.trim()));
    let Some(path) = path else {
        return Err(
            "No Kioku workspace yet. Open one in Kioku, or set KIOKU_WORKSPACE.".to_string(),
        );
    };
    if !path.join(".git").exists() {
        return Err(format!(
            "{} is not a Kioku workspace. Open it in Kioku first.",
            path.display()
        ));
    }
    return Ok(path);
}

/// The agent's name and session: Claude Code's session id when it passes one, else one per process
pub fn identify(client: Option<&Implementation>, started: u64) -> Agent {
    let raw = client.map(|c| c.name.clone()).unwrap_or_default();
    let name = client
        .and_then(|c| c.title.clone())
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| match raw.as_str() {
            "claude-code" => "Claude Code".to_string(),
            "claude-ai" => "Claude".to_string(),
            "" => "An agent".to_string(),
            other => other.to_string(),
        });
    let session = std::env::var("CLAUDE_CODE_SESSION_ID")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            let client = if raw.is_empty() {
                "agent"
            } else {
                raw.as_str()
            };
            format!("{client}-{}-{started}", std::process::id())
        });
    return Agent { name, session };
}

// MARK: - Tool arguments

#[derive(Debug, Default, Deserialize, JsonSchema)]
pub struct ListPagesArgs {
    /// Only pages below this folder
    pub folder: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ReadPageArgs {
    /// Path relative to the workspace, such as "Reading list/Dune.md"
    pub path: String,
    /// When another session's suggestion for the page waits for review (listed in `others_pending`), read the
    /// page with it applied, so a suggestion from the returned base_id builds on it instead of conflicting
    pub include_pending: Option<bool>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SearchArgs {
    /// Words to find in titles, properties and text, matched as prefixes
    pub text: String,
    /// At most this many results, 20 by default
    pub limit: Option<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct QueryDatabaseArgs {
    /// The database folder, such as "Reading list", or its folder name when only one database has it
    pub database: String,
    /// Conditions rows must all match, written like database.yaml views: {"property": "Status", "is": "Done"}.
    /// `Name` is the title. An item can instead be {"any": [...]} or {"all": [...]}, nested to any depth.
    /// Operators: is, is_not, contains (text, or an item of a multi-select or relation), above, below (numbers),
    /// after, before, on_or_after, on_or_before (dates: YYYY-MM-DD, today, yesterday or tomorrow), within (a
    /// relative date: today, this_week, next_7_days, past_30_days, this_quarter, past_year and more), in_group
    /// (a status group: todo, doing or done), is_empty (true or false). Examples:
    /// {"property": "Date", "on_or_after": "today"}, {"property": "Date", "within": "next_7_days"},
    /// {"any": [{"property": "Stage", "in_group": "doing"}, {"property": "Name", "contains": "<<"}]}.
    /// {"property": "Status", "op": "is", "value": "Done"} works too. Unknown properties, operators and values
    /// are errors that name them.
    pub filters: Option<Vec<Value>>,
    /// Sorts in order: {"property": "Rating", "order": "descending"}, or {"property": "Rating", "descending": true}
    pub sorts: Option<Vec<Value>>,
    /// At most this many rows, 100 by default
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct TextEdit {
    /// Text that appears exactly once in the page
    pub find: String,
    pub replace: String,
    /// Why this edit, when it differs from the suggestion's reason; shown beside the change in review
    pub reason: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SuggestEditArgs {
    pub path: String,
    /// The base_id read_page returned
    pub base_id: String,
    /// Find and replace edits, applied in order
    pub edits: Option<Vec<TextEdit>>,
    /// The page's whole new text, instead of edits
    pub text: Option<String>,
    /// Properties to set in the frontmatter; null removes one
    pub properties: Option<Map<String, Value>>,
    /// Why, in a sentence for the person
    pub reason: String,
    /// A name for your whole change set, such as "Bring over the Notion views". Give it once; it stays.
    pub change_set: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CreatePageArgs {
    /// Path of the new page, such as "Ideas/Garden.md". Or give database and title.
    pub path: Option<String>,
    /// A database folder, to add a row
    pub database: Option<String>,
    pub title: Option<String>,
    pub properties: Option<Map<String, Value>>,
    /// Markdown below the properties
    pub body: Option<String>,
    pub reason: String,
    /// A name for your whole change set, such as "Bring over the Notion views". Give it once; it stays.
    pub change_set: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SuggestRenameArgs {
    pub path: String,
    /// The new path, such as "Ideas/Garden plan.md"
    pub to: String,
    pub reason: String,
    /// A name for your whole change set, such as "Bring over the Notion views". Give it once; it stays.
    pub change_set: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SuggestDeleteArgs {
    pub path: String,
    pub reason: String,
    /// A name for your whole change set, such as "Bring over the Notion views". Give it once; it stays.
    pub change_set: Option<String>,
}

// MARK: - Tools as plain functions

fn to_json(value: &Value) -> String {
    return serde_json::to_string_pretty(value).unwrap_or_default();
}

fn title_of(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    return name.strip_suffix(".md").unwrap_or(name).to_string();
}

/// Refuses paths outside the workspace or inside hidden folders such as `.git`
fn page_path(root: &Path, path: &str) -> Result<String, String> {
    let path = path.trim().trim_start_matches("./").to_string();
    files::resolve(root, &path)?;
    if path.split('/').any(|part| part.starts_with('.')) {
        return Err(format!("{path} is hidden from agents"));
    }
    return Ok(path);
}

pub fn get_guide(root: &Path) -> Result<String, String> {
    let agents = std::fs::read_to_string(root.join("AGENTS.md")).unwrap_or_default();
    return Ok(format!(
        "{RULES}\nWorkspace: {}\n\n{agents}",
        root.display()
    ));
}

pub fn list_pages(root: &Path, agent: &Agent, args: ListPagesArgs) -> Result<String, String> {
    let prefix = args
        .folder
        .map(|f| format!("{}/", f.trim_matches('/')))
        .filter(|f| f != "/");
    let entries = files::list(root)?;
    let is_inside = |path: &str| prefix.as_ref().is_none_or(|p| path.starts_with(p.as_str()));
    let pages: Vec<&str> = entries
        .iter()
        .filter(|e| !e.is_dir && e.path.ends_with(".md") && is_inside(&e.path))
        .map(|e| e.path.as_str())
        .collect();
    let databases: Vec<String> = entries
        .iter()
        .filter(|e| !e.is_dir && e.path.ends_with("database.yaml") && is_inside(&e.path))
        .map(|e| {
            e.path
                .trim_end_matches("database.yaml")
                .trim_end_matches('/')
                .to_string()
        })
        .collect();
    let suggested: Vec<String> = changes::session_set(root, &agent.session)?
        .map(|set| {
            set.pending()
                .filter(|f| f.operation == Operation::Create && is_inside(&f.path))
                .map(|f| f.path.clone())
                .collect()
        })
        .unwrap_or_default();
    return Ok(to_json(&json!({
        "pages": pages,
        "databases": databases,
        "yourSuggestedPages": suggested,
    })));
}

pub fn read_page(root: &Path, agent: &Agent, args: ReadPageArgs) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let pending = changes::pending_for(root, &agent.session, &path)?;
    let others = changes::others_pending(root, &agent.session, &path)?;
    let is_text =
        |f: &changes::FileChange| matches!(f.operation, Operation::Edit | Operation::Create);
    // Another session's suggestion to build on, when asked, unless this session's already builds on one
    let builds_on_other = pending
        .as_ref()
        .and_then(|f| f.builds_on.as_deref())
        .is_some_and(|id| others.iter().any(|(set, _)| set.id == id));
    let other = others
        .iter()
        .filter(|_| args.include_pending == Some(true) && !builds_on_other)
        .find(|(_, f)| is_text(f));
    let (text, base_id, note) = match (&pending, other) {
        (_, Some((set, file))) => {
            let id = file.proposed.clone().unwrap_or_default();
            let text = crate::git::read_blob(root, &id)?.unwrap_or_default();
            let mut note = format!(
                "Includes \u{201c}{}\u{201d} from {}, waiting for review. A suggestion from this base_id builds on it.",
                set.title, set.agent
            );
            if pending.is_some() {
                note.push_str(" Your own suggestion for this page isn't included; one from this base_id replaces it.");
            }
            (text, id, Some(note))
        }
        (Some(file), None) if is_text(file) => {
            let id = file.proposed.clone().unwrap_or_default();
            let text = crate::git::read_blob(root, &id)?.unwrap_or_default();
            (
                text,
                id,
                Some("Includes your suggestion waiting for review".to_string()),
            )
        }
        _ => {
            let Some(id) = changes::disk_blob(root, &path)? else {
                return Err(format!("No page at {path}. list_pages shows what exists."));
            };
            let text = files::read(root, &path)?;
            let note = pending.as_ref().map(|f| match f.operation {
                Operation::Delete => "You suggested deleting this page".to_string(),
                _ => "You suggested renaming this page".to_string(),
            });
            (text, id, note)
        }
    };
    let (properties, _) = index::parse_page(&text);
    let mut result = json!({
        "path": path,
        "title": title_of(&path),
        "base_id": base_id,
        "properties": properties,
        "text": text,
    });
    if let Some(note) = note {
        result["note"] = json!(note);
    }
    if !others.is_empty() {
        result["others_pending"] = json!(others
            .iter()
            .map(|(set, file)| json!({
                "change_set": set.title,
                "agent": set.agent,
                "operation": file.operation,
                "reason": file.reason,
            }))
            .collect::<Vec<_>>());
    }
    return Ok(to_json(&result));
}

pub fn search(root: &Path, args: SearchArgs) -> Result<String, String> {
    let limit = args.limit.unwrap_or(20).min(100);
    let hits = index::with_index(root, |conn| index::search(conn, root, &args.text, limit))?;
    let hits: Vec<Value> = hits
        .into_iter()
        .map(|h| {
            json!({
                "path": h.path,
                "title": h.title,
                "snippet": h.snippet.replace(['\u{2}', '\u{3}'], ""),
            })
        })
        .collect();
    return Ok(to_json(&json!(hits)));
}

pub fn query_database(root: &Path, args: QueryDatabaseArgs) -> Result<String, String> {
    let schemas = Schemas::load(root)?;
    let Some(folder) = schemas.find_folder(&args.database) else {
        return Err(format!(
            "{} is not a database. list_pages lists them.",
            args.database.trim_matches('/')
        ));
    };
    let schema = schemas.get(&folder).cloned().unwrap_or_default();
    let filters = args
        .filters
        .unwrap_or_default()
        .iter()
        .map(|node| filter_input::filter(&schema, &folder, node))
        .collect::<Result<Vec<_>, _>>()?;
    let sorts = args
        .sorts
        .unwrap_or_default()
        .iter()
        .map(|sort| filter_input::sort(&schema, &folder, sort))
        .collect::<Result<Vec<_>, _>>()?;
    let query: index::RowQuery = serde_json::from_value(json!({
        "folder": folder,
        "filters": filters,
        "sorts": sorts,
        "limit": args.limit.unwrap_or(100).min(1000),
    }))
    .map_err(|e| format!("Filters or sorts don't fit: {e}"))?;
    let page = index::with_index(root, |conn| index::query_rows(conn, root, &query))?;
    return Ok(to_json(&json!({
        "matching": page.matching,
        "total": page.total,
        "rows": page.rows,
    })));
}

fn apply_edits(text: &str, edits: &[TextEdit]) -> Result<String, String> {
    let mut text = text.to_string();
    for edit in edits {
        let count = text.matches(&edit.find).count();
        if edit.find.is_empty() || count != 1 {
            return Err(format!(
                "{:?} appears {count} times in the page; `find` must appear exactly once. Include more of the text around it.",
                edit.find
            ));
        }
        text = text.replacen(&edit.find, &edit.replace, 1);
    }
    return Ok(text);
}

/// Whether a YAML 1.1 or 1.2 reader would take `s`, written plain, as a number: `0x1F`, `0o17`, `017`,
/// `1_000`, `1e3`, `.inf`, `.NaN` or a base 60 number like `10:30`. Dates aren't counted: the workspace
/// format writes them plain and reads them as strings.
fn reads_as_number(s: &str) -> bool {
    let body = s.strip_prefix(['+', '-']).unwrap_or(s);
    let lower = body.to_lowercase();
    if lower.starts_with("0x") || lower.starts_with("0o") || lower.starts_with("0b") {
        return lower.len() > 2
            && lower[2..]
                .chars()
                .all(|c| c.is_ascii_hexdigit() || c == '_');
    }
    if [".inf", ".nan"].contains(&lower.as_str()) {
        return true;
    }
    if body.replace('_', "").parse::<f64>().is_ok() {
        return true;
    }
    let is_base_60 = body.starts_with(|c: char| c.is_ascii_digit())
        && body.contains(':')
        && body
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, ':' | '.' | '_'));
    return is_base_60;
}

/// A YAML value for one frontmatter line, quoted only when it would otherwise read as something else
fn yaml_value(value: &Value, is_in_list: bool) -> String {
    return match value {
        Value::String(s) => {
            // YAML 1.1 also reads y, n, on and off as booleans, and = and << specially
            let reserved = [
                "true", "false", "null", "yes", "no", "on", "off", "y", "n", "~", "=", "<<",
            ];
            let is_plain = !s.is_empty()
                && s.trim() == s
                && !s.contains('\n')
                && !s.contains(": ")
                && !s.contains(" #")
                && !s.ends_with(':')
                && !s.starts_with(|c: char| "-?:,[]{}#&*!|>'\"%@`".contains(c))
                && !(is_in_list && s.contains(|c: char| ",[]{}".contains(c)))
                && !reserved.contains(&s.to_lowercase().as_str())
                && !reads_as_number(s);
            if is_plain {
                s.clone()
            } else {
                Value::String(s.clone()).to_string()
            }
        }
        Value::Array(items) => format!(
            "[{}]",
            items
                .iter()
                .map(|item| yaml_value(item, true))
                .collect::<Vec<_>>()
                .join(", ")
        ),
        other => other.to_string(),
    };
}

/// Sets frontmatter properties line by line, so the rest of the file stays byte for byte
pub fn set_properties(text: &str, properties: &Map<String, Value>) -> String {
    let (mut lines, body) = match text.strip_prefix("---\n").and_then(|rest| {
        // An empty block, `---` right after `---`, has no newline before its closing line
        let end = if rest.starts_with("---") {
            0
        } else {
            rest.find("\n---")? + 1
        };
        let after = &rest[end + 3..];
        let body = after.strip_prefix('\n').unwrap_or(after);
        return Some((
            rest[..end].lines().map(str::to_string).collect::<Vec<_>>(),
            body,
        ));
    }) {
        Some((lines, body)) => (lines, body),
        None => (Vec::new(), text),
    };
    for (key, value) in properties {
        let start = lines.iter().position(|line| {
            let name = line
                .split(':')
                .next()
                .unwrap_or("")
                .trim_matches(['"', '\'']);
            return !line.starts_with([' ', '\t', '-']) && line.contains(':') && name == key;
        });
        let replacement =
            (!value.is_null()).then(|| format!("{key}: {}", yaml_value(value, false)));
        match start {
            Some(start) => {
                // A block list or nested value continues on indented or `- ` lines
                let mut end = start + 1;
                while end < lines.len() && lines[end].starts_with([' ', '\t', '-']) {
                    end += 1;
                }
                lines.splice(start..end, replacement);
            }
            None => lines.extend(replacement),
        }
    }
    if lines.is_empty() {
        return body.to_string();
    }
    return format!("---\n{}\n---\n{body}", lines.join("\n"));
}

fn reply(root: &Path, agent: &Agent, set: &ChangeSet, path: &str) -> Result<String, String> {
    let Some(file) = set.pending().find(|f| f.path == path) else {
        return Ok(format!(
            "This leaves {path} as it is, so nothing waits for review. Any earlier suggestion of yours for it is withdrawn."
        ));
    };
    let mut text = format!(
        "Suggested. It waits for the person in Kioku as part of \"{}\" ({} waiting); nothing changes until they keep it. Read {path} again to build on it, or call change_set_status to see what they kept.",
        set.title,
        set.pending().count()
    );
    let others = changes::others_pending(root, &agent.session, path)?;
    let named = |other: &ChangeSet| format!("\u{201c}{}\u{201d} from {}", other.title, other.agent);
    let (built_on, beside): (Vec<_>, Vec<_>) = others
        .iter()
        .partition(|(other, _)| file.builds_on.as_deref() == Some(other.id.as_str()));
    if let Some((other, _)) = built_on.first() {
        text.push_str(&format!(
            "\n\nIt builds on {}, which also waits for review.",
            named(other)
        ));
    }
    if !beside.is_empty() {
        let names: Vec<String> = beside.iter().map(|(other, _)| named(other)).collect();
        text.push_str(&format!(
            "\n\n{} also has a suggestion for {path} waiting for review, and yours doesn't include it. Keeping both can conflict where they change the same or neighbouring lines. To build on it instead, read_page {path} with include_pending: true and suggest again from that base_id.",
            names.join(" and ")
        ));
    }
    return Ok(text);
}

fn require_reason(reason: &str) -> Result<String, String> {
    let reason = reason.trim();
    if reason.is_empty() {
        return Err("Give a reason: what this changes and why, for the person".to_string());
    }
    return Ok(reason.to_string());
}

pub fn suggest_edit(root: &Path, agent: &Agent, args: SuggestEditArgs) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let reason = require_reason(&args.reason)?;
    let Some(base_text) = crate::git::read_blob(root, args.base_id.trim())? else {
        return Err(format!(
            "Unknown base_id {:?}. Read {path} with read_page and use its base_id.",
            args.base_id
        ));
    };
    let mut text = match (&args.text, &args.edits) {
        (Some(_), Some(_)) => return Err("Give either edits or text, not both".to_string()),
        (Some(text), None) => text.clone(),
        (None, Some(edits)) => apply_edits(&base_text, edits)?,
        (None, None) if args.properties.is_some() => base_text.clone(),
        (None, None) => return Err("Give edits, text or properties".to_string()),
    };
    if let Some(properties) = &args.properties {
        text = set_properties(&text, properties);
    }
    // Properties written the same in other quotes or order change nothing the person would see
    if is_same_page(&base_text, &text) {
        text = base_text.clone();
    }
    check_views(root, agent, &path, &base_text, &text)?;
    let notes = args
        .edits
        .iter()
        .flatten()
        .map(|edit| Note {
            find: Some(edit.find.clone()),
            replace: Some(edit.replace.clone()),
            reason: edit
                .reason
                .as_deref()
                .map(str::trim)
                .filter(|r| !r.is_empty())
                .unwrap_or(&reason)
                .to_string(),
        })
        .collect();
    let set = changes::suggest(
        root,
        agent,
        Suggestion {
            path: path.clone(),
            operation: Operation::Edit,
            base: Some(args.base_id.trim().to_string()),
            text: Some(text),
            to: None,
            reason,
            notes,
            change_set: args.change_set,
        },
    )?;
    return reply(root, agent, &set, &path);
}

fn is_schema_file(path: &str) -> bool {
    return path.ends_with(&format!("/{DATABASE_FILE}"));
}

fn folder_of(path: &str) -> String {
    return path
        .rsplit_once('/')
        .map(|(folder, _)| folder)
        .unwrap_or("")
        .to_string();
}

/// The first YAML document of `text`, as JSON. `None` when it doesn't parse.
fn yaml_json(text: &str) -> Option<Value> {
    let doc = YamlLoader::load_from_str(text).ok()?.into_iter().next();
    return Some(index::to_json(doc.unwrap_or(Yaml::Null)));
}

fn views_of(doc: &Value) -> Vec<Value> {
    return doc
        .get("views")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
}

/// The YAML inside each ```kioku-view block of a page
fn view_blocks(text: &str) -> Vec<String> {
    let mut blocks = Vec::new();
    let mut block: Option<String> = None;
    for line in text.lines() {
        match &mut block {
            Some(yaml) if line.trim_end() == "```" => {
                blocks.push(std::mem::take(yaml));
                block = None;
            }
            Some(yaml) => {
                yaml.push_str(line);
                yaml.push('\n');
            }
            None if line.trim_end() == "```kioku-view" => block = Some(String::new()),
            None => {}
        }
    }
    return blocks;
}

/// Checks the views a suggestion adds or changes, like query_database checks filters: a database.yaml's views,
/// or a page's ```kioku-view blocks. Views the base already had are left alone, since they aren't the agent's.
/// Properties and views the session suggested in other database.yaml files count.
fn check_views(
    root: &Path,
    agent: &Agent,
    path: &str,
    base: &str,
    text: &str,
) -> Result<(), String> {
    let is_schema = is_schema_file(path);
    if !is_schema && !path.ends_with(".md") {
        return Ok(());
    }
    let mut texts: HashMap<String, String> = HashMap::new();
    if let Some(set) = changes::session_set(root, &agent.session)? {
        for file in set.pending().filter(|f| is_schema_file(&f.path)) {
            let proposed = file.proposed.as_deref().unwrap_or_default();
            if let Some(text) = crate::git::read_blob(root, proposed)? {
                texts.insert(folder_of(&file.path), text);
            }
        }
    }
    if is_schema {
        texts.insert(folder_of(path), text.to_string());
    }
    let schemas = Schemas::load_with(root, &texts)?;
    if is_schema {
        let folder = folder_of(path);
        let Some(doc) = yaml_json(text) else {
            return Err(format!(
                "{path} doesn't read as YAML. Check its indentation and quotes."
            ));
        };
        let before = yaml_json(base).map(|d| views_of(&d)).unwrap_or_default();
        let schema = schemas.get(&folder).cloned().unwrap_or_default();
        for view in views_of(&doc).iter().filter(|v| !before.contains(v)) {
            let name = view
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("without a name");
            filter_input::view(&schema, &folder, view)
                .map_err(|e| format!("In {path}, view \u{201c}{name}\u{201d}: {e}"))?;
        }
        return Ok(());
    }
    let before = view_blocks(base);
    for block in view_blocks(text).iter().filter(|b| !before.contains(b)) {
        let Some(spec) = yaml_json(block).filter(Value::is_object) else {
            return Err(
                "A ```kioku-view block holds YAML such as `database: Media` and `view: Upcoming`"
                    .to_string(),
            );
        };
        let Some(database) = spec.get("database").and_then(Value::as_str) else {
            return Err("A ```kioku-view block needs `database:`, the database's folder. list_pages lists databases.".to_string());
        };
        let Some(folder) = schemas.find_folder(database) else {
            return Err(format!(
                "A ```kioku-view block names {database:?}, which is no database, or the name of more than one. list_pages lists them by folder."
            ));
        };
        if let Some(view) = spec.get("view").and_then(Value::as_str) {
            let schema_text = match texts.get(&folder) {
                Some(text) => text.clone(),
                None => files::read(root, &format!("{folder}/{DATABASE_FILE}")).unwrap_or_default(),
            };
            let names: Vec<String> = yaml_json(&schema_text)
                .map(|d| views_of(&d))
                .unwrap_or_default()
                .iter()
                .filter_map(|v| v.get("name").and_then(Value::as_str).map(str::to_string))
                .collect();
            if !names.iter().any(|n| n == view) {
                let known = if names.is_empty() {
                    "It has no saved views; leave out `view:` to show all rows.".to_string()
                } else {
                    format!("Its views are {}.", names.join(", "))
                };
                return Err(format!("{folder} has no view {view:?}. {known}"));
            }
        }
        let schema = schemas.get(&folder).cloned().unwrap_or_default();
        filter_input::view(&schema, &folder, &spec)
            .map_err(|e| format!("In the ```kioku-view block for {folder}: {e}"))?;
    }
    return Ok(());
}

/// Whether two texts of a page hold the same properties and body
fn is_same_page(a: &str, b: &str) -> bool {
    if a == b {
        return true;
    }
    let (a_properties, a_body) = index::parse_page(a);
    let (b_properties, b_body) = index::parse_page(b);
    // Frontmatter that doesn't parse reads as none, so only parsed properties can be compared
    return !a_properties.is_empty() && a_properties == b_properties && a_body == b_body;
}

/// The file create_page makes for `path`: a page, with `.md` added when the path has no extension, or one of
/// the YAML files Kioku reads, `kioku.yaml` and a database's `database.yaml`. Other files are refused.
fn file_path(path: &str) -> Result<String, String> {
    let path = path.trim().trim_start_matches("./");
    if path.ends_with(".md") || path == "kioku.yaml" || is_schema_file(path) {
        return Ok(path.to_string());
    }
    let name = path.rsplit('/').next().unwrap_or(path);
    // A title such as "v1.2" or "Dr. Who" has a dot without being an extension
    let extension = name.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
    let is_extension = (1..=4).contains(&extension.len())
        && extension.chars().all(|c| c.is_ascii_alphanumeric())
        && extension.chars().any(|c| c.is_ascii_alphabetic());
    if is_extension {
        return Err(format!(
            "create_page makes pages, kioku.yaml and a database's database.yaml, and {path} is none of them. For a page, leave out the extension or end the path in .md."
        ));
    }
    return Ok(format!("{path}.md"));
}

pub fn create_page(root: &Path, agent: &Agent, args: CreatePageArgs) -> Result<String, String> {
    let reason = require_reason(&args.reason)?;
    let path = match (&args.path, &args.database, &args.title) {
        (Some(path), _, _) => path.clone(),
        (None, Some(database), Some(title)) => {
            let database = database.trim_matches('/');
            if !root.join(database).join("database.yaml").is_file() {
                return Err(format!(
                    "{database} is not a database. list_pages lists them."
                ));
            }
            format!("{database}/{}", title.trim())
        }
        _ => return Err("Give a path, or a database and a title".to_string()),
    };
    let path = if args.path.is_some() {
        file_path(&path)?
    } else {
        format!("{path}.md")
    };
    let path = page_path(root, &path)?;
    if root.join(&path).exists() {
        return Err(format!(
            "{path} already exists. Use suggest_edit to change it."
        ));
    }
    let is_page = path.ends_with(".md");
    if !is_page && args.properties.is_some() {
        return Err(format!(
            "{path} is a YAML file, not a page: give its whole text as body, without properties"
        ));
    }
    let body = args.body.unwrap_or_default();
    if !is_page && yaml_json(&body).is_none() {
        return Err(format!(
            "{path} doesn't read as YAML. Check its indentation and quotes."
        ));
    }
    let text = match &args.properties {
        Some(properties) => set_properties(&body, properties),
        None => body,
    };
    check_views(root, agent, &path, "", &text)?;
    let set = changes::suggest(
        root,
        agent,
        Suggestion {
            path: path.clone(),
            operation: Operation::Create,
            base: None,
            text: Some(text),
            to: None,
            reason,
            notes: Vec::new(),
            change_set: args.change_set,
        },
    )?;
    return reply(root, agent, &set, &path);
}

pub fn suggest_rename(
    root: &Path,
    agent: &Agent,
    args: SuggestRenameArgs,
) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let to = page_path(root, &args.to)?;
    let reason = require_reason(&args.reason)?;
    let Some(base) = changes::disk_blob(root, &path)? else {
        return Err(format!("No page at {path}"));
    };
    if to == path {
        return Err(format!("{path} already has that name"));
    }
    if root.join(&to).exists() {
        return Err(format!("{to} already exists"));
    }
    let set = changes::suggest(
        root,
        agent,
        Suggestion {
            path: path.clone(),
            operation: Operation::Rename,
            base: Some(base),
            text: None,
            to: Some(to),
            reason,
            notes: Vec::new(),
            change_set: args.change_set,
        },
    )?;
    return reply(root, agent, &set, &path);
}

pub fn suggest_delete(
    root: &Path,
    agent: &Agent,
    args: SuggestDeleteArgs,
) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let reason = require_reason(&args.reason)?;
    let Some(base) = changes::disk_blob(root, &path)? else {
        return Err(format!("No page at {path}"));
    };
    let set = changes::suggest(
        root,
        agent,
        Suggestion {
            path: path.clone(),
            operation: Operation::Delete,
            base: Some(base),
            text: None,
            to: None,
            reason,
            notes: Vec::new(),
            change_set: args.change_set,
        },
    )?;
    return reply(root, agent, &set, &path);
}

pub fn change_set_status(root: &Path, agent: &Agent) -> Result<String, String> {
    let Some(set) = changes::session_set(root, &agent.session)? else {
        return Ok("No suggestions in this session yet".to_string());
    };
    let files: Vec<Value> = set
        .files
        .iter()
        .map(|f| {
            let status = match f.status {
                FileStatus::Pending if f.partly_kept => "partly kept, rest waiting",
                FileStatus::Pending => "waiting for review",
                FileStatus::Kept if f.partly_kept => "partly kept",
                FileStatus::Kept => "kept",
                FileStatus::Undone => "undone",
            };
            let notes: Vec<&str> = f.notes.iter().map(|n| n.reason.as_str()).collect();
            json!({ "path": f.path, "operation": f.operation, "to": f.to, "reason": f.reason, "notes": notes, "status": status })
        })
        .collect();
    return Ok(to_json(&json!({ "title": set.title, "files": files })));
}

// MARK: - MCP server

#[derive(Clone)]
pub struct KiokuServer {
    started: u64,
    agent: Arc<Mutex<Option<Agent>>>,
    tool_router: ToolRouter<Self>,
}

impl KiokuServer {
    fn new() -> Self {
        let started = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        return Self {
            started,
            agent: Arc::new(Mutex::new(None)),
            tool_router: Self::tool_router(),
        };
    }

    /// The caller, fixed at its first call so a session keeps one change set
    fn agent(&self, context: &RequestContext<RoleServer>) -> Agent {
        let mut agent = self.agent.lock().unwrap_or_else(|e| e.into_inner());
        return agent
            .get_or_insert_with(|| identify(context.client_info().as_ref(), self.started))
            .clone();
    }

    fn run(
        &self,
        context: &RequestContext<RoleServer>,
        work: impl FnOnce(&Path, &Agent) -> Result<String, String>,
    ) -> CallToolResult {
        let agent = self.agent(context);
        let result = workspace().and_then(|root| work(&root, &agent));
        return match result {
            Ok(text) => CallToolResult::success(vec![ContentBlock::text(text)]),
            Err(message) => CallToolResult::error(vec![ContentBlock::text(message)]),
        };
    }
}

#[tool_router]
impl KiokuServer {
    #[tool(
        description = "How this workspace is organized and how to suggest changes. Call it first."
    )]
    async fn get_guide(&self, context: RequestContext<RoleServer>) -> CallToolResult {
        return self.run(&context, |root, _| get_guide(root));
    }

    #[tool(description = "Pages and databases in the workspace, by path")]
    async fn list_pages(
        &self,
        Parameters(args): Parameters<ListPagesArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self.run(&context, |root, agent| list_pages(root, agent, args));
    }

    #[tool(
        description = "A page's text, properties and base_id. Includes your own suggestions waiting for review."
    )]
    async fn read_page(
        &self,
        Parameters(args): Parameters<ReadPageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self.run(&context, |root, agent| read_page(root, agent, args));
    }

    #[tool(
        description = "Full-text search over titles, properties and page text, best matches first"
    )]
    async fn search(
        &self,
        Parameters(args): Parameters<SearchArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self.run(&context, |root, _| search(root, args));
    }

    #[tool(description = "Rows of a database with their properties, filtered and sorted")]
    async fn query_database(
        &self,
        Parameters(args): Parameters<QueryDatabaseArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self.run(&context, |root, _| query_database(root, args));
    }

    #[tool(
        description = "Suggest a change to a page: find/replace edits, a whole new text, or properties. The person reviews it in Kioku."
    )]
    async fn suggest_edit(
        &self,
        Parameters(args): Parameters<SuggestEditArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self.run(&context, |root, agent| suggest_edit(root, agent, args));
    }

    #[tool(
        description = "Suggest a new page, or a new row in a database. The person reviews it in Kioku."
    )]
    async fn create_page(
        &self,
        Parameters(args): Parameters<CreatePageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self.run(&context, |root, agent| create_page(root, agent, args));
    }

    #[tool(description = "Suggest renaming or moving a page. The person reviews it in Kioku.")]
    async fn suggest_rename(
        &self,
        Parameters(args): Parameters<SuggestRenameArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self.run(&context, |root, agent| suggest_rename(root, agent, args));
    }

    #[tool(description = "Suggest deleting a page. The person reviews it in Kioku.")]
    async fn suggest_delete(
        &self,
        Parameters(args): Parameters<SuggestDeleteArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self.run(&context, |root, agent| suggest_delete(root, agent, args));
    }

    #[tool(
        description = "Your suggestions in this session and whether the person kept or undid each"
    )]
    async fn change_set_status(&self, context: RequestContext<RoleServer>) -> CallToolResult {
        return self.run(&context, change_set_status);
    }
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for KiokuServer {
    fn get_info(&self) -> ServerConfig {
        return ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("kioku", env!("CARGO_PKG_VERSION")))
            .with_instructions(INSTRUCTIONS);
    }
}

/// Serves MCP on stdin and stdout until stdin closes. Returns the process's exit code.
pub fn run() -> i32 {
    let runtime = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(runtime) => runtime,
        Err(e) => {
            eprintln!("{e}");
            return 1;
        }
    };
    let result: Result<(), String> = runtime.block_on(async {
        let service = KiokuServer::new()
            .serve(rmcp::transport::stdio())
            .await
            .map_err(|e| e.to_string())?;
        service.waiting().await.map_err(|e| e.to_string())?;
        return Ok(());
    });
    if let Err(message) = result {
        eprintln!("{message}");
        return 1;
    }
    return 0;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{git, trust};

    fn workspace() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        git::init_if_needed(root).unwrap();
        files::write(root, "AGENTS.md", "# Guide\n\nBe kind.\n").unwrap();
        files::write(
            root,
            "Reading list/database.yaml",
            "properties:\n  - name: Status\n    type: select\n    options: [Reading, Done]\n",
        )
        .unwrap();
        files::write(
            root,
            "Reading list/Dune.md",
            "---\nStatus: Reading\nAuthor: Frank Herbert\n---\nGreat book.\n",
        )
        .unwrap();
        files::write(root, "Garden.md", "Tomatoes along the fence.\n").unwrap();
        let all = [
            "AGENTS.md",
            "Reading list/database.yaml",
            "Reading list/Dune.md",
            "Garden.md",
        ]
        .map(String::from);
        trust::trust_current(root, &all).unwrap();
        git::commit(root, &all, "Start").unwrap();
        return dir;
    }

    fn agent() -> Agent {
        return Agent {
            name: "Claude Code".to_string(),
            session: "s1".to_string(),
        };
    }

    fn read(root: &Path, path: &str) -> Value {
        let text = read_page(
            root,
            &agent(),
            ReadPageArgs {
                path: path.to_string(),
                include_pending: None,
            },
        )
        .unwrap();
        return serde_json::from_str(&text).unwrap();
    }

    #[test]
    fn guide_includes_the_workspace_agents_file() {
        let dir = workspace();
        let guide = get_guide(dir.path()).unwrap();
        assert!(guide.contains("suggest_edit"));
        assert!(guide.contains("Be kind."));
        for taught in [
            "templates:",
            "@2026-12-02T09:30",
            "@{{date:iso}}",
            "{icon=🌱}",
        ] {
            assert!(guide.contains(taught), "{taught}");
        }
    }

    #[test]
    fn templates_date_mentions_and_attributes_pass_as_suggestions() {
        let dir = workspace();
        let root = dir.path();
        let base = read(root, "Reading list/database.yaml")["base_id"]
            .as_str()
            .unwrap()
            .to_string();
        let schema = format!(
            "{}templates:\n  default: Review\n  repeat:\n    - template: Review\n      every: week\n      on: [monday, friday]\n      at: '08:00'\n      title: 'Review {{{{week}}}}'\n",
            fs_read(root, "Reading list/database.yaml")
        );
        schema_edit(root, &agent(), &base, &schema).unwrap();

        let mut properties = Map::new();
        properties.insert("Status".to_string(), json!("{{title}}"));
        properties.insert("Started".to_string(), json!("@{{date:iso}}"));
        let body = "Read since @{{date:iso}}, due @2026-12-02T09:30 and away @2026-11-23/2026-11-29.\n\n> [!tip] {icon=🌱}\n> [Keep notes]{color=red} as you go {background=blue}\n\n```kioku-view\ndatabase: Reading list\nfilter:\n  - property: Name\n    contains: this\n```\n";
        create_page(
            root,
            &agent(),
            CreatePageArgs {
                path: Some("Templates/Reading list/Review.md".to_string()),
                database: None,
                title: None,
                properties: Some(properties),
                body: Some(body.to_string()),
                reason: "A weekly review of the books".to_string(),
                change_set: None,
            },
        )
        .unwrap();
        let page = read(root, "Templates/Reading list/Review.md");
        assert_eq!(
            page["text"],
            json!(format!(
                "---\nStarted: \"@{{{{date:iso}}}}\"\nStatus: \"{{{{title}}}}\"\n---\n{body}"
            ))
        );
        assert!(read(root, "Reading list/database.yaml")["text"]
            .as_str()
            .unwrap()
            .contains("templates:\n  default: Review\n"));
    }

    #[test]
    fn read_page_overlays_this_sessions_suggestion() {
        let dir = workspace();
        let root = dir.path();
        let page = read(root, "Garden.md");
        assert_eq!(page["text"], json!("Tomatoes along the fence.\n"));

        let edits = vec![TextEdit {
            find: "fence".to_string(),
            replace: "wall".to_string(),
            reason: None,
        }];
        let args = SuggestEditArgs {
            path: "Garden.md".to_string(),
            base_id: page["base_id"].as_str().unwrap().to_string(),
            edits: Some(edits),
            text: None,
            properties: None,
            reason: "Fix the location".to_string(),
            change_set: None,
        };
        let answer = suggest_edit(root, &agent(), args).unwrap();
        assert!(answer.contains("Fix the location"));

        assert_eq!(
            read(root, "Garden.md")["text"],
            json!("Tomatoes along the wall.\n")
        );
        assert_eq!(fs_read(root, "Garden.md"), "Tomatoes along the fence.\n");
        // Another session sees the page as it is
        let other = Agent {
            name: "Claude Code".to_string(),
            session: "s2".to_string(),
        };
        let text = read_page(
            root,
            &other,
            ReadPageArgs {
                path: "Garden.md".to_string(),
                include_pending: None,
            },
        )
        .unwrap();
        assert!(text.contains("fence"));
    }

    fn fs_read(root: &Path, path: &str) -> String {
        return std::fs::read_to_string(root.join(path)).unwrap();
    }

    #[test]
    fn suggest_edit_sets_properties_and_keeps_other_lines() {
        let dir = workspace();
        let root = dir.path();
        let page = read(root, "Reading list/Dune.md");
        let mut properties = Map::new();
        properties.insert("Status".to_string(), json!("Done"));
        properties.insert("Rating".to_string(), json!(5));
        let args = SuggestEditArgs {
            path: "Reading list/Dune.md".to_string(),
            base_id: page["base_id"].as_str().unwrap().to_string(),
            edits: None,
            text: None,
            properties: Some(properties),
            reason: "Finished it".to_string(),
            change_set: None,
        };
        suggest_edit(root, &agent(), args).unwrap();

        let text = read(root, "Reading list/Dune.md")["text"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(
            text,
            "---\nStatus: Done\nAuthor: Frank Herbert\nRating: 5\n---\nGreat book.\n"
        );
    }

    #[test]
    fn suggest_edit_refuses_ambiguous_finds_and_unknown_bases() {
        let dir = workspace();
        let root = dir.path();
        let page = read(root, "Garden.md");
        let edit = |find: &str, base: &str| SuggestEditArgs {
            path: "Garden.md".to_string(),
            base_id: base.to_string(),
            edits: Some(vec![TextEdit {
                find: find.to_string(),
                replace: "x".to_string(),
                reason: None,
            }]),
            text: None,
            properties: None,
            reason: "Test".to_string(),
            change_set: None,
        };
        let base = page["base_id"].as_str().unwrap();
        assert!(suggest_edit(root, &agent(), edit("o", base))
            .unwrap_err()
            .contains("exactly once"));
        assert!(suggest_edit(root, &agent(), edit("fence", "0000"))
            .unwrap_err()
            .contains("read_page"));
        assert!(suggest_edit(root, &agent(), edit("missing", base)).is_err());
    }

    #[test]
    fn create_page_adds_a_database_row_as_a_suggestion() {
        let dir = workspace();
        let root = dir.path();
        let mut properties = Map::new();
        properties.insert("Status".to_string(), json!("Reading"));
        let args = CreatePageArgs {
            path: None,
            database: Some("Reading list".to_string()),
            title: Some("Piranesi".to_string()),
            properties: Some(properties),
            body: Some("A house of tides.\n".to_string()),
            reason: "Add the next book".to_string(),
            change_set: None,
        };
        create_page(root, &agent(), args).unwrap();

        assert!(!root.join("Reading list/Piranesi.md").exists());
        let listed = list_pages(root, &agent(), ListPagesArgs::default()).unwrap();
        assert!(listed.contains("Reading list/Piranesi.md"));
        let page = read(root, "Reading list/Piranesi.md");
        assert_eq!(
            page["text"],
            json!("---\nStatus: Reading\n---\nA house of tides.\n")
        );
        assert_eq!(page["properties"]["Status"], json!("Reading"));
    }

    #[test]
    fn query_database_and_search_read_the_index() {
        let dir = workspace();
        let root = dir.path();
        let rows = query_database(
            root,
            QueryDatabaseArgs {
                database: "Reading list".to_string(),
                filters: Some(vec![
                    json!({ "property": "Status", "op": "is", "value": "Reading" }),
                ]),
                sorts: None,
                limit: None,
            },
        )
        .unwrap();
        assert!(rows.contains("Dune"), "{rows}");
        let hits = search(
            root,
            SearchArgs {
                text: "tomato".to_string(),
                limit: None,
            },
        )
        .unwrap();
        assert!(hits.contains("Garden.md"), "{hits}");
    }

    #[test]
    fn query_database_reads_view_filters_and_names_mistakes() {
        let dir = workspace();
        let root = dir.path();
        let query = |filters: Vec<Value>| {
            query_database(
                root,
                QueryDatabaseArgs {
                    database: "Reading list".to_string(),
                    filters: Some(filters),
                    sorts: Some(vec![json!({ "property": "Name", "order": "descending" })]),
                    limit: None,
                },
            )
        };
        let rows = query(vec![json!({ "any": [
            { "property": "Status", "is": "Reading" },
            { "property": "Name", "contains": "nothing like this" }
        ] })])
        .unwrap();
        assert!(rows.contains("Dune"), "{rows}");

        let error = query(vec![json!({ "property": "State", "is": "Reading" })]).unwrap_err();
        assert!(
            error.contains("\"State\"") && error.contains("Status"),
            "{error}"
        );
        let error = query(vec![
            json!({ "property": "Status", "op": "equals", "value": "x" }),
        ])
        .unwrap_err();
        assert!(error.contains("\"equals\""), "{error}");
    }

    fn edit_args(base_id: &str, edits: Vec<(&str, &str, Option<&str>)>) -> SuggestEditArgs {
        return SuggestEditArgs {
            path: "Garden.md".to_string(),
            base_id: base_id.to_string(),
            edits: Some(
                edits
                    .into_iter()
                    .map(|(find, replace, reason)| TextEdit {
                        find: find.to_string(),
                        replace: replace.to_string(),
                        reason: reason.map(str::to_string),
                    })
                    .collect(),
            ),
            text: None,
            properties: None,
            reason: "Tidy the garden".to_string(),
            change_set: None,
        };
    }

    #[test]
    fn edits_keep_their_reasons_across_suggestions_in_a_named_set() {
        let dir = workspace();
        let root = dir.path();
        let page = read(root, "Garden.md");
        let mut first = edit_args(
            page["base_id"].as_str().unwrap(),
            vec![("Tomatoes", "Cherry tomatoes", Some("You grow cherry ones"))],
        );
        first.change_set = Some("Plan the garden".to_string());
        suggest_edit(root, &agent(), first).unwrap();

        let page = read(root, "Garden.md");
        let second = edit_args(
            page["base_id"].as_str().unwrap(),
            vec![("fence", "south fence", None)],
        );
        suggest_edit(root, &agent(), second).unwrap();

        let set = changes::session_set(root, "s1").unwrap().unwrap();
        assert_eq!(set.title, "Plan the garden");
        let file = &set.files[0];
        assert_eq!(set.files.len(), 1);
        let reasons: Vec<&str> = file.notes.iter().map(|n| n.reason.as_str()).collect();
        assert_eq!(reasons, ["You grow cherry ones", "Tidy the garden"]);
        let proposed = git::read_blob(root, file.proposed.as_deref().unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(proposed, "Cherry tomatoes along the south fence.\n");
    }

    #[test]
    fn a_suggestion_that_changes_nothing_waits_for_nothing() {
        let dir = workspace();
        let root = dir.path();
        let page = read(root, "Reading list/Dune.md");
        let mut properties = Map::new();
        // Quoted, but the same value
        properties.insert("Status".to_string(), json!("Reading"));
        let answer = suggest_edit(
            root,
            &agent(),
            SuggestEditArgs {
                path: "Reading list/Dune.md".to_string(),
                base_id: page["base_id"].as_str().unwrap().to_string(),
                edits: None,
                text: Some(
                    "---\nStatus: \"Reading\"\nAuthor: Frank Herbert\n---\nGreat book.\n".into(),
                ),
                properties: Some(properties),
                reason: "Mark it as reading".to_string(),
                change_set: None,
            },
        )
        .unwrap();
        assert!(answer.contains("nothing waits"), "{answer}");
        assert!(changes::open_sets(root).unwrap().is_empty());
    }

    #[test]
    fn status_reports_what_the_person_kept() {
        let dir = workspace();
        let root = dir.path();
        let page = read(root, "Garden.md");
        let base = page["base_id"].as_str().unwrap().to_string();
        let args = SuggestEditArgs {
            path: "Garden.md".to_string(),
            base_id: base,
            edits: None,
            text: Some("Peppers.\n".to_string()),
            properties: None,
            reason: "Rewrite".to_string(),
            change_set: None,
        };
        suggest_edit(root, &agent(), args).unwrap();
        suggest_delete(
            root,
            &agent(),
            SuggestDeleteArgs {
                path: "AGENTS.md".to_string(),
                reason: "Unused".to_string(),
                change_set: None,
            },
        )
        .unwrap();
        let set = changes::session_set(root, "s1").unwrap().unwrap();
        changes::keep(root, &set.id, "Garden.md").unwrap();
        changes::undo(root, &set.id, "AGENTS.md").unwrap();

        let status = change_set_status(root, &agent()).unwrap();
        assert!(status.contains("\"kept\""), "{status}");
        assert!(status.contains("\"undone\""), "{status}");
        assert_eq!(fs_read(root, "Garden.md"), "Peppers.\n");
        assert!(root.join("AGENTS.md").exists());
    }

    #[test]
    fn hidden_and_outside_paths_are_refused() {
        let dir = workspace();
        let root = dir.path();
        assert!(read_page(
            root,
            &agent(),
            ReadPageArgs {
                path: ".git/config".to_string(),
                include_pending: None,
            }
        )
        .is_err());
        assert!(read_page(
            root,
            &agent(),
            ReadPageArgs {
                path: "../x.md".to_string(),
                include_pending: None,
            }
        )
        .is_err());
    }

    #[test]
    fn identifies_claude_code_by_its_session() {
        let client = Implementation::new("claude-code", "2.1");
        let agent = identify(Some(&client), 7);
        assert_eq!(agent.name, "Claude Code");
        assert!(!agent.session.is_empty());
    }

    #[test]
    fn yaml_values_quote_only_when_needed() {
        assert_eq!(yaml_value(&json!("Done"), false), "Done");
        assert_eq!(yaml_value(&json!("2026-11-27"), false), "2026-11-27");
        assert_eq!(yaml_value(&json!("[[Health]]"), false), "\"[[Health]]\"");
        assert_eq!(yaml_value(&json!("yes"), false), "\"yes\"");
        assert_eq!(yaml_value(&json!("42"), false), "\"42\"");
        assert_eq!(yaml_value(&json!(["a", "b, c"]), false), "[a, \"b, c\"]");
        assert_eq!(yaml_value(&json!(true), false), "true");
    }

    #[test]
    fn yaml_values_that_a_reader_would_turn_into_numbers_or_booleans_are_quoted() {
        for text in [
            "0x1F", "0o17", "0b101", "01067", "1_000", "1e3", ".inf", "-.inf", ".NaN", "10:30",
            "y", "N", "On", "~",
        ] {
            assert_eq!(
                yaml_value(&json!(text), false),
                format!("\"{text}\""),
                "{text}"
            );
        }
        for text in [
            "Done",
            "2026-11-27",
            "2026-W48",
            "v1.2",
            "0xford",
            "Room 101",
        ] {
            assert_eq!(yaml_value(&json!(text), false), text, "{text}");
        }
    }

    fn schema_edit(
        root: &Path,
        agent: &Agent,
        base_id: &str,
        text: &str,
    ) -> Result<String, String> {
        return suggest_edit(
            root,
            agent,
            SuggestEditArgs {
                path: "Reading list/database.yaml".to_string(),
                base_id: base_id.to_string(),
                edits: None,
                text: Some(text.to_string()),
                properties: None,
                reason: "Bring over views".to_string(),
                change_set: Some(format!("Views from {}", agent.session)),
            },
        );
    }

    #[test]
    fn writes_name_other_sessions_suggestions_and_can_build_on_them() {
        let dir = workspace();
        let root = dir.path();
        let schema = fs_read(root, "Reading list/database.yaml");
        let base = read(root, "Reading list/database.yaml")["base_id"]
            .as_str()
            .unwrap()
            .to_string();
        let other = Agent {
            name: "Claude".to_string(),
            session: "s2".to_string(),
        };
        let options = schema.replace("[Reading, Done]", "[Reading, Done, Dropped]");
        schema_edit(root, &other, &base, &options).unwrap();

        let answer = schema_edit(
            root,
            &agent(),
            &base,
            &format!("{schema}views:\n  - name: Inbox\n"),
        )
        .unwrap();
        assert!(
            answer.contains("\u{201c}Views from s2\u{201d} from Claude")
                && answer.contains("include_pending"),
            "{answer}"
        );

        // Read as usual, the page has this session's suggestion and lists the other
        let page = read(root, "Reading list/database.yaml");
        assert!(page["text"].as_str().unwrap().contains("views:"), "{page}");
        assert_eq!(
            page["others_pending"][0]["change_set"],
            json!("Views from s2")
        );
        let read_with_pending = || -> Value {
            let text = read_page(
                root,
                &agent(),
                ReadPageArgs {
                    path: "Reading list/database.yaml".to_string(),
                    include_pending: Some(true),
                },
            )
            .unwrap();
            return serde_json::from_str(&text).unwrap();
        };
        let page = read_with_pending();
        assert_eq!(page["text"], json!(options));

        let built = format!("{options}views:\n  - name: Inbox\n");
        let answer =
            schema_edit(root, &agent(), page["base_id"].as_str().unwrap(), &built).unwrap();
        assert!(
            answer.contains("It builds on \u{201c}Views from s2\u{201d}"),
            "{answer}"
        );
        assert!(!answer.contains("include_pending"), "{answer}");
        // Once it builds on the other, include_pending reads this session's suggestion
        assert_eq!(read_with_pending()["text"], json!(built));
        let set = changes::session_set(root, "s1").unwrap().unwrap();
        assert_eq!(set.files.len(), 1);
    }

    #[test]
    fn suggested_views_name_unknown_properties_views_and_databases() {
        let dir = workspace();
        let root = dir.path();
        let schema = fs_read(root, "Reading list/database.yaml");
        let base = read(root, "Reading list/database.yaml")["base_id"]
            .as_str()
            .unwrap()
            .to_string();
        let with_view = |view: &str| format!("{schema}views:\n  - name: Inbox\n{view}");

        let error = schema_edit(
            root,
            &agent(),
            &base,
            &with_view("    columns: [Status, Stauts, Author]\n"),
        )
        .unwrap_err();
        assert!(
            error.contains("view \u{201c}Inbox\u{201d}")
                && error.contains("\"Stauts\", \"Author\"")
                && error.contains("Name (the title), Status"),
            "{error}"
        );
        let error =
            schema_edit(root, &agent(), &base, &with_view("    group_by: Shelf\n")).unwrap_err();
        assert!(error.contains("\"Shelf\""), "{error}");
        let error = schema_edit(
            root,
            &agent(),
            &base,
            &with_view("    sort:\n      - property: Rating\n"),
        )
        .unwrap_err();
        assert!(error.contains("\"Rating\""), "{error}");
        // A property the same suggestion adds counts
        let added = format!(
            "{schema}  - name: Rating\n    type: number\nviews:\n  - name: Inbox\n    columns: [Name, Rating]\n    group_by: {{ property: Status }}\n"
        );
        schema_edit(root, &agent(), &base, &added).unwrap();

        // A kioku-view block in a page, checked against the views the session suggested
        let page = read(root, "Garden.md");
        let block = |yaml: &str| SuggestEditArgs {
            path: "Garden.md".to_string(),
            base_id: page["base_id"].as_str().unwrap().to_string(),
            edits: None,
            text: Some(format!("Tomatoes.\n\n```kioku-view\n{yaml}```\n")),
            properties: None,
            reason: "Show the books".to_string(),
            change_set: None,
        };
        suggest_edit(
            root,
            &agent(),
            block("database: Reading list\nview: Inbox\ncolumns: [Rating]\n"),
        )
        .unwrap();
        let error = suggest_edit(
            root,
            &agent(),
            block("database: Reading list\ncolumns: [Pages]\n"),
        )
        .unwrap_err();
        assert!(
            error.contains("\"Pages\"") && error.contains("Rating"),
            "{error}"
        );
        let error = suggest_edit(
            root,
            &agent(),
            block("database: Reading list\nview: Later\n"),
        )
        .unwrap_err();
        assert!(
            error.contains("\"Later\"") && error.contains("Inbox"),
            "{error}"
        );
        let error = suggest_edit(root, &agent(), block("database: Films\n")).unwrap_err();
        assert!(error.contains("\"Films\""), "{error}");
    }

    #[test]
    fn views_already_in_the_file_are_not_the_agents_errors() {
        let dir = workspace();
        let root = dir.path();
        let schema = format!(
            "{}views:\n  - name: Old\n    columns: [Gone]\n",
            fs_read(root, "Reading list/database.yaml")
        );
        files::write(root, "Reading list/database.yaml", &schema).unwrap();
        trust::trust_current(root, &["Reading list/database.yaml".to_string()]).unwrap();
        let base = read(root, "Reading list/database.yaml")["base_id"]
            .as_str()
            .unwrap()
            .to_string();
        schema_edit(
            root,
            &agent(),
            &base,
            &format!("{schema}  - name: New\n    columns: [Status]\n"),
        )
        .unwrap();
    }

    #[test]
    fn create_page_makes_the_yaml_files_kioku_reads_and_refuses_others() {
        let dir = workspace();
        let root = dir.path();
        let create = |path: &str, body: &str| {
            create_page(
                root,
                &agent(),
                CreatePageArgs {
                    path: Some(path.to_string()),
                    database: None,
                    title: None,
                    properties: None,
                    body: Some(body.to_string()),
                    reason: "Set up".to_string(),
                    change_set: None,
                },
            )
        };
        create("kioku.yaml", "journal: Journal\n").unwrap();
        create(
            "Films/database.yaml",
            "properties:\n  - name: Seen\n    type: checkbox\n",
        )
        .unwrap();
        create("Plans/v1.2", "Next steps\n").unwrap();
        let error = create("Notes.txt", "Plain\n").unwrap_err();
        assert!(
            error.contains("Notes.txt") && error.contains("kioku.yaml"),
            "{error}"
        );
        assert!(create("Films 2/database.yaml", "properties: [").is_err());

        let set = changes::session_set(root, "s1").unwrap().unwrap();
        let paths: Vec<&str> = set.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(
            paths,
            ["kioku.yaml", "Films/database.yaml", "Plans/v1.2.md"]
        );
    }

    #[test]
    fn set_properties_fills_an_empty_frontmatter_block() {
        let mut properties = Map::new();
        properties.insert("Status".to_string(), json!("Done"));

        assert_eq!(
            set_properties("---\n---\nBody\n", &properties),
            "---\nStatus: Done\n---\nBody\n"
        );
        assert_eq!(
            set_properties("---\nA: 1\n---\nBody\n", &properties),
            "---\nA: 1\nStatus: Done\n---\nBody\n"
        );
    }
}
