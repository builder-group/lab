use crate::environment;
use crate::modules::history;
use crate::modules::workspace::media;
use tauri::{Emitter, Manager};

// Note: the HTTP bridge is for development and tests, so release builds leave it out
#[cfg(debug_assertions)]
pub mod bridge;
pub mod carry_over;
pub mod closing;
pub mod commands;
pub mod menu;
pub mod window;

pub fn run() {
    // Only the release app went by the old identifier; debug builds keep theirs
    #[cfg(not(debug_assertions))]
    if let Some(home) = std::env::var_os("HOME") {
        // Note: without it the app starts as on a new Mac, so a failed copy isn't an error
        let _ = carry_over::carry_over(std::path::Path::new(&home));
    }
    let commands = commands::builder();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .menu(menu::build)
        .on_menu_event(menu::handle_event)
        .invoke_handler(commands.invoke_handler())
        // Images in pages, read off the main thread
        .register_asynchronous_uri_scheme_protocol("kioku-file", |_ctx, request, responder| {
            let path = request.uri().path().trim_start_matches('/').to_string();
            std::thread::spawn(move || responder.respond(media_response(&path)));
        })
        .setup(move |app| {
            commands.mount_events(app);
            // Events modules raise, such as an import's progress, go to the window
            let handle = app.handle().clone();
            environment::events::connect(move |name, payload| {
                let _ = handle.emit(name, payload);
            });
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
    let response = match media::media_file(&file) {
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
