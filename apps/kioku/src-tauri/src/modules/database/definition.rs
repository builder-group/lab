//! `database.yaml` as everything reads it: the window through `read_database`, the index's schemas
//! (`schema.rs`), queries and `kioku mcp`. Reading is tolerant: what doesn't fit is left out or read as the
//! nearest thing that does, keys Kioku doesn't know are kept in the file, and each is listed as a `Diagnostic`.
//! Rust edits it too, keeping its comments and lines (`database::edit`); every write goes through `pages::apply`,
//! which checks it with `check` here. See section 7 of `crates/kioku-format/SPEC.md`.

use crate::common::format_words;
use crate::modules::database::filter_input;
use crate::modules::database::query::FilterOp;
use crate::modules::database::schema::{Schema, Schemas, StatusGroup};
use kioku_format::layout::DATABASE_FILE;
use kioku_format::versions::{Family, Tag, TAG_KEY};
pub use kioku_format::views::ViewType;
use kioku_format::yaml;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use yaml_rust2::{Yaml, YamlLoader};

/// A database as the window shows it: its own properties, the reverse sides other databases add, its views
/// and templates, and what reading the file found
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Database {
    /// The database's folder, workspace-relative
    pub folder: String,
    /// The properties `database.yaml` declares, in order
    pub properties: Vec<DatabaseProperty>,
    /// The reverse sides other databases add with `reverse:`, after a property of this name the file declares
    pub reverse: Vec<DatabaseProperty>,
    /// Never empty: a database without saved views has one, All, that shows every row
    pub views: Vec<DatabaseView>,
    /// `title:` of its `database.yaml`, else its folder's name
    pub title: String,
    /// The template New starts from, by its name in the database's `_templates/`
    #[specta(optional)]
    pub default_template: Option<String>,
    /// The templates that make a page every day, week, month, quarter or year
    pub repeats: Vec<Repeat>,
    /// An emoji or an image path relative to the database folder
    #[specta(optional)]
    pub icon: Option<String>,
    /// A built-in cover's name or an image path relative to the database folder
    #[specta(optional)]
    pub cover: Option<String>,
    /// Where the cover's image is cut, from 0 for its top to 1 for its bottom, from `cover_position:`
    #[specta(optional)]
    pub cover_position: Option<f64>,
    /// The format version from `$kioku: database@N`, the current one without a tag
    pub version: u32,
    /// A newer format than this build reads: shown, never written
    pub is_read_only: bool,
    /// Keys left out or kept unread and views that don't fit, in file order
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseProperty {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: PropertyType,
    /// Option names in order, for select, multi-select and status
    #[specta(optional)]
    pub options: Option<Vec<String>>,
    /// Status options by group
    #[specta(optional)]
    pub groups: Option<BTreeMap<String, StatusGroup>>,
    /// Options' colors as written, from their `color:`
    #[specta(optional)]
    pub colors: Option<BTreeMap<String, OptionColor>>,
    /// Every option's color as it shows, see `option_colors`
    #[specta(optional)]
    pub option_colors: Option<BTreeMap<String, OptionColor>>,
    /// How numbers, rollups and formulas show
    #[specta(optional)]
    pub format: Option<NumberFormat>,
    /// How dates and created or edited times show, from the same `format:` key
    #[specta(optional)]
    pub date_format: Option<DateFormat>,
    #[specta(optional)]
    pub currency: Option<String>,
    /// Relation: the target database as written, by folder path or name. On a reverse side, the folder
    /// declaring the relation.
    #[specta(optional)]
    pub database: Option<String>,
    /// Relation: the folder of the database `database` names, as queries find it (`Schemas::find_folder`); `None`
    /// when no database or more than one has that name. Filled in only where the workspace is known, by `database`.
    #[specta(optional)]
    pub database_folder: Option<String>,
    /// Relation: the name of the side it adds to the target database
    #[specta(optional)]
    pub reverse: Option<String>,
    /// Relation: the date property it matches by instead of storing links
    #[specta(optional)]
    pub match_date: Option<String>,
    /// Rollup: the relation, the property of the related rows and how they combine
    #[specta(optional)]
    pub relation: Option<String>,
    #[specta(optional)]
    pub property: Option<String>,
    #[specta(optional)]
    pub function: Option<String>,
    #[specta(optional)]
    pub formula: Option<String>,
    /// A reverse side another database adds; `database` is then the folder declaring it
    #[specta(optional)]
    pub is_reverse: Option<bool>,
}

impl DatabaseProperty {
    fn new(name: String, kind: PropertyType) -> DatabaseProperty {
        return DatabaseProperty {
            name,
            kind,
            options: None,
            groups: None,
            colors: None,
            option_colors: None,
            format: None,
            date_format: None,
            currency: None,
            database: None,
            database_folder: None,
            reverse: None,
            match_date: None,
            relation: None,
            property: None,
            function: None,
            formula: None,
            is_reverse: None,
        };
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum PropertyType {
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
    /// Notion's Files & media: workspace files by path relative to the row's folder, or web addresses
    Files,
    Created,
    Edited,
    Relation,
    Rollup,
    Formula,
}

impl PropertyType {
    pub fn parse(text: &str) -> Option<PropertyType> {
        return Some(match text {
            "text" => PropertyType::Text,
            "number" => PropertyType::Number,
            "select" => PropertyType::Select,
            "multi_select" => PropertyType::MultiSelect,
            "status" => PropertyType::Status,
            "date" => PropertyType::Date,
            "checkbox" => PropertyType::Checkbox,
            "url" => PropertyType::Url,
            "email" => PropertyType::Email,
            "phone" => PropertyType::Phone,
            "files" => PropertyType::Files,
            "created" => PropertyType::Created,
            "edited" => PropertyType::Edited,
            "relation" => PropertyType::Relation,
            "rollup" => PropertyType::Rollup,
            "formula" => PropertyType::Formula,
            _ => return None,
        });
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum NumberFormat {
    Number,
    Percent,
    Currency,
}

/// Notion's Date format, by the name `format:` takes on a date: `full` "30 November 2026", `short` "30/11/2026",
/// `relative` Today or Yesterday near today, `iso` "2026-11-30". Without one, "30 Nov 2026".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum DateFormat {
    Full,
    Short,
    Relative,
    Iso,
}

/// Notion's option colors, by the name `color:` takes
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum OptionColor {
    Default,
    Gray,
    Brown,
    Orange,
    Yellow,
    Green,
    Blue,
    Purple,
    Pink,
    Red,
}

impl OptionColor {
    pub(crate) fn parse(text: &str) -> Option<OptionColor> {
        return Some(match text {
            "default" => OptionColor::Default,
            "gray" => OptionColor::Gray,
            "brown" => OptionColor::Brown,
            "orange" => OptionColor::Orange,
            "yellow" => OptionColor::Yellow,
            "green" => OptionColor::Green,
            "blue" => OptionColor::Blue,
            "purple" => OptionColor::Purple,
            "pink" => OptionColor::Pink,
            "red" => OptionColor::Red,
            _ => return None,
        });
    }
}

/// The colors an option without `color:` takes from its name, never `default`
const PICKED: [OptionColor; 9] = [
    OptionColor::Gray,
    OptionColor::Brown,
    OptionColor::Orange,
    OptionColor::Yellow,
    OptionColor::Green,
    OptionColor::Blue,
    OptionColor::Purple,
    OptionColor::Pink,
    OptionColor::Red,
];

/// Each option's color as it shows, by the format spec's "Options": its `color:`, else a status option's group's,
/// as Notion's are (to-do gray, in progress blue, complete green), else one picked from its name, the same for every
/// reader. The options without `color:` take different colors while the nine last: one whose pick an option before it
/// has, written or picked, takes the next free one.
pub fn option_colors(
    options: &[String],
    written: &BTreeMap<String, OptionColor>,
    groups: Option<&BTreeMap<String, StatusGroup>>,
) -> BTreeMap<String, OptionColor> {
    let mut taken: Vec<OptionColor> = written.values().copied().collect();
    let mut colors = BTreeMap::new();
    for name in options {
        if let Some(color) = written.get(name) {
            colors.insert(name.clone(), *color);
            continue;
        }
        let mut color = picked_color(name);
        for _ in 1..PICKED.len() {
            if !taken.contains(&color) {
                break;
            }
            let at = PICKED.iter().position(|c| *c == color).unwrap_or(0);
            color = PICKED[(at + 1) % PICKED.len()];
        }
        taken.push(color);
        let group = groups
            .and_then(|groups| groups.get(name))
            .map(|group| match group {
                StatusGroup::Todo => OptionColor::Gray,
                StatusGroup::Doing => OptionColor::Blue,
                StatusGroup::Done => OptionColor::Green,
            });
        colors.insert(name.clone(), group.unwrap_or(color));
    }
    return colors;
}

/// The color picked from an option's name, without case or the spaces around it: FNV-1a over its UTF-16 units, then
/// MurmurHash3's finalizer, since FNV-1a alone spreads short names unevenly over the nine colors
fn picked_color(name: &str) -> OptionColor {
    let mut hash: u32 = 0x811c_9dc5;
    for unit in name.trim().to_lowercase().encode_utf16() {
        hash ^= u32::from(unit);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash ^= hash >> 16;
    hash = hash.wrapping_mul(0x85eb_ca6b);
    hash ^= hash >> 13;
    hash = hash.wrapping_mul(0xc2b2_ae35);
    hash ^= hash >> 16;
    return PICKED[(hash % PICKED.len() as u32) as usize];
}

/// The types a page outside a database can have, those that need no database, in Notion's order
pub const PLAIN_TYPES: [PropertyType; 9] = [
    PropertyType::Text,
    PropertyType::Number,
    PropertyType::Select,
    PropertyType::MultiSelect,
    PropertyType::Date,
    PropertyType::Checkbox,
    PropertyType::Url,
    PropertyType::Email,
    PropertyType::Phone,
];

/// The workspace's types of the properties of pages outside a database, `properties:` of `kioku.yaml`, each
/// `Name: type` or `Name: { type, options }`, read like a database's properties. An entry of a type such a page
/// can't have, or that doesn't read, is left out.
pub fn plain_types(settings: &str) -> Vec<DatabaseProperty> {
    let Ok(docs) = YamlLoader::load_from_str(settings) else {
        return Vec::new();
    };
    let Some(Yaml::Hash(entries)) = docs.first().map(|doc| &doc["properties"]) else {
        return Vec::new();
    };
    let mut ignored = Vec::new();
    return entries
        .iter()
        .enumerate()
        .filter_map(|(i, (key, entry))| {
            let name = scalar_text(key)?;
            let mut item = match entry {
                Yaml::Hash(item) => item.clone(),
                Yaml::String(kind) => {
                    let mut item = yaml_rust2::yaml::Hash::new();
                    item.insert(Yaml::String("type".into()), Yaml::String(kind.clone()));
                    item
                }
                _ => return None,
            };
            item.insert(Yaml::String("name".into()), Yaml::String(name));
            let property = read_property(&Yaml::Hash(item), i, &mut ignored)?;
            return PLAIN_TYPES.contains(&property.kind).then_some(property);
        })
        .collect();
}

/// A saved way to look at a database: which rows show, in what order and how
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseView {
    pub name: String,
    #[serde(rename = "type")]
    #[specta(optional)]
    pub kind: Option<ViewType>,
    /// Rows must match every filter and every group
    pub filters: Vec<ViewFilter>,
    /// The filter's `any:` and `all:` items, nested to any depth
    #[specta(optional)]
    pub groups: Option<Vec<FilterGroup>>,
    pub sorts: Vec<ViewSort>,
    #[specta(optional)]
    pub group_by: Option<ViewGroupBy>,
    /// Shown properties in order, on each card in a board or gallery; all when missing
    #[specta(optional)]
    pub columns: Option<Vec<String>>,
    /// Row titles in the order cards were dragged into, `order:`, which applies while the view has no sort
    #[specta(optional)]
    pub order: Option<Vec<String>>,
    /// Properties whose cells wrap their text onto more lines, `wrap:`
    #[specta(optional)]
    pub wrap: Option<Vec<String>>,
    /// How a row opens from the view, `open:`; a side peek when missing, like Notion
    #[specta(optional)]
    pub open: Option<OpenPagesIn>,
    /// Columns dragged to a width of their own, in px by property name, `widths:`; the rest take their type's
    #[specta(optional)]
    pub widths: Option<BTreeMap<String, u32>>,
    /// What the table's foot shows under each property, Notion's Calculate, `calculate:`: a function by property
    /// name, such as `Count: sum`, see `compute::calculate`
    #[specta(optional)]
    pub calculate: Option<BTreeMap<String, String>>,
    /// A gallery card's picture, Notion's Card preview, `preview:`: `cover`, `content` (the page's first image or
    /// its first lines), `none`, or the name of a files property; the page's content when missing, as in Notion
    #[specta(optional)]
    pub preview: Option<String>,
    /// A gallery's card size, `card_size:`; medium when missing
    #[specta(optional)]
    pub card_size: Option<CardSize>,
}

/// How big a gallery's cards are, Notion's Card size
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum CardSize {
    Small,
    Medium,
    Large,
}

impl CardSize {
    pub fn parse(text: &str) -> Option<CardSize> {
        return match text {
            "small" => Some(CardSize::Small),
            "medium" => Some(CardSize::Medium),
            "large" => Some(CardSize::Large),
            _ => None,
        };
    }
}

/// Where a view opens its rows, Notion's "Open pages in"
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum OpenPagesIn {
    SidePeek,
    CenterPeek,
    FullPage,
}

impl OpenPagesIn {
    pub fn parse(text: &str) -> Option<OpenPagesIn> {
        return match text {
            "side_peek" => Some(OpenPagesIn::SidePeek),
            "center_peek" => Some(OpenPagesIn::CenterPeek),
            "full_page" => Some(OpenPagesIn::FullPage),
            _ => None,
        };
    }
}

/// How a view orders its groups: in option order (`manual`), or by their text
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum GroupSort {
    Manual,
    Ascending,
    Descending,
}

impl GroupSort {
    pub fn parse(text: &str) -> Option<GroupSort> {
        return match text {
            "manual" => Some(GroupSort::Manual),
            "ascending" => Some(GroupSort::Ascending),
            "descending" => Some(GroupSort::Descending),
            _ => None,
        };
    }
}

impl DatabaseView {
    /// The view a database without saved views shows: every row
    pub(crate) fn all() -> DatabaseView {
        return DatabaseView {
            name: "All".to_string(),
            kind: None,
            filters: Vec::new(),
            groups: None,
            sorts: Vec::new(),
            group_by: None,
            columns: None,
            order: None,
            wrap: None,
            open: None,
            widths: None,
            calculate: None,
            preview: None,
            card_size: None,
        };
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct ViewFilter {
    /// A property name, or `Name` for the page title
    pub property: String,
    pub op: FilterOp,
    #[serde(default)]
    #[specta(type = specta_typescript::Unknown)]
    pub value: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(untagged)]
pub enum FilterGroup {
    Any { any: Vec<ViewFilterNode> },
    All { all: Vec<ViewFilterNode> },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(untagged)]
pub enum ViewFilterNode {
    Group(FilterGroup),
    Condition(ViewFilter),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct ViewSort {
    /// A property name, or `Name` for the page title
    pub property: String,
    pub descending: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ViewGroupBy {
    /// A property name, or `Name` for the page title
    pub property: String,
    pub hide_empty: bool,
    /// Group values a board leaves out of its columns, `null` for rows without a value
    #[specta(optional, type = Option<Vec<specta_typescript::Unknown>>)]
    pub hidden: Option<Vec<Value>>,
    /// `sort:`, groups in option order when missing
    #[specta(optional)]
    pub sort: Option<GroupSort>,
    /// `colors: false` draws a board's columns without their options' colors
    #[specta(optional)]
    pub colors: Option<bool>,
    /// `show_no_value: true` keeps a board's column of rows without a value while it is empty, which it otherwise
    /// leaves out
    #[specta(optional)]
    pub show_no_value: Option<bool>,
}

/// A template that makes a page every period, from `templates: repeat:`
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct Repeat {
    /// The template's name in the database's `_templates/`
    pub template: String,
    pub every: Period,
    /// `on:` of a weekly repeat: the days a page is due, Monday when left out
    #[specta(optional)]
    pub weekdays: Option<Vec<Weekday>>,
    /// `on:` of a monthly repeat: the day of the month, 1 when left out, the last day in a shorter month
    #[specta(optional)]
    pub day: Option<u32>,
    /// `at:`, the time of day from which the page is due, `HH:MM`; from the day's start when left out
    #[specta(optional)]
    pub at: Option<String>,
    /// `title:`, the new page's name with template variables, `{{date:iso}}` for a day when left out
    #[specta(optional)]
    pub title: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum Period {
    Day,
    Week,
    Month,
    Quarter,
    Year,
}

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, specta::Type,
)]
#[serde(rename_all = "snake_case")]
pub enum Weekday {
    Monday,
    Tuesday,
    Wednesday,
    Thursday,
    Friday,
    Saturday,
    Sunday,
}

const WEEKDAYS: [(&str, Weekday); 7] = [
    ("monday", Weekday::Monday),
    ("tuesday", Weekday::Tuesday),
    ("wednesday", Weekday::Wednesday),
    ("thursday", Weekday::Thursday),
    ("friday", Weekday::Friday),
    ("saturday", Weekday::Saturday),
    ("sunday", Weekday::Sunday),
];

/// Something reading `database.yaml` found
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub kind: DiagnosticKind,
    /// The view it is about, by the name it shows under
    #[specta(optional)]
    pub view: Option<String>,
    /// What and why, written for the person and for agents
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum DiagnosticKind {
    /// The file doesn't read as a YAML mapping, so it reads as an empty database
    Syntax,
    /// The `$kioku:` tag names another kind of file, or a version this build doesn't write
    Format,
    /// A key Kioku doesn't read, kept in the file as written
    UnknownKey,
    /// A property left out or read as text
    Property,
    /// A view, or part of one, that doesn't fit the database; the view shows without that part
    View,
    /// A repeat or default template left out
    Template,
}

impl DiagnosticKind {
    /// Kept keys only inform; every other kind is something the file says that Kioku doesn't do
    pub fn is_problem(self) -> bool {
        return self != DiagnosticKind::UnknownKey;
    }
}

// MARK: - Reading one file

/// One `database.yaml` read on its own, before other databases add their reverse sides
#[derive(Debug, Clone, Default)]
pub struct Definition {
    pub properties: Vec<DatabaseProperty>,
    pub views: Vec<DatabaseView>,
    /// Each saved view as written, by the name it shows under, for `check_views`
    pub written_views: Vec<(String, Value)>,
    pub default_template: Option<String>,
    pub repeats: Vec<Repeat>,
    /// `title:`, the database's title, which its folder's name follows
    pub title: Option<String>,
    pub icon: Option<String>,
    pub cover: Option<String>,
    pub cover_position: Option<f64>,
    pub version: u32,
    pub is_read_only: bool,
    /// What reading this file alone found; views are checked against the workspace in `database`
    pub diagnostics: Vec<Diagnostic>,
}

const TOP_KEYS: &[&str] = &[
    TAG_KEY,
    kioku_format::title::TITLE_KEY,
    "properties",
    "views",
    "templates",
    "default_template",
    "icon",
    "cover",
    COVER_POSITION_KEY,
];

/// Where a cover image is cut, a number from 0, its top, to 1, its bottom, as Notion's Reposition sets it; also a
/// page's own frontmatter key
pub const COVER_POSITION_KEY: &str = "cover_position";
pub(crate) const PROPERTY_KEYS: &[&str] = &[
    "name",
    "type",
    "options",
    "format",
    "currency",
    "database",
    "reverse",
    "match_date",
    "relation",
    "property",
    "function",
    "formula",
];
const OPTION_KEYS: &[&str] = &["name", "group", "color"];
// The keys every view has; each layout adds its own, `ViewType::keys`
const VIEW_KEYS: &[&str] = &[
    "name", "type", "filter", "sort", "group_by", "columns", "order", "open",
];

/// The keys a view reads: every layout's, since a view keeps its settings of other layouts for when it switches back
fn view_keys() -> Vec<&'static str> {
    let own = ViewType::ALL.iter().flat_map(|kind| kind.keys());
    return VIEW_KEYS.iter().copied().chain(own.copied()).collect();
}

const TEMPLATE_KEYS: &[&str] = &["default", "repeat"];
const REPEAT_KEYS: &[&str] = &["template", "every", "on", "at", "title"];

/// Reads a `database.yaml`'s text
pub fn parse(text: &str) -> Definition {
    let mut out = Definition {
        version: 1,
        ..Definition::default()
    };
    let doc = match YamlLoader::load_from_str(text) {
        Ok(docs) => docs.into_iter().next().unwrap_or(Yaml::Null),
        Err(error) => {
            out.diagnostics.push(problem(
                DiagnosticKind::Syntax,
                format!("database.yaml doesn't read as YAML ({error}), so the database shows empty until it is fixed"),
            ));
            out.views.push(DatabaseView::all());
            return out;
        }
    };
    let Yaml::Hash(top) = &doc else {
        if !matches!(doc, Yaml::Null) {
            out.diagnostics.push(problem(
                DiagnosticKind::Syntax,
                "database.yaml holds no keys such as `properties:`, so the database shows empty"
                    .to_string(),
            ));
        }
        out.views.push(DatabaseView::all());
        return out;
    };
    // The text read as YAML just now, so its tag reads too
    let tag = Tag::read(text, Family::Database).unwrap_or(Tag {
        family: Family::Database,
        version: Family::Database.current(),
        problem: None,
    });
    // The same text as JSON, as the crate reads YAML
    let json = yaml::to_json(text).unwrap_or(Value::Null);
    out.version = tag.version;
    out.is_read_only = tag.is_newer();
    if tag.is_newer() {
        out.diagnostics.push(problem(
            DiagnosticKind::Format,
            format_words::newer("This database", Family::Database, tag.version),
        ));
    }
    if let Some(tag_problem) = &tag.problem {
        out.diagnostics.push(problem(
            DiagnosticKind::Format,
            format_words::tag_problem(tag_problem, Family::Database),
        ));
    }
    unknown_keys(top, TOP_KEYS, "database.yaml", &mut out.diagnostics);

    match &doc["properties"] {
        Yaml::Array(items) => {
            for (i, item) in items.iter().enumerate() {
                if let Some(property) = read_property(item, i, &mut out.diagnostics) {
                    out.properties.push(property);
                }
            }
        }
        Yaml::BadValue | Yaml::Null => {}
        _ => out.diagnostics.push(problem(
            DiagnosticKind::Property,
            "`properties:` is a list such as `- name: Status`, so it is left out".to_string(),
        )),
    }

    match &doc["views"] {
        Yaml::Array(items) => {
            for (i, item) in items.iter().enumerate() {
                let fallback = format!("View {}", i + 1);
                let Yaml::Hash(hash) = item else {
                    out.diagnostics.push(problem(
                        DiagnosticKind::View,
                        format!(
                            "{fallback} isn't a mapping such as `name: Inbox`, so it is left out"
                        ),
                    ));
                    continue;
                };
                let written = json["views"][i].clone();
                let mut view = read_view(&written, &fallback);
                // Tabs are told apart by name, so a hand-written duplicate gets a number
                view.name = unique_name(&out.views, &view.name);
                let mut kept = Vec::new();
                unknown_keys(
                    hash,
                    &view_keys(),
                    &format!("the view “{}”", view.name),
                    &mut kept,
                );
                out.diagnostics.extend(kept.into_iter().map(|d| Diagnostic {
                    view: Some(view.name.clone()),
                    ..d
                }));
                out.written_views.push((view.name.clone(), written));
                out.views.push(view);
            }
        }
        Yaml::BadValue | Yaml::Null => {}
        _ => out.diagnostics.push(problem(
            DiagnosticKind::View,
            "`views:` is a list such as `- name: Inbox`, so it is left out".to_string(),
        )),
    }
    if out.views.is_empty() {
        out.views.push(DatabaseView::all());
    }

    read_templates(&doc, &mut out);
    out.title = match &doc[kioku_format::title::TITLE_KEY] {
        Yaml::String(title) => Some(title.clone()),
        Yaml::Null => Some(String::new()),
        Yaml::BadValue => None,
        Yaml::Real(text) => Some(text.clone()),
        Yaml::Integer(number) => Some(number.to_string()),
        Yaml::Boolean(flag) => Some(flag.to_string()),
        _ => None,
    };
    for (key, slot) in [("icon", &mut out.icon), ("cover", &mut out.cover)] {
        *slot = doc[key]
            .as_str()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
    }
    out.cover_position = doc[COVER_POSITION_KEY]
        .as_f64()
        .or_else(|| doc[COVER_POSITION_KEY].as_i64().map(|n| n as f64))
        .map(|n| n.clamp(0.0, 1.0));
    return out;
}

fn problem(kind: DiagnosticKind, message: String) -> Diagnostic {
    return Diagnostic {
        kind,
        view: None,
        message,
    };
}

fn unknown_keys(
    hash: &yaml_rust2::yaml::Hash,
    known: &[&str],
    place: &str,
    diagnostics: &mut Vec<Diagnostic>,
) {
    let unknown: Vec<String> = hash
        .keys()
        .filter_map(|key| key.as_str())
        .filter(|key| !known.contains(key))
        .map(|key| format!("`{key}`"))
        .collect();
    if unknown.is_empty() {
        return;
    }
    let (what, them) = if unknown.len() == 1 {
        ("key", "it stays")
    } else {
        ("keys", "they stay")
    };
    diagnostics.push(problem(
        DiagnosticKind::UnknownKey,
        format!(
            "Kioku doesn't read the {what} {} in {place}; {them} as written",
            unknown.join(", ")
        ),
    ));
}

fn read_property(
    item: &Yaml,
    index: usize,
    diagnostics: &mut Vec<Diagnostic>,
) -> Option<DatabaseProperty> {
    let Some(name) = item["name"].as_str().map(str::to_string) else {
        diagnostics.push(problem(
            DiagnosticKind::Property,
            format!("Property {} has no `name:`, so it is left out", index + 1),
        ));
        return None;
    };
    let kind = match &item["type"] {
        Yaml::BadValue | Yaml::Null => PropertyType::Text,
        value => match value.as_str().and_then(PropertyType::parse) {
            Some(kind) => kind,
            None => {
                diagnostics.push(problem(
                    DiagnosticKind::Property,
                    format!(
                        "{name} has the type {}, which Kioku doesn't know, so it reads as text. Types are text, number, select, multi_select, status, date, checkbox, url, email, phone, created, edited, relation, rollup and formula.",
                        scalar_text(value).unwrap_or_else(|| "that isn't a word".to_string())
                    ),
                ));
                PropertyType::Text
            }
        },
    };
    let mut property = DatabaseProperty::new(name.clone(), kind);
    if let Yaml::Hash(hash) = item {
        unknown_keys(hash, PROPERTY_KEYS, &name, diagnostics);
    }
    if let Yaml::Array(options) = &item["options"] {
        let mut names = Vec::new();
        let mut groups = BTreeMap::new();
        let mut colors = BTreeMap::new();
        for option in options {
            let Some(option_name) = (match option {
                Yaml::Hash(_) => scalar_text(&option["name"]),
                other => scalar_text(other),
            }) else {
                continue;
            };
            if let Yaml::Hash(hash) = option {
                unknown_keys(
                    hash,
                    OPTION_KEYS,
                    &format!("{name}'s option {option_name}"),
                    diagnostics,
                );
            }
            if let Some(color) = option["color"].as_str().and_then(OptionColor::parse) {
                colors.insert(option_name.clone(), color);
            }
            if kind == PropertyType::Status {
                let group = match &option["group"] {
                    Yaml::BadValue | Yaml::Null => StatusGroup::Todo,
                    value => value.as_str().and_then(StatusGroup::parse).unwrap_or_else(|| {
                        diagnostics.push(problem(
                            DiagnosticKind::Property,
                            format!(
                                "{name}'s option {option_name} has the group {}, so it is in todo. Groups are todo, doing and done.",
                                scalar_text(value).unwrap_or_default()
                            ),
                        ));
                        return StatusGroup::Todo;
                    }),
                };
                groups.insert(option_name.clone(), group);
            }
            names.push(option_name);
        }
        let status = (kind == PropertyType::Status).then_some(&groups);
        property.option_colors = Some(option_colors(&names, &colors, status));
        property.options = Some(names);
        if !colors.is_empty() {
            property.colors = Some(colors);
        }
        if kind == PropertyType::Status {
            property.groups = Some(groups);
        }
    }
    let is_date = matches!(
        kind,
        PropertyType::Date | PropertyType::Created | PropertyType::Edited
    );
    match &item["format"] {
        Yaml::BadValue | Yaml::Null => {}
        value if is_date => {
            property.date_format = match value.as_str() {
                Some("full") => Some(DateFormat::Full),
                Some("short") => Some(DateFormat::Short),
                Some("relative") => Some(DateFormat::Relative),
                Some("iso") => Some(DateFormat::Iso),
                _ => {
                    diagnostics.push(problem(
                        DiagnosticKind::Property,
                        format!(
                            "{name} has the format {}, so it shows in the default one. Date formats are full, short, relative and iso.",
                            scalar_text(value).unwrap_or_default()
                        ),
                    ));
                    None
                }
            };
        }
        value => {
            property.format = match value.as_str() {
                Some("number") => Some(NumberFormat::Number),
                Some("percent") => Some(NumberFormat::Percent),
                Some("currency") => Some(NumberFormat::Currency),
                _ => {
                    diagnostics.push(problem(
                        DiagnosticKind::Property,
                        format!(
                            "{name} has the format {}, so it shows as a plain number. Formats are number, percent and currency.",
                            scalar_text(value).unwrap_or_default()
                        ),
                    ));
                    None
                }
            };
        }
    }
    // String-typed keys read a scalar's text, so a database another tool wrote plain as `database: 2026` resolves
    let text = |key: &str| scalar_text(&item[key]);
    property.currency = text("currency");
    property.database = text("database");
    property.reverse = text("reverse");
    property.match_date = text("match_date");
    property.relation = text("relation");
    property.property = text("property");
    property.function = text("function");
    property.formula = text("formula");
    return Some(property);
}

/// A view in database.yaml's form, or a ```kioku-view block's, from its YAML as JSON. What doesn't fit is
/// left out; `filter_input::view` says what.
pub fn read_view(item: &Value, fallback: &str) -> DatabaseView {
    let mut view = DatabaseView::all();
    view.name = item
        .get("name")
        .and_then(Value::as_str)
        .filter(|name| !name.trim().is_empty())
        .unwrap_or(fallback)
        .to_string();
    view.kind = item
        .get("type")
        .and_then(Value::as_str)
        .and_then(ViewType::parse);
    // `filter:` is a list, and a lone `any:` or `all:` group counts as a list of one
    let filters: Vec<&Value> = match item.get("filter") {
        Some(Value::Array(items)) => items.iter().collect(),
        Some(Value::Null) | None => Vec::new(),
        Some(other) => vec![other],
    };
    let mut groups = Vec::new();
    for node in filters.into_iter().filter_map(read_filter) {
        match node {
            ViewFilterNode::Condition(filter) => view.filters.push(filter),
            ViewFilterNode::Group(group) => groups.push(group),
        }
    }
    if !groups.is_empty() {
        view.groups = Some(groups);
    }
    if let Some(Value::Array(sorts)) = item.get("sort") {
        view.sorts = sorts
            .iter()
            .filter_map(|sort| {
                let property = sort.get("property")?.as_str()?.to_string();
                let descending = sort.get("order").and_then(Value::as_str) == Some("descending")
                    || sort.get("descending") == Some(&Value::Bool(true));
                return Some(ViewSort {
                    property,
                    descending,
                });
            })
            .collect();
    }
    // `group_by: Status` is short for `group_by: { property: Status }`, and `group_by: none` groups by nothing
    let group_by = match item.get("group_by") {
        Some(Value::String(property)) => Some(ViewGroupBy {
            property: property.clone(),
            hide_empty: false,
            hidden: None,
            sort: None,
            colors: None,
            show_no_value: None,
        }),
        Some(Value::Object(group)) => group.get("property").and_then(Value::as_str).map(|p| {
            let hidden = match group.get("hidden") {
                Some(Value::Array(values)) => Some(values.clone()),
                _ => None,
            };
            return ViewGroupBy {
                property: p.to_string(),
                hide_empty: group.get("hide_empty") == Some(&Value::Bool(true)),
                hidden,
                sort: group
                    .get("sort")
                    .and_then(Value::as_str)
                    .and_then(GroupSort::parse)
                    .filter(|sort| *sort != GroupSort::Manual),
                colors: group.get("colors").and_then(Value::as_bool),
                show_no_value: group.get("show_no_value").and_then(Value::as_bool),
            };
        }),
        _ => None,
    };
    view.group_by = group_by.filter(|g| g.property != "none");
    if let Some(Value::Array(titles)) = item.get("order") {
        view.order = Some(
            titles
                .iter()
                .map(|t| t.as_str().map_or_else(|| t.to_string(), str::to_string))
                .collect(),
        );
    }
    let names = |key: &str| -> Option<Vec<String>> {
        let Some(Value::Array(names)) = item.get(key) else {
            return None;
        };
        return Some(
            names
                .iter()
                .map(|c| c.as_str().map_or_else(|| c.to_string(), str::to_string))
                .collect(),
        );
    };
    view.columns = names("columns");
    view.wrap = names("wrap");
    view.open = item
        .get("open")
        .and_then(Value::as_str)
        .and_then(OpenPagesIn::parse);
    // Widths that aren't whole numbers of px are left out, and `filter_input::view` says so
    if let Some(Value::Object(widths)) = item.get("widths") {
        let widths: BTreeMap<String, u32> = widths
            .iter()
            .filter_map(|(name, width)| {
                let width = u32::try_from(width.as_u64()?).ok()?;
                return Some((name.clone(), width));
            })
            .collect();
        view.widths = Some(widths).filter(|w| !w.is_empty());
    }
    if let Some(Value::Object(calculate)) = item.get("calculate") {
        let calculate: BTreeMap<String, String> = calculate
            .iter()
            .filter_map(|(name, function)| Some((name.clone(), function.as_str()?.to_string())))
            .collect();
        view.calculate = Some(calculate).filter(|c| !c.is_empty());
    }
    view.preview = item
        .get("preview")
        .and_then(Value::as_str)
        .map(str::to_string);
    view.card_size = item
        .get("card_size")
        .and_then(Value::as_str)
        .and_then(CardSize::parse);
    return view;
}

fn read_filter(value: &Value) -> Option<ViewFilterNode> {
    let item = value.as_object()?;
    if let Some(Value::Array(items)) = item.get("any") {
        let any = items.iter().filter_map(read_filter).collect();
        return Some(ViewFilterNode::Group(FilterGroup::Any { any }));
    }
    if let Some(Value::Array(items)) = item.get("all") {
        let all = items.iter().filter_map(read_filter).collect();
        return Some(ViewFilterNode::Group(FilterGroup::All { all }));
    }
    let property = item.get("property")?.as_str()?.to_string();
    let (key, op) = filter_input::OPERATORS
        .iter()
        .find(|(name, _)| item.contains_key(*name))
        .and_then(|(name, op)| Some((*name, filter_input::operator(op)?)))?;
    let mut value = item[key].clone();
    let op = match op {
        // `is_empty: false` reads as "is not empty"
        FilterOp::IsEmpty if value == Value::Bool(false) => FilterOp::IsNotEmpty,
        other => other,
    };
    if matches!(op, FilterOp::IsEmpty | FilterOp::IsNotEmpty) {
        value = Value::Null;
    }
    return Some(ViewFilterNode::Condition(ViewFilter {
        property,
        op,
        value,
    }));
}

fn read_templates(doc: &Yaml, out: &mut Definition) {
    let section = &doc["templates"];
    let name = |value: &Yaml| {
        return scalar_text(value)
            .map(|name| name.trim().to_string())
            .filter(|name| !name.is_empty());
    };
    out.default_template = name(&section["default"]).or_else(|| name(&doc["default_template"]));
    match section {
        Yaml::Hash(hash) => unknown_keys(hash, TEMPLATE_KEYS, "templates:", &mut out.diagnostics),
        Yaml::BadValue | Yaml::Null => return,
        _ => {
            out.diagnostics.push(problem(
                DiagnosticKind::Template,
                "`templates:` holds `default:` and `repeat:`, so it is left out".to_string(),
            ));
            return;
        }
    }
    let Yaml::Array(list) = &section["repeat"] else {
        return;
    };
    for item in list {
        match read_repeat(item) {
            Ok(repeat) => out.repeats.push(repeat),
            Err(message) => out
                .diagnostics
                .push(problem(DiagnosticKind::Template, message)),
        }
        if let Yaml::Hash(hash) = item {
            let template = item["template"].as_str().unwrap_or("a repeat");
            unknown_keys(
                hash,
                REPEAT_KEYS,
                &format!("the repeat of {template}"),
                &mut out.diagnostics,
            );
        }
    }
}

fn read_repeat(item: &Yaml) -> Result<Repeat, String> {
    let Some(template) = scalar_text(&item["template"]) else {
        return Err("A repeat names its template with `template:`, so it is left out".to_string());
    };
    let every = match item["every"].as_str() {
        Some("day") => Period::Day,
        Some("week") => Period::Week,
        Some("month") => Period::Month,
        Some("quarter") => Period::Quarter,
        Some("year") => Period::Year,
        _ => {
            return Err(format!(
                "The repeat of {template} needs `every:` day, week, month, quarter or year, so it is left out"
            ))
        }
    };
    let mut repeat = Repeat {
        template,
        every,
        weekdays: None,
        day: None,
        at: None,
        title: None,
    };
    let on = &item["on"];
    if every == Period::Week {
        let days: Vec<&Yaml> = match on {
            Yaml::Array(days) => days.iter().collect(),
            other => vec![other],
        };
        let mut weekdays: Vec<Weekday> = days
            .iter()
            .filter_map(|d| d.as_str())
            .filter_map(|d| {
                let d = d.trim().to_lowercase();
                return WEEKDAYS
                    .iter()
                    .find(|(name, _)| *name == d)
                    .map(|(_, w)| *w);
            })
            .collect();
        weekdays.sort();
        weekdays.dedup();
        if !weekdays.is_empty() {
            repeat.weekdays = Some(weekdays);
        }
    }
    if every == Period::Month {
        if let Some(day) = on.as_i64().filter(|d| (1..=31).contains(d)) {
            repeat.day = Some(day as u32);
        }
    }
    if let Some(at) = item["at"].as_str().map(str::trim) {
        let parts = at.split_once(':');
        let is_time = parts.is_some_and(|(h, m)| {
            return (1..=2).contains(&h.len())
                && m.len() == 2
                && h.chars().chain(m.chars()).all(|c| c.is_ascii_digit());
        });
        if is_time {
            repeat.at = Some(format!("{at:0>5}"));
        }
    }
    repeat.title = item["title"]
        .as_str()
        .filter(|t| !t.trim().is_empty())
        .map(str::to_string);
    return Ok(repeat);
}

fn scalar_text(value: &Yaml) -> Option<String> {
    return match value {
        Yaml::String(s) | Yaml::Real(s) => Some(s.clone()),
        Yaml::Integer(i) => Some(i.to_string()),
        Yaml::Boolean(b) => Some(b.to_string()),
        _ => None,
    };
}

/// `name`, or `name 2`, `name 3` and so on when another view already has it
pub(crate) fn unique_name(views: &[DatabaseView], name: &str) -> String {
    let taken = |candidate: &str| views.iter().any(|v| v.name == candidate);
    if !taken(name) {
        return name.to_string();
    }
    return (2..)
        .map(|n| format!("{name} {n}"))
        .find(|candidate| !taken(candidate))
        .unwrap_or_default();
}

// MARK: - In the workspace

/// The database at `folder` as the window shows it, with reverse sides and views checked against `schemas`, the
/// workspace's databases as `definition` reads with them
pub fn database(folder: &str, definition: &Definition, schemas: &Schemas) -> Database {
    let schema = schemas.get(folder).cloned().unwrap_or_default();
    let mut diagnostics = definition.diagnostics.clone();
    diagnostics.extend(check_views(folder, definition, &schema));
    let properties = definition
        .properties
        .iter()
        .map(|property| {
            let mut property = property.clone();
            if property.kind == PropertyType::Relation {
                property.database_folder = property
                    .database
                    .as_deref()
                    .and_then(|name| schemas.find_folder(name));
            }
            return property;
        })
        .collect();
    return Database {
        folder: folder.to_string(),
        properties,
        reverse: reverse_sides(&schema, schemas),
        views: definition.views.clone(),
        title: schema.title.clone(),
        default_template: definition.default_template.clone(),
        repeats: definition.repeats.clone(),
        icon: definition.icon.clone(),
        cover: definition.cover.clone(),
        cover_position: definition.cover_position,
        version: definition.version,
        is_read_only: definition.is_read_only,
        diagnostics,
    };
}

/// A diagnostic for each saved view that doesn't fit the database, the same check `kioku mcp` refuses with
fn check_views(folder: &str, definition: &Definition, schema: &Schema) -> Vec<Diagnostic> {
    return definition
        .written_views
        .iter()
        .filter_map(|(name, written)| {
            let message = filter_input::view(schema, folder, written).err()?;
            return Some(Diagnostic {
                kind: DiagnosticKind::View,
                view: Some(name.clone()),
                message,
            });
        })
        .collect();
}

fn reverse_sides(schema: &Schema, schemas: &Schemas) -> Vec<DatabaseProperty> {
    use crate::modules::database::schema::Kind;
    return schema
        .properties
        .iter()
        .filter_map(|p| {
            let Kind::Reverse { database, relation } = &p.kind else {
                return None;
            };
            let mut side = DatabaseProperty::new(p.name.clone(), PropertyType::Relation);
            side.database = Some(database.clone());
            side.database_folder = Some(database.clone());
            side.is_reverse = Some(true);
            // Date matches are worked out, so their reverse side can't be edited either
            side.match_date = schemas
                .get(database)
                .and_then(|s| s.property(relation))
                .and_then(|p| match &p.kind {
                    Kind::Relation { match_date, .. } => match_date.clone(),
                    _ => None,
                });
            return Some(side);
        })
        .collect();
}

// MARK: - Checking a write

/// What a write of `text` as `folder`'s database.yaml would add that the file as it is (`current`) doesn't have:
/// the problems its reader would find, so a write that leaves a hand-written problem where it was adds none, and
/// a new view with the same mistake does. `Err` when the reader can't take the text at all; a newer format is
/// `kioku_format::versions::check_write`'s to refuse.
pub fn check(
    root: &std::path::Path,
    folder: &str,
    current: Option<&str>,
    text: &str,
) -> Result<Vec<Diagnostic>, String> {
    let path = format!("{folder}/{DATABASE_FILE}");
    let read = |text: &str| -> Result<Database, String> {
        let texts = std::collections::HashMap::from([(folder.to_string(), text.to_string())]);
        let schemas = Schemas::load_with(root, &texts)?;
        let definition = schemas
            .definition(folder)
            .ok_or_else(|| format!("{folder} isn't a database"))?;
        return Ok(database(folder, &definition, &schemas));
    };
    let next = read(text)?;
    if let Some(syntax) = next
        .diagnostics
        .iter()
        .find(|d| d.kind == DiagnosticKind::Syntax)
    {
        return Err(format!("{path}: {}", syntax.message));
    }
    let before = match current {
        Some(current) => read(current)?.diagnostics,
        None => Vec::new(),
    };
    return Ok(next
        .diagnostics
        .into_iter()
        .filter(|d| d.kind.is_problem() && !before.contains(d))
        .collect());
}

/// A diagnostic as a refusal of a write, naming the file and the view it is in
pub fn refusal(path: &str, diagnostic: &Diagnostic) -> String {
    return match &diagnostic.view {
        Some(view) => format!(
            "In {path}, view \u{201c}{view}\u{201d}: {}",
            diagnostic.message
        ),
        None => format!("In {path}: {}", diagnostic.message),
    };
}

/// Checks a ```kioku-view block's YAML: its database, its saved view and the properties its filter, sort,
/// group_by and columns name. `kioku mcp` refuses a block that doesn't fit with this message.
pub fn check_block(schemas: &Schemas, block: &str) -> Result<(), String> {
    let spec = yaml::to_json(block).ok().filter(Value::is_object);
    let Some(spec) = spec else {
        return Err(
            "A ```kioku-view block holds YAML such as `database: Media` and `view: Upcoming`"
                .to_string(),
        );
    };
    let Some(tabs) = spec.get("tabs") else {
        return check_view_spec(schemas, &spec);
    };
    // A block with tabs: each tab is a view of its own, with the block's database unless it names one
    let Some(tabs) = tabs.as_array().filter(|t| !t.is_empty()) else {
        return Err("A ```kioku-view block's `tabs:` is a list of views, each with the keys of a block of one view and a `name:`".to_string());
    };
    for (n, tab) in tabs.iter().enumerate() {
        let Some(tab) = tab.as_object() else {
            return Err(format!(
                "Tab {} of a ```kioku-view block is a mapping of a view's keys",
                n + 1
            ));
        };
        let mut view = tab.clone();
        if let Some(name) = view.remove("name") {
            if !name.is_string() {
                return Err(format!(
                    "Tab {} of a ```kioku-view block has a `name:` that isn't text",
                    n + 1
                ));
            }
        }
        if !view.contains_key("database") {
            if let Some(database) = spec.get("database") {
                view.insert("database".to_string(), database.clone());
            }
        }
        check_view_spec(schemas, &Value::Object(view))?;
    }
    return Ok(());
}

/// Checks one view of a ```kioku-view block: a block of one view, or a tab
fn check_view_spec(schemas: &Schemas, spec: &Value) -> Result<(), String> {
    let Some(database) = spec.get("database").and_then(Value::as_str) else {
        return Err("A ```kioku-view block needs `database:`, the database's folder. list_pages lists databases.".to_string());
    };
    let Some(folder) = schemas.find_folder(database) else {
        return Err(format!(
            "A ```kioku-view block names {database:?}, which is no database, or the name of more than one. list_pages lists them by folder."
        ));
    };
    if let Some(view) = spec.get("view").and_then(Value::as_str) {
        let names: Vec<String> = schemas
            .definition(&folder)
            .map(|d| {
                d.written_views
                    .iter()
                    .map(|(name, _)| name.clone())
                    .collect()
            })
            .unwrap_or_default();
        if !names.iter().any(|n| n == view) {
            let known = if names.is_empty() {
                "It has no saved views; leave out `view:` to show all rows.".to_string()
            } else {
                format!("Its views are {}.", names.join(", "))
            };
            return Err(format!("{folder} has no view {view:?}. {known}"));
        }
    }
    // Rows shown before "Load more", Notion's load limit
    match spec.get("limit") {
        None | Some(Value::Null) => {}
        Some(limit) if limit.as_u64().is_some_and(|n| n > 0) => {}
        Some(other) => {
            return Err(format!(
                "`limit` is how many rows the block shows before Load more, such as 10, not {other}"
            ))
        }
    }
    let schema = schemas.get(&folder).cloned().unwrap_or_default();
    let mut view: Map<String, Value> = spec.as_object().cloned().unwrap_or_default();
    view.remove("database");
    view.remove("view");
    view.remove("limit");
    return filter_input::view(&schema, &folder, &Value::Object(view))
        .map_err(|e| format!("In the ```kioku-view block for {folder}: {e}"));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
    use crate::modules::database::commands::read_database;
    use crate::modules::pages::apply::{self, Author, Op};
    use crate::modules::testing::{self, agent_write, Edit};

    /// The corpus file `name` as the `Films` database of a workspace that also has `People`
    fn corpus(name: &str) -> Database {
        let text = match name {
            "good" => include_str!("corpus/good.yaml"),
            "unknown-keys" => include_str!("corpus/unknown-keys.yaml"),
            "bad-filter" => include_str!("corpus/bad-filter.yaml"),
            "bad-view-type" => include_str!("corpus/bad-view-type.yaml"),
            "missing-tag" => include_str!("corpus/missing-tag.yaml"),
            "newer-tag" => include_str!("corpus/newer-tag.yaml"),

            "bad-layouts" => include_str!("corpus/bad-layouts.yaml"),
            _ => unreachable!(),
        };
        let dir = tempfile::tempdir().unwrap();
        for (path, text) in [
            ("Films/database.yaml", text),
            ("People/database.yaml", "properties: []\n"),
        ] {
            let file = dir.path().join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
        }
        let root = dir.path().to_string_lossy().to_string();
        return read_database(root, "Films".into()).unwrap();
    }

    fn messages(database: &Database, kind: DiagnosticKind) -> Vec<(Option<&str>, &str)> {
        return database
            .diagnostics
            .iter()
            .filter(|d| d.kind == kind)
            .map(|d| (d.view.as_deref(), d.message.as_str()))
            .collect();
    }

    #[test]
    fn a_good_file_reads_whole_and_finds_nothing() {
        let films = corpus("good");
        assert_eq!(films.diagnostics, []);
        assert_eq!((films.version, films.is_read_only), (1, false));
        assert_eq!(films.icon.as_deref(), Some("🎬"));
        let status = &films.properties[0];
        assert_eq!(status.kind, PropertyType::Status);
        assert_eq!(
            status.groups.as_ref().unwrap()["Watching"],
            StatusGroup::Doing
        );
        assert_eq!(
            status.colors.as_ref().unwrap()["Watching"],
            OptionColor::Blue
        );
        let watching = &films.views[0];
        assert_eq!(watching.kind, Some(ViewType::Gallery));
        assert_eq!(watching.filters[0].op, FilterOp::InGroup);
        let Some(FilterGroup::Any { any }) = watching.groups.as_ref().map(|g| &g[0]) else {
            panic!("{:?}", watching.groups);
        };
        assert!(matches!(&any[0], ViewFilterNode::Condition(f) if f.op == FilterOp::OnOrAfter));
        assert!(watching.sorts[0].descending);
        let group_by = ViewGroupBy {
            property: "Tags".into(),
            hide_empty: true,
            hidden: None,
            sort: None,
            colors: None,
            show_no_value: None,
        };
        assert_eq!(watching.group_by, Some(group_by));
        let released = films
            .properties
            .iter()
            .find(|p| p.name == "Released")
            .unwrap();
        assert_eq!(released.date_format, Some(DateFormat::Relative));
        assert_eq!(released.format, None);
        let undated = &films.views[1];
        assert_eq!(undated.filters[0].op, FilterOp::IsEmpty);
        assert_eq!(undated.group_by, None);
        let board = &films.views[2];
        assert_eq!(board.kind, Some(ViewType::Board));
        let hidden = board.group_by.as_ref().and_then(|g| g.hidden.clone());
        assert_eq!(
            hidden,
            Some(vec![Value::String("Done".into()), Value::Null])
        );
        assert_eq!(board.columns, Some(vec!["Rating".to_string()]));
        assert_eq!(board.order, Some(vec!["Arrival".into(), "Heat".into()]));
        assert_eq!(films.default_template.as_deref(), Some("Film"));
        let repeat = &films.repeats[0];
        assert_eq!(
            repeat.weekdays,
            Some(vec![Weekday::Monday, Weekday::Friday])
        );
        assert_eq!(repeat.at.as_deref(), Some("08:30"));
        assert_eq!(films.reverse, []);
    }

    #[test]
    fn unknown_keys_are_listed_and_kept_out_of_the_way() {
        let films = corpus("unknown-keys");
        assert_eq!(
            messages(&films, DiagnosticKind::UnknownKey),
            [
                (None, "Kioku doesn't read the key `description` in database.yaml; it stays as written"),
                (None, "Kioku doesn't read the key `width` in Status; it stays as written"),
                (None, "Kioku doesn't read the key `colour` in Status's option Done; it stays as written"),
                (
                    Some("All films"),
                    "Kioku doesn't read the key `layout` in the view “All films”; it stays as written"
                ),
            ]
        );
        assert!(films.diagnostics.iter().all(|d| !d.kind.is_problem()));
        assert_eq!(films.properties[0].options, Some(vec!["Done".to_string()]));
    }

    #[test]
    fn a_bad_filter_names_its_view_and_the_view_shows_without_it() {
        let films = corpus("bad-filter");
        let views = messages(&films, DiagnosticKind::View);
        assert_eq!(views.len(), 3, "{views:?}");
        assert_eq!(views[0].0, Some("Typo"));
        assert!(
            views[0].1.contains("Films has no property \"Stauts\""),
            "{}",
            views[0].1
        );
        assert_eq!(views[1].0, Some("Unknown operator"));
        assert!(
            views[1].1.contains("Unknown operator \"equals\""),
            "{}",
            views[1].1
        );
        assert_eq!(views[2].0, Some("Bad period"));
        assert!(views[2].1.contains("next_year"), "{}", views[2].1);
        // A condition without an operator Kioku knows is left out; one naming an unknown property is kept, so
        // saving the view from the app keeps it, and the index skips it
        let names: Vec<&str> = films.views.iter().map(|v| v.name.as_str()).collect();
        assert_eq!(names, ["Typo", "Unknown operator", "Bad period", "Fine"]);
        assert_eq!(films.views[0].filters[0].property, "Stauts");
        assert!(films.views[1].filters.is_empty());
        assert_eq!(films.views[3].filters[0].op, FilterOp::IsNot);
    }

    #[test]
    fn a_view_reads_its_column_widths_and_leaves_out_what_isnt_px() {
        let view = read_view(
            &serde_json::json!({ "name": "All", "widths": { "Name": 280, "Status": 120.5, "Date": "wide" } }),
            "All",
        );
        assert_eq!(
            view.widths,
            Some(BTreeMap::from([("Name".to_string(), 280)]))
        );
    }

    #[test]
    fn a_bad_view_type_and_property_type_read_as_the_nearest_thing() {
        let films = corpus("bad-view-type");
        assert_eq!(films.properties[0].kind, PropertyType::Text);
        assert_eq!(films.views[0].kind, None);
        let found: Vec<DiagnosticKind> = films.diagnostics.iter().map(|d| d.kind).collect();
        assert_eq!(found, [DiagnosticKind::Property, DiagnosticKind::View]);
        assert!(films.diagnostics[0].message.contains("type board"));
        // The first thing the view check finds
        let view = &films.diagnostics[1].message;
        assert!(view.contains("\"kanban\" isn't a view type"), "{view}");
    }

    #[test]
    fn a_board_reads_its_hidden_groups_and_order_or_says_why_not() {
        let films = corpus("bad-layouts");
        let views = messages(&films, DiagnosticKind::View);
        let named: Vec<Option<&str>> = views.iter().map(|(view, _)| *view).collect();
        assert_eq!(named, [Some("Shuffled"), Some("Hand order")], "{views:?}");
        assert!(views[0].1.contains("`hidden`"), "{}", views[0].1);
        assert!(views[1].1.contains("`order`"), "{}", views[1].1);
        // What doesn't read is left out, and the view shows with the rest
        assert_eq!(films.views[0].group_by.as_ref().unwrap().hidden, None);
        assert_eq!(films.views[1].order, None);
        assert_eq!(films.views[2].kind, Some(ViewType::Board));
    }

    #[test]
    fn a_missing_tag_is_the_current_version_and_a_newer_one_is_read_only() {
        let missing = corpus("missing-tag");
        assert_eq!((missing.version, missing.is_read_only), (1, false));
        assert_eq!(missing.diagnostics, []);
        assert_eq!(missing.default_template.as_deref(), Some("Daily"));

        let newer = corpus("newer-tag");
        assert_eq!((newer.version, newer.is_read_only), (2, true));
        // Still read as well as this build can
        assert_eq!(newer.properties[0].kind, PropertyType::Date);
        assert_eq!(
            messages(&newer, DiagnosticKind::Format),
            [(None, "This database is in a newer format, database@2, than this version of Kioku reads, so it can't be changed here. Update Kioku to change it.")]
        );
    }

    #[test]
    fn writes_keep_the_file_readable_and_agents_add_no_problem() {
        let (dir, root) = testing::workspace();
        let path = "Goals/database.yaml";
        let bad_view = "properties:\n  - name: Pillar\n    type: relation\n    database: Pillars\n    reverse: Goals\nviews:\n  - name: Soon\n    filter:\n      - property: Due\n        before: today\n";
        let as_agent = |text: &str| {
            let base = crate::modules::history::agent_edits::disk_blob(dir.path(), path).unwrap();
            let edit = Edit::Text {
                base,
                text: text.to_string(),
            };
            return agent_write(dir.path(), &testing::agent("s"), path, edit, "Views", None);
        };

        // The reason the view shows in the app is the one an agent is refused with
        let refused = as_agent(bad_view).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        let shown = &check(dir.path(), "Goals", None, bad_view).unwrap()[0];
        assert_eq!(refused.message, refusal(path, shown));
        assert!(
            refused
                .message
                .starts_with("In Goals/database.yaml, view “Soon”: Goals has no property \"Due\""),
            "{}",
            refused.message
        );

        // The person's write shows the view's problem in its place instead
        testing::write_text(root.clone(), path.into(), bad_view.into()).unwrap();
        // An agent may leave a problem where it was, but not make the same mistake in another view
        as_agent(&format!("icon: 📚\n{bad_view}")).unwrap();
        let again = format!("{bad_view}  - name: Later\n    filter:\n      - property: Due\n        before: today\n");
        let refused = as_agent(&again).unwrap_err().message;
        assert!(refused.contains("view “Later”"), "{refused}");

        // Nobody writes YAML that doesn't read, a newer format, or into one
        let write =
            |path: &str, text: &str| testing::write_text(root.clone(), path.into(), text.into());
        let broken = write(path, "views: [\n").unwrap_err();
        assert!(
            broken.message.contains("doesn't read as YAML"),
            "{}",
            broken.message
        );
        let newer = write(path, "$kioku: database@9\n").unwrap_err();
        assert!(newer.message.contains("database@9"), "{}", newer.message);
        std::fs::write(
            dir.path().join(path),
            "$kioku: database@2\nproperties: []\n",
        )
        .unwrap();
        crate::modules::files::trust::trust_current(dir.path(), &[path.into()]).unwrap();
        assert_eq!(
            write(path, "properties: []\n").unwrap_err().message,
            "Goals/database.yaml is in a newer format, database@2, than this version of Kioku reads, so it can't be changed here. Update Kioku to change it."
        );
        let settings = write("kioku.yaml", "$kioku: workspace@2\n").unwrap_err();
        assert!(
            settings.message.contains("workspace@2"),
            "{}",
            settings.message
        );
        write("kioku.yaml", "$kioku: workspace@1\nfavorites: [Goals]\n").unwrap();
    }

    #[test]
    fn a_rename_keeps_a_change_made_outside_kioku_in_the_database_file() {
        let (dir, root) = testing::workspace();
        let rename = || {
            let op = Op::RenameProperty {
                database: "Goals".into(),
                from: "Pillar".into(),
                to: "Area".into(),
            };
            return apply::apply_one(dir.path(), &Author::You, op);
        };
        // Changed outside Kioku, which the rename keeps, credited
        let changed =
            "properties:\n  - name: Pillar # the area\n    type: relation\n    database: Pillars\n";
        std::fs::write(dir.path().join("Goals/database.yaml"), changed).unwrap();
        rename().unwrap();
        assert_eq!(
            testing::read(&dir, "Goals/database.yaml"),
            changed.replace("Pillar #", "Area #")
        );
        assert!(testing::read(&dir, "Goals/Squat.md").contains("Area: \"[[Health]]\""));
        assert_eq!(
            testing::credits_of(&root, "Goals/database.yaml"),
            testing::outside_only()
        );
    }

    /// `corpus/rename-after.yaml` is `corpus/rename-before.yaml` with Director renamed to Directed by: the property,
    /// the rollup reading through it, the formula and the views. An agent's rename must add no problem to the file,
    /// or it would be refused.
    #[test]
    fn a_property_rename_changes_the_lines_naming_it_and_adds_no_problem() {
        let before = include_str!("corpus/rename-before.yaml");
        let after = include_str!("corpus/rename-after.yaml");
        let (dir, root) = testing::workspace();
        for (path, text) in [
            ("People/database.yaml", "properties: []\n"),
            ("People/Denis Villeneuve.md", "Denis Villeneuve\n"),
            ("Films/database.yaml", before),
            (
                "Films/Arrival.md",
                "---\nDirector: \"[[Denis Villeneuve]]\"\nRating: 5\n---\n",
            ),
        ] {
            testing::write_text(root.clone(), path.into(), text.into()).unwrap();
        }
        let films = read_database(root.clone(), "Films".into()).unwrap();
        assert_eq!(films.diagnostics, []);
        assert_eq!(check(dir.path(), "Films", Some(before), after), Ok(vec![]));

        let op = Op::RenameProperty {
            database: "Films".into(),
            from: "Director".into(),
            to: "Directed by".into(),
        };
        let author = Author::Agent {
            agent: testing::agent("rename"),
            reason: "Says who directed a film".into(),
            summary: None,
        };
        apply::apply_one(dir.path(), &author, op).unwrap();
        assert_eq!(testing::read(&dir, "Films/database.yaml"), after);
        assert!(testing::read(&dir, "Films/Arrival.md")
            .contains("Directed by: \"[[Denis Villeneuve]]\""));
        let films = read_database(root, "Films".into()).unwrap();
        assert_eq!(films.diagnostics, []);
        assert_eq!(
            films.properties[0].database_folder.as_deref(),
            Some("People")
        );
    }

    #[test]
    fn options_without_a_color_take_different_ones_from_their_names_and_status_options_their_groups(
    ) {
        let names = |list: &[&str]| list.iter().map(|n| n.to_string()).collect::<Vec<_>>();
        let options = names(&["Writing", "Money", "Home", "Fitness"]);
        let written = BTreeMap::from([("Home".to_string(), OptionColor::Red)]);

        let colors = option_colors(&options, &written, None);

        assert_eq!(colors["Home"], OptionColor::Red);
        let mut shown: Vec<OptionColor> = colors.values().copied().collect();
        shown.dedup();
        assert_eq!(shown.len(), 4);
        assert!(!shown.contains(&OptionColor::Default));
        // The same name picks the same color wherever it is, whatever its case
        assert_eq!(picked_color(" writing "), picked_color("Writing"));
        let groups = BTreeMap::from([("Doing".to_string(), StatusGroup::Doing)]);
        let status = option_colors(&names(&["Doing"]), &BTreeMap::new(), Some(&groups));
        assert_eq!(status["Doing"], OptionColor::Blue);
    }

    #[test]
    fn plain_types_read_kioku_yamls_properties_of_the_types_a_page_can_have() {
        let types = plain_types(
            "properties:\n  Due: date\n  Mood: { type: select, options: [Good, { name: Bad, color: red }] }\n  Owner: relation\n  Odd: 3\n",
        );

        let read: Vec<(&str, PropertyType)> =
            types.iter().map(|p| (p.name.as_str(), p.kind)).collect();
        assert_eq!(
            read,
            [("Due", PropertyType::Date), ("Mood", PropertyType::Select)]
        );
        assert_eq!(
            types[1].option_colors.as_ref().unwrap()["Bad"],
            OptionColor::Red
        );
        assert!(plain_types("properties: [unclosed").is_empty());
    }

    #[test]
    fn names_another_tool_wrote_plain_as_numbers_read_as_their_text() {
        let read = parse(
            "properties:\n  - name: Year\n    type: relation\n    database: 2026\ntemplates:\n  default: 2026\n  repeat:\n    - template: 2026\n      every: year\n",
        );
        assert_eq!(read.properties[0].database.as_deref(), Some("2026"));
        assert_eq!(read.default_template.as_deref(), Some("2026"));
        assert_eq!(read.repeats[0].template, "2026");
    }
}
