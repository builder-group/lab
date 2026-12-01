//! The names an import gives its files, by `kioku-format`'s rules, claimed against what the workspace holds when the
//! import starts and what the import claimed since, as it writes its files later.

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

/// What is in `folder` on disk by the key names clash by (`names::name_key`), hidden files included
fn taken_in(root: &Path, folder: &str) -> HashSet<String> {
    let Ok(entries) = std::fs::read_dir(root.join(folder)) else {
        return HashSet::new();
    };
    return entries
        .flatten()
        .map(|entry| names::name_key(&entry.file_name().to_string_lossy()))
        .collect();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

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
