//! The app's command for importing a Notion export.

use crate::common::KiokuError;
use crate::environment::events;
use crate::environment::workspace::root;
use crate::modules::import::{self, ImportSummary};
use std::path::Path;

/// Imports a Notion export, a zip or an extracted folder, into the workspace and saves it as a version. Reports
/// how far it is as `import-progress` events.
#[tauri::command(async)]
#[specta::specta]
pub fn notion_export_import(
    root_path: String,
    source_path: String,
) -> Result<ImportSummary, KiokuError> {
    let root = root(&root_path)?;
    let progress = |p| events::emit(&p);
    return Ok(import::import_notion(
        &root,
        Path::new(&source_path),
        &progress,
    )?);
}
