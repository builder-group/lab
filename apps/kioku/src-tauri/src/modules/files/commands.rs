//! The app's commands for files: listing and reading. Writing is `pages::commands`.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::files::{self, FileEntry};
use crate::modules::index;
use crate::modules::pages::order;

/// Every file and folder of the workspace, in the order the sidebar lists them, see `pages::order::listed`
#[tauri::command(async)]
#[specta::specta]
pub fn list_files(root_path: String) -> Result<Vec<FileEntry>, KiokuError> {
    let root = root(&root_path)?;
    // Without the index, pages sort by their names rather than fail to list
    let titles = index::with_index(&root, |conn| index::titles(conn, &root)).unwrap_or_default();
    return Ok(order::listed(&root, files::list(&root)?, &titles));
}

/// A file's text. `NotFound` when there is no file at `path`.
#[tauri::command(async)]
#[specta::specta]
pub fn read_text(root_path: String, path: String) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let file = files::resolve(&root, &path).map_err(KiokuError::invalid)?;
    if !file.is_file() {
        return Err(KiokuError::not_found(format!("No file at {path}")));
    }
    return Ok(files::read(&root, &path)?);
}

/// The workspace path of the file the page or database whose file is `page` links as `src`, such as an image, `None`
/// for a web link or a path outside the workspace; see `kioku_format::media::resolve`
#[tauri::command(async)]
#[specta::specta]
pub fn media_path(page: String, src: String) -> Result<Option<String>, KiokuError> {
    return Ok(kioku_format::media::resolve(&page, &src));
}

/// The size of a file of the workspace in bytes, as a file block shows it. `NotFound` when there is none.
#[tauri::command(async)]
#[specta::specta]
pub fn file_size(root_path: String, path: String) -> Result<u64, KiokuError> {
    let root = root(&root_path)?;
    let file = files::resolve(&root, &path).map_err(KiokuError::invalid)?;
    let meta = std::fs::metadata(&file)
        .ok()
        .filter(|meta| meta.is_file())
        .ok_or_else(|| KiokuError::not_found(format!("No file at {path}")))?;
    return Ok(meta.len());
}
