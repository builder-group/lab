//! The app's commands for web links

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::links::{self, LinkPreview, PreviewFor};

/// What the page at `url` says about itself, for a bookmark, an embed or a mention. A bookmark's image and icon and an
/// embed's poster are kept in `folder`, the folder beside the page, see `links::preview`.
#[tauri::command(async)]
#[specta::specta]
pub fn link_preview(
    root_path: String,
    folder: String,
    url: String,
    purpose: PreviewFor,
) -> Result<LinkPreview, KiokuError> {
    return links::preview(&root(&root_path)?, &folder, &url, purpose);
}
