//! Reading and writing Kioku's own records of a workspace, `trusted.json` and `attribution.json`, and keeping the
//! blobs they name in git.
//!
//! The records name blobs stored with `hash-object -w`, such as the person's text under an outside change or a
//! deleted page's last text, that no commit reaches. Git's gc prunes such objects after two weeks. So each write of
//! a record first points a ref of its own at a tree of every blob it names, which keeps them reachable:
//! `refs/kioku/<workspace>/<record>`, or `refs/kioku/worktrees/<id>/<workspace>/<record>` in a linked worktree, as
//! refs are shared between worktrees. `<workspace>` is the local folder's name, see `Workspace::local_dir`. Sync
//! pushes only the branch, so the refs stay on this device.
//!
//! The ref keeps every blob the record names, so a write naming no blob beyond those the ref was last pointed at by
//! this process, while the record is still the text this process wrote then, leaves the ref as it is, see `Kept`.
//!
//! A record that doesn't read, such as one a disk error damaged, is never saved over. Read under the workspace's
//! lock, it is set aside as `<record>-unreadable-<unix seconds>.json` and the call fails, so the next change starts
//! a new record. Read without the lock, it only fails, since a writer may be replacing it.

use crate::environment::git;
use crate::environment::workspace;
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::ffi::OsStr;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

fn path_of(root: &Path, name: &str) -> Result<PathBuf, String> {
    return Ok(workspace::local_dir(root)?.join(format!("{name}.json")));
}

/// The record `name`, empty when there is none yet
pub fn read<T: DeserializeOwned + Default>(root: &Path, name: &str) -> Result<T, String> {
    let path = path_of(root, name)?;
    let text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(T::default()),
        Err(e) => return Err(unreadable(root, name, &path, &e.to_string())),
    };
    return serde_json::from_str(&text).map_err(|e| unreadable(root, name, &path, &e.to_string()));
}

fn unreadable(root: &Path, name: &str, path: &Path, error: &str) -> String {
    if !workspace::holds_lock(root) {
        return format!("Kioku's record {name}.json can't be read ({error}).");
    }
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let aside = format!("{name}-unreadable-{secs}.json");
    return match fs::rename(path, path.with_file_name(&aside)) {
        Ok(()) => format!(
            "Kioku's record {name}.json couldn't be read ({error}), so nothing was changed. It is kept as {aside} among Kioku's local records, and the next change starts a new record."
        ),
        Err(e) => format!("Kioku's record {name}.json can't be read ({error}) or set aside ({e})."),
    };
}

/// Writes `value` as the record `name`, after pointing its ref at `blobs`, the blob ids it names. The caller holds
/// the workspace's lock.
pub fn write<T: Serialize>(
    root: &Path,
    name: &str,
    value: &T,
    blobs: BTreeSet<String>,
) -> Result<(), String> {
    let path = path_of(root, name)?;
    let json = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    let kept = workspace::get(root).state::<Kept>();
    let mut kept = kept.0.lock().unwrap_or_else(|e| e.into_inner());
    let on_disk = fs::read(&path).ok().map(|text| digest(&text));
    let blobs = match kept.remove(name) {
        // The ref still points at a tree of those blobs, which keeps these too
        Some((written, held)) if Some(&written) == on_disk.as_ref() && blobs.is_subset(&held) => {
            held
        }
        _ => {
            keep_blobs(root, name, &blobs)?;
            blobs
        }
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // Written to disk, then renamed, so a crash or the changes poll never sees half a record
    let step = path.with_extension("json.tmp");
    let written = (|| {
        let mut file = fs::File::create(&step)?;
        file.write_all(json.as_bytes())?;
        file.sync_all()?;
        return fs::rename(&step, &path);
    })();
    written.map_err(|e| e.to_string())?;
    kept.insert(name.to_string(), (digest(json.as_bytes()), blobs));
    return Ok(());
}

/// What this process last kept for each record of a workspace: the digest of the text it wrote and the blobs the
/// record's ref then kept. Another process writing the record changes its text, which makes the next write here keep
/// its blobs again.
#[derive(Default)]
struct Kept(Mutex<HashMap<String, (String, BTreeSet<String>)>>);

fn digest(bytes: &[u8]) -> String {
    let mut hash = sha1_smol::Sha1::new();
    hash.update(bytes);
    return hash.digest().to_string();
}

/// The ref that keeps the blobs of the record `name`
pub fn ref_name(root: &Path, name: &str) -> Result<String, String> {
    let workspace = workspace::get(root);
    let local = workspace.local_dir()?;
    let folder = local
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let worktree = workspace.git_dir()?.filter(|dir| {
        return dir.parent().and_then(Path::file_name) == Some(OsStr::new("worktrees"));
    });
    return Ok(match worktree.as_deref().and_then(Path::file_name) {
        Some(id) => format!(
            "refs/kioku/worktrees/{}/{folder}/{name}",
            id.to_string_lossy()
        ),
        None => format!("refs/kioku/{folder}/{name}"),
    });
}

fn keep_blobs(root: &Path, name: &str, blobs: &BTreeSet<String>) -> Result<(), String> {
    let tree = match make_tree(root, blobs)? {
        Some(tree) => tree,
        // Git checks that every blob is there, and one pruned before it was kept can't be any more
        None => make_tree(root, &existing(root, blobs)?)?
            .ok_or("Git couldn't keep the blobs of Kioku's records")?,
    };
    git::run_ok(root, &["update-ref", &ref_name(root, name)?, &tree])?;
    return Ok(());
}

/// A tree with each of `blobs` under its own id, `None` when one isn't in git
fn make_tree(root: &Path, blobs: &BTreeSet<String>) -> Result<Option<String>, String> {
    let entries: String = blobs
        .iter()
        .map(|id| format!("100644 blob {id}\t{id}\n"))
        .collect();
    let output = git::run_with_input(root, &["mktree"], Some(entries.as_bytes()))?;
    return Ok(output.ok.then(|| output.stdout.trim().to_string()));
}

fn existing(root: &Path, blobs: &BTreeSet<String>) -> Result<BTreeSet<String>, String> {
    let input: String = blobs.iter().map(|id| format!("{id}\n")).collect();
    let output = git::run_with_input(
        root,
        &["cat-file", "--batch-check=%(objectname) %(objecttype)"],
        Some(input.as_bytes()),
    )?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(output
        .stdout
        .lines()
        .filter_map(|line| line.strip_suffix(" blob"))
        .map(String::from)
        .collect());
}

#[cfg(test)]
mod tests {
    use crate::environment::git;
    use crate::environment::workspace;
    use crate::modules::changes::commands::discard_change;
    use crate::modules::files::trust::Origin;
    use crate::modules::testing::*;

    #[test]
    fn an_outside_change_is_discarded_to_the_persons_text_after_git_prunes() {
        let (dir, root) = saved_plan();
        let mine = PLAN.replace("One", "One, mine");
        write_text(root.clone(), "Plan.md".into(), mine.clone()).unwrap();
        std::fs::write(dir.path().join("Plan.md"), "Outside\n").unwrap();

        git::run_ok(dir.path(), &["gc", "-q", "--prune=now"]).unwrap();

        discard_change(root.clone(), "Plan.md".into(), seen(&root, "Plan.md")).unwrap();
        assert_eq!(read(&dir, "Plan.md"), mine);
    }

    #[test]
    fn a_damaged_record_refuses_the_write_and_is_kept() {
        let (dir, root) = saved_plan();
        let local = workspace::local_dir(dir.path()).unwrap();
        std::fs::write(local.join("trusted.json"), "{ damaged").unwrap();

        let refused = write_text(root.clone(), "Plan.md".into(), "Edited\n".into()).unwrap_err();

        assert!(
            refused.message.contains("couldn't be read"),
            "{}",
            refused.message
        );
        assert_eq!(read(&dir, "Plan.md"), PLAN);
        let aside: Vec<std::path::PathBuf> = std::fs::read_dir(&local)
            .unwrap()
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| path.to_string_lossy().contains("trusted-unreadable-"))
            .collect();
        assert_eq!(aside.len(), 1);
        assert_eq!(std::fs::read_to_string(&aside[0]).unwrap(), "{ damaged");
        // The next write starts a new record
        write_text(root.clone(), "Plan.md".into(), "Edited\n".into()).unwrap();
        assert_eq!(origin_of(&root, "Plan.md"), Some(Origin::You));
    }
}
