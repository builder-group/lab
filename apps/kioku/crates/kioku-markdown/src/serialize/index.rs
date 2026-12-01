//! What the serializer knows about the page as it was read: every node by its span, where it stood, and its line
//! prefixes, so a kept node's bytes can be found, checked and moved.

use std::collections::HashMap;

use crate::ast::{Block, BlockKind, Document, Inline, InlineKind, Span};
use crate::layout::{self, Chain, Seg};

pub(super) struct Index<'d> {
    pub text: &'d str,
    pub doc: &'d Document,
    blocks: HashMap<Span, BlockInfo<'d>>,
    inlines: HashMap<Span, InlineInfo<'d>>,
    /// The root's pieces, the frontmatter first: `(span, index)`
    pub root: Vec<Span>,
    /// The line ending new lines get: the page's first one
    pub nl: &'static str,
}

#[derive(Clone)]
pub(super) struct BlockInfo<'d> {
    /// `None` for the frontmatter
    pub block: Option<&'d Block>,
    /// The container it stands in, `0` for the page, and its place there
    pub parent: usize,
    pub index: usize,
    /// Its container's line prefix
    pub chain: Chain,
    /// Columns of spaces before it beyond `chain`
    pub lead: usize,
    /// The longest closing directive fence in it, itself included; `0` when it holds none
    pub fence: usize,
    /// Whether it's a list item's first block on the marker's line, where `lead` is the marker's width
    pub on_marker: bool,
}

#[derive(Clone, Copy)]
pub(super) struct InlineInfo<'d> {
    pub node: &'d Inline,
    /// Whether it starts a line of a paragraph or setext heading, where block syntax would count
    pub line_start: bool,
}

impl<'d> Index<'d> {
    pub fn new(text: &'d str, doc: &'d Document) -> Index<'d> {
        let nl = match text.find('\n') {
            Some(at) if at > 0 && text.as_bytes()[at - 1] == b'\r' => "\r\n",
            _ => "\n",
        };
        let mut index = Index {
            text,
            doc,
            blocks: HashMap::new(),
            inlines: HashMap::new(),
            root: Vec::new(),
            nl,
        };
        let mut next = 1;
        if let Some(frontmatter) = &doc.frontmatter {
            index.root.push(frontmatter.span);
            index.blocks.insert(
                frontmatter.span,
                BlockInfo {
                    block: None,
                    parent: 0,
                    index: 0,
                    chain: Chain::default(),
                    lead: 0,
                    fence: 0,
                    on_marker: false,
                },
            );
        }
        let offset = index.root.len();
        index.root.extend(doc.blocks.iter().map(|b| b.span));
        index.add_blocks(&doc.blocks, 0, offset, &Chain::default(), &mut next);
        index
    }

    fn add_blocks(
        &mut self,
        blocks: &'d [Block],
        parent: usize,
        offset: usize,
        chain: &Chain,
        next: &mut usize,
    ) -> usize {
        let mut fence = 0;
        for (i, block) in blocks.iter().enumerate() {
            let lead = lead(self.text, block.span.0, chain);
            let id = *next;
            *next += 1;
            let mut inner = 0;
            match &block.kind {
                BlockKind::Paragraph { content, .. } => self.add_inlines(content, true),
                BlockKind::Heading {
                    content, setext, ..
                } => self.add_inlines(content, *setext),
                BlockKind::Item {
                    indent,
                    lead: item_lead,
                    children,
                    ..
                } => {
                    let inner_chain = chain.with(Seg::Space(item_lead + indent));
                    inner = self.add_blocks(children, id, 0, &inner_chain, next);
                    if let Some(first) = children.first() {
                        if !self.text[block.span.0..first.span.0].contains('\n') {
                            if let Some(info) = self.blocks.get_mut(&first.span) {
                                info.on_marker = true;
                            }
                        }
                    }
                }
                BlockKind::Quote { children } => {
                    let inner_chain = chain.with(Seg::Space(lead)).with(Seg::Quote);
                    inner = self.add_blocks(children, id, 0, &inner_chain, next);
                }
                BlockKind::Callout {
                    title, children, ..
                } => {
                    if let Some(title) = title {
                        self.add_inlines(&title.content, false);
                    }
                    let inner_chain = chain.with(Seg::Space(lead)).with(Seg::Quote);
                    inner = self.add_blocks(children, id, 0, &inner_chain, next);
                }
                BlockKind::Directive {
                    title,
                    children,
                    fence: own,
                    closed,
                    ..
                } => {
                    if let Some(title) = title {
                        self.add_inlines(&title.content, false);
                    }
                    let inner_chain = chain.with(Seg::Space(lead));
                    // Only closing fences close directives around them, so an unclosed one doesn't count
                    let own = if *closed { *own } else { 0 };
                    inner = self
                        .add_blocks(children, id, 0, &inner_chain, next)
                        .max(own);
                }
                BlockKind::Table { rows, .. } => {
                    for row in rows {
                        for cell in &row.cells {
                            self.add_inlines(&cell.content, false);
                        }
                    }
                }
                _ => {}
            }
            fence = fence.max(inner);
            // An outer block wins over an inner one with the same span
            self.blocks.insert(
                block.span,
                BlockInfo {
                    block: Some(block),
                    parent,
                    index: offset + i,
                    chain: chain.clone(),
                    lead,
                    fence: inner,
                    on_marker: false,
                },
            );
        }
        fence
    }

    /// `lines`: a paragraph's or setext heading's content, where nodes after a break start lines.
    /// `first`: whether the first node starts a line.
    fn add_inlines(&mut self, nodes: &'d [Inline], lines: bool) {
        self.add_inline_list(nodes, lines, lines);
    }

    fn add_inline_list(&mut self, nodes: &'d [Inline], lines: bool, first: bool) {
        let mut line_start = first;
        for node in nodes {
            self.inlines
                .entry(node.span)
                .or_insert(InlineInfo { node, line_start });
            line_start =
                lines && matches!(node.kind, InlineKind::SoftBreak | InlineKind::LineBreak);
            match &node.kind {
                InlineKind::Emph { children }
                | InlineKind::Strong { children }
                | InlineKind::Strike { children }
                | InlineKind::Underline { children }
                | InlineKind::Highlight { children }
                | InlineKind::Link { children, .. }
                | InlineKind::Image { children, .. }
                | InlineKind::WikiLink { children, .. }
                | InlineKind::Span { children, .. } => self.add_inline_list(children, lines, false),
                _ => {}
            }
        }
    }

    pub fn block(&self, span: Span) -> Option<&BlockInfo<'d>> {
        self.blocks.get(&span)
    }

    pub fn inline(&self, span: Span) -> Option<InlineInfo<'d>> {
        self.inlines.get(&span).copied()
    }

    /// Whether `b` stood right after `a` in the same container
    pub fn adjacent(&self, a: Span, b: Span) -> bool {
        match (self.blocks.get(&a), self.blocks.get(&b)) {
            (Some(a), Some(b)) => a.parent == b.parent && a.index + 1 == b.index,
            _ => false,
        }
    }
}

/// Columns of spaces before the block starting at `at`, beyond `chain`
pub(super) fn lead(text: &str, at: usize, chain: &Chain) -> usize {
    let line_start = text[..at].rfind('\n').map_or(0, |i| i + 1);
    let line = &text[line_start..];
    let col = layout::column(line, at - line_start);
    col.saturating_sub(layout::strip(line, chain, true).col)
}
