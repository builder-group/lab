//! A page's ` ```kioku-view ` block edited as the view it shows: which database and saved view, and the block's own
//! settings, its filters added to the view's and a layout, sort, grouping, columns, order and widths replacing the
//! view's. A setting is written in the words `database.yaml`'s views use (`views::write_patch`), and the block's YAML
//! changes only in the lines of what changes (`lines::rewrite`), keeping its comments and the keys Kioku doesn't read.
//! A view an embed shows is edited in its original's page by its anchor (`in_page`), where its fence is.

use super::views::{self, ViewPatch};
use super::{lines, set_key, string, word};
use crate::modules::database::definition;
use crate::modules::database::schema::Schemas;
use kioku_format::yaml;
use kioku_markdown::BlockKind;
use serde::{Deserialize, Deserializer};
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
    /// Turns the saved view's grouping off, `group_by: none`
    #[serde(default)]
    #[specta(optional)]
    pub is_ungrouped: bool,
    /// Hides or shows the database's name over the block, `show_title: false`, the block's own also with tabs
    #[serde(default)]
    #[specta(optional)]
    pub is_title_hidden: Option<bool>,
    /// The block's own settings by the names `read_database` gives a view's. Its layout is written whatever it is,
    /// since a table can replace a saved board.
    #[serde(default)]
    #[specta(optional)]
    pub patch: ViewPatch,
}

fn some<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> Result<Option<T>, D::Error> {
    return T::deserialize(d).map(Some);
}

/// The keys of a block in the order a new one is put among them
const BLOCK_ORDER: &[&str] = &[
    "database",
    "view",
    "name",
    "type",
    "filter",
    "sort",
    "group_by",
    "sub_group",
    "columns",
    "order",
    "widths",
    "limit",
    "show_title",
    "tabs",
];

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
        Some((Yaml::Hash(doc), json)) => (doc, json, source),
        Some((Yaml::Null, json)) => (Hash::new(), json, source),
        _ if tab.is_none() => (Hash::new(), serde_json::Value::Null, ""),
        _ => {
            return Err(
                "This view block's settings can't be read. Fix them in Markdown.".to_string(),
            )
        }
    };
    let shown = |item: &serde_json::Value| item["database"].as_str().map(str::to_string);
    let (item, item_json) = match tab {
        None => (&mut doc, &json),
        Some(i) => {
            let Some(Yaml::Array(tabs)) = doc.get_mut(&string("tabs")) else {
                return Err("This view block has no tabs.".to_string());
            };
            let Some(Yaml::Hash(item)) = tabs.get_mut(i) else {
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
    if let Some(database) = &change.database {
        set_key(item, "database", Some(string(database)), BLOCK_ORDER);
    }
    if let Some(view) = &change.view {
        set_key(item, "view", view.as_deref().map(string), BLOCK_ORDER);
    }
    if let Some(kind) = &change.patch.kind {
        set_key(item, "type", kind.map(word), BLOCK_ORDER);
    }
    let own = definition::read_view(item_json, "");
    let patch = ViewPatch {
        kind: None,
        ..change.patch.clone()
    };
    views::write_patch(item, &own, &patch, &folder, schemas, true);
    if change.is_ungrouped {
        set_key(item, "group_by", Some(string("none")), BLOCK_ORDER);
    }
    if let Some(limit) = change.limit {
        set_key(
            item,
            "limit",
            limit.map(|n| Yaml::Integer(i64::from(n))),
            BLOCK_ORDER,
        );
    }
    if let Some(hidden) = change.is_title_hidden {
        let value = hidden.then_some(Yaml::Boolean(false));
        set_key(&mut doc, "show_title", value, BLOCK_ORDER);
    }
    let written = lines::rewrite(base, &Yaml::Hash(doc))?;
    // A fence's text has no final line ending
    return Ok(written.trim_end().to_string());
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
            |block| matches!(&block.kind, BlockKind::FencedBlock { name, .. } if name == "view"),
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
    use crate::modules::database::definition::{ViewFilter, ViewSort, ViewType};
    use crate::modules::database::query::FilterOp;
    use crate::modules::testing;
    use serde_json::json;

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
        let source = "database: Books # the shelf\nview: All\nsort:\n  - { property: Read, order: descending }";
        let change = ViewBlockChange {
            patch: ViewPatch {
                kind: Some(Some(ViewType::Table)),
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
            "database: Books # the shelf\nview: All\ntype: table\nfilter:\n  - property: Read\n    after: today\nsort:\n  - { property: Read, order: descending }"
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
                    descending: false,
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
            "database: Books\ntabs:\n  - name: Open\n  - name: Done\n    sort:\n      - property: Status\n        order: ascending"
        );
        assert_eq!(
            in_block("database: [Bo", None, &schemas, &fresh).unwrap(),
            "database: Books"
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
