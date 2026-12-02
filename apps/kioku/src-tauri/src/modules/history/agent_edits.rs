//! Who made agents' edits through `kioku mcp`, and the merges that take their change out again.
//!
//! An agent connected through `kioku mcp` writes the workspace's files directly, like Claude Code edits files in
//! VS Code, through `pages::apply` like the app. Each write is recorded as trusted (see `trust.rs`), so it is no
//! outside change, and credited to the agent's session in `attribution.json` in the workspace's local folder until the file is in a
//! version. The person sees it in Changes under the agent's avatar and discards it like any change not in a version
//! yet. A version of credited files is the agent's own, with `Kioku-Agent:` and `Kioku-Session:` trailers, see
//! `history::commands::make_version`.
//!
//! Each credit keeps the file as it would be without the session's writes, `before`. Taking the session's change
//! out of the file is then a three-way merge with the file's current text, see `without_agents`. That keeps edits
//! the person made in the same file before, between and after the agent's writes, for Discard and for versions.

use crate::environment::git;
use crate::environment::keep;
use crate::modules::files::{self, trust};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// Who is writing: an agent and its session
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Agent {
    pub name: String,
    pub session: String,
}

/// One agent session's writes to a file not in a version yet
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
        .flat_map(|by| [by.written.clone(), by.before.clone()])
        .flatten()
        .filter(|id| id != NO_FILE)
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
    let mut map = attribution(root)?;
    let summary = summary.map(str::trim).filter(|s| !s.is_empty());
    // One write, so every path it touches shares its time
    let time = next_time(&map);
    for (path, found) in paths {
        let written = disk_blob(root, path)?;
        let list = map.entry(path.clone()).or_default();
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

/// Commit trailers for the agents credited with `paths`
pub fn trailers(root: &Path, paths: &[String]) -> Result<String, String> {
    let map = attribution(root)?;
    let mut seen: Vec<(&str, &str)> = Vec::new();
    for by in paths.iter().filter_map(|p| map.get(p)).flatten() {
        let key = (by.agent.as_str(), by.session.as_str());
        if !seen.contains(&key) {
            seen.push(key);
        }
    }
    return Ok(seen
        .iter()
        .map(|(agent, session)| format!("Kioku-Agent: {agent}\nKioku-Session: {session}"))
        .collect::<Vec<_>>()
        .join("\n"));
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
    if let Some(summary) = &first.summary {
        return Ok(Some(summary.clone()));
    }
    entries.sort_by_key(|by| by.time);
    return Ok(entries
        .iter()
        .find_map(|by| by.reasons.first())
        .map(|r| r.trim().to_string())
        .filter(|r| !r.is_empty()));
}

/// The agents credited with `paths`
pub fn attributed_agents(root: &Path, paths: &[String]) -> Result<Vec<String>, String> {
    let map = attribution(root)?;
    let mut agents: Vec<String> = Vec::new();
    for by in paths.iter().filter_map(|p| map.get(p)).flatten() {
        if !agents.contains(&by.agent) {
            agents.push(by.agent.clone());
        }
    }
    return Ok(agents);
}

/// The agents credited with `rel` whose last write of it has every one of `lines`, so a block of lines not in a
/// version can be credited to the agent that wrote them
pub fn agents_with_lines(root: &Path, rel: &str, lines: &[&str]) -> Result<Vec<String>, String> {
    let mut agents: Vec<String> = Vec::new();
    for by in attribution(root)?.remove(rel).unwrap_or_default() {
        if agents.contains(&by.agent) {
            continue;
        }
        let Some(text) = by
            .written
            .as_deref()
            .and_then(|id| git::read_blob(root, id).ok().flatten())
        else {
            continue;
        };
        let written: Vec<&str> = text.lines().collect();
        if lines.iter().all(|line| written.contains(line)) {
            agents.push(by.agent);
        }
    }
    return Ok(agents);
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

/// Drops the credits for `path`, once the agents' change to it is discarded. The caller holds the workspace's lock.
pub fn forget_locked(root: &Path, path: &str) -> Result<(), String> {
    return retain(root, |p| p != path);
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
    use crate::modules::pages::apply::Wrote;
    use crate::modules::testing::{agent_write as write, Edit};
    use std::fs;

    fn workspace() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        git::init_if_needed(dir.path()).unwrap();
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
        let dir = workspace();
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
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        files::write(root, "Note.md", "one\ntwo\nthree\nfour\n").unwrap();
        trust::trust_current(root, &["Note.md".to_string()]).unwrap();

        assert_eq!(edit(root, base, "ONE\ntwo\nthree\n"), Ok(Wrote::Merged));
        assert_eq!(read(root), "ONE\ntwo\nthree\nfour\n");
    }

    #[test]
    fn an_edit_that_overlaps_the_persons_edit_is_refused() {
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        files::write(root, "Note.md", "one\nmine\nthree\n").unwrap();
        trust::trust_current(root, &["Note.md".to_string()]).unwrap();

        let error = edit(root, base, "one\nTWO\nthree\n").unwrap_err().message;
        assert!(error.contains("changed since you read it"), "{error}");
        assert_eq!(read(root), "one\nmine\nthree\n");
        assert!(attribution(root).unwrap().is_empty());
    }

    #[test]
    fn a_file_with_an_outside_change_is_refused() {
        let dir = workspace();
        let root = dir.path();
        fs::write(root.join("Note.md"), "edited elsewhere\n").unwrap();
        let base = disk_blob(root, "Note.md").unwrap();

        let error = edit(root, base, "agent\n").unwrap_err().message;
        assert!(error.contains("outside Kioku"), "{error}");
        assert_eq!(read(root), "edited elsewhere\n");
    }

    #[test]
    fn an_edit_that_changes_nothing_credits_nobody() {
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();

        assert_eq!(edit(root, base, "one\ntwo\nthree\n"), Ok(Wrote::Unchanged));
        assert!(attribution(root).unwrap().is_empty());
    }

    #[test]
    fn renaming_moves_files_that_are_not_text_byte_for_byte() {
        let dir = workspace();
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
        let dir = workspace();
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
        let dir = workspace();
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
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        edit(root, base, "one\nTWO\nthree\n").unwrap();

        assert_eq!(
            agents_with_lines(root, "Note.md", &["TWO"]).unwrap(),
            vec!["Claude Code".to_string()]
        );
        assert!(agents_with_lines(root, "Note.md", &["mine"])
            .unwrap()
            .is_empty());
    }

    #[test]
    fn saving_a_version_carries_the_trailers_and_forgets_them() {
        let dir = workspace();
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
