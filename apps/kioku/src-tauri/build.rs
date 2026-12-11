use std::path::Path;

fn main() {
    embed_example_apps();
    tauri_build::build()
}

/// Writes `example_apps.rs` into `OUT_DIR`: every file of the developers' workspace's example apps, which
/// `modules::apps::templates` starts new apps from and `get_app_guide` shows, as `(app id, path, text)`. An example
/// that isn't there yet embeds nothing.
fn embed_example_apps() {
    let apps =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/playground/workspace/.kioku/apps");
    println!("cargo:rerun-if-changed={}", apps.display());
    let mut found = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&apps) {
        for entry in entries.flatten() {
            let id = entry.file_name().to_string_lossy().to_string();
            if id.starts_with('.') || !entry.path().is_dir() {
                continue;
            }
            println!("cargo:rerun-if-changed={}", entry.path().display());
            collect(&entry.path(), "", &id, &mut found);
        }
    }
    found.sort();
    let mut code = String::from("&[\n");
    for (id, rel, path) in found {
        code.push_str(&format!(
            "    ({id:?}, {rel:?}, include_str!({:?})),\n",
            path.to_string_lossy()
        ));
    }
    code.push_str("]\n");
    let out = Path::new(&std::env::var("OUT_DIR").unwrap()).join("example_apps.rs");
    std::fs::write(out, code).unwrap();
}

fn collect(
    folder: &Path,
    prefix: &str,
    id: &str,
    out: &mut Vec<(String, String, std::path::PathBuf)>,
) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let rel = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        let path = entry.path();
        if path.is_dir() {
            println!("cargo:rerun-if-changed={}", path.display());
            collect(&path, &rel, id, out);
        } else if std::fs::read_to_string(&path).is_ok() {
            println!("cargo:rerun-if-changed={}", path.display());
            out.push((id.to_string(), rel, path));
        }
    }
}
