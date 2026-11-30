//! Which agents have used a workspace through `kioku mcp`, kept in `agents.json` in the app's folder in Application
//! Support beside the last workspace: by workspace path, each agent's name as its MCP client gives it and when it
//! first called a tool. The setup card's "Connect an agent" is done once any agent has. It is this device's record,
//! outside the workspace, so noting an agent never touches a file the app watches.

use std::collections::BTreeMap;
use std::path::Path;

type TSeen = BTreeMap<String, BTreeMap<String, u64>>;

fn load(dir: &Path) -> TSeen {
    return std::fs::read_to_string(dir.join("agents.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
}

/// Notes that `agent` used the workspace at `root` at `now`, in seconds since 1970, unless it is noted already
pub fn remember(dir: &Path, root: &Path, agent: &str, now: u64) -> Result<(), String> {
    let mut seen = load(dir);
    let agents = seen.entry(root.to_string_lossy().to_string()).or_default();
    if agents.contains_key(agent) {
        return Ok(());
    }
    agents.insert(agent.to_string(), now);
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(&seen).map_err(|e| e.to_string())?;
    // Write then rename, so the app never reads half a record
    let path = dir.join("agents.json");
    let step = path.with_extension(format!("json.{}", std::process::id()));
    std::fs::write(&step, json).map_err(|e| e.to_string())?;
    std::fs::rename(&step, &path).map_err(|e| e.to_string())?;
    return Ok(());
}

/// The agents that have used the workspace at `root`, by name
pub fn agents(dir: &Path, root: &Path) -> Vec<String> {
    return load(dir)
        .remove(root.to_string_lossy().as_ref())
        .map(|agents| agents.into_keys().collect())
        .unwrap_or_default();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_agent_is_remembered_once_by_name_for_each_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let (notes, garden) = (Path::new("/w/Notes"), Path::new("/w/Garden"));
        assert!(agents(dir.path(), notes).is_empty());

        remember(dir.path(), notes, "Claude Code", 1).unwrap();
        remember(dir.path(), notes, "Claude Code", 2).unwrap();
        remember(dir.path(), notes, "Codex", 3).unwrap();
        remember(dir.path(), garden, "Cursor", 4).unwrap();

        assert_eq!(agents(dir.path(), notes), ["Claude Code", "Codex"]);
        assert_eq!(agents(dir.path(), garden), ["Cursor"]);
        // The first use is kept
        assert_eq!(load(dir.path())["/w/Notes"]["Claude Code"], 1);
    }
}
