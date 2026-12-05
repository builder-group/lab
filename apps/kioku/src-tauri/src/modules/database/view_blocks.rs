//! A page's ` ```kioku-view ` blocks, each a view of a database shown in the page: how the page reads one
//! (`read`), and the database's renames: a property's new name and an option's follow into every block that shows
//! the database, as they follow into its `database.yaml`'s views (`property_rename`, `option_rename`).
//!
//! A block is the view at its top level, or with `tabs:`, each tab is one, of its own `database:` or the block's.
//! Blocks are found by `kioku_markdown`, also inside lists and quotes, and only the lines of the names renamed
//! change, each keeping its quotes, comment and its container's prefix.

use super::definition::{self, FilterGroup, ViewFilter, ViewGroupBy, ViewSort, ViewType};
use super::option_rename;
use super::property_rename;
use super::scalars::{self, Scalar, Seg};
use super::schema::Schemas;
use kioku_format::yaml;
use kioku_markdown::{walk, BlockKind};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashSet};

/// A view block as the page shows it: the block read as one view, and its tabs when it has `tabs:`
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ViewBlock {
    pub view: BlockView,
    /// The tabs of a block with `tabs:`, like a Notion linked view's; `None` for a block of one view
    #[specta(optional)]
    pub tabs: Option<Vec<BlockTab>>,
    /// `show_title: false`, which hides the database's name over the block, also with tabs
    pub is_title_hidden: bool,
}

/// A tab of a block with `tabs:`: its label and the view it shows
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
pub struct BlockTab {
    /// `name:`, else its view's name, else its database's; two tabs of one name are told apart with ` 2`, since the
    /// view bar picks tabs by name
    pub name: String,
    pub view: BlockView,
}

/// One view of a block: the database and saved view it shows, and what the block sets itself, read as
/// `definition::read_view` reads a saved view. Its filters are added to the saved view's, and the rest replaces the
/// saved view's where it is set.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BlockView {
    /// `database:`, the database's folder, or its name when only one database has it
    pub database: Option<String>,
    /// `view:`, a saved view's name; all rows without one
    pub view: Option<String>,
    #[serde(rename = "type")]
    #[specta(optional)]
    pub kind: Option<ViewType>,
    pub filters: Vec<ViewFilter>,
    #[specta(optional)]
    pub groups: Option<Vec<FilterGroup>>,
    #[specta(optional)]
    pub sorts: Option<Vec<ViewSort>>,
    #[specta(optional)]
    pub group_by: Option<ViewGroupBy>,
    /// `group_by: none`, which turns the saved view's grouping off, its sub-groups too
    pub is_ungrouped: bool,
    #[specta(optional)]
    pub sub_group: Option<ViewGroupBy>,
    #[specta(optional)]
    pub columns: Option<Vec<String>>,
    #[specta(optional)]
    pub order: Option<Vec<String>>,
    /// Columns dragged to a width of their own, in px by property name
    #[specta(optional)]
    pub widths: Option<BTreeMap<String, u32>>,
    /// `limit:`, the rows shown before "Load more"; the page's default when missing
    #[specta(optional)]
    pub limit: Option<u32>,
}

/// A view block's YAML as the page shows it. YAML that doesn't read as a mapping, such as a block halfway through a
/// hand edit, reads as a block naming no database, which shows the database picker.
pub fn read(source: &str) -> ViewBlock {
    let block = match yaml::to_json(source) {
        Ok(Value::Object(block)) => block,
        _ => Map::new(),
    };
    let tabs = match block.get("tabs") {
        Some(Value::Array(tabs)) => Some(read_tabs(&block, tabs)),
        _ => None,
    };
    return ViewBlock {
        view: read_one(&block),
        tabs,
        is_title_hidden: block.get("show_title") == Some(&Value::Bool(false)),
    };
}

/// Each tab, with the block's `database:` unless it names its own
fn read_tabs(block: &Map<String, Value>, tabs: &[Value]) -> Vec<BlockTab> {
    let mut taken = HashSet::new();
    return tabs
        .iter()
        .map(|tab| {
            let mut tab = tab.as_object().cloned().unwrap_or_default();
            if tab.get("database").is_none_or(Value::is_null) {
                if let Some(database) = block.get("database") {
                    tab.insert("database".to_string(), database.clone());
                }
            }
            let view = read_one(&tab);
            let base = tab
                .get("name")
                .and_then(definition::json_text)
                .or_else(|| view.view.clone())
                .or_else(|| {
                    let database = view.database.as_deref()?;
                    return Some(kioku_format::names::name_of(database).to_string());
                })
                .unwrap_or_else(|| "View".to_string());
            let mut name = base.clone();
            let mut n = 2;
            while !taken.insert(name.clone()) {
                name = format!("{base} {n}");
                n += 1;
            }
            return BlockTab { name, view };
        })
        .collect();
}

fn read_one(block: &Map<String, Value>) -> BlockView {
    let text = |key: &str| block.get(key).and_then(definition::json_text);
    let read = definition::read_view(&Value::Object(block.clone()), "");
    let sorts = matches!(block.get("sort"), Some(Value::Array(_))).then_some(read.sorts);
    let limit = block
        .get("limit")
        .and_then(Value::as_u64)
        .and_then(|limit| u32::try_from(limit).ok())
        .filter(|limit| *limit > 0);
    return BlockView {
        database: text("database"),
        view: text("view"),
        kind: read.kind,
        filters: read.filters,
        groups: read.groups,
        sorts,
        group_by: read.group_by,
        is_ungrouped: block.get("group_by").and_then(Value::as_str) == Some("none"),
        sub_group: read.sub_group,
        columns: read.columns,
        order: read.order,
        widths: read.widths,
        limit,
    };
}

/// The page's text with each view block of `database` naming the property `from` naming `to`, `None` where none
/// does. Fails when a block names it in YAML that can't be changed line by line.
pub fn rename_property(
    text: &str,
    schemas: &Schemas,
    database: &str,
    from: &str,
    to: &str,
) -> Result<Option<String>, String> {
    return edit_blocks(text, |yaml, doc| {
        let edits = scalars::scalars(yaml)?
            .into_iter()
            .filter(|scalar| scalar.value == from)
            .filter(|scalar| {
                return shown_view(doc, schemas, &scalar.path).is_some_and(|(folder, view)| {
                    folder == database && property_rename::is_view_name(view, scalar.is_key)
                });
            })
            .map(|scalar| (scalar, to.to_string()))
            .collect::<Vec<(Scalar, String)>>();
        return Ok(edits);
    });
}

/// The page's text with each view block of `database` naming the option `from` of `property`, in a filter on it or
/// a group its grouping hides, naming `to`, `None` where none does
pub fn rename_option(
    text: &str,
    schemas: &Schemas,
    database: &str,
    property: &str,
    from: &str,
    to: &str,
) -> Result<Option<String>, String> {
    return edit_blocks(text, |yaml, doc| {
        let edits = scalars::scalars(yaml)?
            .into_iter()
            .filter(|scalar| !scalar.is_key && scalar.value == from)
            .filter(|scalar| {
                let Some((folder, view)) = shown_view(doc, schemas, &scalar.path) else {
                    return false;
                };
                let at = scalar.path.len() - view.len();
                return folder == database
                    && option_rename::names_view_option(
                        doc_at(doc, &scalar.path[..at]),
                        view,
                        property,
                    );
            })
            .map(|scalar| (scalar, to.to_string()))
            .collect::<Vec<(Scalar, String)>>();
        return Ok(edits);
    });
}

/// Whether the page has a view block, cheaply, before it is read for one
pub fn has_view_blocks(text: &str) -> bool {
    return text.contains("kioku-view");
}

/// The database a scalar at `path` of a block's YAML, `doc`, is in the view of, by its folder, with its path from
/// that view: the block's own view, or a tab's of `tabs:`. `None` for the block's `tabs:` key and a database no
/// folder or more than one fits.
fn shown_view<'p>(doc: &Value, schemas: &Schemas, path: &'p [Seg]) -> Option<(String, &'p [Seg])> {
    let named = |view: &Value| definition::json_text(&view["database"]);
    let (name, view) = match path {
        [Seg::Key(tabs), Seg::Index(i), rest @ ..] if tabs == "tabs" => {
            (named(&doc["tabs"][*i]).or_else(|| named(doc))?, rest)
        }
        [Seg::Key(tabs), ..] if tabs == "tabs" => return None,
        rest => (named(doc)?, rest),
    };
    return Some((schemas.find_folder(&name)?, view));
}

fn doc_at<'a>(doc: &'a Value, path: &[Seg]) -> &'a Value {
    return path.iter().fold(doc, |node, seg| match seg {
        Seg::Key(key) => &node[key.as_str()],
        Seg::Index(i) => &node[*i],
    });
}

/// The page's text with each view block's YAML given the new values `edits` picks for its scalars, `None` when no
/// block changed. A block that doesn't read as YAML is left as it is.
fn edit_blocks(
    text: &str,
    mut edits: impl FnMut(&str, &Value) -> Result<Vec<(Scalar, String)>, String>,
) -> Result<Option<String>, String> {
    let document = kioku_markdown::parse(text);
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    for block in walk(&document.blocks) {
        let BlockKind::FencedBlock {
            name,
            source,
            text: yaml,
            ..
        } = &block.kind
        else {
            continue;
        };
        if name != "view" {
            continue;
        }
        let Ok(doc) = yaml::to_json(yaml) else {
            continue;
        };
        let changes = edits(yaml, &doc)?;
        if changes.is_empty() {
            continue;
        }
        let next = scalars::rewrite(yaml, &doc, &changes)?
            .ok_or_else(|| "A view block can't be changed line by line here.".to_string())?;
        let lines = text[source.start..source.end].split_inclusive('\n');
        let (old, new) = (yaml.split_inclusive('\n'), next.split_inclusive('\n'));
        if old.clone().count() != new.clone().count() {
            return Err("A view block can't be changed line by line here.".to_string());
        }
        // Each line keeps its container's prefix, `> ` or a list item's indent
        let mut at = source.start;
        for ((line, old_line), new_line) in lines.zip(old).zip(new) {
            let start = at;
            at += line.len();
            if old_line == new_line {
                continue;
            }
            let content = line.trim_end_matches(['\n', '\r']);
            let old_content = old_line.trim_end_matches(['\n', '\r']);
            let prefix = content
                .strip_suffix(old_content)
                .ok_or_else(|| "A view block can't be changed line by line here.".to_string())?;
            out.push_str(&text[copied..start + prefix.len()]);
            out.push_str(new_line.trim_end_matches(['\n', '\r']));
            copied = start + content.len();
        }
    }
    if copied == 0 {
        return Ok(None);
    }
    out.push_str(&text[copied..]);
    return Ok(Some(out));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing;

    fn schemas() -> (tempfile::TempDir, Schemas) {
        let (dir, root) = testing::workspace();
        let text = "properties:\n  - { name: Status, type: select, options: [Reading, Done] }\n  - { name: Rating, type: number }\n";
        testing::write_text(root, "Reading list/database.yaml".into(), text.into()).unwrap();
        let schemas = Schemas::load(dir.path()).unwrap();
        return (dir, schemas);
    }

    #[test]
    fn a_block_reads_its_own_settings_over_the_saved_view() {
        let source = "database: Reading list\nview: Open\nfilter:\n  - { property: Week, contains: $this }\n  - any:\n      - { property: Status, is_empty: false }\nsort:\n  - { property: Rating, order: descending }\ngroup_by: none\nwidths: { Name: 240, Notes: wide, Status: 99.5 }\nlimit: 10\n";

        let block = read(source);

        assert_eq!(block.tabs, None);
        let view = block.view;
        assert_eq!(view.database.as_deref(), Some("Reading list"));
        assert_eq!(view.view.as_deref(), Some("Open"));
        assert_eq!(view.filters.len(), 1);
        assert_eq!(view.filters[0].value, Value::String("$this".into()));
        // `is_empty: false` reads as "is not empty"
        assert_eq!(
            serde_json::to_value(view.groups.unwrap()).unwrap(),
            serde_json::json!([{ "any": [{ "property": "Status", "op": "is_not_empty", "value": null }] }])
        );
        assert!(view.sorts.unwrap()[0].descending);
        // `group_by: none` turns the saved view's grouping off, and only whole px are widths
        assert!(view.is_ungrouped);
        assert_eq!(view.group_by, None);
        assert_eq!(
            view.widths,
            Some(BTreeMap::from([("Name".to_string(), 240)]))
        );
        assert_eq!(view.limit, Some(10));
        assert!(!block.is_title_hidden);
    }

    #[test]
    fn a_block_hides_its_title_only_for_show_title_false_also_with_tabs() {
        let (_dir, schemas) = schemas();
        let hidden = "database: Reading list\nshow_title: false\n";
        assert_eq!(definition::check_block(&schemas, hidden), Ok(()));
        assert!(definition::check_block(
            &schemas,
            "database: Reading list\nshow_title: off please\n"
        )
        .is_err());
        assert!(definition::check_block(
            &schemas,
            "database: Reading list\ntabs:\n  - name: All\n    show_title: false\n"
        )
        .is_err());
        assert!(read(hidden).is_title_hidden);
        assert!(read("database: Books\nshow_title: false\ntabs:\n  - name: All\n").is_title_hidden);
        assert!(!read("database: Books\nshow_title: true\n").is_title_hidden);
        assert!(!read("database: Books\nshow_title: no\n").is_title_hidden);
    }

    #[test]
    fn a_block_without_settings_of_its_own_leaves_the_saved_views_and_a_broken_one_names_no_database(
    ) {
        let view = read("database: Actions\ngroup_by: Status\nlimit: lots\n").view;
        assert_eq!(view.sorts, None);
        assert_eq!(view.limit, None);
        assert_eq!(view.group_by.unwrap().property, "Status");

        assert_eq!(read("database: [unclosed").view.database, None);
        assert_eq!(read("").view.database, None);
    }

    #[test]
    fn a_blocks_tabs_take_its_database_and_are_named_apart() {
        let block = read("database: Actions\ntabs:\n  - name: Open\n    view: Open\n  - view: Open\n  - database: Media/Books\n  - name: Open\n");

        let tabs = block.tabs.unwrap();
        let names: Vec<&str> = tabs.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, ["Open", "Open 2", "Books", "Open 3"]);
        assert_eq!(tabs[0].view.database.as_deref(), Some("Actions"));
        assert_eq!(tabs[2].view.database.as_deref(), Some("Media/Books"));
        assert_eq!(read("database: Actions\nview: Open\n").tabs, None);
    }

    #[test]
    fn names_written_plain_as_numbers_read_as_their_text() {
        let (dir, root) = testing::workspace();
        let text = "properties:\n  - { name: Rating, type: number }\nviews:\n  - name: 2027\n";
        testing::write_text(root, "2026/database.yaml".into(), text.into()).unwrap();
        let schemas = Schemas::load(dir.path()).unwrap();
        let block =
            "database: 2026\nview: 2027\nsort:\n  - { property: Rating, order: descending }\n";

        let view = read(block).view;
        assert_eq!(view.database.as_deref(), Some("2026"));
        assert_eq!(view.view.as_deref(), Some("2027"));
        let tabs = read("database: 2026\ntabs:\n  - name: 2028\n")
            .tabs
            .unwrap();
        assert_eq!(tabs[0].name, "2028");
        assert_eq!(definition::check_block(&schemas, block), Ok(()));
        let page = format!("```kioku-view\n{block}```\n");
        let renamed = rename_property(&page, &schemas, "2026", "Rating", "Stars")
            .unwrap()
            .unwrap();
        assert_eq!(renamed, page.replace("property: Rating", "property: Stars"));
    }

    #[test]
    fn a_renamed_property_follows_into_the_blocks_that_show_its_database_and_no_others() {
        let page = "# Books\n\n> ```kioku-view\n> database: Reading list\n> sort:\n>   - { property: Rating, order: descending } # best first\n> ```\n\n```kioku-view\ndatabase: Elsewhere\ncolumns: [Rating]\n```\n";

        let (_dir, schemas) = schemas();
        let renamed = rename_property(page, &schemas, "Reading list", "Rating", "Stars")
            .unwrap()
            .unwrap();

        assert_eq!(
            renamed,
            page.replace("{ property: Rating,", "{ property: Stars,")
        );
    }

    #[test]
    fn a_renamed_option_follows_into_a_tabs_filters_and_hidden_groups() {
        let page = "```kioku-view\ndatabase: Reading list\ntabs:\n  - name: Open\n    filter:\n      - { property: Status, is: Reading }\n    group_by: { property: Status, hidden: [Reading] }\n```\n";

        let (_dir, schemas) = schemas();
        let renamed = rename_option(
            page,
            &schemas,
            "Reading list",
            "Status",
            "Reading",
            "Started",
        )
        .unwrap()
        .unwrap();

        assert_eq!(
            renamed,
            page.replace("is: Reading", "is: Started")
                .replace("[Reading]", "[Started]")
        );
        assert_eq!(
            rename_option(
                page,
                &schemas,
                "Reading list",
                "Rating",
                "Reading",
                "Started"
            )
            .unwrap(),
            None
        );
    }
}
