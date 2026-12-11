//! Imports a Notion export (Settings → Export → Markdown & CSV, with subpages) into a workspace.
//!
//! - **Pages** keep the export's hierarchy and their titles, named by their slugs. A page with children is
//!   `name.md` with its children, and its attachments, in the folder `name/` beside it.
//! - **Databases** become folders with a `database.yaml`. Each `… (DB) <id>_all.csv` and its folder of
//!   row pages is one database, named as in Notion. When a page holds nothing but one database, as
//!   wrapper pages in a PPV setup do, the database takes the page's place and name, and the page's text
//!   stays as `name.md` beside the folder, like a page with children. A database page's own text does the
//!   same.
//! - **Properties** come from the `Prop: value` block at the top of each row page, and their types are
//!   inferred from all values, see `values.rs`. Values that are Notion links, which is how formulas and
//!   rollups often export, are dropped and listed in the report.
//! - **Relations** are wikilinks to row titles, resolved by Notion's ids. Notion exports both sides of a
//!   two-way relation; the side with fewer links per row is stored, with the other one as its `reverse:`.
//! - **Links** between pages become wikilinks, attachments are copied, and database links on their own
//!   line, how Notion exports inline databases and linked views, become ` ```kioku.view ` blocks.
//! - **Date mentions** become `@2026-12-02`, and pages titled with only a mention of their day are named by
//!   it, see `mentions.rs`. Callouts keep their emoji, see `callouts.rs`.
//! - **Toggles** become `:::toggle`, where the export tells them from bullets, see `toggles.rs`.
//! - **The report**, `imported-from-notion.md`, lists counts, inferred types and what couldn't be
//!   imported.

mod markdown;
mod report;
mod source;
mod toggle_tree;
mod toggles;

#[cfg(test)]
mod tests;

use super::ids as names;
use super::{mentions, property_name, values};
use crate::stage::names::dangling;
use crate::stage::{
    page_text, relative_url, title_line, write_manifest, Files, Names, Progress, Staged, Summary,
    REPORT_TITLE,
};
use crate::{ImportError, Phase};
use kioku_format::database::{self, NumberFormat, PropertyType};
use kioku_format::links::target_for;
use kioku_format::names::{database_file, fold, join, name_of, parent};
use kioku_format::property_text;
use kioku_format::title::TITLE_KEY;
use kioku_format::title::{self, Days};
use kioku_format::views::THIS_PAGE;
use kioku_format::yaml::{self, Hash, Yaml};
use markdown::{BodyStats, Rewriter, Target, ViewNote};
use source::Export;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;
use std::time::Instant;
use values::Inferred;

/// Reads the export at `source`, a zip or an extracted folder, and writes it as the workspace at `root`'s files into
/// a staging folder in `local_dir`, the workspace's local folder, to move in with `Staged::move_in`
pub fn stage(
    root: &Path,
    local_dir: &Path,
    source: &Path,
    progress: &dyn Fn(Progress),
) -> Result<Staged, ImportError> {
    let started = Instant::now();
    progress(Progress::phase(Phase::ReadingExport));
    let mut export = Export::open(source)?;
    let mut import = Import::new(root, &export)?;
    if import.pages.is_empty() {
        return Err(ImportError::NotAnExport {
            reason: "it has no pages".to_string(),
        });
    }
    let mut files = Files::create(local_dir)?;
    import.read_pages(&mut export, progress)?;
    import.layout();
    import.read_databases(&mut export)?;
    import.pair_relations();
    import.write(&mut files, &mut export, progress)?;
    write_manifest(root, &mut files)?;
    let source_name = source
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let summary = import.finish(&mut files, &source_name, started)?;
    Ok(Staged::new(files, summary, started))
}

// MARK: - The export, classified

struct Page {
    entry: usize,
    /// Folder in the export
    dir: String,
    /// File name without the id and `.md`, which is also the name of its children's folder
    name: String,
    id: Option<String>,
    /// The title in words, the day of a mention as written, which names the page and its relations
    title: String,
    /// The title as `title:` holds it, with its date mentions
    written: String,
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
        Page {
            entry: 0,
            dir: String::new(),
            name: title.to_string(),
            id: None,
            title: title.to_string(),
            written: title.to_string(),
            has_text: false,
            row_of: Some(row_of),
            page_of: None,
            first_paragraph: Vec::new(),
            properties: None,
            relations: BTreeMap::new(),
            out: Some(title.to_string()),
        }
    }
}

#[cfg(test)]
impl Database {
    fn for_test(folder: &str) -> Database {
        Database {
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
            title: folder.to_string(),
            properties: Vec::new(),
            views: Vec::new(),
            has_note: false,
        }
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
    /// Its title in words, its page's, or the title of the page whose place it took
    title: String,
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
    stats: BodyStats,
    /// The day of the export, for Notion's relative date mentions such as `@Today`
    today: Option<chrono::NaiveDate>,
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
    Some(parts.join("/"))
}

fn strip_ext<'s>(name: &'s str, ext: &str) -> Option<&'s str> {
    let cut = name.len().checked_sub(ext.len())?;
    (name.is_char_boundary(cut) && name[cut..].eq_ignore_ascii_case(ext)).then(|| &name[..cut])
}

fn short_id(id: &str) -> String {
    format!("{}-{}", &id[..4], &id[28..])
}

impl<'a> Import<'a> {
    fn new(root: &'a Path, export: &Export) -> Result<Import<'a>, ImportError> {
        let mut import = Import {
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
            stats: BodyStats::default(),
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
                    written: String::new(),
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
                        title: String::new(),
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
        Ok(import)
    }

    // MARK: - Reading

    fn read_pages(
        &mut self,
        export: &mut Export,
        progress: &dyn Fn(Progress),
    ) -> Result<(), ImportError> {
        let total = self.pages.len();
        for i in 0..total {
            if i % 250 == 0 {
                progress(Progress::step(Phase::ReadingPages, i, total));
            }
            let text = export.read_text(self.pages[i].entry)?;
            let split = markdown::split_page(&text);
            let dir = self.pages[i].dir.clone();
            let has_text = markdown::has_text(split.body, &|href| {
                self.database_of_href(&dir, href).is_some()
            });
            let page = &mut self.pages[i];
            page.title = split
                .title
                .clone()
                .filter(|t| !t.is_empty())
                .unwrap_or_else(|| page.name.clone());
            // A title's date mentions are Kioku's, `@2023-12-30`, and its words, the day as written, name the page
            let rewritten = mentions::rewrite_mentions(&page.title, self.today);
            page.written = match rewritten == page.title {
                true => title::escaped(&page.title),
                false => rewritten,
            };
            page.title = title::words_alone(&page.written, Days::Written);
            page.has_text = has_text;
            if page.row_of.is_some() {
                page.first_paragraph = split
                    .first_paragraph
                    .iter()
                    .map(|l| l.to_string())
                    .collect();
            }
        }
        Ok(())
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
        self.pages[page].page_of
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
        normalize(&join(dir, &decoded))
    }

    // MARK: - Layout

    fn layout(&mut self) {
        self.layout_dir("", "");
    }

    /// The workspace folder for an export folder, laying out a folder of its own when it has none
    fn out_dir(&mut self, dir: &str) -> String {
        if let Some(out) = self.dir_map.get(dir) {
            return out.clone();
        }
        let up = self.out_dir(parent(dir));
        let name = self.names.claim_folder(&up, name_of(dir));
        let out = join(&up, &name);
        self.dir_map.insert(dir.to_string(), out.clone());
        out
    }

    fn has_children(&self, dir: &str, name: &str) -> bool {
        let child = join(dir, name);
        self.dirs.contains(&child) && !self.rows_dirs.contains_key(&child)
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
        (!other_pages && !other_dirs).then_some(*database)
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
                let claimed = self.names.claim_page(out, &title);
                let path = join(out, &claimed);
                match only {
                    Some(database) => {
                        self.databases[database].wrapper = Some(p);
                        self.dir_map.insert(child.clone(), path.clone());
                        self.place_database(database, path, title);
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
                let claimed = self.names.claim_page(out, &title);
                self.place_database(database, join(out, &claimed), title);
            }
        }
        let mut subdirs = self.subdirs.get(dir).cloned().unwrap_or_default();
        subdirs.sort();
        for sub in subdirs {
            if !self.dir_map.contains_key(&sub) {
                let name = self.names.claim_folder(out, name_of(&sub));
                self.layout_dir(&sub, &join(out, &name));
            }
        }
    }

    fn place_database(&mut self, database: usize, folder: String, title: String) {
        let has_note = {
            let db = &self.databases[database];
            let text = |p: Option<usize>| p.is_some_and(|p| self.pages[p].has_text);
            text(db.page) || text(db.wrapper)
        };
        let db = &mut self.databases[database];
        db.folder = folder.clone();
        db.title = title;
        db.has_note = has_note;
        self.database_by_folder.insert(folder.clone(), database);
        let rows_dir = db.rows_dir.clone();
        self.layout_dir(&rows_dir, &folder);
    }

    /// A database's title as `title:` holds it, see [`Database::title`]
    fn written_title(&self, database: &Database) -> String {
        match database.wrapper.or(database.page) {
            Some(page) => self.pages[page].written.clone(),
            None => title::escaped(&database.title),
        }
    }

    fn layout_rows(&mut self, database: usize, dir: &str, out: &str) {
        let mut rows = self.databases[database].rows.clone();
        rows.sort_by_key(|p| (fold(&self.pages[*p].title), *p));
        for p in rows {
            let (name, title) = (self.pages[p].name.clone(), self.pages[p].title.clone());
            let has_children = self.has_children(dir, &name);
            let claimed = self.names.claim_page(out, &title);
            let path = join(out, &claimed);
            self.pages[p].out = Some(path.clone());
            if has_children {
                self.layout_dir(&join(dir, &name), &path);
            }
        }
    }

    // MARK: - Databases

    fn read_databases(&mut self, export: &mut Export) -> Result<(), ImportError> {
        for (entry, dir) in self.assets.clone() {
            let out_dir = self.out_dir(&dir);
            let path = &export.entries[entry].path;
            let name = self.names.claim_file(&out_dir, name_of(path));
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
        Ok(())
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
                    (!value.trim().is_empty()).then_some((p, value))
                })
                .collect();
            let kind = self.infer_property(&values, &source);
            let name = property_name(&source);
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
                links
                    .iter()
                    .any(|l| l.href.is_some())
                    .then_some((*p, links))
            })
            .collect();
        if linked.len() * 2 >= values.len() {
            return self.read_relation(values, source);
        }
        let texts: Vec<&str> = values.iter().map(|(_, v)| v.as_str()).collect();
        Kind::Value(values::infer(&texts))
    }

    /// Resolves a relation's links by Notion's ids; its target is the database most of them are rows of
    fn read_relation(&mut self, values: &[(usize, String)], source: &str) -> Kind {
        // Each value's page and its links, each with the page it names
        type Links = Vec<(String, Option<usize>)>;
        let mut resolved: Vec<(usize, Links)> = Vec::new();
        let mut targets: HashMap<usize, usize> = HashMap::new();
        for (p, value) in values {
            let dir = self.pages[*p].dir.clone();
            let items = values::parse_links(value).unwrap_or_else(|| {
                value
                    .split(", ")
                    .map(|t| values::ValueLink {
                        title: t.to_string(),
                        href: None,
                    })
                    .collect()
            });
            let mut row = Vec::new();
            for item in items {
                let page = item
                    .href
                    .as_deref()
                    .and_then(|h| self.export_path(&dir, h))
                    .and_then(|path| {
                        let stem = strip_ext(name_of(&path), ".md")?.to_string();
                        names::split_id(&stem).1.map(String::from)
                    })
                    .and_then(|id| self.page_by_id.get(&id).copied());
                if let Some(target) = page.and_then(|page| self.pages[page].row_of) {
                    *targets.entry(target).or_default() += 1;
                }
                let title = title::words_alone(
                    &mentions::rewrite_mentions(&item.title, self.today),
                    Days::Written,
                );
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
                    match row {
                        Some(row) => RelLink::Row(row),
                        None => RelLink::Unresolved(title),
                    }
                })
                .collect();
            self.pages[p].relations.insert(source.to_string(), links);
        }
        Kind::Relation {
            target,
            reverse: None,
        }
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
            set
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
                sets[s].len() as f64 / rows.len().max(1) as f64
            };
            let key = |s: usize| {
                let (d, i, _) = sides[s];
                (
                    self.databases[d].folder.clone(),
                    self.databases[d].properties[i].name.clone(),
                )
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

    fn write(
        &mut self,
        files: &mut Files,
        export: &mut Export,
        progress: &dyn Fn(Progress),
    ) -> Result<(), ImportError> {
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
                let text = page_text(&self.written_title(&self.databases[d]), "", &note);
                files.write(&format!("{folder}.md"), text.as_bytes())?;
            }
            let yaml = self.database_yaml(d);
            files.write(&database_file(&folder), yaml.as_bytes())?;
        }
        let total = self.pages.len();
        for p in 0..total {
            if p % 250 == 0 {
                progress(Progress::step(Phase::WritingPages, p, total));
            }
            let Some(out) = self.pages[p].out.clone() else {
                continue;
            };
            let text = export.read_text(self.pages[p].entry)?;
            let split = markdown::split_page(&text);
            let (properties, body) = match self.pages[p].row_of {
                Some(d) if self.pages[p].properties.is_some() => {
                    (self.frontmatter(d, p), split.after_first_paragraph)
                }
                Some(d) => (self.frontmatter(d, p), split.body),
                None => (String::new(), split.body),
            };
            let (body, stats, _) = self.rewrite_body(p, body, None);
            self.add_stats(&stats);
            let content = page_text(&self.pages[p].written, &properties, &body);
            files.write(&format!("{out}.md"), content.as_bytes())?;
        }
        let assets = self.assets.clone();
        for (n, (entry, _)) in assets.iter().enumerate() {
            if n % 100 == 0 {
                progress(Progress::step(Phase::CopyingAttachments, n, assets.len()));
            }
            let path = &export.entries[*entry].path;
            let Some(out) = self.asset_out.get(path).cloned() else {
                continue;
            };
            let dest = files.place(&out)?;
            export.copy_to(*entry, &dest)?;
            files.add(&out);
        }
        Ok(())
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
            self.view_yaml(folder, note, current)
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
        (text, stats, notes)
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
        match asset {
            Some(out) => Target::Asset {
                url: relative_url(out_dir, out),
            },
            None => Target::Keep,
        }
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
            return Target::Page {
                target: target_for(out),
                title: page.title.clone(),
            };
        }
        if let Some(d) = self.databases.iter().position(|d| d.wrapper == Some(p)) {
            let database = &self.databases[d];
            if database.has_note {
                return Target::Page {
                    target: target_for(&database.folder),
                    title: database.title.clone(),
                };
            }
            return Target::Database {
                folder: database.folder.clone(),
            };
        }
        Target::Missing
    }

    /// A property of database `d` by the name a Notion view gives it
    fn view_property(&self, d: usize, name: &str) -> Option<&Prop> {
        self.databases[d]
            .properties
            .iter()
            .find(|p| p.source == name && !matches!(p.kind, Kind::Dropped(_)))
    }

    fn view_yaml(&self, folder: &str, note: &ViewNote, current: Option<usize>) -> Vec<String> {
        let mut inline = Hash::new();
        inline.insert(text("database"), text(folder));
        let Some(&d) = self.database_by_folder.get(folder) else {
            return lines(&database::write(&inline));
        };
        let mut view = Hash::new();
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
            let conditions = filters
                .iter()
                .map(|name| {
                    let mut condition = Hash::new();
                    condition.insert(text("property"), text(name));
                    condition.insert(text("contains"), text(THIS_PAGE));
                    Yaml::Hash(condition)
                })
                .collect();
            view.insert(text("filter"), Yaml::Array(conditions));
        }
        let sorts = self.view_sorts(d, &note.sorts, title_column);
        if !sorts.is_empty() {
            view.insert(text("sort"), Yaml::Array(sorts));
        }
        // Notion's export doesn't tell the two apart: what filters or sorts as the database doesn't is a linked view
        let block = if view.is_empty() {
            inline
        } else {
            let mut linked = Hash::new();
            linked.insert(text("name"), text("From Notion"));
            linked.extend(inline);
            linked.extend(view);
            let mut block = Hash::new();
            let views = Yaml::Array(vec![Yaml::Hash(linked)]);
            block.insert(text("views"), views);
            block
        };
        let mut out = lines(&database::write(&block));
        if !filters.is_empty() {
            out.push(
                "# The filter is a guess from the property Notion's view filtered by".to_string(),
            );
        }
        if !unmatched.is_empty() {
            out.push(format!(
                "# Notion's view also filtered by {}; the export doesn't say how",
                unmatched.join(", ")
            ));
        }
        out
    }

    fn view_sorts(
        &self,
        d: usize,
        sorts: &[(String, bool)],
        title_column: Option<&str>,
    ) -> Vec<Yaml> {
        let mut out = Vec::new();
        for (name, descending) in sorts {
            let property = if Some(name.as_str()) == title_column || name == "Name" {
                Some(TITLE_KEY.to_string())
            } else {
                self.view_property(d, name).map(|p| p.name.clone())
            };
            if let Some(property) = property {
                let direction = if *descending {
                    "descending"
                } else {
                    "ascending"
                };
                let mut sort = Hash::new();
                sort.insert(text("property"), text(&property));
                sort.insert(text("direction"), text(direction));
                out.push(Yaml::Hash(sort));
            }
        }
        out
    }

    fn database_yaml(&self, d: usize) -> String {
        let database = &self.databases[d];
        let mut properties = Vec::new();
        for prop in &database.properties {
            let mut item = Hash::new();
            item.insert(text("name"), text(&prop.name));
            match &prop.kind {
                Kind::Value(inferred) => {
                    item.insert(text("type"), text(inferred.kind().name()));
                    match inferred {
                        Inferred::Select(options) | Inferred::MultiSelect(options) => {
                            let options = options.iter().map(|o| text(o)).collect();
                            item.insert(text("options"), Yaml::Array(options));
                        }
                        Inferred::Number { format } => match format {
                            values::NumberFormat::Percent => {
                                item.insert(text("format"), text(NumberFormat::Percent.name()));
                            }
                            values::NumberFormat::Currency(code) => {
                                item.insert(text("format"), text(NumberFormat::Currency.name()));
                                item.insert(text("currency"), text(code));
                            }
                            values::NumberFormat::Plain => {}
                        },
                        _ => {}
                    }
                }
                Kind::Relation { target, reverse } => {
                    item.insert(text("type"), text(PropertyType::Relation.name()));
                    item.insert(text("database"), text(&self.databases[*target].folder));
                    if let Some(reverse) = reverse {
                        item.insert(text("reverse"), text(reverse));
                    }
                }
                Kind::ReverseOf { .. } | Kind::Dropped(_) => continue,
            }
            properties.push(Yaml::Hash(item));
        }
        let mut out = title_line(&self.written_title(database));
        out.push_str(&database::write_entry(
            "properties",
            &Yaml::Array(properties),
            0,
        ));
        let views: Vec<Yaml> = database
            .views
            .iter()
            .map(|note| self.view_sorts(d, &note.sorts, database.title_column.as_deref()))
            .filter(|sorts| !sorts.is_empty())
            .enumerate()
            .map(|(n, sorts)| {
                let name = if n == 0 {
                    "From Notion".to_string()
                } else {
                    format!("From Notion {}", n + 1)
                };
                let mut view = Hash::new();
                view.insert(text("name"), text(&name));
                view.insert(text("sort"), Yaml::Array(sorts));
                Yaml::Hash(view)
            })
            .collect();
        if !views.is_empty() {
            out.push('\n');
            out.push_str(&database::write_entry("views", &Yaml::Array(views), 0));
        }
        out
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
            (!value.is_empty() && !values::is_notion_url(value)).then_some(value)
        };
        for prop in &self.databases[d].properties {
            let key = yaml::string_scalar(&prop.name, false);
            match &prop.kind {
                Kind::Value(inferred) => {
                    let Some(value) = raw(&prop.source) else {
                        continue;
                    };
                    let yaml = match inferred {
                        Inferred::Checkbox => (value == "Yes").to_string(),
                        Inferred::Number { .. } => match values::parse_number(value) {
                            Some((number, _)) => values::yaml_number(number),
                            None => yaml::string_scalar(value, false),
                        },
                        Inferred::Date => match values::parse_date(value) {
                            Some(date) => values::yaml_date(&date),
                            None => yaml::string_scalar(value, false),
                        },
                        Inferred::MultiSelect(_) => {
                            let items: Vec<String> = value
                                .split(", ")
                                .map(|i| yaml::string_scalar(i.trim(), true))
                                .collect();
                            format!("[{}]", items.join(", "))
                        }
                        Inferred::Text => yaml::text_scalar(&property_text::escaped(value)),
                        _ => yaml::string_scalar(value, false),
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
                                .map(target_for)
                                .unwrap_or_else(|| dangling(&self.pages[*row].title)),
                            RelLink::Unresolved(title) => dangling(title),
                        };
                        if !targets.contains(&target) {
                            targets.push(target);
                        }
                    }
                    let quote = |t: &str| yaml::string_scalar(&format!("[[{t}]]"), false);
                    // A list also with one link, one item per line, as the format's section 6 writes it
                    if !targets.is_empty() {
                        out.push_str(&format!("{key}:\n"));
                        for target in &targets {
                            out.push_str(&format!("  - {}\n", quote(target)));
                        }
                    }
                }
                Kind::ReverseOf { .. } | Kind::Dropped(_) => {}
            }
        }
        out
    }

    // MARK: - Finishing

    fn finish(
        &mut self,
        files: &mut Files,
        source_name: &str,
        started: Instant,
    ) -> Result<Summary, ImportError> {
        let mut summary = Summary {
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
            ..Summary::default()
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
        let text = page_text(
            REPORT_TITLE,
            "",
            &report::render(self, &summary, source_name),
        );
        files.write(&summary.report, text.as_bytes())?;
        Ok(summary)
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
    rows
}

/// A string as YAML
fn text(value: &str) -> Yaml {
    Yaml::String(value.to_string())
}

/// YAML text's lines
fn lines(text: &str) -> Vec<String> {
    text.lines().map(str::to_string).collect()
}
