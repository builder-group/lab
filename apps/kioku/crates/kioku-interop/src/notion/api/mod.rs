//! Imports a Notion workspace through Notion's public API, which has what the Markdown export leaves out: icons and
//! covers, toggles and toggle headings, callout icons and colors, text and block colors, columns, linked views
//! with their filters, sorts and layout, property types with their options, relations, rollups, formulas,
//! templates and date mentions.
//!
//! An import reads, then writes:
//!
//! 1. **Reading** walks everything shared with the integration, or one page and what's under it, see `fetch.rs`.
//!    Every answer is recorded in the workspace's local folder, see `store.rs`, so a stopped import resumes where
//!    it was, asking Notion only for what it doesn't have.
//! 2. **Writing** lays the pages and databases out as files, see `build.rs`, in a staging folder, for the caller to
//!    move into the workspace as one version, like the export's import.
//!
//! `record` runs the reading alone into a folder, so recorded answers can be imported again without Notion, as
//! `Source::Replay`.
//!
//! What a database's formulas read and how a repeat names its pages belong to Kioku's database engine, which the
//! import asks through `Rules`.

mod blocks;
mod build;
mod client;
mod fetch;
mod period_titles;
mod schema;
mod store;
mod views;

#[cfg(test)]
mod tests;

pub use build::Zone;
pub use client::{ApiError, Http, Secret, Transport, API_URL};
pub use fetch::Start;

use crate::stage::{Files, Progress, Staged};
use crate::{ImportError, Phase};
use build::Build;
use chrono::NaiveDate;
use serde_json::json;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;
use store::{Api, Reuse, Store};

/// Where answers come from
pub enum Source {
    /// Notion, with the integration's secret
    Live(Box<dyn Transport>),
    /// A folder `record` wrote, or a test's fixture
    Replay(PathBuf),
}

/// How an import through the API runs
pub struct Options {
    /// What it reads: everything shared with the integration, or one page and what's under it
    pub start: Start,
    /// How many requests run side by side
    pub threads: usize,
    /// The time zone Notion's times are written in
    pub zone: Zone,
}

impl Default for Options {
    fn default() -> Options {
        Options {
            start: Start::Shared,
            threads: 3,
            zone: Zone::Local,
        }
    }
}

/// How an import through the API ended
pub enum Outcome {
    /// Read and written, ready to move in
    Staged(Box<Staged>),
    /// Stopped while reading; the next import resumes
    Stopped,
}

/// How often a repeating template makes its page, the workspace format's
pub use kioku_format::database::Period;

/// What the import asks of Kioku's database engine, which the app owns
pub trait Rules: Sync {
    /// `Err` saying why when Kioku's formulas can't read `expression`
    fn check_formula(&self, expression: &str) -> Result<(), String>;

    /// The title a repeat by `every` gives the page of the period from `start` to `end`: its `title:` template filled
    /// in, or Kioku's own title for such a page when `template` is `None`. `{{date:…}}` is the period's first day.
    fn period_title(
        &self,
        template: Option<&str>,
        every: Period,
        start: NaiveDate,
        end: NaiveDate,
    ) -> String;
}

/// The folder in the workspace's local folder `local_dir` holding a running or stopped import's recorded answers
/// and progress
pub fn checkpoint_dir(local_dir: &Path) -> PathBuf {
    local_dir.join("notion-api")
}

/// How far a stopped import got, `None` without one
pub fn checkpoint(local_dir: &Path) -> Option<serde_json::Value> {
    let text = fs::read_to_string(checkpoint_dir(local_dir).join("progress.json")).ok()?;
    serde_json::from_str(&text).ok()
}

/// Forgets a stopped import's recorded answers, so the next import starts again
pub fn discard_checkpoint(local_dir: &Path) -> Result<(), ImportError> {
    let dir = checkpoint_dir(local_dir);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(ImportError::io(&dir))?;
    }
    Ok(())
}

fn start_json(start: &Start) -> serde_json::Value {
    match start {
        Start::Shared => serde_json::Value::Null,
        Start::Root(root) => json!(root),
    }
}

fn start_of(value: &serde_json::Value) -> Start {
    match value.as_str() {
        Some(root) => Start::Root(root.to_string()),
        None => Start::Shared,
    }
}

/// Reads from `source` and writes the workspace at `root`'s new files into a staging folder in `local_dir`, the
/// workspace's local folder, to move in with `Staged::move_in`, which also forgets a live import's recorded answers.
/// A stop while reading returns `Outcome::Stopped` and keeps what was read for the next import.
pub fn stage(
    root: &Path,
    local_dir: &Path,
    source: Source,
    options: Options,
    rules: &dyn Rules,
    progress: &(dyn Fn(Progress) + Sync),
    stop: Arc<AtomicBool>,
) -> Result<Outcome, ImportError> {
    let started = Instant::now();
    let checkpoint_dir = checkpoint_dir(local_dir);
    let (dir, transport, start) = match source {
        Source::Live(transport) => {
            // A stopped import resumes from where it started
            let start = checkpoint(local_dir)
                .map(|c| start_of(&c["start"]))
                .unwrap_or(options.start.clone());
            (checkpoint_dir.clone(), Some(transport), start)
        }
        Source::Replay(dir) => {
            let start = fs::read_to_string(dir.join("recording.json"))
                .ok()
                .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
                .map(|r| start_of(&r["start"]))
                .unwrap_or(options.start.clone());
            (dir, None, start)
        }
    };
    let is_live = transport.is_some();
    let store_dir = if is_live {
        dir.join("store")
    } else {
        dir.clone()
    };
    let save_progress = |walked: usize, found: usize, requests: usize| {
        if !is_live {
            return;
        }
        let record = json!({ "start": start_json(&start), "pages": walked, "found": found, "requests": requests });
        let _ = fs::write(dir.join("progress.json"), record.to_string());
    };
    let store = Store::open(&store_dir)?;
    let recorded = store.recorded();
    let api = Api::new(store, transport, stop.clone());
    save_progress(0, 0, recorded);
    progress(Progress {
        phase: Phase::ReadingPages,
        done: 0,
        total: 0,
        requests: recorded,
    });
    let shown = std::sync::Mutex::new((Instant::now(), Phase::ReadingPages, Instant::now()));
    let tick = |p: &fetch::Progress| {
        let mut shown = shown.lock().unwrap_or_else(|e| e.into_inner());
        let (last, phase, since) = &mut *shown;
        if last.elapsed().as_millis() < 250 {
            return;
        }
        *last = Instant::now();
        // A phase shows for a second at least, so threads doing different work don't make it flicker
        let next = reading_phase(p, &api);
        if next != *phase && since.elapsed().as_millis() >= 1000 {
            *phase = next;
            *since = Instant::now();
        }
        let walked = p.walked.load(Ordering::Relaxed);
        let found = p.found.load(Ordering::Relaxed);
        let requests =
            recorded + api.sent.load(Ordering::Relaxed) + api.downloaded.load(Ordering::Relaxed);
        progress(Progress {
            phase: *phase,
            done: walked,
            total: found,
            requests,
        });
        save_progress(walked, found, requests);
    };
    let walk = fetch::Walk::new(&api, None);
    let model = match walk.run(&start, options.threads, &tick) {
        Ok(model) => model,
        Err(ApiError::Stopped) => return Ok(Outcome::Stopped),
        Err(error) => return Err(ImportError::Api(error)),
    };
    let failed_files = api.failed_files.lock().map(|f| f.len()).unwrap_or(0);
    drop(api);

    // Writing reads only what was recorded
    let offline = Api::new(Store::open(&store_dir)?, None, stop);
    let files = Files::create(local_dir)?;
    let mut build = Build::new(root, &offline, &model, files, options.zone, rules);
    build.run(&|p| progress(p))?;
    build.report(&model.missing, failed_files)?;
    let (files, summary) = build.finish();
    let staged = Staged::new(files, summary, started);
    Ok(Outcome::Staged(Box::new(match is_live {
        true => staged.removing(checkpoint_dir),
        false => staged,
    })))
}

/// What the walk is mostly waiting on: files once downloads are as many as the pages being read, views and
/// linked databases once only those are left, pages otherwise
fn reading_phase(progress: &fetch::Progress, api: &Api) -> Phase {
    let pages = progress.reading_pages.load(Ordering::Relaxed);
    let views = progress.reading_views.load(Ordering::Relaxed);
    let downloads = api.downloading.load(Ordering::Relaxed);
    if downloads > 0 && downloads * 2 >= pages {
        return Phase::DownloadingFiles;
    }
    if pages == 0 && views > 0 {
        return Phase::ReadingViews;
    }
    Phase::ReadingPages
}

/// Reads from Notion into `out`, so its answers can be imported again without Notion. A run into a folder recorded
/// before asks Notion again for what's shared and for data sources' rows, and reuses the rest; `fresh` asks for
/// everything again.
pub fn record(
    out: &Path,
    transport: Box<dyn Transport>,
    start: &Start,
    max_pages: Option<usize>,
    fresh: bool,
    progress: &(dyn Fn(usize, usize) + Sync),
) -> Result<serde_json::Value, ImportError> {
    let store = Store::open(out)?;
    let recording = json!({ "start": start_json(start), "maxPages": max_pages, "apiVersion": client::API_VERSION });
    let file = out.join("recording.json");
    fs::write(&file, recording.to_string()).map_err(ImportError::io(&file))?;
    let reuse = if fresh {
        Reuse::None
    } else {
        Reuse::AllButLists
    };
    let api = Api::new(store, Some(transport), Arc::new(AtomicBool::new(false))).reusing(reuse);
    let walk = fetch::Walk::new(&api, max_pages);
    let tick = |p: &fetch::Progress| {
        progress(
            p.walked.load(Ordering::Relaxed),
            p.found.load(Ordering::Relaxed),
        );
    };
    let model = walk.run(start, 3, &tick).map_err(ImportError::Api)?;
    let failed: Vec<String> = api
        .failed_files
        .lock()
        .map(|f| f.iter().map(|(k, why)| format!("{k}: {why}")).collect())
        .unwrap_or_default();
    Ok(json!({
        "pages": model.pages.len(),
        "databases": model.databases.len(),
        "dataSources": model.data_sources.len(),
        "views": model.views.values().map(Vec::len).sum::<usize>(),
        "requests": api.sent.load(Ordering::Relaxed),
        "replayed": api.replayed.load(Ordering::Relaxed),
        "notShared": model.missing.len(),
        "filesNotDownloaded": failed,
    }))
}

/// A page's id from its id or its Notion URL
pub fn page_id(text: &str) -> Option<String> {
    super::ids::find_id(text.trim())
}
