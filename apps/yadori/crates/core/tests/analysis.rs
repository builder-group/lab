mod common;

use common::*;
use serde_json::json;
use yadori_core::analysis::budget::BudgetGapReason;
use yadori_core::analysis::materials::UnplannedReason;
use yadori_core::fact::Actor;
use yadori_core::ids::PartId;
use yadori_core::part::{PartDefinition, PartLookState};
use yadori_core::units::Metres;
use yadori_core::{analyze, Severity};

fn cable_project(lengths: &[(Option<f64>, &str)]) -> serde_json::Value {
    let pack = sample_pack();
    let mut project = project_json();
    project["parts"]["cable"] = listed(pack_part(&pack, "core-sample/cable"));
    for (index, (metres, status)) in lengths.iter().enumerate() {
        project["runs"][format!("r{index}")] = run(Some("cable"), *metres, status, json!([]));
    }
    return project;
}

#[test]
fn three_six_metre_runs_on_ten_metre_rolls_take_three_rolls() {
    let project = parse(&cable_project(&[(Some(6.0), "confirmed"), (Some(6.0), "confirmed"), (Some(6.0), "confirmed")]));
    let analysis = analyze(&project, &[sample_pack()]);

    let plan = &analysis.materials.roll_plans[0];
    assert_eq!(plan.rolls.len(), 3);
    assert!(!plan.is_estimate);
    let line = analysis.materials.lines.iter().find(|line| line.part_id.as_str() == "cable").unwrap();
    assert_eq!(line.rolls, 3);
    assert_eq!(line.quantity, 3.0);
    assert!(line.is_quantity_complete);
    // The sample cable costs 30 per roll, sold by the piece
    assert_eq!(analysis.budget.totals[0].known, 90.0);
    assert!(analysis.budget.is_complete);
}

#[test]
fn extra_metres_count_towards_what_a_run_takes_from_a_roll() {
    let mut project = cable_project(&[(Some(6.0), "confirmed"), (Some(3.0), "confirmed")]);
    project["runs"]["r1"]["extraMetres"] = json!(1);
    let analysis = analyze(&parse(&project), &[sample_pack()]);
    assert_eq!(analysis.materials.roll_plans[0].rolls.len(), 1);
    assert_eq!(analysis.materials.roll_plans[0].rolls[0].used, Metres(10.0));
}

#[test]
fn a_run_longer_than_any_roll_is_an_error_once_confirmed() {
    let analysis = analyze(&parse(&cable_project(&[(Some(12.0), "confirmed")])), &[sample_pack()]);
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "core.run-longer-than-roll").unwrap();
    assert_eq!(finding.severity, Severity::Error);
    assert_eq!(analysis.materials.roll_plans[0].unplanned[0].reason, UnplannedReason::LongerThanAnyRoll);
    assert!(!analysis.materials.lines[0].is_quantity_complete);
    assert!(!analysis.budget.is_complete);
}

#[test]
fn a_drawn_length_answers_not_verified_but_still_estimates_materials() {
    let analysis = analyze(&parse(&cable_project(&[(Some(12.0), "drawn"), (Some(4.0), "drawn")])), &[sample_pack()]);
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "core.run-longer-than-roll").unwrap();
    assert_eq!(finding.severity, Severity::NotVerified);
    let plan = &analysis.materials.roll_plans[0];
    assert_eq!(plan.rolls.len(), 1);
    assert!(plan.is_estimate);
    assert!(analysis.materials.lines[0].is_estimate);
}

#[test]
fn an_unknown_length_is_not_a_zero() {
    let analysis = analyze(&parse(&cable_project(&[(None, "drawn"), (Some(4.0), "confirmed")])), &[sample_pack()]);
    assert!(analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "core.run-length-unknown" && finding.severity == Severity::NotVerified));
    let plan = &analysis.materials.roll_plans[0];
    assert_eq!(plan.unplanned[0].reason, UnplannedReason::UnknownLength);
    assert!(!analysis.materials.lines[0].is_quantity_complete);
    assert!(analysis.budget.gaps.iter().any(|gap| gap.reason == BudgetGapReason::UnknownQuantity));
    assert!(!analysis.budget.is_complete);
}

#[test]
fn undecided_runs_stay_out_of_the_roll_plan_and_leave_the_budget_incomplete() {
    let mut project = project_json();
    project["runs"]["r"] = run(None, Some(5.0), "confirmed", json!([]));
    let analysis = analyze(&parse(&project), &[]);
    assert!(analysis.materials.roll_plans.is_empty());
    assert_eq!(analysis.materials.undecided.metres, Metres(5.0));
    assert!(analysis.materials.undecided.is_complete);
    assert_eq!(analysis.budget.gaps[0].reason, BudgetGapReason::UndecidedMaterial);
}

#[test]
fn quantity_counts_placements_across_all_canvases() {
    let pack = sample_pack();
    let mut project = project_json();
    project["canvases"].as_array_mut().unwrap().push(json!({ "id": "c2", "name": "Second", "kind": "connections" }));
    project["parts"]["battery"] = listed(pack_part(&pack, "core-sample/battery"));
    project["placements"]["one"] = placed("battery");
    project["placements"]["two"] = placed("battery");
    project["placements"]["two"]["canvasId"] = json!("c2");
    let analysis = analyze(&parse(&project), &[pack]);
    let line = &analysis.materials.lines[0];
    assert_eq!(line.placed, 2);
    assert_eq!(line.quantity, 2.0);
    assert_eq!(analysis.budget.totals[0].known, 500.0);
}

#[test]
fn a_part_with_no_placement_appears_only_in_the_parts_list() {
    let mut project = project_json();
    project["parts"]["insulation"] = listed(json!({
        "id": "insulation", "name": "Insulation", "brand": null, "model": null, "category": null, "unit": "m2", "body": null, "art": null, "material": null,
        "price": { "amount": 12.5, "currency": "EUR", "date": null, "link": null }
    }));
    project["parts"]["insulation"]["extraQuantity"] = json!(4);
    let analysis = analyze(&parse(&project), &[]);
    assert_eq!(analysis.materials.lines[0].quantity, 4.0);
    assert_eq!(analysis.budget.totals[0].known, 50.0);
    assert!(analysis.budget.is_complete);
}

#[test]
fn budget_uses_what_was_paid_and_says_when_it_is_incomplete() {
    let pack = sample_pack();
    let mut project = project_json();
    project["parts"]["battery"] = listed(pack_part(&pack, "core-sample/battery"));
    project["placements"]["one"] = placed("battery");
    project["parts"]["battery"]["purchase"] = json!({ "status": "bought", "pricePaid": { "amount": 199.99, "currency": "EUR" } });
    let mut unpriced = pack_part(&pack, "core-sample/cable");
    unpriced["price"] = json!(null);
    project["parts"]["cable"] = listed(unpriced);
    project["runs"]["r"] = run(Some("cable"), Some(2.0), "confirmed", json!([]));

    let analysis = analyze(&parse(&project), &[pack]);

    assert_eq!(analysis.budget.totals[0].known, 199.99);
    assert_eq!(analysis.budget.totals[0].bought, 199.99);
    assert!(!analysis.budget.is_complete);
    assert_eq!(analysis.budget.gaps[0].reason, BudgetGapReason::MissingPrice);
}

#[test]
fn marked_bought_without_a_price_leaves_the_total_incomplete() {
    let pack = sample_pack();
    let mut project = project_json();
    project["parts"]["battery"] = listed(pack_part(&pack, "core-sample/battery"));
    project["placements"]["one"] = placed("battery");
    project["parts"]["battery"]["purchase"] = json!({ "status": "bought", "pricePaid": null });
    let analysis = analyze(&parse(&project), &[pack]);
    assert!(analysis.budget.gaps.iter().any(|gap| gap.reason == BudgetGapReason::BoughtWithoutPrice));
    assert_eq!(analysis.budget.totals[0].bought, 0.0);
}

#[test]
fn currencies_are_totalled_apart() {
    let pack = sample_pack();
    let mut project = project_json();
    project["parts"]["battery"] = listed(pack_part(&pack, "core-sample/battery"));
    project["placements"]["one"] = placed("battery");
    project["parts"]["battery"]["definition"]["price"]["currency"] = json!("GBP");
    project["parts"]["cable"] = listed(pack_part(&pack, "core-sample/cable"));
    project["runs"]["r"] = run(Some("cable"), Some(2.0), "confirmed", json!([]));
    let analysis = analyze(&parse(&project), &[pack]);
    let currencies: Vec<&str> = analysis.budget.totals.iter().map(|total| total.currency.as_str()).collect();
    assert_eq!(currencies, ["EUR", "GBP"]);
}

fn two_batteries(a_port: &str, b_port: &str) -> serde_json::Value {
    let pack = sample_pack();
    let mut project = project_json();
    project["parts"]["battery"] = listed(pack_part(&pack, "core-sample/battery"));
    project["placements"]["a"] = placed("battery");
    project["placements"]["b"] = placed("battery");
    project["joints"]["j"] = json!({ "a": port("a", a_port), "b": port("b", b_port) });
    return project;
}

/// A battery joined to a port of another domain, which can't physically fit
fn battery_on_can_bus() -> serde_json::Value {
    let mut project = project_json();
    project["parts"]["battery"] = listed(pack_part(&sample_pack(), "core-sample/battery"));
    project["parts"]["node"] = listed(pack_part(&can_bus_pack(), "can-bus-test/node"));
    project["placements"]["a"] = placed("battery");
    project["placements"]["b"] = placed("node");
    project["joints"]["j"] = json!({ "a": port("a", "positive"), "b": port("b", "bus-in") });
    return project;
}

fn both_packs() -> Vec<yadori_core::Pack> {
    return vec![sample_pack(), can_bus_pack()];
}

#[test]
fn compatible_ports_give_no_finding() {
    let analysis = analyze(&parse(&two_batteries("positive", "positive")), &[sample_pack()]);
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "core-sample.port-kinds"));
}

#[test]
fn positive_to_negative_is_physically_joinable_because_series_batteries_connect_that_way() {
    let analysis = analyze(&parse(&two_batteries("positive", "negative")), &[sample_pack()]);
    assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "core-sample.port-kinds"));
}

#[test]
fn incompatible_ports_give_the_rule_finding_with_its_working_and_source() {
    let analysis = analyze(&parse(&battery_on_can_bus()), &both_packs());
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "core-sample.port-kinds").unwrap();
    assert_eq!(finding.severity, Severity::Error);
    assert_eq!(finding.summary, "Positive and Bus in have port kinds that don't fit each other.");
    assert_eq!(finding.instance_key, "core-sample.port-kinds:a.positive~b.bus-in");
    assert_eq!(finding.working.inputs.len(), 2);
    assert!(finding.source.is_some());
}

#[test]
fn instance_key_does_not_depend_on_which_way_it_was_drawn() {
    let mut project = battery_on_can_bus();
    project["joints"]["j"] = json!({ "a": port("b", "bus-in"), "b": port("a", "positive") });
    let analysis = analyze(&parse(&project), &both_packs());
    assert!(analysis.findings.iter().any(|finding| finding.instance_key == "core-sample.port-kinds:a.positive~b.bus-in"));
}

#[test]
fn the_same_two_ports_joined_twice_are_one_finding() {
    let mut project = battery_on_can_bus();
    project["joints"]["again"] = json!({ "a": port("a", "positive"), "b": port("b", "bus-in") });
    let analysis = analyze(&parse(&project), &both_packs());
    assert_eq!(analysis.findings.iter().filter(|finding| finding.rule_id.as_str() == "core-sample.port-kinds").count(), 1);
}

#[test]
fn a_port_kind_not_in_any_pack_answers_not_verified() {
    let mut pack = sample_pack();
    pack.port_kinds.retain(|kind| kind.id.as_str() != "dc-negative");
    let analysis = analyze(&parse(&two_batteries("positive", "negative")), &[pack]);
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "core-sample.port-kinds").unwrap();
    assert_eq!(finding.severity, Severity::NotVerified);
}

#[test]
fn connections_with_no_compatibility_rule_loaded_answer_not_verified() {
    let analysis = analyze(&parse(&two_batteries("positive", "negative")), &[]);
    assert!(analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "core.check-not-loaded" && finding.severity == Severity::NotVerified));
}

/// A dismissal as the app records it: against what the check reads now
fn dismissed(project: &serde_json::Value, key: &str, by: &str, reason: Option<&str>) -> serde_json::Value {
    let mut project = project.clone();
    project["dismissed"][key] = json!({ "by": by, "reason": reason });
    return serde_json::to_value(yadori_core::analysis::dismissal::record(&parse(&project), &both_packs(), &[key.to_string()])).unwrap();
}

#[test]
fn a_dismissed_finding_stays_visible_as_dismissed() {
    let project = dismissed(&battery_on_can_bus(), "core-sample.port-kinds:a.positive~b.bus-in", "person", None);
    let analysis = analyze(&parse(&project), &both_packs());
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "core-sample.port-kinds").unwrap();
    assert!(finding.is_dismissed);
}

#[test]
fn an_agents_dismissal_of_an_error_leaves_it_open_as_a_proposal_until_the_person_accepts_it() {
    let key = "core-sample.port-kinds:a.positive~b.bus-in";
    let mut project = dismissed(&battery_on_can_bus(), key, "agent", Some("It's only a test bench"));
    let analysis = analyze(&parse(&project), &both_packs());
    let finding = analysis.findings.iter().find(|finding| finding.instance_key == key).unwrap();
    assert_eq!(finding.severity, Severity::Error);
    assert!(!finding.is_dismissed);
    assert_eq!(finding.dismissal.as_ref().and_then(|dismissal| dismissal.reason.as_deref()), Some("It's only a test bench"));

    project["dismissed"][key]["by"] = json!("person");
    let accepted = analyze(&parse(&project), &both_packs());
    let finding = accepted.findings.iter().find(|finding| finding.instance_key == key).unwrap();
    assert!(finding.is_dismissed);
    assert_eq!(finding.dismissal.as_ref().map(|dismissal| dismissal.by), Some(Actor::Person));
}

#[test]
fn an_agents_dismissal_of_what_is_not_an_error_closes_it_and_stays_marked_as_the_agents() {
    let project = battery_on_can_bus();
    let open = analyze(&parse(&project), &both_packs());
    let finding = open.findings.iter().find(|finding| finding.severity != Severity::Error).unwrap();
    let key = finding.instance_key.clone();

    let closed = analyze(&parse(&dismissed(&project, &key, "agent", Some("The person will measure it later"))), &both_packs());
    let finding = closed.findings.iter().find(|finding| finding.instance_key == key).unwrap();
    assert!(finding.is_dismissed);
    assert_eq!(finding.dismissal.as_ref().map(|dismissal| dismissal.by), Some(Actor::Agent));
}

#[test]
fn who_stated_a_value_survives_the_file_and_what_an_agent_stated_is_listed() {
    let mut project = cable_project(&[(Some(4.0), "confirmed"), (Some(5.0), "confirmed")]);
    project["runs"]["r0"]["length"]["by"] = json!("agent");
    project["runs"]["r1"]["length"]["by"] = json!("person");
    project["runs"]["r1"]["conditions"] = json!({ "ambient": { "value": 40, "unit": "degC", "source": null, "by": "agent" }, "connections": { "value": 2, "unit": null, "source": null, "by": "person" } });
    project["conditions"] = json!({ "installation": { "value": "free-air", "unit": null, "source": null, "by": "agent" } });
    project["parts"]["cable"]["definition"]["behaviours"] = json!([{ "type": "load", "facts": { "ratedCurrent": { "value": 3, "unit": "A", "source": null, "by": "agent" }, "ratedPower": { "value": 30, "unit": "W", "source": null } } }]);

    let parsed = parse(&project);
    let saved = serde_json::to_value(&parsed).unwrap();
    assert_eq!(saved["runs"]["r0"]["length"]["by"], json!("agent"));
    assert_eq!(saved["runs"]["r1"]["conditions"]["connections"]["by"], json!("person"));
    assert_eq!(saved["conditions"]["installation"]["by"], json!("agent"));
    // A fact that came with its part says nothing about who, so a pinned part reads as its pack wrote it
    assert_eq!(saved["parts"]["cable"]["definition"]["behaviours"][0]["facts"]["ratedPower"].get("by"), None);

    let analysis = analyze(&parsed, &both_packs());
    let mut said: Vec<(Option<String>, Option<String>, String)> = analysis.stated_by_agent.iter().map(|stated| (stated.part_id.as_ref().map(ToString::to_string), stated.run_id.as_ref().map(ToString::to_string), stated.name.clone())).collect();
    said.sort();
    assert_eq!(
        said,
        [
            (None, None, "installation".to_string()),
            (None, Some("r0".to_string()), "length".to_string()),
            (None, Some("r1".to_string()), "ambient".to_string()),
            (Some("cable".to_string()), None, "ratedCurrent".to_string()),
        ]
    );
}

#[test]
fn a_file_with_dismissals_as_a_bare_list_is_not_a_project() {
    let mut project = project_json();
    project["dismissed"] = json!(["some-key"]);
    assert!(serde_json::from_value::<yadori_core::Project>(project).is_err());
}

#[test]
fn a_pack_with_no_sizing_tables_says_its_domains_are_not_verified() {
    let analysis = analyze(&parse(&two_batteries("positive", "positive")), &[sample_pack()]);
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "electrical.not-analysed").unwrap();
    assert_eq!(finding.severity, Severity::NotVerified);
}

#[test]
fn an_unknown_behaviour_survives_and_is_reported_as_not_verified() {
    let pack = sample_pack();
    let mut project = project_json();
    let mut definition = pack_part(&pack, "core-sample/battery");
    definition["behaviours"] = json!([{ "type": "flux-capacitor", "facts": { "gigawatts": { "value": 1.21, "unit": "GW", "source": null } } }]);
    project["parts"]["odd"] = listed(definition);
    project["placements"]["a"] = placed("odd");
    let parsed = parse(&project);

    let analysis = analyze(&parsed, &[pack]);
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "core.behaviour-not-analysed").unwrap();
    assert_eq!(finding.severity, Severity::NotVerified);
    assert_eq!(finding.placement_ids[0].as_str(), "a");

    let saved = serde_json::to_string(&parsed).unwrap();
    assert!(saved.contains("flux-capacitor") && saved.contains("gigawatts"));
}

fn definition_with(art: bool, size: bool, image: bool) -> serde_json::Value {
    let mut definition = pack_part(&sample_pack(), "core-sample/battery");
    definition["art"] = if art { json!("art/battery.svg") } else { json!(null) };
    definition["image"] = if image { json!("https://example.com/a.jpg") } else { json!(null) };
    if !size {
        definition["body"]["height"] = json!(null);
    }
    return definition;
}

#[test]
fn a_part_has_one_look_derived_from_what_is_known() {
    let cases = [
        (definition_with(true, true, false), PartLookState::DrawingAndSize, true),
        (definition_with(true, true, true), PartLookState::DrawingAndSize, true),
        (definition_with(false, true, false), PartLookState::SizeNoDrawing, true),
        (definition_with(false, true, true), PartLookState::SizeNoDrawing, true),
        (definition_with(true, false, false), PartLookState::DrawingNoSize, false),
        (definition_with(false, false, true), PartLookState::ImageNoSize, false),
        (definition_with(false, false, false), PartLookState::Neither, false),
    ];
    for (definition, state, is_true_scale) in cases {
        let definition: PartDefinition = serde_json::from_value(definition).unwrap();
        assert_eq!(definition.look().state, state);
        assert_eq!(definition.look().is_true_scale, is_true_scale);
    }
}

#[test]
fn a_missing_body_is_not_true_scale_and_a_missing_depth_is() {
    let mut no_body = definition_with(false, true, false);
    no_body["body"] = json!(null);
    let no_body: PartDefinition = serde_json::from_value(no_body).unwrap();
    assert_eq!(no_body.look().state, PartLookState::Neither);
    // The sample battery's depth is unknown
    let no_depth: PartDefinition = serde_json::from_value(definition_with(true, true, false)).unwrap();
    assert!(no_depth.look().is_true_scale);
}

fn run_between_batteries(definition: serde_json::Value, status: &str) -> serde_json::Value {
    let mut project = project_json();
    project["parts"]["box"] = listed(definition);
    project["parts"]["known"] = listed(definition_with(true, true, false));
    project["parts"]["cable"] = listed(pack_part(&sample_pack(), "core-sample/cable"));
    project["placements"]["a"] = placed("box");
    project["placements"]["b"] = placed("known");
    project["runs"]["r"] = run(Some("cable"), Some(2.0), status, json!([{ "a": port("a", "positive"), "b": port("b", "positive") }]));
    return project;
}

#[test]
fn a_drawn_length_touching_a_dashed_box_is_not_verified() {
    let analysis = analyze(&parse(&run_between_batteries(definition_with(false, false, false), "drawn")), &[sample_pack()]);
    let finding = analysis.findings.iter().find(|finding| finding.rule_id.as_str() == "core.measurement-not-true-scale").unwrap();
    assert_eq!(finding.severity, Severity::NotVerified);
    assert_eq!(finding.placement_ids[0].as_str(), "a");
    assert_eq!(finding.run_ids[0].as_str(), "r");
    // It still estimates materials
    assert_eq!(analysis.materials.roll_plans[0].rolls.len(), 1);
}

#[test]
fn a_confirmed_length_or_a_true_scale_part_raises_no_measurement_finding() {
    let confirmed = analyze(&parse(&run_between_batteries(definition_with(false, false, false), "confirmed")), &[sample_pack()]);
    let true_scale = analyze(&parse(&run_between_batteries(definition_with(false, true, false), "drawn")), &[sample_pack()]);
    for analysis in [confirmed, true_scale] {
        assert!(!analysis.findings.iter().any(|finding| finding.rule_id.as_str() == "core.measurement-not-true-scale"));
    }
}

#[test]
fn the_analysis_gives_each_part_its_look() {
    let analysis = analyze(&parse(&run_between_batteries(definition_with(false, false, true), "drawn")), &[sample_pack()]);
    assert_eq!(analysis.looks[&PartId::new("box")].state, PartLookState::ImageNoSize);
    assert!(!analysis.looks[&PartId::new("box")].is_true_scale);
    assert!(analysis.looks[&PartId::new("known")].is_true_scale);
}

#[test]
fn analysis_of_the_sample_project_is_deterministic() {
    let text = std::fs::read_to_string(app_root().join("crates/core/tests/fixtures/sample-van.yadori")).unwrap();
    let project = yadori_core::parse_project(&text).unwrap();
    let first = analyze(&project, &[sample_pack()]);
    let second = analyze(&project, &[sample_pack()]);
    assert_eq!(first, second);
    // The sample has no sizing tables, so its electrical checks answer "not verified"
    assert!(first.findings.iter().any(|finding| finding.severity == Severity::NotVerified));
    assert_eq!(first.materials.roll_plans[0].rolls.len(), 3);
}
