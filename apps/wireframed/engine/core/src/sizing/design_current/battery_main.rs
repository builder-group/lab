//! The DC+ cable from a battery to its first bus, however it's drawn, sized for everything the bus feeds or is charged by.

use std::collections::{BTreeSet, VecDeque};

use crate::capabilities::key_capabilities;
use crate::diagram::{DiagramNode, Wire};
use crate::jsinterop::{number_to_string, to_fixed};
use crate::sizing::cable_demand::DemandKind;
use crate::sizing::design_current::battery_links::legs_text;
use crate::sizing::design_current::lynx::is_lynx_trunk;
use crate::sizing::design_current::{DesignCurrent, DesignInputs, far_node_id, find_node, has_dc_positive_end, has_inline_protection, is_source_side_distributor, labels_of_kind, powered_wires_at, rounded};
use crate::sizing::netlist::{WireProtection, is_lynx_power_in};
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};
use crate::wire_sizing::cable::CurrentSource;

const MOST_NODES_LOOKING_AROUND: usize = 15;
const MOST_NODES_TO_BATTERY: usize = 20;
const MOST_NODES_TO_BUS: usize = 20;
const MOST_NODES_BEYOND_BUS: usize = 40;

fn is_battery(node: &DiagramNode) -> bool {
	key_capabilities(node).is_battery
}

fn is_bus(node: &DiagramNode) -> bool {
	key_capabilities(node).is_busbar || is_source_side_distributor(node)
}

fn is_inline_part(node: &DiagramNode) -> bool {
	has_inline_protection(node) || is_sizing_pass_through(node) || is_shunt(node) || is_lynx_power_in(node)
}

/// What's on one side of a wire: going out along DC+ through inline parts, the last battery met, and whether a bus was.
fn what_is_behind<'a>(start: &'a str, other_end: &'a str, inputs: &DesignInputs<'_, 'a>) -> (Option<&'a DiagramNode>, bool) {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::from([other_end]);
	let mut to_visit: VecDeque<&str> = VecDeque::from([start]);
	let (mut battery, mut has_bus) = (None, false);
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if is_battery(node) {
			battery = Some(node);
			continue;
		}
		if is_bus(node) {
			has_bus = true;
			continue;
		}
		if !is_inline_part(node) {
			continue;
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if has_dc_positive_end(view.nodes, other) {
				let next = far_node_id(other, node_id);
				if !seen.contains(next) {
					to_visit.push_back(next);
				}
			}
		}
		if seen.len() > MOST_NODES_LOOKING_AROUND {
			break;
		}
	}
	(battery, has_bus)
}

/// The first battery going out along DC+ from a node, through buses and inline parts.
fn battery_from<'a>(start: &'a str, other_end: &'a str, inputs: &DesignInputs<'_, 'a>) -> Option<&'a DiagramNode> {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::from([other_end]);
	let mut to_visit: VecDeque<&str> = VecDeque::from([start]);
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if is_battery(node) {
			return Some(node);
		}
		if !is_bus(node) && !is_inline_part(node) {
			continue;
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if has_dc_positive_end(view.nodes, other) {
				let next = far_node_id(other, node_id);
				if !seen.contains(next) {
					to_visit.push_back(next);
				}
			}
		}
		if seen.len() > MOST_NODES_TO_BATTERY {
			return None;
		}
	}
	None
}

/// The last bus met going out from a node along wires with DC+ at both ends, past inline parts and other buses, not using this wire.
fn last_bus_from<'a>(start: &'a str, other_end: &'a str, wire: &Wire, inputs: &DesignInputs<'_, 'a>) -> Option<&'a DiagramNode> {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::from([other_end]);
	let mut to_visit: VecDeque<&str> = VecDeque::from([start]);
	let mut bus = None;
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if is_battery(node) {
			continue;
		}
		if is_bus(node) {
			bus = Some(node);
		} else if !is_inline_part(node) {
			continue;
		}
		for other in view.wires {
			if other.id != wire.id && (other.source_node_id == node_id || other.target_node_id == node_id) && inputs.has_both_ends(other, "DC+") {
				let next = far_node_id(other, node_id);
				if !seen.contains(next) {
					to_visit.push_back(next);
				}
			}
		}
		if seen.len() > MOST_NODES_TO_BUS {
			break;
		}
	}
	bus
}

/// Whether a bus has a battery behind it by some other wire than this. Anything on the way that isn't a bus or an inline part
/// settles it as no, even after a battery, and so does a search that runs long.
fn bus_has_battery_elsewhere<'a>(bus: &'a DiagramNode, wire: &Wire, inputs: &DesignInputs<'_, 'a>) -> bool {
	let view = inputs.view;
	let mut seen: BTreeSet<&'a str> = BTreeSet::from([bus.id.as_str()]);
	let mut to_visit: VecDeque<&'a str> = VecDeque::new();
	let spread = |node_id: &str, seen: &mut BTreeSet<&'a str>, to_visit: &mut VecDeque<&'a str>| {
		for other in view.wires {
			if other.id != wire.id && (other.source_node_id == node_id || other.target_node_id == node_id) && inputs.has_both_ends(other, "DC+") {
				let next = far_node_id(other, node_id);
				if seen.insert(next) {
					to_visit.push_back(next);
				}
			}
		}
	};
	spread(&bus.id, &mut seen, &mut to_visit);
	let mut has_battery = false;
	while let Some(node_id) = to_visit.pop_front() {
		let Some(node) = find_node(view, node_id) else { return false };
		if is_battery(node) {
			has_battery = true;
			continue;
		}
		if !is_inline_part(node) && !is_bus(node) {
			return false;
		}
		spread(node_id, &mut seen, &mut to_visit);
		if seen.len() > MOST_NODES_BEYOND_BUS {
			return false;
		}
	}
	has_battery
}

/// The battery whose main cable a wire is. It has to be DC+, between batteries, buses and inline parts, with a battery found from one end and a bus from one.
fn battery_of_main_cable<'a>(wire: &'a Wire, inputs: &DesignInputs<'_, 'a>) -> Option<&'a DiagramNode> {
	let view = inputs.view;
	let source = find_node(view, &wire.source_node_id)?;
	let target = find_node(view, &wire.target_node_id)?;
	if !has_dc_positive_end(view.nodes, wire) {
		return None;
	}
	let takes_part = |node: &DiagramNode| is_battery(node) || is_bus(node) || is_inline_part(node);
	if !takes_part(source) || !takes_part(target) {
		return None;
	}
	if is_battery(source) && (is_bus(target) || is_lynx_power_in(target)) {
		return Some(source);
	}
	if is_battery(target) && (is_bus(source) || is_lynx_power_in(source)) {
		return Some(target);
	}
	let (source_id, target_id) = (wire.source_node_id.as_str(), wire.target_node_id.as_str());
	let (behind_source, source_has_bus) = what_is_behind(source_id, target_id, inputs);
	let (behind_target, target_has_bus) = what_is_behind(target_id, source_id, inputs);
	let battery = if is_battery(source) {
		Some(source)
	} else if is_battery(target) {
		Some(target)
	} else {
		behind_source.or(behind_target)
	};
	let bus_in_reach = is_bus(source) || is_bus(target) || source_has_bus || target_has_bus;
	if !bus_in_reach {
		return None;
	}
	if battery.is_some() {
		return battery;
	}
	if is_bus(source) && is_bus(target) {
		let found = battery_from(source_id, target_id, inputs);
		return battery_from(target_id, source_id, inputs).and(found);
	}
	let bus = if is_bus(source) {
		Some(source)
	} else if is_bus(target) {
		Some(target)
	} else {
		None
	};
	if let Some(bus) = bus {
		let other = if bus.id == source.id { target } else { source };
		if is_inline_part(other) {
			let other_side_has_bus = if other.id == source.id { source_has_bus } else { target_has_bus };
			if !other_side_has_bus || !bus_has_battery_elsewhere(bus, wire, inputs) {
				return None;
			}
			return battery_from(&bus.id, &other.id, inputs);
		}
		return None;
	}
	if !is_inline_part(source) || !is_inline_part(target) || !source_has_bus || !target_has_bus {
		return None;
	}
	let from_source = battery_from(source_id, target_id, inputs);
	let from_target = battery_from(target_id, source_id, inputs);
	let bus_elsewhere = |bus: Option<&DiagramNode>| bus.is_some_and(|bus| bus_has_battery_elsewhere(bus, wire, inputs));
	if !bus_elsewhere(last_bus_from(source_id, target_id, wire, inputs)) && !bus_elsewhere(last_bus_from(target_id, source_id, wire, inputs)) {
		return None;
	}
	from_source.or(from_target)
}

pub(super) fn battery_main<'a>(wire: &'a Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, 'a>) -> Option<DesignCurrent> {
	let battery = battery_of_main_cable(wire, inputs)?;
	let buffers = &inputs.buffers;
	let voltage = inputs.system_voltage();
	let demand = inputs.demand_at(battery, voltage, Some("DC+"));
	let is_trunk = is_lynx_trunk(wire, inputs);
	let legs = if is_trunk { 1 } else { inputs.parallel_conductors(wire) };
	let shared_by = if legs < 2 {
		1
	} else if buffers.parallel_legs_n_minus_one {
		legs - 1
	} else {
		legs
	};
	let shared_by = f64::from(shared_by);
	let from_sources = if is_trunk { demand.sources } else { demand.sources * buffers.continuous } / shared_by;
	let from_loads = if is_trunk { demand.loads } else { demand.loads * buffers.non_continuous } / shared_by;
	let largest = from_sources.max(from_loads);
	if largest <= 0.0 {
		return None;
	}
	let sources_govern = from_sources >= from_loads;
	let buffer = if is_trunk {
		"aggregate trunk current".to_string()
	} else if sources_govern {
		format!("× {} continuous", to_fixed(buffers.continuous, 2))
	} else {
		format!("× {} non-continuous", to_fixed(buffers.non_continuous, 2))
	};
	let legs_note = legs_text(buffers, legs, shared_by);
	let mut lines: Vec<String> = Vec::new();
	let line = |heading: &str, labels: String, amount: f64, buffer: f64, sized: f64| {
		if is_trunk {
			format!("{heading}: {labels} = {}A", rounded(amount))
		} else {
			format!("{heading}: {labels} = {}A × {}{legs_note} = {}A", rounded(amount), to_fixed(buffer, 2), rounded(sized))
		}
	};
	if let Some(labels) = labels_of_kind(&demand, DemandKind::Source) {
		lines.push(line("Sources", labels, demand.sources, buffers.continuous, from_sources));
	}
	if let Some(labels) = labels_of_kind(&demand, DemandKind::Load) {
		lines.push(line("Loads", labels, demand.loads, buffers.non_continuous, from_loads));
	}
	let current_a = largest.ceil();
	let mut detail = format!(
		"Battery main cable ({}V): max({}A sources, {}A loads) = {}A {} ({buffer}{legs_note})",
		number_to_string(voltage),
		rounded(from_sources),
		rounded(from_loads),
		number_to_string(current_a),
		if sources_govern { "sources" } else { "loads" },
	);
	if !lines.is_empty() {
		detail.push('\n');
		detail.push_str(&lines.join("\n"));
	}
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: protection.rating, detail, source: CurrentSource::BatteryMain })
}
