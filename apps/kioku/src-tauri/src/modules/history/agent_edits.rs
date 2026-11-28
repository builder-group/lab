//! Agents' edits through `kioku mcp`, and who made them.
//!
//! An agent connected through `kioku mcp` writes the workspace's files directly, like Claude Code edits files in
//! VS Code. Each write is recorded as trusted (see `trust.rs`), so it is no outside change, and credited to the
//! agent's session in `.git/kioku/attribution.json` until the file is in a version. The person sees it in Changes
//! under the agent's avatar and discards it like any change not in a version yet. A version of credited files is the
//! agent's own, with `Kioku-Agent:` and `Kioku-Session:` trailers, see `history::commands::make_version`.
//!
//! Each credit keeps the file as it would be without the session's writes, `before`. Taking the session's change
//! out of the file is then a three-way merge with the file's current text, see `without_agents`. That keeps edits
//! the person made in the same file before, between and after the agent's writes, for Discard and for versions.

use crate::modules::files::{self, trust};
use crate::modules::history::git;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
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
    /// Blob id of the file as it would be without this session's writes, `NO_FILE` when there was no file. `None` in
    /// a credit from before Kioku kept it, whose change can only be discarded with the whole file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    /// Unix seconds of its last write
    #[serde(default)]
    pub time: i64,
}

/// What an agent does to a file
#[derive(Debug, Clone)]
pub enum Edit {
    /// New text for the file. `base` is the blob id of the text the agent read, `None` for a new file.
    Text {
        base: Option<String>,
        text: String,
    },
    Delete,
    Rename {
        to: String,
    },
}

/// What a write did
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Written {
    Written,
    /// The file changed since the agent read it, and its edit was merged with those changes
    Merged,
    /// The file already had this text
    Unchanged,
}

/// `Attribution::before` of a file the session created
pub const NO_FILE: &str = "";

fn kioku_dir(root: &Path) -> PathBuf {
    return root.join(".git").join("kioku");
}

fn now() -> i64 {
    return SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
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

fn read_blob(root: &Path, id: &str) -> Result<Vec<u8>, String> {
    return git::read_blob_bytes(root, id)?.ok_or_else(|| format!("Missing content {id}"));
}

/// Writes an agent's edit of `rel` to disk and credits it to the agent. Text written from an older `base` is merged
/// three ways with what the file has now, and refused where both change the same or neighbouring lines. A file with
/// a change made outside Kioku waiting for review is refused, since writing over it would make that change the
/// agent's.
pub fn write(
    root: &Path,
    agent: &Agent,
    rel: &str,
    edit: Edit,
    reason: &str,
    summary: Option<&str>,
) -> Result<Written, String> {
    return trust::locked(root, || {
        let to = match &edit {
            Edit::Rename { to } => Some(to.as_str()),
            _ => None,
        };
        for path in [Some(rel), to].into_iter().flatten() {
            if trust::has_outside_change(root, path)? {
                return Err(format!(
                    "{path} has a change made outside Kioku that waits for the person's review. It can't be changed until they keep or discard it."
                ));
            }
        }
        let current = disk_blob(root, rel)?;
        let mut touched = vec![rel.to_string()];
        // A rename's target is checked to be free below, so it had no file
        let mut found = vec![current.clone()];
        let mut written = Written::Written;
        match edit {
            Edit::Text { base, text } => {
                let content = match (&current, &base) {
                    (None, None) => text.into_bytes(),
                    (Some(_), None) => return Err(format!("{rel} already exists")),
                    (None, Some(_)) => {
                        return Err(format!(
                            "{rel} was deleted since you read it. list_pages shows what exists."
                        ))
                    }
                    (Some(current), Some(base)) if current == base => text.into_bytes(),
                    (Some(current), Some(base)) => {
                        let proposed = store_text(root, &text)?;
                        written = Written::Merged;
                        merge(root, current, base, &proposed)?.ok_or_else(|| {
                            format!("{rel} changed since you read it, and your edit overlaps those changes. Read it again and redo the edit.")
                        })?
                    }
                };
                if let Some(current) = &current {
                    if read_blob(root, current)? == content {
                        return Ok(Written::Unchanged);
                    }
                }
                files::write_bytes(root, rel, &content)?;
            }
            Edit::Delete => {
                if current.is_none() {
                    return Err(format!("No page at {rel}"));
                }
                files::remove(root, rel)?;
            }
            Edit::Rename { to } => {
                let target = files::resolve(root, &to)?;
                if target.exists() {
                    return Err(format!("{to} already exists"));
                }
                let source = files::resolve(root, rel)?;
                if !source.is_file() {
                    return Err(format!("No page at {rel}"));
                }
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                fs::rename(&source, &target).map_err(|e| e.to_string())?;
                touched.push(to);
                found.push(None);
            }
        }
        trust::record(root, &touched)?;
        let touched: Vec<(String, Option<String>)> = touched.into_iter().zip(found).collect();
        attribute(root, &touched, agent, reason, summary)?;
        return Ok(written);
    });
}

/// The file as it would be without the agents' writes credited in `by`, the credits of one file: their change, from
/// `before` to the newest write, is taken out of `current` by a three-way merge. Blob ids, `None` for no file.
/// `Ok(None)` when that can't be done cleanly: the person's edits and the agents' change the same or neighbouring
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
/// change the same or neighbouring lines.
pub fn merge(
    root: &Path,
    current: &str,
    base: &str,
    proposed: &str,
) -> Result<Option<Vec<u8>>, String> {
    let output = git::run_bytes(
        root,
        &["merge-file", "-p", "--object-id", current, base, proposed],
        None,
    )?;
    return Ok(output.ok.then_some(output.stdout));
}

/// `merge` where the lines both change take `proposed`'s text, and the rest merges as usual
pub fn merge_keeping_proposed(
    root: &Path,
    current: &str,
    base: &str,
    proposed: &str,
) -> Result<Vec<u8>, String> {
    let output = git::run_bytes(
        root,
        &[
            "merge-file",
            "-p",
            "--theirs",
            "--object-id",
            current,
            base,
            proposed,
        ],
        None,
    )?;
    if !output.ok {
        return Err(output.stderr);
    }
    return Ok(output.stdout);
}

// MARK: - Attribution

fn attribution_path(root: &Path) -> PathBuf {
    return kioku_dir(root).join("attribution.json");
}

/// Who wrote each file not in a version yet. A record in an older shape reads as empty.
pub fn attribution(root: &Path) -> BTreeMap<String, Vec<Attribution>> {
    return fs::read_to_string(attribution_path(root))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
}

fn save_attribution(root: &Path, map: &BTreeMap<String, Vec<Attribution>>) -> Result<(), String> {
    fs::create_dir_all(kioku_dir(root)).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    let path = attribution_path(root);
    let step = path.with_extension("json.tmp");
    fs::write(&step, json).map_err(|e| e.to_string())?;
    return fs::rename(&step, &path).map_err(|e| e.to_string());
}

/// Credits `paths` as they are on disk now to the agent's session, each with the blob id it had before this write.
/// A summary names every file of the session.
///
/// The credits of a file share one `before`: the file without any agent's writes. The first write sets it to the
/// file as found. When the file changed since the agents' last write, the person edited it meanwhile, so `before`
/// takes those edits in: the agents' change so far is taken out of the file as found. Where that isn't clean,
/// `before` becomes unknown, and the file's change can only be discarded as a whole until it is in a version.
fn attribute(
    root: &Path,
    paths: &[(String, Option<String>)],
    agent: &Agent,
    reason: &str,
    summary: Option<&str>,
) -> Result<(), String> {
    let mut map = attribution(root);
    let summary = summary.map(str::trim).filter(|s| !s.is_empty());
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
        by.time = now();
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
pub fn trailers(root: &Path, paths: &[String]) -> String {
    let map = attribution(root);
    let mut seen: Vec<(&str, &str)> = Vec::new();
    for by in paths.iter().filter_map(|p| map.get(p)).flatten() {
        let key = (by.agent.as_str(), by.session.as_str());
        if !seen.contains(&key) {
            seen.push(key);
        }
    }
    return seen
        .iter()
        .map(|(agent, session)| format!("Kioku-Agent: {agent}\nKioku-Session: {session}"))
        .collect::<Vec<_>>()
        .join("\n");
}

/// Files an agent wrote that aren't in a version yet
pub fn attributed_paths(root: &Path) -> HashSet<String> {
    return attribution(root).into_keys().collect();
}

/// The message for a version of `paths`, when one agent session wrote them all: the summary it gave, else the reason
/// of its first write
pub fn version_title(root: &Path, paths: &[String]) -> Option<String> {
    let map = attribution(root);
    let mut entries: Vec<&Attribution> =
        paths.iter().filter_map(|p| map.get(p)).flatten().collect();
    let first = entries.first()?;
    if entries.iter().any(|by| by.session != first.session) {
        return None;
    }
    if let Some(summary) = &first.summary {
        return Some(summary.clone());
    }
    entries.sort_by_key(|by| by.time);
    return entries
        .iter()
        .find_map(|by| by.reasons.first())
        .map(|r| r.trim().to_string())
        .filter(|r| !r.is_empty());
}

/// The agents credited with `paths`
pub fn attributed_agents(root: &Path, paths: &[String]) -> Vec<String> {
    let map = attribution(root);
    let mut agents: Vec<String> = Vec::new();
    for by in paths.iter().filter_map(|p| map.get(p)).flatten() {
        if !agents.contains(&by.agent) {
            agents.push(by.agent.clone());
        }
    }
    return agents;
}

/// The agents credited with `rel` whose last write of it has every one of `lines`, so a block of lines not in a
/// version can be credited to the agent that wrote them
pub fn agents_with_lines(root: &Path, rel: &str, lines: &[&str]) -> Vec<String> {
    let mut agents: Vec<String> = Vec::new();
    for by in attribution(root).remove(rel).unwrap_or_default() {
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
    return agents;
}

/// Drops credits for files that match their last version, after a commit, a pull or a discard
pub fn prune_attribution(root: &Path) -> Result<(), String> {
    if attribution(root).is_empty() {
        return Ok(());
    }
    let dirty: HashSet<String> = git::status(root)?.into_iter().map(|e| e.path).collect();
    return trust::locked(root, || retain(root, |path| dirty.contains(path)));
}

/// `prune_attribution` for a caller that holds the records lock
pub fn prune_attribution_locked(root: &Path) -> Result<(), String> {
    if attribution(root).is_empty() {
        return Ok(());
    }
    let dirty: HashSet<String> = git::status(root)?.into_iter().map(|e| e.path).collect();
    return retain(root, |path| dirty.contains(path));
}

/// Drops the credits for `path`, once the agents' change to it is discarded. The caller holds the records lock.
pub fn forget_locked(root: &Path, path: &str) -> Result<(), String> {
    return retain(root, |p| p != path);
}

fn retain(root: &Path, keep: impl Fn(&str) -> bool) -> Result<(), String> {
    let mut map = attribution(root);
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

    fn workspace() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        git::init_if_needed(dir.path()).unwrap();
        files::write(dir.path(), "Note.md", "one\ntwo\nthree\n").unwrap();
        trust::trust_current(dir.path(), &["Note.md".to_string()]).unwrap();
        git::commit(dir.path(), &["Note.md".to_string()], "Start").unwrap();
        return dir;
    }

    fn agent() -> Agent {
        return Agent {
            name: "Claude Code".to_string(),
            session: "session-1".to_string(),
        };
    }

    fn edit(root: &Path, base: Option<String>, text: &str) -> Result<Written, String> {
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
            Ok(Written::Written)
        );

        assert_eq!(read(root), "one\nTWO\nthree\n");
        // Trusted, so it waits as a change not in a version yet, not as an outside change
        assert_eq!(origin(root, "Note.md"), Some(trust::Origin::You));
        let by = attribution(root).remove("Note.md").unwrap();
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

        assert_eq!(edit(root, base, "ONE\ntwo\nthree\n"), Ok(Written::Merged));
        assert_eq!(read(root), "ONE\ntwo\nthree\nfour\n");
    }

    #[test]
    fn an_edit_that_overlaps_the_persons_edit_is_refused() {
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        files::write(root, "Note.md", "one\nmine\nthree\n").unwrap();
        trust::trust_current(root, &["Note.md".to_string()]).unwrap();

        let error = edit(root, base, "one\nTWO\nthree\n").unwrap_err();
        assert!(error.contains("changed since you read it"), "{error}");
        assert_eq!(read(root), "one\nmine\nthree\n");
        assert!(attribution(root).is_empty());
    }

    #[test]
    fn a_file_with_an_outside_change_is_refused() {
        let dir = workspace();
        let root = dir.path();
        fs::write(root.join("Note.md"), "edited elsewhere\n").unwrap();
        let base = disk_blob(root, "Note.md").unwrap();

        let error = edit(root, base, "agent\n").unwrap_err();
        assert!(error.contains("outside Kioku"), "{error}");
        assert_eq!(read(root), "edited elsewhere\n");
    }

    #[test]
    fn an_edit_that_changes_nothing_credits_nobody() {
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();

        assert_eq!(
            edit(root, base, "one\ntwo\nthree\n"),
            Ok(Written::Unchanged)
        );
        assert!(attribution(root).is_empty());
    }

    #[test]
    fn renaming_moves_files_that_are_not_text_byte_for_byte() {
        let dir = workspace();
        let root = dir.path();
        let bytes: Vec<u8> = vec![0x89, b'P', b'N', b'G', 0xff, 0x00, 0xfe];
        fs::write(root.join("logo.png"), &bytes).unwrap();
        trust::trust_current(root, &["logo.png".to_string()]).unwrap();
        git::commit(root, &["logo.png".to_string()], "Logo").unwrap();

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
        assert!(create("Ideas.md").unwrap_err().contains("already exists"));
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
        let map = attribution(root);
        assert!(map.contains_key("Plans/Ideas.md"));
        assert!(map.contains_key("Note.md"));
        // The summary names the session's work, the version's message
        let paths: Vec<String> = map.keys().cloned().collect();
        assert_eq!(
            version_title(root, &paths),
            Some("Tidy the notes".to_string())
        );
        assert_eq!(origin(root, "Plans/Ideas.md"), Some(trust::Origin::You));
    }

    #[test]
    fn lines_are_credited_to_the_agent_that_wrote_them() {
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        edit(root, base, "one\nTWO\nthree\n").unwrap();

        assert_eq!(
            agents_with_lines(root, "Note.md", &["TWO"]),
            vec!["Claude Code".to_string()]
        );
        assert!(agents_with_lines(root, "Note.md", &["mine"]).is_empty());
    }

    #[test]
    fn saving_a_version_carries_the_trailers_and_forgets_them() {
        let dir = workspace();
        let root = dir.path();
        let base = disk_blob(root, "Note.md").unwrap();
        edit(root, base, "one\nTWO\nthree\n").unwrap();

        crate::modules::history::commands::save_version(
            root.to_string_lossy().to_string(),
            vec!["Note.md".to_string()],
            "Edit Note".to_string(),
        )
        .unwrap();

        let body = git::run_ok(root, &["log", "-1", "--format=%B"]).unwrap();
        assert!(body.contains("Kioku-Agent: Claude Code"), "{body}");
        assert!(body.contains("Kioku-Session: session-1"), "{body}");
        assert!(trailers(root, &["Note.md".to_string()]).is_empty());
    }
}
