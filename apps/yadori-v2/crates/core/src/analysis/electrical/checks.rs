//! The electrical check types. A rule in a pack picks one and gives its severity, source and wording. A rule whose input
//! is missing answers "not verified", gathered into one finding per rule so a large project stays readable.

use super::circuits::{battery_isc, best_case_conditions, conditions_of, fuse_distance, is_sheathed, Circuit};
use super::model::{terminals, Device, DeviceKind, Model, Polarity};
use super::sizing::{SizingData, SizingTest};
use super::solver::Element;
use super::{state_of, State};
use crate::analysis::modules::{check_params, CheckType, ModuleResults};
use crate::analysis::structure::render;
use crate::analysis::{AnalysisContext, CommandValue, Finding, Fix, FixCommand, Missing, Severity, Working, WorkingValue};
use crate::fact::{known, text_of, FactValue};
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
        let mut output = Output { rule, findings, missing: BTreeMap::new() };
        (self.run)(rule, cx, state, &mut output);
        output.finish();
    }
}

struct Output<'a> {
    rule: &'a Rule,
    findings: &'a mut Vec<Finding>,
    /// Why it couldn't run, to the runs and placements it concerns
    missing: BTreeMap<String, (BTreeSet<RunId>, BTreeSet<PlacementId>)>,
}

impl Output<'_> {
    fn push(&mut self, mut finding: Finding) {
        // Only what it assumed stands between this and an answer, so stating that is what answers it
        if finding.severity == Severity::NotVerified && finding.working.assumptions.iter().any(|assumption| ["Installation unknown", "Temperature unknown", "Bundling unknown"].iter().any(|start| assumption.starts_with(start))) {
            finding.missing.push(Missing {
                reason: "the conditions it runs in aren't stated".to_string(),
                ask: Some("condition:installation".to_string()),
                run_ids: finding.run_ids.clone(),
                placement_ids: finding.placement_ids.clone(),
            });
        }
        self.findings.push(finding);
    }

    fn missing_on_run(&mut self, reason: &str, run_id: &RunId) {
        self.missing.entry(reason.to_string()).or_default().0.insert(run_id.clone());
    }

    fn missing_on_placement(&mut self, reason: &str, placement_id: &PlacementId) {
        self.missing.entry(reason.to_string()).or_default().1.insert(placement_id.clone());
    }

    fn finish(self) {
        let Output { rule, findings, missing } = self;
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
            inputs: reasons.iter().map(|reason| WorkingValue::unknown(reason)).collect(),
            method: "One or more inputs of this check aren't known, so it could not run.".to_string(),
            ..Working::default()
        };
        let count = runs.len() + placements.len();
        let summary = render(&rule.wording.not_verified, &[("count", count.to_string()), ("reason", reasons.join("; "))]);
        let mut finding = Finding::of_rule(rule, "not-verified", Severity::NotVerified, summary, working);
        finding.run_ids = runs.into_iter().collect();
        finding.placement_ids = placements.into_iter().collect();
        finding.missing = missing
            .into_iter()
            .map(|(reason, (run_ids, placement_ids))| Missing { ask: ask_of(&reason).map(str::to_string), reason, run_ids: run_ids.into_iter().collect(), placement_ids: placement_ids.into_iter().collect() })
            .collect();
        findings.push(finding);
    }
}

/// What a person can state to answer a reason a check couldn't run. Other reasons are facts about a part.
fn ask_of(reason: &str) -> Option<&'static str> {
    return match reason {
        "how the cable is laid isn't known" => Some("condition:installation"),
        "the ambient temperature or the cable's limit isn't known" => Some("condition:ambient"),
        "the distance from the battery to the fuse isn't entered" => Some("condition:fuseDistance"),
        "a length isn't confirmed" => Some("length"),
        "a connection has no cable chosen yet" => Some("material"),
        _ => None,
    };
}

fn number(value: f64) -> String {
    let text = format!("{value:.3}");
    return text.trim_end_matches('0').trim_end_matches('.').to_string();
}

fn one_decimal(value: f64) -> String {
    let text = format!("{value:.1}");
    return text.trim_end_matches('0').trim_end_matches('.').to_string();
}

/// A short name for a connection: the parts at its two ends
fn run_label(model: &Model, circuit: &Circuit) -> String {
    let wire = &model.wires[circuit.wires[0]];
    let name = |port: usize| model.device_at(port).map_or_else(|| model.ports[port].name.to_string(), |device| device.name().to_string());
    return format!("{} to {}", name(wire.a), name(wire.b));
}

fn data_of<'s>(state: &'s State) -> Option<&'s SizingData> {
    return state.data.as_ref().ok();
}

/// What a circuit's cable can carry under its conditions, worst case first
struct Capacity {
    iz: f64,
    best: f64,
    assumptions: Vec<String>,
}

fn capacity(circuit: &Circuit, data: &SizingData, area: f64) -> Option<Capacity> {
    let (conditions, assumptions) = conditions_of(circuit, data);
    let iz = conditions.iz(area, circuit.parallel)?;
    let best = best_case_conditions(circuit, data).iz(area, circuit.parallel)?;
    return Some(Capacity { iz, best, assumptions });
}

fn capacity_formula(circuit: &Circuit, data: &SizingData, area: f64, iz: f64) -> String {
    let (conditions, _) = conditions_of(circuit, data);
    let base = data.base_current(area, conditions.installation).unwrap_or(f64::NAN);
    let f_t = conditions.f_t().unwrap_or(f64::NAN);
    let f_g = conditions.f_g();
    if circuit.parallel > 1 {
        let f_p = data.group_factor(circuit.parallel, conditions.installation);
        return format!("Iz = {} × {} A × {:.3} × {:.2} × {:.2} = {} A", circuit.parallel, number(base), f_t, f_g, f_p, one_decimal(iz));
    }
    return format!("Iz = {} A × {:.3} × {:.2} = {} A", number(base), f_t, f_g, one_decimal(iz));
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

/// The overload point a family publishes, or the assumed one
fn k2_of(data: &SizingData, device: &Device) -> (f64, bool) {
    if let Some(k2) = crate::fact::number_of(device.facts, "k2") {
        return (k2, false);
    }
    if let Some(k2) = device.text("family").and_then(|id| data.family(id)).and_then(|family| family.k2) {
        return (k2, false);
    }
    if device.kind == DeviceKind::Breaker && device.text("standard") == Some("EN 60898") {
        return (1.45, false);
    }
    return (data.setting("assumedK2"), true);
}

/// Replaces a thin cable with the suggested size, when a part with that size exists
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
        return material.kind == kind && same_size && same_type;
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
                let definition = crate::part::pin_definition(part, pack);
                let add = FixCommand {
                    name: "part.add".to_string(),
                    input: BTreeMap::from([
                        ("id".to_string(), Some(CommandValue::Text(part.id.as_str().to_string()))),
                        ("definition".to_string(), to_command_value(&serde_json::to_value(&definition).ok()?)),
                        ("origin".to_string(), to_command_value(&serde_json::json!({ "packId": pack.manifest.id.as_str(), "version": pack.manifest.version }))),
                    ]),
                };
                return Some(Fix { label: format!("Use {}", part.name), commands: vec![add, set_material(part.id.as_str())] });
            }
        }
    }
    return None;
}

pub fn to_command_value(value: &serde_json::Value) -> Option<CommandValue> {
    return match value {
        serde_json::Value::Null => None,
        serde_json::Value::Bool(flag) => Some(CommandValue::Flag(*flag)),
        serde_json::Value::Number(number) => number.as_f64().map(CommandValue::Number),
        serde_json::Value::String(text) => Some(CommandValue::Text(text.clone())),
        serde_json::Value::Array(items) => Some(CommandValue::List(items.iter().map(to_command_value).collect())),
        serde_json::Value::Object(fields) => Some(CommandValue::Record(fields.iter().map(|(key, field)| (key.clone(), to_command_value(field))).collect())),
    };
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
        output.push(Finding::of_rule(rule, &key, rule.severity, summary, working).on_placements(devices.iter().map(|device| device.placement_id)));
    }
}

/// Reversed polarity at a device that has its polarity marked. `pvInput` looks at a controller's solar input alone, where
/// a maker's reverse protection means the part survives and doesn't charge.
fn reversed_polarity(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let is_pv_input = matches!(rule.params.get("pvInput"), Some(FactValue::Flag(true)));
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
                continue;
            };
            if across < -0.01 {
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
}

/// A device's voltage range, or nominal voltage, against what its network supplies
fn device_voltage(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    for (index, device) in model.devices.iter().enumerate() {
        let (side, nominal_name) = match device.kind {
            DeviceKind::Load => (None, "nominalVoltage"),
            DeviceKind::Converter => (Some("input"), "inputNominalVoltage"),
            DeviceKind::InverterCharger => (Some("dc"), "nominalVoltage"),
            DeviceKind::Mppt => (Some("output"), "nominalVoltage"),
            _ => continue,
        };
        let (Some(hot), Some(cold)) = terminals(model, index, side) else {
            continue;
        };
        let Some(supply) = model.voltage_across(hot, cold).map(f64::abs) else {
            continue;
        };
        if supply == 0.0 {
            continue;
        }
        let min = device.volts("inputVoltageMin").or_else(|| device.volts("minVoltage"));
        let max = device.volts("inputVoltageMax").or_else(|| device.volts("maxVoltage"));
        let nominal = device.volts(nominal_name);
        let verdict = match (min, max, nominal) {
            (Some(min), Some(max), _) => Some((supply < min * 0.75 || supply > max, format!("{} to {} V", number(min), number(max)))),
            (_, _, Some(nominal)) => Some(((supply - nominal).abs() > nominal * 0.25, format!("{} V nominal", number(nominal)))),
            _ => None,
        };
        let Some((is_wrong, range)) = verdict else {
            output.missing_on_placement("a device's voltage isn't known", device.placement_id);
            continue;
        };
        if is_wrong {
            let working = Working {
                inputs: vec![WorkingValue::text("device", device.name()), WorkingValue::number("network voltage", supply, "V"), WorkingValue::text("device's voltage", range.clone())],
                method: "The network's nominal voltage is compared with what the device takes.".to_string(),
                deciding: Some(WorkingValue::number("network voltage", supply, "V")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("supply", one_decimal(supply)), ("range", range)]);
            output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
        }
    }
}

/// Batteries of different voltages in parallel, or two sources that give one net two voltages
fn bank_mismatch(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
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
            continue;
        };
        let needed = string_area * f64::from(bank.strings);
        let ib_bank = bank_current(state, bank);
        for circuit in state.circuits.iter().filter(in_bank) {
            let is_main = circuit.parallel_strings.is_none() && circuit.is_system_cable() && circuit.ib.zip(ib_bank).is_some_and(|(ib, bank_amps)| ib >= bank_amps * 0.95);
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

fn bank_current(state: &State, bank: &super::model::Bank) -> Option<f64> {
    let model = &state.model;
    let design = state.design.as_ref()?;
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
            let current = design.discharge[position];
            return if branch.a == node { current } else { -current };
        }).sum();
        total += flow.abs();
    }
    return Some(total);
}

/// A device fed from a battery with no fuse or breaker on either pole. `test: negative-only` asks instead for a device whose
/// only fuse is in its negative, which leaves the positive open to a fault against the chassis.
fn unfused_branch(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let stops = [DeviceKind::Fuse, DeviceKind::Breaker];
    let is_negative_only = rule.params.get("test").and_then(FactValue::as_text) == Some("negative-only");
    for bank in &model.banks {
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
                DeviceKind::Converter => Some("input"),
                DeviceKind::InverterCharger => Some("dc"),
                _ => continue,
            };
            let (Some(hot), Some(cold)) = terminals(model, index, side) else {
                continue;
            };
            let is_bare_on_return = from_negative.contains(&model.hard[cold]);
            let is_wired_back = model.nets[cold] == bank.neg_net;
            let is_finding = from_positive.contains(&model.hard[hot]) && if is_negative_only { !is_bare_on_return && is_wired_back } else { is_bare_on_return };
            if is_finding {
                let method = if is_negative_only { "Following the connections from the battery's positive reaches this device with no fuse or breaker, and the only one on its way is in the negative." } else { "Following the connections from the battery's two terminals reaches this device on both poles with no fuse or breaker on the way." };
                let working = Working {
                    inputs: vec![WorkingValue::text("device", device.name()), WorkingValue::text("bank", bank.describe())],
                    method: method.to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string())]);
                output.push(Finding::of_rule(rule, device.placement_id.as_str(), rule.severity, summary, working).on_placement(device.placement_id));
            }
        }
    }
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
            if !device.kind.is_protective() || device.ports.first().is_none_or(|&port| model.network_of_net[model.nets[port]] != network) {
                continue;
            }
            let Some(rating) = interrupt_of(device, data, voltage) else {
                output.missing_on_placement("a fuse's interrupt rating at this voltage isn't known", device.placement_id);
                continue;
            };
            let Some(isc) = isc else {
                output.missing_on_placement("the battery's short-circuit current isn't published", device.placement_id);
                continue;
            };
            if rating < isc && !backed_up(state, bank, index, data, voltage, isc) {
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

fn bank_max_voltage(model: &Model, bank: &super::model::Bank) -> Option<f64> {
    let mut highest: Option<f64> = None;
    for &battery in &bank.batteries {
        if let Some(charge) = model.devices[battery].volts("chargeVoltage") {
            highest = Some(highest.map_or(charge, |value: f64| value.max(charge)));
        }
    }
    return highest.map(|value| value * f64::from(bank.series));
}

fn interrupt_of(device: &Device, data: &SizingData, voltage: Option<f64>) -> Option<f64> {
    if let Some(amps) = known::<Amps>(device.facts, "interruptRating") {
        return Some(amps);
    }
    let family = data.family(device.text("family")?)?;
    return family.interrupt_at(voltage?);
}

/// True when another device in series with this one carries the rating: the source asks for at least one in the line
fn backed_up(state: &State, bank: &super::model::Bank, fuse: usize, data: &SizingData, voltage: Option<f64>, isc: f64) -> bool {
    let model = &state.model;
    for (index, device) in model.devices.iter().enumerate() {
        if index == fuse || !device.kind.is_protective() {
            continue;
        }
        let Some(rating) = interrupt_of(device, data, voltage) else {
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
        let rated = device.volts("maxVoltage").or_else(|| device.text("family").and_then(|id| data.family(id)).and_then(|family| family.max_voltage));
        let Some(rated) = rated else {
            output.missing_on_placement("a fuse's voltage rating isn't known", device.placement_id);
            continue;
        };
        let Some(port) = device.ports.first() else {
            continue;
        };
        let network = model.network_of_net[model.nets[*port]];
        let bank = model.banks.iter().find(|bank| model.network_of_net[bank.pos_net] == network);
        let highest = bank.and_then(|bank| bank_max_voltage(model, bank)).or_else(|| model.system_voltage(model.nets[*port]));
        let Some(highest) = highest else {
            output.missing_on_placement("the highest voltage on this fuse's network isn't known", device.placement_id);
            continue;
        };
        if rated < highest {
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
    for circuit in &state.circuits {
        if circuit.protection.len() != 1 {
            continue;
        }
        let index = circuit.protection[0];
        let device = &state.model.devices[index];
        let Some(rating) = known::<Amps>(device.facts, "rating") else {
            continue;
        };
        let is_only = device.text("family").and_then(|id| data.family(id)).is_some_and(|family| family.is_short_circuit_only(rating)) || device.flag("isShortCircuitOnly") == Some(true);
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
            continue;
        }
        let Some((rating, _)) = protection_rating(state, circuit) else {
            if circuit.protection.is_empty() {
                continue;
            }
            output.missing_on_run("a fuse's rating isn't known", &circuit.run_id);
            continue;
        };
        if nearest.get(&device_index).is_some_and(|smallest| rating > *smallest) {
            continue;
        }
        let max = limits.fuse_max.or(limits.fuse_value);
        let is_low = limits.fuse_min.is_some_and(|min| rating < min);
        let is_high = max.is_some_and(|max| rating > max);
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

/// How far the fuse sits from the source. The limits are in the rule, since no German source could be read for them.
fn fuse_distance_check(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let open_limit = rule.params.get("openMillimetres").and_then(FactValue::as_number).unwrap_or(f64::NAN);
    let sheathed_limit = rule.params.get("sheathedMillimetres").and_then(FactValue::as_number).unwrap_or(f64::NAN);
    let battery_limit = rule.params.get("sheathedOnBatteryMillimetres").and_then(FactValue::as_number).unwrap_or(f64::NAN);
    for circuit in state.circuits.iter().filter(|circuit| circuit.input.is_first_on_bank && !circuit.protection.is_empty()) {
        let Some(distance) = fuse_distance(&state.model, circuit) else {
            output.missing_on_run("the distance from the battery to the fuse isn't entered", &circuit.run_id);
            continue;
        };
        let limit = match is_sheathed(&state.model, circuit) {
            Some(true) => sheathed_limit.max(battery_limit),
            Some(false) => open_limit,
            None => open_limit,
        };
        if distance > limit {
            let working = Working {
                inputs: vec![WorkingValue::number("distance", distance, Millimetres::UNIT), WorkingValue::number("limit", limit, Millimetres::UNIT)],
                method: "The cable between the battery and the first fuse has no protection, so it's kept short.".to_string(),
                deciding: Some(WorkingValue::number("distance", distance, Millimetres::UNIT)),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("distance", number(distance)), ("limit", number(limit))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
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
        let Some(ib) = circuit.ib else {
            output.missing_on_run("a device's current isn't known", &circuit.run_id);
            continue;
        };
        let Some(capacity) = capacity(circuit, data, area) else {
            output.missing_on_run("the table has no value for this size and installation", &circuit.run_id);
            continue;
        };
        if ib <= capacity.iz {
            continue;
        }
        let severity = if ib > capacity.best && !circuit.is_stated_vehicle_side { rule.severity } else { Severity::NotVerified };
        let formula = capacity_formula(circuit, data, area, capacity.iz);
        let suggested = circuit.sizing.suggested.map(|size| size.0);
        let working = Working {
            inputs: cable_inputs(circuit, area),
            method: "The cable's capacity under its conditions must reach the design current. The table is Yadori's lowest public value per size.".to_string(),
            numbers: vec![WorkingValue::number("capacity here", capacity.iz, "A"), WorkingValue::number("design current", ib, "A")],
            deciding: Some(WorkingValue::number("design current", ib, "A")),
            formula_id: Some("current-capacity".to_string()),
            formula: Some(formula),
            deciding_test: Some(SizingTest::Current.id().to_string()),
            assumptions: capacity.assumptions,
        };
        let summary = if severity == Severity::NotVerified {
            let why = if circuit.is_stated_vehicle_side { "by the general table, and vehicle-side wiring needs that vehicle's body builder guide" } else { "at the assumed conditions" };
            render(&rule.wording.not_verified, &[("count", "1".to_string()), ("reason", format!("{} carries {} A but this cable carries {} A {why}", run_label(&state.model, circuit), one_decimal(ib), one_decimal(capacity.iz)))])
        } else {
            render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("current", one_decimal(ib)), ("capacity", one_decimal(capacity.iz)), ("area", number(area))])
        };
        let fix = suggested.and_then(|size| material_fix(cx, circuit, &state.model, size));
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
        if circuit.input.length.is_none() {
            output.missing_on_run("a length isn't confirmed", &circuit.run_id);
            continue;
        }
        if returns_through_chassis(state, circuit) {
            output.missing_on_run("the return goes through the chassis, whose resistance can't be known", &circuit.run_id);
            continue;
        }
        let Some(ivd) = circuit.ivd else {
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
            continue;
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
        let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("drop", number(drop)), ("limit", number(limit)), ("percent", format!("{:.1}", drop / nominal * 100.0))]);
        output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
    }
}

/// A cable that lands on the chassis while carrying current, or a device whose return has no way back but over the chassis
fn returns_through_chassis(state: &State, circuit: &Circuit) -> bool {
    let model = &state.model;
    let Some(design) = state.design.as_ref() else {
        return false;
    };
    let is_chassis = |port: usize| model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Chassis);
    let carries = circuit.ib.is_some_and(|ib| ib > 0.0);
    if carries && circuit.wires.iter().any(|&wire| is_chassis(model.wires[wire].a) || is_chassis(model.wires[wire].b)) {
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
            output.missing_on_run("a fuse's rating isn't known", &circuit.run_id);
            continue;
        };
        let names: Vec<&str> = circuit.protection.iter().map(|&device| state.model.devices[device].name()).collect();
        let placement = state.model.devices[circuit.protection[0]].placement_id;
        match test {
            "margin" => {
                if circuit.is_current_from_protection {
                    continue;
                }
                let Some(ib) = circuit.ib else {
                    output.missing_on_run("a device's current isn't known", &circuit.run_id);
                    continue;
                };
                let family = state.model.devices[circuit.protection[0]].text("family").and_then(|id| data.family(id));
                let Some(margin) = family.map(|family| family.margin).or(Some(1.25)) else {
                    continue;
                };
                if rating >= margin * ib - 1e-9 {
                    continue;
                }
                let working = Working {
                    inputs: vec![WorkingValue::number("fuse", rating, "A"), WorkingValue::number("design current", ib, "A")],
                    method: "Fuses aren't meant to run at their full rating for hours, so a margin is left above the design current.".to_string(),
                    formula: Some(format!("{margin:.2} × {} A = {} A, and the fuse is {} A", one_decimal(ib), one_decimal(margin * ib), number(rating))),
                    deciding: Some(WorkingValue::number("fuse", rating, "A")),
                    formula_id: Some("fuse-margin".to_string()),
                    deciding_test: Some("margin".to_string()),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", names.join(", ")), ("rating", number(rating)), ("current", one_decimal(ib)), ("needed", one_decimal(margin * ib))]);
                output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placement(placement));
            }
            _ => {
                let Some(area) = chosen_area(circuit, output) else {
                    continue;
                };
                let Some(capacity) = capacity(circuit, data, area) else {
                    output.missing_on_run("the table has no value for this size and installation", &circuit.run_id);
                    continue;
                };
                let (k2, k2_assumed) = k2_of(data, &state.model.devices[circuit.protection[0]]);
                let (fails, fails_best, formula, needed) = if test == "overload" {
                    let needed = k2 * rating / 1.45;
                    // An overload point nobody published can't decide a failure on its own, so the kindest one that physics allows is compared too
                    let needed_best = if k2_assumed { rating } else { needed };
                    (needed > capacity.iz + 1e-9, needed_best > capacity.best + 1e-9, format!("{k2:.2} × {} A = {} A, against 1.45 × {} A = {} A", number(rating), one_decimal(k2 * rating), one_decimal(capacity.iz), one_decimal(1.45 * capacity.iz)), needed)
                } else {
                    (rating > capacity.iz + 1e-9, rating > capacity.best + 1e-9, format!("{} A > {} A", number(rating), one_decimal(capacity.iz)), rating)
                };
                if !fails {
                    continue;
                }
                let severity = if fails_best && !circuit.is_stated_vehicle_side { rule.severity } else { Severity::NotVerified };
                let mut assumptions = capacity.assumptions;
                if k2_assumed && test == "overload" {
                    assumptions.push(format!("Fuse overload point not published, assumed {k2:.2} times its rating"));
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
                    formula: Some(format!("{}; {formula}", capacity_formula(circuit, data, area, capacity.iz))),
                    deciding_test: Some(SizingTest::Coordination.id().to_string()),
                    assumptions,
                };
                let summary = if severity == Severity::NotVerified {
                    let why = if circuit.is_stated_vehicle_side { "fails the general table, and vehicle-side wiring needs that vehicle's body builder guide" } else { "fails only at the assumed conditions" };
                    render(&rule.wording.not_verified, &[("count", "1".to_string()), ("reason", format!("{} A on this cable {why}", number(rating)))])
                } else {
                    render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("device", names.join(", ")), ("rating", number(rating)), ("capacity", one_decimal(capacity.iz)), ("needed", one_decimal(needed)), ("area", number(area))])
                };
                let fix = circuit.sizing.suggested.and_then(|size| material_fix(cx, circuit, &state.model, size.0));
                output.push(Finding::of_rule(rule, circuit.run_id.as_str(), severity, summary, working).on_run(&circuit.run_id).on_placement(placement).with_fix(fix));
            }
        }
    }
}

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
        let i2t = known::<AmpSquaredSeconds>(device.facts, "i2t").or_else(|| device.text("family").and_then(|id| data.family(id)).and_then(|family| family.rating_data(rating?).i2t));
        let Some(i2t) = i2t else {
            output.missing_on_run("a fuse's let-through energy isn't published", &circuit.run_id);
            continue;
        };
        let start = circuit.max_temperature.unwrap_or(data.setting("assumedMaxTemperature"));
        let end = circuit.input.cable.as_ref().and_then(|cable| cable.short_circuit_temperature).unwrap_or(data.setting("assumedShortCircuitTemperature"));
        let k = super::sizing::adiabatic_k(start, end);
        let limit = (k * area).powi(2);
        if i2t > limit {
            let working = Working {
                inputs: vec![WorkingValue::number("fuse let-through", i2t, "A2s"), WorkingValue::number("cross-section", area, "mm2"), WorkingValue::number("k", k, "ratio")],
                method: "In a short circuit the cable has to survive until the fuse opens.".to_string(),
                formula: Some(format!("I²t = {} A²s > k²A² = ({:.0} × {} mm²)² = {} A²s", number(i2t), k, number(area), number(limit))),
                deciding: Some(WorkingValue::number("smallest size", i2t.sqrt() / k, "mm2")),
                formula_id: Some("short-circuit-withstand".to_string()),
                deciding_test: Some(SizingTest::ShortCircuit.id().to_string()),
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
        let (Some(rating), Some(voltage)) = (known::<Amps>(device.facts, "rating"), circuit.input.low_voltage.or(circuit.nominal)) else {
            output.missing_on_run("a fuse's rating or the system voltage isn't known", &circuit.run_id);
            continue;
        };
        if circuit.input.length.is_none() {
            output.missing_on_run("a length isn't confirmed", &circuit.run_id);
            continue;
        }
        let multiple = device.text("family").and_then(|id| data.family(id)).and_then(|family| family.m5_at(rating));
        let Some(multiple) = multiple else {
            output.missing_on_run("a fuse's 5 s opening current isn't published", &circuit.run_id);
            continue;
        };
        let (conditions, _) = conditions_of(circuit, data);
        let Some(far) = conditions.far_end_current(area, voltage) else {
            continue;
        };
        if far < multiple * rating {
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
                ..Working::default()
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
            continue;
        }
        let Some(area) = chosen_area(circuit, output) else {
            continue;
        };
        let Some(length) = circuit.input.length else {
            output.missing_on_run("a length isn't confirmed", &circuit.run_id);
            continue;
        };
        let row = circuit.input.device.cable_table.iter().filter(|row| row.max_length >= length - 1e-9).min_by(|a, b| a.max_length.total_cmp(&b.max_length));
        let Some(row) = row else {
            output.missing_on_run("this length is beyond the maker's cable table", &circuit.run_id);
            continue;
        };
        let needed_total = row.area * f64::from(row.parallel);
        let total = area * f64::from(circuit.parallel);
        if total + 1e-9 < needed_total {
            let working = Working {
                inputs: vec![WorkingValue::number("length", length, "m"), WorkingValue::number("cable", area, "mm2"), WorkingValue::number("maker's size for this length", row.area, "mm2")],
                method: "The maker's table gives a size per length. The row at or above this length applies.".to_string(),
                deciding: Some(WorkingValue::number("maker's size for this length", row.area, "mm2")),
                formula_id: Some("device-minimum".to_string()),
                deciding_test: Some(SizingTest::DeviceMinimum.id().to_string()),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("device", device.name().to_string()), ("area", number(area)), ("needed", number(row.area))]);
            let fix = material_fix(cx, circuit, &state.model, row.area);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id).on_placement(device.placement_id).with_fix(fix));
        }
    }
}

/// T6
fn terminal_limit(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    for circuit in &state.circuits {
        let Some((device_index, _)) = circuit.device else {
            continue;
        };
        let device = &state.model.devices[device_index];
        let Some(limit) = circuit.input.device.terminal_max else {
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
            let working = Working {
                inputs: vec![WorkingValue::number("cable's limit", limit, "V"), WorkingValue::number("voltage here", voltage, "V")],
                method: "The voltage here is compared with what the cable's sheet states.".to_string(),
                deciding: Some(WorkingValue::number("voltage here", voltage, "V")),
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("run", run_label(&state.model, circuit)), ("voltage", number(voltage)), ("limit", number(limit))]);
            output.push(Finding::of_rule(rule, circuit.run_id.as_str(), rule.severity, summary, working).on_run(&circuit.run_id));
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
    for circuit in state.circuits.iter().filter(|circuit| circuit.area.is_some()) {
        let wire = &state.model.wires[circuit.wires[0]];
        let Some(installation) = circuit.input.installation else {
            output.missing_on_run("how the cable is laid isn't known", &circuit.run_id);
            continue;
        };
        let is_wrong = if test == "closed-conduit" {
            let forbidden = circuit.device.is_some_and(|(index, _)| state.model.devices[index].flag("forbidsClosedConduit") == Some(true));
            forbidden && installation.is_sheathed()
        } else {
            let facts = wire.material.and_then(|definition| definition.material.as_ref()).map(|material| &material.facts);
            let required = facts.and_then(|facts| text_of(facts, "cableType")).and_then(|id| data.cable_type(id)).and_then(|cable| cable.required_installation);
            required.is_some_and(|required| required != installation && !installation.is_sheathed())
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
            continue;
        };
        let Some(low) = circuit.input.low_voltage else {
            output.missing_on_run("the lowest battery voltage isn't known", &circuit.run_id);
            continue;
        };
        let Some(area) = chosen_area(circuit, output) else {
            continue;
        };
        if circuit.input.length.is_none() {
            output.missing_on_run("a length isn't confirmed", &circuit.run_id);
            continue;
        }
        let (conditions, assumptions) = conditions_of(circuit, data);
        let Some(drop) = conditions.voltage_drop(area, circuit.parallel) else {
            continue;
        };
        let at_device = low - drop;
        if at_device < minimum {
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
                        let (Some(power), Some(controller)) = (known::<Watts>(first.facts, "ratedPower"), known::<Watts>(device.facts, "maxPvPower")) else {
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
                        let Some(battery) = device.volts("nominalVoltage") else {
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
                        output.missing_on_placement("a battery's current limit isn't known", device.placement_id);
                        continue;
                    };
                    let Some(hot) = terminals(model, battery, None).0 else {
                        continue;
                    };
                    let node = model.hard[hot];
                    let currents = if limit == "discharge" { &design.discharge } else { &design.charge };
                    let flow: f64 = state.adjacency[node]
                        .iter()
                        .map(|&position| {
                            let branch = &design.network.branches[position];
                            return if branch.a == node { currents[position] } else { -currents[position] };
                        })
                        .sum::<f64>()
                        .abs();
                    if flow > bound {
                        report(output, device, flow, bound, "A", "The loads' or chargers' design currents add up here, with no allowance for what doesn't run together.");
                    }
                }
            }
        }
        "battery-capacity" => {
            for (index, device) in model.devices.iter().enumerate() {
                if device.kind != DeviceKind::InverterCharger {
                    continue;
                }
                let (Some(hot), _) = terminals(model, index, Some("dc")) else {
                    continue;
                };
                let network = model.network_of_net[model.nets[hot]];
                let Some(bank) = model.banks.iter().find(|bank| model.network_of_net[bank.pos_net] == network) else {
                    continue;
                };
                let Some(minimum) = known::<AmpHours>(device.facts, "minBatteryCapacity") else {
                    continue;
                };
                let capacity = bank.batteries.iter().map(|&battery| known::<AmpHours>(model.devices[battery].facts, "capacity")).try_fold(0.0, |sum, value| value.map(|value| sum + value));
                let Some(capacity) = capacity.map(|sum: f64| sum / f64::from(bank.series)) else {
                    output.missing_on_placement("a battery's capacity isn't known", device.placement_id);
                    continue;
                };
                if capacity < minimum {
                    report(output, device, capacity, minimum, "Ah", "The bank's capacity against the smallest the inverter's maker gives.");
                }
            }
        }
        "ac-input-protection" => {
            for (index, device) in model.devices.iter().enumerate() {
                if device.kind != DeviceKind::InverterCharger {
                    continue;
                }
                let Some(bound) = known::<Amps>(device.facts, "maxAcInputProtection") else {
                    continue;
                };
                let (Some(hot), _) = terminals(model, index, Some("ac-input")) else {
                    continue;
                };
                let net = model.nets[hot];
                for candidate in model.devices.iter().filter(|candidate| candidate.kind == DeviceKind::Breaker && candidate.ports.iter().any(|&port| model.nets[port] == net)) {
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
                if limit == "system-dc-voltage" && class > threshold {
                    report(output, device, class, threshold, "V", "The bank's nominal voltage against the scope of the standard.");
                }
                if limit == "system-12v-note" && (class - 12.0).abs() > 1.0 {
                    report(output, device, class, 12.0, "V", "EN 1648-2:2018 covers 12 V systems, so it doesn't apply to this one.");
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

/// From a behaviour's side, every path to `to` must cross each of `through`
fn required_in_path(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let list = |name: &str| -> Vec<&str> { rule.params.get(name).and_then(FactValue::as_list).map(|items| items.iter().filter_map(FactValue::as_text).collect()).unwrap_or_default() };
    let from = rule.params.get("from").and_then(FactValue::as_text).unwrap_or("");
    let side = rule.params.get("side").and_then(FactValue::as_text);
    let to = list("to");
    let through = list("through");
    let when_flag = rule.params.get("whenFlag").and_then(FactValue::as_text);
    let chemistry = rule.params.get("chemistry").and_then(FactValue::as_text);
    for (index, device) in model.devices.iter().enumerate() {
        if device.kind.id() != from {
            continue;
        }
        if chemistry.is_some() && device.text("chemistry") != chemistry {
            continue;
        }
        if when_flag.is_some_and(|flag| device.flag(flag) != Some(true)) {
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
        let (Some(hot), _) = terminals(model, index, side) else {
            output.missing_on_placement("this device's polarity isn't marked", device.placement_id);
            continue;
        };
        for required in &through {
            let Some(kind) = kind_named(required) else {
                continue;
            };
            // A fuse and a breaker both open on overload, so either answers for the other
            // A breaker marked as the main switch answers for a switch
            let reached = if kind.is_protective() {
                reach_without(state, model.hard[hot], &[DeviceKind::Fuse, DeviceKind::Breaker])
            } else {
                reach_until(state, model.hard[hot], |candidate| candidate.kind == kind || (kind == DeviceKind::Switch && candidate.kind == DeviceKind::Breaker && candidate.flag("servesAsSwitch") == Some(true)))
            };
            let has_target = model.devices.iter().enumerate().any(|(candidate_index, candidate)| {
                if candidate_index == index || !to.contains(&candidate.kind.id()) {
                    return false;
                }
                let candidate_side = match candidate.kind {
                    DeviceKind::Converter | DeviceKind::Mppt => Some("input"),
                    DeviceKind::InverterCharger => Some("dc"),
                    _ => None,
                };
                return terminals(model, candidate_index, candidate_side).0.is_some_and(|port| reached.contains(&model.hard[port]));
            });
            if has_target {
                let working = Working {
                    inputs: vec![WorkingValue::text("from", device.name()), WorkingValue::text("needed in the path", *required)],
                    method: "Following the connections from this device reaches what it feeds without passing the needed device.".to_string(),
                    ..Working::default()
                };
                let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("required", required.to_string())]);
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
        let earth: Vec<usize> = device.ports.iter().copied().filter(|&port| model.ports[port].polarity == Some(Polarity::Earth)).collect();
        if earth.is_empty() {
            output.missing_on_placement("this part has no earth port marked", device.placement_id);
            continue;
        }
        let is_connected = earth.iter().any(|&port| {
            let net = model.nets[port];
            return (0..model.ports.len()).any(|other| other != port && model.nets[other] == net);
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
fn device_flag(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let behaviour = rule.params.get("behaviour").and_then(FactValue::as_text).unwrap_or("");
    let fact = rule.params.get("fact").and_then(FactValue::as_text).unwrap_or("");
    let chemistry = rule.params.get("chemistry").and_then(FactValue::as_text);
    for device in state.model.devices.iter().filter(|device| device.kind.id() == behaviour) {
        if chemistry.is_some() && device.text("chemistry") != chemistry {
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
            None => output.missing_on_placement(&format!("`{fact}` isn't known for this part"), device.placement_id),
        }
    }
}

/// A battery of this chemistry on an alternator with no current-limiting device
fn alternator_direct(rule: &Rule, _cx: &AnalysisContext, state: &State, output: &mut Output) {
    let model = &state.model;
    let chemistry = rule.params.get("chemistry").and_then(FactValue::as_text).unwrap_or("lfp");
    for bank in &model.banks {
        if !bank.batteries.iter().any(|&battery| model.devices[battery].text("chemistry") == Some(chemistry)) {
            continue;
        }
        let network = model.network_of_net[bank.pos_net];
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
        let lengths: Option<Vec<f64>> = wires.iter().map(|&wire| model.wires[wire].length).collect();
        let areas: Option<Vec<f64>> = wires.iter().map(|&wire| model.wires[wire].area).collect();
        let runs: BTreeSet<&RunId> = wires.iter().map(|&wire| model.wires[wire].run_id).collect();
        let (Some(lengths), Some(areas)) = (lengths, areas) else {
            for run in runs {
                output.missing_on_run("a parallel cable's length or size isn't known", run);
            }
            continue;
        };
        let longest = lengths.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let shortest = lengths.iter().copied().fold(f64::INFINITY, f64::min);
        let largest = areas.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let smallest = areas.iter().copied().fold(f64::INFINITY, f64::min);
        if longest - shortest <= tolerance * longest && largest - smallest <= 1e-9 {
            continue;
        }
        let working = Working {
            inputs: vec![WorkingValue::number("shortest", shortest, "m"), WorkingValue::number("longest", longest, "m"), WorkingValue::number("smallest", smallest, "mm2"), WorkingValue::number("largest", largest, "mm2")],
            method: "Current divides by resistance, so cables in parallel need the same length, size and material to share it.".to_string(),
            deciding: Some(WorkingValue::number("longest", longest, "m")),
            ..Working::default()
        };
        let key = runs.iter().map(|run| run.as_str()).collect::<Vec<_>>().join("+");
        let summary = render(&rule.wording.explanation, &[("shortest", number(shortest)), ("longest", number(longest)), ("smallest", number(smallest)), ("largest", number(largest))]);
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
        match text_of(&material.facts, "standard") {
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

macro_rules! check {
    ($name:ident, $id:literal, $required:expr, $optional:expr, $run:ident) => {
        static $name: Check = Check { id: $id, required: $required, optional: $optional, run: $run };
    };
}

check!(SHORT, "source-short", &[], &[], short_circuits);
check!(POLARITY, "reversed-polarity", &[], &["pvInput"], reversed_polarity);
check!(VOLTAGE, "device-voltage", &[], &[], device_voltage);
check!(BANK, "bank-voltage-mismatch", &[], &[], bank_mismatch);
check!(SERIES, "series-limit", &[], &[], series_limit);
check!(SERIES_MATCH, "series-match", &[], &[], series_match);
check!(MIDPOINT, "midpoint-tap", &[], &["onlyWhenForbidden"], midpoint_tap);
check!(STRING, "string-fuse", &[], &[], string_fuse);
check!(MAIN, "main-cable-area", &[], &[], main_cable_area);
check!(UNFUSED, "unfused-branch", &[], &["test"], unfused_branch);
check!(SHARED, "shared-inverter-fuse", &[], &[], shared_inverter_fuse);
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
check!(INSULATION, "cable-insulation", &[], &[], cable_insulation);
check!(LAYING, "cable-installation", &["test"], &[], cable_installation);
check!(MIN_V, "device-minimum-voltage", &[], &[], device_minimum_voltage);
check!(LIMIT, "device-limit", &["limit"], &["thresholdVolts", "marginVolts"], device_limit);
check!(PATH, "required-in-path", &["from", "to", "through"], &["side", "whenFlag", "chemistry", "aboveVolts"], required_in_path);
check!(EARTH, "required-earth", &["behaviours"], &[], required_earth);
check!(FLAG, "device-flag", &["behaviour", "fact"], &["chemistry"], device_flag);
check!(ALTERNATOR, "alternator-direct", &["chemistry"], &[], alternator_direct);
check!(MIXED, "mixed-voltage-run", &[], &[], mixed_voltage_run);
check!(PARALLEL_MATCH, "parallel-conductors", &[], &["lengthTolerancePercent"], parallel_conductors);
check!(STANDARD, "material-standard", &["standard"], &[], material_standard);

pub static CHECK_TYPES: &[&dyn CheckType] = &[
    &super::CableSizingRule,
    &SHORT,
    &POLARITY,
    &VOLTAGE,
    &BANK,
    &SERIES,
    &SERIES_MATCH,
    &MIDPOINT,
    &STRING,
    &MAIN,
    &UNFUSED,
    &SHARED,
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
];
