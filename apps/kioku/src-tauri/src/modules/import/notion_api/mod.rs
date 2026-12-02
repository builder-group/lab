//! The import through Notion's API in the app: `kioku-interop` reads and writes, with Kioku's database engine as its
//! `Rules`; the app keeps the integration's secret (`secret.rs`), runs one import per workspace and moves the files
//! in as one version.

pub mod commands;
pub mod secret;

#[cfg(test)]
mod tests;

use super::{ImportProgress, ImportSummary};
use crate::environment::workspace;
use crate::modules::database::{definition, formula};
use crate::modules::templates::{periods, render};
use chrono::NaiveDate;
use kioku_interop::notion::api::{self, Options, Period, Rules, Source};
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

pub enum Outcome {
    Done(ImportSummary),
    /// Stopped while reading; the next import resumes
    Stopped,
}

/// Kioku's database engine, as the import asks it
pub struct Engine;

impl Rules for Engine {
    fn check_formula(&self, expression: &str) -> Result<(), String> {
        return formula::parse(expression).map(|_| ());
    }

    fn period_title(
        &self,
        template: Option<&str>,
        every: Period,
        start: NaiveDate,
        end: NaiveDate,
    ) -> String {
        let every = match every {
            Period::Day => definition::Period::Day,
            Period::Week => definition::Period::Week,
            Period::Month => definition::Period::Month,
            Period::Quarter => definition::Period::Quarter,
            Period::Year => definition::Period::Year,
        };
        let vars = render::Vars {
            span: (start, end),
            ..render::Vars::new(start, "")
        };
        return render::render(template.unwrap_or(periods::default_title(every)), &vars);
    }
}

/// Notion's API URL, or in a debug build a local server from `KIOKU_NOTION_API_URL`, for the e2e tests' stand-in
pub fn api_url() -> String {
    #[cfg(debug_assertions)]
    if let Ok(url) = std::env::var("KIOKU_NOTION_API_URL") {
        let is_local = url.starts_with("http://127.0.0.1:") || url.starts_with("http://localhost:");
        if is_local {
            return url;
        }
    }
    return api::API_URL.to_string();
}

/// How far a stopped import got, `None` without one
pub fn checkpoint(root: &Path) -> Result<Option<serde_json::Value>, String> {
    return Ok(api::checkpoint(&workspace::local_dir(root)?));
}

pub fn discard_checkpoint(root: &Path) -> Result<(), String> {
    return api::discard_checkpoint(&workspace::local_dir(root)?)
        .map_err(|e| super::error_words(&e));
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
    workspace::init(root)?;
    let local_dir = workspace::local_dir(root)?;
    let to_window = |p: kioku_interop::stage::Progress| progress(p.into());
    let outcome = api::stage(root, &local_dir, source, options, &Engine, &to_window, stop)
        .map_err(|e| super::error_words(&e))?;
    return match outcome {
        api::Outcome::Staged(staged) => Ok(Outcome::Done(super::move_in(root, *staged, progress)?)),
        api::Outcome::Stopped => Ok(Outcome::Stopped),
    };
}
