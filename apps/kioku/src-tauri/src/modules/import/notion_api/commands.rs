//! The import dialog's commands for importing through Notion's API: keep the secret, start or resume, stop, and
//! start over.

use super::client::Http;
use super::{secret, Outcome, Source};
use crate::common::KiokuError;
use crate::environment::events;
use crate::environment::workspace::root;
use crate::modules::import::ImportSummary;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

/// Running imports by workspace, to stop them
static RUNNING: Mutex<Option<HashMap<String, Arc<AtomicBool>>>> = Mutex::new(None);

fn running<T>(work: impl FnOnce(&mut HashMap<String, Arc<AtomicBool>>) -> T) -> T {
    let mut guard = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    return work(guard.get_or_insert_with(HashMap::new));
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NotionApiStatus {
    /// Whether a secret is in the Keychain or the environment; the secret itself never leaves Rust
    pub has_secret: bool,
    pub is_running: bool,
    /// Pages read by an import that was stopped, `None` without one
    pub stopped_at: Option<usize>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NotionApiOutcome {
    /// Stopped while reading; the next import resumes
    pub is_stopped: bool,
    pub summary: Option<ImportSummary>,
}

#[tauri::command]
#[specta::specta]
pub fn notion_api_status(root_path: String) -> Result<NotionApiStatus, KiokuError> {
    let root = root(&root_path)?;
    let is_running = running(|r| r.contains_key(&root_path));
    let stopped_at = (!is_running)
        .then(|| super::checkpoint(&root))
        .flatten()
        .map(|c| c["pages"].as_u64().unwrap_or(0) as usize);
    return Ok(NotionApiStatus {
        has_secret: secret::load().is_some(),
        is_running,
        stopped_at,
    });
}

/// Keeps the integration's secret in the Keychain
#[tauri::command]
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
    let is_new = running(|r| {
        if r.contains_key(&root_path) {
            return false;
        }
        r.insert(root_path.clone(), stop.clone());
        return true;
    });
    if !is_new {
        return Err(KiokuError::invalid(
            "An import from Notion is already running",
        ));
    }
    let transport = Box::new(Http::new(secret, &Http::base_url(), rate(), stop.clone()));
    let progress = |p| events::emit(&p);
    let result = super::import(
        &root,
        Source::Live(transport),
        super::Options::default(),
        &progress,
        stop,
    );
    running(|r| r.remove(&root_path));
    return match result? {
        Outcome::Done(summary) => Ok(NotionApiOutcome {
            is_stopped: false,
            summary: Some(summary),
        }),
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
    running(|r| {
        if let Some(stop) = r.get(&root_path) {
            stop.store(true, Ordering::SeqCst);
        }
    });
    return Ok(());
}

/// Forgets a stopped import, so the next one starts over
#[tauri::command]
#[specta::specta]
pub fn notion_api_start_over(root_path: String) -> Result<(), KiokuError> {
    let root = root(&root_path)?;
    if running(|r| r.contains_key(&root_path)) {
        return Err(KiokuError::invalid("Stop the import first"));
    }
    return Ok(super::discard_checkpoint(&root)?);
}
