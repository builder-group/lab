//! The app's glue to `kioku-markdown`. The crate's API docs describe the tree, the edit tree and the write guard,
//! and its README how they fit together.
//!
//! - `commands`: the page editor's two calls, reading a page's body into the crate's tree and writing the editor's
//!   tree back over it. The trees cross as JSON text: the crate keeps its own serde types without specta, so it
//!   stays free of the app, and specta can't describe `serde_json::Value`. The window parses and types them in
//!   `src/modules/editor/markdown/`.

pub mod commands;
