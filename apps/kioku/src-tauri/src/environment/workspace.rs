//! The workspaces this run uses, by root, with the state modules keep for each, where Kioku keeps its local records
//! of each, and the lock every change of a workspace's files runs under.
//!
//! The registry holds one `Workspace` per folder, keyed by its canonical path, made on first use: by the app's
//! commands, `kioku mcp` or a test. Modules keep their own state for a workspace in it with `Workspace::state`, such
//! as the index's connection or the parsed schemas, so the state's type stays private to its module. Opening a
//! folder as a workspace is `modules::workspace`, which marks it as opened (`opened`): the window's commands take
//! only such a folder as their root (`root`), so a script in the window can't name any folder on disk.

use crate::common::KiokuError;
use crate::environment::git;
use std::any::{Any, TypeId};
use std::collections::HashMap;
use std::fs;
use std::os::unix::fs::FileExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

pub struct Workspace {
    /// Canonical, the registry's key
    pub root: PathBuf,
    /// Where it sits in git, found on first use, `None` until then or while it is in no repository
    place: Mutex<Option<git::Place>>,
    /// The path it was opened under in this run, `None` until it is
    opened_as: Mutex<Option<String>>,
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
    ///
    /// Fails when git doesn't tell where the workspace sits, such as under load. A guess would put a second
    /// `records.lock` and second records beside the real ones, so the app and `kioku mcp` would stop waiting for
    /// each other.
    pub fn local_dir(&self) -> Result<PathBuf, String> {
        return Ok(match self.place()? {
            Some(place) => place.git_dir.join("kioku").join(local_name(&place.prefix)),
            None => self.root.join(".git").join("kioku").join(local_name("")),
        });
    }

    /// The checkout's own git folder, `None` while the workspace is in no repository
    pub fn git_dir(&self) -> Result<Option<PathBuf>, String> {
        return Ok(self.place()?.map(|p| p.git_dir));
    }

    /// The path from the checkout's top to the workspace, ending in `/`, empty at the top. Git writes some paths
    /// from the top, and this is what they start with.
    pub fn prefix(&self) -> Result<String, String> {
        return Ok(self.place()?.map(|p| p.prefix).unwrap_or_default());
    }

    fn place(&self) -> Result<Option<git::Place>, String> {
        let mut place = self.place.lock().unwrap_or_else(|e| e.into_inner());
        if place.is_none() {
            // Not kept while the folder is in no repository, so it is found again after `git init`
            *place = git::place(&self.root)?;
        }
        return Ok(place.clone());
    }

    /// The path the window opened it under in this run, which the editor's file paths start with, `None` until it
    /// is opened
    pub fn opened_as(&self) -> Option<String> {
        return self
            .opened_as
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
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
            place: Mutex::new(None),
            opened_as: Mutex::new(None),
            state: Mutex::new(HashMap::new()),
        });
    });
    return workspace.clone();
}

/// The folder of Kioku's own records of the workspace at `root`, see `Workspace::local_dir`
pub fn local_dir(root: &Path) -> Result<PathBuf, String> {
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
/// and the records of who changed them. The app's commands and `kioku mcp` are separate processes and take it alike,
/// so a write never lands between another's check of a file and its write. It is a file lock, so it also orders
/// threads of one process. Not reentrant: `work` must not call a function that takes it, and one that does fails at
/// once rather than wait for itself forever.
///
/// The holder writes its process id and command into the file while it holds it. A caller waits `LOCK_DEADLINE` for
/// the lock and then fails naming the holder, so a stuck process, such as a git waiting on macOS's folder-access
/// prompt, never leaves every other save waiting with no answer.
pub fn locked<T, E: From<String>>(
    root: &Path,
    work: impl FnOnce() -> Result<T, E>,
) -> Result<T, E> {
    return locked_within(root, LOCK_DEADLINE, work);
}

/// How long `locked` waits for another holder of the lock: past any op that works as it should, such as a big version
/// or an import moving its files, which a save waits for rather than fails, and short enough that a stuck one answers
pub const LOCK_DEADLINE: Duration = Duration::from_secs(60);

fn locked_within<T, E: From<String>>(
    root: &Path,
    deadline: Duration,
    work: impl FnOnce() -> Result<T, E>,
) -> Result<T, E> {
    let dir = local_dir(root).map_err(E::from)?;
    if HELD.with_borrow(|held| held.contains(&dir)) {
        return Err(E::from(
            "The workspace's lock was taken again by the work that holds it".to_string(),
        ));
    }
    fs::create_dir_all(&dir).map_err(|e| E::from(e.to_string()))?;
    let path = dir.join("records.lock");
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(&path)
        .map_err(|e| E::from(e.to_string()))?;
    take(&file, &path, deadline).map_err(E::from)?;
    // Who holds it, for a caller that gives up waiting; a holder that can't say still holds the lock
    let _ = file.set_len(0);
    let _ = file.write_all_at(holder().as_bytes(), 0);
    let held = Held::new(dir);
    let result = work();
    drop(held);
    let _ = file.set_len(0);
    let _ = file.unlock();
    return result;
}

/// Takes the lock on `file`, trying again with a growing pause until `deadline` has passed
fn take(file: &fs::File, path: &Path, deadline: Duration) -> Result<(), String> {
    let started = Instant::now();
    let mut pause = Duration::from_millis(2);
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(()),
            Err(fs::TryLockError::WouldBlock) => {}
            Err(fs::TryLockError::Error(e)) => return Err(e.to_string()),
        }
        if started.elapsed() >= deadline {
            let holder = fs::read_to_string(path).unwrap_or_default();
            return Err(busy(&holder, deadline));
        }
        std::thread::sleep(pause);
        // Short, so a save waits little past the moment the lock is let go
        pause = (pause * 2).min(Duration::from_millis(20));
    }
}

/// What the holder writes into `records.lock`: its process id, then its command
fn holder() -> String {
    let mut args = std::env::args();
    let program = args
        .next()
        .map(|program| {
            return Path::new(&program)
                .file_name()
                .map(|name| name.to_string_lossy().to_string())
                .unwrap_or(program);
        })
        .unwrap_or_else(|| "kioku".to_string());
    let command: Vec<String> = std::iter::once(program).chain(args).collect();
    return format!("{}\n{}\n", std::process::id(), command.join(" "));
}

/// The refusal of a caller that waited `deadline` for the lock, naming the holder by what it wrote, `holder`
fn busy(holder: &str, deadline: Duration) -> String {
    let mut lines = holder.lines();
    let named = match (lines.next(), lines.next()) {
        (Some(pid), Some(command)) if !pid.is_empty() => {
            format!("process {pid}, `{command}`")
        }
        _ => "a process that doesn't say which".to_string(),
    };
    return format!(
        "The workspace is busy: another change has held it for more than {} seconds ({named}). Nothing was \
         changed. Try again once it ends, or quit that process if it hangs.",
        deadline.as_secs()
    );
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
/// meanwhile, see `environment::keep`
pub fn holds_lock(root: &Path) -> bool {
    // Taking the lock found the folder, so a workspace whose folder git doesn't tell holds none
    let Ok(dir) = local_dir(root) else {
        return false;
    };
    return HELD.with_borrow(|held| held.contains(&dir));
}

/// The root a command names as `path`: a folder opened as a workspace in this run, see `opened`
pub fn root(path: &str) -> Result<PathBuf, KiokuError> {
    let root = folder(path)?;
    if get(&root).opened_as().is_none() {
        return Err(KiokuError::invalid(format!(
            "{path} isn't a workspace Kioku opened"
        )));
    }
    return Ok(root);
}

/// `path` as a folder there is
pub fn folder(path: &str) -> Result<PathBuf, KiokuError> {
    let folder = PathBuf::from(path);
    if !folder.is_dir() {
        return Err(KiokuError::not_found(format!("{path} isn't a folder")));
    }
    return Ok(folder);
}

/// Marks the workspace at `root` as opened under `path`, so commands take it as their root and its media is served
pub fn opened(root: &Path, path: &str) {
    let workspace = get(root);
    let mut opened_as = workspace
        .opened_as
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    *opened_as = Some(path.trim_end_matches('/').to_string());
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::changes::commands::changes;
    use crate::modules::files;
    use crate::modules::history;
    use crate::modules::history::commands::make_version;
    use crate::modules::testing::*;
    use crate::modules::workspace::{open, WorkspaceStart};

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
    fn taking_the_lock_inside_itself_fails_instead_of_waiting_forever() {
        let (_dir, root) = workspace();
        let root = Path::new(&root);

        let inner = locked(root, || {
            return Ok::<_, String>(locked(root, || Ok::<_, String>(())));
        });

        assert!(inner.unwrap().is_err());
        assert!(locked(root, || Ok::<_, String>(())).is_ok());
    }

    #[test]
    fn a_held_lock_fails_a_waiting_caller_in_time_naming_its_holder() {
        let (_dir, root) = workspace();
        let root = PathBuf::from(root);
        let (taken, is_taken) = std::sync::mpsc::channel();
        let (release, released) = std::sync::mpsc::channel::<()>();
        let holding = {
            let root = root.clone();
            std::thread::spawn(move || {
                return locked(&root, || {
                    taken.send(()).unwrap();
                    released.recv().unwrap();
                    return Ok::<_, String>(());
                });
            })
        };
        is_taken.recv().unwrap();
        let started = Instant::now();

        let refused = locked_within(&root, Duration::from_millis(200), || Ok::<_, String>(()));

        let message = refused.unwrap_err();
        assert!(started.elapsed() < Duration::from_secs(5));
        assert!(message.starts_with("The workspace is busy"), "{message}");
        assert!(
            message.contains(&format!("process {}, `", std::process::id())),
            "{message}"
        );
        release.send(()).unwrap();
        holding.join().unwrap().unwrap();
        // Once let go, it is taken at once, and names no holder meanwhile
        let lock = local_dir(&root).unwrap().join("records.lock");
        assert_eq!(fs::read_to_string(&lock).unwrap(), "");
        assert!(locked_within(&root, Duration::ZERO, || Ok::<_, String>(())).is_ok());
    }

    #[test]
    fn a_workspace_at_the_top_keeps_its_records_in_its_git_dir() {
        let (_dir, root) = workspace();
        let root = Path::new(&root).canonicalize().unwrap();
        let local = local_dir(&root).unwrap();
        assert_eq!(local, root.join(".git/kioku/root"));
        assert!(local.join("trusted.json").is_file());
        assert!(local.join("records.lock").is_file());
    }

    #[test]
    fn a_git_that_does_not_tell_where_the_workspace_is_refuses_the_write() {
        let (_dir, repo) = repository();
        let notes = repo.join("Notes");
        fs::create_dir_all(&notes).unwrap();
        super::opened(&notes, &text(&notes));
        let failing = git::faults::fail(&["rev-parse", "--absolute-git-dir"]);

        let refused = write_text(text(&notes), "Plan.md".into(), "Plan\n".into());

        assert!(refused.is_err());
        assert!(!notes.join(".git").exists());
        assert!(!notes.join("Plan.md").exists());
        // Once git answers, the records are the repository's
        drop(failing);
        write_text(text(&notes), "Plan.md".into(), "Plan\n".into()).unwrap();
        assert!(!notes.join(".git").exists());
        assert!(local_dir(&notes)
            .unwrap()
            .starts_with(repo.join(".git/kioku")));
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
        open(text(&repo), WorkspaceStart::Sample).unwrap();
        open(text(&tree), WorkspaceStart::Sample).unwrap();
        assert_eq!(
            local_dir(&tree).unwrap(),
            repo.join(".git/worktrees/trip/kioku/root")
        );
        assert_eq!(local_dir(&repo).unwrap(), repo.join(".git/kioku/root"));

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
        let info = open(text(&notes), WorkspaceStart::Sample).unwrap();
        assert!(!info.is_new);
        assert!(!notes.join(".git").exists());
        let records = local_dir(&notes).unwrap();
        assert_eq!(records.parent().unwrap(), repo.join(".git/kioku"));
        assert!(records
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("Notes-"));
        assert_eq!(get(&notes).prefix().unwrap(), "Notes/");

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
        crate::modules::pages::commands::save_page(
            text(&notes),
            "Plan.md".into(),
            typed,
            Some(before),
        )
        .unwrap();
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

        let history: Vec<(String, Vec<String>)> = history::git::log(&notes, None, None, 10)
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
    fn a_version_leaves_what_the_person_staged_and_runs_no_hook() {
        let (dir, repo) = repository();
        let git = |args: &[&str]| git::run_ok(&repo, args).unwrap();
        // Part of a file staged, as `git add -p` does
        fs::write(repo.join("Top.md"), "top\nstaged\n").unwrap();
        git(&["add", "Top.md"]);
        fs::write(repo.join("Top.md"), "top\nstaged\nnot staged\n").unwrap();
        // A hook that would rewrite the page and refuse every commit
        let hooks = dir.path().join("hooks");
        fs::create_dir_all(&hooks).unwrap();
        let hook = hooks.join("pre-commit");
        fs::write(&hook, "#!/bin/sh\necho Rewritten > Notes/Plan.md\nexit 1\n").unwrap();
        fs::set_permissions(&hook, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        git(&["config", "core.hooksPath", &text(&hooks)]);
        let notes = repo.join("Notes");
        open(text(&notes), WorkspaceStart::Sample).unwrap();
        write_text(text(&notes), "Plan.md".into(), "Plan\n".into()).unwrap();

        make_version(text(&notes), Some("Plan".into())).unwrap();

        assert_eq!(git(&["diff", "--cached", "--name-only"]), "Top.md\n");
        assert_eq!(git(&["show", ":Top.md"]), "top\nstaged\n");
        assert_eq!(git(&["show", "HEAD:Top.md"]), "top\n");
        assert_eq!(git(&["show", "HEAD:Notes/Plan.md"]), "Plan\n");
        assert_eq!(fs::read_to_string(notes.join("Plan.md")).unwrap(), "Plan\n");
        assert!(changes(text(&notes)).unwrap().is_empty());
    }

    #[test]
    fn a_folder_its_repository_ignores_gets_its_own() {
        let (_dir, repo) = repository();
        let ignored = repo.join("Ignored");
        assert!(open(text(&ignored), WorkspaceStart::Sample).unwrap().is_new);
        assert!(ignored.join(".git").is_dir());
        assert_eq!(
            local_dir(&ignored).unwrap(),
            ignored.join(".git/kioku/root")
        );
    }
}
