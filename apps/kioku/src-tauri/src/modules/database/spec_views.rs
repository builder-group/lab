//! The workspace format's views, `crates/kioku-format/views`: a small workspace whose pages hold view blocks, each
//! followed by the rows it must show, which anyone's reader of the format can be tested by. See its README.

use crate::modules::database::definition;
use crate::modules::database::query::{query_rows, RowPage};
use crate::modules::database::schema::Schemas;
use crate::modules::database::view_blocks::{self, ViewBlock};
use crate::modules::database::view_query::{view_query, ViewDatabase, ViewSource};
use crate::modules::index;
use rusqlite::Connection;
use serde_json::Value;
use std::fs;
use std::path::Path;

/// A view block and what must be shown for it
struct Case {
    /// The heading it stands under
    name: String,
    yaml: String,
    /// Its list, a line each: a row's path, or a group's name
    shows: Vec<String>,
    /// Whether the reader must say that it left something out
    says: bool,
}

/// The cases of a page, from its Markdown
fn cases(text: &str) -> Vec<Case> {
    let mut out: Vec<Case> = Vec::new();
    let mut name = "";
    let mut in_block = false;
    for line in text.lines() {
        if let Some(heading) = line.strip_prefix("## ") {
            name = heading;
        } else if line == "```kioku.view@1" {
            in_block = true;
            out.push(Case {
                name: name.to_string(),
                yaml: String::new(),
                shows: Vec::new(),
                says: false,
            });
        } else if line == "```" {
            in_block = false;
        } else if let Some(case) = out.last_mut() {
            if in_block {
                case.yaml.push_str(line);
                case.yaml.push('\n');
            } else if line.starts_with("Says: ") {
                case.says = true;
            } else if let Some(item) = line.trim_start().strip_prefix("- ") {
                let row = item
                    .strip_prefix("[[")
                    .and_then(|link| link.strip_suffix("]]"));
                case.shows.push(match row {
                    Some(row) => format!("{row}.md"),
                    None => item.to_string(),
                });
            }
        }
    }
    return out;
}

/// What Kioku shows for a block on the page at `this`, as a case says it, and whether it says something is left out
fn shown(conn: &mut Connection, root: &Path, yaml: &str, this: &str) -> (Vec<String>, bool) {
    let schemas = Schemas::load(root).unwrap();
    let block = view_blocks::read_checked(yaml, &schemas);
    let says_in_block = block.diagnostics().iter().any(|d| d.kind.is_problem());
    // An inline database shows its first view, as one nobody looked at yet
    let (folder, view) = match block {
        ViewBlock::Database { database, .. } => (database.unwrap(), None),
        ViewBlock::Views { mut views, .. } => {
            let view = views.remove(0);
            (view.database.clone().unwrap(), Some(view))
        }
    };
    let definition = schemas.definition(&folder).unwrap();
    let database = definition::database(&folder, &definition, &schemas);
    let says = says_in_block
        || (view.is_none()
            && database
                .diagnostics
                .iter()
                .any(|d| d.view.as_ref() == Some(&database.views[0].name)));
    let view = view.unwrap_or_else(|| database.views[0].clone());
    let source = ViewSource::Shown {
        view: Box::new(view),
    };
    let shown = view_query(
        &folder,
        &ViewDatabase::from(&database),
        &source,
        Some(this.into()),
        Some("2026-12-09".into()),
        None,
    );
    let mut query = shown.query;
    query.limit = 100;
    let page = query_rows(conn, root, &query).unwrap();
    let hidden = shown.view.group_by.and_then(|g| g.hide).unwrap_or_default();
    return (lines(&page, &hidden), says);
}

/// A page's rows as a case's list: each group's name and its rows, or the rows alone
fn lines(page: &RowPage, hidden: &[Value]) -> Vec<String> {
    let mut rows = page.rows.iter().map(|row| row.path.clone());
    let Some(groups) = &page.groups else {
        return rows.collect();
    };
    let mut out = Vec::new();
    for group in groups {
        let of_group: Vec<String> = rows.by_ref().take(group.count as usize).collect();
        if hidden.contains(&group.value) {
            continue;
        }
        out.push(group.value.as_str().unwrap_or("(none)").to_string());
        out.extend(of_group);
    }
    return out;
}

#[test]
fn every_view_of_the_formats_tests_shows_the_rows_it_says() {
    let views = Path::new(env!("CARGO_MANIFEST_DIR")).join("../crates/kioku-format/views");
    let dir = tempfile::tempdir().unwrap();
    for folder in ["", "books", "authors"] {
        fs::create_dir_all(dir.path().join(folder)).unwrap();
        for entry in fs::read_dir(views.join(folder)).unwrap().flatten() {
            if entry.path().is_file() {
                let to = dir.path().join(folder).join(entry.file_name());
                fs::copy(entry.path(), to).unwrap();
            }
        }
    }
    fs::create_dir_all(dir.path().join(".git")).unwrap();
    let mut conn = index::open(dir.path()).unwrap();

    let mut ran = 0;
    let mut failed = Vec::new();
    for page in [
        "filters.md",
        "sorts.md",
        "groups.md",
        "blocks.md",
        "computed.md",
        "unknown.md",
        "authors/jules-verne.md",
    ] {
        for case in cases(&fs::read_to_string(dir.path().join(page)).unwrap()) {
            let (shows, says) = shown(&mut conn, dir.path(), &case.yaml, page);
            ran += 1;
            if (&shows, says) != (&case.shows, case.says) {
                failed.push(format!(
                    "{page}, {}\n  must show {:?}, saying so: {}\n  shows     {shows:?}, saying so: {says}",
                    case.name, case.shows, case.says
                ));
            }
        }
    }
    assert!(ran > 30, "only {ran} views ran");
    assert!(failed.is_empty(), "\n{}", failed.join("\n"));
}
