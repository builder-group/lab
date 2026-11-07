pub mod document;
pub mod menu;
pub mod window;

use crate::environment::configs::app::AppConfig;
use crate::modules::{mcp, packs, project};
use specta_typescript::Typescript;
use tauri::Manager;
use tauri_specta::{collect_commands, collect_events, Builder as SpectaBuilder};

fn specta_builder() -> SpectaBuilder<tauri::Wry> {
    return SpectaBuilder::<tauri::Wry>::new().events(collect_events![menu::MenuCommandEvent, document::OpenFileEvent, document::CloseRequestEvent, mcp::McpRequestEvent, mcp::McpClientsEvent, mcp::McpNoticeEvent]).commands(collect_commands![
        project::commands::project_open,
        project::commands::project_read,
        project::commands::project_save,
        project::commands::project_save_as,
        project::commands::project_confirm_replace,
        project::commands::recovery_write,
        project::commands::recovery_clear,
        project::commands::recovery_offers,
        project::commands::recovery_read,
        project::commands::recovery_discard,
        menu::menu_set_state,
        document::window_front_end_ready,
        document::window_set_document,
        document::window_note_recent,
        document::window_close,
        document::window_ask_unsaved,
        document::window_show_error,
        document::window_has_material,
        document::window_open_link,
        packs::commands::packs_load,
        mcp::commands::mcp_status,
        mcp::commands::mcp_front_end_ready,
        mcp::commands::mcp_begin,
        mcp::commands::mcp_respond,
    ]);
}

pub fn run() {
    let specta_builder = specta_builder();

    // Only under `tauri dev`. A bundle mustn't write to its source folder as it starts: if that's in Documents, the system
    // holds the write until someone answers for a newly signed app, and the window never comes up.
    #[cfg(debug_assertions)]
    if tauri::is_dev() {
        if let Err(error) = specta_builder.export(Typescript::default(), concat!(env!("CARGO_MANIFEST_DIR"), "/../src/environment/specta/bindings.gen.ts")) {
            eprintln!("Skipping TypeScript bindings export: {}", error);
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(mcp::McpState::default())
        .manage(document::DocumentState::default())
        .manage(project::access::FileAccess::default())
        .menu(menu::build)
        .on_menu_event(|app, event| menu::on_menu_event(app, event.id().as_ref()))
        .on_window_event(|window, event| {
            // A command pasted into Terminal connects from outside the window
            if matches!(event, tauri::WindowEvent::Focused(true)) {
                mcp::agent_menu::refresh(window.app_handle());
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if document::holds_close(window.app_handle()) {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(specta_builder.invoke_handler())
        .setup(move |app| {
            // https://docs.rs/tauri-specta/2.0.0-rc.21/tauri_specta/index.html
            specta_builder.mount_events(app);

            app.manage(document::recovery_store(app.handle()));
            document::hold_termination(app.handle());
            mcp::commands::start_if_enabled(app.handle());
            document::load_recent(app.handle());
            document::take_launch_file(app.handle());

            // Show main window on startup
            let _ = window::AppWindow::Main.show(app.handle());

            return Ok(());
        })
        .build(AppConfig::tauri_context())
        .expect("Error while running tauri application")
        .run(|app, event| {
            // Leaves no socket behind, so a later launch needn't find a stale one
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<mcp::McpState>().stop();
                if let Some(store) = app.try_state::<project::recovery::RecoveryStore>() {
                    store.let_go();
                }
            }
            // Finder asking for a file, at launch or while running. A double click arrives here, not as an argument.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &event {
                for path in urls.iter().filter_map(|url| url.to_file_path().ok()) {
                    document::request_open(app, path);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    /// Writes the TypeScript bindings, as a debug launch does, to `YADORI_HOST_BINDINGS_OUT` or the temp folder, so a
    /// changed command can be checked without starting the app
    #[test]
    fn exports_host_bindings() {
        let out = std::env::var("YADORI_HOST_BINDINGS_OUT").map(std::path::PathBuf::from).unwrap_or_else(|_| std::env::temp_dir().join("yadori-host-bindings.gen.ts"));
        super::specta_builder().export(super::Typescript::default(), &out).unwrap();
        let bindings = std::fs::read_to_string(out).unwrap();
        assert!(bindings.contains("projectOpen"));
        assert!(bindings.contains("menu-command-event"));
        assert!(bindings.contains("mcp-request-event"));
    }
}
