//! The rules of Kioku's workspace format that need no disk, window or app. Kioku's writers, `kioku mcp` and the
//! importers ask this crate how files are named, what a page's title is, which page a link names and how
//! frontmatter and YAML change, so they write alike.
//!
//! - [`names`]: what a path is, the name a title gets and how names compare
//! - [`title`]: a page's and a database's title and a page's aliases
//! - [`links`]: which page a page link names, and the form a writer writes it in
//! - [`layout`] and [`format`]: the format's own files and folders and their `$kioku:` tags
//! - [`versions`]: the format's families, their versions and the chain of migrations between them

//! - [`frontmatter`] and [`yaml`]: a page's properties, read and changed line by line
//! - [`yaml_merge`]: three-way merge of YAML entry by entry, for sync
//! - [`views`]: the layouts a database's view shows its rows in
//! - [`order`]: the sidebar's `order:` list
//!
//! ```
//! use kioku_format::{frontmatter, names, title};
//! use serde_json::{json, Map};
//!
//! assert_eq!(names::file_name("Q1: plan", names::NameStyle::Slug), "q1-plan");
//! assert_eq!(title::with_title("", "Q1: plan", true).unwrap(), "---\ntitle: \"Q1: plan\"\n---\n");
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
pub mod links;
pub mod names;
pub mod order;
pub mod title;
pub mod versions;
pub mod views;

pub mod yaml;
pub mod yaml_merge;
