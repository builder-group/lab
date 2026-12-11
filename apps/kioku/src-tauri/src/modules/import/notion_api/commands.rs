//! The import dialog's commands for importing through Notion's API: keep the secret, start or resume, stop, and
//! start over.

use super::{secret, Outcome};
use crate::common::KiokuError;
use crate::environment::events;
use crate::environment::workspace::{self, root};
use crate::modules::import::{ImportProgress, ImportSummary};
use kioku_interop::notion::api::Http;
use kioku_interop::notion::api::{Options, Source};
use serde::Serialize;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

/// The import running in a workspace, by its stop flag, kept in the workspace's entry of the registry, so one folder
/// however its path is written runs one import
#[derive(Default)]
struct Running(Mutex<Option<Arc<AtomicBool>>>);

/// How far the running import is, so a window that opens or reloads while it runs shows its phase and count before
/// the next `import-progress` event
#[derive(Default)]
struct LastProgress(Mutex<Option<ImportProgress>>);

fn last_progress(root: &Path) -> Option<ImportProgress> {
    let last = workspace::get(root).state::<LastProgress>();
    let guard = last.0.lock().unwrap_or_else(|e| e.into_inner());
    return guard.clone();
}

fn set_last_progress(root: &Path, progress: Option<ImportProgress>) {
    let last = workspace::get(root).state::<LastProgress>();
    *last.0.lock().unwrap_or_else(|e| e.into_inner()) = progress;
}

/// What the last import that finished in this run of the app made, so a window that reloaded while it ran still
/// hears how it ended
#[derive(Default)]
struct LastSummary(Mutex<Option<ImportSummary>>);

fn last_summary(root: &Path) -> Option<ImportSummary> {
    let last = workspace::get(root).state::<LastSummary>();
    let guard = last.0.lock().unwrap_or_else(|e| e.into_inner());
    return guard.clone();
}

fn set_last_summary(root: &Path, summary: Option<ImportSummary>) {
    let last = workspace::get(root).state::<LastSummary>();
    *last.0.lock().unwrap_or_else(|e| e.into_inner()) = summary;
}

fn running<T>(root: &Path, work: impl FnOnce(&mut Option<Arc<AtomicBool>>) -> T) -> T {
    let running = workspace::get(root).state::<Running>();
    let mut guard = running.0.lock().unwrap_or_else(|e| e.into_inner());
    return work(&mut guard);
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NotionApiStatus {
    /// Whether a secret was given, is in the environment or in the Keychain; the secret itself never leaves Rust
    pub has_secret: bool,
    pub is_running: bool,
    /// How far the running import is, `None` while none runs or before its first step
    pub progress: Option<ImportProgress>,
    /// Pages read by an import that was stopped, `None` without one
    pub stopped_at: Option<usize>,
    /// What the last import that finished in this run of the app made, `None` before one did
    pub finished: Option<ImportSummary>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NotionApiOutcome {
    /// Stopped while reading; the next import resumes
    pub is_stopped: bool,
    pub summary: Option<ImportSummary>,
}

/// Whether there is a secret, and whether an import runs or was stopped. Each window asks as it opens, so it never
/// reads the secret, which macOS would ask the person to allow.
#[tauri::command(async)]
#[specta::specta]
pub fn notion_api_status(root_path: String) -> Result<NotionApiStatus, KiokuError> {
    let root = root(&root_path)?;
    let is_running = running(&root, |r| r.is_some());
    let checkpoint = match is_running {
        true => None,
        false => super::checkpoint(&root).map_err(KiokuError::git)?,
    };
    let stopped_at = checkpoint.map(|c| c["pages"].as_u64().unwrap_or(0) as usize);
    return Ok(NotionApiStatus {
        has_secret: secret::is_kept(),
        is_running,
        progress: is_running.then(|| last_progress(&root)).flatten(),
        stopped_at,
        finished: last_summary(&root),
    });
}

/// Keeps the integration's secret in the Keychain. Async, as the Keychain can wait on the person allowing it.
#[tauri::command(async)]
#[specta::specta]
pub fn notion_api_save_secret(secret: String) -> Result<(), KiokuError> {
    return Ok(secret::save(&secret)?);
}

/// Imports everything shared with the integration, resuming a stopped import, and saves it as one version.
/// Reports how far it is as `import-progress` events.
#[tauri::command(async)]
#[specta::specta]
pub fn notion_api_import(root_path: String) -> Result<NotionApiOutcome, KiokuError> {
    let root = root(&root_path)?;
    let Some(secret) = secret::load() else {
        return Err(KiokuError::invalid("Add the integration's secret first"));
    };
    let stop = Arc::new(AtomicBool::new(false));
    set_last_summary(&root, None);
    let is_new = running(&root, |r| {
        if r.is_some() {
            return false;
        }
        *r = Some(stop.clone());
        return true;
    });
    if !is_new {
        return Err(KiokuError::invalid(
            "An import from Notion is already running",
        ));
    }
    let transport = Box::new(Http::new(secret, &super::api_url(), rate(), stop.clone()));
    let progress = |p: ImportProgress| {
        set_last_progress(&root, Some(p.clone()));
        events::emit(&p);
    };
    let result = super::import(
        &root,
        Source::Live(transport),
        Options::default(),
        &progress,
        stop,
    );
    running(&root, |r| *r = None);
    set_last_progress(&root, None);
    return match result? {
        Outcome::Done(summary) => {
            set_last_summary(&root, Some(summary.clone()));
            Ok(NotionApiOutcome {
                is_stopped: false,
                summary: Some(summary),
            })
        }
        Outcome::Stopped => Ok(NotionApiOutcome {
            is_stopped: true,
            summary: None,
        }),
    };
}

/// Requests per second: Notion's average for most plans, or more from `KIOKU_NOTION_RATE` for Business plans
fn rate() -> f64 {
    return std::env::var("KIOKU_NOTION_RATE")
        .ok()
        .and_then(|r| r.parse().ok())
        .unwrap_or(3.0);
}

/// Stops a running import after the requests on their way; what was read is kept for the next one
#[tauri::command]
#[specta::specta]
pub fn notion_api_stop(root_path: String) -> Result<(), KiokuError> {
    running(&root(&root_path)?, |r| {
        if let Some(stop) = r {
            stop.store(true, Ordering::SeqCst);
        }
    });
    return Ok(());
}

/// Forgets a stopped import, so the next one starts over. Async, as removing a big checkpoint takes a while.
#[tauri::command(async)]
#[specta::specta]
pub fn notion_api_start_over(root_path: String) -> Result<(), KiokuError> {
    let root = root(&root_path)?;
    if running(&root, |r| r.is_some()) {
        return Err(KiokuError::invalid("Stop the import first"));
    }
    return Ok(super::discard_checkpoint(&root)?);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing::workspace;

    #[test]
    fn a_folder_written_with_or_without_a_trailing_slash_runs_one_import() {
        let (_dir, root) = workspace();
        let slashed = format!("{root}/");
        let stop = Arc::new(AtomicBool::new(false));
        running(Path::new(&root), |r| *r = Some(stop.clone()));

        assert!(notion_api_status(slashed.clone()).unwrap().is_running);
        assert!(notion_api_start_over(slashed.clone()).is_err());
        notion_api_stop(slashed).unwrap();
        assert!(stop.load(Ordering::SeqCst));
    }
}
