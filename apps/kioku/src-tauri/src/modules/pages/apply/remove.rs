//! The ops that take files away or bring them back: `Delete`, `Restore` and `Revert`

use super::write::check_config;
use super::{refused, resolve, Author, Discarded, Done, Failed, Revert, Step, Touched, Wrote};
use crate::common::{ErrorKind, KiokuError};
use crate::environment::git;
use crate::modules::changes::discarded;
use crate::modules::files::{self, trust};
use crate::modules::history::agent_edits;
use crate::modules::pages::rename;
use kioku_format::names::{parent, stem_of};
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

pub(super) fn revert(root: &Path, path: String, scope: Revert) -> Result<Step, KiokuError> {
    resolve(root, &path)?;
    let author = Author::You;
    let seen = match &scope {
        Revert::Deleted => {
            let content = trust::bring_back_locked(root, &path)?;
            let Some(content) = content else {
                return Ok(Step {
                    done: Done::Reverted(Discarded::Done {
                        text: None,
                        id: None,
                        kept: None,
                    }),
                    touched: Vec::new(),
                });
            };
            return Ok(reverted(path, Some(content), None));
        }
        Revert::All { seen } | Revert::Agents { seen } | Revert::Outside { seen } => seen.clone(),
        Revert::Rename { .. } => {
            return Err(KiokuError::from("A rename is discarded as a whole"));
        }
    };
    // What the person reviewed, stored so an Undo can put it back
    let found = agent_edits::disk_blob(root, &path)?;
    if found != seen {
        return Err(changed_since_review());
    }
    let is_outside = trust::has_outside_change(root, &path)?;
    let keep = |content: Option<Vec<u8>>| -> Result<Step, KiokuError> {
        if let Some(blob) = &found {
            let copy = discarded::Copy {
                path: path.clone(),
                blob: blob.clone(),
                is_outside,
            };
            discarded::keep(root, copy)?;
        }
        return Ok(reverted(path.clone(), content, found.clone()));
    };
    if let Revert::Outside { .. } = scope {
        trust::undo_locked(root, &path)?;
        return keep(std::fs::read(root.join(&path)).ok());
    }
    if is_outside {
        return Err(refused(&author, ErrorKind::OutsideChanged, &path));
    }
    let by = agent_edits::attribution(root)?
        .remove(&path)
        .unwrap_or_default();
    let is_whole = matches!(scope, Revert::All { .. }) || by.is_empty();
    // A deletion comes back as it was deleted, with the person's edits since the last version, also a file that
    // was never in one
    if is_whole {
        if let Some(content) = trust::bring_back_locked(root, &path)? {
            agent_edits::forget_locked(root, &path)?;
            return keep(Some(content));
        }
    }
    let content = if is_whole {
        git::read_blob_bytes(root, &format!("HEAD:{path}"))?
    } else {
        let Some(without) = agent_edits::without_agents(root, found.clone(), &by)? else {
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
    return keep(content);
}

/// A discard refused because the file is no longer what the person reviewed
pub(super) fn changed_since_review() -> KiokuError {
    return KiokuError::new(
        ErrorKind::ChangedSinceRead,
        "This changed since you reviewed it. It shows what is there now; discard it again.",
    );
}

/// `Op::Undiscard`: the kept copy back in place of what the revert left, an outside change left out of the trust
/// record so it waits for review again
pub(super) fn undiscard(
    root: &Path,
    path: String,
    blob: &str,
    seen: Option<String>,
) -> Result<Step, KiokuError> {
    resolve(root, &path)?;
    let Some(copy) = discarded::find(root, &path, blob)? else {
        return Err(KiokuError::new(
            ErrorKind::NotFound,
            "The discarded change isn't kept any more, so it can't come back.",
        ));
    };
    if agent_edits::disk_blob(root, &path)? != seen {
        return Err(KiokuError::new(
            ErrorKind::ChangedSinceRead,
            "This changed since it was discarded, so the discarded change didn't come back.",
        ));
    }
    let bytes = git::read_blob_bytes(root, &copy.blob)?
        .ok_or_else(|| format!("Can't find {path} as it was discarded"))?;
    files::write_bytes(root, &path, &bytes)?;
    return Ok(Step {
        done: Done::Wrote(Wrote::Written),
        touched: vec![Touched {
            path,
            found: None,
            record: !copy.is_outside,
            kept: None,
            written: Some(bytes),
        }],
    });
}

/// A revert's step, with the file it left, `content`, and the blob it overwrote, `kept`. It recorded the file itself,
/// so the file is only reported.
pub(super) fn reverted(path: String, content: Option<Vec<u8>>, kept: Option<String>) -> Step {
    let id = content.as_deref().map(files::blob_id);
    let text = content.and_then(|bytes| String::from_utf8(bytes).ok());
    return Step {
        done: Done::Reverted(Discarded::Done { text, id, kept }),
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
