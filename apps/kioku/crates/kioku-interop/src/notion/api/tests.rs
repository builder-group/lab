//! The API import against `tests/e2e/fixtures/notion-api`, a made-up workspace written as Notion's API answers it, with
//! every block, mention and property type the import reads, linked views and two related databases. Its output is
//! `golden/`; after a deliberate change, `KIOKU_UPDATE_GOLDEN=1 cargo test -p kioku-interop --features notion-api`
//! writes it again. The app's own test imports the same fixture with Kioku's database engine against these files.

use super::client::Limiter;
use super::store::{Request, Store};
use super::*;
use crate::stage::Summary;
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

/// Kioku's database engine as far as the fixture needs it: every formula reads
pub(crate) struct Stand;

impl Rules for Stand {
    fn check_formula(&self, _: &str) -> Result<(), String> {
        Ok(())
    }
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
    assert_eq!((summary.pages, summary.databases, summary.rows), (4, 8, 12));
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

    // Pages whose frontmatter reads back as YAML, and whose synced originals have the anchors the app makes from
    // their blocks, a view's name or the words in its columns among them
    for (name, bytes) in &written {
        if name.ends_with(".md") {
            let text = String::from_utf8(bytes.clone()).unwrap();
            let document = kioku_markdown::parse(&text);
            let mut taken = Vec::new();
            for block in kioku_markdown::walk(&document.blocks) {
                let Some(anchor) = kioku_markdown::anchor_of(block) else {
                    continue;
                };
                let is_synced = matches!(&block.kind,
                    kioku_markdown::BlockKind::Container { name: kind, .. } if kind == blocks::SYNCED);
                if is_synced {
                    let (words, _) = kioku_format::anchors::words_of(block);
                    let made = kioku_format::anchors::new_id(&words, blocks::SYNCED, &taken);
                    assert_eq!(anchor.id, made, "{name}'s synced block");
                }
                taken.push(anchor.id.clone());
            }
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
    /// File names whose download fails, and why
    refused: Vec<(&'static str, ApiError)>,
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
        let name = blocks::file_name_of(url);
        if let Some((_, error)) = self.refused.iter().find(|(n, _)| *n == name) {
            return Err(error.clone());
        }
        Ok(format!("file {name}").into_bytes())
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
    fake_refusing(stop_after, stop, Vec::new())
}

/// Notion's answer for a file it holds that won't download
fn forbidden() -> ApiError {
    ApiError::Status {
        status: 403,
        code: "download_failed".to_string(),
        message: "the file answered 403".to_string(),
    }
}

fn fake_refusing(
    stop_after: Option<usize>,
    stop: Arc<AtomicBool>,
    refused: Vec<(&'static str, ApiError)>,
) -> Arc<Fake> {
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
        refused,
    })
}

#[test]
fn lists_each_file_that_couldnt_be_downloaded_with_why_also_after_a_resume() {
    let one_thread = || Options {
        threads: 1,
        ..utc()
    };
    let workspace = Workspace::new();
    let stop = no_stop();
    // Stopped once the root page's blocks, naming `lost.png`, are recorded
    let first = fake_refusing(Some(12), stop.clone(), vec![("lost.png", forbidden())]);
    let source = Source::Live(Box::new(Counted(first)));
    assert!(workspace.import(source, one_thread(), stop).is_none());

    // The resumed run reuses the answer naming the file, so it doesn't download it again
    let second = fake(None, no_stop());
    let source = Source::Live(Box::new(Counted(second)));
    workspace.import(source, one_thread(), no_stop()).unwrap();
    let report = fs::read_to_string(workspace.root().join(REPORT_FILE)).unwrap();
    assert!(
        report.contains("| Files that couldn't be downloaded | 1 |"),
        "{report}"
    );
    assert!(
        report.contains(
            "- lost.png in `life-hub`: Notion answered 403 download_failed: the file answered 403\n"
        ),
        "{report}"
    );
}

#[test]
fn says_why_a_file_from_another_site_couldnt_be_downloaded_and_notion_s_own_as_notion_s() {
    let refused = vec![
        ("lost.png", ApiError::Unreached(Unreached::Timeout)),
        ("leaf.png", ApiError::Unreached(Unreached::Refused)),
    ];
    let workspace = Workspace::new();
    let fake = fake_refusing(None, no_stop(), refused);
    workspace
        .import(Source::Live(Box::new(Counted(fake))), utc(), no_stop())
        .unwrap();
    let report = fs::read_to_string(workspace.root().join(REPORT_FILE)).unwrap();
    assert!(
        report.contains(
            "- lost.png in `life-hub`: Couldn't reach Notion: it didn't answer in time\n"
        ),
        "{report}"
    );
    assert!(
        report.contains(
            "- cover in `life-hub/weekly-review`: images.example.com refused the connection\n"
        ),
        "{report}"
    );

    let site = "files.example.com";
    let answered = ApiError::Status {
        status: 404,
        code: "download_failed".to_string(),
        message: "the file answered 404".to_string(),
    };
    assert_eq!(answered.at_site(site), "files.example.com answered 404");
    let not_found = ApiError::Unreached(Unreached::NotFound);
    assert_eq!(not_found.at_site(site), "files.example.com wasn't found");
    let late = ApiError::Unreached(Unreached::Timeout);
    assert_eq!(
        late.at_site(site),
        "files.example.com didn't answer in time"
    );
}

#[test]
fn tells_a_refused_connection_from_a_host_without_an_address() {
    // A port nothing listens on, once the server that held it is gone
    let port = {
        let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
        server.server_addr().to_ip().unwrap().port()
    };
    let http = Http::new(
        Secret::new("secret_download_test"),
        "http://127.0.0.1:1",
        50.0,
        no_stop(),
    );
    let refused = http
        .download(&format!("http://127.0.0.1:{port}/a.png"))
        .unwrap_err();
    assert_eq!(refused, ApiError::Unreached(Unreached::Refused));
    let unknown = http.download("http://nowhere.invalid/a.png").unwrap_err();
    assert_eq!(unknown, ApiError::Unreached(Unreached::NotFound));
    assert_eq!(
        unknown.to_string(),
        "Couldn't reach Notion: its address wasn't found"
    );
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
                )
                .replace(
                    "https://images.example.com/",
                    &format!("{files_base}/elsewhere/"),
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
    assert_eq!(summary["pages"], json!(23), "{summary}");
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
    assert_eq!(summary["pages"], json!(23), "{summary}");
    let whole = seen.lock().unwrap().len();

    // Another run asks for the lists of what exists and reuses pages, blocks and files
    let summary = run(false);
    assert_eq!(summary["pages"], json!(23), "{summary}");
    let asked: Vec<String> = seen.lock().unwrap()[whole..]
        .iter()
        .map(|(url, _)| url.clone())
        .collect();
    assert!(asked.iter().any(|url| url == "/v1/search"), "{asked:?}");
    assert!(
        asked
            .iter()
            .all(|url| url == "/v1/search" || url.ends_with("/query") || url.contains("/queries")),
        "{asked:?}"
    );

    // --fresh asks for everything again, files included
    let before = seen.lock().unwrap().len();
    let summary = run(true);
    assert_eq!(summary["pages"], json!(23), "{summary}");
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
fn paragraph_text(cx: &mut dyn blocks::Cx, rich: &Value) -> String {
    let content = blocks::rich_text(cx, rich);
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

/// `Plain` with one page the import has, `garden-plan.md` by its Notion id `…0099`
struct OnePage;
impl blocks::Cx for OnePage {
    fn children(&mut self, block: &str) -> Vec<Value> {
        Plain.children(block)
    }
    fn page_link(&mut self, page: &str) -> Option<String> {
        (page == "10000000000000000000000000000099").then(|| "garden-plan".to_string())
    }
    fn database_title(&self, database: &str) -> Option<String> {
        Plain.database_title(database)
    }
    fn file(&mut self, key: &str, url: &str, name: &str) -> Option<String> {
        Plain.file(key, url, name)
    }
    fn database_block(&mut self, database: &str) -> Option<kioku_markdown::EditBlock> {
        Plain.database_block(database)
    }
    fn subpage_block(&mut self, page: &str) -> Option<kioku_markdown::EditBlock> {
        Plain.subpage_block(page)
    }
    fn date(&self, text: &str) -> Option<crate::notion::values::DateValue> {
        Plain.date(text)
    }
    fn is_template(&self) -> bool {
        false
    }
    fn left_out(&mut self, _: &str) {}
}

#[test]
fn a_title_keeps_its_date_and_page_mentions_as_the_texts_and_drops_its_formatting() {
    let rich = json!([
        run("Review ", true, false, "default"),
        { "type": "text", "text": { "content": "of" }, "plain_text": "of", "annotations": { "code": true } },
        run(" ", false, false, "default"),
        { "type": "mention", "plain_text": "Garden plan",
          "mention": { "type": "page", "page": { "id": "10000000-0000-0000-0000-000000000099" } } },
        run(" for ", false, false, "default"),
        { "type": "mention", "plain_text": "@December 3, 2026",
          "mention": { "type": "date", "date": { "start": "2026-12-03", "end": null } } }
    ]);
    let written = kioku_format::title::written_from(&blocks::rich_text(&mut OnePage, &rich));
    assert_eq!(written, "Review of [[garden-plan]] for @2026-12-03");
    // A page the import doesn't have is its text, since a title holds no link to Notion, and a title that holds text alone is escaped as text
    let rich = json!([
        { "type": "mention", "plain_text": "Elsewhere",
          "mention": { "type": "page", "page": { "id": "10000000-0000-0000-0000-000000000098" } } },
        run(" *draft*", false, false, "default")
    ]);
    let written = kioku_format::title::written_from(&blocks::rich_text(&mut OnePage, &rich));
    assert_eq!(written, "Elsewhere \\*draft\\*");
}

#[test]
fn a_text_link_to_a_page_keeps_its_text_as_the_label_and_the_next_runs_space_outside() {
    let linked = |text: &str| {
        json!({ "type": "text", "plain_text": text, "annotations": { "bold": false },
                "text": { "content": text, "link": { "url": "/10000000000000000000000000000099" } } })
    };
    // Brackets are the label's own characters, and the bold run's leading space stays between the two
    let rich = json!([
        linked("[T]"),
        run(" “Water the beans at dawn.”", true, false, "default")
    ]);
    let text = paragraph_text(&mut OnePage, &rich);
    assert_eq!(
        text,
        "[[garden-plan|\\[T\\]]] **“Water the beans at dawn.”**\n"
    );
    let parsed = kioku_markdown::parse(&text);
    let kioku_markdown::BlockKind::Paragraph { content, .. } = &parsed.blocks[0].kind else {
        panic!("a paragraph");
    };
    let kioku_markdown::InlineKind::WikiLink { children, .. } = &content[0].kind else {
        panic!("a page link: {content:?}");
    };
    assert_eq!(kioku_markdown::plain_text(children), "[T]");
    // Spaces at a linked text's edges go outside the link, and a `|` stays in the label
    let rich = json!([
        run("See", false, false, "default"),
        linked(" beds | rows "),
        run("now", false, false, "default")
    ]);
    assert_eq!(
        paragraph_text(&mut OnePage, &rich),
        "See [[garden-plan|beds | rows]] now\n"
    );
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
    let text = paragraph_text(&mut Plain, &rich);
    assert_eq!(
        text,
        "**Bold _and both_** plain, [red]{color=red}at<u> under </u>@2026-12-02T09:30, @2026-12-02T00:00/2026-12-03T11:00\n"
    );
    let parsed = kioku_markdown::parse(&text);
    assert_eq!(
        kioku_markdown::extract(&parsed).dates[0].value,
        "2026-12-02T09:30"
    );
}

#[test]
fn keeps_the_space_at_the_end_of_colored_and_linked_text_and_drops_color_around_nothing() {
    let linked = json!({ "type": "text", "plain_text": "the map ", "annotations": { "color": "default" },
        "text": { "content": "the map ", "link": { "url": "https://example.com/map" } } });
    let rich = json!([
        run("Sow ", true, false, "green"),
        run("the ", false, false, "red"),
        run("beans", false, false, "default"),
        run(" ", false, false, "blue"),
        run("by", false, false, "default"),
        run(" noon", false, false, "gray_background"),
        run(", see ", false, false, "default"),
        linked,
        run("first", false, false, "default"),
    ]);
    assert_eq!(
        paragraph_text(&mut Plain, &rich),
        "[**Sow**]{color=green} [the]{color=red} beans by[ noon]{background=gray}, see [the map ](https://example.com/map)first\n"
    );
}

#[test]
fn links_and_mentions_of_pages_the_import_lacks_stay_links_to_notion() {
    let id = "1000000000000000000000000000009a";
    let dashed = "10000000-0000-0000-0000-00000000009a";
    let linked = |url: String| {
        json!([{ "type": "text", "plain_text": "Plan", "annotations": {},
                 "text": { "content": "Plan", "link": { "url": url } } }])
    };
    let kept = format!("[Plan](https://www.notion.so/{id})\n");
    assert_eq!(
        paragraph_text(&mut Plain, &linked(format!("/{id}"))),
        kept,
        "a link within Notion, which the API writes as a path"
    );
    let elsewhere = "https://example.com/plan".to_string();
    assert_eq!(
        paragraph_text(&mut Plain, &linked(elsewhere)),
        "[Plan](https://example.com/plan)\n"
    );
    for kind in ["page", "database"] {
        let rich = json!([{ "type": "mention", "plain_text": "Plan",
            "mention": { "type": kind, kind: { "id": dashed } } }]);
        assert_eq!(
            paragraph_text(&mut Plain, &rich),
            kept,
            "a mentioned {kind}"
        );
    }
    let block =
        json!({ "type": "link_to_page", "link_to_page": { "type": "page_id", "page_id": dashed } });
    let edit = kioku_markdown::EditDocument {
        frontmatter: None,
        blocks: blocks::blocks(&mut Plain, &[block]),
    };
    assert_eq!(
        kioku_markdown::serialize(&edit, "").unwrap().text,
        format!("https://www.notion.so/{id}\n")
    );
}

/// A recording of a workspace with these pages, each `(id, title, parent)`, the blocks of each, and these databases,
/// each a data source by its container's id, both as Notion's API answers them
fn made_up(
    pages: &[(&str, &str, Value)],
    blocks: &[(&str, Value)],
    databases: &[(Value, Value)],
    rows: &[Value],
) -> tempfile::TempDir {
    let list = |results: Value| json!({ "object": "list", "results": results, "has_more": false, "next_cursor": null });
    let get = |path: String, response: Value| json!({ "method": "GET", "path": path, "response": response });
    let text = |text: &str| json!([{ "type": "text", "text": { "content": text }, "plain_text": text, "annotations": {} }]);
    let page = |id: &str, title: &str, parent: &Value| {
        json!({ "object": "page", "id": id, "parent": parent,
                "properties": { "title": { "id": "title", "type": "title", "title": text(title) } } })
    };
    let mut found: Vec<Value> = pages.iter().map(|(id, t, p)| page(id, t, p)).collect();
    found.extend(databases.iter().map(|(_, source)| source.clone()));
    found.extend(rows.iter().cloned());
    let mut out = vec![
        json!({ "method": "POST", "path": "/v1/search", "body": {}, "response": list(json!(found)) }),
    ];
    let with_blocks = |id: &str| blocks.iter().find(|(page, _)| *page == id);
    let row_ids = rows.iter().filter_map(|row| row["id"].as_str());
    for id in pages.iter().map(|(id, ..)| *id).chain(row_ids) {
        let children = with_blocks(id).map_or(json!([]), |(_, blocks)| blocks.clone());
        out.push(get(format!("/v1/blocks/{id}/children"), list(children)));
    }
    for (container, source) in databases {
        let id = container["id"].as_str().unwrap();
        let source_id = source["id"].as_str().unwrap();
        out.push(get(format!("/v1/databases/{id}"), container.clone()));
        out.push(get(format!("/v1/data_sources/{source_id}"), source.clone()));
        out.push(json!({ "method": "GET", "path": "/v1/views", "query": { "database_id": id }, "response": list(json!([])) }));
        let of_source: Vec<&Value> = rows
            .iter()
            .filter(|row| row["parent"]["data_source_id"] == source["id"])
            .collect();
        out.push(json!({ "method": "POST", "path": format!("/v1/data_sources/{source_id}/query"),
            "body": { "sorts": [{ "timestamp": "created_time", "direction": "ascending" }] }, "response": list(json!(of_source)) }));
        out.push(get(
            format!("/v1/data_sources/{source_id}/templates"),
            json!({ "templates": [], "has_more": false }),
        ));
    }
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("exchanges.json"), json!(out).to_string()).unwrap();
    dir
}

/// A workspace imported from such a recording
fn imported(recorded: tempfile::TempDir) -> Workspace {
    let workspace = Workspace::new();
    let source = Source::Replay(recorded.path().to_path_buf());
    workspace.import(source, utc(), no_stop()).unwrap();
    workspace
}

/// A database of the page `page`, its container titled `titles.0` with the icon `icons.0`, and its data source titled
/// `titles.1` with the icon `icons.1`
fn database_of(n: usize, page: &str, titles: (&str, &str), icons: (&str, &str)) -> (Value, Value) {
    let id = format!("2000000000000000000000000000000{n}");
    let source = format!("3000000000000000000000000000000{n}");
    let icon = |emoji: &str| match emoji {
        "" => Value::Null,
        emoji => json!({ "type": "emoji", "emoji": emoji }),
    };
    let text = |text: &str| json!([{ "type": "text", "plain_text": text }]);
    (
        json!({ "object": "database", "id": id, "title": text(titles.0), "icon": icon(icons.0), "is_inline": false,
                "parent": { "type": "page_id", "page_id": page }, "data_sources": [{ "id": source }] }),
        json!({ "object": "data_source", "id": source, "title": text(titles.1), "icon": icon(icons.1),
                "parent": { "type": "database_id", "database_id": id },
                "properties": { "Name": { "id": "title", "name": "Name", "type": "title", "title": {} } } }),
    )
}

#[test]
fn a_database_keeps_its_own_title_and_icon_and_takes_its_pages_place_only_by_that_title() {
    let daily = "10000000000000000000000000000001";
    let weekly = "10000000000000000000000000000002";
    let top = json!({ "type": "workspace", "workspace": true });
    let child = |n: usize| json!([{ "object": "block", "id": format!("2000000000000000000000000000000{n}"), "type": "child_database", "child_database": {} }]);
    let workspace = imported(made_up(
        &[(daily, "Daily", top.clone()), (weekly, "Weekly", top)],
        &[(daily, child(1)), (weekly, child(2))],
        &[
            // As of a database renamed and given a new icon, whose container keeps what it had
            database_of(1, daily, ("", "Daily (DB)"), ("🔋", "📅")),
            database_of(2, weekly, ("Weekly (old)", "Weekly"), ("🌮", "")),
        ],
        &[],
    ));
    let root = workspace.root();
    let read =
        |path: &str| fs::read_to_string(root.join(path)).unwrap_or_else(|e| panic!("{path}: {e}"));
    let database = read("daily/daily-db/database.yaml");
    assert!(
        database.starts_with("title: Daily (DB)\nicon: 📅\n"),
        "{database}"
    );
    let page = read("daily.md");
    assert!(page.starts_with("---\ntitle: Daily\n"), "{page}");
    assert!(page.contains("database: daily/daily-db\n"), "{page}");
    // The page of its title is the database, which has an icon of its container's where it has none
    let database = read("weekly/database.yaml");
    assert!(
        database.starts_with("title: Weekly\nicon: 🌮\n"),
        "{database}"
    );
    assert!(!root.join("weekly.md").exists());
}

#[test]
fn a_databases_title_keeps_its_mentions_as_a_pages_does() {
    let page = "10000000000000000000000000000001";
    let top = json!({ "type": "workspace", "workspace": true });
    let (container, mut source) = database_of(1, page, ("Log", ""), ("", ""));
    source["title"] = json!([
        run("Log of ", true, false, "default"),
        { "type": "mention", "plain_text": "Garden", "mention": { "type": "page", "page": { "id": page } } },
        run(" from ", false, false, "default"),
        { "type": "mention", "plain_text": "2026-12-03",
          "mention": { "type": "date", "date": { "start": "2026-12-03", "end": null } } }
    ]);
    let workspace = imported(made_up(
        &[(page, "Garden", top)],
        &[],
        &[(container, source)],
        &[],
    ));
    let path = "garden/log-of-garden-from-2026-12-03/database.yaml";
    let database = fs::read_to_string(workspace.root().join(path)).unwrap();
    assert!(
        database.starts_with("title: Log of [[garden]] from @2026-12-03\n"),
        "{database}"
    );
}

#[test]
fn the_report_counts_each_thing_that_isnt_as_in_notion() {
    let page = "10000000000000000000000000000001";
    let (mut container, mut source) = database_of(1, page, ("Tasks", "Tasks"), ("", ""));
    container["description"] = json!([{ "plain_text": "What to do" }]);
    let property = |id: &str, kind: &str, description: &str| json!({ "id": id, "type": kind, kind: {}, "description": description });
    source["properties"] = json!({
        "Task": property("title", "title", ""),
        "Name": property("n", "rich_text", "Who it is for"),
        "Who": property("w", "people", ""),
        "Made by": property("m", "created_by", ""),
        "Number": property("u", "unique_id", ""),
        "Where": property("p", "place", ""),
        "Stage": { "id": "s", "type": "select", "select": { "options": [{ "name": "A", "description": "First" }] } },
    });
    let run = |text: &str, bold: bool| json!({ "type": "text", "plain_text": text, "annotations": { "bold": bold, "color": "default" } });
    let row = json!({ "object": "page", "id": "40000000000000000000000000000001",
        "parent": { "type": "data_source_id", "data_source_id": source["id"] },
        "properties": {
            "Task": { "type": "title", "title": [run("Rake", false), { "type": "mention", "plain_text": "Garden",
                "mention": { "type": "page", "page": { "id": "90000000000000000000000000000001" } } }] },
            "Name": { "type": "rich_text", "rich_text": [run("Ada", true)] },
        } });
    let block = |kind: &str, content: Value| json!({ "object": "block", "id": "70000000000000000000000000000001", "type": kind, kind: content });
    let blocks = json!([
        block("code", json!({ "rich_text": [run("ls", false)], "caption": [run("Lists", false)], "language": "shell" })),
        block("paragraph", json!({ "rich_text": [] })),
        block("paragraph", json!({ "rich_text": [run("Rake", false)] })),
        { "object": "block", "id": container["id"], "type": "child_database", "child_database": {} },
    ]);
    let workspace = imported(made_up(
        &[(
            page,
            "Garden",
            json!({ "type": "page_id", "page_id": "90000000000000000000000000000002" }),
        )],
        &[(page, blocks)],
        &[(container, source)],
        &[row],
    ));
    let report = fs::read_to_string(workspace.root().join(REPORT_FILE)).unwrap();
    let changed = report
        .split("## Changed or left out\n")
        .nth(1)
        .unwrap_or(&report);
    let changed = changed.split("\nA comment above").next().unwrap();
    assert_eq!(
        changed,
        "
### Pages

- Captions of code, left out: 1
- Mentions in titles and text properties of pages that weren't imported, now text: 1
- Pages and databases now at the top, since the page they are in wasn't imported: 1

### Databases

- Created by and Last edited by properties, now text: 1
- Descriptions of databases, left out: 1
- Descriptions of options, left out: 1
- Descriptions of properties, left out: 1
- ID properties, now text: 1
- People properties, now a multi-select of their names: 1
- Place properties, now text: 1
- Properties called Name or Title beside the title, with (Notion) after it: 1
- Title columns with a name of their own, now called Name: 1
- Values of text properties with formatting or links to the web, now plain text: 1

### Views

- Full-page databases in a page, a link in Notion and now their first view: 1
"
    );
}

#[test]
fn a_text_property_keeps_its_date_and_page_mentions_and_everything_else_as_text() {
    let page = "10000000000000000000000000000001";
    let (container, mut source) = database_of(1, page, ("Tasks", "Tasks"), ("", ""));
    source["properties"] = json!({
        "Task": { "id": "title", "type": "title", "title": {} },
        "Note": { "id": "n", "type": "rich_text", "rich_text": {} },
    });
    let mention = |text: &str, mention: Value| json!({ "type": "mention", "plain_text": text, "mention": mention });
    let row = json!({ "object": "page", "id": "40000000000000000000000000000001",
        "parent": { "type": "data_source_id", "data_source_id": source["id"] },
        "properties": {
            "Task": { "type": "title", "title": [run("Rake", false, false, "default")] },
            "Note": { "type": "rich_text", "rich_text": [
                run("Not [[x]] *but*", true, false, "default"),
                mention("Garden", json!({ "type": "page", "page": { "id": page } })),
                run(" on\n", false, false, "default"),
                mention("2026-12-03", json!({ "type": "date", "date": { "start": "2026-12-03", "end": null } })),
            ] },
        } });
    let workspace = imported(made_up(
        &[(
            page,
            "Garden",
            json!({ "type": "workspace", "workspace": true }),
        )],
        &[(
            page,
            json!([{ "object": "block", "id": container["id"], "type": "child_database", "child_database": {} }]),
        )],
        &[(container, source)],
        &[row],
    ));
    let row = fs::read_to_string(workspace.root().join("garden/tasks/rake.md")).unwrap();
    let (properties, _) = kioku_format::frontmatter::parse(&row);
    assert_eq!(
        properties["Note"],
        "Not \\[[x]] *but*[[garden]] on\n@2026-12-03"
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

    let text = paragraph_text(&mut Plain, &rich);

    // Breaks at a bold run's edges go outside it, and those at the paragraph's end have nothing to break before
    assert_eq!(
        text,
        "Goal: a quiet garden\\\n**Today:** sow the beans\\\n**This week:**\\\nweed\n"
    );
}

#[test]
fn keeps_the_empty_lines_between_blocks_without_their_color() {
    let block = |kind: &str, text: &str, color: &str| {
        let rich = match text {
            "" => json!([]),
            _ => json!([run(text, false, false, "default")]),
        };
        json!({ "type": kind, kind: { "rich_text": rich, "color": color } })
    };
    let list = [
        block("paragraph", "Beans", "default"),
        block("paragraph", "", "red"),
        block("paragraph", " ", "default"),
        block("numbered_list_item", "Dig", "default"),
        block("paragraph", "", "default"),
        block("numbered_list_item", "Sow", "default"),
        block("paragraph", "", "default"),
    ];

    let edit = kioku_markdown::EditDocument {
        frontmatter: None,
        blocks: blocks::blocks(&mut Plain, &list),
    };

    assert_eq!(
        kioku_markdown::serialize(&edit, "").unwrap().text,
        "Beans\n\n\n\n1. Dig\n\n\n1. Sow\n"
    );
}
