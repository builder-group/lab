//! The API import in the app, against `tests/e2e/fixtures/notion-api` with Kioku's own database engine: it writes
//! `kioku-interop`'s golden files, which the crate's tests check with a stand-in for the engine, as one version the
//! app reads without problems.

use super::*;
use crate::modules::database::definition;
use crate::modules::database::query::{self, RowQuery};
use crate::modules::database::view_blocks::{self, ViewBlock};
use crate::modules::{files, index};
use kioku_interop::notion::api::Zone;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

fn fixture() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/e2e/fixtures/notion-api");
}

fn golden() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../crates/kioku-interop/src/notion/api/golden");
}

fn no_stop() -> Arc<AtomicBool> {
    return Arc::new(AtomicBool::new(false));
}

fn done(outcome: Outcome) -> ImportSummary {
    return match outcome {
        Outcome::Done(summary) => summary,
        Outcome::Stopped => panic!("the import stopped"),
    };
}

fn copy_dir(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap().flatten() {
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

fn files_under(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
            if entry.file_name() == ".git" {
                continue;
            }
            if entry.path().is_dir() {
                stack.push(entry.path());
            } else {
                out.push(entry.path());
            }
        }
    }
    return out;
}

/// Every file of the workspace but git's, with the report's date left out
fn tree(root: &Path) -> BTreeMap<String, String> {
    return files_under(root)
        .into_iter()
        .map(|path| {
            let text = String::from_utf8_lossy(&fs::read(&path).unwrap()).to_string();
            let text = text
                .split_inclusive('\n')
                .map(
                    |line| match line.starts_with("Imported from Notion's API on ") {
                        true => "Imported from Notion's API on DATE.\n",
                        false => line,
                    },
                )
                .collect();
            return (files::relative(root, &path), text);
        })
        .collect();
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

#[test]
fn writes_the_golden_files_as_one_version_the_app_reads_without_problems() {
    let recorded = tempfile::tempdir().unwrap();
    copy_dir(&fixture(), recorded.path());
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let options = Options {
        zone: Zone::Fixed(chrono::FixedOffset::east_opt(0).unwrap()),
        ..Options::default()
    };
    let source = Source::Replay(recorded.path().to_path_buf());
    let summary = done(import(root, source, options, &|_| {}, no_stop()).unwrap());
    assert_eq!((summary.pages, summary.databases, summary.rows), (4, 8, 12));

    // Kioku's engine reads formulas as the crate's stand-in does
    let written = tree(root);
    let expected = tree(&golden());
    assert_eq!(
        written.keys().collect::<Vec<_>>(),
        expected.keys().collect::<Vec<_>>()
    );
    for (name, text) in &expected {
        assert_eq!(&written[name], text, "{name}");
    }

    let log = crate::environment::git::run(root, &["log", "--format=%s"]).unwrap();
    assert_eq!(log.stdout.trim(), "Import from Notion");
    for (name, text) in &written {
        if name.ends_with("database.yaml") {
            let definition = definition::parse(text);
            let problems: Vec<&str> = definition
                .diagnostics
                .iter()
                .map(|d| d.message.as_str())
                .collect();
            assert!(problems.is_empty(), "{name}: {problems:?}");
        }
    }

    // Relations resolve to rows, and the other side is the index's
    let projects = rows(root, "life-hub/projects");
    let kioku = projects.iter().find(|r| r["title"] == "Kioku").unwrap();
    let tasks: Vec<&str> = kioku["properties"]["Tasks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["title"].as_str().unwrap())
        .collect();
    assert_eq!(tasks, ["Buy milk", "Write report"]);
    assert_eq!(kioku["properties"]["Task count"], json!(2));

    // A synced block's copies show its original
    let shown = crate::modules::pages::blocks::read_embed(
        root,
        "life-hub/weekly-review.md",
        "life-hub#^synced-text",
        &[],
    )
    .unwrap();
    assert!(
        matches!(&shown, crate::modules::pages::blocks::EmbedTarget::Block { path, is_synced: true, .. } if path == "life-hub.md"),
        "{shown:?}"
    );
}

/// Imports a recording of a real workspace, `KIOKU_NOTION_RECORDING`, and checks what it wrote the way the app reads
/// it: every `database.yaml` without diagnostics, every view block, and every relation link naming a row. It prints
/// counts and problems by kind. The recording holds the person's pages, so it stays outside the repository and the
/// test is ignored by default. `KIOKU_NOTION_OUT` keeps the workspace there; `tests/real_pages.rs` and
/// `tests/real_pages_serialize.rs` of `kioku-markdown` then check its pages.
///
/// ```sh
/// KIOKU_NOTION_RECORDING=/path/to/recording cargo test real_recording -- --ignored --nocapture
/// ```
#[test]
#[ignore = "needs KIOKU_NOTION_RECORDING, a recording of a real workspace"]
fn imports_a_real_recording_the_app_reads_without_problems() {
    use crate::modules::database::schema::{Kind, Schemas};
    let recorded = PathBuf::from(std::env::var("KIOKU_NOTION_RECORDING").unwrap());
    let kept = std::env::var("KIOKU_NOTION_OUT").ok().map(PathBuf::from);
    let temp = tempfile::tempdir().unwrap();
    let root = kept.clone().unwrap_or(temp.path().to_path_buf());
    if kept.is_some() && root.exists() {
        fs::remove_dir_all(&root).unwrap();
    }
    fs::create_dir_all(&root).unwrap();
    let source = Source::Replay(recorded);
    let summary = done(import(&root, source, Options::default(), &|_| {}, no_stop()).unwrap());
    println!("{}", serde_json::to_string_pretty(&summary).unwrap());

    let mut problems: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut add = |kind: &str, what: String| {
        problems.entry(kind.to_string()).or_default().push(what);
    };
    let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
    let schemas = Schemas::load(&root).unwrap();
    for folder in schemas.folders() {
        *counts.entry("databases").or_default() += 1;
        let read = schemas.definition(&folder).unwrap();
        let database = definition::database(&folder, &read, &schemas);
        *counts.entry("saved views").or_default() += database.views.len();
        for diagnostic in database.diagnostics {
            add("database.yaml", definition::refusal(&folder, &diagnostic));
        }
    }
    // What views say didn't come over, by its first words
    let mut notes: BTreeMap<String, usize> = BTreeMap::new();
    for path in files_under(&root) {
        let name = files::relative(&root, &path);
        let is_text = name.ends_with(".md") || name.ends_with("database.yaml");
        if !is_text || name.starts_with('.') {
            continue;
        }
        let text = fs::read_to_string(&path).unwrap();
        for (_, note) in text.lines().filter_map(|l| l.split_once("# From Notion: ")) {
            let words: Vec<&str> = note.split(' ').take(4).collect();
            *notes.entry(words.join(" ")).or_default() += 1;
        }
        if !name.ends_with(".md") {
            continue;
        }
        *counts.entry("pages").or_default() += 1;
        for (n, block) in text.split("```kioku.view@1\n").enumerate().skip(1) {
            // Inside a callout or a quote, its lines start with `>`
            let yaml: String = block
                .split("```")
                .next()
                .unwrap_or_default()
                .lines()
                .map(|mut line| {
                    while let Some(rest) = line.strip_prefix("> ").or(line.strip_prefix('>')) {
                        line = rest;
                    }
                    format!("{line}\n")
                })
                .collect();
            let yaml = yaml.as_str();
            *counts.entry("view blocks").or_default() += 1;
            if let ViewBlock::Database {
                database: Some(database),
                ..
            } = view_blocks::read(yaml)
            {
                *counts.entry("inline databases").or_default() += 1;
                let folder = schemas.find_folder(&database).unwrap_or_default();
                let read = schemas.definition(&folder).unwrap();
                if definition::database(&folder, &read, &schemas).views.len() > 1 {
                    *counts
                        .entry("inline databases of several views")
                        .or_default() += 1;
                }
            }
            if let Err(error) = view_blocks::check(&schemas, yaml) {
                add("view block", format!("{name} #{n}: {error}"));
            }
        }
        // Relation links name rows of their database
        let parent = kioku_format::names::parent(name.trim_end_matches(".md"));
        let Some(schema) = schemas.get(parent) else {
            continue;
        };
        let (front, _) = kioku_format::frontmatter::parse(&text);
        for property in &schema.properties {
            let Kind::Relation { database, .. } = &property.kind else {
                continue;
            };
            let values = match front.get(&property.name) {
                Some(Value::Array(items)) => items.clone(),
                Some(value) => vec![value.clone()],
                None => continue,
            };
            for value in values {
                *counts.entry("relation links").or_default() += 1;
                let target = value
                    .as_str()
                    .and_then(|v| v.strip_prefix("[["))
                    .and_then(|v| v.strip_suffix("]]"));
                let is_row = target.is_some_and(|t| {
                    root.join(format!("{database}/{t}.md")).is_file()
                        || root.join(format!("{t}.md")).is_file()
                });
                if !is_row {
                    add("relation", format!("{name}: {} → {value}", property.name));
                }
            }
        }
    }
    println!("{counts:?}");
    println!("\nNotes in views:");
    for (note, count) in &notes {
        println!("  {count} {note}");
    }
    for (kind, list) in &problems {
        println!("\n{kind}: {}", list.len());
        for what in list.iter().take(40) {
            println!("  {what}");
        }
    }
}
