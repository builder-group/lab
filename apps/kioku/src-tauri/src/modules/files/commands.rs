//! The app's commands for files: listing, reading, writing from a base and adding images.

use crate::environment::workspace::{root, LOCK};
use crate::modules::files::trust;
use crate::modules::files::{self, FileEntry};
use crate::modules::history::agent_edits;
use crate::modules::import;
use serde::Serialize;
use std::path::Path;

#[tauri::command(async)]
#[specta::specta]
pub fn list_files(root_path: String) -> Result<Vec<FileEntry>, String> {
    return files::list(&root(&root_path)?);
}

#[tauri::command(async)]
#[specta::specta]
pub fn read_text(root_path: String, path: String) -> Result<String, String> {
    return files::read(&root(&root_path)?, &path);
}

/// Writes a file the app read and changed, such as a row with a new cell value. `base` is the text it read, `None`
/// for a file it creates. When the file changed since, such as by an agent's write, the two merge three ways, and
/// the write is refused with `CHANGED_SINCE_READ` where both change the same lines. A file with an outside change
/// waiting for review is refused too, since recording the write as the person's would also make that change theirs.
#[tauri::command(async)]
#[specta::specta]
pub fn write_text(
    root_path: String,
    path: String,
    content: String,
    base: Option<String>,
) -> Result<Wrote, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    files::resolve(&root, &path)?;
    return trust::locked(&root, || {
        if trust::has_outside_change(&root, &path)? {
            return Err(trust::OUTSIDE_CHANGED.to_string());
        }
        let wrote = write_from(&root, &path, &content, base.as_deref(), Overlap::Refuse)?;
        trust::record(&root, std::slice::from_ref(&path))?;
        return Ok(wrote);
    });
}

/// Writes a page's text the person typed from `base`, the text the page last read or wrote. When an agent wrote
/// the file meanwhile, the typing is merged with its write. Where both change the same lines the typing wins, since
/// it is what the person sees, and the answer says so, so the page can tell them.
#[tauri::command(async)]
#[specta::specta]
pub fn save_page(
    root_path: String,
    path: String,
    content: String,
    base: Option<String>,
) -> Result<Wrote, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    files::resolve(&root, &path)?;
    return trust::locked(&root, || {
        if trust::has_outside_change(&root, &path)? {
            return Err(trust::OUTSIDE_CHANGED.to_string());
        }
        let wrote = write_from(&root, &path, &content, base.as_deref(), Overlap::KeepNew)?;
        trust::record(&root, std::slice::from_ref(&path))?;
        return Ok(wrote);
    });
}

/// How an app write went
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Wrote {
    Written,
    /// The file changed since it was read, and the write was merged with that change
    Merged,
    /// Like `Merged`, and where both changed the same lines the new text took the place of the other change's
    Replaced,
}

/// What a write does where it and a write that landed since its base change the same lines
#[derive(Debug, Clone, Copy)]
enum Overlap {
    /// Refuses with `CHANGED_SINCE_READ`, for an edit made from a read, such as a cell's value
    Refuse,
    /// Takes the new text for those lines, for typing, which the person has on screen
    KeepNew,
}

/// Writes `content`, made from `base`, the text the caller read, `None` for a file it creates. When the file changed
/// since, the two merge three ways. The caller holds the records lock.
fn write_from(
    root: &Path,
    path: &str,
    content: &str,
    base: Option<&str>,
    overlap: Overlap,
) -> Result<Wrote, String> {
    let file = files::resolve(root, path)?;
    let Some(base) = base else {
        if file.exists() {
            return Err(trust::ALREADY_THERE.to_string());
        }
        files::write(root, path, content)?;
        return Ok(Wrote::Written);
    };
    let Ok(current) = std::fs::read(&file) else {
        return Err(trust::DELETED_SINCE_READ.to_string());
    };
    if current == base.as_bytes() {
        files::write(root, path, content)?;
        return Ok(Wrote::Written);
    }
    if current == content.as_bytes() {
        return Ok(Wrote::Merged);
    }
    let current = agent_edits::store_bytes(root, &current)?;
    let base = agent_edits::store_text(root, base)?;
    let proposed = agent_edits::store_text(root, content)?;
    if let Some(bytes) = agent_edits::merge(root, &current, &base, &proposed)? {
        files::write_bytes(root, path, &bytes)?;
        return Ok(Wrote::Merged);
    }
    return match overlap {
        Overlap::Refuse => Err(trust::CHANGED_SINCE_READ.to_string()),
        Overlap::KeepNew => {
            let bytes = agent_edits::merge_keeping_proposed(root, &current, &base, &proposed)?;
            files::write_bytes(root, path, &bytes)?;
            Ok(Wrote::Replaced)
        }
    };
}

/// Adds an image to the workspace, such as a page's uploaded icon or cover, in `folder` under the file's own
/// name, with ` 2` added when that is taken, and returns its path. Only images are accepted.
#[tauri::command(async)]
#[specta::specta]
pub fn add_file(
    root_path: String,
    folder: String,
    name: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let name = import::asset_name(&name);
    if !files::is_image(&name) {
        return Err(format!(
            "{name} isn't an image. Choose a PNG, JPG, GIF, SVG or WebP file."
        ));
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
    files::write_bytes(&root, &path, &bytes)?;
    trust::trust_current(&root, std::slice::from_ref(&path))?;
    return Ok(path);
}

/// Like `add_file` for a file the person picked in the app's file dialog, by its absolute path
#[tauri::command(async)]
#[specta::specta]
pub fn copy_file(root_path: String, folder: String, source: String) -> Result<String, String> {
    let source = Path::new(&source);
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .ok_or_else(|| format!("{} isn't a file", source.display()))?;
    if !files::is_image(&name) {
        return Err(format!(
            "{name} isn't an image. Choose a PNG, JPG, GIF, SVG or WebP file."
        ));
    }
    let bytes = std::fs::read(source).map_err(|e| format!("Can't read {name}: {e}"))?;
    return add_file(root_path, folder, name, bytes);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::changes::commands::changes;
    use crate::modules::database::commands::link_row;
    use crate::modules::history::commands::make_version;
    use crate::modules::testing::write_text;
    use crate::modules::testing::*;
    use std::path::PathBuf;

    #[test]
    fn writes_to_a_page_with_an_outside_change_are_refused() {
        let (dir, root) = workspace();
        std::fs::write(dir.path().join("Goals/Run.md"), "---\nTerm: Agent\n---\n").unwrap();

        let write = write_text(root.clone(), "Goals/Run.md".into(), "mine\n".into());
        let link = link_row(
            root.clone(),
            "Goals".into(),
            "Goals/Run.md".into(),
            "Pillar".into(),
            "Pillars/Health.md".into(),
            true,
        );

        assert_eq!(write.unwrap_err(), trust::OUTSIDE_CHANGED);
        assert_eq!(link.unwrap_err(), trust::OUTSIDE_CHANGED);
        assert_eq!(
            read_text(root.clone(), "Goals/Run.md".into()).unwrap(),
            "---\nTerm: Agent\n---\n"
        );
        assert_eq!(
            origin_of(&root, "Goals/Run.md"),
            Some(trust::Origin::Outside)
        );
    }

    #[test]
    fn saving_a_page_merges_with_an_agents_write_since_it_was_read() {
        let (dir, root) = workspace();
        write_text(
            root.clone(),
            "Plan.md".into(),
            "One\n\nTwo\n\nThree\n".into(),
        )
        .unwrap();
        let agent = agent_edits::Agent {
            name: "Claude Code".to_string(),
            session: "s1".to_string(),
        };
        let base = agent_edits::disk_blob(dir.path(), "Plan.md").unwrap();
        let edit = |text: &str| agent_edits::Edit::Text {
            base: base.clone(),
            text: text.to_string(),
        };
        agent_edits::write(
            dir.path(),
            &agent,
            "Plan.md",
            edit("One\n\nTwo\n\nThree by agent\n"),
            "Why",
            None,
        )
        .unwrap();

        // Typed from the text before the agent's write
        let typed = "One typed\n\nTwo\n\nThree\n";
        let before = Some("One\n\nTwo\n\nThree\n".to_string());
        assert_eq!(
            save_page(root.clone(), "Plan.md".into(), typed.into(), before.clone()),
            Ok(Wrote::Merged)
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("Plan.md")).unwrap(),
            "One typed\n\nTwo\n\nThree by agent\n"
        );
        // Where both change the same lines, the typing wins, and the answer says so
        let typed = "One typed\n\nTwo\n\nThree typed\n";
        let before = Some("One typed\n\nTwo\n\nThree\n".to_string());
        assert_eq!(
            save_page(root, "Plan.md".into(), typed.into(), before),
            Ok(Wrote::Replaced)
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("Plan.md")).unwrap(),
            typed
        );
    }

    #[test]
    fn adds_images_next_to_a_page_under_a_free_name() {
        let (dir, root) = workspace();
        let first = add_file(
            root.clone(),
            "Trip".into(),
            "pho/to.PNG".into(),
            b"a".to_vec(),
        );
        assert_eq!(first.unwrap(), "Trip/pho to.png");
        let second = add_file(
            root.clone(),
            "Trip".into(),
            "pho to.png".into(),
            b"b".to_vec(),
        );
        assert_eq!(second.unwrap(), "Trip/pho to 2.png");
        assert_eq!(
            std::fs::read(dir.path().join("Trip/pho to 2.png")).unwrap(),
            b"b"
        );
        // The app wrote it, so it is the person's change, not one to review
        assert_eq!(
            origin_of(&root, "Trip/pho to.png"),
            Some(trust::Origin::You)
        );
        assert!(add_file(root.clone(), "".into(), "notes.md".into(), b"x".to_vec()).is_err());
        assert!(add_file(root, "../out".into(), "a.png".into(), b"x".to_vec()).is_err());
    }

    #[test]
    fn a_write_from_an_older_read_merges_with_an_agents_write_or_is_refused() {
        let (dir, root) = saved_plan();
        // The app reads the file, then an agent's write lands before the app writes
        let read_by_app = read(&dir, "Plan.md");
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            "One\n\nTwo\n\nThree\n\nFour by agent\n",
        );

        let wrote = super::write_text(
            root.clone(),
            "Plan.md".into(),
            "One set\n\nTwo\n\nThree\n\nFour\n".into(),
            Some(read_by_app.clone()),
        );
        assert_eq!(wrote, Ok(Wrote::Merged));
        assert_eq!(
            read(&dir, "Plan.md"),
            "One set\n\nTwo\n\nThree\n\nFour by agent\n"
        );

        // The same lines: refused, and the agent's write stays
        let stale = "One set\n\nTwo\n\nThree\n\nFour\n".to_string();
        let wrote = super::write_text(
            root.clone(),
            "Plan.md".into(),
            "One set\n\nTwo\n\nThree\n\nFour by app\n".into(),
            Some(stale),
        );
        assert_eq!(wrote.unwrap_err(), trust::CHANGED_SINCE_READ);
        assert_eq!(
            read(&dir, "Plan.md"),
            "One set\n\nTwo\n\nThree\n\nFour by agent\n"
        );

        // A file the app means to create that is there meanwhile, and one deleted since it was read
        let create = super::write_text(root.clone(), "Plan.md".into(), "New\n".into(), None);
        assert_eq!(create.unwrap_err(), trust::ALREADY_THERE);
        std::fs::remove_file(dir.path().join("Journal.md")).unwrap();
        trust::trust_current(dir.path(), &["Journal.md".to_string()]).unwrap();
        let edit = super::write_text(root, "Journal.md".into(), "x\n".into(), Some("y\n".into()));
        assert_eq!(edit.unwrap_err(), trust::DELETED_SINCE_READ);
    }

    #[test]
    fn interleaved_app_and_agent_writes_lose_nothing() {
        let (dir, root) = workspace();
        let lines: Vec<String> = (0..8).map(|i| format!("line {i}")).collect();
        // Two untouched lines between edited ones, so edits of different lines merge
        let text = lines.join("\n\n\n") + "\n";
        super::write_text(root.clone(), "Log.md".into(), text, None).unwrap();
        make_version(root.clone(), Some("Start".into())).unwrap();

        // Even lines are the app's, as read-modify-write with a base, odd lines an agent's through `kioku mcp`'s
        // write, each retried from a fresh read when refused for overlapping a write that landed meanwhile
        let threads: Vec<_> = (0..8)
            .map(|i| {
                let root = root.clone();
                std::thread::spawn(move || {
                    let dir = PathBuf::from(&root);
                    for _ in 0..50 {
                        let before = read_text(root.clone(), "Log.md".into()).unwrap();
                        let next =
                            before.replace(&format!("line {i}\n"), &format!("line {i} done\n"));
                        let done = if i % 2 == 0 {
                            super::write_text(root.clone(), "Log.md".into(), next, Some(before))
                                .is_ok()
                        } else {
                            let base = agent_edits::store_text(&dir, &before).unwrap();
                            let edit = agent_edits::Edit::Text {
                                base: Some(base),
                                text: next,
                            };
                            let session = format!("s{i}");
                            agent_edits::write(&dir, &agent(&session), "Log.md", edit, "Done", None)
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
        }
        // The app's writes and the agents' are both recorded, so nothing is an outside change
        let change = changes(root).unwrap().pop().unwrap();
        assert_eq!(change.change.origin, trust::Origin::You);
        assert_eq!(change.agents.len(), 4);
    }
}
