//! Checks that `src-tauri/src` depends downwards only, as docs/architecture/rust.md's layers say: each layer's code
//! names, as `crate::…`, only the layers it may use. Tests may use any layer, so test files and everything after a
//! file's first `#[cfg(test)]` are left out.

use std::path::{Path, PathBuf};

/// Each layer and the layers below it that it may use
const LAYERS: [(&str, &[&str]); 5] = [
    ("cli", &["app", "modules", "environment", "common"]),
    ("app", &["modules", "environment", "common"]),
    ("modules", &["environment", "common"]),
    ("environment", &["common"]),
    ("common", &[]),
];

#[test]
fn each_layer_uses_only_the_layers_below_it() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut problems = Vec::new();
    for (layer, below) in LAYERS {
        for file in rust_files(&src.join(layer)) {
            let text = std::fs::read_to_string(&file).unwrap();
            let code = match text.find("#[cfg(test)]") {
                Some(start) => &text[..start],
                None => &text,
            };
            for (other, _) in LAYERS {
                if other != layer
                    && !below.contains(&other)
                    && code.contains(&format!("crate::{other}::"))
                {
                    let name = file.strip_prefix(&src).unwrap_or(&file).display();
                    problems.push(format!("{name} uses {other}, which {layer} may not"));
                }
            }
        }
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

/// The `.rs` files under `folder`, without test files
fn rust_files(folder: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for entry in std::fs::read_dir(folder).unwrap().flatten() {
        let path = entry.path();
        if path.is_dir() {
            if path.file_name().is_some_and(|name| name != "tests") {
                files.extend(rust_files(&path));
            }
        } else if path.extension().is_some_and(|extension| extension == "rs")
            && path.file_name().is_some_and(|name| name != "tests.rs")
        {
            files.push(path);
        }
    }
    return files;
}
