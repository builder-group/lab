pub mod menu;
pub mod window;

use crate::environment::configs::app::AppConfig;
use crate::modules::{packs, project};
use specta_typescript::Typescript;
use tauri_specta::{collect_commands, collect_events, Builder as SpectaBuilder};

fn specta_builder() -> SpectaBuilder<tauri::Wry> {
    return SpectaBuilder::<tauri::Wry>::new().events(collect_events![menu::MenuCommandEvent]).commands(collect_commands![
        project::commands::project_open,
        project::commands::project_save,
        project::commands::project_save_as,
        packs::commands::packs_load,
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
        .menu(menu::build)
        .on_menu_event(|app, event| menu::on_menu_event(app, event.id().as_ref()))
        .invoke_handler(specta_builder.invoke_handler())
        .setup(move |app| {
            // https://docs.rs/tauri-specta/2.0.0-rc.21/tauri_specta/index.html
            specta_builder.mount_events(app);

            // Show main window on startup
            let _ = window::AppWindow::Main.show(app.handle());

            return Ok(());
        })
        .run(AppConfig::tauri_context())
        .expect("Error while running tauri application");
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
    }
}
