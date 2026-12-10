//! Reading and writing Kioku's own records of a workspace, such as `trusted.json` and `attribution.json`, and keeping
//! the blobs they name in git.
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
//! A write naming new blobs points the ref at a tree of only those and the tree before, so a write costs as much as
//! what it adds rather than every blob the record names. Once that chain is `CHAIN` trees deep, the next write makes
//! one tree of the record's blobs again, which also lets go of blobs the record no longer names.
//!
//! A write that leaves the record's text as this process last wrote it, naming no blob beyond those its ref keeps,
//! changes nothing, so it leaves the file and the ref as they are.
//!
//! A record that doesn't read, such as one a disk error damaged, is never saved over. Read under the workspace's
//! lock, it is set aside as `<record>-unreadable-<unix seconds>.json` and the call fails, so the next change starts
//! a new record. Read without the lock, it only fails, since a writer may be replacing it.
//!
//! Each record names the version it is written in, beside what it holds. One in a later version, which a newer Kioku
//! wrote, reads as no record of this build's: the call fails and the record stays as it is, for the newer Kioku.

use crate::environment::git;
use crate::environment::workspace;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::ffi::OsStr;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

/// The version records are written in. A later one that reads a record differently reads this one's too, and writes
/// its own over it without a word, since no record is a file of the person's.
const VERSION: u32 = 1;

/// A record as its file holds it
#[derive(Serialize, Deserialize)]
struct Versioned<T> {
    version: u32,
    record: T,
}

/// As much of a record as any version of it has
#[derive(Deserialize)]
struct Version {
    version: u32,
}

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
    if serde_json::from_str::<Version>(&text).is_ok_and(|found| found.version > VERSION) {
        return Err(format!(
            "A newer Kioku keeps its record of this workspace, {name}.json, so nothing can be changed here. Update Kioku to change it."
        ));
    }
    return match serde_json::from_str::<Versioned<T>>(&text) {
        Ok(Versioned { record, .. }) => Ok(record),
        Err(e) => Err(unreadable(root, name, &path, &e.to_string())),
    };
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
    let json = serde_json::to_string_pretty(&Versioned {
        version: VERSION,
        record: value,
    })
    .map_err(|e| e.to_string())?;
    let kept = workspace::get(root).state::<Kept>();
    let mut kept = kept.0.lock().unwrap_or_else(|e| e.into_inner());
    let on_disk = fs::read(&path).ok().map(|text| digest(&text));
    let held = kept
        .remove(name)
        .filter(|held| Some(&held.written) == on_disk.as_ref());
    let written = digest(json.as_bytes());
    let held = match held {
        // The record already reads so and its ref keeps its blobs, so the write would change nothing
        Some(held) if held.written == written && blobs.is_subset(&held.blobs) => {
            kept.insert(name.to_string(), held);
            return Ok(());
        }
        // The ref still points at a tree of those blobs, which keeps these too
        Some(held) if blobs.is_subset(&held.blobs) => held,
        Some(held) if held.depth < CHAIN => match keep_more(root, name, &held, &blobs)? {
            Some(more) => more,
            None => keep_blobs(root, name, blobs)?,
        },
        _ => keep_blobs(root, name, blobs)?,
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // Written to disk, then renamed, so a crash or the changes poll never sees half a record
    let step = path.with_extension("json.tmp");
    let saved = (|| {
        let mut file = fs::File::create(&step)?;
        file.write_all(json.as_bytes())?;
        file.sync_all()?;
        return fs::rename(&step, &path);
    })();
    saved.map_err(|e| e.to_string())?;
    kept.insert(name.to_string(), Held { written, ..held });
    return Ok(());
}

/// How many trees of added blobs a record's ref may chain before a write makes one tree of its blobs again
const CHAIN: usize = 64;

/// What this process last kept for each record of a workspace. Another process writing the record changes its text,
/// which makes the next write here keep its blobs again.
#[derive(Default)]
struct Kept(Mutex<HashMap<String, Held>>);

struct Held {
    /// The digest of the record's text this process wrote
    written: String,
    /// The blobs the record's ref keeps
    blobs: BTreeSet<String>,
    /// The tree the ref points at
    tree: String,
    /// How many trees of added blobs that tree chains, 0 for one of every blob
    depth: usize,
}

fn digest(bytes: &[u8]) -> String {
    let mut hash = sha1_smol::Sha1::new();
    hash.update(bytes);
    return hash.digest().to_string();
}

/// The ref that keeps the blobs of the record `name`
fn ref_name(root: &Path, name: &str) -> Result<String, String> {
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

/// Points the record's ref at one tree of `blobs`
fn keep_blobs(root: &Path, name: &str, blobs: BTreeSet<String>) -> Result<Held, String> {
    let tree = match make_tree(root, &blobs, None)? {
        Some(tree) => tree,
        // Git checks that every blob is there, and one pruned before it was kept can't be any more
        None => make_tree(root, &existing(root, &blobs)?, None)?
            .ok_or("Git couldn't keep the blobs of Kioku's records")?,
    };
    git::run_ok(root, &["update-ref", &ref_name(root, name)?, &tree])?;
    return Ok(Held {
        written: String::new(),
        blobs,
        tree,
        depth: 0,
    });
}

/// Points the record's ref at a tree of the blobs of `blobs` that `held` doesn't keep and the tree it points at,
/// `None` when one of them isn't in git
fn keep_more(
    root: &Path,
    name: &str,
    held: &Held,
    blobs: &BTreeSet<String>,
) -> Result<Option<Held>, String> {
    let added: BTreeSet<String> = blobs.difference(&held.blobs).cloned().collect();
    let Some(tree) = make_tree(root, &added, Some(&held.tree))? else {
        return Ok(None);
    };
    git::run_ok(root, &["update-ref", &ref_name(root, name)?, &tree])?;
    return Ok(Some(Held {
        written: String::new(),
        blobs: held.blobs.union(&added).cloned().collect(),
        tree,
        depth: held.depth + 1,
    }));
}

/// A tree with each of `blobs` under its own id, and `before` as `kept`; `None` when one isn't in git
fn make_tree(
    root: &Path,
    blobs: &BTreeSet<String>,
    before: Option<&str>,
) -> Result<Option<String>, String> {
    let mut entries: String = blobs
        .iter()
        .map(|id| format!("100644 blob {id}\t{id}\n"))
        .collect();
    if let Some(tree) = before {
        entries.push_str(&format!("040000 tree {tree}\tkept\n"));
    }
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
    fn blobs_added_write_by_write_stay_kept_past_gc_until_one_tree_holds_them_again() {
        let (dir, _root) = workspace();
        let root = dir.path();
        let mut blobs = std::collections::BTreeSet::new();
        for i in 0..=super::CHAIN + 1 {
            let text = format!("Text {i}\n");
            let blob = git::run_with_input(
                root,
                &["hash-object", "-w", "--stdin"],
                Some(text.as_bytes()),
            )
            .unwrap()
            .stdout
            .trim()
            .to_string();
            blobs.insert(blob);
            super::write(root, "kept-test", &i, blobs.clone()).unwrap();
            if i == super::CHAIN {
                git::run_ok(root, &["gc", "-q", "--prune=now"]).unwrap();
                for id in &blobs {
                    git::run_ok(root, &["cat-file", "-e", id]).unwrap();
                }
                let chained = git::run_ok(
                    root,
                    &["ls-tree", &super::ref_name(root, "kept-test").unwrap()],
                )
                .unwrap();
                assert_eq!(chained.lines().count(), 2, "{chained}");
            }
        }

        let tree = git::run_ok(
            root,
            &["ls-tree", &super::ref_name(root, "kept-test").unwrap()],
        )
        .unwrap();
        assert_eq!(tree.lines().count(), blobs.len());
        assert!(!tree.contains("\tkept"), "{tree}");
    }

    // Crediting outside changes writes the record for the files changed, then again for the ones deleted, often none
    #[test]
    fn a_write_that_changes_nothing_leaves_the_record_and_its_ref_as_they_are() {
        use std::os::unix::fs::MetadataExt;
        let (dir, _root) = workspace();
        let root = dir.path();
        let blob = git::run_with_input(root, &["hash-object", "-w", "--stdin"], Some(b"Text\n"))
            .unwrap()
            .stdout
            .trim()
            .to_string();
        let blobs = std::collections::BTreeSet::from([blob]);
        super::write(root, "kept-test", &1, blobs.clone()).unwrap();
        let path = super::path_of(root, "kept-test").unwrap();
        let file = std::fs::metadata(&path).unwrap().ino();

        let counting = git::faults::count();
        super::write(root, "kept-test", &1, blobs.clone()).unwrap();
        assert!(counting.take().is_empty());
        assert_eq!(std::fs::metadata(&path).unwrap().ino(), file);

        super::write(root, "kept-test", &2, blobs).unwrap();
        assert_ne!(std::fs::metadata(&path).unwrap().ino(), file);
        assert_eq!(super::read::<u32>(root, "kept-test").unwrap(), 2);
    }

    #[test]
    fn a_record_a_newer_kioku_wrote_refuses_the_write_and_stays() {
        let (dir, root) = saved_plan();
        let record = workspace::local_dir(dir.path())
            .unwrap()
            .join("trusted.json");
        let newer = r#"{"version": 2, "record": ["as it likes"]}"#;
        std::fs::write(&record, newer).unwrap();

        let refused = write_text(root, "Plan.md".into(), "Edited\n".into()).unwrap_err();

        assert!(
            refused.message.contains("Update Kioku"),
            "{}",
            refused.message
        );
        assert_eq!(read(&dir, "Plan.md"), PLAN);
        assert_eq!(std::fs::read_to_string(&record).unwrap(), newer);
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
