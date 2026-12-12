//! `kioku mcp`: an MCP server on stdin and stdout for agents such as Claude Code.
//!
//! It runs without the app: reading goes straight to the workspace's files and index, and writes go to its files
//! through `pages::apply`, the app's own pipeline, credited to the agent's session (see `changes::agent_edits`). The
//! person sees them in the app's Changes under the agent's avatar, and discards them or lets them become a version.
//! The workspace is `KIOKU_WORKSPACE`, or the one last opened in the app, as it was when the server started or at
//! its first call, so an agent never acts in a workspace it didn't read.

use crate::common::clock;
use crate::environment::configs::app;
use crate::environment::git;
use crate::environment::log;
use crate::modules::agents::apps::{
    self as app_tools, AppIdArgs, AppLogsArgs, CreateAppArgs, DeleteAppArgs, DeleteAppFileArgs,
    ReadAppFileArgs, RunAppJobArgs, WriteAppFileArgs,
};
use crate::modules::agents::tools::{
    self, CreateFromTemplateArgs, CreatePageArgs, DeletePageArgs, EditPageArgs, ListPagesArgs,
    MovePageArgs, QueryDatabaseArgs, ReadPageArgs, RenamePageArgs, RenamePropertyArgs, SearchArgs,
};
use crate::modules::agents::{guide, seen};
use crate::modules::changes::agent_edits::Agent;
use crate::modules::files::version;
use crate::modules::pages::apply::Author;
use crate::modules::templates::repeats;
use rmcp::handler::server::{router::tool::ToolRouter, wrapper::Parameters};
use rmcp::model::{CallToolResult, ContentBlock, Implementation, ServerCapabilities, ServerConfig};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{tool, tool_handler, tool_router, ServerHandler, ServiceExt};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

const INSTRUCTIONS: &str = "Kioku is the person's notes app: Markdown pages and databases in a git repository. \
Call get_guide first. The write tools change the workspace's files at once, and Kioku shows each change as yours, \
under your name, until it is in a version; the person can discard it there. Use the tools rather than editing \
files directly, and give every write a short reason. read_page returns base_id, which edit_page needs.";

/// Added to the instructions and the guide of `kioku mcp --read-only`
const READ_ONLY: &str =
    "This connection is read-only: Kioku offers only the tools that read, and changes nothing. \
When a task needs a change, tell the person; they connect Kioku without Read only for that.";

const NEWER: &str =
    "A newer Kioku saved this workspace, so Kioku offers only the tools that read, and changes nothing. \
When a task needs a change, tell the person to update Kioku first.";

// MARK: - Workspace and identity

/// Remembers the workspace the app opened
pub fn remember_workspace(path: &str) {
    let dir = app::state_dir();
    // Note: losing this only means an agent asks for KIOKU_WORKSPACE, so a failed write isn't an error
    if std::fs::create_dir_all(&dir).is_ok() {
        let _ = std::fs::write(dir.join("last-workspace"), path);
    }
}

pub fn workspace() -> Result<PathBuf, String> {
    let path = std::env::var("KIOKU_WORKSPACE")
        .ok()
        .filter(|p| !p.trim().is_empty())
        .or_else(|| std::fs::read_to_string(app::state_dir().join("last-workspace")).ok())
        .map(|p| PathBuf::from(p.trim()));
    let Some(path) = path else {
        return Err(
            "No Kioku workspace yet. Open one in Kioku, or set KIOKU_WORKSPACE.".to_string(),
        );
    };
    if !git::is_repository(&path) {
        return Err(format!(
            "{} isn't a Kioku workspace. Open it in Kioku first.",
            path.display()
        ));
    }
    return Ok(path);
}

/// The workspace a session works in: `fixed` once it is known, whatever the app opens since, with a note for the
/// agent when the app's workspace is another one now. The first call fixes it.
fn session_workspace(
    fixed: &mut Option<PathBuf>,
    current: Result<PathBuf, String>,
) -> Result<(PathBuf, Option<String>), String> {
    let Some(root) = fixed.clone() else {
        let root = current?;
        *fixed = Some(root.clone());
        return Ok((root, None));
    };
    let note = match current {
        Ok(now) if now != root => Some(format!(
            "Kioku has another workspace open now, {}. This session still works in {}, the workspace it started \
             in. To work in the other one, the person starts a new session.",
            now.display(),
            root.display()
        )),
        _ => None,
    };
    return Ok((root, note));
}

/// The agent's name and session: Claude Code's session id when it passes one, else one per process
fn identify(client: Option<&Implementation>, started: i64) -> Agent {
    let raw = client.map(|c| c.name.clone()).unwrap_or_default();
    let name = client
        .and_then(|c| c.title.clone())
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| match raw.as_str() {
            "claude-code" => "Claude Code".to_string(),
            "claude-ai" => "Claude".to_string(),
            "" => "An agent".to_string(),
            other => other.to_string(),
        });
    let session = std::env::var("CLAUDE_CODE_SESSION_ID")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            let client = if raw.is_empty() {
                "agent"
            } else {
                raw.as_str()
            };
            format!("{client}-{}-{started}", std::process::id())
        });
    return Agent { name, session };
}

// MARK: - MCP server

#[derive(Clone)]
pub struct KiokuServer {
    started: i64,
    agent: Arc<Mutex<Option<Agent>>>,
    /// The workspace, fixed at the start or the first call, see `session_workspace`
    root: Arc<Mutex<Option<PathBuf>>>,
    /// When the repeats last ran, so a session's calls run them at most once a minute
    repeated: Arc<Mutex<Option<Instant>>>,
    /// Whether this session noted its agent in this Mac's records, see `seen`
    is_noted: Arc<Mutex<bool>>,
    /// Why only the tools marked read-only are offered and nothing writes the workspace, as agents read it:
    /// `kioku mcp --read-only`, or a workspace a newer Kioku saved
    read_only: Option<&'static str>,
    tool_router: ToolRouter<Self>,
}

impl KiokuServer {
    fn new(read_only: Option<&'static str>, root: Option<PathBuf>) -> Self {
        let started = clock::secs(SystemTime::now());
        let mut tool_router = Self::tool_router();
        if read_only.is_some() {
            // The annotations decide, so a new tool is left out unless it says it only reads
            for tool in tool_router.list_all() {
                if tool.annotations.and_then(|a| a.read_only_hint) != Some(true) {
                    tool_router.remove_route(&tool.name);
                }
            }
        }
        return Self {
            started,
            agent: Arc::new(Mutex::new(None)),
            root: Arc::new(Mutex::new(root)),
            repeated: Arc::new(Mutex::new(None)),
            is_noted: Arc::new(Mutex::new(false)),
            read_only,
            tool_router,
        };
    }

    /// The caller, fixed at its first call so a session's writes are credited to one session
    fn agent(&self, context: &RequestContext<RoleServer>) -> Agent {
        let mut agent = self.agent.lock().unwrap_or_else(|e| e.into_inner());
        return agent
            .get_or_insert_with(|| identify(context.client_info().as_ref(), self.started))
            .clone();
    }

    /// Makes the repeats' pages due now, as the app would, so today's page is there while the app is closed. They
    /// are the person's own, not the agent's. A failure leaves them to the next call.
    fn run_repeats(&self, root: &Path) {
        let mut repeated = self.repeated.lock().unwrap_or_else(|e| e.into_inner());
        if repeated.is_some_and(|at| at.elapsed() < Duration::from_secs(60)) {
            return;
        }
        *repeated = Some(Instant::now());
        let now = chrono::Local::now().naive_local();
        if let Err(e) = repeats::run_repeats(root, now) {
            log::note(format_args!("Couldn't run the repeats: {e}"));
        }
    }

    /// Notes the agent in this Mac's records once a session, see `seen`, so the app knows an agent is connected.
    /// A failure only leaves the setup card's step open.
    fn note_agent(&self, root: &Path, agent: &Agent) {
        let mut is_noted = self.is_noted.lock().unwrap_or_else(|e| e.into_inner());
        if *is_noted {
            return;
        }
        *is_noted = true;
        let now = clock::secs(SystemTime::now());
        if let Err(e) = seen::remember(&app::state_dir(), root, &agent.name, now) {
            log::note(format_args!("Couldn't note the agent: {e}"));
        }
    }

    /// Runs a tool's `work` on one of the runtime's threads for blocking work, so while it waits, such as for the
    /// workspace's lock, the server still answers pings and cancels
    async fn run(
        &self,
        context: &RequestContext<RoleServer>,
        work: impl FnOnce(&Path, &Agent) -> Result<String, String> + Send + 'static,
    ) -> CallToolResult {
        let agent = self.agent(context);
        let server = self.clone();
        let blocking = tokio::task::spawn_blocking(move || {
            let (root, note) = {
                let mut fixed = server.root.lock().unwrap_or_else(|e| e.into_inner());
                session_workspace(&mut fixed, workspace())?
            };
            if server.read_only.is_none() {
                server.run_repeats(&root);
            }
            let result = work(&root, &agent);
            // After the work, so noting the agent never holds up its edit
            server.note_agent(&root, &agent);
            return Ok((result, note));
        });
        let (result, note) = match blocking.await {
            Ok(Ok(answered)) => answered,
            Ok(Err(message)) => (Err(message), None),
            Err(e) => (Err(format!("Kioku failed on this call: {e}")), None),
        };
        let note = note.map(ContentBlock::text);
        return match result {
            Ok(text) => CallToolResult::success(
                std::iter::once(ContentBlock::text(text))
                    .chain(note)
                    .collect(),
            ),
            Err(message) => CallToolResult::error(
                std::iter::once(ContentBlock::text(message))
                    .chain(note)
                    .collect(),
            ),
        };
    }
}

#[tool_router]
impl KiokuServer {
    #[tool(
        description = "How this workspace is organized and how to change it. Call it first.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn get_guide(&self, context: RequestContext<RoleServer>) -> CallToolResult {
        let read_only = self.read_only;
        return self
            .run(&context, move |root, _| guide::get_guide(root, read_only))
            .await;
    }

    #[tool(
        description = "Pages and databases in the workspace, by path",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn list_pages(
        &self,
        Parameters(args): Parameters<ListPagesArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| tools::list_pages(root, args))
            .await;
    }

    #[tool(
        description = "A page's text, properties and base_id. Also, in page order, what each ```kioku.view block shows under `views` (an inline database with its views, which query_database answers by name, or a linked view's own views), what each embed shows under `embeds`, and what its blocks or a database.yaml say that Kioku reads differently under `diagnostics`. A database's schema and views are its `<folder>/database.yaml`.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn read_page(
        &self,
        Parameters(args): Parameters<ReadPageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| tools::read_page(root, args))
            .await;
    }

    #[tool(
        description = "Full-text search over titles, properties and page text, best matches first",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn search(
        &self,
        Parameters(args): Parameters<SearchArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| tools::search(root, args))
            .await;
    }

    #[tool(
        description = "Rows of a database with their properties, computed ones included, filtered, sorted and grouped, or a saved view's rows as the person sees them",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn query_database(
        &self,
        Parameters(args): Parameters<QueryDatabaseArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| tools::query_database(root, args))
            .await;
    }

    #[tool(
        description = "Change a page at once: find/replace edits, a whole new text, or properties. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn edit_page(
        &self,
        Parameters(args): Parameters<EditPageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                tools::edit_page(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "Make a new page, or a new row in a database, at once. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = false,
            open_world_hint = false,
        )
    )]
    async fn create_page(
        &self,
        Parameters(args): Parameters<CreatePageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                tools::create_page(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "Make a database row from one of its templates, as New in the app does: the default template when none is named, and for a template that repeats, its page for today or the day `at` names. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = false,
            open_world_hint = false,
        )
    )]
    async fn create_from_template(
        &self,
        Parameters(args): Parameters<CreateFromTemplateArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                tools::create_from_template(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "Rename or move a page or folder at once, as the app does: its folder of subpages and images, a database's templates and favorites go with it, and links, image paths and database names follow. A title a database already has is refused. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn rename_page(
        &self,
        Parameters(args): Parameters<RenamePageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                tools::rename_page(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "Move a page or folder into another folder under its own name, like rename_page, with \"-2\" added when the name is taken there, and answers where it went. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn move_page(
        &self,
        Parameters(args): Parameters<MovePageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                tools::move_page(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "Rename a database's property, or with `option` one of its options, as the app does: in its database.yaml, every row and template holding it, and the views and view blocks naming it. Renaming the name in database.yaml with edit_page leaves the rows' values behind; use this. With `option` and no `to`, it removes the option from the property and its rows. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn rename_property(
        &self,
        Parameters(args): Parameters<RenamePropertyArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                tools::rename_property(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "Move a page to Kioku's Trash at once. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn delete_page(
        &self,
        Parameters(args): Parameters<DeletePageArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                tools::delete_page(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "How to build a Kioku app: blocks and database views on HTML and JavaScript in the workspace's .kioku/apps/, the runtime's types, app.yaml's schema, a whole example, and this workspace's apps. Call it before building or changing an app.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn get_app_guide(&self, context: RequestContext<RoleServer>) -> CallToolResult {
        return self
            .run(&context, move |root, _| app_tools::get_app_guide(root))
            .await;
    }

    #[tool(
        description = "An app's problems: its app.yaml's, a script that doesn't parse, and what its frame would refuse, such as a direct fetch or an origin app.yaml doesn't declare",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn check_app(
        &self,
        Parameters(args): Parameters<AppIdArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| app_tools::check_app(root, args))
            .await;
    }

    #[tool(
        description = "One of an app's files as it is now, whole, or without a path the list of the app's files",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn read_app_file(
        &self,
        Parameters(args): Parameters<ReadAppFileArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| {
                app_tools::read_app_file(root, args)
            })
            .await;
    }

    #[tool(
        description = "Delete one of an app's files at once, such as a template's file the app doesn't use, and check the app. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = false,
            open_world_hint = false,
        )
    )]
    async fn delete_app_file(
        &self,
        Parameters(args): Parameters<DeleteAppFileArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                app_tools::delete_app_file(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "Delete an app's folder whole at once; its blocks on pages stay as written and say they need the app. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = false,
            open_world_hint = false,
        )
    )]
    async fn delete_app(
        &self,
        Parameters(args): Parameters<DeleteAppArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                app_tools::delete_app(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "An app's jobs, its background functions, on this device: when each runs, whether the person set it up, and how its last run went",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn app_jobs(
        &self,
        Parameters(args): Parameters<AppIdArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| app_tools::app_jobs(root, args))
            .await;
    }

    #[tool(
        description = "Run an app's job that has `manual: true`, as the person's Run now on the app's page does. Kioku runs it within a minute while it is open; its writes show in Changes under the app's name.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = false,
            open_world_hint = true,
        )
    )]
    async fn run_app_job(
        &self,
        Parameters(args): Parameters<RunAppJobArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| app_tools::run_app_job(root, args))
            .await;
    }

    #[tool(
        description = "What an app's pages logged in Kioku, their console and their errors, last lines last",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn app_logs(
        &self,
        Parameters(args): Parameters<AppLogsArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, _| app_tools::app_logs(root, args))
            .await;
    }

    #[tool(
        description = "Write one of an app's files, whole, at once, and check the app. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = true,
            idempotent_hint = true,
            open_world_hint = false,
        )
    )]
    async fn write_app_file(
        &self,
        Parameters(args): Parameters<WriteAppFileArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                app_tools::write_app_file(root, agent, args)
            })
            .await;
    }

    #[tool(
        description = "Make a new app in .kioku/apps/ from a template at once, and answer its files. It shows in Kioku as yours until it is in a version.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = false,
            open_world_hint = false,
        )
    )]
    async fn create_app(
        &self,
        Parameters(args): Parameters<CreateAppArgs>,
        context: RequestContext<RoleServer>,
    ) -> CallToolResult {
        return self
            .run(&context, move |root, agent| {
                let author = Author::Agent {
                    agent: agent.clone(),
                    reason: app_tools::require_reason(&args.reason)?,
                    summary: None,
                };
                app_tools::create_app(root, &author, args, true)
            })
            .await;
    }
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for KiokuServer {
    fn get_info(&self) -> ServerConfig {
        return ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("kioku", env!("CARGO_PKG_VERSION")))
            .with_instructions(match self.read_only {
                Some(why) => format!("{INSTRUCTIONS} {why}"),
                None => INSTRUCTIONS.to_string(),
            });
    }
}

/// Serves MCP on stdin and stdout until stdin closes, offering only the tools that read when `is_read_only`, or when
/// a newer Kioku saved the workspace. See `cli::mcp` for its arguments.
pub fn serve(is_read_only: bool) -> Result<(), String> {
    let root = workspace().ok();
    let read_only = if is_read_only {
        Some(READ_ONLY)
    } else if root.as_deref().is_some_and(version::is_newer) {
        Some(NEWER)
    } else {
        None
    };
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    return runtime.block_on(async {
        let service = KiokuServer::new(read_only, root)
            .serve(rmcp::transport::stdio())
            .await
            .map_err(|e| e.to_string())?;
        service.waiting().await.map_err(|e| e.to_string())?;
        return Ok(());
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_session_stays_in_its_workspace_when_the_app_opens_another() {
        let work = PathBuf::from("/notes/Work");
        let personal = PathBuf::from("/notes/Personal");
        let mut fixed = None;
        assert!(session_workspace(&mut fixed, Err("No Kioku workspace yet.".into())).is_err());
        assert_eq!(
            session_workspace(&mut fixed, Ok(work.clone())).unwrap(),
            (work.clone(), None)
        );
        let (root, note) = session_workspace(&mut fixed, Ok(personal)).unwrap();
        assert_eq!(root, work);
        assert!(note.unwrap().contains("/notes/Personal"));
        // A workspace the app can't name now changes nothing
        assert_eq!(
            session_workspace(&mut fixed, Err("gone".into())).unwrap(),
            (work, None)
        );
    }

    #[test]
    fn identifies_claude_code_by_its_session() {
        let client = Implementation::new("claude-code", "2.1");
        let agent = identify(Some(&client), 7);
        assert_eq!(agent.name, "Claude Code");
        assert!(!agent.session.is_empty());
    }

    #[test]
    fn every_tool_says_whether_it_writes_and_read_only_offers_only_the_readers() {
        let tools = KiokuServer::new(None, None).tool_router.list_all();
        let writes: Vec<&str> = tools
            .iter()
            .filter(|t| t.annotations.as_ref().unwrap().read_only_hint == Some(false))
            .map(|t| t.name.as_ref())
            .collect();
        assert_eq!(
            writes,
            [
                "create_app",
                "create_from_template",
                "create_page",
                "delete_app",
                "delete_app_file",
                "delete_page",
                "edit_page",
                "move_page",
                "rename_page",
                "rename_property",
                "run_app_job",
                "write_app_file"
            ]
        );
        // Only the tools that change or remove what is there are destructive
        let destructive = |name: &str| {
            let tool = tools.iter().find(|t| t.name == name).unwrap();
            return tool.annotations.as_ref().unwrap().destructive_hint;
        };
        assert_eq!(destructive("create_page"), Some(false));
        assert_eq!(destructive("delete_page"), Some(true));
        assert_eq!(destructive("rename_property"), Some(true));

        let server = KiokuServer::new(Some(READ_ONLY), None);
        let offered: Vec<String> = server
            .tool_router
            .list_all()
            .into_iter()
            .map(|t| t.name.to_string())
            .collect();
        assert_eq!(
            offered,
            [
                "app_jobs",
                "app_logs",
                "check_app",
                "get_app_guide",
                "get_guide",
                "list_pages",
                "query_database",
                "read_app_file",
                "read_page",
                "search"
            ]
        );
        assert!(server
            .get_info()
            .instructions
            .unwrap()
            .contains("read-only"));
    }
}
