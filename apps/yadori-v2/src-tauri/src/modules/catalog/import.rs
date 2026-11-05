//! Reading parts from files, for `yadori part validate` and `yadori part import`. A part is `name.json`, its drawing is
//! `name.svg` beside it or at the `art` path, and a photo called `name.png`, `.jpg`, `.jpeg` or `.webp` is the person's
//! own reference image. A `port-kinds.json` in the folder brings new kinds of connection.

use super::user_pack::Submission;
use serde_json::Value;
use std::path::{Path, PathBuf};

const PHOTO_EXTENSIONS: [&str; 4] = ["png", "jpg", "jpeg", "webp"];

pub fn submission_from_file(file: &Path, svg_override: Option<&Path>) -> Result<Submission, String> {
    let text = std::fs::read_to_string(file).map_err(|error| format!("Can't read {}: {error}", file.display()))?;
    let part: Value = serde_json::from_str(&text).map_err(|error| format!("{} isn't JSON: {error}", file.display()))?;

    let drawing = svg_override.map(Path::to_path_buf).or_else(|| find_drawing(file, &part));
    let svg = match drawing {
        Some(path) => Some(std::fs::read_to_string(&path).map_err(|error| format!("Can't read {}: {error}", path.display()))?),
        None => None,
    };
    let folder = file.parent().unwrap_or(Path::new("."));
    let port_kinds = match std::fs::read_to_string(folder.join("port-kinds.json")) {
        Ok(text) => Some(serde_json::from_str(&text).map_err(|error| format!("port-kinds.json isn't JSON: {error}"))?),
        Err(_) => None,
    };
    return Ok(Submission {
        part,
        svg,
        port_kinds,
        reference_image_path: find_photo(file),
        ..Submission::default()
    });
}

/// The part files in a folder, sorted, flat or in a pack's `parts/`
pub fn part_files(folder: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for parent in [folder.to_path_buf(), folder.join("parts")] {
        let Ok(entries) = std::fs::read_dir(parent) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            let is_part = path.extension().is_some_and(|extension| extension == "json") && name != "pack.json" && name != "port-kinds.json";
            if is_part {
                files.push(path);
            }
        }
    }
    files.sort();
    return files;
}

fn find_drawing(file: &Path, part: &Value) -> Option<PathBuf> {
    let beside = file.with_extension("svg");
    if beside.is_file() {
        return Some(beside);
    }
    let art = part.get("art")?.as_str()?;
    let folder = file.parent()?;
    return [folder.join(art), folder.parent()?.join(art)].into_iter().find(|path| path.is_file());
}

fn find_photo(file: &Path) -> Option<PathBuf> {
    return PHOTO_EXTENSIONS.iter().map(|extension| file.with_extension(extension)).find(|path| path.is_file());
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;
    use std::sync::atomic::{AtomicU32, Ordering};

    static NEXT: AtomicU32 = AtomicU32::new(0);

    fn scratch() -> PathBuf {
        let folder = std::env::temp_dir().join(format!("yadori-import-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::SeqCst)));
        fs::create_dir_all(&folder).unwrap();
        return folder;
    }

    #[test]
    fn finds_the_drawing_and_photo_beside_a_part() {
        let folder = scratch();
        fs::write(folder.join("a.json"), json!({ "id": "a" }).to_string()).unwrap();
        fs::write(folder.join("a.svg"), "<svg/>").unwrap();
        fs::write(folder.join("a.jpg"), [0xFF]).unwrap();
        let submission = submission_from_file(&folder.join("a.json"), None).unwrap();
        assert_eq!(submission.svg.as_deref(), Some("<svg/>"));
        assert_eq!(submission.reference_image_path, Some(folder.join("a.jpg")));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn finds_the_drawing_in_a_packs_layout() {
        let folder = scratch();
        fs::create_dir_all(folder.join("parts")).unwrap();
        fs::create_dir_all(folder.join("art")).unwrap();
        fs::write(folder.join("parts/a.json"), json!({ "id": "a", "art": "art/a.svg" }).to_string()).unwrap();
        fs::write(folder.join("art/a.svg"), "<svg/>").unwrap();
        fs::write(folder.join("pack.json"), "{}").unwrap();
        let files = part_files(&folder);
        assert_eq!(files, [folder.join("parts/a.json")]);
        assert_eq!(submission_from_file(&files[0], None).unwrap().svg.as_deref(), Some("<svg/>"));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn says_when_a_file_cant_be_read() {
        assert!(submission_from_file(Path::new("/no/such/part.json"), None).is_err());
    }
}
