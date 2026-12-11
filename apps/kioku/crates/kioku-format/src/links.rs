//! Which page a page link names, by the format's COMPATIBILITY "Links", one reading for every reader and every rewrite.
//! A target is the link's text before `#` or `|`, without `.md`. Names compare as `names::fold` compares them, and the
//! first of these steps that finds a page decides:
//!
//! 1. the page at that path from the workspace's root, whatever else the target names
//! 2. in a database's row, a row of the same database with that file name
//! 3. a page whose path ends with the target after a folder separator, a template only when no other page is
//! 4. a page whose title, or one of whose `aliases`, is the target, a template only when no other page is
//!
//! A link is ambiguous when the deciding step finds more than one page, or when step 2 or 3 finds one and step 4
//! others. When no page matches, a database is found by its folder path, its
//! folder's name or its title.
//!
//! Writers write a link's target as the page's path from the workspace's root without `.md` (`target_for`), so a
//! link they write names its page by step 1 wherever it is, and no title ever takes it.
//!
//! The pages come from a [`Pages`], such as an index of a workspace, or [`PagesAfterOp`], the pages as an op would
//! leave them, which is how a rename tells which links would name another page after it.
//!
//! ```
//! use kioku_format::links::{resolve, Pages, Resolved};
//! use kioku_format::names::{same, stem_of};
//!
//! /// Pages in memory: path and title
//! struct Workspace(Vec<(&'static str, &'static str)>);
//!
//! impl Pages for Workspace {
//!     fn named(&self, name: &str) -> Vec<String> {
//!         self.0.iter().filter(|(path, _)| same(stem_of(path), name)).map(|(path, _)| path.to_string()).collect()
//!     }
//!     fn titled(&self, title: &str) -> Vec<String> {
//!         self.0.iter().filter(|(_, t)| same(t, title)).map(|(path, _)| path.to_string()).collect()
//!     }
//!     fn databases(&self) -> Vec<(String, String)> {
//!         Vec::new()
//!     }
//!     fn is_database(&self, _: &str) -> bool {
//!         false
//!     }
//! }
//!
//! let pages = Workspace(vec![("van/wiring.md", "Wiring"), ("van/meeting.md", "Standup"), ("notes.md", "Meeting")]);
//! assert_eq!(resolve(&pages, "", "wiring"), Resolved::Page("van/wiring.md".into()));
//! assert_eq!(resolve(&pages, "", "van/meeting"), Resolved::Page("van/meeting.md".into()));
//! assert!(matches!(resolve(&pages, "", "Meeting"), Resolved::Ambiguous(_)));
//! assert_eq!(resolve(&pages, "", "nothing"), Resolved::Missing);
//! ```

use crate::names::{fold, name_of, parent, same, stem_of, strip_md, template_database};
use serde_json::Value;
use std::collections::HashSet;

/// What a link names
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum Resolved {
    /// The page at this path, with `.md`
    Page(String),
    /// No page, and the database whose folder this is
    Database(String),
    /// More than one page fits, sorted by path
    Ambiguous(Vec<String>),
    /// Nothing fits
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

/// What `target`, the text of a link before `#` or `|`, written in the page at `from`, names
pub fn resolve(pages: &impl Pages, from: &str, target: &str) -> Resolved {
    let target = strip_md(target.trim().trim_matches('/'));
    if target.is_empty() {
        return Resolved::Missing;
    }
    let name = name_of(target);
    let named = pages.named(name);
    let at_path = at_path(&named, target);
    if !at_path.is_empty() {
        return of(at_path);
    }
    let by_name = by_name(pages, &named, from, target);
    let by_title = without_templates(pages.titled(target));
    match by_name.len() {
        0 => {}
        1 => {
            let found = &by_name[0];
            if by_title.is_empty() || by_title.contains(found) {
                return Resolved::Page(found.clone());
            }
            let mut all: Vec<String> = by_title;
            all.push(found.clone());
            return of(all);
        }
        _ => return of(by_name),
    }
    if !by_title.is_empty() {
        return of(by_title);
    }
    database(pages, target)
}

/// Step 1: the pages at the target's path, more than one only where paths differ in letter case
fn at_path(named: &[String], target: &str) -> Vec<String> {
    let wanted = fold(target);
    named
        .iter()
        .filter(|path| fold(strip_md(path)) == wanted)
        .cloned()
        .collect()
}

/// Steps 2 and 3: the pages whose file name, or their path's end, the target is
fn by_name(pages: &impl Pages, named: &[String], from: &str, target: &str) -> Vec<String> {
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
    let ending = format!("/{}", fold(target));
    let ends: Vec<String> = named
        .iter()
        .filter(|path| fold(strip_md(path)).ends_with(&ending))
        .cloned()
        .collect();
    without_templates(ends)
}

/// The pages, without templates unless all are
fn without_templates(paths: Vec<String>) -> Vec<String> {
    let is_template = |path: &String| template_database(path).is_some();
    if paths.iter().all(is_template) {
        return paths;
    }
    paths
        .into_iter()
        .filter(|path| !is_template(path))
        .collect()
}

/// The database `target` names when no page does: by its folder's path, else by its folder's name or its title
/// when only one database has it
fn database(pages: &impl Pages, target: &str) -> Resolved {
    let databases = pages.databases();
    if let Some((folder, _)) = databases.iter().find(|(folder, _)| same(folder, target)) {
        return Resolved::Database(folder.clone());
    }
    let by_name: Vec<&String> = databases
        .iter()
        .filter(|(folder, title)| same(name_of(folder), target) || same(title, target))
        .map(|(folder, _)| folder)
        .collect();
    match by_name.as_slice() {
        [one] => Resolved::Database((*one).clone()),
        _ => Resolved::Missing,
    }
}

fn of(mut paths: Vec<String>) -> Resolved {
    paths.sort();
    paths.dedup();
    match paths.len() {
        0 => Resolved::Missing,
        1 => Resolved::Page(paths.remove(0)),
        _ => Resolved::Ambiguous(paths),
    }
}

/// The target a writer writes for a link to the page or database at `path`: its path from the workspace's root,
/// without `.md` for a page, `ideas/garden-plan` for `ideas/garden-plan.md`
#[must_use]
pub fn target_for(path: &str) -> String {
    strip_md(path).to_string()
}

// MARK: - Reading links

/// The target of a link whose text between `[[` and `]]` is `inner`: its text up to `#` or `|`, trimmed, without
/// `.md`
///
/// ```
/// assert_eq!(kioku_format::links::target("ideas/garden-plan.md#Beds|the beds"), "ideas/garden-plan");
/// ```
#[must_use]
pub fn target(inner: &str) -> &str {
    let end = inner.find(['#', '|']).unwrap_or(inner.len());
    strip_md(inner[..end].trim())
}

/// The target when all of `text` is one page link, as a relation's value in frontmatter is, `None` otherwise
///
/// ```
/// use kioku_format::links::parse_value;
///
/// assert_eq!(parse_value("[[Pillars/Health.md|Health]]"), Some("Pillars/Health"));
/// assert_eq!(parse_value("see [[Health]]"), None);
/// ```
#[must_use]
pub fn parse_value(text: &str) -> Option<&str> {
    let inner = text.trim().strip_prefix("[[")?.strip_suffix("]]")?;
    if inner.contains("]]") || inner.contains("[[") {
        return None;
    }
    Some(target(inner)).filter(|target| !target.is_empty())
}

/// The targets of a property's value: one link, or a list of them, leaving out what isn't a link
///
/// ```
/// use kioku_format::links::in_value;
/// use serde_json::json;
///
/// assert_eq!(in_value(&json!(["[[Health]]", "Sleep", "[[Goals/Run]]"])), ["Health", "Goals/Run"]);
/// ```
#[must_use]
pub fn in_value(value: &Value) -> Vec<String> {
    match value {
        Value::String(text) => parse_value(text).map(String::from).into_iter().collect(),
        Value::Array(items) => items
            .iter()
            .filter_map(|item| item.as_str().and_then(parse_value).map(String::from))
            .collect(),
        _ => Vec::new(),
    }
}

/// A property's value that is one link or a list of only links, empty items left out, as each link is written and
/// its target; `None` for any other value
///
/// ```
/// use kioku_format::links::only_in_value;
/// use serde_json::json;
///
/// assert_eq!(
///     only_in_value(&json!(["[[Health]]", "", "[[Goals/Run|Run]]"])),
///     Some(vec![("[[Health]]", "Health"), ("[[Goals/Run|Run]]", "Goals/Run")])
/// );
/// assert_eq!(only_in_value(&json!(["[[Health]]", "Sleep"])), None);
/// assert_eq!(only_in_value(&json!([])), None);
/// ```
#[must_use]
pub fn only_in_value(value: &Value) -> Option<Vec<(&str, &str)>> {
    let items: Vec<&Value> = match value {
        Value::String(_) => vec![value],
        Value::Array(items) => items
            .iter()
            .filter(|item| !item.is_null() && item.as_str() != Some(""))
            .collect(),
        _ => return None,
    };
    if items.is_empty() {
        return None;
    }
    items
        .into_iter()
        .map(|item| {
            let text = item.as_str()?;
            Some((text, parse_value(text)?))
        })
        .collect()
}

// MARK: - Relations

/// A database's rows, which a relation's link names before any other page (the spec's section 7.3)
pub trait Rows {
    /// A row, such as its place in a list or its path
    type Row;
    /// The rows whose file name without `.md` is `name`, compared as names
    fn named(&self, name: &str) -> Vec<Self::Row>;
    /// A row's path from the workspace's root, with `.md`
    fn path<'a>(&'a self, row: &'a Self::Row) -> &'a str;
    /// The first row whose title is `title`, compared as names
    fn titled(&self, title: &str) -> Option<Self::Row>;
}

/// The row of a relation's target database that the link `target` names, by section 7.3: a row whose path is the
/// target or ends with it after a folder separator, else a row titled as the target. `None` leaves the link to
/// [`resolve`] over every page.
pub fn resolve_row<R: Rows>(rows: &R, target: &str) -> Option<R::Row> {
    let target = strip_md(target.trim().trim_matches('/'));
    if target.is_empty() {
        return None;
    }
    let wanted = fold(target);
    let ending = format!("/{wanted}");
    let by_path = rows.named(name_of(target)).into_iter().find(|row| {
        let page = fold(strip_md(rows.path(row)));
        page == wanted || page.ends_with(&ending)
    });
    by_path.or_else(|| rows.titled(target))
}

/// A page as links match it: its path, title and aliases
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkedPage {
    /// The page's path from the workspace's root, with `.md`
    pub path: String,
    /// The page's title
    pub title: String,
    /// The page's `aliases`
    pub aliases: Vec<String>,
}

/// `base` as an op would leave it: the pages at `removed` gone, `added` there, and the databases moved by `moves`
#[derive(Debug)]
pub struct PagesAfterOp<'a, P: Pages> {
    /// The pages before the op
    pub base: &'a P,
    /// The paths of pages the op removes or moves away, before the op
    pub removed: HashSet<String>,
    /// The pages the op adds or moves in, after the op
    pub added: Vec<LinkedPage>,
    /// Folders and pages that moved, from and to, so a moved database is still one
    pub moves: Vec<(String, String)>,
    /// New titles of databases, by their folder after the moves
    pub database_titles: Vec<(String, String)>,
}

impl<P: Pages> PagesAfterOp<'_, P> {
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
        path.to_string()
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
        path.to_string()
    }

    fn kept(&self, paths: Vec<String>) -> Vec<String> {
        paths
            .into_iter()
            .filter(|path| !self.removed.contains(path))
            .collect()
    }
}

impl<P: Pages> Pages for PagesAfterOp<'_, P> {
    fn named(&self, name: &str) -> Vec<String> {
        let mut found = self.kept(self.base.named(name));
        found.extend(
            self.added
                .iter()
                .filter(|entry| same(stem_of(&entry.path), name))
                .map(|entry| entry.path.clone()),
        );
        found
    }

    fn titled(&self, title: &str) -> Vec<String> {
        let mut found = self.kept(self.base.titled(title));
        found.extend(
            self.added
                .iter()
                .filter(|entry| {
                    same(&entry.title, title) || entry.aliases.iter().any(|a| same(a, title))
                })
                .map(|entry| entry.path.clone()),
        );
        found
    }

    fn databases(&self) -> Vec<(String, String)> {
        self.base
            .databases()
            .into_iter()
            .map(|(folder, title)| {
                let folder = self.after(&folder);
                let title = self
                    .database_titles
                    .iter()
                    .find(|(retitled, _)| *retitled == folder)
                    .map_or(title, |(_, title)| title.clone());
                (folder, title)
            })
            .collect()
    }

    fn is_database(&self, folder: &str) -> bool {
        self.base.is_database(&self.before(folder))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Pages in memory: path, title and aliases, and database folders with their titles
    #[derive(Default)]
    pub struct Memory {
        pub pages: Vec<LinkedPage>,
        pub databases: Vec<(String, String)>,
    }

    impl Memory {
        pub fn page(mut self, path: &str, title: &str, aliases: &[&str]) -> Memory {
            self.pages.push(LinkedPage {
                path: path.into(),
                title: title.into(),
                aliases: aliases.iter().map(|a| a.to_string()).collect(),
            });
            self
        }

        pub fn database(mut self, folder: &str, title: &str) -> Memory {
            self.databases.push((folder.into(), title.into()));
            self
        }
    }

    impl Pages for Memory {
        fn named(&self, name: &str) -> Vec<String> {
            self.pages
                .iter()
                .filter(|p| same(stem_of(&p.path), name))
                .map(|p| p.path.clone())
                .collect()
        }

        fn titled(&self, title: &str) -> Vec<String> {
            self.pages
                .iter()
                .filter(|p| same(&p.title, title) || p.aliases.iter().any(|a| same(a, title)))
                .map(|p| p.path.clone())
                .collect()
        }

        fn databases(&self) -> Vec<(String, String)> {
            self.databases.clone()
        }

        fn is_database(&self, folder: &str) -> bool {
            self.databases.iter().any(|(f, _)| f == folder)
        }
    }

    fn page(path: &str) -> Resolved {
        Resolved::Page(path.into())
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
        assert_eq!(
            resolve(&pages, "a.md", "Books"),
            Resolved::Database("books".into())
        );
        assert_eq!(
            resolve(&pages, "a.md", "books"),
            Resolved::Database("books".into())
        );
        assert_eq!(resolve(&pages, "a.md", "nothing"), Resolved::Missing);
        assert_eq!(resolve(&pages, "a.md", ""), Resolved::Missing);
    }

    #[test]
    fn a_full_path_names_its_page_whatever_another_is_titled() {
        // Kioku wrote `[[meeting]]` for meeting.md, and later another page was titled "Meeting"
        let pages = Memory::default()
            .page("meeting.md", "Standup", &[])
            .page("notes.md", "Meeting", &["work/meeting"])
            .page("work/meeting.md", "Review", &[]);
        assert_eq!(resolve(&pages, "a.md", "meeting"), page("meeting.md"));
        assert_eq!(
            resolve(&pages, "a.md", "work/meeting"),
            page("work/meeting.md")
        );
    }

    #[test]
    fn a_link_is_ambiguous_when_a_path_end_and_a_title_name_different_pages() {
        let pages = Memory::default()
            .page("work/meeting.md", "Standup", &[])
            .page("notes.md", "Meeting", &[]);
        assert_eq!(
            resolve(&pages, "a.md", "Meeting"),
            Resolved::Ambiguous(vec!["notes.md".into(), "work/meeting.md".into()])
        );
        // A page whose title is its own name, beside another of that title, isn't ambiguous by its file name
        let pages = Memory::default()
            .page("work/meeting.md", "Meeting", &[])
            .page("old/meeting-2.md", "Meeting", &[]);
        assert_eq!(resolve(&pages, "a.md", "meeting"), page("work/meeting.md"));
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
    fn a_writer_writes_the_path_from_the_root() {
        assert_eq!(target_for("garden-plan.md"), "garden-plan");
        assert_eq!(target_for("ideas/garden-plan.md"), "ideas/garden-plan");
        assert_eq!(target_for("books/Dune.MD"), "books/Dune");
        // A database by its folder
        assert_eq!(target_for("trips/packing"), "trips/packing");
    }

    #[test]
    fn changed_pages_read_as_an_op_would_leave_them() {
        let pages = Memory::default()
            .database("books", "Books")
            .page("garden-plan.md", "Garden plan", &[])
            .page("books/dune.md", "Dune", &[]);
        let changed = PagesAfterOp {
            base: &pages,
            removed: ["garden-plan.md".to_string()].into(),
            added: vec![LinkedPage {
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
        assert_eq!(
            resolve(&changed, "a.md", "Library"),
            Resolved::Database("library".into())
        );
    }

    /// A database's rows: path and title
    struct Table(Vec<(&'static str, &'static str)>);

    impl Rows for Table {
        type Row = usize;

        fn named(&self, name: &str) -> Vec<usize> {
            let rows = self.0.iter().enumerate();
            rows.filter(|(_, (path, _))| same(stem_of(path), name))
                .map(|(i, _)| i)
                .collect()
        }

        fn path<'a>(&'a self, row: &'a usize) -> &'a str {
            self.0[*row].0
        }

        fn titled(&self, title: &str) -> Option<usize> {
            self.0.iter().position(|(_, t)| same(t, title))
        }
    }

    #[test]
    fn a_relation_names_a_row_by_its_path_or_an_end_of_it_then_by_its_title() {
        let table = Table(vec![
            ("life/pillars/health.md", "Body"),
            ("pillars/wealth.md", "Health"),
        ]);
        assert_eq!(resolve_row(&table, "health"), Some(0));
        assert_eq!(resolve_row(&table, "Pillars/Health.md"), Some(0));
        assert_eq!(resolve_row(&table, "body"), Some(0), "by title");
        assert_eq!(resolve_row(&table, "areas/health"), None);
        assert_eq!(resolve_row(&table, "alth"), None);
    }
}
