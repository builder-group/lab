//! The water network, and what happens to domains with no analysis module, on small systems

mod common;

use common::*;
use serde_json::{json, Value};
use yadori_core::analysis::Analysis;
use yadori_core::{analyze, Severity};

fn fact(value: f64, unit: &str) -> Value {
    return json!({ "value": value, "unit": unit, "source": null });
}

fn text(value: &str) -> Value {
    return json!({ "value": value, "unit": null, "source": null });
}

fn flag(value: bool) -> Value {
    return json!({ "value": value, "unit": null, "source": null });
}

fn part(id: &str, behaviour: &str, facts: Value, ports: Vec<Value>) -> Value {
    return json!({
        "id": id, "name": id, "brand": null, "model": null, "category": null, "unit": "piece", "body": null, "art": null,
        "image": null, "referenceImage": null, "ports": ports,
        "behaviours": [{ "type": behaviour, "facts": facts }], "material": null, "price": null
    });
}

fn water_port(id: &str, direction: &str) -> Value {
    return json!({ "id": id, "name": id, "kind": "water", "x": 0, "y": 0, "facts": { "flowDirection": text(direction), "medium": text("potable-cold") } });
}

fn pump(shut_off: f64, tolerance: Option<f64>) -> Value {
    let mut facts = json!({ "shutOffPressure": fact(shut_off, "bar"), "pumpType": text("pressure") });
    if let Some(tolerance) = tolerance {
        facts["shutOffTolerance"] = fact(tolerance, "bar");
    }
    return part("pump", "pump", facts, vec![water_port("in", "in"), water_port("out", "out")]);
}

fn boiler(limit: f64) -> Value {
    return part("boiler", "boiler", json!({ "maxPressure": fact(limit, "bar"), "maxTemperature": fact(70.0, "degC") }), vec![water_port("in", "in"), water_port("out", "out")]);
}

fn valve(valve_type: &str) -> Value {
    return part(valve_type, "valve", json!({ "valveType": text(valve_type) }), vec![water_port("in", "in"), water_port("out", "out")]);
}

fn hose(ratings: Value) -> Value {
    return json!({
        "id": "hose", "name": "Hose", "brand": null, "model": null, "category": null, "unit": "m", "body": null, "art": null,
        "image": null, "referenceImage": null, "ports": [], "behaviours": [],
        "material": { "kind": "hose", "rollLengths": [], "facts": { "innerDiameter": fact(10.0, "mm"), "outerDiameter": fact(15.0, "mm"), "ratings": { "value": ratings, "unit": null, "source": null } } },
        "price": null
    });
}

struct System {
    project: Value,
    count: u32,
}

impl System {
    fn new() -> Self {
        let mut project = project_json();
        project["parts"]["hose"] = listed(hose(json!([{ "pressureBar": 10, "temperatureC": 20 }, { "pressureBar": 3, "temperatureC": 70 }])));
        return Self { project, count: 0 };
    }

    fn place(&mut self, id: &str, definition: Value) -> &mut Self {
        let part_id = format!("part-{id}");
        self.project["parts"][&part_id] = listed(definition);
        self.project["placements"][id] = placed(&part_id);
        return self;
    }

    fn pipe(&mut self, a: (&str, &str), b: (&str, &str)) -> &mut Self {
        self.count += 1;
        self.project["runs"][format!("r{}", self.count)] = run(Some("hose"), Some(1.0), "confirmed", json!([{ "a": port(a.0, a.1), "b": port(b.0, b.1) }]));
        return self;
    }

    fn analyze(&self) -> Analysis {
        return analyze(&parse(&self.project), &[electrical_pack(), water_pack(), gas_diesel_pack()]);
    }
}

fn answer(analysis: &Analysis, rule: &str) -> Option<Severity> {
    return analysis.findings.iter().find(|finding| finding.rule_id.as_str() == format!("water-eu.{rule}")).map(|finding| finding.severity);
}

#[test]
fn a_pumps_shut_off_with_tolerance_above_the_boilers_limit_is_an_error() {
    let mut system = System::new();
    system.place("p", pump(1.4, Some(0.4))).place("b", boiler(1.2));
    system.pipe(("p", "out"), ("b", "in"));
    let analysis = system.analyze();
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "water-eu.wat-m-01").unwrap();
    assert_eq!(finding.severity, Severity::Error);
    assert_eq!(finding.instance_key, "water-eu.wat-m-01:b");
    assert_eq!(finding.guide_id.as_deref(), Some("worst-pressure"));
    assert!(finding.summary.contains("1.8 bar"), "{}", finding.summary);
}

#[test]
fn within_the_limit_gives_no_finding_and_tolerance_counts() {
    let mut below = System::new();
    below.place("p", pump(1.4, Some(0.4))).place("b", boiler(2.8));
    below.pipe(("p", "out"), ("b", "in"));
    assert_eq!(answer(&below.analyze(), "wat-m-01"), None);

    let mut over_with_tolerance = System::new();
    over_with_tolerance.place("p", pump(2.6, Some(0.4))).place("b", boiler(2.8));
    over_with_tolerance.pipe(("p", "out"), ("b", "in"));
    assert_eq!(answer(&over_with_tolerance.analyze(), "wat-m-01"), Some(Severity::Error));
}

#[test]
fn an_unknown_tolerance_answers_not_verified_when_the_shut_off_alone_passes() {
    let mut system = System::new();
    system.place("p", pump(2.0, None)).place("b", boiler(2.8));
    system.pipe(("p", "out"), ("b", "in"));
    assert_eq!(answer(&system.analyze(), "wat-m-01"), Some(Severity::NotVerified));
}

#[test]
fn a_sheet_that_disagrees_about_its_shut_off_stays_not_verified() {
    let mut pump_part = pump(3.8, Some(0.0));
    pump_part["behaviours"][0]["facts"]["isShutOffUnresolved"] = flag(true);
    let mut system = System::new();
    system.place("p", pump_part).place("b", boiler(4.5));
    system.pipe(("p", "out"), ("b", "in"));
    assert_eq!(answer(&system.analyze(), "wat-m-01"), Some(Severity::NotVerified));
}

#[test]
fn a_reducer_limits_what_comes_after_it() {
    let mut reducer = valve("reducer");
    reducer["behaviours"][0]["facts"]["outletPressure"] = fact(1.0, "bar");
    let mut system = System::new();
    system.place("p", pump(3.0, Some(0.5))).place("r", reducer).place("b", boiler(1.2));
    system.pipe(("p", "out"), ("r", "in")).pipe(("r", "out"), ("b", "in"));
    assert_eq!(answer(&system.analyze(), "wat-m-01"), None);
}

#[test]
fn a_hose_rating_falls_with_temperature_past_the_boiler() {
    let mut system = System::new();
    let tap = part("tap", "outlet", json!({}), vec![water_port("in", "in")]);
    system.place("p", pump(4.0, Some(0.0))).place("b", boiler(5.0)).place("t", tap);
    system.pipe(("p", "out"), ("b", "in")).pipe(("b", "out"), ("t", "in"));
    let analysis = system.analyze();
    // 4 bar on the cold side is within 10 bar at 20 degC. The hot side takes 3 bar at 70 degC.
    let hot = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "water-eu.wat-m-03" && finding.run_ids.iter().any(|run_id| run_id.as_str() == "r2")).unwrap();
    assert_eq!(hot.severity, Severity::Error);
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "water-eu.wat-m-03" && finding.severity != Severity::NotVerified && finding.run_ids.iter().any(|run_id| run_id.as_str() == "r1")));
}

fn boiler_with(flag_name: &str) -> Value {
    let mut definition = boiler(4.5);
    definition["behaviours"][0]["facts"][flag_name] = flag(true);
    return definition;
}

fn submersible() -> Value {
    let mut definition = pump(0.6, Some(0.0));
    definition["behaviours"][0]["facts"]["pumpType"] = text("submersible");
    return definition;
}

#[test]
fn the_same_valve_is_required_by_one_boiler_and_forbidden_by_another() {
    let mut needs = System::new();
    needs.place("p", submersible()).place("b", boiler_with("requiresCheckValveWithSubmersible"));
    needs.pipe(("p", "out"), ("b", "in"));
    assert_eq!(answer(&needs.analyze(), "wat-m-04"), Some(Severity::Error));

    let mut has = System::new();
    has.place("p", submersible()).place("v", valve("check")).place("b", boiler_with("requiresCheckValveWithSubmersible"));
    has.pipe(("p", "out"), ("v", "in")).pipe(("v", "out"), ("b", "in"));
    assert_eq!(answer(&has.analyze(), "wat-m-04"), None);

    let mut forbids = System::new();
    forbids.place("p", submersible()).place("v", valve("check")).place("b", boiler_with("forbidsCheckValveWithSubmersible"));
    forbids.pipe(("p", "out"), ("v", "in")).pipe(("v", "out"), ("b", "in"));
    assert_eq!(answer(&forbids.analyze(), "wat-m-05"), Some(Severity::Error));

    let mut clear = System::new();
    clear.place("p", submersible()).place("b", boiler_with("forbidsCheckValveWithSubmersible"));
    clear.pipe(("p", "out"), ("b", "in"));
    assert_eq!(answer(&clear.analyze(), "wat-m-05"), None);
}

#[test]
fn a_mains_inlet_needs_a_reducer_before_a_boiler() {
    let inlet = part("inlet", "mains-inlet", json!({ "supplyPressure": fact(4.0, "bar") }), vec![water_port("out", "out")]);
    let mut system = System::new();
    system.place("i", inlet.clone()).place("b", boiler(2.8));
    system.pipe(("i", "out"), ("b", "in"));
    assert_eq!(answer(&system.analyze(), "wat-m-02"), Some(Severity::Error));

    let mut reduced = System::new();
    let mut reducer = valve("reducer");
    reducer["behaviours"][0]["facts"]["outletPressure"] = fact(2.0, "bar");
    reduced.place("i", inlet).place("r", reducer).place("b", boiler(2.8));
    reduced.pipe(("i", "out"), ("r", "in")).pipe(("r", "out"), ("b", "in"));
    assert_eq!(answer(&reduced.analyze(), "wat-m-02"), None);
}

#[test]
fn drinking_water_joining_grey_water_without_a_safety_device_is_an_error() {
    let mut grey_tank = part("grey", "tank", json!({ "contents": text("grey"), "capacity": fact(40.0, "L") }), vec![json!({ "id": "in", "name": "in", "kind": "water", "x": 0, "y": 0, "facts": { "medium": text("grey") } })]);
    grey_tank["id"] = json!("grey");
    let fresh = || part("fresh", "tank", json!({ "contents": text("fresh"), "hasVent": flag(true) }), vec![water_port("pickup", "out")]);
    let mut system = System::new();
    system.place("t", fresh()).place("p", pump(1.0, Some(0.0))).place("g", grey_tank.clone());
    system.pipe(("t", "pickup"), ("p", "in")).pipe(("p", "out"), ("g", "in"));
    assert_eq!(answer(&system.analyze(), "wat-s-01"), Some(Severity::Error));

    // A pump made for drinking water with none reaching it carries what it's drawn for
    let mut no_drinking_water = System::new();
    no_drinking_water.place("p", pump(1.0, Some(0.0))).place("g", grey_tank.clone());
    no_drinking_water.pipe(("p", "out"), ("g", "in"));
    assert_eq!(answer(&no_drinking_water.analyze(), "wat-s-01"), None);

    let mut guarded = System::new();
    guarded.place("t", fresh()).place("p", pump(1.0, Some(0.0))).place("v", valve("check")).place("g", grey_tank);
    guarded.pipe(("t", "pickup"), ("p", "in")).pipe(("p", "out"), ("v", "in")).pipe(("v", "out"), ("g", "in"));
    assert_eq!(answer(&guarded.analyze(), "wat-s-01"), None);
}

#[test]
fn a_drain_needs_known_heights_and_a_fall() {
    let sink = |height: Option<f64>| {
        let mut facts = json!({ "flowDirection": text("out"), "medium": text("grey") });
        if let Some(height) = height {
            facts["heightAboveReference"] = fact(height, "mm");
        }
        return part("sink", "drain-outlet", json!({}), vec![json!({ "id": "out", "name": "out", "kind": "water", "x": 0, "y": 0, "facts": facts })]);
    };
    let tank = |height: f64| part("grey", "tank", json!({ "contents": text("grey") }), vec![json!({ "id": "in", "name": "in", "kind": "water", "x": 0, "y": 0, "facts": { "flowDirection": text("in"), "medium": text("grey"), "heightAboveReference": fact(height, "mm"), "purpose": text("inlet") } })]);

    let mut unknown = System::new();
    unknown.place("s", sink(None)).place("g", tank(100.0));
    unknown.pipe(("s", "out"), ("g", "in"));
    assert_eq!(answer(&unknown.analyze(), "wat-p-02"), Some(Severity::NotVerified));

    let mut rising = System::new();
    rising.place("s", sink(Some(50.0))).place("g", tank(100.0));
    rising.pipe(("s", "out"), ("g", "in"));
    assert_eq!(answer(&rising.analyze(), "wat-p-02"), Some(Severity::Warning));

    let mut falling = System::new();
    falling.place("s", sink(Some(500.0))).place("g", tank(100.0));
    falling.pipe(("s", "out"), ("g", "in"));
    assert_eq!(answer(&falling.analyze(), "wat-p-02"), None);
}

#[test]
fn a_tank_with_no_vent_data_answers_not_verified_and_a_full_tank_shows_its_mass() {
    let mut system = System::new();
    let tank = part("fresh", "tank", json!({ "capacity": fact(70.0, "L") }), vec![water_port("out", "out")]);
    system.place("t", tank);
    let analysis = system.analyze();
    assert_eq!(answer(&analysis, "wat-p-05"), Some(Severity::NotVerified));
    let mass = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "water-eu.wat-p-08").unwrap();
    assert_eq!(mass.severity, Severity::Info);
    assert!(mass.summary.contains("70 kg"), "{}", mass.summary);
}

#[test]
fn a_port_and_hose_of_different_sizes_do_not_fit_and_an_unknown_basis_is_not_verified() {
    let barb = |size: Option<f64>| {
        let mut facts = json!({ "flowDirection": text("out"), "family": text("barb"), "sizeBasis": text("outer-diameter") });
        if let Some(size) = size {
            facts["size"] = fact(size, "mm");
        }
        return part("barb", "fitting", json!({}), vec![json!({ "id": "out", "name": "out", "kind": "water", "x": 0, "y": 0, "facts": facts })]);
    };
    let mut wrong = System::new();
    wrong.place("a", barb(Some(12.0))).place("b", barb(Some(10.0)));
    wrong.pipe(("a", "out"), ("b", "out"));
    let analysis = wrong.analyze();
    assert_eq!(answer(&analysis, "wat-m-19"), Some(Severity::Error));

    let mut unknown = System::new();
    unknown.place("a", barb(None)).place("b", barb(Some(10.0)));
    unknown.pipe(("a", "out"), ("b", "out"));
    assert_eq!(answer(&unknown.analyze(), "wat-m-19"), Some(Severity::NotVerified));

    let mut right = System::new();
    right.place("a", barb(Some(10.0))).place("b", barb(Some(10.0)));
    right.pipe(("a", "out"), ("b", "out"));
    assert_eq!(answer(&right.analyze(), "wat-m-19"), None);
}

#[test]
fn gas_parts_answer_not_verified_with_one_notice() {
    let cooker = json!({
        "id": "cooker", "name": "Cooker", "brand": null, "model": null, "category": null, "unit": "piece", "body": null, "art": null,
        "image": null, "referenceImage": null, "ports": [{ "id": "in", "name": "in", "kind": "gas", "x": 0, "y": 0, "facts": {} }, { "id": "in2", "name": "in2", "kind": "gas", "x": 0, "y": 0, "facts": {} }],
        "behaviours": [], "material": null, "price": null
    });
    let mut system = System::new();
    system.place("c", cooker.clone()).place("d", cooker);
    system.project["joints"]["j"] = json!({ "a": port("c", "in"), "b": port("d", "in") });
    let analysis = system.analyze();
    let notices: Vec<_> = analysis.findings.iter().filter(|finding| finding.rule_id.as_str() == "gas-diesel.gas-notice").collect();
    assert_eq!(notices.len(), 1);
    assert_eq!(notices[0].severity, Severity::NotVerified);
    assert!(notices[0].summary.contains("Gas"), "{}", notices[0].summary);
    // The notice says it, so it isn't said again as a domain nothing analyses
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "core.domain-not-analysed"));
    assert!(analysis.not_covered.iter().any(|line| line.standard.contains("G 607")));
}

#[test]
fn water_and_battery_ports_do_not_join() {
    let mut system = System::new();
    let battery = json!({
        "id": "battery", "name": "Battery", "brand": null, "model": null, "category": null, "unit": "piece", "body": null, "art": null,
        "image": null, "referenceImage": null, "ports": [{ "id": "pos", "name": "pos", "kind": "dc-power", "x": 0, "y": 0, "facts": { "polarity": text("positive") } }],
        "behaviours": [], "material": null, "price": null
    });
    system.place("bat", battery).place("p", pump(1.0, Some(0.0)));
    system.project["joints"]["j"] = json!({ "a": port("bat", "pos"), "b": port("p", "in") });
    let analysis = system.analyze();
    assert!(analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "electrical-eu.port-kinds" && finding.severity == Severity::Error));
}

#[test]
fn every_shipped_pack_loads_and_every_rule_has_a_source_and_no_rule_says_safe() {
    let packs = [electrical_pack(), water_pack(), gas_diesel_pack()];
    assert!(yadori_core::validate_catalog(&packs).is_empty());
    for rule in packs.iter().flat_map(|pack| pack.rules.iter()) {
        assert!(!rule.source.title.is_empty(), "{}", rule.id);
        assert!(rule.source.reading.is_some(), "{} says how it was read", rule.id);
        let text = format!("{} {} {}", rule.wording.title, rule.wording.explanation, rule.wording.not_verified).to_lowercase();
        let says_safe = text.split(|character: char| !character.is_alphabetic()).any(|word| word == "safe" || word == "compliant");
        assert!(!says_safe, "{}: {text}", rule.id);
    }
}

#[test]
fn rule_ids_keep_their_pack_prefix_so_they_stay_stable() {
    for pack in [electrical_pack(), water_pack(), gas_diesel_pack()] {
        for rule in &pack.rules {
            assert!(rule.id.as_str().starts_with(&format!("{}.", pack.manifest.id)), "{}", rule.id);
        }
    }
}
