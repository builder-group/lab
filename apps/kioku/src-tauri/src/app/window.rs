use crate::environment::configs::app::APP_NAME;
use tauri::window::Color;
use tauri::{AppHandle, Theme, WebviewUrl, WebviewWindowBuilder};

#[cfg(target_os = "macos")]
use tauri::{LogicalPosition, TitleBarStyle};

// The page's window background, `--base-300` in src/styles.css, so the window never flashes white before it paints
const BACKGROUND_LIGHT: Color = Color(0xF2, 0xF2, 0xF4, 0xFF);
const BACKGROUND_DARK: Color = Color(0x09, 0x09, 0x0A, 0xFF);

pub fn show_main(app: &AppHandle) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("/".into()))
        .title(APP_NAME)
        .inner_size(1280.0, 820.0)
        .min_inner_size(820.0, 560.0)
        .resizable(true)
        .background_color(BACKGROUND_LIGHT)
        // Files dragged in from Finder reach the page as the web's drop events, with their bytes, as in the browser.
        // Tauri's own handler would take every drag from outside the window and leave the page none.
        .disable_drag_drop_handler()
        // Shown once its background matches the system theme
        .visible(false);

    #[cfg(target_os = "macos")]
    {
        // Centers the traffic lights in the 52px band above the sidebar, next to its toggle button
        builder = builder
            .title_bar_style(TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(LogicalPosition::new(16.0, 24.0));
    }

    let window = builder.build()?;
    if window.theme()? == Theme::Dark {
        window.set_background_color(Some(BACKGROUND_DARK))?;
    }
    window.show()?;
    return Ok(());
}
