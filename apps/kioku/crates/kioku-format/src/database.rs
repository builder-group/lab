//! `database.yaml`, by the format spec's section 7: the words its keys take, its keys, how an option's color shows,
//! and how a writer writes new entries. Every reader, writer and checker of the file asks these, so an app's editor,
//! an importer and an agent's tool name a type, a color or a period alike and write new lines in one style.
//!
//! - The words: [`PropertyType`], [`OptionColor`], [`StatusGroup`], [`NumberFormat`], [`DateFormat`], [`Period`],
//!   [`Weekday`], [`CardSize`], [`OpenPagesIn`] and [`GroupSort`], each read with `parse` and written with `name`.
//! - The keys the file's mappings take, such as [`PROPERTY_KEYS`], so a reader can say which keys it doesn't read.
//! - [`option_colors`]: the color each option shows in.
//! - Writing: [`write`] for a whole new file, and [`write_entry`] and [`write_item`] for a new entry or list item
//!   among lines a person wrote, as Kioku writes them by hand: lists of names as `[A, B]`, options as
//!   `- { name: A, color: red }`, and the rest one item per line.
//!
//! With the `specta` feature, the words are also `serde::Serialize`, `serde::Deserialize` and `specta::Type`, written
//! as their names.
//!
//! ```
//! use kioku_format::database::{self, PropertyType};
//! use kioku_format::yaml::{Hash, Yaml};
//!
//! assert_eq!(PropertyType::parse("multi_select"), Some(PropertyType::MultiSelect));
//! let mut property = Hash::new();
//! property.insert(Yaml::String("name".into()), Yaml::String("Year".into()));
//! property.insert(Yaml::String("type".into()), Yaml::String(PropertyType::Relation.name().into()));
//! property.insert(Yaml::String("database".into()), Yaml::String("2026".into()));
//! let mut file = Hash::new();
//! file.insert(Yaml::String("properties".into()), Yaml::Array(vec![Yaml::Hash(property)]));
//! assert_eq!(
//!     database::write(&file),
//!     "properties:\n  - name: Year\n    type: relation\n    database: \"2026\"\n"
//! );
//! ```

use crate::title::TITLE_KEY;
use crate::views::{ViewType, VIEW_BLOCK};
use crate::yaml::{self, Hash, Yaml};
use std::collections::BTreeMap;

/// Defines a word of the file: an enum whose variants are written as the given names, with `ALL`, `parse` and `name`
macro_rules! words {
    ($(#[$meta:meta])* $name:ident { $($(#[$variant_meta:meta])* $variant:ident = $word:literal,)+ }) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
        #[cfg_attr(
            feature = "specta",
            derive(serde::Serialize, serde::Deserialize, specta::Type)
        )]
        #[cfg_attr(feature = "specta", serde(rename_all = "snake_case"))]
        pub enum $name {
            $($(#[$variant_meta])* $variant,)+
        }

        impl $name {
            /// Every one, in the order the spec lists them
            pub const ALL: &'static [$name] = &[$($name::$variant,)+];

            /// The one `text` names, `None` for another word
            #[must_use]
            pub fn parse(text: &str) -> Option<$name> {
                match text {
                    $($word => Some($name::$variant),)+
                    _ => None,
                }
            }

            /// Its name as the file writes it
            #[must_use]
            pub fn name(self) -> &'static str {
                match self {
                    $($name::$variant => $word,)+
                }
            }
        }
    };
}

words! {
    /// A property's `type:`, section 7.2
    PropertyType {
        /// A string
        Text = "text",
        /// A number, with an optional `format:`
        Number = "number",
        /// One of the property's options
        Select = "select",
        /// A list of the property's options
        MultiSelect = "multi_select",
        /// One of the property's options, each in a group
        Status = "status",
        /// A day, a day and a time, or a range of either
        Date = "date",
        /// `true` or `false`
        Checkbox = "checkbox",
        /// A web address
        Url = "url",
        /// An email address
        Email = "email",
        /// A phone number
        Phone = "phone",
        /// Notion's Files & media: workspace files by path relative to the row's folder, or web addresses
        Files = "files",
        /// When the row was made, worked out by the reader
        Created = "created",
        /// When the row was last changed, worked out by the reader
        Edited = "edited",
        /// Page links to rows of another database, section 7.3
        Relation = "relation",
        /// Values of related rows combined, section 7.4
        Rollup = "rollup",
        /// A formula over the row's values, section 7.4
        Formula = "formula",
    }
}

impl PropertyType {
    /// The types a page outside a database can have, `properties:` of `kioku.yaml` (section 11): those that need no
    /// database, in Notion's order
    pub const PLAIN: [PropertyType; 9] = [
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

    /// Whether its property has `options:`
    #[must_use]
    pub fn has_options(self) -> bool {
        matches!(
            self,
            PropertyType::Select | PropertyType::MultiSelect | PropertyType::Status
        )
    }
}

words! {
    /// An option's `color:`, Notion's option colors; `default` is no color of its own
    #[allow(missing_docs)] // A color's name says what it is
    OptionColor {
        Default = "default",
        Gray = "gray",
        Brown = "brown",
        Orange = "orange",
        Yellow = "yellow",
        Green = "green",
        Blue = "blue",
        Purple = "purple",
        Pink = "pink",
        Red = "red",
    }
}

words! {
    /// A status option's `group:`
    StatusGroup {
        /// Not started
        Todo = "todo",
        /// In progress
        Doing = "doing",
        /// Complete
        Done = "done",
    }
}

impl StatusGroup {
    /// The color an option of the group shows in without a `color:` of its own, as Notion's
    #[must_use]
    pub fn color(self) -> OptionColor {
        match self {
            StatusGroup::Todo => OptionColor::Gray,
            StatusGroup::Doing => OptionColor::Blue,
            StatusGroup::Done => OptionColor::Green,
        }
    }
}

words! {
    /// A number's `format:`
    NumberFormat {
        /// A plain number
        Number = "number",
        /// A share, 0.5 as 50%
        Percent = "percent",
        /// An amount in the property's `currency:`
        Currency = "currency",
    }
}

words! {
    /// A date's `format:`, Notion's Date format: `full` "November 30, 2026", `short` "11/30/2026", `relative` Today or
    /// Yesterday near today, `iso` "2026-11-30". Without one, "Nov 30, 2026".
    DateFormat {
        /// "November 30, 2026"
        Full = "full",
        /// "11/30/2026"
        Short = "short",
        /// Today, Tomorrow or Yesterday on those days, else the day
        Relative = "relative",
        /// "2026-11-30"
        Iso = "iso",
    }
}

words! {
    /// How often a repeating template makes its page, a repeat's `every:`, section 7.7
    Period {
        /// Every day
        Day = "day",
        /// Every week
        Week = "week",
        /// Every month
        Month = "month",
        /// Every quarter
        Quarter = "quarter",
        /// Every year
        Year = "year",
    }
}

words! {
    /// A day of the week, as a weekly repeat's `on:` names it
    #[allow(missing_docs)] // A day's name says what it is
    Weekday {
        Monday = "monday",
        Tuesday = "tuesday",
        Wednesday = "wednesday",
        Thursday = "thursday",
        Friday = "friday",
        Saturday = "saturday",
        Sunday = "sunday",
    }
}

words! {
    /// A gallery's `card_size:`, Notion's Card size
    CardSize {
        /// Small cards
        Small = "small",
        /// Medium cards, also without `card_size:`
        Medium = "medium",
        /// Large cards
        Large = "large",
    }
}

words! {
    /// Where a view opens its rows, `open:`, Notion's "Open pages in"
    OpenPagesIn {
        /// Beside the view, also without `open:`
        SidePeek = "side_peek",
        /// Over the view
        CenterPeek = "center_peek",
        /// As a page of its own
        FullPage = "full_page",
    }
}

words! {
    /// Which way a view's sort goes, its `direction:`
    SortDirection {
        /// Smallest, earliest or A first, also without `direction:`
        Ascending = "ascending",
        /// Largest, latest or Z first
        Descending = "descending",
    }
}

words! {
    /// How a view orders its groups, `group_by:`'s `sort:`: in option order, or by their text
    GroupSort {
        /// In option order, also without `sort:`
        Manual = "manual",
        /// By their text, A to Z
        Ascending = "ascending",
        /// By their text, Z to A
        Descending = "descending",
    }
}

// MARK: - Keys

/// The key of where a cover image is cut, a number from 0, its top, to 1, its bottom, as Notion's Reposition sets
/// it; also a page's own frontmatter key
pub const COVER_POSITION_KEY: &str = "cover_position";

/// The file's top-level keys, in the order a writer puts them
pub const TOP_KEYS: &[&str] = &[
    TITLE_KEY,
    "icon",
    "cover",
    COVER_POSITION_KEY,
    "properties",
    "page",
    "views",
    "templates",
];

/// A property's keys, in the order a writer puts them
pub const PROPERTY_KEYS: &[&str] = &[
    "name", "type", "options", "format", "currency", "database", "reverse", "relation", "property",
    "function", "formula",
];

/// An option's keys, in the order a writer puts them
pub const OPTION_KEYS: &[&str] = &["name", "group", "color"];

/// `page:`'s keys, how a row's page shows the properties, in the order a writer puts them
pub const PAGE_KEYS: &[&str] = &["order", "hide_when_empty", "hide"];

/// The keys every view has; each layout adds its own, `ViewType::keys`
pub const VIEW_KEYS: &[&str] = &[
    "name",
    "type",
    "filter",
    "sort",
    "group_by",
    "sub_group_by",
    "date",
    "end_date",
    "columns",
    "order",
    "open",
    "limit",
    "settings",
];

/// A ` ```kioku.view ` block's keys, in the order a writer puts them: `database`, an inline database's, or `views`, a
/// linked view's own, whose views have [`VIEW_KEYS`] and `database`
pub const VIEW_BLOCK_KEYS: &[&str] = &["database", "show_title", "views"];

/// `templates:`'s keys
pub const TEMPLATE_KEYS: &[&str] = &["default", "repeat"];

/// A repeat's keys, in the order a writer puts them
pub const REPEAT_KEYS: &[&str] = &["template", "every", "on", "at"];

// MARK: - Title

/// A database's title as `title:` of its `database.yaml`, read as `doc`, holds it, a title as a page's is
/// ([`crate::title`]): a number or `true` as written, so `title: 2026` is "2026", and an empty `title:` an empty
/// title. `None` without the key or with a list or mapping there, which a reader names by the database's folder.
///
/// ```
/// use kioku_format::yaml::{Hash, Yaml};
///
/// let mut file = Hash::new();
/// file.insert(Yaml::String("title".into()), Yaml::Integer(2026));
/// assert_eq!(kioku_format::database::title(&Yaml::Hash(file)).as_deref(), Some("2026"));
/// ```
#[must_use]
pub fn title(doc: &Yaml) -> Option<String> {
    match &doc[TITLE_KEY] {
        Yaml::String(title) | Yaml::Real(title) => Some(title.clone()),
        Yaml::Integer(number) => Some(number.to_string()),
        Yaml::Boolean(flag) => Some(flag.to_string()),
        Yaml::Null => Some(String::new()),
        _ => None,
    }
}

// MARK: - Option colors

/// Each option's color as it shows, by the spec's "Options": its `color:`, else a status option's group's, else one
/// picked from its name, the same for every reader. The options without `color:` take different colors while the
/// nine last: one whose pick an option before it has, written or picked, takes the next free one.
#[must_use]
pub fn option_colors(
    options: &[String],
    written: &BTreeMap<String, OptionColor>,
    groups: Option<&BTreeMap<String, StatusGroup>>,
) -> BTreeMap<String, OptionColor> {
    // The colors an option without `color:` takes from its name, never `default`
    let picked = &OptionColor::ALL[1..];
    let mut taken: Vec<OptionColor> = written.values().copied().collect();
    let mut colors = BTreeMap::new();
    for name in options {
        if let Some(color) = written.get(name) {
            colors.insert(name.clone(), *color);
            continue;
        }
        let mut color = picked[picked_index(name, picked.len())];
        for _ in 1..picked.len() {
            if !taken.contains(&color) {
                break;
            }
            let at = picked.iter().position(|c| *c == color).unwrap_or(0);
            color = picked[(at + 1) % picked.len()];
        }
        taken.push(color);
        let group = groups.and_then(|groups| groups.get(name)).copied();
        colors.insert(name.clone(), group.map_or(color, StatusGroup::color));
    }
    colors
}

/// The index picked from an option's name, without case or the spaces around it: FNV-1a over its UTF-16 units, then
/// MurmurHash3's finalizer, since FNV-1a alone spreads short names unevenly over the nine colors
fn picked_index(name: &str, len: usize) -> usize {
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
    // A u32 fits a usize on every target Kioku builds for
    (hash as usize) % len
}

/// Whether `name` is taken by the title's column, so no property is called it: `title` in files and Name to people, in
/// any letter case, as Obsidian reads a property's name
///
/// ```
/// use kioku_format::database::is_title_name;
///
/// assert!(is_title_name("title") && is_title_name("Name"));
/// assert!(!is_title_name("Subtitle"));
/// ```
#[must_use]
pub fn is_title_name(name: &str) -> bool {
    name.eq_ignore_ascii_case(TITLE_KEY) || name.eq_ignore_ascii_case("name")
}

// MARK: - Writing

/// The keys whose lists of names are written `[A, B]` where they are new, as the spec writes them; other lists are
/// written one item per line, so a later change of one item is one line
const FLOW_KEYS: &[&str] = &["options", "on"];

/// A new database's `database.yaml` by section 7.1: its title and one table view, so its only column is the title
///
/// ```
/// assert_eq!(
///     kioku_format::database::new_file("Reading list"),
///     "title: Reading list\nviews:\n  - name: Table\n    type: table\n"
/// );
/// ```
#[must_use]
pub fn new_file(title: &str) -> String {
    new_file_with(title, &[], &[])
}

/// A new `database.yaml` as [`new_file`] writes one, with a `text` property for each of `properties` and its table
/// view's `order:` listing the rows' file names `order`, as a simple table turned into a database keeps its columns and
/// the order of its rows
///
/// ```
/// assert_eq!(
///     kioku_format::database::new_file_with("", &["Crop".into()], &["north".into(), "south".into()]),
///     "title: \"\"\nproperties:\n  - name: Crop\n    type: text\nviews:\n  - name: Table\n    type: table\n    order:\n      - north\n      - south\n"
/// );
/// ```
#[must_use]
pub fn new_file_with(title: &str, properties: &[String], order: &[String]) -> String {
    let text = |value: &str| Yaml::String(value.to_string());
    let mut view = Hash::new();
    view.insert(text("name"), text("Table"));
    view.insert(text("type"), text(ViewType::Table.name()));
    if !order.is_empty() {
        view.insert(
            text("order"),
            Yaml::Array(order.iter().map(|name| text(name)).collect()),
        );
    }
    let mut file = Hash::new();
    file.insert(text(TITLE_KEY), text(title));
    if !properties.is_empty() {
        let properties = properties
            .iter()
            .map(|name| {
                let mut property = Hash::new();
                property.insert(text("name"), text(name));
                property.insert(text("type"), text(PropertyType::Text.name()));
                Yaml::Hash(property)
            })
            .collect();
        file.insert(text("properties"), Yaml::Array(properties));
    }
    file.insert(text("views"), Yaml::Array(vec![Yaml::Hash(view)]));
    write(&file)
}

/// A ` ```kioku.view ` block that is the database at `database`, its folder path, as Markdown of its own for a page
///
/// ```
/// assert_eq!(
///     kioku_format::database::view_block("garden/beds"),
///     "```kioku.view@1\ndatabase: garden/beds\n```\n"
/// );
/// ```
#[must_use]
pub fn view_block(database: &str) -> String {
    let mut settings = Hash::new();
    settings.insert(
        Yaml::String("database".to_string()),
        Yaml::String(database.to_string()),
    );
    format!("```{VIEW_BLOCK}\n{}```\n", write(&settings))
}

/// The databases a ` ```kioku.view ` block's YAML names, as written: an inline database's `database:`, or those of a
/// linked view's `views:`, a number or a boolean read as its words. A name is a database's folder, or its folder's
/// name when only one database has it. Empty for YAML that doesn't read as a mapping.
///
/// ```
/// use kioku_format::database::view_block_databases;
///
/// assert_eq!(view_block_databases("database: garden/beds\n"), ["garden/beds"]);
/// assert_eq!(
///     view_block_databases("views:\n  - database: garden/beds\n  - database: 2026\n"),
///     ["garden/beds", "2026"]
/// );
/// ```
#[must_use]
pub fn view_block_databases(source: &str) -> Vec<String> {
    let Ok(serde_json::Value::Object(block)) = yaml::to_json(source) else {
        return Vec::new();
    };
    let shown: Vec<&serde_json::Map<String, serde_json::Value>> = match block.get("views") {
        Some(views) => {
            let views = views.as_array().into_iter().flatten();
            views.filter_map(|view| view.as_object()).collect()
        }
        None => vec![&block],
    };
    shown
        .into_iter()
        .filter_map(|settings| match settings.get("database")? {
            serde_json::Value::String(name) => Some(name.trim().to_string()),
            serde_json::Value::Number(number) => Some(number.to_string()),
            serde_json::Value::Bool(value) => Some(value.to_string()),
            _ => None,
        })
        .filter(|name| !name.is_empty())
        .collect()
}

/// A new `database.yaml`, or a ` ```kioku.view ` block's YAML, from its content, in the style of [`write_entry`]
#[must_use]
pub fn write(doc: &Hash) -> String {
    doc.iter()
        .map(|(key, value)| write_entry(&key_name(key), value, 0))
        .collect()
}

/// An entry `key: value` as people write it by hand, its first line without indent and the lines under it indented
/// from `indent`, ending in a line break
#[must_use]
pub fn write_entry(key: &str, value: &Yaml, indent: usize) -> String {
    write_entry_as(key, value, indent, FLOW_KEYS.contains(&key))
}

/// [`write_entry`], a list of names written `[A, B]` with `is_flow`, as a list was written before
#[must_use]
pub fn write_entry_as(key: &str, value: &Yaml, indent: usize, is_flow: bool) -> String {
    let key_text = key_text(key, false);
    let inner = " ".repeat(indent + 2);
    match value {
        Yaml::Hash(entries) if !entries.is_empty() => {
            let mut out = format!("{key_text}:\n");
            for (k, v) in entries {
                out.push_str(&inner);
                out.push_str(&write_entry(&key_name(k), v, indent + 2));
            }
            out
        }
        Yaml::Array(items) if !items.is_empty() && !(is_flow && is_inline_list(items)) => {
            let mut out = format!("{key_text}:\n");
            for item in items {
                out.push_str(&inner);
                out.push_str(&write_item(item, indent + 2, key == "options"));
            }
            out
        }
        _ => format!("{key_text}: {}\n", inline(value, false)),
    }
}

/// A list item as people write it, from its dash at `dash`: a mapping with its first key on the dash's line, or in
/// flow style with `is_flow`, as options are written. Its first line has no indent; it ends in a line break.
#[must_use]
pub fn write_item(value: &Yaml, dash: usize, is_flow: bool) -> String {
    let Yaml::Hash(entries) = value else {
        return format!("- {}\n", inline(value, false));
    };
    let is_flat = entries
        .values()
        .all(|v| !matches!(v, Yaml::Hash(_) | Yaml::Array(_)));
    if entries.is_empty() || (is_flow && is_flat) {
        return format!("- {}\n", inline(value, false));
    }
    let mut out = "- ".to_string();
    for (i, (k, v)) in entries.iter().enumerate() {
        if i > 0 {
            out.push_str(&" ".repeat(dash + 2));
        }
        out.push_str(&write_entry(&key_name(k), v, dash + 2));
    }
    out
}

/// A mapping's key as text, none for a list or a mapping as one
fn key_name(key: &Yaml) -> String {
    yaml::scalar_text(key).unwrap_or_default()
}

/// A key: Kioku's own, such as `on:` of a repeat, plain as they are written, others as a string is
fn key_text(key: &str, in_flow: bool) -> String {
    let is_word = !key.is_empty() && key.chars().all(|c| c.is_ascii_lowercase() || c == '_');
    if is_word && !matches!(key, "null" | "true" | "false") {
        return key.to_string();
    }
    yaml::string_scalar(key, in_flow)
}

/// Whether a list is of plain values short enough for one line, `[A, B]`
fn is_inline_list(items: &[Yaml]) -> bool {
    let is_flat = items
        .iter()
        .all(|v| !matches!(v, Yaml::Hash(_) | Yaml::Array(_)));
    is_flat && inline(&Yaml::Array(items.to_vec()), false).len() <= 80
}

/// A value on one line: a scalar, `[A, B]` or `{ name: A, color: red }`
fn inline(value: &Yaml, in_flow: bool) -> String {
    match value {
        Yaml::String(s) => yaml::string_scalar(s, in_flow),
        Yaml::Real(s) => s.clone(),
        Yaml::Integer(i) => i.to_string(),
        Yaml::Boolean(b) => b.to_string(),
        Yaml::Array(items) => {
            let items: Vec<String> = items.iter().map(|item| inline(item, true)).collect();
            format!("[{}]", items.join(", "))
        }
        Yaml::Hash(entries) if entries.is_empty() => "{}".to_string(),
        Yaml::Hash(entries) => {
            let entries: Vec<String> = entries
                .iter()
                .map(|(k, v)| format!("{}: {}", key_text(&key_name(k), true), inline(v, true)))
                .collect();
            format!("{{ {} }}", entries.join(", "))
        }
        Yaml::Null | Yaml::Alias(_) | Yaml::BadValue => "null".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(text: &str) -> Yaml {
        Yaml::String(text.to_string())
    }

    fn map(entries: &[(&str, Yaml)]) -> Yaml {
        Yaml::Hash(entries.iter().map(|(k, v)| (s(k), v.clone())).collect())
    }

    #[test]
    fn a_title_reads_a_scalar_as_written_and_nothing_else() {
        let title_of = |value: Yaml| title(&map(&[("title", value)]));
        assert_eq!(title_of(s("Reading")).as_deref(), Some("Reading"));
        assert_eq!(title_of(Yaml::Integer(2026)).as_deref(), Some("2026"));
        assert_eq!(title_of(Yaml::Real("1.50".into())).as_deref(), Some("1.50"));
        assert_eq!(title_of(Yaml::Boolean(true)).as_deref(), Some("true"));
        assert_eq!(title_of(Yaml::Null).as_deref(), Some(""));
        assert_eq!(title_of(Yaml::Array(vec![s("A")])), None);
        assert_eq!(title(&map(&[])), None);
    }

    #[test]
    fn every_word_reads_back_from_its_name() {
        for kind in PropertyType::ALL {
            assert_eq!(PropertyType::parse(kind.name()), Some(*kind));
        }
        assert_eq!(OptionColor::ALL.len(), 10);
        assert_eq!(StatusGroup::parse("doing"), Some(StatusGroup::Doing));
        assert_eq!(Period::parse("fortnight"), None);
        assert!(PropertyType::PLAIN.iter().all(|kind| !matches!(
            kind,
            PropertyType::Relation | PropertyType::Rollup | PropertyType::Formula
        )));
    }

    #[test]
    fn options_without_a_color_take_different_ones_and_status_options_their_groups() {
        let names: Vec<String> = ["Alpha", "Beta", "Gamma", "Done"]
            .iter()
            .map(|n| n.to_string())
            .collect();
        let written = BTreeMap::from([("Alpha".to_string(), OptionColor::Red)]);
        let colors = option_colors(&names, &written, None);
        assert_eq!(colors["Alpha"], OptionColor::Red);
        let mut picked: Vec<OptionColor> = colors.values().copied().collect();
        picked.sort();
        picked.dedup();
        assert_eq!(picked.len(), 4, "{colors:?}");
        assert!(!colors.values().any(|c| *c == OptionColor::Default));
        // The same name picks the same color wherever it is, whatever its case
        assert_eq!(
            picked_index(" alpha ", 9),
            picked_index("Alpha", 9),
            "case and spaces"
        );
        let groups = BTreeMap::from([("Done".to_string(), StatusGroup::Done)]);
        assert_eq!(
            option_colors(&names, &BTreeMap::new(), Some(&groups))["Done"],
            OptionColor::Green
        );
    }

    #[test]
    fn a_new_file_is_written_as_people_write_it_by_hand() {
        let status = map(&[
            ("name", s("Status")),
            ("type", s("status")),
            (
                "options",
                Yaml::Array(vec![
                    map(&[("name", s("Not started")), ("group", s("todo"))]),
                    s("Done"),
                ]),
            ),
        ]);
        let view = map(&[
            ("name", s("Due soon")),
            ("columns", Yaml::Array(vec![s("Status"), s("Due")])),
            (
                "filter",
                Yaml::Array(vec![map(&[
                    ("property", s("Due")),
                    ("on_or_after", s("2026-12-04")),
                ])]),
            ),
        ]);
        let Yaml::Hash(file) = map(&[
            ("title", s("true")),
            ("properties", Yaml::Array(vec![status])),
            ("views", Yaml::Array(vec![view])),
        ]) else {
            unreachable!()
        };
        let text = write(&file);
        assert_eq!(
            text,
            "title: \"true\"\nproperties:\n  - name: Status\n    type: status\n    options:\n      - { name: Not started, group: todo }\n      - Done\nviews:\n  - name: Due soon\n    columns:\n      - Status\n      - Due\n    filter:\n      - property: Due\n        on_or_after: \"2026-12-04\"\n"
        );
        assert_eq!(
            yaml::to_json(&text).unwrap()["title"],
            serde_json::json!("true")
        );
    }
}
