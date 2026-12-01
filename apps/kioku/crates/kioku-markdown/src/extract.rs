//! `extract`: the facts the index and MCP read from a page. Everything comes from the parsed tree, so syntax in
//! code spans, code blocks, fences, math and HTML never counts.

use serde::{Deserialize, Serialize};

use crate::ast::{plain_text, walk, BlockKind, Document, Inline, InlineKind, Line, Span};

/// What [`extract`] reads from a page, each with its span in the page
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[non_exhaustive]
pub struct Extract {
    /// `[[…]]` page links in text, in page order
    pub links: Vec<PageLink>,
    /// Date mentions, in page order
    pub dates: Vec<DateMention>,
    /// Markdown headings, for `[[Page#Heading]]`
    pub headings: Vec<Heading>,
    /// Containers, `:::name`, outer ones first
    pub containers: Vec<NamedBlock>,
    /// Fenced blocks, ```` ```kioku-name@1 ````, by family
    pub fences: Vec<NamedBlock>,
}

/// A page link, `[[target#heading|label]]`
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageLink {
    /// From `[[` or `![[` to `]]`
    pub span: Span,
    /// The page it names, before `#` or `|`
    pub target: String,
    /// The heading after `#`
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heading: Option<String>,
    /// The label after `|` as plain text
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// Whether it's an embed, `![[…]]`
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub embed: bool,
}

/// A date mention, `@2026-12-02`
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DateMention {
    /// From `@` to the mention's end
    pub span: Span,
    /// What follows the `@`
    pub value: String,
    /// The first day, with its time; absent for a template's mention
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<String>,
    /// The last day of a range, with its time
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<String>,
}

/// A heading of a page, Markdown's or a container with a `level`
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Heading {
    /// The heading's block
    pub span: Span,
    /// From 1 to 6
    pub level: u8,
    /// The heading as plain text
    pub text: String,
}

/// A container or fenced block a page uses
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NamedBlock {
    /// The block's span
    pub span: Span,
    /// Its identity or family, as the block's `name`
    pub name: String,
}

/// A page's links, date mentions, Markdown headings, and the containers and fenced blocks it uses, at every depth.
/// Syntax in code, math and HTML doesn't count.
///
/// ```
/// let page = "See [[Garden#Beds|the beds]] on @2026-12-02.\n\n`[[Not a link]]`\n";
/// let facts = kioku_markdown::extract(&kioku_markdown::parse(page));
/// assert_eq!(facts.links.len(), 1);
/// assert_eq!(facts.links[0].target, "Garden");
/// assert_eq!(facts.links[0].heading.as_deref(), Some("Beds"));
/// assert_eq!(facts.links[0].label.as_deref(), Some("the beds"));
/// assert_eq!(facts.dates[0].start.as_deref(), Some("2026-12-02"));
/// ```
#[must_use]
pub fn extract(document: &Document) -> Extract {
    let mut out = Extract::default();
    for block in walk(&document.blocks) {
        match &block.kind {
            BlockKind::Paragraph { content, .. } => inlines(content, &mut out),
            BlockKind::Heading { level, content, .. } => {
                out.headings.push(Heading {
                    span: block.span,
                    level: *level,
                    text: plain_text(content),
                });
                inlines(content, &mut out);
            }
            BlockKind::Callout { title, .. } => line(title.as_ref(), &mut out),
            BlockKind::Container { name, title, .. } => {
                out.containers.push(NamedBlock {
                    span: block.span,
                    name: name.clone(),
                });
                line(title.as_ref(), &mut out);
            }
            BlockKind::FencedBlock { name, .. } => out.fences.push(NamedBlock {
                span: block.span,
                name: name.clone(),
            }),
            BlockKind::Table { rows, .. } => {
                for cell in rows.iter().flat_map(|row| &row.cells) {
                    inlines(&cell.content, &mut out);
                }
            }
            BlockKind::Item { .. }
            | BlockKind::Quote { .. }
            | BlockKind::Code { .. }
            | BlockKind::Math { .. }
            | BlockKind::Rule
            | BlockKind::Html { .. }
            | BlockKind::Comment { .. }
            | BlockKind::Footnote { .. }
            | BlockKind::Definition { .. }
            | BlockKind::AnchorLine { .. } => {}
        }
    }
    out
}

fn line(line: Option<&Line>, out: &mut Extract) {
    if let Some(line) = line {
        inlines(&line.content, out);
    }
}

fn inlines(nodes: &[Inline], out: &mut Extract) {
    for node in nodes {
        match &node.kind {
            InlineKind::WikiLink {
                target,
                heading,
                embed,
                children,
            } => out.links.push(PageLink {
                span: node.span,
                target: target.clone(),
                heading: heading.clone(),
                label: (!children.is_empty()).then(|| plain_text(children)),
                embed: *embed,
            }),
            InlineKind::Date { value, start, end } => out.dates.push(DateMention {
                span: node.span,
                value: value.clone(),
                start: start.clone(),
                end: end.clone(),
            }),
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::Span { children, .. } => inlines(children, out),
            _ => {}
        }
    }
}
