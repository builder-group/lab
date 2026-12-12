//! The pages of apps' frames, served on Kioku's loopback server (`link_previews::player`) under `/app/<token>/`, and
//! the runtime every app's page gets under `/_kioku/`.
//!
//! The window frames `/app/<token>/?entry=<page>`, a **shell** of Kioku's whose policy lets it frame only that
//! app's pages. The shell's script frames the entry in `<iframe sandbox="allow-scripts">`, an opaque origin, and hands
//! it the window's message port. So the app's page can't reach the window, its storage or Rust, can't load or send
//! anything but its own files (`connect-src 'none'`), and can't navigate its frame to another site, since the
//! shell's `frame-src` refuses it. A token stands for one app of one workspace for this run, so a page on the web
//! can't name one.
//!
//! A job runs in the same shell, framing `.job/<entry>`: a page of Kioku's with the runtime alone, which imports the
//! job's module and calls its default export with `kioku`. The path starts with a hidden name, which no file of an
//! app can have, and is served only for a job's `entry` of an allowed app.

use super::approvals::ApprovalState;
use kioku_format::apps::is_relative_path;
use percent_encoding::percent_decode_str;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};

/// The runtime every app's page loads first, which makes `kioku`, see `runtime/kioku-app.d.ts`
const APP_JS: &str = include_str!("runtime/app.js");
/// Kioku's design tokens and its look of plain elements, so an app looks like Kioku without trying
const APP_CSS: &str = include_str!("runtime/app.css");
/// The shell's script: frames the app's page and hands it the window's port
const SHELL_JS: &str = include_str!("runtime/shell.js");

/// What an app's page gets before its own head, the runtime's look and script
pub const INJECTED: &str =
    "<link rel=\"stylesheet\" href=\"/_kioku/app.css\"><script src=\"/_kioku/app.js\"></script>";

/// The folder a job's page is served under, `/app/<token>/.job/<entry>`
pub const JOB_PATH: &str = ".job";

/// The app a token stands for
#[derive(Debug, Clone, PartialEq, Eq)]
struct Served {
    root: PathBuf,
    id: String,
}

/// The loopback server's origin, once it listens
static ORIGIN: std::sync::OnceLock<String> = std::sync::OnceLock::new();

/// Notes the loopback server's origin, `http://127.0.0.1:<port>`, once it started
pub fn listening(origin: &str) {
    let _ = ORIGIN.set(origin.to_string());
}

/// The address the window frames the app `id`'s page `entry` at, `None` while the loopback server isn't running
pub fn frame_url(root: &Path, id: &str, entry: &str) -> Option<String> {
    let origin = ORIGIN.get()?;
    let entry = percent_encoding::utf8_percent_encode(entry, percent_encoding::NON_ALPHANUMERIC);
    return Some(format!("{origin}/app/{}/?entry={entry}", token(root, id)));
}

static TOKENS: LazyLock<Mutex<HashMap<String, Served>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static MADE: AtomicU64 = AtomicU64::new(0);

/// The token of the app `id` of the workspace at `root`, the same for this run
pub fn token(root: &Path, id: &str) -> String {
    let root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    let served = Served {
        root,
        id: id.to_string(),
    };
    let mut tokens = TOKENS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((token, _)) = tokens.iter().find(|(_, s)| **s == served) {
        return token.clone();
    }
    let mut hash = sha1_smol::Sha1::new();
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    hash.update(&nanos.to_le_bytes());
    hash.update(&std::process::id().to_le_bytes());
    hash.update(&MADE.fetch_add(1, Ordering::Relaxed).to_le_bytes());
    hash.update(served.root.to_string_lossy().as_bytes());
    hash.update(id.as_bytes());
    hash.update(&(&served as *const Served as usize).to_le_bytes());
    let token = hash.digest().to_string();
    tokens.insert(token.clone(), served);
    return token;
}

/// An answer: its status, body and headers
pub type Answer = (u16, Vec<u8>, Vec<(&'static str, String)>);

/// The answer to a request for `url`, a path from `/`, on the server at `origin`, `http://127.0.0.1:<port>`, whose
/// pages `ancestors` may frame; `None` for a path that isn't an app's or the runtime's
pub fn answer(url: &str, origin: &str, ancestors: &[String]) -> Option<Answer> {
    if let Some(name) = url.strip_prefix("/_kioku/") {
        let name = name.split(['?', '#']).next().unwrap_or_default();
        let (body, kind) = match name {
            "app.js" => (APP_JS, "text/javascript; charset=utf-8"),
            "app.css" => (APP_CSS, "text/css; charset=utf-8"),
            "shell.js" => (SHELL_JS, "text/javascript; charset=utf-8"),
            _ => return Some(not_found()),
        };
        let headers = vec![
            ("Content-Type", kind.to_string()),
            ("Access-Control-Allow-Origin", "*".to_string()),
            ("X-Content-Type-Options", "nosniff".to_string()),
            ("Cache-Control", "no-store".to_string()),
        ];
        return Some((200, body.as_bytes().to_vec(), headers));
    }
    let rest = url.strip_prefix("/app/")?;
    let (token, path) = rest.split_once('/').unwrap_or((rest, ""));
    let served = TOKENS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(token)
        .cloned();
    let Some(served) = served else {
        return Some(not_found());
    };
    let (path, query) = path.split_once('?').unwrap_or((path, ""));
    let path = path.split('#').next().unwrap_or_default();
    if path.is_empty() {
        return Some(shell(token, query, origin, ancestors));
    }
    if let Some(entry) = path
        .strip_prefix(JOB_PATH)
        .and_then(|rest| rest.strip_prefix('/'))
    {
        return Some(job_page(&served, token, entry, origin, ancestors).unwrap_or_else(not_found));
    }
    return Some(file(&served, token, path, origin, ancestors).unwrap_or_else(not_found));
}

/// The page a job runs in: the runtime alone, which sees `/.job/` in its address and runs the module `entry`, while
/// the app is allowed and `entry` is one of its jobs'
fn job_page(
    served: &Served,
    token: &str,
    entry: &str,
    origin: &str,
    ancestors: &[String],
) -> Option<Answer> {
    let entry = percent_decode_str(entry).decode_utf8().ok()?;
    let info = super::info(&served.root, &served.id)?;
    if info.approval.state != ApprovalState::Allowed {
        return None;
    }
    let is_job = info
        .manifest
        .as_ref()
        .is_some_and(|m| m.jobs.iter().any(|j| j.entry == entry));
    if !is_job {
        return None;
    }
    let html = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\">{INJECTED}</head><body></body></html>"
    );
    let headers = vec![
        ("Content-Type", "text/html; charset=utf-8".to_string()),
        (
            "Content-Security-Policy",
            app_policy(origin, token, ancestors),
        ),
        ("X-Content-Type-Options", "nosniff".to_string()),
        ("Cache-Control", "no-store".to_string()),
        ("Referrer-Policy", "no-referrer".to_string()),
    ];
    return Some((200, html.into_bytes(), headers));
}

fn not_found() -> Answer {
    return (
        404,
        b"Not found".to_vec(),
        vec![("Content-Type", "text/plain; charset=utf-8".to_string())],
    );
}

/// The shell framing the app's page, which may frame only the app's pages and be framed only by the window
fn shell(token: &str, query: &str, origin: &str, ancestors: &[String]) -> Answer {
    let has_entry = query
        .split('&')
        .any(|pair| pair.starts_with("entry=") && pair.len() > "entry=".len());
    if !has_entry {
        return not_found();
    }
    let html = "<!doctype html><html><head><meta charset=\"utf-8\"><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;border:0;width:100%;height:100%}</style><script src=\"/_kioku/shell.js\"></script></head><body></body></html>";
    let policy = format!(
        "default-src 'none'; script-src {origin}/_kioku/; style-src 'unsafe-inline'; frame-src {origin}/app/{token}/; frame-ancestors {}",
        ancestors.join(" ")
    );
    let headers = vec![
        ("Content-Type", "text/html; charset=utf-8".to_string()),
        ("Content-Security-Policy", policy),
        ("X-Content-Type-Options", "nosniff".to_string()),
        ("Cache-Control", "no-store".to_string()),
        ("Referrer-Policy", "no-referrer".to_string()),
    ];
    return (200, html.as_bytes().to_vec(), headers);
}

/// The policy of every file of an app: its own files and the runtime, nothing to reach out to, framed only by the shell
/// in the window. `frame-ancestors` holds for every frame above, so it names the window's origins beside the shell's.
pub fn app_policy(origin: &str, token: &str, ancestors: &[String]) -> String {
    let own = format!("{origin}/app/{token}/");
    let runtime = format!("{origin}/_kioku/");
    return format!(
        "default-src 'none'; script-src {own} {runtime}; style-src {own} {runtime} 'unsafe-inline'; img-src {own} data: blob:; font-src {own} {runtime} data:; media-src {own} data: blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors {origin} {}",
        ancestors.join(" ")
    );
}

/// One of the app's files, while the app may run; `None` for a path outside its folder, hidden or a link, and while
/// the person hasn't allowed it as it is now
fn file(
    served: &Served,
    token: &str,
    path: &str,
    origin: &str,
    ancestors: &[String],
) -> Option<Answer> {
    let path = percent_decode_str(path).decode_utf8().ok()?;
    if !is_relative_path(&path) {
        return None;
    }
    let info = super::info(&served.root, &served.id)?;
    if !matches!(
        info.approval.state,
        ApprovalState::Allowed | ApprovalState::NeedsNothing
    ) {
        return None;
    }
    let folder = super::folder_of(&served.root, &served.id);
    let full = folder.join(path.as_ref());
    // Not through a link, which could lead out of the app's folder
    let mut at = folder.clone();
    for part in path.split('/') {
        at = at.join(part);
        if std::fs::symlink_metadata(&at)
            .ok()?
            .file_type()
            .is_symlink()
        {
            return None;
        }
    }
    let bytes = std::fs::read(&full).ok()?;
    let kind = content_type(&path);
    let body = if kind.starts_with("text/html") {
        inject(&String::from_utf8_lossy(&bytes)).into_bytes()
    } else {
        bytes
    };
    let headers = vec![
        ("Content-Type", kind.to_string()),
        (
            "Content-Security-Policy",
            app_policy(origin, token, ancestors),
        ),
        ("Access-Control-Allow-Origin", "*".to_string()),
        ("X-Content-Type-Options", "nosniff".to_string()),
        ("Cache-Control", "no-store".to_string()),
        ("Referrer-Policy", "no-referrer".to_string()),
    ];
    return Some((200, body, headers));
}

/// The app's page with the runtime's look and script first in its head, or first in the page without one
pub fn inject(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let mut from = 0;
    while let Some(found) = lower[from..].find("<head") {
        let at = from + found;
        let after = lower.as_bytes().get(at + 5).copied();
        if matches!(after, Some(b'>' | b' ' | b'\t' | b'\n' | b'\r' | b'/')) {
            if let Some(close) = lower[at..].find('>') {
                let end = at + close + 1;
                return format!("{}{INJECTED}{}", &html[..end], &html[end..]);
            }
        }
        from = at + 5;
    }
    return format!("{INJECTED}{html}");
}

fn content_type(path: &str) -> &'static str {
    let extension = path
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    return match extension.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const ORIGIN: &str = "http://127.0.0.1:4000";

    fn header<'a>(answer: &'a Answer, name: &str) -> Option<&'a str> {
        return answer
            .2
            .iter()
            .find(|(n, _)| *n == name)
            .map(|(_, v)| v.as_str());
    }

    #[test]
    fn injects_the_runtime_first_in_the_head() {
        assert_eq!(
            inject("<!doctype html><html><HEAD lang=en><title>x</title></head>"),
            format!("<!doctype html><html><HEAD lang=en>{INJECTED}<title>x</title></head>")
        );
        assert_eq!(
            inject("<header>hi</header>"),
            format!("{INJECTED}<header>hi</header>")
        );
        assert_eq!(inject("<p>Hi</p>"), format!("{INJECTED}<p>Hi</p>"));
    }

    #[test]
    fn serves_an_apps_files_behind_its_token_with_a_strict_policy() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        crate::environment::workspace::init(root).unwrap();
        let folder = root.join(".kioku/apps/example.hello");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("app.yaml"), crate::modules::apps::tests::HELLO).unwrap();
        fs::write(
            folder.join("hello.html"),
            "<html><head></head><body>Hi</body></html>",
        )
        .unwrap();
        fs::write(folder.join(".secret"), "x").unwrap();
        fs::write(root.join("notes.md"), "private").unwrap();
        let token = token(root, "example.hello");
        assert_eq!(token, super::token(root, "example.hello"));
        let ancestors = vec!["tauri://localhost".to_string()];

        let page = answer(&format!("/app/{token}/hello.html"), ORIGIN, &ancestors).unwrap();
        assert_eq!(page.0, 200);
        assert!(String::from_utf8_lossy(&page.1).contains(INJECTED));
        let policy = header(&page, "Content-Security-Policy").unwrap();
        assert!(policy.contains("connect-src 'none'"), "{policy}");
        assert!(
            policy.contains(&format!(
                "script-src {ORIGIN}/app/{token}/ {ORIGIN}/_kioku/"
            )),
            "{policy}"
        );
        // Every frame above counts: the shell on the loopback server, and the window around it
        assert!(
            policy.ends_with(&format!("frame-ancestors {ORIGIN} tauri://localhost")),
            "{policy}"
        );
        assert_eq!(header(&page, "Access-Control-Allow-Origin"), Some("*"));

        let shell = answer(
            &format!("/app/{token}/?entry=hello.html"),
            ORIGIN,
            &ancestors,
        )
        .unwrap();
        let policy = header(&shell, "Content-Security-Policy").unwrap();
        assert!(
            policy.contains(&format!("frame-src {ORIGIN}/app/{token}/;")),
            "{policy}"
        );
        assert!(
            policy.ends_with("frame-ancestors tauri://localhost"),
            "{policy}"
        );

        for path in [
            format!("/app/{token}/.secret"),
            format!("/app/{token}/../../notes.md"),
            format!("/app/{token}/%2e%2e/%2e%2e/notes.md"),
            format!("/app/{token}/missing.html"),
            "/app/0000/hello.html".to_string(),
            "/_kioku/other.js".to_string(),
        ] {
            assert_eq!(answer(&path, ORIGIN, &ancestors).unwrap().0, 404, "{path}");
        }
        assert!(answer("/youtube?v=x", ORIGIN, &ancestors).is_none());
        let runtime = answer("/_kioku/app.js", ORIGIN, &ancestors).unwrap();
        assert_eq!(runtime.0, 200);
    }
}
