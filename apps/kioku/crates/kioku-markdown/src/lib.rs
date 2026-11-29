//! Kioku's Markdown engine. Everything in Kioku reads and writes pages through this crate: the index, MCP, link
//! rewriting and the editor. It does no I/O and keeps no state, so it builds for wasm32 as well as natively.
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
//! assert_eq!(&text[span.0..span.1], "@2026-12-02");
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
//! The grammar is fixed: CommonMark and GFM, plus Kioku's forms (see the README). Blocks extend it by name, never by
//! syntax: a `:::name` directive or a ```` ```kioku-name ```` fence becomes a generic node, and the crate gives no
//! meaning to any name.

pub mod ast;
mod attrs;
mod date;
pub mod edit;
mod extract;
mod guard;
mod layout;
mod parse;
mod serialize;
mod text;

pub use ast::*;
pub use edit::*;
pub use extract::{extract, plain_text, DateMention, Extract, Heading, Named, PageLink};
pub use guard::{check, GuardError};
pub use parse::{parse, parse_inline};
pub use serialize::{serialize, Change, Output, Placed, SerializeError};
pub use text::{outline, search_text};
