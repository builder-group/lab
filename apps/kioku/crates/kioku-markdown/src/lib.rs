//! The grammar of a Kioku page's body: a page parsed into blocks and inline nodes with byte spans, and an edited
//! tree written back so that only what the person changed changes. Everything in Kioku reads and writes pages
//! through this crate: the index, `kioku mcp`, link rewriting and the editor. It does no I/O and keeps no state.
//!
//! - [`parse`] reads a page into a [`Document`]: its [`Frontmatter`], then a tree of [`Block`]s and [`Inline`]
//!   nodes, each with its [`Span`] in the page. [`frontmatter`] finds where the body starts without parsing it.
//! - [`extract`] collects a page's links, date mentions, headings and blocks by name, [`outline`] its headings
//!   and [`search_text`] its text without syntax.
//! - [`serialize`] writes the editor's tree, an [`EditDocument`], over the page it was read from, copying the bytes
//!   of everything the person didn't touch, and runs the write guard, [`check`], before it returns.
//! - [`parse_plain`] and [`serialize_plain`] read and write text whose only syntax is date mentions and page links,
//!   such as a property's value in frontmatter.
//! - [`anchored`], [`embeds`] and the edits beside them read and change what refers to a block: block anchors and
//!   embed blocks, as [`with_anchor`] adds an anchor and [`wrapped_in`] makes a synced block.
//!
//! ```
//! use kioku_markdown::{extract, parse, BlockKind};
//!
//! let page = "---\ntitle: Trip\n---\n- [ ] Pack for [[Lisbon]] @2026-12-02\n";
//! let document = parse(page);
//! assert!(matches!(document.blocks[0].kind, BlockKind::Item { .. }));
//!
//! let facts = extract(&document);
//! assert_eq!(facts.links[0].target, "Lisbon");
//! assert_eq!(facts.dates[0].span.of(page), "@2026-12-02");
//! ```
//!
//! Saving, as the editor does: blocks the person didn't touch are kept by their spans, and changed or new ones are
//! written out.
//!
//! ```
//! use kioku_markdown::{parse, serialize, EditDocument};
//!
//! let original = "# Plans\n\n- Tent\n- Stove\n";
//! let mut edit = EditDocument::untouched(&parse(original));
//! edit.blocks.push(serde_json::from_str(
//!     r#"{"type": "item", "list": "bullet", "task": false,
//!         "children": [{"type": "paragraph", "content": [{"type": "text", "text": "Matches"}]}]}"#,
//! )?);
//! let output = serialize(&edit, original)?;
//! assert_eq!(output.text, "# Plans\n\n- Tent\n- Stove\n- [ ] Matches\n");
//! # Ok::<(), Box<dyn std::error::Error>>(())
//! ```
//!
//! # How a page is read
//!
//! comrak decides the block structure: one parse, with the extensions the grammar uses, decides where every block
//! starts and ends, containers included, which are comrak's block directives. The crate interprets what comrak
//! made, such as a container's opening line, a fence's info string, attributes and anchors ending a lead text,
//! and the inline forms comrak doesn't know, and none of it moves a block's boundary.
//!
//! # Spans
//!
//! Spans are byte offsets `[start, end)` into the text as given, with a byte order mark, `\r\n` line endings and
//! tabs left in place; a lone `\r` ends a line, as in CommonMark. A block's span runs from its first byte, such as
//! a list item's marker or a quote's `>`, to the end of its last line, without the line ending, and its lines after
//! the first hold their containers' prefixes. Values such as a text node's `text` hold what the Markdown means,
//! with escapes and entities read; spans hold where it is. Bytes between sibling nodes, such as blank lines, belong to
//! no node, and [`serialize`] copies them from the original page. An empty line, [`Block::is_empty_line`], has an
//! empty span at the end of its blank line.
//!
//! # Depth
//!
//! The tree nests at most 100 levels: a quote, callout or inline node deeper than that is kept as its source, an
//! `html` block or a text node, and comrak opens no list or container that deep. A page link's label counts from
//! the link. So no walk over the tree runs out of stack, however deep a page nests, and [`edit_from_json`] reads an
//! edit tree as deep from JSON.
//!
//! # The grammar
//!
//! The body spec, `SPEC.md`, and what a reader also accepts from other tools, `COMPATIBILITY.md`, both beside this
//! crate, are normative. Blocks extend the grammar by name, never by syntax: a `:::name` container or a
//! ```` ```owner.name ```` fenced block becomes a generic node, and the crate gives no meaning to a name beyond the
//! spec's vocabulary in [`ATTRIBUTE_KEYS`] and [`COLORS`].

#![warn(missing_docs)]

mod ast;
mod attrs;
mod date;
mod edit;
mod error;
mod extract;
mod guard;
mod layout;
mod outline;
mod parse;
mod plain;
mod refer;
mod registry;
mod search;
mod serialize;
mod syntax;

pub use ast::{
    plain_text, walk, Align, Anchor, Attr, Attrs, Block, BlockKind, BlockName, Cell, Document,
    Frontmatter, Inline, InlineKind, LeadingHeading, Line, List, ListKind, Row, Span, SpanError,
    Task, Walk,
};
pub use date::TEMPLATE_TODAY;
pub use edit::{
    edit_from_json, EditAttrs, EditBlock, EditCell, EditDocument, EditFrontmatter, EditInline,
    EditInlineKind, EditInlineNode, EditKind, EditNode, EditRow, Keep,
};
pub use error::{GuardError, GuardErrorKind, NodeKind, SaveError, SerializeError, Unwritable};
pub use extract::{extract, DateMention, Extract, Heading, NamedBlock, PageLink};
pub use guard::check;
pub use outline::outline;
pub use parse::{frontmatter, parse, parse_inline};
pub use plain::{parse_plain, serialize_plain};
pub use refer::{
    anchor_ids, anchor_of, anchor_words, anchored, block_at, blocks_markdown, embed_of, embeds,
    is_anchor_id, replaced_by, shown_link, takes_anchor, unwrapped, with_anchor,
    with_anchors_renamed, with_fenced_text, without_anchors, without_block, without_blocks,
    wrapped_in, BlockEditError, Embed,
};
pub use registry::{canonical_entries, ATTRIBUTE_KEYS, COLORS};
pub use search::search_text;
pub use serialize::{
    attributes_text, serialize, serialize_inline, serialize_plainly, serialize_unchecked, Change,
    Output, Placed,
};
pub use syntax::{identity, is_identity, Identity};

/// The README's example, run as a doc test
#[cfg(doctest)]
#[doc = include_str!("../README.md")]
struct ReadmeDoctests;
