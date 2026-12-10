//! The Notion imports in the app: `kioku-interop` reads Notion and writes the files into a staging folder, and this
//! module moves them in as one version under the workspace's lock, keeps the index and the trust record current,
//! and gives the window its commands and its `import-progress` events. Through Notion's API in `notion_api`, with
//! the integration's secret and Kioku's database engine.

pub mod commands;
pub mod notion_api;

#[cfg(test)]
mod tests;

use crate::environment::workspace;
use crate::modules::{files, history};
use kioku_format::names::{file_name, NameStyle};
use kioku_interop::stage::{Progress, Staged, Summary, REPORT_TITLE};
use kioku_interop::{ImportError, Phase};
use serde::Serialize;
use std::path::Path;

/// The report a Notion import writes at the workspace's top level, which is about the import rather than the
/// person's notes, so search leaves it out
pub fn report_page() -> String {
    return format!("{}.md", file_name(REPORT_TITLE, NameStyle::Slug));
}

/// How far a running import is, sent to the window as `import-progress` events
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct ImportProgress {
    pub phase: &'static str,
    pub done: usize,
    pub total: usize,
    /// Requests sent to Notion and files downloaded so far, resumed runs' included; 0 where nothing is asked
    pub requests: usize,
}

impl From<Progress> for ImportProgress {
    fn from(progress: Progress) -> ImportProgress {
        return ImportProgress {
            phase: phase_words(progress.phase),
            done: progress.done,
            total: progress.total,
            requests: progress.requests,
        };
    }
}

#[derive(Debug, Clone, Default, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    /// The report page
    pub report: String,
    pub pages: usize,
    pub databases: usize,
    pub rows: usize,
    pub relation_links: usize,
    pub unresolved_relation_links: usize,
    pub page_links: usize,
    pub unresolved_page_links: usize,
    pub views: usize,
    /// Linked views of databases the export doesn't have, left out
    pub missing_views: usize,
    pub attachments: usize,
    pub skipped: usize,
    pub seconds: f64,
}

impl From<Summary> for ImportSummary {
    fn from(summary: Summary) -> ImportSummary {
        return ImportSummary {
            report: summary.report,
            pages: summary.pages,
            databases: summary.databases,
            rows: summary.rows,
            relation_links: summary.relation_links,
            unresolved_relation_links: summary.unresolved_relation_links,
            page_links: summary.page_links,
            unresolved_page_links: summary.unresolved_page_links,
            views: summary.views,
            missing_views: summary.missing_views,
            attachments: summary.attachments,
            skipped: summary.skipped,
            seconds: summary.seconds,
        };
    }
}

/// What an import is doing, in the words the window and the terminal show
fn phase_words(phase: Phase) -> &'static str {
    return match phase {
        Phase::ReadingExport => "Reading the export",
        Phase::ReadingPages => "Reading pages",
        Phase::ReadingViews => "Reading views and linked databases",
        Phase::DownloadingFiles => "Downloading files",
        Phase::WritingPages => "Writing pages",
        Phase::CopyingAttachments => "Copying attachments",
        _ => "Importing",
    };
}

/// Why an import stopped, for the person
pub fn error_words(error: &ImportError) -> String {
    return match error {
        ImportError::Io { path, source } => {
            format!("Can't read or write {}: {source}", path.display())
        }
        ImportError::NotAnExport { reason } => {
            format!("This doesn't look like a Notion export: {reason}")
        }
        ImportError::OutsideWorkspace { path } => {
            format!("The import would write {path}, which is outside the workspace")
        }
        ImportError::Taken { path } => {
            format!("{path} appeared in the workspace during the import")
        }
        ImportError::Unwritable { path, reason } => format!("Can't write {path}: {reason}"),
        ImportError::Recording { path, reason } => format!(
            "The import's recorded answers in {} don't read: {reason}",
            path.display()
        ),
        ImportError::Api(error) => error.to_string(),
        ImportError::Commit(message) => message.clone(),
        other => other.to_string(),
    };
}

/// Imports a Notion export, a zip or an extracted folder, into the workspace at `root` as one version
pub fn import_notion(
    root: &Path,
    source: &Path,
    progress: &dyn Fn(ImportProgress),
) -> Result<ImportSummary, String> {
    workspace::init(root)?;
    let local_dir = workspace::local_dir(root)?;
    let staged =
        kioku_interop::notion::export::stage(root, &local_dir, source, &|p| progress(p.into()))
            .map_err(|e| error_words(&e))?;
    return move_in(root, staged, progress);
}

/// Moves an import's staged files into the workspace and saves them as one version, under the workspace's lock like
/// every change of its files. When the version fails, the files go back, so the workspace is as before.
fn move_in(
    root: &Path,
    staged: Staged,
    progress: &dyn Fn(ImportProgress),
) -> Result<ImportSummary, String> {
    progress(ImportProgress {
        phase: "Saving a version",
        done: 0,
        total: 0,
        requests: 0,
    });
    return workspace::locked(root, || {
        files::version::check(root).map_err(|e| e.message)?;
        let moved = staged.move_in(root, |paths| {
            return history::git::commit(root, paths, "Import from Notion");
        });
        // The moved folders' pages are read by their stamps before the watcher tells of them
        files::fresh::rescan(root);
        let summary = moved.map_err(|e| error_words(&e))?;
        files::trust::prune_clean_locked(root)?;
        return Ok(summary.into());
    });
}
