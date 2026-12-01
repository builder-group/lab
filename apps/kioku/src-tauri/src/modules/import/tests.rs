//! Imports `e2e/fixtures/notion-export`, a small made-up export in Notion's format, packed the way Notion
//! delivers big exports: a zip holding a `…-Part-1.zip`.

use super::*;
use crate::environment::git;
use crate::modules::database::query::{self, RowQuery};
use crate::modules::files;
use crate::modules::index;
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use zip::write::SimpleFileOptions;

fn fixture() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("../e2e/fixtures/notion-export");
}

fn zip_folder(dir: &Path, out: &Path) {
    let mut writer = zip::ZipWriter::new(fs::File::create(out).unwrap());
    let mut stack = vec![dir.to_path_buf()];
    while let Some(next) = stack.pop() {
        for entry in fs::read_dir(&next).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            let name = files::relative(dir, &path);
            writer
                .start_file(name, SimpleFileOptions::default())
                .unwrap();
            writer.write_all(&fs::read(&path).unwrap()).unwrap();
        }
    }
    writer.finish().unwrap();
}

/// The download Notion gives: an outer zip with the part inside
fn notion_zip(temp: &Path) -> PathBuf {
    let part = temp.join("Export-Part-1.zip");
    zip_folder(&fixture(), &part);
    let outer = temp.join("export.zip");
    let mut writer = zip::ZipWriter::new(fs::File::create(&outer).unwrap());
    writer
        .start_file("Export-5e1f0c2a-Part-1.zip", SimpleFileOptions::default())
        .unwrap();
    writer.write_all(&fs::read(&part).unwrap()).unwrap();
    writer.finish().unwrap();
    return outer;
}

fn import_into(source: &Path) -> (tempfile::TempDir, ImportSummary) {
    let dir = tempfile::tempdir().unwrap();
    crate::environment::workspace::init(dir.path()).unwrap();
    // A page already there keeps its name
    fs::write(dir.path().join("Home.md"), "Mine\n").unwrap();
    let summary = import_notion(dir.path(), source, &|_| {}).unwrap();
    return (dir, summary);
}

fn read(root: &Path, path: &str) -> String {
    return fs::read_to_string(root.join(path)).unwrap_or_else(|e| panic!("{path}: {e}"));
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
fn imports_a_zipped_export_with_its_parts() {
    let temp = tempfile::tempdir().unwrap();
    let (dir, summary) = import_into(&notion_zip(temp.path()));
    let root = dir.path();

    assert_eq!(summary.databases, 3);
    assert_eq!(summary.rows, 7);
    assert_eq!(summary.attachments, 2);
    assert_eq!(summary.unresolved_relation_links, 0);
    // The linked view's own CSV
    assert_eq!(summary.skipped, 1);

    // Pages keep the hierarchy, without ids, and don't overwrite what was there
    assert_eq!(read(root, "Home.md"), "Mine\n");
    let home = read(root, "Home 2.md");
    assert!(home.starts_with(
        "Start at [[LifeOS]] or read [[Home 2/Ideas|Ideas?]] and [[Home 2/Order 12|Order #12]].\n\nMy focus is [[LifeOS/Pillars/Health]], see also [[Café Notes|my notes]] and [[Old page|an old page]].\n\n![](Home%202/Untitled.png)\n"
    ), "{home}");
    assert!(home.contains(
        "```kioku-view\ndatabase: LifeOS/Goals\nsort:\n  - property: Due\n    order: ascending\n"
    ));
    // Links in code stay as written
    assert!(home.contains("```\n[Health](LifeOS/Pillars/Pillars%20(DB)/Health%201a000000000000000000000000000006.md)\n```"));
    // A callout's `<aside>`, with Notion's default emoji as a note's
    assert_eq!(
        read(root, "Café Notes.md"),
        "Notes from the café.\n\n> [!note]\n> Order the bowl for [[LifeOS/Pillars/Health]]\n>\n> - oat milk\n"
    );
    assert_eq!(read(root, "Home 2/Ideas.md"), "What if pages were files?\n");
    assert_eq!(
        read(root, "Home 2/Order 12.md"),
        "![receipt.png](Order%2012/receipt.png)\n"
    );
    assert!(root.join("Home 2/Order 12/receipt.png").is_file());
    assert!(root.join("Home 2/Untitled.png").is_file());

    // A wrapper page with text stays beside its database; one with only the database doesn't
    assert_eq!(
        read(root, "LifeOS/Pillars.md"),
        "The areas of life that matter.\n\n```kioku-view\ndatabase: LifeOS/Pillars\n```\n"
    );
    assert!(!root.join("LifeOS/Goals.md").exists());
    assert!(!root.join("LifeOS/Daily.md").exists());

    // The export names the relations `Pillar (DB)` and `Goals (DB)`, which lose the " (DB)" everywhere
    let goals = read(root, "LifeOS/Goals/database.yaml");
    assert_eq!(
        goals,
        "$kioku: database@1\nproperties:\n  - name: Status\n    type: select\n    options:\n      - Active\n      - Done\n  - name: Due\n    type: date\n  - name: Done\n    type: checkbox\n  - name: Tags\n    type: multi_select\n    options:\n      - Outdoor\n      - Reading\n      - Sport\n      - Work\n  - name: Budget\n    type: number\n    format: currency\n    currency: USD\n  - name: Pillar\n    type: relation\n    database: LifeOS/Pillars\n    reverse: Goals\n  - name: Notes\n    type: text\n\nviews:\n  - name: From Notion\n    sort:\n      - property: Due\n        order: descending\n"
    );
    assert_eq!(
        read(root, "LifeOS/Goals/Run a marathon.md"),
        "---\nStatus: Active\nDue: 2023-06-01\nDone: false\nTags: [Sport, Outdoor]\nBudget: 120\nPillar: \"[[LifeOS/Pillars/Health]]\"\nNotes: \"Slow and steady,\\nthen faster\"\n---\nSee [[LifeOS/Goals/Run a marathon/Training plan]].\n"
    );
    assert!(read(root, "LifeOS/Goals/Read 20 books.md")
        .contains("Due: { start: 2024-01-01, end: 2024-12-31 }\n"));
    let ship = read(root, "LifeOS/Goals/Ship Kioku.md");
    assert!(ship.contains("Due: 2026-11-27T09:30\n"));
    // A paragraph after the properties is page text, even when it looks like one
    assert!(ship.ends_with("---\nNote: this line is page text, not a property.\n"));
    assert!(root
        .join("LifeOS/Goals/Run a marathon/Training plan.md")
        .is_file());

    // The Notion link property is left out, and the relation is stored on one side only
    let daily = read(root, "LifeOS/Daily/database.yaml");
    assert!(!daily.contains("_month"));
    assert!(daily.contains(
        "  - name: Goal\n    type: relation\n    database: LifeOS/Goals\n    reverse: Days\n"
    ));
    assert!(!goals.contains("Days"));
    assert_eq!(
        read(root, "LifeOS/Daily/17.06.md"),
        "---\n\"*Date\": 2023-06-17\nMeditation: true\nSteps: 4978\nMood: Good\nGoal: \"[[LifeOS/Goals/Run a marathon]]\"\n---\n```kioku-view\ndatabase: LifeOS/Goals\nfilter:\n  - property: Days\n    contains: this\n# The filter is a guess from the property Notion's view filtered by\n```\n"
    );

    // Relations resolve both ways through the index
    let pillars = rows(root, "LifeOS/Pillars");
    let health = pillars.iter().find(|r| r["title"] == "Health").unwrap();
    assert_eq!(titles(health, "Goals"), ["Read 20 books", "Run a marathon"]);
    let goal_rows = rows(root, "LifeOS/Goals");
    let marathon = goal_rows
        .iter()
        .find(|r| r["title"] == "Run a marathon")
        .unwrap();
    assert_eq!(titles(marathon, "Pillar"), ["Health"]);
    assert_eq!(titles(marathon, "Days"), ["17.06"]);

    // The report is a page, and the import is one version with nothing left to review
    let report = read(root, "Imported from Notion.md");
    assert!(report.contains("| Databases | 3 |"));
    assert!(report.contains("LifeOS/Daily → _month"));
    assert!(
        report.contains("LifeOS/Goals → Status"),
        "a select that looks like a status"
    );
    let log = git::run_ok(root, &["log", "--format=%s"]).unwrap();
    assert_eq!(log.trim(), "Import from Notion");
    let status = git::run_ok(root, &["status", "--porcelain"]).unwrap();
    assert_eq!(status.trim(), "?? Home.md");
}

#[test]
fn imports_an_extracted_folder() {
    let (dir, summary) = import_into(&fixture());
    assert_eq!(summary.rows, 7);
    assert!(dir.path().join("LifeOS/Pillars/Health.md").is_file());
}

/// A made-up export folder with a database of codes, pages whose titles start with dots and a page with
/// an attachment
fn crafted_export() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let id = |n: u32| format!("2b{n:030}");
    let files = [
        (
            format!("Codes (DB) {}.md", id(1)),
            format!(
                "# Codes (DB)\n\n[Codes (DB)](Codes%20(DB)%20{}_all.csv)\n",
                id(1)
            ),
        ),
        (
            format!("Codes (DB) {}_all.csv", id(1)),
            "Name,Zip,Ref,Price,Code\nA,01067,12345678901234567890,1.10,0x1F\nB,10115,1,2,0o17\n"
                .to_string(),
        ),
        (
            format!("Codes (DB)/A {}.md", id(2)),
            "# A\n\nZip: 01067\nRef: 12345678901234567890\nPrice: 1.10\nCode: 0x1F\n".to_string(),
        ),
        (
            format!("Codes (DB)/B {}.md", id(3)),
            "# B\n\nZip: 10115\nRef: 1\nPrice: 2\nCode: 0o17\n".to_string(),
        ),
        (
            format!(".plan {}.md", id(4)),
            "# .plan\n\nPlans\n".to_string(),
        ),
        (format!("... {}.md", id(5)), "# ...\n\nDots\n".to_string()),
        (
            format!("Trip {}.md", id(6)),
            "# Trip\n\n![](Trip/photo.png)\n".to_string(),
        ),
        ("Trip/photo.png".to_string(), "not really a png".to_string()),
    ];
    for (path, content) in files {
        let path = dir.path().join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }
    return dir;
}

#[test]
fn keeps_values_that_yaml_or_numbers_would_change() {
    let export = crafted_export();
    let (dir, _) = import_into(export.path());
    let root = dir.path();
    let schema = read(root, "Codes/database.yaml");
    assert!(!schema.contains("type: number"), "{schema}");
    assert_eq!(
        read(root, "Codes/A.md"),
        "---\nZip: \"01067\"\nRef: \"12345678901234567890\"\nPrice: \"1.10\"\nCode: \"0x1F\"\n---\n"
    );
    let rows = rows(root, "Codes");
    let b = rows.iter().find(|r| r["title"] == "B").unwrap();
    assert_eq!(b["properties"]["Zip"], json!("10115"));
    assert_eq!(b["properties"]["Code"], json!("0o17"));
}

#[test]
fn imports_pages_whose_titles_start_with_a_dot() {
    let export = crafted_export();
    let (dir, summary) = import_into(export.path());
    let root = dir.path();
    assert_eq!(read(root, "plan.md"), "Plans\n");
    assert_eq!(read(root, "Untitled.md"), "Dots\n");
    let report = read(root, &summary.report);
    assert!(report.contains("- .plan is [[plan]]"), "{report}");
    assert!(report.contains("- ... is [[Untitled]]"), "{report}");
}

#[cfg(unix)]
#[test]
fn leaves_the_workspace_as_it_was_when_an_import_fails() {
    use std::os::unix::fs::PermissionsExt;
    let export = crafted_export();
    let photo = export.path().join("Trip/photo.png");
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    crate::environment::workspace::init(root).unwrap();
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
    let staging = fs::read_dir(crate::environment::workspace::local_dir(root).unwrap())
        .map(|r| {
            r.flatten()
                .filter(|e| e.file_name().to_string_lossy().starts_with("import-"))
                .count()
        })
        .unwrap_or(0);
    assert_eq!(staging, 0, "the staging folder is removed");
    assert!(!git::has_commits(root));

    // Trying again imports under the same names
    let summary = import_notion(root, export.path(), &|_| {}).unwrap();
    assert_eq!(summary.report, "Imported from Notion.md");
    assert!(root.join("Codes/A.md").is_file());
    assert!(root.join("Trip/photo.png").is_file());
    assert!(!root.join("Codes 2").exists());
    let status = git::run_ok(root, &["status", "--porcelain"]).unwrap();
    assert_eq!(status.trim(), "?? Home.md");
}

#[test]
fn refuses_what_isnt_an_export() {
    let dir = tempfile::tempdir().unwrap();
    let empty = tempfile::tempdir().unwrap();
    assert!(import_notion(dir.path(), empty.path(), &|_| {}).is_err());
    let not_zip = empty.path().join("notes.zip");
    fs::write(&not_zip, "hello").unwrap();
    assert!(import_notion(dir.path(), &not_zip, &|_| {}).is_err());
}

#[test]
fn pairs_two_way_relations_on_the_side_with_fewer_links() {
    let mut import = Import::new(Path::new("/nonexistent"), &Export::empty()).unwrap();
    // Two databases, goals with one pillar each and pillars listing their goals
    for (folder, rows) in [("Pillars", vec!["Health"]), ("Goals", vec!["Run", "Read"])] {
        let d = import.databases.len();
        import.databases.push(Database::for_test(folder));
        for title in rows {
            import.pages.push(Page::for_test(title, d));
            let p = import.pages.len() - 1;
            import.databases[d].rows.push(p);
        }
    }
    let (health, run, read) = (0, 1, 2);
    import.databases[0].properties.push(Prop {
        name: "Goals".into(),
        source: "Goals".into(),
        kind: Kind::Relation {
            target: 1,
            reverse: None,
        },
    });
    import.databases[1].properties.push(Prop {
        name: "Pillar".into(),
        source: "Pillar".into(),
        kind: Kind::Relation {
            target: 0,
            reverse: None,
        },
    });
    import.pages[health]
        .relations
        .insert("Goals".into(), vec![RelLink::Row(run), RelLink::Row(read)]);
    // Notion's sides can disagree; the stored side gets the links of both
    import.pages[run]
        .relations
        .insert("Pillar".into(), vec![RelLink::Row(health)]);
    import.pair_relations();
    assert!(matches!(
        &import.databases[1].properties[0].kind,
        Kind::Relation { target: 0, reverse: Some(name) } if name == "Goals"
    ));
    assert!(matches!(
        &import.databases[0].properties[0].kind,
        Kind::ReverseOf { database: 1, property } if property == "Pillar"
    ));
    assert_eq!(
        import.pages[read].relations["Pillar"],
        vec![RelLink::Row(health)]
    );
}

#[test]
fn reads_csv_cells() {
    assert_eq!(
        parse_csv("Name,Tags\r\n\"Run, fast\",\"say \"\"hi\"\"\nthere\"\nWalk,\n"),
        vec![
            vec!["Name".to_string(), "Tags".to_string()],
            vec!["Run, fast".to_string(), "say \"hi\"\nthere".to_string()],
            vec!["Walk".to_string(), String::new()],
        ]
    );
}

#[test]
fn makes_relative_urls() {
    assert_eq!(relative_url("Home", "Home/Shot 1.png"), "Shot%201.png");
    assert_eq!(relative_url("A/B", "C/x.png"), "../../C/x.png");
    assert_eq!(relative_url("", "A/x.png"), "A/x.png");
    assert_eq!(normalize("A/B/../../C/./x"), Some("C/x".to_string()));
    assert_eq!(normalize("../x"), None);
}

#[test]
fn strips_db_from_property_names_unless_taken() {
    let columns = [
        "*Week (DB)".to_string(),
        "Tags (DB)".to_string(),
        "Tags".to_string(),
    ];
    assert_eq!(property_name("*Week (DB)", &columns), "*Week");
    assert_eq!(property_name("Tags (DB)", &columns), "Tags (DB)");
    assert_eq!(property_name("Name (DB)", &columns), "Name (Notion)");
    assert_eq!(property_name(" (DB)", &columns), " (DB)");
}

/// A daily database as the real export has it: rows titled with a mention of their day, `@Today` among them,
/// zipped on the day of the export
#[test]
fn names_daily_pages_by_their_day_and_turns_mentions_into_dates() {
    let temp = tempfile::tempdir().unwrap();
    let id = |n: u32| format!("3c{n:030}");
    let files = [
        (
            format!("Daily (DB) {}.md", id(1)),
            format!(
                "# Daily (DB)\n\n[Daily (DB)](Daily%20(DB)%20{}_all.csv)\n",
                id(1)
            ),
        ),
        (
            format!("Daily (DB) {}_all.csv", id(1)),
            "Name,Date\n\"@December 30, 2023\",\"December 30, 2023\"\n@Today,\"August 31, 2026\"\n"
                .to_string(),
        ),
        (
            format!("Daily (DB)/@December 30, 2023 {}.md", id(2)),
            "# @December 30, 2023\n\nDate: December 30, 2023\n\nCall the bank @January 4, 2024 9:30 AM.\n"
                .to_string(),
        ),
        (
            format!("Daily (DB)/@Today {}.md", id(3)),
            format!(
                "# @Today\n\nDate: August 31, 2026\n\nAs on [@December 30, 2023](@December%2030,%202023%20{}.md), back @Tomorrow.\n",
                id(2)
            ),
        ),
    ];
    let zip_path = temp.path().join("export.zip");
    let mut writer = zip::ZipWriter::new(fs::File::create(&zip_path).unwrap());
    let options = SimpleFileOptions::default()
        .last_modified_time(zip::DateTime::from_date_and_time(2026, 8, 31, 6, 11, 0).unwrap());
    for (path, content) in files {
        writer.start_file(path, options).unwrap();
        writer.write_all(content.as_bytes()).unwrap();
    }
    writer.finish().unwrap();

    let (dir, _) = import_into(&zip_path);
    let root = dir.path();
    assert_eq!(
        read(root, "Daily/2023-12-30.md"),
        "---\nDate: 2023-12-30\n---\nCall the bank @2024-01-04T09:30.\n"
    );
    assert_eq!(
        read(root, "Daily/2026-08-31.md"),
        "---\nDate: 2026-08-31\n---\nAs on [[Daily/2023-12-30]], back @2026-09-01.\n"
    );
}
