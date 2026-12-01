//! Renaming or moving a page or folder as one change, with what belongs to it and what points at it. Only
//! `pages::apply` calls it, holding the workspace's lock.
//!
//! What moves with it:
//!
//! - its companion: a page's folder of the same name beside it, which holds its subpages and images
//!   (`Trips/Lisbon.md` and `Trips/Lisbon/`), or a folder's page of the same name beside it;
//! - a database's templates, `Templates/<database name>/`, when the database's folder takes another name.
//!
//! What follows it:
//!
//! - links to every page that moved, in frontmatter and in text;
//! - what the moved pages link by relative path, images and attachments, and an image `icon` or `cover`;
//! - `database:` in `database.yaml` files and ` ```kioku-view ` blocks, for the databases that moved;
//! - a renamed template's name in its database's `templates:`;
//! - `favorites:` in `kioku.yaml`;
//! - the `order:` of the parent it leaves or is renamed in (`pages::order`).
//!
//! `plan` works out every move and every new text from the files as they are, and refuses before anything changed.
//! `carry_out` then moves and writes, so a refused rename leaves the workspace as it was, and undoes its steps in
//! reverse when one fails.

use crate::common::KiokuError;
use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::files;
use crate::modules::files::layout::{DATABASE_FILE, SETTINGS_FILE, TEMPLATE_FOLDER};
use crate::modules::files::names::{fold, is_page, parent, strip_md, title_of};
use crate::modules::index;
use crate::modules::pages::{favorites, images, links, order};
use crate::modules::templates;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

/// A rename worked out, with nothing changed yet
pub struct Plan {
    /// What moves as a whole, from and to: the page or folder first, then its companion and a database's templates
    pub moves: Vec<(String, String)>,
    /// Every file below the moves, from and to
    pub files: Vec<(String, String)>,
    /// The files whose text changes
    pub rewrites: Vec<Rewrite>,
}

/// A file's new text
pub struct Rewrite {
    /// Where the file is before the move
    pub from: String,
    /// Where it is after, the same for a file that doesn't move
    pub path: String,
    pub before: String,
    pub text: String,
}

/// Works out moving `from` to `to`, a page or a folder, with what belongs to it and the new text of every file that
/// names it. The caller checked that `from` is there, `to` is free and `to` isn't inside `from`.
pub fn plan(root: &Path, from: &str, to: &str) -> Result<Plan, KiokuError> {
    let schemas = Schemas::load(root)?;
    let moves = moves(root, from, to, &schemas)?;
    let mut moved_files = Vec::new();
    for (a, b) in &moves {
        for file in files::files_below(root, a)? {
            let next = format!("{b}{}", &file[a.len()..]);
            moved_files.push((file, next));
        }
    }
    let moved_to = |path: &str| new_path(&moves, path);
    let mut texts = Texts::new(root);

    // Links to the moved pages and databases, then what the moved pages link by relative path
    let pages: Vec<(String, String)> = moved_files
        .iter()
        .filter(|(file, _)| is_page(file))
        .cloned()
        .collect();
    // A database is linked by its folder, as `/database` full page links it
    let mut linked = pages.clone();
    linked.extend(
        moves
            .iter()
            .filter(|(a, _)| !is_page(a) && root.join(a).join(DATABASE_FILE).is_file())
            .cloned(),
    );
    rewrite_links(root, &mut texts, &linked, &schemas)?;
    let exists = |path: &str| root.join(path).is_file();
    for (before, after) in &pages {
        texts.edit(before, |text| {
            return images::follow(text, before, after, &moved_to, &exists)
                .map_err(|refusal| KiokuError::invalid(refusal.message(title_of(before))));
        })?;
    }
    rewrite_database_names(root, &mut texts, &moves, &schemas)?;
    rewrite_template_settings(&mut texts, from, to, &schemas)?;
    rewrite_favorites(&mut texts, &moves)?;
    rewrite_orders(root, &mut texts, &moves)?;

    let rewrites = texts
        .changed()
        .map(|(from, before, text)| Rewrite {
            path: moved_to(&from).unwrap_or_else(|| from.clone()),
            from,
            before,
            text,
        })
        .collect();
    return Ok(Plan {
        moves,
        files: moved_files,
        rewrites,
    });
}

/// Moves and writes what `plan` worked out. When a step fails, such as on a disk error, the steps before it are
/// undone in reverse, so the rename is whole or not done.
pub fn carry_out(root: &Path, plan: &Plan) -> Result<(), String> {
    let mut done = Vec::new();
    let Err(error) = carry_out_steps(root, plan, &mut done) else {
        return Ok(());
    };
    let undone = done.iter().rev().try_for_each(|step| undo(root, step));
    return Err(after_undo(error, undone));
}

/// A step `carry_out` took, for undoing it
enum Step<'a> {
    /// A page or folder moved, with the folders made for it, deepest first
    Moved {
        from: &'a str,
        to: &'a str,
        made: Vec<PathBuf>,
    },
    /// A file written, with its text before
    Wrote { path: &'a str, before: &'a str },
}

fn carry_out_steps<'a>(
    root: &Path,
    plan: &'a Plan,
    done: &mut Vec<Step<'a>>,
) -> Result<(), String> {
    for (from, to) in &plan.moves {
        let target = files::resolve(root, to)?;
        let made: Vec<PathBuf> = target
            .ancestors()
            .skip(1)
            .take_while(|folder| !folder.exists())
            .map(Path::to_path_buf)
            .collect();
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        if let Err(error) = move_path(root, from, to) {
            remove_empty(&made);
            return Err(error);
        }
        done.push(Step::Moved { from, to, made });
    }
    for rewrite in &plan.rewrites {
        files::write(root, &rewrite.path, &rewrite.text)?;
        done.push(Step::Wrote {
            path: &rewrite.path,
            before: &rewrite.before,
        });
    }
    return Ok(());
}

fn undo(root: &Path, step: &Step) -> Result<(), String> {
    match step {
        Step::Moved { from, to, made } => {
            move_path(root, to, from)?;
            remove_empty(made);
        }
        Step::Wrote { path, before } => files::write(root, path, before)?,
    }
    return Ok(());
}

/// Takes away the folders a move made, deepest first. Only empty ones go, so one that got files meanwhile stays.
fn remove_empty(made: &[PathBuf]) {
    for folder in made {
        let _ = std::fs::remove_dir(folder);
    }
}

fn move_path(root: &Path, from: &str, to: &str) -> Result<(), String> {
    let source = files::resolve(root, from)?;
    let target = files::resolve(root, to)?;
    // On case-insensitive disks `Note.md` exists when renaming `note.md` to it, and that's the same file
    if is_case_change(from, to) {
        let step = source.with_extension("kioku-rename");
        std::fs::rename(&source, &step).map_err(|e| e.to_string())?;
        if let Err(error) = std::fs::rename(&step, &target) {
            let _ = std::fs::rename(&step, &source);
            return Err(error.to_string());
        }
        return Ok(());
    }
    return std::fs::rename(&source, &target).map_err(|e| e.to_string());
}

/// The error of a step that failed, saying so when undoing the steps before it failed too
pub fn after_undo(error: String, undone: Result<(), String>) -> String {
    return match undone {
        Ok(()) => error,
        Err(undo) => format!("{error}. Undoing what was done before it failed too: {undo}"),
    };
}

/// A rename that only changes letters' case, which is the same file on a case-insensitive disk
pub fn is_case_change(from: &str, to: &str) -> bool {
    return from != to && from.to_lowercase() == to.to_lowercase();
}

/// The page of a database that has the title of the page at `path`, without case or accents, other than `path`
/// itself and `except`. `None` when its folder isn't a database or no other row has the title. Titles are unique
/// within a database, since links name rows by title.
pub fn title_taken(root: &Path, path: &str, except: Option<&str>) -> Option<String> {
    let folder = parent(path);
    if !is_page(path) || folder.is_empty() || !root.join(folder).join(DATABASE_FILE).is_file() {
        return None;
    }
    let key = fold(title_of(path));
    let entries = std::fs::read_dir(root.join(folder)).ok()?;
    return entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
        .map(|entry| entry.file_name().to_string_lossy().to_string())
        .filter(|name| !name.starts_with('.') && is_page(name))
        .map(|name| format!("{folder}/{name}"))
        .filter(|row| row != path && Some(row.as_str()) != except)
        .find(|row| fold(title_of(row)) == key);
}

/// The refusal of a title a database already has, naming the database and the page that has it
pub fn title_taken_error(path: &str, existing: &str) -> KiokuError {
    let database = links::title(parent(path));
    return KiokuError::invalid(format!(
        "{database} already has a page called {}. Titles in a database are unique, without case or accents, so choose another name.",
        title_of(existing)
    ));
}

// MARK: - Moves

/// The page or folder, its companion, and the templates of a database whose name changes
fn moves(
    root: &Path,
    from: &str,
    to: &str,
    schemas: &Schemas,
) -> Result<Vec<(String, String)>, KiokuError> {
    let is_page_move = is_page(from) && root.join(from).is_file();
    let mut moves = vec![(from.to_string(), to.to_string())];
    let companion = if !is_page_move {
        Some((format!("{from}.md"), format!("{to}.md")))
    } else if is_page(to) {
        Some((strip_md(from).to_string(), strip_md(to).to_string()))
    } else {
        None
    };
    if let Some((companion, next)) = companion {
        let source = root.join(&companion);
        let is_there = if is_page_move {
            source.is_dir()
        } else {
            source.is_file()
        };
        if is_there {
            if root.join(&next).exists() && !is_case_change(&companion, &next) {
                let what = if is_page_move {
                    format!("{}'s folder of subpages and images", title_of(from))
                } else {
                    format!("The page {}", links::title(&companion))
                };
                return Err(KiokuError::invalid(format!(
                    "{what} can't move with it, since {next} is already there. Choose another name."
                )));
            }
            moves.push((companion, next));
        }
    }
    for (a, b) in moves.clone() {
        if is_page(&a) {
            if let Some(existing) = title_taken(root, &b, Some(&a)) {
                return Err(title_taken_error(&b, &existing));
            }
            continue;
        }
        let (old_name, new_name) = (links::title(&a), links::title(&b));
        let is_database = root.join(&a).join(DATABASE_FILE).is_file();
        if !is_database || old_name == new_name {
            continue;
        }
        let folder = templates::template_folder(&a);
        if !root.join(&folder).is_dir() {
            continue;
        }
        // Another database of that name shares the templates, so they stay
        let is_shared = schemas
            .folders()
            .iter()
            .any(|other| other != &a && links::title(other) == old_name);
        if is_shared {
            continue;
        }
        let next = templates::template_folder(&b);
        if root.join(&next).exists() && !is_case_change(&folder, &next) {
            return Err(KiokuError::invalid(format!(
                "{old_name}'s templates can't move to {next}, since it is already there. Choose another name, or move those templates first."
            )));
        }
        moves.push((folder, next));
    }
    return Ok(moves);
}

/// Where `path` is after `moves`, `None` for a path they don't move
fn new_path(moves: &[(String, String)], path: &str) -> Option<String> {
    return moves.iter().find_map(|(from, to)| {
        if path == from {
            return Some(to.clone());
        }
        return path
            .strip_prefix(from.as_str())
            .and_then(|rest| rest.strip_prefix('/'))
            .map(|rest| format!("{to}/{rest}"));
    });
}

// MARK: - Rewrites

/// Files read once and changed in turn, by their path before the move
struct Texts<'a> {
    root: &'a Path,
    texts: BTreeMap<String, (String, String)>,
}

impl<'a> Texts<'a> {
    fn new(root: &'a Path) -> Self {
        return Texts {
            root,
            texts: BTreeMap::new(),
        };
    }

    /// The file's text as the changes so far left it, `None` for a file that isn't text
    fn get(&mut self, path: &str) -> Option<&str> {
        if !self.texts.contains_key(path) {
            let text = files::read(self.root, path).ok()?;
            self.texts
                .insert(path.to_string(), (text.clone(), text.clone()));
        }
        return self.texts.get(path).map(|(_, now)| now.as_str());
    }

    /// Changes a file's text by `change`, which answers `None` for no change. A file that isn't there is skipped.
    fn edit(
        &mut self,
        path: &str,
        change: impl FnOnce(&str) -> Result<Option<String>, KiokuError>,
    ) -> Result<(), KiokuError> {
        let Some(now) = self.get(path) else {
            return Ok(());
        };
        if let Some(next) = change(now)? {
            if let Some(entry) = self.texts.get_mut(path) {
                entry.1 = next;
            }
        }
        return Ok(());
    }

    /// The files that changed: their path, text before and new text
    fn changed(self) -> impl Iterator<Item = (String, String, String)> {
        return self
            .texts
            .into_iter()
            .filter(|(_, (before, now))| before != now)
            .map(|(path, (before, now))| (path, before, now));
    }
}

/// Points links to moved pages at their new places, in every page that links to one. `pages` are pairs of old and
/// new paths. A link that still names its page, such as by title when the page moved with its folder, stays as
/// written. A link by title alone is changed only when no other page has that title, or when it is in a database
/// whose relations point at the page's old folder; a link with a path is always changed.
fn rewrite_links(
    root: &Path,
    texts: &mut Texts,
    pages: &[(String, String)],
    schemas: &Schemas,
) -> Result<(), KiokuError> {
    if pages.is_empty() {
        return Ok(());
    }
    let found = index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        return pages
            .iter()
            .map(|(from, _)| index::linking_pages(conn, title_of(from), from))
            .collect::<Result<Vec<_>, String>>();
    })?;
    // Each linking file is read once, for all the pages it links to
    let mut by_source: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (i, (sources, _)) in found.iter().enumerate() {
        for source in sources {
            by_source.entry(source.clone()).or_default().push(i);
        }
    }
    for (source, moved) in by_source {
        let folder = parent(&source);
        let relates_to = |old_folder: &str| {
            return schemas.get(folder).is_some_and(|schema| {
                return schema.properties.iter().any(
                    |p| matches!(&p.kind, Kind::Relation { database, .. } if database == old_folder),
                );
            });
        };
        texts.edit(&source, |text| {
            return Ok(links::rewrite(text, |link| {
                let i = *moved.iter().find(|&&i| links::names(link, &pages[i].0))?;
                let (from, to) = &pages[i];
                let (old_page, new_page) = (strip_md(from), strip_md(to));
                let is_same_title = links::title(old_page) == links::title(new_page);
                if is_same_title && links::names(link, to) {
                    return None;
                }
                if link.contains('/') {
                    return Some(new_page.to_string());
                }
                let is_ambiguous = found[i].1;
                return (!is_ambiguous || relates_to(parent(old_page)))
                    .then(|| links::title(new_page).to_string());
            }));
        })?;
    }
    return Ok(());
}

/// Points `database:` in `database.yaml` files and ` ```kioku-view ` blocks at the databases that moved. A name stays
/// a name while it is still unique, else it becomes the folder's path.
fn rewrite_database_names(
    root: &Path,
    texts: &mut Texts,
    moves: &[(String, String)],
    schemas: &Schemas,
) -> Result<(), KiokuError> {
    let mut old: Vec<String> = schemas.folders();
    old.sort();
    let moved: HashMap<String, String> = old
        .iter()
        .filter_map(|folder| Some((folder.clone(), new_path(moves, folder)?)))
        .collect();
    if moved.is_empty() {
        return Ok(());
    }
    let new: Vec<String> = old
        .iter()
        .map(|folder| moved.get(folder).cloned().unwrap_or_else(|| folder.clone()))
        .collect();
    let rename = |value: &str| -> Option<String> {
        let target = moved.get(&find_folder(&old, value)?)?;
        if find_folder(&new, value).as_ref() == Some(target) {
            return None;
        }
        let name = links::title(target);
        if !value.contains('/') && find_folder(&new, name).as_ref() == Some(target) {
            return Some(name.to_string());
        }
        return Some(target.clone());
    };
    for folder in &old {
        texts.edit(&format!("{folder}/{DATABASE_FILE}"), |text| {
            return Ok(links::rewrite_database_keys(text, &rename));
        })?;
    }
    for entry in files::list(root)? {
        if entry.is_dir || !is_page(&entry.path) {
            continue;
        }
        // Only pages with views are kept in `texts`, so a large workspace isn't held in memory
        let has_views = match texts.texts.get(&entry.path) {
            Some((_, now)) => now.contains("kioku-view"),
            None => files::read(root, &entry.path).is_ok_and(|text| text.contains("kioku-view")),
        };
        if has_views {
            texts.edit(&entry.path, |text| {
                return Ok(links::rewrite_view_databases(text, &rename));
            })?;
        }
    }
    return Ok(());
}

/// A database folder by its path, or by its name when only one database has it, as `Schemas::find_folder` reads
/// `database:`
fn find_folder(folders: &[String], name: &str) -> Option<String> {
    let name = name.trim_matches('/');
    if folders.iter().any(|folder| folder == name) {
        return Some(name.to_string());
    }
    let mut matches = folders.iter().filter(|folder| links::title(folder) == name);
    let first = matches.next()?;
    return matches.next().is_none().then(|| first.clone());
}

/// A template renamed in its folder `Templates/<database name>/` stays its database's default and keeps repeating
fn rewrite_template_settings(
    texts: &mut Texts,
    from: &str,
    to: &str,
    schemas: &Schemas,
) -> Result<(), KiokuError> {
    let parts: Vec<&str> = from.split('/').collect();
    let is_template = parts.len() == 3 && parts[0] == TEMPLATE_FOLDER && is_page(from);
    if !is_template || parent(from) != parent(to) {
        return Ok(());
    }
    let (old_name, new_name) = (title_of(from), title_of(to));
    if old_name == new_name {
        return Ok(());
    }
    for folder in schemas.folders() {
        if links::title(&folder) != parts[1] {
            continue;
        }
        texts.edit(&format!("{folder}/{DATABASE_FILE}"), |text| {
            return Ok(links::rewrite_template_names(text, old_name, new_name));
        })?;
    }
    return Ok(());
}

/// Favorites follow what moved, also those inside a moved folder. `favorites:` changes only in the lines of the
/// moved entries, through the frontmatter writer, which keeps the file's comments, order and quotes.
fn rewrite_favorites(texts: &mut Texts, moves: &[(String, String)]) -> Result<(), KiokuError> {
    return texts.edit(SETTINGS_FILE, |text| {
        let Ok(list) = favorites::read(text) else {
            return Ok(None);
        };
        let next: Vec<Value> = list
            .iter()
            .map(|item| match item.as_str().and_then(|p| new_path(moves, p)) {
                Some(path) => Value::String(path),
                None => item.clone(),
            })
            .collect();
        if next == list {
            return Ok(None);
        }
        let written = favorites::with_list(text, &next).map_err(|_| {
            return KiokuError::invalid(
                "The favorites in kioku.yaml can't follow the rename, since the file's YAML can't be changed line by line. Fix kioku.yaml first.",
            );
        })?;
        return Ok(Some(written));
    });
}

/// A page or folder renamed in its parent keeps its place in the parent's `order:`, and one that moves to another
/// parent leaves the old one's list, which goes once what is left is the order by title; the new parent lists it
/// after its listed pages until it is dragged. A list
/// that can't be changed line by line stays as it is, since a stale name is only skipped.
fn rewrite_orders(
    root: &Path,
    texts: &mut Texts,
    moves: &[(String, String)],
) -> Result<(), KiokuError> {
    for (from, to) in moves {
        let Some(holder) = order::holder(root, parent(from)) else {
            continue;
        };
        let (old, new) = (title_of(from).to_string(), title_of(to).to_string());
        let is_rename = parent(from) == parent(to);
        texts.edit(&holder, |text| {
            let Ok(list) = order::read(&holder, text) else {
                return Ok(None);
            };
            let next = if is_rename {
                order::renamed(&list, &old, &new)
            } else {
                order::without(&list, &old, &order::children(root, parent(from)))
            };
            return Ok(next.and_then(|next| order::with_list(&holder, text, &next).ok()));
        })?;
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use crate::common::ErrorKind;
    use crate::modules::agents::mcp::{self, CreatePageArgs, MovePageArgs};
    use crate::modules::files::trust;
    use crate::modules::history::agent_edits;
    use crate::modules::history::commands::make_version;
    use crate::modules::pages::commands::{
        create_page, move_path, place_path, rename_path, retitle_page,
    };
    use crate::modules::pages::resolve::{resolve_links, with_link_pointed, LinkTarget};
    use crate::modules::testing::{agent, origin_of, read, workspace, write_text};

    /// Writes files as the app does and saves them as a version
    fn saved(root: &str, files: &[(&str, &str)]) {
        for (path, text) in files {
            write_text(root.to_string(), path.to_string(), text.to_string()).unwrap();
        }
        make_version(root.to_string(), Some("Start".into())).unwrap();
    }

    fn exists(dir: &tempfile::TempDir, path: &str) -> bool {
        return dir.path().join(path).exists();
    }

    const LISBON: &str = "---\nicon: Lisbon/icon.png\n---\n![Beach](Lisbon/beach%20day.png) and [the map](../Maps/city.pdf)\n\n[[Lisbon/Day 1]]\n";

    fn trip(root: &str) {
        saved(
            root,
            &[
                ("Trips/Lisbon.md", LISBON),
                ("Trips/Lisbon/icon.png", "png"),
                ("Trips/Lisbon/beach day.png", "png"),
                ("Trips/Lisbon/Day 1.md", "![Tram](../Lisbon/tram.png)\n"),
                ("Trips/Lisbon/tram.png", "png"),
                ("Maps/city.pdf", "pdf"),
                (
                    "Plans.md",
                    "Off to [[Lisbon]], day [[Trips/Lisbon/Day 1|one]].\n",
                ),
                (
                    "kioku.yaml",
                    "kioku: workspace@1\n# pinned\nfavorites:\n  - Trips/Lisbon.md # first\n  - \"Trips/Lisbon/Day 1.md\"\n  - Plans.md\n",
                ),
            ],
        );
    }

    #[test]
    fn a_rename_carries_its_folder_images_links_and_favorites() {
        let (dir, root) = workspace();
        trip(&root);

        let relocated = rename_path(
            root.clone(),
            "Trips/Lisbon.md".into(),
            "Trips/Porto.md".into(),
        )
        .unwrap();

        assert_eq!(relocated.path, "Trips/Porto.md");
        let moves: Vec<(&str, &str)> = relocated
            .moves
            .iter()
            .map(|m| (m.from.as_str(), m.to.as_str()))
            .collect();
        assert_eq!(
            moves,
            [
                ("Trips/Lisbon.md", "Trips/Porto.md"),
                ("Trips/Lisbon", "Trips/Porto")
            ]
        );
        assert!(!exists(&dir, "Trips/Lisbon.md") && !exists(&dir, "Trips/Lisbon"));
        assert_eq!(read(&dir, "Trips/Porto/beach day.png"), "png");
        // Its icon and images follow the folder's new name, keeping how they were written
        assert_eq!(
            read(&dir, "Trips/Porto.md"),
            "---\nicon: Porto/icon.png\n---\n![Beach](Porto/beach%20day.png) and [the map](../Maps/city.pdf)\n\n[[Trips/Porto/Day 1]]\n"
        );
        assert_eq!(read(&dir, "Trips/Porto/Day 1.md"), "![Tram](tram.png)\n");
        assert_eq!(
            read(&dir, "Plans.md"),
            "Off to [[Porto]], day [[Trips/Porto/Day 1|one]].\n"
        );
        assert_eq!(
            read(&dir, "kioku.yaml"),
            "kioku: workspace@1\n# pinned\nfavorites:\n  - Trips/Porto.md # first\n  - \"Trips/Porto/Day 1.md\"\n  - Plans.md\n"
        );
        assert_eq!(relocated.rewritten, ["Plans.md", "kioku.yaml"]);
        assert_eq!(origin_of(&root, "kioku.yaml"), Some(trust::Origin::You));
        assert_eq!(
            origin_of(&root, "Trips/Porto/Day 1.md"),
            Some(trust::Origin::You)
        );
    }

    #[test]
    fn a_placed_page_keeps_its_order_through_renames_and_moves() {
        let (dir, root) = workspace();
        saved(
            &root,
            &[
                ("Trips.md", "---\nicon: \"🌍\"\n---\nAll trips\n"),
                ("Trips/Lisbon.md", ""),
                ("Trips/Porto.md", ""),
                ("Trips/Faro.md", ""),
                ("Porto.md", "Another Porto\n"),
            ],
        );

        // A drag within the folder writes its order in the folder's page, only as far as the place needs
        let others = vec!["Faro".to_string(), "Lisbon".to_string()];
        let placed = place_path(
            root.clone(),
            "Trips/Porto.md".into(),
            "Trips".into(),
            others,
            Some(0),
        );
        assert_eq!(placed.unwrap().rewritten, ["Trips.md"]);
        assert_eq!(
            read(&dir, "Trips.md"),
            "---\nicon: \"🌍\"\norder:\n  - Porto\n---\nAll trips\n"
        );

        // A rename keeps its place, and a move out leaves the list
        rename_path(
            root.clone(),
            "Trips/Porto.md".into(),
            "Trips/Braga.md".into(),
        )
        .unwrap();
        assert_eq!(
            read(&dir, "Trips.md"),
            "---\nicon: \"🌍\"\norder:\n  - Braga\n---\nAll trips\n"
        );
        rename_path(
            root.clone(),
            "Trips/Braga.md".into(),
            "Trips/Porto.md".into(),
        )
        .unwrap();
        move_path(root.clone(), "Trips/Lisbon.md".into(), String::new()).unwrap();
        assert_eq!(
            read(&dir, "Trips.md"),
            "---\nicon: \"🌍\"\norder:\n  - Porto\n---\nAll trips\n"
        );

        // A page dropped in from elsewhere is listed under the name the move gave it
        let others = vec!["Porto".to_string(), "Faro".to_string()];
        let placed = place_path(
            root.clone(),
            "Porto.md".into(),
            "Trips".into(),
            others,
            Some(1),
        );
        assert_eq!(placed.unwrap().path, "Trips/Porto 2.md");
        assert_eq!(
            read(&dir, "Trips.md"),
            "---\nicon: \"🌍\"\norder:\n  - Porto\n  - Porto 2\n---\nAll trips\n"
        );

        // The top level keeps its order in kioku.yaml, once it isn't the order by title
        let others = vec!["Trips".to_string()];
        place_path(
            root.clone(),
            "Lisbon.md".into(),
            String::new(),
            others.clone(),
            Some(0),
        )
        .unwrap();
        assert!(!exists(&dir, "kioku.yaml"));
        place_path(
            root.clone(),
            "Lisbon.md".into(),
            String::new(),
            others,
            Some(1),
        )
        .unwrap();
        assert_eq!(
            read(&dir, "kioku.yaml"),
            "kioku: workspace@1\norder:\n  - Trips\n"
        );
        assert_eq!(
            crate::modules::pages::order::all(dir.path())
                .get("Trips")
                .cloned(),
            Some(vec!["Porto".into(), "Porto 2".into()])
        );
    }

    #[test]
    fn a_drop_writes_only_the_page_and_the_pages_it_passed() {
        let (dir, root) = workspace();
        let names = ["Apples", "Bread", "Cheese", "Dates", "Eggs", "Figs"];
        let mut files = vec![
            ("Shop.md".to_string(), "List\n".to_string()),
            ("Notes.md".to_string(), "Notes\n".to_string()),
            (
                "Plans.md".to_string(),
                "---\norder:\n  - Zoo\n---\nPlans\n".to_string(),
            ),
            ("Plans/Zoo.md".to_string(), String::new()),
            ("Plans/Apricots.md".to_string(), String::new()),
        ];
        files.extend(
            names
                .iter()
                .map(|n| (format!("Shop/{n}.md"), String::new())),
        );
        let files: Vec<(&str, &str)> = files
            .iter()
            .map(|(p, t)| (p.as_str(), t.as_str()))
            .collect();
        saved(&root, &files);
        let shown: Vec<String> = names.iter().map(|n| n.to_string()).collect();

        // Onto a page that lists none: where its title puts it, and its page stays as it was
        place_path(
            root.clone(),
            "Notes.md".into(),
            "Shop".into(),
            shown.clone(),
            None,
        )
        .unwrap();
        assert!(exists(&dir, "Shop/Notes.md"));
        assert_eq!(read(&dir, "Shop.md"), "List\n");

        // Between two pages: the pages before it and itself, not the pages after
        let placed = place_path(
            root.clone(),
            "Shop/Notes.md".into(),
            "Shop".into(),
            shown,
            Some(2),
        );
        assert_eq!(placed.unwrap().rewritten, ["Shop.md"]);
        assert_eq!(
            read(&dir, "Shop.md"),
            "---\norder:\n  - Apples\n  - Bread\n  - Notes\n---\nList\n"
        );

        // Moved back out, as an undo does, the parent is byte for byte what it was
        let top = vec!["Plans".to_string(), "Shop".to_string()];
        place_path(
            root.clone(),
            "Shop/Notes.md".into(),
            String::new(),
            top,
            Some(0),
        )
        .unwrap();
        assert_eq!(read(&dir, "Shop.md"), "List\n");
        assert!(!exists(&dir, "kioku.yaml"));

        // Onto a page that keeps an order: one line, after what it lists
        place_path(
            root.clone(),
            "Notes.md".into(),
            "Plans".into(),
            Vec::new(),
            None,
        )
        .unwrap();
        assert_eq!(
            read(&dir, "Plans.md"),
            "---\norder:\n  - Zoo\n  - Notes\n---\nPlans\n"
        );
    }

    #[test]
    fn a_page_the_person_makes_goes_last_and_stays_there_when_titled() {
        let (dir, root) = workspace();
        saved(
            &root,
            &[
                ("Trips.md", "All trips\n"),
                ("Trips/Lisbon.md", ""),
                ("Trips/Porto.md", ""),
                ("Notes/Idea.md", ""),
            ],
        );
        let shown = |names: &[&str]| Some(names.iter().map(|n| n.to_string()).collect());

        // A parent nobody ordered gets the sidebar's order with the new page last
        let made = create_page(
            root.clone(),
            "Trips".into(),
            "Untitled".into(),
            String::new(),
            shown(&["Lisbon", "Porto"]),
        )
        .unwrap();
        assert_eq!(
            read(&dir, "Trips.md"),
            "---\norder:\n  - Lisbon\n  - Porto\n  - Untitled\n---\nAll trips\n"
        );

        // Its title renames the entry, so it stays last rather than sorting by title
        retitle_page(root.clone(), made, "Algarve".into()).unwrap();
        assert_eq!(
            read(&dir, "Trips.md"),
            "---\norder:\n  - Lisbon\n  - Porto\n  - Algarve\n---\nAll trips\n"
        );

        // The next one adds one line, at the top level in kioku.yaml
        create_page(
            root.clone(),
            "Trips".into(),
            "Faro".into(),
            String::new(),
            shown(&["Lisbon", "Porto", "Algarve"]),
        )
        .unwrap();
        assert!(read(&dir, "Trips.md").contains("  - Algarve\n  - Faro\n---"));
        create_page(
            root.clone(),
            String::new(),
            "Ideas".into(),
            String::new(),
            shown(&["Notes", "Trips"]),
        )
        .unwrap();
        assert_eq!(
            read(&dir, "kioku.yaml"),
            "kioku: workspace@1\norder:\n  - Notes\n  - Trips\n  - Ideas\n"
        );

        // A plain folder has nowhere to keep an order, so its pages list by title
        create_page(
            root.clone(),
            "Notes".into(),
            "Another".into(),
            String::new(),
            shown(&["Idea"]),
        )
        .unwrap();
        assert!(!exists(&dir, "Notes.md"));
    }

    #[test]
    fn a_renamed_template_stays_the_default_and_keeps_repeating() {
        let (dir, root) = workspace();
        let schema = "properties: []\ntemplates:\n  default: Weekly # the usual\n  repeat:\n    - template: Weekly\n      every: week\n";
        saved(
            &root,
            &[
                ("Goals/database.yaml", schema),
                ("Templates/Goals/Weekly.md", "---\nTerm: Short\n---\n"),
            ],
        );

        rename_path(
            root.clone(),
            "Templates/Goals/Weekly.md".into(),
            "Templates/Goals/Week ahead.md".into(),
        )
        .unwrap();

        assert_eq!(
            read(&dir, "Goals/database.yaml"),
            schema.replace("Weekly", "Week ahead")
        );
        assert!(exists(&dir, "Templates/Goals/Week ahead.md"));
    }

    #[test]
    fn a_database_folder_rename_carries_its_page_and_templates() {
        let (dir, root) = workspace();
        saved(
            &root,
            &[
                ("Pillars.md", "All the areas\n"),
                ("Templates/Pillars/Area.md", "---\nicon: 🧭\n---\n"),
                ("kioku.yaml", "favorites:\n  - Pillars\n"),
            ],
        );

        let relocated = rename_path(root.clone(), "Pillars".into(), "Areas".into()).unwrap();

        let moved: Vec<&str> = relocated.moves.iter().map(|m| m.to.as_str()).collect();
        assert_eq!(moved, ["Areas", "Areas.md", "Templates/Areas"]);
        assert_eq!(read(&dir, "Areas.md"), "All the areas\n");
        assert!(exists(&dir, "Areas/Health.md"));
        assert!(exists(&dir, "Templates/Areas/Area.md"));
        assert!(!exists(&dir, "Templates/Pillars"));
        assert!(read(&dir, "Goals/database.yaml").contains("    database: Areas\n"));
        assert_eq!(
            read(&dir, "Journal.md"),
            "Felt good, see [[Areas/Health|my health]] and [[Health]].\n"
        );
        assert_eq!(read(&dir, "kioku.yaml"), "favorites:\n  - Areas\n");
    }

    #[test]
    fn a_refused_rename_changes_nothing() {
        let (dir, root) = workspace();
        trip(&root);
        saved(
            &root,
            &[
                ("Templates/Pillars/Area.md", "Area\n"),
                ("Templates/Areas/Other.md", "Someone else's\n"),
            ],
        );
        let journal = read(&dir, "Journal.md");
        let goals = read(&dir, "Goals/database.yaml");

        // The database's templates can't move where another folder of templates is
        let refused = rename_path(root.clone(), "Pillars".into(), "Areas".into()).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert!(
            refused.message.contains("Templates/Areas"),
            "{}",
            refused.message
        );
        assert!(exists(&dir, "Pillars/Health.md") && !exists(&dir, "Areas"));
        assert_eq!(read(&dir, "Journal.md"), journal);
        assert_eq!(read(&dir, "Goals/database.yaml"), goals);

        // A page in its folder of subpages changed outside Kioku, so nothing moves and no link changes
        std::fs::write(dir.path().join("Trips/Lisbon/Day 1.md"), "By another app\n").unwrap();
        let plans = read(&dir, "Plans.md");
        let favorites = read(&dir, "kioku.yaml");
        let refused = rename_path(
            root.clone(),
            "Trips/Lisbon.md".into(),
            "Trips/Porto.md".into(),
        )
        .unwrap_err();
        assert_eq!(refused.kind, ErrorKind::OutsideChanged);
        assert_eq!(
            refused.message,
            "Day 1 changed outside Kioku, and it moves with Lisbon. Review the change first."
        );
        assert_eq!(read(&dir, "Trips/Lisbon.md"), LISBON);
        assert_eq!(read(&dir, "Plans.md"), plans);
        assert_eq!(read(&dir, "kioku.yaml"), favorites);
        assert!(!exists(&dir, "Trips/Porto"));

        // Its folder can't move onto a folder that's there
        saved(&root, &[("Trips/Faro/Note.md", "x\n")]);
        let refused = rename_path(
            root.clone(),
            "Trips/Lisbon.md".into(),
            "Trips/Faro.md".into(),
        )
        .unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert!(exists(&dir, "Trips/Lisbon.md") && !exists(&dir, "Trips/Faro.md"));
        // Nor into itself
        let refused = move_path(
            root.clone(),
            "Trips/Lisbon.md".into(),
            "Trips/Lisbon".into(),
        )
        .unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
    }

    #[test]
    fn an_agents_move_carries_its_folder_and_is_credited() {
        let (dir, root) = workspace();
        trip(&root);
        saved(&root, &[("Archive/Lisbon.md", "An older trip\n")]);

        let answer = mcp::move_page(
            dir.path(),
            &agent("s1"),
            MovePageArgs {
                path: "Trips/Lisbon.md".to_string(),
                folder: "Archive".to_string(),
                reason: "File the trip".to_string(),
                summary: None,
            },
        )
        .unwrap();

        // The name is taken there, so it gets ` 2`, and its folder too
        assert!(
            answer.starts_with(
                "Moved to Archive/Lisbon 2.md. With it moved Trips/Lisbon to Archive/Lisbon 2."
            ),
            "{answer}"
        );
        assert_eq!(read(&dir, "Archive/Lisbon 2/beach day.png"), "png");
        let page = read(&dir, "Archive/Lisbon 2.md");
        assert!(
            page.starts_with("---\nicon: Lisbon 2/icon.png\n---\n![Beach](Lisbon%202/beach%20day.png) and [the map](../Maps/city.pdf)\n"),
            "{page}"
        );
        // Two pages had the title Lisbon, so a link by title alone may mean the other and stays as written
        assert_eq!(
            read(&dir, "Plans.md"),
            "Off to [[Lisbon]], day [[Archive/Lisbon 2/Day 1|one]].\n"
        );
        let credited = agent_edits::attributed_paths(dir.path()).unwrap();
        for path in [
            "Trips/Lisbon.md",
            "Archive/Lisbon 2.md",
            "Archive/Lisbon 2/Day 1.md",
            "Plans.md",
            "kioku.yaml",
        ] {
            assert!(credited.contains(path), "{path}");
        }
    }

    #[test]
    fn links_resolve_by_path_then_database_then_workspace() {
        let (dir, root) = workspace();
        saved(
            &root,
            &[
                ("Archive/Health.md", "Old notes\n"),
                ("Pillars/Wealth.md", "Money\n"),
                ("Templates/Pillars/Focus.md", "A template\n"),
            ],
        );
        let resolve = |from: &str, link: &str| {
            return resolve_links(dir.path(), from, &[link.to_string()])
                .unwrap()
                .remove(0);
        };
        let page = |path: &str| LinkTarget::Page {
            path: path.to_string(),
        };

        // Two pages are called Health: ambiguous outside a database, its own row inside Pillars
        assert_eq!(
            resolve("Journal.md", "Health#Sleep|my health"),
            LinkTarget::Ambiguous {
                paths: vec!["Archive/Health.md".into(), "Pillars/Health.md".into()]
            }
        );
        assert_eq!(
            resolve("Pillars/Wealth.md", "héalth"),
            page("Pillars/Health.md")
        );
        assert_eq!(
            resolve("Journal.md", "pillars/health"),
            page("Pillars/Health.md")
        );
        assert_eq!(
            resolve("Journal.md", "Archive/Health.md"),
            page("Archive/Health.md")
        );
        assert_eq!(
            resolve("Journal.md", "Focus"),
            page("Templates/Pillars/Focus.md")
        );
        assert_eq!(resolve("Journal.md", "Nowhere"), LinkTarget::Missing);
        assert_eq!(resolve("Journal.md", "Other/Health"), LinkTarget::Missing);
        // A page at that path comes first
        saved(&root, &[("Health.md", "Top\n")]);
        assert_eq!(resolve("Journal.md", "Health"), page("Health.md"));

        // Picking one writes the link with its folder, keeping its heading and label
        assert_eq!(
            with_link_pointed(
                "See [[health#Sleep|my health]], `[[Health]]` and [[Wealth]].\n",
                "Health",
                "Archive/Health.md"
            ),
            "See [[Archive/Health#Sleep|my health]], `[[Health]]` and [[Wealth]].\n"
        );
    }

    #[test]
    fn titles_are_unique_in_a_database() {
        let (dir, root) = workspace();
        saved(&root, &[("Inbox/Squat.md", "Elsewhere\n")]);

        // Another page with the title, without case or accents, is refused in a database, not outside one
        let refused = write_text(root.clone(), "Goals/squät.md".into(), "x\n".into()).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert_eq!(
            refused.message,
            "Goals already has a page called Squat. Titles in a database are unique, without case or accents, so choose another name."
        );
        let refused =
            rename_path(root.clone(), "Goals/Run.md".into(), "Goals/SQUÁT.md".into()).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert!(exists(&dir, "Goals/Run.md"));
        write_text(root.clone(), "Archive/Squat.md".into(), "x\n".into()).unwrap();
        // A case change of the same row is no clash
        rename_path(root.clone(), "Goals/Run.md".into(), "Goals/run.md".into()).unwrap();
        // Moving a row in under a taken title gives it ` 2`
        let moved = move_path(root.clone(), "Inbox/Squat.md".into(), "Goals".into()).unwrap();
        assert_eq!(moved.path, "Goals/Squat 2.md");
        // An agent is refused the same way
        let refused = mcp::create_page(
            dir.path(),
            &agent("s1"),
            CreatePageArgs {
                path: None,
                database: Some("Goals".into()),
                title: Some("Squät".into()),
                properties: None,
                body: None,
                reason: "Add it".into(),
                summary: None,
            },
        )
        .unwrap_err();
        assert!(
            refused.contains("Goals already has a page called Squat"),
            "{refused}"
        );
    }
}
