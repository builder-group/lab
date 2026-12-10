//! `serialize`: writes the editor's tree back to Markdown so that only what the person changed changes.
//!
//! - A kept node's bytes are copied. When it moved into another container, only its line prefixes change.
//! - The bytes between two nodes that stood next to each other before are copied too: blank lines, link
//!   reference definitions, the spaces before `{attrs}`, a line's prefix after a soft break.
//! - A written node is written in Kioku's form, keeping its origin's formatting where it still fits: its list
//!   marker and indent, a heading's `#`s, a fence's length, its syntax around unchanged children.
//!
//! The serializer reads the original page itself, so the editor only sends spans; it checks every kept span
//! against it, refuses a tree that names one origin at two depths, and checks that its answer's places are what the
//! output reads as (`places.rs`).

mod edges;
mod escape;
mod index;
mod inline;
mod places;

use serde::{Deserialize, Serialize};

use crate::ast::{Attr, Attrs, Block, BlockKind, Document, ListKind, Span};
use crate::edit::{
    EditAttrs, EditBlock, EditDocument, EditFrontmatter, EditInline, EditInlineKind, EditKind,
    EditNode, EditRow,
};
use crate::error::{NodeKind, SaveError, SerializeError, Unwritable};
use crate::guard::check_parsed;
use crate::layout::{self, Chain, Seg};
use crate::parse::parse;

use index::{BlockInfo, Carried, Index};

/// What [`serialize`] wrote
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Output {
    /// The new page
    pub text: String,
    /// The frontmatter's span in `text`, when it has one
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frontmatter: Option<Span>,
    /// Each block's span in `text`, in the shape of the edit tree, so the editor can keep its references. They
    /// equal what [`parse`](crate::parse) reads from `text`.
    pub blocks: Vec<Placed>,
    /// Ranges of the original replaced by ranges of `text`, in order. Every byte outside them is the same byte in
    /// the same order. [`check`](crate::check) takes them.
    pub changes: Vec<Change>,
}

/// A block's span in the output, and its child blocks' (a table's rows', and a written row's cells')
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Placed {
    /// The block's span in [`Output::text`]
    pub span: Span,
    /// Its child blocks', in the shape of the edit tree
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<Placed>,
}

/// A range of the original page replaced by a range of the output
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Change {
    /// The bytes of the original that were replaced
    pub original: Span,
    /// The bytes of the output that replace them
    pub output: Span,
}

type Result<T> = std::result::Result<T, SerializeError>;

/// Writes `edit` over `original`, the page as the editor read it, and runs the write guard on the result. Untouched
/// nodes and the bytes around them are copied; changed nodes are written in Kioku's form. Nothing is returned that
/// would change a block nobody changed.
///
/// ```
/// use kioku_markdown::{parse, serialize, EditDocument};
///
/// let original = "# Plans\n\n- Tent\n- Stove\n";
/// let mut edit = EditDocument::untouched(&parse(original));
/// // The person added a to-do after the list
/// edit.blocks.push(serde_json::from_str(
///     r#"{"type": "item", "list": "bullet", "task": false,
///         "children": [{"type": "paragraph", "content": [{"type": "text", "text": "Matches"}]}]}"#,
/// )?);
/// let output = serialize(&edit, original)?;
/// assert_eq!(output.text, "# Plans\n\n- Tent\n- Stove\n- [ ] Matches\n");
/// # Ok::<(), Box<dyn std::error::Error>>(())
/// ```
///
/// # Errors
///
/// [`SaveError::Serialize`] when a kept span isn't a node of `original`, a block names the same origin as a block it
/// is in, a node can't be written so that it reads back as itself, or the output doesn't read as the places the
/// answer gives, and [`SaveError::Refused`] when the write guard refuses the output. The last two are bugs of the
/// writer, refused so that nothing the editor keeps from the answer is wrong.
pub fn serialize(edit: &EditDocument, original: &str) -> std::result::Result<Output, SaveError> {
    let document = parse(original);
    let output = write(edit, original, &document)?;
    let after = parse(&output.text);
    check_parsed(original, &document, &output.text, &after, &output.changes)?;
    places::check_places(&output, &after)?;
    Ok(output)
}

/// [`serialize`] without the write guard and without checking its answer's places against the output, for a caller
/// that checks the output another way or wants to see what a refused write would have been. Run
/// [`check`](crate::check) before saving what it returns.
///
/// # Errors
///
/// A [`SerializeError`] when a kept span isn't a node of `original`, a block names the same origin as a block it is
/// in, or a node can't be written so that it reads back as itself.
pub fn serialize_unchecked(edit: &EditDocument, original: &str) -> Result<Output> {
    write(edit, original, &parse(original))
}

/// One line of inline content in Kioku's form, as a container's title is written without its opening colons and
/// name, which [`parse_inline`](crate::parse_inline) reads back as the same nodes: a page's `title:` holds one, the
/// workspace format's "Titles". Text that would start a block there, such as `1. Intro`, is text when read so, and
/// isn't escaped.
///
/// ```
/// use kioku_markdown::{parse_inline, serialize_inline, EditInline};
///
/// let content: Vec<EditInline> = serde_json::from_str(
///     r#"[{"type": "text", "text": "Notes *for* "}, {"type": "date", "start": "2026-12-03", "end": null}]"#,
/// )?;
/// let line = serialize_inline(&content)?;
/// assert_eq!(line, "Notes \\*for\\* @2026-12-03");
/// assert_eq!(parse_inline(&line).len(), 2);
/// # Ok::<(), Box<dyn std::error::Error>>(())
/// ```
///
/// # Errors
///
/// A [`SerializeError`] when the content holds a kept span, which a line written on its own has nothing to copy
/// from, or a node that can't be written so that it reads back as itself.
pub fn serialize_inline(content: &[EditInline]) -> Result<String> {
    let document = parse("");
    let mut writer = Writer {
        ix: Index::new("", &document),
        out: String::new(),
        runs: Vec::new(),
        last_in_container: false,
        item_start: false,
        item_head: 0,
        written: Vec::new(),
        pending: Lead::default(),
        colons: None,
        containers: 0,
    };
    let ctx = BlockCtx {
        own: Chain::default(),
        from: None,
        parent: Chain::default(),
        from_parent: None,
    };
    writer.line(
        content,
        &Lead::default(),
        Carried::default(),
        None,
        "",
        &ctx,
        false,
    )?;
    Ok(writer.out)
}

fn write(edit: &EditDocument, original: &str, document: &Document) -> Result<Output> {
    places::check_origins(&edit.blocks)?;
    let mut writer = Writer {
        ix: Index::new(original, document),
        out: String::with_capacity(original.len() + 64),
        runs: Vec::new(),
        last_in_container: false,
        item_start: false,
        item_head: 0,
        written: Vec::new(),
        pending: Lead::default(),
        colons: None,
        containers: 0,
    };
    let (frontmatter, blocks) = writer.document(edit)?;
    let runs = cut(&writer.runs, &writer.written);
    let changes = changes(&runs, original.len(), writer.out.len());
    Ok(Output {
        text: writer.out,
        frontmatter,
        blocks,
        changes,
    })
}

/// Bytes copied from the original: `(start, end, at)`, `at` in the output
type Run = (usize, usize, usize);

pub(crate) struct Writer<'d> {
    ix: Index<'d>,
    out: String,
    runs: Vec<Run>,
    /// Whether the block being written is the last in its container, where it may stay unclosed
    last_in_container: bool,
    /// Whether it's a list item's first block, on the marker's line
    item_start: bool,
    /// Where the list item being written starts in the output, to tell whether its first block is on its marker's line
    item_head: usize,
    /// Where written blocks without children landed in the output. They count as changed even where their
    /// bytes were copied, so the write guard doesn't hold them to their old text.
    written: Vec<Span>,
    /// A list item's or quote's attributes and anchor, for the end of the lead text its first block writes
    pending: Lead,
    /// The colons of the container about to be written, as its parent worked them out
    colons: Option<usize>,
    /// How many containers the block being written is in: a new code block or equation in one is always closed, so
    /// no line of it closes a container around it
    containers: usize,
}

/// Attributes and an anchor that end a lead text
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Lead {
    pub attrs: Option<EditAttrs>,
    pub anchor: Option<String>,
}

impl Lead {
    fn is_empty(&self) -> bool {
        self.attrs.is_none() && self.anchor.is_none()
    }

    /// Whether a kept block's lead text already ends with these, as `carried` says it does
    fn matches(&self, carried: Carried) -> bool {
        let attrs = match (&self.attrs, carried.attrs) {
            (None, None) => true,
            (Some(a), Some(c)) => a.span == Some(c.span) && a.entries == c.entries,
            _ => false,
        };
        attrs && self.anchor.as_deref() == carried.anchor.map(|a| a.id.as_str())
    }

    /// An outer holder's lead and an inner one's: the outer's, since both can't stand at the end of one lead text
    fn outer(self, inner: Lead) -> Result<Lead> {
        match (self.is_empty(), inner.is_empty()) {
            (_, true) => Ok(self),
            (true, false) => Ok(inner),
            (false, false) => Err(Unwritable::LeadOnHolderAndChild.into()),
        }
    }
}

/// Where a block's children are written
struct Container<'d> {
    /// The prefix of the children's lines after the first
    chain: Chain,
    kind: Holder,
    /// The lead the container's head gives its first child
    first_lead: usize,
    /// The block the children were read in, which decides which of them are new there
    origin: Option<&'d Block>,
    /// A container's identity, for its columns' colons
    name: Option<&'d str>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Holder {
    Root,
    Item,
    Quote,
    Container,
}

/// The block written before, for the gap after it
#[derive(Clone, Copy)]
struct Prev {
    origin: Option<Span>,
    item: Option<ItemStyle>,
    paragraph: bool,
    first: bool,
    lead: usize,
    /// The lead the block after it in the original keeps its own relative to: the lead it had there, `0` on a
    /// list item's marker line, where a lead is the marker's width, not an indent
    orig_lead: usize,
    /// Whether it's on its list item's marker line now
    on_marker: bool,
    /// Whether it's the frontmatter, after which the body starts on the next line
    frontmatter: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ItemStyle {
    kind: ListKind,
    /// `-`, `*` or `+`, or `.` or `)` after a number
    delimiter: char,
    number: u64,
    tight: bool,
}

impl<'d> Writer<'d> {
    fn text(&self) -> &'d str {
        self.ix.text
    }

    fn nl(&self) -> &'static str {
        self.ix.nl
    }

    fn push(&mut self, s: &str) {
        self.out.push_str(s);
    }

    fn copy(&mut self, from: usize, to: usize) {
        if from >= to {
            return;
        }
        let at = self.out.len();
        self.out.push_str(&self.ix.text[from..to]);
        if let Some(last) = self.runs.last_mut() {
            if last.1 == from && last.2 + (last.1 - last.0) == at {
                last.1 = to;
                return;
            }
        }
        self.runs.push((from, to, at));
    }

    /// Copies original bytes whose lines after the first carry `from`, writing `to` instead. Returns where each
    /// line's content landed: `(original, output)` offsets.
    fn copy_moved(&mut self, span: Span, from: &Chain, to: &Chain) -> Vec<(usize, usize)> {
        if from == to || !layout::has_ending(&self.ix.text[span.start..span.end]) {
            let at = self.out.len();
            self.copy(span.start, span.end);
            return vec![(span.start, at)];
        }
        let mut anchors = Vec::new();
        let text = self.ix.text;
        let mut offset = span.start;
        for (i, line) in layout::lines_inclusive(&text[span.start..span.end]).enumerate() {
            let (body, ending) = layout::split_ending(line);
            if i == 0 {
                anchors.push((offset, self.out.len()));
                self.copy(offset, offset + line.len());
            } else {
                let stripped = layout::strip(body, from, false);
                let rest = &body[stripped.pos..];
                if rest.trim().is_empty() && stripped.extra == 0 && !ending.is_empty() {
                    let blank = to.render_blank();
                    self.out.push_str(&blank);
                } else {
                    let prefix = to.render();
                    self.out.push_str(&prefix);
                    self.out.extend(std::iter::repeat_n(' ', stripped.extra));
                }
                anchors.push((offset + stripped.pos, self.out.len()));
                let content = offset + stripped.pos;
                self.copy(content, offset + line.len());
            }
            offset += line.len();
        }
        anchors
    }

    fn unknown(node: NodeKind, span: Span) -> SerializeError {
        SerializeError::UnknownSpan { node, span }
    }

    // MARK: - The page

    fn document(&mut self, edit: &EditDocument) -> Result<(Option<Span>, Vec<Placed>)> {
        let text = self.text();
        let root = self.ix.root.clone();
        let bom = if text.starts_with('\u{feff}') { 3 } else { 0 };
        let front_origin = match &edit.frontmatter {
            Some(EditFrontmatter::Keep(keep)) => {
                if self.ix.doc.frontmatter.as_ref().map(|f| f.span) != Some(keep.span) {
                    return Err(Self::unknown(NodeKind::Frontmatter, keep.span));
                }
                Some(Some(keep.span))
            }
            Some(EditFrontmatter::Yaml { .. }) => Some(None),
            None => None,
        };
        let first_origin = match front_origin {
            Some(origin) => origin,
            None => match edit.blocks.first() {
                Some(block) => self.origin(block)?.map(|(span, _)| span),
                None => None,
            },
        };
        // Empty paragraphs write nothing, so a page of only those, as an editor's empty page is, is empty
        let has_pieces = edit.frontmatter.is_some() || !edit.blocks.iter().all(is_empty_paragraph);
        if !has_pieces {
            if root.is_empty() {
                self.copy(0, text.len());
            } else {
                self.copy(0, bom);
            }
            let at = self.out.len();
            let placed = edit
                .blocks
                .iter()
                .map(|_| Placed {
                    span: Span::new(at, at),
                    children: Vec::new(),
                })
                .collect();
            return Ok((None, placed));
        }
        let mut first_lead = 0;
        match (first_origin, root.first()) {
            (Some(origin), Some(&first)) if origin == first => {
                self.copy(0, first.start);
                if let Some(info) = self.ix.block(first) {
                    first_lead = info.lead;
                }
            }
            _ => {
                self.copy(0, bom);
                if edit.frontmatter.is_none() && starts_with_anchor_line(&edit.blocks, &self.ix) {
                    let nl = self.nl();
                    self.push(nl);
                }
            }
        }
        let mut frontmatter = None;
        let mut prev = None;
        if let Some(edit_front) = &edit.frontmatter {
            let start = self.out.len();
            match edit_front {
                EditFrontmatter::Keep(keep) => self.copy(keep.span.start, keep.span.end),
                EditFrontmatter::Yaml { yaml } => {
                    let nl = self.nl();
                    self.push("---");
                    self.push(nl);
                    self.push(yaml);
                    if !yaml.is_empty() && !yaml.ends_with('\n') {
                        self.push(nl);
                    }
                    self.push("---");
                }
            }
            frontmatter = Some(Span::new(start, self.out.len()));
            prev = Some(Prev {
                origin: front_origin.flatten(),
                item: None,
                paragraph: false,
                first: true,
                lead: 0,
                orig_lead: 0,
                on_marker: false,
                frontmatter: true,
            });
        }
        let container = Container {
            chain: Chain::default(),
            kind: Holder::Root,
            first_lead,
            origin: None,
            name: None,
        };
        let (blocks, last) = self.children(&edit.blocks, &container, prev)?;
        let last_origin = last.and_then(|p| p.origin);
        match (last_origin, root.last()) {
            (Some(origin), Some(&end)) if origin == end => self.copy(end.end, text.len()),
            _ => {
                if text.is_empty() || text.ends_with('\n') {
                    let nl = self.nl();
                    self.push(nl);
                }
            }
        }
        Ok((frontmatter, blocks))
    }

    /// The origin of a block: a kept block's span, or a written block's `span`, with what the index knows of it
    fn origin(&self, block: &EditBlock) -> Result<Option<(Span, BlockInfo<'d>)>> {
        let span = match block {
            EditBlock::Keep(keep) => keep.span,
            EditBlock::Node(node) => match node.span {
                Some(span) => span,
                None => return Ok(None),
            },
        };
        match self.ix.block(span) {
            Some(info) if info.block.is_some() => Ok(Some((span, info.clone()))),
            _ => Err(Self::unknown(NodeKind::Block, span)),
        }
    }

    // MARK: - Sequences of blocks

    /// Writes a container's children, the first right where the caller left off. Returns their places and the
    /// last one written.
    fn children(
        &mut self,
        edits: &[EditBlock],
        container: &Container,
        mut prev: Option<Prev>,
    ) -> Result<(Vec<Placed>, Option<Prev>)> {
        let mut placed = Vec::with_capacity(edits.len());
        let mut first = prev.is_none();
        let counts = self.counts(edits, container.origin, container.name)?;
        // The holder's lead goes to the first block written
        let mut pending = std::mem::take(&mut self.pending);
        for (i, edit) in edits.iter().enumerate() {
            if is_empty_paragraph(edit) && !(first && !pending.is_empty()) {
                let at = self.out.len();
                placed.push(Placed {
                    span: Span::new(at, at),
                    children: Vec::new(),
                });
                continue;
            }
            let origin = self.origin(edit)?;
            let style = self.item_style(edit, origin.as_ref(), prev.as_ref(), edits.get(i + 1))?;
            let lead = match &prev {
                None => container.first_lead,
                Some(prev) => self.gap(prev, edit, origin.as_ref(), style, container),
            };
            self.last_in_container = edits[i + 1..].iter().all(is_empty_paragraph);
            self.item_start = container.kind == Holder::Item && prev.is_none();
            self.colons = counts[i];
            let on_marker = self.item_start && !layout::has_ending(&self.out[self.item_head..]);
            let holder = std::mem::take(&mut pending);
            let place = self.block(edit, origin.as_ref(), &container.chain, lead, style, holder)?;
            placed.push(place);
            prev =
                Some(Prev {
                    origin: origin.as_ref().map(|(span, _)| *span),
                    item: style,
                    paragraph: is_paragraph(edit, &self.ix),
                    first,
                    lead,
                    orig_lead: origin.as_ref().map_or(lead, |(_, info)| {
                        if info.on_marker {
                            0
                        } else {
                            info.lead
                        }
                    }),
                    on_marker,
                    frontmatter: false,
                });
            first = false;
        }
        if !pending.is_empty() {
            return Err(Unwritable::LeadWithoutParagraph.into());
        }
        Ok((placed, prev))
    }

    /// The colons each of a container's children is written with, by section 9.4 of the spec: a container gets
    /// three, or one more than the most of any container in it outside a quote or callout and of any line in it of
    /// colons alone, which would close it. A container read before keeps its count, unless something that wasn't
    /// inside it before, or that changed or had to grow, needs as many or more. A new column of a row of columns gets
    /// the most colons of the columns beside it, or more when it needs more.
    fn counts(
        &self,
        edits: &[EditBlock],
        parent: Option<&'d Block>,
        parent_name: Option<&str>,
    ) -> Result<Vec<Option<usize>>> {
        let parent_id = parent.and_then(|p| self.ix.block(p.span)).map(|i| i.id);
        let mut counts = Vec::with_capacity(edits.len());
        // Whether each count is the one the page had, for a container that was in this parent before
        let mut kept = Vec::with_capacity(edits.len());
        for edit in edits {
            match edit {
                EditBlock::Keep(keep) => {
                    let info = self
                        .ix
                        .block(keep.span)
                        .ok_or_else(|| Self::unknown(NodeKind::Block, keep.span))?;
                    counts.push(info.colons);
                    kept.push(Some(info.parent) == parent_id);
                }
                EditBlock::Node(node) => match &node.kind {
                    EditKind::Container { children, .. } => {
                        let origin = node
                            .span
                            .and_then(|s| self.ix.block(s))
                            .and_then(|i| i.block.map(|b| (b, i.parent, i.colons)))
                            .filter(|(b, ..)| matches!(b.kind, BlockKind::Container { .. }));
                        let own = self.own_count(
                            node,
                            children,
                            origin.map(|o| (o.0, o.2.unwrap_or(3))),
                        )?;
                        let was_here = origin.is_some_and(|o| Some(o.1) == parent_id);
                        kept.push(was_here && origin.and_then(|o| o.2) == Some(own));
                        counts.push(Some(own));
                    }
                    _ => {
                        counts.push(None);
                        kept.push(false);
                    }
                },
            }
        }
        if parent_name == Some("columns") {
            let column = |edit: &EditBlock| match edit {
                EditBlock::Node(node) => {
                    matches!(&node.kind, EditKind::Container { name, .. } if name == "column")
                }
                EditBlock::Keep(_) => false,
            };
            let widest = counts.iter().flatten().copied().max();
            for (i, edit) in edits.iter().enumerate() {
                if column(edit) && !kept[i] {
                    counts[i] = counts[i].max(widest);
                }
            }
        }
        Ok(counts)
    }

    /// A written container's own colons, from what is inside it, see `counts`
    fn own_count(
        &self,
        node: &EditNode,
        children: &[EditBlock],
        origin: Option<(&'d Block, usize)>,
    ) -> Result<usize> {
        let name = match &node.kind {
            EditKind::Container { name, .. } => Some(name.as_str()),
            _ => None,
        };
        let inner = self.counts(children, origin.map(|o| o.0), name)?;
        let parent_id = origin.and_then(|o| self.ix.block(o.0.span)).map(|i| i.id);
        let mut most = None;
        // What needs as many colons as it has and wasn't inside it like this before
        let mut growing = None;
        for (child, count) in children.iter().zip(&inner) {
            let need = match count {
                Some(count) => *count,
                None => self.floor(child)?,
            };
            if need == 0 {
                continue;
            }
            most = most.max(Some(need));
            let before = match child {
                EditBlock::Keep(keep) => self.ix.block(keep.span),
                EditBlock::Node(n) => n.span.and_then(|s| self.ix.block(s)),
            }
            .filter(|i| Some(i.parent) == parent_id);
            let unchanged = match (child, before) {
                (_, None) => false,
                (EditBlock::Keep(_), Some(_)) => true,
                (EditBlock::Node(_), Some(info)) => match count {
                    Some(count) => info.colons == Some(*count),
                    None => info.block.is_some_and(|b| need <= self.read_floor(b)),
                },
            };
            if !unchanged {
                growing = growing.max(Some(need));
            }
        }
        let Some((_, read)) = origin else {
            return Ok(most.map_or(3, |m| m + 1).max(3));
        };
        Ok(match growing {
            Some(count) if count >= read => count + 1,
            _ => read,
        })
    }

    /// The most colons of a line inside a block, as it's written, that could close a container around it: a line of
    /// colons alone, or a container's closing line, outside a quote or callout. 0 when it has none.
    fn floor(&self, edit: &EditBlock) -> Result<usize> {
        let node = match edit {
            EditBlock::Keep(keep) => {
                return Ok(match self.ix.block(keep.span).and_then(|i| i.block) {
                    Some(block) => self.read_floor(block),
                    None => colon_floor(keep.span.of(self.text())),
                })
            }
            EditBlock::Node(node) => node,
        };
        Ok(match &node.kind {
            EditKind::Item { children, .. } | EditKind::Container { children, .. } => {
                let origin = node
                    .span
                    .and_then(|s| self.ix.block(s))
                    .and_then(|i| i.block);
                let name = match &node.kind {
                    EditKind::Container { name, .. } => Some(name.as_str()),
                    _ => None,
                };
                let inner = self.counts(children, origin, name)?;
                let mut most = 0;
                for (child, count) in children.iter().zip(&inner) {
                    most = most.max(match count {
                        Some(count) => *count,
                        None => self.floor(child)?,
                    });
                }
                most
            }
            EditKind::Paragraph { content, .. } | EditKind::Heading { content, .. } => {
                self.inline_floor(content)
            }
            EditKind::Code { text, .. }
            | EditKind::FencedBlock { text, .. }
            | EditKind::Math { text, .. }
            | EditKind::Html { text }
            | EditKind::Comment { text }
            | EditKind::Footnote { text }
            | EditKind::Definition { text }
            | EditKind::AnchorLine { text } => colon_floor(text),
            EditKind::Quote { .. }
            | EditKind::Callout { .. }
            | EditKind::Table { .. }
            | EditKind::Rule => 0,
        })
    }

    /// `floor` of inline content: what it keeps of the page, and the nodes written as they are, such as HTML or a
    /// code span over lines, whose lines can be colons alone. Text is escaped where it would be.
    fn inline_floor(&self, content: &[EditInline]) -> usize {
        content
            .iter()
            .map(|inline| match inline {
                EditInline::Keep(keep) => colon_floor(keep.span.of(self.text())),
                EditInline::Node(node) => match &node.kind {
                    EditInlineKind::Code { text }
                    | EditInlineKind::Math { text, .. }
                    | EditInlineKind::Html { text }
                    | EditInlineKind::Comment { text }
                    | EditInlineKind::Footnote { text } => colon_floor(text),
                    EditInlineKind::Emph { children }
                    | EditInlineKind::Strong { children }
                    | EditInlineKind::Strike { children }
                    | EditInlineKind::Underline { children }
                    | EditInlineKind::Highlight { children }
                    | EditInlineKind::Link { children, .. }
                    | EditInlineKind::Image { children, .. }
                    | EditInlineKind::Span { children, .. } => self.inline_floor(children),
                    _ => 0,
                },
            })
            .max()
            .unwrap_or(0)
    }

    /// `floor` of a block as the page had it
    fn read_floor(&self, block: &Block) -> usize {
        match &block.kind {
            BlockKind::Item { children, .. } | BlockKind::Container { children, .. } => children
                .iter()
                .map(|child| match &child.kind {
                    BlockKind::Container { fence, .. } => *fence,
                    _ => self.read_floor(child),
                })
                .max()
                .unwrap_or(0),
            BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } => content
                .iter()
                .map(|inline| colon_floor(inline.span.of(self.text())))
                .max()
                .unwrap_or(0),
            BlockKind::Code { text, .. }
            | BlockKind::FencedBlock { text, .. }
            | BlockKind::Math { text, .. }
            | BlockKind::Html { text }
            | BlockKind::Comment { text, .. }
            | BlockKind::Footnote { text, .. }
            | BlockKind::Definition { text }
            | BlockKind::AnchorLine { text, .. } => colon_floor(text),
            BlockKind::Quote { .. }
            | BlockKind::Callout { .. }
            | BlockKind::Table { .. }
            | BlockKind::Rule => 0,
        }
    }

    /// Writes the bytes between two blocks and returns the lead it gave the second
    fn gap(
        &mut self,
        prev: &Prev,
        edit: &EditBlock,
        origin: Option<&(Span, BlockInfo<'d>)>,
        style: Option<ItemStyle>,
        container: &Container,
    ) -> usize {
        if let (Some(a), Some((b, info))) = (prev.origin, origin) {
            if self.ix.adjacent(a, *b) {
                // The block keeps its lead relative to the one before it, which may have moved out of or into a
                // list indented more than Kioku's, as Notion writes children four spaces in. Indented code keeps the
                // indent it needs.
                let is_indented_code = matches!(
                    info.block.map(|b| &b.kind),
                    Some(BlockKind::Code { fenced: false, .. })
                );
                let lead = if is_indented_code {
                    info.lead
                } else {
                    let prev_lead = if prev.on_marker { 0 } else { prev.lead };
                    (info.lead + prev_lead).saturating_sub(prev.orig_lead)
                };
                let line_start = layout::line_start(self.text(), b.start);
                if lead == info.lead || line_start <= a.end {
                    self.copy_moved(Span::new(a.end, b.start), &info.chain, &container.chain);
                    // A block starting its line, as one moved in from the top level, has no prefix in the gap for
                    // copying to rewrite, so it gets the new one here
                    if line_start == b.start && line_start > a.end && info.chain != container.chain
                    {
                        let prefix = container.chain.render();
                        self.push(&prefix);
                        self.out.extend(std::iter::repeat_n(' ', info.lead));
                    }
                    return info.lead;
                }
                self.copy_moved(Span::new(a.end, line_start), &info.chain, &container.chain);
                let prefix = container.chain.render();
                self.push(&prefix);
                self.out.extend(std::iter::repeat_n(' ', lead));
                return lead;
            }
        }
        let blank = match (prev.item, style) {
            (Some(a), Some(b)) => !(same_list(a, b) && a.tight),
            // The body starts on the line after the frontmatter, but an anchor line is one only after a blank line
            _ if prev.frontmatter => match edit {
                EditBlock::Node(node) => matches!(node.kind, EditKind::AnchorLine { .. }),
                EditBlock::Keep(_) => matches!(
                    origin.and_then(|(_, info)| info.block).map(|b| &b.kind),
                    Some(BlockKind::AnchorLine { .. })
                ),
            },
            (None, Some(b)) => {
                let interrupts = b.kind == ListKind::Bullet || b.number == 1;
                !(container.kind == Holder::Item && prev.first && prev.paragraph && interrupts)
            }
            _ => true,
        };
        let lead = match (prev.item, style) {
            (Some(a), Some(b)) if same_list(a, b) => prev.lead,
            _ => match origin {
                // Indented code needs its indent
                Some((_, info))
                    if matches!(
                        info.block.map(|b| &b.kind),
                        Some(BlockKind::Code { fenced: false, .. })
                    ) && matches!(edit, EditBlock::Keep(_)) =>
                {
                    info.lead
                }
                _ => 0,
            },
        };
        let nl = self.nl();
        self.push(nl);
        if blank {
            let line = container.chain.render_blank();
            self.push(&line);
            self.push(nl);
        }
        let prefix = container.chain.render();
        self.push(&prefix);
        self.out.extend(std::iter::repeat_n(' ', lead));
        lead
    }

    /// How a list item is written: its marker, number and spacing, matching the items around it
    fn item_style(
        &self,
        edit: &EditBlock,
        origin: Option<&(Span, BlockInfo<'d>)>,
        prev: Option<&Prev>,
        next: Option<&EditBlock>,
    ) -> Result<Option<ItemStyle>> {
        let original = |info: &BlockInfo<'d>| match info.block.map(|b| &b.kind) {
            Some(BlockKind::Item { list, number, .. }) => Some(ItemStyle {
                kind: list.kind,
                delimiter: list.delimiter,
                number: number.unwrap_or(1),
                tight: list.tight,
            }),
            _ => None,
        };
        let EditBlock::Node(node) = edit else {
            return Ok(origin.and_then(|(_, info)| original(info)));
        };
        let EditKind::Item { list, number, .. } = &node.kind else {
            return Ok(None);
        };
        let same_kind = |style: Option<ItemStyle>| style.filter(|s| s.kind == *list);
        let from_origin = same_kind(origin.and_then(|(_, info)| original(info)));
        let from_prev = same_kind(prev.and_then(|p| p.item));
        let from_next = match next {
            Some(next) => same_kind(
                self.origin(next)
                    .ok()
                    .flatten()
                    .and_then(|(_, info)| original(&info)),
            ),
            None => None,
        };
        let base = from_origin.or(from_prev).or(from_next);
        let number = number
            .or(from_origin.map(|s| s.number))
            .or(from_prev.map(|s| s.number + 1))
            .unwrap_or(1);
        Ok(Some(ItemStyle {
            kind: *list,
            delimiter: base.map_or(
                match list {
                    ListKind::Bullet => '-',
                    ListKind::Ordered => '.',
                },
                |s| s.delimiter,
            ),
            number,
            tight: base.is_none_or(|s| s.tight),
        }))
    }

    // MARK: - Blocks

    fn block(
        &mut self,
        edit: &EditBlock,
        origin: Option<&(Span, BlockInfo<'d>)>,
        chain: &Chain,
        lead: usize,
        style: Option<ItemStyle>,
        holder: Lead,
    ) -> Result<Placed> {
        // A kept block whose lead text carries attributes or an anchor other than its holder's now is written out
        if let EditBlock::Keep(keep) = edit {
            if !holder.matches(self.ix.carried(keep.span)) {
                let (_, info) = origin.ok_or_else(|| Self::unknown(NodeKind::Block, keep.span))?;
                let block = info.block.expect("blocks have a block");
                let written = EditBlock::written(block);
                return self.block(&written, origin, chain, lead, style, holder);
            }
        }
        let holder_lead = holder;
        // A divider that becomes the page's first block is `***`: a `---` line there opens frontmatter once another
        // one follows
        let is_rule = match edit {
            EditBlock::Keep(_) => origin.is_some_and(|(_, info)| {
                matches!(info.block.map(|b| &b.kind), Some(BlockKind::Rule))
            }),
            EditBlock::Node(node) => matches!(node.kind, EditKind::Rule),
        };
        let stayed_first =
            origin.is_some() && origin.map(|(span, _)| *span) == self.ix.root.first().copied();
        let dashes =
            origin.is_none_or(|(span, _)| self.text()[span.start..span.end].starts_with('-'));
        if is_rule && dashes && !stayed_first && self.out.trim_start_matches('\u{feff}').is_empty()
        {
            let start = self.out.len();
            self.push("***");
            return Ok(Placed {
                span: Span::new(start, self.out.len()),
                children: Vec::new(),
            });
        }
        let node = match edit {
            EditBlock::Keep(keep) => {
                let (_, info) = origin.ok_or_else(|| Self::unknown(NodeKind::Block, keep.span))?;
                let block = info.block.expect("blocks have a block");
                let from = info.chain.with(Seg::Space(info.lead));
                let to = chain.with(Seg::Space(lead));
                let anchors = self.copy_moved(keep.span, &from, &to);
                let map = |at: usize| map_through(&anchors, at);
                return Ok(placed_original(block, &map));
            }
            EditBlock::Node(node) => node,
        };
        let info = origin.map(|(_, info)| info);
        let same = |b: &&'d Block| same_kind(&b.kind, &node.kind);
        let block = info.and_then(|i| i.block).filter(same);
        let ctx = BlockCtx {
            own: chain.with(Seg::Space(lead)),
            from: info.map(|i| i.chain.with(Seg::Space(i.lead))),
            parent: chain.clone(),
            from_parent: info.map(|i| i.chain.clone()),
        };
        // Only a paragraph, or a list item or quote passing it on, has the lead text a holder's lead goes on
        let takes_lead = matches!(
            node.kind,
            EditKind::Paragraph { .. } | EditKind::Item { .. } | EditKind::Quote { .. }
        );
        if !takes_lead && !holder_lead.is_empty() {
            return Err(Unwritable::LeadWithoutParagraph.into());
        }
        let own_anchor = block.and_then(block_anchor);
        let start = self.out.len();
        let children = match &node.kind {
            EditKind::Paragraph {
                content,
                attrs,
                anchor,
            } => {
                let item_start = self.item_start;
                // Four columns or more into its container, as a to-do's text after its box, no line starts a block
                let indented = lead >= 4;
                let own = Lead {
                    attrs: attrs.clone(),
                    anchor: anchor.clone().or(own_anchor),
                };
                let lead = holder_lead.outer(own)?;
                self.paragraph(content, &lead, block, &ctx, item_start, indented)?;
                Vec::new()
            }
            EditKind::Heading {
                level,
                setext,
                content,
                attrs,
                anchor,
            } => {
                let lead = Lead {
                    attrs: attrs.clone(),
                    anchor: anchor.clone().or(own_anchor),
                };
                self.heading(*level, *setext, content, &lead, block, &ctx)?;
                Vec::new()
            }
            EditKind::Item {
                task,
                attrs,
                anchor,
                children,
                ..
            } => {
                let style = style.expect("items have a style");
                let own = Lead {
                    attrs: attrs.clone(),
                    anchor: anchor.clone().or(own_anchor),
                };
                self.pending = holder_lead.outer(own)?;
                self.item(*task, children, style, block, &ctx)?
            }
            EditKind::Quote {
                attrs,
                anchor,
                children,
            } => {
                let own = Lead {
                    attrs: attrs.clone(),
                    anchor: anchor.clone().or(own_anchor),
                };
                self.pending = holder_lead.outer(own)?;
                self.quote(children, block, &ctx)?
            }
            EditKind::Callout { children, .. } => self.callout(node, children, block, &ctx)?,
            EditKind::Container { children, .. } => self.directive(node, children, block, &ctx)?,
            EditKind::Code {
                info,
                attrs,
                text,
                closed,
            } => {
                let info = match attrs {
                    Some(attrs) => code_info(info, attrs)?,
                    None => info.clone(),
                };
                match block {
                    // Indented code stays indented while its text is the same
                    Some(Block {
                        span,
                        kind:
                            BlockKind::Code {
                                fenced: false,
                                text: t,
                                ..
                            },
                    }) if t == text && info.is_empty() => {
                        let from = ctx.from.clone().unwrap_or_else(|| ctx.own.clone());
                        self.copy_moved(*span, &from, &ctx.own);
                    }
                    _ => self.code(&info, text, *closed, true, block, &ctx)?,
                }
                Vec::new()
            }
            EditKind::FencedBlock {
                name,
                version,
                attrs,
                anchor,
                text,
                closed,
            } => {
                let anchor = anchor.clone().or(own_anchor);
                let info = fence_info(name, *version, attrs.as_ref(), anchor.as_deref(), block)?;
                self.code(&info, text, *closed, false, block, &ctx)?;
                Vec::new()
            }
            EditKind::Math { text, closed } => {
                self.math(text, *closed, block, &ctx)?;
                Vec::new()
            }
            EditKind::Table { align, rows } => self.table(align, rows, block, &ctx)?,
            EditKind::Rule => {
                match block {
                    Some(b) => {
                        let from = ctx.from.clone().unwrap_or_else(|| ctx.own.clone());
                        self.copy_moved(b.span, &from, &ctx.own);
                    }
                    None => {
                        // On a list item's marker line, a divider of the marker's character reads as a divider
                        // of the whole line, as `- ---` or `1. - ---` does. The marker is the last one before it.
                        let line = &self.out[layout::line_start(&self.out, self.out.len())..];
                        let marker = line.trim_end_matches([' ', '\t']).chars().next_back();
                        let dashes = !(self.item_start && marker == Some('-'));
                        self.push(if dashes { "---" } else { "***" });
                    }
                }
                Vec::new()
            }
            EditKind::Html { text }
            | EditKind::Comment { text }
            | EditKind::Footnote { text }
            | EditKind::Definition { text }
            | EditKind::AnchorLine { text } => {
                match block {
                    Some(b) if b.kind.raw_text() == Some(text.as_str()) => {
                        let from = ctx.from.clone().unwrap_or_else(|| ctx.own.clone());
                        self.copy_moved(b.span, &from, &ctx.own);
                    }
                    _ => self.lines(text.trim_end_matches(['\n', '\r']), &ctx.own),
                }
                Vec::new()
            }
        };
        let span = Span::new(start, self.out.len());
        if !matches!(
            node.kind,
            EditKind::Item { .. }
                | EditKind::Quote { .. }
                | EditKind::Callout { .. }
                | EditKind::Container { .. }
        ) {
            self.written.push(span);
        }
        Ok(Placed { span, children })
    }

    /// Writes `text`'s lines, each after the first with `chain`'s prefix
    fn lines(&mut self, text: &str, chain: &Chain) {
        let nl = self.nl();
        for (i, line) in layout::lines(text).enumerate() {
            if i > 0 {
                self.push(nl);
                let prefix = if line.is_empty() {
                    chain.render_blank()
                } else {
                    chain.render()
                };
                self.push(&prefix);
            }
            self.push(line);
        }
    }

    fn item(
        &mut self,
        task: Option<bool>,
        children: &[EditBlock],
        style: ItemStyle,
        origin: Option<&'d Block>,
        ctx: &BlockCtx,
    ) -> Result<Vec<Placed>> {
        // An item without blocks but with attributes writes them as its lead text, `- {color=red}`
        let lead_only = children.is_empty() && !self.pending.is_empty();
        let empty = [empty_paragraph()];
        let children: &[EditBlock] = if lead_only { &empty } else { children };
        let text = self.text();
        self.item_head = self.out.len();
        let marker = match style.kind {
            ListKind::Bullet => style.delimiter.to_string(),
            ListKind::Ordered => format!("{}{}", style.number, style.delimiter),
        };
        // The original head, `- [ ]  `, when the marker and checkbox still fit
        let mut head = None;
        if let Some(Block {
            span,
            kind:
                BlockKind::Item {
                    marker: orig_marker,
                    task: orig_task,
                    indent,
                    children: orig_children,
                    ..
                },
        }) = origin
        {
            let same_marker = orig_marker.of(text) == marker;
            let same_task = orig_task.is_some() == task.is_some();
            let end = orig_children.first().map_or(span.end, |c| c.span.start);
            // A head running onto the next line, `-` alone before its first block, fits only that block
            let first_same = match (children.first(), orig_children.first()) {
                (Some(EditBlock::Keep(k)), Some(f)) => k.span == f.span,
                (Some(EditBlock::Node(n)), Some(f)) => n.span == Some(f.span),
                _ => false,
            };
            let first_is_paragraph = children.first().is_none_or(|c| match c {
                EditBlock::Keep(k) => orig_children.first().is_some_and(|f| f.span == k.span),
                EditBlock::Node(n) => matches!(n.kind, EditKind::Paragraph { .. }),
            });
            if same_marker
                && same_task
                && (first_same || !layout::has_ending(&text[span.start..end]))
                && (orig_task.is_none() || first_is_paragraph || first_same)
                && (children.is_empty() == orig_children.is_empty())
            {
                head = Some((span.start, end, *indent, orig_task.clone()));
            }
        }
        // The item's blocks are indented under its marker
        let chain = ctx.own.with(Seg::Space(
            head.as_ref().map_or(marker.chars().count() + 1, |h| h.2),
        ));
        match head {
            Some((start, end, indent, orig_task)) => match (orig_task, task) {
                (Some(t), Some(checked)) if t.checked != checked => {
                    self.copy(start, t.span.start);
                    self.push(if checked { "x" } else { " " });
                    self.copy(t.span.end, end);
                }
                _ => {
                    let from = self.orig_inner(ctx, Seg::Space(indent));
                    self.copy_moved(Span::new(start, end), &from, &chain);
                }
            },
            None => {
                self.push(&marker);
                match task {
                    // Empty paragraphs write nothing, so a to-do of only those is an empty one
                    Some(checked) if children.iter().all(is_empty_paragraph) => {
                        self.push(if checked { " [x]" } else { " [ ]" })
                    }
                    // A to-do's text is a paragraph: another first block, such as code, goes on the next line, or it
                    // would read as the to-do's text
                    Some(checked)
                        if !children
                            .iter()
                            .find(|c| !is_empty_paragraph(c))
                            .is_some_and(|c| is_paragraph(c, &self.ix)) =>
                    {
                        self.push(if checked { " [x]" } else { " [ ]" });
                        let nl = self.nl();
                        self.push(nl);
                        let prefix = chain.render();
                        self.push(&prefix);
                    }
                    Some(checked) => self.push(if checked { " [x] " } else { " [ ] " }),
                    None if !children.is_empty() => self.push(" "),
                    None => {}
                }
            }
        }
        let head_start = layout::line_start(&self.out, self.out.len());
        let head_cols = layout::column(&self.out[head_start..], self.out.len() - head_start);
        let first_lead =
            head_cols.saturating_sub(layout::strip(&self.out[head_start..], &chain, true).col);
        let container = Container {
            chain,
            kind: Holder::Item,
            first_lead,
            origin,
            name: None,
        };
        let (placed, _) = self.children(children, &container, None)?;
        Ok(if lead_only { Vec::new() } else { placed })
    }

    fn quote(
        &mut self,
        children: &[EditBlock],
        origin: Option<&'d Block>,
        ctx: &BlockCtx,
    ) -> Result<Vec<Placed>> {
        let lead_only = children.is_empty() && !self.pending.is_empty();
        let empty = [empty_paragraph()];
        let children: &[EditBlock] = if lead_only { &empty } else { children };
        let chain = ctx.own.with(Seg::Quote);
        let orig_children = match origin {
            Some(Block {
                kind: BlockKind::Quote { children, .. },
                ..
            }) => Some(children.as_slice()),
            _ => None,
        };
        let first_lead = self.head(origin, orig_children, children, ctx, &chain, "> ")?;
        let container = Container {
            chain: chain.clone(),
            kind: Holder::Quote,
            first_lead,
            origin,
            name: None,
        };
        let (placed, last) = self.children(children, &container, None)?;
        self.tail(origin, orig_children, last, ctx, &chain);
        if children.is_empty() && origin.is_none() {
            self.push(">");
        }
        Ok(if lead_only { Vec::new() } else { placed })
    }

    /// A quote's head: the original bytes before its first child when that child is still first, else `canonical`.
    /// Returns the first child's lead.
    fn head(
        &mut self,
        origin: Option<&'d Block>,
        orig_children: Option<&'d [Block]>,
        children: &[EditBlock],
        ctx: &BlockCtx,
        chain: &Chain,
        canonical: &str,
    ) -> Result<usize> {
        let first = match children.first() {
            Some(first) => self.origin(first)?,
            None => None,
        };
        if let (Some(block), Some(orig), Some((span, info))) = (origin, orig_children, first) {
            if orig.first().map(|b| b.span) == Some(span) {
                let from = self.orig_inner(ctx, Seg::Quote);
                self.copy_moved(Span::new(block.span.start, span.start), &from, chain);
                return Ok(info.lead);
            }
        }
        if let (Some(block), Some([]), true) = (origin, orig_children, children.is_empty()) {
            self.copy(block.span.start, block.span.end);
            return Ok(0);
        }
        if !children.is_empty() {
            if starts_with_anchor_line(children, &self.ix) {
                let nl = self.nl();
                self.push(canonical.trim_end());
                self.push(nl);
                let prefix = chain.render();
                self.push(&prefix);
            } else {
                self.push(canonical);
            }
        }
        Ok(0)
    }

    /// The original bytes after a container's last child, such as a quote's trailing `>` line, when that child is
    /// still last
    fn tail(
        &mut self,
        origin: Option<&'d Block>,
        orig_children: Option<&'d [Block]>,
        last: Option<Prev>,
        ctx: &BlockCtx,
        chain: &Chain,
    ) {
        if let (
            Some(block),
            Some(orig),
            Some(Prev {
                origin: Some(span), ..
            }),
        ) = (origin, orig_children, last)
        {
            if orig.last().map(|b| b.span) == Some(span) && span.end < block.span.end {
                let from = self.orig_inner(ctx, Seg::Quote);
                self.copy_moved(Span::new(span.end, block.span.end), &from, chain);
            }
        }
    }

    /// The original prefix of a written container's children: its origin's own prefix, then `seg`
    fn orig_inner(&self, ctx: &BlockCtx, seg: Seg) -> Chain {
        ctx.from.as_ref().unwrap_or(&ctx.own).with(seg)
    }

    fn callout(
        &mut self,
        node: &EditNode,
        children: &[EditBlock],
        origin: Option<&'d Block>,
        ctx: &BlockCtx,
    ) -> Result<Vec<Placed>> {
        let EditKind::Callout {
            kind,
            metadata,
            fold,
            title,
            attrs,
            anchor,
            ..
        } = &node.kind
        else {
            unreachable!("a callout");
        };
        let text = self.text();
        let chain = ctx.own.with(Seg::Quote);
        let orig = match origin {
            Some(Block {
                span,
                kind:
                    BlockKind::Callout {
                        kind: k,
                        metadata: m,
                        fold: f,
                        title: t,
                        attrs: a,
                        anchor: x,
                        children: c,
                    },
            }) => Some((*span, k, m, f, t, a, c, x)),
            _ => None,
        };
        let line_end = |at: usize| layout::line_end(text, at);
        let mut canonical = format!("> [!{kind}");
        if let Some(metadata) = metadata {
            canonical.push('|');
            canonical.push_str(metadata);
        }
        canonical.push(']');
        if let Some(fold) = fold {
            canonical.push(*fold);
        }
        let layout = orig.map(|(span, k, m, f, t, a, _, x)| {
            let mut spans: Vec<Span> = t
                .as_ref()
                .map(|t| t.content.iter().map(|n| n.span).collect())
                .unwrap_or_default();
            spans.extend(a.as_ref().map(|a| a.span));
            spans.extend(x.as_ref().map(|x| x.span));
            inline::Layout {
                spans,
                start: span.start,
                end: line_end(span.start),
                start_ok: k == kind && m == metadata && f == fold,
                end_ok: true,
            }
        });
        let tail = Carried {
            attrs: orig.and_then(|o| o.5.as_ref()),
            anchor: orig.and_then(|o| o.7.as_ref()),
        };
        let lead = Lead {
            attrs: attrs.clone(),
            anchor: anchor.clone().or(tail.anchor.map(|a| a.id.clone())),
        };
        // An empty own line before blocks is written as a blank line after the first, so they aren't read as it
        let is_line_empty = title.as_ref().is_some_and(Vec::is_empty) && !children.is_empty();
        let title = title.as_deref().unwrap_or(&[]);
        let open = if title.is_empty() && lead.is_empty() {
            canonical
        } else {
            canonical + " "
        };
        // A callout's title is read as blocks, so what would start one is escaped
        self.line(title, &lead, tail, layout.as_ref(), &open, ctx, true)?;
        // The first child goes on the next line, after the original bytes between when it was first before too
        let orig_children = orig.map(|o| o.6.as_slice());
        let first = match children.first() {
            Some(first) => self.origin(first)?,
            None => None,
        };
        let mut first_lead = 0;
        let mut copied = false;
        // The bytes between are copied only while they still say whether the own line is empty
        let was_line_empty =
            matches!(orig, Some((_, _, _, _, Some(t), ..)) if t.content.is_empty());
        if let (Some((span, ..)), Some(orig), Some((first_span, info))) =
            (orig, orig_children, &first)
        {
            if orig.first().map(|b| b.span) == Some(*first_span) && was_line_empty == is_line_empty
            {
                let from = self.orig_inner(ctx, Seg::Quote);
                self.copy_moved(
                    Span::new(line_end(span.start), first_span.start),
                    &from,
                    &chain,
                );
                first_lead = info.lead;
                copied = true;
            }
        }
        if !copied && !children.is_empty() {
            let nl = self.nl();
            self.push(nl);
            if is_line_empty || starts_with_anchor_line(children, &self.ix) {
                let blank = chain.render_blank();
                self.push(&blank);
                self.push(nl);
            }
            let prefix = chain.render();
            self.push(&prefix);
        }
        let container = Container {
            chain: chain.clone(),
            kind: Holder::Quote,
            first_lead,
            origin,
            name: None,
        };
        let (placed, last) = self.children(children, &container, None)?;
        self.tail(origin, orig_children, last, ctx, &chain);
        // A callout left without blocks keeps the lines after its last one, such as a `>` line that ends it before
        // text that would otherwise continue its line
        if let (Some((span, ..)), Some(orig), true) = (orig, orig_children, children.is_empty()) {
            let from = orig.last().map_or(line_end(span.start), |b| b.span.end);
            if from < span.end {
                let inner = self.orig_inner(ctx, Seg::Quote);
                self.copy_moved(Span::new(from, span.end), &inner, &chain);
            }
        }
        Ok(placed)
    }

    fn directive(
        &mut self,
        node: &EditNode,
        children: &[EditBlock],
        origin: Option<&'d Block>,
        ctx: &BlockCtx,
    ) -> Result<Vec<Placed>> {
        let EditKind::Container {
            name,
            title,
            attrs,
            anchor,
            closed,
            ..
        } = &node.kind
        else {
            unreachable!("a container");
        };
        let opening = format!(":::{name}");
        let is_identity = matches!(
            crate::syntax::colon_line(&opening),
            Some(crate::syntax::ColonLine::Open { identity: (3, end), .. }) if end == opening.len()
        );
        if !is_identity {
            return Err(Unwritable::ContainerName {
                name: name.to_string(),
            }
            .into());
        }
        let text = self.text();
        let last_in_container = self.last_in_container;
        let orig = match origin {
            Some(Block {
                span,
                kind:
                    BlockKind::Container {
                        name: n,
                        fence,
                        title: t,
                        attrs: a,
                        anchor: x,
                        closed: c,
                        children: ch,
                    },
            }) => Some((*span, n, *fence, t, a, *c, ch, x)),
            _ => None,
        };
        // The colons its parent worked out for it, see `counts`
        let fence = self.colons.take().unwrap_or(3);
        let colons = ":".repeat(fence);
        let line_end = |at: usize| layout::line_end(text, at);
        let layout = orig.map(|(span, n, f, t, a, _, _, x)| {
            let mut spans: Vec<Span> = t
                .as_ref()
                .map(|t| t.content.iter().map(|n| n.span).collect())
                .unwrap_or_default();
            spans.extend(a.as_ref().map(|a| a.span));
            spans.extend(x.as_ref().map(|x| x.span));
            inline::Layout {
                spans,
                start: span.start,
                end: line_end(span.start),
                start_ok: n == name && f == fence,
                end_ok: true,
            }
        });
        let tail = Carried {
            attrs: orig.and_then(|o| o.4.as_ref()),
            anchor: orig.and_then(|o| o.7.as_ref()),
        };
        let lead = Lead {
            attrs: attrs.clone(),
            anchor: anchor.clone().or(tail.anchor.map(|a| a.id.clone())),
        };
        let title = title.as_deref().unwrap_or(&[]);
        let open = if title.is_empty() && lead.is_empty() {
            format!("{colons}{name}")
        } else {
            format!("{colons}{name} ")
        };
        self.line(title, &lead, tail, layout.as_ref(), &open, ctx, false)?;
        // A container adds no prefix: its blocks' lines carry its parent's
        let chain = ctx.parent.clone();
        let orig_children = orig.map(|o| o.6.as_slice());
        let first = match children.first() {
            Some(first) => self.origin(first)?,
            None => None,
        };
        let mut first_lead = 0;
        let mut copied = false;
        if let (Some((span, ..)), Some(orig_c), Some((first_span, info))) =
            (orig, orig_children, &first)
        {
            if orig_c.first().map(|b| b.span) == Some(*first_span) {
                let from = ctx.from_parent.clone().unwrap_or_else(|| chain.clone());
                self.copy_moved(
                    Span::new(line_end(span.start), first_span.start),
                    &from,
                    &chain,
                );
                first_lead = info.lead;
                copied = true;
            }
        }
        let nl = self.nl();
        // Empty paragraphs write nothing, so a container of only those is empty: its closing line follows at once
        let first_written = children.iter().find(|c| !is_empty_paragraph(c));
        if let (false, Some(first_written)) = (copied, first_written) {
            self.push(nl);
            // A blank line between a container's line and Markdown next to it, none between two container lines
            if !self.is_container(first_written) {
                let blank = chain.render_blank();
                self.push(&blank);
                self.push(nl);
            }
            let prefix = chain.render();
            self.push(&prefix);
        }
        let container = Container {
            chain: chain.clone(),
            kind: Holder::Container,
            first_lead,
            origin,
            name: Some(name.as_str()),
        };
        self.containers += 1;
        let written = self.children(children, &container, None);
        self.containers -= 1;
        let (placed, last) = written?;
        // The closing line and the separator before it, as written while its count is the same: a holder's own
        // lines stay when only its blocks changed. A container that was empty gets the canonical one.
        let last_origin = last.and_then(|p| p.origin);
        let orig_close = orig.and_then(|(span, _, f, _, _, c, ch, _)| {
            let from = match ch.last() {
                Some(b) => b.span.end,
                None => line_end(span.start),
            };
            let last_same = match ch.last() {
                Some(b) => last_origin == Some(b.span) || first_written.is_some(),
                None => first_written.is_none(),
            };
            (c && f == fence && last_same && from < span.end).then(|| Span::new(from, span.end))
        });
        if let Some(close) = orig_close {
            let from = ctx.from_parent.clone().unwrap_or_else(|| chain.clone());
            self.copy_moved(close, &from, &chain);
        } else if *closed || !last_in_container {
            self.push(nl);
            let last_written = children.iter().rev().find(|c| !is_empty_paragraph(c));
            if last_written.is_some_and(|c| !self.is_container(c)) {
                let blank = chain.render_blank();
                self.push(&blank);
                self.push(nl);
            }
            let prefix = chain.render();
            self.push(&prefix);
            self.push(&colons);
        }
        Ok(placed)
    }

    /// Whether a block is a container, whose line needs no blank line next to another container's
    fn is_container(&self, edit: &EditBlock) -> bool {
        match edit {
            EditBlock::Keep(keep) => self
                .ix
                .block(keep.span)
                .and_then(|i| i.block)
                .is_some_and(|b| matches!(b.kind, BlockKind::Container { .. })),
            EditBlock::Node(node) => matches!(node.kind, EditKind::Container { .. }),
        }
    }

    /// A fenced code block, or a fenced block when `is_code` is false
    fn code(
        &mut self,
        info: &str,
        text: &str,
        closed: bool,
        is_code: bool,
        origin: Option<&'d Block>,
        ctx: &BlockCtx,
    ) -> Result<()> {
        if layout::has_ending(info) {
            return Err(Unwritable::CodeInfoLineEnding.into());
        }
        let original = self.text();
        // A fence longer than any run of its character that starts a line inside
        // A backtick fence whose first word has a block's form would read as that block, so code takes tildes
        let first_word = info.split_whitespace().next().unwrap_or("");
        let is_block = !matches!(
            crate::syntax::fence_word(first_word),
            crate::syntax::FenceWord::Code
        );
        let fence_char = if info.contains('`') || (is_block && is_code) {
            '~'
        } else {
            '`'
        };
        let length = fence_needed(text, fence_char);
        let orig = match origin {
            Some(Block {
                span,
                kind:
                    BlockKind::Code {
                        info: i,
                        fenced: true,
                        closed: c,
                        source,
                        text: t,
                        ..
                    }
                    | BlockKind::FencedBlock {
                        info: i,
                        closed: c,
                        source,
                        text: t,
                        ..
                    },
            }) => Some((*span, i, *c, *source, t)),
            _ => None,
        };
        let own = ctx.own.clone();
        if let Some((span, i, c, source, t)) = orig {
            let open = &original[span.start..source.start];
            let open_char = open.chars().next().unwrap_or('`');
            let open_len = open.chars().take_while(|&ch| ch == open_char).count();
            let needed = fence_needed(text, open_char);
            if i == info && open_len >= needed && !(open_char == '`' && info.contains('`')) {
                let from = ctx.from.clone().unwrap_or_else(|| own.clone());
                self.copy_moved(Span::new(span.start, source.start), &from, &own);
                if !open.ends_with(['\n', '\r']) {
                    // An unclosed fence on the page's last line
                    let nl = self.nl();
                    self.push(nl);
                }
                if t == text {
                    self.copy_moved_lines(source, &from, &own);
                } else {
                    self.code_lines(text, &own);
                }
                if c && closed {
                    self.copy_moved_lines(Span::new(source.end, span.end), &from, &own);
                } else if closed || !self.last_in_container {
                    let prefix = own.render();
                    self.push(&prefix);
                    self.push(&open_char.to_string().repeat(open_len));
                }
                self.trim_trailing_newline();
                return Ok(());
            }
        }
        let fence = fence_char.to_string().repeat(length);
        let nl = self.nl();
        self.push(&fence);
        self.push(info);
        self.push(nl);
        self.code_lines(text, &own);
        if closed || !self.last_in_container || self.containers > 0 {
            let prefix = own.render();
            self.push(&prefix);
            self.push(&fence);
        }
        self.trim_trailing_newline();
        Ok(())
    }

    /// Original lines that each start at a line start, such as a code block's source, with `from` stripped
    fn copy_moved_lines(&mut self, span: Span, from: &Chain, to: &Chain) {
        if span.start >= span.end {
            return;
        }
        if from == to {
            self.copy(span.start, span.end);
            return;
        }
        let text = self.ix.text;
        let mut offset = span.start;
        for line in layout::lines_inclusive(&text[span.start..span.end]) {
            let (body, _) = layout::split_ending(line);
            let stripped = layout::strip(body, from, false);
            let rest = &body[stripped.pos..];
            let prefix = if rest.trim().is_empty() && stripped.extra == 0 {
                to.render_blank()
            } else {
                to.render()
            };
            self.push(&prefix);
            self.out.extend(std::iter::repeat_n(' ', stripped.extra));
            self.copy(offset + stripped.pos, offset + line.len());
            offset += line.len();
        }
    }

    /// Code lines, each with the prefix and a line ending
    fn code_lines(&mut self, text: &str, chain: &Chain) {
        let nl = self.nl();
        for line in layout::lines_inclusive(text) {
            let (line, _) = layout::split_ending(line);
            let prefix = if line.is_empty() {
                chain.render_blank()
            } else {
                chain.render()
            };
            self.push(&prefix);
            self.push(line);
            self.push(nl);
        }
    }

    /// An unclosed block ends at its last line, without the line ending
    fn trim_trailing_newline(&mut self) {
        if self.out.ends_with('\n') {
            self.out.pop();
            if self.out.ends_with('\r') {
                self.out.pop();
            }
        } else if self.out.ends_with('\r') {
            self.out.pop();
        }
    }

    fn math(
        &mut self,
        text: &str,
        closed: bool,
        origin: Option<&'d Block>,
        ctx: &BlockCtx,
    ) -> Result<()> {
        let same_text = matches!(origin, Some(Block { kind: BlockKind::Math { text: t, .. }, .. }) if t == text);
        if !same_text && layout::lines(text).any(|l| l.trim() == "$$") {
            return Err(Unwritable::MathBlockFence.into());
        }
        if let Some(Block {
            span,
            kind:
                BlockKind::Math {
                    closed: c,
                    source,
                    text: t,
                },
        }) = origin
        {
            let to = ctx.own.clone();
            let from = ctx.from.clone().unwrap_or_else(|| to.clone());
            self.copy_moved(Span::new(span.start, source.start), &from, &to);
            if t == text {
                self.copy_moved_lines(*source, &from, &to);
            } else {
                self.code_lines(text, &to);
            }
            if *c && closed {
                self.copy_moved_lines(Span::new(source.end, span.end), &from, &to);
            } else if closed || !self.last_in_container {
                let prefix = to.render();
                self.push(&prefix);
                self.push("$$");
            }
            self.trim_trailing_newline();
            return Ok(());
        }
        let nl = self.nl();
        self.push("$$");
        self.push(nl);
        let to = ctx.own.clone();
        self.code_lines(text, &to);
        if closed || !self.last_in_container || self.containers > 0 {
            let prefix = to.render();
            self.push(&prefix);
            self.push("$$");
        }
        self.trim_trailing_newline();
        Ok(())
    }
}

/// What a block's writer needs of where it stands
pub(crate) struct BlockCtx {
    /// Its container's prefix and its own lead: the prefix of its lines after the first
    own: Chain,
    /// Its origin's `own`, if it has an origin
    from: Option<Chain>,
    /// Its container's prefix, which a container's blocks carry
    parent: Chain,
    /// Its origin's container's prefix
    from_parent: Option<Chain>,
}

/// The shortest fence of `ch` that no line of `text` would close: longer than every line that is only that
/// character after up to three spaces, and at least three
/// The most colons of a line of `text` that is colons alone, not in a quote, 0 when none is
fn colon_floor(text: &str) -> usize {
    layout::lines(text)
        .map(|line| line.trim_matches([' ', '\t']))
        .filter(|line| line.len() >= 3 && line.bytes().all(|b| b == b':'))
        .map(str::len)
        .max()
        .unwrap_or(0)
}

fn fence_needed(text: &str, ch: char) -> usize {
    let longest = layout::lines(text)
        .filter_map(|line| {
            let rest = line.trim_start_matches(' ');
            let run = rest.chars().take_while(|&c| c == ch).count();
            (line.len() - rest.len() <= 3 && run >= 3 && rest[run..].trim().is_empty())
                .then_some(run)
        })
        .max()
        .unwrap_or(0);
    (longest + 1).max(3)
}

fn empty_paragraph() -> EditBlock {
    EditBlock::Node(Box::new(EditNode {
        span: None,
        kind: EditKind::Paragraph {
            content: Vec::new(),
            attrs: None,
            anchor: None,
        },
    }))
}

fn is_empty_paragraph(edit: &EditBlock) -> bool {
    matches!(edit, EditBlock::Node(node) if matches!(&node.kind, EditKind::Paragraph { content, attrs, anchor } if content.is_empty() && attrs.is_none() && anchor.is_none()))
}

fn is_paragraph(edit: &EditBlock, ix: &Index) -> bool {
    match edit {
        EditBlock::Keep(keep) => matches!(
            ix.block(keep.span).and_then(|i| i.block).map(|b| &b.kind),
            Some(BlockKind::Paragraph { .. })
        ),
        EditBlock::Node(node) => matches!(node.kind, EditKind::Paragraph { .. }),
    }
}

/// Whether the first block written of `edits` is an anchor line, which reads as one only after a blank line in its
/// container (COMPATIBILITY, "Anchor lines")
fn starts_with_anchor_line(edits: &[EditBlock], ix: &Index) -> bool {
    match edits.iter().find(|edit| !is_empty_paragraph(edit)) {
        Some(EditBlock::Keep(keep)) => matches!(
            ix.block(keep.span).and_then(|i| i.block).map(|b| &b.kind),
            Some(BlockKind::AnchorLine { .. })
        ),
        Some(EditBlock::Node(node)) => matches!(node.kind, EditKind::AnchorLine { .. }),
        None => false,
    }
}

fn same_list(a: ItemStyle, b: ItemStyle) -> bool {
    a.kind == b.kind && a.delimiter == b.delimiter
}

/// A block's own anchor, which a written node with it as its origin keeps
fn block_anchor(block: &Block) -> Option<String> {
    match &block.kind {
        BlockKind::Paragraph { anchor, .. }
        | BlockKind::Heading { anchor, .. }
        | BlockKind::Item { anchor, .. }
        | BlockKind::Quote { anchor, .. }
        | BlockKind::Callout { anchor, .. }
        | BlockKind::Container { anchor, .. }
        | BlockKind::FencedBlock { anchor, .. } => anchor.as_ref().map(|a| a.id.clone()),
        _ => None,
    }
}

/// A fenced block's info string: its origin's when the identity, attributes and anchor are the same, else
/// `kioku-name@N {attrs} ^anchor`, with the family's current version when none is given
fn fence_info(
    name: &str,
    version: Option<u32>,
    attrs: Option<&EditAttrs>,
    anchor: Option<&str>,
    origin: Option<&Block>,
) -> Result<String> {
    if let Some(Block {
        kind:
            BlockKind::FencedBlock {
                name: n,
                version: v,
                attrs: a,
                anchor: x,
                info,
                ..
            },
        ..
    }) = origin
    {
        let same_attrs = match (attrs, a) {
            (None, None) => true,
            (Some(e), Some(a)) => e.entries == a.entries,
            _ => false,
        };
        // A fence read without a version is the current one, so it keeps its line unless something else changes
        let same_version = version.is_none() || v.is_none() || version == *v;
        if n == name && same_version && same_attrs && x.as_ref().map(|x| x.id.as_str()) == anchor {
            return Ok(info.clone());
        }
    }
    let identity = if crate::syntax::is_party_identity(name) {
        name.to_string()
    } else if name.is_empty() {
        "kioku".to_string()
    } else {
        if !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            || !name.as_bytes()[0].is_ascii_alphabetic()
        {
            return Err(Unwritable::FencedBlockName {
                name: name.to_string(),
            }
            .into());
        }
        match version {
            Some(v) => format!("kioku-{name}@{v}"),
            None => format!("kioku-{name}"),
        }
    };
    let mut info = identity;
    if let Some(attrs) = attrs.filter(|a| !a.entries.is_empty()) {
        info.push(' ');
        info.push_str(&attrs_text(&attrs.entries)?);
    }
    if let Some(anchor) = anchor {
        info.push_str(" ^");
        info.push_str(anchor);
    }
    Ok(info)
}

/// A code block's info string with `attrs` in place of the attributes it holds: as it is when they are the same, or
/// when the text after its language isn't attributes, else its language, `attrs` and its anchor, with `text` for a
/// language when it has none, since braces in first place break the language on GitHub (body spec, section 5.3)
fn code_info(info: &str, attrs: &EditAttrs) -> Result<String> {
    let trimmed = info.trim_matches([' ', '\t']);
    let word_end = trimmed.find([' ', '\t']).unwrap_or(trimmed.len());
    let (word, rest) = trimmed.split_at(word_end);
    // `^id` alone is an anchor without a language
    let is_anchor = rest.is_empty()
        && word
            .strip_prefix('^')
            .is_some_and(crate::syntax::is_anchor_id);
    let (word, before, anchor) = if is_anchor {
        ("", "", Some(word))
    } else {
        match crate::syntax::trailing_anchor(rest) {
            Some((caret, id_end, text_end)) => {
                (word, &rest[..text_end], Some(&rest[caret..id_end]))
            }
            None => (word, rest, None),
        }
    };
    let inner = before.trim_matches([' ', '\t']);
    let read = if inner.is_empty() {
        Some(Vec::new())
    } else {
        crate::attrs::parse_braced(inner, 0)
            .filter(|(_, end)| *end == inner.len())
            .map(|(found, _)| found.entries)
    };
    let Some(read) = read else {
        return Ok(info.to_string());
    };
    if read == attrs.entries {
        return Ok(info.to_string());
    }
    let mut out = if word.is_empty() && !attrs.entries.is_empty() {
        "text".to_string()
    } else {
        word.to_string()
    };
    if !attrs.entries.is_empty() {
        out.push(' ');
        out.push_str(&attrs_text(&attrs.entries)?);
    }
    if let Some(anchor) = anchor {
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(anchor);
    }
    Ok(out)
}

fn same_kind(block: &BlockKind, edit: &EditKind) -> bool {
    matches!(
        (block, edit),
        (BlockKind::Paragraph { .. }, EditKind::Paragraph { .. })
            | (BlockKind::Heading { .. }, EditKind::Heading { .. })
            | (BlockKind::Item { .. }, EditKind::Item { .. })
            | (BlockKind::Quote { .. }, EditKind::Quote { .. })
            | (BlockKind::Callout { .. }, EditKind::Callout { .. })
            | (BlockKind::Container { .. }, EditKind::Container { .. })
            | (BlockKind::Code { .. }, EditKind::Code { .. })
            | (BlockKind::FencedBlock { .. }, EditKind::FencedBlock { .. })
            | (BlockKind::Math { .. }, EditKind::Math { .. })
            | (BlockKind::Table { .. }, EditKind::Table { .. })
            | (BlockKind::Rule, EditKind::Rule)
            | (
                BlockKind::Html { .. }
                    | BlockKind::Comment { .. }
                    | BlockKind::Footnote { .. }
                    | BlockKind::Definition { .. }
                    | BlockKind::AnchorLine { .. },
                EditKind::Html { .. }
                    | EditKind::Comment { .. }
                    | EditKind::Footnote { .. }
                    | EditKind::Definition { .. }
                    | EditKind::AnchorLine { .. }
            )
    )
}

/// An original offset's place in the output, through the anchors `copy_moved` returned
fn map_through(anchors: &[(usize, usize)], at: usize) -> usize {
    let i = anchors
        .partition_point(|(orig, _)| *orig <= at)
        .saturating_sub(1);
    let (orig, out) = anchors[i];
    out + at.saturating_sub(orig)
}

/// A kept block's places, its children's mapped the same way
fn placed_original(block: &Block, map: &dyn Fn(usize) -> usize) -> Placed {
    let span = Span::new(map(block.span.start), map(block.span.end));
    let children = match &block.kind {
        BlockKind::Item { children, .. }
        | BlockKind::Quote { children, .. }
        | BlockKind::Callout { children, .. }
        | BlockKind::Container { children, .. } => {
            children.iter().map(|c| placed_original(c, map)).collect()
        }
        BlockKind::Table { rows, .. } => rows
            .iter()
            .map(|r| Placed {
                span: Span::new(map(r.span.start), map(r.span.end)),
                children: Vec::new(),
            })
            .collect(),
        _ => Vec::new(),
    };
    Placed { span, children }
}

/// The runs without the parts inside `written`, both in output order
fn cut(runs: &[Run], written: &[Span]) -> Vec<Run> {
    let mut out = Vec::with_capacity(runs.len());
    let mut w = 0;
    for &(start, end, at) in runs {
        let mut pieces = vec![(start, end, at)];
        while w < written.len() && written[w].end <= at {
            w += 1;
        }
        let mut k = w;
        while k < written.len() && written[k].start < at + (end - start) {
            let Span { start: ws, end: we } = written[k];
            let mut next = Vec::new();
            for (s, e, a) in pieces {
                let (lo, hi) = (a, a + (e - s));
                if we <= lo || ws >= hi {
                    next.push((s, e, a));
                    continue;
                }
                if ws > lo {
                    next.push((s, s + (ws - lo), a));
                }
                if we < hi {
                    next.push((s + (we - lo), e, we));
                }
            }
            pieces = next;
            k += 1;
        }
        out.extend(pieces);
    }
    out
}

/// The ranges that changed, from the runs of copied bytes: runs that keep their order in both texts are
/// unchanged, everything between them changed
fn changes(runs: &[Run], original_len: usize, output_len: usize) -> Vec<Change> {
    let mut out = Vec::new();
    let (mut o, mut p) = (0, 0);
    for &(start, end, at) in runs {
        if start < o || at < p {
            continue;
        }
        if start > o || at > p {
            out.push(Change {
                original: Span::new(o, start),
                output: Span::new(p, at),
            });
        }
        o = end;
        p = at + (end - start);
    }
    if o < original_len || p < output_len {
        out.push(Change {
            original: Span::new(o, original_len),
            output: Span::new(p, output_len),
        });
    }
    out
}

/// Attributes as a writer writes them, in the registry's order, see [`canonical_entries`](crate::canonical_entries)
pub(crate) fn attrs_text(entries: &[Attr]) -> Result<String> {
    let identifier = |s: &str| {
        s.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    };
    let sorted = crate::registry::canonical_entries(entries);
    if sorted.is_empty() {
        return Err(Unwritable::EmptyAttributes.into());
    }
    let mut parts = Vec::with_capacity(sorted.len());
    for entry in &sorted {
        parts.push(match entry {
            Attr::Pair { key, value } => {
                if !identifier(key) {
                    return Err(Unwritable::AttributeKey { key: key.clone() }.into());
                }
                if value.contains(['{', '}', '\n', '\r']) {
                    return Err(Unwritable::AttributeValue { key: key.clone() }.into());
                }
                let bare = !value.is_empty()
                    && !value.contains(|c: char| c.is_whitespace() || matches!(c, '"' | '\''));
                if bare {
                    format!("{key}={value}")
                } else {
                    let quoted = value.replace('\\', "\\\\").replace('"', "\\\"");
                    format!("{key}=\"{quoted}\"")
                }
            }
            Attr::Id { id } if identifier(id) => format!("#{id}"),
            Attr::Class { class } if identifier(class) => format!(".{class}"),
            Attr::Id { id: name } | Attr::Class { class: name } => {
                return Err(Unwritable::AttributeName { name: name.clone() }.into())
            }
        });
    }
    Ok(format!("{{{}}}", parts.join(" ")))
}

/// The attributes' bytes: the original ones when unchanged, else Kioku's
pub(crate) fn attrs_out(attrs: &EditAttrs, original: Option<&Attrs>, text: &str) -> Result<String> {
    if let (Some(span), Some(orig)) = (attrs.span, original) {
        if orig.span == span && orig.entries == attrs.entries {
            return Ok(span.of(text).to_string());
        }
    }
    attrs_text(&attrs.entries)
}

impl Writer<'_> {
    fn table(
        &mut self,
        align: &[crate::ast::Align],
        rows: &[EditRow],
        origin: Option<&Block>,
        ctx: &BlockCtx,
    ) -> Result<Vec<Placed>> {
        inline::table(self, align, rows, origin, ctx)
    }
}
