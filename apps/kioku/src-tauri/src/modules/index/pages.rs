//! What the index says of the pages: which link to, embed or view which, and their titles, icons and last edits. Each
//! reads a connection `index::read` gives.

use super::{folders, sql};
use kioku_format::media::Icon;
use kioku_format::names::{self, fold, stem_of};
use kioku_format::title::aliases;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::Path;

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
