//! `kioku mcp`: an MCP server on stdin and stdout for agents such as Claude Code.
//!
//! It runs without the app: reading goes straight to the workspace's files and index, and writes go to its files
//! through `pages::apply`, the app's own pipeline, credited to the agent's session (see `changes::agent_edits`). The
//! person sees them in the app's Changes under the agent's avatar, and discards them or lets them become a version.
//! The workspace is `KIOKU_WORKSPACE`, or the one last opened in the app.

use crate::common::format_words;
use crate::environment::configs::app;
use crate::environment::git;
use crate::modules::agents::{checks, seen};
use crate::modules::changes::agent_edits::{self, Agent};
use crate::modules::database::definition;
use crate::modules::database::filter_input;
use crate::modules::database::query::{self, RowQuery};
use crate::modules::database::schema::Schemas;
use crate::modules::database::view_query::{self, ViewDatabase, ViewSource};
use crate::modules::files::names::free_path;
use crate::modules::files::names::is_database;
use crate::modules::pages::apply::{self, Author, Base, Done, Merge, Op, Wrote};
use crate::modules::pages::blocks::{self as page_blocks, EmbedTarget};
use crate::modules::templates::{self, repeats};
use crate::modules::{files, index};
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::names::{self, database_of, is_database_file, is_page, NameStyle};
use kioku_format::title;
use kioku_format::versions::{Family, TAG_KEY};
use kioku_format::{frontmatter, yaml};
use kioku_markdown::{walk, BlockKind};
use rmcp::handler::server::{router::tool::ToolRouter, wrapper::Parameters};
use rmcp::model::{CallToolResult, ContentBlock, Implementation, ServerCapabilities, ServerConfig};
use rmcp::schemars::{self, JsonSchema};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{tool, tool_handler, tool_router, ServerHandler, ServiceExt};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const INSTRUCTIONS: &str = "Kioku is the person's notes app: Markdown pages and databases in a git repository. \
Call get_guide first. The write tools change the workspace's files at once, and Kioku shows each change as yours, \
under your name, until it is in a version; the person can discard it there. Use the tools rather than editing \
files directly, and give every write a short reason. read_page returns base_id, which edit_page needs.";

/// Added to the instructions and the guide of `kioku mcp --read-only`
const READ_ONLY: &str =
    "This connection is read-only: Kioku offers only the tools that read, and changes nothing. \
When a task needs a change, tell the person; they connect Kioku without Read only for that.";

const RULES: &str = "# Working in Kioku

- Read with list_pages, read_page, search and query_database.
- A folder with a database.yaml is a database: each `.md` file in it is a row, with its properties in YAML frontmatter under the names and types the database.yaml declares. Any other `.md` file is a page, and folders group pages. The workspace's AGENTS.md, at the end of this guide, says how this one is laid out.
- Change pages with edit_page, create_page, create_from_template, rename_page, move_page and delete_page. Each writes the workspace's files at once. Kioku shows the change in its Changes list under your name until it is in a version, and the person can discard it there or revert the version later.
- A page's title is `title:` in its frontmatter, and a database row's Name; its file name is a slug of the title: `garden-plan.md` for \"Garden plan\". A title holds date mentions and page links as text does, such as `title: \"Notes for @2026-12-02\"` or `title: Review of [[van/wiring]]`, and its file name is a slug of its words, the day as written and a link as its page's title. create_page with a title names the file and writes `title:` for you. A page without `title:` takes its title from its file name.
- rename_page and move_page work as a rename in the app does: a page's folder of subpages and images (`trip/` beside `trip.md`), favorites and a database's templates in its `_templates/` folder move with it, and links, relative image paths and database names follow.
- Link to a page by its path from the workspace's root without `.md`: `[[ideas/garden-plan]]`, also in properties. A link names the page at that path. Links other tools wrote by a file name, a path's end, a title or an alias still name their page, but write the full path. A view's `database:` names a database by its folder's path.
- Pass the base_id from read_page to edit_page. When the page changed since you read it, your edit is merged with those changes; where both change the same or neighboring lines it is refused, and you read the page again. An edit that leaves a page as it was changes nothing.
- create_page makes pages, and also the YAML files Kioku reads: `kioku.yaml` and a database's `database.yaml`, with their text as body. A path without an extension becomes a page.
- Views you add or change in a database.yaml or a ```kioku-view block are checked like query_database's filters: unknown properties in filter, sort, group_by and columns, unknown views and databases are errors listing what exists.
- An embed you add, `![[page]]` or `![[page#^id]]` on a line of its own, must show something, and an anchor `^id` may be on one block of a page only; edit_page refuses either with what to fix.
- read_page of a database.yaml adds `diagnostics`: what Kioku reads differently from what the file says, such as keys it doesn't know, which stay as written, or a view naming a property the database doesn't have. A new database.yaml or kioku.yaml starts with `$kioku: database@1` or `$kioku: workspace@1`, its format; keep that line.
- Prefer small find/replace edits over full text, and keep the page's wording and formatting where you weren't asked to change it.
- A page write that breaks its Markdown is refused with the line: a `:::` container left open, a `:::` line that closes nothing, a code fence left open, or frontmatter that doesn't read as YAML. Problems the page already had don't count.
- A whole text for edit_page that would remove half or more of the page's text is refused unless you pass `allow_removing: true`. Pass it only when the person asked for that removal; otherwise change the page with edits.
- Set database properties with `properties`, such as {\"Status\": \"Done\"}; null removes one.
- A page's icon and cover are `icon` (an emoji) and `cover` in its frontmatter, set like properties: {\"icon\": \"🧭\"}. A database's are top-level keys of its database.yaml.
- Give every write a short reason, written for the person: what changes and why. Name your whole work once with `summary`, such as \"Bring over the Notion views\"; Kioku saves your changes as a version of their own under that name, else under your first reason.
- Editing files directly also shows in Kioku, but credited to Outside Kioku, without your name or reasons. Use the tools.
- Don't commit: Kioku makes the versions.

# Dates

A date in text is a mention, like Notion's @Today: `@` and an ISO date. A day `@2026-12-02`, a day and time `@2026-12-02T09:30`, or a range `@2026-11-23/2026-11-29`, each end with or without a time. The app shows it as Today, Tomorrow, Yesterday or the day, so write the date, never the words. Dates are in the person's time zone. The `@` starts a word: `me@2026-12-02.com` stays text, as does anything in code. A page mention is a page link, `[[Page]]`.

# Templates

A database's templates are pages in its `_templates/` folder, such as `meetings/_templates/standup.md`, made with create_page. A template's frontmatter presets a new row's properties and its body becomes the row's body. `templates:` in the database's database.yaml names the default one and the ones that repeat:

```yaml
templates:
  default: standup # New starts from <database>/_templates/standup.md
  repeat:
    - template: standup
      every: day # day, week, month, quarter or year
    - template: planning
      every: week
      on: [monday] # days of the week; for a month, the day of the month: on: 1
      at: '08:00' # optional: due from this time of day
```

Kioku makes each repeat's page for today or the current period when it is due, named by its day or period, such as 2026-11-27 or 2026-W48, and sets the database's first date property to the day or period, while the app is open and before your tool calls. create_from_template makes a row from a template the way New in the app does: {\"database\": \"Meetings\"} makes a row from the default template; for a template that repeats and no `title`, it makes today's page, or the current period's, as the repeat would, such as today's standup, or says it is there already; `at` names another day. With a `title`, it makes a row of that name. `{{date:iso}}` in a template, in frontmatter and body, fills in as the day a page is made for, such as 2026-11-27, and `@{{date:iso}}` is a mention of that day, Notion's @Today, so each page mentions its own day; a template titled with it gives a new page that day's mention as its title. A ```kioku-view block in a template that filters on `$this` means the new page.

# Block links, embeds and synced blocks

A block is named by an anchor, ` ^id` at the end of the line its attributes go on: `The fuse list is behind the seat. ^fuses`, `## Fuses ^fuses`, `- An item ^item`, `> [!tip] Title ^tip`, `:::toggle Plan ^plan`, a fence's first line ```` ```bash ^setup ````. Add one only to a block you link to or embed, never change one, and make it from the block's first three words, lowercased ASCII joined by `-`, with `-2` when the page has it. A table, divider or equation takes none: wrap it in a synced block.

- `[[van/wiring#^fuses]]` links to that block. `![[van/wiring#^fuses]]` on a line of its own shows the block there, as it is now, and `![[van/wiring]]` the whole page. The page holding an embed holds none of what it shows, so change the original, never the embed. read_page lists what each embed of a page shows under `embeds`.
- A synced block, as Notion's, is the original wrapped in `:::synced ^id` … `:::`, and each copy an embed of it: `![[life/commitment#^read-my-commitment]]`.
- A view inside a synced block keeps its settings in the original's fence, and its `$this` is the page holding the original.

# Blocks

Write each block as its example shows, never as HTML such as `<details>`, which pages show as raw HTML. A container, `:::name Title` on a line, its blocks, then `:::`, holds Markdown; the outer of nested containers takes the longer fence: `::::toggle Outer` around `:::toggle Inner`, and one holding a line of colons, as in a code sample, takes more colons than that line. A fence such as ```kioku-view@1 holds YAML; keep its `@1`. A block written by a newer Kioku, with a higher `@N`, is kept as it is: never rewrite one.

{blocks}

# Colors and attributes

Notion's colors and a callout's emoji are Pandoc attributes, `{key=value}`:

- Text: `[some text]{color=red}` or `[some text]{background=yellow}`, and `==text==` for a plain highlight.
- A block: `{color=blue}` or `{background=gray}` after a space at the end of its first line: `A line {color=blue}`, `## Plans {background=gray}`, `- Item {color=green}`, `> Quoted {color=gray}`, `:::toggle More {color=purple}`.
- A callout: `> [!note] Title {background=red icon=🌱}`, or `> [!tip] {icon=🌱}` without a title, then its body on `> ` lines. The kind (note, tip, important, warning, caution) stays in `[!…]` and sets its emoji; `icon` gives it another. Its background is Notion's gray unless it has one.

Colors: {colors}. A block or text has a color or a background, not both. Quote values with spaces: `icon=\"a b\"`. Keep attributes you don't know as they are written.

# Views

Views live in a database's database.yaml under `views:`, and a page shows one with a ```kioku-view block. Both read like sentences:

```yaml
views:
  - name: Upcoming
    type: gallery # {layouts}
    filter:
      - property: Date
        on_or_after: today
      - any:
          - property: Stage
            in_group: doing
          - property: Name
            contains: draft
    sort:
      - property: Date
        order: ascending
    group_by:
      property: Status
      hide_empty: false # a table, list or gallery hides empty groups without it, a board shows them
    columns: [Status, Date] # shown properties in order
  - name: By status
    type: board # a column per group_by value; hidden lists the groups left out, null for no value
    group_by: { property: Status, hidden: [Archived] }
    sub_group: Area # a row of columns per value; a table or list nests it in each group
```

A ```kioku-view block takes `database:` (its folder) and `view:` (a saved view's name), and the same `type`, `filter`, `sort`, `group_by` and `columns`: its filter adds to the view's, the others replace the view's for that block. `group_by: none` turns a view's grouping off. `$this` in a filter is the page showing the block, as in `contains: $this`. `limit` is how many rows it shows before Load more, 10 when left out. A block with tabs, like a Notion linked view's, has `tabs:`, a list of views with these keys and a `name:` each, its label; a tab without `database:` shows the block's.

Filter operators: {operators}. at_least and at_most take numbers; after, before, on_or_after and on_or_before take dates: YYYY-MM-DD, {days}; between takes dates as { start, end }; within takes {windows}; in_group takes a status group, {groups}; is_empty takes true or false. is, is_not, contains and does_not_contain take a list for any or none of several values. `Name` is the title. query_database takes the same filters.
";

// MARK: - Workspace and identity

/// Where the app remembers the last workspace, so `kioku mcp` finds it with the app closed: `KIOKU_STATE_DIR`, or
/// the build's own folder in Application Support. Rust's tests keep theirs in a temporary folder, so the workspaces
/// they open are never this device's.
pub fn state_dir() -> PathBuf {
    if cfg!(test) {
        return std::env::temp_dir().join("kioku-test-state");
    }
    return state_dir_from(
        std::env::var("KIOKU_STATE_DIR").ok(),
        cfg!(debug_assertions),
    );
}

fn state_dir_from(set: Option<String>, is_debug: bool) -> PathBuf {
    return set
        .filter(|dir| !dir.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| support_dir(is_debug));
}

/// The folder in Application Support of debug builds or of the release app
fn support_dir(is_debug: bool) -> PathBuf {
    let home = PathBuf::from(std::env::var("HOME").unwrap_or_default());
    return home
        .join("Library")
        .join("Application Support")
        .join(app::app_id(is_debug));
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
    if !git::is_repository(&path) {
        return Err(format!(
            "{} isn't a Kioku workspace. Open it in Kioku first.",
            path.display()
        ));
    }
    return Ok(path);
}

/// The agent's name and session: Claude Code's session id when it passes one, else one per process
fn identify(client: Option<&Implementation>, started: u64) -> Agent {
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
    /// `Name` is the title. An item can instead be {"any": [...]} or {"all": [...]}, nested to any depth. The
    /// operators and what each takes are get_guide's "Views". Examples:
    /// {"property": "Date", "on_or_after": "today"}, {"property": "Date", "within": "next_7_days"},
    /// {"any": [{"property": "Stage", "in_group": "doing"}, {"property": "Name", "contains": "draft"}]}.
    /// {"property": "Status", "op": "is", "value": "Done"} works too. Unknown properties, operators and values
    /// are errors that name them.
    pub filters: Option<Vec<Value>>,
    /// Sorts in order: {"property": "Rating", "order": "descending"}, or {"property": "Rating", "descending": true}
    pub sorts: Option<Vec<Value>>,
    /// A saved view's name, such as "Inbox": its rows as the person sees them, in its order and groups, with
    /// `filters` added and `sorts` replacing its own. The answer lists the properties it shows as `columns`.
    pub view: Option<String>,
    /// At most this many rows, 100 by default
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct TextEdit {
    /// Text that appears exactly once in the page
    pub find: String,
    pub replace: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct EditPageArgs {
    pub path: String,
    /// The base_id read_page returned
    pub base_id: String,
    /// Find and replace edits, applied in order
    pub edits: Option<Vec<TextEdit>>,
    /// The page's whole new text, instead of edits
    pub text: Option<String>,
    /// With `text`: write it even when it removes half or more of the page's text, which is refused otherwise
    pub allow_removing: Option<bool>,
    /// Properties to set in the frontmatter; null removes one
    pub properties: Option<Map<String, Value>>,
    /// Why, in a sentence for the person
    pub reason: String,
    /// A name for your whole work in this session, such as "Bring over the Notion views", which names its version.
    /// Give it once; it stays.
    pub summary: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CreatePageArgs {
    /// Path of the new page, such as "Ideas/Garden.md". Or give database and title.
    pub path: Option<String>,
    /// A database folder, to add a row
    pub database: Option<String>,
    /// The row's title, which names its file as the app names pages: characters such as / or : become spaces
    pub title: Option<String>,
    pub properties: Option<Map<String, Value>>,
    /// Markdown below the properties
    pub body: Option<String>,
    pub reason: String,
    /// A name for your whole work in this session, such as "Bring over the Notion views", which names its version.
    /// Give it once; it stays.
    pub summary: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CreateFromTemplateArgs {
    /// The database folder, such as "Meetings", or its folder name when only one database has it
    pub database: String,
    /// The template's name in the database's `_templates/` folder, such as "standup". The database's default when left
    /// out.
    pub template: Option<String>,
    /// The day the template's variables mean: YYYY-MM-DD, today, yesterday or tomorrow. Today when left out.
    pub at: Option<String>,
    /// The page's name. Leave it out for a template that repeats, to make its page for that day or period, named
    /// and dated as the repeat would.
    pub title: Option<String>,
    /// Properties to set over the template's presets
    pub properties: Option<Map<String, Value>>,
    pub reason: String,
    /// A name for your whole work in this session, such as "Bring over the Notion views", which names its version.
    /// Give it once; it stays.
    pub summary: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RenamePageArgs {
    pub path: String,
    /// The new path, such as "Ideas/Garden plan.md"; a page's `.md` can be left out
    pub to: String,
    pub reason: String,
    /// A name for your whole work in this session, such as "Bring over the Notion views", which names its version.
    /// Give it once; it stays.
    pub summary: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct MovePageArgs {
    pub path: String,
    /// The folder to move it into, such as "Archive", or "" for the top level. It keeps its name, with " 2" added
    /// when the name is taken there.
    pub folder: String,
    pub reason: String,
    /// A name for your whole work in this session, such as "Bring over the Notion views", which names its version.
    /// Give it once; it stays.
    pub summary: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DeletePageArgs {
    pub path: String,
    pub reason: String,
    /// A name for your whole work in this session, such as "Bring over the Notion views", which names its version.
    /// Give it once; it stays.
    pub summary: Option<String>,
}

// MARK: - Tools as plain functions

fn to_json(value: &Value) -> String {
    return serde_json::to_string_pretty(value).unwrap_or_default();
}

/// Refuses paths outside the workspace or inside hidden folders such as `.git`
fn page_path(root: &Path, path: &str) -> Result<String, String> {
    let path = path.trim().trim_start_matches("./").to_string();
    files::resolve(root, &path)?;
    if files::is_hidden_path(&path) {
        return Err(format!("{path} is hidden from agents"));
    }
    return Ok(path);
}

/// The window's blocks as its registry describes them, written by `src/modules/editor/blocks/registry-data.test.ts`
/// as the bindings are, so the guide teaches each block as the editor reads it
const BLOCKS: &str = include_str!("blocks.gen.json");

/// What the guide takes of a block of `BLOCKS`
#[derive(Deserialize)]
struct GuideBlock {
    label: String,
    description: String,
    /// Markdown as a page holds it, each ending with a line ending
    examples: Vec<String>,
}

/// The blocks of `BLOCKS` as the guide's section: each block's name, what it is for and its examples
fn guide_blocks() -> String {
    let blocks: Vec<GuideBlock> = serde_json::from_str(BLOCKS).unwrap_or_default();
    let mut out = String::new();
    for block in blocks {
        out.push_str(&format!("## {}\n\n{}\n\n", block.label, block.description));
        for example in &block.examples {
            // A fence longer than any run of backticks inside, so an example holding a fence stays whole
            let longest = example.split(|c| c != '`').map(str::len).max().unwrap_or(0);
            let fence = "`".repeat((longest + 1).max(3));
            out.push_str(&format!("{fence}md\n{example}{fence}\n\n"));
        }
    }
    return out.trim_end().to_string();
}

/// `RULES` with Rust's own lists filled in, so what the guide teaches is what the reader takes: the layouts
/// (`ViewType`), the filter operators, relative days and windows, the status groups, the attributes' colors and the
/// window's blocks
fn guide_rules() -> String {
    use crate::modules::database::dates::{RELATIVE_DAYS, WINDOWS};
    use kioku_format::database::StatusGroup;
    let operators: Vec<&str> = filter_input::OPERATORS
        .iter()
        .map(|(name, _)| *name)
        .collect();
    let days: Vec<&str> = RELATIVE_DAYS.iter().map(|day| day.name).collect();
    let groups: Vec<&str> = StatusGroup::ALL.iter().map(|group| group.name()).collect();
    return RULES
        .replace("{layouts}", &format_words::view_types())
        .replace("{operators}", &format_words::listed(&operators, "and"))
        .replace("{days}", &format_words::listed(&days, "or"))
        .replace("{windows}", &format_words::listed(WINDOWS, "or"))
        .replace("{groups}", &format_words::listed(&groups, "or"))
        .replace(
            "{colors}",
            &format_words::listed(kioku_markdown::COLORS, "or"),
        )
        .replace("{blocks}", &guide_blocks());
}

pub fn get_guide(root: &Path, is_read_only: bool) -> Result<String, String> {
    let agents = std::fs::read_to_string(root.join("AGENTS.md")).unwrap_or_default();
    let read_only = if is_read_only {
        format!("{READ_ONLY}\n\n")
    } else {
        String::new()
    };
    let rules = guide_rules();
    return Ok(format!(
        "{read_only}{rules}\nWorkspace: {}\n\n{agents}",
        root.display()
    ));
}

pub fn list_pages(root: &Path, args: ListPagesArgs) -> Result<String, String> {
    let prefix = args
        .folder
        .map(|f| format!("{}/", f.trim_matches('/')))
        .filter(|f| f != "/");
    let entries = files::list(root)?;
    let is_inside = |path: &str| prefix.as_ref().is_none_or(|p| path.starts_with(p.as_str()));
    let pages: Vec<&str> = entries
        .iter()
        .filter(|e| !e.is_dir && is_page(&e.path) && is_inside(&e.path))
        .map(|e| e.path.as_str())
        .collect();
    let databases: Vec<String> = entries
        .iter()
        .filter(|e| !e.is_dir && is_inside(&e.path))
        .filter_map(|e| database_of(&e.path).map(str::to_string))
        .collect();
    return Ok(to_json(&json!({
        "pages": pages,
        "databases": databases,
    })));
}

pub fn read_page(root: &Path, args: ReadPageArgs) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let Some(base_id) = agent_edits::disk_blob(root, &path)? else {
        return Err(format!("No page at {path}. list_pages shows what exists."));
    };
    let text = files::read(root, &path)?;
    if let Some(folder) = database_of(&path) {
        // A database's file with what Kioku reads differently from what it says, such as a view naming a
        // property the database doesn't have
        let schemas = Schemas::load(root)?;
        let diagnostics = schemas
            .definition(folder)
            .map(|read| definition::database(folder, &read, &schemas).diagnostics)
            .unwrap_or_default();
        return Ok(to_json(&json!({
            "path": path,
            "base_id": base_id,
            "text": text,
            "diagnostics": diagnostics,
        })));
    }
    let (properties, _) = frontmatter::parse(&text);
    let mut answer = json!({
        "path": path,
        "title": title::read(&path, &text).written,
        "base_id": base_id,
        "properties": properties,
        "text": text,
    });
    let embeds = embeds_shown(root, &path, &text)?;
    if !embeds.is_empty() {
        answer["embeds"] = Value::Array(embeds);
    }
    return Ok(to_json(&answer));
}

/// What each embed block of the page shows, one level deep: its line, and the Markdown of the page or block it
/// shows with that page's path, or why it shows nothing
fn embeds_shown(root: &Path, path: &str, text: &str) -> Result<Vec<Value>, String> {
    let document = kioku_markdown::parse(text);
    let mut out = Vec::new();
    for embed in kioku_markdown::embeds(&document) {
        let line = embed.span.of(text);
        let shown = page_blocks::read_embed(root, path, &embed_link(&embed), &[])?;
        let copy = match &shown {
            EmbedTarget::Block { text, span, .. } => page_blocks::copy_of(text, (*span).into()),
            EmbedTarget::Page { text, .. } => page_blocks::copy_of_page(text),
            _ => Ok(String::new()),
        };
        let value = match shown {
            EmbedTarget::Block { path, .. } | EmbedTarget::Page { path, .. } => json!({
                "embed": line,
                "from": path,
                "shows": copy?,
            }),
            other => json!({ "embed": line, "missing": missing_embed(&other) }),
        };
        out.push(value);
    }
    return Ok(out);
}

/// An embed's text between `[[` and `]]` without its label
fn embed_link(embed: &kioku_markdown::Embed) -> String {
    return match &embed.anchor {
        Some(anchor) => format!("{}#^{anchor}", embed.target),
        None => embed.target.clone(),
    };
}

/// Why an embed shows nothing, in words for the agent
fn missing_embed(target: &EmbedTarget) -> String {
    return match target {
        EmbedTarget::BlockMissing {
            path,
            anchor,
            found_in: Some(found_in),
        } => format!(
            "{path} has no block ^{anchor}; {found_in} has one, so the embed may mean that page"
        ),
        EmbedTarget::BlockMissing { path, anchor, .. } => format!("{path} has no block ^{anchor}"),
        EmbedTarget::Missing { target } => format!("no page is {target}"),
        EmbedTarget::Ambiguous { paths } => {
            format!(
                "more than one page fits: {}; write the full path",
                paths.join(", ")
            )
        }
        EmbedTarget::Cycle => "it would show the page inside itself".to_string(),
        EmbedTarget::TooDeep => "it is too deep".to_string(),
        EmbedTarget::Block { .. } | EmbedTarget::Page { .. } => String::new(),
    };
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
            "{} isn't a database. list_pages lists them.",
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
    let mut query: RowQuery = serde_json::from_value(json!({
        "folder": folder,
        "filters": filters,
        "sorts": sorts,
        "limit": args.limit.unwrap_or(100).min(1000),
    }))
    .map_err(|e| format!("Filters or sorts don't fit: {e}"))?;
    // A saved view's rows as the person sees them, the same query the window asks for
    let mut columns = None;
    if let Some(name) = &args.view {
        let read = schemas.definition(&folder).unwrap_or_default();
        let database = definition::database(&folder, read.as_ref(), &schemas);
        if !database.views.iter().any(|v| &v.name == name) {
            let names: Vec<&str> = database.views.iter().map(|v| v.name.as_str()).collect();
            return Err(format!(
                "{folder} has no view {name:?}. Its views: {}.",
                names.join(", ")
            ));
        }
        let source = ViewSource::Saved {
            name: Some(name.clone()),
        };
        let shown = view_query::view_query(
            &folder,
            &ViewDatabase::from(&database),
            &source,
            None,
            None,
            None,
        );
        let mut view = shown.query;
        view.filters.append(&mut query.filters);
        if !query.sorts.is_empty() {
            view.sorts = std::mem::take(&mut query.sorts);
        }
        view.limit = query.limit;
        query = view;
        columns = Some(shown.columns);
    }
    let page = index::with_index(root, |conn| query::query_rows(conn, root, &query))?;
    let mut answer = json!({
        "matching": page.matching,
        "total": page.total,
        "rows": page.rows,
    });
    if let Some(columns) = columns {
        answer["columns"] = json!(columns);
    }
    return Ok(to_json(&answer));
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

/// `text` with `properties` set line by line as the window sets them, its dates included (`apply::with_properties`)
fn with_properties(
    path: &str,
    text: &str,
    properties: &Map<String, Value>,
) -> Result<String, String> {
    return apply::with_properties(text, properties.clone(), &[], &[], &[])
        .map_err(|refusal| format_words::refusal(refusal, path));
}

/// What a write did, for the agent
fn reply(path: &str, wrote: Wrote) -> String {
    return match wrote {
        Wrote::Unchanged => format!("{path} already reads like this, so nothing changed."),
        Wrote::Merged | Wrote::Replaced => format!(
            "Written. {path} had changed since you read it, so your edit was merged with those changes; read it again before the next edit. It shows in Kioku's Changes as yours until it is in a version."
        ),
        Wrote::Written => "Written. It shows in Kioku's Changes as yours until it is in a version, and the person can discard it there.".to_string(),
    };
}

/// The agent as the author of a write, with its reason and the name of its session's work
fn author(agent: &Agent, reason: String, summary: Option<String>) -> Author {
    return Author::Agent {
        agent: agent.clone(),
        reason,
        summary,
    };
}

/// Writes `text` through `pages::apply` and tells the agent how it went
fn write(
    root: &Path,
    author: &Author,
    path: &str,
    text: String,
    base: Base,
) -> Result<String, String> {
    let op = Op::Write {
        path: path.to_string(),
        text,
        base,
        merge: Merge::Refuse,
    };
    return match apply::apply_one(root, author, op).map_err(|e| e.message)? {
        Done::Wrote(wrote) => Ok(reply(path, wrote)),
        Done::Moved(relocated) => Ok(retitled(&relocated)),
        _ => Ok(reply(path, Wrote::Written)),
    };
}

/// The reply to an edit whose new title renamed the page
fn retitled(relocated: &apply::Relocated) -> String {
    let mut out = reply(&relocated.path, Wrote::Written);
    if !relocated.moves.is_empty() {
        out.push_str(&format!(
            " Its new title renamed it to {}, and links to it follow.",
            relocated.path
        ));
    }
    return out;
}

fn require_reason(reason: &str) -> Result<String, String> {
    let reason = reason.trim();
    if reason.is_empty() {
        return Err("Give a reason: what this changes and why, for the person".to_string());
    }
    return Ok(reason.to_string());
}

/// The id and text of the blob `base_id` names. Only a blob's full hex id is taken, as read_page returns it: a
/// revision such as `HEAD:Plan.md` or a branch would let an edit merge from a version the agent never read.
fn base_blob(root: &Path, path: &str, base_id: &str) -> Result<(String, String), String> {
    let id = base_id.trim();
    let resend = format!("Read {path} with read_page and send the base_id it returns");
    let is_object_id = matches!(id.len(), 40 | 64) && id.bytes().all(|b| b.is_ascii_hexdigit());
    if !is_object_id {
        return Err(format!(
            "base_id {base_id:?} isn't a blob id: send the hex id read_page returned, not a revision, branch or path. {resend}."
        ));
    }
    let kind = git::run(root, &["cat-file", "-t", id])?;
    if !kind.ok {
        return Err(format!("Unknown base_id {base_id:?}. {resend}."));
    }
    if kind.stdout.trim() != "blob" {
        return Err(format!(
            "base_id {base_id:?} names a {}, not a page's blob. {resend}.",
            kind.stdout.trim()
        ));
    }
    let Some(text) = git::read_blob(root, id)? else {
        return Err(format!("Unknown base_id {base_id:?}. {resend}."));
    };
    return Ok((id.to_string(), text));
}

pub fn edit_page(root: &Path, agent: &Agent, args: EditPageArgs) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let reason = require_reason(&args.reason)?;
    let (base_id, base_text) = base_blob(root, &path, &args.base_id)?;
    let author = author(agent, reason, args.summary);
    let base = Base::Blob(base_id);
    let mut text = match (&args.text, &args.edits, &args.properties) {
        (Some(_), Some(_), _) => return Err("Give either edits or text, not both".to_string()),
        (Some(text), None, _) => text.clone(),
        (None, Some(edits), _) => apply_edits(&base_text, edits)?,
        // Only properties: the same op as a cell edit in the app, which changes only their lines
        (None, None, Some(properties)) => {
            let op = Op::SetProperties {
                path: path.clone(),
                set: properties.clone(),
                remove: Vec::new(),
                empty: Vec::new(),
                rename: Vec::new(),
                base,
            };
            return match apply::apply_one(root, &author, op).map_err(|e| e.message)? {
                Done::Properties { wrote, .. } => Ok(reply(&path, wrote)),
                Done::Moved(relocated) => Ok(retitled(&relocated)),
                _ => Ok(reply(&path, Wrote::Written)),
            };
        }
        (None, None, None) => return Err("Give edits, text or properties".to_string()),
    };
    if let Some(properties) = &args.properties {
        text = with_properties(&path, &text, properties)?;
    }
    // Properties written the same in other quotes or order change nothing the person would see
    if is_same_page(&base_text, &text) {
        text = base_text.clone();
    }
    checks::check_markdown(&path, &base_text, &text)?;
    if args.text.is_some() {
        let allow_removing = args.allow_removing.unwrap_or(false);
        checks::check_removal(&path, &base_text, &text, allow_removing)?;
    }
    check_views(root, &path, &base_text, &text)?;
    checks::check_anchors(&path, &base_text, &text)?;
    check_embeds(root, &path, &base_text, &text)?;
    return write(root, &author, &path, text, base);
}

/// The first YAML document of `text`, as JSON. `None` when it doesn't parse.
fn yaml_json(text: &str) -> Option<Value> {
    return yaml::to_json(text).ok();
}

/// The YAML inside each ```kioku-view block of a page, at any depth, as `kioku_markdown` reads them
fn view_blocks(text: &str) -> Vec<String> {
    let document = kioku_markdown::parse(text);
    return walk(&document.blocks)
        .filter_map(|block| match &block.kind {
            BlockKind::FencedBlock { name, text, .. } if name == "view" => Some(text.clone()),
            _ => None,
        })
        .collect();
}

/// Checks the ```kioku-view blocks a page's write adds or changes, like query_database checks filters, with the
/// check the app shows a block's problem by. Blocks the base already had are left alone, since they aren't the
/// agent's. A database.yaml's views are checked by `pages::apply`, for every writer.
fn check_views(root: &Path, path: &str, base: &str, text: &str) -> Result<(), String> {
    if !is_page(path) {
        return Ok(());
    }
    let before = view_blocks(base);
    let added: Vec<String> = view_blocks(text)
        .into_iter()
        .filter(|b| !before.contains(b))
        .collect();
    if added.is_empty() {
        return Ok(());
    }
    let schemas = Schemas::load(root)?;
    for block in added {
        definition::check_block(&schemas, &block)?;
    }
    return Ok(());
}

/// Refuses an embed a write adds that shows nothing: one naming no page or a block its page doesn't hold, more than
/// one page, or the block holding the embed itself. An embed of the page being written reads its new text, so a
/// write may add an anchor and an embed of it at once.
fn check_embeds(root: &Path, path: &str, base: &str, text: &str) -> Result<(), String> {
    if !is_page(path) {
        return Ok(());
    }
    let links = |text: &str| -> Vec<String> {
        return kioku_markdown::embeds(&kioku_markdown::parse(text))
            .iter()
            .map(|embed| embed_link(embed).to_ascii_lowercase())
            .collect();
    };
    let before = links(base);
    let document = kioku_markdown::parse(text);
    for embed in kioku_markdown::embeds(&document) {
        let link = embed_link(&embed);
        if before.contains(&link.to_ascii_lowercase()) {
            continue;
        }
        let line = embed.span.of(text);
        let shown = page_blocks::read_embed(root, path, &link, &[])?;
        let own = match &shown {
            EmbedTarget::Block { path: p, .. } | EmbedTarget::BlockMissing { path: p, .. } => {
                p == path
            }
            _ => false,
        };
        if own {
            let anchor = embed.anchor.as_deref().unwrap_or_default();
            let Some(block) = kioku_markdown::anchored(&document.blocks, anchor) else {
                return Err(format!(
                    "{line} names no block of {path}, so nothing was written. Add the anchor ^{anchor} to the block it should show."
                ));
            };
            if block.span.start <= embed.span.start && embed.span.end <= block.span.end {
                return Err(format!(
                    "{line} is inside the block it shows, so nothing was written. Put it outside that block."
                ));
            }
            continue;
        }
        if matches!(shown, EmbedTarget::Block { .. } | EmbedTarget::Page { .. }) {
            continue;
        }
        return Err(format!(
            "{line} shows nothing: {}. Nothing was written. Fix the embed and try again.",
            missing_embed(&shown)
        ));
    }
    return Ok(());
}

/// A new `database.yaml` or `kioku.yaml` starts with its format's tag, as the app writes them, unless the agent
/// wrote one
fn with_format_tag(path: &str, body: String) -> String {
    let family = if is_database_file(path) {
        Family::Database
    } else {
        Family::Workspace
    };
    let is_tagged = yaml_json(&body).is_some_and(|doc| doc.get(TAG_KEY).is_some());
    return if is_tagged {
        body
    } else {
        format!("{}{body}", family.tag_line())
    };
}

/// Whether two texts of a page hold the same properties and body
fn is_same_page(a: &str, b: &str) -> bool {
    if a == b {
        return true;
    }
    let (a_properties, a_body) = frontmatter::parse(a);
    let (b_properties, b_body) = frontmatter::parse(b);
    // Frontmatter that doesn't parse reads as none, so only parsed properties can be compared
    return !a_properties.is_empty() && a_properties == b_properties && a_body == b_body;
}

/// The file create_page makes for `path`: a page, with `.md` added when the path has no extension, or one of
/// the YAML files Kioku reads, `kioku.yaml` and a database's `database.yaml`. Other files are refused.
fn file_path(path: &str) -> Result<String, String> {
    let path = path.trim().trim_start_matches("./");
    if is_page(path) || path == SETTINGS_FILE || is_database_file(path) {
        return Ok(path.to_string());
    }
    let name = names::name_of(path);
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
            if !is_database(root, database) {
                return Err(format!(
                    "{database} isn't a database. list_pages lists them."
                ));
            }
            // Named as the app names a page for its title, with `-2` when the name is taken
            let words = title::words_alone(title, title::Days::Written);
            let name = format!("{}.md", names::file_name(&words, NameStyle::Slug));
            free_path(root, database, &name, false)
        }
        _ => return Err("Give a path, or a database and a title".to_string()),
    };
    let path = if args.path.is_some() {
        file_path(&path)?
    } else {
        path
    };
    let path = page_path(root, &path)?;
    if root.join(&path).exists() {
        return Err(format!(
            "{path} already exists. Use edit_page to change it."
        ));
    }
    let is_page = is_page(&path);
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
        Some(properties) => with_properties(&path, &body, properties)?,
        None if is_page => body,
        None => with_format_tag(&path, body),
    };
    // A page made for a title has it as `title:`, its first key
    let text = match (&args.path, &args.title) {
        (None, Some(title)) => title::with_title(&text, title, true)
            .map_err(|refusal| format_words::refusal(refusal, &path))?,
        _ => text,
    };
    checks::check_markdown(&path, "", &text)?;
    check_views(root, &path, "", &text)?;
    return write(
        root,
        &author(agent, reason, args.summary),
        &path,
        text,
        Base::New,
    );
}

pub fn create_from_template(
    root: &Path,
    agent: &Agent,
    args: CreateFromTemplateArgs,
) -> Result<String, String> {
    let reason = require_reason(&args.reason)?;
    let from = templates::FromTemplate {
        database: args.database,
        template: args.template,
        at: args.at,
        title: args.title,
        properties: args.properties,
        // An agent names the day it means, and is answered its page when it is there
        always_new: None,
        links: None,
        empty: None,
    };
    let today = chrono::Local::now().date_naive();
    let author = author(agent, reason, args.summary);
    let made =
        templates::create_from_template(root, &author, from, today).map_err(|e| e.message)?;
    return Ok(if made.is_new {
        format!(
            "Made {}. It shows in Kioku's Changes as yours until it is in a version, and the person can discard it there.",
            made.path
        )
    } else {
        format!(
            "{} is there already, so nothing was made. read_page reads it.",
            made.path
        )
    });
}

pub fn rename_page(root: &Path, agent: &Agent, args: RenamePageArgs) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let mut to = page_path(root, &args.to)?;
    // A page stays a page, as create_page makes one from a path without `.md`
    if is_page(&path) && !is_page(&to) {
        to = format!("{to}.md");
    }
    let reason = require_reason(&args.reason)?;
    if to == path {
        return Err(format!("{path} already has that name"));
    }
    let op = Op::Rename { from: path, to };
    let done =
        apply::apply_one(root, &author(agent, reason, args.summary), op).map_err(|e| e.message)?;
    return Ok(relocated("Renamed", done));
}

pub fn move_page(root: &Path, agent: &Agent, args: MovePageArgs) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let folder = args.folder.trim().trim_matches('/').to_string();
    if !folder.is_empty() {
        page_path(root, &folder)?;
        if !root.join(&folder).is_dir() {
            return Err(format!(
                "{folder} isn't a folder. list_pages shows the folders."
            ));
        }
    }
    let reason = require_reason(&args.reason)?;
    let op = Op::Move { from: path, folder };
    let done =
        apply::apply_one(root, &author(agent, reason, args.summary), op).map_err(|e| e.message)?;
    return Ok(relocated("Moved", done));
}

/// The answer to a rename or move: where the page went and what went with it
fn relocated(verb: &str, done: Done) -> String {
    let Done::Moved(relocated) = done else {
        return format!("{verb}.");
    };
    if relocated.moves.is_empty() {
        return format!("{} is there already, so nothing moved.", relocated.path);
    }
    let along: Vec<String> = relocated
        .moves
        .iter()
        .skip(1)
        .map(|moved| format!("{} to {}", moved.from, moved.to))
        .collect();
    let along = if along.is_empty() {
        String::new()
    } else {
        format!(" With it moved {}.", along.join(" and "))
    };
    let rewritten = match relocated.rewritten.len() {
        0 => String::new(),
        1 => " 1 other file now points at the new place.".to_string(),
        n => format!(" {n} other files now point at the new place."),
    };
    return format!(
        "{verb} to {}.{along}{rewritten} Links, images, favorites and database names follow it. It shows in Kioku's Changes as yours until it is in a version.",
        relocated.path
    );
}

pub fn delete_page(root: &Path, agent: &Agent, args: DeletePageArgs) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let reason = require_reason(&args.reason)?;
    let op = Op::Delete { path: path.clone() };
    apply::apply_one(root, &author(agent, reason, args.summary), op).map_err(|e| e.message)?;
    return Ok(format!(
        "Moved {path} to Trash. Until the next version it shows in Kioku's Changes as yours, and the person can bring it back from Changes or Trash as it was."
    ));
}

// MARK: - MCP server

#[derive(Clone)]
pub struct KiokuServer {
    started: u64,
    agent: Arc<Mutex<Option<Agent>>>,
    /// When the repeats last ran, so a session's calls run them at most once a minute
    repeated: Arc<Mutex<Option<Instant>>>,
    /// Whether this session noted its agent in this Mac's records, see `seen`
    is_noted: Arc<Mutex<bool>>,
    /// `kioku mcp --read-only`: only the tools marked read-only are offered, and nothing writes the workspace
    is_read_only: bool,
    tool_router: ToolRouter<Self>,
}

impl KiokuServer {
    fn new(is_read_only: bool) -> Self {
        let started = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let mut tool_router = Self::tool_router();
        if is_read_only {
            // The annotations decide, so a new tool is left out unless it says it only reads
            for tool in tool_router.list_all() {
                if tool.annotations.and_then(|a| a.read_only_hint) != Some(true) {
                    tool_router.remove_route(&tool.name);
                }
            }
        }
        return Self {
            started,
            agent: Arc::new(Mutex::new(None)),
            repeated: Arc::new(Mutex::new(None)),
            is_noted: Arc::new(Mutex::new(false)),
            is_read_only,
            tool_router,
        };
    }

    /// The caller, fixed at its first call so a session's writes are credited to one session
    fn agent(&self, context: &RequestContext<RoleServer>) -> Agent {
        let mut agent = self.agent.lock().unwrap_or_else(|e| e.into_inner());
        return agent
            .get_or_insert_with(|| identify(context.client_info().as_ref(), self.started))
            .clone();
    }

    /// Makes the repeats' pages due now, as the app would, so today's page is there while the app is closed. They
    /// are the person's own, not the agent's. A failure leaves them to the next call.
    fn run_repeats(&self, root: &Path) {
        let mut repeated = self.repeated.lock().unwrap_or_else(|e| e.into_inner());
        if repeated.is_some_and(|at| at.elapsed() < Duration::from_secs(60)) {
            return;
        }
        *repeated = Some(Instant::now());
        let now = chrono::Local::now().naive_local();
        if let Err(e) = repeats::run_repeats(root, now) {
            eprintln!("Couldn't run the repeats: {e}");
        }
    }

    /// Notes the agent in this Mac's records once a session, see `seen`, so the app knows an agent is connected.
    /// A failure only leaves the setup card's step open.
    fn note_agent(&self, root: &Path, agent: &Agent) {
        let mut is_noted = self.is_noted.lock().unwrap_or_else(|e| e.into_inner());
        if *is_noted {
            return;
        }
        *is_noted = true;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        if let Err(e) = seen::remember(&state_dir(), root, &agent.name, now) {
            eprintln!("Couldn't note the agent: {e}");
        }
    }

    /// Runs a tool's `work` on one of the runtime's threads for blocking work, so while it waits, such as for the
    /// workspace's lock, the server still answers pings and cancels
    async fn run(
        &self,
        context: &RequestContext<RoleServer>,
        work: impl FnOnce(&Path, &Agent) -> Result<String, String> + Send + 'static,
    ) -> CallToolResult {
        let agent = self.agent(context);
        let server = self.clone();
        let blocking = tokio::task::spawn_blocking(move || {
            let root = workspace()?;
            if !server.is_read_only {
                server.run_repeats(&root);
            }
            let result = work(&root, &agent);
            // After the work, so noting the agent never holds up its edit
            server.note_agent(&root, &agent);
            return result;
        });
        let result = blocking
            .await
            .unwrap_or_else(|e| Err(format!("Kioku failed on this call: {e}")));
        return match result {
            Ok(text) => CallToolResult::success(vec![ContentBlock::text(text)]),
            Err(message) => CallToolResult::error(vec![ContentBlock::text(message)]),
        };
    }
}

#[tool_router]
impl KiokuServer {
    #[tool(
        description = "How this workspace is organized and how to change it. Call it first.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn get_guide(&self, context: RequestContext<RoleServer>) -> CallToolResult {
        let is_read_only = self.is_read_only;
        return self
            .run(&context, move |root, _| get_guide(root, is_read_only))
            .await;
    }

    #[tool(
        description = "Pages and databases in the workspace, by path",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_pages(
        &self,
        Parameters(args): Parameters<ListPagesArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| list_pages(root, args))
            .await;
    }

    #[tool(
        description = "A page's text, properties and base_id",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn read_page(
        &self,
        Parameters(args): Parameters<ReadPageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| read_page(root, args))
            .await;
    }

    #[tool(
        description = "Full-text search over titles, properties and page text, best matches first",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn search(
        &self,
        Parameters(args): Parameters<SearchArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self.run(&context, move |root, _| search(root, args)).await;
    }

    #[tool(
        description = "Rows of a database with their properties, filtered and sorted",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn query_database(
        &self,
        Parameters(args): Parameters<QueryDatabaseArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| query_database(root, args))
            .await;
    }

    #[tool(
        description = "Change a page at once: find/replace edits, a whole new text, or properties. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn edit_page(
        &self,
        Parameters(args): Parameters<EditPageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| edit_page(root, agent, args))
            .await;
    }

    #[tool(
        description = "Make a new page, or a new row in a database, at once. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = false,
            open_world_hint = false,
        )
    )]
    async fn create_page(
        &self,
        Parameters(args): Parameters<CreatePageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| create_page(root, agent, args))
            .await;
    }

    #[tool(
        description = "Make a database row from one of its templates, as New in the app does: the default template when none is named, and for a template that repeats, its page for today or the day `at` names. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = false,
            open_world_hint = false,
        )
    )]
    async fn create_from_template(
        &self,
        Parameters(args): Parameters<CreateFromTemplateArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                create_from_template(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "Rename or move a page or folder at once, as the app does: its folder of subpages and images, a database's templates and favorites go with it, and links, image paths and database names follow. A title a database already has is refused. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn rename_page(
        &self,
        Parameters(args): Parameters<RenamePageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| rename_page(root, agent, args))
            .await;
    }

    #[tool(
        description = "Move a page or folder into another folder under its own name, like rename_page, with \" 2\" added when the name is taken there. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn move_page(
        &self,
        Parameters(args): Parameters<MovePageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| move_page(root, agent, args))
            .await;
    }

    #[tool(
        description = "Move a page to Kioku's Trash at once. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn delete_page(
        &self,
        Parameters(args): Parameters<DeletePageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| delete_page(root, agent, args))
            .await;
    }
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for KiokuServer {
    fn get_info(&self) -> ServerConfig {
        return ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("kioku", env!("CARGO_PKG_VERSION")))
            .with_instructions(if self.is_read_only {
                format!("{INSTRUCTIONS} {READ_ONLY}")
            } else {
                INSTRUCTIONS.to_string()
            });
    }
}

/// Serves MCP on stdin and stdout until stdin closes, offering only the tools that read when `is_read_only`. See
/// `cli::mcp` for its arguments.
pub fn serve(is_read_only: bool) -> Result<(), String> {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    return runtime.block_on(async {
        let service = KiokuServer::new(is_read_only)
            .serve(rmcp::transport::stdio())
            .await
            .map_err(|e| e.to_string())?;
        service.waiting().await.map_err(|e| e.to_string())?;
        return Ok(());
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::files::trust;
    use crate::modules::history;

    // `kioku serve` and `tauri dev` once overwrote the release app's last workspace, sharing its folder
    #[test]
    fn debug_builds_keep_their_state_apart_from_the_release_apps() {
        // Tests run as a debug build, like `kioku serve`
        let debug = state_dir_from(None, cfg!(debug_assertions));
        assert!(debug.ends_with(app::DEV_APP_ID));
        assert_ne!(debug, state_dir_from(None, false));
        let set = state_dir_from(Some("/tmp/kioku-state".to_string()), false);
        assert_eq!(set, PathBuf::from("/tmp/kioku-state"));
    }

    /// A workspace with an agents guide, a Reading list database with a row and Garden.md, in one version
    fn guided_workspace() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        crate::modules::testing::opened(root);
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
        history::git::commit(root, &all, "Start").unwrap();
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
            ReadPageArgs {
                path: path.to_string(),
            },
        )
        .unwrap();
        return serde_json::from_str(&text).unwrap();
    }

    #[test]
    fn guide_includes_the_workspace_agents_file() {
        let dir = guided_workspace();
        let guide = get_guide(dir.path(), false).unwrap();
        assert!(guide.contains("edit_page"));
        assert!(guide.contains("Be kind."));
        for taught in [
            "templates:",
            "@2026-12-02T09:30",
            "@{{date:iso}}",
            "{icon=🌱}",
        ] {
            assert!(guide.contains(taught), "{taught}");
        }
        let layouts = format!("type: gallery # {}", format_words::view_types());
        assert!(guide.contains(&layouts), "{layouts}");
        // Rust's own lists, so an operator, window or color added there reaches agents too
        let operators = filter_input::OPERATORS.iter().map(|(name, _)| *name);
        let windows = crate::modules::database::dates::WINDOWS.iter().copied();
        for word in operators
            .chain(windows)
            .chain(kioku_markdown::COLORS.iter().copied())
        {
            assert!(guide.contains(&format!(" {word}")), "{word}");
        }
        assert!(!guide.contains("{colors}") && !guide.contains("{operators}"));
        // Every block the window has, with its examples, from the registry's data
        let blocks: Vec<GuideBlock> = serde_json::from_str(BLOCKS).expect("blocks.gen.json reads");
        assert!(blocks.len() > 10);
        for block in blocks {
            assert!(
                guide.contains(&format!("## {}\n", block.label)),
                "{}",
                block.label
            );
            for example in block.examples {
                assert!(guide.contains(&example), "{example}");
            }
        }
    }

    #[test]
    fn templates_date_mentions_and_attributes_are_written_as_given() {
        let dir = guided_workspace();
        let root = dir.path();
        let base = read(root, "Reading list/database.yaml")["base_id"]
            .as_str()
            .unwrap()
            .to_string();
        let schema = format!(
            "{}templates:\n  default: Review\n  repeat:\n    - template: Review\n      every: week\n      on: [monday, friday]\n      at: '08:00'\n",
            fs_read(root, "Reading list/database.yaml")
        );
        schema_edit(root, &agent(), &base, &schema).unwrap();

        let mut properties = Map::new();
        properties.insert("Status".to_string(), json!("{{title}}"));
        properties.insert("Started".to_string(), json!("@{{date:iso}}"));
        let body = "Read since @{{date:iso}}, due @2026-12-02T09:30 and away @2026-11-23/2026-11-29.\n\n> [!tip] {icon=🌱}\n> [Keep notes]{color=red} as you go {background=blue}\n\n```kioku-view\ndatabase: Reading list\nfilter:\n  - property: Name\n    contains: $this\n```\n";
        create_page(
            root,
            &agent(),
            CreatePageArgs {
                path: Some("Reading list/_templates/Review.md".to_string()),
                database: None,
                title: None,
                properties: Some(properties),
                body: Some(body.to_string()),
                reason: "A weekly review of the books".to_string(),
                summary: None,
            },
        )
        .unwrap();
        let page = read(root, "Reading list/_templates/Review.md");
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
    fn edit_page_writes_at_once_and_credits_the_agent() {
        let dir = guided_workspace();
        let root = dir.path();
        let page = read(root, "Garden.md");
        let edits = vec![TextEdit {
            find: "fence".to_string(),
            replace: "wall".to_string(),
        }];
        let args = EditPageArgs {
            path: "Garden.md".to_string(),
            base_id: page["base_id"].as_str().unwrap().to_string(),
            edits: Some(edits),
            allow_removing: None,
            text: None,
            properties: None,
            reason: "Fix the location".to_string(),
            summary: Some("Plan the garden".to_string()),
        };
        let answer = edit_page(root, &agent(), args).unwrap();
        assert!(answer.starts_with("Written."), "{answer}");

        assert_eq!(fs_read(root, "Garden.md"), "Tomatoes along the wall.\n");
        let by = agent_edits::attribution(root)
            .unwrap()
            .remove("Garden.md")
            .unwrap();
        assert_eq!(by[0].agent, "Claude Code");
        assert_eq!(by[0].reasons, vec!["Fix the location".to_string()]);
        assert_eq!(by[0].summary.as_deref(), Some("Plan the garden"));
        assert_eq!(
            read(root, "Garden.md")["text"],
            json!("Tomatoes along the wall.\n")
        );
    }

    #[test]
    fn edit_page_from_an_old_base_merges_or_is_refused() {
        let dir = guided_workspace();
        let root = dir.path();
        let page = read(root, "Reading list/Dune.md");
        let base = page["base_id"].as_str().unwrap().to_string();
        files::write(
            root,
            "Reading list/Dune.md",
            "---\nStatus: Reading\nAuthor: Frank Herbert\n---\nGreat book.\n\nMore notes.\n",
        )
        .unwrap();
        trust::trust_current(root, &["Reading list/Dune.md".to_string()]).unwrap();
        let edit = |find: &str, replace: &str| EditPageArgs {
            path: "Reading list/Dune.md".to_string(),
            base_id: base.clone(),
            edits: Some(vec![TextEdit {
                find: find.to_string(),
                replace: replace.to_string(),
            }]),
            allow_removing: None,
            text: None,
            properties: None,
            reason: "Test".to_string(),
            summary: None,
        };

        let answer = edit_page(root, &agent(), edit("Status: Reading", "Status: Done")).unwrap();
        assert!(answer.contains("merged"), "{answer}");
        assert!(fs_read(root, "Reading list/Dune.md").contains("Status: Done"));
        assert!(fs_read(root, "Reading list/Dune.md").contains("More notes."));
        let error = edit_page(root, &agent(), edit("Great book.", "Long book.")).unwrap_err();
        assert!(error.contains("changed since you read it"), "{error}");
    }

    fn fs_read(root: &Path, path: &str) -> String {
        return std::fs::read_to_string(root.join(path)).unwrap();
    }

    #[test]
    fn edit_page_sets_properties_and_keeps_other_lines() {
        let dir = guided_workspace();
        let root = dir.path();
        let page = read(root, "Reading list/Dune.md");
        let mut properties = Map::new();
        properties.insert("Status".to_string(), json!("Done"));
        properties.insert("Rating".to_string(), json!(5));
        let args = EditPageArgs {
            path: "Reading list/Dune.md".to_string(),
            base_id: page["base_id"].as_str().unwrap().to_string(),
            edits: None,
            allow_removing: None,
            text: None,
            properties: Some(properties),
            reason: "Finished it".to_string(),
            summary: None,
        };
        edit_page(root, &agent(), args).unwrap();

        let text = read(root, "Reading list/Dune.md")["text"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(
            text,
            "---\nStatus: Done\nAuthor: Frank Herbert\nRating: 5\n---\nGreat book.\n"
        );
    }

    // The window writes a date it was handed as `{ start, end }` as the format writes it, and an agent's goes the same
    // way, whether it makes a page or writes one's text with properties
    #[test]
    fn agents_dates_are_written_as_the_windows_are() {
        let dir = guided_workspace();
        let root = dir.path();
        let properties = Map::from_iter([
            (
                "Started".to_string(),
                json!({ "start": "2026-03-01", "end": null }),
            ),
            (
                "Read".to_string(),
                json!({ "start": "2026-03-01T09:00", "end": "2026-03-02" }),
            ),
        ]);
        let window = crate::modules::pages::commands::with_properties(
            "Great book.\n".to_string(),
            crate::modules::pages::commands::PropertyChanges {
                set: properties.clone(),
                remove: Vec::new(),
                empty: Vec::new(),
                rename: Vec::new(),
            },
        )
        .unwrap();
        assert!(window.contains("Started: 2026-03-01\n"), "{window}");
        assert!(window.contains("2026-03-02T00:00"), "{window}");

        let created = CreatePageArgs {
            path: Some("Started.md".to_string()),
            database: None,
            title: None,
            properties: Some(properties.clone()),
            body: Some("Great book.\n".to_string()),
            reason: "Test".to_string(),
            summary: None,
        };
        create_page(root, &agent(), created).unwrap();
        assert_eq!(read(root, "Started.md")["text"], json!(window));

        let page = read(root, "Garden.md");
        let edited = EditPageArgs {
            path: "Garden.md".to_string(),
            base_id: page["base_id"].as_str().unwrap().to_string(),
            edits: None,
            allow_removing: None,
            text: Some("Great book.\n".to_string()),
            properties: Some(properties),
            reason: "Test".to_string(),
            summary: None,
        };
        edit_page(root, &agent(), edited).unwrap();
        assert_eq!(read(root, "Garden.md")["text"], json!(window));
    }

    #[test]
    fn edit_page_refuses_ambiguous_finds_and_unknown_bases() {
        let dir = guided_workspace();
        let root = dir.path();
        let page = read(root, "Garden.md");
        let edit = |find: &str, base: &str| EditPageArgs {
            path: "Garden.md".to_string(),
            base_id: base.to_string(),
            edits: Some(vec![TextEdit {
                find: find.to_string(),
                replace: "x".to_string(),
            }]),
            allow_removing: None,
            text: None,
            properties: None,
            reason: "Test".to_string(),
            summary: None,
        };
        let base = page["base_id"].as_str().unwrap();
        assert!(edit_page(root, &agent(), edit("o", base))
            .unwrap_err()
            .contains("exactly once"));
        assert!(edit_page(root, &agent(), edit("fence", "0000"))
            .unwrap_err()
            .contains("read_page"));
        assert!(edit_page(root, &agent(), edit("missing", base)).is_err());
    }

    // A revision would let an edit merge from a version the agent never read, so only read_page's blob id is a base
    #[test]
    fn edit_page_takes_only_a_blob_id_as_its_base() {
        let dir = guided_workspace();
        let root = dir.path();
        let edit = |base: &str| EditPageArgs {
            path: "Garden.md".to_string(),
            base_id: base.to_string(),
            edits: Some(vec![TextEdit {
                find: "fence".to_string(),
                replace: "wall".to_string(),
            }]),
            allow_removing: None,
            text: None,
            properties: None,
            reason: "Test".to_string(),
            summary: None,
        };
        let branch = git::run_ok(root, &["branch", "--show-current"]).unwrap();
        let tree = git::rev(root, "HEAD^{tree}").unwrap().unwrap();
        let blob = git::rev(root, "HEAD:Garden.md").unwrap().unwrap();
        let unknown = "0".repeat(blob.len());
        for base in [
            "HEAD:Garden.md",
            "HEAD",
            branch.trim(),
            &blob[..12],
            &tree,
            &unknown,
        ] {
            let error = edit_page(root, &agent(), edit(base)).unwrap_err();
            assert!(
                error.contains("send the base_id it returns"),
                "{base}: {error}"
            );
        }
        assert_eq!(fs_read(root, "Garden.md"), "Tomatoes along the fence.\n");

        edit_page(root, &agent(), edit(&format!(" {blob}\n"))).unwrap();
        assert_eq!(fs_read(root, "Garden.md"), "Tomatoes along the wall.\n");
    }

    #[test]
    fn create_page_adds_a_database_row() {
        let dir = guided_workspace();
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
            summary: None,
        };
        create_page(root, &agent(), args).unwrap();

        // Named by a slug of its title, which it holds as `title:`
        let listed = list_pages(root, ListPagesArgs::default()).unwrap();
        assert!(listed.contains("Reading list/piranesi.md"));
        let page = read(root, "Reading list/piranesi.md");
        assert_eq!(
            page["text"],
            json!("---\ntitle: Piranesi\nStatus: Reading\n---\nA house of tides.\n")
        );
        assert_eq!(page["title"], json!("Piranesi"));
        assert_eq!(page["properties"]["Status"], json!("Reading"));
    }

    #[test]
    fn query_database_and_search_read_the_index() {
        let dir = guided_workspace();
        let root = dir.path();
        let rows = query_database(
            root,
            QueryDatabaseArgs {
                database: "Reading list".to_string(),
                filters: Some(vec![
                    json!({ "property": "Status", "op": "is", "value": "Reading" }),
                ]),
                sorts: None,
                view: None,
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
        let dir = guided_workspace();
        let root = dir.path();
        let query = |filters: Vec<Value>| {
            query_database(
                root,
                QueryDatabaseArgs {
                    database: "Reading list".to_string(),
                    filters: Some(filters),
                    sorts: Some(vec![json!({ "property": "Name", "order": "descending" })]),
                    view: None,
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

    #[test]
    fn query_database_shows_a_saved_view_as_the_person_sees_it() {
        let dir = guided_workspace();
        let root = dir.path();
        files::write(
            root,
            "Reading list/database.yaml",
            "properties:\n  - name: Status\n    type: select\n    options: [Reading, Done]\n  - name: Author\n    type: text\nviews:\n  - name: Done\n    type: list\n    filter:\n      - property: Status\n        is: Done\n      - property: Author\n        contains: ''\n",
        )
        .unwrap();
        files::write(root, "Reading list/Piranesi.md", "---\nStatus: Done\n---\n").unwrap();
        let query = |view: &str, filters: Vec<Value>| {
            return query_database(
                root,
                QueryDatabaseArgs {
                    database: "Reading list".to_string(),
                    filters: Some(filters),
                    sorts: None,
                    view: Some(view.to_string()),
                    limit: None,
                },
            );
        };
        // The view's filter, its condition waiting for a value hiding nothing, and the properties a list shows
        let rows: Value = serde_json::from_str(&query("Done", Vec::new()).unwrap()).unwrap();
        assert_eq!(rows["matching"], json!(1), "{rows}");
        assert_eq!(rows["rows"][0]["title"], json!("Piranesi"));
        assert_eq!(rows["columns"], json!(["Status", "Author"]));
        // An agent's filters are added to the view's
        let none = query(
            "Done",
            vec![json!({ "property": "Name", "contains": "Dune" })],
        )
        .unwrap();
        assert!(none.contains("\"matching\": 0"), "{none}");
        let error = query("Doing", Vec::new()).unwrap_err();
        assert!(
            error.contains("\"Doing\"") && error.contains("Done"),
            "{error}"
        );
    }

    #[test]
    fn query_database_shows_a_view_by_a_reverse_side_a_relative_day_and_its_order() {
        let dir = guided_workspace();
        let root = dir.path();
        let day = |days: i64| {
            let today = chrono::Local::now().date_naive();
            return (today + chrono::Duration::days(days))
                .format("%Y-%m-%d")
                .to_string();
        };
        files::write(
            root,
            "Terms/database.yaml",
            "properties: []\nviews:\n  - name: Halves\n    filter:\n      - property: Lessons\n        contains: Halves\n",
        )
        .unwrap();
        files::write(root, "Terms/Spring.md", "---\ntitle: Spring\n---\n").unwrap();
        files::write(root, "Terms/Autumn.md", "---\ntitle: Autumn\n---\n").unwrap();
        files::write(
            root,
            "Lessons/database.yaml",
            "properties:\n  - name: Term\n    type: relation\n    database: Terms\n    reverse: Lessons\n  - name: Due\n    type: date\nviews:\n  - name: This week\n    filter:\n      - property: Due\n        on_or_after: one_week_ago\n    sort:\n      - property: Term\n    order: [Quarters, Halves]\n",
        )
        .unwrap();
        for (title, term, due) in [
            ("Halves", "Spring", day(-2)),
            ("Quarters", "Spring", day(-6)),
            ("Angles", "Autumn", day(-30)),
        ] {
            let text = format!("---\ntitle: {title}\nTerm: \"[[{term}]]\"\nDue: {due}\n---\n");
            files::write(root, &format!("Lessons/{title}.md"), &text).unwrap();
        }
        let titles = |database: &str, view: &str| -> Vec<String> {
            let answer = query_database(
                root,
                QueryDatabaseArgs {
                    database: database.to_string(),
                    filters: None,
                    sorts: None,
                    view: Some(view.to_string()),
                    limit: None,
                },
            )
            .unwrap();
            let rows: Value = serde_json::from_str(&answer).unwrap();
            return rows["rows"]
                .as_array()
                .unwrap()
                .iter()
                .map(|row| row["title"].as_str().unwrap().to_string())
                .collect();
        };
        // The terms whose reverse side lists Halves, as the person's view shows them
        assert_eq!(titles("Terms", "Halves"), ["Spring"]);
        // Lessons from a week ago on, the two the sort ties in the view's dragged order
        assert_eq!(titles("Lessons", "This week"), ["Quarters", "Halves"]);
    }

    #[test]
    fn an_edit_that_changes_nothing_writes_nothing() {
        let dir = guided_workspace();
        let root = dir.path();
        let page = read(root, "Reading list/Dune.md");
        let mut properties = Map::new();
        // Quoted, but the same value
        properties.insert("Status".to_string(), json!("Reading"));
        let answer = edit_page(
            root,
            &agent(),
            EditPageArgs {
                path: "Reading list/Dune.md".to_string(),
                base_id: page["base_id"].as_str().unwrap().to_string(),
                edits: None,
                allow_removing: None,
                text: Some(
                    "---\nStatus: \"Reading\"\nAuthor: Frank Herbert\n---\nGreat book.\n".into(),
                ),
                properties: Some(properties),
                reason: "Mark it as reading".to_string(),
                summary: None,
            },
        )
        .unwrap();
        assert!(answer.contains("nothing changed"), "{answer}");
        assert!(agent_edits::attribution(root).unwrap().is_empty());
    }

    #[test]
    fn rename_and_delete_change_the_files_at_once() {
        let dir = guided_workspace();
        let root = dir.path();
        rename_page(
            root,
            &agent(),
            RenamePageArgs {
                path: "Garden.md".to_string(),
                to: "Plans/Garden.md".to_string(),
                reason: "File it".to_string(),
                summary: None,
            },
        )
        .unwrap();
        delete_page(
            root,
            &agent(),
            DeletePageArgs {
                path: "AGENTS.md".to_string(),
                reason: "Unused".to_string(),
                summary: None,
            },
        )
        .unwrap();

        assert!(!root.join("Garden.md").exists());
        assert_eq!(
            fs_read(root, "Plans/Garden.md"),
            "Tomatoes along the fence.\n"
        );
        assert!(!root.join("AGENTS.md").exists());
        let credited = agent_edits::attributed_paths(root).unwrap();
        for path in ["Garden.md", "Plans/Garden.md", "AGENTS.md"] {
            assert!(credited.contains(path), "{path}");
        }
    }

    #[test]
    fn a_page_renamed_without_its_extension_stays_a_page() {
        let dir = guided_workspace();
        let root = dir.path();
        let answer = rename_page(
            root,
            &agent(),
            RenamePageArgs {
                path: "Garden.md".to_string(),
                to: "Ideas/Garden plan".to_string(),
                reason: "File it".to_string(),
                summary: None,
            },
        )
        .unwrap();
        assert!(
            answer.starts_with("Renamed to Ideas/Garden plan.md."),
            "{answer}"
        );
        assert_eq!(
            fs_read(root, "Ideas/Garden plan.md"),
            "Tomatoes along the fence.\n"
        );
    }

    #[test]
    fn hidden_and_outside_paths_are_refused() {
        let dir = guided_workspace();
        let root = dir.path();
        assert!(read_page(
            root,
            ReadPageArgs {
                path: ".git/config".to_string(),
            }
        )
        .is_err());
        assert!(read_page(
            root,
            ReadPageArgs {
                path: "../x.md".to_string(),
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

    fn whole_text(root: &Path, path: &str, text: &str, allow_removing: bool) -> EditPageArgs {
        return EditPageArgs {
            path: path.to_string(),
            base_id: read(root, path)["base_id"].as_str().unwrap().to_string(),
            edits: None,
            text: Some(text.to_string()),
            allow_removing: allow_removing.then_some(true),
            properties: None,
            reason: "Rewrite".to_string(),
            summary: None,
        };
    }

    #[test]
    fn read_page_shows_what_each_embed_shows_and_edit_page_refuses_one_showing_nothing() {
        let dir = guided_workspace();
        let root = dir.path();
        files::write(
            root,
            "Life.md",
            ":::synced ^read-my-commitment\n\n> [!tip] Read my commitment ^tip\n\n:::\n",
        )
        .unwrap();
        files::write(
            root,
            "Monday.md",
            "![[Life#^read-my-commitment]]\n\n![[Nowhere]]\n",
        )
        .unwrap();

        let page = read(root, "Monday.md");

        assert_eq!(
            page["embeds"],
            json!([
                {
                    "embed": "![[Life#^read-my-commitment]]",
                    "from": "Life.md",
                    "shows": "> [!tip] Read my commitment",
                },
                { "embed": "![[Nowhere]]", "missing": "no page is Nowhere" },
            ])
        );
        let refused =
            |text: &str| edit_page(root, &agent(), whole_text(root, "Monday.md", text, true));
        let dangling =
            refused("![[Life#^read-my-commitment]]\n\n![[Nowhere]]\n\n![[Life#^nothing]]\n")
                .unwrap_err();
        assert!(
            dangling.contains("Life.md has no block ^nothing"),
            "{dangling}"
        );
        let inside =
            refused("![[Nowhere]]\n\n:::synced ^mine\n\n![[Monday#^mine]]\n\n:::\n").unwrap_err();
        assert!(inside.contains("inside the block it shows"), "{inside}");
        // An anchor and an embed of it in one write
        let own = "![[Nowhere]]\n\nNotes ^notes\n\n![[Monday#^notes]]\n";
        assert!(refused(own).is_ok());
        let twice = refused("![[Nowhere]]\n\nNotes ^notes\n\nMore ^Notes\n").unwrap_err();
        assert!(twice.contains("^notes on two blocks"), "{twice}");
    }

    #[test]
    fn writes_that_break_markdown_or_remove_most_of_a_page_are_refused() {
        let dir = guided_workspace();
        let root = dir.path();
        let long = "Tomatoes along the fence, peppers by the shed, basil in pots on the sill.\n\n"
            .repeat(5);
        files::write(root, "Garden.md", &long).unwrap();
        trust::trust_current(root, &["Garden.md".to_string()]).unwrap();

        let open = format!("{long}:::toggle Later\n\nOnions.\n");
        let error =
            edit_page(root, &agent(), whole_text(root, "Garden.md", &open, false)).unwrap_err();
        assert!(
            error.contains("line 11: `:::toggle Later` is never closed"),
            "{error}"
        );
        let error = create_page(
            root,
            &agent(),
            CreatePageArgs {
                path: Some("Ideas.md".to_string()),
                database: None,
                title: None,
                properties: None,
                body: Some("```js\nlet x = 1\n".to_string()),
                reason: "Note the idea".to_string(),
                summary: None,
            },
        )
        .unwrap_err();
        assert!(error.contains("line 1: the fence ```js"), "{error}");
        assert!(!root.join("Ideas.md").exists());

        let cut = "Tomatoes along the fence.\n";
        let error =
            edit_page(root, &agent(), whole_text(root, "Garden.md", cut, false)).unwrap_err();
        assert!(error.contains("allow_removing: true"), "{error}");
        assert_eq!(fs_read(root, "Garden.md"), long);
        edit_page(root, &agent(), whole_text(root, "Garden.md", cut, true)).unwrap();
        assert_eq!(fs_read(root, "Garden.md"), cut);
    }

    #[test]
    fn repeating_an_edit_writes_nothing_more() {
        let dir = guided_workspace();
        let root = dir.path();
        let page = read(root, "Garden.md");
        let edit = || EditPageArgs {
            path: "Garden.md".to_string(),
            base_id: page["base_id"].as_str().unwrap().to_string(),
            edits: Some(vec![TextEdit {
                find: "fence".to_string(),
                replace: "wall".to_string(),
            }]),
            allow_removing: None,
            text: None,
            properties: None,
            reason: "Fix the location".to_string(),
            summary: None,
        };
        edit_page(root, &agent(), edit()).unwrap();
        let again = edit_page(root, &agent(), edit()).unwrap();
        assert!(again.contains("nothing changed"), "{again}");
        assert_eq!(fs_read(root, "Garden.md"), "Tomatoes along the wall.\n");
    }

    #[test]
    fn every_tool_says_whether_it_writes_and_read_only_offers_only_the_readers() {
        let tools = KiokuServer::new(false).tool_router.list_all();
        let writes: Vec<&str> = tools
            .iter()
            .filter(|t| t.annotations.as_ref().unwrap().read_only_hint == Some(false))
            .map(|t| t.name.as_ref())
            .collect();
        assert_eq!(
            writes,
            [
                "create_from_template",
                "create_page",
                "delete_page",
                "edit_page",
                "move_page",
                "rename_page"
            ]
        );
        // Only the tools that change or remove what is there are destructive
        let destructive = |name: &str| {
            let tool = tools.iter().find(|t| t.name == name).unwrap();
            return tool.annotations.as_ref().unwrap().destructive_hint;
        };
        assert_eq!(destructive("create_page"), Some(false));
        assert_eq!(destructive("delete_page"), Some(true));

        let server = KiokuServer::new(true);
        let offered: Vec<String> = server
            .tool_router
            .list_all()
            .into_iter()
            .map(|t| t.name.to_string())
            .collect();
        assert_eq!(
            offered,
            [
                "get_guide",
                "list_pages",
                "query_database",
                "read_page",
                "search"
            ]
        );
        assert!(server
            .get_info()
            .instructions
            .unwrap()
            .contains("read-only"));
    }

    fn schema_edit(
        root: &Path,
        agent: &Agent,
        base_id: &str,
        text: &str,
    ) -> Result<String, String> {
        return edit_page(
            root,
            agent,
            EditPageArgs {
                path: "Reading list/database.yaml".to_string(),
                base_id: base_id.to_string(),
                edits: None,
                allow_removing: None,
                text: Some(text.to_string()),
                properties: None,
                reason: "Bring over views".to_string(),
                summary: Some(format!("Views from {}", agent.session)),
            },
        );
    }

    #[test]
    fn written_views_name_unknown_properties_views_and_databases() {
        let dir = guided_workspace();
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
        // A property the same write adds counts
        let added = format!(
            "{schema}  - name: Rating\n    type: number\nviews:\n  - name: Inbox\n    columns: [Name, Rating]\n    group_by: {{ property: Status }}\n"
        );
        schema_edit(root, &agent(), &base, &added).unwrap();

        // A kioku-view block in a page, checked against the database as written
        let page = read(root, "Garden.md");
        let block = |yaml: &str| EditPageArgs {
            path: "Garden.md".to_string(),
            base_id: page["base_id"].as_str().unwrap().to_string(),
            edits: None,
            allow_removing: None,
            text: Some(format!("Tomatoes.\n\n```kioku-view\n{yaml}```\n")),
            properties: None,
            reason: "Show the books".to_string(),
            summary: None,
        };
        edit_page(
            root,
            &agent(),
            block("database: Reading list\nview: Inbox\ncolumns: [Rating]\n"),
        )
        .unwrap();
        let error = edit_page(
            root,
            &agent(),
            block("database: Reading list\ncolumns: [Pages]\n"),
        )
        .unwrap_err();
        assert!(
            error.contains("\"Pages\"") && error.contains("Rating"),
            "{error}"
        );
        let error = edit_page(
            root,
            &agent(),
            block("database: Reading list\nview: Later\n"),
        )
        .unwrap_err();
        assert!(
            error.contains("\"Later\"") && error.contains("Inbox"),
            "{error}"
        );
        let error = edit_page(root, &agent(), block("database: Films\n")).unwrap_err();
        assert!(error.contains("\"Films\""), "{error}");
        // A load limit is a count of rows
        let error = edit_page(
            root,
            &agent(),
            block("database: Reading list\nlimit: lots\n"),
        )
        .unwrap_err();
        assert!(error.contains("`limit`"), "{error}");
        // Each tab is checked as a view, with the block's database unless it names its own
        let error = edit_page(
            root,
            &agent(),
            block("database: Reading list\ntabs:\n  - name: Rated\n    columns: [Rating]\n  - columns: [Pages]\n"),
        )
        .unwrap_err();
        assert!(error.contains("\"Pages\""), "{error}");
        let error = edit_page(
            root,
            &agent(),
            block("tabs:\n  - database: Reading list\n  - name: Films\n"),
        )
        .unwrap_err();
        assert!(error.contains("needs `database:`"), "{error}");
        let page = read(root, "Garden.md");
        edit_page(
            root,
            &agent(),
            EditPageArgs {
                base_id: page["base_id"].as_str().unwrap().to_string(),
                ..block("database: Reading list\ntabs:\n  - name: Rated\n    view: Inbox\n    columns: [Rating]\n  - name: All\n")
            },
        )
        .unwrap();
    }

    #[test]
    fn views_already_in_the_file_are_not_the_agents_errors() {
        let dir = guided_workspace();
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
        let dir = guided_workspace();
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
                    summary: None,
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

        for path in ["kioku.yaml", "Films/database.yaml", "Plans/v1.2.md"] {
            assert!(root.join(path).is_file(), "{path}");
        }
        // Like the app, a new settings or database file starts with its format's tag
        assert_eq!(
            fs_read(root, "kioku.yaml"),
            "$kioku: workspace@1\njournal: Journal\n"
        );
        assert!(fs_read(root, "Films/database.yaml").starts_with("$kioku: database@1\nproperties:"));
    }

    #[test]
    fn a_bad_view_is_refused_with_the_reason_the_app_shows_it_by() {
        let dir = guided_workspace();
        let root = dir.path();
        let path = "Reading list/database.yaml";
        let text = format!(
            "{}views:\n  - name: Finished\n    filter:\n      - property: Finished\n        on_or_after: 2026-01-01\n",
            fs_read(root, path)
        );
        let base = read(root, path)["base_id"].as_str().unwrap().to_string();
        let refused = schema_edit(root, &agent(), &base, &text).unwrap_err();

        // The person can write it, and the view then shows its diagnostic in its place
        files::write(root, path, &text).unwrap();
        trust::trust_current(root, &[path.to_string()]).unwrap();
        let shown = crate::modules::database::commands::read_database(
            root.to_string_lossy().to_string(),
            "Reading list".into(),
        )
        .unwrap()
        .diagnostics
        .remove(0);
        assert_eq!(shown.view.as_deref(), Some("Finished"));
        assert_eq!(refused, definition::refusal(path, &shown));
        assert!(
            refused.contains("Reading list has no property \"Finished\""),
            "{refused}"
        );
        // read_page lists it for the agent too
        assert_eq!(
            read(root, path)["diagnostics"][0]["message"],
            json!(shown.message)
        );
    }

    #[test]
    fn create_from_template_makes_todays_daily_from_its_template() {
        let dir = guided_workspace();
        let root = dir.path();
        let all = ["Journal/database.yaml", "Journal/_templates/Daily.md"].map(String::from);
        files::write(
            root,
            &all[0],
            "properties:\n  - name: Date\n    type: date\n\ntemplates:\n  default: Daily\n  repeat:\n    - template: Daily\n      every: day\n",
        )
        .unwrap();
        files::write(
            root,
            &all[1],
            "---\nMood: Calm\n---\nStarted @{{date:iso}}.\n",
        )
        .unwrap();
        trust::trust_current(root, &all).unwrap();
        let args = || CreateFromTemplateArgs {
            database: "Journal".to_string(),
            template: None,
            at: None,
            title: None,
            properties: None,
            reason: "Today's page to plan the day".to_string(),
            summary: None,
        };

        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let path = format!("Journal/{today}.md");
        let reply = create_from_template(root, &agent(), args()).unwrap();
        assert!(reply.starts_with(&format!("Made {path}.")), "{reply}");
        assert_eq!(
            fs_read(root, &path),
            format!(
                "---\ntitle: \"@{today}\"\nMood: Calm\nDate: {today}\n---\nStarted @{today}.\n"
            )
        );
        let by = agent_edits::attribution(root)
            .unwrap()
            .remove(&path)
            .unwrap();
        assert_eq!(
            by[0].reasons,
            vec!["Today's page to plan the day".to_string()]
        );

        // Asked again, the page is there and stays as it is
        let again = create_from_template(root, &agent(), args()).unwrap();
        assert_eq!(
            again,
            format!("{path} is there already, so nothing was made. read_page reads it.")
        );
        let refused = create_from_template(
            root,
            &agent(),
            CreateFromTemplateArgs {
                template: Some("Weekly".to_string()),
                ..args()
            },
        )
        .unwrap_err();
        assert_eq!(
            refused,
            "Journal has no template Weekly. Its templates: Daily."
        );
    }
}
