//! The native app menu, and Finder access for the window's context menus.
//!
//! Items that act inside the window are sent to it as an `app-menu` event with the command's id, see
//! `src/environment/native.ts`. Their accelerators own the shortcuts in the app; only the browser build reads
//! them from keydown, see `ShellCx`. ⌘W closes the current tab, like Notion, and ⇧⌘W the window. View's toggles say
//! what they do by what the window shows, as Mac apps say Show Sidebar or Hide Sidebar: the window tells the menu, see
//! `set_menu_state`, and Full Screen follows the window's own state.

use crate::common::KiokuError;
use crate::environment::configs::app::APP_NAME;
use crate::environment::log;
use crate::environment::workspace;
use crate::modules::files;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::OnceLock;
use tauri::menu::{Menu, MenuBuilder, MenuEvent, MenuItem, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, Window, Wry};
use tauri_specta::Event;

/// An app menu item that acts in the window, sent to it as an `app-menu` event
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "snake_case")]
pub enum AppMenu {
    NewPage,
    NewTab,
    Search,
    SaveVersion,
    CloseTab,
    ReopenClosedTab,
    ToggleSidebar,
    ShowChanges,
    TogglePagePanel,
    ToggleTextMode,
    NextTab,
    PreviousTab,
    OpenSettings,
    CloseWorkspace,
    Find,
    ShowShortcuts,
}

/// A menu item's shortcut: ⌘, with ⇧ when `shift` is set, and the key at `code`, named as `KeyboardEvent.code`
/// names it, which an accelerator takes too
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
pub struct MenuShortcut {
    pub command: AppMenu,
    pub code: &'static str,
    pub shift: bool,
}

/// Commands the window runs, with their menu id, label and shortcut
const WINDOW_COMMANDS: [(AppMenu, &str, &str, &str, bool); 13] = [
    (AppMenu::NewPage, "new_page", "New Page", "KeyN", false),
    (AppMenu::NewTab, "new_tab", "New Tab", "KeyT", false),
    (AppMenu::Search, "search", "Search…", "KeyK", false),
    (
        AppMenu::SaveVersion,
        "save_version",
        "Save Version",
        "KeyS",
        false,
    ),
    (AppMenu::CloseTab, "close_tab", "Close Tab", "KeyW", false),
    (
        AppMenu::ReopenClosedTab,
        "reopen_closed_tab",
        "Reopen Closed Tab",
        "KeyT",
        true,
    ),
    // View's toggles are worded by state, see `toggle_label`
    (
        AppMenu::ToggleSidebar,
        "toggle_sidebar",
        "Hide Sidebar",
        "Backslash",
        false,
    ),
    (
        AppMenu::ShowChanges,
        "show_changes",
        "Source Control",
        "KeyG",
        true,
    ),
    (
        AppMenu::TogglePagePanel,
        "toggle_page_panel",
        "Show Page Info",
        "KeyI",
        true,
    ),
    // ⇧⌘\, since ⌘\ toggles the sidebar, as in Notion
    (
        AppMenu::ToggleTextMode,
        "toggle_text_mode",
        "Edit as Markdown",
        "Backslash",
        true,
    ),
    (
        AppMenu::NextTab,
        "next_tab",
        "Next Tab",
        "BracketRight",
        true,
    ),
    (
        AppMenu::PreviousTab,
        "previous_tab",
        "Previous Tab",
        "BracketLeft",
        true,
    ),
    (
        AppMenu::OpenSettings,
        "open_settings",
        "Settings…",
        "Comma",
        false,
    ),
];

/// Commands the window runs whose key, if any, the browser build doesn't read from keydown, with their menu id, label
/// and accelerator: closing the workspace is rare, releasing its folder, so it has no key to press by mistake; ⌘F is
/// the page's own, which takes it before the menu, see `PageView`; and Help's Keyboard Shortcuts has none, as on Mac
const MENU_ONLY_COMMANDS: [(AppMenu, &str, &str, Option<&str>); 3] = [
    (
        AppMenu::CloseWorkspace,
        "close_workspace",
        "Close Workspace",
        None,
    ),
    (AppMenu::Find, "find", "Find…", Some("CmdOrCtrl+F")),
    (
        AppMenu::ShowShortcuts,
        "show_shortcuts",
        "Keyboard Shortcuts",
        None,
    ),
];

/// What the window shows, which View's toggles and Find follow, see `set_menu_state`
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MenuState {
    pub is_sidebar_shown: bool,
    pub is_page_panel_shown: bool,
    /// Whether the page or database in front shows as its file's text
    pub is_text_mode: bool,
    /// Whether a database is in front, whose file is YAML
    pub is_database: bool,
    /// Whether a page in front can find in its text
    pub can_find: bool,
}

/// The menu items that change with the window: View's toggles by id, Find and Full Screen
struct ChangingItems {
    toggles: Vec<(&'static str, MenuItem<Wry>)>,
    find: MenuItem<Wry>,
    full_screen: PredefinedMenuItem<Wry>,
}

static CHANGING_ITEMS: OnceLock<ChangingItems> = OnceLock::new();

/// What View's toggle `id` says while the window shows `state`, as Mac apps say Show or Hide rather than Toggle
fn toggle_label(id: &str, state: &MenuState) -> Option<&'static str> {
    return match id {
        "toggle_sidebar" => Some(if state.is_sidebar_shown {
            "Hide Sidebar"
        } else {
            "Show Sidebar"
        }),
        "toggle_page_panel" => Some(if state.is_page_panel_shown {
            "Hide Page Info"
        } else {
            "Show Page Info"
        }),
        "toggle_text_mode" => Some(if state.is_text_mode {
            "Edit as Page"
        } else if state.is_database {
            "Edit as YAML"
        } else {
            "Edit as Markdown"
        }),
        _ => None,
    };
}

/// Words View's toggles by what the window shows and turns Find on where a page can find, as the window reports it
/// whenever one of those changes. Nothing outside the app, such as in the dev bridge, which has no menu.
#[tauri::command]
#[specta::specta]
pub fn set_menu_state(state: MenuState) -> Result<(), KiokuError> {
    let Some(items) = CHANGING_ITEMS.get() else {
        return Ok(());
    };
    for (id, item) in &items.toggles {
        if let Some(label) = toggle_label(id, &state) {
            item.set_text(label).map_err(|e| e.to_string())?;
        }
    }
    items
        .find
        .set_enabled(state.can_find)
        .map_err(|e| e.to_string())?;
    return Ok(());
}

// Whether the window was full screen when Full Screen's words last changed: 0 not yet known, 1 no, 2 yes
static FULL_SCREEN: AtomicU8 = AtomicU8::new(0);

/// Words View's Full Screen by the window's state, Enter or Exit, as it resizes into or out of full screen
pub fn follow_full_screen(window: &Window) {
    let (Some(items), Ok(is_full)) = (CHANGING_ITEMS.get(), window.is_fullscreen()) else {
        return;
    };
    let known = if is_full { 2 } else { 1 };
    if FULL_SCREEN.swap(known, Ordering::Relaxed) != known {
        let _ = items.full_screen.set_text(if is_full {
            "Exit Full Screen"
        } else {
            "Enter Full Screen"
        });
    }
}

/// The shortcuts of the items that act in the window, for the browser build, which reads them from keydown since it
/// has no app menu
pub fn shortcuts() -> Vec<MenuShortcut> {
    return WINDOW_COMMANDS
        .iter()
        .map(|&(command, _, _, code, shift)| MenuShortcut {
            command,
            code,
            shift,
        })
        .collect();
}

const CLOSE_WINDOW: &str = "close_window";
const QUIT: &str = "quit";
const REVEAL_LOGS: &str = "reveal_logs";

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let item = |id: &str| -> tauri::Result<MenuItem<Wry>> {
        let (_, id, label, code, shift) = WINDOW_COMMANDS
            .iter()
            .find(|(_, item, _, _, _)| *item == id)
            .copied()
            .expect("menu command is listed in WINDOW_COMMANDS");
        let shortcut = format!("CmdOrCtrl+{}{code}", if shift { "Shift+" } else { "" });
        return MenuItem::with_id(app, id, label, true, Some(shortcut));
    };
    let menu_only = |id: &str| -> tauri::Result<MenuItem<Wry>> {
        let (_, id, label, accelerator) = MENU_ONLY_COMMANDS
            .iter()
            .find(|(_, item, ..)| *item == id)
            .copied()
            .expect("menu command is listed in MENU_ONLY_COMMANDS");
        return MenuItem::with_id(app, id, label, true, accelerator);
    };
    let sidebar_toggle = item("toggle_sidebar")?;
    let page_panel_toggle = item("toggle_page_panel")?;
    let markdown_toggle = item("toggle_text_mode")?;
    let find = menu_only("find")?;
    let full_screen = PredefinedMenuItem::fullscreen(app, Some("Enter Full Screen"))?;

    let app_menu = SubmenuBuilder::new(app, APP_NAME)
        .about(None)
        .separator()
        .item(&item("open_settings")?)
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
            format!("Quit {}", APP_NAME),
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
        .item(&item("search")?)
        .separator()
        .item(&item("save_version")?)
        .separator()
        .item(&item("close_tab")?)
        .item(&close_window)
        .item(&item("reopen_closed_tab")?)
        .separator()
        .item(&menu_only("close_workspace")?)
        .build()?;
    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&find)
        .build()?;
    let view_menu = SubmenuBuilder::new(app, "View")
        .item(&sidebar_toggle)
        .item(&item("show_changes")?)
        .item(&page_panel_toggle)
        .item(&markdown_toggle)
        .separator()
        .item(&full_screen)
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
    let help_menu = SubmenuBuilder::new(app, "Help")
        .item(&menu_only("show_shortcuts")?)
        .item(&MenuItem::with_id(
            app,
            REVEAL_LOGS,
            "Reveal Logs",
            true,
            None::<&str>,
        )?)
        .build()?;
    // Lets macOS add its search of the menus to it
    #[cfg(target_os = "macos")]
    help_menu.set_as_help_menu_for_nsapp()?;

    let menu = MenuBuilder::new(app)
        .items(&[
            &app_menu,
            &file_menu,
            &edit_menu,
            &view_menu,
            &window_menu,
            &help_menu,
        ])
        .build()?;
    let _ = CHANGING_ITEMS.set(ChangingItems {
        toggles: vec![
            ("toggle_sidebar", sidebar_toggle),
            ("toggle_page_panel", page_panel_toggle),
            ("toggle_text_mode", markdown_toggle),
        ],
        find,
        full_screen,
    });
    return Ok(menu);
}

pub fn handle_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    if id == QUIT {
        crate::app::closing::quit(app);
        return;
    }
    if id == REVEAL_LOGS {
        if let Err(error) = reveal_logs() {
            log::note(format_args!("Couldn't reveal the logs: {error}"));
        }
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
    let command = WINDOW_COMMANDS
        .iter()
        .find(|(_, item, ..)| *item == id)
        .map(|(command, ..)| command)
        .or_else(|| {
            MENU_ONLY_COMMANDS
                .iter()
                .find(|(_, item, ..)| *item == id)
                .map(|(command, ..)| command)
        });
    if let Some(command) = command {
        let _ = app.emit(AppMenu::NAME, command);
    }
}

/// Shows a file or folder of a workspace selected in a Finder window, `""` for the workspace's folder. Nothing
/// outside the workspace is shown.
#[tauri::command]
#[specta::specta]
pub fn reveal_in_finder(root_path: String, path: String) -> Result<(), KiokuError> {
    let root = workspace::root(&root_path)?;
    let path = if path.is_empty() {
        root
    } else {
        files::resolve(&root, &path).map_err(KiokuError::invalid)?
    };
    return reveal(&path);
}

/// Shows Kioku's log selected in a Finder window, for a person to attach to a report, see `environment::log`
#[tauri::command]
#[specta::specta]
pub fn reveal_logs() -> Result<(), KiokuError> {
    let file = log::file();
    // A log that has nothing in it yet starts now, so there is a file to show
    if !file.exists() {
        log::note(format_args!("Kioku {}", env!("CARGO_PKG_VERSION")));
    }
    return reveal(&file);
}

/// Shows the folder of a workspace this device remembers selected in a Finder window, open or not, as Home's Reveal
/// in Finder does. Only a full path counts.
#[tauri::command]
#[specta::specta]
pub fn reveal_workspace(folder: String) -> Result<(), KiokuError> {
    if !std::path::Path::new(&folder).is_absolute() {
        return Err(KiokuError::invalid(format!(
            "{folder} isn't a full path to a folder"
        )));
    }
    return reveal(&workspace::folder(&folder)?);
}

fn reveal(path: &std::path::Path) -> Result<(), KiokuError> {
    if !path.exists() {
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

/// Opens a file of a workspace in its default app, as a click on a file block does, such as a PDF in Preview. A file
/// that would run as a program when opened, such as a script or an app, is refused: a workspace's files may come from
/// a backup or an agent, so Kioku only shows those in Finder.
#[tauri::command]
#[specta::specta]
pub fn open_file(root_path: String, path: String) -> Result<(), KiokuError> {
    let root = workspace::root(&root_path)?;
    let file = files::resolve(&root, &path).map_err(KiokuError::invalid)?;
    if !file.is_file() {
        return Err(KiokuError::not_found(format!("{path} doesn't exist")));
    }
    if runs_when_opened(&path) {
        return Err(KiokuError::invalid(format!(
            "{path} is a program, which Kioku doesn't open. Reveal it in Finder to open it yourself."
        )));
    }
    let status = std::process::Command::new("open")
        .arg(&file)
        .status()
        .map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(format!("Couldn't open {path}").into());
    }
    return Ok(());
}

/// Whether opening `path` with its default app would run it, by its extension
fn runs_when_opened(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    // A file without an extension may be a program Terminal runs
    let Some((_, extension)) = name.rsplit_once('.') else {
        return true;
    };
    return matches!(
        extension.to_ascii_lowercase().as_str(),
        "app"
            | "command"
            | "tool"
            | "terminal"
            | "sh"
            | "bash"
            | "zsh"
            | "csh"
            | "ksh"
            | "fish"
            | "py"
            | "pyw"
            | "rb"
            | "pl"
            | "php"
            | "jar"
            | "scpt"
            | "scptd"
            | "applescript"
            | "workflow"
            | "action"
            | "pkg"
            | "mpkg"
            | "fileloc"
            | "inetloc"
            | "webloc"
            | "prefpane"
            | "saver"
            | "kext"
    );
}

/// Opens a web link with the system's default app: a link in a page's text, or a url, email or phone property's
#[tauri::command]
#[specta::specta]
pub fn open_url(url: String) -> Result<(), KiokuError> {
    return open_with(&url, |url| {
        std::process::Command::new("open").arg(url).status()
    });
}

/// How the links a page may open start: web, email and phone links. A link in a page never opens a file, an app's
/// scheme or a script; the window draws no other link as one, see `safeHref`.
pub const OPENABLE_LINKS: [&str; 4] = ["https://", "http://", "mailto:", "tel:"];

/// Hands `url` to `open`, the system's launcher, once it is one of `OPENABLE_LINKS`
fn open_with(
    url: &str,
    open: impl FnOnce(&str) -> std::io::Result<std::process::ExitStatus>,
) -> Result<(), KiokuError> {
    if !OPENABLE_LINKS.iter().any(|scheme| url.starts_with(scheme)) {
        return Err(KiokuError::invalid(format!(
            "{url} isn't a web, email or phone link"
        )));
    }
    let status = open(url).map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(format!("Couldn't open {url}").into());
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::process::ExitStatusExt;
    use std::process::ExitStatus;

    #[test]
    fn words_views_toggles_by_what_the_window_shows() {
        let shown = MenuState {
            is_sidebar_shown: true,
            is_page_panel_shown: true,
            is_text_mode: true,
            is_database: false,
            can_find: false,
        };
        let hidden = MenuState {
            is_sidebar_shown: false,
            is_page_panel_shown: false,
            is_text_mode: false,
            is_database: false,
            can_find: true,
        };
        let words = |state: &MenuState| {
            return ["toggle_sidebar", "toggle_page_panel", "toggle_text_mode"]
                .map(|id| toggle_label(id, state).unwrap_or(""));
        };
        assert_eq!(
            words(&shown),
            ["Hide Sidebar", "Hide Page Info", "Edit as Page"]
        );
        assert_eq!(
            words(&hidden),
            ["Show Sidebar", "Show Page Info", "Edit as Markdown"]
        );
        let database = MenuState {
            is_database: true,
            ..hidden
        };
        assert_eq!(words(&database)[2], "Edit as YAML");
        // Each toggle is built with the words of the window as it opens, the sidebar shown, the rest not
        let opening = MenuState {
            is_sidebar_shown: true,
            ..hidden
        };
        for (_, id, label, ..) in WINDOW_COMMANDS {
            if let Some(word) = toggle_label(id, &opening) {
                assert_eq!(label, word, "{id}");
            }
        }
    }

    #[test]
    fn never_opens_a_program_from_a_workspace() {
        assert!(!runs_when_opened("Trip/report.pdf"));
        assert!(!runs_when_opened("Trip.v2/Prices.csv"));
        assert!(runs_when_opened("Trip/install.command"));
        assert!(runs_when_opened("Trip/Setup.APP"));
        assert!(runs_when_opened("Trip.v2/run"));
    }

    #[test]
    fn opens_web_and_email_links_with_the_system() {
        for url in [
            "https://example.com/a?b=1",
            "http://example.com",
            "mailto:me@example.com",
        ] {
            let mut opened = None;
            let result = open_with(url, |url| {
                opened = Some(url.to_string());
                return Ok(ExitStatus::from_raw(0));
            });
            assert!(result.is_ok(), "{url}");
            assert_eq!(opened.as_deref(), Some(url));
        }
    }

    #[test]
    fn refuses_files_scripts_and_app_schemes() {
        for url in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "Notes/Page.md",
            "-a Calculator",
            "x-apple.systempreferences:",
        ] {
            let result = open_with(url, |_| panic!("{url} reached the launcher"));
            assert!(result.is_err(), "{url}");
        }
    }
}
