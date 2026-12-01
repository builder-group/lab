//! `parse`: comrak builds the tree, with the extensions Kioku's grammar uses turned on, and this module turns it
//! into Kioku's tree with byte spans. `inline.rs` adds the inline forms comrak doesn't know, and `plan.rs` the block
//! rules: containers, leaves that end at a container's closing line, and Obsidian's comments.
//!
//! comrak is used unpatched. Where Kioku's rules differ from what comrak reads, the page is parsed again from a copy
//! with some bytes replaced, which keeps every offset, see `plan.rs`. Everything Kioku's own syntax holds, such as
//! a container's title or a leaf it reads itself, is read from the original text.

mod inline;
mod plan;
mod syntax;

use std::borrow::Cow;

use comrak::nodes::{AstNode, ListType, NodeValue, Sourcepos, TableAlignment};
use comrak::{parse_document, Arena, Options};

use crate::ast::{
    Align, Anchor, Attrs, Block, BlockKind, Cell, Document, Frontmatter, Inline, Line, List,
    ListKind, Row, Span, Task, Title,
};
use crate::attrs;
use crate::extract::plain_text;
use crate::layout::{self, Chain, Seg};

pub(crate) use plan::content_end;
use plan::{Leaf, Mask, Plan, Role};
pub(crate) use syntax::{
    colon_line, fence_word, is_anchor_id, is_party_identity, ColonLine, FenceWord,
};

/// How often the page may be parsed again; each pass decides every line the previous one could
const MAX_PASSES: usize = 16;

/// Parses a page: its frontmatter and its blocks, with byte spans into `text` at every depth
pub fn parse(text: &str) -> Document {
    let options = options();
    let lines = line_starts(text);
    let mut plan = Plan::default();
    for pass in 0..MAX_PASSES {
        let (parsed, patches) = if plan.is_empty() {
            (Cow::Borrowed(text), Vec::new())
        } else {
            let (parsed, patches) = plan.apply(text, &lines);
            (Cow::Owned(parsed), patches)
        };
        let next = {
            let arena = Arena::new();
            let root = parse_document(&arena, &parsed, &options);
            let ctx = Ctx::new(text, &parsed, &patches, &plan);
            let next = if pass + 1 < MAX_PASSES {
                ctx.scan(root, &plan)
            } else {
                plan.clone()
            };
            if next == plan {
                return ctx.document(root);
            }
            next
        };
        plan = next;
    }
    unreachable!("the last pass returns")
}

/// Inline Markdown for one line of text, as a container's title is read: spans are offsets into `text`. A line
/// that would start a block, such as `1. Intro`, is read as text there.
pub fn parse_inline(text: &str) -> Vec<Inline> {
    inline::line(text, Span(0, text.len()))
}

/// comrak's options for Kioku's grammar. Footnotes are read so they are kept as written; superscripts and the
/// other extensions stay off, so their syntax stays text.
pub(crate) fn options() -> Options<'static> {
    let mut options = Options::default();
    let extension = &mut options.extension;
    extension.table = true;
    extension.strikethrough = true;
    extension.tasklist = true;
    extension.autolink = true;
    extension.front_matter_delimiter = Some("---".to_string());
    extension.ofm_callouts = true;
    extension.math_dollars = true;
    extension.math_dollars_block = true;
    extension.wikilinks_title_after_pipe = true;
    extension.highlight = true;
    extension.footnotes = true;
    options.parse.leave_footnote_definitions = true;
    options
}

fn line_starts(text: &str) -> Vec<usize> {
    let mut lines = vec![0];
    lines.extend(
        text.bytes()
            .enumerate()
            .filter(|(_, b)| *b == b'\n')
            .map(|(i, _)| i + 1),
    );
    lines
}

/// What the conversion needs: the original text, the text comrak parsed (the same length, with `patches` replaced),
/// where its lines start, and the plan it was parsed under
pub(crate) struct Ctx<'t> {
    text: &'t str,
    parsed: &'t str,
    patches: &'t [usize],
    lines: Vec<usize>,
    plan: &'t Plan,
}

/// A list item's marker and indents
struct ItemLayout {
    marker: Span,
    number: Option<u64>,
    task: Option<Task>,
    indent: usize,
    lead: usize,
}

/// A converted child before containers are folded
enum Piece {
    Block(Box<Block>),
    Open { line: usize, span: Span },
    Close { span: Span, opener: usize },
}

/// A container being folded: its opening line and the blocks so far
struct Frame {
    line: usize,
    span: Span,
    children: Vec<Block>,
}

impl<'t> Ctx<'t> {
    pub(crate) fn new(
        text: &'t str,
        parsed: &'t str,
        patches: &'t [usize],
        plan: &'t Plan,
    ) -> Self {
        Ctx {
            text,
            parsed,
            patches,
            lines: line_starts(text),
            plan,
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
        Span(start, end.max(start))
    }

    /// A block's span, without the line ending comrak sometimes counts as its last character
    fn block_span(&self, pos: Sourcepos) -> Span {
        let Span(start, mut end) = self.span(pos);
        let bytes = self.text.as_bytes();
        while end > start && matches!(bytes[end - 1], b'\n' | b'\r') {
            end -= 1;
        }
        Span(start, end)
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
        let last = self.line_of(span.1.saturating_sub(1).max(span.0));
        (self.line_of(span.0) + skip, last + 1)
    }

    /// The 0-based index of the line holding `at`
    fn line_of(&self, at: usize) -> usize {
        self.lines.partition_point(|&start| start <= at) - 1
    }

    /// The start of the line holding `at`, and the end of its content before the line ending
    fn line_around(&self, at: usize) -> (usize, usize) {
        let index = self.line_of(at);
        (
            self.lines[index],
            content_end(self.text, &self.lines, index),
        )
    }

    /// The content of line `line` after `chain`, `None` where the line doesn't carry it
    fn content(&self, line: usize, chain: &Chain) -> Option<(usize, &'t str)> {
        let start = self.lines[line];
        let body = &self.text[start..content_end(self.text, &self.lines, line)];
        let stripped = layout::strip(body, chain, false);
        stripped
            .full
            .then(|| (start + stripped.pos, &body[stripped.pos.min(body.len())..]))
    }

    fn patched(&self, span: Span) -> bool {
        let first = self.patches.partition_point(|&at| at < span.0);
        self.patches.get(first).is_some_and(|&at| at < span.1)
    }

    // MARK: - Blocks

    fn document<'a>(&self, root: &'a AstNode<'a>) -> Document {
        let frontmatter = root.children().find_map(|child| {
            let data = child.data.borrow();
            matches!(data.value, NodeValue::FrontMatter(_))
                .then(|| self.frontmatter(data.sourcepos))
        });
        let body = frontmatter
            .as_ref()
            .map_or(0, |f| self.line_of(f.span.1) + 1);
        let blocks = self.blocks(root, &Chain::default(), (body, self.lines.len()));
        let title = match blocks.first() {
            Some(Block {
                span,
                kind:
                    BlockKind::Heading {
                        level: 1, content, ..
                    },
            }) if !frontmatter
                .as_ref()
                .is_some_and(|f| has_title_key(f.yaml.of(self.text))) =>
            {
                Some(Title {
                    span: *span,
                    text: plain_text(content).trim().to_string(),
                })
            }
            _ => None,
        };
        Document {
            frontmatter,
            title,
            blocks,
        }
    }

    fn frontmatter(&self, pos: Sourcepos) -> Frontmatter {
        let Span(mut start, end) = self.block_span(pos);
        if self.text[start..].starts_with('\u{feff}') {
            start += '\u{feff}'.len_utf8();
        }
        let raw = &self.text[start..end];
        let yaml_start = raw.find('\n').map_or(end, |i| start + i + 1);
        let yaml_end = raw
            .trim_end()
            .rfind('\n')
            .map_or(yaml_start, |i| start + i + 1)
            .max(yaml_start);
        Frontmatter {
            span: Span(start, end),
            yaml: Span(yaml_start, yaml_end),
        }
    }

    /// The blocks inside a container, with each list's items in its place and Kioku's containers folded. `region`
    /// is the lines its blocks stand on, from the first to the one after the last, where the link reference
    /// definitions comrak reads without a node are found.
    fn blocks<'a>(
        &self,
        parent: &'a AstNode<'a>,
        chain: &Chain,
        region: (usize, usize),
    ) -> Vec<Block> {
        let mut flat: Vec<Piece> = Vec::new();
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
            let first = self.line_of(span.0);
            let last = self.line_of(span.1.saturating_sub(1).max(span.0));
            if let Some(from) = gap {
                self.definitions(from, first, chain, &mut flat);
            }
            if let Some(mask) = self.plan.mask_at(first) {
                if mask.first == first {
                    flat.push(Piece::Block(Box::new(self.masked(mask))));
                }
                gap = Some(mask.last.max(last) + 1);
                continue;
            }
            gap = Some(last + 1);
            if matches!(data.value, NodeValue::ThematicBreak(_)) {
                match self.plan.roles.get(&first) {
                    Some(Role::Open { .. }) => {
                        flat.push(Piece::Open { line: first, span });
                        continue;
                    }
                    Some(Role::Close { opener, .. }) => {
                        flat.push(Piece::Close {
                            span,
                            opener: *opener,
                        });
                        continue;
                    }
                    None => {}
                }
            }
            match &data.value {
                NodeValue::List(list) => {
                    let ordered = list.list_type == ListType::Ordered;
                    let span = self.block_span(data.sourcepos);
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
                    flat.extend(
                        child
                            .children()
                            .map(|item| Piece::Block(Box::new(self.item(item, &info, chain)))),
                    );
                }
                _ => {
                    drop(data);
                    flat.push(Piece::Block(Box::new(self.block(child, chain))));
                }
            }
        }
        if let Some(from) = gap {
            self.definitions(from, region.1, chain, &mut flat);
        }
        self.fold(flat, chain)
    }

    /// Link reference definitions in lines `from..to`, which comrak reads without a node: each from a line starting
    /// with `[` to the next blank line or definition
    fn definitions(&self, from: usize, to: usize, chain: &Chain, out: &mut Vec<Piece>) {
        let mut current: Option<(usize, usize)> = None;
        let flush = |current: &mut Option<(usize, usize)>, out: &mut Vec<Piece>| {
            if let Some((start, end)) = current.take() {
                out.push(Piece::Block(Box::new(Block {
                    span: Span(start, end),
                    kind: BlockKind::Definition {
                        text: self.unprefixed(Span(start, end), chain),
                    },
                })));
            }
        };
        for line in from..to.min(self.lines.len()) {
            let Some((at, content)) = self.content(line, chain) else {
                flush(&mut current, out);
                continue;
            };
            let lead = content.len() - content.trim_start().len();
            let end = content_end(self.text, &self.lines, line);
            if content.trim().is_empty() {
                flush(&mut current, out);
            } else if content.trim_start().starts_with('[') {
                flush(&mut current, out);
                current = Some((at + lead, end));
            } else if let Some((_, e)) = current.as_mut() {
                *e = end;
            }
        }
        flush(&mut current, out);
    }

    /// Folds the opening and closing lines of containers into the blocks between them, by the plan's decisions. A
    /// container left open runs to the end of its parent.
    fn fold(&self, flat: Vec<Piece>, chain: &Chain) -> Vec<Block> {
        fn push(stack: &mut [Frame], out: &mut Vec<Block>, block: Block) {
            match stack.last_mut() {
                Some(frame) => frame.children.push(block),
                None => out.push(block),
            }
        }
        let mut out = Vec::new();
        let mut stack: Vec<Frame> = Vec::new();
        for piece in flat {
            match piece {
                Piece::Block(block) => push(&mut stack, &mut out, *block),
                Piece::Open { line, span } => stack.push(Frame {
                    line,
                    span,
                    children: Vec::new(),
                }),
                Piece::Close { span, opener } => {
                    let Some(i) = stack.iter().position(|f| f.line == opener) else {
                        continue;
                    };
                    while stack.len() > i + 1 {
                        let frame = stack.pop().expect("a frame above the closed one");
                        let block = self.container(frame, None, chain);
                        push(&mut stack, &mut out, block);
                    }
                    let frame = stack.pop().expect("the closed frame");
                    let block = self.container(frame, Some(span), chain);
                    push(&mut stack, &mut out, block);
                }
            }
        }
        while let Some(frame) = stack.pop() {
            let block = self.container(frame, None, chain);
            push(&mut stack, &mut out, block);
        }
        out
    }

    /// A container from its opening line, its blocks and its closing line, if one closed it
    fn container(&self, frame: Frame, close: Option<Span>, chain: &Chain) -> Block {
        let end = match (close, frame.children.last()) {
            (Some(close), _) => close.1,
            (None, Some(last)) => last.span.1,
            (None, None) => frame.span.1,
        };
        let head = self.container_head(frame.span.0);
        let _ = chain;
        Block {
            span: Span(frame.span.0, end),
            kind: BlockKind::Directive {
                name: head.name,
                fence: head.colons,
                title: head.title,
                attrs: head.attrs,
                anchor: head.anchor,
                closed: close.is_some(),
                children: frame.children,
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
        let tail = &self.text[start..end];
        let (cut, anchor) = match syntax::trailing_anchor(tail) {
            Some((caret, id_end, text_end)) => (
                text_end,
                Some(Anchor {
                    span: Span(start + caret, start + id_end),
                    id: tail[caret + 1..id_end].to_string(),
                }),
            ),
            None => (tail.trim_end_matches([' ', '\t']).len(), None),
        };
        let rest = &tail[..cut];
        let mut attrs = None;
        let mut title_end = rest.len();
        if rest.starts_with('{') {
            if let Some((found, e)) = attrs::parse_braced(rest, 0) {
                if e == rest.len() {
                    attrs = Some(shift_attrs(found, start));
                    title_end = 0;
                }
            }
        } else if let Some((found, text_end)) = attrs::split_trailing(rest) {
            attrs = Some(shift_attrs(found, start));
            title_end = text_end;
        }
        let lead = rest[..title_end].len() - rest[..title_end].trim_start().len();
        let title = (lead < title_end).then(|| {
            let span = Span(start + lead, start + title_end);
            Line {
                span,
                content: inline::line(self.text, span),
            }
        });
        (title, attrs, anchor)
    }

    fn item<'a>(&self, node: &'a AstNode<'a>, list: &List, chain: &Chain) -> Block {
        let span = self.block_span(node.data.borrow().sourcepos);
        let layout = self.item_layout(node, list.kind == ListKind::Ordered, chain);
        let mut children = self.blocks(
            node,
            &chain.with(Seg::Space(layout.lead + layout.indent)),
            self.region(span, 0),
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
        let source = &self.text[span.0..span.1];
        let digits = source.bytes().take_while(u8::is_ascii_digit).count();
        let (marker, number) = if ordered {
            (
                Span(span.0, span.0 + digits + 1),
                source[..digits].parse().ok(),
            )
        } else {
            (Span(span.0, span.0 + 1), None)
        };
        let lead = self.lead(span.0, chain);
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
        let (line_start, line_end) = self.line_around(marker.0);
        let line = &self.text[line_start..line_end];
        let start = layout::column(line, marker.0 - line_start);
        let end = layout::column(line, marker.1 - line_start);
        let rest = &line[marker.1 - line_start..];
        let spaces = rest.len() - rest.trim_start_matches([' ', '\t']).len();
        let after = layout::column(line, marker.1 - line_start + spaces) - end;
        if rest.trim().is_empty() || after >= 5 {
            end - start + 1
        } else {
            end - start + after
        }
    }

    fn block<'a>(&self, node: &'a AstNode<'a>, chain: &Chain) -> Block {
        let data = node.data.borrow();
        let span = self.block_span(data.sourcepos);
        let pos = data.sourcepos;
        let kind = match &data.value {
            NodeValue::Paragraph => {
                drop(data);
                if let Some(kind) = self.anchor_line(span, chain) {
                    return Block { span, kind };
                }
                let mut content = self.inlines(node);
                let (attrs, anchor) = self.lead_tail(&mut content);
                // comrak keeps the spaces after a to-do's `[ ]` beyond the first; a paragraph never starts with any
                let lead = trim_leading_space(&mut content);
                return Block {
                    span: Span(span.0 + lead, span.1),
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
                let mut children = self.blocks(node, &chain.with(Seg::Quote), self.region(span, 0));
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
            // Kioku's options produce nothing else; keep anything unexpected as written
            _ => BlockKind::Html {
                text: span.of(self.text).to_string(),
            },
        };
        Block { span, kind }
    }

    /// A paragraph that is a reserved anchor line: only `^id`, after a blank line
    fn anchor_line(&self, span: Span, chain: &Chain) -> Option<BlockKind> {
        let source = span.of(self.text);
        let id = source.strip_prefix('^')?;
        if !is_anchor_id(id) {
            return None;
        }
        let line = self.line_of(span.0);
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
        &self.text[self.lines[line]..content_end(self.text, &self.lines, line)]
    }

    /// A fenced code block's kind by its first word: a Kioku or third-party block, or code with its language. Its
    /// attributes and anchor are read from the opening line as written.
    fn fenced(
        &self,
        span: Span,
        info: String,
        closed: bool,
        source: Span,
        text: String,
    ) -> BlockKind {
        let (_, line_end) = self.line_around(span.0);
        let line = &self.text[span.0..line_end];
        let fence_char = line.chars().next().unwrap_or('`');
        let fence_len = line.bytes().take_while(|&b| b == fence_char as u8).count();
        let after = &line[fence_len..];
        let info_start = span.0 + fence_len + (after.len() - after.trim_start().len());
        let raw = self.text[info_start..line_end].trim_end_matches([' ', '\t']);
        let spaced = info_start > span.0 + fence_len;
        let word_end = raw.find([' ', '\t']).unwrap_or(raw.len());
        let word = &raw[..word_end];
        // `` ``` ^id ``: no language, an anchor
        if spaced && word_end == raw.len() && word.strip_prefix('^').is_some_and(is_anchor_id) {
            return BlockKind::Code {
                info,
                lang: None,
                attrs: None,
                anchor: Some(Anchor {
                    span: Span(info_start, info_start + word.len()),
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
                    span: Span(rest_start + caret, rest_start + id_end),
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
        let word_kind = if fence_char == '`' {
            fence_word(word)
        } else {
            FenceWord::Code
        };
        match word_kind {
            FenceWord::Kioku { name, version } => BlockKind::Fence {
                name,
                version,
                attrs,
                anchor,
                info,
                closed,
                source,
                text,
            },
            FenceWord::Party(identity) => BlockKind::Fence {
                name: identity,
                version: None,
                attrs,
                anchor,
                info,
                closed,
                source,
                text,
            },
            FenceWord::Code => BlockKind::Code {
                lang: (!word.is_empty())
                    .then(|| info.split_whitespace().next().unwrap_or(word).to_string()),
                info,
                attrs,
                anchor,
                fenced: true,
                closed,
                source,
                text,
            },
        }
    }

    /// A leaf Kioku reads itself from its original lines, see `plan.rs`
    fn masked(&self, mask: &Mask) -> Block {
        // Blank lines before a closing line aren't the leaf's
        let mut last = mask.last;
        while last > mask.first
            && self
                .content(last, &mask.chain)
                .is_none_or(|(_, c)| c.trim().is_empty())
        {
            last -= 1;
        }
        let end = content_end(self.text, &self.lines, last);
        let span = Span(mask.start, end);
        let first_line = &self.text[mask.start..content_end(self.text, &self.lines, mask.first)];
        // The lines after the first without their prefixes
        let body: Vec<&str> = (mask.first + 1..=last)
            .map(|line| {
                self.content(line, &mask.chain)
                    .map_or_else(|| self.line_text(line), |(_, c)| c)
            })
            .collect();
        let source = Span(
            self.lines
                .get(mask.first + 1)
                .copied()
                .unwrap_or(end)
                .min(end),
            end,
        );
        let kind = match mask.kind {
            Leaf::Code => {
                let fence_char = first_line.chars().next().unwrap_or('`');
                let fence_len = first_line
                    .bytes()
                    .take_while(|&b| b == fence_char as u8)
                    .count();
                // CommonMark removes as many spaces from each line as the opening fence was indented
                let (line_start, _) = self.line_around(mask.start);
                let indent = layout::column(&self.text[line_start..], mask.start - line_start)
                    .saturating_sub(layout::strip(&self.text[line_start..], &mask.chain, true).col);
                let text = lines_text(&body, indent);
                let info = first_line[fence_len..].trim().to_string();
                self.fenced(span, info, false, source, text)
            }
            Leaf::Math => BlockKind::Math {
                closed: false,
                source,
                text: lines_text(&body, 0),
            },
            Leaf::Html => BlockKind::Html {
                text: html_text(&self.unprefixed(span, &mask.chain)),
            },
            Leaf::Comment => BlockKind::Comment {
                text: self.unprefixed(span, &mask.chain),
                closed: mask.closed,
            },
            Leaf::Footnote => {
                let label = first_line
                    .strip_prefix("[^")
                    .and_then(|rest| rest.split_once(']'))
                    .map_or("", |(label, _)| label);
                BlockKind::Footnote {
                    label: label.to_string(),
                    text: self.unprefixed(span, &mask.chain),
                }
            }
        };
        Block { span, kind }
    }

    /// A block's lines with `chain` removed from each after the first
    fn unprefixed(&self, span: Span, chain: &Chain) -> String {
        let mut out = String::with_capacity(span.len());
        for (i, line) in span.of(self.text).split('\n').enumerate() {
            let line = line.strip_suffix('\r').unwrap_or(line);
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
            .unwrap_or(span.1)
            .min(span.1);
        let end = if closed && pos.end.line > pos.start.line {
            self.lines[pos.end.line - 1]
        } else {
            span.1
        };
        Span(start, end.max(start))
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
                    .map(|a| a.span.0)
                    .or(anchor.as_ref().map(|a| a.span.0))
                    .unwrap_or(span.1);
                title = Some(Line {
                    span: Span(span.0, self.trim_end(span.0, cut)),
                    content,
                });
            }
        }
        // The callout's first line is its title's
        let span = self.block_span(node.data.borrow().sourcepos);
        let children = self.blocks(node, chain, self.region(span, 1));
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
                let content = self.inlines(cell);
                let source = &self.text[raw.0..raw.1];
                let start = raw.0 + (source.len() - source.trim_start_matches([' ', '\t']).len());
                let end = (raw.0 + source.trim_end_matches([' ', '\t']).len()).max(start);
                Cell {
                    span: Span(start, end),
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

/// Whether frontmatter's YAML has a top-level `title` key
fn has_title_key(yaml: &str) -> bool {
    yaml.lines().any(|line| {
        ["title", "\"title\"", "'title'"].iter().any(|key| {
            line.strip_prefix(key).is_some_and(|rest| {
                let rest = rest.trim_start_matches([' ', '\t']);
                rest.strip_prefix(':')
                    .is_some_and(|after| after.is_empty() || after.starts_with([' ', '\t']))
            })
        })
    })
}

/// Code lines without `indent` leading spaces each, each ending with a line ending, without the blank lines after
/// the last line with content
fn lines_text(lines: &[&str], indent: usize) -> String {
    let mut out = String::new();
    for line in lines {
        let spaces = line.bytes().take(indent).take_while(|&b| b == b' ').count();
        out.push_str(&line[spaces..]);
        out.push('\n');
    }
    fenced_text(&out, false)
}

/// A fenced block's text. An unclosed one runs to the end of its container, and its span stops at its last line
/// with content, so blank lines after it aren't its text.
fn fenced_text(literal: &str, closed: bool) -> String {
    if closed {
        return literal.to_string();
    }
    let mut end = literal.len();
    for line in literal.split_inclusive('\n').rev() {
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
    for line in literal.trim_end_matches(['\n', '\r']).split_inclusive('\n') {
        let strip = line.bytes().take(indent).take_while(|b| *b == b' ').count();
        out.push_str(&line[strip..]);
    }
    out
}

/// Drops spaces and tabs from the start of the first text node, and returns how many bytes it dropped
fn trim_leading_space(content: &mut Vec<Inline>) -> usize {
    let Some(Inline {
        span,
        kind: crate::ast::InlineKind::Text { text },
    }) = content.first_mut()
    else {
        return 0;
    };
    let lead = text.len() - text.trim_start_matches([' ', '\t']).len();
    if lead == 0 {
        return 0;
    }
    text.drain(..lead);
    span.0 += lead;
    if text.is_empty() {
        content.remove(0);
    }
    lead
}

fn shift_attrs(mut attrs: Attrs, by: usize) -> Attrs {
    attrs.span = Span(attrs.span.0 + by, attrs.span.1 + by);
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
