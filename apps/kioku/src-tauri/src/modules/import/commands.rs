//! The app's command for importing a Notion export.

use crate::environment::events;
use crate::environment::workspace::{root, LOCK};
use crate::modules::import::{self, ImportSummary};
use std::path::Path;

/// Imports a Notion export, a zip or an extracted folder, into the workspace and saves it as a version. Reports
/// how far it is as `import-progress` events.
#[tauri::command(async)]
#[specta::specta]
pub fn import_notion(root_path: String, source_path: String) -> Result<ImportSummary, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
    let root = root(&root_path)?;
    return import::import_notion(&root, Path::new(&source_path), &|p| events::emit(&p));
}
