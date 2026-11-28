//! The app's commands for databases: querying rows and linking rows through relations.

use crate::environment::workspace::{root, LOCK};
use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::files::{self, trust};
use crate::modules::index::{self, RowPage, RowQuery};
use crate::modules::pages::links;
use serde_json::Value;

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
) -> Result<String, String> {
    let _guard = LOCK.lock().map_err(|e| e.to_string())?;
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
            return Err(format!("{property} follows dates, so it can't be edited"))
        }
        _ => return Err(format!("{property} is not a relation")),
    };
    // Read and written under the records lock, so an agent's write to the row can't land in between
    return trust::locked(&root, || {
        if trust::has_outside_change(&root, &file)? {
            return Err(trust::OUTSIDE_CHANGED.to_string());
        }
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
        files::write(
            &root,
            &file,
            &links::set_property(&text, &relation, &targets),
        )?;
        trust::record(&root, std::slice::from_ref(&file))?;
        return Ok(file.clone());
    });
}

#[tauri::command(async)]
#[specta::specta]
pub fn query_rows(root_path: String, query: RowQuery) -> Result<RowPage, String> {
    let root = root(&root_path)?;
    return index::with_index(&root, |conn| index::query_rows(conn, &root, &query));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::files::commands::read_text;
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
}
