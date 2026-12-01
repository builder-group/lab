//! The Notion integration's secret: in the login Keychain once given in the import dialog, else
//! `NOTION_INTEGRATION_TOKEN` from the environment. The window can store it and ask whether there is one, never
//! read it back.

use kioku_interop::notion::api::{Http, Secret, API_URL};
use std::sync::Mutex;

/// The login Keychain's entry. Note: named after the app, `APP_NAME`; renaming it loses a secret saved under the old name
const SERVICE: &str = "Kioku Notion import";
const ACCOUNT: &str = "integration secret";
pub const ENV: &str = "NOTION_INTEGRATION_TOKEN";

/// Tests, and a debug build talking to a local Notion, keep the secret in memory, away from the Keychain
static MEMORY: Mutex<Option<String>> = Mutex::new(None);

fn uses_memory() -> bool {
    return cfg!(test) || Http::base_url() != API_URL;
}

pub fn save(secret: &str) -> Result<(), String> {
    let secret = secret.trim();
    if secret.is_empty() {
        return Err("The integration secret is empty".to_string());
    }
    if uses_memory() {
        *MEMORY.lock().unwrap_or_else(|e| e.into_inner()) = Some(secret.to_string());
        return Ok(());
    }
    return keychain::save(secret);
}

pub fn load() -> Option<Secret> {
    let stored = if uses_memory() {
        MEMORY.lock().unwrap_or_else(|e| e.into_inner()).clone()
    } else {
        keychain::load()
    };
    // Tests never pick up a real secret from the shell they run in
    let from_env = || (!cfg!(test)).then(|| std::env::var(ENV).ok()).flatten();
    let secret = stored.or_else(from_env)?;
    let secret = Secret::new(&secret);
    return (!secret.expose().is_empty()).then_some(secret);
}

#[cfg(target_os = "macos")]
mod keychain {
    use security_framework::passwords::{get_generic_password, set_generic_password};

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

    pub fn load() -> Option<String> {
        return None;
    }
}
