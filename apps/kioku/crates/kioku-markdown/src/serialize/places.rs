//! What [`serialize`](crate::serialize) checks of the spans it is given and of the places it answers, so an editor
//! that keeps the answer's spans never holds one its next save is refused for:
//!
//! - **Kept spans.** Every node kept by its span is a node of the page as it was read, so nothing is copied from
//!   a span that names no node, or lies outside the page.
//! - **Kept blocks.** A block kept by its span and copied where it stood lies outside the declared changes, so
//!   the write guard holds it to its bytes: only a block that moved or was written anew is in a change.
//! - **Origins.** A block and a block inside it can't both have been read as the same block of the page, so an
//!   edit tree naming one block's span at two depths is refused before anything is written.
//! - **Places.** The answer's spans are what [`parse`](crate::parse) reads from the output, in the edit tree's
//!   shape: a block at each place, an empty line's too, a table's rows, and a written row's cells.

use crate::ast::{Block, BlockKind, Document, Row, Span};
use crate::edit::{EditBlock, EditDocument, EditFrontmatter, EditInline, EditKind, EditRow};
use crate::error::{NodeKind, SerializeError};

use super::index::Index;
use super::{Change, Output, Placed};

/// Refuses an edit tree that keeps a span which isn't a node of the page, before anything reads the page at it
pub(super) fn check_kept(edit: &EditDocument, ix: &Index) -> Result<(), SerializeError> {
    if let Some(EditFrontmatter::Keep(keep)) = &edit.frontmatter {
        if ix.doc.frontmatter.as_ref().map(|f| f.span) != Some(keep.span) {
            return Err(unknown(NodeKind::Frontmatter, keep.span));
        }
    }
    kept_blocks(&edit.blocks, ix)
}

fn kept_blocks(blocks: &[EditBlock], ix: &Index) -> Result<(), SerializeError> {
    for block in blocks {
        let node = match block {
            EditBlock::Keep(keep) => match ix.block(keep.span).and_then(|info| info.block) {
                Some(_) => continue,
                None => return Err(unknown(NodeKind::Block, keep.span)),
            },
            EditBlock::Node(node) => node,
        };
        match &node.kind {
            EditKind::Paragraph { content, .. } | EditKind::Heading { content, .. } => {
                kept_inlines(content, ix)?;
            }
            EditKind::Callout { title, .. } | EditKind::Container { title, .. } => {
                kept_inlines(title.as_deref().unwrap_or_default(), ix)?;
            }
            EditKind::Table { rows, .. } => {
                for row in rows {
                    match row {
                        EditRow::Keep(keep) if !ix.is_row(keep.span) => {
                            return Err(unknown(NodeKind::TableRow, keep.span));
                        }
                        EditRow::Keep(_) => {}
                        EditRow::Row { cells, .. } => {
                            for cell in cells {
                                kept_inlines(&cell.content, ix)?;
                            }
                        }
                    }
                }
            }
            _ => {}
        }
        if let Some(children) = holds(&node.kind) {
            kept_blocks(children, ix)?;
        }
    }
    Ok(())
}

fn kept_inlines(nodes: &[EditInline], ix: &Index) -> Result<(), SerializeError> {
    for node in nodes {
        match node {
            EditInline::Keep(keep) if ix.inline(keep.span).is_none() => {
                return Err(unknown(NodeKind::Inline, keep.span));
            }
            EditInline::Keep(_) => {}
            EditInline::Node(node) => kept_inlines(node.kind.children(), ix)?,
        }
    }
    Ok(())
}

/// Refuses `declared`, the changes the writer answers, when they reach over a kept block that `copied`, the changes
/// its copies of the page alone make, leave alone, unless the writer wrote it out, `rewritten`
pub(super) fn check_kept_outside(
    blocks: &[EditBlock],
    copied: &[Change],
    declared: &[Change],
    rewritten: &[Span],
) -> Result<(), SerializeError> {
    let overlaps = |span: Span, changes: &[Change]| {
        changes
            .iter()
            .any(|c| c.original.start < span.end && span.start < c.original.end)
    };
    for block in blocks {
        match block {
            EditBlock::Keep(keep)
                if overlaps(keep.span, declared)
                    && !overlaps(keep.span, copied)
                    && !rewritten.contains(&keep.span) =>
            {
                return Err(SerializeError::KeptInChange { span: keep.span });
            }
            EditBlock::Keep(_) => {}
            EditBlock::Node(node) => {
                if let Some(children) = holds(&node.kind) {
                    check_kept_outside(children, copied, declared, rewritten)?;
                }
            }
        }
    }
    Ok(())
}

fn unknown(node: NodeKind, span: Span) -> SerializeError {
    SerializeError::UnknownSpan { node, span }
}

/// Refuses an edit tree in which a block names the same origin as a block it is in
pub(super) fn check_origins(blocks: &[EditBlock]) -> Result<(), SerializeError> {
    origins_within(blocks, &mut Vec::new())
}

fn origins_within(blocks: &[EditBlock], outer: &mut Vec<Span>) -> Result<(), SerializeError> {
    for block in blocks {
        let (span, children) = match block {
            EditBlock::Keep(keep) => (Some(keep.span), None),
            EditBlock::Node(node) => (node.span, holds(&node.kind)),
        };
        if let Some(span) = span {
            if outer.contains(&span) {
                return Err(SerializeError::NestedOrigin { span });
            }
        }
        if let Some(children) = children {
            outer.extend(span);
            origins_within(children, outer)?;
            if span.is_some() {
                outer.pop();
            }
        }
    }
    Ok(())
}

fn holds(kind: &EditKind) -> Option<&[EditBlock]> {
    match kind {
        EditKind::Item { children, .. }
        | EditKind::Quote { children, .. }
        | EditKind::Callout { children, .. }
        | EditKind::Container { children, .. } => Some(children),
        _ => None,
    }
}

/// Refuses an answer whose places aren't the blocks, rows and cells `after`, the output's parse, reads
pub(super) fn check_places(output: &Output, after: &Document) -> Result<(), SerializeError> {
    let frontmatter = after.frontmatter.as_ref().map(|f| f.span);
    if output.frontmatter != frontmatter {
        let span = output.frontmatter.or(frontmatter).unwrap_or_default();
        return Err(misplaced(NodeKind::Frontmatter, span));
    }
    blocks(&output.blocks, &after.blocks)
}

fn blocks(placed: &[Placed], blocks: &[Block]) -> Result<(), SerializeError> {
    let mut placed = placed
        .iter()
        .filter_map(|place| Some((place.span?, &place.children)));
    for block in blocks {
        let (span, children) = placed
            .next()
            .ok_or_else(|| misplaced(NodeKind::Block, block.span))?;
        if span != block.span {
            return Err(misplaced(NodeKind::Block, span));
        }
        match &block.kind {
            BlockKind::Table { rows: read, .. } => self::rows(children, read)?,
            _ => self::blocks(children, block.children())?,
        }
    }
    match placed.next() {
        Some((extra, _)) => Err(misplaced(NodeKind::Block, extra)),
        None => Ok(()),
    }
}

fn rows(placed: &[Placed], rows: &[Row]) -> Result<(), SerializeError> {
    if placed.len() != rows.len() {
        let span = placed.get(rows.len()).map_or_else(
            || rows.get(placed.len()).map(|r| r.span).unwrap_or_default(),
            |p| p.span.unwrap_or_default(),
        );
        return Err(misplaced(NodeKind::TableRow, span));
    }
    for (place, row) in placed.iter().zip(rows) {
        if place.span != Some(row.span) {
            return Err(misplaced(NodeKind::TableRow, row.span));
        }
        // A copied row's cells move with it and aren't placed; a written row's are
        let is_same = place.children.is_empty()
            || place
                .children
                .iter()
                .map(|c| c.span)
                .eq(row.cells.iter().map(|c| Some(c.span)));
        if !is_same {
            return Err(misplaced(NodeKind::TableCell, row.span));
        }
    }
    Ok(())
}

fn misplaced(node: NodeKind, span: Span) -> SerializeError {
    SerializeError::Misplaced { node, span }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::edit::Keep;
    use crate::parse::parse;

    #[test]
    fn a_kept_block_in_a_declared_change_is_refused_unless_its_copy_moved() {
        let keep = |start, end| {
            EditBlock::Keep(Keep {
                span: Span::new(start, end),
            })
        };
        let change = |start, end| Change {
            original: Span::new(start, end),
            output: Span::new(start, end),
        };
        let blocks = [keep(0, 3), keep(5, 8)];
        // A change widened over the second block, which was copied where it stood
        assert_eq!(
            check_kept_outside(&blocks, &[change(3, 5)], &[change(3, 8)], &[]),
            Err(SerializeError::KeptInChange {
                span: Span::new(5, 8)
            })
        );
        // Moved, so its copy is a change already
        assert_eq!(
            check_kept_outside(&blocks, &[change(3, 8)], &[change(3, 8)], &[]),
            Ok(())
        );
        // Written out by the writer, for a holder's anchor at the end of its text
        assert_eq!(
            check_kept_outside(
                &blocks,
                &[change(3, 5)],
                &[change(3, 8)],
                &[Span::new(5, 8)]
            ),
            Ok(())
        );
    }

    fn place(start: usize, end: usize, children: Vec<Placed>) -> Placed {
        Placed {
            span: Some(Span::new(start, end)),
            children,
        }
    }

    /// An empty paragraph that isn't written
    fn unwritten() -> Placed {
        Placed {
            span: None,
            children: Vec::new(),
        }
    }

    fn output(text: &str, blocks: Vec<Placed>) -> Output {
        Output {
            text: text.into(),
            frontmatter: None,
            blocks,
            changes: Vec::new(),
            is_plain: false,
        }
    }

    #[test]
    fn places_that_are_the_outputs_blocks_pass() {
        // An empty paragraph between blocks, and one in a to-do, which isn't written
        let answer = output(
            "Notes\n\n\n- [ ]\n",
            vec![
                place(0, 5, vec![]),
                place(7, 7, vec![]),
                place(8, 13, vec![unwritten()]),
            ],
        );
        assert_eq!(check_places(&answer, &parse(&answer.text)), Ok(()));
    }

    #[test]
    fn a_place_the_output_reads_otherwise_is_refused() {
        // A to-do placed over the blank line after it, with its text below, which reads as an empty to-do
        let answer = output(
            "Notes\n\n- [ ]\n  \n",
            vec![place(0, 5, vec![]), place(7, 15, vec![unwritten()])],
        );
        assert_eq!(
            check_places(&answer, &parse(&answer.text)),
            Err(misplaced(NodeKind::Block, Span::new(7, 15)))
        );
    }

    #[test]
    fn a_block_the_answer_leaves_out_is_refused() {
        let answer = output("One\n\nTwo\n", vec![place(0, 3, vec![])]);
        assert_eq!(
            check_places(&answer, &parse(&answer.text)),
            Err(misplaced(NodeKind::Block, Span::new(5, 8)))
        );
    }
}
