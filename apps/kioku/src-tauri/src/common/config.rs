//! The app's identity on the Rust side. A fork renames or rehomes the app here, in `src/app.config.ts` and in
//! `tauri.conf.json`, whose `productName` and `identifier` match these. It sits in `common` so every layer can
//! read it.

/// The product's name: the window's title, the app menu and its Quit row
pub const APP_NAME: &str = "Kioku";

/// The bundle identifier of the release app, as `tauri.conf.json` gives it, and the name of its folder in
/// Application Support
pub const APP_ID: &str = "com.buildergroup.kioku";

/// What debug builds go by instead, so `kioku serve`, `tauri dev` and the tests keep their state apart from the app
/// people use
pub const DEV_APP_ID: &str = "com.buildergroup.kioku.dev";

/// Who versions are saved by where git has no `user.name`, and the email where it has none
pub const GIT_NAME_ARG: &str = "user.name=Kioku";
pub const GIT_EMAIL_ARG: &str = "user.email=kioku@localhost";

/// The name versions are saved under without a git `user.name`, as in `GIT_NAME_ARG`
pub const GIT_NAME: &str = "Kioku";

/// How the Notion import introduces itself to Notion's API
pub const USER_AGENT: &str = "Kioku";

/// The login Keychain's entry for the Notion import's secret
pub const KEYCHAIN_SERVICE: &str = "Kioku Notion import";

/// The identifier of this build: `DEV_APP_ID` for a debug build, else `APP_ID`
pub fn app_id(is_debug: bool) -> &'static str {
    return if is_debug { DEV_APP_ID } else { APP_ID };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_tauri_conf() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        assert_eq!(config["productName"], APP_NAME);
        assert_eq!(config["identifier"], APP_ID);
        assert_eq!(GIT_NAME_ARG, format!("user.name={GIT_NAME}"));
    }
}
