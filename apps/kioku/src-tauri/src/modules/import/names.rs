//! Names in a Notion export and the file names they get in the workspace. Notion ends every page and
//! database file with its 32-hex id (`Pillars 1a2b….md`) and names the folder of its children without it.

use crate::modules::files::names::taken_in;
use kioku_format::names;
use std::collections::{HashMap, HashSet};
use std::path::Path;

/// A page's file name for its title, as the importers name pages until they write slugs with `title:`: NFC, `:` and
/// `/` as the lookalikes `꞉` and `∕`, other characters that break paths or links and control characters as spaces,
/// runs of spaces one, no leading dots, cut to 200 bytes, "Untitled" for nothing left. A page named so reads its
/// title from its file name.
///
/// TODO: Name imported pages by `kioku_format::names::file_name` and write each one's `title:`, which the next step
/// of the format change does.
pub fn file_name(title: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    let replaced: String = title
        .nfc()
        .map(|c| match c {
            ':' => '\u{A789}',
            '/' => '\u{2215}',
            '\\' | '*' | '?' | '"' | '<' | '>' | '|' | '#' | '^' | '[' | ']' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let collapsed = replaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut name = collapsed.trim_start_matches('.').trim().to_string();
    if name.len() > 200 {
        let mut end = 200;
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

/// An attachment's file name as the importers name it until they write slugs: its stem like `file_name`, with `:`
/// and `/` as spaces, and its extension in lower case
pub fn asset_name(name: &str) -> String {
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() && extension.len() <= 8 => {
            (stem, Some(extension))
        }
        _ => (name, None),
    };
    let stem = file_name(&stem.replace([':', '/'], " "));
    return match extension {
        Some(extension) => format!("{stem}.{}", extension.to_lowercase()),
        None => stem,
    };
}

/// `name`, or with ` 2`, ` 3` and on added before its extension, the first whose `names::name_key` `is_taken` doesn't
/// hold, as the importers name pages until they write slugs
fn free_name(name: &str, is_dir: bool, is_taken: impl Fn(&str) -> bool) -> String {
    let (stem, extension) = if is_dir {
        (name, "")
    } else if names::is_page(name) {
        name.split_at(name.len() - 3)
    } else {
        match name.rfind('.') {
            Some(dot) if dot > 0 => name.split_at(dot),
            _ => (name, ""),
        }
    };
    for n in 1.. {
        let candidate = match n {
            1 => name.to_string(),
            n => format!("{stem} {n}{extension}"),
        };
        if !is_taken(&names::name_key(&candidate)) {
            return candidate;
        }
    }
    unreachable!("some name is free");
}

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

/// Names taken in each folder of the workspace, by the rule of `kioku_format::names::free_name`. Starts from what is
/// already on disk, so an import never overwrites a page, and keeps the names it claimed, since it writes the files
/// later.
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

    /// A free name in `folder` for `name`, a file or, with `is_dir`, a folder, claimed with its companion, which the
    /// import may make later, such as a page's folder of children
    fn claim(&mut self, folder: &str, name: &str, is_dir: bool) -> String {
        let root = self.root;
        let taken = self
            .taken
            .entry(folder.to_string())
            .or_insert_with(|| taken_in(root, folder));
        let claimed = free_name(name, is_dir, |key| taken.contains(key));
        taken.insert(names::name_key(&claimed));
        return claimed;
    }

    /// A free page name in `folder` for `name`, without `.md`: `name`, `name 2`, … whose folder of the same name, for
    /// its children, is free too
    pub fn claim_page(&mut self, folder: &str, name: &str) -> String {
        let page = self.claim(folder, &format!("{name}.md"), false);
        return names::strip_md(&page).to_string();
    }

    /// A free folder name, for folders that aren't a page's
    pub fn claim_folder(&mut self, folder: &str, name: &str) -> String {
        return self.claim(folder, name, true);
    }

    /// A free file name for an attachment, keeping its extension
    pub fn claim_file(&mut self, folder: &str, name: &str) -> String {
        return self.claim(folder, name, false);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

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
    fn claims_free_names_without_case() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("Notes.md"), "").unwrap();
        fs::create_dir(dir.path().join("Ideas")).unwrap();
        fs::write(dir.path().join("trip.md"), "").unwrap();
        let mut names = Names::new(dir.path());
        assert_eq!(names.claim_page("", "notes"), "notes 2");
        // The folder of a page's children must be free as well, and a folder's page
        assert_eq!(names.claim_page("", "Ideas"), "Ideas 2");
        assert_eq!(names.claim_page("", "Plan"), "Plan");
        assert_eq!(names.claim_page("", "plan"), "plan 2");
        assert_eq!(names.claim_folder("", "Trip"), "Trip 2");
        assert_eq!(names.claim_file("Plan", "a.png"), "a.png");
        assert_eq!(names.claim_file("Plan", "A.png"), "A 2.png");
    }
}
