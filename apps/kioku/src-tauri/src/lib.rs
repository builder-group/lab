use tauri::Manager;

mod agent_edits;
// Note: the HTTP bridge is for development and tests, so release builds leave it out
#[cfg(debug_assertions)]
mod bridge;
mod closing;
mod commands;
mod compute;
mod connect;
mod dates;
mod files;
mod filter_input;
mod folders;
mod formula;
mod git;
mod import;
mod index;
mod links;
mod mcp;
mod menu;
mod query;
mod schema;
mod trust;
mod versions;
mod window;

#[cfg(debug_assertions)]
pub use bridge::serve;
pub use import::run_cli as run_import;
pub use mcp::run as run_mcp;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .menu(menu::build)
        .on_menu_event(menu::handle_event)
        .invoke_handler(tauri::generate_handler![
            commands::ipc::launch_workspace,
            commands::ipc::open_workspace,
            commands::ipc::list_files,
            commands::ipc::read_text,
            commands::ipc::write_text,
            commands::ipc::save_page,
            commands::ipc::remove_path,
            commands::ipc::rename_path,
            commands::ipc::changes,
            commands::ipc::keep_changes,
            commands::ipc::undo_change,
            commands::ipc::revert_change,
            commands::ipc::discard_change,
            commands::ipc::discard_parts,
            closing::closing_flushed,
            commands::ipc::read_blob,
            commands::ipc::save_version,
            commands::ipc::make_version,
            commands::ipc::version_message,
            commands::ipc::version_on_close,
            commands::ipc::branches,
            commands::ipc::switch_branch,
            commands::ipc::versions,
            commands::ipc::sync_status,
            commands::ipc::set_remote,
            commands::ipc::sync,
            commands::ipc::query_rows,
            commands::ipc::link_row,
            commands::ipc::search,
            commands::ipc::page_icons,
            commands::ipc::last_edit,
            commands::ipc::block_edit,
            commands::ipc::copy_file,
            commands::ipc::connect_agent,
            commands::ipc::agent_setup,
            commands::ipc::import_notion,
            menu::reveal_in_finder,
            menu::open_url,
        ])
        // Images in pages, read off the main thread
        .register_asynchronous_uri_scheme_protocol("kioku-file", |_ctx, request, responder| {
            let path = request.uri().path().trim_start_matches('/').to_string();
            std::thread::spawn(move || responder.respond(media_response(&path)));
        })
        .setup(|app| {
            window::show_main(app.handle())?;
            return Ok(());
        })
        // Closing the window or quitting is a natural break, so the person's edits become a version, once the
        // window has written its typing, see `closing.rs`
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if let Some(webview) = window.app_handle().get_webview_window(window.label()) {
                    api.prevent_close();
                    closing::close_window(webview);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Error while building tauri application")
        .run(|_app, event| {
            // Also for ends that don't ask the window, such as Quit in the Dock or logging out
            if let tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit = event {
                commands::close_version();
            }
        });
}

/// A `kioku-file:` response: the image at the percent-encoded absolute path, as `convertFileSrc` writes it
fn media_response(encoded: &str) -> tauri::http::Response<Vec<u8>> {
    let file = percent_encoding::percent_decode_str(encoded).decode_utf8_lossy();
    let builder = tauri::http::Response::builder();
    let response = match commands::media_file(&file) {
        Ok((bytes, kind)) => builder
            .status(200)
            .header("Content-Type", kind)
            // An SVG opened on its own runs no scripts
            .header(
                "Content-Security-Policy",
                "default-src 'none'; style-src 'unsafe-inline'",
            )
            .body(bytes),
        Err(message) => builder.status(404).body(message.into_bytes()),
    };
    return response.unwrap_or_default();
}
