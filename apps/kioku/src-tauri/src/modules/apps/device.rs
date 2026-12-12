//! What one app keeps on this device for one workspace beside the person's Allow: the secrets the person gave it, and
//! its jobs' setup and runs. It is `apps/<workspace>/<app id>.json` in the app's own folder (`app::state_dir`), in
//! Application Support, so it is never in the workspace, its versions or its sync, nor in the checkout's git folder,
//! which travels with a copy of the repository. The Keychain would keep a secret safer, but asks the person whenever
//! a build it doesn't know reads it; see docs/decisions/apps.md.
//!
//! - **The app's settings**, those its parts share, by key: a database's folder, or a value.
//! - **Secrets** by their manifest's name. Only Rust reads them, to put one into a request the app makes to the
//!   secret's origin, see `fetch`; the window learns only whether each is set.
//! - **Jobs** by name: the databases the person connected each to, by the manifest's key, its settings' values, and
//!   its runs: the last one, how many failed in a row, whether it is off, and an agent's request to run it.
//!
//! A write takes the process's lock and writes a new file it renames over the old, so a reader never sees half of
//! one. `kioku mcp`, another process, writes only a run's request.

use crate::environment::configs::app;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const VERSION: u32 = 1;

/// One app's state on this device for one workspace
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceState {
    #[serde(default)]
    pub version: u32,
    /// The values of the app's shared settings by key, a database's by its folder; secrets apart
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub settings: Map<String, Value>,
    /// The secrets' values by name
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub secrets: BTreeMap<String, String>,
    /// Each job's setup and runs by name
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub jobs: BTreeMap<String, JobRecord>,
}

/// One job's setup and runs on this device
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobRecord {
    /// The databases the person connected it to, by folder under the manifest's key
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub databases: BTreeMap<String, String>,
    /// Its settings' values by key, as a block's data holds them
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub settings: Map<String, Value>,
    /// Whether it is off: the person turned it off, or it failed too often
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub off: bool,
    /// How many of its runs failed in a row
    #[serde(default, skip_serializing_if = "is_zero")]
    pub failures: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last: Option<LastRun>,
    /// When an agent asked for a run, in milliseconds since 1970; the next look for due jobs runs it
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requested: Option<i64>,
}

fn is_zero(n: &u32) -> bool {
    return *n == 0;
}

/// How a job's last run went
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LastRun {
    /// When it started, in milliseconds since 1970 by the window's clock
    #[specta(type = f64)]
    pub at: i64,
    /// What ran it: `schedule`, `change`, `manual` or `agent`
    pub trigger: String,
    pub ok: bool,
    /// What it did, or why it failed
    pub message: String,
    /// How many rows it changed or added
    pub writes: u32,
}

static LOCK: Mutex<()> = Mutex::new(());

/// The folder of a workspace's apps' states on this device: its folder's name and a hash of its path, so two
/// workspaces of one name keep theirs apart
fn folder(root: &Path) -> PathBuf {
    let path = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    let mut hash = sha1_smol::Sha1::new();
    hash.update(path.to_string_lossy().as_bytes());
    let digest = hash.digest().to_string();
    let name: String = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '_'
            }
        })
        .take(40)
        .collect();
    return app::state_dir()
        .join("apps")
        .join(format!("{name}-{}", &digest[..12]));
}

fn file(root: &Path, id: &str) -> PathBuf {
    return folder(root).join(format!("{id}.json"));
}

/// The app's state, empty when there is none or it doesn't read
pub fn read(root: &Path, id: &str) -> DeviceState {
    return fs::read_to_string(file(root, id))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
}

/// Changes the app's state under the process's lock: reads it, lets `change` change it, and writes it
pub fn change<T>(
    root: &Path,
    id: &str,
    change: impl FnOnce(&mut DeviceState) -> T,
) -> Result<T, String> {
    let _held = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut state = read(root, id);
    let answer = change(&mut state);
    state.version = VERSION;
    let path = file(root, id);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Can't keep the app's state: {e}"))?;
    }
    let text = serde_json::to_string_pretty(&state).map_err(|e| e.to_string())?;
    let step = path.with_extension(format!("json.{}", std::process::id()));
    fs::write(&step, text).map_err(|e| format!("Can't keep the app's state: {e}"))?;
    restrict(&step);
    fs::rename(&step, &path).map_err(|e| format!("Can't keep the app's state: {e}"))?;
    return Ok(answer);
}

/// Only the person's account reads the file, since it may hold secrets
fn restrict(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
}

/// Forgets everything the app kept on this device, as removing it does
pub fn forget(root: &Path, id: &str) {
    let _held = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _ = fs::remove_file(file(root, id));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_an_apps_state_per_workspace_outside_it_and_forgets_it() {
        let dir = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        change(dir.path(), "example.github", |state| {
            state
                .secrets
                .insert("GITHUB_TOKEN".into(), "test-token".into());
        })
        .unwrap();
        assert_eq!(
            read(dir.path(), "example.github").secrets["GITHUB_TOKEN"],
            "test-token"
        );
        assert!(read(other.path(), "example.github").secrets.is_empty());
        assert!(!file(dir.path(), "example.github").starts_with(dir.path()));
        forget(dir.path(), "example.github");
        assert!(read(dir.path(), "example.github").secrets.is_empty());
    }
}
