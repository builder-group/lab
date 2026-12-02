//! `discarded.json` among Kioku's local records: what the newest Discards and Reverts overwrote, so the window's Undo
//! of one can put it back, also an outside change no other record keeps. The window holds the steps, see
//! docs/decisions/data-undo.md; this record only keeps their blobs, pinned like the trust record's by
//! `environment::keep`, and says how each comes back.

use crate::environment::keep;
use serde::{Deserialize, Serialize};
use std::path::Path;

const RECORD: &str = "discarded";

/// Copies kept, the newest, as many as the window's history keeps steps
const KEPT: usize = 100;

/// A file as a Discard or Revert found it before overwriting it
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Copy {
    pub path: String,
    /// Its blob, stored
    pub blob: String,
    /// It was a change made outside Kioku, which comes back waiting for review again
    pub is_outside: bool,
}

/// Keeps `copy`, dropping the oldest beyond what the window's history can still take back. The caller holds the lock.
pub fn keep(root: &Path, copy: Copy) -> Result<(), String> {
    let mut copies: Vec<Copy> = keep::read(root, RECORD)?;
    copies.retain(|c| *c != copy);
    copies.push(copy);
    let extra = copies.len().saturating_sub(KEPT);
    copies.drain(..extra);
    let blobs = copies.iter().map(|c| c.blob.clone()).collect();
    return keep::write(root, RECORD, &copies, blobs);
}

/// The copy of `path` that was `blob`, `None` when none is kept any more
pub fn find(root: &Path, path: &str, blob: &str) -> Result<Option<Copy>, String> {
    let copies: Vec<Copy> = keep::read(root, RECORD)?;
    return Ok(copies
        .into_iter()
        .rev()
        .find(|c| c.path == path && c.blob == blob));
}
