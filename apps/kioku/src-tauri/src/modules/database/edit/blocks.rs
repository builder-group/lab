//! A page's ` ```kioku.view ` block edited as the view it shows: which database and saved view, and the block's own
//! settings, its filters added to the view's and a layout, sort, grouping, columns, order and widths replacing the
//! view's. A setting is written in the words `database.yaml`'s views use (`views::write_patch`), and the block's YAML
//! changes only in the lines of what changes (`lines::rewrite`), keeping its comments and the keys Kioku doesn't read.
//! A view an embed shows is edited in its original's page by its anchor (`in_page`), where its fence is.

use super::views::{self, ViewPatch, VIEW_ORDER};
use super::{from_json, lines, set_key, string};
use crate::modules::database::definition::{self, CardSize, DatabaseView, OpenPagesIn, ViewType};
use crate::modules::database::schema::Schemas;
use kioku_format::views::is_view_block;
use kioku_format::yaml;
use kioku_markdown::BlockKind;
use serde::{Deserialize, Deserializer};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use yaml_rust2::yaml::Hash;
use yaml_rust2::Yaml;

/// What an edit of a view block sets. A setting left out stays as it is, and `null` takes the block's own out, so the
/// saved view's shows again.
#[derive(Debug, Clone, Default, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ViewBlockChange {
    /// The database it shows, by its folder
    #[serde(default)]
    #[specta(optional)]
    pub database: Option<String>,
    /// The saved view it shows; `null` shows every row
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<String>)]
    pub view: Option<Option<String>>,
    /// How many rows show before Load more; `null` goes back to the block's default
    #[serde(default, deserialize_with = "some")]
    #[specta(optional, type = Option<u32>)]
    pub limit: Option<Option<u32>>,
    /// Hides or shows the database's name over the block, `show_title: false`, the block's own also with tabs
    #[serde(default)]
    #[specta(optional)]
    pub is_title_hidden: Option<bool>,
    /// The block's own settings by the names `read_database` gives a view's. One the saved view has too, or has none
    /// of either, goes back to it, so the block stays as short as it can.
    #[serde(default)]
    #[specta(optional)]
    pub patch: ViewPatch,
    /// The saved view the settings are over; every row without one
    #[serde(default)]
    #[specta(optional)]
    pub over: Option<String>,
    /// What it does to a linked view's own list of views, `tabs:`, along with the rest
    #[serde(default)]
    #[specta(optional)]
    pub tabs: Option<TabsChange>,
}

/// A change of the views a linked view lists itself, its `tabs:`
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum TabsChange {
    /// Adds a view of the change's database after the others, which takes the rest of the change. The first one makes
    /// the block a linked view of that database
    Add { name: String },
    /// Adds a copy of the tab's view after the others
    Duplicate { name: String },
    /// Names the tab's view
    Rename { name: String },
    /// Removes the tab's view
    Remove,
}

fn some<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> Result<Option<T>, D::Error> {
    return T::deserialize(d).map(Some);
}

/// A view's settings as a block keeps them: each by its name in `ViewPatch`, its key, and what the key holds to turn
/// the saved view's off, `null` for a setting without an off.
fn settings() -> [(&'static str, &'static str, Value); 15] {
    return [
        ("type", "type", json!(ViewType::Table)),
        ("sorts", "sort", json!([])),
        ("groupBy", "group_by", json!("none")),
        ("subGroupBy", "sub_group_by", json!("none")),
        ("columns", "columns", Value::Null),
        ("order", "order", json!([])),
        ("wrap", "wrap", json!(false)),
        ("showVerticalLines", "show_vertical_lines", json!(true)),
        ("showPageIcon", "show_page_icon", json!(true)),
        ("open", "open", json!(OpenPagesIn::SidePeek)),
        ("widths", "widths", Value::Null),
        ("frozenColumns", "frozen_columns", json!(1)),
        ("calculate", "calculate", json!({})),
        ("preview", "preview", Value::Null),
        ("cardSize", "card_size", json!(CardSize::Medium)),
    ];
}

/// The new YAML of a view block, `source`, with `change` made, of the tab at `tab` under `tabs:` for a block with
/// tabs. A block of one view that doesn't read as YAML, as halfway through a hand edit, starts again from `change`.
/// `schemas` say which properties are dates, whose filters read `after:` and `before:`.
pub fn in_block(
    source: &str,
    tab: Option<usize>,
    schemas: &Schemas,
    change: &ViewBlockChange,
) -> Result<String, String> {
    let read = lines::read(source).ok().zip(yaml::to_json(source).ok());
    let (mut doc, json, base) = match read {
        // One that says nothing yet, as the / menu's Linked view of database starts with, is written as a new one
        Some((Yaml::Hash(doc), _)) if doc.values().all(Yaml::is_null) => {
            (Hash::new(), Value::Null, "")
        }
        Some((Yaml::Hash(doc), json)) => (doc, json, source),
        Some((Yaml::Null, json)) => (Hash::new(), json, source),
        _ if tab.is_none() => (Hash::new(), Value::Null, ""),
        _ => {
            return Err(
                "This view block's settings can't be read. Fix them in Markdown.".to_string(),
            )
        }
    };
    let shown = |item: &Value| item["database"].as_str().map(str::to_string);
    let tab = match &change.tabs {
        None => tab,
        Some(tabs) => change_tabs(&mut doc, tab, change.database.as_deref(), tabs)?,
    };
    let is_added = matches!(change.tabs, Some(TabsChange::Add { .. }));
    let (item, item_json) = match tab {
        None => (&mut doc, &json),
        Some(i) => {
            let Some(Yaml::Hash(item)) = tabs_of(&mut doc)?.get_mut(i) else {
                return Err("This view block has no such tab.".to_string());
            };
            (item, &json["tabs"][i])
        }
    };
    let database = change
        .database
        .clone()
        .or_else(|| shown(item_json))
        .or_else(|| shown(&json));
    let folder = database
        .and_then(|name| schemas.find_folder(&name))
        .unwrap_or_default();
    if let Some(database) = change.database.as_ref().filter(|_| !is_added) {
        set_key(item, "database", Some(string(database)), VIEW_ORDER);
    }
    if let Some(view) = &change.view {
        set_key(item, "view", view.as_deref().map(string), VIEW_ORDER);
    }
    let saved = change
        .over
        .as_ref()
        .and_then(|over| {
            let read = schemas.definition(&folder)?;
            return read.views.iter().find(|view| &view.name == over).cloned();
        })
        .unwrap_or_else(DatabaseView::all);
    let own = definition::read_view(item_json, "");
    write_settings(item, own, saved, &change.patch, &folder, schemas)?;
    if let Some(limit) = change.limit {
        set_key(
            item,
            "limit",
            limit.map(|n| Yaml::Integer(i64::from(n))),
            VIEW_ORDER,
        );
    }
    if let Some(hidden) = change.is_title_hidden {
        let value = hidden.then_some(Yaml::Boolean(false));
        set_key(&mut doc, "show_title", value, VIEW_ORDER);
    }
    let written = lines::rewrite(base, &Yaml::Hash(doc))?;
    // A fence's text has no final line ending
    return Ok(written.trim_end().to_string());
}

/// Makes `change` in `doc`'s `tabs:`, of the one at `tab`, and answers the tab the rest of a block's change is for. A
/// view added is of `database`, which the first one makes the block's and another names itself where it differs.
fn change_tabs(
    doc: &mut Hash,
    tab: Option<usize>,
    database: Option<&str>,
    change: &TabsChange,
) -> Result<Option<usize>, String> {
    let mut named = database.filter(|name| doc.get(&string("database")) != Some(&string(name)));
    if matches!(change, TabsChange::Add { .. })
        && !matches!(doc.get(&string("tabs")), Some(Yaml::Array(_)))
    {
        if let Some(database) = named.take() {
            set_key(doc, "database", Some(string(database)), VIEW_ORDER);
        }
        set_key(doc, "tabs", Some(Yaml::Array(Vec::new())), VIEW_ORDER);
    }
    let tabs = tabs_of(doc)?;
    let at = tab.filter(|i| *i < tabs.len());
    let chosen = || return at.ok_or("This view block has no such tab.".to_string());
    match change {
        TabsChange::Add { name } => {
            let mut added = Hash::new();
            if let Some(database) = named {
                added.insert(string("database"), string(database));
            }
            added.insert(string("name"), string(name));
            tabs.push(Yaml::Hash(added));
            return Ok(Some(tabs.len() - 1));
        }
        TabsChange::Duplicate { name } => {
            let mut copy = tabs[chosen()?].clone();
            if let Yaml::Hash(copy) = &mut copy {
                set_key(copy, "name", Some(string(name)), VIEW_ORDER);
            }
            tabs.push(copy);
            return Ok(Some(tabs.len() - 1));
        }
        TabsChange::Rename { name } => {
            if let Yaml::Hash(renamed) = &mut tabs[chosen()?] {
                set_key(renamed, "name", Some(string(name)), VIEW_ORDER);
            }
            return Ok(tab);
        }
        TabsChange::Remove => {
            tabs.remove(chosen()?);
            return Ok(None);
        }
    }
}

fn tabs_of(doc: &mut Hash) -> Result<&mut Vec<Yaml>, String> {
    return match doc.get_mut(&string("tabs")) {
        Some(Yaml::Array(tabs)) => Ok(tabs),
        _ => Err("This view block has no tabs.".to_string()),
    };
}

/// Writes `patch` into `item`, a block's or tab's YAML read as `own`, over the saved view the block shows: a setting the
/// saved view has too goes, and one only the saved view has is turned off
fn write_settings(
    item: &mut Hash,
    mut own: DatabaseView,
    mut saved: DatabaseView,
    patch: &ViewPatch,
    folder: &str,
    schemas: &Schemas,
) -> Result<(), String> {
    own.kind = own.kind.or(saved.kind);
    let mut patch = patch.clone();
    // Only the widths the saved view doesn't have
    if let Some(Some(widths)) = &mut patch.widths {
        let saved = saved.widths.take().unwrap_or_default();
        widths.retain(|name, width| saved.get(name) != Some(width));
    }
    if patch
        .widths
        .as_ref()
        .is_some_and(|w| w.as_ref().is_none_or(BTreeMap::is_empty))
    {
        patch.widths = Some(None);
    }
    // A grouping that leaves hiding empty groups to its layout says what that does, to compare
    let layout = patch.applied(&own).kind;
    for group in [
        saved.group_by.as_mut(),
        saved.sub_group_by.as_mut(),
        patch.group_by.as_mut().and_then(Option::as_mut),
        patch.sub_group_by.as_mut().and_then(Option::as_mut),
    ]
    .into_iter()
    .flatten()
    {
        group.hide_empty = Some(group.hides_empty(layout));
    }
    views::write_patch(item, &own, &patch, folder, schemas, true);
    let set = serde_json::to_value(&patch).map_err(|e| e.to_string())?;
    let saved = serde_json::to_value(&saved).map_err(|e| e.to_string())?;
    for (name, key, off) in settings() {
        let Some(value) = set.get(name) else {
            continue;
        };
        let or_off = |value: &Value| {
            if value.is_null() {
                off.clone()
            } else {
                value.clone()
            }
        };
        let value = or_off(value);
        if value == or_off(&saved[name]) {
            set_key(item, key, None, VIEW_ORDER);
        } else if value == off && !off.is_null() {
            set_key(item, key, Some(from_json(&off)), VIEW_ORDER);
        }
    }
    return Ok(());
}

/// The page `text` with a view block changed as `in_block` changes its YAML: the `view`th one in page order of the
/// block anchored `anchor`, or of the whole page without one, as an embed shows them. The fence keeps every other
/// line, and the page every other byte.
pub fn in_page(
    text: &str,
    anchor: Option<&str>,
    view: usize,
    tab: Option<usize>,
    schemas: &Schemas,
    change: &ViewBlockChange,
) -> Result<String, String> {
    let document = kioku_markdown::parse(text);
    let blocks = match anchor {
        Some(anchor) => std::slice::from_ref(
            kioku_markdown::anchored(&document.blocks, anchor)
                .ok_or("The block holding this view isn't in its page any more.")?,
        ),
        None => document.blocks.as_slice(),
    };
    let fence = kioku_markdown::walk(blocks)
        .filter(
            |block| matches!(&block.kind, BlockKind::FencedBlock { name, .. } if is_view_block(name)),
        )
        .nth(view)
        .ok_or("This view isn't in its page any more.")?;
    let BlockKind::FencedBlock { text: source, .. } = &fence.kind else {
        return Err("This view isn't in its page any more.".to_string());
    };
    let written = in_block(source, tab, schemas, change)?;
    return kioku_markdown::with_fenced_text(text, fence.span, &written).map_err(|e| e.to_string());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::database::definition::{SortDirection, ViewFilter, ViewSort};
    use crate::modules::database::query::FilterOp;
    use crate::modules::testing;

    fn schemas() -> (tempfile::TempDir, Schemas) {
        let (dir, root) = testing::workspace();
        let text = "properties:\n  - { name: Status, type: select, options: [Reading, Done] }\n  - { name: Read, type: date }\n";
        testing::write_text(root, "Books/database.yaml".into(), text.into()).unwrap();
        let schemas = Schemas::load(dir.path()).unwrap();
        return (dir, schemas);
    }

    #[test]
    fn an_edit_changes_only_the_lines_of_what_it_sets_in_a_blocks_words() {
        let (_dir, schemas) = schemas();
        let source = "database: Books # the shelf\nview: All\nsort:\n  - { property: Read, direction: descending }";
        let change = ViewBlockChange {
            patch: ViewPatch {
                kind: Some(Some(ViewType::Board)),
                filters: Some(vec![ViewFilter {
                    property: "Read".into(),
                    op: FilterOp::Above,
                    value: json!("today"),
                }]),
                ..ViewPatch::default()
            },
            ..ViewBlockChange::default()
        };

        let written = in_block(source, None, &schemas, &change).unwrap();

        assert_eq!(
            written,
            "database: Books # the shelf\nview: All\ntype: board\nfilter:\n  - property: Read\n    after: today\nsort:\n  - { property: Read, direction: descending }"
        );
    }

    #[test]
    fn a_block_keeps_what_differs_from_its_saved_view_and_goes_back_to_what_doesnt() {
        let (dir, root) = testing::workspace();
        let text = "properties:\n  - { name: Status, type: select, options: [Reading, Done] }\n  - { name: Area, type: select, options: [Home] }\nviews:\n  - name: Shelf\n    sort:\n      - { property: Status, direction: ascending }\n    group_by: Status\n    sub_group_by: Area\n    order: [Dune]\n    wrap: true\n    show_vertical_lines: false\n    show_page_icon: false\n    open: center_peek\n    widths: { title: 240 }\n    frozen_columns: 2\n    calculate: { title: count }\n    preview: cover\n    card_size: small\n";
        testing::write_text(root, "Books/database.yaml".into(), text.into()).unwrap();
        let schemas = Schemas::load(dir.path()).unwrap();
        let written = |source: &str, tab: Option<usize>, patch: Value| {
            let change = ViewBlockChange {
                patch: serde_json::from_value(patch).unwrap(),
                over: Some("Shelf".into()),
                ..ViewBlockChange::default()
            };
            return in_block(source, tab, &schemas, &change).unwrap();
        };
        let source = "database: Books\nview: Shelf";
        let differing = json!({
            "wrap": ["Status"],
            "open": "full_page",
            "preview": "content",
            "cardSize": "large",
            "calculate": { "title": "count", "Status": "empty" },
            "widths": { "title": 240, "Status": 180 },
        });
        let differs = "database: Books\nview: Shelf\n\nwrap:\n  - Status\nopen: full_page\n\nwidths:\n  Status: 180\n\ncalculate:\n  Status: empty\n  title: count\npreview: content\ncard_size: large";
        assert_eq!(written(source, None, differing.clone()), differs);

        // Turning the saved view's off is kept too, and is read back as off
        let off = json!({
            "sorts": [],
            "groupBy": null,
            "subGroupBy": null,
            "order": null,
            "wrap": null,
            "showVerticalLines": null,
            "showPageIcon": null,
            "open": null,
            "frozenColumns": null,
            "calculate": null,
            "cardSize": null,
        });
        let is_off = "database: Books\nview: Shelf\nsort: []\ngroup_by: none\nsub_group: none\norder: []\nwrap: false\nshow_vertical_lines: true\nshow_page_icon: true\nopen: side_peek\nfrozen_columns: 1\ncalculate: {}\ncard_size: medium";
        assert_eq!(written(source, None, off), is_off);

        // A value equal to the saved view's goes back to it
        let same = json!({
            "type": "table",
            "sorts": [{ "property": "Status", "direction": "ascending" }],
            "groupBy": { "property": "Status", "hideEmpty": true },
            "subGroupBy": { "property": "Area" },
            "order": ["Dune"],
            "wrap": true,
            "showVerticalLines": false,
            "showPageIcon": false,
            "open": "center_peek",
            "widths": { "title": 240 },
            "frozenColumns": 2,
            "calculate": { "title": "count" },
            "preview": "cover",
            "cardSize": "small",
        });
        assert_eq!(written(is_off, None, same.clone()), source);
        assert_eq!(written(differs, None, same), source);

        // In its tab
        let tabs = "database: Books\ntabs:\n  - name: One\n    view: Shelf\n  - name: Two";
        assert_eq!(
            written(tabs, Some(0), json!({ "cardSize": "large" })),
            "database: Books\ntabs:\n  - name: One\n    view: Shelf\n    card_size: large\n  - name: Two"
        );
    }

    #[test]
    fn a_tab_takes_its_change_and_a_block_that_doesnt_read_starts_again() {
        let (_dir, schemas) = schemas();
        let source = "database: Books\ntabs:\n  - name: Open\n  - name: Done";
        let change = ViewBlockChange {
            patch: ViewPatch {
                sorts: Some(vec![ViewSort {
                    property: "Status".into(),
                    direction: SortDirection::Ascending,
                }]),
                ..ViewPatch::default()
            },
            ..ViewBlockChange::default()
        };

        let written = in_block(source, Some(1), &schemas, &change).unwrap();
        let fresh = ViewBlockChange {
            database: Some("Books".into()),
            ..ViewBlockChange::default()
        };

        assert_eq!(
            written,
            "database: Books\ntabs:\n  - name: Open\n  - name: Done\n    sort:\n      - property: Status\n        direction: ascending"
        );
        assert_eq!(
            in_block("database: [Bo", None, &schemas, &fresh).unwrap(),
            "database: Books"
        );
    }

    #[test]
    fn a_linked_view_changes_the_views_it_lists_itself_and_nothing_else() {
        let (_dir, schemas) = schemas();
        let written = |source: &str, tab: Option<usize>, change: Value| {
            let change: ViewBlockChange = serde_json::from_value(change).unwrap();
            return in_block(source, tab, &schemas, &change).unwrap();
        };

        // The picker's empty block becomes a linked view of the database picked
        let linked = written(
            "database:",
            None,
            json!({ "database": "Books", "tabs": { "kind": "add", "name": "Table" } }),
        );
        assert_eq!(linked, "database: Books\ntabs:\n  - name: Table");

        // A saved view's settings copied into it
        let copied = written(
            &linked,
            Some(0),
            json!({ "tabs": { "kind": "rename", "name": "Board" }, "patch": { "type": "board" } }),
        );
        assert_eq!(
            copied,
            "database: Books\ntabs:\n  - name: Board\n    type: board"
        );
        let added = written(
            &copied,
            Some(0),
            json!({ "database": "Books", "tabs": { "kind": "add", "name": "List" }, "patch": { "type": "list" } }),
        );
        assert_eq!(
            added,
            "database: Books\ntabs:\n  - name: Board\n    type: board\n  - name: List\n    type: list"
        );
        let duplicated = written(
            &added,
            Some(0),
            json!({ "tabs": { "kind": "duplicate", "name": "Board copy" } }),
        );
        assert_eq!(
            duplicated,
            format!("{added}\n  - name: Board copy\n    type: board")
        );
        assert_eq!(
            written(
                &duplicated,
                Some(2),
                json!({ "tabs": { "kind": "remove" } })
            ),
            added
        );
    }

    #[test]
    fn hiding_the_title_writes_show_title_false_on_the_block_before_its_tabs_and_showing_it_takes_it_out(
    ) {
        let (_dir, schemas) = schemas();
        let source = "database: Books\ntabs:\n  - name: Open\n  - name: Done";
        let hide = ViewBlockChange {
            is_title_hidden: Some(true),
            ..ViewBlockChange::default()
        };
        let show = ViewBlockChange {
            is_title_hidden: Some(false),
            ..ViewBlockChange::default()
        };

        let hidden = in_block(source, Some(1), &schemas, &hide).unwrap();

        assert_eq!(
            hidden,
            "database: Books\nshow_title: false\ntabs:\n  - name: Open\n  - name: Done"
        );
        assert_eq!(in_block(&hidden, Some(1), &schemas, &show).unwrap(), source);
    }
}
