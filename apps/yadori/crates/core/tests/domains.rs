//! Port kinds and domains are pack data. These tests use a pack with a domain the code has never heard of, and prove
//! everything generic works for it without a code change.

mod common;

use common::*;
use serde_json::json;
use yadori_core::analysis::{modules, Danger};
use yadori_core::{analyze, Severity};

fn can_project() -> serde_json::Value {
    let pack = can_bus_pack();
    let mut project = project_json();
    project["parts"]["node"] = listed(pack_part(&pack, "can-bus-test/node"));
    project["parts"]["cable"] = listed(pack_part(&pack, "can-bus-test/cable"));
    project["placements"]["a"] = placed("node");
    project["placements"]["b"] = placed("node");
    project["placements"]["c"] = placed("node");
    project["runs"]["ab"] = run(Some("cable"), Some(6.0), "confirmed", json!([{ "a": port("a", "bus-out"), "b": port("b", "bus-in") }]));
    project["runs"]["bc"] = run(Some("cable"), Some(6.0), "confirmed", json!([{ "a": port("b", "bus-out"), "b": port("c", "bus-in") }]));
    return project;
}

#[test]
fn the_invented_domain_loads_through_ordinary_validation() {
    let pack = can_bus_pack();
    assert_eq!(pack.domains[0].id.as_str(), "can-bus");
    assert!(modules::module("can-bus").is_none());
}

#[test]
fn its_ports_connect_and_rolls_and_budget_work() {
    let analysis = analyze(&parse(&can_project()), &[can_bus_pack()]);

    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "can-bus-test.compatibility"));
    assert_eq!(analysis.materials.roll_plans[0].rolls.len(), 2);

    let node = analysis.materials.lines.iter().find(|line| line.part_id.as_str() == "node").unwrap();
    assert_eq!(node.quantity, 3.0);
    let cable = analysis.materials.lines.iter().find(|line| line.part_id.as_str() == "cable").unwrap();
    // Sold by the metre on 10 m rolls: two whole rolls
    assert_eq!(cable.quantity, 20.0);

    assert_eq!(analysis.budget.totals[0].known, 3.0 * 45.5 + 20.0 * 1.25);
    assert!(analysis.budget.is_complete);
}

#[test]
fn compatibility_comes_from_the_pack_data() {
    let mut project = can_project();
    project["joints"]["wrong"] = json!({ "a": port("a", "debug"), "b": port("b", "debug") });
    let analysis = analyze(&parse(&project), &[can_bus_pack()]);
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "can-bus-test.compatibility").unwrap();
    assert_eq!(finding.severity, Severity::Warning);
    assert_eq!(finding.summary, "Debug doesn't fit Debug.");
}

/// How dangerous a problem is comes from the rule, in any domain. A rule that doesn't say sits between damage and wear.
#[test]
fn its_rules_rank_by_what_the_pack_says() {
    let mut project = can_project();
    project["joints"]["wrong"] = json!({ "a": port("a", "debug"), "b": port("b", "debug") });
    let unstated = analyze(&parse(&project), &[can_bus_pack()]);
    let finding = unstated.findings.iter().find(|finding| finding.rule_id.as_str() == "can-bus-test.compatibility").unwrap();
    assert_eq!(finding.danger, Danger::Failure);

    let mut pack = can_bus_pack();
    pack.rules[0].danger = Some(Danger::Harm);
    let stated = analyze(&parse(&project), &[pack]);
    assert_eq!(stated.findings[0].rule_id.as_str(), "can-bus-test.compatibility");
    assert_eq!(stated.findings[0].danger, Danger::Harm);
    assert_eq!(stated.rows[0].instance_keys[0], stated.findings[0].instance_key);
}

#[test]
fn its_checks_answer_not_verified_and_never_a_pass() {
    let analysis = analyze(&parse(&can_project()), &[can_bus_pack()]);
    let domain = analysis.findings.iter().find(|finding| finding.instance_key == "core.domain-not-analysed:can-bus").unwrap();
    assert_eq!(domain.severity, Severity::NotVerified);
    assert_eq!(domain.title, "CAN bus is not analysed");
    let behaviour = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "core.behaviour-not-analysed").unwrap();
    assert_eq!(behaviour.severity, Severity::NotVerified);
}

#[test]
fn a_domain_naming_an_analysis_module_the_core_lacks_answers_not_verified() {
    let mut pack = can_bus_pack();
    pack.domains[0].analysis = Some("quantum".to_string());
    let analysis = analyze(&parse(&can_project()), &[pack]);
    assert!(analysis.findings.iter().any(|finding| finding.instance_key == "core.domain-not-analysed:can-bus"));
}

#[test]
fn ports_hold_open_facts_such_as_size_basis_and_rating_pairs() {
    let pack = can_bus_pack();
    let mut project = project_json();
    let mut definition = pack_part(&pack, "can-bus-test/node");
    definition["ports"][0]["facts"] = json!({
        "sizeBasis": { "value": "inner-diameter", "unit": null, "source": null },
        "bore": { "value": 10, "unit": "mm", "source": null },
        "heightAboveReference": { "value": 350, "unit": "mm", "source": null },
        "ratings": { "value": [{ "pressureBar": 10, "temperatureC": 20 }, { "pressureBar": 3, "temperatureC": 60 }], "unit": null, "source": null },
        "unconfirmed": null
    });
    project["parts"]["node"] = listed(definition);
    let parsed = parse(&project);
    let saved = serde_json::to_string(&parsed).unwrap();
    assert_eq!(yadori_core::parse_project(&saved).unwrap(), parsed);
    assert!(saved.contains("pressureBar"));
}
