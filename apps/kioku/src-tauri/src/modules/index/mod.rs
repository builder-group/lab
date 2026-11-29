//! A SQLite index of every page, kept as `index.sqlite` in the workspace's local folder (see
//! `Workspace::local_dir`) and never committed.
//!
//! Files stay the source of truth. Before each query the index re-reads only the files whose size or
//! modification time changed, so edits by agents, other apps and pulls are picked up the same way as the
//! app's own. While a watcher follows the workspace, a query re-reads only the files it named and checks no
//! other stamps, see `fresh.rs`. Deleting the index loses nothing: it is rebuilt on the next query.
//!
//! A page's body is read through `kioku_markdown`, as the editor and MCP read it: its page links, its headings and
//! toggle headings, its date mentions and its text for search. So nothing in code, math or HTML counts.

pub mod commands;
pub mod folders;
pub mod fresh;

use crate::environment::workspace;
use crate::modules::database::schema::Schemas;
use crate::modules::files;
use crate::modules::pages::{frontmatter, links};
use fresh::Reader;
use rusqlite::functions::FunctionFlags;
use rusqlite::types::ValueRef;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Number, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, UNIX_EPOCH};
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;
use yaml_rust2::Yaml;

/// Bump when the tables or what goes into them change, so existing indexes are rebuilt
const VERSION: i64 = 7;

// Marks around matched words in search snippets, characters no page contains
const MATCH_START: &str = "\u{2}";
const MATCH_END: &str = "\u{3}";

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RowQuery {
    /// The database folder; its rows are the pages directly inside it
    pub folder: String,
    /// Rows must match every item
    #[serde(default)]
    pub filters: Vec<FilterNode>,
    #[serde(default)]
    pub sorts: Vec<Sort>,
    #[serde(default)]
    pub group_by: Option<GroupBy>,
    /// Titles in a view's dragged order, `order:` in database.yaml: these rows come first in each group, in this
    /// order, and the rest after them. Sorts come before it.
    #[serde(default)]
    pub order: Option<Vec<String>>,
    /// Rows skipped before the first returned, so a long table can fetch only the rows in view
    #[serde(default)]
    pub offset: u32,
    pub limit: u32,
    /// The page showing the view, which a relation filter `contains: this` means
    #[serde(default)]
    pub this: Option<String>,
    /// `YYYY-MM-DD` in the person's time zone, for relative dates; the computer's date when missing
    #[serde(default)]
    pub today: Option<String>,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(untagged)]
pub enum FilterNode {
    Any { any: Vec<FilterNode> },
    All { all: Vec<FilterNode> },
    Condition(Filter),
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    /// Property name, or `None` for the page title
    pub property: Option<String>,
    pub op: FilterOp,
    #[serde(default)]
    #[specta(type = specta_typescript::Unknown)]
    pub value: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum FilterOp {
    /// Equal; with a list of values, equal to any of them
    Is,
    /// Not equal; with a list of values, equal to none of them
    IsNot,
    /// Text contains, or a list has the value as an item; with a list of values, any of them
    Contains,
    /// The opposite of `Contains`, keeping empty rows like Notion
    DoesNotContain,
    StartsWith,
    EndsWith,
    /// Greater than; for dates, after the day
    Above,
    Below,
    /// For dates: on the day or after it, and on the day or before it
    OnOrAfter,
    OnOrBefore,
    IsEmpty,
    IsNotEmpty,
    /// A status group: `todo`, `doing` or `done`
    InGroup,
    /// A relative date such as `this_week`
    Within,
    /// Dates from a day to a day, both included: `{ start, end }`
    Between,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Sort {
    /// Property name, or `None` for the page title
    pub property: Option<String>,
    pub descending: bool,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GroupBy {
    /// Property name, or `None` for the page title
    pub property: Option<String>,
    #[serde(default)]
    pub hide_empty: bool,
    /// Groups by their text, A to Z or with `true` Z to A, instead of in option order
    #[serde(default)]
    #[specta(optional)]
    pub descending: Option<bool>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RowPage {
    /// Rows matching the filters, of which `rows` holds `limit` from `offset` on
    pub matching: u32,
    /// The query's `offset`: the position of the first row in `rows` among all matching
    pub offset: u32,
    /// Rows in the database before filtering
    pub total: u32,
    /// Rows in group order when the query groups, then in sort order
    pub rows: Vec<Row>,
    /// Groups in option order with their matching rows, when the query groups
    pub groups: Option<Vec<RowGroup>>,
    /// Properties other databases add to this one with `reverse:`
    pub reverse: Vec<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub path: String,
    pub title: String,
    /// Frontmatter values, with relations as `{ path, title }` lists and computed values added
    #[specta(type = std::collections::HashMap<String, specta_typescript::Unknown>)]
    pub properties: Value,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RowGroup {
    /// The group's value, `null` for rows without one
    #[specta(type = specta_typescript::Unknown)]
    pub value: Value,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub title: String,
    /// Text around the match, with matched words between `\u{2}` and `\u{3}`
    pub snippet: String,
}

// One connection per workspace, kept in its entry of the registry, so queries take turns instead of racing to
// create or lock the index
#[derive(Default)]
struct IndexConnection(Mutex<Option<Connection>>);

/// Runs `work` with the workspace's index connection, opening it on first use
pub fn with_index<T>(
    root: &Path,
    work: impl FnOnce(&mut Connection) -> Result<T, String>,
) -> Result<T, String> {
    let index = workspace::get(root).state::<IndexConnection>();
    let mut guard = index.0.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        *guard = Some(open(root)?);
    }
    let conn = guard
        .as_mut()
        .ok_or_else(|| "Index connection missing".to_string())?;
    return work(conn);
}

pub fn open(root: &Path) -> Result<Connection, String> {
    let dir = workspace::local_dir(root);
    fs::create_dir_all(&dir).map_err(|e| format!("Can't create the index folder: {e}"))?;
    let mut conn = Connection::open(dir.join("index.sqlite")).map_err(sql)?;
    conn.busy_timeout(Duration::from_secs(5)).map_err(sql)?;
    conn.pragma_update(None, "journal_mode", "WAL")
        .map_err(sql)?;
    register_functions(&conn)?;
    // Checked inside a write transaction, so a second process opening the index waits instead of
    // creating the tables twice
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let version: i64 = tx
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(sql)?;
    if version != VERSION {
        tx.execute_batch(&format!(
            "DROP TABLE IF EXISTS pages;
             DROP TABLE IF EXISTS page_text;
             DROP TABLE IF EXISTS links;
             DROP TABLE IF EXISTS headings;
             DROP TABLE IF EXISTS dates;
             CREATE TABLE pages (
                 id INTEGER PRIMARY KEY,
                 path TEXT NOT NULL UNIQUE,
                 folder TEXT NOT NULL,
                 title TEXT NOT NULL,
                 -- The title without case or accents, which links name pages by
                 key TEXT NOT NULL,
                 properties TEXT NOT NULL,
                 modified INTEGER NOT NULL,
                 changed INTEGER NOT NULL,
                 size INTEGER NOT NULL
             );
             CREATE INDEX pages_folder ON pages(folder);
             CREATE INDEX pages_key ON pages(key);
             -- Wikilinks from frontmatter properties, and from page text with no property
             CREATE TABLE links (
                 source INTEGER NOT NULL,
                 property TEXT,
                 target TEXT NOT NULL,
                 key TEXT NOT NULL
             );
             CREATE INDEX links_source ON links(source, property);
             CREATE INDEX links_key ON links(key);
             -- Headings and toggle headings in page order, for `[[Page#Heading]]`
             CREATE TABLE headings (
                 source INTEGER NOT NULL,
                 level INTEGER NOT NULL,
                 text TEXT NOT NULL,
                 key TEXT NOT NULL
             );
             CREATE INDEX headings_source ON headings(source);
             -- Date mentions in page text by their first and last day, `YYYY-MM-DD`
             CREATE TABLE dates (
                 source INTEGER NOT NULL,
                 start TEXT NOT NULL,
                 end TEXT NOT NULL
             );
             CREATE INDEX dates_source ON dates(source);
             CREATE INDEX dates_start ON dates(start);
             -- One row per page with the same rowid as in pages. Words of one and two letters have their own
             -- lists, so a prefix such as the r of weekly r doesn’t merge the lists of every word it starts.
             CREATE VIRTUAL TABLE page_text USING fts5(
                 title, headings, properties, body,
                 tokenize = 'unicode61 remove_diacritics 2',
                 prefix = '1 2'
             );
             PRAGMA user_version = {VERSION};"
        ))
        .map_err(sql)?;
    }
    tx.commit().map_err(sql)?;
    return Ok(conn);
}

/// `fold(x)` compares text without case or accents for filters, and the `fold` collation sorts that way.
/// SQLite's own `lower` and `NOCASE` only know ASCII, so `Ödön` would sort after `Zola`.
fn register_functions(conn: &Connection) -> Result<(), String> {
    let flags = FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC;
    conn.create_scalar_function("fold", 1, flags, |ctx| {
        return Ok(match ctx.get_raw(0) {
            ValueRef::Text(t) => Some(fold(&String::from_utf8_lossy(t)).collect::<String>()),
            ValueRef::Integer(i) => Some(i.to_string()),
            ValueRef::Real(f) => Some(f.to_string()),
            ValueRef::Null | ValueRef::Blob(_) => None,
        });
    })
    .map_err(sql)?;
    conn.create_collation("fold", |a: &str, b: &str| {
        // Accents only break ties, so `Ödön` sits next to `Odon` and still has a stable place
        return fold(a).cmp(fold(b)).then_with(|| {
            return a
                .chars()
                .flat_map(char::to_lowercase)
                .cmp(b.chars().flat_map(char::to_lowercase));
        });
    })
    .map_err(sql)?;
    return Ok(());
}

fn fold(text: &str) -> impl Iterator<Item = char> + '_ {
    return text
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase);
}

/// Text without case or accents, how titles and links compare
pub fn fold_text(text: &str) -> String {
    return fold(text).collect();
}

/// Brings the index up to date with the files: all pages, or only those directly in `folder`. While a watcher
/// follows the workspace, that is the files it named since, wherever they are.
pub fn refresh(conn: &mut Connection, root: &Path, folder: Option<&str>) -> Result<(), String> {
    // A folder's refresh leaves a check of every stamp for the next refresh of all pages
    if folder.is_some() && fresh::is_all(root, Reader::Pages) {
        return refresh_by_stamps(conn, root, folder);
    }
    let Some(pending) = fresh::take(root, Reader::Pages) else {
        return refresh_by_stamps(conn, root, folder);
    };
    if pending.is_empty() {
        return Ok(());
    }
    let result = if pending.all || pending.paths.contains("") {
        refresh_by_stamps(conn, root, None)
    } else {
        refresh_paths(conn, root, &pending.paths)
    };
    if result.is_err() {
        fresh::put_back(root, Reader::Pages, pending);
    }
    return result;
}

/// Re-reads the pages at or below `paths`, the files and folders a watcher named
fn refresh_paths(
    conn: &mut Connection,
    root: &Path,
    paths: &HashSet<String>,
) -> Result<(), String> {
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    for path in paths {
        let is_hidden = path.split('/').any(|part| part.starts_with('.'));
        if is_hidden {
            continue;
        }
        // Not through a link, like the walk
        let meta = files::resolve(root, path)
            .ok()
            .and_then(|full| fs::symlink_metadata(full).ok());
        let below = format!("{path}/");
        let mut on_disk = Vec::new();
        match &meta {
            Some(meta) if meta.is_file() && is_page(path) => on_disk.push(path.clone()),
            Some(meta) if meta.is_dir() => {
                let listed = files::files_below(root, path)?;
                on_disk.extend(listed.into_iter().filter(|p| is_page(p)));
            }
            _ => {}
        }
        let mut gone: Vec<String> = indexed_below(&tx, &below)?
            .into_iter()
            .filter(|p| !on_disk.contains(p))
            .collect();
        if !on_disk.contains(path) {
            gone.push(path.clone());
        }
        for path in gone {
            delete_page(&tx, &path)?;
        }
        for path in on_disk {
            let Some(stamp) = fs::metadata(root.join(&path)).ok().map(|m| stamp_of(&m)) else {
                delete_page(&tx, &path)?;
                continue;
            };
            if indexed_stamp(&tx, &path)? == Some(stamp) {
                continue;
            }
            match fs::read_to_string(root.join(&path)) {
                Ok(text) => upsert_page(&tx, &path, &text, stamp)?,
                // A file that isn't UTF-8 text isn't a page
                Err(_) => delete_page(&tx, &path)?,
            }
        }
    }
    return tx.commit().map_err(sql);
}

fn indexed_below(conn: &Connection, prefix: &str) -> Result<Vec<String>, String> {
    let mut statement = conn
        .prepare_cached("SELECT path FROM pages WHERE substr(path, 1, ?2) = ?1")
        .map_err(sql)?;
    let rows = statement
        .query_map(params![prefix, prefix.chars().count() as i64], |r| r.get(0))
        .map_err(sql)?;
    return rows.collect::<Result<Vec<String>, _>>().map_err(sql);
}

fn indexed_stamp(conn: &Connection, path: &str) -> Result<Option<Stamp>, String> {
    return conn
        .prepare_cached("SELECT modified, changed, size FROM pages WHERE path = ?1")
        .and_then(|mut s| {
            s.query_row(params![path], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .optional()
        })
        .map_err(sql);
}

/// Re-reads the files whose stamps changed: all pages, or only those directly in `folder`
fn refresh_by_stamps(
    conn: &mut Connection,
    root: &Path,
    folder: Option<&str>,
) -> Result<(), String> {
    let on_disk = match folder {
        Some(folder) => pages_in(root, folder)?,
        None => folders::pages(root)?,
    };
    // Immediate, so two refreshes at once take turns instead of failing to upgrade their locks
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let mut indexed: HashMap<String, Stamp> = HashMap::new();
    {
        let (where_clause, args): (&str, Vec<&str>) = match folder {
            Some(folder) => ("WHERE folder = ?1", vec![folder]),
            None => ("", vec![]),
        };
        let mut statement = tx
            .prepare(&format!(
                "SELECT path, modified, changed, size FROM pages {where_clause}"
            ))
            .map_err(sql)?;
        let rows = statement
            .query_map(params_from_iter(args), |r| {
                return Ok((r.get::<_, String>(0)?, (r.get(1)?, r.get(2)?, r.get(3)?)));
            })
            .map_err(sql)?;
        for row in rows {
            let (path, stamp) = row.map_err(sql)?;
            indexed.insert(path, stamp);
        }
    }
    let mut seen = HashSet::new();
    for (path, stamp) in on_disk.iter().zip(stamps(root, &on_disk)) {
        let full = root.join(path);
        let Some(stamp) = stamp else {
            continue;
        };
        seen.insert(path.clone());
        if indexed.get(path) == Some(&stamp) {
            continue;
        }
        // A file that isn't UTF-8 text isn't a page
        let Ok(text) = fs::read_to_string(&full) else {
            delete_page(&tx, path)?;
            continue;
        };
        upsert_page(&tx, path, &text, stamp)?;
    }
    for path in indexed.keys().filter(|p| !seen.contains(*p)) {
        delete_page(&tx, path)?;
    }
    return tx.commit().map_err(sql);
}

/// Stamps of `paths`, `None` for files gone. A big database has thousands, so a few threads read them.
fn stamps(root: &Path, paths: &[String]) -> Vec<Option<Stamp>> {
    let threads = std::thread::available_parallelism().map_or(1, |n| n.get().min(4));
    let chunk = paths.len().div_ceil(threads).max(1);
    let stamp = |path: &String| fs::metadata(root.join(path)).ok().map(|m| stamp_of(&m));
    return std::thread::scope(|scope| {
        let parts: Vec<_> = paths
            .chunks(chunk)
            .map(|part| {
                (
                    part.len(),
                    scope.spawn(move || part.iter().map(stamp).collect()),
                )
            })
            .collect();
        return parts
            .into_iter()
            .flat_map(|(len, handle)| handle.join().unwrap_or_else(|_| vec![None; len]))
            .collect();
    });
}

fn pages_in(root: &Path, folder: &str) -> Result<Vec<String>, String> {
    let dir = files::resolve(root, folder)?;
    let Ok(read) = fs::read_dir(&dir) else {
        return Ok(vec![]);
    };
    let mut paths = Vec::new();
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let is_file = entry.file_type().map(|t| t.is_file()).unwrap_or(false);
        let path = format!("{folder}/{name}");
        if is_file && !name.starts_with('.') && is_page(&path) {
            paths.push(path);
        }
    }
    return Ok(paths);
}

pub fn is_page(path: &str) -> bool {
    return path.to_lowercase().ends_with(".md");
}

/// Modification time, inode change time and size. Tools like `cp -p` keep the modification time and
/// coarse file systems round it, but nothing outside the kernel can set the change time.
pub type Stamp = (i64, i64, i64);

pub fn stamp_of(meta: &fs::Metadata) -> Stamp {
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos() as i64)
        .unwrap_or(0);
    let changed = meta.ctime().saturating_mul(1_000_000_000) + meta.ctime_nsec();
    return (modified, changed, meta.len() as i64);
}

fn upsert_page(conn: &Connection, path: &str, text: &str, stamp: Stamp) -> Result<(), String> {
    let (properties, body) = parse_page(text);
    let folder = path.rsplit_once('/').map(|(f, _)| f).unwrap_or("");
    let title = title_of(path);
    let key = fold_text(&title);
    let json = Value::Object(properties.clone()).to_string();
    let existing: Option<i64> = conn
        .prepare_cached("SELECT id FROM pages WHERE path = ?1")
        .and_then(|mut s| s.query_row(params![path], |r| r.get(0)).optional())
        .map_err(sql)?;
    let id = match existing {
        Some(id) => {
            conn.prepare_cached(
                "UPDATE pages SET folder = ?2, title = ?3, properties = ?4, modified = ?5, changed = ?6,
                 size = ?7, key = ?8 WHERE id = ?1",
            )
            .and_then(|mut s| {
                s.execute(params![
                    id, folder, title, json, stamp.0, stamp.1, stamp.2, key
                ])
            })
            .map_err(sql)?;
            // By rowid, since full-text tables can only look up rows quickly that way
            conn.prepare_cached("DELETE FROM page_text WHERE rowid = ?1")
                .and_then(|mut s| s.execute(params![id]))
                .map_err(sql)?;
            id
        }
        None => {
            conn.prepare_cached(
                "INSERT INTO pages (path, folder, title, properties, modified, changed, size, key)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            )
            .and_then(|mut s| {
                s.execute(params![
                    path, folder, title, json, stamp.0, stamp.1, stamp.2, key
                ])
            })
            .map_err(sql)?;
            conn.last_insert_rowid()
        }
    };
    // The body through the Markdown engine, so links, headings and dates in code don't count
    let document = kioku_markdown::parse(body);
    let facts = kioku_markdown::extract(&document);
    let outline = kioku_markdown::outline(&document);
    let headings: Vec<&str> = outline.iter().map(|h| h.text.as_str()).collect();
    conn.prepare_cached(
        "INSERT INTO page_text (rowid, title, headings, properties, body) VALUES (?1, ?2, ?3, ?4, ?5)",
    )
    .and_then(|mut s| {
        s.execute(params![
            id,
            title,
            headings.join("\n"),
            property_text(&properties),
            kioku_markdown::search_text(&document)
        ])
    })
    .map_err(sql)?;
    for table in PAGE_FACTS {
        conn.prepare_cached(&format!("DELETE FROM {table} WHERE source = ?1"))
            .and_then(|mut s| s.execute(params![id]))
            .map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO links (source, property, target, key) VALUES (?1, ?2, ?3, ?4)")
        .map_err(sql)?;
    for (name, value) in &properties {
        for target in links::in_value(value) {
            insert
                .execute(params![id, name, target, links::key(&target)])
                .map_err(sql)?;
        }
    }
    for link in &facts.links {
        let target = links::target(&link.target);
        if target.is_empty() {
            continue;
        }
        insert
            .execute(params![
                id,
                Option::<&str>::None,
                target,
                links::key(target)
            ])
            .map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO headings (source, level, text, key) VALUES (?1, ?2, ?3, ?4)")
        .map_err(sql)?;
    for heading in outline {
        insert
            .execute(params![
                id,
                heading.level,
                heading.text,
                fold_text(&heading.text)
            ])
            .map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO dates (source, start, end) VALUES (?1, ?2, ?3)")
        .map_err(sql)?;
    for date in &facts.dates {
        // A template's `@{{date:iso}}` has no day until a page is made from it
        let Some(start) = date.start.as_deref().and_then(day_of) else {
            continue;
        };
        let end = date.end.as_deref().and_then(day_of).unwrap_or(start);
        insert.execute(params![id, start, end]).map_err(sql)?;
    }
    return Ok(());
}

// Tables of what a page holds, by the page's id as `source`
const PAGE_FACTS: [&str; 3] = ["links", "headings", "dates"];

/// The `YYYY-MM-DD` a mention's start or end begins with
fn day_of(value: &str) -> Option<&str> {
    return value.get(..10);
}

fn delete_page(conn: &Connection, path: &str) -> Result<(), String> {
    for table in PAGE_FACTS {
        conn.execute(
            &format!("DELETE FROM {table} WHERE source = (SELECT id FROM pages WHERE path = ?1)"),
            params![path],
        )
        .map_err(sql)?;
    }
    conn.execute(
        "DELETE FROM page_text WHERE rowid = (SELECT id FROM pages WHERE path = ?1)",
        params![path],
    )
    .map_err(sql)?;
    conn.execute("DELETE FROM pages WHERE path = ?1", params![path])
        .map_err(sql)?;
    return Ok(());
}

fn title_of(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    return match name.len().checked_sub(3) {
        Some(end) if name[end..].eq_ignore_ascii_case(".md") => name[..end].to_string(),
        _ => name.to_string(),
    };
}

/// Property values as words, so searching for an author finds the row
/// Property values as words for search and its snippets: lists by item, page links by their text
fn property_text(properties: &Map<String, Value>) -> String {
    let mut words = Vec::new();
    for value in properties.values() {
        push_value_text(value, &mut words);
    }
    return words.join(" ");
}

fn push_value_text(value: &Value, words: &mut Vec<String>) {
    match value {
        Value::Null => {}
        Value::String(s) => words.push(link_text(s)),
        Value::Array(items) => items.iter().for_each(|item| push_value_text(item, words)),
        Value::Object(map) => map.values().for_each(|item| push_value_text(item, words)),
        other => words.push(other.to_string()),
    }
}

/// `[[Folder/Page|label]]` as `label`, `[[Folder/Page]]` as `Page`, other text as it is
fn link_text(text: &str) -> String {
    let Some(inner) = text
        .trim()
        .strip_prefix("[[")
        .and_then(|rest| rest.strip_suffix("]]"))
    else {
        return text.to_string();
    };
    if let Some((_, label)) = inner.split_once('|') {
        return label.to_string();
    }
    let target = inner.split('#').next().unwrap_or(inner);
    return target.rsplit('/').next().unwrap_or(target).to_string();
}

/// A page's properties and body, see `pages::frontmatter`
pub fn parse_page(text: &str) -> (Map<String, Value>, &str) {
    return frontmatter::parse(text);
}

/// A YAML mapping's key as a property name
pub fn key_text(key: Yaml) -> Option<String> {
    return match key {
        Yaml::String(s) | Yaml::Real(s) => Some(s),
        Yaml::Integer(i) => Some(i.to_string()),
        Yaml::Boolean(b) => Some(b.to_string()),
        _ => None,
    };
}

pub fn to_json(value: Yaml) -> Value {
    return match value {
        Yaml::String(s) => Value::String(s),
        Yaml::Integer(i) => Value::Number(i.into()),
        Yaml::Real(s) => s
            .parse::<f64>()
            .ok()
            .and_then(Number::from_f64)
            .map(Value::Number)
            .unwrap_or(Value::String(s)),
        Yaml::Boolean(b) => Value::Bool(b),
        Yaml::Array(items) => Value::Array(items.into_iter().map(to_json).collect()),
        Yaml::Hash(hash) => Value::Object(
            hash.into_iter()
                .filter_map(|(k, v)| return Some((key_text(k)?, to_json(v))))
                .collect(),
        ),
        Yaml::Null | Yaml::Alias(_) | Yaml::BadValue => Value::Null,
    };
}

pub use crate::modules::database::query::query_rows;

/// Pages with a link whose title is `title`, and whether a page other than `except` still has that title,
/// so a link by title alone may mean it. Run `refresh` first, once for many calls.
pub fn linking_pages(
    conn: &mut Connection,
    title: &str,
    except: &str,
) -> Result<(Vec<String>, bool), String> {
    let mut statement = conn
        .prepare(
            "SELECT DISTINCT pages.path FROM links JOIN pages ON pages.id = links.source
             WHERE links.key = ?1",
        )
        .map_err(sql)?;
    let paths = statement
        .query_map(params![fold_text(title)], |r| r.get(0))
        .map_err(sql)?
        .collect::<Result<Vec<String>, _>>()
        .map_err(sql)?;
    let others: u32 = conn
        .query_row(
            "SELECT count(*) FROM pages WHERE path != ?1 AND key = ?2",
            params![except, fold_text(title)],
            |r| r.get(0),
        )
        .map_err(sql)?;
    return Ok((paths, others > 0));
}

/// The pages titled `title`, without case or accents, sorted by path. Run `refresh` first.
pub fn titled(conn: &mut Connection, title: &str) -> Result<Vec<String>, String> {
    let mut statement = conn
        .prepare_cached("SELECT path FROM pages WHERE key = ?1 ORDER BY path")
        .map_err(sql)?;
    let paths = statement
        .query_map(params![fold_text(title)], |r| r.get(0))
        .map_err(sql)?
        .collect::<Result<Vec<String>, _>>()
        .map_err(sql)?;
    return Ok(paths);
}

/// Icons by path: `icon:` in a page's frontmatter, and in a database's `database.yaml` keyed by its folder.
/// The sidebar, tabs and links show them, so one call returns all of them.
pub fn icons(conn: &mut Connection, root: &Path) -> Result<HashMap<String, String>, String> {
    refresh(conn, root, None)?;
    let mut icons = HashMap::new();
    let mut statement = conn
        .prepare(
            "SELECT path, json_extract(properties, '$.icon') FROM pages
             WHERE json_type(properties, '$.icon') = 'text'",
        )
        .map_err(sql)?;
    let rows = statement
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(sql)?;
    for row in rows {
        let (path, icon) = row.map_err(sql)?;
        if !icon.trim().is_empty() {
            icons.insert(path, icon.trim().to_string());
        }
    }
    for (folder, schema) in Schemas::load(root)?.databases {
        if let Some(icon) = schema.icon {
            icons.insert(folder, icon);
        }
    }
    return Ok(icons);
}

/// Full-text search over titles, headings, property values and page text, best matches first: a word in the title
/// counts most, then in a heading, a property and the text
pub fn search(
    conn: &mut Connection,
    root: &Path,
    text: &str,
    limit: u32,
) -> Result<Vec<SearchHit>, String> {
    // Each word matches as a prefix, so results show while typing
    let terms: Vec<String> = text
        .split_whitespace()
        .map(|word| format!("\"{}\"*", word.replace('"', "\"\"")))
        .collect();
    if terms.is_empty() {
        return Ok(vec![]);
    }
    refresh(conn, root, None)?;
    let mut statement = conn
        .prepare(
            "SELECT pages.path, pages.title, snippet(page_text, -1, ?2, ?3, '…', 12)
             FROM page_text JOIN pages ON pages.id = page_text.rowid
             WHERE page_text MATCH ?1
             ORDER BY bm25(page_text, 10.0, 5.0, 3.0, 1.0) LIMIT ?4",
        )
        .map_err(sql)?;
    let hits = statement
        .query_map(
            params![terms.join(" "), MATCH_START, MATCH_END, limit],
            |r| {
                return Ok(SearchHit {
                    path: r.get(0)?,
                    title: r.get(1)?,
                    snippet: r.get(2)?,
                });
            },
        )
        .map_err(sql)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql)?;
    return Ok(hits);
}

pub fn sql(error: rusqlite::Error) -> String {
    return format!("Index: {error}");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::Instant;

    fn write(root: &Path, path: &str, text: &str) {
        let full = root.join(path);
        fs::create_dir_all(full.parent().unwrap()).unwrap();
        fs::write(full, text).unwrap();
    }

    fn workspace() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join(".git")).unwrap();
        write(
            dir.path(),
            "Books/database.yaml",
            "properties:\n  - name: Status\n    type: select\n    options: [To read, Reading, Done]\n",
        );
        write(
            dir.path(),
            "Books/Piranesi.md",
            "---\nStatus: Done\nAuthor: Susanna Clarke\nRating: 5\nFinished: 2026-10-12\nOwned: true\n---\nThe house is infinite.\n",
        );
        write(
            dir.path(),
            "Books/The Dispossessed.md",
            "---\nStatus: Reading\nAuthor: Ursula K. Le Guin\nRating: 4\n---\nAnarres and Urras.\n",
        );
        write(
            dir.path(),
            "Books/Ödön.md",
            "---\nStatus: To read\nAuthor: ÖDÖN Horváth\n---\n",
        );
        write(dir.path(), "Books/Untitled.md", "No frontmatter at all\n");
        let conn = open(dir.path()).unwrap();
        return (dir, conn);
    }

    #[test]
    fn icons_come_from_frontmatter_and_database_files() {
        let (dir, mut conn) = workspace();
        write(dir.path(), "Trips.md", "---\nicon: 🧭\n---\nWhere next\n");
        write(dir.path(), "Notes.md", "---\nicon: ''\n---\n");
        write(
            dir.path(),
            "Books/database.yaml",
            "icon: 📚\nproperties:\n  - name: Status\n    type: select\n",
        );
        let icons = icons(&mut conn, dir.path()).unwrap();
        assert_eq!(icons.get("Trips.md").map(String::as_str), Some("🧭"));
        assert_eq!(icons.get("Books").map(String::as_str), Some("📚"));
        assert!(!icons.contains_key("Notes.md"));
        assert!(!icons.contains_key("Books/Piranesi.md"));
    }

    fn query(filters: Vec<Filter>, sorts: Vec<Sort>) -> RowQuery {
        return RowQuery {
            folder: "Books".into(),
            filters: filters.into_iter().map(FilterNode::Condition).collect(),
            sorts,
            group_by: None,
            offset: 0,
            limit: 100,
            order: None,
            this: None,
            today: None,
        };
    }

    fn filter(property: &str, op: FilterOp, value: Value) -> Filter {
        return Filter {
            property: Some(property.into()),
            op,
            value,
        };
    }

    fn sort(property: &str, descending: bool) -> Sort {
        return Sort {
            property: Some(property.into()),
            descending,
        };
    }

    fn titles(page: &RowPage) -> Vec<&str> {
        return page.rows.iter().map(|r| r.title.as_str()).collect();
    }

    #[test]
    fn frontmatter_keeps_dates_as_text_and_types_numbers() {
        let (props, body) =
            parse_page("---\nFinished: 2026-10-12\nRating: 4.5\nOn: yes\n---\nText\n");
        assert_eq!(
            Value::Object(props),
            json!({"Finished": "2026-10-12", "Rating": 4.5, "On": "yes"})
        );
        assert_eq!(body, "Text\n");
        assert!(parse_page("---\n---\nNot frontmatter\n").0.is_empty());
    }

    #[test]
    fn rows_sort_by_title_until_a_view_says_otherwise() {
        let (dir, mut conn) = workspace();
        let page = query_rows(&mut conn, dir.path(), &query(vec![], vec![])).unwrap();
        assert_eq!(
            titles(&page),
            ["Ödön", "Piranesi", "The Dispossessed", "Untitled"]
        );
        assert_eq!((page.matching, page.total), (4, 4));
        assert_eq!(page.rows[1].properties["Rating"], json!(5));
    }

    #[test]
    fn selects_sort_by_option_order_and_empty_values_go_last() {
        let (dir, mut conn) = workspace();
        let by_status = sort("Status", false);
        let page = query_rows(&mut conn, dir.path(), &query(vec![], vec![by_status])).unwrap();
        assert_eq!(
            titles(&page),
            ["Ödön", "The Dispossessed", "Piranesi", "Untitled"]
        );

        let by_rating = sort("Rating", true);
        let page = query_rows(&mut conn, dir.path(), &query(vec![], vec![by_rating])).unwrap();
        assert_eq!(
            titles(&page),
            ["Piranesi", "The Dispossessed", "Ödön", "Untitled"]
        );
    }

    #[test]
    fn filters_match_like_notion() {
        let (dir, mut conn) = workspace();
        let run = |conn: &mut Connection, f: Filter| {
            let page = query_rows(conn, dir.path(), &query(vec![f], vec![])).unwrap();
            return titles(&page)
                .into_iter()
                .map(String::from)
                .collect::<Vec<_>>();
        };
        assert_eq!(
            run(&mut conn, filter("Status", FilterOp::Is, json!("done"))),
            ["Piranesi"]
        );
        // "is not" keeps rows without the property
        assert_eq!(
            run(&mut conn, filter("Status", FilterOp::IsNot, json!("Done"))),
            ["Ödön", "The Dispossessed", "Untitled"]
        );
        // Case and accents are ignored, beyond ASCII too
        assert_eq!(
            run(
                &mut conn,
                filter("Author", FilterOp::Contains, json!("odon"))
            ),
            ["Ödön"]
        );
        assert_eq!(
            run(&mut conn, filter("Rating", FilterOp::Above, json!(4))),
            ["Piranesi"]
        );
        assert_eq!(
            run(
                &mut conn,
                filter("Finished", FilterOp::Below, json!("2026-11-01"))
            ),
            ["Piranesi"]
        );
        assert_eq!(
            run(&mut conn, filter("Owned", FilterOp::Is, json!(true))),
            ["Piranesi"]
        );
        // A missing checkbox counts as unchecked
        assert_eq!(
            run(&mut conn, filter("Owned", FilterOp::Is, json!(false))).len(),
            3
        );
        assert_eq!(
            run(&mut conn, filter("Rating", FilterOp::IsEmpty, Value::Null)).len(),
            2
        );
        let title = Filter {
            property: None,
            op: FilterOp::Contains,
            value: json!("dis"),
        };
        let page = query_rows(&mut conn, dir.path(), &query(vec![title], vec![])).unwrap();
        assert_eq!(
            (titles(&page), page.matching, page.total),
            (vec!["The Dispossessed"], 1, 4)
        );
    }

    #[test]
    fn page_text_is_read_through_the_markdown_engine() {
        let (dir, mut conn) = workspace();
        write(
            dir.path(),
            "Trip.md",
            "---\nWith: \"[[Ada]]\"\n---\n# Lisbon\n\nSee [[Packing#Tent]] on @2026-12-02, back @2026-12-05/2026-12-09T18:00.\n\n::::toggle Plans {level=2}\n:::toggle Day 1\nArrive\n:::\n::::\n\nNot `[[Code]]` or `@2026-01-01`:\n\n```\n[[Fenced]] @2026-01-02\n# Not a heading\n```\n",
        );
        refresh(&mut conn, dir.path(), None).unwrap();
        let rows = |sql: &str| -> Vec<String> {
            let mut statement = conn.prepare(sql).unwrap();
            return statement
                .query_map([], |r| r.get::<_, String>(0))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();
        };
        let source = "(SELECT id FROM pages WHERE path = 'Trip.md')";
        assert_eq!(
            rows(&format!(
                "SELECT coalesce(property, '') || ':' || target FROM links WHERE source = {source} ORDER BY rowid"
            )),
            ["With:Ada", ":Packing"]
        );
        assert_eq!(
            rows(&format!(
                "SELECT level || ' ' || text FROM headings WHERE source = {source} ORDER BY rowid"
            )),
            ["1 Lisbon", "2 Plans"]
        );
        assert_eq!(
            rows(&format!(
                "SELECT start || '/' || end FROM dates WHERE source = {source} ORDER BY rowid"
            )),
            ["2026-12-02/2026-12-02", "2026-12-05/2026-12-09"]
        );
        // Search reads the text a reader sees, code included, without Markdown's syntax
        let hits = search(&mut conn, dir.path(), "arrive", 10).unwrap();
        assert_eq!(hits[0].path, "Trip.md");
        assert!(!hits[0].snippet.contains(":::"), "{}", hits[0].snippet);
        assert_eq!(
            search(&mut conn, dir.path(), "fenced", 10).unwrap()[0].path,
            "Trip.md"
        );
    }

    #[test]
    fn edits_on_disk_reach_the_index() {
        let (dir, mut conn) = workspace();
        let done = || query(vec![filter("Status", FilterOp::Is, json!("Done"))], vec![]);
        assert_eq!(
            query_rows(&mut conn, dir.path(), &done()).unwrap().matching,
            1
        );

        write(
            dir.path(),
            "Books/Ödön.md",
            "---\nStatus: Done\n---\nFinished it in one night.\n",
        );
        fs::remove_file(dir.path().join("Books/Piranesi.md")).unwrap();
        write(dir.path(), "Books/Dune.md", "---\nStatus: Done\n---\n");
        let page = query_rows(&mut conn, dir.path(), &done()).unwrap();
        assert_eq!(titles(&page), ["Dune", "Ödön"]);

        // Deleting the index file loses nothing
        drop(conn);
        fs::remove_file(workspace::local_dir(dir.path()).join("index.sqlite")).unwrap();
        let mut conn = open(dir.path()).unwrap();
        assert_eq!(
            query_rows(&mut conn, dir.path(), &done()).unwrap().matching,
            2
        );
    }

    #[test]
    fn an_edit_that_keeps_size_and_modified_time_is_still_seen() {
        let (dir, mut conn) = workspace();
        let path = dir.path().join("Books/Ödön.md");
        let modified = fs::metadata(&path).unwrap().modified().unwrap();
        let read = || {
            query(
                vec![filter("Status", FilterOp::Is, json!("To read"))],
                vec![],
            )
        };
        assert_eq!(
            query_rows(&mut conn, dir.path(), &read()).unwrap().matching,
            1
        );

        // Same length, and the modification time put back like `cp -p` does
        fs::write(&path, "---\nStatus: Reading\nAuthor: ÖDÖN Horváth\n---\n").unwrap();
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        assert_eq!(
            query_rows(&mut conn, dir.path(), &read()).unwrap().matching,
            0
        );
    }

    #[test]
    fn queries_at_once_share_one_new_index() {
        let (dir, _conn) = workspace();
        fs::remove_file(workspace::local_dir(dir.path()).join("index.sqlite")).unwrap();
        let root = dir.path().to_path_buf();
        let threads: Vec<_> = (0..6)
            .map(|_| {
                let root = root.clone();
                return std::thread::spawn(move || {
                    return with_index(&root, |conn| {
                        return query_rows(conn, &root, &query(vec![], vec![]));
                    })
                    .map(|p| p.total);
                });
            })
            .collect();
        for thread in threads {
            assert_eq!(thread.join().unwrap(), Ok(4));
        }
    }

    #[test]
    fn a_filter_without_a_usable_value_is_skipped() {
        let (dir, mut conn) = workspace();
        let empty = filter("Status", FilterOp::Is, Value::Null);
        let page = query_rows(&mut conn, dir.path(), &query(vec![empty], vec![])).unwrap();
        assert_eq!(page.matching, 4);
    }

    #[test]
    fn search_finds_words_by_prefix_in_text_and_properties() {
        let (dir, mut conn) = workspace();
        write(
            dir.path(),
            "Journal/2026-11-27.md",
            "## What happened\n\nRe-read the house chapter.\n",
        );
        write(dir.path(), ".hidden/Secret.md", "infinite\n");

        let hits = search(&mut conn, dir.path(), "infin", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, "Books/Piranesi.md");
        assert!(
            hits[0].snippet.contains("\u{2}infinite\u{3}"),
            "{}",
            hits[0].snippet
        );

        let hits = search(&mut conn, dir.path(), "le guin", 10).unwrap();
        assert_eq!(hits[0].title, "The Dispossessed");
        // Diacritics don't need typing
        assert_eq!(
            search(&mut conn, dir.path(), "odon", 10).unwrap()[0].title,
            "Ödön"
        );
        let house: Vec<String> = search(&mut conn, dir.path(), "house", 10)
            .unwrap()
            .into_iter()
            .map(|h| h.path)
            .collect();
        assert_eq!(house.len(), 2);
        assert!(search(&mut conn, dir.path(), "  \"  ", 10)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn search_ranks_a_title_above_a_heading_above_the_text() {
        let (dir, mut conn) = workspace();
        write(
            dir.path(),
            "Notes/Diary.md",
            "The orchard was quiet this morning, and the bees were out early.\n",
        );
        write(
            dir.path(),
            "Notes/Plans.md",
            "## Orchard\n\nPrune in February, before the sap rises.\n",
        );
        write(dir.path(), "Notes/Orchard.md", "Apples and pears.\n");
        let order: Vec<String> = search(&mut conn, dir.path(), "orch", 10)
            .unwrap()
            .into_iter()
            .map(|h| h.title)
            .collect();
        assert_eq!(order, ["Orchard", "Plans", "Diary"]);
    }

    #[test]
    fn property_text_reads_lists_and_page_links_as_words() {
        let properties = serde_json::json!({
            "Tags": ["Fitness", "Outdoors"],
            "Goals": ["[[Goal Outcomes/Sub-four marathon]]", "[[Squat 100 kg|Squat]]"],
            "Hours": 6,
            "Done": null
        });
        assert_eq!(
            property_text(properties.as_object().unwrap()),
            "Sub-four marathon Squat 6 Fitness Outdoors"
        );
    }

    /// ⌘K's page-text search on a workspace the size of a real Notion import: 7,000 pages in 200 folders, each with
    /// a heading, tags and a few hundred words. `KIOKU_SEARCH_WORKSPACE=<folder>` runs the same queries on a copy of
    /// a real workspace instead. `cargo test --release -p kioku search_seven_thousand -- --ignored --nocapture`
    /// prints each query's time and fails above the budget.
    #[test]
    #[ignore]
    fn search_seven_thousand_pages() {
        const PAGES: usize = 7_000;
        const BUDGET: Duration = Duration::from_millis(30);
        let words = [
            "week", "weekly", "review", "dopamine", "habit", "sleep", "project", "goal", "routine",
            "reading", "notes", "meeting", "plan", "health", "training", "journal", "ideas",
            "focus", "energy", "morning", "evening", "budget", "travel", "garden", "kitchen",
            "music",
        ];
        let generated = tempfile::tempdir().unwrap();
        let root = match std::env::var("KIOKU_SEARCH_WORKSPACE") {
            Ok(folder) => std::path::PathBuf::from(folder),
            Err(_) => {
                let root = generated.path().to_path_buf();
                fs::create_dir_all(root.join(".git")).unwrap();
                for i in 0..PAGES {
                    let word = |n: usize| words[(i * 7 + n * 5 + n * n / 3) % words.len()];
                    let mut body = format!("## {} {}\n\n", word(1), word(2));
                    for n in 0..300 {
                        body.push_str(word(n));
                        body.push(if n % 15 == 14 { '\n' } else { ' ' });
                    }
                    write(
                        &root,
                        &format!("Area {}/{} {} {i}.md", i % 200, word(3), word(4)),
                        &format!("---\nTags: [{}, {}]\n---\n{body}\n", word(5), word(6)),
                    );
                }
                root
            }
        };
        let mut conn = open(&root).unwrap();
        // As in the app, where the watcher names what changed and a query checks no stamps
        fresh::watch_started(&root);
        let start = Instant::now();
        refresh(&mut conn, &root, None).unwrap();
        eprintln!("indexing: {:?}", start.elapsed());
        let mut slowest = Duration::ZERO;
        for text in [
            "we",
            "wee",
            "week",
            "weekly",
            "weekly r",
            "weekly review",
            "dopa",
            "zzz",
        ] {
            let start = Instant::now();
            let hits = search(&mut conn, &root, text, 20).unwrap();
            let took = start.elapsed();
            slowest = slowest.max(took);
            eprintln!("search {text:?}: {took:?} ({} hits)", hits.len());
        }
        assert!(
            slowest < BUDGET,
            "slowest search {slowest:?}, budget {BUDGET:?}"
        );
    }

    /// `cargo test --release -- --ignored --nocapture` prints how long a big database takes
    #[test]
    #[ignore]
    fn ten_thousand_rows() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join(".git")).unwrap();
        write(
            dir.path(),
            "Big/database.yaml",
            "properties:\n  - name: Status\n    type: select\n    options: [To read, Reading, Done]\n  - name: Rating\n    type: number\n  - name: Pillar\n    type: relation\n    database: Pillars\n    reverse: Rows\n  - name: Score\n    type: formula\n    formula: prop(\"Rating\") * 2 + length(prop(\"Author\"))\n",
        );
        write(
            dir.path(),
            "Pillars/database.yaml",
            "properties:\n  - name: Count\n    type: rollup\n    relation: Rows\n    property: Name\n    function: count\n  - name: Average rating\n    type: rollup\n    relation: Rows\n    property: Score\n    function: average\n",
        );
        for i in 0..50 {
            write(dir.path(), &format!("Pillars/Pillar {i}.md"), "A pillar\n");
        }
        let statuses = ["To read", "Reading", "Done"];
        for i in 0..10_000 {
            write(
                dir.path(),
                &format!("Big/Row {i}.md"),
                &format!(
                    "---\nStatus: {}\nRating: {}\nAuthor: Author {}\nPillar: \"[[Pillar {}]]\"\n---\nNotes for row {i} with some words to search.\n",
                    statuses[i % 3],
                    i % 5,
                    i % 97,
                    i % 50
                ),
            );
        }
        let mut conn = open(dir.path()).unwrap();
        let time = |conn: &mut Connection, label: &str, q: &RowQuery| {
            let start = Instant::now();
            let page = query_rows(conn, dir.path(), q).unwrap();
            eprintln!(
                "{label}: {:?} ({} matching)",
                start.elapsed(),
                page.matching
            );
            return page;
        };
        let big = |filters: Vec<Filter>, sorts: Vec<Sort>| RowQuery {
            folder: "Big".into(),
            ..query(filters, sorts)
        };
        let stored = big(
            vec![filter("Status", FilterOp::IsNot, json!("Done"))],
            vec![sort("Rating", true)],
        );
        time(&mut conn, "first query, building the index", &stored);
        time(
            &mut conn,
            "stored filter and sort, relation and formula shown",
            &stored,
        );
        let linked = big(
            vec![filter("Pillar", FilterOp::Contains, json!("Pillar 7"))],
            vec![],
        );
        assert_eq!(time(&mut conn, "relation contains", &linked).matching, 200);
        let by_formula = big(
            vec![filter("Score", FilterOp::Above, json!(14))],
            vec![sort("Score", true)],
        );
        time(&mut conn, "formula filter and sort", &by_formula);
        let mut grouped = big(vec![], vec![]);
        grouped.group_by = Some(GroupBy {
            property: Some("Status".into()),
            hide_empty: true,
            descending: None,
        });
        time(&mut conn, "grouped by status", &grouped);
        let pillars = RowQuery {
            folder: "Pillars".into(),
            ..query(vec![], vec![sort("Average rating", true)])
        };
        let page = time(
            &mut conn,
            "rollups over 10,000 reverse links, sorted",
            &pillars,
        );
        assert_eq!(page.rows[0].properties["Count"], json!(200));
        let start = Instant::now();
        let hits = search(&mut conn, dir.path(), "author 42", 20).unwrap();
        eprintln!("search: {:?} ({} hits)", start.elapsed(), hits.len());
    }
}
