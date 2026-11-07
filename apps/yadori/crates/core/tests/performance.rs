//! Speed of `analyze` on a system of about 100 parts and 100 runs. Debug builds say nothing about speed, so this only
//! fails on something far off. `YADORI_PERF_OUT=<folder>` writes the project and packs for measuring the WebAssembly build.

mod common;

use common::*;
use serde_json::{json, Value};
use std::time::Instant;
use yadori_core::analyze;

fn fact(value: f64, unit: &str) -> Value {
    return json!({ "value": value, "unit": unit, "source": null });
}

fn text(value: &str) -> Value {
    return json!({ "value": value, "unit": null, "source": null });
}

fn definition(id: &str, behaviour: &str, facts: Value, ports: &[(&str, Option<&str>)]) -> Value {
    let ports: Vec<Value> = ports
        .iter()
        .map(|(port_id, polarity)| {
            let facts = match polarity {
                Some(polarity) => json!({ "polarity": text(polarity) }),
                None => json!({}),
            };
            return json!({ "id": port_id, "name": port_id, "kind": "dc-power", "x": 0, "y": 0, "facts": facts });
        })
        .collect();
    return json!({
        "id": id, "name": id, "brand": null, "model": null, "category": null, "unit": "piece", "body": null, "art": null,
        "image": null, "referenceImage": null, "ports": ports,
        "behaviours": [{ "type": behaviour, "facts": facts }], "material": null, "price": null
    });
}

fn big_system() -> Value {
    let mut project = project_json();
    project["parts"]["battery"] = listed(definition("battery", "battery", json!({ "nominalVoltage": fact(12.8, "V"), "chemistry": text("lfp"), "internalResistance": fact(5.0, "mohm") }), &[("pos", Some("positive")), ("neg", Some("negative"))]));
    project["parts"]["bus"] = listed(definition("bus", "busbar", json!({}), &[("a", None), ("b", None), ("c", None)]));
    project["parts"]["main"] = listed(definition("main", "switch", json!({}), &[("a", None), ("b", None)]));
    project["parts"]["fuse"] = listed(definition("fuse", "fuse", json!({ "rating": fact(15.0, "A"), "family": text("blade") }), &[("a", None), ("b", None)]));
    project["parts"]["load"] = listed(definition("load", "load", json!({ "ratedPower": fact(30.0, "W"), "nominalVoltage": fact(24.0, "V"), "minVoltage": fact(20.0, "V") }), &[("pos", Some("positive")), ("neg", Some("negative"))]));
    project["parts"]["cable"] = listed(json!({
        "id": "cable", "name": "Cable", "brand": null, "model": null, "category": null, "unit": "m", "body": null, "art": null,
        "image": null, "referenceImage": null, "ports": [], "behaviours": [],
        "material": { "kind": "cable", "rollLengths": [], "facts": { "crossSection": fact(2.5, "mm2"), "maxTemperature": fact(70.0, "degC"), "ratedVoltage": fact(750.0, "V") } },
        "price": null
    }));
    let conditions = json!({ "ambient": fact(40.0, "degC"), "installation": text("enclosed"), "circuitsInRoute": { "value": 3, "unit": null, "source": null } });

    for id in ["a", "b", "c", "d"] {
        project["placements"][id] = placed("battery");
    }
    project["joints"]["mid1"] = json!({ "a": port("a", "neg"), "b": port("b", "pos") });
    project["joints"]["mid2"] = json!({ "a": port("c", "neg"), "b": port("d", "pos") });
    project["joints"]["top"] = json!({ "a": port("a", "pos"), "b": port("c", "pos") });
    project["joints"]["bottom"] = json!({ "a": port("b", "neg"), "b": port("d", "neg") });
    project["placements"]["main"] = placed("main");
    project["joints"]["main-in"] = json!({ "a": port("a", "pos"), "b": port("main", "a") });

    let mut on = Vec::new();
    let mut last_bus = "main".to_string();
    let mut last_port = "b".to_string();
    let mut last_neg = ("b".to_string(), "neg".to_string());
    for group in 0..8 {
        let bus = format!("bus{group}");
        let neg = format!("neg{group}");
        project["placements"][&bus] = placed("bus");
        project["placements"][&neg] = placed("bus");
        project["runs"][format!("feed{group}")] = run(Some("cable"), Some(1.0), "confirmed", json!([{ "a": port(&last_bus, &last_port), "b": port(&bus, "a") }]));
        project["runs"][format!("feed{group}")]["conditions"] = conditions.clone();
        project["runs"][format!("return{group}")] = run(Some("cable"), Some(1.0), "confirmed", json!([{ "a": port(&neg, "a"), "b": port(&last_neg.0, &last_neg.1) }]));
        project["runs"][format!("return{group}")]["conditions"] = conditions.clone();
        for branch in 0..5 {
            let fuse = format!("f{group}x{branch}");
            let load = format!("l{group}x{branch}");
            project["placements"][&fuse] = placed("fuse");
            project["placements"][&load] = placed("load");
            on.push(load.clone());
            project["joints"][format!("j{group}x{branch}")] = json!({ "a": port(&bus, "b"), "b": port(&fuse, "a") });
            project["runs"][format!("out{group}x{branch}")] = run(Some("cable"), Some(3.0), "confirmed", json!([{ "a": port(&fuse, "b"), "b": port(&load, "pos") }]));
            project["runs"][format!("out{group}x{branch}")]["conditions"] = conditions.clone();
            project["runs"][format!("back{group}x{branch}")] = run(Some("cable"), Some(3.0), "confirmed", json!([{ "a": port(&load, "neg"), "b": port(&neg, "b") }]));
            project["runs"][format!("back{group}x{branch}")]["conditions"] = conditions.clone();
        }
        last_bus = bus;
        last_port = "c".to_string();
        last_neg = (neg, "c".to_string());
    }
    project["scenario"]["on"] = json!(on);
    return project;
}

#[test]
fn analyze_on_a_hundred_parts_and_runs_is_far_from_slow() {
    let value = big_system();
    let placements = value["placements"].as_object().unwrap().len();
    let runs = value["runs"].as_object().unwrap().len();
    assert!(placements >= 90, "{placements}");
    assert!(runs >= 90, "{runs}");
    let packs = [electrical_pack(), water_pack(), gas_diesel_pack()];
    let project = parse(&value);

    if let Ok(folder) = std::env::var("YADORI_PERF_OUT") {
        std::fs::write(format!("{folder}/project.json"), serde_json::to_string(&value).unwrap()).unwrap();
        std::fs::write(format!("{folder}/packs.json"), serde_json::to_string(&packs).unwrap()).unwrap();
    }

    let mut best = f64::INFINITY;
    let mut analysis = None;
    for _ in 0..20 {
        let start = Instant::now();
        analysis = Some(analyze(&project, &packs));
        best = best.min(start.elapsed().as_secs_f64() * 1000.0);
    }
    let analysis = analysis.unwrap();
    println!("analyze: {placements} placements, {runs} runs, best {best:.2} ms, {} findings, {} suggestions", analysis.findings.len(), analysis.suggestions.len());
    assert!(best < 500.0, "{best} ms");
    assert!(analysis.flows.networks.iter().all(|network| network.status != yadori_core::analysis::NetworkStatus::NotConverged));
}
