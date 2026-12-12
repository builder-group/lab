//! What this device allowed each app of a workspace, and when Kioku asks again.
//!
//! The record is `apps.json` among the workspace's local records (`Workspace::local_dir`), in the checkout's git
//! folder, so it is never committed, synced or imported, and nothing in the workspace, a collaborator's sync or an
//! agent can allow an app. Per app it keeps the hash of the files the person allowed, the permissions they allowed as
//! `kioku_format::apps::permission_keys`, and the databases they connected it to.
//!
//! The person can also turn an app off on this device, which keeps what they allowed, so turning it on again asks
//! nothing new; an app that is off doesn't run, whatever else it waits for.
//!
//! An app asks again when its permissions grow, and when its files changed other than through Kioku's own writes:
//! a pull, an import, another editor or an agent writing files directly. A write through `pages::apply`, the
//! person's or an agent's through `kioku mcp`, moves the allowed hash along with it (`carry`), so building an app
//! in Kioku never asks again while its permissions stay the same.

use crate::environment::workspace;
use kioku_format::apps::{permission_keys, Manifest};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

const FILE: &str = "apps.json";
const VERSION: u32 = 1;

/// Whether an app runs on this device, or what it waits for
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Approval {
    pub state: ApprovalState,
    /// Why it asks, while it does
    pub why: Option<AskReason>,
    /// The permissions not allowed yet, as `permission_keys` writes them: all of them before the first Allow
    pub new_permissions: Vec<String>,
    /// The databases, by folder, the person connected it to or allowed it on this device
    pub databases: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ApprovalState {
    /// It asks for no permission, so it runs without asking
    NeedsNothing,
    /// The person allowed it as it is now
    Allowed,
    /// It waits for the person's Allow
    Asks,
    /// The person turned it off on this device
    Off,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum AskReason {
    /// Never allowed on this device
    First,
    /// It asks for permissions the person didn't allow
    Widened,
    /// Its files changed other than through Kioku since the person allowed it
    Updated,
}

/// The record of one workspace's apps on this device
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Records {
    pub version: u32,
    pub apps: BTreeMap<String, Record>,
}

/// What the person allowed one app
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Record {
    /// The hash of its files when allowed, moved along by Kioku's own writes; `""` before the first Allow
    #[serde(default)]
    pub hash: String,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub databases: Vec<String>,
    #[serde(default)]
    pub time: i64,
    /// Whether the person turned it off on this device
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub off: bool,
}

fn path(root: &Path) -> Option<PathBuf> {
    return workspace::local_dir(root).ok().map(|dir| dir.join(FILE));
}

/// The record as it is, empty when there is none or it doesn't read
pub fn read(root: &Path) -> Records {
    return path(root)
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
}

fn write(root: &Path, records: &Records) -> Result<(), String> {
    let path = path(root).ok_or("Kioku can't tell where its records of this workspace are")?;
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(|e| format!("Can't keep what you allowed: {e}"))?;
    }
    let text = serde_json::to_string_pretty(&Records {
        version: VERSION,
        apps: records.apps.clone(),
    })
    .map_err(|e| e.to_string())?;
    let step = path.with_extension(format!("json.{}", std::process::id()));
    fs::write(&step, text).map_err(|e| format!("Can't keep what you allowed: {e}"))?;
    fs::rename(&step, &path).map_err(|e| format!("Can't keep what you allowed: {e}"))?;
    return Ok(());
}

/// Whether an app runs, from its manifest, the hash of its files now and what the person allowed
pub fn state(manifest: Option<&Manifest>, hash: &str, record: Option<&Record>) -> Approval {
    let keys = manifest.map(permission_keys).unwrap_or_default();
    let databases = record.map(|r| r.databases.clone()).unwrap_or_default();
    let ask = |why: AskReason, new: Vec<String>| Approval {
        state: ApprovalState::Asks,
        why: Some(why),
        new_permissions: new,
        databases: databases.clone(),
    };
    if record.is_some_and(|r| r.off) {
        return Approval {
            state: ApprovalState::Off,
            why: None,
            new_permissions: Vec::new(),
            databases,
        };
    }
    if keys.is_empty() {
        return Approval {
            state: ApprovalState::NeedsNothing,
            why: None,
            new_permissions: Vec::new(),
            databases,
        };
    }
    let Some(record) = record.filter(|r| !r.hash.is_empty()) else {
        return ask(AskReason::First, keys);
    };
    let new: Vec<String> = keys
        .iter()
        .filter(|key| !record.permissions.contains(key))
        .cloned()
        .collect();
    if !new.is_empty() {
        return ask(AskReason::Widened, new);
    }
    if record.hash != hash {
        return ask(AskReason::Updated, Vec::new());
    }
    return Approval {
        state: ApprovalState::Allowed,
        why: None,
        new_permissions: Vec::new(),
        databases,
    };
}

/// Allows the app as its files and manifest are now, adding `databases` to those it may use. Takes the workspace's
/// lock.
pub fn allow(
    root: &Path,
    id: &str,
    hash: &str,
    manifest: &Manifest,
    databases: &[String],
) -> Result<(), String> {
    return workspace::locked(root, || {
        let mut records = read(root);
        let record = records.apps.entry(id.to_string()).or_default();
        record.hash = hash.to_string();
        record.permissions = permission_keys(manifest);
        add_databases(record, databases);
        record.time = chrono::Utc::now().timestamp();
        record.off = false;
        return write(root, &records);
    });
}

/// Adds a database the person connected the app to, by their own pick, without allowing anything else. Takes the
/// workspace's lock.
pub fn connect(root: &Path, id: &str, database: &str) -> Result<(), String> {
    return workspace::locked(root, || {
        let mut records = read(root);
        let record = records.apps.entry(id.to_string()).or_default();
        add_databases(record, &[database.to_string()]);
        return write(root, &records);
    });
}

/// Turns the app off on this device, or on again, keeping what the person allowed it. Takes the workspace's lock.
pub fn set_off(root: &Path, id: &str, off: bool) -> Result<(), String> {
    return workspace::locked(root, || {
        let mut records = read(root);
        let record = records.apps.entry(id.to_string()).or_default();
        if record.off == off {
            return Ok(());
        }
        record.off = off;
        return write(root, &records);
    });
}

/// Forgets what the person allowed the app, for a caller holding the workspace's lock, as `pages::apply` does when it
/// deletes an app
pub fn revoke_held(root: &Path, id: &str) -> Result<(), String> {
    let mut records = read(root);
    if records.apps.remove(id).is_none() {
        return Ok(());
    }
    return write(root, &records);
}

fn add_databases(record: &mut Record, databases: &[String]) {
    for database in databases {
        let database = database.trim_matches('/').to_string();
        if !database.is_empty() && !record.databases.contains(&database) {
            record.databases.push(database);
        }
    }
}

/// After Kioku wrote the app's files: moves the allowed hash from `before`, its files' hash before the write, to the
/// hash of its files now, when the person had allowed it as it was. A change made elsewhere in between leaves it, so
/// the app asks again. For a caller holding the workspace's lock, as `pages::apply` does.
pub fn carry(root: &Path, id: &str, before: &str) -> Result<(), String> {
    let mut records = read(root);
    let Some(record) = records.apps.get_mut(id) else {
        return Ok(());
    };
    if record.hash.is_empty() || record.hash != before {
        return Ok(());
    }
    let after = super::hash(root, id);
    if after == record.hash {
        return Ok(());
    }
    record.hash = after;
    return write(root, &records);
}

#[cfg(test)]
mod tests {
    use super::*;
    use kioku_format::apps::{Access, Permission, PermissionKind};

    fn manifest(network: &[&str]) -> Manifest {
        let mut manifest = Manifest::default();
        manifest.permissions.push(Permission {
            kind: PermissionKind::Database,
            database: Some("days".into()),
            can: vec![Access::Read],
            ..Permission::default()
        });
        for origin in network {
            manifest.permissions.push(Permission {
                kind: PermissionKind::Network,
                network: Some(origin.to_string()),
                ..Permission::default()
            });
        }
        return manifest;
    }

    #[test]
    fn asks_first_then_when_permissions_widen_or_files_change() {
        let m = manifest(&[]);
        assert_eq!(
            state(Some(&Manifest::default()), "h", None).state,
            ApprovalState::NeedsNothing
        );
        let first = state(Some(&m), "h", None);
        assert_eq!(first.why, Some(AskReason::First));
        assert_eq!(first.new_permissions, ["database:days:read"]);
        let record = Record {
            hash: "h".into(),
            permissions: permission_keys(&m),
            databases: vec!["daily".into()],
            ..Record::default()
        };
        let allowed = state(Some(&m), "h", Some(&record));
        assert_eq!(allowed.state, ApprovalState::Allowed);
        assert_eq!(allowed.databases, ["daily"]);
        assert_eq!(
            state(Some(&m), "other", Some(&record)).why,
            Some(AskReason::Updated)
        );
        let wider = state(
            Some(&manifest(&["https://api.example.com"])),
            "h",
            Some(&record),
        );
        assert_eq!(wider.why, Some(AskReason::Widened));
        assert_eq!(wider.new_permissions, ["network:https://api.example.com"]);
        // A connected database alone allows nothing
        let connected = Record {
            databases: vec!["daily".into()],
            ..Record::default()
        };
        assert_eq!(
            state(Some(&m), "h", Some(&connected)).why,
            Some(AskReason::First)
        );
        // Off keeps what was allowed, and doesn't run, even when it asks for nothing
        let off = Record {
            off: true,
            ..record.clone()
        };
        assert_eq!(state(Some(&m), "h", Some(&off)).state, ApprovalState::Off);
        assert_eq!(
            state(Some(&Manifest::default()), "", Some(&off)).state,
            ApprovalState::Off
        );
    }
}
