//! The catalog the app ships: every bundled pack must load, and every drawing must follow the art guide.

mod common;

use common::app_root;
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashSet};
use std::path::Path;
use yadori_core::{build_pack, validate_catalog, Pack, PackFile, PackFiles};

const CATALOG_PACKS: [&str; 3] = ["electrical-eu", "water-eu", "gas-diesel"];

fn read_folder(folder: &Path, name: &str) -> Vec<PackFile> {
    let directory = folder.join(name);
    if !directory.is_dir() {
        return Vec::new();
    }
    let mut files: Vec<PackFile> = std::fs::read_dir(directory)
        .unwrap()
        .map(|entry| {
            let file_name = entry.unwrap().file_name().into_string().unwrap();
            PackFile {
                text: std::fs::read_to_string(folder.join(name).join(&file_name)).unwrap(),
                path: format!("{name}/{file_name}"),
            }
        })
        .collect();
    files.sort_by(|a, b| a.path.cmp(&b.path));
    return files;
}

/// `port-kinds.parts.json` holds the kinds the parts need. It joins `port-kinds.json` when that file is there.
fn port_kinds(folder: &Path) -> String {
    let mut merged = json!({ "domains": [], "kinds": [] });
    for file in ["port-kinds.json", "port-kinds.parts.json"] {
        let Ok(text) = std::fs::read_to_string(folder.join(file)) else {
            continue;
        };
        let value: Value = serde_json::from_str(&text).unwrap();
        for section in ["domains", "kinds"] {
            let target = merged[section].as_array_mut().unwrap();
            for item in value[section].as_array().unwrap_or(&Vec::new()) {
                let is_known = target.iter().any(|existing| existing["id"] == item["id"]);
                if !is_known {
                    target.push(item.clone());
                }
            }
        }
    }
    return merged.to_string();
}

fn pack_files(folder: &Path) -> PackFiles {
    return PackFiles {
        pack: std::fs::read_to_string(folder.join("pack.json")).unwrap(),
        port_kinds: port_kinds(folder),
        parts: read_folder(folder, "parts"),
        art: read_folder(folder, "art"),
        tables: read_folder(folder, "tables"),
        rules: read_folder(folder, "rules"),
        guide: read_folder(folder, "guide"),
    };
}

fn catalog() -> Vec<(String, Pack)> {
    return CATALOG_PACKS
        .iter()
        .map(|name| {
            let folder = app_root().join("packs").join(name);
            let pack = build_pack(&pack_files(&folder)).unwrap_or_else(|issues| {
                let lines: Vec<String> = issues.iter().map(ToString::to_string).collect();
                panic!("{name} isn't a valid pack:\n{}", lines.join("\n"));
            });
            return (name.to_string(), pack);
        })
        .collect();
}

#[test]
fn every_bundled_pack_loads_and_they_agree_with_each_other() {
    let packs: Vec<Pack> = catalog().into_iter().map(|(_, pack)| pack).collect();
    let conflicts = validate_catalog(&packs);
    assert!(conflicts.is_empty(), "{conflicts:?}");
}

#[test]
fn drawings_follow_the_art_guide() {
    for (name, pack) in catalog() {
        for (path, svg) in &pack.art {
            let root_end = svg.find('>').unwrap();
            let root = &svg[..root_end];
            for banned in ["width=", "height=", "transform="] {
                assert!(!root.contains(banned), "{name}/{path}: `{banned}` on the root");
            }
            for banned in ["<text", "<image", "<filter", "<tspan", "font-"] {
                assert!(!svg.contains(banned), "{name}/{path}: holds `{banned}`");
            }
            assert!(svg.contains(r#"<g id="body">"#) || svg.contains(r#"<g id="barbs">"#), "{name}/{path}: no main layer");
            assert!(svg.contains(r#"<g id="detail">"#), "{name}/{path}: no detail group");
        }
    }
}

/// Layer names repeat across drawings by design. Anything a drawing refers to carries its own file name, so two
/// drawings in one page can't take each other's gradient.
#[test]
fn drawing_references_stay_unique_to_their_file() {
    for (name, pack) in catalog() {
        for (path, svg) in &pack.art {
            let stem = path.trim_start_matches("art/").trim_end_matches(".svg");
            for reference in svg.split("url(#").skip(1).chain(svg.split("href=\"#").skip(1)) {
                assert!(reference.starts_with(stem), "{name}/{path}: reference `{}` isn't prefixed", &reference[..reference.len().min(30)]);
            }
        }
    }
}

#[test]
fn parts_use_their_drawing_and_every_drawing_is_used() {
    for (name, pack) in catalog() {
        let used: BTreeSet<&str> = pack.parts.iter().filter_map(|part| part.art.as_deref()).collect();
        for path in pack.art.keys() {
            assert!(used.contains(path.as_str()), "{name}: {path} isn't used by a part");
        }
        for path in &used {
            assert!(pack.art.contains_key(*path), "{name}: {path} is missing");
        }
    }
}

/// A fact without a source reads as a guess, so anything known says where it comes from
#[test]
fn every_known_fact_names_a_source_that_says_how_it_can_be_read() {
    for (name, pack) in catalog() {
        for part in &pack.parts {
            let value = serde_json::to_value(part).unwrap();
            let mut missing = Vec::new();
            collect_unsourced(&value["body"], "body", &mut missing);
            for section in ["ports", "behaviours"] {
                for (index, item) in value[section].as_array().unwrap().iter().enumerate() {
                    collect_unsourced(&item["facts"], &format!("{section}.{index}"), &mut missing);
                }
            }
            collect_unsourced(&value["material"]["facts"], "material", &mut missing);
            assert!(missing.is_empty(), "{name}/{}: unsourced facts {missing:?}", part.id);
        }
    }
}

fn collect_unsourced(value: &Value, path: &str, missing: &mut Vec<String>) {
    let Some(object) = value.as_object() else {
        return;
    };
    for (key, fact) in object {
        if fact.is_object() && fact.get("value").is_some() && fact["source"].is_null() {
            missing.push(format!("{path}.{key}"));
        }
    }
}

#[test]
fn part_ids_are_unique_across_the_catalog_and_start_with_their_pack() {
    let mut seen = HashSet::new();
    for (name, pack) in catalog() {
        for part in &pack.parts {
            assert!(seen.insert(part.id.as_str().to_string()), "{} appears twice", part.id);
            assert!(part.id.as_str().starts_with(&format!("{name}/")), "{} isn't in {name}", part.id);
        }
    }
}
