//! A page's ` ```kioku.view ` block edited, by the kinds of block it is (`view_blocks::ViewBlock`): the database an
//! inline database shows, and a linked view's list of views, which is edited as `database.yaml`'s is (`views`). The
//! block's YAML changes only in the lines of what changes (`lines::rewrite`), keeping its comments and the keys Kioku
//! doesn't read. A view an embed shows is edited in its original's page by its anchor (`in_page`), where its fence is.

use super::views::{self, Place, ViewPatch};
use super::{lines, set_key, string};
use crate::modules::database::schema::Schemas;
use kioku_format::database::VIEW_BLOCK_KEYS;
use kioku_format::views::is_view_block;
use kioku_format::yaml;
use kioku_markdown::BlockKind;
use serde::Deserialize;
use serde_json::Value;
use yaml_rust2::yaml::Hash;
use yaml_rust2::Yaml;

/// A change of a view block. What changes a linked view's views is named as `DatabaseEdit`'s changes of a database's.
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ViewBlockEdit {
    /// Makes it an inline database, the one at the folder `database`
    SetDatabase { database: String },
    /// Shows or hides the database's name over the block
    ShowTitle {
        #[serde(rename = "isShown")]
        is_shown: bool,
    },
    /// A new view of a linked view at the end named `name`: a copy of its view `like` when given, with `patch` set. The
    /// first one makes a block that shows nothing yet a linked view.
    AddView {
        name: String,
        #[serde(default)]
        #[specta(optional)]
        like: Option<String>,
        #[serde(default)]
        #[specta(optional)]
        patch: ViewPatch,
    },
    /// Sets what `patch` has of a linked view's view, its name and database included, leaving the rest as written
    SetView { name: String, patch: ViewPatch },
    /// Puts a linked view's view before its view `before`, or at the end without one
    MoveView {
        name: String,
        #[serde(default)]
        #[specta(optional)]
        before: Option<String>,
    },
    /// Takes a view out of a linked view; the last one stays
    RemoveView { name: String },
}

/// The new YAML of a view block, `source`, with `edit` made. A block that doesn't read as YAML, as halfway through a
/// hand edit, or that says nothing yet, as the / menu's starts, is written anew.
pub fn in_block(source: &str, schemas: &Schemas, edit: &ViewBlockEdit) -> Result<String, String> {
    let read = lines::read(source).ok().zip(yaml::to_json(source).ok());
    let (mut doc, json, mut base) = match read {
        Some((Yaml::Hash(doc), json)) if !doc.values().all(Yaml::is_null) => (doc, json, source),
        Some((Yaml::Null, json)) => (Hash::new(), json, source),
        _ => (Hash::new(), Value::Null, ""),
    };
    match edit {
        // A block is one kind, so what made it the other goes
        ViewBlockEdit::SetDatabase { database } => {
            if doc.remove(&string("views")).is_some() && doc.is_empty() {
                base = "";
            }
            set_key(
                &mut doc,
                "database",
                Some(string(&schemas.written_folder(database))),
                VIEW_BLOCK_KEYS,
            );
        }
        ViewBlockEdit::ShowTitle { is_shown } => {
            let value = (!is_shown).then_some(Yaml::Boolean(false));
            set_key(&mut doc, "show_title", value, VIEW_BLOCK_KEYS);
        }
        ViewBlockEdit::AddView { name, like, patch } => {
            if doc.remove(&string("database")).is_some() && doc.is_empty() {
                base = "";
            }
            let like = like.as_deref();
            views::add(&mut doc, &json, Place::Block, schemas, name, like, patch)?;
        }
        ViewBlockEdit::SetView { name, patch } => {
            views::set(&mut doc, &json, Place::Block, schemas, name, patch)?;
        }
        ViewBlockEdit::MoveView { name, before } => {
            views::move_to(&mut doc, &json, Place::Block, name, before.as_deref())?;
        }
        ViewBlockEdit::RemoveView { name } => {
            views::remove(&mut doc, &json, Place::Block, name)?;
        }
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
    schemas: &Schemas,
    edit: &ViewBlockEdit,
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
    let written = in_block(source, schemas, edit)?;
    return kioku_markdown::with_fenced_text(text, fence.span, &written).map_err(|e| e.to_string());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing;
    use serde_json::json;

    fn schemas() -> (tempfile::TempDir, Schemas) {
        let (dir, root) = testing::workspace();
        let text = "properties:\n  - { name: Status, type: select, options: [Reading, Done] }\n  - { name: Read, type: date }\n";
        testing::write_text(root, "books/database.yaml".into(), text.into()).unwrap();
        let schemas = Schemas::load(dir.path()).unwrap();
        return (dir, schemas);
    }

    fn written(schemas: &Schemas, source: &str, edit: Value) -> String {
        let edit: ViewBlockEdit = serde_json::from_value(edit).unwrap();
        return in_block(source, schemas, &edit).unwrap();
    }

    #[test]
    fn an_edit_changes_only_the_lines_of_what_it_sets_as_a_databases_own_views_are_written() {
        let (_dir, schemas) = schemas();
        let source = "views:\n  - name: Open\n    database: books # the shelf\n    sort:\n      - { property: Read, direction: descending }\n  - name: Done\n    database: books";
        let patch = json!({
            "type": "board",
            "filters": [{ "property": "Read", "op": "above", "value": "today" }],
            "limit": 25,
        });
        assert_eq!(
            written(&schemas, source, json!({ "kind": "setView", "name": "Open", "patch": patch })),
            "views:\n  - name: Open\n    database: books # the shelf\n    type: board\n    filter:\n      - property: Read\n        after: today\n    sort:\n      - { property: Read, direction: descending }\n    limit: 25\n  - name: Done\n    database: books"
        );
    }

    #[test]
    fn a_block_that_shows_nothing_yet_becomes_either_kind() {
        let (_dir, schemas) = schemas();
        let inline = json!({ "kind": "setDatabase", "database": "books" });
        for blank in ["", "views:", "database: [bo"] {
            assert_eq!(written(&schemas, blank, inline.clone()), "database: books");
        }
        let linked =
            json!({ "kind": "addView", "name": "Table", "patch": { "database": "books" } });
        for blank in ["", "views:", "database: gone"] {
            assert_eq!(
                written(&schemas, blank, linked.clone()),
                "views:\n  - name: Table\n    database: books"
            );
        }
    }

    #[test]
    fn a_linked_views_views_are_added_copied_renamed_and_removed() {
        let (_dir, schemas) = schemas();
        let one = "views:\n  - name: Board\n    database: books\n    type: board";
        let add = json!({
            "kind": "addView", "name": "Plans", "patch": { "database": "plans", "type": "list" },
        });
        let two = written(&schemas, one, add);
        assert_eq!(
            two,
            format!("{one}\n  - name: Plans\n    database: plans\n    type: list")
        );
        let copy = json!({ "kind": "addView", "name": "Board copy", "like": "Board" });
        let three = written(&schemas, &two, copy);
        assert_eq!(
            three,
            format!("{two}\n  - name: Board copy\n    database: books\n    type: board")
        );
        let first = json!({ "kind": "moveView", "name": "Plans", "before": "Board" });
        let last = json!({ "kind": "moveView", "name": "Board" });
        for edit in [first, last] {
            assert_eq!(
                written(&schemas, &two, edit),
                "views:\n  - name: Plans\n    database: plans\n    type: list\n  - name: Board\n    database: books\n    type: board"
            );
        }
        let remove = json!({ "kind": "removeView", "name": "Board copy" });
        assert_eq!(written(&schemas, &three, remove), two);
        let rename = json!({ "kind": "setView", "name": "Board", "patch": { "name": "Shelf" } });
        assert_eq!(
            written(&schemas, one, rename),
            one.replace("name: Board", "name: Shelf")
        );
        let last = ViewBlockEdit::RemoveView {
            name: "Board".into(),
        };
        assert!(in_block(one, &schemas, &last).is_err());
    }

    #[test]
    fn a_database_is_written_by_its_folder_path_however_the_block_named_it() {
        let (dir, root) = testing::workspace();
        testing::write_text(root, "shop/parts/database.yaml".into(), "".into()).unwrap();
        let schemas = Schemas::load(dir.path()).unwrap();
        let inline = json!({ "kind": "setDatabase", "database": "Parts" });
        assert_eq!(written(&schemas, "", inline), "database: shop/parts");
        let one = "views:\n  - name: Board\n    database: parts";
        let copy = json!({ "kind": "addView", "name": "Copy", "like": "Board" });
        assert_eq!(
            written(&schemas, one, copy),
            format!("{one}\n  - name: Copy\n    database: shop/parts")
        );
    }

    #[test]
    fn a_hidden_title_is_show_title_false_in_either_kind() {
        let (_dir, schemas) = schemas();
        let hide = json!({ "kind": "showTitle", "isShown": false });
        let show = json!({ "kind": "showTitle", "isShown": true });
        for (source, hidden) in [
            ("database: books", "database: books\nshow_title: false"),
            (
                "views:\n  - name: Open\n    database: books",
                "show_title: false\nviews:\n  - name: Open\n    database: books",
            ),
        ] {
            assert_eq!(written(&schemas, source, hide.clone()), hidden);
            assert_eq!(written(&schemas, hidden, show.clone()), source);
        }
    }
}
