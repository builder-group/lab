//! One system with a fault and the same system without it, built from catalog parts. Each pair is written from what the
//! sources say and what the wiring means, so a check that goes quiet, or one that cries wolf, shows up on the other side.

#[path = "accuracy/model.rs"]
#[allow(dead_code)]
mod model;
#[path = "accuracy-holdout/systems.rs"]
#[allow(dead_code)]
mod systems;

use model::Case;
use serde_json::{json, Value};
use systems::{load_catalog, load_pack, project_json, Catalog, PACKS};
use yadori_core::{analyze, Pack};

struct Setup {
    packs: Vec<Pack>,
    catalog: Catalog,
}

fn setup() -> Setup {
    let packs: Vec<Pack> = PACKS.iter().map(|name| load_pack(name)).collect();
    let catalog = load_catalog(&packs);
    return Setup { packs, catalog };
}

fn project_of(setup: &Setup, system: Value) -> Value {
    let case: Case = serde_json::from_value(json!({ "id": "built", "domain": "electrical", "group": "built", "title": "built", "source": "built", "access": "derived", "system": system, "expected": {} })).unwrap();
    return project_json(&case, &setup.catalog).unwrap();
}

fn analysis_of(setup: &Setup, project: &Value) -> Value {
    let parsed = yadori_core::parse_project(&project.to_string()).unwrap();
    return serde_json::to_value(analyze(&parsed, &setup.packs)).unwrap();
}

fn checked(setup: &Setup, system: Value) -> Value {
    return analysis_of(setup, &project_of(setup, system));
}

fn findings_of<'a>(analysis: &'a Value, rule: &str) -> Vec<&'a Value> {
    return analysis["findings"].as_array().unwrap().iter().filter(|finding| finding["ruleId"].as_str().unwrap().ends_with(rule)).collect();
}

fn says(analysis: &Value, rule: &str, severity: &str) -> bool {
    return findings_of(analysis, rule).iter().any(|finding| finding["severity"] == severity);
}

fn is_quiet(analysis: &Value, rule: &str) -> bool {
    return findings_of(analysis, rule).is_empty();
}

/// Takes facts off a part in a project, so a system can be drawn as a part that doesn't state them
fn without(project: &mut Value, part: &str, facts: &[&str]) {
    for behaviour in project["parts"][part]["definition"]["behaviours"].as_array_mut().unwrap() {
        for name in facts {
            behaviour["facts"].as_object_mut().unwrap().remove(*name);
        }
    }
}

fn surface() -> Value {
    return json!({ "ambient": 30, "installation": "on-surface", "circuitsInRoute": 1 });
}

const LOAD_CURRENT_FACTS: [&str; 4] = ["ratedCurrent", "ratedPower", "currentByVoltage", "continuousPower"];

/// A fan on a fuse. `fuse` sized against the cable makes the fault.
fn fan_on_fuse(fuse: &str, cable: &str, has_return: bool) -> Value {
    let mut runs = vec![json!({ "id": "feed", "a": "f.b", "b": "fan.pos", "cable": cable, "m": 2 })];
    if has_return {
        runs.push(json!({ "id": "return", "a": "fan.neg", "b": "bat.b-neg", "cable": cable, "m": 2 }));
    }
    return json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "f": format!("electrical-eu/{fuse}"), "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": runs, "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
    });
}

/// A cable's capacity against its fuse needs nothing from what's at the far end of it
#[test]
fn a_fuse_is_held_against_its_cable_with_no_current_stated_at_the_far_end() {
    let setup = setup();
    for has_return in [true, false] {
        let mut fault = project_of(&setup, fan_on_fuse("mega-fuse-200a", "electrical-eu/h07v-k-1-5", has_return));
        without(&mut fault, "electrical-eu/maxxair-maxxfan", &LOAD_CURRENT_FACTS);
        let analysis = analysis_of(&setup, &fault);
        assert!(says(&analysis, "size-t3-a", "error"), "return {has_return}: {:?}", findings_of(&analysis, "size-t3-a"));
        assert!(!says(&analysis, "size-t1", "error"), "what needs the current isn't found");
        assert!(says(&analysis, "size-t1", "not-verified"), "what needs the current says so");

        let mut good = project_of(&setup, fan_on_fuse("mega-fuse-40a", "electrical-eu/h07v-k-16", has_return));
        without(&mut good, "electrical-eu/maxxair-maxxfan", &LOAD_CURRENT_FACTS);
        let analysis = analysis_of(&setup, &good);
        assert!(is_quiet(&analysis, "size-t3-a"), "{:?}", findings_of(&analysis, "size-t3-a"));
    }
}

/// A part with no behaviour that draws anything, on a cable, is a cable with a fuse all the same
#[test]
fn a_cable_to_a_part_that_draws_nothing_known_keeps_its_fuse_checks() {
    let setup = setup();
    let system = |fuse: &str, cable: &str| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f": format!("electrical-eu/{fuse}"), "gx": "electrical-eu/victron-cerbo-gx" },
            "runs": [{ "id": "feed", "a": "f.b", "b": "gx.power-pos", "cable": cable, "m": 1 }, { "id": "return", "a": "gx.power-neg", "b": "bat.b-neg", "cable": cable, "m": 1 }],
            "joints": [["bat.b-pos", "f.a"]], "on": [], "conditions": surface()
        })
    };
    assert!(says(&checked(&setup, system("mega-fuse-200a", "electrical-eu/h07v-k-1-5")), "size-t3-a", "error"));
    assert!(is_quiet(&checked(&setup, system("mega-fuse-40a", "electrical-eu/h07v-k-16")), "size-t3-a"));
}

/// Two loads on one cable, one with no current stated: what's known already overloads it
#[test]
fn a_cable_overloaded_by_what_is_known_stays_a_finding_with_an_unknown_beside_it() {
    let setup = setup();
    let system = |main_cable: &str| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/mega-fuse-200a", "bp": "electrical-eu/victron-busbar-150a-4p", "inv": "electrical-eu/victron-inverter-smart-12-1600", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "id": "main", "a": "f.b", "b": "bp.t1", "cable": format!("electrical-eu/{main_cable}"), "m": 1 },
                { "a": "bp.t2", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-70", "m": 1 }, { "a": "inv.dc-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-70", "m": 1 },
                { "a": "bp.t3", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
            ],
            "joints": [["bat.b-pos", "f.a"]], "on": ["inv", "fan"], "conditions": surface()
        })
    };
    let mut fault = project_of(&setup, system("h07v-k-16"));
    without(&mut fault, "electrical-eu/maxxair-maxxfan", &LOAD_CURRENT_FACTS);
    let analysis = analysis_of(&setup, &fault);
    let on_main = findings_of(&analysis, "size-t1").into_iter().find(|finding| finding["runIds"].as_array().unwrap().iter().any(|id| id == "main") && finding["severity"] == "error");
    assert!(on_main.is_some(), "{:?}", findings_of(&analysis, "size-t1"));
    assert!(on_main.unwrap()["working"]["assumptions"].as_array().unwrap().iter().any(|text| text.as_str().unwrap().contains("comes on top")));

    let mut good = project_of(&setup, system("h07v-k-70"));
    without(&mut good, "electrical-eu/maxxair-maxxfan", &LOAD_CURRENT_FACTS);
    let analysis = analysis_of(&setup, &good);
    assert!(!findings_of(&analysis, "size-t1").iter().any(|finding| finding["severity"] == "error"), "{:?}", findings_of(&analysis, "size-t1"));
    assert!(findings_of(&analysis, "size-t1").iter().any(|finding| finding["severity"] == "not-verified" && finding["runIds"].as_array().unwrap().iter().any(|id| id == "main")), "what's known fits, and that's no answer yet");
}

/// A bank's discharge limit against what's known: under it with an unknown beside it isn't a pass
#[test]
fn a_battery_limit_passed_only_by_what_is_known_says_so() {
    let setup = setup();
    let system = json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }],
        "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
    });
    assert!(is_quiet(&checked(&setup, system.clone()), "elec-dis-01"));
    let mut unknown = project_of(&setup, system);
    without(&mut unknown, "electrical-eu/maxxair-maxxfan", &LOAD_CURRENT_FACTS);
    assert!(says(&analysis_of(&setup, &unknown), "elec-dis-01", "not-verified"));
}

/// Wired backwards is backwards, whatever the battery's voltage is
#[test]
fn a_reversal_needs_no_voltage_to_be_seen() {
    let setup = setup();
    let system = |pos: &str, neg: &str| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [{ "a": "f.b", "b": format!("fan.{pos}"), "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": format!("fan.{neg}"), "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }],
            "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        })
    };
    let mut fault = project_of(&setup, system("neg", "pos"));
    without(&mut fault, "electrical-eu/liontron-lx-150", &["nominalVoltage"]);
    let analysis = analysis_of(&setup, &fault);
    assert!(says(&analysis, "elec-reversed-polarity", "error"), "{:?}", findings_of(&analysis, "elec-reversed-polarity"));

    let mut good = project_of(&setup, system("pos", "neg"));
    without(&mut good, "electrical-eu/liontron-lx-150", &["nominalVoltage"]);
    let analysis = analysis_of(&setup, &good);
    assert!(is_quiet(&analysis, "elec-reversed-polarity"));
    assert!(says(&analysis, "elec-device-voltage", "not-verified"), "with the battery's voltage gone, whether the fan runs on it isn't known");
}
