//! Where this run sends the events modules raise, such as an import's progress: to the window in the app, or to
//! the dev bridge's `/events` stream under `kioku serve`. Without an outlet, as in tests and `kioku mcp`, events are
//! dropped.
//!
//! An event is a type deriving `tauri_specta::Event` and listed in `collect_events!` in `app/commands.rs`, so the
//! window listens to it through the generated `events`.

use serde::Serialize;
use std::sync::OnceLock;

type Outlet = Box<dyn Fn(&'static str, serde_json::Value) + Send + Sync>;

static OUTLET: OnceLock<Outlet> = OnceLock::new();

/// Sets where events go, once per run
pub fn connect(outlet: impl Fn(&'static str, serde_json::Value) + Send + Sync + 'static) {
    let _ = OUTLET.set(Box::new(outlet));
}

/// Whether events go anywhere in this run: to the window or the bridge's stream
pub fn is_connected() -> bool {
    return OUTLET.get().is_some();
}

pub fn emit<E: tauri_specta::Event + Serialize>(event: &E) {
    let Some(outlet) = OUTLET.get() else {
        return;
    };
    if let Ok(payload) = serde_json::to_value(event) {
        // Note: for watching events by hand in a debug build, such as the watcher's
        #[cfg(debug_assertions)]
        if std::env::var_os("KIOKU_TRACE_EVENTS").is_some() {
            eprintln!("Event {}: {payload}", E::NAME);
        }
        outlet(E::NAME, payload);
    }
}
