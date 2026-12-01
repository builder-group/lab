//! The app's commands for opening a workspace and updating its files' format

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::agents;
use crate::modules::files::trust;
use crate::modules::history::commands::make_version;
use crate::modules::pages::apply::{self, Author, Op};
use crate::modules::workspace::{self, WorkspaceInfo};
use kioku_format::format::Format;
use kioku_format::update::Chain;
use serde::Serialize;

/// Whether this build writes the workspace's format, `$kioku: workspace@N` of its `kioku.yaml`
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum FormatState {
    /// The version this build writes, or no tag
    Current,
    /// An older version: read-only until "Update this workspace's files" runs
    Older,
    /// A newer version: read-only until Kioku is updated
    Newer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FormatStatus {
    pub state: FormatState,
    /// The workspace's tag, such as `workspace@1`
    pub tag: String,
}

/// The workspace's format against this build's, see `pages::apply::check_workspace_format`
#[tauri::command(async)]
#[specta::specta]
pub fn workspace_format(root_path: String) -> Result<FormatStatus, KiokuError> {
    return Ok(format_status(&root(&root_path)?));
}

pub fn format_status(root: &std::path::Path) -> FormatStatus {
    let current = Format::Workspace.current();
    let version = apply::workspace_tag(root)
        .map(|tag| tag.version)
        .unwrap_or(current);
    let state = if version < current {
        FormatState::Older
    } else if version > current {
        FormatState::Newer
    } else {
        FormatState::Current
    };
    return FormatStatus {
        state,
        tag: Format::Workspace.tag(version),
    };
}

/// "Update this workspace's files": the update step as one version. Changes made outside Kioku are reviewed first,
/// since the update would record them as the person's; edits not in a version yet become one before it, so the
/// update's version holds only the update.
#[tauri::command(async)]
#[specta::specta]
pub fn update_workspace_format(root_path: String) -> Result<(), KiokuError> {
    let root = root(&root_path)?;
    if format_status(&root).state != FormatState::Older {
        return Ok(());
    }
    let has_outside = trust::changes(&root)?
        .iter()
        .any(|change| change.origin == trust::Origin::Outside);
    if has_outside {
        return Err(KiokuError::invalid(
            "Some files changed outside Kioku. Review them in Changes before updating this workspace's files.",
        ));
    }
    make_version(root_path.clone(), None)?;
    let from = Format::Workspace.tag(
        apply::workspace_tag(&root)
            .map(|tag| tag.version)
            .unwrap_or(1),
    );
    apply::apply_one(&root, &Author::You, Op::UpdateFormat)?;
    let to = Format::Workspace.tag(Chain::kioku().current(Format::Workspace));
    make_version(
        root_path,
        Some(format!("Updated files from Kioku's format {from} to {to}")),
    )?;
    return Ok(());
}

/// Opens a folder as a workspace, see `workspace::open`, and remembers it for `kioku mcp`
#[tauri::command(async)]
#[specta::specta]
pub fn open_workspace(path: String) -> Result<WorkspaceInfo, KiokuError> {
    let info = workspace::open(path)?;
    // So `kioku mcp` finds the workspace while the app is closed
    agents::mcp::remember_workspace(&info.path);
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
