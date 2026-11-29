//! Toggles written through `kioku-markdown`: the edit tree's pieces for turning blocks into a `:::toggle`, and the
//! conversion of HTML toggles, `<details><summary>Title</summary>` … `</details>`, into `:::toggle Title` … `:::`.
//!
//! Both build an edit tree that keeps every other block by its span and let the crate's serializer write it, so
//! nested toggles get longer outer fences, moved blocks only change their line prefixes, and the write guard checks
//! that nothing else changed.

use kioku_markdown::{
    Block, BlockKind, EditAttrs, EditBlock, EditDocument, EditFrontmatter, EditInline,
    EditInlineKind, EditInlineNode, EditKind, EditNode, Keep,
};

/// A `:::toggle` holding `children`, with a `{level=n}` for a toggle heading
pub fn toggle(
    title: Vec<EditInline>,
    attrs: Option<EditAttrs>,
    children: Vec<EditBlock>,
) -> EditBlock {
    return EditBlock::Node(Box::new(EditNode {
        span: None,
        kind: EditKind::Directive {
            name: "toggle".to_string(),
            title: (!title.is_empty()).then_some(title),
            attrs,
            closed: true,
            children,
        },
    }));
}

/// `block` with other children, keeping its own fields; `None` for a block that holds no blocks
pub fn with_children(block: &Block, children: Vec<EditBlock>) -> Option<EditBlock> {
    let mut node = EditNode::from_block(block, &EditBlock::keep);
    match &mut node.kind {
        EditKind::Item { children: c, .. }
        | EditKind::Quote { children: c }
        | EditKind::Callout { children: c, .. }
        | EditKind::Directive { children: c, .. } => *c = children,
        _ => return None,
    }
    return Some(EditBlock::Node(Box::new(node)));
}

/// The blocks a block holds, for walking a page's containers
pub fn children_of(block: &Block) -> Option<&[Block]> {
    return match &block.kind {
        BlockKind::Item { children, .. }
        | BlockKind::Quote { children }
        | BlockKind::Callout { children, .. }
        | BlockKind::Directive { children, .. } => Some(children),
        _ => None,
    };
}

/// Writes `blocks` over `original` with the frontmatter kept, through the serializer and the write guard
pub fn write(
    original: &str,
    document: &kioku_markdown::Document,
    blocks: Vec<EditBlock>,
) -> Result<String, String> {
    let edit = EditDocument {
        frontmatter: document
            .frontmatter
            .as_ref()
            .map(|f| EditFrontmatter::Keep(Keep { span: f.span })),
        blocks,
    };
    let output = kioku_markdown::serialize(&edit, original).map_err(|e| e.to_string())?;
    kioku_markdown::check(original, &output.text, &output.changes).map_err(|e| e.to_string())?;
    return Ok(output.text);
}

/// A plain-text title, escaped where it would read as Markdown
fn text_title(text: &str) -> Vec<EditInline> {
    if text.is_empty() {
        return Vec::new();
    }
    return vec![EditInline::Node(Box::new(EditInlineNode {
        span: None,
        kind: EditInlineKind::Text {
            text: text.to_string(),
        },
    }))];
}

// MARK: - HTML toggles

/// A page with its HTML toggles turned into `:::toggle`
#[derive(Debug, Clone, PartialEq)]
pub struct Converted {
    pub text: String,
    /// The toggles' titles, outer ones first
    pub titles: Vec<String>,
    /// `<details>` openings left as they were, since no `</details>` in the same container closes them or they hold
    /// more than the opening
    pub left: usize,
}

/// Turns every `<details>` … `</details>` whose opening and closing are HTML blocks of their own in the same
/// container into a `:::toggle`, nested ones too. The summary becomes the title, a trailing `{attrs}` in it the
/// toggle's attributes, and `open` is dropped, since whether a toggle is open is never written. `None` when the page
/// has none.
pub fn details_to_toggles(text: &str) -> Result<Option<Converted>, String> {
    if !text.contains("<details") && !text.contains("<DETAILS") {
        return Ok(None);
    }
    let document = kioku_markdown::parse(text);
    let mut found = Found::default();
    let (blocks, changed) = convert(&document.blocks, &mut found);
    if !changed {
        return Ok((found.left > 0).then(|| Converted {
            text: text.to_string(),
            titles: Vec::new(),
            left: found.left,
        }));
    }
    return Ok(Some(Converted {
        text: write(text, &document, blocks)?,
        titles: found.titles,
        left: found.left,
    }));
}

#[derive(Default)]
struct Found {
    titles: Vec<String>,
    left: usize,
}

/// The edit tree of a container's blocks, and whether any toggle was turned
fn convert(blocks: &[Block], found: &mut Found) -> (Vec<EditBlock>, bool) {
    let mut out = Vec::with_capacity(blocks.len());
    let mut changed = false;
    let mut i = 0;
    while i < blocks.len() {
        let block = &blocks[i];
        if let BlockKind::Html { text } = &block.kind {
            if text
                .trim_start()
                .to_ascii_lowercase()
                .starts_with("<details")
            {
                let close = summary_of(text).and_then(|s| close_of(blocks, i + 1).map(|c| (s, c)));
                if let Some((summary, close)) = close {
                    let (title, attrs) = title_and_attrs(&summary);
                    found.titles.push(title.clone());
                    let (children, _) = convert(&blocks[i + 1..close], found);
                    out.push(toggle(text_title(&title), attrs, children));
                    changed = true;
                    i = close + 1;
                    continue;
                }
                found.left += 1;
            }
        }
        match children_of(block).map(|c| convert(c, found)) {
            Some((children, true)) => {
                out.push(with_children(block, children).unwrap_or_else(|| EditBlock::keep(block)));
                changed = true;
            }
            _ => out.push(EditBlock::keep(block)),
        }
        i += 1;
    }
    return (out, changed);
}

/// The summary of an HTML block that is only a toggle's opening, `<details>` or `<details open>` with an optional
/// `<summary>…</summary>`, its text without tags and with entities read
fn summary_of(html: &str) -> Option<String> {
    let rest = html.trim();
    let after = strip_prefix_ignore_case(rest, "<details")?;
    if !after.starts_with(['>', ' ', '\t']) {
        return None;
    }
    let tag_end = after.find('>')?;
    let after = after[tag_end + 1..].trim_start();
    if after.is_empty() {
        return Some(String::new());
    }
    let inner = strip_prefix_ignore_case(after, "<summary>")?;
    let end = inner.to_ascii_lowercase().find("</summary>")?;
    if !inner[end + "</summary>".len()..].trim().is_empty() {
        return None;
    }
    return Some(
        decode_entities(&without_tags(&inner[..end]))
            .trim()
            .to_string(),
    );
}

/// The index of the `</details>` that closes a toggle opened before `from`, counting nested ones
fn close_of(blocks: &[Block], from: usize) -> Option<usize> {
    let mut depth = 0;
    for (i, block) in blocks.iter().enumerate().skip(from) {
        let BlockKind::Html { text } = &block.kind else {
            continue;
        };
        if summary_of(text).is_some() {
            depth += 1;
        } else if text.trim().eq_ignore_ascii_case("</details>") {
            if depth == 0 {
                return Some(i);
            }
            depth -= 1;
        }
    }
    return None;
}

/// A summary's text and the `{attrs}` ending it, read as the crate reads a block's first line
fn title_and_attrs(summary: &str) -> (String, Option<EditAttrs>) {
    let line = format!("{summary}\n");
    let document = kioku_markdown::parse(&line);
    if let [Block {
        kind: BlockKind::Paragraph {
            attrs: Some(attrs), ..
        },
        ..
    }] = document.blocks.as_slice()
    {
        let title = line[..attrs.span.0].trim_end().to_string();
        let attrs = EditAttrs {
            span: None,
            entries: attrs.entries.clone(),
        };
        return (title, Some(attrs));
    }
    return (summary.to_string(), None);
}

fn strip_prefix_ignore_case<'a>(text: &'a str, prefix: &str) -> Option<&'a str> {
    let head = text.get(..prefix.len())?;
    return head
        .eq_ignore_ascii_case(prefix)
        .then(|| &text[prefix.len()..]);
}

fn without_tags(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for c in html.chars() {
        match c {
            '<' => in_tag = true,
            '>' if in_tag => in_tag = false,
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    return out;
}

fn decode_entities(text: &str) -> String {
    return text
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", "\u{a0}")
        .replace("&amp;", "&");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn converted(text: &str) -> Converted {
        return details_to_toggles(text).unwrap().expect("a toggle");
    }

    #[test]
    fn turns_details_into_toggles_with_longer_outer_fences() {
        let text = "# Week\n\n<details><summary>Outer {color=blue}</summary>\n\nIntro\n\n<details open><summary>Inner &amp; more</summary>\n\n- [ ] Task [[Page]]\n\n</details>\n\n</details>\n\nAfter\n";
        let done = converted(text);
        assert_eq!(
            done.text,
            "# Week\n\n::::toggle Outer {color=blue}\nIntro\n\n:::toggle Inner & more\n- [ ] Task [[Page]]\n:::\n::::\n\nAfter\n"
        );
        assert_eq!(done.titles, ["Outer", "Inner & more"]);
        assert_eq!(done.left, 0);
    }

    #[test]
    fn turns_details_inside_lists_and_quotes_and_escapes_titles() {
        let text = "- Item\n\n  <details>\n  <summary># not a *heading*</summary>\n\n  Body\n\n  </details>\n\n> <details><summary></summary>\n>\n> Quoted\n>\n> </details>\n";
        let done = converted(text);
        assert_eq!(
            done.text,
            "- Item\n\n  :::toggle # not a \\*heading\\*\n  Body\n  :::\n\n> :::toggle\n> Quoted\n> :::\n"
        );
        let directives = kioku_markdown::extract(&kioku_markdown::parse(&done.text)).directives;
        assert_eq!(directives.len(), 2);
    }

    #[test]
    fn leaves_details_it_cant_pair_and_html_in_code() {
        let text = "<details><summary>Open</summary>\n\n- Item\n\n  </details>\n\n```html\n<details><summary>Code</summary>\n</details>\n```\n";
        let done = converted(text);
        assert_eq!(done.text, text);
        assert!(done.titles.is_empty());
        assert_eq!(done.left, 1);
        assert_eq!(details_to_toggles("No toggles\n").unwrap(), None);
    }

    #[test]
    fn keeps_frontmatter_and_everything_around_byte_for_byte() {
        let text = "---\ntitle: A\n---\nBefore  \nline\n\n<details><summary>T</summary>\n\n| a | b |\n|--|--|\n| 1 | 2 |\n\n</details>\n\n* star list\n";
        let done = converted(text);
        assert_eq!(
            done.text,
            "---\ntitle: A\n---\nBefore  \nline\n\n:::toggle T\n| a | b |\n|--|--|\n| 1 | 2 |\n:::\n\n* star list\n"
        );
    }
}
