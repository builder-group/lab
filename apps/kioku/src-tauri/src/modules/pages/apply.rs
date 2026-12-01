//! The one way Kioku changes a workspace's files: `apply(root, author, ops)`, for the app's commands and the tools of
//! `kioku mcp` alike.
//!
//! Each op runs under the workspace's lock (`environment::workspace::locked`), from its checks to its records:
//!
//! - **Checks.** A file with a change made outside Kioku waiting for review is refused, since recording the write
//!   would make that change the author's. A write made from a base that is no longer the file merges three ways with
//!   what is there, and is refused where both change the same or neighboring lines, so no write overwrites one it
//!   didn't see. `Merge` says how a write takes an overlap. A `database.yaml` or `kioku.yaml` must stay one Kioku
//!   reads, see `check_config`. No op changes a hidden path, see `refuse_hidden`.
//! - **Change.** Write, add, rename or move (as one change with what belongs to it and what points at it, see
//!   `pages::rename`), delete or revert,
//!   or change properties line by line through `kioku_format::frontmatter`: of one page, or a property's or option's name
//!   in every row of a database at once. A rename that fails partway, of a page or across a database, undoes the
//!   steps before it.
//! - **Records.** Every file it changed is recorded as trusted (`files::trust`), so it is no outside change, and for
//!   an agent credited to its session with its reason (`history::agent_edits`). A file is recorded by the bytes the
//!   op wrote, not read back, so another app's write right after it stays an outside change.
//! - **Event.** `FilesChanged` names the files, for the window. Each file is also known to the workspace's watcher
//!   as written, so the watcher doesn't report it as changed outside (`files::watcher::wrote`), but does report
//!   another app's write after it.
//!
//! A workspace whose `kioku.yaml` names a newer format than this build reads is read-only: every op is refused, see
//! `check_workspace_format`.
//!
//! Ops of one call run in order and stop at the first refusal; the ops before it stay applied and recorded. An op that
//! fails after it changed files, such as a delete the disk stopped halfway, is recorded for what it did, so nothing is
//! gone without a way back, see `Failed`.

use crate::common::{format_words, ErrorKind, KiokuError};
use crate::environment::git;
use crate::environment::{events, workspace};
use crate::modules::database::definition::{self, PropertyType};
use crate::modules::database::schema::Schemas;
use crate::modules::files::names::{self as disk_names, free_path, is_database};
use crate::modules::files::{self, trust, watcher, FilesChanged};
use crate::modules::history::agent_edits::{self, Agent};
use crate::modules::pages::favorites::{self, TypeChange};
use crate::modules::pages::links as pages_links;
use crate::modules::pages::{order, rename};
use crate::modules::templates::{self, render};
use crate::modules::trash;
use kioku_format::frontmatter::{self, Refusal};
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::names::{
    self, database_file, database_of, fold, is_database_file, is_page, parent, stem_of, strip_md,
    NameStyle,
};
use kioku_format::title;
use kioku_format::versions::{self, Family, Tag};
use kioku_format::yaml;

use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::path::Path;

/// Who makes a change
#[derive(Debug, Clone)]
pub enum Author {
    /// The person, through the app
    You,
    /// An agent through `kioku mcp`, with what the change does in its words, and the name of its session's work
    Agent {
        agent: Agent,
        reason: String,
        summary: Option<String>,
    },
}

/// One change of the workspace's files. Paths are workspace-relative.
#[derive(Debug, Clone)]
pub enum Op {
    /// New text for a file, made from `base`
    Write {
        path: String,
        text: String,
        base: Base,
        merge: Merge,
    },
    /// A new page in `folder` with `text` and `title:` as its first key, named for `title` (`names::file_name`), with
    /// `-2` added when that name or its folder of subpages is taken there. With `last_among`, the names of the rest
    /// of what is in `folder` as the sidebar shows them, it goes last in the folder's `order:`, as Notion puts a new
    /// page at the end; a folder that keeps no order lists it by title.
    Create {
        folder: String,
        title: String,
        text: String,
        last_among: Option<Vec<String>>,
    },
    /// A new database in `folder`: a folder named for `title` as a page is (`untitled` for none), with `-2` added
    /// when that name or the page of its name is taken there, holding a `database.yaml` with its `title:`, no
    /// property but the title and one table view, as Notion starts a new database. `last_among` puts it last like
    /// `Create`'s.
    CreateDatabase {
        folder: String,
        title: String,
        last_among: Option<Vec<String>>,
    },
    /// A copy of the page or database `path` beside it, named like it with `-2` added, the first free, as Notion's
    /// Duplicate makes one: a page with its folder of subpages and images, a database with every file in its folder,
    /// its views, rows and their files, and its templates. The copy's links, relative paths and `database:` names
    /// that point inside what is copied point at the copy, as a rename would point them (`pages::rename`), and the
    /// files are written as `Restore` writes them, all or nothing. It goes right after the original in the parent's
    /// `order:` when that lists the original.
    Duplicate { path: String },
    /// Adds a file in `folder` under its name as an attachment's (`names::asset_name`), with `-2` added when that is
    /// taken; never a page or YAML
    Add {
        folder: String,
        name: String,
        bytes: Vec<u8>,
    },
    /// Writes files back as they were, each `(path, bytes)` at exactly its path, for Trash: a page, a YAML file or
    /// an attachment, whatever its name and bytes. Every path must be free. All or nothing: a write that fails takes
    /// the files and folders written before it away again.
    Restore { files: Vec<(String, Vec<u8>)> },
    /// Renames or moves a page or a folder with what belongs to it, and points what names it at its new place, see
    /// `pages::rename`
    Rename { from: String, to: String },
    /// Moves a page or a folder into `folder`, `""` for the top level, like `Rename` under its own name, or with `-2`
    /// added when that is taken there
    Move { from: String, folder: String },
    /// Sets a page's or a database's title, `title:` in the page or its `database.yaml`, and renames it as `Rename`
    /// does to the name the title gets in its folder, with `-2` added when that is taken by another. A title whose
    /// name is the page's own leaves the name as it is, such as one only its case changed in, or the name a page
    /// renamed outside Kioku has until its title next changes.
    Retitle { from: String, title: String },
    /// Deletes a page or a folder with everything in it
    Delete { path: String },
    /// Takes changes not in a version yet out of a file. Only the person reverts.
    Revert { path: String, scope: Revert },
    /// Sets and removes properties of a page, made from `base`, changing only their lines. A `null` in `set`
    /// removes the property too, and each of `empty` stays as a property with no value. Each of `rename`, `(from, to)`,
    /// renames a property first, keeping its place and value.
    SetProperties {
        path: String,
        set: Map<String, Value>,
        remove: Vec<String>,
        empty: Vec<String>,
        rename: Vec<(String, String)>,
        base: Base,
    },
    /// Renames a property in every row of a database, changing only its key in each, and writes `schema`, the
    /// database.yaml's new text made from its base, with the rows
    RenameProperty {
        database: String,
        from: String,
        to: String,
        /// The new text and the text it was made from
        schema: Option<(String, String)>,
    },
    /// Renames an option of a property in every row of a database that has it, also as an item of a list; `None`
    /// removes it. Writes `schema` with the rows, like `RenameProperty`.
    RenameOption {
        database: String,
        property: String,
        from: String,
        to: Option<String>,
        /// The new text and the text it was made from
        schema: Option<(String, String)>,
    },
    /// Adds a page or database to `favorites:` in `kioku.yaml`, before the favorite `before` or at the end, or
    /// takes it out, changing only the list's lines (`pages::favorites`). A favorite added again moves to its new
    /// place. A missing `kioku.yaml` is made.
    SetFavorite {
        path: String,
        is_favorite: bool,
        before: Option<String>,
    },
    /// Sets top-level keys of `kioku.yaml`, such as `name:`, changing only their lines (`pages::favorites`), and
    /// takes out those set to `null`. A missing `kioku.yaml` is made.
    SetSettings { set: Map<String, Value> },
    /// Changes the workspace's type of the property `name` of pages outside a database, its entry in `properties:` of
    /// `kioku.yaml`, changing only that entry's line (`pages::favorites`). A missing `kioku.yaml` is made.
    SetPropertyType { name: String, change: TypeChange },
    /// Puts a page, folder or database in `folder`, `""` for the top level, at `index` among `others`, the names of
    /// the rest of what is in `folder` as the sidebar shows them, or without `index` after the pages the folder
    /// lists, where its title puts it when it lists none. Moves it there first like `Move` when it is elsewhere,
    /// and keeps the place in the folder's `order:` (`pages::order`), naming it as the move named it. The list
    /// changes only as much as the place needs, see `order::shortest`. A folder without a page of its name keeps
    /// no order, so there the op only moves.
    Place {
        from: String,
        folder: String,
        others: Vec<String>,
        index: Option<usize>,
    },
}

/// What a write was made from
#[derive(Debug, Clone)]
pub enum Base {
    /// Nothing: the write creates the file
    New,
    /// The text the caller read, as the app sends it
    Text(String),
    /// The blob id of the text the caller read, as `read_page` gives agents
    Blob(String),
}

/// What a write does when the file changed since its base, and both change the same or neighboring lines
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Merge {
    /// Refused with `ChangedSinceRead`, for an edit made from a read, such as a cell's value or an agent's edit
    Refuse,
    /// The new text takes those lines, for typing, which the person has on screen
    KeepNew,
    /// Refused with `ChangedSinceRead` whenever the file is no longer its base, even without an overlap, for an edit
    /// worked out against the text the person saw, such as discarding parts of a change
    Never,
}

/// Which changes a revert takes out
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Revert {
    /// Everything since the last version, the person's edits and agents' alike. A deleted file whose entry in the
    /// trust record keeps it comes back as it was deleted instead.
    All,
    /// In a file agents wrote, only the agents' change, see `agent_edits::without_agents`; else like `All`
    Agents,
    /// An outside change, back to the person's own last text, see `trust::undo`
    Outside,
    /// Only a deleted file whose entry in the trust record keeps it, brought back as it was deleted, still credited
    /// to who made it, for the window's Undo of a delete. A file that is there, made again meanwhile, or whose entry
    /// keeps nothing stays as it is.
    Deleted,
}

/// How a write went
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Wrote {
    Written,
    /// The file changed since the write's base, and the write was merged with that change
    Merged,
    /// Like `Merged`, and where both changed the same lines the new text took the place of the other change's
    Replaced,
    /// The file already had this text, so nothing was written
    Unchanged,
}

/// What a revert did to a file
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Discarded {
    /// `text` is the file now, `None` when it is gone or not text, for an Undo that writes the old text from it
    Done { text: Option<String> },
    /// The agents' change and the person's edits change the same lines, so only the whole file can be discarded
    Tangled,
}

/// What an op did
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Done {
    Wrote(Wrote),
    /// The path the file or page was made at
    Added(String),
    Moved(Relocated),
    /// The files a delete removed: the file, or every file below the folder
    Deleted(Vec<String>),
    Reverted(Discarded),
    /// The page's text after its properties changed
    Properties {
        wrote: Wrote,
        text: String,
    },
    /// The rows a rename across a database changed
    Rows(Vec<String>),
}

/// Where a rename or move put a page or folder, and what moved and changed with it
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Relocated {
    /// The page's or folder's path now
    pub path: String,
    /// What moved as a whole: the page or folder first, then its folder of subpages and images, or a folder's page,
    /// and a database's templates. Empty when nothing moved.
    pub moves: Vec<Moved>,
    /// Files that stayed where they are and whose text changed, such as pages whose links point at the new name
    pub rewritten: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Moved {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Default)]
pub struct Applied {
    /// How each op went, in order
    pub done: Vec<Done>,
    /// Every file the ops wrote, created, moved or removed
    pub paths: Vec<String>,
}

/// Applies `ops` in order under the workspace's lock, see the module's documentation
pub fn apply(root: &Path, author: &Author, ops: Vec<Op>) -> Result<Applied, KiokuError> {
    let mut applied = Applied::default();
    let _writing = watcher::writing(root);
    let result = workspace::locked(root, || {
        for op in ops {
            check_workspace_format(root)?;
            let step = match run(root, author, op) {
                Ok(step) => step,
                Err(Failed { error, touched }) => {
                    return match took(root, author, &touched, &mut applied.paths) {
                        Ok(()) => Err(error),
                        Err(unrecorded) => Err(KiokuError::new(
                            error.kind,
                            format!(
                                "{} Recording what it changed failed too: {}",
                                error.message, unrecorded.message
                            ),
                        )),
                    };
                }
            };
            took(root, author, &step.touched, &mut applied.paths)?;
            applied.done.push(step.done);
        }
        return Ok::<(), KiokuError>(());
    });
    if !applied.paths.is_empty() {
        events::emit(&FilesChanged {
            root: root.to_string_lossy().to_string(),
            paths: applied.paths.clone(),
            agent: match author {
                Author::You => None,
                Author::Agent { agent, .. } => Some(agent.name.clone()),
            },
            external: false,
        });
    }
    result?;
    return Ok(applied);
}

/// `apply` of one op, answering with what it did
pub fn apply_one(root: &Path, author: &Author, op: Op) -> Result<Done, KiokuError> {
    let mut applied = apply(root, author, vec![op])?;
    return applied
        .done
        .pop()
        .ok_or_else(|| KiokuError::from("Nothing was applied"));
}

/// Tells the watcher of the files an op changed, adds them to `paths` for `FilesChanged`, and records them
fn took(
    root: &Path,
    author: &Author,
    touched: &[Touched],
    paths: &mut Vec<String>,
) -> Result<(), KiokuError> {
    let wrote: Vec<(String, Option<&[u8]>)> = touched
        .iter()
        .map(|t| (t.path.clone(), t.written.as_deref()))
        .collect();
    watcher::wrote(root, &wrote);
    paths.extend(wrote.into_iter().map(|(path, _)| path));
    return record(root, author, touched);
}

/// What one op did, and the files it changed
struct Step {
    done: Done,
    touched: Vec<Touched>,
}

struct Touched {
    path: String,
    /// The file's blob id before the op, `None` for no file, for an agent's credit. Only worked out for agents.
    found: Option<String>,
    /// Recorded as the author's. Not for a file with an outside change, which keeps waiting for review, nor for a
    /// revert, which records the file itself.
    record: bool,
    /// For a deleted file, the blob it was, stored, which the record keeps so Revert can bring it back
    kept: Option<String>,
    /// The bytes the op wrote, which the records take rather than the file read again, since another app may write
    /// it meanwhile; `None` for a file moved or removed
    written: Option<Vec<u8>>,
}

/// An op that failed after it changed files: why, and what it changed until then, which `apply` records as it records
/// a whole op, so a file it removed can be brought back from Changes and Trash. An op whose steps can be undone, such
/// as a rename, undoes them instead and fails with nothing touched.
struct Failed {
    error: KiokuError,
    touched: Vec<Touched>,
}

impl From<KiokuError> for Failed {
    fn from(error: KiokuError) -> Failed {
        return Failed {
            error,
            touched: Vec::new(),
        };
    }
}

impl From<String> for Failed {
    fn from(error: String) -> Failed {
        return Failed::from(KiokuError::from(error));
    }
}

fn run(root: &Path, author: &Author, op: Op) -> Result<Step, Failed> {
    refuse_hidden(author, &op)?;
    return match op {
        Op::Write {
            path,
            text,
            base,
            merge,
        } => {
            // A new `title:` renames the page first, as the title field does, except while typing in Markdown mode,
            // where the file follows the title once it is committed in the title field
            let title = (merge != Merge::KeepNew)
                .then(|| new_title(root, &path, &frontmatter::parse(&text).0))
                .flatten();
            let Some(title) = title else {
                return Ok(write(root, author, path, text, base, merge)?);
            };
            // Renamed with the title the text holds, which its write then puts in place
            let mut step = retitled(root, author, path, title, false)?;
            let Done::Moved(relocated) = &step.done else {
                return Ok(step);
            };
            let relocated = relocated.clone();
            let wrote = write(root, author, relocated.path.clone(), text, base, merge)?;
            step.touched = then(step.touched, wrote.touched);
            step.done = Done::Moved(relocated);
            Ok(step)
        }
        Op::Create {
            folder,
            title,
            text,
            last_among,
        } => {
            let folder = folder.trim_matches('/');
            let name = format!("{}.md", names::file_name(&title, style(root)));
            let path = free_path(root, folder, &name, false);
            let text = title::with_title(&text, &title, true)
                .map_err(|refusal| KiokuError::invalid(format_words::refusal(refusal, &title)))?;
            let mut touched =
                write(root, author, path.clone(), text, Base::New, Merge::Refuse)?.touched;
            if let Some(others) = last_among {
                touched.extend(put_last(root, author, folder, others, stem_of(&path)));
            }
            Ok(Step {
                done: Done::Added(path),
                touched,
            })
        }
        Op::CreateDatabase {
            folder,
            title,
            last_among,
        } => {
            let folder = folder.trim_matches('/');
            let path = free_path(root, folder, &names::file_name(&title, style(root)), true);
            let file = database_file(&path);
            let mut touched = write(
                root,
                author,
                file,
                new_database(&title),
                Base::New,
                Merge::Refuse,
            )?
            .touched;
            if let Some(others) = last_among {
                touched.extend(put_last(
                    root,
                    author,
                    folder,
                    others,
                    names::name_of(&path),
                ));
            }
            Ok(Step {
                done: Done::Added(path),
                touched,
            })
        }
        Op::Duplicate { path } => Ok(duplicate(root, author, &path)?),
        Op::Add {
            folder,
            name,
            bytes,
        } => Ok(add(root, folder, name, bytes)?),
        Op::Restore { files } => Ok(restore(root, author, files)?),
        Op::Rename { from, to } => Ok(rename(root, author, from, to, None)?),
        Op::Move { from, folder } => Ok(move_into(root, author, from, folder)?),
        Op::Place {
            from,
            folder,
            others,
            index,
        } => place(root, author, from, folder, others, index),
        Op::Retitle { from, title } => Ok(retitle(root, author, from, title)?),

        Op::Delete { path } => {
            let step = delete(root, author, &path)?;
            // Only for Trash to say when, so a record that can't be written doesn't stop the delete
            let _ = trash::record::note_deleted(root, &path);
            Ok(step)
        }
        Op::Revert { path, scope } => match author {
            Author::You => Ok(revert(root, path, scope)?),
            Author::Agent { .. } => Err(Failed::from(KiokuError::invalid(
                "Only the person discards changes, in Kioku's Changes",
            ))),
        },
        Op::SetProperties {
            path,
            mut set,
            remove,
            empty,
            rename,
            base,
        } => {
            // A new `title:` renames the page first, and the other properties are set at its new path
            let Some(title) = new_title(root, &path, &set) else {
                return Ok(set_properties(
                    root, author, path, set, remove, empty, rename, base,
                )?);
            };
            set.remove(kioku_format::title::TITLE_KEY);
            let mut step = retitled(root, author, path, title, true)?;
            let Done::Moved(relocated) = &step.done else {
                return Ok(step);
            };
            let relocated = relocated.clone();
            let has_more =
                !set.is_empty() || !remove.is_empty() || !empty.is_empty() || !rename.is_empty();
            if has_more {
                let base = match base {
                    Base::Blob(_) | Base::New => Base::Text(files::read(root, &relocated.path)?),
                    base => base,
                };
                let more = set_properties(
                    root,
                    author,
                    relocated.path.clone(),
                    set,
                    remove,
                    empty,
                    rename,
                    base,
                )?;
                step.touched = then(step.touched, more.touched);
            }
            step.done = Done::Moved(relocated);
            Ok(step)
        }
        Op::RenameProperty {
            database,
            from,
            to,
            schema,
        } => Ok(rename_property(
            root, author, &database, &from, &to, schema,
        )?),
        Op::RenameOption {
            database,
            property,
            from,
            to,
            schema,
        } => {
            let database = database.trim_matches('/');
            let schema = checked_schema(root, author, database, schema)?;
            let in_row =
                |text: &str| frontmatter::rename_option(text, &property, &from, to.as_deref());
            let rows = in_rows(root, author, database, &property, in_row)?;
            Ok(write_whole(root, author, rows, schema)?)
        }
        Op::SetFavorite {
            path,
            is_favorite,
            before,
        } => Ok(set_favorite(
            root,
            author,
            &path,
            is_favorite,
            before.as_deref(),
        )?),
        Op::SetSettings { set } => Ok(set_settings(root, author, set)?),
        Op::SetPropertyType { name, change } => {
            Ok(set_property_type(root, author, &name, &change)?)
        }
    };
}

/// Hidden files and folders are git's and other apps', such as `.git/config`, whose settings can run commands, so
/// no op changes one. Setting a workspace up writes its `.gitignore`, see `workspace::set_up`.
fn refuse_hidden(author: &Author, op: &Op) -> Result<(), KiokuError> {
    let paths = match op {
        Op::Write { path, .. }
        | Op::Delete { path }
        | Op::Revert { path, .. }
        | Op::SetProperties { path, .. }
        | Op::SetFavorite { path, .. } => vec![path],
        // `add` refuses a hidden name itself
        Op::Add { folder, .. } | Op::Create { folder, .. } | Op::CreateDatabase { folder, .. } => {
            vec![folder]
        }
        Op::Rename { from, to } => vec![from, to],
        Op::Move { from, folder } | Op::Place { from, folder, .. } => vec![from, folder],
        Op::Retitle { from, .. } | Op::Duplicate { path: from } => vec![from],
        Op::RenameProperty { database, .. } | Op::RenameOption { database, .. } => vec![database],
        Op::SetSettings { .. } | Op::SetPropertyType { .. } => Vec::new(),
        Op::Restore { files } => files.iter().map(|(path, _)| path).collect(),
    };
    for path in paths {
        if path.split('/').any(|part| part.starts_with('.')) {
            return Err(KiokuError::invalid(match author {
                Author::You => {
                    format!("{path} is hidden, and Kioku doesn't change hidden files or folders")
                }
                Author::Agent { .. } => format!("{path} is hidden from agents"),
            }));
        }
    }
    return Ok(());
}

/// Records the files an op changed as the author's: trusted, and for an agent credited to its session
fn record(root: &Path, author: &Author, touched: &[Touched]) -> Result<(), KiokuError> {
    let recorded: Vec<&Touched> = touched.iter().filter(|t| t.record).collect();
    if recorded.is_empty() {
        return Ok(());
    }
    let (deleted, written): (Vec<&Touched>, Vec<&Touched>) =
        recorded.iter().copied().partition(|t| t.kept.is_some());
    if !written.is_empty() {
        let known: Vec<(String, &[u8])> = written
            .iter()
            .filter_map(|t| Some((t.path.clone(), t.written.as_deref()?)))
            .collect();
        let moved: Vec<String> = written
            .iter()
            .filter(|t| t.written.is_none())
            .map(|t| t.path.clone())
            .collect();
        if !known.is_empty() {
            trust::record_written(root, &known)?;
        }
        if !moved.is_empty() {
            trust::record(root, &moved)?;
        }
    }
    if !deleted.is_empty() {
        let kept: Vec<(String, String)> = deleted
            .iter()
            .filter_map(|t| Some((t.path.clone(), t.kept.clone()?)))
            .collect();
        trust::record_deleted(root, &kept)?;
    }
    if let Author::Agent {
        agent,
        reason,
        summary,
    } = author
    {
        let found: Vec<(String, Option<String>)> = recorded
            .iter()
            .map(|t| (t.path.clone(), t.found.clone()))
            .collect();
        agent_edits::attribute(root, &found, agent, reason, summary.as_deref())?;
    }
    return Ok(());
}

// MARK: - Ops

fn write(
    root: &Path,
    author: &Author,
    path: String,
    text: String,
    base: Base,
    merge: Merge,
) -> Result<Step, KiokuError> {
    let file = resolve(root, &path)?;
    if trust::has_outside_change(root, &path)? {
        return Err(refused(author, ErrorKind::OutsideChanged, &path));
    }
    let current = if file.is_file() {
        Some(std::fs::read(&file).map_err(|e| format!("Can't read {path}: {e}"))?)
    } else {
        None
    };
    let found = match (author, &current) {
        (Author::Agent { .. }, Some(bytes)) => Some(agent_edits::store_bytes(root, bytes)?),
        _ => None,
    };
    let base = match base {
        Base::New => None,
        Base::Text(text) => Some(text.into_bytes()),
        Base::Blob(id) => Some(git::read_blob_bytes(root, &id)?.ok_or_else(|| {
            KiokuError::invalid(format!("Unknown base {id:?}. Read {path} again."))
        })?),
    };
    let (content, wrote) = match (base, &current) {
        (None, None) => (text.into_bytes(), Wrote::Written),
        (None, Some(_)) => return Err(refused(author, ErrorKind::CreatedMeanwhile, &path)),
        (Some(_), None) => return Err(refused(author, ErrorKind::DeletedSinceRead, &path)),
        (Some(base), Some(current)) if *current == base => (text.into_bytes(), Wrote::Written),
        // Already what the write wants, whatever changed since its base
        (Some(_), Some(current)) if *current == text.as_bytes() => {
            (text.into_bytes(), Wrote::Unchanged)
        }
        (Some(base), Some(current)) => merged(root, author, &path, current, &base, &text, merge)?,
    };
    if current.as_deref() == Some(content.as_slice()) {
        return Ok(Step {
            done: Done::Wrote(Wrote::Unchanged),
            touched: Vec::new(),
        });
    }
    check_config(root, author, &path, current.as_deref(), &content)?;
    files::write_bytes(root, &path, &content)?;
    return Ok(Step {
        done: Done::Wrote(wrote),
        touched: vec![Touched {
            path,
            found,
            record: true,
            kept: None,
            written: Some(content),
        }],
    });
}

/// Keeps the YAML files Kioku reads readable. A `database.yaml` or `kioku.yaml` in a newer format than this build
/// is never written, nor one that doesn't read as YAML. A `database.yaml` an agent writes must also add no problem
/// its reader would list, such as a view naming a property the database doesn't have, which it is refused with so
/// it can fix it. The person's editors make a view stale only through another change, such as a property's new
/// type, and the view then says so in its place.
fn check_config(
    root: &Path,
    author: &Author,
    path: &str,
    current: Option<&[u8]>,
    content: &[u8],
) -> Result<(), KiokuError> {
    let current = current.map(String::from_utf8_lossy);
    let text = String::from_utf8_lossy(content);
    check_format(path, current.as_deref(), &text)?;
    let Some(folder) = database_of(path) else {
        return Ok(());
    };
    let added =
        definition::check(root, folder, current.as_deref(), &text).map_err(KiokuError::invalid)?;
    if let (Author::Agent { .. }, Some(first)) = (author, added.first()) {
        return Err(KiokuError::invalid(definition::refusal(path, first)));
    }
    return Ok(());
}

/// The format check of `check_config` alone: a `database.yaml` or `kioku.yaml` in a newer format than this build is
/// never written, nor one that doesn't read as YAML. A rename's rewrites are checked only so, since they change
/// names of folders that don't exist yet while it is worked out.
fn check_format(path: &str, current: Option<&str>, text: &str) -> Result<(), KiokuError> {
    let family = if is_database_file(path) {
        Family::Database
    } else if path == SETTINGS_FILE {
        Family::Workspace
    } else {
        return Ok(());
    };
    return versions::check_write(family, current, text).map_err(|error| {
        return KiokuError::invalid(format_words::write_refusal(path, family, &error));
    });
}

/// A rename of a property: its rows, and `schema`, the database.yaml the window renamed it in, as one change. The
/// schema is checked and merged first, so its refusal leaves every file as it was.
fn rename_property(
    root: &Path,
    author: &Author,
    database: &str,
    from: &str,
    to: &str,
    schema: Option<(String, String)>,
) -> Result<Step, KiokuError> {
    let database = database.trim_matches('/');
    let schema_path = database_file(database);
    let current = std::fs::read_to_string(resolve(root, &schema_path)?).ok();
    // Computed values other than relations are worked out per query, so rows have none to rename
    let kind = current.as_deref().and_then(|text| {
        return definition::parse(text)
            .properties
            .into_iter()
            .find(|p| p.name == from)
            .map(|p| p.kind);
    });
    let is_stored = !matches!(
        kind,
        Some(
            PropertyType::Created
                | PropertyType::Edited
                | PropertyType::Rollup
                | PropertyType::Formula
        )
    );
    let schema = checked_schema(root, author, database, schema)?;
    let rows = if is_stored {
        let in_row = |text: &str| frontmatter::rename_key(text, from, to);
        in_rows(root, author, database, from, in_row)?
    } else {
        Vec::new()
    };
    return write_whole(root, author, rows, schema);
}

/// A file's new content, worked out before any file of its op is written
struct NewText {
    path: String,
    before: String,
    after: Vec<u8>,
}

/// `schema`, the new text of `database`'s database.yaml and the text it was made from, merged with the file as it is
/// and checked like any write of it. `None` when there is none or it leaves the file as it is.
fn checked_schema(
    root: &Path,
    author: &Author,
    database: &str,
    schema: Option<(String, String)>,
) -> Result<Option<NewText>, KiokuError> {
    let Some((text, base)) = schema else {
        return Ok(None);
    };
    let path = database_file(database);
    let Ok(current) = std::fs::read_to_string(resolve(root, &path)?) else {
        return Err(refused(author, ErrorKind::DeletedSinceRead, &path));
    };
    if trust::has_outside_change(root, &path)? {
        return Err(row_outside_changed(author, &path));
    }
    let after = if current == base {
        text.into_bytes()
    } else {
        let (current, base) = (current.as_bytes(), base.as_bytes());
        merged(root, author, &path, current, base, &text, Merge::Refuse)?.0
    };
    check_config(root, author, &path, Some(current.as_bytes()), &after)?;
    if after == current.as_bytes() {
        return Ok(None);
    }
    return Ok(Some(NewText {
        path,
        before: current,
        after,
    }));
}

/// Writes the rows a rename across a database changed, then its `schema`. When a write fails, such as on a disk
/// error, the files written before it get their text back, so the rename is whole or not done.
fn write_whole(
    root: &Path,
    author: &Author,
    rows: Vec<NewText>,
    schema: Option<NewText>,
) -> Result<Step, KiokuError> {
    let done = Done::Rows(rows.iter().map(|row| row.path.clone()).collect());
    let texts: Vec<NewText> = rows.into_iter().chain(schema).collect();
    let mut touched = Vec::with_capacity(texts.len());
    for file in &texts {
        let found = match author {
            Author::Agent { .. } => Some(agent_edits::store_text(root, &file.before)?),
            Author::You => None,
        };
        touched.push(Touched {
            path: file.path.clone(),
            found,
            record: true,
            kept: None,
            written: Some(file.after.clone()),
        });
    }
    for (i, file) in texts.iter().enumerate() {
        if let Err(error) = files::write_bytes(root, &file.path, &file.after) {
            let undone = texts[..i]
                .iter()
                .rev()
                .try_for_each(|done| files::write(root, &done.path, &done.before));
            return Err(KiokuError::from(rename::after_undo(error, undone)));
        }
    }
    return Ok(Step { done, touched });
}

/// `text`, made from `base`, merged three ways with `current`, the file as it is now
fn merged(
    root: &Path,
    author: &Author,
    path: &str,
    current: &[u8],
    base: &[u8],
    text: &str,
    merge: Merge,
) -> Result<(Vec<u8>, Wrote), KiokuError> {
    if merge == Merge::Never {
        return Err(refused(author, ErrorKind::ChangedSinceRead, path));
    }
    if let Some(text) = merged_by_parts(root, current, base, text)? {
        return Ok((text.into_bytes(), Wrote::Merged));
    }
    let current = agent_edits::store_bytes(root, current)?;
    let base = agent_edits::store_bytes(root, base)?;
    let proposed = agent_edits::store_text(root, text)?;
    if let Some(bytes) = agent_edits::merge(root, &current, &base, &proposed)? {
        return Ok((bytes, Wrote::Merged));
    }
    if merge == Merge::KeepNew {
        let bytes = agent_edits::merge_keeping_proposed(root, &current, &base, &proposed)?;
        return Ok((bytes, Wrote::Replaced));
    }
    return Err(refused(author, ErrorKind::ChangedSinceRead, path));
}

/// `merged` for a page whose frontmatter changed on one side only, such as by a retitle while its text was typed:
/// the frontmatter of the side that changed it, and the text merged on its own, so a new first line and a new
/// `title:` above it don't count as touching the same lines. `None` when both changed the frontmatter, or the texts
/// don't merge.
fn merged_by_parts(
    root: &Path,
    current: &[u8],
    base: &[u8],
    text: &str,
) -> Result<Option<String>, KiokuError> {
    let (Ok(current), Ok(base)) = (std::str::from_utf8(current), std::str::from_utf8(base)) else {
        return Ok(None);
    };
    let parts = |text: &str| -> (String, String) {
        return match frontmatter::split(text) {
            Some(split) => (
                format!("{}{}{}", split.open, split.yaml, split.close),
                split.body.to_string(),
            ),
            None => (String::new(), text.to_string()),
        };
    };
    // `split` reads past a byte order mark, which stays first
    let mark = |text: &str| {
        if text.starts_with('\u{feff}') {
            "\u{feff}"
        } else {
            ""
        }
    };
    let (current_head, current_body) = parts(current);
    let (base_head, base_body) = parts(base);
    let (proposed_head, proposed_body) = parts(text);
    let head = if proposed_head == base_head {
        current_head
    } else if current_head == base_head {
        proposed_head
    } else {
        return Ok(None);
    };
    let body = if current_body == base_body {
        proposed_body
    } else if proposed_body == base_body {
        current_body
    } else {
        let stored = |text: &str| agent_edits::store_text(root, text);
        let merged = agent_edits::merge(
            root,
            &stored(&current_body)?,
            &stored(&base_body)?,
            &stored(&proposed_body)?,
        )?;
        match merged.map(String::from_utf8) {
            Some(Ok(body)) => body,
            _ => return Ok(None),
        }
    };
    let mark = if head.is_empty() { "" } else { mark(text) };
    return Ok(Some(format!("{mark}{head}{body}")));
}

fn add(root: &Path, folder: String, name: String, bytes: Vec<u8>) -> Result<Step, KiokuError> {
    let name = names::asset_name(&name, style(root));
    // A page or a settings file added this way would be read as one
    let extension = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
    if matches!(extension.as_deref(), Some("md" | "yaml" | "yml")) || name.starts_with('.') {
        return Err(KiokuError::invalid(format!(
            "{name} can't be added as a file. Import Markdown pages instead."
        )));
    }
    let path = free_path(root, folder.trim_matches('/'), &name, false);
    resolve(root, &path)?;
    files::write_bytes(root, &path, &bytes)?;
    return Ok(Step {
        done: Done::Added(path.clone()),
        touched: vec![Touched {
            path,
            found: None,
            record: true,
            kept: None,
            written: Some(bytes),
        }],
    });
}

/// `Op::Restore`: every path is checked before the first write, and a write that fails undoes those before it
fn restore(
    root: &Path,
    author: &Author,
    files: Vec<(String, Vec<u8>)>,
) -> Result<Step, KiokuError> {
    for (path, bytes) in &files {
        if resolve(root, path)?.exists() {
            return Err(refused(author, ErrorKind::CreatedMeanwhile, path));
        }
        check_config(root, author, path, None, bytes)?;
    }
    // The folders the files make, outermost first, which an undo takes away again
    let mut made: Vec<std::path::PathBuf> = Vec::new();
    for (i, (path, bytes)) in files.iter().enumerate() {
        let mut folder = root.join(parent(path));
        let mut missing = Vec::new();
        while folder.starts_with(root) && folder != root && !folder.exists() {
            missing.push(folder.clone());
            folder = folder.parent().map(Path::to_path_buf).unwrap_or_default();
        }
        made.extend(missing.into_iter().rev());
        if let Err(error) = files::write_bytes(root, path, bytes) {
            let undone = files[..i]
                .iter()
                .rev()
                .try_for_each(|(done, _)| files::remove(root, done));
            // Only folders left empty, so nothing another writer put there meanwhile goes
            for folder in made.iter().rev() {
                let _ = std::fs::remove_dir(folder);
            }
            return Err(KiokuError::from(rename::after_undo(error, undone)));
        }
    }
    let touched = files
        .into_iter()
        .map(|(path, bytes)| Touched {
            path,
            found: None,
            record: true,
            kept: None,
            written: Some(bytes),
        })
        .collect();
    return Ok(Step {
        done: Done::Wrote(Wrote::Written),
        touched,
    });
}

/// `Op::Duplicate`: plans a rename of `path` to the copy's free name (`rename::plan`), which works out what moves with
/// it and the new text of the files that point inside it, then writes every file the rename would move at its new
/// path instead, by `restore`, leaving the original and every other file as they are. So a write that fails takes the
/// copy away again. The copy's `title:` takes the number its name took, see `copy_title`.
fn duplicate(root: &Path, author: &Author, path: &str) -> Result<Step, KiokuError> {
    let path = path.trim_matches('/');
    let source = resolve(root, path)?;
    let is_database = is_database(root, path);
    if !is_database && !(is_page(path) && source.is_file()) {
        return Err(KiokuError::invalid(format!(
            "{path} isn't a page or a database"
        )));
    }
    let to = free_path(root, parent(path), names::name_of(path), is_database);
    let plan = rename::plan_copy(root, path, &to)?;
    let texts: std::collections::HashMap<&str, &str> = plan
        .rewrites
        .iter()
        .map(|rewrite| (rewrite.from.as_str(), rewrite.text.as_str()))
        .collect();
    let titled = if is_database {
        database_file(&to)
    } else {
        to.clone()
    };
    let mut copies = Vec::new();
    for (from, copy) in &plan.files {
        let mut bytes = match texts.get(from.as_str()) {
            Some(text) => text.as_bytes().to_vec(),
            None => std::fs::read(resolve(root, from)?).map_err(|e| e.to_string())?,
        };
        if *copy == titled {
            if let Some(text) = copy_title(&String::from_utf8_lossy(&bytes), path, &to, is_database)
            {
                bytes = text.into_bytes();
            }
        }
        copies.push((copy.clone(), bytes));
    }
    let mut touched = restore(root, author, copies)?.touched;
    touched.extend(put_after(root, author, path, &to));
    return Ok(Step {
        done: Done::Added(to),
        touched,
    });
}

/// The text of a copy's page or `database.yaml` with its `title:` numbered as its name was, "Van list 2" for
/// `van-list-2.md` beside "Van list", so the two read apart wherever titles show. A title from a heading or the file
/// name, or a name without a number, leaves the text as it is: `None`.
fn copy_title(text: &str, original: &str, copy: &str, is_database: bool) -> Option<String> {
    let number = stem_of(copy)
        .strip_prefix(stem_of(original))?
        .strip_prefix('-')?
        .parse::<u32>()
        .ok()?;
    if is_database {
        let title = definition::parse(text).title?;
        let mut set = Map::new();
        set.insert(
            kioku_format::title::TITLE_KEY.to_string(),
            Value::String(format!("{title} {number}")),
        );
        return favorites::with_settings(text, &set).ok();
    }
    let title = title::read(original, text);
    if title.source != kioku_format::title::Source::Key {
        return None;
    }
    return title::with_title(text, &format!("{} {number}", title.text), false).ok();
}

/// Puts `copy` right after `original` in their parent's `order:`, as Notion puts a duplicate below its page, when the
/// order lists the original; one that doesn't keeps the copy after it by title. A list that can't be written stays.
fn put_after(root: &Path, author: &Author, original: &str, copy: &str) -> Vec<Touched> {
    let Some(holder) = order::holder(root, parent(original)) else {
        return Vec::new();
    };
    if !root.join(&holder).is_file() || trust::has_outside_change(root, &holder).unwrap_or(true) {
        return Vec::new();
    }
    let Ok(text) = files::read(root, &holder) else {
        return Vec::new();
    };
    let Ok(mut list) = order::read(&holder, &text) else {
        return Vec::new();
    };
    let Some(at) = list.iter().position(|name| name == stem_of(original)) else {
        return Vec::new();
    };
    list.insert(at + 1, stem_of(copy).to_string());
    let Ok(next) = order::with_list(&holder, &text, &list) else {
        return Vec::new();
    };
    return write(root, author, holder, next, Base::Text(text), Merge::Never)
        .map(|wrote| wrote.touched)
        .unwrap_or_default();
}

/// `retitle` as the first step of a write or property change that gives a page a new title: recorded at once, so the
/// step after it writes the moved page as the author's, and its files kept in the step for the watcher and the event
fn retitled(
    root: &Path,
    author: &Author,
    path: String,
    title: String,
    is_written: bool,
) -> Result<Step, KiokuError> {
    let mut step = retitle_as(root, author, path, title, is_written)?;
    record(root, author, &step.touched)?;
    for touched in &mut step.touched {
        touched.record = false;
    }
    return Ok(step);
}

/// The files two steps of one op touched, the later step's record of a file taking the place of the earlier's, since
/// it holds the file's last bytes
fn then(first: Vec<Touched>, second: Vec<Touched>) -> Vec<Touched> {
    let later: HashSet<String> = second.iter().map(|t| t.path.clone()).collect();
    let mut out: Vec<Touched> = first
        .into_iter()
        .filter(|t| !later.contains(&t.path))
        .collect();
    out.extend(second);
    return out;
}

/// The new title `properties` give the existing page at `path` in `title:`, `None` when they give none or the one it
/// has. A database's file isn't a page, so its title changes through `Op::Retitle`.
fn new_title(root: &Path, path: &str, properties: &Map<String, Value>) -> Option<String> {
    let title = match properties.get(kioku_format::title::TITLE_KEY)? {
        Value::String(title) => title.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    };
    if !is_page(path) {
        return None;
    }
    let current = files::read(root, path).ok()?;
    return (title::read(path, &current).text != title).then_some(title);
}

/// `Op::Retitle`: the new title and the name it gets, as one rename (`rename`), or only the title when the name
/// stays. The page's own name and folder don't count as taken.
fn retitle(root: &Path, author: &Author, from: String, title: String) -> Result<Step, KiokuError> {
    return retitle_as(root, author, from, title, true);
}

/// `retitle`, writing the title into the file with `is_written`, else leaving it for the write that follows
fn retitle_as(
    root: &Path,
    author: &Author,
    from: String,
    title: String,
    is_written: bool,
) -> Result<Step, KiokuError> {
    let is_database = is_database(root, &from);
    if !is_page(&from) && !is_database {
        return Err(KiokuError::invalid(format!(
            "{from} isn't a page or a database"
        )));
    }
    // A title committed as it is changes nothing, so a page renamed outside Kioku keeps its name
    let current = if is_database {
        Schemas::load(root)?
            .get(&from)
            .map(|schema| schema.title.clone())
    } else {
        files::read(root, &from)
            .ok()
            .map(|text| title::read(&from, &text).text)
    };
    if current.as_deref() == Some(title.as_str()) {
        return Ok(Step {
            done: Done::Moved(unmoved(from)),
            touched: Vec::new(),
        });
    }
    let name = names::file_name(&title, style(root));
    let to = if names::same(&name, stem_of(&from)) {
        from.clone()
    } else {
        let extension = if is_database { "" } else { ".md" };
        disk_names::free_path_except(
            root,
            parent(&from),
            &format!("{name}{extension}"),
            is_database,
            stem_of(&from),
        )
    };
    return rename(root, author, from, to, Some((title, is_written)));
}

/// A rename or move as one change, with a new title when `title` says one: `rename::plan` works out every move and
/// new text and refuses before anything changed, then the checks here, then `rename::carry_out`. So a refusal leaves
/// every file as it was.
fn rename(
    root: &Path,
    author: &Author,
    from: String,
    to: String,
    title: Option<(String, bool)>,
) -> Result<Step, KiokuError> {
    let source = resolve(root, &from)?;
    let target = resolve(root, &to)?;
    if from == to && title.is_none() {
        return Ok(Step {
            done: Done::Moved(unmoved(to)),
            touched: Vec::new(),
        });
    }
    if !source.exists() {
        return Err(refused(author, ErrorKind::NotFound, &from));
    }
    if from != to && target.exists() && !rename::is_case_change(&from, &to) {
        let message = match author {
            Author::You => format!(
                "There's already a page or folder called {} there. Choose another name.",
                stem_of(&to)
            ),
            Author::Agent { .. } => format!("{to} already exists. Choose another path."),
        };
        return Err(KiokuError::new(ErrorKind::CreatedMeanwhile, message));
    }
    let own = strip_md(&from);
    if to.starts_with(&format!("{own}/")) {
        return Err(into_itself(&from));
    }
    // A page without `.md` drops out of every list, and its folder of subpages wouldn't follow it
    if is_page(&from) && source.is_file() && !is_page(&to) {
        return Err(KiokuError::invalid(match author {
            Author::You => format!("{} stays a page, so its name ends in .md", stem_of(&from)),
            Author::Agent { .. } => format!("{from} is a page, so {to} must end in .md too"),
        }));
    }
    let title = title.as_ref().map(|(text, is_written)| rename::NewTitle {
        text,
        is_written: *is_written,
    });
    let plan = rename::plan(root, &from, &to, title)?;
    // Moving a file with an outside change would record the moved content as the author's
    let outside: HashSet<String> = trust::changes(root)?
        .into_iter()
        .filter(|c| c.origin == trust::Origin::Outside)
        .map(|c| c.path)
        .collect();
    let moving = plan.files.iter().flat_map(|(a, b)| [a, b]);
    if let Some(changed) = moving.clone().find(|p| outside.contains(*p)) {
        return Err(match author {
            Author::You if changed != &from => KiokuError::new(
                ErrorKind::OutsideChanged,
                format!(
                    "{} changed outside Kioku, and it moves with {}. Review the change first.",
                    stem_of(changed),
                    stem_of(&from)
                ),
            ),
            _ => refused(author, ErrorKind::OutsideChanged, changed),
        });
    }
    for rewrite in &plan.rewrites {
        check_format(&rewrite.path, Some(&rewrite.before), &rewrite.text)?;
    }
    let mut touched = Vec::new();
    for (path, _) in &plan.files {
        let found = found(root, author, path)?;
        touched.push(Touched {
            path: path.clone(),
            found,
            record: true,
            kept: None,
            written: None,
        });
    }
    // A moved file is new at its path either way, so only files rewritten in place are touched as such
    let mut rewritten = Vec::new();
    for rewrite in plan.rewrites.iter().filter(|r| r.path == r.from) {
        let found = match author {
            Author::Agent { .. } => Some(agent_edits::store_text(root, &rewrite.before)?),
            Author::You => None,
        };
        rewritten.push(rewrite.path.clone());
        // A rewritten file with an outside change keeps it, now with the new links, for review
        touched.push(Touched {
            path: rewrite.path.clone(),
            found,
            record: !outside.contains(&rewrite.path),
            kept: None,
            written: Some(rewrite.text.clone().into_bytes()),
        });
    }
    rename::carry_out(root, &plan)?;
    touched.extend(plan.files.iter().map(|(_, path)| Touched {
        path: path.clone(),
        found: None,
        record: true,
        kept: None,
        written: None,
    }));
    let mut seen = HashSet::new();
    touched.retain(|t| seen.insert(t.path.clone()));
    let moves = plan
        .moves
        .into_iter()
        .map(|(from, to)| Moved { from, to })
        .collect();
    return Ok(Step {
        done: Done::Moved(Relocated {
            path: to,
            moves,
            rewritten,
        }),
        touched,
    });
}

/// `Op::Move`: into `folder` under the page's own name, with `-2` added when that is taken there
fn move_into(
    root: &Path,
    author: &Author,
    from: String,
    folder: String,
) -> Result<Step, KiokuError> {
    let folder = folder.trim_matches('/').to_string();
    // `""` is the top level, which `resolve` refuses as no file's path
    if !folder.is_empty() {
        resolve(root, &folder)?;
    }
    let own = strip_md(&from);
    if folder == own || folder.starts_with(&format!("{own}/")) {
        return Err(into_itself(&from));
    }
    if parent(&from) == folder {
        return Ok(Step {
            done: Done::Moved(unmoved(from)),
            touched: Vec::new(),
        });
    }
    let is_dir = root.join(&from).is_dir();
    let to = free_path(root, &folder, names::name_of(&from), is_dir);
    return rename(root, author, from, to, None);
}

/// `Op::Place`. The folder's order is checked before anything moves, so a list that can't be written leaves the
/// page where it was. Should writing the order fail all the same, such as on a disk error, the move stays and is
/// recorded, see `Failed`.
fn place(
    root: &Path,
    author: &Author,
    from: String,
    folder: String,
    others: Vec<String>,
    index: Option<usize>,
) -> Result<Step, Failed> {
    let folder = folder.trim_matches('/').to_string();
    let holder = order::holder(root, &folder);
    if let Some(holder) = &holder {
        if trust::has_outside_change(root, holder)? {
            return Err(Failed::from(refused(
                author,
                ErrorKind::OutsideChanged,
                holder,
            )));
        }
        let text = files::read(root, holder).unwrap_or_default();
        order::with_list(holder, &text, &others).map_err(|r| unwritable(author, r, holder))?;
    }
    let moved = move_into(root, author, from, folder.clone())?;
    let (Some(holder), Done::Moved(relocated)) = (holder, &moved.done) else {
        return Ok(moved);
    };
    let wrote = match ordered(root, author, &folder, &holder, others, index, relocated) {
        Ok(Some(wrote)) => wrote,
        Ok(None) => return Ok(moved),
        Err(error) => {
            return Err(Failed {
                error,
                touched: moved.touched,
            })
        }
    };
    let Done::Moved(mut relocated) = moved.done else {
        return Err(Failed::from(KiokuError::from("Nothing was moved")));
    };
    let mut touched = moved.touched;
    if !wrote.touched.is_empty() && !relocated.rewritten.contains(&holder) {
        relocated.rewritten.push(holder);
    }
    touched.extend(wrote.touched);
    let mut seen = HashSet::new();
    touched.retain(|t| seen.insert(t.path.clone()));
    return Ok(Step {
        done: Done::Moved(relocated),
        touched,
    });
}

/// An order that can't be written, worded for the person when it is kioku.yaml's
fn unwritable(author: &Author, refusal: Refusal, holder: &str) -> KiokuError {
    return match author {
        Author::You if holder == SETTINGS_FILE => KiokuError::invalid(
            "The order can't be kept, since kioku.yaml doesn't read as settings. Fix its YAML first.",
        ),
        _ => frontmatter_refused(author, refusal, holder),
    };
}

/// `Op::Place`'s order once the page moved: `holder` written with the moved page at `index` among `others`, or after
/// the listed pages without `index`. Only the place changes: the list keeps what it listed and grows only by the
/// pages the drop passed, see `order::shortest`. `None` when the file stays as it is, such as for a page dropped
/// where its title puts it in a folder that lists none.
fn ordered(
    root: &Path,
    author: &Author,
    folder: &str,
    holder: &str,
    others: Vec<String>,
    index: Option<usize>,
    relocated: &Relocated,
) -> Result<Option<Step>, KiokuError> {
    let name = stem_of(&relocated.path).to_string();
    let children = order::children(root, folder);
    let current = root
        .join(holder)
        .is_file()
        .then(|| files::read(root, holder))
        .transpose()?;
    // A new kioku.yaml starts with its format's tag, see "Format versions" in docs/workspace-format.md
    let text = current
        .clone()
        .unwrap_or_else(|| Family::Workspace.tag_line());
    let before = order::read(holder, &text).unwrap_or_default();
    let listed: Vec<String> = order::kept(&before, &children)
        .into_iter()
        .filter(|listed| fold(listed) != fold(&name))
        .collect();
    let shown = match index {
        Some(index) => {
            let mut shown = others;
            shown.insert(index.min(shown.len()), name);
            order::kept(&shown, &children)
        }
        None if listed.is_empty() => return Ok(None),
        None => {
            let rest = order::unlisted(&children, &listed, &name);
            listed.iter().cloned().chain([name]).chain(rest).collect()
        }
    };
    let list = order::shortest(&shown, &listed);
    if list.is_empty() && before.is_empty() {
        return Ok(None);
    }
    let next = order::with_list(holder, &text, list).map_err(|r| unwritable(author, r, holder))?;
    if current.as_deref() == Some(next.as_str()) {
        return Ok(None);
    }
    let base = current.map_or(Base::New, Base::Text);
    let wrote = write(root, author, holder.to_string(), next, base, Merge::Never)?;
    return Ok(Some(wrote));
}

/// Writes `others` and then `name` as `folder`'s order, for a new page that goes last, and what it touched. The page
/// is made already, so an order that can't be kept, such as in a parent with an outside change waiting for review or
/// YAML that doesn't read, leaves it where its title puts it rather than failing.
fn put_last(
    root: &Path,
    author: &Author,
    folder: &str,
    others: Vec<String>,
    name: &str,
) -> Vec<Touched> {
    let Some(holder) = order::holder(root, folder) else {
        return Vec::new();
    };
    if trust::has_outside_change(root, &holder).unwrap_or(true) {
        return Vec::new();
    }
    let current = root
        .join(&holder)
        .is_file()
        .then(|| files::read(root, &holder).ok())
        .flatten();
    // A new kioku.yaml starts with its format's tag, see "Format versions" in docs/workspace-format.md
    let text = current
        .clone()
        .unwrap_or_else(|| Family::Workspace.tag_line());
    let mut list = others;
    list.push(name.to_string());
    let list = order::kept(&list, &order::children(root, folder));
    let Ok(next) = order::with_list(&holder, &text, &list) else {
        return Vec::new();
    };
    if current.as_deref() == Some(next.as_str()) {
        return Vec::new();
    }
    let base = current.map_or(Base::New, Base::Text);
    return write(root, author, holder, next, base, Merge::Never)
        .map(|wrote| wrote.touched)
        .unwrap_or_default();
}

/// A new database's `database.yaml`: its format's tag and one table view, with the title as its only property
/// A new database's file: its tag, its title and one table view
fn new_database(title: &str) -> String {
    return format!(
        "{}{}: {}\nviews:\n  - name: Table\n    type: table\n",
        Family::Database.tag_line(),
        kioku_format::title::TITLE_KEY,
        yaml::string_scalar(title, false)
    );
}

/// How the workspace names its files from titles. Kioku has the slug style alone; a workspace option would be read
/// here.
fn style(_root: &Path) -> NameStyle {
    return NameStyle::Slug;
}

/// Refuses every op while the workspace's `kioku.yaml` names a newer format than this build reads, until Kioku is
/// updated
fn check_workspace_format(root: &Path) -> Result<(), KiokuError> {
    let Some(tag) = workspace_tag(root) else {
        return Ok(());
    };
    if tag.is_newer() {
        return Err(KiokuError::invalid(format_words::newer(
            "This workspace",
            Family::Workspace,
            tag.version,
        )));
    }
    return Ok(());
}

/// The tag of the workspace's `kioku.yaml`, `None` without the file or for one that doesn't read as YAML
fn workspace_tag(root: &Path) -> Option<Tag> {
    let text = std::fs::read_to_string(root.join(SETTINGS_FILE)).ok()?;
    return Tag::read(&text, Family::Workspace);
}

/// A rename or move that left the page where it is
fn unmoved(path: String) -> Relocated {
    return Relocated {
        path,
        moves: Vec::new(),
        rewritten: Vec::new(),
    };
}

fn into_itself(from: &str) -> KiokuError {
    return KiokuError::invalid(format!(
        "{} can't move into itself or its own folder",
        stem_of(from)
    ));
}

fn delete(root: &Path, author: &Author, path: &str) -> Result<Step, Failed> {
    let file = resolve(root, path)?;
    if !file.exists() {
        return Err(refused(author, ErrorKind::NotFound, path).into());
    }
    // Only what Kioku lists can come back from Changes, so hidden files and nested repositories stay
    let unlisted = files::unlisted_below(root, path)?;
    if !unlisted.is_empty() {
        return Err(holds_unlisted(author, path, &unlisted).into());
    }
    let below = files::files_below(root, path)?;
    // The person deletes what they see, outside changes too, and can bring it back from Changes. An agent can't
    // decide about a change the person hasn't reviewed.
    if let Author::Agent { .. } = author {
        for rel in &below {
            if trust::has_outside_change(root, rel)? {
                return Err(refused(author, ErrorKind::OutsideChanged, rel).into());
            }
        }
    }
    let blobs = git::store_files(root, &below)?;
    if blobs.len() != below.len() {
        return Err(KiokuError::from("Git didn't store every file").into());
    }
    let is_agent = matches!(author, Author::Agent { .. });
    let touched = below
        .into_iter()
        .zip(blobs)
        .map(|(rel, blob)| Touched {
            path: rel,
            found: is_agent.then(|| blob.clone()),
            record: true,
            kept: Some(blob),
            written: None,
        })
        .collect::<Vec<Touched>>();
    if let Err(error) = files::remove(root, path) {
        // A folder the disk stopped removing halfway: the files gone are recorded with their blobs, so Changes and
        // Trash bring them back, and those left stay as they were
        let gone = touched
            .into_iter()
            .filter(|t| !root.join(&t.path).exists())
            .collect();
        return Err(Failed {
            error: KiokuError::from(error),
            touched: gone,
        });
    }
    return Ok(Step {
        done: Done::Deleted(touched.iter().map(|t| t.path.clone()).collect()),
        touched,
    });
}

fn revert(root: &Path, path: String, scope: Revert) -> Result<Step, KiokuError> {
    resolve(root, &path)?;
    let author = Author::You;
    if scope == Revert::Outside {
        trust::undo_locked(root, &path)?;
        let text = std::fs::read_to_string(root.join(&path)).ok();
        return Ok(reverted(path, Discarded::Done { text }));
    }
    if scope == Revert::Deleted {
        let Some(content) = trust::bring_back_locked(root, &path)? else {
            return Ok(Step {
                done: Done::Reverted(Discarded::Done { text: None }),
                touched: Vec::new(),
            });
        };
        let text = String::from_utf8(content).ok();
        return Ok(reverted(path, Discarded::Done { text }));
    }
    if trust::has_outside_change(root, &path)? {
        return Err(refused(&author, ErrorKind::OutsideChanged, &path));
    }
    let by = agent_edits::attribution(root)?
        .remove(&path)
        .unwrap_or_default();
    let is_whole = scope == Revert::All || by.is_empty();
    // A deletion comes back as it was deleted, with the person's edits since the last version, also a file that
    // was never in one
    if is_whole {
        if let Some(content) = trust::bring_back_locked(root, &path)? {
            agent_edits::forget_locked(root, &path)?;
            let text = String::from_utf8(content).ok();
            return Ok(reverted(path, Discarded::Done { text }));
        }
    }
    let content = if is_whole {
        git::read_blob_bytes(root, &format!("HEAD:{path}"))?
    } else {
        let current = agent_edits::disk_blob(root, &path)?;
        let Some(without) = agent_edits::without_agents(root, current, &by)? else {
            return Ok(Step {
                done: Done::Reverted(Discarded::Tangled),
                touched: Vec::new(),
            });
        };
        match without {
            Some(id) => Some(git::read_blob_bytes(root, &id)?.ok_or("Missing content")?),
            None => None,
        }
    };
    match content.as_deref() {
        Some(content) => files::write_bytes(root, &path, content)?,
        None => {
            if root.join(&path).exists() {
                files::remove(root, &path)?;
            }
        }
    }
    match content.as_deref() {
        Some(content) => trust::record_written(root, &[(path.clone(), content)])?,
        None => trust::record(root, std::slice::from_ref(&path))?,
    }
    agent_edits::forget_locked(root, &path)?;
    agent_edits::prune_attribution_locked(root)?;
    let text = content.and_then(|bytes| String::from_utf8(bytes).ok());
    return Ok(reverted(path, Discarded::Done { text }));
}

fn set_properties(
    root: &Path,
    author: &Author,
    path: String,
    set: Map<String, Value>,
    remove: Vec<String>,
    empty: Vec<String>,
    rename: Vec<(String, String)>,
    base: Base,
) -> Result<Step, KiokuError> {
    let file = resolve(root, &path)?;
    if !is_page(&path) {
        return Err(KiokuError::invalid(format!(
            "{path} isn't a page, so it has no properties"
        )));
    }
    if trust::has_outside_change(root, &path)? {
        return Err(row_outside_changed(author, &path));
    }
    if !file.is_file() {
        return Err(refused(author, ErrorKind::DeletedSinceRead, &path));
    }
    let current = std::fs::read_to_string(&file).map_err(|e| format!("Can't read {path}: {e}"))?;
    let base = match base {
        Base::New => {
            return Err(KiokuError::invalid(
                "Properties are set on a page that exists",
            ))
        }
        Base::Text(text) => text,
        Base::Blob(id) => git::read_blob(root, &id)?.ok_or_else(|| {
            KiokuError::invalid(format!("Unknown base {id:?}. Read {path} again."))
        })?,
    };
    // A property changed since the base to another value than this sets would be overwritten unseen. Changes of
    // other properties or of the text since stay.
    let mut wrote = Wrote::Written;
    if current != base {
        let (was, _) = frontmatter::parse(&base);
        let (now, _) = frontmatter::parse(&current);
        let renamed = rename.iter().map(|(from, _)| from);
        for key in set.keys().chain(&remove).chain(&empty).chain(renamed) {
            let wanted = if empty.contains(key) {
                Some(&Value::Null)
            } else {
                set.get(key).filter(|v| !v.is_null())
            };
            if was.get(key) != now.get(key) && now.get(key) != wanted {
                return Err(refused(author, ErrorKind::ChangedSinceRead, &path));
            }
        }
        wrote = Wrote::Merged;
    }
    let mut text = current.clone();
    for (from, to) in &rename {
        text = frontmatter::rename_key(&text, from, to)
            .map_err(|refusal| frontmatter_refused(author, refusal, &path))?;
    }
    let text = frontmatter::set_with_empty(&text, &set, &remove, &empty)
        .map_err(|refusal| frontmatter_refused(author, refusal, &path))?;
    if text == current {
        return Ok(Step {
            done: Done::Properties {
                wrote: Wrote::Unchanged,
                text,
            },
            touched: Vec::new(),
        });
    }
    // New aliases change what links by name may mean, so the links that would name another page keep theirs
    let aliases = |text: &str| kioku_format::title::aliases(&frontmatter::parse(text).0);
    let (before, after) = (aliases(&current), aliases(&text));
    let rewrites = if before == after {
        Vec::new()
    } else {
        links_kept(root, &path, after)?
    };
    let found = match author {
        Author::Agent { .. } => Some(agent_edits::store_text(root, &current)?),
        Author::You => None,
    };
    files::write(root, &path, &text)?;
    let written = Some(text.clone().into_bytes());
    let mut touched = vec![Touched {
        path,
        found,
        record: true,
        kept: None,
        written,
    }];
    for (source, before, next) in rewrites {
        let found = match author {
            Author::Agent { .. } => Some(agent_edits::store_text(root, &before)?),
            Author::You => None,
        };
        files::write(root, &source, &next)?;
        touched.push(Touched {
            record: !trust::has_outside_change(root, &source)?,
            path: source,
            found,
            kept: None,
            written: Some(next.into_bytes()),
        });
    }
    return Ok(Step {
        done: Done::Properties { wrote, text },
        touched,
    });
}

/// The files whose links `aliases`, the page at `path`'s new ones, would make name another page or more than one,
/// with their text and the text that keeps every link naming what it named (`rename::links_to_keep`)
fn links_kept(
    root: &Path,
    path: &str,
    aliases: Vec<String>,
) -> Result<Vec<(String, String, String)>, KiokuError> {
    let schemas = Schemas::load(root)?;
    let change = rename::Change {
        moves: &[],
        pages: &[],
        title: None,
        aliases: Some((path.to_string(), aliases)),
        is_copy: false,
    };
    let mut out = Vec::new();
    for (source, targets) in rename::links_to_keep(root, &schemas, &change)? {
        if source == path {
            continue;
        }
        let text = files::read(root, &source)?;
        let next = pages_links::rewrite(&text, |target| targets.get(&fold(target)).cloned());
        if let Some(next) = next {
            check_format(&source, Some(&text), &next)?;
            out.push((source, text, next));
        }
    }
    return Ok(out);
}

/// `kioku.yaml` with `path` at the end of its favorites, or without it, written from the file as it is under the
/// lock
fn set_favorite(
    root: &Path,
    author: &Author,
    path: &str,
    is_favorite: bool,
    before: Option<&str>,
) -> Result<Step, KiokuError> {
    let file = resolve(root, SETTINGS_FILE)?;
    let current = if file.is_file() {
        let text = std::fs::read_to_string(&file)
            .map_err(|e| format!("Can't read {SETTINGS_FILE}: {e}"))?;
        Some(text)
    } else {
        None
    };
    // A new kioku.yaml starts with its format's tag, see "Format versions" in docs/workspace-format.md
    let text = current
        .clone()
        .unwrap_or_else(|| Family::Workspace.tag_line());
    let unreadable = |_| {
        return KiokuError::invalid(
            "Favorites can't be changed, since kioku.yaml doesn't read as settings. Fix its YAML first.",
        );
    };
    let mut list = favorites::read(&text).map_err(unreadable)?;
    list.retain(|item| item.as_str() != Some(path));
    if is_favorite {
        let at = before
            .and_then(|before| list.iter().position(|item| item.as_str() == Some(before)))
            .unwrap_or(list.len());
        list.insert(at, Value::String(path.to_string()));
    }
    let next = favorites::with_list(&text, &list).map_err(unreadable)?;
    let base = current.map_or(Base::New, Base::Text);
    return write(
        root,
        author,
        SETTINGS_FILE.to_string(),
        next,
        base,
        Merge::Never,
    );
}

fn set_settings(root: &Path, author: &Author, set: Map<String, Value>) -> Result<Step, KiokuError> {
    return change_settings(root, author, "Settings", |text| {
        return favorites::with_settings(text, &set);
    });
}

fn set_property_type(
    root: &Path,
    author: &Author,
    name: &str,
    change: &TypeChange,
) -> Result<Step, KiokuError> {
    if let TypeChange::Type { to } = change {
        if !favorites::PLAIN_TYPES.contains(&to.as_str()) {
            return Err(KiokuError::invalid(format!(
                "A page outside a database can't have a {to} property"
            )));
        }
    }
    return change_settings(root, author, "The property type", |text| {
        return favorites::with_property_type(text, name, change);
    });
}

/// `kioku.yaml` written with `change`, from the file as it is under the lock, a missing file starting with its
/// format's tag. `what` names what changes when the file doesn't read as settings.
fn change_settings(
    root: &Path,
    author: &Author,
    what: &str,
    change: impl FnOnce(&str) -> Result<String, Refusal>,
) -> Result<Step, KiokuError> {
    let file = resolve(root, SETTINGS_FILE)?;
    let current = if file.is_file() {
        let text = std::fs::read_to_string(&file)
            .map_err(|e| format!("Can't read {SETTINGS_FILE}: {e}"))?;
        Some(text)
    } else {
        None
    };
    // See "Format versions" in docs/workspace-format.md
    let text = current
        .clone()
        .unwrap_or_else(|| Family::Workspace.tag_line());
    let next = change(&text).map_err(|_| {
        return KiokuError::invalid(format!(
            "{what} can't be changed, since kioku.yaml doesn't read as settings. Fix its YAML first."
        ));
    })?;
    let base = current.map_or(Base::New, Base::Text);
    return write(
        root,
        author,
        SETTINGS_FILE.to_string(),
        next,
        base,
        Merge::Never,
    );
}

/// The new texts of every row of `database` changed by `change`, and of its templates in its `_templates/` folder,
/// read under the lock, for `write_whole`. A template's frontmatter is read with its `{{…}}` variables
/// masked, so they stay as written. Every page is checked before any is written, so a refused one leaves the
/// database as it was. A page whose frontmatter can't be read is refused only when its YAML names `property`.
fn in_rows(
    root: &Path,
    author: &Author,
    database: &str,
    property: &str,
    change: impl Fn(&str) -> Result<String, Refusal>,
) -> Result<Vec<NewText>, KiokuError> {
    let database = database.trim_matches('/');
    resolve(root, database)?;
    if !is_database(root, database) {
        return Err(KiokuError::invalid(format!("{database} is not a database")));
    }
    let outside: HashSet<String> = trust::changes(root)?
        .into_iter()
        .filter(|c| c.origin == trust::Origin::Outside)
        .map(|c| c.path)
        .collect();
    let mut changed = Vec::new();
    let templates = rows(root, &templates::template_folder(database)).unwrap_or_default();
    let pages = rows(root, database)?.into_iter().map(|p| (p, false));
    for (path, is_template) in pages.chain(templates.into_iter().map(|p| (p, true))) {
        let Ok(text) = std::fs::read_to_string(root.join(&path)) else {
            continue;
        };
        let result = if is_template {
            render::with_variables_masked(&text, &change)
        } else {
            change(&text)
        };
        let next = match result {
            Ok(next) => next,
            Err(Refusal::Unreadable)
                if !frontmatter::split(&text).is_some_and(|s| s.yaml.contains(property)) =>
            {
                continue
            }
            Err(refusal) => return Err(frontmatter_refused(author, refusal, &path)),
        };
        if next == text {
            continue;
        }
        if outside.contains(&path) {
            return Err(row_outside_changed(author, &path));
        }
        changed.push(NewText {
            path,
            before: text,
            after: next.into_bytes(),
        });
    }
    return Ok(changed);
}

/// A database's rows: the pages directly in its folder, sorted
fn rows(root: &Path, database: &str) -> Result<Vec<String>, KiokuError> {
    let entries = std::fs::read_dir(root.join(database))
        .map_err(|e| format!("Can't read {database}: {e}"))?;
    let mut rows: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
        .map(|entry| entry.file_name().to_string_lossy().to_string())
        .filter(|name| !name.starts_with('.') && is_page(&name))
        .map(|name| format!("{database}/{name}"))
        .collect();
    rows.sort();
    return Ok(rows);
}

/// A revert's step: it recorded the file itself, so the file is only reported
fn reverted(path: String, discarded: Discarded) -> Step {
    return Step {
        done: Done::Reverted(discarded),
        touched: vec![Touched {
            path,
            found: None,
            record: false,
            kept: None,
            written: None,
        }],
    };
}

// MARK: - Helpers

fn resolve(root: &Path, path: &str) -> Result<std::path::PathBuf, KiokuError> {
    return files::resolve(root, path).map_err(KiokuError::invalid);
}

/// A file's blob id before an agent's op, for its credit; not needed for the person's
fn found(root: &Path, author: &Author, path: &str) -> Result<Option<String>, KiokuError> {
    return match author {
        Author::You => Ok(None),
        Author::Agent { .. } => Ok(agent_edits::disk_blob(root, path)?),
    };
}

/// An outside change refusing a property edit, which the person can make from a table, so it names the row
fn row_outside_changed(author: &Author, path: &str) -> KiokuError {
    return match author {
        Author::You => KiokuError::new(
            ErrorKind::OutsideChanged,
            format!(
                "{} changed outside Kioku. Review the change first.",
                stem_of(path)
            ),
        ),
        Author::Agent { .. } => refused(author, ErrorKind::OutsideChanged, path),
    };
}

/// A frontmatter that can't be changed, naming the page by its title for the person and by its path for an agent
fn frontmatter_refused(author: &Author, refusal: Refusal, path: &str) -> KiokuError {
    let name = match author {
        Author::You => stem_of(path),
        Author::Agent { .. } => path,
    };
    return KiokuError::invalid(format_words::refusal(refusal, name));
}

/// A folder's delete refused for what Kioku doesn't list in it, which Changes couldn't bring back
fn holds_unlisted(author: &Author, path: &str, unlisted: &[String]) -> KiokuError {
    let mut names = unlisted
        .iter()
        .take(3)
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    if unlisted.len() > 3 {
        names = format!("{names} and {} more", unlisted.len() - 3);
    }
    let message = match author {
        Author::You => format!(
            "{} holds {names}, which Kioku doesn't show and couldn't bring back, so it wasn't deleted. Move that out of the folder first.",
            stem_of(path)
        ),
        Author::Agent { .. } => format!(
            "{path} holds {names}, which Kioku doesn't list and couldn't bring back, so it wasn't deleted. Ask the person to move that out first."
        ),
    };
    return KiokuError::invalid(message);
}

/// A refusal, worded for the person in the app or for the agent that made the call
fn refused(author: &Author, kind: ErrorKind, path: &str) -> KiokuError {
    let is_agent = matches!(author, Author::Agent { .. });
    let message = match (kind, is_agent) {
        (ErrorKind::OutsideChanged, false) => {
            "This page changed outside Kioku. Review the change first.".to_string()
        }
        (ErrorKind::OutsideChanged, true) => format!(
            "{path} has a change made outside Kioku that waits for the person's review. It can't be changed until they keep or discard it."
        ),
        (ErrorKind::ChangedSinceRead, false) => "This changed since it was read, and the edit overlaps those changes. It shows what is there now; make the edit again.".to_string(),
        (ErrorKind::ChangedSinceRead, true) => format!(
            "{path} changed since you read it, and your edit overlaps those changes. Read it again and redo the edit."
        ),
        (ErrorKind::CreatedMeanwhile, false) => {
            "A file with this name was made meanwhile, so it was left as it is.".to_string()
        }
        (ErrorKind::CreatedMeanwhile, true) => {
            format!("{path} already exists. Use edit_page to change it.")
        }
        (ErrorKind::DeletedSinceRead, false) => "This was deleted since it was read.".to_string(),
        (ErrorKind::DeletedSinceRead, true) => {
            format!("{path} was deleted since you read it. list_pages shows what exists.")
        }
        (ErrorKind::NotFound, false) => format!("{path} isn't there any more."),
        (ErrorKind::NotFound, true) => {
            format!("No page at {path}. list_pages shows what exists.")
        }
        (_, _) => path.to_string(),
    };
    return KiokuError::new(kind, message);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::agents::mcp::{
        self, CreatePageArgs, EditPageArgs, ReadPageArgs, RenamePageArgs,
    };
    use crate::modules::changes::commands::{bring_back, changes, discard_change, revert_change};
    use crate::modules::database::commands::{rename_option, SchemaEdit};
    use crate::modules::files::commands::read_text;
    use crate::modules::history::commands::{make_version, switch_branch};
    use crate::modules::pages::commands::{add_file, set_property_type, write_text};
    use crate::modules::pages::commands::{place_path, remove_path, rename_path};
    use crate::modules::testing::{
        agent, agent_writes, origin_of, read, saved_plan, workspace, PLAN,
    };
    use std::path::PathBuf;

    /// An agent's `read_page`, for its base_id
    fn base_id(root: &Path, path: &str) -> String {
        let page = mcp::read_page(
            root,
            ReadPageArgs {
                path: path.to_string(),
            },
        )
        .unwrap();
        let page: serde_json::Value = serde_json::from_str(&page).unwrap();
        return page["base_id"].as_str().unwrap().to_string();
    }

    /// An agent's edit of `path` to `text`, made from the page as it was when `base_id` was read
    fn agent_edit(
        root: &Path,
        session: &str,
        path: &str,
        base_id: String,
        text: String,
    ) -> Result<String, String> {
        return mcp::edit_page(
            root,
            &agent(session),
            EditPageArgs {
                path: path.to_string(),
                base_id,
                edits: None,
                allow_removing: None,
                text: Some(text),
                properties: None,
                reason: "Done".to_string(),
                summary: None,
            },
        );
    }

    fn outside_paths(root: &str) -> Vec<String> {
        return changes(root.to_string())
            .unwrap()
            .into_iter()
            .filter(|c| c.change.origin == trust::Origin::Outside)
            .map(|c| c.change.path)
            .collect();
    }

    #[test]
    fn a_folder_with_hidden_files_or_a_nested_repository_isnt_deleted() {
        let (dir, root) = workspace();
        let at = |rel: &str| dir.path().join(rel);
        std::fs::create_dir_all(at("Trip/.obsidian")).unwrap();
        std::fs::create_dir_all(at("Trip/Code")).unwrap();
        std::fs::write(at("Trip/.obsidian/app.json"), "{}").unwrap();
        std::fs::write(at("Trip/.DS_Store"), "").unwrap();
        write_text(root.clone(), "Trip/Plan.md".into(), "Go\n".into(), None).unwrap();
        git::run_ok(&at("Trip/Code"), &["init", "-q"]).unwrap();

        let refused = remove_path(root.clone(), "Trip".into()).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert!(
            refused
                .message
                .starts_with("Trip holds Trip/.obsidian, Trip/Code/.git,"),
            "{}",
            refused.message
        );
        assert!(at("Trip/.obsidian/app.json").is_file());

        // `.DS_Store` alone doesn't hold a delete up
        std::fs::remove_dir_all(at("Trip/.obsidian")).unwrap();
        std::fs::remove_dir_all(at("Trip/Code")).unwrap();
        remove_path(root, "Trip".into()).unwrap();
        assert!(!at("Trip").exists());
    }

    /// Makes a file and its folder unwritable, so writing the file fails whether it is written in place or through
    /// a file beside it. `writable` undoes it.
    fn unwritable(dir: &tempfile::TempDir, file: &str) {
        use std::os::unix::fs::PermissionsExt;
        let set = |path: &Path, mode: u32| {
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
        };
        let path = dir.path().join(file);
        set(&path, 0o444);
        set(path.parent().unwrap(), 0o555);
    }

    fn writable(dir: &tempfile::TempDir, file: &str) {
        use std::os::unix::fs::PermissionsExt;
        let set = |path: &Path, mode: u32| {
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
        };
        let path = dir.path().join(file);
        set(path.parent().unwrap(), 0o755);
        set(&path, 0o644);
    }

    #[test]
    fn a_rename_that_fails_partway_leaves_every_file_as_it_was() {
        let (dir, root) = workspace();
        let later = "Notes/Later.md";
        write_text(root.clone(), later.into(), "See [[Health]].\n".into(), None).unwrap();
        let paths = ["Pillars/Health.md", "Goals/Squat.md", "Journal.md", later];
        let before: Vec<String> = paths.iter().map(|path| read(&dir, path)).collect();

        // The rename moves the page, then rewrites the links in Goals/Squat.md, Journal.md and last Notes/Later.md
        unwritable(&dir, later);
        let refused = rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        );
        writable(&dir, later);

        let refused = refused.unwrap_err().message;
        assert!(refused.contains(later), "{refused}");
        let after: Vec<String> = paths.iter().map(|path| read(&dir, path)).collect();
        assert_eq!(after, before);
        assert!(!dir.path().join("Pillars/Body.md").exists());
        assert!(outside_paths(&root).is_empty());
    }

    #[test]
    fn an_option_rename_changes_the_rows_and_the_schema_together_or_none_of_them() {
        let (dir, root) = workspace();
        let template = "Goals/_templates/Quarter.md";
        write_text(
            root.clone(),
            template.into(),
            "---\nTerm: Short\n---\n".into(),
            None,
        )
        .unwrap();
        let base = read(&dir, "Goals/database.yaml");
        let text = format!("{base}  - name: Term\n    type: select\n    options: [Near, Long]\n");
        let rename = || {
            let schema = SchemaEdit {
                text: text.clone(),
                base: base.clone(),
            };
            return rename_option(
                root.clone(),
                "Goals".into(),
                "Term".into(),
                "Short".into(),
                Some("Near".into()),
                Some(schema),
            );
        };
        let paths = [
            "Goals/Squat.md",
            "Goals/Run.md",
            template,
            "Goals/database.yaml",
        ];
        let before: Vec<String> = paths.iter().map(|path| read(&dir, path)).collect();

        // The rows are written first, then the template, which fails, so the schema is never written
        unwritable(&dir, template);
        let refused = rename();
        writable(&dir, template);
        let refused = refused.unwrap_err().message;
        assert!(refused.contains(template), "{refused}");
        let after: Vec<String> = paths.iter().map(|path| read(&dir, path)).collect();
        assert_eq!(after, before);

        let renamed = rename().unwrap();
        assert_eq!(
            renamed,
            vec!["Goals/Squat.md".to_string(), template.to_string()]
        );
        assert!(read(&dir, "Goals/Squat.md").contains("Term: Near\n"));
        assert_eq!(read(&dir, "Goals/database.yaml"), text);
        assert!(outside_paths(&root).is_empty());
    }

    #[test]
    fn hidden_files_are_refused() {
        let (dir, root) = workspace();
        let config = read(&dir, ".git/config");
        let changed = format!("{config}[core]\n\tfsmonitor = true\n");
        let refused = write_text(
            root.clone(),
            ".git/config".into(),
            changed,
            Some(config.clone()),
        )
        .unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        // No version has it, so a revert would have removed it
        assert!(revert_change(root.clone(), ".git/config".into()).is_err());
        assert!(rename_path(root.clone(), "Journal.md".into(), ".Journal.md".into()).is_err());
        assert_eq!(read(&dir, ".git/config"), config);

        std::fs::write(dir.path().join(".gitignore"), ".DS_Store\n").unwrap();
        let mine = write_text(root.clone(), ".gitignore".into(), "*\n".into(), None).unwrap_err();
        assert_eq!(mine.kind, ErrorKind::Invalid);
        let by_agent = Author::Agent {
            agent: agent("s1"),
            reason: "Why".to_string(),
            summary: None,
        };
        let write = Op::Write {
            path: ".gitignore".to_string(),
            text: "*\n".to_string(),
            base: Base::Text(".DS_Store\n".to_string()),
            merge: Merge::Refuse,
        };
        let refused = apply_one(dir.path(), &by_agent, write).unwrap_err();
        assert_eq!(refused.message, ".gitignore is hidden from agents");
        assert_eq!(read(&dir, ".gitignore"), ".DS_Store\n");
    }

    #[test]
    fn undoing_a_delete_brings_back_each_file_as_it_was_and_leaves_one_made_since() {
        let (dir, root) = workspace();
        write_text(root.clone(), "Trip/Plan.md".into(), "Tent\n".into(), None).unwrap();
        make_version(root.clone(), Some("Start".into())).unwrap();
        let base = Some("Tent\n".to_string());
        write_text(
            root.clone(),
            "Trip/Plan.md".into(),
            "Tent and stove\n".into(),
            base,
        )
        .unwrap();
        // An image pasted since the version, with bytes that aren't UTF-8
        let photo = vec![0x89, 0x50, 0x4e, 0x47, 0xff, 0x00];
        add_file(
            root.clone(),
            "Trip".into(),
            "photo.png".into(),
            photo.clone(),
        )
        .unwrap();
        write_text(
            root.clone(),
            "Trip/Today.md".into(),
            "Packed\n".into(),
            None,
        )
        .unwrap();
        remove_path(root.clone(), "Trip".into()).unwrap();

        // A page made again meanwhile stays as it is
        write_text(root.clone(), "Trip/Today.md".into(), "Other\n".into(), None).unwrap();
        let paths = ["Trip/Plan.md", "Trip/photo.png", "Trip/Today.md"].map(String::from);
        let back = bring_back(root.clone(), paths.to_vec()).unwrap();

        assert_eq!(
            back,
            vec!["Trip/Plan.md".to_string(), "Trip/photo.png".to_string()]
        );
        assert_eq!(read(&dir, "Trip/Plan.md"), "Tent and stove\n");
        assert_eq!(
            std::fs::read(dir.path().join("Trip/photo.png")).unwrap(),
            photo
        );
        assert_eq!(read(&dir, "Trip/Today.md"), "Other\n");
        assert!(outside_paths(&root).is_empty());
    }

    #[test]
    fn interleaved_app_and_agent_ops_lose_nothing() {
        let (dir, root) = workspace();
        let lines: Vec<String> = (0..8).map(|i| format!("line {i}")).collect();
        // Two untouched lines between edited ones, so edits of different lines merge
        let text = lines.join("\n\n\n") + "\n";
        write_text(root.clone(), "Log.md".into(), text, None).unwrap();
        make_version(root.clone(), Some("Start".into())).unwrap();

        // Even threads are the app, odd ones agents through `kioku mcp`'s tools. Each makes a page of its own, then
        // edits its line of Log.md as read-modify-write from a base, retried from a fresh read when refused for
        // overlapping a write that landed meanwhile.
        let threads: Vec<_> = (0..8)
            .map(|i| {
                let root = root.clone();
                std::thread::spawn(move || {
                    let dir = PathBuf::from(&root);
                    let session = format!("s{i}");
                    let page = format!("Notes/Page {i}.md");
                    if i % 2 == 0 {
                        write_text(root.clone(), page, format!("By the app {i}\n"), None).unwrap();
                    } else {
                        let create = CreatePageArgs {
                            path: Some(page),
                            database: None,
                            title: None,
                            properties: None,
                            body: Some(format!("By an agent {i}\n")),
                            reason: "Start it".to_string(),
                            summary: None,
                        };
                        mcp::create_page(&dir, &agent(&session), create).unwrap();
                    }
                    for _ in 0..50 {
                        // An agent's base is read before the text it edits, as `read_page` gives both, so a write
                        // landing between the two merges with the edit rather than being written over
                        let base = (i % 2 == 1).then(|| base_id(&dir, "Log.md"));
                        let before = read_text(root.clone(), "Log.md".into()).unwrap();
                        let next =
                            before.replace(&format!("line {i}\n"), &format!("line {i} done\n"));
                        let done = if i % 2 == 0 {
                            write_text(root.clone(), "Log.md".into(), next, Some(before)).is_ok()
                        } else {
                            agent_edit(&dir, &session, "Log.md", base.unwrap_or_default(), next)
                                .is_ok()
                        };
                        if done {
                            return;
                        }
                    }
                    panic!("line {i} was never written");
                })
            })
            .collect();
        for thread in threads {
            thread.join().unwrap();
        }

        let text = read(&dir, "Log.md");
        for i in 0..8 {
            assert!(
                text.contains(&format!("line {i} done\n")),
                "line {i}: {text}"
            );
            let page = read(&dir, &format!("Notes/Page {i}.md"));
            assert!(page.ends_with(&format!(" {i}\n")), "{page}");
        }
        // The app's writes and the agents' are all recorded, so nothing is an outside change, and each agent's
        // session is credited with its page and its line
        assert!(outside_paths(&root).is_empty());
        let log = changes(root.clone())
            .unwrap()
            .into_iter()
            .find(|c| c.change.path == "Log.md")
            .unwrap();
        assert_eq!(log.agents.len(), 4);
        let credited = agent_edits::attribution(dir.path()).unwrap();
        assert_eq!(credited["Notes/Page 1.md"][0].session, "s1");
        assert!(!credited.contains_key("Notes/Page 0.md"));
    }

    #[test]
    fn an_agents_rename_rewrites_links_and_credits_them_to_the_agent() {
        let (dir, root) = workspace();
        make_version(root.clone(), Some("Start".into())).unwrap();

        let answer = mcp::rename_page(
            dir.path(),
            &agent("s1"),
            RenamePageArgs {
                path: "Pillars/Health.md".to_string(),
                to: "Pillars/Body.md".to_string(),
                reason: "A clearer name".to_string(),
                summary: None,
            },
        )
        .unwrap();

        assert!(
            answer.starts_with(
                "Renamed to Pillars/Body.md. 2 other files now point at the new place."
            ),
            "{answer}"
        );
        assert_eq!(
            read(&dir, "Goals/Squat.md"),
            "---\nPillar: \"[[Pillars/Body]]\"\nTerm: Short\n---\nFor [[Pillars/Body#Strength]].\n"
        );
        assert_eq!(
            read(&dir, "Journal.md"),
            "Felt good, see [[Pillars/Body|my health]] and [[Pillars/Body]].\n"
        );
        // Every file the rename touched is the agent's change, none an outside one
        assert!(outside_paths(&root).is_empty());
        let credited = agent_edits::attribution(dir.path()).unwrap();
        for path in [
            "Pillars/Health.md",
            "Pillars/Body.md",
            "Goals/Squat.md",
            "Journal.md",
        ] {
            assert_eq!(
                credited[path][0].reasons,
                vec!["A clearer name".to_string()]
            );
        }
        // Discarding the agent's change to a linking page puts its old link back
        discard_change(root.clone(), "Journal.md".into()).unwrap();
        assert_eq!(
            read(&dir, "Journal.md"),
            "Felt good, see [[Pillars/Health|my health]] and [[Health]].\n"
        );
    }

    #[test]
    fn each_refusal_has_its_kind() {
        let (dir, root) = saved_plan();
        let you = |op: Op| apply_one(dir.path(), &Author::You, op).unwrap_err().kind;
        let write = |path: &str, base: Base, merge: Merge| Op::Write {
            path: path.to_string(),
            text: PLAN.replace("One", "One mine"),
            base,
            merge,
        };
        let from_plan = || Base::Text(PLAN.to_string());
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &PLAN.replace("One", "One agent"),
        );

        // An edit of the lines an agent wrote since the read, and with `Merge::Never` one of other lines too
        assert_eq!(
            you(write("Plan.md", from_plan(), Merge::Refuse)),
            ErrorKind::ChangedSinceRead
        );
        let elsewhere = Op::Write {
            path: "Plan.md".to_string(),
            text: PLAN.replace("Four", "Four mine"),
            base: from_plan(),
            merge: Merge::Never,
        };
        assert_eq!(you(elsewhere), ErrorKind::ChangedSinceRead);
        // A page to make that is there, and a rename onto it
        assert_eq!(
            you(write("Plan.md", Base::New, Merge::Refuse)),
            ErrorKind::CreatedMeanwhile
        );
        let onto = Op::Rename {
            from: "Journal.md".to_string(),
            to: "Plan.md".to_string(),
        };
        assert_eq!(you(onto), ErrorKind::CreatedMeanwhile);
        // A page renamed to a name without `.md`, which would make it a file that is no page
        let unpaged = Op::Rename {
            from: "Journal.md".to_string(),
            to: "Journal".to_string(),
        };
        assert_eq!(you(unpaged), ErrorKind::Invalid);
        // A page deleted since it was read, and one never there
        assert_eq!(
            you(write("Gone.md", from_plan(), Merge::Refuse)),
            ErrorKind::DeletedSinceRead
        );
        let missing = Op::Delete {
            path: "Gone.md".to_string(),
        };
        assert_eq!(you(missing), ErrorKind::NotFound);
        // A page changed outside Kioku, for the person and for an agent, each in their words
        std::fs::write(dir.path().join("Journal.md"), "From another app\n").unwrap();
        let journal = || {
            let base = Base::Text("From another app\n".to_string());
            return write("Journal.md", base, Merge::Refuse);
        };
        assert_eq!(you(journal()), ErrorKind::OutsideChanged);
        let by_agent = Author::Agent {
            agent: agent("s1"),
            reason: "Why".to_string(),
            summary: None,
        };
        let refused = apply_one(dir.path(), &by_agent, journal()).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::OutsideChanged);
        assert!(
            refused.message.contains("waits for the person's review"),
            "{}",
            refused.message
        );
        // A path out of the workspace, and a revert by an agent
        assert_eq!(
            you(write("../Out.md", Base::New, Merge::Refuse)),
            ErrorKind::Invalid
        );
        let revert = Op::Revert {
            path: "Plan.md".to_string(),
            scope: Revert::All,
        };
        let refused = apply_one(dir.path(), &by_agent, revert).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        // The file system and git refusing
        std::fs::write(dir.path().join("Blocker"), "a file\n").unwrap();
        assert_eq!(
            you(write("Blocker/Page.md", Base::New, Merge::Refuse)),
            ErrorKind::Io
        );
        std::fs::remove_file(dir.path().join("Blocker")).unwrap();
        std::fs::write(
            dir.path().join("Journal.md"),
            "Felt good, see [[Pillars/Health|my health]] and [[Health]].\n",
        )
        .unwrap();
        make_version(root.clone(), None).unwrap();
        let switched = switch_branch(root.clone(), "no-such-branch".into()).unwrap_err();
        assert_eq!(switched.kind, ErrorKind::Git);
        // Nothing refused was written
        assert_eq!(read(&dir, "Plan.md"), PLAN.replace("One", "One agent"));
        assert!(!dir.path().join("Gone.md").exists());
    }

    #[test]
    fn ops_run_in_order_and_stop_at_the_first_refusal() {
        let (dir, root) = workspace();
        let ops = vec![
            Op::Write {
                path: "A.md".to_string(),
                text: "a\n".to_string(),
                base: Base::New,
                merge: Merge::Refuse,
            },
            Op::Rename {
                from: "A.md".to_string(),
                to: "B.md".to_string(),
            },
            Op::Delete {
                path: "Gone.md".to_string(),
            },
            Op::Write {
                path: "C.md".to_string(),
                text: "c\n".to_string(),
                base: Base::New,
                merge: Merge::Refuse,
            },
        ];
        let refused = apply(dir.path(), &Author::You, ops).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::NotFound);
        assert_eq!(read(&dir, "B.md"), "a\n");
        assert!(!dir.path().join("C.md").exists());
        assert_eq!(origin_of(&root, "B.md"), Some(trust::Origin::You));
        // The app's rename command is the same op
        rename_path(root.clone(), "B.md".into(), "D.md".into()).unwrap();
        assert_eq!(read(&dir, "D.md"), "a\n");
    }

    #[test]
    fn a_new_database_reads_as_one_with_a_table_view_and_takes_a_title() {
        use crate::modules::database::commands::read_database;
        use crate::modules::pages::commands::{create_database, retitle_page};
        let (dir, root) = workspace();
        // Inside a page, in its folder of subpages, and under a free name
        let first = create_database(root.clone(), "Journal".into(), "".into(), None).unwrap();
        let second = create_database(root.clone(), "Journal".into(), "".into(), None).unwrap();
        assert_eq!(first, "Journal/untitled");
        assert_eq!(second, "Journal/untitled-2");
        let database = read_database(root.clone(), first.clone()).unwrap();
        assert!(database.properties.is_empty());
        assert_eq!(database.views.len(), 1);
        assert_eq!(database.views[0].name, "Table");
        assert!(database.diagnostics.is_empty());
        assert_eq!(
            origin_of(&root, "Journal/untitled/database.yaml"),
            Some(trust::Origin::You)
        );
        assert_eq!(
            read(&dir, "Journal/untitled/database.yaml"),
            "$kioku: database@1\ntitle: \"\"\nviews:\n  - name: Table\n    type: table\n"
        );
        // Its title goes into its file and renames the folder and the link line that names it, and the title it has
        // leaves it as it is
        let journal = read(&dir, "Journal.md");
        let linked = format!("{journal}\n[[Journal/untitled]]\n");
        write_text(
            root.clone(),
            "Journal.md".into(),
            linked,
            Some(journal.clone()),
        )
        .unwrap();
        let renamed = retitle_page(root.clone(), first, "Reading list".into()).unwrap();
        assert_eq!(renamed.path, "Journal/reading-list");
        assert_eq!(
            read(&dir, "Journal.md"),
            format!("{journal}\n[[Journal/reading-list]]\n")
        );
        assert!(
            read(&dir, "Journal/reading-list/database.yaml").contains("\ntitle: Reading list\n")
        );
        let moved = read_database(root.clone(), renamed.path).unwrap();
        assert_eq!(moved.views[0].name, "Table");
        let kept = retitle_page(root.clone(), second.clone(), "".into()).unwrap();
        assert_eq!(kept.path, second);
        // A plain folder isn't retitled
        std::fs::create_dir(dir.path().join("Plain")).unwrap();
        assert!(retitle_page(root, "Plain".into(), "Other".into()).is_err());
    }

    #[test]
    fn typing_saved_from_before_a_retitle_keeps_the_new_title_above_a_changed_first_line() {
        use crate::modules::pages::commands::{retitle_page, save_page};
        let (dir, root) = workspace();
        write_text(
            root.clone(),
            "Blocks.md".into(),
            "cks\n\nOne\n".into(),
            None,
        )
        .unwrap();
        let moved = retitle_page(root.clone(), "Blocks.md".into(), "Blo".into()).unwrap();
        assert_eq!(moved.path, "blo.md");
        // The window's save, made from the text it read before the retitle
        let wrote = save_page(
            root,
            "blo.md".into(),
            "Xcks\n\nOne\n".into(),
            Some("cks\n\nOne\n".into()),
        )
        .unwrap();
        assert_eq!(wrote, Wrote::Merged);
        assert_eq!(read(&dir, "blo.md"), "---\ntitle: Blo\n---\nXcks\n\nOne\n");
    }

    #[test]
    fn a_duplicated_database_copies_its_files_and_templates_under_a_free_name() {
        use crate::modules::pages::commands::{create_database, duplicate_path};
        let (dir, root) = workspace();
        let books = create_database(root.clone(), "".into(), "Books".into(), None).unwrap();
        assert_eq!(books, "books");
        std::fs::write(dir.path().join("books/piranesi.md"), "Halls.\n").unwrap();
        std::fs::create_dir(dir.path().join("books/piranesi")).unwrap();
        std::fs::write(dir.path().join("books/piranesi/cover.png"), [1u8, 2, 3]).unwrap();
        std::fs::create_dir_all(dir.path().join("books/_templates")).unwrap();
        std::fs::write(dir.path().join("books/_templates/review.md"), "Verdict:\n").unwrap();
        let copy = duplicate_path(root.clone(), books.clone()).unwrap();
        // Under a free name, its title numbered as its name is, so the two read apart
        assert_eq!(copy, "books-2");
        assert_eq!(read(&dir, "books-2/piranesi.md"), "Halls.\n");
        assert_eq!(
            read(&dir, "books-2/database.yaml"),
            read(&dir, "books/database.yaml").replace("title: Books\n", "title: Books 2\n")
        );
        assert!(read(&dir, "books/database.yaml").contains("title: Books\n"));
        assert_eq!(
            std::fs::read(dir.path().join("books-2/piranesi/cover.png")).unwrap(),
            vec![1u8, 2, 3]
        );
        assert_eq!(read(&dir, "books-2/_templates/review.md"), "Verdict:\n");
        assert_eq!(read(&dir, "books/_templates/review.md"), "Verdict:\n");
        assert_eq!(duplicate_path(root.clone(), books).unwrap(), "books-3");
        std::fs::create_dir(dir.path().join("Plain")).unwrap();
        assert!(duplicate_path(root, "Plain".into()).is_err());
    }

    #[test]
    fn a_duplicated_page_copies_its_subpages_and_points_its_links_and_order_at_them() {
        use crate::modules::pages::commands::duplicate_path;
        let (dir, root) = workspace();
        let list = "---\norder:\n  - Fuses\n  - Inverter notes\n---\n![Wiring](Van%20list/wiring.png)\n\n[[Van list/Inverter notes]]\n\n[[Van list/Fuses|fuses]] and [[Elsewhere]]\n";
        for (path, text) in [
            (
                "Projects.md",
                "---\norder:\n  - Van list\n  - Garden\n---\n",
            ),
            ("Projects/Van list.md", list),
            ("Projects/Van list/Inverter notes.md", "Pure sine.\n"),
            (
                "Projects/Van list/Fuses.md",
                "Back to [[Projects/Van list]].\n",
            ),
            ("Projects/Van list/wiring.png", "png"),
            ("Projects/Garden.md", "Beds.\n"),
            ("Elsewhere.md", "See [[Projects/Van list/Fuses]].\n"),
        ] {
            write_text(root.clone(), path.into(), text.into(), None).unwrap();
        }
        let copy = duplicate_path(root.clone(), "Projects/Van list.md".into()).unwrap();
        assert_eq!(copy, "Projects/Van list-2.md");
        let copied = read(&dir, "Projects/Van list-2.md");
        assert!(
            copied.contains("![Wiring](Van%20list-2/wiring.png)"),
            "{copied}"
        );
        // Its links into what it copied name the copies, by their full path
        assert!(
            copied.contains("[[Projects/Van list-2/Inverter notes]]"),
            "{copied}"
        );
        assert!(
            copied.contains("[[Projects/Van list-2/Fuses|fuses]]"),
            "{copied}"
        );
        assert!(copied.contains("[[Elsewhere]]"), "{copied}");
        assert!(
            copied.contains("  - Fuses\n  - Inverter notes\n"),
            "{copied}"
        );
        assert_eq!(
            read(&dir, "Projects/Van list-2/Inverter notes.md"),
            "Pure sine.\n"
        );
        assert_eq!(
            read(&dir, "Projects/Van list-2/Fuses.md"),
            "Back to [[Projects/Van list-2]].\n"
        );
        assert!(dir.path().join("Projects/Van list-2/wiring.png").is_file());
        // The original and the pages linking to it stay as they were
        assert_eq!(read(&dir, "Projects/Van list.md"), list);
        assert_eq!(
            read(&dir, "Elsewhere.md"),
            "See [[Projects/Van list/Fuses]].\n"
        );
        // Right after the original in the parent's order
        assert_eq!(
            read(&dir, "Projects.md"),
            "---\norder:\n  - Van list\n  - Van list-2\n  - Garden\n---\n"
        );
    }

    fn set_mode(path: &Path, mode: u32) {
        let mut permissions = std::fs::metadata(path).unwrap().permissions();
        std::os::unix::fs::PermissionsExt::set_mode(&mut permissions, mode);
        std::fs::set_permissions(path, permissions).unwrap();
    }

    #[test]
    fn a_delete_answers_its_files_and_one_the_disk_stops_halfway_records_what_is_gone() {
        let (dir, root) = workspace();
        let files = [
            "Trip/Days/One.md",
            "Trip/Days/Two.md",
            "Trip/Locked/Map.md",
            "Trip/Plan.md",
        ];
        for rel in files {
            write_text(root.clone(), rel.into(), format!("{rel}\n"), None).unwrap();
        }
        let locked = dir.path().join("Trip/Locked");
        set_mode(&locked, 0o555);

        let failed = remove_path(root.clone(), "Trip".into());

        set_mode(&locked, 0o755);
        assert!(failed.is_err());
        assert!(dir.path().join("Trip/Locked/Map.md").exists());
        // What is gone waits in Changes as deleted, and what is left as it was, so nothing is an outside change
        assert!(outside_paths(&root).is_empty());
        let gone: Vec<String> = files
            .iter()
            .filter(|rel| !dir.path().join(rel).exists())
            .map(|rel| rel.to_string())
            .collect();
        bring_back(root.clone(), gone).unwrap();
        for rel in files {
            assert_eq!(read(&dir, rel), format!("{rel}\n"));
        }

        let mut deleted = remove_path(root.clone(), "Trip".into()).unwrap();
        deleted.sort();
        assert_eq!(deleted, files);
        bring_back(root.clone(), deleted).unwrap();
        assert_eq!(read(&dir, "Trip/Locked/Map.md"), "Trip/Locked/Map.md\n");
    }

    #[test]
    fn a_sidebar_move_whose_order_cant_be_written_stays_recorded() {
        let (dir, root) = workspace();
        let trips = "---\norder: [Lisbon]\n---\nTrips\n";
        write_text(root.clone(), "Trips.md".into(), trips.into(), None).unwrap();
        write_text(
            root.clone(),
            "Trips/Lisbon.md".into(),
            "Lisbon\n".into(),
            None,
        )
        .unwrap();
        write_text(root.clone(), "Porto.md".into(), "Porto\n".into(), None).unwrap();
        let holder = dir.path().join("Trips.md");
        set_mode(&holder, 0o444);

        let failed = place_path(
            root.clone(),
            "Porto.md".into(),
            "Trips".into(),
            vec!["Lisbon".into()],
            Some(0),
        );

        set_mode(&holder, 0o644);
        assert!(failed.is_err());
        assert_eq!(read(&dir, "Trips/Porto.md"), "Porto\n");
        assert_eq!(read(&dir, "Trips.md"), trips);
        assert!(outside_paths(&root).is_empty());
    }

    #[test]
    fn a_property_type_is_kept_in_kioku_yaml_and_its_undo_puts_the_entry_back() {
        let (dir, root) = workspace();
        let to = |kind: &str| TypeChange::Type { to: kind.into() };

        let before = set_property_type(root.clone(), "Due".into(), to("date")).unwrap();

        assert_eq!(before.0, None);
        assert!(read(&dir, "kioku.yaml").contains("properties:\n  Due: date\n"));
        let refused = set_property_type(root.clone(), "Due".into(), to("relation")).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        let undo = TypeChange::Entry { entry: before.0 };
        set_property_type(root.clone(), "Due".into(), undo).unwrap();
        assert!(!read(&dir, "kioku.yaml").contains("properties"));
    }
}
