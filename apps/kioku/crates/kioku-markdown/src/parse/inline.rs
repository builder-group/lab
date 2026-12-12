//! Inline nodes: comrak's, plus the forms Kioku adds on top of its text: `[text]{attrs}`, date mentions, and
//! `{attrs}` ending a block's first line. Each is read from text nodes comrak made, so none moves a block's
//! boundary.
//!
//! A text node's value can differ from its source, as with `\*` or `&amp;`. To split a text node at exact bytes, its
//! value is aligned with its source first; Kioku's syntax only counts where value and source agree byte for byte, so
//! an escaped `\[` or `\@` stays text.

use comrak::nodes::{AstNode, NodeValue};
use comrak::{parse_document, Arena};

use super::{options, Ctx, MAX_DEPTH};
use crate::ast::{Anchor, Attrs, Inline, InlineKind, Span, CELL_BREAK, UNDERLINE};
use crate::syntax;
use crate::{attrs, date};

/// Marks a value byte inside an escape or entity, where a text node can't be split
const INSIDE: usize = usize::MAX;

impl Ctx<'_> {
    /// The inline nodes of a paragraph, heading, title or table cell
    pub(crate) fn inlines<'a>(&self, parent: &'a AstNode<'a>) -> Vec<Inline> {
        let nodes = parent
            .children()
            .filter_map(|child| self.inline(child))
            .collect();
        let nodes = self.reserved(nodes);
        let nodes = self.bracket_spans(nodes);
        let nodes = underlines(nodes, MAX_DEPTH.saturating_sub(self.inline_depth.get()));
        self.dates(nodes)
    }

    /// The inline nodes inside `node`, one level deeper
    fn children<'a>(&self, node: &'a AstNode<'a>) -> Vec<Inline> {
        self.inline_depth.set(self.inline_depth.get() + 1);
        let children = self.inlines(node);
        self.inline_depth.set(self.inline_depth.get() - 1);
        children
    }

    fn inline<'a>(&self, node: &'a AstNode<'a>) -> Option<Inline> {
        let data = node.data.borrow();
        let span = self.span(data.sourcepos);
        // A node nested deeper than the tree may be is kept as its source. A page link's label is its children.
        let is_labeled =
            matches!(data.value, NodeValue::WikiLink(_)) && span.of(self.text).contains('|');
        if (node.first_child().is_some() || is_labeled) && self.inline_depth.get() >= MAX_DEPTH {
            return Some(Inline {
                span,
                kind: InlineKind::Text {
                    text: span.of(self.text).to_string(),
                },
            });
        }
        let kind = match &data.value {
            NodeValue::Text(text) => {
                if text.is_empty() {
                    return None;
                }
                InlineKind::Text {
                    text: text.to_string(),
                }
            }
            NodeValue::SoftBreak => InlineKind::SoftBreak,
            NodeValue::LineBreak => InlineKind::LineBreak,
            NodeValue::Code(code) => InlineKind::Code {
                text: code.literal.clone(),
            },
            NodeValue::Emph(_) => InlineKind::Emph {
                children: self.children(node),
            },
            NodeValue::Strong(_) => InlineKind::Strong {
                children: self.children(node),
            },
            NodeValue::Strikethrough(_) => InlineKind::Strike {
                children: self.children(node),
            },
            NodeValue::Highlight => InlineKind::Highlight {
                children: self.children(node),
            },
            NodeValue::Link(link) => InlineKind::Link {
                url: link.url.clone(),
                title: link.title.clone(),
                autolink: !span.of(self.text).starts_with('['),
                children: self.children(node),
            },
            NodeValue::Image(link) => InlineKind::Image {
                url: link.url.clone(),
                title: link.title.clone(),
                children: self.children(node),
            },
            NodeValue::WikiLink(link) => {
                let (target, heading) = match link.url.split_once('#') {
                    Some((target, heading)) => (target.to_string(), Some(heading.to_string())),
                    None => (link.url.clone(), None),
                };
                let children = self.wikilink_label(span);
                InlineKind::WikiLink {
                    target,
                    heading,
                    embed: link.embed,
                    children,
                }
            }
            NodeValue::Math(math) => InlineKind::Math {
                text: math.literal.clone(),
                display: math.display_math,
            },
            NodeValue::HtmlInline(html) => InlineKind::Html { text: html.clone() },
            NodeValue::CommentInline(_) => InlineKind::Comment {
                text: span.of(self.text).to_string(),
            },
            NodeValue::FootnoteReference(_) => InlineKind::Footnote {
                text: span.of(self.text).to_string(),
            },
            // Nothing else is turned on; keep anything unexpected as written
            _ => InlineKind::Text {
                text: span.of(self.text).to_string(),
            },
        };
        Some(Inline { span, kind })
    }

    /// The label after `|` in a page link, read as inline Markdown. comrak keeps labels as plain text, but
    /// imported pages hold labels such as `[[Courses|**Courses**]]`.
    fn wikilink_label(&self, span: Span) -> Vec<Inline> {
        let source = span.of(self.text);
        let Some(bar) = source.find('|') else {
            return Vec::new();
        };
        // Only the closing `]]`, so a label ending in an escaped bracket, `[[a|\[Q\]]]`, keeps it
        let end = span.start + source.strip_suffix("]]").unwrap_or(source).len();
        let start = span.start + bar + 1;
        if start >= end {
            return Vec::new();
        }
        // As deep as the link's own children would be, so the label shares the tree's one depth limit
        line(
            self.text,
            Span::new(start, end),
            self.inline_depth.get() + 1,
        )
    }

    // MARK: - `[text]{attrs}`

    /// The nodes with every `[…]{attrs}` made a span, in one pass. Brackets pair up as CommonMark pairs them for
    /// links: a `]` closes the latest open `[`, whether or not attributes follow it. Text nodes holding brackets are
    /// cut into parts as the pass goes, and the parts of a node that no span took are joined again at the end.
    fn bracket_spans(&self, nodes: Vec<Inline>) -> Vec<Inline> {
        let maps: Vec<Option<Vec<usize>>> = nodes
            .iter()
            .map(|node| match &node.kind {
                InlineKind::Text { text } if text.contains(['[', ']']) => self.map(node),
                _ => None,
            })
            .collect();
        if maps.iter().all(Option::is_none) {
            return nodes;
        }
        let mut out: Vec<Part> = Vec::with_capacity(nodes.len());
        // The open `[`s, each a part of its own: its index into `out`, and how deep the parts after it nest, which
        // the stack carries so no part is measured twice
        let mut openers: Vec<(usize, usize)> = Vec::new();
        for (i, node) in nodes.iter().enumerate() {
            let (InlineKind::Text { text }, Some(map)) = (&node.kind, &maps[i]) else {
                deepen(&mut openers, nesting(std::slice::from_ref(node)));
                out.push(Part::Node(i));
                continue;
            };
            let mut last = 0;
            for (k, byte) in text.bytes().enumerate() {
                if k < last {
                    continue;
                }
                match byte {
                    b'[' if literal(map, k, k + 1) => {
                        push_text(&mut out, i, last, k);
                        openers.push((out.len(), 0));
                        out.push(Part::Text(i, k, k + 1));
                        last = k + 1;
                    }
                    b']' if literal(map, k, k + 1) => {
                        let Some((opener, inner)) = openers.pop() else {
                            continue;
                        };
                        // Text parts nest 1 deep
                        let inner = inner.max(1);
                        let found = attrs::parse_braced(text, k + 1)
                            .filter(|&(_, end)| literal(map, k + 1, end));
                        let Some((found, end)) = found else {
                            deepen(&mut openers, inner);
                            continue;
                        };
                        // A span nested deeper than the tree may be stays text
                        if self.inline_depth.get() + inner >= MAX_DEPTH {
                            deepen(&mut openers, inner);
                            continue;
                        }
                        push_text(&mut out, i, last, k);
                        let children = join(&nodes, &maps, out.split_off(opener + 1));
                        let Some(Part::Text(oi, ok, _)) = out.pop() else {
                            unreachable!("an opener is a `[` part");
                        };
                        let open_map = maps[oi].as_ref().expect("a node with an opener has a map");
                        let base = node.span.start;
                        deepen(&mut openers, inner + 1);
                        out.push(Part::Made(Inline {
                            span: Span::new(nodes[oi].span.start + open_map[ok], base + map[end]),
                            kind: InlineKind::Span {
                                attrs: Attrs {
                                    span: Span::new(
                                        base + map[found.span.start],
                                        base + map[found.span.end],
                                    ),
                                    ..found
                                },
                                children,
                            },
                        }));
                        last = end;
                    }
                    _ => {}
                }
            }
            push_text(&mut out, i, last, text.len());
        }
        join(&nodes, &maps, out)
    }

    // MARK: - Date mentions

    fn dates(&self, nodes: Vec<Inline>) -> Vec<Inline> {
        let mut out = Vec::with_capacity(nodes.len());
        for node in nodes {
            match node.kind {
                InlineKind::Text { ref text } if text.contains('@') => {
                    self.split_dates(node, &mut out)
                }
                InlineKind::Span { attrs, children } => out.push(Inline {
                    span: node.span,
                    kind: InlineKind::Span {
                        attrs,
                        children: self.dates(children),
                    },
                }),
                // Its children are the line's own, which no pass has split yet
                InlineKind::Underline { children } => out.push(Inline {
                    span: node.span,
                    kind: InlineKind::Underline {
                        children: self.dates(children),
                    },
                }),
                _ => out.push(node),
            }
        }
        out
    }

    fn split_dates(&self, node: Inline, out: &mut Vec<Inline>) {
        let InlineKind::Text { text } = &node.kind else {
            unreachable!("only text is split");
        };
        let Some(map) = self.map(&node) else {
            out.push(node);
            return;
        };
        let mut last = 0;
        for (k, _) in text.match_indices('@') {
            if k < last || !literal(&map, k, k + 1) {
                continue;
            }
            let before = match text[..k].chars().next_back() {
                Some(c) => Some(c),
                None => self.text[..node.span.start].chars().next_back(),
            };
            let Some(mention) = date::mention_at(text, k, before) else {
                continue;
            };
            if !literal(&map, k, k + mention.len) {
                continue;
            }
            out.extend(piece(&node, &map, last, k));
            let span = Span::new(
                node.span.start + map[k],
                node.span.start + map[k + mention.len],
            );
            let kind = InlineKind::Date {
                value: mention.value,
                start: mention.start,
                end: mention.end,
            };
            out.push(Inline { span, kind });
            last = k + mention.len;
        }
        if last == 0 {
            out.push(node);
        } else {
            out.extend(piece(&node, &map, last, text.len()));
        }
    }

    // MARK: - Block attributes and anchors

    /// Takes the attributes and anchor off the end of a lead text, its last line: `text {attrs} ^id`, after a
    /// space each. A lead text that is only attributes is empty text with those attributes.
    pub(crate) fn lead_tail(&self, content: &mut Vec<Inline>) -> (Option<Attrs>, Option<Anchor>) {
        // The last line starts after the last break; a break within a mark leaves the mark in the line
        let first = content
            .iter()
            .rposition(|node| matches!(node.kind, InlineKind::SoftBreak | InlineKind::LineBreak))
            .map_or(0, |at| at + 1);
        let (Some(start), Some(end)) = (
            content.get(first).map(|node| node.span.start),
            content.last().map(|node| node.span.end),
        ) else {
            return (None, None);
        };
        // The node after an escape starts after its `\\`, as in `\{color=red}`, whose braces are text
        let is_escaped = self.text[..start].ends_with('\\');
        let tail = syntax::tail(&self.text[start..end], first == 0 && !is_escaped);
        if tail.attrs.is_none() && tail.anchor.is_none() {
            return (None, None);
        }
        // They end the line's text, so a mark they would start in, as in `*a {b=c}*`, keeps them
        let text_end = start + tail.text_end;
        let kept = content.partition_point(|node| node.span.end <= text_end);
        let rest = match content.get(kept) {
            Some(node) if node.span.start < text_end => {
                let Some(map) = self.map(node) else {
                    return (None, None);
                };
                let Some(to) = map.iter().position(|&at| at == text_end - node.span.start) else {
                    return (None, None);
                };
                piece(node, &map, 0, to)
            }
            _ => None,
        };
        content.truncate(kept);
        content.extend(rest);
        (
            tail.attrs.map(|attrs| super::shift_attrs(attrs, start)),
            tail.anchor.map(|anchor| Anchor {
                span: Span::new(anchor.span.start + start, anchor.span.end + start),
                ..anchor
            }),
        )
    }

    /// A text node's alignment with its source in the original text
    pub(super) fn map(&self, node: &Inline) -> Option<Vec<usize>> {
        let InlineKind::Text { text } = &node.kind else {
            return None;
        };
        align(&self.text[node.span.start..node.span.end], text)
    }
}

// MARK: - Parts of text nodes

/// A node of `bracket_spans`' output while it's made: a node as it was, a part of a text node's value by byte
/// range, or a span made of earlier parts
enum Part {
    Node(usize),
    Text(usize, usize, usize),
    Made(Inline),
}

/// Notes a node `depth` levels deep after the latest open tag or bracket, whose second field is the deepest so far
fn deepen(open: &mut [(usize, usize)], depth: usize) {
    if let Some((_, deepest)) = open.last_mut() {
        *deepest = (*deepest).max(depth);
    }
}

/// Adds the value bytes `from..to` of text node `node`, unless empty
fn push_text(out: &mut Vec<Part>, node: usize, from: usize, to: usize) {
    if from < to {
        out.push(Part::Text(node, from, to));
    }
}

/// The parts as nodes: adjacent parts of one text node joined again, and a node whose parts all came back as it was
fn join(nodes: &[Inline], maps: &[Option<Vec<usize>>], parts: Vec<Part>) -> Vec<Inline> {
    let mut out = Vec::with_capacity(parts.len());
    let mut parts = parts.into_iter().peekable();
    while let Some(part) = parts.next() {
        match part {
            Part::Node(i) => out.push(nodes[i].clone()),
            Part::Made(node) => out.push(node),
            Part::Text(i, from, mut to) => {
                while let Some(&Part::Text(j, next_from, next_to)) = parts.peek() {
                    if j != i || next_from != to {
                        break;
                    }
                    to = next_to;
                    parts.next();
                }
                if from == 0 && to == text_len(&nodes[i]) {
                    out.push(nodes[i].clone());
                } else {
                    let map = maps[i]
                        .as_ref()
                        .expect("a text node cut into parts has a map");
                    out.extend(piece(&nodes[i], map, from, to));
                }
            }
        }
    }
    out
}

// MARK: - `<u>text</u>`

/// Siblings from a `<u>` to its `</u>` as an underline, as HTML pairs them: a `</u>` closes the latest open `<u>`.
/// A tag without its pair stays HTML, kept as written, and so does a pair that would nest deeper than `room`
/// levels. A span's children are paired too, since a span is made of nodes this pass hasn't seen.
fn underlines(nodes: Vec<Inline>, room: usize) -> Vec<Inline> {
    let mut out: Vec<Inline> = Vec::with_capacity(nodes.len());
    // The open `<u>`s: each one's index into `out`, and how deep the nodes after it nest
    let mut open: Vec<(usize, usize)> = Vec::new();
    for node in nodes {
        let node = match node.kind {
            InlineKind::Span { attrs, children } => Inline {
                span: node.span,
                kind: InlineKind::Span {
                    attrs,
                    children: underlines(children, room.saturating_sub(1)),
                },
            },
            _ => node,
        };
        match &node.kind {
            InlineKind::Html { text } if text.eq_ignore_ascii_case(UNDERLINE.0) => {
                deepen(&mut open, 1);
                open.push((out.len(), 0));
                out.push(node);
            }
            InlineKind::Html { text } if text.eq_ignore_ascii_case(UNDERLINE.1) => {
                let Some((start, inner)) = open.pop() else {
                    out.push(node);
                    continue;
                };
                if inner >= room {
                    deepen(&mut open, inner);
                    deepen(&mut open, 1);
                    out.push(node);
                    continue;
                }
                let children = out.split_off(start + 1);
                let opener = out.pop().expect("the opening tag is at `start`");
                deepen(&mut open, inner + 1);
                out.push(Inline {
                    span: Span::new(opener.span.start, node.span.end),
                    kind: InlineKind::Underline { children },
                });
            }
            _ => {
                deepen(&mut open, nesting(std::slice::from_ref(&node)));
                out.push(node);
            }
        }
    }
    out
}

// MARK: - `<br>` in a table cell

/// A cell's `<br>`, `<br/>` and `<br />` tags, in any case, as line breaks, at any depth. Elsewhere they stay HTML.
pub(crate) fn cell_breaks(nodes: Vec<Inline>) -> Vec<Inline> {
    nodes
        .into_iter()
        .map(|mut node| {
            if matches!(&node.kind, InlineKind::Html { text } if is_break_tag(text)) {
                node.kind = InlineKind::LineBreak;
                return node;
            }
            match &mut node.kind {
                InlineKind::Emph { children }
                | InlineKind::Strong { children }
                | InlineKind::Strike { children }
                | InlineKind::Underline { children }
                | InlineKind::Highlight { children }
                | InlineKind::Span { children, .. }
                | InlineKind::Link { children, .. }
                | InlineKind::Image { children, .. }
                | InlineKind::WikiLink { children, .. } => {
                    *children = cell_breaks(std::mem::take(children));
                }
                _ => {}
            }
            node
        })
        .collect()
}

fn is_break_tag(html: &str) -> bool {
    let tag = html.to_ascii_lowercase();
    tag == CELL_BREAK || tag == "<br/>" || tag == "<br />"
}

/// How many levels deep `nodes` nest, 1 for nodes without children
fn nesting(nodes: &[Inline]) -> usize {
    nodes
        .iter()
        .map(|node| match &node.kind {
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Span { children, .. }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::WikiLink { children, .. } => 1 + nesting(children),
            _ => 1,
        })
        .max()
        .unwrap_or(0)
}

/// Inline Markdown for one line of a block's syntax, such as a directive's title at `span` in `text`. It's parsed on
/// its own, so a title that would start a block there, such as `1. Intro` or `# Plans`, is read with its first
/// marker character escaped. `depth` is how deep in the tree the line's nodes stand.
pub(crate) fn line(text: &str, span: Span, depth: usize) -> Vec<Inline> {
    let source = &text[span.start..span.end];
    if let Some(mut content) = parse_line(source, depth) {
        shift(&mut content, &|at| span.start + at);
        return content;
    }
    let digits = source.bytes().take_while(u8::is_ascii_digit).count();
    let escape = match source.as_bytes().get(digits) {
        Some(b) if b.is_ascii_punctuation() => Some(digits),
        _ => None,
    };
    if let Some(k) = escape {
        let escaped = format!("{}\\{}", &source[..k], &source[k..]);
        if let Some(mut content) = parse_line(&escaped, depth) {
            shift(&mut content, &|at| {
                span.start + if at > k { at - 1 } else { at }
            });
            return content;
        }
    }
    vec![Inline {
        span,
        kind: InlineKind::Text {
            text: source.to_string(),
        },
    }]
}

/// The inline nodes of `source` when it parses as one paragraph, `depth` levels deep in the tree
fn parse_line(source: &str, depth: usize) -> Option<Vec<Inline>> {
    let arena = Arena::new();
    let root = parse_document(&arena, source, &options());
    let mut children = root.children();
    let paragraph = children.next()?;
    if children.next().is_some() || !matches!(paragraph.data.borrow().value, NodeValue::Paragraph) {
        return None;
    }
    let ctx = Ctx::new(source);
    ctx.inline_depth.set(depth);
    Some(ctx.inlines(paragraph))
}

fn shift(nodes: &mut [Inline], f: &dyn Fn(usize) -> usize) {
    for node in nodes {
        node.span = Span::new(f(node.span.start), f(node.span.end));
        match &mut node.kind {
            InlineKind::Span { attrs, children } => {
                attrs.span = Span::new(f(attrs.span.start), f(attrs.span.end));
                shift(children, f);
            }
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::WikiLink { children, .. } => shift(children, f),
            _ => {}
        }
    }
}

fn text_len(node: &Inline) -> usize {
    match &node.kind {
        InlineKind::Text { text } => text.len(),
        _ => 0,
    }
}

/// The text node's value from `from` to `to` as a node of its own, `None` when empty
pub(super) fn piece(node: &Inline, map: &[usize], from: usize, to: usize) -> Option<Inline> {
    let InlineKind::Text { text } = &node.kind else {
        return None;
    };
    if from >= to {
        return None;
    }
    let span = Span::new(node.span.start + map[from], node.span.start + map[to]);
    Some(Inline {
        span,
        kind: InlineKind::Text {
            text: text[from..to].to_string(),
        },
    })
}

/// Whether the value bytes `from..to` are written as themselves in the source
pub(super) fn literal(map: &[usize], from: usize, to: usize) -> bool {
    to < map.len() && (from..to).all(|j| map[j] != INSIDE && map[j + 1] == map[j] + 1)
}

/// For each byte boundary of `value`, the matching offset in `source`, or `INSIDE` within an escape or entity.
/// `None` when they don't line up.
fn align(source: &str, value: &str) -> Option<Vec<usize>> {
    let (s, v) = (source.as_bytes(), value.as_bytes());
    let mut map = Vec::with_capacity(v.len() + 1);
    let (mut i, mut j) = (0, 0);
    while j < v.len() {
        if i >= s.len() {
            return None;
        }
        if s[i] == b'\\'
            && s.get(i + 1)
                .is_some_and(|b| b.is_ascii_punctuation() && *b == v[j])
        {
            map.push(i);
            i += 2;
            j += 1;
            continue;
        }
        if s[i] == b'&' {
            if let Some((len, decoded)) = entity(&source[i..]) {
                if value[j..].starts_with(decoded.as_str()) {
                    map.push(i);
                    map.extend(std::iter::repeat_n(INSIDE, decoded.len() - 1));
                    i += len;
                    j += decoded.len();
                    continue;
                }
            }
        }
        if s[i] != v[j] {
            return None;
        }
        map.push(i);
        i += 1;
        j += 1;
    }
    // Spaces comrak dropped at the end of a line
    if !s[i..].iter().all(|b| matches!(b, b' ' | b'\t')) {
        return None;
    }
    map.push(s.len());
    Some(map)
}

/// The entity at the start of `text`, `&amp;` or `&#35;`, with its length and what it stands for
fn entity(text: &str) -> Option<(usize, String)> {
    let body = &text[1..];
    // An entity's name is at most 32 bytes, so the `;` is looked for only that far
    let len = body.bytes().take(33).position(|b| b == b';')?;
    if len == 0 {
        return None;
    }
    let name = &body[..len];
    let decoded = if let Some(number) = name.strip_prefix('#') {
        let code = match number.strip_prefix(['x', 'X']) {
            Some(hex) if (1..=6).contains(&hex.len()) => u32::from_str_radix(hex, 16).ok()?,
            Some(_) => return None,
            None if (1..=7).contains(&number.len())
                && number.bytes().all(|b| b.is_ascii_digit()) =>
            {
                number.parse().ok()?
            }
            None => return None,
        };
        char::from_u32(code)
            .filter(|c| *c != '\0')
            .unwrap_or('\u{fffd}')
            .to_string()
    } else if name.bytes().all(|b| b.is_ascii_alphanumeric()) {
        named_entity(&text[..len + 2])?
    } else {
        return None;
    };
    Some((len + 2, decoded))
}

/// What comrak reads a named entity as, `None` when it isn't one. comrak's entity table isn't public, so it parses
/// the entity alone; this only runs for text that holds Kioku syntax and an entity.
fn named_entity(entity: &str) -> Option<String> {
    let arena = Arena::new();
    let root = parse_document(&arena, entity, &comrak::Options::default());
    let decoded = root
        .descendants()
        .find_map(|node| match &node.data.borrow().value {
            NodeValue::Text(text) => Some(text.to_string()),
            _ => None,
        })?;
    (decoded != entity && !decoded.is_empty()).then_some(decoded)
}
