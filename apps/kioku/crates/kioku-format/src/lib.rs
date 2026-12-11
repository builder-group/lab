//! The rules of Kioku's workspace format that need no disk: how files are named, what a page's title is, which page
//! a link names, the format's versions, and how frontmatter and YAML change. Every writer that asks this crate, an
//! app, an agent's tool or an importer, names a file and edits a property alike. It does no I/O and keeps no state.
//!
//! The rules are the format's normative spec, `SPEC.md`, and how a reader takes other tools' files, `COMPATIBILITY.md`,
//! both beside this crate. A page's body is `kioku-markdown`'s, which this crate asks where frontmatter ends and
//! what a page's leading heading is.
//!
//! - [`apps`]: an app's manifest, `app.yaml`, its problems and permissions, and its blocks' bodies
//! - [`anchors`]: a new block anchor's id, unique in its page, and the anchor a link names
//! - [`names`]: what a path is, the name a title gets, how names compare and the first free name
//! - [`title`]: a page's title, its inline syntax and words, its aliases, and setting the title
//! - [`links`]: a link's target, which page it names, and the form a writer writes it in
//! - [`media`]: the files a page links by path, where its new files go and how it links them
//! - [`frontmatter`]: a page's properties, read and changed line by line
//! - [`yaml`]: YAML values as JSON, and strings written as YAML
//! - [`yaml_merge`]: the three-way merge of YAML entry by entry
//! - [`versions`]: the format's version, `format:` in `kioku.yaml`
//! - [`views`]: the layouts a database's view shows its rows in, and the block that shows one in a page
//! - [`database`]: `database.yaml`'s words and keys, option colors, and the writer of new entries
//! - [`dates`]: a date property's value as a row stores it
//! - [`layout`]: the names of the format's own files and folders
//! - [`order`]: a folder's `order:` list
//! - [`property_text`]: a text property's value, its mentions and links, and its words
//! - [`template`]: a template's variables, and its frontmatter read with them in it
//! - [`text`]: text compared without case or accents, as filters and option lists compare it
//!
//! ```
//! use kioku_format::{frontmatter, names, title};
//! use serde_json::{json, Map};
//!
//! // The file name a title gets, and the title written into a new page
//! assert_eq!(names::file_name("Q1: plan", names::NameStyle::Slug), "q1-plan");
//! let page = title::with_title("Beds go in after the frost.\n", "Q1: plan", true).unwrap();
//! assert_eq!(page, "---\ntitle: \"Q1: plan\"\n---\nBeds go in after the frost.\n");
//!
//! // A property set, every other byte kept
//! let set = Map::from_iter([("Status".to_string(), json!("Draft"))]);
//! let page = frontmatter::set(&page, &set, &[]).unwrap();
//! assert_eq!(title::read("q1-plan.md", &page).written, "Q1: plan");
//! assert_eq!(frontmatter::read(&page).unwrap()["Status"], json!("Draft"));
//! ```
//!
//! Properties are `serde_json` values, and the database writer takes `yaml-rust2`'s ordered values, re-exported as
//! [`yaml::Yaml`], so both crates are part of its API.

#![warn(missing_docs)]

pub mod anchors;
pub mod apps;
pub mod database;
pub mod dates;
pub mod frontmatter;
mod inline;
pub mod layout;
pub mod links;
pub mod media;
pub mod names;
pub mod order;
pub mod property_text;
pub mod template;
pub mod text;
pub mod title;
pub mod versions;
pub mod views;
pub mod yaml;
pub mod yaml_merge;

/// The README's examples, run as doc tests
#[cfg(doctest)]
#[doc = include_str!("../README.md")]
struct ReadmeDoctests;
