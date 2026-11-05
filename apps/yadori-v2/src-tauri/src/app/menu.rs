//! The menu bar. Every item here is real: choosing a custom one emits a `menu-command-event` with its ID, and the front
//! end runs it. AppKit handles the predefined ones, and the Agent menu handles its own.

use crate::environment::configs::app::AppConfig;
use crate::modules::mcp::agent_menu;
use serde::{Deserialize, Serialize};
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Wry};
use tauri_specta::Event;

const CUSTOM_ITEMS: [&str; 21] = [
    "project.new",
    "project.open",
    "project.save",
    "project.save-as",
    "edit.undo",
    "edit.redo",
    "edit.select-all",
    "edit.duplicate",
    "edit.group",
    "edit.ungroup",
    "edit.frame-selection",
    "view.zoom-in",
    "view.zoom-out",
    "view.zoom-100",
    "view.zoom-fit",
    "view.zoom-selection",
    "view.hide-panels",
    "view.checks",
    "view.simulate",
    "help.shortcuts",
    "help.guide",
];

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
            &MenuItem::with_id(app, "edit.select-all", "Select All", true, Some("CmdOrCtrl+A"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "edit.duplicate", "Duplicate", true, Some("CmdOrCtrl+D"))?,
            &MenuItem::with_id(app, "edit.group", "Group", true, Some("CmdOrCtrl+G"))?,
            &MenuItem::with_id(app, "edit.ungroup", "Ungroup", true, Some("CmdOrCtrl+Shift+G"))?,
            &MenuItem::with_id(app, "edit.frame-selection", "Frame Selection", true, Some("CmdOrCtrl+Alt+G"))?,
        ],
    )?;
    // Keys with no modifier are named in the title, as an accelerator would take them from text fields
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &MenuItem::with_id(app, "view.zoom-in", "Zoom In", true, Some("CmdOrCtrl+="))?,
            &MenuItem::with_id(app, "view.zoom-out", "Zoom Out", true, Some("CmdOrCtrl+-"))?,
            &MenuItem::with_id(app, "view.zoom-100", "Actual Size", true, Some("CmdOrCtrl+0"))?,
            &MenuItem::with_id(app, "view.zoom-fit", "Zoom to Fit  (⇧1)", true, None::<&str>)?,
            &MenuItem::with_id(app, "view.zoom-selection", "Zoom to Selection  (⇧2)", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "view.hide-panels", "Hide Panels", true, Some("CmdOrCtrl+\\"))?,
            &MenuItem::with_id(app, "view.checks", "Checks List  (C)", true, None::<&str>)?,
            &MenuItem::with_id(app, "view.simulate", "Simulate  (S)", true, None::<&str>)?,
        ],
    )?;
    let help = Submenu::with_items(
        app,
        "Help",
        true,
        &[
            &MenuItem::with_id(app, "help.shortcuts", "Keyboard Shortcuts  (?)", true, None::<&str>)?,
            &MenuItem::with_id(app, "help.guide", "Guide", true, None::<&str>)?,
        ],
    )?;
    let window = Submenu::with_items(app, "Window", true, &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?, &PredefinedMenuItem::fullscreen(app, None)?])?;
    let agent = agent_menu::build(app)?;
    let menu = Menu::with_items(app, &[&app_menu, &file, &edit, &view, &agent, &window, &help])?;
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
