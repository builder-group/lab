//! Writing lines of inline content: paragraphs, headings, titles and table cells.
//!
//! A line is a sequence of pieces, inline nodes and `{attrs}`. Between two pieces that stood next to each other in
//! the written node's origin, the original bytes are copied, so a changed word leaves the rest of its line as it
//! was: its delimiters, escapes, a line's prefix after a soft break, the spaces before `{attrs}`.

use super::index::Carried;
use super::{
    attributes_text, attrs_out, edges, escape, BlockCtx, Lead, NodeKind, Placed, Result,
    Unwritable, Writer,
};
use crate::ast::{Align, Attrs, Block, BlockKind, Inline, InlineKind, Span, CELL_BREAK, UNDERLINE};
use crate::date;
use crate::edit::{EditAttrs, EditInline, EditInlineKind, EditRow};
use crate::layout::{self, Chain};

/// The attributes and anchor ending a lead text, after its inline pieces. Each is copied as written while it is
/// the same as the one `tail` read.
fn push_tail<'e>(pieces: &mut Vec<Piece<'e>>, lead: &'e Lead, tail: Carried) {
    if let Some(attrs) = &lead.attrs {
        pieces.push(Piece::Attrs(attrs));
    }
    if let Some(id) = &lead.anchor {
        let origin = tail.anchor.filter(|a| a.id == *id).map(|a| a.span);
        pieces.push(Piece::Anchor(id, origin));
    }
}

/// The pieces of a written node's origin, to find which pieces still stand next to each other
pub(super) struct Layout {
    /// The pieces' spans, in order
    pub spans: Vec<Span>,
    /// Where the bytes before the first piece start, and where those after the last end
    pub start: usize,
    pub end: usize,
    /// Whether the bytes before the first and after the last piece still fit, which they don't when they are
    /// syntax that changed, such as a heading's level
    pub start_ok: bool,
    pub end_ok: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Edge {
    Start,
    End,
    At(Span),
    /// A piece without an origin
    New,
}

impl Layout {
    fn of(span: Span, nodes: &[Inline]) -> Layout {
        Layout {
            spans: nodes.iter().map(|n| n.span).collect(),
            start: span.start,
            end: span.end,
            start_ok: true,
            end_ok: true,
        }
    }

    /// A lead text's layout: its nodes, then the attributes and anchor at its end
    fn with_tail(span: Span, nodes: &[Inline], tail: Carried) -> Layout {
        let mut layout = Layout::of(span, nodes);
        layout.spans.extend(tail.attrs.map(|a| a.span));
        layout.spans.extend(tail.anchor.map(|a| a.span));
        layout.spans.sort_unstable();
        layout
    }

    /// The original bytes between two pieces, when they stood next to each other
    fn between(&self, a: Edge, b: Edge) -> Option<Span> {
        match (a, b) {
            (Edge::Start, Edge::End) => (self.spans.is_empty() && self.start_ok && self.end_ok)
                .then(|| Span::new(self.start, self.end)),
            (Edge::Start, Edge::At(b)) => (self.start_ok && self.spans.first() == Some(&b))
                .then(|| Span::new(self.start, b.start)),
            (Edge::At(a), Edge::End) => {
                (self.end_ok && self.spans.last() == Some(&a)).then(|| Span::new(a.end, self.end))
            }
            (Edge::At(a), Edge::At(b)) => {
                let i = self
                    .spans
                    .binary_search_by_key(&a.start, |s| s.start)
                    .ok()?;
                (self.spans[i] == a && self.spans.get(i + 1) == Some(&b))
                    .then(|| Span::new(a.end, b.start))
            }
            _ => None,
        }
    }
}

#[derive(Clone, Copy)]
enum Piece<'e> {
    Inline(&'e EditInline),
    Attrs(&'e EditAttrs),
    /// A block anchor's id, with the anchor it was read as when it is the same
    Anchor(&'e str, Option<Span>),
}

impl Piece<'_> {
    fn origin(&self) -> Option<Span> {
        match self {
            Piece::Inline(EditInline::Keep(keep)) => Some(keep.span),
            Piece::Inline(EditInline::Node(node)) => node.span,
            Piece::Attrs(attrs) => attrs.span,
            Piece::Anchor(_, span) => *span,
        }
    }

    fn is_break(&self) -> bool {
        matches!(self, Piece::Inline(EditInline::Node(n)) if matches!(n.kind, EditInlineKind::SoftBreak | EditInlineKind::LineBreak))
    }
}

/// How a line's pieces are written
#[derive(Clone)]
struct Ictx {
    /// The prefix of lines after a soft break
    prefix: Chain,
    /// The origin's prefix, to move copied bytes that span lines
    from: Option<Chain>,
    /// A paragraph's lines: breaks are line endings and block syntax counts at line starts. Elsewhere breaks
    /// are spaces.
    lines: bool,
    heading: bool,
    cell: bool,
    bracket: bool,
    item_start: bool,
    /// A paragraph four columns or more into its container, as a to-do's text after its box, where no line starts
    /// a block
    indented: bool,
    /// Inside `*…*`, where emphasis is written with `_` so it doesn't join the stars around it
    stars: bool,
    /// Text at a line's start whose source starts with colons is written again escaped, also where it stayed the
    /// same, since the changed line it is on would otherwise open a container
    colons: bool,
}

/// Where a piece stands in its line
#[derive(Clone, Copy)]
struct At {
    line_start: bool,
    line_end: bool,
    /// The last piece of a paragraph
    block_end: bool,
    after: Option<char>,
    /// Whether a piece after it on its line may write a `$` that would close math
    dollar_after: bool,
}

impl<'d> Writer<'d> {
    fn edge(origin: Option<Span>) -> Edge {
        origin.map_or(Edge::New, Edge::At)
    }

    fn copy_line_bytes(&mut self, span: Span, ictx: &Ictx) {
        let from = ictx.from.clone().unwrap_or_else(|| ictx.prefix.clone());
        self.copy_moved(span, &from, &ictx.prefix);
    }

    /// Copies an inline node's bytes, with the `\\` of an escape they start at, which its span leaves out
    fn copy_piece(&mut self, span: Span, ictx: &Ictx) {
        let is_escaped = |text: &str| (text.len() - text.trim_end_matches('\\').len()) % 2 == 1;
        let text = self.ix.text;
        if is_escaped(&text[..span.start])
            && text[span.start..].starts_with(|c: char| c.is_ascii_punctuation())
            && !is_escaped(&self.out)
        {
            self.push("\\");
        }
        self.copy_line_bytes(span, ictx);
    }

    /// Copies the bytes between two table rows, up to the next one
    fn copy_to_row(&mut self, span: Span, ictx: &Ictx) {
        self.copy_line_bytes(span, ictx);
        // Without a prefix in the page, the row has none to rewrite
        if self.out.ends_with(['\n', '\r']) {
            let prefix = ictx.prefix.render();
            self.push(&prefix);
        }
    }

    pub(super) fn paragraph(
        &mut self,
        content: &[EditInline],
        lead: &Lead,
        origin: Option<&'d Block>,
        ctx: &BlockCtx,
        item_start: bool,
        indented: bool,
    ) -> Result<()> {
        let (layout, tail) = match origin {
            Some(Block {
                span,
                kind:
                    BlockKind::Paragraph {
                        content: c,
                        attrs: a,
                        anchor: x,
                    },
            }) => {
                // The attributes and anchor at its end are its own, or its holder's
                let carried = self.ix.carried(*span);
                let tail = Carried {
                    attrs: a.as_ref().or(carried.attrs),
                    anchor: x.as_ref().or(carried.anchor),
                };
                (Some(Layout::with_tail(*span, c, tail)), tail)
            }
            _ => (None, Carried::default()),
        };
        let content = edges::outside(content, &self.ix);
        let content = edges::without_indent(content, &self.ix);
        // Breaks at the end would end the lead text early, so its attributes go after the last piece of text
        let mut end = content.len();
        while end > 0 && Piece::Inline(&content[end - 1]).is_break() {
            end -= 1;
        }
        let mut pieces: Vec<Piece> = content[..end].iter().map(Piece::Inline).collect();
        // An anchor ends a text, so a block left without one loses it
        let lead = match pieces.is_empty() && lead.attrs.is_none() {
            true => &Lead::default(),
            false => lead,
        };
        push_tail(&mut pieces, lead, tail);
        let orig_attrs = tail.attrs;
        let mut ictx = Ictx {
            prefix: ctx.own.clone(),
            from: ctx.from.clone(),
            lines: true,
            heading: false,
            cell: false,
            bracket: false,
            item_start,
            indented,
            stars: false,
            colons: false,
        };
        let start = self.out.len();
        let runs = self.runs.len();
        self.sequence(&pieces, layout.as_ref(), "", "", &ictx, true, orig_attrs)?;
        // A kept line of colons that closed nothing, such as a stray `:::`, would open a container once text joins it
        let opens = layout::lines(&self.out[start..])
            .skip(1)
            .chain(layout::lines(&self.out[start..]).take(1))
            .any(|line| {
                let rest = &line[layout::strip(line, &ictx.prefix, false).pos.min(line.len())..];
                matches!(
                    crate::syntax::colon_line(rest),
                    Some(crate::syntax::ColonLine::Open { .. })
                )
            });
        // A paragraph written as it was read, as a to-do's `:::` text comrak reads as text, stays as it is
        let unchanged = layout
            .as_ref()
            .is_some_and(|l| self.out[start..] == self.ix.text[l.start..l.end]);
        if opens && !unchanged {
            self.out.truncate(start);
            self.runs.truncate(runs);
            if let Some(last) = self.runs.last_mut() {
                let end = last.2 + (last.1 - last.0);
                if end > start {
                    last.1 -= end - start;
                }
            }
            ictx.colons = true;
            self.sequence(&pieces, layout.as_ref(), "", "", &ictx, true, orig_attrs)?;
        }
        Ok(())
    }

    pub(super) fn heading(
        &mut self,
        level: u8,
        setext: bool,
        content: &[EditInline],
        lead: &Lead,
        origin: Option<&'d Block>,
        ctx: &BlockCtx,
    ) -> Result<()> {
        if !(1..=6).contains(&level) {
            return Err(Unwritable::HeadingLevel { level }.into());
        }
        let setext = setext && level <= 2 && !content.is_empty();
        let (layout, tail) = match origin {
            Some(Block {
                span,
                kind:
                    BlockKind::Heading {
                        level: l,
                        setext: s,
                        content: c,
                        attrs: a,
                        anchor: x,
                    },
            }) => {
                let tail = Carried {
                    attrs: a.as_ref(),
                    anchor: x.as_ref(),
                };
                let mut layout = Layout::with_tail(*span, c, tail);
                let same = *l == level && *s == setext;
                layout.start_ok = same;
                layout.end_ok = same;
                (Some(layout), tail)
            }
            _ => (None, Carried::default()),
        };
        let orig_attrs = tail.attrs;
        let hashes = "#".repeat(usize::from(level));
        let (open, close) = if setext {
            let underline = if level == 1 { "===" } else { "---" };
            let close = format!("{}{}{underline}", self.nl(), ctx.own.render());
            (String::new(), close)
        } else if content.is_empty() && lead.is_empty() {
            (hashes, String::new())
        } else {
            (hashes + " ", String::new())
        };
        let content = edges::outside(content, &self.ix);
        let mut pieces: Vec<Piece> = content.iter().map(Piece::Inline).collect();
        push_tail(&mut pieces, lead, tail);
        let ictx = Ictx {
            prefix: ctx.own.clone(),
            from: ctx.from.clone(),
            lines: setext,
            heading: !setext,
            cell: false,
            bracket: false,
            item_start: false,
            indented: false,
            stars: false,
            colons: false,
        };
        self.sequence(
            &pieces,
            layout.as_ref(),
            &open,
            &close,
            &ictx,
            setext,
            orig_attrs,
        )
    }

    /// A callout's or container's first line: `open`, the title, then `{attrs}` and an anchor
    #[allow(clippy::too_many_arguments)]
    pub(super) fn line(
        &mut self,
        title: &[EditInline],
        lead: &Lead,
        tail: Carried,
        layout: Option<&Layout>,
        open: &str,
        ctx: &BlockCtx,
        block_start: bool,
    ) -> Result<()> {
        let orig_attrs = tail.attrs;
        let title = edges::outside(title, &self.ix);
        let mut pieces: Vec<Piece> = title.iter().map(Piece::Inline).collect();
        push_tail(&mut pieces, lead, tail);
        let ictx = Ictx {
            prefix: ctx.own.clone(),
            from: ctx.from.clone(),
            lines: false,
            heading: false,
            cell: false,
            bracket: false,
            item_start: false,
            indented: false,
            stars: false,
            colons: false,
        };
        self.sequence(&pieces, layout, open, "", &ictx, block_start, orig_attrs)
    }

    /// Writes pieces between `open` and `close`, copying the original bytes between pieces that stood next to
    /// each other, and `layout`'s bytes before the first and after the last when they still fit
    #[allow(clippy::too_many_arguments)]
    fn sequence(
        &mut self,
        pieces: &[Piece],
        layout: Option<&Layout>,
        open: &str,
        close: &str,
        ictx: &Ictx,
        starts_line: bool,
        orig_attrs: Option<&Attrs>,
    ) -> Result<()> {
        // A break ends a line, except in a table cell, where it is `<br>` within the row's line
        let ends_line = |piece: &Piece| !ictx.cell && piece.is_break();
        // Breaks at the end would end the block's line early
        let mut end = pieces.len();
        while end > 0 && ends_line(&pieces[end - 1]) {
            end -= 1;
        }
        let pieces = &pieces[..end];
        let between = |a: Edge, b: Edge| layout.and_then(|l| l.between(a, b));
        if pieces.is_empty() {
            match between(Edge::Start, Edge::End) {
                Some(span) => self.copy_line_bytes(span, ictx),
                None => {
                    self.push(open);
                    self.push(close);
                }
            }
            return Ok(());
        }
        let first = Self::edge(pieces[0].origin());
        match between(Edge::Start, first) {
            Some(span) => self.copy_line_bytes(span, ictx),
            None => self.push(open),
        }
        let mut line_start = starts_line;
        // Whether the pieces after each, up to the line's end, may write a `$`
        let mut dollar_after = vec![false; pieces.len()];
        for i in (0..pieces.len().saturating_sub(1)).rev() {
            let next = &pieces[i + 1];
            dollar_after[i] =
                !ends_line(next) && (dollar_after[i + 1] || self.may_hold_dollar(next));
        }
        for (i, piece) in pieces.iter().enumerate() {
            if i > 0 {
                let a = Self::edge(pieces[i - 1].origin());
                let b = Self::edge(piece.origin());
                match between(a, b) {
                    Some(span) => self.copy_line_bytes(span, ictx),
                    None if pieces[i - 1].is_break() && ictx.lines => {
                        let prefix = ictx.prefix.render();
                        self.push(&prefix);
                    }
                    None if matches!(piece, Piece::Attrs(_) | Piece::Anchor(..))
                        && !self.out.ends_with([' ', '\t']) =>
                    {
                        self.push(" ");
                    }
                    None => {}
                }
            }
            let next = pieces.get(i + 1);
            let at = At {
                line_start,
                // A mark's closing delimiters stand after its last piece
                line_end: match next {
                    Some(next) => ends_line(next),
                    None => close.is_empty() || close.starts_with(['\n', '\r']),
                },
                block_end: next.is_none()
                    && starts_line
                    && ictx.lines
                    && open.is_empty()
                    && close.is_empty(),
                after: match next {
                    Some(next) if ictx.cell && next.is_break() => CELL_BREAK.chars().next(),
                    Some(next) => self.first_char(next),
                    // A setext heading's underline stands on a line of its own
                    None => close.chars().next().filter(|c| !c.is_control()),
                },
                dollar_after: dollar_after[i],
            };
            match piece {
                Piece::Attrs(attrs) => match (attrs.span, orig_attrs) {
                    (Some(span), Some(orig))
                        if orig.span == span && orig.entries == attrs.entries =>
                    {
                        self.copy(span.start, span.end)
                    }
                    _ => {
                        let text = attributes_text(&attrs.entries)?;
                        self.push(&text);
                    }
                },
                Piece::Anchor(id, origin) => match origin {
                    Some(span) => self.copy(span.start, span.end),
                    None => {
                        if !crate::syntax::is_anchor_id(id) {
                            return Err(Unwritable::AnchorId { id: id.to_string() }.into());
                        }
                        self.push("^");
                        self.push(id);
                    }
                },
                Piece::Inline(node) => self.inline(node, ictx, at)?,
            }
            line_start = ictx.lines && piece.is_break();
        }
        let last = Self::edge(pieces[pieces.len() - 1].origin());
        match between(last, Edge::End) {
            Some(span) => self.copy_line_bytes(span, ictx),
            None => self.push(close),
        }
        Ok(())
    }

    /// Whether a piece may write a `$` that would close inline math before it
    fn may_hold_dollar(&self, piece: &Piece) -> bool {
        match piece {
            Piece::Attrs(_) | Piece::Anchor(..) => false,
            Piece::Inline(EditInline::Keep(keep)) => keep.span.of(self.ix.text).contains('$'),
            Piece::Inline(EditInline::Node(node)) => match &node.kind {
                EditInlineKind::Math { .. } => true,
                EditInlineKind::Text { text } => text.contains('$'),
                EditInlineKind::Emph { children }
                | EditInlineKind::Strong { children }
                | EditInlineKind::Strike { children }
                | EditInlineKind::Underline { children }
                | EditInlineKind::Highlight { children }
                | EditInlineKind::Link { children, .. }
                | EditInlineKind::Span { children, .. } => children
                    .iter()
                    .any(|child| self.may_hold_dollar(&Piece::Inline(child))),
                _ => false,
            },
        }
    }

    /// The first character a piece is written with, as far as it can be known before writing it
    fn first_char(&self, piece: &Piece) -> Option<char> {
        let node = match piece {
            // Each after a space
            Piece::Attrs(_) | Piece::Anchor(..) => return Some(' '),
            Piece::Inline(EditInline::Keep(keep)) => {
                return self.ix.text.get(keep.span.start..)?.chars().next()
            }
            Piece::Inline(EditInline::Node(node)) => node,
        };
        Some(match &node.kind {
            EditInlineKind::Text { text } => return text.chars().next(),
            EditInlineKind::SoftBreak | EditInlineKind::LineBreak => '\n',
            EditInlineKind::Code { .. } => '`',
            EditInlineKind::Emph { .. } | EditInlineKind::Strong { .. } => '*',
            EditInlineKind::Strike { .. } => '~',
            EditInlineKind::Underline { .. } => '<',
            EditInlineKind::Highlight { .. } => '=',
            EditInlineKind::Link { .. } | EditInlineKind::Span { .. } => '[',
            EditInlineKind::WikiLink { embed: false, .. } => '[',
            EditInlineKind::Image { .. } | EditInlineKind::WikiLink { .. } => '!',
            EditInlineKind::Date { .. } => '@',
            EditInlineKind::Math { .. } => '$',
            EditInlineKind::Html { .. } => '<',
            EditInlineKind::Comment { .. } => '%',
            EditInlineKind::Footnote { .. } => '[',
        })
    }

    fn inline(&mut self, node: &EditInline, ictx: &Ictx, at: At) -> Result<()> {
        let node = match node {
            EditInline::Keep(keep) => {
                let info = self
                    .ix
                    .inline(keep.span)
                    .ok_or_else(|| Self::unknown(NodeKind::Inline, keep.span))?;
                // Moved to a line's start, where it may read as block syntax: written again with escapes
                if at.line_start
                    && (!info.line_start
                        || (!ictx.indented && is_marker(keep.span, self.ix.text))
                        || (ictx.colons && colon_start(keep.span.of(self.ix.text))))
                {
                    return self.inline(&EditInline::written(info.node), ictx, at);
                }
                self.copy_piece(keep.span, ictx);
                return Ok(());
            }
            EditInline::Node(node) => node,
        };
        // A line ending at a line's start, but after a to-do's box, would leave a blank line, which ends the paragraph
        let is_after_box = ["[ ]", "[x]", "[X]"]
            .iter()
            .any(|task| self.out.trim_end_matches([' ', '\t']).ends_with(task));
        if at.line_start && ictx.lines && !is_after_box && node.kind == EditInlineKind::SoftBreak {
            let nl = self.nl();
            self.push("\\");
            self.push(nl);
            return Ok(());
        }
        let origin = node.span.and_then(|s| self.ix.inline(s));
        let text = self.ix.text;
        // A leaf that equals its origin is copied, escapes and all
        if let Some(o) = origin {
            let same = match (&o.node.kind, &node.kind) {
                (InlineKind::Text { text: a }, EditInlineKind::Text { text: b }) => {
                    a == b
                        && o.line_start == at.line_start
                        && !(at.line_start && !ictx.indented && is_marker(o.node.span, text))
                        && !(at.line_start && ictx.colons && colon_start(o.node.span.of(text)))
                }
                (InlineKind::SoftBreak, EditInlineKind::SoftBreak) => ictx.lines,
                (InlineKind::LineBreak, EditInlineKind::LineBreak) => ictx.lines || ictx.cell,
                (InlineKind::Code { text: a }, EditInlineKind::Code { text: b })
                | (InlineKind::Html { text: a }, EditInlineKind::Html { text: b })
                | (InlineKind::Comment { text: a }, EditInlineKind::Comment { text: b })
                | (InlineKind::Footnote { text: a }, EditInlineKind::Footnote { text: b }) => {
                    a == b
                }
                (
                    InlineKind::Date {
                        start: a, end: x, ..
                    },
                    EditInlineKind::Date { start: b, end: y },
                ) => a == b && x == y,
                (
                    InlineKind::Math {
                        text: a,
                        display: x,
                    },
                    EditInlineKind::Math {
                        text: b,
                        display: y,
                    },
                ) => a == b && x == y,
                (
                    InlineKind::Link {
                        url: a,
                        autolink: true,
                        children,
                        ..
                    },
                    EditInlineKind::Link {
                        url: b,
                        autolink: true,
                        children: edit_children,
                        ..
                    },
                ) => a == b && plain(edit_children) == Some(&crate::plain_text(children)),
                _ => false,
            };
            if same {
                self.copy_piece(o.node.span, ictx);
                return Ok(());
            }
        }
        let origin_node = origin.map(|o| o.node);
        match &node.kind {
            EditInlineKind::Text { text } => self.text_node(text, ictx, at),
            EditInlineKind::SoftBreak => {
                if ictx.lines {
                    let nl = self.nl();
                    self.push(nl);
                } else {
                    self.push(" ");
                }
            }
            EditInlineKind::LineBreak => {
                if ictx.lines {
                    let nl = self.nl();
                    self.push("\\");
                    self.push(nl);
                } else if ictx.cell {
                    self.push(CELL_BREAK);
                } else {
                    self.push(" ");
                }
            }
            EditInlineKind::Code { text: code } => self.code_span(code, ictx.cell),
            EditInlineKind::Emph { children } => {
                let delim = if ictx.stars { "_" } else { "*" };
                let inner = Ictx {
                    stars: true,
                    ..ictx.clone()
                };
                self.container(children, origin_node, delim, delim, &inner, true)?;
            }
            EditInlineKind::Strong { children } => {
                let inner = Ictx {
                    stars: true,
                    ..ictx.clone()
                };
                self.container(children, origin_node, "**", "**", &inner, true)?;
            }
            EditInlineKind::Strike { children } => {
                self.container(children, origin_node, "~~", "~~", ictx, true)?
            }
            EditInlineKind::Underline { children } => {
                self.container(children, origin_node, UNDERLINE.0, UNDERLINE.1, ictx, true)?
            }
            EditInlineKind::Highlight { children } => {
                self.container(children, origin_node, "==", "==", ictx, true)?
            }
            EditInlineKind::Link {
                url,
                title,
                autolink,
                children,
            } => {
                let same = matches!(origin_node.map(|o| &o.kind), Some(InlineKind::Link { url: u, title: t, autolink: a, .. }) if u == url && t == title && a == autolink);
                let is_auto =
                    *autolink && !children.is_empty() && plain(children) == Some(url.as_str());
                if is_auto && !ictx.bracket && bare_ok(url, self.out.chars().next_back(), at.after)
                {
                    self.push(url);
                } else if is_auto && angle_ok(url) {
                    self.push("<");
                    self.push(url);
                    self.push(">");
                } else {
                    let close = format!("]({})", destination(url, title));
                    let inner = Ictx {
                        bracket: true,
                        ..ictx.clone()
                    };
                    self.container(
                        children,
                        origin_node,
                        "[",
                        &close,
                        &inner,
                        same && !autolink,
                    )?;
                }
            }
            EditInlineKind::Image {
                url,
                title,
                children,
            } => {
                let same = matches!(origin_node.map(|o| &o.kind), Some(InlineKind::Image { url: u, title: t, .. }) if u == url && t == title);
                let close = format!("]({})", destination(url, title));
                let inner = Ictx {
                    bracket: true,
                    ..ictx.clone()
                };
                self.container(children, origin_node, "![", &close, &inner, same)?;
            }
            EditInlineKind::WikiLink {
                target,
                heading,
                embed,
                children,
            } => {
                let bad =
                    |s: &str| s.contains("]]") || s.contains("[[") || s.contains(['|', '\n', '\r']);
                if (target.is_empty() && heading.is_none())
                    || bad(target)
                    || target.contains('#')
                    || heading.as_deref().is_some_and(bad)
                {
                    return Err(Unwritable::PageLinkTarget {
                        target: target.clone(),
                    }
                    .into());
                }
                let same = matches!(origin_node.map(|o| &o.kind), Some(InlineKind::WikiLink { target: t, heading: h, embed: e, .. }) if t == target && h == heading && e == embed);
                let mut open = String::from(if *embed { "![[" } else { "[[" });
                open.push_str(target);
                if let Some(heading) = heading {
                    open.push('#');
                    open.push_str(heading);
                }
                if children.is_empty() {
                    open.push_str("]]");
                    match origin_node {
                        Some(o) if same => self.copy_line_bytes(o.span, ictx),
                        _ => self.push(&open),
                    }
                } else {
                    // A cell's `|` would end it
                    open.push_str(if ictx.cell { "\\|" } else { "|" });
                    let inner = Ictx {
                        bracket: true,
                        ..ictx.clone()
                    };
                    self.container(children, origin_node, &open, "]]", &inner, same)?;
                }
            }
            EditInlineKind::Date { start, end } => {
                let value = date::mention_value(start.as_deref(), end.as_deref());
                let mention = format!("@{value}");
                let is_whole = |text: &str, before: Option<char>| {
                    date::mention_at(text, 0, before).is_some_and(|m| m.len == mention.len())
                };
                if !is_whole(&mention, None) {
                    // No day a mention can be
                    self.text_node(&value, ictx, at);
                    return Ok(());
                }
                let before = if at.line_start {
                    None
                } else {
                    self.out.chars().next_back()
                };
                // A mention is a word of its own, so a letter typed right beside one gets a space
                if !is_whole(&mention, before) {
                    self.push(" ");
                }
                self.push(&mention);
                if let Some(after) = at.after {
                    // A letter, `+` or `-` may start a time zone, which is reserved
                    if after.is_alphanumeric()
                        || after == '+'
                        || !is_whole(&format!("{mention}{after}"), None)
                    {
                        self.push(" ");
                    }
                }
            }
            EditInlineKind::Span { attrs, children } => {
                let orig_attrs = match origin_node.map(|o| &o.kind) {
                    Some(InlineKind::Span { attrs, .. }) => Some(attrs),
                    _ => None,
                };
                let same = matches!(orig_attrs, Some(o) if attrs.span == Some(o.span) && attrs.entries == o.entries);
                let close = format!("]{}", attrs_out(attrs, orig_attrs, text)?);
                let inner = Ictx {
                    bracket: true,
                    ..ictx.clone()
                };
                self.container_with(children, origin_node, "[", &close, &inner, true, same)?;
            }
            EditInlineKind::Math {
                text: math,
                display,
            } => {
                // Math may run over lines of a paragraph, each after the paragraph's prefix
                let lines: Vec<&str> = layout::lines(math).collect();
                let delim = if *display { "$$" } else { "$" };
                // Nothing in math is escaped, so a line of it that would start a block can't be written
                let last = lines.len() - 1;
                let starts_block = lines.iter().enumerate().any(|(j, line)| {
                    let open = if j == 0 { delim } else { "" };
                    let close = if j == last { delim } else { "" };
                    (j > 0 || at.line_start)
                        && !ictx.indented
                        && escape::math_line_starts_block(&format!("{open}{line}{close}"))
                });
                let is_spaced = !*display
                    && (math.starts_with(char::is_whitespace)
                        || math.ends_with(char::is_whitespace));
                if math.is_empty() {
                    return Ok(());
                }
                if starts_block {
                    return Err(Unwritable::MathLineStartsBlock {
                        text: math.to_string(),
                    }
                    .into());
                }
                // What can't stand between `$`s is code
                if math.contains('$') || is_spaced || (lines.len() > 1 && !ictx.lines) {
                    self.code_span(math, ictx.cell);
                    return Ok(());
                }
                self.push(delim);
                for (j, line) in lines.iter().enumerate() {
                    if j > 0 {
                        let nl = self.nl();
                        self.push(nl);
                        let prefix = ictx.prefix.render();
                        self.push(&prefix);
                    }
                    self.push(line);
                }
                self.push(delim);
            }
            EditInlineKind::Html { text: html }
            | EditInlineKind::Comment { text: html }
            | EditInlineKind::Footnote { text: html } => self.push(html),
        }
        Ok(())
    }

    fn container(
        &mut self,
        children: &[EditInline],
        origin: Option<&Inline>,
        open: &str,
        close: &str,
        ictx: &Ictx,
        same: bool,
    ) -> Result<()> {
        self.container_with(children, origin, open, close, ictx, same, same)
    }

    /// An inline node holding inline nodes, between `open` and `close`, or its origin's syntax where it still fits
    #[allow(clippy::too_many_arguments)]
    fn container_with(
        &mut self,
        children: &[EditInline],
        origin: Option<&Inline>,
        open: &str,
        close: &str,
        ictx: &Ictx,
        start_ok: bool,
        end_ok: bool,
    ) -> Result<()> {
        let layout = origin.and_then(|o| {
            let children = match &o.kind {
                InlineKind::Emph { children }
                | InlineKind::Strong { children }
                | InlineKind::Strike { children }
                | InlineKind::Underline { children }
                | InlineKind::Highlight { children }
                | InlineKind::Link { children, .. }
                | InlineKind::Image { children, .. }
                | InlineKind::WikiLink { children, .. }
                | InlineKind::Span { children, .. } => children,
                _ => return None,
            };
            let mut layout = Layout::of(o.span, children);
            layout.start_ok = start_ok;
            layout.end_ok = end_ok;
            Some(layout)
        });
        let pieces: Vec<Piece> = children.iter().map(Piece::Inline).collect();
        self.sequence(&pieces, layout.as_ref(), open, close, ictx, false, None)
    }

    fn text_node(&mut self, text: &str, ictx: &Ictx, at: At) {
        let parts: Vec<&str> = layout::lines(text).collect();
        for (j, part) in parts.iter().enumerate() {
            let last = j + 1 == parts.len();
            if j > 0 {
                if ictx.lines {
                    let nl = self.nl();
                    self.push(nl);
                    let prefix = ictx.prefix.render();
                    self.push(&prefix);
                } else {
                    self.push(" ");
                }
            }
            let line_start = (at.line_start && j == 0) || (ictx.lines && j > 0);
            let ctx = escape::Context {
                line_start,
                item_start: ictx.item_start && at.line_start && j == 0,
                line_end: if last { at.line_end } else { ictx.lines },
                block_end: last && at.block_end,
                cell: ictx.cell,
                bracket: ictx.bracket,
                heading: ictx.heading && last && at.line_end,
                before: if line_start {
                    None
                } else {
                    self.out.chars().next_back()
                },
                after: if last { at.after } else { None },
                dollar_after: last && at.dollar_after,
            };
            let escaped = escape::text(part, ctx);
            self.push(&escaped);
        }
    }

    fn code_span(&mut self, code: &str, cell: bool) {
        let code = code.replace(['\n', '\r'], " ");
        let code = if cell { code.replace('|', "\\|") } else { code };
        // The shortest run of backticks that doesn't occur in the code
        let mut runs = std::collections::HashSet::new();
        let mut run = 0;
        for c in code.chars().chain(std::iter::once(' ')) {
            if c == '`' {
                run += 1;
            } else if run > 0 {
                runs.insert(run);
                run = 0;
            }
        }
        let fence = "`".repeat((1..).find(|n| !runs.contains(n)).unwrap_or(1));
        let pad = code.starts_with('`')
            || code.ends_with('`')
            || (code.starts_with(' ') && code.ends_with(' ') && !code.trim().is_empty());
        self.push(&fence);
        if pad {
            self.push(" ");
        }
        self.push(&code);
        if pad {
            self.push(" ");
        }
        self.push(&fence);
    }
}

/// Whether a text's source is a list marker alone, such as `+`, which text after it makes an item's
fn is_marker(source: Span, text: &str) -> bool {
    let is_escaped = text[..source.start].ends_with('\\');
    !is_escaped && matches!(source.of(text).trim_end(), "-" | "+" | "*" | "1." | "1)")
}

/// Whether a text's source starts with colons that a changed line could make a container's opening line, such
/// as a stray `:::` that closed nothing, so it is written again escaped
fn colon_start(source: &str) -> bool {
    source.trim_start_matches(' ').starts_with(":::")
}

/// The text of inline nodes that are all text
fn plain(children: &[EditInline]) -> Option<&str> {
    match children {
        [EditInline::Node(node)] => match &node.kind {
            EditInlineKind::Text { text } => Some(text),
            _ => None,
        },
        _ => None,
    }
}

/// Whether a web address written bare reads back as the same autolink, as GFM reads one typed in text: a whole
/// `http` or `https` address with a domain, standing apart from the text around it, without characters that would
/// read as emphasis or that GFM leaves out at its end
fn bare_ok(url: &str, before: Option<char>, after: Option<char>) -> bool {
    let Some(rest) = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
    else {
        return false;
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let is_domain = host.contains('.')
        && !host.starts_with('.')
        && !host.ends_with('.')
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.'));
    let is_plain = rest.chars().all(|c| {
        !c.is_whitespace()
            && !c.is_control()
            && !matches!(
                c,
                '<' | '>'
                    | '*'
                    | '_'
                    | '~'
                    | '`'
                    | '\\'
                    | '['
                    | ']'
                    | '('
                    | ')'
                    | '|'
                    | '"'
                    | '\''
                    | '{'
                    | '}'
                    | '$'
                    | '@'
            )
    });
    let is_end = url
        .chars()
        .next_back()
        .is_some_and(|c| c.is_alphanumeric() || matches!(c, '/' | '-' | '=' | '#'));
    let is_apart_before = before.is_none_or(|c| c.is_whitespace());
    let is_apart_after =
        after.is_none_or(|c| c.is_whitespace() || matches!(c, '.' | ',' | ':' | ';' | '!' | '?'));
    is_domain && is_plain && is_end && is_apart_before && is_apart_after
}

fn angle_ok(url: &str) -> bool {
    let scheme = url.split_once(':').is_some_and(|(s, _)| {
        (2..=32).contains(&s.len())
            && s.starts_with(|c: char| c.is_ascii_alphabetic())
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'))
    });
    scheme && !url.contains(|c: char| c.is_whitespace() || c.is_control() || c == '<' || c == '>')
}

/// A link's destination and title, `url "title"`
fn destination(url: &str, title: &str) -> String {
    let mut out = String::new();
    let balanced = {
        let mut depth = 0i32;
        url.chars().all(|c| {
            depth += i32::from(c == '(') - i32::from(c == ')');
            depth >= 0
        }) && depth == 0
    };
    let angle = url.is_empty()
        || !balanced
        || url.contains(|c: char| c.is_whitespace() || c.is_control() || c == '<' || c == '>');
    if angle {
        out.push('<');
    }
    let chars: Vec<char> = url.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        let next = chars.get(i + 1);
        let escape = match c {
            '\\' => next.is_none_or(|n| n.is_ascii_punctuation()),
            '<' | '>' => angle,
            '&' => {
                let rest: String = chars[i..].iter().take(40).collect();
                rest[1..].find(';').is_some_and(|end| {
                    let name = &rest[1..1 + end];
                    !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '#')
                })
            }
            _ => false,
        };
        if escape {
            out.push('\\');
        }
        out.push(c);
    }
    if angle {
        out.push('>');
    }
    if !title.is_empty() {
        out.push_str(" \"");
        for c in title.chars() {
            if matches!(c, '"' | '\\') {
                out.push('\\');
            }
            out.push(c);
        }
        out.push('"');
    }
    out
}

// MARK: - Tables

/// A cell's span as `parse` reads it, without the spaces at its ends: an empty cell sits at the `|` that ends it, after its spaces
fn cell_span(out: &str, span: Span) -> Span {
    let text = &out[span.start..span.end];
    let cell = text.trim_matches([' ', '\t']);
    if !cell.is_empty() {
        let start = span.start + text.find(cell).unwrap_or(0);
        return Span::new(start, start + cell.len());
    }
    let at = out[span.start..]
        .find('|')
        .map_or(span.start, |i| span.start + i);
    Span::new(at, at)
}

pub(super) fn table(
    w: &mut Writer,
    align: &[Align],
    rows: &[EditRow],
    origin: Option<&Block>,
    ctx: &BlockCtx,
) -> Result<Vec<Placed>> {
    if rows.is_empty() || align.is_empty() {
        return Err(Unwritable::TableWithoutHeader.into());
    }
    let (orig_align, orig_rows) = match origin {
        Some(Block {
            kind: BlockKind::Table { align, rows },
            ..
        }) => (Some(align), Some(rows.as_slice())),
        _ => (None, None),
    };
    let row_origin = |row: &EditRow| match row {
        EditRow::Keep(keep) => Some(keep.span),
        EditRow::Row { span, .. } => *span,
    };
    let orig_row = |span: Option<Span>| -> Option<(usize, &crate::ast::Row)> {
        let span = span?;
        orig_rows?.iter().enumerate().find(|(_, r)| r.span == span)
    };
    let ictx = Ictx {
        prefix: ctx.own.clone(),
        from: ctx.from.clone(),
        lines: false,
        heading: false,
        cell: true,
        bracket: false,
        item_start: false,
        indented: false,
        stars: false,
        colons: false,
    };
    let mut placed = Vec::with_capacity(rows.len());
    let same_align = orig_align.map(Vec::as_slice) == Some(align);
    let delimiter_row = || {
        let cells: Vec<&str> = align
            .iter()
            .map(|a| match a {
                Align::None => "---",
                Align::Left => ":--",
                Align::Center => ":-:",
                Align::Right => "--:",
            })
            .collect();
        format!("| {} |", cells.join(" | "))
    };
    let mut prev: Option<(usize, Span)> = None;
    for (i, row) in rows.iter().enumerate() {
        let origin_span = row_origin(row);
        let found = orig_row(origin_span);
        if let (EditRow::Keep(keep), None) = (row, found) {
            return Err(Writer::unknown(NodeKind::TableRow, keep.span));
        }
        let here = found.map(|(k, r)| (k, r.span));
        if i == 1 {
            // The original delimiter row while the header still stands before it, whatever row follows
            let delimiter_end = orig_rows.and_then(|rows| rows.get(1)).map(|r| r.span.start);
            let header_only_end = match orig_rows {
                Some([_]) => origin.map(|o| o.span.end),
                _ => None,
            };
            match (prev, here, same_align, delimiter_end, header_only_end) {
                (Some((0, a)), Some((1, b)), true, _, _) => {
                    w.copy_to_row(Span::new(a.end, b.start), &ictx)
                }
                (Some((0, a)), _, true, Some(end), _) => {
                    w.copy_to_row(Span::new(a.end, end), &ictx)
                }
                (Some((0, a)), _, true, None, Some(end)) => {
                    w.copy_line_bytes(Span::new(a.end, end), &ictx);
                    let nl = w.nl();
                    let prefix = ictx.prefix.render();
                    w.push(nl);
                    w.push(&prefix);
                }
                _ => {
                    let nl = w.nl();
                    let prefix = ictx.prefix.render();
                    let line = delimiter_row();
                    w.push(nl);
                    w.push(&prefix);
                    w.push(&line);
                    w.push(nl);
                    w.push(&prefix);
                }
            }
        } else if i > 1 {
            match (prev, here) {
                (Some((a, a_span)), Some((b, b_span))) if a + 1 == b => {
                    w.copy_to_row(Span::new(a_span.end, b_span.start), &ictx)
                }
                _ => {
                    let nl = w.nl();
                    w.push(nl);
                    let prefix = ictx.prefix.render();
                    w.push(&prefix);
                }
            }
        }
        let row_start = w.out.len();
        let mut cells = Vec::new();
        match row {
            EditRow::Keep(keep) => w.copy_line_bytes(keep.span, &ictx),
            EditRow::Row {
                cells: edit_cells, ..
            } => {
                if edit_cells.len() > align.len() {
                    return Err(Unwritable::TableRowTooWide {
                        cells: edit_cells.len(),
                        columns: align.len(),
                    }
                    .into());
                }
                let orig = found.map(|(_, r)| r);
                // Whether the cell at `k` held text and doesn't now
                let is_emptied = |r: &crate::ast::Row, k: usize| {
                    edit_cells.get(k).is_none_or(|c| c.content.is_empty())
                        && r.cells.get(k).is_some_and(|c| !c.content.is_empty())
                };
                // A row without `|` at its ends, as other apps write, needs one beside an empty cell
                let fits = |r: &&crate::ast::Row| {
                    !(is_emptied(r, 0) || is_emptied(r, align.len() - 1))
                        || r.span.of(w.ix.text).starts_with('|')
                };
                let layout = orig.filter(fits).map(|r| Layout {
                    spans: r.cells.iter().map(|c| c.span).collect(),
                    start: r.span.start,
                    end: r.span.end,
                    start_ok: true,
                    end_ok: r.cells.len() == align.len() && edit_cells.len() == align.len(),
                });
                let between = |a: Edge, b: Edge| layout.as_ref().and_then(|l| l.between(a, b));
                // An empty cell has no place between its spaces, so text typed into it is written with one space on
                // each side rather than after the spaces the empty cell had
                let edge_of = |k: usize| {
                    Writer::edge(edit_cells.get(k).and_then(|c| {
                        c.span
                            .filter(|span| span.start < span.end || c.content.is_empty())
                    }))
                };
                let n = align.len();
                for k in 0..n {
                    let cell = edit_cells.get(k);
                    let edge = edge_of(k);
                    let sep = if k == 0 {
                        between(Edge::Start, edge)
                    } else {
                        between(edge_of(k - 1), edge)
                    };
                    match sep {
                        Some(span) => w.copy_line_bytes(span, &ictx),
                        None => w.push(if k == 0 { "| " } else { " | " }),
                    }
                    let cell_start = w.out.len();
                    if let Some(cell) = cell {
                        let orig_cell = cell
                            .span
                            .and_then(|s| orig.and_then(|r| r.cells.iter().find(|c| c.span == s)));
                        let cell_layout = orig_cell.map(|c| Layout::of(c.span, &c.content));
                        let content = edges::outside(&cell.content, &w.ix);
                        let pieces: Vec<Piece> = content.iter().map(Piece::Inline).collect();
                        w.sequence(&pieces, cell_layout.as_ref(), "", "", &ictx, false, None)?;
                    }
                    cells.push(Span::new(cell_start, w.out.len()));
                }
                match between(edge_of(n - 1), Edge::End) {
                    Some(span) => w.copy_line_bytes(span, &ictx),
                    None => w.push(" |"),
                }
            }
        }
        // A written row's cells, so the editor keeps each cell's span; a copied row's move with it
        let children = cells
            .iter()
            .map(|&span| Placed {
                span: Some(cell_span(&w.out, span)),
                children: Vec::new(),
            })
            .collect();
        placed.push(Placed {
            span: Some(Span::new(row_start, w.out.len())),
            children,
        });
        prev = here;
    }
    if rows.len() == 1 {
        let end = origin.map(|o| o.span.end);
        match (prev, orig_rows, end, same_align) {
            (Some((0, a)), Some([_]), Some(end), true) => {
                w.copy_line_bytes(Span::new(a.end, end), &ictx)
            }
            _ => {
                let nl = w.nl();
                let prefix = ictx.prefix.render();
                let line = delimiter_row();
                w.push(nl);
                w.push(&prefix);
                w.push(&line);
            }
        }
    }
    Ok(placed)
}
