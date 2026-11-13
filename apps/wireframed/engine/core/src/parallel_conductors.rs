//! Conductors run in parallel between two nodes, and the fuse each one gets when they're individually protected.

use std::collections::{BTreeMap, HashSet};

use crate::auto_fuse_sizing::{FuseSizing, FuseSuggestion, family_pick, is_inline_fuse_node, size_from_devices};
use crate::capabilities::key_capabilities;
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::{view_cache, DiagramView};
use crate::jsinterop::{number_to_string, to_fixed};
use crate::sizing::netlist::{EndType, end_type, wires_at_node};
use crate::spec::component_spec;

const PER_CONDUCTOR_NOTE: &str = "Each per-conductor OCPD protects one conductor only; parallel conductors must be same length, gauge, material, insulation, and routing for current sharing.";

pub(crate) fn node_with_id<'a>(view: DiagramView<'a>, id: &str) -> Option<&'a DiagramNode> {
	view_cache::first_node(view.nodes, id)
}

/// The end of a wire on a node. A wire looping back to its node only ever shows its source.
pub(crate) fn end_on_node<'a>(node: &'a DiagramNode, wire: &Wire) -> Option<EndType<'a>> {
	let port_id = if wire.source_node_id == node.id { &wire.source_port_id } else { &wire.target_port_id };
	end_type(std::slice::from_ref(node), &node.id, port_id)
}

/// The node at the other end of a wire. A wire that doesn't reach `node_id` counts its source as the other end.
pub(crate) fn far_node_id<'a>(wire: &'a Wire, node_id: &str) -> &'a str {
	if wire.source_node_id == node_id { &wire.target_node_id } else { &wire.source_node_id }
}

/// Whether neither end of a wire says it's something other than `port_type`. An end on no port has no say.
pub(crate) fn is_on_type(wire: &Wire, port_type: &str, view: DiagramView<'_>) -> bool {
	let end = |id: &str| node_with_id(view, id).and_then(|node| end_on_node(node, wire));
	end(&wire.source_node_id).is_none_or(|end| end.is(port_type)) && end(&wire.target_node_id).is_none_or(|end| end.is(port_type))
}

fn conductors_in(wire: &Wire) -> u32 {
	wire.parallel_count.filter(|count| *count > 1.0 && count.is_finite()).map_or(1, |count| count.floor() as u32)
}

pub(crate) fn is_on_node(wire: &Wire, node_id: &str) -> bool {
	wire.source_node_id == node_id || wire.target_node_id == node_id
}

/// The port a wire uses on a node.
fn port_on<'a>(wire: &'a Wire, node_id: &str) -> Option<&'a str> {
	if wire.source_node_id == node_id {
		Some(&wire.source_port_id)
	} else if wire.target_node_id == node_id {
		Some(&wire.target_port_id)
	} else {
		None
	}
}

/// How many conductors of a type run in parallel between two nodes, directly or through what `passes_through` accepts.
///
/// On a positive where one end feeds its ports separately, what counts is the fewest landing on any one of its ports. Otherwise it's all of them.
pub fn parallel_conductors_between(from: &str, to: &str, port_type: &str, view: DiagramView<'_>, passes_through: fn(&DiagramNode) -> bool) -> u32 {
	if from.is_empty() || to.is_empty() || from == to {
		return 1;
	}
	let separately_fed = (port_type == "DC+")
		.then(|| [from, to].into_iter().find(|id| node_with_id(view, id).is_some_and(|node| component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor.is_some_and(|distributor| distributor.separate_feeds.is_some()))))
		.flatten();

	let mut runs: Vec<(Option<&str>, u32)> = Vec::new();
	let at_from = wires_at_node(view.wires, from);
	for wire in &at_from {
		let joins = (wire.source_node_id == from && wire.target_node_id == to) || (wire.source_node_id == to && wire.target_node_id == from);
		if joins && is_on_type(wire, port_type, view) {
			runs.push((separately_fed.and_then(|node| port_on(wire, node)), conductors_in(wire)));
		}
	}

	let mut seen: HashSet<&str> = HashSet::new();
	let mut between: Vec<&str> = Vec::new();
	for wire in &at_from {
		for id in [wire.source_node_id.as_str(), wire.target_node_id.as_str()] {
			if seen.insert(id) && node_with_id(view, id).is_some_and(passes_through) {
				between.push(id);
			}
		}
	}

	for id in between {
		let mut towards_from = 0u32;
		let mut towards_to = 0u32;
		let mut on_fed_ports: Vec<(&str, u32)> = Vec::new();
		for wire in wires_at_node(view.wires, id) {
			if !is_on_type(wire, port_type, view) {
				continue;
			}
			let conductors = conductors_in(wire);
			let far = far_node_id(wire, id);
			if far == from {
				towards_from = towards_from.wrapping_add(conductors);
			}
			if far == to {
				towards_to = towards_to.wrapping_add(conductors);
			}
			if let Some(port) = separately_fed.and_then(|node| port_on(wire, node)) {
				match on_fed_ports.iter_mut().find(|(known, _)| *known == port) {
					Some((_, count)) => *count = count.wrapping_add(conductors),
					None => on_fed_ports.push((port, conductors)),
				}
			}
		}
		if towards_from == 0 || towards_to == 0 {
			continue;
		}
		if on_fed_ports.is_empty() {
			runs.push((None, towards_from.min(towards_to)));
		} else {
			let far_side = if separately_fed == Some(from) { towards_to } else { towards_from };
			runs.extend(on_fed_ports.into_iter().map(|(port, count)| (Some(port), count.min(far_side).max(1))));
		}
	}

	if separately_fed.is_some() {
		let mut by_port: BTreeMap<&str, u32> = BTreeMap::new();
		for (port, count) in runs {
			let total = by_port.entry(port.unwrap_or("")).or_default();
			*total = total.wrapping_add(count);
		}
		by_port.into_values().min().unwrap_or(1).max(1)
	} else {
		runs.into_iter().fold(0u32, |total, (_, count)| total.wrapping_add(count)).max(1)
	}
}

fn is_individual_protection(node: &DiagramNode) -> bool {
	is_inline_fuse_node(node) || key_capabilities(node).is_inline_fuse
}

/// How many conductors a fuse is one of: the most parallel run between the two nodes either side of it, on a DC rail.
fn parallel_run_through(fuse: &DiagramNode, view: DiagramView<'_>) -> Option<u32> {
	if !is_individual_protection(fuse) {
		return None;
	}
	let mut by_type: Vec<(&str, Vec<&Wire>)> = Vec::new();
	for wire in view.wires.iter().filter(|wire| is_on_node(wire, &fuse.id)) {
		let Some(own) = end_on_node(fuse, wire).filter(EndType::is_dc_rail) else { continue };
		let own_type = own.port_type.unwrap_or("");
		let far = node_with_id(view, far_node_id(wire, &fuse.id)).and_then(|node| end_on_node(node, wire));
		if far.is_some_and(|far| !far.is(own_type)) {
			continue;
		}
		match by_type.iter_mut().find(|(port_type, _)| *port_type == own_type) {
			Some((_, wires)) => wires.push(wire),
			None => by_type.push((own_type, vec![wire])),
		}
	}
	for (port_type, wires) in by_type {
		let mut far_ids: Vec<&str> = Vec::new();
		for wire in wires {
			let far = far_node_id(wire, &fuse.id);
			if !far_ids.contains(&far) {
				far_ids.push(far);
			}
		}
		if let [from, to] = far_ids[..] {
			let conductors = parallel_conductors_between(from, to, port_type, view, is_individual_protection);
			if conductors > 1 {
				return Some(conductors);
			}
		}
	}
	None
}

/// A fuse on one of several parallel conductors takes its share of what the whole run would need.
pub fn size_per_conductor_fuse(fuse: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	let conductors = parallel_run_through(fuse, sizing.view)?;
	let whole_run = size_from_devices(fuse, sizing)?;
	let aggregate = whole_run.suggested_rating;
	if aggregate <= 0.0 {
		return None;
	}
	let share = aggregate / f64::from(conductors);
	let pick = family_pick(share, fuse, sizing.standard);
	let aggregate_text = number_to_string(aggregate);
	let mut breakdown = whole_run.source_breakdown.unwrap_or_default();
	breakdown.push(format!("Parallel conductor fuse: {aggregate_text}A aggregate OCPD ÷ {conductors} parallel conductors = {}A minimum per fuse", to_fixed(share, 1)));
	breakdown.push(PER_CONDUCTOR_NOTE.to_string());
	Some(FuseSuggestion {
		fuse_node_id: fuse.id.clone(),
		suggested_rating: pick.rating,
		based_on_device: format!("{} — per-conductor fuse ({aggregate_text}A ÷ {conductors})", whole_run.based_on_device),
		based_on_current: share,
		multiplier: Some(1.0),
		multiplier_label: Some("parallel conductor share".to_string()),
		source_breakdown: Some(breakdown),
		comparison: whole_run.comparison,
		family_cap_exceeded: pick.exceeded.then_some(true),
		family_max: pick.exceeded.then_some(pick.family_max),
	})
}
