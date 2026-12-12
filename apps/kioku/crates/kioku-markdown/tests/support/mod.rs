//! Edits the serializer tests and the run over real pages make, and how they judge the result.
//!
//! - `untouched`: every top-level block kept
//! - `opened`: every container written from its parse with its origin, every leaf block kept, which exercises the
//!   heads, gaps and tails of written containers
//! - `written`: every node written out in full, down to its text, with origins
//! - `edit_deepest`: one inline text at the deepest level changed, with or without the rest of its line kept
//! - `lift_children`: the nested blocks of the first list item holding a list moved out, right after it, kept

// Each test file compiles this module on its own and uses only some of it
#![allow(dead_code)]

use kioku_markdown::{
    parse, serialize, Block, BlockKind, Document, EditBlock, EditDocument, EditInline,
    EditInlineKind, EditInlineNode, EditKind, EditNode, Inline, InlineKind, Output, SaveError,
    Span,
};
use serde_json::Value;

pub fn untouched(document: &Document) -> EditDocument {
    EditDocument::untouched(document)
}

pub fn opened(document: &Document) -> EditDocument {
    fn open(block: &Block) -> EditBlock {
        if has_children(block) {
            EditBlock::Node(Box::new(EditNode::from_block(block, open)))
        } else {
            EditBlock::keep(block)
        }
    }
    EditDocument {
        frontmatter: untouched(document).frontmatter,
        blocks: document.blocks.iter().map(open).collect(),
    }
}

pub fn written(document: &Document) -> EditDocument {
    EditDocument {
        frontmatter: untouched(document).frontmatter,
        blocks: document.blocks.iter().map(EditBlock::written).collect(),
    }
}

fn has_children(block: &Block) -> bool {
    matches!(
        block.kind,
        BlockKind::Item { .. }
            | BlockKind::Quote { .. }
            | BlockKind::Callout { .. }
            | BlockKind::Container { .. }
    )
}

fn children(block: &Block) -> &[Block] {
    match &block.kind {
        BlockKind::Item { children, .. }
        | BlockKind::Quote { children, .. }
        | BlockKind::Callout { children, .. }
        | BlockKind::Container { children, .. } => children,
        _ => &[],
    }
}

/// The deepest block with a line of text, the last of them, as the path of child indices to it
pub fn deepest(document: &Document) -> Option<Vec<usize>> {
    fn walk(blocks: &[Block], path: &mut Vec<usize>, best: &mut Option<Vec<usize>>) {
        for (i, block) in blocks.iter().enumerate() {
            path.push(i);
            let has_line = matches!(
                &block.kind,
                BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } if !content.is_empty()
            );
            if has_line && best.as_ref().is_none_or(|b| path.len() >= b.len()) {
                *best = Some(path.clone());
            }
            walk(children(block), path, best);
            path.pop();
        }
    }
    let mut best = None;
    walk(&document.blocks, &mut Vec::new(), &mut best);
    best
}

/// The block at `path`
pub fn at<'a>(document: &'a Document, path: &[usize]) -> &'a Block {
    let mut block = &document.blocks[path[0]];
    for &i in &path[1..] {
        block = &children(block)[i];
    }
    block
}

/// What the edit adds to the line: `x` after a text ending in a letter or digit, else ` x`, so the edit doesn't
/// change what the text before it reads as, such as a date mention before a full stop
fn appended(content: &[Inline]) -> (Option<Span>, &'static str) {
    match content.last() {
        Some(Inline {
            span,
            kind: InlineKind::Text { text },
            ..
        }) if text.ends_with(char::is_alphanumeric) => (Some(*span), "x"),
        Some(Inline {
            span,
            kind: InlineKind::Text { .. },
            ..
        }) => (Some(*span), " x"),
        _ => (None, " x"),
    }
}

/// The page with one character added to the end of the deepest line: the edit for `serialize`, and the tree the
/// output must read back as. `keep_line` keeps the line's other inline nodes as spans; otherwise the whole line
/// is written out.
pub fn edit_deepest(document: &Document, keep_line: bool) -> Option<(EditDocument, Document)> {
    let path = deepest(document)?;
    let mut expected = document.clone();
    {
        let mut block = &mut expected.blocks[path[0]];
        for &i in &path[1..] {
            block = match &mut block.kind {
                BlockKind::Item { children, .. }
                | BlockKind::Quote { children, .. }
                | BlockKind::Callout { children, .. }
                | BlockKind::Container { children, .. } => &mut children[i],
                _ => unreachable!("the path runs through containers"),
            };
        }
        let content = match &mut block.kind {
            BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } => content,
            _ => unreachable!("the path ends at a line"),
        };
        match appended(content) {
            (Some(_), add) => {
                if let Some(Inline {
                    kind: InlineKind::Text { text },
                    ..
                }) = content.last_mut()
                {
                    text.push_str(add);
                }
            }
            (None, add) => content.push(Inline::new(
                Span::default(),
                InlineKind::Text { text: add.into() },
            )),
        }
    }

    fn rebuild(block: &Block, path: &[usize], keep_line: bool) -> EditBlock {
        if path.is_empty() {
            let mut node = EditNode::from_block(block, EditBlock::keep);
            let content = match &mut node.kind {
                EditKind::Paragraph { content, .. } | EditKind::Heading { content, .. } => content,
                _ => unreachable!("the path ends at a line"),
            };
            let original = match &block.kind {
                BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } => {
                    content
                }
                _ => unreachable!("the path ends at a line"),
            };
            if keep_line {
                *content = original.iter().map(EditInline::keep).collect();
            }
            match appended(original) {
                (Some(span), add) => {
                    let last = original.last().expect("a last node");
                    let InlineKind::Text { text } = &last.kind else {
                        unreachable!("text last");
                    };
                    *content.last_mut().expect("a last node") =
                        EditInline::Node(Box::new(EditInlineNode {
                            span: Some(span),
                            kind: EditInlineKind::Text {
                                text: format!("{text}{add}"),
                            },
                        }));
                }
                (None, add) => content.push(EditInline::Node(Box::new(EditInlineNode {
                    span: None,
                    kind: EditInlineKind::Text { text: add.into() },
                }))),
            }
            return EditBlock::Node(Box::new(node));
        }
        let next = path[0];
        let child_edits: Vec<EditBlock> = children(block)
            .iter()
            .enumerate()
            .map(|(i, c)| {
                if i == next {
                    rebuild(c, &path[1..], keep_line)
                } else {
                    EditBlock::keep(c)
                }
            })
            .collect();
        let mut node = EditNode::from_block(block, EditBlock::keep);
        match &mut node.kind {
            EditKind::Item { children, .. }
            | EditKind::Quote { children, .. }
            | EditKind::Callout { children, .. }
            | EditKind::Container { children, .. } => *children = child_edits,
            _ => unreachable!("the path runs through containers"),
        }
        EditBlock::Node(Box::new(node))
    }

    let mut edit = untouched(document);
    edit.blocks[path[0]] = rebuild(&document.blocks[path[0]], &path[1..], keep_line);
    Some((edit, expected))
}

/// The page with the nested blocks of the first list item that holds a list, at any depth, moved out right after
/// it, as Shift+Tab on them does: the edit, with the moved blocks and everything else kept, and the tree the output
/// must read back as
pub fn lift_children(document: &Document) -> Option<(EditDocument, Document)> {
    fn find(blocks: &[Block], path: &mut Vec<usize>) -> bool {
        for (i, block) in blocks.iter().enumerate() {
            path.push(i);
            let holds_list = matches!(&block.kind, BlockKind::Item { children, .. }
                if children.len() > 1 && matches!(children[1].kind, BlockKind::Item { .. }));
            if holds_list || find(children(block), path) {
                return true;
            }
            path.pop();
        }
        false
    }
    let mut path = Vec::new();
    if !find(&document.blocks, &mut path) {
        return None;
    }

    fn children_mut(block: &mut Block) -> &mut Vec<Block> {
        match &mut block.kind {
            BlockKind::Item { children, .. }
            | BlockKind::Quote { children, .. }
            | BlockKind::Callout { children, .. }
            | BlockKind::Container { children, .. } => children,
            _ => unreachable!("the path runs through containers"),
        }
    }
    let mut expected = document.clone();
    {
        let (&last, parents) = path.split_last().expect("a path");
        let mut siblings = &mut expected.blocks;
        for &i in parents {
            siblings = children_mut(&mut siblings[i]);
        }
        let moved: Vec<Block> = children_mut(&mut siblings[last]).drain(1..).collect();
        siblings.splice(last + 1..last + 1, moved);
    }

    // The edits for a container's blocks, with the item at `path` lifted out of
    fn rebuild(blocks: &[Block], path: &[usize]) -> Vec<EditBlock> {
        let mut out = Vec::new();
        for (i, block) in blocks.iter().enumerate() {
            if i != path[0] {
                out.push(EditBlock::keep(block));
                continue;
            }
            let mut node = EditNode::from_block(block, EditBlock::keep);
            let edits = match &mut node.kind {
                EditKind::Item { children, .. }
                | EditKind::Quote { children, .. }
                | EditKind::Callout { children, .. }
                | EditKind::Container { children, .. } => children,
                _ => unreachable!("the path runs through containers"),
            };
            if path.len() == 1 {
                edits.truncate(1);
                out.push(EditBlock::Node(Box::new(node)));
                out.extend(children(block)[1..].iter().map(EditBlock::keep));
            } else {
                *edits = rebuild(children(block), &path[1..]);
                out.push(EditBlock::Node(Box::new(node)));
            }
        }
        out
    }

    let mut edit = untouched(document);
    edit.blocks = rebuild(&document.blocks, &path);
    Some((edit, expected))
}

/// Lines of `a` and `b` that differ, when both have as many lines; `None` when the line count changed
pub fn changed_lines(a: &str, b: &str) -> Option<usize> {
    let (a, b): (Vec<&str>, Vec<&str>) = (a.split('\n').collect(), b.split('\n').collect());
    (a.len() == b.len()).then(|| a.iter().zip(&b).filter(|(x, y)| x != y).count())
}

/// The tree as JSON without spans, lists by kind and marker, leads dropped and neighboring text joined, for
/// comparing what two pages mean
pub fn meaning(document: &Document) -> Value {
    fn clean(value: &Value) -> Value {
        match value {
            Value::Object(map) => {
                let mut out = serde_json::Map::new();
                for (key, value) in map {
                    match key.as_str() {
                        "span" | "marker" | "source" | "yaml" | "lead" => {}
                        "list" => {
                            out.insert(
                                key.clone(),
                                Value::String(format!("{}{}", value["kind"], value["delimiter"])),
                            );
                        }
                        _ => {
                            out.insert(key.clone(), clean(value));
                        }
                    }
                }
                Value::Object(out)
            }
            Value::Array(items) => {
                let mut out: Vec<Value> = Vec::new();
                for item in items.iter().map(clean) {
                    let is_text = |v: &Value| v.get("type").and_then(Value::as_str) == Some("text");
                    match out.last_mut() {
                        Some(last) if is_text(last) && is_text(&item) => {
                            let joined = format!(
                                "{}{}",
                                last["text"].as_str().unwrap_or_default(),
                                item["text"].as_str().unwrap_or_default()
                            );
                            last["text"] = Value::String(joined);
                        }
                        _ => out.push(item),
                    }
                }
                Value::Array(out)
            }
            _ => value.clone(),
        }
    }
    clean(&serde_json::to_value(&document.blocks).expect("blocks serialize"))
}

/// Serializes and guards, as the save path does
pub fn save(edit: &EditDocument, original: &str) -> Result<Output, String> {
    serialize(edit, original).map_err(|error| match error {
        SaveError::Refused(error) => format!("guard: {error}"),
        error => format!("serialize: {error}"),
    })
}

/// Every placed span matches the output's parse: the same blocks at the same bytes
pub fn placed_match(output: &Output) -> Result<(), String> {
    let document = parse(&output.text);
    fn walk(placed: &[kioku_markdown::Placed], blocks: &[Block]) -> Result<(), String> {
        let placed: Vec<_> = placed.iter().filter(|p| p.span.is_some()).collect();
        if placed.len() != blocks.len() {
            return Err(format!(
                "{} placed blocks, {} parsed",
                placed.len(),
                blocks.len()
            ));
        }
        for (p, b) in placed.iter().zip(blocks) {
            if p.span != Some(b.span) {
                return Err(format!("placed at {:?}, parsed at {:?}", p.span, b.span));
            }
            if let BlockKind::Table { rows, .. } = &b.kind {
                if p.children.len() != rows.len() {
                    return Err(format!(
                        "{} placed rows, {} parsed",
                        p.children.len(),
                        rows.len()
                    ));
                }
                for (placed_row, row) in p.children.iter().zip(rows) {
                    if placed_row.span != Some(row.span) {
                        return Err(format!(
                            "row placed at {:?}, parsed at {:?}",
                            placed_row.span, row.span
                        ));
                    }
                    // A copied row has no cells placed; a written row's must be the parsed cells
                    let cells: Vec<_> = row.cells.iter().map(|c| Some(c.span)).collect();
                    let placed_cells: Vec<_> = placed_row.children.iter().map(|c| c.span).collect();
                    if !placed_cells.is_empty() && placed_cells != cells {
                        return Err(format!(
                            "cells placed at {placed_cells:?}, parsed at {cells:?}"
                        ));
                    }
                }
                continue;
            }
            walk(&p.children, children(b))?;
        }
        Ok(())
    }
    walk(&output.blocks, &document.blocks)
}
