//! The electrical check types. A rule in a pack picks one and gives its severity, source and wording. A rule whose input
//! is missing answers "not verified", gathered into one finding per rule so a large project stays readable.

use super::circuits::{battery_isc, best_case_conditions, conditions_of, kindest_drop, Circuit};
use super::model::{has_side, terminals, terminals_of_system, Device, DeviceKind, Model, Polarity};
use super::sizing::{SizingData, SizingTest};
use super::solver::Element;
use super::{state_of, State};
use crate::analysis::modules::{check_params, CheckType, ModuleResults};
use crate::analysis::structure::render;
use crate::analysis::{AnalysisContext, CommandValue, Finding, Fix, FixCommand, Missing, Severity, Working, WorkingValue};
use crate::fact::{known, number_of, text_of, value_of, FactValue};
use crate::ids::{PlacementId, RunId};
use crate::pack::Rule;
use crate::units::{AmpHours, AmpSquaredSeconds, Amps, Celsius, Millimetres, Percent, Quantity, SquareMillimetres, Watts};
use std::collections::{BTreeMap, BTreeSet};

pub struct Check {
    id: &'static str,
    required: &'static [&'static str],
    optional: &'static [&'static str],
    run: fn(&Rule, &AnalysisContext, &State, &mut Output),
}

impl CheckType for Check {
    fn id(&self) -> &'static str {
        return self.id;
    }

    fn validate_rule(&self, rule: &Rule) -> Vec<String> {
        return check_params(rule, self.required, self.optional);
    }

    fn run(&self, rule: &Rule, cx: &AnalysisContext, _results: &ModuleResults, findings: &mut Vec<Finding>) {
        let Some(state) = state_of(cx) else {
            return;
        };
        let mut output = Output { rule, findings, missing: BTreeMap::new(), details: Vec::new(), assumed: BTreeSet::new(), fixes: Vec::new() };
        (self.run)(rule, cx, state, &mut output);
        output.finish();
    }
}

struct Output<'a> {
    rule: &'a Rule,
    findings: &'a mut Vec<Finding>,
    /// Why it couldn't run, to the runs and placements it concerns
    missing: BTreeMap<String, (BTreeSet<RunId>, BTreeSet<PlacementId>)>,
    /// Per case, the numbers behind a reason that gathered several, so they stay readable on the one finding
    details: Vec<WorkingValue>,
    /// What those cases rest on
    assumed: BTreeSet<String>,
    /// One fix per case that has one, so gathering them doesn't lose the press that answers them
    fixes: Vec<Fix>,
}

/// What a working calls the part a check found missing on the way
pub(super) const NEEDED_ON_THE_WAY: &str = "needs on the way";

/// A kind of part as a person reads it
fn plain_kind(kind: &str) -> String {
    return if kind.len() <= 3 { kind.to_uppercase() } else { kind.to_string() };
}

/// What's said where a design current is only what's known so far
pub(super) const ON_TOP: &str = "This counts only the devices with a stated current. What the others draw comes on top";

/// How an assumption about a run's conditions starts
const CONDITION_ASSUMPTIONS: [&str; 3] = ["Installation unknown", "Temperature unknown", "Bundling unknown"];
const CONDITIONS_REASON: &str = "the conditions it runs in aren't stated";
/// A fuse nobody has chosen yet: the one answer that settles everything that hangs on which fuse it is
const FUSE_RATING_REASON: &str = "a fuse's rating isn't known";
/// What a person says once for the project, or per connection
const PROTECTED_REASON: &str = "whether a cable is protected along its way isn't stated";

impl Output<'_> {
    fn push(&mut self, mut finding: Finding) {
        // Only what it assumed stands between this and an answer, so stating that is what answers it
        if finding.severity == Severity::NotVerified && finding.working.assumptions.iter().any(|assumption| is_condition_assumption(assumption)) {
            finding.missing.push(Missing {
                question: question_of(CONDITIONS_REASON),
                reason: CONDITIONS_REASON.to_string(),
                ask: ask_of(CONDITIONS_REASON).map(str::to_string),
                run_ids: finding.run_ids.clone(),
                placement_ids: finding.placement_ids.clone(),
            });
        }
        self.findings.push(finding);
    }

    /// A fuse below the design current is short of any margin, whatever its family's
    fn push_rating_below_current(&mut self, rule: &Rule, state: &State, circuit: &Circuit, rating: f64, ib: f64) {
        let names: Vec<&str> = circuit.protection.iter().map(|&device| state.model.devices[device].name()).collect();
        let working = Working {
            inputs: vec![WorkingValue::number("fuse", rating, "A"), WorkingValue::number("design current", ib, "A")],
            method: "A fuse below the design current opens in normal use.".to_string(),
            formula: Some(format!("{} A < {} A", number(rating), one_decimal(ib))),
            deciding: Some(WorkingValue::number("fuse", rating, "A")),
            formula_id: Some("fuse-margin".to_string()),
            deciding_test: Some("margin".to_string()),
            assumptions: design_assumptions(circuit),
            ..Working::default()
        };
        let mut summary = render(&rule.wording.explanation, &[("device", names.join(", ")), ("rating", number(rating)), ("current", one_decimal(ib)), ("needed", one_decimal(ib))]);
        if let Some(alone) = each_alone(state, circuit, rating, "this fuse") {
            summary = format!("{summary} {alone}");
        }
        let placements = circuit.protection.iter().map(|&device| state.model.devices[device].placement_id);
        self.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placements(placements));
    }

    fn missing_on_run(&mut self, reason: &str, run_id: &RunId) {
        self.missing.entry(reason.to_string()).or_default().0.insert(run_id.clone());
    }

    fn missing_on_placement(&mut self, reason: &str, placement_id: &PlacementId) {
        self.missing.entry(reason.to_string()).or_default().1.insert(placement_id.clone());
    }

    /// The same on a part rather than a cable
    fn unverified_on_placement(&mut self, reason: &str, placement_id: &PlacementId, label: &str, detail: String, assumptions: Vec<String>) {
        self.missing.entry(reason.to_string()).or_default().1.insert(placement_id.clone());
        self.details.push(WorkingValue::text(label, detail));
        self.assumed.extend(assumptions);
    }

    /// A failure that rests on what's assumed: not verified, with its numbers and assumptions on the rule's one finding, so
    /// ten cables with the same reason read as one thing to answer
    fn unverified_failure(&mut self, reason: &str, circuit: &Circuit, label: String, detail: String, assumptions: Vec<String>) {
        // Where what it assumed is the conditions, stating them is what answers it, in one press
        let rests_on_conditions = assumptions.iter().any(|assumption| is_condition_assumption(assumption));
        let reason = if rests_on_conditions { CONDITIONS_REASON } else { reason };
        self.missing.entry(reason.to_string()).or_default().0.insert(circuit.run_id.clone());
        self.details.push(WorkingValue::text(&label, detail));
        self.assumed.extend(assumptions);
    }

    fn finish(self) {
        let Output { rule, findings, missing, details, assumed, fixes } = self;
        if missing.is_empty() {
            return;
        }
        let reasons: Vec<&str> = missing.keys().map(String::as_str).collect();
        let mut runs: BTreeSet<RunId> = BTreeSet::new();
        let mut placements: BTreeSet<PlacementId> = BTreeSet::new();
        for (entry_runs, entry_placements) in missing.values() {
            runs.extend(entry_runs.iter().cloned());
            placements.extend(entry_placements.iter().cloned());
        }
        let working = Working {
            inputs: reasons.iter().map(|reason| WorkingValue::unknown(reason)).chain(details).collect(),
            method: "One or more inputs of this check aren't known, so it could not run.".to_string(),
            assumptions: assumed.into_iter().collect(),
            ..Working::default()
        };
        let count = runs.len() + placements.len();
        let summary = render(&rule.wording.not_verified, &[("count", count.to_string()), ("reason", reasons.join("; "))]);
        let mut finding = Finding::of_rule(rule, "not-verified", Severity::NotVerified, summary, working).with_fix(gathered_fix(fixes));
        // The one line says what this hangs on, as what's assumed is why it can't say more
        if missing.contains_key(CONDITIONS_REASON) && missing.len() == 1 {
            finding.title = format!("{}, which depends on how it's laid", finding.title);
        }
        finding.run_ids = runs.into_iter().collect();
        finding.placement_ids = placements.into_iter().collect();
        finding.missing = missing
            .into_iter()
            .map(|(reason, (run_ids, placement_ids))| Missing { ask: ask_of(&reason).map(str::to_string), question: question_of(&reason), reason, run_ids: run_ids.into_iter().collect(), placement_ids: placement_ids.into_iter().collect() })
            .collect();
        findings.push(finding);
    }
}

/// Several cases' fixes as one press, adding each part once
fn gathered_fix(fixes: Vec<Fix>) -> Option<Fix> {
    if fixes.len() <= 1 {
        return fixes.into_iter().next();
    }
    let mut commands: Vec<FixCommand> = Vec::new();
    for command in fixes.into_iter().flat_map(|fix| fix.commands) {
        if !commands.contains(&command) {
            commands.push(command);
        }
    }
    return Some(Fix { label: "Use the suggested cables".to_string(), commands });
}

/// What one answer settles. Everything one sheet answers is one question, and a reason nothing else shares is its own.
fn question_of(reason: &str) -> String {
    let question = if matches!(ask_of(reason), Some(ask) if ask.starts_with("condition:") && ask != "condition:fuseDistance") {
        // One form says all of these for the whole project
        "the conditions the cables run in aren't stated"
    } else if ask_of(reason).is_some() {
        reason
    } else if reason.contains("EMC") {
        "whether a device carries a vehicle EMC mark isn't stated"
    } else if reason.starts_with("the maker's") {
        "what the devices' makers ask of their cables isn't stated"
    } else if reason.starts_with("the battery's short-circuit") || reason == FUSE_RATING_REASON {
        reason
    } else if reason.contains("battery") || reason.contains("bank") || reason.contains("BMS") {
        "what a battery's sheet says isn't stated"
    } else if reason.contains("fuse") || reason.contains("breaker") || reason.contains("far-end fault") {
        "what a fuse's sheet says isn't stated"
    } else if reason.contains("cable") {
        "what a cable is isn't fully stated"
    } else if reason.contains("panel") && !reason.contains("holds") || reason.contains("controller") || reason.contains("cold correction") {
        "what a solar panel or its controller gives isn't stated"
    } else if reason.contains("RCD") || reason.contains("panel holds") || reason.contains("earth") || reason.contains("mains") || reason.contains("inlet") {
        "what the mains parts are isn't stated"
    } else if reason.contains("device") || reason.contains("alternator") || reason.contains("voltage") {
        "what a device draws or runs on isn't stated"
    } else {
        reason
    };
    return question.to_string();
}

/// What a person can state to answer a reason a check couldn't run. Other reasons are facts about a part.
fn ask_of(reason: &str) -> Option<&'static str> {
    return match reason {
        CONDITIONS_REASON | "how the cable is laid isn't known" => Some("condition:installation"),
        PROTECTED_REASON => Some("condition:isSheathed"),
        "the ambient temperature or the cable's limit isn't known" => Some("condition:ambient"),
        "the distance from the battery to the fuse isn't entered" => Some("condition:fuseDistance"),
        "a length isn't confirmed" | "a length on the way from a string to where its bank is taken off isn't confirmed" => Some("length"),
        "a connection has no cable chosen yet" => Some("material"),
        _ => None,
    };
}

fn number(value: f64) -> String {
    let text = format!("{value:.3}");
    return text.trim_end_matches('0').trim_end_matches('.').to_string();
}

pub(super) fn one_decimal(value: f64) -> String {
    let text = format!("{value:.1}");
    return text.trim_end_matches('0').trim_end_matches('.').to_string();
}

/// A short name for a connection: the parts at its two ends
fn run_label(model: &Model, circuit: &Circuit) -> String {
    let wire = &model.wires[circuit.wires[0]];
    let name = |port: usize| model.device_at(port).map_or_else(|| model.ports[port].name.to_string(), |device| device.name().to_string());
    return format!("{} to {}", name(wire.a), name(wire.b));
}

/// What's assumed about the devices this cable serves, for the working of anything that rests on its current
fn design_assumptions(circuit: &Circuit) -> Vec<String> {
    return circuit.input.assumptions.iter().filter(|assumption| assumption.id == "design-current").map(|assumption| assumption.text.clone()).collect();
}

fn data_of<'s>(state: &'s State) -> Option<&'s SizingData> {
    return state.data.as_ref().ok();
}

/// What a circuit's cable can carry under its conditions, worst case first
pub(super) struct Capacity {
    pub(super) iz: f64,
    best: f64,
    assumptions: Vec<String>,
}

pub(super) fn capacity(circuit: &Circuit, data: &SizingData, area: f64) -> Option<Capacity> {
    let (conditions, assumptions) = conditions_of(circuit, data);
    let iz = conditions.iz(area, circuit.parallel)?;
    // A size between two rows carries no more than the row above it, so only past that is a failure not down to how it's read
    let best_area = data.between_rows(area).map_or(area, |(_, above)| above);
    let best = best_case_conditions(circuit, data).iz(best_area, circuit.parallel)?;
    return Some(Capacity { iz, best, assumptions: assumptions.into_iter().chain(circuit.size_note.clone()).collect() });
}

impl Capacity {
    /// Whether what's said here leans on how a run was assumed to be laid
    fn rests_on_conditions(&self) -> bool {
        return self.assumptions.iter().any(|assumption| is_condition_assumption(assumption));
    }

    /// A failure that holds with every unstated condition at its kindest doesn't rest on them, so it reads by that: the figure
    /// a person can't argue with, and none of what was only assumed
    fn at_its_kindest(mut self) -> Self {
        self.iz = self.best;
        self.assumptions.retain(|assumption| !is_condition_assumption(assumption));
        return self;
    }
}

fn is_condition_assumption(assumption: &str) -> bool {
    return CONDITION_ASSUMPTIONS.iter().any(|start| assumption.starts_with(start));
}

/// Beside a figure read at the kindest conditions, so it can't be taken for how this cable is laid
const AT_ITS_KINDEST: &str = "That's the most it carries: in free air, at 30 °C, on its own.";

fn capacity_formula(circuit: &Circuit, data: &SizingData, area: f64, iz: f64) -> String {
    let (conditions, _) = conditions_of(circuit, data);
    return formula_at(&conditions, circuit, data, area, iz);
}

fn formula_at(conditions: &super::sizing::Conditions<'_>, circuit: &Circuit, data: &SizingData, area: f64, iz: f64) -> String {
    let base = data.base_current(area, conditions.installation).unwrap_or(f64::NAN);
    let f_t = conditions.f_t().unwrap_or(f64::NAN);
    let f_g = conditions.f_g();
    if circuit.parallel > 1 {
        let f_p = data.group_factor(circuit.parallel, conditions.installation);
        return format!("Capacity = {} cables × {} A × {:.2} for heat × {:.2} for bundling × {:.2} for parallel = {} A", circuit.parallel, one_decimal(base), f_t, f_g, f_p, one_decimal(iz));
    }
    return format!("Capacity = {} A × {:.2} for heat × {:.2} for bundling = {} A", one_decimal(base), f_t, f_g, one_decimal(iz));
}

fn cable_inputs(circuit: &Circuit, area: f64) -> Vec<WorkingValue> {
    let mut inputs = vec![WorkingValue::number("cross-section", area, SquareMillimetres::UNIT)];
    if circuit.parallel > 1 {
        inputs.push(WorkingValue::number("parallel conductors", f64::from(circuit.parallel), "x"));
    }
    if let Some(ib) = circuit.ib {
        inputs.push(WorkingValue::number("design current", ib, "A"));
    }
    return inputs;
}

/// Each protective device in the protection list, summed when branches come together
fn protection_rating(state: &State, circuit: &Circuit) -> Option<(f64, Vec<usize>)> {
    if circuit.protection.is_empty() {
        return None;
    }
    let mut sum = 0.0;
    for &device in &circuit.protection {
        sum += known::<Amps>(state.model.devices[device].facts, "rating")?;
    }
    return Some((sum, circuit.protection.clone()));
}

/// The overload point a part states, or the one its standard sets. What reaches here through its family's table, or as the
/// pack's assumed figure, is an assumption, with what to say about it.
pub(super) fn k2_of(data: &SizingData, device: &Device) -> (f64, Option<String>) {
    if let Some(k2) = crate::fact::number_of(device.facts, "k2") {
        return (k2, None);
    }
    if device.kind == DeviceKind::Breaker && device.text("standard") == Some("EN 60898") {
        return (1.45, None);
    }
    let family = device.text("family").and_then(|id| data.family(id));
    if let Some((k2, family)) = family.and_then(|family| family.k2.map(|k2| (k2, family))) {
        return (k2, Some(family.typical(&format!("An overload point of {k2:.2} times the rating"))));
    }
    let assumed = data.setting("assumedK2");
    return (assumed, Some(format!("Fuse overload point not published, assumed {assumed:.2} times its rating")));
}

/// Whether a material suits this connection: it carries what the connection's ports are, and has one core per conductor
fn fits_connection(cx: &AnalysisContext, circuit: &Circuit, material: &crate::part::Material) -> bool {
    let Some(run) = cx.project.runs.get(&circuit.run_id) else {
        return false;
    };
    if number_of(&material.facts, "cores").unwrap_or(1.0) as usize != run.conductors.len() {
        return false;
    }
    let Some(carries) = value_of(&material.facts, "carries").and_then(FactValue::as_list) else {
        return true;
    };
    return run.conductors.iter().flat_map(|conductor| [&conductor.a, &conductor.b]).all(|end| {
        let kind = cx.project.placements.get(&end.placement_id).and_then(|placement| cx.project.parts.get(&placement.part_id)).and_then(|part| part.definition.ports.iter().find(|port| port.id == end.port_id)).map(|port| port.kind.as_str());
        return kind.is_none_or(|kind| carries.iter().any(|item| item.as_text() == Some(kind)));
    });
}

/// Replaces a thin cable with the suggested size, when a part with that size exists that suits the connection
pub fn material_fix(cx: &AnalysisContext, circuit: &Circuit, model: &Model, area: f64) -> Option<Fix> {
    let current = model.wires[circuit.wires[0]].material;
    let kind = current.and_then(|definition| definition.material.as_ref()).map_or("cable", |material| material.kind.as_str());
    let cable_type = current.and_then(|definition| definition.material.as_ref()).and_then(|material| text_of(&material.facts, "cableType"));
    let matches = |definition: &crate::part::PartDefinition| -> bool {
        let Some(material) = definition.material.as_ref() else {
            return false;
        };
        let same_size = known::<SquareMillimetres>(&material.facts, "crossSection").is_some_and(|size| (size - area).abs() < 1e-9);
        let same_type = cable_type.is_none_or(|wanted| text_of(&material.facts, "cableType") == Some(wanted));
        return material.kind == kind && same_size && same_type && fits_connection(cx, circuit, material);
    };
    let set_material = |material_id: &str| FixCommand {
        name: "run.setMaterial".to_string(),
        input: BTreeMap::from([("id".to_string(), Some(CommandValue::Text(circuit.run_id.as_str().to_string()))), ("materialId".to_string(), Some(CommandValue::Text(material_id.to_string())))]),
    };
    for (part_id, part) in &cx.project.parts {
        if matches(&part.definition) {
            return Some(Fix { label: format!("Use {}", part.definition.name), commands: vec![set_material(part_id.as_str())] });
        }
    }
    for pack in cx.catalog.packs() {
        for part in &pack.parts {
            if matches(part) {
                let add = crate::analysis::remedies::part_add_command(part.id.as_str());
                return Some(Fix { label: format!("Use {}", part.name), commands: vec![add, set_material(part.id.as_str())] });
            }
        }
    }
    return None;
}

/// The smallest cable of at least this size that suits the connection: of the same type when there is one, then of any
/// What's offered against a finding that a cable is too small: a larger one, and not a smaller one that a suggestion of several
/// cables reads as, since one press only changes the one cable
fn fix_by_larger_cable(cx: &AnalysisContext, circuit: &Circuit, model: &Model, area: f64, parallel: u32) -> Option<Fix> {
    if parallel > circuit.parallel || circuit.area.is_some_and(|current| area <= current + 1e-9) {
        return None;
    }
    return material_fix(cx, circuit, model, area);
}

pub fn material_fix_at_least(cx: &AnalysisContext, circuit: &Circuit, model: &Model, area: f64) -> Option<Fix> {
    let current = model.wires[circuit.wires[0]].material.and_then(|definition| definition.material.as_ref());
    let kind = current.map_or("cable", |material| material.kind.as_str());
    let cable_type = current.and_then(|material| text_of(&material.facts, "cableType"));
    let size_of = |definition: &crate::part::PartDefinition| definition.material.as_ref().filter(|material| material.kind == kind && fits_connection(cx, circuit, material)).and_then(|material| known::<SquareMillimetres>(&material.facts, "crossSection")).filter(|&size| size >= area - 1e-9);
    let is_same_type = |definition: &crate::part::PartDefinition| definition.material.as_ref().is_some_and(|material| text_of(&material.facts, "cableType") == cable_type);
    let mut parts = crate::analysis::remedies::candidates(cx, |definition| size_of(definition).is_some());
    // The same type first, then the smallest. Going up a size costs less than changing what the cable is.
    parts.sort_by(|a, b| is_same_type(b.definition).cmp(&is_same_type(a.definition)).then_with(|| size_of(a.definition).unwrap_or(f64::MAX).total_cmp(&size_of(b.definition).unwrap_or(f64::MAX))));
    let candidate = parts.first()?;
    let (part_id, mut commands): (String, Vec<FixCommand>) = match candidate.listed_id {
        Some(id) => (id.as_str().to_string(), Vec::new()),
        None => {
            let add = crate::analysis::remedies::part_add_command(candidate.definition.id.as_str());
            (candidate.definition.id.as_str().to_string(), vec![add])
        }
    };
    commands.push(FixCommand { name: "run.setMaterial".to_string(), input: BTreeMap::from([("id".to_string(), Some(CommandValue::Text(circuit.run_id.as_str().to_string()))), ("materialId".to_string(), Some(CommandValue::Text(part_id)))]) });
    return Some(Fix { label: format!("Use {}", candidate.definition.name), commands });
}

fn short_circuits(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    for short in &state.model.shorts {
        let devices: Vec<&Device> = short.batteries.iter().map(|&index| &state.model.devices[index]).collect();
        let names: Vec<&str> = devices.iter().map(|device| device.name()).collect();
        let working = Working {
            inputs: vec![WorkingValue::text("batteries", names.join(", "))],
            method: format!("Following the connections, these terminals join through {}, with nothing between them that would limit the current.", short.through),
            deciding_test: Some("short".to_string()),
            ..Working::default()
        };
        let key = devices.iter().map(|device| device.placement_id.as_str()).collect::<Vec<_>>().join("+");
        let summary = render(&rule.wording.explanation, &[("device", names.join(" and "))]);
        let mut finding = Finding::of_rule(rule, &key, rule.severity, summary, working).on_placements(devices.iter().map(|device| device.placement_id));
        // The way it runs, so the path shows on the canvas with the batteries
        for run_id in short_path(&state.model, &short.batteries) {
            finding = finding.on_run(run_id);
        }
        output.push(finding);
    }
}

/// The connections a short runs along. Each battery's positive is followed to the nearest negative in the short.
fn short_path<'a>(model: &Model<'a>, batteries: &[usize]) -> Vec<&'a RunId> {
    let mut wires: Vec<usize> = Vec::new();
    let negatives: Vec<usize> = batteries.iter().filter_map(|&battery| terminals(model, battery, None).1).collect();
    for &battery in batteries {
        if let (Some(hot), _) = terminals(model, battery, None) {
            for wire in model.path_to_any(hot, &negatives) {
                if !wires.contains(&wire) {
                    wires.push(wire);
                }
            }
        }
    }
    let mut runs: Vec<&'a RunId> = Vec::new();
    for wire in wires {
        let run_id = model.wires[wire].run_id;
        if !runs.contains(&run_id) {
            runs.push(run_id);
        }
    }
    return runs;
}

/// The key a finding has when it says where a network's polarity turned over
const ORIGIN_KEY: &str = "origin:";

/// Reversed polarity at a device that has its polarity marked. `pvInput` looks at a controller's solar input alone, where
/// a maker's reverse protection means the part survives and doesn't charge. With `originExplanation`, several devices reading
/// reversed behind one cable also get a finding on that cable, as it's where to look first.
fn reversed_polarity(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let is_pv_input = matches!(rule.params.get("pvInput"), Some(FactValue::Flag(true)));
    let mut reversed: Vec<(usize, usize, usize)> = Vec::new();
    for (index, device) in model.devices.iter().enumerate() {
        let sides: &[Option<&str>] = match device.kind {
            DeviceKind::Mppt if is_pv_input => &[Some("input")],
            _ if is_pv_input => continue,
            DeviceKind::Load | DeviceKind::Alternator | DeviceKind::SolarPanel => &[None],
            DeviceKind::Converter => &[Some("input"), Some("output")],
            DeviceKind::InverterCharger => &[Some("dc")],
            DeviceKind::Mppt => &[Some("output")],
            _ => continue,
        };
        for side in sides {
            let (Some(hot), Some(cold)) = terminals(model, index, *side) else {
                continue;
            };
            if !device.ports.iter().any(|&port| model.nets[port] != model.nets[hot]) {
                continue;
            }
            let Some(across) = model.voltage_across(hot, cold) else {
                // A voltage nobody states doesn't change which way round it's wired
                if !model.is_in_conflict(hot) && model.reads_reversed_by_wiring(hot, cold) {
                    reversed.push((index, hot, cold));
                    let working = Working {
                        inputs: vec![WorkingValue::text("device", device.name()), WorkingValue::text("positive port", model.ports[hot].name), WorkingValue::text("negative port", model.ports[cold].name)],
                        method: "Following the connections from what feeds it, this device's positive port is on the negative side. No voltage is known here, and none is needed to see that.".to_string(),
                        assumptions: vec!["No voltage is known here, so this is read from the wiring alone".to_string()],
                        ..Working::default()
                    };
                    let wording = rule.params.get("unknownVoltageExplanation").and_then(FactValue::as_text).unwrap_or(&rule.wording.explanation);
                    let summary = render(wording, &[("device", device.name().to_string())]);
                    output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
                }
                continue;
            };
            if across < -0.01 {
                reversed.push((index, hot, cold));
                let working = Working {
                    inputs: vec![WorkingValue::text("device", device.name()), WorkingValue::text("positive port", model.ports[hot].name), WorkingValue::text("negative port", model.ports[cold].name)],
                    method: "The sources' nominal voltages give each net a potential. A device's positive port should sit above its negative port.".to_string(),
                    numbers: vec![WorkingValue::number("voltage across the device", across, "V")],
                    deciding: Some(WorkingValue::number("voltage across the device", across, "V")),
                    formula: Some(format!("V+ − V− = {} V", one_decimal(across))),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("voltage", one_decimal(across.abs()))]);
                output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
            }
        }
    }
    let Some(wording) = rule.params.get("originExplanation").and_then(FactValue::as_text) else {
        return;
    };
    for origin in reversal_origins(state, &reversed) {
        let element = origin.position.and_then(|position| state.design.as_ref().map(|design| design.network.branches[position].element));
        let (label, about, run, placement) = match element {
            // Joined right at the bank, with no cable to name
            None => {
                let device = &model.devices[origin.battery];
                (device.name().to_string(), device.placement_id.as_str().to_string(), None, Some(device.placement_id))
            }
            Some(Element::Wire(wire)) => {
                let wire = &model.wires[wire];
                let name = |port: usize| model.device_at(port).map_or_else(|| model.ports[port].name.to_string(), |device| device.name().to_string());
                (format!("{} to {}", name(wire.a), name(wire.b)), wire.run_id.as_str().to_string(), Some(wire.run_id), None)
            }
            Some(Element::Bridge(bridge)) => {
                let device = &model.devices[model.bridges[bridge].device];
                (device.name().to_string(), device.placement_id.as_str().to_string(), None, Some(device.placement_id))
            }
        };
        let working = Working {
            inputs: vec![WorkingValue::text("where it turns over", label.clone()), WorkingValue::number("parts reading reversed past it", origin.count as f64, "x")],
            method: "Walking out from the battery, this is the first connection past which everything reads reversed and nothing reads right.".to_string(),
            ..Working::default()
        };
        let summary = render(wording, &[("run", label), ("count", origin.count.to_string())]);
        let mut finding = Finding::of_rule(rule, &format!("{ORIGIN_KEY}{about}"), rule.severity, summary, working);
        finding.starts_network_fault = true;
        if let Some(run) = run {
            finding = finding.on_run(run);
        }
        if let Some(placement) = placement {
            finding = finding.on_placement(placement);
        }
        output.push(finding);
    }
}

/// A connection everything past it reads reversed
struct ReversalOrigin {
    /// The branch it turns over on, or none when it's joined right at the bank
    position: Option<usize>,
    battery: usize,
    count: usize,
}

/// Walks out from each bank's negative terminals over its return net, where a reversed device has its positive port. The
/// first branch with reversed devices past it and nothing that reads right is where the polarity turned over. One device
/// alone is simply that device's own connection, and its own finding says so.
fn reversal_origins(state: &State, reversed: &[(usize, usize, usize)]) -> Vec<ReversalOrigin> {
    let model = &state.model;
    let Some(design) = state.design.as_ref() else {
        return Vec::new();
    };
    let mut origins = Vec::new();
    for bank in &model.banks {
        let here: Vec<&(usize, usize, usize)> = reversed.iter().filter(|(_, hot, _)| model.nets[*hot] == bank.neg_net).collect();
        if here.len() < 2 {
            continue;
        }
        let reversed_nodes: Vec<usize> = here.iter().map(|(_, hot, _)| model.hard[*hot]).collect();
        // Anything else with a return port on this net reads right
        let reversed_devices: BTreeSet<usize> = here.iter().map(|(device, _, _)| *device).collect();
        let right_nodes: Vec<usize> = (0..model.ports.len()).filter(|&port| model.nets[port] == bank.neg_net && model.ports[port].polarity.is_some_and(Polarity::is_return) && model.ports[port].device.is_some_and(|device| !reversed_devices.contains(&device) && model.devices[device].kind != DeviceKind::Battery)).map(|port| model.hard[port]).collect();
        let starts: Vec<usize> = bank.batteries.iter().filter_map(|&battery| terminals(model, battery, None).1).filter(|&cold| model.nets[cold] == bank.neg_net).map(|cold| model.hard[cold]).collect();
        // A tree from the battery, then what's past each branch
        let mut seen: BTreeSet<usize> = starts.iter().copied().collect();
        let mut order: Vec<(usize, Option<usize>, Option<usize>)> = starts.iter().map(|&start| (start, None, None)).collect();
        let mut index = 0;
        while index < order.len() {
            let node = order[index].0;
            for &position in &state.adjacency[node] {
                let branch = &design.network.branches[position];
                let next = if branch.a == node { branch.b } else { branch.a };
                if seen.insert(next) {
                    order.push((next, Some(position), Some(index)));
                }
            }
            index += 1;
        }
        let mut found_one = false;
        let mut past_reversed = vec![0usize; order.len()];
        let mut past_right = vec![0usize; order.len()];
        for at in (0..order.len()).rev() {
            let node = order[at].0;
            past_reversed[at] += reversed_nodes.iter().filter(|&&reversed_node| reversed_node == node).count();
            past_right[at] += right_nodes.iter().filter(|&&right| right == node).count();
            if let Some(parent) = order[at].2 {
                past_reversed[parent] += past_reversed[at];
                past_right[parent] += past_right[at];
            }
        }
        for at in 0..order.len() {
            let (Some(position), Some(parent)) = (order[at].1, order[at].2) else {
                continue;
            };
            let is_first = past_reversed[at] > 0 && past_right[at] == 0 && (order[parent].1.is_none() || past_right[parent] > 0 || past_reversed[parent] > past_reversed[at]);
            if is_first && past_reversed[at] >= 2 {
                found_one = true;
                origins.push(ReversalOrigin { position: Some(position), battery: bank.batteries[0], count: past_reversed[at] });
            }
        }
        if !found_one && right_nodes.is_empty() {
            origins.push(ReversalOrigin { position: None, battery: bank.batteries[0], count: here.len() });
        }
    }
    return origins;
}

/// A device's voltage range, or nominal voltage, against what its network supplies, on each side that faces one. A charger
/// or an alternator takes its network's voltage like anything else, so a wrong one is its own fault and named as that.
fn device_voltage(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for (index, device) in model.devices.iter().enumerate() {
        // The side, the fact that gives its nominal voltage, and whether a missing figure is worth saying so
        let sides: &[(Option<&str>, &[&str], bool)] = match device.kind {
            DeviceKind::Load => &[(None, &["nominalVoltage"], true)],
            DeviceKind::Converter => &[(Some("input"), &["inputNominalVoltage"], true), (Some("output"), &["outputNominalVoltage", "outputVoltage"], false)],
            DeviceKind::InverterCharger => &[(Some("dc"), &["nominalVoltage"], true), (Some("ac-output"), &["acVoltage"], false), (Some("ac-input"), &["acVoltage"], false)],
            DeviceKind::Mppt => &[(Some("output"), &["nominalVoltage"], true)],
            DeviceKind::Alternator => &[(None, &["nominalVoltage"], false)],
            _ => continue,
        };
        for &(side, nominal_names, is_main_side) in sides {
            let (Some(hot), Some(cold)) = terminals(model, index, side) else {
                continue;
            };
            let Some(supply) = model.voltage_across(hot, cold).map(f64::abs) else {
                if model.is_in_conflict(hot) {
                    output.missing_on_placement("this network's voltages contradict each other, so what a device gets can't be read", device.placement_id);
                } else if model.wired_ports[hot] && model.wired_ports[cold] && has_source_of_unknown_voltage(model, hot) {
                    output.missing_on_placement("the voltage of what feeds a device isn't known", device.placement_id);
                }
                continue;
            };
            // Both poles on one side of what feeds it: a device on that reads nothing, however it's wired
            if supply == 0.0 && !(model.wired_ports[hot] && model.wired_ports[cold]) {
                continue;
            }
            // A range describes the side that's fed
            let min = device.volts("inputVoltageMin").or_else(|| device.volts("minVoltage")).filter(|_| is_main_side);
            let max = device.volts("inputVoltageMax").or_else(|| device.volts("maxVoltage")).filter(|_| is_main_side);
            let is_mixed = is_mixed_system(model, index);
            // What a behaviour states describes the side facing the battery, and its mains side states its own or nothing
            let is_on_other_side = is_mixed && model.ports[hot].polarity.is_some_and(Polarity::is_ac);
            let nominal = if is_on_other_side { nominal_names.iter().find_map(|name| known::<crate::units::Volts>(model.ports[hot].facts, name)) } else { nominal_names.iter().find_map(|name| device.volts(name)) };
            let (min, max) = if is_on_other_side { (None, None) } else { (min, max) };
            let range = match (min, max) {
                (Some(min), Some(max)) => Some(format!("{} to {} V", number(min), number(max))),
                (Some(min), None) => Some(format!("at least {} V", number(min))),
                (None, Some(max)) => Some(format!("up to {} V", number(max))),
                (None, None) => None,
            };
            let is_outside_range = min.is_some_and(|min| supply < min) || max.is_some_and(|max| supply > max);
            let is_off_nominal = nominal.is_some_and(|nominal| (supply - nominal).abs() > nominal * super::model::NOMINAL_TOLERANCE);
            // A part that runs on several voltages states a figure for each, and one of them has to be this
            let options = if is_main_side { device.voltage_options() } else { Vec::new() };
            let verdict = match (min.is_some() && max.is_some(), is_outside_range, nominal) {
                _ if !options.is_empty() => {
                    let listed: Vec<String> = options.iter().map(|(voltage, _)| number(*voltage)).collect();
                    Some((device.rated_current(Some(supply)).is_none(), format!("{} V nominal", listed.join(" or "))))
                }
                (true, _, _) | (false, true, _) => Some((is_outside_range, range.clone().unwrap_or_default())),
                (false, false, Some(nominal)) => Some((is_off_nominal, format!("{} V nominal", number(nominal)))),
                // One end of a range that holds says nothing about the other
                (false, false, None) => None,
            };
            let Some((is_wrong, range)) = verdict else {
                if is_main_side {
                    output.missing_on_placement("a device's voltage isn't known", device.placement_id);
                }
                continue;
            };
            // A device takes the voltage of what it's on, so with a source's figure gone it can seem to agree with itself
            if !is_wrong && has_source_of_unknown_voltage(model, hot) {
                output.missing_on_placement("the voltage of what feeds a device isn't known", device.placement_id);
            }
            if is_wrong {
                let working = Working {
                    inputs: vec![WorkingValue::text("device", device.name()), WorkingValue::number("network voltage", supply, "V"), WorkingValue::text("device's voltage", range.clone())],
                    method: "The network's nominal voltage is compared with what the device takes.".to_string(),
                    deciding: Some(WorkingValue::number("network voltage", supply, "V")),
                    ..Working::default()
                };
                let about = if is_main_side { device.placement_id.as_str().to_string() } else { format!("{}:{}", device.placement_id, side.unwrap_or("source")) };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("supply", one_decimal(supply)), ("range", range)]);
                output.push(Finding::of_rule(rule, &about, rule.severity, summary, working).on_placement(device.placement_id));
            }
        }
    }
}

/// A battery or panel on this port's network that states no voltage
fn has_source_of_unknown_voltage(model: &Model, port: usize) -> bool {
    let network = model.network_of_net[model.nets[port]];
    return model.devices.iter().any(|device| {
        let voltage = match device.kind {
            DeviceKind::Battery | DeviceKind::ShoreInlet => device.volts("nominalVoltage"),
            DeviceKind::SolarPanel => device.volts("maxPowerVoltage"),
            _ => return false,
        };
        return voltage.is_none() && device.ports.iter().any(|&other| model.network_of_net[model.nets[other]] == network);
    });
}

/// A part with DC and mains terminals and no side between them: what its behaviour states can't be taken to describe either
fn is_mixed_system(model: &Model, device: usize) -> bool {
    return model.devices[device].kind == DeviceKind::Load && terminals_of_system(model, device, None, false).0.is_some() && terminals_of_system(model, device, None, true).0.is_some();
}

/// Batteries of different chemistries in one bank, however it's wired. A battery that doesn't state its chemistry might be
/// one, so it answers not verified, and a lone battery has nothing to compare.
fn bank_chemistry(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    // Batteries that only share a negative, as a starter and a house battery do on a common ground, aren't a bank
    for batteries in model.banks.iter().map(|bank| bank.batteries.as_slice()).chain(model.unrecognised_banks.iter().map(Vec::as_slice)).filter(|batteries| batteries.len() > 1) {
        let chemistries: BTreeSet<&str> = batteries.iter().filter_map(|&battery| model.devices[battery].text("chemistry")).collect();
        // Batteries of one part can't differ, whatever it states. And two that are known to differ have answered this.
        let is_one_part = batteries.iter().all(|&battery| std::ptr::eq(model.devices[battery].definition, model.devices[batteries[0]].definition));
        if !is_one_part && chemistries.len() < 2 {
            for &battery in batteries.iter().filter(|&&battery| model.devices[battery].text("chemistry").is_none()) {
                output.missing_on_placement("a battery's chemistry isn't known", model.devices[battery].placement_id);
            }
        }
        if chemistries.len() < 2 {
            continue;
        }
        let list: Vec<&str> = chemistries.iter().copied().collect();
        let names: BTreeSet<&str> = batteries.iter().map(|&battery| model.devices[battery].name()).collect();
        let placements: BTreeSet<&PlacementId> = batteries.iter().map(|&battery| model.devices[battery].placement_id).collect();
        let working = Working {
            inputs: vec![WorkingValue::text("batteries", names.iter().copied().collect::<Vec<_>>().join(", ")), WorkingValue::text("chemistries", list.join(", "))],
            method: "The chemistries stated on the batteries of one bank are compared.".to_string(),
            ..Working::default()
        };
        let key = placements.iter().map(|id| id.as_str()).collect::<Vec<_>>().join("+");
        let summary = render(&rule.wording.explanation, &[("device", names.iter().copied().collect::<Vec<_>>().join(" and ")), ("chemistries", list.join(" and "))]);
        output.push(Finding::of_rule(rule, &key, rule.severity, summary, working).on_placements(placements));
    }
}

/// Batteries of different voltages in parallel, or two sources that give one net two voltages
fn bank_mismatch(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for &battery in &model.parallel_unknown {
        output.missing_on_placement("a battery's voltage isn't known", model.devices[battery].placement_id);
    }
    for mismatch in &model.bank_mismatches {
        let names: Vec<&str> = mismatch.batteries.iter().map(|&index| model.devices[index].name()).collect();
        let placements: Vec<&PlacementId> = mismatch.batteries.iter().map(|&index| model.devices[index].placement_id).collect();
        let a = mismatch.voltages.0.unwrap_or(f64::NAN);
        let b = mismatch.voltages.1.unwrap_or(f64::NAN);
        let working = Working {
            inputs: vec![WorkingValue::number("one side", a, "V"), WorkingValue::number("other side", b, "V")],
            method: "Batteries in parallel must share one voltage, or the higher one discharges into the lower.".to_string(),
            deciding: Some(WorkingValue::number("difference", (a - b).abs(), "V")),
            ..Working::default()
        };
        let key = placements.iter().map(|id| id.as_str()).collect::<Vec<_>>().join("+");
        let summary = render(&rule.wording.explanation, &[("device", names.join(" and ")), ("a", one_decimal(a)), ("b", one_decimal(b))]);
        output.push(Finding::of_rule(rule, &key, rule.severity, summary, working).on_placements(placements));
    }
    for conflict in &model.conflicts {
        let names: Vec<&str> = conflict.devices.iter().map(|&index| model.devices[index].name()).collect();
        let placements: Vec<&PlacementId> = conflict.devices.iter().map(|&index| model.devices[index].placement_id).collect();
        let working = Working {
            inputs: vec![WorkingValue::number("one way round", conflict.voltages.0, "V"), WorkingValue::number("the other way round", conflict.voltages.1, "V")],
            method: "Walking from each source's nominal voltage gives one net two different voltages.".to_string(),
            deciding: Some(WorkingValue::number("difference", (conflict.voltages.0 - conflict.voltages.1).abs(), "V")),
            ..Working::default()
        };
        let key = placements.iter().map(|id| id.as_str()).collect::<Vec<_>>().join("+");
        let summary = render(&rule.wording.explanation, &[("device", names.join(" and ")), ("a", one_decimal(conflict.voltages.0)), ("b", one_decimal(conflict.voltages.1))]);
        output.push(Finding::of_rule(rule, &key, rule.severity, summary, working).on_placements(placements));
    }
}

fn series_limit(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    // `test: bank` holds the whole bank to a maker's largest number in one system. A part stating nothing has no such figure to be held to.
    if rule.params.get("test").and_then(FactValue::as_text) == Some("bank") {
        for bank in &model.banks {
            let count = bank.batteries.len();
            let tightest = bank.batteries.iter().filter_map(|&battery| number_of(model.devices[battery].facts, "maxInBank").map(|limit| (limit, battery))).min_by(|a, b| a.0.total_cmp(&b.0));
            let Some((limit, battery)) = tightest else {
                continue;
            };
            if count as f64 > limit {
                let device = &model.devices[battery];
                let working = Working {
                    inputs: vec![WorkingValue::number("batteries in this bank", count as f64, "x"), WorkingValue::number("maker's limit", limit, "x")],
                    method: "The bank's wiring gives how many batteries are in it, compared with the maker's largest.".to_string(),
                    deciding: Some(WorkingValue::number("batteries in this bank", count as f64, "x")),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("series", count.to_string()), ("limit", number(limit))]);
                output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placements(bank.batteries.iter().map(|&each| model.devices[each].placement_id)));
            }
        }
        return;
    }
    for bank in &model.banks {
        for &battery in &bank.batteries {
            let device = &model.devices[battery];
            let Some(limit) = crate::fact::number_of(device.facts, "maxSeries") else {
                if bank.series > 1 {
                    output.missing_on_placement("a battery's series limit isn't known", device.placement_id);
                }
                continue;
            };
            if f64::from(bank.series) > limit {
                let working = Working {
                    inputs: vec![WorkingValue::number("batteries in series", f64::from(bank.series), "x"), WorkingValue::number("maker's limit", limit, "x")],
                    method: "The bank's wiring gives the number in series, compared with the maker's limit.".to_string(),
                    deciding: Some(WorkingValue::number("batteries in series", f64::from(bank.series), "x")),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("series", bank.series.to_string()), ("limit", number(limit))]);
                output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
            }
        }
    }
}

/// Batteries in series have to be the same capacity and the same model, or the fullest overcharges while the emptiest goes too deep
fn series_match(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for &battery in &model.series_unknown {
        output.missing_on_placement("a battery's capacity isn't known", model.devices[battery].placement_id);
    }
    for mismatch in &model.series_mismatches {
        let names: Vec<&str> = mismatch.batteries.iter().map(|&index| model.devices[index].name()).collect();
        let placements: Vec<&PlacementId> = mismatch.batteries.iter().map(|&index| model.devices[index].placement_id).collect();
        let mut inputs = vec![WorkingValue::text("batteries in series", names.join(", "))];
        let mut deciding = None;
        if let Some((a, b)) = mismatch.capacities {
            inputs.push(WorkingValue::number("one side", a, AmpHours::UNIT));
            inputs.push(WorkingValue::number("other side", b, AmpHours::UNIT));
            deciding = Some(WorkingValue::number("difference", (a - b).abs(), AmpHours::UNIT));
        }
        let working = Working {
            inputs,
            method: "Batteries in series carry one current, so each has to hold the same charge. Capacity and model are compared along the string.".to_string(),
            deciding,
            ..Working::default()
        };
        let key = placements.iter().map(|id| id.as_str()).collect::<Vec<_>>().join("+");
        let summary = render(&rule.wording.explanation, &[("device", names.join(" and "))]);
        output.push(Finding::of_rule(rule, &key, rule.severity, summary, working).on_placements(placements));
    }
}

/// A load tapped from inside a series string. A rule with `onlyWhenForbidden` fires only for batteries whose maker forbids it.
fn midpoint_tap(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let only_forbidden = matches!(rule.params.get("onlyWhenForbidden"), Some(FactValue::Flag(true)));
    for bank in &model.banks {
        let forbids = bank.batteries.iter().any(|&battery| model.devices[battery].flag("forbidsMidpointTap") == Some(true));
        if only_forbidden != forbids {
            continue;
        }
        for &net in &bank.midpoints {
            for &device_index in &model.net_devices[net] {
                let device = &model.devices[device_index];
                if !matches!(device.kind, DeviceKind::Load | DeviceKind::Converter | DeviceKind::InverterCharger | DeviceKind::Mppt) {
                    continue;
                }
                let working = Working {
                    inputs: vec![WorkingValue::text("bank", bank.describe()), WorkingValue::text("device", device.name())],
                    method: "The device's port shares a net with the point between two batteries in series.".to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("bank", bank.describe())]);
                output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
            }
        }
    }
}

/// Everything reachable from a node over wires and pass-through devices, stopping at protective ones
fn reach_without(state: &State, start: usize, stops: &[DeviceKind]) -> BTreeSet<usize> {
    return reach_until(state, start, |device| stops.contains(&device.kind));
}

fn reach_until(state: &State, start: usize, stops: impl Fn(&Device) -> bool) -> BTreeSet<usize> {
    let Some(design) = state.design.as_ref() else {
        return BTreeSet::new();
    };
    let mut seen = BTreeSet::new();
    let mut pending = vec![start];
    while let Some(node) = pending.pop() {
        if !seen.insert(node) {
            continue;
        }
        for &position in &state.adjacency[node] {
            let branch = &design.network.branches[position];
            if let Element::Bridge(bridge) = branch.element {
                if stops(&state.model.devices[state.model.bridges[bridge].device]) {
                    continue;
                }
            }
            pending.push(if branch.a == node { branch.b } else { branch.a });
        }
    }
    return seen;
}

/// Parallel strings need their own fuse, so no string reaches another without one
fn string_fuse(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for bank in model.banks.iter().filter(|bank| bank.strings > 1) {
        let tops: Vec<usize> = bank.batteries.iter().copied().filter(|&battery| terminals(model, battery, None).0.is_some_and(|hot| model.nets[hot] == bank.pos_net)).collect();
        for &top in &tops {
            let Some(hot) = terminals(model, top, None).0 else {
                continue;
            };
            let reached = reach_without(state, model.hard[hot], &[DeviceKind::Fuse, DeviceKind::Breaker]);
            let touching_other = tops.iter().any(|&other| other != top && terminals(model, other, None).0.is_some_and(|other_hot| reached.contains(&model.hard[other_hot])));
            if touching_other {
                let device = &model.devices[top];
                let working = Working {
                    inputs: vec![WorkingValue::text("bank", bank.describe()), WorkingValue::number("strings", f64::from(bank.strings), "x")],
                    method: "From this string's positive terminal the connection reaches another string with no fuse in between.".to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("bank", bank.describe())]);
                output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
            }
        }
    }
}

/// The cable leaving a parallel bank should have at least the string area times the strings
fn main_cable_area(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for bank in model.banks.iter().filter(|bank| bank.strings > 1) {
        let in_bank = |circuit: &&Circuit| model.network_of_net[model.nets[model.wires[circuit.wires[0]].a]] == model.network_of_net[bank.pos_net];
        let Some(string_area) = state.circuits.iter().filter(in_bank).filter(|circuit| circuit.parallel_strings.is_some()).filter_map(|circuit| circuit.area).reduce(f64::max) else {
            output.missing_on_placement("the cable each string of a bank uses isn't known", model.devices[bank.batteries[0]].placement_id);
            continue;
        };
        let needed = string_area * f64::from(bank.strings);
        // The cable all the strings go through, read from the known currents and what an unknown device would draw alike, so
        // a device with no figure doesn't make a branch look like the main cable
        let ib_bank = bank_flow(state, bank, |design| &design.discharge);
        let unknown_bank = bank_flow(state, bank, |design| &design.unknown_draw);
        let charge_bank = bank_flow(state, bank, |design| &design.charge);
        // A device's lead behind its own fuse is that device's cable: the bank's own fuses are the first on the way from it
        let bank_fuses: BTreeSet<usize> = bank_terminals(model, bank).into_iter().flat_map(|(_, hot)| bare_zone(state, hot).fuses.into_keys()).collect();
        // and there's a cable before it for the bank's current to go through
        let has_shared_cable = state.circuits.iter().filter(in_bank).any(|circuit| circuit.parallel_strings.is_none() && !circuit.ends_at_device && circuit.class != super::sizing::CircuitClass::Ac && ib_bank.unwrap_or(0.0) > 1e-4 && circuit_flow(state, circuit, |design| &design.discharge) >= ib_bank.unwrap_or(0.0) * 0.999);
        for circuit in state.circuits.iter().filter(in_bank) {
            // An alternator's lead feeds the bank, and the vehicle's wiring has its own guide
            let is_alternator_lead = circuit.device.is_some_and(|(device, _)| model.devices[device].kind == DeviceKind::Alternator) || circuit.is_stated_vehicle_side;
            let has_own_fuse = has_shared_cable && circuit.ends_at_device && circuit.protection.iter().any(|fuse| !bank_fuses.contains(fuse));
            if is_alternator_lead || has_own_fuse {
                continue;
            }
            // It carries everything the bank feeds. A small load elsewhere still means this cable isn't the shared one.
            let carries_all = |bank_amps: Option<f64>, currents: fn(&super::solver::DesignCurrents) -> &Vec<f64>| -> bool {
                let bank_amps = bank_amps.unwrap_or(0.0);
                return bank_amps <= 1e-4 || circuit_flow(state, circuit, currents) >= bank_amps * 0.999;
            };
            // A device's own cable is the shared one only when nothing else is on the bank, chargers included
            let is_alone_or_shared = !circuit.ends_at_device || carries_all(charge_bank, |design| &design.charge);
            let is_main = circuit.parallel_strings.is_none() && circuit.class != super::sizing::CircuitClass::Ac && circuit.is_system_cable() && is_alone_or_shared && (ib_bank.unwrap_or(0.0) > 1e-4 || unknown_bank.unwrap_or(0.0) > 1e-4) && carries_all(ib_bank, |design| &design.discharge) && carries_all(unknown_bank, |design| &design.unknown_draw);
            if !is_main {
                continue;
            }
            let Some(area) = circuit.area else {
                output.missing_on_run("a main cable's size isn't known", &circuit.run_id);
                continue;
            };
            if area * f64::from(circuit.parallel) + 1e-9 < needed {
                let working = Working {
                    inputs: vec![WorkingValue::number("string cable", string_area, "mm2"), WorkingValue::number("strings", f64::from(bank.strings), "x"), WorkingValue::number("main cable", area, "mm2")],
                    method: "The cable leaving the bank carries all strings together.".to_string(),
                    formula: Some(format!("{} mm² × {} = {} mm², and the main cable is {} mm²", number(string_area), bank.strings, number(needed), number(area))),
                    deciding: Some(WorkingValue::number("needed", needed, "mm2")),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("run", run_label(model, circuit)), ("needed", number(needed)), ("area", number(area))]);
                output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
            }
        }
    }
}

/// Lengths along a bank's cables from a node, in metres. Fuses and switches on the way add nothing. Null where a confirmed
/// length is missing on the way.
fn distances_from(state: &State, start: usize) -> BTreeMap<usize, Option<f64>> {
    let model = &state.model;
    let mut found: BTreeMap<usize, Option<f64>> = BTreeMap::new();
    let Some(design) = state.design.as_ref() else {
        return found;
    };
    found.insert(start, Some(0.0));
    let mut changed = true;
    while changed {
        changed = false;
        let known: Vec<(usize, Option<f64>)> = found.iter().map(|(node, distance)| (*node, *distance)).collect();
        for (node, distance) in known {
            for &position in &state.adjacency[node] {
                let branch = &design.network.branches[position];
                let next = if branch.a == node { branch.b } else { branch.a };
                let step = match branch.element {
                    Element::Wire(wire) => model.wires[wire].length,
                    Element::Bridge(_) => Some(0.0),
                };
                let total = distance.zip(step).map(|(a, b)| a + b);
                let is_better = match found.get(&next) {
                    None => true,
                    Some(existing) => match (existing, total) {
                        (Some(old), Some(new)) => new < *old - 1e-9,
                        (None, Some(_)) => true,
                        _ => false,
                    },
                };
                if is_better {
                    found.insert(next, total);
                    changed = true;
                }
            }
        }
    }
    return found;
}

/// The least the way from a node can be: what's confirmed, and a cable with no confirmed length counting as a little
fn at_least_from(state: &State, start: usize) -> BTreeMap<usize, f64> {
    let model = &state.model;
    let mut found: BTreeMap<usize, f64> = BTreeMap::new();
    let Some(design) = state.design.as_ref() else {
        return found;
    };
    found.insert(start, 0.0);
    let mut pending = vec![start];
    while let Some(node) = pending.pop() {
        let here = found[&node];
        for &position in &state.adjacency[node] {
            let branch = &design.network.branches[position];
            let next = if branch.a == node { branch.b } else { branch.a };
            let step = match branch.element {
                Element::Wire(wire) => model.wires[wire].length.unwrap_or(SOME_LENGTH),
                Element::Bridge(_) => 0.0,
            };
            if found.get(&next).is_none_or(|existing| here + step < *existing - 1e-12) {
                found.insert(next, here + step);
                pending.push(next);
            }
        }
    }
    return found;
}

/// What an unconfirmed cable counts as when only the least it can be matters, in metres
const SOME_LENGTH: f64 = 1e-6;

/// Where a bank's strings meet on one pole: the point nearest the strings that every way from a string to what it feeds has
/// to pass
fn meeting_point(state: &State, starts: &[usize], targets: &[usize]) -> Option<usize> {
    let design = state.design.as_ref()?;
    let reach_avoiding = |start: usize, avoided: usize| -> BTreeSet<usize> {
        let mut seen = BTreeSet::new();
        let mut pending = vec![start];
        while let Some(node) = pending.pop() {
            if node == avoided || !seen.insert(node) {
                continue;
            }
            for &position in &state.adjacency[node] {
                let branch = &design.network.branches[position];
                pending.push(if branch.a == node { branch.b } else { branch.a });
            }
        }
        return seen;
    };
    let every_node: BTreeSet<usize> = starts.iter().flat_map(|&start| reach_avoiding(start, usize::MAX)).collect();
    let distances: Vec<BTreeMap<usize, Option<f64>>> = starts.iter().map(|&start| distances_from(state, start)).collect();
    let total = |node: usize| -> f64 { distances.iter().filter_map(|from| from.get(&node).copied().flatten()).sum() };
    return every_node.into_iter().filter(|&candidate| starts.iter().all(|&start| !reach_avoiding(start, candidate).iter().any(|node| targets.contains(node)))).min_by(|&a, &b| total(a).total_cmp(&total(b)));
}

/// A parallel bank shares current evenly only when each string has the same length of cable to where the bank is taken off,
/// which is what connecting it diagonally or through equal cables to busbars does
fn bank_take_off(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let tolerance = rule.params.get("lengthTolerancePercent").and_then(FactValue::as_number).unwrap_or(5.0) / 100.0;
    for bank in model.banks.iter().filter(|bank| bank.strings > 1) {
        let network = model.network_of_net[bank.pos_net];
        let mut hot_targets = Vec::new();
        let mut cold_targets = Vec::new();
        for (index, device) in model.devices.iter().enumerate().filter(|(_, device)| device.kind != DeviceKind::Battery && !device.kind.is_pass_through() && device.kind != DeviceKind::Chassis) {
            let sides: &[Option<&str>] = match device.kind {
                DeviceKind::Converter => &[Some("input"), Some("output")],
                DeviceKind::Mppt => &[Some("output")],
                DeviceKind::InverterCharger => &[Some("dc")],
                _ => &[None],
            };
            for side in sides {
                let (hot, cold) = terminals_of_system(model, index, *side, false);
                if let (Some(hot), Some(cold)) = (hot, cold) {
                    if model.network_of_net[model.nets[hot]] == network {
                        hot_targets.push(model.hard[hot]);
                        cold_targets.push(model.hard[cold]);
                    }
                }
            }
        }
        // Nothing drawn off the bank yet, so nothing to compare
        if hot_targets.is_empty() {
            continue;
        }
        let tops: Vec<usize> = bank.batteries.iter().copied().filter(|&battery| terminals(model, battery, None).0.is_some_and(|hot| model.nets[hot] == bank.pos_net)).collect();
        let hot_starts: Vec<usize> = tops.iter().filter_map(|&top| terminals(model, top, None).0).map(|port| model.hard[port]).collect();
        let bottoms: Vec<usize> = tops.iter().map(|&top| string_ends(model, top).1.first().copied().unwrap_or(top)).collect();
        let cold_starts: Vec<usize> = bottoms.iter().filter_map(|&bottom| terminals(model, bottom, None).1).map(|port| model.hard[port]).collect();
        let first_battery = model.devices[bank.batteries[0]].placement_id;
        let (Some(pos_point), Some(neg_point)) = (meeting_point(state, &hot_starts, &hot_targets), meeting_point(state, &cold_starts, &cold_targets)) else {
            output.missing_on_placement("a bank is taken off at several points, so how evenly its strings share can't be read", first_battery);
            continue;
        };
        let lengths: Vec<Option<f64>> = hot_starts.iter().zip(&cold_starts).map(|(&hot, &cold)| {
            let up = distances_from(state, hot).get(&pos_point).copied().flatten();
            let down = distances_from(state, cold).get(&neg_point).copied().flatten();
            return up.zip(down).map(|(a, b)| a + b);
        }).collect();
        // A cable has some length, however little is confirmed of it. So a string with none against one with a cable has
        // answered this, and so has what's confirmed already being past what another can be.
        let at_least: Vec<f64> = hot_starts.iter().zip(&cold_starts).map(|(&hot, &cold)| at_least_from(state, hot).get(&pos_point).copied().unwrap_or(0.0) + at_least_from(state, cold).get(&neg_point).copied().unwrap_or(0.0)).collect();
        let longest_at_least = at_least.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let shortest_known = lengths.iter().flatten().copied().fold(f64::INFINITY, f64::min);
        let is_settled_uneven = shortest_known.is_finite() && longest_at_least - shortest_known > tolerance * longest_at_least && longest_at_least > 0.0;
        if lengths.iter().any(Option::is_none) && !is_settled_uneven {
            output.missing_on_placement("a length on the way from a string to where its bank is taken off isn't confirmed", first_battery);
            continue;
        }
        let shortest = shortest_known;
        let is_longest_known = lengths.iter().all(Option::is_some);
        let longest = if is_longest_known { lengths.iter().flatten().copied().fold(f64::NEG_INFINITY, f64::max) } else { longest_at_least };
        if longest - shortest > tolerance * longest + 1e-9 || is_settled_uneven {
            let working = Working {
                inputs: vec![WorkingValue::text("bank", bank.describe()), WorkingValue::number("shortest way", shortest, "m"), WorkingValue::number("longest way", longest, "m")],
                method: "Each string's cable, positive and negative together, is measured to where the bank is taken off. Current divides by resistance, so a shorter way carries more.".to_string(),
                formula: Some(format!("{} m against {} m", number(shortest), number(longest))),
                deciding: Some(WorkingValue::number("longest way", longest, "m")),
                assumptions: if is_longest_known { Vec::new() } else { vec!["A cable on the longest way has no confirmed length, so this is the least it can be".to_string()] },
                ..Working::default()
            };
            let placements: BTreeSet<&PlacementId> = bank.batteries.iter().map(|&battery| model.devices[battery].placement_id).collect();
            let key = placements.iter().next().map_or(String::new(), |id| id.as_str().to_string());
            let longest_said = if is_longest_known { number(longest) } else { format!("more than {}", number(longest)) };
            let summary = render(&rule.wording.explanation, &[("bank", bank.describe()), ("shortest", number(shortest)), ("longest", longest_said)]);
            output.push(Finding::of_rule(rule, &key, rule.severity, summary, working).on_placements(placements));
        }
    }
}

/// What leaves a bank's positive terminals, in one of the design's sets of currents
fn bank_flow(state: &State, bank: &super::model::Bank, currents: fn(&super::solver::DesignCurrents) -> &Vec<f64>) -> Option<f64> {
    let model = &state.model;
    let design = state.design.as_ref()?;
    let values = currents(design);
    let mut total = 0.0;
    for &battery in &bank.batteries {
        let (Some(hot), _) = terminals(model, battery, None) else {
            continue;
        };
        if model.nets[hot] != bank.pos_net {
            continue;
        }
        let node = model.hard[hot];
        let flow: f64 = state.adjacency[node].iter().map(|&position| {
            let branch = &design.network.branches[position];
            let current = values[position];
            return if branch.a == node { current } else { -current };
        }).sum();
        total += flow.abs();
    }
    return Some(total);
}

/// What a run carries in one of the design's sets of currents, its parallel conductors together
fn circuit_flow(state: &State, circuit: &Circuit, currents: fn(&super::solver::DesignCurrents) -> &Vec<f64>) -> f64 {
    let Some(design) = state.design.as_ref() else {
        return 0.0;
    };
    let values = currents(design);
    let highest = design.network.branches.iter().enumerate().filter(|(_, branch)| matches!(branch.element, Element::Wire(wire) if circuit.wires.contains(&wire))).map(|(position, _)| values[position].abs()).fold(0.0, f64::max);
    return highest * f64::from(circuit.parallel);
}

/// A device fed from a battery with no fuse or breaker on either pole. `test: negative-only` asks instead for a device whose
/// only fuse is in its negative, which leaves the positive open to a fault against the chassis.
fn unfused_branch(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let stops = [DeviceKind::Fuse, DeviceKind::Breaker];
    let is_negative_only = rule.params.get("test").and_then(FactValue::as_text) == Some("negative-only");
    for bank in model.banks.iter().chain(&model.unread_banks) {
        // A bank with several strings reaches through each string's own terminals
        let mut from_positive = BTreeSet::new();
        let mut from_negative = BTreeSet::new();
        for &battery in &bank.batteries {
            let (hot, cold) = terminals(model, battery, None);
            if let Some(hot) = hot.filter(|&hot| model.nets[hot] == bank.pos_net) {
                from_positive.extend(reach_without(state, model.hard[hot], &stops));
            }
            if let Some(cold) = cold.filter(|&cold| model.nets[cold] == bank.neg_net) {
                from_negative.extend(reach_without(state, model.hard[cold], &stops));
            }
        }
        for (index, device) in model.devices.iter().enumerate() {
            let side = match device.kind {
                DeviceKind::Load => None,
                DeviceKind::Monitor if !is_negative_only => None,
                DeviceKind::Converter => Some("input"),
                DeviceKind::InverterCharger => Some("dc"),
                _ => continue,
            };
            let (Some(hot), Some(cold)) = terminals(model, index, side) else {
                continue;
            };
            // A return not drawn yet is no fuse on it
            let is_bare_on_return = from_negative.contains(&model.hard[cold]) || !model.wired_ports[cold];
            let is_wired_back = model.nets[cold] == bank.neg_net;
            let is_bare_on_positive = from_positive.contains(&model.hard[hot]);
            let is_finding = if is_negative_only {
                if is_bare_on_return || !is_wired_back {
                    continue;
                }
                match positive_stands_above_negative(state, bank, hot, cold) {
                    Ok(is_above) => is_bare_on_positive || is_above,
                    Err(()) => {
                        output.missing_on_placement(FUSE_RATING_REASON, device.placement_id);
                        continue;
                    }
                }
            } else {
                is_bare_on_positive && is_bare_on_return
            };
            if is_finding {
                // A maker can let its own fuse answer for the cable up to a stated length, and only that far
                let allowed = known::<crate::units::Metres>(device.facts, "internalFuseMaxCable").filter(|_| !is_negative_only && device.flag("hasInternalFuse") == Some(true));
                let way = allowed.and_then(|_| {
                    let (terminal, _) = terminals(model, bank.batteries[0], None);
                    return distances_from(state, model.hard[terminal?]).get(&model.hard[hot]).copied().flatten();
                });
                // What's confirmed already past the length it's allowed has answered this
                let at_least = allowed.and_then(|_| terminals(model, bank.batteries[0], None).0.and_then(|terminal| at_least_from(state, model.hard[terminal]).get(&model.hard[hot]).copied()));
                let is_past_it_already = allowed.zip(at_least).is_some_and(|(allowed, at_least)| at_least > allowed + 1e-9);
                if allowed.is_some() && way.is_none() && !is_past_it_already {
                    output.missing_on_placement("a length isn't confirmed", device.placement_id);
                    continue;
                }
                if allowed.zip(way).is_some_and(|(allowed, way)| way <= allowed + 1e-9) {
                    continue;
                }
                let method = if is_negative_only { "Following the connections from the battery's positive reaches this device past nothing as small as the fuse in its negative." } else { "Following the connections from the battery's two terminals reaches this device on both poles with no fuse or breaker on the way." };
                let mut inputs = vec![WorkingValue::text("device", device.name()), WorkingValue::text("bank", bank.describe())];
                if let (Some(allowed), Some(way)) = (allowed, way) {
                    inputs.push(WorkingValue::number("cable from the battery", way, "m"));
                    inputs.push(WorkingValue::number("its maker lets its internal fuse cover", allowed, "m"));
                    let last = model.wires.iter().find(|wire| wire.a == hot || wire.b == hot).and_then(|wire| wire.length);
                    if let Some(last) = last {
                        inputs.push(WorkingValue::number("last cable to it", last, "m"));
                    }
                }
                let working = Working {
                    inputs,
                    method: method.to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string())]);
                output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
            }
        }
    }
}

/// Says outright what nothing protects where no other rule names it, by `test`. `output`: a charger's output that reaches a battery with
/// no fuse on either pole, as a fault on that cable is fed from the battery. `pv`: a solar cable with no fuse that can't carry what the
/// array gives on a short, which is the case a fuse on the way is asked for.
fn unprotected_cable(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let stops = [DeviceKind::Fuse, DeviceKind::Breaker];
    if rule.params.get("test").and_then(FactValue::as_text) == Some("pv") {
        let Some(data) = data_of(state) else {
            return;
        };
        for (index, device) in model.devices.iter().enumerate().filter(|(_, device)| device.kind == DeviceKind::Mppt) {
            let (Some(hot), Some(_)) = terminals(model, index, Some("input")) else {
                continue;
            };
            let network = model.network_of_net[model.nets[hot]];
            let panels: Vec<&Device> = model.devices.iter().filter(|candidate| candidate.kind == DeviceKind::SolarPanel && candidate.ports.iter().any(|&port| model.network_of_net[model.nets[port]] == network)).collect();
            if panels.is_empty() {
                continue;
            }
            let bare = reach_without(state, model.hard[hot], &stops);
            let cables: Vec<&Circuit> = state.circuits.iter().filter(|circuit| !circuit.is_earth_conductor && circuit.wires.iter().any(|&wire| bare.contains(&model.hard[model.wires[wire].a]) || bare.contains(&model.hard[model.wires[wire].b]))).collect();
            let Some(isc) = known::<Amps>(panels[0].facts, "shortCircuitCurrent") else {
                if !cables.is_empty() {
                    output.missing_on_placement("a panel's short-circuit current isn't known", device.placement_id);
                }
                continue;
            };
            let array = isc * f64::from(pv_layout(state, &panels).1);
            for circuit in cables {
                let Some(area) = circuit.area else {
                    continue;
                };
                let Some(capacity) = capacity(circuit, data, area) else {
                    continue;
                };
                if array <= capacity.iz {
                    continue;
                }
                if array <= capacity.best {
                    output.unverified_failure("a solar cable only falls short of the array's short-circuit current going by what's assumed here", circuit, run_label(model, circuit), format!("{} A against {} A", one_decimal(array), one_decimal(capacity.iz)), capacity.assumptions);
                    continue;
                }
                let is_at_its_kindest = capacity.rests_on_conditions();
                let capacity = if is_at_its_kindest { capacity.at_its_kindest() } else { capacity };
                let working = Working {
                    inputs: vec![WorkingValue::number("the array's short-circuit current", array, "A"), WorkingValue::number("capacity here", capacity.iz, "A")],
                    method: "With no fuse on the way, a solar cable has to carry all the array gives on a short.".to_string(),
                    deciding: Some(WorkingValue::number("the array's short-circuit current", array, "A")),
                    assumptions: capacity.assumptions.clone(),
                    ..Working::default()
                };
                let mut summary = render(&rule.wording.explanation, &[("run", run_label(model, circuit)), ("device", device.name().to_string()), ("current", one_decimal(array)), ("capacity", one_decimal(capacity.iz))]);
                if is_at_its_kindest {
                    summary = format!("{summary} {AT_ITS_KINDEST}");
                }
                output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placement(device.placement_id));
            }
        }
        return;
    }
    for bank in model.banks.iter().chain(&model.unread_banks) {
        let mut from_positive = BTreeSet::new();
        let mut from_negative = BTreeSet::new();
        let mut hot_terminals = Vec::new();
        for &battery in &bank.batteries {
            let (hot, cold) = terminals(model, battery, None);
            if let Some(hot) = hot.filter(|&hot| model.nets[hot] == bank.pos_net) {
                from_positive.extend(reach_without(state, model.hard[hot], &stops));
                hot_terminals.push(hot);
            }
            if let Some(cold) = cold.filter(|&cold| model.nets[cold] == bank.neg_net) {
                from_negative.extend(reach_without(state, model.hard[cold], &stops));
            }
        }
        for (index, device) in model.devices.iter().enumerate().filter(|(_, device)| device.kind == DeviceKind::Converter) {
            let (Some(hot), Some(cold)) = terminals(model, index, Some("output")) else {
                continue;
            };
            let is_bare_on_return = from_negative.contains(&model.hard[cold]) || !model.wired_ports[cold];
            if !from_positive.contains(&model.hard[hot]) || !is_bare_on_return {
                continue;
            }
            let battery = &model.devices[bank.batteries[0]];
            let way = model.path_to_any(hot, &hot_terminals);
            let working = Working {
                inputs: vec![WorkingValue::text("device", device.name()), WorkingValue::text("battery", battery.name())],
                method: "Following the connections from the battery's two terminals reaches this output on both poles with no fuse or breaker on the way.".to_string(),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("battery", battery.name().to_string())]);
            let mut finding = Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(battery.placement_id).on_placement(device.placement_id);
            finding.run_ids = way.iter().map(|&wire| model.wires[wire].run_id).collect::<BTreeSet<_>>().into_iter().cloned().collect();
            output.push(finding);
        }
    }
}

/// Whether what feeds a device's positive is larger than the fuse on its return, so the return's fuse is the one sized for it and
/// a fault from the positive to the chassis passes it by. Nothing feeding it reads as not larger. An unknown rating is an `Err`.
fn positive_stands_above_negative(state: &State, bank: &super::model::Bank, hot: usize, cold: usize) -> Result<bool, ()> {
    let model = &state.model;
    let terminals_of = |is_hot: bool| -> BTreeSet<usize> {
        return bank.batteries.iter().filter_map(|&battery| {
            let (battery_hot, battery_cold) = terminals(model, battery, None);
            return if is_hot { battery_hot.filter(|&port| model.nets[port] == bank.pos_net) } else { battery_cold.filter(|&port| model.nets[port] == bank.neg_net) };
        }).map(|port| model.hard[port]).collect();
    };
    let is_stop = |device: &Device| device.kind.is_protective();
    // The first fuses out from a terminal of the device, on the way to the bank
    let first_fuses = |start: usize, ends: &BTreeSet<usize>| -> Vec<usize> {
        let near = reach_until(state, model.hard[start], is_stop);
        let mut found = BTreeSet::new();
        for bridge in &model.bridges {
            let (a, b) = (model.hard[bridge.a], model.hard[bridge.b]);
            if !model.devices[bridge.device].kind.is_protective() || near.contains(&a) == near.contains(&b) {
                continue;
            }
            let far = if near.contains(&a) { b } else { a };
            let beyond = reach_until(state, far, |device| std::ptr::eq(device, &model.devices[bridge.device]));
            if !beyond.is_disjoint(ends) {
                found.insert(bridge.device);
            }
        }
        return found.into_iter().collect();
    };
    let rating_of = |device: usize| known::<Amps>(model.devices[device].facts, "rating").ok_or(());
    let feeding = first_fuses(hot, &terminals_of(true));
    let returning = first_fuses(cold, &terminals_of(false));
    if feeding.is_empty() || returning.is_empty() {
        return Ok(false);
    }
    let feeding_rating = feeding.iter().map(|&device| rating_of(device)).sum::<Result<f64, ()>>()?;
    let returning_rating = returning.iter().map(|&device| rating_of(device)).try_fold(f64::INFINITY, |lowest, rating| rating.map(|rating| lowest.min(rating)))?;
    return Ok(feeding_rating > returning_rating + 1e-9);
}

/// Two inverters behind the same fuse, each should have its own
fn shared_inverter_fuse(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let mut by_fuse: BTreeMap<usize, BTreeSet<usize>> = BTreeMap::new();
    for circuit in &state.circuits {
        let Some((device, port)) = circuit.device else {
            continue;
        };
        // On the mains side a shared breaker is what's meant to be there
        if state.model.devices[device].kind != DeviceKind::InverterCharger || !matches!(state.model.ports[port].side, None | Some("dc")) {
            continue;
        }
        for &fuse in &circuit.protection {
            by_fuse.entry(fuse).or_default().insert(device);
        }
    }
    for (fuse, inverters) in by_fuse {
        if inverters.len() < 2 {
            continue;
        }
        let names: Vec<&str> = inverters.iter().map(|&index| state.model.devices[index].name()).collect();
        let fuse_device = &state.model.devices[fuse];
        let working = Working {
            inputs: vec![WorkingValue::text("fuse", fuse_device.name()), WorkingValue::text("inverters", names.join(", "))],
            method: "The design current of each inverter comes through this one fuse.".to_string(),
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("device", fuse_device.name().to_string()), ("count", inverters.len().to_string())]);
        output.push(Finding::of_rule(rule, fuse_device.placement_id.as_str(), rule.severity, summary, working).on_placement(fuse_device.placement_id).on_placements(inverters.iter().map(|&index| state.model.devices[index].placement_id)));
    }
}

/// `chemistry` limits the rule to that bank type, `otherChemistry` to the others
fn interrupt_rating(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let Some(data) = data_of(state) else {
        return;
    };
    let chemistry = rule.params.get("chemistry").and_then(FactValue::as_text);
    let is_other = matches!(rule.params.get("otherChemistry"), Some(FactValue::Flag(true)));
    for bank in &model.banks {
        let is_of_type = chemistry.is_some_and(|wanted| bank.batteries.iter().any(|&battery| model.devices[battery].text("chemistry") == Some(wanted)));
        if chemistry.is_some() && is_of_type == is_other {
            continue;
        }
        let network = model.network_of_net[bank.pos_net];
        let isc: Option<f64> = bank.batteries.iter().map(|&battery| battery_isc(&model.devices[battery])).try_fold(f64::INFINITY, |lowest, value| value.map(|value| lowest.min(value))).map(|value| value * f64::from(bank.strings));
        let is_from_measurement = bank.batteries.iter().any(|&battery| known::<Amps>(model.devices[battery].facts, "shortCircuitCurrent").is_none());
        let voltage = bank_max_voltage(model, bank).or(bank.nominal);
        // Victron's wording: at least one fuse in the line must carry the rating, so the highest on the path decides
        for (index, device) in model.devices.iter().enumerate() {
            if !device.kind.is_protective() || is_on_mains(model, device) || device.ports.first().is_none_or(|&port| model.network_of_net[model.nets[port]] != network) {
                continue;
            }
            let Some((rating, from_family)) = interrupt_of(device, data, voltage) else {
                output.missing_on_placement(if is_unchosen(device) { FUSE_RATING_REASON } else { "a fuse's interrupt rating at this voltage isn't known" }, device.placement_id);
                continue;
            };
            let Some(isc) = isc else {
                output.missing_on_placement("the battery's short-circuit current isn't published", device.placement_id);
                continue;
            };
            if rating < isc && !backed_up(state, bank, index, data, voltage, isc) {
                if let Some(note) = from_family {
                    output.unverified_on_placement("a fuse only falls short by its family's typical interrupt rating", device.placement_id, device.name(), format!("{} A against {} A", number(rating), number(isc)), vec![note]);
                    continue;
                }
                let working = Working {
                    inputs: vec![WorkingValue::number("prospective short-circuit current", isc, "A"), WorkingValue::number("interrupt rating", rating, "A"), WorkingValue::text("bank", bank.describe())],
                    method: "At least one fuse on the path from the bank needs an interrupt rating at or above the bank's short-circuit current.".to_string(),
                    formula: Some(format!("{} A < {} A", number(rating), number(isc))),
                    deciding: Some(WorkingValue::number("interrupt rating", rating, "A")),
                    formula_id: Some("interrupt-rating".to_string()),
                    assumptions: if is_from_measurement { vec!["The short-circuit current comes from a resistance you entered as measured, and not from the battery's maker".to_string()] } else { Vec::new() },
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("rating", number(rating)), ("isc", number(isc))]);
                output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
            }
        }
    }
}

/// A fuse or holder that doesn't say what it is: no rating, and no family to go by, so what it interrupts or stands waits on which fuse it is
fn is_unchosen(device: &Device) -> bool {
    return known::<Amps>(device.facts, "rating").is_none() && device.text("family").is_none();
}

/// A part on the mains side, which a bond between neutral and chassis puts in one network with the DC side
fn is_on_mains(model: &Model, device: &Device) -> bool {
    return device.ports.iter().any(|&port| model.ports[port].polarity.is_some_and(Polarity::is_ac) || model.is_ac_net(model.nets[port]));
}

fn bank_max_voltage(model: &Model, bank: &super::model::Bank) -> Option<f64> {
    let mut highest: Option<f64> = None;
    for &battery in &bank.batteries {
        if let Some(charge) = model.devices[battery].volts("chargeVoltage") {
            highest = Some(highest.map_or(charge, |value: f64| value.max(charge)));
        }
    }
    return highest.map(|value| value * f64::from(bank.series));
}

/// What a fuse interrupts at this voltage, and what to say when it's its family's figure and not its own
fn interrupt_of(device: &Device, data: &SizingData, voltage: Option<f64>) -> Option<(f64, Option<String>)> {
    if let Some(amps) = known::<Amps>(device.facts, "interruptRating") {
        return Some((amps, None));
    }
    let family = data.family(device.text("family")?)?;
    let amps = family.interrupt_at(voltage?)?;
    return Some((amps, Some(family.typical(&format!("An interrupt rating of {} A", number(amps))))));
}

/// True when another device in series with this one carries the rating: the source asks for at least one in the line
fn backed_up(state: &State, bank: &super::model::Bank, fuse: usize, data: &SizingData, voltage: Option<f64>, isc: f64) -> bool {
    let model = &state.model;
    for (index, device) in model.devices.iter().enumerate() {
        if index == fuse || !device.kind.is_protective() {
            continue;
        }
        let Some((rating, _)) = interrupt_of(device, data, voltage) else {
            continue;
        };
        if rating < isc {
            continue;
        }
        // It backs this one up when, seen from the bank, this fuse is out of reach without crossing it
        for &battery in &bank.batteries {
            let Some(hot) = terminals(model, battery, None).0 else {
                continue;
            };
            let weak_port = model.devices[fuse].ports[0];
            let strong_port = device.ports[0];
            let is_strong_nearer = !reach_excluding(state, model.hard[hot], device).contains(&model.hard[weak_port]);
            let is_weak_nearer = !reach_excluding(state, model.hard[hot], &model.devices[fuse]).contains(&model.hard[strong_port]);
            if is_strong_nearer || is_weak_nearer {
                return true;
            }
        }
    }
    return false;
}

fn reach_excluding(state: &State, start: usize, excluded: &Device) -> BTreeSet<usize> {
    return reach_until(state, start, |device| std::ptr::eq(device, excluded));
}

fn fuse_voltage(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let Some(data) = data_of(state) else {
        return;
    };
    for device in model.devices.iter().filter(|device| device.kind.is_protective()) {
        let stated = device.volts("maxVoltage");
        let family = device.text("family").and_then(|id| data.family(id));
        let Some(rated) = stated.or_else(|| family.and_then(|family| family.max_voltage)) else {
            output.missing_on_placement(if is_unchosen(device) { FUSE_RATING_REASON } else { "a fuse's voltage rating isn't known" }, device.placement_id);
            continue;
        };
        let Some(port) = device.ports.first() else {
            continue;
        };
        let banks = if is_on_mains(model, device) { Vec::new() } else { model.banks_of_net(model.nets[*port]) };
        let highest = banks.iter().filter_map(|bank| bank_max_voltage(model, bank)).reduce(f64::max).or_else(|| model.system_voltage(model.nets[*port]));
        let Some(highest) = highest else {
            output.missing_on_placement("the highest voltage on this fuse's network isn't known", device.placement_id);
            continue;
        };
        if rated < highest {
            if let (None, Some(family)) = (stated, family) {
                output.unverified_on_placement("a fuse only falls short by its family's typical voltage rating", device.placement_id, device.name(), format!("{} V against {} V", number(rated), number(highest)), vec![family.typical(&format!("A voltage rating of {} V", number(rated)))]);
                continue;
            }
            let working = Working {
                inputs: vec![WorkingValue::number("fuse voltage rating", rated, "V"), WorkingValue::number("highest voltage in the system", highest, "V")],
                method: "A fuse's voltage rating has to be at least the highest voltage it can see.".to_string(),
                formula: Some(format!("{} V < {} V", number(rated), number(highest))),
                deciding: Some(WorkingValue::number("highest voltage in the system", highest, "V")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("rated", number(rated)), ("highest", number(highest))]);
            output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
        }
    }
}

fn short_circuit_only(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let Some(data) = data_of(state) else {
        return;
    };
    let mut reported: BTreeSet<usize> = BTreeSet::new();
    for (circuit, index) in state.circuits.iter().flat_map(|circuit| circuit.protection.iter().map(move |&index| (circuit, index))) {
        let device = &state.model.devices[index];
        let Some(rating) = known::<Amps>(device.facts, "rating") else {
            output.missing_on_placement(FUSE_RATING_REASON, device.placement_id);
            continue;
        };
        let family = device.text("family").and_then(|id| data.family(id));
        if family.is_none() && device.flag("isShortCircuitOnly").is_none() {
            output.missing_on_placement("whether this fuse protects against overload isn't known, as its family isn't", device.placement_id);
            continue;
        }
        let stated = device.flag("isShortCircuitOnly");
        // Only the family's table says so, and this part doesn't
        if stated.is_none() && family.is_some_and(|family| family.is_short_circuit_only(rating)) {
            if reported.insert(index) {
                let note = family.map(|family| family.typical(&format!("Short-circuit protection only at {} A", number(rating)))).unwrap_or_default();
                output.unverified_on_placement("a fuse is short-circuit protection only by its family's table", device.placement_id, device.name(), format!("{} A", number(rating)), vec![note]);
            }
            continue;
        }
        let is_only = stated == Some(true);
        if is_only && reported.insert(index) {
            let working = Working {
                inputs: vec![WorkingValue::text("fuse", device.name()), WorkingValue::number("rating", rating, "A")],
                method: "The maker rates this size for short circuits only, so it isn't overload protection.".to_string(),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("rating", number(rating))]);
            output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id).on_run(&circuit.run_id));
        }
    }
}

/// `test: range` holds a device to the range its maker prints, `value` to the single fuse it names.
fn device_fuse_range(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let test = rule.params.get("test").and_then(FactValue::as_text).unwrap_or("range");
    if test == "required" {
        required_fuse(rule, state, output);
        return;
    }
    // A device's maker means the fuse nearest it, which is the smallest on its way. A bigger one further up protects its own cable.
    let mut nearest: BTreeMap<usize, f64> = BTreeMap::new();
    for circuit in &state.circuits {
        if let (Some((device_index, _)), Some((rating, _))) = (circuit.device, protection_rating(state, circuit)) {
            let smallest = nearest.entry(device_index).or_insert(rating);
            *smallest = smallest.min(rating);
        }
    }
    for circuit in &state.circuits {
        let Some((device_index, _)) = circuit.device else {
            continue;
        };
        let device = &state.model.devices[device_index];
        let limits = &circuit.input.device;
        let has_range = limits.fuse_min.is_some() || limits.fuse_max.is_some();
        let applies = if test == "value" { !has_range && limits.fuse_value.is_some() } else { has_range };
        if !applies {
            // One rule says it: a fused cable to a side of a device that states nothing about its fuse
            if test == "range" && limits.fuse_value.is_none() && !circuit.protection.is_empty() && circuit.faces_a_battery() && lands_on(&state.model, circuit, device_index) {
                output.missing_on_run("the maker's fuse for a device isn't stated", &circuit.run_id);
            }
            continue;
        }
        let Some((rating, _)) = protection_rating(state, circuit) else {
            if circuit.protection.is_empty() {
                continue;
            }
            output.missing_on_run(FUSE_RATING_REASON, &circuit.run_id);
            continue;
        };
        if nearest.get(&device_index).is_some_and(|smallest| rating > *smallest) {
            continue;
        }
        let max = limits.fuse_max.or(limits.fuse_value);
        let is_low = limits.fuse_min.is_some_and(|min| rating < min);
        let is_high = max.is_some_and(|max| rating > max);
        // One end of a range that holds says nothing about the other
        if !is_low && !is_high && test == "range" && (max.is_none() || (limits.fuse_min.is_none() && limits.fuse_value.is_none())) {
            output.missing_on_run("the maker's fuse for a device isn't fully stated", &circuit.run_id);
        }
        if is_low || is_high {
            let limit = if is_low { limits.fuse_min } else { max }.unwrap_or(f64::NAN);
            let working = Working {
                inputs: vec![WorkingValue::number("fuse", rating, "A"), WorkingValue::number("device's limit", limit, "A")],
                method: "The rating is compared with the fuse range or value the device's maker prints.".to_string(),
                deciding: Some(WorkingValue::number("fuse", rating, "A")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("rating", number(rating)), ("limit", number(limit))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id).on_run(&circuit.run_id));
        }
    }
}

/// A fuse a maker tells you not to change. Anything else fails, above or below.
fn required_fuse(rule: &Rule, state: &State, output: &mut Output) {
    // A device's maker means the fuse nearest it, which is the smallest on its way. A bigger one further up protects its own cable.
    let mut nearest: BTreeMap<usize, f64> = BTreeMap::new();
    for circuit in &state.circuits {
        if let (Some((device, _)), Some((rating, _))) = (circuit.device, protection_rating(state, circuit)) {
            let smallest = nearest.entry(device).or_insert(rating);
            *smallest = smallest.min(rating);
        }
    }
    for circuit in &state.circuits {
        let Some((device_index, _)) = circuit.device else {
            continue;
        };
        let device = &state.model.devices[device_index];
        let Some(required) = known::<Amps>(device.facts, "requiredFuse") else {
            continue;
        };
        let Some((rating, _)) = protection_rating(state, circuit) else {
            if !circuit.protection.is_empty() {
                output.missing_on_run(FUSE_RATING_REASON, &circuit.run_id);
            }
            continue;
        };
        if nearest.get(&device_index).is_some_and(|smallest| rating > *smallest) {
            continue;
        }
        if (rating - required).abs() > 1e-9 {
            let working = Working {
                inputs: vec![WorkingValue::number("fuse", rating, "A"), WorkingValue::number("the only one its maker allows", required, "A")],
                method: "The rating is compared with the one fuse the device's maker names.".to_string(),
                deciding: Some(WorkingValue::number("fuse", rating, "A")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("rating", number(rating)), ("limit", number(required))]);
            let placements = circuit.protection.iter().map(|&fuse| state.model.devices[fuse].placement_id);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id).on_placements(placements).on_run(&circuit.run_id));
        }
    }
}

/// What a bank's positive reaches with no fuse or breaker on the way: every fuse that ends it, each with the cables to it
struct BareZone {
    /// Each fuse or breaker that ends the zone, with the wires on the way to it from the terminal
    fuses: BTreeMap<usize, Vec<usize>>,
    /// Fuses with a BMS on the way, whose switching is what stands between the battery and that cable
    past_a_bms: BTreeSet<usize>,
    /// Per branch leaving the terminal: the fuses it ends at, and the wires it takes
    branches: Vec<(BTreeSet<usize>, BTreeSet<usize>)>,
}

/// Walks out from a positive terminal over cables and closed parts, stopping at the first fuse or breaker each way
fn bare_zone(state: &State, terminal: usize) -> BareZone {
    let model = &state.model;
    let mut zone = BareZone { fuses: BTreeMap::new(), past_a_bms: BTreeSet::new(), branches: Vec::new() };
    let Some(design) = state.design.as_ref() else {
        return zone;
    };
    let start = model.hard[terminal];
    let mut seen = BTreeSet::from([start]);
    for &first in &state.adjacency[start] {
        let mut fuses = BTreeSet::new();
        let mut wires = BTreeSet::new();
        let mut pending = vec![(start, first, Vec::new(), false)];
        let mut is_new_branch = false;
        while let Some((node, position, way, past_bms)) = pending.pop() {
            let branch = &design.network.branches[position];
            let next = if branch.a == node { branch.b } else { branch.a };
            let mut way: Vec<usize> = way;
            let mut past_bms = past_bms;
            match branch.element {
                Element::Bridge(bridge) => {
                    let device = model.bridges[bridge].device;
                    if model.devices[device].kind.is_protective() {
                        zone.fuses.entry(device).or_insert_with(|| way.clone());
                        if past_bms {
                            zone.past_a_bms.insert(device);
                        }
                        fuses.insert(device);
                        is_new_branch = true;
                        continue;
                    }
                    past_bms = past_bms || model.devices[device].kind == DeviceKind::Bms;
                }
                Element::Wire(wire) => {
                    way.push(wire);
                    wires.insert(wire);
                }
            }
            is_new_branch = true;
            if !seen.insert(next) {
                continue;
            }
            for &onward in &state.adjacency[next] {
                if onward != position {
                    pending.push((next, onward, way.clone(), past_bms));
                }
            }
        }
        if is_new_branch {
            zone.branches.push((fuses, wires));
        }
    }
    return zone;
}

/// The positive terminals a bank is taken off at
fn bank_terminals(model: &Model, bank: &super::model::Bank) -> Vec<(usize, usize)> {
    return bank.batteries.iter().filter_map(|&battery| terminals(model, battery, None).0.filter(|&hot| model.nets[hot] == bank.pos_net).map(|hot| (battery, hot))).collect();
}

/// How far the first fuse sits from the battery. A distance stated on the way decides, and otherwise the cables' confirmed
/// lengths give it. The limits are in the rule, since no German source could be read for them.
fn fuse_distance_check(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let open_limit = rule.params.get("openMillimetres").and_then(FactValue::as_number).unwrap_or(f64::NAN);
    let sheathed_limit = rule.params.get("sheathedMillimetres").and_then(FactValue::as_number).unwrap_or(f64::NAN);
    let battery_limit = rule.params.get("sheathedOnBatteryMillimetres").and_then(FactValue::as_number).unwrap_or(f64::NAN);
    for bank in model.banks.iter().chain(&model.unread_banks) {
        for (_, hot) in bank_terminals(model, bank) {
            let zone = bare_zone(state, hot);
            for (fuse, way) in zone.fuses {
                let Some(&first) = way.first() else {
                    // Bolted straight to the terminal
                    continue;
                };
                if is_on_mains(model, &model.devices[fuse]) {
                    continue;
                }
                let run_id = model.wires[first].run_id;
                let stated = way.iter().filter_map(|&wire| model.wires[wire].run.conditions.as_ref().and_then(|facts| known::<Millimetres>(facts, "fuseDistance"))).reduce(f64::max);
                let measured = way.iter().map(|&wire| model.wires[wire].length).sum::<Option<f64>>().map(|metres| metres * 1000.0).filter(|_| !zone.past_a_bms.contains(&fuse));
                // What's confirmed of the way already past every limit has answered this
                let confirmed_so_far = way.iter().filter_map(|&wire| model.wires[wire].length).sum::<f64>() * 1000.0;
                let farthest_allowed = open_limit.max(sheathed_limit).max(battery_limit);
                let past_every_limit = (confirmed_so_far > farthest_allowed && !zone.past_a_bms.contains(&fuse)).then_some(confirmed_so_far);
                let Some(distance) = stated.or(measured).or(past_every_limit) else {
                    output.missing_on_run("the distance from the battery to the fuse isn't entered", run_id);
                    continue;
                };
                // How it's laid thermally says nothing about a sheath
                let sheathing = model.wires[first].run.conditions.as_ref().and_then(|facts| crate::fact::flag_of(facts, "isSheathed"));
                let limit = match sheathing {
                    Some(true) => sheathed_limit.max(battery_limit),
                    Some(false) | None => open_limit,
                };
                // With sheathing unknown, a distance only the open limit fails rests on what was assumed
                if sheathing.is_none() && distance > limit && distance <= sheathed_limit.max(battery_limit) {
                    output.missing_on_run(PROTECTED_REASON, run_id);
                    continue;
                }
                if distance > limit {
                    let working = Working {
                        inputs: vec![WorkingValue::number("distance", distance, Millimetres::UNIT), WorkingValue::number("limit", limit, Millimetres::UNIT)],
                        method: "The cable between the battery and the first fuse has no protection, so it's kept short.".to_string(),
                        deciding: Some(WorkingValue::number("distance", distance, Millimetres::UNIT)),
                        ..Working::default()
                    };
                    let name = |port: usize| model.device_at(port).map_or_else(|| model.ports[port].name.to_string(), |device| device.name().to_string());
                    let label = format!("{} to {}", name(model.wires[first].a), name(model.wires[first].b));
                    let summary = render(&rule.wording.explanation, &[("run", label), ("distance", number(distance)), ("limit", number(limit))]);
                    output.push(Finding::of_rule(rule, run_id.as_str(), rule.severity, summary, working).on_run(run_id).on_placement(model.devices[fuse].placement_id));
                }
            }
        }
    }
}

/// A battery's positive shared out to several fuses at a point past its terminal has no fuse of its own, so the cable up to
/// that point is protected by nothing. Fuses bolted to the terminal share no such cable.
fn main_fuse(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for bank in model.banks.iter().chain(&model.unread_banks) {
        for (battery, hot) in bank_terminals(model, bank) {
            let device = &model.devices[battery];
            if is_vehicle_battery(model, device) {
                continue;
            }
            for (fuses, wires) in bare_zone(state, hot).branches {
                // A busbar with no fuse before it is where several fuses go, however many there are yet
                // A holder with one fuse in it is that fuse, and shares nothing out
                let is_one_fuse_holder = |device: &Device| device.ports.iter().filter(|&&port| crate::fact::flag_of(model.ports[port].facts, "fuseSlot") == Some(true)).count() == 1;
                let reaches_busbar = wires.iter().any(|&wire| [model.wires[wire].a, model.wires[wire].b].iter().any(|&port| model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Busbar && !is_one_fuse_holder(device))));
                if fuses.is_empty() || (fuses.len() < 2 && !(reaches_busbar && bank.strings == 1)) {
                    continue;
                }
                let names: Vec<&str> = fuses.iter().map(|&fuse| model.devices[fuse].name()).collect();
                let runs: BTreeSet<&RunId> = wires.iter().map(|&wire| model.wires[wire].run_id).collect();
                let working = Working {
                    inputs: vec![WorkingValue::text("battery", device.name()), WorkingValue::text("fuses it's shared out to", names.join(", "))],
                    method: "Following the positive from the battery reaches several fuses at a point past the terminal, with none before it.".to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string())]);
                let mut finding = Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id);
                finding.run_ids = runs.into_iter().cloned().collect();
                output.push(finding);
            }
        }
    }
}

/// The cable bonding a bank's negative to the chassis has to carry a fault current up to the bank's largest fuse
fn ground_cable(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let Some(data) = data_of(state) else {
        return;
    };
    let is_chassis = |port: usize| model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Chassis);
    // A device's own return over the chassis is that device's cable, and a mains earth has its own rule
    let bonds_a_bank = |port: usize| model.ports[port].polarity != Some(Polarity::Earth) && model.device_at(port).is_none_or(|device| device.kind == DeviceKind::Battery || device.kind.is_pass_through());
    if !model.devices.iter().any(|device| device.kind == DeviceKind::Chassis) {
        return;
    }
    // Bonds from one negative to the chassis stand side by side, so a fault's current shares them
    let mut bonds: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for (index, wire) in model.wires.iter().enumerate() {
        let other = if is_chassis(wire.a) {
            wire.b
        } else if is_chassis(wire.b) {
            wire.a
        } else {
            continue;
        };
        if bonds_a_bank(other) {
            bonds.entry(model.nets[other]).or_default().push(index);
        }
    }
    let name = |port: usize| model.device_at(port).map_or_else(|| model.ports[port].name.to_string(), |device| device.name().to_string());
    for (net, wires) in bonds {
        let bonding: Vec<(usize, &Circuit)> = wires.iter().filter_map(|&wire| state.circuits.iter().find(|circuit| circuit.wires.iter().any(|&index| model.wires[index].run_id == model.wires[wire].run_id)).map(|circuit| (wire, circuit))).filter(|(_, circuit)| !circuit.is_stated_vehicle_side).collect();
        let Some(&(_, first_circuit)) = bonding.first() else {
            continue;
        };
        let banks: Vec<&super::model::Bank> = model.banks_of_net(net).into_iter().filter(|bank| !bank.batteries.iter().all(|&battery| is_vehicle_battery(model, &model.devices[battery]))).collect();
        let terminals_here: Vec<usize> = banks.iter().flat_map(|bank| bank_terminals(model, bank)).map(|(_, hot)| hot).collect();
        let fuses: BTreeSet<usize> = terminals_here.iter().flat_map(|&hot| bare_zone(state, hot).fuses.into_keys()).filter(|&fuse| !is_on_mains(model, &model.devices[fuse])).collect();
        if fuses.is_empty() {
            continue;
        }
        let Some(rating) = what_a_fault_passes(state, &terminals_here, &fuses) else {
            for (_, circuit) in &bonding {
                output.missing_on_run(FUSE_RATING_REASON, &circuit.run_id);
            }
            continue;
        };
        let mut together = Capacity { iz: 0.0, best: 0.0, assumptions: Vec::new() };
        let mut is_all_read = true;
        for (_, circuit) in &bonding {
            let Some(area) = chosen_area(circuit, output) else {
                is_all_read = false;
                continue;
            };
            // Each conductor by itself: they're added up here, so none counts the others as well
            let (conditions, assumptions) = conditions_of(circuit, data);
            let best_area = data.between_rows(area).map_or(area, |(_, above)| above);
            let (Some(iz), Some(best)) = (conditions.iz(area, 1), best_case_conditions(circuit, data).iz(best_area, 1)) else {
                output.missing_on_run("the table has no value for this size and installation", &circuit.run_id);
                is_all_read = false;
                continue;
            };
            together.iz += iz;
            together.best += best;
            together.assumptions.extend(assumptions);
            together.assumptions.extend(circuit.size_note.clone());
        }
        together.assumptions.sort();
        together.assumptions.dedup();
        if !is_all_read || together.iz + 1e-9 >= rating {
            continue;
        }
        // What's said is about the bond itself, which on a run of several conductors isn't the first of them
        let label = bonding.iter().map(|&(wire, _)| format!("{} to {}", name(model.wires[wire].a), name(model.wires[wire].b))).collect::<Vec<_>>().join(" and ");
        if together.best + 1e-9 >= rating {
            output.unverified_failure("a cable only falls short going by what's assumed here", first_circuit, label, format!("{} A against a {} A fuse", one_decimal(together.iz), number(rating)), together.assumptions);
            continue;
        }
        let area_of = |circuit: &Circuit| circuit.area.unwrap_or(f64::NAN);
        let areas = bonding.iter().map(|(_, circuit)| number(area_of(circuit))).collect::<Vec<_>>().join(" + ");
        let working = Working {
            inputs: bonding.iter().map(|(_, circuit)| WorkingValue::number("cross-section", area_of(circuit), SquareMillimetres::UNIT)).chain([WorkingValue::number("what the bank's fuses let through", rating, "A")]).collect(),
            method: "The cable that bonds the negative to the chassis carries a fault's current until the fuse opens, and a fuse carries its rating without opening, so it has to carry what the system's fuses let through. Bonds side by side share it.".to_string(),
            numbers: vec![WorkingValue::number("capacity here", together.iz, "A")],
            deciding: Some(WorkingValue::number("what the bank's fuses let through", rating, "A")),
            formula_id: Some("current-capacity".to_string()),
            formula: Some(if let [(_, only)] = bonding.as_slice() { capacity_formula(only, data, area_of(only), together.iz) } else { format!("{} A together against {} A", one_decimal(together.iz), number(rating)) }),
            assumptions: together.assumptions,
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("run", label), ("area", areas), ("capacity", one_decimal(together.iz)), ("rating", number(rating))]);
        let mut finding = Finding::of_rule(rule, first_circuit.run_id.as_str(), rule.severity, summary, working);
        for (_, circuit) in &bonding {
            finding = finding.on_run(&circuit.run_id);
        }
        output.push(finding);
    }
}

/// What a fault can pass through the first fuses of a bank before one opens: fuses that meet add up, unless everything goes on
/// through one fuse further along that's smaller, and no less than the largest of them. `None` when a rating isn't known.
fn what_a_fault_passes(state: &State, terminal_ports: &[usize], first: &BTreeSet<usize>) -> Option<f64> {
    let model = &state.model;
    let is_stop = |device: &Device| device.kind.is_protective();
    let near: BTreeSet<usize> = terminal_ports.iter().flat_map(|&port| reach_until(state, model.hard[port], is_stop)).collect();
    let past = |fuse: usize| -> BTreeSet<usize> {
        return model.bridges.iter().filter(|bridge| bridge.device == fuse).flat_map(|bridge| [model.hard[bridge.a], model.hard[bridge.b]]).filter(|node| !near.contains(node)).flat_map(|node| reach_until(state, node, is_stop)).collect();
    };
    let mut groups: Vec<(Vec<usize>, BTreeSet<usize>)> = Vec::new();
    for &fuse in first {
        let mut zone = past(fuse);
        let mut members = vec![fuse];
        groups.retain(|(others, other_zone)| {
            if other_zone.is_disjoint(&zone) {
                return true;
            }
            members.extend(others.iter().copied());
            zone.extend(other_zone.iter().copied());
            return false;
        });
        groups.push((members, zone));
    }
    let rating_of = |fuse: usize| known::<Amps>(model.devices[fuse].facts, "rating");
    let mut highest = 0.0_f64;
    for (members, zone) in groups {
        let ratings: Vec<f64> = members.iter().map(|&fuse| rating_of(fuse)).collect::<Option<Vec<f64>>>()?;
        let sum: f64 = ratings.iter().sum();
        let largest = ratings.iter().copied().fold(0.0_f64, f64::max);
        let further: BTreeSet<usize> = model.bridges.iter().filter(|bridge| model.devices[bridge.device].kind.is_protective() && !members.contains(&bridge.device) && !is_on_mains(model, &model.devices[bridge.device]) && (zone.contains(&model.hard[bridge.a]) || zone.contains(&model.hard[bridge.b]))).map(|bridge| bridge.device).collect();
        let here = if let [only] = further.iter().copied().collect::<Vec<_>>().as_slice() { largest.max(rating_of(*only)?.min(sum)) } else { sum };
        highest = highest.max(here);
    }
    return Some(highest);
}

/// Every node a port reaches over cables and closed parts, stopping at `stops`
fn nodes_from(state: &State, port: usize, stops: impl Fn(&Device) -> bool) -> BTreeSet<usize> {
    return reach_until(state, state.model.hard[port], stops);
}

/// True when one of these nodes is the chassis or a marked earth
fn touches_earth(model: &Model, nodes: &BTreeSet<usize>) -> bool {
    return (0..model.ports.len()).any(|port| nodes.contains(&model.hard[port]) && (model.ports[port].polarity == Some(Polarity::Earth) || model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Chassis)));
}

/// An RCD on an inverter's output needs neutral linked to earth, or a fault to earth has no way back and the RCD never trips.
/// The link is a cable on the drawing, or the inverter's own where its sheet says so.
fn neutral_earth_link(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for (index, device) in model.devices.iter().enumerate().filter(|(_, device)| device.kind == DeviceKind::InverterCharger) {
        let (Some(line), Some(neutral)) = terminals_of_system(model, index, Some("ac-output"), true) else {
            continue;
        };
        let reached = nodes_from(state, line, |_| false);
        let rcds: Vec<&Device> = model.devices.iter().filter(|candidate| candidate.kind == DeviceKind::Rcd && candidate.ports.iter().any(|&port| reached.contains(&model.hard[port]))).collect();
        if rcds.is_empty() || touches_earth(model, &nodes_from(state, neutral, |_| false)) {
            continue;
        }
        match device.flag("hasNeutralEarthLink") {
            Some(true) => continue,
            None => {
                output.missing_on_placement("whether an inverter links neutral to earth itself isn't stated", device.placement_id);
                continue;
            }
            Some(false) => {}
        }
        let working = Working {
            inputs: vec![WorkingValue::text("inverter", device.name()), WorkingValue::text("RCD", rcds[0].name())],
            method: "Following the inverter's neutral reaches no earth, and its sheet says it has no link of its own.".to_string(),
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("rcd", rcds[0].name().to_string())]);
        output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id).on_placements(rcds.iter().map(|rcd| rcd.placement_id)));
    }
}

/// A panel's poles and a controller's solar input stay off the chassis, however many fuses, switches or busbars are on the way
fn pv_grounded(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let is_earth = |port: usize| model.ports[port].polarity == Some(Polarity::Earth) || model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Chassis);
    let earth_ports: Vec<usize> = (0..model.ports.len()).filter(|&port| is_earth(port)).collect();
    let mut said: BTreeSet<usize> = BTreeSet::new();
    // A panel names it best where it's in the fault, so panels first
    let mut solar_poles: Vec<(usize, usize)> = Vec::new();
    for wanted in [DeviceKind::SolarPanel, DeviceKind::Mppt] {
        for (index, device) in model.devices.iter().enumerate().filter(|(_, device)| device.kind == wanted) {
            for &port in &device.ports {
                let is_pole = model.ports[port].polarity.is_some_and(|polarity| polarity.is_hot() || polarity.is_return());
                if is_pole && (wanted == DeviceKind::SolarPanel || model.ports[port].side == Some("input")) {
                    solar_poles.push((index, port));
                }
            }
        }
    }
    for (index, port) in solar_poles {
        let net = model.nets[port];
        if !earth_ports.iter().any(|&earth| model.nets[earth] == net) || !said.insert(net) {
            continue;
        }
        let device = &model.devices[index];
        let working = Working {
            inputs: vec![WorkingValue::text("part", device.name()), WorkingValue::text("pole", model.ports[port].name)],
            method: "Following the connections from this pole of the solar side reaches the chassis, whatever is on the way.".to_string(),
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("device", device.name().to_string())]);
        let on_this_pole = model.devices.iter().filter(|candidate| matches!(candidate.kind, DeviceKind::SolarPanel | DeviceKind::Mppt) && candidate.ports.iter().any(|&other| model.nets[other] == net)).map(|candidate| candidate.placement_id);
        let mut finding = Finding::of_rule(rule, &format!("{}:{}", device.placement_id, model.ports[port].reference.port_id), rule.severity, summary, working).on_placements(on_this_pole);
        let runs: BTreeSet<&RunId> = model.path_to_any(port, &earth_ports).into_iter().map(|wire| model.wires[wire].run_id).collect();
        finding.run_ids = runs.into_iter().cloned().collect();
        output.push(finding);
    }
}

/// A shunt only counts what passes it, so a load or charger on its battery side is missing from the state of charge
fn shunt_bypass(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for (index, shunt) in model.devices.iter().enumerate().filter(|(_, device)| device.kind == DeviceKind::Shunt) {
        let is_this_shunt = |candidate: &Device| std::ptr::eq(candidate, &model.devices[index]);
        let is_pole = |port: &&usize| model.ports[**port].polarity.is_some_and(|polarity| polarity.is_hot() || polarity.is_return());
        // Its sense lead isn't a pole the current passes
        let poles: Vec<usize> = shunt.ports.iter().filter(is_pole).copied().filter(|&port| model.ports[port].polarity.is_some_and(Polarity::is_return) == shunt.ports.iter().filter(is_pole).any(|&other| model.ports[other].polarity.is_some_and(Polarity::is_return))).collect();
        let battery_terminals: BTreeSet<usize> = model.devices.iter().enumerate().filter(|(_, device)| device.kind == DeviceKind::Battery && !is_vehicle_battery(model, device)).flat_map(|(battery, _)| { let (hot, cold) = terminals(model, battery, None); hot.into_iter().chain(cold) }).map(|port| model.hard[port]).collect();
        let is_on = |device: &&Device, nodes: &BTreeSet<usize>| matches!(device.kind, DeviceKind::Load | DeviceKind::Converter | DeviceKind::InverterCharger | DeviceKind::Mppt) && device.ports.iter().any(|&port| model.ports[port].polarity.is_some_and(|polarity| !polarity.is_ac() && (polarity.is_hot() || polarity.is_return())) && nodes.contains(&model.hard[port]));
        for &pole in &poles {
            let reached = nodes_from(state, pole, is_this_shunt);
            if !reached.iter().any(|node| battery_terminals.contains(node)) {
                continue;
            }
            let past: BTreeSet<usize> = poles.iter().filter(|&&other| model.hard[other] != model.hard[pole] && !reached.contains(&model.hard[other])).flat_map(|&other| nodes_from(state, other, is_this_shunt)).collect();
            let on_battery_side: Vec<&Device> = model.devices.iter().filter(|device| is_on(device, &reached)).collect();
            let past_it: Vec<&Device> = model.devices.iter().filter(|device| is_on(device, &past)).collect();
            // Nothing past it yet and nothing wired there: what it will measure isn't drawn, so nothing can be said to go round it
            if past_it.is_empty() && !poles.iter().any(|&other| !reached.contains(&model.hard[other]) && model.wired_ports[other]) {
                continue;
            }
            // It measures one branch where more stays on the battery's side of it, or where another shunt is nearer the bank.
            // That's a branch's meter and not the bank's, so going round it is no fault.
            let is_behind_another_shunt = !nodes_from(state, pole, |candidate| candidate.kind == DeviceKind::Shunt).iter().any(|node| battery_terminals.contains(node));
            if is_behind_another_shunt || (!past_it.is_empty() && on_battery_side.len() > past_it.len()) {
                if let Some(wording) = rule.params.get("branchExplanation").and_then(FactValue::as_text) {
                    let names: Vec<&str> = past_it.iter().map(|device| device.name()).collect();
                    let working = Working {
                        inputs: vec![WorkingValue::text("shunt", shunt.name()), WorkingValue::text("what's past it", names.join(", ")), WorkingValue::number("parts on the battery's side of it", on_battery_side.len() as f64, "x")],
                        method: "Following the connections, more parts stay on the battery's side of this shunt than are past it, or another shunt sits nearer the bank, so it measures a branch.".to_string(),
                        ..Working::default()
                    };
                    let summary = render(wording, &[("shunt", shunt.name().to_string()), ("device", names.join(", "))]);
                    output.push(Finding::of_rule(rule, &format!("{}:branch", shunt.placement_id), Severity::Info, summary, working).on_placement(shunt.placement_id));
                }
                continue;
            }
            for device in on_battery_side {
                let working = Working {
                    inputs: vec![WorkingValue::text("shunt", shunt.name()), WorkingValue::text("device", device.name())],
                    method: "Following the connections from the shunt's battery side reaches this device without passing the shunt.".to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("shunt", shunt.name().to_string())]);
                let runs: Vec<&RunId> = model.wires.iter().filter(|wire| device.ports.contains(&wire.a) || device.ports.contains(&wire.b)).filter(|wire| reached.contains(&model.hard[wire.a]) && reached.contains(&model.hard[wire.b])).map(|wire| wire.run_id).collect();
                let mut finding = Finding::of_rule(rule, &format!("{}:{}", shunt.placement_id, device.placement_id), rule.severity, summary, working).on_placement(device.placement_id).on_placement(shunt.placement_id);
                finding.run_ids = runs.into_iter().cloned().collect();
                output.push(finding);
            }
        }
    }
}

/// What a DC-DC charger draws against the alternator behind it. An alternator with no rating leaves that open.
/// What's on an output against what it gives, for each way it can run. An inverter's mains output on its own, a shore inlet with
/// everything it feeds and what chargers on it take, a converter's output with no battery to help it. It counts all of it at once,
/// and says whether each alone fits, and nothing about how often they run together, which nobody knows.
fn supply_limit(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for (index, device) in model.devices.iter().enumerate() {
        let (hot, voltage, limit) = match device.kind {
            DeviceKind::InverterCharger => {
                let voltage = device.volts("acVoltage");
                (terminals_of_system(model, index, Some("ac-output"), true).0, voltage, known::<Watts>(device.facts, "continuousPower").or_else(|| known::<Watts>(device.facts, "continuousApparentPower")))
            }
            DeviceKind::ShoreInlet => {
                let voltage = device.volts("nominalVoltage");
                (terminals_of_system(model, index, None, true).0, voltage, known::<Amps>(device.facts, "ratedCurrent").zip(voltage).map(|(amps, volts)| amps * volts))
            }
            DeviceKind::Converter => {
                let (hot, _) = terminals(model, index, Some("output"));
                let voltage = device.volts("outputVoltage").or_else(|| device.volts("outputNominalVoltage"));
                // A battery on the output takes up what the charger can't, and that has its own check
                let has_a_battery = hot.is_some_and(|hot| model.banks.iter().chain(&model.unread_banks).any(|bank| model.network_of_net[bank.pos_net] == model.network_of_net[model.nets[hot]]));
                (hot.filter(|_| !has_a_battery), voltage, known::<Amps>(device.facts, "outputCurrent").zip(voltage).map(|(amps, volts)| amps * volts))
            }
            _ => continue,
        };
        let Some(hot) = hot else {
            continue;
        };
        let is_ac = device.kind != DeviceKind::Converter;
        let reached = reach_until(state, model.hard[hot], |_| false);
        let mut consumers: Vec<Consumer> = Vec::new();
        collect_consumers(state, index, &reached, voltage, is_ac, &mut consumers);
        if consumers.is_empty() {
            continue;
        }
        let Some(limit) = limit else {
            output.missing_on_placement("what an output gives isn't stated", device.placement_id);
            continue;
        };
        let least: f64 = consumers.iter().filter_map(|consumer| consumer.least).sum();
        let with_assumed: f64 = consumers.iter().filter_map(|consumer| consumer.assumed.or(consumer.least)).sum();
        if least <= limit + 1e-9 {
            if with_assumed > limit + 1e-9 {
                output.missing_on_placement("what a charger takes from the mains rests on an efficiency nobody states", device.placement_id);
            }
            for consumer in consumers.iter().filter(|consumer| consumer.least.is_none()) {
                output.missing_on_placement("a device's current isn't known", consumer.placement_id);
            }
            continue;
        }
        let known_ones: Vec<&Consumer> = consumers.iter().filter(|consumer| consumer.least.is_some()).collect();
        let largest = known_ones.iter().copied().max_by(|a, b| a.least.unwrap_or(0.0).total_cmp(&b.least.unwrap_or(0.0)));
        let alone = match largest {
            Some(one) if one.least.is_some_and(|watts| watts > limit + 1e-9) => format!("{} alone takes {} W.", one.name, one_decimal(one.least.unwrap_or(0.0))),
            Some(_) if known_ones.len() > 1 => "Each alone fits, so this holds only as long as they don't all run at once.".to_string(),
            _ => String::new(),
        };
        let assumptions: Vec<String> = consumers.iter().any(|consumer| consumer.least.is_none()).then(|| ON_TOP.to_string()).into_iter().chain(consumers.iter().filter_map(|consumer| consumer.no_loss.then(|| super::solver::no_loss_assumption(consumer.name)))).collect();
        let working = Working {
            inputs: known_ones.iter().map(|consumer| WorkingValue::number(consumer.name, consumer.least.unwrap_or(0.0), "W")).chain([WorkingValue::number("what the output gives", limit, "W")]).collect(),
            method: "What's on this output is added up with everything on. Nobody knows how often they run together, so that isn't assumed.".to_string(),
            deciding: Some(WorkingValue::number("all at once", least, "W")),
            assumptions,
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("value", one_decimal(least)), ("limit", number(limit)), ("alone", alone)]);
        output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary.trim_end().to_string(), working).on_placement(device.placement_id).on_placements(consumers.iter().map(|consumer| consumer.placement_id)));
    }
}

/// One thing on an output, in watts. `least` is what's sure of it, null when nothing is, and `assumed` is more where it rests on a figure nobody states.
struct Consumer<'a> {
    name: &'a str,
    placement_id: &'a PlacementId,
    least: Option<f64>,
    assumed: Option<f64>,
    /// `least` takes a rated power as what it draws, as nothing says what it loses
    no_loss: bool,
}

/// What reached nodes feed, going on through what passes mains on to its own output while it's connected
fn collect_consumers<'a>(state: &State<'a>, source: usize, reached: &BTreeSet<usize>, voltage: Option<f64>, is_ac: bool, consumers: &mut Vec<Consumer<'a>>) {
    let model = &state.model;
    for (index, device) in model.devices.iter().enumerate() {
        if index == source || consumers.iter().any(|consumer| std::ptr::eq(consumer.placement_id, device.placement_id)) {
            continue;
        }
        if !fed_terminals(model, index, is_ac).0.is_some_and(|port| reached.contains(&model.hard[port])) {
            continue;
        }
        match device.kind {
            DeviceKind::Load => {
                let is_side_stated = !is_mixed_system(model, index) || !is_ac;
                let watts = known::<Watts>(device.facts, "ratedPower").map(|watts| watts / device.efficiency().unwrap_or(1.0)).or_else(|| Some(device.rated_current(voltage)? * voltage?)).filter(|_| is_side_stated);
                let no_loss = watts.is_some() && known::<Watts>(device.facts, "ratedPower").is_some() && device.efficiency().is_none();
                consumers.push(Consumer { name: device.name(), placement_id: device.placement_id, least: watts, assumed: None, no_loss });
            }
            DeviceKind::InverterCharger if is_ac => {
                let (dc_hot, dc_cold) = terminals(model, index, Some("dc"));
                let dc_voltage = dc_hot.zip(dc_cold).and_then(|(hot, cold)| model.voltage_across(hot, cold)).map(f64::abs).or_else(|| device.volts("nominalVoltage"));
                let takes = known::<Amps>(device.facts, "chargeCurrent").zip(dc_voltage).map(|(amps, volts)| amps * volts);
                let assumed = takes.filter(|_| device.efficiency().is_none()).map(|watts| watts / state.data.as_ref().map_or(1.0, |data| data.setting("assumedEfficiency")));
                consumers.push(Consumer { name: device.name(), placement_id: device.placement_id, least: takes.map(|watts| watts / device.efficiency().unwrap_or(1.0)), assumed, no_loss: takes.is_some() && device.efficiency().is_none() });
                // With the mains on, what's on its own output comes through from here
                if let Some(through) = terminals_of_system(model, index, Some("ac-output"), true).0 {
                    let onward = reach_until(state, model.hard[through], |_| false);
                    if onward.iter().any(|node| !reached.contains(node)) {
                        collect_consumers(state, index, &onward, voltage, true, consumers);
                    }
                }
            }
            _ => {}
        }
    }
}

/// What one cable carries to several things isn't what any one of them draws, so its finding says which it is. Nothing is assumed
/// about how often they run together. Null where one thing is on it, or what's on it isn't known.
fn each_alone(state: &State, circuit: &Circuit, limit: f64, unit_word: &str) -> Option<String> {
    let model = &state.model;
    let design = state.design.as_ref()?;
    let data = data_of(state)?;
    let wire = *circuit.wires.first()?;
    let position = design.network.branches.iter().position(|branch| matches!(branch.element, Element::Wire(one) if one == wire))?;
    let branch = &design.network.branches[position];
    let flow = design.discharge[position];
    if flow.abs() < 1e-9 {
        return None;
    }
    let mut nodes = BTreeSet::new();
    let mut pending = vec![if flow > 0.0 { branch.b } else { branch.a }];
    while let Some(node) = pending.pop() {
        if !nodes.insert(node) {
            continue;
        }
        for &step in &state.adjacency[node] {
            let next = &design.network.branches[step];
            let leaves = if next.a == node { design.discharge[step] > 1e-9 } else { design.discharge[step] < -1e-9 };
            if leaves {
                pending.push(if next.a == node { next.b } else { next.a });
            }
        }
    }
    let currents = super::circuits::device_currents(model, data);
    let on_it: Vec<(&str, f64)> = model.devices.iter().enumerate().filter(|(index, _)| fed_terminals(model, *index, false).0.is_some_and(|port| nodes.contains(&model.hard[port]))).filter_map(|(index, device)| Some((device.name(), currents.get(&index)?.ib.filter(|amps| *amps > 0.0)?))).collect();
    if on_it.len() < 2 {
        return None;
    }
    let (name, most) = on_it.iter().copied().max_by(|a, b| a.1.total_cmp(&b.1))?;
    return Some(if most <= limit + 1e-9 { format!("Each alone fits {unit_word}: {name} draws the most, {} A. It's all at once that doesn't.", one_decimal(most)) } else { format!("{name} alone draws {} A.", one_decimal(most)) });
}

/// Which way a battery's limit is passed: by one source or draw on its own, or only by all of them at once
fn each_source_alone(state: &State, network: usize, is_charge: bool, bound: f64) -> Option<String> {
    let model = &state.model;
    let currents = super::circuits::device_currents(model, data_of(state)?);
    let in_network = |port: Option<usize>| port.is_some_and(|port| model.network_of_net[model.nets[port]] == network);
    let each: Vec<(&str, f64)> = currents
        .iter()
        .filter_map(|(&index, entry)| {
            let device = &model.devices[index];
            let side = match device.kind {
                DeviceKind::Converter if is_charge => Some("output"),
                DeviceKind::Converter => Some("input"),
                DeviceKind::Mppt => Some("output"),
                DeviceKind::InverterCharger => Some("dc"),
                _ => None,
            };
            let amps = if is_charge { entry.charge } else { entry.ivd.or(entry.ib) }?;
            return (amps > 0.0 && in_network(terminals(model, index, side).0)).then_some((device.name(), amps));
        })
        .collect();
    let (name, most) = each.iter().copied().max_by(|a, b| a.1.total_cmp(&b.1))?;
    let verb = if is_charge { "gives" } else { "draws" };
    if most > bound + 1e-9 {
        return Some(format!("{name} alone {verb} {} A.", one_decimal(most)));
    }
    return (each.len() > 1).then(|| format!("Each alone fits: {name} {verb} the most, {} A. It's all at once that doesn't.", one_decimal(most)));
}

fn alternator_capacity(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for alternator in model.devices.iter().filter(|device| device.kind == DeviceKind::Alternator) {
        let Some(&alternator_hot) = alternator.ports.iter().find(|&&port| model.ports[port].polarity.is_some_and(Polarity::is_hot)) else {
            continue;
        };
        let mut draw = Some(0.0_f64);
        let mut known_draw = 0.0_f64;
        let mut with_assumed = 0.0_f64;
        let mut no_loss: Vec<&str> = Vec::new();
        let mut chargers: Vec<&Device> = Vec::new();
        for (index, device) in model.devices.iter().enumerate().filter(|(_, device)| device.kind == DeviceKind::Converter) {
            let (Some(hot), _) = terminals(model, index, Some("input")) else {
                continue;
            };
            if model.nets[hot] != model.nets[alternator_hot] {
                continue;
            }
            chargers.push(device);
            // With no efficiency stated, no loss is the least it draws, and the pack's figure what it's likely to
            let worked_out = || -> Option<f64> {
                let output_current = known::<Amps>(device.facts, "outputCurrent")?;
                let ratio = device.volts("outputNominalVoltage")? / device.volts("inputNominalVoltage")?;
                return Some(output_current * ratio / device.efficiency().unwrap_or(1.0));
            };
            let stated = known::<Amps>(device.facts, "maxInputCurrent");
            let this_one = stated.or_else(worked_out);
            let rests_on_efficiency = stated.is_none() && this_one.is_some() && device.efficiency().is_none();
            if rests_on_efficiency {
                no_loss.push(device.name());
            }
            let assumed_efficiency = state.data.as_ref().map_or(1.0, |data| data.setting("assumedEfficiency"));
            with_assumed += this_one.unwrap_or(0.0) / if rests_on_efficiency { assumed_efficiency } else { 1.0 };
            known_draw += this_one.unwrap_or(0.0);
            draw = draw.zip(this_one).map(|(sum, amps)| sum + amps);
        }
        if chargers.is_empty() {
            continue;
        }
        let Some(rated) = known::<Amps>(alternator.facts, "ratedCurrent") else {
            output.missing_on_placement("an alternator's current isn't stated", alternator.placement_id);
            for charger in &chargers {
                output.missing_on_placement("an alternator's current isn't stated", charger.placement_id);
            }
            continue;
        };
        // What's known already past its rating has answered this, whatever the others draw on top
        let Some(draw) = draw.or((known_draw > rated + 1e-9).then_some(known_draw)) else {
            for charger in &chargers {
                output.missing_on_placement("a device's current isn't known", charger.placement_id);
            }
            continue;
        };
        if draw <= rated + 1e-9 && with_assumed > rated + 1e-9 {
            output.missing_on_placement("what a charger takes from the alternator rests on an efficiency nobody states", alternator.placement_id);
        }
        if draw > rated + 1e-9 {
            let working = Working {
                inputs: vec![WorkingValue::number("what the chargers draw", draw, "A"), WorkingValue::number("alternator's rating", rated, "A")],
                method: "What the chargers take from the alternator is compared with its rating, and the vehicle's own loads come on top.".to_string(),
                deciding: Some(WorkingValue::number("what the chargers draw", draw, "A")),
                assumptions: no_loss.iter().map(|name| format!("{name}: efficiency unknown, no loss assumed, so it draws at least this")).collect(),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", alternator.name().to_string()), ("value", one_decimal(draw)), ("limit", number(rated))]);
            output.push(Finding::of_rule(rule, alternator.placement_id.as_str(), rule.severity, summary, working).on_placement(alternator.placement_id).on_placements(chargers.iter().map(|charger| charger.placement_id)));
        }
    }
}

/// What an RCD trips at, against what the rule's source asks. One that doesn't say can't be taken as meeting it.
fn rcd_residual(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let limit = rule.params.get("maxMilliamps").and_then(FactValue::as_number).unwrap_or(f64::NAN);
    for device in state.model.devices.iter().filter(|device| device.kind == DeviceKind::Rcd) {
        let Some(residual) = crate::fact::value_of(device.facts, "residualCurrent").and_then(FactValue::as_number) else {
            output.missing_on_placement("what an RCD trips at isn't stated", device.placement_id);
            continue;
        };
        if residual > limit {
            let working = Working {
                inputs: vec![WorkingValue::number("trips at", residual, "mA"), WorkingValue::number("asked for", limit, "mA")],
                method: "The RCD's stated residual current is compared with what's asked of it.".to_string(),
                deciding: Some(WorkingValue::number("trips at", residual, "mA")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("value", number(residual)), ("limit", number(limit))]);
            output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
        }
    }
}

/// The size to check a circuit against, or "not verified" when no cable is chosen
fn chosen_area(circuit: &Circuit, output: &mut Output) -> Option<f64> {
    match circuit.area {
        Some(area) => return Some(area),
        None => {
            output.missing_on_run(if circuit.is_undecided { "a connection has no cable chosen yet" } else { "a cable's cross-section isn't known" }, &circuit.run_id);
            return None;
        }
    }
}

/// T1. The stricter of the table and the maker's rating
fn cable_current(rule: &Rule, cx: &AnalysisContext, state: &State, output: &mut Output) {
    let Some(data) = data_of(state) else {
        return;
    };
    for circuit in state.circuits.iter().filter(|circuit| !circuit.is_earth_conductor) {
        let Some(area) = chosen_area(circuit, output) else {
            continue;
        };
        let Some(ib) = circuit.ib.or(circuit.floor.map(|floor| floor.ib)) else {
            output.missing_on_run("a device's current isn't known", &circuit.run_id);
            continue;
        };
        let Some(capacity) = capacity(circuit, data, area) else {
            output.missing_on_run("the table has no value for this size and installation", &circuit.run_id);
            continue;
        };
        if ib <= capacity.iz {
            // What's known fits, and what isn't known comes on top of it
            if circuit.ib.is_none() {
                output.missing_on_run("a device's current isn't known", &circuit.run_id);
            }
            continue;
        }
        let ib_kindest = circuit.ib_kindest.or(circuit.floor.map(|floor| floor.ib_kindest)).unwrap_or(ib);
        // A cable heats over hours, at what's drawn at the working voltage. The moment at a device's lowest voltage is the test once
        // how it's laid is stated, and can't decide a failure on top of conditions nobody stated.
        let ivd_kindest = circuit.ivd_kindest.or(circuit.floor.map(|floor| floor.ivd_kindest)).unwrap_or(ib_kindest);
        let rests_on_assumption = ib_kindest <= capacity.best || (capacity.rests_on_conditions() && ivd_kindest <= capacity.best);
        let severity = if !rests_on_assumption && !circuit.is_stated_vehicle_side { rule.severity } else { Severity::NotVerified };
        let is_at_its_kindest = severity != Severity::NotVerified && capacity.rests_on_conditions();
        let capacity = if is_at_its_kindest { capacity.at_its_kindest() } else { capacity };
        let formula = if is_at_its_kindest { formula_at(&best_case_conditions(circuit, data), circuit, data, data.between_rows(area).map_or(area, |(_, above)| above), capacity.iz) } else { capacity_formula(circuit, data, area, capacity.iz) };
        let suggested = circuit.sizing.suggested.map(|size| size.0);
        let working = Working {
            inputs: cable_inputs(circuit, area),
            method: "The cable's capacity under its conditions must reach the design current. The table is Yadori's lowest public value per size.".to_string(),
            numbers: vec![WorkingValue::number("capacity here", capacity.iz, "A"), WorkingValue::number("design current", ib, "A")],
            deciding: Some(WorkingValue::number("design current", ib, "A")),
            formula_id: Some("current-capacity".to_string()),
            formula: Some(formula),
            deciding_test: Some(SizingTest::Current.id().to_string()),
            assumptions: capacity.assumptions.into_iter().chain(design_assumptions(circuit)).chain(circuit.floor.is_some().then(|| ON_TOP.to_string())).collect(),
        };
        let mut summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("current", one_decimal(ib)), ("capacity", one_decimal(capacity.iz)), ("area", number(area))]);
        if is_at_its_kindest {
            summary = format!("{summary} {AT_ITS_KINDEST}");
        }
        if let Some(alone) = each_alone(state, circuit, capacity.iz, "this cable") {
            summary = format!("{summary} {alone}");
        }
        if severity == Severity::NotVerified {
            let reason = if circuit.is_stated_vehicle_side { "this is the vehicle's own wiring, which its body builder guide governs" } else { "a cable only falls short going by what's assumed here" };
            output.fixes.extend(suggested.and_then(|size| fix_by_larger_cable(cx, circuit, &state.model, size, circuit.sizing.parallel)));
            output.unverified_failure(reason, circuit, run_label(&state.model, circuit), format!("{} A against {} A", one_decimal(ib), one_decimal(capacity.iz)), working.assumptions);
            continue;
        }
        let fix = suggested.and_then(|size| fix_by_larger_cable(cx, circuit, &state.model, size, circuit.sizing.parallel));
        output.push(Finding::of_rule(rule, circuit.run_id.as_str(), severity, summary, working).on_run(&circuit.run_id).with_fix(fix));
    }
}

/// T2 against `level`: `target`, `hard` or `advisory`. A drop needs a confirmed length.
fn voltage_drop(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let Some(data) = data_of(state) else {
        return;
    };
    let level = rule.params.get("level").and_then(FactValue::as_text).unwrap_or("hard");
    for circuit in state.circuits.iter().filter(|circuit| !circuit.is_earth_conductor) {
        let Some(area) = chosen_area(circuit, output) else {
            continue;
        };
        // Nothing on it drops nothing, whatever its length
        if circuit.input.length.is_none() && circuit.floor.is_none() && circuit.ivd.is_some_and(|ivd| ivd.abs() < 1e-9) {
            continue;
        }
        if circuit.input.length.is_none() {
            output.missing_on_run("a length isn't confirmed", &circuit.run_id);
            output.details.extend(drop_holds_up_to(state, data, circuit, area, level));
            continue;
        }
        if returns_through_chassis(state, circuit) {
            output.missing_on_run("the return goes through the chassis, whose resistance can't be known", &circuit.run_id);
            continue;
        }
        let Some(ivd) = circuit.ivd.or(circuit.floor.map(|floor| floor.ivd)) else {
            output.missing_on_run("a device's current isn't known", &circuit.run_id);
            continue;
        };
        let Some(nominal) = circuit.nominal else {
            output.missing_on_run("the system voltage isn't known", &circuit.run_id);
            continue;
        };
        let Some(limit) = drop_limit_for(circuit, data, nominal, level) else {
            output.missing_on_run("no voltage drop limit for this voltage", &circuit.run_id);
            continue;
        };
        // Where the target is the hard limit, the hard limit's rule says it once
        if level == "target" && drop_limit_for(circuit, data, nominal, "hard").is_some_and(|hard| (hard - limit).abs() < 1e-9) {
            continue;
        }
        let (conditions, assumptions) = conditions_of(circuit, data);
        let Some(drop) = conditions.voltage_drop(area, circuit.parallel) else {
            output.missing_on_run("a cable's resistance isn't known", &circuit.run_id);
            continue;
        };
        if drop <= limit {
            if circuit.ivd.is_none() {
                output.missing_on_run("a device's current isn't known", &circuit.run_id);
            }
            continue;
        }
        let rests_on_assumption = circuit.is_voltage_assumed || kindest_drop(circuit, data, area).is_some_and(|kindest| kindest <= limit);
        let mut assumptions = assumptions;
        assumptions.extend(design_assumptions(circuit));
        assumptions.extend(circuit.size_note.clone());
        assumptions.extend(circuit.floor.is_some().then(|| ON_TOP.to_string()));
        if circuit.input.connections.is_none() {
            assumptions.push(format!("Connections unknown, assumed {}", data.setting("connectionCount") as u32));
        }
        let theta = conditions.conductor_temperature(area, circuit.parallel).unwrap_or(f64::NAN);
        let length = circuit.input.length.unwrap_or(f64::NAN);
        let working = Working {
            inputs: vec![WorkingValue::number("current", ivd, "A"), WorkingValue::number("one-way length", length, "m"), WorkingValue::number("cross-section", area, "mm2"), WorkingValue::number("system voltage", nominal, "V")],
            method: "The loop resistance counts the length twice, at the cable's estimated temperature, plus the connections.".to_string(),
            numbers: vec![
                WorkingValue::number("voltage drop", drop, "V"),
                WorkingValue::number("limit", limit, "V"),
                WorkingValue::number("conductor temperature", theta, "degC"),
                WorkingValue::number("resistance", conditions.resistance_at(area, theta).unwrap_or(f64::NAN), "mOhm/m"),
                WorkingValue::number("connections", conditions.contacts, "mOhm"),
            ],
            deciding: Some(WorkingValue::number("voltage drop", drop, "V")),
            formula_id: Some("voltage-drop".to_string()),
            formula: Some(format!("ΔV = {} A × (2 × {} m × r + {} mΩ) / 1000 = {} V", one_decimal(ivd), number(length), number(conditions.contacts), number(drop))),
            deciding_test: Some(format!("voltage-drop-{level}")),
            assumptions,
        };
        if rests_on_assumption {
            output.unverified_failure("a drop only passes its limit going by what's assumed here", circuit, run_label(&state.model, circuit), format!("{} V against {} V", number(drop), number(limit)), working.assumptions);
            continue;
        }
        let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("drop", number(drop)), ("limit", number(limit)), ("percent", format!("{:.1}", drop / nominal * 100.0))]);
        output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
    }
}

/// How long this cable can be and still meet its drop limit, as the answer for when its length is known
fn drop_holds_up_to(state: &State, data: &SizingData, circuit: &Circuit, area: f64, level: &str) -> Option<WorkingValue> {
    let ivd = circuit.ivd.or(circuit.floor.map(|floor| floor.ivd)).filter(|ivd| *ivd > 0.0)?;
    let limit = drop_limit_for(circuit, data, circuit.nominal?, level)?;
    let (conditions, _) = conditions_of(circuit, data);
    let resistance = conditions.resistance_at(area, conditions.conductor_temperature(area, circuit.parallel)?)?;
    let metres = (limit * 1000.0 / ivd - conditions.contacts) * f64::from(circuit.parallel) / (2.0 * resistance);
    let said = if metres > 0.0 { format!("meets {} V up to {} m at {} A", number(limit), one_decimal(metres), one_decimal(ivd)) } else { format!("the connections alone reach {} V at {} A", number(limit), one_decimal(ivd)) };
    return Some(WorkingValue::text(&run_label(&state.model, circuit), said));
}

/// A cable that lands on the chassis while carrying current, or a device whose return has no way back but over the chassis
fn returns_through_chassis(state: &State, circuit: &Circuit) -> bool {
    let model = &state.model;
    let Some(design) = state.design.as_ref() else {
        return false;
    };
    let is_chassis = |port: usize| model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Chassis);
    let carries = circuit.ib.is_some_and(|ib| ib > 0.0);
    // The earth core of a mains cable lands on the chassis too, and carries nothing
    let is_earth = |port: usize| model.ports[port].polarity == Some(Polarity::Earth);
    let is_return_over_chassis = |wire: usize| {
        let (a, b) = (model.wires[wire].a, model.wires[wire].b);
        return (is_chassis(a) && !is_earth(b)) || (is_chassis(b) && !is_earth(a));
    };
    if carries && circuit.wires.iter().any(|&wire| is_return_over_chassis(wire)) {
        return true;
    }
    let Some((device, port)) = circuit.device else {
        return false;
    };
    let (_, Some(cold)) = terminals(model, device, model.ports[port].side) else {
        return false;
    };
    let chassis_nodes: BTreeSet<usize> = (0..model.ports.len()).filter(|&port| is_chassis(port)).map(|port| model.hard[port]).collect();
    if chassis_nodes.is_empty() {
        return false;
    }
    // Reaches a source's return without touching the chassis means the return is copper
    let source_returns: BTreeSet<usize> = model.banks.iter().flat_map(|bank| bank.batteries.iter().copied()).filter_map(|battery| terminals(model, battery, None).1).map(|port| model.hard[port]).collect();
    let mut seen = BTreeSet::new();
    let mut pending = vec![model.hard[cold]];
    let mut touches_chassis = false;
    while let Some(node) = pending.pop() {
        if chassis_nodes.contains(&node) {
            touches_chassis = true;
            continue;
        }
        if source_returns.contains(&node) {
            return false;
        }
        if !seen.insert(node) {
            continue;
        }
        for &position in &state.adjacency[node] {
            let branch = &design.network.branches[position];
            pending.push(if branch.a == node { branch.b } else { branch.a });
        }
    }
    return touches_chassis;
}

fn drop_limit_for(circuit: &Circuit, data: &SizingData, nominal: f64, level: &str) -> Option<f64> {
    let (_, row) = data.drop_limits.iter().find(|(class, row)| *class == circuit.class && row.voltage.is_none_or(|voltage| (voltage - nominal).abs() < 0.5))?;
    let value = match level {
        "target" => row.target,
        "advisory" => row.advisory,
        _ => row.hard,
    };
    let limit = if row.is_percent { value * nominal / 100.0 } else { value };
    return Some(match circuit.input.device.max_drop {
        Some(device) if level != "advisory" => limit.min(device),
        _ => limit,
    });
}

/// The method's margin for automotive fuses and thermal breakers
const DC_FUSE_MARGIN: f64 = 1.25;

/// T3, by `test`: `rating` for In ≤ Iz, `overload` for k2·In ≤ 1.45·Iz, `margin` for In ≥ margin·Ib
fn fuse_coordination(rule: &Rule, cx: &AnalysisContext, state: &State, output: &mut Output) {
    let Some(data) = data_of(state) else {
        return;
    };
    let test = rule.params.get("test").and_then(FactValue::as_text).unwrap_or("rating");
    for circuit in &state.circuits {
        if circuit.protection.is_empty() {
            continue;
        }
        let Some((rating, _)) = protection_rating(state, circuit) else {
            output.missing_on_run(FUSE_RATING_REASON, &circuit.run_id);
            if test == "rating" {
                output.details.extend(fuse_that_fits(state, data, circuit));
            }
            continue;
        };
        let names: Vec<&str> = circuit.protection.iter().map(|&device| state.model.devices[device].name()).collect();
        let placements: Vec<&PlacementId> = circuit.protection.iter().map(|&device| state.model.devices[device].placement_id).collect();
        match test {
            "margin" => {
                if circuit.is_current_from_protection {
                    continue;
                }
                // A fuse runs for hours at the current at the working voltage. The current at shut-off is what a cable is sized for.
                let Some(ib) = circuit.ivd.or(circuit.ib).or(circuit.floor.map(|floor| floor.ivd)) else {
                    output.missing_on_run("a device's current isn't known", &circuit.run_id);
                    continue;
                };
                // A margin is the family's. The method gives fuses and thermal breakers 1.25. Mains breakers have their own, so with
                // a family unknown there only the rating itself can be compared.
                let margin_of = |device: &Device| -> Option<f64> {
                    return match device.text("family").and_then(|id| data.family(id)) {
                        Some(family) => Some(family.margin),
                        None if is_on_mains(&state.model, device) || device.text("standard") == Some("EN 60898") => None,
                        None => Some(DC_FUSE_MARGIN),
                    };
                };
                let margin = circuit.protection.iter().map(|&device| margin_of(&state.model.devices[device])).try_fold(0.0_f64, |highest, margin| margin.map(|margin| highest.max(margin)));
                let Some(margin) = margin else {
                    if rating < ib {
                        output.push_rating_below_current(rule, state, circuit, rating, ib);
                    } else {
                        output.missing_on_run("a fuse's family isn't known, so its margin isn't", &circuit.run_id);
                    }
                    continue;
                };
                if rating >= margin * ib - 1e-9 {
                    if circuit.ivd.or(circuit.ib).is_none() {
                        output.missing_on_run("a device's current isn't known", &circuit.run_id);
                    }
                    continue;
                }
                // The method reports a margin it can't meet. It says so where the device's maker stops the fuse from going higher.
                let makers_cap = match (circuit.input.device.fuse_max, circuit.input.device.fuse_value) {
                    (Some(max), Some(value)) => Some(max.min(value)),
                    (cap, value) => cap.or(value),
                }
                // A cable carrying one device's current through its fuse, as its return does, has that maker's figure too
                .or_else(|| state.circuits.iter().filter(|other| other.protection == circuit.protection).find_map(|other| other.input.device.fuse_value.or(other.input.device.fuse_max)))
                .filter(|cap| rating >= cap - 1e-9 && margin * ib > *cap);
                // A rating inside the range its maker prints for this current is that maker's answer too
                let limits = std::iter::once(circuit).chain(state.circuits.iter().filter(|other| other.protection == circuit.protection)).find_map(|one| one.input.device.fuse_min.zip(one.input.device.fuse_max));
                let makers_range = limits.filter(|(min, max)| rating >= min - 1e-9 && rating <= max + 1e-9);
                let rests_on_assumption = rating >= margin * circuit.ivd_kindest.or(circuit.ib_kindest).or(circuit.floor.map(|floor| floor.ivd_kindest)).unwrap_or(ib) - 1e-9;
                let working = Working {
                    inputs: vec![WorkingValue::number("fuse", rating, "A"), WorkingValue::number("design current", ib, "A")],
                    method: match makers_cap {
                        Some(cap) => format!("Fuses aren't meant to run at their full rating for hours, so a margin is left above the design current. The device's maker stops at {} A, so the margin can't be met here and the maker's figure stands.", number(cap)),
                        None => "Fuses aren't meant to run at their full rating for hours, so a margin is left above the design current.".to_string(),
                    },
                    formula: Some(format!("{margin:.2} × {} A = {} A, and the fuse is {} A", one_decimal(ib), one_decimal(margin * ib), number(rating))),
                    deciding: Some(WorkingValue::number("fuse", rating, "A")),
                    formula_id: Some("fuse-margin".to_string()),
                    deciding_test: Some("margin".to_string()),
                    assumptions: design_assumptions(circuit).into_iter().chain(circuit.floor.is_some().then(|| ON_TOP.to_string())).collect(),
                    ..Working::default()
                };
                if rests_on_assumption {
                    output.unverified_failure("a fuse's margin only falls short going by what's assumed here", circuit, run_label(&state.model, circuit), format!("{} A against {} A of design current", number(rating), one_decimal(ib)), working.assumptions);
                    continue;
                }
                let mut summary = render(&rule.wording.explanation, &[("device", names.join(", ")), ("rating", number(rating)), ("current", one_decimal(ib)), ("needed", one_decimal(margin * ib))]);
                if let Some(alone) = each_alone(state, circuit, rating / margin, "this fuse") {
                    summary = format!("{summary} {alone}");
                }
                if let Some(cap) = makers_cap {
                    summary = format!("{summary} The device's maker stops at {} A, so that figure stands.", number(cap));
                } else if let Some((min, max)) = makers_range {
                    summary = format!("{summary} The device's maker gives {} to {} A, so that figure stands.", number(min), number(max));
                }
                // The maker's own fuse is the answer here. The method's margin can't overrule it, so it's said and not warned about.
                let severity = if makers_cap.is_some() || makers_range.is_some() { Severity::Info } else { rule.severity };
                output.push(Finding::of_rule(rule, circuit.run_id.as_str(), severity, summary, working).on_run(&circuit.run_id).on_placements(placements.iter().copied()));
            }
            _ => {
                let Some(area) = chosen_area(circuit, output) else {
                    continue;
                };
                let Some(capacity) = capacity(circuit, data, area) else {
                    output.missing_on_run("the table has no value for this size and installation", &circuit.run_id);
                    continue;
                };
                // Branches that come together are as strict as the one that opens last
                let opening = |devices: &[usize]| {
                    return devices.iter().map(|&device| k2_of(data, &state.model.devices[device])).fold((0.0_f64, BTreeSet::new()), |mut worst, (k2, note)| {
                        worst.0 = worst.0.max(k2);
                        worst.1.extend(note);
                        (worst.0, worst.1)
                    });
                };
                let falls_short = |rating: f64, k2: f64| if test == "overload" { k2 * rating / 1.45 > capacity.iz + 1e-9 } else { rating > capacity.iz + 1e-9 };
                // Too much on this cable has to go on through a fuse further along its line, which opens on it. What's short-circuited
                // here is still the fuses behind it, which the short-circuit tests hold it to.
                let mut rating = rating;
                let mut protecting = circuit.protection.clone();
                if let Some(ahead) = circuit.fuse_ahead.filter(|_| falls_short(rating, opening(&protecting).0)) {
                    let answer = (|| -> Result<Option<f64>, &'static str> {
                        let ahead_rating = known::<Amps>(state.model.devices[ahead.device].facts, "rating").ok_or(FUSE_RATING_REASON)?;
                        if ahead_rating >= rating {
                            return Ok(None);
                        }
                        // Too large for this cable as well, the answer is the same however far along it sits
                        if falls_short(ahead_rating, opening(&[ahead.device]).0) {
                            return Ok(None);
                        }
                        let metres = ahead.metres.ok_or("a length isn't confirmed")?;
                        let is_near = metres <= data.setting("overloadFuseMaxDistance") + 1e-9;
                        return Ok((is_near && clears_a_short(state, data, circuit, area)?).then_some(ahead_rating));
                    })();
                    match answer {
                        Ok(Some(ahead_rating)) => {
                            rating = ahead_rating;
                            protecting = vec![ahead.device];
                        }
                        Ok(None) => {}
                        Err(reason) => {
                            output.missing_on_run(reason, &circuit.run_id);
                            continue;
                        }
                    }
                }
                let names: Vec<&str> = protecting.iter().map(|&device| state.model.devices[device].name()).collect();
                let placements: Vec<&PlacementId> = protecting.iter().map(|&device| state.model.devices[device].placement_id).collect();
                let (k2, k2_notes) = opening(&protecting);
                let k2_assumed = !k2_notes.is_empty();
                let (fails, fails_best, needed) = if test == "overload" {
                    let needed = k2 * rating / 1.45;
                    // An overload point nobody published can't decide a failure on its own, so the kindest one that physics allows is compared too
                    let needed_best = if k2_assumed { rating / 1.45 } else { needed };
                    (needed > capacity.iz + 1e-9, needed_best > capacity.best + 1e-9, needed)
                } else {
                    (rating > capacity.iz + 1e-9, rating > capacity.best + 1e-9, rating)
                };
                if !fails {
                    continue;
                }
                let severity = if fails_best && !circuit.is_stated_vehicle_side { rule.severity } else { Severity::NotVerified };
                // Where the device's maker gives this fuse with this cable, the two sources differ, and the finding says so
                let makers_pair = severity != Severity::NotVerified && maker_gives_pair(circuit, rating, area);
                let is_at_its_kindest = severity != Severity::NotVerified && capacity.rests_on_conditions();
                let capacity = if is_at_its_kindest { capacity.at_its_kindest() } else { capacity };
                let capacity_sum = if is_at_its_kindest { formula_at(&best_case_conditions(circuit, data), circuit, data, data.between_rows(area).map_or(area, |(_, above)| above), capacity.iz) } else { capacity_formula(circuit, data, area, capacity.iz) };
                let formula = if test == "overload" { format!("{k2:.2} × {} A = {} A, against 1.45 × {} A = {} A", number(rating), one_decimal(k2 * rating), one_decimal(capacity.iz), one_decimal(1.45 * capacity.iz)) } else { format!("{} A > {} A", number(rating), one_decimal(capacity.iz)) };
                let mut assumptions = capacity.assumptions;
                if test == "overload" {
                    assumptions.extend(k2_notes);
                }
                let working = Working {
                    inputs: cable_inputs(circuit, area).into_iter().chain([WorkingValue::number("fuse", rating, "A")]).collect(),
                    method: if test == "overload" { "A fuse only opens reliably above its rating. The cable has to survive that overload.".to_string() } else { "The fuse has to be the weakest part, so its rating can't exceed the cable's capacity.".to_string() },
                    numbers: vec![
                        WorkingValue::number("capacity here", capacity.iz, "A"),
                        WorkingValue::number("fuse", rating, "A"),
                        WorkingValue::number("opening factor", k2, "x"),
                        WorkingValue::number("current that opens the fuse", k2 * rating, "A"),
                        WorkingValue::number("overload the cable tolerates", 1.45 * capacity.iz, "A"),
                    ],
                    deciding: Some(WorkingValue::number("capacity here", capacity.iz, "A")),
                    formula_id: Some("fuse-coordination".to_string()),
                    formula: Some(format!("{capacity_sum}; {formula}")),
                    deciding_test: Some(SizingTest::Coordination.id().to_string()),
                    assumptions,
                };
                if severity == Severity::NotVerified {
                    let reason = if circuit.is_stated_vehicle_side { "this is the vehicle's own wiring, which its body builder guide governs" } else { "a fuse only falls short going by what's assumed here" };
                    output.fixes.extend(circuit.sizing.suggested.and_then(|size| fix_by_larger_cable(cx, circuit, &state.model, size.0, circuit.sizing.parallel)));
                    output.unverified_failure(reason, circuit, run_label(&state.model, circuit), format!("{} A fuse, this cable carries {} A", number(rating), one_decimal(capacity.iz)), working.assumptions);
                    continue;
                }
                let mut summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("device", names.join(", ")), ("rating", number(rating)), ("capacity", one_decimal(capacity.iz)), ("needed", one_decimal(needed)), ("area", number(area))]);
                if is_at_its_kindest {
                    summary = format!("{summary} {AT_ITS_KINDEST}");
                }
                let mut working = working;
                if makers_pair {
                    summary = format!("{summary} The device's maker gives this fuse with this cable, so the two differ.");
                } else if let Some(which) = which_to_change(state, data, circuit, &protecting, capacity.iz) {
                    summary = format!("{summary} {which}");
                    // Which one to change goes by what's on the cable, so it rests on what's assumed about that too
                    working.assumptions.extend(design_assumptions(circuit));
                }
                let fix = circuit.sizing.suggested.and_then(|size| fix_by_larger_cable(cx, circuit, &state.model, size.0, circuit.sizing.parallel));
                output.push(Finding::of_rule(rule, circuit.run_id.as_str(), severity, summary, working).on_run(&circuit.run_id).on_placements(placements.iter().copied()).with_fix(fix));
            }
        }
    }
}

/// What's already known of the fuse a cable is waiting for: what its cable takes, what's on it asks for, and what its device's maker gives
fn fuse_that_fits(state: &State, data: &SizingData, circuit: &Circuit) -> Option<WorkingValue> {
    let conditions_assumed = circuit.area.and_then(|area| capacity(circuit, data, area)).is_some_and(|capacity| !capacity.assumptions.is_empty());
    let takes = circuit.area.and_then(|area| capacity(circuit, data, area)).map(|capacity| capacity.iz);
    let limits = &circuit.input.device;
    let most = [takes, limits.fuse_max, limits.fuse_value].into_iter().flatten().reduce(f64::min);
    let margin = circuit.protection.iter().filter_map(|&device| state.model.devices[device].text("family").and_then(|id| data.family(id))).map(|family| family.margin).reduce(f64::max).unwrap_or(DC_FUSE_MARGIN);
    let draws = circuit.ivd.or(circuit.ib).map(|current| margin * current);
    let least = [draws, limits.fuse_min].into_iter().flatten().reduce(f64::max);
    let said = match (least, most) {
        (Some(least), Some(most)) if least > most + 1e-9 => format!("no fuse fits yet: what's on it asks for {} A or more, and {} A is the most for this cable", one_decimal(least), one_decimal(most)),
        (Some(least), Some(most)) => format!("a fuse from {} A to {} A", one_decimal(least), one_decimal(most)),
        (None, Some(most)) => format!("a fuse up to {} A", one_decimal(most)),
        (Some(least), None) => format!("a fuse from {} A", one_decimal(least)),
        (None, None) => return None,
    };
    let assumed = if conditions_assumed { ", going by conditions assumed here" } else { "" };
    return Some(WorkingValue::text(&run_label(&state.model, circuit), format!("{said}{assumed}")));
}

/// Whether it's the fuse or the cable that's out of step, when what's on the cable is known: a fuse that leaves its margin over what
/// flows and still suits this cable is the one to change.
fn which_to_change(state: &State, data: &SizingData, circuit: &Circuit, protecting: &[usize], capacity: f64) -> Option<String> {
    let ib = circuit.ib?;
    let margin = protecting.iter().filter_map(|&device| state.model.devices[device].text("family").and_then(|id| data.family(id))).map(|family| family.margin).fold(None, |highest: Option<f64>, margin| Some(highest.map_or(margin, |value| value.max(margin))))?;
    let needed = margin * ib;
    return Some(if needed <= capacity + 1e-9 { format!("It's the fuse to change: what's on this cable draws {} A, so one from {} A would do.", one_decimal(ib), one_decimal(needed)) } else { format!("It's the cable to change: what's on it draws {} A, more than this cable takes with a fuse.", one_decimal(ib)) });
}

/// Whether the fuses behind a cable open on a short anywhere along it: within 5 s at its far end, and before the copper takes
/// more than it can. What isn't known is the reason to say.
fn clears_a_short(state: &State, data: &SizingData, circuit: &Circuit, area: f64) -> Result<bool, &'static str> {
    let voltage = circuit.input.low_voltage.or(circuit.nominal).ok_or("a fuse's rating or the system voltage isn't known")?;
    let (conditions, _) = conditions_of(circuit, data);
    let far = conditions.far_end_current(area, voltage).ok_or("a cable's resistance isn't known")?;
    let mut opens_at = 0.0;
    for &fuse in &circuit.protection {
        let device = &state.model.devices[fuse];
        let rating = known::<Amps>(device.facts, "rating").ok_or("a fuse's rating isn't known")?;
        let family = device.text("family").and_then(|id| data.family(id));
        let multiple = crate::fact::number_of(device.facts, "m5").or_else(|| family.and_then(|family| family.m5_at(rating))).ok_or("a fuse's 5 s opening current isn't published")?;
        opens_at += multiple * rating;
        let i2t = known::<AmpSquaredSeconds>(device.facts, "i2t").or_else(|| family.and_then(|family| family.rating_data(rating).i2t));
        let k = super::sizing::adiabatic_k(circuit.max_temperature.unwrap_or(data.setting("assumedMaxTemperature")), circuit.input.cable.as_ref().and_then(|cable| cable.short_circuit_temperature).unwrap_or(data.setting("assumedShortCircuitTemperature")));
        if i2t.is_some_and(|i2t| i2t > (k * area).powi(2)) {
            return Ok(false);
        }
    }
    return Ok(far >= opens_at);
}

/// True when the device at this cable's end gives this fuse and at least this cable together, by a stated pair or its fuse
/// and its cable table
fn maker_gives_pair(circuit: &Circuit, rating: f64, area: f64) -> bool {
    let limits = &circuit.input.device;
    let total = area * f64::from(circuit.parallel);
    if let Some((fuse, maker_area, parallel)) = limits.maker_pair {
        if rating <= fuse + 1e-9 && total + 1e-9 >= maker_area * f64::from(parallel) {
            return true;
        }
    }
    let Some(fuse) = limits.fuse_value.or(limits.fuse_max) else {
        return false;
    };
    // With no length, its largest size meets the table at any length
    let row = match circuit.input.length {
        Some(length) => limits.cable_table.iter().filter(|row| row.max_length >= length - 1e-9).min_by(|a, b| a.max_length.total_cmp(&b.max_length)),
        None => limits.cable_table.iter().max_by(|a, b| (a.area * f64::from(a.parallel)).total_cmp(&(b.area * f64::from(b.parallel)))),
    };
    return rating <= fuse + 1e-9 && row.is_some_and(|row| total + 1e-9 >= row.area * f64::from(row.parallel));
}

/// What `k` rests on when the cable doesn't say
fn temperature_assumptions(data: &SizingData, start: Option<f64>, end: Option<f64>) -> Vec<String> {
    let mut assumptions = Vec::new();
    if start.is_none() {
        assumptions.push(format!("Cable temperature limit unknown, assumed {:.0} °C for k", data.setting("assumedMaxTemperature")));
    }
    if end.is_none() {
        assumptions.push(format!("Cable short-circuit limit unknown, assumed {:.0} °C for k", data.setting("assumedShortCircuitTemperature")));
    }
    return assumptions;
}

/// A cable with no current in it before the fault, and the hottest short-circuit limit of any insulation in use
const KINDEST_CABLE_START: f64 = 30.0;
const KINDEST_CABLE_END: f64 = 350.0;

/// T4. The fuse's let-through energy against what the copper takes
fn short_circuit_withstand(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let Some(data) = data_of(state) else {
        return;
    };
    for circuit in &state.circuits {
        let Some(&fuse) = circuit.protection.first() else {
            continue;
        };
        let device = &state.model.devices[fuse];
        let Some(area) = chosen_area(circuit, output) else {
            continue;
        };
        let rating = known::<Amps>(device.facts, "rating");
        let stated_i2t = known::<AmpSquaredSeconds>(device.facts, "i2t");
        let family = device.text("family").and_then(|id| data.family(id));
        let Some(i2t) = stated_i2t.or_else(|| family.and_then(|family| family.rating_data(rating?).i2t)) else {
            output.missing_on_run(if rating.is_none() { FUSE_RATING_REASON } else { "a fuse's let-through energy isn't published" }, &circuit.run_id);
            continue;
        };
        let stated_start = circuit.max_temperature;
        let stated_end = circuit.input.cable.as_ref().and_then(|cable| cable.short_circuit_temperature);
        let start = stated_start.unwrap_or(data.setting("assumedMaxTemperature"));
        let end = stated_end.unwrap_or(data.setting("assumedShortCircuitTemperature"));
        let k = super::sizing::adiabatic_k(start, end);
        let limit = (k * area).powi(2);
        if i2t > limit {
            // With the cable's temperatures unknown, the failure has to hold on the kindest ones any cable has
            let kindest_k = super::sizing::adiabatic_k(stated_start.unwrap_or(KINDEST_CABLE_START), stated_end.unwrap_or(KINDEST_CABLE_END));
            if i2t <= (kindest_k * area).powi(2) {
                output.missing_on_run("a cable's temperature limits aren't known", &circuit.run_id);
                continue;
            }
            if let (None, Some(family)) = (stated_i2t, family) {
                output.unverified_failure("a cable only falls short of its fuse's let-through by the family's typical figure", circuit, run_label(&state.model, circuit), format!("{} A²s against {} A²s", number(i2t), number(limit)), vec![family.typical(&format!("A let-through of {} A²s", number(i2t)))]);
                continue;
            }
            let working = Working {
                inputs: vec![WorkingValue::number("fuse let-through", i2t, "A2s"), WorkingValue::number("cross-section", area, "mm2"), WorkingValue::number("k", k, "ratio")],
                method: "In a short circuit the cable has to survive until the fuse opens.".to_string(),
                formula: Some(format!("I²t = {} A²s > k²A² = ({:.0} × {} mm²)² = {} A²s", number(i2t), k, number(area), number(limit))),
                deciding: Some(WorkingValue::number("smallest size", i2t.sqrt() / k, "mm2")),
                formula_id: Some("short-circuit-withstand".to_string()),
                deciding_test: Some(SizingTest::ShortCircuit.id().to_string()),
                assumptions: temperature_assumptions(data, stated_start, stated_end),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("device", device.name().to_string()), ("area", number(area)), ("needed", one_decimal(i2t.sqrt() / k))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placement(device.placement_id));
        }
    }
}

/// T4b. A short at the far end has to open the fuse within 5 s
fn far_end_fault(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let Some(data) = data_of(state) else {
        return;
    };
    for circuit in &state.circuits {
        let Some(&fuse) = circuit.protection.first() else {
            continue;
        };
        let device = &state.model.devices[fuse];
        let Some(area) = chosen_area(circuit, output) else {
            continue;
        };
        let Some(rating) = known::<Amps>(device.facts, "rating") else {
            output.missing_on_run(FUSE_RATING_REASON, &circuit.run_id);
            continue;
        };
        let Some(voltage) = circuit.input.low_voltage.or(circuit.nominal) else {
            output.missing_on_run("the system voltage isn't known", &circuit.run_id);
            continue;
        };
        let stated_multiple = crate::fact::number_of(device.facts, "m5");
        let family = device.text("family").and_then(|id| data.family(id));
        let multiple = stated_multiple.or_else(|| family.and_then(|family| family.m5_at(rating)));
        if circuit.input.length.is_none() {
            output.missing_on_run("a length isn't confirmed", &circuit.run_id);
            let (conditions, _) = conditions_of(circuit, data);
            // How long it can be and still open the fuse, as the answer for when its length is known
            if let (Some(multiple), Some(resistance)) = (multiple, conditions.resistance_at(area, conditions.max_temperature)) {
                let metres = voltage * 1000.0 / (2.0 * resistance * multiple * rating);
                output.details.push(WorkingValue::text(&run_label(&state.model, circuit), format!("opens {} A within 5 s up to {} m", number(rating), one_decimal(metres))));
            }
            continue;
        }
        let Some(multiple) = multiple else {
            output.missing_on_run("a fuse's 5 s opening current isn't published", &circuit.run_id);
            continue;
        };
        let (conditions, far_assumptions) = conditions_of(circuit, data);
        let Some(far) = conditions.far_end_current(area, voltage) else {
            output.missing_on_run("a cable's resistance isn't known", &circuit.run_id);
            continue;
        };
        if far < multiple * rating {
            // A cable whose limit is unknown might not run that hot, and its cold resistance gives the most current it can
            let far_cold = circuit.input.length.and_then(|length| Some(voltage / (2.0 * length * data.resistance_20(area)? / 1000.0)));
            if circuit.max_temperature.is_none() && far_cold.is_some_and(|cold| cold >= multiple * rating) {
                output.missing_on_run("a cable's temperature limit isn't known", &circuit.run_id);
                continue;
            }
            if circuit.input.low_voltage.is_none() && circuit.is_voltage_assumed {
                output.missing_on_run("the voltage on this cable isn't known", &circuit.run_id);
                continue;
            }
            if let (None, Some(family)) = (stated_multiple, family) {
                output.unverified_failure("a far-end fault only falls short by the family's typical opening current", circuit, run_label(&state.model, circuit), format!("{} A against {} A", one_decimal(far), one_decimal(multiple * rating)), vec![family.typical(&format!("Opening within 5 s at {} times the rating", number(multiple)))]);
                continue;
            }
            let working = Working {
                inputs: vec![WorkingValue::number("voltage", voltage, "V"), WorkingValue::number("cross-section", area, "mm2"), WorkingValue::number("fuse", rating, "A"), WorkingValue::number("opens within 5 s at", multiple * rating, "A")],
                method: "A short at the far end drives current through the whole loop of cable, at its hottest resistance.".to_string(),
                numbers: vec![
                    WorkingValue::number("opening multiple", multiple, "x"),
                    WorkingValue::number("one-way length", circuit.input.length.unwrap_or(f64::NAN), "m"),
                    WorkingValue::number("resistance", conditions.resistance_at(area, conditions.max_temperature).unwrap_or(f64::NAN), "mOhm/m"),
                ],
                deciding: Some(WorkingValue::number("fault current", far, "A")),
                formula_id: Some("far-end-fault".to_string()),
                formula: Some(format!("{} A < {} × {} A", one_decimal(far), number(multiple), number(rating))),
                deciding_test: Some(SizingTest::FarEndFault.id().to_string()),
                assumptions: far_assumptions.into_iter().chain(circuit.size_note.clone()).collect(),
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("fault", one_decimal(far)), ("needed", one_decimal(multiple * rating))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placement(device.placement_id));
        }
    }
}

/// T5. Below the maker's table only: a larger cable is fine
fn device_cable_minimum(rule: &Rule, cx: &AnalysisContext, state: &State, output: &mut Output) {
    for circuit in &state.circuits {
        let Some((device_index, _)) = circuit.device else {
            continue;
        };
        let device = &state.model.devices[device_index];
        if circuit.input.device.cable_table.is_empty() {
            if circuit.faces_a_battery() {
                output.missing_on_run("the maker's cable sizes for a device aren't stated", &circuit.run_id);
            }
            continue;
        }
        let Some(area) = chosen_area(circuit, output) else {
            continue;
        };
        let table = &circuit.input.device.cable_table;
        let total = area * f64::from(circuit.parallel);
        let row = match circuit.input.length {
            Some(length) => {
                match table.iter().filter(|row| row.max_length >= length - 1e-9).min_by(|a, b| a.max_length.total_cmp(&b.max_length)) {
                    Some(row) => row,
                    None => {
                        // Past the table's longest, what its longest asks is the least this could need
                        let longest = table.iter().max_by(|a, b| a.max_length.total_cmp(&b.max_length));
                        match longest.filter(|row| total + 1e-9 < row.area * f64::from(row.parallel)) {
                            Some(row) => row,
                            None => {
                                output.missing_on_run("this length is beyond the maker's cable table", &circuit.run_id);
                                continue;
                            }
                        }
                    }
                }
            }
            // The table can answer with no length: at its largest size a cable meets every row, and below its smallest it meets none
            None => {
                let by_area = |row: &&super::sizing::DeviceCableRow| row.area * f64::from(row.parallel);
                let (Some(smallest), Some(largest)) = (table.iter().min_by(|a, b| by_area(a).total_cmp(&by_area(b))), table.iter().max_by(|a, b| by_area(a).total_cmp(&by_area(b)))) else {
                    continue;
                };
                if total + 1e-9 >= largest.area * f64::from(largest.parallel) {
                    continue;
                }
                if total + 1e-9 >= smallest.area * f64::from(smallest.parallel) {
                    output.missing_on_run("a length isn't confirmed", &circuit.run_id);
                    continue;
                }
                smallest
            }
        };
        let needed_total = row.area * f64::from(row.parallel);
        if total + 1e-9 < needed_total {
            let length_input = circuit.input.length.map_or_else(|| WorkingValue::unknown("length"), |length| WorkingValue::number("length", length, "m"));
            let working = Working {
                inputs: vec![length_input, WorkingValue::number("cable", area, "mm2"), WorkingValue::number("cables in parallel", f64::from(circuit.parallel), "x"), WorkingValue::number("maker's size for this length", row.area, "mm2"), WorkingValue::number("maker's cables in parallel", f64::from(row.parallel), "x")],
                method: if circuit.input.length.is_some() { "The maker's table gives a size per length. The row at or above this length applies.".to_string() } else { "The maker's table gives a size per length, and this cable is below its smallest, so no length changes the answer.".to_string() },
                deciding: Some(WorkingValue::number("maker's size for this length", row.area, "mm2")),
                formula_id: Some("device-minimum".to_string()),
                deciding_test: Some(SizingTest::DeviceMinimum.id().to_string()),
                ..Working::default()
            };
            // Parallel cables are compared as they stand, so the figures say what fails
            let in_parallel = |count: u32, size: f64| if count > 1 { format!("{count} × {}", number(size)) } else { number(size) };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("device", device.name().to_string()), ("area", in_parallel(circuit.parallel, area)), ("needed", in_parallel(row.parallel, row.area))]);
            let fix = fix_by_larger_cable(cx, circuit, &state.model, row.area, row.parallel);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placement(device.placement_id).with_fix(fix));
        }
    }
}

/// True when one of this circuit's cables ends on the device, and it isn't only further along the way
fn lands_on(model: &Model, circuit: &Circuit, device: usize) -> bool {
    return circuit.wires.iter().any(|&wire| model.devices[device].ports.contains(&model.wires[wire].a) || model.devices[device].ports.contains(&model.wires[wire].b));
}

/// T6
fn terminal_limit(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    for circuit in &state.circuits {
        let Some((device_index, _)) = circuit.device else {
            continue;
        };
        let device = &state.model.devices[device_index];
        // A terminal only limits the cable landing on it, not the rest of the way to the battery
        if !lands_on(&state.model, circuit, device_index) {
            continue;
        }
        let Some(limit) = circuit.input.device.terminal_max else {
            // A size its maker asks for lands on its terminal, so up to that the terminal's limit can't change this
            let makers_largest = circuit.input.device.cable_table.iter().map(|row| row.area).fold(f64::NEG_INFINITY, f64::max);
            let is_within_table = circuit.area.is_some_and(|area| area <= makers_largest + 1e-9);
            if circuit.faces_a_battery() && !is_within_table {
                output.missing_on_run("the maker's largest cable for a terminal isn't stated", &circuit.run_id);
            }
            continue;
        };
        let Some(area) = chosen_area(circuit, output) else {
            continue;
        };
        if area > limit + 1e-9 {
            let working = Working {
                inputs: vec![WorkingValue::number("cable", area, "mm2"), WorkingValue::number("terminal takes", limit, "mm2")],
                method: "The maker prints the largest cable the terminal takes.".to_string(),
                deciding: Some(WorkingValue::number("terminal takes", limit, "mm2")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("area", number(area)), ("limit", number(limit))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placement(device.placement_id));
        }
    }
}

/// T7, voltage. `nominal` compares the cable's nominal limit, `highest` its rated voltage with the highest in the system
fn cable_voltage(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    for circuit in state.circuits.iter().filter(|circuit| circuit.area.is_some() && !circuit.is_earth_conductor) {
        let cable = circuit.input.cable.as_ref();
        let highest = circuit.max_voltage.or(circuit.nominal);
        let nominal = circuit.nominal;
        let (Some(cable), Some(highest), Some(nominal)) = (cable, highest, nominal) else {
            output.missing_on_run("a cable's voltage rating isn't known", &circuit.run_id);
            continue;
        };
        let failing = if cable.nominal_limit.is_some_and(|limit| nominal > limit) {
            cable.nominal_limit.map(|limit| (limit, nominal))
        } else if cable.rated_voltage.is_some_and(|limit| highest > limit) {
            cable.rated_voltage.map(|limit| (limit, highest))
        } else {
            None
        };
        if cable.nominal_limit.is_none() && cable.rated_voltage.is_none() {
            output.missing_on_run("a cable's voltage rating isn't known", &circuit.run_id);
            continue;
        }
        if let Some((limit, voltage)) = failing {
            if circuit.is_voltage_assumed {
                output.missing_on_run("the mains voltage here isn't known", &circuit.run_id);
                continue;
            }
            let working = Working {
                inputs: vec![WorkingValue::number("cable's limit", limit, "V"), WorkingValue::number("voltage here", voltage, "V")],
                method: "The voltage here is compared with what the cable's sheet states.".to_string(),
                deciding: Some(WorkingValue::number("voltage here", voltage, "V")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("voltage", number(voltage)), ("limit", number(limit))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
        } else if circuit.is_voltage_assumed && circuit.class != super::sizing::CircuitClass::Ac {
            // A bank with one battery's voltage gone reads lower than it is, so a pass says nothing
            output.missing_on_run("the voltage on this cable isn't known", &circuit.run_id);
        }
    }
}

/// T7, temperature. The route's ambient has to stay below the cable's limit.
fn cable_temperature(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    for circuit in state.circuits.iter().filter(|circuit| circuit.area.is_some()) {
        let (Some(ambient), Some(limit)) = (circuit.input.ambient, circuit.max_temperature) else {
            output.missing_on_run("the ambient temperature or the cable's limit isn't known", &circuit.run_id);
            continue;
        };
        if ambient >= limit {
            let working = Working {
                inputs: vec![WorkingValue::number("ambient", ambient, "degC"), WorkingValue::number("cable's limit", limit, "degC")],
                method: "A cable can't carry current in air at or above its own temperature limit.".to_string(),
                deciding: Some(WorkingValue::number("ambient", ambient, "degC")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("ambient", number(ambient)), ("limit", number(limit))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
        }
    }
}

/// SIZE-C1: a maker's stated insulation class
fn cable_insulation(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    for circuit in &state.circuits {
        let Some((device_index, _)) = circuit.device else {
            continue;
        };
        let Some(required) = circuit.input.device.required_insulation else {
            // A class a maker's table is only worked out for leaves the choice with the installation, so a lower one is said and isn't a fault
            let basis = known::<Celsius>(state.model.devices[device_index].facts, "cableTableTemperature").filter(|_| circuit.faces_a_battery());
            if let (Some(basis), Some(limit), Some(wording)) = (basis, circuit.max_temperature, rule.params.get("basisExplanation").and_then(FactValue::as_text)) {
                if limit < basis {
                    let device = &state.model.devices[device_index];
                    let working = Working {
                        inputs: vec![WorkingValue::number("cable", limit, "degC"), WorkingValue::number("maker's table is for", basis, "degC")],
                        method: "The device's manual works out its cable table for a temperature class, and leaves what the installation requires open. Current capacity is checked for this cable as it is.".to_string(),
                        ..Working::default()
                    };
                    let summary = render(wording, &[("run", run_label(&state.model, circuit)), ("device", device.name().to_string()), ("limit", number(limit)), ("required", number(basis))]);
                    output.push(Finding::of_rule(rule, circuit.run_id.as_str(), Severity::Info, summary, working).on_run(&circuit.run_id).on_placement(device.placement_id));
                }
                continue;
            }
            // It's a line of a maker's cable section, so one that gives no cable sizes has none to read, and that they're missing is said already
            if circuit.faces_a_battery() && !circuit.input.device.cable_table.is_empty() {
                output.missing_on_run("the maker's cable temperature class isn't stated", &circuit.run_id);
            }
            continue;
        };
        let device = &state.model.devices[device_index];
        let Some(limit) = circuit.max_temperature else {
            output.missing_on_run("a cable's temperature class isn't known", &circuit.run_id);
            continue;
        };
        if limit < required {
            let working = Working {
                inputs: vec![WorkingValue::number("cable", limit, "degC"), WorkingValue::number("maker asks for", required, "degC")],
                method: "The device's manual states a cable temperature class.".to_string(),
                deciding: Some(WorkingValue::number("cable", limit, "degC")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("device", device.name().to_string()), ("limit", number(limit)), ("required", number(required))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placement(device.placement_id));
        }
    }
}

/// SIZE-C2: a cable type made for one kind of laying, and ELEC-CBL-03: a maker asking to stay out of closed conduit
fn cable_installation(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let Some(data) = data_of(state) else {
        return;
    };
    let test = rule.params.get("test").and_then(FactValue::as_text).unwrap_or("cable");
    if test != "closed-conduit" {
        protected_laying(rule, data, state, output);
        return;
    }
    for circuit in state.circuits.iter().filter(|circuit| circuit.area.is_some()) {
        // How it's laid only matters where a device's maker forbids it, or might
        let flag = circuit.device.map(|(index, _)| state.model.devices[index].flag("forbidsClosedConduit"));
        if matches!(flag, None | Some(Some(false))) {
            continue;
        }
        // It's a line in a maker's cable table, so a device with no table has none, and that the table is missing is said already
        if flag == Some(None) && circuit.input.device.cable_table.is_empty() {
            continue;
        }
        let Some(installation) = circuit.input.installation else {
            output.missing_on_run("how the cable is laid isn't known", &circuit.run_id);
            continue;
        };
        let is_wrong = {
            if flag == Some(None) && installation.is_sheathed() {
                output.missing_on_run("the maker's word on closed conduit isn't stated", &circuit.run_id);
                continue;
            }
            flag == Some(Some(true)) && installation.is_sheathed()
        };
        if is_wrong {
            let working = Working {
                inputs: vec![WorkingValue::text("installation", format!("{installation:?}"))],
                method: "The way the cable is laid is compared with what its maker or the device's maker says.".to_string(),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
        }
    }
}

/// A cable type its maker means for protected laying. How it's laid thermally can't say whether a run is protected, so only
/// a stated `isSheathed` answers. A person says it once, and the maker's point reads once per cable type. A bond to the
/// chassis or an earth is the use the same maker allows it laid directly.
fn protected_laying(rule: &Rule, data: &SizingData, state: &State, output: &mut Output) {
    let model = &state.model;
    let mut unprotected: BTreeMap<&str, BTreeSet<&RunId>> = BTreeMap::new();
    for circuit in state.circuits.iter().filter(|circuit| circuit.area.is_some() && !circuit.is_earth_conductor) {
        let wire = &model.wires[circuit.wires[0]];
        let lands_on_earth = |port: usize| model.ports[port].polarity == Some(Polarity::Earth) || model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Chassis);
        if lands_on_earth(wire.a) || lands_on_earth(wire.b) {
            continue;
        }
        let facts = wire.material.and_then(|definition| definition.material.as_ref()).map(|material| &material.facts);
        let is_sheathed = wire.run.conditions.as_ref().and_then(|facts| crate::fact::flag_of(facts, "isSheathed"));
        // Laid protected answers this whatever the cable is
        if is_sheathed == Some(true) {
            continue;
        }
        let Some(cable_type) = facts.and_then(|facts| text_of(facts, "cableType")) else {
            output.missing_on_run("a cable's type isn't known", &circuit.run_id);
            continue;
        };
        if data.cable_type(cable_type).is_none_or(|cable| cable.required_installation.is_none()) {
            continue;
        }
        match is_sheathed {
            Some(true) => {}
            Some(false) => {
                unprotected.entry(cable_type).or_default().insert(&circuit.run_id);
            }
            None => output.missing_on_run(PROTECTED_REASON, &circuit.run_id),
        }
    }
    for (cable_type, runs) in unprotected {
        let working = Working {
            inputs: vec![WorkingValue::text("cable type", cable_type), WorkingValue::number("runs stated as unprotected", runs.len() as f64, "x")],
            method: "What's stated about each run is compared with what the cable type's maker says about protected laying.".to_string(),
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("cable", cable_type.to_uppercase()), ("count", runs.len().to_string())]);
        let mut finding = Finding::of_rule(rule, cable_type, rule.severity, summary, working);
        finding.run_ids = runs.into_iter().cloned().collect();
        output.push(finding);
    }
}

/// SIZE-D1: what the device still sees at the lowest battery voltage
fn device_minimum_voltage(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let Some(data) = data_of(state) else {
        return;
    };
    for circuit in &state.circuits {
        let Some((device_index, _)) = circuit.device else {
            continue;
        };
        let device = &state.model.devices[device_index];
        let Some(minimum) = circuit.input.device.min_voltage else {
            // What only charges a battery has no lowest voltage to fall under
            if !is_only_a_charger(&state.model, device_index) && !matches!(device.kind, DeviceKind::Alternator | DeviceKind::SolarPanel) && circuit.faces_a_battery() && circuit.device.is_some_and(|(_, port)| super::circuits::is_battery_side(&state.model, device, port)) {
                output.missing_on_run("the maker's lowest voltage for a device isn't stated", &circuit.run_id);
            }
            continue;
        };
        let Some(low) = circuit.input.low_voltage else {
            output.missing_on_run("the lowest battery voltage isn't known", &circuit.run_id);
            continue;
        };
        // Below its minimum at the battery is below it at the device, whatever the cable
        let is_short_at_battery = low < minimum;
        let is_current_known = circuit.ivd.is_some() || circuit.floor.is_some();
        let (conditions, assumptions) = conditions_of(circuit, data);
        let drop = if is_short_at_battery {
            0.0
        } else {
            let Some(area) = chosen_area(circuit, output) else {
                continue;
            };
            // Nothing on it drops nothing, and what the battery gives is what it sees, whatever the length
            if circuit.input.length.is_none() && circuit.floor.is_none() && circuit.ivd.is_some_and(|ivd| ivd.abs() < 1e-9) {
                continue;
            }
            if circuit.input.length.is_none() {
                output.missing_on_run("a length isn't confirmed", &circuit.run_id);
                continue;
            }
            if !is_current_known {
                output.missing_on_run("a device's current isn't known", &circuit.run_id);
                continue;
            }
            let Some(drop) = conditions.voltage_drop(area, circuit.parallel) else {
                output.missing_on_run("a cable's resistance isn't known", &circuit.run_id);
                continue;
            };
            drop
        };
        let at_device = low - drop;
        if at_device >= minimum && circuit.ivd.is_none() {
            output.missing_on_run("a device's current isn't known", &circuit.run_id);
        }
        if at_device < minimum {
            if circuit.area.and_then(|area| kindest_drop(circuit, data, area)).is_some_and(|kindest| low - kindest >= minimum) {
                output.missing_on_run("the drop to this device only falls short going by what's assumed", &circuit.run_id);
                continue;
            }
            let assumptions = assumptions.into_iter().chain(design_assumptions(circuit)).chain(circuit.size_note.clone()).collect();
            let working = Working {
                inputs: vec![WorkingValue::number("lowest battery voltage", low, "V"), WorkingValue::number("voltage drop", drop, "V"), WorkingValue::number("device's minimum", minimum, "V")],
                method: "The drop comes off the battery's lowest voltage, and the rest has to reach the device's minimum.".to_string(),
                formula: Some(format!("{} V − {} V = {} V", number(low), number(drop), number(at_device))),
                deciding: Some(WorkingValue::number("at the device", at_device, "V")),
                formula_id: Some("voltage-drop".to_string()),
                assumptions,
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("voltage", number(at_device)), ("minimum", number(minimum))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placement(device.placement_id));
        }
    }
}

/// A named comparison of a device's fact with what the system puts on it
fn device_limit(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let limit = rule.params.get("limit").and_then(FactValue::as_text).unwrap_or("");
    let report = |output: &mut Output, device: &Device, value: f64, bound: f64, unit: &str, method: &str| {
        let working = Working {
            inputs: vec![WorkingValue::number("value here", value, unit), WorkingValue::number("limit", bound, unit)],
            method: method.to_string(),
            deciding: Some(WorkingValue::number("value here", value, unit)),
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("value", one_decimal(value)), ("limit", one_decimal(bound))]);
        output.push(Finding::of_rule(rule, &format!("{}:{limit}", device.placement_id), rule.severity, summary, working).on_placement(device.placement_id));
    };
    match limit {
        "pv-voc" | "pv-isc" | "pv-power" | "pv-hot-vmp" | "pv-high-voltage" => {
            for (index, device) in model.devices.iter().enumerate() {
                if device.kind != DeviceKind::Mppt {
                    continue;
                }
                let (Some(hot), Some(_)) = terminals(model, index, Some("input")) else {
                    continue;
                };
                let network = model.network_of_net[model.nets[hot]];
                let panels: Vec<&Device> = model.devices.iter().filter(|candidate| candidate.kind == DeviceKind::SolarPanel && candidate.ports.iter().any(|&port| model.network_of_net[model.nets[port]] == network)).collect();
                if panels.is_empty() {
                    continue;
                }
                let (series, strings) = pv_layout(state, &panels);
                let first = panels[0];
                match limit {
                    "pv-voc" => {
                        let (Some(voc), Some(controller)) = (first.volts("openCircuitVoltage"), device.volts("maxPvVoltage")) else {
                            output.missing_on_placement("a panel's open-circuit voltage or the controller's limit isn't known", device.placement_id);
                            continue;
                        };
                        let coefficient = known::<Percent>(first.facts, "vocTemperatureCoefficient");
                        let lowest = known::<Celsius>(device.facts, "designMinTemperature");
                        let cold_factor = match (coefficient, lowest) {
                            (Some(coefficient), Some(lowest)) => Some(1.0 + coefficient.abs() / 100.0 * (25.0 - lowest)),
                            _ => None,
                        };
                        let array = voc * f64::from(series);
                        let corrected = array * cold_factor.unwrap_or(1.0);
                        if corrected > controller {
                            report(output, device, corrected, controller, "V", "The array's open-circuit voltage, raised for cold where the coefficient is known, against the controller's maximum.");
                        } else if cold_factor.is_none() {
                            output.missing_on_placement("the cold correction needs the panel's coefficient and a lowest temperature", device.placement_id);
                        }
                    }
                    "pv-isc" => {
                        let (Some(isc), Some(controller)) = (known::<Amps>(first.facts, "shortCircuitCurrent"), known::<Amps>(device.facts, "maxPvCurrent")) else {
                            output.missing_on_placement("a panel's short-circuit current or the controller's limit isn't known", device.placement_id);
                            continue;
                        };
                        let array = isc * f64::from(strings);
                        if array > controller {
                            report(output, device, array, controller, "A", "The array's short-circuit current against the controller's maximum.");
                        }
                    }
                    "pv-power" => {
                        let wired = terminals(model, index, Some("output"));
                        let on_its_bank = wired.0.zip(wired.1).and_then(|(hot, cold)| model.voltage_across(hot, cold)).map(f64::abs).filter(|voltage| *voltage > 0.0);
                        // A controller that sets itself to its battery gives a power for each, and what it's wired to says which
                        let by_voltage = value_of(device.facts, "maxPvPowerByVoltage").and_then(FactValue::as_list).and_then(|rows| {
                            let voltage = on_its_bank?;
                            return rows.iter().filter_map(|row| Some((row.field("voltage")?.as_number()?, row.field("power")?.as_number()?))).find(|(row, _)| (voltage - row).abs() <= row * super::model::NOMINAL_TOLERANCE).map(|(_, power)| power);
                        });
                        let (Some(power), Some(controller)) = (known::<Watts>(first.facts, "ratedPower"), known::<Watts>(device.facts, "maxPvPower").or(by_voltage)) else {
                            output.missing_on_placement("a panel's power or the controller's nominal power isn't known", device.placement_id);
                            continue;
                        };
                        let array = power * panels.len() as f64;
                        if array > controller {
                            report(output, device, array, controller, "W", "More panel power than the controller's nominal power is clipped, not damaging.");
                        }
                    }
                    "pv-hot-vmp" => {
                        let Some(vmp) = first.volts("maxPowerVoltage") else {
                            output.missing_on_placement("a panel's working voltage isn't known", device.placement_id);
                            continue;
                        };
                        // What it's wired to says, for a controller that sets itself to its battery
                        let wired = terminals(model, index, Some("output"));
                        let on_its_bank = wired.0.zip(wired.1).and_then(|(hot, cold)| model.voltage_across(hot, cold)).map(f64::abs).filter(|voltage| *voltage > 0.0);
                        let Some(battery) = device.volts("nominalVoltage").or(on_its_bank) else {
                            output.missing_on_placement("the controller's battery voltage isn't known", device.placement_id);
                            continue;
                        };
                        let margin = rule.params.get("marginVolts").and_then(FactValue::as_number).unwrap_or(5.0);
                        let array = vmp * f64::from(series);
                        if array < battery + margin {
                            report(output, device, array, battery + margin, "V", "A controller starts charging only when the panels sit a margin above the battery.");
                        }
                    }
                    _ => {
                        let Some(voc) = first.volts("openCircuitVoltage") else {
                            output.missing_on_placement("a panel's open-circuit voltage isn't known", device.placement_id);
                            continue;
                        };
                        let threshold = rule.params.get("thresholdVolts").and_then(FactValue::as_number).unwrap_or(60.0);
                        let array = voc * f64::from(series);
                        if array > threshold {
                            report(output, device, array, threshold, "V", "Above this voltage the circuit needs shock protection under the rules this source names.");
                        }
                    }
                }
            }
        }
        "discharge" | "charge" => {
            let Some(design) = state.design.as_ref() else {
                return;
            };
            for bank in &model.banks {
                for &battery in bank.batteries.iter().filter(|&&battery| terminals(model, battery, None).0.is_some_and(|hot| model.nets[hot] == bank.pos_net)) {
                    let device = &model.devices[battery];
                    let name = if limit == "discharge" { "maxDischargeCurrent" } else { "maxChargeCurrent" };
                    let Some(bound) = known::<Amps>(device.facts, name) else {
                        // A vehicle's own battery has no such figure to look up, and this rule is about the living installation.
                        // With nothing drawing or feeding it there's nothing to hold against a limit.
                        let carries = terminals(model, battery, None).0.is_some_and(|hot| {
                            let node = model.hard[hot];
                            return state.adjacency[node].iter().any(|&position| [&design.discharge_vd, &design.charge, &design.unknown].iter().any(|currents| currents[position].abs() > 1e-4));
                        });
                        if !is_vehicle_battery(model, device) && carries {
                            output.missing_on_placement("a battery's current limit isn't known", device.placement_id);
                        }
                        continue;
                    };
                    let Some(hot) = terminals(model, battery, None).0 else {
                        continue;
                    };
                    let node = model.hard[hot];
                    let flow_of = |currents: &[f64]| -> f64 {
                        return state.adjacency[node]
                            .iter()
                            .map(|&position| {
                                let branch = &design.network.branches[position];
                                return if branch.a == node { currents[position] } else { -currents[position] };
                            })
                            .sum::<f64>()
                            .abs();
                    };
                    // A battery's limit is about its working voltage. The current at shut-off is for sizing a cable, and a battery reaches it only as it stops.
                    let (flow, kindest) = if limit == "discharge" { (flow_of(&design.discharge_vd), flow_of(&design.discharge_vd_kindest)) } else { (flow_of(&design.charge), flow_of(&design.charge)) };
                    // What's known fits, and what a device with no stated current adds comes on top of it
                    let unknown_flow = if limit == "discharge" { flow_of(&design.unknown_draw) } else { flow_of(&design.unknown_feed) };
                    if flow <= bound && unknown_flow > 1e-4 {
                        output.missing_on_placement("what a device on this bank draws or feeds isn't known", device.placement_id);
                    }
                    if flow > bound {
                        if kindest <= bound {
                            output.missing_on_placement("the current through this battery only passes its limit going by what's assumed about a device", device.placement_id);
                            continue;
                        }
                        // What's assumed about anything on this bank is in the sum
                        let network = model.network_of_net[bank.pos_net];
                        let assumptions: BTreeSet<String> = design.assumptions_by_device.iter().filter(|(index, _)| model.devices[**index].ports.iter().any(|&port| model.network_of_net[model.nets[port]] == network)).flat_map(|(_, list)| list.iter().cloned()).collect();
                        let working = Working {
                            inputs: vec![WorkingValue::number("value here", flow, "A"), WorkingValue::number("limit", bound, "A")],
                            method: "The loads' or chargers' design currents add up here, with no allowance for what doesn't run together.".to_string(),
                            deciding: Some(WorkingValue::number("value here", flow, "A")),
                            assumptions: assumptions.into_iter().collect(),
                            ..Working::default()
                        };
                        let mut summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("value", one_decimal(flow)), ("limit", one_decimal(bound))]);
                        if let Some(alone) = each_source_alone(state, network, limit == "charge", bound) {
                            summary = format!("{summary} {alone}");
                        }
                        output.push(Finding::of_rule(rule, &format!("{}:{limit}", device.placement_id), rule.severity, summary, working).on_placement(device.placement_id));
                    }
                }
            }
        }
        "battery-capacity" | "battery-capacity-largest" => {
            let name = if limit == "battery-capacity" { "minBatteryCapacity" } else { "maxBatteryCapacity" };
            for (index, device) in model.devices.iter().enumerate() {
                // What's asked of an inverter's maker, and read from any other part that gives it
                let battery_side = match device.kind {
                    DeviceKind::InverterCharger => Some("dc"),
                    DeviceKind::Converter | DeviceKind::Mppt => Some("output"),
                    _ => continue,
                };
                let (Some(hot), _) = terminals(model, index, battery_side) else {
                    continue;
                };
                let banks = model.banks_of_net(model.nets[hot]);
                let Some(bank) = banks.first() else {
                    continue;
                };
                let Some(bound) = known::<AmpHours>(device.facts, name) else {
                    if limit == "battery-capacity" && device.kind == DeviceKind::InverterCharger {
                        output.missing_on_placement("the maker's smallest battery for a device isn't stated", device.placement_id);
                    }
                    continue;
                };
                let capacity = bank.batteries.iter().map(|&battery| known::<AmpHours>(model.devices[battery].facts, "capacity")).try_fold(0.0, |sum, value| value.map(|value| sum + value));
                let Some(capacity) = capacity.map(|sum: f64| sum / f64::from(bank.series)) else {
                    output.missing_on_placement("a battery's capacity isn't known", device.placement_id);
                    continue;
                };
                if limit == "battery-capacity" && capacity < bound {
                    report(output, device, capacity, bound, "Ah", "The bank's capacity against the smallest the device's maker gives.");
                }
                if limit == "battery-capacity-largest" && capacity > bound {
                    report(output, device, capacity, bound, "Ah", "The bank's capacity against the largest the device's maker gives.");
                }
            }
        }
        "ac-input-protection" => {
            for (index, device) in model.devices.iter().enumerate() {
                if device.kind != DeviceKind::InverterCharger {
                    continue;
                }
                let Some(bound) = known::<Amps>(device.facts, "maxAcInputProtection") else {
                    // Asked only where its mains input is in use
                    if terminals(model, index, Some("ac-input")).0.is_some_and(|hot| model.wired_ports[hot]) {
                        output.missing_on_placement("the maker's largest fuse on an AC input isn't stated", device.placement_id);
                    }
                    continue;
                };
                let (Some(hot), _) = terminals(model, index, Some("ac-input")) else {
                    continue;
                };
                // The protection that faces this input: the first on each way from it, however the mains is laid out, and not what
                // protects another branch or stands behind this one
                let short_of_protection = reach_until(state, model.hard[hot], |candidate| candidate.kind.is_protective());
                for candidate in model.devices.iter().filter(|candidate| candidate.kind.is_protective() && !candidate.ports.iter().all(|&port| short_of_protection.contains(&model.hard[port])) && candidate.ports.iter().any(|&port| short_of_protection.contains(&model.hard[port]))) {
                    let Some(rating) = known::<Amps>(candidate.facts, "rating") else {
                        output.missing_on_placement("a breaker's rating isn't known", candidate.placement_id);
                        continue;
                    };
                    if rating > bound {
                        report(output, candidate, rating, bound, "A", "The protection on the inverter's AC input against the maker's limit.");
                    }
                }
            }
        }
        "system-dc-voltage" | "system-ac-voltage" | "system-12v-note" => {
            for bank in &model.banks {
                let Some(voltage) = bank.nominal else {
                    output.missing_on_placement("a battery's voltage isn't known", model.devices[bank.batteries[0]].placement_id);
                    continue;
                };
                let device = &model.devices[bank.batteries[0]];
                let threshold = rule.params.get("thresholdVolts").and_then(FactValue::as_number).unwrap_or(48.0);
                let class = voltage_class_of(voltage);
                // This is about the whole bank, so it marks every battery in it
                let mut report_bank = |bound: f64, method: &str| {
                    let working = Working {
                        inputs: vec![WorkingValue::number("value here", class, "V"), WorkingValue::number("limit", bound, "V")],
                        method: method.to_string(),
                        deciding: Some(WorkingValue::number("value here", class, "V")),
                        ..Working::default()
                    };
                    let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("value", one_decimal(class)), ("limit", one_decimal(bound))]);
                    let placements: BTreeSet<&PlacementId> = bank.batteries.iter().map(|&battery| model.devices[battery].placement_id).collect();
                    let key = placements.iter().next().map_or(String::new(), |id| id.as_str().to_string());
                    output.push(Finding::of_rule(rule, &format!("{key}:{limit}"), rule.severity, summary, working).on_placements(placements));
                };
                if limit == "system-dc-voltage" && class > threshold {
                    report_bank(threshold, "The bank's nominal voltage against the scope of the standard.");
                }
                if limit == "system-12v-note" && (class - 12.0).abs() > 1.0 {
                    report_bank(12.0, "EN 1648-2:2018 covers 12 V systems, so it doesn't apply to this one.");
                }
            }
            if limit == "system-ac-voltage" {
                let threshold = rule.params.get("thresholdVolts").and_then(FactValue::as_number).unwrap_or(230.0);
                for device in model.devices.iter().filter(|device| device.kind == DeviceKind::ShoreInlet) {
                    let Some(voltage) = device.volts("nominalVoltage") else {
                        output.missing_on_placement("the inlet's voltage isn't known", device.placement_id);
                        continue;
                    };
                    if voltage > threshold + 1.0 {
                        report(output, device, voltage, threshold, "V", "The inlet's voltage against the scope of the standard.");
                    }
                }
            }
        }
        "load-consistency" => {
            for device in model.devices.iter().filter(|device| device.kind == DeviceKind::Load) {
                let (Some(amps), Some(watts), Some(volts)) = (known::<Amps>(device.facts, "ratedCurrent"), known::<Watts>(device.facts, "ratedPower"), device.volts("nominalVoltage")) else {
                    continue;
                };
                let implied = watts / volts;
                if (implied - amps).abs() > 0.3 * amps.max(implied) {
                    report(output, device, implied, amps, "A", "A load's power over its voltage should give about its stated current.");
                }
            }
        }
        _ => {}
    }
}

fn voltage_class_of(voltage: f64) -> f64 {
    for class in [12.0, 24.0, 48.0] {
        if (voltage - class).abs() <= class * 0.25 {
            return class;
        }
    }
    return voltage;
}

/// Panels in series share a current, strings in parallel add. Read from the design current of each panel's own wiring.
fn pv_layout(state: &State, panels: &[&Device]) -> (u32, u32) {
    let model = &state.model;
    let mut nets: BTreeMap<usize, u32> = BTreeMap::new();
    for panel in panels {
        for &port in &panel.ports {
            if model.ports[port].polarity.is_some_and(Polarity::is_hot) {
                *nets.entry(model.nets[port]).or_insert(0) += 1;
            }
        }
    }
    // A net where hot ports meet is a parallel point. The strings are the hot ports on the most common net.
    let strings = nets.values().copied().max().unwrap_or(1).max(1);
    let series = (panels.len() as u32 / strings).max(1);
    return (series, strings);
}

/// The batteries at the two ends of a battery's series string, found by walking up and down its nets. A battery inside a
/// string feeds through them, so that's where its way to anything starts.
fn string_ends(model: &Model, battery: usize) -> (Vec<usize>, Vec<usize>) {
    let walk = |upward: bool| -> Vec<usize> {
        let Some(bank) = model.banks.iter().find(|bank| bank.batteries.contains(&battery)) else {
            return vec![battery];
        };
        let mut ends = Vec::new();
        let mut seen = BTreeSet::new();
        let mut pending = vec![battery];
        while let Some(here) = pending.pop() {
            if !seen.insert(here) {
                continue;
            }
            let (hot, cold) = terminals(model, here, None);
            let Some(net) = (if upward { hot } else { cold }).map(|port| model.nets[port]) else {
                ends.push(here);
                continue;
            };
            let next: Vec<usize> = bank.batteries.iter().copied().filter(|&other| (if upward { terminals(model, other, None).1 } else { terminals(model, other, None).0 }).is_some_and(|port| model.nets[port] == net)).collect();
            if next.is_empty() {
                ends.push(here);
            }
            pending.extend(next);
        }
        return ends;
    };
    return (walk(true), walk(false));
}

/// The ports through which something is fed from a source of this system: a converter's input, an inverter's DC side from
/// a battery and its mains input from an inlet, a load's pair in that system
fn fed_terminals(model: &Model, device: usize, is_ac: bool) -> (Option<usize>, Option<usize>) {
    let side = match model.devices[device].kind {
        DeviceKind::Converter | DeviceKind::Mppt => Some("input"),
        DeviceKind::InverterCharger if is_ac => Some("ac-input"),
        DeviceKind::InverterCharger => Some("dc"),
        _ => None,
    };
    return terminals_of_system(model, device, side, is_ac);
}

/// A part on a battery that only ever feeds it: a mains charger with no output of its own to supply, or a solar controller
fn is_only_a_charger(model: &Model, device: usize) -> bool {
    return match model.devices[device].kind {
        DeviceKind::InverterCharger => !has_side(model, device, "ac-output"),
        DeviceKind::Mppt => true,
        _ => false,
    };
}

/// Where something charging a battery connects to it
fn charging_terminal(model: &Model, device: usize) -> Option<usize> {
    return match model.devices[device].kind {
        DeviceKind::Converter | DeviceKind::Mppt => terminals_of_system(model, device, Some("output"), false).0,
        DeviceKind::InverterCharger => terminals_of_system(model, device, Some("dc"), false).0,
        _ => None,
    };
}

/// A battery that's part of the vehicle: its part states a cold-cranking rating, its data says so, or a person says the
/// cable on it is the vehicle's own. Rules about the living installation don't reach it.
fn is_vehicle_battery(model: &Model, device: &Device) -> bool {
    if crate::fact::value_of(device.facts, "coldCranking").is_some() || device.flag("isVehicleBattery") == Some(true) {
        return true;
    }
    return model.wires.iter().any(|wire| (device.ports.contains(&wire.a) || device.ports.contains(&wire.b)) && wire.run.conditions.as_ref().and_then(|facts| crate::fact::flag_of(facts, "isVehicleSide")) == Some(true));
}

/// From a behaviour's side, every path to `to` must cross each of `through`. With `signalAnswers`, a device of that kind
/// reached over a signal link answers too, as a BMS does that controls loads and chargers by on/off signals. With
/// `exceptVehicleBattery`, the vehicle's own battery is out of scope. With `countChargers`, what charges a battery counts as
/// well as what it feeds.
fn required_in_path(rule: &Rule, cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let list = |name: &str| -> Vec<&str> { rule.params.get(name).and_then(FactValue::as_list).map(|items| items.iter().filter_map(FactValue::as_text).collect()).unwrap_or_default() };
    let from = rule.params.get("from").and_then(FactValue::as_text).unwrap_or("");
    let side = rule.params.get("side").and_then(FactValue::as_text);
    let to = list("to");
    let through = list("through");
    let when_flag = rule.params.get("whenFlag").and_then(FactValue::as_text);
    let chemistry = rule.params.get("chemistry").and_then(FactValue::as_text);
    let signal_answers = matches!(rule.params.get("signalAnswers"), Some(FactValue::Flag(true)));
    let except_vehicle = matches!(rule.params.get("exceptVehicleBattery"), Some(FactValue::Flag(true)));
    let counts_chargers = matches!(rule.params.get("countChargers"), Some(FactValue::Flag(true)));
    for (index, device) in model.devices.iter().enumerate() {
        if device.kind.id() != from {
            continue;
        }
        if chemistry.is_some() && device.text("chemistry") != chemistry {
            if device.text("chemistry").is_none() {
                output.missing_on_placement("a battery's chemistry isn't known", device.placement_id);
            }
            continue;
        }
        if when_flag.is_some_and(|flag| device.flag(flag) == Some(false)) {
            continue;
        }
        let is_flag_unknown = when_flag.is_some_and(|flag| device.flag(flag).is_none());
        if except_vehicle && device.kind == DeviceKind::Battery && is_vehicle_battery(model, device) {
            continue;
        }
        // A part with no such side has nothing to ask about, as a charger has no mains output
        if side.is_some_and(|side| !has_side(model, index, side)) {
            continue;
        }
        if let Some(threshold) = rule.params.get("aboveVolts").and_then(FactValue::as_number) {
            let Some(voc) = device.volts("openCircuitVoltage") else {
                output.missing_on_placement("a panel's open-circuit voltage isn't known", device.placement_id);
                continue;
            };
            let panels: Vec<&Device> = model.devices.iter().filter(|candidate| candidate.kind == DeviceKind::SolarPanel && candidate.ports.first().is_some_and(|&port| device.ports.first().is_some_and(|&own| model.network_of_net[model.nets[port]] == model.network_of_net[model.nets[own]]))).collect();
            if voc * f64::from(pv_layout(state, &panels).0) <= threshold {
                continue;
            }
        }
        let (Some(hot), cold) = terminals(model, index, side) else {
            output.missing_on_placement("this device's polarity isn't marked", device.placement_id);
            continue;
        };
        let is_ac = model.ports[hot].polarity.is_some_and(Polarity::is_ac);
        // A requirement on one battery holds wherever it sits in its string. One on the installation is asked at the string's top.
        let (tops, bottoms) = if device.kind == DeviceKind::Battery { string_ends(model, index) } else { (vec![index], vec![index]) };
        if when_flag.is_none() && device.kind == DeviceKind::Battery && !tops.contains(&index) {
            continue;
        }
        let hot_starts: Vec<usize> = if device.kind == DeviceKind::Battery { tops.iter().filter_map(|&top| terminals(model, top, None).0).map(|port| model.hard[port]).collect() } else { vec![model.hard[hot]] };
        let cold_starts: Vec<usize> = if device.kind == DeviceKind::Battery { bottoms.iter().filter_map(|&bottom| terminals(model, bottom, None).1).map(|port| model.hard[port]).collect() } else { cold.map(|port| model.hard[port]).into_iter().collect() };
        for required in &through {
            let Some(kind) = kind_named(required) else {
                continue;
            };
            let is_answer = |candidate: &Device| candidate.kind == kind || (kind == DeviceKind::Switch && candidate.kind == DeviceKind::Breaker && candidate.flag("servesAsSwitch") == Some(true));
            // A fuse and a breaker both open on overload, so either answers for the other
            // A breaker marked as the main switch answers for a switch
            let reach_all_from = |starts: &[usize], stops: &dyn Fn(&Device) -> bool| -> BTreeSet<usize> { starts.iter().flat_map(|&start| reach_until(state, start, stops)).collect() };
            let reached = if kind.is_protective() { reach_all_from(&hot_starts, &|candidate| candidate.kind.is_protective()) } else { reach_all_from(&hot_starts, &is_answer) };
            // A switch or a BMS opens the whole loop from either pole, so one in the return answers too
            let opens_loop = matches!(kind, DeviceKind::Switch | DeviceKind::Bms);
            let return_past_answer = opens_loop.then(|| reach_all_from(&cold_starts, &is_answer));
            let return_any = opens_loop.then(|| reach_all_from(&cold_starts, &|_| false));
            let reaches_target = |reached: &BTreeSet<usize>| {
                return model.devices.iter().enumerate().any(|(candidate_index, candidate)| {
                    if candidate_index == index || !to.contains(&candidate.kind.id()) {
                        return false;
                    }
                    // A battery feeds what draws from it. A charger only counts where the rule is about the battery's own charging.
                    if device.kind == DeviceKind::Battery && !counts_chargers && is_only_a_charger(model, candidate_index) {
                        return false;
                    }
                    let (target_hot, target_cold) = fed_terminals(model, candidate_index, is_ac);
                    let charging_hot = if device.kind == DeviceKind::Battery && counts_chargers { charging_terminal(model, candidate_index) } else { None };
                    if !target_hot.into_iter().chain(charging_hot).any(|port| reached.contains(&model.hard[port])) {
                        return false;
                    }
                    let is_open_on_return = target_cold.is_some_and(|port| {
                        let node = model.hard[port];
                        return return_any.as_ref().is_some_and(|any| any.contains(&node)) && return_past_answer.as_ref().is_some_and(|past| !past.contains(&node));
                    });
                    return !is_open_on_return;
                });
            };
            let has_target = reaches_target(&reached);
            // The maker's word decides whether this is asked at all, and nobody has it
            if has_target && is_flag_unknown {
                output.missing_on_placement(&format!("{} isn't known", cx.fact_asks(when_flag.unwrap_or_default())), device.placement_id);
                continue;
            }
            // A panel that doesn't say what's in it might hold what's asked for, and can't be taken to
            let holds_unknown = |candidate: &Device| candidate.flag("hasContentsUnstated") == Some(true);
            let is_answer_stated = |candidate: &Device| !holds_unknown(candidate) && is_answer(candidate);
            if model.devices.iter().any(holds_unknown) {
                let past_stated = if kind.is_protective() { reach_all_from(&hot_starts, &|candidate: &Device| candidate.kind.is_protective() && !holds_unknown(candidate)) } else { reach_all_from(&hot_starts, &is_answer_stated) };
                let short_of_panel = reach_all_from(&hot_starts, &|candidate: &Device| is_answer(candidate) || holds_unknown(candidate));
                if reaches_target(&past_stated) && !reaches_target(&short_of_panel) {
                    output.missing_on_placement("what a panel holds isn't stated", device.placement_id);
                    continue;
                }
            }
            if has_target && signal_answers {
                let peers = model.signal_peers.get(device.placement_id);
                let wired: Vec<&Device> = model.devices.iter().filter(|candidate| candidate.kind == kind && peers.is_some_and(|peers| peers.contains(candidate.placement_id))).collect();
                if !wired.is_empty() {
                    // A signal cable from it to a load or charger is that one under it. What has none, in a drawing where it's in the power line and this is past nothing, isn't under it.
                    let is_signalled = |candidate: &Device| wired.iter().any(|one| model.signal_peers.get(one.placement_id).is_some_and(|peers| peers.contains(candidate.placement_id)));
                    let is_in_power_line = wired.iter().any(|one| one.ports.iter().any(|&port| model.wired_ports[port] && model.ports[port].polarity.is_some()));
                    let is_on_signal_only = !model.devices.iter().enumerate().any(|(candidate_index, candidate)| candidate_index != index && to.contains(&candidate.kind.id()) && !is_signalled(candidate) && (counts_chargers || !is_only_a_charger(model, candidate_index)) && fed_terminals(model, candidate_index, is_ac).0.into_iter().chain(charging_terminal(model, candidate_index).filter(|_| counts_chargers)).any(|port| reached.contains(&model.hard[port])));
                    if is_on_signal_only {
                        continue;
                    }
                    if !is_in_power_line {
                        output.missing_on_placement("a BMS is wired to this battery, and whether it controls the loads and chargers can't be seen in the drawing", device.placement_id);
                        continue;
                    }
                }
            }
            // A breaker whose data doesn't say whether it can be switched by hand might answer for a switch
            if has_target && kind == DeviceKind::Switch && !reaches_target(&reach_all_from(&hot_starts, &|candidate: &Device| is_answer(candidate) || (candidate.kind == DeviceKind::Breaker && candidate.flag("servesAsSwitch").is_none()))) {
                output.missing_on_placement("whether a breaker on the way can serve as the switch isn't known", device.placement_id);
                continue;
            }
            if has_target {
                let working = Working {
                    inputs: vec![WorkingValue::text("from", device.name()), WorkingValue::text(NEEDED_ON_THE_WAY, plain_kind(required))],
                    method: "Following the connections from this device reaches what it feeds without passing the needed device.".to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("required", plain_kind(required))]);
                output.push(Finding::of_rule(rule, &format!("{}:{required}", device.placement_id), rule.severity, summary, working).on_placement(device.placement_id));
            }
        }
    }
}

fn kind_named(name: &str) -> Option<DeviceKind> {
    return [DeviceKind::Fuse, DeviceKind::Breaker, DeviceKind::Rcd, DeviceKind::Switch, DeviceKind::Bms, DeviceKind::Shunt].into_iter().find(|kind| kind.id() == name);
}

/// A port marked `earth` on these behaviours has to be connected to something
fn required_earth(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let behaviours: Vec<&str> = rule.params.get("behaviours").and_then(FactValue::as_list).map(|items| items.iter().filter_map(FactValue::as_text).collect()).unwrap_or_default();
    for device in model.devices.iter().filter(|device| behaviours.contains(&device.kind.id())) {
        // Only mains parts and inverters have an earth to connect
        let has_mains_port = device.ports.iter().any(|&port| model.ports[port].polarity.is_some_and(Polarity::is_ac));
        if !has_mains_port {
            continue;
        }
        // With no mains connected to it yet, there's no fault for an earth to carry
        if !device.ports.iter().any(|&port| model.ports[port].polarity.is_some_and(Polarity::is_ac) && model.wired_ports[port]) {
            continue;
        }
        let earth: Vec<usize> = device.ports.iter().copied().filter(|&port| model.ports[port].polarity == Some(Polarity::Earth)).collect();
        if earth.is_empty() {
            output.missing_on_placement("this part has no earth port marked", device.placement_id);
            continue;
        }
        // A second earth stud on the part itself doesn't connect it to anything, and nor does a cable that ends at a spare busbar:
        // what's on the way only counts as far as the chassis, or another part's own earth
        let is_connected = earth.iter().any(|&port| {
            let net = model.nets[port];
            return (0..model.ports.len()).any(|other| {
                let reaches = model.device_at(other).is_some_and(|device_there| device_there.kind == DeviceKind::Chassis || (!device_there.kind.is_pass_through() && model.ports[other].polarity == Some(Polarity::Earth)));
                return !device.ports.contains(&other) && model.nets[other] == net && reaches;
            });
        });
        if !is_connected {
            let working = Working {
                inputs: vec![WorkingValue::text("device", device.name())],
                method: "This device's earth port has no connection.".to_string(),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string())]);
            output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
        }
    }
}

/// A named flag on a device has to hold. Unknown answers "not verified".
fn device_flag(rule: &Rule, cx: &AnalysisContext, state: &State, output: &mut Output) {
    let behaviour = rule.params.get("behaviour").and_then(FactValue::as_text).unwrap_or("");
    let fact = rule.params.get("fact").and_then(FactValue::as_text).unwrap_or("");
    let chemistry = rule.params.get("chemistry").and_then(FactValue::as_text);
    for device in state.model.devices.iter().filter(|device| device.kind.id() == behaviour) {
        if chemistry.is_some() && device.text("chemistry") != chemistry {
            if device.text("chemistry").is_none() {
                output.missing_on_placement("a battery's chemistry isn't known", device.placement_id);
            }
            continue;
        }
        match device.flag(fact) {
            Some(true) => {}
            Some(false) => {
                let working = Working {
                    inputs: vec![WorkingValue::text(fact, "no")],
                    method: "The part's data states this feature is absent.".to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string())]);
                output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
            }
            None => output.missing_on_placement(&format!("{} isn't known", cx.fact_asks(fact)), device.placement_id),
        }
    }
}

/// A battery of this chemistry on an alternator with no current-limiting device
fn alternator_direct(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let chemistry = rule.params.get("chemistry").and_then(FactValue::as_text).unwrap_or("lfp");
    for bank in &model.banks {
        let network = model.network_of_net[bank.pos_net];
        if !bank.batteries.iter().any(|&battery| model.devices[battery].text("chemistry") == Some(chemistry)) {
            // One that doesn't say might be it, where an alternator feeds it
            if let Some(&battery) = bank.batteries.iter().find(|&&battery| model.devices[battery].text("chemistry").is_none()) {
                if model.devices.iter().any(|device| device.kind == DeviceKind::Alternator && device.ports.iter().any(|&port| model.network_of_net[model.nets[port]] == network)) {
                    output.missing_on_placement("a battery's chemistry isn't known", model.devices[battery].placement_id);
                }
            }
            continue;
        }
        for (index, device) in model.devices.iter().enumerate().filter(|(_, device)| device.kind == DeviceKind::Alternator && device.ports.iter().any(|&port| model.network_of_net[model.nets[port]] == network)) {
            // A BMS whose maker says it limits the alternator's current answers for a charger, when no way gets round it. One
            // that doesn't say either way can't be taken to do nothing.
            if let Some(hot) = terminals(model, index, None).0 {
                let reaches_bank = |reached: &BTreeSet<usize>| bank.batteries.iter().any(|&battery| terminals(model, battery, None).0.is_some_and(|port| reached.contains(&model.hard[port])));
                if !reaches_bank(&reach_until(state, model.hard[hot], |candidate| candidate.kind == DeviceKind::Bms && candidate.flag("limitsAlternatorCurrent") == Some(true))) {
                    continue;
                }
                if !reaches_bank(&reach_until(state, model.hard[hot], |candidate| candidate.kind == DeviceKind::Bms && candidate.flag("limitsAlternatorCurrent") != Some(false))) {
                    output.missing_on_placement("whether a BMS limits the alternator's current isn't known", device.placement_id);
                    continue;
                }
            }
            let working = Working {
                inputs: vec![WorkingValue::text("alternator", device.name()), WorkingValue::text("bank", bank.describe())],
                method: "The alternator and the bank share a network, so no charger or current-limiting BMS limits the current between them.".to_string(),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string())]);
            output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
        }
    }
}

/// Cables side by side between the same two points share current only if they match
fn parallel_conductors(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let tolerance = rule.params.get("lengthTolerancePercent").and_then(FactValue::as_number).unwrap_or(5.0) / 100.0;
    let mut groups: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
    for (index, wire) in model.wires.iter().enumerate() {
        let (a, b) = (model.hard[wire.a], model.hard[wire.b]);
        let is_earth = [wire.a, wire.b].iter().any(|&port| model.ports[port].polarity == Some(Polarity::Earth));
        if a != b && !is_earth {
            groups.entry((a.min(b), a.max(b))).or_default().push(index);
        }
    }
    for wires in groups.values().filter(|wires| wires.len() > 1) {
        let lengths: Vec<f64> = wires.iter().filter_map(|&wire| model.wires[wire].length).collect();
        let areas: Vec<f64> = wires.iter().filter_map(|&wire| model.wires[wire].area).collect();
        let runs: BTreeSet<&RunId> = wires.iter().map(|&wire| model.wires[wire].run_id).collect();
        let longest = lengths.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let shortest = lengths.iter().copied().fold(f64::INFINITY, f64::min);
        let largest = areas.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let smallest = areas.iter().copied().fold(f64::INFINITY, f64::min);
        // Two that are known to differ have answered this, whatever isn't known of the others
        let is_settled = (lengths.len() >= 2 && longest - shortest > tolerance * longest) || (areas.len() >= 2 && largest - smallest > 1e-9);
        if !is_settled {
            if lengths.len() < wires.len() || areas.len() < wires.len() {
                for run in runs {
                    output.missing_on_run("a parallel cable's length or size isn't known", run);
                }
            }
            continue;
        }
        let (shortest, longest) = if lengths.is_empty() { (f64::NAN, f64::NAN) } else { (shortest, longest) };
        let (smallest, largest) = if areas.is_empty() { (f64::NAN, f64::NAN) } else { (smallest, largest) };
        let working = Working {
            inputs: vec![WorkingValue::number("shortest", shortest, "m"), WorkingValue::number("longest", longest, "m"), WorkingValue::number("smallest", smallest, "mm2"), WorkingValue::number("largest", largest, "mm2")],
            method: "Current divides by resistance, so cables in parallel need the same length, size and material to share it.".to_string(),
            deciding: Some(WorkingValue::number("longest", longest, "m")),
            ..Working::default()
        };
        let key = runs.iter().map(|run| run.as_str()).collect::<Vec<_>>().join("+");
        let said = |value: f64| if value.is_nan() { "?".to_string() } else { number(value) };
        let summary = render(&rule.wording.explanation, &[("shortest", said(shortest)), ("longest", said(longest)), ("smallest", said(smallest)), ("largest", said(largest))]);
        let mut finding = Finding::of_rule(rule, &key, rule.severity, summary, working);
        for run in runs {
            finding = finding.on_run(run);
        }
        output.push(finding);
    }
}

/// One physical run carrying both mains and extra-low voltage conductors
fn mixed_voltage_run(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for circuit in &state.circuits {
        let has = |test: fn(Polarity) -> bool| circuit.wires.iter().any(|&wire| [model.wires[wire].a, model.wires[wire].b].iter().any(|&port| model.ports[port].polarity.is_some_and(test)));
        if has(Polarity::is_ac) && has(|polarity| matches!(polarity, Polarity::Positive | Polarity::Negative)) {
            let working = Working {
                inputs: vec![WorkingValue::text("connection", run_label(model, circuit))],
                method: "This one run has both AC and DC conductors.".to_string(),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(model, circuit))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
        }
    }
}

/// PV cable outside the vehicle has to meet a named cable standard
fn material_standard(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let wanted = rule.params.get("standard").and_then(FactValue::as_text).unwrap_or("");
    for circuit in state.circuits.iter().filter(|circuit| circuit.class == super::sizing::CircuitClass::Pv) {
        let wire = &state.model.wires[circuit.wires[0]];
        let is_exterior = wire.run.conditions.as_ref().and_then(|facts| crate::fact::flag_of(facts, "isExterior"));
        if is_exterior == Some(false) {
            continue;
        }
        let Some(material) = wire.material.and_then(|definition| definition.material.as_ref()) else {
            output.missing_on_run("a connection has no cable chosen yet", &circuit.run_id);
            continue;
        };
        // A cable that names its type says what it is, and one of `cableTypes` is what the standard asks for
        let stated = text_of(&material.facts, "standard");
        let cable_types: Vec<&str> = rule.params.get("cableTypes").and_then(FactValue::as_list).map(|items| items.iter().filter_map(FactValue::as_text).collect()).unwrap_or_default();
        // Only where it's stated to run outside: otherwise a type that isn't the standard's may simply be indoors
        let by_type = text_of(&material.facts, "cableType").filter(|_| stated.is_none() && !cable_types.is_empty() && is_exterior == Some(true));
        if by_type.is_some_and(|cable_type| cable_types.contains(&cable_type)) {
            continue;
        }
        match stated.or(by_type) {
            Some(standard) if standard == wanted => {}
            Some(standard) => {
                let working = Working {
                    inputs: vec![WorkingValue::text("cable's standard", standard), WorkingValue::text("asked for", wanted)],
                    method: "The cable's stated standard is compared with the one the source names.".to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("standard", wanted.to_string())]);
                output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
            }
            None => output.missing_on_run("a cable's standard isn't known", &circuit.run_id),
        }
    }
}

/// What a note on the board states as a figure
#[derive(Debug, Clone, Copy, PartialEq)]
enum NoteFigure {
    Volts(f64),
    AmpHours(f64),
    InSeries(u32),
    InParallel(u32),
    Area(f64),
    /// Amps with a word beside them that says it's a fuse or breaker
    FuseRating(f64),
    /// Watts with a word beside them that says it's the solar panels
    PanelPower(f64),
    /// Watts with a word beside them that says it's the inverter
    InverterPower(f64),
}

impl NoteFigure {
    fn say(self) -> String {
        return match self {
            Self::Volts(value) => format!("{} V", number(value)),
            Self::AmpHours(value) => format!("{} Ah", number(value)),
            Self::InSeries(count) => format!("{count} in series"),
            Self::InParallel(count) => format!("{count} in parallel"),
            Self::Area(value) => format!("{} mm²", number(value)),
            Self::FuseRating(value) => format!("a {} A fuse", number(value)),
            Self::PanelPower(value) => format!("{} W of panels", number(value)),
            Self::InverterPower(value) => format!("a {} W inverter", number(value)),
        };
    }
}

/// Areas of the AWG sizes a van's cable comes in
const AWG_AREAS: [(&str, f64); 12] = [("4/0", 107.0), ("3/0", 85.0), ("2/0", 67.4), ("1/0", 53.5), ("1", 42.4), ("2", 33.6), ("4", 21.2), ("6", 13.3), ("8", 8.37), ("10", 5.26), ("12", 3.31), ("14", 2.08)];

/// Words that say what amps or watts in a note are about. It takes them from right beside the figure and reads nothing else.
const FUSE_WORDS: [&str; 10] = ["fuse", "breaker", "sicherung", "mcb", "mega", "midi", "anl", "mrbf", "automat", "ato"];
const PANEL_WORDS: [&str; 5] = ["solar", "panel", "modul", "pv", "wp"];
const INVERTER_WORDS: [&str; 3] = ["inverter", "wechselrichter", "multiplus"];
/// How far from a figure a word still counts as beside it
const BESIDE: usize = 16;

/// The figures a note states with their unit right after them, and only those. It reads no prose: a figure with a sign in front
/// of it, as in "< 24 V", or one of several, as in "12/24 V", is a limit or a choice and isn't read as a statement.
fn figures_in_note(text: &str) -> Vec<NoteFigure> {
    let characters: Vec<char> = text.chars().collect();
    let mut figures = Vec::new();
    let mut at = 0;
    while at < characters.len() {
        // Straight after another figure's unit, as the 2 in "1S2P", it's a figure of its own
        let is_after_series = at >= 2 && matches!(characters[at - 1], 'S' | 's') && characters[at - 2].is_ascii_digit();
        if !characters[at].is_ascii_digit() || (at > 0 && !is_after_series && (characters[at - 1].is_alphanumeric() || characters[at - 1] == '.' || characters[at - 1] == ',')) {
            at += 1;
            continue;
        }
        let start = at;
        while at < characters.len() && (characters[at].is_ascii_digit() || ((characters[at] == '.' || characters[at] == ',') && characters.get(at + 1).is_some_and(char::is_ascii_digit))) {
            at += 1;
        }
        let digits: String = characters[start..at].iter().map(|character| if *character == ',' { '.' } else { *character }).collect();
        let Ok(value) = digits.parse::<f64>() else {
            continue;
        };
        let before = characters[..start].iter().rev().find(|character| !character.is_whitespace()).copied();
        let is_a_limit_or_choice = matches!(before, Some('<' | '>' | '≤' | '≥' | '~' | '±' | '/' | '-' | '–'));
        let mut after = at;
        while after < characters.len() && characters[after] == ' ' {
            after += 1;
        }
        let rest: String = characters[after..].iter().take(12).collect();
        let rest_lower = rest.to_lowercase();
        let word_end = rest.find(|character: char| !character.is_alphanumeric() && character != '²').unwrap_or(rest.len());
        let word = &rest[..word_end];
        // A unit runs into the next figure in "1S2P"
        let word = if word.len() > 1 && matches!(word.as_bytes()[0], b'S' | b's') && word.as_bytes()[1].is_ascii_digit() { &word[..1] } else { word };
        let figure = if rest.starts_with('/') || rest.starts_with('-') || rest.starts_with('–') {
            None
        } else if matches!(word, "V" | "VDC" | "VAC" | "Vdc" | "Vac" | "v") {
            Some(NoteFigure::Volts(value))
        } else if matches!(word, "Ah" | "AH" | "ah") {
            Some(NoteFigure::AmpHours(value))
        } else if rest_lower.starts_with("in series") {
            Some(NoteFigure::InSeries(value as u32))
        } else if rest_lower.starts_with("in parallel") {
            Some(NoteFigure::InParallel(value as u32))
        } else if matches!(word, "S" | "s") {
            Some(NoteFigure::InSeries(value as u32))
        } else if matches!(word, "P" | "p") {
            Some(NoteFigure::InParallel(value as u32))
        } else if matches!(word, "mm2" | "mm²" | "qmm") {
            Some(NoteFigure::Area(value))
        } else if matches!(word, "AWG" | "awg") {
            AWG_AREAS.iter().find(|(size, _)| *size == digits).map(|(_, area)| NoteFigure::Area(*area))
        } else if matches!(word, "A" | "Amp" | "amp" | "Amps" | "amps") || matches!(word, "W" | "kW" | "Wp" | "kWp") {
            // Amps and watts mean too many things to compare alone, so only with a word right beside them that says which
            let beside: String = characters[start.saturating_sub(BESIDE)..(after + word.chars().count() + BESIDE).min(characters.len())].iter().collect::<String>().to_lowercase();
            let says = |words: &[&str]| words.iter().any(|one| beside.contains(one));
            let watts = if word.starts_with('k') { value * 1000.0 } else { value };
            if matches!(word, "A" | "Amp" | "amp" | "Amps" | "amps") {
                says(&FUSE_WORDS).then_some(NoteFigure::FuseRating(value))
            } else if word.ends_with('p') || says(&PANEL_WORDS) {
                Some(NoteFigure::PanelPower(watts))
            } else if says(&INVERTER_WORDS) {
                Some(NoteFigure::InverterPower(watts))
            } else {
                None
            }
        } else {
            None
        };
        if let Some(figure) = figure.filter(|_| !is_a_limit_or_choice) {
            figures.push(figure);
        }
        // "2S2P" goes on to the next figure straight after the unit
        if matches!(figure, Some(NoteFigure::InSeries(_))) && word.len() == 1 {
            at = after + 1;
        }
    }
    return figures;
}

/// What a note says against what's drawn. It only asks, and only where the drawing has something of that kind to compare, since
/// the drawing and the note may each be right about something else.
fn note_figures(rule: &Rule, cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    if cx.project.notes.is_empty() {
        return;
    }
    let mut voltages: Vec<f64> = model.banks.iter().filter_map(|bank| bank.nominal).collect();
    let mut amp_hours: Vec<f64> = Vec::new();
    let mut series: Vec<u32> = Vec::new();
    let mut parallel: Vec<u32> = Vec::new();
    for bank in &model.banks {
        series.push(bank.series);
        parallel.push(bank.strings);
        let each: Vec<f64> = bank.batteries.iter().filter_map(|&battery| known::<AmpHours>(model.devices[battery].facts, "capacity")).collect();
        amp_hours.extend(each.iter().copied());
        if each.len() == bank.batteries.len() && !each.is_empty() {
            amp_hours.push(each.iter().sum::<f64>() / f64::from(bank.series));
        }
    }
    for device in &model.devices {
        for name in ["nominalVoltage", "outputNominalVoltage", "outputVoltage", "inputNominalVoltage", "acVoltage", "openCircuitVoltage", "maxPowerVoltage", "maxPvVoltage", "chargeVoltage"] {
            voltages.extend(device.volts(name));
        }
    }
    let panels: Vec<&Device> = model.devices.iter().filter(|device| device.kind == DeviceKind::SolarPanel).collect();
    if !panels.is_empty() {
        let (panels_in_series, strings) = pv_layout(state, &panels);
        series.push(panels_in_series);
        parallel.push(strings);
        voltages.extend(panels.iter().filter_map(|panel| panel.volts("openCircuitVoltage")).map(|voc| voc * f64::from(panels_in_series)));
    }
    let areas: Vec<f64> = model.wires.iter().filter_map(|wire| wire.area).collect();
    let protective: Vec<&Device> = model.devices.iter().filter(|device| device.kind.is_protective()).collect();
    let ratings: Vec<f64> = protective.iter().filter_map(|device| known::<Amps>(device.facts, "rating")).collect();
    let is_every_rating_known = ratings.len() == protective.len();
    let panel_watts: Vec<f64> = panels.iter().filter_map(|panel| known::<Watts>(panel.facts, "ratedPower")).collect();
    let is_every_panel_known = panel_watts.len() == panels.len();
    let inverter_watts: Vec<f64> = model.devices.iter().filter(|device| device.kind == DeviceKind::InverterCharger).flat_map(|device| [known::<Watts>(device.facts, "continuousPower"), known::<Watts>(device.facts, "continuousApparentPower")]).flatten().collect();
    let within = |wanted: f64, have: f64| (have - wanted).abs() <= have * 0.05;
    let agrees = |figure: NoteFigure| -> Option<bool> {
        return match figure {
            // A fuse nobody has rated yet may be that one
            NoteFigure::FuseRating(value) => (!ratings.is_empty() && is_every_rating_known).then(|| ratings.iter().any(|rating| within(value, *rating))),
            // Each panel or all of them, and only with every panel's power known
            NoteFigure::PanelPower(value) => (!panel_watts.is_empty() && is_every_panel_known).then(|| panel_watts.iter().any(|watts| within(value, *watts)) || within(value, panel_watts.iter().sum())),
            NoteFigure::InverterPower(value) => (!inverter_watts.is_empty()).then(|| inverter_watts.iter().any(|watts| within(value, *watts))),
            // A battery's 12.8 V and 14.4 V are all a 12 V system
            NoteFigure::Volts(value) => (!voltages.is_empty()).then(|| voltages.iter().any(|voltage| (voltage - value).abs() <= voltage.max(value) * super::model::NOMINAL_TOLERANCE)),
            NoteFigure::AmpHours(value) => (!amp_hours.is_empty()).then(|| amp_hours.iter().any(|capacity| (capacity - value).abs() <= capacity * 0.05)),
            NoteFigure::InSeries(count) => (!series.is_empty()).then(|| series.contains(&count)),
            NoteFigure::InParallel(count) => (!parallel.is_empty()).then(|| parallel.contains(&count)),
            NoteFigure::Area(value) => (!areas.is_empty()).then(|| areas.iter().any(|area| (area - value).abs() <= area * 0.05)),
        };
    };
    for (id, note) in &cx.project.notes {
        let differing: Vec<String> = figures_in_note(&note.text).into_iter().filter(|figure| agrees(*figure) == Some(false)).map(NoteFigure::say).collect();
        if differing.is_empty() {
            continue;
        }
        let figures = differing.join(", ");
        let working = Working {
            inputs: vec![WorkingValue::text("note", note.text.as_str()), WorkingValue::text("figures nothing on the drawing has", figures.as_str())],
            method: "Figures with their unit in a note are compared with the same kind of figure on the drawing. Amps and watts count only with a word right beside them that says what they're about. The note's words aren't otherwise read, so this is a question and not a fault.".to_string(),
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("figures", figures), ("note", note.text.clone())]);
        output.push(Finding::of_rule(rule, id.as_str(), rule.severity, summary, working));
    }
}

macro_rules! check {
    ($name:ident, $id:literal, $required:expr, $optional:expr, $run:ident) => {
        static $name: Check = Check { id: $id, required: $required, optional: $optional, run: $run };
    };
}

check!(SHORT, "source-short", &[], &[], short_circuits);
check!(POLARITY, "reversed-polarity", &[], &["pvInput", "originExplanation", "unknownVoltageExplanation"], reversed_polarity);
check!(VOLTAGE, "device-voltage", &[], &[], device_voltage);
check!(BANK, "bank-voltage-mismatch", &[], &[], bank_mismatch);
check!(CHEMISTRY, "bank-chemistry", &[], &[], bank_chemistry);
check!(SERIES, "series-limit", &[], &["test"], series_limit);
check!(SERIES_MATCH, "series-match", &[], &[], series_match);
check!(MIDPOINT, "midpoint-tap", &[], &["onlyWhenForbidden"], midpoint_tap);
check!(STRING, "string-fuse", &[], &[], string_fuse);
check!(MAIN, "main-cable-area", &[], &[], main_cable_area);
check!(UNFUSED, "unfused-branch", &[], &["test"], unfused_branch);
check!(UNPROTECTED, "unprotected-cable", &["test"], &[], unprotected_cable);
check!(SUPPLY, "supply-limit", &[], &[], supply_limit);
check!(SHARED, "shared-inverter-fuse", &[], &[], shared_inverter_fuse);
check!(TAKE_OFF, "bank-take-off", &[], &["lengthTolerancePercent"], bank_take_off);
check!(INTERRUPT, "interrupt-rating", &[], &["chemistry", "otherChemistry"], interrupt_rating);
check!(FUSE_V, "fuse-voltage", &[], &[], fuse_voltage);
check!(SC_ONLY, "short-circuit-only", &[], &[], short_circuit_only);
check!(RANGE, "device-fuse-range", &[], &["test"], device_fuse_range);
check!(DISTANCE, "fuse-distance", &["openMillimetres", "sheathedMillimetres", "sheathedOnBatteryMillimetres"], &[], fuse_distance_check);
check!(CURRENT, "cable-current", &[], &[], cable_current);
check!(DROP, "voltage-drop", &["level"], &[], voltage_drop);
check!(COORD, "fuse-coordination", &["test"], &[], fuse_coordination);
check!(WITHSTAND, "short-circuit-withstand", &[], &[], short_circuit_withstand);
check!(FAR, "far-end-fault", &[], &[], far_end_fault);
check!(DEV_MIN, "device-cable-minimum", &[], &[], device_cable_minimum);
check!(TERMINAL, "terminal-limit", &[], &[], terminal_limit);
check!(CABLE_V, "cable-voltage", &[], &[], cable_voltage);
check!(CABLE_T, "cable-temperature", &[], &[], cable_temperature);
check!(INSULATION, "cable-insulation", &[], &["basisExplanation"], cable_insulation);
check!(LAYING, "cable-installation", &["test"], &[], cable_installation);
check!(MIN_V, "device-minimum-voltage", &[], &[], device_minimum_voltage);
check!(LIMIT, "device-limit", &["limit"], &["thresholdVolts", "marginVolts"], device_limit);
check!(PATH, "required-in-path", &["from", "to", "through"], &["side", "whenFlag", "chemistry", "aboveVolts", "signalAnswers", "exceptVehicleBattery", "countChargers"], required_in_path);
check!(EARTH, "required-earth", &["behaviours"], &[], required_earth);
check!(FLAG, "device-flag", &["behaviour", "fact"], &["chemistry"], device_flag);
check!(ALTERNATOR, "alternator-direct", &["chemistry"], &[], alternator_direct);
check!(MIXED, "mixed-voltage-run", &[], &[], mixed_voltage_run);
check!(PARALLEL_MATCH, "parallel-conductors", &[], &["lengthTolerancePercent"], parallel_conductors);
check!(STANDARD, "material-standard", &["standard"], &["cableTypes"], material_standard);
check!(MAIN_FUSE, "main-fuse", &[], &[], main_fuse);
check!(GROUND, "ground-cable", &[], &[], ground_cable);
check!(NEUTRAL_EARTH, "neutral-earth-link", &[], &[], neutral_earth_link);
check!(PV_GROUNDED, "pv-grounded", &[], &[], pv_grounded);
check!(SHUNT_BYPASS, "shunt-bypass", &[], &["branchExplanation"], shunt_bypass);
check!(ALTERNATOR_CAPACITY, "alternator-capacity", &[], &[], alternator_capacity);
check!(RCD_RESIDUAL, "rcd-residual", &["maxMilliamps"], &[], rcd_residual);
check!(NOTE_FIGURES, "note-figures", &[], &[], note_figures);

pub static CHECK_TYPES: &[&dyn CheckType] = &[
    &super::CableSizingRule,
    &SHORT,
    &POLARITY,
    &VOLTAGE,
    &BANK,
    &CHEMISTRY,
    &SERIES,
    &SERIES_MATCH,
    &MIDPOINT,
    &STRING,
    &MAIN,
    &UNFUSED,
    &UNPROTECTED,
    &SUPPLY,
    &SHARED,
    &TAKE_OFF,
    &INTERRUPT,
    &FUSE_V,
    &SC_ONLY,
    &RANGE,
    &DISTANCE,
    &CURRENT,
    &DROP,
    &COORD,
    &WITHSTAND,
    &FAR,
    &DEV_MIN,
    &TERMINAL,
    &CABLE_V,
    &CABLE_T,
    &INSULATION,
    &LAYING,
    &MIN_V,
    &LIMIT,
    &PATH,
    &EARTH,
    &FLAG,
    &ALTERNATOR,
    &MIXED,
    &PARALLEL_MATCH,
    &STANDARD,
    &MAIN_FUSE,
    &GROUND,
    &NEUTRAL_EARTH,
    &PV_GROUNDED,
    &SHUNT_BYPASS,
    &ALTERNATOR_CAPACITY,
    &RCD_RESIDUAL,
    &NOTE_FIGURES,
];
