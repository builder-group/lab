//! The app's commands for pages: removing, and renaming or moving with the links and database names that
//! point at them.

use crate::environment::workspace::{root, LOCK};
use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::files::{self, trust};
use crate::modules::index;
use crate::modules::pages::links;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

#[tauri::command(async)]
#[specta::specta]
pub fn remove_path(root_path: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    return trust::locked(&root, || {
        let below = files::files_below(&root, &path)?;
        files::remove(&root, &path)?;
        return trust::record(&root, &below);
    });
}

#[tauri::command(async)]
#[specta::specta]
pub fn rename_path(root_path: String, from: String, to: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    return trust::locked(&root, || rename_locked(&root, from, to));
}

fn rename_locked(root: &Path, from: String, to: String) -> Result<(), String> {
    let source = files::resolve(&root, &from)?;
    let target = files::resolve(&root, &to)?;
    // On case-insensitive disks `Note.md` exists when renaming `note.md` to it, and that's the same file
    let is_case_change = from.to_lowercase() == to.to_lowercase();
    if target.exists() && !is_case_change {
        return Err(format!("{to} already exists"));
    }
    let before = files::files_below(&root, &from)?;
    // Moving a file with an outside change would record the moved content as the person's
    let outside: HashSet<String> = trust::changes(&root)?
        .into_iter()
        .filter(|c| c.origin == trust::Origin::Outside)
        .map(|c| c.path)
        .collect();
    if before.iter().any(|p| outside.contains(p)) {
        return Err(if source.is_dir() {
            format!("A page in {from} changed outside Kioku. Review the change first.")
        } else {
            trust::OUTSIDE_CHANGED.to_string()
        });
    }
    let old_schemas = Schemas::load(&root)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if is_case_change {
        let step = source.with_extension("kioku-rename");
        std::fs::rename(&source, &step).map_err(|e| e.to_string())?;
        std::fs::rename(&step, &target).map_err(|e| e.to_string())?;
    } else {
        std::fs::rename(&source, &target).map_err(|e| e.to_string())?;
    }
    let mut touched = before;
    let after = files::files_below(&root, &to)?;
    let rewritten = if target.is_dir() {
        let moves: Vec<(String, String)> = after
            .iter()
            .filter(|p| p.ends_with(".md"))
            .map(|p| (format!("{from}{}", &p[to.len()..]), p.clone()))
            .collect();
        let mut rewritten = rewrite_links(&root, &moves, true)?;
        rewritten.extend(rewrite_database_names(&root, &from, &to, &old_schemas)?);
        rewritten
    } else {
        rewrite_links(&root, &[(from.clone(), to.clone())], false)?
    };
    touched.extend(after);
    // A rewritten file with an outside change keeps it, now with the new links, for review
    touched.extend(rewritten.into_iter().filter(|p| !outside.contains(p)));
    return trust::record(&root, &touched);
}

/// Points links to renamed pages at their new names, in the same operation, and returns the files changed.
/// `moves` are pairs of old and new page paths. A link by title alone is only changed when no other page
/// has that title, or when it is in a database whose relations point at the page's old folder. For pages
/// moved with their folder, links that still name the page, such as by title, stay as written.
fn rewrite_links(
    root: &Path,
    moves: &[(String, String)],
    is_folder: bool,
) -> Result<Vec<String>, String> {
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
            changed.push(source);
        }
    }
    return Ok(changed);
}

/// After a folder moved from `from` to `to`, points `database:` in other `database.yaml` files and in
/// ` ```kioku-view ` blocks at the databases it held, and returns the files changed. `old` is the
/// workspace's databases before the move.
fn rewrite_database_names(
    root: &Path,
    from: &str,
    to: &str,
    old: &Schemas,
) -> Result<Vec<String>, String> {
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
            changed.push(rel);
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
            changed.push(entry.path);
        }
    }
    return Ok(changed);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::changes::commands::changes;
    use crate::modules::files::commands::read_text;
    use crate::modules::testing::*;

    #[test]
    fn renaming_a_page_rewrites_links_to_it() {
        let (_dir, root) = workspace();
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert_eq!(
            read("Goals/Squat.md"),
            "---\nPillar: \"[[Body]]\"\nTerm: Short\n---\nFor [[Body#Strength]].\n"
        );
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Pillars/Body|my health]] and [[Body]].\n"
        );
        // The rewritten files are the app's own edits, not changes waiting for review
        let outside: Vec<String> = changes(root.clone())
            .unwrap()
            .into_iter()
            .filter(|c| c.change.origin == trust::Origin::Outside)
            .map(|c| c.change.path)
            .collect();
        assert!(outside.is_empty(), "{outside:?}");
    }

    #[test]
    fn a_title_two_pages_share_keeps_links_by_title_outside_relations() {
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "Archive/Health.md".into(),
            "Old notes\n".into(),
        )
        .unwrap();
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert!(read("Goals/Squat.md").starts_with("---\nPillar: \"[[Body]]\""));
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Pillars/Body|my health]] and [[Health]].\n"
        );
    }

    #[test]
    fn renaming_leaves_rewritten_outside_changes_for_review() {
        let (dir, root) = workspace();
        let agent = "Felt good, see [[Pillars/Health|my health]] and [[Health]]. Agent was here.\n";
        std::fs::write(dir.path().join("Journal.md"), agent).unwrap();
        std::fs::write(dir.path().join("Goals/Run.md"), "---\nTerm: Agent\n---\n").unwrap();

        let moved = rename_path(root.clone(), "Goals/Run.md".into(), "Goals/Jog.md".into());
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();

        assert_eq!(moved.unwrap_err(), trust::OUTSIDE_CHANGED);
        assert_eq!(
            read_text(root.clone(), "Journal.md".into()).unwrap(),
            "Felt good, see [[Pillars/Body|my health]] and [[Body]]. Agent was here.\n"
        );
        assert_eq!(origin_of(&root, "Journal.md"), Some(trust::Origin::Outside));
        assert_eq!(origin_of(&root, "Goals/Squat.md"), Some(trust::Origin::You));
    }

    #[test]
    fn renaming_a_database_folder_rewrites_what_names_it() {
        let (_dir, root) = workspace();
        let dashboard =
            "# Home\n\n```kioku-view\ndatabase: Pillars # all of them\nview: All\n```\n";
        write_text(root.clone(), "Home.md".into(), dashboard.into()).unwrap();

        rename_path(root.clone(), "Pillars".into(), "Life/Areas".into()).unwrap();

        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert!(read("Goals/database.yaml").contains("    database: Areas\n"));
        assert_eq!(
            read("Home.md"),
            "# Home\n\n```kioku-view\ndatabase: Areas # all of them\nview: All\n```\n"
        );
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Life/Areas/Health|my health]] and [[Health]].\n"
        );
        // A link by title still names the moved page, so it stays as written
        assert!(read("Goals/Squat.md").contains("Pillar: \"[[Health]]\""));
        let outside: Vec<String> = changes(root.clone())
            .unwrap()
            .into_iter()
            .filter(|c| c.change.origin == trust::Origin::Outside)
            .map(|c| c.change.path)
            .collect();
        assert!(outside.is_empty(), "{outside:?}");
    }
}
