//! Each `corpus/<case>.md` parses to the tree and extract in `corpus/<case>.ast.json`, and passes the span check.
//! `KIOKU_UPDATE_CORPUS=1 cargo test --test corpus` writes the expected files from the current parser; review the
//! diff before committing it.

mod common;

use std::fs;
use std::path::Path;

use kioku_markdown::{extract, parse};
use serde_json::json;

#[test]
fn corpus_matches_expected_trees() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/corpus");
    let update = std::env::var_os("KIOKU_UPDATE_CORPUS").is_some();
    let mut cases: Vec<_> = fs::read_dir(&dir)
        .expect("corpus folder")
        .map(|entry| entry.expect("corpus entry").path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "md"))
        .collect();
    cases.sort();
    assert!(!cases.is_empty(), "no corpus cases in {}", dir.display());
    let mut failures = Vec::new();
    for case in &cases {
        let text = fs::read_to_string(case).expect("corpus case is UTF-8");
        let document = parse(&text);
        let actual = json!({ "document": document, "extract": extract(&document) });
        let rendered = serde_json::to_string_pretty(&actual).expect("tree serializes") + "\n";
        let expected_path = case.with_extension("ast.json");
        if update {
            fs::write(&expected_path, &rendered).expect("write expected tree");
        } else {
            match fs::read_to_string(&expected_path) {
                Ok(expected) if expected == rendered => {}
                Ok(_) => failures.push(format!(
                    "{}: tree differs from {}",
                    case.display(),
                    expected_path.display()
                )),
                Err(_) => failures.push(format!(
                    "{}: no {}",
                    case.display(),
                    expected_path.display()
                )),
            }
        }
        // The tree reads back from its JSON, as the editor sends it
        let back: kioku_markdown::Document =
            serde_json::from_value(actual["document"].clone()).expect("tree reads back");
        assert_eq!(back, document, "{} round trip through JSON", case.display());
        let report = common::check(&text, &document);
        failures.extend(
            report
                .errors
                .iter()
                .map(|error| format!("{}: {error}", case.display())),
        );
    }
    assert!(
        failures.is_empty(),
        "{} failures:\n{}",
        failures.len(),
        failures.join("\n")
    );
}
