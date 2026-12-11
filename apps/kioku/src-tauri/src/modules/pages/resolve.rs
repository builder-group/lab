//! Which page a `[[link]]` names, one way for the window and `kioku mcp`: `kioku_format::links` over the index's
//! pages (`IndexPages`), by path, by a row of the same database, by a path's end, then by title or alias. A link that
//! more than one page fits is ambiguous, with all of them, so the window can ask which one.
//!
//! The same reading answers the other way round: the pages whose links name a page, its backlinks.

use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::index;
use crate::modules::pages::links;
use kioku_format::links::{parse_value, resolve, target, target_for, Pages, Resolved};
use kioku_format::names::{fold, parent, stem_of};
use rusqlite::Connection;
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashSet;
use std::path::Path;

/// What a link names
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum LinkTarget {
    /// A page's path, or a database's folder, which the window opens alike
    Page { path: String },
    /// More than one page fits, sorted by path. Writing the link by more of its path, `[[ideas/garden-plan]]`, picks
    /// one.
    Ambiguous { paths: Vec<String> },
    /// No page fits. `target` is the page the link names, as read from it, which opening it makes.
    Missing { target: String },
}

impl LinkTarget {
    fn of(resolved: Resolved, target: &str) -> LinkTarget {
        return match resolved {
            Resolved::Page(path) | Resolved::Database(path) => LinkTarget::Page { path },
            Resolved::Ambiguous(paths) => LinkTarget::Ambiguous { paths },
            _ => LinkTarget::Missing {
                target: target.to_string(),
            },
        };
    }
}

/// The pages the index holds and the workspace's databases, as `kioku_format::links` reads them. Run
/// `index::refresh` first. A failed query answers no pages and is kept for `checked`.
pub struct IndexPages<'a> {
    conn: &'a Connection,
    schemas: &'a Schemas,
    error: RefCell<Option<String>>,
}

impl<'a> IndexPages<'a> {
    pub fn new(conn: &'a Connection, schemas: &'a Schemas) -> IndexPages<'a> {
        return IndexPages {
            conn,
            schemas,
            error: RefCell::new(None),
        };
    }

    /// `value`, or the first query that failed meanwhile
    pub fn checked<T>(&self, value: T) -> Result<T, String> {
        return match self.error.borrow_mut().take() {
            Some(error) => Err(error),
            None => Ok(value),
        };
    }

    fn kept(&self, found: Result<Vec<String>, String>) -> Vec<String> {
        return found.unwrap_or_else(|error| {
            self.error.borrow_mut().get_or_insert(error);
            return Vec::new();
        });
    }
}

impl Pages for IndexPages<'_> {
    fn named(&self, name: &str) -> Vec<String> {
        return self.kept(index::named(self.conn, name));
    }

    fn titled(&self, title: &str) -> Vec<String> {
        return self.kept(index::titled(self.conn, title));
    }

    fn databases(&self) -> Vec<(String, String)> {
        return self
            .schemas
            .databases
            .iter()
            .map(|(folder, schema)| {
                let title = index::title_words(self.conn, folder, &schema.written_title);
                return (folder.clone(), title);
            })
            .collect();
    }

    fn is_database(&self, folder: &str) -> bool {
        return self.schemas.get(folder).is_some();
    }
}

/// What each of `links`, written in the page at `from`, names. A link is its text between the brackets, such as
/// `health#Sleep|my health`, or a property's value holding one, such as a relation's `"[[health]]"`.
pub fn resolve_links(root: &Path, from: &str, links: &[String]) -> Result<Vec<LinkTarget>, String> {
    let schemas = Schemas::load(root)?;
    return index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        let pages = IndexPages::new(conn, &schemas);
        let found = links
            .iter()
            .map(|link| {
                let target = parse_value(link).unwrap_or_else(|| target(link));
                return LinkTarget::of(resolve(&pages, from, target), target);
            })
            .collect();
        return pages.checked(found);
    });
}

/// A page, or a database in its title, that links to another, once however many links it has
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    pub path: String,
    /// The property its link is in, such as a relation, `None` for a link in the page's text or its title
    pub property: Option<String>,
}

/// The pages whose links name the page at `path` as `resolve_links` reads them, most recently changed first, then the
/// databases whose titles' links do. An
/// ambiguous link doesn't count. For a row of a database, pages its own properties already show in a reverse
/// relation are left out, so a project doesn't list its actions twice.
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
        let mut candidates = linking(conn, path)?;
        for (folder, target) in schemas.title_links().filter(|(folder, _)| *folder != path) {
            candidates.push((folder.to_string(), None, target));
        }
        let pages = IndexPages::new(conn, &schemas);
        let mut found: Vec<Backlink> = Vec::new();
        let mut hidden: HashSet<String> = HashSet::new();
        for (source, property, target) in candidates {
            if hidden.contains(&source) {
                continue;
            }
            let names_page = matches!(
                resolve(&pages, &source, &target),
                Resolved::Page(named) | Resolved::Database(named) if named == path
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
        return pages.checked(found);
    });
}

/// Every link from another page that may name this one, by its file name, its title or an alias, as
/// `(source, property, target)`: the most recently changed pages first, and a page's links in properties before
/// those in its text
fn linking(
    conn: &mut Connection,
    path: &str,
) -> Result<Vec<(String, Option<String>, String)>, String> {
    let mut keys = vec![fold(stem_of(path))];
    if let Some((title, aliases)) = index::title_and_aliases(conn, path)? {
        keys.push(fold(&title));
        keys.extend(aliases.iter().map(|alias| fold(alias)));
    }
    let mut statement = conn
        .prepare_cached(
            "SELECT pages.path, links.property, links.target FROM links JOIN pages ON pages.id = links.source
             WHERE (links.name = ?1 OR links.key = ?2) AND pages.path != ?3
             ORDER BY pages.modified DESC, pages.path, links.property IS NULL, links.rowid",
        )
        .map_err(index::sql)?;
    let mut rows = Vec::new();
    for key in &keys {
        let found = statement
            .query_map(rusqlite::params![keys[0], key, path], |r| {
                return Ok((r.get(0)?, r.get(1)?, r.get(2)?));
            })
            .map_err(index::sql)?;
        for row in found {
            let row: (String, Option<String>, String) = row.map_err(index::sql)?;
            if !rows.contains(&row) {
                rows.push(row);
            }
        }
    }
    return Ok(rows);
}

/// `text` with every link whose target is `link`'s pointed at the page at `path` by its full path, keeping each
/// link's `#heading` and `|label`, for an ambiguous link the person picked a page for. Links in code stay as written.
pub fn with_link_pointed(text: &str, link: &str, path: &str) -> String {
    let form = target_for(path);
    let wanted = fold(target(link));
    let next = links::rewrite(text, |target| {
        return (fold(target) == wanted && target != form).then(|| form.clone());
    });
    return next.unwrap_or_else(|| text.to_string());
}
