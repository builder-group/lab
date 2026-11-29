//! `serialize` over the corpus: untouched pages come back byte for byte, however much of the tree is written
//! out, a one-character edit at the deepest line changes that line only, and a list moved out of its item reads
//! as moved.

mod support;

use std::fs;
use std::path::{Path, PathBuf};

use kioku_markdown::{parse, serialize, EditDocument};
use support::{
    changed_lines, edit_deepest, lift_children, meaning, opened, placed_match, save, untouched,
    written,
};

fn corpus() -> Vec<(PathBuf, String)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/corpus");
    let mut cases: Vec<_> = fs::read_dir(&dir)
        .expect("corpus folder")
        .map(|entry| entry.expect("corpus entry").path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "md"))
        .collect();
    cases.sort();
    cases
        .into_iter()
        .map(|path| {
            let text = fs::read_to_string(&path).expect("corpus case is UTF-8");
            (path, text)
        })
        .collect()
}

fn name(path: &Path) -> String {
    path.file_name().unwrap().to_string_lossy().into_owned()
}

#[test]
fn untouched_pages_come_back_byte_for_byte() {
    let mut failures = Vec::new();
    for (path, text) in corpus() {
        let document = parse(&text);
        let edits: [(&str, EditDocument); 3] = [
            ("untouched", untouched(&document)),
            ("opened", opened(&document)),
            ("written", written(&document)),
        ];
        for (how, edit) in edits {
            match save(&edit, &text) {
                Ok(output) if output.text == text => {
                    if let Err(error) = placed_match(&output) {
                        failures.push(format!("{} {how}: spans: {error}", name(&path)));
                    }
                    if how != "written" && !output.changes.is_empty() {
                        failures.push(format!(
                            "{} {how}: changes {:?}",
                            name(&path),
                            output.changes
                        ));
                    }
                }
                Ok(output) => failures.push(format!(
                    "{} {how}: differs\n--- original\n{text}\n--- output\n{}",
                    name(&path),
                    output.text
                )),
                Err(error) => failures.push(format!("{} {how}: {error}", name(&path))),
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n\n"));
}

#[test]
fn an_edit_at_the_deepest_line_changes_that_line_only() {
    let mut failures = Vec::new();
    for (path, text) in corpus() {
        let document = parse(&text);
        for keep_line in [true, false] {
            let how = if keep_line {
                "kept line"
            } else {
                "written line"
            };
            let Some((edit, expected)) = edit_deepest(&document, keep_line) else {
                continue;
            };
            let output = match save(&edit, &text) {
                Ok(output) => output,
                Err(error) => {
                    failures.push(format!("{} {how}: {error}", name(&path)));
                    continue;
                }
            };
            if changed_lines(&text, &output.text) != Some(1) {
                failures.push(format!(
                    "{} {how}: {:?} lines changed\n--- original\n{text}\n--- output\n{}",
                    name(&path),
                    changed_lines(&text, &output.text),
                    output.text
                ));
            }
            if meaning(&parse(&output.text)) != meaning(&expected) {
                failures.push(format!(
                    "{} {how}: reads differently\n{}",
                    name(&path),
                    output.text
                ));
            }
            if let Err(error) = placed_match(&output) {
                failures.push(format!("{} {how}: spans: {error}", name(&path)));
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n\n"));
}

#[test]
fn a_list_moved_out_of_its_item_reads_as_moved() {
    let mut failures = Vec::new();
    let mut cases = 0;
    for (path, text) in corpus() {
        let document = parse(&text);
        let Some((edit, expected)) = lift_children(&document) else {
            continue;
        };
        cases += 1;
        match save(&edit, &text) {
            Ok(output) => {
                if meaning(&parse(&output.text)) != meaning(&expected) {
                    failures.push(format!(
                        "{}: reads differently\n{}",
                        name(&path),
                        output.text
                    ));
                }
                if let Err(error) = placed_match(&output) {
                    failures.push(format!("{}: spans: {error}", name(&path)));
                }
            }
            Err(error) => failures.push(format!("{}: {error}", name(&path))),
        }
    }
    assert!(cases > 0, "no corpus page holds a nested list");
    assert!(failures.is_empty(), "{}", failures.join("\n\n"));
}

#[test]
fn a_kept_span_that_isnt_a_node_is_refused() {
    let text = "One\n\nTwo\n";
    let edit: EditDocument =
        serde_json::from_str(r#"{"blocks": [{"span": [0, 2]}]}"#).expect("a payload");
    assert!(serialize(&edit, text).is_err());
}
