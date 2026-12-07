use super::*;
use crate::modules::testing::workspace;

/// A site on this Mac serving a page with Open Graph tags, its image and icon, and pages that say nothing
fn site() -> String {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let origin = format!("http://{}", server.server_addr().to_ip().unwrap());
    std::thread::spawn(move || {
        for request in server.incoming_requests() {
            let (kind, body): (&str, Vec<u8>) = match request.url() {
                "/blog/tide-tables/" => (
                    "text/html; charset=utf-8",
                    br#"<html><head><title>Fallback</title>
                    <meta property="og:title" content="Tide tables &amp; moons">
                    <meta property="og:description" content="When the sea comes in.">
                    <meta property="og:image" content="/img/tides.png">
                    <link rel="icon" href="icon.png">
                    </head><body></body></html>"#
                        .to_vec(),
                ),
                "/img/tides.png" => ("image/png", png()),
                "/blog/tide-tables/icon.png" => ("image/png", png()),
                "/script.svg" => ("image/svg+xml", b"<svg onload='alert(1)'/>".to_vec()),
                "/svg-image" => (
                    "text/html",
                    br#"<head><meta property="og:image" content="/script.svg"></head>"#.to_vec(),
                ),
                "/plain" => ("text/plain", b"just text".to_vec()),
                _ => ("text/html", Vec::new()),
            };
            let status = if body.is_empty() { 404 } else { 200 };
            let header = tiny_http::Header::from_bytes("Content-Type", kind).unwrap();
            let _ = request.respond(
                tiny_http::Response::from_data(body)
                    .with_status_code(status)
                    .with_header(header),
            );
        }
    });
    return origin;
}

fn png() -> Vec<u8> {
    let mut bytes = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    bytes.extend_from_slice(&[0; 24]);
    return bytes;
}

#[test]
fn keeps_a_bookmarks_image_and_icon_beside_the_page() {
    let (dir, _) = workspace();
    let origin = site();
    let url = format!("{origin}/blog/tide-tables/");

    let preview = preview(dir.path(), "Journal.md", &url, PreviewFor::Bookmark, None).unwrap();
    assert_eq!(preview.title.as_deref(), Some("Tide tables & moons"));
    assert_eq!(
        preview.description.as_deref(),
        Some("When the sea comes in.")
    );
    assert_eq!(
        preview.image.as_deref(),
        Some("Journal/127-0-0-1-tide-tables.png")
    );
    assert_eq!(preview.icon.as_deref(), Some("Journal/127-0-0-1.png"));
    assert_eq!(
        std::fs::read(dir.path().join("Journal/127-0-0-1.png")).unwrap(),
        png()
    );

    // A second bookmark to the site shares its icon and gets an image of its own
    let again = super::preview(dir.path(), "Journal.md", &url, PreviewFor::Bookmark, None).unwrap();
    assert_eq!(again.icon.as_deref(), Some("Journal/127-0-0-1.png"));
    assert_eq!(
        again.image.as_deref(),
        Some("Journal/127-0-0-1-tide-tables-2.png")
    );
}

#[test]
fn a_mention_keeps_no_files_and_an_embed_no_icon() {
    let (dir, _) = workspace();
    let url = format!("{}/blog/tide-tables/", site());

    let mention = preview(dir.path(), "Journal.md", &url, PreviewFor::Mention, None).unwrap();
    assert_eq!(mention.title.as_deref(), Some("Tide tables & moons"));
    assert_eq!((mention.image, mention.icon), (None, None));
    assert!(!dir.path().join("Journal").exists());

    let embed = preview(dir.path(), "Journal.md", &url, PreviewFor::Embed, None).unwrap();
    assert!(embed.image.is_some());
    assert_eq!(embed.icon, None);
}

#[test]
fn shows_only_the_host_for_a_page_that_says_nothing_or_cant_be_reached() {
    let (dir, _) = workspace();
    let origin = site();
    for url in [
        format!("{origin}/missing"),
        format!("{origin}/plain"),
        // Nothing listens on port 9 of this Mac
        "http://127.0.0.1:9/".to_string(),
    ] {
        let found = preview(dir.path(), "Journal.md", &url, PreviewFor::Bookmark, None).unwrap();
        assert_eq!(found.title, None, "{url}");
        assert_eq!(found.image, None, "{url}");
    }
    assert!(preview(
        dir.path(),
        "Journal.md",
        "file:///etc/hosts",
        PreviewFor::Bookmark,
        None
    )
    .is_err());
}

#[test]
fn a_refresh_keeps_the_same_image_and_replaces_a_changed_one() {
    let (dir, _) = workspace();
    std::fs::write(dir.path().join("Journal.md"), "A bookmark\n").unwrap();
    let url = format!("{}/blog/tide-tables/", site());
    let first = preview(dir.path(), "Journal.md", &url, PreviewFor::Embed, None).unwrap();
    let image = first.image.unwrap();

    // The same bytes: the file it had, and no copy
    let same = preview(
        dir.path(),
        "Journal.md",
        &url,
        PreviewFor::Embed,
        Some(&image),
    )
    .unwrap();
    assert_eq!(same.image.as_deref(), Some(image.as_str()));
    assert!(!dir
        .path()
        .join("Journal/127-0-0-1-tide-tables-2.png")
        .exists());

    // Changed bytes: a new file, and the old one gone
    std::fs::write(dir.path().join(&image), b"older").unwrap();
    let changed = preview(
        dir.path(),
        "Journal.md",
        &url,
        PreviewFor::Embed,
        Some(&image),
    )
    .unwrap();
    let new = changed.image.unwrap();
    assert_ne!(new, image);
    assert!(dir.path().join(&new).is_file());
    assert!(!dir.path().join(&image).exists());

    // A file the page names twice, as a duplicated block does, stays
    std::fs::write(
        dir.path().join("Journal.md"),
        format!("{0}\n{0}\n", new.rsplit('/').next().unwrap()),
    )
    .unwrap();
    std::fs::write(dir.path().join(&new), b"older").unwrap();
    let kept = preview(
        dir.path(),
        "Journal.md",
        &url,
        PreviewFor::Embed,
        Some(&new),
    )
    .unwrap();
    assert_ne!(kept.image.as_deref(), Some(new.as_str()));
    assert!(dir.path().join(&new).is_file());
}

#[test]
fn a_refresh_on_a_page_without_a_page_of_its_folder_still_replaces_the_image() {
    let (dir, _) = workspace();
    std::fs::create_dir_all(dir.path().join("reading")).unwrap();
    std::fs::write(dir.path().join("reading/database.yaml"), "title: Reading\n").unwrap();
    let url = format!("{}/blog/tide-tables/", site());
    let page = "reading/database.yaml";
    let first = preview(dir.path(), page, &url, PreviewFor::Embed, None).unwrap();
    let image = first.image.unwrap();
    assert!(image.starts_with("reading/"));

    // The page it is on is read, not a `reading.md` beside the folder, which doesn't exist
    std::fs::write(dir.path().join(&image), b"older").unwrap();
    let changed = preview(dir.path(), page, &url, PreviewFor::Embed, Some(&image)).unwrap();
    assert_ne!(changed.image.as_deref(), Some(image.as_str()));
    assert!(!dir.path().join(&image).exists());
}

#[test]
fn never_keeps_an_svg_as_a_preview_image() {
    let (dir, _) = workspace();
    let url = format!("{}/svg-image", site());
    let found = preview(dir.path(), "Journal.md", &url, PreviewFor::Bookmark, None).unwrap();
    assert_eq!(found.image, None);
}

#[test]
fn names_hosts_and_slugs_for_files_and_cards() {
    assert_eq!(host_of("https://www.Example.com:8080/a?b"), "example.com");
    assert_eq!(host_of("https://user@docs.rs/serde"), "docs.rs");
    assert_eq!(slug_of("https://example.com/blog/rust-2024/"), "rust-2024");
    assert_eq!(slug_of("https://example.com/a%20b.html?x=1"), "a b");
    assert_eq!(slug_of("https://example.com/"), "");
    assert_eq!(cut("abcdef", 4), "abc…");
    assert!(is_web("https://example.com") && !is_web("ftp://example.com"));
}

#[test]
fn a_preview_for_a_page_outside_the_workspace_or_hidden_is_refused() {
    let (_dir, root) = workspace();
    for page in ["../elsewhere.md", ".git/config", "/etc/hosts"] {
        let refused = super::commands::link_preview(
            root.clone(),
            page.into(),
            "https://example.com".into(),
            PreviewFor::Bookmark,
            None,
        );
        assert!(refused.is_err(), "{page}");
    }
}

#[test]
fn says_a_page_refuses_frames_by_its_frame_ancestors_or_x_frame_options() {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let origin = format!("http://{}", server.server_addr().to_ip().unwrap());
    std::thread::spawn(move || {
        for request in server.incoming_requests() {
            let header: Option<(&str, &str)> = match request.url() {
                "/none" => Some((
                    "Content-Security-Policy",
                    "default-src 'self'; frame-ancestors 'none'",
                )),
                "/self" => Some((
                    "Content-Security-Policy",
                    "frame-ancestors 'self' https://w3.org",
                )),
                "/any" => Some(("Content-Security-Policy", "frame-ancestors *")),
                "/any-over-deny" => Some(("Content-Security-Policy", "frame-ancestors *")),
                "/deny" => Some(("X-Frame-Options", "DENY")),
                "/same" => Some(("X-Frame-Options", "sameorigin")),
                _ => None,
            };
            let mut response = tiny_http::Response::from_data(b"%PDF-1.4".to_vec());
            if let Some((name, value)) = header {
                response =
                    response.with_header(tiny_http::Header::from_bytes(name, value).unwrap());
            }
            if request.url() == "/any-over-deny" {
                response = response
                    .with_header(tiny_http::Header::from_bytes("X-Frame-Options", "DENY").unwrap());
            }
            let _ = request.respond(response);
        }
    });
    let refuses = |path: &str| refuses_frames_where(&format!("{origin}{path}"), &|_| true).unwrap();
    assert!(refuses("/none"));
    assert!(refuses("/self"));
    assert!(refuses("/deny"));
    assert!(refuses("/same"));
    assert!(!refuses("/any"));
    // frame-ancestors overrides X-Frame-Options
    assert!(!refuses("/any-over-deny"));
    assert!(!refuses("/open"));
    // A page that can't be reached doesn't refuse, and only web links are asked about
    assert!(!refuses_frames_where("http://127.0.0.1:9/gone.pdf", &|_| true).unwrap());
    assert!(refuses_frames("file:///etc/hosts").is_err());
    // Nothing on this Mac or its network is asked
    assert!(!refuses_frames(&format!("{origin}/deny")).unwrap());
}

#[test]
fn asks_only_the_public_internet_also_after_a_redirect() {
    for url in [
        "http://localhost:1461/",
        "http://127.0.0.1/",
        "http://[::1]/",
        "http://10.0.0.8/",
        "http://192.168.1.20:8080/",
        "http://172.16.0.1/",
        "http://169.254.169.254/latest/meta-data",
        "http://100.64.0.1/",
        "http://[fd00::1]/",
        "http://[fe80::1]/",
        "http://[::ffff:127.0.0.1]/",
        "http://0.0.0.0/",
    ] {
        assert!(!is_public(url), "{url}");
    }
    assert!(is_public("https://93.184.215.14/"));
    assert!(is_public("http://[2606:4700::1111]/"));

    // A redirect to a host that isn't allowed is never followed
    let inside = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let inside_origin = format!("http://{}", inside.server_addr().to_ip().unwrap());
    let outside = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let outside_origin = format!("http://{}", outside.server_addr().to_ip().unwrap());
    let to = format!("{inside_origin}/deny");
    std::thread::spawn(move || {
        for request in outside.incoming_requests() {
            let location = tiny_http::Header::from_bytes("Location", to.as_str()).unwrap();
            let _ = request.respond(tiny_http::Response::empty(302).with_header(location));
        }
    });
    std::thread::spawn(move || {
        for request in inside.incoming_requests() {
            let deny = tiny_http::Header::from_bytes("X-Frame-Options", "DENY").unwrap();
            let _ = request.respond(tiny_http::Response::empty(200).with_header(deny));
        }
    });
    let outside_only = |url: &str| url.starts_with(&outside_origin);
    let anywhere = |_: &str| true;
    let url = format!("{outside_origin}/moved");
    assert!(!refuses_frames_where(&url, &outside_only).unwrap());
    assert!(refuses_frames_where(&url, &anywhere).unwrap());
}
