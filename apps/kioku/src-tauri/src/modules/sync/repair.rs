//! Keeping references true across a merge: a page one device renamed keeps the links, relations, views and orders
//! the other device wrote to its old name, as the workspace format's "After a merge" says.
//!
//! Each side's moves since the merge base are git's renames, `git diff -M`, and the moves Kioku recorded in its
//! versions' `Kioku-Moved:` trailers (`changes::renames`), which also name a small row whose new text git can't pair
//! with its old one. They rewrite, through `pages::references`, the files the other side added or changed, as the
//! merge's tree holds them. A rewrite leaves a reference that names something as it is, so running it twice is safe.
//!
//! A file one side moved and the other changed where it was, or moved elsewhere, is one file in the merge (`fold`),
//! since git pairs a file with its new path only by likeness, which a small row retitled lacks: two rows would come
//! out of it otherwise.
//!
//! The repair is part of the merge's tree, so it is in the merge's version, "Synced with another device", and reaches
//! the other device with it. Paths here start at the checkout's top, as git's trees have them.
//!
//! Edits here that no version holds yet are no side of a merge, and a sync that only catches up merges nothing. So once
//! a sync moved the branch, by a merge or by catching up, `local_edits` points their references at what the versions
//! brought in moved, as the person's own edits through `pages::apply`.

use crate::environment::git::{self, run_ok};
use crate::environment::workspace;
use crate::modules::changes::renames;
use crate::modules::database::schema::Schemas;
use crate::modules::pages::apply::{self, Author, Base, Merge, Op};
use crate::modules::pages::references::{self, Moved};
use crate::modules::sync::merge::{merge_base, top_of, Conflict};
use kioku_format::names;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

/// One side of a merge: what it moved and which files it added or changed since the merge base, from the
/// workspace's folder
struct Side {
    moves: Vec<(String, String)>,
    changed: BTreeSet<String>,
}

impl Side {
    /// Where the side moved the file at `path`, a page or a YAML file, which Kioku merges: on its own or with a folder
    /// holding it, through every move that took it on
    fn moved_file(&self, path: &str) -> Option<String> {
        if !names::is_page(path) && !names::is_yaml(path) {
            return None;
        }
        let mut at = path.to_string();
        for _ in 0..self.moves.len() {
            let next = self.moves.iter().find_map(|(from, to)| {
                if at == *from {
                    return Some(to.clone());
                }
                let rest = at.strip_prefix(from.as_str())?.strip_prefix('/')?;
                return Some(format!("{to}/{rest}"));
            });
            match next {
                Some(next) => at = next,
                None => break,
            }
        }
        return (at != path).then_some(at);
    }
}

/// Both sides of a merge
struct Sides {
    /// The workspace's folder from the checkout's top
    prefix: String,
    base: String,
    ours: Side,
    theirs: Side,
}

impl Sides {
    fn of(root: &Path, top: &Path, ours: &str, theirs: &str) -> Result<Option<Sides>, String> {
        let Some(base) = merge_base(top, ours, theirs) else {
            return Ok(None);
        };
        let prefix = workspace::get(root).prefix()?;
        return Ok(Some(Sides {
            ours: side(top, &prefix, &base, ours)?,
            theirs: side(top, &prefix, &base, theirs)?,
            prefix,
            base,
        }));
    }

    /// The files both sides moved, each to another path: from, and to on each side
    fn moved_apart(&self) -> Vec<(String, String, String)> {
        return self
            .ours
            .moves
            .iter()
            .filter_map(|(from, _)| {
                let (ours, theirs) = (self.ours.moved_file(from)?, self.theirs.moved_file(from)?);
                return (ours != theirs).then(|| (from.clone(), ours, theirs));
            })
            .collect();
    }
}

/// The files of `tree` whose references `ours` and `theirs` moved the other's way, each with its new blob, for
/// `merge::tree_with_entries`. A file both sides moved apart is the one at this side's path (`fold`), so the other
/// side's path moves there too. `top` is the checkout's top.
pub fn repairs(
    root: &Path,
    top: &Path,
    ours: &str,
    theirs: &str,
    tree: &str,
) -> Result<Vec<(String, Option<String>)>, String> {
    let Some(sides) = Sides::of(root, top, ours, theirs)? else {
        return Ok(Vec::new());
    };
    if sides.ours.moves.is_empty() && sides.theirs.moves.is_empty() {
        return Ok(Vec::new());
    }
    let prefix = sides.prefix.as_str();
    let listed = run_ok(top, &["ls-tree", "-r", "-z", "--name-only", tree])?;
    let files: Vec<&str> = listed
        .split('\0')
        .filter_map(|path| path.strip_prefix(prefix))
        .collect();
    let apart: Vec<(String, String)> = sides
        .moved_apart()
        .into_iter()
        .map(|(_, ours, theirs)| (theirs, ours))
        .collect();
    // The databases as this device has them, to tell which a view block shows
    let schemas = Schemas::load(root).unwrap_or_default();
    let moved = |side: &Side| {
        let moves = side.moves.iter().chain(&apart).cloned().collect();
        return Moved::new(moves, files.iter().copied(), &schemas);
    };
    let (by_ours, by_theirs) = (moved(&sides.ours), moved(&sides.theirs));
    // Only a side whose other side moved something is read
    let ours = if by_theirs.is_empty() {
        &BTreeSet::new()
    } else {
        &sides.ours.changed
    };
    let theirs = if by_ours.is_empty() {
        &BTreeSet::new()
    } else {
        &sides.theirs.changed
    };
    let mut replaced = Vec::new();
    for path in ours.union(theirs) {
        if !names::is_page(path) && !names::is_yaml(path) {
            continue;
        }
        let at_top = format!("{prefix}{path}");
        let Some(text) = git::read_blob(top, &format!("{tree}:{at_top}"))? else {
            continue;
        };
        let mut now = text.clone();
        if theirs.contains(path) {
            now = references::rewrite_moved(path, &now, &by_ours).unwrap_or(now);
        }
        if ours.contains(path) {
            now = references::rewrite_moved(path, &now, &by_theirs).unwrap_or(now);
        }
        if now != text {
            let blob = git::store_bytes_at(top, &at_top, now.as_bytes())?;
            replaced.push((at_top, Some(blob)));
        }
    }
    return Ok(replaced);
}

/// Points the references in the edits here not in a version yet at what the versions from `from` to `to` moved, where
/// they name something no longer there, see the module. Run once a sync moved the branch from `from` to `to`, outside
/// the workspace's lock, which `apply` takes; a file changed again meanwhile keeps the change and isn't repaired.
pub fn local_edits(root: &Path, from: &str, to: &str) -> Result<(), String> {
    let top = top_of(root)?;
    let prefix = workspace::get(root).prefix()?;
    let moves = side(&top, &prefix, from, to)?.moves;
    if moves.is_empty() {
        return Ok(());
    }
    let edited: Vec<String> = git::status(root)?
        .into_iter()
        .map(|entry| entry.path)
        .filter(|path| names::is_page(path) || names::is_yaml(path))
        .collect();
    if edited.is_empty() {
        return Ok(());
    }
    let files = references::files_of(root)?;
    let schemas = Schemas::load(root).unwrap_or_default();
    let moved = Moved::new(moves, files.iter().map(String::as_str), &schemas);
    let ops: Vec<Op> = edited
        .into_iter()
        .filter_map(|path| {
            let text = std::fs::read_to_string(root.join(&path)).ok()?;
            let now = references::rewrite_moved(&path, &text, &moved)?;
            return Some(Op::Write {
                path,
                text: now,
                base: Base::Text(text),
                merge: Merge::Refuse,
            });
        })
        .collect();
    if ops.is_empty() {
        return Ok(());
    }
    apply::apply(root, &Author::You, ops).map_err(|error| error.to_string())?;
    return Ok(());
}

/// Makes a file one side moved one file in the merge, where git's likeness didn't pair its old and new text, as with
/// a small row retitled: changed where it was on the other side, the change goes to where it moved; moved apart on
/// both sides, it is at this side's path. Either is merged as a file both sides changed, in `conflicts` for
/// `merge::merge` to merge or ask about, and the paths it leaves are taken out of the tree, in the entries answered.
pub fn fold(
    root: &Path,
    top: &Path,
    ours: &str,
    theirs: &str,
    conflicts: &mut BTreeMap<String, Conflict>,
) -> Result<Vec<(String, Option<String>)>, String> {
    let Some(sides) = Sides::of(root, top, ours, theirs)? else {
        return Ok(Vec::new());
    };
    let at_top = |path: &str| format!("{}{path}", sides.prefix);
    let blob = |rev: &str, path: &str| git::rev(top, &format!("{rev}:{}", at_top(path)));
    // Each file folded, with the paths it leaves
    let mut folded: Vec<(Conflict, Vec<String>)> = Vec::new();
    for (from, ours_to, theirs_to) in sides.moved_apart() {
        let conflict = Conflict {
            path: at_top(&ours_to),
            base: blob(&sides.base, &from)?,
            ours: blob(ours, &ours_to)?,
            theirs: blob(theirs, &theirs_to)?,
        };
        folded.push((conflict, vec![at_top(&from), at_top(&theirs_to)]));
    }
    // Moved on one side and changed where it was on the other, which git left as a deletion against a change
    for (at, conflict) in conflicts.iter() {
        let (Some(path), Some(base)) = (at.strip_prefix(&sides.prefix), &conflict.base) else {
            continue;
        };
        let ours_to = sides.ours.moved_file(path);
        let theirs_to = sides.theirs.moved_file(path);
        let (to, ours_blob, theirs_blob) = match (&conflict.ours, &conflict.theirs) {
            (None, Some(changed)) if theirs_to.is_none() => {
                let Some(to) = ours_to else { continue };
                let moved = blob(ours, &to)?;
                (to, moved, Some(changed.clone()))
            }
            (Some(changed), None) if ours_to.is_none() => {
                let Some(to) = theirs_to else { continue };
                let moved = blob(theirs, &to)?;
                (to, Some(changed.clone()), moved)
            }
            _ => continue,
        };
        let conflict = Conflict {
            path: at_top(&to),
            base: Some(base.clone()),
            ours: ours_blob,
            theirs: theirs_blob,
        };
        folded.push((conflict, vec![at.clone()]));
    }
    let mut entries = Vec::new();
    for (conflict, left) in folded {
        // A side whose file isn't at its new path any more, such as one moved on again, keeps git's merge
        if conflict.ours.is_none() || conflict.theirs.is_none() {
            continue;
        }
        for path in left {
            conflicts.remove(&path);
            entries.push((path, None));
        }
        conflicts.insert(conflict.path.clone(), conflict);
    }
    return Ok(entries);
}

/// What `side` moved and changed since `base`, inside the workspace's folder, `prefix`
fn side(top: &Path, prefix: &str, base: &str, side: &str) -> Result<Side, String> {
    let in_workspace = |path: &str| path.strip_prefix(prefix).map(String::from);
    let mut moves = Vec::new();
    let mut changed = BTreeSet::new();
    let diff = run_ok(top, &["diff", "-M", "--name-status", "-z", base, side])?;
    let mut fields = diff.split('\0').filter(|field| !field.is_empty());
    while let Some(status) = fields.next() {
        let Some(path) = fields.next() else {
            break;
        };
        if status.starts_with('R') || status.starts_with('C') {
            let Some(to) = fields.next() else {
                break;
            };
            if let (Some(from), Some(to)) = (in_workspace(path), in_workspace(to)) {
                if status.starts_with('R') {
                    moves.push((from, to.clone()));
                }
                changed.insert(to);
            }
        } else if !status.starts_with('D') {
            changed.extend(in_workspace(path));
        }
    }
    let range = format!("{base}..{side}");
    let format = format!("--format=%(trailers:key={},valueonly)", renames::TRAILER);
    let recorded = run_ok(top, &["log", &format, &range])?;
    // Kioku's own record first: a folder's move, which git lists file by file
    let mut all = renames::in_trailers(&recorded);
    all.extend(moves);
    return Ok(Side {
        moves: all,
        changed,
    });
}
