//! The menu bar. Every item here is real: choosing a custom one emits a `menu-command-event` with its ID, and the front
//! end runs it. AppKit handles the predefined ones, and the Agent menu handles its own. Its keys are real accelerators. The web
//! view hears a key first and takes it when it acts on it, and a menu only sees what the web view left, so a key runs one thing.
//! A key that also types a character steps aside entirely while a field has the keyboard: its item is disabled then, and a disabled
//! item takes no key, so nothing that's typed can ever be swallowed, however the system routes it.

use super::document;
use crate::environment::configs::app::AppConfig;
use crate::modules::mcp::agent_menu;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, Wry};
use tauri_specta::Event;

const CUSTOM_ITEMS: [&str; 37] = [
    "project.new",
    "project.open",
    "project.save",
    "project.save-as",
    "project.revert",
    "edit.undo",
    "edit.redo",
    "edit.select-all",
    "edit.duplicate",
    "arrange.group",
    "arrange.ungroup",
    "arrange.frame-selection",
    "arrange.forward",
    "arrange.backward",
    "arrange.front",
    "arrange.back",
    "arrange.rotate",
    "arrange.align-left",
    "arrange.align-center-x",
    "arrange.align-right",
    "arrange.align-top",
    "arrange.align-center-y",
    "arrange.align-bottom",
    "arrange.distribute-x",
    "arrange.distribute-y",
    "view.zoom-in",
    "view.zoom-out",
    "view.zoom-100",
    "view.zoom-fit",
    "view.zoom-selection",
    "view.hide-panels",
    "view.rulers",
    "view.checks",
    "view.simulate",
    "view.parts-list",
    "help.shortcuts",
    "help.guide",
];

const RECENT_PREFIX: &str = "recent:";
const RECENT_CLEAR: &str = "recent.clear";
const QUIT: &str = "app.quit";

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct MenuCommandEvent {
    pub id: String,
}

/// What's possible now, from the front end, which knows the document and the selection
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MenuState {
    pub undo_label: Option<String>,
    pub redo_label: Option<String>,
    pub can_undo: bool,
    pub can_redo: bool,
    pub can_revert: bool,
    /// A canvas is showing, as opposed to the parts list
    pub is_on_canvas: bool,
    /// A field has the keyboard, so a key that types a character is the field's
    pub is_typing: bool,
    pub has_selection: bool,
    /// More than one thing is selected, so it can be grouped
    pub can_group: bool,
    /// Three or more are selected, so they can be spread evenly
    pub can_distribute: bool,
    /// What's selected sits in a group
    pub can_ungroup: bool,
    /// A part is selected, so it can change places in the stack and turn
    pub has_part: bool,
    pub is_simulating: bool,
    pub are_panels_hidden: bool,
}

/// The items whose state follows the document, and the submenu that lists recent files
pub struct MenuHandles {
    items: HashMap<&'static str, MenuItem<Wry>>,
    recent: Submenu<Wry>,
}

fn item(app: &AppHandle, items: &mut HashMap<&'static str, MenuItem<Wry>>, id: &'static str, title: &str, keys: Option<&str>) -> tauri::Result<MenuItem<Wry>> {
    let made = MenuItem::with_id(app, id, title, true, keys)?;
    items.insert(id, made.clone());
    return Ok(made);
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let name = AppConfig::app_name();
    let about = AboutMetadata {
        name: Some(name.to_string()),
        ..AboutMetadata::default()
    };
    let mut items = HashMap::new();
    let items = &mut items;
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
            // Not the system's own item, which quits with no chance to ask about unsaved work
            &MenuItem::with_id(app, QUIT, format!("Quit {name}"), true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    let recent = Submenu::new(app, "Open Recent", true)?;
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &item(app, items, "project.new", "New", Some("CmdOrCtrl+N"))?,
            &item(app, items, "project.open", "Open…", Some("CmdOrCtrl+O"))?,
            &recent,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
            &item(app, items, "project.save", "Save", Some("CmdOrCtrl+S"))?,
            &item(app, items, "project.save-as", "Save As…", Some("CmdOrCtrl+Shift+S"))?,
            &item(app, items, "project.revert", "Revert to Saved", None)?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &item(app, items, "edit.undo", "Undo", Some("CmdOrCtrl+Z"))?,
            &item(app, items, "edit.redo", "Redo", Some("CmdOrCtrl+Shift+Z"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &item(app, items, "edit.select-all", "Select All", Some("CmdOrCtrl+A"))?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, items, "edit.duplicate", "Duplicate", Some("CmdOrCtrl+D"))?,
        ],
    )?;
    let arrange = Submenu::with_items(
        app,
        "Arrange",
        true,
        &[
            &item(app, items, "arrange.front", "Bring to Front", Some("CmdOrCtrl+Alt+]"))?,
            &item(app, items, "arrange.forward", "Bring Forward", Some("CmdOrCtrl+]"))?,
            &item(app, items, "arrange.backward", "Send Backward", Some("CmdOrCtrl+["))?,
            &item(app, items, "arrange.back", "Send to Back", Some("CmdOrCtrl+Alt+["))?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, items, "arrange.rotate", "Rotate", Some("Shift+R"))?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, items, "arrange.align-left", "Align Left", Some("Alt+A"))?,
            &item(app, items, "arrange.align-center-x", "Align Horizontal Centers", Some("Alt+H"))?,
            &item(app, items, "arrange.align-right", "Align Right", Some("Alt+D"))?,
            &item(app, items, "arrange.align-top", "Align Top", Some("Alt+W"))?,
            &item(app, items, "arrange.align-center-y", "Align Vertical Centers", Some("Alt+V"))?,
            &item(app, items, "arrange.align-bottom", "Align Bottom", Some("Alt+S"))?,
            &item(app, items, "arrange.distribute-x", "Distribute Horizontally", Some("Ctrl+Alt+H"))?,
            &item(app, items, "arrange.distribute-y", "Distribute Vertically", Some("Ctrl+Alt+V"))?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, items, "arrange.group", "Group", Some("CmdOrCtrl+G"))?,
            &item(app, items, "arrange.ungroup", "Ungroup", Some("CmdOrCtrl+Shift+G"))?,
            &item(app, items, "arrange.frame-selection", "Frame Selection", Some("CmdOrCtrl+Alt+G"))?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &item(app, items, "view.parts-list", "Parts List", Some("CmdOrCtrl+1"))?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, items, "view.zoom-in", "Zoom In", Some("CmdOrCtrl+="))?,
            &item(app, items, "view.zoom-out", "Zoom Out", Some("CmdOrCtrl+-"))?,
            &item(app, items, "view.zoom-100", "Actual Size", Some("CmdOrCtrl+0"))?,
            &item(app, items, "view.zoom-fit", "Zoom to Fit", Some("Shift+1"))?,
            &item(app, items, "view.zoom-selection", "Zoom to Selection", Some("Shift+2"))?,
            &PredefinedMenuItem::separator(app)?,
            &item(app, items, "view.hide-panels", "Hide Panels", Some("CmdOrCtrl+\\"))?,
            &item(app, items, "view.rulers", "Rulers", Some("Alt+R"))?,
            &item(app, items, "view.checks", "Checks", Some("C"))?,
            &item(app, items, "view.simulate", "Simulate", Some("S"))?,
        ],
    )?;
    let help = Submenu::with_items(
        app,
        "Help",
        true,
        &[
            &item(app, items, "help.shortcuts", "Keyboard Shortcuts", Some("Shift+/"))?,
            &item(app, items, "help.guide", "Guide", None)?,
        ],
    )?;
    let window = Submenu::with_items(app, "Window", true, &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?, &PredefinedMenuItem::fullscreen(app, None)?])?;
    let agent = agent_menu::build(app)?;
    let menu = Menu::with_items(app, &[&app_menu, &file, &edit, &arrange, &view, &agent, &window, &help])?;
    #[cfg(target_os = "macos")]
    window.set_as_windows_menu_for_nsapp()?;
    #[cfg(target_os = "macos")]
    help.set_as_help_menu_for_nsapp()?;
    let handles = MenuHandles { items: std::mem::take(items), recent };
    app.manage(handles);
    return Ok(menu);
}

/// Lists recent files by name, as Open Recent does
pub fn refresh_recent(app: &AppHandle) {
    let handles = app.state::<MenuHandles>();
    let submenu = &handles.recent;
    if let Ok(old) = submenu.items() {
        for one in &old {
            let _ = submenu.remove(one);
        }
    }
    let paths = document::recent_paths(app);
    for (index, path) in paths.iter().enumerate() {
        let title = path.file_stem().map_or_else(|| path.display().to_string(), |stem| stem.to_string_lossy().to_string());
        if let Ok(entry) = MenuItem::with_id(app, format!("{RECENT_PREFIX}{index}"), title, true, None::<&str>) {
            let _ = submenu.append(&entry);
        }
    }
    if let Ok(separator) = PredefinedMenuItem::separator(app) {
        if !paths.is_empty() {
            let _ = submenu.append(&separator);
        }
    }
    if let Ok(clear) = MenuItem::with_id(app, RECENT_CLEAR, "Clear Menu", !paths.is_empty(), None::<&str>) {
        let _ = submenu.append(&clear);
    }
}

/// Sets what can be chosen now, and what Undo and Redo would undo and redo
#[tauri::command]
#[specta::specta]
pub fn menu_set_state(app: AppHandle, state: MenuState) {
    let handles = app.state::<MenuHandles>();
    let set = |id: &str, is_enabled: bool| {
        if let Some(found) = handles.items.get(id) {
            let _ = found.set_enabled(is_enabled);
        }
    };
    let title = |id: &str, text: String| {
        if let Some(found) = handles.items.get(id) {
            let _ = found.set_text(text);
        }
    };
    let is_free = !state.is_typing;
    set("edit.undo", state.can_undo);
    set("edit.redo", state.can_redo);
    title("edit.undo", state.undo_label.map_or_else(|| "Undo".to_string(), |label| format!("Undo {label}")));
    title("edit.redo", state.redo_label.map_or_else(|| "Redo".to_string(), |label| format!("Redo {label}")));
    set("project.revert", state.can_revert);
    set("edit.duplicate", state.has_selection);
    for id in ["arrange.front", "arrange.forward", "arrange.backward", "arrange.back", "arrange.rotate"] {
        set(id, state.has_part);
    }
    set("arrange.rotate", state.has_part && is_free);
    set("arrange.group", state.can_group);
    for id in ["arrange.align-left", "arrange.align-center-x", "arrange.align-right", "arrange.align-top", "arrange.align-center-y", "arrange.align-bottom"] {
        set(id, state.is_on_canvas && state.can_group && is_free);
    }
    for id in ["arrange.distribute-x", "arrange.distribute-y"] {
        set(id, state.is_on_canvas && state.can_distribute);
    }
    set("view.rulers", state.is_on_canvas && is_free);
    set("arrange.ungroup", state.can_ungroup);
    set("arrange.frame-selection", state.has_selection);
    for id in ["view.zoom-in", "view.zoom-out", "view.zoom-100"] {
        set(id, state.is_on_canvas);
    }
    set("view.zoom-fit", state.is_on_canvas && is_free);
    set("view.zoom-selection", state.is_on_canvas && state.has_selection && is_free);
    for id in ["view.checks", "view.simulate", "help.shortcuts"] {
        set(id, is_free);
    }
    title("view.simulate", if state.is_simulating { "Stop Simulating".to_string() } else { "Simulate".to_string() });
    title("view.hide-panels", if state.are_panels_hidden { "Show Panels".to_string() } else { "Hide Panels".to_string() });
}

pub fn on_menu_event(app: &AppHandle, id: &str) {
    if agent_menu::on_menu_event(app, id) {
        return;
    }
    if id == QUIT {
        document::quit(app);
    } else if id == RECENT_CLEAR {
        document::clear_recent(app);
    } else if let Some(index) = id.strip_prefix(RECENT_PREFIX).and_then(|index| index.parse::<usize>().ok()) {
        if let Some(path) = document::recent_paths(app).get(index) {
            document::request_open(app, path.clone());
        }
    } else if CUSTOM_ITEMS.contains(&id) {
        let _ = MenuCommandEvent { id: id.to_string() }.emit(app);
    }
}
