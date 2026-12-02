//! Brings other tools' notes into a Kioku workspace, written in the workspace format.
//!
//! - [`stage`]: what every source shares. An import writes its files into a staging folder, named and titled by
//!   `kioku-format`'s rules, and [`stage::Staged::move_in`] moves them into the workspace at once, with the caller
//!   saving them as a version.
//! - [`notion`]: Notion's Markdown and CSV export, and with the `notion-api` feature its API.
//!
//! ```
//! use kioku_interop::notion::export;
//! use std::path::Path;
//!
//! let dir = tempfile::tempdir().unwrap();
//! let root = dir.path().join("workspace");
//! std::fs::create_dir(&root).unwrap();
//! let local_dir = dir.path().join("local");
//! let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/e2e/fixtures/notion-export");
//!
//! let staged = export::stage(&root, &local_dir, &source, &|_| {}).unwrap();
//! let summary = staged.move_in(&root, |_paths| Ok(())).unwrap();
//!
//! assert_eq!(summary.report, "imported-from-notion.md");
//! let health = std::fs::read_to_string(root.join("life-hub/pillars/health.md")).unwrap();
//! assert!(health.starts_with("---\ntitle: Health\n"));
//! ```

#![warn(missing_docs)]

mod error;
pub mod notion;
pub mod stage;

pub use error::{ImportError, Phase};
