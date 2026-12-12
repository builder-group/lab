use crate::environment;
use crate::modules::workspace::media;
use crate::modules::{files, link_previews, pages};
use std::sync::Arc;
use tauri::{Emitter, Manager};

// Note: the HTTP bridge is for development and tests, so release builds leave it out
#[cfg(debug_assertions)]
pub mod bridge;
pub mod closing;
pub mod commands;
pub mod menu;
#[cfg(target_os = "macos")]
pub mod terminate;
pub mod window;

pub fn run() {
    let commands = commands::builder();
    let typed: commands::Handler = Arc::new(commands.invoke_handler());
    // Commands with a raw body, outside the typed bindings, see `pages::commands::add_file_bytes`
    let raw: commands::Handler =
        Arc::new(tauri::generate_handler![pages::commands::add_file_bytes]);
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .menu(menu::build)
        .on_menu_event(menu::handle_event)
        .invoke_handler(move |invoke| match invoke.message.command() {
            "add_file_bytes" => commands::answer(raw.clone(), invoke),
            _ => commands::answer(typed.clone(), invoke),
        })
        // Media in pages, read off the main thread
        .register_asynchronous_uri_scheme_protocol("kioku-file", |ctx, request, responder| {
            // The page's file, and with `?src=` the file it links
            let uri = request.uri();
            let path = uri.path().trim_start_matches('/');
            let path = uri
                .query()
                .map_or(path.to_string(), |query| format!("{path}?{query}"));
            let header = |name: &str| {
                request
                    .headers()
                    .get(name)
                    .and_then(|value| value.to_str().ok())
                    .map(str::to_string)
            };
            let range = header("Range");
            // The window's own reads, such as Copy image, may see the file; a frame's may not
            let reader = header("Origin").filter(|o| window::origins(ctx.app_handle()).contains(o));
            std::thread::spawn(move || {
                responder.respond(media_response(&path, range.as_deref(), reader.as_deref()));
            });
        })
        .setup(move |app| {
            commands.mount_events(app);
            // Events modules raise, such as an import's progress, go to the window
            let handle = app.handle().clone();
            environment::events::connect(move |name, payload| {
                let _ = handle.emit(name, payload);
            });
            // The page embeds play YouTube videos through, framed only by the window
            link_previews::player::start(window::origins(app.handle()));
            window::show_main(app.handle())?;
            #[cfg(target_os = "macos")]
            terminate::ask_first(app.handle());
            return Ok(());
        })
        // Closing the window is a natural break, as quitting is, so the person's edits become a version, once the window
        // has written its typing, see `closing.rs`
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if let Some(webview) = window.app_handle().get_webview_window(window.label()) {
                    api.prevent_close();
                    closing::close_window(webview);
                }
            }
            // The watchers check that FSEvents keeps up while the person may be looking
            tauri::WindowEvent::Focused(is_focused) => files::watcher::window_active(*is_focused),
            // Into or out of full screen, which View's Full Screen says
            tauri::WindowEvent::Resized(_) => menu::follow_full_screen(window),
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("Error while building tauri application")
        .run(|_app, event| {
            // Also for an end that didn't ask the window
            if let tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit = event {
                closing::save_version();
            }
        });
}

/// A `kioku-file:` response: the media file at the percent-encoded absolute path, as `convertFileSrc` writes it,
/// whole or the byte range a player asks for. `reader` is the window's origin when the window fetched it, which
/// `kioku-file:` is another origin to, so it may read the answer.
fn media_response(
    encoded: &str,
    range: Option<&str>,
    reader: Option<&str>,
) -> tauri::http::Response<Vec<u8>> {
    let answer = media::answer_encoded(encoded, range);
    let mut builder = tauri::http::Response::builder().status(answer.status);
    for (name, value) in answer.headers {
        builder = builder.header(name, value);
    }
    if let Some(origin) = reader {
        builder = builder
            .header("Access-Control-Allow-Origin", origin)
            .header("Vary", "Origin");
    }
    return builder.body(answer.body).unwrap_or_default();
}
