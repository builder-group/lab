//! Renaming or moving a page or folder as one change, with what belongs to it and what points at it, and a page's
//! or database's new title, which its file name follows. Only `pages::apply` calls it, holding the workspace's lock.
//!
//! What moves with it: its companion, a page's folder of the same name beside it, which holds its subpages and
//! images (`trips/lisbon.md` and `trips/lisbon/`), or a folder's page of the same name beside it. A database's
//! templates are in its folder, so they move with it.
//!
//! What follows it is every kind of reference `pages::references` lists, each planned here with what the index
//! knows: a link that named a page that moved or was retitled and would no longer name it, and the moved pages' own
//! links that would name another page, are rewritten by their full path (`keep_links`), and the parent a page leaves
//! drops it from its `order:`.
//!
//! `plan` works out every move and every new text from the files as they are, and refuses before anything changed.
//! `carry_out` then moves and writes, so a refused rename leaves the workspace as it was, and undoes its steps in
//! reverse when one fails.

use crate::common::timing::lap;
use crate::common::{format_words, parallel, KiokuError};
use crate::modules::database::row_rename;
use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::database::view_blocks;
use crate::modules::files;
use crate::modules::index;
use crate::modules::pages::references::Reference;
use crate::modules::pages::resolve::IndexPages;
use crate::modules::pages::{images, links, order, settings};
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::links::{
    resolve, resolve_row, target_for, LinkedPage, Pages, PagesAfterOp, Resolved, Rows,
};
use kioku_format::names::{
    database_file, fold, is_page, name_of, parent, stem_of, strip_md, template_database,
};
use kioku_format::title::{self, Source, TITLE_KEY};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

/// A rename worked out, with nothing changed yet
pub struct Plan {
    /// What moves as a whole, from and to: the page or folder first, then its companion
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

/// A new title a rename gives its page or database
#[derive(Debug, Clone, Copy)]
pub struct NewTitle<'a> {
    pub text: &'a str,
    /// Whether the plan writes it into the page or database's file; else the caller writes a text holding it
    pub is_written: bool,
}

/// Works out moving `from` to `to`, a page or a folder, with what belongs to it and the new text of every file that
/// names it. With `title`, the page, or the database in the folder, gets that title too, in the same change; `to`
/// may then be `from`. The caller checked that `from` is there, `to` is free and `to` isn't inside `from`.
pub fn plan(
    root: &Path,
    from: &str,
    to: &str,
    title: Option<NewTitle<'_>>,
) -> Result<Plan, KiokuError> {
    return plan_as(root, from, to, title, false);
}

/// `plan` for a copy at `to`, which leaves `from` where it is: the copy's own texts point inside the copy, read as
/// the workspace is with both
pub fn plan_copy(root: &Path, from: &str, to: &str) -> Result<Plan, KiokuError> {
    return plan_as(root, from, to, None, true);
}

fn plan_as(
    root: &Path,
    from: &str,
    to: &str,
    title: Option<NewTitle<'_>>,
    is_copy: bool,
) -> Result<Plan, KiokuError> {
    let schemas = Schemas::load(root)?;
    let moves = if from == to {
        Vec::new()
    } else {
        moves(root, from, to)?
    };
    let mut moved_files = Vec::new();
    for (a, b) in &moves {
        for file in files::files_below(root, a)? {
            let next = format!("{b}{}", &file[a.len()..]);
            moved_files.push((file, next));
        }
    }
    let moved_to = |path: &str| new_path(&moves, path);
    let mut texts = Texts::new(root);

    // The new title, in the page's frontmatter or the database's file
    let titled = title.filter(|t| t.is_written).map(|title| {
        let file = if is_page(from) {
            from.to_string()
        } else {
            database_file(from)
        };
        return (file, title.text.to_string());
    });
    if let Some((file, title)) = &titled {
        texts.edit(file, |text| {
            let written = if is_page(file) {
                title::with_title(text, title, false)
            } else {
                let mut set = Map::new();
                set.insert(TITLE_KEY.to_string(), Value::String(title.clone()));
                settings::with_keys(text, &set)
            };
            return written.map(Some).map_err(|refusal| {
                KiokuError::invalid(format_words::refusal(refusal, stem_of(file)))
            });
        })?;
    }

    let pages: Vec<(String, String)> = moved_files
        .iter()
        .filter(|(file, _)| is_page(file))
        .cloned()
        .collect();
    let exists = |path: &str| root.join(path).is_file();
    // Every kind of reference the registry knows, so a new kind is a rewrite here too
    for reference in Reference::ALL {
        match reference {
            Reference::Link => {
                let _linking = lap("plan: links");
                keep_links(
                    root,
                    &mut texts,
                    &schemas,
                    &Change {
                        moves: &moves,
                        pages: &pages,
                        title: title.map(|title| (from.to_string(), title.text.to_string())),
                        aliases: None,
                        is_copy,
                    },
                )?;
            }
            // Found and rewritten with the links, a relation's link naming a row of its database first
            Reference::Relation => {}
            Reference::RelativePath => {
                for (before, after) in &pages {
                    texts.edit(before, |text| {
                        return images::follow(text, before, after, &moved_to, &exists).map_err(
                            |refusal| {
                                KiokuError::invalid(format_words::refusal(refusal, stem_of(before)))
                            },
                        );
                    })?;
                }
            }
            Reference::DatabaseName => {
                let _naming = lap("plan: database names");
                rewrite_database_names(root, &mut texts, &moves, &schemas, false)?;
            }
            Reference::ViewBlockDatabase => {
                let _naming = lap("plan: view blocks' databases");
                rewrite_database_names(root, &mut texts, &moves, &schemas, true)?;
            }
            Reference::RowOrder => {
                if !is_copy {
                    rewrite_row_orders(root, &mut texts, from, to, &schemas)?;
                }
            }
            Reference::PageOrder => rewrite_orders(root, &mut texts, &moves)?,
            Reference::Favorite => rewrite_favorites(&mut texts, &moves)?,
            Reference::TemplateName => rewrite_template_settings(&mut texts, from, to)?,
        }
    }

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
    // In one write of many files, since a page with many backlinks rewrites hundreds of pages
    let texts: Vec<(&str, &[u8])> = plan
        .rewrites
        .iter()
        .map(|rewrite| (rewrite.path.as_str(), rewrite.text.as_bytes()))
        .collect();
    let (written, result) = match files::write_many(root, &texts) {
        Ok(()) => (plan.rewrites.len(), Ok(())),
        Err((renamed, error)) => (renamed, Err(error)),
    };
    for rewrite in &plan.rewrites[..written] {
        done.push(Step::Wrote {
            path: &rewrite.path,
            before: &rewrite.before,
        });
    }
    return result;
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

// MARK: - Moves

/// The page or folder and its companion
fn moves(root: &Path, from: &str, to: &str) -> Result<Vec<(String, String)>, KiokuError> {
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
                    format!("{}'s folder of subpages and images", stem_of(from))
                } else {
                    format!("The page {}", name_of(&companion))
                };
                return Err(KiokuError::invalid(format!(
                    "{what} can't move with it, since {next} is already there. Choose another name."
                )));
            }
            moves.push((companion, next));
        }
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
        return self.now(path);
    }

    /// Reads the files of `paths` not read yet, on several threads, for `get` and `now`
    fn read_all(&mut self, paths: &[&str]) {
        let unread: Vec<&str> = paths
            .iter()
            .copied()
            .filter(|path| !self.texts.contains_key(*path))
            .collect();
        let root = self.root;
        let read = parallel::map(&unread, |path| files::read(root, path).ok(), |_| None);
        for (path, text) in unread.into_iter().zip(read) {
            if let Some(text) = text {
                self.texts.insert(path.to_string(), (text.clone(), text));
            }
        }
    }

    /// The file's text as the changes so far left it, when it was read
    fn now(&self, path: &str) -> Option<&str> {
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

/// What a change does to the pages links name, for `keep_links`
pub struct Change<'a> {
    /// What moves as a whole, from and to
    pub moves: &'a [(String, String)],
    /// Every page below the moves, from and to
    pub pages: &'a [(String, String)],
    /// A page or database whose title changes, by its path before the moves, and its new title
    pub title: Option<(String, String)>,
    /// A page whose `aliases:` change, and its aliases after
    pub aliases: Option<(String, Vec<String>)>,
    /// The moves make copies, so what they copy stays where it is
    pub is_copy: bool,
}

/// Keeps the links to what changes naming it, as the workspace format's "Links and paths" says: a link that named a
/// page or database the change moves or retitles, or that a moved page holds, and would name another one or none
/// after it, is rewritten by its full path (`target_for`), keeping its `#heading` and `|label`. A link that still
/// names its page stays as written, and so does one that named nothing or more than one page. A link to a page the
/// change leaves alone stays as written too, even where the change makes it name another page or more than one: a
/// writer writes full paths, which a new name can't take over.
fn keep_links(
    root: &Path,
    texts: &mut Texts,
    schemas: &Schemas,
    change: &Change,
) -> Result<(), KiokuError> {
    let finding = lap("plan: links: found");
    let rewrites = links_to_keep(root, schemas, change)?;
    drop(finding);
    let _rewriting = lap("plan: links: rewritten");
    // Read and rewritten on several threads, since a page with many backlinks rewrites hundreds of pages
    let rewrites: Vec<(String, HashMap<String, String>)> = rewrites.into_iter().collect();
    let sources: Vec<&str> = rewrites.iter().map(|(source, _)| source.as_str()).collect();
    texts.read_all(&sources);
    let inputs: Vec<(&str, &str, &HashMap<String, String>)> = rewrites
        .iter()
        .filter_map(|(source, targets)| Some((source.as_str(), texts.now(source)?, targets)))
        .collect();
    // `None` for a page whose thread failed, which refuses the change rather than leave its links behind
    let rewritten = parallel::map(
        &inputs,
        |(source, text, targets)| {
            Some(links::rewrite_in(source, text, |target| {
                targets.get(&fold(target)).cloned()
            }))
        },
        |_| None,
    );
    let mut changed = Vec::new();
    for ((source, _, _), text) in inputs.iter().zip(rewritten) {
        let text =
            text.ok_or_else(|| KiokuError::from(format!("Can't rewrite the links in {source}")))?;
        if let Some(text) = text {
            changed.push((source.to_string(), text));
        }
    }
    for (source, text) in changed {
        texts.edit(&source, |_| Ok(Some(text)))?;
    }
    return Ok(());
}

/// The links `keep_links` rewrites: by the file they are in, before the change, each target as names compare with
/// the target it gets
pub fn links_to_keep(
    root: &Path,
    schemas: &Schemas,
    change: &Change,
) -> Result<BTreeMap<String, HashMap<String, String>>, String> {
    let moved_databases: Vec<(String, String)> = schemas
        .folders()
        .into_iter()
        .filter_map(|folder| Some((new_path(change.moves, &folder)?, folder)))
        .map(|(to, from)| (from, to))
        .collect();
    let is_unchanged =
        change.pages.is_empty() && change.title.is_none() && change.aliases.is_none();
    if is_unchanged && moved_databases.is_empty() {
        return Ok(BTreeMap::new());
    }
    let refreshing = lap("plan: links: index refresh");
    return index::with_rescanned_index(root, |conn| {
        drop(refreshing);
        let base = IndexPages::new(conn, schemas);
        // A link names a page or database by its title's words
        let new_title = change
            .title
            .as_ref()
            .map(|(path, title)| (path, index::title_words(conn, path, title)));
        let mut entries: Vec<(String, String)> = change.pages.to_vec();
        let retitled = change.title.as_ref().filter(|(path, _)| is_page(path));
        for page in retitled
            .map(|(page, _)| page)
            .into_iter()
            .chain(change.aliases.as_ref().map(|(page, _)| page))
        {
            if !entries.iter().any(|(from, _)| from == page) {
                entries.push((page.clone(), page.clone()));
            }
        }
        // The names, titles and aliases a link to what changes may use, before and after
        let (mut names, mut keys) = (Vec::new(), Vec::new());
        let mut removed = HashSet::new();
        let mut added = Vec::new();
        for (from, to) in &entries {
            let (title, aliases) = index::title_and_aliases(conn, from)?
                .unwrap_or_else(|| (stem_of(from).to_string(), Vec::new()));
            // A page without `title:` takes its title from its file name, which the move may change
            let is_from_name = files::read(root, from)
                .is_ok_and(|text| title::read(from, &text).source == Source::FileName);
            let title_after = match &new_title {
                Some((page, title)) if *page == from => title.clone(),
                _ if is_from_name => stem_of(to).to_string(),
                _ => title.clone(),
            };
            let aliases_after = match &change.aliases {
                Some((page, aliases)) if page == from => aliases.clone(),
                _ => aliases.clone(),
            };
            names.extend([stem_of(from).to_string(), stem_of(to).to_string()]);
            keys.extend([title, title_after.clone()]);
            keys.extend(aliases.iter().chain(&aliases_after).cloned());
            if !change.is_copy {
                removed.insert(from.clone());
            }
            added.push(LinkedPage {
                path: to.clone(),
                title: title_after,
                aliases: aliases_after,
            });
        }
        let mut database_titles = Vec::new();
        for (from, to) in &moved_databases {
            names.extend([name_of(from).to_string(), name_of(to).to_string()]);
            keys.extend([from.clone(), to.clone()]);
            if let Some(schema) = schemas.get(from) {
                keys.push(index::title_words(conn, from, &schema.written_title));
            }
        }
        if let Some((folder, title)) = new_title.as_ref().filter(|(path, _)| !is_page(path)) {
            let after = new_path(change.moves, folder).unwrap_or_else(|| folder.to_string());
            names.push(name_of(folder).to_string());
            keys.extend([folder.to_string(), title.clone()]);
            if let Some(schema) = schemas.get(folder) {
                keys.push(index::title_words(conn, folder, &schema.written_title));
            }
            database_titles.push((after, title.clone()));
        }
        // A copy leaves what it copies, so links outside it name what they named
        let moves = if change.is_copy {
            Vec::new()
        } else {
            change.moves.to_vec()
        };
        let after = PagesAfterOp {
            base: &base,
            removed,
            added,
            moves,
            database_titles,
        };
        // What the change moves or retitles, before it: only links naming these, and the moved pages' own, follow
        let mut changed: HashSet<String> = entries.iter().map(|(from, _)| from.clone()).collect();
        changed.extend(moved_databases.iter().map(|(from, _)| from.clone()));
        if let Some((folder, _)) = change.title.as_ref().filter(|(path, _)| !is_page(path)) {
            changed.insert(folder.clone());
        }
        let moved: HashSet<&String> = change
            .pages
            .iter()
            .chain(&moved_databases)
            .map(|(from, _)| from)
            .collect();
        let mut candidates = index::links_to(conn, &names, &keys)?;
        // The moved pages' own links, which may name a row of their database by its file name
        for (from, _) in change.pages {
            for (property, target) in index::links_in(conn, from)? {
                candidates.push((from.clone(), property, target));
            }
        }
        for (folder, target) in schemas.title_links() {
            candidates.push((folder.to_string(), None, target));
        }
        let mut rewrites: BTreeMap<String, HashMap<String, String>> = BTreeMap::new();
        for (source, property, target) in candidates {
            // A copy changes only its own texts
            if change.is_copy && !change.pages.iter().any(|(from, _)| *from == source) {
                continue;
            }
            let related = relation_database(schemas, &source, property.as_deref());
            // A link to a page or to a database, which moves as its folder does
            let named = match resolve_in(&base, &source, related.as_deref(), &target) {
                Resolved::Page(path) | Resolved::Database(path) => path,
                _ => continue,
            };
            if !changed.contains(&named) && !moved.contains(&source) {
                continue;
            }
            let expected = new_path(change.moves, &named).unwrap_or(named);
            let source_after = new_path(change.moves, &source).unwrap_or_else(|| source.clone());
            let related_after = related
                .as_deref()
                .map(|folder| new_path(change.moves, folder).unwrap_or_else(|| folder.to_string()));
            let still = resolve_in(&after, &source_after, related_after.as_deref(), &target);
            if matches!(&still, Resolved::Page(path) | Resolved::Database(path) if *path == expected)
            {
                continue;
            }
            let form = target_for(&expected);
            let file = if is_page(&source) {
                source
            } else {
                database_file(&source)
            };
            rewrites
                .entry(file)
                .or_default()
                .insert(fold(&target), form);
        }
        return base.checked(rewrites);
    });
}

/// The database a relation property of the row at `source` relates to, `None` for a link in text or in another
/// property
fn relation_database(schemas: &Schemas, source: &str, property: Option<&str>) -> Option<String> {
    let property = schemas.get(parent(source))?.property(property?)?;
    return match &property.kind {
        Kind::Relation { database, .. } => Some(database.clone()),
        _ => None,
    };
}

/// What `target`, written at `source`, names: in a relation to the database at `related`, a row of that database
/// first, as `database::compute` reads a relation, else any page; both by `kioku_format::links`
fn resolve_in(pages: &impl Pages, source: &str, related: Option<&str>, target: &str) -> Resolved {
    if let Some(folder) = related {
        if let Some(row) = resolve_row(&RowsIn { pages, folder }, target) {
            return Resolved::Page(row);
        }
    }
    return resolve(pages, source, target);
}

/// The rows of the database at `folder` among `pages`, by their paths
struct RowsIn<'a, P: Pages> {
    pages: &'a P,
    folder: &'a str,
}

impl<P: Pages> Rows for RowsIn<'_, P> {
    type Row = String;

    fn named(&self, name: &str) -> Vec<String> {
        let mut rows = self.pages.named(name);
        rows.retain(|path| parent(path) == self.folder);
        return rows;
    }

    fn path<'a>(&'a self, row: &'a String) -> &'a str {
        return row;
    }

    fn titled(&self, title: &str) -> Option<String> {
        let mut rows = self.pages.titled(title);
        rows.retain(|path| parent(path) == self.folder);
        rows.sort();
        return rows.into_iter().next();
    }
}

/// Points `database:` at the databases that moved, by their folder's path, as writers name a database: in the
/// `database.yaml` files, or with `in_view_blocks` in ` ```kioku.view ` blocks. A value that still names its database
/// stays as written.
fn rewrite_database_names(
    root: &Path,
    texts: &mut Texts,
    moves: &[(String, String)],
    schemas: &Schemas,
    in_view_blocks: bool,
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
        return Some(target.clone());
    };
    if !in_view_blocks {
        for folder in &old {
            texts.edit(&database_file(folder), |text| {
                return Ok(links::rewrite_database_keys(text, &rename));
            })?;
        }
        return Ok(());
    }
    // Only the pages whose views the index finds naming a moved database are read, not every page of the workspace
    let folders: Vec<String> = moved.keys().cloned().collect();
    let pages = index::with_rescanned_index(root, |conn| {
        return index::pages_viewing(conn, &folders);
    })?;
    for page in pages {
        texts.edit(&page, |text| {
            return Ok(links::rewrite_view_databases(text, &rename));
        })?;
    }
    return Ok(());
}

/// A database folder by its path, or by its folder's name when only one database has it, as `Schemas::find_folder`
/// reads `database:`
fn find_folder(folders: &[String], name: &str) -> Option<String> {
    let name = name.trim_matches('/');
    if let Some(folder) = folders.iter().find(|folder| fold(folder) == fold(name)) {
        return Some(folder.clone());
    }
    let mut matches = folders
        .iter()
        .filter(|folder| fold(name_of(folder)) == fold(name));
    let first = matches.next()?;
    return matches.next().is_none().then(|| first.clone());
}

/// A template renamed in its database's `_templates/` stays its database's default and keeps repeating
fn rewrite_template_settings(texts: &mut Texts, from: &str, to: &str) -> Result<(), KiokuError> {
    let Some(database) = template_database(from) else {
        return Ok(());
    };
    let (old_name, new_name) = (stem_of(from), stem_of(to));
    if parent(from) != parent(to) || old_name == new_name {
        return Ok(());
    }
    return texts.edit(&database_file(database), |text| {
        return Ok(links::rewrite_template_names(text, old_name, new_name));
    });
}

/// A row whose file is renamed in its database keeps its place in the orders of rows that name it: its database's
/// views' and view blocks'
fn rewrite_row_orders(
    root: &Path,
    texts: &mut Texts,
    from: &str,
    to: &str,
    schemas: &Schemas,
) -> Result<(), KiokuError> {
    let database = parent(from);
    let (before, after) = (stem_of(from), stem_of(to));
    let is_renamed = is_page(from) && parent(to) == database && before != after;
    if !is_renamed || schemas.get(database).is_none() {
        return Ok(());
    }
    texts.edit(&database_file(database), |text| {
        return Ok(row_rename::in_file(text, before, after));
    })?;
    let pages = index::with_rescanned_index(root, |conn| {
        return index::pages_viewing(conn, &[database.to_string()]);
    })?;
    for page in pages {
        texts.edit(&page, |text| {
            return Ok(view_blocks::rename_row(
                text, schemas, database, before, after,
            ));
        })?;
    }
    return Ok(());
}

/// Favorites follow what moved, also those inside a moved folder. `favorites:` changes only in the lines of the
/// moved entries, through the frontmatter writer, which keeps the file's comments, order and quotes.
fn rewrite_favorites(texts: &mut Texts, moves: &[(String, String)]) -> Result<(), KiokuError> {
    return texts.edit(SETTINGS_FILE, |text| {
        let Ok(list) = settings::favorites(text) else {
            return Ok(None);
        };
        // A favorite names a page without `.md`, or a database's folder
        let new_name = |name: &str| {
            let page = new_path(moves, &format!("{name}.md"));
            return page
                .map(|path| strip_md(&path).to_string())
                .or_else(|| new_path(moves, name));
        };
        let next: Vec<Value> = list
            .iter()
            .map(|item| match item.as_str().and_then(new_name) {
                Some(name) => Value::String(name),
                None => item.clone(),
            })
            .collect();
        if next == list {
            return Ok(None);
        }
        let written = settings::with_favorites(text, &next).map_err(|_| {
            return KiokuError::invalid(
                "The favorites in kioku.yaml can't follow the rename, since the file's YAML can't be changed line by line. Fix kioku.yaml first.",
            );
        })?;
        return Ok(Some(written));
    });
}

/// A page or folder renamed in its parent keeps its place in the parent's `order:`, and one that moves to another
/// parent leaves the old one's list, which goes once what is left is the order by title; the new parent lists it
/// after its listed pages until it is dragged. A list that can't be changed line by line stays as it is, since a
/// stale name is only skipped.
fn rewrite_orders(
    root: &Path,
    texts: &mut Texts,
    moves: &[(String, String)],
) -> Result<(), KiokuError> {
    for (from, to) in moves {
        let Some(holder) = order::holder(root, parent(from)) else {
            continue;
        };
        let (old, new) = (stem_of(from).to_string(), stem_of(to).to_string());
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
    use crate::modules::agents::tools::{self, MovePageArgs};
    use crate::modules::changes::agent_edits;
    use crate::modules::files::trust;
    use crate::modules::history::commands::make_version;
    use crate::modules::pages::commands::{
        create_page, move_path, place_path, rename_path, restore_text, retitle_page,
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
                    "format: 1\n# pinned\nfavorites:\n  - Trips/Lisbon # first\n  - \"Trips/Lisbon/Day 1\"\n  - Plans\n",
                ),
            ],
        );
    }

    #[test]
    fn a_rename_rewrites_a_link_written_just_before_the_watcher_names_it() {
        let (dir, root) = workspace();
        let path = std::path::Path::new(&root);
        // A watcher follows the workspace, and the index has what it named so far
        crate::modules::files::fresh::watch_started(path);
        crate::modules::index::with_index(path, |conn| {
            return crate::modules::index::refresh(conn, path, None);
        })
        .unwrap();
        // An agent links the page, and the watcher names the file only later
        std::fs::write(dir.path().join("Notes.md"), "See [[Health]].\n").unwrap();

        let relocated = rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Wellbeing.md".into(),
        )
        .unwrap();

        assert_eq!(read(&dir, "Notes.md"), "See [[Pillars/Wellbeing]].\n");
        assert!(relocated.rewritten.contains(&"Notes.md".to_string()));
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
            "Off to [[Trips/Porto]], day [[Trips/Porto/Day 1|one]].\n"
        );
        assert_eq!(
            read(&dir, "kioku.yaml"),
            "format: 1\n# pinned\nfavorites:\n  - Trips/Porto # first\n  - \"Trips/Porto/Day 1\"\n  - Plans\n"
        );
        assert_eq!(relocated.rewritten, ["Plans.md", "kioku.yaml"]);
        assert_eq!(origin_of(&root, "kioku.yaml"), Some(trust::Origin::You));
        assert_eq!(
            origin_of(&root, "Trips/Porto/Day 1.md"),
            Some(trust::Origin::You)
        );
    }

    #[test]
    fn a_renamed_row_keeps_its_place_in_the_orders_it_was_dragged_into() {
        let (dir, root) = workspace();
        let films = |row: &str, file: &str| {
            format!("views:\n  - name: All\n    order: [{row}, alien, {file}]\n  - name: Board\n    type: board\n    order:\n      - {row}\n")
        };
        let week = |row: &str| {
            format!("Dune tonight\n\n```kioku.view@1\nviews:\n  - database: Films\n    order: [{row}]\n  - database: Books\n    order: [dune]\n```\n")
        };
        saved(
            &root,
            &[
                ("Films/database.yaml", &films("dune", "Heat")),
                ("Films/dune.md", "---\ntitle: Dune\n---\n"),
                ("Films/heat.md", ""),
                ("Films/alien.md", "---\ntitle: Alien\n---\n"),
                ("Books/database.yaml", "views:\n  - name: All\n"),
                ("Week.md", &week("dune")),
            ],
        );
        let retitle = |path: &str, title: &str| {
            return retitle_page(root.clone(), path.into(), title.into(), None).unwrap();
        };

        let relocated = retitle("Films/dune.md", "Dune two");
        assert_eq!(read(&dir, "Films/database.yaml"), films("dune-two", "Heat"));
        // A view block of another database stays, also where it names a row's file of the same name
        assert_eq!(read(&dir, "Week.md"), week("dune-two"));
        assert_eq!(relocated.rewritten, ["Films/database.yaml", "Week.md"]);

        // Back, as ⌘Z renames it
        retitle(&relocated.path, "Dune");
        assert_eq!(read(&dir, "Films/database.yaml"), films("dune", "Heat"));
        assert_eq!(read(&dir, "Week.md"), week("dune"));

        // A row titled by its file's name, also where the order says it in other case
        rename_path(root.clone(), "Films/heat.md".into(), "Films/cold.md".into()).unwrap();
        assert_eq!(read(&dir, "Films/database.yaml"), films("dune", "cold"));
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
        assert_eq!(placed.unwrap().path, "Trips/Porto-2.md");
        assert_eq!(
            read(&dir, "Trips.md"),
            "---\nicon: \"🌍\"\norder:\n  - Porto\n  - Porto-2\n---\nAll trips\n"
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
        assert_eq!(read(&dir, "kioku.yaml"), "format: 1\norder:\n  - Trips\n");
        assert_eq!(
            crate::modules::pages::order::all(dir.path())
                .get("Trips")
                .cloned(),
            Some(vec!["Porto".into(), "Porto-2".into()])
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
            None,
        )
        .unwrap()
        .answer
        .path;
        assert_eq!(
            read(&dir, "Trips.md"),
            "---\norder:\n  - Lisbon\n  - Porto\n  - untitled\n---\nAll trips\n"
        );

        // Its title renames the file and the entry, so it stays last rather than sorting by title
        retitle_page(root.clone(), made, "Algarve".into(), None).unwrap();
        assert_eq!(
            read(&dir, "Trips.md"),
            "---\norder:\n  - Lisbon\n  - Porto\n  - algarve\n---\nAll trips\n"
        );

        // The next one adds one line, at the top level in kioku.yaml
        create_page(
            root.clone(),
            "Trips".into(),
            "Faro".into(),
            String::new(),
            shown(&["Lisbon", "Porto", "algarve"]),
            None,
        )
        .unwrap();
        assert!(read(&dir, "Trips.md").contains("  - algarve\n  - faro\n---"));
        create_page(
            root.clone(),
            String::new(),
            "Ideas".into(),
            String::new(),
            shown(&["Notes", "Trips"]),
            None,
        )
        .unwrap();
        assert_eq!(
            read(&dir, "kioku.yaml"),
            "format: 1\norder:\n  - Notes\n  - Trips\n  - ideas\n"
        );

        // A plain folder has nowhere to keep an order, so its pages list by title
        create_page(
            root.clone(),
            "Notes".into(),
            "Another".into(),
            String::new(),
            shown(&["Idea"]),
            None,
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
                ("Goals/_templates/Weekly.md", "---\nTerm: Short\n---\n"),
            ],
        );

        rename_path(
            root.clone(),
            "Goals/_templates/Weekly.md".into(),
            "Goals/_templates/Week ahead.md".into(),
        )
        .unwrap();

        assert_eq!(
            read(&dir, "Goals/database.yaml"),
            schema.replace("Weekly", "Week ahead")
        );
        assert!(exists(&dir, "Goals/_templates/Week ahead.md"));
    }

    #[test]
    fn a_database_folder_rename_carries_its_page_and_templates() {
        let (dir, root) = workspace();
        saved(
            &root,
            &[
                ("Pillars.md", "All the areas\n"),
                ("Pillars/_templates/Area.md", "---\nicon: 🧭\n---\n"),
                ("kioku.yaml", "favorites:\n  - Pillars\n"),
            ],
        );

        let relocated = rename_path(root.clone(), "Pillars".into(), "Areas".into()).unwrap();

        let moved: Vec<&str> = relocated.moves.iter().map(|m| m.to.as_str()).collect();
        assert_eq!(moved, ["Areas", "Areas.md"]);
        assert_eq!(read(&dir, "Areas.md"), "All the areas\n");
        assert!(exists(&dir, "Areas/Health.md"));
        assert!(exists(&dir, "Areas/_templates/Area.md"));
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
            &[("Pillars.md", "Areas\n"), ("Areas.md", "Someone else's\n")],
        );
        let journal = read(&dir, "Journal.md");
        let goals = read(&dir, "Goals/database.yaml");

        // The database's page can't move where another page of that name is
        let refused = rename_path(root.clone(), "Pillars".into(), "Areas".into()).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert!(refused.message.contains("Areas.md"), "{}", refused.message);
        assert!(exists(&dir, "Pillars/Health.md") && !exists(&dir, "Areas"));
        assert_eq!(read(&dir, "Journal.md"), journal);
        assert_eq!(read(&dir, "Goals/database.yaml"), goals);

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

        let answer = tools::move_page(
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

        // The name is taken there, so it gets `-2`, and its folder too
        assert!(
            answer.starts_with(
                "Moved to Archive/Lisbon-2.md. With it moved Trips/Lisbon to Archive/Lisbon-2."
            ),
            "{answer}"
        );
        assert_eq!(read(&dir, "Archive/Lisbon-2/beach day.png"), "png");
        let page = read(&dir, "Archive/Lisbon-2.md");
        assert!(
            page.starts_with("---\nicon: Lisbon-2/icon.png\n---\n![Beach](Lisbon-2/beach%20day.png) and [the map](../Maps/city.pdf)\n"),
            "{page}"
        );
        // Two pages were named Lisbon, so a link by that name alone named neither and stays as written
        assert_eq!(
            read(&dir, "Plans.md"),
            "Off to [[Lisbon]], day [[Archive/Lisbon-2/Day 1|one]].\n"
        );
        let credited = agent_edits::attributed_paths(dir.path()).unwrap();
        for path in [
            "Trips/Lisbon.md",
            "Archive/Lisbon-2.md",
            "Archive/Lisbon-2/Day 1.md",
            "Plans.md",
            "kioku.yaml",
        ] {
            assert!(credited.contains(path), "{path}");
        }
    }

    /// The order links resolve in is `kioku_format::links`'; this reads the pages it resolves among from the disk
    #[test]
    fn links_resolve_among_the_pages_on_disk() {
        let (dir, root) = workspace();
        saved(&root, &[("Archive/Health.md", "Old notes\n")]);
        let resolve = |from: &str, link: &str| {
            return resolve_links(dir.path(), from, &[link.to_string()])
                .unwrap()
                .remove(0);
        };
        let page = |path: &str| LinkTarget::Page {
            path: path.to_string(),
        };

        // Two pages are called Health
        assert_eq!(
            resolve("Journal.md", "Health#Sleep|my health"),
            LinkTarget::Ambiguous {
                paths: vec!["Archive/Health.md".into(), "Pillars/Health.md".into()]
            }
        );
        assert_eq!(
            resolve("Journal.md", "Archive/Health"),
            page("Archive/Health.md")
        );
        assert_eq!(
            resolve("Journal.md", "Nowhere"),
            LinkTarget::Missing {
                target: "Nowhere".into()
            }
        );

        // Picking one writes the link by its full path, keeping its heading and label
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
    fn a_new_title_renames_the_file_to_its_slug_and_keeps_every_link() {
        let (dir, root) = workspace();
        make_version(root.clone(), Some("Start".into())).unwrap();

        // Pillars/Health.md has no `title:`, so its title is its file name until it changes
        let relocated = retitle_page(
            root.clone(),
            "Pillars/Health.md".into(),
            "Body & Mind".into(),
            None,
        )
        .unwrap();
        assert_eq!(relocated.path, "Pillars/body-mind.md");
        assert_eq!(
            read(&dir, "Pillars/body-mind.md"),
            "---\ntitle: Body & Mind\n---\nBody and mind\n"
        );
        assert_eq!(
            read(&dir, "Journal.md"),
            "Felt good, see [[Pillars/body-mind|my health]] and [[Pillars/body-mind]].\n"
        );
        assert_eq!(
            read(&dir, "Goals/Squat.md"),
            "---\nPillar: \"[[Pillars/body-mind]]\"\nTerm: Short\n---\nFor [[Pillars/body-mind#Strength]].\n"
        );
        // The rewritten files are the app's own edits, not changes waiting for review
        let outside: Vec<String> = crate::modules::changes::commands::changes(root.clone())
            .unwrap()
            .into_iter()
            .filter(|c| c.agents.iter().any(|a| a.outside))
            .map(|c| c.change.path)
            .collect();
        assert!(outside.is_empty(), "{outside:?}");

        // A title whose slug is the page's own name changes only `title:`, and links by name stay
        let same = retitle_page(
            root.clone(),
            relocated.path.clone(),
            "Body & mind".into(),
            None,
        )
        .unwrap();
        assert_eq!(same.path, "Pillars/body-mind.md");
        assert!(same.moves.is_empty());
        assert!(read(&dir, "Pillars/body-mind.md").starts_with("---\ntitle: Body & mind\n"));
        assert!(read(&dir, "Journal.md").contains("[[Pillars/body-mind]]"));

        // The same title again changes nothing
        let again =
            retitle_page(root.clone(), same.answer.path, "Body & mind".into(), None).unwrap();
        assert!(again.moves.is_empty() && again.rewritten.is_empty());

        // A file renamed outside Kioku keeps its name until its title next changes
        std::fs::rename(
            dir.path().join("Pillars/body-mind.md"),
            dir.path().join("Pillars/Wellbeing notes.md"),
        )
        .unwrap();
        let kept = retitle_page(
            root.clone(),
            "Pillars/Wellbeing notes.md".into(),
            "Body & mind".into(),
            None,
        )
        .unwrap();
        assert_eq!(kept.path, "Pillars/Wellbeing notes.md");
    }

    #[test]
    fn a_retitle_that_saw_an_older_title_leaves_a_later_one() {
        let (dir, root) = workspace();
        std::fs::write(
            dir.path().join("lisbon.md"),
            "---\ntitle: Lisbon\n---\nTrams.\n",
        )
        .unwrap();
        let porto = retitle_page(root.clone(), "lisbon.md".into(), "Porto".into(), None)
            .unwrap()
            .answer
            .path;
        // An agent gives it another title, keeping its file's name
        let agents = read(&dir, &porto).replace("title: Porto", "title: Porto and Faro");
        std::fs::write(dir.path().join(&porto), &agents).unwrap();

        // An undo of the rename, which saw the title it wrote
        let error = retitle_page(
            root.clone(),
            porto.clone(),
            "Lisbon".into(),
            Some("Porto".into()),
        )
        .unwrap_err();

        assert_eq!(error.kind, ErrorKind::ChangedSinceRead);
        assert_eq!(read(&dir, &porto), agents);
        retitle_page(root, porto, "Lisbon".into(), Some("Porto and Faro".into())).unwrap();
        assert!(read(&dir, "lisbon.md").contains("title: Lisbon"));
    }

    #[test]
    fn a_version_from_before_a_rename_comes_back_with_its_name_and_its_folder() {
        let (dir, root) = workspace();
        let before = "---\ntitle: Lisbon\n---\n![Beach](lisbon/beach.png)\n\nTrams.\n";
        std::fs::write(dir.path().join("lisbon.md"), before).unwrap();
        std::fs::create_dir(dir.path().join("lisbon")).unwrap();
        std::fs::write(dir.path().join("lisbon/beach.png"), "png").unwrap();
        std::fs::write(dir.path().join("Plans.md"), "Off to [[lisbon]].\n").unwrap();
        make_version(root.clone(), Some("Start".into())).unwrap();
        retitle_page(root.clone(), "lisbon.md".into(), "Porto".into(), None).unwrap();
        let now = read(&dir, "porto.md");

        let restored =
            restore_text(root.clone(), "porto.md".into(), before.into(), now.clone()).unwrap();

        assert_eq!(restored.path, "lisbon.md");
        assert_eq!(read(&dir, "lisbon.md"), before);
        assert!(exists(&dir, "lisbon/beach.png") && !exists(&dir, "porto"));
        assert_eq!(read(&dir, "Plans.md"), "Off to [[lisbon]].\n");

        // Its undo, the text of before the restore, renames it again
        let undone = restore_text(root, "lisbon.md".into(), now.clone(), before.into()).unwrap();
        assert_eq!(undone.path, "porto.md");
        assert_eq!(read(&dir, "porto.md"), now);
        assert!(exists(&dir, "porto/beach.png"));
        assert_eq!(read(&dir, "Plans.md"), "Off to [[porto]].\n");
    }

    #[test]
    fn an_agents_new_title_in_the_text_or_the_properties_renames_the_page_as_the_title_field_does()
    {
        use crate::modules::agents::tools::EditPageArgs;
        use crate::modules::changes::agent_edits::disk_blob;
        let (dir, root) = workspace();
        make_version(root.clone(), Some("Start".into())).unwrap();

        // Through the whole text: `title:` written with another change of the body
        let base = disk_blob(dir.path(), "Pillars/Health.md").unwrap().unwrap();
        let answer = tools::edit_page(
            dir.path(),
            &agent("s1"),
            EditPageArgs {
                path: "Pillars/Health.md".into(),
                base_id: base,
                edits: None,
                allow_removing: None,
                text: Some("---\ntitle: Fitness\n---\nBody, mind and sleep\n".into()),
                properties: None,
                reason: "A clearer title".into(),
                summary: None,
            },
        )
        .unwrap();
        assert!(
            answer.contains("renamed it to Pillars/fitness.md"),
            "{answer}"
        );
        assert!(!exists(&dir, "Pillars/Health.md"));
        assert_eq!(
            read(&dir, "Pillars/fitness.md"),
            "---\ntitle: Fitness\n---\nBody, mind and sleep\n"
        );
        assert_eq!(
            read(&dir, "Journal.md"),
            "Felt good, see [[Pillars/fitness|my health]] and [[Pillars/fitness]].\n"
        );

        // Through the properties alone, with another property set beside it
        let base = disk_blob(dir.path(), "Pillars/fitness.md")
            .unwrap()
            .unwrap();
        let mut properties = serde_json::Map::new();
        properties.insert("title".into(), serde_json::json!("Movement"));
        properties.insert("Focus".into(), serde_json::json!("Daily"));
        tools::edit_page(
            dir.path(),
            &agent("s1"),
            EditPageArgs {
                path: "Pillars/fitness.md".into(),
                base_id: base,
                edits: None,
                allow_removing: None,
                text: None,
                properties: Some(properties),
                reason: "Broader".into(),
                summary: None,
            },
        )
        .unwrap();
        assert_eq!(
            read(&dir, "Pillars/movement.md"),
            "---\ntitle: Movement\nFocus: Daily\n---\nBody, mind and sleep\n"
        );
        assert!(read(&dir, "Goals/Squat.md").contains("Pillar: \"[[Pillars/movement]]\""));
        let credited = agent_edits::attributed_paths(dir.path()).unwrap();
        assert!(credited.contains("Pillars/movement.md") && credited.contains("Journal.md"));
    }

    #[test]
    fn an_empty_title_names_a_page_untitled_beside_another() {
        let (dir, root) = workspace();
        let first = create_page(root.clone(), "".into(), "".into(), "".into(), None, None)
            .unwrap()
            .answer
            .path;
        let second = create_page(
            root.clone(),
            "".into(),
            "".into(),
            "One\n".into(),
            None,
            None,
        )
        .unwrap()
        .answer
        .path;
        assert_eq!(
            (first.as_str(), second.as_str()),
            ("untitled.md", "untitled-2.md")
        );
        assert_eq!(read(&dir, "untitled.md"), "---\ntitle: \"\"\n---\n");
        assert_eq!(read(&dir, "untitled-2.md"), "---\ntitle: \"\"\n---\nOne\n");
        // Titled, it takes its slug, and untitled again it takes the first free untitled name
        let titled = retitle_page(root.clone(), second, "Plan".into(), None).unwrap();
        assert_eq!(titled.path, "plan.md");
        assert_eq!(read(&dir, "plan.md"), "---\ntitle: Plan\n---\nOne\n");
        let untitled = retitle_page(root.clone(), titled.answer.path, "".into(), None).unwrap();
        assert_eq!(untitled.path, "untitled-2.md");
    }

    #[test]
    fn a_link_to_a_page_a_change_leaves_alone_stays_as_written() {
        let (dir, root) = workspace();
        saved(
            &root,
            &[
                (
                    "Ideas/garden-plan.md",
                    "---\ntitle: Garden plan\n---\nBeds\n",
                ),
                ("Notes.md", "See [[Garden plan]] and [[ideas]].\n"),
                ("Allotment.md", "---\ntitle: Allotment\n---\nPlot 4\n"),
            ],
        );
        let resolve = |from: &str, link: &str| {
            return resolve_links(dir.path(), from, &[link.to_string()])
                .unwrap()
                .remove(0);
        };
        assert_eq!(
            resolve("Notes.md", "Garden plan"),
            LinkTarget::Page {
                path: "Ideas/garden-plan.md".into()
            }
        );

        // A second page titled Garden plan makes the link by title name two. Kioku writes links by their full path,
        // which no new title takes over, so it leaves another tool's link by title as written
        let made = retitle_page(
            root.clone(),
            "Allotment.md".into(),
            "Garden plan".into(),
            None,
        )
        .unwrap();
        assert_eq!(made.path, "garden-plan.md");
        assert!(made.rewritten.is_empty());
        assert_eq!(
            read(&dir, "Notes.md"),
            "See [[Garden plan]] and [[ideas]].\n"
        );
        assert_eq!(
            resolve("Notes.md", "Garden plan"),
            LinkTarget::Ambiguous {
                paths: vec!["Ideas/garden-plan.md".into(), "garden-plan.md".into()]
            }
        );

        // A link by its page's whole path names that page, whatever another tool titles another
        std::fs::write(
            dir.path().join("Ideas/garden-plan.md"),
            "---\ntitle: Herbs\n---\nBeds\n",
        )
        .unwrap();
        std::fs::write(
            dir.path().join("Herbs.md"),
            "---\ntitle: Garden plan old\n---\n",
        )
        .unwrap();
        assert_eq!(
            resolve("Notes.md", "herbs"),
            LinkTarget::Page {
                path: "Herbs.md".into()
            }
        );
    }

    #[test]
    fn new_aliases_leave_links_to_other_pages_as_written() {
        use crate::modules::pages::commands::{set_properties, PropertyChanges, SeenValues};
        let (dir, root) = workspace();
        saved(
            &root,
            &[
                ("Ideas/allotment.md", "---\ntitle: Plot\n---\nBeds\n"),
                ("Notes.md", "See [[Plot]].\n"),
            ],
        );
        let mut set = serde_json::Map::new();
        set.insert("aliases".into(), serde_json::json!(["Plot", "Wellness"]));
        set_properties(
            root.clone(),
            "Pillars/Health.md".into(),
            PropertyChanges {
                set,
                ..PropertyChanges::default()
            },
            SeenValues::default(),
        )
        .unwrap();
        // The alias makes the link by title name two pages, and it stays as written
        assert_eq!(read(&dir, "Notes.md"), "See [[Plot]].\n");
        let plot = resolve_links(dir.path(), "Notes.md", &["Plot".to_string()]).unwrap();
        assert_eq!(
            plot[0],
            LinkTarget::Ambiguous {
                paths: vec!["Ideas/allotment.md".into(), "Pillars/Health.md".into()]
            }
        );
        // A link by an alias names its page
        let target = resolve_links(dir.path(), "Journal.md", &["wellness".to_string()]).unwrap();
        assert_eq!(
            target[0],
            LinkTarget::Page {
                path: "Pillars/Health.md".into()
            }
        );
    }

    #[test]
    fn a_database_is_a_slug_folder_whose_title_is_in_its_file_and_its_views_follow_it() {
        use crate::modules::pages::commands::create_database;
        let (dir, root) = workspace();
        let made = create_database(root.clone(), "".into(), "Reading list".into(), None)
            .unwrap()
            .answer
            .path;
        assert_eq!(made, "reading-list");
        assert_eq!(
            read(&dir, "reading-list/database.yaml"),
            "title: Reading list\nviews:\n  - name: Table\n    type: table\n"
        );
        std::fs::create_dir_all(dir.path().join("reading-list/_templates")).unwrap();
        saved(
            &root,
            &[
                ("reading-list/_templates/review.md", "---\ntitle: Review\n---\nVerdict:\n"),
                ("reading-list/dune.md", "---\ntitle: Dune\n---\n"),
                (
                    "Home.md",
                    "```kioku.view@1\ndatabase: reading-list\n```\n\nSee [[Reading list]] and [[dune]].\n",
                ),
            ],
        );
        // Its title names it in links too, and its templates are no rows
        let target = resolve_links(dir.path(), "Home.md", &["Reading list".to_string()]).unwrap();
        assert_eq!(
            target[0],
            LinkTarget::Page {
                path: "reading-list".into()
            }
        );

        let relocated = retitle_page(root.clone(), made, "Books".into(), None).unwrap();
        assert_eq!(relocated.path, "books");
        assert!(read(&dir, "books/database.yaml").starts_with("title: Books\n"));
        assert!(exists(&dir, "books/_templates/review.md"));
        assert_eq!(
            read(&dir, "Home.md"),
            "```kioku.view@1\ndatabase: books\n```\n\nSee [[books]] and [[dune]].\n"
        );
    }

    #[test]
    fn a_database_renamed_to_a_number_keeps_its_relations_and_view_blocks() {
        use crate::modules::database::commands::read_database;
        use crate::modules::database::schema::Schemas;
        use crate::modules::database::view_blocks;
        use crate::modules::pages::commands::create_database;
        let (dir, root) = workspace();
        let made = create_database(root.clone(), "".into(), "Year plan".into(), None).unwrap();
        saved(
            &root,
            &[
                (
                    "Goals/database.yaml",
                    "properties:\n  - name: Year\n    type: relation\n    database: year-plan\n  - name: Also\n    type: relation\n    database: 'year-plan'\n",
                ),
                ("Home.md", "```kioku.view@1\ndatabase: year-plan\n```\n"),
            ],
        );

        let relocated = retitle_page(root.clone(), made.answer.path, "2026".into(), None).unwrap();

        // Written plain, `2026` would read as a number; quoted values keep their quotes
        assert_eq!(relocated.path, "2026");
        assert_eq!(
            read(&dir, "Goals/database.yaml"),
            "properties:\n  - name: Year\n    type: relation\n    database: \"2026\"\n  - name: Also\n    type: relation\n    database: '2026'\n"
        );
        let goals = read_database(root.clone(), "Goals".into()).unwrap();
        let folders: Vec<Option<&str>> = goals
            .properties
            .iter()
            .map(|p| p.database_folder.as_deref())
            .collect();
        assert_eq!(folders, [Some("2026"), Some("2026")]);
        let block = "database: \"2026\"\n";
        assert_eq!(
            read(&dir, "Home.md"),
            format!("```kioku.view@1\n{block}```\n")
        );
        let schemas = Schemas::load(dir.path()).unwrap();
        assert_eq!(view_blocks::check(&schemas, block), Ok(()));
    }
}
