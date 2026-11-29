//! Myers' line diff, for splitting a change into parts and for crediting its lines.

/// A run of the diff: items both sides keep, or items only the old or only the new side has
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Run {
    Same(usize),
    Removed(usize),
    Added(usize),
}

/// The shortest edit from `old` to `new` as runs in order. Where an edit could go more than one way, removals come
/// before additions.
pub fn diff<T: PartialEq>(old: &[T], new: &[T]) -> Vec<Run> {
    let prefix = old.iter().zip(new).take_while(|(a, b)| a == b).count();
    let suffix = old[prefix..]
        .iter()
        .rev()
        .zip(new[prefix..].iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let mut runs = Runs::default();
    runs.push(Run::Same(prefix));
    for step in middle(
        &old[prefix..old.len() - suffix],
        &new[prefix..new.len() - suffix],
    ) {
        runs.push(step);
    }
    runs.push(Run::Same(suffix));
    return runs.0;
}

#[derive(Default)]
struct Runs(Vec<Run>);

impl Runs {
    /// Adds a run, joined with the last one when they are of the same kind
    fn push(&mut self, run: Run) {
        let count = |run: &Run| match run {
            Run::Same(n) | Run::Removed(n) | Run::Added(n) => *n,
        };
        if count(&run) == 0 {
            return;
        }
        match (self.0.last_mut(), run) {
            (Some(Run::Same(n)), Run::Same(m))
            | (Some(Run::Removed(n)), Run::Removed(m))
            | (Some(Run::Added(n)), Run::Added(m)) => *n += m,
            _ => self.0.push(run),
        }
    }
}

/// Myers' O((N+M)D) diff of what lies between the common start and end, one item per step
fn middle<T: PartialEq>(old: &[T], new: &[T]) -> Vec<Run> {
    let (n, m) = (old.len() as isize, new.len() as isize);
    if n == 0 || m == 0 {
        return vec![Run::Removed(n as usize), Run::Added(m as usize)];
    }
    let max = n + m;
    let offset = max + 1;
    let mut v = vec![0isize; (2 * max + 3) as usize];
    // The furthest x on each diagonal k after each step d, only for k in -d..=d
    let mut trace: Vec<Vec<isize>> = Vec::new();
    'search: for d in 0..=max {
        for k in (-d..=d).step_by(2) {
            let at = |k: isize| v[(k + offset) as usize];
            let mut x = if k == -d || (k != d && at(k - 1) < at(k + 1)) {
                at(k + 1)
            } else {
                at(k - 1) + 1
            };
            let mut y = x - k;
            while x < n && y < m && old[x as usize] == new[y as usize] {
                x += 1;
                y += 1;
            }
            v[(k + offset) as usize] = x;
            if x >= n && y >= m {
                trace.push(v[(offset - d) as usize..=(offset + d) as usize].to_vec());
                break 'search;
            }
        }
        trace.push(v[(offset - d) as usize..=(offset + d) as usize].to_vec());
    }

    // Back from the end, one step at a time
    let mut steps: Vec<Run> = Vec::new();
    let (mut x, mut y) = (n, m);
    for d in (1..trace.len() as isize).rev() {
        let previous = &trace[(d - 1) as usize];
        let at = |k: isize| previous[(k + d - 1) as usize];
        let k = x - y;
        let from = if k == -d || (k != d && at(k - 1) < at(k + 1)) {
            k + 1
        } else {
            k - 1
        };
        let from_x = at(from);
        let from_y = from_x - from;
        while x > from_x && y > from_y {
            steps.push(Run::Same(1));
            x -= 1;
            y -= 1;
        }
        steps.push(if x == from_x {
            Run::Added(1)
        } else {
            Run::Removed(1)
        });
        x = from_x;
        y = from_y;
    }
    while x > 0 && y > 0 {
        steps.push(Run::Same(1));
        x -= 1;
        y -= 1;
    }
    steps.reverse();
    let mut runs = Runs::default();
    for step in steps {
        runs.push(step);
    }
    return runs.0;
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
    fn a_changed_line_is_a_removal_then_an_addition() {
        assert_eq!(
            diff(&["one", "two", "three"], &["one", "TWO", "three"]),
            vec![Run::Same(1), Run::Removed(1), Run::Added(1), Run::Same(1)]
        );
    }
}
