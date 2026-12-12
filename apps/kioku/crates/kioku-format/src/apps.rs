//! An app's manifest, `.kioku/apps/<id>/app.yaml`: what the app is, the blocks and database views it adds, the shapes
//! of database it connects to and the permissions it asks for (SPEC section 12).
//!
//! [`read`] takes the manifest's text and its folder's name and answers the manifest as far as it reads, with every
//! problem found, each naming its field and saying the fix, so a person, an agent's `check_app` and the window read
//! one list. It also owns what permissions an app holds as words ([`permission_keys`]), which web origins it may
//! reach ([`origin_allowed`]) and how an app block's YAML body is read and written ([`read_block_body`],
//! [`write_block_body`]).
//!
//! ```
//! use kioku_format::apps;
//!
//! let text = "id: example.hello\nname: Hello\nversion: 0.1.0\ndescription: Says hello.\napi: 1\n\
//!     blocks:\n  - name: hello\n    label: Hello\n    description: A greeting.\n    entry: hello.html\n    \
//!     examples: [\"```example.hello.hello@1\\ntext: Hi\\n```\\n\"]\n";
//! let (manifest, problems) = apps::read(text, "example.hello");
//! assert!(problems.is_empty(), "{problems:?}");
//! assert_eq!(manifest.unwrap().blocks[0].name, "hello");
//! ```

use crate::database::{self, PropertyType};
use crate::yaml::{self, Hash, Yaml};
use serde_json::{Map, Value};

/// The manifest's file name in an app's folder
pub const MANIFEST: &str = "app.yaml";

/// The folder holding the workspace's apps, one folder each named by the app's id
pub const APPS_FOLDER: &str = ".kioku/apps";

/// The host API versions this reader knows
pub const API_VERSION: u32 = 1;

/// An app's manifest, as far as it reads
#[derive(Debug, Clone, PartialEq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub struct Manifest {
    /// `owner.name`, an identity as a block's (body spec section 9.2), the name of the app's folder
    pub id: String,
    /// What a person calls it, "Habits"
    pub name: String,
    /// The app's own version, free text such as `0.1.0`
    pub version: String,
    /// What it does, in a sentence
    pub description: String,
    /// Its mark where a person sees the app: one emoji, or the path of a square PNG, SVG or WebP image in its folder,
    /// `icon.png`, which `icon_image` tells apart
    pub icon: Option<String>,
    /// Who made it
    pub author: Option<String>,
    /// The host API it was written for
    pub api: u32,
    /// The shapes of database a person connects it to, in the order written
    pub databases: Vec<DatabaseShape>,
    /// The blocks it adds to pages
    pub blocks: Vec<AppBlock>,
    /// The layouts it adds to databases' views
    pub views: Vec<AppView>,
    /// What it may do, each with the developer's reason
    pub permissions: Vec<Permission>,
    /// Its background functions, which run without a page while Kioku is open
    pub jobs: Vec<AppJob>,
    /// The settings its parts share, set once on the app's page on each device: its databases, its secrets and
    /// values every block and job reads, in the order written. A part's own settings are the part's.
    pub settings: Vec<AppSetting>,
    /// Its `secret` settings, which Kioku puts into its requests, read from `settings`
    pub secrets: Vec<AppSecret>,
}

/// A shape of database an app works with, which a person connects a real database to
#[derive(Debug, Clone, PartialEq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub struct DatabaseShape {
    /// The key blocks, views and permissions name it by, `days`
    pub key: String,
    /// What a person calls it, "Daily log"
    pub label: String,
    /// What it holds, in a sentence
    pub description: Option<String>,
    /// Its template: the properties a database of this shape has, by the name a new one gets and their type, in the
    /// order written. A database fits when it has a property of each type, whatever their names.
    pub properties: Vec<ShapeProperty>,
}

/// A property of a database shape's template, `Date: date`
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
pub struct ShapeProperty {
    /// The name a database made from the template gives it
    pub name: String,
    /// Its type, `type:` as the window reads it
    #[cfg_attr(feature = "specta", serde(rename = "type"))]
    pub kind: PropertyType,
}

impl DatabaseShape {
    /// Whether a database with properties of `types` fits the shape: one of each type its template has
    #[must_use]
    pub fn fits(&self, types: &[PropertyType]) -> bool {
        self.properties.iter().all(|p| types.contains(&p.kind))
    }
}

/// The property types a database template may name: those a new property needs nothing more for
pub const TEMPLATE_TYPES: [PropertyType; 11] = [
    PropertyType::Text,
    PropertyType::Number,
    PropertyType::Select,
    PropertyType::MultiSelect,
    PropertyType::Status,
    PropertyType::Date,
    PropertyType::Checkbox,
    PropertyType::Url,
    PropertyType::Email,
    PropertyType::Phone,
    PropertyType::Files,
];

/// A block an app adds, written ` ```<app id>.<name>@<version> ` with a YAML body
#[derive(Debug, Clone, PartialEq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub struct AppBlock {
    /// Its name in the app, the identity's last part, `heatmap`
    pub name: String,
    /// The version of its body's format, 1 unless written
    pub version: u32,
    /// What the `/` menu calls it
    pub label: String,
    /// What it shows, in a sentence
    pub description: String,
    /// A name from the editor's icon set
    pub icon: Option<String>,
    /// Words the `/` menu finds it by besides its label
    pub keywords: Vec<String>,
    /// The page it shows, relative to the app's folder
    pub entry: String,
    /// The keys of the database shapes it connects to, in the order written: `database: days`, or
    /// `databases: [tasks, days]`
    pub databases: Vec<String>,
    /// Its height in pixels before its page tells its own
    pub height: Option<u32>,
    /// Markdown holding the block as it is written
    pub examples: Vec<String>,
    /// What a person sets in its Settings, in the order shown
    pub settings: Vec<AppSetting>,
}

/// A layout an app adds to a database's views, `type: <app id>.<name>` in `database.yaml`
#[derive(Debug, Clone, PartialEq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub struct AppView {
    /// Its name in the app, `year`
    pub name: String,
    /// What the view menu calls it
    pub label: String,
    /// What it shows, in a sentence
    pub description: Option<String>,
    /// A name from the editor's icon set
    pub icon: Option<String>,
    /// The page it shows, relative to the app's folder
    pub entry: String,
    /// The key of the database shape it shows
    pub database: String,
    /// What a person sets in View settings › Layout, in the order shown
    pub settings: Vec<AppSetting>,
}

/// A job an app runs without a page while Kioku is open: on a schedule, after a database changed, or when a person or
/// an agent runs it
#[derive(Debug, Clone, PartialEq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub struct AppJob {
    /// Its name in the app, `sync`
    pub name: String,
    /// What a person calls it, "Fetch feeds"
    pub label: String,
    /// What it does, in a sentence, which its permission line says
    pub description: Option<String>,
    /// The module it runs, relative to the app's folder, whose default export is the job's function
    pub entry: String,
    /// The keys of the database shapes it works with, as a block's
    pub databases: Vec<String>,
    /// Minutes between runs, `schedule: 1h`, at least [`MIN_SCHEDULE`]
    pub schedule: Option<u32>,
    /// The key of the database whose changes run it, `change: tasks`, one of `databases`
    pub change: Option<String>,
    /// Whether a person's Run now or an agent may run it
    pub manual: bool,
    /// What a person sets on the app's page, as a block's settings
    pub settings: Vec<AppSetting>,
}

/// The fewest minutes between two runs of a scheduled job
pub const MIN_SCHEDULE: u32 = 15;
/// The most minutes between two runs of a scheduled job, a week
pub const MAX_SCHEDULE: u32 = 7 * 24 * 60;

/// A value a person gives an app on their device, such as an API token, which Kioku puts into the app's requests to
/// `origin` where a request names it, `{{secret.NAME}}`, so the app's code never holds it
#[derive(Debug, Clone, PartialEq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub struct AppSecret {
    /// How a request names it, `GITHUB_TOKEN`
    pub name: String,
    /// What the field is called, "Personal access token"
    pub label: String,
    /// Where a person gets one, an https URL
    pub help: Option<String>,
    /// The one origin it is sent to, one the app's network permissions allow
    pub origin: String,
    /// Whether the app waits, saying "Set up", until it is set; `true` unless written
    pub required: bool,
}

/// A setting of a block or view: a field of its Settings, which Kioku draws and writes into its data under `key`
#[derive(Debug, Clone, PartialEq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub struct AppSetting {
    /// The key of the block's data it is kept under, `habit`
    pub key: String,
    /// What it holds, `type:` as the window reads it
    #[cfg_attr(feature = "specta", serde(rename = "type"))]
    pub kind: AppSettingKind,
    /// What the field is called, "Habit"
    pub label: String,
    /// A line under the field
    pub description: Option<String>,
    /// Its value while the person set none
    pub default: Option<AppSettingValue>,
    /// Whether the block waits, saying "Set up", until it is set
    pub required: bool,
    /// A select's choices
    pub options: Vec<AppSettingOption>,
    /// A property's types it may be of; any without them
    pub types: Vec<PropertyType>,
    /// A property's database key, the block's only one without it
    pub database: Option<String>,
    /// Whether a property setting holds a list of properties
    pub multiple: bool,
    /// The origin a secret setting is sent to, which a `network` permission declares
    pub origin: Option<String>,
    /// Where a person gets a secret, an `https` address
    pub help: Option<String>,
}

/// What a setting holds
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "snake_case"))]
pub enum AppSettingKind {
    /// A line of text
    #[default]
    Text,
    /// A number
    Number,
    /// One of its `options`
    Select,
    /// `true` or `false`
    Toggle,
    /// A day, `2026-12-12`
    Date,
    /// The name of a property of a connected database, or a list of names with `multiple`
    Property,
    /// The database of the app's shape of the setting's key, by folder; the app's settings only
    Database,
    /// A value the app needs and never holds, such as a token, kept on the device; the app's settings only
    Secret,
}

impl AppSettingKind {
    const ALL: [AppSettingKind; 8] = [
        AppSettingKind::Text,
        AppSettingKind::Number,
        AppSettingKind::Select,
        AppSettingKind::Toggle,
        AppSettingKind::Date,
        AppSettingKind::Property,
        AppSettingKind::Database,
        AppSettingKind::Secret,
    ];

    /// Whether only the app's own settings hold it, as what its parts share
    #[must_use]
    pub fn is_app_only(self) -> bool {
        matches!(self, AppSettingKind::Database | AppSettingKind::Secret)
    }

    /// Its word in `type:`
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            AppSettingKind::Text => "text",
            AppSettingKind::Number => "number",
            AppSettingKind::Select => "select",
            AppSettingKind::Toggle => "toggle",
            AppSettingKind::Date => "date",
            AppSettingKind::Property => "property",
            AppSettingKind::Database => "database",
            AppSettingKind::Secret => "secret",
        }
    }

    fn parse(word: &str) -> Option<AppSettingKind> {
        AppSettingKind::ALL
            .into_iter()
            .find(|kind| kind.name() == word)
    }
}

/// A choice of a select setting
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
pub struct AppSettingOption {
    /// What the data holds, `bar`
    pub value: String,
    /// What the person reads, "Bar chart"
    pub label: String,
}

/// A setting's value as its default is written
#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(untagged))]
pub enum AppSettingValue {
    /// A toggle's
    Toggle(bool),
    /// A number's
    Number(f64),
    /// A text's, a select's, a day or a property's name
    Text(String),
    /// A property setting's names with `multiple`
    List(Vec<String>),
}

impl AppSettingValue {
    /// The value as JSON, as the block's data holds it
    #[must_use]
    pub fn json(&self) -> Value {
        match self {
            AppSettingValue::Toggle(b) => Value::Bool(*b),
            AppSettingValue::Number(n) => {
                serde_json::Number::from_f64(*n).map_or(Value::Null, |n| {
                    n.as_f64()
                        .filter(|f| f.fract() == 0.0 && f.abs() < 1e15)
                        .map_or(Value::Number(n), |f| Value::from(f as i64))
                })
            }
            AppSettingValue::Text(text) => Value::String(text.clone()),
            AppSettingValue::List(items) => {
                Value::Array(items.iter().cloned().map(Value::String).collect())
            }
        }
    }
}

/// What an app may do: work with a connected database, or reach a web origin
#[derive(Debug, Clone, PartialEq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "camelCase"))]
pub struct Permission {
    /// A database's or the network's
    pub kind: PermissionKind,
    /// The database shape's key, for a database permission
    pub database: Option<String>,
    /// What it may do with that database's rows
    pub can: Vec<Access>,
    /// The origin, for a network permission, `https://api.open-meteo.com`
    pub network: Option<String>,
    /// Why, in the developer's words, shown when a person is asked
    pub reason: String,
}

/// Which permission
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "snake_case"))]
pub enum PermissionKind {
    /// Rows of the database a person connects
    #[default]
    Database,
    /// Requests to a web origin, made by Kioku for the app
    Network,
}

/// What an app may do with a connected database's rows
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "snake_case"))]
pub enum Access {
    /// Read its rows and properties
    Read,
    /// Change rows' properties
    Update,
    /// Add rows
    Create,
}

impl Access {
    /// Its word in `can:`
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Access::Read => "read",
            Access::Update => "update",
            Access::Create => "create",
        }
    }

    fn parse(word: &str) -> Option<Access> {
        [Access::Read, Access::Update, Access::Create]
            .into_iter()
            .find(|access| access.name() == word)
    }
}

/// Something wrong with a manifest: the field, such as `permissions[1].network`, and what to do, in a sentence or two
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
pub struct Problem {
    /// Where, such as `permissions[1].network`, or `app.yaml` for the whole file
    pub field: String,
    /// What is wrong and how to fix it
    pub message: String,
}

impl Problem {
    fn new(field: impl Into<String>, message: impl Into<String>) -> Problem {
        Problem {
            field: field.into(),
            message: message.into(),
        }
    }
}

const TOP_KEYS: &[&str] = &[
    "id",
    "name",
    "version",
    "description",
    "icon",
    "author",
    "api",
    "databases",
    "blocks",
    "views",
    "permissions",
    "jobs",
    "settings",
];
const JOB_KEYS: &[&str] = &[
    "name",
    "label",
    "description",
    "entry",
    "database",
    "databases",
    "schedule",
    "change",
    "manual",
    "settings",
];
const SHAPE_KEYS: &[&str] = &["label", "description", "properties"];
const SETTING_KEYS: &[&str] = &[
    "type",
    "label",
    "description",
    "default",
    "required",
    "options",
    "types",
    "database",
    "multiple",
    "origin",
    "help",
];
const BLOCK_KEYS: &[&str] = &[
    "name",
    "version",
    "label",
    "description",
    "icon",
    "keywords",
    "entry",
    "database",
    "databases",
    "height",
    "examples",
    "settings",
];
const VIEW_KEYS: &[&str] = &[
    "name",
    "label",
    "description",
    "icon",
    "entry",
    "database",
    "settings",
];
const DATABASE_PERMISSION_KEYS: &[&str] = &["database", "can", "reason"];
const NETWORK_PERMISSION_KEYS: &[&str] = &["network", "reason"];

/// The manifest `text` holds, read from the folder named `folder`, as far as it reads, and every problem found. `None`
/// when the text isn't a YAML mapping.
#[must_use]
pub fn read(text: &str, folder: &str) -> (Option<Manifest>, Vec<Problem>) {
    let doc = match yaml::to_json(text) {
        Ok(Value::Object(doc)) => doc,
        Ok(_) => {
            return (
                None,
                vec![Problem::new(
                    MANIFEST,
                    "app.yaml must be a YAML mapping of the app's keys, starting with `id:` and `name:`.",
                )],
            )
        }
        Err(error) => {
            return (
                None,
                vec![Problem::new(
                    MANIFEST,
                    format!("app.yaml doesn't read as YAML: {error}. Fix the line it names."),
                )],
            )
        }
    };
    let mut reader = Reader {
        problems: Vec::new(),
        yaml: yaml::first(text).ok().flatten().unwrap_or(Yaml::BadValue),
    };
    let manifest = reader.manifest(&doc, folder);
    (Some(manifest), reader.problems)
}

struct Reader {
    problems: Vec<Problem>,
    /// The manifest as YAML, whose mappings keep the order the file writes their keys in
    yaml: Yaml,
}

/// The entries of `map` in the order the file writes them, which `node`, the mapping as YAML, keeps and JSON doesn't
fn in_order<'a>(map: &'a Map<String, Value>, node: &Yaml) -> Vec<(&'a String, &'a Value)> {
    let mut out: Vec<(&String, &Value)> = Vec::new();
    if let Yaml::Hash(hash) = node {
        for key in hash.keys() {
            if let Some(entry) = yaml::scalar_text(key).and_then(|name| map.get_key_value(&name)) {
                out.push(entry);
            }
        }
    }
    for entry in map {
        if !out.iter().any(|(key, _)| *key == entry.0) {
            out.push(entry);
        }
    }
    out
}

impl Reader {
    fn problem(&mut self, field: impl Into<String>, message: impl Into<String>) {
        self.problems.push(Problem::new(field, message));
    }

    fn unknown_keys(&mut self, map: &Map<String, Value>, known: &[&str], at: &str) {
        for key in map.keys() {
            if !known.contains(&key.as_str()) {
                let field = if at.is_empty() {
                    key.clone()
                } else {
                    format!("{at}.{key}")
                };
                self.problem(
                    field,
                    format!(
                        "`{key}` isn't a key Kioku reads here. Remove it, or use one of: {}.",
                        known.join(", ")
                    ),
                );
            }
        }
    }

    /// A required text, `""` when it is missing
    fn text(&mut self, map: &Map<String, Value>, key: &str, at: &str, example: &str) -> String {
        let field = join(at, key);
        match map.get(key) {
            Some(Value::String(text)) if !text.trim().is_empty() => text.clone(),
            Some(Value::Number(number)) => number.to_string(),
            Some(Value::String(_)) | None | Some(Value::Null) => {
                self.problem(
                    field,
                    format!("`{key}` is missing. Add it, such as `{key}: {example}`."),
                );
                String::new()
            }
            Some(_) => {
                self.problem(
                    field,
                    format!("`{key}` must be text, such as `{key}: {example}`."),
                );
                String::new()
            }
        }
    }

    fn optional_text(&mut self, map: &Map<String, Value>, key: &str, at: &str) -> Option<String> {
        match map.get(key) {
            None | Some(Value::Null) => None,
            Some(Value::String(text)) => Some(text.clone()).filter(|t| !t.trim().is_empty()),
            Some(Value::Number(number)) => Some(number.to_string()),
            Some(_) => {
                self.problem(join(at, key), format!("`{key}` must be text."));
                None
            }
        }
    }

    /// An app's `icon` is one emoji, or an image's path inside its folder with an extension a window draws
    fn check_icon(&mut self, icon: &str) {
        let fix = "Write one emoji, such as `icon: 🔥`, or the path of a square PNG, SVG or WebP image in the app's folder, such as `icon: icon.png`.";
        if crate::media::names_a_file(icon) {
            if !is_relative_path(icon) {
                self.problem(
                    "icon",
                    format!("The icon `{icon}` is outside the app's folder. {fix}"),
                );
            } else if icon_image(icon).is_none() {
                self.problem(
                    "icon",
                    format!("The icon `{icon}` isn't a PNG, SVG or WebP image. {fix}"),
                );
            }
        } else if !is_emoji(icon) {
            self.problem(
                "icon",
                format!("The icon `{icon}` isn't one emoji or an image's path. {fix}"),
            );
        }
    }

    fn list<'a>(&mut self, map: &'a Map<String, Value>, key: &str, at: &str) -> &'a [Value] {
        match map.get(key) {
            None | Some(Value::Null) => &[],
            Some(Value::Array(items)) => items,
            Some(_) => {
                self.problem(
                    join(at, key),
                    format!("`{key}` must be a list, each item starting with `- `."),
                );
                &[]
            }
        }
    }

    fn manifest(&mut self, doc: &Map<String, Value>, folder: &str) -> Manifest {
        self.unknown_keys(doc, TOP_KEYS, "");
        let id = self.text(doc, "id", "", "acme.habits");
        if !id.is_empty() {
            match kioku_markdown::identity(&id) {
                None => self.problem(
                    "id",
                    format!(
                        "`{id}` isn't an app id. Write the owner and the app's name joined by a dot, letters, digits and `-`, such as `acme.habits`."
                    ),
                ),
                Some(read) if read.owner == "kioku" => self.problem(
                    "id",
                    "The owner `kioku` is Kioku's own. Use your name or domain, such as `acme.habits` or `com.acme.habits`.",
                ),
                Some(_) if id.contains('@') => self.problem(
                    "id",
                    "An app's id has no version. Remove the `@…`; put the app's version in `version:`.",
                ),
                Some(_) if id != folder => self.problem(
                    "id",
                    format!(
                        "The app's folder is `{folder}` but its id is `{id}`. Rename the folder to `.kioku/apps/{id}/`, or set `id: {folder}`."
                    ),
                ),
                Some(_) => {}
            }
        }
        let name = self.text(doc, "name", "", "Habits");
        let version = self.text(doc, "version", "", "0.1.0");
        let description = self.text(doc, "description", "", "A year of a habit at a glance.");
        let icon = self
            .optional_text(doc, "icon", "")
            .map(|icon| icon.trim().to_string());
        if let Some(icon) = &icon {
            self.check_icon(icon);
        }
        let author = self.optional_text(doc, "author", "");
        let api = match doc.get("api") {
            Some(Value::Number(n)) if n.as_u64() == Some(u64::from(API_VERSION)) => API_VERSION,
            None | Some(Value::Null) => {
                self.problem(
                    "api",
                    "`api` is missing. Add `api: 1`, the host API this app is written for.",
                );
                API_VERSION
            }
            Some(other) => {
                self.problem(
                    "api",
                    format!("This Kioku knows the host API 1 only, not {other}. Write `api: 1`."),
                );
                API_VERSION
            }
        };

        let databases = self.databases(doc);
        let keys: Vec<&str> = databases.iter().map(|d| d.key.as_str()).collect();
        let blocks = self.blocks(doc, &id, &keys);
        let views = self.views(doc, &keys);
        let permissions = self.permissions(doc, &keys);
        let jobs = self.jobs(doc, &keys);
        let node = self.yaml["settings"].clone();
        let shared: Vec<String> = keys.iter().map(|k| (*k).to_string()).collect();
        let settings = self.settings_at(doc, "", &node, &shared, true);
        self.check_shared(&settings, &blocks, &views, &jobs);

        // Every database a block or view uses is read through a permission, as a person is asked for it
        let readable: Vec<&str> = permissions
            .iter()
            .filter(|p| p.kind == PermissionKind::Database && p.can.contains(&Access::Read))
            .filter_map(|p| p.database.as_deref())
            .collect();
        let used = blocks
            .iter()
            .enumerate()
            .flat_map(|(i, b)| {
                b.databases
                    .iter()
                    .map(move |key| (format!("blocks[{i}].database"), key.clone()))
            })
            .chain(
                views
                    .iter()
                    .enumerate()
                    .map(|(i, v)| (format!("views[{i}].database"), v.database.clone())),
            )
            .chain(jobs.iter().enumerate().flat_map(|(i, j)| {
                j.databases
                    .iter()
                    .map(move |key| (format!("jobs[{i}].database"), key.clone()))
            }));
        for (field, key) in used {
            if keys.contains(&key.as_str()) && !readable.contains(&key.as_str()) {
                self.problem(
                    field,
                    format!(
                        "Nothing lets the app read `{key}`. Add a permission: `- database: {key}` with `can: [read]` and a `reason`."
                    ),
                );
            }
        }

        let mut manifest = Manifest {
            id,
            name,
            version,
            description,
            icon,
            author,
            api,
            databases,
            blocks,
            views,
            permissions,
            jobs,
            settings,
            secrets: Vec::new(),
        };
        manifest.secrets = self.secrets(&manifest);
        manifest
    }

    fn databases(&mut self, doc: &Map<String, Value>) -> Vec<DatabaseShape> {
        let shapes = match doc.get("databases") {
            None | Some(Value::Null) => return Vec::new(),
            Some(Value::Object(shapes)) => shapes,
            Some(_) => {
                self.problem(
                    "databases",
                    "`databases` must be a mapping of keys to shapes, such as `days: { label: Daily log, properties: { Date: date, Done: checkbox } }`.",
                );
                return Vec::new();
            }
        };
        let mut out = Vec::new();
        let node = self.yaml["databases"].clone();
        for (key, shape) in in_order(shapes, &node) {
            let at = format!("databases.{key}");
            if !is_name(key) {
                self.problem(
                    at.clone(),
                    format!("`{key}` isn't a key Kioku can name. Start with a letter and use letters, digits and `-`."),
                );
            }
            let Value::Object(shape) = shape else {
                self.problem(
                    at,
                    "A database shape must be a mapping with `label` and `properties`.",
                );
                continue;
            };
            self.unknown_keys(shape, SHAPE_KEYS, &at);
            let label = self.text(shape, "label", &at, "Daily log");
            let description = self.optional_text(shape, "description", &at);
            let node = self.yaml["databases"][key.as_str()]["properties"].clone();
            let properties = self.shape_properties(shape, &at, &node);
            out.push(DatabaseShape {
                key: key.clone(),
                label,
                description,
                properties,
            });
        }
        out
    }

    /// A shape's template, `properties: { Date: date, Done: checkbox }`, in the order written
    fn shape_properties(
        &mut self,
        shape: &Map<String, Value>,
        at: &str,
        node: &Yaml,
    ) -> Vec<ShapeProperty> {
        let field = join(at, "properties");
        let example = "such as `properties: { Date: date, Done: checkbox }`";
        let map = match shape.get("properties") {
            Some(Value::Object(map)) if !map.is_empty() => map,
            _ => {
                self.problem(
                    field,
                    format!("`properties` names the properties a database of this shape has, each with its type, {example}. Kioku makes a database from it when the person has none that fits."),
                );
                return Vec::new();
            }
        };
        let mut out = Vec::new();
        for (name, kind) in in_order(map, node) {
            let word = kind.as_str().unwrap_or_default();
            match PropertyType::parse(word).filter(|t| TEMPLATE_TYPES.contains(t)) {
                Some(kind) => out.push(ShapeProperty {
                    name: name.clone(),
                    kind,
                }),
                None => self.problem(
                    format!("{field}.{name}"),
                    format!(
                        "`{}` isn't a property type a new database can have. Use one of: {}.",
                        kind.as_str()
                            .map_or_else(|| kind.to_string(), str::to_string),
                        TEMPLATE_TYPES.map(PropertyType::name).join(", ")
                    ),
                ),
            }
        }
        out
    }

    /// A block's `database: <key>` or `databases: [<key>, …]`, each a key of the app's `databases`
    fn block_databases(
        &mut self,
        map: &Map<String, Value>,
        at: &str,
        keys: &[&str],
    ) -> Vec<String> {
        if map.contains_key("database") && map.contains_key("databases") {
            self.problem(
                join(at, "databases"),
                "A block names one database with `database: days` or several with `databases: [tasks, days]`, not both.",
            );
        }
        if let Some(key) = self.database_key(map, at, keys) {
            return vec![key];
        }
        let mut out: Vec<String> = Vec::new();
        for (i, item) in self.list(map, "databases", at).iter().enumerate() {
            let Some(key) = item.as_str() else {
                self.problem(
                    format!("{at}.databases[{i}]"),
                    "Each of `databases` is a key of the app's `databases`, such as `tasks`.",
                );
                continue;
            };
            if !keys.contains(&key) {
                self.problem(
                    format!("{at}.databases[{i}]"),
                    format!(
                        "`{key}` isn't one of the app's `databases`. Use one of: {}.",
                        keys.join(", ")
                    ),
                );
            }
            if !out.iter().any(|k| k == key) {
                out.push(key.to_string());
            }
        }
        out
    }

    /// The settings of a block, view or job, `settings: { habit: { type: property, label: Habit } }`, whose property
    /// settings name one of `databases`, the keys it connects to
    fn settings(
        &mut self,
        map: &Map<String, Value>,
        at: &str,
        node: &Yaml,
        databases: &[String],
    ) -> Vec<AppSetting> {
        self.settings_at(map, at, node, databases, false)
    }

    /// The settings of a part, or with `is_app` the app's own, which alone may hold `database` and `secret` settings
    fn settings_at(
        &mut self,
        map: &Map<String, Value>,
        at: &str,
        node: &Yaml,
        databases: &[String],
        is_app: bool,
    ) -> Vec<AppSetting> {
        let fields = match map.get("settings") {
            None | Some(Value::Null) => return Vec::new(),
            Some(Value::Object(fields)) => fields,
            Some(_) => {
                self.problem(
                    join(at, "settings"),
                    "`settings` maps each key of the block's data to its field, such as `habit: { type: property, label: Habit, types: [checkbox] }`.",
                );
                return Vec::new();
            }
        };
        let mut out = Vec::new();
        for (key, field) in in_order(fields, node) {
            let at = join(at, &format!("settings.{key}"));
            let is_secret = field.get("type").and_then(Value::as_str) == Some("secret");
            if is_secret {
                if !is_secret_name(key) {
                    self.problem(
                        at.clone(),
                        format!("`{key}` can't name a secret. Use capitals, digits and `_`, starting with a capital, such as `API_TOKEN`."),
                    );
                }
            } else if !is_name(key) || key == DATABASE_KEY || key == DATABASES_KEY {
                self.problem(
                    at.clone(),
                    format!("`{key}` can't be a setting's key. Start with a letter and use letters, digits and `-`; `database` and `databases` are the block's connections."),
                );
            }
            let Value::Object(field) = field else {
                self.problem(at, "A setting is a mapping with `type` and `label`.");
                continue;
            };
            self.unknown_keys(field, SETTING_KEYS, &at);
            let kind = match field
                .get("type")
                .and_then(Value::as_str)
                .and_then(AppSettingKind::parse)
            {
                Some(kind) => kind,
                None => {
                    self.problem(
                        join(&at, "type"),
                        format!(
                            "`type` is one of: {}.",
                            AppSettingKind::ALL.map(AppSettingKind::name).join(", ")
                        ),
                    );
                    AppSettingKind::Text
                }
            };
            if kind.is_app_only() && !is_app {
                self.problem(
                    join(&at, "type"),
                    format!("A {} setting is the app's, set once on its page for every part. Move it to the app's top-level `settings:`.", kind.name()),
                );
            }
            let label = self.text(field, "label", &at, "Habit");
            let description = self.optional_text(field, "description", &at);
            // A database waits for the person's pick, and a secret for its value unless it says otherwise
            let required = field
                .get("required")
                .and_then(Value::as_bool)
                .unwrap_or(matches!(
                    kind,
                    AppSettingKind::Database | AppSettingKind::Secret
                ));
            if kind == AppSettingKind::Database && !databases.iter().any(|k| k == key) {
                self.problem(
                    at.clone(),
                    format!("A database setting is named by the key of one of the app's `databases`, and `{key}` isn't one. Use one of: {}.", databases.join(", ")),
                );
            }
            let (origin, help) = if kind == AppSettingKind::Secret {
                (
                    Some(self.secret_origin(field, &at)),
                    self.secret_help(field, &at),
                )
            } else {
                (None, None)
            };
            let multiple = field
                .get("multiple")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            for (word, holds) in [
                ("options", kind == AppSettingKind::Select),
                ("types", kind == AppSettingKind::Property),
                ("database", kind == AppSettingKind::Property),
                ("multiple", kind == AppSettingKind::Property),
                ("origin", kind == AppSettingKind::Secret),
                ("help", kind == AppSettingKind::Secret),
            ] {
                if field.contains_key(word) && !holds {
                    self.problem(
                        join(&at, word),
                        format!("A {} setting has no `{word}`. Remove it.", kind.name()),
                    );
                }
            }
            let mut options = Vec::new();
            if kind == AppSettingKind::Select {
                for (i, item) in self.list(field, "options", &at).iter().enumerate() {
                    match item {
                        Value::String(value) => options.push(AppSettingOption {
                            value: value.clone(),
                            label: value.clone(),
                        }),
                        Value::Object(option) => match (
                            option.get("value").and_then(Value::as_str),
                            option.get("label").and_then(Value::as_str),
                        ) {
                            (Some(value), label) => options.push(AppSettingOption {
                                value: value.to_string(),
                                label: label.unwrap_or(value).to_string(),
                            }),
                            _ => self.problem(format!("{at}.options[{i}]"), "An option is a word, such as `bar`, or `{ value: bar, label: Bar chart }`."),
                        },
                        _ => self.problem(format!("{at}.options[{i}]"), "An option is a word, such as `bar`, or `{ value: bar, label: Bar chart }`."),
                    }
                }
                if options.is_empty() {
                    self.problem(
                        join(&at, "options"),
                        "A select setting lists its `options`, such as `[bar, line]`.",
                    );
                }
            }
            let mut types = Vec::new();
            let mut database = None;
            if kind == AppSettingKind::Property {
                for (i, item) in self.list(field, "types", &at).iter().enumerate() {
                    match item.as_str().and_then(PropertyType::parse) {
                        Some(t) => types.push(t),
                        None => self.problem(
                            format!("{at}.types[{i}]"),
                            format!("`{item}` isn't a property type."),
                        ),
                    }
                }
                database = self.optional_text(field, "database", &at);
                match (&database, databases.len()) {
                    (_, 0) => self.problem(
                        at.clone(),
                        "A property setting picks a property of a connected database, so the block names one with `database:`.",
                    ),
                    (None, n) if n > 1 => self.problem(
                        join(&at, "database"),
                        format!("The block connects to several databases, so say which one's property this is, such as `database: {}`.", databases[0]),
                    ),
                    (Some(key), _) if !databases.contains(key) => self.problem(
                        join(&at, "database"),
                        format!("`{key}` isn't a database the block connects to. Use one of: {}.", databases.join(", ")),
                    ),
                    _ => {}
                }
            }
            let default = match field.get("default") {
                None | Some(Value::Null) => None,
                Some(value) => {
                    let read = default_of(kind, multiple, &options, value);
                    if read.is_none() {
                        self.problem(
                            join(&at, "default"),
                            format!(
                                "`{value}` isn't a value of a {} setting{}.",
                                kind.name(),
                                match kind {
                                    AppSettingKind::Select => format!(
                                        ": use one of its options, {}",
                                        options
                                            .iter()
                                            .map(|o| o.value.as_str())
                                            .collect::<Vec<_>>()
                                            .join(", ")
                                    ),
                                    AppSettingKind::Date =>
                                        ": write a day, such as `2026-12-12`".to_string(),
                                    AppSettingKind::Property if multiple =>
                                        ": write a list of property names".to_string(),
                                    _ => String::new(),
                                }
                            ),
                        );
                    }
                    read
                }
            };
            if required && default.is_some() {
                self.problem(
                    join(&at, "required"),
                    "A required setting waits for the person, so it has no `default`. Remove one of them.",
                );
            }
            out.push(AppSetting {
                key: key.clone(),
                kind,
                label,
                description,
                default,
                required,
                options,
                types,
                database,
                multiple,
                origin,
                help,
            });
        }
        out
    }

    fn database_key(
        &mut self,
        map: &Map<String, Value>,
        at: &str,
        keys: &[&str],
    ) -> Option<String> {
        let key = self.optional_text(map, "database", at)?;
        if !keys.contains(&key.as_str()) {
            let known = if keys.is_empty() {
                "The app declares none: add it under `databases:`.".to_string()
            } else {
                format!("Use one of: {}.", keys.join(", "))
            };
            self.problem(
                join(at, "database"),
                format!("`{key}` isn't one of the app's `databases`. {known}"),
            );
        }
        Some(key)
    }

    fn entry(&mut self, map: &Map<String, Value>, at: &str, example: &str) -> String {
        let entry = self.text(map, "entry", at, example);
        if !entry.is_empty() && !is_relative_path(&entry) {
            self.problem(
                join(at, "entry"),
                format!("`{entry}` must be a path inside the app's folder, such as `{example}`, without `..` or a leading `/`."),
            );
        }
        entry
    }

    fn name(
        &mut self,
        map: &Map<String, Value>,
        at: &str,
        seen: &mut Vec<String>,
        example: &str,
    ) -> String {
        let name = self.text(map, "name", at, example);
        if !name.is_empty() && !is_name(&name) {
            self.problem(
                join(at, "name"),
                format!("`{name}` can't be part of an identity. Start with a letter and use letters, digits and `-`, such as `{example}`."),
            );
        } else if seen.contains(&name) {
            self.problem(
                join(at, "name"),
                format!("Two have the name `{name}`. Give each its own."),
            );
        }
        seen.push(name.clone());
        name
    }

    fn blocks(&mut self, doc: &Map<String, Value>, id: &str, keys: &[&str]) -> Vec<AppBlock> {
        let mut seen = Vec::new();
        let mut out = Vec::new();
        for (i, item) in self.list(doc, "blocks", "").iter().enumerate() {
            let at = format!("blocks[{i}]");
            let Value::Object(map) = item else {
                self.problem(
                    at,
                    "A block must be a mapping with `name`, `label`, `description` and `entry`.",
                );
                continue;
            };
            self.unknown_keys(map, BLOCK_KEYS, &at);
            let name = self.name(map, &at, &mut seen, "heatmap");
            let version = match map.get("version") {
                None | Some(Value::Null) => 1,
                Some(Value::Number(n)) => match n
                    .as_u64()
                    .and_then(|v| u32::try_from(v).ok())
                    .filter(|v| *v > 0)
                {
                    Some(version) => version,
                    None => {
                        self.problem(join(&at, "version"), "`version` is a whole number from 1, the version of the block's body format.");
                        1
                    }
                },
                Some(_) => {
                    self.problem(join(&at, "version"), "`version` is a whole number from 1, the version of the block's body format.");
                    1
                }
            };
            let label = self.text(map, "label", &at, "Habit heatmap");
            let description = self.text(map, "description", &at, "A year of one habit as a grid.");
            let icon = self.optional_text(map, "icon", &at);
            let keywords = self
                .list(map, "keywords", &at)
                .iter()
                .filter_map(|k| k.as_str().map(str::to_string))
                .collect();
            let entry = self.entry(map, &at, "heatmap.html");
            let databases = self.block_databases(map, &at, keys);
            let node = self.yaml["blocks"][i]["settings"].clone();
            let settings = self.settings(map, &at, &node, &databases);
            let height = match map.get("height") {
                None | Some(Value::Null) => None,
                Some(Value::Number(n)) if n.as_u64().is_some_and(|h| (20..=4000).contains(&h)) => {
                    n.as_u64().and_then(|h| u32::try_from(h).ok())
                }
                Some(_) => {
                    self.problem(join(&at, "height"), "`height` is the block's first height in pixels, a whole number from 20 to 4000.");
                    None
                }
            };
            let mut examples = Vec::new();
            for (j, example) in self.list(map, "examples", &at).iter().enumerate() {
                let field = format!("{at}.examples[{j}]");
                let Some(text) = example.as_str() else {
                    self.problem(field, "An example is Markdown text holding the block.");
                    continue;
                };
                if let Some(message) = example_problem(text, id, &name, version) {
                    self.problem(field, message);
                }
                examples.push(text.to_string());
            }
            if examples.is_empty() && !name.is_empty() && !id.is_empty() {
                self.problem(
                    join(&at, "examples"),
                    format!(
                        "Add at least one example of the block as a page holds it, such as \"```{id}.{name}@{version}\\n```\\n\", so agents learn how to write it."
                    ),
                );
            }
            out.push(AppBlock {
                name,
                version,
                label,
                description,
                icon,
                keywords,
                entry,
                databases,
                height,
                examples,
                settings,
            });
        }
        out
    }

    fn views(&mut self, doc: &Map<String, Value>, keys: &[&str]) -> Vec<AppView> {
        let mut seen = Vec::new();
        let mut out = Vec::new();
        for (i, item) in self.list(doc, "views", "").iter().enumerate() {
            let at = format!("views[{i}]");
            let Value::Object(map) = item else {
                self.problem(
                    at,
                    "A view must be a mapping with `name`, `label`, `entry` and `database`.",
                );
                continue;
            };
            self.unknown_keys(map, VIEW_KEYS, &at);
            let name = self.name(map, &at, &mut seen, "year");
            let label = self.text(map, "label", &at, "Year");
            let description = self.optional_text(map, "description", &at);
            let icon = self.optional_text(map, "icon", &at);
            let entry = self.entry(map, &at, "year.html");
            let database = self.database_key(map, &at, keys).unwrap_or_else(|| {
                self.problem(
                    join(&at, "database"),
                    "A view shows a database's rows, so it names one of the app's `databases`, such as `database: days`.",
                );
                String::new()
            });
            let node = self.yaml["views"][i]["settings"].clone();
            let settings = self.settings(map, &at, &node, std::slice::from_ref(&database));
            out.push(AppView {
                name,
                label,
                description,
                icon,
                entry,
                database,
                settings,
            });
        }
        out
    }

    fn jobs(&mut self, doc: &Map<String, Value>, keys: &[&str]) -> Vec<AppJob> {
        let mut seen = Vec::new();
        let mut out = Vec::new();
        for (i, item) in self.list(doc, "jobs", "").iter().enumerate() {
            let at = format!("jobs[{i}]");
            let Value::Object(map) = item else {
                self.problem(
                    at,
                    "A job must be a mapping with `name`, `label`, `entry` and when it runs: `schedule`, `change` or `manual`.",
                );
                continue;
            };
            self.unknown_keys(map, JOB_KEYS, &at);
            let name = self.name(map, &at, &mut seen, "sync");
            let label = self.text(map, "label", &at, "Fetch feeds");
            let description = self.optional_text(map, "description", &at);
            let entry = self.entry(map, &at, "sync.js");
            if !entry.is_empty()
                && is_relative_path(&entry)
                && !(entry.ends_with(".js") || entry.ends_with(".mjs"))
            {
                self.problem(
                    join(&at, "entry"),
                    format!("A job runs a module, `{entry}` isn't one. Name a `.js` file whose default export is the job's function, such as `entry: sync.js`."),
                );
            }
            let mut databases = self.block_databases(map, &at, keys);
            let schedule = match map.get("schedule") {
                None | Some(Value::Null) => None,
                Some(value) => {
                    let text = match value {
                        Value::String(text) => text.clone(),
                        other => other.to_string(),
                    };
                    match parse_schedule(&text) {
                        Some(minutes) if (MIN_SCHEDULE..=MAX_SCHEDULE).contains(&minutes) => {
                            Some(minutes)
                        }
                        Some(_) => {
                            self.problem(
                                join(&at, "schedule"),
                                format!("A job runs at most every 15 minutes and at least once a week, so `schedule` is from `15m` to `7d`, not `{text}`."),
                            );
                            None
                        }
                        None => {
                            self.problem(
                                join(&at, "schedule"),
                                format!("`{text}` isn't a time between runs. Write minutes, hours or days, such as `30m`, `1h` or `1d`."),
                            );
                            None
                        }
                    }
                }
            };
            let change = self.optional_text(map, "change", &at);
            if let Some(key) = &change {
                if !keys.contains(&key.as_str()) {
                    self.problem(
                        join(&at, "change"),
                        format!(
                            "`{key}` isn't one of the app's `databases`. `change` names the database whose changes run the job, one of: {}.",
                            keys.join(", ")
                        ),
                    );
                } else if !databases.contains(key) {
                    databases.push(key.clone());
                }
            }
            let manual = match map.get("manual") {
                None | Some(Value::Null) => false,
                Some(Value::Bool(manual)) => *manual,
                Some(_) => {
                    self.problem(
                        join(&at, "manual"),
                        "`manual` is `true` or `false`: whether the job has Run now on the app's page.",
                    );
                    false
                }
            };
            if schedule.is_none() && change.is_none() && !manual && !map.contains_key("schedule") {
                self.problem(
                    at.clone(),
                    "A job says when it runs: `schedule: 1h`, `change: <database key>`, `manual: true`, or several.",
                );
            }
            let node = self.yaml["jobs"][i]["settings"].clone();
            let settings = self.settings(map, &at, &node, &databases);
            out.push(AppJob {
                name,
                label,
                description,
                entry,
                databases,
                schedule,
                change,
                manual,
                settings,
            });
        }
        out
    }

    /// A secret setting's `origin`, the one it is sent to
    fn secret_origin(&mut self, field: &Map<String, Value>, at: &str) -> String {
        let origin = self
            .text(field, "origin", at, "https://api.example.com")
            .trim_end_matches('/')
            .to_string();
        if !origin.is_empty() {
            if let Some(message) = origin_problem(&origin) {
                self.problem(join(at, "origin"), message);
            } else if origin.contains('*') {
                self.problem(
                    join(at, "origin"),
                    "A secret goes to one origin, without a wildcard, such as `https://api.github.com`.",
                );
            }
        }
        origin
    }

    /// A secret setting's `help`, the page where a person gets one
    fn secret_help(&mut self, field: &Map<String, Value>, at: &str) -> Option<String> {
        let help = self.optional_text(field, "help", at);
        if help
            .as_ref()
            .is_some_and(|help| !help.starts_with("https://"))
        {
            self.problem(
                join(at, "help"),
                "`help` is the https address of the page where a person gets the value.",
            );
        }
        help
    }

    /// The app's secrets, its `secret` settings, each sent only to an origin a permission lets it reach
    fn secrets(&mut self, manifest: &Manifest) -> Vec<AppSecret> {
        let mut out = Vec::new();
        for setting in &manifest.settings {
            if setting.kind != AppSettingKind::Secret {
                continue;
            }
            let origin = setting.origin.clone().unwrap_or_default();
            if !origin.is_empty()
                && !origin.contains('*')
                && origin_problem(&origin).is_none()
                && !origin_allowed(manifest, &origin)
            {
                self.problem(
                    format!("settings.{}.origin", setting.key),
                    format!("The app may not reach `{origin}`, so its secret could never be sent. Add `- network: {origin}` with a reason to `permissions`."),
                );
            }
            out.push(AppSecret {
                name: setting.key.clone(),
                label: setting.label.clone(),
                help: setting.help.clone(),
                origin,
                required: setting.required,
            });
        }
        out
    }

    /// A part's own setting can't take a key the app's settings have, since the part reads both as one
    fn check_shared(
        &mut self,
        settings: &[AppSetting],
        blocks: &[AppBlock],
        views: &[AppView],
        jobs: &[AppJob],
    ) {
        let parts = blocks
            .iter()
            .enumerate()
            .map(|(i, b)| (format!("blocks[{i}]"), &b.settings))
            .chain(
                views
                    .iter()
                    .enumerate()
                    .map(|(i, v)| (format!("views[{i}]"), &v.settings)),
            )
            .chain(
                jobs.iter()
                    .enumerate()
                    .map(|(i, j)| (format!("jobs[{i}]"), &j.settings)),
            );
        for (at, own) in parts {
            for setting in own {
                if settings.iter().any(|shared| shared.key == setting.key) {
                    self.problem(
                        format!("{at}.settings.{}", setting.key),
                        format!("The app's settings have `{}` already, which every part reads. Remove it here, or give it another key.", setting.key),
                    );
                }
            }
        }
    }

    fn permissions(&mut self, doc: &Map<String, Value>, keys: &[&str]) -> Vec<Permission> {
        let mut out = Vec::new();
        for (i, item) in self.list(doc, "permissions", "").iter().enumerate() {
            let at = format!("permissions[{i}]");
            let Value::Object(map) = item else {
                self.problem(at, "A permission is a mapping: `database` with `can` and `reason`, or `network` with `reason`.");
                continue;
            };
            let reason = match map.get("reason") {
                Some(Value::String(reason)) if !reason.trim().is_empty() => reason.clone(),
                _ => {
                    self.problem(
                        join(&at, "reason"),
                        "Every permission says why in `reason`, which the person reads before allowing it, such as `reason: Shows your days and checks the one you click.`",
                    );
                    String::new()
                }
            };
            if map.contains_key("network") {
                self.unknown_keys(map, NETWORK_PERMISSION_KEYS, &at);
                let origin = map
                    .get("network")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                if let Some(message) = origin_problem(&origin) {
                    self.problem(join(&at, "network"), message);
                }
                out.push(Permission {
                    kind: PermissionKind::Network,
                    database: None,
                    can: Vec::new(),
                    network: Some(origin.trim_end_matches('/').to_string()),
                    reason,
                });
            } else if map.contains_key("database") {
                self.unknown_keys(map, DATABASE_PERMISSION_KEYS, &at);
                let database = self.database_key(map, &at, keys);
                let mut can = Vec::new();
                let items = self.list(map, "can", &at);
                if items.is_empty() {
                    self.problem(join(&at, "can"), "`can` lists what the app may do with the rows: `[read]`, `[read, update]` or `[read, update, create]`.");
                }
                for (j, word) in items.iter().enumerate() {
                    match word.as_str().and_then(Access::parse) {
                        Some(access) if !can.contains(&access) => can.push(access),
                        Some(_) => {}
                        None => self.problem(
                            format!("{at}.can[{j}]"),
                            format!("`{word}` isn't something an app can do with rows. Use read, update or create."),
                        ),
                    }
                }
                if !can.is_empty() && !can.contains(&Access::Read) {
                    self.problem(
                        join(&at, "can"),
                        "An app that changes or adds rows reads them too. Add `read` to `can`.",
                    );
                }
                can.sort();
                out.push(Permission {
                    kind: PermissionKind::Database,
                    database,
                    can,
                    network: None,
                    reason,
                });
            } else {
                self.problem(
                    at,
                    "A permission names `database:` (a key of `databases`) with `can:`, or `network:` (an https origin). Add one of them.",
                );
            }
        }
        out
    }
}

fn join(at: &str, key: &str) -> String {
    if at.is_empty() {
        key.to_string()
    } else {
        format!("{at}.{key}")
    }
}

/// `letter , { letter | digit | "-" }`, a name an identity is made of
fn is_name(name: &str) -> bool {
    name.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// `NAME`: a capital, then capitals, digits and `_`
fn is_secret_name(name: &str) -> bool {
    name.as_bytes().first().is_some_and(u8::is_ascii_uppercase)
        && name
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
}

/// The minutes a job's `schedule` names, `30m`, `1h` or `1d`, `None` for text that names none
#[must_use]
pub fn parse_schedule(text: &str) -> Option<u32> {
    let text = text.trim();
    let unit = text.chars().last()?;
    let number: u32 = text[..text.len() - unit.len_utf8()].trim().parse().ok()?;
    let minutes = match unit {
        'm' => 1,
        'h' => 60,
        'd' => 24 * 60,
        _ => return None,
    };
    number.checked_mul(minutes).filter(|m| *m > 0)
}

/// A schedule's minutes as a person reads them, "every hour", "every 30 minutes", "every 2 days"
#[must_use]
pub fn schedule_words(minutes: u32) -> String {
    let (count, one, many) = if minutes.is_multiple_of(24 * 60) {
        (minutes / (24 * 60), "day", "days")
    } else if minutes.is_multiple_of(60) {
        (minutes / 60, "hour", "hours")
    } else {
        (minutes, "minute", "minutes")
    };
    if count == 1 {
        format!("every {one}")
    } else {
        format!("every {count} {many}")
    }
}

/// The image's MIME type when an app's `icon` names one it may be, a PNG, SVG or WebP by its extension; `None` for an
/// emoji or another kind of file
#[must_use]
pub fn icon_image(icon: &str) -> Option<&'static str> {
    if !crate::media::names_a_file(icon) {
        return None;
    }
    let extension = icon.rsplit_once('.')?.1.to_ascii_lowercase();
    match extension.as_str() {
        "png" => Some("image/png"),
        "svg" => Some("image/svg+xml"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

/// Whether `text` is one emoji as a person picks it: no letters, digits or spaces of ASCII, and no longer than the
/// longest sequences joined into one, such as a family or a flag
#[must_use]
pub fn is_emoji(text: &str) -> bool {
    !text.is_ascii()
        && text.chars().count() <= 10
        && text
            .chars()
            .all(|c| !c.is_ascii_alphanumeric() && !c.is_whitespace() && !c.is_alphabetic())
}

/// Whether `path` stays inside a folder: relative, without `..`, `.`, empty parts or a hidden part
#[must_use]
pub fn is_relative_path(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path.contains('\\')
        && path
            .split('/')
            .all(|part| !part.is_empty() && !part.starts_with('.'))
}

/// What is wrong with an example of block `name` of app `id`, `None` when it holds the block with a YAML mapping
fn example_problem(text: &str, id: &str, name: &str, version: u32) -> Option<String> {
    let identity = format!("{id}.{name}");
    let written = format!("```{identity}@{version}");
    let mut lines = text.lines();
    let first = lines.next().unwrap_or_default().trim_end();
    let word = first.trim_start_matches('`');
    let fence = &first[..first.len() - word.len()];
    let word = word.split_whitespace().next().unwrap_or_default();
    let names_it = word == identity || word == format!("{identity}@{version}");
    if fence.len() < 3 || !names_it {
        return Some(format!(
            "An example starts with the block's fence line, {written}, and ends with ``` on a line of its own; this one starts with {}.",
            if first.is_empty() { "nothing" } else { first }
        ));
    }
    let body: Vec<&str> = lines.take_while(|line| line.trim_end() != fence).collect();
    match yaml::to_json(&body.join("\n")) {
        Ok(Value::Object(_) | Value::Null) => None,
        _ => Some(format!(
            "The example's body must be a YAML mapping, the block's data, such as `database: habits`. Fix the lines after `{written}`."
        )),
    }
}

/// What is wrong with a declared origin, `None` for an https origin, a `*.` subdomain wildcard, or a local
/// development origin
fn origin_problem(origin: &str) -> Option<String> {
    let fix = "`network` is one https origin such as `https://api.example.com`, without a path; `https://*.example.com` allows its subdomains.";
    if origin.trim().is_empty() {
        return Some(format!("`network` is empty. {fix}"));
    }
    if origin.contains('*') && !origin.starts_with("https://*.") {
        return Some(format!(
            "Kioku never lets an app reach every site. Name each origin it calls. {fix}"
        ));
    }
    let Some(parsed) = Origin::parse(origin.trim_end_matches('/'), true) else {
        return Some(format!("`{origin}` isn't an origin. {fix}"));
    };
    if parsed.has_path {
        let bare = format!("{}://{}", parsed.scheme, parsed.authority());
        return Some(format!(
            "`{origin}` has a path, but a permission names a whole origin. Write `{bare}`."
        ));
    }
    if parsed.scheme == "http" && !parsed.is_local() {
        return Some(format!(
            "`{origin}` isn't https. Kioku reaches the web over https only; write `https://{}`. http is allowed only for `localhost` and `127.0.0.1` while developing.",
            parsed.authority()
        ));
    }
    if parsed.scheme != "https" && parsed.scheme != "http" {
        return Some(format!("`{origin}` isn't a web origin. {fix}"));
    }
    if let Some(rest) = parsed.host.strip_prefix("*.") {
        if !rest.contains('.') {
            return Some(format!(
                "`{origin}` is too broad. A wildcard covers the subdomains of one domain, such as `https://*.example.com`."
            ));
        }
    }
    None
}

/// A URL's scheme, host and port, as an origin is compared
#[derive(Debug, Clone, PartialEq, Eq)]
struct Origin {
    scheme: String,
    host: String,
    port: Option<u16>,
    has_path: bool,
}

impl Origin {
    /// `scheme://host[:port]…`, `None` for anything else, such as one with a user's name
    fn parse(text: &str, allow_wildcard: bool) -> Option<Origin> {
        let (scheme, rest) = text.split_once("://")?;
        let scheme = scheme.to_ascii_lowercase();
        let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
        let (authority, tail) = rest.split_at(end);
        if authority.is_empty() || authority.contains('@') {
            return None;
        }
        let (host, port) = match authority.rsplit_once(':') {
            Some((host, port)) if !host.ends_with(']') || authority.starts_with('[') => {
                (host, Some(port.parse::<u16>().ok()?))
            }
            _ => (authority, None),
        };
        let host = host.to_ascii_lowercase();
        let is_host = |h: &str| {
            !h.is_empty()
                && h.split('.').all(|label| {
                    !label.is_empty()
                        && label
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                })
        };
        let valid = match host.strip_prefix("*.") {
            Some(rest) if allow_wildcard => is_host(rest),
            _ => is_host(&host),
        };
        if !valid {
            return None;
        }
        Some(Origin {
            scheme,
            host,
            port,
            has_path: !tail.is_empty() && tail != "/",
        })
    }

    fn effective_port(&self) -> Option<u16> {
        self.port.or(match self.scheme.as_str() {
            "https" => Some(443),
            "http" => Some(80),
            _ => None,
        })
    }

    fn authority(&self) -> String {
        match self.port {
            Some(port) => format!("{}:{port}", self.host),
            None => self.host.clone(),
        }
    }

    fn is_local(&self) -> bool {
        self.host == "localhost" || self.host == "127.0.0.1"
    }

    /// Whether `url`'s origin is this declared one: the same scheme and port, and the same host, or a subdomain of a
    /// `*.` wildcard's domain, never the domain itself
    fn admits(&self, url: &Origin) -> bool {
        if self.scheme != url.scheme {
            return false;
        }
        // A local development origin without a port takes any port
        if self.is_local() && self.port.is_none() && self.host == url.host {
            return true;
        }
        if self.effective_port() != url.effective_port() {
            return false;
        }
        match self.host.strip_prefix("*.") {
            Some(domain) => url
                .host
                .strip_suffix(domain)
                .is_some_and(|sub| sub.len() > 1 && sub.ends_with('.')),
            None => self.host == url.host,
        }
    }
}

/// Whether the app may reach `url`: an https URL, or a local development one, whose origin one of its network
/// permissions declares
///
/// ```
/// use kioku_format::apps::{origin_allowed, Manifest, Permission, PermissionKind};
///
/// let mut manifest = Manifest::default();
/// manifest.permissions.push(Permission {
///     kind: PermissionKind::Network,
///     network: Some("https://*.example.com".to_string()),
///     ..Permission::default()
/// });
/// assert!(origin_allowed(&manifest, "https://api.example.com/v1?x=1"));
/// assert!(!origin_allowed(&manifest, "https://example.com/"));
/// assert!(!origin_allowed(&manifest, "http://api.example.com/"));
/// ```
#[must_use]
pub fn origin_allowed(manifest: &Manifest, url: &str) -> bool {
    let Some(target) = Origin::parse(url, false) else {
        return false;
    };
    if target.scheme != "https" && !(target.scheme == "http" && target.is_local()) {
        return false;
    }
    manifest
        .permissions
        .iter()
        .filter(|p| p.kind == PermissionKind::Network)
        .filter_map(|p| p.network.as_deref())
        .filter(|origin| origin_problem(origin).is_none())
        .filter_map(|origin| Origin::parse(origin, true))
        .any(|declared| declared.admits(&target))
}

/// The origin of `url`, `scheme://host[:port]`, `None` for text that isn't a URL
#[must_use]
pub fn origin_of(url: &str) -> Option<String> {
    let origin = Origin::parse(url, false)?;
    Some(format!("{}://{}", origin.scheme, origin.authority()))
}

/// What the app holds as words, each permission split by what it allows: `database:days:read`,
/// `database:days:update`, `network:https://api.open-meteo.com`. A person is asked again when a key appears that they
/// didn't allow, never when one goes.
#[must_use]
pub fn permission_keys(manifest: &Manifest) -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();
    for permission in &manifest.permissions {
        match permission.kind {
            PermissionKind::Database => {
                let database = permission.database.as_deref().unwrap_or_default();
                for access in &permission.can {
                    keys.push(format!("database:{database}:{}", access.name()));
                }
            }
            PermissionKind::Network => {
                keys.push(format!(
                    "network:{}",
                    permission.network.as_deref().unwrap_or_default()
                ));
            }
        }
    }
    for job in &manifest.jobs {
        if let Some(minutes) = job.schedule {
            keys.push(format!("job:{}:schedule:{minutes}", job.name));
        }
        if let Some(key) = &job.change {
            keys.push(format!("job:{}:change:{key}", job.name));
        }
        if job.manual {
            keys.push(format!("job:{}:manual", job.name));
        }
    }
    keys.sort();
    keys.dedup();
    keys
}

// MARK: - A block's body

/// The key of an app block's body that names the one database it is connected to, the shorthand of `databases:`,
/// which only a person's choice changes
pub const DATABASE_KEY: &str = "database";

/// The key of an app block's body that names its databases by the manifest's keys, `databases: { tasks: actions }`
pub const DATABASES_KEY: &str = "databases";

/// An app block's YAML body as read
#[derive(Debug, Clone, PartialEq)]
pub struct BlockBody {
    /// The databases it is connected to, by folder under the manifest's keys. `database: <folder>` is the block's
    /// first key's, `keys[0]`, or the key `""` for a block whose keys aren't known.
    pub databases: std::collections::BTreeMap<String, String>,
    /// Its other keys, the block's own data, a JSON object
    pub data: Value,
}

/// An app block's YAML body read, for a block connecting to the manifest's database `keys`. An empty body is no
/// database and `{}`.
///
/// # Errors
///
/// What is wrong, when the body isn't a YAML mapping.
pub fn read_block_body(text: &str, keys: &[String]) -> Result<BlockBody, String> {
    let mut map = match yaml::to_json(text) {
        Ok(Value::Null) => Map::new(),
        Ok(Value::Object(map)) => map,
        Ok(_) => {
            return Err("The block's data isn't a YAML mapping of keys and values.".to_string())
        }
        Err(error) => return Err(format!("The block's data doesn't read as YAML: {error}.")),
    };
    let folder = |value: &Value| match value {
        Value::String(path) => Some(path.clone()).filter(|p| !p.trim().is_empty()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    };
    let mut databases = std::collections::BTreeMap::new();
    if let Some(Value::Object(named)) = map.remove(DATABASES_KEY) {
        for (key, value) in &named {
            if let Some(path) = folder(value) {
                databases.insert(key.clone(), path);
            }
        }
    }
    if let Some(path) = map.remove(DATABASE_KEY).as_ref().and_then(folder) {
        let key = keys.first().cloned().unwrap_or_default();
        databases.entry(key).or_insert(path);
    }
    Ok(BlockBody {
        databases,
        data: Value::Object(map),
    })
}

/// An app block's YAML body written whole, for a block connecting to the manifest's database `keys`: its databases
/// first, as `database: <folder>` for a block of one, else `databases:` by key in the manifest's order, then `data`'s
/// keys, as people write YAML by hand. `text`, the body as it was, is kept when the result reads as the same.
///
/// # Errors
///
/// When `data` isn't a JSON object, or holds `database` or `databases` itself.
pub fn write_block_body(
    text: &str,
    keys: &[String],
    databases: &std::collections::BTreeMap<String, String>,
    data: &Value,
) -> Result<String, String> {
    let Value::Object(map) = data else {
        return Err("The block's data must be an object of keys and values.".to_string());
    };
    if map.contains_key(DATABASE_KEY) || map.contains_key(DATABASES_KEY) {
        return Err(
            "`database` and `databases` are the block's connections, which only the person changes; leave them out of the data."
                .to_string(),
        );
    }
    if let Ok(was) = read_block_body(text, keys) {
        if &was.databases == databases && &was.data == data {
            return Ok(text.to_string());
        }
    }
    let mut doc = Hash::new();
    let is_one = keys.len() <= 1 && databases.len() <= 1;
    if is_one {
        if let Some(folder) = databases.values().next() {
            doc.insert(
                Yaml::String(DATABASE_KEY.to_string()),
                Yaml::String(folder.clone()),
            );
        }
    } else if !databases.is_empty() {
        let mut named = Hash::new();
        let ordered = keys
            .iter()
            .filter(|key| databases.contains_key(*key))
            .chain(databases.keys().filter(|key| !keys.contains(key)));
        for key in ordered {
            named.insert(
                Yaml::String(key.clone()),
                Yaml::String(databases[key].clone()),
            );
        }
        doc.insert(Yaml::String(DATABASES_KEY.to_string()), Yaml::Hash(named));
    }
    for (key, value) in map {
        doc.insert(Yaml::String(key.clone()), json_yaml(value));
    }
    Ok(database::write(&doc))
}

/// A block's settings worked out from its data: the data with each setting's default where it has none, and the keys
/// of the required settings it has no value of the setting's type for, whose block says "Set up" until they are set.
/// A property setting's value counts only when `has_property` says its database has it, by the setting's database
/// key and the name.
#[must_use]
pub fn setting_values(
    settings: &[AppSetting],
    data: &Value,
    has_property: &dyn Fn(&AppSetting, &str) -> bool,
) -> (Value, Vec<String>) {
    let mut values = data.as_object().cloned().unwrap_or_default();
    let mut missing = Vec::new();
    for setting in settings {
        let given = values
            .get(&setting.key)
            .filter(|value| is_set(setting, value, has_property));
        if given.is_none() {
            if let Some(default) = &setting.default {
                values.insert(setting.key.clone(), default.json());
            } else if setting.required {
                missing.push(setting.key.clone());
            }
        }
    }
    (Value::Object(values), missing)
}

/// Whether `value` is a value of `setting`'s type a person set: not empty, and for a property one its database has
fn is_set(
    setting: &AppSetting,
    value: &Value,
    has_property: &dyn Fn(&AppSetting, &str) -> bool,
) -> bool {
    match (setting.kind, value) {
        (AppSettingKind::Toggle, Value::Bool(_)) | (AppSettingKind::Number, Value::Number(_)) => {
            true
        }
        (AppSettingKind::Text | AppSettingKind::Database, Value::String(text)) => {
            !text.trim().is_empty()
        }
        (AppSettingKind::Date, Value::String(day)) => is_day(day),
        (AppSettingKind::Select, Value::String(word)) => {
            setting.options.iter().any(|o| &o.value == word)
        }
        (AppSettingKind::Property, Value::String(name)) if !setting.multiple => {
            has_property(setting, name)
        }
        (AppSettingKind::Property, Value::Array(names)) if setting.multiple => {
            !names.is_empty()
                && names.iter().all(|name| {
                    name.as_str()
                        .is_some_and(|name| has_property(setting, name))
                })
        }
        _ => false,
    }
}

/// Whether `text` is a day, `2026-12-12`
fn is_day(text: &str) -> bool {
    text.len() == 10 && crate::dates::parse_text(text).is_some_and(|d| !d.has_time)
}

/// A setting's `default:` as its type holds it, `None` when it isn't one
fn default_of(
    kind: AppSettingKind,
    multiple: bool,
    options: &[AppSettingOption],
    value: &Value,
) -> Option<AppSettingValue> {
    match (kind, value) {
        (AppSettingKind::Toggle, Value::Bool(b)) => Some(AppSettingValue::Toggle(*b)),
        (AppSettingKind::Number, Value::Number(n)) => n.as_f64().map(AppSettingValue::Number),
        (AppSettingKind::Text, Value::String(text)) => Some(AppSettingValue::Text(text.clone())),
        (AppSettingKind::Text, Value::Number(n)) => Some(AppSettingValue::Text(n.to_string())),
        (AppSettingKind::Date, Value::String(day)) if is_day(day) => {
            Some(AppSettingValue::Text(day.clone()))
        }
        (AppSettingKind::Select, Value::String(word))
            if options.iter().any(|o| &o.value == word) =>
        {
            Some(AppSettingValue::Text(word.clone()))
        }
        (AppSettingKind::Property, Value::String(name)) if !multiple => {
            Some(AppSettingValue::Text(name.clone()))
        }
        (AppSettingKind::Property, Value::Array(names)) if multiple => names
            .iter()
            .map(|name| name.as_str().map(str::to_string))
            .collect::<Option<Vec<_>>>()
            .map(AppSettingValue::List),
        _ => None,
    }
}

/// A JSON value as YAML
fn json_yaml(value: &Value) -> Yaml {
    match value {
        Value::Null => Yaml::Null,
        Value::Bool(b) => Yaml::Boolean(*b),
        Value::Number(n) => match n.as_i64() {
            Some(i) => Yaml::Integer(i),
            None => Yaml::Real(n.to_string()),
        },
        Value::String(s) => Yaml::String(s.clone()),
        Value::Array(items) => Yaml::Array(items.iter().map(json_yaml).collect()),
        Value::Object(map) => Yaml::Hash(
            map.iter()
                .map(|(k, v)| (Yaml::String(k.clone()), json_yaml(v)))
                .collect(),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const HABITS: &str = r#"id: example.habits
name: Habits
version: 0.1.0
description: A year of habits at a glance.
icon: 🔥
api: 1
databases:
  days:
    label: Daily log
    properties:
      Date: date
      Workout: checkbox
blocks:
  - name: heatmap
    label: Habit heatmap
    description: A year of one checkbox property as a grid.
    entry: heatmap.html
    database: days
    height: 180
    examples:
      - "```example.habits.heatmap@1\ndatabase: daily-tracking\nhabit: Workout\n```\n"
    settings:
      habit:
        type: property
        label: Habit
        types: [checkbox]
        required: true
      weeks:
        type: number
        label: Weeks
        default: 26
      look:
        type: select
        label: Look
        options: [grid, { value: dots, label: Dots }]
        default: grid
views:
  - name: year
    label: Year
    entry: year.html
    database: days
permissions:
  - database: days
    can: [read, update, create]
    reason: Shows your days and checks the one you click.
  - network: https://api.open-meteo.com
    reason: The weather.
"#;

    #[test]
    fn reads_a_whole_manifest_without_problems() {
        let (manifest, problems) = read(HABITS, "example.habits");
        assert!(problems.is_empty(), "{problems:#?}");
        let manifest = manifest.unwrap();
        assert_eq!(
            manifest.databases[0].properties,
            vec![
                ShapeProperty {
                    name: "Date".into(),
                    kind: PropertyType::Date
                },
                ShapeProperty {
                    name: "Workout".into(),
                    kind: PropertyType::Checkbox
                }
            ]
        );
        assert!(manifest.databases[0].fits(&[
            PropertyType::Checkbox,
            PropertyType::Text,
            PropertyType::Date
        ]));
        assert!(!manifest.databases[0].fits(&[PropertyType::Date]));
        // Settings keep the order written
        let settings = &manifest.blocks[0].settings;
        assert_eq!(
            settings.iter().map(|s| s.key.as_str()).collect::<Vec<_>>(),
            ["habit", "weeks", "look"]
        );
        assert_eq!(settings[0].types, [PropertyType::Checkbox]);
        assert_eq!(settings[1].default, Some(AppSettingValue::Number(26.0)));
        assert_eq!(settings[2].options[1].label, "Dots");
        assert_eq!(manifest.blocks[0].version, 1);
        assert_eq!(manifest.blocks[0].height, Some(180));
        assert_eq!(manifest.views[0].database, "days");
        assert_eq!(
            permission_keys(&manifest),
            vec![
                "database:days:create",
                "database:days:read",
                "database:days:update",
                "network:https://api.open-meteo.com",
            ]
        );
    }

    /// Each broken manifest, by replacing a line of `HABITS`, with the field its problem names
    #[test]
    fn names_the_field_and_the_fix_of_each_problem() {
        let cases: &[(&str, &str, &str, &str)] = &[
            ("id: example.habits", "id: habits", "id", "owner"),
            (
                "id: example.habits",
                "id: kioku.habits",
                "id",
                "Kioku's own",
            ),
            (
                "id: example.habits",
                "id: example.other",
                "id",
                "Rename the folder",
            ),
            ("api: 1", "api: 2", "api", "api: 1"),
            ("name: Habits\n", "", "name", "missing"),
            ("icon: 🔥", "icon: 🔥\ncolour: red", "colour", "isn't a key"),
            ("icon: 🔥", "icon: flame", "icon", "one emoji"),
            ("icon: 🔥", "icon: ../icon.png", "icon", "outside"),
            ("icon: 🔥", "icon: icon.gif", "icon", "PNG, SVG or WebP"),
            (
                "  - name: heatmap",
                "  - name: 2heat",
                "blocks[0].name",
                "letter",
            ),
            (
                "    entry: heatmap.html",
                "    entry: ../heatmap.html",
                "blocks[0].entry",
                "inside the app",
            ),
            (
                "    database: days\n    height",
                "    database: weeks\n    height",
                "blocks[0].database",
                "days",
            ),
            (
                "    height: 180",
                "    height: big",
                "blocks[0].height",
                "pixels",
            ),
            (
                "      - \"```example.habits.heatmap@1\\ndatabase",
                "      - \"```example.habits.other@1\\ndatabase",
                "blocks[0].examples[0]",
                "```example.habits.heatmap@1",
            ),
            (
                "database: daily-tracking\\nhabit: Workout",
                "- just a list",
                "blocks[0].examples[0]",
                "YAML mapping",
            ),
            (
                "      Workout: checkbox",
                "      Workout: tickbox",
                "databases.days.properties.Workout",
                "checkbox",
            ),
            (
                "      Workout: checkbox",
                "      Workout: relation",
                "databases.days.properties.Workout",
                "a new database can have",
            ),
            (
                "    properties:\n      Date: date\n      Workout: checkbox\n",
                "    properties: [date, checkbox]\n",
                "databases.days.properties",
                "Date: date",
            ),
            (
                "        type: property",
                "        type: column",
                "blocks[0].settings.habit.type",
                "toggle",
            ),
            (
                "        default: 26",
                "        default: many",
                "blocks[0].settings.weeks.default",
                "number setting",
            ),
            (
                "        default: grid",
                "        default: bars",
                "blocks[0].settings.look.default",
                "grid, dots",
            ),
            (
                "        required: true",
                "        required: true\n        default: Read",
                "blocks[0].settings.habit.required",
                "no `default`",
            ),
            (
                "        types: [checkbox]",
                "        types: [checkbox]\n        database: weeks",
                "blocks[0].settings.habit.database",
                "days",
            ),
            (
                "    database: days\n    height",
                "    databases: [days, weeks]\n    height",
                "blocks[0].databases[1]",
                "days",
            ),
            (
                "    can: [read, update, create]",
                "    can: [update]",
                "permissions[0].can",
                "Add `read`",
            ),
            (
                "    can: [read, update, create]",
                "    can: [read, delete]",
                "permissions[0].can[1]",
                "read, update or create",
            ),
            (
                "    can: [read, update, create]",
                "    can: []",
                "blocks[0].database",
                "Nothing lets the app read",
            ),
            (
                "    reason: The weather.",
                "    reason: \"\"",
                "permissions[1].reason",
                "why",
            ),
            (
                "network: https://api.open-meteo.com",
                "network: https://api.open-meteo.com/v1",
                "permissions[1].network",
                "Write `https://api.open-meteo.com`",
            ),
            (
                "network: https://api.open-meteo.com",
                "network: http://api.open-meteo.com",
                "permissions[1].network",
                "https",
            ),
            (
                "network: https://api.open-meteo.com",
                "network: \"*\"",
                "permissions[1].network",
                "every site",
            ),
            (
                "network: https://api.open-meteo.com",
                "network: https://*.com",
                "permissions[1].network",
                "too broad",
            ),
        ];
        for (from, to, field, says) in cases {
            assert!(HABITS.contains(from), "{from}");
            let text = HABITS.replacen(from, to, 1);
            let folder = "example.habits";
            let (_, problems) = read(&text, folder);
            let found = problems.iter().find(|p| p.field == *field);
            assert!(
                found.is_some_and(|p| p.message.contains(says)),
                "{to:?} should name {field} saying {says:?}: {problems:#?}"
            );
        }
    }

    const FEEDS: &str = r#"id: example.feeds
name: Feeds
version: 1.0.0
description: Feeds into a reading list.
api: 1
databases:
  reading:
    label: Reading list
    properties:
      Link: url
      Published: date
jobs:
  - name: sync
    label: Fetch feeds
    description: fetches your feeds and adds new posts to your reading list
    entry: sync.js
    database: reading
    schedule: 1h
    manual: true
    settings:
      feeds:
        type: text
        label: Feeds
        required: true
  - name: tidy
    label: Tidy
    entry: tidy.js
    change: reading
settings:
  reading:
    type: database
    label: Reading list
  FEED_TOKEN:
    type: secret
    label: Token
    help: https://example.com/tokens
    origin: https://feeds.example.com
permissions:
  - database: reading
    can: [read, update, create]
    reason: Adds new posts.
  - network: https://feeds.example.com
    reason: Reads the feeds.
"#;

    #[test]
    fn reads_jobs_and_the_apps_shared_settings_and_holds_each_job_as_permissions() {
        let (manifest, problems) = read(FEEDS, "example.feeds");
        assert!(problems.is_empty(), "{problems:#?}");
        let manifest = manifest.unwrap();
        let sync = &manifest.jobs[0];
        assert_eq!(
            (sync.schedule, sync.manual, sync.change.as_deref()),
            (Some(60), true, None)
        );
        assert_eq!(sync.settings[0].key, "feeds");
        // A change trigger's database is one the job works with
        assert_eq!(manifest.jobs[1].databases, ["reading"]);
        // The app's settings hold what its parts share: the database and the secret, each waiting for the person
        assert_eq!(manifest.settings[0].kind, AppSettingKind::Database);
        assert!(manifest.settings[0].required);
        assert_eq!(manifest.secrets[0].name, "FEED_TOKEN");
        assert_eq!(manifest.secrets[0].origin, "https://feeds.example.com");
        assert!(manifest.secrets[0].required);
        let keys = permission_keys(&manifest);
        for key in [
            "job:sync:schedule:60",
            "job:sync:manual",
            "job:tidy:change:reading",
        ] {
            assert!(keys.contains(&key.to_string()), "{keys:?}");
        }
        assert_eq!(parse_schedule("30m"), Some(30));
        assert_eq!(parse_schedule("2d"), Some(2880));
        assert_eq!(parse_schedule("soon"), None);
        assert_eq!(schedule_words(60), "every hour");
        assert_eq!(schedule_words(90), "every 90 minutes");
        assert_eq!(schedule_words(2880), "every 2 days");

        let cases: &[(&str, &str, &str, &str)] = &[
            (
                "schedule: 1h",
                "schedule: 5m",
                "jobs[0].schedule",
                "15 minutes",
            ),
            (
                "schedule: 1h",
                "schedule: often",
                "jobs[0].schedule",
                "minutes, hours or days",
            ),
            (
                "change: reading",
                "change: tasks",
                "jobs[1].change",
                "isn't one of",
            ),
            ("change: reading", "", "jobs[1]", "says when it runs"),
            (
                "entry: tidy.js",
                "entry: tidy.html",
                "jobs[1].entry",
                "module",
            ),
            (
                "  FEED_TOKEN:",
                "  feed-token:",
                "settings.feed-token",
                "capitals",
            ),
            (
                "origin: https://feeds.example.com",
                "origin: https://other.example.com",
                "settings.FEED_TOKEN.origin",
                "- network: https://other.example.com",
            ),
            (
                "help: https://example.com/tokens",
                "help: example.com",
                "settings.FEED_TOKEN.help",
                "https",
            ),
            (
                "  reading:\n    type: database",
                "  shelf:\n    type: database",
                "settings.shelf",
                "isn't one",
            ),
            (
                "      feeds:\n        type: text",
                "      reading:\n        type: text",
                "jobs[0].settings.reading",
                "already",
            ),
            (
                "      feeds:\n        type: text",
                "      feeds:\n        type: database",
                "jobs[0].settings.feeds.type",
                "the app's",
            ),
        ];
        for (from, to, field, says) in cases {
            let text = FEEDS.replacen(from, to, 1);
            let (_, problems) = read(&text, "example.feeds");
            assert!(
                problems
                    .iter()
                    .any(|p| p.field == *field && p.message.contains(says)),
                "{from} -> {to}: {problems:#?}"
            );
        }
    }

    #[test]
    fn refuses_text_that_is_no_manifest() {
        for text in ["- a\n- b\n", "id: [\n"] {
            let (manifest, problems) = read(text, "example.habits");
            assert!(manifest.is_none());
            assert_eq!(problems[0].field, "app.yaml");
        }
    }

    #[test]
    fn allows_only_declared_origins() {
        let (manifest, _) = read(
            &HABITS.replace(
                "  - network: https://api.open-meteo.com",
                "  - network: https://api.open-meteo.com\n    reason: x\n  - network: https://*.example.com\n    reason: y\n  - network: http://localhost",
            ),
            "example.habits",
        );
        let manifest = manifest.unwrap();
        for (url, allowed) in [
            ("https://api.open-meteo.com/v1/forecast?x=1", true),
            ("https://API.open-meteo.com", true),
            ("https://api.open-meteo.com:443/", true),
            ("https://api.open-meteo.com:8443/", false),
            ("http://api.open-meteo.com/", false),
            ("https://open-meteo.com/", false),
            ("https://evil.example/?u=https://api.open-meteo.com", false),
            ("https://api.open-meteo.com@evil.example/", false),
            ("https://a.example.com/", true),
            ("https://a.b.example.com/", true),
            ("https://example.com/", false),
            ("https://badexample.com/", false),
            ("http://localhost:5173/api", true),
            ("ftp://api.open-meteo.com/", false),
            ("not a url", false),
        ] {
            assert_eq!(origin_allowed(&manifest, url), allowed, "{url}");
        }
    }

    #[test]
    fn reads_and_writes_a_blocks_body() {
        let one = vec!["days".to_string()];
        let body = read_block_body("database: daily-tracking\nhabit: Workout\n", &one).unwrap();
        assert_eq!(body.databases["days"], "daily-tracking");
        assert_eq!(body.data, json!({ "habit": "Workout" }));
        assert!(read_block_body("", &one).unwrap().databases.is_empty());
        assert!(read_block_body("- a\n", &one).is_err());

        let data = json!({ "habit": "Workout", "place": { "name": "Lisbon", "lat": 38.72 }, "days": [1, 2], "on": true, "note": "2026-12-04" });
        let written = write_block_body("", &one, &body.databases, &data).unwrap();
        assert!(
            written.starts_with("database: daily-tracking\n"),
            "{written}"
        );
        assert!(written.contains("note: \"2026-12-04\"\n"), "{written}");
        let again = read_block_body(&written, &one).unwrap();
        assert_eq!(again.databases, body.databases);
        assert_eq!(again.data, data);
        // Data the same as written keeps the text as it is, comments and all
        let kept = "habit: Workout # the morning one\n";
        assert_eq!(
            write_block_body(
                kept,
                &one,
                &Default::default(),
                &json!({ "habit": "Workout" })
            )
            .unwrap(),
            kept
        );
        assert!(
            write_block_body("", &one, &Default::default(), &json!({ "database": "x" })).is_err()
        );
        assert!(write_block_body("", &one, &Default::default(), &json!([1])).is_err());

        // Several databases, by key in the manifest's order
        let two = vec!["tasks".to_string(), "days".to_string()];
        let mut databases = std::collections::BTreeMap::new();
        databases.insert("days".to_string(), "daily-tracking".to_string());
        databases.insert("tasks".to_string(), "actions".to_string());
        let written = write_block_body("", &two, &databases, &json!({})).unwrap();
        assert_eq!(
            written,
            "databases:\n  tasks: actions\n  days: daily-tracking\n"
        );
        assert_eq!(
            read_block_body(&written, &two).unwrap().databases,
            databases
        );
        // The shorthand is the first key's
        let short = read_block_body("database: actions\n", &two).unwrap();
        assert_eq!(short.databases["tasks"], "actions");
    }

    #[test]
    fn works_out_settings_with_their_defaults_and_what_is_missing() {
        let (manifest, _) = read(HABITS, "example.habits");
        let settings = manifest.unwrap().blocks[0].settings.clone();
        let has = |_: &AppSetting, name: &str| name == "Workout";
        let (values, missing) = setting_values(&settings, &json!({}), &has);
        assert_eq!(values, json!({ "weeks": 26, "look": "grid" }));
        assert_eq!(missing, ["habit"]);
        // A property the database doesn't have is as good as none
        let (_, missing) = setting_values(&settings, &json!({ "habit": "Gone" }), &has);
        assert_eq!(missing, ["habit"]);
        let (values, missing) =
            setting_values(&settings, &json!({ "habit": "Workout", "weeks": 8 }), &has);
        assert_eq!(
            values,
            json!({ "habit": "Workout", "weeks": 8, "look": "grid" })
        );
        assert!(missing.is_empty());
    }
}
