//! The menu bar. Every item here is real: choosing a custom one emits a `menu-command-event` with its ID, and the front
//! end runs it. AppKit handles the predefined ones, and the Agent menu handles its own.

use crate::environment::configs::app::AppConfig;
use crate::modules::mcp::agent_menu;
use serde::{Deserialize, Serialize};
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Wry};
use tauri_specta::Event;

const CUSTOM_ITEMS: [&str; 6] = ["project.new", "project.open", "project.save", "project.save-as", "edit.undo", "edit.redo"];

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct MenuCommandEvent {
    pub id: String,
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let name = AppConfig::app_name();
    let about = AboutMetadata {
        name: Some(name.to_string()),
        ..AboutMetadata::default()
    };
    let app_menu = Submenu::with_items(
        app,
        name,
        true,
        &[
            &PredefinedMenuItem::about(app, Some(&format!("About {name}")), Some(about))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &MenuItem::with_id(app, "project.new", "New", true, Some("CmdOrCtrl+N"))?,
            &MenuItem::with_id(app, "project.open", "Open…", true, Some("CmdOrCtrl+O"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "project.save", "Save", true, Some("CmdOrCtrl+S"))?,
            &MenuItem::with_id(app, "project.save-as", "Save As…", true, Some("CmdOrCtrl+Shift+S"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &MenuItem::with_id(app, "edit.undo", "Undo", true, Some("CmdOrCtrl+Z"))?,
            &MenuItem::with_id(app, "edit.redo", "Redo", true, Some("CmdOrCtrl+Shift+Z"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let window = Submenu::with_items(app, "Window", true, &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?, &PredefinedMenuItem::fullscreen(app, None)?])?;
    let agent = agent_menu::build(app)?;
    let menu = Menu::with_items(app, &[&app_menu, &file, &edit, &agent, &window])?;
    #[cfg(target_os = "macos")]
    window.set_as_windows_menu_for_nsapp()?;
    return Ok(menu);
}

pub fn on_menu_event(app: &AppHandle, id: &str) {
    if agent_menu::on_menu_event(app, id) {
        return;
    }
    if CUSTOM_ITEMS.contains(&id) {
        let _ = MenuCommandEvent { id: id.to_string() }.emit(app);
    }
}
