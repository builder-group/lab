//! A page's text without syntax, for full-text search.

use crate::ast::{plain_text, walk, BlockKind, Document, Line};

/// The page as plain text, one block per line: the text of paragraphs, headings, titles and table cells, code and
/// math as written, and HTML without its tags. Fenced blocks are settings, and comments and the other reserved forms
/// aren't read, so they're left out, as is the frontmatter.
///
/// ```
/// let page = "# Plans\n\n- Pack the **tent** for [[Lisbon|the trip]]\n\n%% a note to self %%\n";
/// let text = kioku_markdown::search_text(&kioku_markdown::parse(page));
/// assert_eq!(text, "Plans\nPack the tent for the trip\n");
/// ```
#[must_use]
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
