use super::access::{is_project_file, FileAccess};
use super::recovery::{RecoveryOffer, RecoveryStore};
use crate::app::document::test_answer;
use super::{read_project, write_project, ProjectFileError};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, FilePath, MessageDialogButtons, MessageDialogKind, MessageDialogResult};

#[derive(Debug, Clone, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileDto {
    pub path: String,
    pub text: String,
}

fn file_path(chosen: FilePath) -> Result<PathBuf, ProjectFileError> {
    return chosen.into_path().map_err(|error| ProjectFileError::Io { message: error.to_string() });
}

/// Asks for a file and reads it. Null when the person cancels.
#[tauri::command]
#[specta::specta]
pub async fn project_open(app: AppHandle, access: State<'_, FileAccess>) -> Result<Option<ProjectFileDto>, ProjectFileError> {
    let Some(chosen) = app.dialog().file().add_filter("Yadori project", &["yadori"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = file_path(chosen)?;
    access.grant(&path);
    return Ok(Some(ProjectFileDto {
        text: read_project(&path)?,
        path: path.display().to_string(),
    }));
}

/// Reads a file by its path, for an agent's `project.open`. The dialog is for a person.
#[tauri::command]
#[specta::specta]
pub async fn project_read(access: State<'_, FileAccess>, path: String) -> Result<String, ProjectFileError> {
    access.check(Path::new(&path))?;
    return read_project(Path::new(&path));
}

#[tauri::command]
#[specta::specta]
pub async fn project_save(access: State<'_, FileAccess>, path: String, text: String) -> Result<(), ProjectFileError> {
    access.check(Path::new(&path))?;
    return write_project(Path::new(&path), &text);
}

/// Asks where to save and returns the path. Null when the person cancels.
#[tauri::command]
#[specta::specta]
pub async fn project_save_as(app: AppHandle, access: State<'_, FileAccess>, suggested_name: String, text: String) -> Result<Option<String>, ProjectFileError> {
    let Some(chosen) = app.dialog().file().add_filter("Yadori project", &["yadori"]).set_file_name(suggested_name).blocking_save_file() else {
        return Ok(None);
    };
    let path = file_path(chosen)?;
    access.grant(&path);
    access.check(&path)?;
    write_project(&path, &text)?;
    return Ok(Some(path.display().to_string()));
}

/// An agent wants to save over another file. Nothing there needs no asking, and otherwise only the person can say yes.
#[tauri::command]
#[specta::specta]
pub async fn project_confirm_replace(app: AppHandle, path: String) -> bool {
    let target = Path::new(&path);
    // Nothing to ask about: a save only ever reaches a project file, and refuses anything else by itself
    if !target.exists() || !is_project_file(target) {
        return true;
    }
    if let Some(answer) = test_answer("replace") {
        return answer == "yes";
    }
    let name = target.file_name().map_or_else(|| path.clone(), |name| name.to_string_lossy().into_owned());
    let answer = app
        .dialog()
        .message(format!("{path} will be replaced by the project open in this window."))
        .title(format!("Let an agent replace “{name}”?"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Replace".to_string(), "Keep the File".to_string()))
        .blocking_show_with_result();
    return matches!(answer, MessageDialogResult::Ok) || matches!(&answer, MessageDialogResult::Custom(text) if text == "Replace");
}

/// Keeps a copy of unsaved work for the next launch. A path goes along only if the person's file was already reachable.
#[tauri::command]
#[specta::specta]
pub async fn recovery_write(store: State<'_, RecoveryStore>, access: State<'_, FileAccess>, name: String, path: Option<String>, text: String) -> Result<(), String> {
    let path = path.filter(|path| access.allows(Path::new(path)));
    return store.write(name, path, text).map_err(|error| error.to_string());
}

#[tauri::command]
#[specta::specta]
pub async fn recovery_clear(store: State<'_, RecoveryStore>) -> Result<(), String> {
    store.clear();
    return Ok(());
}

/// Copies left by an app that's gone
#[tauri::command]
#[specta::specta]
pub async fn recovery_offers(store: State<'_, RecoveryStore>) -> Result<Vec<RecoveryOffer>, String> {
    return Ok(store.offers());
}

/// The project text of a copy. The file it belongs to can be saved to again, once the person says so.
#[tauri::command]
#[specta::specta]
pub async fn recovery_read(store: State<'_, RecoveryStore>, access: State<'_, FileAccess>, id: String) -> Result<String, String> {
    let (text, path) = store.read(&id).ok_or_else(|| "That copy is gone.".to_string())?;
    if let Some(path) = path {
        access.grant(Path::new(&path));
    }
    return Ok(text);
}

#[tauri::command]
#[specta::specta]
pub async fn recovery_discard(store: State<'_, RecoveryStore>, id: String) -> Result<(), String> {
    store.discard(&id);
    return Ok(());
}
