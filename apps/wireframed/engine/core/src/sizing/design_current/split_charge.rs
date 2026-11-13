//! A DC+ wire with no fuse, leading to a split-charge device: it carries what charges through that device, unless what's on the
//! device's far side draws more.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use crate::capabilities::key_capabilities;
use crate::diagram::{DiagramNode, PortRole, Wire};
use crate::diagram_cache::has_port_type;
use crate::distributor_connections::dc_appliances;
use crate::jsinterop::{number_to_string, to_fixed};
use crate::simulation::ratings::{charger_output_rating, is_acdc_charger, is_charge_controller_like, is_dcdc, is_inverter};
use crate::sizing::cable_demand::DeviceFigures;
use crate::sizing::demand::CurrentReading;
use crate::sizing::design_current::{DesignCurrent, DesignInputs, far_node_id, find_node, has_inline_protection, node_label, own_port_id, port_named, powered_wires_at, rounded};
use crate::sizing::netlist::wire_ends;
use crate::switch_topology::switch_path_exists;
use crate::tables::archetypes::Archetype;
use crate::vehicle_side::is_sizing_pass_through;
use crate::wire_sizing::cable::CurrentSource;

const MOST_NODES_TO_SPLIT: usize = 25;

fn is_split_charger(node: &DiagramNode) -> bool {
	key_capabilities(node).is_vsr
}

fn passes_on_the_way(node: &DiagramNode) -> bool {
	(has_inline_protection(node) || is_sizing_pass_through(node)) && !key_capabilities(node).is_busbar
}

/// The split-charge device at one end of a wire or through inline parts from it, with the port the wire's circuit reaches it on.
fn split_from<'a>(start: &'a str, start_port: &'a str, wire: &'a Wire, inputs: &DesignInputs<'_, 'a>) -> Option<(&'a DiagramNode, &'a str)> {
	let view = inputs.view;
	let first = find_node(view, start)?;
	if is_split_charger(first) {
		return Some((first, start_port));
	}
	if !passes_on_the_way(first) {
		return None;
	}
	let mut seen: BTreeSet<&str> = BTreeSet::from([far_node_id(wire, start)]);
	let mut to_visit: VecDeque<(&str, &str, &str)> = VecDeque::from([(start, start_port, wire.id.as_str())]);
	while let Some((node_id, arrived_on, arrived_by)) = to_visit.pop_front() {
		if !seen.insert(node_id) || seen.len() > MOST_NODES_TO_SPLIT + 1 {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if other.id == arrived_by {
				continue;
			}
			let port_id = own_port_id(other, node_id);
			if !port_named(node, port_id).is_some_and(|port| has_port_type(port, "DC+")) || !switch_path_exists(node, arrived_on, port_id) {
				continue;
			}
			let next_id = far_node_id(other, node_id);
			if seen.contains(next_id) {
				continue;
			}
			let Some(next) = find_node(view, next_id) else { continue };
			let next_port = own_port_id(other, next_id);
			if is_split_charger(next) {
				return Some((next, next_port));
			}
			if passes_on_the_way(next) {
				to_visit.push_back((next_id, next_port, &other.id));
			}
		}
	}
	None
}

#[derive(Clone)]
struct ChargeSource {
	amps: f64,
	label: String,
	is_alternator: bool,
}

/// What's behind one way into a split-charge device, by node id.
#[derive(Default)]
struct Behind {
	sources: BTreeMap<String, ChargeSource>,
	has_house_battery: bool,
	has_battery: bool,
}

fn what_charges<'a>(starts: Vec<(&'a str, &'a str)>, mut seen: BTreeSet<&'a str>, inputs: &DesignInputs<'_, 'a>) -> Behind {
	let view = inputs.view;
	let figures = inputs.figures();
	let mut behind = Behind::default();
	let mut to_visit: VecDeque<(&str, &str)> = starts.into();
	while let Some((node_id, arrived_on)) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		let capabilities = key_capabilities(node);
		if capabilities.is_battery {
			behind.has_battery = true;
			behind.has_house_battery |= !capabilities.is_starter_battery;
		}
		let amps = if capabilities.is_alternator || is_charge_controller_like(node, &capabilities) || is_acdc_charger(node, &capabilities) {
			figures.current(node, inputs.voltage, true)
		} else if capabilities.is_inverter_charger {
			charger_output_rating(node)
		} else {
			None
		};
		if let Some(amps) = amps.filter(|amps| *amps > 0.0) {
			let label = format!("{} {}A", node_label(node, "source"), number_to_string(amps));
			behind.sources.insert(node_id.to_string(), ChargeSource { amps, label, is_alternator: capabilities.is_alternator });
		}
		if (is_dcdc(node) && !capabilities.is_vsr) || is_inverter(node) {
			continue;
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			let port_id = own_port_id(other, node_id);
			if !port_named(node, port_id).is_some_and(|port| has_port_type(port, "DC+")) || !switch_path_exists(node, arrived_on, port_id) {
				continue;
			}
			let next = far_node_id(other, node_id);
			if !seen.contains(next) {
				to_visit.push_back((next, own_port_id(other, next)));
			}
		}
	}
	behind
}

fn total(sources: &BTreeMap<String, ChargeSource>) -> f64 {
	sources.values().fold(-0.0, |sum, source| sum + source.amps)
}

/// Which sources charge through the device: for a diode, those on ports with an alternator; otherwise those of the side with
/// a house battery opposite them, or of the larger side if that says nothing.
fn charging_sources(split: &DiagramNode, own_port: &str, rows: &[(&str, Behind)]) -> BTreeMap<String, ChargeSource> {
	let union = |rows: &mut dyn Iterator<Item = &(&str, Behind)>| {
		let mut sources = BTreeMap::new();
		for (_, row) in rows {
			sources.extend(row.sources.iter().map(|(id, source)| (id.clone(), source.clone())));
		}
		sources
	};
	if split.archetype_of_component() == Some(Archetype::SplitChargeDiode) {
		let with_alternator = union(&mut rows.iter().filter(|(_, row)| row.sources.values().any(|source| source.is_alternator)));
		if !with_alternator.is_empty() || rows.iter().any(|(_, row)| row.sources.values().any(|source| source.is_alternator)) {
			return with_alternator;
		}
	}
	let own = union(&mut rows.iter().filter(|(port, _)| *port == own_port));
	let others = union(&mut rows.iter().filter(|(port, _)| *port != own_port));
	let own_has_house = rows.iter().any(|(port, row)| *port == own_port && row.has_house_battery);
	let others_have_house = rows.iter().any(|(port, row)| *port != own_port && row.has_house_battery);
	let first = if others_have_house { own.clone() } else { BTreeMap::new() };
	let second = if own_has_house { others.clone() } else { BTreeMap::new() };
	let chosen = if total(&first) >= total(&second) { first } else { second };
	if total(&chosen) > 0.0 {
		return chosen;
	}
	if total(&own) >= total(&others) { own } else { others }
}

/// What the users on a fuse box's own side take, unless the wire comes in on one of its outlets.
fn users_on_board(split: &DiagramNode, own_port: &str, inputs: &DesignInputs<'_, '_>) -> f64 {
	let view = inputs.view;
	if !key_capabilities(split).is_fuse_box || split.ports.iter().any(|port| port.id == own_port && port.role == Some(PortRole::Out)) {
		return 0.0;
	}
	let draw = |id: &str| -> f64 {
		let Some(node) = find_node(view, id) else { return 0.0 };
		let capabilities = key_capabilities(node);
		if capabilities.is_alternator || is_charge_controller_like(node, &capabilities) || is_acdc_charger(node, &capabilities) || capabilities.is_inverter_charger || (is_dcdc(node) && !capabilities.is_vsr) {
			return 0.0;
		}
		CurrentReading::Catalogue.current(node, inputs.voltage).filter(|amps| *amps > 0.0 && amps.is_finite()).unwrap_or(0.0)
	};
	dc_appliances(split, view).iter().fold(-0.0, |sum, appliance| {
		let amps = if let Some(branches) = appliance.grouped_strings.as_ref().filter(|branches: &&Vec<Vec<String>>| !branches.is_empty()) {
			branches.iter().fold(-0.0, |sum: f64, branch: &Vec<String>| sum + branch.iter().fold(0.0, |most: f64, id| most.max(draw(id))))
		} else if let Some(grouped) = appliance.grouped_nodes.as_ref().filter(|grouped| !grouped.is_empty()) {
			grouped.iter().fold(-0.0, |sum, part| sum + draw(&part.node_id))
		} else {
			draw(&appliance.node_id)
		};
		sum + amps
	})
}

pub(super) fn charging_through_split<'a>(wire: &'a Wire, inputs: &DesignInputs<'_, 'a>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let (source, target) = wire_ends(view.nodes, wire);
	if !source.is_some_and(|end| end.is("DC+")) || !target.is_some_and(|end| end.is("DC+")) {
		return None;
	}
	let ends = [(wire.source_node_id.as_str(), wire.source_port_id.as_str()), (wire.target_node_id.as_str(), wire.target_port_id.as_str())];
	let (end_id, split, own_port) = ends.into_iter().find_map(|(end_id, port)| split_from(end_id, port, wire, inputs).map(|(split, own_port)| (end_id, split, own_port)))?;
	let far_id = far_node_id(wire, end_id);
	let behind_wire = what_charges(vec![(far_id, own_port_id(wire, far_id))], BTreeSet::from([split.id.as_str(), end_id]), inputs);
	if !behind_wire.has_battery && behind_wire.sources.is_empty() {
		return None;
	}
	let at_split = powered_wires_at(inputs.netlist, &split.id);
	let rows: Vec<(&str, Behind)> = split
		.ports
		.iter()
		.filter(|port| has_port_type(port, "DC+"))
		.map(|port| {
			let starts = at_split.iter().map(|&other| &view.wires[other]).filter(|other| own_port_id(other, &split.id) == port.id).map(|other| {
				let far = far_node_id(other, &split.id);
				(far, own_port_id(other, far))
			});
			(port.id.as_str(), what_charges(starts.collect(), BTreeSet::from([split.id.as_str()]), inputs))
		})
		.collect();
	let sources = charging_sources(split, own_port, &rows);
	let charging = total(&sources);
	let users = users_on_board(split, own_port, inputs);
	if charging <= 0.0 && users <= 0.0 {
		return None;
	}
	let buffers = &inputs.buffers;
	let from_users = users * buffers.non_continuous;
	let from_charging = charging * buffers.continuous;
	let (current_a, detail) = if from_users > from_charging {
		let current_a = from_users.ceil();
		(current_a, format!("Users on {} ({}A) outdraw the charging current through it ({}A): {}A × {} = {}A", node_label(split, "distribution box"), rounded(users), rounded(charging), rounded(users), to_fixed(buffers.non_continuous, 2), number_to_string(current_a)))
	} else {
		let current_a = from_charging.ceil();
		let labels = sources.values().map(|source| source.label.as_str()).collect::<Vec<_>>().join(" + ");
		(current_a, format!("Charging current through {} ({labels}): {}A × {} = {}A", node_label(split, "split-charge device"), number_to_string(charging), number_to_string(buffers.continuous), number_to_string(current_a)))
	};
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::UpstreamSum })
}
