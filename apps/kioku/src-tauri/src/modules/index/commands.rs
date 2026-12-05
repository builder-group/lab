//! The app's commands that read the index: search and pages by their last edit.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::index::{self, SearchHit};

#[tauri::command(async)]
#[specta::specta]
pub fn search(root_path: String, text: String, limit: u32) -> Result<Vec<SearchHit>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(index::read(&root, index::Scope::All, |conn| {
        index::search(conn, &text, limit)
    })?);
}

/// Pages and databases by when they were last edited, the latest first, see `index::by_edit`
#[tauri::command(async)]
#[specta::specta]
pub fn pages_by_edit(root_path: String) -> Result<Vec<String>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(index::read(&root, index::Scope::All, |conn| {
        index::by_edit(conn, &root)
    })?);
}
