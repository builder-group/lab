//! Connect in the Agent menu: runs the agent tool's own `mcp add` and `mcp remove`, and reads the tool's config to say
//! whether it points at this binary. Only the tools write their config; this file only reads it, and only when a person
//! clicks does anything run.

use serde_json::Value;
use std::fs;
use std::io::{Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

const SERVER_NAME: &str = "yadori";
const COMMAND_TIMEOUT: Duration = Duration::from_secs(20);
const SHELL_TIMEOUT: Duration = Duration::from_secs(5);
/// A process a tool left behind can hold its pipes open after the tool exits
const OUTPUT_GRACE: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentTool {
    Claude,
    Codex,
}

impl AgentTool {
    fn executable(self) -> &'static str {
        return match self {
            AgentTool::Claude => "claude",
            AgentTool::Codex => "codex",
        };
    }

    pub fn name(self) -> &'static str {
        return match self {
            AgentTool::Claude => "Claude Code",
            AgentTool::Codex => "Codex",
        };
    }
}

/// What a click did
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConnectOutcome {
    Done,
    /// The tool wasn't found, so its command text was copied instead
    Copied,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Connections {
    pub claude: bool,
    pub codex: bool,
}

pub fn connect(tool: AgentTool, home: &Path, binary: &str) -> Result<ConnectOutcome, String> {
    let Some(program) = locate(tool, home) else {
        copy_text(&manual_command(tool, &add_args(tool, &shell_quote(binary))))?;
        return Ok(ConnectOutcome::Copied);
    };
    return connect_with(tool, &program, home, binary, COMMAND_TIMEOUT);
}

pub fn disconnect(tool: AgentTool, home: &Path) -> Result<ConnectOutcome, String> {
    let Some(program) = locate(tool, home) else {
        copy_text(&manual_command(tool, &remove_args(tool)))?;
        return Ok(ConnectOutcome::Copied);
    };
    return disconnect_with(tool, &program, home, COMMAND_TIMEOUT);
}

/// Whether each tool's config lists this binary. A missing or malformed file reads as not connected.
pub fn connections(home: &Path, binary: &str) -> Connections {
    let read = |path: PathBuf| fs::read_to_string(path).unwrap_or_default();
    return Connections {
        claude: is_claude_connected(&read(home.join(".claude.json")), binary),
        codex: is_codex_connected(&read(home.join(".codex/config.toml")), binary),
    };
}

/// The plain server command, for apps with no command of their own
pub fn copy_server_command(binary: &str) -> Result<(), String> {
    return copy_text(&server_command(binary));
}

fn server_command(binary: &str) -> String {
    return format!("{} mcp", shell_quote(binary));
}

/// Removes any entry first, so an app that moved is fixed by connecting again; a failed remove means there was none
fn connect_with(tool: AgentTool, program: &Path, home: &Path, binary: &str, timeout: Duration) -> Result<ConnectOutcome, String> {
    let deadline = Instant::now() + timeout;
    let _ = run(program, &remove_args(tool), home, timeout);
    let remaining = deadline.saturating_duration_since(Instant::now());
    return match run(program, &add_args(tool, binary), home, remaining) {
        Ran::Finished { is_success: true, .. } => Ok(ConnectOutcome::Done),
        Ran::Finished { stdout, stderr, .. } => Err(format!("{} couldn't add Yadori{}. Update it and try again, or use Copy Command.", tool.name(), failure_detail(&stderr, &stdout))),
        Ran::TimedOut => Err(format!("{} didn't answer in time. Try again, or use Copy Command.", tool.name())),
        Ran::NotStarted(error) => Err(format!("{} couldn't start: {error}. Try again, or use Copy Command.", tool.name())),
    };
}

fn disconnect_with(tool: AgentTool, program: &Path, home: &Path, timeout: Duration) -> Result<ConnectOutcome, String> {
    return match run(program, &remove_args(tool), home, timeout) {
        Ran::Finished { is_success: true, .. } => Ok(ConnectOutcome::Done),
        Ran::Finished { stdout, stderr, .. } => Err(format!("{} couldn't remove Yadori{}. Remove it with its own settings, or try again.", tool.name(), failure_detail(&stderr, &stdout))),
        Ran::TimedOut => Err(format!("{} didn't answer in time. Try again.", tool.name())),
        Ran::NotStarted(error) => Err(format!("{} couldn't start: {error}. Try again.", tool.name())),
    };
}

fn remove_args(tool: AgentTool) -> Vec<String> {
    return match tool {
        AgentTool::Claude => strings(&["mcp", "remove", "--scope", "user", SERVER_NAME]),
        AgentTool::Codex => strings(&["mcp", "remove", SERVER_NAME]),
    };
}

fn add_args(tool: AgentTool, binary: &str) -> Vec<String> {
    return match tool {
        AgentTool::Claude => strings(&["mcp", "add", "--scope", "user", SERVER_NAME, "--", binary, "mcp"]),
        AgentTool::Codex => strings(&["mcp", "add", SERVER_NAME, "--", binary, "mcp"]),
    };
}

fn strings(items: &[&str]) -> Vec<String> {
    return items.iter().map(ToString::to_string).collect();
}

/// The command text a person pastes, with the tool as its plain name
fn manual_command(tool: AgentTool, args: &[String]) -> String {
    return format!("{} {}", tool.executable(), args.join(" "));
}

/// App paths can contain spaces
fn shell_quote(value: &str) -> String {
    let mut quoted = String::from("\"");
    for character in value.chars() {
        if matches!(character, '\\' | '"' | '$' | '`') {
            quoted.push('\\');
        }
        quoted.push(character);
    }
    quoted.push('"');
    return quoted;
}

/// Where a tool's installers put it, in the order to try. A GUI app gets a minimal PATH, so PATH can't find them.
fn candidates(tool: AgentTool, home: &Path) -> Vec<PathBuf> {
    let at_home = |path: &str| home.join(path);
    return match tool {
        AgentTool::Claude => vec![at_home(".local/bin/claude"), PathBuf::from("/opt/homebrew/bin/claude"), PathBuf::from("/usr/local/bin/claude"), at_home(".claude/local/claude"), at_home(".npm-global/bin/claude"), at_home(".bun/bin/claude")],
        AgentTool::Codex => vec![PathBuf::from("/opt/homebrew/bin/codex"), PathBuf::from("/usr/local/bin/codex"), at_home(".local/bin/codex"), at_home(".npm-global/bin/codex"), at_home(".bun/bin/codex"), PathBuf::from("/Applications/Codex.app/Contents/Resources/codex")],
    };
}

fn locate(tool: AgentTool, home: &Path) -> Option<PathBuf> {
    return candidates(tool, home).into_iter().find(|path| is_executable(path)).or_else(|| locate_with_login_shell(tool, home));
}

fn is_executable(path: &Path) -> bool {
    return fs::metadata(path).map(|metadata| metadata.is_file() && metadata.permissions().mode() & 0o111 != 0).unwrap_or(false);
}

fn locate_with_login_shell(tool: AgentTool, home: &Path) -> Option<PathBuf> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let args = strings(&["-lc", &format!("command -v {}", tool.executable())]);
    let Ran::Finished { stdout, is_success: true, .. } = run(Path::new(&shell), &args, home, SHELL_TIMEOUT) else {
        return None;
    };
    return path_in_shell_output(&stdout).filter(|path| is_executable(path));
}

/// A login shell's profile can print anything first; an alias answers without a path
fn path_in_shell_output(output: &str) -> Option<PathBuf> {
    return output.lines().rev().map(str::trim).find(|line| line.starts_with('/')).map(PathBuf::from);
}

/// Scripts among the tools start `node` and the like, which the app's own PATH doesn't reach
fn search_path(program: &Path, home: &Path, inherited: &str) -> String {
    let mut folders: Vec<String> = Vec::new();
    if let Some(parent) = program.parent() {
        folders.push(parent.display().to_string());
    }
    folders.push(home.join(".local/bin").display().to_string());
    folders.push("/opt/homebrew/bin".to_string());
    folders.push("/usr/local/bin".to_string());
    folders.push(home.join(".npm-global/bin").display().to_string());
    folders.push(home.join(".bun/bin").display().to_string());
    if !inherited.is_empty() {
        folders.push(inherited.to_string());
    }
    return folders.join(":");
}

#[derive(Debug)]
enum Ran {
    Finished { is_success: bool, stdout: String, stderr: String },
    TimedOut,
    NotStarted(String),
}

fn run(program: &Path, args: &[String], home: &Path, timeout: Duration) -> Ran {
    let inherited = std::env::var("PATH").unwrap_or_default();
    let spawned = Command::new(program).args(args).current_dir(home).env("PATH", search_path(program, home, &inherited)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn();
    let mut child = match spawned {
        Ok(child) => child,
        Err(error) => return Ran::NotStarted(error.to_string()),
    };
    let stdout = child.stdout.take().map(read_in_background);
    let stderr = child.stderr.take().map(read_in_background);
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(25)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Ran::TimedOut;
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Ran::NotStarted(error.to_string());
            }
        }
    };
    let collect = |output: Option<mpsc::Receiver<String>>| output.and_then(|receiver| receiver.recv_timeout(OUTPUT_GRACE).ok()).unwrap_or_default();
    return Ran::Finished {
        is_success: status.success(),
        stdout: collect(stdout),
        stderr: collect(stderr),
    };
}

fn read_in_background(mut pipe: impl Read + Send + 'static) -> mpsc::Receiver<String> {
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = pipe.read_to_end(&mut bytes);
        let _ = sender.send(String::from_utf8_lossy(&bytes).into_owned());
    });
    return receiver;
}

/// The tool's own first line, as ": what it said", for a notice
fn failure_detail(stderr: &str, stdout: &str) -> String {
    let line = stderr.lines().chain(stdout.lines()).map(str::trim).find(|line| !line.is_empty());
    return line.map_or_else(String::new, |line| format!(": {line}"));
}

/// `~/.claude.json` lists a user-scope server at the top level
fn is_claude_connected(config: &str, binary: &str) -> bool {
    let Ok(config) = serde_json::from_str::<Value>(config) else {
        return false;
    };
    return config.pointer(&format!("/mcpServers/{SERVER_NAME}/command")).and_then(Value::as_str) == Some(binary);
}

/// Reads one table of `~/.codex/config.toml` by hand: it's the only TOML this app reads
fn is_codex_connected(config: &str, binary: &str) -> bool {
    let header = format!("[mcp_servers.{SERVER_NAME}]");
    let mut lines = config.lines().map(str::trim).skip_while(|line| *line != header);
    if lines.next().is_none() {
        return false;
    }
    for line in lines.take_while(|line| !line.starts_with('[')) {
        if let Some((key, value)) = line.split_once('=') {
            if key.trim() == "command" {
                return value.trim().trim_matches('"').replace("\\\\", "\\") == binary;
            }
        }
    }
    return false;
}

fn copy_text(text: &str) -> Result<(), String> {
    let mut child = Command::new("/usr/bin/pbcopy").stdin(Stdio::piped()).spawn().map_err(|error| format!("Couldn't copy: {error}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(text.as_bytes()).map_err(|error| format!("Couldn't copy: {error}"))?;
    }
    child.wait().map_err(|error| format!("Couldn't copy: {error}"))?;
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    static NEXT: AtomicU32 = AtomicU32::new(0);

    fn scratch() -> PathBuf {
        let folder = std::env::temp_dir().join(format!("yadori-connect-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::SeqCst)));
        fs::create_dir_all(&folder).unwrap();
        return folder;
    }

    /// A stand-in for the agent tool, so a test never runs the real one or writes the person's config
    fn fake_tool(folder: &Path, script: &str) -> PathBuf {
        let path = folder.join("fake-tool");
        fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        return path;
    }

    #[test]
    fn asks_the_tool_to_remove_then_add_with_this_binary() {
        let home = scratch();
        let log = home.join("log");
        let tool = fake_tool(&home, &format!("echo \"$@\" >> {}", log.display()));
        let outcome = connect_with(AgentTool::Claude, &tool, &home, "/My Apps/Yadori.app/yadori", Duration::from_secs(5)).unwrap();
        assert_eq!(outcome, ConnectOutcome::Done);
        let calls = fs::read_to_string(log).unwrap();
        let lines: Vec<&str> = calls.lines().collect();
        assert_eq!(lines, ["mcp remove --scope user yadori", "mcp add --scope user yadori -- /My Apps/Yadori.app/yadori mcp"]);
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn codex_has_no_scope() {
        assert_eq!(add_args(AgentTool::Codex, "/y"), strings(&["mcp", "add", "yadori", "--", "/y", "mcp"]));
        assert_eq!(remove_args(AgentTool::Codex), strings(&["mcp", "remove", "yadori"]));
    }

    #[test]
    fn says_what_the_tool_said_when_adding_fails() {
        let home = scratch();
        let tool = fake_tool(&home, "echo 'unknown option' >&2\nexit 1");
        let error = connect_with(AgentTool::Codex, &tool, &home, "/y", Duration::from_secs(5)).unwrap_err();
        assert!(error.contains("Codex couldn't add Yadori: unknown option"), "{error}");
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn stops_waiting_for_a_stuck_tool() {
        let home = scratch();
        let tool = fake_tool(&home, "sleep 5");
        let error = disconnect_with(AgentTool::Claude, &tool, &home, Duration::from_millis(100)).unwrap_err();
        assert!(error.contains("didn't answer"), "{error}");
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn reads_whether_this_binary_is_connected() {
        let claude = r#"{ "mcpServers": { "yadori": { "command": "/y", "args": ["mcp"] } } }"#;
        assert!(is_claude_connected(claude, "/y"));
        assert!(!is_claude_connected(claude, "/moved"));
        assert!(!is_claude_connected("not json", "/y"));
        assert!(!is_claude_connected("{}", "/y"));
        let codex = "[other]\ncommand = \"/nope\"\n[mcp_servers.yadori]\ncommand = \"/y\"\nargs = [\"mcp\"]\n[more]\ncommand = \"/z\"\n";
        assert!(is_codex_connected(codex, "/y"));
        assert!(!is_codex_connected(codex, "/z"));
        assert!(!is_codex_connected("", "/y"));
    }

    #[test]
    fn reads_only_from_the_home_it_is_given() {
        let home = scratch();
        assert_eq!(connections(&home, "/y"), Connections::default());
        fs::write(home.join(".claude.json"), r#"{ "mcpServers": { "yadori": { "command": "/y" } } }"#).unwrap();
        assert_eq!(connections(&home, "/y"), Connections { claude: true, codex: false });
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn the_copied_command_is_quoted_for_a_path_with_spaces() {
        assert_eq!(server_command("/My Apps/yadori"), "\"/My Apps/yadori\" mcp");
        assert_eq!(manual_command(AgentTool::Claude, &add_args(AgentTool::Claude, &shell_quote("/a b/y"))), "claude mcp add --scope user yadori -- \"/a b/y\" mcp");
    }

    #[test]
    fn finds_a_tool_in_a_candidate_folder_and_reads_a_chatty_shell() {
        let home = scratch();
        fs::create_dir_all(home.join(".local/bin")).unwrap();
        let claude = home.join(".local/bin/claude");
        fs::write(&claude, "#!/bin/sh\n").unwrap();
        fs::set_permissions(&claude, fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(locate(AgentTool::Claude, &home), Some(claude));
        assert_eq!(path_in_shell_output("Welcome!\n/usr/bin/codex\n"), Some(PathBuf::from("/usr/bin/codex")));
        assert_eq!(path_in_shell_output("codex: aliased to foo"), None);
        fs::remove_dir_all(home).unwrap();
    }
}
