//! The workspace's apps: folders under `.kioku/apps/<id>/`, each with an `app.yaml` manifest, that add blocks to pages
//! and layouts to databases' views. See `docs/apps.md`.
//!
//! - **Reading.** `list` reads every app's manifest through `kioku_format::apps`, adds the entries that aren't there,
//!   and hashes the folder's files, so the window and `kioku mcp` read one list with one set of problems.
//! - **Approval** is per device, in Kioku's local records, never in the workspace, see `approvals`: what this device
//!   allowed an app, and when to ask again.
//! - **Frames.** The app's pages run in sandboxed frames that the loopback server serves, see `serve`; they reach
//!   the window over a message channel, and the web only through `fetch`, by the origins the app declares.
//! - **Writes** of an app's files go through `pages::apply` like any other, which keeps an approval across Kioku's own
//!   writes, see `approvals::carry`. An app's own writes to rows are credited to it, see `pages::app_writes`.
//! - **Jobs** run an app's functions without a page while Kioku is open, see `jobs`; what an app keeps on this device
//!   beside its approval, its secrets and its jobs' runs, is in `device`.
//! - **Packages**, `.kiokuapp` files, carry an app from one workspace to another, see `package`.

pub mod approvals;
pub mod commands;
pub mod device;
pub mod fetch;
pub mod icon;
pub mod jobs;
pub mod lint;
pub mod logs;
pub mod package;
pub mod serve;
pub mod syntax;
pub mod templates;

use crate::environment::events;
use crate::modules::files::watcher::AppsChanged;
use approvals::Approval;
use kioku_format::apps::{self as format, Manifest, Problem, APPS_FOLDER, MANIFEST};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

/// An app of the workspace as this device sees it
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    /// Its folder's name, which its manifest's `id` must be
    pub id: String,
    /// `.kioku/apps/<id>`, workspace-relative
    pub folder: String,
    /// `None` when `app.yaml` is missing or isn't a YAML mapping
    pub manifest: Option<Manifest>,
    /// The manifest's name, else the id
    pub name: String,
    /// Its icon as the window draws it, `None` for one it draws the app's initial for
    pub icon: Option<icon::AppIcon>,
    /// What is wrong with it: its manifest's problems, and entries its folder doesn't hold
    pub problems: Vec<Problem>,
    /// Its files as they are now, see `hash`
    pub hash: String,
    pub approval: Approval,
    /// Its jobs as this device runs them
    pub jobs: Vec<jobs::JobInfo>,
    /// Its secrets, and whether each is set on this device
    pub secrets: Vec<SecretInfo>,
    /// The values of the settings its parts share on this device, each default where it has none, a database's by
    /// its folder, secrets left out
    #[specta(type = specta_typescript::Unknown)]
    pub settings: serde_json::Value,
    /// The labels of its required shared settings without a value here, secrets among them, which its blocks and jobs
    /// wait for, saying so with a way to its page
    pub missing_settings: Vec<String>,
}

/// A secret an app asks for, as the window shows it: never its value
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SecretInfo {
    pub name: String,
    pub label: String,
    pub help: Option<String>,
    pub origin: String,
    pub required: bool,
    pub is_set: bool,
}

/// The folder of the app `id`
pub fn folder_of(root: &Path, id: &str) -> PathBuf {
    return root.join(APPS_FOLDER).join(id);
}

/// The app's folder's relative path, `.kioku/apps/<id>`
pub fn rel_folder(id: &str) -> String {
    return format!("{APPS_FOLDER}/{id}");
}

/// The id of the app a workspace-relative path is in, `None` outside every app's folder
pub fn app_of(rel: &str) -> Option<&str> {
    let rest = rel.strip_prefix(APPS_FOLDER)?.strip_prefix('/')?;
    return Some(rest.split('/').next().unwrap_or(rest)).filter(|id| !id.is_empty());
}

/// Every app of the workspace, by id
pub fn list(root: &Path) -> Vec<AppInfo> {
    let Ok(entries) = fs::read_dir(root.join(APPS_FOLDER)) else {
        return Vec::new();
    };
    let mut ids: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| !name.starts_with('.'))
        .collect();
    ids.sort();
    let records = approvals::read(root);
    return ids
        .iter()
        .map(|id| info_with(root, id, records.apps.get(id)))
        .collect();
}

/// The app `id`, `None` when the workspace has no folder of that name
pub fn info(root: &Path, id: &str) -> Option<AppInfo> {
    if id.is_empty() || id.contains('/') || id.starts_with('.') || !folder_of(root, id).is_dir() {
        return None;
    }
    let records = approvals::read(root);
    return Some(info_with(root, id, records.apps.get(id)));
}

fn info_with(root: &Path, id: &str, record: Option<&approvals::Record>) -> AppInfo {
    let (manifest, problems) = read_manifest(root, id);
    let hash = hash(root, id);
    let approval = approvals::state(manifest.as_ref(), &hash, record);
    let jobs = jobs::infos(root, manifest.as_ref(), id, approval.state);
    let device = device::read(root, id);
    let secrets = manifest
        .as_ref()
        .map(|m| {
            m.secrets
                .iter()
                .map(|s| SecretInfo {
                    name: s.name.clone(),
                    label: s.label.clone(),
                    help: s.help.clone(),
                    origin: s.origin.clone(),
                    required: s.required,
                    is_set: device
                        .secrets
                        .get(&s.name)
                        .is_some_and(|v| !v.trim().is_empty()),
                })
                .collect()
        })
        .unwrap_or_default();
    let (settings, missing_settings) = manifest.as_ref().map_or_else(
        || {
            (
                serde_json::Value::Object(serde_json::Map::new()),
                Vec::new(),
            )
        },
        |m| shared_settings(root, m, &device),
    );
    return AppInfo {
        id: id.to_string(),
        folder: rel_folder(id),
        name: manifest
            .as_ref()
            .map(|m| m.name.clone())
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| id.to_string()),
        icon: icon::resolve(&folder_of(root, id), manifest.as_ref()),
        manifest,
        problems,
        hash,
        approval,
        jobs,
        secrets,
        settings,
        missing_settings,
    };
}

/// The app's shared settings on this device: their values with each default, a database's by its folder while the
/// folder is a database, secrets left out; and the labels of the required ones without a value, secrets among them
pub fn shared_settings(
    root: &Path,
    manifest: &Manifest,
    device: &device::DeviceState,
) -> (serde_json::Value, Vec<String>) {
    let fields: Vec<format::AppSetting> = manifest
        .settings
        .iter()
        .filter(|s| s.kind != format::AppSettingKind::Secret)
        .cloned()
        .collect();
    let mut given = device.settings.clone();
    given.retain(|key, value| {
        fields.iter().find(|s| &s.key == key).is_some_and(|s| {
            s.kind != format::AppSettingKind::Database
                || value
                    .as_str()
                    .is_some_and(|folder| root.join(folder).join("database.yaml").is_file())
        })
    });
    // A property setting holds a name the window picked from its database
    let has = |_: &format::AppSetting, name: &str| !name.is_empty();
    let (values, unset) = format::setting_values(&fields, &serde_json::Value::Object(given), &has);
    let mut missing: Vec<String> = unset
        .iter()
        .filter_map(|key| {
            fields
                .iter()
                .find(|s| &s.key == key)
                .map(|s| s.label.clone())
        })
        .collect();
    missing.extend(jobs::missing_secrets(manifest, &device.secrets));
    return (values, missing);
}

/// The folder of the app's shared database setting `key` on this device, `None` for a key that is a part's own or isn't
/// set
pub fn shared_database(root: &Path, manifest: &Manifest, key: &str) -> Option<Option<String>> {
    if !manifest
        .settings
        .iter()
        .any(|s| s.kind == format::AppSettingKind::Database && s.key == key)
    {
        return None;
    }
    let id = &manifest.id;
    let device = device::read(root, id);
    return Some(
        device
            .settings
            .get(key)
            .and_then(|v| v.as_str())
            .filter(|folder| root.join(folder).join("database.yaml").is_file())
            .map(str::to_string),
    );
}

/// The app's manifest as far as it reads, with its problems and the entries its folder doesn't hold
pub fn read_manifest(root: &Path, id: &str) -> (Option<Manifest>, Vec<Problem>) {
    let folder = folder_of(root, id);
    let Ok(text) = fs::read_to_string(folder.join(MANIFEST)) else {
        return (
            None,
            vec![Problem {
                field: MANIFEST.to_string(),
                message: format!(
                    "The app has no app.yaml. Add .kioku/apps/{id}/app.yaml with its id, name, version, description, api and blocks."
                ),
            }],
        );
    };
    let (manifest, mut problems) = format::read(&text, id);
    if let Some(manifest) = &manifest {
        let entries = manifest
            .blocks
            .iter()
            .enumerate()
            .map(|(i, b)| (format!("blocks[{i}].entry"), &b.entry))
            .chain(
                manifest
                    .views
                    .iter()
                    .enumerate()
                    .map(|(i, v)| (format!("views[{i}].entry"), &v.entry)),
            )
            .chain(
                manifest
                    .jobs
                    .iter()
                    .enumerate()
                    .map(|(i, j)| (format!("jobs[{i}].entry"), &j.entry)),
            );
        let icon = manifest
            .icon
            .as_ref()
            .filter(|icon| format::icon_image(icon).is_some())
            .map(|icon| ("icon".to_string(), icon));
        for (field, entry) in entries.chain(icon) {
            let is_there = format::is_relative_path(entry) && folder.join(entry).is_file();
            if format::is_relative_path(entry) && !is_there {
                let key = if field == "icon" { "icon" } else { "entry" };
                problems.push(Problem {
                    field,
                    message: format!(
                        "The app's folder has no {entry}. Add the file, or point `{key}` at the file it names."
                    ),
                });
            }
        }
    }
    return (manifest, problems);
}

/// A hash of the app's files as they are, their paths and bytes in the order of their paths, which changes with any
/// of them; hidden files and folders inside are left out. `""` for an app without files.
pub fn hash(root: &Path, id: &str) -> String {
    let folder = folder_of(root, id);
    let mut found = Vec::new();
    collect(&folder, "", &mut found);
    if found.is_empty() {
        return String::new();
    }
    found.sort();
    let mut hash = sha1_smol::Sha1::new();
    for rel in found {
        let Ok(bytes) = fs::read(folder.join(&rel)) else {
            continue;
        };
        hash.update(rel.as_bytes());
        hash.update(&[0]);
        hash.update(&(bytes.len() as u64).to_le_bytes());
        hash.update(&bytes);
    }
    return hash.digest().to_string();
}

/// The files below `folder`, relative to the app's folder, not through links
fn collect(folder: &Path, prefix: &str, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let rel = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        match entry.file_type() {
            Ok(t) if t.is_dir() => collect(&entry.path(), &rel, out),
            Ok(t) if t.is_file() => out.push(rel),
            _ => {}
        }
    }
}

/// Whether an app of the workspace declares the view layout `name`, `<app id>.<view name>`, which a database's view
/// names in its `type:`; whether the person allowed the app doesn't matter, since the view shows it either way
pub fn declares_layout(root: &Path, name: &str) -> bool {
    let Some((id, view)) = name.split('@').next().unwrap_or(name).rsplit_once('.') else {
        return false;
    };
    if id.is_empty() || id.starts_with('.') || id.contains('/') {
        return false;
    }
    let Ok(text) = fs::read_to_string(folder_of(root, id).join(MANIFEST)) else {
        return false;
    };
    return format::read(&text, id)
        .0
        .is_some_and(|manifest| manifest.views.iter().any(|v| v.name == view));
}

/// Tells the window the workspace's apps changed, after Kioku wrote or allowed one
pub fn changed(root: &Path) {
    events::emit(&AppsChanged {
        root: root.to_string_lossy().trim_end_matches('/').to_string(),
    });
}

/// The app of the block an identity names, `example.habits.heatmap@1`
pub fn block_app(root: &Path, identity: &str) -> Option<AppInfo> {
    let bare = identity.split('@').next().unwrap_or(identity);
    let (id, _) = bare.rsplit_once('.')?;
    return info(root, id);
}

/// The block an identity names, ` example.habits.heatmap@1 `, in the app's manifest as it is now
pub fn block(root: &Path, identity: &str) -> Option<kioku_format::apps::AppBlock> {
    let bare = identity.split('@').next().unwrap_or(identity);
    let version: u32 = identity
        .split_once('@')
        .and_then(|(_, v)| v.parse().ok())
        .unwrap_or(1);
    let (id, name) = bare.rsplit_once('.')?;
    let (manifest, _) = read_manifest(root, info(root, id)?.id.as_str());
    return manifest?
        .blocks
        .into_iter()
        .find(|block| block.name == name && version <= block.version);
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) const HELLO: &str = "id: example.hello\nname: Hello\nversion: 0.1.0\ndescription: Says hello.\napi: 1\nblocks:\n  - name: hello\n    label: Hello\n    description: A greeting.\n    entry: hello.html\n    examples:\n      - \"```example.hello.hello@1\\ntext: Hi\\n```\\n\"\n";

    fn write(root: &Path, rel: &str, text: &str) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    #[test]
    fn lists_apps_with_their_problems_and_a_hash_of_their_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert!(list(root).is_empty());
        write(root, ".kioku/apps/example.hello/app.yaml", HELLO);
        write(
            root,
            ".kioku/apps/example.broken/app.yaml",
            "- not a manifest\n",
        );
        let apps = list(root);
        assert_eq!(
            apps.iter().map(|a| a.id.as_str()).collect::<Vec<_>>(),
            ["example.broken", "example.hello"]
        );
        assert_eq!(apps[0].problems[0].field, "app.yaml");
        assert!(apps[0].manifest.is_none());
        // The block's page is missing
        assert_eq!(apps[1].problems[0].field, "blocks[0].entry");
        assert_eq!(apps[1].name, "Hello");

        let before = hash(root, "example.hello");
        write(root, ".kioku/apps/example.hello/hello.html", "<p>Hi</p>");
        let after = hash(root, "example.hello");
        assert_ne!(before, after);
        write(root, ".kioku/apps/example.hello/.DS_Store", "x");
        assert_eq!(hash(root, "example.hello"), after);
        assert!(info(root, "example.hello").unwrap().problems.is_empty());
        assert!(info(root, "../x").is_none());
    }

    #[test]
    fn tells_which_app_a_path_is_in() {
        assert_eq!(
            app_of(".kioku/apps/example.hello/hello.html"),
            Some("example.hello")
        );
        assert_eq!(app_of(".kioku/apps/example.hello"), Some("example.hello"));
        assert_eq!(app_of(".kioku/apps"), None);
        assert_eq!(app_of("notes/a.md"), None);
    }
}
