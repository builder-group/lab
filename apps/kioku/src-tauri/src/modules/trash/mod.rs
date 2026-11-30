//! Trash: the pages and databases that are gone, newest first, and bringing one back.
//!
//! Nothing is moved anywhere when a page is deleted. Trash is read from what already keeps deleted files: git's
//! history for deletions saved in a version, and the trust record for deletions not in one yet, see "Deleted files"
//! in docs/versions-and-sync.md. A restore writes the files back through `pages::apply`, and Delete forever takes an
//! entry off this device's Trash, since history keeps every version. The reasons are in
//! docs/decisions/trash-from-history.md.

pub mod commands;
mod list;
pub mod record;
