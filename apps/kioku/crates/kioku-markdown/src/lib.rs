//! Kioku's Markdown engine. Everything in Kioku reads and writes pages through this crate: the index, MCP, link
//! rewriting and the editor. It does no I/O and keeps no state.
//!
//! - [`parse`] reads a page into a [`Document`]: frontmatter, then a tree of generic blocks and inline nodes, each
//!   with its byte span in the page
//! - [`extract`] collects what the index needs from a parsed page, and [`outline`] and [`search_text`] what a reader
//!   sees of it
//! - [`serialize`] writes the editor's tree, an [`EditDocument`], back over the page it was read from, copying the
//!   bytes of everything the person didn't touch
//! - [`check`], the write guard, refuses a save that would change a block the person didn't change
//!
//! ```
//! let text = "- [ ] Pack for [[Lisbon]] @2026-12-02\n";
//! let document = kioku_markdown::parse(text);
//! let facts = kioku_markdown::extract(&document);
//!
//! assert_eq!(facts.links[0].target, "Lisbon");
//! let span = facts.dates[0].span;
//! assert_eq!(&text[span.start..span.end], "@2026-12-02");
//! ```
//!
//! Saving, as the save path does it:
//!
//! ```
//! let original = "# Plans\n\n- Tent\n- Stove\n";
//! let document = kioku_markdown::parse(original);
//! let mut edit = kioku_markdown::EditDocument::untouched(&document);
//! // The person added a to-do after the list
//! edit.blocks.push(serde_json::from_str(
//!     r#"{"type": "item", "list": "bullet", "task": false,
//!         "children": [{"type": "paragraph", "content": [{"type": "text", "text": "Matches"}]}]}"#,
//! )?);
//! let output = kioku_markdown::serialize(&edit, original)?;
//! kioku_markdown::check(original, &output.text, &output.changes)?;
//! assert_eq!(output.text, "# Plans\n\n- Tent\n- Stove\n- [ ] Matches\n");
//! # Ok::<(), Box<dyn std::error::Error>>(())
//! ```
//!
//! The grammar is fixed by the body spec, `SPEC.md`: CommonMark and GFM, plus Kioku's forms, and what a reader also
//! accepts from other tools by `COMPATIBILITY.md`. Blocks extend it by
//! name, never by syntax: a `:::name` container or a ```` ```kioku-name@1 ```` fenced block becomes a generic node,
//! and the crate gives no meaning to a name beyond the spec's vocabulary in [`ATTRIBUTE_KEYS`] and [`FENCES`].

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
mod registry;
mod search;
mod serialize;
mod syntax;

pub use ast::{
    plain_text, walk, Align, Anchor, Attr, Attrs, Block, BlockKind, BlockName, Cell, Document,
    Frontmatter, Inline, InlineKind, LeadingHeading, Line, List, ListKind, Row, Span, SpanError,
    Task, Walk,
};
pub use edit::{
    EditAttrs, EditBlock, EditCell, EditDocument, EditFrontmatter, EditInline, EditInlineKind,
    EditInlineNode, EditKind, EditNode, EditRow, Keep,
};
pub use error::{GuardError, GuardErrorKind, NodeKind, SaveError, SerializeError, Unwritable};
pub use extract::{extract, DateMention, Extract, Heading, NamedBlock, PageLink};
pub use guard::check;
pub use outline::outline;
pub use parse::{frontmatter, parse, parse_inline};
pub use registry::{canonical_entries, fence_version, ATTRIBUTE_KEYS, COLORS, FENCES};
pub use search::search_text;
pub use serialize::{serialize, serialize_unchecked, Change, Output, Placed};
