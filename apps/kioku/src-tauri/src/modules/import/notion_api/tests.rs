//! The API import against `e2e/fixtures/notion-api`, a made-up workspace written as Notion's API answers it, with
//! every block, mention and property type the import reads, linked views and two related databases. Its output is
//! `golden/`; after a deliberate change, `KIOKU_UPDATE_GOLDEN=1 cargo test notion_api` writes it again.

use super::client::{ApiError, Http, Limiter, Secret, Transport};
use super::store::{Request, Store};
use super::*;
use crate::modules::database::query::{self, RowQuery};
use crate::modules::index;
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::atomic::AtomicUsize;
use std::sync::Mutex;
use std::time::Duration;

fn fixture() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("../e2e/fixtures/notion-api");
}

fn golden() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("src/modules/import/notion_api/golden");
}

fn utc() -> Options {
    return Options {
        zone: Zone::Fixed(chrono::FixedOffset::east_opt(0).unwrap()),
        ..Options::default()
    };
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

fn workspace() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    crate::environment::workspace::init(dir.path()).unwrap();
    return dir;
}

/// The fixture, copied, since replaying makes its folders
fn recording() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    copy_dir(&fixture(), dir.path());
    return dir;
}

fn done(outcome: Outcome) -> ImportSummary {
    return match outcome {
        Outcome::Done(summary) => summary,
        Outcome::Stopped => panic!("the import stopped"),
    };
}

fn no_stop() -> Arc<AtomicBool> {
    return Arc::new(AtomicBool::new(false));
}

/// Every file of the workspace but git's, with the report's date left out
fn tree(root: &Path) -> BTreeMap<String, Vec<u8>> {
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
            let name = crate::modules::files::relative(root, &path);
            let mut bytes = fs::read(&path).unwrap();
            if name == "Imported from Notion.md" {
                let text = String::from_utf8(bytes).unwrap();
                let rest = text.split_once('\n').map(|(_, r)| r).unwrap_or_default();
                bytes = format!("Imported from Notion's API on DATE.\n{rest}").into_bytes();
            }
            out.insert(name, bytes);
        }
    }
    return out;
}

fn rows(root: &Path, folder: &str) -> Vec<Value> {
    let query: RowQuery =
        serde_json::from_value(json!({ "folder": folder, "limit": 100 })).unwrap();
    let page = index::with_index(root, |conn| query::query_rows(conn, root, &query)).unwrap();
    return serde_json::to_value(page).unwrap()["rows"]
        .as_array()
        .unwrap()
        .clone();
}

#[test]
fn writes_every_block_mention_and_database_as_the_golden_files() {
    let recorded = recording();
    let dir = workspace();
    let root = dir.path();
    let outcome = import(
        root,
        Source::Replay(recorded.path().to_path_buf()),
        utc(),
        &|_| {},
        no_stop(),
    );
    let summary = done(outcome.unwrap());
    assert_eq!((summary.pages, summary.databases, summary.rows), (4, 6, 10));
    assert_eq!(summary.unresolved_relation_links, 0);
    // A page's file keeps when it was last edited in Notion, which ⌘K ranks by
    let modified = fs::metadata(root.join("LifeOS/Weekly reviews/16.11 - 22.11.md"))
        .unwrap()
        .modified()
        .unwrap();
    let edited = chrono::DateTime::parse_from_rfc3339("2026-11-22T18:00:00Z").unwrap();
    assert_eq!(modified, std::time::SystemTime::from(edited));

    let written = tree(root);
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

    // One version, and pages that read back as written
    let log = crate::environment::git::run(root, &["log", "--format=%s"]).unwrap();
    assert_eq!(log.stdout.trim(), "Import from Notion");
    for (name, bytes) in &written {
        if name.ends_with(".md") {
            let text = String::from_utf8(bytes.clone()).unwrap();
            let document = kioku_markdown::parse(&text);
            if text.starts_with("---\n") {
                let span = document.frontmatter.as_ref().expect(name).yaml;
                let yaml = &text[span.0..span.1];
                assert!(
                    yaml_rust2::YamlLoader::load_from_str(yaml).is_ok(),
                    "{name}'s frontmatter"
                );
            }
        }
        if name.ends_with("database.yaml") {
            let definition = crate::modules::database::definition::parse(
                &String::from_utf8(bytes.clone()).unwrap(),
            );
            let problems: Vec<&str> = definition
                .diagnostics
                .iter()
                .map(|d| d.message.as_str())
                .collect();
            assert!(problems.is_empty(), "{name}: {problems:?}");
        }
    }

    // Relations resolve to rows, and the other side is the index's
    let projects = rows(root, "LifeOS/Projects");
    let kioku = projects.iter().find(|r| r["title"] == "Kioku").unwrap();
    let tasks: Vec<&str> = kioku["properties"]["Tasks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["title"].as_str().unwrap())
        .collect();
    assert_eq!(tasks, ["Buy milk", "Write report"]);
    assert_eq!(kioku["properties"]["Task count"], json!(2));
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
        return self.store.answer(request).unwrap_or(Err(ApiError::Status {
            status: 404,
            code: "object_not_found".to_string(),
            message: "not in the fixture".to_string(),
        }));
    }

    fn download(&self, url: &str) -> Result<Vec<u8>, ApiError> {
        return Ok(format!("file {}", blocks::file_name_of(url)).into_bytes());
    }
}

struct Counted(Arc<Fake>);

impl Transport for Counted {
    fn send(&self, request: &Request) -> Result<Value, ApiError> {
        return self.0.send(request);
    }

    fn download(&self, url: &str) -> Result<Vec<u8>, ApiError> {
        return self.0.download(url);
    }
}

fn fake(stop_after: Option<usize>, stop: Arc<AtomicBool>) -> Arc<Fake> {
    let recorded = recording();
    let store = Store::open(recorded.path()).unwrap();
    // The store has read exchanges.json; the folder can go
    drop(recorded);
    return Arc::new(Fake {
        store,
        sent: AtomicUsize::new(0),
        answered: AtomicUsize::new(0),
        stop_after,
        stop,
    });
}

#[test]
fn resumes_a_stopped_import_asking_only_for_what_it_lacks() {
    // Uninterrupted, for comparison
    let whole = workspace();
    let baseline = fake(None, no_stop());
    let source = Source::Live(Box::new(Counted(baseline.clone())));
    done(import(whole.path(), source, utc(), &|_| {}, no_stop()).unwrap());
    let all = baseline.answered.load(Ordering::SeqCst);
    assert!(all > 30, "{all} requests");

    let dir = workspace();
    let root = dir.path();
    let stop = no_stop();
    let first = fake(Some(12), stop.clone());
    let source = Source::Live(Box::new(Counted(first.clone())));
    let outcome = import(root, source, utc(), &|_| {}, stop).unwrap();
    assert!(matches!(outcome, Outcome::Stopped));
    assert!(
        checkpoint(root).unwrap().is_some(),
        "the checkpoint is kept"
    );
    assert!(
        !root.join("LifeOS.md").exists(),
        "nothing is in the workspace yet"
    );

    let second = fake(None, no_stop());
    let source = Source::Live(Box::new(Counted(second.clone())));
    done(import(root, source, utc(), &|_| {}, no_stop()).unwrap());
    let before = first.answered.load(Ordering::SeqCst);
    let after = second.answered.load(Ordering::SeqCst);
    assert_eq!(before + after, all, "no answer is asked for twice");
    assert!(
        checkpoint(root).unwrap().is_none(),
        "the checkpoint is gone once imported"
    );
    assert_eq!(tree(root), tree(whole.path()));
}

/// A server answering with `script` in turn, then 404, recording each request's path and Authorization header
fn scripted(
    script: Vec<(u16, Option<&'static str>, &'static str)>,
) -> (String, Arc<Mutex<Vec<(String, Option<String>)>>>) {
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
    return (format!("http://127.0.0.1:{port}"), seen);
}

fn header(request: &tiny_http::Request, name: &'static str) -> Option<String> {
    return request
        .headers()
        .iter()
        .find(|h| h.field.equiv(name))
        .map(|h| h.value.to_string());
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
fn notion_server() -> (String, Arc<Mutex<Vec<(String, Option<String>)>>>) {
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
    return (base, seen);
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
    return out;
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
    let dir = workspace();
    done(
        import(
            dir.path(),
            Source::Replay(out.path().to_path_buf()),
            utc(),
            &|_| {},
            no_stop(),
        )
        .unwrap(),
    );
    let local = crate::environment::workspace::local_dir(dir.path()).unwrap();
    for path in files_under(out.path())
        .into_iter()
        .chain(files_under(dir.path()))
        .chain(files_under(&local))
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
        return record(
            out.path(),
            Box::new(http),
            &Start::Shared,
            None,
            fresh,
            &quiet,
        )
        .unwrap();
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

#[test]
fn nests_marks_so_the_markdown_reads_back_as_the_text() {
    struct Plain;
    impl blocks::Cx for Plain {
        fn children(&mut self, _: &str) -> Vec<Value> {
            return Vec::new();
        }
        fn page_link(&mut self, _: &str) -> Option<String> {
            return None;
        }
        fn database_title(&self, _: &str) -> Option<String> {
            return None;
        }
        fn file(&mut self, _: &str, _: &str, _: &str) -> Option<String> {
            return None;
        }
        fn database_block(&mut self, _: &str) -> Option<kioku_markdown::EditBlock> {
            return None;
        }
        fn subpage_block(&mut self, _: &str) -> Option<kioku_markdown::EditBlock> {
            return None;
        }
        fn date(&self, text: &str) -> Option<String> {
            return build::local_date(
                text,
                Zone::Fixed(chrono::FixedOffset::east_opt(3600).unwrap()),
            );
        }
        fn is_template(&self) -> bool {
            return false;
        }
        fn left_out(&mut self, _: &str) {}
    }
    let run = |text: &str, bold: bool, italic: bool, color: &str| {
        json!({ "type": "text", "text": { "content": text }, "plain_text": text,
                "annotations": { "bold": bold, "italic": italic, "color": color } })
    };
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
    ]);
    let content = blocks::rich_text(&mut Plain, &rich);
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
    let text = kioku_markdown::serialize(&edit, "").unwrap().text;
    assert_eq!(
        text,
        "**Bold _and both_** plain, [red]{color=red}at <u>under</u> @2026-12-02T09:30\n"
    );
    let parsed = kioku_markdown::parse(&text);
    assert_eq!(
        kioku_markdown::extract(&parsed).dates[0].value,
        "2026-12-02T09:30"
    );
}

/// Imports a recording of a real workspace, `KIOKU_NOTION_RECORDING`, and checks what it wrote the way the app reads
/// it: every `database.yaml` without diagnostics, every view block, and every relation link naming a row. It prints
/// counts and problems by kind. The recording holds the person's pages, so it stays outside the repository and the
/// test is ignored by default. `KIOKU_NOTION_OUT` keeps the workspace there; `tests/lifeos.rs` and
/// `tests/lifeos_serialize.rs` of `kioku-markdown` then check its pages.
///
/// ```sh
/// KIOKU_NOTION_RECORDING=/path/to/recording cargo test real_recording -- --ignored --nocapture
/// ```
#[test]
#[ignore = "needs KIOKU_NOTION_RECORDING, a recording of a real workspace"]
fn imports_a_real_recording_the_app_reads_without_problems() {
    use crate::modules::database::definition;
    use crate::modules::database::schema::{Kind, Schemas};
    let recorded = PathBuf::from(std::env::var("KIOKU_NOTION_RECORDING").unwrap());
    let kept = std::env::var("KIOKU_NOTION_OUT").ok().map(PathBuf::from);
    let temp = tempfile::tempdir().unwrap();
    let root = kept.clone().unwrap_or(temp.path().to_path_buf());
    if kept.is_some() && root.exists() {
        fs::remove_dir_all(&root).unwrap();
    }
    fs::create_dir_all(&root).unwrap();
    crate::environment::workspace::init(&root).unwrap();
    let source = Source::Replay(recorded);
    let summary = done(import(&root, source, Options::default(), &|_| {}, no_stop()).unwrap());
    println!("{}", serde_json::to_string_pretty(&summary).unwrap());

    let mut problems: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut add = |kind: &str, what: String| {
        problems.entry(kind.to_string()).or_default().push(what);
    };
    let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
    let schemas = Schemas::load(&root).unwrap();
    for folder in schemas.folders() {
        *counts.entry("databases").or_default() += 1;
        let read = schemas.definition(&folder).unwrap();
        let database = definition::database(&folder, &read, &schemas);
        *counts.entry("saved views").or_default() += database.views.len();
        for diagnostic in database.diagnostics {
            add("database.yaml", definition::refusal(&folder, &diagnostic));
        }
    }
    // What views say didn't come over, by its first words
    let mut notes: BTreeMap<String, usize> = BTreeMap::new();
    for path in files_under(&root) {
        let name = crate::modules::files::relative(&root, &path);
        let is_text = name.ends_with(".md") || name.ends_with("database.yaml");
        if !is_text || name.starts_with('.') {
            continue;
        }
        let text = fs::read_to_string(&path).unwrap();
        for (_, note) in text.lines().filter_map(|l| l.split_once("# From Notion: ")) {
            let words: Vec<&str> = note.split(' ').take(4).collect();
            *notes.entry(words.join(" ")).or_default() += 1;
        }
        if !name.ends_with(".md") {
            continue;
        }
        *counts.entry("pages").or_default() += 1;
        for (n, block) in text.split("```kioku-view\n").enumerate().skip(1) {
            // Inside a callout or a quote, its lines start with `>`
            let yaml: String = block
                .split("```")
                .next()
                .unwrap_or_default()
                .lines()
                .map(|mut line| {
                    while let Some(rest) = line.strip_prefix("> ").or(line.strip_prefix('>')) {
                        line = rest;
                    }
                    format!("{line}\n")
                })
                .collect();
            let yaml = yaml.as_str();
            *counts.entry("view blocks").or_default() += 1;
            if let Err(error) = definition::check_block(&schemas, yaml) {
                add("view block", format!("{name} #{n}: {error}"));
            }
        }
        // Relation links name rows of their database
        let Some(schema) = schemas.get(super::super::parent(name.trim_end_matches(".md"))) else {
            continue;
        };
        let (front, _) = crate::modules::pages::frontmatter::parse(&text);
        for property in &schema.properties {
            let Kind::Relation { database, .. } = &property.kind else {
                continue;
            };
            let values = match front.get(&property.name) {
                Some(Value::Array(items)) => items.clone(),
                Some(value) => vec![value.clone()],
                None => continue,
            };
            for value in values {
                *counts.entry("relation links").or_default() += 1;
                let target = value
                    .as_str()
                    .and_then(|v| v.strip_prefix("[["))
                    .and_then(|v| v.strip_suffix("]]"));
                let is_row = target.is_some_and(|t| {
                    root.join(format!("{database}/{t}.md")).is_file()
                        || root.join(format!("{t}.md")).is_file()
                });
                if !is_row {
                    add("relation", format!("{name}: {} → {value}", property.name));
                }
            }
        }
    }
    println!("{counts:?}");
    println!("\nNotes in views:");
    for (note, count) in &notes {
        println!("  {count} {note}");
    }
    for (kind, list) in &problems {
        println!("\n{kind}: {}", list.len());
        for what in list.iter().take(40) {
            println!("  {what}");
        }
    }
}
