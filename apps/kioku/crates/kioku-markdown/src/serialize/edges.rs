//! Spaces and line breaks at the edges of marks, such as bold text ending in a space.
//!
//! `**`, `*`, `~~` and `==` don't open before a space or close after one, so a mark's outer spaces are written beside
//! it, and a text color's too, since it doesn't show on them. A link, an underline and a background do, and hold them.
//! A line break goes out of every mark, so it ends the line rather than standing between a mark's delimiters.

use super::index::Index;
use crate::ast::{Attr, InlineKind, Span};
use crate::edit::{EditInline, EditInlineKind, EditInlineNode};

/// `content` with the line breaks and spaces its marks can't hold at their edges beside them, in the same order
pub(super) fn outside(content: &[EditInline], ix: &Index) -> Vec<EditInline> {
    let mut out = Vec::with_capacity(content.len());
    for node in content {
        let mut node = node.clone();
        let EditInline::Node(mark) = &mut node else {
            out.push(node);
            continue;
        };
        let holds_spaces = holds_spaces(&mark.kind);
        let Some(children) = children(&mut mark.kind).filter(|c| !c.is_empty()) else {
            out.push(node);
            continue;
        };
        *children = outside(children, ix);
        out.extend(take(children, Side::Start, holds_spaces, ix));
        let after = take(children, Side::End, holds_spaces, ix);
        if !children.is_empty() {
            out.push(node);
        }
        out.extend(after);
    }
    out
}

/// A paragraph's `content` without spaces before its text, which mean nothing there
pub(super) fn without_indent(mut content: Vec<EditInline>, ix: &Index) -> Vec<EditInline> {
    while let Some(first) = content.first() {
        let written = match first {
            EditInline::Keep(keep) => match ix.inline(keep.span) {
                Some(inline) => EditInline::written(inline.node),
                None => break,
            },
            EditInline::Node(_) => first.clone(),
        };
        let EditInline::Node(node) = written else {
            break;
        };
        let EditInlineKind::Text { text } = node.kind else {
            break;
        };
        let kept = text.trim_start_matches([' ', '\t']);
        if kept.len() == text.len() {
            break;
        }
        if !kept.is_empty() {
            content[0] = text_node(node.span, kept);
            break;
        }
        content.remove(0);
    }
    content
}

/// Whether a mark shows on spaces and can hold them
fn holds_spaces(mark: &EditInlineKind) -> bool {
    match mark {
        EditInlineKind::Link { .. } | EditInlineKind::Underline { .. } => true,
        EditInlineKind::Span { attrs, .. } => !attrs
            .entries
            .iter()
            .all(|attr| matches!(attr, Attr::Pair { key, .. } if key == "color")),
        _ => false,
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Side {
    Start,
    End,
}

/// Takes the line breaks, and the spaces unless the mark `holds_spaces`, off one side of a mark's `nodes`
fn take(
    nodes: &mut Vec<EditInline>,
    side: Side,
    holds_spaces: bool,
    ix: &Index,
) -> Vec<EditInline> {
    let mut taken = Vec::new();
    loop {
        let at = match side {
            Side::Start => 0,
            Side::End => nodes.len().saturating_sub(1),
        };
        // One kept by its span may end in a space too, once what stood after it is gone
        let written = match nodes.get(at) {
            Some(EditInline::Keep(keep)) => ix
                .inline(keep.span)
                .map(|inline| EditInline::written(inline.node)),
            node => node.cloned(),
        };
        let Some(EditInline::Node(node)) = written else {
            break;
        };
        let text = match node.kind {
            EditInlineKind::SoftBreak | EditInlineKind::LineBreak => {
                taken.push(nodes.remove(at));
                continue;
            }
            EditInlineKind::Text { text } if !holds_spaces => text,
            _ => break,
        };
        let kept = match side {
            Side::Start => text.trim_start(),
            Side::End => text.trim_end(),
        };
        if kept.len() == text.len() {
            break;
        }
        let spaces = match side {
            Side::Start => &text[..text.len() - kept.len()],
            Side::End => &text[kept.len()..],
        };
        taken.push(text_node(None, spaces));
        if !kept.is_empty() {
            nodes[at] = text_node(node.span, kept);
            break;
        }
        nodes.remove(at);
    }
    if side == Side::End {
        taken.reverse();
    }
    taken
}

/// Whether a node writes nothing in a paragraph of its own: a line break, or text of only spaces, marked or not
pub(super) fn is_blank(node: &EditInline, ix: &Index) -> bool {
    let is_space = |text: &str| text.trim_matches([' ', '\t', '\n', '\r']).is_empty();
    let node = match node {
        EditInline::Keep(keep) => {
            let kept = ix.inline(keep.span).map(|inline| &inline.node.kind);
            return match kept {
                Some(InlineKind::SoftBreak | InlineKind::LineBreak) => true,
                Some(InlineKind::Text { text }) => is_space(text),
                _ => false,
            };
        }
        EditInline::Node(node) => &node.kind,
    };
    match node {
        EditInlineKind::SoftBreak | EditInlineKind::LineBreak => true,
        EditInlineKind::Text { text } => is_space(text),
        EditInlineKind::Emph { children }
        | EditInlineKind::Strong { children }
        | EditInlineKind::Strike { children }
        | EditInlineKind::Highlight { children }
        | EditInlineKind::Span { children, .. } => {
            !holds_spaces(node) && !children.is_empty() && children.iter().all(|n| is_blank(n, ix))
        }
        _ => false,
    }
}

fn text_node(span: Option<Span>, text: &str) -> EditInline {
    EditInline::Node(Box::new(EditInlineNode {
        span,
        kind: EditInlineKind::Text {
            text: text.to_string(),
        },
    }))
}

/// What a mark holds, or `None` for a node that isn't a mark. A page link's label and an image's alt text are names
/// rather than marked text.
fn children(kind: &mut EditInlineKind) -> Option<&mut Vec<EditInline>> {
    match kind {
        EditInlineKind::Emph { children }
        | EditInlineKind::Strong { children }
        | EditInlineKind::Strike { children }
        | EditInlineKind::Underline { children }
        | EditInlineKind::Highlight { children }
        | EditInlineKind::Link { children, .. }
        | EditInlineKind::Span { children, .. } => Some(children),
        _ => None,
    }
}
