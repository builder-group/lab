//! Whether FSEvents keeps up, see the watcher's "Keeping up", and whether someone may be watching

use super::stamps::change_time;
use crate::environment::log;
use notify::Event;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tempfile::TempDir;

/// How often the watcher checks that FSEvents keeps up, and looks for changes by their stamps while it doesn't
pub(super) const PROBE_EVERY: Duration = Duration::from_secs(2);
/// A probe not back by then means FSEvents is behind. Its events take milliseconds on a quiet Mac.
const PROBE_LIMIT: Duration = Duration::from_secs(1);
/// A probe not back by then counts as lost, and another one is written
const PROBE_LOST: Duration = Duration::from_secs(30);
/// Changes this much before a probe that came back are looked for again: FSEvents keeps a stream's order only about,
/// and on a busy Mac a write's event came up to a second and a half after a probe written after it
const PROBE_MARGIN: Duration = Duration::from_secs(5);
/// How long the watcher keeps probing after an outside change or a change of Kioku's records, since more tend to
/// follow, such as an agent's next write
const ATTENDED_AFTER: Duration = Duration::from_secs(60);

/// The watcher's file in a temp folder of its own, followed on the workspace's stream, gone with the folder when the
/// watcher ends
pub(super) struct Probe {
    _dir: TempDir,
    /// Canonical, as FSEvents names paths
    pub(super) folder: PathBuf,
    file: PathBuf,
    writes: u64,
}

impl Probe {
    pub(super) fn new(dir: TempDir) -> Option<Probe> {
        let folder = dir.path().canonicalize().ok()?;
        return Some(Probe {
            _dir: dir,
            file: folder.join("probe"),
            folder,
            writes: 0,
        });
    }

    /// Writes the probe, something else each time, so FSEvents tells of it
    pub(super) fn touch(&mut self) {
        self.writes += 1;
        if let Err(error) = fs::write(&self.file, self.writes.to_string()) {
            log::note(format_args!("Can't write the watcher's probe: {error}"));
        }
    }

    pub(super) fn is_named(&self, event: &Event) -> bool {
        return event
            .paths
            .iter()
            .any(|path| path.starts_with(&self.folder));
    }
}

/// Whether FSEvents keeps up, told by the probe: one is written every `PROBE_EVERY` while the workspace is attended,
/// and once one is overdue, changes are looked for by their stamps every `PROBE_EVERY`, from `PROBE_MARGIN` before the
/// last probe that came back, until one comes back, attended or not. Events come about in order, so changes made
/// before then were told of already.
pub(super) struct KeepingUp {
    /// When the probe on its way was written, by both clocks
    sent: Option<(Instant, SystemTime)>,
    /// Since when changes may not have been told of: a little before the last probe that came back was written, or
    /// when the watcher started, for which the index checks every stamp once
    caught_up_to: SystemTime,
    /// Since when the next look by stamps goes, while FSEvents is behind
    look_from: Option<SystemTime>,
    next: Instant,
}

/// What to do once `KeepingUp::deadline` passed
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Step {
    pub(super) is_probing: bool,
    /// Look for changes by their stamps since then
    pub(super) look_since: Option<SystemTime>,
}

impl KeepingUp {
    pub(super) fn new(now: Instant, started: SystemTime) -> KeepingUp {
        return KeepingUp {
            sent: None,
            caught_up_to: started,
            look_from: None,
            next: now,
        };
    }

    pub(super) fn deadline(&self) -> Instant {
        return self.next;
    }

    pub(super) fn step(&mut self, now: Instant, wall: SystemTime, is_attended: bool) -> Step {
        let Some((sent_at, sent_wall)) = self.sent else {
            if !is_attended {
                self.next = now + PROBE_EVERY;
                return Step {
                    is_probing: false,
                    look_since: None,
                };
            }
            self.sent = Some((now, wall));
            self.next = now + PROBE_LIMIT;
            return Step {
                is_probing: true,
                look_since: None,
            };
        };
        let since = self.look_from.unwrap_or(self.caught_up_to);
        self.look_from = Some(wall);
        self.next = now + PROBE_EVERY;
        // Another probe for one FSEvents may have dropped. It keeps the first one's time, so a late answer to that one
        // doesn't count for more than it tells.
        let is_lost = now - sent_at >= PROBE_LOST;
        if is_lost {
            self.sent = Some((now, sent_wall));
        }
        return Step {
            is_probing: is_lost,
            look_since: Some(since),
        };
    }

    /// The probe came back
    pub(super) fn caught_up(&mut self, now: Instant) {
        if let Some((_, wall)) = self.sent.take() {
            // Never before the start, whose changes the index checks by their stamps
            let since = wall.checked_sub(PROBE_MARGIN).unwrap_or(UNIX_EPOCH);
            self.caught_up_to = self.caught_up_to.max(since);
        }
        self.look_from = None;
        self.next = now + PROBE_EVERY;
    }
}

/// Whether someone may be watching for outside changes, so the watcher checks that FSEvents keeps up: while the window
/// is active, and for `ATTENDED_AFTER` once the watcher reported a change or Kioku's records changed. An agent's write
/// through `kioku mcp` credits it in the records, from another process, so their folder's stamp tells of it however
/// late FSEvents is; a stamp costs one look, where a probe is a write FSEvents has to deliver.
pub(super) struct Attention {
    /// The records' folder's change time at the last look
    records_at: Option<SystemTime>,
    until: Option<Instant>,
}

impl Attention {
    pub(super) fn new(records: Option<&Path>) -> Attention {
        return Attention {
            records_at: records.and_then(change_time),
            until: None,
        };
    }

    pub(super) fn heard(&mut self, now: Instant) {
        self.until = Some(now + ATTENDED_AFTER);
    }

    pub(super) fn is_attended(
        &mut self,
        records: Option<&Path>,
        now: Instant,
        is_window_active: bool,
    ) -> bool {
        let records_at = records.and_then(change_time);
        if records_at != self.records_at {
            self.records_at = records_at;
            self.heard(now);
        }
        return is_window_active || self.until.is_some_and(|until| now < until);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ms(n: u64) -> Duration {
        return Duration::from_millis(n);
    }

    #[test]
    fn looks_by_stamps_while_a_probe_is_overdue_until_one_comes_back() {
        let start = Instant::now();
        let started = UNIX_EPOCH + Duration::from_secs(1_000);
        let at = |n: u64| started + Duration::from_secs(n);
        let mut keeping_up = KeepingUp::new(start, started);
        let probing = Step {
            is_probing: true,
            look_since: None,
        };
        // Nobody watching: no probe, and another look at whether someone is a while later
        let idle = Step {
            is_probing: false,
            look_since: None,
        };
        assert_eq!(keeping_up.step(start, started, false), idle);
        assert_eq!(keeping_up.deadline(), start + PROBE_EVERY);
        let start = start + PROBE_EVERY;
        assert_eq!(keeping_up.step(start, started, true), probing);
        assert_eq!(keeping_up.deadline(), start + PROBE_LIMIT);

        // Back in time: FSEvents keeps up, and the next probe goes out a while later
        keeping_up.caught_up(start + ms(10));
        let second = start + ms(10) + PROBE_EVERY;
        assert_eq!(keeping_up.deadline(), second);
        assert_eq!(keeping_up.step(second, at(2), true), probing);

        // Overdue: changes are looked for from a little before the probe that came back, then from each look on,
        // attended or not
        let behind = second + PROBE_LIMIT;
        let looking = |since| Step {
            is_probing: false,
            look_since: Some(since),
        };
        assert_eq!(keeping_up.step(behind, at(3), false), looking(started));
        assert_eq!(keeping_up.deadline(), behind + PROBE_EVERY);
        assert_eq!(
            keeping_up.step(behind + PROBE_EVERY, at(5), false),
            looking(at(3))
        );

        // A probe that never comes back is written again, and still looked past
        let lost = second + PROBE_LOST;
        assert_eq!(
            keeping_up.step(lost, at(32), true),
            Step {
                is_probing: true,
                look_since: Some(at(5))
            }
        );

        // Once one comes back, FSEvents has told of everything until the first one went out
        keeping_up.caught_up(lost + ms(5));
        assert_eq!(
            keeping_up.step(keeping_up.deadline(), at(34), true),
            probing
        );
        let overdue = keeping_up.deadline();
        assert_eq!(
            keeping_up.step(overdue, at(35), true),
            looking((at(2) - PROBE_MARGIN).max(started))
        );
    }

    #[test]
    fn probes_while_the_window_is_active_and_a_minute_after_a_change() {
        let records = tempfile::tempdir().unwrap();
        let records = records.path();
        let start = Instant::now();
        let mut attention = Attention::new(Some(records));
        assert!(attention.is_attended(Some(records), start, true));
        assert!(!attention.is_attended(Some(records), start, false));

        // An agent's write through `kioku mcp` changes the records, which the window in the background hears of
        // only through FSEvents
        std::thread::sleep(ms(10));
        fs::write(records.join("attribution.json"), "{}").unwrap();
        assert!(attention.is_attended(Some(records), start + ms(10), false));
        assert!(attention.is_attended(Some(records), start + ATTENDED_AFTER, false));
        assert!(!attention.is_attended(Some(records), start + ms(10) + ATTENDED_AFTER, false));

        // As after an outside change the watcher reported
        let later = start + ATTENDED_AFTER * 2;
        attention.heard(later);
        assert!(attention.is_attended(Some(records), later + ATTENDED_AFTER - ms(1), false));
    }
}
