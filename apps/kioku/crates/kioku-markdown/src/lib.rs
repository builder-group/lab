//! Kioku's Markdown engine. Everything in Kioku reads pages through this crate: the index, MCP, link rewriting
//! and the editor. It does no I/O and keeps no state, so it builds for wasm32 as well as natively.
//!
//! - [`parse`] reads a page into a [`Document`]: frontmatter, then a tree of generic blocks and inline nodes, each
//!   with its byte span in the page
//! - [`extract`] collects what the index needs from a parsed page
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
//! The grammar is fixed: CommonMark and GFM, plus Kioku's forms (see the README). Blocks extend it by name, never by
//! syntax: a `:::name` directive or a ```` ```kioku-name ```` fence becomes a generic node, and the crate gives no
//! meaning to any name.
//!
//! TODO: Add `serialize`, which writes a tree back with the original bytes of every node the person didn't touch.

pub mod ast;
mod attrs;
mod date;
mod extract;
mod parse;

pub use ast::*;
pub use extract::{extract, plain_text, DateMention, Extract, Heading, Named, PageLink};
pub use parse::{parse, parse_inline};
