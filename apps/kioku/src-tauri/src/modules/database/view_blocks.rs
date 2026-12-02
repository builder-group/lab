//! A page's ` ```kioku-view ` blocks, each a view of a database shown in the page, for the database's renames: a
//! property's new name and an option's follow into every block that shows the database, as they follow into its
//! `database.yaml`'s views (`property_rename`, `option_rename`).
//!
//! A block is the view at its top level, or with `tabs:`, each tab is one, of its own `database:` or the block's.
//! Blocks are found by `kioku_markdown`, also inside lists and quotes, and only the lines of the names renamed
//! change, each keeping its quotes, comment and its container's prefix.

use super::option_rename;
use super::property_rename;
use super::scalars::{self, Scalar, Seg};
use super::schema::Schemas;
use kioku_format::yaml;
use kioku_markdown::{walk, BlockKind};
use serde_json::Value;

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
    let named = |view: &Value| view["database"].as_str().map(str::to_string);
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
