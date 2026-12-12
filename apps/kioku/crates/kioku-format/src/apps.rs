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
    /// The property types a database needs at least one of each, such as `date` and `checkbox`
    pub properties: Vec<PropertyType>,
}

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
    /// The key of the database shape it connects to
    pub database: Option<String>,
    /// Its height in pixels before its page tells its own
    pub height: Option<u32>,
    /// Markdown holding the block as it is written
    pub examples: Vec<String>,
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
];
const SHAPE_KEYS: &[&str] = &["label", "description", "properties"];
const BLOCK_KEYS: &[&str] = &[
    "name",
    "version",
    "label",
    "description",
    "icon",
    "keywords",
    "entry",
    "database",
    "height",
    "examples",
];
const VIEW_KEYS: &[&str] = &["name", "label", "description", "icon", "entry", "database"];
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
    let mut reader = Reader::default();
    let manifest = reader.manifest(&doc, folder);
    (Some(manifest), reader.problems)
}

#[derive(Default)]
struct Reader {
    problems: Vec<Problem>,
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

        // Every database a block or view uses is read through a permission, as a person is asked for it
        let readable: Vec<&str> = permissions
            .iter()
            .filter(|p| p.kind == PermissionKind::Database && p.can.contains(&Access::Read))
            .filter_map(|p| p.database.as_deref())
            .collect();
        let used = blocks
            .iter()
            .enumerate()
            .filter_map(|(i, b)| Some((format!("blocks[{i}].database"), b.database.clone()?)))
            .chain(
                views
                    .iter()
                    .enumerate()
                    .map(|(i, v)| (format!("views[{i}].database"), v.database.clone())),
            );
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

        Manifest {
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
        }
    }

    fn databases(&mut self, doc: &Map<String, Value>) -> Vec<DatabaseShape> {
        let shapes = match doc.get("databases") {
            None | Some(Value::Null) => return Vec::new(),
            Some(Value::Object(shapes)) => shapes,
            Some(_) => {
                self.problem(
                    "databases",
                    "`databases` must be a mapping of keys to shapes, such as `days: { label: Daily log, properties: [date, checkbox] }`.",
                );
                return Vec::new();
            }
        };
        let mut out = Vec::new();
        for (key, shape) in shapes {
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
            let mut properties = Vec::new();
            let items = self.list(shape, "properties", &at);
            if items.is_empty() {
                self.problem(
                    join(&at, "properties"),
                    "`properties` lists the property types a database needs, such as `[date, checkbox]`.",
                );
            }
            for (i, item) in items.iter().enumerate() {
                let kind = item.as_str().and_then(PropertyType::parse);
                match kind {
                    Some(kind) => properties.push(kind),
                    None => self.problem(
                        format!("{at}.properties[{i}]"),
                        format!(
                            "`{}` isn't a property type. Use one of: {}.",
                            item.as_str()
                                .map_or_else(|| item.to_string(), str::to_string),
                            PropertyType::ALL
                                .iter()
                                .map(|t| t.name())
                                .collect::<Vec<_>>()
                                .join(", ")
                        ),
                    ),
                }
            }
            out.push(DatabaseShape {
                key: key.clone(),
                label,
                description,
                properties,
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
            let database = self.database_key(map, &at, keys);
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
                database,
                height,
                examples,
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
            out.push(AppView {
                name,
                label,
                description,
                icon,
                entry,
                database,
            });
        }
        out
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
    keys.sort();
    keys.dedup();
    keys
}

// MARK: - A block's body

/// The key of an app block's body that names the database it is connected to, which only a person's choice changes
pub const DATABASE_KEY: &str = "database";

/// An app block's YAML body read: the database it is connected to, `database:`, and its other keys, the block's own
/// data, as a JSON object. An empty body is no database and `{}`.
///
/// # Errors
///
/// What is wrong, when the body isn't a YAML mapping.
pub fn read_block_body(text: &str) -> Result<(Option<String>, Value), String> {
    match yaml::to_json(text) {
        Ok(Value::Null) => Ok((None, Value::Object(Map::new()))),
        Ok(Value::Object(mut map)) => {
            let database = match map.remove(DATABASE_KEY) {
                Some(Value::String(path)) => Some(path).filter(|p| !p.trim().is_empty()),
                Some(Value::Number(n)) => Some(n.to_string()),
                _ => None,
            };
            Ok((database, Value::Object(map)))
        }
        Ok(_) => Err("The block's data isn't a YAML mapping of keys and values.".to_string()),
        Err(error) => Err(format!("The block's data doesn't read as YAML: {error}.")),
    }
}

/// An app block's YAML body written whole: `database:` first, when it has one, then `data`'s keys, as people write YAML
/// by hand. `text`, the body as it was, is kept when the result reads as the same data.
///
/// # Errors
///
/// When `data` isn't a JSON object, or holds `database` itself.
pub fn write_block_body(
    text: &str,
    database: Option<&str>,
    data: &Value,
) -> Result<String, String> {
    let Value::Object(map) = data else {
        return Err("The block's data must be an object of keys and values.".to_string());
    };
    if map.contains_key(DATABASE_KEY) {
        return Err(
            "`database` is the block's connection, which only the person changes; leave it out of the data."
                .to_string(),
        );
    }
    if let Ok((was_database, was_data)) = read_block_body(text) {
        if was_database.as_deref() == database && &was_data == data {
            return Ok(text.to_string());
        }
    }
    let mut doc = Hash::new();
    if let Some(database) = database {
        doc.insert(
            Yaml::String(DATABASE_KEY.to_string()),
            Yaml::String(database.to_string()),
        );
    }
    for (key, value) in map {
        doc.insert(Yaml::String(key.clone()), json_yaml(value));
    }
    Ok(database::write(&doc))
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
    properties: [date, checkbox]
blocks:
  - name: heatmap
    label: Habit heatmap
    description: A year of one checkbox property as a grid.
    entry: heatmap.html
    database: days
    height: 180
    examples:
      - "```example.habits.heatmap@1\ndatabase: daily-tracking\nhabit: Workout\n```\n"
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
            vec![PropertyType::Date, PropertyType::Checkbox]
        );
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
                "    properties: [date, checkbox]",
                "    properties: [date, tickbox]",
                "databases.days.properties[1]",
                "checkbox",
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
        let (database, data) =
            read_block_body("database: daily-tracking\nhabit: Workout\n").unwrap();
        assert_eq!(database.as_deref(), Some("daily-tracking"));
        assert_eq!(data, json!({ "habit": "Workout" }));
        assert_eq!(read_block_body("").unwrap(), (None, json!({})));
        assert!(read_block_body("- a\n").is_err());

        let written = write_block_body(
            "",
            Some("daily-tracking"),
            &json!({ "habit": "Workout", "place": { "name": "Lisbon", "lat": 38.72 }, "days": [1, 2], "on": true, "note": "2026-12-04" }),
        )
        .unwrap();
        assert!(
            written.starts_with("database: daily-tracking\n"),
            "{written}"
        );
        assert!(written.contains("note: \"2026-12-04\"\n"), "{written}");
        let (database, again) = read_block_body(&written).unwrap();
        assert_eq!(database.as_deref(), Some("daily-tracking"));
        assert_eq!(
            again,
            json!({ "habit": "Workout", "place": { "name": "Lisbon", "lat": 38.72 }, "days": [1, 2], "on": true, "note": "2026-12-04" })
        );
        // Data the same as written keeps the text as it is, comments and all
        let kept = "habit: Workout # the morning one\n";
        assert_eq!(
            write_block_body(kept, None, &json!({ "habit": "Workout" })).unwrap(),
            kept
        );
        assert!(write_block_body("", None, &json!({ "database": "x" })).is_err());
        assert!(write_block_body("", None, &json!([1])).is_err());
    }
}
