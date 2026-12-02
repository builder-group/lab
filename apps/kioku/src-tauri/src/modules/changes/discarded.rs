//! `discarded.json` among Kioku's local records: what the newest Discards and Reverts overwrote or removed, so the
//! window's Undo of one can put it back. The window holds the steps, see docs/decisions/data-undo.md; this record
//! only keeps each file as the discard found it, its blob and its records, pinned like the trust record's by
//! `environment::keep`.

use crate::environment::keep;
use crate::modules::files::trust;
use crate::modules::history::agent_edits::{self, Attribution};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::Path;

const RECORD: &str = "discarded";

/// Copies kept, the newest, as many as the window's history keeps steps
const KEPT: usize = 100;

/// A file as a Discard or Revert found it before changing it, with what Kioku knew of it, so its Undo puts back the
/// file and who made its change alike
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Copy {
    /// Where the Undo puts it back: where the discard left the file
    pub path: String,
    /// Its blob, stored; `None` when there was no file, a deletion the discard brought back
    pub blob: Option<String>,
    /// Its entry in the trust record (`files::trust`)
    #[serde(default)]
    pub trusted: Option<String>,
    /// Its credits, agents' and Outside Kioku's (`history::agent_edits`)
    #[serde(default)]
    pub credits: Vec<Attribution>,
}

impl Copy {
    /// The file at `found_at`, `blob` its blob id or `None` for no file, with its records there, as a copy at `path`,
    /// where the discard leaves it. Taken before the discard changes the records, with outside changes credited.
    pub fn of(
        root: &Path,
        found_at: &str,
        path: &str,
        blob: Option<String>,
    ) -> Result<Copy, String> {
        return Ok(Copy {
            path: path.to_string(),
            blob,
            trusted: trust::entry(root, found_at)?,
            credits: agent_edits::attribution(root)?
                .remove(found_at)
                .unwrap_or_default(),
        });
    }
}

/// Keeps `copy`, dropping the oldest beyond what the window's history can still take back. The caller holds the lock.
pub fn keep(root: &Path, copy: Copy) -> Result<(), String> {
    let mut copies: Vec<Copy> = keep::read(root, RECORD)?;
    copies.retain(|c| *c != copy);
    copies.push(copy);
    let extra = copies.len().saturating_sub(KEPT);
    copies.drain(..extra);
    let mut blobs = BTreeSet::new();
    for copy in &copies {
        blobs.extend(copy.blob.clone());
        blobs.extend(
            copy.trusted
                .as_deref()
                .map(trust::entry_blobs)
                .unwrap_or_default(),
        );
        blobs.extend(copy.credits.iter().flat_map(Attribution::blobs));
    }
    return keep::write(root, RECORD, &copies, blobs);
}

/// The newest copy of `path` that was `blob`, `None` for no file, or `None` when none is kept any more
pub fn find(root: &Path, path: &str, blob: Option<&str>) -> Result<Option<Copy>, String> {
    let copies: Vec<Copy> = keep::read(root, RECORD)?;
    return Ok(copies
        .into_iter()
        .rev()
        .find(|c| c.path == path && c.blob.as_deref() == blob));
}
