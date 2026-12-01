//! Imports a Notion export (Settings → Export → Markdown & CSV, with subpages) into a workspace.
//!
//! - **Pages** keep the export's hierarchy without Notion's ids. A page with children is `Name.md` with
//!   its children, and its attachments, in the folder `Name/` beside it.
//! - **Databases** become folders with a `database.yaml`. Each `… (DB) <id>_all.csv` and its folder of
//!   row pages is one database, named without " (DB)". When a page holds nothing but one database, as
//!   wrapper pages in a PPV setup do, the database takes the page's place and name, and the page's text
//!   stays as `Name.md` beside the folder, like a page with children. A database page's own text does the
//!   same.
//! - **Properties** come from the `Prop: value` block at the top of each row page, and their types are
//!   inferred from all values, see `values.rs`. Values that are Notion links, which is how formulas and
//!   rollups often export, are dropped and listed in the report.
//! - **Relations** are wikilinks to row titles, resolved by Notion's ids. Notion exports both sides of a
//!   two-way relation; the side with fewer links per row is stored, with the other one as its `reverse:`.
//! - **Links** between pages become wikilinks, attachments are copied, and database links on their own
//!   line, how Notion exports inline databases and linked views, become ` ```kioku-view ` blocks.
//! - **Date mentions** become `@2026-12-02`, and pages titled with only a mention of their day are named by
//!   it, see `mentions.rs`. Callouts keep their emoji, see `callouts.rs`.
//! - **Toggles** become `:::toggle`, where the export tells them from bullets, see `toggles.rs`.
//! - **The report**, `Imported from Notion.md`, lists counts, inferred types and what couldn't be
//!   imported. The import is saved as one version.

mod callouts;
pub mod commands;
mod markdown;
mod mentions;
mod names;
pub mod notion_api;
mod report;
mod source;
mod toggles;
mod values;

#[cfg(test)]
mod tests;

use crate::modules::files;
use crate::modules::history;
use kioku_format::format::Format;
use kioku_format::frontmatter;
use kioku_format::names::{database_file, fold, join, name_of, parent};
use markdown::{BodyStats, Rewriter, Target, ViewNote};
use names::{asset_name, file_name, Names};
use serde::Serialize;
use source::Export;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;
use values::Inferred;

/// An imported page's `text` at `path`, with `title:`, its file's name, when its text starts with a level-1 heading,
/// which a page without the key would show as its title instead (SPEC 2.1). In Notion that heading is part of the
/// page's text, and the title is what names the file.
fn with_heading_kept(text: &str, path: &str) -> String {
    if kioku_markdown::parse(text).title.is_none() {
        return text.to_string();
    }
    let name = kioku_format::names::stem_of(path);
    return kioku_format::title::with_title(text, name, true).unwrap_or_else(|_| text.to_string());
}

pub const REPORT_TITLE: &str = "Imported from Notion";

/// How far a running import is, sent to the window as `import-progress` events
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct ImportProgress {
    pub phase: &'static str,
    pub done: usize,
    pub total: usize,
    /// Requests sent to Notion and files downloaded so far, resumed runs' included; 0 where nothing is asked
    pub requests: usize,
}

#[derive(Debug, Clone, Default, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    /// The report page
    pub report: String,
    pub pages: usize,
    pub databases: usize,
    pub rows: usize,
    pub relation_links: usize,
    pub unresolved_relation_links: usize,
    pub page_links: usize,
    pub unresolved_page_links: usize,
    pub views: usize,
    /// Linked views of databases the export doesn't have, left out
    pub missing_views: usize,
    pub attachments: usize,
    pub skipped: usize,
    pub seconds: f64,
}

pub fn import_notion(
    root: &Path,
    source: &Path,
    progress: &dyn Fn(ImportProgress),
) -> Result<ImportSummary, String> {
    let started = Instant::now();
    progress(ImportProgress {
        phase: "Reading the export",
        done: 0,
        total: 0,
        requests: 0,
    });
    let mut export = Export::open(source)?;
    crate::environment::workspace::init(root)?;
    let mut import = Import::new(root, &export)?;
    if import.pages.is_empty() {
        return Err("This doesn't look like a Notion export: it has no pages".to_string());
    }
    let _staging = Staging::create(&import.staging)?;
    import.read_pages(&mut export, progress)?;
    import.layout();
    import.read_databases(&mut export)?;
    import.pair_relations();
    import.write(&mut export, progress)?;
    let source_name = source
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    return import.finish(&source_name, started, progress);
}

/// `kioku import-notion <workspace> <export>`: imports into a folder, made a workspace if needed, and
/// prints the summary as JSON
pub fn run_cli(args: &[String]) -> i32 {
    let [root, source] = args else {
        eprintln!("Usage: kioku import-notion <workspace folder> <export zip or folder>");
        return 2;
    };
    let result = crate::modules::workspace::open(root.clone()).and_then(|_| {
        let progress = |p: ImportProgress| eprintln!("{}: {}/{}", p.phase, p.done, p.total);
        let root = crate::environment::workspace::root(root)?;
        return Ok(import_notion(&root, Path::new(source), &progress)?);
    });
    return match result {
        Ok(summary) => {
            println!(
                "{}",
                serde_json::to_string_pretty(&summary).unwrap_or_default()
            );
            0
        }
        Err(message) => {
            eprintln!("{message}");
            1
        }
    };
}

// MARK: - The export, classified

struct Page {
    entry: usize,
    /// Folder in the export
    dir: String,
    /// File name without the id and `.md`, which is also the name of its children's folder
    name: String,
    id: Option<String>,
    title: String,
    has_text: bool,
    /// The database this page is a row of
    row_of: Option<usize>,
    /// The database this page is the page of
    page_of: Option<usize>,
    /// Kept only for rows, to read properties once the database's names are known
    first_paragraph: Vec<String>,
    /// Properties as exported, when the first paragraph held them
    properties: Option<Vec<(String, String)>>,
    /// Relation links by property name as exported
    relations: BTreeMap<String, Vec<RelLink>>,
    /// Path in the workspace without `.md`, when the page is written
    out: Option<String>,
}

#[cfg(test)]
impl Page {
    fn for_test(title: &str, row_of: usize) -> Page {
        return Page {
            entry: 0,
            dir: String::new(),
            name: title.to_string(),
            id: None,
            title: title.to_string(),
            has_text: false,
            row_of: Some(row_of),
            page_of: None,
            first_paragraph: Vec::new(),
            properties: None,
            relations: BTreeMap::new(),
            out: Some(title.to_string()),
        };
    }
}

#[cfg(test)]
impl Database {
    fn for_test(folder: &str) -> Database {
        return Database {
            csv: 0,
            dir: String::new(),
            base: folder.to_string(),
            id: String::new(),
            rows_dir: folder.to_string(),
            page: None,
            wrapper: None,
            rows: Vec::new(),
            csv_rows: 0,
            title_column: None,
            folder: folder.to_string(),
            properties: Vec::new(),
            views: Vec::new(),
            has_note: false,
        };
    }
}

#[derive(Debug, Clone, PartialEq)]
enum RelLink {
    Row(usize),
    Unresolved(String),
}

struct Database {
    csv: usize,
    dir: String,
    base: String,
    id: String,
    rows_dir: String,
    page: Option<usize>,
    wrapper: Option<usize>,
    rows: Vec<usize>,
    csv_rows: usize,
    title_column: Option<String>,
    /// Folder in the workspace
    folder: String,
    properties: Vec<Prop>,
    views: Vec<ViewNote>,
    /// Whether the database's text, or its wrapper page's, is written as `folder.md`
    has_note: bool,
}

#[derive(Debug, Clone)]
struct Prop {
    name: String,
    /// The name in the export
    source: String,
    kind: Kind,
}

#[derive(Debug, Clone)]
enum Kind {
    Value(Inferred),
    Relation {
        target: usize,
        reverse: Option<String>,
    },
    /// The other side of a two-way relation stored by `property` in `database`
    ReverseOf {
        database: usize,
        property: String,
    },
    Dropped(&'static str),
}

struct Import<'a> {
    root: &'a Path,
    names: Names<'a>,
    pages: Vec<Page>,
    databases: Vec<Database>,
    /// Attachments: entry and folder in the export
    assets: Vec<(usize, String)>,
    asset_out: HashMap<String, String>,
    asset_out_folded: HashMap<String, String>,
    skipped: Vec<(String, &'static str)>,
    page_by_id: HashMap<String, usize>,
    database_by_id: HashMap<String, usize>,
    database_by_short_id: HashMap<String, usize>,
    database_by_folder: HashMap<String, usize>,
    rows_dirs: HashMap<String, usize>,
    dirs: HashSet<String>,
    subdirs: HashMap<String, Vec<String>>,
    pages_in: HashMap<String, Vec<usize>>,
    databases_in: HashMap<String, Vec<usize>>,
    dir_map: HashMap<String, String>,
    /// How many pages have each folded title, to write links by title only when that is unambiguous
    title_counts: HashMap<String, usize>,
    written: Vec<String>,
    stats: BodyStats,
    /// Where files are written until the import is complete, see `Staging`
    staging: PathBuf,
    /// The day of the export, for Notion's relative date mentions such as `@Today`
    today: Option<chrono::NaiveDate>,
}

/// A database property's name from its CSV column: without the " (DB)" some name their relations with, as
/// databases are named, unless another column already has that name. "Name" is the title in Kioku.
fn property_name(source: &str, columns: &[String]) -> String {
    let stripped = source
        .strip_suffix(" (DB)")
        .filter(|s| !s.trim().is_empty())
        .filter(|s| !columns.iter().any(|c| c.eq_ignore_ascii_case(s)));
    let name = stripped.unwrap_or(source);
    if name.eq_ignore_ascii_case("name") {
        return format!("{name} (Notion)");
    }
    return name.to_string();
}

/// Resolves `..` and `.` in a relative path, or `None` when it leaves the export
fn normalize(path: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            part => parts.push(part),
        }
    }
    return Some(parts.join("/"));
}

/// A URL from the folder `from` to `to`, both in the workspace
fn relative_url(from: &str, to: &str) -> String {
    let from: Vec<&str> = from.split('/').filter(|p| !p.is_empty()).collect();
    let to_parts: Vec<&str> = to.split('/').collect();
    let common = from
        .iter()
        .zip(&to_parts)
        .take_while(|(a, b)| a == b)
        .count();
    let mut parts: Vec<String> = vec!["..".to_string(); from.len() - common];
    parts.extend(to_parts[common..].iter().map(|p| p.to_string()));
    return markdown::encode_url(&parts.join("/"));
}

fn strip_ext<'s>(name: &'s str, ext: &str) -> Option<&'s str> {
    let cut = name.len().checked_sub(ext.len())?;
    return (name.is_char_boundary(cut) && name[cut..].eq_ignore_ascii_case(ext))
        .then(|| &name[..cut]);
}

fn short_id(id: &str) -> String {
    return format!("{}-{}", &id[..4], &id[28..]);
}

impl<'a> Import<'a> {
    fn new(root: &'a Path, export: &Export) -> Result<Import<'a>, String> {
        let mut import = Import {
            root,
            names: Names::new(root),
            pages: Vec::new(),
            databases: Vec::new(),
            assets: Vec::new(),
            asset_out: HashMap::new(),
            asset_out_folded: HashMap::new(),
            skipped: Vec::new(),
            page_by_id: HashMap::new(),
            database_by_id: HashMap::new(),
            database_by_short_id: HashMap::new(),
            database_by_folder: HashMap::new(),
            rows_dirs: HashMap::new(),
            dirs: HashSet::new(),
            subdirs: HashMap::new(),
            pages_in: HashMap::new(),
            databases_in: HashMap::new(),
            dir_map: HashMap::new(),
            title_counts: HashMap::new(),
            written: Vec::new(),
            stats: BodyStats::default(),
            staging: Staging::path_for(root)?,
            today: export.day,
        };
        let mut view_csvs = Vec::new();
        for (entry, item) in export.entries.iter().enumerate() {
            let dir = parent(&item.path).to_string();
            let file = name_of(&item.path);
            let mut ancestor = dir.as_str();
            while !ancestor.is_empty() && import.dirs.insert(ancestor.to_string()) {
                let up = parent(ancestor);
                import
                    .subdirs
                    .entry(up.to_string())
                    .or_default()
                    .push(ancestor.to_string());
                ancestor = up;
            }
            if let Some(stem) = strip_ext(file, ".md") {
                let (name, id) = names::split_id(stem);
                import.pages.push(Page {
                    entry,
                    dir,
                    name: name.to_string(),
                    id: id.map(String::from),
                    title: String::new(),
                    has_text: false,
                    row_of: None,
                    page_of: None,
                    first_paragraph: Vec::new(),
                    properties: None,
                    relations: BTreeMap::new(),
                    out: None,
                });
            } else if let Some(stem) = strip_ext(file, "_all.csv") {
                match names::split_id(stem) {
                    (base, Some(id)) => import.databases.push(Database {
                        csv: entry,
                        rows_dir: join(&dir, base),
                        dir,
                        base: base.to_string(),
                        id: id.to_string(),
                        page: None,
                        wrapper: None,
                        rows: Vec::new(),
                        csv_rows: 0,
                        title_column: None,
                        folder: String::new(),
                        properties: Vec::new(),
                        views: Vec::new(),
                        has_note: false,
                    }),
                    _ => view_csvs.push(entry),
                }
            } else if strip_ext(file, ".csv").is_some() {
                import.skipped.push((
                    item.path.clone(),
                    "CSV of one view; the database's full CSV is used",
                ));
            } else {
                import.assets.push((entry, dir));
            }
        }
        for (i, page) in import.pages.iter().enumerate() {
            if let Some(id) = &page.id {
                import.page_by_id.insert(id.clone(), i);
            }
        }
        // A CSV is a database when its page or its folder of rows was exported with it
        let mut real = Vec::new();
        for database in std::mem::take(&mut import.databases) {
            let has_page = import.page_by_id.contains_key(&database.id);
            if has_page || import.dirs.contains(&database.rows_dir) {
                real.push(database);
            } else {
                view_csvs.push(database.csv);
            }
        }
        import.databases = real;
        for (d, database) in import.databases.iter_mut().enumerate() {
            import.database_by_id.insert(database.id.clone(), d);
            import
                .database_by_short_id
                .entry(short_id(&database.id))
                .or_insert(d);
            import
                .rows_dirs
                .entry(database.rows_dir.clone())
                .or_insert(d);
            import
                .databases_in
                .entry(database.dir.clone())
                .or_default()
                .push(d);
            database.page = import.page_by_id.get(&database.id).copied();
        }
        for entry in view_csvs {
            let path = &export.entries[entry].path;
            import.skipped.push((
                path.clone(),
                "CSV of a linked view; the database it shows is imported",
            ));
        }
        for (i, page) in import.pages.iter_mut().enumerate() {
            page.row_of = import.rows_dirs.get(&page.dir).copied();
            if let Some(d) = page
                .id
                .as_ref()
                .and_then(|id| import.database_by_id.get(id))
            {
                if import.databases[*d].page == Some(i) {
                    page.page_of = Some(*d);
                    page.row_of = None;
                }
            }
            if let Some(d) = page.row_of {
                import.databases[d].rows.push(i);
            }
            import.pages_in.entry(page.dir.clone()).or_default().push(i);
        }
        return Ok(import);
    }

    // MARK: - Reading

    fn read_pages(
        &mut self,
        export: &mut Export,
        progress: &dyn Fn(ImportProgress),
    ) -> Result<(), String> {
        let total = self.pages.len();
        for i in 0..total {
            if i % 250 == 0 {
                progress(ImportProgress {
                    phase: "Reading pages",
                    done: i,
                    total,
                    requests: 0,
                });
            }
            let text = export.read_text(self.pages[i].entry)?;
            let split = markdown::split_page(&text);
            let dir = self.pages[i].dir.clone();
            let has_text = markdown::has_text(split.body, &|href| {
                return self.database_of_href(&dir, href).is_some();
            });
            let page = &mut self.pages[i];
            page.title = split
                .title
                .clone()
                .filter(|t| !t.is_empty())
                .unwrap_or_else(|| page.name.clone());
            // A daily page titled with a mention of its day is named by the day
            if let Some(day) = mentions::title_day(&page.title, self.today) {
                page.title = day;
            }
            page.has_text = has_text;
            if page.row_of.is_some() {
                page.first_paragraph = split
                    .first_paragraph
                    .iter()
                    .map(|l| l.to_string())
                    .collect();
            }
        }
        return Ok(());
    }

    /// The database a link from `dir` points at: its CSV, the CSV of a linked view, or its page
    fn database_of_href(&self, dir: &str, href: &str) -> Option<usize> {
        let path = self.export_path(dir, href)?;
        let file = name_of(&path);
        if let Some(stem) = strip_ext(file, "_all.csv").or_else(|| strip_ext(file, ".csv")) {
            if let (_, Some(id)) = names::split_id(stem) {
                return self.database_by_id.get(id).copied();
            }
            if let (_, Some(short)) = names::split_short_id(stem) {
                return self.database_by_short_id.get(short).copied();
            }
            return None;
        }
        let stem = strip_ext(file, ".md")?;
        let id = names::split_id(stem).1?;
        let page = *self.page_by_id.get(id)?;
        return self.pages[page].page_of;
    }

    /// The export path a relative link from `dir` names
    fn export_path(&self, dir: &str, href: &str) -> Option<String> {
        // Notion leaves `#` unencoded in paths, as in `Order #12/image.png`, so only a bare `#heading` is
        // an anchor
        let is_anchor = href.starts_with('#') && !href.contains('/');
        if href.contains("://")
            || href.starts_with("data:")
            || href.starts_with("mailto:")
            || is_anchor
        {
            return None;
        }
        let decoded = percent_encoding::percent_decode_str(href).decode_utf8_lossy();
        let decoded: String =
            unicode_normalization::UnicodeNormalization::nfc(decoded.as_ref()).collect();
        return normalize(&join(dir, &decoded));
    }

    // MARK: - Layout

    fn layout(&mut self) {
        self.layout_dir("", "");
        // Titles of written pages and of pages already in the workspace
        let existing = files::list(self.root).unwrap_or_default();
        let mut counts: HashMap<String, usize> = HashMap::new();
        for entry in existing.iter().filter(|e| !e.is_dir) {
            if let Some(stem) = strip_ext(name_of(&entry.path), ".md") {
                *counts.entry(fold(stem)).or_default() += 1;
            }
        }
        for page in &self.pages {
            if let Some(out) = &page.out {
                *counts.entry(fold(name_of(out))).or_default() += 1;
            }
        }
        for database in self.databases.iter().filter(|d| d.has_note) {
            *counts.entry(fold(name_of(&database.folder))).or_default() += 1;
        }
        self.title_counts = counts;
    }

    /// The workspace folder for an export folder, laying out a folder of its own when it has none
    fn out_dir(&mut self, dir: &str) -> String {
        if let Some(out) = self.dir_map.get(dir) {
            return out.clone();
        }
        let up = self.out_dir(parent(dir));
        let name = self.names.claim_folder(&up, &file_name(name_of(dir)));
        let out = join(&up, &name);
        self.dir_map.insert(dir.to_string(), out.clone());
        return out;
    }

    fn has_children(&self, dir: &str, name: &str) -> bool {
        let child = join(dir, name);
        return self.dirs.contains(&child) && !self.rows_dirs.contains_key(&child);
    }

    /// The one database a page's folder holds, when it holds nothing else
    fn only_database(&self, child: &str) -> Option<usize> {
        let databases = self.databases_in.get(child)?;
        let [database] = databases.as_slice() else {
            return None;
        };
        let rows_dir = &self.databases[*database].rows_dir;
        let other_pages = self
            .pages_in
            .get(child)
            .is_some_and(|pages| pages.iter().any(|p| self.pages[*p].page_of.is_none()));
        let other_dirs = self
            .subdirs
            .get(child)
            .is_some_and(|dirs| dirs.iter().any(|d| d != rows_dir));
        return (!other_pages && !other_dirs).then_some(*database);
    }

    fn layout_dir(&mut self, dir: &str, out: &str) {
        self.dir_map.insert(dir.to_string(), out.to_string());
        if let Some(&database) = self.rows_dirs.get(dir) {
            self.layout_rows(database, dir, out);
        } else {
            let mut pages: Vec<usize> = self.pages_in.get(dir).cloned().unwrap_or_default();
            pages.retain(|p| self.pages[*p].page_of.is_none());
            pages.sort_by_key(|p| (fold(&self.pages[*p].title), *p));
            for p in pages {
                let (name, title) = (self.pages[p].name.clone(), self.pages[p].title.clone());
                let child = join(dir, &name);
                let has_children = self.has_children(dir, &name);
                let only = has_children.then(|| self.only_database(&child)).flatten();
                let file_name = file_name(&title);
                let claimed = self.names.claim_page(out, &file_name);
                let path = join(out, &claimed);
                match only {
                    Some(database) => {
                        self.databases[database].wrapper = Some(p);
                        self.dir_map.insert(child.clone(), path.clone());
                        self.place_database(database, path);
                    }
                    None => {
                        self.pages[p].out = Some(path.clone());
                        if has_children {
                            self.layout_dir(&child, &path);
                        }
                    }
                }
            }
            let databases: Vec<usize> = self.databases_in.get(dir).cloned().unwrap_or_default();
            for database in databases {
                if !self.databases[database].folder.is_empty() {
                    continue;
                }
                let title = match self.databases[database].page {
                    Some(page) => self.pages[page].title.clone(),
                    None => self.databases[database].base.clone(),
                };
                let title = title.strip_suffix(" (DB)").unwrap_or(&title).to_string();
                let claimed = self.names.claim_page(out, &file_name(&title));
                self.place_database(database, join(out, &claimed));
            }
        }
        let mut subdirs = self.subdirs.get(dir).cloned().unwrap_or_default();
        subdirs.sort();
        for sub in subdirs {
            if !self.dir_map.contains_key(&sub) {
                let name = self.names.claim_folder(out, &file_name(name_of(&sub)));
                self.layout_dir(&sub, &join(out, &name));
            }
        }
    }

    fn place_database(&mut self, database: usize, folder: String) {
        let has_note = {
            let db = &self.databases[database];
            let text = |p: Option<usize>| p.is_some_and(|p| self.pages[p].has_text);
            text(db.page) || text(db.wrapper)
        };
        let db = &mut self.databases[database];
        db.folder = folder.clone();
        db.has_note = has_note;
        self.database_by_folder.insert(folder.clone(), database);
        let rows_dir = db.rows_dir.clone();
        self.layout_dir(&rows_dir, &folder);
    }

    fn layout_rows(&mut self, database: usize, dir: &str, out: &str) {
        let mut rows = self.databases[database].rows.clone();
        rows.sort_by_key(|p| (fold(&self.pages[*p].title), *p));
        for p in rows {
            let (name, title) = (self.pages[p].name.clone(), self.pages[p].title.clone());
            let has_children = self.has_children(dir, &name);
            let claimed = self.names.claim_page(out, &file_name(&title));
            let path = join(out, &claimed);
            self.pages[p].out = Some(path.clone());
            if has_children {
                self.layout_dir(&join(dir, &name), &path);
            }
        }
    }

    // MARK: - Databases

    fn read_databases(&mut self, export: &mut Export) -> Result<(), String> {
        for (entry, dir) in self.assets.clone() {
            let out_dir = self.out_dir(&dir);
            let path = &export.entries[entry].path;
            let name = self.names.claim_file(&out_dir, &asset_name(name_of(path)));
            let out = join(&out_dir, &name);
            self.asset_out_folded.insert(fold(path), out.clone());
            self.asset_out.insert(path.clone(), out);
        }
        for d in 0..self.databases.len() {
            let csv = export.read_text(self.databases[d].csv)?;
            let table = parse_csv(&csv);
            let header: Vec<String> = table.first().cloned().unwrap_or_default();
            self.databases[d].csv_rows = table.len().saturating_sub(1);
            self.databases[d].title_column = header.first().cloned();
            self.read_rows(d, &header);
        }
        return Ok(());
    }

    fn read_rows(&mut self, d: usize, header: &[String]) {
        let rows = self.databases[d].rows.clone();
        let title_column = self.databases[d].title_column.clone();
        // A row's first paragraph holds properties when its lines start with property names: the CSV's,
        // and names that start lines in more than one row, since the CSV leaves out some properties
        let mut counts: HashMap<String, usize> = HashMap::new();
        for &p in &rows {
            let lines = &self.pages[p].first_paragraph;
            if lines
                .first()
                .and_then(|l| markdown::property_key(l))
                .is_none()
            {
                continue;
            }
            let keys: HashSet<&str> = lines
                .iter()
                .filter_map(|l| markdown::property_key(l))
                .collect();
            for key in keys {
                *counts.entry(key.to_string()).or_default() += 1;
            }
        }
        let mut known: HashSet<String> = header.iter().skip(1).cloned().collect();
        for (key, count) in &counts {
            if *count >= 2 || rows.len() <= 2 {
                known.insert(key.clone());
            }
        }
        if let Some(title) = &title_column {
            known.remove(title);
        }
        let mut order: Vec<String> = header
            .iter()
            .skip(1)
            .filter(|h| known.contains(*h))
            .cloned()
            .collect();
        for &p in &rows {
            let lines: Vec<&str> = self.pages[p]
                .first_paragraph
                .iter()
                .map(|l| l.as_str())
                .collect();
            let properties = markdown::parse_properties(&lines, &known);
            if let Some(properties) = &properties {
                for (key, _) in properties {
                    if !order.contains(key) {
                        order.push(key.clone());
                    }
                }
            }
            self.pages[p].properties = properties;
            self.pages[p].first_paragraph.clear();
        }
        let mut props = Vec::new();
        for source in order.clone() {
            let values: Vec<(usize, String)> = rows
                .iter()
                .filter_map(|&p| {
                    let value = self.pages[p]
                        .properties
                        .as_ref()?
                        .iter()
                        .find(|(k, _)| *k == source)?
                        .1
                        .clone();
                    return (!value.trim().is_empty()).then_some((p, value));
                })
                .collect();
            let kind = self.infer_property(&values, &source);
            let name = property_name(&source, &order);
            props.push(Prop { name, source, kind });
        }
        self.databases[d].properties = props;
    }

    fn infer_property(&mut self, values: &[(usize, String)], source: &str) -> Kind {
        if values.is_empty() {
            return Kind::Value(Inferred::Text);
        }
        let notion_links = values
            .iter()
            .filter(|(_, v)| values::is_notion_url(v))
            .count();
        if notion_links * 10 >= values.len() * 9 {
            return Kind::Dropped("Notion links, which is how formulas and rollups often export");
        }
        let linked: Vec<(usize, Vec<values::ValueLink>)> = values
            .iter()
            .filter_map(|(p, v)| {
                let links = values::parse_links(v)?;
                return links
                    .iter()
                    .any(|l| l.href.is_some())
                    .then_some((*p, links));
            })
            .collect();
        if linked.len() * 2 >= values.len() {
            return self.read_relation(values, source);
        }
        let texts: Vec<&str> = values.iter().map(|(_, v)| v.as_str()).collect();
        return Kind::Value(values::infer(&texts));
    }

    /// Resolves a relation's links by Notion's ids; its target is the database most of them are rows of
    fn read_relation(&mut self, values: &[(usize, String)], source: &str) -> Kind {
        let mut resolved: Vec<(usize, Vec<(String, Option<usize>)>)> = Vec::new();
        let mut targets: HashMap<usize, usize> = HashMap::new();
        for (p, value) in values {
            let dir = self.pages[*p].dir.clone();
            let items = values::parse_links(value).unwrap_or_else(|| {
                return value
                    .split(", ")
                    .map(|t| values::ValueLink {
                        title: t.to_string(),
                        href: None,
                    })
                    .collect();
            });
            let mut row = Vec::new();
            for item in items {
                let page = item
                    .href
                    .as_deref()
                    .and_then(|h| self.export_path(&dir, h))
                    .and_then(|path| {
                        let stem = strip_ext(name_of(&path), ".md")?.to_string();
                        return names::split_id(&stem).1.map(String::from);
                    })
                    .and_then(|id| self.page_by_id.get(&id).copied());
                if let Some(target) = page.and_then(|page| self.pages[page].row_of) {
                    *targets.entry(target).or_default() += 1;
                }
                let title = mentions::title_day(&item.title, self.today).unwrap_or(item.title);
                row.push((title, page));
            }
            resolved.push((*p, row));
        }
        let Some(target) = targets
            .into_iter()
            .max_by_key(|(d, n)| (*n, usize::MAX - d))
            .map(|(d, _)| d)
        else {
            // Links to pages that aren't rows of a database: keep the titles as text
            for (p, row) in resolved {
                let text = row
                    .iter()
                    .map(|(t, _)| t.as_str())
                    .collect::<Vec<_>>()
                    .join(", ");
                if let Some(properties) = self.pages[p].properties.as_mut() {
                    for (key, value) in properties.iter_mut() {
                        if key == source {
                            *value = text.clone();
                        }
                    }
                }
            }
            return Kind::Value(Inferred::Text);
        };
        let by_title: HashMap<String, usize> = self.databases[target]
            .rows
            .iter()
            .map(|&r| (fold(&self.pages[r].title), r))
            .collect();
        for (p, row) in resolved {
            let links = row
                .into_iter()
                .map(|(title, page)| {
                    let row = page
                        .filter(|page| self.pages[*page].row_of == Some(target))
                        .or_else(|| by_title.get(&fold(&title)).copied());
                    return match row {
                        Some(row) => RelLink::Row(row),
                        None => RelLink::Unresolved(title),
                    };
                })
                .collect();
            self.pages[p].relations.insert(source.to_string(), links);
        }
        return Kind::Relation {
            target,
            reverse: None,
        };
    }

    /// Pairs the two sides Notion exports of a two-way relation: links of one side, reversed, match the
    /// other's. The side with fewer links per row is stored, with the other as its `reverse:`; it gets
    /// every link of both, in case they disagree.
    fn pair_relations(&mut self) {
        let mut sides: Vec<(usize, usize, usize)> = Vec::new();
        for (d, database) in self.databases.iter().enumerate() {
            for (i, prop) in database.properties.iter().enumerate() {
                if let Kind::Relation { target, .. } = prop.kind {
                    sides.push((d, i, target));
                }
            }
        }
        let links_of = |(d, i, _): (usize, usize, usize)| -> HashSet<(usize, usize)> {
            let source = &self.databases[d].properties[i].source;
            let mut set = HashSet::new();
            for &row in &self.databases[d].rows {
                for link in self.pages[row].relations.get(source).into_iter().flatten() {
                    if let RelLink::Row(other) = link {
                        set.insert((row, *other));
                    }
                }
            }
            return set;
        };
        let sets: Vec<HashSet<(usize, usize)>> = sides.iter().map(|s| links_of(*s)).collect();
        let mut candidates: Vec<(f64, usize, usize)> = Vec::new();
        for a in 0..sides.len() {
            for b in a + 1..sides.len() {
                let (da, _, ta) = sides[a];
                let (db, _, tb) = sides[b];
                if ta != db || tb != da {
                    continue;
                }
                let reversed: HashSet<(usize, usize)> =
                    sets[b].iter().map(|(x, y)| (*y, *x)).collect();
                let both = sets[a].intersection(&reversed).count();
                let either = sets[a].union(&reversed).count();
                if both > 0 && both * 2 >= either {
                    candidates.push((both as f64 / either as f64, a, b));
                }
            }
        }
        candidates.sort_by(|x, y| y.0.total_cmp(&x.0));
        let mut paired = HashSet::new();
        for (_, a, b) in candidates {
            if paired.contains(&a) || paired.contains(&b) {
                continue;
            }
            paired.insert(a);
            paired.insert(b);
            let per_row = |s: usize| -> f64 {
                let rows: HashSet<usize> = sets[s].iter().map(|(r, _)| *r).collect();
                return sets[s].len() as f64 / rows.len().max(1) as f64;
            };
            let key = |s: usize| {
                let (d, i, _) = sides[s];
                return (
                    self.databases[d].folder.clone(),
                    self.databases[d].properties[i].name.clone(),
                );
            };
            let (stored, other) = if (per_row(a), key(a)) <= (per_row(b), key(b)) {
                (a, b)
            } else {
                (b, a)
            };
            let (sd, si, _) = sides[stored];
            let (od, oi, _) = sides[other];
            let stored_source = self.databases[sd].properties[si].source.clone();
            let stored_name = self.databases[sd].properties[si].name.clone();
            let other_name = self.databases[od].properties[oi].name.clone();
            for (from, to) in &sets[other] {
                if !sets[stored].contains(&(*to, *from)) {
                    self.pages[*to]
                        .relations
                        .entry(stored_source.clone())
                        .or_default()
                        .push(RelLink::Row(*from));
                }
            }
            if let Kind::Relation { reverse, .. } = &mut self.databases[sd].properties[si].kind {
                *reverse = Some(other_name);
            }
            self.databases[od].properties[oi].kind = Kind::ReverseOf {
                database: sd,
                property: stored_name,
            };
        }
    }

    // MARK: - Writing

    fn write_file(&mut self, path: &str, content: &str) -> Result<(), String> {
        let dest = self.staged(path)?;
        fs::write(&dest, content).map_err(|e| format!("Can't write {path}: {e}"))?;
        self.written.push(path.to_string());
        return Ok(());
    }

    /// The file's place in the staging folder, with its folders made
    fn staged(&self, path: &str) -> Result<PathBuf, String> {
        let is_relative = !path.is_empty()
            && Path::new(path)
                .components()
                .all(|c| matches!(c, std::path::Component::Normal(_)));
        if !is_relative {
            return Err(format!("Path {path:?} is outside the workspace"));
        }
        let dest = self.staging.join(path);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Can't create folder for {path}: {e}"))?;
        }
        return Ok(dest);
    }

    fn write(
        &mut self,
        export: &mut Export,
        progress: &dyn Fn(ImportProgress),
    ) -> Result<(), String> {
        // Database pages first: their views become the databases' saved views
        for d in 0..self.databases.len() {
            let mut note = String::new();
            for p in [self.databases[d].wrapper, self.databases[d].page]
                .into_iter()
                .flatten()
            {
                let text = export.read_text(self.pages[p].entry)?;
                let split = markdown::split_page(&text);
                let own =
                    (Some(p) == self.databases[d].page).then(|| self.databases[d].folder.clone());
                let (body, stats, views) = self.rewrite_body(p, split.body, own);
                self.add_stats(&stats);
                if Some(p) == self.databases[d].page {
                    self.databases[d].views.extend(views);
                }
                if self.pages[p].has_text {
                    if !note.is_empty() {
                        note.push_str("\n\n");
                    }
                    note.push_str(body.trim());
                }
            }
            let folder = self.databases[d].folder.clone();
            if self.databases[d].has_note && !note.is_empty() {
                self.write_file(&format!("{folder}.md"), &format!("{note}\n"))?;
            }
            let yaml = self.database_yaml(d);
            self.write_file(&database_file(&folder), &yaml)?;
        }
        let total = self.pages.len();
        for p in 0..total {
            if p % 250 == 0 {
                progress(ImportProgress {
                    phase: "Writing pages",
                    done: p,
                    total,
                    requests: 0,
                });
            }
            let Some(out) = self.pages[p].out.clone() else {
                continue;
            };
            let text = export.read_text(self.pages[p].entry)?;
            let split = markdown::split_page(&text);
            let (frontmatter, body) = match self.pages[p].row_of {
                Some(d) if self.pages[p].properties.is_some() => {
                    (self.frontmatter(d, p), split.after_first_paragraph)
                }
                Some(d) => (self.frontmatter(d, p), split.body),
                None => (String::new(), split.body),
            };
            let (body, stats, _) = self.rewrite_body(p, body, None);
            self.add_stats(&stats);
            let body = body.trim_end();
            let content = match (frontmatter.is_empty(), body.is_empty()) {
                (true, _) => format!("{body}\n"),
                (false, true) => format!("---\n{frontmatter}---\n"),
                (false, false) => format!("---\n{frontmatter}---\n{body}\n"),
            };
            let path = format!("{out}.md");
            let content = with_heading_kept(&content, &path);
            self.write_file(&path, &content)?;
        }
        let assets = self.assets.clone();
        for (n, (entry, _)) in assets.iter().enumerate() {
            if n % 100 == 0 {
                progress(ImportProgress {
                    phase: "Copying attachments",
                    done: n,
                    total: assets.len(),
                    requests: 0,
                });
            }
            let path = &export.entries[*entry].path;
            let Some(out) = self.asset_out.get(path).cloned() else {
                continue;
            };
            let dest = self.staged(&out)?;
            export.copy_to(*entry, &dest)?;
            self.written.push(out);
        }
        return Ok(());
    }

    fn add_stats(&mut self, stats: &BodyStats) {
        self.stats.links += stats.links;
        self.stats.missing += stats.missing;
        self.stats.views += stats.views;
        self.stats.assets += stats.assets;
        self.stats.missing_views += stats.missing_views;
        self.stats.toggles += stats.toggles;
        self.stats.kept_toggles += stats.kept_toggles;
    }

    fn rewrite_body(
        &self,
        p: usize,
        body: &str,
        own: Option<String>,
    ) -> (String, BodyStats, Vec<ViewNote>) {
        let page = &self.pages[p];
        let out_dir = match (
            &page.out,
            page.page_of
                .or_else(|| self.databases.iter().position(|d| d.wrapper == Some(p))),
        ) {
            (Some(out), _) => parent(out).to_string(),
            (None, Some(d)) => parent(&self.databases[d].folder).to_string(),
            (None, None) => String::new(),
        };
        let dir = page.dir.clone();
        let current = page.row_of;
        let mut notes = Vec::new();
        let mut resolve = |href: &str| self.resolve(&dir, &out_dir, href);
        let mut view = |folder: &str, note: &ViewNote| {
            notes.push(note.clone());
            return self.view_yaml(folder, note, current);
        };
        let mut rewriter = Rewriter {
            resolve: &mut resolve,
            view: &mut view,
            own_database: own,
            today: self.today,
            stats: BodyStats::default(),
        };
        let text = rewriter.rewrite(body);
        let mut stats = rewriter.stats.clone();
        let restored = toggles::restore(&text);
        stats.toggles = restored.toggles;
        stats.kept_toggles = restored.kept;
        let text = restored.text;
        return (text, stats, notes);
    }

    fn resolve(&self, dir: &str, out_dir: &str, href: &str) -> Target {
        if href.starts_with("http://") || href.starts_with("https://") {
            if !values::is_notion_url(href) {
                return Target::Keep;
            }
            return match names::find_id(href) {
                Some(id) => match self.resolve_id(&id) {
                    Target::Missing => Target::Keep,
                    target => target,
                },
                None => Target::Keep,
            };
        }
        if let Some(d) = self.database_of_href(dir, href) {
            return Target::Database {
                folder: self.databases[d].folder.clone(),
            };
        }
        let Some(path) = self.export_path(dir, href) else {
            return Target::Keep;
        };
        let file = name_of(&path);
        if let Some(stem) = strip_ext(file, ".md") {
            return match names::split_id(stem).1 {
                Some(id) => self.resolve_id(id),
                None => Target::Missing,
            };
        }
        if let Some(stem) = strip_ext(file, ".csv") {
            // A database exported without its CSV is a page, otherwise the view shows one not exported
            let stem = stem.strip_suffix("_all").unwrap_or(stem);
            return match names::split_id(stem).1.map(|id| self.resolve_id(id)) {
                Some(target @ Target::Page { .. }) => target,
                _ => Target::MissingDatabase,
            };
        }
        let asset = self
            .asset_out
            .get(&path)
            .or_else(|| self.asset_out_folded.get(&fold(&path)));
        return match asset {
            Some(out) => Target::Asset {
                url: relative_url(out_dir, out),
            },
            None => Target::Keep,
        };
    }

    fn resolve_id(&self, id: &str) -> Target {
        if let Some(&d) = self.database_by_id.get(id) {
            return Target::Database {
                folder: self.databases[d].folder.clone(),
            };
        }
        let Some(&p) = self.page_by_id.get(id) else {
            return Target::Missing;
        };
        let page = &self.pages[p];
        if let Some(out) = &page.out {
            let title = name_of(out).to_string();
            let is_unique = self.title_counts.get(&fold(&title)).copied().unwrap_or(0) <= 1;
            return Target::Page {
                target: if is_unique {
                    title.clone()
                } else {
                    out.clone()
                },
                title,
            };
        }
        if let Some(d) = self.databases.iter().position(|d| d.wrapper == Some(p)) {
            let database = &self.databases[d];
            if database.has_note {
                let title = name_of(&database.folder).to_string();
                let is_unique = self.title_counts.get(&fold(&title)).copied().unwrap_or(0) <= 1;
                return Target::Page {
                    target: if is_unique {
                        title.clone()
                    } else {
                        database.folder.clone()
                    },
                    title,
                };
            }
            return Target::Database {
                folder: database.folder.clone(),
            };
        }
        return Target::Missing;
    }

    /// A property of database `d` by the name a Notion view gives it
    fn view_property(&self, d: usize, name: &str) -> Option<&Prop> {
        return self.databases[d]
            .properties
            .iter()
            .find(|p| p.source == name && !matches!(p.kind, Kind::Dropped(_)));
    }

    fn view_yaml(&self, folder: &str, note: &ViewNote, current: Option<usize>) -> Vec<String> {
        let mut lines = vec![format!("database: {}", frontmatter::string(folder, false))];
        let Some(&d) = self.database_by_folder.get(folder) else {
            return lines;
        };
        let title_column = self.databases[d].title_column.as_deref();
        let mut unmatched = Vec::new();
        let mut filters = Vec::new();
        for name in &note.filters {
            // Linking to the page showing the view is the usual reason to filter a view by a relation
            let is_link_here = self.view_property(d, name).is_some_and(|p| match &p.kind {
                Kind::Relation { target, .. } => Some(*target) == current,
                Kind::ReverseOf { database, .. } => Some(*database) == current,
                _ => false,
            });
            match self.view_property(d, name) {
                Some(prop) if is_link_here => filters.push(prop.name.clone()),
                Some(prop) => unmatched.push(prop.name.clone()),
                // Notion lists its internal property ids, like `GDRi`, beside the names
                None if name.chars().count() <= 4 && !name.contains(' ') => {}
                None => unmatched.push(name.clone()),
            }
        }
        if !filters.is_empty() {
            lines.push("filter:".to_string());
            for name in &filters {
                lines.push(format!(
                    "  - property: {}",
                    frontmatter::string(name, false)
                ));
                lines.push("    contains: this".to_string());
            }
        }
        let sorts = self.view_sorts(d, &note.sorts, title_column);
        if !sorts.is_empty() {
            lines.push("sort:".to_string());
            lines.extend(sorts);
        }
        if !filters.is_empty() {
            lines.push(
                "# The filter is a guess from the property Notion's view filtered by".to_string(),
            );
        }
        if !unmatched.is_empty() {
            lines.push(format!(
                "# Notion's view also filtered by {}; the export doesn't say how",
                unmatched.join(", ")
            ));
        }
        return lines;
    }

    fn view_sorts(
        &self,
        d: usize,
        sorts: &[(String, bool)],
        title_column: Option<&str>,
    ) -> Vec<String> {
        let mut lines = Vec::new();
        for (name, descending) in sorts {
            let property = if Some(name.as_str()) == title_column || name == "Name" {
                Some("Name".to_string())
            } else {
                self.view_property(d, name).map(|p| p.name.clone())
            };
            if let Some(property) = property {
                lines.push(format!(
                    "  - property: {}",
                    frontmatter::string(&property, false)
                ));
                lines.push(format!(
                    "    order: {}",
                    if *descending {
                        "descending"
                    } else {
                        "ascending"
                    }
                ));
            }
        }
        return lines;
    }

    fn database_yaml(&self, d: usize) -> String {
        let database = &self.databases[d];
        let mut out = format!("{}properties:\n", Format::Database.tag_line());
        let mut declared = 0;
        for prop in &database.properties {
            let name = frontmatter::string(&prop.name, false);
            match &prop.kind {
                Kind::Value(inferred) => {
                    out.push_str(&format!(
                        "  - name: {name}\n    type: {}\n",
                        inferred.type_name()
                    ));
                    match inferred {
                        Inferred::Select(options) | Inferred::MultiSelect(options) => {
                            out.push_str("    options:\n");
                            for option in options {
                                out.push_str(&format!(
                                    "      - {}\n",
                                    frontmatter::string(option, false)
                                ));
                            }
                        }
                        Inferred::Number { format } => match format {
                            values::NumberFormat::Percent => out.push_str("    format: percent\n"),
                            values::NumberFormat::Currency(code) => out
                                .push_str(&format!("    format: currency\n    currency: {code}\n")),
                            values::NumberFormat::Plain => {}
                        },
                        _ => {}
                    }
                }
                Kind::Relation { target, reverse } => {
                    out.push_str(&format!(
                        "  - name: {name}\n    type: relation\n    database: {}\n",
                        frontmatter::string(&self.databases[*target].folder, false)
                    ));
                    if let Some(reverse) = reverse {
                        out.push_str(&format!(
                            "    reverse: {}\n",
                            frontmatter::string(reverse, false)
                        ));
                    }
                }
                Kind::ReverseOf { .. } | Kind::Dropped(_) => continue,
            }
            declared += 1;
        }
        if declared == 0 {
            out = "properties: []\n".to_string();
        }
        let views: Vec<Vec<String>> = database
            .views
            .iter()
            .map(|note| self.view_sorts(d, &note.sorts, database.title_column.as_deref()))
            .filter(|sorts| !sorts.is_empty())
            .collect();
        if !views.is_empty() {
            out.push_str("\nviews:\n");
            for (n, sorts) in views.iter().enumerate() {
                let name = if n == 0 {
                    "From Notion".to_string()
                } else {
                    format!("From Notion {}", n + 1)
                };
                out.push_str(&format!("  - name: {name}\n    sort:\n"));
                for line in sorts {
                    out.push_str(&format!("    {line}\n"));
                }
            }
        }
        return out;
    }

    fn frontmatter(&self, d: usize, p: usize) -> String {
        let page = &self.pages[p];
        let mut out = String::new();
        let raw = |source: &str| -> Option<&str> {
            let value = page
                .properties
                .as_ref()?
                .iter()
                .find(|(k, _)| k == source)?
                .1
                .trim();
            return (!value.is_empty() && !values::is_notion_url(value)).then_some(value);
        };
        for prop in &self.databases[d].properties {
            let key = frontmatter::string(&prop.name, false);
            match &prop.kind {
                Kind::Value(inferred) => {
                    let Some(value) = raw(&prop.source) else {
                        continue;
                    };
                    let yaml = match inferred {
                        Inferred::Checkbox => (value == "Yes").to_string(),
                        Inferred::Number { .. } => match values::parse_number(value) {
                            Some((number, _)) => values::yaml_number(number),
                            None => frontmatter::string(value, false),
                        },
                        Inferred::Date => match values::parse_date(value) {
                            Some(date) => values::yaml_date(&date),
                            None => frontmatter::string(value, false),
                        },
                        Inferred::MultiSelect(_) => {
                            let items: Vec<String> = value
                                .split(", ")
                                .map(|i| frontmatter::string(i.trim(), true))
                                .collect();
                            format!("[{}]", items.join(", "))
                        }
                        _ => frontmatter::string(value, false),
                    };
                    out.push_str(&format!("{key}: {yaml}\n"));
                }
                Kind::Relation { .. } => {
                    let Some(links) = page.relations.get(&prop.source) else {
                        continue;
                    };
                    let mut targets: Vec<String> = Vec::new();
                    for link in links {
                        let target = match link {
                            RelLink::Row(row) => self.pages[*row]
                                .out
                                .as_deref()
                                .map(|o| name_of(o).to_string())
                                .unwrap_or_else(|| file_name(&self.pages[*row].title)),
                            RelLink::Unresolved(title) => file_name(title),
                        };
                        if !targets.contains(&target) {
                            targets.push(target);
                        }
                    }
                    let quote = |t: &str| {
                        format!("\"[[{}]]\"", t.replace('\\', "\\\\").replace('"', "\\\""))
                    };
                    match targets.as_slice() {
                        [] => {}
                        [one] => out.push_str(&format!("{key}: {}\n", quote(one))),
                        many => {
                            out.push_str(&format!("{key}:\n"));
                            for target in many {
                                out.push_str(&format!("  - {}\n", quote(target)));
                            }
                        }
                    }
                }
                Kind::ReverseOf { .. } | Kind::Dropped(_) => {}
            }
        }
        return out;
    }

    // MARK: - Finishing

    fn finish(
        &mut self,
        source_name: &str,
        started: Instant,
        progress: &dyn Fn(ImportProgress),
    ) -> Result<ImportSummary, String> {
        let mut summary = ImportSummary {
            pages: self
                .pages
                .iter()
                .filter(|p| p.out.is_some() && p.row_of.is_none())
                .count()
                + self.databases.iter().filter(|d| d.has_note).count(),
            databases: self.databases.len(),
            rows: self
                .pages
                .iter()
                .filter(|p| p.out.is_some() && p.row_of.is_some())
                .count(),
            page_links: self.stats.links,
            unresolved_page_links: self.stats.missing,
            views: self.stats.views,
            missing_views: self.stats.missing_views,
            attachments: self.asset_out.len(),
            skipped: self.skipped.len(),
            ..ImportSummary::default()
        };
        for page in &self.pages {
            let Some(d) = page.row_of else {
                continue;
            };
            for prop in &self.databases[d].properties {
                if !matches!(prop.kind, Kind::Relation { .. }) {
                    continue;
                }
                for link in page.relations.get(&prop.source).into_iter().flatten() {
                    match link {
                        RelLink::Row(_) => summary.relation_links += 1,
                        RelLink::Unresolved(_) => summary.unresolved_relation_links += 1,
                    }
                }
            }
        }
        let report_name = self.names.claim_page("", REPORT_TITLE);
        summary.report = format!("{report_name}.md");
        summary.seconds = started.elapsed().as_secs_f64();
        let text = report::render(self, &summary, source_name);
        self.write_file(&summary.report.clone(), &text)?;
        progress(ImportProgress {
            phase: "Saving a version",
            done: 0,
            total: 0,
            requests: 0,
        });
        self.commit()?;
        summary.seconds = started.elapsed().as_secs_f64();
        return Ok(summary);
    }

    fn commit(&self) -> Result<(), String> {
        return move_in(
            self.root,
            &self.staging,
            &self.written,
            "Import from Notion",
        );
    }
}

/// Moves the files and folders an import wrote from the staging folder into the workspace and saves them as one
/// version. A folder the workspace already has, such as `Templates/`, takes the new files inside it. When the move
/// or the version fails, they go back, so the workspace is as before and trying again doesn't make ` 2` copies.
/// Runs under the workspace's lock, like every change of its files.
fn move_in(root: &Path, staging: &Path, written: &[String], message: &str) -> Result<(), String> {
    return crate::environment::workspace::locked(root, || {
        move_in_locked(root, staging, written, message)
    });
}

fn move_in_locked(
    root: &Path,
    staging: &Path,
    written: &[String],
    message: &str,
) -> Result<(), String> {
    let mut tops: Vec<String> = written
        .iter()
        .map(|p| p.split('/').next().unwrap_or(p).to_string())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    tops.sort();
    let mut moved: Vec<String> = Vec::new();
    let mut result = Ok(());
    for top in &tops {
        result = move_entry(root, staging, top, &mut moved);
        if result.is_err() {
            break;
        }
    }
    if result.is_ok() {
        result = history::git::commit(root, &moved, message);
    }
    // The moved folders' pages are read by their stamps before the watcher tells of them
    crate::modules::index::fresh::rescan(root);
    if let Err(error) = result {
        for path in moved.iter().rev() {
            let _ = fs::rename(root.join(path), staging.join(path));
        }
        return Err(error);
    }
    return crate::modules::files::trust::prune_clean_locked(root);
}

/// Moves `path` in whole when the workspace has nothing there, else the entries of a folder both have
fn move_entry(
    root: &Path,
    staging: &Path,
    path: &str,
    moved: &mut Vec<String>,
) -> Result<(), String> {
    let target = root.join(path);
    let source = staging.join(path);
    match fs::symlink_metadata(&target) {
        // Names are claimed against what was on disk when the import started
        Err(_) => {
            fs::rename(&source, &target)
                .map_err(|e| format!("Can't move {path} into the workspace: {e}"))?;
            moved.push(path.to_string());
        }
        Ok(meta) if meta.is_dir() && source.is_dir() => {
            let mut entries: Vec<String> = fs::read_dir(&source)
                .map_err(|e| format!("Can't read {path}: {e}"))?
                .flatten()
                .map(|e| e.file_name().to_string_lossy().to_string())
                .collect();
            entries.sort();
            for entry in entries {
                move_entry(root, staging, &join(path, &entry), moved)?;
            }
        }
        Ok(_) => {
            return Err(format!(
                "{path} appeared in the workspace during the import"
            ))
        }
    }
    return Ok(());
}

/// The folder an import writes to before anything reaches the workspace: inside the workspace's local folder, in
/// its git dir and so on the workspace's disk, where moving it in is a rename, and never committed. Removed when
/// dropped, so a failed import leaves nothing behind.
struct Staging(PathBuf);

impl Staging {
    fn path_for(root: &Path) -> Result<PathBuf, String> {
        let name = format!(
            "import-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or_default()
        );
        return Ok(crate::environment::workspace::local_dir(root)?.join(name));
    }

    fn create(path: &Path) -> Result<Staging, String> {
        fs::create_dir_all(path).map_err(|e| format!("Can't prepare the import: {e}"))?;
        return Ok(Staging(path.to_path_buf()));
    }
}

impl Drop for Staging {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Rows of a CSV file as Notion writes it: commas, double quotes around cells with commas, quotes or
/// line breaks, and `""` for a quote
fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut cell = String::new();
    let mut in_quotes = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match (c, in_quotes) {
            ('"', true) if chars.peek() == Some(&'"') => {
                cell.push('"');
                chars.next();
            }
            ('"', true) => in_quotes = false,
            ('"', false) if cell.is_empty() => in_quotes = true,
            (',', false) => row.push(std::mem::take(&mut cell)),
            ('\r', false) => {}
            ('\n', false) => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
            }
            (c, _) => cell.push(c),
        }
    }
    if !cell.is_empty() || !row.is_empty() {
        row.push(cell);
        rows.push(row);
    }
    return rows;
}
