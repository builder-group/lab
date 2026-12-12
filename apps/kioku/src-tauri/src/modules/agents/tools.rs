//! What each tool of `kioku mcp` does with its arguments, as plain functions: the reading ones answer from the files and
//! the index, and the writing ones go through `pages::apply`, credited to the agent's session. `mcp` serves them.

use crate::common::format_words;
use crate::environment::git;
use crate::modules::agents::checks;
use crate::modules::changes::agent_edits::{self, Agent};
use crate::modules::database::definition::{self, Diagnostic, ViewType};
use crate::modules::database::filter_input;
use crate::modules::database::query::{self, RowQuery};
use crate::modules::database::schema::Schemas;
use crate::modules::database::view_blocks;
use crate::modules::database::view_query::{self, ViewDatabase, ViewSource};
use crate::modules::files::names::{free_path, is_database};
use crate::modules::pages::apply::{self, Author, Base, Done, Merge, Op, Wrote};
use crate::modules::pages::blocks::{self as page_blocks, EmbedTarget};
use crate::modules::{files, index, templates};
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::names::{self, database_of, is_database_file, is_page, NameStyle};
use kioku_format::title;
use kioku_format::versions;
use kioku_format::views::is_view_block;
use kioku_format::{frontmatter, yaml};
use kioku_markdown::{walk, BlockKind};
use rmcp::schemars::{self, JsonSchema};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::path::Path;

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
    /// `title` is the title. An item can instead be {"any": [...]} or {"all": [...]}, nested to any depth. The
    /// operators and what each takes are get_guide's "Views". Examples:
    /// {"property": "Date", "on_or_after": "today"}, {"property": "Date", "within": "next_7_days"},
    /// {"any": [{"property": "Stage", "in_group": "doing"}, {"property": "title", "contains": "draft"}]}.
    /// {"property": "Status", "op": "is", "value": "Done"} works too. Unknown properties and operators, and values
    /// an operator doesn't take, are errors that name them; a value that is no option of a select or status is
    /// named under `notes`, with the options.
    pub filters: Option<Vec<Value>>,
    /// Sorts in order: {"property": "Rating", "direction": "descending"}
    pub sorts: Option<Vec<Value>>,
    /// A saved view's name, such as "Inbox": its rows as the person sees them, in its order and groups, with
    /// `filters` added and `sorts` replacing its own. The answer lists the properties it shows as `columns`, and
    /// the totals of its `calculate` as `totals`.
    pub view: Option<String>,
    /// A property to group the rows by, as a view's group_by, replacing a view's own. Rows come group after group,
    /// a row with several values once in each, and `groups` lists the groups in order, each with its `value` and
    /// `count`.
    pub group_by: Option<String>,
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
    /// The page's title, written as `title:`. With database, it also names the row's file as the app names pages:
    /// characters such as / or : become spaces. The answer names the file made.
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
    /// The folder to move it into, such as "Archive", or "" for the top level. It keeps its name, with "-2" added
    /// when the name is taken there. A folder that isn't there yet is made by rename_page to a path inside it.
    pub folder: String,
    pub reason: String,
    /// A name for your whole work in this session, such as "Bring over the Notion views", which names its version.
    /// Give it once; it stays.
    pub summary: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RenamePropertyArgs {
    /// The database folder, such as "Reading list", or its folder name when only one database has it
    pub database: String,
    /// The property's name, or with `option` the select, multi-select or status property it is an option of
    pub property: String,
    /// One of the property's options, to rename that option instead of the property
    pub option: Option<String>,
    /// The new name. With `option`, null removes the option, and the value of every row that has it.
    pub to: Option<String>,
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
    if path.starts_with(&format!("{}/", kioku_format::apps::APPS_FOLDER)) {
        return Err(format!(
            "{path} is an app's file: read it with read_app_file, write it whole with write_app_file, see what is wrong with check_app, and what its pages logged with app_logs"
        ));
    }
    if files::is_hidden_path(&path) {
        return Err(format!("{path} is hidden from agents"));
    }
    return Ok(path);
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
    let blocks = view_block_texts(&text);
    if !blocks.is_empty() {
        // What each view block shows, and what its blocks read differently from what they say, as a database's
        // file lists
        let schemas = Schemas::load(root)?;
        let read: Vec<view_blocks::ViewBlock> = blocks
            .iter()
            .map(|block| view_blocks::read_checked(block, &schemas))
            .collect();
        answer["views"] =
            Value::Array(read.iter().map(|b| view_block_shown(&schemas, b)).collect());
        let diagnostics: Vec<Diagnostic> = read
            .iter()
            .flat_map(|block| block.diagnostics().to_vec())
            .collect();
        if !diagnostics.is_empty() {
            answer["diagnostics"] = json!(diagnostics);
        }
    }
    return Ok(to_json(&answer));
}

/// What a page's ```kioku.view block shows, in its order on the page: an inline database by its folder, title and
/// the views it shows as tabs, which query_database answers by name, or a linked view's own views, each with its
/// database and layout
fn view_block_shown(schemas: &Schemas, block: &view_blocks::ViewBlock) -> Value {
    return match block {
        view_blocks::ViewBlock::Database { database, .. } => {
            let Some(folder) = database
                .as_deref()
                .and_then(|name| schemas.find_folder(name))
            else {
                return json!({ "inline_database": database, "missing": true });
            };
            let read = schemas.definition(&folder).unwrap_or_default();
            let shown = definition::database(&folder, read.as_ref(), schemas);
            let views: Vec<&str> = shown.views.iter().map(|v| v.name.as_str()).collect();
            json!({
                "inline_database": folder,
                "title": schemas.get(&folder).map(|s| s.title.clone()),
                "views": views,
            })
        }
        view_blocks::ViewBlock::Views { views, .. } => {
            let views: Vec<Value> = views
                .iter()
                .map(|view| {
                    json!({
                        "name": view.name,
                        "database": view.database.as_deref().and_then(|name| schemas.find_folder(name)),
                        "type": view.kind.unwrap_or(ViewType::Table).name(),
                    })
                })
                .collect();
            json!({ "linked_view": views })
        }
    };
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
    let hits = index::read(root, index::Scope::All, |conn| {
        index::search(conn, &args.text, limit)
    })?;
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
    let Some(folder) = schemas.find_asked(&args.database) else {
        return Err(format!(
            "{} isn't a database. list_pages lists them.",
            args.database.trim_matches('/')
        ));
    };
    let schema = schemas.get(&folder).cloned().unwrap_or_default();
    let notes: Vec<String> = args
        .filters
        .iter()
        .flatten()
        .flat_map(|node| filter_input::values_not_options(&schema, node))
        .collect();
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
    if let Some(property) = &args.group_by {
        query.group_by = Some(query::GroupBy {
            property: filter_input::named_property(&schema, &folder, property)?,
            hide_empty: true,
            sort: None,
        });
        query.sub_group_by = None;
    }
    let page = query::rows(root, &query)?;
    let mut answer = json!({
        "matching": page.matching,
        "total": page.total,
        "rows": page.rows,
    });
    if let Some(columns) = columns {
        answer["columns"] = json!(columns);
    }
    // Which group each row is in, since a row with several values comes once in each
    if let Some(groups) = &page.groups {
        answer["groups"] = json!(groups);
    }
    if !page.totals.is_empty() {
        answer["totals"] = json!(page.totals);
    }
    if !notes.is_empty() {
        answer["notes"] = json!(notes);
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

/// The reply to an edit whose new title renamed the page or database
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

/// Refuses `properties` set on `path` when it is a row of a database and a value doesn't fit its property, see
/// `checks::check_row_properties`, and answers the notes for the agent's answer. A page outside a database, and a
/// template, hold any properties.
fn check_row(
    root: &Path,
    path: &str,
    properties: Option<&Map<String, Value>>,
) -> Result<Vec<String>, String> {
    let (Some(properties), Some((folder, _))) = (properties, path.rsplit_once('/')) else {
        return Ok(Vec::new());
    };
    let schemas = Schemas::load(root)?;
    return match schemas.get(folder) {
        Some(schema) => checks::check_row_properties(schema, properties),
        None => Ok(Vec::new()),
    };
}

/// A write's answer with the notes on what it wrote after it
fn with_notes(answer: String, notes: &[String]) -> String {
    if notes.is_empty() {
        return answer;
    }
    return format!("{answer} Note: {}", notes.join(" "));
}

pub fn edit_page(root: &Path, agent: &Agent, args: EditPageArgs) -> Result<String, String> {
    let path = page_path(root, &args.path)?;
    let reason = require_reason(&args.reason)?;
    let (base_id, base_text) = base_blob(root, &path, &args.base_id)?;
    let notes = check_row(root, &path, args.properties.as_ref())?;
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
            let answer = match apply::apply_one(root, &author, op).map_err(|e| e.message)? {
                Done::Properties { wrote, .. } => reply(&path, wrote),
                Done::Moved(relocated) => retitled(&relocated),
                _ => reply(&path, Wrote::Written),
            };
            return Ok(with_notes(answer, &notes));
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
    let answer = write(root, &author, &path, text, base)?;
    return Ok(with_notes(answer, &notes));
}

/// The first YAML document of `text`, as JSON. `None` when it doesn't parse.
fn yaml_json(text: &str) -> Option<Value> {
    return yaml::to_json(text).ok();
}

/// The YAML inside each ```kioku.view block of a page, at any depth, as `kioku_markdown` reads them
fn view_block_texts(text: &str) -> Vec<String> {
    let document = kioku_markdown::parse(text);
    return walk(&document.blocks)
        .filter_map(|block| match &block.kind {
            BlockKind::FencedBlock { name, text, .. } if is_view_block(name) => Some(text.clone()),
            _ => None,
        })
        .collect();
}

/// Checks the ```kioku.view blocks a page's write adds or changes, like query_database checks filters, with the
/// check the app shows a block's problem by. Blocks the base already had are left alone, since they aren't the
/// agent's. A database.yaml's views are checked by `pages::apply`, for every writer.
fn check_views(root: &Path, path: &str, base: &str, text: &str) -> Result<(), String> {
    if !is_page(path) {
        return Ok(());
    }
    let before = view_block_texts(base);
    let added: Vec<String> = view_block_texts(text)
        .into_iter()
        .filter(|b| !before.contains(b))
        .collect();
    if added.is_empty() {
        return Ok(());
    }
    let schemas = Schemas::load(root)?;
    for block in added {
        view_blocks::check(&schemas, &block)?;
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

/// A new `kioku.yaml` starts with its format's version, as the app writes it, unless the agent wrote one
fn with_version(body: String) -> String {
    let has_version = yaml_json(&body).is_some_and(|doc| doc.get(versions::KEY).is_some());
    return if has_version {
        body
    } else {
        format!("{}{body}", versions::line())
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
    if !is_page && (args.properties.is_some() || args.title.is_some()) {
        return Err(format!(
            "{path} is a YAML file, not a page: give its whole text as body, without properties or title; a database's title is `title:` in it"
        ));
    }
    let notes = check_row(root, &path, args.properties.as_ref())?;
    let body = args.body.unwrap_or_default();
    if !is_page && yaml_json(&body).is_none() {
        return Err(format!(
            "{path} doesn't read as YAML. Check its indentation and quotes."
        ));
    }
    let text = match &args.properties {
        Some(properties) => with_properties(&path, &body, properties)?,
        None if is_page => body,
        None if path == SETTINGS_FILE => with_version(body),
        None => body,
    };
    // A page made with a title has it as `title:`, its first key, also one made at a path of its own
    let text = match &args.title {
        Some(title) => title::with_title(&text, title, true)
            .map_err(|refusal| format_words::refusal(refusal, &path))?,
        None => text,
    };
    checks::check_markdown(&path, "", &text)?;
    check_views(root, &path, "", &text)?;
    write(
        root,
        &author(agent, reason, args.summary),
        &path,
        text,
        Base::New,
    )?;
    // Named, since a row's file name is the app's slug of its title, which the agent didn't write
    let answer = format!(
        "Made {path}. It shows in Kioku's Changes as yours until it is in a version, and the person can discard it there."
    );
    return Ok(with_notes(answer, &notes));
}

pub fn create_from_template(
    root: &Path,
    agent: &Agent,
    args: CreateFromTemplateArgs,
) -> Result<String, String> {
    let reason = require_reason(&args.reason)?;
    let schemas = Schemas::load(root)?;
    let folder = schemas.find_asked(&args.database);
    // A database without a default template still takes rows, from create_page
    let has_default = folder
        .as_ref()
        .and_then(|f| schemas.definition(f))
        .is_some_and(|definition| definition.default_template.is_some());
    if let (Some(folder), None, false) = (&folder, &args.template, has_default) {
        return Err(format!(
            "{folder} has no default template. Name one with `template`, or add a row without one with create_page and `database` and `title`; a template is a page made in {folder}/_templates/."
        ));
    }
    let mut notes = Vec::new();
    if let (Some(properties), Some(schema)) = (
        &args.properties,
        folder.as_ref().and_then(|f| schemas.get(f)),
    ) {
        notes = checks::check_row_properties(schema, properties)?;
    }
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
        let answer = format!(
            "Made {}. It shows in Kioku's Changes as yours until it is in a version, and the person can discard it there.",
            made.path
        );
        with_notes(answer, &notes)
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
                "{folder} isn't a folder yet. rename_page to a path inside it makes it, such as {folder}/{}.",
                names::name_of(&path)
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

/// Renames a database's property, or one of its options, as the app's property menu does: in its database.yaml, in
/// every row and template that has it, and in the views and view blocks naming it, as one change
pub fn rename_property(
    root: &Path,
    agent: &Agent,
    args: RenamePropertyArgs,
) -> Result<String, String> {
    let reason = require_reason(&args.reason)?;
    let schemas = Schemas::load(root)?;
    let Some(database) = schemas.find_asked(&args.database) else {
        return Err(format!(
            "{} isn't a database. list_pages lists them.",
            args.database.trim_matches('/')
        ));
    };
    let title = schemas
        .get(&database)
        .map_or(database.clone(), |schema| schema.title.clone());
    let (op, done) = match (args.option, args.to) {
        (Some(option), to) => {
            let done = match &to {
                Some(to) => format!("Renamed {}'s option {option} to {to}", args.property),
                None => format!("Removed {}'s option {option}", args.property),
            };
            let op = Op::RenameOption {
                database: database.clone(),
                property: args.property,
                from: option,
                to,
            };
            (op, done)
        }
        (None, Some(to)) => {
            let done = format!("Renamed the property {} to {to}", args.property);
            let op = Op::RenameProperty {
                database: database.clone(),
                from: args.property,
                to,
            };
            (op, done)
        }
        (None, None) => {
            return Err(format!(
                "Give `to`, the property's new name. To remove a property, edit {database}/database.yaml; its rows keep their values."
            ))
        }
    };
    let author = author(agent, reason, args.summary);
    let changed = match apply::apply_one(root, &author, op).map_err(|e| e.message)? {
        Done::Rows(paths) => paths.len(),
        _ => 0,
    };
    // The rows and templates holding it and the pages whose view blocks name it, beside its database.yaml
    let files = match changed {
        0 => "; no row, template or view block held it".to_string(),
        1 => " and 1 row, template or page with a view block naming it".to_string(),
        n => format!(" and {n} rows, templates or pages with a view block naming it"),
    };
    return Ok(format!(
        "{done} in {title}'s database.yaml{files}. It shows in Kioku's Changes as yours until it is in a version."
    ));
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::files::trust;
    use crate::modules::history;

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
        properties.insert("Started".to_string(), json!("@{{date}}"));
        let body = "Read since @{{date}}, due @2026-12-02T09:30 and away @2026-11-23/2026-11-29.\n\n> [!tip] {icon=🌱}\n> [Keep notes]{color=red} as you go {background=blue}\n\n```kioku.view@1\nviews:\n  - name: Named here\n    database: Reading list\n    filter:\n      - property: title\n        contains: $this\n```\n";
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
                "---\nStarted: \"@{{{{date}}}}\"\nStatus: \"{{{{title}}}}\"\n---\n{body}"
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
        assert!(
            window.contains("Read: 2026-03-01T09:00/2026-03-02T00:00\n"),
            "{window}"
        );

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
        let answer = create_page(root, &agent(), args).unwrap();

        // Named by a slug of its title, which it holds as `title:`, and the answer names it
        assert!(
            answer.starts_with("Made Reading list/piranesi.md."),
            "{answer}"
        );
        let listed = list_pages(root, ListPagesArgs::default()).unwrap();
        assert!(listed.contains("Reading list/piranesi.md"));
        let page = read(root, "Reading list/piranesi.md");
        assert_eq!(
            page["text"],
            json!("---\ntitle: Piranesi\nStatus: Reading\n---\nA house of tides.\n")
        );
        assert_eq!(page["title"], json!("Piranesi"));
        assert_eq!(page["properties"]["Status"], json!("Reading"));

        // A value the database doesn't take is refused with its options, and nothing is made
        let finished = CreatePageArgs {
            path: None,
            database: Some("Reading list".to_string()),
            title: Some("Circe".to_string()),
            properties: Some(Map::from_iter([("Status".to_string(), json!("Finished"))])),
            body: None,
            reason: "Add a book".to_string(),
            summary: None,
        };
        let error = create_page(root, &agent(), finished).unwrap_err();
        assert!(
            error.contains("its options are Reading and Done"),
            "{error}"
        );
        assert!(!root.join("Reading list/circe.md").exists());
    }

    #[test]
    fn rename_property_takes_an_option_or_a_property_into_every_row() {
        let dir = guided_workspace();
        let root = dir.path();
        let rename = |property: &str, option: Option<&str>, to: Option<&str>| {
            let args = RenamePropertyArgs {
                database: "Reading list".to_string(),
                property: property.to_string(),
                option: option.map(str::to_string),
                to: to.map(str::to_string),
                reason: "Clearer names".to_string(),
                summary: None,
            };
            return rename_property(root, &agent(), args);
        };
        let answer = rename("Status", Some("Reading"), Some("Started")).unwrap();
        assert!(
            answer.contains("Renamed Status's option Reading to Started")
                && answer.contains("database.yaml and 1 row,"),
            "{answer}"
        );
        assert!(fs_read(root, "Reading list/Dune.md").contains("Status: Started"));
        assert!(fs_read(root, "Reading list/database.yaml").contains("Started"));

        rename("Status", None, Some("Stage")).unwrap();
        assert!(fs_read(root, "Reading list/Dune.md").contains("Stage: Started"));
        assert!(fs_read(root, "Reading list/database.yaml").contains("name: Stage"));
        // Credited to the agent, as its other writes
        let credited = agent_edits::attributed_paths(root).unwrap();
        assert!(credited.contains("Reading list/Dune.md"), "{credited:?}");

        let error = rename("Status", None, Some("State")).unwrap_err();
        assert!(error.contains("has no property Status"), "{error}");
        assert!(rename("Stage", None, None)
            .unwrap_err()
            .contains("Give `to`"));
    }

    #[test]
    fn read_page_says_what_each_view_block_shows() {
        let dir = guided_workspace();
        let root = dir.path();
        files::write(
            root,
            "Reading list/database.yaml",
            "title: Reading list\nproperties:\n  - name: Status\n    type: select\n    options: [Reading, Done]\nviews:\n  - name: Shelf\n  - name: By status\n    type: board\n",
        )
        .unwrap();
        files::write(
            root,
            "Books.md",
            "```kioku.view@1\ndatabase: Reading list\n```\n\n```kioku.view@1\nviews:\n  - name: Done\n    database: Reading list\n    type: list\n    filter:\n      - property: Status\n        is: Done\n```\n",
        )
        .unwrap();
        let page = read(root, "Books.md");
        assert_eq!(
            page["views"],
            json!([
                { "inline_database": "Reading list", "title": "Reading list", "views": ["Shelf", "By status"] },
                { "linked_view": [{ "name": "Done", "database": "Reading list", "type": "list" }] },
            ])
        );
        // A page without view blocks has no such list
        assert!(read(root, "Garden.md").get("views").is_none());
    }

    #[test]
    fn move_page_adds_dash_two_to_a_taken_name_and_points_at_rename_for_a_new_folder() {
        let dir = guided_workspace();
        let root = dir.path();
        files::write(root, "Archive/Garden.md", "Old plans.\n").unwrap();
        let move_to = |folder: &str| {
            let args = MovePageArgs {
                path: "Garden.md".to_string(),
                folder: folder.to_string(),
                reason: "File it".to_string(),
                summary: None,
            };
            return move_page(root, &agent(), args);
        };
        let error = move_to("Old").unwrap_err();
        assert!(
            error.contains("rename_page") && error.contains("Old/Garden.md"),
            "{error}"
        );
        let answer = move_to("Archive").unwrap();
        assert!(
            answer.starts_with("Moved to Archive/Garden-2.md."),
            "{answer}"
        );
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
                group_by: None,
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
                    sorts: Some(vec![
                        json!({ "property": "title", "direction": "descending" }),
                    ]),
                    view: None,
                    group_by: None,
                    limit: None,
                },
            )
        };
        let rows = query(vec![json!({ "any": [
            { "property": "Status", "is": "Reading" },
            { "property": "title", "contains": "nothing like this" }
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
    fn query_database_groups_rows_and_says_each_group() {
        let dir = guided_workspace();
        let root = dir.path();
        files::write(
            root,
            "Reading list/database.yaml",
            "properties:\n  - name: Status\n    type: select\n    options: [Reading, Done]\n  - name: Pages\n    type: number\nviews:\n  - name: All\n    calculate:\n      Pages: sum\n",
        )
        .unwrap();
        files::write(
            root,
            "Reading list/Piranesi.md",
            "---\nStatus: Done\nPages: 272\n---\n",
        )
        .unwrap();
        files::write(
            root,
            "Reading list/Circe.md",
            "---\nStatus: Done\nPages: 400\n---\n",
        )
        .unwrap();
        let query = |view: Option<&str>, group_by: Option<&str>| {
            let args = QueryDatabaseArgs {
                database: "Reading list".to_string(),
                filters: None,
                sorts: None,
                view: view.map(str::to_string),
                group_by: group_by.map(str::to_string),
                limit: None,
            };
            return query_database(root, args);
        };
        let grouped: Value = serde_json::from_str(&query(None, Some("Status")).unwrap()).unwrap();
        let groups: Vec<(Value, Value)> = grouped["groups"]
            .as_array()
            .unwrap()
            .iter()
            .map(|g| (g["value"].clone(), g["count"].clone()))
            .collect();
        // In option order, each with its count, and the rows group after group
        assert_eq!(
            groups,
            [(json!("Reading"), json!(1)), (json!("Done"), json!(2))]
        );
        assert_eq!(grouped["rows"][0]["title"], json!("Dune"));
        // A view's calculations come as its totals
        let all: Value = serde_json::from_str(&query(Some("All"), None).unwrap()).unwrap();
        assert_eq!(all["totals"][0]["value"], json!(672), "{all}");
        assert!(all.get("groups").is_none());
        let error = query(None, Some("Shelf")).unwrap_err();
        assert!(error.contains("no property \"Shelf\""), "{error}");

        // A value that is no option matches nothing, and the answer says which options there are
        let args = QueryDatabaseArgs {
            database: "Reading list".to_string(),
            filters: Some(vec![
                json!({ "any": [{ "property": "Status", "is": ["Finished", "Done"] }] }),
            ]),
            sorts: None,
            view: None,
            group_by: None,
            limit: None,
        };
        let typo: Value = serde_json::from_str(&query_database(root, args).unwrap()).unwrap();
        assert_eq!(
            typo["notes"],
            json!(["\"Finished\" isn't an option of Status, whose options are Reading and Done."])
        );
        assert_eq!(typo["matching"], json!(2));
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
                    group_by: None,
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
            vec![json!({ "property": "title", "contains": "Dune" })],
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
            "properties:\n  - name: Term\n    type: relation\n    database: Terms\n    reverse: Lessons\n  - name: Due\n    type: date\nviews:\n  - name: This week\n    filter:\n      - property: Due\n        on_or_after: one_week_ago\n    sort:\n      - property: Term\n    order: [quarters, halves]\n",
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
                    group_by: None,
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
                && error.contains("title, Status"),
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
            "{schema}  - name: Rating\n    type: number\nviews:\n  - name: Inbox\n    columns: [title, Rating]\n    group_by: {{ property: Status }}\n"
        );
        schema_edit(root, &agent(), &base, &added).unwrap();

        // A kioku.view block in a page, checked against the database as written
        let page = read(root, "Garden.md");
        let block = |yaml: &str| EditPageArgs {
            path: "Garden.md".to_string(),
            base_id: page["base_id"].as_str().unwrap().to_string(),
            edits: None,
            allow_removing: None,
            text: Some(format!("Tomatoes.\n\n```kioku.view@1\n{yaml}```\n")),
            properties: None,
            reason: "Show the books".to_string(),
            summary: None,
        };
        let refused = |yaml: &str| edit_page(root, &agent(), block(yaml)).unwrap_err();
        let error = refused("database: Films\n");
        assert!(error.contains("\"Films\""), "{error}");
        // An inline database shows the database's own views, so a view's keys beside it are a mistake
        let error = refused("database: Reading list\ncolumns: [Rating]\n");
        assert!(error.contains("`columns:`"), "{error}");
        // Each of a linked view's views is checked against its own database, which it names
        let linked = |keys: &str| {
            return format!("views:\n  - name: Rated\n    database: Reading list\n    columns: [Rating]\n  - name: Last\n    {keys}\n");
        };
        let error = refused(&linked("database: Reading list\n    columns: [Pages]"));
        assert!(
            error.contains("\u{201c}Last\u{201d}")
                && error.contains("\"Pages\"")
                && error.contains("Rating"),
            "{error}"
        );
        let error = refused(&linked("database: Reading list\n    limit: lots"));
        assert!(error.contains("`limit`"), "{error}");
        let error = refused(&linked("columns: [Rating]"));
        assert!(error.contains("doesn't name its database"), "{error}");
        edit_page(root, &agent(), block(&linked("database: Reading list"))).unwrap();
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
        // A page at a path of its own keeps the title it was given, and the answer names the file
        let titled = CreatePageArgs {
            path: Some("Plans/trip".to_string()),
            database: None,
            title: Some("Coast trip".to_string()),
            properties: None,
            body: Some("Packing.\n".to_string()),
            reason: "Set up".to_string(),
            summary: None,
        };
        let answer = create_page(root, &agent(), titled).unwrap();
        assert!(answer.starts_with("Made Plans/trip.md."), "{answer}");
        assert_eq!(
            fs_read(root, "Plans/trip.md"),
            "---\ntitle: Coast trip\n---\nPacking.\n"
        );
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
        assert_eq!(fs_read(root, "kioku.yaml"), "format: 1\njournal: Journal\n");
        assert!(fs_read(root, "Films/database.yaml").starts_with("properties:"));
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
        // read_page lists it for the agent too, as it does in a page whose block says the same
        assert_eq!(
            read(root, path)["diagnostics"][0]["message"],
            json!(shown.message)
        );
        let block = "```kioku.view@1\nviews:\n  - name: Finished\n    database: Reading list\n    filter:\n      - property: Finished\n        is: true\n```\n";
        files::write(root, "Shelf.md", block).unwrap();
        assert_eq!(
            read(root, "Shelf.md")["diagnostics"][0]["message"],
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
            "---\ntitle: \"@{{date}}\"\nMood: Calm\n---\nStarted @{{date}}.\n",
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
        // A database without a default template points at create_page for a plain row
        let plain = CreateFromTemplateArgs {
            database: "Reading list".to_string(),
            ..args()
        };
        let error = create_from_template(root, &agent(), plain).unwrap_err();
        assert!(error.contains("create_page"), "{error}");
    }
}
