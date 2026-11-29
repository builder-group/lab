//! The native app menu, and Finder access for the window's context menus.
//!
//! Items that act inside the window are sent to it as an `app-menu` event with the command's id, see
//! `src/environment/native.ts`. Their accelerators own the shortcuts in the app; only the browser build reads
//! them from keydown, see `ShellCx`. ⌘W closes the current tab, like Notion, and ⇧⌘W the window.

use crate::common::KiokuError;
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use tauri::menu::{CheckMenuItem, Menu, MenuBuilder, MenuEvent, MenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_specta::Event;

/// An app menu item that acts in the window, sent to it as an `app-menu` event
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "snake_case")]
pub enum AppMenu {
    NewPage,
    NewTab,
    OpenToday,
    Search,
    SaveVersion,
    CloseTab,
    ReopenClosedTab,
    ToggleSidebar,
    ShowChanges,
    NextTab,
    PreviousTab,
    /// Switches pages between the Milkdown editor and the kernel, see `NEW_EDITOR`
    UseNewEditor,
}

/// Commands the window runs, with their menu id, label and shortcut
const WINDOW_COMMANDS: [(AppMenu, &str, &str, Option<&str>); 11] = [
    (
        AppMenu::NewPage,
        "new_page",
        "New Page",
        Some("CmdOrCtrl+N"),
    ),
    (AppMenu::NewTab, "new_tab", "New Tab", Some("CmdOrCtrl+T")),
    (
        AppMenu::OpenToday,
        "open_today",
        "Open Today's Page",
        Some("CmdOrCtrl+J"),
    ),
    (AppMenu::Search, "search", "Search…", Some("CmdOrCtrl+K")),
    (
        AppMenu::SaveVersion,
        "save_version",
        "Save Version",
        Some("CmdOrCtrl+S"),
    ),
    (
        AppMenu::CloseTab,
        "close_tab",
        "Close Tab",
        Some("CmdOrCtrl+W"),
    ),
    (
        AppMenu::ReopenClosedTab,
        "reopen_closed_tab",
        "Reopen Closed Tab",
        Some("CmdOrCtrl+Shift+T"),
    ),
    (
        AppMenu::ToggleSidebar,
        "toggle_sidebar",
        "Toggle Sidebar",
        Some("CmdOrCtrl+Backslash"),
    ),
    (
        AppMenu::ShowChanges,
        "show_changes",
        "Source Control",
        Some("CmdOrCtrl+Shift+G"),
    ),
    (
        AppMenu::NextTab,
        "next_tab",
        "Next Tab",
        Some("CmdOrCtrl+Shift+BracketRight"),
    ),
    (
        AppMenu::PreviousTab,
        "previous_tab",
        "Previous Tab",
        Some("CmdOrCtrl+Shift+BracketLeft"),
    ),
];

const CLOSE_WINDOW: &str = "close_window";
// TODO: Remove the item, `NEW_EDITOR_ITEM` and `check_new_editor` once the kernel replaces Milkdown. The window keeps
// the choice per device and sets the check mark, see `src/modules/editor/flag.ts`.
const NEW_EDITOR: &str = "use_new_editor";
const QUIT: &str = "quit";

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let item = |id: &str| -> tauri::Result<MenuItem<Wry>> {
        let (_, id, label, shortcut) = WINDOW_COMMANDS
            .iter()
            .find(|(_, item, _, _)| *item == id)
            .copied()
            .expect("menu command is listed in WINDOW_COMMANDS");
        return MenuItem::with_id(app, id, label, true, shortcut);
    };

    let app_menu = SubmenuBuilder::new(app, "Kioku")
        .about(None)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        // Kioku's own, so quitting waits for the window to write its typing, see `closing.rs`
        .item(&MenuItem::with_id(
            app,
            QUIT,
            "Quit Kioku",
            true,
            Some("CmdOrCtrl+Q"),
        )?)
        .build()?;
    let close_window = MenuItem::with_id(
        app,
        CLOSE_WINDOW,
        "Close Window",
        true,
        Some("CmdOrCtrl+Shift+W"),
    )?;
    let file_menu = SubmenuBuilder::new(app, "File")
        .item(&item("new_page")?)
        .item(&item("new_tab")?)
        .item(&item("open_today")?)
        .item(&item("search")?)
        .separator()
        .item(&item("save_version")?)
        .separator()
        .item(&item("close_tab")?)
        .item(&close_window)
        .item(&item("reopen_closed_tab")?)
        .build()?;
    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let new_editor =
        CheckMenuItem::with_id(app, NEW_EDITOR, "Use New Editor", true, false, None::<&str>)?;
    *NEW_EDITOR_ITEM.lock().unwrap_or_else(|e| e.into_inner()) = Some(new_editor.clone());
    let view_menu = SubmenuBuilder::new(app, "View")
        .item(&item("toggle_sidebar")?)
        .item(&item("show_changes")?)
        .separator()
        .item(&new_editor)
        .separator()
        .fullscreen()
        .build()?;
    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .item(&item("previous_tab")?)
        .item(&item("next_tab")?)
        .separator()
        .bring_all_to_front()
        .build()?;
    // Lets macOS list the open windows in it
    #[cfg(target_os = "macos")]
    window_menu.set_as_windows_menu_for_nsapp()?;

    return MenuBuilder::new(app)
        .items(&[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu])
        .build();
}

pub fn handle_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    if id == QUIT {
        crate::app::closing::quit(app);
        return;
    }
    if id == CLOSE_WINDOW {
        let focused = app
            .webview_windows()
            .into_values()
            .find(|window| window.is_focused().unwrap_or(false));
        if let Some(window) = focused {
            let _ = window.close();
        }
        return;
    }
    if id == NEW_EDITOR {
        let _ = app.emit(AppMenu::NAME, AppMenu::UseNewEditor);
        return;
    }
    if let Some((command, _, _, _)) = WINDOW_COMMANDS.iter().find(|(_, item, _, _)| *item == id) {
        let _ = app.emit(AppMenu::NAME, command);
    }
}

/// The View menu's Use New Editor item, whose check mark the window sets
static NEW_EDITOR_ITEM: Mutex<Option<CheckMenuItem<Wry>>> = Mutex::new(None);

/// Shows in the View menu whether pages open in the new editor
#[tauri::command]
#[specta::specta]
pub fn check_new_editor(is_checked: bool) -> Result<(), KiokuError> {
    let item = NEW_EDITOR_ITEM
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    if let Some(item) = item {
        item.set_checked(is_checked).map_err(|e| e.to_string())?;
    }
    return Ok(());
}

/// Shows a file or folder selected in a Finder window
#[tauri::command]
#[specta::specta]
pub fn reveal_in_finder(path: String) -> Result<(), KiokuError> {
    let path = Path::new(&path);
    if !path.is_absolute() || !path.exists() {
        return Err(KiokuError::not_found(format!(
            "{} doesn't exist",
            path.display()
        )));
    }
    let status = std::process::Command::new("open")
        .arg("-R")
        .arg(path)
        .status()
        .map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(format!("Finder couldn't show {}", path.display()).into());
    }
    return Ok(());
}

/// Opens a link from a url, email or phone property with the system's default app
#[tauri::command]
#[specta::specta]
pub fn open_url(url: String) -> Result<(), KiokuError> {
    let allowed = ["https://", "http://", "mailto:", "tel:"];
    if !allowed.iter().any(|scheme| url.starts_with(scheme)) {
        return Err(KiokuError::invalid(format!(
            "{url} isn't a web, email or phone link"
        )));
    }
    let status = std::process::Command::new("open")
        .arg(&url)
        .status()
        .map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(format!("Couldn't open {url}").into());
    }
    return Ok(());
}
