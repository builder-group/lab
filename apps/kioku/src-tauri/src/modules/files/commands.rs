//! The app's commands for files: reading them. Listing them in the sidebar's order and writing are `pages::commands`.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::files;

/// A file's text. `NotFound` when there is no file at `path`, and `Invalid` for a hidden one.
#[tauri::command(async)]
#[specta::specta]
pub fn read_text(root_path: String, path: String) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let file = files::resolve_shown(&root, &path).map_err(KiokuError::invalid)?;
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
    let file = files::resolve_shown(&root, &path).map_err(KiokuError::invalid)?;
    let meta = std::fs::metadata(&file)
        .ok()
        .filter(|meta| meta.is_file())
        .ok_or_else(|| KiokuError::not_found(format!("No file at {path}")))?;
    return Ok(meta.len());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
    use crate::modules::pages::commands::copy_file;
    use crate::modules::testing::workspace;
    use crate::modules::workspace::{open, WorkspaceStart};
    use std::fs;

    #[test]
    fn a_folder_kioku_did_not_open_names_no_root() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("Notes.md"), "Mine\n").unwrap();
        let path = dir.path().to_string_lossy().to_string();

        let refused = read_text(path.clone(), "Notes.md".into()).unwrap_err();

        assert_eq!(refused.kind, ErrorKind::Invalid);
        open(path.clone(), WorkspaceStart::Bare).unwrap();
        assert_eq!(
            read_text(path.clone(), "Notes.md".into()).unwrap(),
            "Mine\n"
        );
        // The same folder however its path is written
        assert!(read_text(format!("{path}/."), "Notes.md".into()).is_ok());
    }

    #[test]
    fn hidden_files_are_never_read_for_the_window() {
        let (dir, root) = workspace();
        fs::create_dir(dir.path().join(".ssh")).unwrap();
        fs::write(dir.path().join(".ssh/id_ed25519"), "secret\n").unwrap();
        fs::write(dir.path().join(".env"), "TOKEN=1\n").unwrap();
        fs::write(dir.path().join(".ssh/key.png"), "png").unwrap();

        for path in [".ssh/id_ed25519", ".env", ".git/config"] {
            let refused = read_text(root.clone(), path.into()).unwrap_err();
            assert_eq!(refused.kind, ErrorKind::Invalid, "{path}");
            let refused = file_size(root.clone(), path.into()).unwrap_err();
            assert_eq!(refused.kind, ErrorKind::Invalid, "{path}");
        }
        let source = dir
            .path()
            .join(".ssh/key.png")
            .to_string_lossy()
            .to_string();
        let form = kioku_format::media::LinkForm::Markdown;
        let refused = copy_file(root.clone(), "Journal.md".into(), source, form).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert!(read_text(root, "Journal.md".into()).is_ok());
    }
}
