//! How rules ask whether something stands between two nodes. Paths go by what the wires carry, judged at both ends.

use std::collections::BTreeSet;

use crate::diagram::{DiagramNode, DistributorFuse, PortRole, Wire};
use crate::diagram_cache::{has_port_type, other_end};
use crate::property_values::extract_leading_number;
use crate::sizing::netlist::{EndType, find_path, find_path_avoiding};
use crate::spec::component_spec;
use crate::switch_topology::switch_path_exists;
use crate::tables::component_spec::Protects;
use crate::validation::Context;
use crate::validation::facts::NodeFacts;

pub type Carries = fn(&EndType) -> bool;

pub fn dc_positive(end: &EndType) -> bool {
	end.is("DC+")
}

pub fn dc_negative(end: &EndType) -> bool {
	end.is("DC-")
}

pub fn dc_rail(end: &EndType) -> bool {
	end.is_either("DC+", "DC-")
}

pub fn dc_or_pv_positive(end: &EndType) -> bool {
	end.is_either("DC+", "PV+")
}

pub fn pv_positive_side(end: &EndType) -> bool {
	end.is_either("DC+", "PV+") || end.is("OPEN")
}

pub fn pv_negative_side(end: &EndType) -> bool {
	end.is_either("DC-", "PV-") || end.is("OPEN")
}

pub fn pv_or_dc(end: &EndType) -> bool {
	end.is_either("PV+", "PV-") || end.is_either("DC+", "DC-") || end.is("OPEN")
}

pub fn ac_line(end: &EndType) -> bool {
	end.is_ac_line()
}

pub fn neutral(end: &EndType) -> bool {
	end.is("N")
}

pub fn ac_line_neutral_or_earth(end: &EndType) -> bool {
	end.is_ac_line() || end.is("N") || end.is("PE")
}

/// Whether wires of this kind join two nodes. A node reaches itself.
pub fn reaches(context: &Context, from: &str, to: &str, carries: Carries) -> bool {
	find_path(from, to, context.view(), carries).is_some()
}

/// Ids of the nodes that pass, other than the two ends.
fn ids_except_ends(context: &Context, from: &str, to: &str, test: fn(&NodeFacts) -> bool) -> BTreeSet<String> {
	context.nodes.iter().filter(|node| node.id != from && node.id != to && test(context.facts(node))).map(|node| node.id.clone()).collect()
}

/// Whether two nodes are joined, and every way between them goes through a node that passes.
pub fn every_way_through(context: &Context, from: &str, to: &str, carries: Carries, test: fn(&NodeFacts) -> bool) -> bool {
	if !reaches(context, from, to, carries) {
		return false;
	}
	let avoid = ids_except_ends(context, from, to, test);
	find_path_avoiding(from, to, context.view(), Some(carries), Some(&avoid)).is_none()
}

/// Whether wires of this kind join two nodes without entering any of the nodes to avoid.
pub fn reaches_avoiding(context: &Context, from: &str, to: &str, carries: Carries, avoid: &BTreeSet<String>) -> bool {
	find_path_avoiding(from, to, context.view(), Some(carries), Some(avoid)).is_some()
}

/// A protection device that isn't only an isolator.
pub fn protects_overcurrent(facts: &NodeFacts) -> bool {
	facts.is_protection_device && !facts.is_isolation_switch
}

/// Whether a source-side distributor's output stud feeds this part through a slot with a rating. The slot says so by being
/// wired to the part or naming it in its group.
fn fused_slot_feeds(distributor: &DiagramNode, port_id: &str, part_id: &str) -> bool {
	let Some(port) = distributor.port(port_id) else { return false };
	if !has_port_type(port, "DC+") || port.role != Some(PortRole::Out) {
		return false;
	}
	let spec = component_spec(distributor.data.component_id.as_deref().unwrap_or(""));
	if !spec.distributor.is_some_and(|distributor| distributor.protects == Protects::Ways && distributor.source_side) {
		return false;
	}
	let serves_part = |fuse: &DistributorFuse| {
		fuse.connected_node_id.as_deref() == Some(part_id)
			|| fuse.extra.get("groupedNodeIds").and_then(|group| group.as_array()).is_some_and(|group| group.iter().any(|id| id.as_str() == Some(part_id)))
	};
	distributor.data.fuses.iter().any(|fuse| serves_part(fuse) && fuse.amp.as_deref().and_then(extract_leading_number).is_some_and(|amps| amps > 0.0))
}

/// Whether `part`'s DC+ wires toward `node_id`, carried on through isolators, all land on a distributor's fused slot for
/// this part. At least one must, and a wire landing anywhere else fails the question.
pub fn on_fused_slot(context: &Context, part_id: &str, node_id: &str) -> bool {
	dc_wires_all_land(context, part_id, node_id, |_, _| false)
}

/// `on_fused_slot` where an inline fuse is as good a place to land.
pub fn on_fused_slot_or_inline_fuse(context: &Context, part_id: &str, node_id: &str) -> bool {
	dc_wires_all_land(context, part_id, node_id, |_, facts| facts.is_dc_fuse_or_breaker && facts.is_inline_fuse)
}

fn dc_wires_all_land(context: &Context, part_id: &str, node_id: &str, also: fn(&DiagramNode, &NodeFacts) -> bool) -> bool {
	let Some(part) = context.node(part_id) else { return false };
	let mut visited: BTreeSet<&str> = BTreeSet::from([part.id.as_str()]);
	let mut through_isolators: std::collections::VecDeque<(&DiagramNode, &str)> = Default::default();
	let mut found_slot = false;
	for wire in context.wires {
		let Some(far) = other_end(wire, part_id) else { continue };
		if far.node_id != node_id || !part.port(far.own_port_id).is_some_and(|port| has_port_type(port, "DC+")) {
			continue;
		}
		let Some(next) = context.node(node_id) else { continue };
		if context.facts(next).is_isolation_switch {
			if next.port(far.port_id).is_some_and(|port| has_port_type(port, "DC+")) {
				visited.insert(next.id.as_str());
				through_isolators.push_back((next, far.port_id));
			}
		} else {
			found_slot = true;
			if !also(next, context.facts(next)) && !fused_slot_feeds(next, far.port_id, part_id) {
				return false;
			}
		}
	}
	while let Some((isolator, entry_port)) = through_isolators.pop_front() {
		for wire in context.wires {
			let Some(far) = other_end(wire, &isolator.id) else { continue };
			let leaves_on_dc = isolator.port(far.own_port_id).is_some_and(|port| has_port_type(port, "DC+"));
			if visited.contains(far.node_id) || !leaves_on_dc || !switch_path_exists(isolator, entry_port, far.own_port_id) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			if context.facts(next).is_isolation_switch && next.port(far.port_id).is_some_and(|port| has_port_type(port, "DC+")) {
				visited.insert(next.id.as_str());
				through_isolators.push_back((next, far.port_id));
			} else {
				found_slot = true;
				if !also(next, context.facts(next)) && !fused_slot_feeds(next, far.port_id, part_id) {
					return false;
				}
			}
		}
	}
	found_slot
}

/// Whether two nodes are joined on DC+, and each DC+ wire leaving `from` is on a fused slot or leads to `to` only through
/// overcurrent protection.
pub fn dc_branches_protected(context: &Context, from: &str, to: &str) -> bool {
	if !reaches(context, from, to, dc_positive) {
		return false;
	}
	let mut avoid = ids_except_ends(context, from, to, protects_overcurrent);
	avoid.insert(from.to_string());
	for wire in context.wires {
		let Some(far) = other_end(wire, from) else { continue };
		if !wire_carries(context, wire, dc_positive) || on_fused_slot(context, from, far.node_id) {
			continue;
		}
		if far.node_id == to {
			return false;
		}
		if !avoid.contains(far.node_id) && find_path_avoiding(far.node_id, to, context.view(), Some(dc_positive), Some(&avoid)).is_some() {
			return false;
		}
	}
	true
}

/// Whether both ends of a wire are of this kind.
pub fn wire_carries(context: &Context, wire: &Wire, carries: Carries) -> bool {
	matches!(crate::sizing::netlist::wire_ends(context.nodes, wire), (Some(source), Some(target)) if carries(&source) && carries(&target))
}
