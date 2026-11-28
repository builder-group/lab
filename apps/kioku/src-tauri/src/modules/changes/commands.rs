//! The app's commands for changes not in a version yet: listing them, keeping outside changes, and undo,
//! revert and discard.

use crate::environment::workspace::{root, LOCK};
use crate::modules::files;
use crate::modules::files::trust::{self, Change};
use crate::modules::history::agent_edits::{self, Attribution};
use crate::modules::history::git;
use serde::Serialize;
use std::path::Path;

/// Puts a file back to its last version byte for byte, or removes it when it is new: the person's edits and the
/// agents' alike. `discard_change` keeps the person's.
#[tauri::command(async)]
#[specta::specta]
pub fn revert_change(root_path: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    files::resolve(&root, &path)?;
    return trust::locked(&root, || {
        if trust::has_outside_change(&root, &path)? {
            return Err(trust::OUTSIDE_CHANGED.to_string());
        }
        let head = git::read_blob_bytes(&root, &format!("HEAD:{path}"))?;
        put(&root, &path, head.as_deref())?;
        trust::record(&root, std::slice::from_ref(&path))?;
        agent_edits::forget_locked(&root, &path)?;
        return agent_edits::prune_attribution_locked(&root);
    });
}

/// Writes `content` to `path`, or removes the file for `None`
fn put(root: &Path, path: &str, content: Option<&[u8]>) -> Result<(), String> {
    match content {
        Some(content) => files::write_bytes(root, path, content)?,
        None => {
            if root.join(path).exists() {
                files::remove(root, path)?;
            }
        }
    }
    return Ok(());
}

/// What Discard did to a file
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Discarded {
    /// `text` is the file now, `None` when it is gone or not text, for an Undo that writes the old text from it
    Done { text: Option<String> },
    /// The agents' change and the person's edits change the same lines, so only the whole file can be discarded
    Tangled,
}

/// Discards a file's change not in a version yet. In a file agents wrote, only the agents' change goes: it is taken
/// out of the file by a three-way merge, keeping the person's edits before, between and after the agents' writes,
/// see `agent_edits::without_agents`. Where they overlap, nothing changes and the answer is `Tangled`. A file only
/// the person changed goes back to its last version, like `revert_change`.
#[tauri::command(async)]
#[specta::specta]
pub fn discard_change(root_path: String, path: String) -> Result<Discarded, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    files::resolve(&root, &path)?;
    return trust::locked(&root, || {
        if trust::has_outside_change(&root, &path)? {
            return Err(trust::OUTSIDE_CHANGED.to_string());
        }
        let by = agent_edits::attribution(&root)
            .remove(&path)
            .unwrap_or_default();
        let content = if by.is_empty() {
            git::read_blob_bytes(&root, &format!("HEAD:{path}"))?
        } else {
            let current = agent_edits::disk_blob(&root, &path)?;
            let Some(without) = agent_edits::without_agents(&root, current, &by)? else {
                return Ok(Discarded::Tangled);
            };
            match without {
                Some(id) => Some(git::read_blob_bytes(&root, &id)?.ok_or("Missing content")?),
                None => None,
            }
        };
        put(&root, &path, content.as_deref())?;
        trust::record(&root, std::slice::from_ref(&path))?;
        agent_edits::forget_locked(&root, &path)?;
        agent_edits::prune_attribution_locked(&root)?;
        let text = content.and_then(|bytes| String::from_utf8(bytes).ok());
        return Ok(Discarded::Done { text });
    });
}

/// One change of a file to discard, as the review splits the file against its last version: `after` is the change's
/// text in the file, starting at line `line` counted from 0, and `before` what the last version has there
#[derive(Debug, Clone, serde::Deserialize, specta::Type)]
pub struct DiscardedPart {
    pub line: usize,
    pub before: String,
    pub after: String,
}

/// Discards some of a file's changes, as the review showed them in `seen`, the file's text it split. Refused with
/// `CHANGED_SINCE_READ` when the file is no longer `seen`, or a part's `after` isn't at its line, so the review
/// reloads and shows the file as it is.
#[tauri::command(async)]
#[specta::specta]
pub fn discard_parts(
    root_path: String,
    path: String,
    seen: String,
    parts: Vec<DiscardedPart>,
) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let file = files::resolve(&root, &path)?;
    return trust::locked(&root, || {
        if trust::has_outside_change(&root, &path)? {
            return Err(trust::OUTSIDE_CHANGED.to_string());
        }
        if std::fs::read(&file).ok().as_deref() != Some(seen.as_bytes()) {
            return Err(trust::CHANGED_SINCE_READ.to_string());
        }
        let text = without_parts(&seen, &parts).ok_or(trust::CHANGED_SINCE_READ)?;
        files::write(&root, &path, &text)?;
        trust::record(&root, std::slice::from_ref(&path))?;
        return agent_edits::prune_attribution_locked(&root);
    });
}

/// `text` with each part's `after` at its line put back to its `before`, `None` when a part doesn't match
fn without_parts(text: &str, parts: &[DiscardedPart]) -> Option<String> {
    // Byte offsets where each line starts, and the end
    let mut starts: Vec<usize> = std::iter::once(0)
        .chain(text.match_indices('\n').map(|(i, _)| i + 1))
        .collect();
    if starts.last() != Some(&text.len()) {
        starts.push(text.len());
    }
    let mut sorted: Vec<&DiscardedPart> = parts.iter().collect();
    sorted.sort_by_key(|p| p.line);
    let mut result = String::with_capacity(text.len());
    let mut done = 0;
    for part in sorted {
        let start = *starts.get(part.line)?;
        if start < done || !text[start..].starts_with(&part.after) {
            return None;
        }
        result.push_str(&text[done..start]);
        result.push_str(&part.before);
        done = start + part.after.len();
    }
    result.push_str(&text[done..]);
    return Some(result);
}

/// A file not in a version yet, with the agent sessions whose writes are in it
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    #[serde(flatten)]
    pub change: Change,
    /// Empty when only the person changed it, and for an outside change
    pub agents: Vec<AgentEdit>,
}

/// One agent session's writes to a file not in a version yet, as the window shows them. Its stored form is
/// `agent_edits::Attribution`.
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AgentEdit {
    /// The agent's name, such as "Claude Code"
    pub agent: String,
    pub session: String,
    /// What its writes to the file do, in the agent's words, oldest first
    pub reasons: Vec<String>,
    /// The name the agent gave its session's work, the message of their version
    pub summary: Option<String>,
    /// Blob id of the file as the agent last wrote it, `None` when it deleted or moved it
    pub written: Option<String>,
    /// Unix seconds of its last write
    pub time: i64,
}

impl From<Attribution> for AgentEdit {
    fn from(by: Attribution) -> AgentEdit {
        return AgentEdit {
            agent: by.agent,
            session: by.session,
            reasons: by.reasons,
            summary: by.summary,
            written: by.written,
            time: by.time,
        };
    }
}

/// Runs without the lock, so a poll over thousands of changed files never holds up saving. Only outside
/// changes are checked again under it, since an app or agent write landing meanwhile could look like one.
#[tauri::command(async)]
#[specta::specta]
pub fn changes(root_path: String) -> Result<Vec<FileChange>, String> {
    let root = root(&root_path)?;
    let mut list = trust::changes(&root)?;
    if list.iter().any(|c| c.origin == trust::Origin::Outside) {
        let _guard = LOCK.lock().map_err(|e| e.to_string())?;
        list = trust::recheck_outside(&root, list)?;
    }
    let mut attribution = agent_edits::attribution(&root);
    return Ok(list
        .into_iter()
        .map(|change| {
            let agents = match change.origin {
                trust::Origin::You => attribution
                    .remove(&change.path)
                    .unwrap_or_default()
                    .into_iter()
                    .map(AgentEdit::from)
                    .collect(),
                trust::Origin::Outside => Vec::new(),
            };
            return FileChange { change, agents };
        })
        .collect());
}

/// An outside change as the person reviewed it
#[derive(Debug, Clone, serde::Deserialize, specta::Type)]
pub struct ReviewedChange {
    pub path: String,
    /// The blob id the person saw, `None` for a deletion
    pub id: Option<String>,
}

/// Keeps outside changes as the person's when each file is still what they reviewed, and returns the
/// paths that changed again since, which stay for review
#[tauri::command(async)]
#[specta::specta]
pub fn keep_changes(
    root_path: String,
    changes: Vec<ReviewedChange>,
) -> Result<Vec<String>, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let reviewed: Vec<(String, Option<String>)> =
        changes.into_iter().map(|c| (c.path, c.id)).collect();
    return trust::trust_reviewed(&root(&root_path)?, &reviewed);
}

#[tauri::command(async)]
#[specta::specta]
pub fn undo_change(root_path: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return trust::undo(&root(&root_path)?, &path);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::files::commands::save_page;
    use crate::modules::pages::commands::remove_path;
    use crate::modules::testing::*;

    #[test]
    fn revert_restores_files_that_are_not_text_byte_for_byte() {
        let (dir, root) = workspace();
        let image: &[u8] = &[0x89, b'P', b'N', b'G', 0x00, 0xff, 0xfe, 0x80];
        files::write_bytes(dir.path(), "logo.png", image).unwrap();
        trust::trust_current(dir.path(), &["logo.png".to_string()]).unwrap();
        git::commit(dir.path(), &["logo.png".to_string()], "Logo").unwrap();
        files::write_bytes(dir.path(), "logo.png", b"edited").unwrap();
        trust::trust_current(dir.path(), &["logo.png".to_string()]).unwrap();

        revert_change(root.clone(), "logo.png".into()).unwrap();

        assert_eq!(std::fs::read(dir.path().join("logo.png")).unwrap(), image);
        assert_eq!(origin_of(&root, "logo.png"), None);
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
        git::commit(dir.path(), &both, "Trip").unwrap();
        remove_path(root.clone(), "Trip".into()).unwrap();

        // The person's own delete, undone file by file
        for file in &both {
            revert_change(root.clone(), file.clone()).unwrap();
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

        let discarded = discard_change(root.clone(), "Plan.md".into()).unwrap();

        let kept = "One typed\n\nTwo\n\nThree typed again\n\nFour\n";
        assert_eq!(
            discarded,
            Discarded::Done {
                text: Some(kept.to_string())
            }
        );
        assert_eq!(read(&dir, "Plan.md"), kept);
        // No longer the agent's, still the person's change
        let change = changes(root.clone()).unwrap().pop().unwrap();
        assert!(change.agents.is_empty());
        // Discarding again puts back the last version
        discard_change(root, "Plan.md".into()).unwrap();
        assert_eq!(read(&dir, "Plan.md"), PLAN);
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
            discard_change(root.clone(), "Plan.md".into()),
            Ok(Discarded::Tangled)
        );
        assert_eq!(read(&dir, "Plan.md"), typed);
        // Discarding the whole file is still there
        revert_change(root, "Plan.md".into()).unwrap();
        assert_eq!(read(&dir, "Plan.md"), PLAN);
    }

    #[test]
    fn discarding_an_agents_new_page_removes_it_and_its_deletion_brings_the_page_back() {
        let (dir, root) = saved_plan();
        let create = agent_edits::Edit::Text {
            base: None,
            text: "Agent's\n".to_string(),
        };
        agent_edits::write(dir.path(), &agent("s1"), "Ideas.md", create, "Start", None).unwrap();
        let delete = agent_edits::Edit::Delete;
        agent_edits::write(dir.path(), &agent("s1"), "Plan.md", delete, "Tidy", None).unwrap();

        discard_change(root.clone(), "Ideas.md".into()).unwrap();
        discard_change(root.clone(), "Plan.md".into()).unwrap();

        assert!(!dir.path().join("Ideas.md").exists());
        assert_eq!(read(&dir, "Plan.md"), PLAN);
        assert!(changes(root).unwrap().is_empty());
    }

    #[test]
    fn discarding_parts_needs_the_file_as_the_review_saw_it() {
        let (dir, root) = saved_plan();
        let seen = "One changed\n\nTwo\n\nThree\n\nFour changed\n".to_string();
        files::commands::write_text(
            root.clone(),
            "Plan.md".into(),
            seen.clone(),
            Some(PLAN.into()),
        )
        .unwrap();
        let part = |line: usize, before: &str, after: &str| DiscardedPart {
            line,
            before: before.to_string(),
            after: after.to_string(),
        };

        // A part that isn't where the review put it
        let wrong = discard_parts(
            root.clone(),
            "Plan.md".into(),
            seen.clone(),
            vec![part(2, "Four\n", "Four changed\n")],
        );
        assert_eq!(wrong.unwrap_err(), trust::CHANGED_SINCE_READ);

        discard_parts(
            root.clone(),
            "Plan.md".into(),
            seen.clone(),
            vec![part(6, "Four\n", "Four changed\n")],
        )
        .unwrap();
        assert_eq!(
            read(&dir, "Plan.md"),
            "One changed\n\nTwo\n\nThree\n\nFour\n"
        );

        // The file changed since the review read it
        let stale = discard_parts(
            root,
            "Plan.md".into(),
            seen,
            vec![part(0, "One\n", "One changed\n")],
        );
        assert_eq!(stale.unwrap_err(), trust::CHANGED_SINCE_READ);
        assert_eq!(
            read(&dir, "Plan.md"),
            "One changed\n\nTwo\n\nThree\n\nFour\n"
        );
    }
}
