//! The names an import gives its files, by `kioku-format`'s rules: the slug of a page's or database's title, an
//! attachment's slug with its extension, and `-2`, `-3` on a clash. Names are claimed against what the workspace
//! holds when the import starts and what the import claimed since, as it writes its files later.

use kioku_format::names::{self, NameStyle};
use std::collections::{HashMap, HashSet};
use std::path::Path;

/// Names taken in each folder of the workspace, by the rule of `kioku_format::names::free_name`. Starts from what is
/// already on disk, so an import never overwrites a page, and keeps the names it claimed.
pub(crate) struct Names<'a> {
    root: &'a Path,
    taken: HashMap<String, HashSet<String>>,
}

impl<'a> Names<'a> {
    pub fn new(root: &'a Path) -> Names<'a> {
        Names {
            root,
            taken: HashMap::new(),
        }
    }

    /// A free name in `folder` for `name`, a file or, with `is_dir`, a folder, claimed with its companion, which the
    /// import may make later, such as a page's folder of subpages
    fn claim(&mut self, folder: &str, name: &str, is_dir: bool) -> String {
        let root = self.root;
        let taken = self
            .taken
            .entry(folder.to_string())
            .or_insert_with(|| taken_in(root, folder));
        let claimed = names::free_name(name, is_dir, |key| taken.contains(key));
        taken.insert(names::name_key(&claimed));
        claimed
    }

    /// The name of a page titled `title` in `folder`, without `.md`, whose folder of the same name, for its
    /// subpages, is free too
    pub fn claim_page(&mut self, folder: &str, title: &str) -> String {
        let name = names::file_name(title, NameStyle::Slug);
        let page = self.claim(folder, &format!("{name}.md"), false);
        names::strip_md(&page).to_string()
    }

    /// The name of a database titled `title` in `folder`, or of a folder of the source's own, whose page of the
    /// same name is free too
    pub fn claim_folder(&mut self, folder: &str, title: &str) -> String {
        let name = names::file_name(title, NameStyle::Slug);
        self.claim(folder, &name, true)
    }

    /// The name of an attachment called `name` in the source, keeping its extension
    pub fn claim_file(&mut self, folder: &str, name: &str) -> String {
        let name = names::asset_name(name, NameStyle::Slug);
        self.claim(folder, &name, false)
    }
}

/// What is in `folder` on disk by the key names clash by (`names::name_key`), hidden files included. Empty for a
/// folder that isn't there. The app names its own files against it too.
pub fn taken_in(root: &Path, folder: &str) -> HashSet<String> {
    let Ok(entries) = std::fs::read_dir(root.join(folder)) else {
        return HashSet::new();
    };
    entries
        .flatten()
        .map(|entry| names::name_key(&entry.file_name().to_string_lossy()))
        .collect()
}

/// A title as the target of a link to a page the import doesn't have, which may name a page with that title later:
/// without the characters that end a link's target, `[`, `]`, `|`, `#` and `^`, or control characters
pub(crate) fn dangling(title: &str) -> String {
    let replaced: String = title
        .chars()
        .map(|c| match c {
            '[' | ']' | '|' | '#' | '^' | '\\' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let target = replaced.split_whitespace().collect::<Vec<_>>().join(" ");
    if target.is_empty() {
        names::UNTITLED.to_string()
    } else {
        target
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn claims_slugs_free_without_case() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("notes.md"), "").unwrap();
        fs::create_dir(dir.path().join("ideas")).unwrap();
        fs::write(dir.path().join("Trip.md"), "").unwrap();
        let mut names = Names::new(dir.path());
        assert_eq!(names.claim_page("", "Notes"), "notes-2");
        // The folder of a page's subpages must be free as well, and a folder's page
        assert_eq!(names.claim_page("", "Ideas"), "ideas-2");
        assert_eq!(names.claim_page("", "Q1: plan"), "q1-plan");
        assert_eq!(names.claim_page("", "q1 plan"), "q1-plan-2");
        assert_eq!(names.claim_folder("", "Trip"), "trip-2");
        assert_eq!(names.claim_page("", ""), "untitled");
        assert_eq!(
            names.claim_file("q1-plan", "Beach Day.PNG"),
            "beach-day.png"
        );
        assert_eq!(
            names.claim_file("q1-plan", "beach day.png"),
            "beach-day-2.png"
        );
    }

    #[test]
    fn keeps_a_missing_pages_title_as_a_link_target() {
        assert_eq!(dangling("Order #12 [draft]"), "Order 12 draft");
        assert_eq!(dangling("Café | Notes"), "Café Notes");
        assert_eq!(dangling("  "), "untitled");
    }
}
