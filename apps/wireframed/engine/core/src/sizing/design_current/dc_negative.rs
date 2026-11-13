//! A DC- wire that isn't a battery's return: it carries what its DC+ does, so most of this finds that DC+.

use std::collections::{BTreeSet, VecDeque};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::has_port_type;
use crate::jsinterop::number_to_string;
use crate::simulation::classify::is_negative_busbar;
use crate::simulation::ratings::{dc_input_volts, inverter_real_power, is_dcdc, is_inverter};
use crate::sizing::cable_demand::powered_switch_panel;
use crate::sizing::design_current::{CircuitCurrent, DesignCurrent, DesignInputs, current_of_other, far_node_id, find_node, has_inline_protection, is_source_side_distributor, joins_opposite_poles, node_label, own_port_id, port_named, powered_wires_at};
use crate::sizing::design_current::return_feed::return_feed;
use crate::sizing::netlist::{WireProtection, is_ground_point, wire_ends};
use crate::spec::component_spec;
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};
use crate::wire_sizing::cable::CurrentSource;

const IMP_INVERTER_MARGIN: f64 = 1.1;
/// What a wire is sized above the fuse it answers to.
const FUSE_MARGIN: f64 = 1.025;
const MOST_NODES_TO_INVERTER: usize = 60;

fn indicator_amps(node: &DiagramNode) -> Option<f64> {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).indicator_amps
}

/// A switch's indicator lamp on its DC- port, with the amps it draws.
fn lamp_at<'a>(node_id: &str, port_id: &str, inputs: &DesignInputs<'_, 'a>) -> Option<(&'a DiagramNode, f64)> {
	let node = find_node(inputs.view, node_id)?;
	let amps = indicator_amps(node)?;
	let port = port_named(node, port_id)?;
	has_port_type(port, "DC-").then_some((node, amps))
}

/// The DC- of switches' indicator lamps, chained from one to the next.
fn indicator_return(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let ends = [(wire.source_node_id.as_str(), wire.source_port_id.as_str()), (wire.target_node_id.as_str(), wire.target_port_id.as_str())];
	let (first, _) = ends.into_iter().find_map(|(node_id, port_id)| lamp_at(node_id, port_id, inputs))?;
	let mut to_visit: Vec<(&str, &str)> = ends.into_iter().filter(|(node_id, port_id)| lamp_at(node_id, port_id, inputs).is_some()).collect();
	let mut lamps: Vec<(&str, f64)> = Vec::new();
	while let Some((node_id, port_id)) = to_visit.pop() {
		if lamps.iter().any(|(seen, _)| *seen == node_id) {
			continue;
		}
		let Some((_, amps)) = lamp_at(node_id, port_id, inputs) else { continue };
		lamps.push((node_id, amps));
		for other in view.wires {
			if other.source_node_id == node_id && other.source_port_id == port_id {
				to_visit.push((&other.target_node_id, &other.target_port_id));
			} else if other.target_node_id == node_id && other.target_port_id == port_id {
				to_visit.push((&other.source_node_id, &other.source_port_id));
			}
		}
	}
	let amps: f64 = lamps.iter().map(|(_, amps)| *amps).sum();
	let continuous = inputs.buffers.continuous;
	let current_a = amps * continuous;
	let what = if lamps.len() == 1 { format!("{}'s indicator lamp", node_label(first, "the switch")) } else { format!("{} chained indicator lamps", lamps.len()) };
	let detail = format!("DC- returns {what}: {}A × {} = {}A", number_to_string(amps), number_to_string(continuous), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::DeviceRating })
}

/// The DC+ wire between the same two nodes.
fn positive_alongside<'a>(wire: &Wire, inputs: &DesignInputs<'_, 'a>) -> Option<&'a Wire> {
	inputs.view.wires.iter().find(|other| {
		other.id != wire.id && !joins_opposite_poles(other, inputs) && inputs.has_end(other, "DC+") && ((other.source_node_id == wire.source_node_id && other.target_node_id == wire.target_node_id) || (other.source_node_id == wire.target_node_id && other.target_node_id == wire.source_node_id))
	})
}

fn matches_positive_alongside(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let partner = positive_alongside(wire, inputs)?;
	let found: CircuitCurrent = current_of_other(wire, partner, inputs)?;
	let current_a = found.current_a?;
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: found.fuse_rating, detail: format!("DC- matches DC+ partner: {}A", number_to_string(current_a)), source: CurrentSource::FuseRating })
}

/// Whether a node at the end of a DC- wire is what the wire serves: not part of how the system's wired up. A fuse box is one when
/// the wire comes to it from a bar.
fn is_served_device(node: &DiagramNode, other_end: Option<&DiagramNode>, inputs: &DesignInputs<'_, '_>) -> bool {
	let capabilities = key_capabilities(node);
	if capabilities.is_battery || capabilities.is_busbar || is_negative_busbar(node, &capabilities) || is_shunt(node) || is_source_side_distributor(node) || is_ground_point(node) || has_inline_protection(node) {
		return false;
	}
	if node_capabilities(node).is_fuse_box && !other_end.is_some_and(|other| key_capabilities(other).is_busbar || is_negative_busbar(other, &key_capabilities(other))) {
		return false;
	}
	!is_sizing_pass_through(node) || powered_switch_panel(&inputs.figures(), inputs.netlist, node, inputs.voltage)
}

/// The strongest current on the DC+ wires leaving the device a DC- wire serves.
fn matches_positive_leaving(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let source = find_node(view, &wire.source_node_id);
	let target = find_node(view, &wire.target_node_id);
	let device = if source.is_some_and(|node| is_served_device(node, target, inputs)) {
		source?
	} else {
		target.filter(|node| is_served_device(node, source, inputs))?
	};
	let own_role = port_named(device, own_port_id(wire, &device.id)).and_then(|port| port.role);
	let leaving: Vec<&Wire> = view
		.wires
		.iter()
		.filter(|other| other.id != wire.id && !joins_opposite_poles(other, inputs) && (other.source_node_id == device.id || other.target_node_id == device.id) && port_named(device, own_port_id(other, &device.id)).is_some_and(|port| has_port_type(port, "DC+")))
		.collect();
	let same_role: Vec<&Wire> = leaving.iter().copied().filter(|other| own_role.is_some() && port_named(device, own_port_id(other, &device.id)).and_then(|port| port.role) == own_role).collect();
	let has_one_negative = is_dcdc(device) && device.ports.iter().filter(|port| has_port_type(port, "DC-")).count() == 1;
	let chosen = if has_one_negative || same_role.is_empty() { &leaving } else { &same_role };
	let mut best: Option<(f64, Option<f64>)> = None;
	for other in chosen {
		let Some(found) = current_of_other(wire, other, inputs) else { continue };
		let Some(current) = found.current_a else { continue };
		if best.is_none_or(|(most, _)| current > most) {
			best = Some((current, found.fuse_rating));
		}
	}
	let (current_a, fuse_rating) = best?;
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating, detail: format!("DC- matches DC+ leaving {}: {}A", node_label(device, "device"), number_to_string(current_a)), source: CurrentSource::FuseRating })
}

fn is_inverter_or_charger(node: &DiagramNode) -> bool {
	is_inverter(node) || key_capabilities(node).is_inverter_charger
}

pub(super) fn has_dc_rail_end(wire: &Wire, nodes: &[DiagramNode]) -> bool {
	let (source, target) = wire_ends(nodes, wire);
	source.is_some_and(|end| end.is_either("DC+", "DC-")) || target.is_some_and(|end| end.is_either("DC+", "DC-"))
}

/// The inverter a DC wire belongs to: what its fuse protects, an end of it, or the first going out through inline parts.
pub(crate) fn inverter_of_wire<'a>(wire: &'a Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, 'a>) -> Option<&'a DiagramNode> {
	let view = inputs.view;
	let protected = protection.protected.and_then(|id| find_node(view, id));
	if let Some(protected) = protected.filter(|node| is_inverter_or_charger(node)) {
		return Some(protected);
	}
	let source = find_node(view, &wire.source_node_id);
	let target = find_node(view, &wire.target_node_id);
	if let Some(end) = source.filter(|node| is_inverter_or_charger(node)).or(target.filter(|node| is_inverter_or_charger(node))) {
		return Some(end);
	}
	if let Some(protected) = protected {
		let capabilities = key_capabilities(protected);
		if !(capabilities.is_busbar || is_negative_busbar(protected, &capabilities) || is_source_side_distributor(protected) || capabilities.is_battery) {
			return None;
		}
	}
	let mut seen: BTreeSet<String> = BTreeSet::new();
	let mut queue: VecDeque<(&str, Option<&str>)> = VecDeque::from([(wire.source_node_id.as_str(), None), (wire.target_node_id.as_str(), None)]);
	let mut visited = 0;
	while let Some((node_id, arrived_by)) = queue.pop_front() {
		if visited == MOST_NODES_TO_INVERTER {
			return None;
		}
		visited += 1;
		if !seen.insert(format!("{node_id}|{}", arrived_by.unwrap_or(""))) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if is_inverter_or_charger(node) {
			return Some(node);
		}
		let capabilities = key_capabilities(node);
		if is_source_side_distributor(node) || capabilities.is_busbar || is_negative_busbar(node, &capabilities) || capabilities.is_battery {
			continue;
		}
		let is_wire_end = node_id == wire.source_node_id || node_id == wire.target_node_id;
		let keeps_to_other_ports = if is_sizing_pass_through(node) || has_inline_protection(node) {
			!is_wire_end && arrived_by.is_some()
		} else {
			let shunt = is_shunt(node);
			if !is_wire_end && !shunt {
				continue;
			}
			shunt && !is_wire_end && arrived_by.is_some()
		};
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if !has_dc_rail_end(other, view.nodes) {
				continue;
			}
			if keeps_to_other_ports && Some(own_port_id(other, node_id)) == arrived_by {
				continue;
			}
			let far = far_node_id(other, node_id);
			queue.push_back((far, Some(own_port_id(other, far))));
		}
	}
	None
}

/// What an inverter takes at this voltage, from its real power: amps, watts and volts.
pub(super) fn inverter_current(inverter: &DiagramNode, voltage: f64) -> Option<(f64, f64, f64)> {
	let watts = inverter_real_power(inverter).filter(|watts| *watts > 0.0)?;
	let volts = dc_input_volts(inverter).filter(|volts| *volts > 0.0).unwrap_or(voltage);
	if volts <= 0.0 {
		return None;
	}
	Some(((watts / volts * IMP_INVERTER_MARGIN).ceil(), watts, volts))
}

fn inverter_negative(wire: &Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let inverter = inverter_of_wire(wire, protection, inputs)?;
	let (current_a, watts, volts) = inverter_current(inverter, inputs.voltage)?;
	let detail = format!("DC- inverter circuit: {}W ÷ {}V × 1.1 = {}A ({})", number_to_string(watts), number_to_string(volts), number_to_string(current_a), node_label(inverter, "inverter"));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: protection.rating, detail, source: CurrentSource::InverterContinuous })
}

/// A return sized like the DC+ of its circuit: what protects that, with the margin for a fuse.
fn matches_positive_segment<'a>(wire: &'a Wire, inputs: &DesignInputs<'_, 'a>) -> Option<DesignCurrent> {
	let feed = return_feed(wire, inputs)?;
	let current_a = (feed.amps * FUSE_MARGIN).ceil();
	let detail = format!("DC- matches DC+ segment: {}A {} × {} = {}A", number_to_string(feed.amps), feed.label, number_to_string(FUSE_MARGIN), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: Some(feed.amps), detail, source: CurrentSource::FuseRating })
}

fn matches_own_protection(protection: &WireProtection<'_>, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let rating = protection.rating?;
	let current_a = (rating * FUSE_MARGIN).ceil();
	let label = protection.protector.and_then(|id| find_node(inputs.view, id)).and_then(|node| node.data.label.as_deref()).filter(|label| !label.is_empty()).unwrap_or("fuse");
	let detail = format!("DC- matches DC+ sizing: {}A {label} × {} = {}A", number_to_string(rating), number_to_string(FUSE_MARGIN), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: Some(rating), detail, source: CurrentSource::FuseRating })
}

/// A return sized by the device its wire protects, with a tenth more for an inverter or the buffer for anything else.
fn sized_for_protected(protection: &WireProtection<'_>, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let device = find_node(inputs.view, protection.protected?)?;
	let continuous = inputs.buffers.continuous;
	if is_inverter(device)
		&& let Some((amps, watts, volts)) = inverter_current(device, inputs.voltage)
	{
		let detail = format!("DC- inverter circuit: {}W ÷ {}V × 1.1 = {}A ({})", number_to_string(watts), number_to_string(volts), number_to_string(amps), node_label(device, "inverter"));
		return Some(DesignCurrent { current_a: Some((amps * continuous).ceil()), fuse_rating: None, detail, source: CurrentSource::DeviceRating });
	}
	let figure = inputs.device_figure(device, inputs.voltage)?;
	let current_a = (figure.design * continuous).ceil();
	let detail = format!("DC- sized for {}: {} × {} = {}A", node_label(device, "device"), figure.describe(figure.design), number_to_string(continuous), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::DeviceRating })
}

/// A DC wire protected by a fuse in an inverter's circuit: what the inverter draws, unless an inline fuse at the wire's own end is less.
pub(super) fn inverter_circuit<'a>(wire: &'a Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, 'a>) -> Option<DesignCurrent> {
	let rating = protection.rating?;
	let inverter = inverter_of_wire(wire, protection, inputs)?;
	let (amps, watts, volts) = inverter_current(inverter, inputs.voltage)?;
	let fuse = protection.protector.and_then(|id| find_node(inputs.view, id)).filter(|node| has_inline_protection(node));
	if let Some(fuse) = fuse.filter(|fuse| rating < amps && (fuse.id == wire.source_node_id || fuse.id == wire.target_node_id)) {
		let current_a = (rating * FUSE_MARGIN).ceil();
		let detail = format!("Branch fuse caps wire current: {}A {} × {} = {}A (smaller than inverter draw of {}A)", number_to_string(rating), node_label(fuse, "fuse"), number_to_string(FUSE_MARGIN), number_to_string(current_a), number_to_string(amps));
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: Some(rating), detail, source: CurrentSource::FuseRating });
	}
	let detail = format!("Inverter circuit: {}W ÷ {}V × 1.1 = {}A ({})", number_to_string(watts), number_to_string(volts), number_to_string(amps), node_label(inverter, "inverter"));
	Some(DesignCurrent { current_a: Some(amps), fuse_rating: Some(rating), detail, source: CurrentSource::InverterContinuous })
}

/// A DC- wire, other than a battery's return.
pub(super) fn dc_negative<'a>(wire: &'a Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, 'a>) -> Option<DesignCurrent> {
	if !inputs.has_end(wire, "DC-") || protection.is_battery_return || joins_opposite_poles(wire, inputs) {
		return None;
	}
	indicator_return(wire, inputs)
		.or_else(|| matches_positive_alongside(wire, inputs))
		.or_else(|| matches_positive_leaving(wire, inputs))
		.or_else(|| inverter_negative(wire, protection, inputs))
		.or_else(|| matches_positive_segment(wire, inputs))
		.or_else(|| matches_own_protection(protection, inputs))
		.or_else(|| sized_for_protected(protection, inputs))
}
