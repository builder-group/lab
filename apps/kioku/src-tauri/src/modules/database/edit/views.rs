//! The views' edits: `views:` of a `database.yaml`. A view is found by the name `read_database` gives it, and a
//! patch writes only the settings it changes from what the file says, in the words `database.yaml` reads best in.

use super::{from_json, list_mut, set_key, string, word, TOP_ORDER};
use crate::modules::database::definition::{
    self, CardSize, DatabaseView, FilterGroup, GroupSort, OpenPagesIn, ViewFilter, ViewFilterNode,
    ViewGroupBy, ViewSort, ViewType, ViewWrap,
};
use crate::modules::database::query::FilterOp;
use crate::modules::database::schema::Schemas;
use kioku_format::database::VIEW_BLOCK_KEYS;
use kioku_format::yaml;
use serde::ser::SerializeMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;
use std::collections::BTreeMap;
use yaml_rust2::yaml::Hash;
use yaml_rust2::Yaml;

/// What a view edit sets, by the names `read_database` gives a view's settings. A setting left out stays as it is,
/// and `null` takes it out, as does an empty list or map, or a setting's default.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ViewPatch {
    #[serde(default)]
    #[specta(optional)]
    pub name: Option<String>,
    /// The database a linked view's view shows
    #[serde(default)]
    #[specta(optional)]
    pub database: Option<String>,
    #[serde(rename = "type", default, deserialize_with = "some")]
    #[specta(optional, type = Option<ViewType>)]
    pub kind: Option<Option<ViewType>>,
    /// A layout of an app's, `<app id>.<view name>`, written as the view's `type:` in place of Kioku's own; `null`
    /// takes it out, back to a table
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<String>)]
    pub other_type: Option<Option<String>>,
    #[serde(default)]
    #[specta(optional)]
    pub filters: Option<Vec<ViewFilter>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<Vec<FilterGroup>>)]
    pub groups: Option<Option<Vec<FilterGroup>>>,
    #[serde(default)]
    #[specta(optional)]
    pub sorts: Option<Vec<ViewSort>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<ViewGroupBy>)]
    pub group_by: Option<Option<ViewGroupBy>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<ViewGroupBy>)]
    pub sub_group_by: Option<Option<ViewGroupBy>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<Vec<String>>)]
    pub columns: Option<Option<Vec<String>>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<Vec<String>>)]
    pub order: Option<Option<Vec<String>>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<ViewWrap>)]
    pub wrap: Option<Option<ViewWrap>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<bool>)]
    pub show_vertical_lines: Option<Option<bool>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<bool>)]
    pub show_page_icon: Option<Option<bool>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<OpenPagesIn>)]
    pub open: Option<Option<OpenPagesIn>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<u32>)]
    pub limit: Option<Option<u32>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<BTreeMap<String, u32>>)]
    pub widths: Option<Option<BTreeMap<String, u32>>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<u32>)]
    pub frozen_columns: Option<Option<u32>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<BTreeMap<String, String>>)]
    pub calculate: Option<Option<BTreeMap<String, String>>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<String>)]
    pub preview: Option<Option<String>>,
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<CardSize>)]
    pub card_size: Option<Option<CardSize>>,
    /// An app's layout's settings, an object by key, see `DatabaseView::settings`
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = specta_typescript::Unknown)]
    pub settings: Option<Option<Value>>,
}

/// Only what it sets, so the window tells a setting left out from one taken out, `null`. Written by hand because the
/// bindings' generator takes no `skip_serializing_if`.
impl Serialize for ViewPatch {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(None)?;
        macro_rules! put {
            ($($key:literal: $field:ident),+ $(,)?) => {
                let ViewPatch { $($field),+ } = self;
                $(if let Some(value) = $field {
                    map.serialize_entry($key, value)?;
                })+
            };
        }
        put! {
            "name": name,
            "database": database,
            "type": kind,
            "otherType": other_type,
            "filters": filters,
            "groups": groups,
            "sorts": sorts,
            "groupBy": group_by,
            "subGroupBy": sub_group_by,
            "columns": columns,
            "order": order,
            "wrap": wrap,
            "showVerticalLines": show_vertical_lines,
            "showPageIcon": show_page_icon,
            "open": open,
            "limit": limit,
            "widths": widths,
            "frozenColumns": frozen_columns,
            "calculate": calculate,
            "preview": preview,
            "cardSize": card_size,
            "settings": settings,
        }
        return map.end();
    }
}

/// A setting that is there, `null` included, so `null` can take it out
fn some<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> Result<Option<T>, D::Error> {
    return T::deserialize(d).map(Some);
}

impl ViewPatch {
    /// `view` with the patch's settings
    pub fn applied(&self, view: &DatabaseView) -> DatabaseView {
        let mut next = view.clone();
        fn take<T: Clone>(slot: &mut T, value: &Option<T>) {
            if let Some(value) = value {
                *slot = value.clone();
            }
        }
        take(&mut next.name, &self.name);
        if self.database.is_some() {
            next.database.clone_from(&self.database);
        }
        take(&mut next.kind, &self.kind);
        take(&mut next.other_type, &self.other_type);
        // One `type:`: an app's layout takes the place of Kioku's, and Kioku's of an app's
        if next.other_type.is_some() && self.other_type.is_some() {
            next.kind = None;
        } else if self.kind.is_some() {
            next.other_type = None;
        }
        take(&mut next.filters, &self.filters);
        take(&mut next.groups, &self.groups);
        take(&mut next.sorts, &self.sorts);
        take(&mut next.group_by, &self.group_by);
        take(&mut next.sub_group_by, &self.sub_group_by);
        take(&mut next.columns, &self.columns);
        take(&mut next.order, &self.order);
        take(&mut next.wrap, &self.wrap);
        take(&mut next.show_vertical_lines, &self.show_vertical_lines);
        take(&mut next.show_page_icon, &self.show_page_icon);
        take(&mut next.open, &self.open);
        take(&mut next.limit, &self.limit);
        take(&mut next.widths, &self.widths);
        take(&mut next.frozen_columns, &self.frozen_columns);
        take(&mut next.calculate, &self.calculate);
        take(&mut next.preview, &self.preview);
        take(&mut next.card_size, &self.card_size);
        take(&mut next.settings, &self.settings);
        return next;
    }
}

/// The keys of a view in the order a new one is put among them, as the format's specs list them
const VIEW_ORDER: &[&str] = &[
    "name",
    "database",
    "type",
    "filter",
    "sort",
    "group_by",
    "sub_group_by",
    "columns",
    "order",
    "open",
    "limit",
    "wrap",
    "show_vertical_lines",
    "show_page_icon",
    "widths",
    "frozen_columns",
    "calculate",
    "preview",
    "card_size",
    "settings",
];

/// Whose list of views is edited, which is written alike in both but for `database:`
#[derive(Debug, Clone, Copy)]
pub enum Place<'a> {
    /// The database's at this folder, in its `database.yaml`, which shows at least one view
    Database(&'a str),
    /// A linked view's, in its view block, whose views each name their database
    Block,
}

impl Place<'_> {
    fn order(self) -> &'static [&'static str] {
        return match self {
            Place::Database(_) => TOP_ORDER,
            Place::Block => VIEW_BLOCK_KEYS,
        };
    }

    /// The folder of the database `view` is of
    fn folder_of(self, view: &DatabaseView, schemas: &Schemas) -> String {
        return match self {
            Place::Database(folder) => folder.to_string(),
            Place::Block => view
                .database
                .as_deref()
                .and_then(|name| schemas.find_folder(name))
                .unwrap_or_default(),
        };
    }
}

pub fn add(
    doc: &mut Hash,
    json: &Value,
    place: Place,
    schemas: &Schemas,
    name: &str,
    like: Option<&str>,
    patch: &ViewPatch,
) -> Result<(), String> {
    check_other_type(patch)?;
    let views = written_views(doc, json, place);
    check_free(&views, name, None)?;
    let (mut item, base) = match like {
        Some(like) => {
            let (at, view) = find(&views, like)?;
            let Some(Yaml::Array(items)) = doc.get(&string("views")) else {
                unreachable!("`written_views` reads the list");
            };
            let Yaml::Hash(item) = items[at].clone() else {
                unreachable!("`written_views` lists mappings");
            };
            (item, view.clone())
        }
        None => (Hash::new(), DatabaseView::all()),
    };
    set_key(&mut item, "name", Some(string(name)), VIEW_ORDER);
    let base = DatabaseView {
        name: name.to_string(),
        ..base
    };
    write_patch(&mut item, &base, patch, place, schemas);
    let database = item.get(&string("database")).and_then(Yaml::as_str);
    if let Some(database) = database.map(|name| schemas.written_folder(name)) {
        set_key(&mut item, "database", Some(string(&database)), VIEW_ORDER);
    }
    list_mut(doc, "views", place.order()).push(Yaml::Hash(item));
    return Ok(());
}

pub fn set(
    doc: &mut Hash,
    json: &Value,
    place: Place,
    schemas: &Schemas,
    name: &str,
    patch: &ViewPatch,
) -> Result<(), String> {
    check_other_type(patch)?;
    let views = written_views(doc, json, place);
    let (at, view) = find(&views, name)?;
    if let Some(next) = patch.name.as_deref().filter(|next| *next != name) {
        check_free(&views, next, Some(at))?;
    }
    let Some(Yaml::Array(items)) = doc.get_mut(&string("views")) else {
        unreachable!("`written_views` reads the list");
    };
    let Yaml::Hash(item) = &mut items[at] else {
        unreachable!("`written_views` lists mappings");
    };
    write_patch(item, view, patch, place, schemas);
    return Ok(());
}

pub fn remove(doc: &mut Hash, json: &Value, place: Place, name: &str) -> Result<(), String> {
    let views = written_views(doc, json, place);
    let (at, _) = find(&views, name)?;
    if views.len() <= 1 {
        return Err("The last view stays.".to_string());
    }
    list_mut(doc, "views", place.order()).remove(at);
    return Ok(());
}

/// Puts the view `name` before the view `before`, or at the end without one
pub fn move_to(
    doc: &mut Hash,
    json: &Value,
    place: Place,
    name: &str,
    before: Option<&str>,
) -> Result<(), String> {
    let views = written_views(doc, json, place);
    let (from, _) = find(&views, name)?;
    let to = before
        .map(|before| find(&views, before))
        .transpose()?
        .map(|(to, _)| to);
    let items = list_mut(doc, "views", place.order());
    let to = to.unwrap_or(items.len());
    let view = items.remove(from);
    items.insert(if to > from { to - 1 } else { to }, view);
    return Ok(());
}

/// Each view of the list as it is read, by its index in `views:`. A database without views gets the one every
/// database shows then, All, so an edit of it or a new view beside it keeps it.
fn written_views(doc: &mut Hash, json: &Value, place: Place) -> Vec<(usize, DatabaseView)> {
    let mut views: Vec<(usize, DatabaseView)> = Vec::new();
    for (i, item) in json["views"].as_array().into_iter().flatten().enumerate() {
        if !item.is_object() {
            continue;
        }
        let mut view = definition::read_view(item, &format!("View {}", i + 1));
        let read: Vec<DatabaseView> = views.iter().map(|(_, v)| v.clone()).collect();
        view.name = definition::unique_name(&read, &view.name);
        views.push((i, view));
    }
    if views.is_empty() && matches!(place, Place::Database(_)) {
        let all = DatabaseView::all();
        let mut item = Hash::new();
        item.insert(string("name"), string(&all.name));
        let list = list_mut(doc, "views", TOP_ORDER);
        list.push(Yaml::Hash(item));
        views.push((list.len() - 1, all));
    }
    return views;
}

fn find<'a>(
    views: &'a [(usize, DatabaseView)],
    name: &str,
) -> Result<(usize, &'a DatabaseView), String> {
    return views
        .iter()
        .find(|(_, view)| view.name == name)
        .map(|(at, view)| (*at, view))
        .ok_or_else(|| format!("There is no view {name}."));
}

fn check_free(
    views: &[(usize, DatabaseView)],
    name: &str,
    own: Option<usize>,
) -> Result<(), String> {
    if name.trim().is_empty() || name != name.trim() {
        return Err("A view's name can't be empty or start or end with a space.".to_string());
    }
    if views
        .iter()
        .any(|(at, view)| view.name == name && Some(*at) != own)
    {
        return Err(format!("There is a view called {name} already."));
    }
    return Ok(());
}

/// Writes each setting `patch` changes from `view`, the view as the file has it
/// Refuses an app's layout that isn't named as one, `<app id>.<view name>`
fn check_other_type(patch: &ViewPatch) -> Result<(), String> {
    if let Some(Some(layout)) = &patch.other_type {
        if !kioku_markdown::is_identity(layout) || layout.contains('@') {
            return Err(format!(
                "{layout:?} isn't an app's layout; name one as `<app id>.<view name>`, such as example.habits.year"
            ));
        }
    }
    return Ok(());
}

fn write_patch(
    item: &mut Hash,
    view: &DatabaseView,
    patch: &ViewPatch,
    place: Place,
    schemas: &Schemas,
) {
    let mut next = patch.applied(view);
    // A grouping that leaves hiding empty groups to its layout keeps what it did in the old one, as Notion's view keeps
    // its setting when its layout changes
    if next.kind != view.kind {
        for (group, before) in [
            (&mut next.group_by, &view.group_by),
            (&mut next.sub_group_by, &view.sub_group_by),
        ] {
            if let (Some(group), Some(before)) = (group.as_mut(), before) {
                if group.hide_empty.is_none() && group.property == before.property {
                    group.hide_empty = Some(before.hides_empty(view.kind));
                }
            }
        }
    }
    let layout = next.kind.unwrap_or(ViewType::Table);
    let folder = place.folder_of(&next, schemas);
    let grouping = |group: &ViewGroupBy| group_by_yaml(group, layout);
    let [old_filter, old_sort] = ["filter", "sort"].map(|key| match item.get(&string(key)) {
        Some(Yaml::Array(entries)) => entries.clone(),
        None | Some(Yaml::Null) => Vec::new(),
        Some(entry) => vec![entry.clone()],
    });
    let mut set = |key: &str, value: Option<Yaml>| {
        let value = value.map(|value| as_grouped(key, item.get(&string(key)), value));
        set_key(item, key, value, VIEW_ORDER);
    };
    if next.name != view.name {
        set("name", Some(string(&next.name)));
    }
    if next.database != view.database {
        let database = next.database.as_deref();
        set(
            "database",
            database.map(|name| string(&schemas.written_folder(name))),
        );
    }
    if next.kind != view.kind || next.other_type != view.other_type {
        let layout = match &next.other_type {
            Some(other) => Some(string(other)),
            None => next.kind.filter(|k| *k != ViewType::Table).map(word),
        };
        set("type", layout);
    }
    if next.filters != view.filters || next.groups != view.groups {
        let is_date = |property: &str| {
            return schemas
                .get(&folder)
                .and_then(|s| s.property(property))
                .is_some_and(|p| p.kind.is_date());
        };
        let conditions = next.filters.iter().cloned().map(ViewFilterNode::Condition);
        let groups = next.groups.iter().flatten().cloned();
        let nodes = conditions.chain(groups.map(ViewFilterNode::Group));
        let filter = with_unread(&old_filter, nodes, definition::read_filter, |node| {
            node_yaml(node, &is_date)
        });
        set("filter", filter);
    }
    if next.sorts != view.sorts {
        let sorts = next.sorts.iter().cloned();
        let sort = with_unread(&old_sort, sorts, definition::read_sort, sort_yaml);
        set("sort", sort);
    }
    if next.group_by != view.group_by {
        set("group_by", next.group_by.as_ref().map(grouping));
    }
    if next.sub_group_by != view.sub_group_by {
        set("sub_group_by", next.sub_group_by.as_ref().map(grouping));
    }
    if next.columns != view.columns {
        set("columns", next.columns.as_deref().map(names));
    }
    if next.order != view.order {
        set(
            "order",
            next.order.as_deref().filter(|o| !o.is_empty()).map(names),
        );
    }
    if next.wrap != view.wrap {
        let wrap = match &next.wrap {
            Some(ViewWrap::All(true)) => Some(Yaml::Boolean(true)),
            Some(ViewWrap::Columns(columns)) if !columns.is_empty() => Some(names(columns)),
            _ => None,
        };
        set("wrap", wrap);
    }
    // Each is shown without its key, as in Notion, so only `false` is written
    for (key, next, was) in [
        (
            "show_vertical_lines",
            next.show_vertical_lines,
            view.show_vertical_lines,
        ),
        ("show_page_icon", next.show_page_icon, view.show_page_icon),
    ] {
        if next != was {
            set(key, (next == Some(false)).then_some(Yaml::Boolean(false)));
        }
    }
    if next.open != view.open {
        set(
            "open",
            next.open.filter(|o| *o != OpenPagesIn::SidePeek).map(word),
        );
    }
    if next.limit != view.limit {
        set("limit", next.limit.map(|n| Yaml::Integer(i64::from(n))));
    }
    if next.frozen_columns != view.frozen_columns {
        // Name alone stays in place without the key, so only another count is written
        let count = next.frozen_columns.filter(|count| *count != 1);
        set(
            "frozen_columns",
            count.map(|count| Yaml::Integer(i64::from(count))),
        );
    }
    if next.widths != view.widths {
        let widths = next
            .widths
            .as_ref()
            .filter(|w| !w.is_empty())
            .map(|widths| {
                let entries = widths
                    .iter()
                    .map(|(k, v)| (string(k), Yaml::Integer(i64::from(*v))));
                return Yaml::Hash(entries.collect());
            });
        set("widths", widths);
    }
    if next.calculate != view.calculate {
        let calculate = next
            .calculate
            .as_ref()
            .filter(|c| !c.is_empty())
            .map(|calculate| {
                return Yaml::Hash(
                    calculate
                        .iter()
                        .map(|(k, v)| (string(k), string(v)))
                        .collect(),
                );
            });
        set("calculate", calculate);
    }
    if next.preview != view.preview {
        set("preview", next.preview.as_deref().map(string));
    }
    if next.card_size != view.card_size {
        set(
            "card_size",
            next.card_size.filter(|s| *s != CardSize::Medium).map(word),
        );
    }
    if next.settings != view.settings {
        let settings = next
            .settings
            .as_ref()
            .filter(|s| s.as_object().is_some_and(|o| !o.is_empty()))
            .map(from_json);
        set("settings", settings);
    }
}

/// A view's filter or sorts, `old` as the file has them, changed to `entries`: an entry the file has stays as it is
/// written there, and those Kioku can't read, such as a condition with an operator of a newer version, stay after
/// the others. `None` for an empty list.
fn with_unread<T: PartialEq>(
    old: &[Yaml],
    entries: impl Iterator<Item = T>,
    read: impl Fn(&Value) -> Option<T>,
    write: impl Fn(&T) -> Yaml,
) -> Option<Yaml> {
    let old: Vec<(Option<T>, &Yaml)> = old
        .iter()
        .map(|entry| (read(&yaml::value_json(entry.clone())), entry))
        .collect();
    let mut list: Vec<Yaml> = entries
        .map(|entry| {
            let written = old.iter().find(|(read, _)| read.as_ref() == Some(&entry));
            return written.map_or_else(|| write(&entry), |(_, yaml)| (*yaml).clone());
        })
        .collect();
    let unread = old.iter().filter(|(read, _)| read.is_none());
    list.extend(unread.map(|(_, yaml)| (*yaml).clone()));
    return (!list.is_empty()).then_some(Yaml::Array(list));
}

/// The keys of a grouping
const GROUP_KEYS: &[&str] = &["property", "hide_empty", "sort", "colors", "hide"];

/// A grouping, the value of `key`, over `old`, the one the file has: it keeps the keys Kioku doesn't read, and
/// `group_by: Status` and `sub_group_by: Area` stay the short form while the grouping is by a property alone
fn as_grouped(key: &str, old: Option<&Yaml>, value: Yaml) -> Yaml {
    if key != "group_by" && key != "sub_group_by" {
        return value;
    }
    return match (old, value) {
        (Some(Yaml::String(_)), Yaml::Hash(map)) if map.len() == 1 => map
            .get(&string("property"))
            .cloned()
            .unwrap_or(Yaml::Hash(map)),
        (Some(Yaml::Hash(old)), Yaml::Hash(mut map)) => {
            let unread = old
                .iter()
                .filter(|(key, _)| !key.as_str().is_some_and(|key| GROUP_KEYS.contains(&key)));
            map.extend(unread.map(|(key, value)| (key.clone(), value.clone())));
            Yaml::Hash(map)
        }
        (_, value) => value,
    };
}

fn names(list: &[String]) -> Yaml {
    return Yaml::Array(list.iter().map(|n| string(n)).collect());
}

/// A condition in the words `database.yaml` reads best in: `after: today` for a date, `at_least: 3` for a number
fn condition_yaml(filter: &ViewFilter, is_date: &dyn Fn(&str) -> bool) -> Yaml {
    let mut out = Hash::new();
    out.insert(string("property"), string(&filter.property));
    if matches!(filter.op, FilterOp::IsEmpty | FilterOp::IsNotEmpty) {
        out.insert(
            string("is_empty"),
            Yaml::Boolean(filter.op == FilterOp::IsEmpty),
        );
        return Yaml::Hash(out);
    }
    let op = word(filter.op);
    let op = op.as_str().unwrap_or_default();
    let key = match (is_date(&filter.property), op) {
        (true, "above") => "after",
        (true, "below") => "before",
        (false, "on_or_after") => "at_least",
        (false, "on_or_before") => "at_most",
        (_, op) => op,
    };
    out.insert(string(key), from_json(&filter.value));
    return Yaml::Hash(out);
}

fn node_yaml(node: &ViewFilterNode, is_date: &dyn Fn(&str) -> bool) -> Yaml {
    return match node {
        ViewFilterNode::Group(group) => group_yaml(group, is_date),
        ViewFilterNode::Condition(filter) => condition_yaml(filter, is_date),
    };
}

fn group_yaml(group: &FilterGroup, is_date: &dyn Fn(&str) -> bool) -> Yaml {
    let (key, nodes) = match group {
        FilterGroup::Any { any } => ("any", any),
        FilterGroup::All { all } => ("all", all),
    };
    let items = nodes.iter().map(|node| node_yaml(node, is_date)).collect();
    let mut out = Hash::new();
    out.insert(string(key), Yaml::Array(items));
    return Yaml::Hash(out);
}

fn sort_yaml(sort: &ViewSort) -> Yaml {
    let mut out = Hash::new();
    out.insert(string("property"), string(&sort.property));
    out.insert(string("direction"), word(sort.direction));
    return Yaml::Hash(out);
}

/// A grouping as `group_by:` or `sub_group_by:` writes it in a view of `layout`, `hide_empty:` only where it differs from
/// what the layout does without it
fn group_by_yaml(group_by: &ViewGroupBy, layout: ViewType) -> Yaml {
    let mut out = Hash::new();
    out.insert(string("property"), string(&group_by.property));
    let default = layout.hides_empty_groups();
    if let Some(hide_empty) = group_by.hide_empty.filter(|hide| *hide != default) {
        out.insert(string("hide_empty"), Yaml::Boolean(hide_empty));
    }
    if let Some(sort) = group_by.sort.filter(|s| *s != GroupSort::Manual) {
        out.insert(string("sort"), word(sort));
    }
    if group_by.colors == Some(false) {
        out.insert(string("colors"), Yaml::Boolean(false));
    }
    if let Some(hide) = group_by.hide.as_ref().filter(|h| !h.is_empty()) {
        out.insert(
            string("hide"),
            Yaml::Array(hide.iter().map(from_json).collect()),
        );
    }
    return Yaml::Hash(out);
}

// MARK: - A removed property

/// Takes a property out of a view: its columns, wrapped columns, widths, calculation, grouping, card preview, sorts
/// and filters at any depth. A list or group left empty goes too, but `columns:`, which then shows no property.
pub fn forget_property(view: &mut Hash, name: &str) {
    let is_it = |value: &Yaml| value.as_str() == Some(name);
    for key in ["columns", "wrap"] {
        if let Some(Yaml::Array(list)) = view.get_mut(&string(key)) {
            list.retain(|item| !is_it(item));
            if key == "wrap" && list.is_empty() {
                view.remove(&string(key));
            }
        }
    }
    for key in ["widths", "calculate"] {
        if let Some(Yaml::Hash(map)) = view.get_mut(&string(key)) {
            map.remove(&string(name));
            if map.is_empty() {
                view.remove(&string(key));
            }
        }
    }
    for key in ["group_by", "sub_group_by"] {
        let is_grouped = match view.get(&string(key)) {
            Some(Yaml::Hash(map)) => map.get(&string("property")).is_some_and(is_it),
            Some(other) => is_it(other),
            None => false,
        };
        if is_grouped {
            view.remove(&string(key));
        }
    }
    for key in ["date", "end_date", "preview"] {
        if view.get(&string(key)).is_some_and(is_it) {
            view.remove(&string(key));
        }
    }
    for key in ["sort", "filter"] {
        let Some(value) = view.get_mut(&string(key)) else {
            continue;
        };
        if !without_conditions(value, name) {
            view.remove(&string(key));
        }
    }
}

/// `node` without the conditions naming `name`; `false` when nothing is left of it
fn without_conditions(node: &mut Yaml, name: &str) -> bool {
    return match node {
        Yaml::Array(items) => {
            items.retain_mut(|item| without_conditions(item, name));
            !items.is_empty()
        }
        Yaml::Hash(map) => {
            for key in ["any", "all"] {
                if let Some(list) = map.get_mut(&string(key)) {
                    return without_conditions(list, name);
                }
            }
            map.get(&string("property")).and_then(Yaml::as_str) != Some(name)
        }
        _ => true,
    };
}
