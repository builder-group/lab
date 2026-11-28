//! Names in a Notion export and the file names they get in the workspace. Notion ends every page and
//! database file with its 32-hex id (`Pillars 1a2b….md`) and names the folder of its children without it.

use crate::modules::index::fold_text;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use unicode_normalization::UnicodeNormalization;

/// Long titles are cut to this many bytes, leaving room for ` 2` and `.md` under the 255-byte limit
const MAX_NAME_BYTES: usize = 200;

fn is_hex(text: &str) -> bool {
    return text
        .bytes()
        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
}

/// Splits `Name 1a2b…` into the name and the 32-hex id
pub fn split_id(stem: &str) -> (&str, Option<&str>) {
    if let Some((name, id)) = stem.rsplit_once(' ') {
        if id.len() == 32 && is_hex(id) {
            return (name, Some(id));
        }
    }
    // A page whose title is empty is named by its id alone
    if stem.len() == 32 && is_hex(stem) {
        return ("", Some(stem));
    }
    return (stem, None);
}

/// Splits `Untitled 113e-3ce8` into the name and the short id Notion gives CSV files of linked views:
/// the first and last four characters of the database's id
pub fn split_short_id(stem: &str) -> (&str, Option<&str>) {
    if let Some((name, id)) = stem.rsplit_once(' ') {
        let bytes = id.as_bytes();
        if id.len() == 9 && bytes[4] == b'-' && is_hex(&id[..4]) && is_hex(&id[5..]) {
            return (name, Some(id));
        }
    }
    return (stem, None);
}

/// The last 32-hex id in a path or URL, such as `…/Health%201a2b….md` or `notion.so/Health-1a2b…?pvs=21`
pub fn find_id(text: &str) -> Option<String> {
    // `%20` before an id would read as part of it
    let decoded = percent_encoding::percent_decode_str(text).decode_utf8_lossy();
    let text = decoded.as_ref();
    let bytes = text.as_bytes();
    let mut end = bytes.len();
    while end >= 32 {
        let start = end - 32;
        if text.is_char_boundary(start) && text.is_char_boundary(end) {
            let window = &text[start..end];
            let bounded_before = start == 0 || !bytes[start - 1].is_ascii_hexdigit();
            let bounded_after = end == bytes.len() || !bytes[end].is_ascii_hexdigit();
            if bounded_before && bounded_after && is_hex(window) {
                return Some(window.to_string());
            }
        }
        end -= 1;
    }
    // Dashed ids, as in `notion.so/1a2b3c4d-1a2b-…`
    let compact: String = text.chars().filter(|c| *c != '-').collect();
    if compact.len() != text.len() {
        let dashed = text
            .split(|c: char| !c.is_ascii_hexdigit() && c != '-')
            .rfind(|part| part.len() == 36 && part.matches('-').count() == 4)?;
        let id: String = dashed.chars().filter(|c| *c != '-').collect();
        return is_hex(&id).then_some(id);
    }
    return None;
}

/// A page's file name for its title, like `fileNameFromTitle` in `page-file.ts`: characters that break
/// paths or wikilinks become spaces, and very long titles are cut
pub fn file_name(title: &str) -> String {
    let replaced: String = title
        .nfc()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '#' | '^' | '[' | ']' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let collapsed = replaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut name = collapsed.trim_start_matches('.').trim().to_string();
    if name.len() > MAX_NAME_BYTES {
        let mut end = MAX_NAME_BYTES;
        while !name.is_char_boundary(end) {
            end -= 1;
        }
        name.truncate(end);
        name = name.trim_end().to_string();
    }
    return if name.is_empty() {
        "Untitled".to_string()
    } else {
        name
    };
}

/// File names for an attachment: path characters become spaces, the extension stays
pub fn asset_name(name: &str) -> String {
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && ext.len() <= 8 => (stem, Some(ext)),
        _ => (name, None),
    };
    let stem = file_name(stem);
    return match ext {
        Some(ext) => format!("{stem}.{}", ext.to_lowercase()),
        None => stem,
    };
}

/// Names taken in each folder of the workspace, compared without case or accents like macOS's disk.
/// Starts from what is already on disk, so an import never overwrites a page.
pub struct Names<'a> {
    root: &'a Path,
    taken: HashMap<String, HashSet<String>>,
}

impl<'a> Names<'a> {
    pub fn new(root: &'a Path) -> Names<'a> {
        return Names {
            root,
            taken: HashMap::new(),
        };
    }

    fn folder(&mut self, folder: &str) -> &mut HashSet<String> {
        let root = self.root;
        return self.taken.entry(folder.to_string()).or_insert_with(|| {
            let dir = if folder.is_empty() {
                root.to_path_buf()
            } else {
                root.join(folder)
            };
            return fs::read_dir(dir)
                .map(|read| {
                    read.flatten()
                        .map(|e| fold_text(&e.file_name().to_string_lossy()))
                        .collect()
                })
                .unwrap_or_default();
        });
    }

    /// A free page name in `folder` for `name`: `name`, `name 2`, … A page that has children also needs
    /// the folder of the same name, so both are claimed together.
    pub fn claim_page(&mut self, folder: &str, name: &str, with_folder: bool) -> String {
        let taken = self.folder(folder);
        for n in 1.. {
            let candidate = if n == 1 {
                name.to_string()
            } else {
                format!("{name} {n}")
            };
            let page = fold_text(&format!("{candidate}.md"));
            let dir = fold_text(&candidate);
            if !taken.contains(&page) && !taken.contains(&dir) {
                taken.insert(page);
                if with_folder {
                    taken.insert(dir);
                }
                return candidate;
            }
        }
        unreachable!();
    }

    /// A free folder name, for folders that aren't a page's
    pub fn claim_folder(&mut self, folder: &str, name: &str) -> String {
        let taken = self.folder(folder);
        for n in 1.. {
            let candidate = if n == 1 {
                name.to_string()
            } else {
                format!("{name} {n}")
            };
            let dir = fold_text(&candidate);
            if !taken.contains(&dir) && !taken.contains(&format!("{dir}.md")) {
                taken.insert(dir);
                return candidate;
            }
        }
        unreachable!();
    }

    /// A free file name for an attachment, keeping its extension
    pub fn claim_file(&mut self, folder: &str, name: &str) -> String {
        let (stem, ext) = match name.rsplit_once('.') {
            Some((stem, ext)) if !stem.is_empty() => (stem, format!(".{ext}")),
            _ => (name, String::new()),
        };
        let taken = self.folder(folder);
        for n in 1.. {
            let candidate = if n == 1 {
                format!("{stem}{ext}")
            } else {
                format!("{stem} {n}{ext}")
            };
            let key = fold_text(&candidate);
            if !taken.contains(&key) {
                taken.insert(key);
                return candidate;
            }
        }
        unreachable!();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_ids_from_names() {
        let id = "1a2b3c4d5e6f708192a3b4c5d6e7f809";
        assert_eq!(
            split_id(&format!("Pillars (DB) {id}")),
            ("Pillars (DB)", Some(id))
        );
        assert_eq!(split_id("Notes"), ("Notes", None));
        assert_eq!(split_id(id), ("", Some(id)));
        assert_eq!(
            split_short_id("Untitled 113e-3ce8"),
            ("Untitled", Some("113e-3ce8"))
        );
        assert_eq!(
            find_id(&format!("../Pillars%20(DB)/Health%20{id}.md")).as_deref(),
            Some(id)
        );
        assert_eq!(
            find_id(&format!("https://www.notion.so/Daily-{id}?pvs=21")).as_deref(),
            Some(id)
        );
        assert_eq!(
            find_id("https://www.notion.so/1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809").as_deref(),
            Some(id)
        );
        assert_eq!(find_id("https://example.com/page"), None);
    }

    #[test]
    fn makes_file_names_from_titles() {
        assert_eq!(file_name("Why? / How: #1"), "Why How 1");
        assert_eq!(file_name("..hidden"), "hidden");
        assert_eq!(file_name("  "), "Untitled");
        assert_eq!(file_name("Café"), "Café");
        let long = "Ä".repeat(150);
        let name = file_name(&long);
        assert!(name.len() <= MAX_NAME_BYTES && name.chars().all(|c| c == 'Ä'));
        assert_eq!(asset_name("Screen Shot: 1.PNG"), "Screen Shot 1.png");
    }

    #[test]
    fn claims_free_names_without_case() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("Notes.md"), "").unwrap();
        fs::create_dir(dir.path().join("Ideas")).unwrap();
        let mut names = Names::new(dir.path());
        assert_eq!(names.claim_page("", "notes", false), "notes 2");
        // The folder of a page with children must be free as well
        assert_eq!(names.claim_page("", "Ideas", true), "Ideas 2");
        assert_eq!(names.claim_page("", "Plan", true), "Plan");
        assert_eq!(names.claim_page("", "plan", false), "plan 2");
        assert_eq!(names.claim_file("Plan", "a.png"), "a.png");
        assert_eq!(names.claim_file("Plan", "A.png"), "A 2.png");
    }
}
