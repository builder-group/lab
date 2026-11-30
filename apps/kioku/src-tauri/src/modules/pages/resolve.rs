//! Which page a `[[link]]` names, one way for the window and `kioku mcp`: by path, then by title among the rows of the
//! linking page's database, then by title in the whole workspace, each without case or accents. A link with a folder,
//! `[[Pillars/Health]]`, names only pages whose path ends that way. Templates count only where no other page has the
//! title. A link that more than one page fits is ambiguous, with all of them, so the window can ask which one. A link
//! that names no page but a database, by its folder path or a folder name only one database has, such as a
//! full-page database's link line, names the database's folder.
//!
//! The same reading answers the other way round: the pages whose links name a page, its backlinks.

use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::files::layout::{DATABASE_FILE, TEMPLATE_FOLDER};
use crate::modules::files::names::{fold, parent, strip_md, title_of};
use crate::modules::index;
use crate::modules::pages::links;
use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;

/// What a link names
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum LinkTarget {
    Page {
        path: String,
    },
    /// More than one page fits, sorted by path. Writing the link with its folder, `[[Folder/Title]]`, picks one.
    Ambiguous {
        paths: Vec<String>,
    },
    Missing,
}

/// What each of `links`, written in the page at `from`, names. A link is its text between the brackets, such as
/// `Health#Sleep|my health`.
pub fn resolve_links(root: &Path, from: &str, links: &[String]) -> Result<Vec<LinkTarget>, String> {
    return index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        return links
            .iter()
            .map(|link| resolve_in(conn, root, from, link))
            .collect();
    });
}

fn resolve_in(
    conn: &mut Connection,
    root: &Path,
    from: &str,
    link: &str,
) -> Result<LinkTarget, String> {
    let target = links::target(link).trim_matches('/');
    if target.is_empty() {
        return Ok(LinkTarget::Missing);
    }
    let titled = index::titled(conn, links::title(target))?;
    let wanted = fold(target);
    let by_path: Vec<String> = titled
        .iter()
        .filter(|path| fold(strip_md(path)) == wanted)
        .cloned()
        .collect();
    if !by_path.is_empty() {
        return Ok(of(by_path));
    }
    if target.contains('/') {
        let by_folder = titled
            .into_iter()
            .filter(|path| links::names(target, path))
            .collect();
        return or_database(root, target, of(by_folder));
    }
    let is_template = |path: &String| path.starts_with(&format!("{TEMPLATE_FOLDER}/"));
    let pages: Vec<String> = if titled.iter().all(is_template) {
        titled
    } else {
        titled.into_iter().filter(|p| !is_template(p)).collect()
    };
    let folder = parent(from);
    let is_database = !folder.is_empty() && root.join(folder).join(DATABASE_FILE).is_file();
    if is_database {
        let rows: Vec<String> = pages
            .iter()
            .filter(|path| parent(path) == folder)
            .cloned()
            .collect();
        if !rows.is_empty() {
            return Ok(of(rows));
        }
    }
    return or_database(root, target, of(pages));
}

/// `found`, or the database `target` names when no page fits it
fn or_database(root: &Path, target: &str, found: LinkTarget) -> Result<LinkTarget, String> {
    if found != LinkTarget::Missing {
        return Ok(found);
    }
    return Ok(match Schemas::load(root)?.find_folder(target) {
        Some(path) => LinkTarget::Page { path },
        None => LinkTarget::Missing,
    });
}

/// A page that links to another, once however many links it has
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    pub path: String,
    /// The property its link is in, such as a relation, `None` for a link in the page's text
    pub property: Option<String>,
}

/// The pages whose links name the page at `path` as `resolve_links` reads them, most recently changed first. A link
/// that another page with the title fits too, or whose folder names another page, doesn't count. For a row of a
/// database, pages its own properties already show in a reverse relation are left out, so a project doesn't list
/// its actions twice.
pub fn backlinks(root: &Path, path: &str) -> Result<Vec<Backlink>, String> {
    let schemas = Schemas::load(root)?;
    // The linking databases and their relations whose links this page's properties show
    let shown: HashSet<(String, String)> = schemas
        .get(parent(path))
        .map(|schema| {
            return schema
                .properties
                .iter()
                .filter_map(|p| match &p.kind {
                    Kind::Reverse { database, relation } => {
                        Some((database.clone(), relation.clone()))
                    }
                    _ => None,
                })
                .collect();
        })
        .unwrap_or_default();
    return index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        let candidates = linking(conn, path)?;
        let mut found: Vec<Backlink> = Vec::new();
        let mut hidden: HashSet<String> = HashSet::new();
        for (source, property, target) in candidates {
            if hidden.contains(&source) {
                continue;
            }
            let names_page = matches!(
                resolve_in(conn, root, &source, &target)?,
                LinkTarget::Page { path: to } if to == path
            );
            if !names_page {
                continue;
            }
            let is_shown = property
                .as_ref()
                .is_some_and(|p| shown.contains(&(parent(&source).to_string(), p.clone())));
            if is_shown {
                hidden.insert(source);
            } else if !found.iter().any(|b| b.path == source) {
                found.push(Backlink {
                    path: source,
                    property,
                });
            }
        }
        // Also when such a page mentions this one in its text
        found.retain(|b| !hidden.contains(&b.path));
        return Ok(found);
    });
}

/// Every link by this page's title from another page, as `(source, property, target)`: the most recently changed
/// pages first, and a page's links in properties before those in its text
fn linking(
    conn: &mut Connection,
    path: &str,
) -> Result<Vec<(String, Option<String>, String)>, String> {
    let mut statement = conn
        .prepare_cached(
            "SELECT pages.path, links.property, links.target FROM links JOIN pages ON pages.id = links.source
             WHERE links.key = ?1 AND pages.path != ?2
             ORDER BY pages.modified DESC, pages.path, links.property IS NULL, links.rowid",
        )
        .map_err(index::sql)?;
    let rows = statement
        .query_map(params![fold(title_of(path)), path], |r| {
            return Ok((r.get(0)?, r.get(1)?, r.get(2)?));
        })
        .map_err(index::sql)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(index::sql)?;
    return Ok(rows);
}

fn of(mut paths: Vec<String>) -> LinkTarget {
    return match paths.len() {
        0 => LinkTarget::Missing,
        1 => LinkTarget::Page {
            path: paths.remove(0),
        },
        _ => LinkTarget::Ambiguous { paths },
    };
}

/// `text` with every link whose target is `link`'s, without case or accents, pointed at the page at `path` by its
/// path, `[[Folder/Title]]`, keeping each link's `#heading` and `|label`. Links in code stay as written.
pub fn with_link_pointed(text: &str, link: &str, path: &str) -> String {
    let wanted = fold(links::target(link));
    let page = strip_md(path);
    return links::rewrite(text, |target| {
        return (fold(target) == wanted && target != page).then(|| page.to_string());
    })
    .unwrap_or_else(|| text.to_string());
}
