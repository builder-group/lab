//! A page's outline: its headings, Markdown's and containers with a level.

use crate::ast::{plain_text, walk, BlockKind, Document};
use crate::extract::Heading;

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
