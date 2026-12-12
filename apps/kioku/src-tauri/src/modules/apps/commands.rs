//! The app's commands for the workspace's apps: listing them, allowing and revoking them on this device, the address
//! of an app's frame, its requests to the web, its block's data and its log.

use super::fetch::{self, AppRequest, AppResponse};
use super::logs::{self, AppLogEntry};
use super::{approvals, serve, AppInfo};
use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::database::definition;
use crate::modules::database::schema::Schemas;
use crate::modules::pages::apply::{self, Author, Done, Op};
use kioku_format::apps::{
    read_block_body, setting_values, write_block_body, AppBlock, AppSetting, AppSettingKind,
};
use kioku_format::database::PropertyType;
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

/// A request to the web the app makes through Kioku, to an origin it declares, while the person allows it
#[tauri::command(async)]
#[specta::specta]
pub fn app_fetch(
    root_path: String,
    id: String,
    request: AppRequest,
) -> Result<AppResponse, KiokuError> {
    let root = root(&root_path)?;
    let info = app(&root, &id)?;
    return fetch::fetch(&info, &request);
}

/// An app block's YAML body as the window shows it
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppBlockData {
    /// The databases it is connected to, by folder under the manifest's keys
    pub databases: BTreeMap<String, String>,
    /// Its other keys, the block's own data as written, `{}` when the body doesn't read
    // Note: serde_json's `Value` sends the bindings' export into an endless loop, so it is `unknown` there
    #[specta(type = specta_typescript::Unknown)]
    pub data: Value,
    /// The data with each setting's default where it has none, which the app's page reads
    #[specta(type = specta_typescript::Unknown)]
    pub values: Value,
    /// The keys of the required settings the block has no value for, which it waits for, saying "Set up"
    pub missing: Vec<String>,
    /// Why the body doesn't read, when it doesn't
    pub problem: Option<String>,
}

/// The block an identity names, ` example.habits.heatmap@1 `, in the app's manifest as it is now
fn block_of(root: &Path, identity: &str) -> Option<AppBlock> {
    let bare = identity.split('@').next().unwrap_or(identity);
    let version: u32 = identity
        .split_once('@')
        .and_then(|(_, v)| v.parse().ok())
        .unwrap_or(1);
    let (id, name) = bare.rsplit_once('.')?;
    let (manifest, _) = super::read_manifest(root, super::info(root, id)?.id.as_str());
    return manifest?
        .blocks
        .into_iter()
        .find(|block| block.name == name && version <= block.version);
}

/// An app block's YAML body read, with its settings worked out against the block's manifest and the databases it is
/// connected to
#[tauri::command(async)]
#[specta::specta]
pub fn read_app_block(
    root_path: String,
    identity: String,
    source: String,
) -> Result<AppBlockData, KiokuError> {
    let root = root(&root_path)?;
    let block = block_of(&root, &identity);
    let keys = block
        .as_ref()
        .map(|b| b.databases.clone())
        .unwrap_or_default();
    let body = match read_block_body(&source, &keys) {
        Ok(body) => body,
        Err(problem) => {
            let empty = Value::Object(serde_json::Map::new());
            return Ok(AppBlockData {
                databases: BTreeMap::new(),
                data: empty.clone(),
                values: empty,
                missing: Vec::new(),
                problem: Some(problem),
            });
        }
    };
    let settings = block.map(|b| b.settings).unwrap_or_default();
    let names = property_names(&root, &body.databases, &settings);
    let has = |setting: &AppSetting, name: &str| {
        let key = setting
            .database
            .clone()
            .or_else(|| keys.first().cloned())
            .unwrap_or_default();
        return names
            .get(&key)
            .is_some_and(|names| names.iter().any(|n| n == name));
    };
    let (values, missing) = setting_values(&settings, &body.data, &has);
    return Ok(AppBlockData {
        databases: body.databases,
        data: body.data,
        values,
        missing,
        problem: None,
    });
}

/// The property names of each connected database a property setting picks from, by key; none without such a setting
fn property_names(
    root: &Path,
    databases: &BTreeMap<String, String>,
    settings: &[AppSetting],
) -> BTreeMap<String, Vec<String>> {
    if !settings.iter().any(|s| s.kind == AppSettingKind::Property) {
        return BTreeMap::new();
    }
    let Ok(schemas) = Schemas::load(root) else {
        return BTreeMap::new();
    };
    return databases
        .iter()
        .filter_map(|(key, folder)| {
            let schema = schemas.databases.get(folder.trim_matches('/'))?;
            Some((
                key.clone(),
                schema.properties.iter().map(|p| p.name.clone()).collect(),
            ))
        })
        .collect();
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
    let keys = block_of(&root, &identity)
        .map(|b| b.databases)
        .unwrap_or_default();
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

/// The workspace's databases that fit each of the app's database shapes, by key: those with a property of each type
/// its template names, by folder
#[tauri::command(async)]
#[specta::specta]
pub fn fitting_databases(
    root_path: String,
    id: String,
) -> Result<BTreeMap<String, Vec<String>>, KiokuError> {
    let root = root(&root_path)?;
    let info = app(&root, &id)?;
    let shapes = info.manifest.map(|m| m.databases).unwrap_or_default();
    let schemas = Schemas::load(&root)?;
    let types: Vec<(String, Vec<PropertyType>)> = schemas
        .folders()
        .into_iter()
        .filter_map(|folder| {
            let read = schemas.definition(&folder)?;
            let database = definition::database(&folder, &read, &schemas);
            let kinds = database.properties.iter().map(|p| p.kind).collect();
            Some((folder, kinds))
        })
        .collect();
    return Ok(shapes
        .iter()
        .map(|shape| {
            let fitting = types
                .iter()
                .filter(|(_, kinds)| shape.fits(kinds))
                .map(|(folder, _)| folder.clone())
                .collect();
            (shape.key.clone(), fitting)
        })
        .collect());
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
        let read = read_app_block(
            root_path.clone(),
            identity.clone(),
            "database: daily\nhabit: Read\n".into(),
        )
        .unwrap();
        assert_eq!(read.databases[""], "daily");
        assert_eq!(read.data, serde_json::json!({ "habit": "Read" }));
        let broken = read_app_block(root_path.clone(), identity.clone(), "- a\n".into()).unwrap();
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
}
