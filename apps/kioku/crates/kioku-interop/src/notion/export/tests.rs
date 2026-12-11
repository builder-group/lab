//! Imports `tests/e2e/fixtures/notion-export`, a small made-up export in Notion's format, packed the way Notion
//! delivers big exports: a zip holding a `…-Part-1.zip`.

use super::*;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use zip::write::SimpleFileOptions;

fn fixture() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/e2e/fixtures/notion-export")
}

fn relative(root: &Path, path: &Path) -> String {
    let rel = path.strip_prefix(root).unwrap();
    rel.components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join("/")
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
            let name = relative(dir, &path);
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
    outer
}

/// A workspace's folder and, beside it, its local folder
fn workspace() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("workspace");
    fs::create_dir_all(&root).unwrap();
    let local = dir.path().join("local");
    (dir, root, local)
}

fn import_into(source: &Path) -> (tempfile::TempDir, PathBuf, Summary) {
    let (dir, root, local) = workspace();
    // A page already there keeps its name
    fs::write(root.join("Home.md"), "Mine\n").unwrap();
    let staged = stage(&root, &local, source, &|_| {}).unwrap();
    let summary = staged.move_in(&root, |_| Ok(())).unwrap();
    (dir, root, summary)
}

fn read(root: &Path, path: &str) -> String {
    fs::read_to_string(root.join(path)).unwrap_or_else(|e| panic!("{path}: {e}"))
}

#[test]
fn imports_a_zipped_export_with_its_parts() {
    let temp = tempfile::tempdir().unwrap();
    let (_dir, root, summary) = import_into(&notion_zip(temp.path()));
    let root = root.as_path();

    assert_eq!(summary.databases, 3);
    assert_eq!(summary.rows, 7);
    assert_eq!(summary.attachments, 2);
    assert_eq!(summary.unresolved_relation_links, 0);
    // The linked view's own CSV
    assert_eq!(summary.skipped, 1);

    // Pages keep the hierarchy and their titles, named by their slugs, and don't overwrite what was there
    assert_eq!(read(root, "Home.md"), "Mine\n");
    let home = read(root, "home-2.md");
    assert!(home.starts_with(
        "---\ntitle: Home\n---\nStart at [[life-hub]] or read [[home-2/ideas]] and [[home-2/order-12]].\n\nMy focus is [[life-hub/pillars/health]], see also [[café-notes|my notes]] and [[Old page|an old page]].\n\n![](home-2/untitled.png)\n"
    ), "{home}");
    assert!(home.contains(
        "```kioku.view@1\nviews:\n  - name: From Notion\n    database: life-hub/goals\n    sort:\n      - property: Due\n        direction: ascending\n"
    ));
    assert_eq!(read(root, "kioku.yaml"), "format: 1\n");
    // Links in code stay as written
    assert!(home.contains("```\n[Health](Life%20Hub/Pillars/Pillars%20(DB)/Health%201a000000000000000000000000000006.md)\n```"));
    // A callout's `<aside>`, with Notion's default emoji as a note's, and one without an emoji as a callout without
    assert_eq!(
        read(root, "café-notes.md"),
        "---\ntitle: Café Notes\n---\nNotes from the café.\n\n> [!note]\n> Order the bowl for [[life-hub/pillars/health]]\n>\n> - oat milk\n\n> [!note] {icon=none}\n> Pay at the counter.\n"
    );
    assert_eq!(
        read(root, "home-2/ideas.md"),
        "---\ntitle: Ideas?\n---\nWhat if pages were files?\n"
    );
    assert_eq!(
        read(root, "home-2/order-12.md"),
        "---\ntitle: \"Order #12\"\n---\n![receipt.png](order-12/receipt.png)\n"
    );
    assert!(root.join("home-2/order-12/receipt.png").is_file());
    assert!(root.join("home-2/untitled.png").is_file());

    // A wrapper page with text stays beside its database; one with only the database doesn't
    assert_eq!(
        read(root, "life-hub/pillars.md"),
        "---\ntitle: Pillars\n---\nThe areas of life that matter.\n\n```kioku.view@1\ndatabase: life-hub/pillars\n```\n"
    );
    assert!(!root.join("life-hub/goals.md").exists());
    assert!(!root.join("life-hub/daily-db.md").exists());

    // The export names the relations `Pillar (DB)` and `Goals (DB)`, kept as Notion names them
    let goals = read(root, "life-hub/goals/database.yaml");
    assert_eq!(
        goals,
        "title: Goals\nproperties:\n  - name: Status\n    type: select\n    options: [Active, Done]\n  - name: Due\n    type: date\n  - name: Done\n    type: checkbox\n  - name: Tags\n    type: multi_select\n    options: [Outdoor, Reading, Sport, Work]\n  - name: Budget\n    type: number\n    format: currency\n    currency: USD\n  - name: Pillar (DB)\n    type: relation\n    database: life-hub/pillars\n    reverse: Goals (DB)\n  - name: Notes\n    type: text\n\nviews:\n  - name: From Notion\n    sort:\n      - property: Due\n        direction: descending\n"
    );
    assert_eq!(
        read(root, "life-hub/goals/run-a-marathon.md"),
        "---\ntitle: Run a marathon\nStatus: Active\nDue: 2023-06-01\nDone: false\nTags: [Sport, Outdoor]\nBudget: 120\nPillar (DB):\n  - \"[[life-hub/pillars/health]]\"\nNotes: |-\n  Slow and steady,\n  then faster\n---\nSee [[life-hub/goals/run-a-marathon/training-plan]].\n"
    );
    assert!(read(root, "life-hub/goals/read-20-books.md")
        .contains("Due: { start: 2024-01-01, end: 2024-12-31 }\n"));
    let ship = read(root, "life-hub/goals/ship-kioku.md");
    assert!(ship.contains("Due: 2026-11-27T09:30\n"));
    // A paragraph after the properties is page text, even when it looks like one
    assert!(ship.ends_with("---\nNote: this line is page text, not a property.\n"));
    assert!(root
        .join("life-hub/goals/run-a-marathon/training-plan.md")
        .is_file());

    // The Notion link property is left out, and the relation is stored on one side only
    let daily = read(root, "life-hub/daily-db/database.yaml");
    assert!(!daily.contains("_month"));
    assert!(daily.contains(
        "  - name: Goal\n    type: relation\n    database: life-hub/goals\n    reverse: Days\n"
    ));
    assert!(!goals.contains("Days"));
    assert_eq!(
        read(root, "life-hub/daily-db/17-06.md"),
        "---\ntitle: \"17.06\"\n\"*Date\": 2023-06-17\nMeditation: true\nSteps: 4978\nMood: Good\nGoal:\n  - \"[[life-hub/goals/run-a-marathon]]\"\n---\n```kioku.view@1\nviews:\n  - name: From Notion\n    database: life-hub/goals\n    filter:\n      - property: Days\n        contains: $this\n# The filter is a guess from the property Notion's view filtered by\n```\n"
    );

    // The report is a page
    assert_eq!(summary.report, "imported-from-notion.md");
    let report = read(root, &summary.report);
    assert!(report.starts_with("---\ntitle: Imported from Notion\n---\n"));
    assert!(report.contains("| Databases | 3 |"));
    assert!(report.contains("life-hub/daily-db → _month"));
    assert!(
        report.contains("life-hub/goals → Status"),
        "a select that looks like a status"
    );
}

#[test]
fn imports_an_extracted_folder() {
    let (_dir, root, summary) = import_into(&fixture());
    assert_eq!(summary.rows, 7);
    assert!(root.join("life-hub/pillars/health.md").is_file());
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
    dir
}

#[test]
fn keeps_values_that_yaml_or_numbers_would_change() {
    let export = crafted_export();
    let (_dir, root, _) = import_into(export.path());
    let root = root.as_path();
    let schema = read(root, "codes-db/database.yaml");
    assert!(schema.starts_with("title: Codes (DB)\n"));
    assert!(!schema.contains("type: number"), "{schema}");
    assert_eq!(
        read(root, "codes-db/a.md"),
        "---\ntitle: A\nZip: \"01067\"\nRef: \"12345678901234567890\"\nPrice: \"1.10\"\nCode: \"0x1F\"\n---\n"
    );
}

#[test]
fn keeps_titles_that_start_with_a_dot_or_name_nothing() {
    let export = crafted_export();
    let (_dir, root, _) = import_into(export.path());
    let root = root.as_path();
    assert_eq!(read(root, "plan.md"), "---\ntitle: .plan\n---\nPlans\n");
    assert_eq!(read(root, "untitled.md"), "---\ntitle: ...\n---\nDots\n");
}

#[test]
fn moves_the_files_back_when_the_version_fails() {
    let export = crafted_export();
    let (_dir, root, local) = workspace();
    fs::write(root.join("Home.md"), "Mine\n").unwrap();

    let staged = stage(&root, &local, export.path(), &|_| {}).unwrap();
    let failed = staged.move_in(&root, |moved| {
        assert!(moved.contains(&"codes-db".to_string()), "{moved:?}");
        Err("no version".to_string())
    });
    assert!(matches!(failed, Err(crate::ImportError::Commit(message)) if message == "no version"));
    let names: Vec<String> = fs::read_dir(&root)
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .collect();
    assert_eq!(names, vec!["Home.md"]);
    let staging = fs::read_dir(&local).map(|r| r.count()).unwrap_or(0);
    assert_eq!(staging, 0, "the staging folder is removed");

    // Trying again imports under the same names
    let staged = stage(&root, &local, export.path(), &|_| {}).unwrap();
    let summary = staged.move_in(&root, |_| Ok(())).unwrap();
    assert_eq!(summary.report, "imported-from-notion.md");
    assert!(root.join("codes-db/a.md").is_file());
    assert!(!root.join("codes-db-2").exists());
}

#[test]
fn refuses_what_isnt_an_export() {
    let (_dir, root, local) = workspace();
    let empty = tempfile::tempdir().unwrap();
    assert!(stage(&root, &local, empty.path(), &|_| {}).is_err());
    let not_zip = empty.path().join("notes.zip");
    fs::write(&not_zip, "hello").unwrap();
    assert!(stage(&root, &local, &not_zip, &|_| {}).is_err());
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
fn resolves_relative_paths() {
    assert_eq!(normalize("A/B/../../C/./x"), Some("C/x".to_string()));
    assert_eq!(normalize("../x"), None);
}

/// A daily database as the real export has it: rows titled with a mention of their day, `@Today` among them,
/// zipped on the day of the export
#[test]
fn titles_daily_pages_with_a_mention_of_their_day_names_them_by_it_and_turns_mentions_into_dates() {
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
            format!("Since @Today {}.md", id(4)),
            format!(
                "# Since @Today\n\n[Since @Today](Since%20@Today%20{}_all.csv)\n",
                id(4)
            ),
        ),
        (
            format!("Since @Today {}_all.csv", id(4)),
            "Name\nTea\n".to_string(),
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

    let (_dir, root, _) = import_into(&zip_path);
    let root = root.as_path();
    // A title keeps its mention of the day, Kioku's as in text, and is named by the day
    assert_eq!(
        read(root, "daily-db/2023-12-30.md"),
        "---\ntitle: \"@2023-12-30\"\nDate: 2023-12-30\n---\nCall the bank @2024-01-04T09:30.\n"
    );
    assert_eq!(
        read(root, "daily-db/2026-08-31.md"),
        "---\ntitle: \"@2026-08-31\"\nDate: 2026-08-31\n---\nAs on [[daily-db/2023-12-30]], back @2026-09-01.\n"
    );
    // So does a database's
    let database = read(root, "since-2026-08-31/database.yaml");
    assert!(
        database.starts_with("title: Since @2026-08-31\n"),
        "{database}"
    );
}
