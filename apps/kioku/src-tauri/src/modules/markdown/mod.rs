//! The page editor's two calls into `kioku-markdown`: reading a page's body into the crate's tree, and writing the
//! editor's tree back over it. See `crates/kioku-markdown/README.md` for both shapes and the write guard.
//!
//! The trees cross as JSON text: the crate keeps its own serde types without specta, so it stays free of the app, and
//! specta can't describe `serde_json::Value`. The window parses and types them in `src/modules/editor/markdown/`.

pub mod commands;
