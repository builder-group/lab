//! The write guard: [`check`] refuses a save that would change any block the person didn't change.
//!
//! The save path calls it on every write, after [`serialize`](crate::serialize) and before the file is written:
//!
//! ```
//! # let original = "# Plans\n\nPack the tent\n";
//! # let edit = kioku_markdown::EditDocument::untouched(&kioku_markdown::parse(original));
//! let output = kioku_markdown::serialize(&edit, original)?;
//! kioku_markdown::check(original, &output.text, &output.changes)?;
//! // Only now write `output.text`
//! # Ok::<(), Box<dyn std::error::Error>>(())
//! ```
//!
//! It trusts nothing the serializer says beyond the changed ranges, and checks those too:
//!
//! 1. Every byte outside the changed ranges must be the same byte, in the same order.
//! 2. Both texts are parsed. Every block of the original, at any depth, that no changed range touches must
//!    parse to the same block in the output, at the same bytes. A block a change touches isn't compared, but its
//!    child blocks are. A container also counts as touched by a change right after its end, which may have
//!    added a child to it.
//! 3. The frontmatter, when untouched, must still be frontmatter.
//!
//! So a serializer bug that joins a kept paragraph to a new line, drops a blank line before a list, breaks a
//! link reference definition or closes a toggle early is refused. It costs two parses, a few milliseconds for
//! the longest pages.

use std::collections::HashMap;
use std::fmt;

use crate::ast::{Block, BlockKind, Inline, InlineKind, Span};
use crate::parse::parse;
use crate::serialize::Change;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GuardError {
    /// The original bytes that would change
    pub span: Span,
    /// Their 1-based line in the original
    pub line: usize,
    pub message: String,
}

impl fmt::Display for GuardError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "refused to save, line {}: {}", self.line, self.message)
    }
}

impl std::error::Error for GuardError {}

/// Checks that `output` changes `original` only within `changes`; see the module documentation
pub fn check(original: &str, output: &str, changes: &[Change]) -> Result<(), GuardError> {
    // Counted on bytes, since a broken serializer's span may fall inside a character
    let error = |span: Span, message: String| GuardError {
        span,
        line: {
            let before = &original.as_bytes()[..span.start.min(original.len())];
            // `\n`, and `\r` not before `\n`, end lines
            before
                .iter()
                .enumerate()
                .filter(|&(i, &byte)| {
                    byte == b'\n'
                        || (byte == b'\r' && original.as_bytes().get(i + 1) != Some(&b'\n'))
                })
                .count()
                + 1
        },
        message,
    };
    // 1. The bytes outside the changes
    let (mut o, mut p) = (0, 0);
    for change in changes.iter().chain(std::iter::once(&Change {
        original: Span::new(original.len(), original.len()),
        output: Span::new(output.len(), output.len()),
    })) {
        let Change {
            original: a,
            output: b,
        } = *change;
        if a.start < o
            || b.start < p
            || a.end < a.start
            || b.end < b.start
            || a.end > original.len()
            || b.end > output.len()
        {
            return Err(error(
                a,
                "the changed ranges are out of order or out of bounds".into(),
            ));
        }
        if a.start - o != b.start - p
            || original.as_bytes()[o..a.start] != output.as_bytes()[p..b.start]
        {
            return Err(error(
                Span::new(o, a.start),
                "bytes outside the changed ranges differ".into(),
            ));
        }
        o = a.end;
        p = b.end;
    }

    // 2. The blocks outside the changes
    let before = parse(original);
    let after = parse(output);
    let mut found: HashMap<Span, Vec<&Block>> = HashMap::new();
    index(&after.blocks, &mut found);
    let map = |at: usize| {
        let mut delta: isize = 0;
        for change in changes {
            if change.original.end <= at {
                delta = change.output.end as isize - change.original.end as isize;
            } else {
                break;
            }
        }
        (at as isize + delta) as usize
    };
    compare(&before.blocks, changes, &found, &map, &|span, message| {
        error(span, message)
    })?;

    // 3. The frontmatter
    if let Some(front) = &before.frontmatter {
        let touched = changes
            .iter()
            .any(|c| touches(c.original, front.span, false));
        let mapped = Span::new(
            map(front.span.start),
            map(front.span.start) + front.span.len(),
        );
        if !touched && after.frontmatter.as_ref().map(|f| f.span) != Some(mapped) {
            return Err(error(
                front.span,
                "the frontmatter no longer reads as frontmatter".into(),
            ));
        }
    }
    Ok(())
}

fn compare(
    blocks: &[Block],
    changes: &[Change],
    found: &HashMap<Span, Vec<&Block>>,
    map: &dyn Fn(usize) -> usize,
    error: &dyn Fn(Span, String) -> GuardError,
) -> Result<(), GuardError> {
    for block in blocks {
        if block.span.is_empty() {
            continue;
        }
        let children = children(block);
        if changes
            .iter()
            .any(|c| touches(c.original, block.span, children.is_some()))
        {
            if let Some(children) = children {
                compare(children, changes, found, map, error)?;
            }
            continue;
        }
        let start = map(block.span.start);
        let span = Span::new(start, start + block.span.len());
        let expected = normalized(block);
        let same = found
            .get(&span)
            .is_some_and(|candidates| candidates.iter().any(|b| normalized(b) == expected));
        if !same {
            let what = kind_name(&block.kind);
            let message = match found.get(&span) {
                Some(candidates) => format!(
                    "the {what} the person didn't change would read as a different {}",
                    kind_name(&candidates[0].kind)
                ),
                None => format!(
                    "the {what} the person didn't change would join or split with what's around it"
                ),
            };
            return Err(error(block.span, message));
        }
    }
    Ok(())
}

/// Whether a change touches a block: overlaps it, inserts inside it, or for a container starts at its end
fn touches(change: Span, block: Span, container: bool) -> bool {
    let overlaps = if change.start == change.end {
        block.start < change.start && change.start < block.end
    } else {
        change.start < block.end && change.end > block.start
    };
    overlaps || (container && change.start == block.end)
}

fn children(block: &Block) -> Option<&[Block]> {
    match &block.kind {
        BlockKind::Item { children, .. }
        | BlockKind::Quote { children, .. }
        | BlockKind::Callout { children, .. }
        | BlockKind::Directive { children, .. } => Some(children),
        _ => None,
    }
}

fn index<'a>(blocks: &'a [Block], out: &mut HashMap<Span, Vec<&'a Block>>) {
    for block in blocks {
        out.entry(block.span).or_default().push(block);
        if let Some(children) = children(block) {
            index(children, out);
        }
    }
}

fn kind_name(kind: &BlockKind) -> &'static str {
    match kind {
        BlockKind::Paragraph { .. } => "paragraph",
        BlockKind::Heading { .. } => "heading",
        BlockKind::Item { .. } => "list item",
        BlockKind::Quote { .. } => "quote",
        BlockKind::Callout { .. } => "callout",
        BlockKind::Directive { .. } => "container",
        BlockKind::Code { .. } => "code block",
        BlockKind::Fence { .. } => "fence",
        BlockKind::Math { .. } => "math block",
        BlockKind::Table { .. } => "table",
        BlockKind::Rule => "divider",
        BlockKind::Html { .. } => "HTML block",
        BlockKind::Comment { .. } => "comment",
        BlockKind::Footnote { .. } => "footnote definition",
        BlockKind::Definition { .. } => "link reference definition",
        BlockKind::AnchorLine { .. } => "anchor line",
    }
}

/// The block without spans, and without what depends on the blocks around it: the list's span, start and
/// tightness, and an item's lead, which changes when it moves out of a list indented further, as Notion's
pub(crate) fn normalized(block: &Block) -> Block {
    let mut block = block.clone();
    strip_block(&mut block);
    block
}

fn strip_block(block: &mut Block) {
    block.span = Span::default();
    match &mut block.kind {
        BlockKind::Paragraph {
            content,
            attrs,
            anchor,
        }
        | BlockKind::Heading {
            content,
            attrs,
            anchor,
            ..
        } => {
            strip_inlines(content);
            strip_tail(attrs, anchor);
        }
        BlockKind::Item {
            list,
            marker,
            task,
            lead,
            attrs,
            anchor,
            children,
            ..
        } => {
            strip_tail(attrs, anchor);
            *lead = 0;
            list.span = Span::default();
            list.start = None;
            list.tight = true;
            *marker = Span::default();
            if let Some(task) = task {
                task.span = Span::default();
            }
            children.iter_mut().for_each(strip_block);
        }
        BlockKind::Quote {
            attrs,
            anchor,
            children,
        } => {
            strip_tail(attrs, anchor);
            children.iter_mut().for_each(strip_block);
        }
        BlockKind::Callout {
            title,
            attrs,
            anchor,
            children,
            ..
        }
        | BlockKind::Directive {
            title,
            attrs,
            anchor,
            children,
            ..
        } => {
            if let Some(title) = title {
                title.span = Span::default();
                strip_inlines(&mut title.content);
            }
            strip_tail(attrs, anchor);
            children.iter_mut().for_each(strip_block);
        }
        BlockKind::Code {
            source,
            attrs,
            anchor,
            ..
        }
        | BlockKind::Fence {
            source,
            attrs,
            anchor,
            ..
        } => {
            *source = Span::default();
            strip_tail(attrs, anchor);
        }
        BlockKind::Math { source, .. } => *source = Span::default(),
        BlockKind::Table { rows, .. } => {
            for row in rows {
                row.span = Span::default();
                for cell in &mut row.cells {
                    cell.span = Span::default();
                    strip_inlines(&mut cell.content);
                }
            }
        }
        BlockKind::Rule
        | BlockKind::Html { .. }
        | BlockKind::Comment { .. }
        | BlockKind::Footnote { .. }
        | BlockKind::Definition { .. }
        | BlockKind::AnchorLine { .. } => {}
    }
}

fn strip_tail(attrs: &mut Option<crate::ast::Attrs>, anchor: &mut Option<crate::ast::Anchor>) {
    if let Some(attrs) = attrs {
        attrs.span = Span::default();
    }
    if let Some(anchor) = anchor {
        anchor.span = Span::default();
    }
}

fn strip_inlines(nodes: &mut [Inline]) {
    for node in nodes {
        node.span = Span::default();
        match &mut node.kind {
            InlineKind::Span { attrs, children } => {
                attrs.span = Span::default();
                strip_inlines(children);
            }
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::WikiLink { children, .. } => strip_inlines(children),
            _ => {}
        }
    }
}
