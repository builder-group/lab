//! The images in pages, for the `kioku-file:` protocol and the bridge's `/file/`, served only from workspaces the
//! window opened in this run

use crate::environment::workspace;
use crate::modules::files;
use std::path::Path;
use std::sync::Mutex;

/// The path the window opened a workspace under, which the editor's image paths start with. `None` until it is
/// opened in this run.
#[derive(Default)]
struct OpenedAs(Mutex<Option<String>>);

/// Marks the workspace at `root` as opened under `path`, so `media_file` serves its images
pub fn opened(root: &Path, path: &str) {
    let opened = workspace::get(root).state::<OpenedAs>();
    *opened.0.lock().unwrap_or_else(|e| e.into_inner()) =
        Some(path.trim_end_matches('/').to_string());
}

/// An image in a page, by its absolute path as the editor shows it. Only files inside a workspace opened in this run,
/// and only media, see `files::read_media`.
pub fn media_file(file: &str) -> Result<(Vec<u8>, &'static str), String> {
    let opened: Vec<String> = workspace::all()
        .iter()
        .filter_map(|w| w.state::<OpenedAs>().0.lock().ok().and_then(|o| o.clone()))
        .collect();
    let inside = opened
        .iter()
        .filter(|root| !root.is_empty())
        .find_map(|root| {
            let rel = file.strip_prefix(root.as_str())?.strip_prefix('/')?;
            return Some((root, rel));
        });
    let Some((root, rel)) = inside else {
        return Err(format!("{file} is outside the workspace"));
    };
    return files::read_media(Path::new(root), rel);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing::*;

    #[test]
    fn serves_images_only_from_opened_workspaces() {
        let (dir, root) = workspace();
        crate::modules::workspace::open(root.clone()).unwrap();
        files::write_bytes(dir.path(), "Pillars/Health/photo.png", b"png").unwrap();
        let photo = format!("{root}/Pillars/Health/photo.png");
        assert_eq!(media_file(&photo).unwrap().1, "image/png");
        assert!(media_file(&format!("{root}/Journal.md")).is_err());
        assert!(media_file(&format!("{root}/../photo.png")).is_err());

        let other = tempfile::tempdir().unwrap();
        std::fs::write(other.path().join("photo.png"), b"png").unwrap();
        // Used, as by `kioku mcp`, but not opened
        workspace::get(other.path());
        let unopened = format!("{}/photo.png", other.path().to_string_lossy());
        assert!(media_file(&unopened).is_err());
    }
}
