use crate::common::KiokuError;
use crate::environment::configs::app::{state_dir, APP_NAME};
use crate::environment::log;
use crate::environment::system::{self, SidebarSize};
use crate::modules::device_settings;
use tauri::webview::NewWindowResponse;
use tauri::window::Color;
use tauri::{AppHandle, Theme, Url, WebviewUrl, WebviewWindowBuilder};

#[cfg(target_os = "macos")]
use tauri::{LogicalPosition, TitleBarStyle};

// The window's background, the chrome's `--base-300` in the UI library's tokens, so the window never flashes before it
// paints
const BACKGROUND_LIGHT: Color = Color(0xF6, 0xF6, 0xF6, 0xFF);
const BACKGROUND_DARK: Color = Color(0x20, 0x20, 0x20, 0xFF);

/// The origins the window's page runs on: `tauri://localhost`, and in a debug build the dev server's, as `tauri dev`
/// shows it. Only these may frame the YouTube player page and read `kioku-file:` answers.
pub fn origins(app: &AppHandle) -> Vec<String> {
    let mut origins = vec!["tauri://localhost".to_string()];
    let dev = app.config().build.dev_url.as_ref();
    if let Some(dev) = dev.filter(|_| cfg!(debug_assertions)) {
        origins.push(dev.origin().ascii_serialization());
    }
    return origins;
}

pub fn show_main(app: &AppHandle) -> tauri::Result<()> {
    // The person's settings, known to the page before its first paint, so the theme never flashes
    let settings = device_settings::load(&state_dir());
    let theme = chosen_theme(&settings);
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("/".into()))
        .initialization_script(device_settings::window_script(&settings))
        .theme(theme)
        .title(APP_NAME)
        .inner_size(1280.0, 820.0)
        // Wide enough that the page beside a side peek at its first width keeps its strip, the window's
        // `PAGE_BESIDE_PEEK` in `shell/side-placement.ts`, as Notion's least width keeps it
        .min_inner_size(840.0, 560.0)
        .resizable(true)
        .background_color(BACKGROUND_LIGHT)
        // Files dragged in from Finder reach the page as the web's drop events, with their bytes, as in the browser.
        // Tauri's own handler would take every drag from outside the window and leave the page none.
        .disable_drag_drop_handler()
        // A page that asks for a new window, such as a link in an embed or the video player's "Watch on YouTube",
        // gets it in the browser; the app never shows the web in a window of its own. Without a handler, WebKit
        // drops the request and the click does nothing.
        .on_new_window(|url, _features| {
            if let Some(url) = in_browser(&url) {
                // Off the main thread, which `open` would hold up while the browser starts
                std::thread::spawn(move || {
                    if let Err(error) = super::menu::open_url(url) {
                        log::note(format_args!(
                            "Couldn't open a link in the browser: {error:?}"
                        ));
                    }
                });
            }
            return NewWindowResponse::Deny;
        })
        // Shown once its background matches the theme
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
    let shown = match theme {
        Some(theme) => theme,
        None => window.theme()?,
    };
    if shown == Theme::Dark {
        window.set_background_color(Some(BACKGROUND_DARK))?;
    }
    window.show()?;
    return Ok(());
}

/// The theme chosen in Settings, the UI library's `theme` setting, or `None` to follow the system
fn chosen_theme(settings: &device_settings::Settings) -> Option<Theme> {
    return match settings.get("theme").and_then(|theme| theme.as_str()) {
        Some("light") => Some(Theme::Light),
        Some("dark") => Some(Theme::Dark),
        _ => None,
    };
}

/// What the system's settings say about how the window looks, beyond the theme the web view knows. The window asks
/// when it starts and again each time it becomes the key window, so a change in System Settings shows when the person
/// comes back.
#[derive(Debug, Clone, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WindowSettings {
    /// Appearance › Sidebar icon size, which sets the sidebar's rows, labels and icons
    pub sidebar_size: SidebarSize,
}

#[tauri::command]
#[specta::specta]
pub fn window_settings() -> Result<WindowSettings, KiokuError> {
    return Ok(WindowSettings {
        sidebar_size: system::sidebar_size(),
    });
}

/// Notes an error of the window in Kioku's log, such as one a page's view threw while drawing, see
/// `environment::log`
#[tauri::command]
#[specta::specta]
pub fn log_window_error(message: String) -> Result<(), KiokuError> {
    log::note(format_args!("Window: {message}"));
    return Ok(());
}

/// The address a new window asks for, when it is the web's, which the browser opens; anything else is dropped
fn in_browser(url: &Url) -> Option<String> {
    return matches!(url.scheme(), "http" | "https").then(|| url.to_string());
}

#[cfg(test)]
mod tests {
    use super::in_browser;
    use tauri::Url;

    #[test]
    fn a_new_window_opens_web_addresses_in_the_browser_and_drops_the_rest() {
        let url = |text: &str| Url::parse(text).unwrap();
        assert_eq!(
            in_browser(&url("https://www.youtube.com/watch?v=abc")).as_deref(),
            Some("https://www.youtube.com/watch?v=abc")
        );
        assert!(in_browser(&url("http://example.com/")).is_some());
        for refused in [
            "tauri://localhost/",
            "kioku-file://localhost/a.png",
            "about:blank",
        ] {
            assert_eq!(in_browser(&url(refused)), None, "{refused}");
        }
    }

    /// A directive of a policy in `tauri.conf.json`, `csp` for the built app or `devCsp`, which Vite sends in
    /// development, see docs/decisions/content-security-policy.md
    fn sources(policy: &str, directive: &str) -> Vec<String> {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        return config["app"]["security"][policy][directive]
            .as_str()
            .unwrap_or_default()
            .split_whitespace()
            .map(str::to_string)
            .collect();
    }

    #[test]
    fn the_window_runs_only_its_own_scripts_and_frames_only_other_origins() {
        // Tauri adds the hash of the inline theme script in index.html when it embeds the frontend
        assert_eq!(sources("csp", "script-src"), ["'self'"]);
        for policy in ["csp", "devCsp"] {
            let script = sources(policy, "script-src");
            assert!(!script.iter().any(|s| s.contains("eval")), "{policy}");
            assert_eq!(sources(policy, "object-src"), ["'none'"], "{policy}");
            assert_eq!(sources(policy, "base-uri"), ["'self'"], "{policy}");
            assert_eq!(sources(policy, "form-action"), ["'none'"], "{policy}");
            assert_eq!(sources(policy, "frame-ancestors"), ["'none'"], "{policy}");
            // An embed's sandbox keeps `allow-same-origin`, which is safe only while no frame can load the window's
            // own origin: `tauri://localhost`, or the dev server on `http://localhost`
            let frames = sources(policy, "frame-src");
            assert!(!frames.is_empty(), "{policy}");
            for source in &frames {
                let is_own = ["'self'", "*", "tauri:", "http:", "http://localhost:*"]
                    .contains(&source.as_str());
                assert!(!is_own, "{policy} frames {source}");
            }
        }
    }
}
