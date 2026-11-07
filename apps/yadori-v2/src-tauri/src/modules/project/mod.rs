//! Loading and saving `.yadori` files

pub mod access;
pub mod commands;
pub mod recovery;

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use yadori_core::{parse_project, ValidationIssue};

#[derive(Debug, Clone, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum ProjectFileError {
    Io { message: String },
    Invalid { messages: Vec<String> },
}

impl ProjectFileError {
    fn invalid(issues: Vec<ValidationIssue>) -> Self {
        return Self::Invalid {
            messages: issues.iter().map(ToString::to_string).collect(),
        };
    }
}

pub fn read_project(path: &Path) -> Result<String, ProjectFileError> {
    return std::fs::read_to_string(path).map_err(|error| ProjectFileError::Io { message: error.to_string() });
}

/// One save at a time, so two can't finish in an order neither asked for
static SAVING: Mutex<()> = Mutex::new(());
static NEXT_TEMPORARY: AtomicU64 = AtomicU64::new(0);

fn io_error(error: std::io::Error) -> ProjectFileError {
    return ProjectFileError::Io { message: error.to_string() };
}

/// Writes only a valid project, in a stable order, as `write_atomically` does.
pub fn write_project(path: &Path, text: &str) -> Result<(), ProjectFileError> {
    let project = parse_project(text).map_err(ProjectFileError::invalid)?;
    let saved = serde_json::to_string_pretty(&project).map_err(|error| ProjectFileError::Io { message: error.to_string() })?;
    let _saving = SAVING.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    return write_atomically(path, format!("{saved}\n").as_bytes()).map_err(io_error);
}

/// Replaces a file in one step, so power going at any moment leaves the old file or the whole new one. The new text reaches
/// the disk before the name moves to it, and the move reaches the disk before this returns. A link stays a link.
pub(crate) fn write_atomically(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let target = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let folder = target.parent().filter(|folder| !folder.as_os_str().is_empty()).unwrap_or(Path::new(".")).to_path_buf();
    let (temporary, mut file) = create_temporary(&target, &folder)?;
    let written = (|| {
        file.write_all(bytes)?;
        if let Ok(existing) = fs::metadata(&target) {
            file.set_permissions(existing.permissions())?;
        }
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, &target)?;
        return File::open(&folder)?.sync_all();
    })();
    if written.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    return written;
}

/// A name no other save in this folder is using, which is why it opens with `create_new`
fn create_temporary(target: &Path, folder: &Path) -> std::io::Result<(PathBuf, File)> {
    let name = target.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    loop {
        let unique = NEXT_TEMPORARY.fetch_add(1, Ordering::SeqCst);
        let temporary = folder.join(format!(".{name}.{}.{unique}.tmp", std::process::id()));
        match OpenOptions::new().write(true).create_new(true).open(&temporary) {
            Ok(file) => return Ok((temporary, file)),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use yadori_core::project::Project;

    fn temporary_path(name: &str) -> std::path::PathBuf {
        return std::env::temp_dir().join(format!("yadori-test-{}-{name}.yadori", std::process::id()));
    }

    #[test]
    fn saved_project_reads_back_the_same() {
        let path = temporary_path("round-trip");
        let project = Project::empty();
        write_project(&path, &serde_json::to_string(&project).unwrap()).unwrap();
        let text = read_project(&path).unwrap();
        assert_eq!(parse_project(&text).unwrap(), project);
        std::fs::remove_file(path).unwrap();
    }

    fn own_folder(name: &str) -> std::path::PathBuf {
        let folder = std::env::temp_dir().join(format!("yadori-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        return folder;
    }

    #[test]
    fn saves_at_once_each_land_whole_and_leave_nothing_behind() {
        let folder = own_folder("many-saves");
        let path = folder.join("van.yadori");
        let texts: Vec<String> = (0..12)
            .map(|index| {
                let mut project = Project::empty();
                project.canvases[0].name = format!("Canvas {index}").repeat(2000);
                return serde_json::to_string(&project).unwrap();
            })
            .collect();
        std::thread::scope(|scope| {
            for text in &texts {
                scope.spawn(|| write_project(&path, text).unwrap());
            }
        });
        let saved = parse_project(&fs::read_to_string(&path).unwrap()).unwrap();
        assert!(saved.canvases[0].name.starts_with("Canvas "));
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1, "a temporary file stayed behind");
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_failed_save_leaves_the_old_file_and_no_temporary_file() {
        let folder = own_folder("failed-save");
        let path = folder.join("van.yadori");
        fs::write(&path, "old").unwrap();
        // A folder can't be renamed over by a file, which fails only at the last step
        let blocked = folder.join("blocked.yadori");
        fs::create_dir(&blocked).unwrap();
        assert!(write_atomically(&blocked, b"new").is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "old");
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 2);
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn saving_keeps_a_files_permissions_and_a_link_stays_a_link() {
        use std::os::unix::fs::PermissionsExt;
        let folder = own_folder("keeps-link");
        let real = folder.join("real.yadori");
        fs::write(&real, "old").unwrap();
        fs::set_permissions(&real, fs::Permissions::from_mode(0o600)).unwrap();
        let link = folder.join("link.yadori");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        write_atomically(&link, b"new").unwrap();
        assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(&real).unwrap(), "new");
        assert_eq!(fs::metadata(&real).unwrap().permissions().mode() & 0o777, 0o600);
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn an_invalid_project_is_not_written_and_keeps_the_old_file() {
        let path = temporary_path("keeps-old");
        std::fs::write(&path, "old").unwrap();
        assert!(matches!(write_project(&path, "{}"), Err(ProjectFileError::Invalid { .. })));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "old");
        std::fs::remove_file(path).unwrap();
    }
}
