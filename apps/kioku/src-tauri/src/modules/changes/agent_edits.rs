//! Who made the changes that aren't the person's, and the merges that take their change out again.
//!
//! An agent connected through `kioku mcp` writes the workspace's files directly, like Claude Code edits files in
//! VS Code, through `pages::apply` like the app. Each write is recorded as trusted (see `files::trust`) and credited to
//! the agent's session in `attribution.json` in the workspace's local folder until the file is in a version. A change
//! made outside Kioku, by another editor, a script or a cloud folder, is credited the same way as soon as Kioku sees
//! it, to "Outside Kioku" (`credit_outside`), since Kioku can't know which app wrote it. The person sees each in
//! Changes under its author's mark and discards it like any change not in a version yet. A version of credited files
//! is their own, with `Kioku-Agent:` and `Kioku-Session:` trailers for agents and `Kioku-Outside:` for each file
//! changed outside Kioku, see `history::commands::make_version`.
//!
//! Each credit keeps the file as it would be without the credited writes, `before`. Taking their change out of the
//! file is then a three-way merge with the file's current text, see `without_agents`. That keeps edits the person
//! made in the same file before, between and after them, for Discard and for versions.

use crate::environment::git;
use crate::environment::keep;
use crate::modules::files::{self, trust};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// Who is writing: an agent and its session, or something outside Kioku, `Agent::outside`
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Agent {
    pub name: String,
    pub session: String,
}

/// The name and session changes made outside Kioku are credited under: one session, since Kioku can't tell apps apart
pub const OUTSIDE_NAME: &str = "Outside Kioku";
const OUTSIDE_SESSION: &str = "outside";

impl Agent {
    /// Whatever wrote a file outside Kioku
    pub fn outside() -> Agent {
        return Agent {
            name: OUTSIDE_NAME.to_string(),
            session: OUTSIDE_SESSION.to_string(),
        };
    }
}

/// One agent session's writes to a file not in a version yet, or the changes made outside Kioku
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attribution {
    /// The agent's name, such as "Claude Code"
    pub agent: String,
    pub session: String,
    /// What its writes to the file do, in the agent's words, oldest first
    #[serde(default)]
    pub reasons: Vec<String>,
    /// The name the agent gave its session's work, the message of their version
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    /// Blob id of the file as the agent last wrote it, `None` when it deleted or moved it
    #[serde(default)]
    pub written: Option<String>,
    /// Blob id of the file as it would be without this session's writes, `NO_FILE` when there was no file. `None`
    /// when it isn't known, see `attribute`, so the change can only be discarded with the whole file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    /// Unix milliseconds of its last write, later than every other credit's in the record, so the newest write has
    /// the largest time even when two land in the same millisecond, see `attribute`
    #[serde(default)]
    pub time: i64,
}

impl Attribution {
    /// Whether this credits changes made outside Kioku rather than an agent's
    pub fn is_outside(&self) -> bool {
        return self.session == OUTSIDE_SESSION;
    }

    /// The blobs it names, which a record that keeps it keeps in git (`environment::keep`)
    pub fn blobs(&self) -> impl Iterator<Item = String> + '_ {
        return [&self.written, &self.before]
            .into_iter()
            .flatten()
            .filter(|id| id.as_str() != NO_FILE)
            .cloned();
    }
}

/// `Attribution::before` of a file the session created
pub const NO_FILE: &str = "";

fn now_ms() -> i64 {
    return SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
}

/// The time for a write recorded now: the clock's, or just after the newest write in `map` when the clock isn't past
/// it, so the record's times keep the order the writes were made in
fn next_time(map: &BTreeMap<String, Vec<Attribution>>) -> i64 {
    let newest = map.values().flatten().map(|by| by.time).max().unwrap_or(0);
    return now_ms().max(newest + 1);
}

/// Stores `text` as a blob and returns its id
pub fn store_text(root: &Path, text: &str) -> Result<String, String> {
    let output = git::run_with_input(
        root,
        &["hash-object", "-w", "--stdin"],
        Some(text.as_bytes()),
    )?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(output.stdout.trim().to_string());
}

/// Stores `bytes` as a blob and returns its id
pub fn store_bytes(root: &Path, bytes: &[u8]) -> Result<String, String> {
    let output = git::run_bytes(root, &["hash-object", "-w", "--stdin"], Some(bytes))?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(String::from_utf8_lossy(&output.stdout).trim().to_string());
}

/// Blob id of a file on disk, stored so it can be read back later, or `None` when there is no file
pub fn disk_blob(root: &Path, rel: &str) -> Result<Option<String>, String> {
    let path = files::resolve(root, rel)?;
    if !path.is_file() {
        return Ok(None);
    }
    return git::store_file(root, rel).map(Some);
}

/// The file as it would be without the agents' writes credited in `by`, the credits of one file: their change, from
/// `before` to the newest write, is taken out of `current` by a three-way merge. Blob ids, `None` for no file.
/// `Ok(None)` when that can't be done cleanly: the person's edits and the agents' change the same or neighboring
/// lines, one side deleted a file the other edited, or the credits have no `before`.
pub fn without_agents(
    root: &Path,
    current: Option<String>,
    by: &[Attribution],
) -> Result<Option<Option<String>>, String> {
    // `attribute` keeps the session that wrote last at the end
    let Some(newest) = by.last() else {
        return Ok(Some(current));
    };
    let Some(before) = shared_before(by) else {
        return Ok(None);
    };
    return take_out(root, current, newest.written.clone(), before);
}

/// Whether the person's own edits are in a file's change beside the credits `by` hold: the file changed since the
/// newest credited write, or the file without the credited writes, `before`, isn't the last version, `head`, since the
/// person edited it before or between them. `now` and `head` are blob ids, `None` for no file. Always with no credits,
/// and when `before` isn't known.
pub fn has_persons_edits(by: &[Attribution], now: Option<&str>, head: Option<&str>) -> bool {
    let Some(newest) = by.last() else {
        return true;
    };
    if newest.written.as_deref() != now {
        return true;
    }
    return match shared_before(by) {
        Some(before) => before.as_deref() != head,
        None => true,
    };
}

/// The `before` every credit of a file holds, `Some(None)` for no file and `None` when it isn't known
fn shared_before(by: &[Attribution]) -> Option<Option<String>> {
    let before = by.first()?.before.as_ref()?;
    return Some((before != NO_FILE).then(|| before.clone()));
}

/// `current` with the change from `before` to `written` taken out, see `without_agents`
fn take_out(
    root: &Path,
    current: Option<String>,
    written: Option<String>,
    before: Option<String>,
) -> Result<Option<Option<String>>, String> {
    if current == written {
        return Ok(Some(before));
    }
    let (Some(current), Some(written), Some(before)) = (current, written, before) else {
        return Ok(None);
    };
    return match merge(root, &current, &written, &before)? {
        Some(bytes) => Ok(Some(Some(store_bytes(root, &bytes)?))),
        None => Ok(None),
    };
}

/// Three-way merge of the file's `current` text and the `proposed` text, both blob ids from `base`. `None` when they
/// change the same or neighboring lines.
pub fn merge(
    root: &Path,
    current: &str,
    base: &str,
    proposed: &str,
) -> Result<Option<Vec<u8>>, String> {
    let output = git::merge_blobs(root, [current, base, proposed], &[])?;
    return Ok(output.ok.then_some(output.stdout));
}

/// `merge` where the lines both change take `proposed`'s text, and the rest merges as usual
pub fn merge_keeping_proposed(
    root: &Path,
    current: &str,
    base: &str,
    proposed: &str,
) -> Result<Vec<u8>, String> {
    let output = git::merge_blobs(root, [current, base, proposed], &["--theirs"])?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(output.stdout);
}

// MARK: - Attribution

const RECORD: &str = "attribution";

/// Who wrote each file not in a version yet. A record that doesn't read fails, see `environment::keep`.
pub fn attribution(root: &Path) -> Result<BTreeMap<String, Vec<Attribution>>, String> {
    return keep::read(root, RECORD);
}

fn save_attribution(root: &Path, map: &BTreeMap<String, Vec<Attribution>>) -> Result<(), String> {
    let blobs = map
        .values()
        .flatten()
        .flat_map(Attribution::blobs)
        .collect();
    return keep::write(root, RECORD, map, blobs);
}

/// Credits `paths` as they are on disk now to the agent's session, each with the blob id it had before this write.
/// A summary names every file of the session. The caller holds the workspace's lock; `pages::apply` calls it for
/// every agent's change.
///
/// The credits of a file share one `before`: the file without any agent's writes. The first write sets it to the
/// file as found. When the file changed since the agents' last write, the person edited it meanwhile, so `before`
/// takes those edits in: the agents' change so far is taken out of the file as found. Where that isn't clean,
/// `before` becomes unknown, and the file's change can only be discarded as a whole until it is in a version.
pub fn attribute(
    root: &Path,
    paths: &[(String, Option<String>)],
    agent: &Agent,
    reason: &str,
    summary: Option<&str>,
) -> Result<(), String> {
    let mut writes = Vec::with_capacity(paths.len());
    for (path, found) in paths {
        writes.push((path.clone(), found.clone(), disk_blob(root, path)?));
    }
    return credit(root, writes, agent, reason, summary);
}

/// `attribute` with each file's blob as written, `None` for no file, stored already
fn credit(
    root: &Path,
    writes: Vec<(String, Option<String>, Option<String>)>,
    agent: &Agent,
    reason: &str,
    summary: Option<&str>,
) -> Result<(), String> {
    let mut map = attribution(root)?;
    let summary = summary.map(str::trim).filter(|s| !s.is_empty());
    // One write, so every path it touches shares its time
    let time = next_time(&map);
    for (path, found, written) in writes {
        let found = &found;
        let list = map.entry(path).or_default();
        let before = match list.last() {
            None => Some(found.clone().unwrap_or_else(|| NO_FILE.to_string())),
            Some(last) if last.written == *found => list[0].before.clone(),
            Some(_) => without_agents(root, found.clone(), list)?
                .map(|text| text.unwrap_or_else(|| NO_FILE.to_string())),
        };
        let mut by = match list.iter().position(|a| a.session == agent.session) {
            Some(index) => list.remove(index),
            None => Attribution {
                agent: agent.name.clone(),
                session: agent.session.clone(),
                reasons: Vec::new(),
                summary: None,
                written: None,
                before: None,
                time: 0,
            },
        };
        if !reason.is_empty() && !by.reasons.iter().any(|r| r == reason) {
            by.reasons.push(reason.to_string());
        }
        by.written = written;
        by.time = time;
        // The session that wrote last goes at the end, see `without_agents`
        list.push(by);
        for credit in list.iter_mut() {
            credit.before = before.clone();
        }
    }
    if let Some(summary) = summary {
        for by in map.values_mut().flatten() {
            if by.session == agent.session {
                by.summary = Some(summary.to_string());
            }
        }
    }
    return save_attribution(root, &map);
}

/// Credits outside changes Kioku found to "Outside Kioku", as `attribute` credits an agent's write, and records their
/// files as trusted, so each waits in Changes as an agent's change does and is discarded the same way. A file gone
/// is recorded as a deletion that keeps what Kioku last knew of it, so Revert brings it back. The caller holds the
/// workspace's lock.
pub fn credit_outside(root: &Path, found: Vec<trust::Outside>) -> Result<(), String> {
    if found.is_empty() {
        return Ok(());
    }
    let present: Vec<String> = found
        .iter()
        .filter(|o| root.join(&o.path).is_file())
        .map(|o| o.path.clone())
        .collect();
    // One git call per 500 files, since a script or a sync can change thousands
    let ids = git::store_files(root, &present)?;
    if ids.len() != present.len() {
        return Err("git didn't store every file".to_string());
    }
    let stored: Vec<(String, String)> = present.into_iter().zip(ids).collect();
    let by_path: HashMap<&str, &str> = stored
        .iter()
        .map(|(p, id)| (p.as_str(), id.as_str()))
        .collect();
    let written = |path: &str| by_path.get(path).map(|id| id.to_string());
    let mut gone = Vec::new();
    let mut unknown = Vec::new();
    let mut writes = Vec::with_capacity(found.len());
    for outside in found {
        let now = written(&outside.path);
        match (&now, &outside.known) {
            (Some(_), _) => {}
            (None, Some(known)) => gone.push((outside.path.clone(), known.clone())),
            (None, None) => unknown.push(outside.path.clone()),
        }
        writes.push((outside.path, outside.known, now));
    }
    credit(root, writes, &Agent::outside(), "", None)?;
    trust::record_ids(root, &stored)?;
    trust::record_deleted(root, &gone)?;
    if !unknown.is_empty() {
        trust::record(root, &unknown)?;
    }
    return Ok(());
}

/// Credits the outside changes among `paths` before a write changes them, so a write never makes such a change its
/// author's. The caller holds the workspace's lock.
pub fn credit_outside_at(root: &Path, paths: &[String]) -> Result<(), String> {
    return credit_outside(root, trust::outside_changes(root, paths)?);
}

/// Credits every outside change of the workspace, and answers the changes not in a version yet as they are then.
/// The caller holds the workspace's lock.
pub fn credited_changes(root: &Path) -> Result<Vec<trust::Change>, String> {
    let mut list = trust::changes(root)?;
    let found = trust::outside_in(root, &mut list)?;
    credit_outside(root, found)?;
    return Ok(list);
}

/// Commit trailers for the authors credited with `paths`: `Kioku-Agent:` and `Kioku-Session:` per agent session, then
/// `Kioku-Outside:` per file changed outside Kioku
pub fn trailers(root: &Path, paths: &[String]) -> Result<String, String> {
    let map = attribution(root)?;
    let mut seen: Vec<(&str, &str)> = Vec::new();
    let mut outside: Vec<&str> = Vec::new();
    for path in paths {
        for by in map.get(path).into_iter().flatten() {
            if by.is_outside() {
                if !outside.contains(&path.as_str()) {
                    outside.push(path);
                }
                continue;
            }
            let key = (by.agent.as_str(), by.session.as_str());
            if !seen.contains(&key) {
                seen.push(key);
            }
        }
    }
    let agents = seen
        .iter()
        .map(|(agent, session)| format!("Kioku-Agent: {agent}\nKioku-Session: {session}"));
    outside.sort_unstable();
    let outside = outside.iter().map(|path| format!("Kioku-Outside: {path}"));
    return Ok(agents.chain(outside).collect::<Vec<_>>().join("\n"));
}

/// Files an agent wrote that aren't in a version yet
pub fn attributed_paths(root: &Path) -> Result<HashSet<String>, String> {
    return Ok(attribution(root)?.into_keys().collect());
}

/// The message for a version of `paths`, when one agent session wrote them all: the summary it gave, else the reason
/// of its first write
pub fn version_title(root: &Path, paths: &[String]) -> Result<Option<String>, String> {
    let map = attribution(root)?;
    let mut entries: Vec<&Attribution> =
        paths.iter().filter_map(|p| map.get(p)).flatten().collect();
    let Some(first) = entries.first() else {
        return Ok(None);
    };
    if entries.iter().any(|by| by.session != first.session) {
        return Ok(None);
    }
    // The session's summary, which a credit made after it was given, such as at a moved file's old path, lacks
    if let Some(summary) = entries.iter().find_map(|by| by.summary.clone()) {
        return Ok(Some(summary));
    }
    entries.sort_by_key(|by| by.time);
    return Ok(entries
        .iter()
        .find_map(|by| by.reasons.first())
        .map(|r| r.trim().to_string())
        .filter(|r| !r.is_empty()));
}

/// Who is credited with changes: the agents by name, and whether anything outside Kioku is
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Credited {
    pub agents: Vec<String>,
    pub outside: bool,
}

impl Credited {
    fn add(&mut self, by: &Attribution) {
        if by.is_outside() {
            self.outside = true;
        } else if !self.agents.contains(&by.agent) {
            self.agents.push(by.agent.clone());
        }
    }
}

/// Who is credited with `paths`
pub fn credited(root: &Path, paths: &[String]) -> Result<Credited, String> {
    let map = attribution(root)?;
    let mut credited = Credited::default();
    for by in paths.iter().filter_map(|p| map.get(p)).flatten() {
        credited.add(by);
    }
    return Ok(credited);
}

/// Who is credited with `rel` and wrote every one of `lines` in their last write of it, so a block of lines not in a
/// version can be credited to the agent, or the outside change, that wrote them
pub fn credited_with_lines(root: &Path, rel: &str, lines: &[&str]) -> Result<Credited, String> {
    let mut credited = Credited::default();
    for by in attribution(root)?.remove(rel).unwrap_or_default() {
        let Some(text) = by
            .written
            .as_deref()
            .and_then(|id| git::read_blob(root, id).ok().flatten())
        else {
            continue;
        };
        let written: Vec<&str> = text.lines().collect();
        if lines.iter().all(|line| written.contains(line)) {
            credited.add(&by);
        }
    }
    return Ok(credited);
}

/// Drops credits for files without a change not in a version, after a commit, a pull or a discard. The caller holds
/// the workspace's lock.
pub fn prune_attribution_locked(root: &Path) -> Result<(), String> {
    if attribution(root)?.is_empty() {
        return Ok(());
    }
    let dirty = trust::changed_paths(root)?;
    return retain(root, |path| dirty.contains(path));
}

/// `prune_attribution_locked` for a caller that knows which files still have a change not in a version, `changed`
pub fn prune_attribution_but_locked(root: &Path, changed: &HashSet<String>) -> Result<(), String> {
    return retain(root, |path| changed.contains(path));
}

/// Moves the credits of files a rename or move took along, `(from, to)`, to their new paths, for the person's moves
/// and agents' alike, so an agent's change or one made outside Kioku stays credited wherever the file goes. Answers
/// the new paths that took credits. The caller holds the workspace's lock.
pub fn follow_moves_locked(
    root: &Path,
    moves: &[(String, String)],
) -> Result<HashSet<String>, String> {
    let mut map = attribution(root)?;
    let taken: Vec<(String, Vec<Attribution>)> = moves
        .iter()
        .filter_map(|(from, to)| map.remove(from).map(|list| (to.clone(), list)))
        .collect();
    if taken.is_empty() {
        return Ok(HashSet::new());
    }
    let followed = taken.iter().map(|(to, _)| to.clone()).collect();
    map.extend(taken);
    save_attribution(root, &map)?;
    return Ok(followed);
}

/// Drops the credits for `path`, once the agents' change to it is discarded. The caller holds the workspace's lock.
pub fn forget_locked(root: &Path, path: &str) -> Result<(), String> {
    return retain(root, |p| p != path);
}

/// Sets the credits of `path` as a Discard found them, `changes::discarded`, for its Undo, which puts the file back as
/// it was. The caller holds the workspace's lock.
pub fn put_back_locked(root: &Path, path: &str, credits: Vec<Attribution>) -> Result<(), String> {
    let mut map = attribution(root)?;
    if credits.is_empty() {
        if map.remove(path).is_none() {
            return Ok(());
        }
    } else {
        map.insert(path.to_string(), credits);
    }
    return save_attribution(root, &map);
}

/// Drops the credits for `paths`, once a version holds the agents' change to them as it was listed, even where
/// another app wrote the file since. The caller holds the workspace's lock.
pub fn forget_versioned_locked(root: &Path, paths: &[String]) -> Result<(), String> {
    return retain(root, |p| !paths.iter().any(|path| path == p));
}

fn retain(root: &Path, keep: impl Fn(&str) -> bool) -> Result<(), String> {
    let mut map = attribution(root)?;
    let before = map.len();
    map.retain(|path, _| keep(path));
    if map.len() != before {
        save_attribution(root, &map)?;
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::KiokuError;
    use crate::modules::files::trust;
    use crate::modules::history;
    use crate::modules::pages::apply::{Author, Base, Done, Merge, Op, Wrote};
    use crate::modules::testing::{agent_write as write, Edit};
    use std::fs;

    /// A workspace whose one page, Note.md, is in its first version
    fn note_in_a_version() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        crate::modules::testing::opened(dir.path());
        files::write(dir.path(), "Note.md", "one\ntwo\nthree\n").unwrap();
        trust::trust_current(dir.path(), &["Note.md".to_string()]).unwrap();
        history::git::commit(dir.path(), &["Note.md".to_string()], "Start").unwrap();
        return dir;
    }

    fn agent() -> Agent {
        return Agent {
            name: "Claude Code".to_string(),
            session: "session-1".to_string(),
        };
    }

    fn edit(root: &Path, base: Option<String>, text: &str) -> Result<Wrote, KiokuError> {
        return write(
            root,
            &agent(),
            "Note.md",
            Edit::Text {
                base,
                text: text.to_string(),
            },
            "Shout two",
            None,
        );
    }

    fn read(root: &Path) -> String {
        return fs::read_to_string(root.join("Note.md")).unwrap();
    }

    fn origin(root: &Path, rel: &str) -> Option<trust::Origin> {
        return trust::changes(root)
            .unwrap()
            .into_iter()
            .find(|c| c.path == rel)
            .map(|c| c.origin);
    }

    #[test]
    fn an_edit_is_written_at_once_and_credited_to_the_agent() {
        let dir = note_in_a_version();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();

        assert_eq!(
            edit(root, base.clone(), "one\nTWO\nthree\n"),
            Ok(Wrote::Written)
        );

        assert_eq!(read(root), "one\nTWO\nthree\n");
        // Trusted, so it waits as a change not in a version yet, not as an outside change
        assert_eq!(origin(root, "Note.md"), Some(trust::Origin::You));
        let by = attribution(root).unwrap().remove("Note.md").unwrap();
        assert_eq!(by.len(), 1);
        assert_eq!(by[0].agent, "Claude Code");
        assert_eq!(by[0].reasons, vec!["Shout two".to_string()]);
        assert_eq!(by[0].written, disk_blob(root, "Note.md").unwrap());
        // The file before the agent's first write, for taking its change out again
        assert_eq!(by[0].before, base);
    }

    #[test]
    fn an_edit_from_an_older_base_merges_with_the_persons_edit() {
        let dir = note_in_a_version();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        files::write(root, "Note.md", "one\ntwo\nthree\nfour\n").unwrap();
        trust::trust_current(root, &["Note.md".to_string()]).unwrap();

        assert_eq!(edit(root, base, "ONE\ntwo\nthree\n"), Ok(Wrote::Merged));
        assert_eq!(read(root), "ONE\ntwo\nthree\nfour\n");
    }

    #[test]
    fn an_edit_that_overlaps_the_persons_edit_is_refused() {
        let dir = note_in_a_version();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        files::write(root, "Note.md", "one\nmine\nthree\n").unwrap();
        trust::trust_current(root, &["Note.md".to_string()]).unwrap();

        let error = edit(root, base, "one\nTWO\nthree\n").unwrap_err().message;
        assert!(error.contains("changed since you read it"), "{error}");
        assert_eq!(read(root), "one\nmine\nthree\n");
        assert!(attribution(root).unwrap().is_empty());
    }

    fn outside(root: &Path) -> Option<Attribution> {
        return attribution(root)
            .unwrap()
            .remove("Note.md")
            .unwrap_or_default()
            .into_iter()
            .find(|by| by.is_outside());
    }

    #[test]
    fn an_outside_change_is_credited_to_outside_kioku_from_what_kioku_last_had() {
        let dir = note_in_a_version();
        let root = dir.path();
        files::write(root, "Note.md", "one\nmine\nthree\n").unwrap();
        trust::trust_current(root, &["Note.md".to_string()]).unwrap();
        let mine = disk_blob(root, "Note.md").unwrap();
        fs::write(root.join("Note.md"), "one\nmine\nthree\nfour elsewhere\n").unwrap();

        let list = crate::environment::workspace::locked(root, || credited_changes(root)).unwrap();

        // The person's, as far as the trust record goes, with the change credited
        assert_eq!(list[0].origin, trust::Origin::You);
        let by = outside(root).unwrap();
        assert_eq!(by.agent, OUTSIDE_NAME);
        assert_eq!(by.written, disk_blob(root, "Note.md").unwrap());
        assert_eq!(by.before, mine);
        assert!(by.reasons.is_empty());
        // Seen again, nothing more is credited
        crate::environment::workspace::locked(root, || credited_changes(root)).unwrap();
        assert_eq!(attribution(root).unwrap()["Note.md"].len(), 1);
    }

    #[test]
    fn an_agents_write_over_an_outside_change_merges_and_both_are_credited() {
        let dir = note_in_a_version();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        fs::write(root.join("Note.md"), "one\ntwo\nthree\nfour elsewhere\n").unwrap();

        assert_eq!(
            edit(root, base.clone(), "ONE\ntwo\nthree\n"),
            Ok(Wrote::Merged)
        );

        assert_eq!(read(root), "ONE\ntwo\nthree\nfour elsewhere\n");
        let by = attribution(root).unwrap().remove("Note.md").unwrap();
        let names: Vec<&str> = by.iter().map(|b| b.agent.as_str()).collect();
        assert_eq!(names, vec![OUTSIDE_NAME, "Claude Code"]);
        // Both credits start from the last version, so Discard takes both changes out
        assert!(by.iter().all(|b| b.before == base));
        let without = without_agents(root, disk_blob(root, "Note.md").unwrap(), &by).unwrap();
        assert_eq!(without, Some(base));
    }

    #[test]
    fn the_persons_typing_merges_with_an_outside_change_and_wins_where_both_changed() {
        let dir = note_in_a_version();
        let root = dir.path();
        let typed_from = "one\ntwo\nthree\n".to_string();
        fs::write(
            root.join("Note.md"),
            "one\nTWO elsewhere\nthree\nfour elsewhere\n",
        )
        .unwrap();

        // The window's save of typing made from the text before the outside change
        let op = Op::Write {
            path: "Note.md".to_string(),
            text: "one\ntwo typed\nthree\n".to_string(),
            base: Base::Text(typed_from),
            merge: Merge::KeepNew,
        };
        let done = crate::modules::pages::apply::apply_one(root, &Author::You, op).unwrap();

        assert!(matches!(done, Done::Wrote(Wrote::Replaced)), "{done:?}");
        // The typing took the line both changed, and the outside change's other line stays
        assert_eq!(read(root), "one\ntwo typed\nthree\nfour elsewhere\n");
        let by = outside(root).unwrap();
        assert_eq!(
            git::read_blob(root, by.written.as_deref().unwrap())
                .unwrap()
                .as_deref(),
            Some("one\nTWO elsewhere\nthree\nfour elsewhere\n")
        );
        // Where both changed the same line they read as one change, so Discard offers the whole file, as for an agent
        let current = disk_blob(root, "Note.md").unwrap();
        let by = attribution(root).unwrap().remove("Note.md").unwrap();
        assert_eq!(without_agents(root, current, &by).unwrap(), None);
    }

    #[test]
    fn a_version_of_outside_changes_carries_their_trailer() {
        let dir = note_in_a_version();
        let root = dir.path();
        fs::write(root.join("Note.md"), "one\ntwo\nthree\nfour elsewhere\n").unwrap();
        fs::write(root.join("New.md"), "from a script\n").unwrap();

        let root_path = root.to_string_lossy().to_string();
        let saved =
            crate::modules::history::commands::make_version(root_path.clone(), None).unwrap();

        assert_eq!(saved, 1);
        let body = git::run_ok(root, &["log", "-1", "--format=%B"]).unwrap();
        assert!(
            body.contains("Kioku-Outside: New.md\nKioku-Outside: Note.md"),
            "{body}"
        );
        assert!(!body.contains("Kioku-Agent:"), "{body}");
        let version = &crate::modules::history::git::log(root, None, None, 1).unwrap()[0];
        assert_eq!(
            version.outside,
            vec!["New.md".to_string(), "Note.md".to_string()]
        );
        assert!(version.agents.is_empty());
        assert!(attribution(root).unwrap().is_empty());
        assert!(trust::changes(root).unwrap().is_empty());
    }

    #[test]
    fn an_edit_that_changes_nothing_credits_nobody() {
        let dir = note_in_a_version();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();

        assert_eq!(edit(root, base, "one\ntwo\nthree\n"), Ok(Wrote::Unchanged));
        assert!(attribution(root).unwrap().is_empty());
    }

    #[test]
    fn credits_follow_a_page_the_person_or_an_agent_moves() {
        let dir = note_in_a_version();
        let root = dir.path();
        let root_path = root.to_string_lossy().to_string();
        let base = disk_blob(root, "Note.md").unwrap();
        edit(root, base.clone(), "one\nTWO\nthree\n").unwrap();
        fs::write(root.join("Note.md"), "one\nTWO\nthree\nfour elsewhere\n").unwrap();

        // The person moves it: the agent's credit and the outside change's go with it
        crate::modules::pages::commands::rename_path(
            root_path.clone(),
            "Note.md".into(),
            "Notes/Note.md".into(),
        )
        .unwrap();
        let map = attribution(root).unwrap();
        assert!(!map.contains_key("Note.md"));
        let names: Vec<&str> = map["Notes/Note.md"]
            .iter()
            .map(|b| b.agent.as_str())
            .collect();
        assert_eq!(names, vec!["Claude Code", OUTSIDE_NAME]);

        // An agent moves it on: still credited, and Discard takes every credited change out where it is now
        write(
            root,
            &agent(),
            "Notes/Note.md",
            Edit::Rename {
                to: "Archive/Note.md".to_string(),
            },
            "File it",
            None,
        )
        .unwrap();
        let by = attribution(root)
            .unwrap()
            .remove("Archive/Note.md")
            .unwrap();
        assert!(by.iter().any(|b| b.is_outside()));
        assert!(by.iter().all(|b| b.before == base));
        let now = disk_blob(root, "Archive/Note.md").unwrap();
        assert_eq!(without_agents(root, now, &by).unwrap(), Some(base));
    }

    #[test]
    fn renaming_moves_files_that_are_not_text_byte_for_byte() {
        let dir = note_in_a_version();
        let root = dir.path();
        let bytes: Vec<u8> = vec![0x89, b'P', b'N', b'G', 0xff, 0x00, 0xfe];
        fs::write(root.join("logo.png"), &bytes).unwrap();
        trust::trust_current(root, &["logo.png".to_string()]).unwrap();
        history::git::commit(root, &["logo.png".to_string()], "Logo").unwrap();

        write(
            root,
            &agent(),
            "logo.png",
            Edit::Rename {
                to: "images/logo.png".to_string(),
            },
            "Tidy",
            None,
        )
        .unwrap();
        assert_eq!(fs::read(root.join("images/logo.png")).unwrap(), bytes);
    }

    #[test]
    fn create_rename_and_delete_are_credited_on_every_path_they_touch() {
        let dir = note_in_a_version();
        let root = dir.path();
        let create = |path: &str| {
            write(
                root,
                &agent(),
                path,
                Edit::Text {
                    base: None,
                    text: "new\n".to_string(),
                },
                "Start it",
                Some("Tidy the notes"),
            )
        };
        create("Ideas.md").unwrap();
        assert!(create("Ideas.md")
            .unwrap_err()
            .message
            .contains("already exists"));
        write(
            root,
            &agent(),
            "Ideas.md",
            Edit::Rename {
                to: "Plans/Ideas.md".to_string(),
            },
            "Move it",
            None,
        )
        .unwrap();
        write(root, &agent(), "Note.md", Edit::Delete, "Not needed", None).unwrap();

        assert!(!root.join("Ideas.md").exists());
        assert_eq!(
            fs::read_to_string(root.join("Plans/Ideas.md")).unwrap(),
            "new\n"
        );
        assert!(!root.join("Note.md").exists());
        let map = attribution(root).unwrap();
        assert!(map.contains_key("Plans/Ideas.md"));
        assert!(map.contains_key("Note.md"));
        // The summary names the session's work, the version's message
        let paths: Vec<String> = map.keys().cloned().collect();
        assert_eq!(
            version_title(root, &paths).unwrap(),
            Some("Tidy the notes".to_string())
        );
        assert_eq!(origin(root, "Plans/Ideas.md"), Some(trust::Origin::You));
    }

    #[test]
    fn the_newest_write_has_the_latest_time_even_in_the_same_second() {
        let dir = note_in_a_version();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        let start = now_ms();
        let create = |path: &str| {
            write(
                root,
                &agent(),
                path,
                Edit::Text {
                    base: None,
                    text: "new\n".to_string(),
                },
                "Start it",
                None,
            )
            .unwrap()
        };
        let time = |path: &str| attribution(root).unwrap()[path][0].time;

        // Back to back, well within one second, to files whose path order is the reverse of the writes'
        create("Zebra.md");
        edit(root, base, "one\nTWO\nthree\n").unwrap();
        create("Apple.md");
        assert!(time("Zebra.md") < time("Note.md"));
        assert!(time("Note.md") < time("Apple.md"));
        // Milliseconds of the clock
        assert!((start..start + 60_000).contains(&time("Zebra.md")));

        // A write while the clock is behind the newest, such as after it was set back, still comes after it
        let ahead = now_ms() + 60_000;
        let mut map = attribution(root).unwrap();
        map.get_mut("Apple.md").unwrap()[0].time = ahead;
        save_attribution(root, &map).unwrap();
        create("Ideas.md");
        assert_eq!(time("Ideas.md"), ahead + 1);
    }

    #[test]
    fn lines_are_credited_to_the_agent_that_wrote_them() {
        let dir = note_in_a_version();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        edit(root, base, "one\nTWO\nthree\n").unwrap();

        assert_eq!(
            credited_with_lines(root, "Note.md", &["TWO"])
                .unwrap()
                .agents,
            vec!["Claude Code".to_string()]
        );
        assert_eq!(
            credited_with_lines(root, "Note.md", &["mine"]).unwrap(),
            Credited::default()
        );
    }

    #[test]
    fn saving_a_version_carries_the_trailers_and_forgets_them() {
        let dir = note_in_a_version();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        edit(root, base, "one\nTWO\nthree\n").unwrap();

        let root_path = root.to_string_lossy().to_string();
        crate::modules::history::commands::make_version(root_path, Some("Edit Note".to_string()))
            .unwrap();

        let body = git::run_ok(root, &["log", "-1", "--format=%B"]).unwrap();
        assert!(body.contains("Kioku-Agent: Claude Code"), "{body}");
        assert!(body.contains("Kioku-Session: session-1"), "{body}");
        assert!(trailers(root, &["Note.md".to_string()]).unwrap().is_empty());
    }
}
