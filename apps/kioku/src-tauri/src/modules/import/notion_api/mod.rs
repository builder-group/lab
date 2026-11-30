//! Imports a Notion workspace through Notion's public API, which has what the Markdown export leaves out: icons and
//! covers, toggles and toggle headings, callout icons and colours, text and block colours, columns, linked views
//! with their filters, sorts and layout, property types with their options, relations, rollups, formulas,
//! templates and date mentions.
//!
//! An import reads, then writes:
//!
//! 1. **Reading** walks everything shared with the integration, or one page and what's under it, see `fetch.rs`.
//!    Every answer is recorded in the workspace's local folder, see `store.rs`, so a stopped import resumes where
//!    it was, asking Notion only for what it doesn't have.
//! 2. **Writing** lays the pages and databases out as files, see `build.rs`, in a staging folder, and moves them
//!    into the workspace as one version, like the export's import.
//!
//! `kioku notion-record` runs the reading alone into a folder, so recorded answers can be imported again without
//! Notion, with `kioku import-notion-api --replay`.

mod blocks;
mod build;
mod client;
pub mod commands;
mod fetch;
mod period_titles;
mod schema;
mod secret;
mod store;
mod views;

#[cfg(test)]
mod tests;

use super::{ImportProgress, ImportSummary, Staging};
use build::{Build, Zone};
use client::{ApiError, Http, Transport};
use fetch::{Start, Walk};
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
    /// A folder `kioku notion-record` wrote, or a test's fixture
    Replay(PathBuf),
}

pub struct Options {
    pub start: Start,
    pub threads: usize,
    pub zone: Zone,
}

impl Default for Options {
    fn default() -> Options {
        return Options {
            start: Start::Shared,
            threads: 3,
            zone: Zone::Local,
        };
    }
}

pub enum Outcome {
    Done(ImportSummary),
    /// Stopped while reading; the next import resumes
    Stopped,
}

/// The folder holding a running or stopped import's recorded answers and progress
pub fn checkpoint_dir(root: &Path) -> Result<PathBuf, String> {
    return Ok(crate::environment::workspace::local_dir(root)?.join("notion-api"));
}

/// How far a stopped import got, `None` without one
pub fn checkpoint(root: &Path) -> Result<Option<serde_json::Value>, String> {
    let Ok(text) = fs::read_to_string(checkpoint_dir(root)?.join("progress.json")) else {
        return Ok(None);
    };
    return Ok(serde_json::from_str(&text).ok());
}

pub fn discard_checkpoint(root: &Path) -> Result<(), String> {
    let dir = checkpoint_dir(root)?;
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| format!("Can't remove the stopped import: {e}"))?;
    }
    return Ok(());
}

fn start_json(start: &Start) -> serde_json::Value {
    return match start {
        Start::Shared => serde_json::Value::Null,
        Start::Root(root) => json!(root),
    };
}

fn start_of(value: &serde_json::Value) -> Start {
    return match value.as_str() {
        Some(root) => Start::Root(root.to_string()),
        None => Start::Shared,
    };
}

/// Reads from `source` and imports into the workspace at `root` as one version. A stop while reading returns
/// `Outcome::Stopped` and keeps what was read for the next import.
pub fn import(
    root: &Path,
    source: Source,
    options: Options,
    progress: &(dyn Fn(ImportProgress) + Sync),
    stop: Arc<AtomicBool>,
) -> Result<Outcome, String> {
    let started = Instant::now();
    crate::environment::workspace::init(root)?;
    let (dir, transport, start) = match source {
        Source::Live(transport) => {
            let dir = checkpoint_dir(root)?;
            // A stopped import resumes from where it started
            let start = checkpoint(root)?
                .map(|c| start_of(&c["start"]))
                .unwrap_or(options.start.clone());
            (dir, Some(transport), start)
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
    progress(ImportProgress {
        phase: READING_PAGES,
        done: 0,
        total: 0,
        requests: recorded,
    });
    let shown = std::sync::Mutex::new((Instant::now(), READING_PAGES, Instant::now()));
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
        progress(ImportProgress {
            phase,
            done: walked,
            total: found,
            requests,
        });
        save_progress(walked, found, requests);
    };
    let walk = Walk::new(&api, None);
    let model = match walk.run(&start, options.threads, &tick) {
        Ok(model) => model,
        Err(ApiError::Stopped) => return Ok(Outcome::Stopped),
        Err(error) => return Err(error.to_string()),
    };
    let failed_files = api.failed_files.lock().map(|f| f.len()).unwrap_or(0);
    drop(api);

    // Writing reads only what was recorded
    let offline = Api::new(Store::open(&store_dir)?, None, stop);
    let staging = Staging::path_for(root)?;
    let _staging = Staging::create(&staging)?;
    let mut build = Build::new(root, &offline, &model, staging.clone(), options.zone);
    build.run(&|p| progress(p))?;
    build.report(&model.missing, failed_files)?;
    progress(ImportProgress {
        phase: "Saving a version",
        done: 0,
        total: 0,
        requests: 0,
    });
    super::move_in(root, &staging, &build.written, "Import from Notion")?;
    if is_live {
        let _ = discard_checkpoint(root);
    }
    let mut summary = build.summary.clone();
    summary.seconds = started.elapsed().as_secs_f64();
    return Ok(Outcome::Done(summary));
}

const READING_PAGES: &str = "Reading pages";

/// What the walk is mostly waiting on: files once downloads are as many as the pages being read, views and
/// linked databases once only those are left, pages otherwise
fn reading_phase(progress: &fetch::Progress, api: &Api) -> &'static str {
    let pages = progress.reading_pages.load(Ordering::Relaxed);
    let views = progress.reading_views.load(Ordering::Relaxed);
    let downloads = api.downloading.load(Ordering::Relaxed);
    if downloads > 0 && downloads * 2 >= pages {
        return "Downloading files";
    }
    if pages == 0 && views > 0 {
        return "Reading views and linked databases";
    }
    return READING_PAGES;
}

/// A progress line for the terminal, such as "Reading pages · 4770 of 5287 · 12034 requests"
fn progress_line(progress: &ImportProgress) -> String {
    let mut line = progress.phase.to_string();
    if progress.total > 0 {
        line.push_str(&format!(" · {} of {}", progress.done, progress.total));
    }
    if progress.requests > 0 {
        line.push_str(&format!(" · {} requests", progress.requests));
    }
    return line;
}

/// Reads from Notion into `out`, for `kioku notion-record`. A run into a folder recorded before asks Notion again
/// for what's shared and for data sources' rows, and reuses the rest; `fresh` asks for everything again.
pub fn record(
    out: &Path,
    transport: Box<dyn Transport>,
    start: &Start,
    max_pages: Option<usize>,
    fresh: bool,
    progress: &(dyn Fn(usize, usize) + Sync),
) -> Result<serde_json::Value, String> {
    let store = Store::open(out)?;
    let recording = json!({ "start": start_json(start), "maxPages": max_pages, "apiVersion": client::API_VERSION });
    fs::write(out.join("recording.json"), recording.to_string()).map_err(|e| e.to_string())?;
    let reuse = if fresh {
        Reuse::None
    } else {
        Reuse::AllButLists
    };
    let api = Api::new(store, Some(transport), Arc::new(AtomicBool::new(false))).reusing(reuse);
    let walk = Walk::new(&api, max_pages);
    let tick = |p: &fetch::Progress| {
        progress(
            p.walked.load(Ordering::Relaxed),
            p.found.load(Ordering::Relaxed),
        );
    };
    let model = walk.run(start, 3, &tick).map_err(|e| e.to_string())?;
    let failed: Vec<String> = api
        .failed_files
        .lock()
        .map(|f| f.iter().map(|(k, why)| format!("{k}: {why}")).collect())
        .unwrap_or_default();
    return Ok(json!({
        "pages": model.pages.len(),
        "databases": model.databases.len(),
        "dataSources": model.data_sources.len(),
        "views": model.views.values().map(Vec::len).sum::<usize>(),
        "requests": api.sent.load(Ordering::Relaxed),
        "replayed": api.replayed.load(Ordering::Relaxed),
        "notShared": model.missing.len(),
        "filesNotDownloaded": failed,
    }));
}

/// A page's id from its id or its Notion URL
fn root_id(text: &str) -> Option<String> {
    return super::names::find_id(text.trim());
}

fn flag<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
    let at = args.iter().position(|a| a == name)?;
    return args.get(at + 1).map(String::as_str);
}

fn live(stop: Arc<AtomicBool>, rate: f64) -> Result<Box<dyn Transport>, String> {
    let Some(secret) = secret::load() else {
        return Err(format!(
            "No integration secret: set {} or add it in Kioku's import dialog",
            secret::ENV
        ));
    };
    return Ok(Box::new(Http::new(secret, &Http::base_url(), rate, stop)));
}

/// `kioku notion-record --out <folder> [--root <page id or URL>] [--max-pages N] [--rate N] [--fresh]`: records
/// Notion's answers as JSON files for tests and replays, with the secret from `NOTION_INTEGRATION_TOKEN` or the
/// Keychain
pub fn run_record_cli(args: &[String]) -> i32 {
    let Some(out) = flag(args, "--out") else {
        eprintln!("Usage: kioku notion-record --out <folder> [--root <page id or URL>] [--max-pages N] [--rate N] [--fresh]");
        return 2;
    };
    let start = match flag(args, "--root") {
        Some(root) => match root_id(root) {
            Some(id) => Start::Root(id),
            None => {
                eprintln!("{root} isn't a Notion page's id or URL");
                return 2;
            }
        },
        None => Start::Shared,
    };
    let max_pages = flag(args, "--max-pages").and_then(|n| n.parse().ok());
    let rate = flag(args, "--rate")
        .and_then(|n| n.parse().ok())
        .unwrap_or(3.0);
    let transport = match live(Arc::new(AtomicBool::new(false)), rate) {
        Ok(transport) => transport,
        Err(message) => {
            eprintln!("{message}");
            return 1;
        }
    };
    let progress = |walked: usize, found: usize| eprint!("\rRead {walked} of {found} pages");
    let fresh = args.iter().any(|a| a == "--fresh");
    return match record(
        Path::new(out),
        transport,
        &start,
        max_pages,
        fresh,
        &progress,
    ) {
        Ok(summary) => {
            eprintln!();
            println!(
                "{}",
                serde_json::to_string_pretty(&summary).unwrap_or_default()
            );
            0
        }
        Err(message) => {
            eprintln!("\n{message}");
            1
        }
    };
}

/// `kioku import-notion-api <workspace> [--root <page id or URL>] [--replay <folder>] [--rate N]`: imports from Notion,
/// or from answers `kioku notion-record` recorded, and prints the summary as JSON
pub fn run_import_cli(args: &[String]) -> i32 {
    let Some(workspace) = args.first().filter(|a| !a.starts_with("--")) else {
        eprintln!("Usage: kioku import-notion-api <workspace folder> [--root <page id or URL>] [--replay <folder>] [--rate N]");
        return 2;
    };
    let stop = Arc::new(AtomicBool::new(false));
    let rate = flag(args, "--rate")
        .and_then(|n| n.parse().ok())
        .unwrap_or(3.0);
    let source = match flag(args, "--replay") {
        Some(dir) => Source::Replay(PathBuf::from(dir)),
        None => match live(stop.clone(), rate) {
            Ok(transport) => Source::Live(transport),
            Err(message) => {
                eprintln!("{message}");
                return 1;
            }
        },
    };
    let start = flag(args, "--root")
        .and_then(root_id)
        .map(Start::Root)
        .unwrap_or(Start::Shared);
    let result = crate::modules::workspace::open(workspace.clone())
        .map_err(|e| e.to_string())
        .and_then(|_| {
            let root = crate::environment::workspace::root(workspace).map_err(|e| e.to_string())?;
            let last_phase = std::sync::Mutex::new("");
            // One line per phase, rewritten in place as its counts change
            let progress = |p: ImportProgress| {
                let mut last = last_phase.lock().unwrap_or_else(|e| e.into_inner());
                if !last.is_empty() && *last != p.phase {
                    eprintln!();
                }
                *last = p.phase;
                eprint!("\r\x1b[2K{}", progress_line(&p));
            };
            let options = Options {
                start,
                ..Options::default()
            };
            let outcome = import(&root, source, options, &progress, stop);
            // Ends the progress line
            eprintln!();
            return outcome;
        });
    return match result {
        Ok(Outcome::Done(summary)) => {
            println!(
                "{}",
                serde_json::to_string_pretty(&summary).unwrap_or_default()
            );
            0
        }
        Ok(Outcome::Stopped) => {
            eprintln!("Stopped; run again to resume");
            1
        }
        Err(message) => {
            eprintln!("{message}");
            1
        }
    };
}
