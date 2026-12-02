//! The API import against `tests/e2e/fixtures/notion-api`, a made-up workspace written as Notion's API answers it, with
//! every block, mention and property type the import reads, linked views and two related databases. Its output is
//! `golden/`; after a deliberate change, `KIOKU_UPDATE_GOLDEN=1 cargo test -p kioku-interop --features notion-api`
//! writes it again. The app's own test imports the same fixture with Kioku's database engine against these files.

use super::client::Limiter;
use super::store::{Request, Store};
use super::*;
use crate::stage::Summary;
use chrono::Datelike;
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::atomic::AtomicUsize;
use std::sync::Mutex;
use std::time::Duration;

fn fixture() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/e2e/fixtures/notion-api")
}

fn golden() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src/notion/api/golden")
}

/// Kioku's database engine as far as the fixture needs it: every formula reads, and titles fill in Moment's tokens
pub(crate) struct Stand;

impl Rules for Stand {
    fn check_formula(&self, _: &str) -> Result<(), String> {
        Ok(())
    }

    fn period_title(
        &self,
        template: Option<&str>,
        every: Period,
        start: NaiveDate,
        end: NaiveDate,
    ) -> String {
        let default = match every {
            Period::Day => "{{date:iso}}",
            Period::Week => "{{week}}",
            Period::Month => "{{month}}",
            Period::Quarter => "{{quarter}}",
            Period::Year => "{{year}}",
        };
        let mut text = template.unwrap_or(default).to_string();
        while let Some(open) = text.find("{{") {
            let Some(close) = text[open..].find("}}").map(|c| open + c) else {
                break;
            };
            let variable = &text[open + 2..close];
            let (name, format) = variable.split_once(':').unwrap_or((variable, ""));
            let day = if name == "end" { end } else { start };
            let value = match (name, format) {
                ("week", _) => format!("{}-W{:02}", day.iso_week().year(), day.iso_week().week()),
                ("month", _) => day.format("%Y-%m").to_string(),
                ("quarter", _) => format!("{}-Q{}", day.year(), (day.month() - 1) / 3 + 1),
                ("year", _) => day.year().to_string(),
                (_, "iso") => day.format("%Y-%m-%d").to_string(),
                _ => moment(day, format),
            };
            text.replace_range(open..close + 2, &value);
        }
        text
    }
}

/// `day` in Moment's format, for the tokens the fixture and the period tests use
fn moment(day: NaiveDate, format: &str) -> String {
    const TOKENS: [&str; 13] = [
        "YYYY", "YY", "MMMM", "MMM", "MM", "M", "DD", "D", "dddd", "ddd", "WW", "W", "Q",
    ];
    let mut out = String::new();
    let mut rest = format;
    while !rest.is_empty() {
        let Some(token) = TOKENS.iter().find(|t| rest.starts_with(**t)) else {
            let c = rest.chars().next().unwrap_or_default();
            out.push(c);
            rest = &rest[c.len_utf8()..];
            continue;
        };
        out.push_str(&match *token {
            "YYYY" => day.format("%Y").to_string(),
            "YY" => day.format("%y").to_string(),
            "MMMM" => day.format("%B").to_string(),
            "MMM" => day.format("%b").to_string(),
            "MM" => day.format("%m").to_string(),
            "M" => day.month().to_string(),
            "DD" => day.format("%d").to_string(),
            "D" => day.day().to_string(),
            "dddd" => day.format("%A").to_string(),
            "ddd" => day.format("%a").to_string(),
            "WW" => format!("{:02}", day.iso_week().week()),
            "W" => day.iso_week().week().to_string(),
            _ => ((day.month() - 1) / 3 + 1).to_string(),
        });
        rest = &rest[token.len()..];
    }
    out
}

fn utc() -> Options {
    Options {
        zone: Zone::Fixed(chrono::FixedOffset::east_opt(0).unwrap()),
        ..Options::default()
    }
}

fn copy_dir(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap().flatten() {
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

/// A workspace's folder and, beside it, its local folder
struct Workspace(tempfile::TempDir);

impl Workspace {
    fn new() -> Workspace {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("workspace")).unwrap();
        Workspace(dir)
    }

    fn root(&self) -> PathBuf {
        self.0.path().join("workspace")
    }

    fn local(&self) -> PathBuf {
        self.0.path().join("local")
    }

    /// Stages from `source` and moves the files in
    fn import(&self, source: Source, options: Options, stop: Arc<AtomicBool>) -> Option<Summary> {
        let outcome = stage(
            &self.root(),
            &self.local(),
            source,
            options,
            &Stand,
            &|_| {},
            stop,
        )
        .unwrap();
        match outcome {
            Outcome::Staged(staged) => Some(staged.move_in(&self.root(), |_| Ok(())).unwrap()),
            Outcome::Stopped => None,
        }
    }
}

/// The fixture, copied, since replaying makes its folders
fn recording() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    copy_dir(&fixture(), dir.path());
    dir
}

fn no_stop() -> Arc<AtomicBool> {
    Arc::new(AtomicBool::new(false))
}

fn relative(root: &Path, path: &Path) -> String {
    let rel = path.strip_prefix(root).unwrap();
    rel.components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join("/")
}

/// Every file of the workspace, with the report's date left out
pub(crate) fn tree(root: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut out = BTreeMap::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir).unwrap().flatten() {
            let path = entry.path();
            if entry.file_name() == ".git" {
                continue;
            }
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            let name = relative(root, &path);
            let mut bytes = fs::read(&path).unwrap();
            if name == REPORT_FILE {
                let text = String::from_utf8(bytes).unwrap();
                bytes = text
                    .split_inclusive('\n')
                    .map(
                        |line| match line.starts_with("Imported from Notion's API on ") {
                            true => "Imported from Notion's API on DATE.\n",
                            false => line,
                        },
                    )
                    .collect::<String>()
                    .into_bytes();
            }
            out.insert(name, bytes);
        }
    }
    out
}

const REPORT_FILE: &str = "imported-from-notion.md";

#[test]
fn writes_every_block_mention_and_database_as_the_golden_files() {
    let recorded = recording();
    let workspace = Workspace::new();
    let root = workspace.root();
    let summary = workspace
        .import(
            Source::Replay(recorded.path().to_path_buf()),
            utc(),
            no_stop(),
        )
        .unwrap();
    assert_eq!((summary.pages, summary.databases, summary.rows), (4, 6, 10));
    assert_eq!(summary.unresolved_relation_links, 0);
    // A page's file keeps when it was last edited in Notion, which ⌘K ranks by
    let modified = fs::metadata(root.join("life-hub/weekly-reviews/16-11-22-11.md"))
        .unwrap()
        .modified()
        .unwrap();
    let edited = chrono::DateTime::parse_from_rfc3339("2026-11-22T18:00:00Z").unwrap();
    assert_eq!(modified, std::time::SystemTime::from(edited));

    let written = tree(&root);
    if std::env::var_os("KIOKU_UPDATE_GOLDEN").is_some() {
        let _ = fs::remove_dir_all(golden());
        for (name, bytes) in &written {
            let path = golden().join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, bytes).unwrap();
        }
    }
    let expected = tree(&golden());
    assert_eq!(
        written.keys().collect::<Vec<_>>(),
        expected.keys().collect::<Vec<_>>(),
        "the files written"
    );
    for (name, bytes) in &expected {
        assert!(
            &written[name] == bytes,
            "{name} differs from golden/{name}:\n{}",
            String::from_utf8_lossy(&written[name])
        );
    }

    // Pages whose frontmatter reads back as YAML
    for (name, bytes) in &written {
        if name.ends_with(".md") {
            let text = String::from_utf8(bytes.clone()).unwrap();
            let document = kioku_markdown::parse(&text);
            if text.starts_with("---\n") {
                let span = document.frontmatter.as_ref().expect(name).yaml;
                let yaml = &text[span.start..span.end];
                assert!(
                    yaml_rust2::YamlLoader::load_from_str(yaml).is_ok(),
                    "{name}'s frontmatter"
                );
            }
        }
    }
}

/// Answers from the fixture as Notion would, counting requests, and stopping the import after `stop_after`
struct Fake {
    store: Store,
    sent: AtomicUsize,
    answered: AtomicUsize,
    stop_after: Option<usize>,
    stop: Arc<AtomicBool>,
}

impl Transport for Fake {
    fn send(&self, request: &Request) -> Result<Value, ApiError> {
        let n = self.sent.fetch_add(1, Ordering::SeqCst) + 1;
        if self.stop_after.is_some_and(|max| n > max) {
            self.stop.store(true, Ordering::SeqCst);
            return Err(ApiError::Stopped);
        }
        self.answered.fetch_add(1, Ordering::SeqCst);
        self.store.answer(request).unwrap_or(Err(ApiError::Status {
            status: 404,
            code: "object_not_found".to_string(),
            message: "not in the fixture".to_string(),
        }))
    }

    fn download(&self, url: &str) -> Result<Vec<u8>, ApiError> {
        Ok(format!("file {}", blocks::file_name_of(url)).into_bytes())
    }
}

struct Counted(Arc<Fake>);

impl Transport for Counted {
    fn send(&self, request: &Request) -> Result<Value, ApiError> {
        self.0.send(request)
    }

    fn download(&self, url: &str) -> Result<Vec<u8>, ApiError> {
        self.0.download(url)
    }
}

fn fake(stop_after: Option<usize>, stop: Arc<AtomicBool>) -> Arc<Fake> {
    let recorded = recording();
    let store = Store::open(recorded.path()).unwrap();
    // The store has read exchanges.json; the folder can go
    drop(recorded);
    Arc::new(Fake {
        store,
        sent: AtomicUsize::new(0),
        answered: AtomicUsize::new(0),
        stop_after,
        stop,
    })
}

#[test]
fn resumes_a_stopped_import_asking_only_for_what_it_lacks() {
    // Uninterrupted, for comparison
    let whole = Workspace::new();
    let baseline = fake(None, no_stop());
    let source = Source::Live(Box::new(Counted(baseline.clone())));
    whole.import(source, utc(), no_stop()).unwrap();
    let all = baseline.answered.load(Ordering::SeqCst);
    assert!(all > 30, "{all} requests");

    let workspace = Workspace::new();
    let root = workspace.root();
    let stop = no_stop();
    let first = fake(Some(12), stop.clone());
    let source = Source::Live(Box::new(Counted(first.clone())));
    assert!(workspace.import(source, utc(), stop).is_none());
    assert!(
        checkpoint(&workspace.local()).is_some(),
        "the checkpoint is kept"
    );
    assert!(
        !root.join("life-hub.md").exists(),
        "nothing is in the workspace yet"
    );

    let second = fake(None, no_stop());
    let source = Source::Live(Box::new(Counted(second.clone())));
    workspace.import(source, utc(), no_stop()).unwrap();
    let before = first.answered.load(Ordering::SeqCst);
    let after = second.answered.load(Ordering::SeqCst);
    assert_eq!(before + after, all, "no answer is asked for twice");
    assert!(
        checkpoint(&workspace.local()).is_none(),
        "the checkpoint is gone once imported"
    );
    assert_eq!(tree(&root), tree(&whole.root()));
}

/// A server answering with `script` in turn, then 404, recording each request's path and Authorization header
fn scripted(script: Vec<(u16, Option<&'static str>, &'static str)>) -> (String, Seen) {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let port = server.server_addr().to_ip().unwrap().port();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    std::thread::spawn(move || {
        let mut script = script.into_iter();
        while let Ok(Some(request)) = server.recv_timeout(Duration::from_secs(20)) {
            let auth = header(&request, "Authorization");
            log.lock().unwrap().push((request.url().to_string(), auth));
            let (status, retry_after, body) = script.next().unwrap_or((
                404,
                None,
                r#"{"code":"object_not_found","message":"Not found"}"#,
            ));
            let mut response = tiny_http::Response::from_string(body).with_status_code(status);
            if let Some(retry_after) = retry_after {
                response
                    .add_header(tiny_http::Header::from_bytes("Retry-After", retry_after).unwrap());
            }
            let _ = request.respond(response);
        }
    });
    (format!("http://127.0.0.1:{port}"), seen)
}

fn header(request: &tiny_http::Request, name: &'static str) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|h| h.field.equiv(name))
        .map(|h| h.value.to_string())
}

#[test]
fn waits_for_retry_after_and_retries_server_errors() {
    let (base, seen) = scripted(vec![
        (
            429,
            Some("1"),
            r#"{"code":"rate_limited","message":"Slow down"}"#,
        ),
        (
            503,
            None,
            r#"{"code":"service_unavailable","message":"Try again"}"#,
        ),
        (200, None, r#"{"object":"user","id":"me"}"#),
    ]);
    let http = Http::new(Secret::new("secret_rate_test"), &base, 50.0, no_stop());
    let started = std::time::Instant::now();
    let answer = http.send(&Request::get("/v1/users/me")).unwrap();
    assert_eq!(answer["id"], "me");
    assert!(
        started.elapsed() >= Duration::from_secs(1),
        "waited for Retry-After"
    );
    assert_eq!(seen.lock().unwrap().len(), 3);

    // A refusal isn't retried
    let error = http.send(&Request::get("/v1/pages/gone")).unwrap_err();
    assert!(error.is_missing(), "{error}");
    assert_eq!(seen.lock().unwrap().len(), 4);
}

#[test]
fn spaces_requests_out_across_threads() {
    let limiter = Arc::new(Limiter::new(20.0));
    let stop = no_stop();
    let started = std::time::Instant::now();
    std::thread::scope(|scope| {
        for _ in 0..3 {
            scope.spawn(|| {
                for _ in 0..3 {
                    limiter.wait(&stop).unwrap();
                }
            });
        }
    });
    // Nine requests at 20 a second: the last starts 400 ms after the first
    assert!(
        started.elapsed() >= Duration::from_millis(390),
        "{:?}",
        started.elapsed()
    );

    // A stop is noticed while waiting
    limiter.pause_until(std::time::Instant::now() + Duration::from_secs(30));
    stop.store(true, Ordering::SeqCst);
    assert_eq!(limiter.wait(&stop), Err(ApiError::Stopped));
}

/// The fixture over HTTP, the way Notion serves it, with file URLs pointing back at the server
/// Each request's path and Authorization header, as a server saw them
type Seen = Arc<Mutex<Vec<(String, Option<String>)>>>;

fn notion_server() -> (String, Seen) {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let port = server.server_addr().to_ip().unwrap().port();
    let base = format!("http://127.0.0.1:{port}");
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    let recorded = recording();
    let store = Store::open(recorded.path()).unwrap();
    let files_base = base.clone();
    std::thread::spawn(move || {
        let _recorded = recorded;
        while let Ok(Some(mut request)) = server.recv_timeout(Duration::from_secs(30)) {
            let url = request.url().to_string();
            log.lock()
                .unwrap()
                .push((url.clone(), header(&request, "Authorization")));
            if !url.starts_with("/v1/") {
                let _ = request.respond(tiny_http::Response::from_data(b"\x89PNG fake".to_vec()));
                continue;
            }
            let (path, query) = url.split_once('?').unwrap_or((&url, ""));
            let mut api = Request::get(path);
            for pair in query.split('&').filter(|p| !p.is_empty()) {
                let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
                let value = percent_encoding::percent_decode_str(value).decode_utf8_lossy();
                api = api.with_query(key, &value);
            }
            if request.method() == &tiny_http::Method::Post {
                let mut body = String::new();
                std::io::Read::read_to_string(request.as_reader(), &mut body).unwrap();
                api.body = Some(serde_json::from_str(&body).unwrap());
            }
            let (status, body) = match store.answer(&api) {
                Some(Ok(value)) => (200, value.to_string()),
                Some(Err(ApiError::Status {
                    status,
                    code,
                    message,
                })) => (
                    status,
                    json!({ "code": code, "message": message }).to_string(),
                ),
                _ => (
                    404,
                    r#"{"code":"object_not_found","message":"Not found"}"#.to_string(),
                ),
            };
            let body = body
                .replace(
                    "https://prod-files-secure.s3.us-west-2.amazonaws.com/",
                    &format!("{files_base}/s3/"),
                )
                .replace(
                    "https://www.notion.so/images/",
                    &format!("{files_base}/images/"),
                );
            let _ =
                request.respond(tiny_http::Response::from_string(body).with_status_code(status));
        }
    });
    (base, seen)
}

fn files_under(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
            if entry.path().is_dir() {
                stack.push(entry.path());
            } else {
                out.push(entry.path());
            }
        }
    }
    out
}

#[test]
fn the_secret_reaches_only_the_api_never_a_file_or_message() {
    const SECRET: &str = "secret_never_written_0123456789";
    let (base, seen) = notion_server();
    let out = tempfile::tempdir().unwrap();
    let http = Http::new(Secret::new(SECRET), &base, 100.0, no_stop());
    let messages = Mutex::new(Vec::new());
    let progress = |walked: usize, found: usize| {
        messages
            .lock()
            .unwrap()
            .push(format!("{walked} of {found}"))
    };
    let summary = record(
        out.path(),
        Box::new(http),
        &Start::Shared,
        None,
        false,
        &progress,
    )
    .unwrap();
    assert_eq!(summary["pages"], json!(20), "{summary}");
    assert_eq!(summary["filesNotDownloaded"], json!([]), "{summary}");

    let seen = seen.lock().unwrap().clone();
    let bearer = format!("Bearer {SECRET}");
    for (url, auth) in &seen {
        if url.starts_with("/v1/") {
            assert_eq!(auth.as_deref(), Some(bearer.as_str()), "{url}");
        } else {
            assert_eq!(auth, &None, "{url} is a file and gets no secret");
        }
    }
    assert!(
        seen.iter().any(|(url, _)| url.starts_with("/icons/")),
        "a native icon is downloaded"
    );

    // Nothing the recorder or an import from its recording writes holds the secret
    let workspace = Workspace::new();
    workspace
        .import(Source::Replay(out.path().to_path_buf()), utc(), no_stop())
        .unwrap();
    for path in files_under(out.path())
        .into_iter()
        .chain(files_under(&workspace.root()))
        .chain(files_under(&workspace.local()))
    {
        let bytes = fs::read(&path).unwrap();
        let text = String::from_utf8_lossy(&bytes);
        assert!(
            !text.contains(SECRET),
            "{} holds the secret",
            path.display()
        );
    }
    let logged = format!("{:?} {summary}", messages.lock().unwrap());
    assert!(!logged.contains(SECRET));
    assert!(!format!("{:?}", Secret::new(SECRET)).contains(SECRET));
    let refused = ApiError::Status {
        status: 401,
        code: "unauthorized".to_string(),
        message: "API token is invalid.".to_string(),
    };
    assert!(refused.to_string().contains("integration secret"));
}

#[test]
fn a_new_recording_asks_again_what_is_shared_and_fresh_asks_for_everything() {
    let out = tempfile::tempdir().unwrap();
    let quiet = |_: usize, _: usize| {};
    // Before anything was shared, the search finds nothing
    let (empty, _) = scripted(vec![(
        200,
        None,
        r#"{"object":"list","results":[],"has_more":false,"next_cursor":null}"#,
    )]);
    let http = Http::new(Secret::new("secret_test"), &empty, 100.0, no_stop());
    let summary = record(
        out.path(),
        Box::new(http),
        &Start::Shared,
        None,
        false,
        &quiet,
    )
    .unwrap();
    assert_eq!(summary["pages"], json!(0), "{summary}");

    let (base, seen) = notion_server();
    let run = |fresh: bool| {
        let http = Http::new(Secret::new("secret_test"), &base, 100.0, no_stop());
        record(
            out.path(),
            Box::new(http),
            &Start::Shared,
            None,
            fresh,
            &quiet,
        )
        .unwrap()
    };
    let summary = run(false);
    assert_eq!(summary["pages"], json!(20), "{summary}");
    let whole = seen.lock().unwrap().len();

    // Another run asks for the lists of what exists and reuses pages, blocks and files
    let summary = run(false);
    assert_eq!(summary["pages"], json!(20), "{summary}");
    let asked: Vec<String> = seen.lock().unwrap()[whole..]
        .iter()
        .map(|(url, _)| url.clone())
        .collect();
    assert!(asked.iter().any(|url| url == "/v1/search"), "{asked:?}");
    assert!(
        asked
            .iter()
            .all(|url| url == "/v1/search" || url.ends_with("/query")),
        "{asked:?}"
    );

    // --fresh asks for everything again, files included
    let before = seen.lock().unwrap().len();
    let summary = run(true);
    assert_eq!(summary["pages"], json!(20), "{summary}");
    assert_eq!(summary["replayed"], json!(0), "{summary}");
    assert_eq!(seen.lock().unwrap().len() - before, whole);
}

/// The conversion's view of a page for rich text alone: no pages, files or databases
struct Plain;
impl blocks::Cx for Plain {
    fn children(&mut self, _: &str) -> Vec<Value> {
        Vec::new()
    }
    fn page_link(&mut self, _: &str) -> Option<String> {
        None
    }
    fn database_title(&self, _: &str) -> Option<String> {
        None
    }
    fn file(&mut self, _: &str, _: &str, _: &str) -> Option<String> {
        None
    }
    fn database_block(&mut self, _: &str) -> Option<kioku_markdown::EditBlock> {
        None
    }
    fn subpage_block(&mut self, _: &str) -> Option<kioku_markdown::EditBlock> {
        None
    }
    fn date(&self, text: &str) -> Option<crate::notion::values::DateValue> {
        build::local_date(
            text,
            Zone::Fixed(chrono::FixedOffset::east_opt(3600).unwrap()),
        )
    }
    fn is_template(&self) -> bool {
        false
    }
    fn left_out(&mut self, _: &str) {}
}

/// Rich text as the Markdown of a paragraph
fn paragraph_text(rich: &Value) -> String {
    let content = blocks::rich_text(&mut Plain, rich);
    let edit = kioku_markdown::EditDocument {
        frontmatter: None,
        blocks: vec![kioku_markdown::EditBlock::Node(Box::new(
            kioku_markdown::EditNode {
                span: None,
                kind: kioku_markdown::EditKind::Paragraph {
                    content,
                    attrs: None,
                    anchor: None,
                },
            },
        ))],
    };
    kioku_markdown::serialize(&edit, "").unwrap().text
}

fn run(text: &str, bold: bool, italic: bool, color: &str) -> Value {
    json!({ "type": "text", "text": { "content": text }, "plain_text": text,
            "annotations": { "bold": bold, "italic": italic, "color": color } })
}

#[test]
fn nests_marks_so_the_markdown_reads_back_as_the_text() {
    let rich = json!([
        run("Bold ", true, false, "default"),
        run("and both", true, true, "default"),
        run(" plain, ", false, false, "default"),
        run("red", false, false, "red"),
        run("at", false, false, "default"),
        { "type": "text", "text": { "content": " under " }, "plain_text": " under ",
          "annotations": { "underline": true, "color": "default" } },
        { "type": "mention", "plain_text": "x",
          "mention": { "type": "date", "date": { "start": "2026-12-02T08:30:00.000+00:00" } } },
        run(", ", false, false, "default"),
        // A range with a time at one end has times at both, as `DateValue::to_json` writes it
        { "type": "mention", "plain_text": "y",
          "mention": { "type": "date", "date": { "start": "2026-12-02", "end": "2026-12-03T10:00:00.000+00:00" } } },
    ]);
    let text = paragraph_text(&rich);
    assert_eq!(
        text,
        "**Bold _and both_** plain, [red]{color=red}at <u>under</u> @2026-12-02T09:30, @2026-12-02T00:00/2026-12-03T11:00\n"
    );
    let parsed = kioku_markdown::parse(&text);
    assert_eq!(
        kioku_markdown::extract(&parsed).dates[0].value,
        "2026-12-02T09:30"
    );
}

#[test]
fn keeps_each_line_break_of_a_paragraph_also_before_and_inside_a_bold_run() {
    let rich = json!([
        run("Goal: a quiet garden\n", false, false, "default"),
        run("Today:", true, false, "default"),
        run(" sow the beans\n", false, false, "default"),
        run("This week:\n", true, false, "default"),
        run("weed\n\n", false, false, "default"),
    ]);

    let text = paragraph_text(&rich);

    // Breaks at a bold run's edges go outside it, and those at the paragraph's end have nothing to break before
    assert_eq!(
        text,
        "Goal: a quiet garden\\\n**Today:** sow the beans\\\n**This week:**\\\nweed\n"
    );
}
