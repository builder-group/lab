//! The app's glue to `kioku-markdown`. The crate's API docs describe the tree, the edit tree and the write guard,
//! and its README how they fit together.
//!
//! - `commands`: the page editor's two calls, reading a page's body into the crate's tree and writing the editor's
//!   tree back over it. The trees cross as JSON text, since the app's bindings hold one type per Rust type and the
//!   trees read differently from how they are written; their types, as serde writes and reads them, are generated
//!   into `src/modules/editor/markdown/ast.gen.ts` by `commands`' `export_bindings_of_the_engine`.

pub mod commands;
