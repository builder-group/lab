pub mod commands;
pub mod format;
pub mod trust;
pub mod watcher;

use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    /// Path relative to the workspace root, with `/` separators
    pub path: String,
    pub is_dir: bool,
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

/// Writes `content` as is, for restoring files that may not be text
pub fn write_bytes(root: &Path, rel: &str, content: &[u8]) -> Result<(), String> {
    let path = resolve(root, rel)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Can't create folder for {rel}: {e}"))?;
    }
    return fs::write(&path, content).map_err(|e| format!("Can't write {rel}: {e}"));
}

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

    #[test]
    fn names_blobs_like_git() {
        let dir = tempfile::tempdir().unwrap();
        crate::modules::history::git::run_ok(dir.path(), &["init", "-q"]).unwrap();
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
