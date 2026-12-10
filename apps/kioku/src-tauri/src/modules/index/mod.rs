//! A SQLite index of every page, kept as `index.sqlite` in the workspace's local folder (see
//! `Workspace::local_dir`) and never committed.
//!
//! Files stay the source of truth. Before each query the index re-reads only the files whose size or
//! modification time changed, so edits by agents, other apps and pulls are picked up the same way as the
//! app's own. While a watcher follows the workspace, a query re-reads only the files it named and checks no
//! other stamps, see `files::fresh`. Deleting the index loses nothing: it is rebuilt on the next query.
//!
//! A page's body is read through `kioku_markdown`, as the editor and MCP read it: its page links, its headings and
//! toggle headings, its date mentions, its block anchors and embeds, and its text for search. So nothing in code, math
//! or HTML counts.

pub mod commands;
pub mod created;
pub mod folders;

use crate::environment::{events, workspace};
use crate::modules::files::{self, fresh, fresh::Reader};
use kioku_format::database;
use kioku_format::frontmatter;
use kioku_format::links::{self, Pages, Resolved};
use kioku_format::media::Icon;
use kioku_format::names::{self, fold, is_page, stem_of};
use kioku_format::property_text;
use kioku_format::text;
use kioku_format::title;
use kioku_format::title::{aliases, Days};
use kioku_format::views::VIEW_BLOCK;
use rusqlite::functions::FunctionFlags;
use rusqlite::types::ValueRef;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, UNIX_EPOCH};

/// Bump when the tables or what goes into them change, so existing indexes are rebuilt
const VERSION: i64 = 15;

// Marks around matched words in search snippets, characters no page contains
const MATCH_START: &str = "\u{2}";
const MATCH_END: &str = "\u{3}";

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub title: String,
    /// Text around the match, with matched words between `\u{2}` and `\u{3}`
    pub snippet: String,
    /// Whether the page matches only some of the words, found since none matched them all
    pub partial: bool,
}

// The one connection that writes the index, kept in the workspace's entry of the registry, so refreshes and writes
// take turns instead of racing to create or lock the index
#[derive(Default)]
struct IndexConnection(Mutex<Option<Connection>>);

// Read connections not in use, each another connection to the same file, which WAL lets read while the write
// connection writes
#[derive(Default)]
struct IndexReaders(Mutex<Vec<Connection>>);

/// Read connections kept open for the next reads; more open while more reads run at once, and close after
const READERS_KEPT: usize = 4;

/// Which pages a read needs current: every page, or those right in some folders, such as a database's rows
#[derive(Debug, Clone, Copy)]
pub enum Scope<'a> {
    All,
    Folders(&'a [String]),
}

/// Runs `work` on one of the workspace's read connections, once the pages in `scope` are current in the index.
///
/// The refresh runs on the write connection, in turn with every other write, and commits before `work` starts, so
/// `work` sees every write committed before it: its own refresh's, and those of any write that ran before it. In WAL a
/// read connection reads the index as it was when its read began, so a write committing meanwhile neither waits for it
/// nor shows halfway; the next read sees it. A read never holds the write connection while it reads, so a write, such
/// as a new row's, never waits behind a long query.
pub fn read<T>(
    root: &Path,
    scope: Scope<'_>,
    work: impl FnOnce(&Connection) -> Result<T, String>,
) -> Result<T, String> {
    with_index(root, |conn| {
        return match scope {
            Scope::All => refresh(conn, root, None),
            Scope::Folders(folders) => folders
                .iter()
                .try_for_each(|folder| refresh(conn, root, Some(folder))),
        };
    })?;
    let readers = workspace::get(root).state::<IndexReaders>();
    let taken = readers
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .pop();
    let reader = ReadConnection {
        conn: Some(match taken {
            Some(conn) => conn,
            None => open_reader(root)?,
        }),
        readers: &readers,
    };
    return work(
        reader
            .conn
            .as_ref()
            .expect("a reader holds its connection until it drops"),
    );
}

// A read connection in use, which goes back to the kept ones once the read is done, unless the read panicked and may
// have left it in a transaction
struct ReadConnection<'a> {
    conn: Option<Connection>,
    readers: &'a IndexReaders,
}

impl Drop for ReadConnection<'_> {
    fn drop(&mut self) {
        let Some(conn) = self.conn.take() else {
            return;
        };
        if std::thread::panicking() {
            return;
        }
        let mut kept = self
            .readers
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if kept.len() < READERS_KEPT {
            kept.push(conn);
        }
    }
}

// A read connection to the index the write connection opened and set up, with the functions queries call
fn open_reader(root: &Path) -> Result<Connection, String> {
    let conn = Connection::open(workspace::local_dir(root)?.join("index.sqlite")).map_err(sql)?;
    conn.busy_timeout(Duration::from_secs(5)).map_err(sql)?;
    register_functions(&conn)?;
    return Ok(conn);
}

/// Runs `work` with the workspace's write connection, opening it on first use. Reads go through `read`.
pub fn with_index<T>(
    root: &Path,
    work: impl FnOnce(&mut Connection) -> Result<T, String>,
) -> Result<T, String> {
    let index = workspace::get(root).state::<IndexConnection>();
    let mut guard = index.0.lock().unwrap_or_else(|poisoned| {
        // A query that panicked may have left the connection in a transaction, so the next one opens it again
        let mut guard = poisoned.into_inner();
        *guard = None;
        return guard;
    });
    index.0.clear_poison();
    if guard.is_none() {
        *guard = Some(open(root)?);
    }
    let conn = guard
        .as_mut()
        .ok_or_else(|| "Index connection missing".to_string())?;
    return work(conn);
}

/// `with_index` once every page is current by its stamps, not only those the watcher named so far, for an op that
/// plans changing files other than its own by what the index says links to, shows or views them, such as a rename.
/// The watcher can name a file seconds after it changed, and a link an agent wrote just before must not be missed.
/// These ops are rare, so the walk of every file's stamps costs little.
pub fn with_rescanned_index<T>(
    root: &Path,
    work: impl FnOnce(&mut Connection) -> Result<T, String>,
) -> Result<T, String> {
    fresh::rescan(root);
    return with_index(root, |conn| {
        refresh(conn, root, None)?;
        return work(conn);
    });
}

pub fn open(root: &Path) -> Result<Connection, String> {
    let dir = workspace::local_dir(root)?;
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
             DROP TABLE IF EXISTS dates;
             DROP TABLE IF EXISTS aliases;
             DROP TABLE IF EXISTS anchors;
             DROP TABLE IF EXISTS embeds;
             DROP TABLE IF EXISTS views;
             DROP TABLE IF EXISTS created;
             CREATE TABLE pages (
                 id INTEGER PRIMARY KEY,
                 path TEXT NOT NULL UNIQUE,
                 folder TEXT NOT NULL,
                 -- The title's words with its days as written and its links as their pages' titles, which rows,
                 -- search and the sidebar's order go by (`kioku_format::title::words`)
                 title TEXT NOT NULL,
                 -- The title as `title:` holds it, with its mentions and links
                 written TEXT NOT NULL,
                 -- The title as names compare, which links name pages by after their file names
                 key TEXT NOT NULL,
                 -- The file name without `.md` as names compare, which links name pages by first
                 name TEXT NOT NULL,
                 properties TEXT NOT NULL,
                 -- The properties with each text in words, as the title's are, its days as written and its links as
                 -- their pages' titles, NULL where that changes none (`kioku_format::property_text::words`)
                 words TEXT,
                 -- When the page's `created:` says it was made, in nanoseconds since the epoch, which wins over the
                 -- `created` table's time (`created::recorded`)
                 created INTEGER,
                 modified INTEGER NOT NULL,
                 changed INTEGER NOT NULL,
                 size INTEGER NOT NULL
             );
             CREATE INDEX pages_folder ON pages(folder);
             CREATE INDEX pages_key ON pages(key);
             CREATE INDEX pages_name ON pages(name);
             -- A page's `aliases:` as names compare, which links match as they match titles
             CREATE TABLE aliases (
                 source INTEGER NOT NULL,
                 key TEXT NOT NULL
             );
             CREATE INDEX aliases_source ON aliases(source);
             CREATE INDEX aliases_key ON aliases(key);
             -- Wikilinks from frontmatter properties, and from page text with no property
             CREATE TABLE links (
                 source INTEGER NOT NULL,
                 property TEXT,
                 target TEXT NOT NULL,
                 -- The whole target as names compare, as a title or an alias matches it
                 key TEXT NOT NULL,
                 -- The target's last part as names compare, as a file name matches it
                 name TEXT NOT NULL
             );
             CREATE INDEX links_source ON links(source, property);
             CREATE INDEX links_key ON links(key);
             CREATE INDEX links_name ON links(name);
             -- Block anchors, `^id`, lowercased, as ids compare
             CREATE TABLE anchors (
                 source INTEGER NOT NULL,
                 key TEXT NOT NULL
             );
             CREATE INDEX anchors_source ON anchors(source);
             CREATE INDEX anchors_key ON anchors(key);
             -- Embed blocks, `![[target#^id]]`, with their target as `links` keeps it and the anchor lowercased,
             -- NULL for a whole page
             -- The databases ` ```kioku.view ` blocks name, by `database:` as names compare, whose move rewrites them
             CREATE TABLE views (
                 source INTEGER NOT NULL,
                 key TEXT NOT NULL
             );
             CREATE INDEX views_source ON views(source);
             CREATE INDEX views_key ON views(key);
             CREATE TABLE embeds (
                 source INTEGER NOT NULL,
                 target TEXT NOT NULL,
                 key TEXT NOT NULL,
                 name TEXT NOT NULL,
                 anchor TEXT
             );
             CREATE INDEX embeds_source ON embeds(source);
             CREATE INDEX embeds_key ON embeds(key);
             CREATE INDEX embeds_name ON embeds(name);
             -- When each page was made, in nanoseconds since the epoch, by its path, looked up once (`created.rs`)
             CREATE TABLE created (
                 path TEXT PRIMARY KEY,
                 at INTEGER NOT NULL
             );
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

/// `fold(x)` compares text without case or accents for filters, and the `fold` collation sorts that way, see
/// `kioku_format::text`.
/// SQLite's own `lower` and `NOCASE` only know ASCII, so `Ödön` would sort after `Zola`.
fn register_functions(conn: &Connection) -> Result<(), String> {
    let flags = FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC;
    conn.create_scalar_function("fold", 1, flags, |ctx| {
        return Ok(match ctx.get_raw(0) {
            ValueRef::Text(t) => Some(text::fold(&String::from_utf8_lossy(t))),
            ValueRef::Integer(i) => Some(i.to_string()),
            ValueRef::Real(f) => Some(f.to_string()),
            ValueRef::Null | ValueRef::Blob(_) => None,
        });
    })
    .map_err(sql)?;
    conn.create_collation("fold", |a: &str, b: &str| {
        // Accents only break ties, so `Ödön` sits next to `Odon` and still has a stable place
        return text::folded(a).cmp(text::folded(b)).then_with(|| {
            return a
                .chars()
                .flat_map(char::to_lowercase)
                .cmp(b.chars().flat_map(char::to_lowercase));
        });
    })
    .map_err(sql)?;
    return Ok(());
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
    let result = if pending.all || pending.paths.contains("") || pending.paths.len() > MANY_PATHS {
        refresh_by_stamps(conn, root, None)
    } else {
        refresh_paths(conn, root, &pending.paths)
    };
    if result.is_err() {
        fresh::put_back(root, Reader::Pages, pending);
    }
    return result;
}

/// More paths than this, such as a property renamed across a big database, are refreshed by stamps instead, which reads
/// the changed files in batches on another thread while it writes
const MANY_PATHS: usize = READ_BATCH;

/// Re-reads the pages at or below `paths`, the files and folders a watcher named
fn refresh_paths(
    conn: &mut Connection,
    root: &Path,
    paths: &HashSet<String>,
) -> Result<(), String> {
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let mut written = Vec::new();
    for path in paths {
        if files::is_hidden_path(path) {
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
                Ok(text) => {
                    upsert_page(&tx, &path, &text, stamp)?;
                    written.push(path);
                }
                // A file that isn't UTF-8 text isn't a page
                Err(_) => delete_page(&tx, &path)?,
            }
        }
    }
    relink(&tx)?;
    tx.commit().map_err(sql)?;
    let written: Vec<&str> = written.iter().map(String::as_str).collect();
    return created::fill(conn, root, &written);
}

fn indexed_below(conn: &Connection, prefix: &str) -> Result<Vec<String>, String> {
    let mut statement = conn
        .prepare_cached("SELECT path FROM pages WHERE path >= ?1 AND path < ?2")
        .map_err(sql)?;
    // The paths that start with `prefix`, a folder's ending in `/`, sort before it with `0`, the byte after `/`, so
    // the lookup goes by the path's index rather than reading every page
    let end = format!("{}0", prefix.trim_end_matches('/'));
    let rows = statement
        .query_map(params![prefix, end], |r| r.get(0))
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
    let mut indexed: HashMap<String, Stamp> = HashMap::new();
    {
        let (where_clause, args): (&str, Vec<&str>) = match folder {
            Some(folder) => ("WHERE folder = ?1", vec![folder]),
            None => ("", vec![]),
        };
        let mut statement = conn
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
    let mut stale = Vec::new();
    for (path, stamp) in on_disk.iter().zip(stamps(root, &on_disk)) {
        let Some(stamp) = stamp else {
            continue;
        };
        seen.insert(path.clone());
        if indexed.get(path) != Some(&stamp) {
            stale.push((path.as_str(), stamp));
        }
    }
    let mut progress = Progress::new(stale.len());
    let batches: Vec<_> = stale.chunks(READ_BATCH).collect();
    // A transaction per batch, so the first index of a big workspace keeps what it read when it fails, and
    // `kioku mcp` queries in between instead of waiting for all of it
    // The next batch is read while this one is written, so a big refresh takes about as long as its writes
    std::thread::scope(|scope| -> Result<(), String> {
        let mut next = batches
            .first()
            .map(|&batch| scope.spawn(move || read_pages(root, batch)));
        for i in 0..batches.len() {
            let Some(reading) = next.take() else {
                break;
            };
            let pages = reading
                .join()
                .map_err(|_| "Reading pages failed".to_string())??;
            next = batches
                .get(i + 1)
                .map(|&batch| scope.spawn(move || read_pages(root, batch)));
            let tx = begin(conn)?;
            for (path, entry) in &pages {
                match entry {
                    Some(entry) => write_page(&tx, entry)?,
                    // A file that isn't UTF-8 text isn't a page
                    None => delete_page(&tx, path)?,
                }
            }
            tx.commit().map_err(sql)?;
            progress.advance(pages.len());
        }
        return Ok(());
    })?;
    let tx = begin(conn)?;
    for path in indexed.keys().filter(|p| !seen.contains(*p)) {
        delete_page(&tx, path)?;
    }
    let is_changed = !stale.is_empty() || indexed.keys().any(|p| !seen.contains(p));
    if is_changed {
        relink(&tx)?;
    }
    tx.commit().map_err(sql)?;
    let read: Vec<&str> = stale.iter().map(|(path, _)| *path).collect();
    return created::fill(conn, root, &read);
}

/// Reads the titles and property texts that link pages again with their links as the titles of the pages they name,
/// as the index has them now, so a link by title, search and a view's order go by the words they show. A linked
/// page's title reads with its own links alone, so titles that link each other read once.
fn relink(conn: &Connection) -> Result<(), String> {
    relink_titles(conn)?;
    return relink_properties(conn);
}

fn relink_properties(conn: &Connection) -> Result<(), String> {
    let linked: Vec<(i64, String, String, String)> = {
        let mut statement = conn
            .prepare_cached(
                "SELECT id, path, properties, words FROM pages
                 WHERE words IS NOT NULL AND instr(properties, '[[') > 0",
            )
            .map_err(sql)?;
        let rows = statement
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .map_err(sql)?;
        rows.collect::<Result<_, _>>().map_err(sql)?
    };
    for (id, path, properties, before) in linked {
        let properties = serde_json::from_str(&properties).unwrap_or_default();
        let Some(words) = in_words(&properties, |target| linked_title(conn, &path, target)) else {
            continue;
        };
        let text = property_text(&words);
        let words = Value::Object(words).to_string();
        if words == before {
            continue;
        }
        conn.prepare_cached("UPDATE pages SET words = ?2 WHERE id = ?1")
            .and_then(|mut s| s.execute(params![id, words]))
            .map_err(sql)?;
        conn.prepare_cached("UPDATE page_text SET properties = ?2 WHERE rowid = ?1")
            .and_then(|mut s| s.execute(params![id, text]))
            .map_err(sql)?;
    }
    return Ok(());
}

/// `properties` with each text in words, see `kioku_format::property_text::words`, its days as written and its links
/// as `link_title` gives their pages' titles; `None` when that changes none. The index doesn't know a value's type,
/// so any string counts, and a query reads the words only of one whose type is text.
fn in_words(
    properties: &Map<String, Value>,
    link_title: impl Fn(&str) -> Option<String>,
) -> Option<Map<String, Value>> {
    let mut out = properties.clone();
    for (name, value) in &mut out {
        let Value::String(text) = value else {
            continue;
        };
        if name != title::TITLE_KEY && (text.contains('@') || text.contains("[[")) {
            *text = property_text::words(text, Days::Written, &link_title);
        }
    }
    return (out != *properties).then_some(out);
}

fn relink_titles(conn: &Connection) -> Result<(), String> {
    let linked: Vec<(i64, String, String, String)> = {
        let mut statement = conn
            .prepare_cached(
                "SELECT id, path, title, written FROM pages WHERE instr(written, '[[') > 0",
            )
            .map_err(sql)?;
        let rows = statement
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .map_err(sql)?;
        rows.collect::<Result<_, _>>().map_err(sql)?
    };
    for (id, path, before, written) in linked {
        let words = title_words(conn, &path, &written);
        if words == before {
            continue;
        }
        conn.prepare_cached("UPDATE pages SET title = ?2, key = ?3 WHERE id = ?1")
            .and_then(|mut s| s.execute(params![id, words, fold(&words)]))
            .map_err(sql)?;
        conn.prepare_cached("UPDATE page_text SET title = ?2 WHERE rowid = ?1")
            .and_then(|mut s| s.execute(params![id, words]))
            .map_err(sql)?;
    }
    return Ok(());
}

/// The words the index has as the title of the page at `path`, `written` as `title:` holds it: its days as written,
/// its links as the titles of the pages they name
pub fn title_words(conn: &Connection, path: &str, written: &str) -> String {
    return title::words(written, Days::Written, |target| {
        linked_title(conn, path, target)
    });
}

/// The words of a text property's value `written`, by `days`, its links as the titles of the pages they name
pub fn text_words(conn: &Connection, written: &str, days: Days) -> String {
    return property_text::words(written, days, |target| linked_title(conn, "", target));
}

/// The title of the page a link to `target` on the page at `path` names, its own links read alone
fn linked_title(conn: &Connection, path: &str, target: &str) -> Option<String> {
    let Resolved::Page(linked) = links::resolve(&IndexOnly(conn), path, target) else {
        return None;
    };
    return written_title(conn, &linked)
        .ok()
        .flatten()
        .map(|title| title::words_alone(&title, Days::Written));
}

/// The index's pages, which a title's links name while the index reads them; a database a link names reads as its
/// target, as the index doesn't hold databases
struct IndexOnly<'a>(&'a Connection);

impl Pages for IndexOnly<'_> {
    fn named(&self, name: &str) -> Vec<String> {
        return named(self.0, name).unwrap_or_default();
    }

    fn titled(&self, title: &str) -> Vec<String> {
        return titled(self.0, title).unwrap_or_default();
    }

    fn databases(&self) -> Vec<(String, String)> {
        return Vec::new();
    }

    fn is_database(&self, _: &str) -> bool {
        return false;
    }
}

// Pages read and parsed together before their writes, which take turns on the one connection
const READ_BATCH: usize = 256;

/// A write transaction, immediate so two refreshes at once take turns instead of failing to upgrade their locks
fn begin(conn: &mut Connection) -> Result<rusqlite::Transaction<'_>, String> {
    return conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql);
}

/// Reads and parses `pages` on a few threads, since parsing is most of a big refresh. `None` for a file that isn't
/// UTF-8 text. Fails rather than leave pages out, so the refresh reads them again.
fn read_pages<'a>(
    root: &Path,
    pages: &[(&'a str, Stamp)],
) -> Result<Vec<(&'a str, Option<PageEntry>)>, String> {
    let threads = std::thread::available_parallelism().map_or(1, |n| n.get().min(4));
    let chunk = pages.len().div_ceil(threads).max(1);
    let read = |&(path, stamp): &(&'a str, Stamp)| {
        let entry = fs::read_to_string(root.join(path))
            .ok()
            .map(|text| PageEntry::read(path, &text, stamp));
        return (path, entry);
    };
    return std::thread::scope(|scope| {
        let parts: Vec<_> = pages
            .chunks(chunk)
            .map(|part| scope.spawn(move || part.iter().map(read).collect::<Vec<_>>()))
            .collect();
        let mut read = Vec::with_capacity(pages.len());
        for handle in parts {
            read.extend(
                handle
                    .join()
                    .map_err(|_| "Reading pages failed".to_string())?,
            );
        }
        return Ok(read);
    });
}

/// How far a refresh that reads many pages is, such as the first open of a big workspace, so the window can say
/// what it waits for. Sent as `index-progress` events; a refresh of fewer pages sends none.
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgress {
    pub done: usize,
    pub total: usize,
}

struct Progress {
    total: usize,
    done: usize,
}

impl Progress {
    // Fewer pages read quickly enough not to need a word
    const MIN_TOTAL: usize = 500;

    fn new(total: usize) -> Progress {
        let progress = Progress { total, done: 0 };
        progress.send();
        return progress;
    }

    fn advance(&mut self, count: usize) {
        self.done += count;
        self.send();
    }

    fn send(&self) {
        if self.total >= Self::MIN_TOTAL {
            events::emit(&IndexProgress {
                done: self.done,
                total: self.total,
            });
        }
    }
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
    return write_page(conn, &PageEntry::read(path, text, stamp));
}

/// What the index keeps of a page, worked out from its text alone, so a big refresh reads many pages at once and
/// only the writes take turns
struct PageEntry {
    path: String,
    stamp: Stamp,
    folder: String,
    /// The title's words, its links read alone until `relink` reads them as their pages' titles
    title: String,
    /// The title as `title:` holds it
    written: String,
    key: String,
    name: String,
    aliases: Vec<String>,
    /// The frontmatter as JSON
    properties: String,
    /// The frontmatter as JSON with its texts in words, see `in_words`, their links read alone until `relink` reads
    /// them as their pages' titles
    words: Option<String>,
    /// When its `created:` says it was made, in nanoseconds
    created: Option<i64>,
    property_text: String,
    /// Headings and toggle headings in page order, which search reads
    headings: Vec<String>,
    body_text: String,
    /// Wikilinks with the property they are in, `None` for the page's text
    links: Vec<(Option<String>, String)>,
    /// Date mentions by their first and last day
    dates: Vec<(String, String)>,
    /// Block anchors' ids, lowercased
    anchors: Vec<String>,
    /// Embed blocks' targets and anchors' ids, lowercased
    embeds: Vec<(String, Option<String>)>,
    /// The databases its view blocks name, as names compare
    views: Vec<String>,
}

impl PageEntry {
    /// The entry of the page at `path` with `text`. A page the Markdown engine fails on is indexed by its title
    /// alone, so one page can't stop search or leave a whole batch of pages out.
    fn read(path: &str, text: &str, stamp: Stamp) -> PageEntry {
        let parsed = std::panic::catch_unwind(|| PageEntry::parsed(path, text, stamp));
        return parsed.unwrap_or_else(|_| {
            eprintln!("Kioku's Markdown engine failed on {path}, so the index has only its title");
            return PageEntry::titled(path, stamp);
        });
    }

    fn titled(path: &str, stamp: Stamp) -> PageEntry {
        let title = stem_of(path);
        return PageEntry {
            path: path.to_string(),
            stamp,
            folder: names::parent(path).to_string(),
            title: title.to_string(),
            written: title::escaped(title),
            key: fold(title),
            name: fold(stem_of(path)),
            aliases: Vec::new(),
            properties: "{}".to_string(),
            words: None,
            created: None,
            property_text: String::new(),
            headings: Vec::new(),
            body_text: String::new(),
            links: Vec::new(),
            dates: Vec::new(),
            anchors: Vec::new(),
            embeds: Vec::new(),
            views: Vec::new(),
        };
    }

    fn parsed(path: &str, text: &str, stamp: Stamp) -> PageEntry {
        #[cfg(test)]
        if text.contains(tests::PARSE_PANICS) {
            panic!("A page the Markdown engine fails on");
        }
        let (properties, body) = frontmatter::parse(text);
        // The body through the Markdown engine, so links, headings and dates in code don't count
        let document = kioku_markdown::parse(body);
        let written = title::of(&properties, &document, path).written;
        let title = title::words_alone(&written, Days::Written);
        let facts = kioku_markdown::extract(&document);
        let mut page_links: Vec<(Option<String>, String)> = Vec::new();
        for (name, value) in &properties {
            if name == title::TITLE_KEY {
                continue;
            }
            // Among a text's words or alone, and as a list's items
            let targets = match value {
                Value::String(text) => property_text::link_targets(text)
                    .iter()
                    .map(|target| links::target(target).to_string())
                    .collect(),
                _ => links::in_value(value),
            };
            for target in targets {
                page_links.push((Some(name.clone()), target));
            }
        }
        // A title's links are the page's own, as its text's are
        for target in title::link_targets(&written) {
            page_links.push((None, links::target(&target).to_string()));
        }
        for link in &facts.links {
            let target = links::target(&link.target);
            if !target.is_empty() {
                page_links.push((None, target.to_string()));
            }
        }
        let dates = facts
            .dates
            .iter()
            .filter_map(|date| {
                // A template's `@{{date}}` has no day until a page is made from it
                let start = date.start.as_deref().and_then(day_of)?;
                let end = date.end.as_deref().and_then(day_of).unwrap_or(start);
                return Some((start.to_string(), end.to_string()));
            })
            .collect();
        let words = in_words(&properties, |_| None);
        return PageEntry {
            path: path.to_string(),
            stamp,
            folder: names::parent(path).to_string(),
            key: fold(&title),
            name: fold(stem_of(path)),
            aliases: aliases(&properties)
                .iter()
                .map(|alias| fold(alias))
                .collect(),
            title,
            written,
            property_text: property_text(words.as_ref().unwrap_or(&properties)),
            words: words.map(|words| Value::Object(words).to_string()),
            created: created::recorded(&properties),
            properties: Value::Object(properties).to_string(),
            headings: kioku_markdown::outline(&document)
                .into_iter()
                .map(|heading| heading.text)
                .collect(),
            body_text: kioku_markdown::search_text(&document),
            links: page_links,
            dates,
            anchors: kioku_markdown::anchor_ids(&document)
                .iter()
                .map(|id| id.to_ascii_lowercase())
                .collect(),
            embeds: kioku_markdown::embeds(&document)
                .into_iter()
                .map(|embed| {
                    let target = links::target(&embed.target).to_string();
                    return (target, embed.anchor.map(|id| id.to_ascii_lowercase()));
                })
                .filter(|(target, _)| !target.is_empty())
                .collect(),
            views: kioku_markdown::walk(&document.blocks)
                .filter_map(|block| match &block.kind {
                    kioku_markdown::BlockKind::FencedBlock { name, text, .. }
                        if name == VIEW_BLOCK =>
                    {
                        Some(database::view_block_databases(text))
                    }
                    _ => None,
                })
                .flatten()
                .map(|name| fold(name.trim_matches('/')))
                .collect(),
        };
    }
}

fn write_page(conn: &Connection, page: &PageEntry) -> Result<(), String> {
    let PageEntry {
        path,
        stamp,
        folder,
        title,
        written,
        key,
        name,
        properties: json,
        words,
        created,
        ..
    } = page;
    let existing: Option<i64> = conn
        .prepare_cached("SELECT id FROM pages WHERE path = ?1")
        .and_then(|mut s| s.query_row(params![path], |r| r.get(0)).optional())
        .map_err(sql)?;
    let id = match existing {
        Some(id) => {
            conn.prepare_cached(
                "UPDATE pages SET folder = ?2, title = ?3, properties = ?4, modified = ?5, changed = ?6,
                 size = ?7, key = ?8, name = ?9, written = ?10, created = ?11, words = ?12 WHERE id = ?1",
            )
            .and_then(|mut s| {
                s.execute(params![
                    id, folder, title, json, stamp.0, stamp.1, stamp.2, key, name, written, created, words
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
                "INSERT INTO pages (path, folder, title, properties, modified, changed, size, key, name, written, created, words)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            )
            .and_then(|mut s| {
                s.execute(params![
                    path, folder, title, json, stamp.0, stamp.1, stamp.2, key, name, written, created, words
                ])
            })
            .map_err(sql)?;
            conn.last_insert_rowid()
        }
    };
    conn.prepare_cached(
        "INSERT INTO page_text (rowid, title, headings, properties, body) VALUES (?1, ?2, ?3, ?4, ?5)",
    )
    .and_then(|mut s| {
        s.execute(params![
            id,
            title,
            page.headings.join("\n"),
            page.property_text,
            page.body_text
        ])
    })
    .map_err(sql)?;
    for table in PAGE_FACTS {
        conn.prepare_cached(&format!("DELETE FROM {table} WHERE source = ?1"))
            .and_then(|mut s| s.execute(params![id]))
            .map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached(
            "INSERT INTO links (source, property, target, key, name) VALUES (?1, ?2, ?3, ?4, ?5)",
        )
        .map_err(sql)?;
    for (property, target) in &page.links {
        insert
            .execute(params![
                id,
                property,
                target,
                fold(target),
                fold(kioku_format::names::name_of(target))
            ])
            .map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO aliases (source, key) VALUES (?1, ?2)")
        .map_err(sql)?;
    for alias in &page.aliases {
        insert.execute(params![id, alias]).map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO dates (source, start, end) VALUES (?1, ?2, ?3)")
        .map_err(sql)?;
    for (start, end) in &page.dates {
        insert.execute(params![id, start, end]).map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO anchors (source, key) VALUES (?1, ?2)")
        .map_err(sql)?;
    for key in &page.anchors {
        insert.execute(params![id, key]).map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached(
            "INSERT INTO embeds (source, target, key, name, anchor) VALUES (?1, ?2, ?3, ?4, ?5)",
        )
        .map_err(sql)?;
    for (target, anchor) in &page.embeds {
        insert
            .execute(params![
                id,
                target,
                fold(target),
                fold(kioku_format::names::name_of(target)),
                anchor
            ])
            .map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO views (source, key) VALUES (?1, ?2)")
        .map_err(sql)?;
    for key in &page.views {
        insert.execute(params![id, key]).map_err(sql)?;
    }
    return Ok(());
}

// Tables of what a page holds, by the page's id as `source`
const PAGE_FACTS: [&str; 6] = ["links", "dates", "aliases", "anchors", "embeds", "views"];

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
    conn.execute("DELETE FROM created WHERE path = ?1", params![path])
        .map_err(sql)?;
    return Ok(());
}

/// Property values as words for search and its snippets: lists by item, page links by their text. `properties` has its
/// texts in words, see `in_words`.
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

/// Every link whose last part is one of `names` or whose whole target is one of `keys`, compared as names, as
/// `(source, property, target)`, the property `None` for a link in the page's text: the links that may name a page
/// with such a file name, title or alias. Run `refresh` first.
pub fn links_to(
    conn: &Connection,
    names: &[String],
    keys: &[String],
) -> Result<Vec<(String, Option<String>, String)>, String> {
    let mut found = Vec::new();
    for (column, values) in [("name", names), ("key", keys)] {
        let mut statement = conn
            .prepare_cached(&format!(
                "SELECT pages.path, links.property, links.target FROM links JOIN pages ON pages.id = links.source
                 WHERE links.{column} = ?1"
            ))
            .map_err(sql)?;
        for value in values {
            let rows = statement
                .query_map(params![fold(value)], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
                })
                .map_err(sql)?;
            for row in rows {
                found.push(row.map_err(sql)?);
            }
        }
    }
    found.sort();
    found.dedup();
    return Ok(found);
}

/// Every link in the page at `path` as `(property, target)`, each once
pub fn links_in(conn: &Connection, path: &str) -> Result<Vec<(Option<String>, String)>, String> {
    let mut statement = conn
        .prepare_cached(
            "SELECT DISTINCT links.property, links.target FROM links JOIN pages ON pages.id = links.source
             WHERE pages.path = ?1",
        )
        .map_err(sql)?;
    let targets = statement
        .query_map(params![path], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(sql)?
        .collect::<Result<Vec<(Option<String>, String)>, _>>()
        .map_err(sql)?;
    return Ok(targets);
}

/// The pages whose ` ```kioku.view ` blocks may show one of the databases at `folders`: those naming one by its
/// folder or by its folder's name, sorted by path. Run `refresh` first.
pub fn pages_viewing(conn: &Connection, folders: &[String]) -> Result<Vec<String>, String> {
    let keys: HashSet<String> = folders
        .iter()
        .flat_map(|folder| [fold(folder), fold(names::name_of(folder))])
        .collect();
    let mut statement = conn
        .prepare_cached(
            "SELECT DISTINCT pages.path FROM views JOIN pages ON pages.id = views.source
             WHERE views.key = ?1",
        )
        .map_err(sql)?;
    let mut pages = std::collections::BTreeSet::new();
    for key in keys {
        let found = statement
            .query_map(params![key], |r| r.get::<_, String>(0))
            .map_err(sql)?
            .collect::<Result<Vec<String>, _>>()
            .map_err(sql)?;
        pages.extend(found);
    }
    return Ok(pages.into_iter().collect());
}

/// The pages holding a block anchor `id`, compared without case, sorted by path. Run `refresh` first.
pub fn anchored_in(conn: &Connection, id: &str) -> Result<Vec<String>, String> {
    let mut statement = conn
        .prepare_cached(
            "SELECT DISTINCT pages.path FROM anchors JOIN pages ON pages.id = anchors.source
             WHERE anchors.key = ?1 ORDER BY pages.path",
        )
        .map_err(sql)?;
    return statement
        .query_map(params![id.to_ascii_lowercase()], |r| r.get(0))
        .map_err(sql)?
        .collect::<Result<Vec<String>, _>>()
        .map_err(sql);
}

/// The pages with a link or embed that may name the page at `path`, by its file name, its title or an alias, each
/// once, sorted by path. Run `refresh` first.
pub fn linking_pages(conn: &Connection, path: &str) -> Result<Vec<String>, String> {
    let mut names = vec![stem_of(path).to_string()];
    let mut keys = names.clone();
    if let Some((title, aliases)) = title_and_aliases(conn, path)? {
        keys.push(title);
        keys.extend(aliases);
    }
    names.dedup();
    let mut pages: Vec<String> = links_to(conn, &names, &keys)?
        .into_iter()
        .map(|(source, _, _)| source)
        .collect();
    pages.sort();
    pages.dedup();
    return Ok(pages);
}

/// Every embed that may show the page at `path`, by its file name, its title or an alias, as
/// `(source, target, anchor)`, the anchor lowercased and `None` for the whole page, the most recently changed pages
/// first. Run `refresh` first.
pub fn embeds_naming(
    conn: &Connection,
    path: &str,
) -> Result<Vec<(String, String, Option<String>)>, String> {
    let mut keys = vec![fold(stem_of(path))];
    if let Some((title, aliases)) = title_and_aliases(conn, path)? {
        keys.push(fold(&title));
        keys.extend(aliases.iter().map(|alias| fold(alias)));
    }
    let mut statement = conn
        .prepare_cached(
            "SELECT pages.path, embeds.target, embeds.anchor FROM embeds JOIN pages ON pages.id = embeds.source
             WHERE embeds.name = ?1 OR embeds.key = ?2
             ORDER BY pages.modified DESC, pages.path, embeds.rowid",
        )
        .map_err(sql)?;
    let mut found = Vec::new();
    for key in &keys {
        let rows = statement
            .query_map(params![keys[0], key], |r| {
                return Ok((r.get(0)?, r.get(1)?, r.get(2)?));
            })
            .map_err(sql)?;
        for row in rows {
            let row: (String, String, Option<String>) = row.map_err(sql)?;
            if !found.contains(&row) {
                found.push(row);
            }
        }
    }
    return Ok(found);
}

/// The pages whose file name without `.md` is `name`, compared as names, sorted by path. Run `refresh` first.
pub fn named(conn: &Connection, name: &str) -> Result<Vec<String>, String> {
    return paths_where(
        conn,
        "SELECT path FROM pages WHERE name = ?1 ORDER BY path",
        name,
    );
}

/// The pages whose title or one of whose aliases is `title`, compared as names, sorted by path. Run `refresh` first.
pub fn titled(conn: &Connection, title: &str) -> Result<Vec<String>, String> {
    return paths_where(
        conn,
        "SELECT path FROM pages WHERE key = ?1
         UNION SELECT pages.path FROM aliases JOIN pages ON pages.id = aliases.source WHERE aliases.key = ?1
         ORDER BY 1",
        title,
    );
}

fn paths_where(conn: &Connection, query: &str, value: &str) -> Result<Vec<String>, String> {
    let mut statement = conn.prepare_cached(query).map_err(sql)?;
    let paths = statement
        .query_map(params![fold(value)], |r| r.get(0))
        .map_err(sql)?
        .collect::<Result<Vec<String>, _>>()
        .map_err(sql)?;
    return Ok(paths);
}

/// A page's title and aliases as the index read them, `None` for a page it doesn't have. Run `refresh` first.
pub fn title_and_aliases(
    conn: &Connection,
    path: &str,
) -> Result<Option<(String, Vec<String>)>, String> {
    let found: Option<(String, String)> = conn
        .prepare_cached("SELECT title, properties FROM pages WHERE path = ?1")
        .and_then(|mut s| {
            s.query_row(params![path], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()
        })
        .map_err(sql)?;
    return Ok(found.map(|(title, properties)| {
        let properties: Map<String, Value> = serde_json::from_str(&properties).unwrap_or_default();
        return (title, aliases(&properties));
    }));
}

/// A page's title as `title:` holds it, `None` for a page the index doesn't have. Run `refresh` first.
pub fn written_title(conn: &Connection, path: &str) -> Result<Option<String>, String> {
    return conn
        .prepare_cached("SELECT written FROM pages WHERE path = ?1")
        .and_then(|mut s| s.query_row(params![path], |r| r.get(0)).optional())
        .map_err(sql);
}

/// A page's title as `title:` holds it and its `icon:`, `None` for a path the index has no page at. Run `refresh` first.
pub fn name_of(conn: &Connection, path: &str) -> Result<Option<(String, Option<String>)>, String> {
    return conn
        .prepare_cached(
            "SELECT written, CASE WHEN json_type(properties, '$.icon') = 'text'
                 THEN json_extract(properties, '$.icon') END
             FROM pages WHERE path = ?1",
        )
        .and_then(|mut s| {
            s.query_row(params![path], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()
        })
        .map_err(sql);
}

/// The titles, as `title:` holds them, of the pages whose words differ from them: those with a date mention, a page
/// link or an escape, by path. Run `refresh` first.
pub fn written_titles(conn: &Connection) -> Result<Vec<(String, String)>, String> {
    let mut statement = conn
        .prepare_cached("SELECT path, written FROM pages WHERE written != title")
        .map_err(sql)?;
    return statement
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(sql)?
        .collect::<Result<_, _>>()
        .map_err(sql);
}

/// Every page's title by its words, with its days as written (`kioku_format::title::words`); `pages::shown` adds
/// databases'
pub fn titles(conn: &Connection) -> Result<HashMap<String, String>, String> {
    let mut statement = conn.prepare("SELECT path, title FROM pages").map_err(sql)?;
    return statement
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(sql)?
        .collect::<Result<_, _>>()
        .map_err(sql);
}

/// The titles of the pages right in `folders`, as `titles` gives them, for a list of a few folders rather than all
pub fn titles_in(conn: &Connection, folders: &[&str]) -> Result<HashMap<String, String>, String> {
    let mut statement = conn
        .prepare_cached("SELECT path, title FROM pages WHERE folder = ?1")
        .map_err(sql)?;
    let mut titles = HashMap::new();
    for folder in folders {
        let rows = statement
            .query_map([folder], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(sql)?;
        for row in rows {
            let (path, title) = row.map_err(sql)?;
            titles.insert(path, title);
        }
    }
    return Ok(titles);
}

/// Every page's icon by path, `icon:` in its frontmatter, an emoji or a file; `pages::shown` adds databases'
pub fn icons(conn: &Connection) -> Result<HashMap<String, Icon>, String> {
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
        if let Some(icon) = Icon::read(&icon) {
            icons.insert(path, icon);
        }
    }
    return Ok(icons);
}

/// Pages and databases by when they were last edited, the latest first, which ⌘K ranks by after the pages opened
/// lately. A page was edited when its file last changed, which a Notion import sets to Notion's last edit; a
/// database when its latest row was.
pub fn by_edit(conn: &Connection, root: &Path) -> Result<Vec<String>, String> {
    let databases: HashSet<String> = folders::databases(root)?.into_iter().collect();
    let mut statement = conn
        .prepare("SELECT path, folder FROM pages ORDER BY modified DESC, path")
        .map_err(sql)?;
    let rows = statement
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(sql)?;
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for row in rows {
        let (path, folder) = row.map_err(sql)?;
        out.push(path);
        if databases.contains(&folder) && seen.insert(folder.clone()) {
            out.push(folder);
        }
    }
    return Ok(out);
}

/// `text` as a full-text query of `page_text`: each word matches as a prefix, so results show while typing, and every
/// word must match. Empty for text without words.
pub fn match_terms(text: &str) -> String {
    return text
        .split_whitespace()
        .map(|word| format!("\"{}\"*", word.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" ");
}

/// Full-text search over titles, headings, property values and page text, best matches first: a word in the title
/// counts most, then in a heading, a property and the text. When no page has every word, the pages with most of them
/// come instead, as Notion lists its best matches, marked `partial`.
pub fn search(conn: &Connection, text: &str, limit: u32) -> Result<Vec<SearchHit>, String> {
    let terms = match_terms(text);
    if terms.is_empty() {
        return Ok(vec![]);
    }
    let mut statement = conn
        .prepare(
            "SELECT pages.path, pages.title, snippet(page_text, -1, ?2, ?3, '…', 12)
             FROM page_text JOIN pages ON pages.id = page_text.rowid
             WHERE page_text MATCH ?1
             ORDER BY bm25(page_text, 10.0, 5.0, 3.0, 1.0) LIMIT ?4",
        )
        .map_err(sql)?;
    let hits = statement
        .query_map(params![terms, MATCH_START, MATCH_END, limit], |r| {
            return Ok(SearchHit {
                path: r.get(0)?,
                title: r.get(1)?,
                snippet: r.get(2)?,
                partial: false,
            });
        })
        .map_err(sql)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql)?;
    if !hits.is_empty() {
        return Ok(hits);
    }
    return partial_search(conn, text, limit);
}

/// The pages matching some of `text`'s words, most words first, then by `bm25` as `search` ranks. Each word matches
/// as a prefix, and a plural's `s` is left off, so "cables" finds "cable". Empty for one word, which `search` found
/// nothing for already.
fn partial_search(conn: &Connection, text: &str, limit: u32) -> Result<Vec<SearchHit>, String> {
    let words: Vec<String> = text
        .split_whitespace()
        .map(|word| {
            let stem = match word.strip_suffix('s') {
                Some(stem) if stem.chars().count() >= 3 && !stem.ends_with('s') => stem,
                _ => word,
            };
            return format!("\"{}\"*", stem.replace('"', "\"\""));
        })
        .collect();
    if words.len() < 2 {
        return Ok(Vec::new());
    }
    // How many of the words each page has, by its row
    let mut counts: HashMap<i64, usize> = HashMap::new();
    let mut statement = conn
        .prepare("SELECT rowid FROM page_text WHERE page_text MATCH ?1")
        .map_err(sql)?;
    for word in &words {
        let rows = statement
            .query_map(params![word], |r| r.get::<_, i64>(0))
            .map_err(sql)?;
        for row in rows {
            *counts.entry(row.map_err(sql)?).or_default() += 1;
        }
    }
    let mut statement = conn
        .prepare(
            "SELECT page_text.rowid, pages.path, pages.title, snippet(page_text, -1, ?2, ?3, '…', 12)
             FROM page_text JOIN pages ON pages.id = page_text.rowid
             WHERE page_text MATCH ?1
             ORDER BY bm25(page_text, 10.0, 5.0, 3.0, 1.0)",
        )
        .map_err(sql)?;
    let mut ranked = statement
        .query_map(params![words.join(" OR "), MATCH_START, MATCH_END], |r| {
            let hit = SearchHit {
                path: r.get(1)?,
                title: r.get(2)?,
                snippet: r.get(3)?,
                partial: true,
            };
            return Ok((r.get::<_, i64>(0)?, hit));
        })
        .map_err(sql)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql)?;
    // Stable, so pages with as many words keep `bm25`'s order
    ranked.sort_by_key(|(row, _)| std::cmp::Reverse(counts.get(row).copied().unwrap_or(0)));
    return Ok(ranked
        .into_iter()
        .take(limit as usize)
        .map(|(_, hit)| hit)
        .collect());
}

pub fn sql(error: rusqlite::Error) -> String {
    return format!("Index: {error}");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::database::query::{
        query_rows, Filter, FilterNode, FilterOp, GroupBy, RowPage, RowQuery, Sort,
    };
    use serde_json::json;
    use std::time::Instant;

    /// Text that makes the Markdown engine panic in tests, as a bug in it would on some page
    pub const PARSE_PANICS: &str = "\u{0}panic in tests\u{0}";

    #[test]
    fn a_query_no_page_has_every_word_of_lists_the_pages_with_most_of_them() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        crate::modules::testing::opened(root);
        write(root, "Solar panel.md", "Two panels on the roof\n");
        write(root, "Panel mounts.md", "Brackets\n");
        write(root, "Cable list.md", "Solar cable, 6 mm\n");
        write(root, "Groceries.md", "Bread\n");
        let found = |text: &str| -> Vec<(String, bool)> {
            let hits = read(root, Scope::All, |conn| search(conn, text, 10)).unwrap();
            return hits
                .into_iter()
                .map(|hit| (hit.path, hit.partial))
                .collect();
        };

        // Every word found: only those pages
        assert_eq!(
            found("solar panel"),
            [("Solar panel.md".to_string(), false)]
        );
        // "cables" finds "cable", and the pages with two of the three words come before the one with one
        let partial = found("solar panel cables");
        assert!(partial.iter().all(|(_, is_partial)| *is_partial));
        let paths: Vec<&str> = partial.iter().map(|(path, _)| path.as_str()).collect();
        assert_eq!(paths.len(), 3, "{paths:?}");
        assert_eq!(paths[2], "Panel mounts.md");
        assert!(!paths.contains(&"Groceries.md"));
    }

    #[test]
    fn a_watcher_naming_more_pages_than_a_batch_reads_each_of_them() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        crate::modules::testing::opened(root);
        let pages: Vec<String> = (0..MANY_PATHS + 10)
            .map(|i| format!("Tasks/Task {i}.md"))
            .collect();
        for page in &pages {
            write(root, page, "Beans\n");
        }
        let found = |text: &str| -> usize {
            return read(root, Scope::All, |conn| search(conn, text, 1000))
                .unwrap()
                .len();
        };
        assert_eq!(found("beans"), pages.len());
        fresh::watch_started(root);
        found("beans");

        for page in &pages[1..] {
            write(root, page, "Lentils\n");
        }
        fs::remove_file(root.join(&pages[0])).unwrap();
        fresh::changed(root, &pages);

        assert_eq!(found("lentils"), pages.len() - 1);
        assert_eq!(found("beans"), 0);
    }

    #[test]
    fn a_page_the_markdown_engine_fails_on_keeps_search_working() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        crate::modules::testing::opened(root);
        write(root, "Journal.md", "Felt rested\n");
        write(root, "Broken.md", &format!("Beans {PARSE_PANICS}\n"));
        let found = |text: &str| -> Vec<String> {
            let hits = read(root, Scope::All, |conn| search(conn, text, 10)).unwrap();
            return hits.into_iter().map(|hit| hit.path).collect();
        };

        assert_eq!(found("broken"), ["Broken.md"]);
        assert_eq!(found("felt"), ["Journal.md"]);
        // Read again one by one, as a watcher names it
        fresh::watch_started(root);
        found("felt");
        write(root, "Broken.md", &format!("Peas {PARSE_PANICS}\n"));
        fresh::changed(root, &["Broken.md".to_string()]);
        assert_eq!(found("broken"), ["Broken.md"]);

        // A query that panics holding the connection leaves the next one working
        let panicked = std::panic::catch_unwind(|| {
            with_index(root, |_| -> Result<(), String> { panic!("A query fails") })
        });
        assert!(panicked.is_err());
        assert_eq!(found("felt"), ["Journal.md"]);
    }

    // New in a view, while the view's query reads the index after the last write: the new row is made, and its file
    // list read, while the query still reads, rather than after it
    #[test]
    fn a_new_row_never_waits_behind_a_running_query() {
        use crate::modules::pages::commands::create_page;
        use std::sync::mpsc;

        // Prepare: a read that holds its connection until it is let go
        let (_dir, root) = crate::modules::testing::workspace();
        let path = Path::new(&root).to_path_buf();
        let (started, has_started) = mpsc::channel();
        let (release, released) = mpsc::channel::<()>();
        let query = std::thread::spawn(move || {
            return read(&path, Scope::All, |conn| {
                started.send(()).unwrap();
                released.recv().unwrap();
                return search(conn, "body", 10);
            });
        });
        has_started.recv().unwrap();

        // Act: a new row, as the window's New makes it in a database without templates
        let (made, has_made) = mpsc::channel();
        std::thread::spawn(move || {
            let row = create_page(root, "Goals".into(), "Swim".into(), "".into(), None, None);
            made.send(row).unwrap();
        });
        let created = has_made.recv_timeout(Duration::from_secs(10));
        release.send(()).unwrap();

        // Assert
        let created = created.expect("the new row is made while the query reads");
        assert_eq!(created.unwrap().path, "Goals/swim.md");
        assert_eq!(query.join().unwrap().unwrap().len(), 1);
    }

    // A database's move reads only the pages whose views name it, which keeps it fast in a workspace of thousands of
    // pages, rather than every page with a view block
    #[test]
    fn finds_the_pages_whose_views_name_a_database_by_its_folder_or_its_name() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        crate::modules::testing::opened(root);
        write(
            root,
            "By path.md",
            "```kioku.view\ndatabase: garden/beds\n```\n",
        );
        write(
            root,
            "By name.md",
            "- Beds\n\n  ```kioku.view\n  database: Beds\n  ```\n",
        );
        write(
            root,
            "In a tab.md",
            "```kioku.view\ndatabase: tools\ntabs:\n  - view: All\n  - database: garden/beds/\n```\n",
        );
        write(root, "Other.md", "```kioku.view\ndatabase: tools\n```\n");
        write(
            root,
            "Code.md",
            "````md\n```kioku.view\ndatabase: garden/beds\n```\n````\n",
        );
        write(root, "Years.md", "```kioku.view\ndatabase: 2026\n```\n");
        let viewing = |folder: &str| -> Vec<String> {
            return with_index(root, |conn| {
                refresh(conn, root, None)?;
                return pages_viewing(conn, &[folder.to_string()]);
            })
            .unwrap();
        };

        assert_eq!(
            viewing("garden/beds"),
            ["By name.md", "By path.md", "In a tab.md"]
        );
        assert_eq!(viewing("tools"), ["In a tab.md", "Other.md"]);
        assert_eq!(viewing("log/2026"), ["Years.md"]);
    }

    // `search` on an index brought up to date first, as `read` brings it
    fn search_in(
        conn: &mut Connection,
        root: &Path,
        text: &str,
        limit: u32,
    ) -> Result<Vec<SearchHit>, String> {
        refresh(conn, root, None)?;
        return search(conn, text, limit);
    }

    fn write(root: &Path, path: &str, text: &str) {
        let full = root.join(path);
        fs::create_dir_all(full.parent().unwrap()).unwrap();
        fs::write(full, text).unwrap();
    }

    /// A Books database of four rows, indexed in a fresh index
    fn indexed_books() -> (tempfile::TempDir, Connection) {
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

    fn query(filters: Vec<Filter>, sorts: Vec<Sort>) -> RowQuery {
        return RowQuery {
            folder: "Books".into(),
            path: None,
            filters: filters.into_iter().map(FilterNode::Condition).collect(),
            sorts,
            group_by: None,
            sub_group: None,
            offset: 0,
            limit: 100,
            order: None,
            this: None,
            today: None,
            search: None,
            calculate: vec![],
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
    fn rows_list_in_the_order_they_were_made_until_a_view_says_otherwise() {
        let (dir, mut conn) = indexed_books();
        let page = query_rows(&mut conn, dir.path(), &query(vec![], vec![])).unwrap();
        // In no version, by when their files were made, as they were written
        assert_eq!(
            titles(&page),
            ["Piranesi", "The Dispossessed", "Ödön", "Untitled"]
        );
        assert_eq!((page.matching, page.total), (4, 4));
        assert_eq!(page.rows[0].properties["Rating"], json!(5));
    }

    #[test]
    fn selects_sort_by_option_order_and_empty_values_go_last() {
        let (dir, mut conn) = indexed_books();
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
        let (dir, mut conn) = indexed_books();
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
            ["The Dispossessed", "Ödön", "Untitled"]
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
        let (dir, mut conn) = indexed_books();
        write(
            dir.path(),
            "Trip.md",
            "---\nWith: \"[[Ada]]\"\n---\n# Lisbon\n\nSee [[Packing#Tent]] on @2026-12-02, back @2026-12-05/2026-12-09T18:00.\n\n::::toggle Plans {heading=2}\n:::toggle Day 1\nArrive\n:::\n::::\n\nNot `[[Code]]` or `@2026-01-01`:\n\n```\n[[Fenced]] @2026-01-02\n# Not a heading\n```\n",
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
                "SELECT headings FROM page_text WHERE rowid = {source}"
            )),
            ["Lisbon\nPlans"]
        );
        assert_eq!(
            rows(&format!(
                "SELECT start || '/' || end FROM dates WHERE source = {source} ORDER BY rowid"
            )),
            ["2026-12-02/2026-12-02", "2026-12-05/2026-12-09"]
        );
        // Search reads the text a reader sees, code included, without Markdown's syntax
        let hits = search_in(&mut conn, dir.path(), "arrive", 10).unwrap();
        assert_eq!(hits[0].path, "Trip.md");
        assert!(!hits[0].snippet.contains(":::"), "{}", hits[0].snippet);
        assert_eq!(
            search_in(&mut conn, dir.path(), "fenced", 10).unwrap()[0].path,
            "Trip.md"
        );
    }

    #[test]
    fn edits_on_disk_reach_the_index() {
        let (dir, mut conn) = indexed_books();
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
        assert_eq!(titles(&page), ["Ödön", "Dune"]);

        // Deleting the index file loses nothing
        drop(conn);
        fs::remove_file(
            workspace::local_dir(dir.path())
                .unwrap()
                .join("index.sqlite"),
        )
        .unwrap();
        let mut conn = open(dir.path()).unwrap();
        assert_eq!(
            query_rows(&mut conn, dir.path(), &done()).unwrap().matching,
            2
        );
    }

    #[test]
    fn an_edit_that_keeps_size_and_modified_time_is_still_seen() {
        let (dir, mut conn) = indexed_books();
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
        let (dir, _conn) = indexed_books();
        fs::remove_file(
            workspace::local_dir(dir.path())
                .unwrap()
                .join("index.sqlite"),
        )
        .unwrap();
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
        let (dir, mut conn) = indexed_books();
        let empty = filter("Status", FilterOp::Is, Value::Null);
        let page = query_rows(&mut conn, dir.path(), &query(vec![empty], vec![])).unwrap();
        assert_eq!(page.matching, 4);
    }

    #[test]
    fn search_finds_words_by_prefix_in_text_and_properties() {
        let (dir, mut conn) = indexed_books();
        write(
            dir.path(),
            "Journal/2026-11-27.md",
            "## What happened\n\nRe-read the house chapter.\n",
        );
        write(dir.path(), ".hidden/Secret.md", "infinite\n");

        let hits = search_in(&mut conn, dir.path(), "infin", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, "Books/Piranesi.md");
        assert!(
            hits[0].snippet.contains("\u{2}infinite\u{3}"),
            "{}",
            hits[0].snippet
        );

        let hits = search_in(&mut conn, dir.path(), "le guin", 10).unwrap();
        assert_eq!(hits[0].title, "The Dispossessed");
        // Diacritics don't need typing
        assert_eq!(
            search_in(&mut conn, dir.path(), "odon", 10).unwrap()[0].title,
            "Ödön"
        );
        let house: Vec<String> = search_in(&mut conn, dir.path(), "house", 10)
            .unwrap()
            .into_iter()
            .map(|h| h.path)
            .collect();
        assert_eq!(house.len(), 2);
        assert!(search_in(&mut conn, dir.path(), "  \"  ", 10)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn search_ranks_a_title_above_a_heading_above_the_text() {
        let (dir, mut conn) = indexed_books();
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
        let order: Vec<String> = search_in(&mut conn, dir.path(), "orch", 10)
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
            let hits = search_in(&mut conn, &root, text, 20).unwrap();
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
            "properties:\n  - name: Count\n    type: rollup\n    relation: Rows\n    property: title\n    function: count\n  - name: Average rating\n    type: rollup\n    relation: Rows\n    property: Score\n    function: average\n",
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
        let hits = search_in(&mut conn, dir.path(), "author 42", 20).unwrap();
        eprintln!("search: {:?} ({} hits)", start.elapsed(), hits.len());
    }
}
