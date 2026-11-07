//! The window as a Mac document: which file it shows and whether that's edited, files opened from Finder, recent files, and
//! asking before unsaved work is lost. The front end owns the project and says what's true; this end talks to the system.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult};
use tauri_specta::Event;

use super::menu;
use super::window::AppWindow;
use crate::modules::project::access::FileAccess;
use crate::modules::project::recovery::RecoveryStore;

const RECENT_FILE: &str = "recent-projects.json";
const RECENT_LIMIT: usize = 10;
const RECOVERY_FOLDER: &str = "recovery";

#[derive(Default)]
pub struct DocumentState {
    /// Files asked for before the front end could take them, such as the one Finder launched the app with
    pending: Mutex<Vec<PathBuf>>,
    is_front_end_ready: AtomicBool,
    is_edited: AtomicBool,
    /// The person has answered, so the next close goes through
    is_closing: AtomicBool,
    recent: Mutex<Vec<PathBuf>>,
}

/// Open this file, from Finder or Open Recent. The front end asks about unsaved work first.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct OpenFileEvent {
    pub path: String,
}

/// The window was asked to close with unsaved work, so the front end asks what to do with it
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct CloseRequestEvent {}

/// A file to open when the app is launched with a path, as `yadori van.yadori`
static LAUNCH_FILE: Mutex<Option<PathBuf>> = Mutex::new(None);

pub fn set_launch_file(path: PathBuf) {
    if let Ok(mut file) = LAUNCH_FILE.lock() {
        *file = Some(path);
    }
}

pub fn take_launch_file(app: &AppHandle) {
    if let Some(path) = LAUNCH_FILE.lock().ok().and_then(|mut file| file.take()) {
        request_open(app, path);
    }
}

/// A file was asked for. It waits if the front end isn't there yet, and brings the window forward either way.
pub fn request_open(app: &AppHandle, path: PathBuf) {
    app.state::<FileAccess>().grant(&path);
    let state = app.state::<DocumentState>();
    if state.is_front_end_ready.load(Ordering::SeqCst) {
        let _ = OpenFileEvent { path: path.display().to_string() }.emit(app);
    } else if let Ok(mut pending) = state.pending.lock() {
        pending.push(path);
    }
    let _ = AppWindow::Main.show(app);
}

/// The window was asked to close. True when it should stay open for now, as the front end is asking about unsaved work.
pub fn holds_close(app: &AppHandle) -> bool {
    let state = app.state::<DocumentState>();
    if state.is_closing.load(Ordering::SeqCst) || !state.is_edited.load(Ordering::SeqCst) || !state.is_front_end_ready.load(Ordering::SeqCst) {
        return false;
    }
    let _ = CloseRequestEvent {}.emit(app);
    return true;
}

/// Quit, from the menu: the same question as closing the window
pub fn quit(app: &AppHandle) {
    if !holds_close(app) {
        app.exit(0);
    }
}

/// Debug builds only: what a test answers in place of a person, as `unsaved=cancel,replace=no`, so no test raises a dialog a
/// person could press. Set at all, every question that isn't listed gets its first harmless answer, and nothing reaches the
/// system's lists of recent files.
const TEST_ANSWERS_ENV: &str = "YADORI_TEST_ANSWERS";

pub fn is_under_test() -> bool {
    return cfg!(debug_assertions) && std::env::var_os(TEST_ANSWERS_ENV).is_some();
}

pub fn test_answer(question: &str) -> Option<String> {
    if !is_under_test() {
        return None;
    }
    let answers = std::env::var(TEST_ANSWERS_ENV).unwrap_or_default();
    let listed = answers.split(',').find_map(|pair| pair.split_once('=').filter(|(name, _)| *name == question).map(|(_, answer)| answer.to_string()));
    return Some(listed.unwrap_or_default());
}

/// Where copies of unsaved work wait. `YADORI_RECOVERY_DIR` overrides it, for tests.
pub fn recovery_store(app: &AppHandle) -> RecoveryStore {
    let folder = std::env::var_os("YADORI_RECOVERY_DIR").map(PathBuf::from).or_else(|| app.path().app_data_dir().ok().map(|dir| dir.join(RECOVERY_FOLDER)));
    return RecoveryStore::new(folder.unwrap_or_else(|| std::env::temp_dir().join("yadori-recovery")));
}

static TERMINATING_APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" fn should_hold_termination() -> bool {
    return TERMINATING_APP.get().is_some_and(holds_close);
}

/// Quit from the Dock and a system shutdown ask AppKit first, so they get the same question as the menu's Quit
pub fn hold_termination(app: &AppHandle) {
    let _ = TERMINATING_APP.set(app.clone());
    yadori_v2_macos::hold_termination(should_hold_termination);
}

// MARK: - Recent files

fn recent_file(app: &AppHandle) -> Option<PathBuf> {
    return app.path().app_data_dir().ok().map(|dir| dir.join(RECENT_FILE));
}

pub fn load_recent(app: &AppHandle) {
    let stored: Vec<PathBuf> = recent_file(app).and_then(|file| std::fs::read(file).ok()).and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
    if let Ok(mut recent) = app.state::<DocumentState>().recent.lock() {
        *recent = stored.into_iter().filter(|path| path.exists()).collect();
    }
    menu::refresh_recent(app);
}

pub fn recent_paths(app: &AppHandle) -> Vec<PathBuf> {
    return app.state::<DocumentState>().recent.lock().map(|recent| recent.clone()).unwrap_or_default();
}

fn store_recent(app: &AppHandle, recent: &[PathBuf]) {
    if let (Some(file), Ok(text)) = (recent_file(app), serde_json::to_vec_pretty(recent)) {
        if let Some(folder) = file.parent() {
            let _ = std::fs::create_dir_all(folder);
        }
        let _ = std::fs::write(file, text);
    }
}

pub fn note_recent(app: &AppHandle, path: &Path) {
    if is_under_test() {
        return;
    }
    let state = app.state::<DocumentState>();
    let Ok(mut recent) = state.recent.lock() else {
        return;
    };
    recent.retain(|other| other != path);
    recent.insert(0, path.to_path_buf());
    recent.truncate(RECENT_LIMIT);
    store_recent(app, &recent);
    drop(recent);
    menu::refresh_recent(app);
    yadori_v2_macos::note_recent_document(&path.display().to_string());
}

pub fn clear_recent(app: &AppHandle) {
    if let Ok(mut recent) = app.state::<DocumentState>().recent.lock() {
        recent.clear();
        store_recent(app, &recent);
    }
    menu::refresh_recent(app);
}

// MARK: - Commands

/// The front end is listening. Gives what was asked for while it wasn't, oldest first.
#[tauri::command]
#[specta::specta]
pub fn window_front_end_ready(app: AppHandle) -> Vec<String> {
    let state = app.state::<DocumentState>();
    state.is_front_end_ready.store(true, Ordering::SeqCst);
    return state.pending.lock().map(|mut pending| pending.drain(..).map(|path| path.display().to_string()).collect()).unwrap_or_default();
}

/// What the window shows: the title the system lists it by, the dot in its close button, and the file it stands for
#[tauri::command]
#[specta::specta]
pub fn window_set_document(app: AppHandle, name: String, path: Option<String>, is_edited: bool) {
    app.state::<DocumentState>().is_edited.store(is_edited, Ordering::SeqCst);
    let Some(window) = AppWindow::Main.get(&app) else {
        return;
    };
    let _ = window.set_title(&if is_edited { format!("{name} — Edited") } else { name });
    #[cfg(target_os = "macos")]
    if let Ok(pointer) = window.ns_window() {
        yadori_v2_macos::set_window_document(pointer, is_edited, path.as_deref().unwrap_or(""));
    }
    #[cfg(not(target_os = "macos"))]
    let _ = path;
}

#[tauri::command]
#[specta::specta]
pub fn window_note_recent(app: AppHandle, path: String) {
    if app.state::<FileAccess>().allows(Path::new(&path)) {
        note_recent(&app, Path::new(&path));
    }
}

/// Closes for good, once the person has said what to do with unsaved work
#[tauri::command]
#[specta::specta]
pub fn window_close(app: AppHandle) {
    app.state::<DocumentState>().is_closing.store(true, Ordering::SeqCst);
    if let Some(window) = AppWindow::Main.get(&app) {
        let _ = window.close();
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum UnsavedAnswer {
    Save,
    Discard,
    Cancel,
}

/// Asks what to do with unsaved work, as a Mac document app does
#[tauri::command]
#[specta::specta]
pub async fn window_ask_unsaved(app: AppHandle, name: String) -> UnsavedAnswer {
    if let Some(answer) = test_answer("unsaved") {
        return match answer.as_str() {
            "save" => UnsavedAnswer::Save,
            "discard" => UnsavedAnswer::Discard,
            _ => UnsavedAnswer::Cancel,
        };
    }
    let answer = app
        .dialog()
        .message("Your changes will be lost if you don't save them.")
        .title(format!("Do you want to save the changes you made to “{name}”?"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNoCancelCustom("Save".to_string(), "Don't Save".to_string(), "Cancel".to_string()))
        .blocking_show_with_result();
    return match answer {
        MessageDialogResult::Yes => UnsavedAnswer::Save,
        MessageDialogResult::No => UnsavedAnswer::Discard,
        MessageDialogResult::Custom(text) if text == "Save" => UnsavedAnswer::Save,
        MessageDialogResult::Custom(text) if text == "Don't Save" => UnsavedAnswer::Discard,
        _ => UnsavedAnswer::Cancel,
    };
}

/// Says a file couldn't be opened or saved, and why
#[tauri::command]
#[specta::specta]
pub async fn window_show_error(app: AppHandle, title: String, message: String) {
    if is_under_test() {
        eprintln!("{title}: {message}");
        return;
    }
    app.dialog().message(message).title(title).kind(MessageDialogKind::Error).blocking_show();
}

/// A file can name any link, so only a plain web address goes to the system: any other scheme could start another app
fn is_web_link(link: &str) -> bool {
    let lower = link.to_ascii_lowercase();
    let rest = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://"));
    return rest.is_some_and(|rest| !rest.is_empty() && !rest.starts_with('/')) && !link.chars().any(|c| c.is_whitespace() || c.is_control());
}

/// Opens a link from a part or a source in the person's browser
#[tauri::command]
#[specta::specta]
pub fn window_open_link(link: String) -> bool {
    return is_web_link(&link) && yadori_v2_macos::open_link(&link);
}

/// Whether the window has a material behind the web view, so the sidebar can show it
#[tauri::command]
#[specta::specta]
pub fn window_has_material() -> bool {
    return AppWindow::has_material();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_plain_web_address_is_a_link() {
        for link in ["https://example.com/a?b=c#d", "http://example.com", "HTTPS://EXAMPLE.COM"] {
            assert!(is_web_link(link), "{link}");
        }
        for link in ["javascript:alert(1)", "file:///etc/passwd", "ftp://example.com", "tel:123", "x-apple.systempreferences:com.apple", "https://", "https:///x", "https://a b", "https://a\nb", " https://a", "data:text/html,x", "vbscript:x", ""] {
            assert!(!is_web_link(link), "{link}");
        }
    }
}
