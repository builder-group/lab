//! Inline nodes: comrak's, plus the forms Kioku adds on top of its text: `[text]{attrs}`, date mentions, and
//! `{attrs}` ending a block's first line.
//!
//! A text node's value can differ from its source, as with `\*` or `&amp;`. To split a text node at exact bytes, its
//! value is aligned with its source first; Kioku's syntax only counts where value and source agree byte for byte, so
//! an escaped `\[` or `\@` stays text.

use comrak::nodes::{AstNode, NodeValue};
use comrak::{parse_document, Arena};

use super::plan::Plan;
use super::{options, syntax, Ctx};
use crate::ast::{Anchor, Attrs, Inline, InlineKind, Span, UNDERLINE};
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
        let nodes = underlines(nodes);
        self.dates(nodes)
    }

    // MARK: - Reserved forms

    /// Splits comments in a line, `%%…%%`, and footnote references, `[^1]`, out of text nodes, kept as written. A
    /// comment's inside was read with its punctuation replaced, so it is in one text node.
    fn reserved(&self, nodes: Vec<Inline>) -> Vec<Inline> {
        let mut out = Vec::with_capacity(nodes.len());
        for node in nodes {
            let InlineKind::Text { text } = &node.kind else {
                out.push(node);
                continue;
            };
            if !text.contains("%%") && !text.contains("[^") {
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
                let found = if text[k..].starts_with("%%") && literal(&map, k, k + 2) {
                    let inside = node.span.0 + map[k] + 2;
                    self.plan
                        .inline
                        .iter()
                        .find(|(from, _)| *from == inside)
                        .and_then(|&(_, to)| {
                            let close =
                                (k + 2..text.len()).find(|&j| node.span.0 + map[j] == to)?;
                            (text[close..].starts_with("%%") && literal(&map, close, close + 2))
                                .then(|| (close + 2, true))
                        })
                } else if text[k..].starts_with("[^") && literal(&map, k, k + 2) {
                    footnote_label(&text[k + 2..])
                        .filter(|len| literal(&map, k, k + 3 + len))
                        .map(|len| (k + 3 + len, false))
                } else {
                    None
                };
                let Some((end, comment)) = found else {
                    k += text[k..].chars().next().map_or(1, char::len_utf8);
                    continue;
                };
                out.extend(piece(&node, &map, last, k));
                let span = Span(node.span.0 + map[k], node.span.0 + map[end]);
                let source = span.of(self.text).to_string();
                out.push(Inline {
                    span,
                    kind: if comment {
                        InlineKind::Comment { text: source }
                    } else {
                        InlineKind::Footnote { text: source }
                    },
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

    fn inline<'a>(&self, node: &'a AstNode<'a>) -> Option<Inline> {
        let data = node.data.borrow();
        let span = self.span(data.sourcepos);
        let kind = match &data.value {
            NodeValue::Text(text) => {
                if text.is_empty() {
                    return None;
                }
                let text = if self.patched(span) {
                    self.restore(span, text)
                } else {
                    text.to_string()
                };
                InlineKind::Text { text }
            }
            NodeValue::SoftBreak => InlineKind::SoftBreak,
            NodeValue::LineBreak => InlineKind::LineBreak,
            NodeValue::Code(code) => InlineKind::Code {
                text: code.literal.clone(),
            },
            NodeValue::Emph(_) => InlineKind::Emph {
                children: self.inlines(node),
            },
            NodeValue::Strong(_) => InlineKind::Strong {
                children: self.inlines(node),
            },
            NodeValue::Strikethrough(_) => InlineKind::Strike {
                children: self.inlines(node),
            },
            NodeValue::Highlight => InlineKind::Highlight {
                children: self.inlines(node),
            },
            NodeValue::Link(link) => InlineKind::Link {
                url: link.url.clone(),
                title: link.title.clone(),
                autolink: !span.of(self.text).starts_with('['),
                children: self.inlines(node),
            },
            NodeValue::Image(link) => InlineKind::Image {
                url: link.url.clone(),
                title: link.title.clone(),
                children: self.inlines(node),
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
            NodeValue::Math(math) => {
                // `$`s inside were read with other bytes, see `plan.rs`
                let delimiter = if math.display_math { 2 } else { 1 };
                let source = span.of(self.text);
                let text = if self.patched(span) && source.len() >= 2 * delimiter {
                    source[delimiter..source.len() - delimiter].to_string()
                } else {
                    math.literal.clone()
                };
                InlineKind::Math {
                    text,
                    display: math.display_math,
                }
            }
            NodeValue::HtmlInline(html) => InlineKind::Html { text: html.clone() },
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
        let end = span.0 + source.trim_end_matches(']').len();
        let start = span.0 + bar + 1;
        if start >= end {
            return Vec::new();
        }
        line(self.text, Span(start, end))
    }

    /// A text value parsed from the adjusted text, with the original bytes put back
    fn restore(&self, span: Span, value: &str) -> String {
        let Some(map) = align(&self.parsed[span.0..span.1], value) else {
            return value.to_string();
        };
        let mut bytes = value.as_bytes().to_vec();
        for (j, &at) in map.iter().enumerate().take(bytes.len()) {
            if at != INSIDE && self.patches.binary_search(&(span.0 + at)).is_ok() {
                bytes[j] = self.text.as_bytes()[span.0 + at];
            }
        }
        String::from_utf8(bytes).unwrap_or_else(|_| value.to_string())
    }

    // MARK: - `[text]{attrs}`

    fn bracket_spans(&self, mut nodes: Vec<Inline>) -> Vec<Inline> {
        while let Some(next) = self.next_bracket_span(&nodes) {
            nodes = next;
        }
        nodes
    }

    /// The nodes with their first `[…]{attrs}` made a span, `None` when there is none. Brackets pair up as
    /// CommonMark pairs them for links: a `]` closes the latest open `[`.
    fn next_bracket_span(&self, nodes: &[Inline]) -> Option<Vec<Inline>> {
        let mut openers: Vec<(usize, usize)> = Vec::new();
        for (i, node) in nodes.iter().enumerate() {
            let InlineKind::Text { text } = &node.kind else {
                continue;
            };
            if !text.contains(['[', ']']) {
                continue;
            }
            let Some(map) = self.map(node) else {
                continue;
            };
            for (k, byte) in text.bytes().enumerate() {
                match byte {
                    b'[' if literal(&map, k, k + 1) => openers.push((i, k)),
                    b']' if literal(&map, k, k + 1) => {
                        let Some((oi, ok)) = openers.pop() else {
                            continue;
                        };
                        let Some((found, end)) = attrs::parse_braced(text, k + 1) else {
                            continue;
                        };
                        if !literal(&map, k + 1, end) {
                            continue;
                        }
                        return Some(self.make_span(nodes, (oi, ok), (i, k), found, end, &map));
                    }
                    _ => {}
                }
            }
        }
        None
    }

    /// Replaces the nodes from the `[` at `open` to the attributes ending at `end` in node `close.0` by a span
    fn make_span(
        &self,
        nodes: &[Inline],
        open: (usize, usize),
        close: (usize, usize),
        found: Attrs,
        end: usize,
        close_map: &[usize],
    ) -> Vec<Inline> {
        let (oi, ok) = open;
        let (ci, ck) = close;
        let open_map = if oi == ci {
            close_map.to_vec()
        } else {
            self.map(&nodes[oi]).unwrap_or_default()
        };
        let base = nodes[ci].span.0;
        let attrs = Attrs {
            span: Span(
                base + close_map[found.span.0],
                base + close_map[found.span.1],
            ),
            ..found
        };
        let mut children = Vec::new();
        if oi == ci {
            children.extend(piece(&nodes[ci], close_map, ok + 1, ck));
        } else {
            children.extend(piece(&nodes[oi], &open_map, ok + 1, text_len(&nodes[oi])));
            children.extend(nodes[oi + 1..ci].iter().cloned());
            children.extend(piece(&nodes[ci], close_map, 0, ck));
        }
        let span = Span(nodes[oi].span.0 + open_map[ok], base + close_map[end]);
        let mut out = nodes[..oi].to_vec();
        out.extend(piece(&nodes[oi], &open_map, 0, ok));
        out.push(Inline {
            span,
            kind: InlineKind::Span { attrs, children },
        });
        out.extend(piece(&nodes[ci], close_map, end, text_len(&nodes[ci])));
        out.extend(nodes[ci + 1..].iter().cloned());
        out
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
                None => self.text[..node.span.0].chars().next_back(),
            };
            let Some(mention) = date::mention_at(text, k, before) else {
                continue;
            };
            if !literal(&map, k, k + mention.len) {
                continue;
            }
            out.extend(piece(&node, &map, last, k));
            let span = Span(node.span.0 + map[k], node.span.0 + map[k + mention.len]);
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
        let Some(index) = content.len().checked_sub(1) else {
            return (None, None);
        };
        let node = &content[index];
        let InlineKind::Text { text } = &node.kind else {
            return (None, None);
        };
        let Some(map) = self.map(node) else {
            return (None, None);
        };
        let base = node.span.0;
        let at = |k: usize| base + map[k];
        let mut cut = text.len();
        let mut anchor = None;
        if let Some((caret, id_end, text_end)) = syntax::trailing_anchor(text) {
            if literal(&map, caret, id_end) {
                anchor = Some(Anchor {
                    span: Span(at(caret), at(id_end)),
                    id: text[caret + 1..id_end].to_string(),
                });
                cut = text_end;
            }
        }
        let head = &text[..cut];
        let mut attrs = None;
        if let Some((found, text_end)) = attrs::split_trailing(head) {
            if literal(&map, text_end, found.span.1) {
                attrs = Some(Attrs {
                    span: Span(at(found.span.0), at(found.span.1)),
                    ..found
                });
                cut = text_end;
            }
        } else if index == 0 {
            let lead = head.len() - head.trim_start_matches([' ', '\t']).len();
            if let Some((found, end)) = attrs::parse_braced(head, lead) {
                if end == head.trim_end_matches([' ', '\t']).len() && literal(&map, lead, end) {
                    attrs = Some(Attrs {
                        span: Span(at(found.span.0), at(found.span.1)),
                        ..found
                    });
                    cut = 0;
                }
            }
        }
        if attrs.is_some() || anchor.is_some() {
            match piece(node, &map, 0, cut) {
                Some(rest) if !rest_is_blank(&rest) => content[index] = rest,
                _ => {
                    content.remove(index);
                }
            }
        }
        (attrs, anchor)
    }

    /// A text node's alignment with its source in the original text
    fn map(&self, node: &Inline) -> Option<Vec<usize>> {
        let InlineKind::Text { text } = &node.kind else {
            return None;
        };
        align(&self.text[node.span.0..node.span.1], text)
    }
}

// MARK: - `<u>text</u>`

/// Siblings from a `<u>` to its `</u>` as an underline, as HTML pairs them: a `</u>` closes the latest open `<u>`.
/// A tag without its pair stays HTML, kept as written. A span's children are paired too, since a span is made of
/// nodes this pass hasn't seen.
fn underlines(nodes: Vec<Inline>) -> Vec<Inline> {
    let mut out: Vec<Inline> = Vec::with_capacity(nodes.len());
    let mut open: Vec<usize> = Vec::new();
    for node in nodes {
        let node = match node.kind {
            InlineKind::Span { attrs, children } => Inline {
                span: node.span,
                kind: InlineKind::Span {
                    attrs,
                    children: underlines(children),
                },
            },
            _ => node,
        };
        match &node.kind {
            InlineKind::Html { text } if text.eq_ignore_ascii_case(UNDERLINE.0) => {
                open.push(out.len());
                out.push(node);
            }
            InlineKind::Html { text } if text.eq_ignore_ascii_case(UNDERLINE.1) => {
                let Some(start) = open.pop() else {
                    out.push(node);
                    continue;
                };
                let children = out.split_off(start + 1);
                let opener = out.pop().expect("the opening tag is at `start`");
                out.push(Inline {
                    span: Span(opener.span.0, node.span.1),
                    kind: InlineKind::Underline { children },
                });
            }
            _ => out.push(node),
        }
    }
    out
}

/// Inline Markdown for one line of a block's syntax, such as a directive's title at `span` in `text`. It's parsed on
/// its own, so a title that would start a block there, such as `1. Intro` or `# Plans`, is read with its first
/// marker character escaped.
pub(crate) fn line(text: &str, span: Span) -> Vec<Inline> {
    let source = &text[span.0..span.1];
    if let Some(mut content) = parse_line(source) {
        shift(&mut content, &|at| span.0 + at);
        return content;
    }
    let digits = source.bytes().take_while(u8::is_ascii_digit).count();
    let escape = match source.as_bytes().get(digits) {
        Some(b) if b.is_ascii_punctuation() => Some(digits),
        _ => None,
    };
    if let Some(k) = escape {
        let escaped = format!("{}\\{}", &source[..k], &source[k..]);
        if let Some(mut content) = parse_line(&escaped) {
            shift(&mut content, &|at| {
                span.0 + if at > k { at - 1 } else { at }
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

/// The inline nodes of `source` when it parses as one paragraph
fn parse_line(source: &str) -> Option<Vec<Inline>> {
    let arena = Arena::new();
    let root = parse_document(&arena, source, &options());
    let mut children = root.children();
    let paragraph = children.next()?;
    if children.next().is_some() || !matches!(paragraph.data.borrow().value, NodeValue::Paragraph) {
        return None;
    }
    let plan = Plan::default();
    Some(Ctx::new(source, source, &[], &plan).inlines(paragraph))
}

/// The length of a footnote reference's label at the start of `text`, after `[^`, when a `]` closes it
fn footnote_label(text: &str) -> Option<usize> {
    let len = text.find(|c: char| c == ']' || c == '[' || c.is_whitespace())?;
    (len > 0 && text[len..].starts_with(']')).then_some(len)
}

/// Whether a text node is only spaces, as the space before a block's attributes is
fn rest_is_blank(node: &Inline) -> bool {
    matches!(&node.kind, InlineKind::Text { text } if text.trim().is_empty())
}

fn shift(nodes: &mut [Inline], f: &dyn Fn(usize) -> usize) {
    for node in nodes {
        node.span = Span(f(node.span.0), f(node.span.1));
        match &mut node.kind {
            InlineKind::Span { attrs, children } => {
                attrs.span = Span(f(attrs.span.0), f(attrs.span.1));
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
fn piece(node: &Inline, map: &[usize], from: usize, to: usize) -> Option<Inline> {
    let InlineKind::Text { text } = &node.kind else {
        return None;
    };
    if from >= to {
        return None;
    }
    let span = Span(node.span.0 + map[from], node.span.0 + map[to]);
    Some(Inline {
        span,
        kind: InlineKind::Text {
            text: text[from..to].to_string(),
        },
    })
}

/// Whether the value bytes `from..to` are written as themselves in the source
fn literal(map: &[usize], from: usize, to: usize) -> bool {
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
    let len = body.find(';')?;
    if len == 0 || len > 32 {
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
