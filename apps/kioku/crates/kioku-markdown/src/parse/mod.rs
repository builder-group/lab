//! `parse`: comrak builds the tree, with the extensions Kioku's grammar uses turned on, and this module turns it
//! into Kioku's tree with byte spans. `inline.rs` adds the inline forms comrak doesn't know.
//!
//! comrak is used unpatched. Two of its directive rules don't fit Kioku's grammar, so the page is parsed again from
//! a copy with a few ASCII bytes replaced by others, which keeps every offset:
//!
//! - A fence without a name, such as a bare `:::` when no directive is open, opens an unnamed directive in comrak
//!   that runs to the next fence or the end of the page. In Kioku a directive needs a name, so the fence's first
//!   colon is read as `x` and the line stays text.
//! - comrak doesn't open a directive whose info string holds a colon, and titles such as `Day 1: Arrival` are
//!   common. A paragraph line starting with `:::name` has the colons after the name read as `;`.
//!
//! Titles are read from the original text, and text values get the original bytes back, so the replacements never
//! show in the tree.

mod inline;

use std::borrow::Cow;

use comrak::nodes::{AstNode, NodeValue, Sourcepos, TableAlignment};
use comrak::{parse_document, Arena, Options};

use crate::ast::{
    Align, Block, BlockKind, Cell, Document, Frontmatter, Line, List, ListKind, Row, Span, Task,
};
use crate::attrs;
use crate::layout::{self, Chain, Seg};

/// How often the text may be adjusted and parsed again; each pass fixes every case the previous one found
const MAX_PASSES: usize = 4;

/// Parses a page: its frontmatter and its blocks, with byte spans into `text` at every depth
pub fn parse(text: &str) -> Document {
    let mut parsed = Cow::Borrowed(text);
    let mut patches: Vec<usize> = Vec::new();
    let options = options();
    for pass in 0..MAX_PASSES {
        let arena = Arena::new();
        let root = parse_document(&arena, &parsed, &options);
        let ctx = Ctx::new(text, &parsed, &patches);
        let fixes = if pass + 1 < MAX_PASSES {
            ctx.fixes(root)
        } else {
            Vec::new()
        };
        if fixes.is_empty() {
            return ctx.document(root);
        }
        let mut bytes = parsed.into_owned().into_bytes();
        for (at, byte) in fixes {
            bytes[at] = byte;
            patches.push(at);
        }
        patches.sort_unstable();
        // Only ASCII bytes are replaced by ASCII bytes, so the text stays UTF-8
        parsed = Cow::Owned(String::from_utf8(bytes).expect("ASCII replacements keep UTF-8"));
    }
    unreachable!("the last pass returns")
}

/// Inline Markdown for one line of text, as a directive's title is read: spans are offsets into `text`. A line
/// that would start a block, such as `1. Intro`, is read as text there.
pub fn parse_inline(text: &str) -> Vec<crate::ast::Inline> {
    inline::line(text, Span(0, text.len()))
}

/// comrak's options for Kioku's grammar. Footnotes, superscripts and the other extensions stay off: Kioku's
/// grammar doesn't have them, so their syntax stays text.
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
    extension.block_directive = true;
    options
}

/// What the conversion needs: the original text, the text comrak parsed (the same length, with `patches` replaced)
/// and where its lines start
pub(crate) struct Ctx<'t> {
    text: &'t str,
    parsed: &'t str,
    patches: &'t [usize],
    lines: Vec<usize>,
}

impl<'t> Ctx<'t> {
    pub(crate) fn new(text: &'t str, parsed: &'t str, patches: &'t [usize]) -> Self {
        let mut lines = vec![0];
        lines.extend(
            text.bytes()
                .enumerate()
                .filter(|(_, b)| *b == b'\n')
                .map(|(i, _)| i + 1),
        );
        Ctx {
            text,
            parsed,
            patches,
            lines,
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

    /// The start of the line holding `at`, and the end of its content before the line ending
    fn line_around(&self, at: usize) -> (usize, usize) {
        let index = self.lines.partition_point(|&start| start <= at) - 1;
        let start = self.lines[index];
        let end = self
            .lines
            .get(index + 1)
            .map_or(self.text.len(), |&next| next - 1);
        let end = if end > start && self.text.as_bytes()[end - 1] == b'\r' {
            end - 1
        } else {
            end
        };
        (start, end.max(start))
    }

    fn patched(&self, span: Span) -> bool {
        let first = self.patches.partition_point(|&at| at < span.0);
        self.patches.get(first).is_some_and(|&at| at < span.1)
    }

    // MARK: - Fixes

    /// Bytes to replace before parsing again, see the module comment. Colons go first: a line that opens a
    /// directive once its colons are replaced changes which fences close what, so unnamed fences wait for the
    /// next pass.
    fn fixes<'a>(&self, root: &'a AstNode<'a>) -> Vec<(usize, u8)> {
        let mut colons = Vec::new();
        let mut unnamed = Vec::new();
        for node in root.descendants() {
            let data = node.data.borrow();
            match &data.value {
                NodeValue::BlockDirective(directive) => {
                    let at = self.span(data.sourcepos).0;
                    let after = &self.parsed[at + directive.fence_length..];
                    if !after.starts_with(|c: char| c.is_ascii_alphabetic()) {
                        unnamed.push((at, b'x'));
                    }
                }
                NodeValue::Paragraph => {
                    drop(data);
                    self.colon_fixes(node, &mut colons);
                }
                _ => {}
            }
        }
        if colons.is_empty() {
            unnamed
        } else {
            colons
        }
    }

    /// Colons after `:::name` on the paragraph's lines that start with a fence, so they open directives
    fn colon_fixes<'a>(&self, paragraph: &'a AstNode<'a>, fixes: &mut Vec<(usize, u8)>) {
        let mut line_start = true;
        for child in paragraph.children() {
            let data = child.data.borrow();
            let starts_line = std::mem::replace(
                &mut line_start,
                matches!(data.value, NodeValue::SoftBreak | NodeValue::LineBreak),
            );
            if !starts_line || !matches!(data.value, NodeValue::Text(_)) {
                continue;
            }
            let at = self.span(data.sourcepos).0;
            let (_, line_end) = self.line_around(at);
            let line = &self.parsed[at..line_end];
            let fence = line.bytes().take_while(|&b| b == b':').count();
            if fence < 3 || !line[fence..].starts_with(|c: char| c.is_ascii_alphabetic()) {
                continue;
            }
            fixes.extend(
                line.bytes()
                    .enumerate()
                    .skip(fence)
                    .filter(|(_, b)| *b == b':')
                    .map(|(i, _)| (at + i, b';')),
            );
        }
    }

    // MARK: - Blocks

    fn document<'a>(&self, root: &'a AstNode<'a>) -> Document {
        let frontmatter = root.children().find_map(|child| {
            let data = child.data.borrow();
            matches!(data.value, NodeValue::FrontMatter(_))
                .then(|| self.frontmatter(data.sourcepos))
        });
        Document {
            frontmatter,
            blocks: self.blocks(root, &Chain::default()),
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

    /// The blocks inside a container, with each list's items in its place
    fn blocks<'a>(&self, parent: &'a AstNode<'a>, chain: &Chain) -> Vec<Block> {
        let mut blocks = Vec::new();
        for child in parent.children() {
            let data = child.data.borrow();
            match &data.value {
                // Read by `document` and `callout`
                NodeValue::FrontMatter(_) | NodeValue::CalloutTitle => {}
                NodeValue::List(list) => {
                    let ordered = list.list_type == comrak::nodes::ListType::Ordered;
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
                    blocks.extend(child.children().map(|item| self.item(item, &info, chain)));
                }
                _ => {
                    drop(data);
                    blocks.push(self.block(child, chain));
                }
            }
        }
        blocks
    }

    fn item<'a>(&self, node: &'a AstNode<'a>, list: &List, chain: &Chain) -> Block {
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
        let (marker, number) = match list.kind {
            ListKind::Bullet => (Span(span.0, span.0 + 1), None),
            ListKind::Ordered => (
                Span(span.0, span.0 + digits + 1),
                source[..digits].parse().ok(),
            ),
        };
        let lead = self.lead(span.0, chain);
        // comrak keeps the padding of items only, not of to-dos
        let indent = padding.unwrap_or_else(|| self.indent(marker));
        let kind = BlockKind::Item {
            list: list.clone(),
            marker,
            number,
            task,
            indent,
            lead,
            children: self.blocks(node, &chain.with(Seg::Space(lead + indent))),
        };
        Block { span, kind }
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
                let mut content = self.inlines(node);
                let attrs = self.line_attrs(&mut content);
                // comrak keeps the spaces after a to-do's `[ ]` beyond the first; a paragraph never starts with any
                let lead = trim_leading_space(&mut content);
                return Block {
                    span: Span(span.0 + lead, span.1),
                    kind: BlockKind::Paragraph { content, attrs },
                };
            }
            NodeValue::Heading(heading) => {
                let (level, setext) = (heading.level, heading.setext);
                drop(data);
                let mut content = self.inlines(node);
                let attrs = self.line_attrs(&mut content);
                BlockKind::Heading {
                    level,
                    setext,
                    content,
                    attrs,
                }
            }
            NodeValue::BlockQuote => {
                drop(data);
                BlockKind::Quote {
                    children: self.blocks(node, &chain.with(Seg::Quote)),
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
            NodeValue::BlockDirective(directive) => {
                let fence = directive.fence_length;
                drop(data);
                let inner = chain.with(Seg::Space(self.lead(span.0, chain)));
                self.directive(node, span, fence, &inner)
            }
            NodeValue::CodeBlock(code) => {
                let info = code.info.clone();
                let lang = info.split_whitespace().next().map(str::to_string);
                let source = if code.fenced {
                    self.fenced_source(pos, span, code.closed)
                } else {
                    span
                };
                let closed = !code.fenced || code.closed;
                let text = fenced_text(&code.literal, closed);
                match lang.as_deref().and_then(|lang| lang.strip_prefix("kioku-")) {
                    Some(name) if !name.is_empty() => BlockKind::Fence {
                        name: name.to_string(),
                        info,
                        closed,
                        source,
                        text,
                    },
                    _ => BlockKind::Code {
                        info,
                        lang,
                        fenced: code.fenced,
                        closed,
                        source,
                        text,
                    },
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
            // Kioku's options produce nothing else; keep anything unexpected as written
            _ => BlockKind::Html {
                text: span.of(self.text).to_string(),
            },
        };
        Block { span, kind }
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
        let heading = node
            .children()
            .find(|child| matches!(child.data.borrow().value, NodeValue::CalloutTitle));
        if let Some(heading) = heading {
            let span = self.block_span(heading.data.borrow().sourcepos);
            // A title is one line, so its one paragraph holds it
            let mut content: Vec<_> = heading.children().flat_map(|p| self.inlines(p)).collect();
            attrs = self
                .line_attrs(&mut content)
                .or_else(|| self.whole_attrs(&mut content));
            if !content.is_empty() {
                let end = attrs
                    .as_ref()
                    .map_or(span.1, |a| self.trim_end(span.0, a.span.0));
                title = Some(Line {
                    span: Span(span.0, end),
                    content,
                });
            }
        }
        let children = self.blocks(node, chain);
        BlockKind::Callout {
            kind,
            metadata,
            fold,
            title,
            attrs,
            children,
        }
    }

    /// `:::name Title {attrs}`: the name, title and attributes come from the fence line, the rest from comrak
    fn directive<'a>(
        &self,
        node: &'a AstNode<'a>,
        span: Span,
        fence: usize,
        chain: &Chain,
    ) -> BlockKind {
        let (_, line_end) = self.line_around(span.0);
        let after = span.0 + fence;
        let line = &self.text[after..line_end];
        let name_len = line
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-'))
            .unwrap_or(line.len());
        let name = line[..name_len].to_string();
        let rest_start = after + name_len;
        let rest = &self.text[rest_start..line_end];
        let mut attrs = None;
        let mut title_span = None;
        if let Some((found, end)) =
            attrs::parse_braced(rest, 0).filter(|(_, end)| rest[*end..].trim().is_empty())
        {
            // `:::name{attrs}`
            let _ = end;
            attrs = Some(shift_attrs(found, rest_start));
        } else {
            let lead = rest.len() - rest.trim_start().len();
            let start = rest_start + lead;
            let end = rest_start + rest.trim_end().len();
            if start < end {
                let title = &self.text[start..end];
                match attrs::split_trailing(title) {
                    Some((found, text_end)) => {
                        attrs = Some(shift_attrs(found, start));
                        title_span = Some(Span(start, start + text_end));
                    }
                    None => {
                        match attrs::parse_braced(title, 0).filter(|(_, e)| *e == title.len()) {
                            Some((found, _)) => attrs = Some(shift_attrs(found, start)),
                            None => title_span = Some(Span(start, end)),
                        }
                    }
                }
            }
        }
        let title = title_span.map(|span| Line {
            span,
            content: inline::line(self.text, span),
        });
        let (last_start, last_end) = self.line_around(span.1.saturating_sub(1).max(span.0));
        let last = self.parsed[last_start..last_end].trim_start_matches([' ', '\t', '>']);
        let colons = last.bytes().take_while(|&b| b == b':').count();
        let closed = last_start > span.0 && colons >= fence && last[colons..].trim().is_empty();
        BlockKind::Directive {
            name,
            fence,
            title,
            attrs,
            closed,
            children: self.blocks(node, chain),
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
fn trim_leading_space(content: &mut Vec<crate::ast::Inline>) -> usize {
    let Some(crate::ast::Inline {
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

fn shift_attrs(mut attrs: crate::ast::Attrs, by: usize) -> crate::ast::Attrs {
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
