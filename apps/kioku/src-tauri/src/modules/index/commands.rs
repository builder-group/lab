//! The app's commands that read the index: search, the pages put away, pages by their last edit and page icons.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::index::{self, SearchHit};
use kioku_format::media::Icon;
use std::collections::HashMap;

#[tauri::command(async)]
#[specta::specta]
pub fn search(root_path: String, text: String, limit: u32) -> Result<Vec<SearchHit>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(index::with_index(&root, |conn| {
        index::search(conn, &root, &text, limit)
    })?);
}

/// Pages and databases put away as archived or deprecated, see `index::retired`
#[tauri::command(async)]
#[specta::specta]
pub fn retired_pages(root_path: String) -> Result<Vec<String>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(index::with_index(&root, |conn| {
        index::retired(conn, &root)
    })?);
}

/// Pages and databases by when they were last edited, the latest first, see `index::by_edit`
#[tauri::command(async)]
#[specta::specta]
pub fn pages_by_edit(root_path: String) -> Result<Vec<String>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(index::with_index(&root, |conn| {
        index::by_edit(conn, &root)
    })?);
}

/// Titles of pages and databases by path, see `index::titles`
#[tauri::command(async)]
#[specta::specta]
pub fn page_titles(root_path: String) -> Result<HashMap<String, String>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(index::with_index(&root, |conn| index::titles(conn, &root))?);
}

/// Icons of pages and databases by path, see `index::icons`
#[tauri::command(async)]
#[specta::specta]
pub fn page_icons(root_path: String) -> Result<HashMap<String, Icon>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(index::with_index(&root, |conn| index::icons(conn, &root))?);
}
