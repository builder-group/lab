//! The errors of writing a page: [`SerializeError`] when the edit tree can't be written, [`GuardError`] when the
//! write guard refuses what was written, and [`SaveError`], either of them, from [`serialize`](crate::serialize).
//! Their `Display` is neutral English for logs; the words a person reads belong to the caller.

use std::fmt;

use crate::ast::{BlockName, Span};

/// Why [`serialize`](crate::serialize) or [`serialize_unchecked`](crate::serialize_unchecked) can't write an edit
/// tree. Nothing is written.
#[non_exhaustive]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SerializeError {
    /// A kept node or a written node's origin isn't a node of the page as it was read
    UnknownSpan {
        /// What the span should have named
        node: NodeKind,
        /// The span as given
        span: Span,
    },
    /// A block names the same origin as a block it is in, which can't both have been read as one block
    NestedOrigin {
        /// The origin named twice
        span: Span,
    },
    /// A node can't be written so that it reads back as itself
    Unwritable(Unwritable),
    /// The output doesn't read as the places the answer would give, so a save that keeps them would name nodes
    /// that aren't there
    Misplaced {
        /// What the place is of
        node: NodeKind,
        /// The place in the output
        span: Span,
    },
}

/// The kind of node a span of the edit tree names
#[non_exhaustive]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum NodeKind {
    /// The frontmatter
    Frontmatter,
    /// A block
    Block,
    /// An inline node
    Inline,
    /// A table's row
    TableRow,
    /// A table row's cell
    TableCell,
}

impl fmt::Display for NodeKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            NodeKind::Frontmatter => "frontmatter",
            NodeKind::Block => "block",
            NodeKind::Inline => "inline node",
            NodeKind::TableRow => "table row",
            NodeKind::TableCell => "table cell",
        })
    }
}

/// A node that can't be written so that it reads back as itself, by the spec's escaping rules
#[non_exhaustive]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Unwritable {
    /// A heading's level isn't 1 to 6
    HeadingLevel {
        /// The level as given
        level: u8,
    },
    /// A block anchor's id isn't one, see the spec's section 8.4
    AnchorId {
        /// The id as given
        id: String,
    },
    /// A page link's target or heading holds `]]`, `|`, `#` or a line ending
    PageLinkTarget {
        /// The target as given
        target: String,
    },
    /// A date mention's value isn't a date, or the mention would follow a letter or digit
    DateMention {
        /// The value as given, without the `@`
        value: String,
    },
    /// Inline math with spaces at its ends or a `$` in it
    InlineMath {
        /// The math as given
        text: String,
    },
    /// Inline math over lines where only one line fits, such as in a heading
    InlineMathLines {
        /// The math as given
        text: String,
    },
    /// Math over lines of a paragraph with a line that would start a block, such as `$$` alone
    MathLineStartsBlock {
        /// The math as given
        text: String,
    },
    /// A math block with a `$$` line inside
    MathBlockFence,
    /// A code block's info string holds a line ending
    CodeInfoLineEnding,
    /// A container's name isn't an identity, see the spec's section 9.2
    ContainerName {
        /// The name as given
        name: String,
    },
    /// A fenced block's name isn't one of Kioku's identities, see the spec's section 9.6
    FencedBlockName {
        /// The name as given
        name: String,
    },
    /// A table without a header row or without a column
    TableWithoutHeader,
    /// A table row with more cells than the header has columns
    TableRowTooWide {
        /// The row's cells
        cells: usize,
        /// The header's columns
        columns: usize,
    },
    /// Attributes without any entry
    EmptyAttributes,
    /// An attribute key that isn't an identifier
    AttributeKey {
        /// The key as given
        key: String,
    },
    /// An attribute value holding a line ending
    AttributeValue {
        /// The value's key
        key: String,
    },
    /// An attribute id or class that isn't an identifier
    AttributeName {
        /// The id or class as given
        name: String,
    },
    /// A list item or quote and its first block each have attributes or an anchor, which would end the same line
    LeadOnHolderAndChild,
    /// A list item or quote has attributes or an anchor but no first paragraph whose line they could end
    LeadWithoutParagraph,
    /// A node plain text has no form for, which holds only text, date mentions and page links
    InlineInPlain,
}

impl fmt::Display for Unwritable {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Unwritable::HeadingLevel { level } => {
                write!(f, "a heading of level {level}, which isn't 1 to 6")
            }
            Unwritable::AnchorId { id } => {
                write!(f, "the anchor {id:?}, which isn't an anchor's id")
            }
            Unwritable::PageLinkTarget { target } => {
                write!(f, "a page link to {target:?}, which can't stand in `[[…]]`")
            }
            Unwritable::DateMention { value } => {
                write!(
                    f,
                    "the date mention @{value}, which wouldn't read as one there"
                )
            }
            Unwritable::InlineMath { text } => {
                write!(f, "the math {text:?}, which can't stand between `$`s")
            }
            Unwritable::InlineMathLines { text } => {
                write!(
                    f,
                    "the math {text:?}, which runs over lines where only one fits"
                )
            }
            Unwritable::MathLineStartsBlock { text } => {
                write!(f, "the math {text:?}, a line of which would start a block")
            }
            Unwritable::MathBlockFence => f.write_str("a math block with a `$$` line inside"),
            Unwritable::CodeInfoLineEnding => {
                f.write_str("a code block whose info string holds a line ending")
            }
            Unwritable::ContainerName { name } => {
                write!(f, "a container named {name:?}, which isn't an identity")
            }
            Unwritable::FencedBlockName { name } => {
                write!(f, "a fenced block named {name:?}, which would read as code")
            }
            Unwritable::TableWithoutHeader => {
                f.write_str("a table without a header row or a column")
            }
            Unwritable::TableRowTooWide { cells, columns } => {
                write!(
                    f,
                    "a table row of {cells} cells under a header of {columns}"
                )
            }
            Unwritable::EmptyAttributes => f.write_str("attributes without an entry"),
            Unwritable::AttributeKey { key } => {
                write!(f, "the attribute key {key:?}, which isn't an identifier")
            }
            Unwritable::AttributeValue { key } => {
                write!(
                    f,
                    "the value of the attribute {key}, which holds a line ending"
                )
            }
            Unwritable::AttributeName { name } => {
                write!(
                    f,
                    "the attribute id or class {name:?}, which isn't an identifier"
                )
            }
            Unwritable::LeadOnHolderAndChild => {
                f.write_str("attributes on both a list item or quote and its first block")
            }
            Unwritable::LeadWithoutParagraph => f.write_str(
                "attributes on a list item or quote whose first block isn't a paragraph",
            ),
            Unwritable::InlineInPlain => {
                f.write_str("plain text with a node other than text, a date mention or a page link")
            }
        }
    }
}

impl fmt::Display for SerializeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SerializeError::UnknownSpan { node, span } => write!(
                f,
                "the {node} at {}..{} isn't a node of the page as it was read",
                span.start, span.end
            ),
            SerializeError::NestedOrigin { span } => write!(
                f,
                "the block at {}..{} is the origin of both a block and a block inside it",
                span.start, span.end
            ),
            SerializeError::Unwritable(what) => write!(f, "can't write {what}"),
            SerializeError::Misplaced { node, span } => write!(
                f,
                "the output doesn't read as a {node} at {}..{}, where the answer places one",
                span.start, span.end
            ),
        }
    }
}

impl std::error::Error for SerializeError {}

impl From<Unwritable> for SerializeError {
    fn from(what: Unwritable) -> SerializeError {
        SerializeError::Unwritable(what)
    }
}

/// The write guard's refusal, from [`check`](crate::check): the output would change bytes or a block that no
/// change touched
#[non_exhaustive]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GuardError {
    /// The original bytes that would change
    pub span: Span,
    /// Their 1-based line in the original
    pub line: usize,
    /// What would change
    pub kind: GuardErrorKind,
}

/// What the write guard found would change
#[non_exhaustive]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GuardErrorKind {
    /// The changed ranges are out of order or out of bounds
    InvalidChanges,
    /// Bytes outside the changed ranges differ
    BytesChanged,
    /// A block nobody changed would read as another block at the same bytes
    BlockChanged {
        /// The block in the original
        was: BlockName,
        /// What it would read as
        now: BlockName,
    },
    /// A block nobody changed would join or split with the blocks around it
    BlockJoined {
        /// The block in the original
        block: BlockName,
    },
    /// Frontmatter nobody changed would no longer read as frontmatter
    FrontmatterLost,
}

impl fmt::Display for GuardErrorKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            GuardErrorKind::InvalidChanges => {
                f.write_str("the changed ranges are out of order or out of bounds")
            }
            GuardErrorKind::BytesChanged => f.write_str("bytes outside the changed ranges differ"),
            GuardErrorKind::BlockChanged { was, now } => {
                write!(
                    f,
                    "the {was} nobody changed would read as a different {now}"
                )
            }
            GuardErrorKind::BlockJoined { block } => {
                write!(
                    f,
                    "the {block} nobody changed would join or split with what's around it"
                )
            }
            GuardErrorKind::FrontmatterLost => {
                f.write_str("the frontmatter would no longer read as frontmatter")
            }
        }
    }
}

impl fmt::Display for GuardError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "refused to save, line {}: {}", self.line, self.kind)
    }
}

impl std::error::Error for GuardError {}

/// Why [`serialize`](crate::serialize) wrote nothing: the tree can't be written, or the write guard refused what
/// would have been written
#[non_exhaustive]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SaveError {
    /// The edit tree can't be written
    Serialize(SerializeError),
    /// The write guard refused the output, which would change something nobody changed: a bug of the writer
    Refused(GuardError),
}

impl fmt::Display for SaveError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SaveError::Serialize(error) => error.fmt(f),
            SaveError::Refused(error) => error.fmt(f),
        }
    }
}

// Its `Display` is its error's, so the error isn't its source too
impl std::error::Error for SaveError {}

impl From<SerializeError> for SaveError {
    fn from(error: SerializeError) -> SaveError {
        SaveError::Serialize(error)
    }
}

impl From<GuardError> for SaveError {
    fn from(error: GuardError) -> SaveError {
        SaveError::Refused(error)
    }
}
