//! The app's commands for opening a workspace

use crate::common::KiokuError;
use crate::environment;
use crate::environment::configs::app;
use crate::modules::agents;
use crate::modules::files;
use crate::modules::workspace::glimpse::{self, WorkspaceGlimpse};
use crate::modules::workspace::remembered;
use crate::modules::workspace::{self, WorkspaceInfo, WorkspaceStart};
use std::path::PathBuf;
use std::sync::Mutex;

/// The workspace the app's window shows. The app has one window, which shows one workspace at a time; the dev bridge,
/// which serves many windows, opens workspaces its own way and keeps every one followed.
static SHOWN: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Opens a folder as a workspace, see `workspace::open`, and remembers it for `kioku mcp`. An empty folder starts
/// as `start` says, the sample without it. The workspace the window showed before is no longer followed by its
/// watcher, so its index checks stamps again, as `kioku mcp`'s does.
#[tauri::command(async)]
#[specta::specta]
pub fn open_workspace(
    path: String,
    start: Option<WorkspaceStart>,
) -> Result<WorkspaceInfo, KiokuError> {
    let info = workspace::open(path, start.unwrap_or_default())?;
    // So `kioku mcp` finds the workspace while the app is closed, and Home reads it while it isn't open
    agents::mcp::remember_workspace(&info.path);
    remembered::remember(&app::state_dir(), &info.path);
    let root = environment::workspace::root(&info.path)?;
    let before = SHOWN
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .replace(root.clone());
    if let Some(before) = before.filter(|before| *before != root) {
        files::watcher::stop_following(&before);
    }
    return Ok(info);
}

/// How many pages the workspace has of its own, beside the example's, which an import from Notion warns about, see
/// `set_up::own_pages`
#[tauri::command(async)]
#[specta::specta]
pub fn own_page_count(root_path: String) -> Result<usize, KiokuError> {
    return workspace::set_up::own_pages(&crate::environment::workspace::root(&root_path)?);
}

/// Folder to open on launch, from `kioku <folder>` or `KIOKU_WORKSPACE`, as a full path
#[tauri::command]
#[specta::specta]
pub fn launch_workspace() -> Result<Option<String>, KiokuError> {
    let from_env = std::env::var("KIOKU_WORKSPACE")
        .ok()
        .filter(|p| !p.trim().is_empty());
    let folder = launch_folder(std::env::args().skip(1)).or(from_env);
    return Ok(folder.map(|path| {
        std::path::absolute(&path)
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or(path)
    }));
}

/// Whether `path` is a folder there is, for a workspace remembered from before, which may have been moved or deleted.
/// Only a full path counts, so a word such as `serve` is never taken for a folder.
#[tauri::command(async)]
#[specta::specta]
pub fn folder_exists(path: String) -> Result<bool, KiokuError> {
    let path = std::path::Path::new(&path);
    return Ok(path.is_absolute() && path.is_dir());
}

/// Where Home's tour is: a folder of the app's own beside its records on this device (`app::state_dir`), so
/// taking the tour asks nothing, as a sample shouldn't, and taking it again opens the same one. Opening it with the
/// sample start sets it up the first time.
#[tauri::command(async)]
#[specta::specta]
pub fn tour_folder() -> Result<String, KiokuError> {
    let folder = app::state_dir().join(TOUR_FOLDER);
    return Ok(folder.to_string_lossy().to_string());
}

/// The tour's folder's name, which names its workspace on Home
pub const TOUR_FOLDER: &str = "Kioku Tour";

/// What Home shows of the workspace in `folder`, which needn't be open but must be one this device opened (see
/// `remembered`): its name, when it was last edited, and the cards of `pages` that are there, titles in words for
/// `today`, `YYYY-MM-DD`. See `workspace::glimpse`.
#[tauri::command(async)]
#[specta::specta]
pub fn workspace_glimpse(
    folder: String,
    pages: Vec<String>,
    today: String,
) -> Result<WorkspaceGlimpse, KiokuError> {
    workspace::check_folder(std::path::Path::new(&folder))?;
    if !remembered::is_remembered(&app::state_dir(), &folder) {
        return Err(KiokuError::invalid(format!(
            "{folder} isn't a workspace opened on this device"
        )));
    }
    let root = crate::environment::workspace::folder(&folder)?;
    let today = chrono::NaiveDate::parse_from_str(&today, "%Y-%m-%d")
        .map_err(|_| KiokuError::invalid(format!("{today} isn't a day, YYYY-MM-DD")))?;
    return Ok(glimpse::glimpse(&root, &pages, today)?);
}

/// The binary's commands that run without a window, see `main.rs`. Their names are never a folder to open, so
/// `kioku serve` started from a release build doesn't open or remember a workspace called "serve".
const SUBCOMMANDS: &[&str] = &[
    "mcp",
    "serve",
    "import-notion",
    "import-notion-api",
    "notion-record",
];

/// The folder given as the first argument. Options, such as the `-psn_…` macOS may pass, are skipped.
fn launch_folder(args: impl Iterator<Item = String>) -> Option<String> {
    let first = args.into_iter().find(|a| !a.starts_with('-'))?;
    if SUBCOMMANDS.contains(&first.as_str()) {
        return None;
    }
    return Some(first);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_subcommand_is_never_a_folder_to_open() {
        let args = |list: &[&str]| list.iter().map(|a| a.to_string()).collect::<Vec<_>>();

        assert_eq!(
            launch_folder(args(&["serve", "--port", "1461"]).into_iter()),
            None
        );
        assert_eq!(launch_folder(args(&["mcp"]).into_iter()), None);
        assert_eq!(
            launch_folder(args(&["-psn_0_123", "/Users/me/Notes"]).into_iter()),
            Some("/Users/me/Notes".to_string())
        );
        assert_eq!(folder_exists("serve".to_string()), Ok(false));
        assert_eq!(
            folder_exists(env!("CARGO_MANIFEST_DIR").to_string()),
            Ok(true)
        );
    }
}
