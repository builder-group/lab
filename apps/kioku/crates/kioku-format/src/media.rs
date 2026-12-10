//! The files a page links by path, images and attachments in its body and an image `icon` or `cover` in its
//! frontmatter, by the format spec's "Links and paths": relative to the page, each segment percent-decoded. Where a
//! page's new files go, and how a page writes a link to one.
//!
//! ```
//! use kioku_format::media::{self, LinkForm};
//!
//! assert_eq!(media::resolve("Trips/Kyoto.md", "Kyoto/photo%201.png").as_deref(), Some("Trips/Kyoto/photo 1.png"));
//! assert_eq!(media::resolve("Trips/Kyoto.md", "https://example.com/x.png"), None);
//! assert_eq!(media::folder("Trips/Kyoto.md"), "Trips/Kyoto");
//! assert_eq!(media::link("Trips/Kyoto.md", "Trips/Kyoto/100% fun.png", LinkForm::Markdown), "Kyoto/100%25%20fun.png");
//! assert_eq!(media::link("Trips/Kyoto.md", "Trips/Kyoto/100% fun.png", LinkForm::Value), "Kyoto/100%25 fun.png");
//! ```

use crate::names::{self, parent};
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};

/// What a segment of a link in Markdown leaves as it is, as JavaScript's `encodeURIComponent` does
const COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

/// Where a link to a file is written, which says what its segments escape
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub enum LinkForm {
    /// A Markdown link or image in the body: everything but letters, digits and `-_.!~*'()` escaped, so a name with
    /// spaces stays one link
    Markdown,
    /// A value, such as a frontmatter's `icon:` or a bookmark's attribute `image`: only `%` escaped, so the name reads
    /// as written
    Value,
}

/// The workspace path a page at `page` links by `src`, `None` for web and data URLs, absolute paths, anchors and
/// paths outside the workspace
#[must_use]
pub fn resolve(page: &str, src: &str) -> Option<String> {
    let src = src.trim();
    let has_scheme = src
        .split_once(':')
        .is_some_and(|(scheme, _)| is_scheme(scheme));
    if src.is_empty() || has_scheme || src.starts_with('/') || src.starts_with('#') {
        return None;
    }
    let raw = src.split(['?', '#']).next().unwrap_or("");
    let mut parts: Vec<String> = parent(page)
        .split('/')
        .filter(|p| !p.is_empty())
        .map(String::from)
        .collect();
    for segment in raw.split('/') {
        let part = decode(segment);
        match part.as_str() {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            _ if part.contains('/') => return None,
            _ => parts.push(part),
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// Whether a page's `icon:` or `cover:` names a file, rather than an emoji or a built-in cover such as `sand`, by the
/// spec's page keys: a value with a `/` or a file extension, such as `favicon.ico`, is a path
#[must_use]
pub fn names_a_file(value: &str) -> bool {
    let path = value.split(['?', '#']).next().unwrap_or("");
    if path.contains('/') {
        return true;
    }
    path.rsplit_once('.').is_some_and(|(_, extension)| {
        (2..=5).contains(&extension.len()) && extension.chars().all(|c| c.is_ascii_alphanumeric())
    })
}

/// A page's or database's `icon:` as a reader draws it: an emoji, or a file by its path relative to the page or
/// `database.yaml` it is in, which `names_a_file` tells apart
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "specta", derive(serde::Serialize, specta::Type))]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub struct Icon {
    /// The value as written, without the spaces around it
    pub value: String,
    /// Whether `value` is a file's path rather than an emoji
    pub is_file: bool,
}

impl Icon {
    /// The icon an `icon:` of `value` gives, `None` for an empty one
    #[must_use]
    pub fn read(value: &str) -> Option<Icon> {
        let value = value.trim();
        (!value.is_empty()).then(|| Icon {
            value: value.to_string(),
            is_file: names_a_file(value),
        })
    }
}

/// The folder the files added to `page` go in: a page's folder of the same name beside it, where its subpages and
/// the attachments an importer copies live, and for a database's `database.yaml` the database's own folder
#[must_use]
pub fn folder(page: &str) -> String {
    names::companion(page, false).unwrap_or_else(|| parent(page).to_string())
}

/// How `page` links the workspace file `target`, relative to its folder, written in `form`
#[must_use]
pub fn link(page: &str, target: &str, form: LinkForm) -> String {
    relink(page, target, "", form)
}

/// How `page` links the workspace file `target`, relative to its folder, keeping the spelling of the segments
/// `written`, the link as it was, already has; new ones are written in `form`. A query or anchor after `written`'s
/// path stays.
#[must_use]
pub fn relink(page: &str, target: &str, written: &str, form: LinkForm) -> String {
    let folder: Vec<&str> = parent(page).split('/').filter(|p| !p.is_empty()).collect();
    let target: Vec<&str> = target.split('/').collect();
    let shared = folder
        .iter()
        .zip(&target)
        .take_while(|(a, b)| a == b)
        .count();
    let spelled: Vec<(String, &str)> = written
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .split('/')
        .map(|segment| (decode(segment), segment))
        .collect();
    let mut out: Vec<String> = vec!["..".to_string(); folder.len() - shared];
    for segment in &target[shared..] {
        let kept = spelled
            .iter()
            .find(|(decoded, _)| decoded == segment)
            .map(|(_, raw)| (*raw).to_string());
        out.push(kept.unwrap_or_else(|| encode(segment, form)));
    }
    let mut next = out.join("/");
    if let Some(at) = written.find(['?', '#']) {
        next.push_str(&written[at..]);
    }
    next
}

/// A segment percent-decoded, as written when it doesn't decode, such as a lone `%` in a file name
#[must_use]
pub fn decode(segment: &str) -> String {
    percent_decode_str(segment)
        .decode_utf8()
        .map_or_else(|_| segment.to_string(), |s| s.to_string())
}

/// A segment of a link written in `form`
#[must_use]
pub fn encode(segment: &str, form: LinkForm) -> String {
    match form {
        LinkForm::Markdown => utf8_percent_encode(segment, COMPONENT).to_string(),
        LinkForm::Value => segment.replace('%', "%25"),
    }
}

fn is_scheme(scheme: &str) -> bool {
    let mut chars = scheme.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_value_with_a_slash_or_an_extension_names_a_file() {
        for icon in [
            "favicon.ico",
            "Kyoto/logo",
            "logo.svg?v=2",
            "../icons/tea.webp",
        ] {
            assert!(names_a_file(icon), "{icon}");
        }
        for icon in ["🌱", "sand", "v1.0.0.", "x.toolong"] {
            assert!(!names_a_file(icon), "{icon}");
        }
    }

    #[test]
    fn an_icon_reads_as_an_emoji_or_a_file_and_an_empty_one_as_none() {
        let emoji = Icon::read(" 🌱 ").unwrap();
        assert_eq!((emoji.value.as_str(), emoji.is_file), ("🌱", false));
        let file = Icon::read("Kyoto/logo.png").unwrap();
        assert_eq!(
            (file.value.as_str(), file.is_file),
            ("Kyoto/logo.png", true)
        );
        assert_eq!(Icon::read("  "), None);
    }

    #[test]
    fn resolves_relative_to_the_page_each_segment_decoded() {
        assert_eq!(
            resolve("Trips/Kyoto.md", "Kyoto/photo%201%20%26%20more.png").as_deref(),
            Some("Trips/Kyoto/photo 1 & more.png")
        );
        assert_eq!(
            resolve("Home.md", "./img.png?v=2").as_deref(),
            Some("img.png")
        );
        assert_eq!(
            resolve("A/B/Page.md", "../../Files/x.jpg").as_deref(),
            Some("Files/x.jpg")
        );
        assert_eq!(
            resolve("Books/database.yaml", "cover.jpg").as_deref(),
            Some("Books/cover.jpg")
        );
    }

    #[test]
    fn resolves_nothing_outside_the_workspace_or_on_the_web() {
        assert_eq!(resolve("A/Page.md", "../../x.jpg"), None);
        assert_eq!(resolve("Page.md", "a%2F..%2F..%2Fx.png"), None);
        assert_eq!(resolve("Page.md", "https://example.com/x.png"), None);
        assert_eq!(resolve("Page.md", "data:image/png;base64,AAAA"), None);
        assert_eq!(resolve("Page.md", "/etc/x.png"), None);
        assert_eq!(resolve("Page.md", "#top"), None);
        assert_eq!(resolve("Page.md", " "), None);
    }

    #[test]
    fn puts_a_pages_files_beside_it_and_a_databases_in_its_folder() {
        assert_eq!(folder("Trips/Kyoto.md"), "Trips/Kyoto");
        assert_eq!(folder("Books/database.yaml"), "Books");
        assert_eq!(folder("Home.md"), "Home");
    }

    #[test]
    fn writes_a_link_that_resolves_back_to_its_file() {
        for form in [LinkForm::Markdown, LinkForm::Value] {
            for (page, target) in [
                ("Trips/Kyoto.md", "Trips/Kyoto/100% fun (1).png"),
                ("Books/database.yaml", "Books/cover.jpg"),
                ("Home.md", "Home/icon.svg"),
                ("A/B/Page.md", "A/Files/x y.jpg"),
            ] {
                let written = link(page, target, form);
                assert_eq!(
                    resolve(page, &written).as_deref(),
                    Some(target),
                    "{written}"
                );
            }
        }
        assert_eq!(
            link("Trips/Kyoto.md", "Trips/Kyoto/a b.png", LinkForm::Markdown),
            "Kyoto/a%20b.png"
        );
        assert_eq!(
            link("Trips/Kyoto.md", "Trips/Kyoto/a b.png", LinkForm::Value),
            "Kyoto/a b.png"
        );
        assert_eq!(
            link("A/B/Page.md", "A/Files/x.jpg", LinkForm::Value),
            "../Files/x.jpg"
        );
    }
}
