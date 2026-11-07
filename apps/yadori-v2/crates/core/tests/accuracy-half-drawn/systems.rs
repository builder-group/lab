//! Van systems as project files, built from real catalog parts with no facts added or changed. They go through
//! `parse_project`, the same way the app opens a person's project.

use crate::model::{Case, RunSpec};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use yadori_core::project::Project;
use yadori_core::{build_pack, Pack, PackFile, PackFiles};

pub const PACKS: [&str; 3] = ["electrical-eu", "water-eu", "gas-diesel"];

const SUITE: &str = "accuracy-half-drawn";

pub fn suite_dir() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("tests").join(SUITE);
}

/// Where the writers put their reports: under the build folder, which git ignores
pub fn report_dir() -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("accuracy-reports").join(SUITE);
    fs::create_dir_all(&dir).unwrap();
    return dir;
}

pub fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> T {
    let text =
        fs::read_to_string(path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    return serde_json::from_str(&text)
        .unwrap_or_else(|error| panic!("{}: {error}", path.display()));
}

pub fn load_cases() -> Vec<Case> {
    let mut paths: Vec<PathBuf> = fs::read_dir(suite_dir().join("cases"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|e| e == "json"))
        .collect();
    paths.sort();
    let mut cases = Vec::new();
    for path in paths {
        let mut group: Vec<Case> = read_json(&path);
        cases.append(&mut group);
    }
    return cases;
}

fn pack_files(dir: &Path, sub: &str) -> Vec<PackFile> {
    let Ok(entries) = fs::read_dir(dir.join(sub)) else {
        return Vec::new();
    };
    let mut files: Vec<PackFile> = entries
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.is_file())
        .map(|path| PackFile {
            path: format!("{sub}/{}", path.file_name().unwrap().to_string_lossy()),
            text: fs::read_to_string(&path).unwrap(),
        })
        .collect();
    files.sort_by(|a, b| a.path.cmp(&b.path));
    return files;
}

pub fn load_pack(name: &str) -> Pack {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packs")
        .join(name);
    let files = PackFiles {
        pack: fs::read_to_string(dir.join("pack.json")).unwrap(),
        port_kinds: fs::read_to_string(dir.join("port-kinds.json")).unwrap(),
        parts: pack_files(&dir, "parts"),
        art: pack_files(&dir, "art"),
        tables: pack_files(&dir, "tables"),
        rules: pack_files(&dir, "rules"),
        guide: pack_files(&dir, "guide"),
    };
    return build_pack(&files).unwrap_or_else(|issues| panic!("{name}: {issues:?}"));
}

/// Every catalog part as a person's project pins it: the pack's definition untouched, with its origin
pub struct Catalog {
    pub parts: BTreeMap<String, (Value, Value)>,
}

pub fn load_catalog(packs: &[Pack]) -> Catalog {
    let mut parts = BTreeMap::new();
    for pack in packs {
        let origin = json!({ "packId": pack.manifest.id, "version": pack.manifest.version });
        for part in &pack.parts {
            let definition = serde_json::to_value(part).unwrap();
            let id = definition["id"].as_str().unwrap().to_string();
            parts.insert(id, (definition, origin.clone()));
        }
    }
    return Catalog { parts };
}

fn fact(name: &str, value: &Value) -> Value {
    let unit = match name {
        "ambient" => Some("degC"),
        "fuseDistance" => Some("mm"),
        _ => None,
    };
    return json!({ "value": value, "unit": unit, "source": null });
}

fn conditions_for(run: &RunSpec) -> Value {
    let Some(conditions) = &run.conditions else {
        return Value::Null;
    };
    let mut merged = Map::new();
    for (name, value) in conditions {
        merged.insert(name.clone(), fact(name, value));
    }
    return Value::Object(merged);
}

fn port_ref(spec: &str) -> Value {
    let (placement, port) = spec
        .split_once('.')
        .unwrap_or_else(|| panic!("`{spec}` should be placement.port"));
    return json!({ "placementId": placement, "portId": port });
}

fn project_part(id: &str, catalog: &Catalog) -> Result<Value, String> {
    let (definition, origin) = catalog
        .parts
        .get(id)
        .ok_or_else(|| format!("no catalog part `{id}`"))?;
    return Ok(json!({
        "definition": definition,
        "origin": origin,
        "extraQuantity": 0,
        "purchase": { "status": "needed", "pricePaid": null },
    }));
}

fn project_json(case: &Case, catalog: &Catalog) -> Result<Value, String> {
    let mut parts = Map::new();
    let mut placements = Map::new();
    for (offset, (placement, part)) in case.system.parts.iter().enumerate() {
        parts.insert(part.clone(), project_part(part, catalog)?);
        placements.insert(
            placement.clone(),
            json!({
                "canvasId": "canvas-1",
                "partId": part,
                "x": (offset as f64) * 500.0,
                "y": 0,
                "rotation": 0,
                "frameId": null,
                "groupId": null,
                "label": null,
            }),
        );
    }

    let mut runs = Map::new();
    for run in &case.system.runs {
        let mut conductors = vec![json!({ "a": port_ref(&run.a), "b": port_ref(&run.b) })];
        for [a, b] in &run.also {
            conductors.push(json!({ "a": port_ref(a), "b": port_ref(b) }));
        }
        if let Some(material) = &run.cable {
            parts.insert(material.clone(), project_part(material, catalog)?);
        }
        runs.insert(
            run.id.clone(),
            json!({
                "canvasId": "canvas-1",
                "materialId": run.cable,
                "route": [{ "x": 0, "y": 0 }, { "x": 100, "y": 0 }],
                "length": { "metres": run.m, "status": if run.m.is_some() { "confirmed" } else { "drawn" } },
                "extraMetres": 0,
                "conductors": conductors,
                "conditions": conditions_for(run),
            }),
        );
    }

    let mut joints = Map::new();
    for (index, [a, b]) in case.system.joints.iter().enumerate() {
        joints.insert(
            format!("j{}", index + 1),
            json!({ "a": port_ref(a), "b": port_ref(b) }),
        );
    }

    return Ok(json!({
        "format": "yadori.project/1",
        "parts": parts,
        "canvases": [{ "id": "canvas-1", "name": "Connections", "kind": "connections" }],
        "placements": placements,
        "frames": {},
        "groups": {},
        "runs": runs,
        "joints": joints,
        "notes": {},
        "scenario": { "on": case.system.on, "open": case.system.open },
        "dismissed": {},
    }));
}

pub fn project(case: &Case, catalog: &Catalog) -> Result<Project, String> {
    let value = project_json(case, catalog)?;
    return yadori_core::parse_project(&value.to_string()).map_err(|issues| {
        let lines: Vec<String> = issues
            .iter()
            .map(|issue| format!("{}: {}", issue.path, issue.message))
            .collect();
        return lines.join("; ");
    });
}
