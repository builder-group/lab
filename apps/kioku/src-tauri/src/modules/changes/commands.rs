//! The app's commands for changes not in a version yet: listing them and their parts, and revert and discard, of a
//! whole file, of every change at once or of parts.

use super::parts::{self, Credit, Piece, Session};
use super::renames;
use crate::common::timing::lap;
use crate::common::{ErrorKind, KiokuError};
use crate::environment::git;
use crate::environment::workspace::{self, root};
use crate::modules::changes::agent_edits::{self, Attribution};
use crate::modules::files;
use crate::modules::files::trust::{self, Change};
use crate::modules::pages::apply::{
    self, Author, Base, Done, Merge, Moved, Op, Relocated, Revert, Reverted,
};
use crate::modules::pages::listing::{self, Listed, TreeChange};
use serde::{Deserialize, Serialize};
use std::path::Path;

pub use crate::modules::pages::apply::Discarded;

/// Puts a file back to its last version byte for byte, or removes it when it is new: the person's edits and the
/// agents' alike. A deleted file comes back as it was deleted, see `trust::bring_back_locked`. `discard_change` keeps
/// the person's. Acts only while the file is `seen`, the blob id the person reviewed, `None` for no file, else is
/// refused with `ChangedSinceRead`; what it overwrites is kept for `undo_discard`.
#[tauri::command(async)]
#[specta::specta]
pub fn revert_change(
    root_path: String,
    path: String,
    seen: Option<String>,
) -> Result<Discarded, KiokuError> {
    return Ok(reverted(&root_path, path, Revert::All { seen })?.discarded);
}

/// Runs a revert of one file and answers what it did
fn reverted(root_path: &str, path: String, scope: Revert) -> Result<Reverted, KiokuError> {
    let op = Op::Revert {
        changes: vec![(path.clone(), scope)],
    };
    return match apply::apply_one(&root(root_path)?, &Author::You, op)? {
        Done::Reverted(list) => Ok(list.into_iter().next().unwrap_or(Reverted {
            path,
            discarded: Discarded::Done {
                text: None,
                id: None,
                kept: None,
            },
            relocated: None,
        })),
        _ => Err(KiokuError::from("Nothing was discarded")),
    };
}

/// A rename discarded: where the page went back to, what moved and what was rewritten, and its text's revert
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DiscardedRename {
    pub relocated: Relocated,
    pub discarded: Discarded,
    /// How the file list changed, see `pages::listing`
    pub tree: TreeChange,
}

/// Discards the rename or move of the page at `path`, which was at `from` in the last version, as one op while the
/// page is still `seen`: renames it back, pointing the links the rename changed back at it, and puts its text and
/// each file whose links are then all that changed back to their last version, see `Revert::Rename`. What the page
/// was is kept for `undo_discard` at `from`.
#[tauri::command(async)]
#[specta::specta]
pub fn discard_rename(
    root_path: String,
    path: String,
    from: String,
    seen: Option<String>,
) -> Result<DiscardedRename, KiokuError> {
    let done = reverted(&root_path, path, Revert::Rename { from, seen })?;
    let relocated = done
        .relocated
        .ok_or_else(|| KiokuError::from("The rename wasn't discarded"))?;
    let tree = listing::change(&root(&root_path)?, &listing::moved(&relocated.moves));
    return Ok(DiscardedRename {
        relocated,
        discarded: done.discarded,
        tree,
    });
}

/// A change as the review showed it: its path, where a rename had it in the last version, and its blob id then,
/// `None` for no file
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ReviewedChange {
    pub path: String,
    pub from: Option<String>,
    pub seen: Option<String>,
}

/// One file Discard all changed, in the order it did, for its Undo
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DiscardedFile {
    /// Where the file is now
    pub path: String,
    /// The blob it overwrote, kept, `None` when there was no file
    pub kept: Option<String>,
    /// Its blob id now, `None` when it is gone
    pub id: Option<String>,
    /// For a rename discarded, the path it had, which its Undo renames it to again
    pub renamed: Option<String>,
}

/// What Discard all or its Undo moved and changed, for the window to follow
#[derive(Debug, Clone, Default, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Relocations {
    /// Every file it wrote, moved or removed
    pub paths: Vec<String>,
    /// What renames moved, in order
    pub moves: Vec<Moved>,
    /// Files whose links a rename rewrote in place
    pub rewritten: Vec<String>,
    /// How the file list changed, see `pages::listing`
    pub tree: TreeChange,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DiscardedAll {
    pub files: Vec<DiscardedFile>,
    pub relocations: Relocations,
}

/// Discards every change of `changes` as the review showed them, as one op (`Op::Revert`): renames first, each
/// renamed back with the links it changed, then each other file back to its last version, a new one removed, a
/// deleted one back as it was deleted. Refused with `ChangedSinceRead`, before anything changes, when a file is no
/// longer what the review showed. A file a rename already put back is skipped. Each file it changes is kept with its
/// credits, for `undo_discard_all`.
#[tauri::command(async)]
#[specta::specta]
pub fn discard_all(
    root_path: String,
    changes: Vec<ReviewedChange>,
) -> Result<DiscardedAll, KiokuError> {
    let (renames, others): (Vec<ReviewedChange>, Vec<ReviewedChange>) =
        changes.into_iter().partition(|c| c.from.is_some());
    let changes = renames
        .into_iter()
        .chain(others)
        .map(|c| {
            let scope = match c.from {
                Some(from) => Revert::Rename { from, seen: c.seen },
                None => Revert::All { seen: c.seen },
            };
            return (c.path, scope);
        })
        .collect();
    let root = root(&root_path)?;
    let applied = apply::apply(&root, &Author::You, vec![Op::Revert { changes }])?;
    let mut relocations = Relocations {
        tree: listing::change(&root, &applied.paths),
        paths: applied.paths,
        ..Relocations::default()
    };
    let mut files = Vec::new();
    for done in applied.done {
        let Done::Reverted(list) = done else {
            continue;
        };
        for one in list {
            let Discarded::Done { kept, id, .. } = one.discarded else {
                continue;
            };
            let renamed = one.relocated.and_then(|relocated| {
                relocations.rewritten.extend(relocated.rewritten);
                let renamed = relocated.moves.first().map(|m| m.from.clone());
                relocations.moves.extend(relocated.moves);
                return renamed;
            });
            files.push(DiscardedFile {
                path: one.path,
                kept,
                id,
                renamed,
            });
        }
    }
    return Ok(DiscardedAll { files, relocations });
}

/// Puts back what `discard_all` changed, `files` as it answered them, in the opposite order: each rename done again,
/// and each file as it was, with its credits, while it is still what the discard left, see `Op::Undiscard`. Refused with
/// `ChangedSinceRead` at the first file that moved on since, the files before it staying back.
#[tauri::command(async)]
#[specta::specta]
pub fn undo_discard_all(
    root_path: String,
    files: Vec<DiscardedFile>,
) -> Result<Relocations, KiokuError> {
    let ops = files
        .into_iter()
        .rev()
        .map(|file| Op::Undiscard {
            path: file.path,
            blob: file.kept,
            seen: file.id,
            to: file.renamed,
        })
        .collect();
    let root = root(&root_path)?;
    return Ok(relocations(&root, apply::apply(&root, &Author::You, ops)?));
}

/// Puts back what `revert_change`, `discard_change` or `discard_rename` overwrote, `kept` as it answered, while the
/// file is still `seen`, the blob id it left, `None` for no file, with the credits it had: a discarded agent's or
/// outside change is credited to them again. For a rename discarded, `to` is the path it had, and the page is renamed
/// there again first, see `Op::Undiscard`. For the window's Undo of a Discard; answers what the rename moved, empty
/// without one.
#[tauri::command(async)]
#[specta::specta]
pub fn undo_discard(
    root_path: String,
    path: String,
    kept: String,
    seen: Option<String>,
    to: Option<String>,
) -> Result<Relocations, KiokuError> {
    let op = Op::Undiscard {
        path,
        blob: Some(kept),
        seen,
        to,
    };
    let root = root(&root_path)?;
    return Ok(relocations(
        &root,
        apply::apply(&root, &Author::You, vec![op])?,
    ));
}

/// What applied ops moved, rewrote and changed, for the window to follow
fn relocations(root: &Path, applied: apply::Applied) -> Relocations {
    let mut relocations = Relocations {
        tree: listing::change(root, &applied.paths),
        paths: applied.paths,
        ..Relocations::default()
    };
    for done in applied.done {
        if let Done::Moved(relocated) = done {
            relocations.moves.extend(relocated.moves);
            relocations.rewritten.extend(relocated.rewritten);
        }
    }
    return relocations;
}

/// What the Undo of a delete brought back
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct Brought {
    pub files: Vec<String>,
}

/// Brings back deleted files as they were deleted, from their entries in the trust record, for the window's Undo of
/// a delete: the person's edits and the changes credited to agents or Outside Kioku, still credited, also a file
/// never in a version. A file made again meanwhile stays as it is. Answers the files brought back, with how the file
/// list is now there, so the window doesn't read it all again.
#[tauri::command(async)]
#[specta::specta]
pub fn bring_back(root_path: String, paths: Vec<String>) -> Result<Listed<Brought>, KiokuError> {
    let root = root(&root_path)?;
    let changes = paths
        .into_iter()
        .map(|path| (path, Revert::Deleted))
        .collect();
    let op = Op::Revert { changes };
    let files = apply::apply(&root, &Author::You, vec![op])?.paths;
    let at = files.clone();
    return Ok(Listed::at(&root, Brought { files }, &at));
}

/// Discards a file's change not in a version yet. In a file with credits, agents' writes or outside changes, only their
/// change goes: it is taken out of the file by a three-way merge, keeping the person's edits before, between and after
/// them, see `agent_edits::without_agents`. Where they overlap, nothing changes and the answer is `Tangled`. A file
/// only the person changed goes back to its last version, like `revert_change`, and like it acts only while the file is
/// `seen`.
#[tauri::command(async)]
#[specta::specta]
pub fn discard_change(
    root_path: String,
    path: String,
    seen: Option<String>,
) -> Result<Discarded, KiokuError> {
    return Ok(reverted(&root_path, path, Revert::Agents { seen })?.discarded);
}

/// A file's change not in a version yet in pieces, its parts each credited to who made it, see `parts`
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChangeParts {
    /// Blob id of the file as it was split, `None` when it is deleted. `discard_parts` acts only while the file is
    /// still this.
    pub seen: Option<String>,
    pub pieces: Vec<Piece>,
}

/// Splits a file's change since its last version into parts, each with its id and who made it. An outside change
/// not credited yet is credited first.
#[tauri::command(async)]
#[specta::specta]
pub fn change_parts(root_path: String, path: String) -> Result<ChangeParts, KiokuError> {
    return Ok(read_parts(&root(&root_path)?, &path)?.parts);
}

/// The text of a file on disk, for the review's side of now. As `read_text`, but it also reads a hidden file, such
/// as `.gitignore`, once git lists it as changed, so its outside edit can be reviewed; `.git/` never is.
#[tauri::command(async)]
#[specta::specta]
pub fn read_change_text(root_path: String, path: String) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let file = if files::is_hidden_path(&path) {
        if !trust::changes(&root)?
            .iter()
            .any(|change| change.path == path)
        {
            return Err(KiokuError::invalid(format!(
                "{path} is hidden and not changed, so Kioku doesn't read it"
            )));
        }
        files::resolve(&root, &path).map_err(KiokuError::invalid)?
    } else {
        files::resolve_shown(&root, &path).map_err(KiokuError::invalid)?
    };
    if !file.is_file() {
        return Err(KiokuError::not_found(format!("No file at {path}")));
    }
    return Ok(files::read(&root, &path)?);
}

/// Splits the change from `before` to `after` into pieces as `change_parts` does, for diffs nothing acts on, such as
/// a version against the one before or a view's YAML. Nothing credits them, so every part reads as yours.
#[tauri::command(async)]
#[specta::specta]
pub fn split_texts(before: String, after: String) -> Result<Vec<Piece>, KiokuError> {
    return Ok(parts::split(&before, &after));
}

/// Discards some of a file's parts by id, putting each back to its text in the last version, as the review showed
/// them for `seen`. Refused with `ChangedSinceRead` when the file is no longer `seen` or a part isn't in it any
/// more, so the review reads it again and shows the file as it is. The write is made from `seen` with
/// `Merge::Never`, since the parts were worked out against what the person saw.
#[tauri::command(async)]
#[specta::specta]
pub fn discard_parts(
    root_path: String,
    path: String,
    seen: String,
    ids: Vec<String>,
) -> Result<(), KiokuError> {
    let root = root(&root_path)?;
    let read = read_parts(&root, &path)?;
    let now = read.chosen(&seen, &ids, "discard")?;
    let text = parts::join(&read.parts.pieces, |part| {
        if ids.contains(&part.id) {
            &part.before
        } else {
            &part.after
        }
    });
    let op = Op::Write {
        path,
        text,
        base: Base::Text(now),
        merge: Merge::Never,
    };
    apply::apply_one(&root, &Author::You, op)?;
    // A part an agent or outside change wrote can be gone now, and with it the file's credit
    workspace::locked(&root, || agent_edits::prune_attribution_locked(&root))?;
    return Ok(());
}

/// A file's parts as `change_parts` splits them, with its text now
struct Read {
    parts: ChangeParts,
    now: Option<String>,
}

impl Read {
    /// The file's text, while it is still `seen` and has every part `ids` names
    fn chosen(&self, seen: &str, ids: &[String], action: &str) -> Result<String, KiokuError> {
        let has_all = ids.iter().all(|id| {
            self.parts
                .pieces
                .iter()
                .filter_map(Piece::part)
                .any(|part| &part.id == id)
        });
        return match &self.now {
            Some(now) if self.parts.seen.as_deref() == Some(seen) && has_all => Ok(now.clone()),
            _ => Err(KiokuError::new(
                ErrorKind::ChangedSinceRead,
                format!(
                    "This changed since it was read. It shows what is there now; {action} the change again."
                ),
            )),
        };
    }
}

fn read_parts(root: &Path, path: &str) -> Result<Read, KiokuError> {
    let file = files::resolve(root, path).map_err(KiokuError::invalid)?;
    let now = if file.is_file() {
        let bytes = std::fs::read(&file).map_err(|e| format!("Can't read {path}: {e}"))?;
        let text = String::from_utf8(bytes)
            .map_err(|_| KiokuError::invalid(format!("{path} isn't text")))?;
        Some(text)
    } else {
        None
    };
    workspace::locked(root, || {
        agent_edits::credit_outside_at(root, &[path.to_string()])
    })?;
    // A renamed file's change is against its text under the old name
    let renamed_from = match &now {
        Some(_) => renames::renamed_from(root, path)?,
        None => None,
    };
    let base = match renamed_from {
        Some(from) => Some(format!("HEAD:{from}")),
        None => trust::base_of(root, path, trust::Origin::You)?,
    };
    let before = match base {
        Some(spec) => git::read_blob(root, &spec).map_err(KiokuError::git)?,
        None => None,
    }
    .unwrap_or_default();
    let text = now.as_deref().unwrap_or("");
    let mut pieces = parts::split(&before, text);
    parts::credit(&mut pieces, &before, text, &credit_of(root, path)?);
    return Ok(Read {
        parts: ChangeParts {
            seen: now.as_deref().map(|t| files::blob_id(t.as_bytes())),
            pieces,
        },
        now,
    });
}

/// Who wrote a file not in a version yet, from its credits
fn credit_of(root: &Path, path: &str) -> Result<Credit, KiokuError> {
    let by = agent_edits::attribution(root)?
        .remove(path)
        .unwrap_or_default();
    let Some(first) = by.first() else {
        return Ok(Credit::You);
    };
    let blob = |id: &str| git::read_blob(root, id).map_err(KiokuError::git);
    let before = match first.before.as_deref() {
        Some(agent_edits::NO_FILE) => Some(String::new()),
        Some(id) => blob(id)?,
        None => None,
    };
    let mut sessions = Vec::with_capacity(by.len());
    for credit in &by {
        sessions.push(Session {
            is_outside: credit.is_outside(),
            agent: credit.agent.clone(),
            session: credit.session.clone(),
            written: match credit.written.as_deref() {
                Some(id) => blob(id)?,
                None => None,
            },
        });
    }
    return Ok(Credit::Agents { sessions, before });
}

/// A file not in a version yet, with the agent sessions and outside changes whose writes are in it
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    #[serde(flatten)]
    pub change: Change,
    /// Empty when only the person changed it
    pub agents: Vec<AgentEdit>,
    /// The person's own edits are in it, beside any credited ones, see `agent_edits::has_persons_edits`. Discard of
    /// a file with credits keeps them.
    pub has_yours: bool,
    /// For a file added by renaming or moving one, the path it had in the last version, which `base` is then of
    pub renamed_from: Option<String>,
    /// For a page deleted, or added by renaming or moving one, its title in the last version, which the window no
    /// longer finds at a path
    pub base_title: Option<String>,
    /// For a file deleted by renaming or moving it, its path now
    pub renamed_to: Option<String>,
}

/// One agent session's writes to a file not in a version yet, or the changes made outside Kioku, as the window shows
/// them. Its stored form is `agent_edits::Attribution`.
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AgentEdit {
    /// The agent's name, such as "Claude Code", or "Outside Kioku"
    pub agent: String,
    /// Made outside Kioku, by an app Kioku can't name, rather than by an agent
    pub outside: bool,
    pub session: String,
    /// What its writes to the file do, in the agent's words, oldest first
    pub reasons: Vec<String>,
    /// The name the agent gave its session's work, the message of their version
    pub summary: Option<String>,
    /// Blob id of the file as the agent last wrote it, `None` when it deleted or moved it
    pub written: Option<String>,
    /// Unix milliseconds of its last write; the newest write of the workspace has the largest
    pub time: i64,
}

impl From<Attribution> for AgentEdit {
    fn from(by: Attribution) -> AgentEdit {
        return AgentEdit {
            outside: by.is_outside(),
            agent: by.agent,
            session: by.session,
            reasons: by.reasons,
            summary: by.summary,
            written: by.written,
            time: by.time,
        };
    }
}

/// Runs without the lock, so a poll over thousands of changed files never holds up saving. Outside changes are
/// checked again under it, since an app or agent write landing meanwhile could look like one, and credited to Outside
/// Kioku. The credits are read under it, since an agent's write through `kioku mcp` is credited after its file is
/// recorded and would otherwise show as the person's.
#[tauri::command(async)]
#[specta::specta]
pub fn changes(root_path: String) -> Result<Vec<FileChange>, KiokuError> {
    let root = root(&root_path)?;
    let listing = lap("changes: list");
    let mut list = trust::changes(&root)?;
    drop(listing);
    let crediting = lap("changes: credits");
    let mut attribution = workspace::locked(&root, || {
        if list.iter().any(|c| c.origin == trust::Origin::Outside) {
            list = trust::recheck_outside(&root, std::mem::take(&mut list))?;
            let found = trust::outside_in(&root, &mut list)?;
            agent_edits::credit_outside(&root, found)?;
        }
        return agent_edits::attribution(&root);
    })?;
    drop(crediting);
    let _pairing = lap("changes: renames and titles");
    let renames = renames::renames(&root, &list);
    // A renamed file's last version is under the path it had
    let heads: std::collections::HashMap<String, Option<String>> = list
        .iter()
        .map(|c| (c.path.clone(), c.head().map(str::to_string)))
        .collect();
    return Ok(list
        .into_iter()
        .map(|mut change| {
            let credits = attribution.remove(&change.path).unwrap_or_default();
            let renamed_from = renames
                .iter()
                .find(|r| r.to == change.path)
                .map(|r| r.from.clone());
            let head = match &renamed_from {
                Some(from) => heads.get(from).cloned().flatten(),
                None => change.head().map(str::to_string),
            };
            let has_yours =
                agent_edits::has_persons_edits(&credits, change.id.as_deref(), head.as_deref());
            let agents = credits.into_iter().map(AgentEdit::from).collect();
            let renamed_to = renames
                .iter()
                .find(|r| r.from == change.path)
                .map(|r| r.to.clone());
            if let Some(from) = &renamed_from {
                change.base = Some(format!("HEAD:{from}"));
            }
            let in_last_version = match (&renamed_from, change.state) {
                (Some(from), _) => Some(from.as_str()),
                (None, git::FileState::Deleted) => Some(change.path.as_str()),
                _ => None,
            };
            let base_title = in_last_version.and_then(|path| title_in_last_version(&root, path));
            return FileChange {
                change,
                agents,
                has_yours,
                renamed_from,
                base_title,
                renamed_to,
            };
        })
        // A page the person made and deleted since the last version is no change to it, so only Trash lists it.
        // A credited such delete stays, for the person to review.
        .filter(|c| c.change.is_in_git() || !c.agents.is_empty())
        .collect());
}

/// The title the page at `path` had in the last version, `None` for another file or one git can't read
fn title_in_last_version(root: &Path, path: &str) -> Option<String> {
    if !kioku_format::names::is_page(path) {
        return None;
    }
    let text = git::run_ok(root, &["show", &format!("HEAD:{path}")]).ok()?;
    return Some(
        kioku_format::title::read(path, &text).words(crate::modules::pages::shown::today()),
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::environment::git;
    use crate::modules::files::{self, trust};
    use crate::modules::history;
    use crate::modules::pages::commands::remove_path;
    use crate::modules::pages::commands::save_page;
    use crate::modules::testing::*;

    /// The git processes of a typing save as the window makes it: the save, then the change list it follows. The next
    /// version's name and the page's last edit are read only when the page's change comes, goes or changes hands, as
    /// at the first save after a version.
    #[test]
    fn a_typing_save_runs_at_most_four_git_processes() {
        let (dir, root) = saved_plan();
        let text = |n: usize| PLAN.replace("One", &format!("One {n}"));
        save_page(root.clone(), "Plan.md".into(), text(1), Some(PLAN.into())).unwrap();
        changes(root.clone()).unwrap();
        let counting = git::faults::count();

        save_page(root.clone(), "Plan.md".into(), text(2), Some(text(1))).unwrap();
        let save = counting.take();
        let listed = changes(root.clone()).unwrap();
        let list = counting.take();
        history::commands::version_message(root.clone()).unwrap();
        let message = counting.take();
        history::commands::last_edit(root.clone(), "Plan.md".into()).unwrap();
        let edit = counting.take();

        assert_eq!(read(&dir, "Plan.md"), text(2));
        assert_eq!(listed.len(), 1);
        assert!(
            save.len() + list.len() <= 4,
            "save {save:?}, changes {list:?}"
        );
        // Each one git process when they are read
        assert_eq!((message.len(), edit.len()), (1, 1), "{message:?} {edit:?}");
    }

    #[test]
    fn revert_restores_files_that_are_not_text_byte_for_byte() {
        let (dir, root) = workspace();
        let image: &[u8] = &[0x89, b'P', b'N', b'G', 0x00, 0xff, 0xfe, 0x80];
        files::write_bytes(dir.path(), "logo.png", image).unwrap();
        trust::trust_current(dir.path(), &["logo.png".to_string()]).unwrap();
        history::git::commit(dir.path(), &["logo.png".to_string()], "Logo").unwrap();
        files::write_bytes(dir.path(), "logo.png", b"edited").unwrap();
        trust::trust_current(dir.path(), &["logo.png".to_string()]).unwrap();

        revert_change(root.clone(), "logo.png".into(), seen(&root, "logo.png")).unwrap();

        assert_eq!(std::fs::read(dir.path().join("logo.png")).unwrap(), image);
        assert_eq!(origin_of(&root, "logo.png"), None);
    }

    #[test]
    fn revert_keeps_a_file_whose_last_version_git_cant_read() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Plan.md".into(), "Edited\n".into()).unwrap();
        // The version's blob is gone from the object store, as a damaged disk or a prune leaves it
        let id = git::run_ok(dir.path(), &["rev-parse", "HEAD:Plan.md"]).unwrap();
        let id = id.trim();
        let object = dir
            .path()
            .join(".git/objects")
            .join(&id[..2])
            .join(&id[2..]);
        std::fs::remove_file(object).unwrap();

        assert!(revert_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).is_err());
        assert_eq!(read(&dir, "Plan.md"), "Edited\n");
    }

    #[test]
    fn revert_brings_back_attachments_of_a_deleted_folder() {
        let (dir, root) = workspace();
        let image: &[u8] = &[0x89, b'P', b'N', b'G', 0x00, 0xff, 0xfe, 0x80];
        let pdf: &[u8] = b"%PDF-1.7\n\x00\xe2\xe3\xcf\xd3\n";
        files::write_bytes(dir.path(), "Trip/photo.png", image).unwrap();
        files::write_bytes(dir.path(), "Trip/plan.pdf", pdf).unwrap();
        let both = ["Trip/photo.png".to_string(), "Trip/plan.pdf".to_string()];
        trust::trust_current(dir.path(), &both).unwrap();
        history::git::commit(dir.path(), &both, "Trip").unwrap();
        remove_path(root.clone(), "Trip".into()).unwrap();

        // The person's own delete, undone file by file
        for file in &both {
            revert_change(root.clone(), file.clone(), seen(&root, file)).unwrap();
        }

        assert_eq!(
            std::fs::read(dir.path().join("Trip/photo.png")).unwrap(),
            image
        );
        assert_eq!(
            std::fs::read(dir.path().join("Trip/plan.pdf")).unwrap(),
            pdf
        );
        assert_eq!(origin_of(&root, "Trip/photo.png"), None);
    }

    #[test]
    fn a_page_never_in_a_version_comes_back_after_its_delete_also_after_a_version() {
        let (dir, root) = saved_plan();
        let page = "Fresh start\r\n\tindented ✓\n";
        write_text(root.clone(), "Today.md".into(), page.into()).unwrap();
        remove_path(root.clone(), "Today.md".into()).unwrap();

        // Changes leaves it out, since it is no change to the last version; Trash lists it
        let list = changes(root.clone()).unwrap();
        assert!(list.iter().all(|c| c.change.path != "Today.md"));
        revert_change(root.clone(), "Today.md".into(), seen(&root, "Today.md")).unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("Today.md")).unwrap(),
            page.as_bytes()
        );

        // Deleted again, no version holds the deletion, so it still comes back after one
        remove_path(root.clone(), "Today.md".into()).unwrap();
        write_text(root.clone(), "Plan.md".into(), "Edited\n".into()).unwrap();
        crate::modules::history::commands::make_version(root.clone(), None).unwrap();
        assert!(changes(root.clone()).unwrap().is_empty());
        revert_change(root.clone(), "Today.md".into(), seen(&root, "Today.md")).unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("Today.md")).unwrap(),
            page.as_bytes()
        );
    }

    #[test]
    fn a_deleted_page_comes_back_with_the_edits_since_its_last_version() {
        let (dir, root) = saved_plan();
        let edited = PLAN.replace("Two", "Two, edited");
        write_text(root.clone(), "Plan.md".into(), edited.clone()).unwrap();
        remove_path(root.clone(), "Plan.md".into()).unwrap();

        revert_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();

        assert_eq!(read(&dir, "Plan.md"), edited);
        assert_eq!(origin_of(&root, "Plan.md"), Some(trust::Origin::You));
    }

    #[test]
    fn a_deleted_outside_change_comes_back_still_credited() {
        let (dir, root) = saved_plan();
        let mine = PLAN.replace("Two", "Two, mine");
        write_text(root.clone(), "Plan.md".into(), mine.clone()).unwrap();
        std::fs::write(dir.path().join("Plan.md"), "Outside\n").unwrap();
        remove_path(root.clone(), "Plan.md".into()).unwrap();

        revert_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();
        assert_eq!(read(&dir, "Plan.md"), "Outside\n");
        assert_eq!(credits_of(&root, "Plan.md"), outside_only());
        discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();
        assert_eq!(read(&dir, "Plan.md"), mine);
        assert_eq!(credits_of(&root, "Plan.md"), Some(Vec::new()));
    }

    #[test]
    fn a_discard_or_revert_of_a_file_that_changed_since_the_review_changes_nothing() {
        let (dir, root) = saved_plan();
        // The person's edit, reviewed, then an agent's write the review never showed
        write_text(root.clone(), "Plan.md".into(), PLAN.replace("One", "Mine")).unwrap();
        let reviewed = seen(&root, "Plan.md");
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &PLAN.replace("Four", "Agent's"),
        );
        let unseen = read(&dir, "Plan.md");
        for refused in [
            revert_change(root.clone(), "Plan.md".into(), reviewed.clone()),
            discard_change(root.clone(), "Plan.md".into(), reviewed.clone()),
        ] {
            assert_eq!(refused.unwrap_err().kind, ErrorKind::ChangedSinceRead);
            assert_eq!(read(&dir, "Plan.md"), unseen);
        }

        // An outside change, reviewed, then written again outside Kioku
        std::fs::write(dir.path().join("Plan.md"), "Outside\n").unwrap();
        let reviewed = seen(&root, "Plan.md");
        std::fs::write(dir.path().join("Plan.md"), "Outside again\n").unwrap();
        let refused = discard_change(root.clone(), "Plan.md".into(), reviewed);
        assert_eq!(refused.unwrap_err().kind, ErrorKind::ChangedSinceRead);
        assert_eq!(read(&dir, "Plan.md"), "Outside again\n");
    }

    #[test]
    fn a_discarded_outside_change_comes_back_from_undo_credited_again() {
        let (dir, root) = saved_plan();
        let mine = PLAN.replace("Two", "Two, mine");
        write_text(root.clone(), "Plan.md".into(), mine.clone()).unwrap();
        std::fs::write(dir.path().join("Plan.md"), "Outside\n").unwrap();

        let Discarded::Done { id, kept, .. } =
            discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap()
        else {
            panic!("tangled");
        };
        assert_eq!(read(&dir, "Plan.md"), mine);
        // Nothing but the discard's copy keeps the outside change, and git's gc leaves it
        git::run_ok(dir.path(), &["gc", "-q", "--prune=now"]).unwrap();
        let kept = kept.unwrap();

        // Not over a change made since the discard
        let stale = undo_discard(root.clone(), "Plan.md".into(), kept.clone(), None, None);
        assert_eq!(stale.unwrap_err().kind, ErrorKind::ChangedSinceRead);
        undo_discard(root.clone(), "Plan.md".into(), kept, id, None).unwrap();
        assert_eq!(read(&dir, "Plan.md"), "Outside\n");
        assert_eq!(credits_of(&root, "Plan.md"), outside_only());

        // Done again, and a revert of the person's edit comes back as theirs
        discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();
        assert_eq!(read(&dir, "Plan.md"), mine);
        let Discarded::Done { id, kept, .. } =
            revert_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap()
        else {
            panic!("tangled");
        };
        assert_eq!(read(&dir, "Plan.md"), PLAN);
        undo_discard(root.clone(), "Plan.md".into(), kept.unwrap(), id, None).unwrap();
        assert_eq!(read(&dir, "Plan.md"), mine);
        assert_eq!(credits_of(&root, "Plan.md"), Some(Vec::new()));
    }

    #[test]
    fn an_agents_delete_of_a_page_never_in_a_version_can_be_discarded() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Ideas.md".into(), "Mine\n".into()).unwrap();
        agent_write(
            dir.path(),
            &agent("s1"),
            "Ideas.md",
            Edit::Delete,
            "Tidy",
            None,
        )
        .unwrap();
        // Discarding another change drops credits of files without changes, not this one's
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &PLAN.replace("One", "One by agent"),
        );
        discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();

        let list = changes(root.clone()).unwrap();
        assert_eq!(change_of(&list, "Ideas.md").agents.len(), 1);
        let discarded =
            discard_change(root.clone(), "Ideas.md".into(), seen(&root, "Ideas.md")).unwrap();

        assert_eq!(text_of(&discarded), Some("Mine\n"));
        assert_eq!(read(&dir, "Ideas.md"), "Mine\n");
    }

    /// The file a discard left, `None` when it is gone or the discard was tangled
    fn text_of(discarded: &Discarded) -> Option<&str> {
        return match discarded {
            Discarded::Done { text, .. } => text.as_deref(),
            Discarded::Tangled => None,
        };
    }

    #[test]
    fn discarding_an_agents_change_keeps_the_persons_typing() {
        let (dir, root) = saved_plan();
        let type_into = |from: &str, to: &str| {
            let before = read(&dir, "Plan.md");
            let next = before.replace(from, to);
            save_page(root.clone(), "Plan.md".into(), next, Some(before)).unwrap();
        };
        // Typing before the agent's writes, between them and after them
        type_into("One\n", "One typed\n");
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &read(&dir, "Plan.md").replace("Two\n", "Two by agent\n"),
        );
        type_into("Three\n", "Three typed\n");
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &read(&dir, "Plan.md").replace("Four\n", "Four by agent\n"),
        );
        type_into("Three typed\n", "Three typed again\n");

        let discarded =
            discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();

        let kept = "One typed\n\nTwo\n\nThree typed again\n\nFour\n";
        assert_eq!(text_of(&discarded), Some(kept));
        assert_eq!(read(&dir, "Plan.md"), kept);
        // No longer the agent's, still the person's change
        let change = changes(root.clone()).unwrap().pop().unwrap();
        assert!(change.agents.is_empty());
        // Discarding again puts back the last version
        discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();
        assert_eq!(read(&dir, "Plan.md"), PLAN);
    }

    #[test]
    fn a_change_says_whether_the_persons_edits_are_in_it_beside_an_agents() {
        let (dir, root) = saved_plan();
        let has_yours = || changes(root.clone()).unwrap().pop().unwrap().has_yours;
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &PLAN.replace("Two\n", "Two by agent\n"),
        );
        assert!(!has_yours());

        // Typed before the agent's next write, so the file is as the agent wrote it
        let before = read(&dir, "Plan.md");
        let typed = before.replace("One\n", "One typed\n");
        save_page(root.clone(), "Plan.md".into(), typed.clone(), Some(before)).unwrap();
        assert!(has_yours());
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &typed.replace("Four\n", "Four by agent\n"),
        );
        assert!(has_yours());

        // Once the agent's change is discarded, only the person's is left
        discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();
        let change = changes(root.clone()).unwrap().pop().unwrap();
        assert!(change.agents.is_empty() && change.has_yours);
    }

    #[test]
    fn discarding_an_agents_change_that_overlaps_the_typing_changes_nothing() {
        let (dir, root) = saved_plan();
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &PLAN.replace("Two\n", "Two by agent\n"),
        );
        let before = read(&dir, "Plan.md");
        let typed = before.replace("Two by agent\n", "Two by agent, and typed\n");
        save_page(root.clone(), "Plan.md".into(), typed.clone(), Some(before)).unwrap();

        assert_eq!(
            discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")),
            Ok(Discarded::Tangled)
        );
        assert_eq!(read(&dir, "Plan.md"), typed);
        // Discarding the whole file is still there
        revert_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();
        assert_eq!(read(&dir, "Plan.md"), PLAN);
    }

    #[test]
    fn discarding_an_agents_new_page_removes_it_and_its_deletion_brings_the_page_back() {
        let (dir, root) = saved_plan();
        let create = Edit::Text {
            base: None,
            text: "Agent's\n".to_string(),
        };
        agent_write(dir.path(), &agent("s1"), "Ideas.md", create, "Start", None).unwrap();
        agent_write(
            dir.path(),
            &agent("s1"),
            "Plan.md",
            Edit::Delete,
            "Tidy",
            None,
        )
        .unwrap();

        discard_change(root.clone(), "Ideas.md".into(), seen(&root, "Ideas.md")).unwrap();
        discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();

        assert!(!dir.path().join("Ideas.md").exists());
        assert_eq!(read(&dir, "Plan.md"), PLAN);
        assert!(changes(root).unwrap().is_empty());
    }

    fn change_parts_of(root: &str) -> (String, Vec<parts::ChangePart>) {
        let found = change_parts(root.to_string(), "Plan.md".into()).unwrap();
        let parts = found
            .pieces
            .iter()
            .filter_map(Piece::part)
            .cloned()
            .collect();
        return (found.seen.unwrap(), parts);
    }

    #[test]
    fn parts_are_credited_to_the_person_and_the_agents_that_wrote_them() {
        let (dir, root) = saved_plan();
        let type_into = |from: &str, to: &str| {
            let before = read(&dir, "Plan.md");
            save_page(
                root.clone(),
                "Plan.md".into(),
                before.replace(from, to),
                Some(before),
            )
            .unwrap();
        };
        type_into("One\n", "One typed\n");
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &read(&dir, "Plan.md").replace("Two\n", "Two by s1\n"),
        );
        agent_writes(
            dir.path(),
            "s2",
            "Plan.md",
            &read(&dir, "Plan.md").replace("Three\n", "Three by s2\n"),
        );
        type_into("Four\n", "Four typed\n");

        let (_, parts) = change_parts_of(&root);
        let agent_ = |session: &str| parts::PartAuthor::Agent {
            agent: "Claude Code".to_string(),
            session: session.to_string(),
        };
        let found: Vec<(&str, parts::PartKind, Vec<parts::PartAuthor>)> = parts
            .iter()
            .map(|p| (p.after.as_str(), p.kind, p.authors.clone()))
            .collect();
        assert_eq!(
            found,
            vec![
                (
                    "One typed\n",
                    parts::PartKind::Yours,
                    vec![parts::PartAuthor::You]
                ),
                ("Two by s1\n", parts::PartKind::Agent, vec![agent_("s1")]),
                ("Three by s2\n", parts::PartKind::Agent, vec![agent_("s2")]),
                (
                    "Four typed\n",
                    parts::PartKind::Yours,
                    vec![parts::PartAuthor::You]
                ),
            ]
        );
        // Read again, the parts have the same ids
        let (_, again) = change_parts_of(&root);
        let ids = |parts: &[parts::ChangePart]| -> Vec<String> {
            parts.iter().map(|p| p.id.clone()).collect()
        };
        assert_eq!(ids(&again), ids(&parts));
    }

    #[test]
    fn a_hidden_file_reads_for_the_review_only_while_it_is_changed() {
        let (dir, root) = workspace();
        std::fs::write(dir.path().join(".gitignore"), "drafts/\n").unwrap();

        assert_eq!(
            read_change_text(root.clone(), ".gitignore".into()).unwrap(),
            "drafts/\n"
        );
        assert!(read_text_refuses(&root, ".gitignore"));
        assert!(read_change_text(root.clone(), ".git/config".into()).is_err());

        history::commands::make_version(root.clone(), Some("Ignore drafts".into())).unwrap();
        assert!(read_change_text(root.clone(), ".gitignore".into()).is_err());
        assert_eq!(
            read_change_text(root, "Journal.md".into()).unwrap(),
            "Felt good, see [[Pillars/Health|my health]] and [[Health]].\n"
        );
    }

    fn read_text_refuses(root: &str, path: &str) -> bool {
        crate::modules::files::commands::read_text(root.into(), path.into()).is_err()
    }

    #[test]
    fn split_texts_gives_the_pieces_change_parts_gives() {
        let view = |filter: &str| format!("```kioku.view@1\ndatabase: Books\n{filter}```\n");
        let fixtures = [
            (
                "---\nStatus: Reading\n---\nOne\n\nTwo\n\nThree\n".to_string(),
                "---\nStatus: Done\n---\nOne\n\nTwo changed\n\nThree\n\nFour\n".to_string(),
            ),
            (
                "---\nA: 1\n---\nOne\n".to_string(),
                "---\nA: 1\n---\nOne\nTwo\n".to_string(),
            ),
            (
                format!("Intro\n{}Outro\n", view("")),
                format!("Intro changed\n{}Outro\n", view("filter: Done\n")),
            ),
        ];
        for (before, after) in fixtures {
            let (_dir, root) = workspace();
            write_text(root.clone(), "Plan.md".into(), before.clone()).unwrap();
            crate::modules::history::commands::make_version(root.clone(), Some("Start".into()))
                .unwrap();
            write_text(root.clone(), "Plan.md".into(), after.clone()).unwrap();

            let found = change_parts(root, "Plan.md".into()).unwrap();

            assert_eq!(split_texts(before, after).unwrap(), found.pieces);
        }
    }

    #[test]
    fn parts_are_discarded_by_id_while_the_file_is_as_the_review_saw_it() {
        let (dir, root) = saved_plan();
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            "One changed\n\nTwo\n\nThree\n\nFour changed\n",
        );
        let (seen, parts) = change_parts_of(&root);
        assert_eq!(parts.len(), 2);

        // A part no longer there
        let unknown = discard_parts(
            root.clone(),
            "Plan.md".into(),
            seen.clone(),
            vec!["0000".into()],
        );
        assert_eq!(unknown.unwrap_err().kind, ErrorKind::ChangedSinceRead);

        discard_parts(
            root.clone(),
            "Plan.md".into(),
            seen.clone(),
            vec![parts[1].id.clone()],
        )
        .unwrap();
        assert_eq!(
            read(&dir, "Plan.md"),
            "One changed\n\nTwo\n\nThree\n\nFour\n"
        );
        // The part left keeps its id, and the agent's credit
        let (seen_now, left) = change_parts_of(&root);
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].id, parts[0].id);
        assert_eq!(left[0].kind, parts::PartKind::Agent);

        // The file changed since the review read it
        let stale = discard_parts(
            root.clone(),
            "Plan.md".into(),
            seen,
            vec![parts[0].id.clone()],
        );
        assert_eq!(stale.unwrap_err().kind, ErrorKind::ChangedSinceRead);
        assert_eq!(
            read(&dir, "Plan.md"),
            "One changed\n\nTwo\n\nThree\n\nFour\n"
        );

        // Discarding the last part leaves the last version, and no credit
        discard_parts(
            root.clone(),
            "Plan.md".into(),
            seen_now,
            vec![left[0].id.clone()],
        )
        .unwrap();
        assert_eq!(read(&dir, "Plan.md"), PLAN);
        assert!(changes(root).unwrap().is_empty());
    }

    #[test]
    fn the_parts_of_an_outside_change_are_discarded_one_at_a_time() {
        let (dir, root) = saved_plan();
        std::fs::write(
            dir.path().join("Plan.md"),
            "One elsewhere\n\nTwo\n\nThree\n\nFour elsewhere\n",
        )
        .unwrap();
        let (seen, parts) = change_parts_of(&root);
        assert_eq!(parts.len(), 2);
        assert!(parts.iter().all(|p| p.kind == parts::PartKind::Outside));
        assert!(parts
            .iter()
            .all(|p| p.authors == vec![parts::PartAuthor::Outside]));

        discard_parts(
            root.clone(),
            "Plan.md".into(),
            seen.clone(),
            vec![parts[0].id.clone()],
        )
        .unwrap();

        assert_eq!(
            read(&dir, "Plan.md"),
            "One\n\nTwo\n\nThree\n\nFour elsewhere\n"
        );
        let (_, left) = change_parts_of(&root);
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].after, "Four elsewhere\n");
        assert_eq!(left[0].kind, parts::PartKind::Outside);
    }

    fn change_of<'a>(list: &'a [FileChange], path: &str) -> &'a FileChange {
        return list.iter().find(|c| c.change.path == path).unwrap();
    }

    #[test]
    fn a_rename_lists_as_a_rename_against_the_old_text() {
        let (dir, root) = workspace();
        crate::modules::history::commands::make_version(root.clone(), None).unwrap();
        crate::modules::pages::commands::rename_path(
            root.clone(),
            "Goals/Run.md".into(),
            "Goals/Marathon.md".into(),
        )
        .unwrap();

        let list = changes(root.clone()).unwrap();
        let new = change_of(&list, "Goals/Marathon.md");
        assert_eq!(new.renamed_from.as_deref(), Some("Goals/Run.md"));
        assert_eq!(new.change.base.as_deref(), Some("HEAD:Goals/Run.md"));
        let old = change_of(&list, "Goals/Run.md");
        assert_eq!(old.renamed_to.as_deref(), Some("Goals/Marathon.md"));
        // The same text, so nothing but the name changed
        let parts = change_parts(root.clone(), "Goals/Marathon.md".into()).unwrap();
        assert!(parts.pieces.iter().all(|piece| piece.part().is_none()));

        // A rename with an edit still pairs, and its parts are the edit alone
        write_text(
            root.clone(),
            "Goals/Marathon.md".into(),
            "---\nTerm: Long\n---\nSub four hours.\n".into(),
        )
        .unwrap();
        let list = changes(root.clone()).unwrap();
        assert_eq!(
            change_of(&list, "Goals/Marathon.md")
                .renamed_from
                .as_deref(),
            Some("Goals/Run.md")
        );
        let parts = change_parts(root.clone(), "Goals/Marathon.md".into()).unwrap();
        assert_eq!(parts.pieces.iter().filter_map(Piece::part).count(), 1);

        // Discarding both sides brings the page back under its old name
        revert_change(
            root.clone(),
            "Goals/Marathon.md".into(),
            seen(&root, "Goals/Marathon.md"),
        )
        .unwrap();
        revert_change(
            root.clone(),
            "Goals/Run.md".into(),
            seen(&root, "Goals/Run.md"),
        )
        .unwrap();
        assert!(changes(root).unwrap().is_empty());
        assert!(dir.path().join("Goals/Run.md").is_file());
    }

    #[test]
    fn discarding_a_rename_puts_back_the_page_and_links_and_keeps_other_edits() {
        let (dir, root) = workspace();
        let plans = "Train for [[Run]], see [the plan](Goals/Run.md).\n";
        let notes = "[[run]] after [the squat](Goals/Squat.md).\n";
        write_text(root.clone(), "Plans.md".into(), plans.into()).unwrap();
        write_text(root.clone(), "Notes.md".into(), notes.into()).unwrap();
        crate::modules::history::commands::make_version(root.clone(), None).unwrap();
        let rename = |from: &str, to: &str| {
            crate::modules::pages::commands::rename_path(root.clone(), from.into(), to.into())
                .unwrap()
        };
        rename("Goals/Run.md", "Goals/Marathon.md");
        let plans_renamed = read(&dir, "Plans.md");
        assert_ne!(plans_renamed, plans);
        // The person's own edits: the renamed page's text, and a link in a page the rename rewrote
        let edited = "---\nTerm: Long\n---\nSub four hours.\n";
        write_text(root.clone(), "Goals/Marathon.md".into(), edited.into()).unwrap();
        let notes_now = read(&dir, "Notes.md").replace("Goals/Squat.md", "Journal.md");
        write_text(root.clone(), "Notes.md".into(), notes_now).unwrap();
        let reviewed = seen(&root, "Goals/Marathon.md");

        // Not over an edit the review didn't show
        write_text(root.clone(), "Goals/Marathon.md".into(), "Later\n".into()).unwrap();
        let stale = discard_rename(
            root.clone(),
            "Goals/Marathon.md".into(),
            "Goals/Run.md".into(),
            reviewed,
        );
        assert_eq!(stale.unwrap_err().kind, ErrorKind::ChangedSinceRead);
        assert!(dir.path().join("Goals/Marathon.md").is_file());
        write_text(root.clone(), "Goals/Marathon.md".into(), edited.into()).unwrap();

        let done = discard_rename(
            root.clone(),
            "Goals/Marathon.md".into(),
            "Goals/Run.md".into(),
            seen(&root, "Goals/Marathon.md"),
        )
        .unwrap();

        let moves: Vec<(&str, &str)> = done
            .relocated
            .moves
            .iter()
            .map(|m| (m.from.as_str(), m.to.as_str()))
            .collect();
        assert_eq!(moves, vec![("Goals/Marathon.md", "Goals/Run.md")]);
        assert!(!dir.path().join("Goals/Marathon.md").exists());
        assert_eq!(read(&dir, "Goals/Run.md"), "---\nTerm: Long\n---\n");
        // A page whose links were all that changed reads as it did; one with the person's edit keeps it
        assert_eq!(read(&dir, "Plans.md"), plans);
        assert!(read(&dir, "Notes.md").contains("[the squat](Journal.md)"));
        let left: Vec<String> = changes(root.clone())
            .unwrap()
            .into_iter()
            .map(|c| c.change.path)
            .collect();
        assert_eq!(left, vec!["Notes.md".to_string()]);

        // Undo renames it again, pointing the links at it again, then puts its text back
        let Discarded::Done { id, kept, .. } = done.discarded else {
            panic!("tangled");
        };
        let to = Some("Goals/Marathon.md".to_string());
        undo_discard(root.clone(), "Goals/Run.md".into(), kept.unwrap(), id, to).unwrap();
        assert_eq!(read(&dir, "Goals/Marathon.md"), edited);
        assert!(!dir.path().join("Goals/Run.md").exists());
        assert_eq!(read(&dir, "Plans.md"), plans_renamed);
    }

    /// Every file of the workspace but the hidden ones, by path
    fn files_of(dir: &tempfile::TempDir) -> std::collections::BTreeMap<String, Vec<u8>> {
        fn walk(at: &Path, rel: &str, out: &mut std::collections::BTreeMap<String, Vec<u8>>) {
            for entry in std::fs::read_dir(at).unwrap() {
                let entry = entry.unwrap();
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.') {
                    continue;
                }
                let path = if rel.is_empty() {
                    name
                } else {
                    format!("{rel}/{name}")
                };
                if entry.path().is_dir() {
                    walk(&entry.path(), &path, out);
                } else {
                    out.insert(path, std::fs::read(entry.path()).unwrap());
                }
            }
        }
        let mut out = std::collections::BTreeMap::new();
        walk(dir.path(), "", &mut out);
        return out;
    }

    /// The change list as the review shows it: each change, where a rename had it, and who is credited with it
    fn listed(root: &str) -> Vec<(String, Option<String>, Vec<String>)> {
        return changes(root.to_string())
            .unwrap()
            .into_iter()
            .map(|c| {
                let agents = c.agents.into_iter().map(|a| a.agent).collect();
                return (c.change.path, c.renamed_from, agents);
            })
            .collect();
    }

    /// The changes as the window's review lists them for Discard all: a rename as one item under its new path
    fn reviewed(root: &str) -> Vec<ReviewedChange> {
        let list = changes(root.to_string()).unwrap();
        let paths: Vec<String> = list.iter().map(|c| c.change.path.clone()).collect();
        return list
            .into_iter()
            .filter(|c| c.renamed_to.as_ref().is_none_or(|to| !paths.contains(to)))
            .map(|c| ReviewedChange {
                path: c.change.path,
                from: c.renamed_from.filter(|from| paths.contains(from)),
                seen: c.change.id,
            })
            .collect();
    }

    #[test]
    fn discard_all_takes_out_every_change_as_one_op_and_its_undo_puts_back_every_byte_and_credit() {
        let (dir, root) = workspace();
        let plans = "Pack for [[Trip]].\n";
        let notes = "After [[Trip]], see [the squat](Goals/Squat.md).\n";
        let write = |path: &str, text: &str| {
            write_text(root.clone(), path.into(), text.into()).unwrap();
        };
        write("Trip.md", "North.\n");
        write("Trip/Packing.md", "Boots.\n");
        write("Plans.md", plans);
        write("Notes.md", notes);
        crate::modules::history::commands::make_version(root.clone(), None).unwrap();

        // A rename that moves the page's folder of subpages and rewrites the links in two pages, one of which the
        // person also edited
        crate::modules::pages::commands::rename_path(
            root.clone(),
            "Trip.md".into(),
            "Journey.md".into(),
        )
        .unwrap();
        assert_ne!(read(&dir, "Plans.md"), plans);
        let notes_now = read(&dir, "Notes.md").replace("Goals/Squat.md", "Journal.md");
        write("Notes.md", &notes_now);
        // The person's edit, new page and delete, an agent's new page, and an outside change
        write("Goals/Squat.md", "---\nTerm: Short\n---\nThree sets.\n");
        write("Ideas.md", "Plant herbs.\n");
        remove_path(root.clone(), "Goals/Run.md".into()).unwrap();
        let errands = Edit::Text {
            base: None,
            text: "Buy milk.\n".into(),
        };
        agent_write(
            dir.path(),
            &agent("s1"),
            "Errands.md",
            errands,
            "Note it",
            None,
        )
        .unwrap();
        std::fs::write(dir.path().join("Journal.md"), "Rewritten by another app.\n").unwrap();

        let before = files_of(&dir);
        let listed_before = listed(&root);
        assert!(listed_before
            .iter()
            .any(|(path, from, _)| path == "Journey.md" && from.as_deref() == Some("Trip.md")));
        assert!(listed_before.contains(&("Journal.md".into(), None, outside_only().unwrap())));

        let done = discard_all(root.clone(), reviewed(&root)).unwrap();

        // Every change is gone, and Plans.md, whose links were its only change, went back with the rename alone
        assert!(changes(root.clone()).unwrap().is_empty());
        assert!(!done.files.iter().any(|f| f.path == "Plans.md"));
        assert!(!dir.path().join("Ideas.md").exists());
        assert!(dir.path().join("Trip/Packing.md").is_file());
        assert_eq!(read(&dir, "Plans.md"), plans);
        assert_eq!(read(&dir, "Notes.md"), notes);
        // Nothing but the discard's copies keeps what it took out, and git's gc leaves them
        git::run_ok(dir.path(), &["gc", "-q", "--prune=now"]).unwrap();

        let undone = undo_discard_all(root.clone(), done.files).unwrap();

        assert_eq!(files_of(&dir), before);
        assert_eq!(listed(&root), listed_before);
        assert!(undone
            .moves
            .iter()
            .any(|m| m.from == "Trip.md" && m.to == "Journey.md"));
    }

    #[test]
    fn discard_all_changes_nothing_when_a_file_changed_since_the_review() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Ideas.md".into(), "Plant herbs.\n".into()).unwrap();
        write_text(root.clone(), "Plan.md".into(), "Mine\n".into()).unwrap();
        let changes = reviewed(&root);
        write_text(root.clone(), "Plan.md".into(), "Later\n".into()).unwrap();

        let refused = discard_all(root.clone(), changes).unwrap_err();

        assert_eq!(refused.kind, ErrorKind::ChangedSinceRead);
        assert_eq!(read(&dir, "Ideas.md"), "Plant herbs.\n");
        assert_eq!(read(&dir, "Plan.md"), "Later\n");
    }

    #[test]
    fn discarding_a_new_title_puts_back_links_by_the_old_title() {
        let (dir, root) = saved_plan();
        let welcome = "---\ntitle: Welcome\n---\nPlans live in [[Garden plan]].\n";
        write_text(
            root.clone(),
            "garden-plan.md".into(),
            "---\ntitle: Garden plan\n---\nTomatoes.\n".into(),
        )
        .unwrap();
        write_text(root.clone(), "welcome.md".into(), welcome.into()).unwrap();
        crate::modules::history::commands::make_version(root.clone(), None).unwrap();
        crate::modules::pages::commands::retitle_page(
            root.clone(),
            "garden-plan.md".into(),
            "Garden notes".into(),
        )
        .unwrap();
        let retitled = (read(&dir, "welcome.md"), read(&dir, "garden-notes.md"));
        assert_ne!(retitled.0, welcome);

        let done = discard_rename(
            root.clone(),
            "garden-notes.md".into(),
            "garden-plan.md".into(),
            seen(&root, "garden-notes.md"),
        )
        .unwrap();

        assert_eq!(read(&dir, "welcome.md"), welcome);
        assert!(changes(root.clone()).unwrap().is_empty());

        // Undo gives the page its new title and name again, and the link by the old title follows it again
        let Discarded::Done { id, kept, .. } = done.discarded else {
            panic!("tangled");
        };
        let to = Some("garden-notes.md".to_string());
        undo_discard(root, "garden-plan.md".into(), kept.unwrap(), id, to).unwrap();
        let back = (read(&dir, "welcome.md"), read(&dir, "garden-notes.md"));
        assert_eq!(back, retitled);
    }

    #[test]
    fn a_version_of_a_rename_says_so() {
        let (dir, root) = workspace();
        crate::modules::history::commands::make_version(root.clone(), None).unwrap();
        crate::modules::pages::commands::rename_path(
            root.clone(),
            "Goals/Run.md".into(),
            "Goals/Marathon.md".into(),
        )
        .unwrap();
        crate::modules::history::commands::make_version(root, None).unwrap();
        assert!(log_messages(dir.path())[0].starts_with("Renamed Run to Marathon"));
    }

    #[test]
    fn a_deleted_page_and_an_unrelated_new_one_stay_apart() {
        let (_dir, root) = workspace();
        crate::modules::history::commands::make_version(root.clone(), None).unwrap();
        remove_path(root.clone(), "Journal.md".into()).unwrap();
        write_text(
            root.clone(),
            "Recipes.md".into(),
            "Bread, soup and pie.\n".into(),
        )
        .unwrap();

        let list = changes(root).unwrap();
        assert!(list
            .iter()
            .all(|c| c.renamed_from.is_none() && c.renamed_to.is_none()));
    }
}
