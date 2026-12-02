//! Files a page links by relative path: images and attachments in its text, and an image `icon` or `cover` in its
//! frontmatter, read by `kioku_format::media`. When pages move, `follow` points them at their files' new places,
//! keeping how each segment was written.

use kioku_format::block_settings;
use kioku_format::frontmatter::{self, Refusal};
use kioku_format::media::{self, LinkForm};
use kioku_markdown::{walk, Block, BlockKind, Inline, InlineKind};
use serde_json::{Map, Value};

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
    let place = |src: &str, form: LinkForm| -> Option<String> {
        let target = media::resolve(before, src)?;
        if !exists(&target) {
            return None;
        }
        let target = moved(&target).unwrap_or(target);
        if media::resolve(after, src).as_deref() == Some(target.as_str()) {
            return None;
        }
        return Some(media::relink(after, &target, src, form));
    };
    let mut set = Map::new();
    let (properties, _) = frontmatter::parse(text);
    for key in ["icon", "cover"] {
        let Some(Value::String(value)) = properties.get(key) else {
            continue;
        };
        // An icon may be an emoji and a cover a built-in one, such as `sand`; a web address `place` leaves as it is
        if !media::names_a_file(value) {
            continue;
        }
        if let Some(next) = place(value, LinkForm::Yaml) {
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
        let Some(next) = place(&current[start..end], LinkForm::Markdown) else {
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
    // A bookmark's image and icon and an embed's poster, in their fence's YAML, written as YAML links are
    let current = linked.as_deref().unwrap_or(text);
    let in_fences = super::links::rewrite_fence_keys(
        current,
        &block_settings::BLOCKS,
        &block_settings::FILE_KEYS,
        &|value| place(value, LinkForm::Yaml),
    );
    return Ok(in_fences.or(linked));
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
                    if media::decode(&source[start..end]) == media::decode(url) {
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
    fn follows_an_icon_named_by_its_path_alone() {
        let text = "---\nicon: Lisbon/logo\ncover: Lisbon/beach.heic\n---\nTides\n";
        let renamed = follow(
            text,
            "Trips/Lisbon.md",
            "Trips/Porto.md",
            &moved("Trips/Lisbon", "Trips/Porto"),
            &|_: &str| true,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            renamed,
            "---\nicon: Porto/logo\ncover: Porto/beach.heic\n---\nTides\n"
        );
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
