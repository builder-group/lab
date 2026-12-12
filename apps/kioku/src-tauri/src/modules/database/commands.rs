//! The app's commands for databases: reading their `database.yaml`, querying rows, linking rows through relations,
//! renaming a property or an option in every row, every other edit of a `database.yaml`, and apps' databases: an app
//! block read against the databases it is connected to, and which databases fit an app's templates.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::apps;
use crate::modules::database::compute::Engine;
use crate::modules::database::definition::{self, Database};
use crate::modules::database::edit::{self, DatabaseEdit, DatabaseEdited, ViewBlockEdit};
use crate::modules::database::new_row::{self, NewRowPlace, NewRowValues};
use crate::modules::database::query::{self, RowPage, RowQuery};
use crate::modules::database::row_order::{self, Placement, RowDrop};
use crate::modules::database::schema::{not_a_database, Schemas};
use crate::modules::database::view_blocks::{self, ViewBlock};
use crate::modules::database::view_query::{self, ViewDatabase, ViewQuery, ViewSource};
use crate::modules::files;
use crate::modules::index;
use crate::modules::pages::apply::{self, Author, Base, Done, Op};
use chrono::{Local, NaiveDate};
use kioku_format::apps::{read_block_body, setting_values, AppSetting, AppSettingKind};
use kioku_format::database::PropertyType;
use kioku_format::frontmatter;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

/// The database named by folder path, or by its folder name when only one database has it, as Kioku reads its
/// `database.yaml`: properties, the reverse sides other databases add, views, templates, and in `diagnostics`
/// what doesn't fit. A file is parsed again only once the watcher or its stamp says it changed.
#[tauri::command]
#[specta::specta]
pub fn read_database(root_path: String, database: String) -> Result<Database, KiokuError> {
    let root = root(&root_path)?;
    let schemas = Schemas::load(&root)?;
    let Some(folder) = schemas.find_folder(&database) else {
        return Err(not_a_database(&database));
    };
    let read = schemas
        .definition(&folder)
        .ok_or_else(|| not_a_database(&folder))?;
    return Ok(definition::database(&folder, &read, &schemas));
}

/// The folder of the database each of `names` names, as a view's `database:` names it: its folder's path, or its
/// folder's name when only one database has it, compared as names (`Schemas::find_folder`). `None` where no database
/// or more than one fits.
#[tauri::command]
#[specta::specta]
pub fn find_databases(
    root_path: String,
    names: Vec<String>,
) -> Result<Vec<Option<String>>, KiokuError> {
    let schemas = Schemas::load(&root(&root_path)?)?;
    return Ok(names.iter().map(|name| schemas.find_folder(name)).collect());
}

/// Every database in the workspace, sorted by folder, like `read_database`
#[tauri::command]
#[specta::specta]
pub fn read_databases(root_path: String) -> Result<Vec<Database>, KiokuError> {
    let root = root(&root_path)?;
    let schemas = Schemas::load(&root)?;
    return Ok(schemas
        .folders()
        .into_iter()
        .filter_map(|folder| {
            let read = schemas.definition(&folder)?;
            return Some(definition::database(&folder, &read, &schemas));
        })
        .collect());
}

/// Reads `text` as the `database.yaml` of the database at `database`, a folder, the way the file would read with
/// it: for a version of the file, or one about to be written. Its `diagnostics` are the ones a write of it would
/// be checked by, see `pages::apply`.
#[tauri::command]
#[specta::specta]
pub fn check_database(
    root_path: String,
    database: String,
    text: String,
) -> Result<Database, KiokuError> {
    let root = root(&root_path)?;
    let folder = database.trim_matches('/').to_string();
    let texts = HashMap::from([(folder.clone(), text)]);
    let schemas = Schemas::load_with(&root, &texts)?;
    let read = schemas
        .definition(&folder)
        .ok_or_else(|| not_a_database(&folder))?;
    return Ok(definition::database(&folder, &read, &schemas));
}

/// A relation link between two rows to add or remove, see `link_row`
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LinkRow {
    /// The folder of the database `path` is a row of
    pub database: String,
    /// The row the link is set in
    pub path: String,
    /// A relation of the database, or the reverse side another database adds to it
    pub property: String,
    /// The row it links to
    pub target: String,
    /// Added when true, removed when false
    pub linked: bool,
}

/// Adds or removes a relation link between two rows and returns the file it wrote. On a reverse
/// property the link is written in the other row, which holds the relation, so it is never stored twice; see
/// `Op::Link`.
#[tauri::command]
#[specta::specta]
pub fn link_row(root_path: String, args: LinkRow) -> Result<String, KiokuError> {
    let LinkRow {
        database,
        path,
        property,
        target,
        linked,
    } = args;
    let op = Op::Link {
        database,
        path,
        property,
        target,
        linked,
    };
    return match apply::apply_one(&root(&root_path)?, &Author::You, op)? {
        Done::Rows(mut wrote) if !wrote.is_empty() => Ok(wrote.remove(0)),
        _ => Err(KiokuError::from("The rows weren't linked")),
    };
}

/// Renames the property `from` of `database` to `to` in every row that has it, changing only that key in each, and
/// in every `database.yaml` that names it, its views, rollups and formulas included, all in one op under one lock.
/// It returns the rows it changed; a computed property other than a relation has no values in rows. A name taken
/// already, one naming `from` in a frontmatter that can't be read, or a
/// `database.yaml` that can't be changed line by line refuses the whole rename before any file is written.
#[tauri::command]
#[specta::specta]
pub fn rename_property(
    root_path: String,
    database: String,
    from: String,
    to: String,
) -> Result<Vec<String>, KiokuError> {
    let op = Op::RenameProperty { database, from, to };
    return rows_changed(&root_path, op);
}

/// Renames the option `from` of `property` to `to` in every row of `database` that has it, also as an item of a
/// multi-select list, and in its `database.yaml`: the option itself and its views' filters and hidden groups, in one
/// op like `rename_property`. `None` removes the option, and the property of a row it leaves without a value.
#[tauri::command]
#[specta::specta]
pub fn rename_option(
    root_path: String,
    database: String,
    property: String,
    from: String,
    to: Option<String>,
) -> Result<Vec<String>, KiokuError> {
    let op = Op::RenameOption {
        database,
        property,
        from,
        to,
    };
    return rows_changed(&root_path, op);
}

/// Changes `database`'s `database.yaml` as `edit` says, changing only the lines of what changes, and answers its
/// text before and after, for the window's Undo, with what a removed property left broken. See `database::edit`.
#[tauri::command]
#[specta::specta]
pub fn edit_database(
    root_path: String,
    database: String,
    edit: DatabaseEdit,
) -> Result<DatabaseEdited, KiokuError> {
    let op = Op::EditDatabase {
        database,
        edit: Box::new(edit),
    };
    return match apply::apply_one(&root(&root_path)?, &Author::You, op)? {
        Done::Database(edited) => Ok(edited),
        _ => Err(KiokuError::from("The database wasn't edited")),
    };
}

/// `source`, a page's ` ```kioku.view ` block's YAML, with `edit` made, changing only the lines of what changes. The
/// page's editor writes it into the block, as typing; see `edit::in_block`.
#[tauri::command]
#[specta::specta]
pub fn with_view_block(
    root_path: String,
    source: String,
    edit: ViewBlockEdit,
) -> Result<String, KiokuError> {
    let schemas = Schemas::load(&root(&root_path)?)?;
    return edit::in_block(&source, &schemas, &edit).map_err(KiokuError::invalid);
}

/// Changes a view an embed shows in the page that holds it, `path`: the `view`th view block in page order of the
/// block anchored `anchor`, or of the whole page without one, in `base`, the page's text the embed showed, as
/// `with_view_block` changes a block, merged with the page as it is now. The original holds the view's settings, so
/// the change shows in every page showing it, and in Changes as that page's; see `Op::EditEmbeddedView`.
#[tauri::command]
#[specta::specta]
pub fn edit_embedded_view(
    root_path: String,
    path: String,
    anchor: Option<String>,
    view: u32,
    base: String,
    edit: ViewBlockEdit,
) -> Result<(), KiokuError> {
    let op = Op::EditEmbeddedView {
        path,
        anchor,
        view: view as usize,
        base: Base::Text(base),
        edit: Box::new(edit),
    };
    apply::apply_one(&root(&root_path)?, &Author::You, op)?;
    return Ok(());
}

/// A page's ` ```kioku.view ` block, `source` being its YAML, as the page shows it, see `view_blocks::read_checked`
#[tauri::command]
#[specta::specta]
pub fn read_view_block(root_path: String, source: String) -> Result<ViewBlock, KiokuError> {
    let schemas = Schemas::load(&root(&root_path)?)?;
    return Ok(view_blocks::read_checked(&source, &schemas));
}

fn rows_changed(root_path: &str, op: Op) -> Result<Vec<String>, KiokuError> {
    return match apply::apply_one(&root(root_path)?, &Author::You, op)? {
        Done::Rows(paths) => Ok(paths),
        _ => Ok(Vec::new()),
    };
}

/// A view to show, see `view_query::view_query`: the database it is of, as the window read it, and where it shows
#[derive(Debug, Clone, Deserialize, specta::Type)]
pub struct ViewRequest {
    pub folder: String,
    pub database: ViewDatabase,
    pub source: ViewSource,
    /// The page showing the view, which `$this` means
    pub this: Option<String>,
    /// `YYYY-MM-DD` in the person's time zone
    pub today: Option<String>,
    /// The words typed in the view's search, never saved
    pub search: Option<String>,
}

/// What each view shows and its rows' query, see `view_query::view_query`; worked out from what is sent, without
/// reading the workspace, so a view's change asks once
#[tauri::command]
#[specta::specta]
pub fn view_queries(requests: Vec<ViewRequest>) -> Result<Vec<ViewQuery>, KiokuError> {
    return Ok(requests
        .into_iter()
        .map(|r| {
            view_query::view_query(&r.folder, &r.database, &r.source, r.this, r.today, r.search)
        })
        .collect());
}

#[tauri::command]
#[specta::specta]
pub fn query_rows(root_path: String, query: RowQuery) -> Result<RowPage, KiokuError> {
    let root = root(&root_path)?;
    return Ok(query::rows(&root, &query)?);
}

/// The view's `order:` once the rows of `drop` land where it says, in the view whose rows `query` reads, its `order`
/// the view's list as the window has it; or that the drop would break the view's sort. The window writes the order
/// as any other change of the view. See `row_order::place`.
#[tauri::command]
#[specta::specta]
pub fn place_rows(
    root_path: String,
    query: RowQuery,
    drop: RowDrop,
) -> Result<Placement, KiokuError> {
    let root = root(&root_path)?;
    let placing = query::placing(&root, &query)?;
    let order = query.order.unwrap_or_default();
    return Ok(row_order::place(&placing, &order, &drop));
}

/// The pages of several queries in one call, each as `query_rows` answers it, such as a board's columns: queries
/// that differ only in their window of rows sort their rows once, see `query::rows_many`
#[tauri::command]
#[specta::specta]
pub fn query_rows_many(
    root_path: String,
    queries: Vec<RowQuery>,
) -> Result<Vec<RowPage>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(query::rows_many(&root, &queries)?);
}

/// What a new row added in a view starts with, the same for every layout: its properties, and the links other rows
/// get to it, which the row is made with; see `new_row::values`
#[tauri::command]
#[specta::specta]
pub fn new_row_values(root_path: String, place: NewRowPlace) -> Result<NewRowValues, KiokuError> {
    let root = root(&root_path)?;
    let schemas = Schemas::load(&root)?;
    let folder = place.database.trim_matches('/');
    let schema = schemas.require(folder)?;
    let today = place
        .today
        .as_deref()
        .and_then(|day| NaiveDate::parse_from_str(day, "%Y-%m-%d").ok())
        .unwrap_or_else(|| Local::now().date_naive());
    // A row a reverse side's filter names by its name, as the query finds it
    let row = |database: &str, name: &str| -> Option<String> {
        let found = index::with_index(&root, |conn| {
            index::refresh(conn, &root, Some(database))?;
            let mut engine = Engine::new(conn, &root, &schemas, Local::now().naive_local());
            let table = engine.table(database)?;
            return Ok(table.resolve(name).map(|row| table.rows[row].path.clone()));
        });
        return found.ok().flatten();
    };
    return Ok(new_row::values(schema, &place, today, &row));
}

/// What a gallery card shows of a row, Notion's Card preview: the page's `cover:`, its first image and its first
/// lines of text, each as written in the page, an image's path relative to the page's folder
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CardPreview {
    pub path: String,
    #[specta(optional)]
    pub cover: Option<String>,
    #[specta(optional)]
    pub image: Option<String>,
    #[specta(optional)]
    pub text: Option<String>,
}

/// The card previews of a gallery's rows, read from their files in one call; a row that can't be read has none
#[tauri::command]
#[specta::specta]
pub fn card_previews(
    root_path: String,
    paths: Vec<String>,
) -> Result<Vec<CardPreview>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(paths
        .into_iter()
        .map(|path| {
            let text = files::read(&root, &path).unwrap_or_default();
            return card_preview(path, &text);
        })
        .collect());
}

/// A row's preview from its text: the cover in its frontmatter, the first image outside code, and up to
/// `PREVIEW_CHARS` of its first lines of text without Markdown's marks
fn card_preview(path: String, text: &str) -> CardPreview {
    let (properties, body) = frontmatter::parse(text);
    let cover = properties
        .get("cover")
        .and_then(Value::as_str)
        .map(str::to_string);
    let mut image = None;
    let mut lines: Vec<String> = Vec::new();
    let mut is_code = false;
    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            is_code = !is_code;
            continue;
        }
        if is_code || trimmed.is_empty() {
            continue;
        }
        if image.is_none() {
            image = first_image(trimmed);
        }
        let words = plain_line(trimmed);
        if !words.is_empty() && lines.iter().map(String::len).sum::<usize>() < PREVIEW_CHARS {
            lines.push(words);
        }
        if image.is_some() && lines.iter().map(String::len).sum::<usize>() >= PREVIEW_CHARS {
            break;
        }
    }
    let text = Some(lines.join("\n"))
        .filter(|t| !t.is_empty())
        .map(|t| t.chars().take(PREVIEW_CHARS).collect::<String>());
    return CardPreview {
        path,
        cover,
        image,
        text,
    };
}

const PREVIEW_CHARS: usize = 240;

// The source of a line's first `![alt](src)`, without a title after it
fn first_image(line: &str) -> Option<String> {
    let start = line.find("![")?;
    let rest = &line[start..];
    let open = rest.find("](")? + 2;
    let close = rest[open..].find(')')?;
    let src = rest[open..open + close].split_whitespace().next()?;
    let src = src.trim_start_matches('<').trim_end_matches('>');
    return Some(src.to_string()).filter(|s| !s.is_empty());
}

// A line as it reads: without heading, list, quote and task marks, directives, images and link syntax
fn plain_line(line: &str) -> String {
    if line.starts_with(":::") || line.starts_with("![") || line.starts_with('|') || line == "---" {
        return String::new();
    }
    let line = line.trim_start_matches(['#', '>', ' ']);
    let line = ["- [ ] ", "- [x] ", "- ", "* ", "+ "]
        .iter()
        .find_map(|mark| line.strip_prefix(mark))
        .unwrap_or(line);
    let mut out = String::new();
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '[' if chars.peek() == Some(&'[') => {}
            ']' if chars.peek() == Some(&']') => {}
            '*' | '_' | '`' | '~' => {}
            _ => out.push(c),
        }
    }
    // A link's address is not what it reads
    let mut read = String::new();
    let mut rest = out.as_str();
    while let Some(at) = rest.find("](") {
        let label_start = rest[..at].rfind('[').unwrap_or(at);
        read.push_str(&rest[..label_start]);
        read.push_str(&rest[label_start + 1..at]);
        rest = rest[at..].find(')').map_or("", |end| &rest[at + end + 1..]);
    }
    read.push_str(rest);
    return read.trim().to_string();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::files::commands::read_text;
    use crate::modules::history::commands::make_version;
    use crate::modules::testing::*;

    #[test]
    fn a_folder_that_isnt_a_database_is_not_found_by_each_database_command() {
        let (_dir, root) = workspace();
        write_text(root.clone(), "Notes/Plan.md".into(), "Soil first\n".into()).unwrap();
        let kinds = [
            read_database(root.clone(), "Notes".into()).map(|_| ()),
            edit_database(
                root.clone(),
                "Notes".into(),
                DatabaseEdit::SetIcon {
                    icon: Some("📚".into()),
                },
            )
            .map(|_| ()),
            rename_property(
                root.clone(),
                "Notes".into(),
                "Status".into(),
                "Stage".into(),
            )
            .map(|_| ()),
            rename_option(
                root.clone(),
                "Notes".into(),
                "Status".into(),
                "Done".into(),
                Some("Finished".into()),
            )
            .map(|_| ()),
        ]
        .map(|result| result.map_err(|e| (e.kind, e.message)));
        for kind in kinds {
            assert_eq!(
                kind,
                Err((
                    crate::common::ErrorKind::NotFound,
                    "Notes isn't a database".to_string()
                ))
            );
        }
    }

    #[test]
    fn linking_from_the_reverse_side_writes_the_other_row() {
        let (_dir, root) = workspace();
        let link = |linked: bool| {
            return link_row(
                root.clone(),
                LinkRow {
                    database: "Pillars".into(),
                    path: "Pillars/Health.md".into(),
                    property: "Goals".into(),
                    target: "Goals/Run.md".into(),
                    linked,
                },
            )
            .unwrap();
        };
        assert_eq!(link(true), "Goals/Run.md");
        let read = || read_text(root.clone(), "Goals/Run.md".into()).unwrap();
        assert_eq!(
            read(),
            "---\nTerm: Long\nPillar:\n  - \"[[Pillars/Health]]\"\n---\n"
        );
        link(false);
        assert_eq!(read(), "---\nTerm: Long\n---\n");
        let error = link_row(
            root.clone(),
            LinkRow {
                database: "Goals".into(),
                path: "Goals/Run.md".into(),
                property: "Term".into(),
                target: "Pillars/Health.md".into(),
                linked: true,
            },
        );
        assert!(error.is_err());
    }

    #[test]
    fn a_row_added_in_a_view_of_the_rows_related_to_a_page_is_linked_from_it() {
        use crate::modules::pages::commands::create_page;
        use crate::modules::templates::{commands::create_from_template, FromTemplate};
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "Pillars/_templates/area.md".into(),
            "---\ntitle: Area\n---\nWhat it covers\n".into(),
        )
        .unwrap();
        // A view of Pillars on a goal, filtered by the side Goals stores: `Goals contains $this`
        let place = |value: &str| -> NewRowPlace {
            return serde_json::from_value(serde_json::json!({
                "database": "Pillars",
                "filters": [{ "property": "Goals", "op": "contains", "value": value }],
                "this": "Goals/Run.md",
            }))
            .unwrap();
        };
        let values = new_row_values(root.clone(), place("$this")).unwrap();
        assert!(values.properties.is_empty());
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();

        // Made from a template, the row and its link are one write
        let made = create_from_template(
            root.clone(),
            FromTemplate {
                database: "Pillars".into(),
                template: Some("area".into()),
                links: Some(values.links.clone()),
                ..FromTemplate::default()
            },
            Some("Mind".into()),
        )
        .unwrap();
        assert_eq!(made.path, "Pillars/mind.md");
        assert_eq!(made.linked, ["Goals/Run.md"]);
        assert_eq!(
            read("Goals/Run.md"),
            "---\nTerm: Long\nPillar:\n  - \"[[Pillars/mind]]\"\n---\n"
        );
        // An empty row the same, after the links the row has
        let created = create_page(
            root.clone(),
            "Pillars".into(),
            "Craft".into(),
            String::new(),
            None,
            Some(values.links),
        )
        .unwrap();
        assert_eq!(created.linked, ["Goals/Run.md"]);
        assert_eq!(
            read("Goals/Run.md"),
            "---\nTerm: Long\nPillar:\n  - \"[[Pillars/mind]]\"\n  - \"[[Pillars/craft]]\"\n---\n"
        );
        // A row the filter names, by its title
        let named = new_row_values(root.clone(), place("Squat")).unwrap();
        assert_eq!(
            serde_json::to_value(&named.links).unwrap(),
            serde_json::json!([{ "property": "Goals", "target": "Goals/Squat.md" }])
        );
    }

    fn outside_paths(root: &str) -> Vec<String> {
        return crate::modules::changes::commands::changes(root.to_string())
            .unwrap()
            .into_iter()
            .filter(|c| c.agents.iter().any(|a| a.outside))
            .map(|c| c.change.path)
            .collect();
    }

    #[test]
    fn a_view_names_a_database_by_its_folder_without_case() {
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "trip/timings/database.yaml".into(),
            "title: Lap times\n".into(),
        )
        .unwrap();
        // Not by its title, as a view wouldn't follow it. How names compare beyond ASCII is `kioku_format::names`'
        let found = find_databases(
            root,
            vec!["TIMINGS".into(), "/Goals/".into(), "Lap times".into()],
        )
        .unwrap();
        assert_eq!(
            found,
            [Some("trip/timings".into()), Some("Goals".into()), None]
        );
    }

    #[test]
    fn renaming_a_property_or_an_option_renames_it_in_the_databases_templates() {
        let (dir, root) = workspace();
        with_term(&root);
        let template = "---\n# preset\nTerm: Short\nStarted: {{date}}\nTopic: {{title}} plan\n---\n## {{topic}}\n";
        write_text(
            root.clone(),
            "Goals/_templates/Quarter.md".into(),
            template.into(),
        )
        .unwrap();
        let other = "---\nTerm: Short\n---\n";
        write_text(
            root.clone(),
            "Pillars/_templates/Area.md".into(),
            other.into(),
        )
        .unwrap();

        let renamed = rename_property(
            root.clone(),
            "Goals".into(),
            "Term".into(),
            "Horizon".into(),
        )
        .unwrap();
        assert!(renamed.contains(&"Goals/_templates/Quarter.md".to_string()));
        let expected = template.replace("Term:", "Horizon:");
        assert_eq!(read(&dir, "Goals/_templates/Quarter.md"), expected);
        // Another database's templates keep their own property
        assert_eq!(read(&dir, "Pillars/_templates/Area.md"), other);

        rename_option(
            root.clone(),
            "Goals".into(),
            "Horizon".into(),
            "Short".into(),
            Some("Near".into()),
        )
        .unwrap();
        assert_eq!(
            read(&dir, "Goals/_templates/Quarter.md"),
            expected.replace("Short", "Near")
        );
    }

    /// A row of `books`, with a comment, a picked status and a block list
    fn book(i: usize, status: &str) -> String {
        return format!(
            "---\n# row {i}\nStatus: {status} # picked\nTags:\n  - Fiction\n  - Reading\nRating: {}\n---\nNotes on book {i}.\n",
            i % 5
        );
    }

    /// A Books database of `rows` rows, a third each To read, Reading and Done, and a page without properties, saved
    /// as the person's in a version
    fn books(rows: usize) -> (tempfile::TempDir, String) {
        let (dir, root) = workspace();
        let folder = dir.path().join("Books");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(
            folder.join("database.yaml"),
            "properties:\n  - name: Status\n    type: select\n  - name: Tags\n    type: multi_select\n",
        )
        .unwrap();
        for i in 0..rows {
            let status = ["To read", "Reading", "Done"][i % 3];
            std::fs::write(folder.join(format!("Book {i:04}.md")), book(i, status)).unwrap();
        }
        std::fs::write(folder.join("Loose.md"), "No properties\n").unwrap();
        let written = crate::modules::files::files_below(dir.path(), "Books").unwrap();
        crate::modules::files::trust::trust_current(dir.path(), &written).unwrap();
        make_version(root.clone(), Some("Books".into())).unwrap();
        assert!(outside_paths(&root).is_empty());
        return (dir, root);
    }

    /// A rename across 1,500 rows within its budget. `cargo test --release -p kioku big_database_stays -- --ignored
    /// --nocapture` prints the times; a debug build beside other work takes several times as long.
    #[test]
    #[ignore]
    fn a_rename_in_a_big_database_stays_within_its_budget() {
        let rows = 1_500;
        let (_dir, root) = books(rows);

        let started = std::time::Instant::now();
        let renamed = rename_property(
            root.clone(),
            "Books".into(),
            "Status".into(),
            "State".into(),
        )
        .unwrap();
        let took = started.elapsed();
        eprintln!("Renamed a property in {rows} rows in {took:?}");
        assert_eq!(renamed.len(), rows);
        assert!(took < std::time::Duration::from_secs(20), "{took:?}");

        let started = std::time::Instant::now();
        let renamed = rename_option(
            root.clone(),
            "Books".into(),
            "State".into(),
            "Reading".into(),
            Some("Started".into()),
        )
        .unwrap();
        let took = started.elapsed();
        eprintln!("Renamed an option in {} rows in {took:?}", renamed.len());
        assert!(took < std::time::Duration::from_secs(20), "{took:?}");
    }

    #[test]
    fn renames_a_property_and_an_option_in_every_row_at_once() {
        let rows = 30;
        let (dir, root) = books(rows);

        let renamed = rename_property(
            root.clone(),
            "Books".into(),
            "Status".into(),
            "State".into(),
        )
        .unwrap();
        assert_eq!(renamed.len(), rows);
        assert_eq!(
            read(&dir, "Books/Book 0001.md"),
            book(1, "Reading").replace("Status:", "State:")
        );
        assert_eq!(read(&dir, "Books/Loose.md"), "No properties\n");

        // The option of one property, not the same word in another's list
        let renamed = rename_option(
            root.clone(),
            "Books".into(),
            "State".into(),
            "Reading".into(),
            Some("Started".into()),
        )
        .unwrap();
        assert_eq!(renamed.len(), rows / 3);
        let expected = book(1, "Started").replace("Status:", "State:");
        assert_eq!(read(&dir, "Books/Book 0001.md"), expected);

        let removed = rename_option(
            root.clone(),
            "Books".into(),
            "Tags".into(),
            "Reading".into(),
            None,
        )
        .unwrap();
        assert_eq!(removed.len(), rows);
        assert_eq!(
            read(&dir, "Books/Book 0001.md"),
            expected.replace("  - Reading\n", "")
        );
        // Every row is the person's change, none waits for review
        assert!(outside_paths(&root).is_empty());
    }

    /// Goals of `testing::workspace` with its rows' `Term` as a property
    fn with_term(root: &str) {
        let schema = "properties:\n  - name: Pillar\n    type: relation\n    database: Pillars\n    reverse: Goals\n  - name: Term\n    type: select\n";
        write_text(root.into(), "Goals/database.yaml".into(), schema.into()).unwrap();
    }

    #[test]
    fn a_row_that_cant_take_a_rename_leaves_every_row_as_it_was() {
        let (dir, root) = workspace();
        with_term(&root);
        let squat = read(&dir, "Goals/Squat.md");
        let rename = || {
            return rename_property(
                root.clone(),
                "Goals".into(),
                "Term".into(),
                "Horizon".into(),
            );
        };

        // A row that changed outside Kioku, which the rename changes too, keeping that change credited
        std::fs::write(
            dir.path().join("Goals/Run.md"),
            "---\nTerm: Long\nBy: an app\n---\n",
        )
        .unwrap();

        // A row naming the property in a frontmatter that can't be read, and one that names other properties
        write_text(
            root.clone(),
            "Goals/Broken.md".into(),
            "---\nTerm: [Short\n---\n".into(),
        )
        .unwrap();
        write_text(
            root.clone(),
            "Goals/Other.md".into(),
            "---\nNote: [x\n---\n".into(),
        )
        .unwrap();
        let refused = rename().unwrap_err();
        assert_eq!(refused.kind, crate::common::ErrorKind::Invalid);
        assert!(
            refused.message.contains("frontmatter of Broken"),
            "{}",
            refused.message
        );
        assert_eq!(read(&dir, "Goals/Squat.md"), squat);

        std::fs::remove_file(dir.path().join("Goals/Broken.md")).unwrap();
        assert_eq!(rename().unwrap(), ["Goals/Run.md", "Goals/Squat.md"]);
        assert_eq!(
            read(&dir, "Goals/Squat.md"),
            squat.replace("Term:", "Horizon:")
        );
        assert_eq!(read(&dir, "Goals/Other.md"), "---\nNote: [x\n---\n");
        assert_eq!(
            read(&dir, "Goals/Run.md"),
            "---\nHorizon: Long\nBy: an app\n---\n"
        );
        assert_eq!(
            crate::modules::testing::credits_of(&root, "Goals/Run.md"),
            crate::modules::testing::outside_only()
        );
        assert!(
            rename_property(root.clone(), "Journal.md".into(), "A".into(), "B".into(),).is_err()
        );
    }
}

#[cfg(test)]
mod preview_tests {
    use super::*;

    #[test]
    fn a_card_shows_the_cover_the_first_image_and_the_first_lines() {
        let text = "---\ncover: Trip/beach.jpg\nStatus: Done\n---\n# Packing\n\n- [ ] **Sun** cream, see [list](https://x.y)\n\n```sh\n![not](code.png)\n```\n![Map](Trip/map%201.png \"The map\")\n";
        let preview = card_preview("Trip.md".into(), text);
        assert_eq!(preview.cover.as_deref(), Some("Trip/beach.jpg"));
        assert_eq!(preview.image.as_deref(), Some("Trip/map%201.png"));
        assert_eq!(
            preview.text.as_deref(),
            Some("Packing\nSun cream, see list")
        );
        let bare = card_preview("Empty.md".into(), "");
        assert_eq!((bare.cover, bare.image, bare.text), (None, None, None));
    }
}

// MARK: - Apps' databases

/// An app block's YAML body as the window shows it
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppBlockData {
    /// The databases it is connected to, by folder under the manifest's keys
    pub databases: BTreeMap<String, String>,
    /// Its other keys, the block's own data as written, `{}` when the body doesn't read
    // Note: serde_json's `Value` sends the bindings' export into an endless loop, so it is `unknown` there
    #[specta(type = specta_typescript::Unknown)]
    pub data: Value,
    /// The data with each setting's default where it has none, and the app's shared settings, which the app's page reads
    #[specta(type = specta_typescript::Unknown)]
    pub values: Value,
    /// The keys of the required settings the block has no value for, which it waits for, saying "Set up"
    pub missing: Vec<String>,
    /// Why the body doesn't read, when it doesn't
    pub problem: Option<String>,
}

/// An app block's YAML body read, with its settings worked out against the block's manifest and the databases it is
/// connected to
#[tauri::command(async)]
#[specta::specta]
pub fn read_app_block(
    root_path: String,
    identity: String,
    source: String,
) -> Result<AppBlockData, KiokuError> {
    let root = root(&root_path)?;
    let block = apps::block(&root, &identity);
    let keys = block
        .as_ref()
        .map(|b| b.databases.clone())
        .unwrap_or_default();
    let body = match read_block_body(&source, &keys) {
        Ok(body) => body,
        Err(problem) => {
            let empty = Value::Object(serde_json::Map::new());
            return Ok(AppBlockData {
                databases: BTreeMap::new(),
                data: empty.clone(),
                values: empty,
                missing: Vec::new(),
                problem: Some(problem),
            });
        }
    };
    let mut databases = body.databases;
    let mut settings = block.map(|b| b.settings).unwrap_or_default();
    let mut shared = serde_json::Map::new();
    // The app's shared settings, set once on its page, are the block's too: its databases by key, and values the
    // block reads beside its own; the app's page says what of them is missing
    if let Some(info) = apps::block_app(&root, &identity) {
        if let Some(manifest) = &info.manifest {
            for key in &keys {
                match apps::shared_database(&root, manifest, key) {
                    Some(Some(folder)) => {
                        databases.insert(key.clone(), folder);
                    }
                    Some(None) => {
                        databases.remove(key);
                    }
                    None => {}
                }
            }
            shared = info.settings.as_object().cloned().unwrap_or_default();
            shared.retain(|key, _| manifest.databases.iter().all(|shape| &shape.key != key));
            settings.retain(|s| manifest.settings.iter().all(|app| app.key != s.key));
        }
    }
    let names = property_names(&root, &databases, &settings);
    let has = |setting: &AppSetting, name: &str| {
        let key = setting
            .database
            .clone()
            .or_else(|| keys.first().cloned())
            .unwrap_or_default();
        return names
            .get(&key)
            .is_some_and(|names| names.iter().any(|n| n == name));
    };
    let (mut values, missing) = setting_values(&settings, &body.data, &has);
    if let Value::Object(values) = &mut values {
        for (key, value) in shared {
            values.insert(key, value);
        }
    }
    return Ok(AppBlockData {
        databases,
        data: body.data,
        values,
        missing,
        problem: None,
    });
}

/// Where an app's blocks and layouts are used, for its page in Settings › Apps
#[derive(Debug, Clone, Default, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppUses {
    /// The pages holding each block, by the block's name, sorted by path
    pub blocks: BTreeMap<String, Vec<String>>,
    /// The views showing each layout, by the layout's name
    pub layouts: BTreeMap<String, Vec<LayoutUse>>,
}

/// A database's view whose layout is an app's
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LayoutUse {
    pub folder: String,
    /// The database's title
    pub title: String,
    /// The view's name
    pub view: String,
}

/// Where the app `id`'s blocks are used, the pages whose fences name one, and its layouts, the views of databases
/// whose `type:` is one. A view block's own views on a page aren't counted.
#[tauri::command(async)]
#[specta::specta]
pub fn app_uses(root_path: String, id: String) -> Result<AppUses, KiokuError> {
    let root = root(&root_path)?;
    let mut uses = AppUses::default();
    let prefix = format!("{id}.");
    for page in index::folders::pages(&root)? {
        let Ok(text) = std::fs::read_to_string(root.join(&page)) else {
            continue;
        };
        for line in text.lines() {
            let info = line.trim_start().trim_start_matches(['`', '~']);
            if info.len() == line.trim_start().len() {
                continue;
            }
            let identity = info.split_whitespace().next().unwrap_or("");
            let bare = identity.split('@').next().unwrap_or(identity);
            if let Some(name) = bare.strip_prefix(&prefix).filter(|n| !n.contains('.')) {
                let pages = uses.blocks.entry(name.to_string()).or_default();
                if !pages.contains(&page) {
                    pages.push(page.clone());
                }
            }
        }
    }
    for pages in uses.blocks.values_mut() {
        pages.sort();
    }
    let schemas = Schemas::load(&root)?;
    let mut folders: Vec<&String> = schemas.databases.keys().collect();
    folders.sort();
    for folder in folders {
        let Some(read) = schemas.definition(folder) else {
            continue;
        };
        for view in &read.views {
            let Some(name) = view
                .other_type
                .as_deref()
                .and_then(|layout| layout.strip_prefix(&prefix))
            else {
                continue;
            };
            uses.layouts
                .entry(name.to_string())
                .or_default()
                .push(LayoutUse {
                    folder: folder.clone(),
                    title: definition::database(folder, &read, &schemas).title,
                    view: view.name.clone(),
                });
        }
    }
    return Ok(uses);
}

/// The property names of each connected database a property setting picks from, by key; none without such a setting
fn property_names(
    root: &Path,
    databases: &BTreeMap<String, String>,
    settings: &[AppSetting],
) -> BTreeMap<String, Vec<String>> {
    if !settings.iter().any(|s| s.kind == AppSettingKind::Property) {
        return BTreeMap::new();
    }
    let Ok(schemas) = Schemas::load(root) else {
        return BTreeMap::new();
    };
    return databases
        .iter()
        .filter_map(|(key, folder)| {
            let schema = schemas.databases.get(folder.trim_matches('/'))?;
            Some((
                key.clone(),
                schema.properties.iter().map(|p| p.name.clone()).collect(),
            ))
        })
        .collect();
}

/// The workspace's databases that fit each of the app's database shapes, by key: those with a property of each type
/// its template names, by folder
#[tauri::command(async)]
#[specta::specta]
pub fn fitting_databases(
    root_path: String,
    id: String,
) -> Result<BTreeMap<String, Vec<String>>, KiokuError> {
    let root = root(&root_path)?;
    let info =
        apps::info(&root, &id).ok_or_else(|| KiokuError::not_found(format!("No app {id}")))?;
    let shapes = info.manifest.map(|m| m.databases).unwrap_or_default();
    let schemas = Schemas::load(&root)?;
    let types: Vec<(String, Vec<PropertyType>)> = schemas
        .folders()
        .into_iter()
        .filter_map(|folder| {
            let read = schemas.definition(&folder)?;
            let database = definition::database(&folder, &read, &schemas);
            let kinds = database.properties.iter().map(|p| p.kind).collect();
            Some((folder, kinds))
        })
        .collect();
    return Ok(shapes
        .iter()
        .map(|shape| {
            let fitting = types
                .iter()
                .filter(|(_, kinds)| shape.fits(kinds))
                .map(|(folder, _)| folder.clone())
                .collect();
            (shape.key.clone(), fitting)
        })
        .collect());
}
