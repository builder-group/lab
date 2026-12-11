//! The page that plays a YouTube video in an embed block.
//!
//! YouTube refuses to play in a frame whose page sends no `Referer` ("Error 153"), and WebKit sends none from the
//! app's `tauri://` page. So the embed block frames this page instead, served by Kioku on `127.0.0.1` at a port picked
//! when it starts, and this page frames YouTube, which then sees an http Referer. It serves one page, built here from
//! a checked video id, that only the app's window may frame. It also serves the PDFs on the web the window asked
//! [`super::pdf`] for, and apps' frames, see `modules::apps::serve`. See `docs/decisions/embeds-and-link-previews.md`.

use super::{pdf, youtube};
use crate::modules::apps;
use std::sync::OnceLock;

/// Where the player's server listens, `http://127.0.0.1:<port>`, once it started
static ORIGIN: OnceLock<String> = OnceLock::new();

/// Starts the server on a free port of `127.0.0.1`, for pages framed by `ancestors`, such as `tauri://localhost`.
/// A server that can't start leaves embeds to open their videos in the browser; nothing else depends on it.
pub fn start(ancestors: Vec<String>) {
    let Ok(server) = tiny_http::Server::http("127.0.0.1:0") else {
        return;
    };
    let Some(address) = server.server_addr().to_ip() else {
        return;
    };
    let host = address.to_string();
    if ORIGIN.set(format!("http://{host}")).is_err() {
        // Already serving
        return;
    }
    apps::serve::listening(&format!("http://{host}"));
    std::thread::spawn(move || {
        for request in server.incoming_requests() {
            if request.url().starts_with(pdf::PATH) {
                // A PDF let go is fetched again, which mustn't hold up the other requests
                let (host, ancestors) = (host.clone(), ancestors.clone());
                std::thread::spawn(move || respond(request, &host, &ancestors));
            } else {
                respond(request, &host, &ancestors);
            }
        }
    });
}

/// Answers a request asked for by this server's own address, `host`, and no other name, so a web page can't reach it
/// under another
fn respond(request: tiny_http::Request, host: &str, ancestors: &[String]) {
    let host_header = request
        .headers()
        .iter()
        .find(|h| h.field.equiv("Host"))
        .map(|h| h.value.to_string());
    if host_header.as_deref() == Some(host) {
        let origin = format!("http://{host}");
        if let Some((status, body, headers)) =
            apps::serve::answer(request.url(), &origin, ancestors)
        {
            let mut response = tiny_http::Response::from_data(body).with_status_code(status);
            for (name, value) in headers {
                if let Ok(header) = tiny_http::Header::from_bytes(name, value) {
                    response = response.with_header(header);
                }
            }
            let _ = request.respond(response);
            return;
        }
    }
    let answer = if host_header.as_deref() != Some(host) {
        None
    } else if request.url().starts_with(pdf::PATH) {
        pdf::answer(request.url()).map(|bytes| pdf_answer(&bytes, ancestors))
    } else {
        answer(request.url(), ancestors).map(|(html, headers)| (html.into_bytes(), headers))
    };
    let response = match answer {
        Some((body, headers)) => {
            let mut response = tiny_http::Response::from_data(body);
            for (name, value) in headers {
                if let Ok(header) = tiny_http::Header::from_bytes(name, value) {
                    response = response.with_header(header);
                }
            }
            response
        }
        None => tiny_http::Response::from_string("Not found").with_status_code(404),
    };
    let _ = request.respond(response);
}

/// The server's origin, `None` while it isn't running
pub fn origin() -> Option<String> {
    return ORIGIN.get().cloned();
}

/// The page and its headers for a request's path, `/youtube?v=<id>&t=<seconds>&play=1`, playing at once with `play=1`
/// and else waiting for YouTube's own play button; `None` for anything else, such as an id that isn't one
fn answer(url: &str, ancestors: &[String]) -> Option<(String, Vec<(&'static str, String)>)> {
    let query = url.strip_prefix("/youtube?")?;
    let value = |key: &str| {
        query.split('&').find_map(|pair| {
            let (name, value) = pair.split_once('=')?;
            (name == key).then_some(value)
        })
    };
    let id = value("v").filter(|id| youtube::is_video_id(id))?;
    let start = match value("t") {
        None => 0,
        Some(t) => t.parse::<u32>().ok()?,
    };
    let autoplay = match value("play") {
        None => 0,
        Some("1") => 1,
        Some(_) => return None,
    };
    // Named as YouTube asks of apps, by the app's identifier, which this Referer can't carry
    let identity = format!("https%3A%2F%2F{}", crate::environment::configs::app::APP_ID);
    let src = format!(
        "https://www.youtube.com/embed/{id}?autoplay={autoplay}&playsinline=1&rel=0&start={start}&widget_referrer={identity}"
    );
    let html = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>YouTube</title>\
        <style>html,body{{margin:0;height:100%;background:#000;overflow:hidden}}\
        iframe{{display:block;width:100%;height:100%;border:0}}</style></head><body>\
        <iframe src=\"{src}\" title=\"YouTube video\" \
        allow=\"autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write\" \
        allowfullscreen referrerpolicy=\"strict-origin-when-cross-origin\"></iframe></body></html>"
    );
    let policy = format!(
        "default-src 'none'; style-src 'unsafe-inline'; frame-src https://www.youtube.com; frame-ancestors {}",
        ancestors.join(" ")
    );
    let headers = vec![
        ("Content-Type", "text/html; charset=utf-8".to_string()),
        ("Content-Security-Policy", policy),
        (
            "Referrer-Policy",
            "strict-origin-when-cross-origin".to_string(),
        ),
        ("X-Content-Type-Options", "nosniff".to_string()),
        ("Cache-Control", "no-store".to_string()),
    ];
    return Some((html, headers));
}

/// A PDF the window asked for, which only the app's window may frame. The PDF viewer runs none of a file's scripts
/// and is a plugin, which `default-src 'none'` would refuse, as for a workspace's PDF in `workspace::media`.
fn pdf_answer(bytes: &[u8], ancestors: &[String]) -> (Vec<u8>, Vec<(&'static str, String)>) {
    let policy = format!("frame-ancestors {}", ancestors.join(" "));
    let headers = vec![
        ("Content-Type", "application/pdf".to_string()),
        ("Content-Security-Policy", policy),
        ("X-Content-Type-Options", "nosniff".to_string()),
        ("Cache-Control", "no-store".to_string()),
    ];
    return (bytes.to_vec(), headers);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ancestors() -> Vec<String> {
        return vec!["tauri://localhost".to_string()];
    }

    #[test]
    fn builds_the_player_from_a_checked_id_for_the_apps_window_only() {
        let (html, headers) = answer("/youtube?v=QEcGImetsBc&t=42", &ancestors()).unwrap();
        assert!(html.contains("src=\"https://www.youtube.com/embed/QEcGImetsBc?autoplay=0&playsinline=1&rel=0&start=42&widget_referrer=https%3A%2F%2Fcom.buildergroup.kioku\""));
        let policy = &headers
            .iter()
            .find(|(name, _)| *name == "Content-Security-Policy")
            .unwrap()
            .1;
        assert!(policy.ends_with("frame-ancestors tauri://localhost"));
        assert!(policy.contains("frame-src https://www.youtube.com;"));
        assert!(answer("/youtube?v=QEcGImetsBc", &ancestors())
            .unwrap()
            .0
            .contains("start=0&"));
        // A click that asked for the video plays it at once
        assert!(answer("/youtube?v=QEcGImetsBc&play=1", &ancestors())
            .unwrap()
            .0
            .contains("autoplay=1&"));
    }

    #[test]
    fn serves_a_pdf_as_a_pdf_for_the_apps_window_only() {
        let (body, headers) = pdf_answer(b"%PDF-1.4", &ancestors());
        assert_eq!(body, b"%PDF-1.4");
        let header = |name: &str| {
            headers
                .iter()
                .find(|(n, _)| *n == name)
                .map(|(_, v)| v.as_str())
        };
        assert_eq!(header("Content-Type"), Some("application/pdf"));
        assert_eq!(
            header("Content-Security-Policy"),
            Some("frame-ancestors tauri://localhost")
        );
    }

    #[test]
    fn refuses_anything_but_a_video_id_and_seconds() {
        for url in [
            "/youtube?v=QEcGImetsB%22%3E%3Cscript%3E",
            "/youtube?v=\"><script>alert(1)</script>",
            "/youtube?v=short",
            "/youtube?v=QEcGImetsBc&t=1;alert(1)",
            "/youtube?v=QEcGImetsBc&t=-1",
            "/youtube?v=QEcGImetsBc&play=yes",
            "/youtube",
            "/other?v=QEcGImetsBc",
            "/",
        ] {
            assert!(answer(url, &ancestors()).is_none(), "{url}");
        }
    }

    #[test]
    fn serves_the_page_only_by_its_own_address() {
        start(ancestors());
        let origin = origin().unwrap();
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .build()
            .into();
        let mut page = agent
            .get(&format!("{origin}/youtube?v=QEcGImetsBc"))
            .call()
            .unwrap();
        assert_eq!(page.status(), 200);
        // Sent over the wire, so another page can't frame it
        let policy = page
            .headers()
            .get("Content-Security-Policy")
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default()
            .to_string();
        assert!(
            policy.ends_with("frame-ancestors tauri://localhost"),
            "{policy}"
        );
        assert!(page
            .body_mut()
            .read_to_string()
            .unwrap()
            .contains("embed/QEcGImetsBc"));
        // A web page reaching it under another name, as DNS rebinding would, gets nothing
        let renamed = agent
            .get(&format!("{origin}/youtube?v=QEcGImetsBc"))
            .header("Host", "evil.example")
            .call()
            .unwrap();
        assert_eq!(renamed.status(), 404);
    }
}
