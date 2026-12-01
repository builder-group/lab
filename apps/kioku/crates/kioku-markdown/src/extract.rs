//! `extract`: the facts the index and MCP read from a page. Everything comes from the parsed tree, so syntax in
//! code spans, code blocks, fences, math and HTML never counts.

use serde::{Deserialize, Serialize};

use crate::ast::{walk, BlockKind, Document, Inline, InlineKind, Line, Span};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[non_exhaustive]
pub struct Extract {
    /// `[[…]]` page links in text, in page order
    pub links: Vec<PageLink>,
    pub dates: Vec<DateMention>,
    /// Markdown headings, for `[[Page#Heading]]`
    pub headings: Vec<Heading>,
    /// Containers, `:::name`, outer ones first
    pub containers: Vec<NamedBlock>,
    /// Fenced blocks, ```` ```kioku-name@1 ````, by family
    pub fences: Vec<NamedBlock>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageLink {
    pub span: Span,
    pub target: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heading: Option<String>,
    /// The label after `|` as plain text
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub embed: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DateMention {
    pub span: Span,
    pub value: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Heading {
    pub span: Span,
    pub level: u8,
    /// The heading as plain text
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NamedBlock {
    pub span: Span,
    pub name: String,
}

/// Links, date mentions, headings, and the directives and fences a page uses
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

/// Inline nodes as the text a reader sees: marks dropped, links as their label, breaks as spaces
pub fn plain_text(nodes: &[Inline]) -> String {
    let mut out = String::new();
    push_plain(nodes, &mut out);
    out
}

fn push_plain(nodes: &[Inline], out: &mut String) {
    for node in nodes {
        match &node.kind {
            InlineKind::Text { text }
            | InlineKind::Code { text }
            | InlineKind::Math { text, .. } => out.push_str(text),
            InlineKind::SoftBreak | InlineKind::LineBreak => out.push(' '),
            InlineKind::WikiLink {
                target,
                heading,
                children,
                ..
            } => {
                if children.is_empty() {
                    out.push_str(target);
                    if let Some(heading) = heading {
                        out.push('#');
                        out.push_str(heading);
                    }
                } else {
                    push_plain(children, out);
                }
            }
            InlineKind::Date { value, .. } => {
                out.push('@');
                out.push_str(value);
            }
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::Span { children, .. } => push_plain(children, out),
            InlineKind::Html { .. } | InlineKind::Comment { .. } | InlineKind::Footnote { .. } => {}
        }
    }
}
