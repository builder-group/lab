//! Keeping references true across a merge: a page one device renamed keeps the links, relations, views and orders
//! the other device wrote to its old name, as the workspace format's "After a merge" says.
//!
//! Each side's moves since the merge base are git's renames, `git diff -M`, and the moves Kioku recorded in its
//! versions' `Kioku-Moved:` trailers (`changes::renames`), which also name a small row whose new text git can't pair
//! with its old one. They rewrite, through `pages::references`, the files the other side added or changed, as the
//! merge's tree holds them. A rewrite leaves a reference that names something as it is, so running it twice is safe.
//!
//! The repair is part of the merge's tree, so it is in the merge's version, "Synced with another device", and reaches
//! the other device with it. Paths here start at the checkout's top, as git's trees have them.

use crate::environment::git::{self, run_ok};
use crate::environment::workspace;
use crate::modules::changes::renames;
use crate::modules::database::schema::Schemas;
use crate::modules::pages::references::{self, Moved};
use crate::modules::sync::merge::merge_base;
use kioku_format::names;
use std::collections::BTreeSet;
use std::path::Path;

/// One side of a merge: what it moved and which files it added or changed since the merge base, from the
/// workspace's folder
struct Side {
    moves: Vec<(String, String)>,
    changed: BTreeSet<String>,
}

/// The files of `tree` whose references `ours` and `theirs` moved the other's way, each with its new blob, for
/// `merge::tree_with_entries`. `top` is the checkout's top.
pub fn repairs(
    root: &Path,
    top: &Path,
    ours: &str,
    theirs: &str,
    tree: &str,
) -> Result<Vec<(String, Option<String>)>, String> {
    let Some(base) = merge_base(top, ours, theirs) else {
        return Ok(Vec::new());
    };
    let prefix = workspace::get(root).prefix()?;
    let ours = side(top, &prefix, &base, ours)?;
    let theirs = side(top, &prefix, &base, theirs)?;
    if ours.moves.is_empty() && theirs.moves.is_empty() {
        return Ok(Vec::new());
    }
    let listed = run_ok(top, &["ls-tree", "-r", "-z", "--name-only", tree])?;
    let files: Vec<&str> = listed
        .split('\0')
        .filter_map(|path| path.strip_prefix(prefix.as_str()))
        .collect();
    // The databases as this device has them, to tell which a view block shows
    let schemas = Schemas::load(root).unwrap_or_default();
    let by_ours = Moved::new(ours.moves, files.iter().copied(), &schemas);
    let by_theirs = Moved::new(theirs.moves, files.iter().copied(), &schemas);
    let mut replaced = Vec::new();
    for path in ours.changed.union(&theirs.changed) {
        if !names::is_page(path) && !names::is_yaml(path) {
            continue;
        }
        let at_top = format!("{prefix}{path}");
        let Some(text) = git::read_blob(top, &format!("{tree}:{at_top}"))? else {
            continue;
        };
        let mut now = text.clone();
        if theirs.changed.contains(path) {
            now = references::rewrite_moved(path, &now, &by_ours).unwrap_or(now);
        }
        if ours.changed.contains(path) {
            now = references::rewrite_moved(path, &now, &by_theirs).unwrap_or(now);
        }
        if now != text {
            let blob = git::store_bytes_at(top, &at_top, now.as_bytes())?;
            replaced.push((at_top, Some(blob)));
        }
    }
    return Ok(replaced);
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
