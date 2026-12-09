use super::Settings;
use crate::common::KiokuError;
use crate::environment::configs::app;
use crate::environment::events;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

/// The person's settings on this device, by key
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct DeviceSettings(
    // Note: serde_json's `Value` sends the bindings' export into an endless loop, so each value is `unknown` there;
    // the window validates it with its setting's owner
    #[specta(type = HashMap<String, specta_typescript::Unknown>)] pub Settings,
);

/// A change of one setting, or of one workspace's value under it
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SettingChange {
    pub key: String,
    /// The workspace's path, for a setting of one workspace
    pub scope: Option<String>,
    #[specta(type = specta_typescript::Unknown)]
    pub value: Value,
    /// The window that made the change, which already shows it
    pub source: String,
    /// How many changes the window had made with this one. Calls may arrive out of order, so a change that arrives
    /// after a later one of the same setting from the same window is dropped.
    pub serial: u32,
}

/// A setting as one window changed it: the window, the key and the workspace
type Of = (String, String, Option<String>);

impl SettingChange {
    /// Whether this is the latest change of its setting its window made of those that arrived, noting it if so
    pub fn is_latest(&self) -> bool {
        static LATEST: Mutex<BTreeMap<Of, u32>> = Mutex::new(BTreeMap::new());
        let mut latest = LATEST.lock().unwrap_or_else(|e| e.into_inner());
        let of = (self.source.clone(), self.key.clone(), self.scope.clone());
        if latest.get(&of).is_some_and(|serial| *serial > self.serial) {
            return false;
        }
        latest.insert(of, self.serial);
        return true;
    }
}

/// A setting changed in one window, which the other open windows take
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
pub struct DeviceSettingChanged(pub SettingChange);

/// The person's settings on this device. A new window has them before it paints, from `app/window.rs`; the window
/// asks again after a reload, and the browser build asks before it starts.
#[tauri::command]
#[specta::specta]
pub fn device_settings() -> Result<DeviceSettings, KiokuError> {
    return Ok(DeviceSettings(super::load(&app::state_dir())));
}

/// Keeps a setting and tells the other windows, unless the window already made a later change of it
#[tauri::command]
#[specta::specta]
pub fn set_device_setting(change: SettingChange) -> Result<(), KiokuError> {
    if !change.is_latest() {
        return Ok(());
    }
    let SettingChange {
        key, scope, value, ..
    } = &change;
    super::set(&app::state_dir(), key, scope.as_deref(), value.clone())?;
    events::emit(&DeviceSettingChanged(change));
    return Ok(());
}
