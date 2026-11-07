//! What can be done about what the electrical checks found, as fixes: a larger cable, a fuse of another rating, or a fuse or
//! switch put into the right connection. Which parts exist comes from the packs. A fix says what it does and nothing more:
//! the checks run again on the result, and whatever they find then is what stands.

use super::checks::{capacity, k2_of, material_fix_at_least, Capacity};
use super::circuits::Circuit;
use super::model::{terminals, DeviceKind, Model};
use super::{state_of, State};
use crate::analysis::remedies::{behaviour_named, candidates, fits_between, insert_fix, replace_fix, set_fixes, text_list, Candidate};
use crate::analysis::{AnalysisContext, Finding, Fix, Severity};
use crate::fact::{known, text_of};
use crate::ids::RunId;
use crate::part::PartDefinition;
use crate::units::Amps;
use std::cell::{OnceCell, RefCell};
use std::collections::{BTreeMap, BTreeSet};

const FUSE_BEHAVIOURS: [&str; 2] = ["fuse", "breaker"];
/// How many ratings a person is offered when nothing says which
const CHOICES: usize = 5;

pub fn attach(cx: &AnalysisContext, findings: &mut [Finding]) {
    let Some(state) = state_of(cx) else {
        return;
    };
    let rules: BTreeMap<&crate::ids::RuleId, &crate::pack::Rule> = cx.catalog.rules().map(|rule| (&rule.id, rule)).collect();
    // Several findings on one cable ask for the same things, and each look goes through the whole catalog
    let looks = Looks { cables: RefCell::default(), fuses: OnceCell::new() };
    for finding in findings.iter_mut().filter(|finding| finding.severity != Severity::NotVerified && finding.fix.is_none()) {
        let Some(&rule) = rules.get(&finding.rule_id) else {
            continue;
        };
        let circuit = finding.run_ids.first().and_then(|run_id| state.circuits.iter().find(|circuit| &circuit.run_id == run_id));
        let test = rule.params.get("test").and_then(crate::fact::FactValue::as_text);
        let fixes: Vec<Fix> = match rule.check_type.as_str() {
            "cable-current" | "voltage-drop" | "device-cable-minimum" | "far-end-fault" | "short-circuit-withstand" => circuit.and_then(|circuit| larger_cable(cx, state, circuit, &looks)).into_iter().collect(),
            "fuse-coordination" => circuit.map_or_else(Vec::new, |circuit| coordination_fixes(cx, state, circuit, test, &looks)),
            "device-fuse-range" => circuit.and_then(|circuit| fuse_in_maker_range(cx, state, circuit, &looks)).into_iter().collect(),
            "main-fuse" | "string-fuse" | "unprotected-cable" if test != Some("pv") => battery_lead(state, finding).map_or_else(Vec::new, |(run_id, is_a_to_b)| protection_fixes(cx, state, &run_id, is_a_to_b)),
            "unfused-branch" if test != Some("negative-only") => branch_of(state, finding).map_or_else(Vec::new, |(run_id, is_a_to_b)| protection_fixes(cx, state, &run_id, is_a_to_b)),
            "required-in-path" => required_part_fixes(cx, state, rule, finding),
            _ => Vec::new(),
        };
        // A smaller fuse with nothing known about what it has to carry is a person's call, even when it's the one thing on offer
        let is_blind_fuse_change = rule.check_type == "fuse-coordination" && circuit.is_some_and(|circuit| circuit.ib.is_none()) && fixes.iter().any(|fix| fix.commands.iter().any(|command| command.name == "placement.setPart"));
        if is_blind_fuse_change {
            finding.choices = fixes;
        } else {
            set_fixes(finding, fixes);
        }
    }
    for finding in findings.iter_mut().filter(|finding| finding.severity != Severity::NotVerified) {
        if rules.get(&finding.rule_id).is_some_and(|rule| ADVISES_FUSE_OR_CABLE.contains(&rule.check_type.as_str())) {
            if let Some(said) = assumed_in_few_words(&finding.working.assumptions) {
                finding.summary = format!("{} {said}", finding.summary);
            }
        }
    }
}

/// Check types whose finding comes down to a smaller fuse or a thicker cable
const ADVISES_FUSE_OR_CABLE: [&str; 7] = ["cable-current", "voltage-drop", "fuse-coordination", "device-cable-minimum", "far-end-fault", "short-circuit-withstand", "device-fuse-range"];

/// What an assumption comes down to, in a few words, for beside a figure that rests on it
fn one_assumption(assumption: &str) -> String {
    let about = assumption.split_once(": ").map_or(assumption, |(_, about)| about);
    if let Some((what, value)) = about.split_once(", assumed ") {
        return match what {
            "Installation unknown" => format!("laid {value}"),
            "Temperature unknown" => format!("{value} around it"),
            "Bundling unknown" => format!("{value} together"),
            "Cable temperature limit unknown" => format!("a {value} cable"),
            _ => match what.split(" unknown").next() {
                Some(name) if what.contains(" unknown") => format!("{value} {name}"),
                _ => value.to_string(),
            },
        };
    }
    if let Some((what, _)) = about.split_once(" is typical for ") {
        return format!("{}, typical of its family", lower_first(what));
    }
    if assumption == super::checks::ON_TOP {
        return "only the devices with a stated current".to_string();
    }
    return lower_first(about.split(['.', ',']).next().unwrap_or(about));
}

fn lower_first(text: &str) -> String {
    let mut letters = text.chars();
    let Some(first) = letters.next() else {
        return String::new();
    };
    // An acronym stays as it is
    return if letters.next().is_some_and(char::is_uppercase) { text.to_string() } else { format!("{}{}", first.to_lowercase(), &text[first.len_utf8()..]) };
}

/// What advice rests on, short enough to read beside it. Null when it assumed nothing.
fn assumed_in_few_words(assumptions: &[String]) -> Option<String> {
    let mut said: Vec<String> = Vec::new();
    for one in assumptions.iter().map(|assumption| one_assumption(assumption)) {
        if !said.contains(&one) {
            said.push(one);
        }
    }
    if said.is_empty() {
        return None;
    }
    let more = said.len().saturating_sub(MOST_ASSUMPTIONS_SAID);
    said.truncate(MOST_ASSUMPTIONS_SAID);
    let tail = if more > 0 { format!(", and {more} more") } else { String::new() };
    return Some(format!("Assumed: {}{tail}.", said.join(", ")));
}

/// More than this is what the working is for
const MOST_ASSUMPTIONS_SAID: usize = 3;

struct Looks<'a> {
    cables: RefCell<BTreeMap<RunId, Option<Fix>>>,
    /// Every fuse there is, on the parts list or in the catalog
    fuses: OnceCell<Vec<Candidate<'a>>>,
}

fn larger_cable(cx: &AnalysisContext, state: &State, circuit: &Circuit, looks: &Looks) -> Option<Fix> {
    return looks
        .cables
        .borrow_mut()
        .entry(circuit.run_id.clone())
        .or_insert_with(|| {
            let suggested = circuit.sizing.suggested?.0;
            // One cable can't stand in for a suggestion of several
            if circuit.sizing.parallel > circuit.parallel {
                return None;
            }
            return circuit.area.filter(|&area| suggested > area + 1e-9).and_then(|_| material_fix_at_least(cx, circuit, &state.model, suggested));
        })
        .clone();
}

fn rating_of(definition: &PartDefinition) -> Option<f64> {
    return behaviour_named(definition, &FUSE_BEHAVIOURS).and_then(|behaviour| known::<Amps>(&behaviour.facts, "rating"));
}

fn family_of(definition: &PartDefinition) -> Option<&str> {
    return behaviour_named(definition, &FUSE_BEHAVIOURS).and_then(|behaviour| text_of(&behaviour.facts, "family"));
}

/// The one fuse a circuit has, with its family, rating and part
fn only_fuse<'a>(state: &'a State, circuit: &Circuit) -> Option<&'a super::model::Device<'a>> {
    let [device] = circuit.protection.as_slice() else {
        return None;
    };
    return Some(&state.model.devices[*device]);
}

/// A fuse of the same family with a rating between two figures, the one nearest the end a filter prefers
fn fuse_of_family<'l, 'a>(cx: &AnalysisContext<'a>, looks: &'l Looks<'a>, family: &str, least: f64, most: f64, prefers_largest: bool) -> Option<&'l Candidate<'a>> {
    let fuses = looks.fuses.get_or_init(|| candidates(cx, |definition| rating_of(definition).is_some()));
    let fits = fuses.iter().filter(|candidate| family_of(candidate.definition) == Some(family) && rating_of(candidate.definition).is_some_and(|rating| rating >= least - 1e-9 && rating <= most + 1e-9));
    let rated = |candidate: &&Candidate| rating_of(candidate.definition).unwrap_or(0.0);
    return if prefers_largest { fits.max_by(|a, b| rated(a).total_cmp(&rated(b))) } else { fits.min_by(|a, b| rated(a).total_cmp(&rated(b))) };
}

fn capacity_of(state: &State, circuit: &Circuit) -> Option<Capacity> {
    let data = state.data.as_ref().ok()?;
    return circuit.area.and_then(|area| capacity(circuit, data, area));
}

/// A larger cable or a smaller fuse is a person's call, as only they know what the fuse is there for
fn coordination_fixes<'a>(cx: &AnalysisContext<'a>, state: &State, circuit: &Circuit, test: Option<&str>, looks: &Looks<'a>) -> Vec<Fix> {
    let mut fixes: Vec<Fix> = Vec::new();
    let fuse = only_fuse(state, circuit);
    let family = fuse.and_then(|device| device.text("family"));
    let rating = fuse.and_then(|device| known::<Amps>(device.facts, "rating"));
    let iz = capacity_of(state, circuit).map(|capacity| capacity.iz);
    if test == Some("margin") {
        // Too close to what it carries, so a larger one, while the cable still holds it
        let wanted = circuit.sizing.fuse.as_ref().map(|choice| choice.rating.0).filter(|&wanted| rating.is_some_and(|rating| wanted > rating));
        // And no further than its device's maker goes, which would swap one finding for another
        let makers_most = makers_limit(state, circuit);
        if let (Some(fuse), Some(family), Some(wanted)) = (fuse, family, wanted) {
            fixes.extend(fuse_of_family(cx, looks, family, wanted, iz.unwrap_or(f64::INFINITY).min(makers_most), false).and_then(|candidate| replace_fix(cx, candidate, fuse.placement_id)));
        }
        return fixes;
    }
    fixes.extend(larger_cable(cx, state, circuit, looks));
    let Some(data) = state.data.as_ref().ok() else {
        return fixes;
    };
    // A fuse shared by several devices carries them all, which no one cable's current says
    let feeds: BTreeSet<usize> = state.circuits.iter().filter(|other| other.protection == circuit.protection).filter_map(|other| other.device.map(|(device, _)| device)).collect();
    if feeds.len() > 1 {
        return fixes;
    }
    if let (Some(fuse), Some(family), Some(iz)) = (fuse, family, iz) {
        let most = if test == Some("overload") { 1.45 * iz / k2_of(data, fuse).0 } else { iz };
        // A smaller fuse still has to hold what it carries with its family's margin, and what its device's maker asks at the least
        let margin = data.family(family).map_or(1.0, |family| family.margin);
        let least = (margin * circuit.ivd.or(circuit.ib).unwrap_or(0.0)).max(circuit.input.device.fuse_min.unwrap_or(0.0));
        fixes.extend(fuse_of_family(cx, looks, family, least, most.min(makers_limit(state, circuit)), true).and_then(|candidate| replace_fix(cx, candidate, fuse.placement_id)));
    }
    return fixes;
}

/// The largest fuse a device's maker allows on what this fuse protects, from its own cable or any other behind the same fuse
fn makers_limit(state: &State, circuit: &Circuit) -> f64 {
    let limits = std::iter::once(circuit).chain(state.circuits.iter().filter(|other| other.protection == circuit.protection));
    return limits.filter_map(|one| one.input.device.fuse_max.or(one.input.device.fuse_value)).fold(f64::INFINITY, f64::min);
}

fn fuse_in_maker_range<'a>(cx: &AnalysisContext<'a>, state: &State, circuit: &Circuit, looks: &Looks<'a>) -> Option<Fix> {
    let fuse = only_fuse(state, circuit)?;
    let family = fuse.text("family")?;
    let rating = known::<Amps>(fuse.facts, "rating")?;
    let limits = &circuit.input.device;
    let most = limits.fuse_max.or(limits.fuse_value);
    let candidate = if limits.fuse_min.is_some_and(|min| rating < min) { fuse_of_family(cx, looks, family, limits.fuse_min?, most.unwrap_or(f64::INFINITY), false) } else { fuse_of_family(cx, looks, family, limits.fuse_min.unwrap_or(0.0), most?, true) };
    return candidate.and_then(|candidate| replace_fix(cx, candidate, fuse.placement_id));
}

/// The way a fuse goes in: the rating the sizing gives when it gives one, and otherwise the ratings the cable can hold, for
/// a person to choose from
fn protection_fixes(cx: &AnalysisContext, state: &State, run_id: &RunId, is_a_to_b: bool) -> Vec<Fix> {
    let circuit = state.circuits.iter().find(|circuit| &circuit.run_id == run_id);
    // A fuse in one of several cables side by side protects that one, and the others carry on around it
    if circuit.is_some_and(|circuit| circuit.parallel > 1) {
        return Vec::new();
    }
    let fits = |definition: &PartDefinition| rating_of(definition).is_some() && fits_between(cx, definition, run_id, is_a_to_b);
    if let Some(choice) = circuit.and_then(|circuit| circuit.sizing.fuse.as_ref()) {
        let mut parts = candidates(cx, |definition| fits(definition) && family_of(definition) == Some(choice.family.as_str()) && rating_of(definition).is_some_and(|rating| rating >= choice.rating.0 - 1e-9));
        parts.sort_by(|a, b| rating_of(a.definition).unwrap_or(0.0).total_cmp(&rating_of(b.definition).unwrap_or(0.0)));
        if let Some(fix) = parts.first().and_then(|candidate| insert_fix(cx, candidate, run_id, is_a_to_b)) {
            return vec![fix];
        }
    }
    let most = circuit.and_then(|circuit| capacity_of(state, circuit)).map_or(f64::INFINITY, |capacity| capacity.iz);
    // What it draws being known, the smallest that gives it its family's margin is a sensible start
    if let Some(ib) = circuit.and_then(|circuit| circuit.ib.or(circuit.floor.map(|floor| floor.ib))) {
        let data = state.data.as_ref().ok();
        let margin_of = |definition: &PartDefinition| family_of(definition).and_then(|family| data.and_then(|data| data.family(family))).map_or(1.0, |family| family.margin);
        let mut parts = candidates(cx, |definition| fits(definition) && rating_of(definition).is_some_and(|rating| rating >= margin_of(definition) * ib - 1e-9 && rating <= most + 1e-9));
        parts.sort_by(|a, b| rating_of(a.definition).unwrap_or(0.0).total_cmp(&rating_of(b.definition).unwrap_or(0.0)));
        if let Some(fix) = parts.first().and_then(|candidate| insert_fix(cx, candidate, run_id, is_a_to_b)) {
            return vec![fix];
        }
    }
    let mut parts = candidates(cx, |definition| fits(definition) && rating_of(definition).is_some_and(|rating| rating <= most));
    parts.sort_by(|a, b| rating_of(a.definition).unwrap_or(0.0).total_cmp(&rating_of(b.definition).unwrap_or(0.0)));
    parts.dedup_by_key(|candidate| rating_of(candidate.definition).map(f64::to_bits));
    let step = (parts.len() / CHOICES).max(1);
    return parts.iter().step_by(step).take(CHOICES).filter_map(|candidate| insert_fix(cx, candidate, run_id, is_a_to_b)).collect();
}

fn device_of(model: &Model, finding: &Finding) -> Option<usize> {
    let placement = finding.placement_ids.first()?;
    return model.devices.iter().position(|device| device.placement_id == placement);
}

fn wires_at(model: &Model, node: usize) -> Vec<usize> {
    return model.wires.iter().enumerate().filter(|(_, wire)| model.hard[wire.a] == node || model.hard[wire.b] == node).map(|(index, _)| index).collect();
}

/// The one cable leaving a battery's positive. Several leaving its terminal have no one place for a fuse.
fn battery_lead(state: &State, finding: &Finding) -> Option<(RunId, bool)> {
    let model = &state.model;
    let hot = terminals(model, device_of(model, finding)?, None).0?;
    let node = model.hard[hot];
    let leaving = wires_at(model, node);
    let [wire] = leaving.as_slice() else {
        return None;
    };
    let wire = &model.wires[*wire];
    return (wire.run.conductors.len() == 1).then(|| (wire.run_id.clone(), model.hard[wire.a] == node));
}

/// Follows a device's feed up to where it leaves what it shares, as that's the cable that's its own
fn branch_of(state: &State, finding: &Finding) -> Option<(RunId, bool)> {
    let model = &state.model;
    let index = device_of(model, finding)?;
    let side = match model.devices[index].kind {
        DeviceKind::Converter => Some("input"),
        DeviceKind::InverterCharger => Some("dc"),
        _ => None,
    };
    let hot = terminals(model, index, side).0?;
    let batteries: Vec<usize> = model.banks.iter().flat_map(|bank| bank.batteries.iter().filter_map(|&battery| terminals(model, battery, None).0)).collect();
    let mut chosen = None;
    let mut at = model.hard[hot];
    // A way lists its wires from where it ended, so backwards is from the device up
    for &wire_index in model.path_to_any(hot, &batteries).iter().rev() {
        let wire = &model.wires[wire_index];
        let far = if model.hard[wire.a] == at {
            model.hard[wire.b]
        } else if model.hard[wire.b] == at {
            model.hard[wire.a]
        } else {
            break;
        };
        if wire.run.conductors.len() == 1 {
            chosen = Some((wire.run_id.clone(), model.hard[wire.a] == far));
        }
        // Where things share out, past that it isn't this device's own any more
        let is_shared = wires_at(model, far).len() > 2 || [wire.a, wire.b].iter().any(|&port| model.hard[port] == far && model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Busbar));
        if is_shared {
            break;
        }
        at = far;
    }
    return chosen;
}

fn required_part_fixes(cx: &AnalysisContext, state: &State, rule: &crate::pack::Rule, finding: &Finding) -> Vec<Fix> {
    let model = &state.model;
    let required = finding.working.inputs.iter().find(|input| input.name == super::checks::NEEDED_ON_THE_WAY).and_then(|input| input.value.as_ref()).and_then(crate::fact::FactValue::as_text).unwrap_or("").to_lowercase();
    let required = required.as_str();
    let from = rule.params.get("from").and_then(crate::fact::FactValue::as_text).unwrap_or("");
    // A disconnect on a solar array, or a BMS, isn't one more part on one cable: what it's rated for and how it's wired is a person's call
    let is_protective = FUSE_BEHAVIOURS.contains(&required);
    if !is_protective && !(required == "switch" && from == "battery") {
        return Vec::new();
    }
    let Some(index) = device_of(model, finding) else {
        return Vec::new();
    };
    let side = rule.params.get("side").and_then(crate::fact::FactValue::as_text);
    let Some(hot) = terminals(model, index, side).0 else {
        return Vec::new();
    };
    let to = text_list(rule, "to");
    let targets: BTreeSet<usize> = model.devices.iter().enumerate().filter(|(candidate, device)| *candidate != index && to.contains(&device.kind.id())).flat_map(|(candidate, _)| terminals(model, candidate, None).0.into_iter()).collect();
    let mut way: Vec<usize> = model.path_to_any(hot, &targets.into_iter().collect::<Vec<_>>());
    way.reverse();
    way.retain(|&wire| model.wires[wire].run.conductors.len() == 1);
    // Forwards along the way, with its direction read from where it started
    let direction = |wire: usize, from_node: usize| model.hard[model.wires[wire].a] == from_node;
    let Some(&first) = way.first() else {
        return Vec::new();
    };
    if is_protective {
        let target_is_battery = to.contains(&"battery");
        let wire = if target_is_battery { *way.last().unwrap_or(&first) } else { first };
        let run_id = model.wires[wire].run_id.clone();
        // A fuse goes where the fault is fed from, so towards the battery
        let is_a_to_b = if target_is_battery { !direction(wire, model.hard[hot]) } else { direction(wire, model.hard[hot]) };
        return protection_fixes(cx, state, &run_id, is_a_to_b);
    }
    // A switch sits past the first fuse, so the fuse still guards it
    let past_fuse = way.iter().position(|&wire| [model.wires[wire].a, model.wires[wire].b].iter().any(|&port| model.device_at(port).is_some_and(|device| device.kind.is_protective()))).and_then(|at| way.get(at + 1)).copied().unwrap_or(first);
    let run_id = model.wires[past_fuse].run_id.clone();
    // A switch in one of several cables side by side opens nothing
    if state.circuits.iter().any(|circuit| circuit.run_id == run_id && circuit.parallel > 1) {
        return Vec::new();
    }
    let current = state.circuits.iter().find(|circuit| circuit.run_id == run_id).and_then(|circuit| circuit.ib).unwrap_or(0.0);
    let mut parts = candidates(cx, |definition| behaviour_named(definition, &[required]).is_some() && fits_between(cx, definition, &run_id, true));
    let rated = |definition: &PartDefinition| behaviour_named(definition, &[required]).and_then(|behaviour| known::<Amps>(&behaviour.facts, "rating"));
    parts.retain(|candidate| rated(candidate.definition).is_none_or(|rating| rating >= current));
    parts.sort_by(|a, b| rated(a.definition).unwrap_or(f64::MAX).total_cmp(&rated(b.definition).unwrap_or(f64::MAX)));
    return parts.first().and_then(|candidate| insert_fix(cx, candidate, &run_id, true)).into_iter().collect();
}
