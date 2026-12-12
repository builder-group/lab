//! What the serializer knows about the page as it was read: every node by its span, where it stood, and its line
//! prefixes, so a kept node's bytes can be found, checked and moved.

use std::collections::{HashMap, HashSet};

use crate::ast::{Anchor, Attrs, Block, BlockKind, Document, Inline, InlineKind, Span};
use crate::layout::{self, Chain, Seg};

pub(super) struct Index<'d> {
    pub text: &'d str,
    pub doc: &'d Document,
    blocks: HashMap<Span, BlockInfo<'d>>,
    inlines: HashMap<Span, InlineInfo<'d>>,
    rows: HashSet<Span>,
    /// The attributes and anchor at the end of a block's lead text that belong to a list item or quote around it,
    /// by the block's span: an item's first paragraph carries the item's
    carried: HashMap<Span, Carried<'d>>,
    /// Where the page's empty lines are, at any depth, in page order
    empty_lines: Vec<usize>,
    /// The root's pieces, the frontmatter first: `(span, index)`
    pub root: Vec<Span>,
    /// The line ending new lines get: the page's first one, `\n` when it has none
    pub nl: &'static str,
}

/// A holder's attributes and anchor, written at the end of its lead text
#[derive(Clone, Copy, Default, PartialEq)]
pub(super) struct Carried<'d> {
    pub attrs: Option<&'d Attrs>,
    pub anchor: Option<&'d Anchor>,
}

#[derive(Clone)]
pub(super) struct BlockInfo<'d> {
    /// `None` for the frontmatter
    pub block: Option<&'d Block>,
    /// Its own id, and the container it stands in, `0` for the page, and its place there
    pub id: usize,
    pub parent: usize,
    pub index: usize,
    /// Its container's line prefix
    pub chain: Chain,
    /// Columns of spaces before it beyond `chain`
    pub lead: usize,
    /// Its colons, for a container
    pub colons: Option<usize>,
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
        let rest = &text[layout::line_end(text, 0)..];
        let nl = if rest.starts_with("\r\n") {
            "\r\n"
        } else if rest.starts_with('\r') {
            "\r"
        } else {
            "\n"
        };
        let mut index = Index {
            text,
            doc,
            blocks: HashMap::new(),
            inlines: HashMap::new(),
            rows: HashSet::new(),
            carried: HashMap::new(),
            empty_lines: Vec::new(),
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
                    id: 0,
                    parent: 0,
                    index: 0,
                    chain: Chain::default(),
                    lead: 0,
                    colons: None,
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
    ) {
        for (i, block) in blocks.iter().enumerate() {
            let lead = if block.is_empty_line() {
                self.empty_lines.push(block.span.start);
                0
            } else {
                lead(self.text, block.span.start, chain)
            };
            let id = *next;
            *next += 1;
            let mut colons = None;
            match &block.kind {
                BlockKind::Paragraph { content, .. } => self.add_inlines(content, true),
                BlockKind::Heading {
                    content, setext, ..
                } => self.add_inlines(content, *setext),
                BlockKind::Item {
                    indent,
                    lead: item_lead,
                    attrs,
                    anchor,
                    children,
                    ..
                } => {
                    self.carry(children, attrs.as_ref(), anchor.as_ref());
                    let inner_chain = chain.with(Seg::Space(item_lead + indent));
                    self.add_blocks(children, id, 0, &inner_chain, next);
                    if let Some(first) = children.first() {
                        if !layout::has_ending(&self.text[block.span.start..first.span.start]) {
                            if let Some(info) = self.blocks.get_mut(&first.span) {
                                info.on_marker = true;
                            }
                        }
                    }
                }
                BlockKind::Quote {
                    attrs,
                    anchor,
                    children,
                } => {
                    self.carry(children, attrs.as_ref(), anchor.as_ref());
                    let inner_chain = chain.with(Seg::Space(lead)).with(Seg::Quote);
                    self.add_blocks(children, id, 0, &inner_chain, next);
                }
                BlockKind::Callout {
                    title, children, ..
                } => {
                    // A callout's title is read as blocks, so its start counts as a line's
                    if let Some(title) = title {
                        self.add_inline_list(&title.content, false, true);
                    }
                    let inner_chain = chain.with(Seg::Space(lead)).with(Seg::Quote);
                    self.add_blocks(children, id, 0, &inner_chain, next);
                }
                BlockKind::Container {
                    title,
                    children,
                    fence,
                    ..
                } => {
                    if let Some(title) = title {
                        self.add_inlines(&title.content, false);
                    }
                    colons = Some(*fence);
                    // A container adds no prefix: its blocks' lines carry its parent's
                    self.add_blocks(children, id, 0, chain, next);
                }
                BlockKind::Table { rows, .. } => {
                    for row in rows {
                        self.rows.insert(row.span);
                        for cell in &row.cells {
                            self.add_inlines(&cell.content, false);
                        }
                    }
                }
                _ => {}
            }
            // An outer block wins over an inner one with the same span
            self.blocks.insert(
                block.span,
                BlockInfo {
                    block: Some(block),
                    id,
                    parent,
                    index: offset + i,
                    chain: chain.clone(),
                    lead,
                    colons,
                    on_marker: false,
                },
            );
        }
    }

    /// Records a holder's attributes and anchor on the blocks whose lead text carries them: its first block, and
    /// that block's first while it is a list item or quote, down to a paragraph
    fn carry(
        &mut self,
        children: &'d [Block],
        attrs: Option<&'d Attrs>,
        anchor: Option<&'d Anchor>,
    ) {
        if attrs.is_none() && anchor.is_none() {
            return;
        }
        let mut next = children.first();
        while let Some(block) = next {
            self.carried
                .entry(block.span)
                .or_insert(Carried { attrs, anchor });
            next = match &block.kind {
                BlockKind::Item { children, .. } | BlockKind::Quote { children, .. } => {
                    children.first()
                }
                _ => None,
            };
        }
    }

    /// The holder's attributes and anchor a block's lead text carries, see `carry`
    pub fn carried(&self, span: Span) -> Carried<'d> {
        self.carried.get(&span).copied().unwrap_or_default()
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

    /// Whether a table row of the page has this span
    pub fn is_row(&self, span: Span) -> bool {
        self.rows.contains(&span)
    }

    /// The empty lines between `a` and `b`, when nothing else stood between them in the same container, none when
    /// `b` stood right after `a`. `None` for blocks that didn't stand so.
    pub fn empty_lines_between(&self, a: Span, b: Span) -> Option<&[usize]> {
        let (Some(first), Some(second)) = (self.blocks.get(&a), self.blocks.get(&b)) else {
            return None;
        };
        if first.parent != second.parent || first.index >= second.index {
            return None;
        }
        let lines = self.empty_lines_in(a.end, b.start);
        let is_all = lines.len() == second.index - first.index - 1
            && lines.iter().all(|&at| {
                let info = self.blocks.get(&Span::new(at, at));
                info.is_some_and(|info| info.parent == first.parent)
            });
        is_all.then_some(lines)
    }

    /// The empty lines between two places of the page, `from` and `to` themselves aside
    pub fn empty_lines_in(&self, from: usize, to: usize) -> &[usize] {
        let start = self.empty_lines.partition_point(|&at| at <= from);
        let end = self.empty_lines.partition_point(|&at| at < to);
        &self.empty_lines[start..end.max(start)]
    }
}

/// Columns of spaces before the block starting at `at`, beyond `chain`
pub(super) fn lead(text: &str, at: usize, chain: &Chain) -> usize {
    let line_start = layout::line_start(text, at);
    let line = &text[line_start..];
    let col = layout::column(line, at - line_start);
    col.saturating_sub(layout::strip(line, chain, true).col)
}
