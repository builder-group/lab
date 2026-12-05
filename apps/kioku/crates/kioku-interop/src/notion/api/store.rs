//! Recorded responses: every answer the import got from Notion, kept on disk by request, with the files it
//! downloaded. It is the import's checkpoint, the recorder's output and the tests' fixtures at once.
//!
//! - `requests/<path>-<hash>.json` holds `{ method, path, query, body, response }` for one request, or `error` in
//!   place of `response` for a page the integration can't read, so a resumed import doesn't ask again.
//! - `files/<key>` holds a downloaded file by a key that stays the same across requests, such as a block's id,
//!   since Notion's file URLs are signed for an hour only. A response is recorded only once its files are, so a
//!   resumed import never meets a file URL that expired.
//! - `files/<key>.failed` holds why a file couldn't be downloaded, so the report names it also after a resume, which
//!   reuses the response naming the file and doesn't try it again.
//! - `exchanges.json`, for fixtures written by hand, is a list of the same records.
//!
//! Requests are matched by method, path, query and body, without `page_size`. Which recorded answers a run with
//! Notion reuses is its `Reuse`.

use super::client::{ApiError, Transport};
use crate::ImportError;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, PartialEq)]
pub struct Request {
    pub path: String,
    pub query: Vec<(String, String)>,
    /// `Some` for a POST
    pub body: Option<Value>,
}

impl Request {
    pub fn get(path: impl Into<String>) -> Request {
        Request {
            path: path.into(),
            query: Vec::new(),
            body: None,
        }
    }

    pub fn post(path: impl Into<String>, body: Value) -> Request {
        Request {
            path: path.into(),
            query: Vec::new(),
            body: Some(body),
        }
    }

    pub fn with_query(mut self, key: &str, value: &str) -> Request {
        self.query.push((key.to_string(), value.to_string()));
        self
    }

    pub fn method(&self) -> &'static str {
        if self.body.is_some() {
            "POST"
        } else {
            "GET"
        }
    }

    /// What two requests share when they ask the same: method, path, query and body without `page_size`
    pub fn key(&self) -> String {
        let mut query: Vec<&(String, String)> = self
            .query
            .iter()
            .filter(|(k, _)| k != "page_size")
            .collect();
        query.sort();
        let query: Vec<String> = query.iter().map(|(k, v)| format!("{k}={v}")).collect();
        let mut key = format!("{} {}", self.method(), self.path);
        if !query.is_empty() {
            key.push('?');
            key.push_str(&query.join("&"));
        }
        if let Some(body) = &self.body {
            let mut body = body.clone();
            if let Some(map) = body.as_object_mut() {
                map.remove("page_size");
            }
            // serde_json's maps are sorted, so the same body is the same text
            key.push(' ');
            key.push_str(&body.to_string());
        }
        key
    }

    fn from_record(record: &Value) -> Option<Request> {
        let path = record["path"].as_str()?.to_string();
        let query = record["query"]
            .as_object()
            .map(|q| {
                q.iter()
                    .map(|(k, v)| {
                        let value = v.as_str().map(str::to_string).unwrap_or(v.to_string());
                        (k.clone(), value)
                    })
                    .collect()
            })
            .unwrap_or_default();
        let is_post = record["method"].as_str() == Some("POST") || !record["body"].is_null();
        let body = is_post.then(|| match &record["body"] {
            Value::Null => json!({}),
            body => body.clone(),
        });
        Some(Request { path, query, body })
    }

    fn record(&self, answer: &Result<Value, ApiError>) -> Value {
        let query: Map<String, Value> = self
            .query
            .iter()
            .map(|(k, v)| (k.clone(), Value::String(v.clone())))
            .collect();
        let mut record = json!({ "method": self.method(), "path": self.path, "query": query });
        if let Some(body) = &self.body {
            record["body"] = body.clone();
        }
        match answer {
            Ok(response) => record["response"] = response.clone(),
            Err(ApiError::Status {
                status,
                code,
                message,
            }) => {
                record["error"] = json!({ "status": status, "code": code, "message": message });
            }
            Err(_) => {}
        }
        record
    }
}

fn answer_of(record: &Value) -> Option<Result<Value, ApiError>> {
    if let Some(error) = record.get("error") {
        return Some(Err(ApiError::Status {
            status: error["status"].as_u64().unwrap_or(404) as u16,
            code: error["code"].as_str().unwrap_or_default().to_string(),
            message: error["message"].as_str().unwrap_or_default().to_string(),
        }));
    }
    record.get("response").map(|r| Ok(r.clone()))
}

pub struct Store {
    dir: PathBuf,
    /// From `exchanges.json`
    written: HashMap<String, Value>,
}

impl Store {
    pub fn open(dir: &Path) -> Result<Store, ImportError> {
        fs::create_dir_all(dir.join("requests"))
            .and_then(|_| fs::create_dir_all(dir.join("files")))
            .map_err(ImportError::io(dir))?;
        let mut written = HashMap::new();
        if let Ok(text) = fs::read_to_string(dir.join("exchanges.json")) {
            let records: Vec<Value> =
                serde_json::from_str(&text).map_err(|e| ImportError::Recording {
                    path: dir.join("exchanges.json"),
                    reason: e.to_string(),
                })?;
            for record in records {
                if let Some(request) = Request::from_record(&record) {
                    written.insert(request.key(), record);
                }
            }
        }
        Ok(Store {
            dir: dir.to_path_buf(),
            written,
        })
    }

    fn request_file(&self, request: &Request) -> PathBuf {
        let slug: String = request
            .path
            .trim_start_matches("/v1/")
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
            .take(90)
            .collect();
        let hash = sha1_smol::Sha1::from(request.key()).digest().to_string();
        self.dir
            .join("requests")
            .join(format!("{slug}-{}.json", &hash[..12]))
    }

    pub fn answer(&self, request: &Request) -> Option<Result<Value, ApiError>> {
        let key = request.key();
        if let Some(record) = self.written.get(&key) {
            return answer_of(record);
        }
        let text = fs::read_to_string(self.request_file(request)).ok()?;
        let record: Value = serde_json::from_str(&text).ok()?;
        answer_of(&record)
    }

    fn put(&self, request: &Request, answer: &Result<Value, ApiError>) -> Result<(), String> {
        let path = self.request_file(request);
        let text = serde_json::to_string(&request.record(answer)).map_err(|e| e.to_string())?;
        // Written whole or not at all, so a stop mid-write leaves no half record
        let partial = path.with_extension("partial");
        fs::write(&partial, text)
            .and_then(|_| fs::rename(&partial, &path))
            .map_err(|e| format!("Can't record {}: {e}", request.path))?;
        Ok(())
    }

    pub fn file_path(&self, key: &str) -> PathBuf {
        self.dir.join("files").join(file_key(key))
    }

    pub fn has_file(&self, key: &str) -> bool {
        self.file_path(key).is_file()
    }

    fn put_file(&self, key: &str, bytes: &[u8]) -> Result<(), String> {
        let path = self.file_path(key);
        let partial = path.with_extension("partial");
        fs::write(&partial, bytes)
            .and_then(|_| fs::rename(&partial, &path))
            .map_err(|e| format!("Can't save a file: {e}"))?;
        let _ = fs::remove_file(path.with_extension("failed"));
        Ok(())
    }

    fn put_file_failure(&self, key: &str, reason: &str) -> Result<(), String> {
        let path = self.file_path(key).with_extension("failed");
        fs::write(&path, reason).map_err(|e| format!("Can't record a failed download: {e}"))
    }

    /// Why a file couldn't be downloaded, when a download of it failed
    pub fn file_failure(&self, key: &str) -> Option<String> {
        fs::read_to_string(self.file_path(key).with_extension("failed")).ok()
    }

    /// Every file that couldn't be downloaded, by its name in `files/`, with why
    pub fn file_failures(&self) -> Vec<(String, String)> {
        let mut out: Vec<(String, String)> = fs::read_dir(self.dir.join("files"))
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| {
                let name = entry.file_name().to_string_lossy().to_string();
                let key = name.strip_suffix(".failed")?.to_string();
                let reason = fs::read_to_string(entry.path()).ok()?;
                Some((key, reason))
            })
            .collect();
        out.sort();
        out
    }

    /// How many requests are recorded, for the progress of a resumed import
    pub fn recorded(&self) -> usize {
        let on_disk = fs::read_dir(self.dir.join("requests"))
            .map(|d| d.count())
            .unwrap_or(0);
        on_disk + self.written.len()
    }
}

fn file_key(key: &str) -> String {
    key.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// Which recorded answers a run with a transport answers from the store instead of asking Notion again
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Reuse {
    /// Every one, for a stopped import resuming
    All,
    /// All but the lists of what exists: the search for what's shared and the rows of data sources and views, which
    /// change as pages are shared and added. A recorder's new run into a folder it recorded before.
    AllButLists,
    /// None, and files are downloaded again too: `kioku notion-record --fresh`
    None,
}

impl Reuse {
    fn is_list(request: &Request) -> bool {
        request.path == "/v1/search"
            || (request.path.starts_with("/v1/data_sources/") && request.path.ends_with("/query"))
            || (request.path.starts_with("/v1/views/") && request.path.contains("/queries"))
    }
}

/// Requests answered from the store first, then by the transport, whose answers are recorded. Without a
/// transport, only recorded answers count.
pub struct Api {
    pub store: Store,
    transport: Option<Box<dyn Transport>>,
    stop: Arc<AtomicBool>,
    reuse: Reuse,
    /// Requests and files this run recorded, which it reuses whatever `reuse` says
    recorded: Mutex<HashSet<String>>,
    /// Requests sent to Notion in this run
    pub sent: AtomicUsize,
    /// Requests answered from the store
    pub replayed: AtomicUsize,
    /// Files downloaded in this run
    pub downloaded: AtomicUsize,
    /// Downloads under way, for the import's phase
    pub downloading: AtomicUsize,
}

/// A file a response names, to download before the response is recorded
pub struct FileRef {
    pub key: String,
    pub url: String,
    /// The site holding the file when it isn't Notion's, such as an icon linked from elsewhere: `example.com`
    pub site: Option<String>,
}

impl Api {
    pub fn new(store: Store, transport: Option<Box<dyn Transport>>, stop: Arc<AtomicBool>) -> Api {
        Api {
            store,
            transport,
            stop,
            reuse: Reuse::All,
            recorded: Mutex::new(HashSet::new()),
            sent: AtomicUsize::new(0),
            replayed: AtomicUsize::new(0),
            downloaded: AtomicUsize::new(0),
            downloading: AtomicUsize::new(0),
        }
    }

    pub fn reusing(mut self, reuse: Reuse) -> Api {
        self.reuse = reuse;
        self
    }

    /// Whether a recorded answer or file stands for asking Notion
    fn reuses(&self, key: &str, is_list: bool) -> bool {
        let is_this_run = || {
            self.recorded
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .contains(key)
        };
        match self.reuse {
            _ if self.transport.is_none() => true,
            Reuse::All => true,
            Reuse::AllButLists if !is_list => true,
            _ => is_this_run(),
        }
    }

    fn mark_recorded(&self, key: String) {
        self.recorded
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(key);
    }

    /// One request. `files` lists the files its answer names, downloaded before the answer is recorded.
    pub fn call_with(
        &self,
        request: &Request,
        files: &dyn Fn(&Value) -> Vec<FileRef>,
    ) -> Result<Value, ApiError> {
        let key = request.key();
        if self.reuses(&key, Reuse::is_list(request)) {
            if let Some(answer) = self.store.answer(request) {
                self.replayed.fetch_add(1, Ordering::Relaxed);
                return answer;
            }
        }
        let Some(transport) = &self.transport else {
            return Err(ApiError::NotRecorded(request.key()));
        };
        if self.stop.load(Ordering::SeqCst) {
            return Err(ApiError::Stopped);
        }
        self.sent.fetch_add(1, Ordering::Relaxed);
        let answer = transport.send(request);
        match &answer {
            Ok(value) => {
                for file in files(value) {
                    self.download(transport.as_ref(), &file)?;
                }
            }
            // Only Notion's own refusals are worth keeping; a stop or a network failure is asked again
            Err(ApiError::Status { status, .. })
                if (400..500).contains(status) && *status != 429 => {}
            Err(_) => return answer,
        }
        self.store
            .put(request, &answer)
            .map_err(ApiError::Network)?;
        self.mark_recorded(key);
        answer
    }

    pub fn call(&self, request: &Request) -> Result<Value, ApiError> {
        self.call_with(request, &|_| Vec::new())
    }

    fn download(&self, transport: &dyn Transport, file: &FileRef) -> Result<(), ApiError> {
        let key = format!("file {}", file.key);
        if self.store.has_file(&file.key) && self.reuses(&key, false) {
            return Ok(());
        }
        self.downloading.fetch_add(1, Ordering::Relaxed);
        let downloaded = transport.download(&file.url);
        self.downloading.fetch_sub(1, Ordering::Relaxed);
        self.downloaded.fetch_add(1, Ordering::Relaxed);
        match downloaded {
            Ok(bytes) => {
                self.store
                    .put_file(&file.key, &bytes)
                    .map_err(ApiError::Network)?;
                self.mark_recorded(key);
            }
            Err(ApiError::Stopped) => return Err(ApiError::Stopped),
            Err(error) => {
                let reason = match &file.site {
                    Some(site) => error.at_site(site),
                    None => error.to_string(),
                };
                self.store
                    .put_file_failure(&file.key, &reason)
                    .map_err(ApiError::Network)?;
            }
        }
        Ok(())
    }

    /// Every result of a paginated list, following `next_cursor`: in the query for a GET, in the body for a POST.
    /// `field` is where the results are, `results` for most lists.
    pub fn list(
        &self,
        request: Request,
        field: &str,
        files: &dyn Fn(&Value) -> Vec<FileRef>,
    ) -> Result<Vec<Value>, ApiError> {
        let mut out = Vec::new();
        let mut cursor: Option<String> = None;
        loop {
            let mut page = request.clone();
            match (&mut page.body, &cursor) {
                (Some(body), Some(cursor)) => body["start_cursor"] = Value::String(cursor.clone()),
                (None, Some(cursor)) => page = page.with_query("start_cursor", cursor),
                _ => {}
            }
            match &mut page.body {
                Some(body) => body["page_size"] = json!(100),
                None => page = page.with_query("page_size", "100"),
            }
            let answer = self.call_with(&page, files)?;
            if let Some(results) = answer[field].as_array() {
                out.extend(results.iter().cloned());
            }
            match answer["next_cursor"].as_str() {
                Some(next) if answer["has_more"].as_bool() != Some(false) => {
                    cursor = Some(next.to_string())
                }
                _ => return Ok(out),
            }
        }
    }
}
