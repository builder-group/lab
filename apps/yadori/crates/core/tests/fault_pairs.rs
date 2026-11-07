//! One system with a fault and the same system without it, built from catalog parts. Each pair is written from what the
//! sources say and what the wiring means, so a check that goes quiet, or one that cries wolf, shows up on the other side.

#[path = "accuracy/model.rs"]
#[allow(dead_code)]
mod model;
#[path = "accuracy-catalog/systems.rs"]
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

/// A maker's table with no length: at its largest size a cable meets every row, and below its smallest it meets none
#[test]
fn a_makers_cable_table_answers_without_a_length_where_it_can() {
    let setup = setup();
    let inverter = |cable: &str| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/mega-fuse-250a", "inv": "electrical-eu/victron-inverter-smart-12-2000" },
            "runs": [{ "id": "feed", "a": "f.b", "b": "inv.dc-pos", "cable": format!("electrical-eu/{cable}") }, { "a": "inv.dc-neg", "b": "bat.b-neg", "cable": format!("electrical-eu/{cable}") }],
            "joints": [["bat.b-pos", "f.a"]], "on": ["inv"], "conditions": surface()
        })
    };
    let thin = checked(&setup, inverter("h07v-k-10"));
    assert!(says(&thin, "size-t5", "warning"), "below every row of the table: {:?}", findings_of(&thin, "size-t5"));
    let thick = checked(&setup, inverter("h07v-k-70"));
    assert!(is_quiet(&thick, "size-t5"), "at the table's largest: {:?}", findings_of(&thick, "size-t5"));
}

/// Two cables between the same two points of different sizes don't need a length to be told apart
#[test]
fn parallel_cables_known_to_differ_need_no_more_measuring() {
    let setup = setup();
    let system = |second: &str| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/mega-fuse-150a", "bp": "electrical-eu/victron-busbar-150a-4p", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "a": "f.b", "b": "bp.t1", "cable": "electrical-eu/h07v-k-25" }, { "a": "f.b", "b": "bp.t2", "cable": format!("electrical-eu/{second}") },
                { "a": "bp.t3", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
            ],
            "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        })
    };
    assert!(says(&checked(&setup, system("h07v-k-16")), "elec-par-03", "warning"));
    let same = checked(&setup, system("h07v-k-25"));
    assert!(says(&same, "elec-par-03", "not-verified"), "the same size, with lengths still to confirm");
}

/// Taken off the first battery on both poles, the second has more cable on its way whatever its length turns out to be
#[test]
fn a_bank_taken_off_one_end_needs_no_length_to_read_uneven() {
    let setup = setup();
    // Nothing on the first battery's way, and a cable on the second's
    let lopsided = json!({
        "parts": { "a": "electrical-eu/liontron-lx-150", "b": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-150a", "fb": "electrical-eu/mega-fuse-150a", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [
            { "a": "fb.b", "b": "f.a", "cable": "electrical-eu/h07v-k-50" }, { "a": "b.b-neg", "b": "a.b-neg", "cable": "electrical-eu/h07v-k-50" },
            { "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": "fan.neg", "b": "a.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }
        ],
        "joints": [["a.b-pos", "f.a"], ["b.b-pos", "fb.a"]], "on": ["fan"], "conditions": surface()
    });
    let analysis = checked(&setup, lopsided);
    assert!(says(&analysis, "elec-par-04", "warning"), "{:?}", findings_of(&analysis, "elec-par-04"));

    // A cable on each way, and nothing to tell them apart yet
    let even = json!({
        "parts": { "a": "electrical-eu/liontron-lx-150", "b": "electrical-eu/liontron-lx-150", "fa": "electrical-eu/mega-fuse-150a", "fb": "electrical-eu/mega-fuse-150a", "bp": "electrical-eu/victron-busbar-150a-4p", "bn": "electrical-eu/victron-busbar-150a-4p", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [
            { "a": "fa.b", "b": "bp.t1", "cable": "electrical-eu/h07v-k-50" }, { "a": "fb.b", "b": "bp.t2", "cable": "electrical-eu/h07v-k-50" },
            { "a": "a.b-neg", "b": "bn.t1", "cable": "electrical-eu/h07v-k-50" }, { "a": "b.b-neg", "b": "bn.t2", "cable": "electrical-eu/h07v-k-50" },
            { "a": "bp.t3", "b": "fan.pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": "fan.neg", "b": "bn.t3", "cable": "electrical-eu/h07v-k-16", "m": 1 }
        ],
        "joints": [["a.b-pos", "fa.a"], ["b.b-pos", "fb.a"]], "on": ["fan"], "conditions": surface()
    });
    let analysis = checked(&setup, even);
    assert!(says(&analysis, "elec-par-04", "not-verified"), "{:?}", findings_of(&analysis, "elec-par-04"));
}

/// The same part twice can't differ from itself, however little it states
#[test]
fn batteries_of_one_part_need_no_figures_to_match() {
    let setup = setup();
    let system = |second: &str| {
        json!({
            "parts": { "a": "electrical-eu/victron-agm-deep-cycle-12-110", "b": format!("electrical-eu/{second}"), "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [{ "a": "a.b-neg", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": "fan.neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }],
            "joints": [["a.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        })
    };
    let mut same = project_of(&setup, system("victron-agm-deep-cycle-12-110"));
    without(&mut same, "electrical-eu/victron-agm-deep-cycle-12-110", &["capacity", "chemistry"]);
    let analysis = analysis_of(&setup, &same);
    assert!(is_quiet(&analysis, "elec-ser-03"), "{:?}", findings_of(&analysis, "elec-ser-03"));
    assert!(is_quiet(&analysis, "elec-bank-chemistry"), "{:?}", findings_of(&analysis, "elec-bank-chemistry"));

    let mut different = project_of(&setup, system("victron-agm-super-cycle-12-100"));
    without(&mut different, "electrical-eu/victron-agm-deep-cycle-12-110", &["capacity"]);
    assert!(says(&analysis_of(&setup, &different), "elec-ser-03", "error"), "two models in one string have answered this with one capacity gone");
}

/// Below its minimum at the battery is below it at the device, whatever the cable
#[test]
fn a_device_short_of_voltage_at_the_battery_needs_no_length() {
    let setup = setup();
    let system = |low_battery: bool| {
        let mut project = project_of(&setup, json!({
            "parts": { "bat": "electrical-eu/victron-agm-super-cycle-12-100", "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [{ "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-16" }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-16" }],
            "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        }));
        let behaviours = project["parts"]["electrical-eu/maxxair-maxxfan"]["definition"]["behaviours"].as_array_mut().unwrap();
        let minimum = if low_battery { 40.0 } else { 1.0 };
        behaviours[0]["facts"]["minVoltage"] = json!({ "value": minimum, "unit": "V", "source": null });
        return project;
    };
    assert!(says(&analysis_of(&setup, &system(true)), "size-d1", "warning"));
    assert!(says(&analysis_of(&setup, &system(false)), "size-d1", "not-verified"), "above it at the battery, the drop still has to be read");
}

fn not_connected_ports(analysis: &Value, placement: &str) -> Vec<String> {
    return analysis["notConnected"].as_array().unwrap().iter().filter(|entry| entry["placementId"] == placement).flat_map(|entry| entry["ports"].as_array().unwrap().iter().map(|port| port["portId"].as_str().unwrap().to_string())).collect();
}

/// A return still to be drawn is quiet, and the fuse on what is drawn still answers. A cable with no fuse is the same fault
/// before its return is drawn as after.
#[test]
fn a_port_not_connected_yet_is_quiet_and_hides_no_fault_on_what_is() {
    let setup = setup();
    let open = checked(&setup, fan_on_fuse("mega-fuse-40a", "electrical-eu/h07v-k-16", false));
    assert_eq!(not_connected_ports(&open, "fan"), vec!["neg"]);
    assert!(is_quiet(&open, "size-t3-a"));
    assert!(!says(&open, "elec-device-voltage", "error"));
    assert!(!says(&open, "elec-device-voltage", "not-verified"), "a device with a pole free isn't asked about");

    let done = checked(&setup, fan_on_fuse("mega-fuse-40a", "electrical-eu/h07v-k-16", true));
    assert!(not_connected_ports(&done, "fan").is_empty());

    let wrong_fuse = checked(&setup, fan_on_fuse("mega-fuse-200a", "electrical-eu/h07v-k-1-5", false));
    assert!(says(&wrong_fuse, "size-t3-a", "error"), "the fault on what is connected still reads");

    let unfused = json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "a": "bat.b-pos", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }], "joints": [], "on": ["fan"], "conditions": surface()
    });
    assert!(says(&checked(&setup, unfused), "elec-fuse-04", "error"), "no fuse on what's drawn, whatever's still to come");
}

/// A fuse with one side drawn, a busbar with one stud, a tee with one branch: each needs two, and a spare stud isn't missing
#[test]
fn what_only_passes_through_needs_two_ports_and_no_more() {
    let setup = setup();
    let system = |stud_count: usize| {
        let mut runs = vec![json!({ "a": "bat.b-pos", "b": "bp.t1", "cable": "electrical-eu/h07v-k-16", "m": 1 })];
        if stud_count > 1 {
            runs.push(json!({ "a": "bp.t2", "b": "f.a", "cable": "electrical-eu/h07v-k-16", "m": 1 }));
        }
        return json!({ "parts": { "bat": "electrical-eu/liontron-lx-150", "bp": "electrical-eu/victron-busbar-150a-4p", "f": "electrical-eu/mega-fuse-60a" }, "runs": runs, "joints": [], "on": [], "conditions": surface() });
    };
    let one = checked(&setup, system(1));
    assert_eq!(not_connected_ports(&one, "bp").len(), 3, "{:?}", one["notConnected"]);
    let two = checked(&setup, system(2));
    assert!(not_connected_ports(&two, "bp").is_empty(), "two studs in use, and the rest are spares");
    assert_eq!(not_connected_ports(&two, "f"), vec!["b"], "a fuse needs both its sides");
}

/// Across domains: a part in a domain nothing analyses is still listed, and water reads the same way
#[test]
fn not_connected_reads_the_same_in_every_domain() {
    let setup = setup();
    let gas = checked(&setup, json!({ "parts": { "reg": "gas-diesel/lpg-regulator-30-mbar" }, "runs": [], "joints": [], "on": [] }));
    assert!(!not_connected_ports(&gas, "reg").is_empty());
    let water = checked(&setup, json!({ "parts": { "t": "water-eu/water-tank-107l" }, "runs": [], "joints": [], "on": [] }));
    let free = not_connected_ports(&water, "t");
    assert!(free.contains(&"pickup".to_string()), "{free:?}");
    assert!(!says(&water, "wat-p-06", "warning"), "{:?}", findings_of(&water, "wat-p-06"));
}

/// A boiler dropped on the canvas isn't missing its drain valve, and one with its feed drawn is
#[test]
fn a_boiler_is_asked_for_its_drain_valve_once_its_feed_is_drawn() {
    let setup = setup();
    let lone = checked(&setup, json!({ "parts": { "boil": "gas-diesel/truma-boiler-gas-electric" }, "runs": [], "joints": [], "on": [] }));
    assert!(is_quiet(&lone, "wat-m-07"), "{:?}", findings_of(&lone, "wat-m-07"));
    let fed = checked(&setup, json!({
        "parts": { "p": "water-eu/shurflo-4008-101-e65", "boil": "gas-diesel/truma-boiler-gas-electric" },
        "runs": [{ "a": "p.out", "b": "boil.cold-in", "cable": "water-eu/barb-hose-10", "m": 1 }], "joints": [], "on": []
    }));
    assert!(says(&fed, "wat-m-07", "error"), "{:?}", findings_of(&fed, "wat-m-07"));
}

fn drain(sink_to: &[[&str; 2]]) -> Value {
    let runs: Vec<Value> = sink_to.iter().map(|[a, b]| json!({ "a": a, "b": b, "cable": "water-eu/reich-waste-pipe-65160", "m": 1 })).collect();
    return json!({
        "parts": { "sink": "water-eu/kitchen-sink", "basin": "water-eu/kitchen-sink", "trap": "water-eu/sink-trap", "tee": "water-eu/reich-uniquick-straight-12", "grey": "water-eu/grey-water-tank", "dump": "water-eu/drain-outlet" },
        "runs": runs, "joints": [], "on": []
    });
}

/// A trap has to be on the way from this fixture to the tank, the right way round
#[test]
fn a_trap_is_read_along_the_flow() {
    let setup = setup();
    let on_the_way = checked(&setup, drain(&[["sink.waste", "trap.in"], ["trap.out", "grey.in-1"]]));
    assert!(is_quiet(&on_the_way, "wat-s-09"), "{:?}", findings_of(&on_the_way, "wat-s-09"));

    let none = checked(&setup, drain(&[["sink.waste", "grey.in-1"]]));
    assert!(says(&none, "wat-s-09", "warning"), "no trap");

    let backwards = checked(&setup, drain(&[["sink.waste", "trap.out"], ["trap.in", "grey.in-1"]]));
    let found = findings_of(&backwards, "wat-s-09");
    assert!(!found.is_empty() && found[0]["working"]["method"].as_str().unwrap().contains("against the flow"), "{found:?}");

    // On the tank's way out, it does nothing for the sink
    let past_the_tank = checked(&setup, drain(&[["sink.waste", "grey.in-1"], ["grey.drain", "trap.in"], ["trap.out", "dump.in"]]));
    assert!(says(&past_the_tank, "wat-s-09", "warning"), "{:?}", findings_of(&past_the_tank, "wat-s-09"));

    // One fixture's trap doesn't serve another that joins past it
    let other_branch = checked(&setup, drain(&[["sink.waste", "trap.in"], ["trap.out", "grey.in-1"], ["basin.waste", "grey.in-2"]]));
    let found = findings_of(&other_branch, "wat-s-09");
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0]["placementIds"], json!(["basin"]));
}

/// Water leaving by a dump point isn't a fixture draining to a tank
#[test]
fn a_tank_emptying_at_a_dump_point_needs_no_trap() {
    let setup = setup();
    let system = checked(&setup, drain(&[["sink.waste", "trap.in"], ["trap.out", "grey.in-1"], ["grey.drain", "dump.in"]]));
    assert!(is_quiet(&system, "wat-s-09"), "{:?}", findings_of(&system, "wat-s-09"));
}

/// A rise through a part with no height of its own is still a rise, and which way it runs comes from the network
#[test]
fn a_drain_is_read_along_its_whole_way() {
    let setup = setup();
    let system = |inlet: f64| {
        let mut project = project_of(&setup, json!({
            "parts": { "sink": "water-eu/kitchen-sink", "trap": "water-eu/sink-trap", "tee": "water-eu/reich-uniquick-straight-12", "grey": "water-eu/grey-water-tank" },
            "runs": [{ "a": "sink.waste", "b": "trap.in", "cable": "water-eu/reich-waste-pipe-65160", "m": 0.3 }, { "id": "up-to-tee", "a": "trap.out", "b": "tee.a", "cable": "water-eu/reich-waste-pipe-65160", "m": 1 }, { "id": "on-to-tank", "a": "tee.b", "b": "grey.in-1", "cable": "water-eu/reich-waste-pipe-65160", "m": 1 }],
            "joints": [], "on": []
        }));
        let set_height = |project: &mut Value, part: &str, port: &str, value: f64| {
            let ports = project["parts"][part]["definition"]["ports"].as_array_mut().unwrap();
            let port = ports.iter_mut().find(|candidate| candidate["id"] == port).unwrap();
            port["facts"]["heightAboveReference"] = json!({ "value": value, "unit": "mm", "source": null });
        };
        set_height(&mut project, "water-eu/kitchen-sink", "waste", 500.0);
        set_height(&mut project, "water-eu/sink-trap", "in", 480.0);
        set_height(&mut project, "water-eu/sink-trap", "out", 480.0);
        set_height(&mut project, "water-eu/grey-water-tank", "in-1", inlet);
        return project;
    };
    let rises = analysis_of(&setup, &system(600.0));
    assert!(findings_of(&rises, "wat-p-02").iter().any(|finding| finding["severity"] == "warning" && finding["runIds"] == json!(["on-to-tank"])), "{:?}", findings_of(&rises, "wat-p-02"));
    let falls = analysis_of(&setup, &system(300.0));
    assert!(!says(&falls, "wat-p-02", "warning"), "{:?}", findings_of(&falls, "wat-p-02"));
    assert!(says(&falls, "wat-p-02", "not-verified"), "the tee's own height is still unknown");
}

/// A solar pole on the chassis through a fuse and a busbar is the same fault as by a cable straight to it
#[test]
fn a_solar_pole_on_the_chassis_reads_through_what_is_on_the_way() {
    let setup = setup();
    let system = |to_chassis: bool| {
        let mut runs = vec![
            json!({ "a": "pv.pos", "b": "f.a", "cable": "electrical-eu/h07v-k-6", "m": 1 }), json!({ "a": "f.b", "b": "mppt.pv-pos", "cable": "electrical-eu/h07v-k-6", "m": 1 }),
            json!({ "a": "pv.neg", "b": "bus.t1", "cable": "electrical-eu/h07v-k-6", "m": 1 }), json!({ "a": "bus.t2", "b": "mppt.pv-neg", "cable": "electrical-eu/h07v-k-6", "m": 1 })
        ];
        if to_chassis {
            runs.push(json!({ "id": "bond", "a": "bus.t3", "b": "gnd.bolt", "cable": "electrical-eu/h07v-k-6", "m": 1 }));
        }
        return json!({ "parts": { "pv": "electrical-eu/solar-panel-200w-24v", "f": "electrical-eu/mega-fuse-60a", "bus": "electrical-eu/victron-busbar-150a-4p", "mppt": "electrical-eu/victron-smartsolar-100-30", "gnd": "electrical-eu/chassis-ground-point" }, "runs": runs, "joints": [], "on": [], "conditions": surface() });
    };
    assert!(says(&checked(&setup, system(true)), "elec-pv-05", "warning"));
    assert!(is_quiet(&checked(&setup, system(false)), "elec-pv-05"));
}

/// A case earth into a busbar with nothing else on it reaches nothing
#[test]
fn an_earth_that_ends_at_a_spare_busbar_is_not_an_earth() {
    let setup = setup();
    let system = |to_chassis: bool| {
        let mut runs = vec![
            json!({ "a": "f.b", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-35", "m": 1 }), json!({ "a": "inv.dc-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-35", "m": 1 }),
            json!({ "a": "inv.ac-out-l", "b": "ac.in-l", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }), json!({ "a": "inv.pe", "b": "bus.t1", "cable": "electrical-eu/h07v-k-6", "m": 1 })
        ];
        if to_chassis {
            runs.push(json!({ "a": "bus.t2", "b": "gnd.bolt", "cable": "electrical-eu/h07v-k-6", "m": 1 }));
        }
        return json!({ "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-100a", "inv": "electrical-eu/victron-phoenix-12-800", "bus": "electrical-eu/victron-busbar-150a-4p", "gnd": "electrical-eu/chassis-ground-point", "ac": "electrical-eu/miniature-breaker-16a" }, "runs": runs, "joints": [["bat.b-pos", "f.a"]], "on": [], "conditions": surface() });
    };
    assert!(says(&checked(&setup, system(false)), "elec-inv-04", "error"));
    assert!(is_quiet(&checked(&setup, system(true)), "elec-inv-04"));
}

/// A larger breaker on another branch of the mains isn't what protects the inverter's input
#[test]
fn an_ac_input_is_held_to_the_protection_that_faces_it() {
    let setup = setup();
    let system = |near: &str, branch: &str| {
        json!({
            "parts": { "inlet": "electrical-eu/shore-inlet-cee-16a", "rcd": "electrical-eu/abb-f202-a-40-30", "near": format!("electrical-eu/{near}"), "other": format!("electrical-eu/{branch}"), "inv": "electrical-eu/victron-multiplus-ii-12-3000-120", "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/mega-fuse-400a" },
            "runs": [
                { "a": "f.b", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-70", "m": 1 }, { "a": "inv.dc-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-70", "m": 1 },
                { "a": "inlet.l", "b": "rcd.l-in", "cable": "electrical-eu/h07v-k-2-5", "m": 1 }, { "a": "rcd.l-out", "b": "near.in-l", "cable": "electrical-eu/h07v-k-2-5", "m": 1 }, { "a": "near.out-l", "b": "inv.ac-in-l", "cable": "electrical-eu/h07v-k-2-5", "m": 1 },
                { "a": "rcd.l-out", "b": "other.in-l", "cable": "electrical-eu/h07v-k-2-5", "m": 1 }
            ],
            "joints": [["bat.b-pos", "f.a"]], "on": [], "conditions": surface()
        })
    };
    let fault = checked(&setup, system("miniature-breaker-63a", "miniature-breaker-16a"));
    assert!(says(&fault, "elec-inv-05", "error"), "{:?}", findings_of(&fault, "elec-inv-05"));
    let right = checked(&setup, system("miniature-breaker-16a", "miniature-breaker-63a"));
    assert!(is_quiet(&right, "elec-inv-05"), "{:?}", findings_of(&right, "elec-inv-05"));
}

fn shunt_system(past: &[&str], beside: &[&str]) -> Value {
    let mut parts = json!({ "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/mega-fuse-150a", "bp": "electrical-eu/victron-busbar-150a-4p", "bn": "electrical-eu/victron-busbar-150a-4p", "sh": "electrical-eu/victron-smartshunt-500" });
    let mut runs = vec![
        json!({ "a": "f.b", "b": "bp.t1", "cable": "electrical-eu/h07v-k-50", "m": 1 }),
        json!({ "a": "bat.b-neg", "b": "bn.t1", "cable": "electrical-eu/h07v-k-50", "m": 1 }),
    ];
    let mut joints = vec![json!(["bat.b-pos", "f.a"])];
    let mut stud = 2;
    for name in beside {
        parts[name] = json!("electrical-eu/maxxair-maxxfan");
        runs.push(json!({ "a": format!("bp.t{stud}"), "b": format!("{name}.pos"), "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
        runs.push(json!({ "a": format!("{name}.neg"), "b": format!("bn.t{stud}"), "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
        stud += 1;
    }
    joints.push(json!([format!("bn.t{stud}"), "sh.battery"]));
    for (index, name) in past.iter().enumerate() {
        parts[name] = json!("electrical-eu/maxxair-maxxfan");
        let positive_stud = stud + index;
        runs.push(json!({ "a": format!("bp.t{}", positive_stud.min(4)), "b": format!("{name}.pos"), "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
        runs.push(json!({ "a": format!("{name}.neg"), "b": "sh.load", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
    }
    return json!({ "parts": parts, "runs": runs, "joints": joints, "on": [], "conditions": surface() });
}

/// A meter on one branch isn't the bank's, and one load past a bank's meter with more past it is
#[test]
fn a_shunt_on_one_branch_is_told_apart_from_the_banks_own() {
    let setup = setup();
    let branch = checked(&setup, shunt_system(&["fridge"], &["a", "b"]));
    assert!(!says(&branch, "elec-mon-01", "warning"), "{:?}", findings_of(&branch, "elec-mon-01"));
    assert!(says(&branch, "elec-mon-01", "info"), "it's said what it measures");

    let bank = checked(&setup, shunt_system(&["a", "b"], &["fridge"]));
    let found = findings_of(&bank, "elec-mon-01");
    assert_eq!(found.iter().filter(|finding| finding["severity"] == "warning").count(), 1, "{found:?}");
    assert!(found.iter().any(|finding| finding["placementIds"].as_array().unwrap().iter().any(|id| id == "fridge")));
}

/// Two shunts in line: the one nearer the bank is the bank's, and the one past it is a branch's
#[test]
fn a_shunt_behind_another_is_a_branchs_own() {
    let setup = setup();
    let system = json!({
        "parts": { "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/mega-fuse-150a", "bp": "electrical-eu/victron-busbar-150a-4p", "main": "electrical-eu/victron-smartshunt-500", "sub": "electrical-eu/victron-smartshunt-500", "bn": "electrical-eu/victron-busbar-150a-4p", "a": "electrical-eu/maxxair-maxxfan", "b": "electrical-eu/maxxair-maxxfan", "c": "electrical-eu/maxxair-maxxfan" },
        "runs": [
            { "a": "f.b", "b": "bp.t1", "cable": "electrical-eu/h07v-k-50", "m": 1 },
            { "a": "main.load", "b": "bn.t1", "cable": "electrical-eu/h07v-k-50", "m": 1 },
            { "a": "bp.t2", "b": "a.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "a.neg", "b": "bn.t2", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
            { "a": "bp.t3", "b": "b.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "b.neg", "b": "bn.t3", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
            { "a": "bp.t4", "b": "c.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "c.neg", "b": "sub.load", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "sub.battery", "b": "bn.t4", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
        ],
        "joints": [["bat.b-pos", "f.a"], ["bat.b-neg", "main.battery"]], "on": [], "conditions": surface()
    });
    let analysis = checked(&setup, system);
    assert!(!says(&analysis, "elec-mon-01", "warning"), "{:?}", findings_of(&analysis, "elec-mon-01"));
}

/// Two batteries opposing each other in series leave a device on them at nothing
#[test]
fn a_device_between_two_batteries_opposing_each_other_reads_nothing() {
    let setup = setup();
    let system = |first: &str, second: &str| {
        json!({
            "parts": { "a": "electrical-eu/victron-agm-deep-cycle-12-110", "b": "electrical-eu/victron-agm-deep-cycle-12-110", "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [{ "a": format!("a.{first}"), "b": format!("b.{second}"), "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": "fan.neg", "b": if second == "b-neg" { "b.b-pos" } else { "b.b-neg" }, "cable": "electrical-eu/h07v-k-16", "m": 1 }],
            "joints": [["a.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        })
    };
    let opposing = checked(&setup, system("b-neg", "b-neg"));
    assert!(says(&opposing, "elec-device-voltage", "error"), "{:?}", findings_of(&opposing, "elec-device-voltage"));
}

fn with_note(setup: &Setup, system: Value, text: &str) -> Value {
    let mut project = project_of(setup, system);
    project["notes"]["n1"] = json!({ "canvasId": "canvas-1", "x": 0, "y": 0, "text": text });
    return analysis_of(setup, &project);
}

/// A 2S bank of 12 V, 110 Ah batteries on 16 mm², with a note on the board
fn noted_bank() -> Value {
    return json!({
        "parts": { "a": "electrical-eu/victron-agm-deep-cycle-12-110", "b": "electrical-eu/victron-agm-deep-cycle-12-110", "f": "electrical-eu/mega-fuse-60a", "inv": "electrical-eu/victron-orion-24-12-70" },
        "runs": [{ "a": "a.b-neg", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "f.b", "b": "inv.in-pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": "inv.common-neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }],
        "joints": [["a.b-pos", "f.a"]], "on": [], "conditions": surface()
    });
}

/// A note's figures against the drawing: what differs is asked, what agrees is quiet, and words aren't read
#[test]
fn a_note_is_asked_about_when_its_figures_differ_from_the_drawing() {
    let setup = setup();
    for text in ["Bank is 48 V", "200 Ah bank", "3 in series", "3S", "1S2P", "35 mm² main cable", "2 AWG feed"] {
        assert!(says(&with_note(&setup, noted_bank(), text), "elec-note-01", "info"), "`{text}` differs from the drawing");
    }
    for text in ["24 V bank", "24V", "Bank 24,0 V", "110 Ah each", "2 in series", "2S", "2S1P", "16 mm2 main", "Fix before winter", "ca. 24 V", "up to < 48 V", "12/48 V", "Kabelbaum 3", "Order 4 from the shop", "3 AWG? ask"] {
        let analysis = with_note(&setup, noted_bank(), text);
        assert!(is_quiet(&analysis, "elec-note-01"), "`{text}`: {:?}", findings_of(&analysis, "elec-note-01"));
    }
    // A drawing with nothing of that kind has nothing to say against it
    let no_cable = json!({ "parts": { "bat": "electrical-eu/liontron-lx-150" }, "runs": [], "joints": [], "on": [] });
    assert!(is_quiet(&with_note(&setup, no_cable, "35 mm² main cable"), "elec-note-01"));
}

fn fused_part(part: &str, pos: &str, neg: &str, fuse: &str, cable: &str) -> Value {
    return json!({
        "parts": { "bat": "electrical-eu/liontron-lx-200", "f": format!("electrical-eu/{fuse}"), "dev": format!("{part}") },
        "runs": [{ "a": "f.b", "b": format!("dev.{pos}"), "cable": format!("electrical-eu/{cable}"), "m": 1 }, { "a": format!("dev.{neg}"), "b": "bat.b-neg", "cable": format!("electrical-eu/{cable}"), "m": 1 }],
        "joints": [["bat.b-pos", "f.a"]], "on": [], "conditions": surface()
    });
}

/// A maker's minimum cable and largest fuse, from its manual and on the part, with what meets them and what doesn't
#[test]
fn a_pumps_makers_minimum_cable_and_largest_fuse_are_held_to() {
    let setup = setup();
    let thin = checked(&setup, fused_part("water-eu/fiamma-aqua-8f-7", "pos", "neg", "littelfuse-midi-40a", "h07v-k-1-5"));
    assert!(says(&thin, "size-f4", "error"), "over the 15 A its maker gives: {:?}", findings_of(&thin, "size-f4"));

    let right = checked(&setup, fused_part("water-eu/fiamma-aqua-8f-7", "pos", "neg", "ato-blade-fuse-10a", "h07v-k-2-5"));
    assert!(is_quiet(&right, "size-t5"), "{:?}", findings_of(&right, "size-t5"));
}

/// A maker's largest bank, read only from a part that says so
#[test]
fn a_bank_is_held_to_its_makers_largest_only_where_the_part_gives_one() {
    let setup = setup();
    let bank = |part: &str, count: usize| {
        let mut parts = json!({ "f": "electrical-eu/mega-fuse-200a", "fan": "electrical-eu/maxxair-maxxfan" });
        let mut runs = vec![json!({ "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }), json!({ "a": "fan.neg", "b": "b0.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 })];
        for index in 0..count {
            parts[format!("b{index}")] = json!(part);
            if index > 0 {
                runs.push(json!({ "a": format!("b{}.b-pos", index - 1), "b": format!("b{index}.b-pos"), "cable": "electrical-eu/h07v-k-16", "m": 0.3 }));
                runs.push(json!({ "a": format!("b{}.b-neg", index - 1), "b": format!("b{index}.b-neg"), "cable": "electrical-eu/h07v-k-16", "m": 0.3 }));
            }
        }
        return json!({ "parts": parts, "runs": runs, "joints": [["b0.b-pos", "f.a"]], "on": [], "conditions": surface() });
    };
    assert!(says(&checked(&setup, bank("electrical-eu/victron-lifepo4-12-100-smart", 21)), "elec-ser-04", "error"));
    assert!(is_quiet(&checked(&setup, bank("electrical-eu/victron-lifepo4-12-100-smart", 20)), "elec-ser-04"));
    assert!(is_quiet(&checked(&setup, bank("electrical-eu/victron-agm-deep-cycle-12-110", 21)), "elec-ser-04"), "its part gives no such limit");
}

/// A maker's largest and smallest battery, on a charger as on an inverter
#[test]
fn a_chargers_makers_battery_range_is_held_to() {
    let setup = setup();
    let on_bank = |battery: &str| {
        json!({
            "parts": { "bat": format!("electrical-eu/{battery}"), "f": "electrical-eu/mega-fuse-40a", "dev": "electrical-eu/votronic-pb-1230-smt" },
            "runs": [{ "a": "f.b", "b": "dev.batt-1-pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": "dev.batt-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }],
            "joints": [["bat.b-pos", "f.a"]], "on": [], "conditions": surface()
        })
    };
    assert!(is_quiet(&checked(&setup, on_bank("liontron-lx-150")), "elec-inv-02-largest"));
    let many = |project: &mut Value| {
        let battery = "electrical-eu/liontron-lx-150";
        project["parts"][battery]["definition"]["behaviours"][0]["facts"]["capacity"] = json!({ "value": 400, "unit": "Ah", "source": null });
    };
    let mut large = project_of(&setup, on_bank("liontron-lx-150"));
    many(&mut large);
    assert!(says(&analysis_of(&setup, &large), "elec-inv-02-largest", "warning"));
}

/// A controller's nominal power is the row for the battery it's wired to
#[test]
fn a_controllers_power_is_read_at_the_voltage_it_is_wired_to() {
    let setup = setup();
    let system = |battery_count: usize, panels: usize| {
        let mut parts = json!({ "mppt": "electrical-eu/victron-smartsolar-100-30", "f": "electrical-eu/mega-fuse-40a" });
        let mut runs = vec![json!({ "a": "f.b", "b": "mppt.bat-pos", "cable": "electrical-eu/h07v-k-6", "m": 1 })];
        for index in 0..battery_count {
            parts[format!("b{index}")] = json!("electrical-eu/victron-agm-deep-cycle-12-110");
            if index > 0 {
                runs.push(json!({ "a": format!("b{}.b-neg", index - 1), "b": format!("b{index}.b-pos"), "cable": "electrical-eu/h07v-k-16", "m": 0.3 }));
            }
        }
        runs.push(json!({ "a": "mppt.bat-neg", "b": format!("b{}.b-neg", battery_count - 1), "cable": "electrical-eu/h07v-k-6", "m": 1 }));
        for index in 0..panels {
            parts[format!("p{index}")] = json!("electrical-eu/solar-panel-200w-24v");
            runs.push(json!({ "a": format!("p{index}.pos"), "b": "mppt.pv-pos", "cable": "electrical-eu/h07v-k-6", "m": 1 }));
            runs.push(json!({ "a": format!("p{index}.neg"), "b": "mppt.pv-neg", "cable": "electrical-eu/h07v-k-6", "m": 1 }));
        }
        return json!({ "parts": parts, "runs": runs, "joints": [["b0.b-pos", "f.a"]], "on": [], "conditions": surface() });
    };
    // 600 W: past the 440 W it gives at 12 V, and under the 880 W at 24 V
    assert!(says(&checked(&setup, system(1, 3)), "elec-pv-03", "info"));
    assert!(is_quiet(&checked(&setup, system(2, 3)), "elec-pv-03"));
}

/// A part stating one cable size at any length, as a pump's maker can, is held to it with no length needed
#[test]
fn one_size_a_maker_asks_for_is_held_to_at_any_length() {
    let setup = setup();
    let part = "water-eu/fiamma-aqua-8f-7";
    let mut project = project_of(&setup, fused_part(part, "pos", "neg", "ato-blade-fuse-10a", "h07v-k-2-5"));
    for behaviour in project["parts"][part]["definition"]["behaviours"].as_array_mut().unwrap() {
        if behaviour["type"] == "load" {
            behaviour["facts"]["minCableArea"] = json!({ "value": 4, "unit": "mm2", "source": null });
        }
    }
    for (_, run) in project["runs"].as_object_mut().unwrap() {
        run["length"] = json!({ "metres": null, "status": "drawn" });
    }
    assert!(says(&analysis_of(&setup, &project), "size-t5", "warning"), "2.5 mm² on a part asking 4");
    for behaviour in project["parts"][part]["definition"]["behaviours"].as_array_mut().unwrap() {
        if behaviour["type"] == "load" {
            behaviour["facts"]["minCableArea"] = json!({ "value": 2.5, "unit": "mm2", "source": null });
        }
    }
    assert!(!says(&analysis_of(&setup, &project), "size-t5", "warning"), "2.5 mm² on a part asking 2.5");
}

/// A pump asking for flexible hose, and a rigid pipe on it, needs no measuring
#[test]
fn a_rigid_pipe_at_a_pump_needs_no_length() {
    let setup = setup();
    let system = |hose: &str| {
        json!({ "parts": { "p": "water-eu/fiamma-aqua-8f-7", "tap": "water-eu/comet-novo" }, "runs": [{ "id": "feed", "a": "p.out", "b": "tap.cold-in", "cable": format!("water-eu/{hose}") }], "joints": [], "on": [] })
    };
    assert!(says(&checked(&setup, system("reich-uniquick-pipe-12")), "wat-m-14", "warning"), "{:?}", findings_of(&checked(&setup, system("reich-uniquick-pipe-12")), "wat-m-14"));
    assert!(!says(&checked(&setup, system("barb-hose-10")), "wat-m-14", "warning"));
}

/// A chain of manifold outlets isn't a fault: spare ones are spare, and one led to a closed valve is the dead end
#[test]
fn a_manifolds_spare_outlet_is_only_not_connected() {
    let setup = setup();
    let spare = checked(&setup, json!({
        "parts": { "p": "water-eu/shurflo-4009-101-b32", "man": "water-eu/lilie-manifold-4-65026", "tap": "water-eu/comet-novo" },
        "runs": [{ "a": "p.out", "b": "man.in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "man.out-1", "b": "tap.cold-in", "cable": "water-eu/barb-hose-10", "m": 1 }], "joints": [], "on": []
    }));
    assert!(!says(&spare, "wat-s-06", "warning"), "{:?}", findings_of(&spare, "wat-s-06"));
    let dead = checked(&setup, json!({
        "parts": { "p": "water-eu/shurflo-4009-101-b32", "man": "water-eu/lilie-manifold-4-65026", "tap": "water-eu/comet-novo", "v": "water-eu/ball-valve-pex-a" },
        "runs": [{ "a": "p.out", "b": "man.in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "man.out-1", "b": "tap.cold-in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "man.out-2", "b": "v.a", "cable": "water-eu/barb-hose-10", "m": 1 }], "joints": [], "on": []
    }));
    assert!(says(&dead, "wat-s-06", "warning"), "{:?}", findings_of(&dead, "wat-s-06"));
}

/// A bond through a switch on the negative is still the bond to the chassis
#[test]
fn a_ground_is_read_through_what_it_passes() {
    let setup = setup();
    let system = |bond: &str| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/mega-fuse-200a", "sw": "electrical-eu/victron-battery-switch-275", "gnd": "electrical-eu/chassis-ground-point", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-50", "m": 1 }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-50", "m": 1 },
                { "a": "bat.b-neg", "b": "sw.a", "cable": "electrical-eu/h07v-k-50", "m": 0.3 }, { "id": "bond", "a": "sw.b", "b": "gnd.bolt", "cable": format!("electrical-eu/{bond}"), "m": 0.3 }
            ],
            "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        })
    };
    assert!(says(&checked(&setup, system("h07v-k-1-5")), "elec-earth-02", "warning"), "{:?}", findings_of(&checked(&setup, system("h07v-k-1-5")), "elec-earth-02"));
    assert!(is_quiet(&checked(&setup, system("h07v-k-70")), "elec-earth-02"));
}

fn water_run(id: &str, a: &str, b: &str, hose: &str) -> Value {
    return json!({ "id": id, "a": a, "b": b, "cable": format!("water-eu/{hose}"), "m": 1 });
}

fn pump_water(runs: Vec<Value>, more: Value) -> Value {
    let mut parts = json!({ "tank": "water-eu/water-tank-107l", "filter": "water-eu/yachticon-inline-65340", "pump": "water-eu/shurflo-4008-101-e65", "tap": "water-eu/drink-water-faucet" });
    for (name, part) in more.as_object().unwrap() {
        parts[name] = part.clone();
    }
    return json!({ "parts": parts, "runs": runs, "joints": [], "on": [] });
}

/// A filter counts on the way into a pump, and only when no way into it goes round the filter
#[test]
fn a_filter_counts_before_a_pump_and_not_after_it() {
    let setup = setup();
    let hose = "pex-a-pipe-34";
    let before = pump_water(vec![water_run("w1", "tank.pickup", "filter.in", hose), water_run("w2", "filter.out", "pump.in", hose), water_run("w3", "pump.out", "tap.in", hose)], json!({}));
    assert!(is_quiet(&checked(&setup, before), "wat-m-12"));
    let after = pump_water(vec![water_run("w1", "tank.pickup", "pump.in", hose), water_run("w2", "pump.out", "filter.in", hose), water_run("w3", "filter.out", "tap.in", hose)], json!({}));
    assert!(says(&checked(&setup, after), "wat-m-12", "warning"));
    let round_it = pump_water(vec![water_run("w1", "tank.pickup", "filter.in", hose), water_run("w2", "filter.out", "pump.in", hose), water_run("w3", "pump.out", "tap.in", hose), water_run("w4", "tank.pickup", "pump.in", hose)], json!({}));
    assert!(says(&checked(&setup, round_it), "wat-m-12", "warning"), "a way round the filter isn't filtered");
}

/// An accumulator stores what the pump pushes
#[test]
fn an_accumulator_on_what_a_pump_draws_from_is_on_the_wrong_side() {
    let setup = setup();
    let hose = "pex-a-pipe-34";
    let more = json!({ "acc": "water-eu/accumulator" });
    let good = pump_water(vec![water_run("w1", "tank.pickup", "filter.in", hose), water_run("w2", "filter.out", "pump.in", hose), water_run("w3", "pump.out", "acc.a", hose), water_run("w4", "acc.b", "tap.in", hose)], more.clone());
    assert!(is_quiet(&checked(&setup, good), "wat-m-22"));
    let fault = pump_water(vec![water_run("w0", "tank.pickup", "acc.a", hose), water_run("w1", "acc.b", "filter.in", hose), water_run("w2", "filter.out", "pump.in", hose), water_run("w3", "pump.out", "tap.in", hose)], more.clone());
    let analysis = checked(&setup, fault);
    assert!(says(&analysis, "wat-m-22", "warning"));
    assert!(findings_of(&analysis, "wat-m-22")[0]["placementIds"].as_array().unwrap().iter().any(|id| id == "acc"));
    let mut unmarked = project_of(&setup, pump_water(vec![water_run("w0", "tank.pickup", "acc.a", hose), water_run("w1", "acc.b", "pump.in", hose), water_run("w3", "pump.out", "tap.in", hose)], more));
    for port in project_part_ports(&mut unmarked, "water-eu/shurflo-4008-101-e65") {
        port["facts"].as_object_mut().unwrap().remove("flowDirection");
    }
    assert!(says(&analysis_of(&setup, &unmarked), "wat-m-22", "not-verified"), "which way the pump faces decides it");
}

fn project_part_ports<'a>(project: &'a mut Value, part: &str) -> impl Iterator<Item = &'a mut Value> {
    return project["parts"][part]["definition"]["ports"].as_array_mut().unwrap().iter_mut();
}

/// A valve made for drinking water on a waste line carries waste, and drinking water that really reaches waste is one fault
#[test]
fn what_a_part_is_made_for_is_not_what_it_carries() {
    let setup = setup();
    let hose = "reich-waste-pipe-65160";
    let drain = |trap_to: &str, outlet: &str| {
        json!({
            "parts": { "tank": "water-eu/water-tank-107l", "pump": "water-eu/shurflo-4008-101-e65", "tap": "water-eu/drink-water-faucet", "sink": "water-eu/kitchen-sink", "trap": "water-eu/sink-trap", "grey": "water-eu/grey-water-tank", "valve": "water-eu/ball-valve-pex-a", "out": "water-eu/drain-outlet" },
            "runs": [
                water_run("w1", "tank.pickup", "pump.in", "pex-a-pipe-34"), water_run("w2", "pump.out", "tap.in", "pex-a-pipe-34"),
                water_run("w3", "sink.waste", "trap.in", hose), water_run("w4", "trap.out", trap_to, hose),
                water_run("w5", outlet, "valve.a", hose), water_run("w6", "valve.b", "out.in", hose)
            ],
            "joints": [["tap.spout", "sink.tap"]], "on": []
        })
    };
    let good = checked(&setup, drain("grey.in-1", "grey.drain"));
    assert!(is_quiet(&good, "wat-s-01"), "{:?}", findings_of(&good, "wat-s-01"));
    assert!(is_quiet(&good, "wat-s-08"), "a valve on the outlet answers it");
    assert!(!findings_of(&good, "wat-s-03").iter().any(|finding| finding["missing"].as_array().unwrap().iter().any(|missing| missing["runIds"].as_array().unwrap().iter().any(|id| id == "w5" || id == "w6"))), "a waste hose isn't asked for a drinking water certificate");
    let fault = checked(&setup, drain("tank.vent", "grey.drain"));
    let found = findings_of(&fault, "wat-s-01");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0]["placementIds"].as_array().unwrap().iter().any(|id| id == "trap"));
    assert!(found[0]["runIds"].as_array().unwrap().iter().any(|id| id == "w4"));
}

/// A valve between them that doesn't say what it is leaves it open
#[test]
fn a_valve_of_no_stated_kind_between_drinking_and_other_water_is_a_question() {
    let setup = setup();
    let hose = "pex-a-pipe-34";
    let system = json!({
        "parts": { "tank": "water-eu/water-tank-107l", "valve": "water-eu/ball-valve-pex-a", "grey": "water-eu/grey-water-tank" },
        "runs": [water_run("w1", "tank.pickup", "valve.a", hose), water_run("w2", "valve.b", "grey.in-1", hose)], "joints": [], "on": []
    });
    assert!(says(&checked(&setup, system.clone()), "wat-s-01", "error"), "a shut-off is no safety device");
    let mut unstated = project_of(&setup, system);
    without(&mut unstated, "water-eu/ball-valve-pex-a", &["valveType"]);
    let analysis = analysis_of(&setup, &unstated);
    assert!(says(&analysis, "wat-s-01", "not-verified") && !says(&analysis, "wat-s-01", "error"), "{:?}", findings_of(&analysis, "wat-s-01"));
}

/// Two string fuses and a main fuse on one line. All the strings' current goes on through the main fuse.
fn bank_with_main(link_metres: f64, link_cable: &str, main: &str, has_branch: bool) -> Value {
    let mut runs = vec![
        json!({ "id": "a", "a": "fA.b", "b": "hub.t1", "cable": "electrical-eu/h07v-k-35", "m": 0.5 }),
        json!({ "id": "b", "a": "fB.b", "b": "hub.t2", "cable": "electrical-eu/h07v-k-35", "m": 0.5 }),
        json!({ "id": "sys", "a": "hub.t3", "b": "main.a", "cable": format!("electrical-eu/{link_cable}"), "m": link_metres }),
        json!({ "id": "on", "a": "main.b", "b": "pos.t1", "cable": "electrical-eu/h07v-k-35", "m": 0.5 }),
        json!({ "id": "fan", "a": "pos.t2", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }),
        json!({ "id": "ret", "a": "fan.neg", "b": "neg.t1", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }),
        json!({ "id": "ra", "a": "batA.b-neg", "b": "neg.t2", "cable": "electrical-eu/h07v-k-35", "m": 0.5 }),
        json!({ "id": "rb", "a": "batB.b-neg", "b": "neg.t3", "cable": "electrical-eu/h07v-k-35", "m": 0.5 })
    ];
    if has_branch {
        runs.push(json!({ "id": "branch", "a": "main.a", "b": "fan2.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
    }
    return json!({
        "parts": { "batA": "electrical-eu/liontron-lx-150", "batB": "electrical-eu/liontron-lx-150", "fA": "electrical-eu/littelfuse-midi-80a", "fB": "electrical-eu/littelfuse-midi-80a", "hub": "electrical-eu/victron-busbar-250a-4p", "main": format!("electrical-eu/{main}"), "pos": "electrical-eu/busbar-red-6-stud", "neg": "electrical-eu/victron-busbar-250a-4p", "fan": "electrical-eu/maxxair-maxxfan", "fan2": "electrical-eu/maxxair-maxxfan" },
        "runs": runs, "joints": [["batA.b-pos", "fA.a"], ["batB.b-pos", "fB.a"]], "on": ["fan"], "conditions": { "ambient": 40, "installation": "enclosed", "circuitsInRoute": 1 }
    });
}

/// A cable between string fuses and a main fuse in line with it is held to the main fuse, as long as a short on it still opens
/// the fuses behind it and nothing branches off first
#[test]
fn a_fuse_further_along_a_line_protects_that_line_against_overload() {
    let setup = setup();
    let on_sys = |analysis: &Value, rule: &str| findings_of(analysis, rule).iter().any(|finding| finding["severity"] != "not-verified" && finding["runIds"].as_array().unwrap().iter().any(|id| id == "sys"));
    let good = checked(&setup, bank_with_main(0.5, "h07v-k-35", "littelfuse-midi-80a", false));
    assert!(!on_sys(&good, "size-t3-a") && !on_sys(&good, "size-t3-b"), "{:?}", findings_of(&good, "size-t3-a"));
    let too_large = checked(&setup, bank_with_main(0.5, "h07v-k-35", "littelfuse-mega-200a", false));
    assert!(on_sys(&too_large, "size-t3-a"), "a main fuse above the strings' sum doesn't help");
    let branched = checked(&setup, bank_with_main(0.5, "h07v-k-35", "littelfuse-midi-80a", true));
    assert!(on_sys(&branched, "size-t3-a"), "a branch before the fuse carries what it doesn't see");
    let far = checked(&setup, bank_with_main(4.0, "h07v-k-35", "littelfuse-midi-80a", false));
    assert!(on_sys(&far, "size-t3-a"), "past the distance a source allows");
    let thin = checked(&setup, bank_with_main(3.0, "h07v-k-1-5", "littelfuse-midi-80a", false));
    assert!(on_sys(&thin, "size-t3-a"), "a short on it doesn't open what's behind it");
}

/// A small output on a side of its own isn't the part's DC input
#[test]
fn a_side_input_says_only_what_is_stated_on_its_port() {
    let setup = setup();
    let system = |starter_amps: Option<f64>| {
        let mut project = project_of(&setup, json!({
            "parts": { "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/littelfuse-mega-200a", "inv": "electrical-eu/victron-multiplus-compact-12-1600-70", "st": "electrical-eu/efb-starter-battery-90", "fs": "electrical-eu/littelfuse-ato-5a" },
            "runs": [
                { "id": "dc", "a": "f.b", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-70", "m": 1 }, { "id": "dcr", "a": "inv.dc-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-70", "m": 1 },
                { "id": "lead", "a": "inv.starter", "b": "fs.b", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "id": "ret", "a": "st.b-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }
            ],
            "joints": [["bat.b-pos", "f.a"], ["st.b-pos", "fs.a"]], "on": ["inv"], "conditions": surface()
        }));
        for port in project_part_ports(&mut project, "electrical-eu/victron-multiplus-compact-12-1600-70") {
            if port["id"] == "starter" {
                match starter_amps {
                    Some(amps) => port["facts"]["outputCurrent"] = json!({ "value": amps, "unit": "A", "source": null }),
                    None => {
                        port["facts"].as_object_mut().unwrap().remove("outputCurrent");
                    }
                }
            }
        }
        return project;
    };
    let on_lead = |analysis: &Value, rule: &str, severity: &str| findings_of(analysis, rule).iter().any(|finding| finding["severity"] == severity && finding["runIds"].as_array().unwrap().iter().any(|id| id == "lead"));
    let stated = analysis_of(&setup, &system(Some(4.0)));
    for rule in ["size-t1", "size-t2-h", "size-t3-c", "size-t5"] {
        assert!(!on_lead(&stated, rule, "error") && !on_lead(&stated, rule, "warning"), "{rule}: {:?}", findings_of(&stated, rule));
    }
    let unstated = analysis_of(&setup, &system(None));
    assert!(on_lead(&unstated, "size-t1", "not-verified"), "{:?}", findings_of(&unstated, "size-t1"));
    assert!(!on_lead(&unstated, "size-t1", "error"));
}

/// The cable from an inlet carries no more than the one breaker it all goes on through
#[test]
fn a_breaker_in_line_limits_what_the_inlet_cable_carries() {
    let setup = setup();
    let system = |breaker: &str| {
        json!({
            "parts": { "in": "electrical-eu/shore-inlet-cee-16a", "mcb": format!("electrical-eu/{breaker}"), "heater": "water-eu/isotemp-slim-15" },
            "runs": [
                { "id": "acin", "a": "in.l", "b": "mcb.in-l", "cable": "electrical-eu/h07v-k-2-5", "m": 2, "also": [["in.n", "heater.mains-n"]] },
                { "id": "out", "a": "mcb.out-l", "b": "heater.mains-l", "cable": "electrical-eu/h07v-k-2-5", "m": 2 }
            ],
            "joints": [], "on": [], "conditions": { "ambient": 40, "installation": "enclosed", "circuitsInRoute": 1 }
        })
    };
    let on_inlet = |analysis: &Value| findings_of(analysis, "size-t1").iter().any(|finding| finding["severity"] == "error" && finding["runIds"].as_array().unwrap().iter().any(|id| id == "acin"));
    assert!(!on_inlet(&checked(&setup, system("abb-s201-c10"))));
    assert!(on_inlet(&checked(&setup, system("abb-s201-c32"))), "no breaker of less than the inlet's rating");
}

/// A fuse sized for a device in its return, with only a large fuse on its positive
#[test]
fn a_fuse_in_the_return_is_no_answer_for_the_positive() {
    let setup = setup();
    let system = |main: &str, in_return: &str| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "main": format!("electrical-eu/{main}"), "pos": "electrical-eu/busbar-red-6-stud", "neg": "electrical-eu/victron-busbar-250a-4p", "fr": format!("electrical-eu/{in_return}"), "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "id": "feed", "a": "main.b", "b": "pos.t1", "cable": "electrical-eu/h07v-k-35", "m": 0.5 }, { "id": "ret", "a": "bat.b-neg", "b": "neg.t1", "cable": "electrical-eu/h07v-k-35", "m": 0.5 },
                { "id": "fan", "a": "pos.t2", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "id": "back", "a": "fan.neg", "b": "fr.b", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }
            ],
            "joints": [["bat.b-pos", "main.a"], ["neg.t2", "fr.a"]], "on": ["fan"], "conditions": surface()
        })
    };
    assert!(says(&checked(&setup, system("littelfuse-midi-80a", "littelfuse-ato-5a")), "elec-fuse-04-neg", "warning"));
    assert!(is_quiet(&checked(&setup, system("littelfuse-ato-5a", "littelfuse-ato-5a")), "elec-fuse-04-neg"), "as small on the positive answers it");
    let mut unknown = project_of(&setup, system("littelfuse-midi-80a", "littelfuse-ato-5a"));
    without(&mut unknown, "electrical-eu/littelfuse-midi-80a", &["rating"]);
    assert!(says(&analysis_of(&setup, &unknown), "elec-fuse-04-neg", "not-verified"));
}

/// A BMS drawn in the power line controls what's past it. What the drawing shows before it isn't under it, unless a signal cable says so.
#[test]
fn a_load_before_a_bms_in_the_line_is_not_under_it() {
    let setup = setup();
    let system = |fan_from: &str| {
        json!({
            "parts": { "bat": "electrical-eu/victron-lifepo4-12-100-smart", "main": "electrical-eu/littelfuse-midi-80a", "bms": "electrical-eu/battery-management-system", "before": "electrical-eu/busbar-red-6-stud", "after": "electrical-eu/busbar-red-6-stud", "f": "electrical-eu/littelfuse-ato-5a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "id": "feed", "a": "main.b", "b": "before.t1", "cable": "electrical-eu/h07v-k-35", "m": 0.5 }, { "id": "b1", "a": "before.t2", "b": "bms.battery", "cable": "electrical-eu/h07v-k-35", "m": 0.3 }, { "id": "b2", "a": "bms.load", "b": "after.t1", "cable": "electrical-eu/h07v-k-35", "m": 0.3 },
                { "id": "cell", "a": "bat.bms", "b": "bms.cells", "cable": "electrical-eu/signal-wire-2-core", "m": 0.5 },
                { "id": "fan", "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "id": "ret", "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }
            ],
            "joints": [["bat.b-pos", "main.a"], [fan_from, "f.a"]], "on": ["fan"], "conditions": surface()
        })
    };
    let before = checked(&setup, system("before.t3"));
    assert!(says(&before, "elec-lfp-03", "error"), "{:?}", findings_of(&before, "elec-lfp-03"));
    assert!(is_quiet(&checked(&setup, system("after.t2")), "elec-lfp-03"));
}

/// A layout no rule reduces still has terminals, and what follows the cables out from them needs no bank
#[test]
fn a_bank_that_can_not_be_read_still_has_its_terminals_checked() {
    let setup = setup();
    let system = json!({
        "parts": { "a": "electrical-eu/liontron-lx-150", "b": "electrical-eu/liontron-lx-150", "c": "electrical-eu/liontron-lx-150", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [
            { "id": "tie", "a": "a.b-pos", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-35", "m": 0.3 },
            { "id": "mid", "a": "b.b-neg", "b": "c.b-pos", "cable": "electrical-eu/h07v-k-35", "m": 0.3 },
            { "id": "fan", "a": "a.b-pos", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 },
            { "id": "ret", "a": "fan.neg", "b": "a.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }
        ],
        "joints": [], "on": ["fan"], "conditions": surface()
    });
    let analysis = checked(&setup, system);
    assert!(says(&analysis, "bank-not-recognised", "not-verified"), "the bank as a whole isn't read");
    assert!(says(&analysis, "elec-fuse-04", "error"), "a device on the battery's terminals with no fuse needs no bank to find: {:?}", analysis["findings"].as_array().unwrap().iter().map(|finding| finding["ruleId"].clone()).collect::<Vec<_>>());
}

/// A safety drain leads outside, and into a tank it can't dump when it opens
#[test]
fn a_safety_drain_leads_outside() {
    let setup = setup();
    let system = |drain_to: &str| {
        json!({
            "parts": { "tank": "water-eu/water-tank-107l", "pump": "water-eu/shurflo-4008-101-e65", "check": "water-eu/check-valve-34-npt", "frost": "water-eu/truma-frostcontrol", "boiler": "gas-diesel/truma-combi-d", "grey": "water-eu/grey-water-tank", "out": "water-eu/drain-outlet" },
            "runs": [
                water_run("w1", "tank.pickup", "pump.in", "barb-hose-10"), water_run("w2", "pump.out", "check.in", "barb-hose-10"), water_run("w3", "check.out", "frost.cold-in", "barb-hose-10"), water_run("w4", "frost.to-heater", "boiler.cold-in", "barb-hose-10"),
                water_run("drain", "frost.drain", drain_to, "barb-hose-10")
            ],
            "joints": [], "on": []
        })
    };
    assert!(is_quiet(&checked(&setup, system("out.in")), "wat-m-23"));
    let fault = checked(&setup, system("grey.in-2"));
    assert!(says(&fault, "wat-m-23", "warning"), "{:?}", findings_of(&fault, "wat-m-23"));
    assert!(says(&fault, "wat-s-01", "error"), "drinking water reaches grey that way too");
}

/// The bond to the chassis has to carry what the system's fuses let through, and bonds side by side share it
fn bonded_bank(earth_cable: &str, main: Option<&str>, second_bond: Option<&str>) -> Value {
    let mut parts = json!({ "batA": "electrical-eu/liontron-lx-150", "batB": "electrical-eu/liontron-lx-150", "fA": "electrical-eu/littelfuse-midi-80a", "fB": "electrical-eu/littelfuse-midi-80a", "hub": "electrical-eu/victron-busbar-250a-4p", "neg": "electrical-eu/victron-busbar-250a-4p", "gnd": "electrical-eu/chassis-ground-point", "fan": "electrical-eu/maxxair-maxxfan" });
    let mut runs = vec![
        json!({ "id": "a", "a": "fA.b", "b": "hub.t1", "cable": "electrical-eu/h07v-k-70", "m": 0.5 }), json!({ "id": "b", "a": "fB.b", "b": "hub.t2", "cable": "electrical-eu/h07v-k-70", "m": 0.5 }),
        json!({ "id": "ra", "a": "batA.b-neg", "b": "neg.t1", "cable": "electrical-eu/h07v-k-70", "m": 0.5 }), json!({ "id": "rb", "a": "batB.b-neg", "b": "neg.t2", "cable": "electrical-eu/h07v-k-70", "m": 0.5 }),
        json!({ "id": "earth", "a": "neg.t3", "b": "gnd.bolt", "cable": format!("electrical-eu/{earth_cable}"), "m": 0.5 })
    ];
    if let Some(main) = main {
        parts["main"] = json!(format!("electrical-eu/{main}"));
        runs.push(json!({ "id": "sys", "a": "hub.t3", "b": "main.a", "cable": "electrical-eu/h07v-k-70", "m": 0.5 }));
        runs.push(json!({ "id": "fan", "a": "main.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
    } else {
        runs.push(json!({ "id": "fan", "a": "hub.t3", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
    }
    runs.push(json!({ "id": "ret", "a": "fan.neg", "b": "neg.t4", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
    if let Some(second_bond) = second_bond {
        runs.push(json!({ "id": "earth2", "a": "neg.t3", "b": "gnd.bolt", "cable": format!("electrical-eu/{second_bond}"), "m": 0.5 }));
    }
    return json!({ "parts": parts, "runs": runs, "joints": [["batA.b-pos", "fA.a"], ["batB.b-pos", "fB.a"]], "on": ["fan"], "conditions": { "ambient": 40, "installation": "enclosed", "circuitsInRoute": 1 } });
}

#[test]
fn the_bond_to_the_chassis_is_held_to_the_system_fuses() {
    let setup = setup();
    // Two 80 A strings on one bus: 160 A until one opens
    let strings = checked(&setup, bonded_bank("h07v-k-35", None, None));
    assert!(says(&strings, "elec-earth-02", "warning"), "{:?}", findings_of(&strings, "elec-earth-02"));
    assert!(findings_of(&strings, "elec-earth-02")[0]["summary"].as_str().unwrap().contains("160"));
    // A 125 A main after them: more than the 95 A this bond carries, and the sum no longer counts
    let main = checked(&setup, bonded_bank("h07v-k-35", Some("littelfuse-mega-125a"), None));
    let found = findings_of(&main, "elec-earth-02");
    assert!(found.iter().any(|finding| finding["summary"].as_str().unwrap().contains("125 A")), "{found:?}");
    // A bond that takes it
    assert!(is_quiet(&checked(&setup, bonded_bank("h07v-k-70", Some("littelfuse-mega-125a"), None)), "elec-earth-02"));
    // Or two side by side that take it together, and what's said names the bond
    assert!(is_quiet(&checked(&setup, bonded_bank("h07v-k-35", Some("littelfuse-mega-125a"), Some("h07v-k-35"))), "elec-earth-02"));
    assert!(findings_of(&main, "elec-earth-02")[0]["summary"].as_str().unwrap().contains("Chassis") || findings_of(&main, "elec-earth-02")[0]["summary"].as_str().unwrap().contains("hassis"), "{found:?}");
}

/// 12.8 V and 12 V are one system, whatever else is wrong with joining those batteries. 12 V and 24 V aren't.
#[test]
fn a_12v_system_is_one_voltage_whatever_its_chemistry_calls_it() {
    let setup = setup();
    let system = |other: &str| {
        json!({
            "parts": { "a": "electrical-eu/liontron-lx-150", "b": format!("electrical-eu/{other}"), "f": "electrical-eu/littelfuse-midi-80a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "id": "p", "a": "a.b-pos", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-35", "m": 0.3 }, { "id": "n", "a": "a.b-neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-35", "m": 0.3 },
                { "id": "fan", "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "id": "ret", "a": "fan.neg", "b": "a.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
            ],
            "joints": [["a.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        })
    };
    let mixed = checked(&setup, system("efb-starter-battery-90"));
    assert!(is_quiet(&mixed, "elec-bank-mismatch"), "{:?}", findings_of(&mixed, "elec-bank-mismatch"));
    assert!(says(&mixed, "elec-bank-chemistry", "warning"));
}

/// A fire comes ahead of what only wears something out, whichever the source says more strongly, and one fault on many cables is one row
#[test]
fn the_most_dangerous_problem_comes_first_and_repeats_fold() {
    let setup = setup();
    // Each fan has a fuse far too large for its cable, the main fuse's cable is shared out with nothing before it, and the shared bus runs with little margin
    let analysis = checked(
        &setup,
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f1": "electrical-eu/mega-fuse-200a", "f2": "electrical-eu/mega-fuse-200a", "a": "electrical-eu/maxxair-maxxfan", "b": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "id": "a1", "a": "f1.b", "b": "a.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "id": "a2", "a": "a.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
                { "id": "b1", "a": "f2.b", "b": "b.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "id": "b2", "a": "b.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
            ],
            "joints": [["bat.b-pos", "f1.a"], ["bat.b-pos", "f2.a"]], "on": ["a", "b"], "conditions": surface()
        }),
    );
    let rows = analysis["rows"].as_array().unwrap();
    assert_eq!(rows[0]["danger"], "harm");
    let fuse_rows: Vec<&Value> = rows.iter().filter(|row| row["ruleId"].as_str().unwrap().ends_with("size-t3-a")).collect();
    assert_eq!(fuse_rows.len(), 1, "{fuse_rows:?}");
    assert_eq!(fuse_rows[0]["runIds"].as_array().unwrap().len(), 4);
    let positions = |severity: &str| rows.iter().enumerate().filter(|(_, row)| row["severity"] == severity).map(|(index, _)| index).collect::<Vec<_>>();
    let last_found = positions("error").into_iter().chain(positions("warning")).max().unwrap();
    assert!(positions("not-verified").iter().all(|&index| index > last_found));
}

/// A holder with no fuse named in it: a fuse is there, so nothing reads as bare, and what doesn't hang on its rating still answers
#[test]
fn a_holder_with_no_rating_stops_only_what_hangs_on_its_rating() {
    let setup = setup();
    for (holder, from, to) in [("victron-fuse-holder-mega", "f.a", "f.b"), ("mrbf-terminal-fuse-holder", "f.battery", "f.load")] {
        let system = |feed: &str| {
            json!({
                "parts": { "bat": "electrical-eu/liontron-lx-150", "f": format!("electrical-eu/{holder}"), "inv": "electrical-eu/victron-multiplus-ii-12-3000-120" },
                "runs": [{ "id": "feed", "a": to, "b": "inv.dc-pos", "cable": feed, "m": 1.5 }, { "id": "return", "a": "inv.dc-neg", "b": "bat.b-neg", "cable": feed, "m": 1.5 }],
                "joints": [["bat.b-pos", from]], "on": ["inv"], "conditions": surface()
            })
        };
        let thin = checked(&setup, system("electrical-eu/h07v-k-25"));
        assert!(is_quiet(&thin, "elec-fuse-04"), "{holder}: a holder is a fuse: {:?}", findings_of(&thin, "elec-fuse-04"));
        assert!(is_quiet(&thin, "elec-fuse-06"), "{holder}: one fuse shares nothing out");
        assert!(says(&thin, "size-t1", "error"), "{holder}: the cable's current doesn't hang on the fuse");
        assert!(says(&thin, "size-t2-h", "warning"), "{holder}: nor does its drop");
        assert!(says(&thin, "size-t3-a", "not-verified"), "{holder}: what does, says so");
        let waiting = &findings_of(&thin, "size-t3-a")[0];
        assert_eq!(waiting["missing"][0]["question"], "a fuse's rating isn't known", "{holder}: one answer settles it");
        let said = waiting["working"]["inputs"].to_string();
        assert!(said.contains("no fuse fits yet") && said.contains("110"), "{holder}: what it's waiting for: {said}");
        for rule in ["size-t4", "size-t4b"] {
            assert_eq!(findings_of(&thin, rule)[0]["missing"][0]["reason"], "a fuse's rating isn't known", "{holder} {rule}");
        }
    }
}

/// A fuse block's circuits each have a fuse, which a person may also draw on its own beside the block
#[test]
fn a_fuse_block_protects_its_circuits_and_a_fuse_drawn_beside_it_is_what_is_fitted() {
    let setup = setup();
    let empty = checked(
        &setup,
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "main": "electrical-eu/mega-fuse-40a", "block": "electrical-eu/blade-fuse-block-12-way", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "id": "feed", "a": "main.b", "b": "block.feed-pos", "cable": "electrical-eu/h07v-k-6", "m": 1 }, { "id": "back", "a": "block.feed-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-6", "m": 1 },
                { "id": "fan", "a": "block.out-1", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "id": "fan-back", "a": "fan.neg", "b": "block.neg-1", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }
            ],
            "joints": [["bat.b-pos", "main.a"]], "on": ["fan"], "conditions": surface()
        }),
    );
    let t3 = findings_of(&empty, "size-t3-a");
    assert!(!t3.iter().any(|finding| finding["severity"] == "error" && finding["runIds"][0] == "fan"), "the main fuse isn't the fan cable's: {t3:?}");
    assert!(t3.iter().any(|finding| finding["severity"] == "not-verified" && finding["runIds"].as_array().unwrap().iter().any(|run| run == "fan")), "{t3:?}");
    assert!(is_quiet(&empty, "elec-fuse-04"));

    let fitted = checked(
        &setup,
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "main": "electrical-eu/mega-fuse-40a", "block": "electrical-eu/blade-fuse-block-12-way", "blade": "electrical-eu/littelfuse-ato-30a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "id": "feed", "a": "main.b", "b": "block.feed-pos", "cable": "electrical-eu/h07v-k-6", "m": 1 }, { "id": "back", "a": "block.feed-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-6", "m": 1 },
                { "id": "fan", "a": "blade.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "id": "fan-back", "a": "fan.neg", "b": "block.neg-1", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }
            ],
            "joints": [["bat.b-pos", "main.a"], ["block.out-1", "blade.a"]], "on": ["fan"], "conditions": surface()
        }),
    );
    let t3 = findings_of(&fitted, "size-t3-a");
    assert!(t3.iter().any(|finding| finding["severity"] == "error" && finding["runIds"][0] == "fan" && finding["summary"].as_str().unwrap().contains("30 A")), "the fitted fuse is what's held against the cable: {t3:?}");
}

/// What nothing protects is said in so many words: a charger's output, as its cable is fed from the battery
#[test]
fn a_charger_output_with_no_fuse_is_said_and_with_one_it_is_not() {
    let setup = setup();
    let system = |has_fuse: bool| {
        let (feed, joints) = if has_fuse { ("out.b", json!([["st.b-pos", "f.a"], ["h.b-pos", "out.a"]])) } else { ("h.b-pos", json!([["st.b-pos", "f.a"]])) };
        let mut parts = json!({ "st": "electrical-eu/efb-starter-battery-90", "h": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-40a", "o": "electrical-eu/victron-orion-tr-smart-12-12-30" });
        if has_fuse {
            parts["out"] = json!("electrical-eu/mega-fuse-40a");
        }
        json!({
            "parts": parts,
            "runs": [
                { "id": "in", "a": "f.b", "b": "o.in-pos", "cable": "electrical-eu/h07v-k-10", "m": 2 }, { "id": "in-back", "a": "o.in-neg", "b": "st.b-neg", "cable": "electrical-eu/h07v-k-10", "m": 2 },
                { "id": "out", "a": "o.out-pos", "b": feed, "cable": "electrical-eu/h07v-k-10", "m": 1 }, { "id": "out-back", "a": "o.out-neg", "b": "h.b-neg", "cable": "electrical-eu/h07v-k-10", "m": 1 }
            ],
            "joints": joints, "on": ["o"], "conditions": surface()
        })
    };
    let bare = checked(&setup, system(false));
    assert!(says(&bare, "elec-fuse-07", "warning"), "{:?}", findings_of(&bare, "elec-fuse-07"));
    assert!(findings_of(&bare, "elec-fuse-07")[0]["summary"].as_str().unwrap().contains("Nothing protects"));
    assert!(findings_of(&bare, "elec-fuse-07")[0]["fix"].is_object(), "a fuse goes in at the battery");
    assert!(is_quiet(&checked(&setup, system(true)), "elec-fuse-07"));
}

/// Each consumer needs its own fuse, however little it draws
#[test]
fn a_monitor_on_a_battery_with_no_fuse_is_said_and_with_one_it_is_not() {
    let setup = setup();
    let system = |has_fuse: bool| {
        let feed = if has_fuse { "f.b" } else { "bat.b-pos" };
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/littelfuse-ato-5a", "gx": "electrical-eu/victron-cerbo-gx" },
            "runs": [{ "id": "feed", "a": feed, "b": "gx.power-pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "id": "back", "a": "gx.power-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }],
            "joints": if has_fuse { json!([["bat.b-pos", "f.a"]]) } else { json!([]) }, "on": [], "conditions": surface()
        })
    };
    assert!(says(&checked(&setup, system(false)), "elec-fuse-04", "error"));
    assert!(is_quiet(&checked(&setup, system(true)), "elec-fuse-04"));
}

/// A solar cable with no fuse has to carry what the array gives on a short. What a panel gives isn't known of a generic one.
#[test]
fn a_solar_cable_with_no_fuse_is_held_to_the_array() {
    let setup = setup();
    let system = |cable: &str| {
        json!({
            "parts": { "h": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-40a", "m": "electrical-eu/victron-smartsolar-100-30", "p": "electrical-eu/solar-panel-200w-24v" },
            "runs": [
                { "id": "pv", "a": "p.pos", "b": "m.pv-pos", "cable": cable, "m": 3 }, { "id": "pv-back", "a": "p.neg", "b": "m.pv-neg", "cable": cable, "m": 3 },
                { "id": "out", "a": "m.bat-pos", "b": "f.b", "cable": "electrical-eu/h07v-k-10", "m": 1 }, { "id": "out-back", "a": "m.bat-neg", "b": "h.b-neg", "cable": "electrical-eu/h07v-k-10", "m": 1 }
            ],
            "joints": [["h.b-pos", "f.a"]], "on": ["m", "p"], "conditions": surface()
        })
    };
    let unknown = checked(&setup, system("electrical-eu/h07v-k-1-5"));
    assert!(says(&unknown, "elec-pv-06", "not-verified"), "what the panel gives decides this: {:?}", findings_of(&unknown, "elec-pv-06"));
    let mut thin = project_of(&setup, system("electrical-eu/h07v-k-1-5"));
    let mut good = project_of(&setup, system("electrical-eu/solar-cable-6"));
    for project in [&mut thin, &mut good] {
        project["parts"]["electrical-eu/solar-panel-200w-24v"]["definition"]["behaviours"][0]["facts"]["shortCircuitCurrent"] = json!({ "value": 25.0, "unit": "A", "source": null });
    }
    assert!(says(&analysis_of(&setup, &thin), "elec-pv-06", "warning"));
    assert!(is_quiet(&analysis_of(&setup, &good), "elec-pv-06"));
}

/// A section with no drain at all has none at its lowest point, whatever the heights. One with a drain has to wait for them.
#[test]
fn a_section_with_no_drain_says_so_without_heights_and_one_with_a_drain_asks_for_them() {
    let setup = setup();
    let without_drain = checked(
        &setup,
        json!({
            "parts": { "tank": "water-eu/water-tank-107l", "pump": "water-eu/shurflo-4009-101-b32", "tap": "water-eu/comet-novo" },
            "runs": [{ "a": "tank.pickup", "b": "pump.in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "pump.out", "b": "tap.cold-in", "cable": "water-eu/barb-hose-10", "m": 2 }],
            "joints": [], "on": ["pump"], "open": []
        }),
    );
    assert!(says(&without_drain, "wat-p-06", "info"), "{:?}", findings_of(&without_drain, "wat-p-06"));
    assert!(findings_of(&without_drain, "wat-p-06")[0]["summary"].as_str().unwrap().contains("wherever its lowest point is"));
    assert!(!says(&without_drain, "wat-p-06", "warning"));
}

/// A fuse further along doesn't save a cable from a fuse behind it when it's too large for the cable as well, however far along it sits
#[test]
fn a_fuse_ahead_too_large_as_well_needs_no_length_to_answer() {
    let setup = setup();
    let system = |ahead: &str| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "main": "electrical-eu/mega-fuse-200a", "ahead": format!("electrical-eu/{ahead}"), "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "id": "thin", "a": "main.b", "b": "ahead.a", "cable": "electrical-eu/h07v-k-1-5" },
                { "id": "on", "a": "ahead.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "id": "back", "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
            ],
            "joints": [["bat.b-pos", "main.a"]], "on": ["fan"], "conditions": surface()
        })
    };
    let too_large = checked(&setup, system("mega-fuse-125a"));
    assert!(findings_of(&too_large, "size-t3-a").iter().any(|finding| finding["severity"] == "error" && finding["runIds"][0] == "thin"), "{:?}", findings_of(&too_large, "size-t3-a"));
    let small = checked(&setup, system("littelfuse-ato-5a"));
    assert!(!findings_of(&small, "size-t3-a").iter().any(|finding| finding["severity"] == "error" && finding["runIds"][0] == "thin"), "it hangs on how far along that one sits: {:?}", findings_of(&small, "size-t3-a"));
}

/// How long a cable can be is said when its length is what's waited for
#[test]
fn a_cable_waiting_for_its_length_says_how_long_it_can_be() {
    let setup = setup();
    let analysis = checked(
        &setup,
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/littelfuse-ato-5a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [{ "id": "feed", "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5" }, { "id": "back", "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5" }],
            "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        }),
    );
    let drop = findings_of(&analysis, "size-t2-h")[0]["working"]["inputs"].to_string();
    assert!(drop.contains(" m at ") && drop.contains("meets"), "{drop}");
    let far = findings_of(&analysis, "size-t4b")[0]["working"]["inputs"].to_string();
    assert!(far.contains("within 5 s up to"), "{far}");
}

/// Two things on one output: all at once above what it gives, and each alone fitting, is said as that, with no duty cycle assumed
#[test]
fn an_output_is_held_to_what_is_on_it_all_at_once_and_says_whether_each_alone_fits() {
    let setup = setup();
    let system = |loads: &[&str]| {
        let mut parts = json!({ "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/mega-fuse-125a", "inv": "electrical-eu/victron-phoenix-12-800" });
        let mut runs = vec![
            json!({ "id": "dc", "a": "f.b", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-35", "m": 1 }), json!({ "id": "dc-back", "a": "inv.dc-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-35", "m": 1 }),
        ];
        for load in loads {
            parts[*load] = json!("electrical-eu/generic-ac-load");
            runs.push(json!({ "id": format!("{load}-l"), "a": "inv.ac-out-l", "b": format!("{load}.l"), "cable": "electrical-eu/ac-cable-3g-2-5", "m": 2 }));
            runs.push(json!({ "id": format!("{load}-n"), "a": "inv.ac-out-n", "b": format!("{load}.n"), "cable": "electrical-eu/ac-cable-3g-2-5", "m": 2 }));
        }
        json!({ "parts": parts, "runs": runs, "joints": [["bat.b-pos", "f.a"]], "on": ["inv"], "conditions": surface() })
    };
    let with_watts = |setup: &Setup, loads: &[&str], watts: f64| {
        let mut project = project_of(setup, system(loads));
        project["parts"]["electrical-eu/generic-ac-load"]["definition"]["behaviours"][0]["facts"]["ratedPower"] = json!({ "value": watts, "unit": "W", "source": null });
        return analysis_of(setup, &project);
    };
    let together = with_watts(&setup, &["a", "b"], 500.0);
    assert!(says(&together, "elec-sup-01", "warning"), "{:?}", findings_of(&together, "elec-sup-01"));
    let said = findings_of(&together, "elec-sup-01")[0]["summary"].as_str().unwrap().to_string();
    assert!(said.contains("Each alone fits") && said.contains("1000 W"), "{said}");

    let one_too_many = with_watts(&setup, &["a"], 1500.0);
    assert!(findings_of(&one_too_many, "elec-sup-01")[0]["summary"].as_str().unwrap().contains("alone takes 1500 W"));

    assert!(is_quiet(&with_watts(&setup, &["a", "b"], 200.0), "elec-sup-01"));

    let unknown = checked(&setup, system(&["a", "b"]));
    assert!(says(&unknown, "elec-sup-01", "not-verified"), "what they take isn't known, and that's said: {:?}", findings_of(&unknown, "elec-sup-01"));
}

/// Shore power runs a charger and, through it, what's on its output, against what the inlet gives
#[test]
fn a_shore_inlet_is_held_to_a_charger_and_what_it_passes_through() {
    let setup = setup();
    let system = |load_watts: f64| {
        let mut project = project_of(&setup, json!({
            "parts": { "bat": "electrical-eu/liontron-lx-200", "f": "electrical-eu/mega-fuse-300a", "inv": "electrical-eu/victron-multiplus-ii-12-3000-120", "shore": "electrical-eu/shore-inlet-cee-16a", "kettle": "electrical-eu/generic-ac-load" },
            "runs": [
                { "id": "dc", "a": "f.b", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-70", "m": 1 }, { "id": "dc-back", "a": "inv.dc-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-70", "m": 1 },
                { "id": "in-l", "a": "shore.l", "b": "inv.ac-in-l", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 3 }, { "id": "in-n", "a": "shore.n", "b": "inv.ac-in-n", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 3 },
                { "id": "out-l", "a": "inv.ac-out-1-l", "b": "kettle.l", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 3 }, { "id": "out-n", "a": "inv.ac-out-1-n", "b": "kettle.n", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 3 }
            ],
            "joints": [["bat.b-pos", "f.a"]], "on": ["inv", "shore", "kettle"], "conditions": surface()
        }));
        project["parts"]["electrical-eu/generic-ac-load"]["definition"]["behaviours"][0]["facts"]["ratedPower"] = json!({ "value": load_watts, "unit": "W", "source": null });
        analysis_of(&setup, &project)
    };
    let over = system(3000.0);
    let on_shore: Vec<&Value> = findings_of(&over, "elec-sup-01").into_iter().filter(|finding| finding["placementIds"][0] == "shore").collect();
    assert!(!on_shore.is_empty() && on_shore[0]["severity"] == "warning", "{:?}", findings_of(&over, "elec-sup-01"));
    assert!(!findings_of(&system(100.0), "elec-sup-01").iter().any(|finding| finding["placementIds"][0] == "shore" && finding["severity"] == "warning"));
}

/// Several things on one cable or one fuse: what doesn't fit all at once is said as that, against what doesn't fit alone
#[test]
fn a_shared_cable_says_whether_each_alone_fits() {
    let setup = setup();
    let analysis = checked(
        &setup,
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/littelfuse-ato-5a", "bus": "electrical-eu/victron-busbar-150a-4p", "a": "electrical-eu/maxxair-maxxfan", "b": "electrical-eu/kissmann-kb-43" },
            "runs": [
                { "id": "feed", "a": "f.b", "b": "bus.t1", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
                { "id": "fan", "a": "bus.t2", "b": "a.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "id": "fan-back", "a": "a.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
                { "id": "box", "a": "bus.t3", "b": "b.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "id": "box-back", "a": "b.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
            ],
            "joints": [["bat.b-pos", "f.a"]], "on": ["a", "b"], "conditions": surface()
        }),
    );
    let said: Vec<&str> = findings_of(&analysis, "size-t3-c").iter().filter(|finding| finding["runIds"][0] == "feed").map(|finding| finding["summary"].as_str().unwrap()).collect();
    assert!(said.iter().any(|summary| summary.contains("Each alone fits")), "{said:?} {:?}", findings_of(&analysis, "size-t3-c"));
}

/// Advice on a fuse or a cable says what it assumed where it assumed, and adds nothing where everything was stated
#[test]
fn advice_on_a_fuse_or_a_cable_shows_what_it_assumed() {
    let setup = setup();
    let system = |conditions: Value| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-200a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [{ "id": "feed", "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "id": "back", "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }],
            "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": conditions
        })
    };
    let assumed = checked(&setup, system(json!({})));
    let said = findings_of(&assumed, "size-t3-a")[0]["summary"].as_str().unwrap().to_string();
    assert!(said.contains("in free air, at 30 °C") && !said.contains("laid inside insulation"), "a failure that holds at its kindest doesn't rest on what was assumed: {said}");
    let stated = checked(&setup, system(surface()));
    let said = findings_of(&stated, "size-t3-a")[0]["summary"].as_str().unwrap().to_string();
    assert!(!said.contains("around it") && !said.contains("laid") && !said.contains("in free air"), "{said}");
}

/// A note can say a fuse or a power that isn't on the drawing. It only counts with a word right beside the figure that says which.
#[test]
fn a_note_is_read_against_the_fuses_and_the_inverter_only_with_a_word_beside_the_figure() {
    let setup = setup();
    let answer_to = |note: &str, fuse: &str| {
        let mut project = project_of(&setup, json!({
            "parts": { "bat": "electrical-eu/liontron-lx-200", "f": format!("electrical-eu/{fuse}"), "inv": "electrical-eu/victron-phoenix-12-800" },
            "runs": [{ "id": "dc", "a": "f.b", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-35", "m": 1 }, { "id": "back", "a": "inv.dc-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-35", "m": 1 }],
            "joints": [["bat.b-pos", "f.a"]], "on": ["inv"], "conditions": surface()
        }));
        project["notes"] = json!({ "n": { "canvasId": "canvas-1", "x": 0, "y": 0, "text": note } });
        analysis_of(&setup, &project)
    };
    assert!(says(&answer_to("150 A fuse on the main", "mega-fuse-125a"), "elec-note-01", "info"));
    assert!(is_quiet(&answer_to("125 A fuse on the main", "mega-fuse-125a"), "elec-note-01"));
    assert!(is_quiet(&answer_to("charges at up to 150 A", "mega-fuse-125a"), "elec-note-01"), "amps with no word about a fuse beside them say nothing");
    assert!(is_quiet(&answer_to("150 A fuse on the main", "victron-fuse-holder-mega"), "elec-note-01"), "a holder with no rating may be that one");
    assert!(says(&answer_to("3000 W inverter", "mega-fuse-125a"), "elec-note-01", "info"));
    assert!(is_quiet(&answer_to("800 W inverter", "mega-fuse-125a"), "elec-note-01"));
    assert!(is_quiet(&answer_to("fridge 60 W", "mega-fuse-125a"), "elec-note-01"), "watts with no word beside them say nothing");
}

/// A note can say a volume no tank on the drawing holds. A rate isn't a volume.
#[test]
fn a_note_is_read_against_the_tanks() {
    let setup = setup();
    let answer_to = |note: &str| {
        let mut project = project_of(&setup, json!({
            "parts": { "tank": "water-eu/water-tank-107l", "pump": "water-eu/shurflo-4009-101-b32", "tap": "water-eu/comet-novo" },
            "runs": [{ "a": "tank.pickup", "b": "pump.in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "pump.out", "b": "tap.cold-in", "cable": "water-eu/barb-hose-10", "m": 2 }],
            "joints": [], "on": ["pump"], "open": []
        }));
        project["notes"] = json!({ "n": { "canvasId": "canvas-1", "x": 0, "y": 0, "text": note } });
        analysis_of(&setup, &project)
    };
    assert!(says(&answer_to("200 L fresh tank"), "wat-note-01", "info"));
    for quiet in ["107 L fresh tank", "up to 10 L/min", "< 200 L", "two people, one week"] {
        assert!(is_quiet(&answer_to(quiet), "wat-note-01"), "{quiet}");
    }
}

/// A crossed feed comes first over a fuse too large on the same network, as what's found there rests on it. A person fixes it first.
#[test]
fn a_fault_a_network_rests_on_comes_ahead_of_the_worst_found_on_that_network() {
    let setup = setup();
    let analysis = checked(
        &setup,
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "pos": "electrical-eu/victron-busbar-150a-4p", "neg": "electrical-eu/victron-busbar-150a-4p", "a": "electrical-eu/maxxair-maxxfan", "b": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "id": "crossed-pos", "a": "f.b", "b": "neg.t1", "cable": "electrical-eu/h07v-k-10", "m": 1 }, { "id": "crossed-neg", "a": "bat.b-neg", "b": "pos.t1", "cable": "electrical-eu/h07v-k-10", "m": 1 },
                { "id": "a-pos", "a": "pos.t2", "b": "a.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "id": "a-neg", "a": "a.neg", "b": "neg.t2", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
                { "id": "b-pos", "a": "pos.t3", "b": "b.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "id": "b-neg", "a": "b.neg", "b": "neg.t3", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
            ],
            "joints": [["bat.b-pos", "f.a"]], "on": ["a", "b"], "conditions": surface()
        }),
    );
    let first = &analysis["findings"][0];
    assert!(first["instanceKey"].as_str().unwrap().contains("origin:crossed-"), "{first:?}");
    assert_eq!(first["danger"], "harm");
    assert!(says(&analysis, "size-t3-a", "error"), "what's on the network still stands");
    assert!(analysis["rows"][0]["instanceKeys"][0].as_str().unwrap().contains("origin:crossed-"));
}

/// What a maker's cable table is worked out for isn't asked of every cable, where its sheet leaves the class to the installation
#[test]
fn a_class_a_makers_table_is_only_worked_out_for_is_said_and_is_no_fault() {
    let setup = setup();
    let system = |cable: &str| {
        json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "chg": "electrical-eu/victron-blue-smart-ip22-12-30" },
            "runs": [{ "id": "dc", "a": "f.b", "b": "chg.dc-pos", "cable": cable, "m": 1 }, { "id": "back", "a": "chg.dc-neg", "b": "bat.b-neg", "cable": cable, "m": 1 }],
            "joints": [["bat.b-pos", "f.a"]], "on": ["chg"], "conditions": surface()
        })
    };
    let lower = checked(&setup, system("electrical-eu/h07v-k-16"));
    assert!(says(&lower, "elec-cbl-01", "info") && !says(&lower, "elec-cbl-01", "warning"), "{:?}", findings_of(&lower, "elec-cbl-01"));
    assert!(findings_of(&lower, "elec-cbl-01")[0]["summary"].as_str().unwrap().contains("works out its cable table"));
}
