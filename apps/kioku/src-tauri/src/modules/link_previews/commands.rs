//! The app's commands for web links

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::link_previews::{self, LinkPreview, PreviewFor};

/// What the page at `url` says about itself, for a bookmark, an embed or a mention. A bookmark's image and icon and an
/// embed's poster are kept in `folder`, the folder beside the page; Refresh preview names the image it had as
/// `replacing`, see `link_previews::preview`.
#[tauri::command(async)]
#[specta::specta]
pub fn link_preview(
    root_path: String,
    folder: String,
    url: String,
    purpose: PreviewFor,
    replacing: Option<String>,
) -> Result<LinkPreview, KiokuError> {
    return link_previews::preview(
        &root(&root_path)?,
        &folder,
        &url,
        purpose,
        replacing.as_deref(),
    );
}

/// Where the page that plays YouTube videos is served, `http://127.0.0.1:<port>`, or `None` when it couldn't start,
/// see `link_previews::player`
#[tauri::command]
#[specta::specta]
pub fn video_player_origin() -> Result<Option<String>, KiokuError> {
    return Ok(link_previews::player::origin());
}
