//! The rules of Kioku's workspace format that need no disk, window or app. Kioku's writers, `kioku mcp` and the
//! importers ask this crate how files are named and how frontmatter and YAML change, so they write alike.
//!
//! - [`names`]: what a path is and the name a title gets
//! - [`layout`] and [`format`]: the format's own files and their `kioku:` format tags
//! - [`frontmatter`] and [`yaml`]: a page's properties, read and changed line by line
//! - [`yaml_merge`]: three-way merge of YAML entry by entry, for sync
//! - [`order`]: the sidebar's `order:` list
//!
//! ```
//! use kioku_format::{frontmatter, names};
//! use serde_json::{json, Map};
//!
//! assert_eq!(names::file_name("Q1: plan"), "Q1\u{A789} plan");
//! assert_eq!(names::companion("Trips.md", false).as_deref(), Some("Trips"));
//!
//! let page = "---\nStatus: Draft # by hand\nTags: [a, b]\n---\nBody\n";
//! let mut set = Map::new();
//! set.insert("Status".into(), json!("Done"));
//! let changed = frontmatter::set(page, &set, &[]).unwrap();
//! assert_eq!(changed, "---\nStatus: Done # by hand\nTags: [a, b]\n---\nBody\n");
//! ```

pub mod format;
pub mod frontmatter;
pub mod layout;
pub mod names;
pub mod order;
pub mod yaml;
pub mod yaml_merge;
