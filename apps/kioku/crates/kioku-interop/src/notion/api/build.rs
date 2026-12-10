//! What was read from Notion, written as a workspace's files in the staging folder.
//!
//! - **Layout.** A page is `name.md`, named by its title's slug, its subpages, databases and files in `name/` beside
//!   it. A database is a folder with `database.yaml` and a row per page. A page whose only child is a database of its
//!   title becomes that database's folder, with its own text as `name.md` beside it. A database with several data
//!   sources is a folder holding a database for each. Templates go to the database's `_templates/`, with their
//!   subpages and databases beside them. A page's subpages and databases keep the order of its content, Notion's
//!   sidebar order, as its `order:` where that isn't their order by title.
//! - **Pages** are written through `kioku-markdown`'s writer and checked by its write guard, from the edit tree
//!   `blocks.rs` makes.
//! - **Linked views** of a database, in the page that had them, are ` ```kioku.view ` blocks with the view's
//!   layout, filters, sorts, grouping and shown properties.

use super::blocks::{self, Cx, SyncedAs};
use super::client::ApiError;
use super::fetch::{file_key, file_url, id, Missing, Model, ORIGINAL};
use super::schema::{self, Kind, Schema, Stored};
use super::store::{Api, Request};
use super::views::{self, Scope};
use super::Rules;
use crate::notion::values::{yaml_date, DateValue};
use crate::stage::{
    page_text, relative_path, relative_url, title_line, write_manifest, Files, Names, Progress,
    Summary, REPORT_TITLE,
};
use crate::{ImportError, Phase};
use kioku_format::anchors;
use kioku_format::database;
use kioku_format::frontmatter::{CREATED_KEY, LOCKED_KEY};
use kioku_format::layout::DATABASE_FILE;
use kioku_format::links::target_for;
use kioku_format::names::{self, fold, join, parent};
use kioku_format::order;
use kioku_format::property_text;
use kioku_format::title;
use kioku_format::views::VIEW_BLOCK;
use kioku_format::yaml::{self, Hash, Yaml};
use kioku_markdown::{EditBlock, EditDocument, EditFrontmatter, EditKind, EditNode};
use serde_json::Value;
use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::Path;

/// How Notion's times become the person's: their time zone, or a fixed one in tests
#[derive(Debug, Clone, Copy)]
pub enum Zone {
    /// The computer's own
    Local,
    /// One offset from UTC, for tests
    // Note: only tests pick a zone, so their golden files read the same in every time zone
    #[cfg_attr(not(test), allow(dead_code))]
    Fixed(chrono::FixedOffset),
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
enum Place {
    Root,
    Page(String),
}

#[derive(Debug, Clone)]
enum Child {
    Page(String),
    Database(String),
    /// A data source whose database the integration can't read
    Source(String),
}

/// Where something that changed or was left out is, as the report's headings name it
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Area {
    Pages,
    Databases,
    Views,
}

impl Area {
    fn heading(self) -> &'static str {
        match self {
            Area::Pages => "Pages",
            Area::Databases => "Databases",
            Area::Views => "Views",
        }
    }
}

/// How many of each kind the report lists before "and N more"
const LISTED: usize = 30;

/// A linked view's view the import has no database for, as the report counts it
const UNREADABLE_VIEW: &str = "Linked views of databases the integration can't read, left out";

/// A file Notion holds that the store lacks, as the report lists it
struct MissingFile {
    key: String,
    /// The page's or database's path, without `.md`
    place: String,
    /// The file's name, or `icon` or `cover`
    name: String,
}

pub struct Build<'a> {
    api: &'a Api,
    model: &'a Model,
    names: Names<'a>,
    root: &'a Path,
    files: Files,
    zone: Zone,
    rules: &'a dyn Rules,
    /// Each page's path without `.md`: pages, rows, wrappers and templates
    path: HashMap<String, String>,
    /// Each page's title as written, by the same ids
    titles: HashMap<String, String>,
    /// Each imported data source's database title
    source_title: HashMap<String, String>,
    /// Each imported data source's database folder
    source_folder: HashMap<String, String>,
    /// Each database's first data source, for the views of it in pages
    database_source: HashMap<String, String>,
    /// Pages that became their only database's folder, and the database
    wrapper: HashMap<String, String>,
    /// Wrappers with no text of their own, which get no page: a link to one is its database's view
    bare_wrappers: HashSet<String>,
    own_sources: HashMap<String, Vec<String>>,
    schemas: HashMap<String, Schema>,
    /// Saved views' names in each database, Notion's order
    view_names: HashMap<String, Vec<String>>,
    /// People's names by user id, from the people properties of every page
    people: HashMap<String, String>,
    summary: Summary,
    /// How often each thing changed or was left out, in the report's words
    changes: BTreeMap<(Area, String), usize>,
    notes: Vec<String>,
    /// Files Notion holds that the store lacks, for the report
    missing_files: Vec<MissingFile>,
    /// The names of each page's subpages and databases in Notion's order, for its `order:`, see `place_children`
    orders: HashMap<String, Vec<String>>,
    /// Where each page's subpages and databases are in its content, by page, see `content_order`
    content: RefCell<HashMap<String, HashMap<String, usize>>>,
    /// Each synced block's original by its Notion id: where it is written, see `place_synced`
    synced: HashMap<String, SyncedPlace>,
}

/// Where a synced block's original is written: the page, its anchor there, and the copy that holds it when the
/// original's own page isn't imported
#[derive(Debug, Clone)]
struct SyncedPlace {
    page: String,
    anchor: String,
    host: Option<String>,
}

impl<'a> Build<'a> {
    pub fn new(
        root: &'a Path,
        api: &'a Api,
        model: &'a Model,
        files: Files,
        zone: Zone,
        rules: &'a dyn Rules,
    ) -> Build<'a> {
        Build {
            api,
            model,
            names: Names::new(root),
            root,
            files,
            zone,
            rules,
            path: HashMap::new(),
            titles: HashMap::new(),
            source_title: HashMap::new(),
            source_folder: HashMap::new(),
            database_source: HashMap::new(),
            wrapper: HashMap::new(),
            bare_wrappers: HashSet::new(),
            own_sources: HashMap::new(),
            schemas: HashMap::new(),
            view_names: HashMap::new(),
            people: people(model),
            summary: Summary::default(),
            changes: BTreeMap::new(),
            notes: Vec::new(),
            missing_files: Vec::new(),
            orders: HashMap::new(),
            content: RefCell::new(HashMap::new()),
            synced: HashMap::new(),
        }
    }

    pub fn run(&mut self, progress: &dyn Fn(Progress)) -> Result<(), ImportError> {
        self.classify();
        self.layout();
        self.read_schemas();
        self.write_databases()?;
        self.place_synced();
        let mut pages: Vec<String> = self.path.keys().cloned().collect();
        pages.sort_by(|a, b| self.path[a].cmp(&self.path[b]));
        let total = pages.len();
        for (n, page) in pages.iter().enumerate() {
            if n % 100 == 0 {
                progress(Progress::step(Phase::WritingPages, n, total));
            }
            self.write_page(page)?;
        }
        write_manifest(self.root, &mut self.files)
    }

    // MARK: - Synced blocks

    /// Places every synced block's original before a page is written, so each copy knows the page and anchor it
    /// embeds: an original stays in its page, a `:::synced` container with an anchor from its words, unique in
    /// that page. An original whose page isn't imported but whose content a copy reads is kept in the first page
    /// showing it, pages before templates, and the others embed it there. One nothing reads stays out, counted when
    /// its copies are written.
    fn place_synced(&mut self) {
        let mut pages: Vec<String> = self.path.keys().cloned().collect();
        pages.sort_by_key(|page| {
            (
                self.model.templates.contains_key(page),
                self.path[page].clone(),
            )
        });
        let mut found: Vec<(String, Value)> = Vec::new();
        for page in &pages {
            for block in self.synced_blocks(page) {
                found.push((page.clone(), block));
            }
        }
        let mut taken: HashMap<String, Vec<String>> = HashMap::new();
        let mut place = |page: &str, words: &str| {
            let ids = taken.entry(page.to_string()).or_default();
            let anchor = anchors::new_id(words, blocks::SYNCED, ids);
            ids.push(anchor.clone());
            anchor
        };
        for (page, block) in &found {
            let Some(block_id) = block["id"].as_str().map(id) else {
                continue;
            };
            if !block["synced_block"]["synced_from"].is_null() {
                continue;
            }
            let children = self.children_of(&block_id);
            let words = self.first_words(&children);
            let anchor = place(page, &words);
            self.synced.insert(
                block_id,
                SyncedPlace {
                    page: page.clone(),
                    anchor,
                    host: None,
                },
            );
        }
        for (page, block) in &found {
            let (Some(block_id), Some(original)) = (
                block["id"].as_str().map(id),
                block["synced_block"]["synced_from"]["block_id"]
                    .as_str()
                    .map(id),
            ) else {
                continue;
            };
            if self.synced.contains_key(&original) {
                continue;
            }
            let mut content = self.children_of(&block_id);
            if content.is_empty() {
                content = self.children_of(&original);
            }
            if content.is_empty() {
                continue;
            }
            let words = self.first_words(&content);
            let anchor = place(page, &words);
            self.changed(Area::Pages, "Synced blocks whose original's page wasn't imported, now in the first page showing them, which the other copies embed");
            self.synced.insert(
                original,
                SyncedPlace {
                    page: page.clone(),
                    anchor,
                    host: Some(block_id),
                },
            );
        }
    }

    /// The words of the first of `list` that has some, which a synced block's anchor is made from, by the body
    /// spec's block anchors as `kioku_format::anchors::words_of` reads them in a page: a block's text, a linked
    /// view's first view's name, or for a list item, quote, callout, toggle or column without them the words of the
    /// first block inside it that has some
    fn first_words(&mut self, list: &[Value]) -> String {
        for block in list {
            let kind = block["type"].as_str().unwrap_or_default();
            let own = match kind {
                "child_database" => block["id"]
                    .as_str()
                    .and_then(|database| self.model.views.get(&id(database))?.first())
                    .and_then(|view| view["name"].as_str())
                    .map(str::to_string),
                _ => Some(blocks::plain(&block[kind]["rich_text"])),
            };
            if let Some(words) = own.filter(|w| !w.trim().is_empty()) {
                return words;
            }
            let holds_blocks = matches!(
                kind,
                "bulleted_list_item"
                    | "numbered_list_item"
                    | "to_do"
                    | "quote"
                    | "callout"
                    | "toggle"
                    | "column_list"
                    | "column"
                    | "synced_block"
            );
            if holds_blocks && block["has_children"].as_bool() == Some(true) {
                let Some(block_id) = block["id"].as_str().map(id) else {
                    continue;
                };
                let children = self.children_of(&block_id);
                let words = self.first_words(&children);
                if !words.is_empty() {
                    return words;
                }
            }
        }
        String::new()
    }

    /// The synced blocks of a page in page order, at any depth but in subpages and databases
    fn synced_blocks(&mut self, block: &str) -> Vec<Value> {
        let mut out = Vec::new();
        for child in self.children_of(block) {
            let kind = child["type"].as_str().unwrap_or_default();
            if kind == "synced_block" {
                out.push(child.clone());
            }
            let has_children = child["has_children"].as_bool() == Some(true);
            if has_children && !matches!(kind, "child_page" | "child_database" | "synced_block") {
                if let Some(child_id) = child["id"].as_str().map(id) {
                    out.extend(self.synced_blocks(&child_id));
                }
            }
        }
        out
    }

    /// What the synced block `block` becomes in the page `page` is written as, by `place_synced`
    fn synced_as(&self, block: &str, original: Option<&str>) -> SyncedAs {
        let Some(place) = self.synced.get(original.unwrap_or(block)) else {
            return SyncedAs::Content;
        };
        if original.is_none() || place.host.as_deref() == Some(block) {
            return SyncedAs::Original(place.anchor.clone());
        }
        match self.link_to(&place.page) {
            Some(target) => SyncedAs::Embed {
                target,
                anchor: place.anchor.clone(),
            },
            None => SyncedAs::Content,
        }
    }

    // MARK: - Layout

    /// A page's, database's or data source's title in words, which names its file: its text, with a mention of a day as
    /// the day as written, `2026-12-03`, as Kioku names each by its title's words (the format spec's "Titles")
    fn title(object: &Value) -> String {
        let words: String = Self::title_rich(object)
            .as_array()
            .into_iter()
            .flatten()
            .map(|part| {
                let date = &part["mention"]["date"];
                let day = |key: &str| date[key].as_str().and_then(|d| d.get(..10));
                match (day("start"), day("end")) {
                    (Some(start), Some(end)) if end != start => format!("{start} → {end}"),
                    (Some(start), _) => start.to_string(),
                    _ => part["plain_text"].as_str().unwrap_or_default().to_string(),
                }
            })
            .collect();
        words.trim().to_string()
    }

    /// A database's title: its data source's, the one Notion shows, else its container's, as of several data sources
    fn database_title(&self, database: &str) -> String {
        let sources = self.own_sources.get(database).map(Vec::as_slice);
        let own = match sources {
            Some([only]) => Self::title(&self.model.data_sources[only]),
            _ => String::new(),
        };
        if !own.is_empty() {
            return own;
        }
        let container = self.model.databases.get(database);
        container.map(Self::title).unwrap_or_default()
    }

    /// A page's or database's title as Notion's rich text
    fn title_rich(object: &Value) -> Value {
        if object["title"].is_array() {
            return object["title"].clone();
        }
        object["properties"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(_, p)| p)
            .find(|p| p["type"] == "title")
            .map(|p| p["title"].clone())
            .unwrap_or(Value::Null)
    }

    /// A page's path and title, by its Notion id
    fn place(&mut self, page: &str, path: &str, title: &str) {
        self.path.insert(page.to_string(), path.to_string());
        self.titles.insert(page.to_string(), title.to_string());
    }

    /// Which data sources each database owns: a linked view's database holds another's
    fn classify(&mut self) {
        for (source, object) in &self.model.data_sources {
            let Some(database) = object["parent"]["database_id"].as_str().map(id) else {
                continue;
            };
            self.own_sources
                .entry(database)
                .or_default()
                .push(source.clone());
        }
        for sources in self.own_sources.values_mut() {
            sources.sort_by_key(|s| {
                let title = Self::title(&self.model.data_sources[s]);
                (fold(&title), s.clone())
            });
        }
        let pages: Vec<String> = self.model.pages.keys().cloned().collect();
        let children = self.children();
        for page in pages {
            let kids = children.get(&Place::Page(page.clone()));
            if let Some([Child::Database(database)]) = kids.map(|k| k.as_slice()) {
                // An inline database sits among the page's text, which stays a page around its view
                let is_full_page =
                    self.model.databases[database]["is_inline"].as_bool() != Some(true);
                let is_row_or_template = self.model.templates.contains_key(&page)
                    || self.model.pages[&page]["parent"]["type"] == "data_source_id";
                // A database of another title keeps it, in a page that keeps its own
                let is_one_title = fold(&Self::title(&self.model.pages[&page]))
                    == fold(&self.database_title(database));
                if is_full_page && !is_row_or_template && is_one_title {
                    if !self.has_own_text(&page, database) {
                        self.bare_wrappers.insert(page.clone());
                    }
                    self.wrapper.insert(page, database.clone());
                }
            }
        }
    }

    /// Whether a page holds more than its database and empty lines
    fn has_own_text(&self, page: &str, database: &str) -> bool {
        let request = Request::get(format!("/v1/blocks/{page}/children"));
        let blocks = self
            .api
            .list(request, "results", &|_| Vec::new())
            .unwrap_or_default();
        blocks.iter().any(|block| {
            let is_its_database = block["type"] == "child_database"
                && block["id"].as_str().map(id).as_deref() == Some(database);
            let is_empty = block["type"] == "paragraph"
                && blocks::plain(&block["paragraph"]["rich_text"])
                    .trim()
                    .is_empty()
                && block["has_children"].as_bool() != Some(true);
            !is_its_database && !is_empty
        })
    }

    fn place_of(&self, parent: &Value) -> Place {
        let target = match parent["type"].as_str() {
            Some("page_id") => parent["page_id"].as_str().map(id),
            Some("block_id") => parent["block_id"]
                .as_str()
                .map(id)
                .and_then(|b| self.model.block_page.get(&b).cloned().or(Some(b))),
            _ => None,
        };
        // A template's subpages and databases go with it into `_templates/`, as Notion keeps them in the template
        match target {
            Some(page) if self.model.pages.contains_key(&page) => Place::Page(page),
            _ => Place::Root,
        }
    }

    /// Where each subpage and database of `page` is in its content, in reading order, also inside columns, toggles
    /// and the like: Notion's sidebar lists them so
    fn content_order(&self, page: &str) -> HashMap<String, usize> {
        if let Some(order) = self.content.borrow().get(page) {
            return order.clone();
        }
        let mut order = HashMap::new();
        self.collect_content(page, &mut order);
        self.content
            .borrow_mut()
            .insert(page.to_string(), order.clone());
        order
    }

    fn collect_content(&self, block: &str, order: &mut HashMap<String, usize>) {
        let request = Request::get(format!("/v1/blocks/{block}/children"));
        let blocks = self
            .api
            .list(request, "results", &|_| Vec::new())
            .unwrap_or_default();
        for child in blocks {
            let Some(child_id) = child["id"].as_str().map(id) else {
                continue;
            };
            match child["type"].as_str() {
                Some("child_page" | "child_database") => {
                    let at = order.len();
                    order.entry(child_id).or_insert(at);
                }
                _ if child["has_children"].as_bool() == Some(true) => {
                    self.collect_content(&child_id, order);
                }
                _ => {}
            }
        }
    }

    fn is_row(&self, page: &Value) -> bool {
        let source = match page["parent"]["type"].as_str() {
            Some("data_source_id") => page["parent"]["data_source_id"].as_str().map(id),
            Some("database_id") => page["parent"]["database_id"]
                .as_str()
                .and_then(|d| self.own_sources.get(&id(d)))
                .and_then(|s| s.first().cloned()),
            _ => None,
        };
        source.is_some_and(|s| self.model.data_sources.contains_key(&s))
    }

    fn children(&self) -> HashMap<Place, Vec<Child>> {
        let mut out: HashMap<Place, Vec<Child>> = HashMap::new();
        for (page, object) in &self.model.pages {
            if self.model.templates.contains_key(page) || self.is_row(object) {
                continue;
            }
            out.entry(self.place_of(&object["parent"]))
                .or_default()
                .push(Child::Page(page.clone()));
        }
        for (database, object) in &self.model.databases {
            if self.own_sources.get(database).is_none_or(|s| s.is_empty()) {
                continue;
            }
            out.entry(self.place_of(&object["parent"]))
                .or_default()
                .push(Child::Database(database.clone()));
        }
        for (source, object) in &self.model.data_sources {
            let has_database = object["parent"]["database_id"]
                .as_str()
                .is_some_and(|d| self.model.databases.contains_key(&id(d)));
            if !has_database {
                out.entry(Place::Root)
                    .or_default()
                    .push(Child::Source(source.clone()));
            }
        }
        // In a page, in the order of its content, as Notion's sidebar shows them; at the top level, by title
        for (place, kids) in out.iter_mut() {
            let content = match place {
                Place::Page(page) if kids.len() > 1 => self.content_order(page),
                _ => HashMap::new(),
            };
            kids.sort_by_key(|child| {
                let (title, key) = match child {
                    Child::Page(p) => (Self::title(&self.model.pages[p]), p.clone()),
                    Child::Database(d) => (self.database_title(d), d.clone()),
                    Child::Source(s) => (Self::title(&self.model.data_sources[s]), s.clone()),
                };
                let at = content.get(&key).copied().unwrap_or(usize::MAX);
                (at, fold(&title), key)
            });
        }
        out
    }

    fn layout(&mut self) {
        let children = self.children();
        for child in children.get(&Place::Root).into_iter().flatten() {
            let parent = match child {
                Child::Page(page) => &self.model.pages[page]["parent"],
                Child::Database(database) => &self.model.databases[database]["parent"],
                // Its database, which the integration can't read, is listed as that
                Child::Source(_) => continue,
            };
            if parent["type"] != "workspace" {
                self.changed(
                    Area::Pages,
                    "Pages and databases now at the top, since the page they are in wasn't imported",
                );
            }
        }
        self.place_children(&children, &Place::Root, "");
    }

    fn place_children(
        &mut self,
        children: &HashMap<Place, Vec<Child>>,
        place: &Place,
        folder: &str,
    ) {
        let mut order = Vec::new();
        let mut titles = Vec::new();
        for child in children.get(place).cloned().unwrap_or_default() {
            match child {
                Child::Page(page) => {
                    let title = Self::title(&self.model.pages[&page]);
                    let name = self.names.claim_page(folder, &title);
                    let path = join(folder, &name);
                    order.push(name.clone());
                    titles.push(title.clone());
                    self.place(&page, &path, &title);
                    match self.wrapper.get(&page).cloned() {
                        Some(database) => {
                            let title = self.database_title(&database);
                            self.place_database(children, &database, &path, &title);
                        }
                        None => self.place_children(children, &Place::Page(page), &path),
                    }
                }
                Child::Database(database) => {
                    let title = self.database_title(&database);
                    let name = self.names.claim_folder(folder, &title);
                    order.push(name.clone());
                    titles.push(title.clone());
                    self.place_database(children, &database, &join(folder, &name), &title);
                }
                Child::Source(source) => {
                    let title = Self::title(&self.model.data_sources[&source]);
                    let name = self.names.claim_folder(folder, &title);
                    order.push(name.clone());
                    titles.push(title.clone());
                    self.place_source(children, &source, &join(folder, &name), &title);
                }
            }
        }
        // A page keeps Notion's order of its subpages as `order:`, where it isn't theirs by title. A row's and a
        // template's subpages aren't in the sidebar, and a template's frontmatter would preset rows with it.
        let Place::Page(page) = place else {
            return;
        };
        let object = &self.model.pages[page];
        let children: Vec<order::Child> = order
            .iter()
            .zip(&titles)
            .map(|(name, title)| order::Child::new(name.as_str(), title.as_str()))
            .collect();
        if !order::is_by_title(&children)
            && !self.is_row(object)
            && !self.model.templates.contains_key(page)
        {
            self.orders.insert(page.clone(), order);
        }
    }

    fn place_database(
        &mut self,
        children: &HashMap<Place, Vec<Child>>,
        database: &str,
        folder: &str,
        title: &str,
    ) {
        let sources = self.own_sources.get(database).cloned().unwrap_or_default();
        if let [only] = sources.as_slice() {
            self.place_source(children, only, folder, title);
        } else {
            for source in &sources {
                let title = Self::title(&self.model.data_sources[source]);
                let name = self.names.claim_folder(folder, &title);
                self.place_source(children, source, &join(folder, &name), &title);
            }
        }
        if let Some(first) = sources.first() {
            self.database_source
                .insert(database.to_string(), first.clone());
        }
    }

    fn place_source(
        &mut self,
        children: &HashMap<Place, Vec<Child>>,
        source: &str,
        folder: &str,
        title: &str,
    ) {
        self.source_folder
            .insert(source.to_string(), folder.to_string());
        self.source_title
            .insert(source.to_string(), title.to_string());
        let mut rows: Vec<String> = self
            .model
            .rows
            .get(source)
            .into_iter()
            .flatten()
            .filter(|r| self.model.pages.contains_key(*r))
            .cloned()
            .collect();
        rows.sort_by_key(|r| (fold(&Self::title(&self.model.pages[r])), r.clone()));
        for row in rows {
            let title = Self::title(&self.model.pages[&row]);
            let name = self.names.claim_page(folder, &title);
            let path = join(folder, &name);
            self.place(&row, &path, &title);
            self.place_children(children, &Place::Page(row), &path);
        }
        let templates_folder = kioku_format::names::template_folder(folder);
        for (template, _) in self
            .model
            .templates_of
            .get(source)
            .cloned()
            .unwrap_or_default()
        {
            let Some(object) = self.model.pages.get(&template) else {
                continue;
            };
            let title = Self::title(object);
            let name = self.names.claim_page(&templates_folder, &title);
            let path = join(&templates_folder, &name);
            self.place(&template, &path, &title);
            self.place_children(children, &Place::Page(template), &path);
        }
    }

    // MARK: - Databases

    fn read_schemas(&mut self) {
        let imported: HashSet<String> = self.source_folder.keys().cloned().collect();
        for source in imported.iter() {
            let object = &self.model.data_sources[source];
            let mut schema = schema::read(object, &|t| imported.contains(t), self.rules);
            // Properties in the order the database's first view shows them, the rest after by name
            let database = object["parent"]["database_id"]
                .as_str()
                .map(id)
                .unwrap_or_default();
            let shown: Vec<String> = self
                .model
                .views
                .get(&database)
                .and_then(|v| v.first())
                .and_then(|v| v["configuration"]["properties"].as_array())
                .into_iter()
                .flatten()
                .filter_map(|p| p["property_id"].as_str())
                .filter_map(|p| schema.find(p).map(|p| p.id.clone()))
                .collect();
            schema
                .props
                .sort_by_key(|p| shown.iter().position(|s| *s == p.id).unwrap_or(usize::MAX));
            self.schemas.insert(source.clone(), schema);
        }
        let model = self.model;
        let links = |source: &str, property: &str| -> (usize, usize) {
            let rows = model.rows.get(source).cloned().unwrap_or_default();
            let total = rows
                .iter()
                .map(|row| relation_ids(model, row, property).len())
                .sum();
            (total, rows.len())
        };
        let folders = self.source_folder.clone();
        let folder_of = |source: &str| folders.get(source).cloned().unwrap_or_default();
        schema::pair_relations(&mut self.schemas, &links, &folder_of);
        schema::resolve_rollups(&mut self.schemas);
    }

    fn write_databases(&mut self) -> Result<(), ImportError> {
        let mut sources: Vec<String> = self.source_folder.keys().cloned().collect();
        sources.sort_by(|a, b| self.source_folder[a].cmp(&self.source_folder[b]));
        for source in sources {
            let text = self.database_yaml(&source)?;
            let folder = self.source_folder[&source].clone();
            self.write_file(&format!("{folder}/{DATABASE_FILE}"), &text)?;
            self.summary.databases += 1;
        }
        Ok(())
    }

    fn database_yaml(&mut self, source: &str) -> Result<String, ImportError> {
        let model = self.model;
        let folder = self.source_folder[source].clone();
        let object = &model.data_sources[source];
        let database = object["parent"]["database_id"]
            .as_str()
            .map(id)
            .unwrap_or_default();
        let database_object = model
            .databases
            .get(&database)
            .cloned()
            .unwrap_or(Value::Null);
        let schema = self.schemas[source].clone();
        self.count_database_changes(&schema, [object, &database_object]);
        // Titled by the data source, else by the database, as `database_title`
        let words = self.source_title[source].clone();
        let titled = [object, &database_object]
            .into_iter()
            .find(|o| !words.is_empty() && Self::title(o) == words);
        let title = match titled {
            Some(titled) => self.written_title(titled, source, &folder),
            None => title::escaped(&words),
        };
        let mut out = title_line(&title);
        // The data source's icon and cover, which Notion shows, else those its container has, which can be older, else
        // those of the page it took the place of
        let wrapper = self
            .wrapper
            .iter()
            .find(|(_, d)| **d == database)
            .and_then(|(page, _)| model.pages.get(page));
        for slot in ["icon", "cover"] {
            let owner = [Some(object), Some(&database_object), wrapper]
                .into_iter()
                .flatten()
                .find(|o| !o[slot].is_null())
                .unwrap_or(object);
            if let Some(value) = self.icon_value(owner, slot, &folder, &folder) {
                out.push_str(&format!("{slot}: {value}\n"));
            }
        }
        let views = self.model.views.get(&database).cloned().unwrap_or_default();
        let order: Vec<String> = schema.props.iter().map(|p| p.id.clone()).collect();
        let rows = self.model.rows.get(source).cloned().unwrap_or_default();
        let folders = self.source_folder.clone();
        let mut declared = Vec::new();
        for prop_id in &order {
            let Some(prop) = schema.props.iter().find(|p| &p.id == prop_id) else {
                continue;
            };
            let values: Vec<Value> = rows
                .iter()
                .filter_map(|r| self.model.pages.get(r))
                .map(|p| p["properties"][&prop.source].clone())
                .collect();
            let stored = schema::stored_type(&values);
            declared.extend(schema::declaration(
                prop,
                &|t| folders.get(t).cloned(),
                stored,
            ));
            match &prop.kind {
                Kind::Stored(_, why) => self.notes.push(format!(
                    "`{folder}`: {} is kept as its values, since {why}",
                    prop.name
                )),
                Kind::Dropped(why) => self.notes.push(format!(
                    "`{folder}`: {} is left out, since {why}",
                    prop.source
                )),
                _ => {}
            }
        }
        out.push_str(&database::write_entry(
            "properties",
            &Yaml::Array(declared),
            0,
        ));
        // Views of this database, for this data source
        let mut names: Vec<String> = Vec::new();
        let mut lines = Vec::new();
        for view in &views {
            let for_source = view["data_source_id"].as_str().map(id);
            if for_source.is_some_and(|s| s != source) {
                continue;
            }
            let row_ref = |page: &str| self.row_ref(page);
            let person_of = |user: &str| self.people.get(user).cloned();
            let rows_of = |view: &str| self.shown_rows(view);
            let scope = Scope {
                schema: &schema,
                this: None,
                row_ref: &row_ref,
                person_of: &person_of,
                rows_of: &rows_of,
            };
            match views::convert(view, &scope) {
                Ok(mut converted) => {
                    self.count_view_notes(&converted);
                    let base = converted.name.clone();
                    let mut n = 1;
                    while names
                        .iter()
                        .any(|v| v.eq_ignore_ascii_case(&converted.name))
                    {
                        n += 1;
                        converted.name = format!("{base} {n}");
                    }
                    names.push(converted.name.clone());
                    lines.extend(views::saved_view_lines(&converted));
                }
                Err(what) => self.no_layout(&what),
            }
        }
        if !lines.is_empty() {
            out.push_str("\nviews:\n");
            for line in lines {
                out.push_str(&line);
                out.push('\n');
            }
        }
        self.view_names.insert(source.to_string(), names);
        let default = self
            .model
            .templates_of
            .get(source)
            .into_iter()
            .flatten()
            .find(|(_, is_default)| *is_default)
            .and_then(|(t, _)| self.path.get(t))
            .map(|p| names::name_of(p).to_string());
        let text = |value: &str| Yaml::String(value.to_string());
        let mut templates = Hash::new();
        if let Some(default) = default {
            templates.insert(text("default"), text(&default));
        }
        if !templates.is_empty() {
            out.push('\n');
            out.push_str(&database::write_entry(
                "templates",
                &Yaml::Hash(templates),
                0,
            ));
        }
        Ok(out)
    }

    /// The imported rows a view shows, in Notion's order, by the view's id
    fn shown_rows(&self, view: &str) -> Option<Vec<views::Row<'_>>> {
        let rows = self.model.view_rows.get(&id(view))?;
        let shown = rows.iter().filter_map(|row| {
            Some(views::Row {
                title: self.titles.get(row)?,
                path: self.path.get(row)?,
                made: self
                    .created(row)
                    .and_then(|created| kioku_format::dates::parse_text(&created))
                    .map(|made| made.start),
                properties: &self.model.pages.get(row)?["properties"],
            })
        });
        Some(shown.collect())
    }

    /// A row as a view's filter names it: its full path, as a link to it names it
    fn row_ref(&self, page: &str) -> Option<String> {
        Some(target_for(self.path.get(page)?))
    }

    /// A row as a relation's link names it: its full path, as writers write links
    fn row_link(&self, page: &str) -> Option<String> {
        Some(target_for(self.path.get(page)?))
    }

    // MARK: - Pages

    fn write_page(&mut self, page: &str) -> Result<(), ImportError> {
        let model = self.model;
        let object = &model.pages[page];
        let path = self.path[page].clone();
        let is_template = self.model.templates.contains_key(page);
        let wrapped = self.wrapper.get(page).cloned();
        let row_source = self
            .row_source(object)
            .filter(|s| self.schemas.contains_key(s));
        let template_source = self.model.templates.get(page).cloned();
        let page_folder = parent(&path).to_string();

        let title = match self.written_title(object, page, &path) {
            written if written.is_empty() => title::escaped(&self.titles[page]),
            written => written,
        };
        let mut frontmatter = title_line(&title);
        if wrapped.is_none() {
            for slot in ["icon", "cover"] {
                if let Some(value) = self.icon_value(object, slot, &path, &page_folder) {
                    frontmatter.push_str(&format!("{slot}: {value}\n"));
                }
            }
        }
        if let Some(order) = self.orders.get(page) {
            let names: Vec<String> = order.iter().map(|n| yaml::string_scalar(n, true)).collect();
            frontmatter.push_str(&format!("{}: [{}]\n", order::KEY, names.join(", ")));
        }
        if let Some(created) = self.created(page) {
            frontmatter.push_str(&format!("{CREATED_KEY}: {created}\n"));
        }
        // Notion's Lock page, which the API answers as `is_locked`. Full width it doesn't answer, see
        // docs/moving-from-notion.md.
        let is_lock_taken = row_source.as_ref().is_some_and(|source| {
            self.schemas[source]
                .props
                .iter()
                .any(|p| p.name.eq_ignore_ascii_case(LOCKED_KEY))
        });
        if object["is_locked"].as_bool() == Some(true) && !is_template && !is_lock_taken {
            frontmatter.push_str(&format!("{LOCKED_KEY}: true\n"));
        }
        if let Some(source) = row_source.clone().or(template_source) {
            let presets = self.properties(page, &source, &path)?;
            frontmatter.push_str(&presets);
        }

        let list = self.children_of(page);
        let mut cx = PageCx {
            build: self,
            page: page.to_string(),
            path: path.clone(),
            is_template,
            wrapped: wrapped.clone(),
            is_line: false,
        };
        let body = blocks::blocks(&mut cx, &list);
        let text = self.serialize(&frontmatter, body, &path)?;
        if self.bare_wrappers.contains(page) {
            return Ok(());
        }
        self.write_file(&format!("{path}.md"), &text)?;
        if is_template {
            return Ok(());
        }
        // The file keeps when the page was last edited in Notion as its modification time, which ⌘K ranks by,
        // until it is edited here; a move into the workspace keeps it
        let edited = object["last_edited_time"]
            .as_str()
            .and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok());
        if let Some(edited) = edited {
            let file = fs::File::options()
                .write(true)
                .open(self.files.staged(&format!("{path}.md")));
            let _ = file.and_then(|f| f.set_modified(edited.into()));
        }
        if row_source.is_some() {
            self.summary.rows += 1;
        } else {
            self.summary.pages += 1;
        }
        Ok(())
    }

    /// The page's `created:`, when it was made in Notion, which Kioku takes over the import's version. A template has
    /// none, since a page made from it would take it, and neither has a row of a database with a property of that
    /// name.
    fn created(&self, page: &str) -> Option<String> {
        let object = self.model.pages.get(page)?;
        if self.model.templates.contains_key(page) {
            return None;
        }
        let is_taken = self
            .row_source(object)
            .and_then(|source| self.schemas.get(&source))
            .is_some_and(|schema| {
                schema
                    .props
                    .iter()
                    .any(|p| p.name.eq_ignore_ascii_case(CREATED_KEY))
            });
        if is_taken {
            return None;
        }
        let created = local_date(object["created_time"].as_str()?, self.zone)?;
        Some(yaml_date(&created))
    }

    fn row_source(&self, page: &Value) -> Option<String> {
        match page["parent"]["type"].as_str() {
            Some("data_source_id") => page["parent"]["data_source_id"].as_str().map(id),
            Some("database_id") => page["parent"]["database_id"]
                .as_str()
                .and_then(|d| self.own_sources.get(&id(d)))
                .and_then(|s| s.first().cloned()),
            _ => None,
        }
    }

    fn children_of(&mut self, block: &str) -> Vec<Value> {
        let request = Request::get(format!("/v1/blocks/{block}/children"));
        self.api
            .list(request, "results", &|_| Vec::new())
            .unwrap_or_default()
    }

    /// The page through the writer and the write guard. A block the writer can't write is written as its text.
    fn serialize(
        &mut self,
        frontmatter: &str,
        body: Vec<EditBlock>,
        path: &str,
    ) -> Result<String, ImportError> {
        let front = (!frontmatter.is_empty()).then(|| EditFrontmatter::Yaml {
            yaml: frontmatter.to_string(),
        });
        let whole = EditDocument {
            frontmatter: front.clone(),
            blocks: body.clone(),
        };
        if let Ok(text) = write_checked(&whole) {
            return Ok(text);
        }
        let mut blocks = Vec::new();
        for block in body {
            let alone = EditDocument {
                frontmatter: None,
                blocks: vec![block.clone()],
            };
            match write_checked(&alone) {
                Ok(_) => blocks.push(block),
                Err(_) => {
                    self.changed(
                        Area::Pages,
                        "Blocks that couldn't be written, now plain text",
                    );
                    blocks.push(plain_block(&block));
                }
            }
        }
        write_checked(&EditDocument {
            frontmatter: front,
            blocks,
        })
        .map_err(|reason| ImportError::Unwritable {
            path: format!("{path}.md"),
            reason,
        })
    }

    /// The page's properties as frontmatter lines, a template's as presets
    fn properties(&mut self, page: &str, source: &str, path: &str) -> Result<String, ImportError> {
        let model = self.model;
        let object = &model.pages[page];
        let schema = self.schemas[source].clone();
        let mut out = String::new();
        let zone = self.zone;
        let date = move |text: &str| local_date(text, zone);
        let is_template = model.templates.contains_key(page);
        for prop in &schema.props {
            let key = yaml::string_scalar(&prop.name, false);
            let value = &object["properties"][&prop.source];
            // A template presets what a new row starts with, never what Notion computed for the template itself
            let is_preset =
                !matches!(prop.kind, Kind::Stored(..)) && value["checkbox"] != Value::Bool(false);
            if value.is_null() || (is_template && !is_preset) {
                continue;
            }
            if value["rich_text"]
                .as_array()
                .into_iter()
                .flatten()
                .any(is_formatted)
            {
                self.changed(
                    Area::Databases,
                    "Values of text properties with formatting or links to the web, now plain text",
                );
            }
            match schema::value(prop, value, page, &date) {
                Stored::Yaml(yaml) => out.push_str(&format!("{key}: {yaml}\n")),
                Stored::Text(rich) => {
                    let text = self.property_text(page, path, &rich);
                    if !text.is_empty() {
                        let yaml = yaml::text_scalar(&text);
                        out.push_str(&format!("{key}: {yaml}\n"));
                    }
                }
                Stored::Links(mut links) => {
                    if let Some(more) = model.relations.get(&(page.to_string(), prop.id.clone())) {
                        links = more.clone();
                    }
                    let mut targets: Vec<String> = Vec::new();
                    for link in links {
                        match self.row_link(&link) {
                            Some(title) if !targets.contains(&title) => targets.push(title),
                            Some(_) => {}
                            None => self.summary.unresolved_relation_links += 1,
                        }
                    }
                    self.summary.relation_links += targets.len();
                    let quote = |t: &str| yaml::string_scalar(&format!("[[{t}]]"), false);
                    // A list also with one link, one item per line, as the format's section 6 writes it
                    if !targets.is_empty() {
                        out.push_str(&format!("{key}:\n"));
                        for target in &targets {
                            out.push_str(&format!("  - {}\n", quote(target)));
                        }
                    }
                }
                Stored::Files(files) => {
                    let copied: Vec<String> = files
                        .iter()
                        .filter_map(|(key, url, name)| match key {
                            Some(key) if self.api.store.has_file(key) => {
                                let target = self.copy_into(key, name, path)?;
                                Some(relative_path(parent(path), &target))
                            }
                            Some(key) => {
                                self.missing_file(key, path, name);
                                Some(url.clone())
                            }
                            None => Some(url.clone()),
                        })
                        .collect();
                    // A list of paths and addresses, also with one, one per line as the app writes a list it makes
                    if !copied.is_empty() {
                        out.push_str(&format!("{key}:\n"));
                        for file in &copied {
                            out.push_str(&format!("  - {}\n", yaml::string_scalar(file, false)));
                        }
                    }
                }
                Stored::None => {}
            }
        }
        Ok(out)
    }

    /// The title of a page, database or data source, `object`, of the id `id`, as Kioku writes it at `path`: its date
    /// mentions and links to pages as the text's, `@2026-12-03` and `[[garden-plan]]`, and Notion's @Today in a
    /// template as the day a page is made from it
    fn written_title(&mut self, object: &Value, id: &str, path: &str) -> String {
        let is_template = self.model.templates.contains_key(id);
        let wrapped = self.wrapper.get(id).cloned();
        let mut cx = PageCx {
            build: self,
            page: id.to_string(),
            path: path.to_string(),
            is_template,
            wrapped,
            is_line: true,
        };
        title::written_from(&blocks::rich_text(&mut cx, &Self::title_rich(object)))
    }

    /// A text property's value, its date mentions and links to pages as Kioku writes them, see
    /// [`kioku_format::property_text`]
    fn property_text(&mut self, page: &str, path: &str, rich: &Value) -> String {
        let is_template = self.model.templates.contains_key(page);
        let mut cx = PageCx {
            build: self,
            page: page.to_string(),
            path: path.to_string(),
            is_template,
            wrapped: None,
            is_line: true,
        };
        property_text::written_from(&blocks::rich_text(&mut cx, rich))
            .unwrap_or_else(|_| property_text::escaped(&blocks::plain(rich)))
    }

    /// `icon:` or `cover:` of a page or database: an emoji, or an image copied into `folder`, linked from `from`
    fn icon_value(
        &mut self,
        object: &Value,
        slot: &str,
        folder: &str,
        from: &str,
    ) -> Option<String> {
        let value = &object[slot];
        if value["type"] == "emoji" {
            return value["emoji"]
                .as_str()
                .map(|s| yaml::string_scalar(s, false));
        }
        let url = file_url(value)?;
        let key = file_key(object["id"].as_str()?, slot);
        if !self.api.store.has_file(&key) {
            self.missing_file(&key, folder, slot);
            return None;
        }
        let name = format!("{slot}-{}", blocks::file_name_of(&url));
        let target = self.copy_into(&key, &name, folder)?;
        Some(yaml::string_scalar(&relative_path(from, &target), false))
    }

    /// Copies a downloaded file into `folder` under a free name with the extension its bytes call for
    fn copy_into(&mut self, key: &str, name: &str, folder: &str) -> Option<String> {
        let source = self.api.store.file_path(key);
        let bytes = fs::read(&source).ok()?;
        let name = self.names.claim_file(folder, &with_extension(name, &bytes));
        let target = join(folder, &name);
        let dest = self.files.place(&target).ok()?;
        fs::write(&dest, &bytes).ok()?;
        self.files.add(&target);
        self.summary.attachments += 1;
        Some(target)
    }

    fn database_view(&mut self, database: &str, page: &str) -> Option<EditBlock> {
        if self.wrapper.get(page).map(String::as_str) == Some(database) {
            return None;
        }
        let views_of = self.model.views.get(database).cloned().unwrap_or_default();
        let is_own = self
            .own_sources
            .get(database)
            .is_some_and(|s| !s.is_empty());
        let yaml = if is_own {
            let object = &self.model.databases[database];
            if object["is_inline"].as_bool() != Some(true) {
                self.changed(
                    Area::Views,
                    "Full-page databases in a page, a link in Notion and now their first view",
                );
            }
            let source = self.database_source.get(database)?.clone();
            let folder = self.source_folder.get(&source)?.clone();
            let saved = self
                .view_names
                .get(&source)
                .and_then(|v| v.first())
                .cloned();
            views::block_yaml(&folder, saved.as_deref(), None)
        } else {
            // A linked view: Notion answers its database with no data sources of its own, and each of its views
            // names the data source it shows
            let source = views_of
                .first()
                .and_then(|v| v["data_source_id"].as_str().map(id))
                .or_else(|| {
                    let database = self.model.databases.get(database)?;
                    database["data_sources"].as_array()?.first()?["id"]
                        .as_str()
                        .map(id)
                });
            let Some(folder) = source.and_then(|s| self.source_folder.get(&s).cloned()) else {
                self.changed(Area::Views, UNREADABLE_VIEW);
                self.summary.missing_views += 1;
                return None;
            };
            // Each of the linked view's views is a tab, also a single one, which so keeps its name and shows alone,
            // as in Notion
            if let Some(yaml) = self.tabs_block(&views_of, page) {
                self.summary.views += 1;
                return Some(view_fence(yaml));
            }
            views::block_yaml(&folder, None, None)
        };
        self.summary.views += 1;
        Some(view_fence(yaml))
    }

    /// A linked view's views as one block with `tabs:`, each tab showing the data source its view names. Tabs of a
    /// database the integration can't read and tabs of a layout Kioku doesn't have are left out and counted;
    /// `None` when no tab is left.
    fn tabs_block(&mut self, views_of: &[Value], page: &str) -> Option<String> {
        let mut tabs = Vec::new();
        for notion_view in views_of {
            let folder = notion_view["data_source_id"]
                .as_str()
                .map(id)
                .and_then(|s| Some((s.clone(), self.source_folder.get(&s)?.clone())));
            let Some((source, folder)) = folder else {
                self.changed(Area::Views, UNREADABLE_VIEW);
                continue;
            };
            let Some(schema) = self.schemas.get(&source).cloned() else {
                continue;
            };
            let row_ref = |p: &str| self.row_ref(p);
            let person_of = |user: &str| self.people.get(user).cloned();
            let rows_of = |view: &str| self.shown_rows(view);
            let scope = Scope {
                schema: &schema,
                this: Some(page),
                row_ref: &row_ref,
                person_of: &person_of,
                rows_of: &rows_of,
            };
            match views::convert(notion_view, &scope) {
                Ok(view) => {
                    self.count_view_notes(&view);
                    tabs.push((folder, view));
                }
                Err(layout) => self.no_layout(&layout),
            }
        }
        (!tabs.is_empty()).then(|| views::tabs_yaml(&tabs))
    }

    /// The link target of a page or database by its Notion id, as writers write links: a page's full path, or a
    /// database's folder, also for a page that became its database's folder without a page of its own
    fn link_to(&self, page: &str) -> Option<String> {
        if let Some(path) = self.path.get(page) {
            if !self.bare_wrappers.contains(page) {
                return Some(target_for(path));
            }
        }
        let database = self.wrapper.get(page).map_or(page, String::as_str);
        let source = self
            .database_source
            .get(database)
            .map_or(database, String::as_str);
        Some(target_for(self.source_folder.get(source)?))
    }

    // MARK: - Files

    fn write_file(&mut self, path: &str, content: &str) -> Result<(), ImportError> {
        self.files.write(path, content.as_bytes())
    }

    /// The files written and what the import made
    pub fn finish(self) -> (Files, Summary) {
        (self.files, self.summary)
    }

    /// Counts for the report something that isn't as it was in Notion, in words for someone who knows Notion
    fn changed(&mut self, area: Area, what: &str) {
        *self.changes.entry((area, what.to_string())).or_default() += 1;
    }

    /// Counts for the report a view of a layout Kioku doesn't have, such as `form views`
    fn no_layout(&mut self, layout: &str) {
        self.changed(
            Area::Views,
            &format!("Views of a kind Kioku doesn't have, left out: {layout}"),
        );
    }

    /// Keeps for the report a file Notion holds that the store lacks, with `place`, the page or database it belongs to
    fn missing_file(&mut self, key: &str, place: &str, name: &str) {
        self.missing_files.push(MissingFile {
            key: key.to_string(),
            place: place.to_string(),
            name: name.to_string(),
        });
    }

    /// Counts in the report what a view's notes say isn't as it was, most of which a comment above the view names too
    fn count_view_notes(&mut self, view: &views::View) {
        for note in &view.notes {
            self.changed(Area::Views, note.kind);
        }
    }

    /// Counts in the report what a database's properties, title column and descriptions became, `objects` being its
    /// data source and its container
    fn count_database_changes(&mut self, schema: &Schema, objects: [&Value; 2]) {
        for prop in &schema.props {
            let notion = prop.def["type"].as_str().unwrap_or_default();
            let what = match notion {
                "title" if !prop.source.eq_ignore_ascii_case("name") => {
                    Some("Title columns with a name of their own, now called Name")
                }
                "people" => Some("People properties, now a multi-select of their names"),
                "created_by" | "last_edited_by" => {
                    Some("Created by and Last edited by properties, now text")
                }
                "unique_id" => Some("ID properties, now text"),
                "place" => Some("Place properties, now text"),
                _ => None,
            };
            if let Some(what) = what {
                self.changed(Area::Databases, what);
            }
            if notion != "title" && prop.name != prop.source {
                let what =
                    "Properties called Name or Title beside the title, with (Notion) after it";
                self.changed(Area::Databases, what);
            }
            if prop.def["description"]
                .as_str()
                .is_some_and(|d| !d.is_empty())
            {
                self.changed(Area::Databases, "Descriptions of properties, left out");
            }
            for option in prop.def[notion]["options"].as_array().into_iter().flatten() {
                if option["description"]
                    .as_str()
                    .is_some_and(|d| !d.is_empty())
                {
                    self.changed(Area::Databases, "Descriptions of options, left out");
                }
            }
        }
        if objects
            .iter()
            .any(|o| !blocks::plain(&o["description"]).is_empty())
        {
            self.changed(Area::Databases, "Descriptions of databases, left out");
        }
    }

    // MARK: - Report

    /// The report page: counts, what was left out and what the integration couldn't read
    pub fn report(&mut self, missing: &BTreeMap<String, Missing>) -> Result<String, ImportError> {
        // A replay can lack answers the recording never asked for, such as pages after `--max-pages`
        let (not_recorded, not_shared): (Vec<_>, Vec<_>) = missing
            .iter()
            .partition(|(_, m)| matches!(m.error, ApiError::NotRecorded(_)));
        // A synced block's copies name the same file
        let mut seen = HashSet::new();
        let mut missing_files: Vec<&MissingFile> = self
            .missing_files
            .iter()
            .filter(|f| seen.insert(&f.key))
            .collect();
        missing_files.sort_by(|a, b| (&a.place, &a.name).cmp(&(&b.place, &b.name)));
        let name = self.names.claim_page("", REPORT_TITLE);
        let mut out = String::new();
        let date = chrono::Local::now().format("%Y-%m-%d");
        out.push_str(&format!("Imported from Notion's API on {date}.\n\n"));
        out.push_str("| | |\n| --- | --- |\n");
        let s = &self.summary;
        let rows = [
            ("Pages", s.pages.to_string()),
            ("Databases", s.databases.to_string()),
            ("Rows", s.rows.to_string()),
            (
                "Relation links",
                format!(
                    "{} resolved, {} to pages not imported",
                    s.relation_links, s.unresolved_relation_links
                ),
            ),
            (
                "Links to pages and databases",
                format!(
                    "{} resolved, {} to what wasn't imported, kept as links to Notion",
                    s.page_links, s.unresolved_page_links
                ),
            ),
            ("View blocks", s.views.to_string()),
            ("Files", s.attachments.to_string()),
            (
                "Files that couldn't be downloaded",
                missing_files.len().to_string(),
            ),
            (
                "Pages and databases the integration couldn't read",
                not_shared.len().to_string(),
            ),
        ];
        for (label, value) in rows {
            out.push_str(&format!("| {label} | {value} |\n"));
        }
        if !not_recorded.is_empty() {
            out.push_str(&format!(
                "| Answers the recording doesn't have | {} |\n",
                not_recorded.len()
            ));
        }
        if !self.changes.is_empty() {
            out.push_str("\n## Changed or left out\n");
            let mut shown = None;
            for ((area, what), count) in &self.changes {
                if shown.replace(*area) != Some(*area) {
                    out.push_str(&format!("\n### {}\n\n", area.heading()));
                }
                out.push_str(&format!("- {what}: {count}\n"));
            }
            if self.changes.keys().any(|(area, _)| *area == Area::Views) {
                out.push_str("\nA comment above a view, in its database's `database.yaml` or in its block's source, says what it had in Notion.\n");
            }
        }
        // Notion's API answers a template's name and whether it is the default, never whether it repeats
        if self
            .model
            .templates
            .keys()
            .any(|t| self.path.contains_key(t))
        {
            out.push_str("\n## Repeating templates\n\nNotion's API doesn't say which templates repeat, so none of the imported ones does. To make one repeat, open the menu next to New in its database, then the template's ⋯ › Repeat.\n");
        }
        if !self.notes.is_empty() {
            out.push_str("\n## Properties\n\n");
            for note in &self.notes {
                out.push_str(&format!("- {note}\n"));
            }
        }
        if !missing_files.is_empty() {
            out.push_str("\n## Files that couldn't be downloaded\n\nNotion still has these on its pages, and importing again into a new folder tries them again.\n\n");
            for file in missing_files.iter().take(LISTED) {
                // Recordings made before failures were kept, and replays of them, have no reason
                let why = self
                    .api
                    .store
                    .file_failure(&file.key)
                    .unwrap_or_else(|| "not downloaded".to_string());
                out.push_str(&format!("- {} in `{}`: {why}\n", file.name, file.place));
            }
            if missing_files.len() > LISTED {
                out.push_str(&format!("- and {} more\n", missing_files.len() - LISTED));
            }
        }
        if !not_shared.is_empty() {
            out.push_str("\n## Not shared with the integration\n\nShare these with the integration in Notion, then import again into a new folder.");
            if not_shared.iter().any(|(_, m)| m.what == ORIGINAL) {
                out.push_str(
                    " A synced block's original is on another page, which is the one to share.",
                );
            }
            out.push('\n');
            let mut by_kind: BTreeMap<&str, Vec<(&String, &Missing)>> = BTreeMap::new();
            for (object, missing) in &not_shared {
                by_kind
                    .entry(missing.what)
                    .or_default()
                    .push((object, missing));
            }
            for (what, list) in by_kind {
                out.push_str(&format!("\n### {what}: {}\n\n", list.len()));
                for (object, missing) in list.iter().take(LISTED) {
                    let on = missing
                        .on
                        .as_ref()
                        .and_then(|page| self.path.get(page))
                        .map(|path| format!(" in `{path}`"))
                        .unwrap_or_default();
                    out.push_str(&format!(
                        "- [{object}](https://www.notion.so/{object}){on}\n"
                    ));
                }
                if list.len() > LISTED {
                    out.push_str(&format!("- and {} more\n", list.len() - LISTED));
                }
            }
        }
        let path = format!("{name}.md");
        self.write_file(&path, &page_text(REPORT_TITLE, "", &out))?;
        self.summary.report = path.clone();
        Ok(path)
    }
}

/// Whether a run of a text property's rich text is more than the property keeps: formatted, colored, or a link to the
/// web or a mention of one or of a person, where mentions of dates and pages and links to pages stay
fn is_formatted(run: &Value) -> bool {
    let mut annotations = run["annotations"].as_object().into_iter().flatten();
    let is_styled = annotations.any(|(_, v)| *v != Value::Bool(false) && *v != "default");
    let is_kept = match run["mention"]["type"].as_str() {
        Some(mention) => matches!(mention, "date" | "page" | "database"),
        None => run["href"]
            .as_str()
            .is_none_or(|url| blocks::notion_page(url).is_some()),
    };
    is_styled || !is_kept
}

/// A ` ```kioku.view ` block of this YAML
fn view_fence(yaml: String) -> EditBlock {
    EditBlock::Node(Box::new(EditNode {
        span: None,
        kind: EditKind::FencedBlock {
            name: VIEW_BLOCK.to_string(),
            attrs: None,
            anchor: None,
            text: yaml,
            closed: true,
        },
    }))
}

/// The page's text: through `kioku-markdown`'s writer over an empty page, then its write guard
fn write_checked(edit: &EditDocument) -> Result<String, String> {
    let output = kioku_markdown::serialize(edit, "").map_err(|e| e.to_string())?;
    Ok(output.text)
}

/// A block as a paragraph of its text, for one the writer refuses
fn plain_block(block: &EditBlock) -> EditBlock {
    let text = serde_json::to_value(block)
        .map(|v| {
            let mut texts = Vec::new();
            collect_text(&v, &mut texts);
            texts.join(" ")
        })
        .unwrap_or_default();
    EditBlock::Node(Box::new(EditNode {
        span: None,
        kind: EditKind::Paragraph {
            content: vec![blocks::text_node(&text)],
            attrs: None,
            anchor: None,
        },
    }))
}

fn collect_text(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::Object(map) => {
            for (key, value) in map {
                match (key.as_str(), value) {
                    ("text" | "target" | "value", Value::String(s)) => out.push(s.clone()),
                    _ => collect_text(value, out),
                }
            }
        }
        Value::Array(items) => items.iter().for_each(|i| collect_text(i, out)),
        _ => {}
    }
}

/// People's names by user id, as rows' people properties name them
fn people(model: &Model) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let properties = model
        .pages
        .values()
        .filter_map(|page| page["properties"].as_object())
        .flat_map(|properties| properties.values());
    for property in properties {
        let users = property["people"].as_array().into_iter().flatten();
        for user in users {
            if let (Some(user), Some(name)) = (user["id"].as_str(), user["name"].as_str()) {
                out.insert(id(user), name.to_string());
            }
        }
    }
    out
}

/// The links of a row's relation property, its full list when the page object held only the first ones
fn relation_ids(model: &Model, page: &str, property: &str) -> Vec<String> {
    if let Some(full) = model
        .relations
        .get(&(page.to_string(), property.to_string()))
    {
        return full.clone();
    }
    let Some(object) = model.pages.get(page) else {
        return Vec::new();
    };
    for value in object["properties"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(_, v)| v)
    {
        if value["id"].as_str() == Some(property) {
            return value["relation"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|r| r["id"].as_str().map(id))
                .collect();
        }
    }
    Vec::new()
}

/// Notion's date or date and time as a date value: a day as is, a time in the person's time zone, which
/// `DateValue::to_json` writes to the minute
pub fn local_date(text: &str, zone: Zone) -> Option<DateValue> {
    if text.len() == 10 {
        return chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d")
            .ok()
            .map(DateValue::day);
    }
    let start = match chrono::DateTime::parse_from_rfc3339(text) {
        Ok(time) => match zone {
            Zone::Local => time.with_timezone(&chrono::Local).naive_local(),
            Zone::Fixed(offset) => time.with_timezone(&offset).naive_local(),
        },
        Err(_) => chrono::NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%.f")
            .or_else(|_| chrono::NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M"))
            .ok()?,
    };
    Some(DateValue {
        start,
        end: None,
        has_time: true,
    })
}

/// `name` with the extension its bytes call for when it has none an image or document would
fn with_extension(name: &str, bytes: &[u8]) -> String {
    let sniffed = if bytes.starts_with(b"\x89PNG") {
        Some("png")
    } else if bytes.starts_with(&[0xff, 0xd8]) {
        Some("jpg")
    } else if bytes.starts_with(b"GIF8") {
        Some("gif")
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else if bytes.starts_with(b"%PDF") {
        Some("pdf")
    } else {
        let head = String::from_utf8_lossy(&bytes[..bytes.len().min(256)]).to_lowercase();
        (head.contains("<svg")).then_some("svg")
    };
    let has_extension = name.rsplit_once('.').is_some_and(|(stem, ext)| {
        !stem.is_empty()
            && (1..=5).contains(&ext.len())
            && ext.chars().all(|c| c.is_ascii_alphanumeric())
    });
    match sniffed {
        Some(ext) if !has_extension => format!("{name}.{ext}"),
        _ => name.to_string(),
    }
}

/// The conversion's view of the import while it writes one page
struct PageCx<'b, 'a> {
    build: &'b mut Build<'a>,
    page: String,
    path: String,
    is_template: bool,
    wrapped: Option<String>,
    /// Whether the page's title or a text property is being written, which holds no link to Notion
    is_line: bool,
}

impl Cx for PageCx<'_, '_> {
    fn children(&mut self, block: &str) -> Vec<Value> {
        self.build.children_of(block)
    }

    fn page_link(&mut self, page: &str) -> Option<String> {
        let link = self.build.link_to(page);
        if link.is_some() {
            self.build.summary.page_links += 1;
        }
        link
    }

    fn database_title(&self, database: &str) -> Option<String> {
        Some(self.build.database_title(database)).filter(|title| !title.is_empty())
    }

    fn file(&mut self, key: &str, _url: &str, name: &str) -> Option<String> {
        if !self.build.api.store.has_file(key) {
            self.build.missing_file(key, &self.path.clone(), name);
            return None;
        }
        let target = self.build.copy_into(key, name, &self.path.clone())?;
        Some(relative_url(parent(&self.path), &target))
    }

    fn database_block(&mut self, database: &str) -> Option<EditBlock> {
        if self.wrapped.as_deref() == Some(database) {
            return None;
        }
        self.build.database_view(database, &self.page.clone())
    }

    fn subpage_block(&mut self, page: &str) -> Option<EditBlock> {
        if !self.build.bare_wrappers.contains(page) {
            return None;
        }
        let database = self.build.wrapper.get(page)?.clone();
        self.build.database_view(&database, &self.page.clone())
    }

    fn date(&self, text: &str) -> Option<DateValue> {
        local_date(text, self.build.zone)
    }

    fn is_template(&self) -> bool {
        self.is_template
    }

    fn left_out(&mut self, what: &str) {
        self.build.changed(Area::Pages, what);
    }

    fn page_icon(&self, page: &str) -> Option<String> {
        let model = self.build.model;
        let object = model
            .pages
            .get(page)
            .or_else(|| model.databases.get(page))?;
        object["icon"]["emoji"].as_str().map(str::to_string)
    }

    fn link_kept(&mut self) {
        match self.is_line {
            true => self.left_out(
                "Mentions in titles and text properties of pages that weren't imported, now text",
            ),
            false => self.build.summary.unresolved_page_links += 1,
        }
    }

    fn page(&self) -> Option<String> {
        Some(self.page.clone())
    }

    fn synced(&mut self, block: &str, original: Option<&str>) -> SyncedAs {
        self.build.synced_as(block, original)
    }
}
