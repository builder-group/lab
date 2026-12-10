//! Changes found by files' stamps, for while FSEvents is behind

use super::Places;
use std::collections::{BTreeSet, HashMap};
use std::ffi::OsString;
use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub(super) fn change_time(path: &Path) -> Option<SystemTime> {
    let meta = fs::symlink_metadata(path).ok()?;
    return Some(ctime(&meta));
}

/// Each folder's entries by name, by the folder's path
pub(super) type Listing = HashMap<PathBuf, BTreeSet<OsString>>;

/// The workspace's files and folders, and the git paths that tell of versions, changed since `since` by their stamps,
/// for while FSEvents is behind. A file's change time moves with every write and every move into place, a folder's
/// when an entry comes or goes. Entries gone since the last look, `listed`, count too. Hidden entries and links are
/// left out, as `classify` leaves them out.
pub(super) fn changed_since(
    places: &Places,
    since: SystemTime,
    listed: &mut Option<Listing>,
) -> Vec<PathBuf> {
    let mut changed = Vec::new();
    let mut listing = Listing::new();
    look(&places.root, since, &mut changed, &mut listing);
    if let Some(before) = listed.as_ref() {
        for (folder, names) in before {
            let now = listing.get(folder);
            for name in names {
                if now.is_none_or(|now| !now.contains(name)) {
                    changed.push(folder.join(name));
                }
            }
        }
    }
    *listed = Some(listing);
    if let Some(head) = &places.head {
        changed.extend(stamped_since(head, since));
    }
    if let Some(common) = &places.common {
        changed.extend(stamped_since(&common.join("packed-refs"), since));
        // Without Kioku's own refs, which move with every save, and `refs/` itself, which changes as they come
        let refs = common.join("refs");
        look_refs(&refs, &refs.join("kioku"), since, &mut changed);
    }
    return changed;
}

fn look(folder: &Path, since: SystemTime, changed: &mut Vec<PathBuf>, listing: &mut Listing) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    let mut names = BTreeSet::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.is_symlink() {
            continue;
        }
        names.insert(name);
        if is_since(&meta, since) {
            changed.push(path.clone());
        }
        if meta.is_dir() {
            look(&path, since, changed, listing);
        }
    }
    listing.insert(folder.to_path_buf(), names);
}

fn look_refs(folder: &Path, kept: &Path, since: SystemTime, changed: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for path in entries.flatten().map(|entry| entry.path()) {
        if path == kept {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if is_since(&meta, since) {
            changed.push(path.clone());
        }
        if meta.is_dir() {
            look_refs(&path, kept, since, changed);
        }
    }
}

fn stamped_since(path: &Path, since: SystemTime) -> Option<PathBuf> {
    let meta = fs::symlink_metadata(path).ok()?;
    return is_since(&meta, since).then(|| path.to_path_buf());
}

/// Whether the entry's change time, which moves with its content, its name and its place, is `since` or later
pub(super) fn is_since(meta: &fs::Metadata, since: SystemTime) -> bool {
    return ctime(meta) >= since;
}

fn ctime(meta: &fs::Metadata) -> SystemTime {
    return UNIX_EPOCH
        + Duration::new(
            u64::try_from(meta.ctime()).unwrap_or(0),
            u32::try_from(meta.ctime_nsec()).unwrap_or(0),
        );
}
