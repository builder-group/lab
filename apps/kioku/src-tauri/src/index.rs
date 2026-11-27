//! A SQLite index of every page, kept in `.git/kioku/index.sqlite` and never committed.
//!
//! Files stay the source of truth. Before each query the index re-reads only the files whose size or
//! modification time changed, so edits by agents, other apps and pulls are picked up the same way as the
//! app's own. Deleting the index loses nothing: it is rebuilt on the next query.

use crate::files;
use rusqlite::functions::FunctionFlags;
use rusqlite::types::{ToSql, ValueRef};
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Number, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, UNIX_EPOCH};
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;
use yaml_rust2::{Yaml, YamlLoader};

/// Bump when the tables or what goes into them change, so existing indexes are rebuilt
const VERSION: i64 = 2;

// Marks around matched words in search snippets, characters no page contains
const MATCH_START: &str = "\u{2}";
const MATCH_END: &str = "\u{3}";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowQuery {
    /// The database folder; its rows are the pages directly inside it
    pub folder: String,
    pub filters: Vec<Filter>,
    pub sorts: Vec<Sort>,
    pub limit: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    /// Property name, or `None` for the page title
    pub property: Option<String>,
    pub op: FilterOp,
    #[serde(default)]
    pub value: Value,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FilterOp {
    Is,
    IsNot,
    Contains,
    Above,
    Below,
    IsEmpty,
    IsNotEmpty,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sort {
    /// Property name, or `None` for the page title
    pub property: Option<String>,
    pub descending: bool,
    /// For select properties: options in the order rows sort by, like Notion
    #[serde(default)]
    pub options: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowPage {
    /// Rows matching the filters, of which `rows` holds the first `limit`
    pub matching: u32,
    /// Rows in the database before filtering
    pub total: u32,
    pub rows: Vec<Row>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub path: String,
    pub title: String,
    pub properties: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub title: String,
    /// Text around the match, with matched words between `\u{2}` and `\u{3}`
    pub snippet: String,
}

// One connection per workspace, so queries take turns instead of racing to create or lock the index
static CONNECTIONS: Mutex<Option<HashMap<PathBuf, Connection>>> = Mutex::new(None);

/// Runs `work` with the workspace's index connection, opening it on first use
pub fn with_index<T>(
    root: &Path,
    work: impl FnOnce(&mut Connection) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = CONNECTIONS.lock().map_err(|e| e.to_string())?;
    let connections = guard.get_or_insert_with(HashMap::new);
    let key = root.to_path_buf();
    if !connections.contains_key(&key) {
        connections.insert(key.clone(), open(root)?);
    }
    let conn = connections
        .get_mut(&key)
        .ok_or_else(|| "Index connection missing".to_string())?;
    return work(conn);
}

pub fn open(root: &Path) -> Result<Connection, String> {
    let dir = root.join(".git").join("kioku");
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
             CREATE TABLE pages (
                 id INTEGER PRIMARY KEY,
                 path TEXT NOT NULL UNIQUE,
                 folder TEXT NOT NULL,
                 title TEXT NOT NULL,
                 properties TEXT NOT NULL,
                 modified INTEGER NOT NULL,
                 changed INTEGER NOT NULL,
                 size INTEGER NOT NULL
             );
             CREATE INDEX pages_folder ON pages(folder);
             -- One row per page with the same rowid as in pages
             CREATE VIRTUAL TABLE page_text USING fts5(
                 title, properties, body,
                 tokenize = 'unicode61 remove_diacritics 2'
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

/// Brings the index up to date with the files: all pages, or only those directly in `folder`
pub fn refresh(conn: &mut Connection, root: &Path, folder: Option<&str>) -> Result<(), String> {
    let on_disk = match folder {
        Some(folder) => pages_in(root, folder)?,
        None => files::list(root)?
            .into_iter()
            .filter(|e| !e.is_dir && is_page(&e.path))
            .map(|e| e.path)
            .collect(),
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
    for path in on_disk {
        let full = root.join(&path);
        let Ok(meta) = fs::metadata(&full) else {
            continue;
        };
        let stamp = stamp_of(&meta);
        seen.insert(path.clone());
        if indexed.get(&path) == Some(&stamp) {
            continue;
        }
        // A file that isn't UTF-8 text isn't a page
        let Ok(text) = fs::read_to_string(&full) else {
            delete_page(&tx, &path)?;
            continue;
        };
        upsert_page(&tx, &path, &text, stamp)?;
    }
    for path in indexed.keys().filter(|p| !seen.contains(*p)) {
        delete_page(&tx, path)?;
    }
    return tx.commit().map_err(sql);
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

fn is_page(path: &str) -> bool {
    return path.to_lowercase().ends_with(".md");
}

/// Modification time, inode change time and size. Tools like `cp -p` keep the modification time and
/// coarse file systems round it, but nothing outside the kernel can set the change time.
type Stamp = (i64, i64, i64);

fn stamp_of(meta: &fs::Metadata) -> Stamp {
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
    let json = Value::Object(properties.clone()).to_string();
    let existing: Option<i64> = conn
        .prepare_cached("SELECT id FROM pages WHERE path = ?1")
        .and_then(|mut s| s.query_row(params![path], |r| r.get(0)).optional())
        .map_err(sql)?;
    let id = match existing {
        Some(id) => {
            conn.prepare_cached(
                "UPDATE pages SET folder = ?2, title = ?3, properties = ?4, modified = ?5, changed = ?6,
                 size = ?7 WHERE id = ?1",
            )
            .and_then(|mut s| s.execute(params![id, folder, title, json, stamp.0, stamp.1, stamp.2]))
            .map_err(sql)?;
            // By rowid, since full-text tables can only look up rows quickly that way
            conn.prepare_cached("DELETE FROM page_text WHERE rowid = ?1")
                .and_then(|mut s| s.execute(params![id]))
                .map_err(sql)?;
            id
        }
        None => {
            conn.prepare_cached(
                "INSERT INTO pages (path, folder, title, properties, modified, changed, size)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )
            .and_then(|mut s| {
                s.execute(params![
                    path, folder, title, json, stamp.0, stamp.1, stamp.2
                ])
            })
            .map_err(sql)?;
            conn.last_insert_rowid()
        }
    };
    conn.prepare_cached(
        "INSERT INTO page_text (rowid, title, properties, body) VALUES (?1, ?2, ?3, ?4)",
    )
    .and_then(|mut s| s.execute(params![id, title, property_text(&properties), body]))
    .map_err(sql)?;
    return Ok(());
}

fn delete_page(conn: &Connection, path: &str) -> Result<(), String> {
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
fn property_text(properties: &Map<String, Value>) -> String {
    return properties
        .values()
        .map(|v| match v {
            Value::String(s) => s.clone(),
            Value::Null => String::new(),
            other => other.to_string(),
        })
        .collect::<Vec<_>>()
        .join(" ");
}

/// Splits YAML frontmatter from the body, like `parsePageFile` in `page-file.ts`
pub fn parse_page(text: &str) -> (Map<String, Value>, &str) {
    let Some(rest) = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))
    else {
        return (Map::new(), text);
    };
    let Some(end) = rest.find("\n---") else {
        return (Map::new(), text);
    };
    let yaml = rest[..end].strip_suffix('\r').unwrap_or(&rest[..end]);
    let after = &rest[end + 4..];
    let body = after
        .strip_prefix("\r\n")
        .or_else(|| after.strip_prefix('\n'))
        .unwrap_or(after);
    // YAML 1.2 like the app's core schema: dates stay strings, `yes` stays a word
    let properties = match YamlLoader::load_from_str(yaml)
        .ok()
        .and_then(|d| d.into_iter().next())
    {
        Some(Yaml::Hash(hash)) => hash
            .into_iter()
            .filter_map(|(k, v)| return Some((key_text(k)?, to_json(v))))
            .collect(),
        _ => Map::new(),
    };
    return (properties, body);
}

fn key_text(key: Yaml) -> Option<String> {
    return match key {
        Yaml::String(s) | Yaml::Real(s) => Some(s),
        Yaml::Integer(i) => Some(i.to_string()),
        Yaml::Boolean(b) => Some(b.to_string()),
        _ => None,
    };
}

fn to_json(value: Yaml) -> Value {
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

/// Rows of a database, filtered and sorted in SQL so only the rows shown leave the index
pub fn query_rows(conn: &mut Connection, root: &Path, query: &RowQuery) -> Result<RowPage, String> {
    refresh(conn, root, Some(&query.folder))?;
    let mut args: Vec<Box<dyn ToSql>> = vec![Box::new(query.folder.clone())];
    let mut conditions = vec!["folder = ?1".to_string()];
    for filter in &query.filters {
        if let Some(condition) = filter_sql(filter, &mut args) {
            conditions.push(condition);
        }
    }
    let where_clause = conditions.join(" AND ");
    let matching: u32 = conn
        .query_row(
            &format!("SELECT count(*) FROM pages WHERE {where_clause}"),
            params_from_iter(args.iter()),
            |r| r.get(0),
        )
        .map_err(sql)?;
    let total: u32 = conn
        .query_row(
            "SELECT count(*) FROM pages WHERE folder = ?1",
            params![query.folder],
            |r| r.get(0),
        )
        .map_err(sql)?;

    let mut order = Vec::new();
    for sort in &query.sorts {
        order.extend(sort_sql(sort, &mut args));
    }
    // Ties and unsorted views go by title, then path, so the order never jumps between queries
    order.push("title COLLATE fold".to_string());
    order.push("path".to_string());
    args.push(Box::new(query.limit));
    let mut statement = conn
        .prepare(&format!(
            "SELECT path, title, properties FROM pages WHERE {where_clause}
             ORDER BY {} LIMIT ?{}",
            order.join(", "),
            args.len()
        ))
        .map_err(sql)?;
    let rows = statement
        .query_map(params_from_iter(args.iter()), |r| {
            let properties: String = r.get(2)?;
            return Ok(Row {
                path: r.get(0)?,
                title: r.get(1)?,
                properties: serde_json::from_str(&properties).unwrap_or(Value::Null),
            });
        })
        .map_err(sql)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql)?;
    return Ok(RowPage {
        matching,
        total,
        rows,
    });
}

/// SQL for a field's value: the title column or a property from the JSON
fn field_sql(property: &Option<String>, args: &mut Vec<Box<dyn ToSql>>) -> Option<String> {
    let Some(name) = property else {
        return Some("title".to_string());
    };
    // SQLite JSON paths can't escape a quote, and no sensible property name has one
    if name.contains('"') {
        return None;
    }
    args.push(Box::new(format!("$.\"{name}\"")));
    return Some(format!("json_extract(properties, ?{})", args.len()));
}

fn bind(args: &mut Vec<Box<dyn ToSql>>, value: &Value) -> Option<String> {
    let boxed: Box<dyn ToSql> = match value {
        Value::String(s) => Box::new(s.clone()),
        Value::Bool(b) => Box::new(*b as i64),
        Value::Number(n) => match n.as_i64() {
            Some(i) => Box::new(i),
            None => Box::new(n.as_f64()?),
        },
        _ => return None,
    };
    args.push(boxed);
    return Some(format!("?{}", args.len()));
}

fn filter_sql(filter: &Filter, args: &mut Vec<Box<dyn ToSql>>) -> Option<String> {
    let before = args.len();
    let condition = filter_condition(filter, args);
    // A skipped filter must not leave its parameters behind, or the statement's count is off
    if condition.is_none() {
        args.truncate(before);
    }
    return condition;
}

fn filter_condition(filter: &Filter, args: &mut Vec<Box<dyn ToSql>>) -> Option<String> {
    let field = field_sql(&filter.property, args)?;
    let value = &filter.value;
    return match filter.op {
        FilterOp::IsEmpty => Some(format!("({field} IS NULL OR {field} = '')")),
        FilterOp::IsNotEmpty => Some(format!("({field} IS NOT NULL AND {field} != '')")),
        FilterOp::Is | FilterOp::IsNot => {
            let p = bind(args, value)?;
            let equal = match value {
                Value::String(_) => format!("fold({field}) = fold({p})"),
                // A missing checkbox counts as unchecked
                Value::Bool(_) => format!("coalesce({field}, 0) = {p}"),
                _ => format!("{field} = {p}"),
            };
            match (filter.op, value) {
                (FilterOp::Is, _) => Some(equal),
                (_, Value::Bool(_)) => Some(format!("NOT ({equal})")),
                // Like Notion, "is not" keeps rows where the property is empty
                _ => Some(format!("({field} IS NULL OR NOT ({equal}))")),
            }
        }
        FilterOp::Contains => {
            let p = bind(args, value)?;
            Some(format!("instr(fold({field}), fold({p})) > 0"))
        }
        FilterOp::Above => Some(format!("{field} > {}", bind(args, value)?)),
        FilterOp::Below => Some(format!("{field} < {}", bind(args, value)?)),
    };
}

fn sort_sql(sort: &Sort, args: &mut Vec<Box<dyn ToSql>>) -> Vec<String> {
    let Some(field) = field_sql(&sort.property, args) else {
        return vec![];
    };
    let direction = if sort.descending { "DESC" } else { "ASC" };
    let key = match &sort.options {
        Some(options) if !options.is_empty() => {
            let cases: Vec<String> = options
                .iter()
                .enumerate()
                .map(|(i, option)| {
                    args.push(Box::new(option.clone()));
                    return format!("WHEN ?{} THEN {i}", args.len());
                })
                .collect();
            // Values that aren't an option sort after the options, by their text
            format!(
                "CASE {field} {} ELSE {} END {direction}, {field} COLLATE fold {direction}",
                cases.join(" "),
                options.len()
            )
        }
        _ => format!("{field} COLLATE fold {direction}"),
    };
    // Empty values go last in either direction, like Notion
    return vec![format!("({field} IS NULL OR {field} = '')"), key];
}

/// Full-text search over titles, property values and page text, best matches first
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
             ORDER BY bm25(page_text, 10.0, 3.0, 1.0) LIMIT ?4",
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

fn sql(error: rusqlite::Error) -> String {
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
        write(dir.path(), "Books/database.yaml", "properties: []\n");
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
            filters,
            sorts,
            limit: 100,
        };
    }

    fn filter(property: &str, op: FilterOp, value: Value) -> Filter {
        return Filter {
            property: Some(property.into()),
            op,
            value,
        };
    }

    fn sort(property: &str, descending: bool, options: Option<Vec<&str>>) -> Sort {
        return Sort {
            property: Some(property.into()),
            descending,
            options: options.map(|o| o.into_iter().map(String::from).collect()),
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
        let by_status = sort("Status", false, Some(vec!["To read", "Reading", "Done"]));
        let page = query_rows(&mut conn, dir.path(), &query(vec![], vec![by_status])).unwrap();
        assert_eq!(
            titles(&page),
            ["Ödön", "The Dispossessed", "Piranesi", "Untitled"]
        );

        let by_rating = sort("Rating", true, None);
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
        fs::remove_file(dir.path().join(".git/kioku/index.sqlite")).unwrap();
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
        fs::remove_file(dir.path().join(".git/kioku/index.sqlite")).unwrap();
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

    /// `cargo test --release -- --ignored --nocapture` prints how long a big database takes
    #[test]
    #[ignore]
    fn ten_thousand_rows() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join(".git")).unwrap();
        let statuses = ["To read", "Reading", "Done"];
        for i in 0..10_000 {
            write(
                dir.path(),
                &format!("Big/Row {i}.md"),
                &format!(
                    "---\nStatus: {}\nRating: {}\nAuthor: Author {}\n---\nNotes for row {i} with some words to search.\n",
                    statuses[i % 3],
                    i % 5,
                    i % 97
                ),
            );
        }
        let mut conn = open(dir.path()).unwrap();
        let q = RowQuery {
            folder: "Big".into(),
            filters: vec![filter("Status", FilterOp::IsNot, json!("Done"))],
            sorts: vec![sort("Rating", true, None)],
            limit: 100,
        };
        let start = Instant::now();
        query_rows(&mut conn, dir.path(), &q).unwrap();
        eprintln!("first query, building the index: {:?}", start.elapsed());
        let start = Instant::now();
        let page = query_rows(&mut conn, dir.path(), &q).unwrap();
        eprintln!(
            "next query: {:?} ({} matching)",
            start.elapsed(),
            page.matching
        );
        let start = Instant::now();
        let hits = search(&mut conn, dir.path(), "author 42", 20).unwrap();
        eprintln!("search: {:?} ({} hits)", start.elapsed(), hits.len());
    }
}
