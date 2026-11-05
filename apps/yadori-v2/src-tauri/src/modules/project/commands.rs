use super::{read_project, write_project, ProjectFileError};
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, FilePath};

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
pub async fn project_open(app: AppHandle) -> Result<Option<ProjectFileDto>, ProjectFileError> {
    let Some(chosen) = app.dialog().file().add_filter("Yadori project", &["yadori"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = file_path(chosen)?;
    return Ok(Some(ProjectFileDto {
        text: read_project(&path)?,
        path: path.display().to_string(),
    }));
}

/// Reads a file by its path, for an agent's `project.open`. The dialog is for a person.
#[tauri::command]
#[specta::specta]
pub async fn project_read(path: String) -> Result<String, ProjectFileError> {
    return read_project(Path::new(&path));
}

#[tauri::command]
#[specta::specta]
pub async fn project_save(path: String, text: String) -> Result<(), ProjectFileError> {
    return write_project(Path::new(&path), &text);
}

/// Asks where to save and returns the path. Null when the person cancels.
#[tauri::command]
#[specta::specta]
pub async fn project_save_as(app: AppHandle, suggested_name: String, text: String) -> Result<Option<String>, ProjectFileError> {
    let Some(chosen) = app.dialog().file().add_filter("Yadori project", &["yadori"]).set_file_name(suggested_name).blocking_save_file() else {
        return Ok(None);
    };
    let path = file_path(chosen)?;
    write_project(&path, &text)?;
    return Ok(Some(path.display().to_string()));
}
