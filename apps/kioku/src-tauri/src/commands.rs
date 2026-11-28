use crate::modules::agents::connect::{self, AgentSetup, ConnectResult};
use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::files::trust::{self, Change};
use crate::modules::files::{self, FileEntry};
use crate::modules::history::agent_edits::{self, Attribution};
use crate::modules::history::git::{self, SyncResult, SyncStatus, Version};
use crate::modules::history::versions;
use crate::modules::import::{self, ImportSummary, Progress};
use crate::modules::index::{self, RowPage, RowQuery, SearchHit};
use crate::modules::pages::links;
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

// The app's commands as plain functions, so the Tauri wrappers in `ipc` below and the dev bridge in
// `bridge.rs` run the same code

// Serializes commands that read or write the trust record, so two quick saves can't race
static LOCK: Mutex<()> = Mutex::new(());

fn root(path: &str) -> Result<PathBuf, String> {
    let root = PathBuf::from(path);
    if !root.is_dir() {
        return Err(format!("{path} is not a folder"));
    }
    return Ok(root);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub path: String,
    pub name: String,
    /// True when the folder has no versions yet, so the app should set it up
    pub is_new: bool,
    /// The name the person's versions are saved under, git's `user.name`
    pub user: String,
}

pub fn open_workspace(path: String) -> Result<WorkspaceInfo, String> {
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let root = root(&path)?;
    git::init_if_needed(&root)?;
    let name = Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.clone());
    let is_new = !git::try_has_commits(&root)?;
    if let Ok(mut opened) = OPENED.lock() {
        let path = path.trim_end_matches('/').to_string();
        if !opened.contains(&path) {
            opened.push(path);
        }
    }
    let user = git::user_name(&root);
    return Ok(WorkspaceInfo {
        is_new,
        path,
        name,
        user,
    });
}

// Workspaces opened in this run, the only ones `media_file` serves from
static OPENED: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// An image in a page, by its absolute path as the editor shows it, for the `kioku-file:` protocol and the
/// bridge's `/file/`. Only files inside a workspace opened in this run, and only media, see `files::read_media`.
pub fn media_file(file: &str) -> Result<(Vec<u8>, &'static str), String> {
    let opened = OPENED.lock().map_err(|e| e.to_string())?.clone();
    let inside = opened
        .iter()
        .filter(|root| !root.is_empty())
        .find_map(|root| {
            let rel = file.strip_prefix(root.as_str())?.strip_prefix('/')?;
            return Some((root, rel));
        });
    let Some((root, rel)) = inside else {
        return Err(format!("{file} is outside the workspace"));
    };
    return files::read_media(Path::new(root), rel);
}

/// Folder to open on launch, from `kioku <folder>` or `KIOKU_WORKSPACE`
pub fn launch_workspace() -> Option<String> {
    let from_args = std::env::args().skip(1).find(|a| !a.starts_with('-'));
    return from_args.or_else(|| std::env::var("KIOKU_WORKSPACE").ok());
}

pub fn list_files(root_path: String) -> Result<Vec<FileEntry>, String> {
    return files::list(&root(&root_path)?);
}

pub fn read_text(root_path: String, path: String) -> Result<String, String> {
    return files::read(&root(&root_path)?, &path);
}

// Every write below runs under `trust::locked`, the cross-process records lock that agents' writes through
// `kioku mcp` hold too, so an agent's write never lands between a command's check of a file and its write.

/// Writes a file the app read and changed, such as a row with a new cell value. `base` is the text it read, `None`
/// for a file it creates. When the file changed since, such as by an agent's write, the two merge three ways, and
/// the write is refused with `CHANGED_SINCE_READ` where both change the same lines. A file with an outside change
/// waiting for review is refused too, since recording the write as the person's would also make that change theirs.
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
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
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

/// Puts a file back to its last version byte for byte, or removes it when it is new: the person's edits and the
/// agents' alike. `discard_change` keeps the person's.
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
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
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
#[derive(Debug, Clone, serde::Deserialize)]
pub struct DiscardedPart {
    pub line: usize,
    pub before: String,
    pub after: String,
}

/// Discards some of a file's changes, as the review showed them in `seen`, the file's text it split. Refused with
/// `CHANGED_SINCE_READ` when the file is no longer `seen`, or a part's `after` isn't at its line, so the review
/// reloads and shows the file as it is.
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

pub fn remove_path(root_path: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    return trust::locked(&root, || {
        let below = files::files_below(&root, &path)?;
        files::remove(&root, &path)?;
        return trust::record(&root, &below);
    });
}

pub fn rename_path(root_path: String, from: String, to: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    return trust::locked(&root, || rename_locked(&root, from, to));
}

fn rename_locked(root: &Path, from: String, to: String) -> Result<(), String> {
    let source = files::resolve(&root, &from)?;
    let target = files::resolve(&root, &to)?;
    // On case-insensitive disks `Note.md` exists when renaming `note.md` to it, and that's the same file
    let is_case_change = from.to_lowercase() == to.to_lowercase();
    if target.exists() && !is_case_change {
        return Err(format!("{to} already exists"));
    }
    let before = files::files_below(&root, &from)?;
    // Moving a file with an outside change would record the moved content as the person's
    let outside: HashSet<String> = trust::changes(&root)?
        .into_iter()
        .filter(|c| c.origin == trust::Origin::Outside)
        .map(|c| c.path)
        .collect();
    if before.iter().any(|p| outside.contains(p)) {
        return Err(if source.is_dir() {
            format!("A page in {from} changed outside Kioku. Review the change first.")
        } else {
            trust::OUTSIDE_CHANGED.to_string()
        });
    }
    let old_schemas = Schemas::load(&root)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if is_case_change {
        let step = source.with_extension("kioku-rename");
        std::fs::rename(&source, &step).map_err(|e| e.to_string())?;
        std::fs::rename(&step, &target).map_err(|e| e.to_string())?;
    } else {
        std::fs::rename(&source, &target).map_err(|e| e.to_string())?;
    }
    let mut touched = before;
    let after = files::files_below(&root, &to)?;
    let rewritten = if target.is_dir() {
        let moves: Vec<(String, String)> = after
            .iter()
            .filter(|p| p.ends_with(".md"))
            .map(|p| (format!("{from}{}", &p[to.len()..]), p.clone()))
            .collect();
        let mut rewritten = rewrite_links(&root, &moves, true)?;
        rewritten.extend(rewrite_database_names(&root, &from, &to, &old_schemas)?);
        rewritten
    } else {
        rewrite_links(&root, &[(from.clone(), to.clone())], false)?
    };
    touched.extend(after);
    // A rewritten file with an outside change keeps it, now with the new links, for review
    touched.extend(rewritten.into_iter().filter(|p| !outside.contains(p)));
    return trust::record(&root, &touched);
}

/// Points links to renamed pages at their new names, in the same operation, and returns the files changed.
/// `moves` are pairs of old and new page paths. A link by title alone is only changed when no other page
/// has that title, or when it is in a database whose relations point at the page's old folder. For pages
/// moved with their folder, links that still name the page, such as by title, stay as written.
fn rewrite_links(
    root: &Path,
    moves: &[(String, String)],
    is_folder: bool,
) -> Result<Vec<String>, String> {
    if moves.is_empty() {
        return Ok(Vec::new());
    }
    let found = index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        return moves
            .iter()
            .map(|(from, to)| {
                let old_page = from.strip_suffix(".md").unwrap_or(from);
                return index::linking_pages(conn, links::title(old_page), to);
            })
            .collect::<Result<Vec<_>, String>>();
    })?;
    // Each linking file is read and written once, for all the pages it links to
    let mut by_source: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (i, (sources, _)) in found.iter().enumerate() {
        for source in sources {
            by_source.entry(source.clone()).or_default().push(i);
        }
    }
    let schemas = Schemas::load(root)?;
    let mut changed = Vec::new();
    for (source, moved) in by_source {
        let folder = source.rsplit_once('/').map(|(f, _)| f).unwrap_or("");
        let relates_to = |old_folder: &str| {
            return schemas.get(folder).is_some_and(|schema| {
                return schema.properties.iter().any(
                    |p| matches!(&p.kind, Kind::Relation { database, .. } if database == old_folder),
                );
            });
        };
        let Ok(text) = files::read(root, &source) else {
            continue;
        };
        let next = links::rewrite(&text, |link| {
            let i = *moved.iter().find(|&&i| links::names(link, &moves[i].0))?;
            let (from, to) = &moves[i];
            if is_folder && links::names(link, to) {
                return None;
            }
            let old_page = from.strip_suffix(".md").unwrap_or(from);
            let new_page = to.strip_suffix(".md").unwrap_or(to);
            if link.contains('/') {
                return Some(new_page.to_string());
            }
            let old_folder = old_page.rsplit_once('/').map(|(f, _)| f).unwrap_or("");
            let is_ambiguous = found[i].1;
            return (!is_ambiguous || relates_to(old_folder))
                .then(|| links::title(new_page).to_string());
        });
        if let Some(next) = next {
            files::write(root, &source, &next)?;
            changed.push(source);
        }
    }
    return Ok(changed);
}

/// After a folder moved from `from` to `to`, points `database:` in other `database.yaml` files and in
/// ` ```kioku-view ` blocks at the databases it held, and returns the files changed. `old` is the
/// workspace's databases before the move.
fn rewrite_database_names(
    root: &Path,
    from: &str,
    to: &str,
    old: &Schemas,
) -> Result<Vec<String>, String> {
    let moved: HashMap<String, String> = old
        .databases
        .keys()
        .filter(|f| *f == from || f.starts_with(&format!("{from}/")))
        .map(|f| (f.clone(), format!("{to}{}", &f[from.len()..])))
        .collect();
    if moved.is_empty() {
        return Ok(Vec::new());
    }
    let new = Schemas::load(root)?;
    let rename = |value: &str| -> Option<String> {
        let target = moved.get(&old.find_folder(value)?)?;
        if new.find_folder(value).as_ref() == Some(target) {
            return None;
        }
        // A name stays a name when it is still unique, else it becomes the folder's path
        let name = links::title(target);
        if !value.contains('/') && new.find_folder(name).as_ref() == Some(target) {
            return Some(name.to_string());
        }
        return Some(target.clone());
    };
    let mut changed = Vec::new();
    let mut folders: Vec<&String> = new.databases.keys().collect();
    folders.sort();
    for folder in folders {
        let rel = format!(
            "{folder}/{}",
            crate::modules::database::schema::DATABASE_FILE
        );
        let Ok(text) = files::read(root, &rel) else {
            continue;
        };
        if let Some(next) = links::rewrite_database_keys(&text, false, &rename) {
            files::write(root, &rel, &next)?;
            changed.push(rel);
        }
    }
    for entry in files::list(root)? {
        if entry.is_dir || !entry.path.ends_with(".md") {
            continue;
        }
        let Ok(text) = files::read(root, &entry.path) else {
            continue;
        };
        if !text.contains("```kioku-view") {
            continue;
        }
        if let Some(next) = links::rewrite_database_keys(&text, true, &rename) {
            files::write(root, &entry.path, &next)?;
            changed.push(entry.path);
        }
    }
    return Ok(changed);
}

/// Adds or removes a relation link between two rows and returns the file it wrote. On a reverse
/// property the link is written in the other row, which holds the relation, so it is never stored twice.
pub fn link_row(
    root_path: String,
    folder: String,
    path: String,
    property: String,
    target: String,
    linked: bool,
) -> Result<String, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let schemas = Schemas::load(&root)?;
    let kind = schemas
        .get(&folder)
        .and_then(|s| s.property(&property))
        .map(|p| p.kind.clone());
    let (file, relation, other) = match kind {
        Some(Kind::Relation {
            match_date: None, ..
        }) => (path, property, target),
        Some(Kind::Reverse { relation, .. }) => (target, relation, path),
        Some(Kind::Relation { .. }) => {
            return Err(format!("{property} follows dates, so it can't be edited"))
        }
        _ => return Err(format!("{property} is not a relation")),
    };
    // Read and written under the records lock, so an agent's write to the row can't land in between
    return trust::locked(&root, || {
        if trust::has_outside_change(&root, &file)? {
            return Err(trust::OUTSIDE_CHANGED.to_string());
        }
        let text = files::read(&root, &file)?;
        let (properties, _) = index::parse_page(&text);
        let mut targets: Vec<String> =
            links::in_value(properties.get(&relation).unwrap_or(&Value::Null))
                .into_iter()
                .filter(|t| !links::names(t, &other))
                .collect();
        if linked {
            let other_page = other.strip_suffix(".md").unwrap_or(&other);
            targets.push(links::title(other_page).to_string());
        }
        files::write(
            &root,
            &file,
            &links::set_property(&text, &relation, &targets),
        )?;
        trust::record(&root, std::slice::from_ref(&file))?;
        return Ok(file.clone());
    });
}

/// A file not in a version yet, with the agent sessions whose writes are in it
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    #[serde(flatten)]
    pub change: Change,
    /// Empty when only the person changed it, and for an outside change
    pub agents: Vec<Attribution>,
}

/// Runs without the lock, so a poll over thousands of changed files never holds up saving. Only outside
/// changes are checked again under it, since an app or agent write landing meanwhile could look like one.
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
                trust::Origin::You => attribution.remove(&change.path).unwrap_or_default(),
                trust::Origin::Outside => Vec::new(),
            };
            return FileChange { change, agents };
        })
        .collect());
}

/// An outside change as the person reviewed it
#[derive(Debug, Clone, serde::Deserialize)]
pub struct ReviewedChange {
    pub path: String,
    /// The blob id the person saw, `None` for a deletion
    pub id: Option<String>,
}

/// Keeps outside changes as the person's when each file is still what they reviewed, and returns the
/// paths that changed again since, which stay for review
pub fn keep_changes(
    root_path: String,
    changes: Vec<ReviewedChange>,
) -> Result<Vec<String>, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let reviewed: Vec<(String, Option<String>)> =
        changes.into_iter().map(|c| (c.path, c.id)).collect();
    return trust::trust_reviewed(&root(&root_path)?, &reviewed);
}

pub fn undo_change(root_path: String, path: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    return trust::undo(&root(&root_path)?, &path);
}

pub fn read_blob(root_path: String, spec: String) -> Result<Option<String>, String> {
    return git::read_blob(&root(&root_path)?, &spec);
}

pub fn save_version(root_path: String, paths: Vec<String>, message: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let paths = trust::still_yours(&root, &paths)?;
    // Agents' writes name their agent and session in the version
    let trailers = agent_edits::trailers(&root, &paths);
    let message = if trailers.is_empty() {
        message
    } else {
        format!("{message}\n\n{trailers}")
    };
    git::commit(&root, &paths, &message)?;
    trust::prune_clean(&root)?;
    return agent_edits::prune_attribution(&root);
}

/// Saves everything not in a version yet: the person's own edits as one version, then files agents wrote as
/// another, credited to their agents, so the two never mix. Outside changes waiting for review stay out. `name`
/// names the person's version, or the agents' when there are no edits of the person's. Returns how many versions
/// it saved.
///
/// A file both changed splits by author: the person's version has it as it would be without the agents' change,
/// see `agent_edits::without_agents`, and the agents' version has it as it is. Where their edits change the same or
/// neighbouring lines, the whole file goes into the agents' version.
pub fn make_version(root_path: String, name: Option<String>) -> Result<usize, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    return trust::locked(&root, || make_version_locked(&root, name));
}

fn make_version_locked(root: &Path, name: Option<String>) -> Result<usize, String> {
    let (own, kept) = pending_versions(root)?;
    if own.is_empty() && kept.is_empty() {
        return Ok(0);
    }
    let name = name
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map(String::from);
    let split = persons_part(root, &kept)?;
    let mut saved = 0;
    let has_yours = !own.is_empty() || !split.is_empty();
    if has_yours {
        let mut files: Vec<(&str, git::FileState)> =
            own.iter().map(|c| (c.path.as_str(), c.state)).collect();
        files.extend(split.iter().map(|(path, state, _)| (path.as_str(), *state)));
        let message = name.clone().unwrap_or_else(|| versions::message(&files));
        let blobs: Vec<(String, Option<String>)> = split
            .iter()
            .map(|(path, _, blob)| (path.clone(), blob.clone()))
            .collect();
        git::commit_with(root, &paths_of(&own), &blobs, &message)?;
        saved += 1;
    }
    // A file whose change was the person's alone is in their version already. Asked only for the agents' files,
    // since `status_of` without paths lists every change, outside ones too.
    let paths: Vec<String> = if kept.is_empty() {
        Vec::new()
    } else {
        git::status_of(root, &paths_of(&kept))?
            .into_iter()
            .map(|entry| entry.path)
            .collect()
    };
    if !paths.is_empty() {
        let message = name
            .filter(|_| !has_yours)
            .or_else(|| agent_edits::version_title(root, &paths))
            .unwrap_or_else(|| message_of(&kept));
        let trailers = agent_edits::trailers(root, &paths);
        git::commit(root, &paths, &format!("{message}\n\n{trailers}"))?;
        saved += 1;
    }
    trust::prune_clean_locked(root)?;
    agent_edits::prune_attribution_locked(root)?;
    return Ok(saved);
}

/// The person's edits in files agents wrote too: each file as it would be without the agents' change, when that
/// differs from its last version, with the state that is for the version and its blob id, `None` for no file
fn persons_part(
    root: &Path,
    kept: &[Change],
) -> Result<Vec<(String, git::FileState, Option<String>)>, String> {
    let mut attribution = agent_edits::attribution(root);
    let mut split = Vec::new();
    for change in kept {
        let by = attribution.remove(&change.path).unwrap_or_default();
        let Some(without) = agent_edits::without_agents(root, change.id.clone(), &by)? else {
            continue;
        };
        let head = git::head_blob_id(root, &change.path);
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
pub fn version_message(root_path: String) -> Result<Option<String>, String> {
    let (own, _) = pending_versions(&root(&root_path)?)?;
    return Ok((!own.is_empty()).then(|| message_of(&own)));
}

/// The changes not in a version yet: the person's own edits, and files agents wrote
fn pending_versions(root: &Path) -> Result<(Vec<Change>, Vec<Change>), String> {
    let attributed = agent_edits::attributed_paths(root);
    let (kept, own) = trust::changes(root)?
        .into_iter()
        .filter(|c| c.origin == trust::Origin::You)
        .partition(|c| attributed.contains(&c.path));
    return Ok((own, kept));
}

fn paths_of(changes: &[Change]) -> Vec<String> {
    return changes.iter().map(|c| c.path.clone()).collect();
}

fn message_of(changes: &[Change]) -> String {
    let files: Vec<(&str, git::FileState)> =
        changes.iter().map(|c| (c.path.as_str(), c.state)).collect();
    return versions::message(&files);
}

// The workspace whose edits become a version when the window closes or the app quits, set by the app while
// versions are automatic
static CLOSE_VERSION: Mutex<Option<String>> = Mutex::new(None);

pub fn version_on_close(root_path: Option<String>) {
    if let Ok(mut watched) = CLOSE_VERSION.lock() {
        *watched = root_path;
    }
}

/// Saves the watched workspace's edits as a version, run as the window closes and as the app quits. Here, not
/// in the window, so it happens even when the page can't run anything any more.
pub fn close_version() {
    let watched = CLOSE_VERSION.lock().ok().and_then(|w| w.clone());
    if let Some(root_path) = watched {
        if let Err(error) = make_version(root_path, None) {
            eprintln!("Couldn't save a version on close: {error}");
        }
    }
}

/// The local branches, for switching in the workspace menu
pub fn branches(root_path: String) -> Result<Vec<String>, String> {
    return git::branches(&root(&root_path)?);
}

/// Switches to another local branch. Refused while edits of the person's aren't in a version, so nothing of
/// theirs moves between branches unsaved; git itself refuses when an outside change would be overwritten.
pub fn switch_branch(root_path: String, branch: String) -> Result<(), String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    let (own, kept) = pending_versions(&root)?;
    if !own.is_empty() || !kept.is_empty() {
        return Err("Save a version first, then switch.".to_string());
    }
    git::switch_branch(&root, &branch)?;
    trust::prune_clean(&root)?;
    return agent_edits::prune_attribution(&root);
}

pub fn versions(root_path: String, path: Option<String>) -> Result<Vec<Version>, String> {
    return git::log(&root(&root_path)?, path.as_deref(), 200);
}

pub fn sync_status(root_path: String) -> Result<SyncStatus, String> {
    return git::sync_status(&root(&root_path)?);
}

pub fn set_remote(root_path: String, url: String) -> Result<(), String> {
    return git::set_remote(&root(&root_path)?, url.trim());
}

/// Holds the lock only for the local steps, so saves don't wait for fetching and pushing
pub fn sync(root_path: String) -> Result<SyncResult, String> {
    let root = root(&root_path)?;
    if let Some(failure) = git::fetch(&root)? {
        return Ok(failure);
    }
    let pull = {
        let _guard = LOCK.lock().map_err(|e| e.to_string())?;
        let pull = git::pull(&root);
        trust::prune_clean(&root)?;
        agent_edits::prune_attribution(&root)?;
        pull?
    };
    return match pull {
        git::Pull::Done(result) => Ok(result),
        git::Pull::Push { pulled } => {
            Ok(git::push(&root)?.unwrap_or(SyncResult::Synced { pulled }))
        }
    };
}

pub fn query_rows(root_path: String, query: RowQuery) -> Result<RowPage, String> {
    let root = root(&root_path)?;
    return index::with_index(&root, |conn| index::query_rows(conn, &root, &query));
}

pub fn search(root_path: String, text: String, limit: u32) -> Result<Vec<SearchHit>, String> {
    let root = root(&root_path)?;
    return index::with_index(&root, |conn| index::search(conn, &root, &text, limit));
}

/// Icons of pages and databases by path, see `index::icons`
pub fn page_icons(root_path: String) -> Result<HashMap<String, String>, String> {
    let root = root(&root_path)?;
    return index::with_index(&root, |conn| index::icons(conn, &root));
}

// MARK: - Last edit and attachments

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastEdit {
    /// Unix seconds
    pub time: i64,
    /// The agents whose writes made the edit, empty when it was the person's
    pub agents: Vec<String>,
    /// The name the version was saved under, `None` for unsaved changes, which are this person's
    pub author: Option<String>,
    /// The page has changes that aren't in a version yet
    pub is_unsaved: bool,
}

/// When a page, or a database by its folder, last changed and who changed it. Unsaved changes count first,
/// at their files' modification time and named by the agents that wrote them; otherwise
/// the last version that touched it, named by its `Kioku-Agent:` trailers. `None` for a path with neither.
pub fn last_edit(root_path: String, path: String) -> Result<Option<LastEdit>, String> {
    let root = root(&root_path)?;
    files::resolve(&root, &path)?;
    let unsaved: Vec<String> = git::status_of(&root, std::slice::from_ref(&path))?
        .into_iter()
        .map(|entry| entry.path)
        .collect();
    if !unsaved.is_empty() {
        let modified = unsaved
            .iter()
            .filter_map(|rel| {
                std::fs::metadata(root.join(rel))
                    .and_then(|m| m.modified())
                    .ok()
            })
            .max()
            .unwrap_or_else(std::time::SystemTime::now);
        let time = modified
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        let agents = agent_edits::attributed_agents(&root, &unsaved);
        return Ok(Some(LastEdit {
            time,
            agents,
            author: None,
            is_unsaved: true,
        }));
    }
    let version = git::log(&root, Some(&path), 1)?.into_iter().next();
    return Ok(version.map(|v| LastEdit {
        time: v.time,
        agents: v.agents,
        author: Some(v.author),
        is_unsaved: false,
    }));
}

/// When lines `from` to `to` (counted from 1) of a page last changed and who changed them, with `text` as the
/// page's text in the editor now, so typing not written yet counts. Like `last_edit`, lines not in a version count
/// first: credited to the agents whose last write has all of them, else they are the person's. Otherwise
/// the newest version among the lines', named by its `Kioku-Agent:` trailers.
pub fn block_edit(
    root_path: String,
    path: String,
    text: String,
    from: usize,
    to: usize,
) -> Result<Option<LastEdit>, String> {
    let root = root(&root_path)?;
    files::resolve(&root, &path)?;
    let lines = git::blame(&root, &path, &text, from, to)?;
    let unsaved: Vec<&str> = lines
        .iter()
        .filter(|line| line.commit.is_none())
        .map(|line| line.text.as_str())
        .filter(|line| !line.trim().is_empty())
        .collect();
    if !unsaved.is_empty() {
        let time = std::fs::metadata(root.join(&path))
            .and_then(|m| m.modified())
            .unwrap_or_else(|_| std::time::SystemTime::now())
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        return Ok(Some(LastEdit {
            time,
            agents: agent_edits::agents_with_lines(&root, &path, &unsaved),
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
    return Ok(git::version(&root, id)?.map(|v| LastEdit {
        time: v.time,
        agents: v.agents,
        author: Some(v.author),
        is_unsaved: false,
    }));
}

/// Adds an image to the workspace, such as a page's uploaded icon or cover, in `folder` under the file's own
/// name, with ` 2` added when that is taken, and returns its path. Only images are accepted.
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

pub fn connect_agent(root_path: String) -> Result<ConnectResult, String> {
    return connect::connect(&root_path);
}

pub fn agent_setup(root_path: String) -> Result<AgentSetup, String> {
    return connect::setup(&root_path);
}

/// Imports a Notion export, a zip or an extracted folder, into the workspace and saves it as a version
pub fn import_notion(
    root_path: String,
    source_path: String,
    progress: &dyn Fn(Progress),
) -> Result<ImportSummary, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    return import::import_notion(&root, Path::new(&source_path), progress);
}

/// Thin Tauri wrappers, invoked from `src/environment/host/tauri.ts`. Async ones run off the main thread.
pub mod ipc {
    use super::*;

    #[tauri::command]
    pub async fn open_workspace(path: String) -> Result<WorkspaceInfo, String> {
        let info = super::open_workspace(path)?;
        // So `kioku mcp` finds the workspace while the app is closed
        crate::modules::agents::mcp::remember_workspace(&info.path);
        return Ok(info);
    }

    #[tauri::command]
    pub fn launch_workspace() -> Option<String> {
        return super::launch_workspace();
    }

    #[tauri::command]
    pub async fn list_files(root_path: String) -> Result<Vec<FileEntry>, String> {
        return super::list_files(root_path);
    }

    #[tauri::command]
    pub async fn read_text(root_path: String, path: String) -> Result<String, String> {
        return super::read_text(root_path, path);
    }

    #[tauri::command]
    pub async fn write_text(
        root_path: String,
        path: String,
        content: String,
        base: Option<String>,
    ) -> Result<Wrote, String> {
        return super::write_text(root_path, path, content, base);
    }

    #[tauri::command]
    pub async fn save_page(
        root_path: String,
        path: String,
        content: String,
        base: Option<String>,
    ) -> Result<Wrote, String> {
        return super::save_page(root_path, path, content, base);
    }

    #[tauri::command]
    pub async fn discard_change(root_path: String, path: String) -> Result<Discarded, String> {
        return super::discard_change(root_path, path);
    }

    #[tauri::command]
    pub async fn discard_parts(
        root_path: String,
        path: String,
        seen: String,
        parts: Vec<DiscardedPart>,
    ) -> Result<(), String> {
        return super::discard_parts(root_path, path, seen, parts);
    }

    #[tauri::command]
    pub async fn remove_path(root_path: String, path: String) -> Result<(), String> {
        return super::remove_path(root_path, path);
    }

    #[tauri::command]
    pub async fn rename_path(root_path: String, from: String, to: String) -> Result<(), String> {
        return super::rename_path(root_path, from, to);
    }

    #[tauri::command]
    pub async fn changes(root_path: String) -> Result<Vec<super::FileChange>, String> {
        return super::changes(root_path);
    }

    #[tauri::command]
    pub async fn keep_changes(
        root_path: String,
        changes: Vec<ReviewedChange>,
    ) -> Result<Vec<String>, String> {
        return super::keep_changes(root_path, changes);
    }

    #[tauri::command]
    pub async fn undo_change(root_path: String, path: String) -> Result<(), String> {
        return super::undo_change(root_path, path);
    }

    #[tauri::command]
    pub async fn revert_change(root_path: String, path: String) -> Result<(), String> {
        return super::revert_change(root_path, path);
    }

    #[tauri::command]
    pub async fn read_blob(root_path: String, spec: String) -> Result<Option<String>, String> {
        return super::read_blob(root_path, spec);
    }

    #[tauri::command]
    pub async fn save_version(
        root_path: String,
        paths: Vec<String>,
        message: String,
    ) -> Result<(), String> {
        return super::save_version(root_path, paths, message);
    }

    #[tauri::command]
    pub async fn make_version(root_path: String, name: Option<String>) -> Result<usize, String> {
        return super::make_version(root_path, name);
    }

    #[tauri::command]
    pub async fn version_message(root_path: String) -> Result<Option<String>, String> {
        return super::version_message(root_path);
    }

    // Not async, so calls run in the order the window sends them
    #[tauri::command]
    pub fn version_on_close(root_path: Option<String>) {
        super::version_on_close(root_path);
    }

    #[tauri::command]
    pub async fn branches(root_path: String) -> Result<Vec<String>, String> {
        return super::branches(root_path);
    }

    #[tauri::command]
    pub async fn switch_branch(root_path: String, branch: String) -> Result<(), String> {
        return super::switch_branch(root_path, branch);
    }

    #[tauri::command]
    pub async fn versions(root_path: String, path: Option<String>) -> Result<Vec<Version>, String> {
        return super::versions(root_path, path);
    }

    #[tauri::command]
    pub async fn sync_status(root_path: String) -> Result<SyncStatus, String> {
        return super::sync_status(root_path);
    }

    #[tauri::command]
    pub async fn set_remote(root_path: String, url: String) -> Result<(), String> {
        return super::set_remote(root_path, url);
    }

    #[tauri::command]
    pub async fn sync(root_path: String) -> Result<SyncResult, String> {
        return super::sync(root_path);
    }

    #[tauri::command]
    pub async fn query_rows(root_path: String, query: RowQuery) -> Result<RowPage, String> {
        return super::query_rows(root_path, query);
    }

    #[tauri::command]
    pub async fn link_row(
        root_path: String,
        folder: String,
        path: String,
        property: String,
        target: String,
        linked: bool,
    ) -> Result<String, String> {
        return super::link_row(root_path, folder, path, property, target, linked);
    }

    #[tauri::command]
    pub async fn search(
        root_path: String,
        text: String,
        limit: u32,
    ) -> Result<Vec<SearchHit>, String> {
        return super::search(root_path, text, limit);
    }
    #[tauri::command]
    pub async fn page_icons(root_path: String) -> Result<HashMap<String, String>, String> {
        return super::page_icons(root_path);
    }

    #[tauri::command]
    pub async fn last_edit(root_path: String, path: String) -> Result<Option<LastEdit>, String> {
        return super::last_edit(root_path, path);
    }

    #[tauri::command]
    pub async fn block_edit(
        root_path: String,
        path: String,
        text: String,
        from: usize,
        to: usize,
    ) -> Result<Option<LastEdit>, String> {
        return super::block_edit(root_path, path, text, from, to);
    }

    #[tauri::command]
    pub async fn copy_file(
        root_path: String,
        folder: String,
        source: String,
    ) -> Result<String, String> {
        return super::copy_file(root_path, folder, source);
    }

    #[tauri::command]
    pub async fn connect_agent(root_path: String) -> Result<ConnectResult, String> {
        return super::connect_agent(root_path);
    }

    #[tauri::command]
    pub async fn agent_setup(root_path: String) -> Result<AgentSetup, String> {
        return super::agent_setup(root_path);
    }

    /// Runs on a blocking thread and reports progress as `import-progress` events
    #[tauri::command]
    pub async fn import_notion(
        app: tauri::AppHandle,
        root_path: String,
        source_path: String,
    ) -> Result<ImportSummary, String> {
        use tauri::Emitter;
        let work = move || {
            let progress = |p: Progress| {
                let _ = app.emit("import-progress", p);
            };
            return super::import_notion(root_path, source_path, &progress);
        };
        return tauri::async_runtime::spawn_blocking(work)
            .await
            .map_err(|e| e.to_string())?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes a file the way the app does, from the text it has now
    fn write_text(root: String, path: String, content: String) -> Result<Wrote, String> {
        let base = read_text(root.clone(), path.clone()).ok();
        return super::write_text(root, path, content, base);
    }

    fn workspace() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        open_workspace(root.clone()).unwrap();
        let write =
            |path: &str, text: &str| write_text(root.clone(), path.into(), text.into()).unwrap();
        write("Pillars/database.yaml", "properties: []\n");
        write(
            "Goals/database.yaml",
            "properties:\n  - name: Pillar\n    type: relation\n    database: Pillars\n    reverse: Goals\n",
        );
        write("Pillars/Health.md", "Body and mind\n");
        write(
            "Goals/Squat.md",
            "---\nPillar: \"[[Health]]\"\nTerm: Short\n---\nFor [[Health#Strength]].\n",
        );
        write("Goals/Run.md", "---\nTerm: Long\n---\n");
        write(
            "Journal.md",
            "Felt good, see [[Pillars/Health|my health]] and [[Health]].\n",
        );
        return (dir, root);
    }

    #[test]
    fn serves_images_only_from_opened_workspaces() {
        let (dir, root) = workspace();
        files::write_bytes(dir.path(), "Pillars/Health/photo.png", b"png").unwrap();
        let photo = format!("{root}/Pillars/Health/photo.png");
        assert_eq!(media_file(&photo).unwrap().1, "image/png");
        assert!(media_file(&format!("{root}/Journal.md")).is_err());
        assert!(media_file(&format!("{root}/../photo.png")).is_err());

        let other = tempfile::tempdir().unwrap();
        fs_write(other.path(), "photo.png");
        let unopened = format!("{}/photo.png", other.path().to_string_lossy());
        assert!(media_file(&unopened).is_err());
    }

    fn fs_write(dir: &Path, name: &str) {
        std::fs::write(dir.join(name), b"png").unwrap();
    }

    #[test]
    fn renaming_a_page_rewrites_links_to_it() {
        let (_dir, root) = workspace();
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert_eq!(
            read("Goals/Squat.md"),
            "---\nPillar: \"[[Body]]\"\nTerm: Short\n---\nFor [[Body#Strength]].\n"
        );
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Pillars/Body|my health]] and [[Body]].\n"
        );
        // The rewritten files are the app's own edits, not changes waiting for review
        let outside: Vec<String> = changes(root.clone())
            .unwrap()
            .into_iter()
            .filter(|c| c.change.origin == trust::Origin::Outside)
            .map(|c| c.change.path)
            .collect();
        assert!(outside.is_empty(), "{outside:?}");
    }

    #[test]
    fn a_title_two_pages_share_keeps_links_by_title_outside_relations() {
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "Archive/Health.md".into(),
            "Old notes\n".into(),
        )
        .unwrap();
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert!(read("Goals/Squat.md").starts_with("---\nPillar: \"[[Body]]\""));
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Pillars/Body|my health]] and [[Health]].\n"
        );
    }

    #[test]
    fn linking_from_the_reverse_side_writes_the_other_row() {
        let (_dir, root) = workspace();
        let link = |linked: bool| {
            return link_row(
                root.clone(),
                "Pillars".into(),
                "Pillars/Health.md".into(),
                "Goals".into(),
                "Goals/Run.md".into(),
                linked,
            )
            .unwrap();
        };
        assert_eq!(link(true), "Goals/Run.md");
        let read = || read_text(root.clone(), "Goals/Run.md".into()).unwrap();
        assert_eq!(read(), "---\nTerm: Long\nPillar: \"[[Health]]\"\n---\n");
        link(false);
        assert_eq!(read(), "---\nTerm: Long\n---\n");
        let error = link_row(
            root.clone(),
            "Goals".into(),
            "Goals/Run.md".into(),
            "Term".into(),
            "Pillars/Health.md".into(),
            true,
        );
        assert!(error.is_err());
    }

    fn origin_of(root: &str, path: &str) -> Option<trust::Origin> {
        return changes(root.to_string())
            .unwrap()
            .into_iter()
            .find(|c| c.change.path == path)
            .map(|c| c.change.origin);
    }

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
    fn renaming_leaves_rewritten_outside_changes_for_review() {
        let (dir, root) = workspace();
        let agent = "Felt good, see [[Pillars/Health|my health]] and [[Health]]. Agent was here.\n";
        std::fs::write(dir.path().join("Journal.md"), agent).unwrap();
        std::fs::write(dir.path().join("Goals/Run.md"), "---\nTerm: Agent\n---\n").unwrap();

        let moved = rename_path(root.clone(), "Goals/Run.md".into(), "Goals/Jog.md".into());
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();

        assert_eq!(moved.unwrap_err(), trust::OUTSIDE_CHANGED);
        assert_eq!(
            read_text(root.clone(), "Journal.md".into()).unwrap(),
            "Felt good, see [[Pillars/Body|my health]] and [[Body]]. Agent was here.\n"
        );
        assert_eq!(origin_of(&root, "Journal.md"), Some(trust::Origin::Outside));
        assert_eq!(origin_of(&root, "Goals/Squat.md"), Some(trust::Origin::You));
    }

    #[test]
    fn renaming_a_database_folder_rewrites_what_names_it() {
        let (_dir, root) = workspace();
        let dashboard =
            "# Home\n\n```kioku-view\ndatabase: Pillars # all of them\nview: All\n```\n";
        write_text(root.clone(), "Home.md".into(), dashboard.into()).unwrap();

        rename_path(root.clone(), "Pillars".into(), "Life/Areas".into()).unwrap();

        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert!(read("Goals/database.yaml").contains("    database: Areas\n"));
        assert_eq!(
            read("Home.md"),
            "# Home\n\n```kioku-view\ndatabase: Areas # all of them\nview: All\n```\n"
        );
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Life/Areas/Health|my health]] and [[Health]].\n"
        );
        // A link by title still names the moved page, so it stays as written
        assert!(read("Goals/Squat.md").contains("Pillar: \"[[Health]]\""));
        let outside: Vec<String> = changes(root.clone())
            .unwrap()
            .into_iter()
            .filter(|c| c.change.origin == trust::Origin::Outside)
            .map(|c| c.change.path)
            .collect();
        assert!(outside.is_empty(), "{outside:?}");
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
    fn last_edit_names_the_agent_of_unsaved_and_saved_changes() {
        let (dir, root) = workspace();
        let paths: Vec<String> = ["Journal.md", "Goals/Run.md"].map(String::from).to_vec();
        git::commit(dir.path(), &paths, "Start").unwrap();
        let edit = last_edit(root.clone(), "Journal.md".into())
            .unwrap()
            .unwrap();
        assert_eq!((edit.agents.len(), edit.is_unsaved), (0, false));

        // An agent's write is credited until the next version, which then carries the trailer
        write_text(root.clone(), "Journal.md".into(), "Slept well\n".into()).unwrap();
        let attribution = r#"{"Journal.md":[{"agent":"Claude Code","session":"s1"}]}"#;
        std::fs::write(dir.path().join(".git/kioku/attribution.json"), attribution).unwrap();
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
        agent_edits::write(
            dir.path(),
            &agent,
            "Plan.md",
            agent_edits::Edit::Text {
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

    fn log_messages(dir: &Path) -> Vec<String> {
        let out = git::run_ok(
            dir,
            &[
                "log",
                "--format=%s%x1f%(trailers:key=Kioku-Agent,valueonly)%x1e",
            ],
        )
        .unwrap();
        return out
            .split('\x1e')
            .map(|r| r.trim().replace('\x1f', " | ").trim().to_string())
            .filter(|r| !r.is_empty())
            .collect();
    }

    #[test]
    fn a_version_keeps_your_edits_and_agents_edits_apart_and_outside_changes_out() {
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
        git::commit(dir.path(), &all, "Start").unwrap();

        write_text(root.clone(), "Journal.md".into(), "Slept well\n".into()).unwrap();
        write_text(root.clone(), "Pillars/Health.md".into(), "Body\n".into()).unwrap();
        // Written by an agent, as `agent_edits::write` leaves it
        write_text(root.clone(), "Goals/Run.md".into(), "Run a 10k\n".into()).unwrap();
        let attribution = r#"{"Goals/Run.md":[{"agent":"Claude Code","session":"s1"}]}"#;
        std::fs::write(dir.path().join(".git/kioku/attribution.json"), attribution).unwrap();
        // Changed outside Kioku
        std::fs::write(dir.path().join("Goals/Squat.md"), "Rewritten\n").unwrap();

        assert_eq!(
            version_message(root.clone()).unwrap().as_deref(),
            Some("Edited Journal and Health")
        );
        assert_eq!(make_version(root.clone(), None).unwrap(), 2);

        assert_eq!(
            log_messages(dir.path()),
            vec![
                "Edited Run | Claude Code".to_string(),
                "Edited Journal and Health |".to_string(),
                "Start |".to_string()
            ]
        );
        let left = changes(root.clone()).unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(
            (left[0].change.path.as_str(), left[0].change.origin),
            ("Goals/Squat.md", trust::Origin::Outside)
        );
        assert!(agent_edits::attributed_paths(dir.path()).is_empty());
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

        version_on_close(Some(root.clone()));
        close_version();
        version_on_close(None);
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

    // MARK: - Writes from a base, discard and authorship

    fn agent(session: &str) -> agent_edits::Agent {
        return agent_edits::Agent {
            name: "Claude Code".to_string(),
            session: session.to_string(),
        };
    }

    /// Writes `text` as the agent's edit of `path`, from the file as it is now
    fn agent_writes(root: &Path, session: &str, path: &str, text: &str) {
        let base = agent_edits::disk_blob(root, path).unwrap();
        let edit = agent_edits::Edit::Text {
            base,
            text: text.to_string(),
        };
        agent_edits::write(root, &agent(session), path, edit, "Why", None).unwrap();
    }

    fn read(dir: &tempfile::TempDir, path: &str) -> String {
        return std::fs::read_to_string(dir.path().join(path)).unwrap();
    }

    /// A page with lines far enough apart that edits of different lines merge
    const PLAN: &str = "One\n\nTwo\n\nThree\n\nFour\n";

    fn saved_plan() -> (tempfile::TempDir, String) {
        let (dir, root) = workspace();
        super::write_text(root.clone(), "Plan.md".into(), PLAN.into(), None).unwrap();
        make_version(root.clone(), Some("Start".into())).unwrap();
        return (dir, root);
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
    fn a_version_without_agents_leaves_outside_changes_out() {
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

        assert_eq!(make_version(root.clone(), None).unwrap(), 1);
        let left = changes(root).unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].change.origin, trust::Origin::Outside);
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

    #[test]
    fn discarding_parts_needs_the_file_as_the_review_saw_it() {
        let (dir, root) = saved_plan();
        let seen = "One changed\n\nTwo\n\nThree\n\nFour changed\n".to_string();
        super::write_text(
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
