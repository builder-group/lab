//! Tells which of a workspace's deleted and added files are one file renamed or moved, so Changes and the review
//! show the rename instead of a deletion and a new file.
//!
//! Git sees a rename only among staged files, and Kioku never stages, so `git status` lists the old path deleted and
//! the new one untracked. Like git's own detection, a pair is a deleted file whose last version is the added file's
//! text, or else close to it: at least half its lines the same, which is a rename that also rewrote a few links. Lines
//! pages share whatever they say, blank ones and their properties' fences, are no likeness, so a tiny page deleted
//! beside a tiny one added stay two.
//! Only the person's changes and credited ones pair, so a page moved outside Kioku shows as a rename once credited.

use super::diff::{self, Run};
use crate::environment::git::{self, FileState};
use crate::modules::files::trust::{Change, Origin};
use std::collections::HashMap;
use std::path::Path;

/// A rename among the changes: the path in the last version and the path now
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rename {
    pub from: String,
    pub to: String,
}

// Comparing texts reads each side once and diffs every pair, so only for a handful of files; a folder of hundreds
// moved at once pairs by identical text alone
const MAX_COMPARED: usize = 2_500;
// Files bigger than this pair only by identical text
const MAX_COMPARED_BYTES: u64 = 256 * 1024;
// Like git's default `-M50%`
const MIN_SIMILARITY: f64 = 0.5;

/// The renames among `changes`, at most one per deleted and per added file
pub fn renames(root: &Path, changes: &[Change]) -> Vec<Rename> {
    let mut deleted: Vec<&Change> = changes
        .iter()
        .filter(|c| c.origin == Origin::You && c.state == FileState::Deleted)
        .collect();
    let mut added: Vec<&Change> = changes
        .iter()
        .filter(|c| c.origin == Origin::You && c.state == FileState::Added)
        .collect();
    let mut found = Vec::new();
    // The same text: what a rename in Kioku leaves, unless it rewrote the page's own links
    deleted.retain(|old| {
        let Some(at) = added
            .iter()
            .position(|new| new.id.is_some() && new.id.as_deref() == old.head())
        else {
            return true;
        };
        let new = added.remove(at);
        found.push(Rename {
            from: old.path.clone(),
            to: new.path.clone(),
        });
        return false;
    });
    if deleted.is_empty() || added.is_empty() || deleted.len() * added.len() > MAX_COMPARED {
        return found;
    }
    let olds: Vec<Option<Vec<String>>> = deleted
        .iter()
        .map(|old| {
            let id = old.head()?;
            let text = git::read_blob(root, id).ok().flatten()?;
            return (text.len() as u64 <= MAX_COMPARED_BYTES).then(|| told_lines(&text));
        })
        .collect();
    let news: Vec<Option<Vec<String>>> = added
        .iter()
        .map(|new| {
            let file = root.join(&new.path);
            let size = std::fs::metadata(&file).ok()?.len();
            if size > MAX_COMPARED_BYTES {
                return None;
            }
            return std::fs::read_to_string(&file).ok().map(|t| told_lines(&t));
        })
        .collect();
    // Every pair close enough, most alike first, each file taken once
    let mut pairs: Vec<(f64, usize, usize)> = Vec::new();
    for (i, old) in olds.iter().enumerate() {
        for (j, new) in news.iter().enumerate() {
            let (Some(old), Some(new)) = (old, new) else {
                continue;
            };
            if extension(&deleted[i].path) != extension(&added[j].path) {
                continue;
            }
            // A pair that can't reach `MIN_SIMILARITY` by the lines both have isn't diffed: unrelated files are
            // the most work for a diff, and most pairs are unrelated
            if at_most(old, new) < MIN_SIMILARITY {
                continue;
            }
            let score = similarity(old, new);
            if score >= MIN_SIMILARITY {
                pairs.push((score, i, j));
            }
        }
    }
    pairs.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut taken_old = vec![false; deleted.len()];
    let mut taken_new = vec![false; added.len()];
    for (_, i, j) in pairs {
        if taken_old[i] || taken_new[j] {
            continue;
        }
        taken_old[i] = true;
        taken_new[j] = true;
        found.push(Rename {
            from: deleted[i].path.clone(),
            to: added[j].path.clone(),
        });
    }
    return found;
}

/// The path `path` had in the last version, when it is the new side of a rename not in a version yet
pub fn renamed_from(root: &Path, path: &str) -> Result<Option<String>, String> {
    if git::head_blob_id(root, path)?.is_some() {
        return Ok(None);
    }
    let changes = crate::modules::files::trust::changes(root)?;
    return Ok(renames(root, &changes)
        .into_iter()
        .find(|rename| rename.to == path)
        .map(|rename| rename.from));
}

/// The lines of `text` that say something: not the blank ones, nor the `---` around a page's properties
fn told_lines(text: &str) -> Vec<String> {
    return text
        .lines()
        .filter(|line| !matches!(line.trim(), "" | "---"))
        .map(str::to_string)
        .collect();
}

fn extension(path: &str) -> &str {
    let name = path.rsplit('/').next().unwrap_or(path);
    return name.rsplit_once('.').map(|(_, ext)| ext).unwrap_or("");
}

/// How much of two texts is the same, by lines: 1 for the same text, 0 for nothing in common or nothing said
fn similarity(old: &[String], new: &[String]) -> f64 {
    let total = old.len() + new.len();
    if total == 0 {
        return 0.0;
    }
    let same: usize = diff::diff(old, new)
        .into_iter()
        .map(|run| match run {
            Run::Same(n) => n,
            Run::Removed(_) | Run::Added(_) => 0,
        })
        .sum();
    return (2 * same) as f64 / total as f64;
}

/// The most `similarity` can be: the lines both texts have, each paired once, whatever their order
fn at_most(old: &[String], new: &[String]) -> f64 {
    let total = old.len() + new.len();
    if total == 0 {
        return 0.0;
    }
    let mut left: HashMap<&str, usize> = HashMap::new();
    for line in old {
        *left.entry(line.as_str()).or_default() += 1;
    }
    let mut shared = 0;
    for line in new {
        if let Some(count) = left.get_mut(line.as_str()).filter(|count| **count > 0) {
            *count -= 1;
            shared += 1;
        }
    }
    return (2 * shared) as f64 / total as f64;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn similarity_counts_lines_both_sides_keep() {
        let text = told_lines;
        assert_eq!(similarity(&text("a\nb\nc\nd"), &text("a\nb\nc\nd")), 1.0);
        assert_eq!(similarity(&text("a\nb\nc\nd"), &text("a\nb\nx\ny")), 0.5);
        assert_eq!(similarity(&text("a\nb"), &text("x\ny")), 0.0);
    }

    #[test]
    fn similarity_counts_no_lines_that_say_nothing() {
        let page = |title: &str| told_lines(&format!("---\ntitle: {title}\n---\n\n"));
        assert_eq!(similarity(&page("Soup"), &page("Van")), 0.0);
        assert_eq!(at_most(&page("Soup"), &page("Van")), 0.0);
        assert_eq!(similarity(&told_lines("---\n---\n"), &[]), 0.0);
    }
}
