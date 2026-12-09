//! Follows a workspace the window opened for changes on disk, so the window and the index see agents' writes through
//! `kioku mcp`, other editors and git within a fraction of a second, and do no work while nothing changes.
//!
//! - **One watcher per workspace**, started by `workspace::open` when events have somewhere to go: FSEvents on macOS
//!   through `notify`, over the workspace's folder and the git paths that say a version or branch moved: `HEAD` of
//!   the checkout's git folder, and `refs/` and `packed-refs` of the repository's common one. Hidden files and the
//!   rest of git's folder, Kioku's local records among them, are left out.
//! - **One notice per burst.** Changes are batched until 100 ms pass without one, or at most 300 ms, see `Batcher`.
//! - **The app's own writes are known.** `pages::apply` records each file it wrote by its git blob id, worked out in
//!   this process, and the watcher reports a file only when it is no longer what was last written or seen. So the
//!   window hears of its own writes once, from `apply`, and of a touch that changed nothing not at all.
//! - **Events.** Files that moved on go out as `FilesChanged` with `external: true`, and a moved `HEAD` or ref as
//!   `VersionsChanged`. Every file named also goes to the index (`files::fresh`), the app's own writes included.
//! - **Keeping up.** FSEvents is one system service for every app, and on a busy Mac it can deliver seconds late,
//!   in bursts, or stop delivering to a stream, without saying so. So while someone may be watching, every 2
//!   seconds the watcher writes a probe file of its own in the temp folder, on the same stream: events come about
//!   in order, so the probe's event coming back means the changes made a little before it came too. While a probe
//!   is overdue, the watcher finds changes by their stamps instead, see `KeepingUp` and `changed_since`, until
//!   FSEvents catches up. Someone may be watching while the window is active, for a minute after an outside change
//!   or a change of Kioku's records, which an agent's write through `kioku mcp` makes, and while a probe is out,
//!   see `Attention`.
//! - **Losing track.** When FSEvents dropped events, the index checks every stamp once, and `FilesChanged` names
//!   `""`, the whole workspace. A watcher that fails to start leaves the index on its stamps, and the window polls.
//!   The watcher ends when the workspace's folder is gone, or when the app's window opens another workspace, see
//!   `stop_following`.

use crate::environment::events;
use crate::environment::workspace::{self, Workspace};
use crate::modules::files;
use crate::modules::files::fresh;
use crate::modules::files::FilesChanged;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher as _};
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::ffi::OsString;
use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tempfile::TempDir;

/// A burst ends after this long without a change
const QUIET: Duration = Duration::from_millis(100);
/// A burst that goes on is reported at least this often
const LONGEST: Duration = Duration::from_millis(300);
/// How long a burst waits at most for the app's own writes in progress, see `writing`
const LONGEST_HOLD: Duration = Duration::from_secs(2);
/// Larger files aren't hashed and always count as moved on
const HASH_LIMIT: u64 = 64 * 1024 * 1024;
/// How often the watcher checks that FSEvents keeps up, and looks for changes by their stamps while it doesn't
const PROBE_EVERY: Duration = Duration::from_secs(2);
/// A probe not back by then means FSEvents is behind. Its events take milliseconds on a quiet Mac.
const PROBE_LIMIT: Duration = Duration::from_secs(1);
/// A probe not back by then counts as lost, and another one is written
const PROBE_LOST: Duration = Duration::from_secs(30);
/// Changes this much before a probe that came back are looked for again: FSEvents keeps a stream's order only about,
/// and on a busy Mac a write's event came up to a second and a half after a probe written after it
const PROBE_MARGIN: Duration = Duration::from_secs(5);
/// How long the watcher keeps probing after an outside change or a change of Kioku's records, since more tend to
/// follow, such as an agent's next write
const ATTENDED_AFTER: Duration = Duration::from_secs(60);

/// Whether the app's window is the active one, see `window_active`; the dev bridge's window counts as active
static IS_WINDOW_ACTIVE: AtomicBool = AtomicBool::new(true);

/// A version or branch moved: a commit, a checkout, a pull or a fetch, by the app or outside it
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct VersionsChanged {
    pub root: String,
}

/// What a burst of changes tells, for `start_with`'s sink
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Notice {
    /// Workspace-relative files and folders that are no longer what the app last wrote or saw, `""` for the whole
    /// workspace when the watcher lost track
    Files(Vec<String>),
    Versions,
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
        .inspect_err(|error| eprintln!("Can't make the watcher's probe: {error}"))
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
            eprintln!(
                "Can't watch {}, so changes are checked by polling: {error}",
                workspace.root.display()
            );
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
                eprintln!("Watching {} failed: {error}", workspace.root.display());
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
    for path in &batch.paths {
        match places.classify(path) {
            Some(Place::File(rel)) => {
                files.insert(rel);
            }
            Some(Place::Versions) => is_versions = true,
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
    return is_moved_on || is_versions;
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
        let is_hidden = files::is_hidden_path(&rel);
        if rel.is_empty() || is_hidden {
            return None;
        }
        return Some(Place::File(rel));
    }
}

// MARK: - Keeping up

/// The watcher's file in a temp folder of its own, followed on the workspace's stream, gone with the folder when the
/// watcher ends
struct Probe {
    _dir: TempDir,
    /// Canonical, as FSEvents names paths
    folder: PathBuf,
    file: PathBuf,
    writes: u64,
}

impl Probe {
    fn new(dir: TempDir) -> Option<Probe> {
        let folder = dir.path().canonicalize().ok()?;
        return Some(Probe {
            _dir: dir,
            file: folder.join("probe"),
            folder,
            writes: 0,
        });
    }

    /// Writes the probe, something else each time, so FSEvents tells of it
    fn touch(&mut self) {
        self.writes += 1;
        if let Err(error) = fs::write(&self.file, self.writes.to_string()) {
            eprintln!("Can't write the watcher's probe: {error}");
        }
    }

    fn is_named(&self, event: &Event) -> bool {
        return event
            .paths
            .iter()
            .any(|path| path.starts_with(&self.folder));
    }
}

/// Whether FSEvents keeps up, told by the probe: one is written every `PROBE_EVERY` while the workspace is attended,
/// and once one is overdue, changes are looked for by their stamps every `PROBE_EVERY`, from `PROBE_MARGIN` before the
/// last probe that came back, until one comes back, attended or not. Events come about in order, so changes made
/// before then were told of already.
pub struct KeepingUp {
    /// When the probe on its way was written, by both clocks
    sent: Option<(Instant, SystemTime)>,
    /// Since when changes may not have been told of: a little before the last probe that came back was written, or
    /// when the watcher started, for which the index checks every stamp once
    caught_up_to: SystemTime,
    /// Since when the next look by stamps goes, while FSEvents is behind
    look_from: Option<SystemTime>,
    next: Instant,
}

/// What to do once `KeepingUp::deadline` passed
#[derive(Debug, PartialEq, Eq)]
pub struct Step {
    pub is_probing: bool,
    /// Look for changes by their stamps since then
    pub look_since: Option<SystemTime>,
}

impl KeepingUp {
    pub fn new(now: Instant, started: SystemTime) -> KeepingUp {
        return KeepingUp {
            sent: None,
            caught_up_to: started,
            look_from: None,
            next: now,
        };
    }

    pub fn deadline(&self) -> Instant {
        return self.next;
    }

    pub fn step(&mut self, now: Instant, wall: SystemTime, is_attended: bool) -> Step {
        let Some((sent_at, sent_wall)) = self.sent else {
            if !is_attended {
                self.next = now + PROBE_EVERY;
                return Step {
                    is_probing: false,
                    look_since: None,
                };
            }
            self.sent = Some((now, wall));
            self.next = now + PROBE_LIMIT;
            return Step {
                is_probing: true,
                look_since: None,
            };
        };
        let since = self.look_from.unwrap_or(self.caught_up_to);
        self.look_from = Some(wall);
        self.next = now + PROBE_EVERY;
        // Another probe for one FSEvents may have dropped. It keeps the first one's time, so a late answer to that one
        // doesn't count for more than it tells.
        let is_lost = now - sent_at >= PROBE_LOST;
        if is_lost {
            self.sent = Some((now, sent_wall));
        }
        return Step {
            is_probing: is_lost,
            look_since: Some(since),
        };
    }

    /// The probe came back
    pub fn caught_up(&mut self, now: Instant) {
        if let Some((_, wall)) = self.sent.take() {
            // Never before the start, whose changes the index checks by their stamps
            let since = wall.checked_sub(PROBE_MARGIN).unwrap_or(UNIX_EPOCH);
            self.caught_up_to = self.caught_up_to.max(since);
        }
        self.look_from = None;
        self.next = now + PROBE_EVERY;
    }
}

/// Whether someone may be watching for outside changes, so the watcher checks that FSEvents keeps up: while the window
/// is active, and for `ATTENDED_AFTER` once the watcher reported a change or Kioku's records changed. An agent's write
/// through `kioku mcp` credits it in the records, from another process, so their folder's stamp tells of it however
/// late FSEvents is; a stamp costs one look, where a probe is a write FSEvents has to deliver.
struct Attention {
    /// The records' folder's change time at the last look
    records_at: Option<SystemTime>,
    until: Option<Instant>,
}

impl Attention {
    fn new(records: Option<&Path>) -> Attention {
        return Attention {
            records_at: records.and_then(change_time),
            until: None,
        };
    }

    fn heard(&mut self, now: Instant) {
        self.until = Some(now + ATTENDED_AFTER);
    }

    fn is_attended(
        &mut self,
        records: Option<&Path>,
        now: Instant,
        is_window_active: bool,
    ) -> bool {
        let records_at = records.and_then(change_time);
        if records_at != self.records_at {
            self.records_at = records_at;
            self.heard(now);
        }
        return is_window_active || self.until.is_some_and(|until| now < until);
    }
}

fn change_time(path: &Path) -> Option<SystemTime> {
    let meta = fs::symlink_metadata(path).ok()?;
    return Some(ctime(&meta));
}

/// Each folder's entries by name, by the folder's path
type Listing = HashMap<PathBuf, BTreeSet<OsString>>;

/// The workspace's files and folders, and the git paths that tell of versions, changed since `since` by their stamps,
/// for while FSEvents is behind. A file's change time moves with every write and every move into place, a folder's
/// when an entry comes or goes. Entries gone since the last look, `listed`, count too. Hidden entries and links are
/// left out, as `classify` leaves them out.
fn changed_since(places: &Places, since: SystemTime, listed: &mut Option<Listing>) -> Vec<PathBuf> {
    let mut changed = Vec::new();
    let mut listing = Listing::new();
    look(&places.root, since, &mut changed, &mut listing);
    if let Some(before) = listed.as_ref() {
        for (folder, names) in before {
            let now = listing.get(folder);
            for name in names {
                if now.is_none_or(|now| !now.contains(name)) {
                    changed.push(folder.join(name));
                }
            }
        }
    }
    *listed = Some(listing);
    if let Some(head) = &places.head {
        changed.extend(stamped_since(head, since));
    }
    if let Some(common) = &places.common {
        changed.extend(stamped_since(&common.join("packed-refs"), since));
        // Without Kioku's own refs, which move with every save, and `refs/` itself, which changes as they come
        let refs = common.join("refs");
        look_refs(&refs, &refs.join("kioku"), since, &mut changed);
    }
    return changed;
}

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

fn look(folder: &Path, since: SystemTime, changed: &mut Vec<PathBuf>, listing: &mut Listing) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    let mut names = BTreeSet::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.is_symlink() {
            continue;
        }
        names.insert(name);
        if is_since(&meta, since) {
            changed.push(path.clone());
        }
        if meta.is_dir() {
            look(&path, since, changed, listing);
        }
    }
    listing.insert(folder.to_path_buf(), names);
}

fn look_refs(folder: &Path, kept: &Path, since: SystemTime, changed: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for path in entries.flatten().map(|entry| entry.path()) {
        if path == kept {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if is_since(&meta, since) {
            changed.push(path.clone());
        }
        if meta.is_dir() {
            look_refs(&path, kept, since, changed);
        }
    }
}

fn stamped_since(path: &Path, since: SystemTime) -> Option<PathBuf> {
    let meta = fs::symlink_metadata(path).ok()?;
    return is_since(&meta, since).then(|| path.to_path_buf());
}

/// Whether the entry at `rel` was last changed before `started`, by its change time
fn is_from_before(root: &Path, rel: &str, started: SystemTime) -> bool {
    return files::resolve(root, rel)
        .ok()
        .and_then(|path| fs::symlink_metadata(path).ok())
        .is_some_and(|meta| !is_since(&meta, started));
}

/// Whether the entry's change time, which moves with its content, its name and its place, is `since` or later
fn is_since(meta: &fs::Metadata, since: SystemTime) -> bool {
    return ctime(meta) >= since;
}

fn ctime(meta: &fs::Metadata) -> SystemTime {
    return UNIX_EPOCH
        + Duration::new(
            u64::try_from(meta.ctime()).unwrap_or(0),
            u32::try_from(meta.ctime_nsec()).unwrap_or(0),
        );
}

// MARK: - Batching

/// Collects changed paths into bursts: a burst is due once `quiet` passed without a change, or `longest` since its
/// first change, so a long run of changes is still reported as it goes
pub struct Batcher {
    quiet: Duration,
    longest: Duration,
    first: Option<Instant>,
    last: Option<Instant>,
    held_until: Option<Instant>,
    paths: BTreeSet<PathBuf>,
    lost_track: bool,
}

/// One burst of changes
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Batch {
    pub paths: Vec<PathBuf>,
    /// Changes were dropped, so anything may have changed
    pub lost_track: bool,
}

impl Batcher {
    pub fn new(quiet: Duration, longest: Duration) -> Batcher {
        return Batcher {
            quiet,
            longest,
            first: None,
            last: None,
            held_until: None,
            paths: BTreeSet::new(),
            lost_track: false,
        };
    }

    pub fn add(&mut self, paths: impl IntoIterator<Item = PathBuf>, now: Instant) {
        self.paths.extend(paths);
        self.first.get_or_insert(now);
        self.last = Some(now);
    }

    pub fn lose_track(&mut self, now: Instant) {
        self.lost_track = true;
        self.add([], now);
    }

    /// When the burst is due, `None` while there is none
    pub fn deadline(&self) -> Option<Instant> {
        let (first, last) = (self.first?, self.last?);
        let due = (last + self.quiet).min(first + self.longest);
        return Some(self.held_until.map_or(due, |held| held.max(due)));
    }

    pub fn is_due(&self, now: Instant) -> bool {
        return self.deadline().is_some_and(|deadline| now >= deadline);
    }

    /// Keeps a due burst until `until`, collecting more changes meanwhile
    pub fn hold(&mut self, until: Instant) {
        self.held_until = Some(until);
    }

    /// The burst, starting the next one
    pub fn take(&mut self) -> Batch {
        let batch = Batch {
            paths: std::mem::take(&mut self.paths).into_iter().collect(),
            lost_track: self.lost_track,
        };
        *self = Batcher::new(self.quiet, self.longest);
        return batch;
    }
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
    fn batches_a_burst_into_one_once_it_is_quiet() {
        let start = Instant::now();
        let mut batcher = Batcher::new(ms(100), ms(300));
        assert_eq!(batcher.deadline(), None);
        batcher.add([PathBuf::from("/w/a.md")], start);
        batcher.add([PathBuf::from("/w/b.md")], start + ms(50));
        batcher.add([PathBuf::from("/w/a.md")], start + ms(90));
        assert!(!batcher.is_due(start + ms(150)));
        assert!(batcher.is_due(start + ms(190)));
        assert_eq!(
            batcher.take(),
            Batch {
                paths: vec![PathBuf::from("/w/a.md"), PathBuf::from("/w/b.md")],
                lost_track: false
            }
        );
        assert_eq!(batcher.deadline(), None);
    }

    #[test]
    fn reports_a_long_burst_as_it_goes() {
        let start = Instant::now();
        let mut batcher = Batcher::new(ms(100), ms(300));
        for step in 0..10 {
            batcher.add(
                [PathBuf::from(format!("/w/{step}.md"))],
                start + ms(step * 50),
            );
            if step * 50 >= 300 {
                break;
            }
            assert!(!batcher.is_due(start + ms(step * 50)));
        }
        assert!(batcher.is_due(start + ms(300)));
        assert_eq!(batcher.take().paths.len(), 7);
    }

    #[test]
    fn holds_a_burst_while_the_app_writes_and_says_when_it_lost_track() {
        let start = Instant::now();
        let mut batcher = Batcher::new(ms(100), ms(300));
        batcher.add([PathBuf::from("/w/a.md")], start);
        batcher.hold(start + ms(250));
        assert!(!batcher.is_due(start + ms(200)));
        batcher.lose_track(start + ms(220));
        assert!(batcher.is_due(start + ms(320)));
        assert!(batcher.take().lost_track);
    }

    #[test]
    fn looks_by_stamps_while_a_probe_is_overdue_until_one_comes_back() {
        let start = Instant::now();
        let started = UNIX_EPOCH + Duration::from_secs(1_000);
        let at = |n: u64| started + Duration::from_secs(n);
        let mut keeping_up = KeepingUp::new(start, started);
        let probing = Step {
            is_probing: true,
            look_since: None,
        };
        // Nobody watching: no probe, and another look at whether someone is a while later
        let idle = Step {
            is_probing: false,
            look_since: None,
        };
        assert_eq!(keeping_up.step(start, started, false), idle);
        assert_eq!(keeping_up.deadline(), start + PROBE_EVERY);
        let start = start + PROBE_EVERY;
        assert_eq!(keeping_up.step(start, started, true), probing);
        assert_eq!(keeping_up.deadline(), start + PROBE_LIMIT);

        // Back in time: FSEvents keeps up, and the next probe goes out a while later
        keeping_up.caught_up(start + ms(10));
        let second = start + ms(10) + PROBE_EVERY;
        assert_eq!(keeping_up.deadline(), second);
        assert_eq!(keeping_up.step(second, at(2), true), probing);

        // Overdue: changes are looked for from a little before the probe that came back, then from each look on,
        // attended or not
        let behind = second + PROBE_LIMIT;
        let looking = |since| Step {
            is_probing: false,
            look_since: Some(since),
        };
        assert_eq!(keeping_up.step(behind, at(3), false), looking(started));
        assert_eq!(keeping_up.deadline(), behind + PROBE_EVERY);
        assert_eq!(
            keeping_up.step(behind + PROBE_EVERY, at(5), false),
            looking(at(3))
        );

        // A probe that never comes back is written again, and still looked past
        let lost = second + PROBE_LOST;
        assert_eq!(
            keeping_up.step(lost, at(32), true),
            Step {
                is_probing: true,
                look_since: Some(at(5))
            }
        );

        // Once one comes back, FSEvents has told of everything until the first one went out
        keeping_up.caught_up(lost + ms(5));
        assert_eq!(
            keeping_up.step(keeping_up.deadline(), at(34), true),
            probing
        );
        let overdue = keeping_up.deadline();
        assert_eq!(
            keeping_up.step(overdue, at(35), true),
            looking((at(2) - PROBE_MARGIN).max(started))
        );
    }

    #[test]
    fn probes_while_the_window_is_active_and_a_minute_after_a_change() {
        let records = tempfile::tempdir().unwrap();
        let records = records.path();
        let start = Instant::now();
        let mut attention = Attention::new(Some(records));
        assert!(attention.is_attended(Some(records), start, true));
        assert!(!attention.is_attended(Some(records), start, false));

        // An agent's write through `kioku mcp` changes the records, which the window in the background hears of
        // only through FSEvents
        std::thread::sleep(ms(10));
        fs::write(records.join("attribution.json"), "{}").unwrap();
        assert!(attention.is_attended(Some(records), start + ms(10), false));
        assert!(attention.is_attended(Some(records), start + ATTENDED_AFTER, false));
        assert!(!attention.is_attended(Some(records), start + ms(10) + ATTENDED_AFTER, false));

        // As after an outside change the watcher reported
        let later = start + ATTENDED_AFTER * 2;
        attention.heard(later);
        assert!(attention.is_attended(Some(records), later + ATTENDED_AFTER - ms(1), false));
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
            let deadline = Instant::now() + PROBE_EVERY * 2 + ms(500);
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
                    Notice::Versions => vec![],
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
            // One burst or more, as FSEvents delivers it; batching is the `Batcher`'s, tested above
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
