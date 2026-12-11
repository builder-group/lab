//! The app's commands for Trash: what is gone, bringing it back, and taking it off the list.

use super::list::{self, Group};
use super::record::{self, Record};
use crate::common::{ErrorKind, KiokuError};
use crate::environment::git;
use crate::environment::workspace::{self, root};
use crate::modules::changes::agent_edits;
use crate::modules::database::definition;
use crate::modules::files::names::free_path;
use crate::modules::files::trust;
use crate::modules::pages::apply::{self, Author, Op, Revert};
use crate::modules::pages::listing::Listed;
use kioku_format::names::{name_of, parent, stem_of, strip_md};
use kioku_format::title;
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;

/// How many deletions Trash lists, the newest
const LISTED: usize = 1000;

/// A page or database that is gone
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    /// The page's path as it was, or the database's folder
    pub path: String,
    /// Its title when it went, read from its file as a page's or a database's title is (`title_when_gone`)
    pub title: String,
    pub is_database: bool,
    /// The version that deleted it, `None` while the deletion isn't in a version yet
    pub version: Option<String>,
    /// That version's message
    pub message: Option<String>,
    /// When it was deleted, Unix seconds: its version's time, or when the person or an agent deleted it in Kioku, or
    /// Kioku saw it deleted outside
    pub deleted_at: Option<i64>,
    /// The agent that deleted it, `None` for the person and outside Kioku
    pub agent: Option<String>,
    /// Deleted outside Kioku, and not in a version yet
    pub is_outside: bool,
    /// Pages and rows that went with it
    pub pages_inside: u32,
}

/// The title a page or database had when it went: `title:` of its last text, else a page's leading heading, else its
/// file or folder name. A file git can't read gives its name.
fn title_when_gone(root: &Path, group: &Group) -> String {
    let text = git::read_blob_bytes(root, &group.main().blob)
        .ok()
        .flatten()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .unwrap_or_default();
    if group.is_database {
        return definition::parse(&text)
            .title
            .map(|written| title::words_alone(&written, crate::modules::pages::shown::today()))
            .unwrap_or_else(|| name_of(&group.path).to_string());
    }
    return title::read(&group.path, &text).words(crate::modules::pages::shown::today());
}

/// Where a restore put a page or database
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Restored {
    pub path: String,
    /// Put at the top level, since the folder it was in is gone
    pub is_moved: bool,
}

/// The pages and databases that are gone, newest first: deletions not in a version yet, then those in versions
/// whose page or database wasn't added again since, at most the newest thousand. Leaves out what is there now and
/// what Delete forever took off on this device.
#[tauri::command(async)]
#[specta::specta]
pub fn trash_items(root_path: String) -> Result<Vec<TrashItem>, KiokuError> {
    let root = root(&root_path)?;
    let record = record::read(&root)?;
    let (changes, attribution) = workspace::locked(&root, || {
        let changes = agent_edits::credited_changes(&root)?;
        return Ok::<_, String>((changes, agent_edits::attribution(&root)?));
    })?;
    let mut seen = HashSet::new();
    let mut pending = Vec::new();
    for group in list::pending(&changes) {
        let main = list::main_path(&group.path, group.is_database);
        seen.insert(main.clone());
        let file = group.main();
        let blobs: Vec<&str> = [Some(file.blob.as_str()), file.head.as_deref()]
            .into_iter()
            .flatten()
            .collect();
        if is_forgotten(&record, &main, &blobs) {
            continue;
        }
        // An agent's delete is credited to its session with the time, and one outside Kioku to Outside Kioku with
        // when Kioku saw it
        let credit = attribution
            .get(&main)
            .and_then(|credits| credits.iter().rev().find(|a| a.written.is_none()));
        let is_outside = credit.is_some_and(|c| c.is_outside());
        let deleted_at = match credit {
            Some(credit) => Some(credit.time / 1000),
            None => noted_time(&record, &group.path),
        };
        pending.push(TrashItem {
            agent: credit
                .filter(|c| !c.is_outside())
                .map(|credit| credit.agent.clone()),
            path: group.path.clone(),
            title: title_when_gone(&root, &group),
            is_database: group.is_database,
            version: None,
            message: None,
            deleted_at,
            is_outside,
            pages_inside: group.pages_inside() as u32,
        });
    }
    pending.sort_by_key(|item| std::cmp::Reverse(item.deleted_at.unwrap_or(i64::MIN)));
    let mut items = pending;
    for deletion in list::in_history(&root, seen, LISTED)? {
        let group = &deletion.group;
        let main = list::main_path(&group.path, group.is_database);
        if root.join(&main).exists() || is_forgotten(&record, &main, &[&group.main().blob]) {
            continue;
        }
        items.push(TrashItem {
            path: group.path.clone(),
            title: title_when_gone(&root, group),
            is_database: group.is_database,
            version: Some(deletion.version.clone()),
            message: Some(deletion.message.clone()),
            deleted_at: Some(deletion.time),
            agent: deletion.agents.first().cloned(),
            is_outside: false,
            pages_inside: group.pages_inside() as u32,
        });
    }
    return Ok(items);
}

/// Brings back a page or database from Trash with what went with it, as it was deleted: by the version that deleted
/// it, or, before a version, from the trust record, still credited to who made each change. Where the folder it was
/// in is gone, it comes back at the top level under a free name, as Notion puts a page whose parent is gone among
/// the private pages. Every file comes back byte for byte under its own name, or none does: a file made at one of
/// the paths meanwhile refuses the restore with `createdMeanwhile`. Answers with how the file list is now there.
#[tauri::command(async)]
#[specta::specta]
pub fn restore_from_trash(
    root_path: String,
    path: String,
    version: Option<String>,
) -> Result<Listed<Restored>, KiokuError> {
    let root = root(&root_path)?;
    let group = find(&root, &path, version.as_deref())?;
    let folder = parent(&group.path);
    let is_moved = !folder.is_empty() && !root.join(folder).is_dir();
    let to = if is_moved {
        free_path(&root, "", name_of(&group.path), group.is_database)
    } else {
        group.path.clone()
    };
    let targets: Vec<String> = group
        .files
        .iter()
        .map(|file| moved(&file.path, &group, &to))
        .collect();
    let ops = if version.is_none() && !is_moved {
        // The same restore as the Undo of a delete and Changes' Revert
        vec![Op::Revert {
            changes: group
                .files
                .iter()
                .map(|file| (file.path.clone(), Revert::Deleted))
                .collect(),
        }]
    } else {
        let mut files = Vec::new();
        for (file, target) in group.files.iter().zip(&targets) {
            let bytes = git::read_blob_bytes(&root, &file.blob)
                .map_err(KiokuError::git)?
                .ok_or_else(|| {
                    KiokuError::from(format!(
                        "Can't find {} as it was deleted, so nothing was restored",
                        file.path
                    ))
                })?;
            files.push((target.clone(), bytes));
        }
        vec![Op::Restore { files }]
    };
    // The reverts run one after another, so a path taken meanwhile is refused before the first file comes back, and
    // named for the person
    if let Some(taken) = targets.iter().find(|path| root.join(path).exists()) {
        return Err(KiokuError::new(
            ErrorKind::CreatedMeanwhile,
            format!(
                "{} is there again, so nothing was restored. Move it away, then restore again.",
                name_of(taken)
            ),
        ));
    }
    let written = apply::apply(&root, &Author::You, ops)?.paths;
    // Back elsewhere, its old path stays gone, so the entry leaves Trash as Delete forever's does
    if is_moved {
        forget(&root, &group)?;
    }
    return Ok(Listed::at(&root, Restored { path: to, is_moved }, &written));
}

/// Takes a page or database off Trash on this device. Its versions stay in history, where the page's history and
/// the review still read them; a deletion not in a version yet stays in Changes until the next version. Files no
/// version has are let go of for good: the trust record and agents' credits drop them, so Changes and Undo no longer
/// bring them back.
#[tauri::command(async)]
#[specta::specta]
pub fn delete_forever(
    root_path: String,
    path: String,
    version: Option<String>,
) -> Result<(), KiokuError> {
    let root = root(&root_path)?;
    let group = find(&root, &path, version.as_deref())?;
    return forget(&root, &group);
}

/// Takes a group off Trash on this device, by its page's or `database.yaml`'s blob, and before a version also the
/// blob the version will name as deleted
fn forget(root: &Path, group: &Group) -> Result<(), KiokuError> {
    let file = group.main();
    let blobs = [Some(file.blob.clone()), file.head.clone()]
        .into_iter()
        .flatten()
        .filter(|blob| !blob.contains(':'))
        .collect();
    let main = list::main_path(&group.path, group.is_database);
    let paths: Vec<String> = group.files.iter().map(|file| file.path.clone()).collect();
    return workspace::locked(root, || {
        record::forget(root, &main, blobs)?;
        if !trust::forget_new_deletions(root, &paths)?.is_empty() {
            agent_edits::prune_attribution_locked(root)?;
        }
        return Ok::<(), KiokuError>(());
    });
}

/// The group a Trash item names: of the deletions not in a version yet, or of the version's
fn find(root: &Path, path: &str, version: Option<&str>) -> Result<Group, KiokuError> {
    let groups = match version {
        Some(version) => list::groups(list::deleted_in(root, version)?),
        None => list::pending(&workspace::locked(root, || {
            agent_edits::credited_changes(root)
        })?),
    };
    return groups
        .into_iter()
        .find(|group| group.path == path)
        .ok_or_else(|| {
            KiokuError::new(
                ErrorKind::NotFound,
                format!("{} isn't in Trash any more", stem_of(path)),
            )
        });
}

fn is_forgotten(record: &Record, main: &str, blobs: &[&str]) -> bool {
    return record
        .forgotten
        .get(main)
        .is_some_and(|forgotten| blobs.iter().any(|blob| forgotten.contains(*blob)));
}

/// When the person deleted the page or database at `path`, or the folder it went with
fn noted_time(record: &Record, path: &str) -> Option<i64> {
    let mut candidate = path;
    loop {
        for key in [candidate, strip_md(candidate)] {
            if let Some(time) = record.deleted.get(key) {
                return Some(*time);
            }
        }
        if candidate.is_empty() {
            return None;
        }
        candidate = parent(candidate);
    }
}

/// Where a file of `group` goes when the group comes back at `to`
fn moved(path: &str, group: &Group, to: &str) -> String {
    if path == list::main_path(&group.path, group.is_database) {
        return list::main_path(to, group.is_database);
    }
    let (from, into) = if group.is_database {
        (group.path.as_str(), to)
    } else {
        (strip_md(&group.path), strip_md(to))
    };
    return match path.strip_prefix(from) {
        Some(rest) => format!("{into}{rest}"),
        None => path.to_string(),
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::history::commands::make_version;
    use crate::modules::pages::commands::remove_path;
    use crate::modules::testing::{agent, agent_write, read, saved_plan, write_text, Edit, PLAN};

    fn paths(root: &str) -> Vec<String> {
        return trash_items(root.to_string())
            .unwrap()
            .into_iter()
            .map(|item| item.path)
            .collect();
    }

    fn item(root: &str, path: &str) -> TrashItem {
        return trash_items(root.to_string())
            .unwrap()
            .into_iter()
            .find(|item| item.path == path)
            .unwrap();
    }

    #[test]
    fn a_deleted_page_is_in_trash_before_and_after_its_version_and_leaves_it_when_restored() {
        let (dir, root) = saved_plan();
        remove_path(root.clone(), "Plan.md".into()).unwrap();

        let before = item(&root, "Plan.md");
        assert_eq!(before.version, None);
        assert!(before.deleted_at.is_some());
        make_version(root.clone(), None).unwrap();
        let after = item(&root, "Plan.md");
        assert!(after.version.is_some());
        assert!(after.deleted_at.is_some());

        let restored = restore_from_trash(root.clone(), "Plan.md".into(), after.version).unwrap();
        assert_eq!(
            restored.answer,
            Restored {
                path: "Plan.md".into(),
                is_moved: false
            }
        );
        assert_eq!(read(&dir, "Plan.md"), PLAN);
        assert!(!paths(&root).contains(&"Plan.md".to_string()));
    }

    #[test]
    fn git_failing_to_read_a_deleted_version_is_a_git_error() {
        let (_dir, root) = saved_plan();
        remove_path(root.clone(), "Plan.md".into()).unwrap();
        make_version(root.clone(), None).unwrap();
        let version = item(&root, "Plan.md").version;
        let _failing = git::faults::fail(&["cat-file", "blob"]);
        let refused = restore_from_trash(root.clone(), "Plan.md".into(), version).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Git);
    }

    #[test]
    fn a_page_comes_back_with_its_subpages_and_edits_before_a_version() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Plan/Step.md".into(), "First step\n".into()).unwrap();
        write_text(root.clone(), "Plan.md".into(), "Edited\n".into()).unwrap();
        remove_path(root.clone(), "Plan.md".into()).unwrap();
        remove_path(root.clone(), "Plan".into()).unwrap();

        // One entry for the page and its subpage
        let listed = item(&root, "Plan.md");
        assert_eq!(listed.pages_inside, 1);
        assert!(!paths(&root).contains(&"Plan/Step.md".to_string()));

        restore_from_trash(root.clone(), "Plan.md".into(), None).unwrap();
        assert_eq!(read(&dir, "Plan.md"), "Edited\n");
        assert_eq!(read(&dir, "Plan/Step.md"), "First step\n");
        assert!(paths(&root).is_empty());
    }

    #[test]
    fn a_page_whose_folder_is_gone_comes_back_at_the_top_level() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Trips.md".into(), "Trips\n".into()).unwrap();
        write_text(
            root.clone(),
            "Trips/Lisbon.md".into(),
            "![](Lisbon/photo.png)\n".into(),
        )
        .unwrap();
        crate::modules::files::write_bytes(
            dir.path(),
            "Trips/Lisbon/photo.png",
            &[0x89, 0x50, 0x00],
        )
        .unwrap();
        let photo = "Trips/Lisbon/photo.png".to_string();
        crate::modules::files::trust::trust_current(dir.path(), &[photo]).unwrap();
        make_version(root.clone(), None).unwrap();
        // The page first, then its parent with its folder
        remove_path(root.clone(), "Trips/Lisbon.md".into()).unwrap();
        remove_path(root.clone(), "Trips/Lisbon".into()).unwrap();
        make_version(root.clone(), None).unwrap();
        remove_path(root.clone(), "Trips.md".into()).unwrap();
        if dir.path().join("Trips").exists() {
            remove_path(root.clone(), "Trips".into()).unwrap();
        }
        make_version(root.clone(), None).unwrap();
        assert_eq!(
            paths(&root),
            vec!["Trips.md".to_string(), "Trips/Lisbon.md".to_string()]
        );

        let lisbon = item(&root, "Trips/Lisbon.md");
        let restored = restore_from_trash(root.clone(), lisbon.path, lisbon.version).unwrap();
        assert_eq!(
            restored.answer,
            Restored {
                path: "Lisbon.md".into(),
                is_moved: true
            }
        );
        assert_eq!(read(&dir, "Lisbon.md"), "![](Lisbon/photo.png)\n");
        assert_eq!(
            std::fs::read(dir.path().join("Lisbon/photo.png")).unwrap(),
            [0x89, 0x50, 0x00]
        );
        assert!(!dir.path().join("Trips").exists());
        assert_eq!(paths(&root), vec!["Trips.md".to_string()]);
    }

    /// `Trips.md` with `files` in its folder, saved in a version, then deleted in the next
    fn deleted_trip(files: &[(&str, &[u8])]) -> (tempfile::TempDir, String, TrashItem) {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Trips.md".into(), "Trips\n".into()).unwrap();
        let mut paths = Vec::new();
        for (path, bytes) in files {
            crate::modules::files::write_bytes(dir.path(), path, bytes).unwrap();
            paths.push(path.to_string());
        }
        crate::modules::files::trust::trust_current(dir.path(), &paths).unwrap();
        make_version(root.clone(), None).unwrap();
        remove_path(root.clone(), "Trips.md".into()).unwrap();
        remove_path(root.clone(), "Trips".into()).unwrap();
        make_version(root.clone(), None).unwrap();
        let trips = item(&root, "Trips.md");
        return (dir, root, trips);
    }

    #[test]
    fn a_restore_brings_back_every_file_unchanged_or_none() {
        let photo: &[u8] = &[0x89, 0x50, 0x00, 0xff];
        let (dir, root, trips) = deleted_trip(&[("Trips/photo.png", photo)]);
        std::fs::create_dir(dir.path().join("Trips")).unwrap();
        std::fs::write(dir.path().join("Trips/photo.png"), "Another photo").unwrap();

        let refused = restore_from_trash(root.clone(), trips.path.clone(), trips.version.clone())
            .unwrap_err();

        assert_eq!(refused.kind, ErrorKind::CreatedMeanwhile);
        assert!(!dir.path().join("Trips.md").exists());
        std::fs::remove_dir_all(dir.path().join("Trips")).unwrap();
        restore_from_trash(root.clone(), trips.path, trips.version).unwrap();
        assert_eq!(read(&dir, "Trips.md"), "Trips\n");
        assert_eq!(
            std::fs::read(dir.path().join("Trips/photo.png")).unwrap(),
            photo
        );
    }

    #[test]
    fn a_restore_brings_back_text_that_isnt_utf8_and_files_under_their_exact_names() {
        let photo: &[u8] = &[0x89, 0x50, 0x00, 0xff];
        let cafe: &[u8] = b"Caf\xe9\n";
        let (dir, root, trips) =
            deleted_trip(&[("Trips/Café.md", cafe), ("Trips/Plan #1.PNG", photo)]);

        restore_from_trash(root.clone(), trips.path, trips.version).unwrap();

        assert_eq!(
            std::fs::read(dir.path().join("Trips/Café.md")).unwrap(),
            cafe
        );
        assert_eq!(
            std::fs::read(dir.path().join("Trips/Plan #1.PNG")).unwrap(),
            photo
        );
        // Restored as the person's, so nothing waits for review
        assert_eq!(
            crate::modules::testing::origin_of(&root, "Trips/Plan #1.PNG"),
            Some(trust::Origin::You)
        );
    }

    #[test]
    fn a_restore_that_fails_partway_takes_back_what_it_wrote() {
        let photo: &[u8] = &[0x89, 0x50];
        let (dir, root, trips) = deleted_trip(&[
            ("Trips/Days/photo.png", photo),
            ("Trips/Plan.md", b"Plan\n"),
        ]);
        // A folder made meanwhile that can't be written in, so the files below it fail after `Trips.md` came back
        let blocked = dir.path().join("Trips");
        std::fs::create_dir(&blocked).unwrap();
        let mut permissions = std::fs::metadata(&blocked).unwrap().permissions();
        std::os::unix::fs::PermissionsExt::set_mode(&mut permissions, 0o555);
        std::fs::set_permissions(&blocked, permissions.clone()).unwrap();

        let failed = restore_from_trash(root.clone(), trips.path.clone(), trips.version.clone());

        std::os::unix::fs::PermissionsExt::set_mode(&mut permissions, 0o755);
        std::fs::set_permissions(&blocked, permissions).unwrap();
        assert!(failed.is_err());
        assert!(!dir.path().join("Trips.md").exists());
        assert!(std::fs::read_dir(&blocked).unwrap().next().is_none());
        std::fs::remove_dir(&blocked).unwrap();
        restore_from_trash(root.clone(), trips.path, trips.version).unwrap();
        assert_eq!(read(&dir, "Trips/Plan.md"), "Plan\n");
    }

    #[test]
    fn delete_forever_takes_it_off_trash_and_history_keeps_it() {
        let (dir, root) = saved_plan();
        remove_path(root.clone(), "Plan.md".into()).unwrap();
        delete_forever(root.clone(), "Plan.md".into(), None).unwrap();
        assert!(paths(&root).is_empty());

        // Still off once the deletion is in a version, and the version before it still has the page
        make_version(root.clone(), None).unwrap();
        assert!(paths(&root).is_empty());
        let old = git::read_blob(dir.path(), "HEAD~1:Plan.md").unwrap();
        assert_eq!(old.as_deref(), Some(PLAN));

        // A page of that name deleted later is listed again
        write_text(root.clone(), "Plan.md".into(), "Another plan\n".into()).unwrap();
        remove_path(root.clone(), "Plan.md".into()).unwrap();
        assert_eq!(paths(&root), vec!["Plan.md".to_string()]);
    }

    #[test]
    fn renamed_restored_and_made_again_pages_are_not_in_trash() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Notes.md".into(), "Notes\n".into()).unwrap();
        make_version(root.clone(), None).unwrap();
        crate::modules::pages::commands::rename_path(
            root.clone(),
            "Notes.md".into(),
            "Ideas.md".into(),
        )
        .unwrap();
        remove_path(root.clone(), "Plan.md".into()).unwrap();
        make_version(root.clone(), None).unwrap();
        write_text(root.clone(), "Plan.md".into(), "A new plan\n".into()).unwrap();
        make_version(root.clone(), None).unwrap();

        assert!(paths(&root).is_empty());
        assert_eq!(read(&dir, "Ideas.md"), "Notes\n");
    }

    #[test]
    fn deletions_by_agents_and_outside_kioku_are_in_trash_with_who_made_them() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Garden.md".into(), "Beds\n".into()).unwrap();
        make_version(root.clone(), None).unwrap();
        agent_write(
            dir.path(),
            &agent("s1"),
            "Garden.md",
            Edit::Delete,
            "Tidy up",
            None,
        )
        .unwrap();
        std::fs::remove_file(dir.path().join("Plan.md")).unwrap();

        let garden = item(&root, "Garden.md");
        assert_eq!(garden.agent.as_deref(), Some("Claude Code"));
        assert!(garden.deleted_at.is_some());
        // Credited to Outside Kioku when Kioku saw it
        let plan = item(&root, "Plan.md");
        assert!(plan.is_outside);
        assert_eq!(plan.agent, None);
        assert!(plan.deleted_at.is_some());

        restore_from_trash(root.clone(), "Plan.md".into(), None).unwrap();
        restore_from_trash(root.clone(), "Garden.md".into(), None).unwrap();
        assert_eq!(read(&dir, "Plan.md"), PLAN);
        assert_eq!(read(&dir, "Garden.md"), "Beds\n");
        assert!(paths(&root).is_empty());
    }
}
