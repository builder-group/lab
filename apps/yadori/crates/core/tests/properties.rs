//! What has to hold for every system, not for one case. Each test changes something that must not change the answer, or
//! runs a rule over the whole catalog, on the systems of the two accuracy suites and on systems built here. A case passes
//! because its author thought of it. These hold for systems nobody wrote down.
//!
//! `YADORI_PROPERTY_FULL=1` removes every fact of every part in every system, which takes minutes. Without it each fact of
//! each part is removed once.

#[path = "accuracy/build.rs"]
#[allow(dead_code)]
mod build;
#[path = "accuracy/model.rs"]
#[allow(dead_code)]
mod model;
#[path = "accuracy-catalog/systems.rs"]
#[allow(dead_code)]
mod systems;

use model::{Case, Library};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;
use systems::{load_catalog, load_pack, project_json, Catalog, PACKS};
use yadori_core::{analyze, Pack};

struct Setup {
    packs: Vec<Pack>,
    catalog: Catalog,
    /// `(id, group, project)` from both suites
    systems: Vec<(String, String, Value)>,
}

fn setup() -> Setup {
    let packs: Vec<Pack> = PACKS.iter().map(|name| load_pack(name)).collect();
    let catalog = load_catalog(&packs);
    let mut systems_list = Vec::new();
    let retired = systems::no_longer_load();
    for case in systems::load_cases().into_iter().filter(|case| !retired.contains_key(&case.id)) {
        let project = project_json(&case, &catalog).unwrap_or_else(|problem| panic!("{}: {problem}", case.id));
        systems_list.push((format!("catalog/{}", case.id), case.group.clone(), project));
    }
    let suite = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/accuracy");
    let library: Library = serde_json::from_str(&fs::read_to_string(suite.join("library.json")).unwrap()).unwrap();
    let mut paths: Vec<_> = fs::read_dir(suite.join("cases")).unwrap().map(|entry| entry.unwrap().path()).filter(|path| path.extension().is_some_and(|e| e == "json")).collect();
    paths.sort();
    for path in paths {
        let mut group: Vec<Case> = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        for case in &mut group {
            build::normalize(case);
            if case.system.extra_pack.is_some() {
                continue;
            }
            let project = build::project_json(case, &library).unwrap_or_else(|problem| panic!("{}: {problem}", case.id));
            systems_list.push((format!("accuracy/{}", case.id), case.group.clone(), project));
        }
    }
    return Setup { packs, catalog, systems: systems_list };
}

/// One answer, with what makes it the same answer across an edit that changes no meaning
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct Answer {
    rule: String,
    severity: String,
    placements: Vec<String>,
    runs: Vec<String>,
}

fn answers(project: &Value, packs: &[Pack]) -> Result<Vec<Answer>, String> {
    let parsed = yadori_core::parse_project(&project.to_string()).map_err(|issues| format!("{issues:?}"))?;
    let analysis = serde_json::to_value(analyze(&parsed, packs)).unwrap();
    let strings = |value: &Value| -> Vec<String> {
        let mut list: Vec<String> = value.as_array().into_iter().flatten().filter_map(|item| item.as_str().map(str::to_string)).collect();
        list.sort();
        list.dedup();
        return list;
    };
    let mut list: Vec<Answer> = analysis["findings"]
        .as_array()
        .unwrap()
        .iter()
        .map(|finding| Answer {
            rule: finding["ruleId"].as_str().unwrap().to_string(),
            severity: finding["severity"].as_str().unwrap().to_string(),
            placements: strings(&finding["placementIds"]),
            runs: strings(&finding["runIds"]),
        })
        .collect();
    list.sort();
    list.dedup();
    return Ok(list);
}

fn is_problem(answer: &Answer) -> bool {
    return answer.severity == "error" || answer.severity == "warning";
}

/// A change of answers as lines to read, or nothing
fn difference(before: &[Answer], after: &[Answer]) -> Vec<String> {
    let before_set: BTreeSet<&Answer> = before.iter().collect();
    let after_set: BTreeSet<&Answer> = after.iter().collect();
    let mut lines = Vec::new();
    for answer in before_set.difference(&after_set) {
        lines.push(format!("  - {answer:?}"));
    }
    for answer in after_set.difference(&before_set) {
        lines.push(format!("  + {answer:?}"));
    }
    return lines;
}

fn each_part(project: &mut Value, mut change: impl FnMut(&mut Value)) {
    for (_, part) in project["parts"].as_object_mut().unwrap() {
        change(&mut part["definition"]);
    }
}

/// A part lists its ports in whatever order its author typed them, and nothing may rest on that order
#[test]
fn the_order_a_part_lists_its_ports_changes_nothing() {
    let setup = setup();
    let mut problems = Vec::new();
    for (id, _, project) in &setup.systems {
        let before = answers(project, &setup.packs).unwrap();
        let mut reversed = project.clone();
        each_part(&mut reversed, |definition| {
            if let Some(ports) = definition["ports"].as_array_mut() {
                ports.reverse();
            }
            if let Some(behaviours) = definition["behaviours"].as_array_mut() {
                behaviours.reverse();
            }
        });
        let after = answers(&reversed, &setup.packs).unwrap();
        let lines = difference(&before, &after);
        if !lines.is_empty() {
            problems.push(format!("{id}:\n{}", lines.join("\n")));
        }
    }
    assert!(problems.is_empty(), "{} systems change with the order of ports:\n{}", problems.len(), problems.join("\n"));
}

fn rename_port(reference: &mut Value, rename: &BTreeMap<String, String>) {
    if let Some(new_id) = reference["placementId"].as_str().and_then(|id| rename.get(id)) {
        reference["placementId"] = json!(new_id);
    }
}

/// IDs are what maps sort by, so renaming placements in reverse order visits everything the other way round
#[test]
fn the_ids_of_placements_change_nothing() {
    let setup = setup();
    let mut problems = Vec::new();
    for (id, _, project) in &setup.systems {
        let before = answers(project, &setup.packs).unwrap();
        let ids: Vec<String> = project["placements"].as_object().unwrap().keys().cloned().collect();
        let rename: BTreeMap<String, String> = ids.iter().enumerate().map(|(index, old)| (old.clone(), format!("p{:03}", ids.len() - index))).collect();
        let back: BTreeMap<&str, &str> = rename.iter().map(|(old, new)| (new.as_str(), old.as_str())).collect();

        let mut renamed = project.clone();
        let placements: serde_json::Map<String, Value> = project["placements"].as_object().unwrap().iter().map(|(old, placement)| (rename[old].clone(), placement.clone())).collect();
        renamed["placements"] = Value::Object(placements);
        for (_, run) in renamed["runs"].as_object_mut().unwrap() {
            for conductor in run["conductors"].as_array_mut().unwrap() {
                rename_port(&mut conductor["a"], &rename);
                rename_port(&mut conductor["b"], &rename);
            }
        }
        for (_, joint) in renamed["joints"].as_object_mut().unwrap() {
            rename_port(&mut joint["a"], &rename);
            rename_port(&mut joint["b"], &rename);
        }
        for list in ["on", "open"] {
            if let Some(items) = renamed["scenario"][list].as_array_mut() {
                for item in items {
                    if let Some(new_id) = item.as_str().and_then(|old| rename.get(old)) {
                        *item = json!(new_id);
                    }
                }
            }
        }
        let mut after = answers(&renamed, &setup.packs).unwrap();
        for answer in &mut after {
            for placement in &mut answer.placements {
                *placement = back.get(placement.as_str()).map_or(placement.clone(), |old| (*old).to_string());
            }
            answer.placements.sort();
        }
        after.sort();
        let lines = difference(&before, &after);
        if !lines.is_empty() {
            problems.push(format!("{id}:\n{}", lines.join("\n")));
        }
    }
    assert!(problems.is_empty(), "{} systems change with their IDs:\n{}", problems.len(), problems.join("\n"));
}

/// Facts that say how a part is wired. Taking one away is a different system, not an unknown about the same one.
const WIRING_FACTS: [&str; 7] = ["polarity", "side", "pole", "flowDirection", "medium", "purpose", "crossSection"];

/// Facts that state an exception to a rule: nothing else can stand in for "the maker says this one's fine", so with it gone
/// the rule applies as written. Each says why it isn't an assumption.
const STATED_EXCEPTIONS: [(&str, &str); 3] = [
    ("coldCranking", "what marks the vehicle's own battery, which a rule on the living installation leaves out"),
    ("hasBuiltInCheckValve", "a maker asks for a valve, and a pump stands in for one only where its data says it holds water back"),
    ("forbidsMidpointTap", "with it gone, the general warning speaks about the same tap in place of the maker's error"),
];

/// With every fact of every system removed, these create a finding, and each is right to: what's left is a fact
const EXPLAINED_IN_THE_FULL_SWEEP: [(&str, &str, &str); 10] = [
    ("electrical-eu/maxxair-maxxfan", "ratedCurrent", "With the fan's current gone, nothing is solved on the converter's common negative, so the converter's own rated output is what it says that cable carries."),
    ("electrical-eu/victron-orion-tr-smart-12-12-30", "recommendedFuse", "With the maker's own fuse gone, the method's margin is the figure left, so it warns."),
    ("part-dcdc", "recommendedFuse", "As the Orion-Tr: with the maker's own fuse gone, the method's margin is the figure left."),
    ("electrical-eu/victron-orion-xs-12-12-50", "fuseMin", "With either end of the maker's range gone, there's no range the fuse sits in, and the method's margin is the figure left."),
    ("electrical-eu/victron-orion-xs-12-12-50", "fuseMax", "As its fuseMin."),
    ("electrical-eu/victron-blue-smart-ip22-12-30", "chargeCurrent", "With no current known, the return is walked as a draw and reaches the fuse. A fuse against a cable's capacity rests on neither current."),
    ("electrical-eu/liontron-lx-150", "chargeVoltage", "Mains joined to DC on purpose in one system: with the charge voltage gone, the highest known on that net is the mains one."),
    ("electrical-eu/shore-inlet-cee-16a", "nominalVoltage", "Mains joined to DC on purpose in one system: with the inlet's voltage gone, the battery's is what that net has."),
    ("part-b1", "nominalVoltage", "Two batteries contradicted each other. With one voltage gone, the other's is a fact, and the load is on it."),
    ("part-bat", "chemistry", "A fuse that can't interrupt a stated fault current fails for any chemistry, and with none known the milder rule says so."),
];

fn removable_facts(project: &Value) -> Vec<(String, String, Option<usize>, Option<usize>)> {
    let mut list = Vec::new();
    let is_removable = |name: &str| !WIRING_FACTS.contains(&name) && !STATED_EXCEPTIONS.iter().any(|(fact, _)| *fact == name);
    for (part_id, part) in project["parts"].as_object().unwrap() {
        let definition = &part["definition"];
        for (index, behaviour) in definition["behaviours"].as_array().into_iter().flatten().enumerate() {
            for name in behaviour["facts"].as_object().into_iter().flatten().map(|(name, _)| name.clone()).filter(|name| is_removable(name)) {
                list.push((part_id.clone(), name, Some(index), None));
            }
        }
        for (index, port) in definition["ports"].as_array().into_iter().flatten().enumerate() {
            for name in port["facts"].as_object().into_iter().flatten().map(|(name, _)| name.clone()).filter(|name| is_removable(name)) {
                list.push((part_id.clone(), name, None, Some(index)));
            }
        }
        for name in definition["material"]["facts"].as_object().into_iter().flatten().map(|(name, _)| name.clone()).filter(|name| is_removable(name)) {
            list.push((part_id.clone(), name, None, None));
        }
    }
    return list;
}

fn without_fact(project: &Value, part_id: &str, name: &str, behaviour: Option<usize>, port: Option<usize>) -> Value {
    let mut changed = project.clone();
    let definition = &mut changed["parts"][part_id]["definition"];
    let facts = match (behaviour, port) {
        (Some(index), _) => &mut definition["behaviours"][index]["facts"],
        (_, Some(index)) => &mut definition["ports"][index]["facts"],
        _ => &mut definition["material"]["facts"],
    };
    facts.as_object_mut().unwrap().remove(name);
    return changed;
}

/// The rule that matters most: what isn't known answers "not verified". So a fact going missing can never add an error or a
/// warning. If it does, something is standing in for that fact and deciding a result by itself.
#[test]
fn an_unknown_fact_never_creates_a_problem() {
    let setup = setup();
    let is_full = std::env::var("YADORI_PROPERTY_FULL").is_ok();
    let mut tried: BTreeSet<(String, String, Option<usize>, Option<usize>)> = BTreeSet::new();
    let mut problems = BTreeMap::new();
    for (id, _, project) in &setup.systems {
        let before = answers(project, &setup.packs).unwrap();
        let before_set: BTreeSet<&Answer> = before.iter().filter(|answer| is_problem(answer)).collect();
        for (part_id, name, behaviour, port) in removable_facts(project) {
            let key = (part_id.clone(), name.clone(), behaviour, port);
            if !is_full && !tried.insert(key) {
                continue;
            }
            let Ok(after) = answers(&without_fact(project, &part_id, &name, behaviour, port), &setup.packs) else {
                continue;
            };
            let new: Vec<String> = after.iter().filter(|answer| is_problem(answer) && !before_set.contains(answer)).map(|answer| format!("{} {} on {:?} {:?}", answer.severity, answer.rule, answer.placements, answer.runs)).collect();
            if !new.is_empty() && !EXPLAINED_IN_THE_FULL_SWEEP.iter().any(|(part, fact, _)| *part == part_id && *fact == name) {
                problems.entry(format!("{part_id} without {name}")).or_insert_with(|| format!("{id}: {}", new.join("; ")));
            }
        }
    }
    let lines: Vec<String> = problems.iter().map(|(what, line)| format!("{what}: {line}")).collect();
    assert!(lines.is_empty(), "{} missing facts create problems:\n{}", lines.len(), lines.join("\n"));
}

/// Conditions nobody stated are assumed at their worst, so stating them at their kindest can't be what takes an error away:
/// if it does, that error rested on the assumption alone
#[test]
fn stating_conditions_at_their_kindest_takes_no_error_away() {
    let setup = setup();
    let mut problems = Vec::new();
    for (id, _, project) in &setup.systems {
        let before = answers(project, &setup.packs).unwrap();
        let mut kindest = project.clone();
        kindest["conditions"] = json!({ "installation": { "value": "free-air", "unit": null, "source": null }, "ambient": { "value": 30.0, "unit": "degC", "source": null }, "circuitsInRoute": { "value": 1, "unit": null, "source": null } });
        let Ok(after) = answers(&kindest, &setup.packs) else {
            continue;
        };
        for answer in before.iter().filter(|answer| answer.severity == "error" && !after.contains(answer)) {
            problems.push(format!("{id}: {} on {:?} {:?}", answer.rule, answer.placements, answer.runs));
        }
    }
    assert!(problems.is_empty(), "{} errors rest on what's assumed:\n{}", problems.len(), problems.join("\n"));
}

/// What's been found about something, whatever it is: its rule and what it's on
fn is_about(answer: &Answer, other: &Answer) -> bool {
    let is_shared = |a: &[String], b: &[String]| a.iter().any(|item| b.contains(item));
    return answer.rule == other.rule && (is_shared(&answer.placements, &other.placements) || is_shared(&answer.runs, &other.runs) || (answer.placements.is_empty() && answer.runs.is_empty()));
}

/// Rules of one family say one thing once, so the one that says it can be another of them
fn family_of(packs: &[Pack], rule: &str) -> Option<String> {
    return packs.iter().flat_map(|pack| pack.rules.iter()).find(|candidate| candidate.id.as_str() == rule).and_then(|candidate| candidate.params.get("family")?.as_text().map(str::to_string));
}

/// Where a fact going leaves no finding, and rightly: what's left says nothing was wrong, or another rule took it over
const GONE_WITH_THE_FACT: [(&str, &str, &str); 8] = [
    ("carries", "material-carries", "What a material says it carries is the rule. With nothing said, nothing is held against it."),
    ("maxPressure", "wat-m-01", "What a boiler's ports state is a limit too, and it holds. That's an answer, read from another fact."),
    ("hasRelief", "wat-p-07", "With the part saying it has no relief gone, the relief pressure it also states says it has one."),
    ("nominalVoltage", "elec-std-12v", "A note about a voltage outside the standard's scope. It's said of what's known, and the voltage's own absence answers elsewhere."),
    ("minBatteryCapacity", "elec-inv-02", "The maker's figure is the rule. With it gone, the rule asks for it."),
    ("hasEmcApproval", "elec-emc-01", "Stating no mark is the finding, and with no statement the rule asks."),
    ("maxSeries", "elec-ser-01", "The maker's limit is the rule. With it gone, the rule asks for it."),
    ("isGardenOrClearHose", "wat-s-05", "The fact is the finding, and with it gone the rule asks."),
];

/// Taking one fact away can't make a finding go quiet. Whatever the answer rested on, it now answers not verified, on the
/// same thing, so nothing that was wrong reads as right because less is known about it.
#[test]
fn a_fact_going_missing_never_turns_a_finding_into_silence() {
    let setup = setup();
    let is_full = std::env::var("YADORI_PROPERTY_FULL").is_ok();
    let mut tried: BTreeSet<(String, String, Option<usize>, Option<usize>)> = BTreeSet::new();
    let mut problems = BTreeMap::new();
    for (id, _, project) in &setup.systems {
        let before = answers(project, &setup.packs).unwrap();
        let problems_before: Vec<&Answer> = before.iter().filter(|answer| is_problem(answer)).collect();
        if problems_before.is_empty() {
            continue;
        }
        for (part_id, name, behaviour, port) in removable_facts(project) {
            let key = (part_id.clone(), name.clone(), behaviour, port);
            if !is_full && !tried.insert(key) {
                continue;
            }
            let Ok(after) = answers(&without_fact(project, &part_id, &name, behaviour, port), &setup.packs) else {
                continue;
            };
            for answer in &problems_before {
                let family = family_of(&setup.packs, &answer.rule);
                // A gathered "not verified" says what it's waiting for on the part that states it, which needn't be where the finding was
                let is_answered = after.iter().any(|other| is_about(other, answer) || (other.rule == answer.rule && other.severity == "not-verified" && !before.contains(other)) || (family.is_some() && family == family_of(&setup.packs, &other.rule) && (other.placements.iter().any(|item| answer.placements.contains(item)) || other.runs.iter().any(|item| answer.runs.contains(item)))));
                if !is_answered && !GONE_WITH_THE_FACT.iter().any(|(fact, rule, _)| *fact == name && answer.rule.ends_with(rule)) {
                    problems.entry(format!("{} on {:?} {:?}, without {part_id} {name}", answer.rule, answer.placements, answer.runs)).or_insert_with(|| id.clone());
                }
            }
        }
    }
    let lines: Vec<String> = problems.iter().map(|(what, id)| format!("{what}: {id}")).collect();
    assert!(lines.is_empty(), "{} findings go quiet when a fact goes missing:\n{}", lines.len(), lines.join("\n"));
}

/// What's said of a part however it's wired: its own facts against a maker's word, with nothing about what it's joined to
const ABOUT_THE_PART_ITSELF: [&str; 5] = ["elec-lfp-01", "elec-emc-01", "wat-p-05", "wat-p-04", "elec-std-pv-mb-4"];

/// A part dropped on a canvas with nothing on it is a part being drawn. It's listed as that, and nothing reads it as a fault.
#[test]
fn a_part_nothing_is_connected_to_is_no_design_error() {
    let setup = setup();
    let mut problems = Vec::new();
    for (id, (definition, _)) in &setup.catalog.parts {
        if definition["ports"].as_array().is_none_or(Vec::is_empty) {
            continue;
        }
        let analysis = analysis_of(&setup, &built(&setup, json!({ "parts": { "lone": id }, "runs": [], "joints": [], "on": [] })));
        for finding in analysis["findings"].as_array().unwrap() {
            let rule = finding["ruleId"].as_str().unwrap();
            if (finding["severity"] == "error" || finding["severity"] == "warning") && !ABOUT_THE_PART_ITSELF.iter().any(|allowed| rule.ends_with(allowed)) {
                problems.push(format!("{id}: {rule}: {}", finding["summary"]));
            }
        }
        if !analysis["notConnected"].as_array().unwrap().iter().any(|entry| entry["placementId"] == "lone" && entry["isWholePart"] == true) {
            problems.push(format!("{id}: isn't listed as not connected"));
        }
    }
    assert!(problems.is_empty(), "{} parts read as faults with nothing on them:\n{}", problems.len(), problems.join("\n"));
}

/// Something being drawn beside a system can't change what's said about what's connected
#[test]
fn a_part_still_being_drawn_hides_nothing_on_what_is_connected() {
    let setup = setup();
    let spare_ids = ["water-eu/water-tank-107l", "electrical-eu/maxxair-maxxfan", "gas-diesel/truma-combi-d", "electrical-eu/victron-phoenix-12-800", "electrical-eu/mega-fuse-60a"];
    let mut problems = Vec::new();
    for (id, _, project) in &setup.systems {
        let before: Vec<Answer> = answers(project, &setup.packs).unwrap().into_iter().filter(is_problem).collect();
        let mut with_spares = project.clone();
        for (index, spare) in spare_ids.iter().enumerate() {
            let (definition, origin) = &setup.catalog.parts[*spare];
            with_spares["parts"][format!("spare-{index}")] = json!({ "definition": definition, "origin": origin, "extraQuantity": 0, "purchase": { "status": "needed", "pricePaid": null } });
            with_spares["placements"][format!("spare-{index}")] = json!({ "canvasId": "canvas-1", "partId": format!("spare-{index}"), "x": 0, "y": 0, "rotation": 0, "frameId": null, "groupId": null, "label": null });
        }
        let after: Vec<Answer> = answers(&with_spares, &setup.packs).unwrap().into_iter().filter(is_problem).filter(|answer| !answer.placements.iter().any(|placement| placement.starts_with("spare-"))).collect();
        let lines = difference(&before, &after);
        if !lines.is_empty() {
            problems.push(format!("{id}:\n{}", lines.join("\n")));
        }
    }
    assert!(problems.is_empty(), "{} systems change with a spare part beside them:\n{}", problems.len(), problems.join("\n"));
}

/// Errors on catalog-suite systems labelled known-good that are true of the system, with what makes them true
const KNOWN_REAL_ERRORS: [(&str, &str, &str); 9] = [
    ("good-12v-phoenix-800", "elec-inv-07", "This inverter's manual says a neutral to ground connection needs to be made for its RCD, and this system has none"),
    ("good-whole-van", "elec-inv-07", "As good-12v-phoenix-800"),
    ("good-whole-van", "size-t3-a", "Two 150 A string fuses feed one 70 mm2 system cable with no main fuse, and that cable can see both"),
    ("good-12v-phoenix-800", "elec-inv-04", "Victron's manual says the chassis must be grounded, and this system leaves the case's earth point unconnected"),
    ("good-whole-van", "elec-inv-04", "As good-12v-phoenix-800"),
    ("good-whole-van", "wat-m-07", "Truma's installation instructions ask for a safety or drain valve in the cold feed, and this system has none"),
    ("good-mixed-fuel", "wat-m-07", "As good-whole-van"),
    ("good-4009-into-truma-boiler", "wat-m-07", "As good-whole-van"),
    ("good-uniquick-hot-rating", "wat-m-07", "As good-whole-van"),
];

/// A correct system comes back with no errors, on real parts. A checker that cries wolf gets ignored.
#[test]
fn a_known_good_system_has_no_errors() {
    let setup = setup();
    let mut problems = Vec::new();
    for (id, group, project) in &setup.systems {
        // The other suite's small systems leave things out on purpose, and its cases say which
        if group != "known-good" || !id.starts_with("catalog/") {
            continue;
        }
        for answer in answers(project, &setup.packs).unwrap().iter().filter(|answer| answer.severity == "error") {
            let is_accepted = KNOWN_REAL_ERRORS.iter().any(|(system, rule, _)| id.ends_with(system) && answer.rule.ends_with(rule));
            if !is_accepted {
                problems.push(format!("{id}: {} on {:?} {:?}", answer.rule, answer.placements, answer.runs));
            }
        }
    }
    assert!(problems.is_empty(), "{} errors on known-good systems:\n{}", problems.len(), problems.join("\n"));
}

/// Rules about how things are joined, which a closed part in a cable can't change
const TOPOLOGY_RULES: [&str; 12] = ["elec-short", "elec-bank-mismatch", "elec-device-voltage", "elec-reversed-polarity", "elec-fuse-04", "elec-fuse-04-neg", "elec-fuse-05", "elec-par-01", "elec-std-main", "elec-std-rcd", "elec-inv-03", "elec-lfp-03"];

fn is_topology_rule(answer: &Answer) -> bool {
    return TOPOLOGY_RULES.iter().any(|rule| answer.rule == format!("electrical-eu.{rule}"));
}

fn is_dc_port(project: &Value, reference: &Value) -> bool {
    let placement = reference["placementId"].as_str().unwrap();
    let part_id = project["placements"][placement]["partId"].as_str().unwrap();
    let port_id = reference["portId"].as_str().unwrap();
    return project["parts"][part_id]["definition"]["ports"].as_array().unwrap().iter().any(|port| port["id"].as_str() == Some(port_id) && port["kind"].as_str() == Some("dc-power"));
}

/// Which end of a cable was drawn first says nothing about the system
#[test]
fn the_way_round_a_cable_was_drawn_changes_nothing() {
    let setup = setup();
    let mut problems = Vec::new();
    for (id, _, project) in &setup.systems {
        let before = answers(project, &setup.packs).unwrap();
        let mut swapped = project.clone();
        for (_, run) in swapped["runs"].as_object_mut().unwrap() {
            for conductor in run["conductors"].as_array_mut().unwrap() {
                let (a, b) = (conductor["a"].clone(), conductor["b"].clone());
                conductor["a"] = b;
                conductor["b"] = a;
            }
        }
        for (_, joint) in swapped["joints"].as_object_mut().unwrap() {
            let (a, b) = (joint["a"].clone(), joint["b"].clone());
            joint["a"] = b;
            joint["b"] = a;
        }
        let lines = difference(&before, &answers(&swapped, &setup.packs).unwrap());
        if !lines.is_empty() {
            problems.push(format!("{id}:\n{}", lines.join("\n")));
        }
    }
    assert!(problems.is_empty(), "{} systems change with the way cables were drawn:\n{}", problems.len(), problems.join("\n"));
}

/// A shunt or a busbar in a cable carries the current on, so everything about how the system is joined stays the same
#[test]
fn a_closed_part_in_a_cable_changes_no_answer_about_how_things_are_joined() {
    let setup = setup();
    let inserted = json!({
        "definition": {
            "id": "test/inserted", "name": "Inserted", "brand": null, "model": null, "category": null, "unit": "piece", "body": null, "art": null,
            "image": null, "referenceImage": null,
            "ports": [{ "id": "a", "name": "A", "kind": "dc-power", "x": 0, "y": 0, "facts": {} }, { "id": "b", "name": "B", "kind": "dc-power", "x": 0, "y": 0, "facts": {} }],
            "behaviours": [{ "type": "shunt", "facts": {} }], "material": null, "price": null
        },
        "origin": null, "extraQuantity": 0, "purchase": { "status": "needed", "pricePaid": null }
    });
    let mut problems = Vec::new();
    for (id, _, project) in &setup.systems {
        let before: Vec<Answer> = answers(project, &setup.packs).unwrap().into_iter().filter(is_topology_rule).collect();
        let run_ids: Vec<String> = project["runs"].as_object().unwrap().keys().cloned().collect();
        for run_id in run_ids {
            let run = &project["runs"][&run_id];
            if run["conductors"].as_array().unwrap().len() != 1 || !is_dc_port(project, &run["conductors"][0]["a"]) || !is_dc_port(project, &run["conductors"][0]["b"]) {
                continue;
            }
            let mut changed = project.clone();
            changed["parts"]["test-inserted"] = inserted.clone();
            changed["placements"]["inserted"] = json!({ "canvasId": "canvas-1", "partId": "test-inserted", "x": 0, "y": 0, "rotation": 0, "frameId": null, "groupId": null, "label": null });
            let end = run["conductors"][0]["b"].clone();
            changed["runs"][&run_id]["conductors"][0]["b"] = json!({ "placementId": "inserted", "portId": "a" });
            changed["joints"]["inserted"] = json!({ "a": { "placementId": "inserted", "portId": "b" }, "b": end });
            let Ok(after) = answers(&changed, &setup.packs) else {
                continue;
            };
            let after: Vec<Answer> = after.into_iter().filter(is_topology_rule).collect();
            let lines = difference(&before, &after);
            if !lines.is_empty() {
                problems.push(format!("{id}, in {run_id}:\n{}", lines.join("\n")));
            }
        }
    }
    assert!(problems.is_empty(), "{} insertions change an answer:\n{}", problems.len(), problems.join("\n"));
}

fn built(setup: &Setup, system: Value) -> Value {
    let case: Case = serde_json::from_value(json!({ "id": "built", "domain": "electrical", "group": "built", "title": "built", "source": "built", "access": "derived", "system": system, "expected": {} })).unwrap();
    return project_json(&case, &setup.catalog).unwrap();
}

fn analysis_of(setup: &Setup, project: &Value) -> Value {
    let parsed = yadori_core::parse_project(&project.to_string()).unwrap();
    return serde_json::to_value(analyze(&parsed, &setup.packs)).unwrap();
}

fn findings_of<'a>(analysis: &'a Value, rule: &str) -> Vec<&'a Value> {
    return analysis["findings"].as_array().unwrap().iter().filter(|finding| finding["ruleId"].as_str().unwrap().ends_with(rule)).collect();
}

fn found_on(analysis: &Value, rule: &str, severity: &str, placement: &str) -> bool {
    return findings_of(analysis, rule).iter().any(|finding| finding["severity"] == severity && finding["placementIds"].as_array().unwrap().iter().any(|id| id == placement));
}

const SURFACE: &str = r#"{ "ambient": 30, "installation": "on-surface", "circuitsInRoute": 1 }"#;

fn surface() -> Value {
    return serde_json::from_str(SURFACE).unwrap();
}

/// Two parallel Smart batteries on one inverter, wired to their BMS as asked
fn smart_bank(signal: &[[&str; 2]], in_line: bool) -> Value {
    let mut runs = vec![
        json!({ "a": "f1.b", "b": "bp.t1", "cable": "electrical-eu/h07v-k-16", "m": 0.5, "conditions": { "fuseDistance": 100 } }),
        json!({ "a": "f2.b", "b": "bp.t2", "cable": "electrical-eu/h07v-k-16", "m": 0.5, "conditions": { "fuseDistance": 100 } }),
        json!({ "a": "b1.b-neg", "b": "bn.t1", "cable": "electrical-eu/h07v-k-16", "m": 0.5 }),
        json!({ "a": "b2.b-neg", "b": "bn.t2", "cable": "electrical-eu/h07v-k-16", "m": 0.5 }),
        json!({ "a": "inv.dc-neg", "b": "bn.t3", "cable": "electrical-eu/h07v-k-25", "m": 1 }),
    ];
    for [a, b] in signal {
        runs.push(json!({ "a": a, "b": b, "cable": "electrical-eu/signal-wire-2-core", "m": 0.5 }));
    }
    let joints = if in_line { vec![json!(["b1.b-pos", "f1.a"]), json!(["b2.b-pos", "f2.a"]), json!(["bp.t3", "bms.battery"])] } else { vec![json!(["b1.b-pos", "f1.a"]), json!(["b2.b-pos", "f2.a"])] };
    if in_line {
        runs.push(json!({ "a": "bms.load", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-25", "m": 1 }));
    } else {
        runs.push(json!({ "a": "bp.t3", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-25", "m": 1 }));
    }
    return json!({
        "parts": { "b1": "electrical-eu/victron-lifepo4-12-100-smart", "b2": "electrical-eu/victron-lifepo4-12-100-smart", "bms": "electrical-eu/battery-management-system", "f1": "electrical-eu/mega-fuse-60a", "f2": "electrical-eu/mega-fuse-60a", "bp": "electrical-eu/victron-busbar-150a-4p", "bn": "electrical-eu/victron-busbar-150a-4p", "inv": "electrical-eu/victron-phoenix-12-800" },
        "runs": runs, "joints": joints, "on": ["inv"], "conditions": surface()
    });
}

/// The BMS check has to tell the two apart on one system, in both directions
#[test]
fn a_battery_with_no_bms_is_flagged_and_one_wired_to_it_is_not() {
    let setup = setup();
    let none = analysis_of(&setup, &built(&setup, smart_bank(&[], false)));
    assert!(found_on(&none, "elec-lfp-03", "error", "b1") && found_on(&none, "elec-lfp-03", "error", "b2"));

    let one = analysis_of(&setup, &built(&setup, smart_bank(&[["b1.bms", "bms.cells"]], false)));
    assert!(!found_on(&one, "elec-lfp-03", "error", "b1"), "b1 is wired to the BMS");
    assert!(found_on(&one, "elec-lfp-03", "error", "b2"), "b2 has none");
    assert!(found_on(&one, "elec-lfp-03", "not-verified", "b1"), "whether it controls the loads can't be seen");

    let both = analysis_of(&setup, &built(&setup, smart_bank(&[["b1.bms", "bms.cells"], ["b2.bms", "bms.cells"]], false)));
    assert!(!found_on(&both, "elec-lfp-03", "error", "b1") && !found_on(&both, "elec-lfp-03", "error", "b2"));

    // A chain from one battery to the next reaches the BMS too
    let chain = analysis_of(&setup, &built(&setup, smart_bank(&[["b1.bms", "b2.bms"], ["b2.bms", "bms.cells"]], false)));
    assert!(!found_on(&chain, "elec-lfp-03", "error", "b1") && !found_on(&chain, "elec-lfp-03", "error", "b2"));

    // In line it's seen doing its job
    let in_line = analysis_of(&setup, &built(&setup, smart_bank(&[], true)));
    assert!(findings_of(&in_line, "elec-lfp-03").is_empty(), "{:?}", findings_of(&in_line, "elec-lfp-03"));
}

/// A starter and a house battery sharing only a negative are two banks, and each is checked as one
#[test]
fn batteries_on_a_common_ground_are_each_a_bank() {
    let setup = setup();
    let system = json!({
        "parts": { "st": "electrical-eu/efb-starter-battery-90", "bat": "electrical-eu/liontron-lx-150", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "a": "st.b-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": "bat.b-pos", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }],
        "joints": [], "on": ["fan"], "conditions": surface()
    });
    let analysis = analysis_of(&setup, &built(&setup, system));
    assert!(found_on(&analysis, "elec-fuse-04", "error", "fan"), "{:?}", findings_of(&analysis, "elec-fuse-04"));
}

/// A battery fed by nothing but a charger still needs its BMS
#[test]
fn a_battery_with_only_a_charger_still_needs_its_bms() {
    let setup = setup();
    let system = json!({
        "parts": { "b": "electrical-eu/victron-lifepo4-12-100-smart", "f": "electrical-eu/mega-fuse-60a", "chg": "electrical-eu/victron-blue-smart-ip22-12-30" },
        "runs": [{ "a": "chg.dc-pos", "b": "f.b", "cable": "electrical-eu/h07v-k-10", "m": 1 }, { "a": "chg.dc-neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-10", "m": 1 }],
        "joints": [["b.b-pos", "f.a"]], "on": ["chg"], "conditions": surface()
    });
    let analysis = analysis_of(&setup, &built(&setup, system));
    assert!(found_on(&analysis, "elec-lfp-03", "error", "b"));
    assert!(findings_of(&analysis, "elec-std-main").is_empty(), "a charger isn't something the battery feeds");
}

fn fused_load(protection: &str, line_port: &str, load_port: &str, battery: &str) -> Value {
    return json!({
        "parts": { "bat": format!("electrical-eu/{battery}"), "p": format!("electrical-eu/{protection}"), "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "a": format!("p.{load_port}"), "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }],
        "joints": [["bat.b-pos", format!("p.{line_port}")]], "on": ["fan"], "conditions": surface()
    });
}

#[test]
fn a_main_switch_is_asked_of_the_living_installation_and_answered_by_what_can_switch() {
    let setup = setup();
    // A breaker its source sells with on-off switching answers. The check reads the fact, so any part stating it would.
    let breaker = analysis_of(&setup, &built(&setup, fused_load("bluesea-187-7144", "line", "load", "liontron-lx-150")));
    assert!(findings_of(&breaker, "elec-std-main").is_empty());

    // A breaker that doesn't say can't be taken either way
    let unknown = analysis_of(&setup, &built(&setup, fused_load("surface-breaker-150a", "line", "load", "liontron-lx-150")));
    assert!(found_on(&unknown, "elec-std-main", "not-verified", "bat"));
    assert!(!found_on(&unknown, "elec-std-main", "warning", "bat"));

    // A fuse doesn't switch, and the finding is a warning that says the clause wasn't read
    let fuse = analysis_of(&setup, &built(&setup, fused_load("mega-fuse-60a", "a", "b", "liontron-lx-150")));
    let found = findings_of(&fuse, "elec-std-main");
    assert_eq!(found[0]["severity"], "warning");
    assert!(found[0]["summary"].as_str().unwrap().contains("wasn't read"));

    // The vehicle's own battery is out of the standard's scope
    let starter = analysis_of(&setup, &built(&setup, fused_load("mega-fuse-60a", "a", "b", "efb-starter-battery-90")));
    assert!(findings_of(&starter, "elec-std-main").is_empty());
    // The same battery still needs its branch fused
    let unfused = json!({
        "parts": { "bat": "electrical-eu/efb-starter-battery-90", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "a": "bat.b-pos", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }],
        "joints": [], "on": ["fan"], "conditions": surface()
    });
    assert!(found_on(&analysis_of(&setup, &built(&setup, unfused)), "elec-fuse-04", "error", "fan"));

    // A switch opens the loop from either pole
    let on_return = json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "sw": "electrical-eu/victron-battery-switch-275", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "a": "fan.neg", "b": "sw.a", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "a": "sw.b", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 0.5 }],
        "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
    });
    assert!(findings_of(&analysis_of(&setup, &built(&setup, on_return)), "elec-std-main").is_empty());
}

/// One crossed feed: every part behind it reads reversed, and the feed is where to start
#[test]
fn a_reversal_says_where_it_turns_over_and_what_follows_points_to_it() {
    let setup = setup();
    let system = json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "bp": "electrical-eu/victron-busbar-150a-4p", "bn": "electrical-eu/victron-busbar-150a-4p", "a": "electrical-eu/maxxair-maxxfan", "b": "electrical-eu/maxxair-maxxfan", "c": "electrical-eu/maxxair-maxxfan" },
        "runs": [
            { "id": "crossed-pos", "a": "f.b", "b": "bn.t1", "cable": "electrical-eu/h07v-k-10", "m": 1 },
            { "id": "crossed-neg", "a": "bat.b-neg", "b": "bp.t1", "cable": "electrical-eu/h07v-k-10", "m": 1 },
            { "a": "bp.t2", "b": "a.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "a.neg", "b": "bn.t2", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
            { "a": "bp.t3", "b": "b.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "b.neg", "b": "bn.t3", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
            { "a": "bp.t4", "b": "c.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "c.neg", "b": "bn.t4", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
        ],
        "joints": [["bat.b-pos", "f.a"]], "on": ["a", "b", "c"], "conditions": surface()
    });
    let analysis = analysis_of(&setup, &built(&setup, system));
    let reversed = findings_of(&analysis, "elec-reversed-polarity");
    let origins: Vec<&&Value> = reversed.iter().filter(|finding| finding["instanceKey"].as_str().unwrap().contains("origin:")).collect();
    assert_eq!(origins.len(), 1, "{reversed:?}");
    assert_eq!(origins[0]["runIds"], json!(["crossed-neg"]));
    let origin_key = origins[0]["instanceKey"].as_str().unwrap();
    // The healthy parts stay findings at their own severity, and point to where to start
    for placement in ["a", "b", "c"] {
        let finding = reversed.iter().find(|finding| finding["placementIds"].as_array().unwrap().iter().any(|id| id == placement)).unwrap();
        assert_eq!(finding["severity"], "error");
        assert_eq!(finding["consequenceOf"], origin_key);
    }
    assert!(origins[0]["consequenceOf"].is_null());
    // Where to start comes first
    let order: Vec<&str> = analysis["findings"].as_array().unwrap().iter().filter(|finding| finding["ruleId"].as_str().unwrap().ends_with("elec-reversed-polarity")).map(|finding| finding["instanceKey"].as_str().unwrap()).collect();
    assert_eq!(order[0], origin_key);

    // One device wired backwards is that device's own fault, with nothing else to point at
    let one = json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "bp": "electrical-eu/victron-busbar-150a-4p", "bn": "electrical-eu/victron-busbar-150a-4p", "a": "electrical-eu/maxxair-maxxfan", "b": "electrical-eu/maxxair-maxxfan" },
        "runs": [
            { "a": "f.b", "b": "bp.t1", "cable": "electrical-eu/h07v-k-10", "m": 1 }, { "a": "bat.b-neg", "b": "bn.t1", "cable": "electrical-eu/h07v-k-10", "m": 1 },
            { "a": "bp.t2", "b": "a.neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "a.pos", "b": "bn.t2", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
            { "a": "bp.t3", "b": "b.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "b.neg", "b": "bn.t3", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
        ],
        "joints": [["bat.b-pos", "f.a"]], "on": ["a", "b"], "conditions": surface()
    });
    let single = analysis_of(&setup, &built(&setup, one));
    let lone = findings_of(&single, "elec-reversed-polarity");
    assert_eq!(lone.len(), 1, "{lone:?}");
    assert!(lone[0]["consequenceOf"].is_null());
    assert_eq!(lone[0]["placementIds"], json!(["a"]));

    // Crossed by joints at the battery, there's no cable to name, and the bank is where to look
    let at_bank = json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "bp": "electrical-eu/victron-busbar-150a-4p", "bn": "electrical-eu/victron-busbar-150a-4p", "a": "electrical-eu/maxxair-maxxfan", "b": "electrical-eu/maxxair-maxxfan" },
        "runs": [
            { "a": "bp.t2", "b": "a.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "a.neg", "b": "bn.t2", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
            { "a": "bp.t3", "b": "b.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "b.neg", "b": "bn.t3", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
        ],
        "joints": [["bat.b-pos", "bn.t1"], ["bat.b-neg", "bp.t1"]], "on": ["a", "b"], "conditions": surface()
    });
    let at_bank = analysis_of(&setup, &built(&setup, at_bank));
    let origin = findings_of(&at_bank, "elec-reversed-polarity").into_iter().find(|finding| finding["instanceKey"].as_str().unwrap().contains("origin:")).unwrap();
    assert_eq!(origin["placementIds"], json!(["bat"]));
}

/// Anything that makes a network's voltages meaningless is where to start, and what reads them follows from it
#[test]
fn a_network_that_contradicts_itself_gives_no_voltage_readings() {
    let setup = setup();
    let system = json!({
        "parts": { "a": "electrical-eu/victron-agm-deep-cycle-12-110", "b": "electrical-eu/victron-agm-deep-cycle-12-110", "c": "electrical-eu/victron-agm-deep-cycle-12-110", "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "a": "a.b-neg", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "fan.neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "c.b-pos", "b": "a.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "c.b-neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }],
        "joints": [["a.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
    });
    let analysis = analysis_of(&setup, &built(&setup, system));
    assert!(findings_of(&analysis, "elec-bank-mismatch").iter().any(|finding| finding["severity"] == "error"));
    assert!(!findings_of(&analysis, "elec-device-voltage").iter().any(|finding| finding["severity"] == "error"), "a fan can't be told it's on the wrong voltage by a network with two");
}

/// Every battery in the catalog in series and in parallel with itself is a healthy bank
#[test]
fn a_healthy_bank_of_any_battery_has_no_mismatch() {
    let setup = setup();
    for (id, (definition, _)) in &setup.catalog.parts {
        if !definition["behaviours"].as_array().is_some_and(|list| list.iter().any(|behaviour| behaviour["type"] == "battery")) {
            continue;
        }
        let series = json!({
            "parts": { "a": id, "b": id, "c": id, "d": id, "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [
                { "a": "a.b-neg", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "c.b-neg", "b": "d.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 },
                { "a": "a.b-pos", "b": "c.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "b.b-neg", "b": "d.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 0.3 },
                { "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "fan.neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
            ],
            "joints": [["a.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        });
        let analysis = analysis_of(&setup, &built(&setup, series));
        assert!(findings_of(&analysis, "elec-bank-mismatch").is_empty(), "{id}: {:?}", findings_of(&analysis, "elec-bank-mismatch"));
    }
}

/// A device on the wrong network gets that said about itself, and never as two batteries disagreeing
#[test]
fn a_device_on_the_wrong_voltage_is_named_on_every_side_that_faces_a_battery() {
    let setup = setup();
    let on_bank = |battery_count: usize, device: &str, pos: &str, neg: &str| -> Value {
        let mut parts = json!({ "dev": device, "f": "electrical-eu/mega-fuse-60a", "b1": "electrical-eu/victron-agm-deep-cycle-12-110" });
        let mut runs = vec![json!({ "a": "f.b", "b": format!("dev.{pos}"), "cable": "electrical-eu/h07v-k-16", "m": 1 })];
        if battery_count == 2 {
            parts["b2"] = json!("electrical-eu/victron-agm-deep-cycle-12-110");
            runs.push(json!({ "a": "b1.b-neg", "b": "b2.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }));
            runs.push(json!({ "a": format!("dev.{neg}"), "b": "b2.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }));
        } else {
            runs.push(json!({ "a": format!("dev.{neg}"), "b": "b1.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }));
        }
        return json!({ "parts": parts, "runs": runs, "joints": [["b1.b-pos", "f.a"]], "on": [], "conditions": surface() });
    };
    // A 12 V part on 24 V, on its DC side, its input and its output
    for (device, pos, neg) in [("electrical-eu/victron-phoenix-12-800", "dc-pos", "dc-neg"), ("electrical-eu/victron-blue-smart-ip22-12-30", "dc-pos", "dc-neg"), ("electrical-eu/victron-orion-tr-smart-12-12-30", "in-pos", "in-neg"), ("electrical-eu/victron-orion-tr-smart-12-12-30", "out-pos", "out-neg")] {
        let wrong = analysis_of(&setup, &built(&setup, on_bank(2, device, pos, neg)));
        assert!(found_on(&wrong, "elec-device-voltage", "error", "dev"), "{device} {pos} on 24 V: {:?}", findings_of(&wrong, "elec-device-voltage"));
        assert!(findings_of(&wrong, "elec-bank-mismatch").is_empty(), "{device} {pos}: {:?}", findings_of(&wrong, "elec-bank-mismatch"));
        let right = analysis_of(&setup, &built(&setup, on_bank(1, device, pos, neg)));
        assert!(!found_on(&right, "elec-device-voltage", "error", "dev"), "{device} {pos} on 12 V");
    }
}

/// Mains through whichever breaker to whatever a person plugs in, with and without an RCD
#[test]
fn shore_power_asks_for_an_rcd_on_the_mains_side_of_every_charger() {
    let setup = setup();
    for (id, (definition, _)) in &setup.catalog.parts {
        let ports = definition["ports"].as_array().unwrap();
        let has = |port_id: &str| ports.iter().any(|port| port["id"] == port_id);
        if !definition["behaviours"].as_array().is_some_and(|list| list.iter().any(|behaviour| behaviour["type"] == "inverter-charger")) || !has("ac-in-l") || !has("ac-in-n") {
            continue;
        }
        let without = json!({
            "parts": { "shore": "electrical-eu/shore-inlet-cee-16a", "mcb": "electrical-eu/abb-s201-c16", "chg": id },
            "runs": [{ "a": "shore.l", "b": "mcb.in-l", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 3, "also": [["shore.n", "chg.ac-in-n"]] }, { "a": "mcb.out-l", "b": "chg.ac-in-l", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 1 }],
            "joints": [], "on": [], "conditions": surface()
        });
        assert!(found_on(&analysis_of(&setup, &built(&setup, without)), "elec-std-rcd", "error", "shore"), "{id} with no RCD");
        let with = json!({
            "parts": { "shore": "electrical-eu/shore-inlet-cee-16a", "rcd": "electrical-eu/abb-f202-a-40-30", "mcb": "electrical-eu/abb-s201-c16", "chg": id },
            "runs": [{ "a": "shore.l", "b": "rcd.l-in", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 3, "also": [["shore.n", "rcd.n-in"]] }, { "a": "mcb.out-l", "b": "chg.ac-in-l", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 1, "also": [["rcd.n-out", "chg.ac-in-n"]] }],
            "joints": [["rcd.l-out", "mcb.in-l"]], "on": [], "conditions": surface()
        });
        assert!(findings_of(&analysis_of(&setup, &built(&setup, with)), "elec-std-rcd").is_empty(), "{id} with an RCD");
    }
}

/// A charger with no mains output has nothing for that rule to ask about, and it isn't told its polarity is unmarked
#[test]
fn a_rule_about_a_side_says_nothing_about_a_part_without_that_side() {
    let setup = setup();
    let system = fused_charger();
    let analysis = analysis_of(&setup, &built(&setup, system));
    assert!(findings_of(&analysis, "elec-inv-03").is_empty(), "{:?}", findings_of(&analysis, "elec-inv-03"));
}

fn fused_charger() -> Value {
    return json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "chg": "electrical-eu/victron-blue-smart-ip22-12-30" },
        "runs": [{ "a": "chg.dc-pos", "b": "f.b", "cable": "electrical-eu/h07v-k-10", "m": 1.5, "id": "pos", "conditions": { "fuseDistance": 100 } }, { "a": "chg.dc-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-10", "m": 1.5, "id": "neg" }],
        "joints": [["bat.b-pos", "f.a"]], "on": ["chg"], "conditions": surface()
    });
}

/// What a charger feeds is a current, and it never draws on the battery, so its cable has a real answer
#[test]
fn a_charger_stating_only_its_charge_current_has_a_real_design_current() {
    let setup = setup();
    let analysis = analysis_of(&setup, &built(&setup, fused_charger()));
    for rule in ["size-t1", "size-t2-h", "size-t3-c"] {
        assert!(findings_of(&analysis, rule).iter().all(|finding| !finding["summary"].as_str().unwrap().contains("current isn't known")), "{rule}: {:?}", findings_of(&analysis, rule));
    }
}

/// Fuses on each string are that string's. A healthy parallel bank doesn't add them up on its own cables.
#[test]
fn each_cable_of_a_parallel_bank_is_held_to_its_own_fuse() {
    let setup = setup();
    let bank = |with_load: bool| -> Value {
        let mut runs = vec![
            json!({ "id": "s1", "a": "fa.b", "b": "bp.t1", "cable": "electrical-eu/h07v-k-16", "m": 0.5, "conditions": { "fuseDistance": 100 } }),
            json!({ "id": "s2", "a": "fb.b", "b": "bp.t2", "cable": "electrical-eu/h07v-k-16", "m": 0.5, "conditions": { "fuseDistance": 100 } }),
            json!({ "id": "s3", "a": "a.b-neg", "b": "bn.t1", "cable": "electrical-eu/h07v-k-16", "m": 0.5 }),
            json!({ "id": "s4", "a": "b.b-neg", "b": "bn.t2", "cable": "electrical-eu/h07v-k-16", "m": 0.5 }),
        ];
        let mut parts = json!({ "a": "electrical-eu/liontron-lx-150", "b": "electrical-eu/liontron-lx-150", "fa": "electrical-eu/mega-fuse-60a", "fb": "electrical-eu/mega-fuse-60a", "bp": "electrical-eu/victron-busbar-150a-4p", "bn": "electrical-eu/victron-busbar-150a-4p" });
        if with_load {
            parts["fan"] = json!("electrical-eu/maxxair-maxxfan");
            runs.push(json!({ "a": "bp.t3", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
            runs.push(json!({ "a": "fan.neg", "b": "bn.t3", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
        }
        return json!({ "parts": parts, "runs": runs, "joints": [["a.b-pos", "fa.a"], ["b.b-pos", "fb.a"]], "on": if with_load { json!(["fan"]) } else { json!([]) }, "conditions": surface() });
    };
    for with_load in [false, true] {
        let analysis = analysis_of(&setup, &built(&setup, bank(with_load)));
        // 60 A on 16 mm2 coordinates. A cable that can see both fuses is another matter, so only the strings' own count here.
        let on_a_string = findings_of(&analysis, "size-t3-a").into_iter().filter(|finding| finding["severity"] == "error" && finding["runIds"].as_array().unwrap().iter().any(|run| ["s1", "s2", "s3", "s4"].iter().any(|id| run == id))).count();
        assert_eq!(on_a_string, 0, "with a load: {with_load}: {:?}", findings_of(&analysis, "size-t3-a"));
    }
}

/// A cable across a fuse means nothing protects what's behind it, so no check counts on that fuse
#[test]
fn a_bridged_fuse_protects_nothing() {
    let setup = setup();
    let system = json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "bus": "electrical-eu/victron-busbar-150a-4p", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "id": "bridge", "a": "f.a", "b": "f.b", "cable": "electrical-eu/h07v-k-16", "m": 0.2 }, { "a": "f.b", "b": "bus.t1", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "id": "branch", "a": "bus.t2", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 2 }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 3 }],
        "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
    });
    let analysis = analysis_of(&setup, &built(&setup, system));
    assert!(findings_of(&analysis, "size-t3-a").iter().all(|finding| !finding["runIds"].as_array().unwrap().iter().any(|run| run == "branch") || finding["severity"] == "not-verified"), "{:?}", findings_of(&analysis, "size-t3-a"));
}

/// An AWG size is an area, so every lookup that works on a metric size works on it, and says it read between the rows
#[test]
fn an_awg_cable_answers_like_a_metric_one_and_says_how_it_was_read() {
    let setup = setup();
    let awg: Vec<&String> = setup.catalog.parts.keys().filter(|id| id.contains("-awg")).collect();
    assert!(!awg.is_empty());
    for id in awg {
        let system = json!({
            "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
            "runs": [{ "id": "pos", "a": "f.b", "b": "fan.pos", "cable": id, "m": 2, "conditions": { "fuseDistance": 100 } }, { "id": "neg", "a": "fan.neg", "b": "bat.b-neg", "cable": id, "m": 2 }],
            "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
        });
        let analysis = analysis_of(&setup, &built(&setup, system));
        for rule in ["size-t1", "size-t3-a", "size-t3-b", "size-t2-h"] {
            for finding in findings_of(&analysis, rule) {
                let summary = finding["summary"].as_str().unwrap();
                assert!(!summary.contains("no value for this size") && !summary.contains("resistance isn't known"), "{id} {rule}: {summary}");
                if finding["severity"] != "not-verified" {
                    assert!(finding["working"]["assumptions"].as_array().unwrap().iter().any(|text| text.as_str().unwrap().contains("AWG")), "{id} {rule} doesn't say how it read the size: {finding}");
                }
            }
        }
    }
}

fn two_strings_to_a_bus(extra_runs: Vec<Value>, extra_parts: Value) -> Value {
    let mut parts = json!({ "a": "electrical-eu/victron-lifepo4-12-200-smart", "b": "electrical-eu/victron-lifepo4-12-200-smart", "bms": "electrical-eu/battery-management-system", "fa": "electrical-eu/mega-fuse-150a", "fb": "electrical-eu/mega-fuse-150a", "bp": "electrical-eu/victron-busbar-250a-4p", "bn": "electrical-eu/victron-busbar-250a-4p", "sw": "electrical-eu/victron-battery-switch-275", "bus": "electrical-eu/victron-busbar-250a-4p", "ret": "electrical-eu/victron-busbar-250a-4p", "inv": "electrical-eu/victron-phoenix-12-800" });
    for (name, part) in extra_parts.as_object().unwrap() {
        parts[name] = part.clone();
    }
    let mut runs = vec![
        json!({ "a": "fa.b", "b": "bp.t1", "cable": "electrical-eu/h07v-k-35", "m": 0.5, "conditions": { "fuseDistance": 100 } }),
        json!({ "a": "fb.b", "b": "bp.t2", "cable": "electrical-eu/h07v-k-35", "m": 0.5, "conditions": { "fuseDistance": 100 } }),
        json!({ "a": "a.b-neg", "b": "bn.t1", "cable": "electrical-eu/h07v-k-35", "m": 0.5 }),
        json!({ "a": "b.b-neg", "b": "bn.t2", "cable": "electrical-eu/h07v-k-35", "m": 0.5 }),
        json!({ "a": "a.bms", "b": "bms.cells", "cable": "electrical-eu/signal-wire-2-core", "m": 0.5 }),
        json!({ "a": "b.bms", "b": "bms.cells", "cable": "electrical-eu/signal-wire-2-core", "m": 0.5 }),
        json!({ "a": "bp.t3", "b": "sw.a", "cable": "electrical-eu/h07v-k-50", "m": 0.3, "id": "to-switch" }),
        json!({ "a": "sw.b", "b": "bus.t1", "cable": "electrical-eu/h07v-k-50", "m": 1, "id": "feed" }),
        json!({ "a": "bn.t3", "b": "ret.t1", "cable": "electrical-eu/h07v-k-50", "m": 1, "id": "return" }),
        json!({ "a": "bus.t2", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-35", "m": 1, "id": "inverter-pos" }),
        json!({ "a": "inv.dc-neg", "b": "ret.t2", "cable": "electrical-eu/h07v-k-35", "m": 1, "id": "inverter-neg" }),
    ];
    runs.extend(extra_runs);
    return json!({ "parts": parts, "runs": runs, "joints": [["a.b-pos", "fa.a"], ["b.b-pos", "fb.a"]], "on": ["inv"], "conditions": surface() });
}

/// The main cable is the one everything goes through. An inverter's cable is that only when nothing else is on the bank.
#[test]
fn the_main_cable_is_the_shared_one_and_not_the_biggest_devices() {
    let setup = setup();
    let fan_runs = vec![json!({ "a": "bus.t3", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }), json!({ "a": "fan.neg", "b": "ret.t3", "cable": "electrical-eu/h07v-k-1-5", "m": 1 })];
    let with_fan = two_strings_to_a_bus(fan_runs, json!({ "fan": "electrical-eu/maxxair-maxxfan" }));
    let analysis = analysis_of(&setup, &built(&setup, with_fan));
    let judged: BTreeSet<String> = findings_of(&analysis, "elec-par-02").iter().filter(|finding| finding["severity"] == "warning").flat_map(|finding| finding["runIds"].as_array().unwrap().iter().map(|id| id.as_str().unwrap().to_string()).collect::<Vec<_>>()).collect();
    assert!(judged.contains("feed") && judged.contains("to-switch") && judged.contains("return"), "2 x 35 mm2 asks for 70 mm2 on what all of it goes through: {judged:?}");
    assert!(!judged.contains("inverter-pos") && !judged.contains("inverter-neg"), "a device's cable isn't the shared one: {judged:?}");

    // With nothing else on the bank, the inverter's cable is what everything goes through
    let alone = analysis_of(&setup, &built(&setup, two_strings_to_a_bus(Vec::new(), json!({}))));
    let judged: BTreeSet<String> = findings_of(&alone, "elec-par-02").iter().filter(|finding| finding["severity"] == "warning").flat_map(|finding| finding["runIds"].as_array().unwrap().iter().map(|id| id.as_str().unwrap().to_string()).collect::<Vec<_>>()).collect();
    assert!(judged.contains("inverter-pos") && judged.contains("feed"), "{judged:?}");
}

fn daisy_chain(take_neg_from: &str, unequal: bool) -> Value {
    let link = if unequal { 1.0 } else { 0.5 };
    return json!({
        "parts": { "a": "electrical-eu/liontron-lx-150", "b": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [
            { "a": "a.b-pos", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-35", "m": 0.5 },
            { "a": "a.b-neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-35", "m": link },
            { "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 },
            { "a": "fan.neg", "b": format!("{take_neg_from}.b-neg"), "cable": "electrical-eu/h07v-k-1-5", "m": 1 }
        ],
        "joints": [["a.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
    });
}

/// Both poles taken from one end leaves one battery carrying more. Diagonally, each has the same way to go.
#[test]
fn a_parallel_bank_taken_off_at_one_end_is_flagged_and_diagonally_is_not() {
    let setup = setup();
    let same_end = analysis_of(&setup, &built(&setup, daisy_chain("a", false)));
    assert!(findings_of(&same_end, "elec-par-04").iter().any(|finding| finding["severity"] == "warning"), "{:?}", findings_of(&same_end, "elec-par-04"));
    let diagonal = analysis_of(&setup, &built(&setup, daisy_chain("b", false)));
    assert!(findings_of(&diagonal, "elec-par-04").is_empty(), "{:?}", findings_of(&diagonal, "elec-par-04"));
    // Diagonal in name only, with links of different lengths
    let uneven = analysis_of(&setup, &built(&setup, daisy_chain("b", true)));
    assert!(findings_of(&uneven, "elec-par-04").iter().any(|finding| finding["severity"] == "warning"));
    // A length nobody confirmed can't be compared
    let mut unknown = built(&setup, daisy_chain("b", false));
    for (_, run) in unknown["runs"].as_object_mut().unwrap() {
        run["length"] = json!({ "metres": null, "status": "drawn" });
    }
    let unknown = analysis_of(&setup, &unknown);
    assert!(findings_of(&unknown, "elec-par-04").iter().any(|finding| finding["severity"] == "not-verified"));
}

/// A part's side that states nothing about its fuse answers not verified, and never nothing at all
#[test]
fn a_side_with_no_maker_figure_answers_not_verified() {
    let setup = setup();
    let system = json!({
        "parts": { "st": "electrical-eu/efb-starter-battery-90", "bat": "electrical-eu/liontron-lx-150", "f1": "electrical-eu/mega-fuse-60a", "f2": "electrical-eu/mega-fuse-60a", "dc": "electrical-eu/victron-orion-tr-smart-12-12-30" },
        "runs": [
            { "id": "in", "a": "f1.b", "b": "dc.in-pos", "cable": "electrical-eu/h07v-k-10", "m": 2, "conditions": { "fuseDistance": 100 } }, { "a": "dc.in-neg", "b": "st.b-neg", "cable": "electrical-eu/h07v-k-10", "m": 2 },
            { "id": "out", "a": "dc.out-pos", "b": "f2.b", "cable": "electrical-eu/h07v-k-10", "m": 1.5, "conditions": { "fuseDistance": 100 } }, { "a": "dc.out-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-10", "m": 1.5 }
        ],
        "joints": [["st.b-pos", "f1.a"], ["bat.b-pos", "f2.a"]], "on": ["dc"], "conditions": surface()
    });
    // As if the output side stated nothing, whatever the catalog's part has by now
    let mut project = built(&setup, system);
    let part_id = project["placements"]["dc"]["partId"].as_str().unwrap().to_string();
    for port in project["parts"][&part_id]["definition"]["ports"].as_array_mut().unwrap() {
        if port["id"] == "out-pos" || port["id"] == "out-neg" {
            for name in ["fuseMin", "fuseMax", "recommendedFuse", "cableTable", "makerPair"] {
                port["facts"].as_object_mut().unwrap().remove(name);
            }
        }
    }
    let analysis = analysis_of(&setup, &project);
    let unverified = findings_of(&analysis, "size-f4").iter().any(|finding| finding["severity"] == "not-verified" && finding["runIds"].as_array().unwrap().iter().any(|run| run == "out"));
    assert!(unverified, "the output side states no fuse: {:?}", findings_of(&analysis, "size-f4"));
}

/// Rules that said nothing on any catalog system in the catalog suite, and why that isn't them waiting on a fact nothing can state.
/// A new rule that says nothing has to come here with its reason, or be made to answer.
const QUIET_UNTIL_THE_FAULT_IS_THERE: [(&str, &str); 26] = [
    ("water-eu.wat-note-01", "Reads notes on the board, which no suite system has. Its own pair builds them."),
    ("electrical-eu.elec-sup-01", "Speaks where what's on an output adds up above it, and the fault pairs build that"),
    ("electrical-eu.elec-fuse-07", "Only a charger output with no fuse on either pole answers it, and the fault pairs build that"),
    ("electrical-eu.elec-ser-04", "Speaks on a bank past a maker's largest number, far past any system here"),
    ("electrical-eu.elec-inv-02-largest", "Speaks on a bank past a device's largest, and silent where a part states none"),
    ("electrical-eu.elec-note-01", "Reads notes on the board, which no suite system has. Its own pairs build them."),
    ("electrical-eu.size-t2-t", "What it can't answer the hard limit's rule says for the family, and no catalog-suite system lies between target and limit"),
    ("electrical-eu.elec-alt-01", "Compares chargers with an alternator's rating, and the catalog suite's chargers come in under it"),
    ("electrical-eu.elec-earth-02", "Speaks on a bond thinner than the bank's fuse, which no catalog-suite system has"),
    ("electrical-eu.elec-mon-01", "Speaks on a device on a shunt's battery side, which no catalog-suite system has"),
    ("electrical-eu.elec-pv-05", "Speaks on a solar pole on the chassis, which no catalog-suite system has"),
    ("electrical-eu.size-f4-required", "Speaks on a fuse other than the one a maker allows, and the catalog suite's are right"),
    ("water-eu.wat-m-21", "Speaks on a one-way valve against the flow, which no catalog-suite system has"),
    ("gas-diesel.diesel-pump", "Speaks on a heater with no fuel pump, which no catalog-suite system has"),
    ("electrical-eu.elec-load-01", "Compares a load's current with its power over its voltage, and only speaks when the two disagree"),
    ("electrical-eu.elec-par-03", "Compares cables doubled between the same two points, and has nothing to say with none doubled unevenly"),
    ("electrical-eu.elec-reversed-polarity-pv", "Speaks on a reversed solar input, which no catalog-suite system has"),
    ("electrical-eu.elec-ser-02", "Tapping a midpoint on a battery that doesn't forbid it, and the only tapped batteries here do forbid it, which elec-ser-02-forbidden answers"),
    ("electrical-eu.elec-lfp-01", "Speaks on a lithium battery that states it has no low-temperature protection, or states nothing. Every one here states it has."),
    ("electrical-eu.elec-std-pv-mb-3", "A panel cable stating the right standard is a pass, and one stating none answers not verified"),
    ("electrical-eu.elec-std-vac", "Speaks only above 230 V"),
    ("water-eu.wat-m-04", "About submersible pumps, which no catalog-suite system has. A boiler stating nothing answers not verified."),
    ("water-eu.wat-m-05", "As wat-m-04"),
    ("electrical-eu.elec-std-rcd-residual", "Compares an RCD's stated trip current with 30 mA, and every catalog-suite RCD states 30 mA"),
    ("water-eu.wat-m-22", "Speaks on an accumulator on what a pump draws from, which no catalog-suite system has"),
    ("water-eu.wat-m-23", "Speaks on a safety drain into a tank or a waste line, which no catalog-suite system has"),
];

/// No rule waits forever: each one answers somewhere, and on real parts each answers or has its reason written down
#[test]
fn every_rule_answers_somewhere_and_on_real_parts_or_says_why_not() {
    let setup = setup();
    let mut on_real_parts: BTreeSet<String> = BTreeSet::new();
    let mut anywhere: BTreeSet<String> = BTreeSet::new();
    for (id, _, project) in &setup.systems {
        for answer in answers(project, &setup.packs).unwrap() {
            if id.starts_with("catalog/") {
                on_real_parts.insert(answer.rule.clone());
            }
            anywhere.insert(answer.rule);
        }
    }
    let mut silent = Vec::new();
    let mut never = Vec::new();
    for pack in &setup.packs {
        for rule in &pack.rules {
            let id = rule.id.as_str();
            if rule.check_type == "not-covered" || rule.check_type == "cable-sizing" {
                continue;
            }
            if !on_real_parts.contains(id) && !QUIET_UNTIL_THE_FAULT_IS_THERE.iter().any(|(listed, _)| *listed == id) {
                silent.push(format!("{id} ({})", rule.check_type));
            }
            // Its own test below builds what it compares
            if !anywhere.contains(id) && id != "electrical-eu.elec-load-01" && !QUIET_UNTIL_THE_FAULT_IS_THERE.iter().any(|(listed, _)| *listed == id) {
                never.push(format!("{id} ({})", rule.check_type));
            }
        }
    }
    assert!(silent.is_empty(), "{} rules say nothing on any catalog system, with no reason given:\n{}", silent.len(), silent.join("\n"));
    assert!(never.is_empty(), "{} rules say nothing on any system at all:\n{}", never.len(), never.join("\n"));
}

/// A load's current and its power over its voltage have to roughly agree
#[test]
fn a_load_whose_figures_disagree_says_so() {
    let setup = setup();
    let mut project = built(&setup, fused_load("mega-fuse-60a", "a", "b", "liontron-lx-150"));
    let part_id = project["placements"]["fan"]["partId"].as_str().unwrap().to_string();
    let facts = &mut project["parts"][&part_id]["definition"]["behaviours"][0]["facts"];
    facts["ratedCurrent"] = json!({ "value": 10, "unit": "A", "source": null });
    facts["ratedPower"] = json!({ "value": 12, "unit": "W", "source": null });
    facts["nominalVoltage"] = json!({ "value": 12, "unit": "V", "source": null });
    assert!(!findings_of(&analysis_of(&setup, &project), "elec-load-01").is_empty());
}

fn with_heights(project: &mut Value, height: f64) {
    for (_, part) in project["parts"].as_object_mut().unwrap() {
        for port in part["definition"]["ports"].as_array_mut().into_iter().flatten() {
            if port["kind"] == "water" {
                port["facts"]["heightAboveReference"] = json!({ "value": height, "unit": "mm", "source": null });
            }
        }
    }
}

/// Every section holding water can drain, a fresh tank included, and heights nobody entered answer not verified
#[test]
fn a_fresh_tank_with_no_way_to_empty_is_said_and_unknown_heights_are_not_a_pass() {
    let setup = setup();
    let system = json!({
        "parts": { "tank": "water-eu/water-tank-107l", "pump": "water-eu/shurflo-4009-101-b32", "tap": "water-eu/comet-novo" },
        "runs": [{ "a": "tank.pickup", "b": "pump.in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "pump.out", "b": "tap.cold-in", "cable": "water-eu/barb-hose-10", "m": 2 }],
        "joints": [], "on": ["pump"], "open": []
    });
    let mut project = built(&setup, system);
    // No drain anywhere needs no height to say
    assert!(found_on(&analysis_of(&setup, &project), "wat-p-06", "info", "tank"));
    with_heights(&mut project, 100.0);
    assert!(found_on(&analysis_of(&setup, &project), "wat-p-06", "warning", "tank"), "{:?}", findings_of(&analysis_of(&setup, &project), "wat-p-06"));
}

/// Heated water needs a way out: a stated relief, a drain, or a tank. A shut-off can be closed like a tap, so it isn't one.
#[test]
fn a_boiler_answers_on_its_relief_path() {
    let setup = setup();
    let line = |boiler: &str, valve: &str| -> Value {
        return json!({
            "parts": { "tank": "water-eu/reimo-61199-fresh-80", "v": format!("water-eu/{valve}"), "boiler": boiler, "tap": "water-eu/comet-lucca" },
            "runs": [{ "a": "tank.drain", "b": "v.a", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "v.b", "b": "boiler.cold-in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "boiler.hot-out", "b": "tap.hot-in", "cable": "water-eu/barb-hose-10", "m": 1 }],
            "joints": [], "on": [], "open": []
        });
    };
    // Behind a shut-off, what the boiler itself has decides, and nobody says
    let closed = analysis_of(&setup, &built(&setup, line("gas-diesel/truma-therme", "ball-valve-pex-a")));
    assert!(found_on(&closed, "wat-p-07", "not-verified", "boiler"), "{:?}", findings_of(&closed, "wat-p-07"));
    // A stated relief pressure says it has one, and that's an answer
    let relieved = analysis_of(&setup, &built(&setup, line("gas-diesel/truma-boiler-gas-electric", "ball-valve-pex-a")));
    assert!(findings_of(&relieved, "wat-p-07").is_empty(), "{:?}", findings_of(&relieved, "wat-p-07"));
}

fn with_fuse_facts(project: &mut Value, placement: &str, facts: Value) {
    let part_id = project["placements"][placement]["partId"].as_str().unwrap().to_string();
    for (name, fact) in facts.as_object().unwrap() {
        project["parts"][&part_id]["definition"]["behaviours"][0]["facts"][name] = fact.clone();
    }
}

/// A part stating only its family is judged by that family's table, whoever made it, and that alone can't be a found
/// problem. The same part stating the figure itself can.
#[test]
fn a_figure_from_a_family_table_is_labelled_and_decides_nothing_alone() {
    let setup = setup();
    // A long thin cable on a large fuse fails every fuse test: 150 A MEGA on 2.5 mm2 of 24 V, over 5 m
    let bank = json!({
        "parts": { "a": "electrical-eu/victron-agm-deep-cycle-12-110", "b": "electrical-eu/victron-agm-deep-cycle-12-110", "c": "electrical-eu/victron-agm-deep-cycle-12-110", "d": "electrical-eu/victron-agm-deep-cycle-12-110", "e": "electrical-eu/victron-agm-deep-cycle-12-110", "f": "electrical-eu/mega-fuse-150a", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [
            { "a": "a.b-neg", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-35", "m": 0.3 }, { "a": "b.b-neg", "b": "c.b-pos", "cable": "electrical-eu/h07v-k-35", "m": 0.3 }, { "a": "c.b-neg", "b": "d.b-pos", "cable": "electrical-eu/h07v-k-35", "m": 0.3 }, { "a": "d.b-neg", "b": "e.b-pos", "cable": "electrical-eu/h07v-k-35", "m": 0.3 },
            { "id": "pos", "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-2-5", "m": 30, "conditions": { "fuseDistance": 100 } }, { "id": "neg", "a": "fan.neg", "b": "e.b-neg", "cable": "electrical-eu/h07v-k-2-5", "m": 30 }
        ],
        "joints": [["a.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
    });
    // The part as if it stated only its rating and its family, whatever the catalog's has by now
    let mut generic = built(&setup, bank);
    let fuse_part = generic["placements"]["f"]["partId"].as_str().unwrap().to_string();
    for name in ["i2t", "m5", "k2", "maxVoltage", "interruptRating", "isShortCircuitOnly"] {
        generic["parts"][&fuse_part]["definition"]["behaviours"][0]["facts"].as_object_mut().unwrap().remove(name);
    }
    let analysis = analysis_of(&setup, &generic);
    // Neither is stated, so what's typical can't say the cable is at fault for these
    for rule in ["size-t4", "size-t4b", "elec-fuse-02"] {
        let found = findings_of(&analysis, rule);
        assert!(found.iter().all(|finding| finding["severity"] == "not-verified"), "{rule}: {found:?}");
        assert!(found.iter().any(|finding| finding["working"]["assumptions"].as_array().unwrap().iter().any(|text| text.as_str().unwrap().contains("typical for") && text.as_str().unwrap().contains("Littelfuse"))), "{rule} names no source: {found:?}");
    }
    // The maker's figures on the part make them findings
    let mut brand = generic.clone();
    with_fuse_facts(&mut brand, "f", json!({ "i2t": { "value": 500000, "unit": "A2s", "source": null }, "m5": { "value": 3.5, "unit": null, "source": null }, "maxVoltage": { "value": 32, "unit": "V", "source": null }, "k2": { "value": 1.35, "unit": null, "source": null } }));
    let analysis = analysis_of(&setup, &brand);
    for rule in ["size-t4", "size-t4b", "elec-fuse-02"] {
        let found = findings_of(&analysis, rule);
        assert!(found.iter().any(|finding| finding["severity"] == "warning" || finding["severity"] == "error"), "{rule}: {found:?}");
    }
}

fn two_in_a_bank(first: &str, second: &str, wiring: &str) -> Value {
    let links = if wiring == "parallel" {
        json!([{ "a": "a.b-pos", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "a.b-neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "fan.neg", "b": "a.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }])
    } else {
        json!([{ "a": "a.b-neg", "b": "b.b-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "a": "fan.neg", "b": "b.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }])
    };
    let mut runs = links.as_array().unwrap().clone();
    runs.push(json!({ "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }));
    return json!({
        "parts": { "a": format!("electrical-eu/{first}"), "b": format!("electrical-eu/{second}"), "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": runs, "joints": [["a.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
    });
}

/// Both stated and different is a warning, in parallel or in series. One unknown isn't a pass. The same chemistry has nothing to say.
#[test]
fn a_bank_of_mixed_chemistries_is_said_and_an_unknown_one_is_not_a_pass() {
    let setup = setup();
    for wiring in ["parallel", "series"] {
        let mixed = analysis_of(&setup, &built(&setup, two_in_a_bank("victron-agm-deep-cycle-12-110", "liontron-lx-150", wiring)));
        let found = findings_of(&mixed, "elec-bank-chemistry");
        assert_eq!(found.len(), 1, "{wiring}: {found:?}");
        assert_eq!(found[0]["severity"], "warning");
        assert_eq!(found[0]["placementIds"], json!(["a", "b"]));

        let same = analysis_of(&setup, &built(&setup, two_in_a_bank("victron-agm-deep-cycle-12-110", "victron-agm-super-cycle-12-100", wiring)));
        assert!(findings_of(&same, "elec-bank-chemistry").is_empty(), "{wiring}");

        let mut unknown = built(&setup, two_in_a_bank("victron-agm-deep-cycle-12-110", "liontron-lx-150", wiring));
        let part_id = unknown["placements"]["b"]["partId"].as_str().unwrap().to_string();
        unknown["parts"][&part_id]["definition"]["behaviours"][0]["facts"].as_object_mut().unwrap().remove("chemistry");
        let unknown = analysis_of(&setup, &unknown);
        let found = findings_of(&unknown, "elec-bank-chemistry");
        assert_eq!(found.len(), 1, "{wiring}: {found:?}");
        assert_eq!(found[0]["severity"], "not-verified");
        assert_eq!(found[0]["placementIds"], json!(["b"]));
    }
    // A starter and a house battery sharing only a negative aren't one bank
    let common_ground = json!({
        "parts": { "st": "electrical-eu/efb-starter-battery-90", "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "a": "st.b-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }, { "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-1-5", "m": 1 }],
        "joints": [["bat.b-pos", "f.a"]], "on": ["fan"], "conditions": surface()
    });
    assert!(findings_of(&analysis_of(&setup, &built(&setup, common_ground)), "elec-bank-chemistry").is_empty());

    // A lone battery has nothing to compare, stated or not
    let mut lone = built(&setup, fused_load("mega-fuse-60a", "a", "b", "liontron-lx-150"));
    let part_id = lone["placements"]["bat"]["partId"].as_str().unwrap().to_string();
    lone["parts"][&part_id]["definition"]["behaviours"][0]["facts"].as_object_mut().unwrap().remove("chemistry");
    assert!(findings_of(&analysis_of(&setup, &lone), "elec-bank-chemistry").is_empty());
}

/// A row that gathers several says what's missing, and what would answer it in one press
#[test]
fn a_gathered_row_keeps_what_is_missing_and_its_answer() {
    let setup = setup();
    // Thin cable and a large fuse with no conditions stated: every failure rests on them
    let mut project = built(&setup, json!({
        "parts": { "bat": "electrical-eu/liontron-lx-150", "f": "electrical-eu/mega-fuse-60a", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": [{ "id": "pos", "a": "f.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-10", "m": 2 }, { "id": "neg", "a": "fan.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-10", "m": 2 }],
        "joints": [["bat.b-pos", "f.a"]], "on": ["fan"]
    }));
    let analysis = analysis_of(&setup, &project);
    let gathered = findings_of(&analysis, "size-t3-a");
    let row = gathered.iter().find(|finding| finding["severity"] == "not-verified").unwrap();
    let asks: Vec<&str> = row["missing"].as_array().unwrap().iter().filter_map(|missing| missing["ask"].as_str()).collect();
    assert!(asks.contains(&"condition:installation"), "{row}");
    assert!(row["missing"].as_array().unwrap().iter().any(|missing| missing["runIds"].as_array().unwrap().iter().any(|run| run == "pos")), "{row}");
    // The press that takes a thicker cable stays on the row, for every cable on it
    let setters = row["fix"]["commands"].as_array().unwrap().iter().filter(|command| command["name"] == "run.setMaterial").count();
    assert_eq!(setters, row["runIds"].as_array().unwrap().len(), "{row}");

    // Lengths nobody confirmed gather on one row, every connection on it, with the answer that settles them
    for (_, run) in project["runs"].as_object_mut().unwrap() {
        run["length"] = json!({ "metres": null, "status": "drawn" });
    }
    let analysis = analysis_of(&setup, &project);
    let lengths = findings_of(&analysis, "core.run-length-unknown");
    assert_eq!(lengths.len(), 1);
    assert_eq!(lengths[0]["missing"][0]["ask"], "length");
    assert_eq!(lengths[0]["missing"][0]["runIds"].as_array().unwrap().len(), 2);
}

/// One thing to answer reads once: no not-verified sentence twice from one rule in one system
/// What's most dangerous comes first in every system, and a row holds what repeats with nothing lost
#[test]
fn findings_come_most_dangerous_first_and_rows_hold_each_one_once() {
    const DANGERS: [&str; 5] = ["harm", "damage", "failure", "wear", "advice"];
    let stage = |severity: &str| match severity {
        "error" | "warning" => 0,
        "not-verified" => 1,
        _ => 2,
    };
    let setup = setup();
    let mut problems = Vec::new();
    for (id, _, project) in &setup.systems {
        let analysis = analysis_of(&setup, project);
        let findings = analysis["findings"].as_array().unwrap();
        // Where to start stands where the worst it causes does, so what causes nothing is what's ordered here
        let causes: BTreeSet<&str> = findings.iter().filter_map(|finding| finding["consequenceOf"].as_str()).collect();
        let order: Vec<(i32, usize)> = findings.iter().filter(|finding| !causes.contains(finding["instanceKey"].as_str().unwrap())).map(|finding| (stage(finding["severity"].as_str().unwrap()), DANGERS.iter().position(|danger| finding["danger"] == *danger).unwrap())).collect();
        if order.windows(2).any(|pair| pair[0] > pair[1]) {
            problems.push(format!("{id}: out of order {order:?}"));
        }
        let open: BTreeSet<&str> = findings.iter().filter(|finding| finding["isDismissed"] == false).map(|finding| finding["instanceKey"].as_str().unwrap()).collect();
        let in_rows: BTreeSet<&str> = analysis["rows"].as_array().unwrap().iter().flat_map(|row| row["instanceKeys"].as_array().unwrap().iter().map(|key| key.as_str().unwrap())).collect();
        if in_rows != open {
            problems.push(format!("{id}: rows hold {} of {} open", in_rows.len(), open.len()));
        }
    }
    assert!(problems.is_empty(), "{} systems:\n{}", problems.len(), problems.join("\n"));
}

#[test]
fn a_not_verified_sentence_appears_once() {
    let setup = setup();
    let mut problems = Vec::new();
    for (id, _, project) in &setup.systems {
        let analysis = analysis_of(&setup, project);
        let mut seen: BTreeMap<(String, String), usize> = BTreeMap::new();
        for finding in analysis["findings"].as_array().unwrap().iter().filter(|finding| finding["severity"] == "not-verified") {
            *seen.entry((finding["ruleId"].as_str().unwrap().to_string(), finding["summary"].as_str().unwrap().to_string())).or_default() += 1;
        }
        for ((rule, sentence), count) in seen {
            if count > 1 {
                problems.push(format!("{id}: {rule} says {count} times: {sentence}"));
            }
        }
    }
    assert!(problems.is_empty(), "{} repeats:\n{}", problems.len(), problems.join("\n"));
}

/// A number that changes when a fact goes missing rested on something standing in for it, and has to say what
#[test]
fn a_finding_resting_on_an_assumption_names_it() {
    let setup = setup();
    let mut tried: BTreeSet<(String, String, Option<usize>, Option<usize>)> = BTreeSet::new();
    let mut problems: BTreeMap<String, String> = BTreeMap::new();
    // To three places, as solving differently leaves noise far below that
    let working_of = |finding: &Value| format!("{} {:.3}", finding["working"]["formula"], finding["working"]["deciding"]["value"].as_f64().unwrap_or(0.0));
    for (id, _, project) in &setup.systems {
        let before = analysis_of(&setup, project);
        let by_key: BTreeMap<&str, &Value> = before["findings"].as_array().unwrap().iter().map(|finding| (finding["instanceKey"].as_str().unwrap(), finding)).collect();
        for (part_id, name, behaviour, port) in removable_facts(project) {
            if !tried.insert((part_id.clone(), name.clone(), behaviour, port)) {
                continue;
            }
            let changed = without_fact(project, &part_id, &name, behaviour, port);
            let Ok(parsed) = yadori_core::parse_project(&changed.to_string()) else {
                continue;
            };
            let after = serde_json::to_value(analyze(&parsed, &setup.packs)).unwrap();
            // A part's power over its lowest voltage takes over from a stated current, and those are facts as well
            if name == "maxInputCurrent" || name == "maxPower" {
                continue;
            }
            for finding in after["findings"].as_array().unwrap().iter().filter(|finding| finding["severity"] == "error" || finding["severity"] == "warning") {
                let Some(old) = by_key.get(finding["instanceKey"].as_str().unwrap()) else {
                    continue;
                };
                if working_of(old) != working_of(finding) && finding["working"]["assumptions"] == old["working"]["assumptions"] {
                    problems.entry(format!("{} without {name} moves {}", part_id, finding["ruleId"].as_str().unwrap())).or_insert_with(|| format!("{id}: {} to {}", working_of(old), working_of(finding)));
                }
            }
        }
    }
    let lines: Vec<String> = problems.iter().map(|(what, line)| format!("{what}: {line}")).collect();
    assert!(lines.is_empty(), "{} findings moved with no assumption named:\n{}", lines.len(), lines.join("\n"));
}

/// Bonding the neutral to the chassis joins mains and DC into one network, and that changes no DC or mains answer
#[test]
fn a_neutral_bond_changes_no_answer_about_the_dc_side() {
    let setup = setup();
    let mut problems = Vec::new();
    for (id, _, project) in setup.systems.iter().filter(|(id, _, _)| id.starts_with("catalog/")) {
        // Systems with a chassis point, whose DC negative is bonded too, and something on the AC side
        let placements = project["placements"].as_object().unwrap();
        let part_of = |placement: &str| &project["parts"][project["placements"][placement]["partId"].as_str().unwrap()]["definition"];
        let chassis = placements.keys().find(|placement| part_of(placement)["behaviours"].as_array().is_some_and(|list| list.iter().any(|behaviour| behaviour["type"] == "chassis")));
        let neutral = placements.keys().find_map(|placement| part_of(placement)["ports"].as_array().and_then(|ports| ports.iter().find(|port| port["facts"]["polarity"]["value"] == "neutral" && part_of(placement)["behaviours"].as_array().is_some_and(|list| list.iter().any(|behaviour| behaviour["type"] == "inverter-charger"))).map(|port| (placement.clone(), port["id"].clone()))));
        let battery = placements.keys().find_map(|placement| part_of(placement)["ports"].as_array().and_then(|ports| ports.iter().find(|port| port["facts"]["polarity"]["value"] == "negative" && part_of(placement)["behaviours"].as_array().is_some_and(|list| list.iter().any(|behaviour| behaviour["type"] == "battery"))).map(|port| (placement.clone(), port["id"].clone()))));
        let (Some(chassis), Some((neutral_at, neutral_port)), Some((battery_at, battery_port))) = (chassis, neutral, battery) else {
            continue;
        };
        let mut bonded_dc = project.clone();
        bonded_dc["joints"]["test-dc"] = json!({ "a": { "placementId": battery_at, "portId": battery_port }, "b": { "placementId": chassis, "portId": "bolt" } });
        let mut bonded_both = bonded_dc.clone();
        bonded_both["joints"]["test-n"] = json!({ "a": { "placementId": neutral_at, "portId": neutral_port }, "b": { "placementId": chassis, "portId": "bolt" } });
        let (Ok(before), Ok(after)) = (answers(&bonded_dc, &setup.packs), answers(&bonded_both, &setup.packs)) else {
            continue;
        };
        let keep = |list: Vec<Answer>| -> Vec<Answer> { list.into_iter().filter(is_problem).filter(|answer| !answer.rule.contains("elec-std-pe")).collect() };
        let lines = difference(&keep(before), &keep(after));
        if !lines.is_empty() {
            problems.push(format!("{id}:\n{}", lines.join("\n")));
        }
    }
    assert!(problems.is_empty(), "{} systems change with a neutral bond:\n{}", problems.len(), problems.join("\n"));
}

/// A filler into a tank open to the air is the air gap a mains feed asks for. Straight into a boiler it isn't.
#[test]
fn a_mains_inlet_reaches_what_it_feeds_from_its_outlet_and_stops_at_a_vented_tank() {
    let setup = setup();
    let direct = json!({
        "parts": { "in": "water-eu/water-filler-inlet", "boiler": "gas-diesel/truma-therme", "tap": "water-eu/comet-lucca" },
        "runs": [{ "a": "in.out", "b": "boiler.cold-in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "boiler.hot-out", "b": "tap.hot-in", "cable": "water-eu/barb-hose-10", "m": 1 }],
        "joints": [], "on": [], "open": []
    });
    let direct = analysis_of(&setup, &built(&setup, direct));
    assert!(findings_of(&direct, "wat-m-02").iter().any(|finding| finding["severity"] == "error"));
    assert!(findings_of(&direct, "wat-s-02").iter().any(|finding| finding["severity"] == "warning"));
    assert!(findings_of(&direct, "wat-m-01").iter().any(|finding| finding["severity"] == "not-verified"), "an unknown supply pressure isn't a pass");

    let through_tank = json!({
        "parts": { "in": "water-eu/water-filler-inlet", "tank": "water-eu/reimo-61199-fresh-80", "pump": "water-eu/shurflo-4009-101-b32", "tap": "water-eu/comet-novo" },
        "runs": [{ "a": "in.out", "b": "tank.fill", "cable": "water-eu/filler-hose-40", "m": 1 }, { "a": "tank.drain", "b": "pump.in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "pump.out", "b": "tap.cold-in", "cable": "water-eu/barb-hose-10", "m": 2 }],
        "joints": [], "on": ["pump"], "open": []
    });
    let through_tank = analysis_of(&setup, &built(&setup, through_tank));
    assert!(findings_of(&through_tank, "wat-s-02").is_empty(), "{:?}", findings_of(&through_tank, "wat-s-02"));
    assert!(findings_of(&through_tank, "wat-m-17").iter().all(|finding| finding["severity"] != "warning"));

    // A tank nobody says is vented can't be counted on, and isn't taken to be closed either
    let unknown_tank = json!({
        "parts": { "in": "water-eu/water-filler-inlet", "tank": "water-eu/reimo-61059-fresh-112", "pump": "water-eu/shurflo-4009-101-b32", "tap": "water-eu/comet-novo" },
        "runs": [{ "a": "in.out", "b": "tank.fill", "cable": "water-eu/filler-hose-40", "m": 1 }, { "a": "tank.drain", "b": "pump.in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "a": "pump.out", "b": "tap.cold-in", "cable": "water-eu/barb-hose-10", "m": 2 }],
        "joints": [], "on": ["pump"], "open": []
    });
    let unknown_tank = analysis_of(&setup, &built(&setup, unknown_tank));
    assert!(findings_of(&unknown_tank, "wat-s-02").iter().all(|finding| finding["severity"] == "not-verified"));
    assert!(!findings_of(&unknown_tank, "wat-s-02").is_empty());
}

/// A bank, a fused main and a busbar each side, with `fuse` and `joints` to put a load on
fn van(parts: Value, runs: Value, joints: Value, on: Value) -> Value {
    let mut all_parts = json!({ "bat": "electrical-eu/liontron-lx-200", "gnd": "electrical-eu/chassis-ground-point", "mf": "electrical-eu/littelfuse-mega-150a", "pb": "electrical-eu/busbar-red-6-stud", "nb": "electrical-eu/victron-busbar-250a-4p", "fr": "electrical-eu/kissmann-kb-43", "f-fr": "electrical-eu/littelfuse-ato-10a" });
    all_parts.as_object_mut().unwrap().extend(parts.as_object().unwrap().clone());
    let mut all_runs = vec![
        json!({ "id": "rbf", "a": "bat.b-pos", "b": "mf.a", "cable": "electrical-eu/h07v-k-50", "m": 0.15 }),
        json!({ "id": "rsb", "a": "mf.b", "b": "pb.t1", "cable": "electrical-eu/h07v-k-50", "m": 0.3 }),
        json!({ "id": "rbond", "a": "nb.t2", "b": "gnd.bolt", "cable": "electrical-eu/h07v-k-50", "m": 0.4 }),
        json!({ "id": "r-fr-pos", "a": "f-fr.b", "b": "fr.pos", "cable": "electrical-eu/h07v-k-2-5", "m": 3 }),
    ];
    all_runs.extend(runs.as_array().unwrap().iter().cloned());
    let mut all_joints = vec![json!(["pb.t2", "f-fr.a"])];
    all_joints.extend(joints.as_array().unwrap().iter().cloned());
    return json!({ "parts": all_parts, "runs": all_runs, "joints": all_joints, "on": on, "conditions": surface() });
}

fn fridge_return_and_main() -> Value {
    return json!([{ "id": "rneg", "a": "bat.b-neg", "b": "nb.t1", "cable": "electrical-eu/h07v-k-50", "m": 0.5 }, { "id": "r-fr-neg", "a": "fr.neg", "b": "nb.t3", "cable": "electrical-eu/h07v-k-2-5", "m": 3 }]);
}

fn merged(a: Value, b: Value) -> Value {
    let mut list = a.as_array().unwrap().clone();
    list.extend(b.as_array().unwrap().iter().cloned());
    return Value::Array(list);
}

/// One part that runs on two voltages reads the figure for the one it's on, and neither alarm nor half its current on it
#[test]
fn a_part_stating_its_current_per_voltage_reads_the_one_it_is_on() {
    let setup = setup();
    let analysis = analysis_of(&setup, &built(&setup, van(json!({}), fridge_return_and_main(), json!([]), json!(["fr"]))));
    assert!(findings_of(&analysis, "elec-device-voltage").iter().all(|finding| finding["severity"] != "error"));
    let current = analysis["flows"]["runs"].as_array().unwrap().iter().find(|reading| reading["runId"] == "r-fr-pos" && reading["name"] == "current").unwrap()["value"]["value"].as_f64().unwrap();
    assert!((current - 3.33).abs() < 0.01, "{current}");
}

/// Fuses at the far end of a cable from the battery leave that cable with nothing, and fuses bolted to the terminal don't
#[test]
fn a_cable_shared_out_to_several_fuses_asks_for_a_main_fuse() {
    let setup = setup();
    let parts = json!({ "f2": "electrical-eu/littelfuse-ato-10a", "sw": "electrical-eu/victron-battery-switch-275", "mf": "electrical-eu/victron-busbar-150a-4p" });
    let runs = merged(fridge_return_and_main(), json!([]));
    let shared = json!({ "parts": { "bat": "electrical-eu/liontron-lx-200", "gnd": "electrical-eu/chassis-ground-point", "pb": "electrical-eu/busbar-red-6-stud", "nb": "electrical-eu/victron-busbar-250a-4p", "fr": "electrical-eu/kissmann-kb-43", "f-fr": "electrical-eu/littelfuse-ato-10a", "f2": "electrical-eu/littelfuse-ato-10a", "fan": "electrical-eu/maxxair-maxxfan" },
        "runs": merged(runs.clone(), json!([{ "id": "rbf", "a": "bat.b-pos", "b": "pb.t1", "cable": "electrical-eu/h07v-k-50", "m": 0.3 }, { "id": "rbond", "a": "nb.t2", "b": "gnd.bolt", "cable": "electrical-eu/h07v-k-50", "m": 0.4 }, { "id": "r-fr-pos", "a": "f-fr.b", "b": "fr.pos", "cable": "electrical-eu/h07v-k-2-5", "m": 3 }, { "id": "r-fan", "a": "f2.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-2-5", "m": 3 }, { "id": "r-fan-neg", "a": "fan.neg", "b": "nb.t4", "cable": "electrical-eu/h07v-k-2-5", "m": 3 }])),
        "joints": [["pb.t2", "f-fr.a"], ["pb.t3", "f2.a"]], "on": [], "conditions": surface() });
    assert!(found_on(&analysis_of(&setup, &built(&setup, shared)), "elec-fuse-06", "warning", "bat"));
    let _ = parts;
    let with_main = van(json!({}), fridge_return_and_main(), json!([]), json!([]));
    assert!(findings_of(&analysis_of(&setup, &built(&setup, with_main)), "elec-fuse-06").is_empty());
}

/// The distance on the cable between battery and fuse is what's read, and a confirmed length answers it too
#[test]
fn the_fuse_distance_is_read_on_the_cable_to_the_fuse() {
    let setup = setup();
    let far = |conditions: Value, metres: f64| -> Value {
        let mut system = van(json!({}), fridge_return_and_main(), json!([]), json!([]));
        system["runs"][0]["m"] = json!(metres);
        system["runs"][0]["conditions"] = conditions;
        return system;
    };
    let stated = analysis_of(&setup, &built(&setup, far(json!({ "fuseDistance": 2000, "installation": "on-surface", "ambient": 30, "circuitsInRoute": 1 }), 0.15)));
    assert!(findings_of(&stated, "size-f5").iter().any(|finding| finding["severity"] == "warning" && finding["runIds"][0] == "rbf"));
    let measured = analysis_of(&setup, &built(&setup, far(json!({ "installation": "on-surface", "ambient": 30, "circuitsInRoute": 1 }), 2.0)));
    assert!(findings_of(&measured, "size-f5").iter().any(|finding| finding["severity"] == "warning" && finding["runIds"][0] == "rbf"));
    let close = analysis_of(&setup, &built(&setup, far(json!({ "installation": "on-surface", "ambient": 30, "circuitsInRoute": 1 }), 0.15)));
    assert!(findings_of(&close, "size-f5").is_empty(), "{:?}", findings_of(&close, "size-f5"));
}

fn floating_inverter(inverter: &str, extra: Value) -> Value {
    return van(
        json!({ "inv": inverter, "f-inv": "electrical-eu/littelfuse-mega-100a", "rcd": "electrical-eu/abb-f202-a-40-30", "mcb": "electrical-eu/abb-s201-c10", "iso": "water-eu/isotemp-slim-15" }),
        merged(merged(fridge_return_and_main(), json!([{ "id": "r-inv-pos", "a": "f-inv.b", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-25", "m": 1.2 }, { "id": "r-inv-neg", "a": "inv.dc-neg", "b": "nb.t4", "cable": "electrical-eu/h07v-k-25", "m": 1.2 }, { "id": "r-ac", "a": "inv.ac-out-l", "b": "rcd.l-in", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 1, "also": [["inv.ac-out-n", "rcd.n-in"]] }, { "id": "r-load", "a": "mcb.out-l", "b": "iso.mains-l", "cable": "electrical-eu/ac-cable-3g-2-5", "m": 2, "also": [["rcd.n-out", "iso.mains-n"]] }])), extra),
        json!([["pb.t3", "f-inv.a"], ["rcd.l-out", "mcb.in-l"]]),
        json!(["inv", "iso"]),
    );
}

/// An RCD can't trip on a floating output, and a link on the drawing or inside the inverter is what answers it
#[test]
fn an_rcd_on_a_floating_inverter_needs_a_neutral_earth_link() {
    let setup = setup();
    let phoenix = "electrical-eu/victron-phoenix-12-800";
    assert!(found_on(&analysis_of(&setup, &built(&setup, floating_inverter(phoenix, json!([])))), "elec-inv-07", "error", "inv"));
    let linked = floating_inverter(phoenix, json!([{ "id": "r-npe", "a": "inv.ac-out-n", "b": "gnd.bolt", "cable": "electrical-eu/h07v-k-2-5", "m": 0.5 }]));
    assert!(findings_of(&analysis_of(&setup, &built(&setup, linked)), "elec-inv-07").is_empty());
    // A part that links them itself answers it, and one that doesn't say can't be taken either way
    let smart = "electrical-eu/victron-inverter-smart-12-1600";
    let mut project = built(&setup, floating_inverter(smart, json!([])));
    assert!(findings_of(&analysis_of(&setup, &project), "elec-inv-07").is_empty());
    project["parts"][smart]["definition"]["behaviours"][0]["facts"].as_object_mut().unwrap().remove("hasNeutralEarthLink");
    let unstated = analysis_of(&setup, &project);
    assert!(findings_of(&unstated, "elec-inv-07").iter().all(|finding| finding["severity"] == "not-verified"));
    assert!(!findings_of(&unstated, "elec-inv-07").is_empty());
}

/// A pole of the solar side on the chassis is found, on either pole
#[test]
fn a_solar_pole_on_the_chassis_is_found() {
    let setup = setup();
    let system = |extra: Value| van(
        json!({ "mppt": "electrical-eu/victron-smartsolar-100-30", "pv": "electrical-eu/solar-panel-200w-24v", "f-m": "electrical-eu/littelfuse-midi-40a" }),
        merged(merged(fridge_return_and_main(), json!([{ "id": "r-m", "a": "mppt.bat-pos", "b": "f-m.b", "cable": "electrical-eu/h07v-k-6", "m": 1 }, { "id": "r-mn", "a": "mppt.bat-neg", "b": "nb.t4", "cable": "electrical-eu/h07v-k-6", "m": 1 }, { "id": "r-pp", "a": "pv.pos", "b": "mppt.pv-pos", "cable": "electrical-eu/solar-cable-6", "m": 3 }, { "id": "r-pn", "a": "pv.neg", "b": "mppt.pv-neg", "cable": "electrical-eu/solar-cable-6", "m": 3 }])), extra),
        json!([["pb.t3", "f-m.a"]]),
        json!(["pv", "mppt"]),
    );
    assert!(findings_of(&analysis_of(&setup, &built(&setup, system(json!([])))), "elec-pv-05").is_empty());
    let grounded = system(json!([{ "id": "r-g", "a": "mppt.pv-neg", "b": "gnd.bolt", "cable": "electrical-eu/h07v-k-6", "m": 2 }]));
    assert!(found_on(&analysis_of(&setup, &built(&setup, grounded)), "elec-pv-05", "warning", "mppt"));
}

/// What's on a shunt's battery side isn't counted. The vehicle's battery on a common ground doesn't make the load side that.
#[test]
fn a_load_on_the_battery_side_of_a_shunt_is_found() {
    let setup = setup();
    let parts = json!({ "sh": "electrical-eu/victron-smartshunt-500" });
    let through = van(parts.clone(), json!([{ "id": "rneg", "a": "bat.b-neg", "b": "sh.battery", "cable": "electrical-eu/h07v-k-50", "m": 0.3 }, { "id": "rsh", "a": "sh.load", "b": "nb.t1", "cable": "electrical-eu/h07v-k-50", "m": 0.3 }, { "id": "r-fr-neg", "a": "fr.neg", "b": "nb.t3", "cable": "electrical-eu/h07v-k-2-5", "m": 3 }]), json!([]), json!(["fr"]));
    assert!(findings_of(&analysis_of(&setup, &built(&setup, through)), "elec-mon-01").is_empty());
    let bypass = van(parts, json!([{ "id": "rneg", "a": "bat.b-neg", "b": "sh.battery", "cable": "electrical-eu/h07v-k-50", "m": 0.3 }, { "id": "rsh", "a": "sh.load", "b": "nb.t1", "cable": "electrical-eu/h07v-k-50", "m": 0.3 }, { "id": "r-fr-neg", "a": "fr.neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-2-5", "m": 3 }]), json!([]), json!(["fr"]));
    assert!(found_on(&analysis_of(&setup, &built(&setup, bypass)), "elec-mon-01", "warning", "fr"));
}

/// A bond thinner than the bank's fuse can't carry the fault current, and the figure given is the fuse's
#[test]
fn a_ground_thinner_than_the_banks_fuse_is_found() {
    let setup = setup();
    let mut thin = van(json!({}), fridge_return_and_main(), json!([]), json!([]));
    assert!(findings_of(&analysis_of(&setup, &built(&setup, thin.clone())), "elec-earth-02").is_empty());
    thin["runs"][2]["cable"] = json!("electrical-eu/h07v-k-1-5");
    let analysis = analysis_of(&setup, &built(&setup, thin));
    let found = findings_of(&analysis, "elec-earth-02");
    assert!(found.iter().any(|finding| finding["severity"] == "warning" && finding["runIds"][0] == "rbond" && finding["working"]["deciding"]["value"] == 150.0), "{found:?}");
}

/// Gas and diesel follow their own connections, with no analysis of their own
#[test]
fn what_gas_and_diesel_need_on_the_way_is_found() {
    let setup = setup();
    let gas = |parts: Value, runs: Value| json!({ "parts": parts, "runs": runs, "joints": [], "on": [] });
    let bare = gas(json!({ "cyl": "gas-diesel/lpg-cylinder", "cooker": "gas-diesel/gas-cooker-2-burner" }), json!([{ "a": "cyl.out", "b": "cooker.in", "cable": "gas-diesel/lpg-hose", "m": 1 }]));
    assert!(found_on(&analysis_of(&setup, &built(&setup, bare)), "gas-regulator", "error", "cooker"));
    let regulated = gas(json!({ "cyl": "gas-diesel/lpg-cylinder", "reg": "gas-diesel/lpg-regulator-30-mbar", "cooker": "gas-diesel/gas-cooker-2-burner" }), json!([{ "a": "cyl.out", "b": "reg.in", "cable": "gas-diesel/lpg-hose", "m": 1 }, { "a": "reg.out", "b": "cooker.in", "cable": "gas-diesel/lpg-hose", "m": 1 }]));
    assert!(findings_of(&analysis_of(&setup, &built(&setup, regulated)), "gas-regulator").is_empty());
    let no_pump = gas(json!({ "t": "gas-diesel/diesel-tank", "h": "gas-diesel/autoterm-air-2d" }), json!([{ "a": "t.pickup", "b": "h.fuel", "cable": "gas-diesel/diesel-fuel-line", "m": 3 }]));
    let analysis = analysis_of(&setup, &built(&setup, no_pump));
    assert!(found_on(&analysis, "diesel-pump", "warning", "h"));
    assert!(findings_of(&analysis, "behaviour-not-analysed").is_empty());
    let pumped = gas(json!({ "t": "gas-diesel/diesel-tank", "p": "gas-diesel/diesel-dosing-pump", "h": "gas-diesel/autoterm-air-2d" }), json!([{ "a": "t.pickup", "b": "p.in", "cable": "gas-diesel/diesel-fuel-line", "m": 1 }, { "a": "p.out", "b": "h.fuel", "cable": "gas-diesel/diesel-fuel-line", "m": 2 }]));
    assert!(findings_of(&analysis_of(&setup, &built(&setup, pumped)), "diesel-pump").is_empty());
}

/// A check valve with the feed on its out port holds the water back, and turned round it doesn't
#[test]
fn a_one_way_valve_against_the_flow_is_found() {
    let setup = setup();
    let system = |near: &str, far: &str| json!({
        "parts": { "tank": "water-eu/water-tank-107l", "pump": "water-eu/shurflo-4009-101-b32", "cv": "water-eu/check-valve-34-npt", "tap": "water-eu/kitchen-faucet" },
        "runs": [{ "a": "tank.pickup", "b": "pump.in", "cable": "water-eu/reliance-hose-12", "m": 0.5 }, { "a": "pump.out", "b": format!("cv.{near}"), "cable": "water-eu/reliance-hose-12", "m": 0.5 }, { "a": format!("cv.{far}"), "b": "tap.cold", "cable": "water-eu/reliance-hose-12", "m": 1 }],
        "joints": [], "on": []
    });
    assert!(found_on(&analysis_of(&setup, &built(&setup, system("out", "in"))), "wat-m-21", "warning", "cv"));
    assert!(findings_of(&analysis_of(&setup, &built(&setup, system("in", "out"))), "wat-m-21").is_empty());
}

/// A common negative doesn't put the battery behind a converter's output, so what the output feeds runs
#[test]
fn a_load_behind_a_common_negative_converter_runs() {
    let setup = setup();
    let system = json!({
        "parts": { "b1": "electrical-eu/victron-agm-super-cycle-12-100", "b2": "electrical-eu/victron-agm-super-cycle-12-100", "f": "electrical-eu/littelfuse-midi-60a", "conv": "electrical-eu/victron-orion-24-12-70", "ff": "electrical-eu/littelfuse-ato-5a", "fan": "electrical-eu/maxxair-maxxfan", "nb": "electrical-eu/victron-busbar-250a-4p" },
        "runs": [{ "id": "link", "a": "b1.b-pos", "b": "b2.b-neg", "cable": "electrical-eu/h07v-k-25", "m": 0.3 }, { "id": "in", "a": "b2.b-pos", "b": "f.a", "cable": "electrical-eu/h07v-k-16", "m": 0.3 }, { "id": "in2", "a": "f.b", "b": "conv.in-pos", "cable": "electrical-eu/h07v-k-16", "m": 0.5 }, { "id": "neg", "a": "b1.b-neg", "b": "nb.t1", "cable": "electrical-eu/h07v-k-16", "m": 0.5 }, { "id": "cn", "a": "conv.common-neg", "b": "nb.t2", "cable": "electrical-eu/h07v-k-16", "m": 0.5 }, { "id": "o", "a": "conv.out-pos", "b": "ff.a", "cable": "electrical-eu/h07v-k-16", "m": 0.5 }, { "id": "fan-pos", "a": "ff.b", "b": "fan.pos", "cable": "electrical-eu/h07v-k-2-5", "m": 2 }, { "id": "fan-neg", "a": "fan.neg", "b": "nb.t3", "cable": "electrical-eu/h07v-k-2-5", "m": 2 }],
        "joints": [], "on": ["conv", "fan"], "conditions": surface()
    });
    let analysis = analysis_of(&setup, &built(&setup, system));
    let current = analysis["flows"]["runs"].as_array().unwrap().iter().find(|reading| reading["runId"] == "fan-pos" && reading["name"] == "current").unwrap()["value"]["value"].as_f64().unwrap();
    assert!((current - 2.3).abs() < 0.1, "{current}");
}

/// The maker's own fuse stands against the method's margin, and a terminal's limit is for the cable on that terminal
#[test]
fn a_makers_fuse_and_terminal_speak_only_for_their_own_cable() {
    let setup = setup();
    let system = van(
        json!({ "inv": "electrical-eu/victron-phoenix-12-800", "f-inv": "electrical-eu/littelfuse-mega-100a" }),
        merged(fridge_return_and_main(), json!([{ "id": "r-inv-pos", "a": "f-inv.b", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-25", "m": 1.2 }, { "id": "r-inv-neg", "a": "inv.dc-neg", "b": "nb.t4", "cable": "electrical-eu/h07v-k-25", "m": 1.2 }, { "id": "r-pe", "a": "inv.pe", "b": "gnd.bolt", "cable": "electrical-eu/h07v-k-16", "m": 0.5 }])),
        json!([["pb.t3", "f-inv.a"]]),
        json!(["inv"]),
    );
    let analysis = analysis_of(&setup, &built(&setup, system));
    assert!(findings_of(&analysis, "size-t6").iter().all(|finding| finding["severity"] == "not-verified"), "the 50 mm² main isn't on the inverter's terminal");
}

/// An internal fuse answers for a cable up to the length its maker gives, and only that far
#[test]
fn an_internal_fuse_covers_the_cable_its_maker_allows() {
    let setup = setup();
    let system = |metres: f64| json!({
        "parts": { "bat": "electrical-eu/liontron-lx-200", "inv": "electrical-eu/victron-phoenix-12-800" },
        "runs": [{ "id": "p", "a": "bat.b-pos", "b": "inv.dc-pos", "cable": "electrical-eu/h07v-k-25", "m": metres }, { "id": "n", "a": "inv.dc-neg", "b": "bat.b-neg", "cable": "electrical-eu/h07v-k-25", "m": metres }],
        "joints": [], "on": ["inv"], "conditions": surface()
    });
    assert!(findings_of(&analysis_of(&setup, &built(&setup, system(1.2))), "elec-fuse-04").is_empty());
    assert!(found_on(&analysis_of(&setup, &built(&setup, system(2.5))), "elec-fuse-04", "error", "inv"));
}

/// A valve opening onto a drain is a drain valve, and so is the maker's own
#[test]
fn a_drain_valve_can_be_had_from_the_catalog() {
    let setup = setup();
    let system = |valve: &str, into: &str, drain: &str, feed: &str| json!({
        "parts": { "pump": "water-eu/shurflo-4009-101-b32", "heater": "gas-diesel/truma-boiler-gas-electric", "dv": valve, "out": "water-eu/drain-outlet" },
        "runs": [{ "a": "pump.out", "b": format!("dv.{feed}"), "cable": "water-eu/reliance-hose-12", "m": 0.5 }, { "a": format!("dv.{into}"), "b": "heater.cold-in", "cable": "water-eu/reliance-hose-12", "m": 0.5 }, { "a": format!("dv.{drain}"), "b": "out.in", "cable": "water-eu/reliance-hose-12", "m": 0.5 }],
        "joints": [], "on": []
    });
    assert!(findings_of(&analysis_of(&setup, &built(&setup, system("water-eu/l-port-valve", "stem", "right", "left"))), "wat-m-07").is_empty());
    assert!(findings_of(&analysis_of(&setup, &built(&setup, system("water-eu/truma-frostcontrol", "to-heater", "drain", "cold-in"))), "wat-m-07").is_empty());
    let none = json!({ "parts": { "pump": "water-eu/shurflo-4009-101-b32", "heater": "gas-diesel/truma-boiler-gas-electric" }, "runs": [{ "a": "pump.out", "b": "heater.cold-in", "cable": "water-eu/reliance-hose-12", "m": 0.5 }], "joints": [], "on": [] });
    assert!(found_on(&analysis_of(&setup, &built(&setup, none)), "wat-m-07", "error", "heater"));
}

/// What drains from a tank doesn't need a trap between the tank and its outlet
#[test]
fn a_trap_is_asked_of_what_drains_into_a_tank() {
    let setup = setup();
    let system = json!({ "parts": { "grey": "water-eu/reimo-61054-grey-93", "dr": "water-eu/drain-outlet" }, "runs": [{ "a": "grey.outlet", "b": "dr.in", "cable": "water-eu/reich-waste-pipe-65160", "m": 0.5 }], "joints": [], "on": [] });
    assert!(findings_of(&analysis_of(&setup, &built(&setup, system)), "wat-s-09").is_empty());
}

/// One fault at a time on a system with a branch for each, on real parts
struct Fault {
    name: &'static str,
    /// Faults on one branch are one thing to fix, so only other branches are held to this
    branch: &'static str,
    break_it: fn(&mut Value),
    /// A change to the parts themselves, once the system is built
    break_part: Option<fn(&mut Value)>,
}

fn fault_bench() -> Value {
    return json!({
        "parts": {
            "bat": "electrical-eu/liontron-lx-200", "f-main": "electrical-eu/mega-fuse-200a", "pb": "electrical-eu/victron-busbar-150a-4p", "nb": "electrical-eu/victron-busbar-150a-4p",
            "f-a": "electrical-eu/mega-fuse-60a", "a": "electrical-eu/maxxair-maxxfan",
            "f-b": "electrical-eu/mega-fuse-60a", "b": "electrical-eu/maxxair-maxxfan",
            "f-c": "electrical-eu/mega-fuse-60a", "c": "electrical-eu/maxxair-maxxfan",
            "tank": "water-eu/reimo-61199-fresh-80", "pump": "water-eu/shurflo-4009-101-b32", "man": "water-eu/lilie-manifold-4-65026", "tap": "water-eu/comet-novo"
        },
        "runs": [
            { "id": "main", "a": "f-main.b", "b": "pb.t1", "cable": "electrical-eu/h07v-k-50", "m": 0.5 }, { "id": "main-neg", "a": "bat.b-neg", "b": "nb.t1", "cable": "electrical-eu/h07v-k-50", "m": 0.5 },
            { "id": "a-pos", "a": "f-a.b", "b": "a.pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "id": "a-neg", "a": "a.neg", "b": "nb.t2", "cable": "electrical-eu/h07v-k-16", "m": 1 },
            { "id": "b-pos", "a": "f-b.b", "b": "b.pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "id": "b-neg", "a": "b.neg", "b": "nb.t3", "cable": "electrical-eu/h07v-k-16", "m": 1 },
            { "id": "c-pos", "a": "f-c.b", "b": "c.pos", "cable": "electrical-eu/h07v-k-16", "m": 1 }, { "id": "c-neg", "a": "c.neg", "b": "nb.t4", "cable": "electrical-eu/h07v-k-16", "m": 1 },
            { "id": "w1", "a": "tank.drain", "b": "pump.in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "id": "w2", "a": "pump.out", "b": "man.in", "cable": "water-eu/barb-hose-10", "m": 1 }, { "id": "w3", "a": "man.out-1", "b": "tap.cold-in", "cable": "water-eu/barb-hose-10", "m": 1 }
        ],
        "joints": [["bat.b-pos", "f-main.a"], ["pb.t2", "f-a.a"], ["pb.t3", "f-b.a"], ["pb.t4", "f-c.a"]], "on": ["a", "b", "c"], "conditions": { "ambient": 30, "installation": "on-surface", "circuitsInRoute": 1 }
    });
}

fn swap_cable(system: &mut Value, run: &str, cable: &str) {
    for each in system["runs"].as_array_mut().unwrap() {
        if each["id"] == run {
            each["cable"] = json!(cable);
        }
    }
}

const INDEPENDENT_FAULTS: [Fault; 10] = [
    Fault { name: "thin cable on a's feed", branch: "a", break_it: |system| swap_cable(system, "a-pos", "electrical-eu/h07v-k-1-5"), break_part: None },
    Fault { name: "thin return on b", branch: "b", break_it: |system| swap_cable(system, "b-neg", "electrical-eu/h07v-k-1-5"), break_part: None },
    Fault { name: "c wired backwards", branch: "c", break_it: |system| {
        for each in system["runs"].as_array_mut().unwrap() {
            if each["id"] == "c-pos" { each["b"] = json!("c.neg"); }
            if each["id"] == "c-neg" { each["a"] = json!("c.pos"); }
        }
    }, break_part: None },
    Fault { name: "a's fuse left out", branch: "a", break_it: |system| {
        let joints = system["joints"].as_array_mut().unwrap();
        joints.retain(|joint| joint[1] != "f-a.a");
        for each in system["runs"].as_array_mut().unwrap() {
            if each["id"] == "a-pos" { each["a"] = json!("pb.t2"); }
        }
    }, break_part: None },
    Fault { name: "b has no length", branch: "b", break_it: |system| {
        for each in system["runs"].as_array_mut().unwrap() {
            if each["id"] == "b-pos" { each.as_object_mut().unwrap().remove("m"); }
        }
    }, break_part: None },
    Fault { name: "garden hose on the pump's feed", branch: "water", break_it: |system| swap_cable(system, "w2", "water-eu/filler-hose-40"), break_part: None },
    Fault { name: "a thin main cable", branch: "main", break_it: |system| swap_cable(system, "main", "electrical-eu/h07v-k-1-5"), break_part: None },
    Fault { name: "tap left off the line", branch: "water", break_it: |system| {
        system["runs"].as_array_mut().unwrap().retain(|each| each["id"] != "w3");
    }, break_part: None },
    Fault { name: "b states no current", branch: "b", break_it: |_| {}, break_part: Some(|project| own_copy_of_the_fan(project, "b", |facts| {
        for name in ["ratedCurrent", "ratedPower"] {
            facts.as_object_mut().unwrap().remove(name);
        }
    })) },
    Fault { name: "c runs on 24 V", branch: "c2", break_it: |_| {}, break_part: Some(|project| own_copy_of_the_fan(project, "c", |facts| {
        facts["nominalVoltage"] = json!({ "value": 24, "unit": "V", "source": null });
        facts["minVoltage"] = json!({ "value": 20, "unit": "V", "source": null });
        facts["maxVoltage"] = json!({ "value": 30, "unit": "V", "source": null });
    })) },
];

/// Gives one placement a part of its own, changed, so the same fan elsewhere stays as it was
fn own_copy_of_the_fan(project: &mut Value, placement: &str, change: fn(&mut Value)) {
    let original = project["placements"][placement]["partId"].as_str().unwrap().to_string();
    let mut copy = project["parts"][&original].clone();
    change(&mut copy["definition"]["behaviours"][0]["facts"]);
    let copy_id = format!("{original}-{placement}");
    project["parts"][&copy_id] = copy;
    project["placements"][placement]["partId"] = json!(copy_id);
}

/// Fixing one fault leaves what's said about another as it was. A finding can't lean on something else being wrong or right.
#[test]
fn fixing_one_fault_leaves_unrelated_findings_unchanged() {
    let setup = setup();
    let answers_with = |faults: &[&Fault]| -> Vec<Answer> {
        let mut system = fault_bench();
        for fault in faults {
            (fault.break_it)(&mut system);
        }
        let mut project = built(&setup, system);
        for fault in faults {
            if let Some(break_part) = fault.break_part {
                break_part(&mut project);
            }
        }
        return answers(&project, &setup.packs).unwrap().into_iter().filter(is_problem).collect();
    };
    let good = answers_with(&[]);
    let mut problems = Vec::new();
    for first in &INDEPENDENT_FAULTS {
        let alone: Vec<Answer> = answers_with(&[first]).into_iter().filter(|answer| !good.contains(answer)).collect();
        for second in &INDEPENDENT_FAULTS {
            if first.branch == second.branch {
                continue;
            }
            let with_both = answers_with(&[first, second]);
            for answer in &alone {
                if !with_both.contains(answer) {
                    problems.push(format!("{answer:?} from \"{}\" goes with \"{}\" also there", first.name, second.name));
                }
            }
        }
    }
    assert!(problems.is_empty(), "{} findings lean on another fault:\n{}", problems.len(), problems.join("\n"));
}

/// A press on a fix runs edit commands, so it can only name what the app can do, on things that exist. Which part it brings
/// comes from the catalog, and the part fits what it goes into.
#[test]
fn a_fix_only_names_commands_and_things_that_exist() {
    let setup = setup();
    let known = ["run.setMaterial", "run.insertPart", "placement.setPart", "part.add", "part.setFact", "run.setConditions"];
    let mut fixes = 0;
    for (id, _, project) in &setup.systems {
        let parsed: yadori_core::Project = serde_json::from_value(project.clone()).unwrap();
        let value = serde_json::to_value(analyze(&parsed, &setup.packs)).unwrap();
        for finding in value["findings"].as_array().unwrap() {
            let one = finding["fix"].as_object().map(|_| &finding["fix"]);
            for fix in one.into_iter().chain(finding["choices"].as_array().into_iter().flatten()) {
                fixes += 1;
                for command in fix["commands"].as_array().unwrap() {
                    let name = command["name"].as_str().unwrap();
                    assert!(known.contains(&name), "{id}: {name} isn't a command a fix can use");
                    if name == "run.insertPart" {
                        let run = command["input"]["id"].as_str().unwrap();
                        assert!(project["runs"].get(run).is_some(), "{id}: no connection {run}");
                        assert_ne!(command["input"]["portA"], command["input"]["portB"], "{id}: one port can't be both sides");
                    }
                }
            }
        }
    }
    assert!(fixes > 0, "No system offered a fix, so this tested nothing");
}

/// What a press on a fix does to a project, the way the edit commands do it
fn press(project: &mut Value, fix: &Value, fix_parts: &Value) {
    for command in fix["commands"].as_array().unwrap() {
        let input = &command["input"];
        match command["name"].as_str().unwrap() {
            "part.add" => {
                let id = input["id"].as_str().unwrap().to_string();
                let part = &fix_parts[&id];
                assert!(part.is_object(), "{id} isn't in fixParts");
                project["parts"][id] = json!({ "definition": part["definition"], "origin": part["origin"], "extraQuantity": 0, "purchase": { "status": "needed", "pricePaid": null } });
            }
            "run.setMaterial" => project["runs"][input["id"].as_str().unwrap()]["materialId"] = input["materialId"].clone(),
            "placement.setPart" => project["placements"][input["id"].as_str().unwrap()]["partId"] = input["partId"].clone(),
            "run.insertPart" => {
                let id = input["id"].as_str().unwrap().to_string();
                let placement = format!("{id}-pressed");
                let run = project["runs"][&id].clone();
                let mut placed = project["placements"].as_object().unwrap().values().next().unwrap().clone();
                placed["partId"] = input["partId"].clone();
                project["placements"][&placement] = placed;
                let conductor = &run["conductors"][0];
                let half = run.clone();
                let (mut first, mut second) = (half.clone(), half.clone());
                // It goes in near the end it's asked to, and the rest of the cable stays the rest
                if let Some(metres) = run["length"]["metres"].as_f64() {
                    let short = metres.min(0.1);
                    let is_near_a = input["near"] != "b";
                    first["length"]["metres"] = json!(if is_near_a { short } else { metres - short });
                    second["length"]["metres"] = json!(if is_near_a { metres - short } else { short });
                }
                first["conductors"] = json!([{ "a": conductor["a"], "b": { "placementId": placement, "portId": input["portA"] } }]);
                second["conductors"] = json!([{ "a": { "placementId": placement, "portId": input["portB"] }, "b": conductor["b"] }]);
                let runs = project["runs"].as_object_mut().unwrap();
                runs.remove(&id);
                runs.insert(format!("{id}-a"), first);
                runs.insert(format!("{id}-b"), second);
            }
            _ => {}
        }
    }
}

fn problems_of(project: &Value, packs: &[Pack]) -> BTreeMap<String, usize> {
    let parsed: yadori_core::Project = serde_json::from_value(project.clone()).unwrap();
    let value = serde_json::to_value(analyze(&parsed, packs)).unwrap();
    let mut counts = BTreeMap::new();
    for finding in value["findings"].as_array().unwrap().iter().filter(|finding| finding["severity"] == "error" || finding["severity"] == "warning") {
        *counts.entry(format!("{} {}", finding["severity"].as_str().unwrap(), finding["ruleId"].as_str().unwrap())).or_insert(0) += 1;
    }
    return counts;
}

/// A press settles what it's for and brings nothing the checks would call wrong that wasn't there before. The systems are
/// those of both suites and of the built cases read below, and every part a press brings is from the catalog.
#[test]
fn a_press_on_a_fix_brings_no_new_kind_of_problem() {
    let setup = setup();
    let mut systems = setup.systems.clone();
    let half_drawn = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/accuracy-half-drawn/cases");
    for entry in fs::read_dir(half_drawn).unwrap() {
        let list: Vec<Value> = serde_json::from_str(&fs::read_to_string(entry.unwrap().path()).unwrap()).unwrap();
        for mut case in list {
            case["system"].as_object_mut().unwrap().remove("openPorts");
            let built: Case = serde_json::from_value(json!({ "id": case["id"], "domain": "electrical", "group": "built", "title": "built", "source": "built", "access": "derived", "system": case["system"], "expected": {} })).unwrap();
            systems.push((format!("half-drawn/{}", case["id"].as_str().unwrap()), "built".to_string(), project_json(&built, &setup.catalog).unwrap()));
        }
    }
    let mut brought = Vec::new();
    let mut presses = 0;
    for (id, _, project) in &systems {
        let parsed: yadori_core::Project = serde_json::from_value(project.clone()).unwrap();
        let value = serde_json::to_value(analyze(&parsed, &setup.packs)).unwrap();
        let before = problems_of(project, &setup.packs);
        for finding in value["findings"].as_array().unwrap() {
            // A choice with nothing known about what the fuse carries is offered as a person's call, so only a press counts
            for fix in finding["fix"].as_object().map(|_| &finding["fix"]) {
                presses += 1;
                let mut pressed = project.clone();
                press(&mut pressed, fix, &value["fixParts"]);
                for key in problems_of(&pressed, &setup.packs).into_keys().filter(|key| !before.contains_key(key)) {
                    // A bank's strings take a press each, and with one done the other's first fuse is across the first string's terminal
                    let is_one_string_of_several = finding["ruleId"] == "electrical-eu.elec-par-01" && (key.ends_with("elec-fuse-06") || key.ends_with("size-f5"));
                    // A fuse with a cable across it: what it carries past the bridge isn't what this cable carries
                    if is_one_string_of_several || id == "catalog/adv-bypassed-fuse" {
                        continue;
                    }
                    brought.push(format!("{id}: {} brings {key}, after {}", fix["label"].as_str().unwrap(), finding["ruleId"].as_str().unwrap()));
                }
            }
        }
    }
    assert!(presses > 20, "Too few fixes to test anything: {presses}");
    assert!(brought.is_empty(), "{} presses bring a new kind of problem:\n{}", brought.len(), brought.join("\n"));
}

/// A material's `carries` is what its maker makes it for, so what it fires on is a part or a drawing that's wrong. A cable with
/// an earth core carries earth, and no system written as correct has this.
#[test]
fn a_correct_system_has_no_material_that_does_not_carry_what_it_joins() {
    let setup = setup();
    for (id, group, project) in setup.systems.iter().filter(|(_, group, _)| group == "known-good") {
        let parsed: yadori_core::Project = serde_json::from_value(project.clone()).unwrap();
        let value = serde_json::to_value(analyze(&parsed, &setup.packs)).unwrap();
        let found: Vec<&Value> = value["findings"].as_array().unwrap().iter().filter(|finding| finding["ruleId"].as_str().unwrap().ends_with("material-carries")).collect();
        assert!(found.is_empty(), "{id} ({group}): {found:?}");
    }
}
