//! `trash.json` among Kioku's local records: when the person deleted each page or folder, so Trash can say when
//! before the deletion is in a version, and the deletions Delete forever took off Trash on this device. It names no
//! blob git must keep: a forgotten deletion's blobs stay in history or go with git's gc.

use crate::environment::keep;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

const RECORD: &str = "trash";

/// Deletion times kept, the newest, so the record stays small. Only deletions not in a version yet need one.
const KEPT_TIMES: usize = 500;

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    /// When the person deleted a page or folder through the app, Unix seconds, by the path deleted
    #[serde(default)]
    pub deleted: BTreeMap<String, i64>,
    /// The blobs of the deletions taken off Trash, by path: the deleted page's or `database.yaml`'s blob as the
    /// deletion and, before a version, as its last version had it, so it stays off once it is in a version
    #[serde(default)]
    pub forgotten: BTreeMap<String, BTreeSet<String>>,
}

pub fn read(root: &Path) -> Result<Record, String> {
    return keep::read(root, RECORD);
}

/// Notes that `path` was deleted now, dropping the times of paths that are there again. The caller holds the lock.
pub fn note_deleted(root: &Path, path: &str) -> Result<(), String> {
    let mut record = read(root)?;
    record.deleted.retain(|p, _| !root.join(p).exists());
    record.deleted.insert(path.to_string(), now());
    while record.deleted.len() > KEPT_TIMES {
        let Some(oldest) = record
            .deleted
            .iter()
            .min_by_key(|(_, secs)| **secs)
            .map(|(p, _)| p.clone())
        else {
            break;
        };
        record.deleted.remove(&oldest);
    }
    return keep::write(root, RECORD, &record, BTreeSet::new());
}

/// Takes the deletion of `path` that was `blobs` off Trash. The caller holds the lock.
pub fn forget(root: &Path, path: &str, blobs: Vec<String>) -> Result<(), String> {
    let mut record = read(root)?;
    record
        .forgotten
        .entry(path.to_string())
        .or_default()
        .extend(blobs);
    return keep::write(root, RECORD, &record, BTreeSet::new());
}

fn now() -> i64 {
    return SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
}
