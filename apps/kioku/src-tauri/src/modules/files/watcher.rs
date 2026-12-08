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
//! - **Losing track.** When FSEvents dropped events, the index checks every stamp once, and `FilesChanged` names
//!   `""`, the whole workspace. A watcher that fails to start leaves the index on its stamps, and the window polls.
//!   The watcher ends when the workspace's folder is gone.

use crate::environment::events;
use crate::environment::workspace::{self, Workspace};
use crate::modules::files;
use crate::modules::files::fresh;
use crate::modules::files::FilesChanged;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher as _};
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// A burst ends after this long without a change
const QUIET: Duration = Duration::from_millis(100);
/// A burst that goes on is reported at least this often
const LONGEST: Duration = Duration::from_millis(300);
/// How long a burst waits at most for the app's own writes in progress, see `writing`
const LONGEST_HOLD: Duration = Duration::from_secs(2);
/// Larger files aren't hashed and always count as moved on
const HASH_LIMIT: u64 = 64 * 1024 * 1024;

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
    /// `apply` calls in progress, whose writes are recorded once they are done, see `writing`
    writing: AtomicUsize,
    /// What each file was when the app last wrote it or the watcher last reported it, by workspace-relative path
    known: Mutex<HashMap<String, Seen>>,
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
    // Before the watcher starts, so the index checks every stamp once for what changed until then
    fresh::watch_started(&workspace.root);
    let (sender, receiver) = channel();
    let watcher = notify::recommended_watcher(sender).and_then(|mut watcher| {
        for (path, mode) in places.watched() {
            watcher.watch(&path, mode)?;
        }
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
    drop(running);
    std::thread::spawn(move || follow(&workspace, &places, &receiver, &sink));
    return true;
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
) {
    let watch = workspace.state::<Watch>();
    let mut batcher = Batcher::new(QUIET, LONGEST);
    let mut held_since: Option<Instant> = None;
    loop {
        let received = match batcher.deadline() {
            Some(deadline) => {
                receiver.recv_timeout(deadline.saturating_duration_since(Instant::now()))
            }
            None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match received {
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
        report(workspace, &watch, places, batch, sink);
    }
}

fn stop(workspace: &Workspace, watch: &Watch) {
    fresh::watch_stopped(&workspace.root);
    let watcher = watch
        .running
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take();
    drop(watcher);
}

fn report(
    workspace: &Workspace,
    watch: &Watch,
    places: &Places,
    batch: Batch,
    sink: &dyn Fn(Notice),
) {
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
            .filter(|rel| has_moved_on(&mut known, root, rel))
            .collect()
    };
    if !moved_on.is_empty() {
        sink(Notice::Files(moved_on));
    }
    if is_versions {
        sink(Notice::Versions);
    }
}

/// Whether the file or folder at `rel` is no longer what the app last wrote or the watcher last reported, noting
/// what it is now
fn has_moved_on(known: &mut HashMap<String, Seen>, root: &Path, rel: &str) -> bool {
    let now = seen_at(root, rel);
    if now.is_some() && known.get(rel) == now.as_ref() {
        return false;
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

    /// The watcher on real FSEvents. A process that opens many streams at once, as the whole suite does in parallel,
    /// sometimes stops getting events on one, so `pnpm check` runs these in a process of their own, one at a time:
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
            fs::remove_file(&probe).unwrap();
            quiet(&receiver);
            return (dir, root, receiver);
        }

        /// The notices a change made: the first may take a while on a busy machine, where FSEvents delivers late, then
        /// notices until none came for a while
        fn notices(receiver: &Receiver<Notice>) -> Vec<Notice> {
            let Ok(first) = receiver.recv_timeout(ms(10_000)) else {
                return Vec::new();
            };
            let mut all = vec![first];
            all.extend(quiet(receiver));
            return all;
        }

        /// Notices until none came for a while, for a change that should make none
        fn quiet(receiver: &Receiver<Notice>) -> Vec<Notice> {
            let mut all = Vec::new();
            while let Ok(notice) = receiver.recv_timeout(ms(1500)) {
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
            let mut seen = files_in(&notices(&receiver));
            seen.sort();
            assert_eq!(seen, vec!["Journal.md", "Outside.md"]);

            // Written again as it is, it is no change
            fs::write(dir.path().join("Outside.md"), "Theirs\n").unwrap();
            assert_eq!(files_in(&quiet(&receiver)), Vec::<String>::new());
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
            let seen = notices(&receiver);
            assert!(seen.contains(&Notice::Versions), "{seen:?}");
            assert_eq!(files_in(&seen), vec!["Outside.md"]);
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
            assert_eq!(
                files_in(&notices(&receiver)),
                vec!["Garden", "Garden/Beds.md"]
            );
            assert_eq!(titles("zucchini"), vec!["Garden/Beds.md"]);
            assert!(index::folders::pages(root_path)
                .unwrap()
                .contains(&"Garden/Beds.md".to_string()));

            // A folder moved away takes its pages along. It moves into a folder of this test's own, so runs at the same
            // time, or one that stopped before cleaning up, never share the place it moves to
            let away = tempfile::tempdir().unwrap();
            fs::rename(dir.path().join("Garden"), away.path().join("Garden")).unwrap();
            notices(&receiver);
            assert!(titles("zucchini").is_empty());
        }
    }
}
