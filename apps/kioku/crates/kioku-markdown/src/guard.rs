//! The write guard: [`check`] refuses a save that would change any block the person didn't change.
//!
//! [`serialize`](crate::serialize) runs it on what it writes, so a caller that saves through it is guarded. It
//! trusts nothing the serializer says beyond the changed ranges, and checks those too:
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

use crate::ast::{Block, BlockKind, Document, Inline, InlineKind, Span};
use crate::error::{GuardError, GuardErrorKind};
use crate::parse::parse;
use crate::serialize::Change;

/// Checks that `output` changes `original` only within `changes`: every other byte is the same, and every block
/// no change touches reads as the same block at the same bytes. [`serialize`](crate::serialize) runs it already;
/// call it on output from [`serialize_unchecked`](crate::serialize_unchecked) or from a writer of your own.
///
/// ```
/// use kioku_markdown::{check, BlockName, Change, GuardErrorKind, Span};
///
/// let original = "Pack the tent\n\nBuy matches\n";
/// // The first paragraph changed, at bytes 0..13 of both texts
/// let changes = [Change { original: Span::new(0, 13), output: Span::new(0, 14) }];
/// assert!(check(original, "Pack the stove\n\nBuy matches\n", &changes).is_ok());
///
/// // A change that opens a code block around the untouched paragraph is refused
/// let changes = [Change { original: Span::new(0, 13), output: Span::new(0, 17) }];
/// let error = check(original, "Pack the tent\n```\n\nBuy matches\n", &changes).unwrap_err();
/// assert_eq!(error.kind, GuardErrorKind::BlockJoined { block: BlockName::Paragraph });
/// assert_eq!(error.line, 3);
/// ```
///
/// # Errors
///
/// A [`GuardError`] with the first original bytes that would change and why.
pub fn check(original: &str, output: &str, changes: &[Change]) -> Result<(), GuardError> {
    check_parsed(original, &parse(original), output, &parse(output), changes)
}

/// [`check`] with both texts parsed already, as `serialize` has them
pub(crate) fn check_parsed(
    original: &str,
    before: &Document,
    output: &str,
    after: &Document,
    changes: &[Change],
) -> Result<(), GuardError> {
    // Counted on bytes, since a broken serializer's span may fall inside a character
    let error = |span: Span, kind: GuardErrorKind| {
        let before = &original.as_bytes()[..span.start.min(original.len())];
        // `\n`, and `\r` not before `\n`, end lines
        let line = before
            .iter()
            .enumerate()
            .filter(|&(i, &byte)| {
                byte == b'\n' || (byte == b'\r' && original.as_bytes().get(i + 1) != Some(&b'\n'))
            })
            .count()
            + 1;
        GuardError { span, line, kind }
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
            return Err(error(a, GuardErrorKind::InvalidChanges));
        }
        if a.start - o != b.start - p
            || original.as_bytes()[o..a.start] != output.as_bytes()[p..b.start]
        {
            return Err(error(Span::new(o, a.start), GuardErrorKind::BytesChanged));
        }
        o = a.end;
        p = b.end;
    }

    // 2. The blocks outside the changes
    let mut found: HashMap<Span, Vec<&Block>> = HashMap::new();
    index(&after.blocks, &mut found);
    let guard = Guard {
        changes,
        found: &found,
    };
    if let Some((span, kind)) = guard.compare(&before.blocks) {
        return Err(error(span, kind));
    }

    // 3. The frontmatter
    if let Some(front) = &before.frontmatter {
        let start = guard.map(front.span.start);
        let mapped = Span::new(start, start + front.span.len());
        if !guard.touched(front.span, false)
            && after.frontmatter.as_ref().map(|f| f.span) != Some(mapped)
        {
            return Err(error(front.span, GuardErrorKind::FrontmatterLost));
        }
    }
    Ok(())
}

/// The changes, which are in order and don't overlap, and the output's blocks by span
struct Guard<'a> {
    changes: &'a [Change],
    found: &'a HashMap<Span, Vec<&'a Block>>,
}

impl Guard<'_> {
    /// The first block that no change touches and that doesn't read the same in the output, with why
    fn compare(&self, blocks: &[Block]) -> Option<(Span, GuardErrorKind)> {
        for block in blocks {
            if block.span.is_empty() {
                continue;
            }
            let holds = has_children(block);
            if self.touched(block.span, holds) {
                if let Some(found) = self.compare(block.children()) {
                    return Some(found);
                }
                continue;
            }
            let start = self.map(block.span.start);
            let span = Span::new(start, start + block.span.len());
            let expected = normalized(block);
            let candidates = self.found.get(&span);
            if candidates
                .is_some_and(|candidates| candidates.iter().any(|b| normalized(b) == expected))
            {
                continue;
            }
            let was = block.kind.name();
            let kind = match candidates {
                Some(candidates) => GuardErrorKind::BlockChanged {
                    was,
                    now: candidates[0].kind.name(),
                },
                None => GuardErrorKind::BlockJoined { block: was },
            };
            return Some((block.span, kind));
        }
        None
    }

    /// Where an original byte offset outside the changes is in the output
    fn map(&self, at: usize) -> usize {
        let before = self.changes.partition_point(|c| c.original.end <= at);
        match before.checked_sub(1).map(|i| self.changes[i]) {
            Some(change) => at - change.original.end + change.output.end,
            None => at,
        }
    }

    /// Whether a change touches a block: overlaps it, inserts inside it, or for a container starts at its end
    fn touched(&self, block: Span, container: bool) -> bool {
        let first = self
            .changes
            .partition_point(|c| c.original.end < block.start);
        self.changes[first..]
            .iter()
            .take_while(|c| c.original.start <= block.end)
            .any(|c| touches(c.original, block, container))
    }
}

fn touches(change: Span, block: Span, container: bool) -> bool {
    let overlaps = if change.start == change.end {
        block.start < change.start && change.start < block.end
    } else {
        change.start < block.end && change.end > block.start
    };
    overlaps || (container && change.start == block.end)
}

/// Whether a block holds blocks: an item, a quote, a callout or a container, also when it holds none now
fn has_children(block: &Block) -> bool {
    matches!(
        block.kind,
        BlockKind::Item { .. }
            | BlockKind::Quote { .. }
            | BlockKind::Callout { .. }
            | BlockKind::Container { .. }
    )
}

fn index<'a>(blocks: &'a [Block], out: &mut HashMap<Span, Vec<&'a Block>>) {
    for block in blocks {
        out.entry(block.span).or_default().push(block);
        index(block.children(), out);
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
        | BlockKind::Container {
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
        | BlockKind::FencedBlock {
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
