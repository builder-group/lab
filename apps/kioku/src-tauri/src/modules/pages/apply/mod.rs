//! The one way Kioku changes a workspace's files: `apply(root, author, ops)`, for the app's commands and the tools of
//! `kioku mcp` alike.
//!
//! Each op runs under the workspace's lock (`environment::workspace::locked`), from its checks to its records:
//!
//! - **Checks.** A change made outside Kioku in a file the op touches is credited to Outside Kioku first, so recording
//!   the write never makes that change the author's (`agent_edits::credit_outside_at`). A write made from a base that is no longer the file merges three ways with
//!   what is there, a YAML file's by entries where the lines touch, and is refused where both change the same
//!   thing, so no write overwrites one it didn't see. `Merge` says how a write takes an overlap. A `database.yaml` or `kioku.yaml` must stay one Kioku
//!   reads, see `check_config`. No op changes a hidden path, see `refuse_hidden`.
//! - **Change.** Write, add, rename or move (as one change with what belongs to it and what points at it, see
//!   `pages::rename`), delete or revert,
//!   or change properties line by line through `kioku_format::frontmatter`, or blocks that refer to blocks, anchored,
//!   synced and unsynced through `pages::blocks`: of one page, or a property's or option's name
//!   in every row of a database at once, or a `database.yaml` line by line through `database::edit`. A rename that fails partway, of a page or across a database, undoes the
//!   steps before it.
//! - **Records.** Every file it changed is recorded as trusted (`files::trust`), so it is no outside change, and for
//!   an agent credited to its session with its reason (`changes::agent_edits`). A file is recorded by the bytes the
//!   op wrote, not read back, so another app's write right after it stays an outside change.
//! - **Event.** `FilesChanged` names the files, for the window. Each file is also known to the workspace's watcher
//!   as written, so the watcher doesn't report it as changed outside (`files::watcher::wrote`), but does report
//!   another app's write after it.
//!
//! A workspace whose `kioku.yaml` names a newer format than this build reads is read-only: every op is refused, see
//! `files::version`.
//!
//! Ops of one call run in order and stop at the first refusal; the ops before it stay applied and recorded. An op that
//! fails after it changed files, such as a delete the disk stopped halfway, is recorded for what it did, so nothing is
//! gone without a way back, see `Failed`.

mod blocks;
mod properties;
mod relocate;
mod remove;
mod settings;
mod write;

pub use properties::{related_rows, with_properties, written_values};

use crate::common::timing::lap;
use crate::common::{ErrorKind, KiokuError};
use crate::environment::{events, workspace};
use crate::modules::apps;
use crate::modules::changes::agent_edits::{self, Agent};
use crate::modules::database::edit::TypeChange;
use crate::modules::database::edit::{DatabaseEdit, DatabaseEdited, ViewBlockEdit};
use crate::modules::database::new_row::RowLink;
use crate::modules::files::{self, trust, version, watcher, FilesChanged};
use crate::modules::pages::rename as pages_rename;
use crate::modules::trash;
use kioku_format::names::stem_of;
use kioku_markdown::Span;
use properties::{edit_database, link, rename_option, rename_property, set_properties};
use relocate::{
    duplicate, move_into, name_by_title, new_title, new_title_in, place, put_last, rename, retitle,
    with_title, write_with_title,
};
use remove::{delete, restore, revert_changes, undiscard};
use serde::Serialize;
use serde_json::{Map, Value};
use settings::{set_favorite, set_property_type, set_settings};
use std::collections::HashSet;
use std::path::Path;
use write::{add, create, create_database, write};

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
    /// `-2` added when that name or its folder of subpages is taken there, or at `at`, a path the caller named, such
    /// as a template's page for its day, refused when a file is there. With `last_among`, the names of the rest of
    /// what is in `folder` as the sidebar shows them, it goes last in the folder's `order:`, as Notion puts a new page
    /// at the end; a folder that keeps no order lists it by title. A row of the database at `folder` gets each of
    /// `links` as `Link` adds one, in the same op, all or nothing: when a link fails, the links before it are taken
    /// back and the page is taken away again, so no row is left without its links.
    Create {
        folder: String,
        title: String,
        text: String,
        at: Option<String>,
        last_among: Option<Vec<String>>,
        links: Vec<RowLink>,
    },
    /// A new database in `folder`: a folder named for `title` as a page is (`untitled` for none), with `-2` added
    /// when that name or the page of its name is taken there, holding a `database.yaml` with its `title:`, no
    /// property but the title and one table view, as Notion starts a new database, then `properties` in order, as
    /// an app's database template names them. `last_among` puts it last like `Create`'s.
    CreateDatabase {
        folder: String,
        title: String,
        last_among: Option<Vec<String>>,
        properties: Vec<kioku_format::apps::ShapeProperty>,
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
    /// renamed outside Kioku has until its title next changes. With `seen`, the title as the caller last saw it written,
    /// such as an undo's, refused with `changedSinceRead` when the title changed since, as an agent's write can.
    Retitle {
        from: String,
        title: String,
        seen: Option<String>,
    },
    /// Renames a page or database to the name its title gives it, as `Retitle` does, for a title typed into its file,
    /// which the typing's saves leave where it is
    NameByTitle { path: String },
    /// Deletes a page or a folder with everything in it
    Delete { path: String },
    /// Takes changes not in a version yet out of files, each `(path, scope)`, in order, as one change: one file's
    /// Discard and Discard all alike. Every file is checked against what the review showed before the first one
    /// changes, see `remove::revert_changes`. Only the person reverts.
    Revert { changes: Vec<(String, Revert)> },
    /// Puts back a file a Discard or Revert changed, as it found it: `blob` as `Discarded::Done` kept it, `None` for
    /// no file, with its credits and its entry in the trust record, so an agent's or an outside change is credited
    /// again. Only while the file is still `seen`, the blob id the revert left, `None` for no file: refused with
    /// `changedSinceRead` once the file moved on, and with `notFound` once the copy is no longer kept. With `to`, for
    /// a rename the revert took back, the page is renamed to `to` again first, as `Rename` does, and comes back there.
    Undiscard {
        path: String,
        blob: Option<String>,
        seen: Option<String>,
        to: Option<String>,
    },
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
    /// Adds or removes a link between the row `path` of the database at `database` and the row `target`, through
    /// `property`, a relation that stores links or the reverse side another database adds. The link is written in the
    /// row that holds the relation, `path`'s or on a reverse side `target`'s, so it is never stored twice (format
    /// spec, section 7.3): the links there that name the other row are taken out, and an added one is written by its
    /// full path, changing only the relation's lines.
    Link {
        database: String,
        path: String,
        property: String,
        target: String,
        linked: bool,
    },
    /// Renames a property of a database: its key in every row and template, changing only that key in each, and
    /// every `database.yaml` that names it, its own and those whose rollups and formulas read it through a
    /// relation (`database::property_rename`)
    RenameProperty {
        database: String,
        from: String,
        to: String,
    },
    /// Renames an option of a property in every row and template of a database that has it, also as an item of a
    /// list, and in its `database.yaml`: the option, and its views' filters and hidden groups naming it
    /// (`database::option_rename`). `None` removes it from the rows and the option list.
    RenameOption {
        database: String,
        property: String,
        from: String,
        to: Option<String>,
    },
    /// Changes a database's `database.yaml` as `edit` says, such as adding a property or setting a view's filters,
    /// changing only the lines of what it changes (`database::edit`), on the file as it is, so an outside change of it
    /// stays, credited. It is refused where its text can't be changed line by line.
    EditDatabase {
        database: String,
        // Boxed, as most ops are much smaller
        edit: Box<DatabaseEdit>,
    },
    /// Adds a page or database to `favorites:` in `kioku.yaml`, before the favorite `before` or at the end, or
    /// takes it out, changing only the list's lines (`pages::settings`). A favorite added again moves to its new
    /// place. A missing `kioku.yaml` is made.
    SetFavorite {
        path: String,
        is_favorite: bool,
        before: Option<String>,
    },
    /// Sets top-level keys of `kioku.yaml`, such as `name:`, changing only their lines (`pages::settings`), and
    /// takes out those set to `null`. A missing `kioku.yaml` is made.
    SetSettings { set: Map<String, Value> },
    /// Changes the workspace's type of the property `name` of pages outside a database, its entry in `properties:` of
    /// `kioku.yaml`, changing only that entry's line (`pages::settings`). A missing `kioku.yaml` is made.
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
    /// Gives the block at `block` of the page `path`, its span in `base`, an anchor so a link or an embed can name
    /// it, made from its words by `kioku_format::anchors` and unique in the page, or answers the one it has
    /// (`Done::Anchored`). A block that takes none, such as a table, is refused; it is wrapped in a synced block.
    Anchor {
        path: String,
        block: Span,
        base: Base,
    },
    /// Wraps the sibling blocks from `first` to `last` of the page `path`, spans in `base`, in a synced block, a
    /// `:::synced` container with a new anchor, as Notion's Turn into synced block does even for one block, or answers
    /// the anchor of the synced block they already are (`Done::Anchored`)
    Sync {
        path: String,
        first: Span,
        last: Span,
        base: Base,
    },
    /// Stops syncing the block at `block` of the page `path`, its span in `base`. An embed gets a copy of what it
    /// shows in its place, without anchors. A synced block's original becomes its blocks, and every embed of it, in
    /// any page, a copy of them, as Notion's Unsync all. All pages are planned before one is written, and each is
    /// refused where it changed in the same lines (`Done::Blocks`).
    Unsync {
        path: String,
        block: Span,
        base: Base,
    },
    /// Deletes the block at `block` of the page `path`, its span in `base`. With `unsync`, every embed of it in any
    /// page first gets a copy of it, as Notion's Delete and unsync copies; without, the embeds stay and say the
    /// block is missing (`Done::Blocks`).
    DeleteOriginal {
        path: String,
        block: Span,
        unsync: bool,
        base: Base,
    },
    /// Moves runs of sibling blocks of the page `path`, each from its first to its last block, spans in `base`, to the
    /// end of the page `to` in their order, as Move to does, with the anchors they hold: an id `to` has gets `-2` or
    /// more, and every link and embed naming one, in any page, is pointed at `to` in the same op (format spec, links to
    /// blocks; `Done::Blocks`)
    MoveBlocks {
        path: String,
        runs: Vec<(Span, Span)>,
        base: Base,
        to: String,
    },
    /// Turns the simple table at `block` of the page `path`, its span in `base`, into a database in `folder`, as
    /// Notion's Turn into database: an untitled database whose Name is the table's first column and whose other
    /// columns are text properties named by the header, a row page for each row below the header, in the table
    /// view's `order:` as the table had them, and a view block of it in the table's place (`Done::Added`, the
    /// database's folder). The page is checked before anything is written, and a write that fails takes the
    /// database away again.
    TableToDatabase {
        path: String,
        block: Span,
        base: Base,
        folder: String,
    },
    /// Changes the `view`th view block, in page order, of the block anchored `anchor` in the page `path`, or of the
    /// whole page without one, as `database::edit::in_block` does, for a view an embed shows: the original's fence
    /// holds its settings. The view is found in `base`, the text the embed showed, and the change is merged with the
    /// page as it is now, refused where the page changed since in the same lines, as other block ops are.
    EditEmbeddedView {
        path: String,
        anchor: Option<String>,
        view: usize,
        base: Base,
        // Boxed, as most ops are much smaller
        edit: Box<ViewBlockEdit>,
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

/// Which changes a revert takes out. Each but `Deleted` acts on the file the person reviewed, `seen`, its blob id or
/// `None` for no file, and is refused with `changedSinceRead` when the file is no longer that. What it overwrites is
/// kept for `Op::Undiscard` (`changes::discarded`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Revert {
    /// Everything since the last version, the person's edits and agents' alike. A deleted file whose entry in the
    /// trust record keeps it comes back as it was deleted instead.
    All { seen: Option<String> },
    /// In a file with credits, agents' writes or outside changes, only their change, see
    /// `agent_edits::without_agents`; else like `All`
    Agents { seen: Option<String> },
    /// Only a deleted file whose entry in the trust record keeps it, brought back as it was deleted, still credited
    /// to who made it, for the window's Undo of a delete. A file that is there, made again meanwhile, or whose entry
    /// keeps nothing stays as it is.
    Deleted,
    /// A page renamed or moved since the last version, from `from`: renamed back, which points the links the rename
    /// changed back at it, with its text back to its last version, and each file whose links are then all that
    /// differs from its last version back to that version too, so its links read as they did. See
    /// `relocate::unrename`.
    Rename { from: String, seen: Option<String> },
}

impl Revert {
    /// The blob id the person reviewed, `None` for a scope that acts on no reviewed file
    pub fn seen(&self) -> Option<&Option<String>> {
        return match self {
            Revert::All { seen } | Revert::Agents { seen } | Revert::Rename { seen, .. } => {
                Some(seen)
            }
            Revert::Deleted => None,
        };
    }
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
    Done {
        /// The file now, `None` when it is gone or not text
        text: Option<String>,
        /// Its blob id now, `None` when it is gone, which `Op::Undiscard` checks the file is still
        id: Option<String>,
        /// The blob it overwrote, kept for `Op::Undiscard`; `None` when there was no file
        kept: Option<String>,
    },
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
    /// Each file a revert changed, in the order it did
    Reverted(Vec<Reverted>),
    /// The page's text after its properties changed
    Properties {
        wrote: Wrote,
        text: String,
    },
    /// The rows an op changed: a rename across a database, or the row a link was written in
    Rows(Vec<String>),
    /// A database's file before and after an edit, and what it left broken
    Database(DatabaseEdited),
    /// The anchor of the block an op anchored or synced
    Anchored(String),
    /// The pages an op on blocks wrote, the block's own first
    Blocks(Vec<String>),
}

/// What a revert did to one file
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reverted {
    /// The file's path now, where its copy is kept for `Op::Undiscard`: for a rename discarded, the path it went back
    /// to
    pub path: String,
    pub discarded: Discarded,
    /// For a rename discarded, what moved and what was rewritten with it
    pub relocated: Option<Relocated>,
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
    let waiting = lap("apply: waiting for the lock");
    let result = workspace::locked(root, || {
        drop(waiting);
        // A panic, such as a bug in the Markdown engine while a rename plans, answers an error, so the caller's call
        // settles; the ops before it stay applied and recorded
        return std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            return run_all(root, author, ops, &mut applied);
        }))
        .unwrap_or_else(|_| Err(panicked()));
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
        if applied.paths.iter().any(|path| files::is_app_path(path)) {
            apps::changed(root);
        }
    }
    result?;
    return Ok(applied);
}

/// The ops of one `apply` in order, under its lock, adding what each did to `applied`
fn run_all(
    root: &Path,
    author: &Author,
    ops: Vec<Op>,
    applied: &mut Applied,
) -> Result<(), KiokuError> {
    for op in ops {
        version::check(root)?;
        let running = lap("apply: op");
        let ran = run(root, author, op);
        drop(running);
        let step = match ran {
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
        let _recording = lap("apply: record");
        took(root, author, &step.touched, &mut applied.paths)?;
        applied.done.push(step.done);
    }
    return Ok(());
}

/// The error a panicking op answers. The panic's own message goes to the log.
fn panicked() -> KiokuError {
    return KiokuError::invalid(
        "Kioku ran into a bug in this change and stopped. Changes shows what it changed.",
    );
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
    /// Recorded as the author's. Not for a revert, which records the file itself, nor for a discarded outside change
    /// put back, which is credited to Outside Kioku again.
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
            // A new `title:` renames the page or database too, as the title field does, except while typing in the
            // file's text, where each letter would be a new name
            if let Some(id) = files::is_app_file(&path)
                .then(|| apps::app_of(&path))
                .flatten()
            {
                let before = apps::hash(root, id);
                let id = id.to_string();
                let step = write(root, author, path, text, base, merge)?;
                // Kept failing, the app asks for the person's Allow again, which loses nothing
                let _ = apps::approvals::carry(root, &id, &before);
                return Ok(step);
            }
            let title = (merge != Merge::KeepNew)
                .then(|| new_title_in(root, author, &path, &text))
                .flatten();
            let Some(title) = title else {
                return Ok(write(root, author, path, text, base, merge)?);
            };
            write_with_title(root, author, path, title, text, base, merge)
        }
        Op::Create {
            folder,
            title,
            text,
            at,
            last_among,
            links,
        } => {
            let mut step = create(root, author, &folder, &title, &text, at)?;
            let Done::Added(path) = &step.done else {
                return Ok(step);
            };
            let path = path.clone();
            with_links(root, author, &folder, &path, links, &mut step)?;
            if let Some(others) = last_among {
                let placed = put_last(
                    root,
                    author,
                    folder.trim_matches('/'),
                    others,
                    stem_of(&path),
                );
                step.touched.extend(placed);
            }
            Ok(step)
        }
        Op::CreateDatabase {
            folder,
            title,
            last_among,
            properties,
        } => Ok(create_database(
            root,
            author,
            &folder,
            &title,
            last_among,
            &properties,
        )?),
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
        Op::Retitle { from, title, seen } => Ok(retitle(root, author, from, title, seen)?),
        Op::NameByTitle { path } => Ok(name_by_title(root, author, path)?),
        Op::Anchor { path, block, base } => blocks::anchor(root, author, path, block, base),
        Op::Sync {
            path,
            first,
            last,
            base,
        } => blocks::sync(root, author, path, first, last, base),
        Op::Unsync { path, block, base } => blocks::unsync(root, author, path, block, base),
        Op::DeleteOriginal {
            path,
            block,
            unsync,
            base,
        } => blocks::delete_original(root, author, path, block, unsync, base),
        Op::EditEmbeddedView {
            path,
            anchor,
            view,
            base,
            edit,
        } => blocks::edit_embedded_view(root, author, path, (anchor, view), base, &edit),
        Op::MoveBlocks {
            path,
            runs,
            base,
            to,
        } => blocks::move_blocks(root, author, path, &runs, base, to),
        Op::TableToDatabase {
            path,
            block,
            base,
            folder,
        } => blocks::table_to_database(root, author, path, block, base, &folder),

        Op::Delete { path } if files::is_app_file(&path) || files::is_app_folder(&path) => {
            // An app's file goes as a write of its files does, keeping the person's Allow; its folder takes the app
            let id = apps::app_of(&path).unwrap_or_default().to_string();
            let before = apps::hash(root, &id);
            let step = delete(root, author, &path)?;
            let _ = if files::is_app_folder(&path) {
                // What the app kept on this device, its secrets and jobs' runs, goes with its Allow
                apps::device::forget(root, &id);
                apps::approvals::revoke_held(root, &id)
            } else {
                apps::approvals::carry(root, &id, &before)
            };
            Ok(step)
        }
        Op::Delete { path } => {
            let step = delete(root, author, &path)?;
            // Only for Trash to say when, so a record that can't be written doesn't stop the delete
            let _ = trash::record::note_deleted(root, &path);
            Ok(step)
        }
        Op::Revert { changes } => match author {
            Author::You => revert_changes(root, changes),
            Author::Agent { .. } => Err(Failed::from(KiokuError::invalid(
                "Only the person discards changes, in Kioku's Changes",
            ))),
        },
        Op::Undiscard {
            path,
            blob,
            seen,
            to,
        } => match author {
            Author::You => undiscard(root, path, blob.as_deref(), seen, to),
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
            // A new `title:` renames the page too, as the title field does, writing the title, and the other
            // properties are set first
            let Some(title) = new_title(root, &path, &set) else {
                return Ok(set_properties(
                    root, author, path, set, remove, empty, rename, base,
                )?);
            };
            set.remove(kioku_format::title::TITLE_KEY);
            let has_more =
                !set.is_empty() || !remove.is_empty() || !empty.is_empty() || !rename.is_empty();
            with_title(root, author, path, title, true, |at| {
                if !has_more {
                    return Ok(Step {
                        done: Done::Wrote(Wrote::Unchanged),
                        touched: Vec::new(),
                    });
                }
                return set_properties(
                    root,
                    author,
                    at.to_string(),
                    set,
                    remove,
                    empty,
                    rename,
                    base,
                );
            })
        }
        Op::Link {
            database,
            path,
            property,
            target,
            linked,
        } => Ok(link(root, author, &database, &path, &property, &target, linked)?.step),
        Op::RenameProperty { database, from, to } => {
            Ok(rename_property(root, author, &database, &from, &to)?)
        }
        Op::RenameOption {
            database,
            property,
            from,
            to,
        } => Ok(rename_option(
            root,
            author,
            &database,
            &property,
            &from,
            to.as_deref(),
        )?),
        Op::EditDatabase { database, edit } => Ok(edit_database(root, author, &database, &edit)?),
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

/// Adds each of `links` to the new row `path` of the database at `database`, all or nothing: when one fails, the rows
/// the links before it wrote in get their text back and the row is taken away again, so the create fails having
/// changed nothing
fn with_links(
    root: &Path,
    author: &Author,
    database: &str,
    path: &str,
    links: Vec<RowLink>,
    step: &mut Step,
) -> Result<(), KiokuError> {
    // The other rows the links wrote in, with their text before, oldest first
    let mut before: Vec<(String, String)> = Vec::new();
    for row_link in links {
        let linked = link(
            root,
            author,
            database,
            path,
            &row_link.property,
            &row_link.target,
            true,
        );
        match linked {
            Ok(linked) => {
                if linked.row != path {
                    before.push((linked.row, linked.before));
                }
                step.touched.extend(linked.step.touched);
            }
            Err(error) => {
                let undone = before
                    .iter()
                    .rev()
                    .try_for_each(|(row, text)| files::write(root, row, text))
                    .and_then(|_| files::remove(root, path));
                let message = pages_rename::after_undo(error.message, undone);
                return Err(KiokuError::new(error.kind, message));
            }
        }
    }
    return Ok(());
}

/// Hidden files and folders are git's and other apps', such as `.git/config`, whose settings can run commands, so
/// no op changes one. Setting a workspace up writes its `.gitignore`, see `workspace::set_up`.
fn refuse_hidden(author: &Author, op: &Op) -> Result<(), KiokuError> {
    let paths = match op {
        Op::Write { path, .. }
        | Op::Delete { path }
        | Op::NameByTitle { path }
        | Op::Undiscard { path, to: None, .. }
        | Op::SetProperties { path, .. }
        | Op::SetFavorite { path, .. }
        | Op::Anchor { path, .. }
        | Op::Sync { path, .. }
        | Op::Unsync { path, .. }
        | Op::DeleteOriginal { path, .. }
        | Op::EditEmbeddedView { path, .. } => vec![path],
        Op::MoveBlocks { path, to, .. } => vec![path, to],
        Op::TableToDatabase { path, folder, .. } => vec![path, folder],
        // `add` refuses a hidden name itself
        Op::Add { folder, .. } | Op::CreateDatabase { folder, .. } => vec![folder],
        Op::Create {
            folder, at, links, ..
        } => std::iter::once(folder)
            .chain(at)
            .chain(links.iter().map(|l| &l.target))
            .collect(),
        Op::Rename { from, to }
        | Op::Undiscard {
            path: from,
            to: Some(to),
            ..
        } => vec![from, to],
        Op::Move { from, folder } | Op::Place { from, folder, .. } => vec![from, folder],
        Op::Retitle { from, .. } | Op::Duplicate { path: from } => vec![from],
        Op::Link { path, target, .. } => vec![path, target],
        Op::RenameProperty { database, .. }
        | Op::RenameOption { database, .. }
        | Op::EditDatabase { database, .. } => vec![database],
        Op::SetSettings { .. } | Op::SetPropertyType { .. } => Vec::new(),
        Op::Restore { files } => files.iter().map(|(path, _)| path).collect(),
        Op::Revert { changes } => changes
            .iter()
            .flat_map(|(path, scope)| match scope {
                Revert::Rename { from, .. } => vec![path, from],
                _ => vec![path],
            })
            .collect(),
    };
    // The workspace's apps are the one hidden folder Kioku writes in, a file's text at a time or new files' bytes, as
    // adding an app from a file does, and deletes in, a file or an app at a time
    let is_app_write = match op {
        Op::Write { path, .. } => files::is_app_file(path),
        Op::Delete { path } => files::is_app_file(path) || files::is_app_folder(path),
        Op::Restore { files: restored } => {
            !restored.is_empty() && restored.iter().all(|(path, _)| files::is_app_file(path))
        }
        _ => false,
    };
    for path in paths {
        if files::is_hidden_path(path) && !is_app_write {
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

// MARK: - Helpers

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

/// A refusal, worded for the person in the app or for the agent that made the call
fn refused(author: &Author, kind: ErrorKind, path: &str) -> KiokuError {
    let is_agent = matches!(author, Author::Agent { .. });
    let message = match (kind, is_agent) {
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
    use crate::modules::agents::tools::{
        self, CreatePageArgs, EditPageArgs, ReadPageArgs, RenamePageArgs,
    };
    use crate::modules::changes::commands::{bring_back, changes, discard_change, revert_change};
    use crate::modules::database::commands::rename_option;
    use crate::modules::files::commands::read_text;
    use crate::modules::history::commands::{make_version, switch_branch};
    use crate::modules::pages::commands::{self, add_file, write_text};
    use crate::modules::pages::commands::{place_path, remove_path, rename_path};
    use crate::modules::testing::{
        agent, agent_writes, origin_of, read, saved_plan, seen, workspace, PLAN,
    };
    use std::path::PathBuf;

    #[test]
    fn a_panic_in_an_op_answers_an_error_and_lets_go_of_the_lock() {
        let (dir, root) = workspace();
        let journal = read(&dir, "Journal.md");
        // A bug, in the first git call the write makes
        crate::environment::git::faults::before(&[], || panic!("A bug"));

        let failed = write_text(
            root.clone(),
            "Journal.md".into(),
            "Rested\n".into(),
            Some(journal.clone()),
        );

        assert_eq!(failed.unwrap_err().kind, ErrorKind::Invalid);
        write_text(root, "Journal.md".into(), "Rested\n".into(), Some(journal)).unwrap();
        assert_eq!(read(&dir, "Journal.md"), "Rested\n");
    }

    #[test]
    fn another_apps_save_just_before_the_rename_is_merged_not_overwritten() {
        let (dir, root) = saved_plan();
        let file = dir.path().join("Plan.md");
        let outside = PLAN.replace("Four", "Four, from another app");
        let written = outside.clone();
        crate::modules::files::faults::before(move || std::fs::write(&file, written).unwrap());

        write_text(
            root.clone(),
            "Plan.md".into(),
            PLAN.replace("One", "One, typed"),
            Some(PLAN.into()),
        )
        .unwrap();

        assert_eq!(read(&dir, "Plan.md"), outside.replace("One", "One, typed"));
        assert_eq!(
            crate::modules::testing::credits_of(&root, "Plan.md"),
            Some(vec!["Outside Kioku".to_string()])
        );
    }

    #[test]
    fn a_create_whose_link_fails_writes_nothing_and_takes_back_the_links_before_it() {
        let (dir, root) = workspace();
        let root = Path::new(&root);
        let run = read(&dir, "Goals/Run.md");
        let link = |target: &str| RowLink {
            property: "Goals".into(),
            target: target.into(),
        };
        let op = Op::Create {
            folder: "Pillars".into(),
            title: "Rest".into(),
            text: String::new(),
            at: None,
            last_among: None,
            // The first is written in Run, the row holding the relation; the second names no row
            links: vec![link("Goals/Run.md"), link("Goals/Missing.md")],
        };
        let error = apply_one(root, &Author::You, op).unwrap_err();
        assert!(
            error.message.contains("Goals/Missing.md"),
            "{}",
            error.message
        );
        assert!(!dir.path().join("Pillars/rest.md").exists());
        assert_eq!(read(&dir, "Goals/Run.md"), run);

        // Whole, the row and each link are written
        let op = Op::Create {
            folder: "Pillars".into(),
            title: "Rest".into(),
            text: String::new(),
            at: None,
            last_among: None,
            links: vec![link("Goals/Run.md")],
        };
        assert_eq!(
            apply_one(root, &Author::You, op).unwrap(),
            Done::Added("Pillars/rest.md".into())
        );
        assert!(read(&dir, "Goals/Run.md").contains("[[Pillars/rest]]"));
    }

    /// An agent's `read_page`, for its base_id
    fn base_id(root: &Path, path: &str) -> String {
        let page = tools::read_page(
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
        return tools::edit_page(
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
            .filter(|c| c.agents.iter().any(|a| a.outside))
            .map(|c| c.change.path)
            .collect();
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
        let schema =
            format!("{base}  - name: Term\n    type: select\n    options: [Short, Long]\n");
        write_text(
            root.clone(),
            "Goals/database.yaml".into(),
            schema.clone(),
            Some(base),
        )
        .unwrap();
        let rename = |from: &str, to: &str| {
            return rename_option(
                root.clone(),
                "Goals".into(),
                "Term".into(),
                from.into(),
                Some(to.into()),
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
        let refused = rename("Short", "Near");
        writable(&dir, template);
        let refused = refused.unwrap_err().message;
        assert!(refused.contains(template), "{refused}");
        let after: Vec<String> = paths.iter().map(|path| read(&dir, path)).collect();
        assert_eq!(after, before);

        let renamed = rename("Short", "Near").unwrap();
        assert_eq!(
            renamed,
            vec!["Goals/Squat.md".to_string(), template.to_string()]
        );
        assert!(read(&dir, "Goals/Squat.md").contains("Term: Near\n"));
        // The option keeps the color it showed in, picked from its old name, now written
        let kept = |name: &str| {
            let list = format!("\n      - {{ name: {name}, color: gray }}\n      - Long\n");
            return schema.replace(" [Short, Long]\n", &list);
        };
        assert_eq!(read(&dir, "Goals/database.yaml"), kept("Near"));
        assert!(outside_paths(&root).is_empty());
        // A name the option list has is refused, and undo is the rename the other way, keeping the color
        assert!(rename("Near", "Long").is_err());
        rename("Near", "Short").unwrap();
        let after: Vec<String> = paths.iter().map(|path| read(&dir, path)).collect();
        assert_eq!(after[..3], before[..3]);
        assert_eq!(after[3], kept("Short"));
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
        assert!(revert_change(
            root.clone(),
            ".git/config".into(),
            seen(&root, ".git/config")
        )
        .is_err());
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
            "Trip.md".into(),
            "photo.png".into(),
            photo.clone(),
            kioku_format::media::LinkForm::Markdown,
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
            back.files,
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
                        tools::create_page(&dir, &agent(&session), create).unwrap();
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
    fn a_refused_edit_that_sets_a_new_title_renames_nothing() {
        let (dir, root) = saved_plan();
        write_text(
            root.clone(),
            "Other.md".into(),
            "See [[Plan]].\n".into(),
            None,
        )
        .unwrap();
        make_version(root.clone(), None).unwrap();
        // As `kioku mcp` takes them: a read, an edit that lands, then a stale edit from the first read that also
        // renames the page and overlaps the edit that landed
        let first = base_id(dir.path(), "Plan.md");
        let landed = PLAN.replace("Two", "Two, landed");
        agent_edit(dir.path(), "s1", "Plan.md", first.clone(), landed.clone()).unwrap();
        let stale = format!(
            "---\ntitle: Renamed plan\n---\n{}",
            PLAN.replace("Two", "Two, stale")
        );

        let refused = agent_edit(dir.path(), "s2", "Plan.md", first, stale).unwrap_err();

        assert!(refused.contains("changed since you read it"), "{refused}");
        assert_eq!(read(&dir, "Plan.md"), landed);
        assert!(!dir.path().join("renamed-plan.md").exists());
        assert_eq!(read(&dir, "Other.md"), "See [[Plan]].\n");
        let credited = agent_edits::attribution(dir.path()).unwrap();
        assert_eq!(credited.keys().collect::<Vec<_>>(), vec!["Plan.md"]);
    }

    #[test]
    fn an_edit_that_sets_a_new_title_keeps_links_by_the_old_title() {
        let (dir, root) = saved_plan();
        let garden = "---\ntitle: Garden plan\n---\nTomatoes.\n";
        write_text(root.clone(), "garden-plan.md".into(), garden.into(), None).unwrap();
        write_text(
            root.clone(),
            "Other.md".into(),
            "See [[Garden plan]].\n".into(),
            None,
        )
        .unwrap();
        make_version(root.clone(), None).unwrap();
        let first = base_id(dir.path(), "garden-plan.md");
        let titled = garden.replace("Garden plan", "Garden notes");

        agent_edit(dir.path(), "s1", "garden-plan.md", first, titled.clone()).unwrap();

        assert_eq!(read(&dir, "garden-notes.md"), titled);
        assert_eq!(read(&dir, "Other.md"), "See [[garden-notes]].\n");
    }

    #[test]
    fn a_new_title_in_a_databases_file_renames_its_folder() {
        let (dir, root) = saved_plan();
        let books = "title: Books\nviews: []\n";
        write_text(
            root.clone(),
            "books/database.yaml".into(),
            books.into(),
            None,
        )
        .unwrap();
        write_text(
            root.clone(),
            "Other.md".into(),
            "See [[books]].\n".into(),
            None,
        )
        .unwrap();
        make_version(root.clone(), None).unwrap();

        // An agent's edit at once
        let first = base_id(dir.path(), "books/database.yaml");
        let shelf = books.replace("Books", "Shelf");
        agent_edit(
            dir.path(),
            "s1",
            "books/database.yaml",
            first,
            shelf.clone(),
        )
        .unwrap();
        assert_eq!(read(&dir, "shelf/database.yaml"), shelf);
        assert_eq!(read(&dir, "Other.md"), "See [[shelf]].\n");

        // Typing only once it is done
        let file = "shelf/database.yaml".to_string();
        let typed = books.replace("Books", "Library");
        commands::save_page(root.clone(), file, typed.clone(), Some(shelf)).unwrap();
        let named = commands::name_by_title(root.clone(), "shelf".into()).unwrap();
        assert_eq!(named.answer.path, "library");
        assert_eq!(read(&dir, "library/database.yaml"), typed);
        assert_eq!(read(&dir, "Other.md"), "See [[library]].\n");
    }

    #[test]
    fn an_edit_that_sets_a_new_title_renames_the_page_and_writes_it() {
        let (dir, root) = saved_plan();
        write_text(
            root.clone(),
            "Other.md".into(),
            "See [[Plan]].\n".into(),
            None,
        )
        .unwrap();
        make_version(root.clone(), None).unwrap();
        let first = base_id(dir.path(), "Plan.md");
        let titled = format!(
            "---\ntitle: Renamed plan\n---\n{}",
            PLAN.replace("Two", "Two, renamed")
        );

        agent_edit(dir.path(), "s1", "Plan.md", first, titled.clone()).unwrap();

        assert!(!dir.path().join("Plan.md").exists());
        assert_eq!(read(&dir, "renamed-plan.md"), titled);
        assert_eq!(read(&dir, "Other.md"), "See [[renamed-plan]].\n");
        assert_eq!(
            origin_of(&root, "renamed-plan.md"),
            Some(trust::Origin::You)
        );
        // Discarding the agent's change of the old path brings the page back as it was
        let credited = agent_edits::attribution(dir.path()).unwrap();
        assert!(credited.contains_key("Plan.md") && credited.contains_key("renamed-plan.md"));
    }

    #[test]
    fn an_agents_rename_rewrites_links_and_credits_them_to_the_agent() {
        let (dir, root) = workspace();
        make_version(root.clone(), Some("Start".into())).unwrap();

        let answer = tools::rename_page(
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
        discard_change(root.clone(), "Journal.md".into(), seen(&root, "Journal.md")).unwrap();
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
        // A path out of the workspace, and a revert by an agent
        assert_eq!(
            you(write("../Out.md", Base::New, Merge::Refuse)),
            ErrorKind::Invalid
        );
        let revert = Op::Revert {
            changes: vec![("Plan.md".to_string(), Revert::All { seen: None })],
        };
        let by_agent = Author::Agent {
            agent: agent("s1"),
            reason: "Why".to_string(),
            summary: None,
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
        let moved = retitle_page(root.clone(), "Blocks.md".into(), "Blo".into(), None).unwrap();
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

        let mut deleted = remove_path(root.clone(), "Trip".into())
            .unwrap()
            .answer
            .files;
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
}
