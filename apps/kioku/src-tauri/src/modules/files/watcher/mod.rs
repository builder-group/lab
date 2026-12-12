//! Follows a workspace the window opened for changes on disk, so the window and the index see agents' writes through
//! `kioku mcp`, other editors and git within a fraction of a second, and do no work while nothing changes.
//!
//! - **One watcher per workspace**, started by `workspace::open` when events have somewhere to go: FSEvents on macOS
//!   through `notify`, over the workspace's folder and the git paths that say a version or branch moved: `HEAD` of
//!   the checkout's git folder, and `refs/` and `packed-refs` of the repository's common one. Hidden files and the
//!   rest of git's folder, Kioku's local records among them, are left out.
//! - **One notice per burst.** Changes are batched until 100 ms pass without one, or at most 300 ms, see `batcher`.
//! - **The app's own writes are known.** `pages::apply` records each file it wrote by its git blob id, worked out in
//!   this process, and the watcher reports a file only when it is no longer what was last written or seen. So the
//!   window hears of its own writes once, from `apply`, and of a touch that changed nothing not at all.
//! - **Events.** Files that moved on go out as `FilesChanged` with `external: true`, and a moved `HEAD` or ref as
//!   `VersionsChanged`. Every file named also goes to the index (`files::fresh`), the app's own writes included.
//! - **Keeping up.** FSEvents is one system service for every app, and on a busy Mac it can deliver seconds late,
//!   in bursts, or stop delivering to a stream, without saying so. So while someone may be watching, every 2
//!   seconds the watcher writes a probe file of its own in the temp folder, on the same stream: events come about
//!   in order, so the probe's event coming back means the changes made a little before it came too. While a probe
//!   is overdue, the watcher finds changes by their stamps instead, see `keeping_up` and `stamps`, until
//!   FSEvents catches up. Someone may be watching while the window is active, for a minute after an outside change
//!   or a change of Kioku's records, which an agent's write through `kioku mcp` makes, and while a probe is out,
//!   see `keeping_up::Attention`.
//! - **Losing track.** When FSEvents dropped events, the index checks every stamp once, and `FilesChanged` names
//!   `""`, the whole workspace. A watcher that fails to start leaves the index on its stamps, and the window polls.
//!   The watcher ends when the workspace's folder is gone, or when the app's window opens another workspace, see
//!   `stop_following`.

mod batcher;
mod keeping_up;
mod stamps;

use batcher::{Batch, Batcher};
use keeping_up::{Attention, KeepingUp, Probe};
use stamps::{changed_since, is_since, Listing};

use crate::environment::events;
use crate::environment::log;
use crate::environment::workspace::{self, Workspace};
use crate::modules::files;
use crate::modules::files::fresh;
use crate::modules::files::FilesChanged;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher as _};
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

/// A burst ends after this long without a change
const QUIET: Duration = Duration::from_millis(100);
/// A burst that goes on is reported at least this often
const LONGEST: Duration = Duration::from_millis(300);
/// How long a burst waits at most for the app's own writes in progress, see `writing`
const LONGEST_HOLD: Duration = Duration::from_secs(2);
/// Larger files aren't hashed and always count as moved on
const HASH_LIMIT: u64 = 64 * 1024 * 1024;
/// Whether the app's window is the active one, see `window_active`; the dev bridge's window counts as active
static IS_WINDOW_ACTIVE: AtomicBool = AtomicBool::new(true);

/// A version or branch moved: a commit, a checkout, a pull or a fetch, by the app or outside it
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct VersionsChanged {
    pub root: String,
}

/// Something changed under `.kioku/apps/`, the workspace's apps, which the window lists again
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct AppsChanged {
    /// The workspace as the window opened it
    pub root: String,
}

/// What a burst of changes tells, for `start_with`'s sink
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Notice {
    /// Workspace-relative files and folders that are no longer what the app last wrote or saw, `""` for the whole
    /// workspace when the watcher lost track
    Files(Vec<String>),
    Versions,
    /// A file under `.kioku/apps/`
    Apps,
}

// Kept in the workspace's entry of the registry
#[derive(Default)]
struct Watch {
    running: Mutex<Option<RecommendedWatcher>>,
    /// Moves on with each start and stop, so a following thread of a watcher that stopped ends
    generation: AtomicUsize,
    /// `apply` calls in progress, whose writes are recorded once they are done, see `writing`
    writing: AtomicUsize,
    /// What each file was when the app last wrote it or the watcher last reported it, by workspace-relative path
    known: Mutex<HashMap<String, Seen>>,
    /// Tests stand in for a stalled FSEvents with a watcher that hears nothing
    #[cfg(test)]
    is_deaf: std::sync::atomic::AtomicBool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Seen {
    Missing,
    Folder,
    /// A file by its git blob id
    File(String),
}

/// Starts following `root` with events for the window, unless it is followed already. Answers whether it is.
pub fn start(root: &Path) -> bool {
    // As the window opened it, which its events name
    let shown_as = root.to_string_lossy().trim_end_matches('/').to_string();
    return start_with(root, move |notice| match notice {
        Notice::Files(paths) => events::emit(&FilesChanged {
            root: shown_as.clone(),
            paths,
            agent: None,
            external: true,
        }),
        Notice::Versions => events::emit(&VersionsChanged {
            root: shown_as.clone(),
        }),
        Notice::Apps => events::emit(&AppsChanged {
            root: shown_as.clone(),
        }),
    });
}

/// Like `start`, telling `sink` instead of the window, as tests do
fn start_with(root: &Path, sink: impl Fn(Notice) + Send + 'static) -> bool {
    let workspace = workspace::get(root);
    let watch = workspace.state::<Watch>();
    let mut running = watch.running.lock().unwrap_or_else(|e| e.into_inner());
    if running.is_some() {
        return true;
    }
    let places = Places::of(&workspace);
    // Before the watcher starts, so the index checks every stamp once for what changed until then, and the stamps
    // looked at while FSEvents is behind start here
    fresh::watch_started(&workspace.root);
    let started = SystemTime::now();
    // Without a folder for the probe, the watcher trusts FSEvents to keep up
    let probe = tempfile::Builder::new()
        .prefix("kioku-watch-")
        .tempdir()
        .inspect_err(|error| log::note(format_args!("Can't make the watcher's probe: {error}")))
        .ok()
        .and_then(Probe::new);
    let (sender, receiver) = channel();
    let watcher = notify::recommended_watcher(sender).and_then(|mut watcher| {
        // One stream for all of them
        let mut paths = watcher.paths_mut();
        for (path, mode) in places.watched() {
            paths.add(&path, mode)?;
        }
        if let Some(probe) = &probe {
            paths.add(&probe.folder, RecursiveMode::NonRecursive)?;
        }
        paths.commit()?;
        return Ok(watcher);
    });
    let watcher = match watcher {
        Ok(watcher) => watcher,
        Err(error) => {
            log::note(format_args!(
                "Can't watch {}, so changes are checked by polling: {error}",
                workspace.root.display()
            ));
            fresh::watch_stopped(&workspace.root);
            return false;
        }
    };
    *running = Some(watcher);
    let generation = watch.generation.fetch_add(1, Ordering::SeqCst) + 1;
    drop(running);
    std::thread::spawn(move || {
        follow(
            &workspace, &places, &receiver, &sink, probe, started, generation,
        )
    });
    return true;
}

/// The app's window became the active one or stopped being it. While it is, the watchers check that FSEvents keeps up,
/// since the person may be looking at what an outside change shows.
pub fn window_active(is_active: bool) {
    IS_WINDOW_ACTIVE.store(is_active, Ordering::SeqCst);
}

/// Stops following `root`, such as when the window shows another workspace; the index checks its stamps again
pub fn stop_following(root: &Path) {
    let workspace = workspace::get(root);
    let watch = workspace.state::<Watch>();
    stop(&workspace, &watch);
}

/// Whether a watcher follows `root`
pub fn is_watched(root: &Path) -> bool {
    let watch = workspace::get(root).state::<Watch>();
    return watch
        .running
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .is_some();
}

/// Marks an `apply` call in progress until the guard drops, so a burst that has its writes waits for them to be
/// recorded instead of reporting them as changed outside
pub fn writing(root: &Path) -> Writing {
    let watch = workspace::get(root).state::<Watch>();
    watch.writing.fetch_add(1, Ordering::SeqCst);
    return Writing(watch);
}

pub struct Writing(Arc<Watch>);

impl Drop for Writing {
    fn drop(&mut self) {
        self.0.writing.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Files the app just wrote, created, moved or removed, each with the bytes it wrote when it wrote them: the index
/// reads them again, and the watcher knows them as written, or else as they are now, with the folders around them,
/// so it doesn't report them. Another app's write right after the app's is reported.
pub fn wrote(root: &Path, written: &[(String, Option<&[u8]>)]) {
    let paths: Vec<String> = written.iter().map(|(path, _)| path.clone()).collect();
    fresh::changed(root, &paths);
    let watch = workspace::get(root).state::<Watch>();
    if !is_watched(root) {
        return;
    }
    let mut known = watch.known.lock().unwrap_or_else(|e| e.into_inner());
    let mut seen = BTreeSet::new();
    for (path, bytes) in written {
        if let Some(bytes) = bytes {
            seen.insert(path.clone());
            known.insert(path.clone(), Seen::File(files::blob_id(bytes)));
        }
        let mut at = path.as_str();
        loop {
            if seen.insert(at.to_string()) {
                match seen_at(root, at) {
                    Some(state) => known.insert(at.to_string(), state),
                    None => known.remove(at),
                };
            }
            match at.rsplit_once('/') {
                Some((parent, _)) => at = parent,
                None => break,
            }
        }
    }
}

fn follow(
    workspace: &Workspace,
    places: &Places,
    receiver: &Receiver<notify::Result<Event>>,
    sink: &dyn Fn(Notice),
    mut probe: Option<Probe>,
    started: SystemTime,
    generation: usize,
) {
    let watch = workspace.state::<Watch>();
    let mut batcher = Batcher::new(QUIET, LONGEST);
    let mut held_since: Option<Instant> = None;
    let mut keeping_up = KeepingUp::new(Instant::now(), started);
    let mut attention = Attention::new(places.records.as_deref());
    // The folders' entries as the last look by stamps found them, while FSEvents is behind
    let mut listed: Option<Listing> = None;
    loop {
        let deadline = [
            batcher.deadline(),
            probe.as_ref().map(|_| keeping_up.deadline()),
        ]
        .into_iter()
        .flatten()
        .min();
        let received = match deadline {
            Some(deadline) => {
                receiver.recv_timeout(deadline.saturating_duration_since(Instant::now()))
            }
            None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match received {
            Ok(Ok(_)) if !hears(&watch) => {}
            Ok(Ok(event)) if probe.as_ref().is_some_and(|probe| probe.is_named(&event)) => {
                keeping_up.caught_up(Instant::now());
                listed = None;
            }
            Ok(Ok(event)) if event.need_rescan() => batcher.lose_track(Instant::now()),
            Ok(Ok(event)) if !matches!(event.kind, EventKind::Access(_)) => {
                batcher.add(event.paths, Instant::now());
            }
            Ok(Ok(_)) | Err(RecvTimeoutError::Timeout) => {}
            Ok(Err(error)) => {
                log::note(format_args!(
                    "Watching {} failed: {error}",
                    workspace.root.display()
                ));
                batcher.lose_track(Instant::now());
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
        let now = Instant::now();
        if let Some(probe) = &mut probe {
            if now >= keeping_up.deadline() {
                // Stopped, or started again by another thread
                if watch.generation.load(Ordering::SeqCst) != generation {
                    return;
                }
                // Gone while FSEvents is behind, which would tell of it late
                if !workspace.root.is_dir() {
                    stop(workspace, &watch);
                    return;
                }
                let is_attended = attention.is_attended(
                    places.records.as_deref(),
                    now,
                    IS_WINDOW_ACTIVE.load(Ordering::SeqCst),
                );
                let step = keeping_up.step(now, SystemTime::now(), is_attended);
                if step.is_probing {
                    probe.touch();
                }
                if let Some(since) = step.look_since {
                    let is_first = listed.is_none();
                    let mut changed = changed_since(places, since, &mut listed);
                    if is_first {
                        changed.extend(known_gone(&workspace.root, &watch));
                    }
                    if !changed.is_empty() {
                        batcher.add(changed, now);
                    }
                }
            }
        }
        if !batcher.is_due(now) {
            continue;
        }
        let is_writing = watch.writing.load(Ordering::SeqCst) > 0;
        if is_writing && now - *held_since.get_or_insert(now) < LONGEST_HOLD {
            batcher.hold(now + QUIET / 2);
            continue;
        }
        held_since = None;
        let batch = batcher.take();
        if !workspace.root.is_dir() {
            stop(workspace, &watch);
            return;
        }
        if report(workspace, &watch, places, batch, started, sink) {
            attention.heard(now);
        }
    }
}

/// Whether the watcher takes FSEvents' events, which a test turns off to stand in for a stalled FSEvents
fn hears(watch: &Watch) -> bool {
    #[cfg(test)]
    return !watch.is_deaf.load(Ordering::SeqCst);
    #[cfg(not(test))]
    {
        let _ = watch;
        return true;
    }
}

fn stop(workspace: &Workspace, watch: &Watch) {
    let mut running = watch.running.lock().unwrap_or_else(|e| e.into_inner());
    if running.take().is_some() {
        fresh::watch_stopped(&workspace.root);
        watch.generation.fetch_add(1, Ordering::SeqCst);
    }
}

/// Tells `sink` what in `batch` moved on; answers whether something did
fn report(
    workspace: &Workspace,
    watch: &Watch,
    places: &Places,
    batch: Batch,
    started: SystemTime,
    sink: &dyn Fn(Notice),
) -> bool {
    let root = &workspace.root;
    let mut files = BTreeSet::new();
    let mut is_versions = false;
    let mut is_apps = false;
    for path in &batch.paths {
        match places.classify(path) {
            Some(Place::File(rel)) => {
                files.insert(rel);
            }
            Some(Place::Versions) => is_versions = true,
            Some(Place::Apps) => is_apps = true,
            None => {}
        }
    }
    let files: Vec<String> = files.into_iter().collect();
    fresh::changed(root, &files);
    let moved_on: Vec<String> = if batch.lost_track {
        fresh::rescan(root);
        watch
            .known
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
        vec![String::new()]
    } else {
        let mut known = watch.known.lock().unwrap_or_else(|e| e.into_inner());
        files
            .into_iter()
            .filter(|rel| has_moved_on(&mut known, root, rel, started))
            .collect()
    };
    let is_moved_on = !moved_on.is_empty();
    if is_moved_on {
        sink(Notice::Files(moved_on));
    }
    if is_versions {
        sink(Notice::Versions);
    }
    if is_apps {
        sink(Notice::Apps);
    }
    return is_moved_on || is_versions || is_apps;
}

/// Whether the file or folder at `rel` is no longer what the app last wrote or the watcher last reported, noting
/// what it is now. One neither wrote nor reported that hasn't changed since the watcher `started` hasn't moved on:
/// FSEvents, when behind, tells of writes from before the start late, and the index checked those by their stamps.
fn has_moved_on(
    known: &mut HashMap<String, Seen>,
    root: &Path,
    rel: &str,
    started: SystemTime,
) -> bool {
    let now = seen_at(root, rel);
    if now.is_some() && known.get(rel) == now.as_ref() {
        return false;
    }
    if let Some(state) = &now {
        if !known.contains_key(rel) && is_from_before(root, rel, started) {
            known.insert(rel.to_string(), state.clone());
            return false;
        }
    }
    if !matches!(now, Some(Seen::File(_))) {
        // A folder that went or came: the files below it aren't reported one by one, so what was known of them is
        // stale
        let below = format!("{rel}/");
        known.retain(|path, _| !path.starts_with(&below));
    }
    match now {
        Some(state) => known.insert(rel.to_string(), state),
        None => known.remove(rel),
    };
    return true;
}

/// What is at `rel` now; `None` when that can't be told, such as a file too large to hash
fn seen_at(root: &Path, rel: &str) -> Option<Seen> {
    // Not through a link, which Kioku never follows
    let Ok(path) = files::resolve(root, rel) else {
        return Some(Seen::Missing);
    };
    let Ok(meta) = fs::symlink_metadata(&path) else {
        return Some(Seen::Missing);
    };
    if meta.is_dir() {
        return Some(Seen::Folder);
    }
    if !meta.is_file() || meta.len() > HASH_LIMIT {
        return None;
    }
    return fs::read(&path)
        .ok()
        .map(|bytes| Seen::File(files::blob_id(&bytes)));
}

// MARK: - Places

/// The folders a watcher follows and how a changed path reads
struct Places {
    root: PathBuf,
    /// `HEAD` of the checkout's git folder
    head: Option<PathBuf>,
    /// The repository's common git folder, which holds `refs/` and `packed-refs`
    common: Option<PathBuf>,
    /// The folder of Kioku's records of the workspace, whose stamp moves when one is written, see `Attention`
    records: Option<PathBuf>,
}

enum Place {
    /// A file or folder of the workspace, workspace-relative
    File(String),
    /// A ref or `HEAD`
    Versions,
    /// A file or folder under `.kioku/apps/`, hidden from the workspace's files but the workspace's apps
    Apps,
}

impl Places {
    fn of(workspace: &Workspace) -> Places {
        let root = workspace.root.clone();
        // Without a git folder found, such as when git doesn't answer, no ref counts as a version
        let git_dir = workspace
            .git_dir()
            .ok()
            .flatten()
            .and_then(|dir| dir.canonicalize().ok());
        let common = git_dir.as_ref().map(|dir| {
            // A linked worktree's git folder names the common one in `commondir`
            let named = fs::read_to_string(dir.join("commondir")).ok();
            return named
                .and_then(|named| dir.join(named.trim()).canonicalize().ok())
                .unwrap_or_else(|| dir.clone());
        });
        return Places {
            root,
            head: git_dir.map(|dir| dir.join("HEAD")),
            common,
            records: workspace.local_dir().ok(),
        };
    }

    /// The workspace's folder, and the git folders outside it
    fn watched(&self) -> Vec<(PathBuf, RecursiveMode)> {
        let mut watched = vec![(self.root.clone(), RecursiveMode::Recursive)];
        let outside = |path: &Path| !path.starts_with(&self.root);
        if let Some(head) = &self.head {
            if let Some(dir) = head.parent().filter(|dir| outside(dir)) {
                watched.push((dir.to_path_buf(), RecursiveMode::NonRecursive));
            }
        }
        if let Some(common) = self.common.as_ref().filter(|dir| outside(dir)) {
            if self.head.as_ref().and_then(|h| h.parent()) != Some(common.as_path()) {
                watched.push((common.clone(), RecursiveMode::NonRecursive));
            }
            watched.push((common.join("refs"), RecursiveMode::Recursive));
        }
        return watched;
    }

    fn classify(&self, path: &Path) -> Option<Place> {
        let is_head = self.head.as_deref() == Some(path);
        let is_ref = self.common.as_ref().is_some_and(|common| {
            let refs = common.join("refs");
            // Kioku's own refs keep its records' blobs and move with every save, see `environment::keep`, and a
            // `.lock` is a ref while git writes it
            let is_kept = path.starts_with(refs.join("kioku"))
                || path
                    .extension()
                    .is_some_and(|extension| extension == "lock");
            return path == common.join("packed-refs") || (path.starts_with(&refs) && !is_kept);
        });
        if is_head || is_ref {
            return Some(Place::Versions);
        }
        if !path.starts_with(&self.root) {
            return None;
        }
        let rel = files::relative(&self.root, path);
        if files::is_app_path(&rel) {
            return Some(Place::Apps);
        }
        let is_hidden = files::is_hidden_path(&rel);
        if rel.is_empty() || is_hidden {
            return None;
        }
        return Some(Place::File(rel));
    }
}

// MARK: - Keeping up

/// Files and folders the app wrote or the watcher reported that are gone now, for the first look by stamps, which has
/// no earlier list of entries to tell what went
fn known_gone(root: &Path, watch: &Watch) -> Vec<PathBuf> {
    let known = watch.known.lock().unwrap_or_else(|e| e.into_inner());
    return known
        .iter()
        .filter(|(_, seen)| **seen != Seen::Missing)
        .map(|(rel, _)| root.join(rel))
        .filter(|path| fs::symlink_metadata(path).is_err())
        .collect();
}

/// Whether the entry at `rel` was last changed before `started`, by its change time
fn is_from_before(root: &Path, rel: &str, started: SystemTime) -> bool {
    return files::resolve(root, rel)
        .ok()
        .and_then(|path| fs::symlink_metadata(path).ok())
        .is_some_and(|meta| !is_since(&meta, started));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::environment::git;
    use crate::modules::files::commands::read_text;
    use crate::modules::index;
    use crate::modules::testing::*;
    use std::sync::mpsc::Receiver;

    fn ms(n: u64) -> Duration {
        return Duration::from_millis(n);
    }

    #[test]
    fn leaves_out_what_changed_before_the_start_and_wasnt_known() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("reading-list")).unwrap();
        fs::write(dir.path().join("reading-list/piranesi.md"), "Before").unwrap();
        std::thread::sleep(ms(10));
        let started = SystemTime::now();
        let mut known = HashMap::new();

        // FSEvents telling late of the workspace as it was copied in
        assert!(!has_moved_on(
            &mut known,
            dir.path(),
            "reading-list",
            started
        ));
        assert!(!has_moved_on(
            &mut known,
            dir.path(),
            "reading-list/piranesi.md",
            started
        ));

        // Written once the watcher followed
        fs::write(dir.path().join("reading-list/piranesi.md"), "After").unwrap();
        fs::write(dir.path().join("new.md"), "New").unwrap();
        assert!(has_moved_on(
            &mut known,
            dir.path(),
            "reading-list/piranesi.md",
            started
        ));
        assert!(has_moved_on(&mut known, dir.path(), "new.md", started));
    }

    /// The watcher on real FSEvents, which a busy Mac delivers late, so a notice may come from the look by stamps.
    /// `pnpm check` runs these in a process of their own, one at a time:
    /// `cargo test -p kioku --lib watcher::tests::watching -- --test-threads=1`
    mod watching {
        use super::*;

        /// A watched workspace and what its watcher tells
        fn watched() -> (tempfile::TempDir, String, Receiver<Notice>) {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path().to_string_lossy().to_string();
            opened(dir.path());
            let (sender, receiver) = channel();
            assert!(start_with(Path::new(&root), move |notice| {
                let _ = sender.send(notice);
            }));
            // Written once the watcher follows, so they are the app's own writes, which FSEvents may still report late
            seed(&root);
            // FSEvents starts delivering a moment after the stream is set up, so a probe is written until a notice names
            // it, then taken away again with what it caused
            let probe = dir.path().join("Probe.md");
            let is_seen = || {
                fs::write(&probe, "Probe\n").unwrap();
                let seen = receiver
                    .recv_timeout(ms(250))
                    .ok()
                    .into_iter()
                    .collect::<Vec<_>>();
                return files_in(&seen).contains(&"Probe.md".to_string());
            };
            assert!((0..40).any(|_| is_seen()), "the watcher never saw a write");
            // Its removal is told of too, however late FSEvents is
            fs::remove_file(&probe).unwrap();
            until_named(&receiver, &["Probe.md"]);
            return (dir, root, receiver);
        }

        /// Notices until none came for a while, for a change that should make none
        fn quiet(receiver: &Receiver<Notice>) -> Vec<Notice> {
            let mut all = Vec::new();
            while let Ok(notice) = receiver.recv_timeout(ms(1500)) {
                all.push(notice);
            }
            return all;
        }

        /// Notices until they named every one of `files`, see `until`
        fn until_named(receiver: &Receiver<Notice>, files: &[&str]) -> Vec<Notice> {
            return until(receiver, |all| {
                files
                    .iter()
                    .all(|file| files_in(all).contains(&file.to_string()))
            });
        }

        /// Notices until `is_done` holds of them, or a long while passed, then until none came for a while: FSEvents on a
        /// busy machine delivers seconds late, and one change in more than one burst
        fn until(receiver: &Receiver<Notice>, is_done: impl Fn(&[Notice]) -> bool) -> Vec<Notice> {
            let deadline = Instant::now() + ms(30_000);
            let mut all = Vec::new();
            while !is_done(&all) {
                match receiver.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                    Ok(notice) => all.push(notice),
                    Err(_) => break,
                }
            }
            all.extend(quiet(receiver));
            return all;
        }

        /// The files `notices` name, each once, in order
        fn files_named(notices: &[Notice]) -> Vec<String> {
            let mut files = files_in(notices);
            files.sort();
            files.dedup();
            return files;
        }

        /// Notices for a while longer than looks by stamps take, for a change that should make none while FSEvents is
        /// behind
        fn quiet_while_behind(receiver: &Receiver<Notice>) -> Vec<Notice> {
            let deadline = Instant::now() + keeping_up::PROBE_EVERY * 2 + ms(500);
            let mut all = Vec::new();
            while let Ok(notice) =
                receiver.recv_timeout(deadline.saturating_duration_since(Instant::now()))
            {
                all.push(notice);
            }
            return all;
        }

        fn files_in(notices: &[Notice]) -> Vec<String> {
            return notices
                .iter()
                .flat_map(|n| match n {
                    Notice::Files(paths) => paths.clone(),
                    Notice::Versions | Notice::Apps => vec![],
                })
                .collect();
        }

        #[test]
        fn reports_changes_outside_and_not_the_apps_own_writes() {
            let (dir, root, receiver) = watched();
            let before = read_text(root.clone(), "Journal.md".into()).unwrap();
            write_text(root.clone(), "Journal.md".into(), format!("{before}Mine\n")).unwrap();
            write_text(root.clone(), "New/Mine.md".into(), "Mine\n".into()).unwrap();
            // Nor a version moved by the refs that keep the records' blobs
            assert_eq!(quiet(&receiver), Vec::<Notice>::new());

            fs::write(dir.path().join("Outside.md"), "Theirs\n").unwrap();
            fs::write(dir.path().join(".hidden"), "x").unwrap();
            let journal = dir.path().join("Journal.md");
            let text = fs::read_to_string(&journal).unwrap();
            fs::write(&journal, format!("{text}Theirs\n")).unwrap();
            // One burst or more, as FSEvents delivers it; batching is `Batcher`'s, with its own tests
            let seen = until_named(&receiver, &["Journal.md", "Outside.md"]);
            assert_eq!(files_named(&seen), vec!["Journal.md", "Outside.md"]);

            // Written again as it is, it is no change
            fs::write(dir.path().join("Outside.md"), "Theirs\n").unwrap();
            assert_eq!(files_in(&quiet(&receiver)), Vec::<String>::new());
        }

        #[test]
        fn stops_following_a_workspace_the_window_left() {
            let (dir, root, receiver) = watched();
            stop_following(Path::new(&root));
            assert!(!is_watched(Path::new(&root)));
            fs::write(dir.path().join("Outside.md"), "Theirs\n").unwrap();
            assert_eq!(quiet_while_behind(&receiver), Vec::<Notice>::new());

            // Opened again, it is followed again
            let (sender, again) = channel();
            assert!(start_with(Path::new(&root), move |notice| {
                let _ = sender.send(notice);
            }));
            fs::write(dir.path().join("Again.md"), "Theirs\n").unwrap();
            assert!(files_in(&until_named(&again, &["Again.md"])).contains(&"Again.md".to_string()));
        }

        #[test]
        fn tells_of_changes_to_the_workspaces_apps() {
            let (dir, _root, receiver) = watched();
            let app = dir.path().join(".kioku/apps/example.hello");
            fs::create_dir_all(&app).unwrap();
            fs::write(app.join("app.yaml"), "id: example.hello\n").unwrap();
            fs::create_dir_all(dir.path().join(".other")).unwrap();
            fs::write(dir.path().join(".other/x.md"), "Hidden\n").unwrap();
            let seen = until(&receiver, |seen| seen.contains(&Notice::Apps));
            assert!(seen.contains(&Notice::Apps), "{seen:?}");
            assert!(
                files_in(&seen).iter().all(|path| !path.starts_with('.')),
                "{seen:?}"
            );
        }

        #[test]
        fn tells_of_versions_made_outside() {
            let (dir, root, receiver) = watched();
            fs::write(dir.path().join("Outside.md"), "Theirs\n").unwrap();
            let root = Path::new(&root);
            git::run_ok(root, &["add", "-A"]).unwrap();
            git::run_ok(
                root,
                &[
                    "-c",
                    "user.name=T",
                    "-c",
                    "user.email=t@localhost",
                    "commit",
                    "-q",
                    "-m",
                    "Outside",
                ],
            )
            .unwrap();
            let seen = until(&receiver, |seen| {
                seen.contains(&Notice::Versions)
                    && files_in(seen).contains(&"Outside.md".to_string())
            });
            assert!(seen.contains(&Notice::Versions), "{seen:?}");
            assert_eq!(files_named(&seen), vec!["Outside.md"]);
        }

        #[test]
        fn the_index_follows_the_watcher_without_checking_stamps() {
            let (dir, root, receiver) = watched();
            let root_path = Path::new(&root);
            let titles = |text: &str| {
                return index::read(root_path, index::Scope::All, |conn| {
                    index::search(conn, text, 10)
                })
                .unwrap()
                .into_iter()
                .map(|hit| hit.path)
                .collect::<Vec<_>>();
            };
            assert!(titles("zucchini").is_empty());
            fs::create_dir_all(dir.path().join("Garden")).unwrap();
            fs::write(dir.path().join("Garden/Beds.md"), "Zucchini by the wall\n").unwrap();
            let seen = until_named(&receiver, &["Garden", "Garden/Beds.md"]);
            assert_eq!(files_named(&seen), vec!["Garden", "Garden/Beds.md"]);
            assert_eq!(titles("zucchini"), vec!["Garden/Beds.md"]);
            assert!(index::folders::pages(root_path)
                .unwrap()
                .contains(&"Garden/Beds.md".to_string()));

            // A folder moved away takes its pages along. It moves into a folder of this test's own, so runs at the same
            // time, or one that stopped before cleaning up, never share the place it moves to
            let away = tempfile::tempdir().unwrap();
            fs::rename(dir.path().join("Garden"), away.path().join("Garden")).unwrap();
            until_named(&receiver, &["Garden"]);
            assert!(titles("zucchini").is_empty());
        }

        #[test]
        fn finds_changes_by_their_stamps_while_fsevents_is_behind() {
            let (dir, root, receiver) = watched();
            // FSEvents stalls: the watcher hears nothing more from it, not even its probe
            let watch = workspace::get(Path::new(&root)).state::<Watch>();
            watch.is_deaf.store(true, Ordering::SeqCst);

            // The app's own write is no change, and a file it knew of that went is one, before any earlier look
            write_text(root.clone(), "Mine.md".into(), "Mine\n".into()).unwrap();
            fs::remove_file(dir.path().join("Journal.md")).unwrap();
            let mut seen = until_named(&receiver, &["Journal.md"]);
            seen.extend(quiet_while_behind(&receiver));
            assert_eq!(files_in(&seen), vec!["Journal.md"]);

            fs::write(dir.path().join("Outside.md"), "Theirs\n").unwrap();
            fs::create_dir_all(dir.path().join("Garden")).unwrap();
            fs::write(dir.path().join("Garden/Beds.md"), "Zucchini\n").unwrap();
            fs::write(dir.path().join(".hidden"), "x").unwrap();
            let expected = ["Garden", "Garden/Beds.md", "Outside.md"];
            let mut seen = files_in(&until_named(&receiver, &expected));
            seen.sort();
            seen.dedup();
            assert_eq!(seen, expected);

            // Gone, and a version made outside
            fs::remove_file(dir.path().join("Outside.md")).unwrap();
            let seen = until_named(&receiver, &["Outside.md"]);
            assert_eq!(files_in(&seen), vec!["Outside.md"]);
            let root = Path::new(&root);
            git::run_ok(root, &["add", "-A"]).unwrap();
            git::run_ok(
                root,
                &[
                    "-c",
                    "user.name=T",
                    "-c",
                    "user.email=t@localhost",
                    "commit",
                    "-q",
                    "-m",
                    "Outside",
                ],
            )
            .unwrap();
            let seen = until(&receiver, |seen| seen.contains(&Notice::Versions));
            assert!(seen.contains(&Notice::Versions), "{seen:?}");
        }
    }
}
