//! Which batteries belong to the vehicle's starting side rather than the house bank.
//!
//! A battery counts as vehicle side if the positive conductor reaches a cranking load before it reaches anything that
//! feeds the house, or if it's on the input side of a DC-DC charger and not on any charger's output side. Batteries joined
//! in series with one of those come along with it.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use crate::capabilities::{Capabilities, key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, PortRole, Wire};
use crate::diagram_cache::{DiagramView, other_end, port_is, view_cache};
use crate::spec::component_spec;
use crate::tables::archetypes::Archetype;

/// A walk gives up once it has seen this many nodes.
const REACH_WALK_LIMIT: usize = 200;
const CHARGER_SIDE_WALK_LIMIT: usize = 400;

/// What a walk from a battery along DC+ found.
#[derive(Clone, Copy)]
struct Reach {
	vehicle_source: bool,
	house_side: bool,
}

/// The vehicle-side batteries. If that would be every battery, none are: a bank has to be left over for the distinction to mean anything.
pub fn vehicle_batteries(view: DiagramView<'_>) -> BTreeSet<String> {
	match view_cache::in_force(view) {
		Some(cache) => cache.vehicle_batteries.get_or_init(|| work_out_vehicle_batteries(view)).clone(),
		None => work_out_vehicle_batteries(view),
	}
}

fn work_out_vehicle_batteries(view: DiagramView<'_>) -> BTreeSet<String> {
	let nodes = &view.nodes;
	let batteries: Vec<&DiagramNode> = nodes.iter().filter(|node| key_capabilities(node).is_battery).collect();
	if batteries.len() < 2 {
		return BTreeSet::new();
	}
	let chargers: Vec<&DiagramNode> = nodes.iter().filter(|node| is_charger_between_sides(node)).collect();
	if chargers.is_empty() && !nodes.iter().any(is_vehicle_source) {
		return BTreeSet::new();
	}

	let reaches: BTreeMap<&str, Reach> = batteries.iter().map(|battery| (battery.id.as_str(), walk_from_battery(battery, view))).collect();
	let mut vehicle: BTreeSet<String> =
		batteries.iter().filter(|battery| reaches[battery.id.as_str()].vehicle_source && !reaches[battery.id.as_str()].house_side).map(|battery| battery.id.clone()).collect();

	let (charger_inputs, charger_outputs) = batteries_either_side_of_chargers(&chargers, view);
	let is_house_side = |id: &str| reaches.get(id).is_none_or(|reach| reach.house_side);
	vehicle.extend(charger_inputs.difference(&charger_outputs).filter(|id| !is_house_side(id)).cloned());

	add_series_partners(&mut vehicle, view);

	if batteries.iter().all(|battery| key_capabilities(battery).is_starter_battery || vehicle.contains(&battery.id)) {
		return BTreeSet::new();
	}
	vehicle
}

/// Whether a battery is on the vehicle side: marked as a starter battery, or found to be by `vehicle_batteries`.
pub fn is_vehicle_battery(node: &DiagramNode, vehicle: &BTreeSet<String>) -> bool {
	let capabilities = key_capabilities(node);
	capabilities.is_battery && (capabilities.is_starter_battery || vehicle.contains(&node.id))
}

/// The id of each vehicle-side battery, in diagram order.
pub fn vehicle_battery_node_ids(view: DiagramView<'_>) -> Vec<&str> {
	let vehicle = vehicle_batteries(view);
	view.nodes.iter().filter(|node| is_vehicle_battery(node, &vehicle)).map(|node| node.id.as_str()).collect()
}

/// A DC-DC charger that sits between two sides. A voltage-sensitive relay only joins them.
fn is_charger_between_sides(node: &DiagramNode) -> bool {
	is_dcdc_charger(node) && !key_capabilities(node).is_vsr
}

fn is_dcdc_charger(node: &DiagramNode) -> bool {
	key_capabilities(node).is_dcdc_charger || node.data.category.as_deref() == Some("dcdc-chargers")
}

/// What only a vehicle's own electrics have.
fn is_vehicle_source(node: &DiagramNode) -> bool {
	key_capabilities(node).is_cranking_load || node.archetype_of_component() == Some(Archetype::Ignition)
}

fn is_inverter(node: &DiagramNode) -> bool {
	key_capabilities(node).is_inverter || node.data.category.as_deref() == Some("inverters")
}

fn is_source_side_distributor(node: &DiagramNode) -> bool {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor.is_some_and(|distributor| distributor.source_side)
}

fn has_inline_protection(node: &DiagramNode) -> bool {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).protection.is_some_and(|protection| protection.inline == Some(true))
}

pub fn is_sizing_pass_through(node: &DiagramNode) -> bool {
	if component_spec(node.data.component_id.as_deref().unwrap_or("")).sizing_pass_through == Some(true) {
		return true;
	}
	let capabilities = node_capabilities(node);
	capabilities.is_pass_through_control || capabilities.is_wire_junction
}

fn is_plain_isolator(capabilities: &Capabilities) -> bool {
	capabilities.is_isolation_switch && !capabilities.is_selector_switch
}

/// A shunt by what it can do, or failing that by its name.
pub fn is_shunt(node: &DiagramNode) -> bool {
	key_capabilities(node).is_shunt || node.component_key().contains("shunt")
}

/// Whether reaching this node means the walk has left the vehicle side and come to something that feeds the house.
fn feeds_house(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	if capabilities.is_busbar
		|| node_capabilities(node).is_fuse_box
		|| is_source_side_distributor(node)
		|| capabilities.is_lynx_power_in
		|| is_inverter(node)
		|| capabilities.is_inverter_charger
	{
		return true;
	}
	is_sizing_pass_through(node) && !is_plain_isolator(&capabilities) && !has_inline_protection(node) && !is_dcdc_charger(node)
}

/// Whether a walk carries on through this node on its way out of a battery.
fn passes_toward_loads(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	if capabilities.is_battery || feeds_house(node) {
		return false;
	}
	is_plain_isolator(&capabilities) || has_inline_protection(node) || is_shunt(node)
}

/// Whether a walk carries on through this node on a charger's output side. Busbars and distributors count here, unlike on the input side.
fn passes_on_charger_output(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	if capabilities.is_battery || is_dcdc_charger(node) {
		return false;
	}
	passes_toward_loads(node) || capabilities.is_busbar || is_source_side_distributor(node) || capabilities.is_lynx_power_in || is_shunt(node)
}

fn walk_from_battery(battery: &DiagramNode, view: DiagramView<'_>) -> Reach {
	let mut reach = Reach { vehicle_source: false, house_side: false };
	let mut seen = BTreeSet::from([battery.id.as_str()]);
	let mut queue = VecDeque::from([battery]);
	while let Some(current) = queue.pop_front() {
		for wire in view.wires {
			let Some(end) = other_end(wire, &current.id) else { continue };
			if !port_is(current, end.own_port_id, "DC+") || seen.contains(end.node_id) {
				continue;
			}
			let Some(next) = view_cache::first_node(view.nodes, end.node_id) else { continue };
			if !port_is(next, end.port_id, "DC+") {
				continue;
			}
			seen.insert(&next.id);
			if is_vehicle_source(next) {
				reach.vehicle_source = true;
			} else if feeds_house(next) {
				reach.house_side = true;
			} else if passes_toward_loads(next) {
				queue.push_back(next);
			}
		}
		if seen.len() > REACH_WALK_LIMIT {
			break;
		}
	}
	reach
}

/// The batteries on each side of the chargers. A charger with nothing found on its output side says nothing about either side.
fn batteries_either_side_of_chargers(chargers: &[&DiagramNode], view: DiagramView<'_>) -> (BTreeSet<String>, BTreeSet<String>) {
	let mut all_inputs = BTreeSet::new();
	let mut all_outputs = BTreeSet::new();
	for charger in chargers {
		let mut inputs = BTreeSet::new();
		let mut outputs = BTreeSet::new();
		for wire in view.wires {
			let Some(end) = other_end(wire, &charger.id) else { continue };
			let Some(port) = charger.port(end.own_port_id).filter(|_| port_is(charger, end.own_port_id, "DC+")) else { continue };
			match port.role {
				Some(PortRole::In) => inputs.append(&mut batteries_beyond(end.node_id, &charger.id, view, passes_toward_loads)),
				Some(PortRole::Out | PortRole::Bat) => outputs.append(&mut batteries_beyond(end.node_id, &charger.id, view, passes_on_charger_output)),
				_ => {}
			}
		}
		if !outputs.is_empty() {
			all_inputs.append(&mut inputs);
			all_outputs.append(&mut outputs);
		}
	}
	(all_inputs, all_outputs)
}

/// The batteries reached along DC+ from `start`, not going back through `from`.
fn batteries_beyond(start: &str, from: &str, view: DiagramView<'_>, passes: fn(&DiagramNode) -> bool) -> BTreeSet<String> {
	let mut found = BTreeSet::new();
	let mut seen = BTreeSet::from([from]);
	let mut queue = VecDeque::from([start]);
	while let Some(id) = queue.pop_front() {
		if !seen.insert(id) {
			continue;
		}
		let Some(node) = view_cache::first_node(view.nodes, id) else { continue };
		if key_capabilities(node).is_battery {
			found.insert(node.id.clone());
			continue;
		}
		if !passes(node) {
			continue;
		}
		for wire in view.wires {
			let Some(end) = other_end(wire, &node.id) else { continue };
			if port_is(node, end.own_port_id, "DC+") && !seen.contains(end.node_id) {
				queue.push_back(end.node_id);
			}
		}
		if seen.len() > CHARGER_SIDE_WALK_LIMIT {
			break;
		}
	}
	found
}

/// Batteries in series with one in the set are in the set too.
fn add_series_partners(vehicle: &mut BTreeSet<String>, view: DiagramView<'_>) {
	let mut queue: VecDeque<String> = vehicle.iter().cloned().collect();
	while let Some(id) = queue.pop_front() {
		let Some(current) = view_cache::first_node(view.nodes, &id) else { continue };
		let partners: Vec<&str> = view.wires.iter().filter_map(|wire| series_partner(wire, current, view)).collect();
		for partner in partners {
			if vehicle.insert(partner.to_string()) {
				queue.push_back(partner.to_string());
			}
		}
	}
}

/// The battery this wire joins `current` to, if it runs from one's DC+ to the other's DC-.
fn series_partner<'a>(wire: &Wire, current: &DiagramNode, view: DiagramView<'a>) -> Option<&'a str> {
	let end = other_end(wire, &current.id)?;
	let other = view_cache::first_node(view.nodes, end.node_id).filter(|node| key_capabilities(node).is_battery)?;
	let joins = |own: &str, theirs: &str| port_is(current, end.own_port_id, own) && port_is(other, end.port_id, theirs);
	(joins("DC+", "DC-") || joins("DC-", "DC+")).then_some(other.id.as_str())
}
