//! The network from wiring to readings and findings, on small systems whose answers can be worked out by hand

mod common;

use common::*;
use serde_json::{json, Value};
use yadori_core::analysis::{Analysis, NetworkStatus};
use yadori_core::fact::FactValue;
use yadori_core::{analyze, suggest, Severity};

fn fact(value: f64, unit: &str) -> Value {
    return json!({ "value": value, "unit": unit, "source": null });
}

fn text(value: &str) -> Value {
    return json!({ "value": value, "unit": null, "source": null });
}

fn flag(value: bool) -> Value {
    return json!({ "value": value, "unit": null, "source": null });
}

fn part(id: &str, behaviour: &str, facts: Value, ports: &[(&str, &str, Option<&str>)]) -> Value {
    let ports: Vec<Value> = ports
        .iter()
        .map(|(port_id, polarity, side)| {
            let mut port_facts = json!({ "polarity": text(polarity) });
            if let Some(side) = side {
                port_facts["side"] = text(side);
            }
            return json!({ "id": port_id, "name": port_id, "kind": "dc-power", "x": 0, "y": 0, "facts": port_facts });
        })
        .collect();
    return json!({
        "id": id, "name": id, "brand": null, "model": null, "category": null, "unit": "piece", "body": null, "art": null,
        "image": null, "referenceImage": null, "ports": ports,
        "behaviours": [{ "type": behaviour, "facts": facts }], "material": null, "price": null
    });
}

fn battery(volts: f64, ri: f64) -> Value {
    return part("battery", "battery", json!({ "nominalVoltage": fact(volts, "V"), "internalResistance": fact(ri, "mohm") }), &[("pos", "positive", None), ("neg", "negative", None)]);
}

fn load(amps: f64) -> Value {
    return part("load", "load", json!({ "ratedCurrent": fact(amps, "A") }), &[("pos", "positive", None), ("neg", "negative", None)]);
}

fn power_load(watts: f64, volts: f64) -> Value {
    return part("load", "load", json!({ "ratedPower": fact(watts, "W"), "nominalVoltage": fact(volts, "V"), "minVoltage": fact(volts * 0.75, "V") }), &[("pos", "positive", None), ("neg", "negative", None)]);
}

fn fuse(rating: f64) -> Value {
    let mut definition = part("fuse", "fuse", json!({ "rating": fact(rating, "A"), "family": text("blade") }), &[("a", "positive", None), ("b", "positive", None)]);
    definition["ports"][1]["facts"].as_object_mut().unwrap().remove("polarity");
    definition["ports"][0]["facts"].as_object_mut().unwrap().remove("polarity");
    return definition;
}

fn cable(area: f64) -> Value {
    return json!({
        "id": format!("cable-{area}"), "name": format!("{area} mm2"), "brand": null, "model": null, "category": null, "unit": "m", "body": null, "art": null,
        "image": null, "referenceImage": null, "ports": [], "behaviours": [],
        "material": { "kind": "cable", "rollLengths": [], "facts": { "crossSection": fact(area, "mm2"), "maxTemperature": fact(70.0, "degC"), "ratedVoltage": fact(750.0, "V") } },
        "price": null
    });
}

struct System {
    project: Value,
}

impl System {
    fn new() -> Self {
        let mut project = project_json();
        project["canvases"][0]["id"] = json!("c");
        return Self { project };
    }

    fn place(&mut self, id: &str, definition: Value) -> &mut Self {
        let part_id = format!("part-{id}");
        self.project["parts"][&part_id] = listed(definition);
        self.project["placements"][id] = placed(&part_id);
        return self;
    }

    fn joint(&mut self, id: &str, a: (&str, &str), b: (&str, &str)) -> &mut Self {
        self.project["joints"][id] = json!({ "a": port(a.0, a.1), "b": port(b.0, b.1) });
        return self;
    }

    fn wire(&mut self, id: &str, area: f64, metres: f64, a: (&str, &str), b: (&str, &str)) -> &mut Self {
        let material = format!("cable-{area}");
        self.project["parts"][&material] = listed(cable(area));
        self.project["runs"][id] = run(Some(&material), Some(metres), "confirmed", json!([{ "a": port(a.0, a.1), "b": port(b.0, b.1) }]));
        self.project["runs"][id]["conditions"] = json!({ "ambient": fact(30.0, "degC"), "installation": text("free-air"), "circuitsInRoute": { "value": 1, "unit": null, "source": null } });
        return self;
    }

    fn on(&mut self, ids: &[&str]) -> &mut Self {
        self.project["scenario"]["on"] = json!(ids);
        return self;
    }

    fn analyze(&self) -> Analysis {
        return analyze(&parse(&self.project), &[electrical_pack()]);
    }
}

fn amps(analysis: &Analysis, run_id: &str) -> f64 {
    let reading = analysis.flows.runs.iter().find(|reading| reading.run_id.as_str() == run_id && reading.name == "current").unwrap();
    let FactValue::Number(value) = reading.value.details().unwrap().value else {
        panic!("a number");
    };
    return value;
}

fn volts(analysis: &Analysis, placement: &str, port_id: &str) -> f64 {
    let reading = analysis.flows.ports.iter().find(|reading| reading.port.placement_id.as_str() == placement && reading.port.port_id.as_str() == port_id).unwrap();
    let FactValue::Number(value) = reading.value.details().unwrap().value else {
        panic!("a number");
    };
    return value;
}

fn state(analysis: &Analysis, placement: &str) -> String {
    return analysis.flows.devices.iter().find(|device| device.placement_id.as_str() == placement).unwrap().state.clone();
}

fn has(analysis: &Analysis, rule: &str, severity: Severity) -> bool {
    return analysis.findings.iter().any(|finding| finding.rule_id.as_str() == format!("electrical-eu.{rule}") && finding.severity == severity);
}

#[track_caller]
fn close(actual: f64, expected: f64, tolerance: f64) {
    assert!((actual - expected).abs() <= tolerance, "expected {expected}, got {actual}");
}

fn simple(load_part: Value, area: f64, metres: f64) -> System {
    let mut system = System::new();
    system.place("bat", battery(12.0, 10.0)).place("f", fuse(30.0)).place("l", load_part);
    system.joint("j1", ("bat", "pos"), ("f", "a"));
    system.wire("feed", area, metres, ("f", "b"), ("l", "pos"));
    system.wire("back", area, metres, ("l", "neg"), ("bat", "neg"));
    return system;
}

#[test]
fn a_load_draws_its_current_and_the_cable_drops_its_voltage() {
    let mut system = simple(load(10.0), 4.0, 5.0);
    system.on(&["l"]);
    let analysis = system.analyze();
    close(amps(&analysis, "feed"), 10.0, 1e-6);
    // 10 A x 10 mohm in the battery, then 4.95 mohm/m x 1.0393 x 5 m x 2 at 30 degC
    let battery_drop = 10.0 * 0.010;
    let wire_each = 10.0 * 4.95 * (1.0 + 0.00393 * 10.0) * 5.0 / 1000.0;
    close(volts(&analysis, "bat", "pos"), 12.0 - battery_drop, 1e-3);
    close(volts(&analysis, "l", "pos") - volts(&analysis, "l", "neg"), 12.0 - battery_drop - 2.0 * wire_each, 2e-3);
    assert_eq!(state(&analysis, "l"), "on");
    assert_eq!(state(&analysis, "f"), "closed");
    assert!(analysis.flows.networks.iter().all(|network| network.status != NetworkStatus::NotConverged));
}

#[test]
fn a_load_that_is_off_draws_nothing() {
    let analysis = simple(load(10.0), 4.0, 5.0).analyze();
    close(amps(&analysis, "feed"), 0.0, 1e-9);
    assert_eq!(state(&analysis, "l"), "off");
}

#[test]
fn a_constant_power_load_draws_more_as_the_voltage_falls() {
    let mut system = simple(power_load(120.0, 12.0), 1.5, 10.0);
    system.on(&["l"]);
    let analysis = system.analyze();
    let current = amps(&analysis, "feed");
    assert!(current > 10.0, "{current}");
    let across = volts(&analysis, "l", "pos") - volts(&analysis, "l", "neg");
    close(across * current, 120.0, 0.05);
}

#[test]
fn a_load_too_big_for_its_cable_does_not_settle_and_gives_no_readings() {
    let mut system = simple(power_load(5000.0, 12.0), 0.75, 30.0);
    system.on(&["l"]);
    let analysis = system.analyze();
    assert!(analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical.not-converged" && finding.severity == Severity::NotVerified));
    assert!(analysis.flows.networks.iter().any(|network| network.status == NetworkStatus::NotConverged));
    assert!(!analysis.flows.runs.iter().any(|reading| reading.name == "current"));
}

#[test]
fn a_fuse_over_its_opening_current_blows_and_the_load_loses_its_supply() {
    let mut system = simple(load(50.0), 16.0, 1.0);
    system.on(&["l"]);
    let analysis = system.analyze();
    assert_eq!(state(&analysis, "f"), "blown");
    close(amps(&analysis, "feed"), 0.0, 1e-6);
}

#[test]
fn a_fuse_between_its_rating_and_its_opening_current_is_overloaded() {
    let mut system = simple(load(35.0), 16.0, 1.0);
    system.on(&["l"]);
    assert_eq!(state(&system.analyze(), "f"), "overloaded");
}

#[test]
fn an_open_switch_cuts_the_load() {
    let mut system = System::new();
    let mut switch = part("switch", "switch", json!({}), &[("a", "positive", None), ("b", "positive", None)]);
    switch["ports"][0]["facts"].as_object_mut().unwrap().remove("polarity");
    switch["ports"][1]["facts"].as_object_mut().unwrap().remove("polarity");
    system.place("bat", battery(12.0, 10.0)).place("s", switch).place("l", load(5.0));
    system.joint("j", ("bat", "pos"), ("s", "a"));
    system.wire("feed", 4.0, 1.0, ("s", "b"), ("l", "pos"));
    system.wire("back", 4.0, 1.0, ("l", "neg"), ("bat", "neg"));
    system.on(&["l"]);
    system.project["scenario"]["open"] = json!(["s"]);
    let analysis = system.analyze();
    assert_eq!(state(&analysis, "s"), "open");
    assert_eq!(state(&analysis, "l"), "no-supply");
    close(amps(&analysis, "feed"), 0.0, 1e-9);
}

fn four_batteries(system: &mut System) {
    for id in ["a", "b", "c", "d"] {
        system.place(id, battery(12.8, 5.0));
    }
}

fn two_s_two_p(system: &mut System) {
    four_batteries(system);
    // Strings a over b and c over d, with the tops and bottoms joined
    system.wire("mid1", 25.0, 0.5, ("a", "neg"), ("b", "pos"));
    system.wire("mid2", 25.0, 0.5, ("c", "neg"), ("d", "pos"));
    system.wire("top", 25.0, 0.5, ("a", "pos"), ("c", "pos"));
    system.wire("bottom", 25.0, 0.5, ("b", "neg"), ("d", "neg"));
}

#[test]
fn a_2s2p_bank_is_recognised_and_shares_current() {
    let mut system = System::new();
    two_s_two_p(&mut system);
    system.place("l", load(20.0));
    system.wire("feed", 25.0, 1.0, ("a", "pos"), ("l", "pos"));
    system.wire("back", 25.0, 1.0, ("l", "neg"), ("b", "neg"));
    system.on(&["l"]);
    let analysis = system.analyze();
    assert!(!analysis.findings.iter().any(|finding| finding.severity == Severity::Error && finding.rule_id.as_str() == "electrical-eu.elec-short"));
    assert!(!has(&analysis, "elec-bank-mismatch", Severity::Error));
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical.bank-not-recognised"));
    close(amps(&analysis, "feed"), 20.0, 1e-6);
    let through_second_string = amps(&analysis, "mid2");
    assert!(through_second_string > 8.0 && through_second_string < 12.0, "{through_second_string}");
    // Each battery adds its 12.8 V, so 25.6 V less what's dropped on the way
    let across = volts(&analysis, "l", "pos") - volts(&analysis, "l", "neg");
    assert!(across > 25.0 && across <= 25.6, "{across}");
}

#[test]
fn batteries_in_series_add_their_voltages() {
    let mut system = System::new();
    system.place("a", battery(12.8, 5.0)).place("b", battery(12.8, 5.0));
    system.joint("link", ("a", "neg"), ("b", "pos"));
    system.place("l", load(10.0));
    system.wire("feed", 4.0, 1.0, ("a", "pos"), ("l", "pos"));
    system.wire("back", 4.0, 1.0, ("l", "neg"), ("b", "neg"));
    system.on(&["l"]);
    let analysis = system.analyze();
    assert!(!has(&analysis, "elec-short", Severity::Error));
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical-eu.port-kinds"));
    let across = volts(&analysis, "l", "pos") - volts(&analysis, "l", "neg");
    assert!(across > 25.0 && across < 25.7, "{across}");
}

#[test]
fn a_battery_joined_to_itself_is_a_short() {
    let mut system = System::new();
    system.place("a", battery(12.8, 5.0));
    system.wire("short", 4.0, 1.0, ("a", "pos"), ("a", "neg"));
    assert!(has(&system.analyze(), "elec-short", Severity::Error));
}

#[test]
fn two_batteries_in_a_positive_to_negative_ring_are_a_short() {
    let mut system = System::new();
    system.place("a", battery(12.8, 5.0)).place("b", battery(12.8, 5.0));
    system.joint("one", ("a", "pos"), ("b", "neg"));
    system.joint("two", ("b", "pos"), ("a", "neg"));
    assert!(has(&system.analyze(), "elec-short", Severity::Error));
}

#[test]
fn two_batteries_in_parallel_with_different_voltages_mismatch() {
    let mut system = System::new();
    system.place("a", battery(12.8, 5.0)).place("b", battery(25.6, 5.0));
    system.joint("one", ("a", "pos"), ("b", "pos"));
    system.joint("two", ("a", "neg"), ("b", "neg"));
    assert!(has(&system.analyze(), "elec-bank-mismatch", Severity::Error));
}

#[test]
fn a_12_8_v_battery_and_a_12_v_inverter_are_one_system() {
    let mut system = System::new();
    let inverter = part("inverter", "inverter-charger", json!({ "nominalVoltage": fact(12.0, "V"), "continuousPower": fact(800.0, "W") }), &[("pos", "positive", Some("dc")), ("neg", "negative", Some("dc"))]);
    system.place("bat", battery(12.8, 5.0)).place("inv", inverter);
    system.wire("feed", 25.0, 1.0, ("bat", "pos"), ("inv", "pos"));
    system.wire("back", 25.0, 1.0, ("inv", "neg"), ("bat", "neg"));
    assert!(!has(&system.analyze(), "elec-bank-mismatch", Severity::Error));
}

#[test]
fn a_run_takes_its_polarity_from_what_it_reaches_through_a_fuse() {
    let system = simple(load(5.0), 4.0, 1.0);
    let analysis = system.analyze();
    let polarity = |run_id: &str| analysis.flows.runs.iter().find(|reading| reading.run_id.as_str() == run_id && reading.name == "polarity").map(|reading| reading.value.clone());
    assert_eq!(polarity("feed").unwrap().details().unwrap().value, FactValue::Text("positive".to_string()));
    assert_eq!(polarity("back").unwrap().details().unwrap().value, FactValue::Text("negative".to_string()));
}

#[test]
fn only_what_travels_is_marked_as_moving_and_only_what_can_be_operated_has_a_control() {
    let mut system = simple(load(5.0), 4.0, 1.0);
    system.on(&["l"]);
    let analysis = system.analyze();
    assert!(analysis.flows.runs.iter().all(|reading| reading.is_moving == (reading.name == "current")));
    let control = |id: &str| analysis.flows.devices.iter().find(|device| device.placement_id.as_str() == id).unwrap().control;
    assert_eq!(control("l"), Some(yadori_core::analysis::DeviceControl::On));
    assert_eq!(control("f"), None);
    assert_eq!(control("bat"), None);
}

#[test]
fn a_device_wired_backwards_is_reversed_polarity() {
    let mut system = System::new();
    system.place("bat", battery(12.8, 5.0)).place("l", load(5.0));
    system.wire("feed", 4.0, 1.0, ("bat", "pos"), ("l", "neg"));
    system.wire("back", 4.0, 1.0, ("l", "pos"), ("bat", "neg"));
    let analysis = system.analyze();
    assert!(has(&analysis, "elec-reversed-polarity", Severity::Error));
}

#[test]
fn a_12v_device_on_a_24v_bank_mismatches() {
    let mut system = System::new();
    system.place("a", battery(12.8, 5.0)).place("b", battery(12.8, 5.0));
    system.joint("link", ("a", "neg"), ("b", "pos"));
    let mut device = load(5.0);
    device["behaviours"][0]["facts"]["nominalVoltage"] = fact(12.0, "V");
    system.place("l", device);
    system.wire("feed", 4.0, 1.0, ("a", "pos"), ("l", "pos"));
    system.wire("back", 4.0, 1.0, ("l", "neg"), ("b", "neg"));
    assert!(has(&system.analyze(), "elec-device-voltage", Severity::Error));
}

#[test]
fn a_device_tapped_from_a_series_midpoint_is_flagged() {
    let mut system = System::new();
    system.place("a", battery(12.8, 5.0)).place("b", battery(12.8, 5.0));
    system.joint("link", ("a", "neg"), ("b", "pos"));
    system.place("l", load(5.0));
    system.wire("feed", 4.0, 1.0, ("a", "neg"), ("l", "pos"));
    system.wire("back", 4.0, 1.0, ("l", "neg"), ("b", "neg"));
    assert!(has(&system.analyze(), "elec-ser-02", Severity::Warning));
}

#[test]
fn a_parallel_string_without_its_own_fuse_is_an_error() {
    let mut system = System::new();
    two_s_two_p(&mut system);
    assert!(has(&system.analyze(), "elec-par-01", Severity::Error));
}

#[test]
fn a_load_with_no_fuse_on_either_pole_is_an_error() {
    let mut system = System::new();
    system.place("bat", battery(12.8, 5.0)).place("l", load(5.0));
    system.wire("feed", 4.0, 1.0, ("bat", "pos"), ("l", "pos"));
    system.wire("back", 4.0, 1.0, ("l", "neg"), ("bat", "neg"));
    assert!(has(&system.analyze(), "elec-fuse-04", Severity::Error));
    assert!(!has(&simple(load(5.0), 4.0, 1.0).analyze(), "elec-fuse-04", Severity::Error));
}

#[test]
fn a_cable_that_is_too_thin_fails_with_its_working_and_the_known_conditions_decide_the_severity() {
    let analysis = simple(load(20.0), 1.5, 2.0).analyze();
    let finding = analysis.findings.iter().find(|finding| finding.instance_key == "electrical-eu.size-t1:feed").unwrap();
    assert_eq!(finding.severity, Severity::Error);
    assert_eq!(finding.instance_key, "electrical-eu.size-t1:feed");
    assert_eq!(finding.guide_id.as_deref(), Some("current-capacity"));
    assert!(finding.working.formula.as_deref().unwrap().contains("Capacity = 16 A"), "{:?}", finding.working.formula);
    assert_eq!(finding.working.deciding_test.as_deref(), Some("current"));
    assert!(finding.source.as_ref().unwrap().reading.is_some());
    assert!(!finding.summary.to_lowercase().contains("safe"));
}

#[test]
fn a_cable_that_fails_only_under_assumed_conditions_answers_not_verified() {
    let mut system = simple(load(20.0), 4.0, 2.0);
    system.project["runs"]["feed"]["conditions"] = json!(null);
    let analysis = system.analyze();
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "electrical-eu.size-t1" && finding.run_ids.iter().any(|id| id.as_str() == "feed")).unwrap();
    assert_eq!(finding.severity, Severity::NotVerified);
    assert!(finding.working.assumptions.iter().any(|text| text.contains("assumed")));
}

#[test]
fn a_cable_that_only_fails_at_shut_off_answers_not_verified_until_its_conditions_are_stated() {
    // 800 W at 90 % draws 74 A at 12 V and 97 A at its lowest 9.2 V, and 16 mm² carries at most 90 A
    let inverter = part("inv", "inverter-charger", json!({ "nominalVoltage": fact(12.0, "V"), "continuousPower": fact(800.0, "W"), "efficiency": fact(90.0, "%"), "inputVoltageMin": fact(9.2, "V") }), &[("pos", "positive", Some("dc")), ("neg", "negative", Some("dc"))]);
    let mut assumed = System::new();
    assumed.place("battery", battery(12.8, 5.0)).place("load", inverter.clone());
    assumed.wire("feed", 16.0, 1.0, ("battery", "pos"), ("load", "pos")).wire("return", 16.0, 1.0, ("load", "neg"), ("battery", "neg"));
    assumed.project["runs"]["feed"]["conditions"] = json!(null);
    assumed.project["runs"]["return"]["conditions"] = json!(null);
    let analysis = assumed.analyze();
    assert!(!has(&analysis, "size-t1", Severity::Error), "the only thing that makes this fail is what nobody stated");
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "electrical-eu.size-t1").unwrap();
    assert_eq!(finding.severity, Severity::NotVerified);
    assert!(finding.missing.iter().any(|missing| missing.ask.as_deref().is_some_and(|ask| ask.starts_with("condition:"))), "it asks how the cable runs");

    let mut stated = System::new();
    stated.place("battery", battery(12.8, 5.0)).place("load", inverter);
    stated.wire("feed", 16.0, 1.0, ("battery", "pos"), ("load", "pos")).wire("return", 16.0, 1.0, ("load", "neg"), ("battery", "neg"));
    assert!(has(&stated.analyze(), "size-t1", Severity::Error), "what a person stated stands");
}

#[test]
fn a_cable_too_thin_at_its_kindest_is_found_and_reads_by_that() {
    let mut system = simple(load(100.0), 6.0, 1.0);
    system.project["runs"]["feed"]["conditions"] = json!(null);
    let analysis = system.analyze();
    let finding = analysis.findings.iter().find(|finding| finding.instance_key == "electrical-eu.size-t1:feed").unwrap();
    assert_eq!(finding.severity, Severity::Error);
    assert!(finding.summary.contains("carries 50 A"), "{}", finding.summary);
    assert!(finding.summary.contains("the most it carries"), "{}", finding.summary);
    assert!(!finding.summary.contains("Assumed"), "{}", finding.summary);
}

#[test]
fn a_drawn_length_answers_not_verified_on_voltage_drop() {
    let mut system = simple(load(5.0), 1.5, 30.0);
    system.project["runs"]["feed"]["length"]["status"] = json!("drawn");
    let analysis = system.analyze();
    assert!(has(&analysis, "size-t2-h", Severity::NotVerified));
    assert!(analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical-eu.size-t2-h" && finding.run_ids.iter().any(|id| id.as_str() == "feed")));
    // The confirmed one still answers
    assert!(analysis.findings.iter().any(|finding| finding.instance_key == "electrical-eu.size-t2-h:back" && finding.severity == Severity::Warning));
}

#[test]
fn a_suggestion_never_overwrites_a_chosen_cable_and_keeps_its_data() {
    let system = simple(load(20.0), 1.5, 2.0);
    let project = parse(&system.project);
    let before = project.clone();
    let suggestions = suggest(&project, &[electrical_pack()]);
    assert_eq!(project, before);
    let cable = suggestions.iter().find(|suggestion| suggestion.kind == "cable-size" && suggestion.run_id.as_ref().is_some_and(|id| id.as_str() == "feed")).unwrap();
    assert!(cable.is_hand_picked);
    let sizing = cable.sizing.as_ref().unwrap();
    assert!(sizing.suggested.unwrap().0 > 1.5);
    assert!(!cable.summary.is_empty());
    assert_eq!(cable.guide_id.as_deref(), Some("cable-sizing"));
    assert!(sizing.notice.contains("qualified electrician"));
}

#[test]
fn an_undecided_connection_gets_a_suggestion_and_is_not_marked_hand_picked() {
    let mut system = simple(load(10.0), 4.0, 2.0);
    system.project["runs"]["feed"]["materialId"] = json!(null);
    let analysis = system.analyze();
    let cable = analysis.suggestions.iter().find(|suggestion| suggestion.kind == "cable-size" && suggestion.run_id.as_ref().is_some_and(|id| id.as_str() == "feed")).unwrap();
    assert!(!cable.is_hand_picked);
    assert!(cable.sizing.as_ref().unwrap().suggested.is_some());
    assert!(has(&analysis, "size-t1", Severity::NotVerified));
}

#[test]
fn a_load_with_no_data_gives_no_suggestion_on_its_path() {
    let system = simple(part("load", "load", json!({}), &[("pos", "positive", None), ("neg", "negative", None)]), 4.0, 2.0);
    let analysis = system.analyze();
    let cable = analysis.suggestions.iter().find(|suggestion| suggestion.kind == "cable-size" && suggestion.run_id.as_ref().is_some_and(|id| id.as_str() == "feed")).unwrap();
    assert_eq!(cable.sizing.as_ref().unwrap().reason.as_deref(), Some("current-needed"));
    assert!(cable.value.details().is_none());
}

#[test]
fn a_converter_links_two_networks_by_power_and_efficiency() {
    let mut system = System::new();
    let converter = part(
        "converter",
        "converter",
        json!({ "efficiency": fact(90.0, "%"), "outputVoltage": fact(12.0, "V"), "inputNominalVoltage": fact(24.0, "V"), "maxPower": fact(120.0, "W") }),
        &[("in+", "positive", Some("input")), ("in-", "negative", Some("input")), ("out+", "positive", Some("output")), ("out-", "negative", Some("output"))],
    );
    system.place("bat", battery(24.0, 5.0)).place("c", converter).place("l", load(5.0));
    system.wire("in", 16.0, 0.5, ("bat", "pos"), ("c", "in+"));
    system.wire("in-back", 16.0, 0.5, ("c", "in-"), ("bat", "neg"));
    system.wire("out", 16.0, 0.5, ("c", "out+"), ("l", "pos"));
    system.wire("out-back", 16.0, 0.5, ("l", "neg"), ("c", "out-"));
    system.on(&["c", "l"]);
    let analysis = system.analyze();
    close(amps(&analysis, "out"), 5.0, 1e-3);
    // About 60 W out at 90 %, from about 24 V
    let input = amps(&analysis, "in");
    close(input, 60.0 / 0.9 / 24.0, 0.05);
    assert_eq!(state(&analysis, "l"), "on");
}

#[test]
fn the_voltage_at_a_port_with_no_supply_stays_unknown() {
    let mut system = System::new();
    system.place("l", load(5.0)).on(&["l"]);
    let analysis = system.analyze();
    let reading = analysis.flows.ports.iter().find(|reading| reading.port.placement_id.as_str() == "l").unwrap();
    assert!(reading.value.details().is_none());
}

#[test]
fn the_not_covered_list_follows_the_domains_in_use() {
    let analysis = simple(load(5.0), 4.0, 2.0).analyze();
    assert!(analysis.not_covered.iter().any(|line| line.what.contains("vehicle's own wiring") && line.standard.contains("body builder guide")));
    assert!(!analysis.not_covered.iter().any(|line| line.id.as_str().contains("en1646")));
    let empty = analyze(&parse(&project_json()), &[electrical_pack()]);
    assert!(empty.not_covered.is_empty());
}

#[test]
fn a_flag_on_a_part_that_needs_it_is_read_and_unknown_is_not_verified() {
    let mut lithium = battery(12.8, 5.0);
    lithium["behaviours"][0]["facts"]["chemistry"] = text("lfp");
    let mut system = System::new();
    system.place("bat", lithium.clone()).place("f", fuse(30.0)).place("l", load(5.0));
    system.joint("j1", ("bat", "pos"), ("f", "a"));
    system.wire("feed", 4.0, 1.0, ("f", "b"), ("l", "pos"));
    system.wire("back", 4.0, 1.0, ("l", "neg"), ("bat", "neg"));
    assert!(has(&system.analyze(), "elec-lfp-01", Severity::NotVerified));
    lithium["behaviours"][0]["facts"]["lowTemperatureChargeProtection"] = flag(false);
    system.place("bat", lithium);
    assert!(has(&system.analyze(), "elec-lfp-01", Severity::Error));
}

/// The sizing method's 24 V inverter on a 2S2P bank, through the whole path from wiring to suggestion
fn inverter_on_a_bank() -> System {
    let mut system = System::new();
    let mut lithium = battery(12.8, 5.0);
    lithium["behaviours"][0]["facts"]["chemistry"] = text("lfp");
    for id in ["a", "b", "c", "d"] {
        system.place(id, lithium.clone());
    }
    let inverter = part(
        "inverter",
        "inverter-charger",
        json!({ "efficiency": fact(94.0, "%"), "continuousPower": fact(2400.0, "W"), "peakPower": fact(5500.0, "W"), "inputVoltageMin": fact(19.0, "V"), "nominalVoltage": fact(24.0, "V"), "recommendedFuse": fact(300.0, "A"), "cableTable": { "value": [{ "maxLength": 5, "area": 50 }], "unit": null, "source": null }, "makerPair": { "value": { "fuse": 300, "area": 50 }, "unit": null, "source": null } }),
        &[("pos", "positive", Some("dc")), ("neg", "negative", Some("dc"))],
    );
    let mut main_fuse = fuse(200.0);
    main_fuse["behaviours"][0]["facts"]["family"] = text("class-t");
    let mut string_fuse = main_fuse.clone();
    string_fuse["behaviours"][0]["facts"]["rating"] = fact(90.0, "A");
    let bus = json!({
        "id": "bus", "name": "bus", "brand": null, "model": null, "category": null, "unit": "piece", "body": null, "art": null,
        "image": null, "referenceImage": null,
        "ports": [{ "id": "1", "name": "1", "kind": "dc-power", "x": 0, "y": 0, "facts": {} }, { "id": "2", "name": "2", "kind": "dc-power", "x": 0, "y": 0, "facts": {} }, { "id": "3", "name": "3", "kind": "dc-power", "x": 0, "y": 0, "facts": {} }, { "id": "4", "name": "4", "kind": "dc-power", "x": 0, "y": 0, "facts": {} }],
        "behaviours": [{ "type": "busbar", "facts": {} }], "material": null, "price": null
    });
    system.place("inv", inverter).place("main-fuse", main_fuse).place("f1", string_fuse.clone()).place("f2", string_fuse).place("pos-bus", bus.clone()).place("neg-bus", bus);
    system.joint("a-mid", ("a", "neg"), ("b", "pos"));
    system.joint("c-mid", ("c", "neg"), ("d", "pos"));
    system.joint("a-fuse", ("a", "pos"), ("f1", "a"));
    system.joint("c-fuse", ("c", "pos"), ("f2", "a"));
    system.wire("string1", 25.0, 0.5, ("f1", "b"), ("pos-bus", "1"));
    system.wire("string2", 25.0, 0.5, ("f2", "b"), ("pos-bus", "2"));
    system.wire("return1", 25.0, 0.5, ("b", "neg"), ("neg-bus", "1"));
    system.wire("return2", 25.0, 0.5, ("d", "neg"), ("neg-bus", "2"));
    system.joint("bus-fuse", ("pos-bus", "3"), ("main-fuse", "a"));
    system.wire("main", 70.0, 2.0, ("main-fuse", "b"), ("inv", "pos"));
    system.wire("main-return", 70.0, 2.0, ("inv", "neg"), ("neg-bus", "3"));
    // The worked examples' conditions
    for run in system.project["runs"].as_object_mut().unwrap().values_mut() {
        run["conditions"]["ambient"] = fact(40.0, "degC");
    }
    for area in ["25", "70"] {
        system.project["parts"][format!("cable-{area}")]["definition"]["material"]["facts"]["maxTemperature"] = fact(90.0, "degC");
    }
    return system;
}

#[test]
fn the_inverter_on_a_2s2p_bank_gets_the_methods_answer_through_the_graph() {
    let system = inverter_on_a_bank();
    let analysis = system.analyze();
    let cable = |run_id: &str| analysis.suggestions.iter().find(|suggestion| suggestion.kind == "cable-size" && suggestion.run_id.as_ref().is_some_and(|id| id.as_str() == run_id)).unwrap().sizing.as_ref().unwrap();

    let main = cable("main");
    close(main.values.as_ref().unwrap().ib.0, 2400.0 / (0.94 * 19.0), 0.01);
    assert_eq!(main.suggested.unwrap().0, 70.0);
    assert_eq!(main.fuse.as_ref().unwrap().rating.0, 200.0);
    assert!(main.has_flag("maker-pair-fails-coordination"));
    assert!(main.has_flag("below-maker-value"));

    let string = cable("string1");
    close(string.values.as_ref().unwrap().ib.0, 67.2, 0.2);
    assert_eq!(string.fuse.as_ref().unwrap().family, "class-t");
    assert_eq!(string.suggested.unwrap().0, 25.0);

    // The chosen cables hold up, and the string fuses are not missing
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical-eu.elec-par-01"));
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical-eu.size-t3-a" && finding.severity == Severity::Error));
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical-eu.elec-par-02" && finding.severity == Severity::Warning));
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical.bank-not-recognised"));
    // Lithium with no published fault current stays open, and the suggestion says what to consider
    assert!(has(&analysis, "elec-fuse-01", Severity::NotVerified));
}

fn battery_of(brand: &str, model: &str) -> Value {
    let mut definition = battery(12.8, 5.0);
    definition["brand"] = json!(brand);
    definition["model"] = json!(model);
    return definition;
}

#[test]
fn two_models_in_one_series_string_are_flagged() {
    let mut system = System::new();
    system.place("a", battery_of("Maker", "One")).place("b", battery_of("Other", "Two")).place("l", load(5.0));
    system.wire("link", 10.0, 0.2, ("a", "neg"), ("b", "pos"));
    system.wire("feed", 10.0, 1.0, ("a", "pos"), ("l", "pos"));
    system.wire("back", 10.0, 1.0, ("l", "neg"), ("b", "neg"));
    assert!(has(&system.analyze(), "elec-ser-03", Severity::Error));
}

#[test]
fn the_same_model_in_series_is_not_flagged_and_neither_are_parts_with_no_model_stated() {
    let mut same = System::new();
    same.place("a", battery_of("Maker", "One")).place("b", battery_of("Maker", "One")).place("l", load(5.0));
    same.wire("link", 10.0, 0.2, ("a", "neg"), ("b", "pos"));
    same.wire("feed", 10.0, 1.0, ("a", "pos"), ("l", "pos"));
    same.wire("back", 10.0, 1.0, ("l", "neg"), ("b", "neg"));
    assert!(!has(&same.analyze(), "elec-ser-03", Severity::Error));

    let mut unstated = System::new();
    unstated.place("a", battery(12.8, 5.0)).place("b", battery(12.8, 5.0)).place("l", load(5.0));
    unstated.wire("link", 10.0, 0.2, ("a", "neg"), ("b", "pos"));
    unstated.wire("feed", 10.0, 1.0, ("a", "pos"), ("l", "pos"));
    unstated.wire("back", 10.0, 1.0, ("l", "neg"), ("b", "neg"));
    assert!(!has(&unstated.analyze(), "elec-ser-03", Severity::Error));
}

#[test]
fn a_thinner_cable_than_the_strings_add_up_to_is_flagged() {
    let mut system = inverter_on_a_bank();
    system.wire("main", 35.0, 2.0, ("main-fuse", "b"), ("inv", "pos"));
    let analysis = system.analyze();
    assert!(has(&analysis, "elec-par-02", Severity::Warning));
    // 35 mm2 in free air holds well under the 200 A fuse
    assert!(analysis.findings.iter().any(|finding| finding.instance_key == "electrical-eu.size-t3-a:main" && finding.severity == Severity::Error));
}

#[test]
fn a_fix_for_a_thin_cable_offers_a_part_already_on_the_list() {
    let mut system = simple(load(20.0), 1.5, 2.0);
    system.project["parts"]["cable-4"] = listed(cable(4.0));
    let analysis = system.analyze();
    let finding = analysis.findings.iter().find(|finding| finding.instance_key == "electrical-eu.size-t1:feed").unwrap();
    let fix = finding.fix.as_ref().unwrap();
    assert_eq!(fix.commands[0].name, "run.setMaterial");
}

#[test]
fn a_fix_for_a_thin_cable_chosen_by_hand_is_the_suggested_size_and_the_suggestion_can_be_taken_too() {
    let mut system = simple(load(20.0), 1.5, 2.0);
    system.project["parts"]["cable-4"] = listed(cable(4.0));
    let analysis = system.analyze();
    let suggestion = analysis.suggestions.iter().find(|suggestion| suggestion.run_id.as_ref().is_some_and(|id| id.as_str() == "feed")).unwrap();
    assert!(suggestion.is_hand_picked);
    assert_eq!(suggestion.fix.as_ref().unwrap().commands.last().unwrap().name, "run.setMaterial");
}

#[test]
fn a_finding_with_no_press_to_take_says_what_to_do() {
    let mut system = simple(load(20.0), 1.5, 2.0);
    system.place("other", battery(24.0, 10.0));
    let analysis = system.analyze();
    assert!(analysis.findings.iter().filter(|finding| finding.severity != Severity::NotVerified && !finding.rule_id.as_str().starts_with("core.")).all(|finding| finding.to_do.is_some() || finding.fix.is_some()));
}

#[test]
fn a_weak_fuse_in_series_with_a_strong_one_passes_only_with_a_known_fault_current() {
    let mut known = inverter_on_a_bank();
    for id in ["a", "b", "c", "d"] {
        let part_id = format!("part-{id}");
        known.project["parts"][&part_id]["definition"]["behaviours"][0]["facts"]["shortCircuitCurrent"] = fact(5000.0, "A");
    }
    // Both strings at 10 kA in all. Class T is rated 20 kA, so nothing here is below it.
    assert!(!has(&known.analyze(), "elec-fuse-01", Severity::Error));

    known.project["parts"]["part-f1"]["definition"]["behaviours"][0]["facts"]["family"] = text("blade");
    known.project["parts"]["part-f2"]["definition"]["behaviours"][0]["facts"]["family"] = text("blade");
    known.project["parts"]["part-main-fuse"]["definition"]["behaviours"][0]["facts"]["family"] = text("blade");
    // With only their family's typical figure, that alone can't say they fall short
    let analysis = known.analyze();
    assert!(!has(&analysis, "elec-fuse-01", Severity::Error));
    assert!(has(&analysis, "elec-fuse-01", Severity::NotVerified));

    // Stated on the parts, it can
    for part in ["part-f1", "part-f2", "part-main-fuse"] {
        known.project["parts"][part]["definition"]["behaviours"][0]["facts"]["interruptRating"] = fact(1000.0, "A");
    }
    assert!(has(&known.analyze(), "elec-fuse-01", Severity::Error));
}

#[test]
fn analysis_is_deterministic_and_does_not_change_the_project() {
    let system = inverter_on_a_bank();
    let project = parse(&system.project);
    let copy = project.clone();
    let first = analyze(&project, &[electrical_pack()]);
    let second = analyze(&project, &[electrical_pack()]);
    assert_eq!(first, second);
    assert_eq!(project, copy);
}

#[test]
fn every_finding_and_suggestion_explains_itself() {
    let mut system = inverter_on_a_bank();
    system.wire("main", 16.0, 2.0, ("main-fuse", "b"), ("inv", "pos"));
    let analysis = system.analyze();
    for finding in &analysis.findings {
        assert!(!finding.summary.contains('{'), "{}: {}", finding.rule_id, finding.summary);
        assert!(!finding.summary.is_empty());
        if finding.rule_id.as_str().starts_with("electrical-eu.") {
            assert!(finding.guide_id.is_some(), "{}", finding.rule_id);
            assert!(finding.source.is_some());
            assert!(!finding.working.method.is_empty());
        }
    }
    for suggestion in &analysis.suggestions {
        assert!(!suggestion.summary.contains('{'), "{}", suggestion.summary);
        assert!(suggestion.source.is_some());
        assert!(suggestion.guide_id.is_some());
    }
}

#[test]
fn a_drop_over_a_target_equal_to_the_hard_limit_is_reported_once() {
    let mut system = simple(load(40.0), 2.5, 12.0);
    system.project["runs"]["feed"]["conditions"]["circuitClass"] = text("critical");
    let analysis = system.analyze();
    assert!(analysis.findings.iter().any(|finding| finding.instance_key == "electrical-eu.size-t2-h:feed"));
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical-eu.size-t2-t" && finding.severity != Severity::NotVerified));
}

#[test]
fn a_plain_inverter_with_no_charge_current_is_still_sized_on_what_it_draws() {
    let analysis = inverter_on_a_bank().analyze();
    let main = analysis.suggestions.iter().find(|suggestion| suggestion.kind == "cable-size" && suggestion.run_id.as_ref().is_some_and(|id| id.as_str() == "main")).unwrap();
    assert!(main.working.assumptions.iter().any(|text| text.contains("no charge current")));
}

/// A person's dismissal as the app records it: against what the check reads now
fn dismissed_by_person(system: &mut System, key: &str) {
    system.project["dismissed"][key] = json!({ "by": "person", "reason": "Only for a moment" });
    let recorded = yadori_core::analysis::dismissal::record(&parse(&system.project), &[electrical_pack()], &[key.to_string()]);
    system.project = serde_json::to_value(recorded).unwrap();
}

fn finding_of<'a>(analysis: &'a Analysis, key: &str) -> &'a yadori_core::analysis::Finding {
    return analysis.findings.iter().find(|finding| finding.instance_key == key).unwrap();
}

#[test]
fn a_dismissed_overload_reopens_when_the_load_is_raised_and_closes_again_when_it_goes_back() {
    let key = "electrical-eu.size-t1:feed";
    let mut system = simple(load(20.0), 1.5, 2.0);
    dismissed_by_person(&mut system, key);
    assert!(finding_of(&system.analyze(), key).is_dismissed);

    // Within a tenth is the same fault
    system.project["parts"]["part-l"]["definition"] = load(21.0);
    let close_to_it = system.analyze();
    assert!(finding_of(&close_to_it, key).is_dismissed);
    assert!(finding_of(&close_to_it, key).reopened.is_none());

    system.project["parts"]["part-l"]["definition"] = load(60.0);
    let raised = system.analyze();
    let finding = finding_of(&raised, key);
    assert!(!finding.is_dismissed, "{:?}", finding.working);
    assert_eq!(finding.dismissal, None, "it isn't a proposal to accept");
    let reopened = finding.reopened.as_ref().unwrap();
    assert_eq!(reopened.reason.as_deref(), Some("Only for a moment"));
    assert!(reopened.was_summary.as_deref().unwrap().contains("20"), "{reopened:?}");
    assert!(!reopened.why.is_empty());
    assert!(raised.rows.iter().any(|row| row.instance_keys.iter().any(|instance| instance == key)), "it counts as open");

    system.project["parts"]["part-l"]["definition"] = load(20.0);
    assert!(finding_of(&system.analyze(), key).is_dismissed);
}

#[test]
fn a_dismissal_closes_nothing_when_nothing_records_what_it_was_against() {
    let key = "electrical-eu.size-t1:feed";
    let mut system = simple(load(20.0), 1.5, 2.0);
    system.project["dismissed"][key] = json!({ "by": "person", "reason": null });
    let finding = finding_of(&system.analyze(), key).clone();
    assert!(!finding.is_dismissed);
    assert!(finding.reopened.is_some());
}

#[test]
fn a_dismissal_reopens_when_the_severity_changes_or_the_fault_reaches_something_new() {
    let key = "electrical-eu.size-t1:feed";
    let mut system = simple(load(20.0), 1.5, 2.0);
    dismissed_by_person(&mut system, key);
    let against = system.project["dismissed"][key]["against"].clone();

    system.project["dismissed"][key]["against"]["severity"] = json!("warning");
    assert!(finding_of(&system.analyze(), key).reopened.as_ref().unwrap().why.contains("an error"));

    system.project["dismissed"][key]["against"] = against;
    system.project["dismissed"][key]["against"]["about"] = json!([]);
    assert!(finding_of(&system.analyze(), key).reopened.as_ref().unwrap().why.contains("concerns"));
}

fn network_assumptions(analysis: &Analysis) -> Vec<String> {
    return analysis.flows.networks.iter().flat_map(|network| network.assumptions.clone()).collect();
}

#[test]
fn a_rated_power_with_no_efficiency_is_said_to_be_taken_as_the_draw_and_what_rests_on_it_is_an_estimate() {
    let mut system = simple(power_load(120.0, 12.0), 16.0, 1.0);
    system.on(&["l"]);
    let analysis = system.analyze();
    assert!(network_assumptions(&analysis).iter().any(|assumption| assumption.contains("no efficiency stated")), "{:?}", network_assumptions(&analysis));
    let reading = analysis.flows.runs.iter().find(|reading| reading.run_id.as_str() == "feed" && reading.name == "current").unwrap();
    assert!(reading.is_estimate);
    let design = analysis.findings.iter().flat_map(|finding| finding.working.assumptions.iter()).chain(analysis.suggestions.iter().flat_map(|suggestion| suggestion.working.assumptions.iter()));
    assert!(design.into_iter().any(|assumption| assumption.contains("no efficiency stated")), "the cable's own answer says what it rests on");

    system.project["parts"]["part-l"]["definition"]["behaviours"][0]["facts"]["efficiency"] = fact(90.0, "%");
    let stated = system.analyze();
    assert!(!network_assumptions(&stated).iter().any(|assumption| assumption.contains("no efficiency stated")));
}

#[test]
fn a_converter_with_no_efficiency_uses_the_packs_figure_and_says_so() {
    let mut system = System::new();
    let converter = part(
        "converter",
        "converter",
        json!({ "outputVoltage": fact(12.0, "V"), "inputNominalVoltage": fact(24.0, "V"), "maxPower": fact(120.0, "W") }),
        &[("in+", "positive", Some("input")), ("in-", "negative", Some("input")), ("out+", "positive", Some("output")), ("out-", "negative", Some("output"))],
    );
    system.place("bat", battery(24.0, 5.0)).place("c", converter).place("l", load(5.0));
    system.wire("in", 16.0, 0.5, ("bat", "pos"), ("c", "in+"));
    system.wire("in-back", 16.0, 0.5, ("c", "in-"), ("bat", "neg"));
    system.wire("out", 16.0, 0.5, ("c", "out+"), ("l", "pos"));
    system.wire("out-back", 16.0, 0.5, ("l", "neg"), ("c", "out-"));
    system.on(&["c", "l"]);
    let analysis = system.analyze();
    assert!(network_assumptions(&analysis).iter().any(|assumption| assumption == "converter: efficiency unknown, assumed 85 %"), "{:?}", network_assumptions(&analysis));
    close(amps(&analysis, "in"), 60.0 / 0.85 / 24.0, 0.05);
    assert!(analysis.flows.runs.iter().find(|reading| reading.run_id.as_str() == "in" && reading.name == "current").unwrap().is_estimate);
}

#[test]
fn where_a_fuse_opens_is_assumed_from_the_pack_and_said_only_once_it_carries_more_than_its_rating() {
    let without_family = |amps: f64| -> System {
        let mut system = simple(load(amps), 16.0, 1.0);
        system.project["parts"]["part-f"]["definition"]["behaviours"][0]["facts"].as_object_mut().unwrap().remove("family");
        system.on(&["l"]);
        return system;
    };
    let below = without_family(20.0).analyze();
    assert_eq!(state(&below, "f"), "closed");
    assert!(!network_assumptions(&below).iter().any(|assumption| assumption.contains("overload point")), "it makes no difference under its rating");

    // The same figure the sizing takes: 1.9 times 30 A, so 45 A overloads it and 60 A opens it
    let over = without_family(45.0).analyze();
    assert_eq!(state(&over, "f"), "overloaded");
    assert!(network_assumptions(&over).iter().any(|assumption| assumption.contains("assumed 1.90")), "{:?}", network_assumptions(&over));
    let blown = without_family(60.0).analyze();
    assert_eq!(state(&blown, "f"), "blown");
    assert!(network_assumptions(&blown).iter().any(|assumption| assumption.contains("assumed 1.90")), "what opened it rests on that as well");
}

fn charger_on_an_alternator(rated: f64, efficiency: Option<f64>) -> System {
    let mut system = System::new();
    let mut facts = json!({ "outputCurrent": fact(20.0, "A"), "outputNominalVoltage": fact(12.0, "V"), "inputNominalVoltage": fact(12.0, "V") });
    if let Some(efficiency) = efficiency {
        facts["efficiency"] = fact(efficiency, "%");
    }
    let alternator = part("alternator", "alternator", json!({ "ratedCurrent": fact(rated, "A"), "nominalVoltage": fact(12.0, "V") }), &[("pos", "positive", None), ("neg", "negative", None)]);
    let charger = part("charger", "converter", facts, &[("in+", "positive", Some("input")), ("in-", "negative", Some("input")), ("out+", "positive", Some("output")), ("out-", "negative", Some("output"))]);
    system.place("alt", alternator).place("c", charger);
    system.wire("in", 16.0, 0.5, ("alt", "pos"), ("c", "in+"));
    system.wire("in-back", 16.0, 0.5, ("c", "in-"), ("alt", "neg"));
    return system;
}

#[test]
fn an_alternators_margin_that_rests_on_an_unstated_efficiency_answers_not_verified() {
    let rule = "electrical-eu.elec-alt-01";
    let of_rule = |analysis: &Analysis| -> Vec<yadori_core::analysis::Finding> { return analysis.findings.iter().filter(|finding| finding.rule_id.as_str() == rule).cloned().collect() };

    // 20 A at no loss fits under 22 A, and at the pack's 85 % it doesn't
    let unstated = of_rule(&charger_on_an_alternator(22.0, None).analyze());
    assert_eq!(unstated.len(), 1, "{unstated:?}");
    assert_eq!(unstated[0].severity, Severity::NotVerified);

    // Plenty of margin holds either way, and a stated efficiency settles it
    assert!(of_rule(&charger_on_an_alternator(60.0, None).analyze()).is_empty());
    assert!(of_rule(&charger_on_an_alternator(22.0, Some(95.0)).analyze()).is_empty());

    // Past the rating at no loss holds either way, and says what it took
    let found = of_rule(&charger_on_an_alternator(15.0, None).analyze());
    assert_ne!(found[0].severity, Severity::NotVerified);
    assert!(found[0].working.assumptions.iter().any(|assumption| assumption.contains("no loss")), "{:?}", found[0].working);
}
