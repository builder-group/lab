//! Line diffs for splitting a change into parts, crediting its lines and pairing renames, on `similar`'s Myers diff.
//! It works in linear space, and on huge or very different texts, or past `DEADLINE`, it settles for an edit a little
//! longer than the shortest, so a rewrite of a huge page, or a line-ending change that touches every line, never
//! takes long or much memory.

use similar::algorithms::{myers, DiffHook};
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

/// The shortest edit from `old` to `new`, or one close to it, as runs in order. Between two kept runs, removals come
/// before additions.
pub fn diff<T: Hash + Eq>(old: &[T], new: &[T]) -> Vec<Run> {
    let mut runs = Runs::default();
    let deadline = Some(Instant::now() + DEADLINE);
    let Ok(()) = myers::diff_deadline(&mut runs, old, 0..old.len(), new, 0..new.len(), deadline);
    return runs.runs;
}

/// Collects the diff's runs, holding removals and additions until the next kept run
#[derive(Default)]
struct Runs {
    runs: Vec<Run>,
    removed: usize,
    added: usize,
}

impl Runs {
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
    fn a_diff_turns_the_old_side_into_the_new_one_in_the_fewest_steps() {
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
        // Myers' example: an edit of 5 steps
        let runs = diff(
            &["a", "b", "c", "a", "b", "b", "a"],
            &["c", "b", "a", "b", "a", "c"],
        );
        let steps: usize = runs
            .iter()
            .map(|r| match r {
                Run::Removed(n) | Run::Added(n) => *n,
                Run::Same(_) => 0,
            })
            .sum();
        assert_eq!(steps, 5);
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
