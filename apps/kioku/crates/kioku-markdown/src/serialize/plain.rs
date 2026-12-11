//! [`serialize_plainly`], for an edit tree [`serialize`] refuses: a page whose words are saved, whatever its blocks.

use std::collections::HashSet;
use std::panic::{catch_unwind, AssertUnwindSafe};

use super::anew::{held, held_mut};
use super::index::Index;
use super::{serialize, Output, Placed};
use crate::ast::{Document, Span};
use crate::edit::{
    EditBlock, EditDocument, EditInline, EditInlineKind, EditInlineNode, EditKind, EditNode,
    EditRow,
};
use crate::error::SaveError;
use crate::layout;
use crate::parse::parse;
use crate::refer::block_at;

/// Writes an edit tree [`serialize`] refuses, so that its words are in the page whatever its blocks: the block that
/// can't be written, as one the person changed may be by a bug of the writer, is written as plain text, its lines as
/// paragraphs and its code as code. It is the innermost changed block without which the rest can be written; failing
/// that all the changed blocks, then those beside them too, then the page. Every other block is written as
/// [`serialize`] writes it, behind the same write guard.
///
/// [`Output::is_plain`] says whether any was, and such a block has no place in the answer, as the text doesn't hold
/// it as a block.
///
/// # Errors
///
/// [`serialize`]'s, only where the page can't be written even as code, such as when a kept span isn't a node of it.
pub fn serialize_plainly(
    edit: &EditDocument,
    original: &str,
) -> std::result::Result<Output, SaveError> {
    let refusal = match serialize(edit, original) {
        Ok(output) => return Ok(output),
        Err(refusal) => refusal,
    };
    let document = parse(original);
    let page = Page {
        index: Index::new(original, &document),
        document: &document,
    };
    let top: Vec<usize> = (0..edit.blocks.len()).collect();
    let is_changed = |at: &usize| matches!(edit.blocks[*at], EditBlock::Node(_));
    let changed: HashSet<Path> = top
        .iter()
        .filter(|at| is_changed(at))
        .map(|&at| vec![at])
        .collect();
    let is_beside = |at: &&usize| {
        is_changed(at)
            || (**at > 0 && is_changed(&(**at - 1)))
            || (**at + 1 < top.len() && is_changed(&(**at + 1)))
    };
    let beside: HashSet<Path> = top.iter().filter(is_beside).map(|&at| vec![at]).collect();
    let every: HashSet<Path> = top.iter().map(|&at| vec![at]).collect();

    let mut each = Vec::new();
    changed_blocks(&edit.blocks, &mut Vec::new(), &mut each);
    // Innermost first
    each.sort_by_key(|path| std::cmp::Reverse(path.len()));
    let attempts = each
        .into_iter()
        .take(MOST_TRIED)
        .map(|path| HashSet::from([path]))
        .chain([changed, beside, every.clone()]);
    for paths in attempts {
        if let Some(output) = page.attempt(edit, &paths, false) {
            return Ok(output);
        }
    }
    page.attempt(edit, &every, true).ok_or(refusal)
}

/// How many changed blocks are tried alone
const MOST_TRIED: usize = 24;

/// Where a block is in the edit tree: its place among the page's blocks, then in the one holding it
type Path = Vec<usize>;

fn changed_blocks(blocks: &[EditBlock], path: &mut Path, out: &mut Vec<Path>) {
    for (i, block) in blocks.iter().enumerate() {
        let EditBlock::Node(node) = block else {
            continue;
        };
        path.push(i);
        out.push(path.clone());
        if let Some(children) = held(&node.kind) {
            changed_blocks(children, path, out);
        }
        path.pop();
    }
}

/// The page as it was read
struct Page<'d> {
    index: Index<'d>,
    document: &'d Document,
}

impl Page<'_> {
    /// The page with the blocks at `paths` written plainly, all `as_code` or only their code; `None` when that can't
    /// be written either
    fn attempt(&self, edit: &EditDocument, paths: &HashSet<Path>, as_code: bool) -> Option<Output> {
        // A bug may panic rather than refuse, also in finding a kept block that isn't there
        catch_unwind(AssertUnwindSafe(|| {
            let mut plain = edit.clone();
            plain.blocks = self.plainly(&edit.blocks, paths, as_code, &mut Vec::new());
            let mut output = serialize(&plain, self.index.text).ok()?;
            let placed = std::mem::take(&mut output.blocks);
            output.blocks = self.places(&edit.blocks, placed, paths, as_code, &mut Vec::new());
            output.is_plain = true;
            Some(output)
        }))
        .ok()
        .flatten()
    }

    fn plainly(
        &self,
        blocks: &[EditBlock],
        paths: &HashSet<Path>,
        as_code: bool,
        path: &mut Path,
    ) -> Vec<EditBlock> {
        let mut out = Vec::with_capacity(blocks.len());
        for (i, block) in blocks.iter().enumerate() {
            path.push(i);
            if paths.contains(path) {
                out.extend(self.words(block, as_code));
            } else {
                let mut block = block.clone();
                if let EditBlock::Node(node) = &mut block {
                    if let Some(children) = held_mut(&mut node.kind) {
                        *children = self.plainly(children, paths, as_code, path);
                    }
                }
                out.push(block);
            }
            path.pop();
        }
        out
    }

    /// The answer's places in the shape of the edit tree as it was given, none for a block written plainly
    fn places(
        &self,
        blocks: &[EditBlock],
        placed: Vec<Placed>,
        paths: &HashSet<Path>,
        as_code: bool,
        path: &mut Path,
    ) -> Vec<Placed> {
        let mut placed = placed.into_iter();
        let mut out = Vec::with_capacity(blocks.len());
        for (i, block) in blocks.iter().enumerate() {
            path.push(i);
            if paths.contains(path) {
                let words = self.words(block, as_code).len();
                out.push(super::unwritten());
                placed.by_ref().take(words).for_each(drop);
            } else if let Some(mut place) = placed.next() {
                if let EditBlock::Node(node) = block {
                    if let Some(children) = held(&node.kind) {
                        place.children =
                            self.places(children, place.children, paths, as_code, path);
                    }
                }
                out.push(place);
            }
            path.pop();
        }
        out
    }

    /// A block's words as blocks of plain text
    fn words(&self, block: &EditBlock, as_code: bool) -> Vec<EditBlock> {
        let mut words = Words::default();
        self.block(block, &mut words);
        if as_code {
            let lines = words.pieces.iter().map(|piece| match piece {
                Piece::Text(text) | Piece::Code(text) => text.trim_end_matches(['\n', '\r']),
            });
            let text = lines.collect::<Vec<_>>().join("\n");
            words.pieces = match text.is_empty() {
                true => Vec::new(),
                false => vec![Piece::Code(text)],
            };
        }
        words.pieces.into_iter().map(Piece::block).collect()
    }

    fn block(&self, block: &EditBlock, words: &mut Words) {
        let node = match block {
            EditBlock::Node(node) => node,
            EditBlock::Keep(keep) => {
                return match block_at(&self.document.blocks, keep.span) {
                    Some(block) => self.block(&EditBlock::written(block), words),
                    None => words.code(self.index.text.get(keep.span.start..keep.span.end)),
                }
            }
        };
        match &node.kind {
            EditKind::Paragraph { content, .. } | EditKind::Heading { content, .. } => {
                words.text(&self.inline(content));
            }
            EditKind::Callout { title, .. } | EditKind::Container { title, .. } => {
                words.text(&self.inline(title.as_deref().unwrap_or_default()));
            }
            EditKind::Code { text, .. }
            | EditKind::FencedBlock { text, .. }
            | EditKind::Math { text, .. }
            | EditKind::Html { text }
            | EditKind::Comment { text }
            | EditKind::Footnote { text }
            | EditKind::Definition { text }
            | EditKind::AnchorLine { text } => words.code(Some(text)),
            EditKind::Table { rows, .. } => {
                for row in rows {
                    words.text(&self.row(row));
                }
            }
            EditKind::Item { .. } | EditKind::Quote { .. } | EditKind::Rule => {}
        }
        for child in held(&node.kind).into_iter().flatten() {
            self.block(child, words);
        }
    }

    fn row(&self, row: &EditRow) -> String {
        match row {
            EditRow::Keep(keep) => self.source(keep.span),
            EditRow::Row { cells, .. } => {
                let cells = cells.iter().map(|cell| self.inline(&cell.content));
                let cells = cells.map(|cell| layout::lines(&cell).collect::<Vec<_>>().join(" "));
                cells.collect::<Vec<_>>().join(" | ")
            }
        }
    }

    fn source(&self, span: Span) -> String {
        self.index
            .text
            .get(span.start..span.end)
            .unwrap_or_default()
            .to_string()
    }

    /// The words of inline content, with the addresses its links and images don't show
    fn inline(&self, nodes: &[EditInline]) -> String {
        nodes
            .iter()
            .map(|node| match node {
                EditInline::Node(node) => self.inline_node(node),
                EditInline::Keep(keep) => match self.index.inline(keep.span) {
                    Some(info) => self.inline(&[EditInline::written(info.node)]),
                    None => self.source(keep.span),
                },
            })
            .collect()
    }

    fn inline_node(&self, node: &EditInlineNode) -> String {
        match &node.kind {
            EditInlineKind::Text { text }
            | EditInlineKind::Code { text }
            | EditInlineKind::Math { text, .. }
            | EditInlineKind::Html { text }
            | EditInlineKind::Comment { text }
            | EditInlineKind::Footnote { text } => text.clone(),
            EditInlineKind::SoftBreak | EditInlineKind::LineBreak => "\n".into(),
            EditInlineKind::Emph { children }
            | EditInlineKind::Strong { children }
            | EditInlineKind::Strike { children }
            | EditInlineKind::Underline { children }
            | EditInlineKind::Highlight { children }
            | EditInlineKind::Span { children, .. } => self.inline(children),
            EditInlineKind::Link {
                url,
                title,
                children,
                ..
            }
            | EditInlineKind::Image {
                url,
                title,
                children,
            } => {
                let text = self.inline(children);
                let rest = [url, title]
                    .into_iter()
                    .filter(|word| !word.is_empty() && **word != text);
                let rest = rest.cloned().collect::<Vec<_>>().join(" ");
                match rest.is_empty() {
                    true => text,
                    false => format!("{text} ({rest})"),
                }
            }
            EditInlineKind::WikiLink {
                target,
                heading,
                children,
                ..
            } => {
                let label = self.inline(children);
                let heading = heading.as_ref().map(|heading| format!("#{heading}"));
                let page = format!("{target}{}", heading.unwrap_or_default());
                match label.is_empty() {
                    true => page,
                    false => format!("{label} ({page})"),
                }
            }
            EditInlineKind::Date { start, end } => {
                let days = [start, end].into_iter().flatten().cloned();
                days.collect::<Vec<_>>().join(" – ")
            }
        }
    }
}

#[derive(Default)]
struct Words {
    pieces: Vec<Piece>,
}

enum Piece {
    Text(String),
    Code(String),
}

impl Words {
    fn text(&mut self, text: &str) {
        let lines = layout::lines(text)
            .map(str::trim)
            .filter(|line| !line.is_empty());
        self.pieces
            .extend(lines.map(|line| Piece::Text(line.to_string())));
    }

    fn code(&mut self, text: Option<&str>) {
        if let Some(text) = text.filter(|text| !text.trim().is_empty()) {
            self.pieces.push(Piece::Code(text.to_string()));
        }
    }
}

impl Piece {
    fn block(self) -> EditBlock {
        let kind = match self {
            Piece::Text(text) => EditKind::Paragraph {
                content: vec![EditInline::Node(Box::new(EditInlineNode {
                    span: None,
                    kind: EditInlineKind::Text { text },
                }))],
                attrs: None,
                anchor: None,
            },
            Piece::Code(text) => EditKind::Code {
                info: String::new(),
                attrs: None,
                text: format!("{}\n", text.trim_end_matches(['\n', '\r'])),
                closed: true,
            },
        };
        EditBlock::Node(Box::new(EditNode { span: None, kind }))
    }
}
