use crate::environment::workspace;
use crate::modules::history;
use tauri::Manager;

// Note: the HTTP bridge is for development and tests, so release builds leave it out
#[cfg(debug_assertions)]
pub mod bridge;
pub mod closing;
pub mod commands;
pub mod ipc;
pub mod menu;
pub mod window;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .menu(menu::build)
        .on_menu_event(menu::handle_event)
        .invoke_handler(tauri::generate_handler![
            ipc::launch_workspace,
            ipc::open_workspace,
            ipc::list_files,
            ipc::read_text,
            ipc::write_text,
            ipc::save_page,
            ipc::remove_path,
            ipc::rename_path,
            ipc::changes,
            ipc::keep_changes,
            ipc::undo_change,
            ipc::revert_change,
            ipc::discard_change,
            ipc::discard_parts,
            closing::closing_flushed,
            ipc::read_blob,
            ipc::save_version,
            ipc::make_version,
            ipc::version_message,
            ipc::version_on_close,
            ipc::branches,
            ipc::switch_branch,
            ipc::versions,
            ipc::sync_status,
            ipc::set_remote,
            ipc::sync,
            ipc::query_rows,
            ipc::link_row,
            ipc::search,
            ipc::page_icons,
            ipc::last_edit,
            ipc::block_edit,
            ipc::copy_file,
            ipc::connect_agent,
            ipc::agent_setup,
            ipc::import_notion,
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
                history::commands::close_version();
            }
        });
}

/// A `kioku-file:` response: the image at the percent-encoded absolute path, as `convertFileSrc` writes it
fn media_response(encoded: &str) -> tauri::http::Response<Vec<u8>> {
    let file = percent_encoding::percent_decode_str(encoded).decode_utf8_lossy();
    let builder = tauri::http::Response::builder();
    let response = match workspace::media_file(&file) {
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
