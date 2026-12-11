//! Kept blocks whose bytes wouldn't read as them where they stand now, so [`serialize`](super::serialize) writes them
//! out: a first divider `---` once another `---` below would make frontmatter of what is between them, code without
//! a closing fence once a block comes after it, or a paragraph `^id` once it has a blank line before it. The write
//! guard finds them; everything else that isn't edited keeps its bytes.

use serde_json::Value;

use super::Output;
use crate::ast::{Block, BlockKind, Document, InlineKind, Span};
use crate::edit::{EditBlock, EditDocument, EditKind, EditNode};
use crate::error::{GuardErrorKind, NodeKind, SaveError, SerializeError};
use crate::refer::block_at;
use crate::serialize::Placed;

/// The kept blocks a refusal may be about, the likeliest first, by their spans in the page as it was read
pub(super) fn refused_blocks(
    refusal: &SaveError,
    edit: &EditDocument,
    output: &Output,
    document: &Document,
) -> Vec<Span> {
    match refusal {
        SaveError::Refused(error) => match error.kind {
            GuardErrorKind::BlockChanged { .. } | GuardErrorKind::BlockJoined { .. } => {
                vec![error.span]
            }
            _ => Vec::new(),
        },
        // A block takes in the one after it: one without a closing line, which the guard lets it, or a list item,
        // indented code below it
        SaveError::Serialize(SerializeError::Misplaced {
            node: NodeKind::Block,
            span,
        }) => {
            let mut written = Vec::new();
            in_order(&edit.blocks, &output.blocks, &mut written);
            let from = written.partition_point(|(place, _)| place.start < span.start);
            written[from..]
                .iter()
                .filter_map(|(_, keep)| *keep)
                .filter_map(|keep| block_at(&document.blocks, keep).and_then(joining))
                .collect()
        }
        SaveError::Serialize(_) => Vec::new(),
    }
}

/// The block, or the last one in it, whose bytes may read otherwise elsewhere: one without a closing line, indented code,
/// or a paragraph over lines
fn joining(block: &Block) -> Option<Span> {
    let is_joining = match &block.kind {
        BlockKind::Code { fenced, closed, .. } => !fenced || !closed,
        BlockKind::Container { closed, .. }
        | BlockKind::FencedBlock { closed, .. }
        | BlockKind::Math { closed, .. }
        | BlockKind::Comment { closed, .. } => !closed,
        BlockKind::Html { .. } => true,
        // Its lazy lines are its own once its holder is another
        BlockKind::Paragraph { content, .. } => content
            .iter()
            .any(|node| matches!(node.kind, InlineKind::SoftBreak | InlineKind::LineBreak)),
        _ => false,
    };
    match is_joining {
        true => Some(block.span),
        false => block.children().last().and_then(joining),
    }
}

/// The written blocks in order, each by its place in the output and, for one kept, its span in the page as it was read
fn in_order(edits: &[EditBlock], placed: &[Placed], out: &mut Vec<(Span, Option<Span>)>) {
    for (edit, place) in edits.iter().zip(placed) {
        let Some(span) = place.span else {
            continue;
        };
        match edit {
            EditBlock::Keep(keep) => out.push((span, Some(keep.span))),
            EditBlock::Node(node) => {
                out.push((span, None));
                if let Some(children) = held(&node.kind) {
                    in_order(children, &place.children, out);
                }
            }
        }
    }
}

/// The blocks a written one holds
pub(super) fn held(kind: &EditKind) -> Option<&Vec<EditBlock>> {
    match kind {
        EditKind::Item { children, .. }
        | EditKind::Quote { children, .. }
        | EditKind::Callout { children, .. }
        | EditKind::Container { children, .. } => Some(children),
        _ => None,
    }
}

pub(super) fn held_mut(kind: &mut EditKind) -> Option<&mut Vec<EditBlock>> {
    match kind {
        EditKind::Item { children, .. }
        | EditKind::Quote { children, .. }
        | EditKind::Callout { children, .. }
        | EditKind::Container { children, .. } => Some(children),
        _ => None,
    }
}

/// The block as a new one, its own lines naming no origin and the blocks it holds kept
pub(super) fn written(block: &Block) -> EditBlock {
    let mut node = EditNode::from_block(block, EditBlock::keep);
    let children = held_mut(&mut node.kind).map(std::mem::take);
    let mut value = serde_json::to_value(&node).expect("an edit tree serializes");
    without_spans(&mut value);
    let mut node: EditNode = serde_json::from_value(value).expect("an edit tree reads back");
    if let (Some(held), Some(children)) = (held_mut(&mut node.kind), children) {
        *held = children;
    }
    // Written as their lines, they don't end where the page did
    match (&block.kind, &mut node.kind) {
        (BlockKind::Comment { closed: false, .. }, EditKind::Comment { text }) => {
            text.push_str("\n%%");
        }
        (BlockKind::Html { .. }, EditKind::Html { text })
            if text.starts_with("<!--") && !text.contains("-->") =>
        {
            text.push_str("\n-->");
        }
        _ => {}
    }
    EditBlock::Node(Box::new(node))
}

fn without_spans(value: &mut Value) {
    match value {
        Value::Object(map) => {
            map.remove("span");
            map.values_mut().for_each(without_spans);
        }
        Value::Array(items) => items.iter_mut().for_each(without_spans),
        _ => {}
    }
}
