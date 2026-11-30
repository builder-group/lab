use crate::environment;
use crate::modules::workspace::media;
use crate::modules::{history, links, pages};
use tauri::{Emitter, Manager};

// Note: the HTTP bridge is for development and tests, so release builds leave it out
#[cfg(debug_assertions)]
pub mod bridge;
pub mod closing;
pub mod commands;
pub mod menu;
pub mod window;

pub fn run() {
    let commands = commands::builder();
    let typed = commands.invoke_handler();
    // Commands with a raw body, outside the typed bindings, see `pages::commands::add_file_bytes`
    let raw: Box<dyn Fn(tauri::ipc::Invoke) -> bool + Send + Sync> =
        Box::new(tauri::generate_handler![pages::commands::add_file_bytes]);
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .menu(menu::build)
        .on_menu_event(menu::handle_event)
        .invoke_handler(move |invoke| match invoke.message.command() {
            "add_file_bytes" => raw(invoke),
            _ => typed(invoke),
        })
        // Media in pages, read off the main thread
        .register_asynchronous_uri_scheme_protocol("kioku-file", |_ctx, request, responder| {
            let path = request.uri().path().trim_start_matches('/').to_string();
            let range = request
                .headers()
                .get("Range")
                .and_then(|value| value.to_str().ok())
                .map(str::to_string);
            std::thread::spawn(move || {
                responder.respond(media_response(&path, range.as_deref()));
            });
        })
        .setup(move |app| {
            commands.mount_events(app);
            // Events modules raise, such as an import's progress, go to the window
            let handle = app.handle().clone();
            environment::events::connect(move |name, payload| {
                let _ = handle.emit(name, payload);
            });
            // The page embeds play YouTube videos through, framed by the window's page and, in a debug build, by
            // the dev server's
            let mut ancestors = vec!["tauri://localhost".to_string()];
            if let Some(dev) = app
                .config()
                .build
                .dev_url
                .as_ref()
                .filter(|_| cfg!(debug_assertions))
            {
                ancestors.push(dev.origin().ascii_serialization());
            }
            links::player::start(ancestors);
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

/// A `kioku-file:` response: the media file at the percent-encoded absolute path, as `convertFileSrc` writes it,
/// whole or the byte range a player asks for
fn media_response(encoded: &str, range: Option<&str>) -> tauri::http::Response<Vec<u8>> {
    let file = percent_encoding::percent_decode_str(encoded).decode_utf8_lossy();
    let answer = media::answer(&file, range);
    let mut builder = tauri::http::Response::builder().status(answer.status);
    for (name, value) in answer.headers {
        builder = builder.header(name, value);
    }
    return builder.body(answer.body).unwrap_or_default();
}
