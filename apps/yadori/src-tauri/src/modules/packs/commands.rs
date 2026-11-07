use super::{load_all, PackFolders};
use tauri::AppHandle;

/// Every pack folder as a JSON array of `PackLoad`. JSON text, so one set of generated types describes packs.
#[tauri::command]
#[specta::specta]
pub async fn packs_load(app: AppHandle) -> Result<String, String> {
    let folders = PackFolders::resolve(&app.config().identifier, app.package_info());
    return serde_json::to_string(&load_all(&folders)).map_err(|error| error.to_string());
}
