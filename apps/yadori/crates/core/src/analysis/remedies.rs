//! Fixes as ordinary edit commands, for any domain: what can go into a connection, and what can take a placed part's place.
//! Which part a finding wants and where comes from the analysis modules. Which parts exist comes from the packs.

use super::{AnalysisContext, CommandValue, Fix, FixCommand};
use crate::fact::{text_of, FactValue};
use crate::ids::{PartId, PlacementId, RunId};
use crate::pack::Pack;
use crate::part::{PartDefinition, Port};
use crate::project::Run;
use std::collections::BTreeMap;

/// A part a fix can use: on the parts list, or still in the catalog
pub struct Candidate<'a> {
    pub definition: &'a PartDefinition,
    pub listed_id: Option<&'a PartId>,
    pub pack: Option<&'a Pack>,
}

/// Every part a filter wants, what's already on the parts list first
pub fn candidates<'a>(cx: &AnalysisContext<'a>, wanted: impl Fn(&PartDefinition) -> bool) -> Vec<Candidate<'a>> {
    let mut found: Vec<Candidate<'a>> = cx.project.parts.iter().filter(|(_, part)| wanted(&part.definition)).map(|(id, part)| Candidate { definition: &part.definition, listed_id: Some(id), pack: None }).collect();
    for pack in cx.catalog.packs() {
        for part in &pack.parts {
            if wanted(part) && !cx.project.parts.values().any(|listed| listed.definition.id == part.id) {
                found.push(Candidate { definition: part, listed_id: None, pack: Some(pack) });
            }
        }
    }
    return found;
}

pub fn behaviour_named<'d>(definition: &'d PartDefinition, names: &[&str]) -> Option<&'d crate::part::Behaviour> {
    return definition.behaviours.iter().find(|behaviour| names.contains(&behaviour.behaviour_type.as_str()));
}

pub fn text_value(value: &str) -> Option<CommandValue> {
    return Some(CommandValue::Text(value.to_string()));
}

/// Puts a catalog part on the parts list. Its definition is in `Analysis.fix_parts`, once however many fixes bring it, and the
/// core's wrapper in the app hands it to each of them.
pub fn part_add_command(id: &str) -> FixCommand {
    return FixCommand { name: "part.add".to_string(), input: BTreeMap::from([("id".to_string(), text_value(id))]) };
}

/// The commands that put a catalog part on the parts list, and the ID it has there
fn listed(candidate: &Candidate) -> Option<(String, Vec<FixCommand>)> {
    if let Some(id) = candidate.listed_id {
        return Some((id.as_str().to_string(), Vec::new()));
    }
    let id = candidate.definition.id.as_str().to_string();
    let add = part_add_command(&id);
    return Some((id, vec![add]));
}

/// What the `part.add` commands in these fixes bring, each pinned once
pub fn fix_parts<'f>(cx: &AnalysisContext, fixes: impl Iterator<Item = &'f Fix>) -> BTreeMap<String, super::FixPart> {
    let mut parts = BTreeMap::new();
    for command in fixes.flat_map(|fix| &fix.commands).filter(|command| command.name == "part.add") {
        let Some(Some(CommandValue::Text(id))) = command.input.get("id") else {
            continue;
        };
        if parts.contains_key(id) {
            continue;
        }
        let found = cx.catalog.packs().iter().find_map(|pack| pack.parts.iter().find(|part| part.id.as_str() == id).map(|part| (pack, part)));
        if let Some((pack, part)) = found {
            parts.insert(id.clone(), super::FixPart { definition: crate::part::pin_definition(part, pack), origin: crate::project::PartOrigin { pack_id: pack.manifest.id.clone(), version: pack.manifest.version.clone() } });
        }
    }
    return parts;
}

fn port_text<'p>(port: &'p Port, name: &str) -> Option<&'p str> {
    return text_of(&port.facts, name);
}

/// The kind of the port at one end of a connection
fn kind_at<'a>(cx: &AnalysisContext<'a>, end: &crate::project::PortRef) -> Option<&'a crate::pack::PortKind> {
    let placement = cx.project.placements.get(&end.placement_id)?;
    let part = cx.project.parts.get(&placement.part_id)?;
    let port = part.definition.ports.iter().find(|port| port.id == end.port_id)?;
    return cx.catalog.port_kind(&port.kind);
}

/// The two ports of a part that can stand between a connection's ends, upstream first. A part with more than two that could,
/// such as a two-pole one, can't go into one connection, and neither can one whose way through runs the wrong way.
fn ports_through<'d>(cx: &AnalysisContext, definition: &'d PartDefinition, run: &Run, is_flow_a_to_b: bool) -> Option<(&'d Port, &'d Port)> {
    let conductor = run.conductors.first()?;
    if run.conductors.len() != 1 {
        return None;
    }
    let (upstream, downstream) = if is_flow_a_to_b { (&conductor.a, &conductor.b) } else { (&conductor.b, &conductor.a) };
    let (kind_up, kind_down) = (kind_at(cx, upstream)?, kind_at(cx, downstream)?);
    let joins = |port: &Port, kind: &crate::pack::PortKind| cx.catalog.port_kind(&port.kind).is_some_and(|own| cx.catalog.kinds_connect(own, kind));
    let usable: Vec<&Port> = definition.ports.iter().filter(|port| joins(port, kind_up) || joins(port, kind_down)).collect();
    let [one, other] = usable.as_slice() else {
        return None;
    };
    // A part that says which way water goes through it is fitted that way round
    let (first, second) = if port_text(one, "flowDirection") == Some("out") || port_text(other, "flowDirection") == Some("in") { (*other, *one) } else { (*one, *other) };
    if port_text(first, "pole") != port_text(second, "pole") || port_text(first, "flowDirection") == Some("out") || port_text(second, "flowDirection") == Some("in") {
        return None;
    }
    return (joins(first, kind_up) && joins(second, kind_down)).then_some((first, second));
}

/// Whether a part can go into this connection at all
pub fn fits_between(cx: &AnalysisContext, definition: &PartDefinition, run_id: &RunId, is_flow_a_to_b: bool) -> bool {
    return cx.project.runs.get(run_id).is_some_and(|run| ports_through(cx, definition, run, is_flow_a_to_b).is_some());
}

/// Puts a part into a connection, nearer its upstream end, with the connection's material on both sides
pub fn insert_fix(cx: &AnalysisContext, candidate: &Candidate, run_id: &RunId, is_flow_a_to_b: bool) -> Option<Fix> {
    let run = cx.project.runs.get(run_id)?;
    let (upstream, downstream) = ports_through(cx, candidate.definition, run, is_flow_a_to_b)?;
    let (port_a, port_b) = if is_flow_a_to_b { (upstream, downstream) } else { (downstream, upstream) };
    let (part_id, mut commands) = listed(candidate)?;
    commands.push(FixCommand {
        name: "run.insertPart".to_string(),
        input: BTreeMap::from([
            ("id".to_string(), text_value(run_id.as_str())),
            ("partId".to_string(), text_value(&part_id)),
            ("portA".to_string(), text_value(port_a.id.as_str())),
            ("portB".to_string(), text_value(port_b.id.as_str())),
            ("near".to_string(), text_value(if is_flow_a_to_b { "a" } else { "b" })),
        ]),
    });
    return Some(Fix { label: format!("Insert {}", candidate.definition.name), commands });
}

/// Swaps a placed part for another with the same ports where anything is connected
pub fn replace_fix(cx: &AnalysisContext, candidate: &Candidate, placement_id: &PlacementId) -> Option<Fix> {
    let (part_id, mut commands) = listed(candidate)?;
    let used: Vec<&crate::ids::PortId> = cx.project.runs.values().flat_map(|run| run.conductors.iter()).flat_map(|conductor| [&conductor.a, &conductor.b]).chain(cx.project.joints.values().flat_map(|joint| [&joint.a, &joint.b])).filter(|end| &end.placement_id == placement_id).map(|end| &end.port_id).collect();
    if !used.iter().all(|port| candidate.definition.ports.iter().any(|own| &&own.id == port)) {
        return None;
    }
    commands.push(FixCommand { name: "placement.setPart".to_string(), input: BTreeMap::from([("id".to_string(), text_value(placement_id.as_str())), ("partId".to_string(), text_value(&part_id))]) });
    return Some(Fix { label: format!("Use {}", candidate.definition.name), commands });
}

/// The way along connections from one part to another, as (run, whether it goes from its `a` end to its `b`), on ports of one kind
pub fn way_between(cx: &AnalysisContext, from: &PlacementId, to: &PlacementId, kind: &str) -> Vec<(RunId, bool)> {
    let ports_of = |placement: &PlacementId| -> Vec<crate::project::PortRef> { cx.definition_of(placement).map(|definition| definition.ports.iter().filter(|port| port.kind.as_str() == kind).map(|port| crate::project::PortRef { placement_id: placement.clone(), port_id: port.id.clone() }).collect()).unwrap_or_default() };
    let mut came_from: BTreeMap<PlacementId, (PlacementId, RunId, bool)> = BTreeMap::new();
    let mut seen = std::collections::BTreeSet::from([from.clone()]);
    let mut queue = std::collections::VecDeque::from([from.clone()]);
    while let Some(placement) = queue.pop_front() {
        if &placement == to {
            let mut way = Vec::new();
            let mut at = placement;
            while let Some((previous, run, is_a_to_b)) = came_from.get(&at) {
                way.push((run.clone(), *is_a_to_b));
                at = previous.clone();
            }
            way.reverse();
            return way;
        }
        for (run_id, run) in &cx.project.runs {
            for conductor in &run.conductors {
                for (near, far, is_a_to_b) in [(&conductor.a, &conductor.b, true), (&conductor.b, &conductor.a, false)] {
                    if near.placement_id == placement && ports_of(&placement).contains(near) && ports_of(&far.placement_id).contains(far) && seen.insert(far.placement_id.clone()) {
                        came_from.insert(far.placement_id.clone(), (placement.clone(), run_id.clone(), is_a_to_b));
                        queue.push_back(far.placement_id.clone());
                    }
                }
            }
        }
    }
    return Vec::new();
}

/// The connection leaving a part through a port a filter picks, with the way it goes
pub fn run_leaving(cx: &AnalysisContext, placement: &PlacementId, picks: impl Fn(&Port) -> bool) -> Option<(RunId, bool)> {
    let definition = cx.definition_of(placement)?;
    for (run_id, run) in &cx.project.runs {
        let [conductor] = run.conductors.as_slice() else {
            continue;
        };
        for (near, is_a_to_b) in [(&conductor.a, true), (&conductor.b, false)] {
            if &near.placement_id == placement && definition.ports.iter().any(|port| port.id == near.port_id && picks(port)) {
                return Some((run_id.clone(), is_a_to_b));
            }
        }
    }
    return None;
}

/// One fix when there's one way, and otherwise the choices for a person
pub fn set_fixes(finding: &mut super::Finding, mut fixes: Vec<Fix>) {
    if fixes.len() == 1 {
        finding.fix = fixes.pop();
    } else if !fixes.is_empty() {
        finding.choices = fixes;
    }
}

/// What a rule's `through` or `valveTypes` asks for, when a parameter names it
pub fn text_list<'r>(rule: &'r crate::pack::Rule, name: &str) -> Vec<&'r str> {
    return rule.params.get(name).and_then(FactValue::as_list).map(|list| list.iter().filter_map(FactValue::as_text).collect()).unwrap_or_default();
}
