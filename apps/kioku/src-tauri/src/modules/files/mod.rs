pub mod commands;
pub mod format;
pub mod layout;
pub mod names;
pub mod trust;
pub mod watcher;

use crate::environment::git;
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    /// Path relative to the workspace root, with `/` separators
    pub path: String,
    pub is_dir: bool,
}

/// Files of a workspace that changed: written by this process through `pages::apply`, or seen by the workspace's
/// watcher
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct FilesChanged {
    /// The workspace as the window opened it
    pub root: String,
    /// Workspace-relative files and folders. A folder's change can be anything below it, and `""` is the whole
    /// workspace, sent when the watcher lost track of single changes.
    pub paths: Vec<String>,
    /// The agent that changed them through `pages::apply`, `None` for the person and for changes the watcher saw
    pub agent: Option<String>,
    /// Seen by the watcher, not written by this process: an agent through `kioku mcp`, another app or git. Whether
    /// a file is an outside change waiting for review is for `changes` to tell.
    pub external: bool,
}

/// Lists every file and folder below `root`, skipping hidden entries such as `.git`
pub fn list(root: &Path) -> Result<Vec<FileEntry>, String> {
    let mut entries = Vec::new();
    walk(root, root, &mut entries)?;
    entries.sort_by(|a, b| a.path.to_lowercase().cmp(&b.path.to_lowercase()));
    return Ok(entries);
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<FileEntry>) -> Result<(), String> {
    let read = fs::read_dir(dir).map_err(|e| format!("Can't read {}: {}", dir.display(), e))?;
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        // Symlinks are skipped: a loop would never end and a link could point outside the workspace
        let is_link = entry.file_type().map(|t| t.is_symlink()).unwrap_or(true);
        if name.starts_with('.') || is_link {
            continue;
        }
        let path = entry.path();
        let is_dir = path.is_dir();
        out.push(FileEntry {
            path: relative(root, &path),
            is_dir,
        });
        if is_dir {
            walk(root, &path, out)?;
        }
    }
    return Ok(());
}

/// The git blob id of `bytes`, as `git hash-object` names them, worked out without git
pub fn blob_id(bytes: &[u8]) -> String {
    let mut hash = sha1_smol::Sha1::new();
    hash.update(format!("blob {}\0", bytes.len()).as_bytes());
    hash.update(bytes);
    return hash.digest().to_string();
}

pub fn relative(root: &Path, path: &Path) -> String {
    let rel = path.strip_prefix(root).unwrap_or(path);
    return rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join("/");
}

/// Resolves a workspace-relative path and refuses paths that leave the workspace
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel_path = Path::new(rel);
    let escapes = rel_path
        .components()
        .any(|c| !matches!(c, Component::Normal(_)));
    if rel.is_empty() || escapes {
        return Err(format!("Path {rel:?} is outside the workspace"));
    }
    let path = root.join(rel_path);
    // A symlink inside the workspace can still lead out of it, also one that points nowhere yet, so no
    // part of the path below the workspace may be one. The workspace folder itself may be a link.
    let mut below = root.to_path_buf();
    for component in rel_path.components() {
        below.push(component);
        let is_link = fs::symlink_metadata(&below).is_ok_and(|m| m.file_type().is_symlink());
        if is_link {
            return Err(format!(
                "{rel} goes through a symbolic link, which Kioku doesn't follow"
            ));
        }
    }
    let existing = path.ancestors().find(|p| p.exists()).unwrap_or(root);
    let inside = match (existing.canonicalize(), root.canonicalize()) {
        (Ok(real), Ok(real_root)) => real.starts_with(real_root),
        _ => false,
    };
    if !inside {
        return Err(format!("Path {rel:?} is outside the workspace"));
    }
    return Ok(path);
}

pub fn read(root: &Path, rel: &str) -> Result<String, String> {
    let path = resolve(root, rel)?;
    return fs::read_to_string(&path).map_err(|e| format!("Can't read {rel}: {e}"));
}

/// An image or other media file a page shows, such as an attachment the importer copied next to it, with its
/// media type. Other files and hidden ones such as `.git` are refused, so this can't read a workspace's notes.
pub fn read_media(root: &Path, rel: &str) -> Result<(Vec<u8>, &'static str), String> {
    let is_hidden = rel.split('/').any(|part| part.starts_with('.'));
    let kind = media_type(rel).filter(|_| !is_hidden);
    let Some(kind) = kind else {
        return Err(format!("{rel} is not an image"));
    };
    let path = resolve(root, rel)?;
    let bytes = fs::read(&path).map_err(|e| format!("Can't read {rel}: {e}"))?;
    return Ok((bytes, kind));
}

/// Whether `rel` names an image the app shows, such as a page's icon or cover
pub fn is_image(rel: &str) -> bool {
    return media_type(rel).is_some_and(|kind| kind.starts_with("image/"));
}

fn media_type(rel: &str) -> Option<&'static str> {
    let extension = rel.rsplit_once('.')?.1.to_ascii_lowercase();
    return Some(match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "heic" => "image/heic",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "tif" | "tiff" => "image/tiff",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        _ => return None,
    });
}

pub fn write(root: &Path, rel: &str, content: &str) -> Result<(), String> {
    return write_bytes(root, rel, content.as_bytes());
}

/// Writes `content` as is, for restoring files that may not be text.
///
/// The bytes go to a hidden file in the same folder, which is synced to the disk and then renamed over the file. So
/// a crash, a power loss or another process reading at any moment finds the file whole, as it was or as it is now,
/// never cut off. The folder isn't synced: after a power loss the rename may be lost, which leaves the old file.
pub fn write_bytes(root: &Path, rel: &str, content: &[u8]) -> Result<(), String> {
    let path = resolve(root, rel)?;
    let folder = path.parent().unwrap_or(root);
    fs::create_dir_all(folder).map_err(|e| format!("Can't create folder for {rel}: {e}"))?;
    // Short, since the file's own name may be as long as names get. Hidden, so listings and the watcher skip it, and
    // named by `git::WRITING_PREFIX`, so the change list does too.
    let step = folder.join(format!(
        "{}{}-{}",
        git::WRITING_PREFIX,
        std::process::id(),
        WRITES.fetch_add(1, Ordering::Relaxed)
    ));
    // A file written over keeps its name as on disk, which may differ from `rel` in case, and its permissions
    let target = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
    let existing = fs::metadata(&target).ok();
    let written = (|| {
        // A read-only file is refused, as writing it in place is, though the folder would allow the rename
        if existing
            .as_ref()
            .is_some_and(|meta| meta.permissions().readonly())
        {
            return Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied));
        }
        let mut file = fs::File::create(&step)?;
        file.write_all(content)?;
        if let Some(meta) = &existing {
            file.set_permissions(meta.permissions())?;
        }
        file.sync_all()?;
        return fs::rename(&step, &target);
    })();
    if let Err(e) = written {
        let _ = fs::remove_file(&step);
        return Err(format!("Can't write {rel}: {e}"));
    }
    return Ok(());
}

// Names each write's hidden file apart from other threads' writes
static WRITES: AtomicU64 = AtomicU64::new(0);

pub fn remove(root: &Path, rel: &str) -> Result<(), String> {
    let path = resolve(root, rel)?;
    let result = if path.is_dir() {
        fs::remove_dir_all(&path)
    } else {
        fs::remove_file(&path)
    };
    return result.map_err(|e| format!("Can't remove {rel}: {e}"));
}

/// Lists the files below `rel`, or `rel` itself when it is a file
pub fn files_below(root: &Path, rel: &str) -> Result<Vec<String>, String> {
    let path = resolve(root, rel)?;
    if !path.is_dir() {
        return Ok(vec![rel.to_string()]);
    }
    let mut entries = Vec::new();
    walk(root, &path, &mut entries)?;
    return Ok(entries
        .into_iter()
        .filter(|e| !e.is_dir)
        .map(|e| e.path)
        .collect());
}

/// What `files_below` leaves out below the folder `rel`: hidden entries, such as `.obsidian` or a nested repository's
/// `.git`, and links. Each by its path, without what is inside it. macOS's `.DS_Store` doesn't count.
pub fn unlisted_below(root: &Path, rel: &str) -> Result<Vec<String>, String> {
    let path = resolve(root, rel)?;
    let mut found = Vec::new();
    if path.is_dir() {
        unlisted_in(root, &path, &mut found)?;
    }
    found.sort();
    return Ok(found);
}

fn unlisted_in(root: &Path, dir: &Path, out: &mut Vec<String>) -> Result<(), String> {
    let read = fs::read_dir(dir).map_err(|e| format!("Can't read {}: {}", dir.display(), e))?;
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let is_link = entry.file_type().map(|t| t.is_symlink()).unwrap_or(true);
        if name == ".DS_Store" {
            continue;
        }
        if name.starts_with('.') || is_link {
            out.push(relative(root, &entry.path()));
        } else if entry.path().is_dir() {
            unlisted_in(root, &entry.path(), out)?;
        }
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn writes_never_follow_a_symlink_out_of_the_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Notes");
        let outside = dir.path().join("outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();
        // One link points at a file that doesn't exist yet, one at a folder
        std::os::unix::fs::symlink(outside.join("new.md"), root.join("Dangling.md")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("Linked")).unwrap();

        assert!(write(&root, "Dangling.md", "x").is_err());
        assert!(write(&root, "Linked/Page.md", "x").is_err());
        assert!(write_bytes(&root, "Linked/Deeper/Page.md", b"x").is_err());
        assert!(fs::read_dir(&outside).unwrap().next().is_none());
        write(&root, "Plain/Page.md", "fine").unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_write_replaces_the_file_whole_and_keeps_its_name_and_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(root, "Plan.md", "one\n").unwrap();
        fs::set_permissions(root.join("Plan.md"), fs::Permissions::from_mode(0o600)).unwrap();

        // `plan.md` names the same file on a case-insensitive disk such as macOS's
        let is_case_insensitive = root.join("plan.md").exists();
        let rel = if is_case_insensitive {
            "plan.md"
        } else {
            "Plan.md"
        };
        write(root, rel, "two\n").unwrap();

        let names: Vec<String> = fs::read_dir(root)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names, ["Plan.md"]);
        assert_eq!(fs::read_to_string(root.join("Plan.md")).unwrap(), "two\n");
        let mode = fs::metadata(root.join("Plan.md"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);

        // A read-only file, or one in a folder that can't be written, stays as it is
        fs::set_permissions(root.join("Plan.md"), fs::Permissions::from_mode(0o400)).unwrap();
        assert!(write(root, "Plan.md", "three\n").is_err());
        write(root, "Locked/Page.md", "one\n").unwrap();
        fs::set_permissions(root.join("Locked"), fs::Permissions::from_mode(0o500)).unwrap();
        assert!(write(root, "Locked/Page.md", "two\n").is_err());
        fs::set_permissions(root.join("Locked"), fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(fs::read_to_string(root.join("Plan.md")).unwrap(), "two\n");
        assert_eq!(
            fs::read_to_string(root.join("Locked/Page.md")).unwrap(),
            "one\n"
        );
    }

    #[test]
    fn names_blobs_like_git() {
        let dir = tempfile::tempdir().unwrap();
        crate::environment::git::run_ok(dir.path(), &["init", "-q"]).unwrap();
        let id = crate::modules::history::agent_edits::store_text(dir.path(), "Hello\n").unwrap();
        assert_eq!(blob_id(b"Hello\n"), id);
    }

    #[test]
    fn reads_only_media_inside_the_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Notes");
        fs::create_dir_all(&root).unwrap();
        write_bytes(&root, "Trip/photo 1.PNG", b"png").unwrap();
        write(&root, "Trip.md", "text").unwrap();
        write_bytes(&root, ".git/kioku/x.png", b"hidden").unwrap();
        fs::write(dir.path().join("outside.png"), b"outside").unwrap();

        assert_eq!(
            read_media(&root, "Trip/photo 1.PNG").unwrap(),
            (b"png".to_vec(), "image/png")
        );
        assert!(read_media(&root, "Trip.md").is_err());
        assert!(read_media(&root, ".git/kioku/x.png").is_err());
        assert!(read_media(&root, "../outside.png").is_err());
    }
}
