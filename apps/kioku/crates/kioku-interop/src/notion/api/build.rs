//! What was read from Notion, written as a workspace's files in the staging folder.
//!
//! - **Layout.** A page is `name.md`, named by its title's slug, its subpages, databases and files in `name/` beside
//!   it. A database is a folder with `database.yaml` and a row per page. A page whose only child is a database
//!   becomes that database's folder, with its own text as `name.md` beside it. A database with several data sources is a folder holding a
//!   database for each. Templates go to the database's `_templates/`, with their subpages and databases beside them.
//!   A page's subpages and databases keep the order of its content, Notion's sidebar order, as its `order:` where
//!   that isn't their order by title.
//! - **Pages** are written through `kioku-markdown`'s writer and checked by its write guard, from the edit tree
//!   `blocks.rs` makes.
//! - **Linked views** of a database, in the page that had them, are ` ```kioku-view ` blocks with the view's
//!   layout, filters, sorts, grouping and shown properties.

use super::blocks::{self, Cx};
use super::client::ApiError;
use super::fetch::{file_key, file_url, id, Missing, Model, ORIGINAL};
use super::period_titles;
use super::schema::{self, Kind, Schema, Stored};
use super::store::{Api, Request};
use super::views::{self, Scope};
use super::{Period, Rules};
use crate::notion::values::{yaml_date, DateValue};
use crate::stage::{
    database_head, page_text, relative_path, relative_url, title_line, write_manifest, Files,
    Names, Progress, Summary, REPORT_TITLE,
};
use crate::{ImportError, Phase};
use kioku_format::database::{self, PropertyType};
use kioku_format::frontmatter::{CREATED_KEY, LOCKED_KEY};
use kioku_format::layout::DATABASE_FILE;
use kioku_format::links::target_for;
use kioku_format::names::{self, fold, join, parent};
use kioku_format::order;
use kioku_format::versions::Family;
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
    left_out: BTreeMap<String, usize>,
    notes: Vec<String>,
    /// The @Today templates the import set to repeat, for the report
    repeats: Vec<String>,
    /// Each data source's @Today template that repeats, see `today_repeat`
    repeat_of: HashMap<String, TodayRepeat>,
    /// The names of each page's subpages and databases in Notion's order, for its `order:`, see `place_children`
    orders: HashMap<String, Vec<String>>,
    /// Where each page's subpages and databases are in its content, by page, see `content_order`
    content: RefCell<HashMap<String, HashMap<String, usize>>>,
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
            left_out: BTreeMap::new(),
            notes: Vec::new(),
            repeats: Vec::new(),
            repeat_of: HashMap::new(),
            orders: HashMap::new(),
            content: RefCell::new(HashMap::new()),
        }
    }

    pub fn run(&mut self, progress: &dyn Fn(Progress)) -> Result<(), ImportError> {
        self.classify();
        self.layout();
        self.read_schemas();
        self.write_databases()?;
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

    // MARK: - Layout

    fn title(object: &Value) -> String {
        if let Some(title) = object["title"].as_array() {
            return blocks::plain(&Value::Array(title.clone()))
                .trim()
                .to_string();
        }
        for property in object["properties"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(_, p)| p)
        {
            if property["type"] == "title" {
                return blocks::plain(&property["title"]).trim().to_string();
            }
        }
        String::new()
    }

    /// A page's title: its text, or a day for a page titled with only a mention of it
    fn page_title(&self, page: &Value) -> String {
        for property in page["properties"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(_, p)| p)
        {
            if property["type"] != "title" {
                continue;
            }
            let parts: Vec<&Value> = property["title"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|r| {
                    !r["plain_text"]
                        .as_str()
                        .unwrap_or_default()
                        .trim()
                        .is_empty()
                })
                .collect();
            if let [only] = parts.as_slice() {
                let date = &only["mention"]["date"];
                if date["end"].is_null() {
                    if let Some(day) = date["start"].as_str().filter(|d| d.len() == 10) {
                        return day.to_string();
                    }
                }
            }
        }
        Self::title(page)
    }

    /// A database's title, without the " (DB)" some end theirs with
    fn database_title(title: &str) -> String {
        let title = title.trim();
        let title = title
            .strip_suffix(" (DB)")
            .filter(|t| !t.trim().is_empty())
            .unwrap_or(title);
        title.to_string()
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
                if is_full_page && !is_row_or_template {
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
                    Child::Database(d) => (Self::title(&self.model.databases[d]), d.clone()),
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
                    let title = self.page_title(&self.model.pages[&page]);
                    let name = self.names.claim_page(folder, &title);
                    let path = join(folder, &name);
                    order.push(name.clone());
                    titles.push(title.clone());
                    self.place(&page, &path, &title);
                    match self.wrapper.get(&page).cloned() {
                        Some(database) => self.place_database(children, &database, &path, &title),
                        None => self.place_children(children, &Place::Page(page), &path),
                    }
                }
                Child::Database(database) => {
                    let title =
                        Self::database_title(&Self::title(&self.model.databases[&database]));
                    let name = self.names.claim_folder(folder, &title);
                    order.push(name.clone());
                    titles.push(title.clone());
                    self.place_database(children, &database, &join(folder, &name), &title);
                }
                Child::Source(source) => {
                    let title =
                        Self::database_title(&Self::title(&self.model.data_sources[&source]));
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
                let title = Self::database_title(&Self::title(&self.model.data_sources[source]));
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
            let title = self.page_title(&self.model.pages[&row]);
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
        // Every repeat first, since a template links to the pages of other databases' repeats
        for source in &sources {
            if let Some(repeat) = self.today_repeat(source) {
                self.repeat_of.insert(source.clone(), repeat);
            }
        }
        // From the @Today repeats, then from the repeats those set, and so on, each round in the databases' order,
        // so what repeats doesn't depend on the order databases are read in. A linked repeat's period is longer
        // than its source's, so this ends.
        let mut round: Vec<String> = sources
            .iter()
            .filter(|s| self.repeat_of.contains_key(*s))
            .cloned()
            .collect();
        while !round.is_empty() {
            let before: HashSet<String> = self.repeat_of.keys().cloned().collect();
            for source in &round {
                self.linked_repeats(source);
            }
            round = sources
                .iter()
                .filter(|s| self.repeat_of.contains_key(*s) && !before.contains(*s))
                .cloned()
                .collect();
        }
        for source in &sources {
            self.name_like_rows(source);
        }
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
        let mut out = database_head(&self.source_title[source]);
        // The database's icon and cover, else its data source's, else those of the page it took the place of
        let wrapper = self
            .wrapper
            .iter()
            .find(|(_, d)| **d == database)
            .and_then(|(page, _)| model.pages.get(page));
        for slot in ["icon", "cover"] {
            let owner = [Some(&database_object), Some(object), wrapper]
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
            let scope = Scope {
                schema: &schema,
                this: None,
                row_ref: &row_ref,
                person_of: &person_of,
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
                Err(what) => self.left_out_add(&format!("Views Kioku has no layout for: {what}")),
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
        let repeat = self.repeat_of.get(source).cloned();
        let text = |value: &str| Yaml::String(value.to_string());
        let mut templates = Hash::new();
        if let Some(default) = default {
            templates.insert(text("default"), text(&default));
        }
        if let Some(repeat) = repeat {
            let mut item = Hash::new();
            item.insert(text("template"), text(&repeat.name));
            item.insert(text("every"), text(repeat.every));
            if let Some(title) = &repeat.title {
                item.insert(text("title"), text(title));
            }
            templates.insert(text("repeat"), Yaml::Array(vec![Yaml::Hash(item)]));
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

    /// Repeats for the databases a repeating one relates to whose name says a longer period, such as the weekly
    /// reviews a daily links to and the monthly reviews a week links to, so each page can link to its longer
    /// period's. Their template is the default one, or the only one, whatever its title. In Notion an automation or
    /// the person makes these pages.
    fn linked_repeats(&mut self, source: &str) {
        let Some(repeat) = self.repeat_of.get(source).cloned() else {
            return;
        };
        for prop in self.schemas[source].props.clone() {
            let Kind::Relation { target, .. } = &prop.kind else {
                continue;
            };
            if target == source || self.repeat_of.contains_key(target) {
                continue;
            }
            let Some(folder) = self.source_folder.get(target).cloned() else {
                continue;
            };
            let database = &self.source_title[target];
            let every = period_named(database).filter(|every| length(every) > length(repeat.every));
            let has_date = self.schemas.get(target).is_some_and(|schema| {
                schema
                    .props
                    .iter()
                    .any(|p| p.kind == Kind::Value(PropertyType::Date))
            });
            let listed = self
                .model
                .templates_of
                .get(target)
                .cloned()
                .unwrap_or_default();
            let template = match listed.as_slice() {
                [(only, _)] => Some(only.clone()),
                many => many.iter().find(|(_, d)| *d).map(|(t, _)| t.clone()),
            };
            let (Some(every), Some(template), true) = (every, template, has_date) else {
                continue;
            };
            let Some(path) = self.path.get(&template) else {
                continue;
            };
            let name = names::name_of(path).to_string();
            let label = self.titles[&template].clone();
            let from = &self.source_folder[source];
            self.repeats.push(format!(
                "`{folder}`: {label} every {every}, for the pages of `{from}` to link to"
            ));
            let linked = TodayRepeat {
                template,
                name,
                label,
                every,
                title: None,
            };
            self.repeat_of.insert(target.clone(), linked);
        }
    }

    /// The repeat's `title:` that names new pages like the database's rows, when most of the latest share a shape
    /// other than Kioku's own names, see `period_titles`
    fn name_like_rows(&mut self, source: &str) {
        let Some(repeat) = self.repeat_of.get(source) else {
            return;
        };
        let every = Period::parse(repeat.every).unwrap_or(Period::Day);
        let rules = self.rules;
        let Some(date) = self.schemas[source]
            .props
            .iter()
            .find(|p| p.kind == Kind::Value(PropertyType::Date))
            .map(|p| p.source.clone())
        else {
            return;
        };
        let day = |value: &Value| {
            let text = value.as_str()?.get(..10)?;
            chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d").ok()
        };
        let rows: Vec<period_titles::Row> = self
            .model
            .rows
            .get(source)
            .into_iter()
            .flatten()
            .filter_map(|row| {
                let value = &self.model.pages.get(row)?["properties"][&date]["date"];
                let start = day(&value["start"])?;
                Some(period_titles::Row {
                    title: self.titles.get(row)?.clone(),
                    start,
                    end: day(&value["end"]).unwrap_or(start),
                })
            })
            .collect();
        if rows.is_empty() {
            return;
        }
        let folder = self.source_folder[source].clone();
        match period_titles::pattern(&rows, every, rules) {
            Some(title) => {
                self.repeats.push(format!(
                    "`{folder}`: new pages are named like its rows, `{title}`"
                ));
                if let Some(repeat) = self.repeat_of.get_mut(source) {
                    repeat.title = Some(title);
                }
            }
            None if every != Period::Day => {
                let latest = rows.iter().map(|row| row.start).max().unwrap_or_default();
                let example = rules.period_title(None, every, latest, latest);
                self.repeats.push(format!(
                    "`{folder}`: its rows' titles share no one shape, so new pages are named by the period, such as {example}"
                ));
            }
            None => {}
        }
    }

    /// The template that makes the database's daily, weekly or other period's page, and its period. Notion's API
    /// doesn't say when templates repeat, so it is read from the setup most daily pages have: the default template,
    /// or the only one, titled @Today, in a database with a date property, whose name says the period. Names that
    /// say none get no repeat; New still names their pages by the day, see `templates::create_from_template`.
    fn today_repeat(&mut self, source: &str) -> Option<TodayRepeat> {
        let listed = self.model.templates_of.get(source)?;
        let today = match listed.as_slice() {
            [(only, _)] => Some(only),
            many => many.iter().find(|(_, d)| *d).map(|(t, _)| t),
        }
        .filter(|t| self.model.pages.get(*t).is_some_and(is_titled_today))?
        .clone();
        let path = self.path.get(&today)?;
        let name = names::name_of(path).to_string();
        let label = self.titles.get(&today)?.clone();
        let folder = self.source_folder.get(source)?.clone();
        let has_date = self
            .schemas
            .get(source)?
            .props
            .iter()
            .any(|p| p.kind == Kind::Value(PropertyType::Date));
        let database = self.source_title.get(source)?;
        let every = period_named(database).or_else(|| period_named(&label));
        let Some(every) = every.filter(|_| has_date) else {
            self.left_out_add("Templates titled @Today that don't repeat, since their database has no date property or its name says no period: New names their pages by the day");
            return None;
        };
        self.repeats
            .push(format!("`{folder}`: {label} every {every}"));
        Some(TodayRepeat {
            template: today,
            name,
            label,
            every,
            title: None,
        })
    }

    /// The relations of a repeating @Today template preset to the page of the same or a longer period, by their
    /// names: each relation to another database that repeats by such a period, such as a daily's tracking row or its
    /// week, which Notion links by an automation or by hand, and each relation the template presets with a fixed
    /// link to a database whose name says such a period, such as a weekly template's month, which would link every
    /// new page to the month the template was made in. The preset is the period's page, `"[[{{week:title}}]]"`.
    fn period_presets(&mut self, template: &str, source: &str) -> HashMap<String, &'static str> {
        let mut out = HashMap::new();
        let Some(repeat) = self.repeat_of.get(source).cloned() else {
            return out;
        };
        if repeat.template != template {
            return out;
        }
        for prop in self.schemas[source].props.clone() {
            let Kind::Relation { target, .. } = &prop.kind else {
                continue;
            };
            if target == source {
                continue;
            }
            let is_preset = !relation_ids(self.model, template, &prop.id).is_empty();
            let every = match self.repeat_of.get(target) {
                Some(other) => Some(other.every),
                None if is_preset => self.source_title.get(target).and_then(|t| period_named(t)),
                None => None,
            };
            let Some(every) = every.filter(|every| length(every) >= length(repeat.every)) else {
                continue;
            };
            out.insert(prop.name.clone(), every);
            let folder = &self.source_folder[source];
            self.repeats.push(format!(
                "`{folder}`: {} links each page to the {every}'s page in `{}` through {}",
                repeat.label, self.source_folder[target], prop.name
            ));
        }
        out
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

        let mut frontmatter = title_line(&self.titles[page]);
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
        // When the page was made in Notion, which the page's Info shows over the import's version. A template
        // has none, since a page made from it would take it, and neither has a row of a database with a property
        // of that name.
        let created = object["created_time"]
            .as_str()
            .and_then(|t| local_date(t, self.zone))
            .map(|created| yaml_date(&created));
        let is_taken = row_source.as_ref().is_some_and(|source| {
            self.schemas[source]
                .props
                .iter()
                .any(|p| p.name.eq_ignore_ascii_case(CREATED_KEY))
        });
        if let Some(created) = created.filter(|_| !is_template && !is_taken) {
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
            let periods = self.period_presets(page, &source);
            let presets = self.properties(page, &source, &path, &periods)?;
            frontmatter.push_str(&presets);
        }

        let list = self.children_of(page);
        let mut cx = PageCx {
            build: self,
            page: page.to_string(),
            path: path.clone(),
            is_template,
            wrapped: wrapped.clone(),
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
                    self.left_out_add("Blocks the writer couldn't write, kept as plain text");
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

    /// The page's properties as frontmatter lines, a template's as presets. `periods` names the relations preset to
    /// a period's page, see `period_presets`.
    fn properties(
        &mut self,
        page: &str,
        source: &str,
        path: &str,
        periods: &HashMap<String, &'static str>,
    ) -> Result<String, ImportError> {
        let model = self.model;
        let object = &model.pages[page];
        let schema = self.schemas[source].clone();
        let mut out = String::new();
        let zone = self.zone;
        let date = move |text: &str| local_date(text, zone);
        let is_template = model.templates.contains_key(page);
        for prop in &schema.props {
            let key = yaml::string_scalar(&prop.name, false);
            if let Some(every) = periods.get(&prop.name) {
                out.push_str(&format!("{key}:\n  - \"[[{{{{{every}:title}}}}]]\"\n"));
                continue;
            }
            let value = &object["properties"][&prop.source];
            // A template presets what a new row starts with, never what Notion computed for the template itself
            let is_preset =
                !matches!(prop.kind, Kind::Stored(..)) && value["checkbox"] != Value::Bool(false);
            if value.is_null() || (is_template && !is_preset) {
                continue;
            }
            match schema::value(prop, value, page, &date) {
                Stored::Yaml(yaml) => out.push_str(&format!("{key}: {yaml}\n")),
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
                        .filter_map(|(key, url, name)| {
                            if self.api.store.has_file(key) {
                                let target = self.copy_into(key, name, path)?;
                                Some(relative_path(parent(path), &target))
                            } else {
                                Some(url.clone())
                            }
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
            self.left_out_add("Icons and covers that couldn't be downloaded");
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
                self.left_out_add("Linked views of databases the integration can't read");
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
        let what = if views_of.len() == 1 {
            "Linked views"
        } else {
            "Linked views' tabs"
        };
        let mut tabs = Vec::new();
        for notion_view in views_of {
            let folder = notion_view["data_source_id"]
                .as_str()
                .map(id)
                .and_then(|s| Some((s.clone(), self.source_folder.get(&s)?.clone())));
            let Some((source, folder)) = folder else {
                self.left_out_add(&format!("{what} of databases the integration can't read"));
                continue;
            };
            let Some(schema) = self.schemas.get(&source).cloned() else {
                continue;
            };
            let row_ref = |p: &str| self.row_ref(p);
            let person_of = |user: &str| self.people.get(user).cloned();
            let scope = Scope {
                schema: &schema,
                this: Some(page),
                row_ref: &row_ref,
                person_of: &person_of,
            };
            match views::convert(notion_view, &scope) {
                Ok(view) => {
                    self.count_view_notes(&view);
                    tabs.push((folder, view));
                }
                Err(layout) => {
                    self.left_out_add(&format!("{what} Kioku has no layout for: {layout}"))
                }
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

    fn left_out_add(&mut self, what: &str) {
        *self.left_out.entry(what.to_string()).or_default() += 1;
    }

    /// Counts in the report what a view's notes say Kioku can't, such as a filter's condition, which the comment above
    /// the view names
    fn count_view_notes(&mut self, view: &views::View) {
        for _ in &view.notes {
            self.left_out_add(
                "Views' filters, sorts and groupings Kioku can't say, each named in a comment above its view",
            );
        }
    }

    // MARK: - Report

    /// The report page: counts, what was left out and what the integration couldn't read
    pub fn report(
        &mut self,
        missing: &BTreeMap<String, Missing>,
        failed_files: usize,
    ) -> Result<String, ImportError> {
        // A replay can lack answers the recording never asked for, such as pages after `--max-pages`
        let (not_recorded, not_shared): (Vec<_>, Vec<_>) = missing
            .iter()
            .partition(|(_, m)| matches!(m.error, ApiError::NotRecorded(_)));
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
            ("Embedded views", s.views.to_string()),
            ("Files", s.attachments.to_string()),
            (
                "Files that couldn't be downloaded",
                failed_files.to_string(),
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
        if !self.left_out.is_empty() {
            out.push_str("\n## Left out or changed\n\n");
            for (what, count) in &self.left_out {
                out.push_str(&format!("- {what}: {count}\n"));
            }
        }
        if !self.repeats.is_empty() {
            out.push_str("\n## Repeating templates\n\nNotion's API doesn't say when templates repeat. These are templates titled @Today, the default or only one of a database with a date property, whose name says the period, so Kioku makes their page each day or period. A database a repeating one relates to whose name says a longer period, such as the weekly reviews a daily links to and the monthly reviews a week links to, repeats too, from its default or only template. Each page then links to the other's page of the same or the longer period, as an automation in Notion would, also where the template linked a fixed one, such as the month it was made in, and new pages are named like most of the database's latest rows where they share a shape, such as 23.11 - 29.11. Change or remove `repeat:` in the database's `database.yaml`, or use the template's ⋯ › Repeat next to New.\n\n");
            for repeat in &self.repeats {
                out.push_str(&format!("- {repeat}\n"));
            }
        }
        if !self.notes.is_empty() {
            out.push_str("\n## Properties\n\n");
            for note in &self.notes {
                out.push_str(&format!("- {note}\n"));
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
                for (object, missing) in list.iter().take(30) {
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
                if list.len() > 30 {
                    out.push_str(&format!("- and {} more\n", list.len() - 30));
                }
            }
        }
        let path = format!("{name}.md");
        self.write_file(&path, &page_text(REPORT_TITLE, "", &out))?;
        self.summary.report = path.clone();
        Ok(path)
    }
}

/// The page's text: through `kioku-markdown`'s writer over an empty page, then its write guard
/// A ` ```kioku-view ` block of this YAML
fn view_fence(yaml: String) -> EditBlock {
    EditBlock::Node(Box::new(EditNode {
        span: None,
        kind: EditKind::FencedBlock {
            name: "view".to_string(),
            version: Some(Family::View.current()),
            attrs: None,
            anchor: None,
            text: yaml,
            closed: true,
        },
    }))
}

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

/// Whether a template's title is only @Today, which Notion fills in with the day a page is made from it
fn is_titled_today(page: &Value) -> bool {
    let title = page["properties"]
        .as_object()
        .into_iter()
        .flat_map(|properties| properties.values())
        .find(|property| property["type"] == "title");
    let parts: Vec<&Value> = title
        .and_then(|t| t["title"].as_array())
        .into_iter()
        .flatten()
        .filter(|part| {
            !part["plain_text"]
                .as_str()
                .unwrap_or_default()
                .trim()
                .is_empty()
        })
        .collect();
    match parts.as_slice() {
        [only] => only["mention"]["template_mention"]["template_mention_date"] == "today",
        _ => false,
    }
}

/// A database's @Today template that the import set to repeat
#[derive(Debug, Clone)]
struct TodayRepeat {
    /// The template's Notion id
    template: String,
    /// Its name in its database's `_templates/`
    name: String,
    /// Its title, for the report
    label: String,
    every: &'static str,
    /// `title:`, when new pages are named like the database's rows
    title: Option<String>,
}

/// How a period word ranks by length, a day shortest
fn length(every: &str) -> usize {
    ["day", "week", "month", "quarter", "year"]
        .iter()
        .position(|p| *p == every)
        .unwrap_or(0)
}

/// The period a name says, by its first word that names one: "Daily Tracking" is `day`, "Weekly Review" `week`
fn period_named(name: &str) -> Option<&'static str> {
    name.split(|c: char| !c.is_alphanumeric())
        .find_map(|word| match word.to_lowercase().as_str() {
            "daily" | "day" | "days" | "journal" | "diary" => Some("day"),
            "weekly" | "week" | "weeks" => Some("week"),
            "monthly" | "month" | "months" => Some("month"),
            "quarter" | "quarterly" | "quarters" => Some("quarter"),
            "annual" | "yearly" | "year" | "years" => Some("year"),
            _ => None,
        })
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
        let object = self.build.model.databases.get(database)?;
        Some(Build::title(object))
    }

    fn file(&mut self, key: &str, _url: &str, name: &str) -> Option<String> {
        if !self.build.api.store.has_file(key) {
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
        self.build.left_out_add(what);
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
        self.build.summary.unresolved_page_links += 1;
    }

    fn page(&self) -> Option<String> {
        Some(self.page.clone())
    }
}
