mod commands;
mod files;
mod git;
mod index;
mod menu;
mod trust;
mod window;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .menu(menu::build)
        .on_menu_event(menu::handle_event)
        .invoke_handler(tauri::generate_handler![
            commands::launch_workspace,
            commands::open_workspace,
            commands::list_files,
            commands::read_text,
            commands::write_text,
            commands::remove_path,
            commands::rename_path,
            commands::changes,
            commands::keep_changes,
            commands::undo_change,
            commands::read_blob,
            commands::save_version,
            commands::versions,
            commands::sync_status,
            commands::set_remote,
            commands::sync,
            commands::query_rows,
            commands::search,
            menu::reveal_in_finder,
        ])
        .setup(|app| {
            window::show_main(app.handle())?;
            return Ok(());
        })
        .run(tauri::generate_context!())
        .expect("Error while running tauri application");
}
