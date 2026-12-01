//! What a reader sees of a page: its outline, and its text without syntax, for full-text search.

use crate::ast::{walk, BlockKind, Document, Line};
use crate::extract::{plain_text, Heading};

/// The page's headings in page order, at every depth: Markdown headings, and containers with a `level` attribute
/// from 1 to 6, as a toggle heading `:::toggle Plans {level=2}` is. A container's title is its text.
pub fn outline(document: &Document) -> Vec<Heading> {
    walk(&document.blocks)
        .filter_map(|block| match &block.kind {
            BlockKind::Heading { level, content, .. } => Some(Heading {
                span: block.span,
                level: *level,
                text: plain_text(content),
            }),
            BlockKind::Container { title, attrs, .. } => {
                let level = attrs
                    .as_ref()
                    .and_then(|attrs| attrs.get("level"))
                    .and_then(|level| level.parse::<u8>().ok())
                    .filter(|level| (1..=6).contains(level))?;
                Some(Heading {
                    span: block.span,
                    level,
                    text: title
                        .as_ref()
                        .map(|title| plain_text(&title.content))
                        .unwrap_or_default(),
                })
            }
            _ => None,
        })
        .collect()
}

/// The page as plain text, one block per line: the text of paragraphs, headings, titles and table cells, code and
/// math as written, and HTML without its tags. Fenced blocks are settings, and comments and the other reserved forms
/// aren't read, so they're left out, as is the frontmatter.
pub fn search_text(document: &Document) -> String {
    let mut out = String::new();
    for block in walk(&document.blocks) {
        match &block.kind {
            BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } => {
                push_line(&mut out, &plain_text(content))
            }
            BlockKind::Callout { title, .. } | BlockKind::Container { title, .. } => {
                push_title(&mut out, title.as_ref())
            }
            BlockKind::Table { rows, .. } => {
                for row in rows {
                    let cells: Vec<String> = row
                        .cells
                        .iter()
                        .map(|cell| plain_text(&cell.content))
                        .collect();
                    push_line(&mut out, &cells.join(" "));
                }
            }
            BlockKind::Code { text, .. } | BlockKind::Math { text, .. } => {
                push_line(&mut out, text)
            }
            BlockKind::Html { text } => push_line(&mut out, &without_tags(text)),
            BlockKind::Item { .. }
            | BlockKind::Quote { .. }
            | BlockKind::FencedBlock { .. }
            | BlockKind::Rule
            | BlockKind::Comment { .. }
            | BlockKind::Footnote { .. }
            | BlockKind::Definition { .. }
            | BlockKind::AnchorLine { .. } => {}
        }
    }
    out
}

fn push_title(out: &mut String, title: Option<&Line>) {
    if let Some(title) = title {
        push_line(out, &plain_text(&title.content));
    }
}

fn push_line(out: &mut String, text: &str) {
    let text = text.trim();
    if text.is_empty() {
        return;
    }
    out.push_str(text);
    out.push('\n');
}

/// HTML's text: everything outside `<…>`
fn without_tags(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for c in html.chars() {
        match c {
            '<' => in_tag = true,
            '>' if in_tag => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}
