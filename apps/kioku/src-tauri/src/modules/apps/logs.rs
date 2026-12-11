//! What an app's frames wrote to their console and the errors they threw, which the window sends here so `kioku mcp`
//! can show them to the agent building the app, in another process. Kept as JSON lines in `app-logs/<id>.jsonl`
//! among the workspace's local records, the last `KEPT` of each app.

use crate::environment::workspace;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

/// How many lines of each app's log are kept
const KEPT: usize = 500;

/// One line an app's frame logged
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppLogEntry {
    /// `log`, `info`, `warn` or `error`, an uncaught error or a refused call included
    pub level: String,
    pub message: String,
    /// When, in milliseconds since 1970
    pub time: f64,
}

fn file(root: &Path, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || id.contains(['/', '\\']) || id.starts_with('.') {
        return Err(format!("{id:?} isn't an app's id"));
    }
    return Ok(workspace::local_dir(root)?
        .join("app-logs")
        .join(format!("{id}.jsonl")));
}

/// Adds `entries` to the app's log, keeping its last lines
pub fn append(root: &Path, id: &str, entries: &[AppLogEntry]) -> Result<(), String> {
    if entries.is_empty() {
        return Ok(());
    }
    let path = file(root, id)?;
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }
    let mut lines: Vec<String> = fs::read_to_string(&path)
        .unwrap_or_default()
        .lines()
        .map(str::to_string)
        .collect();
    for entry in entries {
        let mut entry = entry.clone();
        // A frame's message is its own, and kept short
        entry.message = entry.message.chars().take(4000).collect();
        lines.push(serde_json::to_string(&entry).map_err(|e| e.to_string())?);
    }
    let skip = lines.len().saturating_sub(KEPT);
    let text = lines[skip..].join("\n") + "\n";
    return fs::write(&path, text).map_err(|e| e.to_string());
}

/// The app's last `limit` lines, oldest first
pub fn last(root: &Path, id: &str, limit: usize) -> Result<Vec<AppLogEntry>, String> {
    let text = fs::read_to_string(file(root, id)?).unwrap_or_default();
    let entries: Vec<AppLogEntry> = text
        .lines()
        .filter_map(|line| serde_json::from_str(line).ok())
        .collect();
    let skip = entries.len().saturating_sub(limit);
    return Ok(entries[skip..].to_vec());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_last_lines_of_each_app() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        crate::environment::workspace::init(root).unwrap();
        let entry = |i: usize| AppLogEntry {
            level: "log".into(),
            message: format!("line {i}"),
            time: i as f64,
        };
        let entries: Vec<AppLogEntry> = (0..KEPT + 3).map(entry).collect();
        append(root, "example.hello", &entries).unwrap();
        let read = last(root, "example.hello", 2).unwrap();
        assert_eq!(read, [entry(KEPT + 1), entry(KEPT + 2)]);
        assert_eq!(last(root, "example.hello", 10_000).unwrap().len(), KEPT);
        assert!(last(root, "example.other", 5).unwrap().is_empty());
        assert!(append(root, "../x", &entries).is_err());
    }
}
