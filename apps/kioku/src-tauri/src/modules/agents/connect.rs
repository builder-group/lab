//! "Connect an agent": adds `kioku mcp` to Claude Code with its own `claude mcp add`, or gives the setup
//! for other apps such as the Claude desktop app. Like MidiMarble's connect flow, the app never writes
//! another tool's config itself.

use serde::Serialize;
use serde_json::json;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const SERVER_NAME: &str = "kioku";
const TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum ConnectResult {
    /// Claude Code now starts Kioku's MCP server in every project
    Connected,
    /// Claude Code wasn't found; `setup` is what to do instead
    NotFound { setup: AgentSetup },
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AgentSetup {
    /// The command for Claude Code
    pub command: String,
    /// The `mcpServers` entry for the Claude desktop app and other MCP clients
    pub json: String,
}

fn binary() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    return Ok(exe.to_string_lossy().to_string());
}

fn home() -> PathBuf {
    return PathBuf::from(std::env::var("HOME").unwrap_or_default());
}

/// Dev build paths can contain spaces
fn shell_quote(value: &str) -> String {
    if value
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || "/._-".contains(c))
    {
        return value.to_string();
    }
    return format!("'{}'", value.replace('\'', "'\\''"));
}

pub fn setup(workspace: &str) -> Result<AgentSetup, String> {
    let binary = binary()?;
    let json = json!({
        "mcpServers": {
            SERVER_NAME: {
                "command": binary,
                "args": ["mcp"],
                "env": { "KIOKU_WORKSPACE": workspace },
            }
        }
    });
    return Ok(AgentSetup {
        command: format!(
            "claude mcp add --scope user {SERVER_NAME} -- {} mcp",
            shell_quote(&binary)
        ),
        json: serde_json::to_string_pretty(&json).map_err(|e| e.to_string())?,
    });
}

/// Where Claude Code's installers put it. An app started from Finder gets a minimal PATH, so PATH can't
/// find it.
fn locate_claude(home: &Path) -> Option<PathBuf> {
    let candidates = [
        home.join(".local/bin/claude"),
        PathBuf::from("/opt/homebrew/bin/claude"),
        PathBuf::from("/usr/local/bin/claude"),
        home.join(".claude/local/claude"),
        home.join(".npm-global/bin/claude"),
        home.join(".bun/bin/claude"),
    ];
    let is_executable = |path: &Path| {
        std::fs::metadata(path)
            .map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    };
    if let Some(found) = candidates.iter().find(|p| is_executable(p)) {
        return Some(found.clone());
    }
    // The Claude desktop app's copy: `<version>/<hash>/claude.app/Contents/MacOS/claude`, newest first
    let bundled = home.join("Library/Application Support/Claude/claude-code");
    let mut versions: Vec<(Vec<u64>, PathBuf)> = std::fs::read_dir(&bundled)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            let parts = name
                .split('.')
                .map(|p| p.parse::<u64>().ok())
                .collect::<Option<Vec<_>>>()?;
            return Some((parts, entry.path()));
        })
        .collect();
    versions.sort_by(|a, b| b.0.cmp(&a.0));
    for (_, folder) in versions {
        let found = std::fs::read_dir(&folder)
            .into_iter()
            .flatten()
            .flatten()
            .map(|hash| hash.path().join("claude.app/Contents/MacOS/claude"))
            .find(|p| is_executable(p));
        if found.is_some() {
            return found;
        }
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let output = Command::new(shell)
        .args(["-lc", "command -v claude"])
        .stdin(Stdio::null())
        .output()
        .ok()?;
    return String::from_utf8_lossy(&output.stdout)
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| line.starts_with('/'))
        .map(PathBuf::from)
        .filter(|p| is_executable(p));
}

/// Runs `program` with a deadline, answering whether it succeeded and its first line of output
fn run(program: &Path, args: &[&str], home: &Path) -> Result<(bool, String), String> {
    let path = format!(
        "{}:{}:/opt/homebrew/bin:/usr/local/bin:{}",
        program
            .parent()
            .map(|p| p.display().to_string())
            .unwrap_or_default(),
        home.join(".local/bin").display(),
        std::env::var("PATH").unwrap_or_default()
    );
    let mut child = Command::new(program)
        .args(args)
        .current_dir(home)
        .env("PATH", path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Claude Code couldn't start: {e}"))?;
    let deadline = Instant::now() + TIMEOUT;
    loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            let output = child.wait_with_output().map_err(|e| e.to_string())?;
            let text = String::from_utf8_lossy(&output.stderr).to_string()
                + &String::from_utf8_lossy(&output.stdout);
            let line = text
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .unwrap_or("");
            return Ok((status.success(), line.to_string()));
        }
        if Instant::now() > deadline {
            let _ = child.kill();
            return Err("Claude Code didn't answer in time. Try again.".to_string());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Adds Kioku to Claude Code for every project. An entry from a moved app is replaced.
pub fn connect(workspace: &str) -> Result<ConnectResult, String> {
    let home = home();
    let Some(claude) = locate_claude(&home) else {
        return Ok(ConnectResult::NotFound {
            setup: setup(workspace)?,
        });
    };
    let binary = binary()?;
    let _ = run(
        &claude,
        &["mcp", "remove", "--scope", "user", SERVER_NAME],
        &home,
    );
    let (is_success, line) = run(
        &claude,
        &[
            "mcp",
            "add",
            "--scope",
            "user",
            SERVER_NAME,
            "--",
            &binary,
            "mcp",
        ],
        &home,
    )?;
    if !is_success {
        return Err(format!("Claude Code couldn't add Kioku: {line}"));
    }
    return Ok(ConnectResult::Connected);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn setup_names_this_binary_and_the_workspace() {
        let setup = setup("/Users/me/Notes").unwrap();
        assert!(setup
            .command
            .starts_with("claude mcp add --scope user kioku -- "));
        assert!(setup.command.ends_with(" mcp"));
        let json: serde_json::Value = serde_json::from_str(&setup.json).unwrap();
        assert_eq!(json["mcpServers"]["kioku"]["args"], json!(["mcp"]));
        assert_eq!(
            json["mcpServers"]["kioku"]["env"]["KIOKU_WORKSPACE"],
            json!("/Users/me/Notes")
        );
    }

    #[test]
    fn quotes_paths_with_spaces() {
        assert_eq!(shell_quote("/a/b"), "/a/b");
        assert_eq!(shell_quote("/a b/c"), "'/a b/c'");
    }
}
