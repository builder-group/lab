//! The workspaces this run uses, by root, with the state modules keep for each, where Kioku keeps its local records
//! of each, and the lock every change of a workspace's files runs under.
//!
//! The registry holds one `Workspace` per folder, keyed by its canonical path, made on first use: by the app's
//! commands, `kioku mcp` or a test. Modules keep their own state for a workspace in it with `Workspace::state`, such
//! as the index's connection or the parsed schemas, so the state's type stays private to its module.

use crate::common::KiokuError;
use crate::environment::events;
use crate::modules::files;
use crate::modules::history::git;
use serde::Serialize;
use std::any::{Any, TypeId};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

pub struct Workspace {
    /// Canonical, the registry's key
    pub root: PathBuf,
    /// The path the window opened it under, which the editor's image paths start with. `None` until it is opened in
    /// this run: only then does `media_file` serve its images.
    opened_as: Mutex<Option<String>>,
    /// Its edits become a version when the window closes or the app quits, see `history::commands::close_version`
    pub version_on_close: AtomicBool,
    /// Where it sits in git, found on first use, `None` until then or while it is in no repository
    place: Mutex<Option<git::Place>>,
    state: Mutex<HashMap<TypeId, Arc<dyn Any + Send + Sync>>>,
}

impl Workspace {
    /// The folder of Kioku's own records of this workspace, never committed: the index, the trust record, agents'
    /// attribution, `records.lock` and an import's staging folder.
    ///
    /// It is `<git dir>/kioku/<workspace>`, where the git dir is the checkout's own, `.git` or, in a linked worktree,
    /// `.git/worktrees/<name>` in the repository's common folder. So each worktree keeps its own records, git
    /// removes them with the worktree, and the blobs they name live in the shared object store. `<workspace>` is
    /// `root` for a workspace at the checkout's top, or names its folder inside the checkout, as `Notes-1a2b3c4d`
    /// for `Notes/`, so a repository can hold several. A folder in no repository yet keeps them where `git init`
    /// will make the git dir.
    pub fn local_dir(&self) -> PathBuf {
        return match self.place() {
            Some(place) => place.git_dir.join("kioku").join(local_name(&place.prefix)),
            None => self.root.join(".git").join("kioku").join(local_name("")),
        };
    }

    /// The checkout's own git folder, `None` while the workspace is in no repository
    pub fn git_dir(&self) -> Option<PathBuf> {
        return self.place().map(|p| p.git_dir);
    }

    /// The path from the checkout's top to the workspace, ending in `/`, empty at the top. Git writes some paths
    /// from the top, and this is what they start with.
    pub fn prefix(&self) -> String {
        return self.place().map(|p| p.prefix).unwrap_or_default();
    }

    fn place(&self) -> Option<git::Place> {
        let mut place = self.place.lock().unwrap_or_else(|e| e.into_inner());
        if place.is_none() {
            // Not kept while the folder is in no repository, or git fails, so it is found again after `git init`
            *place = git::place(&self.root).ok().flatten();
        }
        return place.clone();
    }

    /// The module state of type `T` for this workspace, made with `T::default()` on first use
    pub fn state<T: Default + Send + Sync + 'static>(&self) -> Arc<T> {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let slot = state
            .entry(TypeId::of::<T>())
            .or_insert_with(|| Arc::new(T::default()));
        return slot
            .clone()
            .downcast::<T>()
            .expect("Each slot holds its own type");
    }
}

// The registry, by canonical root
static WORKSPACES: LazyLock<Mutex<HashMap<PathBuf, Arc<Workspace>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// The registry's entry for the workspace at `root`
pub fn get(root: &Path) -> Arc<Workspace> {
    let key = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    let mut workspaces = WORKSPACES.lock().unwrap_or_else(|e| e.into_inner());
    let workspace = workspaces.entry(key.clone()).or_insert_with(|| {
        return Arc::new(Workspace {
            root: key,
            opened_as: Mutex::new(None),
            version_on_close: AtomicBool::new(false),
            place: Mutex::new(None),
            state: Mutex::new(HashMap::new()),
        });
    });
    return workspace.clone();
}

/// The folder of Kioku's own records of the workspace at `root`, see `Workspace::local_dir`
pub fn local_dir(root: &Path) -> PathBuf {
    return get(root).local_dir();
}

/// `root` for a workspace at the checkout's top, else its folder's name and a hash of its path in the checkout
fn local_name(prefix: &str) -> String {
    let path = prefix.trim_end_matches('/');
    if path.is_empty() {
        return "root".to_string();
    }
    let name: String = path
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    // FNV-1a, so the name stays the same across builds and Rust versions
    let hash = path.bytes().fold(0x811c_9dc5_u32, |hash, byte| {
        return (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193);
    });
    return format!("{name}-{hash:08x}");
}

/// Every workspace this run used
pub fn all() -> Vec<Arc<Workspace>> {
    let workspaces = WORKSPACES.lock().unwrap_or_else(|e| e.into_inner());
    return workspaces.values().cloned().collect();
}

/// Runs `work` holding `records.lock` in the workspace's local folder, the one lock for changing a workspace's files
/// and the records of who changed them. The app's commands and `kioku mcp` are separate processes and take it alike, so a write never
/// lands between another's check of a file and its write. It is a file lock, so it also orders threads of one
/// process. Not reentrant: `work` must not call a function that takes it.
pub fn locked<T, E: From<String>>(
    root: &Path,
    work: impl FnOnce() -> Result<T, E>,
) -> Result<T, E> {
    let dir = local_dir(root);
    fs::create_dir_all(&dir).map_err(|e| E::from(e.to_string()))?;
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join("records.lock"))
        .map_err(|e| E::from(e.to_string()))?;
    file.lock().map_err(|e| E::from(e.to_string()))?;
    let held = Held::new(dir);
    let result = work();
    drop(held);
    let _ = file.unlock();
    return result;
}

thread_local! {
    // The local folders whose lock this thread holds, for `holds_lock`
    static HELD: std::cell::RefCell<Vec<PathBuf>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// A lock this thread holds while it lives, also when the work panics
struct Held(PathBuf);

impl Held {
    fn new(dir: PathBuf) -> Held {
        HELD.with_borrow_mut(|held| held.push(dir.clone()));
        return Held(dir);
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        HELD.with_borrow_mut(|held| held.retain(|d| *d != self.0));
    }
}

/// Whether this thread runs inside `locked` for the workspace at `root`, so a record it reads can't be replaced
/// meanwhile, see `history::keep`
pub fn holds_lock(root: &Path) -> bool {
    let dir = local_dir(root);
    return HELD.with_borrow(|held| held.contains(&dir));
}

pub fn root(path: &str) -> Result<PathBuf, KiokuError> {
    let root = PathBuf::from(path);
    if !root.is_dir() {
        return Err(KiokuError::not_found(format!("{path} is not a folder")));
    }
    return Ok(root);
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub path: String,
    pub name: String,
    /// True when the folder has no versions yet, so the app should set it up
    pub is_new: bool,
    /// The name the person's versions are saved under, git's `user.name`
    pub user: String,
    /// A watcher follows the folder and tells the window of changes, see `files::watcher`. Without one the window
    /// checks for changes itself.
    pub is_watched: bool,
}

/// Opens a folder as a workspace, made a git repository if it is in none, and remembers it for `kioku mcp`
#[tauri::command(async)]
#[specta::specta]
pub fn open_workspace(path: String) -> Result<WorkspaceInfo, KiokuError> {
    let info = open(path)?;
    // So `kioku mcp` finds the workspace while the app is closed
    crate::modules::agents::mcp::remember_workspace(&info.path);
    return Ok(info);
}

/// Opens a folder as a workspace, made a git repository if it is in none. A folder inside a repository's checkout
/// is part of that repository, see `git::init_if_needed`.
pub fn open(path: String) -> Result<WorkspaceInfo, KiokuError> {
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let root = root(&path)?;
    init(&root).map_err(KiokuError::git)?;
    let name = Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.clone());
    let is_new = !git::try_has_commits(&root).map_err(KiokuError::git)?;
    let workspace = get(&root);
    *workspace
        .opened_as
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = Some(path.trim_end_matches('/').to_string());
    let user = git::user_name(&root);
    // Only where events reach a window: `kioku mcp` and tests check stamps instead
    let is_watched = events::is_connected() && files::watcher::start(&root);
    return Ok(WorkspaceInfo {
        is_new,
        path,
        name,
        user,
        is_watched,
    });
}

/// Makes `root` a git repository if it is in none, see `git::init_if_needed`
pub fn init(root: &Path) -> Result<bool, String> {
    let created = git::init_if_needed(root)?;
    if created {
        // Found before, its place was the repository around it, which ignores it
        *get(root).place.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
    return Ok(created);
}

/// Marks `root` as the workspace whose edits become a version on close, `None` for none
pub fn set_version_on_close(root: Option<&Path>) {
    let chosen = root.map(get);
    for workspace in all() {
        let is_chosen = chosen.as_ref().is_some_and(|c| Arc::ptr_eq(c, &workspace));
        workspace
            .version_on_close
            .store(is_chosen, Ordering::SeqCst);
    }
}

/// An image in a page, by its absolute path as the editor shows it, for the `kioku-file:` protocol and the
/// bridge's `/file/`. Only files inside a workspace opened in this run, and only media, see `files::read_media`.
pub fn media_file(file: &str) -> Result<(Vec<u8>, &'static str), String> {
    let opened: Vec<String> = all()
        .iter()
        .filter_map(|w| w.opened_as.lock().ok().and_then(|o| o.clone()))
        .collect();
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
#[tauri::command]
#[specta::specta]
pub fn launch_workspace() -> Result<Option<String>, KiokuError> {
    let from_args = std::env::args().skip(1).find(|a| !a.starts_with('-'));
    return Ok(from_args.or_else(|| std::env::var("KIOKU_WORKSPACE").ok()));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::changes::commands::changes;
    use crate::modules::history::commands::make_version;
    use crate::modules::testing::*;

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
        // Used, as by `kioku mcp`, but not opened
        get(other.path());
        let unopened = format!("{}/photo.png", other.path().to_string_lossy());
        assert!(media_file(&unopened).is_err());
    }

    #[test]
    fn one_entry_per_folder_however_its_path_is_written() {
        let (dir, root) = workspace();
        let linked = std::env::temp_dir().join(format!("kioku-link-{}", std::process::id()));
        let _ = fs::remove_file(&linked);
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.path(), &linked).unwrap();
        let a = get(Path::new(&root));
        let b = get(&dir.path().join("."));
        assert!(Arc::ptr_eq(&a, &b));
        #[cfg(unix)]
        assert!(Arc::ptr_eq(&a, &get(&linked)));
        let _ = fs::remove_file(&linked);
    }

    /// A repository with one version of `Top.md`, outside any workspace's records
    fn repository() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().canonicalize().unwrap().join("repo");
        fs::create_dir_all(&repo).unwrap();
        let git = |args: &[&str]| git::run_ok(&repo, args).unwrap();
        git(&["init", "-q", "-b", "main"]);
        fs::write(repo.join("Top.md"), "top\n").unwrap();
        fs::write(repo.join(".gitignore"), "Ignored/\n").unwrap();
        git(&["add", "-A"]);
        git(&[
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@localhost",
            "commit",
            "-q",
            "-m",
            "Start",
        ]);
        return (dir, repo);
    }

    fn text(root: &Path) -> String {
        return root.to_string_lossy().to_string();
    }

    #[test]
    fn a_workspace_at_the_top_keeps_its_records_in_its_git_dir() {
        let (_dir, root) = workspace();
        let root = Path::new(&root).canonicalize().unwrap();
        assert_eq!(local_dir(&root), root.join(".git/kioku/root"));
        assert!(local_dir(&root).join("trusted.json").is_file());
        assert!(local_dir(&root).join("records.lock").is_file());
    }

    #[test]
    fn a_worktree_keeps_its_own_records() {
        let (dir, repo) = repository();
        let tree = dir.path().canonicalize().unwrap().join("trip");
        git::run_ok(
            &repo,
            &["worktree", "add", "-q", "-b", "trip", &text(&tree)],
        )
        .unwrap();
        open(text(&repo)).unwrap();
        open(text(&tree)).unwrap();
        assert_eq!(
            local_dir(&tree),
            repo.join(".git/worktrees/trip/kioku/root")
        );
        assert_eq!(local_dir(&repo), repo.join(".git/kioku/root"));

        write_text(text(&tree), "Trip.md".into(), "Packing\n".into()).unwrap();
        // An edit is the person's in its own worktree, and nothing in the other
        let change = changes(text(&tree)).unwrap();
        assert_eq!(change.len(), 1);
        assert_eq!(change[0].change.origin, files::trust::Origin::You);
        assert!(changes(text(&repo)).unwrap().is_empty());

        make_version(text(&tree), Some("Packed".into())).unwrap();
        let log = git::run_ok(&repo, &["log", "-1", "--format=%s", "trip"]).unwrap();
        assert_eq!(log.trim(), "Packed");
        assert!(changes(text(&tree)).unwrap().is_empty());
    }

    #[test]
    fn a_folder_inside_a_repository_is_part_of_it() {
        let (_dir, repo) = repository();
        let notes = repo.join("Notes");
        let info = open(text(&notes)).unwrap();
        assert!(!info.is_new);
        assert!(!notes.join(".git").exists());
        let records = local_dir(&notes);
        assert_eq!(records.parent().unwrap(), repo.join(".git/kioku"));
        assert!(records
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("Notes-"));
        assert_eq!(get(&notes).prefix(), "Notes/");

        let plan = "One\n\nTwo\n\nThree\n\nFour\n";
        write_text(text(&notes), "Plan.md".into(), plan.into()).unwrap();
        // Files outside the workspace are someone else's
        fs::write(repo.join("Other.md"), "other\n").unwrap();
        let paths: Vec<String> = changes(text(&notes))
            .unwrap()
            .into_iter()
            .map(|c| c.change.path)
            .collect();
        assert_eq!(paths, vec!["Plan.md".to_string()]);

        make_version(text(&notes), Some("Plan".into())).unwrap();
        let tree = git::run_ok(&repo, &["ls-tree", "-r", "--name-only", "HEAD"]).unwrap();
        assert_eq!(tree, ".gitignore\nNotes/Plan.md\nTop.md\n");
        assert!(changes(text(&notes)).unwrap().is_empty());

        // A file both changed splits into the person's version and the agent's, saved at its place
        let before = files::commands::read_text(text(&notes), "Plan.md".into()).unwrap();
        let typed = before.replace("One\n", "One typed\n");
        files::commands::save_page(text(&notes), "Plan.md".into(), typed, Some(before)).unwrap();
        let typed = files::commands::read_text(text(&notes), "Plan.md".into()).unwrap();
        agent_writes(
            &notes,
            "s1",
            "Plan.md",
            &typed.replace("Four\n", "Four by agent\n"),
        );
        assert_eq!(make_version(text(&notes), None).unwrap(), 2);
        let at = |rev: &str| git::read_blob(&notes, &format!("{rev}:Plan.md")).unwrap();
        assert_eq!(
            at("HEAD~1").as_deref(),
            Some("One typed\n\nTwo\n\nThree\n\nFour\n")
        );
        assert_eq!(
            at("HEAD").as_deref(),
            Some("One typed\n\nTwo\n\nThree\n\nFour by agent\n")
        );
        assert!(changes(text(&notes)).unwrap().is_empty());

        let history: Vec<(String, Vec<String>)> = git::log(&notes, None, 10)
            .unwrap()
            .into_iter()
            .map(|v| (v.message, v.files.into_iter().map(|f| f.path).collect()))
            .collect();
        // Only versions of the workspace, with its paths
        assert_eq!(history.len(), 3);
        assert!(history.iter().all(|(_, files)| files == &["Plan.md"]));
        assert_eq!(history[2].0, "Plan");
        assert_eq!(git::head_blob_ids(&notes).unwrap().len(), 1);
    }

    #[test]
    fn a_folder_its_repository_ignores_gets_its_own() {
        let (_dir, repo) = repository();
        let ignored = repo.join("Ignored");
        assert!(open(text(&ignored)).unwrap().is_new);
        assert!(ignored.join(".git").is_dir());
        assert_eq!(local_dir(&ignored), ignored.join(".git/kioku/root"));
    }

    fn fs_write(dir: &Path, name: &str) {
        std::fs::write(dir.join(name), b"png").unwrap();
    }
}
