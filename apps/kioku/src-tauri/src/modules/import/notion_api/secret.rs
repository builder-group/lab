//! The Notion integration's secret, from the first of: the one given in the import dialog in this run of the app,
//! `NOTION_INTEGRATION_TOKEN` from the environment, the one the dialog saved in the login Keychain. The environment
//! comes before the Keychain, so a terminal with the variable set never waits on a Keychain prompt. The window can
//! store a secret and ask whether there is one, never read it back.

use kioku_interop::notion::api::{Secret, API_URL};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

/// The login Keychain's entry. Note: named after the app, `APP_NAME`; renaming it loses a secret saved under the old name
const SERVICE: &str = "Kioku Notion import";
const ACCOUNT: &str = "integration secret";
pub const ENV: &str = "NOTION_INTEGRATION_TOKEN";

/// The secret given in the import dialog in this run, ahead of the environment, so "Use another secret" takes effect
/// in an app started from a terminal with the variable set
static GIVEN: Mutex<Option<String>> = Mutex::new(None);

/// Set by the developers' bridge, which serves the window to a browser and never touches the person's Keychain
static IN_MEMORY: AtomicBool = AtomicBool::new(false);

/// Keeps the secret in memory only for the rest of the process, as the developers' bridge does
#[cfg(debug_assertions)]
pub fn keep_in_memory() {
    IN_MEMORY.store(true, Ordering::SeqCst);
}

/// Tests, the developers' bridge and a debug build talking to a local Notion keep the secret in memory only, away
/// from the Keychain
fn uses_memory() -> bool {
    return cfg!(test) || IN_MEMORY.load(Ordering::SeqCst) || super::api_url() != API_URL;
}

pub fn save(secret: &str) -> Result<(), String> {
    let secret = secret.trim();
    if secret.is_empty() {
        return Err("The integration secret is empty".to_string());
    }
    if !uses_memory() {
        keychain::save(secret)?;
    }
    *GIVEN.lock().unwrap_or_else(|e| e.into_inner()) = Some(secret.to_string());
    return Ok(());
}

pub fn load() -> Option<Secret> {
    let given = GIVEN.lock().unwrap_or_else(|e| e.into_inner()).clone();
    // Tests never pick up a real secret from the shell they run in
    let env = (!cfg!(test)).then(|| std::env::var(ENV).ok()).flatten();
    return first_of(given, env, || match uses_memory() {
        true => None,
        false => keychain::load(),
    });
}

/// Whether there is a secret, without reading the Keychain's, which would ask the person to allow it
pub fn is_kept() -> bool {
    let given = GIVEN.lock().unwrap_or_else(|e| e.into_inner()).is_some();
    let env = !cfg!(test) && std::env::var(ENV).is_ok_and(|s| !s.trim().is_empty());
    return given || env || (!uses_memory() && keychain::has());
}

/// The first non-empty secret, reading the Keychain only when neither the dialog nor the environment gave one
fn first_of(
    given: Option<String>,
    env: Option<String>,
    keychain: impl FnOnce() -> Option<String>,
) -> Option<Secret> {
    let secret = |s: Option<String>| {
        s.map(|s| Secret::new(&s))
            .filter(|s| !s.expose().is_empty())
    };
    return secret(given)
        .or_else(|| secret(env))
        .or_else(|| secret(keychain()));
}

#[cfg(target_os = "macos")]
mod keychain {
    use security_framework::item::{ItemClass, ItemSearchOptions};
    use security_framework::passwords::{get_generic_password, set_generic_password};

    /// Whether the entry is there. macOS asks the person only for what an entry holds, not for its name.
    pub fn has() -> bool {
        return ItemSearchOptions::new()
            .class(ItemClass::generic_password())
            .service(super::SERVICE)
            .account(super::ACCOUNT)
            .load_attributes(true)
            .search()
            .is_ok_and(|found| !found.is_empty());
    }

    pub fn save(secret: &str) -> Result<(), String> {
        return set_generic_password(super::SERVICE, super::ACCOUNT, secret.as_bytes())
            .map_err(|e| format!("Couldn't keep the secret in the Keychain: {e}"));
    }

    pub fn load() -> Option<String> {
        let bytes = get_generic_password(super::SERVICE, super::ACCOUNT).ok()?;
        return String::from_utf8(bytes).ok();
    }
}

#[cfg(not(target_os = "macos"))]
mod keychain {
    pub fn save(_secret: &str) -> Result<(), String> {
        return Err(format!(
            "Keeping the secret needs macOS's Keychain; set {} instead",
            super::ENV
        ));
    }

    pub fn has() -> bool {
        return false;
    }

    pub fn load() -> Option<String> {
        return None;
    }
}

#[cfg(test)]
mod tests {
    use super::first_of;

    fn untouched() -> Option<String> {
        panic!("read the Keychain");
    }

    #[test]
    fn should_take_the_environment_without_reading_the_keychain() {
        let secret = first_of(None, Some("ntn_env".into()), untouched).unwrap();
        assert_eq!(secret.expose(), "ntn_env");
    }

    #[test]
    fn should_take_a_secret_given_in_the_dialog_before_the_environment() {
        let secret = first_of(Some("ntn_given".into()), Some("ntn_env".into()), untouched).unwrap();
        assert_eq!(secret.expose(), "ntn_given");
    }

    #[test]
    fn should_fall_back_to_the_keychain() {
        let secret = first_of(None, None, || Some("ntn_saved".into())).unwrap();
        assert_eq!(secret.expose(), "ntn_saved");
        let secret = first_of(None, Some("  ".into()), || Some("ntn_saved".into())).unwrap();
        assert_eq!(secret.expose(), "ntn_saved");
        assert!(first_of(None, None, || None).is_none());
    }
}
