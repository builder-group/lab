//! The person's settings on this device, such as the theme and wrapping code: `settings.json` in the app's folder
//! (`app::state_dir`), a JSON object with the file's `version` and one key per setting, readable and editable by hand.
//! See docs/decisions/personal-state-stays-on-the-device.md.
//!
//! Rust owns the file: it reads it, checks its shape and writes it, and the window asks through `commands.rs`. What
//! a setting's value may be is its owner's rule in the window, which validates each value and reads one that doesn't
//! fit as its default. A setting of one workspace is an object under its key, by the workspace's path.
//!
//! - A file that doesn't read, isn't an object or has no version Kioku knows reads as no settings. It is set aside as
//!   `settings-unreadable-<unix seconds>.json`, said in the log, and the next change starts a new file.
//! - A file of a newer version, written by a newer Kioku, reads as far as its keys go and is never written: a change
//!   lasts until the app quits, and the log says so.
//! - Writing changes one key, or one workspace's value under it, of the file as it is on disk then, so keys Kioku
//!   doesn't know and edits made by hand while the app runs are kept. It writes a new file and renames it over the
//!   old one, so a crash or a reader never sees half a file.

pub mod commands;

use serde::Serialize;
use serde_json::{Map, Value};
use std::fs;
use std::io::Write;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

/// The file's name in the app's folder
pub const FILE: &str = "settings.json";

/// The file's version. It goes up only when the file's shape changes, with a migration once Kioku has shipped; a
/// setting whose value changes shape takes a new key or reads as its default.
pub const VERSION: u64 = 1;

/// The settings, by key, without the file's `version`
pub type Settings = Map<String, Value>;

/// The settings in `dir`, none when there is no file. An unreadable file is set aside.
pub fn load(dir: &Path) -> Settings {
    let path = dir.join(FILE);
    let mut settings = match read(&path) {
        Read::Missing => return Settings::new(),
        Read::Current(file) | Read::Newer(file) => file,
        Read::Unreadable(reason) => {
            set_aside(&path, &reason);
            return Settings::new();
        }
    };
    settings.remove("version");
    return settings;
}

/// Sets `key`, or with `scope` one workspace's value under it, to `value` in the file in `dir`. Answers whether the
/// file was written: a newer version's file is left as it is.
pub fn set(dir: &Path, key: &str, scope: Option<&str>, value: Value) -> Result<bool, String> {
    if key == "version" || key.is_empty() {
        return Err(format!("“{key}” isn't a setting's name."));
    }
    // One change at a time, so two never read the same file and the later write loses the earlier one
    static WRITING: Mutex<()> = Mutex::new(());
    let _writing = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let path = dir.join(FILE);
    let mut file = match read(&path) {
        Read::Missing => Map::new(),
        Read::Current(file) => file,
        Read::Newer(_) => {
            eprintln!(
                "Settings: {} is of a newer Kioku, so it is left as it is and the change to “{key}” lasts until Kioku quits.",
                path.display()
            );
            return Ok(false);
        }
        Read::Unreadable(reason) => {
            set_aside(&path, &reason);
            Map::new()
        }
    };
    match scope {
        None => {
            file.insert(key.to_string(), value);
        }
        Some(scope) => {
            let entry = file
                .entry(key.to_string())
                .or_insert_with(|| Value::Object(Map::new()));
            if !entry.is_object() {
                *entry = Value::Object(Map::new());
            }
            if let Value::Object(scoped) = entry {
                scoped.insert(scope.to_string(), value);
            }
        }
    }
    file.remove("version");
    write(&path, &file)?;
    return Ok(true);
}

/// A script that gives a new window its settings before its first paint, as `window.__KIOKU_SETTINGS__`
pub fn window_script(settings: &Settings) -> String {
    // JSON is a JavaScript expression, its strings escaped as JavaScript's
    let json = serde_json::to_string(settings).unwrap_or_else(|_| "{}".to_string());
    return format!("window.__KIOKU_SETTINGS__ = {json};");
}

enum Read {
    Missing,
    /// The file's object, with its version
    Current(Map<String, Value>),
    Newer(Map<String, Value>),
    Unreadable(String),
}

fn read(path: &Path) -> Read {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Read::Missing,
        Err(e) => return Read::Unreadable(e.to_string()),
    };
    let file = match serde_json::from_str::<Value>(&text) {
        Ok(Value::Object(file)) => file,
        Ok(_) => return Read::Unreadable("it isn't a JSON object".to_string()),
        Err(e) => return Read::Unreadable(e.to_string()),
    };
    return match file.get("version").and_then(Value::as_u64) {
        Some(VERSION) => Read::Current(file),
        Some(version) if version > VERSION => Read::Newer(file),
        _ => Read::Unreadable(format!("it has no version {VERSION}")),
    };
}

fn set_aside(path: &Path, reason: &str) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let aside = path.with_file_name(format!("settings-unreadable-{secs}.json"));
    match fs::rename(path, &aside) {
        Ok(()) => eprintln!(
            "Settings: {} couldn't be read ({reason}), so Kioku starts from the defaults. It is kept as {}.",
            path.display(),
            aside.display()
        ),
        Err(e) => eprintln!(
            "Settings: {} couldn't be read ({reason}) or set aside ({e}), so Kioku starts from the defaults.",
            path.display()
        ),
    }
}

/// The file as written: its version first, then the settings by key
#[derive(Serialize)]
struct File<'a> {
    version: u64,
    #[serde(flatten)]
    settings: &'a Map<String, Value>,
}

fn write(path: &Path, settings: &Map<String, Value>) -> Result<(), String> {
    let file = File {
        version: VERSION,
        settings,
    };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())? + "\n";
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let step = path.with_extension(format!("json.{}", std::process::id()));
    let saved = (|| {
        let mut file = fs::File::create(&step)?;
        file.write_all(json.as_bytes())?;
        file.sync_all()?;
        return fs::rename(&step, path);
    })();
    return saved.map_err(|e| {
        let _ = fs::remove_file(&step);
        format!("Couldn't save the settings in {}: {e}", path.display())
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn file(dir: &Path) -> Value {
        return serde_json::from_str(&fs::read_to_string(dir.join(FILE)).unwrap()).unwrap();
    }

    fn set_aside_files(dir: &Path) -> Vec<String> {
        return fs::read_dir(dir)
            .unwrap()
            .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
            .filter(|name| name.starts_with("settings-unreadable-"))
            .collect();
    }

    #[test]
    fn a_setting_is_written_with_the_version_and_read_back() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(load(dir.path()), Settings::new());

        assert_eq!(set(dir.path(), "theme", None, json!("dark")), Ok(true));
        assert_eq!(set(dir.path(), "codeWrap", None, json!(false)), Ok(true));
        assert_eq!(
            set(
                dir.path(),
                "versions",
                Some("/Notes"),
                json!({ "isAutomatic": false })
            ),
            Ok(true)
        );
        assert_eq!(
            file(dir.path()),
            json!({
                "version": 1,
                "theme": "dark",
                "codeWrap": false,
                "versions": { "/Notes": { "isAutomatic": false } }
            })
        );
        // The version first, for a person reading it
        let text = fs::read_to_string(dir.path().join(FILE)).unwrap();
        assert!(text.starts_with("{\n  \"version\": 1,"), "{text}");
        assert_eq!(load(dir.path())["theme"], json!("dark"));
        assert!(!load(dir.path()).contains_key("version"));
        assert!(set(dir.path(), "version", None, json!(2)).is_err());
    }

    #[test]
    fn keys_kioku_does_not_know_and_edits_by_hand_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let by_hand = json!({ "version": 1, "futureSetting": [1, 2], "theme": "light" });
        fs::write(dir.path().join(FILE), by_hand.to_string()).unwrap();

        set(dir.path(), "codeWrap", None, json!(true)).unwrap();
        assert_eq!(
            file(dir.path()),
            json!({ "version": 1, "futureSetting": [1, 2], "theme": "light", "codeWrap": true })
        );
    }

    #[test]
    fn an_unreadable_file_reads_as_no_settings_and_is_set_aside() {
        for text in [
            "{ \"theme\": ",
            "[]",
            "{ \"theme\": \"dark\" }",
            "{ \"version\": 0 }",
        ] {
            let dir = tempfile::tempdir().unwrap();
            fs::write(dir.path().join(FILE), text).unwrap();
            assert_eq!(load(dir.path()), Settings::new(), "{text}");
            assert!(!dir.path().join(FILE).exists(), "{text}");
            let aside = set_aside_files(dir.path());
            assert_eq!(aside.len(), 1, "{text}");
            assert_eq!(
                fs::read_to_string(dir.path().join(&aside[0])).unwrap(),
                text
            );

            // The next change starts a new file
            set(dir.path(), "theme", None, json!("dark")).unwrap();
            assert_eq!(file(dir.path()), json!({ "version": 1, "theme": "dark" }));
        }
    }

    #[test]
    fn a_newer_file_reads_as_far_as_it_goes_and_is_never_written() {
        let dir = tempfile::tempdir().unwrap();
        let newer = json!({ "version": 2, "theme": "dark", "appearance": { "accent": "blue" } })
            .to_string();
        fs::write(dir.path().join(FILE), &newer).unwrap();

        let settings = load(dir.path());
        assert_eq!(settings["theme"], json!("dark"));
        assert!(settings.contains_key("appearance"));
        assert_eq!(set(dir.path(), "theme", None, json!("light")), Ok(false));
        assert_eq!(fs::read_to_string(dir.path().join(FILE)).unwrap(), newer);
        assert!(set_aside_files(dir.path()).is_empty());
    }

    #[test]
    fn a_new_window_gets_the_settings_as_a_script() {
        let mut settings = Settings::new();
        settings.insert("theme".to_string(), json!("dark </script>\u{2028}"));
        assert_eq!(
            window_script(&settings),
            "window.__KIOKU_SETTINGS__ = {\"theme\":\"dark </script>\u{2028}\"};"
        );
    }
}
