//! The app's commands for web links

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::files;
use crate::modules::link_previews::{self, PreviewFor};
use kioku_format::media::{self, LinkForm};
use serde::Serialize;

/// What a link's page says about itself, as the page at `page` shows it
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct PagePreview {
    pub title: Option<String>,
    pub description: Option<String>,
    /// The page's image, as `page` links it in a block's YAML
    pub image: Option<String>,
    /// The site's icon, as `page` links it in a block's YAML
    pub icon: Option<String>,
    /// The workspace paths of the files kept for it, and of the image it replaced
    pub files: Vec<String>,
}

/// What the page at `url` says about itself, for a bookmark, an embed or a mention on the page or database whose file
/// is `page`. A bookmark's image and icon and an embed's poster are kept in the folder its files go in; Refresh
/// preview names the image it had, as the block links it, as `replacing`, see `link_previews::preview`.
#[tauri::command(async)]
#[specta::specta]
pub fn link_preview(
    root_path: String,
    page: String,
    url: String,
    purpose: PreviewFor,
    replacing: Option<String>,
) -> Result<PagePreview, KiokuError> {
    let root = root(&root_path)?;
    // The page the preview's files go beside, which it reads, so a path that leaves the workspace or is hidden is
    // refused as for any other read
    files::resolve_shown(&root, &page).map_err(KiokuError::invalid)?;
    let replacing = replacing.and_then(|src| media::resolve(&page, &src));
    let preview = link_previews::preview(&root, &page, &url, purpose, replacing.as_deref())?;
    let files = [&preview.image, &preview.icon, &replacing]
        .into_iter()
        .flatten()
        .cloned()
        .collect();
    let link = |path: Option<String>| path.map(|path| media::link(&page, &path, LinkForm::Value));
    return Ok(PagePreview {
        title: preview.title,
        description: preview.description,
        image: link(preview.image),
        icon: link(preview.icon),
        files,
    });
}

/// Whether the page at `url` refuses to be shown in a frame, so the window shows a placeholder that opens it in the
/// browser instead of a blank frame, see `link_previews::refuses_frames`
#[tauri::command(async)]
#[specta::specta]
pub fn refuses_frames(url: String) -> Result<bool, KiokuError> {
    return link_previews::refuses_frames(&url);
}

/// Where the page that plays YouTube videos is served, `http://127.0.0.1:<port>`, or `None` when it couldn't start,
/// see `link_previews::player`
#[tauri::command]
#[specta::specta]
pub fn video_player_origin() -> Result<Option<String>, KiokuError> {
    return Ok(link_previews::player::origin());
}

/// Where a PDF on the web whose site refuses frames is served for the window's PDF viewer, `None` when it can't be,
/// see `link_previews::pdf`
#[tauri::command(async)]
#[specta::specta]
pub fn web_pdf(url: String) -> Result<Option<String>, KiokuError> {
    return link_previews::pdf::served(&url);
}
