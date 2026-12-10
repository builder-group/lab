//! Bursts of changes, reported once each

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::time::{Duration, Instant};

/// Collects changed paths into bursts: a burst is due once `quiet` passed without a change, or `longest` since its
/// first change, so a long run of changes is still reported as it goes
pub(super) struct Batcher {
    quiet: Duration,
    longest: Duration,
    first: Option<Instant>,
    last: Option<Instant>,
    held_until: Option<Instant>,
    paths: BTreeSet<PathBuf>,
    lost_track: bool,
}

/// One burst of changes
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Batch {
    pub(super) paths: Vec<PathBuf>,
    /// Changes were dropped, so anything may have changed
    pub(super) lost_track: bool,
}

impl Batcher {
    pub(super) fn new(quiet: Duration, longest: Duration) -> Batcher {
        return Batcher {
            quiet,
            longest,
            first: None,
            last: None,
            held_until: None,
            paths: BTreeSet::new(),
            lost_track: false,
        };
    }

    pub(super) fn add(&mut self, paths: impl IntoIterator<Item = PathBuf>, now: Instant) {
        self.paths.extend(paths);
        self.first.get_or_insert(now);
        self.last = Some(now);
    }

    pub(super) fn lose_track(&mut self, now: Instant) {
        self.lost_track = true;
        self.add([], now);
    }

    /// When the burst is due, `None` while there is none
    pub(super) fn deadline(&self) -> Option<Instant> {
        let (first, last) = (self.first?, self.last?);
        let due = (last + self.quiet).min(first + self.longest);
        return Some(self.held_until.map_or(due, |held| held.max(due)));
    }

    pub(super) fn is_due(&self, now: Instant) -> bool {
        return self.deadline().is_some_and(|deadline| now >= deadline);
    }

    /// Keeps a due burst until `until`, collecting more changes meanwhile
    pub(super) fn hold(&mut self, until: Instant) {
        self.held_until = Some(until);
    }

    /// The burst, starting the next one
    pub(super) fn take(&mut self) -> Batch {
        let batch = Batch {
            paths: std::mem::take(&mut self.paths).into_iter().collect(),
            lost_track: self.lost_track,
        };
        *self = Batcher::new(self.quiet, self.longest);
        return batch;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ms(n: u64) -> Duration {
        return Duration::from_millis(n);
    }

    #[test]
    fn batches_a_burst_into_one_once_it_is_quiet() {
        let start = Instant::now();
        let mut batcher = Batcher::new(ms(100), ms(300));
        assert_eq!(batcher.deadline(), None);
        batcher.add([PathBuf::from("/w/a.md")], start);
        batcher.add([PathBuf::from("/w/b.md")], start + ms(50));
        batcher.add([PathBuf::from("/w/a.md")], start + ms(90));
        assert!(!batcher.is_due(start + ms(150)));
        assert!(batcher.is_due(start + ms(190)));
        assert_eq!(
            batcher.take(),
            Batch {
                paths: vec![PathBuf::from("/w/a.md"), PathBuf::from("/w/b.md")],
                lost_track: false
            }
        );
        assert_eq!(batcher.deadline(), None);
    }

    #[test]
    fn reports_a_long_burst_as_it_goes() {
        let start = Instant::now();
        let mut batcher = Batcher::new(ms(100), ms(300));
        for step in 0..10 {
            batcher.add(
                [PathBuf::from(format!("/w/{step}.md"))],
                start + ms(step * 50),
            );
            if step * 50 >= 300 {
                break;
            }
            assert!(!batcher.is_due(start + ms(step * 50)));
        }
        assert!(batcher.is_due(start + ms(300)));
        assert_eq!(batcher.take().paths.len(), 7);
    }

    #[test]
    fn holds_a_burst_while_the_app_writes_and_says_when_it_lost_track() {
        let start = Instant::now();
        let mut batcher = Batcher::new(ms(100), ms(300));
        batcher.add([PathBuf::from("/w/a.md")], start);
        batcher.hold(start + ms(250));
        assert!(!batcher.is_due(start + ms(200)));
        batcher.lose_track(start + ms(220));
        assert!(batcher.is_due(start + ms(320)));
        assert!(batcher.take().lost_track);
    }
}
