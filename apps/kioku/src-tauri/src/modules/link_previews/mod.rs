//! Previews of web links, for bookmarks, embeds and mentions: a page's title, description, image and icon, fetched
//! once when the block is made, with the image and icon kept beside the page so the page shows them offline and never
//! fetches on open. See sections 10.5 and 10.6 of `crates/kioku-markdown/SPEC.md`.

pub mod commands;
mod html;
pub mod pdf;
pub mod player;
pub mod youtube;

use crate::common::KiokuError;
use crate::modules::pages::apply::{self, Author, Done, Op};
use serde::Deserialize;
use std::io::Read;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::path::Path;
use std::time::Duration;
use ureq::ResponseExt;

/// What a link's page says about itself, with the files kept for it
#[derive(Debug, Clone, Default, PartialEq)]
pub struct LinkPreview {
    pub title: Option<String>,
    pub description: Option<String>,
    /// The page's image, saved in the page's folder, by its workspace-relative path
    pub image: Option<String>,
    /// The site's icon, saved in the page's folder and shared by links to one site there
    pub icon: Option<String>,
}

/// What a preview is for: a mention needs the title only, a bookmark its image and icon, an embed its poster
#[derive(Debug, Clone, Copy, PartialEq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum PreviewFor {
    Mention,
    Bookmark,
    Embed,
}

/// Fetches what the page at `url` says about itself and, unless it is for a mention, keeps its image and icon in the
/// folder of `page`, the workspace page the link is on (`kioku_format::media::folder`), through `pages::apply`. A page
/// that can't be reached, or says nothing, gives an empty preview, which shows the link's host: nothing fails for a
/// link that is merely offline. `replacing` is the image a refreshed preview had, by its workspace-relative path,
/// which it keeps when the new one is the same and deletes once a new one replaced it, unless `page` names it twice.
pub fn preview(
    root: &Path,
    page: &str,
    url: &str,
    purpose: PreviewFor,
    replacing: Option<&str>,
) -> Result<LinkPreview, KiokuError> {
    if !is_web(url) {
        return Err(KiokuError::invalid(format!("{url} isn't a web link")));
    }
    let agent = agent();
    let found = read_page(&agent, url);
    let video = youtube::video_id(url);
    let mut title = found.meta.title.clone();
    // YouTube shows people in some countries a consent page first, whose title says nothing about the video
    if video.is_some() && (title.is_none() || found.final_url.contains("consent.")) {
        title = youtube_title(&agent, url);
    }
    let mut preview = LinkPreview {
        title: title.map(|t| cut(&t, MAX_TITLE)),
        description: found
            .meta
            .description
            .as_deref()
            .map(|d| cut(d, MAX_DESCRIPTION)),
        image: None,
        icon: None,
    };
    if purpose == PreviewFor::Mention {
        return Ok(preview);
    }
    let host = host_of(url);
    let folder = kioku_format::media::folder(page);
    let folder = folder.as_str();
    let images: Vec<String> = match &video {
        // YouTube's own thumbnails, a small one for a card and a larger one for a poster that fills the page
        Some(id) if purpose == PreviewFor::Embed => vec![
            format!("https://i.ytimg.com/vi/{id}/sddefault.jpg"),
            format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg"),
        ],
        Some(id) => vec![format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg")],
        None => found
            .meta
            .image
            .iter()
            .filter_map(|href| html::absolute(&found.final_url, href))
            .collect(),
    };
    let stem = match &video {
        Some(id) => format!("{host} {id}"),
        None => format!("{host} {}", slug_of(url)).trim().to_string(),
    };
    preview.image = images
        .iter()
        .find_map(|image| download(&agent, image, MAX_IMAGE_BYTES))
        .map(|(bytes, extension)| {
            replace(root, page, &format!("{stem}.{extension}"), bytes, replacing)
        })
        .transpose()?;
    if purpose == PreviewFor::Bookmark {
        let mut icons: Vec<String> = found
            .meta
            .icons
            .iter()
            .filter_map(|href| html::absolute(&found.final_url, href))
            .collect();
        icons.extend(html::absolute(&found.final_url, "/favicon.ico"));
        preview.icon = icons
            .iter()
            .find_map(|icon| download(&agent, icon, MAX_ICON_BYTES))
            .map(|(bytes, extension)| {
                keep(root, folder, &format!("{host}.{extension}"), bytes, true)
            })
            .transpose()?;
    }
    return Ok(preview);
}

/// Whether the page at `url` refuses to be shown in a frame of another site, as its answer's
/// `Content-Security-Policy: frame-ancestors` or, without one, `X-Frame-Options` says, so a frame of it would stay
/// blank. Asked only as a frame of it loads, which contacts the site anyway. A page that can't be reached doesn't
/// refuse: its frame shows what the browser shows for it.
pub fn refuses_frames(url: &str) -> Result<bool, KiokuError> {
    return refuses_frames_where(url, &is_public);
}

/// `refuses_frames` asking only the hosts `allowed` takes; the others don't refuse
fn refuses_frames_where(url: &str, allowed: &dyn Fn(&str) -> bool) -> Result<bool, KiokuError> {
    if !is_web(url) {
        return Err(KiokuError::invalid(format!("{url} isn't a web link")));
    }
    let Some(response) = get_where(url, None, allowed) else {
        return Ok(false);
    };
    return Ok(refuses(response.headers()));
}

/// The answer to a GET of `url`, its redirects followed only to the hosts `allowed` takes, such as `is_public`;
/// `None` when one isn't or a site can't be reached
fn get_where(
    url: &str,
    accept: Option<&str>,
    allowed: &dyn Fn(&str) -> bool,
) -> Option<ureq::http::Response<ureq::Body>> {
    let agent = agent_with(0);
    let mut url = url.to_string();
    for _ in 0..=MAX_REDIRECTS {
        if !allowed(&url) {
            return None;
        }
        let mut request = agent.get(&url);
        if let Some(accept) = accept {
            request = request.header("Accept", accept);
        }
        let response = request.call().ok()?;
        if !response.status().is_redirection() {
            return Some(response);
        }
        let location = response.headers().get("location")?.to_str().ok()?;
        url = html::absolute(&url, location)?;
    }
    return None;
}

/// Whether `url` names a host on the public internet: every address its name resolves to is neither this Mac's
/// (loopback, so Kioku's own server too) nor its network's (private, shared and link-local ranges), so a link
/// can't have Kioku ask a device or service that a web page couldn't reach. In a debug build, `KIOKU_LOCAL_SITES`
/// lets this Mac's addresses count, for the e2e tests' sites.
fn is_public(url: &str) -> bool {
    let Ok(uri) = url.trim().parse::<ureq::http::Uri>() else {
        return false;
    };
    let Some(host) = uri.host() else {
        return false;
    };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    let port = uri
        .port_u16()
        .unwrap_or(if uri.scheme_str() == Some("https") {
            443
        } else {
            80
        });
    let Ok(addresses) = (host, port).to_socket_addrs() else {
        return false;
    };
    let addresses: Vec<SocketAddr> = addresses.collect();
    let counts = |ip: IpAddr| is_public_ip(ip) || (are_local_sites() && ip.is_loopback());
    return !addresses.is_empty() && addresses.iter().all(|a| counts(a.ip()));
}

fn are_local_sites() -> bool {
    return cfg!(debug_assertions)
        && !cfg!(test)
        && std::env::var_os("KIOKU_LOCAL_SITES").is_some();
}

fn is_public_ip(ip: IpAddr) -> bool {
    return match ip {
        IpAddr::V4(v4) => {
            let [first, second, ..] = v4.octets();
            // 100.64.0.0/10, shared by carriers' networks
            let is_shared = first == 100 && (second & 0xC0) == 64;
            !(v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_documentation()
                || is_shared)
        }
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => is_public_ip(IpAddr::V4(v4)),
            None => {
                let first = v6.segments()[0];
                // fc00::/7, unique local, and fe80::/10, link-local
                let is_local = (first & 0xFE00) == 0xFC00 || (first & 0xFFC0) == 0xFE80;
                !(v6.is_loopback() || v6.is_unspecified() || is_local)
            }
        },
    };
}

/// Whether a page's headers keep it out of other sites' frames. `frame-ancestors` names who may frame it, and only
/// `*` lets an app's window do; it overrides `X-Frame-Options`, whose `DENY` and `SAMEORIGIN` refuse.
fn refuses(headers: &ureq::http::HeaderMap) -> bool {
    let values = |name: &str| -> Vec<String> {
        return headers
            .get_all(name)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .map(|value| value.trim().to_ascii_lowercase())
            .collect();
    };
    let ancestors: Vec<Vec<String>> = values("content-security-policy")
        .iter()
        .flat_map(|policy| policy.split(';').map(str::to_string).collect::<Vec<_>>())
        .filter_map(|directive| {
            let mut words = directive.split_whitespace();
            return (words.next() == Some("frame-ancestors"))
                .then(|| words.map(str::to_string).collect());
        })
        .collect();
    if !ancestors.is_empty() {
        // Each policy must allow the frame
        return ancestors
            .iter()
            .any(|sources| !sources.iter().any(|source| source == "*"));
    }
    return values("x-frame-options")
        .iter()
        .any(|option| option == "deny" || option == "sameorigin");
}

/// Whether `url` is an `http` or `https` link, the only ones Kioku fetches
pub fn is_web(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    return (lower.starts_with("https://") || lower.starts_with("http://")) && lower.len() > 8;
}

/// The host a card names for `url`, without `www.`
pub fn host_of(url: &str) -> String {
    let rest = url.split_once("://").map(|(_, rest)| rest).unwrap_or(url);
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = host.rsplit_once('@').map(|(_, host)| host).unwrap_or(host);
    let host = host.split(':').next().unwrap_or(host).to_ascii_lowercase();
    return host.strip_prefix("www.").unwrap_or(&host).to_string();
}

// Titles and descriptions are kept short: a card shows one line of title and two of description
const MAX_TITLE: usize = 300;
const MAX_DESCRIPTION: usize = 500;
// Enough for any page's head; the rest of a long page is never read
const MAX_PAGE_BYTES: u64 = 2 * 1024 * 1024;
// No image crate scales an image down, so one too large for a card is skipped rather than kept
const MAX_IMAGE_BYTES: usize = 1024 * 1024;
const MAX_ICON_BYTES: usize = 200 * 1024;

struct Found {
    meta: html::PageMeta,
    /// The page's address after redirects, which its relative links are read against
    final_url: String,
}

fn agent() -> ureq::Agent {
    return agent_with(MAX_REDIRECTS);
}

// About as many as a browser follows for a link
const MAX_REDIRECTS: u32 = 5;

/// The agent that fetches, following up to `redirects` redirects itself
fn agent_with(redirects: u32) -> ureq::Agent {
    let config = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(redirects)
        .timeout_global(Some(Duration::from_secs(8)))
        // As a browser asks, since some sites serve their tags only to browsers
        .user_agent(USER_AGENT)
        .build();
    return config.into();
}

const USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Kioku";

/// The page's metadata, or none when it can't be reached or isn't HTML
fn read_page(agent: &ureq::Agent, url: &str) -> Found {
    let empty = |final_url: &str| Found {
        meta: html::PageMeta::default(),
        final_url: final_url.to_string(),
    };
    let Ok(mut response) = agent
        .get(url)
        .header("Accept", "text/html,application/xhtml+xml")
        .header("Accept-Language", "en")
        .call()
    else {
        return empty(url);
    };
    let final_url = response.get_uri().to_string();
    let is_html = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .is_none_or(|kind| kind.contains("html"));
    if !response.status().is_success() || !is_html {
        return empty(&final_url);
    }
    let mut bytes = Vec::new();
    let read = response
        .body_mut()
        .as_reader()
        .take(MAX_PAGE_BYTES)
        .read_to_end(&mut bytes);
    if read.is_err() && bytes.is_empty() {
        return empty(&final_url);
    }
    return Found {
        meta: html::page_meta(&String::from_utf8_lossy(&bytes)),
        final_url,
    };
}

/// A YouTube video's title from YouTube's oEmbed, which answers without the consent page
fn youtube_title(agent: &ureq::Agent, url: &str) -> Option<String> {
    let encoded: String =
        percent_encoding::utf8_percent_encode(url, percent_encoding::NON_ALPHANUMERIC).collect();
    let mut response = agent
        .get(&format!(
            "https://www.youtube.com/oembed?format=json&url={encoded}"
        ))
        .call()
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let text = response.body_mut().read_to_string().ok()?;
    let body: serde_json::Value = serde_json::from_str(&text).ok()?;
    return body["title"]
        .as_str()
        .map(html::text)
        .filter(|title| !title.is_empty());
}

/// An image at `url` no larger than `max`, with the extension its bytes say it has. Only raster images Kioku shows
/// are kept, checked by their first bytes, never SVG, which could carry scripts.
fn download(agent: &ureq::Agent, url: &str, max: usize) -> Option<(Vec<u8>, &'static str)> {
    let mut response = agent.get(url).call().ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut bytes = Vec::new();
    response
        .body_mut()
        .as_reader()
        .take(max as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() > max {
        return None;
    }
    let extension = raster_extension(&bytes)?;
    return Some((bytes, extension));
}

/// The extension of a raster image by its first bytes: PNG, JPEG, GIF, WebP, ICO or AVIF
fn raster_extension(bytes: &[u8]) -> Option<&'static str> {
    return match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("jpg"),
        [b'G', b'I', b'F', b'8', ..] => Some("gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("webp"),
        [0, 0, 1, 0, ..] => Some("ico"),
        [_, _, _, _, b'f', b't', b'y', b'p', b'a', b'v', b'i', b'f', ..] => Some("avif"),
        _ => None,
    };
}

/// Saves `bytes` as `name` in `folder` and answers its path. With `is_shared`, a file of that name already there with
/// the same bytes is used again, so the bookmarks to one site in a page share its icon.
fn keep(
    root: &Path,
    folder: &str,
    name: &str,
    bytes: Vec<u8>,
    is_shared: bool,
) -> Result<String, KiokuError> {
    let folder = folder.trim_matches('/');
    let name = kioku_format::names::asset_name(name, kioku_format::names::NameStyle::Slug);
    let existing = if folder.is_empty() {
        name.clone()
    } else {
        format!("{folder}/{name}")
    };
    if is_shared && std::fs::read(root.join(&existing)).is_ok_and(|old| old == bytes) {
        return Ok(existing);
    }
    let op = Op::Add {
        folder: folder.to_string(),
        name,
        bytes,
    };
    return match apply::apply_one(root, &Author::You, op)? {
        Done::Added(path) => Ok(path),
        _ => Err(KiokuError::from("The preview's image wasn't added")),
    };
}

/// A refreshed preview's image: the file it had while the bytes are the same, else a new file, with the one it had
/// deleted when it is a file beside the page that only this preview's block names
fn replace(
    root: &Path,
    page: &str,
    name: &str,
    bytes: Vec<u8>,
    replacing: Option<&str>,
) -> Result<String, KiokuError> {
    let folder = kioku_format::media::folder(page);
    let folder = folder.as_str();
    let old = replacing.filter(|old| {
        let parent = old.rsplit_once('/').map_or("", |(parent, _)| parent);
        parent == folder && root.join(old).is_file()
    });
    if let Some(old) = old {
        if std::fs::read(root.join(old)).is_ok_and(|kept| kept == bytes) {
            return Ok(old.to_string());
        }
    }
    let kept = keep(root, folder, name, bytes, false)?;
    if let Some(old) = old.filter(|old| !named_elsewhere(root, page, old)) {
        apply::apply_one(
            root,
            &Author::You,
            Op::Delete {
                path: old.to_string(),
            },
        )?;
    }
    return Ok(kept);
}

/// Whether `page` names the file `path` more than once, as a duplicated block does, so deleting it would break
/// another. A page that can't be read counts as naming it.
fn named_elsewhere(root: &Path, page: &str, path: &str) -> bool {
    let Ok(text) = std::fs::read_to_string(root.join(page)) else {
        return true;
    };
    let name = path.rsplit('/').next().unwrap_or(path);
    let written = kioku_format::media::encode(name, kioku_format::media::LinkForm::Value);
    let mut count = text.matches(&written).count();
    if written != name {
        count += text.matches(name).count();
    }
    return count > 1;
}

/// A short name for a link's image from its last path segment, such as `rust-2024` for `…/blog/rust-2024/`
fn slug_of(url: &str) -> String {
    let rest = url.split_once("://").map(|(_, rest)| rest).unwrap_or(url);
    let path = rest.split(['?', '#']).next().unwrap_or("");
    let last = path
        .split('/')
        .skip(1)
        .filter(|part| !part.is_empty())
        .last()
        .unwrap_or("");
    let decoded = percent_encoding::percent_decode_str(last).decode_utf8_lossy();
    let stem = decoded
        .rsplit_once('.')
        .map(|(stem, _)| stem)
        .unwrap_or(&decoded);
    let cleaned: String = stem
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                ' '
            }
        })
        .collect();
    return cut(
        cleaned
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .as_str(),
        40,
    );
}

/// `text` cut to `max` characters, ending in "…" when it was longer
fn cut(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    let kept: String = text.chars().take(max - 1).collect();
    return format!("{}…", kept.trim_end());
}

#[cfg(test)]
mod tests;
