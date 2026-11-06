#![allow(dead_code)]

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use yadori_core::{build_pack, Pack, PackFile, PackFiles, Project};

pub fn app_root() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().unwrap();
}

/// The same files a host reads from a pack folder
pub fn read_pack_files(folder: &Path) -> PackFiles {
    let read_folder = |name: &str| -> Vec<PackFile> {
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
    };
    return PackFiles {
        pack: std::fs::read_to_string(folder.join("pack.json")).unwrap(),
        port_kinds: std::fs::read_to_string(folder.join("port-kinds.json")).unwrap(),
        parts: read_folder("parts"),
        art: read_folder("art"),
        tables: read_folder("tables"),
        rules: read_folder("rules"),
        guide: read_folder("guide"),
    };
}

pub fn sample_pack() -> Pack {
    return build_pack(&read_pack_files(&app_root().join("crates/core/tests/packs/core-sample"))).unwrap();
}

pub fn electrical_pack() -> Pack {
    return build_pack(&read_pack_files(&app_root().join("packs/electrical-eu"))).unwrap();
}

pub fn water_pack() -> Pack {
    return build_pack(&read_pack_files(&app_root().join("packs/water-eu"))).unwrap();
}

pub fn gas_diesel_pack() -> Pack {
    return build_pack(&read_pack_files(&app_root().join("packs/gas-diesel"))).unwrap();
}

pub fn can_bus_pack() -> Pack {
    return build_pack(&read_pack_files(&Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/packs/can-bus"))).unwrap();
}

pub fn pack_part(pack: &Pack, id: &str) -> Value {
    let part = pack.parts.iter().find(|part| part.id.as_str() == id).unwrap();
    return serde_json::to_value(part).unwrap();
}

/// A project part around a pinned definition
pub fn listed(definition: Value) -> Value {
    return json!({
        "definition": definition,
        "origin": null,
        "extraQuantity": 0,
        "purchase": { "status": "needed", "pricePaid": null }
    });
}

pub fn placed(part_id: &str) -> Value {
    return json!({ "canvasId": "c", "partId": part_id, "x": 0, "y": 0, "rotation": 0, "frameId": null, "groupId": null, "label": null });
}

pub fn port(placement_id: &str, port_id: &str) -> Value {
    return json!({ "placementId": placement_id, "portId": port_id });
}

pub fn run(material_id: Option<&str>, metres: Option<f64>, status: &str, conductors: Value) -> Value {
    return json!({
        "canvasId": "c",
        "materialId": material_id,
        "route": [],
        "length": { "metres": metres, "status": status },
        "extraMetres": 0,
        "conductors": conductors,
        "conditions": null
    });
}

/// An empty project document to fill in, on one canvas `c`
pub fn project_json() -> Value {
    return json!({
        "format": "yadori.project/1",
        "parts": {},
        "canvases": [{ "id": "c", "name": "Connections", "kind": "connections" }],
        "placements": {},
        "frames": {},
        "groups": {},
        "runs": {},
        "joints": {},
        "notes": {},
        "scenario": { "on": [] },
        "dismissed": {}
    });
}

pub fn parse(project: &Value) -> Project {
    return yadori_core::parse_project(&project.to_string()).unwrap();
}
