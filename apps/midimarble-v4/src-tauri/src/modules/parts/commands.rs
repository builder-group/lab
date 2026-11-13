use super::job::{HelperPaths, PartsState};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

const MODELS_VARIABLE: &str = "MIDIMARBLE_MODELS";
const RUNTIME_VARIABLE: &str = "MIDIMARBLE_ONNXRUNTIME";

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PartsSplitPollDto {
    /// The latest `{"phase": "download" | "split" | "notes", …}` line
    pub progress_json: Option<String>,
    /// `parts.json` once the split is done
    pub result_json: Option<String>,
    /// `{"kind": "download" | "engine" | "read" | "split" | "stopped", "message"}` once it failed or was stopped
    pub error_json: Option<String>,
    /// Package-relative folder holding the parts' M4A files
    pub folder: String,
}

/// Splits a recording into parts in the split helper; answers with the job's id at once. A recording split before in
/// this package answers from its parts folder.
#[tauri::command]
#[specta::specta]
pub async fn parts_split_start(app: AppHandle, state: State<'_, PartsState>, package_path: String, source_path: String) -> Result<String, String> {
    let paths = helper_paths(&app)?;
    let state = state.inner().clone();
    return tauri::async_runtime::spawn_blocking(move || {
        let package = PathBuf::from(package_path);
        if !package.join("project.json").is_file() {
            return Err("The project has no package to keep the parts in. Save it first.".to_string());
        }
        state.start(&paths, &package, &PathBuf::from(source_path))
    })
    .await
    .map_err(|error| error.to_string())?;
}

#[tauri::command]
#[specta::specta]
pub fn parts_split_poll(state: State<'_, PartsState>, job_id: String) -> Result<PartsSplitPollDto, String> {
    let status = state.poll(&job_id)?;
    return Ok(PartsSplitPollDto { progress_json: status.progress, result_json: status.result, error_json: status.error, folder: status.folder });
}

#[tauri::command]
#[specta::specta]
pub fn parts_split_stop(state: State<'_, PartsState>, job_id: String) -> Result<(), String> {
    return state.stop(&job_id);
}

/// The app binary itself runs the helper. ONNX Runtime sits in the Frameworks folder beside the binary's, in the bundle
/// and in Cargo's target folder alike (`tauri-build` copies it there); Basic Pitch in the bundle's resources, or the source
/// tree under `tauri dev`. `MIDIMARBLE_MODELS` and `MIDIMARBLE_ONNXRUNTIME` point elsewhere for tests.
fn helper_paths(app: &AppHandle) -> Result<HelperPaths, String> {
    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    let resources = app.path().resource_dir().map_err(|error| error.to_string())?;
    let is_bundle = resources.components().any(|part| part.as_os_str().to_string_lossy().ends_with(".app"));
    let source_tree = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources");
    let from_source = cfg!(debug_assertions) && !is_bundle;
    let models = match std::env::var(MODELS_VARIABLE) {
        Ok(path) if !path.is_empty() => PathBuf::from(path),
        _ => app.path().app_data_dir().map_err(|error| error.to_string())?.join("models"),
    };
    let runtime = match std::env::var(RUNTIME_VARIABLE) {
        Ok(path) if !path.is_empty() => PathBuf::from(path),
        _ => executable.parent().map(|folder| folder.join("../Frameworks/libonnxruntime.dylib")).ok_or("The app's folder can't be found")?,
    };
    let basic_pitch = if from_source { source_tree.join("basic-pitch/nmp.onnx") } else { resources.join("basic-pitch/nmp.onnx") };
    return Ok(HelperPaths { executable, models, runtime, basic_pitch });
}
