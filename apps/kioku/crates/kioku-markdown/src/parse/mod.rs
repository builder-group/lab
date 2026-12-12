//! `parse`: comrak reads the page once, with the extensions Kioku's grammar uses turned on, and decides its whole
//! block structure: where every block starts and ends, containers included, which are comrak's block directives.
//! This module turns comrak's tree into Kioku's tree with byte spans, and only interprets nodes comrak made:
//!
//! - a container's opening line: its identity, title, attributes and anchor, read from the line as written
//! - a fence's info string: a Kioku block's identity, or code's language
//! - attributes `{…}` and anchors `^id` ending a block's lead text, and anchor lines
//! - the inline forms comrak doesn't know, in `inline.rs`, and the reserved forms and the leading title heading, in
//!   `compat.rs`
//!
//! comrak keeps no node for two things, which are read from the lines between its blocks: link reference definitions,
//! see [`Ctx::definitions`], and empty lines, see [`Ctx::with_empty_lines`]. Neither moves a block's boundary.

mod compat;
#[cfg(test)]
mod conformance;
mod definition;
mod inline;

use std::cell::Cell;

use comrak::nodes::{AstNode, ListType, NodeValue, Sourcepos, TableAlignment};
use comrak::{parse_document, Arena, Options};

use crate::ast::{
    Align, Anchor, Attrs, Block, BlockKind, Cell as TableCell, Document, Frontmatter, Inline, Line,
    List, ListKind, Row, Span, Task,
};
use crate::attrs;
use crate::layout::{self, content_end, line_starts, Chain, Seg};
use crate::syntax::{self, colon_line, is_anchor_id, ColonLine};

/// How deep Kioku's tree nests, in blocks and, within a block, in inline nodes. A block or inline node deeper than
/// this is kept as its source, so no walk over the tree can run out of stack on a page nested thousands deep. comrak
/// itself opens no list or container deeper than 100 levels.
pub(crate) const MAX_DEPTH: usize = 100;

/// Parses a page: its frontmatter and its blocks, with byte spans into `text` at every depth. Any text is a page,
/// so it never fails.
///
/// ```
/// use kioku_markdown::{parse, BlockKind};
///
/// let page = ":::toggle Packing {color=green}\n\n- [x] Tent\n\n:::\n";
/// let document = parse(page);
/// let BlockKind::Container { name, title, attrs, children, .. } = &document.blocks[0].kind else {
///     panic!("a container");
/// };
/// assert_eq!(name, "toggle");
/// assert_eq!(title.as_ref().map(|t| t.span.of(page)), Some("Packing"));
/// assert_eq!(attrs.as_ref().and_then(|a| a.get("color")), Some("green"));
/// assert!(matches!(&children[0].kind, BlockKind::Item { task: Some(task), .. } if task.checked));
/// ```
#[must_use]
pub fn parse(text: &str) -> Document {
    let arena = Arena::new();
    let front = frontmatter(text);
    let root = match &front {
        // comrak reads the body alone, its frontmatter's lines left blank, so every line keeps its number
        Some(front) => parse_document(&arena, &blanked(text, front.body(text)), &options()),
        None => parse_document(&arena, text, &options()),
    };
    Ctx::new(text).document(root, front)
}

/// Where a page's frontmatter is, by the body spec's section 2.1: a first line `---`, after a byte order mark, the
/// YAML, and the next line that is `---`. A line ends in `\n`, `\r\n` or a lone `\r`. `None` without one.
///
/// ```
/// let page = "---\ntitle: Garden plan\n---\nBeds\n";
/// let front = kioku_markdown::frontmatter(page).unwrap();
/// assert_eq!(front.yaml.of(page), "title: Garden plan\n");
/// assert_eq!(&page[front.body(page)..], "Beds\n");
/// assert!(kioku_markdown::frontmatter("---\n---\n").is_some());
/// assert!(kioku_markdown::frontmatter("---\nNot closed\n").is_none());
/// ```
#[must_use]
pub fn frontmatter(text: &str) -> Option<Frontmatter> {
    let start = if text.starts_with('\u{feff}') {
        '\u{feff}'.len_utf8()
    } else {
        0
    };
    let line = |at: usize| {
        let end = layout::line_end(text, at);
        (end, end + layout::ending_len(&text.as_bytes()[end..]))
    };
    let (end, yaml) = line(start);
    if &text[start..end] != "---" || yaml == end {
        return None;
    }
    let mut at = yaml;
    while at < text.len() {
        let (end, next) = line(at);
        if &text[at..end] == "---" {
            return Some(Frontmatter {
                span: Span::new(start, end),
                yaml: Span::new(yaml, at),
            });
        }
        at = next;
    }
    None
}

/// `text` with every line before `body` left blank, one `\n` each, so comrak reads as many lines there as Kioku
/// does. A lone `\r` ending a line stays a line of its own, which kept beside the next line's `\n` would read as one
/// `\r\n`.
fn blanked(text: &str, body: usize) -> String {
    let lines = layout::lines_inclusive(&text[..body])
        .filter(|line| layout::has_ending(line))
        .count();
    let mut out = "\n".repeat(lines);
    out.push_str(&text[body..]);
    out
}

/// Inline Markdown for one line of text, as a container's title is read: spans are offsets into `text`. A line
/// that would start a block, such as `1. Intro`, is read as text there.
///
/// ```
/// use kioku_markdown::{parse_inline, InlineKind};
///
/// let content = parse_inline("1. Intro *now*");
/// assert!(matches!(&content[0].kind, InlineKind::Text { text } if text == "1. Intro "));
/// assert!(matches!(content[1].kind, InlineKind::Emph { .. }));
/// ```
#[must_use]
pub fn parse_inline(text: &str) -> Vec<Inline> {
    inline::line(text, Span::new(0, text.len()), 0)
}

/// comrak's options for Kioku's grammar. Containers are block directives that need a name, so a title may hold
/// colons and a stray `:::` is text: `block_directive_require_name`, which comes from the comrak fork that the app's
/// `Cargo.toml` patches in until a comrak release has it. Comments are Obsidian's. Footnotes are read so they are kept as written;
/// superscripts and the other extensions stay off, so their syntax stays text.
pub(crate) fn options() -> Options<'static> {
    let mut options = Options::default();
    let extension = &mut options.extension;
    extension.table = true;
    extension.strikethrough = true;
    extension.tasklist = true;
    extension.autolink = true;
    extension.ofm_callouts = true;
    extension.ofm_comments = true;
    extension.block_directive = true;
    extension.block_directive_require_name = true;
    extension.math_dollars = true;
    extension.math_dollars_block = true;
    extension.wikilinks_title_after_pipe = true;
    extension.highlight = true;
    extension.footnotes = true;
    options.parse.leave_footnote_definitions = true;
    options
}

/// What the conversion needs: the text, where its lines start, and how deep it is in blocks and inline nodes
pub(crate) struct Ctx<'t> {
    text: &'t str,
    lines: Vec<usize>,
    depth: Cell<usize>,
    inline_depth: Cell<usize>,
}

/// A list item's marker and indents
struct ItemLayout {
    marker: Span,
    number: Option<u64>,
    task: Option<Task>,
    indent: usize,
    lead: usize,
}

impl<'t> Ctx<'t> {
    pub(crate) fn new(text: &'t str) -> Self {
        Ctx {
            text,
            lines: line_starts(text),
            depth: Cell::new(0),
            inline_depth: Cell::new(0),
        }
    }

    /// The byte offset of a 1-based line and byte column
    fn offset(&self, line: usize, column: usize) -> usize {
        let start = self
            .lines
            .get(line.max(1) - 1)
            .copied()
            .unwrap_or(self.text.len());
        (start + column.max(1) - 1).min(self.text.len())
    }

    /// comrak's inclusive line and column range as bytes, on character boundaries
    fn span(&self, pos: Sourcepos) -> Span {
        let start = self.floor(self.offset(pos.start.line, pos.start.column));
        let end = if pos.end.line == 0 {
            start
        } else {
            self.ceil(self.offset(pos.end.line, pos.end.column) + 1)
        };
        Span::new(start, end.max(start))
    }

    /// A block's span, without the line ending comrak sometimes counts as its last character
    fn block_span(&self, pos: Sourcepos) -> Span {
        let Span { start, mut end } = self.span(pos);
        let bytes = self.text.as_bytes();
        while end > start && matches!(bytes[end - 1], b'\n' | b'\r') {
            end -= 1;
        }
        Span::new(start, end)
    }

    fn floor(&self, mut at: usize) -> usize {
        at = at.min(self.text.len());
        while !self.text.is_char_boundary(at) {
            at -= 1;
        }
        at
    }

    fn ceil(&self, mut at: usize) -> usize {
        at = at.min(self.text.len());
        while !self.text.is_char_boundary(at) {
            at += 1;
        }
        at
    }

    /// The lines of a block's span, from `skip` lines after its first to the one after its last
    fn region(&self, span: Span, skip: usize) -> (usize, usize) {
        let last = self.line_of(span.end.saturating_sub(1).max(span.start));
        (self.line_of(span.start) + skip, last + 1)
    }

    /// The 0-based index of the line holding `at`
    fn line_of(&self, at: usize) -> usize {
        self.lines.partition_point(|&start| start <= at) - 1
    }

    /// The end of line `line`'s content, before its line ending
    fn content_end(&self, line: usize) -> usize {
        content_end(self.text, &self.lines, line)
    }

    /// The start of the line holding `at`, and the end of its content before the line ending
    fn line_around(&self, at: usize) -> (usize, usize) {
        let index = self.line_of(at);
        (self.lines[index], self.content_end(index))
    }

    /// The content of line `line` after `chain`, `None` where the line doesn't carry it
    fn content(&self, line: usize, chain: &Chain) -> Option<(usize, &'t str)> {
        let start = self.lines[line];
        let body = &self.text[start..self.content_end(line)];
        let stripped = layout::strip(body, chain, false);
        stripped
            .full
            .then(|| (start + stripped.pos, &body[stripped.pos.min(body.len())..]))
    }

    /// The content of line `line`, the first of a block holding `chain`'s last segments: its markers, such as an
    /// item's, stand where `chain` has spaces
    fn head_content(&self, line: usize, chain: &Chain) -> Option<(usize, &'t str)> {
        let start = self.lines[line];
        let body = &self.text[start..self.content_end(line)];
        let stripped = layout::strip(body, chain, true);
        stripped
            .full
            .then(|| (start + stripped.pos, &body[stripped.pos.min(body.len())..]))
    }

    /// Runs `f` one block level deeper
    fn nested<T>(&self, f: impl FnOnce() -> T) -> T {
        self.depth.set(self.depth.get() + 1);
        let out = f();
        self.depth.set(self.depth.get() - 1);
        out
    }

    // MARK: - Blocks

    fn document<'a>(&self, root: &'a AstNode<'a>, frontmatter: Option<Frontmatter>) -> Document {
        let body = frontmatter
            .as_ref()
            .map_or(0, |f| self.line_of(f.body(self.text).max(1) - 1) + 1);
        let blocks = self.blocks(root, &Chain::default(), (body, self.lines.len()), true);
        let leading_heading = compat::leading_heading(&blocks);
        Document {
            frontmatter,
            leading_heading,
            blocks,
        }
    }

    /// The blocks inside a container, with each list's items in its place. `region` is the lines its blocks stand
    /// on, from the first to the one after the last, where the link reference definitions comrak reads without a
    /// node are found. `starts_empty` when empty lines may stand before the first, as in a page or a container.
    fn blocks<'a>(
        &self,
        parent: &'a AstNode<'a>,
        chain: &Chain,
        region: (usize, usize),
        starts_empty: bool,
    ) -> Vec<Block> {
        let mut out: Vec<Block> = Vec::new();
        // An item's or quote's first line carries its marker before its blocks. A to-do's holds no definition, as
        // comrak reads one after its box as text.
        let head = {
            let data = parent.data.borrow();
            !matches!(data.value, NodeValue::TaskItem(_))
                && self.line_of(self.block_span(data.sourcepos).start) == region.0
        };
        // The line after the last child, for the definitions in the gaps
        let mut gap = Some(region.0);
        for child in parent.children() {
            let data = child.data.borrow();
            if matches!(
                data.value,
                NodeValue::FrontMatter(_) | NodeValue::CalloutTitle
            ) {
                continue;
            }
            let span = self.block_span(data.sourcepos);
            let first = self.line_of(span.start);
            let last = self.line_of(span.end.saturating_sub(1).max(span.start));
            if let Some(from) = gap {
                self.definitions(from, first, chain, head && from == region.0, &mut out);
            }
            gap = Some(last + 1);
            let holds = matches!(
                data.value,
                NodeValue::List(_)
                    | NodeValue::BlockQuote
                    | NodeValue::Callout(_)
                    | NodeValue::BlockDirective(_)
            );
            if holds && self.depth.get() >= MAX_DEPTH {
                out.push(self.raw(span, chain));
                continue;
            }
            match &data.value {
                NodeValue::List(list) => {
                    let ordered = list.list_type == ListType::Ordered;
                    let info = List {
                        span,
                        kind: if ordered {
                            ListKind::Ordered
                        } else {
                            ListKind::Bullet
                        },
                        delimiter: if ordered {
                            match list.delimiter {
                                comrak::nodes::ListDelimType::Paren => ')',
                                comrak::nodes::ListDelimType::Period => '.',
                            }
                        } else {
                            char::from(list.bullet_char)
                        },
                        start: ordered.then_some(list.start as u64),
                        tight: list.tight,
                    };
                    drop(data);
                    for item in child.children() {
                        let block = self.nested(|| self.item(item, &info, chain));
                        out.push(block);
                    }
                }
                NodeValue::BlockDirective(directive) => {
                    let fence = directive.fence_length;
                    drop(data);
                    let closer = self.closer(child, fence, chain);
                    // An unclosed container takes the definitions up to its parent's end
                    gap = closer.map(|(line, _)| line + 1);
                    let block =
                        self.nested(|| self.container(child, span, closer, chain, region.1));
                    out.push(block);
                }
                _ => {
                    drop(data);
                    let at_start = first == region.0;
                    let block = if holds {
                        self.nested(|| self.block(child, chain, at_start))
                    } else {
                        self.block(child, chain, at_start)
                    };
                    out.push(block);
                }
            }
        }
        if let Some(from) = gap {
            self.definitions(from, region.1, chain, head && from == region.0, &mut out);
        }
        let is_item = matches!(
            parent.data.borrow().value,
            NodeValue::Item(_) | NodeValue::TaskItem(_)
        );
        self.with_empty_lines(out, chain, starts_empty.then_some(region.0), is_item)
    }

    /// `blocks`, siblings in a container, with its empty lines among them (the spec's section 2.2): of the blank
    /// lines right before a block, the first is the separator and each more is an empty paragraph, when nothing but
    /// blank lines stands between the block and the one before it. Those before the first count from line `first`,
    /// none without one. An empty line between two items parts their list.
    fn with_empty_lines(
        &self,
        blocks: Vec<Block>,
        chain: &Chain,
        first: Option<usize>,
        is_item: bool,
    ) -> Vec<Block> {
        let mut out = Vec::with_capacity(blocks.len());
        // The line after the block before
        let mut after = first;
        let mut parts_list = false;
        for block in blocks {
            let line = self.line_of(block.span.start);
            let last = self.line_of(block.span.end.saturating_sub(1).max(block.span.start));
            if let Some(after) = after {
                let blank = (after..line)
                    .rev()
                    .take_while(|&line| self.is_blank(line, chain))
                    .count();
                if blank == line.saturating_sub(after) {
                    out.extend((after + 1..line).map(|line| {
                        let end = self.content_end(line);
                        Block {
                            span: Span::new(end, end),
                            kind: BlockKind::Paragraph {
                                content: Vec::new(),
                                attrs: None,
                                anchor: None,
                            },
                        }
                    }));
                    parts_list |= blank > 1 && matches!(block.kind, BlockKind::Item { .. });
                }
            }
            // An item of only definitions so far reads as an empty one, which an empty line ends
            let is_head = is_item && after.is_none();
            if !(is_head && matches!(block.kind, BlockKind::Definition { .. })) {
                after = Some(last + 1);
            }
            out.push(block);
        }
        if parts_list {
            self.part_lists(&mut out);
        }
        out
    }

    /// Whether a line of a container's is blank, behind the container's prefixes
    fn is_blank(&self, line: usize, chain: &Chain) -> bool {
        let start = self.lines[line];
        let mut body = &self.text[start..self.content_end(line)];
        if line == 0 {
            body = body.trim_start_matches('\u{feff}');
        }
        let stripped = layout::strip(body, chain, false);
        body[stripped.pos.min(body.len())..]
            .trim_matches([' ', '\t'])
            .is_empty()
    }

    /// Gives the items of each list that empty lines part a list of their own
    fn part_lists(&self, blocks: &mut [Block]) {
        let list_of = |block: &Block| match &block.kind {
            BlockKind::Item { list, .. } => Some(list.span),
            _ => None,
        };
        for part in blocks.chunk_by_mut(|a, b| list_of(a) == list_of(b)) {
            let span = Span::new(part[0].span.start, part[part.len() - 1].span.end);
            if list_of(&part[0]).is_none_or(|list| list == span) {
                continue;
            }
            let first = match &part[0].kind {
                BlockKind::Item { number, .. } => *number,
                _ => None,
            };
            let is_tight = self.is_tight(part);
            for block in part {
                if let BlockKind::Item { list, .. } = &mut block.kind {
                    list.span = span;
                    list.start = first;
                    list.tight = is_tight;
                }
            }
        }
    }

    /// Whether no blank line stands between a list's items or between the blocks of one
    fn is_tight(&self, items: &[Block]) -> bool {
        let no_blank = |blocks: &[Block]| {
            blocks.windows(2).all(|pair| {
                self.line_of(pair[1].span.start)
                    <= self.line_of(pair[0].span.end.saturating_sub(1).max(pair[0].span.start)) + 1
            })
        };
        no_blank(items) && items.iter().all(|item| no_blank(item.children()))
    }

    /// Link reference definitions in lines `from..to`, which comrak reads without a node. Each run of lines without a
    /// blank one between them is read as comrak reads a paragraph's start, definition after definition, see
    /// `definition`; a line comrak took that this doesn't goes with the definition before it. `head` when line
    /// `from` is an item's or quote's first line, whose markers come before its first definition.
    fn definitions(&self, from: usize, to: usize, chain: &Chain, head: bool, out: &mut Vec<Block>) {
        // Each line of the run: where its text starts and ends, and the text without its indent
        let mut run: Vec<(usize, usize, &str)> = Vec::new();
        for line in from..to.min(self.lines.len()) {
            let content = if head && line == from {
                self.head_content(line, chain)
            } else {
                self.content(line, chain)
            };
            match content {
                Some((at, content)) if !content.trim().is_empty() => {
                    let text = content.trim_start();
                    run.push((
                        at + content.len() - text.len(),
                        self.content_end(line),
                        text,
                    ));
                }
                _ => self.definition_run(&std::mem::take(&mut run), chain, out),
            }
        }
        self.definition_run(&run, chain, out);
    }

    fn definition_run(&self, run: &[(usize, usize, &str)], chain: &Chain, out: &mut Vec<Block>) {
        let mut joined = String::new();
        let mut starts = Vec::with_capacity(run.len());
        for (_, _, text) in run {
            starts.push(joined.len());
            joined.push_str(text);
            joined.push('\n');
        }
        let opens = |line: usize| run[line].2.starts_with('[');
        let mut line = 0;
        while line < run.len() {
            let mut next = line + 1;
            if let Some(len) = opens(line)
                .then(|| definition::len(&joined[starts[line]..]))
                .flatten()
            {
                let end = starts[line] + len;
                while next < run.len() && starts[next] < end {
                    next += 1;
                }
            }
            while next < run.len() && !opens(next) {
                next += 1;
            }
            if opens(line) {
                let span = Span::new(run[line].0, run[next - 1].1);
                out.push(Block {
                    span,
                    kind: BlockKind::Definition {
                        text: self.unprefixed(span, chain),
                    },
                });
            }
            line = next;
        }
    }

    /// A block nested deeper than [`MAX_DEPTH`], kept as its source
    fn raw(&self, span: Span, chain: &Chain) -> Block {
        Block {
            span,
            kind: BlockKind::Html {
                text: self.unprefixed(span, chain),
            },
        }
    }

    /// A container's closing line, when comrak closed it with one: its last line, colons alone, as many as its
    /// opening line's or more, after its first line and after its last block. Returns the line and the colons'
    /// span. comrak keeps no flag for it, and its span ends at its last block's end when nothing closed it.
    fn closer<'a>(
        &self,
        node: &'a AstNode<'a>,
        fence: usize,
        chain: &Chain,
    ) -> Option<(usize, Span)> {
        let span = self.block_span(node.data.borrow().sourcepos);
        let first = self.line_of(span.start);
        let last = self.line_of(span.end.saturating_sub(1).max(span.start));
        if last == first {
            return None;
        }
        if let Some(child) = node.last_child() {
            let end = self.block_span(child.data.borrow().sourcepos).end;
            if self.line_of(end.saturating_sub(1)) >= last {
                return None;
            }
        }
        let (at, content) = self.content(last, chain)?;
        match colon_line(content) {
            Some(ColonLine::Close { at: a, colons }) if colons >= fence => {
                Some((last, Span::new(at + a, self.content_end(last))))
            }
            _ => None,
        }
    }

    /// A container: comrak's block directive, its head read from its opening line as written. An unclosed one runs
    /// to the end of its parent, `parent_end`.
    fn container<'a>(
        &self,
        node: &'a AstNode<'a>,
        span: Span,
        closer: Option<(usize, Span)>,
        chain: &Chain,
        parent_end: usize,
    ) -> Block {
        let first = self.line_of(span.start);
        let region_end = closer.map_or(parent_end, |(line, _)| line);
        let children = self.blocks(node, chain, (first + 1, region_end), true);
        let head = self.container_head(span.start);
        let end = match (closer, children.last()) {
            (Some((_, close)), _) => close.end,
            (None, Some(last)) => last.span.end,
            (None, None) => self.content_end(first),
        };
        Block {
            span: Span::new(span.start, end),
            kind: BlockKind::Container {
                name: head.name,
                fence: head.colons,
                title: head.title,
                attrs: head.attrs,
                anchor: head.anchor,
                closed: closer.is_some(),
                children,
            },
        }
    }

    /// `:::name Title {attrs} ^anchor`, from the opening line's first colon at `at`
    fn container_head(&self, at: usize) -> Head {
        let (_, end) = self.line_around(at);
        let content = &self.text[at..end];
        let (colons, identity) = match colon_line(content) {
            Some(ColonLine::Open {
                colons, identity, ..
            }) => (colons, identity),
            _ => (content.bytes().take_while(|&b| b == b':').count(), (0, 0)),
        };
        let name = content[identity.0..identity.1].to_string();
        let tail_start = at + identity.1;
        let (title, attrs, anchor) = self.title_tail(tail_start, end);
        Head {
            name,
            colons,
            title,
            attrs,
            anchor,
        }
    }

    /// What follows an identity on its line: a title, attributes right after it or after a space, and an anchor
    fn title_tail(
        &self,
        start: usize,
        end: usize,
    ) -> (Option<Line>, Option<Attrs>, Option<Anchor>) {
        let source = &self.text[start..end];
        let tail = syntax::tail(source, true);
        let title = source[..tail.text_end].trim_start();
        let title = (!title.is_empty()).then(|| {
            let span = Span::new(start + tail.text_end - title.len(), start + tail.text_end);
            Line {
                span,
                content: inline::line(self.text, span, 0),
            }
        });
        (
            title,
            tail.attrs.map(|attrs| shift_attrs(attrs, start)),
            tail.anchor.map(|anchor| Anchor {
                span: Span::new(anchor.span.start + start, anchor.span.end + start),
                ..anchor
            }),
        )
    }

    fn item<'a>(&self, node: &'a AstNode<'a>, list: &List, chain: &Chain) -> Block {
        let span = self.block_span(node.data.borrow().sourcepos);
        let layout = self.item_layout(node, list.kind == ListKind::Ordered, chain);
        let mut children = self.blocks(
            node,
            &chain.with(Seg::Space(layout.lead + layout.indent)),
            self.region(span, 0),
            false,
        );
        let (attrs, anchor) = hoist(&mut children);
        let kind = BlockKind::Item {
            list: list.clone(),
            marker: layout.marker,
            number: layout.number,
            task: layout.task,
            indent: layout.indent,
            lead: layout.lead,
            attrs,
            anchor,
            children,
        };
        Block { span, kind }
    }

    fn item_layout<'a>(&self, node: &'a AstNode<'a>, ordered: bool, chain: &Chain) -> ItemLayout {
        let data = node.data.borrow();
        let span = self.block_span(data.sourcepos);
        let (task, padding) = match &data.value {
            NodeValue::TaskItem(task) => (
                Some(Task {
                    span: self.span(task.symbol_sourcepos),
                    checked: task.symbol.is_some(),
                }),
                None,
            ),
            NodeValue::Item(list) => (None, Some(list.padding)),
            _ => (None, None),
        };
        drop(data);
        let source = &self.text[span.start..span.end];
        let digits = source.bytes().take_while(u8::is_ascii_digit).count();
        let (marker, number) = if ordered {
            (
                Span::new(span.start, span.start + digits + 1),
                source[..digits].parse().ok(),
            )
        } else {
            (Span::new(span.start, span.start + 1), None)
        };
        let lead = self.lead(span.start, chain);
        // comrak keeps the padding of items only, not of to-dos
        let indent = padding.unwrap_or_else(|| self.indent(marker));
        ItemLayout {
            marker,
            number,
            task,
            indent,
            lead,
        }
    }

    /// Columns of spaces before the block starting at `at`, beyond its containers' prefixes
    fn lead(&self, at: usize, chain: &Chain) -> usize {
        let (line_start, _) = self.line_around(at);
        let line = &self.text[line_start..];
        let col = layout::column(line, at - line_start);
        col.saturating_sub(layout::strip(line, chain, true).col)
    }

    /// Columns from a list marker's start to its item's content, by CommonMark's rule: the marker and the spaces
    /// after it, or the marker and one space when the line ends there or five or more spaces follow
    fn indent(&self, marker: Span) -> usize {
        let (line_start, line_end) = self.line_around(marker.start);
        let line = &self.text[line_start..line_end];
        let start = layout::column(line, marker.start - line_start);
        let end = layout::column(line, marker.end - line_start);
        let rest = &line[marker.end - line_start..];
        let spaces = rest.len() - rest.trim_start_matches([' ', '\t']).len();
        let after = layout::column(line, marker.end - line_start + spaces) - end;
        if rest.trim().is_empty() || after >= 5 {
            end - start + 1
        } else {
            end - start + after
        }
    }

    /// A block other than a list or container; `at_start` when it starts on its container's first line
    fn block<'a>(&self, node: &'a AstNode<'a>, chain: &Chain, at_start: bool) -> Block {
        let data = node.data.borrow();
        let span = self.block_span(data.sourcepos);
        let pos = data.sourcepos;
        let kind = match &data.value {
            NodeValue::Paragraph => {
                drop(data);
                if let Some(kind) = self.anchor_line(span, chain).filter(|_| !at_start) {
                    return Block { span, kind };
                }
                let mut content = self.inlines(node);
                let (attrs, anchor) = self.lead_tail(&mut content);
                // comrak keeps the spaces after a to-do's `[ ]` beyond the first; a paragraph never starts with any
                let lead = trim_leading_space(&mut content, self.text);
                return Block {
                    span: Span::new(span.start + lead, span.end),
                    kind: BlockKind::Paragraph {
                        content,
                        attrs,
                        anchor,
                    },
                };
            }
            NodeValue::Heading(heading) => {
                let (level, setext) = (heading.level, heading.setext);
                drop(data);
                let mut content = self.inlines(node);
                let (attrs, anchor) = self.lead_tail(&mut content);
                BlockKind::Heading {
                    level,
                    setext,
                    content,
                    attrs,
                    anchor,
                }
            }
            NodeValue::BlockQuote => {
                drop(data);
                let chain = chain.with(Seg::Quote);
                let mut children = self.blocks(node, &chain, self.region(span, 0), false);
                let (attrs, anchor) = hoist(&mut children);
                BlockKind::Quote {
                    attrs,
                    anchor,
                    children,
                }
            }
            NodeValue::Callout(callout) => {
                let kind = callout.callout_type.clone();
                let metadata = callout.metadata.clone();
                let fold = match callout.fold {
                    comrak::nodes::CalloutFold::Expanded => Some('+'),
                    comrak::nodes::CalloutFold::Collapsed => Some('-'),
                    comrak::nodes::CalloutFold::None => None,
                };
                drop(data);
                self.callout(node, kind, metadata, fold, &chain.with(Seg::Quote))
            }
            NodeValue::CodeBlock(code) => {
                let source = if code.fenced {
                    self.fenced_source(pos, span, code.closed)
                } else {
                    span
                };
                let closed = !code.fenced || code.closed;
                let text = fenced_text(&code.literal, closed);
                if code.fenced {
                    self.fenced(span, code.info.clone(), closed, source, text)
                } else {
                    BlockKind::Code {
                        info: String::new(),
                        lang: None,
                        attrs: None,
                        anchor: None,
                        fenced: false,
                        closed: true,
                        source,
                        text,
                    }
                }
            }
            NodeValue::MathBlock(math) => BlockKind::Math {
                closed: math.closed,
                source: self.fenced_source(pos, span, math.closed),
                text: fenced_text(&math.literal, math.closed),
            },
            NodeValue::Table(table) => {
                let align = table.alignments.iter().map(|a| align(*a)).collect();
                drop(data);
                BlockKind::Table {
                    align,
                    rows: node.children().map(|row| self.row(row)).collect(),
                }
            }
            NodeValue::ThematicBreak(_) => BlockKind::Rule,
            NodeValue::HtmlBlock(html) => BlockKind::Html {
                text: html_text(&html.literal),
            },
            NodeValue::FootnoteDefinition(footnote) => BlockKind::Footnote {
                label: footnote.name.clone(),
                text: self.unprefixed(span, chain),
            },
            NodeValue::MultilineComment(comment) => BlockKind::Comment {
                text: self.unprefixed(span, chain),
                closed: comment.closed,
            },
            // Kioku's options produce nothing else; keep anything unexpected as written
            _ => BlockKind::Html {
                text: span.of(self.text).to_string(),
            },
        };
        Block { span, kind }
    }

    /// A paragraph that is a reserved anchor line: only `^id`, after a blank line in its container
    fn anchor_line(&self, span: Span, chain: &Chain) -> Option<BlockKind> {
        let source = span.of(self.text);
        let id = source.strip_prefix('^')?;
        if !is_anchor_id(id) {
            return None;
        }
        let line = self.line_of(span.start);
        let after_blank = line > 0
            && self.content(line - 1, chain).map_or_else(
                || self.line_text(line - 1).trim().is_empty(),
                |(_, c)| c.trim().is_empty(),
            );
        after_blank.then(|| BlockKind::AnchorLine {
            id: id.to_string(),
            text: source.to_string(),
        })
    }

    fn line_text(&self, line: usize) -> &'t str {
        &self.text[self.lines[line]..self.content_end(line)]
    }

    /// A fenced code block's kind by its first word: a block by Kioku's identity, or code with its language. Its
    /// attributes and anchor are read from the opening line as written.
    fn fenced(
        &self,
        span: Span,
        info: String,
        closed: bool,
        source: Span,
        text: String,
    ) -> BlockKind {
        let (_, line_end) = self.line_around(span.start);
        let line = &self.text[span.start..line_end];
        let fence_char = line.chars().next().unwrap_or('`');
        let fence_len = line.bytes().take_while(|&b| b == fence_char as u8).count();
        let after = &line[fence_len..];
        let info_start = span.start + fence_len + (after.len() - after.trim_start().len());
        let raw = self.text[info_start..line_end].trim_end_matches([' ', '\t']);
        let spaced = info_start > span.start + fence_len;
        let word_end = raw.find([' ', '\t']).unwrap_or(raw.len());
        let word = &raw[..word_end];
        // `` ``` ^id ``: no language, an anchor
        if spaced && word_end == raw.len() && word.strip_prefix('^').is_some_and(is_anchor_id) {
            return BlockKind::Code {
                info,
                lang: None,
                attrs: None,
                anchor: Some(Anchor {
                    span: Span::new(info_start, info_start + word.len()),
                    id: word[1..].to_string(),
                }),
                fenced: true,
                closed,
                source,
                text,
            };
        }
        let rest_start = info_start + word_end;
        let rest = &self.text[rest_start..info_start + raw.len()];
        let (cut, anchor) = match syntax::trailing_anchor(rest) {
            Some((caret, id_end, text_end)) => (
                text_end,
                Some(Anchor {
                    span: Span::new(rest_start + caret, rest_start + id_end),
                    id: rest[caret + 1..id_end].to_string(),
                }),
            ),
            None => (rest.len(), None),
        };
        let inner = &rest[..cut];
        let lead = inner.len() - inner.trim_start().len();
        let attrs = attrs::parse_braced(inner, lead)
            .filter(|(_, end)| *end == inner.len())
            .map(|(found, _)| shift_attrs(found, rest_start));
        if fence_char == '`' && syntax::is_fenced_block(word) {
            return BlockKind::FencedBlock {
                name: word.to_string(),
                attrs,
                anchor,
                info,
                closed,
                source,
                text,
            };
        }
        BlockKind::Code {
            lang: (!word.is_empty())
                .then(|| info.split_whitespace().next().unwrap_or(word).to_string()),
            info,
            attrs,
            anchor,
            fenced: true,
            closed,
            source,
            text,
        }
    }

    /// A block's lines with `chain` removed from each after the first
    fn unprefixed(&self, span: Span, chain: &Chain) -> String {
        let mut out = String::with_capacity(span.len());
        for (i, line) in layout::lines(span.of(self.text)).enumerate() {
            if i > 0 {
                out.push('\n');
                let stripped = layout::strip(line, chain, false);
                out.push_str(&line[stripped.pos.min(line.len())..]);
            } else {
                out.push_str(line);
            }
        }
        out
    }

    /// The lines between a fenced block's fences
    fn fenced_source(&self, pos: Sourcepos, span: Span, closed: bool) -> Span {
        let start = self
            .lines
            .get(pos.start.line)
            .copied()
            .unwrap_or(span.end)
            .min(span.end);
        let end = match self.lines.get(pos.end.line - 1) {
            Some(&end) if closed && pos.end.line > pos.start.line => end,
            _ => span.end,
        };
        Span::new(start, end.max(start))
    }

    fn callout<'a>(
        &self,
        node: &'a AstNode<'a>,
        kind: String,
        metadata: Option<String>,
        fold: Option<char>,
        chain: &Chain,
    ) -> BlockKind {
        let mut title = None;
        let mut attrs = None;
        let mut anchor = None;
        let heading = node
            .children()
            .find(|child| matches!(child.data.borrow().value, NodeValue::CalloutTitle));
        if let Some(heading) = heading {
            let span = self.block_span(heading.data.borrow().sourcepos);
            // A title is one line, so its one paragraph holds it
            let mut content: Vec<_> = heading.children().flat_map(|p| self.inlines(p)).collect();
            (attrs, anchor) = self.lead_tail(&mut content);
            if !content.is_empty() {
                let cut = attrs
                    .as_ref()
                    .map(|a| a.span.start)
                    .or(anchor.as_ref().map(|a| a.span.start))
                    .unwrap_or(span.end);
                title = Some(Line {
                    span: Span::new(span.start, self.trim_end(span.start, cut)),
                    content,
                });
            }
        }
        // The callout's first line is its title's
        let span = self.block_span(node.data.borrow().sourcepos);
        let children = self.blocks(node, chain, self.region(span, 1), false);
        // A blank line between the first line and the first block says the callout's own line is empty
        if let (None, Some(first)) = (&title, children.first()) {
            let line_end = layout::line_end(self.text, span.start);
            let between = &self.text[line_end.min(first.span.start)..first.span.start];
            if between.matches('\n').count() >= 2 {
                title = Some(Line {
                    span: Span::new(line_end, line_end),
                    content: Vec::new(),
                });
            }
        }
        BlockKind::Callout {
            kind,
            metadata,
            fold,
            title,
            attrs,
            anchor,
            children,
        }
    }

    fn row<'a>(&self, node: &'a AstNode<'a>) -> Row {
        let data = node.data.borrow();
        let span = self.block_span(data.sourcepos);
        let header = matches!(&data.value, NodeValue::TableRow(row) if row.header);
        drop(data);
        let cells = node
            .children()
            .map(|cell| {
                let raw = self.span(cell.data.borrow().sourcepos);
                let content = inline::cell_breaks(self.inlines(cell));
                let source = &self.text[raw.start..raw.end];
                let start =
                    raw.start + (source.len() - source.trim_start_matches([' ', '\t']).len());
                let end = (raw.start + source.trim_end_matches([' ', '\t']).len()).max(start);
                TableCell {
                    span: Span::new(start, end),
                    content,
                }
            })
            .collect();
        Row {
            span,
            header,
            cells,
        }
    }

    /// `end` moved back over spaces and tabs, not before `start`
    fn trim_end(&self, start: usize, end: usize) -> usize {
        start + self.text[start..end].trim_end_matches([' ', '\t']).len()
    }
}

/// A container's opening line, read
struct Head {
    name: String,
    colons: usize,
    title: Option<Line>,
    attrs: Option<Attrs>,
    anchor: Option<Anchor>,
}

/// The attributes and anchor of a list item's or quote's first block, which belong to the item or quote: its
/// first paragraph's, or those its first item or quote took from theirs
fn hoist(children: &mut [Block]) -> (Option<Attrs>, Option<Anchor>) {
    match children.first_mut().map(|b| &mut b.kind) {
        Some(
            BlockKind::Paragraph { attrs, anchor, .. }
            | BlockKind::Item { attrs, anchor, .. }
            | BlockKind::Quote { attrs, anchor, .. },
        ) => (attrs.take(), anchor.take()),
        _ => (None, None),
    }
}

/// A fenced block's text. An unclosed one runs to the end of its container, and its span stops at its last line
/// with content, so blank lines after it aren't its text.
fn fenced_text(literal: &str, closed: bool) -> String {
    if closed {
        return literal.to_string();
    }
    let mut end = literal.len();
    for line in layout::lines_inclusive(literal)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
    {
        if !line.trim().is_empty() {
            break;
        }
        end -= line.len();
    }
    literal[..end].to_string()
}

/// An HTML block's text, from its first `<`. comrak keeps the indent beyond its container's, so it's removed from
/// every line as far as the first line had it.
fn html_text(literal: &str) -> String {
    let indent = literal.len() - literal.trim_start_matches(' ').len();
    let mut out = String::with_capacity(literal.len());
    for line in layout::lines_inclusive(literal.trim_end_matches(['\n', '\r'])) {
        let strip = line.bytes().take(indent).take_while(|b| *b == b' ').count();
        out.push_str(&line[strip..]);
    }
    out
}

/// Drops spaces and tabs written as themselves from the start of the first text node, and returns how many bytes it
/// dropped. One written as an entity, `&#9;`, is text.
fn trim_leading_space(content: &mut Vec<Inline>, source: &str) -> usize {
    let Some(Inline {
        span,
        kind: crate::ast::InlineKind::Text { text },
    }) = content.first_mut()
    else {
        return 0;
    };
    let lead = text
        .bytes()
        .zip(source[span.start..].bytes())
        .take_while(|&(value, written)| value == written && matches!(value, b' ' | b'\t'))
        .count();
    if lead == 0 {
        return 0;
    }
    text.drain(..lead);
    span.start += lead;
    if text.is_empty() {
        content.remove(0);
    }
    lead
}

fn shift_attrs(mut attrs: Attrs, by: usize) -> Attrs {
    attrs.span = Span::new(attrs.span.start + by, attrs.span.end + by);
    attrs
}

fn align(alignment: TableAlignment) -> Align {
    match alignment {
        TableAlignment::None => Align::None,
        TableAlignment::Left => Align::Left,
        TableAlignment::Center => Align::Center,
        TableAlignment::Right => Align::Right,
    }
}
