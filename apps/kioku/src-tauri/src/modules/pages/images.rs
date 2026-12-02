//! Files a page links by relative path: images and attachments in its text, and an image `icon` or `cover` in its
//! frontmatter. They are read as the window reads them (`imagePath` in `src/modules/workspace/media-path.ts`): each
//! segment percent-decoded, relative to the page's folder. When pages move, `follow` points them at their files'
//! new places, keeping how each segment was written.

use crate::modules::files;
use kioku_format::frontmatter::{self, Refusal};
use kioku_format::names::parent;
use kioku_markdown::{walk, Block, BlockKind, Inline, InlineKind};
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use serde_json::{Map, Value};

/// What `encodeURIComponent` leaves as it is, as the window writes a link to an image it added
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

/// The workspace path a page at `page` links by `src`, `None` for web and data URLs, absolute paths, anchors and
/// paths outside the workspace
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
    return (!parts.is_empty()).then(|| parts.join("/"));
}

/// Points what a page links by relative path at where its files went, after the page moved from `before` to
/// `after`. `moved` names a file's new path when it moved too, and only links to files that `exists` are followed,
/// so a broken link stays as written. Links in code, math and HTML stay text. `None` when nothing changed.
pub fn follow(
    text: &str,
    before: &str,
    after: &str,
    moved: &dyn Fn(&str) -> Option<String>,
    exists: &dyn Fn(&str) -> bool,
) -> Result<Option<String>, Refusal> {
    let place = |src: &str, encode: fn(&str) -> String| -> Option<String> {
        let target = resolve(before, src)?;
        if !exists(&target) {
            return None;
        }
        let target = moved(&target).unwrap_or(target);
        if resolve(after, src).as_deref() == Some(target.as_str()) {
            return None;
        }
        return Some(relative(after, &target, src, encode));
    };
    let mut set = Map::new();
    let (properties, _) = frontmatter::parse(text);
    for key in ["icon", "cover"] {
        let Some(Value::String(value)) = properties.get(key) else {
            continue;
        };
        if !files::is_image(value) {
            continue;
        }
        if let Some(next) = place(value, escape_percent) {
            set.insert(key.to_string(), Value::String(next));
        }
    }
    let text_now = if set.is_empty() {
        None
    } else {
        Some(frontmatter::set(text, &set, &[])?)
    };
    let current = text_now.as_deref().unwrap_or(text);
    let document = kioku_markdown::parse(current);
    let destinations = destinations(current, &document.blocks);
    let mut out = String::with_capacity(current.len());
    let mut copied = 0;
    for (start, end) in destinations {
        let Some(next) = place(&current[start..end], encode_component) else {
            continue;
        };
        out.push_str(&current[copied..start]);
        out.push_str(&next);
        copied = end;
    }
    let linked = if copied == 0 {
        text_now
    } else {
        out.push_str(&current[copied..]);
        Some(out)
    };
    // A bookmark's image and icon and an embed's poster, in their fence's YAML as the window writes an icon
    let current = linked.as_deref().unwrap_or(text);
    let in_fences = super::links::rewrite_fence_keys(
        current,
        &["bookmark", "embed"],
        &["image", "icon"],
        &|value| place(value, escape_percent),
    );
    return Ok(in_fences.or(linked));
}

/// How a page at `page` links the workspace file `target`, relative to its folder. Segments `src` already wrote
/// keep its spelling; new ones are written by `encode`.
fn relative(page: &str, target: &str, src: &str, encode: fn(&str) -> String) -> String {
    let folder: Vec<&str> = parent(page).split('/').filter(|p| !p.is_empty()).collect();
    let target: Vec<&str> = target.split('/').collect();
    let shared = folder
        .iter()
        .zip(&target)
        .take_while(|(a, b)| a == b)
        .count();
    let spelled: Vec<(String, &str)> = src
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .split('/')
        .map(|segment| (decode(segment), segment))
        .collect();
    let mut out: Vec<String> = vec!["..".to_string(); folder.len() - shared];
    for segment in &target[shared..] {
        let written = spelled
            .iter()
            .find(|(decoded, _)| decoded == segment)
            .map(|(_, raw)| raw.to_string());
        out.push(written.unwrap_or_else(|| encode(segment)));
    }
    let mut next = out.join("/");
    // A query or anchor after the path stays
    if let Some(at) = src.find(['?', '#']) {
        next.push_str(&src[at..]);
    }
    return next;
}

/// The byte ranges of the destinations of links and images in `blocks`, in page order
pub(super) fn destinations(text: &str, blocks: &[Block]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    for block in walk(blocks) {
        match &block.kind {
            BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } => {
                push_inline_destinations(text, content, &mut out)
            }
            BlockKind::Callout { title, .. } | BlockKind::Container { title, .. } => {
                if let Some(title) = title {
                    push_inline_destinations(text, &title.content, &mut out);
                }
            }
            BlockKind::Table { rows, .. } => {
                for cell in rows.iter().flat_map(|row| &row.cells) {
                    push_inline_destinations(text, &cell.content, &mut out);
                }
            }
            _ => {}
        }
    }
    return out;
}

fn push_inline_destinations(text: &str, nodes: &[Inline], out: &mut Vec<(usize, usize)>) {
    for node in nodes {
        match &node.kind {
            InlineKind::Image { url, children, .. }
            | InlineKind::Link {
                url,
                children,
                autolink: false,
                ..
            } => {
                let source = &text[node.span.start..node.span.end];
                if let Some((start, end)) = destination(source) {
                    // Only where the source reads as the crate read it, such as not a reference link
                    if decode(&source[start..end]) == decode(url) {
                        out.push((node.span.start + start, node.span.start + end));
                    }
                }
                push_inline_destinations(text, children, out);
            }
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Span { children, .. } => push_inline_destinations(text, children, out),
            _ => {}
        }
    }
}

/// The destination's range in an inline link or image's source, `[text](dest "title")`, without `<` and `>`
fn destination(source: &str) -> Option<(usize, usize)> {
    let bytes = source.as_bytes();
    let mut at = source.find('[')? + 1;
    let mut depth = 1;
    while at < bytes.len() && depth > 0 {
        match bytes[at] {
            b'\\' => at += 1,
            b'[' => depth += 1,
            b']' => depth -= 1,
            _ => {}
        }
        at += 1;
    }
    if depth != 0 || bytes.get(at) != Some(&b'(') {
        return None;
    }
    at += 1;
    while bytes.get(at).is_some_and(|b| b.is_ascii_whitespace()) {
        at += 1;
    }
    if bytes.get(at) == Some(&b'<') {
        let end = at + 1 + source[at + 1..].find('>')?;
        return Some((at + 1, end));
    }
    let start = at;
    let mut parens = 0;
    while let Some(&b) = bytes.get(at) {
        match b {
            b'\\' => at += 1,
            b'(' => parens += 1,
            b')' if parens == 0 => break,
            b')' => parens -= 1,
            _ if b.is_ascii_whitespace() => break,
            _ => {}
        }
        at += 1;
    }
    return (at > start).then_some((start, at.min(bytes.len())));
}

fn decode(segment: &str) -> String {
    return percent_decode_str(segment)
        .decode_utf8()
        .map(|s| s.to_string())
        // A lone `%` in a file name
        .unwrap_or_else(|_| segment.to_string());
}

fn is_scheme(scheme: &str) -> bool {
    let mut chars = scheme.chars();
    return chars.next().is_some_and(|c| c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c));
}

fn encode_component(segment: &str) -> String {
    return utf8_percent_encode(segment, COMPONENT).to_string();
}

/// As the window writes an `icon` or `cover` path, with only `%` escaped
fn escape_percent(segment: &str) -> String {
    return segment.replace('%', "%25");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn moved(from: &str, to: &str) -> impl Fn(&str) -> Option<String> {
        let (from, to) = (from.to_string(), to.to_string());
        return move |path: &str| {
            return path
                .strip_prefix(&format!("{from}/"))
                .map(|rest| format!("{to}/{rest}"));
        };
    }

    #[test]
    fn reads_paths_like_the_window() {
        assert_eq!(
            resolve("Trips/Lisbon.md", "Lisbon/beach%20day.png").as_deref(),
            Some("Trips/Lisbon/beach day.png")
        );
        assert_eq!(
            resolve("Trips/Lisbon.md", "../shared.png?x=1").as_deref(),
            Some("shared.png")
        );
        assert_eq!(resolve("Lisbon.md", "../out.png"), None);
        assert_eq!(resolve("Lisbon.md", "https://example.com/a.png"), None);
        assert_eq!(resolve("Lisbon.md", "data:image/png;base64,xx"), None);
    }

    #[test]
    fn follows_a_renamed_folder_and_a_move_keeping_spelling() {
        let text = "---\nicon: Lisbon/icon%25.png\ncover: sand\n---\n![Beach](Lisbon/beach%20day.png \"At noon\") and [map](<../Maps/city map.pdf>), [site](https://example.com), `![](Lisbon/code.png)`\n";
        let exists = |_: &str| true;
        let renamed = follow(
            text,
            "Trips/Lisbon.md",
            "Trips/Porto.md",
            &moved("Trips/Lisbon", "Trips/Porto"),
            &exists,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            renamed,
            "---\nicon: Porto/icon%25.png\ncover: sand\n---\n![Beach](Porto/beach%20day.png \"At noon\") and [map](<../Maps/city map.pdf>), [site](https://example.com), `![](Lisbon/code.png)`\n"
        );
        // Moved into another folder with its folder of images, only links leaving it change
        let moved_page = follow(
            text,
            "Trips/Lisbon.md",
            "Archive/2024/Lisbon.md",
            &moved("Trips/Lisbon", "Archive/2024/Lisbon"),
            &exists,
        )
        .unwrap()
        .unwrap();
        assert!(moved_page.contains("![Beach](Lisbon/beach%20day.png \"At noon\")"));
        assert!(moved_page.contains("[map](<../../Maps/city map.pdf>)"));
        assert!(moved_page.starts_with("---\nicon: Lisbon/icon%25.png\n"));
    }

    #[test]
    fn follows_a_bookmarks_image_and_icon_and_an_embeds_poster() {
        let text = "![Beach](Lisbon/beach.png)\n\n```kioku-bookmark\nurl: https://example.com/tides\ntitle: Tides\nimage: Lisbon/example.com tides.jpg\nicon: \"Lisbon/example.com.png\" # shared\n```\n\n> ```kioku-embed\n> url: https://youtu.be/QEcGImetsBc\n> image: Lisbon/youtube.com QEcGImetsBc.jpg\n> ```\n\n```yaml\nimage: Lisbon/kept.png\n```\n";
        let renamed = follow(
            text,
            "Trips/Lisbon.md",
            "Trips/Porto.md",
            &moved("Trips/Lisbon", "Trips/Porto"),
            &|_| true,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            renamed,
            "![Beach](Porto/beach.png)\n\n```kioku-bookmark\nurl: https://example.com/tides\ntitle: Tides\nimage: Porto/example.com tides.jpg\nicon: \"Porto/example.com.png\" # shared\n```\n\n> ```kioku-embed\n> url: https://youtu.be/QEcGImetsBc\n> image: Porto/youtube.com QEcGImetsBc.jpg\n> ```\n\n```yaml\nimage: Lisbon/kept.png\n```\n"
        );
    }

    #[test]
    fn leaves_broken_links_and_unmoved_pages_as_written() {
        let text = "![Gone](Lisbon/gone.png)\n";
        let none = |_: &str| None;
        assert_eq!(
            follow(text, "Lisbon.md", "Porto.md", &none, &|_| false).unwrap(),
            None
        );
        assert_eq!(
            follow(text, "Lisbon.md", "Lisbon.md", &none, &|_| true).unwrap(),
            None
        );
    }
}
