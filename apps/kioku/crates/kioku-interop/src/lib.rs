//! Brings other tools' notes into a Kioku workspace, written in the workspace format.
//!
//! - `stage`: what every source shares. An import writes its files into a staging folder, named and titled by
//!   `kioku-format`'s rules, and `Staged::move_in` moves them into the workspace at once, with the caller saving them
//!   as a version.
//! - `notion`: Notion's Markdown and CSV export, and with the `notion-api` feature its API.

pub mod notion;
pub mod stage;
