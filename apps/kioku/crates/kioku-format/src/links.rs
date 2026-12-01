//! Which page a page link names, SPEC 7.1, one reading for the window, `kioku mcp` and every rewrite. A target is
//! the link's text before `#` or `|`, without `.md`. Names compare as `names::fold` compares them, and the first of
//! these steps that finds a page decides:
//!
//! 1. the page at that path from the workspace's root
//! 2. in a database's row, a row of the same database with that file name
//! 3. a page whose path ends with the target after a folder separator, a template only when no other page is
//! 4. a page whose title, or one of whose `aliases`, is the target, a template only when no other page is
//!
//! A link is ambiguous when the deciding step finds more than one page, or when a path step finds one and step 4
//! others, as after another tool changed a title. When no page matches, a database is found by its folder path, its
//! folder's name or its title.
//!
//! Writers write the file form (`file_form`): the shortest end of the page's path that names only that page.
//!
//! The pages come from a `Pages`, the app's index or `Changed`, the index as an op would leave it, which is how a
//! rename tells which links would name another page after it.

use crate::layout;
use crate::names::{fold, name_of, parent, same, stem_of, strip_md};
use std::collections::HashSet;

/// What a link names
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resolved {
    Page(String),
    /// More than one page fits, sorted by path
    Ambiguous(Vec<String>),
    Missing,
}

/// The pages and databases a link can name. Answers are workspace-relative paths, pages with `.md`.
pub trait Pages {
    /// The pages whose file name without `.md` is `name`, compared as names
    fn named(&self, name: &str) -> Vec<String>;
    /// The pages whose title, or one of whose aliases, is `title`, compared as names
    fn titled(&self, title: &str) -> Vec<String>;
    /// Every database, its folder and its title
    fn databases(&self) -> Vec<(String, String)>;
    /// Whether `folder` is a database
    fn is_database(&self, folder: &str) -> bool;
}

/// What `target`, written in the page at `from`, names
pub fn resolve(pages: &impl Pages, from: &str, target: &str) -> Resolved {
    let target = strip_md(target.trim().trim_matches('/'));
    if target.is_empty() {
        return Resolved::Missing;
    }
    let name = name_of(target);
    let named = pages.named(name);
    let by_path = by_path(pages, &named, from, target);
    let by_title = without_templates(pages.titled(target));
    match by_path.len() {
        0 => {}
        1 => {
            let found = &by_path[0];
            if by_title.is_empty() || by_title.contains(found) {
                return Resolved::Page(found.clone());
            }
            let mut all: Vec<String> = by_title;
            all.push(found.clone());
            return of(all);
        }
        _ => return of(by_path),
    }
    if !by_title.is_empty() {
        return of(by_title);
    }
    return database(pages, target);
}

/// Steps 1 to 3: the pages the target names by path
fn by_path(pages: &impl Pages, named: &[String], from: &str, target: &str) -> Vec<String> {
    let wanted = fold(target);
    let exact: Vec<String> = named
        .iter()
        .filter(|path| fold(strip_md(path)) == wanted)
        .cloned()
        .collect();
    if !exact.is_empty() {
        return exact;
    }
    let folder = parent(from);
    if !target.contains('/') && !folder.is_empty() && pages.is_database(folder) {
        let rows: Vec<String> = named
            .iter()
            .filter(|path| parent(path) == folder)
            .cloned()
            .collect();
        if !rows.is_empty() {
            return rows;
        }
    }
    let ending = format!("/{wanted}");
    let ends: Vec<String> = named
        .iter()
        .filter(|path| fold(strip_md(path)).ends_with(&ending))
        .cloned()
        .collect();
    return without_templates(ends);
}

/// The pages, without templates unless all are
fn without_templates(paths: Vec<String>) -> Vec<String> {
    let is_template = |path: &String| layout::template_database(path).is_some();
    if paths.iter().all(is_template) {
        return paths;
    }
    return paths
        .into_iter()
        .filter(|path| !is_template(path))
        .collect();
}

/// The database `target` names when no page does: by its folder's path, else by its folder's name or its title
/// when only one database has it
fn database(pages: &impl Pages, target: &str) -> Resolved {
    let databases = pages.databases();
    if let Some((folder, _)) = databases.iter().find(|(folder, _)| same(folder, target)) {
        return Resolved::Page(folder.clone());
    }
    let by_name: Vec<&String> = databases
        .iter()
        .filter(|(folder, title)| same(name_of(folder), target) || same(title, target))
        .map(|(folder, _)| folder)
        .collect();
    return match by_name.as_slice() {
        [one] => Resolved::Page((*one).clone()),
        _ => Resolved::Missing,
    };
}

fn of(mut paths: Vec<String>) -> Resolved {
    paths.sort();
    paths.dedup();
    return match paths.len() {
        0 => Resolved::Missing,
        1 => Resolved::Page(paths.remove(0)),
        _ => Resolved::Ambiguous(paths),
    };
}

/// The target a writer writes for a link from `from` to the page or database at `path`: the shortest end of its
/// path, without `.md`, that names only it, `garden-plan`, or `ideas/garden-plan` when another `garden-plan` is
/// there. The whole path when no end names only it.
pub fn file_form(pages: &impl Pages, from: &str, path: &str) -> String {
    let full = strip_md(path);
    let parts: Vec<&str> = full.split('/').collect();
    for start in (0..parts.len()).rev() {
        let candidate = parts[start..].join("/");
        if resolve(pages, from, &candidate) == Resolved::Page(path.to_string()) {
            return candidate;
        }
    }
    return full.to_string();
}

/// A page as `Changed` knows it after an op
#[derive(Debug, Clone)]
pub struct Entry {
    pub path: String,
    pub title: String,
    pub aliases: Vec<String>,
}

/// `base` as an op would leave it: the pages at `removed` gone, `added` there, and the databases moved by `moves`
pub struct Changed<'a, P: Pages> {
    pub base: &'a P,
    pub removed: HashSet<String>,
    pub added: Vec<Entry>,
    /// Folders and pages that moved, from and to, so a moved database is still one
    pub moves: Vec<(String, String)>,
    /// New titles of databases, by their folder after the moves
    pub database_titles: Vec<(String, String)>,
}

impl<P: Pages> Changed<'_, P> {
    /// Where `path` was before the moves
    fn before(&self, path: &str) -> String {
        for (from, to) in &self.moves {
            if path == to {
                return from.clone();
            }
            if let Some(rest) = path
                .strip_prefix(to.as_str())
                .and_then(|r| r.strip_prefix('/'))
            {
                return format!("{from}/{rest}");
            }
        }
        return path.to_string();
    }

    /// Where `path` is after the moves
    fn after(&self, path: &str) -> String {
        for (from, to) in &self.moves {
            if path == from {
                return to.clone();
            }
            if let Some(rest) = path
                .strip_prefix(from.as_str())
                .and_then(|r| r.strip_prefix('/'))
            {
                return format!("{to}/{rest}");
            }
        }
        return path.to_string();
    }

    fn kept(&self, paths: Vec<String>) -> Vec<String> {
        return paths
            .into_iter()
            .filter(|path| !self.removed.contains(path))
            .collect();
    }
}

impl<P: Pages> Pages for Changed<'_, P> {
    fn named(&self, name: &str) -> Vec<String> {
        let mut found = self.kept(self.base.named(name));
        found.extend(
            self.added
                .iter()
                .filter(|entry| same(stem_of(&entry.path), name))
                .map(|entry| entry.path.clone()),
        );
        return found;
    }

    fn titled(&self, title: &str) -> Vec<String> {
        let mut found = self.kept(self.base.titled(title));
        found.extend(
            self.added
                .iter()
                .filter(|entry| {
                    return same(&entry.title, title)
                        || entry.aliases.iter().any(|a| same(a, title));
                })
                .map(|entry| entry.path.clone()),
        );
        return found;
    }

    fn databases(&self) -> Vec<(String, String)> {
        return self
            .base
            .databases()
            .into_iter()
            .map(|(folder, title)| {
                let folder = self.after(&folder);
                let title = self
                    .database_titles
                    .iter()
                    .find(|(retitled, _)| *retitled == folder)
                    .map_or(title, |(_, title)| title.clone());
                return (folder, title);
            })
            .collect();
    }

    fn is_database(&self, folder: &str) -> bool {
        return self.base.is_database(&self.before(folder));
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// Pages in memory: path, title and aliases, and database folders with their titles
    #[derive(Default)]
    pub struct Memory {
        pub pages: Vec<Entry>,
        pub databases: Vec<(String, String)>,
    }

    impl Memory {
        pub fn page(mut self, path: &str, title: &str, aliases: &[&str]) -> Memory {
            self.pages.push(Entry {
                path: path.into(),
                title: title.into(),
                aliases: aliases.iter().map(|a| a.to_string()).collect(),
            });
            return self;
        }

        pub fn database(mut self, folder: &str, title: &str) -> Memory {
            self.databases.push((folder.into(), title.into()));
            return self;
        }
    }

    impl Pages for Memory {
        fn named(&self, name: &str) -> Vec<String> {
            return self
                .pages
                .iter()
                .filter(|p| same(stem_of(&p.path), name))
                .map(|p| p.path.clone())
                .collect();
        }

        fn titled(&self, title: &str) -> Vec<String> {
            return self
                .pages
                .iter()
                .filter(|p| same(&p.title, title) || p.aliases.iter().any(|a| same(a, title)))
                .map(|p| p.path.clone())
                .collect();
        }

        fn databases(&self) -> Vec<(String, String)> {
            return self.databases.clone();
        }

        fn is_database(&self, folder: &str) -> bool {
            return self.databases.iter().any(|(f, _)| f == folder);
        }
    }

    fn page(path: &str) -> Resolved {
        return Resolved::Page(path.into());
    }

    #[test]
    fn a_link_names_a_page_by_path_then_by_row_then_by_path_end_then_by_title() {
        let pages = Memory::default()
            .database("books", "Books")
            .page("garden-plan.md", "Garden plan", &[])
            .page("ideas/garden-plan.md", "Garden ideas", &["Plot"])
            .page("books/dune.md", "Dune", &[])
            .page("films/dune.md", "Dune (film)", &[])
            .page("van/wiring.md", "Wiring", &[]);
        // 1. By path from the root, in any case
        assert_eq!(
            resolve(&pages, "a.md", "garden-plan"),
            page("garden-plan.md")
        );
        assert_eq!(
            resolve(&pages, "a.md", "Ideas/Garden-Plan"),
            page("ideas/garden-plan.md")
        );
        // 2. A row of the linking row's database
        assert_eq!(
            resolve(&pages, "books/other.md", "dune"),
            page("books/dune.md")
        );
        // 3. A path's end, which may be ambiguous
        assert_eq!(resolve(&pages, "a.md", "wiring"), page("van/wiring.md"));
        assert_eq!(
            resolve(&pages, "a.md", "dune"),
            Resolved::Ambiguous(vec!["books/dune.md".into(), "films/dune.md".into()])
        );
        // 4. A title or an alias
        assert_eq!(
            resolve(&pages, "a.md", "garden ideas"),
            page("ideas/garden-plan.md")
        );
        assert_eq!(
            resolve(&pages, "a.md", "plot"),
            page("ideas/garden-plan.md")
        );
        assert_eq!(
            resolve(&pages, "a.md", "Garden plan"),
            page("garden-plan.md")
        );
        // A database by its folder or title, when no page has the name
        assert_eq!(resolve(&pages, "a.md", "Books"), page("books"));
        assert_eq!(resolve(&pages, "a.md", "nothing"), Resolved::Missing);
        assert_eq!(resolve(&pages, "a.md", ""), Resolved::Missing);
    }

    #[test]
    fn a_link_is_ambiguous_when_its_path_and_its_title_name_different_pages() {
        // Another tool changed meeting.md's title to "Standup", and notes.md is titled "Meeting"
        let pages =
            Memory::default()
                .page("meeting.md", "Standup", &[])
                .page("notes.md", "Meeting", &[]);
        assert_eq!(
            resolve(&pages, "a.md", "Meeting"),
            Resolved::Ambiguous(vec!["meeting.md".into(), "notes.md".into()])
        );
        // A page whose title is its own name, beside another of that title, isn't ambiguous by its file name
        let pages = Memory::default().page("meeting.md", "Meeting", &[]).page(
            "old/meeting-2.md",
            "Meeting",
            &[],
        );
        assert_eq!(resolve(&pages, "a.md", "meeting"), page("meeting.md"));
    }

    #[test]
    fn a_template_counts_only_when_no_other_page_does() {
        let pages = Memory::default()
            .database("journal", "Journal")
            .page("journal/_templates/daily.md", "Daily", &[])
            .page("daily.md", "Daily", &[]);
        assert_eq!(resolve(&pages, "a.md", "Daily"), page("daily.md"));
        let only = Memory::default().database("journal", "Journal").page(
            "journal/_templates/daily.md",
            "Daily",
            &[],
        );
        assert_eq!(
            resolve(&only, "a.md", "daily"),
            page("journal/_templates/daily.md")
        );
    }

    #[test]
    fn the_file_form_is_the_shortest_path_end_that_names_only_the_page() {
        let pages = Memory::default()
            .database("books", "Books")
            .page("garden-plan.md", "Garden plan", &[])
            .page("ideas/garden-plan.md", "Garden ideas", &[])
            .page("books/dune.md", "Dune", &[])
            .page("films/dune.md", "Dune", &[]);
        assert_eq!(file_form(&pages, "a.md", "garden-plan.md"), "garden-plan");
        assert_eq!(
            file_form(&pages, "a.md", "ideas/garden-plan.md"),
            "ideas/garden-plan"
        );
        assert_eq!(file_form(&pages, "a.md", "films/dune.md"), "films/dune");
        // A row names another row of its database by file name alone
        assert_eq!(file_form(&pages, "books/x.md", "books/dune.md"), "dune");
        assert_eq!(file_form(&pages, "a.md", "books"), "books");
    }

    #[test]
    fn changed_pages_read_as_an_op_would_leave_them() {
        let pages = Memory::default()
            .database("books", "Books")
            .page("garden-plan.md", "Garden plan", &[])
            .page("books/dune.md", "Dune", &[]);
        let changed = Changed {
            base: &pages,
            removed: ["garden-plan.md".to_string()].into(),
            added: vec![Entry {
                path: "allotment.md".into(),
                title: "Allotment".into(),
                aliases: vec![],
            }],
            moves: vec![("books".into(), "library".into())],
            database_titles: vec![("library".into(), "Library".into())],
        };
        assert_eq!(resolve(&changed, "a.md", "garden-plan"), Resolved::Missing);
        assert_eq!(resolve(&changed, "a.md", "Allotment"), page("allotment.md"));
        assert!(changed.is_database("library"));
        assert_eq!(
            changed.databases(),
            vec![("library".to_string(), "Library".to_string())]
        );
        assert_eq!(resolve(&changed, "a.md", "Library"), page("library"));
    }
}
