//! The one way Kioku changes a workspace's files: `apply(root, author, ops)`, for the app's commands and the tools of
//! `kioku mcp` alike.
//!
//! Each op runs under the workspace's lock (`environment::workspace::locked`), from its checks to its records:
//!
//! - **Checks.** A file with a change made outside Kioku waiting for review is refused, since recording the write
//!   would make that change the author's. A write made from a base that is no longer the file merges three ways with
//!   what is there, and is refused where both change the same or neighbouring lines, so no write overwrites one it
//!   didn't see. `Merge` says how a write takes an overlap. A `database.yaml` or `kioku.yaml` must stay one Kioku
//!   reads, see `check_config`.
//! - **Change.** Write, add, rename or move (as one change with what belongs to it and what points at it, see
//!   `pages::rename`), delete or revert,
//!   or change properties line by line through `pages::frontmatter`: of one page, or a property's or option's name
//!   in every row of a database at once.
//! - **Records.** Every file it changed is recorded as trusted (`files::trust`), so it is no outside change, and for
//!   an agent credited to its session with its reason (`history::agent_edits`).
//! - **Event.** `FilesChanged` names the files, for the window. Each file is also known to the workspace's watcher
//!   as it is now, so the watcher doesn't report it as changed outside (`files::watcher::wrote`).
//!
//! Ops of one call run in order and stop at the first refusal; the ops before it stay applied and recorded.

use crate::common::{ErrorKind, KiokuError};
use crate::environment::{events, workspace};
use crate::modules::database::definition::{self, PropertyType};
use crate::modules::database::schema::DATABASE_FILE;
use crate::modules::files::format::{self, Format};
use crate::modules::files::{self, trust, watcher};
use crate::modules::history::agent_edits::{self, Agent};
use crate::modules::history::git;
use crate::modules::import;
use crate::modules::pages::frontmatter::{self, Refusal};
use crate::modules::pages::rename;
use crate::modules::templates::{self, render};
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
    /// Adds a file under its own name in `folder`, with ` 2` added when that is taken; never a page or YAML
    Add {
        folder: String,
        name: String,
        bytes: Vec<u8>,
    },
    /// Renames or moves a page or a folder with what belongs to it, and points what names it at its new place, see
    /// `pages::rename`
    Rename { from: String, to: String },
    /// Moves a page or a folder into `folder`, `""` for the top level, like `Rename` under its own name, or with ` 2`
    /// added when that is taken there
    Move { from: String, folder: String },
    /// Deletes a page or a folder with everything in it
    Delete { path: String },
    /// Takes changes not in a version yet out of a file. Only the person reverts.
    Revert { path: String, scope: Revert },
    /// Sets and removes properties of a page, made from `base`, changing only their lines. A `null` in `set`
    /// removes the property too.
    SetProperties {
        path: String,
        set: Map<String, Value>,
        remove: Vec<String>,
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
    /// removes it
    RenameOption {
        database: String,
        property: String,
        from: String,
        to: Option<String>,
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

/// What a write does when the file changed since its base, and both change the same or neighbouring lines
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
    /// The path the file was added at
    Added(String),
    Moved(Relocated),
    Deleted,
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

/// Files of a workspace that changed: written by this process through `apply`, or seen by the workspace's watcher
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct FilesChanged {
    /// The workspace as the window opened it
    pub root: String,
    /// Workspace-relative files and folders. A folder's change can be anything below it, and `""` is the whole
    /// workspace, sent when the watcher lost track of single changes.
    pub paths: Vec<String>,
    /// The agent that changed them through `apply`, `None` for the person and for changes the watcher saw
    pub agent: Option<String>,
    /// Seen by the watcher, not written by this process: an agent through `kioku mcp`, another app or git. Whether
    /// a file is an outside change waiting for review is for `changes` to tell.
    pub external: bool,
}

/// Applies `ops` in order under the workspace's lock, see the module's documentation
pub fn apply(root: &Path, author: &Author, ops: Vec<Op>) -> Result<Applied, KiokuError> {
    let mut applied = Applied::default();
    let _writing = watcher::writing(root);
    let result = workspace::locked(root, || {
        for op in ops {
            let step = run(root, author, op)?;
            let touched: Vec<String> = step.touched.iter().map(|t| t.path.clone()).collect();
            watcher::wrote(root, &touched);
            record(root, author, &step.touched)?;
            applied.paths.extend(touched);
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
}

fn run(root: &Path, author: &Author, op: Op) -> Result<Step, KiokuError> {
    return match op {
        Op::Write {
            path,
            text,
            base,
            merge,
        } => write(root, author, path, text, base, merge),
        Op::Add {
            folder,
            name,
            bytes,
        } => add(root, folder, name, bytes),
        Op::Rename { from, to } => rename(root, author, from, to),
        Op::Move { from, folder } => {
            let folder = folder.trim_matches('/').to_string();
            resolve(root, &folder)?;
            let own = from.strip_suffix(".md").unwrap_or(&from);
            if folder == own || folder.starts_with(&format!("{own}/")) {
                return Err(into_itself(&from));
            }
            if parent_of(&from) == folder {
                return Ok(Step {
                    done: Done::Moved(unmoved(from)),
                    touched: Vec::new(),
                });
            }
            let to = rename::free_place(root, &from, &folder);
            rename(root, author, from, to)
        }
        Op::Delete { path } => delete(root, author, path),
        Op::Revert { path, scope } => match author {
            Author::You => revert(root, path, scope),
            Author::Agent { .. } => Err(KiokuError::invalid(
                "Only the person discards changes, in Kioku's Changes",
            )),
        },
        Op::SetProperties {
            path,
            set,
            remove,
            base,
        } => set_properties(root, author, path, set, remove, base),
        Op::RenameProperty {
            database,
            from,
            to,
            schema,
        } => rename_property(root, author, &database, &from, &to, schema),
        Op::RenameOption {
            database,
            property,
            from,
            to,
        } => {
            let in_row =
                |text: &str| frontmatter::rename_option(text, &property, &from, to.as_deref());
            in_rows(root, author, &database, &property, in_row)
        }
    };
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
        let paths: Vec<String> = written.iter().map(|t| t.path.clone()).collect();
        trust::record(root, &paths)?;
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
    // Links name a database's rows by title, so a new row can't take one it has, also where the disk takes the
    // name for that row's file
    if matches!(base, Base::New) {
        if let Some(existing) = rename::title_taken(root, &path, None) {
            return Err(rename::title_taken_error(&path, &existing));
        }
    }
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
    if !path.ends_with(&format!("/{DATABASE_FILE}")) {
        return Ok(());
    }
    let folder = path
        .strip_suffix(&format!("/{DATABASE_FILE}"))
        .unwrap_or(path);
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
    let format = if path.ends_with(&format!("/{DATABASE_FILE}")) {
        Format::Database
    } else if path == Format::Workspace.file() {
        Format::Workspace
    } else {
        return Ok(());
    };
    return format::check_write(format, path, current, text).map_err(KiokuError::invalid);
}

/// A rename of a property: its rows, then `schema`, the database.yaml the window renamed it in. The schema is
/// checked and merged first, so a refusal of either leaves every file as it was.
fn rename_property(
    root: &Path,
    author: &Author,
    database: &str,
    from: &str,
    to: &str,
    schema: Option<(String, String)>,
) -> Result<Step, KiokuError> {
    let database = database.trim_matches('/');
    let schema_path = format!("{database}/{DATABASE_FILE}");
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
    let content = match (&schema, &current) {
        (None, _) => None,
        (Some(_), None) => return Err(refused(author, ErrorKind::DeletedSinceRead, &schema_path)),
        (Some((text, base)), Some(current)) => {
            if trust::has_outside_change(root, &schema_path)? {
                return Err(refused(author, ErrorKind::OutsideChanged, &schema_path));
            }
            let content = if current == base {
                text.clone().into_bytes()
            } else {
                let merge = Merge::Refuse;
                merged(
                    root,
                    author,
                    &schema_path,
                    current.as_bytes(),
                    base.as_bytes(),
                    text,
                    merge,
                )?
                .0
            };
            check_config(
                root,
                author,
                &schema_path,
                Some(current.as_bytes()),
                &content,
            )?;
            Some(content)
        }
    };
    let mut step = if is_stored {
        let in_row = |text: &str| frontmatter::rename_key(text, from, to);
        in_rows(root, author, database, from, in_row)?
    } else {
        Step {
            done: Done::Rows(Vec::new()),
            touched: Vec::new(),
        }
    };
    if let (Some(content), Some(current)) = (content, current) {
        if content != current.as_bytes() {
            let found = match author {
                Author::Agent { .. } => Some(agent_edits::store_text(root, &current)?),
                Author::You => None,
            };
            files::write_bytes(root, &schema_path, &content)?;
            step.touched.push(Touched {
                path: schema_path,
                found,
                record: true,
                kept: None,
            });
        }
    }
    return Ok(step);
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

fn add(root: &Path, folder: String, name: String, bytes: Vec<u8>) -> Result<Step, KiokuError> {
    let name = import::asset_name(&name);
    // A page or a settings file added this way would be read as one
    let extension = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
    if matches!(extension.as_deref(), Some("md" | "yaml" | "yml")) || name.starts_with('.') {
        return Err(KiokuError::invalid(format!(
            "{name} can't be added as a file. Import Markdown pages instead."
        )));
    }
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name.as_str(), ""));
    let folder = folder.trim_matches('/');
    let path = (1..)
        .map(|n| {
            let file = if n == 1 {
                name.clone()
            } else {
                format!("{stem} {n}.{extension}")
            };
            return if folder.is_empty() {
                file
            } else {
                format!("{folder}/{file}")
            };
        })
        .find(|candidate| !root.join(candidate).exists())
        .unwrap_or_default();
    resolve(root, &path)?;
    files::write_bytes(root, &path, &bytes)?;
    return Ok(Step {
        done: Done::Added(path.clone()),
        touched: vec![Touched {
            path,
            found: None,
            record: true,
            kept: None,
        }],
    });
}

/// A rename or move as one change: `rename::plan` works out every move and new text and refuses before anything
/// changed, then the checks here, then `rename::carry_out`. So a refusal leaves every file as it was.
fn rename(root: &Path, author: &Author, from: String, to: String) -> Result<Step, KiokuError> {
    let source = resolve(root, &from)?;
    let target = resolve(root, &to)?;
    if from == to {
        return Ok(Step {
            done: Done::Moved(unmoved(to)),
            touched: Vec::new(),
        });
    }
    if !source.exists() {
        return Err(refused(author, ErrorKind::NotFound, &from));
    }
    // Before the name check, so a title the database has reads the same on disks that ignore case
    if let Some(existing) = rename::title_taken(root, &to, Some(&from)) {
        return Err(rename::title_taken_error(&to, &existing));
    }
    if target.exists() && !rename::is_case_change(&from, &to) {
        let message = match author {
            Author::You => format!(
                "There's already a page or folder called {} there. Choose another name.",
                title(&to)
            ),
            Author::Agent { .. } => format!("{to} already exists. Choose another path."),
        };
        return Err(KiokuError::new(ErrorKind::CreatedMeanwhile, message));
    }
    let own = from.strip_suffix(".md").unwrap_or(&from);
    if to.starts_with(&format!("{own}/")) {
        return Err(into_itself(&from));
    }
    let plan = rename::plan(root, &from, &to)?;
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
                    title(changed),
                    title(&from)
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
        });
    }
    rename::carry_out(root, &plan)?;
    touched.extend(plan.files.iter().map(|(_, path)| Touched {
        path: path.clone(),
        found: None,
        record: true,
        kept: None,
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
        title(from)
    ));
}

fn parent_of(path: &str) -> &str {
    return path
        .rsplit_once('/')
        .map(|(folder, _)| folder)
        .unwrap_or("");
}

fn delete(root: &Path, author: &Author, path: String) -> Result<Step, KiokuError> {
    let file = resolve(root, &path)?;
    if !file.exists() {
        return Err(refused(author, ErrorKind::NotFound, &path));
    }
    // Only what Kioku lists can come back from Changes, so hidden files and nested repositories stay
    let unlisted = files::unlisted_below(root, &path)?;
    if !unlisted.is_empty() {
        return Err(holds_unlisted(author, &path, &unlisted));
    }
    let below = files::files_below(root, &path)?;
    // The person deletes what they see, outside changes too, and can bring it back from Changes. An agent can't
    // decide about a change the person hasn't reviewed.
    if let Author::Agent { .. } = author {
        for rel in &below {
            if trust::has_outside_change(root, rel)? {
                return Err(refused(author, ErrorKind::OutsideChanged, rel));
            }
        }
    }
    let blobs = git::store_files(root, &below)?;
    if blobs.len() != below.len() {
        return Err(KiokuError::from("Git didn't store every file"));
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
        })
        .collect();
    files::remove(root, &path)?;
    return Ok(Step {
        done: Done::Deleted,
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
    trust::record(root, std::slice::from_ref(&path))?;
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
    base: Base,
) -> Result<Step, KiokuError> {
    let file = resolve(root, &path)?;
    if !path.ends_with(".md") {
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
        for key in set.keys().chain(&remove) {
            let wanted = set.get(key).filter(|v| !v.is_null());
            if was.get(key) != now.get(key) && now.get(key) != wanted {
                return Err(refused(author, ErrorKind::ChangedSinceRead, &path));
            }
        }
        wrote = Wrote::Merged;
    }
    let text = frontmatter::set(&current, &set, &remove)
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
    let found = match author {
        Author::Agent { .. } => Some(agent_edits::store_text(root, &current)?),
        Author::You => None,
    };
    files::write(root, &path, &text)?;
    return Ok(Step {
        done: Done::Properties { wrote, text },
        touched: vec![Touched {
            path,
            found,
            record: true,
            kept: None,
        }],
    });
}

/// Changes every row of `database` by `change`, and its templates in `Templates/<database name>/`, reading each
/// under the lock. A template's frontmatter is read with its `{{…}}` variables masked, so they stay as written.
/// Every page is checked before any is written, so a refused one leaves the database as it was. A page whose
/// frontmatter can't be read is refused only when its YAML names `property`.
fn in_rows(
    root: &Path,
    author: &Author,
    database: &str,
    property: &str,
    change: impl Fn(&str) -> Result<String, Refusal>,
) -> Result<Step, KiokuError> {
    let database = database.trim_matches('/');
    let folder = resolve(root, database)?;
    if !folder.join(DATABASE_FILE).is_file() {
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
        changed.push((path, text, next));
    }
    let mut touched = Vec::with_capacity(changed.len());
    for (path, text, next) in changed {
        let found = match author {
            Author::Agent { .. } => Some(agent_edits::store_text(root, &text)?),
            Author::You => None,
        };
        files::write(root, &path, &next)?;
        touched.push(Touched {
            path,
            found,
            record: true,
            kept: None,
        });
    }
    return Ok(Step {
        done: Done::Rows(touched.iter().map(|t| t.path.clone()).collect()),
        touched,
    });
}

/// A database's rows: the pages directly in its folder, sorted
fn rows(root: &Path, database: &str) -> Result<Vec<String>, KiokuError> {
    let entries = std::fs::read_dir(root.join(database))
        .map_err(|e| format!("Can't read {database}: {e}"))?;
    let mut rows: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
        .map(|entry| entry.file_name().to_string_lossy().to_string())
        .filter(|name| !name.starts_with('.') && name.ends_with(".md"))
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

/// A page's title, as the person sees it in refusals
fn title(path: &str) -> &str {
    let name = path.rsplit('/').next().unwrap_or(path);
    return name.strip_suffix(".md").unwrap_or(name);
}

/// An outside change refusing a property edit, which the person can make from a table, so it names the row
fn row_outside_changed(author: &Author, path: &str) -> KiokuError {
    return match author {
        Author::You => KiokuError::new(
            ErrorKind::OutsideChanged,
            format!(
                "{} changed outside Kioku. Review the change first.",
                title(path)
            ),
        ),
        Author::Agent { .. } => refused(author, ErrorKind::OutsideChanged, path),
    };
}

/// A frontmatter that can't be changed, naming the page by its title for the person and by its path for an agent
fn frontmatter_refused(author: &Author, refusal: Refusal, path: &str) -> KiokuError {
    let name = match author {
        Author::You => title(path),
        Author::Agent { .. } => path,
    };
    return KiokuError::invalid(refusal.message(name));
}

/// A refusal, worded for the person in the app or for the agent that made the call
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
            title(path)
        ),
        Author::Agent { .. } => format!(
            "{path} holds {names}, which Kioku doesn't list and couldn't bring back, so it wasn't deleted. Ask the person to move that out first."
        ),
    };
    return KiokuError::invalid(message);
}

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
    use crate::modules::changes::commands::{changes, discard_change};
    use crate::modules::files::commands::{read_text, write_text};
    use crate::modules::history::commands::{make_version, switch_branch};
    use crate::modules::pages::commands::{remove_path, rename_path};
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

    fn agent_edit(root: &Path, session: &str, path: &str, text: String) -> Result<String, String> {
        return mcp::edit_page(
            root,
            &agent(session),
            EditPageArgs {
                path: path.to_string(),
                base_id: base_id(root, path),
                edits: None,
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
                        let before = read_text(root.clone(), "Log.md".into()).unwrap();
                        let next =
                            before.replace(&format!("line {i}\n"), &format!("line {i} done\n"));
                        let done = if i % 2 == 0 {
                            write_text(root.clone(), "Log.md".into(), next, Some(before)).is_ok()
                        } else {
                            agent_edit(&dir, &session, "Log.md", next).is_ok()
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
            "---\nPillar: \"[[Body]]\"\nTerm: Short\n---\nFor [[Body#Strength]].\n"
        );
        assert_eq!(
            read(&dir, "Journal.md"),
            "Felt good, see [[Pillars/Body|my health]] and [[Body]].\n"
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
}
