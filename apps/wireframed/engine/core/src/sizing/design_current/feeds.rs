//! DC+ wires feeding part of a system: what they feed, or the fuse they answer to.

use std::collections::{BTreeSet, HashSet, VecDeque};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram_cache::has_port_type;
use crate::property_registry::concept_number;
use crate::simulation::ratings::{is_acdc_charger, is_charge_controller_like, is_dcdc, is_inverter};
use crate::sizing::cable_demand::{DeviceFigures, nonzero};
use crate::sizing::design_current::dc_negative::{has_dc_rail_end, inverter_current};
use crate::sizing::design_current::powered_wires_at;
use crate::sizing::netlist::is_lynx_power_in;
use crate::sizing::design_current::{far_node_id, rounded};
use crate::sizing::netlist::Netlist;
use crate::sizing::walk::{WalkLimits, WalkOptions, WalkStart, walk};
use crate::wire_sizing::device_current::stated_board_rating;
use crate::tables::archetypes::Archetype;
use crate::auto_fuse_sizing::reaches_a_device;
use crate::diagram::{DiagramNode, Port, PortRole, Wire};
use crate::jsinterop::{math_round, number_to_string, to_fixed};
use crate::sizing::cable_demand::{CONVERTER_EFFICIENCY, DemandKind, DemandQuery as BeyondQuery, demand_beyond, device_label, fuse_box_own_draw, wires_at_with_dc_positive_out};
use crate::sizing::demand::{CurrentReading, DemandQuery, SWITCH_POSITION_BUDGET, demand_from};
use crate::sizing::design_current::{current_of_other, selector_reach};
use crate::spec::component_spec;
use crate::simulation::ratings::dcdc_volts;
use crate::simulation::spec_facts::is_protection_device;
use crate::sizing::cable_demand::{converted_current, feeds_devices, powered_switch_panel};
use crate::sizing::design_current::{DesignCurrent, DesignInputs, find_node, has_dc_positive_end, has_inline_protection, is_source_side_distributor, node_label, own_port_id, port_named};
use crate::sizing::netlist::WireProtection;
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};
use crate::wire_sizing::cable::CurrentSource;
use crate::wire_sizing::effective_voltage::dc_side_of_port;

const FUSE_MARGIN: f64 = 1.025;
const MOST_NODES_TO_PROTECTED: usize = 25;

/// A bar that's only a bar: not a source-side distributor or a fuse box.
fn is_plain_bar(node: &DiagramNode) -> bool {
	key_capabilities(node).is_busbar && !is_source_side_distributor(node) && !node_capabilities(node).is_fuse_box
}

/// A switch panel with something after it, which it can only pass on.
pub(super) fn switch_panel_with_devices(node: &DiagramNode, inputs: &DesignInputs<'_, '_>) -> bool {
	node.archetype_of_component() == Some(Archetype::SwitchPanel) && reaches_a_device(node, inputs.view)
}

/// What a device's own port takes of a figure: the figure itself, or on a converter's far side, that figure converted.
pub(super) fn current_at_port(device: &DiagramNode, port_id: &str, amount: f64) -> Option<f64> {
	current_on_port(device, port_named(device, port_id), amount)
}

fn current_on_port(device: &DiagramNode, port: Option<&Port>, amount: f64) -> Option<f64> {
	if dc_side_of_port(device, port)? {
		return Some(amount);
	}
	let (Some(input), Some(output)) = dcdc_volts(device) else { return None };
	(input > 0.0 && output > 0.0).then(|| converted_current(device, amount, input, output))
}

/// A DC+ wire from a plain bar to a device: what the device takes.
pub(super) fn parallel_branch(wire: &Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let source = find_node(view, &wire.source_node_id)?;
	let target = find_node(view, &wire.target_node_id)?;
	if !has_dc_positive_end(view.nodes, wire) {
		return None;
	}
	let device = if is_plain_bar(source) {
		target
	} else if is_plain_bar(target) {
		source
	} else {
		return None;
	};
	let capabilities = key_capabilities(device);
	if has_inline_protection(device) || is_protection_device(device) || capabilities.is_battery || capabilities.is_busbar || is_shunt(device) {
		return None;
	}
	if node_capabilities(device).is_fuse_box && feeds_devices(inputs.netlist, device) {
		return None;
	}
	if switch_panel_with_devices(device, inputs) {
		return None;
	}
	if is_sizing_pass_through(device) && !powered_switch_panel(&inputs.figures(), inputs.netlist, device, inputs.voltage) {
		return None;
	}
	let figure = inputs.device_figure(device, inputs.voltage)?;
	if !(figure.design > 0.0) {
		return None;
	}
	let amount = current_at_port(device, own_port_id(wire, &device.id), figure.design).map_or(figure.design, |at_port| at_port.max(figure.design));
	let continuous = inputs.buffers.continuous;
	let current_a = (amount * continuous).ceil();
	let detail = format!("Parallel branch to {}: {} × {} = {}A", node_label(device, "device"), figure.describe(amount), number_to_string(continuous), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: protection.rating, detail, source: CurrentSource::DeviceRating })
}

/// What a node does in adding up what's beyond a feed.
fn is_start_or_leisure_battery(node: &DiagramNode) -> bool {
	node.component_key() == "start-battery" || key_capabilities(node).is_leisure_battery || node.data.category.as_deref() == Some("batteries")
}

fn is_switch_panel_feeding(node: &DiagramNode, netlist: &Netlist<'_>) -> bool {
	node.archetype_of_component() == Some(Archetype::SwitchPanel) && feeds_devices(netlist, node)
}

/// A board that hands on to what's beyond it rather than taking current itself.
fn passes_on(node: &DiagramNode, netlist: &Netlist<'_>) -> bool {
	key_capabilities(node).is_busbar || is_source_side_distributor(node) || is_shunt(node) || is_sizing_pass_through(node) || has_inline_protection(node) || (node_capabilities(node).is_fuse_box && feeds_devices(netlist, node)) || is_switch_panel_feeding(node, netlist)
}

fn is_inverter_only(node: &DiagramNode) -> bool {
	is_inverter(node) && !key_capabilities(node).is_inverter_charger
}

fn is_charging_source(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	is_charge_controller_like(node, &capabilities) || is_acdc_charger(node, &capabilities)
}

fn carries_on_downstream(node: &DiagramNode, netlist: &Netlist<'_>) -> bool {
	if is_battery_like(node) || is_inverter_only(node) || is_charging_source(node) || is_dcdc(node) {
		return false;
	}
	if key_capabilities(node).is_fuse_box && !(node_capabilities(node).is_fuse_box && feeds_devices(netlist, node)) && !is_switch_panel_feeding(node, netlist) {
		return false;
	}
	passes_on(node, netlist)
}

fn is_battery_like(node: &DiagramNode) -> bool {
	key_capabilities(node).is_battery || is_start_or_leisure_battery(node) || key_capabilities(node).is_alternator
}

/// The sources and loads beyond a feed.
#[derive(Default)]
struct Downstream {
	sources: f64,
	loads: f64,
}

/// Whether two ports of a device are of the same class: their role, or their side if neither has one.
fn same_class(first: &Port, second: &Port) -> bool {
	if first.role.is_none() && second.role.is_none() { first.side == second.side } else { first.role == second.role }
}

/// A port on the far side of a board from the port its feed comes in on.
fn leads_on_from(port: &Port, arrived_on: Option<&Port>) -> bool {
	arrived_on.map_or(port.role.is_some(), |arrived_on| !same_class(port, arrived_on))
}

fn downstream_by_walk(board: usize, wire: usize, inputs: &DesignInputs<'_, '_>) -> Downstream {
	let netlist = inputs.netlist;
	let device = &netlist.nodes[board];
	let figures = inputs.figures();
	let voltage = inputs.voltage;
	let arrived_on = netlist.own_end(wire, board).and_then(|end| port_named(device, end.port_id));
	let blocked: HashSet<usize> = netlist
		.wires_at(board)
		.iter()
		.copied()
		.filter(|&other| {
			if other == wire {
				return true;
			}
			let port = netlist.own_end(other, board).and_then(|end| port_named(device, end.port_id));
			port.is_none_or(|port| !leads_on_from(port, arrived_on))
		})
		.collect();
	let options = WalkOptions { port_type: Some("DC+"), port_type_on_port: true, ..WalkOptions::default() };
	let walked = walk(netlist, &[WalkStart { node: board, port_id: None }], &options, &blocked, &mut |node| carries_on_downstream(&netlist.nodes[node], netlist), WalkLimits::default());
	let mut total = Downstream::default();
	for reached in &walked.reached {
		let node = &netlist.nodes[reached.node];
		if is_battery_like(node) {
			continue;
		}
		let draw = nonzero(figures.current(node, voltage, true));
		if is_inverter_only(node) {
			total.loads += draw.unwrap_or(0.0);
		} else if is_charging_source(node) {
			total.sources += draw.unwrap_or(0.0);
		} else if is_dcdc(node) {
			total.loads += draw.unwrap_or(0.0);
		} else if key_capabilities(node).is_fuse_box && !(node_capabilities(node).is_fuse_box && feeds_devices(netlist, node)) && !is_switch_panel_feeding(node, netlist) {
			let draw = if feeds_devices(netlist, node) { draw } else { nonzero(figures.current(node, voltage, false)) };
			total.loads += draw.unwrap_or(0.0);
		} else if !passes_on(node, netlist) {
			total.loads += draw.unwrap_or(0.0);
		}
	}
	total
}

/// The same for a wire that isn't one of the view's own, going by ids.
fn downstream_by_ids(board: &DiagramNode, wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Downstream {
	let view = inputs.view;
	let figures = inputs.figures();
	let voltage = inputs.voltage;
	let arrived_on = port_named(board, own_port_id(wire, &board.id));
	let mut seen: BTreeSet<&str> = BTreeSet::from([board.id.as_str()]);
	let mut to_visit: VecDeque<&str> = VecDeque::new();
	for other in view.wires {
		if other.id == wire.id || (other.source_node_id != board.id && other.target_node_id != board.id) {
			continue;
		}
		let Some(port) = port_named(board, own_port_id(other, &board.id)) else { continue };
		if has_port_type(port, "DC+") && leads_on_from(port, arrived_on) {
			let next = far_node_id(other, &board.id);
			if seen.insert(next) {
				to_visit.push_back(next);
			}
		}
	}
	let mut total = Downstream::default();
	while let Some(node_id) = to_visit.pop_front() {
		let Some(node) = find_node(view, node_id) else { continue };
		if is_battery_like(node) {
			continue;
		}
		let draw = nonzero(figures.current(node, voltage, true));
		if is_inverter_only(node) {
			total.loads += draw.unwrap_or(0.0);
			continue;
		}
		if is_charging_source(node) {
			total.sources += draw.unwrap_or(0.0);
			continue;
		}
		if is_dcdc(node) {
			total.loads += draw.unwrap_or(0.0);
			continue;
		}
		let hands_on = (node_capabilities(node).is_fuse_box && reaches_a_device(node, view)) || switch_panel_with_devices(node, inputs);
		if !hands_on && key_capabilities(node).is_fuse_box {
			let draw = if reaches_a_device(node, view) { draw } else { nonzero(figures.current(node, voltage, false)) };
			total.loads += draw.unwrap_or(0.0);
			continue;
		}
		let capabilities = key_capabilities(node);
		if !(hands_on || capabilities.is_busbar || is_source_side_distributor(node) || is_shunt(node) || is_sizing_pass_through(node) || has_inline_protection(node)) {
			total.loads += draw.unwrap_or(0.0);
			continue;
		}
		for other in view.wires {
			if other.source_node_id != node_id && other.target_node_id != node_id {
				continue;
			}
			if port_named(node, own_port_id(other, node_id)).is_some_and(|port| has_port_type(port, "DC+")) {
				let next = far_node_id(other, node_id);
				if seen.insert(next) {
					to_visit.push_back(next);
				}
			}
		}
	}
	total
}

/// A wire feeding a fuse box or a switch panel with things after it: what the board has to carry.
pub(super) fn feed_to_board(wire: &Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let is_converter = |id: &str| find_node(view, id).is_some_and(is_dcdc);
	if is_converter(&wire.source_node_id) || is_converter(&wire.target_node_id) {
		return None;
	}
	let board = find_node(view, protection.protected?)?;
	if !(node_capabilities(board).is_fuse_box && feeds_devices(inputs.netlist, board)) && !switch_panel_with_devices(board, inputs) {
		return None;
	}
	let downstream = match (inputs.netlist.node_position(&board.id), inputs.netlist.wire_position(&wire.id)) {
		(Some(position), Some(wire_position)) => downstream_by_walk(position, wire_position, inputs),
		_ => downstream_by_ids(board, wire, inputs),
	};
	let buffers = &inputs.buffers;
	let from_sources = downstream.sources * buffers.continuous;
	let from_loads = downstream.loads * buffers.non_continuous;
	let largest = from_sources.max(from_loads);
	let name = node_label(board, "distribution panel");
	if node_capabilities(board).is_fuse_box
		&& node_capabilities(board).is_acdc_charger
		&& let Some((what, amps)) = own_output(board)
		&& amps * buffers.continuous > largest
	{
		let current_a = (amps * buffers.continuous).ceil();
		let detail = format!("Feed to {name}: its own {what} {}A × {} = {}A", number_to_string(amps), to_fixed(buffers.continuous, 2), number_to_string(current_a));
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: protection.rating, detail, source: CurrentSource::DeviceRating });
	}
	if largest <= 0.0 {
		return None;
	}
	let current_a = largest.ceil();
	let (what, amount, buffer) = if from_loads <= from_sources { ("sources", downstream.sources, buffers.continuous) } else { ("loads", downstream.loads, buffers.non_continuous) };
	let detail = format!("Feed to {name}: sum of downstream {what} {}A × {} = {}A", rounded(amount), to_fixed(buffer, 2), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: protection.rating, detail, source: CurrentSource::UpstreamSum })
}

/// The larger of what a charger board says it charges at and what it's rated at.
fn own_output(board: &DiagramNode) -> Option<(&'static str, f64)> {
	let is_positive = |amps: &f64| *amps > 0.0 && amps.is_finite();
	let charge = concept_number(&board.data.properties, "CHARGER_OUTPUT_CURRENT", false, None).filter(is_positive);
	let rated = stated_board_rating(board).filter(is_positive);
	match (charge, rated) {
		(Some(charge), Some(rated)) if charge >= rated => Some(("charge current", charge)),
		(_, Some(rated)) => Some(("rated current", rated)),
		(Some(charge), None) => Some(("charge current", charge)),
		(None, None) => None,
	}
}

/// The ports of a device a wire reaches it on: its own, or through pass-through parts and source-side distributors.
fn ports_reached_by<'a>(wire: &'a Wire, device: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Vec<Option<&'a Port>> {
	if wire.source_node_id == device.id || wire.target_node_id == device.id {
		return vec![port_named(device, own_port_id(wire, &device.id))];
	}
	let view = inputs.view;
	let mut ports = Vec::new();
	let mut seen: BTreeSet<&str> = BTreeSet::from([device.id.as_str()]);
	let mut to_visit: VecDeque<&str> = VecDeque::from([wire.source_node_id.as_str(), wire.target_node_id.as_str()]);
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if !is_sizing_pass_through(node) && !is_source_side_distributor(node) {
			continue;
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if other.id == wire.id || !has_dc_rail_end(other, view.nodes) {
				continue;
			}
			let next = far_node_id(other, node_id);
			if next == device.id {
				ports.push(port_named(device, own_port_id(other, &device.id)));
			} else {
				to_visit.push_back(next);
			}
		}
		if seen.len() > MOST_NODES_TO_PROTECTED {
			break;
		}
	}
	ports
}

/// What a DC-DC converter's nameplate figure comes to on the ports a wire reaches: the largest, if any of them say.
fn nameplate_at_ports(wire: &Wire, device: &DiagramNode, design: f64, inputs: &DesignInputs<'_, '_>) -> Option<f64> {
	let at_port = |port: &Option<&Port>| current_on_port(device, *port, design);
	let ports = ports_reached_by(wire, device, inputs);
	let first = ports.iter().position(|port| at_port(port).is_some())?;
	let found = at_port(&ports[first])?;
	Some(ports[first + 1..].iter().filter_map(at_port).fold(found, f64::max))
}

/// A wire protecting one device: what that device takes.
pub(super) fn sized_for_protected_device<'a>(wire: &'a Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, 'a>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let device = find_node(view, protection.protected?)?;
	let capabilities = key_capabilities(device);
	if capabilities.is_busbar || is_source_side_distributor(device) || is_lynx_power_in(device) || is_shunt(device) || is_sizing_pass_through(device) || (node_capabilities(device).is_fuse_box && feeds_devices(inputs.netlist, device)) || switch_panel_with_devices(device, inputs) {
		return None;
	}
	if is_inverter(device)
		&& let Some((amps, watts, volts)) = inverter_current(device, inputs.voltage)
	{
		let detail = format!("Inverter circuit: {}W ÷ {}V × 1.1 = {}A ({})", number_to_string(watts), number_to_string(volts), number_to_string(amps), node_label(device, "inverter"));
		return Some(DesignCurrent { current_a: Some(amps), fuse_rating: None, detail, source: CurrentSource::InverterContinuous });
	}
	let figure = inputs.device_figure(device, inputs.voltage)?;
	let continuous = inputs.buffers.continuous;
	if let Some(nameplate) = nameplate_at_ports(wire, device, figure.design, inputs).filter(|nameplate| *nameplate > figure.design) {
		let current_a = (continuous * nameplate.ceil()).ceil();
		let input = dcdc_volts(device).0.unwrap_or(0.0);
		let detail = format!("DC-DC input ({}V) nameplate: {}A × {} = {}A ({})", number_to_string(input), number_to_string(nameplate), number_to_string(continuous), number_to_string(current_a), node_label(device, "DC-DC"));
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::DeviceRating });
	}
	let current_a = (figure.design * continuous).ceil();
	let detail = format!("Sized for {}: {} × {} = {}A", node_label(device, "device"), figure.describe(figure.design), number_to_string(continuous), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::DeviceRating })
}

/// A wire from a battery or bar to a selector's position terminal: it carries what the selector's common carries, in the position
/// where that's most.
pub(super) fn feed_to_selector(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let ends = [(&wire.source_node_id, &wire.source_port_id, &wire.target_node_id), (&wire.target_node_id, &wire.target_port_id, &wire.source_node_id)];
	for (own_id, port_id, other_id) in ends {
		let (Some(selector), Some(other)) = (find_node(view, own_id), find_node(view, other_id)) else { continue };
		if !key_capabilities(other).is_battery && !key_capabilities(other).is_busbar {
			continue;
		}
		let Some(reach) = selector_reach(selector, port_id) else { continue };
		if reach.role != "position" {
			continue;
		}
		let mut best: Option<(&str, f64)> = None;
		for position in &reach.positions {
			let mut total: Option<f64> = None;
			for (common, _) in position.ports.iter().filter(|(_, role)| role == "common") {
				for other in powered_wires_at(inputs.netlist, &selector.id) {
					let other = &view.wires[other];
					let on_common = (other.source_node_id == selector.id && other.source_port_id == *common) || (other.target_node_id == selector.id && other.target_port_id == *common);
					if !on_common || other.id == wire.id {
						continue;
					}
					if let Some(found) = current_of_other(wire, other, inputs).and_then(|found| found.current_a) {
						total = Some(total.unwrap_or(0.0) + found);
					}
				}
			}
			if let Some(total) = total
				&& best.is_none_or(|(_, most)| most < total)
			{
				best = Some((&position.label, total));
			}
		}
		let (label, amps) = best?;
		if amps <= 0.0 {
			return None;
		}
		let detail = format!("Feed to {} ({label}): carries what its throw feeds — {}A", node_label(selector, "selector"), number_to_string(amps));
		return Some(DesignCurrent { current_a: Some(amps), fuse_rating: None, detail, source: CurrentSource::UpstreamSum });
	}
	None
}

/// A distributor's share of what it feeds for each of its feeds.
fn share_per_feed(board: &DiagramNode, inputs: &DesignInputs<'_, '_>) -> Option<(f64, usize)> {
	component_spec(board.component_key()).distributor?.separate_feeds?;
	let netlist = inputs.netlist;
	let position = netlist.node_position(&board.id)?;
	let feeds: Vec<Vec<usize>> = board
		.ports
		.iter()
		.filter(|port| has_port_type(port, "DC+") && port.role == Some(PortRole::In))
		.map(|port| netlist.wires_at(position).iter().copied().filter(|&wire| netlist.own_end(wire, position).is_some_and(|end| end.port_id == port.id)).collect::<Vec<usize>>())
		.filter(|wires| !wires.is_empty())
		.collect();
	if feeds.is_empty() {
		return None;
	}
	let own_wires: HashSet<usize> = feeds.iter().flatten().copied().collect();
	let query = DemandQuery { reading: CurrentReading::Sized(inputs.buffers.clone()), arrival_wire: None, port_type: "DC+", voltage: inputs.voltage, node: position };
	let mut demand = demand_from(netlist, &query, &BTreeSet::new(), SWITCH_POSITION_BUDGET, own_wires);
	if let Some(own_draw) = fuse_box_own_draw(board) {
		demand.add_load(board, own_draw, String::new());
	}
	Some((demand.loads.max(demand.sources) / feeds.len() as f64, feeds.len()))
}

/// A wire at a battery or bar, by what it feeds: a share of a distributor at its far end, or everything connected.
pub(super) fn total_connected_load<'a>(wire: &'a Wire, inputs: &DesignInputs<'_, 'a>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let ends = [find_node(view, &wire.source_node_id), find_node(view, &wire.target_node_id)];
	let is_stock = |node: &&&DiagramNode| key_capabilities(node).is_battery || key_capabilities(node).is_busbar;
	let bar = ends.iter().flatten().find(is_stock).copied()?;
	let demand = inputs.demand_at(bar, inputs.voltage, None);
	let far = ends.iter().flatten().copied().filter(|node| node.id != bar.id).find_map(|node| {
		let port = port_named(node, own_port_id(wire, &node.id))?;
		if !has_port_type(port, "DC+") || port.role != Some(PortRole::In) {
			return None;
		}
		share_per_feed(node, inputs).map(|(share, count)| (node, share, count))
	});
	if let Some((node, share, count)) = far.filter(|(_, share, _)| *share > 0.0) {
		let current_a = share.ceil();
		let detail = format!("Sized for {}A: {}'s demand shared across its {count} feeds", number_to_string(current_a), device_label(node));
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::UpstreamSum });
	}
	let largest = demand.sources.max(demand.loads);
	if largest <= 0.0 {
		return None;
	}
	let current_a = largest.ceil();
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail: format!("Sized for {}A total connected load", number_to_string(current_a)), source: CurrentSource::UpstreamSum })
}

/// A wire at a DC-DC converter: what's on its output, as seen at this end. Its input reflects that at the converter's efficiency.
pub(super) fn dcdc_wire(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let netlist = inputs.netlist;
	let ends = [find_node(view, &wire.source_node_id), find_node(view, &wire.target_node_id)];
	let converter = ends.iter().flatten().copied().find(|node| is_dcdc(node))?;
	let is_input = port_named(converter, own_port_id(wire, &converter.id)).is_some_and(|port| port.role == Some(PortRole::In));
	let (Some(input), Some(output)) = dcdc_volts(converter) else { return None };
	if input <= 0.0 || output <= 0.0 {
		return None;
	}
	let mut outputs = wires_at_with_dc_positive_out(netlist, converter);
	if !is_input {
		outputs.retain(|&other| view.wires[other].id == wire.id);
	}
	let figures = inputs.figures();
	let mut drawn = 0.0;
	let mut notes: Vec<String> = Vec::new();
	for other in outputs {
		let other_wire = &view.wires[other];
		// The far end, the converter and this wire all come from the view the netlist is built on, so all three have positions.
		let (Some(far), Some(from), Some(blocked_wire)) = (netlist.node_position(far_node_id(other_wire, &converter.id)), netlist.node_position(&converter.id), netlist.wire_position(&other_wire.id)) else { continue };
		let blocked = HashSet::from([blocked_wire]);
		let visited = BTreeSet::from([from]);
		let excluded = BTreeSet::new();
		let query = BeyondQuery { figures: &figures, voltage: output, blocked_wires: &blocked, from, visited: &visited, excluded: &excluded };
		let beyond = demand_beyond(netlist, far, &query);
		for item in beyond.demand.items.iter().filter(|item| item.kind == DemandKind::Load) {
			notes.push(format!("{} {}A@{}V", item.label, rounded(item.amount), number_to_string(output)));
		}
		drawn += beyond.demand.loads;
	}
	let loads_note = if notes.is_empty() { String::new() } else { format!("\nLoads: {}", notes.join(" + ")) };
	let buffers = &inputs.buffers;
	if !(drawn > 0.0) {
		let rated = figures.current(converter, output, true).filter(|amps| *amps > 0.0)?;
		let (side, rated) = if is_input { (format!("input ({}V)", number_to_string(input)), converted_current(converter, rated, input, output)) } else { (format!("output ({}V)", number_to_string(output)), rated) };
		let continuous = buffers.continuous;
		let current_a = (continuous * rated.ceil()).ceil();
		let detail = format!("DC-DC {side} nameplate: {}A × {} = {}A ({})", number_to_string(rated), number_to_string(continuous), number_to_string(current_a), node_label(converter, "DC-DC"));
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::DeviceRating });
	}
	let non_continuous = buffers.non_continuous;
	let (current_a, detail) = if is_input {
		let reflected_tenths = math_round(output * drawn / (input * CONVERTER_EFFICIENCY) * 10.0);
		let current_a = (non_continuous * reflected_tenths / 10.0).ceil();
		(current_a, format!("DC-DC input ({}V) reflected from {}V output: {}A × {}V ÷ ({}V × {}) × {} = {}A{loads_note}", number_to_string(input), number_to_string(output), rounded(drawn), number_to_string(output), number_to_string(input), number_to_string(CONVERTER_EFFICIENCY), to_fixed(non_continuous, 2), number_to_string(current_a)))
	} else {
		let current_a = (drawn * non_continuous).ceil();
		(current_a, format!("DC-DC output ({}V): downstream loads {}A × {} = {}A{loads_note}", number_to_string(output), rounded(drawn), to_fixed(non_continuous, 2), number_to_string(current_a)))
	};
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::UpstreamSum })
}

pub(super) fn sized_for_fuse(protection: &WireProtection<'_>, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let rating = protection.rating?;
	let label = protection.protector.and_then(|id| find_node(inputs.view, id)).and_then(|node| node.data.label.as_deref()).filter(|label| !label.is_empty()).unwrap_or("fuse");
	let current_a = (rating * FUSE_MARGIN).ceil();
	let detail = format!("Sized for {}A {label} × {} = {}A", number_to_string(rating), number_to_string(FUSE_MARGIN), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: Some(rating), detail, source: CurrentSource::FuseRating })
}
