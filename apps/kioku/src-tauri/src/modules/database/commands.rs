//! The app's commands for databases: querying rows, linking rows through relations, and renaming a property or an
//! option in every row.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::files;
use crate::modules::index::{self, RowPage, RowQuery};
use crate::modules::pages::apply::{self, Author, Base, Done, Op};
use crate::modules::pages::links;
use serde_json::{Map, Value};

/// Adds or removes a relation link between two rows and returns the file it wrote. On a reverse
/// property the link is written in the other row, which holds the relation, so it is never stored twice.
#[tauri::command(async)]
#[specta::specta]
pub fn link_row(
    root_path: String,
    folder: String,
    path: String,
    property: String,
    target: String,
    linked: bool,
) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let schemas = Schemas::load(&root)?;
    let kind = schemas
        .get(&folder)
        .and_then(|s| s.property(&property))
        .map(|p| p.kind.clone());
    let (file, relation, other) = match kind {
        Some(Kind::Relation {
            match_date: None, ..
        }) => (path, property, target),
        Some(Kind::Reverse { relation, .. }) => (target, relation, path),
        Some(Kind::Relation { .. }) => {
            return Err(KiokuError::invalid(format!(
                "{property} follows dates, so it can't be edited"
            )))
        }
        _ => return Err(KiokuError::invalid(format!("{property} is not a relation"))),
    };
    // Written from the text read here, so an agent's write to the row that lands in between merges with it
    let text = files::read(&root, &file)?;
    let (properties, _) = index::parse_page(&text);
    let mut targets: Vec<String> =
        links::in_value(properties.get(&relation).unwrap_or(&Value::Null))
            .into_iter()
            .filter(|t| !links::names(t, &other))
            .collect();
    if linked {
        let other_page = other.strip_suffix(".md").unwrap_or(&other);
        targets.push(links::title(other_page).to_string());
    }
    // One link as a value, several as a list, none removes the property
    let mut links: Vec<Value> = targets
        .iter()
        .map(|t| Value::String(format!("[[{t}]]")))
        .collect();
    let value = match links.len() {
        0 => Value::Null,
        1 => links.remove(0),
        _ => Value::Array(links),
    };
    let op = Op::SetProperties {
        path: file.clone(),
        set: Map::from_iter([(relation, value)]),
        remove: Vec::new(),
        base: Base::Text(text),
    };
    apply::apply_one(&root, &Author::You, op)?;
    return Ok(file);
}

/// Renames the property `from` to `to` in every row of `database` that has it, changing only that key in each,
/// all under one lock, and returns the rows it changed. A row with an outside change, or one naming `from` in a
/// frontmatter that can't be read, refuses the whole rename before any row is written. `database.yaml` is the
/// window's to change.
#[tauri::command(async)]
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
/// multi-select list, like `rename_property`. `None` removes the option, and the property of a row it leaves
/// without a value.
#[tauri::command(async)]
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

fn rows_changed(root_path: &str, op: Op) -> Result<Vec<String>, KiokuError> {
    return match apply::apply_one(&root(root_path)?, &Author::You, op)? {
        Done::Rows(paths) => Ok(paths),
        _ => Ok(Vec::new()),
    };
}

#[tauri::command(async)]
#[specta::specta]
pub fn query_rows(root_path: String, query: RowQuery) -> Result<RowPage, KiokuError> {
    let root = root(&root_path)?;
    return Ok(index::with_index(&root, |conn| {
        index::query_rows(conn, &root, &query)
    })?);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::files::commands::read_text;
    use crate::modules::history::commands::make_version;
    use crate::modules::testing::*;

    #[test]
    fn linking_from_the_reverse_side_writes_the_other_row() {
        let (_dir, root) = workspace();
        let link = |linked: bool| {
            return link_row(
                root.clone(),
                "Pillars".into(),
                "Pillars/Health.md".into(),
                "Goals".into(),
                "Goals/Run.md".into(),
                linked,
            )
            .unwrap();
        };
        assert_eq!(link(true), "Goals/Run.md");
        let read = || read_text(root.clone(), "Goals/Run.md".into()).unwrap();
        assert_eq!(read(), "---\nTerm: Long\nPillar: \"[[Health]]\"\n---\n");
        link(false);
        assert_eq!(read(), "---\nTerm: Long\n---\n");
        let error = link_row(
            root.clone(),
            "Goals".into(),
            "Goals/Run.md".into(),
            "Term".into(),
            "Pillars/Health.md".into(),
            true,
        );
        assert!(error.is_err());
    }

    fn outside_paths(root: &str) -> Vec<String> {
        return crate::modules::changes::commands::changes(root.to_string())
            .unwrap()
            .into_iter()
            .filter(|c| c.change.origin == crate::modules::files::trust::Origin::Outside)
            .map(|c| c.change.path)
            .collect();
    }

    #[test]
    fn renames_a_property_and_an_option_in_every_row_of_a_big_database_at_once() {
        let (dir, root) = workspace();
        let folder = dir.path().join("Books");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(
            folder.join("database.yaml"),
            "properties:\n  - name: Status\n    type: select\n  - name: Tags\n    type: multi_select\n",
        )
        .unwrap();
        let row = |i: usize, status: &str| {
            return format!(
                "---\n# row {i}\nStatus: {status} # picked\nTags:\n  - Fiction\n  - Reading\nRating: {}\n---\nNotes on book {i}.\n",
                i % 5
            );
        };
        let rows = 1_500;
        for i in 0..rows {
            let status = ["To read", "Reading", "Done"][i % 3];
            std::fs::write(folder.join(format!("Book {i:04}.md")), row(i, status)).unwrap();
        }
        std::fs::write(folder.join("Loose.md"), "No properties\n").unwrap();
        // Written as the person's, and saved as a version
        let written = crate::modules::files::files_below(dir.path(), "Books").unwrap();
        crate::modules::files::trust::trust_current(dir.path(), &written).unwrap();
        make_version(root.clone(), Some("Books".into())).unwrap();
        assert!(outside_paths(&root).is_empty());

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
        assert_eq!(
            read(&dir, "Books/Book 0001.md"),
            row(1, "Reading").replace("Status:", "State:")
        );
        assert_eq!(read(&dir, "Books/Loose.md"), "No properties\n");

        // The option of one property, not the same word in another's list
        let started = std::time::Instant::now();
        let renamed = rename_option(
            root.clone(),
            "Books".into(),
            "State".into(),
            "Reading".into(),
            Some("Started".into()),
        )
        .unwrap();
        eprintln!(
            "Renamed an option in {} rows in {:?}",
            renamed.len(),
            started.elapsed()
        );
        assert_eq!(renamed.len(), rows / 3);
        let expected = row(1, "Started").replace("Status:", "State:");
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

    #[test]
    fn a_row_that_cant_take_a_rename_leaves_every_row_as_it_was() {
        let (dir, root) = workspace();
        let squat = read(&dir, "Goals/Squat.md");
        let rename = || {
            return rename_property(
                root.clone(),
                "Goals".into(),
                "Term".into(),
                "Horizon".into(),
            );
        };

        // A row that changed outside Kioku
        std::fs::write(
            dir.path().join("Goals/Run.md"),
            "---\nTerm: Long\nBy: an app\n---\n",
        )
        .unwrap();
        let refused = rename().unwrap_err();
        assert_eq!(refused.kind, crate::common::ErrorKind::OutsideChanged);
        assert_eq!(
            refused.message,
            "Run changed outside Kioku. Review the change first."
        );
        assert_eq!(read(&dir, "Goals/Squat.md"), squat);
        crate::modules::files::trust::trust_current(dir.path(), &["Goals/Run.md".into()]).unwrap();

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
        assert!(
            rename_property(root.clone(), "Journal.md".into(), "A".into(), "B".into()).is_err()
        );
    }
}
