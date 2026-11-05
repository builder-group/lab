pub mod menu;
pub mod window;

use crate::environment::configs::app::AppConfig;
use crate::modules::{mcp, packs, project};
use specta_typescript::Typescript;
use tauri::Manager;
use tauri_specta::{collect_commands, collect_events, Builder as SpectaBuilder};

fn specta_builder() -> SpectaBuilder<tauri::Wry> {
    return SpectaBuilder::<tauri::Wry>::new().events(collect_events![menu::MenuCommandEvent, mcp::McpRequestEvent, mcp::McpClientsEvent, mcp::McpNoticeEvent]).commands(collect_commands![
        project::commands::project_open,
        project::commands::project_read,
        project::commands::project_save,
        project::commands::project_save_as,
        packs::commands::packs_load,
        mcp::commands::mcp_status,
        mcp::commands::mcp_front_end_ready,
        mcp::commands::mcp_respond,
    ]);
}

pub fn run() {
    let specta_builder = specta_builder();

    #[cfg(debug_assertions)]
    if let Err(error) = specta_builder.export(Typescript::default(), concat!(env!("CARGO_MANIFEST_DIR"), "/../src/environment/specta/bindings.gen.ts")) {
        eprintln!("Skipping TypeScript bindings export: {}", error);
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(mcp::McpState::default())
        .menu(menu::build)
        .on_menu_event(|app, event| menu::on_menu_event(app, event.id().as_ref()))
        .on_window_event(|window, event| {
            // A command pasted into Terminal connects from outside the window
            if matches!(event, tauri::WindowEvent::Focused(true)) {
                mcp::agent_menu::refresh(window.app_handle());
            }
        })
        .invoke_handler(specta_builder.invoke_handler())
        .setup(move |app| {
            // https://docs.rs/tauri-specta/2.0.0-rc.21/tauri_specta/index.html
            specta_builder.mount_events(app);

            mcp::commands::start_if_enabled(app.handle());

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
