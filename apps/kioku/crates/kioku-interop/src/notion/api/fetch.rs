//! Reading a workspace from Notion: everything shared with the integration, or everything under one page, walked
//! by a few threads. Every answer goes into the store, so the walk is also the recorder, and a resumed walk replays
//! what it has and asks only for the rest. What it keeps in memory is small: page and database objects, schemas
//! and views. Blocks stay in the store until the build reads them page by page.

use super::client::ApiError;
use super::store::{Api, FileRef, Request};
use super::views;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};

/// Notion's ids without dashes, lowercase, as one key whichever way an answer writes them
pub fn id(text: &str) -> String {
    text.chars()
        .filter(|c| *c != '-')
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

/// The query of a data source answers at most this many rows, so a bigger one is read in several queries
const QUERY_LIMIT: usize = 10_000;

#[derive(Debug, Default)]
pub struct Model {
    /// Page objects by id, rows and templates included
    pub pages: HashMap<String, Value>,
    /// Templates by id, with the data source they belong to
    pub templates: HashMap<String, String>,
    /// Templates of each data source in Notion's order: id and whether it is the default
    pub templates_of: HashMap<String, Vec<(String, bool)>>,
    pub databases: HashMap<String, Value>,
    pub data_sources: HashMap<String, Value>,
    /// Each database's views in Notion's order
    pub views: HashMap<String, Vec<Value>>,
    /// The rows each view shows, by view id, in the order Notion shows them, see `view_rows`
    pub view_rows: HashMap<String, Vec<String>>,
    /// Each data source's rows in the order Notion made them
    pub rows: HashMap<String, Vec<String>>,
    /// Relation values longer than a page object holds, by page and property id
    pub relations: HashMap<(String, String), Vec<String>>,
    /// The page each block holding blocks is on, for pages and databases inside columns, toggles and the like
    pub block_page: HashMap<String, String>,
    /// What couldn't be read, by id
    pub missing: BTreeMap<String, Missing>,
    /// The page each subpage and database was found in as a block, for the report on what couldn't be read
    found_in: HashMap<String, String>,
    /// Data sources with more rows than one query answers, read in several
    pub big_queries: usize,
}

/// What a synced block's original that couldn't be read is called in the report
pub const ORIGINAL: &str = "Synced block's original";

/// Something the walk couldn't read
#[derive(Debug, Clone)]
pub struct Missing {
    /// What it is, such as `Page` or `Synced block's original`
    pub what: &'static str,
    /// The page it is on, when the walk found it inside one
    pub on: Option<String>,
    pub error: ApiError,
}

/// What an import reads
#[derive(Debug, Clone)]
pub enum Start {
    /// Everything shared with the integration, from Notion's search
    Shared,
    /// A page or database and everything under it
    Root(String),
}

/// Whether a block is part of a synced block
#[derive(Debug, Clone, PartialEq)]
enum Synced {
    No,
    /// A copy of the original block, read instead when Notion won't list the copy's content
    CopyOf(String),
    Original,
}

#[derive(Debug, Clone)]
enum Task {
    /// A page by id, or by its object when a list already answered it
    Page(String, Option<Value>),
    Blocks {
        block: String,
        page: String,
        synced: Synced,
    },
    Database(String),
    DataSource(String),
    Template {
        id: String,
        data_source: String,
    },
}

pub struct Progress {
    pub found: AtomicUsize,
    pub walked: AtomicUsize,
    /// Page, template and block tasks under way
    pub reading_pages: AtomicUsize,
    /// Database and data source tasks under way: views, rows and linked databases
    pub reading_views: AtomicUsize,
}

struct Queue {
    state: Mutex<(VecDeque<Task>, usize)>,
    ready: Condvar,
}

impl Queue {
    fn push(&self, task: Task) {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        state.0.push_back(task);
        self.ready.notify_one();
    }

    /// The next task, waiting while others may still add some; `None` once all are done
    fn next(&self, failed: &Mutex<Option<ApiError>>) -> Option<Task> {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            if failed.lock().map(|f| f.is_some()).unwrap_or(true) {
                return None;
            }
            if let Some(task) = state.0.pop_front() {
                state.1 += 1;
                return Some(task);
            }
            if state.1 == 0 {
                return None;
            }
            state = self.ready.wait(state).unwrap_or_else(|e| e.into_inner());
        }
    }

    fn done(&self) {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        state.1 -= 1;
        self.ready.notify_all();
    }
}

pub struct Walk<'a> {
    api: &'a Api,
    model: Mutex<Model>,
    queue: Queue,
    seen: Mutex<HashSet<String>>,
    failed: Mutex<Option<ApiError>>,
    max_pages: Option<usize>,
    pub progress: Progress,
}

impl<'a> Walk<'a> {
    pub fn new(api: &'a Api, max_pages: Option<usize>) -> Walk<'a> {
        Walk {
            api,
            model: Mutex::new(Model::default()),
            queue: Queue {
                state: Mutex::new((VecDeque::new(), 0)),
                ready: Condvar::new(),
            },
            seen: Mutex::new(HashSet::new()),
            failed: Mutex::new(None),
            max_pages,
            progress: Progress {
                found: AtomicUsize::new(0),
                walked: AtomicUsize::new(0),
                reading_pages: AtomicUsize::new(0),
                reading_views: AtomicUsize::new(0),
            },
        }
    }

    /// Walks from `start` with `threads` threads, calling `tick` after each task and every half second while one
    /// runs long, such as a data source of thousands of rows, and returns what it read
    pub fn run(
        self,
        start: &Start,
        threads: usize,
        tick: &(dyn Fn(&Progress) + Sync),
    ) -> Result<Model, ApiError> {
        self.seed(start)?;
        let is_done = AtomicBool::new(false);
        std::thread::scope(|scope| {
            let workers: Vec<_> = (0..threads.max(1))
                .map(|_| {
                    scope.spawn(|| {
                        while let Some(task) = self.queue.next(&self.failed) {
                            let running = match task {
                                Task::Database(_) | Task::DataSource(_) => {
                                    &self.progress.reading_views
                                }
                                _ => &self.progress.reading_pages,
                            };
                            running.fetch_add(1, Ordering::Relaxed);
                            let result = self.run_task(task);
                            running.fetch_sub(1, Ordering::Relaxed);
                            if let Err(error) = result {
                                let mut failed =
                                    self.failed.lock().unwrap_or_else(|e| e.into_inner());
                                failed.get_or_insert(error);
                                self.queue.ready.notify_all();
                            }
                            self.queue.done();
                            tick(&self.progress);
                        }
                    })
                })
                .collect();
            scope.spawn(|| {
                while !is_done.load(Ordering::Relaxed) {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    tick(&self.progress);
                }
            });
            for worker in workers {
                let _ = worker.join();
            }
            is_done.store(true, Ordering::Relaxed);
        });
        if let Some(error) = self.failed.into_inner().unwrap_or_else(|e| e.into_inner()) {
            return Err(error);
        }
        Ok(self.model.into_inner().unwrap_or_else(|e| e.into_inner()))
    }

    fn seed(&self, start: &Start) -> Result<(), ApiError> {
        match start {
            Start::Root(root) => {
                let root = id(root);
                match self
                    .api
                    .call_with(&Request::get(format!("/v1/pages/{root}")), &page_files)
                {
                    Ok(page) => self.add_page(&root, Some(page)),
                    Err(error) if error.is_missing() => self.add(Task::Database(root)),
                    Err(error) => return Err(error),
                }
            }
            Start::Shared => {
                let results = self.api.list(
                    Request::post("/v1/search", json!({})),
                    "results",
                    &list_files,
                )?;
                for result in results {
                    let Some(object_id) = result["id"].as_str().map(id) else {
                        continue;
                    };
                    match result["object"].as_str() {
                        Some("page") => self.add_page(&object_id, Some(result)),
                        Some("data_source") => {
                            if let Some(database) = result["parent"]["database_id"].as_str() {
                                self.add(Task::Database(id(database)));
                            }
                            self.add(Task::DataSource(object_id));
                        }
                        Some("database") => self.add(Task::Database(object_id)),
                        _ => {}
                    }
                }
            }
        }
        Ok(())
    }

    fn add(&self, task: Task) {
        let key = match &task {
            Task::Page(page, _) => format!("page {page}"),
            Task::Blocks { block, .. } => format!("blocks {block}"),
            Task::Database(database) => format!("database {database}"),
            Task::DataSource(source) => format!("data source {source}"),
            Task::Template { id, .. } => format!("page {id}"),
        };
        if !self
            .seen
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(key)
        {
            return;
        }
        if matches!(task, Task::Page(..) | Task::Template { .. }) {
            let found = self.progress.found.fetch_add(1, Ordering::Relaxed);
            if self.max_pages.is_some_and(|max| found >= max) {
                return;
            }
        }
        self.queue.push(task);
    }

    fn add_page(&self, page: &str, object: Option<Value>) {
        self.add(Task::Page(page.to_string(), object));
    }

    /// Records that `id` couldn't be read, or passes on an error that ends the walk
    fn missing(
        &self,
        what: &'static str,
        object: &str,
        on: Option<&str>,
        error: ApiError,
    ) -> Result<(), ApiError> {
        if !error.is_missing() {
            return Err(error);
        }
        let mut model = self.model.lock().unwrap_or_else(|e| e.into_inner());
        let on = on
            .map(str::to_string)
            .or_else(|| model.found_in.get(object).cloned());
        let missing = Missing { what, on, error };
        model.missing.insert(object.to_string(), missing);
        Ok(())
    }

    fn run_task(&self, task: Task) -> Result<(), ApiError> {
        match task {
            Task::Page(page, object) => self.page(&page, object, None),
            Task::Template { id, data_source } => self.page(&id, None, Some(data_source)),
            Task::Blocks {
                block,
                page,
                synced,
            } => self.blocks(&block, &page, synced),
            Task::Database(database) => self.database(&database),
            Task::DataSource(source) => self.data_source(&source),
        }
    }

    fn page(
        &self,
        page: &str,
        object: Option<Value>,
        template_of: Option<String>,
    ) -> Result<(), ApiError> {
        let object = match object {
            Some(object) => object,
            None => match self
                .api
                .call_with(&Request::get(format!("/v1/pages/{page}")), &page_files)
            {
                Ok(object) => object,
                Err(error) => return self.missing("Page", page, None, error),
            },
        };
        if object["in_trash"].as_bool() == Some(true) || object["archived"].as_bool() == Some(true)
        {
            return Ok(());
        }
        // Search can find a row without its data source, which then holds the row's properties and views
        if let Some(source) = object["parent"]["data_source_id"].as_str() {
            self.add(Task::DataSource(id(source)));
        }
        self.complete_relations(page, &object)?;
        {
            let mut model = self.model.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(source) = template_of {
                model.templates.insert(page.to_string(), source);
            }
            model.pages.insert(page.to_string(), object);
        }
        self.progress.walked.fetch_add(1, Ordering::Relaxed);
        self.blocks(page, page, Synced::No)
    }

    /// Relation values beyond the 25 a page object holds
    fn complete_relations(&self, page: &str, object: &Value) -> Result<(), ApiError> {
        let Some(properties) = object["properties"].as_object() else {
            return Ok(());
        };
        for property in properties.values() {
            if property["type"] != "relation" || property["has_more"].as_bool() != Some(true) {
                continue;
            }
            let Some(property_id) = property["id"].as_str() else {
                continue;
            };
            let request = Request::get(format!("/v1/pages/{page}/properties/{property_id}"));
            match self.api.list(request, "results", &|_| Vec::new()) {
                Ok(items) => {
                    let links = items
                        .iter()
                        .filter_map(|item| item["relation"]["id"].as_str().map(id))
                        .collect();
                    let mut model = self.model.lock().unwrap_or_else(|e| e.into_inner());
                    model
                        .relations
                        .insert((page.to_string(), property_id.to_string()), links);
                }
                Err(error) => self.missing("Relation", page, Some(page), error)?,
            }
        }
        Ok(())
    }

    fn blocks(&self, block: &str, page: &str, synced: Synced) -> Result<(), ApiError> {
        let request = Request::get(format!("/v1/blocks/{block}/children"));
        let children = match self.api.list(request, "results", &list_files) {
            Ok(children) => children,
            // Notion refuses a copy's content when part of its original isn't shared, and answers the original
            Err(error) if error.is_missing() => {
                let what = match synced {
                    Synced::CopyOf(original) => {
                        self.add(Task::Blocks {
                            block: original,
                            page: page.to_string(),
                            synced: Synced::Original,
                        });
                        return Ok(());
                    }
                    Synced::Original => ORIGINAL,
                    Synced::No if block == page => "Page's content",
                    Synced::No => "Block's content",
                };
                return self.missing(what, block, Some(page), error);
            }
            Err(error) => return Err(error),
        };
        for child in children {
            let Some(child_id) = child["id"].as_str().map(id) else {
                continue;
            };
            let kind = child["type"].as_str().unwrap_or_default();
            if matches!(kind, "child_page" | "child_database") {
                let mut model = self.model.lock().unwrap_or_else(|e| e.into_inner());
                model.found_in.insert(child_id.clone(), page.to_string());
            }
            match kind {
                "child_page" => self.add_page(&child_id, None),
                "child_database" => self.add(Task::Database(child_id.clone())),
                _ if child["has_children"].as_bool() == Some(true) => {
                    self.model
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .block_page
                        .insert(child_id.clone(), page.to_string());
                    let synced = match child["synced_block"]["synced_from"]["block_id"].as_str() {
                        Some(original) => Synced::CopyOf(id(original)),
                        None => Synced::No,
                    };
                    self.add(Task::Blocks {
                        block: child_id.clone(),
                        page: page.to_string(),
                        synced,
                    });
                }
                _ => {}
            }
        }
        Ok(())
    }

    fn database(&self, database: &str) -> Result<(), ApiError> {
        let object = match self.api.call_with(
            &Request::get(format!("/v1/databases/{database}")),
            &page_files,
        ) {
            Ok(object) => object,
            Err(error) => return self.missing("Database", database, None, error),
        };
        if object["in_trash"].as_bool() == Some(true) {
            return Ok(());
        }
        for source in object["data_sources"].as_array().into_iter().flatten() {
            if let Some(source) = source["id"].as_str() {
                self.add(Task::DataSource(id(source)));
            }
        }
        let request = Request::get("/v1/views").with_query("database_id", database);
        let mut views = Vec::new();
        match self.api.list(request, "results", &|_| Vec::new()) {
            Ok(references) => {
                for reference in references {
                    let Some(view_id) = reference["id"].as_str() else {
                        continue;
                    };
                    match self
                        .api
                        .call(&Request::get(format!("/v1/views/{}", id(view_id))))
                    {
                        Ok(view) => {
                            // A linked view's database lists no data sources; the view names the one it shows
                            if let Some(source) = view["data_source_id"].as_str() {
                                self.add(Task::DataSource(id(source)));
                            }
                            let shows_rows = view["type"]
                                .as_str()
                                .is_some_and(|t| views::layout(t).is_some());
                            if shows_rows {
                                if let Some(rows) = self.view_rows(&id(view_id))? {
                                    self.model
                                        .lock()
                                        .unwrap_or_else(|e| e.into_inner())
                                        .view_rows
                                        .insert(id(view_id), rows);
                                }
                            }
                            views.push(view);
                        }
                        Err(error) => self.missing("View", view_id, None, error)?,
                    }
                }
            }
            Err(error) => self.missing("Views", database, None, error)?,
        }
        let mut model = self.model.lock().unwrap_or_else(|e| e.into_inner());
        model.views.insert(database.to_string(), views);
        model.databases.insert(database.to_string(), object);
        Ok(())
    }

    fn data_source(&self, source: &str) -> Result<(), ApiError> {
        let object = match self.api.call_with(
            &Request::get(format!("/v1/data_sources/{source}")),
            &page_files,
        ) {
            Ok(object) => object,
            Err(error) => return self.missing("Data source", source, None, error),
        };
        // A linked view's data source belongs to another database, which holds its rows
        if let Some(database) = object["parent"]["database_id"].as_str() {
            self.add(Task::Database(id(database)));
        }
        self.model
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .data_sources
            .insert(source.to_string(), object);
        let rows = self.rows(source)?;
        for row in &rows {
            if let Some(row_id) = row["id"].as_str().map(id) {
                self.add_page(&row_id, Some(row.clone()));
            }
        }
        let ids = rows
            .iter()
            .filter_map(|r| r["id"].as_str().map(id))
            .collect();
        self.model
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .rows
            .insert(source.to_string(), ids);
        let request = Request::get(format!("/v1/data_sources/{source}/templates"));
        match self.api.list(request, "templates", &|_| Vec::new()) {
            Ok(templates) => {
                let mut listed = Vec::new();
                for template in templates {
                    let Some(template_id) = template["id"].as_str().map(id) else {
                        continue;
                    };
                    listed.push((
                        template_id.clone(),
                        template["is_default"].as_bool() == Some(true),
                    ));
                    self.add(Task::Template {
                        id: template_id,
                        data_source: source.to_string(),
                    });
                }
                let mut model = self.model.lock().unwrap_or_else(|e| e.into_inner());
                // Also when search found the template first, as a page like any other
                for (template, _) in &listed {
                    model.templates.insert(template.clone(), source.to_string());
                }
                model.templates_of.insert(source.to_string(), listed);
            }
            Err(error) => self.missing("Templates", source, None, error)?,
        }
        Ok(())
    }

    /// The ids of the rows `view` shows, in the order Notion shows them. Notion's query of a view applies its filter
    /// and sorts, and gives the rows they tie, or every row of a view without sorts, in the view's manual order,
    /// which each view keeps of its own; a data source's query answers no such order. The query keeps its rows for
    /// later pages for a few minutes. `None` where Notion doesn't answer it, such as for a query that expired before
    /// a resumed import read on.
    fn view_rows(&self, view: &str) -> Result<Option<Vec<String>>, ApiError> {
        let ids = |answer: &Value| -> Vec<String> {
            answer["results"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|r| r["id"].as_str().map(id))
                .collect()
        };
        let request = Request::post(
            format!("/v1/views/{view}/queries"),
            json!({ "page_size": 100 }),
        );
        let mut answer = match self.api.call(&request) {
            Ok(answer) => answer,
            Err(error) if error.is_missing() => return Ok(None),
            Err(error) => return Err(error),
        };
        let Some(query) = answer["id"].as_str().map(str::to_string) else {
            return Ok(None);
        };
        let mut rows = ids(&answer);
        while let Some(cursor) = answer["next_cursor"]
            .as_str()
            .filter(|_| answer["has_more"].as_bool() != Some(false))
        {
            let request = Request::get(format!("/v1/views/{view}/queries/{query}"))
                .with_query("start_cursor", cursor)
                .with_query("page_size", "100");
            answer = match self.api.call(&request) {
                Ok(answer) => answer,
                Err(error) if error.is_missing() => return Ok(None),
                Err(error) => return Err(error),
            };
            rows.extend(ids(&answer));
        }
        Ok(Some(rows))
    }

    /// Every row, oldest first. A query answers 10,000 rows at most, so after that many the next query starts at
    /// the last one's creation time.
    fn rows(&self, source: &str) -> Result<Vec<Value>, ApiError> {
        let sorts = json!([{ "timestamp": "created_time", "direction": "ascending" }]);
        let mut rows: Vec<Value> = Vec::new();
        let mut ids: HashSet<String> = HashSet::new();
        let mut body = json!({ "sorts": sorts });
        loop {
            let request = Request::post(format!("/v1/data_sources/{source}/query"), body.clone());
            let answered = match self.api.list(request, "results", &list_files) {
                Ok(answered) => answered,
                Err(error) => {
                    self.missing("Rows", source, None, error)?;
                    return Ok(rows);
                }
            };
            let count = answered.len();
            let mut added = 0;
            for row in answered {
                if row["object"] != "page" {
                    continue;
                }
                let Some(row_id) = row["id"].as_str().map(id) else {
                    continue;
                };
                if ids.insert(row_id) {
                    rows.push(row);
                    added += 1;
                }
            }
            let is_sample = self.max_pages.is_some();
            if count < QUERY_LIMIT || added == 0 || is_sample {
                return Ok(rows);
            }
            self.model
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .big_queries += 1;
            let last = rows
                .last()
                .and_then(|r| r["created_time"].as_str())
                .unwrap_or_default();
            body = json!({
                "sorts": sorts,
                "filter": { "timestamp": "created_time", "created_time": { "on_or_after": last } },
            });
        }
    }
}

// MARK: - Files an answer names

/// The key a block's, page's or property's file is stored under, the same in every answer naming it
pub fn file_key(owner: &str, slot: &str) -> String {
    format!("{}-{slot}", id(owner))
}

/// The host a URL names, without its port: `example.com` for `https://example.com:8443/a.png`
fn site_of(url: &str) -> String {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let host = authority
        .rsplit_once('@')
        .map_or(authority, |(_, host)| host);
    match host.strip_prefix('[') {
        Some(v6) => format!("[{}]", v6.split(']').next().unwrap_or_default()),
        None => host.split(':').next().unwrap_or_default().to_string(),
    }
}

/// The URL of a Notion file object, an icon or a cover; native icons come from Notion's site
pub fn file_url(file: &Value) -> Option<String> {
    match file["type"].as_str()? {
        "file" => file["file"]["url"].as_str().map(str::to_string),
        "external" => file["external"]["url"].as_str().map(str::to_string),
        "custom_emoji" => file["custom_emoji"]["url"].as_str().map(str::to_string),
        "icon" => {
            let name = file["icon"]["name"].as_str()?;
            let color = file["icon"]["color"].as_str().unwrap_or("gray");
            Some(format!("https://www.notion.so/icons/{name}_{color}.svg"))
        }
        _ => None,
    }
}

/// The icon and cover of a page, database or data source
fn page_files(object: &Value) -> Vec<FileRef> {
    let mut out = Vec::new();
    let Some(owner) = object["id"].as_str() else {
        return out;
    };
    for slot in ["icon", "cover"] {
        if let Some(url) = file_url(&object[slot]) {
            let site = (object[slot]["type"] == "external").then(|| site_of(&url));
            out.push(FileRef {
                key: file_key(owner, slot),
                url,
                site,
            });
        }
    }
    for (name, property) in object["properties"].as_object().into_iter().flatten() {
        if property["type"] != "files" {
            continue;
        }
        let property_id = property["id"].as_str().unwrap_or(name);
        for (n, file) in property["files"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
        {
            if file["type"] == "file" {
                if let Some(url) = file_url(file) {
                    out.push(FileRef {
                        key: file_key(owner, &format!("{property_id}-{n}")),
                        url,
                        site: None,
                    });
                }
            }
        }
    }
    out
}

/// The files of a list's results: blocks' media and pages' icons, covers and file properties
fn list_files(answer: &Value) -> Vec<FileRef> {
    let mut out = Vec::new();
    for result in answer["results"].as_array().into_iter().flatten() {
        if result["object"] == "page" {
            out.extend(page_files(result));
            continue;
        }
        let Some(kind) = result["type"].as_str() else {
            continue;
        };
        let Some(block) = result["id"].as_str() else {
            continue;
        };
        let content = &result[kind];
        let is_media = matches!(kind, "image" | "file" | "pdf" | "video" | "audio");
        // Files Notion holds are downloaded; a link elsewhere stays a link
        if is_media && content["type"] == "file" {
            if let Some(url) = file_url(content) {
                out.push(FileRef {
                    key: file_key(block, "file"),
                    url,
                    site: None,
                });
            }
        }
    }
    out
}
