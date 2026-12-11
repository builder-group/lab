//! A page's outline: its headings, Markdown's and containers that are one.

use crate::ast::{plain_text, walk, BlockKind, Document};
use crate::extract::Heading;

/// The page's headings in page order, at every depth: Markdown headings, and containers with a `heading` attribute
/// from 1 to 6, as a toggle heading `:::toggle Plans {heading=2}` is. A container's title is its text.
///
/// ```
/// let page = "# Trip\n\n:::toggle Packing {heading=2}\n\n### Tent\n\n:::\n";
/// let headings = kioku_markdown::outline(&kioku_markdown::parse(page));
/// let titles: Vec<_> = headings.iter().map(|h| (h.level, h.text.as_str())).collect();
/// assert_eq!(titles, [(1, "Trip"), (2, "Packing"), (3, "Tent")]);
/// ```
#[must_use]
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
                    .and_then(|attrs| attrs.get("heading"))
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
