//! JSON Schemas of the format's own YAML, `database.yaml`, `kioku.yaml` and a ` ```kioku.view ` block's, made from
//! the types below and committed in `crates/kioku-format/schemas/` as `database.json`, `workspace.json` and
//! `view.json`, for editors and agents.
//! They describe what Kioku writes, strictly; Kioku's readers (`database::definition`, the settings readers) stay
//! tolerant and the authority on what a file means. A test writes them again and fails when they were stale, as the
//! bindings' does, and reads the tour's and the playground's files against them.

// The types exist for their schema: only serde and schemars read their fields
#![allow(dead_code)]

use kioku_format::views::ViewType;
use rmcp::schemars::{self, JsonSchema};
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;

/// A database's `database.yaml`: its title, properties, views and templates
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(title = "Kioku database.yaml")]
pub struct DatabaseFile {
    /// The database's title, which its folder's name, a slug, follows
    title: Option<String>,
    /// An emoji, or an image's path relative to the database's folder
    icon: Option<String>,
    /// A built-in cover's name, an image's path relative to the folder, or an `https:` address
    cover: Option<String>,
    /// Where an image cover is cut, from 0, its top, to 1, its bottom
    #[schemars(range(min = 0.0, max = 1.0))]
    cover_position: Option<f64>,
    #[serde(default)]
    properties: Vec<Property>,
    page: Option<PageSection>,
    #[serde(default)]
    views: Vec<View>,
    templates: Option<Templates>,
}

/// How a row's page shows the properties, reverse sides included, each by its name
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct PageSection {
    /// The properties in the page's order; the others come after them
    order: Option<Vec<String>>,
    /// Properties the page leaves out while they have no value
    hide_when_empty: Option<Vec<String>>,
    /// Properties the page leaves out
    hide: Option<Vec<String>>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Property {
    name: String,
    #[serde(rename = "type")]
    kind: PropertyKind,
    /// A select's, multi-select's or status's options, in order
    options: Option<Vec<OptionEntry>>,
    /// A number's or formula's format: `number`, `percent` or `currency`
    format: Option<String>,
    currency: Option<String>,
    /// A relation's database, by its folder's path
    database: Option<String>,
    /// The name of the other side a relation adds to its database
    reverse: Option<String>,
    /// A rollup's relation
    relation: Option<String>,
    /// A rollup's property of the related rows
    property: Option<String>,
    /// A rollup's function, such as `count` or `sum`
    function: Option<String>,
    /// A formula, in Notion's formula language
    formula: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
enum PropertyKind {
    Text,
    Number,
    Select,
    MultiSelect,
    Status,
    Date,
    Checkbox,
    Url,
    Email,
    Phone,
    Files,
    Created,
    Edited,
    Relation,
    Rollup,
    Formula,
}

/// An option: its name, or its name with a status's group and a color
#[derive(Deserialize, JsonSchema)]
#[serde(untagged)]
enum OptionEntry {
    Name(String),
    Full {
        name: String,
        /// A status's group: `todo`, `doing` or `done`
        group: Option<String>,
        color: Option<String>,
    },
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct View {
    name: String,
    /// The database it shows, by its folder's path
    database: Option<String>,
    #[serde(rename = "type")]
    #[schemars(with = "Option<ViewKind>")]
    kind: Option<String>,
    /// Filters by property, see the workspace format's Views
    filter: Option<Value>,
    /// What the rows sort by, in order
    sort: Option<Vec<Sort>>,
    group_by: Option<GroupBy>,
    /// Groups inside each group by a second property, Notion's Sub-group
    sub_group_by: Option<GroupBy>,
    /// The date property a calendar or timeline places its rows by
    date: Option<String>,
    /// The date property a timeline's rows end at, where `date` isn't a range
    end_date: Option<String>,
    /// The properties shown, in order
    columns: Option<Vec<String>>,
    /// Rows' file names in the order they were dragged into
    order: Option<Vec<String>>,
    /// The columns whose text wraps in a table, `title` for the title, or `true` for every column
    wrap: Option<Value>,
    /// `false` draws no lines between a table's columns
    show_vertical_lines: Option<bool>,
    /// `false` shows no page icon before a table row's title
    show_page_icon: Option<bool>,
    /// Where a row opens, such as `side_peek`, `center_peek` or `full_page`
    open: Option<String>,
    /// How many rows show before "Load more"
    #[schemars(range(min = 1))]
    limit: Option<u32>,
    /// Column widths in pixels, by property
    widths: Option<BTreeMap<String, f64>>,
    /// How many of a table's columns, from the title, stay in place as it scrolls sideways; 1 without it
    frozen_columns: Option<u32>,
    /// A calculation at a column's foot, by property
    calculate: Option<BTreeMap<String, String>>,
    /// What a gallery's card shows
    preview: Option<String>,
    card_size: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Sort {
    /// A property's name, or `title`
    property: String,
    /// Ascending without it
    direction: Option<Direction>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
enum Direction {
    Ascending,
    Descending,
}

/// A grouping: a property's name, or the property with how its groups show
#[derive(Deserialize, JsonSchema)]
#[serde(untagged)]
enum GroupBy {
    Name(String),
    Full(Grouping),
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Grouping {
    property: String,
    /// Whether groups without rows are left out
    hide_empty: Option<bool>,
    /// The groups left out, `null` for rows without a value
    hide: Option<Vec<Value>>,
    /// Groups by name rather than in option order
    sort: Option<Direction>,
    /// `false` shows a board's columns without their options' colors
    colors: Option<bool>,
}

/// A view's `type:`, one of `ViewType`'s layouts or one Kioku keeps and shows as a table
struct ViewKind;

impl JsonSchema for ViewKind {
    fn schema_name() -> std::borrow::Cow<'static, str> {
        return "ViewKind".into();
    }

    fn json_schema(_: &mut schemars::SchemaGenerator) -> schemars::Schema {
        let mut names: Vec<&str> = ViewType::ALL.iter().map(|kind| kind.name()).collect();
        names.extend(["calendar", "timeline"]);
        return schemars::json_schema!({
            "type": "string",
            "anyOf": [{ "enum": names }, { "pattern": "^[^.\\s]+(\\.[^.\\s]+)+$" }]
        });
    }
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Templates {
    /// The template New starts from, by its file name in the database's `_templates/`
    default: Option<String>,
    #[serde(default)]
    repeat: Vec<Repeat>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Repeat {
    /// The template, by its file name in the database's `_templates/`
    template: String,
    every: Every,
    /// Days of the week for a week, or the day of the month for a month
    on: Option<Value>,
    /// The time of day it is due from, `HH:MM`
    #[schemars(regex(pattern = r"^[0-9]{2}:[0-9]{2}$"))]
    at: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
enum Every {
    Day,
    Week,
    Month,
    Quarter,
    Year,
}

/// The workspace's `kioku.yaml`: its version, name, favorites, top-level order and the types of plain pages'
/// properties
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(title = "Kioku kioku.yaml")]
pub struct SettingsFile {
    /// The format's version, which covers every file of the workspace
    #[schemars(range(min = 1))]
    format: Option<u32>,
    /// The workspace's name, in place of its folder's
    name: Option<String>,
    /// Pages and databases by path, without `.md`, in the sidebar's order
    favorites: Option<Vec<String>>,
    /// The top level's names in the order the sidebar shows them
    order: Option<Vec<String>>,
    /// The types of the properties of pages outside a database, which are those that need no database
    #[serde(default)]
    properties: Vec<Property>,
}

/// A page's ` ```kioku.view ` block, which shows a database in the page
#[derive(Deserialize, JsonSchema)]
#[serde(untagged)]
#[schemars(title = "Kioku view block")]
enum ViewBlock {
    Inline(InlineDatabase),
    Linked(LinkedView),
}

/// An inline database: the database itself, with its own views
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct InlineDatabase {
    /// The database, by its folder's path
    database: String,
    /// `false` hides the database's name over the block
    show_title: Option<bool>,
}

/// A linked view: views of the block's own, each naming its database
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct LinkedView {
    views: Vec<View>,
    /// `false` hides the shown view's database's name over the block
    show_title: Option<bool>,
}

/// A schema's `View`, whose `database` only a view block's views have, and have to
fn with_views(schema: schemars::Schema, is_block: bool) -> schemars::Schema {
    let mut json = schema.to_value();
    let view = &mut json["$defs"]["View"];
    if is_block {
        if let Some(required) = view["required"].as_array_mut() {
            required.push("database".into());
        }
    } else if let Some(properties) = view["properties"].as_object_mut() {
        properties.remove("database");
    }
    return schemars::Schema::try_from(json).unwrap_or_default();
}

/// The committed schemas, by file name in `crates/kioku-format/schemas/`
fn schemas() -> Vec<(&'static str, String)> {
    let json = |schema: schemars::Schema| {
        return format!(
            "{}\n",
            serde_json::to_string_pretty(&schema).unwrap_or_default()
        );
    };
    return vec![
        (
            "database.json",
            json(with_views(schemars::schema_for!(DatabaseFile), false)),
        ),
        (
            "view.json",
            json(with_views(schemars::schema_for!(ViewBlock), true)),
        ),
        ("workspace.json", json(schemars::schema_for!(SettingsFile))),
    ];
}

#[cfg(test)]
mod tests {
    use super::*;
    use kioku_format::views::is_view_block;
    use std::path::Path;

    #[test]
    fn the_committed_schemas_are_what_the_types_make() {
        let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../crates/kioku-format/schemas");
        std::fs::create_dir_all(&folder).unwrap();
        let mut stale = Vec::new();
        for (name, text) in schemas() {
            let path = folder.join(name);
            if std::fs::read_to_string(&path).unwrap_or_default() != text {
                std::fs::write(&path, &text).unwrap();
                stale.push(name);
            }
        }
        assert!(
            stale.is_empty(),
            "crates/kioku-format/schemas/ {stale:?} were stale and are now written again; commit them"
        );
    }

    /// Every `database.yaml` and `kioku.yaml` below `folder` read as JSON
    fn files(folder: &Path, name: &str, out: &mut Vec<(String, Value)>) {
        for entry in std::fs::read_dir(folder).unwrap().flatten() {
            let path = entry.path();
            if entry.file_type().unwrap().is_dir() {
                files(&path, name, out);
            } else if entry.file_name() == name {
                let text = std::fs::read_to_string(&path).unwrap();
                let doc = kioku_format::yaml::to_json(&text).unwrap();
                out.push((path.display().to_string(), doc));
            }
        }
    }

    /// Every view block of a page below `folder`, read as JSON
    fn view_blocks(folder: &Path, out: &mut Vec<(String, Value)>) {
        for entry in std::fs::read_dir(folder).unwrap().flatten() {
            let path = entry.path();
            if entry.file_type().unwrap().is_dir() {
                view_blocks(&path, out);
            } else if path.extension().is_some_and(|extension| extension == "md") {
                let text = std::fs::read_to_string(&path).unwrap();
                let document = kioku_markdown::parse(&text);
                for block in kioku_markdown::walk(&document.blocks) {
                    let kioku_markdown::BlockKind::FencedBlock { name, text, .. } = &block.kind
                    else {
                        continue;
                    };
                    if is_view_block(name) {
                        let doc = kioku_format::yaml::to_json(text).unwrap();
                        out.push((path.display().to_string(), doc));
                    }
                }
            }
        }
    }

    #[test]
    fn the_tour_and_the_playground_are_what_the_schemas_describe() {
        let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let roots = [
            app.join("src-tauri/src/modules/workspace/seed"),
            app.join("tests/playground/workspace"),
        ];
        for root in roots {
            let mut found = Vec::new();
            files(&root, "database.yaml", &mut found);
            assert!(!found.is_empty());
            for (path, json) in found {
                let read = serde_json::from_value::<DatabaseFile>(json);
                assert!(read.is_ok(), "{path}: {:?}", read.err());
            }
            let mut found = Vec::new();
            files(&root, "kioku.yaml", &mut found);
            for (path, json) in found {
                let read = serde_json::from_value::<SettingsFile>(json);
                assert!(read.is_ok(), "{path}: {:?}", read.err());
            }
            let mut found = Vec::new();
            view_blocks(&root, &mut found);
            assert!(!found.is_empty());
            for (path, json) in found {
                let read = serde_json::from_value::<ViewBlock>(json);
                assert!(read.is_ok(), "{path}: {:?}", read.err());
            }
        }
    }
}
