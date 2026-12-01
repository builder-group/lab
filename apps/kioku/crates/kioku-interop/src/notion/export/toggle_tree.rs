//! Toggles written through `kioku-markdown`: the edit tree's pieces for turning blocks into a `:::toggle`, for the
//! Notion import.
//!
//! The import builds an edit tree that keeps every other block by its span and lets the crate's serializer write it,
//! so nested toggles get longer outer fences, moved blocks only change their line prefixes, and the write guard checks
//! that nothing else changed.

use kioku_markdown::{
    Block, EditAttrs, EditBlock, EditDocument, EditFrontmatter, EditInline, EditKind, EditNode,
    Keep,
};

/// A `:::toggle` holding `children`, with a `{level=n}` for a toggle heading
pub fn toggle(
    title: Vec<EditInline>,
    attrs: Option<EditAttrs>,
    children: Vec<EditBlock>,
) -> EditBlock {
    return EditBlock::Node(Box::new(EditNode {
        span: None,
        kind: EditKind::Directive {
            name: "toggle".to_string(),
            title: (!title.is_empty()).then_some(title),
            attrs,
            closed: true,
            children,
            anchor: None,
        },
    }));
}

/// `block` with other children, keeping its own fields; `None` for a block that holds no blocks
pub fn with_children(block: &Block, children: Vec<EditBlock>) -> Option<EditBlock> {
    let mut node = EditNode::from_block(block, &EditBlock::keep);
    match &mut node.kind {
        EditKind::Item { children: c, .. }
        | EditKind::Quote { children: c, .. }
        | EditKind::Callout { children: c, .. }
        | EditKind::Directive { children: c, .. } => *c = children,
        _ => return None,
    }
    return Some(EditBlock::Node(Box::new(node)));
}

/// Writes `blocks` over `original` with the frontmatter kept, through the serializer and the write guard
pub fn write(
    original: &str,
    document: &kioku_markdown::Document,
    blocks: Vec<EditBlock>,
) -> Result<String, String> {
    let edit = EditDocument {
        frontmatter: document
            .frontmatter
            .as_ref()
            .map(|f| EditFrontmatter::Keep(Keep { span: f.span })),
        blocks,
    };
    let output = kioku_markdown::serialize(&edit, original).map_err(|e| e.to_string())?;
    kioku_markdown::check(original, &output.text, &output.changes).map_err(|e| e.to_string())?;
    return Ok(output.text);
}
