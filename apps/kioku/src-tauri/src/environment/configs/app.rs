//! The app's identity on the Rust side. A fork renames or rehomes the app here, in
//! `src/environment/configs/app.config.ts` and in `tauri.conf.json`, whose `productName` and `identifier` match these.
//! Settings only one module uses live in that module, with a note where they repeat `APP_NAME`.

use std::path::PathBuf;

/// The product's name: the window's title, the app menu and its Quit row
pub const APP_NAME: &str = "Kioku";

/// The bundle identifier of the release app, as `tauri.conf.json` gives it, and the name of its folder in
/// Application Support
pub const APP_ID: &str = "com.buildergroup.kioku";

/// What debug builds go by instead, so `kioku serve`, `tauri dev` and the tests keep their state apart from the app
/// people use
pub const DEV_APP_ID: &str = "com.buildergroup.kioku.dev";

/// The identifier of this build: `DEV_APP_ID` for a debug build, else `APP_ID`
pub fn app_id(is_debug: bool) -> &'static str {
    return if is_debug { DEV_APP_ID } else { APP_ID };
}

/// The folder of the app's own records on this device, such as the person's settings, the last workspace for
/// `kioku mcp` and the agents seen: `KIOKU_STATE_DIR`, or the build's own folder in Application Support, the same
/// folder Tauri's `app_data_dir` names for the release app. Rust's tests keep theirs in a temporary folder, so the
/// workspaces they open are never this device's.
pub fn state_dir() -> PathBuf {
    if cfg!(test) {
        return std::env::temp_dir().join("kioku-test-state");
    }
    return state_dir_from(
        std::env::var("KIOKU_STATE_DIR").ok(),
        cfg!(debug_assertions),
    );
}

fn state_dir_from(set: Option<String>, is_debug: bool) -> PathBuf {
    return set
        .filter(|dir| !dir.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| support_dir(is_debug));
}

/// The folder of the app's log, see `environment::log`: in the state folder when `KIOKU_STATE_DIR` moves it, such as
/// for the e2e tests, else the build's own folder in `~/Library/Logs`, where Console finds it
pub fn log_dir() -> PathBuf {
    if cfg!(test) {
        return std::env::temp_dir().join("kioku-test-state").join("logs");
    }
    if let Some(set) = std::env::var("KIOKU_STATE_DIR")
        .ok()
        .filter(|dir| !dir.trim().is_empty())
    {
        return PathBuf::from(set).join("logs");
    }
    let home = PathBuf::from(std::env::var("HOME").unwrap_or_default());
    return home
        .join("Library")
        .join("Logs")
        .join(app_id(cfg!(debug_assertions)));
}

/// The folder in Application Support of debug builds or of the release app
fn support_dir(is_debug: bool) -> PathBuf {
    let home = PathBuf::from(std::env::var("HOME").unwrap_or_default());
    return home
        .join("Library")
        .join("Application Support")
        .join(app_id(is_debug));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_tauri_conf() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../../tauri.conf.json")).unwrap();
        assert_eq!(config["productName"], APP_NAME);
        assert_eq!(config["identifier"], APP_ID);
    }

    // `kioku serve` and `tauri dev` once overwrote the release app's last workspace, sharing its folder
    #[test]
    fn debug_builds_keep_their_state_apart_from_the_release_apps() {
        // Tests run as a debug build, like `kioku serve`
        let debug = state_dir_from(None, cfg!(debug_assertions));
        assert!(debug.ends_with(DEV_APP_ID));
        assert_ne!(debug, state_dir_from(None, false));
        let set = state_dir_from(Some("/tmp/kioku-state".to_string()), false);
        assert_eq!(set, PathBuf::from("/tmp/kioku-state"));
    }
}
