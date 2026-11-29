//! What a reader sees of a page: its outline, and its text without syntax, for full-text search.

use crate::ast::{Block, BlockKind, Document, Line};
use crate::extract::{plain_text, Heading};

/// The page's headings in page order, at every depth: Markdown headings, and directives with a `level` attribute
/// from 1 to 6, as a toggle heading `:::toggle Plans {level=2}` is. A directive's title is its text.
pub fn outline(document: &Document) -> Vec<Heading> {
    let mut out = Vec::new();
    outline_blocks(&document.blocks, &mut out);
    out
}

fn outline_blocks(blocks: &[Block], out: &mut Vec<Heading>) {
    for block in blocks {
        match &block.kind {
            BlockKind::Heading { level, content, .. } => out.push(Heading {
                span: block.span,
                level: *level,
                text: plain_text(content),
            }),
            BlockKind::Directive {
                title,
                attrs,
                children,
                ..
            } => {
                let level = attrs
                    .as_ref()
                    .and_then(|attrs| attrs.get("level"))
                    .and_then(|level| level.parse::<u8>().ok())
                    .filter(|level| (1..=6).contains(level));
                if let Some(level) = level {
                    out.push(Heading {
                        span: block.span,
                        level,
                        text: title
                            .as_ref()
                            .map(|title| plain_text(&title.content))
                            .unwrap_or_default(),
                    });
                }
                outline_blocks(children, out);
            }
            BlockKind::Item { children, .. }
            | BlockKind::Quote { children }
            | BlockKind::Callout { children, .. } => outline_blocks(children, out),
            _ => {}
        }
    }
}

/// The page as plain text, one block per line: the text of paragraphs, headings, titles and table cells, code and
/// math as written, and HTML without its tags. ```` ```kioku-name ```` fences are settings, so they're left out,
/// as is the frontmatter.
pub fn search_text(document: &Document) -> String {
    let mut out = String::new();
    text_blocks(&document.blocks, &mut out);
    out
}

fn text_blocks(blocks: &[Block], out: &mut String) {
    for block in blocks {
        match &block.kind {
            BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } => {
                push_line(out, &plain_text(content))
            }
            BlockKind::Item { children, .. } | BlockKind::Quote { children } => {
                text_blocks(children, out)
            }
            BlockKind::Callout {
                title, children, ..
            }
            | BlockKind::Directive {
                title, children, ..
            } => {
                push_title(out, title.as_ref());
                text_blocks(children, out);
            }
            BlockKind::Table { rows, .. } => {
                for row in rows {
                    let cells: Vec<String> = row
                        .cells
                        .iter()
                        .map(|cell| plain_text(&cell.content))
                        .collect();
                    push_line(out, &cells.join(" "));
                }
            }
            BlockKind::Code { text, .. } | BlockKind::Math { text, .. } => push_line(out, text),
            BlockKind::Html { text } => push_line(out, &without_tags(text)),
            BlockKind::Fence { .. } | BlockKind::Rule => {}
        }
    }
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
