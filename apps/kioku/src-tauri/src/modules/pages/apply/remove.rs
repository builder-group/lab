//! The ops that take files away or bring them back: `Delete`, `Restore`, `Revert` and `Undiscard`

use super::relocate::{rename, unrename};
use super::write::check_config;
use super::{
    record, refused, resolve, then, Author, Discarded, Done, Failed, Moved, Revert, Reverted, Step,
    Touched, Wrote,
};
use crate::common::{ErrorKind, KiokuError};
use crate::environment::git;
use crate::modules::changes::agent_edits;
use crate::modules::changes::discarded;
use crate::modules::files::{self, trust};
use crate::modules::pages::rename;
use kioku_format::names::{is_page, parent, stem_of};
use kioku_format::title;
use std::path::Path;

pub(super) fn delete(root: &Path, author: &Author, path: &str) -> Result<Step, Failed> {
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
    // Credited first, so Revert brings an outside change back still credited to Outside Kioku
    agent_edits::credit_outside_at(root, &below)?;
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

/// A folder's delete refused for what Kioku doesn't list in it, which Changes couldn't bring back
pub(super) fn holds_unlisted(author: &Author, path: &str, unlisted: &[String]) -> KiokuError {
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

/// `Op::Restore`: every path is checked before the first write, and a write that fails undoes those before it
pub(super) fn restore(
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

/// `Op::Revert`: the changes in order, as one op. Every file is checked against what the review showed before the
/// first one changes, so a file changed since is refused before anything is discarded. A rename discarded moves its
/// folder back and rewrites the pages that link to it, so a later change of the same op follows its file to where
/// that left it, is checked against what that left rather than what the review showed, and is skipped once it is
/// back to its last version: a page whose links were all its change, put back with the rename.
pub(super) fn revert_changes(root: &Path, changes: Vec<(String, Revert)>) -> Result<Step, Failed> {
    let mut found = Vec::with_capacity(changes.len());
    for (path, scope) in &changes {
        resolve(root, path)?;
        let Some(seen) = scope.seen() else {
            found.push(None);
            continue;
        };
        let blob = agent_edits::disk_blob(root, path)?;
        if blob != *seen {
            return Err(changed_since_review().into());
        }
        found.push(blob);
    }
    let mut done: Vec<Reverted> = Vec::new();
    let mut touched: Vec<Touched> = Vec::new();
    let mut moves: Vec<Moved> = Vec::new();
    for ((path, scope), found) in changes.into_iter().zip(found) {
        let at = moved_path(&path, &moves);
        let is_changed = at != path || touched.iter().any(|t| t.path == at);
        let found = if is_changed {
            agent_edits::disk_blob(root, &at)?
        } else {
            found
        };
        if is_changed && scope != Revert::Deleted && found == git::head_blob_id(root, &at)? {
            continue;
        }
        let step = match scope {
            Revert::Rename { from, .. } if from != at => unrename(root, at, from, found),
            // Moved back already, with the folder of a page renamed before it
            Revert::Rename { .. } => {
                revert(root, at, Revert::All { seen: None }, found).map_err(Failed::from)
            }
            scope => revert(root, at, scope, found).map_err(Failed::from),
        };
        let mut step = match step {
            Ok(step) => step,
            Err(Failed {
                error,
                touched: more,
            }) => {
                return Err(Failed {
                    error,
                    touched: then(touched, more),
                })
            }
        };
        // Recorded now, so the next change reads this one's files as the person's, not as changed outside Kioku
        if let Err(error) = record(root, &Author::You, &step.touched) {
            return Err(Failed {
                error,
                touched: then(touched, step.touched),
            });
        }
        for t in &mut step.touched {
            t.record = false;
        }
        if let Done::Reverted(list) = step.done {
            for one in &list {
                moves.extend(one.relocated.iter().flat_map(|r| r.moves.iter().cloned()));
            }
            done.extend(list);
        }
        touched = then(touched, step.touched);
    }
    return Ok(Step {
        done: Done::Reverted(done),
        touched,
    });
}

/// Where `path` is after `moves`, in order, each of a file or a folder with everything in it
fn moved_path(path: &str, moves: &[Moved]) -> String {
    let mut at = path.to_string();
    for Moved { from, to } in moves {
        if at == *from {
            at = to.clone();
        } else if let Some(rest) = at.strip_prefix(&format!("{from}/")) {
            at = format!("{to}/{rest}");
        }
    }
    return at;
}

/// One file's revert of `scope`, the file found as `found`, which `revert_changes` checked against the review
fn revert(
    root: &Path,
    path: String,
    scope: Revert,
    found: Option<String>,
) -> Result<Step, KiokuError> {
    if scope == Revert::Deleted {
        return Ok(match trust::bring_back_locked(root, &path)? {
            Some(content) => reverted(path, Some(content), None),
            None => Step {
                done: Done::Reverted(Vec::new()),
                touched: Vec::new(),
            },
        });
    }
    agent_edits::credit_outside_at(root, std::slice::from_ref(&path))?;
    let by = agent_edits::attribution(root)?
        .remove(&path)
        .unwrap_or_default();
    let is_whole = matches!(scope, Revert::All { .. }) || by.is_empty();
    // What it overwrites or removes, with who made it, so an Undo can put it back
    let keep = |content: Option<Vec<u8>>| -> Result<Step, KiokuError> {
        discarded::keep(
            root,
            discarded::Copy::of(root, &path, &path, found.clone())?,
        )?;
        return Ok(reverted(path.clone(), content, found.clone()));
    };
    // A deletion comes back as it was deleted, with the person's edits since the last version, also a file that
    // was never in one
    if is_whole {
        let copy = discarded::Copy::of(root, &path, &path, None)?;
        if let Some(content) = trust::bring_back_locked(root, &path)? {
            discarded::keep(root, copy)?;
            // Credits whose last write is what came back still hold, such as an outside change deleted after it
            let back = files::blob_id(&content);
            if by.last().and_then(|b| b.written.as_deref()) != Some(back.as_str()) {
                agent_edits::forget_locked(root, &path)?;
            }
            return Ok(reverted(path, Some(content), None));
        }
    }
    let content = if is_whole {
        git::read_blob_bytes(root, &format!("HEAD:{path}"))?
    } else {
        let Some(without) = agent_edits::without_agents(root, found.clone(), &by)? else {
            return Ok(Step {
                done: Done::Reverted(vec![Reverted {
                    path,
                    discarded: Discarded::Tangled,
                    relocated: None,
                }]),
                touched: Vec::new(),
            });
        };
        match without {
            Some(id) => Some(git::read_blob_bytes(root, &id)?.ok_or("Missing content")?),
            None => None,
        }
    };
    // Kept before the records below forget who made the change
    let step = keep(content.clone())?;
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
    return Ok(step);
}

/// A discard refused because the file is no longer what the person reviewed
pub(super) fn changed_since_review() -> KiokuError {
    return KiokuError::new(
        ErrorKind::ChangedSinceRead,
        "This changed since you reviewed it. It shows what is there now; discard it again.",
    );
}

/// `Op::Undiscard`: the kept copy back in place of what the revert left, with its credits and its entry in the trust
/// record, so a discarded agent's or outside change is credited again as it was. With `to`, the rename the revert
/// took back is done again first, from the text the revert left, so it points the links it changed at the page again
/// as the first one did, and the copy then comes back at `to`.
pub(super) fn undiscard(
    root: &Path,
    path: String,
    blob: Option<&str>,
    seen: Option<String>,
    to: Option<String>,
) -> Result<Step, Failed> {
    resolve(root, &path)?;
    let Some(copy) = discarded::find(root, &path, blob)? else {
        return Err(KiokuError::new(
            ErrorKind::NotFound,
            "The discarded change isn't kept any more, so it can't come back.",
        )
        .into());
    };
    if agent_edits::disk_blob(root, &path)? != seen {
        return Err(KiokuError::new(
            ErrorKind::ChangedSinceRead,
            "This changed since it was discarded, so the discarded change didn't come back.",
        )
        .into());
    }
    let (at, done, mut touched) = match to {
        Some(to) => {
            let title = new_title_in(root, &path, &to, copy.blob.as_deref())?;
            let title = title.map(|title| (title, false));
            let moved = rename(root, &Author::You, path, to.clone(), title)?;
            (to, moved.done, moved.touched)
        }
        None => (path, Done::Wrote(Wrote::Written), Vec::new()),
    };
    let put_back = || -> Result<Option<Vec<u8>>, String> {
        let bytes = match &copy.blob {
            Some(blob) => {
                let bytes = git::read_blob_bytes(root, blob)?
                    .ok_or_else(|| format!("Can't find {at} as it was discarded"))?;
                files::write_bytes(root, &at, &bytes)?;
                Some(bytes)
            }
            None => {
                if root.join(&at).exists() {
                    files::remove(root, &at)?;
                }
                None
            }
        };
        trust::put_entry(root, &at, copy.trusted.clone())?;
        agent_edits::put_back_locked(root, &at, copy.credits.clone())?;
        return Ok(bytes);
    };
    let bytes = match put_back() {
        Ok(bytes) => bytes,
        Err(error) => {
            return Err(Failed {
                error: KiokuError::from(error),
                touched,
            })
        }
    };
    // It took its records back itself, so it is only reported
    let back = Touched {
        path: at,
        found: None,
        record: false,
        kept: None,
        written: bytes,
    };
    touched = then(touched, vec![back]);
    return Ok(Step { done, touched });
}

/// The title the page at `path` gets back from its copy `blob` once at `to`, `None` when its `title:` is the same.
/// A rename that came with a new title points links by the old title at the page, which a rename alone leaves.
fn new_title_in(
    root: &Path,
    path: &str,
    to: &str,
    blob: Option<&str>,
) -> Result<Option<String>, KiokuError> {
    let (true, Some(blob)) = (is_page(to), blob) else {
        return Ok(None);
    };
    let Some(copy) = git::read_blob(root, blob)? else {
        return Ok(None);
    };
    let now = std::fs::read_to_string(root.join(path)).unwrap_or_default();
    let title = title::read(to, &copy).text;
    return Ok((title != title::read(to, &now).text).then_some(title));
}

/// A revert's step, with the file it left, `content`, and the blob it overwrote, `kept`. It recorded the file itself,
/// so the file is only reported.
pub(super) fn reverted(path: String, content: Option<Vec<u8>>, kept: Option<String>) -> Step {
    let id = content.as_deref().map(files::blob_id);
    let text = content.and_then(|bytes| String::from_utf8(bytes).ok());
    return Step {
        done: Done::Reverted(vec![Reverted {
            path: path.clone(),
            discarded: Discarded::Done { text, id, kept },
            relocated: None,
        }]),
        touched: vec![Touched {
            path,
            found: None,
            record: false,
            kept: None,
            written: None,
        }],
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::environment::git;
    use crate::modules::pages::commands::{remove_path, write_text};
    use crate::modules::testing::workspace;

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
}
