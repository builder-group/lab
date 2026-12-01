//! Kioku's block rules that comrak doesn't know: containers, how a leaf inside one ends, and Obsidian's comments.
//!
//! comrak parses the page, and [`Ctx::scan`] reads its tree for the lines Kioku decides itself. The decisions go
//! into a [`Plan`], which is applied to a copy of the page before it is parsed again, until a parse brings no new
//! decision. Applying never moves a byte:
//!
//! - A container's opening and closing line becomes a thematic break, so it interrupts a paragraph, ends a list,
//!   and is never a lazy continuation line. Conversion folds the blocks between them into the container.
//! - A leaf Kioku ends itself, such as a code block cut at a container's closing line or a block comment, has its
//!   lines' content replaced the same way, and conversion reads it from the original lines.
//! - The inside of a comment in a line has its punctuation replaced by letters, so nothing in it reads as syntax.
//!
//! Replacements are ASCII, so the copy stays UTF-8 with every offset the same.

use std::collections::BTreeMap;

use comrak::nodes::{AstNode, ListType, NodeValue};

use super::syntax::{closes, colon_line, ColonLine};
use super::Ctx;
use crate::layout::{self, Chain, Seg};

#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Plan {
    /// Container lines, by their 0-based line index
    pub roles: BTreeMap<usize, Role>,
    /// Leaves Kioku reads from the original lines, by their first line
    pub masks: BTreeMap<usize, Mask>,
    /// The insides of comments in a line, byte ranges
    pub inline: Vec<(usize, usize)>,
    /// `$`s and `\`s in text that delimit no math by section 5.2, or stand inside math, so comrak reads only the
    /// spec's delimiters, by their offsets
    pub dollars: Vec<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Role {
    /// `at` is the offset of the line's first colon
    Open { at: usize },
    /// `opener` is the line index of the container it closes
    Close { at: usize, opener: usize },
}

impl Role {
    fn at(self) -> usize {
        match self {
            Role::Open { at } | Role::Close { at, .. } => at,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Mask {
    pub first: usize,
    pub last: usize,
    /// Where the leaf starts on its first line, after its prefixes or a list item's marker
    pub start: usize,
    /// The prefix of its lines after the first
    pub chain: Chain,
    pub kind: Leaf,
    /// Whether it ends at its own closing line, rather than at a container's
    pub closed: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Leaf {
    Code,
    Math,
    Html,
    Comment,
    Footnote,
}

impl Plan {
    /// Adds a leaf Kioku reads itself. It takes its lines from the decisions an earlier parse made on them, which
    /// read them as other blocks: masks it overlaps and container lines inside it go.
    fn add_mask(&mut self, first: usize, mask: Mask) {
        let last = mask.last;
        self.masks
            .retain(|_, other| other.last < first || other.first > last);
        self.roles.retain(|&line, _| line < first || line > last);
        self.masks.insert(first, mask);
    }

    pub fn is_empty(&self) -> bool {
        self.roles.is_empty()
            && self.masks.is_empty()
            && self.inline.is_empty()
            && self.dollars.is_empty()
    }

    /// The mask covering line `line`
    pub fn mask_at(&self, line: usize) -> Option<&Mask> {
        self.masks
            .range(..=line)
            .next_back()
            .map(|(_, mask)| mask)
            .filter(|mask| line <= mask.last)
    }

    fn apply_inline(&self, bytes: &mut [u8], patched: &mut Vec<usize>) {
        for &(from, to) in &self.inline {
            for (at, byte) in bytes.iter_mut().enumerate().take(to).skip(from) {
                if byte.is_ascii_punctuation() {
                    *byte = b'x';
                    patched.push(at);
                }
            }
        }
        // Punctuation that means nothing in a line, so the flanking of emphasis around it stays the same
        for &at in &self.dollars {
            bytes[at] = b'\'';
            patched.push(at);
        }
    }

    /// The page as comrak reads it under this plan, and the offsets of the bytes that differ
    pub fn apply(&self, text: &str, lines: &[usize]) -> (String, Vec<usize>) {
        let mut bytes = text.as_bytes().to_vec();
        let mut patched = Vec::new();
        let line_end = |line: usize| content_end(text, lines, line);
        // Inline replacements go first: a line a container or a leaf takes is replaced whole after them
        self.apply_inline(&mut bytes, &mut patched);
        for (&line, role) in &self.roles {
            fill(
                text,
                &mut bytes,
                &mut patched,
                lines[line],
                role.at(),
                line_end(line),
            );
        }
        for mask in self.masks.values() {
            for (line, &start) in lines
                .iter()
                .enumerate()
                .take(mask.last + 1)
                .skip(mask.first)
            {
                let end = line_end(line);
                let from = if line == mask.first {
                    mask.start
                } else {
                    let stripped = layout::strip(&text[start..end], &mask.chain, false);
                    if !stripped.full {
                        continue;
                    }
                    start + stripped.pos
                };
                if from < end && !text[from..end].trim().is_empty() {
                    fill(text, &mut bytes, &mut patched, start, from, end);
                }
            }
        }
        patched.sort_unstable();
        patched.dedup();
        // Only ASCII bytes are written, over whole characters, so the text stays UTF-8
        let parsed =
            String::from_utf8(bytes).expect("ASCII replacements of whole lines keep UTF-8");
        (parsed, patched)
    }
}

/// Replaces `from..to` on the line starting at `line_start` with a line that is its own block: a thematic break,
/// or a heading's `#`s when there are fewer than three bytes. The break is `_` after a `*` list marker, since
/// `* ***` would be a break of its own.
fn fill(
    text: &str,
    bytes: &mut [u8],
    patched: &mut Vec<usize>,
    line_start: usize,
    from: usize,
    to: usize,
) {
    let fill = if to - from < 3 {
        b'#'
    } else if text[line_start..from].contains('*') {
        b'_'
    } else {
        b'*'
    };
    bytes[from..to].fill(fill);
    patched.extend(from..to);
}

/// The end of line `line`'s content, before its line ending
pub(crate) fn content_end(text: &str, lines: &[usize], line: usize) -> usize {
    let end = lines.get(line + 1).map_or(text.len(), |&next| next - 1);
    let start = lines[line];
    if end > start && text.as_bytes()[end - 1] == b'\r' {
        end - 1
    } else {
        end.max(start)
    }
}

// MARK: - The scan

/// What a scan finds in leaves' text
#[derive(Default)]
struct Found {
    inline: Vec<(usize, usize)>,
    dollars: Vec<usize>,
}

/// Whether an inline node stands in a page link, whose target is no text to read math or comments in
fn in_page_link<'a>(node: &'a AstNode<'a>) -> bool {
    node.ancestors()
        .any(|a| matches!(a.data.borrow().value, NodeValue::WikiLink(_)))
}

/// A block that holds lines of other blocks with a prefix: the page, a list item, a quote or a callout
struct Context {
    parent: Option<usize>,
    chain: Chain,
}

#[derive(Debug)]
enum Event {
    /// A line whose content, at `at`, may be a container line
    Line { line: usize, ctx: usize, at: usize },
    /// A code block, math block, HTML block or footnote definition from `first` to `last`
    Leaf {
        first: usize,
        last: usize,
        ctx: usize,
        start: usize,
        kind: Leaf,
        closed: bool,
    },
    /// A paragraph whose first line starts with `%%`, at `at`, and holds no other
    Comment { line: usize, ctx: usize, at: usize },
}

impl Event {
    fn line(&self) -> usize {
        match self {
            Event::Line { line, .. } | Event::Comment { line, .. } => *line,
            Event::Leaf { first, .. } => *first,
        }
    }
}

impl Ctx<'_> {
    /// `plan` with the decisions the tree comrak read under it calls for
    pub(crate) fn scan<'a>(&self, root: &'a AstNode<'a>, plan: &Plan) -> Plan {
        let mut contexts = vec![Context {
            parent: None,
            chain: Chain::default(),
        }];
        let mut events = Vec::new();
        let mut found = Found::default();
        self.collect(root, 0, &mut contexts, &mut events, &mut found, plan);
        events.sort_by_key(Event::line);

        let mut next = plan.clone();
        let mut stacks: Vec<Vec<(usize, usize)>> = vec![Vec::new(); contexts.len()];
        // Lines a mask decided in this pass covers, whose events no longer count
        let mut masked: Vec<(usize, usize)> = Vec::new();
        let is_masked = |masked: &[(usize, usize)], line: usize| {
            masked.iter().any(|&(a, b)| (a..=b).contains(&line))
        };
        for event in &events {
            if is_masked(&masked, event.line()) {
                continue;
            }
            match *event {
                Event::Line { line, ctx, at } => {
                    let content = &self.text[at..content_end(self.text, &self.lines, line)];
                    let Some(colon) = colon_line(content) else {
                        continue;
                    };
                    let stack = &mut stacks[ctx];
                    match (plan.roles.get(&line), colon) {
                        (Some(Role::Open { .. }), ColonLine::Open { colons, .. }) => {
                            stack.push((line, colons))
                        }
                        (Some(Role::Close { opener, .. }), _) => {
                            if let Some(i) = stack.iter().position(|(l, _)| *l == *opener) {
                                stack.truncate(i);
                            }
                        }
                        (None, ColonLine::Open { at: a, colons, .. }) => {
                            next.roles.insert(line, Role::Open { at: at + a });
                            stack.push((line, colons));
                        }
                        (None, ColonLine::Close { at: a, colons }) => {
                            let counts: Vec<usize> = stack.iter().map(|(_, c)| *c).collect();
                            if let Some(i) = closes(&counts, colons) {
                                let opener = stack[i].0;
                                next.roles.insert(line, Role::Close { at: at + a, opener });
                                stack.truncate(i);
                            }
                        }
                        _ => {}
                    }
                }
                Event::Leaf {
                    first,
                    last,
                    ctx,
                    start,
                    kind,
                    closed,
                } => {
                    if closed || stacks[ctx].is_empty() {
                        continue;
                    }
                    let chain = &contexts[ctx].chain;
                    if let Some((line, at, i)) =
                        self.first_closer(first + 1, Some(last), chain, &stacks[ctx])
                    {
                        let opener = stacks[ctx][i].0;
                        next.add_mask(
                            first,
                            Mask {
                                first,
                                last: line - 1,
                                start,
                                chain: chain.clone(),
                                kind,
                                closed: false,
                            },
                        );
                        next.roles.insert(line, Role::Close { at, opener });
                        stacks[ctx].truncate(i);
                        masked.push((first, line - 1));
                    }
                }
                Event::Comment { line, ctx, at } => {
                    let chain = contexts[ctx].chain.clone();
                    if let Some(end) = self.comment_end(line, &chain) {
                        next.add_mask(
                            line,
                            Mask {
                                first: line,
                                last: end,
                                start: at,
                                chain,
                                kind: Leaf::Comment,
                                closed: true,
                            },
                        );
                        masked.push((line, end));
                    } else if let Some((close, close_at, i)) =
                        self.first_closer(line + 1, None, &chain, &stacks[ctx])
                    {
                        let opener = stacks[ctx][i].0;
                        next.add_mask(
                            line,
                            Mask {
                                first: line,
                                last: close - 1,
                                start: at,
                                chain,
                                kind: Leaf::Comment,
                                closed: false,
                            },
                        );
                        next.roles.insert(
                            close,
                            Role::Close {
                                at: close_at,
                                opener,
                            },
                        );
                        stacks[ctx].truncate(i);
                        masked.push((line, close - 1));
                    }
                }
            }
        }
        for range in found.inline {
            if !next.inline.contains(&range) {
                next.inline.push(range);
            }
        }
        next.inline.sort_unstable();
        next.dollars.extend(found.dollars);
        next.dollars.sort_unstable();
        next.dollars.dedup();
        next
    }

    /// A leaf's comments in a line and the `$`s of its math, see `inline_comments` and `inline_math`
    fn leaf_inlines<'a>(&self, leaf: &'a AstNode<'a>, found: &mut Found, plan: &Plan) {
        let before = found.inline.len();
        self.inline_comments(leaf, &mut found.inline);
        let comments: Vec<(usize, usize)> = plan
            .inline
            .iter()
            .chain(&found.inline[before..])
            .copied()
            .collect();
        self.inline_math(leaf, &comments, &mut found.dollars);
    }

    /// The first line from `from` that closes one of `stack`'s containers, while lines carry `chain`, up to `last`
    /// if given: its index, its colons' offset and the index in `stack` it closes
    fn first_closer(
        &self,
        from: usize,
        last: Option<usize>,
        chain: &Chain,
        stack: &[(usize, usize)],
    ) -> Option<(usize, usize, usize)> {
        let counts: Vec<usize> = stack.iter().map(|(_, c)| *c).collect();
        let end = last.map_or(self.lines.len(), |l| l + 1);
        for line in from..end.min(self.lines.len()) {
            let start = self.lines[line];
            let body = &self.text[start..content_end(self.text, &self.lines, line)];
            let stripped = layout::strip(body, chain, false);
            if !stripped.full {
                if body.trim().is_empty() {
                    continue;
                }
                return None;
            }
            if let Some(ColonLine::Close { at, colons }) = colon_line(&body[stripped.pos..]) {
                if let Some(i) = closes(&counts, colons) {
                    return Some((line, start + stripped.pos + at, i));
                }
            }
        }
        None
    }

    /// The line ending with `%%` that closes the block comment starting on `line`, while lines carry `chain`
    fn comment_end(&self, line: usize, chain: &Chain) -> Option<usize> {
        for next in line + 1..self.lines.len() {
            let start = self.lines[next];
            let body = &self.text[start..content_end(self.text, &self.lines, next)];
            let stripped = layout::strip(body, chain, false);
            if !stripped.full {
                if body.trim().is_empty() {
                    continue;
                }
                return None;
            }
            if body[stripped.pos..].trim_end().ends_with("%%") {
                return Some(next);
            }
        }
        None
    }

    fn collect<'a>(
        &self,
        parent: &'a AstNode<'a>,
        ctx: usize,
        contexts: &mut Vec<Context>,
        events: &mut Vec<Event>,
        found: &mut Found,
        plan: &Plan,
    ) {
        for child in parent.children() {
            let data = child.data.borrow();
            let span = self.block_span(data.sourcepos);
            let first = self.line_of(span.0);
            let last = self.line_of(span.1.saturating_sub(1).max(span.0));
            let leaf = |kind: Leaf, closed: bool| Event::Leaf {
                first,
                last,
                ctx,
                start: span.0,
                kind,
                closed,
            };
            match &data.value {
                NodeValue::List(list) => {
                    let ordered = list.list_type == ListType::Ordered;
                    drop(data);
                    for item in child.children() {
                        let chain = self.item_chain(item, ordered, &contexts[ctx].chain);
                        contexts.push(Context {
                            parent: Some(ctx),
                            chain,
                        });
                        let id = contexts.len() - 1;
                        self.collect(item, id, contexts, events, found, plan);
                    }
                }
                NodeValue::BlockQuote | NodeValue::Callout(_) => {
                    let lead = self.lead(span.0, &contexts[ctx].chain);
                    let chain = contexts[ctx].chain.with(Seg::Space(lead)).with(Seg::Quote);
                    drop(data);
                    contexts.push(Context {
                        parent: Some(ctx),
                        chain,
                    });
                    let id = contexts.len() - 1;
                    self.collect(child, id, contexts, events, found, plan);
                }
                NodeValue::CalloutTitle => {
                    drop(data);
                    self.leaf_inlines(child, found, plan);
                }
                NodeValue::CodeBlock(code) if code.fenced => {
                    events.push(leaf(Leaf::Code, code.closed))
                }
                NodeValue::MathBlock(math) => events.push(leaf(Leaf::Math, math.closed)),
                NodeValue::HtmlBlock(html) => {
                    let closed = self.html_closed(html.block_type, last, &contexts[ctx].chain);
                    events.push(leaf(Leaf::Html, closed));
                }
                NodeValue::FootnoteDefinition(_) => events.push(leaf(Leaf::Footnote, false)),
                NodeValue::Paragraph
                | NodeValue::Heading(_)
                | NodeValue::Table(_)
                | NodeValue::ThematicBreak(_) => {
                    let is_paragraph = matches!(data.value, NodeValue::Paragraph);
                    drop(data);
                    if plan.mask_at(first).is_some() {
                        continue;
                    }
                    for line in first..=last {
                        let place = if line == first {
                            Some((ctx, span.0))
                        } else {
                            self.line_context(line, ctx, contexts)
                        };
                        if let Some((line_ctx, at)) = place {
                            let end = content_end(self.text, &self.lines, line);
                            let content = &self.text[at..end];
                            if content.trim_start_matches(' ').starts_with(":::") {
                                events.push(Event::Line {
                                    line,
                                    ctx: line_ctx,
                                    at,
                                });
                            }
                        }
                    }
                    if is_paragraph {
                        let end = content_end(self.text, &self.lines, first);
                        let line = &self.text[span.0..end];
                        if line.starts_with("%%") && !line[2..].contains("%%") {
                            events.push(Event::Comment {
                                line: first,
                                ctx,
                                at: span.0,
                            });
                        }
                    }
                    self.leaf_inlines(child, found, plan);
                }
                _ => {}
            }
        }
    }

    /// The context a paragraph's line after its first belongs to: the innermost around it whose prefix the line
    /// carries, as a lazy continuation line doesn't carry its own. Returns it and where the line's content starts.
    fn line_context(
        &self,
        line: usize,
        ctx: usize,
        contexts: &[Context],
    ) -> Option<(usize, usize)> {
        let start = self.lines[line];
        let body = &self.text[start..content_end(self.text, &self.lines, line)];
        let mut at = Some(ctx);
        while let Some(id) = at {
            let stripped = layout::strip(body, &contexts[id].chain, false);
            if stripped.full {
                return Some((id, start + stripped.pos));
            }
            at = contexts[id].parent;
        }
        None
    }

    /// Whether an HTML block ends at its own end condition: CommonMark's for types 1 to 5, a blank line for 6 and 7
    fn html_closed(&self, block_type: u8, last: usize, chain: &Chain) -> bool {
        let line = &self.text[self.lines[last]..content_end(self.text, &self.lines, last)];
        let lower = line.to_ascii_lowercase();
        match block_type {
            1 => ["</script>", "</pre>", "</style>", "</textarea>"]
                .iter()
                .any(|end| lower.contains(end)),
            2 => line.contains("-->"),
            3 => line.contains("?>"),
            4 => line.contains('>'),
            5 => line.contains("]]>"),
            _ => match self.lines.get(last + 1) {
                Some(&next) => {
                    let body = &self.text[next..content_end(self.text, &self.lines, last + 1)];
                    let stripped = layout::strip(body, chain, false);
                    body[stripped.pos.min(body.len())..].trim().is_empty()
                }
                None => false,
            },
        }
    }

    /// The `$`s and `\`s of a leaf's text that comrak mustn't read, by section 5.2: a `$` opens math when no
    /// whitespace follows it, and the first `$` on its line without whitespace before it and no digit after it
    /// closes it; `$$` opens display math, which the next `$$` on the line closes. Every other `$` is text, and the
    /// `$`s inside math and the `\`s before its closer are its text.
    fn inline_math<'a>(
        &self,
        leaf: &'a AstNode<'a>,
        comments: &[(usize, usize)],
        out: &mut Vec<usize>,
    ) {
        let bytes = self.text.as_bytes();
        let mut marks: Vec<usize> = Vec::new();
        for node in leaf.descendants() {
            let data = node.data.borrow();
            let is_math = matches!(data.value, NodeValue::Math(_));
            if !(is_math || matches!(data.value, NodeValue::Text(_))) || in_page_link(node) {
                continue;
            }
            let span = self.span(data.sourcepos);
            for at in span.0..span.1 {
                if bytes[at] != b'$' {
                    continue;
                }
                let backslashes = bytes[..at]
                    .iter()
                    .rev()
                    .take_while(|&&b| b == b'\\')
                    .count();
                let in_comment = comments.iter().any(|&(a, b)| (a..b).contains(&at));
                if (backslashes % 2 == 1 && !is_math) || in_comment {
                    continue;
                }
                marks.push(at);
            }
        }
        marks.sort_unstable();
        marks.dedup();
        let space = |b: u8| matches!(b, b' ' | b'\t' | b'\n' | b'\r');
        let mut i = 0;
        while i < marks.len() {
            let at = marks[i];
            let line = self.line_of(at);
            let same_line = |k: usize| self.line_of(marks[k]) == line;
            if marks.get(i + 1) == Some(&(at + 1)) {
                let close = (i + 2..marks.len().saturating_sub(1))
                    .find(|&j| marks[j + 1] == marks[j] + 1 && same_line(j));
                match close {
                    Some(j) if marks[j] > at + 2 => {
                        out.extend(&marks[i + 2..j]);
                        i = j + 2;
                    }
                    _ => {
                        out.extend([at, at + 1]);
                        i += 2;
                    }
                }
                continue;
            }
            let opens = bytes.get(at + 1).is_some_and(|&n| !space(n));
            let close = if opens {
                (i + 1..marks.len())
                    .take_while(|&k| same_line(k))
                    .find(|&k| {
                        let c = marks[k];
                        c > at + 1
                            && !space(bytes[c - 1])
                            && !bytes.get(c + 1).is_some_and(u8::is_ascii_digit)
                    })
            } else {
                None
            };
            match close {
                Some(k) => {
                    out.extend(&marks[i + 1..k]);
                    let closer = marks[k];
                    out.extend((at + 1..closer).rev().take_while(|&b| bytes[b] == b'\\'));
                    i = k + 1;
                }
                None => {
                    out.push(at);
                    i += 1;
                }
            }
        }
    }

    /// The insides of `%%…%%` pairs on each line of a leaf's text, where both `%%` stand in text
    fn inline_comments<'a>(&self, leaf: &'a AstNode<'a>, out: &mut Vec<(usize, usize)>) {
        let mut marks: Vec<usize> = Vec::new();
        for node in leaf.descendants() {
            let data = node.data.borrow();
            if !matches!(data.value, NodeValue::Text(_)) || in_page_link(node) {
                continue;
            }
            let span = self.span(data.sourcepos);
            let source = span.of(self.text);
            let mut from = 0;
            while let Some(i) = source[from..].find("%%") {
                let at = span.0 + from + i;
                if at == 0 || self.text.as_bytes()[at - 1] != b'\\' {
                    marks.push(at);
                }
                from += i + 2;
            }
        }
        marks.sort_unstable();
        marks.dedup();
        let mut i = 0;
        while i + 1 < marks.len() {
            let (a, b) = (marks[i], marks[i + 1]);
            if self.line_of(a) == self.line_of(b) && b >= a + 2 {
                out.push((a + 2, b));
                i += 2;
            } else {
                i += 1;
            }
        }
    }

    /// The prefix of a list item's lines after its first
    fn item_chain<'a>(&self, item: &'a AstNode<'a>, ordered: bool, chain: &Chain) -> Chain {
        let layout = self.item_layout(item, ordered, chain);
        chain.with(Seg::Space(layout.lead + layout.indent))
    }
}
