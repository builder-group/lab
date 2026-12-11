//! A page's ` ```kioku.view ` blocks, each showing a database in the page: how the page reads one (`read`), what doesn't
//! fit in it (`read_checked`), and the database's renames: a property's new name, an option's and a row's follow into
//! every block that shows the database, as they follow into its `database.yaml`'s views (`property_rename`,
//! `option_rename`, `row_rename`).
//!
//! Blocks are found by `kioku_markdown`, also inside lists and quotes, and only the lines of the names renamed
//! change, each keeping its quotes, comment and its container's prefix.

use super::definition::{self, problem, DatabaseView, Diagnostic, DiagnosticKind};
use super::option_rename;
use super::property_rename;
use super::row_rename;
use super::scalars::{self, Scalar, Seg};
use super::schema::Schemas;
use kioku_format::database::{VIEW_BLOCK_KEYS, VIEW_KEYS};
use kioku_format::views::is_view_block;
use kioku_format::yaml;
use kioku_markdown::{walk, BlockKind};
use serde::Serialize;
use serde_json::Value;
use yaml_rust2::yaml::Hash;
use yaml_rust2::{Yaml, YamlLoader};

/// A view block, one of two things
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum ViewBlock {
    /// An inline database: the database itself, with its own views
    Database {
        /// `database:`, its folder, or its folder's name; `None` for a block that says neither kind
        database: Option<String>,
        /// `show_title: false`, which hides the database's name over the block
        #[serde(rename = "isTitleHidden")]
        is_title_hidden: bool,
        /// What doesn't read in the block
        diagnostics: Vec<Diagnostic>,
    },
    /// A linked view: views of the block's own, each naming its database
    Views {
        views: Vec<DatabaseView>,
        /// `show_title: false`, which hides the shown view's database's name over the block
        #[serde(rename = "isTitleHidden")]
        is_title_hidden: bool,
        /// What doesn't read in the block and its views
        diagnostics: Vec<Diagnostic>,
    },
}

impl ViewBlock {
    /// What doesn't read, or, of one `read_checked`, doesn't fit the databases
    pub fn diagnostics(&self) -> &[Diagnostic] {
        return match self {
            ViewBlock::Database { diagnostics, .. } | ViewBlock::Views { diagnostics, .. } => {
                diagnostics
            }
        };
    }
}

/// A view block's YAML as the page shows it. YAML that doesn't read as a mapping, such as a block halfway through a
/// hand edit, reads as a block that shows no database.
pub fn read(source: &str) -> ViewBlock {
    return read_against(source, None);
}

/// `read`, with what doesn't fit the workspace's databases among its diagnostics, as a `database.yaml`'s views are
/// checked (`definition::check_view`)
pub fn read_checked(source: &str, schemas: &Schemas) -> ViewBlock {
    return read_against(source, Some(schemas));
}

/// Checks a view block's YAML. `kioku mcp` refuses a block with a problem, with this message.
pub fn check(schemas: &Schemas, source: &str) -> Result<(), String> {
    let read = read_checked(source, schemas);
    let problem = read.diagnostics().iter().find(|d| d.kind.is_problem());
    return match problem {
        Some(problem) => Err(definition::refusal("the ```kioku.view block", problem)),
        None => Ok(()),
    };
}

fn read_against(source: &str, schemas: Option<&Schemas>) -> ViewBlock {
    let doc = YamlLoader::load_from_str(source)
        .ok()
        .and_then(|docs| docs.into_iter().next())
        .unwrap_or(Yaml::Null);
    let json = yaml::to_json(source).unwrap_or_default();
    let empty = Hash::new();
    let keys = doc.as_hash().unwrap_or(&empty);
    let mut diagnostics = check_keys(keys);
    let is_title_hidden = json["show_title"] == Value::Bool(false);
    let mut say = |message: String| diagnostics.push(problem(DiagnosticKind::View, message));
    if !keys.contains_key(&Yaml::String("views".to_string())) {
        let database = definition::json_text(&json["database"]);
        match &database {
            None => say(
                "A view block names its database, `database:`, or lists views of its own, `views:`"
                    .to_string(),
            ),
            Some(name) if schemas.is_some_and(|s| s.find_folder(name).is_none()) => {
                say(no_database(name));
            }
            Some(_) => {}
        }
        return ViewBlock::Database {
            database,
            is_title_hidden,
            diagnostics,
        };
    }
    if !json["database"].is_null() {
        say("This block lists `views:`, so its own `database:` isn't used".to_string());
    }
    let read = definition::read_views(&doc["views"], &json["views"], &["database"]);
    if read.views.is_empty() && read.diagnostics.is_empty() {
        say("This block's `views:` lists no view".to_string());
    }
    diagnostics.extend(read.diagnostics);
    for (view, (name, written)) in read.views.iter().zip(&read.written) {
        let of_view = |message: String| Diagnostic {
            kind: DiagnosticKind::View,
            view: Some(name.clone()),
            message,
        };
        let Some(database) = &view.database else {
            diagnostics.push(of_view(
                "This view doesn't name its database, `database:`".to_string(),
            ));
            continue;
        };
        let Some(schemas) = schemas else {
            continue;
        };
        let Some(folder) = schemas.find_folder(database) else {
            diagnostics.push(of_view(no_database(database)));
            continue;
        };
        let schema = schemas.get(&folder).cloned().unwrap_or_default();
        diagnostics.extend(definition::check_view(
            &folder, &schema, schemas, name, written,
        ));
    }
    return ViewBlock::Views {
        views: read.views,
        is_title_hidden,
        diagnostics,
    };
}

/// What doesn't read among a block's own keys. One of a view is a problem, since the block shows without it.
fn check_keys(keys: &Hash) -> Vec<Diagnostic> {
    let mut diagnostics = Vec::new();
    let title = keys.get(&Yaml::String("show_title".to_string()));
    if !matches!(title, None | Some(Yaml::Null | Yaml::Boolean(_))) {
        let message = "`show_title` is true or false".to_string();
        diagnostics.push(problem(DiagnosticKind::View, message));
    }
    let of_views = keys
        .keys()
        .filter_map(Yaml::as_str)
        .filter(|key| VIEW_KEYS.contains(key));
    diagnostics.extend(of_views.map(|key| {
        let message = format!("`{key}:` is a view's, under `views:`, so this block doesn't use it");
        return problem(DiagnosticKind::View, message);
    }));
    let known: Vec<&str> = VIEW_BLOCK_KEYS.iter().chain(VIEW_KEYS).copied().collect();
    definition::unknown_keys(keys, &known, "this view block", &mut diagnostics);
    return diagnostics;
}

fn no_database(name: &str) -> String {
    return format!(
        "There is no database {name:?}, or more than one. Name it by its folder's path."
    );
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

/// The page's text with the row of `database` in the file `from` named by its file's new name, `to`, in the dragged
/// orders of its view blocks, `None` where none names it
pub fn rename_row(
    text: &str,
    schemas: &Schemas,
    database: &str,
    from: &str,
    to: &str,
) -> Option<String> {
    let edited = edit_blocks(text, |yaml, doc| {
        let edits = scalars::scalars(yaml)?
            .into_iter()
            .filter(|scalar| {
                return shown_view(doc, schemas, &scalar.path).is_some_and(|(folder, view)| {
                    folder == database && row_rename::names_row(scalar, view, from)
                });
            })
            .map(|scalar| (scalar, to.to_string()))
            .collect::<Vec<(Scalar, String)>>();
        return Ok(edits);
    });
    return edited.ok().flatten();
}

/// Whether the page has a view block, cheaply, before it is read for one
pub fn has_view_blocks(text: &str) -> bool {
    return text.contains("kioku.view");
}

/// The database a scalar at `path` of a block's YAML, `doc`, is in the view of, by its folder, with its path from
/// that view, one of a linked view's `views:`. `None` elsewhere and for a database no folder or more than one fits.
fn shown_view<'p>(doc: &Value, schemas: &Schemas, path: &'p [Seg]) -> Option<(String, &'p [Seg])> {
    let [Seg::Key(views), Seg::Index(i), rest @ ..] = path else {
        return None;
    };
    if views != "views" {
        return None;
    }
    let name = definition::json_text(&doc["views"][*i]["database"])?;
    return Some((schemas.find_folder(&name)?, rest));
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
        if !is_view_block(name) {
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
    use crate::modules::pages::links;
    use crate::modules::testing;

    fn schemas() -> (tempfile::TempDir, Schemas) {
        let (dir, root) = testing::workspace();
        let text = "properties:\n  - { name: Status, type: select, options: [Reading, Done] }\n  - { name: Rating, type: number }\n";
        testing::write_text(root, "reading-list/database.yaml".into(), text.into()).unwrap();
        let schemas = Schemas::load(dir.path()).unwrap();
        return (dir, schemas);
    }

    fn messages(source: &str) -> Vec<(Option<String>, String)> {
        let (_dir, schemas) = schemas();
        return read_checked(source, &schemas)
            .diagnostics()
            .iter()
            .map(|d| (d.view.clone(), d.message.clone()))
            .collect();
    }

    #[test]
    fn a_block_is_the_database_or_views_of_its_own() {
        assert_eq!(
            read("database: reading-list\nshow_title: false\n"),
            ViewBlock::Database {
                database: Some("reading-list".into()),
                is_title_hidden: true,
                diagnostics: vec![],
            }
        );
        let block = read("views:\n  - name: Open\n    database: reading-list\n    type: board\n    limit: 25\n  - name: Open\n    database: 2026\n");
        let ViewBlock::Views {
            views, diagnostics, ..
        } = block
        else {
            panic!("It lists views");
        };
        let names: Vec<_> = views
            .iter()
            .map(|v| (v.name.as_str(), v.database.as_deref(), v.limit))
            .collect();
        assert_eq!(
            names,
            [
                ("Open", Some("reading-list"), Some(25)),
                ("Open 2", Some("2026"), None)
            ]
        );
        assert!(diagnostics.is_empty());
    }

    #[test]
    fn a_block_says_what_it_lacks_and_never_guesses() {
        let of_block = |source: &str| {
            let said = messages(source);
            assert_eq!(said.len(), 1, "{source}: {said:?}");
            assert!(said[0].0.is_none());
            return said[0].1.clone();
        };
        for neither in ["", "database:\n", "database: [unclosed", "reading-list"] {
            assert!(
                of_block(neither).contains("names its database"),
                "{neither}"
            );
        }
        assert!(of_block("database: shelf\n").contains("no database \"shelf\""));
        assert!(of_block("views: []\n").contains("lists no view"));
        let both = "database: reading-list\nviews:\n  - name: Open\n    database: reading-list\n";
        assert!(of_block(both).contains("isn't used"));
        assert!(matches!(read(both), ViewBlock::Views { .. }));
        // A view's keys go in a view
        assert!(of_block("database: reading-list\nlimit: 5\n").contains("`limit:` is a view's"));

        let of_view = messages("views:\n  - name: Open\n  - name: Gone\n    database: shelf\n");
        assert_eq!(of_view[0].0.as_deref(), Some("Open"));
        assert!(of_view[0].1.contains("doesn't name its database"));
        assert_eq!(of_view[1].0.as_deref(), Some("Gone"));
        assert!(of_view[1].1.contains("no database \"shelf\""));
    }

    #[test]
    fn a_linked_views_view_is_checked_as_a_databases_own_is() {
        let view = |keys: &str| {
            messages(&format!(
                "views:\n  - name: Open\n    database: reading-list\n    {keys}\n"
            ))
        };
        for (keys, says) in [
            ("group_by: Shelf", "no property \"Shelf\""),
            ("type: calendar", "the layout calendar"),
            ("limit: lots", "`limit` is how many"),
            ("zoom: 3", "doesn't read the key `zoom`"),
        ] {
            let said = view(keys);
            assert_eq!(said.len(), 1, "{keys}: {said:?}");
            assert_eq!(said[0].0.as_deref(), Some("Open"));
            assert!(said[0].1.contains(says), "{keys}: {said:?}");
        }
        assert!(view("sort: [{ property: Rating, direction: descending }]").is_empty());
        let (_dir, schemas) = schemas();
        assert_eq!(check(&schemas, "database: reading-list\nzoom: 3\n"), Ok(()));
        assert!(check(&schemas, "database: shelf\n").is_err());
    }

    #[test]
    fn a_renamed_property_follows_into_the_views_of_its_database_and_no_others() {
        let page = "# Books\n\n> ```kioku.view@1\n> views:\n>   - name: Best\n>     database: reading-list\n>     sort:\n>       - { property: Rating, direction: descending } # best first\n> ```\n\n```kioku.view@1\nviews:\n  - database: elsewhere\n    columns: [Rating]\n```\n";

        let (_dir, schemas) = schemas();
        let renamed = rename_property(page, &schemas, "reading-list", "Rating", "Stars")
            .unwrap()
            .unwrap();

        assert_eq!(
            renamed,
            page.replace("{ property: Rating,", "{ property: Stars,")
        );
    }

    #[test]
    fn a_block_of_a_version_kioku_doesnt_know_is_left_as_it_is() {
        let page =
            "```kioku.view@2\nviews:\n  - database: reading-list\n    columns: [Rating]\n```\n";

        let (_dir, schemas) = schemas();
        let renamed = rename_property(page, &schemas, "reading-list", "Rating", "Stars").unwrap();

        assert_eq!(renamed, None);
        let moved = links::rewrite_view_databases(page, &|_| Some("Shelf".to_string()));
        assert_eq!(moved, None);
    }

    #[test]
    fn a_renamed_option_follows_into_a_views_filters_and_hidden_groups() {
        let page = "```kioku.view@1\nviews:\n  - name: Open\n    database: reading-list\n    filter:\n      - { property: Status, is: Reading }\n    group_by: { property: Status, hide: [Reading] }\n```\n";

        let (_dir, schemas) = schemas();
        let rename = |property: &str| {
            rename_option(
                page,
                &schemas,
                "reading-list",
                property,
                "Reading",
                "Started",
            )
            .unwrap()
        };

        assert_eq!(
            rename("Status").unwrap(),
            page.replace("is: Reading", "is: Started")
                .replace("[Reading]", "[Started]")
        );
        assert_eq!(rename("Rating"), None);
    }
}
