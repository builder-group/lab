//! Workspaces and agents' writes for the modules' tests.

use crate::common::KiokuError;
use crate::environment::git;
use crate::modules::changes::agent_edits;
use crate::modules::changes::commands::changes;
use crate::modules::files::commands::read_text;
use crate::modules::files::trust;
use crate::modules::history;
use crate::modules::history::commands::make_version;
use crate::modules::pages;
use crate::modules::pages::apply::{self, Author, Base, Done, Merge, Op, Wrote};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::path::Path;

/// Writes a file the way the app does, from the text it has now
pub fn write_text(root: String, path: String, content: String) -> Result<Wrote, KiokuError> {
    let base = read_text(root.clone(), path.clone()).ok();
    return pages::commands::write_text(root, path, content, base);
}

/// Makes `folder` a workspace and opens it as the app does, without the example's pages, so commands take it
pub fn opened(folder: &Path) {
    crate::environment::workspace::init(folder).unwrap();
    crate::environment::workspace::opened(folder, &folder.to_string_lossy());
}

pub fn workspace() -> (tempfile::TempDir, String) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_string_lossy().to_string();
    opened(dir.path());
    seed(&root);
    return (dir, root);
}

/// Writes the pages and databases of `workspace` into the opened workspace at `root`
pub fn seed(root: &str) {
    let write =
        |path: &str, text: &str| write_text(root.to_string(), path.into(), text.into()).unwrap();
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
}

/// Saves `paths` alone as a version, with the trailers of the agents that wrote them
pub fn save_version(root: String, paths: Vec<String>, message: String) -> Result<(), String> {
    let root = Path::new(&root);
    return crate::environment::workspace::locked(root, || {
        let trailers = agent_edits::trailers(root, &paths)?;
        history::git::commit(root, &paths, &format!("{message}\n\n{trailers}"))?;
        trust::prune_clean_locked(root)?;
        return agent_edits::prune_attribution_locked(root);
    });
}

/// Who is credited with the change of `path` not in a version yet, by name, as `changes` lists it once outside
/// changes are credited: agents and "Outside Kioku", empty when it is the person's alone, `None` for no change
pub fn credits_of(root: &str, path: &str) -> Option<Vec<String>> {
    return changes(root.to_string())
        .unwrap()
        .into_iter()
        .find(|c| c.change.path == path)
        .map(|c| c.agents.into_iter().map(|a| a.agent).collect());
}

/// `credits_of` for a file changed outside Kioku alone
pub fn outside_only() -> Option<Vec<String>> {
    return Some(vec![agent_edits::OUTSIDE_NAME.to_string()]);
}

pub fn origin_of(root: &str, path: &str) -> Option<trust::Origin> {
    return changes(root.to_string())
        .unwrap()
        .into_iter()
        .find(|c| c.change.path == path)
        .map(|c| c.change.origin);
}

pub fn log_messages(dir: &Path) -> Vec<String> {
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

pub fn agent(session: &str) -> agent_edits::Agent {
    return agent_edits::Agent {
        name: "Claude Code".to_string(),
        session: session.to_string(),
    };
}

/// What an agent does to a file, as `kioku mcp`'s tools ask `pages::apply` for it
pub enum Edit {
    /// New text, from `base`, the blob id the agent read, `None` for a new file
    Text {
        base: Option<String>,
        text: String,
    },
    Delete,
    Rename {
        to: String,
    },
}

/// An agent's change of `path` through `pages::apply`, credited to `agent` with `reason`
pub fn agent_write(
    root: &Path,
    agent: &agent_edits::Agent,
    path: &str,
    edit: Edit,
    reason: &str,
    summary: Option<&str>,
) -> Result<Wrote, KiokuError> {
    let author = Author::Agent {
        agent: agent.clone(),
        reason: reason.to_string(),
        summary: summary.map(String::from),
    };
    let path = path.to_string();
    let op = match edit {
        Edit::Text { base, text } => Op::Write {
            path,
            text,
            base: base.map(Base::Blob).unwrap_or(Base::New),
            merge: Merge::Refuse,
        },
        Edit::Delete => Op::Delete { path },
        Edit::Rename { to } => Op::Rename { from: path, to },
    };
    return match apply::apply_one(root, &author, op)? {
        Done::Wrote(wrote) => Ok(wrote),
        _ => Ok(Wrote::Written),
    };
}

/// Writes `text` as the agent's edit of `path`, from the file as it is now
pub fn agent_writes(root: &Path, session: &str, path: &str, text: &str) {
    let base = agent_edits::disk_blob(root, path).unwrap();
    let edit = Edit::Text {
        base,
        text: text.to_string(),
    };
    agent_write(root, &agent(session), path, edit, "Why", None).unwrap();
}

/// The blob id of `path` as it is now, `None` for no file, as a review that shows it passes to Discard
pub fn seen(root: &str, path: &str) -> Option<String> {
    return agent_edits::disk_blob(Path::new(root), path).unwrap();
}

pub fn read(dir: &tempfile::TempDir, path: &str) -> String {
    return std::fs::read_to_string(dir.path().join(path)).unwrap();
}

/// A page with lines far enough apart that edits of different lines merge
pub const PLAN: &str = "One\n\nTwo\n\nThree\n\nFour\n";

pub fn saved_plan() -> (tempfile::TempDir, String) {
    let (dir, root) = workspace();
    pages::commands::write_text(root.clone(), "Plan.md".into(), PLAN.into(), None).unwrap();
    make_version(root.clone(), Some("Start".into())).unwrap();
    return (dir, root);
}

/// What `f` allocates at most at once on this thread, in bytes, with what it answers
pub fn peak_bytes<R>(f: impl FnOnce() -> R) -> (R, usize) {
    let start = LIVE.with(Cell::get);
    PEAK.with(|peak| peak.set(start));
    let result = f();
    return (result, PEAK.with(Cell::get).saturating_sub(start));
}

// The tests' allocator counts each thread's heap bytes for `peak_bytes`
#[global_allocator]
static COUNTING: Counting = Counting;

struct Counting;

thread_local! {
    static LIVE: Cell<usize> = const { Cell::new(0) };
    static PEAK: Cell<usize> = const { Cell::new(0) };
}

fn grew(bytes: usize) {
    // Note: `try_with`, since a thread's last frees come after its locals are gone
    let _ = LIVE.try_with(|live| {
        let now = live.get() + bytes;
        live.set(now);
        let _ = PEAK.try_with(|peak| peak.set(peak.get().max(now)));
    });
}

fn shrank(bytes: usize) {
    let _ = LIVE.try_with(|live| live.set(live.get().saturating_sub(bytes)));
}

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let block = unsafe { System.alloc(layout) };
        if !block.is_null() {
            grew(layout.size());
        }
        return block;
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        let block = unsafe { System.alloc_zeroed(layout) };
        if !block.is_null() {
            grew(layout.size());
        }
        return block;
    }

    unsafe fn dealloc(&self, block: *mut u8, layout: Layout) {
        unsafe { System.dealloc(block, layout) };
        shrank(layout.size());
    }

    unsafe fn realloc(&self, block: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        let moved = unsafe { System.realloc(block, layout, size) };
        if !moved.is_null() {
            shrank(layout.size());
            grew(size);
        }
        return moved;
    }
}
