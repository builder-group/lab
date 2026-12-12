//! The app's commands for versions: saving them, the version on close, branches, and when a page or
//! some of its lines last changed and who changed them.

use crate::common::timing::lap;
use crate::common::{clock, KiokuError};
use crate::environment::git;
use crate::environment::log;
use crate::environment::workspace::{self, root};
use crate::modules::changes::agent_edits;
use crate::modules::changes::renames;
use crate::modules::database::edited::edited_at;
use crate::modules::files;
use crate::modules::files::trust::{self, Change};
use crate::modules::files::version;
use crate::modules::history;
use crate::modules::history::git::Version;
use crate::modules::history::versions;
use crate::modules::index::created;
use kioku_format::frontmatter;
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

#[tauri::command]
#[specta::specta]
pub fn read_blob(root_path: String, spec: String) -> Result<Option<String>, KiokuError> {
    return git::read_blob(&root(&root_path)?, &spec).map_err(KiokuError::git);
}

/// Sets the name the person's versions are saved under: git's `user.name` in the repository's own settings, which
/// stay on this device, never in the workspace, and which git itself uses too. An empty name takes it out, so git's
/// global name, or "Kioku", is used again. Answers the name versions are saved under now.
#[tauri::command]
#[specta::specta]
pub fn set_author_name(root_path: String, name: String) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let name = name.trim();
    if name.is_empty() {
        // Exits with 5 when there is no such setting, which leaves nothing to do
        git::run(&root, &["config", "--local", "--unset", "user.name"]).map_err(KiokuError::git)?;
    } else {
        git::run_ok(&root, &["config", "--local", "user.name", name]).map_err(KiokuError::git)?;
    }
    return Ok(history::git::user_name(&root));
}

/// Saves everything not in a version yet: the person's own edits as one version, then files agents wrote or changed
/// outside Kioku as another, with their credits as trailers, so the two never mix. Outside changes Kioku hasn't
/// credited yet are credited first. `name` names the person's version, or the credited one when there are no edits
/// of the person's. Returns how many versions it saved.
///
/// A file both changed splits by author: the person's version has it as it would be without the credited change,
/// see `agent_edits::without_agents`, and the credited version has it as it is. Where their edits change the same
/// or neighboring lines, the whole file goes into the credited version.
#[tauri::command]
#[specta::specta]
pub fn make_version(root_path: String, name: Option<String>) -> Result<usize, KiokuError> {
    let root = root(&root_path)?;
    return workspace::locked(&root, || make_version_locked(&root, name));
}

/// Git's failures are `git`; a record that doesn't read, or anything else, keeps its own kind
fn make_version_locked(root: &Path, name: Option<String>) -> Result<usize, KiokuError> {
    version::check(root)?;
    let listing = lap("version: changes");
    let listed = agent_edits::credited_changes(root)?;
    let mut changed: HashSet<String> = listed.iter().map(|c| c.path.clone()).collect();
    let (own, kept) = pending_versions(root, listed)?;
    drop(listing);
    if own.is_empty() && kept.is_empty() {
        return Ok(0);
    }
    let name = name
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map(String::from);
    let split = persons_part(root, &kept)?;
    let credited: Vec<String> = kept.iter().map(|c| c.path.clone()).collect();
    let mut saved = 0;
    let has_yours = !own.is_empty() || !split.is_empty();
    if has_yours {
        let message = name.clone().unwrap_or_else(|| {
            if split.is_empty() {
                return message_of(root, &own);
            }
            let mut files: Vec<(&str, versions::Kind)> = own
                .iter()
                .map(|c| (c.path.as_str(), c.state.into()))
                .collect();
            files.extend(
                split
                    .iter()
                    .map(|(path, state, _)| (path.as_str(), (*state).into())),
            );
            return versions::message(&files, &|path| title_at(root, path));
        });
        let mut blobs = blobs_of(&own);
        blobs.extend(
            split
                .iter()
                .map(|(path, _, blob)| (path.clone(), blob.clone())),
        );
        let paths: Vec<String> = blobs.iter().map(|(path, _)| path.clone()).collect();
        let moved = renames::trailers(root, &paths)?;
        let message = if moved.is_empty() {
            message
        } else {
            format!("{message}\n\n{moved}")
        };
        let _saving = lap("version: commit");
        history::git::commit_with(root, &[], &blobs, &message).map_err(KiokuError::git)?;
        saved += 1;
    }
    // A file whose change was the person's alone is in their version already
    let theirs: Vec<Change> = kept
        .into_iter()
        .filter(|change| {
            let persons = split.iter().find(|(path, _, _)| *path == change.path);
            return persons.is_none_or(|(_, _, blob)| *blob != change.id);
        })
        .collect();
    let blobs = blobs_of(&theirs);
    let paths: Vec<String> = blobs.iter().map(|(path, _)| path.clone()).collect();
    if !paths.is_empty() {
        let title = agent_edits::version_title(root, &paths)?;
        let message = name
            .filter(|_| !has_yours)
            .or(title)
            .unwrap_or_else(|| message_of(root, &theirs));
        let trailers = [
            agent_edits::trailers(root, &paths)?,
            renames::trailers(root, &paths)?,
        ];
        let trailers = trailers
            .iter()
            .filter(|t| !t.is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join("\n");
        history::git::commit_with(root, &[], &blobs, &format!("{message}\n\n{trailers}"))
            .map_err(KiokuError::git)?;
        saved += 1;
    }
    // The versions hold each saved file as the list read it, so what is left changed is the rest of the list, and
    // git's status isn't read again. A file an app outside Kioku writes meanwhile counts as saved here, and its
    // change shows as an outside one either way.
    let _records = lap("version: records");
    for path in own.iter().map(|c| &c.path).chain(&credited) {
        changed.remove(path);
    }
    trust::prune_clean_but_locked(root, &changed)?;
    agent_edits::forget_versioned_locked(root, &credited)?;
    let saved_paths: Vec<String> = own
        .iter()
        .map(|c| c.path.clone())
        .chain(credited.iter().cloned())
        .collect();
    renames::forget_versioned_locked(root, &saved_paths)?;
    agent_edits::prune_attribution_but_locked(root, &changed)?;
    return Ok(saved);
}

/// The person's edits in files agents wrote too: each file as it would be without the agents' change, when that
/// differs from its last version, with the state that is for the version and its blob id, `None` for no file
fn persons_part(
    root: &Path,
    kept: &[Change],
) -> Result<Vec<(String, git::FileState, Option<String>)>, String> {
    let mut attribution = agent_edits::attribution(root)?;
    let mut split = Vec::new();
    for change in kept {
        let by = attribution.remove(&change.path).unwrap_or_default();
        let Some(without) = agent_edits::without_agents(root, change.id.clone(), &by)? else {
            continue;
        };
        let head = git::head_blob_id(root, &change.path)?;
        let state = match (&head, &without) {
            (_, x) if *x == head => continue,
            (None, _) => git::FileState::Added,
            (Some(_), None) => git::FileState::Deleted,
            (Some(_), Some(_)) => git::FileState::Modified,
        };
        split.push((change.path.clone(), state, without));
    }
    return Ok(split);
}

/// The message the person's own edits not in a version yet would get, `None` when there are none
#[tauri::command]
#[specta::specta]
pub fn version_message(root_path: String) -> Result<Option<String>, KiokuError> {
    let root = root(&root_path)?;
    let (own, _) = pending_versions(&root, trust::changes(&root)?)?;
    return Ok((!own.is_empty()).then(|| message_of(&root, &own)));
}

/// The changes of `list` that a version can hold: the person's own edits, and files with credits. An outside change
/// not credited yet is neither.
fn pending_versions(root: &Path, list: Vec<Change>) -> Result<(Vec<Change>, Vec<Change>), String> {
    let attributed = agent_edits::attributed_paths(root)?;
    let (kept, own) = list
        .into_iter()
        .filter(|c| c.origin == trust::Origin::You && c.is_in_git())
        .partition(|c| attributed.contains(&c.path));
    return Ok((own, kept));
}

/// Each change's file as `changes` read it, so a version holds what was listed and a write since stays out
fn blobs_of(changes: &[Change]) -> Vec<(String, Option<String>)> {
    return changes
        .iter()
        .map(|c| (c.path.clone(), c.id.clone()))
        .collect();
}

/// A version message for `changes`, a rename by its new name only, and a version that only renames one page saying so
fn message_of(root: &Path, changes: &[Change]) -> String {
    let renames = renames::renames(root, changes);
    if let [rename] = renames.as_slice() {
        if changes.len() == 2 {
            return versions::renamed(&rename.from, &rename.to, &|path| title_at(root, path));
        }
    }
    let files: Vec<(&str, versions::Kind)> = changes
        .iter()
        .filter(|c| !renames.iter().any(|r| r.from == c.path))
        .map(|c| {
            let is_renamed = renames.iter().any(|r| r.to == c.path);
            let kind = if is_renamed {
                versions::Kind::Renamed
            } else {
                c.state.into()
            };
            return (c.path.as_str(), kind);
        })
        .collect();
    return versions::message(&files, &|path| title_at(root, path));
}

/// The title of the page or database at `path` for a version's message: as it is now, or as the last version had it
/// for a file that is gone
fn title_at(root: &Path, path: &str) -> Option<String> {
    use kioku_format::names::{database_file, is_database_file, is_page};
    // A database by its folder
    if !is_page(path) && !is_database_file(path) {
        return root
            .join(database_file(path))
            .is_file()
            .then(|| title_at(root, &database_file(path)))
            .flatten();
    }
    let text = match crate::modules::files::read(root, path) {
        Ok(text) => text,
        Err(_) => crate::environment::git::run_ok(root, &["show", &format!("HEAD:{path}")]).ok()?,
    };
    if is_page(path) {
        return Some(
            kioku_format::title::read(path, &text).words(crate::modules::pages::shown::today()),
        );
    }
    if is_database_file(path) {
        let doc = yaml_rust2::YamlLoader::load_from_str(&text)
            .ok()?
            .into_iter()
            .next()?;
        return kioku_format::database::title(&doc).map(|written| {
            kioku_format::title::words_alone(&written, crate::modules::pages::shown::today())
        });
    }
    return None;
}

/// Sets the workspace whose edits become a version when the window closes or the app quits, `None` for none. Not
/// async, so calls run in the order the window sends them.
#[tauri::command]
#[specta::specta]
pub fn version_on_close(root_path: Option<String>) -> Result<(), KiokuError> {
    let root = root_path.as_deref().map(root).transpose()?;
    let chosen = root.as_deref().map(workspace::get);
    for workspace in workspace::all() {
        let is_chosen = chosen.as_ref().is_some_and(|c| Arc::ptr_eq(c, &workspace));
        workspace
            .state::<VersionOnClose>()
            .0
            .store(is_chosen, Ordering::SeqCst);
    }
    return Ok(());
}

/// Whether a workspace's edits become a version when the window closes or the app quits
#[derive(Default)]
struct VersionOnClose(AtomicBool);

/// Saves the watched workspace's edits as a version, run as the window closes and as the app quits. Here, not
/// in the window, so it happens even when the page can't run anything any more.
pub fn close_version() {
    let watched = workspace::all()
        .into_iter()
        .filter(|w| w.state::<VersionOnClose>().0.load(Ordering::SeqCst))
        .filter(|w| !version::is_newer(&w.root));
    for workspace in watched {
        let root_path = workspace.root.to_string_lossy().to_string();
        if let Err(error) = make_version(root_path, None) {
            log::note(format_args!("Couldn't save a version on close: {error}"));
        }
    }
}

/// The local branches, for switching in the workspace menu
#[tauri::command]
#[specta::specta]
pub fn branches(root_path: String) -> Result<Vec<String>, KiokuError> {
    return history::git::branches(&root(&root_path)?).map_err(KiokuError::git);
}

/// Switches to another local branch. Refused while edits of the person's aren't in a version, so nothing of
/// theirs moves between branches unsaved; git itself refuses when an outside change would be overwritten.
#[tauri::command]
#[specta::specta]
pub fn switch_branch(root_path: String, branch: String) -> Result<(), KiokuError> {
    let root = root(&root_path)?;
    return workspace::locked(&root, || {
        let (own, kept) = pending_versions(&root, agent_edits::credited_changes(&root)?)?;
        if !own.is_empty() || !kept.is_empty() {
            return Err(KiokuError::invalid("Save a version first, then switch"));
        }
        let switched = history::git::switch_branch(&root, &branch).map_err(KiokuError::git);
        // Git changed the files, and the index reads them by their stamps before the watcher tells of them
        files::fresh::rescan(&root);
        switched?;
        trust::prune_clean_locked(&root)?;
        agent_edits::prune_attribution_locked(&root)?;
        return Ok(());
    });
}

/// Up to `limit` versions newest first, of the workspace or of the page at `path`, after the version `before` when
/// given, so History loads a page at a time
#[tauri::command]
#[specta::specta]
pub fn versions(
    root_path: String,
    path: Option<String>,
    before: Option<String>,
    limit: u32,
) -> Result<Vec<Version>, KiokuError> {
    return history::git::log(
        &root(&root_path)?,
        path.as_deref(),
        before.as_deref(),
        limit as usize,
    )
    .map_err(KiokuError::git);
}

/// One version with all its files, or with `path` as that page's history lists it, `None` when it isn't in the
/// history. `versions` lists only the first files of a version that changed many.
#[tauri::command]
#[specta::specta]
pub fn version(
    root_path: String,
    id: String,
    path: Option<String>,
) -> Result<Option<Version>, KiokuError> {
    return history::git::version(&root(&root_path)?, &id, path.as_deref())
        .map_err(KiokuError::git);
}

// MARK: - Last edit and attachments

#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LastEdit {
    /// Unix seconds
    pub time: i64,
    /// The agents whose writes made the edit, empty when it was the person's
    pub agents: Vec<String>,
    /// Something outside Kioku made the edit, or a part of it
    pub outside: bool,
    /// The name the version was saved under, `None` for unsaved changes, which are this person's
    pub author: Option<String>,
    /// The page has changes that aren't in a version yet
    pub is_unsaved: bool,
}

/// When a page, or a database by its folder, last changed and who changed it. Unsaved changes count first,
/// at their files' modification time and named by their credits; otherwise the last version that touched it, named
/// by its `Kioku-Agent:` and `Kioku-Outside:` trailers, at a page's own time, see
/// `edited_at`. `None` for a path with neither.
#[tauri::command]
#[specta::specta]
pub fn last_edit(root_path: String, path: String) -> Result<Option<LastEdit>, KiokuError> {
    let root = root(&root_path)?;
    files::resolve(&root, &path).map_err(KiokuError::invalid)?;
    return last_edit_in(&root, &path).map_err(KiokuError::git);
}

/// The last edit of `path` in the workspace at `root` by the rule `last_edit` answers with, the one source of every
/// "Edited" the app shows, Home's cards too: it reads git and the credits, and writes nothing
pub fn last_edit_in(root: &Path, path: &str) -> Result<Option<LastEdit>, String> {
    let unsaved: Vec<String> = git::status_of(root, &[path.to_string()])?
        .into_iter()
        .map(|entry| entry.path)
        .collect();
    if !unsaved.is_empty() {
        let time = unsaved
            .iter()
            .filter_map(|rel| changed_at(&root.join(rel)))
            .max()
            .unwrap_or_else(|| clock::secs(std::time::SystemTime::now()));
        let credited = agent_edits::credited(root, &unsaved)?;
        return Ok(Some(LastEdit {
            time,
            agents: credited.agents,
            outside: credited.outside,
            author: None,
            is_unsaved: true,
        }));
    }
    let Some(version) = history::git::last(root, path)? else {
        return Ok(None);
    };
    let mut edit = saved_edit(version, path);
    let file = root.join(path);
    if file.is_file() {
        edit.time = edited_at(edit.time, changed_at(&file).unwrap_or(edit.time));
    }
    return Ok(Some(edit));
}

/// When the file at `full` was last changed, in seconds since the epoch
fn changed_at(full: &Path) -> Option<i64> {
    let modified = std::fs::metadata(full).and_then(|m| m.modified());
    return modified.ok().map(clock::secs);
}

/// A version as the last edit of the page or database folder at `path`, as that version named it
fn saved_edit(version: Version, path: &str) -> LastEdit {
    let below = format!("{path}/");
    let outside = version
        .outside
        .iter()
        .any(|p| p == path || p.starts_with(&below));
    return LastEdit {
        time: version.time,
        agents: version.agents,
        outside,
        author: Some(version.author),
        is_unsaved: false,
    };
}

/// When a page was made and who made it, for its panel's Info: the version that added it, followed through its
/// renames and named by its `Kioku-Agent:` trailers, so a clone or a pull, which resets files' times, keeps it. A page
/// in no version yet counts from its file's creation, unsaved, by the agents whose writes it has or else the person.
/// `None` for a page with neither. A page whose frontmatter says when it was made, `created:` as an import writes it
/// from Notion's record, counts from then, by whoever added it.
#[tauri::command]
#[specta::specta]
pub fn page_created(root_path: String, path: String) -> Result<Option<LastEdit>, KiokuError> {
    let root = root(&root_path)?;
    let file = files::resolve(&root, &path).map_err(KiokuError::invalid)?;
    let added = history::git::added(&root, &path).map_err(KiokuError::git)?;
    if let Some(time) = recorded_creation(&file) {
        return Ok(Some(LastEdit {
            time,
            agents: Vec::new(),
            outside: false,
            is_unsaved: added.is_none(),
            author: added.map(|v| v.author),
        }));
    }
    if let Some(version) = added {
        return Ok(Some(saved_edit(version, &path)));
    }
    let Ok(meta) = std::fs::metadata(&file) else {
        return Ok(None);
    };
    let time = meta
        .created()
        .or_else(|_| meta.modified())
        .ok()
        .map_or(0, clock::secs);
    let credited = agent_edits::credited(&root, std::slice::from_ref(&path))?;
    return Ok(Some(LastEdit {
        time,
        agents: credited.agents,
        outside: credited.outside,
        author: None,
        is_unsaved: true,
    }));
}

/// When the page's `created:` says it was made, in Unix seconds
fn recorded_creation(file: &Path) -> Option<i64> {
    let text = std::fs::read_to_string(file).ok()?;
    let (properties, _) = frontmatter::parse(&text);
    return created::recorded(&properties).map(|nanos| nanos.div_euclid(1_000_000_000));
}

/// When lines `from` to `to` (counted from 1) of a page last changed and who changed them, with `text` as the
/// page's text in the editor now, so typing not written yet counts. Like `last_edit`, lines not in a version count
/// first: credited to the agents, or the outside change, whose last write has all of them, else they are the
/// person's. Otherwise the newest version among the lines', named by its trailers.
#[tauri::command]
#[specta::specta]
pub fn block_edit(
    root_path: String,
    path: String,
    text: String,
    from: usize,
    to: usize,
) -> Result<Option<LastEdit>, KiokuError> {
    let root = root(&root_path)?;
    files::resolve(&root, &path).map_err(KiokuError::invalid)?;
    let lines = history::git::blame(&root, &path, &text, from, to).map_err(KiokuError::git)?;
    let unsaved: Vec<&str> = lines
        .iter()
        .filter(|line| line.commit.is_none())
        .map(|line| line.text.as_str())
        .filter(|line| !line.trim().is_empty())
        .collect();
    if !unsaved.is_empty() {
        let time = std::fs::metadata(root.join(&path))
            .and_then(|m| m.modified())
            .map_or_else(|_| clock::secs(std::time::SystemTime::now()), clock::secs);
        let credited = agent_edits::credited_with_lines(&root, &path, &unsaved)?;
        return Ok(Some(LastEdit {
            time,
            agents: credited.agents,
            outside: credited.outside,
            author: None,
            is_unsaved: true,
        }));
    }
    let newest = lines
        .iter()
        .filter_map(|line| line.commit.as_ref().map(|id| (line.time, id)))
        .max();
    let Some((_, id)) = newest else {
        return Ok(None);
    };
    let version = history::git::version(&root, id, None).map_err(KiokuError::git)?;
    return Ok(version.map(|v| saved_edit(v, &path)));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
    use crate::modules::changes::commands::changes;
    use crate::modules::pages::commands::save_page;
    use crate::modules::sync::commands::sync_status;
    use crate::modules::testing::*;

    #[test]
    fn a_number_title_names_a_database_alike_in_its_definition_and_a_version_message() {
        let (dir, root) = workspace();
        let text = "title: 2026\nproperties: []\n";
        write_text(root, "Years/database.yaml".into(), text.into()).unwrap();

        let definition = crate::modules::database::definition::parse(text);

        assert_eq!(definition.title.as_deref(), Some("2026"));
        assert_eq!(title_at(dir.path(), "Years"), definition.title);
        assert_eq!(
            title_at(dir.path(), "Years/database.yaml"),
            definition.title
        );
    }

    #[test]
    fn a_version_refused_for_a_damaged_record_says_so_rather_than_blame_git() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Plan.md".into(), "Edited\n".into()).unwrap();
        let local = workspace::local_dir(dir.path()).unwrap();
        std::fs::write(local.join("trusted.json"), "{ damaged").unwrap();

        let refused = make_version(root, None).unwrap_err();

        assert_ne!(refused.kind, crate::common::ErrorKind::Git);
        assert!(
            refused.message.contains("couldn't be read"),
            "{}",
            refused.message
        );
    }

    #[test]
    fn a_version_never_deletes_a_file_icloud_keeps_in_the_cloud() {
        let (dir, root) = workspace();
        let paths: Vec<String> = ["Journal.md", "Goals/Run.md"].map(String::from).to_vec();
        history::git::commit(dir.path(), &paths, "Start").unwrap();

        // iCloud frees space by moving a file to the cloud, leaving `.Run.md.icloud` in its place
        std::fs::remove_file(dir.path().join("Goals/Run.md")).unwrap();
        std::fs::write(dir.path().join("Goals/.Run.md.icloud"), "bplist").unwrap();
        write_text(root.clone(), "Journal.md".into(), "Slept well\n".into()).unwrap();
        make_version(root, None).unwrap();

        let saved = git::run_ok(dir.path(), &["ls-tree", "-r", "--name-only", "HEAD"]).unwrap();
        assert!(saved.lines().any(|path| path == "Goals/Run.md"), "{saved}");
        let journal = git::run_ok(dir.path(), &["show", "HEAD:Journal.md"]).unwrap();
        assert_eq!(journal, "Slept well\n");
    }

    #[test]
    fn last_edit_names_the_agent_of_unsaved_and_saved_changes() {
        let (dir, root) = workspace();
        let paths: Vec<String> = ["Journal.md", "Goals/Run.md"].map(String::from).to_vec();
        history::git::commit(dir.path(), &paths, "Start").unwrap();
        let edit = last_edit(root.clone(), "Journal.md".into())
            .unwrap()
            .unwrap();
        assert_eq!((edit.agents.len(), edit.is_unsaved), (0, false));

        // An agent's write is credited until the next version, which then carries the trailer
        write_text(root.clone(), "Journal.md".into(), "Slept well\n".into()).unwrap();
        let attribution =
            r#"{"version":1,"record":{"Journal.md":[{"agent":"Claude Code","session":"s1"}]}}"#;
        std::fs::write(
            workspace::local_dir(dir.path())
                .unwrap()
                .join("attribution.json"),
            attribution,
        )
        .unwrap();
        let edit = last_edit(root.clone(), "Journal.md".into())
            .unwrap()
            .unwrap();
        assert_eq!(
            (edit.agents, edit.is_unsaved),
            (vec!["Claude Code".to_string()], true)
        );
        save_version(
            root.clone(),
            vec!["Journal.md".into()],
            "Edit journal".into(),
        )
        .unwrap();
        let edit = last_edit(root.clone(), "Journal.md".into())
            .unwrap()
            .unwrap();
        assert_eq!(
            (edit.agents, edit.is_unsaved),
            (vec!["Claude Code".to_string()], false)
        );

        // A database by its folder
        let goals = last_edit(root.clone(), "Goals".into()).unwrap().unwrap();
        assert!(goals.is_unsaved);
        assert_eq!(last_edit(root, "Nothing.md".into()).unwrap(), None);
    }

    #[test]
    fn page_created_names_the_version_that_added_the_page_through_renames() {
        let (dir, root) = workspace();
        let created = |path: &str| page_created(root.clone(), path.into()).unwrap().unwrap();
        // In no version yet: from the file, by the person
        write_text(root.clone(), "Plan.md".into(), "One\n".into()).unwrap();
        let unsaved = created("Plan.md");
        assert!(unsaved.is_unsaved && unsaved.author.is_none() && unsaved.agents.is_empty());

        // An agent's page, saved, then edited and renamed in later versions by the person
        let attribution =
            r#"{"version":1,"record":{"Plan.md":[{"agent":"Claude Code","session":"s1"}]}}"#;
        std::fs::write(
            workspace::local_dir(dir.path())
                .unwrap()
                .join("attribution.json"),
            attribution,
        )
        .unwrap();
        save_version(root.clone(), vec!["Plan.md".into()], "Add plan".into()).unwrap();
        write_text(root.clone(), "Plan.md".into(), "Two\n".into()).unwrap();
        save_version(root.clone(), vec!["Plan.md".into()], "Edit plan".into()).unwrap();
        std::fs::rename(dir.path().join("Plan.md"), dir.path().join("Plans.md")).unwrap();
        history::git::commit(
            dir.path(),
            &["Plan.md".to_string(), "Plans.md".to_string()],
            "Rename plan",
        )
        .unwrap();

        let saved = created("Plans.md");
        assert_eq!(
            (saved.agents, saved.is_unsaved, saved.author.is_some()),
            (vec!["Claude Code".to_string()], false, true)
        );
        assert!(page_created(root.clone(), "Nothing.md".into())
            .unwrap()
            .is_none());

        // An imported page counts from when it was made in Notion, not from the import's version
        let imported = "---\ncreated: 2024-08-26T10:00\n---\nNotes\n";
        write_text(root.clone(), "Old.md".into(), imported.into()).unwrap();
        save_version(root.clone(), vec!["Old.md".into()], "Import".into()).unwrap();
        let notion = chrono::NaiveDate::from_ymd_opt(2024, 8, 26)
            .and_then(|d| d.and_hms_opt(10, 0, 0))
            .and_then(|t| t.and_local_timezone(chrono::Local).earliest())
            .unwrap();
        let old = created("Old.md");
        assert_eq!((old.time, old.is_unsaved), (notion.timestamp(), false));
    }

    #[test]
    fn git_failing_under_last_edit_and_block_edit_is_a_git_error() {
        let (_dir, root) = workspace();
        write_text(root.clone(), "Plan.md".into(), "Soil first\n".into()).unwrap();
        make_version(root.clone(), None).unwrap();
        let kind_while =
            |failing: &[&str], call: &dyn Fn() -> Result<Option<LastEdit>, KiokuError>| {
                let _failing = git::faults::fail(failing);
                return call().unwrap_err().kind;
            };
        let last = || last_edit(root.clone(), "Plan.md".into());
        let block = || block_edit(root.clone(), "Plan.md".into(), "Soil first\n".into(), 1, 1);
        assert_eq!(
            kind_while(&["--no-optional-locks", "status"], &last),
            ErrorKind::Git
        );
        assert_eq!(kind_while(&["log"], &last), ErrorKind::Git);
        assert_eq!(kind_while(&["blame"], &block), ErrorKind::Git);
        assert_eq!(kind_while(&["log"], &block), ErrorKind::Git);
    }

    #[test]
    fn block_edit_credits_lines_to_their_version_or_the_agent_that_wrote_them() {
        let (dir, root) = workspace();
        write_text(root.clone(), "Plan.md".into(), "One\n\nTwo\n".into()).unwrap();
        save_version(root.clone(), vec!["Plan.md".into()], "Start plan".into()).unwrap();
        let edit = |text: &str, from: usize, to: usize| {
            block_edit(root.clone(), "Plan.md".into(), text.into(), from, to)
                .unwrap()
                .unwrap()
        };
        let saved = edit("One\n\nTwo\n", 3, 3);
        assert_eq!((saved.is_unsaved, saved.agents.len()), (false, 0));
        assert!(saved.author.is_some());

        // Typing in the editor, not yet written, makes that block unsaved and leaves the others as they were
        assert!(edit("One\n\nTwo typed\n", 3, 3).is_unsaved);
        assert!(!edit("One\n\nTwo typed\n", 1, 1).is_unsaved);

        // An agent's write is credited to it before and after the next version
        let agent = agent_edits::Agent {
            name: "Claude Code".to_string(),
            session: "s1".to_string(),
        };
        let base = agent_edits::disk_blob(dir.path(), "Plan.md").unwrap();
        agent_write(
            dir.path(),
            &agent,
            "Plan.md",
            Edit::Text {
                base,
                text: "One\n\nTwo by agent\n".to_string(),
            },
            "Why",
            None,
        )
        .unwrap();
        let kept = edit("One\n\nTwo by agent\n", 3, 3);
        assert_eq!(
            (kept.agents.clone(), kept.is_unsaved),
            (vec!["Claude Code".to_string()], true)
        );
        save_version(root.clone(), vec!["Plan.md".into()], "Edit plan".into()).unwrap();
        let saved = edit("One\n\nTwo by agent\n", 3, 3);
        assert_eq!(
            (saved.agents, saved.is_unsaved),
            (vec!["Claude Code".to_string()], false)
        );
        // The first block is still the person's own version
        assert!(edit("One\n\nTwo by agent\n", 1, 1).agents.is_empty());
    }

    #[test]
    fn a_version_keeps_your_edits_apart_from_agents_and_outside_changes() {
        let (dir, root) = workspace();
        let all: Vec<String> = [
            "Pillars/database.yaml",
            "Goals/database.yaml",
            "Pillars/Health.md",
            "Goals/Squat.md",
            "Goals/Run.md",
            "Journal.md",
        ]
        .map(String::from)
        .to_vec();
        history::git::commit(dir.path(), &all, "Start").unwrap();

        write_text(root.clone(), "Journal.md".into(), "Slept well\n".into()).unwrap();
        write_text(root.clone(), "Pillars/Health.md".into(), "Body\n".into()).unwrap();
        // Written by an agent, as `pages::apply` leaves it
        write_text(root.clone(), "Goals/Run.md".into(), "Run a 10k\n".into()).unwrap();
        let attribution =
            r#"{"version":1,"record":{"Goals/Run.md":[{"agent":"Claude Code","session":"s1"}]}}"#;
        std::fs::write(
            workspace::local_dir(dir.path())
                .unwrap()
                .join("attribution.json"),
            attribution,
        )
        .unwrap();
        // Changed outside Kioku
        std::fs::write(dir.path().join("Goals/Squat.md"), "Rewritten\n").unwrap();

        assert_eq!(
            version_message(root.clone()).unwrap().as_deref(),
            Some("Edited Journal and Health")
        );
        assert_eq!(make_version(root.clone(), None).unwrap(), 2);

        // The credited files are a version of their own, with a trailer for each author
        assert_eq!(
            log_messages(dir.path()),
            vec![
                "Edited Run and Squat | Claude Code".to_string(),
                "Edited Journal and Health |".to_string(),
                "Start |".to_string()
            ]
        );
        let body = git::run_ok(dir.path(), &["log", "-1", "--format=%B"]).unwrap();
        assert!(body.contains("Kioku-Outside: Goals/Squat.md"), "{body}");
        assert!(!body.contains("Kioku-Outside: Goals/Run.md"), "{body}");
        assert!(changes(root.clone()).unwrap().is_empty());
        assert!(agent_edits::attributed_paths(dir.path())
            .unwrap()
            .is_empty());
        assert_eq!(make_version(root, None).unwrap(), 0);
    }

    #[test]
    fn a_named_version_takes_the_name() {
        let (dir, root) = workspace();
        assert_eq!(
            make_version(root.clone(), Some("Before restructuring".into())).unwrap(),
            1
        );
        assert_eq!(
            log_messages(dir.path()),
            vec!["Before restructuring |".to_string()]
        );
        assert_eq!(version_message(root).unwrap(), None);
    }

    #[test]
    fn closing_makes_a_version_of_the_watched_workspace_only() {
        let (dir, root) = workspace();
        close_version();
        assert!(!git::has_commits(dir.path()));

        version_on_close(Some(root.clone())).unwrap();
        close_version();
        version_on_close(None).unwrap();
        assert_eq!(log_messages(dir.path()).len(), 1);
        assert!(changes(root).unwrap().is_empty());
    }

    #[test]
    fn switching_branches_waits_for_a_version() {
        let (dir, root) = workspace();
        make_version(root.clone(), None).unwrap();
        git::run_ok(dir.path(), &["branch", "-M", "main"]).unwrap();
        git::run_ok(dir.path(), &["branch", "trip"]).unwrap();
        assert!(sync_status(root.clone()).unwrap().is_default_branch);
        write_text(root.clone(), "Journal.md".into(), "On the road\n".into()).unwrap();

        assert!(switch_branch(root.clone(), "trip".into()).is_err());
        make_version(root.clone(), None).unwrap();
        switch_branch(root.clone(), "trip".into()).unwrap();

        let status = sync_status(root.clone()).unwrap();
        assert_eq!(
            (status.branch.as_deref(), status.is_default_branch),
            (Some("trip"), false)
        );
        assert_eq!(
            branches(root.clone()).unwrap(),
            vec!["main".to_string(), "trip".to_string()]
        );
        assert!(switch_branch(root, "--orphan".into()).is_err());
    }

    #[test]
    fn a_version_splits_a_file_both_changed_by_author() {
        let (dir, root) = saved_plan();
        let before = read(&dir, "Plan.md");
        save_page(
            root.clone(),
            "Plan.md".into(),
            before.replace("One\n", "One typed\n"),
            Some(before),
        )
        .unwrap();
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &read(&dir, "Plan.md").replace("Four\n", "Four by agent\n"),
        );

        assert_eq!(make_version(root.clone(), None).unwrap(), 2);

        let at = |rev: &str| git::read_blob(dir.path(), &format!("{rev}:Plan.md")).unwrap();
        // The person's version has their line only, the agent's the file as it is
        assert_eq!(
            at("HEAD~1").as_deref(),
            Some("One typed\n\nTwo\n\nThree\n\nFour\n")
        );
        assert_eq!(
            at("HEAD").as_deref(),
            Some("One typed\n\nTwo\n\nThree\n\nFour by agent\n")
        );
        let messages = log_messages(dir.path());
        // The agent's version is named by its reason
        assert_eq!(messages[0], "Why | Claude Code");
        assert_eq!(messages[1], "Edited Plan |");
        assert!(changes(root).unwrap().is_empty());
    }

    #[test]
    fn a_version_saves_the_edits_it_listed_and_leaves_a_write_meanwhile_for_the_next() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Plan.md".into(), "One typed\n".into()).unwrap();
        agent_writes(dir.path(), "s1", "Journal.md", "By agent\n");
        // Another app writes both files once the version has listed the changes, before it is saved
        let at = dir.path().to_path_buf();
        git::faults::before(
            &["rev-parse", "-q", "--verify", "HEAD^{commit}"],
            move || {
                std::fs::write(at.join("Plan.md"), "From another app\n").unwrap();
                std::fs::write(at.join("Journal.md"), "Also from another app\n").unwrap();
            },
        );

        assert_eq!(make_version(root.clone(), None).unwrap(), 2);

        let at =
            |rev: &str, path: &str| git::read_blob(dir.path(), &format!("{rev}:{path}")).unwrap();
        assert_eq!(at("HEAD~1", "Plan.md").as_deref(), Some("One typed\n"));
        assert_eq!(at("HEAD", "Journal.md").as_deref(), Some("By agent\n"));
        // The agent's write is in a version, so the other app's change isn't credited to it
        assert!(agent_edits::attributed_paths(dir.path())
            .unwrap()
            .is_empty());
        assert_eq!(credits_of(&root, "Plan.md"), outside_only());
        assert_eq!(credits_of(&root, "Journal.md"), outside_only());
    }

    #[test]
    fn a_file_as_its_last_version_is_no_change_when_gits_index_is_behind() {
        let (dir, root) = saved_plan();
        write_text(root.clone(), "Plan.md".into(), "One typed\n".into()).unwrap();
        {
            // As when another git holds the index while the version is saved
            let _failing = git::faults::fail(&["reset", "-q"]);
            assert!(make_version(root.clone(), None).is_err());
        }
        assert_eq!(log_messages(dir.path()).len(), 2);

        assert!(changes(root.clone()).unwrap().is_empty());
        assert_eq!(make_version(root, None).unwrap(), 0);
    }

    #[test]
    fn a_version_saves_outside_changes_apart_from_yours() {
        let (dir, root) = saved_plan();
        let before = read(&dir, "Plan.md");
        save_page(
            root.clone(),
            "Plan.md".into(),
            before.replace("One\n", "One typed\n"),
            Some(before),
        )
        .unwrap();
        std::fs::write(dir.path().join("Journal.md"), "From another app\n").unwrap();

        assert_eq!(make_version(root.clone(), None).unwrap(), 2);
        assert_eq!(
            log_messages(dir.path()),
            vec![
                "Edited Journal |".to_string(),
                "Edited Plan |".to_string(),
                "Start |".to_string()
            ]
        );
        let at =
            |rev: &str, path: &str| git::read_blob(dir.path(), &format!("{rev}:{path}")).unwrap();
        assert_eq!(
            at("HEAD", "Journal.md").as_deref(),
            Some("From another app\n")
        );
        let versions = history::git::log(dir.path(), None, None, 2).unwrap();
        assert_eq!(versions[0].outside, vec!["Journal.md".to_string()]);
        assert!(versions[1].outside.is_empty());
        assert!(changes(root).unwrap().is_empty());
    }

    #[test]
    fn a_version_of_a_file_whose_edits_overlap_is_the_agents_whole() {
        let (dir, root) = saved_plan();
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            &PLAN.replace("Two\n", "Two by agent\n"),
        );
        let before = read(&dir, "Plan.md");
        let typed = before.replace("Two by agent\n", "Two by agent, and typed\n");
        save_page(root.clone(), "Plan.md".into(), typed, Some(before)).unwrap();

        assert_eq!(make_version(root, None).unwrap(), 1);
        assert_eq!(log_messages(dir.path())[0], "Why | Claude Code");
        assert_eq!(log_messages(dir.path()).len(), 2);
    }
}
