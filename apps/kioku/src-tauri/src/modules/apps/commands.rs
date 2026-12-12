//! The app's commands for the workspace's apps: listing them, allowing and revoking them on this device, the address
//! of an app's frame, its requests to the web, its block's data, its settings, a database from its template and its
//! log. Reading a block against its connected databases and which databases fit an app are the database module's.

use super::fetch::{self, AppRequest, AppResponse};
use super::jobs::{self, DueJob, JobRun};
use super::logs::{self, AppLogEntry};
use super::package::{self, AppPackage};
use super::{approvals, device, serve, AppInfo};
use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::pages::app_writes::{self, RowWrite, RowWrote, Target};
use crate::modules::pages::apply::{self, Author, Base, Done, Merge, Op};
use kioku_format::apps::{setting_values, write_block_body, AppSetting, AppSettingKind};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::Path;

/// Every app of the workspace, by id, as this device sees it
#[tauri::command(async)]
#[specta::specta]
pub fn list_apps(root_path: String) -> Result<Vec<AppInfo>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(super::list(&root));
}

fn app(root: &Path, id: &str) -> Result<AppInfo, KiokuError> {
    return super::info(root, id).ok_or_else(|| {
        KiokuError::not_found(format!("The workspace has no app {id} in .kioku/apps/"))
    });
}

/// Allows the app as it is now on this device, with `databases` it may use besides those allowed before. Only the
/// person's click in the window calls it: an agent never allows an app.
#[tauri::command(async)]
#[specta::specta]
pub fn allow_app(
    root_path: String,
    id: String,
    databases: Vec<String>,
) -> Result<AppInfo, KiokuError> {
    let root = root(&root_path)?;
    let info = app(&root, &id)?;
    let Some(manifest) = &info.manifest else {
        return Err(KiokuError::invalid(format!(
            "{id} has no readable app.yaml, so there is nothing to allow"
        )));
    };
    approvals::allow(&root, &id, &info.hash, manifest, &databases)?;
    super::changed(&root);
    return app(&root, &id);
}

/// Connects the app to a database the person picked in its block, allowing it that database and nothing else
#[tauri::command(async)]
#[specta::specta]
pub fn connect_app_database(
    root_path: String,
    id: String,
    database: String,
) -> Result<AppInfo, KiokuError> {
    let root = root(&root_path)?;
    app(&root, &id)?;
    approvals::connect(&root, &id, &database)?;
    super::changed(&root);
    return app(&root, &id);
}

/// Turns the app off on this device, or on again, keeping what the person allowed it: off, it doesn't run
#[tauri::command(async)]
#[specta::specta]
pub fn set_app_on(root_path: String, id: String, on: bool) -> Result<AppInfo, KiokuError> {
    let root = root(&root_path)?;
    app(&root, &id)?;
    approvals::set_off(&root, &id, !on)?;
    super::changed(&root);
    return app(&root, &id);
}

/// The address the window frames the app's page `entry` at, one of its blocks' or views' pages, refused while the app
/// has problems or waits for the person's Allow
#[tauri::command(async)]
#[specta::specta]
pub fn app_frame_url(root_path: String, id: String, entry: String) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let info = app(&root, &id)?;
    if let Some(problem) = info.problems.first() {
        return Err(KiokuError::invalid(format!(
            "{id} has a problem in {}: {}",
            problem.field, problem.message
        )));
    }
    let is_entry = info.manifest.as_ref().is_some_and(|m| {
        m.blocks.iter().any(|b| b.entry == entry) || m.views.iter().any(|v| v.entry == entry)
    });
    if !is_entry {
        return Err(KiokuError::invalid(format!(
            "{entry} isn't the page of one of {id}'s blocks or views"
        )));
    }
    if !matches!(
        info.approval.state,
        approvals::ApprovalState::Allowed | approvals::ApprovalState::NeedsNothing
    ) {
        return Err(KiokuError::invalid(format!(
            "{id} waits for your Allow on this device"
        )));
    }
    return serve::frame_url(&root, &id, &entry).ok_or_else(|| {
        KiokuError::invalid("Kioku's local server for apps isn't running, so apps can't show")
    });
}

/// A request to the web the app makes through Kioku, to an origin it declares, while the person allows it, for its
/// job's run `run` when a job makes it, which counts against the run's limits
#[tauri::command(async)]
#[specta::specta]
pub fn app_fetch(
    root_path: String,
    id: String,
    request: AppRequest,
    run: Option<String>,
) -> Result<AppResponse, KiokuError> {
    let root = root(&root_path)?;
    let info = app(&root, &id)?;
    return fetch::fetch(&root, &info, &request, run.as_deref());
}

/// Sets a secret of the app on this device, or clears it with `None`; only the person's typing on the app's page
/// calls it, and nothing ever reads a value back to the window
#[tauri::command(async)]
#[specta::specta]
pub fn set_app_secret(
    root_path: String,
    id: String,
    name: String,
    value: Option<String>,
) -> Result<AppInfo, KiokuError> {
    let root = root(&root_path)?;
    let info = app(&root, &id)?;
    let declared = info
        .manifest
        .as_ref()
        .is_some_and(|m| m.secrets.iter().any(|s| s.name == name));
    if !declared {
        return Err(KiokuError::invalid(format!(
            "{} asks for no secret {name}",
            info.name
        )));
    }
    device::change(&root, &id, |state| {
        match value.map(|v| v.trim().to_string()) {
            Some(value) if !value.is_empty() => {
                state.secrets.insert(name.clone(), value);
            }
            _ => {
                state.secrets.remove(&name);
            }
        }
    })?;
    super::changed(&root);
    return app(&root, &id);
}

/// Sets one of the app's shared settings on this device, `None` taking it back to its default: a database setting's
/// value is a folder, which also allows the app that database as a block's pick does. A secret is set with
/// `set_app_secret`, so its value never comes back.
#[tauri::command(async)]
#[specta::specta]
pub fn set_app_setting(
    root_path: String,
    id: String,
    key: String,
    value: Option<AppData>,
) -> Result<AppInfo, KiokuError> {
    let root = root(&root_path)?;
    let info = app(&root, &id)?;
    let setting = info
        .manifest
        .as_ref()
        .and_then(|m| m.settings.iter().find(|s| s.key == key))
        .filter(|s| s.kind != AppSettingKind::Secret)
        .ok_or_else(|| KiokuError::invalid(format!("{} shares no setting {key}", info.name)))?;
    let value = value.map(|v| v.0).filter(|v| !v.is_null());
    let folder = match (&value, setting.kind) {
        (Some(Value::String(folder)), AppSettingKind::Database) => {
            let folder = folder.trim_matches('/').to_string();
            if !root.join(&folder).join("database.yaml").is_file() {
                return Err(KiokuError::not_found(format!("{folder} isn't a database")));
            }
            Some(folder)
        }
        (Some(_), AppSettingKind::Database) => {
            return Err(KiokuError::invalid(
                "A database setting's value is its folder",
            ))
        }
        _ => None,
    };
    device::change(&root, &id, |state| match value {
        Some(value) => {
            let value = folder.clone().map_or(value, Value::String);
            state.settings.insert(key.clone(), value);
        }
        None => {
            state.settings.remove(&key);
        }
    })?;
    if let Some(folder) = folder {
        approvals::connect(&root, &id, &folder)?;
    }
    super::changed(&root);
    return app(&root, &id);
}

/// Sets up the app's job on this device: connects its database `key` to the folder `database`, which allows the app
/// that database as a block's pick does, or sets its settings
#[tauri::command(async)]
#[specta::specta]
pub fn set_up_app_job(
    root_path: String,
    id: String,
    job: String,
    database: Option<JobConnect>,
    settings: Option<AppData>,
) -> Result<AppInfo, KiokuError> {
    let root = root(&root_path)?;
    let settings = match settings.map(|s| s.0) {
        Some(Value::Object(map)) => Some(map),
        Some(_) => return Err(KiokuError::invalid("A job's settings are an object by key")),
        None => None,
    };
    jobs::set_up(
        &root,
        &id,
        &job,
        database.map(|d| (d.key, d.folder)),
        settings,
    )?;
    return app(&root, &id);
}

/// A database a job is connected to, by its key in the manifest
#[derive(Debug, Clone, PartialEq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct JobConnect {
    pub key: String,
    pub folder: String,
}

/// Turns the app's job off on this device, or on again
#[tauri::command(async)]
#[specta::specta]
pub fn set_app_job_on(
    root_path: String,
    id: String,
    job: String,
    on: bool,
) -> Result<AppInfo, KiokuError> {
    let root = root(&root_path)?;
    jobs::set_on(&root, &id, &job, on)?;
    return app(&root, &id);
}

/// The jobs to run at `now`, milliseconds since 1970 by the window's clock: scheduled ones due, including those missed
/// while Kioku was closed, once, and those an agent asked for
#[tauri::command(async)]
#[specta::specta]
pub fn due_app_jobs(root_path: String, now: f64) -> Result<Vec<DueJob>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(jobs::due(&root, now as i64));
}

/// The jobs a change of the files `paths` runs, leaving out the jobs' apps' own writes
#[tauri::command(async)]
#[specta::specta]
pub fn app_jobs_for_change(
    root_path: String,
    paths: Vec<String>,
) -> Result<Vec<DueJob>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(jobs::for_change(&root, &paths));
}

/// Starts a run of the app's job, `trigger` saying what ran it: `schedule`, `change`, `manual` or `agent`
#[tauri::command(async)]
#[specta::specta]
pub fn start_app_job(
    root_path: String,
    id: String,
    job: String,
    trigger: String,
) -> Result<JobRun, KiokuError> {
    let root = root(&root_path)?;
    return jobs::start(&root, &id, &job, &trigger);
}

/// Ends the run `run`, which started at `at` by the window's clock, with why it failed, or what it said it did
#[tauri::command(async)]
#[specta::specta]
pub fn finish_app_job(
    root_path: String,
    run: String,
    at: f64,
    error: Option<String>,
    message: Option<String>,
) -> Result<(), KiokuError> {
    let root = root(&root_path)?;
    return jobs::finish(&root, &run, at as i64, error, message);
}

/// A write of the app's to a connected database's rows, a block's or view's, or its job's run `run`, credited to the
/// app, see `pages::app_writes`
#[tauri::command(async)]
#[specta::specta]
pub fn app_write(
    root_path: String,
    id: String,
    run: Option<String>,
    target: Target,
    write: RowWrite,
) -> Result<RowWrote, KiokuError> {
    let root = root(&root_path)?;
    return app_writes::write(&root, &id, run.as_deref(), &target, write);
}

/// What a `.kiokuapp` file holds, for the Add app sheet: the app, and what is new beside the workspace's app of its
/// id; a file that isn't a whole app says why. `source` is the file's path in the app, or its bytes in the browser.
#[tauri::command(async)]
#[specta::specta]
pub fn read_app_package(
    root_path: String,
    source: PackageSource,
) -> Result<AppPackage, KiokuError> {
    let root = root(&root_path)?;
    let bytes = source.bytes()?;
    return package::read(&root, &bytes).map_err(KiokuError::invalid);
}

/// Adds the app a `.kiokuapp` file holds, or updates the workspace's app of its id to it, as the person's change
/// through the one write pipeline, and allows it on this device as it is, in one step
#[tauri::command(async)]
#[specta::specta]
pub fn add_app_package(root_path: String, source: PackageSource) -> Result<AppInfo, KiokuError> {
    let root = root(&root_path)?;
    let bytes = source.bytes()?;
    let id = add_package(&root, &bytes).map_err(KiokuError::invalid)?;
    super::changed(&root);
    return app(&root, &id);
}

/// Adds the app a `.kiokuapp`'s `bytes` hold to the workspace at `root`, or updates its app of that id, as the person's
/// change, and allows it; answers its id. A text file is written from the one there, a picture put back whole, and a
/// file the new version leaves out deleted, so Changes shows the update file by file.
pub fn add_package(root: &Path, bytes: &[u8]) -> Result<String, String> {
    let id = package::read(root, bytes)?.id;
    let files = package::unpack(bytes)?;
    let folder = super::folder_of(root, &id);
    let rel = super::rel_folder(&id);
    let mut ops = Vec::new();
    let mut restored = Vec::new();
    for (path, bytes) in &files {
        let at = format!("{rel}/{path}");
        let current = std::fs::read(folder.join(path)).ok();
        if current.as_deref() == Some(bytes.as_slice()) {
            continue;
        }
        match String::from_utf8(bytes.clone()) {
            Ok(text) => ops.push(Op::Write {
                path: at,
                text,
                base: match current {
                    Some(current) => Base::Text(String::from_utf8_lossy(&current).to_string()),
                    None => Base::New,
                },
                merge: Merge::Never,
            }),
            Err(_) => {
                if current.is_some() {
                    ops.push(Op::Delete { path: at.clone() });
                }
                restored.push((at, bytes.clone()));
            }
        }
    }
    let mut gone = Vec::new();
    package::collect(&folder, "", &mut gone);
    for path in gone.into_iter().filter(|path| !files.contains_key(path)) {
        ops.push(Op::Delete {
            path: format!("{rel}/{path}"),
        });
    }
    if !restored.is_empty() {
        ops.push(Op::Restore { files: restored });
    }
    if !ops.is_empty() {
        apply::apply(root, &Author::You, ops).map_err(|e| e.message)?;
    }
    let info = super::info(root, &id).ok_or_else(|| "The app wasn't added.".to_string())?;
    let manifest = info.manifest.clone().unwrap_or_default();
    approvals::allow(root, &id, &info.hash, &manifest, &[])?;
    return Ok(id);
}

/// A `.kiokuapp` file: its path, as the app's file dialog or Finder gives it, or its bytes, as a browser reads them
#[derive(Debug, Clone, PartialEq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PackageSource {
    pub path: Option<String>,
    pub bytes: Option<Vec<u8>>,
}

impl PackageSource {
    fn bytes(self) -> Result<Vec<u8>, KiokuError> {
        if let Some(bytes) = self.bytes {
            return Ok(bytes);
        }
        let path = self
            .path
            .ok_or_else(|| KiokuError::invalid("Give the file's path or its bytes"))?;
        let size = std::fs::metadata(&path)
            .map_err(|e| KiokuError::invalid(format!("Can't read {path}: {e}")))?
            .len();
        if size > package::MAX_BYTES {
            return Err(KiokuError::invalid(package::too_big()));
        }
        return std::fs::read(&path)
            .map_err(|e| KiokuError::invalid(format!("Can't read {path}: {e}")));
    }
}

/// A block's own data, a JSON object, `unknown` in the bindings, see `AppBlockData`
#[derive(Debug, Clone, PartialEq, Deserialize, specta::Type)]
#[serde(transparent)]
pub struct AppData(#[specta(type = specta_typescript::Unknown)] pub Value);

/// An app block's YAML body with its databases and data, which the page then saves as any edit of the block
#[tauri::command(async)]
#[specta::specta]
pub fn with_app_block(
    root_path: String,
    identity: String,
    source: String,
    databases: BTreeMap<String, String>,
    data: AppData,
) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let keys = super::block(&root, &identity)
        .map(|b| b.databases)
        .unwrap_or_default();
    // The app's shared databases are set on its page, never in a block's YAML
    let manifest = super::block_app(&root, &identity).and_then(|info| info.manifest);
    let mut databases = databases;
    if let Some(manifest) = &manifest {
        databases.retain(|key, _| super::shared_database(&root, manifest, key).is_none());
    }
    return write_block_body(&source, &keys, &databases, &data.0).map_err(KiokuError::invalid);
}

/// An app's view's settings as read, see `AppBlockData`
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppViewSettings {
    /// The settings with each default where it has none
    #[specta(type = specta_typescript::Unknown)]
    pub values: Value,
    /// The keys of the required settings it has no value for
    pub missing: Vec<String>,
}

/// The settings of a view whose layout is the app's `layout`, `<app id>.<view name>`, over a database with the
/// properties named `properties`, worked out against the view's manifest entry, with `settings` as its `settings:`
/// holds them
#[tauri::command(async)]
#[specta::specta]
pub fn read_app_view_settings(
    root_path: String,
    layout: String,
    properties: Vec<String>,
    settings: AppData,
) -> Result<AppViewSettings, KiokuError> {
    let root = root(&root_path)?;
    let (id, name) = layout
        .rsplit_once('.')
        .ok_or_else(|| KiokuError::invalid(format!("{layout} isn't an app's layout")))?;
    let fields = super::info(&root, id)
        .and_then(|info| info.manifest)
        .and_then(|m| m.views.into_iter().find(|v| v.name == name))
        .map(|v| v.settings)
        .unwrap_or_default();
    let has = |_: &AppSetting, name: &str| properties.iter().any(|n| n == name);
    let (values, missing) = setting_values(&fields, &settings.0, &has);
    return Ok(AppViewSettings { values, missing });
}

/// Makes a database from the app's template for `key`, at the workspace's top, titled the shape's label and with its
/// properties, through the one write pipeline as the person's, and answers its folder. Connecting it is the window's
/// next step, the person's click as picking one is.
#[tauri::command(async)]
#[specta::specta]
pub fn create_app_database(
    root_path: String,
    id: String,
    key: String,
) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let info = app(&root, &id)?;
    let shape = info
        .manifest
        .and_then(|m| m.databases.into_iter().find(|shape| shape.key == key))
        .ok_or_else(|| KiokuError::not_found(format!("{id} has no database {key}")))?;
    let op = Op::CreateDatabase {
        folder: String::new(),
        title: kioku_format::title::escaped(&shape.label),
        last_among: None,
        properties: shape.properties,
    };
    return match apply::apply_one(&root, &Author::You, op)? {
        Done::Added(path) => Ok(path),
        _ => Err(KiokuError::from("The database wasn't made")),
    };
}

/// Adds what an app's frame logged to its log, which `kioku mcp`'s `app_logs` reads
#[tauri::command(async)]
#[specta::specta]
pub fn app_log(root_path: String, id: String, entries: Vec<AppLogEntry>) -> Result<(), KiokuError> {
    let root = root(&root_path)?;
    logs::append(&root, &id, &entries)?;
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing::opened;
    use approvals::{ApprovalState, AskReason};
    use std::fs;

    const WEATHER: &str = "id: example.weather\nname: Weather\nversion: 0.1.0\ndescription: The weather.\napi: 1\nblocks:\n  - name: today\n    label: Weather\n    description: Today's weather.\n    entry: weather.html\n    examples:\n      - \"```example.weather.today@1\\nplace: Lisbon\\n```\\n\"\npermissions:\n  - network: https://api.open-meteo.com\n    reason: The forecast.\n";

    #[test]
    fn asks_until_allowed_and_again_after_an_outside_change() {
        let dir = tempfile::tempdir().unwrap();
        opened(dir.path());
        let root_path = dir.path().to_string_lossy().to_string();
        let folder = dir.path().join(".kioku/apps/example.weather");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("app.yaml"), WEATHER).unwrap();
        fs::write(folder.join("weather.html"), "<p>Sun</p>").unwrap();

        let id = "example.weather".to_string();
        let apps = list_apps(root_path.clone()).unwrap();
        assert_eq!(apps[0].approval.why, Some(AskReason::First));
        let refused = app_frame_url(root_path.clone(), id.clone(), "weather.html".into());
        assert!(refused.unwrap_err().message.contains("Allow"));

        let allowed = allow_app(root_path.clone(), id.clone(), vec!["daily".into()]).unwrap();
        assert_eq!(allowed.approval.state, ApprovalState::Allowed);
        assert_eq!(allowed.approval.databases, ["daily"]);
        // Another entry than its pages is refused, also once allowed
        let other = app_frame_url(root_path.clone(), id.clone(), "app.yaml".into());
        assert!(other.is_err());

        // A change from outside Kioku asks again
        fs::write(folder.join("weather.html"), "<p>Rain</p>").unwrap();
        let after = list_apps(root_path.clone()).unwrap();
        assert_eq!(after[0].approval.why, Some(AskReason::Updated));

        // Off keeps the Allow and refuses the frame; on again, it is as it was
        allow_app(root_path.clone(), id.clone(), Vec::new()).unwrap();
        let off = set_app_on(root_path.clone(), id.clone(), false).unwrap();
        assert_eq!(off.approval.state, ApprovalState::Off);
        assert!(app_frame_url(root_path.clone(), id.clone(), "weather.html".into()).is_err());
        let on = set_app_on(root_path.clone(), id.clone(), true).unwrap();
        assert_eq!(on.approval.state, ApprovalState::Allowed);

        // Removing the app, the person's delete of its folder through the one pipeline, forgets the Allow
        crate::modules::pages::commands::remove_path(
            root_path.clone(),
            ".kioku/apps/example.weather".into(),
        )
        .unwrap();
        assert!(!folder.exists());
        assert!(list_apps(root_path.clone()).unwrap().is_empty());
        assert!(approvals::read(dir.path()).apps.is_empty());
    }

    #[test]
    fn kiokus_own_writes_keep_the_allow_while_permissions_stay() {
        use crate::modules::testing::{agent, agent_write, agent_writes, Edit};
        let dir = tempfile::tempdir().unwrap();
        opened(dir.path());
        let root = dir.path();
        let root_path = root.to_string_lossy().to_string();
        let folder = ".kioku/apps/example.weather";
        let new = |text: &str| Edit::Text {
            base: None,
            text: text.to_string(),
        };
        let author = agent("s1");
        agent_write(
            root,
            &author,
            &format!("{folder}/app.yaml"),
            new(WEATHER),
            "Start",
            None,
        )
        .unwrap();
        agent_write(
            root,
            &author,
            &format!("{folder}/weather.html"),
            new("<p>Sun</p>"),
            "Start",
            None,
        )
        .unwrap();
        let id = "example.weather".to_string();
        allow_app(root_path.clone(), id.clone(), Vec::new()).unwrap();

        agent_writes(root, "s1", &format!("{folder}/weather.html"), "<p>Rain</p>");
        let after = list_apps(root_path.clone()).unwrap();
        assert_eq!(after[0].approval.state, ApprovalState::Allowed);

        let wider = WEATHER.replace(
            "permissions:\n",
            "permissions:\n  - network: https://api.example.com\n    reason: More.\n",
        );
        agent_writes(root, "s1", &format!("{folder}/app.yaml"), &wider);
        let widened = list_apps(root_path).unwrap();
        assert_eq!(widened[0].approval.why, Some(AskReason::Widened));

        // The apps' folder is the one hidden place Kioku writes, a file's text, or a file or an app deleted
        for path in [
            ".kioku/other.txt",
            ".kioku/apps/example.weather/.hidden",
            ".kioku/apps/.x/a.js",
            "notes/.a.md",
        ] {
            let refused = agent_write(root, &author, path, new("x"), "Try", None);
            assert!(refused.is_err(), "{path}");
        }
        let deleted = agent_write(
            root,
            &author,
            &format!("{folder}/weather.html"),
            Edit::Delete,
            "Try",
            None,
        );
        assert!(deleted.is_ok() && !root.join(folder).join("weather.html").exists());
    }

    #[test]
    fn reads_and_writes_a_blocks_data_keeping_its_database() {
        let dir = tempfile::tempdir().unwrap();
        opened(dir.path());
        let root_path = dir.path().to_string_lossy().to_string();
        let identity = "example.habits.heatmap@1".to_string();
        let read = crate::modules::database::commands::read_app_block(
            root_path.clone(),
            identity.clone(),
            "database: daily\nhabit: Read\n".into(),
        )
        .unwrap();
        assert_eq!(read.databases[""], "daily");
        assert_eq!(read.data, serde_json::json!({ "habit": "Read" }));
        let broken = crate::modules::database::commands::read_app_block(
            root_path.clone(),
            identity.clone(),
            "- a\n".into(),
        )
        .unwrap();
        assert!(broken.problem.is_some());
        let written = with_app_block(
            root_path,
            identity,
            "database: daily\nhabit: Read\n".into(),
            read.databases,
            AppData(serde_json::json!({ "habit": "Workout" })),
        )
        .unwrap();
        assert_eq!(written, "database: daily\nhabit: Workout\n");
    }

    #[test]
    fn shares_the_apps_settings_with_its_blocks_and_jobs_never_writing_them_into_a_block() {
        let dir = tempfile::tempdir().unwrap();
        opened(dir.path());
        let root_path = dir.path().to_string_lossy().to_string();
        let feeds = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../tests/playground/workspace/.kioku/apps/example.feeds/app.yaml");
        let folder = dir.path().join(".kioku/apps/example.feeds");
        fs::create_dir_all(&folder).unwrap();
        fs::copy(feeds, folder.join("app.yaml")).unwrap();
        let id = "example.feeds".to_string();
        let identity = "example.feeds.latest@1".to_string();

        // The reading list is the app's, which its block and its job wait for
        let waits = list_apps(root_path.clone()).unwrap();
        assert_eq!(waits[0].missing_settings, ["Reading list"]);
        assert_eq!(waits[0].jobs[0].missing, ["Reading list"]);

        let made = create_app_database(root_path.clone(), id.clone(), "items".into()).unwrap();
        let set = set_app_setting(
            root_path.clone(),
            id,
            "items".into(),
            Some(AppData(serde_json::json!(made))),
        )
        .unwrap();
        assert!(set.missing_settings.is_empty());
        assert_eq!(
            set.jobs[0].databases[0].folder.as_deref(),
            Some(made.as_str())
        );
        assert_eq!(
            set.jobs[0].settings["feeds"]
                .as_str()
                .map(|f| f.contains("hnrss")),
            Some(true)
        );

        let read = crate::modules::database::commands::read_app_block(
            root_path.clone(),
            identity.clone(),
            String::new(),
        )
        .unwrap();
        assert_eq!(read.databases["items"], made);
        assert_eq!(read.values["count"], 8);
        let written = with_app_block(
            root_path,
            identity,
            String::new(),
            read.databases,
            AppData(serde_json::json!({ "count": 3 })),
        )
        .unwrap();
        assert_eq!(written, "count: 3\n");
    }
}
