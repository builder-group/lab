//! Workspaces and agents' writes for the modules' tests.

use crate::environment::workspace::open_workspace;
use crate::modules::changes::commands::changes;
use crate::modules::files::commands::{read_text, Wrote};
use crate::modules::files::{self, trust};
use crate::modules::history::commands::make_version;
use crate::modules::history::{agent_edits, git};
use std::path::Path;

/// Writes a file the way the app does, from the text it has now
pub fn write_text(root: String, path: String, content: String) -> Result<Wrote, String> {
    let base = read_text(root.clone(), path.clone()).ok();
    return files::commands::write_text(root, path, content, base);
}

pub fn workspace() -> (tempfile::TempDir, String) {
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

/// Writes `text` as the agent's edit of `path`, from the file as it is now
pub fn agent_writes(root: &Path, session: &str, path: &str, text: &str) {
    let base = agent_edits::disk_blob(root, path).unwrap();
    let edit = agent_edits::Edit::Text {
        base,
        text: text.to_string(),
    };
    agent_edits::write(root, &agent(session), path, edit, "Why", None).unwrap();
}

pub fn read(dir: &tempfile::TempDir, path: &str) -> String {
    return std::fs::read_to_string(dir.path().join(path)).unwrap();
}

/// A page with lines far enough apart that edits of different lines merge
pub const PLAN: &str = "One\n\nTwo\n\nThree\n\nFour\n";

pub fn saved_plan() -> (tempfile::TempDir, String) {
    let (dir, root) = workspace();
    files::commands::write_text(root.clone(), "Plan.md".into(), PLAN.into(), None).unwrap();
    make_version(root.clone(), Some("Start".into())).unwrap();
    return (dir, root);
}
