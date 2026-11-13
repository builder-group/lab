//! How many conductors a cable shares the current with: the other cables from the same busbar to other batteries, or from the same
//! port of a shunt or fuse to other batteries.

use std::cell::OnceCell;
use std::collections::BTreeSet;

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::DiagramView;
use crate::sizing::design_current::{far_node_id, find_node, has_inline_protection, is_source_side_distributor};
use crate::sizing::netlist::{EndType, Netlist, end_type, is_lynx_power_in, wire_ends};
use crate::vehicle_side::{is_shunt, is_sizing_pass_through, vehicle_batteries};

/// Fewest conductors that count as running in parallel.
const FEWEST_IN_A_RUN: usize = 2;
/// How far a search for a battery or a bar goes, in nodes.
const MOST_HOPS: usize = 3;

struct Search<'q, 'a> {
	view: DiagramView<'a>,
	vehicle: OnceCell<BTreeSet<String>>,
	netlist: &'q Netlist<'a>,
}

fn is_common_point(node: &DiagramNode) -> bool {
	!node_capabilities(node).is_fuse_box && (key_capabilities(node).is_busbar || is_source_side_distributor(node) || is_lynx_power_in(node))
}

fn is_inline_part(node: &DiagramNode) -> bool {
	is_shunt(node) || has_inline_protection(node)
}

fn is_passed_through(node: &DiagramNode) -> bool {
	has_inline_protection(node) || is_sizing_pass_through(node)
}

fn end_on<'n>(node: &'n DiagramNode, wire: &Wire) -> Option<EndType<'n>> {
	let port_id = if wire.source_node_id == node.id { &wire.source_port_id } else { &wire.target_port_id };
	end_type(std::slice::from_ref(node), &node.id, port_id)
}

impl<'a> Search<'_, 'a> {
	fn is_house_battery(&self, node: &DiagramNode) -> bool {
		let capabilities = key_capabilities(node);
		capabilities.is_battery && !capabilities.is_starter_battery && !self.vehicle.get_or_init(|| vehicle_batteries(self.view)).contains(node.id.as_str())
	}

	fn node(&self, id: &str) -> Option<&'a DiagramNode> {
		find_node(self.view, id)
	}

	/// The hub of a run of conductors a wire is in: the common point it leaves for a battery, with how many there are.
	fn run_of(&self, wire: &Wire, source: &'a DiagramNode, target: &'a DiagramNode) -> Option<(&'a DiagramNode, usize)> {
		let house = |node: &DiagramNode| self.is_house_battery(node);
		let (hub, battery, by_port) = if house(source) && is_common_point(target) {
			(target, source, false)
		} else if house(target) && is_common_point(source) {
			(source, target, false)
		} else if house(source) && is_inline_part(target) {
			(target, source, true)
		} else if house(target) && is_inline_part(source) {
			(source, target, true)
		} else {
			return None;
		};
		let own_port = if wire.source_node_id == hub.id { &wire.source_port_id } else { &wire.target_port_id };
		let own_end = if by_port { end_on(hub, wire) } else { None };
		if by_port && (own_port.is_empty() || own_end.is_some_and(|end| !end.is_either("DC+", "DC-"))) {
			return None;
		}
		let mut far_ids: BTreeSet<&str> = BTreeSet::new();
		let mut first_to_battery = false;
		for other in self.view.wires {
			let (far_id, port) = if other.source_node_id == hub.id {
				(&other.target_node_id, &other.source_port_id)
			} else if other.target_node_id == hub.id {
				(&other.source_node_id, &other.target_port_id)
			} else {
				continue;
			};
			if by_port && port != own_port {
				continue;
			}
			let Some(far) = self.node(far_id).filter(|far| house(far)) else { continue };
			if let Some(own_end) = own_end {
				if end_on(far, other).is_some_and(|end| end != own_end) || end_on(hub, other).is_some_and(|end| end != own_end) {
					continue;
				}
			}
			if far_ids.insert(far_id) && other.id == wire.id && far_id == &battery.id {
				first_to_battery = true;
			}
		}
		(far_ids.len() >= FEWEST_IN_A_RUN && first_to_battery).then_some((hub, far_ids.len()))
	}

	/// Going out from a node, away from another, through inline parts only: the first node that `wanted` picks out.
	fn along_inline_parts(&self, start: &'a str, away_from: &'a str, wire: &Wire, wanted: &dyn Fn(&DiagramNode) -> bool) -> Option<&'a DiagramNode> {
		let mut seen: BTreeSet<&str> = BTreeSet::from([away_from]);
		let mut next = Some(start);
		for _ in 0..MOST_HOPS {
			let id = next?;
			if !seen.insert(id) {
				return None;
			}
			let node = self.node(id)?;
			if wanted(node) {
				return Some(node);
			}
			if is_common_point(node) || !is_passed_through(node) {
				return None;
			}
			next = self.view.wires.iter().filter(|other| other.id != wire.id).filter(|other| other.source_node_id == id || other.target_node_id == id).map(|other| far_node_id(other, id)).find(|far| !seen.contains(far));
		}
		None
	}

	/// A common point one wire from a battery, or further along through an inline part.
	fn common_point_near(&self, start: &'a str, wire: &Wire) -> Option<&'a DiagramNode> {
		for other in self.view.wires {
			if other.id == wire.id || (other.source_node_id != start && other.target_node_id != start) {
				continue;
			}
			let far_id = far_node_id(other, start);
			let Some(far) = self.node(far_id) else { continue };
			if is_common_point(far) {
				return Some(far);
			}
			if !is_passed_through(far) {
				continue;
			}
			if let Some(found) = self.along_inline_parts(far_id, start, wire, &is_common_point) {
				return Some(found);
			}
		}
		None
	}

	/// The common point at the near end of a battery cable, whichever way the cable's drawn.
	fn hub_of_battery_cable(&self, wire: &'a Wire, source: &'a DiagramNode, target: &'a DiagramNode) -> Option<&'a DiagramNode> {
		let house = |node: &DiagramNode| self.is_house_battery(node);
		for (near, far) in [(source, target), (target, source)] {
			let hub = self.along_inline_parts(&far.id, &near.id, wire, &is_common_point);
			if hub.is_some() && self.along_inline_parts(&near.id, &far.id, wire, &house).is_some() {
				return hub;
			}
		}
		if !house(source) || !house(target) {
			return None;
		}
		let (Some(source_end), Some(target_end)) = wire_ends(self.netlist.nodes, wire) else { return None };
		if source_end != target_end || !source_end.is_either("DC+", "DC-") {
			return None;
		}
		self.common_point_near(&source.id, wire).or_else(|| self.common_point_near(&target.id, wire))
	}

	/// The batteries that come together at a common point and the points tied to it by direct links, directly or through one inline
	/// part, on one pole.
	fn batteries_at(&self, wire: &Wire, hub: &'a DiagramNode) -> usize {
		let wires = self.view.wires;
		let mut common: BTreeSet<&str> = BTreeSet::from([hub.id.as_str()]);
		loop {
			let mut grew = false;
			for link in wires.iter().filter(|link| link.connection_type.as_deref() == Some("direct")) {
				let source_in = common.contains(link.source_node_id.as_str());
				let target_in = common.contains(link.target_node_id.as_str());
				if source_in == target_in {
					continue;
				}
				let other = if source_in { &link.target_node_id } else { &link.source_node_id };
				if self.node(other).is_some_and(is_common_point) {
					common.insert(other);
					grew = true;
				}
			}
			if !grew {
				break;
			}
		}
		let polarity = match wire_ends(self.netlist.nodes, wire) {
			(Some(source), Some(target)) if source == target && source.is_either("DC+", "DC-") => source.port_type,
			_ => None,
		};
		let mut batteries: BTreeSet<&str> = BTreeSet::new();
		for other in wires {
			let source_in = common.contains(other.source_node_id.as_str());
			if !source_in && !common.contains(other.target_node_id.as_str()) {
				continue;
			}
			let far_id = if source_in { &other.target_node_id } else { &other.source_node_id };
			if common.contains(far_id.as_str()) {
				continue;
			}
			if let Some(polarity) = polarity {
				let (source, target) = wire_ends(self.netlist.nodes, other);
				if let Some(own) = if source_in { source } else { target }
					&& own.port_type != Some(polarity)
				{
					continue;
				}
			}
			let Some(far) = self.node(far_id) else { continue };
			if self.is_house_battery(far) {
				batteries.insert(&far.id);
				continue;
			}
			if is_common_point(far) || !is_passed_through(far) {
				continue;
			}
			let beyond = wires.iter().filter(|beyond| beyond.id != other.id && (beyond.source_node_id == far.id || beyond.target_node_id == far.id)).find_map(|beyond| self.node(far_node_id(beyond, &far.id)).filter(|node| self.is_house_battery(node)));
			if let Some(battery) = beyond {
				batteries.insert(&battery.id);
			}
		}
		batteries.len().max(1)
	}
}

/// How many conductors a wire shares its current with, itself included, when it's one of a bank's cables.
pub fn parallel_conductors<'a>(wire: &'a Wire, netlist: &Netlist<'a>) -> u32 {
	let view = netlist.view();
	let (Some(source), Some(target)) = (find_node(view, &wire.source_node_id), find_node(view, &wire.target_node_id)) else { return 1 };
	let search = Search { view, vehicle: OnceCell::new(), netlist };
	let hub = match search.run_of(wire, source, target) {
		Some((hub, count)) if !is_common_point(hub) => return count as u32,
		Some((hub, _)) => Some(hub),
		None => search.hub_of_battery_cable(wire, source, target),
	};
	hub.map_or(1, |hub| search.batteries_at(wire, hub) as u32)
}
