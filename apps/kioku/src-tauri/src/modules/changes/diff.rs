//! Line diffs for splitting a change into parts, crediting its lines and pairing renames, on `similar`'s histogram
//! diff, git's `--histogram`. It lines the two sides up on the lines that occur least, so a paragraph that stays
//! anchors the diff and blank lines, which every page repeats, never do: removing a list item and adding one further
//! down reads as that, not as the paragraph between them rewritten twice. Where no line is rare, as in a rewrite of
//! every paragraph, it falls back to Myers' shortest edit, which works in linear space, and on huge or very different
//! texts, or past `DEADLINE`, settles for an edit a little longer, so a rewrite of a huge page, or a line-ending
//! change that touches every line, never takes long or much memory.

use similar::algorithms::{histogram, DiffHook};
use std::hash::Hash;
use std::time::{Duration, Instant};

/// A run of the diff: items both sides keep, or items only the old or only the new side has
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Run {
    Same(usize),
    Removed(usize),
    Added(usize),
}

// For one diff. Pages of a few thousand lines diff in milliseconds.
const DEADLINE: Duration = Duration::from_millis(500);

/// The edit from `old` to `new` as runs in order, anchored on the rarest lines both sides keep, each change ending
/// as soon as it can (`split_changes`). Between two kept runs, removals come before additions.
pub fn diff<T: Hash + Eq>(old: &[T], new: &[T]) -> Vec<Run> {
    let mut runs = Runs::default();
    let deadline = Some(Instant::now() + DEADLINE);
    let Ok(()) =
        histogram::diff_deadline(&mut runs, old, 0..old.len(), new, 0..new.len(), deadline);
    return split_changes(old, new, &runs.runs);
}

/// Splits a change that both removes and adds where it can end sooner, for an edit as long. When lines one side of it
/// has after its first line repeat the kept lines that follow it, those kept lines are taken as that earlier copy, and
/// what came between goes after them as a removal or an addition of its own. So a paragraph edited and the list item
/// under it removed are two changes, with the blank line between them kept, rather than one change that runs from the
/// paragraph to the blank line before the next one.
fn split_changes<T: Eq>(old: &[T], new: &[T], runs: &[Run]) -> Vec<Run> {
    let mut out = Runs::default();
    let (mut i, mut j) = (0, 0);
    let mut at = 0;
    while at < runs.len() {
        if let [Run::Removed(r), Run::Added(a), Run::Same(s), ..] = runs[at..] {
            // Kept lines stay between this change and the next, so removals still come first
            let most = if at + 3 < runs.len() { s - 1 } else { s };
            if let Some((k, d)) = repeat(old, i, r, most) {
                out.extend([
                    Run::Removed(k),
                    Run::Added(a),
                    Run::Same(d),
                    Run::Removed(r - k),
                ]);
                out.push(Run::Same(s - d));
            } else if let Some((k, d)) = repeat(new, j, a, most) {
                out.extend([
                    Run::Removed(r),
                    Run::Added(k),
                    Run::Same(d),
                    Run::Added(a - k),
                ]);
                out.push(Run::Same(s - d));
            } else {
                out.extend([Run::Removed(r), Run::Added(a), Run::Same(s)]);
            }
            i += r + s;
            j += a + s;
            at += 3;
            continue;
        }
        let run = runs[at];
        match run {
            Run::Same(n) => {
                i += n;
                j += n;
            }
            Run::Removed(n) => i += n,
            Run::Added(n) => j += n,
        }
        out.push(run);
        at += 1;
    }
    return out.runs;
}

/// Where one side of a change, the `len` lines from `start`, repeats the kept lines after it from a line past its
/// first: that line's offset and how many of up to `most` kept lines it repeats
fn repeat<T: Eq>(side: &[T], start: usize, len: usize, most: usize) -> Option<(usize, usize)> {
    let kept = start + len;
    return (1..len).find_map(|k| {
        let count = (0..most.min(len - k))
            .take_while(|t| side[start + k + t] == side[kept + t])
            .count();
        return (count > 0).then_some((k, count));
    });
}

/// Collects the diff's runs, holding removals and additions until the next kept run
#[derive(Default)]
struct Runs {
    runs: Vec<Run>,
    removed: usize,
    added: usize,
}

impl Runs {
    fn extend(&mut self, runs: impl IntoIterator<Item = Run>) {
        for run in runs {
            self.push(run);
        }
    }

    fn flush(&mut self) {
        let (removed, added) = (self.removed, self.added);
        self.removed = 0;
        self.added = 0;
        self.push(Run::Removed(removed));
        self.push(Run::Added(added));
    }

    /// Adds a run, joined with the last one when they are of the same kind
    fn push(&mut self, run: Run) {
        let count = |run: &Run| match run {
            Run::Same(n) | Run::Removed(n) | Run::Added(n) => *n,
        };
        if count(&run) == 0 {
            return;
        }
        match (self.runs.last_mut(), run) {
            (Some(Run::Same(n)), Run::Same(m))
            | (Some(Run::Removed(n)), Run::Removed(m))
            | (Some(Run::Added(n)), Run::Added(m)) => *n += m,
            _ => self.runs.push(run),
        }
    }
}

impl DiffHook for Runs {
    type Error = std::convert::Infallible;

    fn equal(&mut self, _old: usize, _new: usize, len: usize) -> Result<(), Self::Error> {
        self.flush();
        self.push(Run::Same(len));
        return Ok(());
    }

    fn delete(&mut self, _old: usize, len: usize, _new: usize) -> Result<(), Self::Error> {
        self.removed += len;
        return Ok(());
    }

    fn insert(&mut self, _old: usize, _new: usize, len: usize) -> Result<(), Self::Error> {
        self.added += len;
        return Ok(());
    }

    fn finish(&mut self) -> Result<(), Self::Error> {
        self.flush();
        return Ok(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The diff applied to `old`, which must give `new`
    fn replay(old: &[&str], new: &[&str], runs: &[Run]) -> Vec<String> {
        let (mut i, mut j) = (0, 0);
        let mut out = Vec::new();
        for run in runs {
            match *run {
                Run::Same(n) => {
                    assert_eq!(old[i..i + n], new[j..j + n]);
                    out.extend(old[i..i + n].iter().map(|s| s.to_string()));
                    i += n;
                    j += n;
                }
                Run::Removed(n) => i += n,
                Run::Added(n) => {
                    out.extend(new[j..j + n].iter().map(|s| s.to_string()));
                    j += n;
                }
            }
        }
        assert_eq!((i, j), (old.len(), new.len()));
        return out;
    }

    #[test]
    fn a_diff_turns_the_old_side_into_the_new_one() {
        let cases: [(&[&str], &[&str]); 6] = [
            (&[], &[]),
            (&["a"], &[]),
            (&[], &["a"]),
            (
                &["a", "b", "c", "a", "b", "b", "a"],
                &["c", "b", "a", "b", "a", "c"],
            ),
            (&["one", "", "two", ""], &["one", "", "TWO", "", "three"]),
            (&["x", "y"], &["y", "x"]),
        ];
        for (old, new) in cases {
            let runs = diff(old, new);
            assert_eq!(replay(old, new, &runs), new.to_vec());
        }
    }

    #[test]
    fn a_diff_keeps_a_paragraph_that_stays_rather_than_the_blank_lines_around_it() {
        // A list item removed above a paragraph and a to-do added below it. Keeping both blank lines would be as short
        // an edit, and would read as the paragraph removed and written again.
        let old = ["Tomatoes.", "", "- Peas", "", "Water on Sundays.", ""];
        let new = [
            "Tomatoes, sunny.",
            "",
            "Water on Sundays.",
            "",
            "- [ ] Mulch",
            "",
        ];
        assert_eq!(
            diff(&old, &new),
            vec![
                Run::Removed(1),
                Run::Added(1),
                Run::Same(1),
                Run::Removed(2),
                Run::Same(1),
                Run::Added(2),
                Run::Same(1),
            ]
        );
    }

    #[test]
    fn a_rewrite_of_a_huge_page_diffs_in_little_memory() {
        // Every paragraph rewritten, with the blank lines between them kept: the hardest case for Myers' diff
        let page = |word: &str| -> Vec<String> {
            return (0..5_000)
                .flat_map(|i| [format!("{word} paragraph {i}\n"), "\n".to_string()])
                .collect();
        };
        let (old, new) = (page("Old"), page("New"));
        let old: Vec<&str> = old.iter().map(String::as_str).collect();
        let new: Vec<&str> = new.iter().map(String::as_str).collect();

        let (runs, peak) = crate::modules::testing::peak_bytes(|| diff(&old, &new));
        assert_eq!(replay(&old, &new, &runs), new);
        assert!(peak < 8 * 1024 * 1024, "{} MB", peak / 1024 / 1024);
    }

    #[test]
    fn a_changed_line_is_a_removal_then_an_addition() {
        assert_eq!(
            diff(&["one", "two", "three"], &["one", "TWO", "three"]),
            vec![Run::Same(1), Run::Removed(1), Run::Added(1), Run::Same(1)]
        );
    }
}
