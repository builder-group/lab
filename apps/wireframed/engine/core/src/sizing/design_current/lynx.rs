//! Cables on a Lynx-style source-side board's own bus: they carry what the main battery cable does.

use std::collections::{BTreeSet, VecDeque};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, PortRole, Wire};
use crate::jsinterop::{number_to_string, to_fixed};
use crate::sizing::cable_demand::DemandKind;
use crate::sizing::design_current::{BufferedDemand, DesignCurrent, DesignInputs, contribution_lines, far_node_id, find_node, is_source_side_distributor, labels_of_kind, powered_wires_at, reaches_battery_from, rounded};
use crate::sizing::netlist::is_lynx_power_in;
use crate::spec::component_spec;
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};
use crate::wire_sizing::cable::CurrentSource;

const MOST_NODES_TO_BATTERY: usize = 20;

fn is_bus(node: &DiagramNode) -> bool {
	key_capabilities(node).is_busbar || is_source_side_distributor(node)
}

fn has_inline_protection(node: &DiagramNode) -> bool {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).protection.is_some_and(|protection| protection.inline == Some(true))
}

fn passes_towards_battery(node: &DiagramNode) -> bool {
	has_inline_protection(node) || is_sizing_pass_through(node) || is_shunt(node) || is_lynx_power_in(node)
}

/// The bar on a source-side board's far side, as long as it isn't itself a board.
fn bus_beyond_board<'a>(source: &'a DiagramNode, target: &'a DiagramNode) -> Option<(&'a DiagramNode, &'a DiagramNode)> {
	let board = [source, target].into_iter().find(|node| is_source_side_distributor(node))?;
	let bar = if board.id == source.id { target } else { source };
	(key_capabilities(bar).is_busbar && !is_source_side_distributor(bar) && !node_capabilities(bar).is_fuse_box).then_some((board, bar))
}

/// Whether a wire is part of a Lynx's trunk: power-in to a source-side board, between two Lynx distributors, or on the DC+ between
/// a source-side board and a busbar that goes back to a battery.
pub(super) fn is_lynx_trunk(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> bool {
	let (Some(source), Some(target)) = (find_node(inputs.view, &wire.source_node_id), find_node(inputs.view, &wire.target_node_id)) else { return false };
	if (is_lynx_power_in(source) && is_source_side_distributor(target)) || (is_lynx_power_in(target) && is_source_side_distributor(source)) {
		return true;
	}
	const LYNX_DISTRIBUTOR: &str = "victron-lynx-distributor";
	if source.data.component_id.as_deref() == Some(LYNX_DISTRIBUTOR) && target.data.component_id.as_deref() == Some(LYNX_DISTRIBUTOR) {
		return true;
	}
	if inputs.view.wires.is_empty() || !inputs.has_end(wire, "DC+") {
		return false;
	}
	let Some((_, bar)) = bus_beyond_board(source, target) else { return false };
	reaches_battery_from(&bar.id, "DC+", wire, inputs.view, inputs.netlist, false)
}

/// The battery reached first going out from a node, leaving out a board.
fn battery_behind<'a>(start: &'a str, board: &'a str, inputs: &DesignInputs<'_, 'a>) -> Option<&'a DiagramNode> {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::from([board]);
	let mut queued: VecDeque<&str> = VecDeque::from([start]);
	while let Some(node_id) = queued.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if key_capabilities(node).is_battery {
			return Some(node);
		}
		if !is_bus(node) && !passes_towards_battery(node) {
			continue;
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if !inputs.has_end(other, "DC+") {
				continue;
			}
			let next = far_node_id(other, node_id);
			if !seen.contains(next) {
				queued.push_back(next);
			}
		}
		if seen.len() > MOST_NODES_TO_BATTERY {
			return None;
		}
	}
	None
}

/// A cable that carries the whole bank's current between a Lynx and its neighbour.
pub(super) fn lynx_trunk(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	if !is_lynx_trunk(wire, inputs) {
		return None;
	}
	let buffers = &inputs.buffers;
	let source = find_node(inputs.view, &wire.source_node_id);
	let target = find_node(inputs.view, &wire.target_node_id);
	if let (Some(source), Some(target)) = (source, target)
		&& inputs.has_end(wire, "DC+")
		&& let Some((board, bar)) = bus_beyond_board(source, target)
		&& let Some(battery) = battery_behind(&bar.id, &board.id, inputs)
	{
		let voltage = inputs.system_voltage();
		let demand = inputs.demand_at(battery, voltage, Some("DC+"));
		let buffered = BufferedDemand::of(&demand, buffers);
		if buffered.largest <= 0.0 {
			return None;
		}
		let governing = if buffered.from_sources >= buffered.from_loads { "sources" } else { "loads" };
		let current_a = buffered.largest.ceil();
		let mut detail = format!("Battery-side Lynx trunk ({}V): max({}A sources, {}A loads) = {}A {governing} (matches main battery cable)", number_to_string(voltage), rounded(buffered.from_sources), rounded(buffered.from_loads), number_to_string(current_a));
		let lines = contribution_lines(&demand, &buffered, buffers);
		if !lines.is_empty() {
			detail.push('\n');
			detail.push_str(&lines.join("\n"));
		}
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::BatteryMain });
	}
	let demand = inputs.demand_at(source?, inputs.voltage, Some("DC+"));
	let buffered = BufferedDemand::of(&demand, buffers);
	if buffered.largest <= 0.0 {
		return None;
	}
	let sources_govern = buffered.from_loads <= buffered.from_sources;
	let buffer = if sources_govern { format!("× {} continuous", to_fixed(buffers.continuous, 2)) } else { format!("× {} non-continuous", to_fixed(buffers.non_continuous, 2)) };
	let current_a = buffered.largest.ceil();
	let mut detail = format!(
		"Lynx trunk cable ({}V): max({}A sources, {}A loads) = {}A {} ({buffer}, matches main battery cable)",
		number_to_string(inputs.voltage),
		rounded(buffered.from_sources),
		rounded(buffered.from_loads),
		number_to_string(current_a),
		if sources_govern { "sources" } else { "loads" },
	);
	let kind = if sources_govern { DemandKind::Source } else { DemandKind::Load };
	if let Some(labels) = labels_of_kind(&demand, kind) {
		detail.push_str(&format!("\n{}: {labels}", if sources_govern { "Sources" } else { "Loads" }));
	}
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::BatteryMain })
}

fn is_negative_bus(node: &DiagramNode) -> bool {
	crate::simulation::classify::is_negative_busbar(node, &key_capabilities(node))
}

/// Whether a node is a source-side board and the wire leaves it by an out port.
fn leaves_board(node: &DiagramNode, port_id: &str) -> bool {
	is_source_side_distributor(node) && node.ports.iter().any(|port| port.id == port_id && port.role == Some(PortRole::Out))
}

fn is_negative_bar(node: &DiagramNode) -> bool {
	key_capabilities(node).is_busbar || is_negative_bus(node)
}

/// A DC- cable from a source-side board's out port to a bar: a branch, sized for what's on it.
pub(super) fn negative_trunk(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	if !inputs.has_both_ends(wire, "DC-") {
		return None;
	}
	let source = find_node(inputs.view, &wire.source_node_id)?;
	let target = find_node(inputs.view, &wire.target_node_id)?;
	let qualifies = (leaves_board(source, &wire.source_port_id) && is_negative_bar(target)) || (leaves_board(target, &wire.target_port_id) && is_negative_bar(source));
	if qualifies { inputs.branch(wire, None) } else { None }
}
