//! The folders this device opened as workspaces, so a command that reads a folder that isn't open, such as Home's
//! glimpse, reads only one of those and never a folder the window names otherwise. Device state, a list of paths in
//! the app's state folder (`app::state_dir`), the most recent first.

use crate::common::whole_file;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const FILE: &str = "workspaces";

// Far more than Home lists, so a workspace Home shows is always among them
const LIMIT: usize = 64;

/// Remembers `folder` as opened, first. Losing the list only means Home can't read a workspace until it is opened
/// again, so a failed write isn't an error.
pub fn remember(dir: &Path, folder: &str) {
    let real = real(folder);
    // One change at a time, so two opens at once never read the same list and the later write loses the earlier one
    static WRITING: Mutex<()> = Mutex::new(());
    let _writing = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let mut list: Vec<PathBuf> = read(dir).into_iter().filter(|p| *p != real).collect();
    list.insert(0, real);
    list.truncate(LIMIT);
    let text: String = list.iter().map(|p| format!("{}\n", p.display())).collect();
    let _ = whole_file::write(&dir.join(FILE), &text);
}

/// Whether this device opened `folder` as a workspace, however its path is written
pub fn is_remembered(dir: &Path, folder: &str) -> bool {
    let real = real(folder);
    return read(dir).contains(&real);
}

fn read(dir: &Path) -> Vec<PathBuf> {
    return fs::read_to_string(dir.join(FILE))
        .unwrap_or_default()
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(PathBuf::from)
        .collect();
}

/// The folder as the disk has it, through symbolic links, else as written without a trailing `/`
fn real(folder: &str) -> PathBuf {
    let written = Path::new(folder.trim_end_matches('/'));
    return fs::canonicalize(written).unwrap_or_else(|_| written.to_path_buf());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_remembered_however_its_path_is_written() {
        let state = tempfile::tempdir().unwrap();
        let notes = tempfile::tempdir().unwrap();
        let folder = notes.path().to_string_lossy().to_string();

        assert!(!is_remembered(state.path(), &folder));
        remember(state.path(), &format!("{folder}/"));
        remember(state.path(), &folder);

        assert!(is_remembered(state.path(), &folder));
        assert_eq!(read(state.path()).len(), 1);
        assert!(!is_remembered(state.path(), "/"));
        assert!(!is_remembered(
            state.path(),
            &notes.path().parent().unwrap().to_string_lossy()
        ));
    }
}
