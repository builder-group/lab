//! `kioku mcp`'s tools for building the workspace's apps, and `kioku app`'s commands, as plain functions: the app
//! guide, a new app from a template, reading, writing and deleting an app's file, deleting an app, checking an app and
//! reading its log. An app's files are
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
pub struct RunAppJobArgs {
    /// The app's id, such as "example.feeds"
    pub id: String,
    /// The job's name in its app.yaml, such as "sync"
    pub job: String,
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
pub struct ReadAppFileArgs {
    /// The app's id, such as "example.habits"
    pub id: String,
    /// The file's path in the app's folder, such as "app.yaml"; left out, the answer lists the app's files
    pub path: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DeleteAppFileArgs {
    /// The app's id, such as "example.habits"
    pub id: String,
    /// The file's path in the app's folder, such as "heatmap.js"
    pub path: String,
    pub reason: String,
    /// A name for your whole work in this session, such as "Build a habits app", which names its version. Give it
    /// once; it stays.
    pub summary: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DeleteAppArgs {
    /// The app's id, such as "acme.reading-log"
    pub id: String,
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
        ApprovalState::Asks => {
            "waits for the person's Allow, on its page in Settings › Apps".to_string()
        }
        ApprovalState::Off => "turned off on this device by the person".to_string(),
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

/// The app's jobs on this device: when each runs, whether it is set up, and its last run
pub fn app_jobs(root: &Path, args: AppIdArgs) -> Result<String, String> {
    let app = app(root, &args.id)?;
    if app.jobs.is_empty() {
        return Ok(format!(
            "{} has no jobs. A job is declared under `jobs:` in app.yaml.",
            app.name
        ));
    }
    let lines: Vec<String> = app
        .jobs
        .iter()
        .map(|job| {
            use workspace_apps::jobs::JobState;
            let state = match job.state {
                JobState::Ready if job.running => "running now".to_string(),
                JobState::Ready => "ready".to_string(),
                JobState::NeedsSetup => format!(
                    "needs setting up on the app's page: {}",
                    job.missing.join(", ")
                ),
                JobState::Off => "turned off by the person".to_string(),
                JobState::Stopped => "turned off after failing 3 times in a row".to_string(),
            };
            let last = job.last.as_ref().map_or("never ran".to_string(), |last| {
                format!(
                    "last run {} by {}: {}",
                    if last.ok { "went well" } else { "failed" },
                    last.trigger,
                    last.message
                )
            });
            return format!(
                "- {} ({}): {}. {state}; {last}",
                job.name, job.label, job.when
            );
        })
        .collect();
    return Ok(lines.join("\n"));
}

/// Asks Kioku to run an app's job that has `manual: true`; the open app runs it within a minute
pub fn run_app_job(root: &Path, args: RunAppJobArgs) -> Result<String, String> {
    let now = chrono::Utc::now().timestamp_millis();
    let job = workspace_apps::jobs::request(root, args.id.trim(), args.job.trim(), now)?;
    return Ok(format!(
        "Asked for a run of {}. Kioku runs it within a minute while it is open, and nothing runs while it is closed; app_jobs says how it went, and its writes show in Kioku's Changes under the app's name.",
        job.label
    ));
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

/// One of an app's files as it is now, or without `path` the list of its files
pub fn read_app_file(root: &Path, args: ReadAppFileArgs) -> Result<String, String> {
    let id = args.id.trim();
    let folder = workspace_apps::rel_folder(id);
    if !workspace_apps::folder_of(root, id).is_dir() {
        return Err(app(root, id).err().unwrap_or_default());
    }
    let Some(path) = args.path.as_deref().filter(|p| !p.trim().is_empty()) else {
        let mut listed: Vec<String> = crate::modules::files::files_below(root, &folder)?
            .into_iter()
            .filter_map(|rel| Some(rel.strip_prefix(&format!("{folder}/"))?.to_string()))
            .collect();
        listed.sort();
        return Ok(format!("{folder}/ holds:\n- {}", listed.join("\n- ")));
    };
    let rel = app_file(id, path)?;
    let bytes = std::fs::read(root.join(&rel)).map_err(|_| {
        return format!("{id} has no file {path:?}; read_app_file without a path lists its files");
    })?;
    return String::from_utf8(bytes)
        .map_err(|_| format!("{rel} isn't text, such as an image, so it can't be read here"));
}

/// Deletes one of an app's files, credited to the agent, and checks the app after
pub fn delete_app_file(
    root: &Path,
    agent: &Agent,
    args: DeleteAppFileArgs,
) -> Result<String, String> {
    let rel = app_file(&args.id, &args.path)?;
    if rel.ends_with("/app.yaml") {
        return Err(format!(
            "app.yaml is the app itself: delete_app deletes {} whole",
            args.id.trim()
        ));
    }
    let author = agent_author(agent, &args.reason, args.summary)?;
    apply::apply_one(root, &author, Op::Delete { path: rel.clone() }).map_err(|e| e.message)?;
    let checked = match workspace_apps::info(root, args.id.trim()) {
        Some(app) => lint::report(&app.id, &lint::check(root, &app)),
        None => String::new(),
    };
    return Ok(format!(
        "Deleted {rel}. Until the next version it shows in Kioku's Changes as yours, where the person can bring it back.\n{checked}"
    ));
}

/// Deletes an app's folder whole, credited to the agent; its blocks then say they need the app
pub fn delete_app(root: &Path, agent: &Agent, args: DeleteAppArgs) -> Result<String, String> {
    let id = app(root, &args.id)?.id;
    let author = agent_author(agent, &args.reason, args.summary)?;
    let folder = workspace_apps::rel_folder(&id);
    apply::apply_one(
        root,
        &author,
        Op::Delete {
            path: folder.clone(),
        },
    )
    .map_err(|e| e.message)?;
    return Ok(format!(
        "Deleted {folder}/. Its blocks on pages stay as written and say they need the app. Until the next version it shows in Kioku's Changes as yours, where the person can bring it back."
    ));
}

fn agent_author(agent: &Agent, reason: &str, summary: Option<String>) -> Result<Author, String> {
    return Ok(Author::Agent {
        agent: agent.clone(),
        reason: require_reason(reason)?,
        summary,
    });
}

/// Makes a new app from a template, refused when the workspace has one of that id. With `show_files` the answer holds
/// the template's files, for an agent, which reads them in the same answer.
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

        // Read back, listed, and deleted a file and then the app, each through the pipeline
        let read = |path: Option<&str>| {
            read_app_file(
                root,
                ReadAppFileArgs {
                    id: "acme.reading-log".into(),
                    path: path.map(Into::into),
                },
            )
        };
        assert_eq!(
            read(Some("hello.js")).unwrap(),
            "fetch('https://x.example')"
        );
        assert!(
            read(None).unwrap().contains("- hello.js"),
            "{:?}",
            read(None)
        );
        assert!(read(Some("../kioku.yaml")).is_err());
        let delete_file = |path: &str| DeleteAppFileArgs {
            id: "acme.reading-log".into(),
            path: path.into(),
            reason: "Tidy".into(),
            summary: None,
        };
        let deleted = delete_app_file(root, &agent("s1"), delete_file("hello.js")).unwrap();
        // The blank template's page loads hello.js, which the check after the delete names
        assert!(deleted.contains("has no hello.js"), "{deleted}");
        assert!(read(Some("hello.js")).is_err());
        assert!(delete_app_file(root, &agent("s1"), delete_file("app.yaml")).is_err());
        let gone = DeleteAppArgs {
            id: "acme.reading-log".into(),
            reason: "Scratch".into(),
            summary: None,
        };
        delete_app(root, &agent("s1"), gone).unwrap();
        assert!(!workspace_apps::folder_of(root, "acme.reading-log").exists());
        assert!(check("acme.reading-log").is_err());
    }
}
