//! What protects the DC+ side of the circuit a DC- wire returns from, which a return is sized to match. It looks first from a fuse
//! box at one end, then from a source-side distributor, then from a device, and takes the first figure it finds.

use std::collections::{BTreeSet, VecDeque};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Wire};
use crate::simulation::classify::is_negative_busbar;
use crate::simulation::protection::{amp_text, fuse_box_slot_rating, slot_rating, whole_amps_in_text};
use crate::simulation::ratings::is_dcdc;
use crate::sizing::design_current::dc_negative::has_dc_rail_end;
use crate::sizing::design_current::{DesignInputs, device_feed_protection, far_node_id, find_node, has_dc_positive_end, has_inline_protection, is_source_side_distributor, node_label, own_port_id, port_class, port_named, powered_wires_at};
use crate::sizing::netlist::{is_ground_point, wire_protection};
use crate::sizing::trace::inline_protection_beyond;
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};

const MOST_NODES_TO_DISTRIBUTOR: usize = 10;
const MOST_NODES_THROUGH_PASS_THROUGH: usize = 25;
const MOST_NODES_TO_SLOT: usize = 40;
const MOST_NODES_BETWEEN_DEVICES: usize = 15;
const MOST_NODES_TO_DEVICE: usize = 10;

/// A figure the return can match, and what it's from.
pub(super) struct ReturnFeed {
	pub amps: f64,
	pub label: String,
}

fn found(amps: f64, label: String) -> ReturnFeed {
	ReturnFeed { amps, label }
}

/// Part of how a system is wired up rather than something it serves.
fn is_wiring_part(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	capabilities.is_battery || capabilities.is_busbar || is_negative_busbar(node, &capabilities) || is_shunt(node) || is_ground_point(node)
}

fn is_device(node: &DiagramNode) -> bool {
	!is_wiring_part(node) && !is_source_side_distributor(node)
}

fn is_fuse_box(node: &DiagramNode) -> bool {
	node_capabilities(node).is_fuse_box
}

/// The source-side distributor a device is fed from, going out by DC+ through itself, pass-through parts, inline protection and busbars.
fn distributor_behind<'a>(device: &DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<&'a DiagramNode> {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::new();
	let mut to_visit: VecDeque<&str> = VecDeque::from([device.id.as_str()]);
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if is_source_side_distributor(node) {
			return Some(node);
		}
		let capabilities = key_capabilities(node);
		if capabilities.is_battery || !(node_id == device.id || is_sizing_pass_through(node) || has_inline_protection(node) || capabilities.is_busbar) {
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
		if seen.len() > MOST_NODES_TO_DISTRIBUTOR {
			return None;
		}
	}
	None
}

/// The first node from `to`, going away from `from`, that's neither a pass-through part nor a source-side distributor.
fn beyond_pass_through<'a>(from: &'a str, to: &'a str, inputs: &DesignInputs<'_, 'a>) -> Option<&'a DiagramNode> {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::from([from]);
	let mut to_visit: VecDeque<&str> = VecDeque::from([to]);
	while let Some(node_id) = to_visit.pop_front() {
		if node_id.is_empty() || !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if !is_sizing_pass_through(node) && !is_source_side_distributor(node) {
			return Some(node);
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if has_dc_rail_end(other, view.nodes) {
				let next = far_node_id(other, node_id);
				if !seen.contains(next) {
					to_visit.push_back(next);
				}
			}
		}
		if seen.len() > MOST_NODES_THROUGH_PASS_THROUGH {
			return None;
		}
	}
	None
}

fn distributor_slot(device: &DiagramNode, inputs: &DesignInputs<'_, '_>) -> Option<ReturnFeed> {
	let distributor = distributor_behind(device, inputs)?;
	let amps = slot_rating(distributor, &device.id, inputs.view.nodes)?;
	Some(found(amps, format!("{} fuse", node_label(distributor, "distributor"))))
}

fn from_feed_protection(device: &DiagramNode, class: Option<crate::sizing::design_current::PortClass>, inputs: &DesignInputs<'_, '_>) -> Option<ReturnFeed> {
	device_feed_protection(device, class, inputs.view).map(|protection| found(protection.rating_amps, protection.label))
}

/// A fuse box at one end. `None` is for going on to look elsewhere; a fuse box whose outlet serves a part but has no figure for it
/// settles it with nothing.
fn from_fuse_box<'a>(wire: &'a Wire, source: &'a DiagramNode, target: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<Option<ReturnFeed>> {
	let view = inputs.view;
	let board = if is_fuse_box(source) {
		source
	} else if is_fuse_box(target) {
		target
	} else {
		return None;
	};
	let other = if board.id == wire.source_node_id { target } else { source };
	if !is_wiring_part(other) && !is_source_side_distributor(other) {
		let part = if is_sizing_pass_through(other) { beyond_pass_through(&board.id, &other.id, inputs)? } else { other };
		if is_fuse_box(part) {
			return None;
		}
		return Some(fuse_box_slot_rating(board, &part.id, view.nodes).map(|amps| found(amps, format!("{} fuse", node_label(board, "DC Fuse Box")))));
	}
	if let Some(feed) = distributor_slot(board, inputs).or_else(|| from_feed_protection(board, None, inputs)) {
		return Some(Some(feed));
	}
	for fuse in &board.data.fuses {
		let Some(connected) = fuse.connected_node_id.as_deref().and_then(|id| find_node(view, id)) else { continue };
		if !key_capabilities(connected).is_busbar && !is_source_side_distributor(connected) {
			continue;
		}
		if let Some(amps) = whole_amps_in_text(amp_text(fuse)) {
			return Some(Some(found(amps, format!("{} main feed", node_label(board, "DC Fuse Box")))));
		}
	}
	let amps = inputs.figures_current_at(board, inputs.system_voltage())?;
	Some(Some(found(amps, format!("{} rating", node_label(board, "DC Fuse Box")))))
}

/// The slot on a distributor for a part, or else for what the part passes on to through pass-through parts and DC-DC converters.
fn slot_on_distributor<'a>(distributor: &'a DiagramNode, part: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<f64> {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::from([distributor.id.as_str()]);
	let mut to_visit: VecDeque<&str> = VecDeque::from([part.id.as_str()]);
	if let Some(amps) = slot_rating(distributor, &part.id, view.nodes) {
		return Some(amps);
	}
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if let Some(amps) = slot_rating(distributor, &node.id, view.nodes) {
			return Some(amps);
		}
		if !is_sizing_pass_through(node) && !is_dcdc(node) {
			continue;
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if has_dc_rail_end(other, view.nodes) {
				let next = far_node_id(other, node_id);
				if !seen.contains(next) {
					to_visit.push_back(next);
				}
			}
		}
		if seen.len() > MOST_NODES_TO_SLOT {
			return None;
		}
	}
	None
}

fn from_distributor<'a>(wire: &'a Wire, source: &'a DiagramNode, target: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<ReturnFeed> {
	let distributor = if is_source_side_distributor(source) {
		source
	} else if is_source_side_distributor(target) {
		target
	} else {
		return None;
	};
	let other = if distributor.id == wire.source_node_id { target } else { source };
	let part = if is_device(other) { other } else { beyond_pass_through(&distributor.id, &other.id, inputs)? };
	let amps = slot_on_distributor(distributor, part, inputs)?;
	Some(found(amps, format!("{} fuse", node_label(distributor, "distributor"))))
}

/// A device on a wiring part: the slot it's on, or what protects the feeds of the class of port the wire's on.
fn from_device_on_wiring<'a>(wire: &'a Wire, source: &'a DiagramNode, target: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<ReturnFeed> {
	let device = if is_device(source) {
		source
	} else if is_device(target) {
		target
	} else {
		return None;
	};
	if !is_wiring_part(source) && !is_wiring_part(target) {
		return None;
	}
	distributor_slot(device, inputs).or_else(|| from_feed_protection(device, port_class(device, own_port_id(wire, &device.id)), inputs))
}

/// Two devices with a DC+ wire of their own between them.
fn from_positive_between(source: &DiagramNode, target: &DiagramNode, inputs: &DesignInputs<'_, '_>) -> Option<ReturnFeed> {
	let view = inputs.view;
	let joins = |other: &&Wire| (other.source_node_id == source.id && other.target_node_id == target.id) || (other.source_node_id == target.id && other.target_node_id == source.id);
	let positive = view.wires.iter().filter(|other| has_dc_positive_end(view.nodes, other)).find(joins)?;
	let protection = wire_protection(positive, view);
	if let Some(amps) = protection.rating {
		let labelled = |id: Option<&str>| id.and_then(|id| find_node(view, id)).and_then(|node| node.data.label.as_deref()).filter(|label| !label.is_empty());
		let label = labelled(protection.protector).or_else(|| labelled(protection.board)).unwrap_or("fuse");
		return Some(found(amps, format!("matches DC+ ({label})")));
	}
	protection.protected?;
	let voltage = match inputs.system_voltage() {
		0.0 => 12.0,
		voltage => voltage,
	};
	let figure = |device: &DiagramNode| inputs.device_figure(device, voltage).map(|figure| figure.design).filter(|amps| *amps != 0.0);
	let (device, amps) = match figure(source) {
		Some(amps) => (source, amps),
		None => (target, figure(target)?),
	};
	Some(found(amps, format!("{} rating", node_label(device, "device"))))
}

/// The first wire on the way from one device to the other, through inline parts and pass-through parts, if there's a way.
fn first_wire_towards<'a>(source: &'a DiagramNode, target: &DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<&'a Wire> {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::new();
	let mut to_visit: VecDeque<(&str, Option<&Wire>)> = VecDeque::from([(source.id.as_str(), None)]);
	while let Some((node_id, first_wire)) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		if node_id == target.id
			&& first_wire.is_some()
		{
			return first_wire;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if node_id != source.id && !is_sizing_pass_through(node) && !has_inline_protection(node) {
			continue;
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if has_dc_positive_end(view.nodes, other) {
				let next = far_node_id(other, node_id);
				if !seen.contains(next) {
					to_visit.push_back((next, first_wire.or(Some(other))));
				}
			}
		}
		if seen.len() > MOST_NODES_BETWEEN_DEVICES {
			return None;
		}
	}
	None
}

/// Two devices: what protects each's feed by its own port's class, then inline protection on the way between them or on their DC+ wires.
fn from_devices<'a>(wire: &'a Wire, source: &'a DiagramNode, target: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<ReturnFeed> {
	let view = inputs.view;
	let inline = |other: &Wire, node_id: &str| inline_protection_beyond(other, node_id, view).map(|protection| found(protection.rating_amps, protection.label.to_string()));
	for device in [source, target] {
		let port_id = own_port_id(wire, &device.id);
		if port_named(device, port_id).is_some()
			&& let Some(feed) = from_feed_protection(device, port_class(device, port_id), inputs)
		{
			return Some(feed);
		}
	}
	if let Some(first) = first_wire_towards(source, target, inputs)
		&& let Some(feed) = inline(first, &source.id).or_else(|| inline(first, &target.id))
	{
		return Some(feed);
	}
	[source, target].into_iter().find_map(|device| {
		powered_wires_at(inputs.netlist, &device.id).into_iter().map(|other| &view.wires[other]).filter(|other| has_dc_positive_end(view.nodes, other)).find_map(|other| inline(other, &device.id))
	})
}

/// Two wiring parts: the first device going out from the source's.
fn first_device_from<'a>(start: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<&'a DiagramNode> {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::new();
	let mut to_visit: VecDeque<&str> = VecDeque::from([start.id.as_str()]);
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if !is_wiring_part(node) {
			return Some(node);
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let next = far_node_id(&view.wires[other], node_id);
			if !seen.contains(next) {
				to_visit.push_back(next);
			}
		}
		if seen.len() > MOST_NODES_TO_DEVICE {
			return None;
		}
	}
	None
}

pub(super) fn return_feed<'a>(wire: &'a Wire, inputs: &DesignInputs<'_, 'a>) -> Option<ReturnFeed> {
	let source = find_node(inputs.view, &wire.source_node_id)?;
	let target = find_node(inputs.view, &wire.target_node_id)?;
	if let Some(settled) = from_fuse_box(wire, source, target, inputs) {
		return settled;
	}
	if let Some(feed) = from_distributor(wire, source, target, inputs).or_else(|| from_device_on_wiring(wire, source, target, inputs)) {
		return Some(feed);
	}
	if is_device(source)
		&& is_device(target)
		&& let Some(feed) = from_positive_between(source, target, inputs).or_else(|| from_devices(wire, source, target, inputs))
	{
		return Some(feed);
	}
	if !is_wiring_part(source) || !is_wiring_part(target) {
		return None;
	}
	let device = first_device_from(source, inputs)?;
	distributor_slot(device, inputs).or_else(|| from_feed_protection(device, None, inputs))
}
