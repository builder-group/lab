//! The export's import in the app: `tests/e2e/fixtures/notion-export` moved in as one version, read back through the
//! index. What the import writes is `kioku-interop`'s tests.

use super::*;
use crate::environment::git;
use crate::modules::database::query::{self, RowQuery};
use crate::modules::index;
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;

fn fixture() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/e2e/fixtures/notion-export");
}

fn rows(root: &Path, folder: &str) -> Vec<Value> {
    let query: RowQuery =
        serde_json::from_value(json!({ "folder": folder, "limit": 100 })).unwrap();
    let page = index::with_index(root, |conn| query::query_rows(conn, root, &query)).unwrap();
    return serde_json::to_value(page).unwrap()["rows"]
        .as_array()
        .unwrap()
        .clone();
}

fn titles(row: &Value, property: &str) -> Vec<String> {
    let mut titles: Vec<String> = row["properties"][property]
        .as_array()
        .unwrap_or(&vec![])
        .iter()
        .map(|link| {
            assert!(link["path"].is_string(), "{property} links a row: {link}");
            link["title"].as_str().unwrap().to_string()
        })
        .collect();
    titles.sort();
    return titles;
}

#[test]
fn imports_an_export_as_one_version_whose_relations_resolve_both_ways() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    crate::modules::testing::opened(root);
    fs::write(root.join("Home.md"), "Mine\n").unwrap();
    let summary = import_notion(root, &fixture(), &|_| {}).unwrap();
    assert_eq!((summary.databases, summary.rows), (3, 7));
    // Search leaves the report out by the name the window gets from `report_page`
    assert_eq!(summary.report, super::report_page());

    let pillars = rows(root, "life-hub/pillars");
    let health = pillars.iter().find(|r| r["title"] == "Health").unwrap();
    // The relations keep Notion's names, `Pillar (DB)` and its other side `Goals (DB)`
    assert_eq!(
        titles(health, "Goals (DB)"),
        ["Read 20 books", "Run a marathon"]
    );
    let goal_rows = rows(root, "life-hub/goals");
    let marathon = goal_rows
        .iter()
        .find(|r| r["title"] == "Run a marathon")
        .unwrap();
    assert_eq!(titles(marathon, "Pillar (DB)"), ["Health"]);
    assert_eq!(titles(marathon, "Days"), ["17.06"]);

    // One version with nothing left to review, and the page that was there left alone
    let log = git::run_ok(root, &["log", "--format=%s"]).unwrap();
    assert_eq!(log.trim(), "Import from Notion");
    let status = git::run_ok(root, &["status", "--porcelain"]).unwrap();
    assert_eq!(status.trim(), "?? Home.md");
}

#[cfg(unix)]
#[test]
fn leaves_the_workspace_as_it_was_when_an_import_fails() {
    use std::os::unix::fs::PermissionsExt;
    let export = tempfile::tempdir().unwrap();
    fs::create_dir_all(export.path().join("Trip")).unwrap();
    fs::write(
        export.path().join(format!("Trip {}.md", "2b".repeat(16))),
        "# Trip\n\n![](Trip/photo.png)\n",
    )
    .unwrap();
    let photo = export.path().join("Trip/photo.png");
    fs::write(&photo, "not really a png").unwrap();
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    crate::modules::testing::opened(root);
    fs::write(root.join("Home.md"), "Mine\n").unwrap();

    // Prepare: the attachment can't be read, so the import fails after writing the pages
    fs::set_permissions(&photo, fs::Permissions::from_mode(0o000)).unwrap();
    let failed = import_notion(root, export.path(), &|_| {});
    fs::set_permissions(&photo, fs::Permissions::from_mode(0o644)).unwrap();

    assert!(failed.is_err());
    let names: Vec<String> = files::list(root)
        .unwrap()
        .into_iter()
        .map(|e| e.path)
        .collect();
    assert_eq!(names, vec!["Home.md"]);
    let staging = fs::read_dir(workspace::local_dir(root).unwrap())
        .map(|r| {
            r.flatten()
                .filter(|e| e.file_name().to_string_lossy().starts_with("import-"))
                .count()
        })
        .unwrap_or(0);
    assert_eq!(staging, 0, "the staging folder is removed");
    assert!(!git::has_commits(root));

    // Trying again imports under the same names
    import_notion(root, export.path(), &|_| {}).unwrap();
    assert!(root.join("trip/photo.png").is_file());
    let status = git::run_ok(root, &["status", "--porcelain"]).unwrap();
    assert_eq!(status.trim(), "?? Home.md");
}
