//! Notion's toggles, which its Markdown export writes as bullets: `- Title`, a line holding only the indent, then the
//! toggle's blocks indented. The export writes a bullet's nested blocks the same way, unless the first of them is a
//! list item: then they follow on the next line. So a bullet whose first line is followed by a blank line and then
//! a list is a toggle, and becomes `:::toggle Title` … `:::`. A bullet followed by a blank line and anything else,
//! such as text, an image or a callout, can be either, and stays a bullet.
//!
//! The toggles are written through `kioku-markdown`'s writer, so a toggle inside another gets the longer fence, and
//! the blocks inside keep their bytes with only the indent changed.

use super::toggle_tree::{toggle, with_children, write};
use kioku_markdown::{
    Block, BlockKind, EditAttrs, EditBlock, EditInline, EditKind, EditNode, Inline, InlineKind,
    ListKind,
};

/// The page with Notion's toggles turned into `:::toggle`
pub fn restore(text: &str) -> Restored {
    let unchanged = Restored {
        text: text.to_string(),
        toggles: 0,
        kept: 0,
    };
    if !text.contains("- ") {
        return unchanged;
    }
    let document = kioku_markdown::parse(text);
    let mut count = 0;
    let (blocks, changed) = convert(text, &document.blocks, &mut count);
    if !changed {
        return unchanged;
    }
    // The write guard refuses a page the writer would change elsewhere; it keeps its bullets then
    return match write(text, &document, blocks) {
        Ok(written) => Restored {
            text: written,
            toggles: count,
            kept: 0,
        },
        Err(_) => Restored {
            text: text.to_string(),
            toggles: 0,
            kept: count,
        },
    };
}

pub struct Restored {
    pub text: String,
    pub toggles: usize,
    /// Toggles left as bullets, since the write guard refused the page with them restored
    pub kept: usize,
}

fn convert(text: &str, blocks: &[Block], count: &mut usize) -> (Vec<EditBlock>, bool) {
    let mut out = Vec::with_capacity(blocks.len());
    let mut changed = false;
    for block in blocks {
        if let Some((title, attrs, inside)) = toggle_parts(text, block) {
            let (children, _) = convert(text, inside, count);
            let children = children.into_iter().zip(inside).map(without_lead).collect();
            out.push(toggle(title, attrs, children));
            *count += 1;
            changed = true;
            continue;
        }
        match convert(text, block.children(), count) {
            (children, true) => {
                out.push(with_children(block, children).unwrap_or_else(|| EditBlock::keep(block)));
                changed = true;
            }
            _ => out.push(EditBlock::keep(block)),
        }
    }
    return (out, changed);
}

/// A toggle's title, its attributes with a heading's `level`, and its blocks, when `block` is a bullet in a toggle's
/// shape
fn toggle_parts<'a>(
    text: &str,
    block: &'a Block,
) -> Option<(Vec<EditInline>, Option<EditAttrs>, &'a [Block])> {
    let BlockKind::Item {
        list,
        task: None,
        attrs: item_attrs,
        children,
        ..
    } = &block.kind
    else {
        return None;
    };
    let [first, second, ..] = children.as_slice() else {
        return None;
    };
    let is_list_after_blank = matches!(second.kind, BlockKind::Item { .. })
        && text[first.span.end..second.span.start]
            .matches('\n')
            .count()
            >= 2;
    if list.kind != ListKind::Bullet || !is_list_after_blank {
        return None;
    }
    // The attributes ending a bullet's first paragraph are the bullet's
    let (content, attrs, level) = match &first.kind {
        BlockKind::Paragraph { content, .. } => (content, item_attrs, None),
        BlockKind::Heading {
            level,
            content,
            attrs,
            ..
        } => (content, attrs, Some(*level)),
        _ => return None,
    };
    let is_one_line = !content
        .iter()
        .any(|node| matches!(node.kind, InlineKind::SoftBreak | InlineKind::LineBreak));
    if !is_one_line {
        return None;
    }
    let mut attrs = attrs.as_ref().map(EditAttrs::from);
    if let Some(level) = level {
        let attrs = attrs.get_or_insert(EditAttrs {
            span: None,
            entries: Vec::new(),
        });
        attrs.span = None;
        attrs.entries.push(kioku_markdown::Attr::Pair {
            key: "level".to_string(),
            value: level.to_string(),
        });
    }
    return Some((fresh(content)?, attrs, &children[1..]));
}

/// A list item of a toggle's blocks as a new item holding its blocks, so it starts at the toggle's margin. Notion
/// indents a bullet's blocks by four spaces, two more than its marker needs, and a kept item would keep those two
/// as its `lead` after the first.
fn without_lead((edit, block): (EditBlock, &Block)) -> EditBlock {
    let BlockKind::Item {
        list,
        number,
        task,
        children,
        ..
    } = &block.kind
    else {
        return edit;
    };
    let children = match edit {
        EditBlock::Node(node) => match node.kind {
            EditKind::Item { children, .. } => children,
            _ => return EditBlock::Node(node),
        },
        EditBlock::Keep(_) => children.iter().map(EditBlock::keep).collect(),
    };
    return EditBlock::Node(Box::new(EditNode {
        span: None,
        kind: EditKind::Item {
            list: list.kind,
            number: *number,
            task: task.as_ref().map(|t| t.checked),
            children,
            attrs: None,
            anchor: None,
        },
    }));
}

/// Inline nodes written anew, without naming the nodes they were read as. The bullet's first line is a paragraph
/// no more, so the writer must count its bytes as changed: kept or with origins, they'd be copied as unchanged, and
/// the write guard would refuse the paragraph that's gone.
fn fresh(content: &[Inline]) -> Option<Vec<EditInline>> {
    fn without_spans(value: &mut serde_json::Value) {
        match value {
            serde_json::Value::Object(map) => {
                map.remove("span");
                map.values_mut().for_each(without_spans);
            }
            serde_json::Value::Array(items) => items.iter_mut().for_each(without_spans),
            _ => {}
        }
    }
    let mut value = serde_json::to_value(EditInline::written_all(content)).ok()?;
    without_spans(&mut value);
    return serde_json::from_value(value).ok();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restores_toggles_whose_blocks_start_with_a_list_nested_too() {
        let text = "- 🔆 **Code of Conduct**\n    \n    - Be true\n    - Be kind\n- Plain bullet\n    - Nested bullet\n- **Outer**\n    \n    - Inner {color=gray}\n        \n        - Deep\n    - After inner\n\nText\n";
        let Restored {
            text: written,
            toggles: count,
            ..
        } = restore(text);
        assert_eq!(count, 3);
        assert_eq!(
            written,
            ":::toggle 🔆 **Code of Conduct**\n\n- Be true\n- Be kind\n\n:::\n\n- Plain bullet\n    - Nested bullet\n\n::::toggle **Outer**\n:::toggle Inner {color=gray}\n\n- Deep\n\n:::\n\n- After inner\n\n::::\n\nText\n"
        );
        let parsed = kioku_markdown::parse(&written);
        let names: Vec<String> = kioku_markdown::extract(&parsed)
            .containers
            .into_iter()
            .map(|d| d.name)
            .collect();
        assert_eq!(names, ["toggle", "toggle", "toggle"]);
    }

    #[test]
    fn keeps_bullets_whose_blocks_could_be_a_bullets() {
        // Notion's export writes a bullet holding text and a toggle holding text alike
        let text = "- **Unit Year**\n    \n    1988\n- [ ] To-do\n    \n    - Its list\n";
        let restored = restore(text);
        assert_eq!((restored.text.as_str(), restored.toggles), (text, 0));
    }

    #[test]
    fn a_heading_as_the_first_line_is_a_toggle_heading() {
        let text = "- ## Plans\n    \n    - Tent\n";
        let Restored {
            text: written,
            toggles: count,
            ..
        } = restore(text);
        assert_eq!(count, 1);
        assert_eq!(written, ":::toggle Plans {level=2}\n\n- Tent\n\n:::\n");
        let headings = kioku_markdown::outline(&kioku_markdown::parse(&written));
        assert_eq!(headings[0].level, 2);
    }
}
