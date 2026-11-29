//! The app's glue to `kioku-markdown`. See `crates/kioku-markdown/README.md` for the tree, the edit tree and the write
//! guard.
//!
//! - `commands`: the page editor's two calls, reading a page's body into the crate's tree and writing the editor's
//!   tree back over it. The trees cross as JSON text: the crate keeps its own serde types without specta, so it
//!   stays free of the app, and specta can't describe `serde_json::Value`. The window parses and types them in
//!   `src/modules/editor/markdown/`.
//! - `toggles`: turning blocks into `:::toggle` through the crate's writer, for the Notion import and for converting
//!   HTML toggles.
//! - `convert`: `kioku convert-toggles`, which converts a workspace's HTML toggles as the person's edit.

pub mod commands;
pub mod convert;
pub mod toggles;
