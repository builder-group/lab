//! `kioku mcp`'s tools for building the workspace's apps, and `kioku app`'s commands, as plain functions: the app
//! guide, a new app from a template, writing an app's file, checking an app and reading its log. An app's files are
//! written through `pages::apply` like a page's, credited to the agent, so the person sees and reverts them in
//! Changes; the person's Allow stays theirs, in the window.

use crate::modules::apps::{self as workspace_apps, lint, logs, templates, AppInfo};
use crate::modules::changes::agent_edits::Agent;
use crate::modules::pages::apply::{self, Author, Base, Merge, Op};
use kioku_format::apps::APPS_FOLDER;
use rmcp::schemars::{self, JsonSchema};
use serde::Deserialize;
use std::path::Path;

/// How apps are built, for agents: the window's side writes it with the runtime
const GUIDE: &str = include_str!("../apps/guide.md");
/// The types of `kioku`, the object an app's pages call Kioku through
const RUNTIME_TYPES: &str = include_str!("../apps/runtime/kioku-app.d.ts");
/// The JSON Schema of `app.yaml`
const MANIFEST_SCHEMA: &str = include_str!("../../../../crates/kioku-format/schemas/app.json");

// MARK: - Tool arguments

#[derive(Debug, Deserialize, JsonSchema)]
pub struct AppIdArgs {
    /// The app's id, its folder's name in .kioku/apps/, such as "example.habits"
    pub id: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct AppLogsArgs {
    /// The app's id, such as "example.habits"
    pub id: String,
    /// How many of the last lines, 50 without it
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct WriteAppFileArgs {
    /// The app's id, such as "example.habits"
    pub id: String,
    /// The file's path in the app's folder, such as "app.yaml" or "heatmap.js"
    pub path: String,
    /// The file's whole text
    pub text: String,
    pub reason: String,
    /// A name for your whole work in this session, such as "Build a habits app", which names its version. Give it
    /// once; it stays.
    pub summary: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CreateAppArgs {
    /// `owner.name` in lowercase letters, digits and dashes, such as "acme.reading-log"; its folder's name
    pub id: String,
    /// What a person calls it, such as "Reading log"
    pub name: String,
    /// What it starts from: "blank" (a block that keeps a line of text, the default), "weather" (a block that
    /// fetches from the web) or "habits" (a block and a view on a database's rows)
    pub template: Option<String>,
    pub reason: String,
}

// MARK: - Tools as plain functions

/// The guide to building apps: how they work, the runtime's types, the manifest's schema, the Weather example
/// whole, and the workspace's apps with their problems
pub fn get_app_guide(root: &Path) -> Result<String, String> {
    let mut out = format!("{}\n\n# The runtime's types\n\n```ts\n{}\n```\n\n# app.yaml's JSON Schema\n\n```json\n{}\n```\n", GUIDE.trim_end(), RUNTIME_TYPES.trim_end(), MANIFEST_SCHEMA.trim_end());
    let example = templates::weather();
    if !example.is_empty() {
        out.push_str("\n# Example: Weather, whole\n");
        for (path, text) in example {
            let language = path.rsplit('.').next().unwrap_or_default();
            let language = if language == "yml" { "yaml" } else { language };
            out.push_str(&format!(
                "\n.kioku/apps/example.weather/{path}\n\n```{language}\n{}\n```\n",
                text.trim_end()
            ));
        }
    }
    out.push_str("\n# Apps in this workspace\n\n");
    let apps = workspace_apps::list(root);
    if apps.is_empty() {
        out.push_str("None yet. create_app starts one.\n");
    }
    for app in apps {
        out.push_str(&format!(
            "- {} ({}): {}\n",
            app.id,
            app.name,
            state_line(&app)
        ));
        for problem in &app.problems {
            out.push_str(&format!("  - {}: {}\n", problem.field, problem.message));
        }
    }
    return Ok(out);
}

/// What the person sees of the app now, in a line
fn state_line(app: &AppInfo) -> String {
    use workspace_apps::approvals::ApprovalState;
    if !app.problems.is_empty() {
        return format!(
            "{} problem(s), so its blocks show them in place of the app",
            app.problems.len()
        );
    }
    return match app.approval.state {
        ApprovalState::NeedsNothing => "runs, it asks for no permission".to_string(),
        ApprovalState::Allowed => "allowed on this device".to_string(),
        ApprovalState::Asks => "waits for the person's Allow in its block".to_string(),
    };
}

fn app(root: &Path, id: &str) -> Result<AppInfo, String> {
    let id = id.trim();
    return workspace_apps::info(root, id).ok_or_else(|| {
        let ids: Vec<String> = workspace_apps::list(root)
            .into_iter()
            .map(|a| a.id)
            .collect();
        let known = if ids.is_empty() {
            "The workspace has no apps; create_app starts one.".to_string()
        } else {
            format!("Its apps: {}.", ids.join(", "))
        };
        return format!("The workspace has no app {id} in {APPS_FOLDER}/. {known}");
    });
}

/// The app's problems and what the scan of its files finds, as `lint::report` words them
pub fn check_app(root: &Path, args: AppIdArgs) -> Result<String, String> {
    let app = app(root, &args.id)?;
    return Ok(lint::report(&app.id, &lint::check(root, &app)));
}

/// The app's last log lines, `HH:MM:SS level message`, oldest first
pub fn app_logs(root: &Path, args: AppLogsArgs) -> Result<String, String> {
    let app = app(root, &args.id)?;
    let entries = logs::last(root, &app.id, args.limit.unwrap_or(50).max(1))?;
    if entries.is_empty() {
        return Ok("No logs yet — open a page with the app's block in Kioku.".to_string());
    }
    let lines: Vec<String> = entries
        .iter()
        .map(|entry| {
            let time = chrono::DateTime::from_timestamp_millis(entry.time as i64)
                .map(|t| {
                    t.with_timezone(&chrono::Local)
                        .format("%H:%M:%S")
                        .to_string()
                })
                .unwrap_or_default();
            return format!("{time} {} {}", entry.level, entry.message);
        })
        .collect();
    return Ok(lines.join("\n"));
}

/// The workspace-relative path of `path` in the app `id`'s folder, refused outside it or hidden
fn app_file(id: &str, path: &str) -> Result<String, String> {
    let path = path.trim().trim_start_matches("./");
    let rel = format!("{APPS_FOLDER}/{}/{path}", id.trim());
    if !crate::modules::files::is_app_file(&rel) {
        return Err(format!(
            "{path:?} isn't a file an app's folder may hold: a path inside .kioku/apps/{id}/, without `..` or a part starting with `.`"
        ));
    }
    return Ok(rel);
}

/// Writes one of an app's files, whole, credited to the agent, and checks the app after
pub fn write_app_file(
    root: &Path,
    agent: &Agent,
    args: WriteAppFileArgs,
) -> Result<String, String> {
    let rel = app_file(&args.id, &args.path)?;
    let reason = require_reason(&args.reason)?;
    let author = Author::Agent {
        agent: agent.clone(),
        reason,
        summary: args.summary,
    };
    let base = match std::fs::read_to_string(root.join(&rel)) {
        Ok(text) => Base::Text(text),
        Err(_) => Base::New,
    };
    let op = Op::Write {
        path: rel.clone(),
        text: args.text,
        base,
        merge: Merge::Refuse,
    };
    apply::apply_one(root, &author, op).map_err(|e| e.message)?;
    let checked = match workspace_apps::info(root, args.id.trim()) {
        Some(app) => lint::report(&app.id, &lint::check(root, &app)),
        None => String::new(),
    };
    return Ok(format!(
        "Wrote {rel}. Until the next version it shows in Kioku's Changes as yours.\n{checked}"
    ));
}

/// Makes a new app from a template, refused when the workspace has one of that id. With `show_files` the answer holds
/// the template's files, for an agent, whose tools can't read an app's files back.
pub fn create_app(
    root: &Path,
    author: &Author,
    args: CreateAppArgs,
    show_files: bool,
) -> Result<String, String> {
    let id = args.id.trim();
    let template = args.template.as_deref().unwrap_or("blank");
    let name = args.name.trim();
    if name.is_empty() {
        return Err("Give the app a name, such as \"Reading log\"".to_string());
    }
    let Some(files) = templates::files(template, id, name) else {
        return Err(format!(
            "There is no template {template:?}; use one of {}",
            templates::NAMES.join(", ")
        ));
    };
    if workspace_apps::folder_of(root, id).exists() {
        return Err(format!(
            "The workspace has an app {id} already; change its files with write_app_file"
        ));
    }
    let manifest = files
        .iter()
        .find(|(path, _)| path.ends_with("/app.yaml"))
        .map(|(_, text)| text.as_str())
        .unwrap_or_default();
    let (_, problems) = kioku_format::apps::read(manifest, id);
    if let Some(problem) = problems.first() {
        return Err(format!("{id} can't be an app's id: {}", problem.message));
    }
    let mut shown = String::new();
    for (path, text) in &files {
        if show_files {
            let language = path.rsplit('.').next().unwrap_or_default();
            shown.push_str(&format!(
                "\n{path}\n\n```{language}\n{}\n```\n",
                text.trim_end()
            ));
        } else {
            shown.push_str(&format!("- {path}\n"));
        }
    }
    let ops = files
        .into_iter()
        .map(|(path, text)| Op::Write {
            path,
            text,
            base: Base::New,
            merge: Merge::Refuse,
        })
        .collect();
    apply::apply(root, author, ops).map_err(|e| e.message)?;
    return Ok(format!(
        "Made {id} from the {template} template. Its blocks show in the slash menu of Kioku's pages. Change its files with write_app_file, each whole, and check it with check_app. Its files:\n{shown}"
    ));
}

/// The reason a write gives the person, refused when empty
pub fn require_reason(reason: &str) -> Result<String, String> {
    let reason = reason.trim();
    if reason.is_empty() {
        return Err("Give a reason: what this changes and why, for the person".to_string());
    }
    return Ok(reason.to_string());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing::{agent, opened};

    #[test]
    fn an_agent_makes_writes_and_checks_an_app() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        opened(root);
        let author = Author::Agent {
            agent: agent("s1"),
            reason: "Start".into(),
            summary: None,
        };
        let create = |id: &str| CreateAppArgs {
            id: id.into(),
            name: "Reading log".into(),
            template: None,
            reason: "Start".into(),
        };
        let made = create_app(root, &author, create("acme.reading-log"), true).unwrap();
        assert!(
            made.contains(".kioku/apps/acme.reading-log/app.yaml")
                && made.contains("id: acme.reading-log"),
            "{made}"
        );
        assert!(create_app(root, &author, create("acme.reading-log"), true).is_err());
        assert!(create_app(root, &author, create("Reading"), true).is_err());
        let check = |id: &str| check_app(root, AppIdArgs { id: id.into() });
        assert_eq!(
            check("acme.reading-log").unwrap(),
            "No problems found in acme.reading-log."
        );
        assert!(check("acme.other")
            .unwrap_err()
            .contains("acme.reading-log"));

        let write = |path: &str, text: &str| WriteAppFileArgs {
            id: "acme.reading-log".into(),
            path: path.into(),
            text: text.into(),
            reason: "Fetch".into(),
            summary: None,
        };
        let wrote = write_app_file(
            root,
            &agent("s1"),
            write("hello.js", "fetch('https://x.example')"),
        )
        .unwrap();
        assert!(
            wrote.contains("1 problem(s)") && wrote.contains("fetch directly"),
            "{wrote}"
        );
        assert!(write_app_file(root, &agent("s1"), write("../notes.md", "x")).is_err());
        assert!(write_app_file(root, &agent("s1"), write(".env", "x")).is_err());

        let logs_of = |limit| AppLogsArgs {
            id: "acme.reading-log".into(),
            limit,
        };
        assert!(app_logs(root, logs_of(None))
            .unwrap()
            .starts_with("No logs yet"));
        let entry = logs::AppLogEntry {
            level: "error".into(),
            message: "Boom".into(),
            time: 1_765_400_000_000.0,
        };
        logs::append(root, "acme.reading-log", &[entry]).unwrap();
        let read = app_logs(root, logs_of(Some(5))).unwrap();
        assert!(
            read.ends_with(" error Boom") && read.len() == "00:00:00 error Boom".len(),
            "{read}"
        );
        assert!(get_app_guide(root)
            .unwrap()
            .contains("- acme.reading-log (Reading log): runs"));
    }
}
