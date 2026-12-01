//! What a reader accepts beyond the body spec's canonical forms, by `COMPATIBILITY.md`, where it reads as a rule of
//! its own: GFM's footnote references kept as written, and the leading level-1 heading that a file from another tool
//! without `title:` takes its title from. Tolerance that is part of reading a core form stays with that form, such
//! as `::: toggle` in `syntax::colon_line` and single-quoted attribute values in `attrs`. Obsidian's comments are
//! comrak's.

use super::inline::{literal, piece};
use super::Ctx;
use crate::ast::{Block, BlockKind, Frontmatter, Inline, InlineKind, Span, Title};
use crate::extract::plain_text;

impl Ctx<'_> {
    /// Splits footnote references, `[^1]`, whose definition is missing out of text nodes, kept as written
    pub(super) fn reserved(&self, nodes: Vec<Inline>) -> Vec<Inline> {
        let mut out = Vec::with_capacity(nodes.len());
        for node in nodes {
            let InlineKind::Text { text } = &node.kind else {
                out.push(node);
                continue;
            };
            if !text.contains("[^") {
                out.push(node);
                continue;
            }
            let Some(map) = self.map(&node) else {
                out.push(node);
                continue;
            };
            let mut last = 0;
            let mut k = 0;
            while k < text.len() {
                let found = if text[k..].starts_with("[^") && literal(&map, k, k + 2) {
                    footnote_label(&text[k + 2..])
                        .filter(|len| literal(&map, k, k + 3 + len))
                        .map(|len| k + 3 + len)
                } else {
                    None
                };
                let Some(end) = found else {
                    k += text[k..].chars().next().map_or(1, char::len_utf8);
                    continue;
                };
                out.extend(piece(&node, &map, last, k));
                let span = Span(node.span.0 + map[k], node.span.0 + map[end]);
                let source = span.of(self.text).to_string();
                out.push(Inline {
                    span,
                    kind: InlineKind::Footnote { text: source },
                });
                last = end;
                k = end;
            }
            if last == 0 {
                out.push(node);
            } else {
                out.extend(piece(&node, &map, last, text.len()));
            }
        }
        out
    }
}

/// The length of a footnote reference's label at the start of `text`, after `[^`, when a `]` closes it
fn footnote_label(text: &str) -> Option<usize> {
    let len = text.find(|c: char| c == ']' || c == '[' || c.is_whitespace())?;
    (len > 0 && text[len..].starts_with(']')).then_some(len)
}

/// The title a page without `title:` takes from its body: the body's first block when it is a level-1 heading
pub(super) fn leading_title(
    text: &str,
    frontmatter: Option<&Frontmatter>,
    blocks: &[Block],
) -> Option<Title> {
    if frontmatter.is_some_and(|f| has_title_key(f.yaml.of(text))) {
        return None;
    }
    match blocks.first() {
        Some(Block {
            span,
            kind: BlockKind::Heading {
                level: 1, content, ..
            },
        }) => Some(Title {
            span: *span,
            text: plain_text(content).trim().to_string(),
        }),
        _ => None,
    }
}

/// Whether frontmatter's YAML has a top-level `title` key
fn has_title_key(yaml: &str) -> bool {
    yaml.lines().any(|line| {
        ["title", "\"title\"", "'title'"].iter().any(|key| {
            line.strip_prefix(key).is_some_and(|rest| {
                let rest = rest.trim_start_matches([' ', '\t']);
                rest.strip_prefix(':')
                    .is_some_and(|after| after.is_empty() || after.starts_with([' ', '\t']))
            })
        })
    })
}
