//! Renaming and moving pages and folders, with the links and database names that point at them. Only
//! `pages::apply` calls it, holding the workspace's lock.

use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::files;
use crate::modules::index;
use crate::modules::pages::links;
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

/// Moves `from` to `to`, a page or a folder, and points what names it at its new place. Returns the files below
/// `to` after the move and the files rewritten with their text before. The caller checked that `from` is there,
/// `to` is free and neither has an outside change.
pub fn move_and_rewrite(
    root: &Path,
    from: &str,
    to: &str,
) -> Result<(Vec<String>, Vec<(String, String)>), String> {
    let source = files::resolve(root, from)?;
    let target = files::resolve(root, to)?;
    let old_schemas = Schemas::load(root)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // On case-insensitive disks `Note.md` exists when renaming `note.md` to it, and that's the same file
    if is_case_change(from, to) {
        let step = source.with_extension("kioku-rename");
        std::fs::rename(&source, &step).map_err(|e| e.to_string())?;
        std::fs::rename(&step, &target).map_err(|e| e.to_string())?;
    } else {
        std::fs::rename(&source, &target).map_err(|e| e.to_string())?;
    }
    let after = files::files_below(root, to)?;
    let rewritten = if target.is_dir() {
        let moves: Vec<(String, String)> = after
            .iter()
            .filter(|p| p.ends_with(".md"))
            .map(|p| (format!("{from}{}", &p[to.len()..]), p.clone()))
            .collect();
        let mut rewritten = rewrite_links(root, &moves, true)?;
        rewritten.extend(rewrite_database_names(root, from, to, &old_schemas)?);
        rewritten
    } else {
        rewrite_links(root, &[(from.to_string(), to.to_string())], false)?
    };
    return Ok((after, rewritten));
}

/// A rename that only changes letters' case, which is the same file on a case-insensitive disk
pub fn is_case_change(from: &str, to: &str) -> bool {
    return from != to && from.to_lowercase() == to.to_lowercase();
}

/// Points links to renamed pages at their new names, in the same operation, and returns the files changed with
/// their text before. `moves` are pairs of old and new page paths. A link by title alone is only changed when no
/// other page has that title, or when it is in a database whose relations point at the page's old folder. For pages
/// moved with their folder, links that still name the page, such as by title, stay as written.
fn rewrite_links(
    root: &Path,
    moves: &[(String, String)],
    is_folder: bool,
) -> Result<Vec<(String, String)>, String> {
    if moves.is_empty() {
        return Ok(Vec::new());
    }
    let found = index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        return moves
            .iter()
            .map(|(from, to)| {
                let old_page = from.strip_suffix(".md").unwrap_or(from);
                return index::linking_pages(conn, links::title(old_page), to);
            })
            .collect::<Result<Vec<_>, String>>();
    })?;
    // Each linking file is read and written once, for all the pages it links to
    let mut by_source: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (i, (sources, _)) in found.iter().enumerate() {
        for source in sources {
            by_source.entry(source.clone()).or_default().push(i);
        }
    }
    let schemas = Schemas::load(root)?;
    let mut changed = Vec::new();
    for (source, moved) in by_source {
        let folder = source.rsplit_once('/').map(|(f, _)| f).unwrap_or("");
        let relates_to = |old_folder: &str| {
            return schemas.get(folder).is_some_and(|schema| {
                return schema.properties.iter().any(
                    |p| matches!(&p.kind, Kind::Relation { database, .. } if database == old_folder),
                );
            });
        };
        let Ok(text) = files::read(root, &source) else {
            continue;
        };
        let next = links::rewrite(&text, |link| {
            let i = *moved.iter().find(|&&i| links::names(link, &moves[i].0))?;
            let (from, to) = &moves[i];
            if is_folder && links::names(link, to) {
                return None;
            }
            let old_page = from.strip_suffix(".md").unwrap_or(from);
            let new_page = to.strip_suffix(".md").unwrap_or(to);
            if link.contains('/') {
                return Some(new_page.to_string());
            }
            let old_folder = old_page.rsplit_once('/').map(|(f, _)| f).unwrap_or("");
            let is_ambiguous = found[i].1;
            return (!is_ambiguous || relates_to(old_folder))
                .then(|| links::title(new_page).to_string());
        });
        if let Some(next) = next {
            files::write(root, &source, &next)?;
            changed.push((source, text));
        }
    }
    return Ok(changed);
}

/// After a folder moved from `from` to `to`, points `database:` in other `database.yaml` files and in
/// ` ```kioku-view ` blocks at the databases it held, and returns the files changed with their text
/// before. `old` is the workspace's databases before the move.
fn rewrite_database_names(
    root: &Path,
    from: &str,
    to: &str,
    old: &Schemas,
) -> Result<Vec<(String, String)>, String> {
    let moved: HashMap<String, String> = old
        .databases
        .keys()
        .filter(|f| *f == from || f.starts_with(&format!("{from}/")))
        .map(|f| (f.clone(), format!("{to}{}", &f[from.len()..])))
        .collect();
    if moved.is_empty() {
        return Ok(Vec::new());
    }
    let new = Schemas::load(root)?;
    let rename = |value: &str| -> Option<String> {
        let target = moved.get(&old.find_folder(value)?)?;
        if new.find_folder(value).as_ref() == Some(target) {
            return None;
        }
        // A name stays a name when it is still unique, else it becomes the folder's path
        let name = links::title(target);
        if !value.contains('/') && new.find_folder(name).as_ref() == Some(target) {
            return Some(name.to_string());
        }
        return Some(target.clone());
    };
    let mut changed = Vec::new();
    let mut folders: Vec<&String> = new.databases.keys().collect();
    folders.sort();
    for folder in folders {
        let rel = format!(
            "{folder}/{}",
            crate::modules::database::schema::DATABASE_FILE
        );
        let Ok(text) = files::read(root, &rel) else {
            continue;
        };
        if let Some(next) = links::rewrite_database_keys(&text, false, &rename) {
            files::write(root, &rel, &next)?;
            changed.push((rel, text));
        }
    }
    for entry in files::list(root)? {
        if entry.is_dir || !entry.path.ends_with(".md") {
            continue;
        }
        let Ok(text) = files::read(root, &entry.path) else {
            continue;
        };
        if !text.contains("```kioku-view") {
            continue;
        }
        if let Some(next) = links::rewrite_database_keys(&text, true, &rename) {
            files::write(root, &entry.path, &next)?;
            changed.push((entry.path, text));
        }
    }
    return Ok(changed);
}
