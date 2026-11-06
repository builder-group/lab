//! Turns a case's short system into a real project file, so it goes through the same parsing and validation as a
//! person's project. The report command can write these out to open in the app.

use crate::model::{Case, Library, PartUse, RunSpec};
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;
use yadori_core::project::Project;

/// A fact in the project's form. A number takes its unit from the library, the way the docs spell it.
fn fact(name: &str, value: &Value, library: &Library) -> Value {
    return match value {
        Value::Null => Value::Null,
        Value::Number(_) => json!({ "value": value, "unit": library.units.get(name), "source": null }),
        _ => json!({ "value": value, "unit": null, "source": null }),
    };
}

fn facts(values: &Map<String, Value>, library: &Library) -> Value {
    let mut out = Map::new();
    for (name, value) in values {
        if name != "kind" && name != "$comment" {
            out.insert(name.clone(), fact(name, value, library));
        }
    }
    return Value::Object(out);
}

fn split_port(spec: &str) -> Result<(&str, &str), String> {
    return spec.split_once('.').ok_or_else(|| format!("`{spec}` should be placement.port"));
}

fn part_definition(placement: &str, part: &PartUse, library: &Library) -> Result<Value, String> {
    let template = library.templates.get(&part.template).ok_or_else(|| format!("no template `{}`", part.template))?;

    let mut behaviour_facts = template.facts.clone();
    for (name, value) in &part.facts {
        behaviour_facts.insert(name.clone(), value.clone());
    }

    let mut ports = Vec::new();
    for (port_id, port_facts) in &template.ports {
        if part.without_ports.contains(port_id) {
            continue;
        }
        let mut merged = port_facts.clone();
        if let Some(extra) = part.ports.get(port_id) {
            for (name, value) in extra {
                merged.insert(name.clone(), value.clone());
            }
        }
        let kind = merged.get("kind").and_then(Value::as_str).unwrap_or(&template.kind).to_string();
        ports.push(json!({
            "id": port_id,
            "name": port_id,
            "kind": kind,
            "x": 0,
            "y": 0,
            "facts": facts(&merged, library),
        }));
    }

    let mut behaviour_json = facts(&behaviour_facts, library);
    if let Some(overrides) = library.behaviour_units.get(&template.behaviour) {
        for (name, unit) in overrides {
            if let Some(known) = behaviour_json.get_mut(name).filter(|fact| fact.is_object()) {
                known["unit"] = json!(unit);
            }
        }
    }

    return Ok(json!({
        "id": format!("part-{placement}"),
        "name": format!("{} ({})", part.template, placement),
        "brand": null,
        "model": null,
        "category": null,
        "links": [],
        "unit": "piece",
        "body": null,
        "art": null,
        "image": null,
        "referenceImage": null,
        "ports": ports,
        "behaviours": [{ "type": template.behaviour, "facts": behaviour_json }],
        "material": null,
        "price": null,
        "priceHistory": [],
        "sources": {},
    }));
}

fn material_id(name: &str) -> String {
    let safe: String = name.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    return format!("material-{safe}");
}

fn material_definition(name: &str, library: &Library) -> Result<Value, String> {
    let (kind, material_facts) = if let Some(hose) = library.hoses.get(name) {
        (hose.kind.clone(), hose.facts.clone())
    } else {
        let (cable_type, size) = name.split_once(':').ok_or_else(|| format!("no material `{name}`"))?;
        let base = library.cable_types.get(cable_type).ok_or_else(|| format!("no cable type `{cable_type}`"))?;
        let mut cable_facts = base.clone();
        let section = match size {
            "?" => Value::Null,
            _ => size.parse::<f64>().map(|area| json!(area)).map_err(|_| format!("bad size in `{name}`"))?,
        };
        cable_facts.insert("crossSection".to_string(), section);
        ("cable".to_string(), cable_facts)
    };
    return Ok(json!({
        "id": material_id(name),
        "name": name,
        "brand": null,
        "model": null,
        "category": null,
        "links": [],
        "unit": "m",
        "body": null,
        "art": null,
        "image": null,
        "referenceImage": null,
        "ports": [],
        "behaviours": [],
        "material": { "kind": kind, "rollLengths": [], "facts": facts(&material_facts, library) },
        "price": null,
        "priceHistory": [],
        "sources": {},
    }));
}

fn conditions_for(run: &RunSpec, case: &Case, library: &Library) -> Result<Value, String> {
    let mut merged = Map::new();
    for layer in [case.system.conditions.as_ref(), run.conditions.as_ref()].into_iter().flatten() {
        if let Some(set) = layer.get("set").and_then(Value::as_str) {
            let values = library.condition_sets.get(set).ok_or_else(|| format!("no condition set `{set}`"))?;
            merged.extend(values.clone());
        }
        for (name, value) in layer {
            if name != "set" {
                merged.insert(name.clone(), value.clone());
            }
        }
    }
    if merged.is_empty() {
        return Ok(Value::Null);
    }
    return Ok(facts(&merged, library));
}

fn port_ref(spec: &str) -> Result<Value, String> {
    let (placement, port) = split_port(spec)?;
    return Ok(json!({ "placementId": placement, "portId": port }));
}

/// Spreads the shorthands into plain parts and runs, so everything after this sees one form
pub fn normalize(case: &mut Case) {
    let system = &mut case.system;
    if let Some(circuit) = system.circuit.take() {
        system.parts.insert("bat".to_string(), circuit.bat);
        system.parts.insert("f".to_string(), circuit.f);
        system.parts.insert("load".to_string(), circuit.load);
        system.joints.push(["bat.positive".to_string(), "f.a".to_string()]);
        system.runs.push(RunSpec {
            id: Some("main".to_string()),
            a: "f.b".to_string(),
            b: "load.positive".to_string(),
            cable: circuit.cable,
            m: circuit.m,
            status: circuit.status,
            conditions: circuit.conditions,
            also: vec![["load.negative".to_string(), "bat.negative".to_string()]],
        });
        system.on.push("load".to_string());
    }
    if let Some(ac) = system.ac_out.take() {
        let part = |template: &str, facts: Map<String, Value>| PartUse {
            template: template.to_string(),
            facts,
            ports: Default::default(),
            without_ports: Vec::new(),
        };
        let inv = &ac.inv;
        let (line, neutral) = if ac.rcd {
            system.parts.insert("rcd".to_string(), part("rcd-2p", Map::new()));
            system.joints.push([format!("{inv}.out-l"), "rcd.l-in".to_string()]);
            system.joints.push([format!("{inv}.out-n"), "rcd.n-in".to_string()]);
            ("rcd.l-out".to_string(), "rcd.n-out".to_string())
        } else {
            (format!("{inv}.out-l"), format!("{inv}.out-n"))
        };
        system.parts.insert("mcb".to_string(), part("mcb-2p", Map::new()));
        system.joints.push([line, "mcb.l-in".to_string()]);
        system.joints.push([neutral, "mcb.n-in".to_string()]);
        let mut socket = Map::new();
        socket.insert("ratedPower".to_string(), json!(ac.watts));
        system.parts.insert("sock".to_string(), part("load-ac", socket));
        let mut ac_conditions = Map::new();
        ac_conditions.insert("set".to_string(), json!("f30"));
        ac_conditions.insert("circuitClass".to_string(), json!("ac"));
        system.runs.push(RunSpec {
            id: Some("ac".to_string()),
            a: "mcb.l-out".to_string(),
            b: "sock.line".to_string(),
            cable: Some("h07rn-f:2.5".to_string()),
            m: Some(3.0),
            status: None,
            conditions: Some(ac_conditions),
            also: vec![["mcb.n-out".to_string(), "sock.neutral".to_string()], [format!("{inv}.out-pe"), "sock.earth".to_string()]],
        });
        if ac.bond {
            system.parts.insert("ch".to_string(), part("chassis", Map::new()));
            let mut bond_conditions = Map::new();
            bond_conditions.insert("set".to_string(), json!("f30"));
            system.runs.push(RunSpec {
                id: Some("bond".to_string()),
                a: format!("{inv}.case"),
                b: "ch.earth".to_string(),
                cable: Some("h07v2-k:16".to_string()),
                m: Some(1.0),
                status: None,
                conditions: Some(bond_conditions),
                also: Vec::new(),
            });
        }
        system.on.push(inv.clone());
        system.on.push("sock".to_string());
    }
    let pipes = std::mem::take(&mut system.pipes);
    for (index, (a, b, material, metres)) in pipes.into_iter().enumerate() {
        system.runs.push(RunSpec {
            id: Some(format!("p{}", index + 1)),
            a,
            b,
            cable: Some(material),
            m: Some(metres),
            status: None,
            conditions: None,
            also: Vec::new(),
        });
    }
}

pub fn run_id(index: usize, run: &RunSpec) -> String {
    return run.id.clone().unwrap_or_else(|| format!("r{}", index + 1));
}

pub fn project_json(case: &Case, library: &Library) -> Result<Value, String> {
    let mut parts = Map::new();
    let mut placements = Map::new();
    for (offset, (placement, part)) in case.system.parts.iter().enumerate() {
        let part_id = format!("part-{placement}");
        parts.insert(
            part_id.clone(),
            json!({
                "definition": part_definition(placement, part, library)?,
                "origin": null,
                "extraQuantity": 0,
                "purchase": { "status": "needed", "pricePaid": null },
            }),
        );
        placements.insert(
            placement.clone(),
            json!({
                "canvasId": "canvas-1",
                "partId": part_id,
                "x": (offset as f64) * 500.0,
                "y": 0,
                "rotation": 0,
                "frameId": null,
                "groupId": null,
                "label": null,
            }),
        );
    }

    let mut materials = BTreeSet::new();
    let mut runs = Map::new();
    for (index, run) in case.system.runs.iter().enumerate() {
        let mut conductors = vec![json!({ "a": port_ref(&run.a)?, "b": port_ref(&run.b)? })];
        for [a, b] in &run.also {
            conductors.push(json!({ "a": port_ref(a)?, "b": port_ref(b)? }));
        }
        if let Some(name) = &run.cable {
            materials.insert(name.clone());
        }
        runs.insert(
            run_id(index, run),
            json!({
                "canvasId": "canvas-1",
                "materialId": run.cable.as_ref().map(|name| material_id(name)),
                "route": [{ "x": 0, "y": 0 }, { "x": 100, "y": 0 }],
                "length": { "metres": run.m, "status": run.status.clone().unwrap_or_else(|| if run.m.is_some() { "confirmed" } else { "drawn" }.to_string()) },
                "extraMetres": 0,
                "conductors": conductors,
                "conditions": conditions_for(run, case, library)?,
            }),
        );
    }
    for name in &materials {
        parts.insert(
            material_id(name),
            json!({
                "definition": material_definition(name, library)?,
                "origin": null,
                "extraQuantity": 0,
                "purchase": { "status": "needed", "pricePaid": null },
            }),
        );
    }

    let mut joints = Map::new();
    for (index, [a, b]) in case.system.joints.iter().enumerate() {
        joints.insert(format!("j{}", index + 1), json!({ "a": port_ref(a)?, "b": port_ref(b)? }));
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
        "dismissed": [],
    }));
}

pub fn project(case: &Case, library: &Library) -> Result<Project, String> {
    let value = project_json(case, library)?;
    return yadori_core::parse_project(&value.to_string()).map_err(|issues| {
        let lines: Vec<String> = issues.iter().map(|issue| format!("{}: {}", issue.path, issue.message)).collect();
        return lines.join("; ");
    });
}
