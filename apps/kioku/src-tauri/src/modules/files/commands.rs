//! The app's commands for files: listing and reading. Writing is `pages::commands`.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::files::{self, FileEntry};

#[tauri::command(async)]
#[specta::specta]
pub fn list_files(root_path: String) -> Result<Vec<FileEntry>, KiokuError> {
    return Ok(files::list(&root(&root_path)?)?);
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
