//! Which page a `[[link]]` names, one way for the window and `kioku mcp`: by path, then by title among the rows of the
//! linking page's database, then by title in the whole workspace, each without case or accents. A link with a folder,
//! `[[Pillars/Health]]`, names only pages whose path ends that way. Templates count only where no other page has the
//! title. A link that more than one page fits is ambiguous, with all of them, so the window can ask which one.

use crate::modules::database::schema::DATABASE_FILE;
use crate::modules::index::{self, fold_text};
use crate::modules::pages::links;
use crate::modules::templates::TEMPLATE_FOLDER;
use rusqlite::Connection;
use serde::Serialize;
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
    let wanted = fold_text(target);
    let by_path: Vec<String> = titled
        .iter()
        .filter(|path| fold_text(strip_md(path)) == wanted)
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
        return Ok(of(by_folder));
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
    return Ok(of(pages));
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
    let wanted = fold_text(links::target(link));
    let page = strip_md(path);
    return links::rewrite(text, |target| {
        return (fold_text(target) == wanted && target != page).then(|| page.to_string());
    })
    .unwrap_or_else(|| text.to_string());
}

fn strip_md(path: &str) -> &str {
    return path.strip_suffix(".md").unwrap_or(path);
}

fn parent(path: &str) -> &str {
    return path
        .rsplit_once('/')
        .map(|(folder, _)| folder)
        .unwrap_or("");
}
