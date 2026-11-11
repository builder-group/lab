//! The rules, in the order they run. See `RULES`. Those about a cable against its sizing are in `cable_rules`.

use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};

use serde_json::Value;

use crate::auto_distributor_fuses::{fuse_side_of_converter, parallel_battery_legs, way_limit};
use crate::auto_fuse_sizing::converter_draw_amps;
use crate::capabilities::{key_capabilities, node_capabilities};
use crate::circuit_runs::{CircuitKind, trace_circuit_runs};
use crate::component_checks::{ac_voltage, data_number, says_no, series_strings, system_voltage};
use crate::diagram::{DiagramNode, DistributorFuse, Port, PortRole, Wire};
use crate::distributor_connections::{components_by_port, dc_appliances};
use crate::diagram_cache::{view_cache, DiagramView, conductor_among, effective_parallel_count, has_port_type, is_plain_ground_link, other_end, port_is};
use crate::jsinterop::{math_max, math_min, math_round, number_to_string, parse_float, to_fixed, value_to_string};
use crate::simulation::ratings::{dcdc_changes_voltage, dcdc_volts, is_charge_controller_like, property_id, voltage_range};
use crate::shared_sizing::{TallyOptions, device_tally_at};
use crate::sizing::cable_demand::{converted_current, fuse_box_own_draw};
use crate::sizing::demand::DeviceTally;
use crate::sizing::netlist::{EndType, find_path, find_path_avoiding, find_pv_path_avoiding, raw_wire_ends, wire_ends};
use crate::switch_topology::{is_earth, joined_in_every_position, ordinals_are_circuits, pass_through_path_exists, port_terminals, switch_path_exists, switched_conductor, topology_of};
use crate::property_values::extract_leading_number;
use crate::pv_string_slots::{fuse_position, pv_positions, way_value_reaching};
use crate::solar_strings::{SolarString, detect_string_configuration, panel_rated_power, string_electrical_summary};
use crate::property_registry::{base_id, concept_number, locate_property, property_number, property_text};
use crate::spec::{ac_bonds_neutral, component_spec};
use crate::tables::component_spec::{DistributorKind, Protects};
use crate::tables::conductor_types::{self, Polarity};
use crate::tables::port_types;
use crate::vehicle_side::is_shunt;
use crate::validation::{Context, THRESHOLDS, cable_rules};
use crate::validation::facts::{NodeFacts, device_current, inverter_draw, display_name, display_name_or_undefined, fuse_advice, is_chassis_ground, is_consumer_unit, is_inverter, is_leisure_battery, label_or, next_fuse_size, starting_current, switch_rating};
use crate::validation::paths::{Carries, ac_line, ac_line_neutral_or_earth, dc_branches_protected, dc_negative, dc_or_pv_positive, dc_positive, dc_rail, every_way_through, neutral, on_fused_slot, on_fused_slot_or_inline_fuse, protects_overcurrent, pv_negative_side, pv_or_dc, pv_positive_side, reaches, reaches_avoiding, wire_carries};
use crate::validation::issue::{ActionButton, AutoFix, Issue};
use crate::wire_sizing::ac_demand::{AcPartKind, AcWalk, is_ac_wire, parts_past_end};
use crate::wire_sizing::effective_voltage::power_wires_at;
use crate::wire_sizing::{SizingBuffers, cold_voc_multiplier};

pub type Rule = fn(&Context) -> Vec<Issue>;

/// Every rule, in the order they run.
pub const RULES: &[(&str, Rule)] = &[
	("R-01", battery_without_primary_fuse),
	("R-02", inverter_without_protection),
	("R-03", dcdc_without_protection),
	("R-04", mppt_output_unprotected),
	("R-05", high_current_without_protection),
	("R-06", solar_direct_to_battery),
	("R-07", alternator_direct_to_leisure),
	("R-08", chemistry_mismatch),
	("R-09", cable_rules::undersized_cable),
	("R-10", cable_rules::fuse_cable_mismatch),
	("R-12", solar_without_isolator),
	("R-13", dc_load_without_fuse),
	("R-14", shore_without_ac_protection),
	("R-15", ac_charger_output_unprotected),
	("R-16", no_battery_isolation),
	("R-17", parallel_strings_unprotected),
	("R-18", ground_point),
	("R-19", load_bypasses_shunt),
	("R-21", cable_rules::cable_size_missing),
	("R-22", inverter_without_ac_protection),
	("R-23", ac_charger_without_dc_protection),
	("R-24", fuse_on_negative_wire),
	("R-25", inverter_oversized),
	("R-26", pv_voltage_over_limit),
	("R-27", mixed_panel_types),
	("R-28", consumer_unit_ground),
	("R-30", mismatched_batteries),
	("R-31", distributor_rating_exceeded),
	("R-32", fuse_undersized_for_device),
	("R-33", voltage_mismatch),
	("R-34", charge_current_over_limit),
	("R-35", array_current_over_limit),
	("R-36", cable_lengths_missing),
	("R-37", isolator_undersized),
	("R-38", main_fuse_undersized),
	("R-39", distributor_fuse_undersized),
	("R-40", inverter_without_isolator),
	("R-41", cable_rules::undersized_wire),
	("R-42", multiple_neutral_bonds),
	("R-43", rcd_on_floating_neutral),
	("R-53", component_voltage_mismatch),
	("R-54", ground_bond_undersized),
	("R-58", load_over_discharge_limit),
	("R-59", nmea_terminators),
	("R-60", nmea_powered_tee),
	("R-61", powered_tee_unfused),
	("R-70", parallel_common_fuse),
	("R-71", parallel_not_identical),
	("R-72", parallel_below_nec_minimum),
	("R-73", cable_rules::large_cable),
	("R-74", ac_sources_without_selector),
	("R-75", selector_combines_mismatched),
	("R-76", ac_selector_undersized),
	("R-77", series_string_closed_loop),
	("R-78", battery_without_bms),
	("R-79", fuse_box_overloaded),
	("R-80", circuit_over_box_rating),
	("R-81", selector_stud_unplaced),
	("R-82", comb_busbar_overloaded),
];

/// The first wire on this port of this node.
fn wire_on_port<'a>(context: &Context<'a>, node_id: &str, port_id: &str) -> Option<&'a Wire> {
	context.wires.iter().find(|wire| (wire.source_node_id == node_id && wire.source_port_id == port_id) || (wire.target_node_id == node_id && wire.target_port_id == port_id))
}

/// A fuse, breaker or fuse box.
fn is_dc_protection(facts: &NodeFacts) -> bool {
	facts.is_fuse_box || facts.is_dc_fuse_or_breaker || facts.is_inline_fuse
}

/// The first part going out of this node's first port of the type that isn't a busbar, shunt or isolator: a walk ends at the
/// first such part it comes to, whether or not that's protection. Only the first wire on that port is followed out of the node.
fn first_part_past_port<'a>(context: &Context<'a>, node: &DiagramNode, port_type: &str) -> Option<&'a DiagramNode> {
	let port = node.ports.iter().find(|port| has_port_type(port, port_type))?;
	let wire = wire_on_port(context, &node.id, &port.id)?;
	let mut visited: HashSet<&str> = HashSet::from([node.id.as_str()]);
	let mut queue = VecDeque::from([other_end(wire, &node.id)?.node_id]);
	while let Some(id) = queue.pop_front() {
		if !visited.insert(id) {
			continue;
		}
		let Some(reached) = context.node(id) else { continue };
		let facts = context.facts(reached);
		if is_dc_protection(facts) {
			return Some(reached);
		}
		if !(facts.is_busbar || facts.is_negative_busbar || facts.is_shunt || facts.is_isolation_switch) {
			return Some(reached);
		}
		for wire in context.wires {
			let Some(next) = other_end(wire, id) else { continue };
			if !visited.contains(next.node_id) {
				queue.push_back(next.node_id);
			}
		}
	}
	None
}

/// Panels with a way to this controller that doesn't pass through another controller.
fn panels_feeding<'a>(context: &Context<'a>, controller: &DiagramNode) -> Vec<&'a DiagramNode> {
	let other_controllers: BTreeSet<String> = context.nodes_where(|facts| facts.is_charge_controller).iter().filter(|other| other.id != controller.id).map(|other| other.id.clone()).collect();
	context.nodes.iter().filter(|node| key_capabilities(node).is_solar_panel && find_pv_path_avoiding(&node.id, &controller.id, context.view(), Some(&other_controllers)).is_some()).collect()
}

/// The buffer rules size a continuous current by.
fn continuous_buffer(context: &Context) -> f64 {
	SizingBuffers::from_args(context.options.buffers.as_ref()).continuous
}

/// The node a device's DC+ side first leads to: the far end of the first wire on the first of its DC+ ports that has one.
/// With a duplicate id, the ports are the first node's.
fn next_on_dc_positive<'a>(context: &Context<'a>, device: &DiagramNode) -> Option<&'a DiagramNode> {
	let device = context.node(&device.id)?;
	for port in device.ports.iter().filter(|port| has_port_type(port, "DC+")) {
		let Some(wire) = wire_on_port(context, &device.id, &port.id) else { continue };
		if let Some(next) = other_end(wire, &device.id).and_then(|far| context.node(far.node_id)) {
			return Some(next);
		}
	}
	None
}

/// Whether a busbar has a fuse or breaker on it, wired directly or on the DC+ way to something else on it, leaving out the
/// given device.
fn busbar_has_fuse(context: &Context, busbar: &DiagramNode, device_id: &str) -> bool {
	for wire in context.wires {
		let Some(far) = other_end(wire, &busbar.id).filter(|far| far.node_id != device_id) else { continue };
		let Some(node) = context.node(far.node_id) else { continue };
		if key_capabilities(node).is_dc_fuse_or_breaker {
			return true;
		}
		let Some(path) = find_path(far.node_id, &busbar.id, context.view(), dc_positive) else { continue };
		if path.len() >= 3 && path[1..path.len() - 1].iter().any(|id| context.node(id).is_some_and(|node| key_capabilities(node).is_dc_fuse_or_breaker)) {
			return true;
		}
	}
	false
}

/// Unique far ends of the wires on a device's DC+ ports, in the order its ports and then the wires come. With a duplicate
/// id, the ports are the first node's.
fn neighbours_on_dc_positive<'a>(context: &Context<'a>, device: &DiagramNode) -> Vec<&'a DiagramNode> {
	let mut found: Vec<&DiagramNode> = Vec::new();
	let Some(device) = context.node(&device.id) else { return found };
	for port in device.ports.iter().filter(|port| has_port_type(port, "DC+")) {
		for wire in context.wires {
			let on_port = (wire.source_node_id == device.id && wire.source_port_id == port.id) || (wire.target_node_id == device.id && wire.target_port_id == port.id);
			if !on_port {
				continue;
			}
			let Some(far) = other_end(wire, &device.id).and_then(|far| context.node(far.node_id)) else { continue };
			if !found.iter().any(|known| known.id == far.id) {
				found.push(far);
			}
		}
	}
	found
}

/// Whether a fuse or breaker can be found from `start`, through isolators and shunts along DC+ ports, not going back through
/// `device`.
fn fuse_past_switchgear(context: &Context, start: &DiagramNode, device: &DiagramNode) -> bool {
	fuse_beyond(context, &start.id, &[device.id.as_str()])
}

/// The same from an id, not going back through any of these nodes.
fn fuse_beyond(context: &Context, start: &str, not_through: &[&str]) -> bool {
	let mut visited: HashSet<&str> = not_through.iter().copied().collect();
	let mut queue = VecDeque::from([start]);
	while let Some(id) = queue.pop_front() {
		if !visited.insert(id) {
			continue;
		}
		let Some(node) = context.node(id) else { continue };
		let capabilities = key_capabilities(node);
		if capabilities.is_dc_fuse_or_breaker {
			return true;
		}
		if !is_shunt(node) && !capabilities.is_isolation_switch {
			continue;
		}
		for wire in context.wires {
			let Some(far) = other_end(wire, id) else { continue };
			let (source, target) = wire_ends(context.nodes, wire);
			let near = if wire.source_node_id == id { source } else { target };
			if near.is_some_and(|end| end.is("DC+")) && !visited.contains(far.node_id) {
				queue.push_back(far.node_id);
			}
		}
	}
	false
}

/// What R-02 and R-03 ask of each thing wired to a device's DC+: it isn't protection itself, and doesn't lead to any.
fn neighbour_protects(context: &Context, next: &DiagramNode, device: &DiagramNode) -> bool {
	let facts = context.facts(next);
	if facts.is_dc_fuse_or_breaker || facts.is_lynx_distributor || facts.is_fused_busbar {
		return true;
	}
	if (facts.is_isolation_switch || facts.is_shunt) && fuse_past_switchgear(context, next, device) {
		return true;
	}
	every_way_through(context, &next.id, &device.id, dc_positive, |facts| facts.is_dc_fuse_or_breaker) || (facts.is_busbar && busbar_has_fuse(context, next, &device.id))
}

/// Two ids in sorted order, joined: the same whichever way round they come.
fn pair_key(first: &str, second: &str, separator: &str) -> String {
	let mut pair = [first, second];
	pair.sort_unstable();
	pair.join(separator)
}

/// R-02: each thing on an inverter's DC+ once, per pair of ids.
pub fn inverter_without_protection(context: &Context) -> Vec<Issue> {
	let buffer = continuous_buffer(context);
	let mut reported: HashSet<String> = HashSet::new();
	let mut issues = Vec::new();
	for inverter in context.nodes_where(|facts| facts.is_inverter) {
		let name = display_name(inverter);
		let volts = context.system_voltage();
		let advice = match context.facts(inverter).inverter_wattage.filter(|watts| *watts != 0.0 && volts != 0.0) {
			Some(watts) => {
				let sized = watts / volts * buffer;
				format!(
					" Use a {}A fuse ({}W ÷ {}V × {} = {}A; {}% headroom for continuous loads).",
					number_to_string(next_fuse_size(sized)),
					number_to_string(watts),
					number_to_string(volts),
					to_fixed(buffer, 2),
					number_to_string(math_round(sized)),
					number_to_string(math_round((buffer - 1.0) * 100.0)),
				)
			}
			None => String::new(),
		};
		let neighbours = neighbours_on_dc_positive(context, inverter);
		if neighbours.is_empty() {
			if inverter.ports.iter().any(|port| has_port_type(port, "DC+")) {
				let message = format!("{name} DC+ is not connected through a fuse or breaker.{advice}");
				let explanation = format!("Add a DC fuse or circuit breaker between {name}'s DC+ input and its power source.{advice} Place it as close to the power source as practical.");
				issues.push(Issue::new("R-02", message, vec![inverter.id.clone()], Vec::new()).with_explanation(explanation));
			}
			continue;
		}
		for next in neighbours {
			if neighbour_protects(context, next, inverter) || !reported.insert(pair_key(&inverter.id, &next.id, ":")) {
				continue;
			}
			let far_name = display_name(next);
			let message = format!("{name} is connected to {far_name} without a dedicated DC fuse or breaker.{advice}");
			let explanation = format!("Add a DC fuse or circuit breaker between {name} and {far_name}.{advice} Each inverter needs its own dedicated protection to isolate faults.");
			issues.push(Issue::new("R-02", message, vec![inverter.id.clone(), next.id.clone()], Vec::new()).with_explanation(explanation));
		}
	}
	issues
}

/// Whether a battery lies beyond this wire off the charger: the far end is one, or a DC+ way runs from there without going
/// back through the charger.
fn wire_leads_to_battery(context: &Context, wire: &Wire, charger: &DiagramNode) -> bool {
	let (source, target) = wire_ends(context.nodes, wire);
	let near = if wire.source_node_id == charger.id { source } else { target };
	let Some(far) = other_end(wire, &charger.id).filter(|_| near.is_some_and(|end| end.is("DC+"))) else { return false };
	let avoid = BTreeSet::from([charger.id.clone()]);
	context.nodes_where(|facts| facts.is_battery).iter().any(|battery| far.node_id == battery.id || find_path_avoiding(far.node_id, &battery.id, context.view(), Some(dc_positive), Some(&avoid)).is_some())
}

/// R-03: which way current runs on a wire goes by the charger's port it lands on, and a wire on the battery side says the
/// battery can feed a fault. Each wire is its own finding.
pub fn dcdc_without_protection(context: &Context) -> Vec<Issue> {
	let mut reported: HashSet<String> = HashSet::new();
	let mut issues = Vec::new();
	for charger in context.nodes_where(|facts| facts.is_dcdc_charger) {
		let name = display_name(charger);
		let advice = device_current(charger, context.system_voltage()).filter(|amps| *amps != 0.0).map_or(String::new(), |amps| fuse_advice(continuous_buffer(context), amps, " rated"));
		let on_dc: Vec<(&Wire, &DiagramNode)> = context.wires.iter().filter_map(|wire| {
			let far = other_end(wire, &charger.id)?;
			let (source, target) = wire_ends(context.nodes, wire);
			let near = if wire.source_node_id == charger.id { source } else { target };
			near.filter(|end| end.is("DC+"))?;
			Some((wire, context.node(far.node_id)?))
		}).collect();
		if on_dc.is_empty() {
			if charger.ports.iter().any(|port| has_port_type(port, "DC+")) {
				let message = format!("{name} DC+ is not connected through a fuse or breaker.{advice}");
				let explanation = format!("Add a DC fuse or circuit breaker on the DC+ wire feeding {name}.{advice} Place it as close to the power source as practical.");
				issues.push(Issue::new("R-03", message, vec![charger.id.clone()], Vec::new()).with_explanation(explanation));
			}
			continue;
		}
		for (wire, next) in on_dc {
			if neighbour_protects(context, next, charger) || !reported.insert(format!("{}|{}", pair_key(&charger.id, &next.id, ":"), wire.id)) {
				continue;
			}
			let far_name = display_name(next);
			let own_port = other_end(wire, &charger.id).and_then(|far| charger.port(far.own_port_id));
			let plain_explanation = format!("Add a DC fuse or circuit breaker between {name} and {far_name}.{advice}");
			let (message, explanation) = match own_port.map(|port| port.role) {
				Some(Some(PortRole::In)) => (
					format!("{name} input is connected to {far_name} without a dedicated DC fuse or breaker.{advice}"),
					format!("Add a DC fuse or circuit breaker between {name} and {far_name}, as close to {far_name} as practical.{advice}"),
				),
				Some(Some(PortRole::Out | PortRole::Load | PortRole::Bat)) if context.wires.iter().any(|other| other.id == wire.id && wire_leads_to_battery(context, other, charger)) => (
					format!("{name} output is connected to {far_name} without a dedicated DC fuse or breaker. The battery it charges can drive fault current back into that cable.{advice}"),
					format!("Add a DC fuse or circuit breaker between {name} and {far_name}, at the {far_name} end.{advice}"),
				),
				Some(Some(PortRole::Out | PortRole::Load | PortRole::Bat)) => (format!("{name} output is connected to {far_name} without a dedicated DC fuse or breaker.{advice}"), plain_explanation),
				_ => (format!("{name} is connected to {far_name} without a dedicated DC fuse or breaker.{advice}"), plain_explanation),
			};
			issues.push(Issue::new("R-03", message, vec![charger.id.clone(), next.id.clone()], vec![wire.id.clone()]).with_explanation(explanation));
		}
	}
	issues
}

/// A node standing between a source and a device as protection for it: a protection device other than an isolator, or a fuse
/// distributor, leaving out a source-side board's output.
fn stands_as_protection(node: &DiagramNode, facts: &NodeFacts) -> bool {
	if protects_overcurrent(facts) {
		return true;
	}
	let Some(distributor) = own_spec(node).distributor.filter(|distributor| matches!(distributor.protects, Protects::Ways | Protects::AnyBranch)) else { return false };
	let is_source_side_output = distributor.protects == Protects::Ways && distributor.source_side && node.ports.iter().any(|port| has_port_type(port, "DC+") && port.role == Some(PortRole::Out));
	!is_source_side_output
}

/// What a load draws for fusing: the larger of its rating and start-up current, and whether it's the start-up current.
fn load_current_for_fusing(context: &Context, node: &DiagramNode) -> Option<(f64, bool)> {
	let rated = device_current(node, context.system_voltage());
	let starting = starting_current(node);
	let (amps, is_peak) = match (rated, starting) {
		(Some(rated), Some(starting)) if starting > rated => (starting, true),
		(Some(rated), _) => (rated, false),
		(None, Some(starting)) => (starting, true),
		(None, None) => return None,
	};
	(amps != 0.0).then_some((amps, is_peak))
}

/// R-05: for a heavy load, the nearest house battery or busbar it reaches on DC+, nearer first and then by id, unless any of
/// them has protection on every way. Inverters and chargers have their own rules.
pub fn high_current_without_protection(context: &Context) -> Vec<Issue> {
	let sources: Vec<&DiagramNode> = context.nodes_where(|facts| facts.is_leisure_battery).into_iter().chain(context.nodes_where(|facts| facts.is_busbar)).collect();
	let mut issues = Vec::new();
	'devices: for device in context.nodes_where(|facts| facts.is_high_current_dc_device && !(facts.is_inverter || facts.is_dcdc_charger || facts.is_charge_controller || facts.is_acdc_charger)) {
		let mut nearest: Option<(usize, &str)> = None;
		for source in &sources {
			let Some(path) = find_path(&source.id, &device.id, context.view(), dc_positive) else { continue };
			let avoid: BTreeSet<String> = context.nodes.iter().filter(|node| node.id != source.id && node.id != device.id && stands_as_protection(node, context.facts(node))).map(|node| node.id.clone()).collect();
			let is_protected = find_path_avoiding(&source.id, &device.id, context.view(), Some(dc_positive), Some(&avoid)).is_none();
			if is_protected || dc_branches_protected(context, &device.id, &source.id) {
				continue 'devices;
			}
			let is_nearer = nearest.is_none_or(|(length, id)| path.len() < length || (path.len() == length && source.id.as_str() < id));
			if is_nearer {
				nearest = Some((path.len(), &source.id));
			}
		}
		let Some((_, source_id)) = nearest else { continue };
		let name = display_name(device);
		let advice = load_current_for_fusing(context, device).map_or(String::new(), |(amps, is_peak)| fuse_advice(continuous_buffer(context), amps, if is_peak { " start-up peak" } else { "" }));
		let far_name = context.node(source_id).map_or("power source", display_name);
		let message = format!("{name} is connected to {far_name} without dedicated protection.{advice}");
		let explanation = format!("Add a dedicated DC fuse or circuit breaker on the DC+ feed to {name}.{advice} Each high-current device needs its own protection to isolate faults.");
		issues.push(Issue::new("R-05", message, vec![device.id.clone(), source_id.to_string()], Vec::new()).with_explanation(explanation));
	}
	issues
}

/// R-04: a controller's DC+ needs a fuse between it and whatever it leads to. A fuse on it counts unless it's a solar
/// controller's fuse with no DC+ on it, which is the fuse on the PV side.
pub fn mppt_output_unprotected(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for controller in context.nodes_where(|facts| facts.is_charge_controller) {
		let name = display_name(controller);
		let advice = context.facts(controller).controller_max_current.filter(|amps| *amps != 0.0).map_or(String::new(), |amps| fuse_advice(continuous_buffer(context), amps, " rated charge current"));
		let Some(next) = next_on_dc_positive(context, controller) else {
			if controller.ports.iter().any(|port| has_port_type(port, "DC+")) {
				let message = format!("{name} DC+ output is not connected through a fuse or breaker.{advice}");
				let explanation = format!("Add a DC fuse or circuit breaker between {name}'s DC+ output and the battery/busbar.{advice}");
				issues.push(Issue::new("R-04", message, vec![controller.id.clone()], Vec::new()).with_explanation(explanation));
			}
			continue;
		};
		let facts = context.facts(next);
		if facts.is_dc_fuse_or_breaker {
			let is_pv_side_fuse = is_charge_controller_like(controller, &key_capabilities(controller)) && !context.wires.iter().any(|wire| {
				let (source, target) = wire_ends(context.nodes, wire);
				let near = if wire.source_node_id == next.id { source } else { target };
				other_end(wire, &next.id).is_some() && near.is_some_and(|end| end.is("DC+"))
			});
			if !is_pv_side_fuse {
				continue;
			}
		}
		if facts.is_lynx_distributor || facts.is_fused_busbar {
			continue;
		}
		if every_way_through(context, &next.id, &controller.id, dc_positive, |facts| facts.is_dc_fuse_or_breaker) {
			continue;
		}
		if facts.is_busbar && busbar_has_fuse(context, next, &controller.id) {
			continue;
		}
		if on_fused_slot(context, &controller.id, &next.id) {
			continue;
		}
		let far_name = display_name(next);
		let message = format!("{name} output connects to {far_name} without a dedicated fuse or breaker.{advice}");
		let explanation = format!("Add a DC fuse or circuit breaker between {name} and {far_name}.{advice} This protects the cable if a fault occurs between the controller and battery.");
		issues.push(Issue::new("R-04", message, vec![controller.id.clone(), next.id.clone()], Vec::new()).with_explanation(explanation));
	}
	issues
}

fn has_ac_port(node: &DiagramNode) -> bool {
	node.ports.iter().filter(|port| port.custom.is_none()).any(|port| {
		let end = EndType { port_type: port.port_type.as_deref().filter(|port_type| !port_type.is_empty()), chassis_stud: false };
		end.is_ac_line() || end.is("N")
	})
}

/// Whether a load's DC+ wiring reaches overcurrent protection before anything that makes power, and whether it reaches
/// anything at all. Walks on through whatever isn't a source.
fn load_feed(context: &Context, load: &DiagramNode) -> (bool, bool) {
	let is_source = |facts: &NodeFacts| {
		facts.is_battery || facts.is_alternator || facts.is_dc_generator || facts.is_solar_panel || facts.is_wind_turbine || facts.is_hydro_generator || facts.is_charge_controller || facts.is_wind_charge_controller || facts.is_hydro_converter
			|| facts.is_any_charger || facts.is_dcdc_voltage_converter || facts.is_inverter || facts.is_inverter_charger || facts.is_vsr || facts.is_integrated_power_system
	};
	let mut visited: HashSet<&str> = HashSet::from([load.id.as_str()]);
	let mut queue = VecDeque::from([load.id.as_str()]);
	let mut reached_anything = false;
	while let Some(id) = queue.pop_front() {
		for wire in context.wires {
			let Some(far) = other_end(wire, id) else { continue };
			if !wire_carries(context, wire, dc_positive) || !visited.insert(far.node_id) {
				continue;
			}
			reached_anything = true;
			let next = context.node(far.node_id);
			if next.is_some_and(|node| {
				let facts = context.facts(node);
				protects_overcurrent(facts) || facts.is_fuse_box || stands_as_protection(node, facts)
			}) {
				return (true, true);
			}
			if on_fused_slot(context, id, far.node_id) {
				return (true, true);
			}
			if !next.is_some_and(|node| is_source(context.facts(node))) {
				queue.push_back(far.node_id);
			}
		}
	}
	(false, reached_anything)
}

/// R-06: a battery with its own solar charger built in is left out.
pub fn solar_direct_to_battery(context: &Context) -> Vec<Issue> {
	let batteries: Vec<&DiagramNode> = context.nodes_where(|facts| facts.is_leisure_battery).into_iter().filter(|battery| !key_capabilities(battery).has_integrated_solar_charger).collect();
	let mut issues = Vec::new();
	for panel in context.nodes_where(|facts| facts.is_solar_panel) {
		for battery in &batteries {
			if !reaches(context, &panel.id, &battery.id, dc_or_pv_positive) || every_way_through(context, &panel.id, &battery.id, dc_or_pv_positive, |facts| facts.is_charge_controller) {
				continue;
			}
			let (from, to) = (display_name(panel), display_name(battery));
			let message = format!("{from} appears to be connected directly to {to} without a charge controller.");
			let explanation = format!("Never connect solar panels directly to a battery — this will overcharge and damage it. Add an MPPT or PWM charge controller between {from} and {to}. Connect the panel's PV+ and PV- to the controller's PV input, then wire the controller's DC+ and DC- to your battery.");
			issues.push(Issue::new("R-06", message, vec![panel.id.clone(), battery.id.clone()], Vec::new()).with_explanation(explanation));
		}
	}
	issues
}

/// Whether a charger is built to charge two batteries: more than one of its DC+ ports is a battery output.
fn has_two_battery_outputs(node: &DiagramNode) -> bool {
	node.ports.iter().filter(|port| has_port_type(port, "DC+") && port.role == Some(PortRole::Bat)).count() > 1
}

/// R-07: charging separation means a VSR, a DC-DC charger, or an AC charger with two battery outputs. Each pair once.
pub fn alternator_direct_to_leisure(context: &Context) -> Vec<Issue> {
	let sources: Vec<&DiagramNode> = context.nodes_where(|facts| facts.is_alternator).into_iter().chain(context.nodes_where(|facts| facts.is_starter_battery)).collect();
	let targets = context.nodes_where(|facts| facts.is_leisure_battery && !facts.is_starter_battery);
	let separators: BTreeSet<String> = context.nodes.iter().filter(|node| {
		let facts = context.facts(node);
		facts.is_vsr_or_dcdc || facts.is_dcdc_charger || (facts.is_acdc_charger && has_two_battery_outputs(node))
	}).map(|node| node.id.clone()).collect();
	let mut reported: HashSet<String> = HashSet::new();
	let mut issues = Vec::new();
	for source in &sources {
		for target in &targets {
			let key = format!("{}:{}", source.id, target.id);
			if reported.contains(&key) || separators.contains(&source.id) || separators.contains(&target.id) || !reaches_avoiding(context, &source.id, &target.id, dc_positive, &separators) {
				continue;
			}
			reported.insert(key);
			let what = if context.facts(source).is_alternator { "Alternator" } else { "Start battery" };
			let message = format!("{what} appears to be connected directly to the leisure battery. Consider using a DC-DC charger.");
			issues.push(Issue::new("R-07", message, vec![source.id.clone(), target.id.clone()], Vec::new()));
		}
	}
	issues
}

/// Whether two batteries are joined as one bank: along rails that don't just join negative to negative, not through
/// chargers or inverters. What passes between a node's ports is for `conducts` to say. A selector can be entered once per stud.
fn in_same_bank(context: &Context, from: &DiagramNode, to: &DiagramNode, conducts: fn(&DiagramNode, &str, &str) -> bool) -> bool {
	if from.id == to.id {
		return true;
	}
	let mut visited: HashSet<&str> = HashSet::from([from.id.as_str()]);
	let mut selector_studs: HashSet<(&str, &str)> = HashSet::new();
	let mut queue: VecDeque<(&DiagramNode, Option<&str>)> = VecDeque::from([(from, None)]);
	while let Some((node, entry)) = queue.pop_front() {
		if node.id == to.id {
			return true;
		}
		for wire in context.wires {
			let Some(far) = other_end(wire, &node.id) else { continue };
			if !wire_carries(context, wire, dc_rail) {
				continue;
			}
			if let (Some(source), Some(target)) = raw_wire_ends(context.nodes, wire)
				&& source.is("DC-")
				&& target.is("DC-")
			{
				continue;
			}
			if entry.is_some_and(|entry| !conducts(node, entry, far.own_port_id)) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			let facts = context.facts(next);
			if facts.is_dcdc_charger || facts.is_acdc_charger || facts.is_charge_controller || facts.is_inverter || facts.is_inverter_charger {
				continue;
			}
			let is_new = if facts.is_selector_switch { selector_studs.insert((far.node_id, far.port_id)) } else { visited.insert(far.node_id) };
			if is_new {
				queue.push_back((next, Some(far.port_id)));
			}
		}
	}
	false
}

/// Which side of the chemistry line a battery says it's on.
#[derive(Clone, Copy, PartialEq)]
enum ChemistryClass {
	Lithium,
	LeadAcid,
}

impl ChemistryClass {
	fn name(self) -> &'static str {
		match self {
			ChemistryClass::Lithium => "lithium",
			ChemistryClass::LeadAcid => "lead-acid",
		}
	}
}

/// Lower case, with LiFePO₄ reading the same as LiFePO4.
fn normalized_chemistry(stated: &str) -> String {
	stated.chars().map(|letter| if ('\u{2080}'..='\u{2089}').contains(&letter) { char::from_u32(letter as u32 - 0x2080 + 48).unwrap_or(letter) } else { letter }).flat_map(char::to_lowercase).collect()
}

fn chemistry_class(context: &Context, battery: &DiagramNode) -> Option<ChemistryClass> {
	let stated = context.facts(battery).battery_chemistry.as_deref().filter(|text| !text.is_empty())?;
	let text = normalized_chemistry(stated);
	if text.contains("lifepo4") || text.contains("lithium") {
		return Some(ChemistryClass::Lithium);
	}
	["agm", "gel", "lead", "flooded"].iter().any(|word| text.contains(word)).then_some(ChemistryClass::LeadAcid)
}

/// R-08: different chemistries in one bank, each pair once, and then any lithium battery a VSR is wired to.
pub fn chemistry_mismatch(context: &Context) -> Vec<Issue> {
	let batteries = context.nodes_where(|facts| facts.is_leisure_battery);
	let relays = context.nodes_where(|facts| facts.is_vsr);
	let mut seen: HashSet<String> = HashSet::new();
	let mut issues = Vec::new();
	for first in &batteries {
		let Some(class) = chemistry_class(context, first) else { continue };
		for second in &batteries {
			if first.id == second.id || !seen.insert(pair_key(&first.id, &second.id, "-")) {
				continue;
			}
			let Some(other) = chemistry_class(context, second).filter(|other| *other != class) else { continue };
			if !in_same_bank(context, first, second, switch_path_exists) {
				continue;
			}
			let message = format!("Battery chemistry mismatch: {} battery connected to {} battery. This creates thermal runaway and fire risk due to different charging profiles and internal resistance.", class.name(), other.name());
			issues.push(Issue::new("R-08", message, vec![first.id.clone(), second.id.clone()], Vec::new()));
		}
	}
	for battery in &batteries {
		if chemistry_class(context, battery) != Some(ChemistryClass::Lithium) {
			continue;
		}
		for relay in relays.iter().filter(|relay| reaches(context, &relay.id, &battery.id, dc_rail)) {
			issues.push(Issue::new("R-08", "Voltage-sensitive relay (VSR) cannot be used with lithium batteries. Use a DC-DC charger instead.".to_string(), vec![battery.id.clone(), relay.id.clone()], Vec::new()));
		}
	}
	issues
}

/// Whether a wire directly joins one battery's positive to the other's negative.
fn wired_in_series(context: &Context, first: &DiagramNode, second: &DiagramNode) -> bool {
	context.wires.iter().any(|wire| {
		let joins = (wire.source_node_id == first.id && wire.target_node_id == second.id) || (wire.source_node_id == second.id && wire.target_node_id == first.id);
		if !joins {
			return false;
		}
		let (Some(source), Some(target)) = (context.node(&wire.source_node_id), context.node(&wire.target_node_id)) else { return false };
		let (Some(source_port), Some(target_port)) = (source.port(&wire.source_port_id), target.port(&wire.target_port_id)) else { return false };
		(has_port_type(source_port, "DC+") && has_port_type(target_port, "DC-")) || (has_port_type(source_port, "DC-") && has_port_type(target_port, "DC+"))
	})
}

/// R-30: each pair in a bank once. A voltage stated on only one of them counts as a difference, and shows as "null".
pub fn mismatched_batteries(context: &Context) -> Vec<Issue> {
	let batteries = context.nodes_where(|facts| facts.is_leisure_battery);
	if batteries.len() < 2 {
		return Vec::new();
	}
	let shown = |number: Option<f64>| number.map_or("null".to_string(), number_to_string);
	let mut seen: HashSet<String> = HashSet::new();
	let mut issues = Vec::new();
	for first in &batteries {
		for second in &batteries {
			if first.id == second.id || !seen.insert(pair_key(&first.id, &second.id, "-")) {
				continue;
			}
			if !in_same_bank(context, first, second, switch_path_exists) {
				continue;
			}
			let (first_facts, second_facts) = (context.facts(first), context.facts(second));
			let (first_volts, second_volts) = (first_facts.battery_voltage, second_facts.battery_voltage);
			let (first_ah, second_ah) = (first_facts.battery_ah, second_facts.battery_ah);
			let capacities_differ = in_same_bank(context, first, second, joined_in_every_position)
				&& matches!((first_ah, second_ah), (Some(one), Some(other)) if one != 0.0 && other != 0.0 && !one.is_nan() && !other.is_nan() && one != other);
			let related = vec![first.id.clone(), second.id.clone()];
			let (volts, ah) = ((shown(first_volts), shown(second_volts)), (shown(first_ah), shown(second_ah)));
			let mut report = |message: String| issues.push(Issue::new("R-30", message, related.clone(), Vec::new()));
			if wired_in_series(context, first, second) {
				if capacities_differ {
					report(format!("Series-connected batteries have different capacities ({}Ah vs {}Ah). Series batteries should have matching capacity.", ah.0, ah.1));
				}
				continue;
			}
			let voltages_differ = match (first_volts, second_volts) {
				(Some(one), Some(other)) => one != other,
				(None, None) => false,
				_ => true,
			};
			let in_parallel = reaches(context, &first.id, &second.id, dc_positive) && reaches(context, &first.id, &second.id, dc_negative);
			if voltages_differ {
				report(if in_parallel {
					format!("Parallel-connected batteries have different voltages ({}V vs {}V). This is dangerous and can cause damage.", volts.0, volts.1)
				} else {
					format!("Connected batteries have different voltages ({}V vs {}V). Batteries in a bank should have matching voltage.", volts.0, volts.1)
				});
			}
			if capacities_differ {
				report(if in_parallel {
					format!("Parallel-connected batteries have different capacities ({}Ah vs {}Ah). This can cause uneven charging/discharging.", ah.0, ah.1)
				} else {
					format!("Connected batteries have different capacities ({}Ah vs {}Ah). Batteries in a bank should have matching capacity.", ah.0, ah.1)
				});
			}
		}
	}
	issues
}

/// Whether every panel with a way of this kind to the controller has one of these on all its ways, and there's at least one
/// such panel.
fn all_panels_through(context: &Context, panels: &[&DiagramNode], controller: &DiagramNode, carries: Carries, test: fn(&NodeFacts) -> bool) -> bool {
	let connected: Vec<&&DiagramNode> = panels.iter().filter(|panel| reaches(context, &panel.id, &controller.id, carries)).collect();
	!connected.is_empty() && connected.iter().all(|panel| every_way_through(context, &panel.id, &controller.id, carries, test))
}

/// R-12: first that something stands on the positive side, then that it's double-pole on both sides.
pub fn solar_without_isolator(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for controller in context.nodes_where(|facts| facts.is_charge_controller) {
		let panels = panels_feeding(context, controller);
		if panels.is_empty() {
			continue;
		}
		let name = display_name(controller);
		let mut related = ids(&panels);
		related.push(controller.id.clone());
		if !all_panels_through(context, &panels, controller, pv_positive_side, |facts| facts.is_protection_device || facts.is_isolation_switch) {
			let connects = if panels.len() > 1 { "s connect" } else { " connects" };
			let message = format!("{} solar panel{connects} to {name} without an isolator or breaker.", panels.len());
			let explanation = format!("Add a PV isolator (double-pole DC isolator) between your solar panels and {name}. This allows you to safely disconnect the panels for maintenance.");
			issues.push(Issue::new("R-12", message, related, Vec::new()).with_explanation(explanation));
			continue;
		}
		let is_double_pole = |carries: Carries| all_panels_through(context, &panels, controller, carries, |facts| facts.is_double_pole_isolator);
		if !is_double_pole(pv_positive_side) || !is_double_pole(pv_negative_side) {
			let message = format!("Solar array to {name} has single-pole isolation — use a double-pole isolator (both PV+ and PV-) for safe maintenance.");
			let explanation = "Replace the single-pole isolator with a double-pole type. Solar systems must disconnect both PV+ and PV- for safe maintenance. Use a double-pole isolator rated for your string's Voc.".to_string();
			issues.push(Issue::new("R-12", message, related, Vec::new()).with_explanation(explanation));
		}
	}
	issues
}

/// R-13: says which fuse if the load states what it draws.
pub fn dc_load_without_fuse(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for load in context.nodes_where(|facts| facts.is_dc_load) {
		let (is_protected, reached_anything) = load_feed(context, load);
		if is_protected || !reached_anything {
			continue;
		}
		let name = display_name(load);
		let advice = load_current_for_fusing(context, load).map_or(String::new(), |(amps, is_peak)| {
			let (size, shown) = (number_to_string(next_fuse_size(amps)), number_to_string(amps));
			if is_peak { format!(" Use a {size}A fuse (rated for its {shown}A start-up peak).") } else { format!(" Use a {size}A fuse (rated for {shown}A draw).") }
		});
		let message = format!("{name} is connected without individual fuse protection.{advice}");
		let explanation = format!("Add a fuse or circuit breaker on the DC+ wire feeding {name}.{advice} This protects the wiring and prevents fire if the device faults.");
		issues.push(Issue::new("R-13", message, vec![load.id.clone()], Vec::new()).with_explanation(explanation));
	}
	issues
}

/// R-14: shore power to anything that charges from it, wired by AC conductors, unless the line or neutral can't get there
/// without passing AC protection. Chargers come first, then inverter-chargers, each id once.
pub fn shore_without_ac_protection(context: &Context) -> Vec<Issue> {
	let mut seen: HashSet<&str> = HashSet::new();
	let targets: Vec<&DiagramNode> = context.nodes_where(|facts| facts.is_acdc_charger).into_iter().chain(context.nodes_where(|facts| facts.is_inverter_charger)).filter(|node| has_ac_port(node) && seen.insert(node.id.as_str())).collect();
	let mut issues = Vec::new();
	for inlet in context.nodes_where(|facts| facts.is_shore_power_inlet) {
		for target in &targets {
			if !reaches(context, &inlet.id, &target.id, ac_line_neutral_or_earth) {
				continue;
			}
			let protected = |carries| every_way_through(context, &inlet.id, &target.id, carries, |facts| facts.is_ac_protection_device);
			if protected(ac_line) || protected(neutral) {
				continue;
			}
			let (from, to) = (display_name(inlet), display_name(target));
			let message = format!("{from} connects to {to} without upstream AC protection (RCD/RCBO).");
			let explanation = format!("Add an RCD or RCBO between {from} and {to}. Use a Type A 30mA RCD rated for your shore power inlet's current (typically 16A). Place it inside a consumer unit or DIN rail enclosure.");
			issues.push(Issue::new("R-14", message, vec![inlet.id.clone(), target.id.clone()], Vec::new()).with_explanation(explanation));
		}
	}
	issues
}

/// R-15: an AC charger's DC+ to each house battery it reaches, unless overcurrent protection sits on every way.
pub fn ac_charger_output_unprotected(context: &Context) -> Vec<Issue> {
	let batteries = context.nodes_where(|facts| facts.is_leisure_battery);
	let mut issues = Vec::new();
	for charger in context.nodes_where(|facts| facts.is_acdc_charger) {
		for battery in &batteries {
			if !reaches(context, &charger.id, &battery.id, dc_positive) || every_way_through(context, &charger.id, &battery.id, dc_positive, protects_overcurrent) || dc_branches_protected(context, &charger.id, &battery.id) {
				continue;
			}
			let (name, far_name) = (display_name(charger), display_name(battery));
			let advice = context.facts(charger).charger_output_current.filter(|amps| *amps != 0.0).map_or(String::new(), |amps| fuse_advice(continuous_buffer(context), amps, " output"));
			let message = format!("{name} DC output connects to {far_name} without protection.{advice}");
			let explanation = format!("Add a DC fuse or circuit breaker on {name}'s DC+ output, between it and {far_name}.{advice}");
			issues.push(Issue::new("R-15", message, vec![charger.id.clone(), battery.id.clone()], Vec::new()).with_explanation(explanation));
		}
	}
	issues
}

/// R-16: a switch only counts if it cuts every load the battery feeds that isn't meant to stay on. Failing that, the first
/// main busbar the battery reaches with no switch on the way is reported, once per battery.
pub fn no_battery_isolation(context: &Context) -> Vec<Issue> {
	let batteries = context.nodes_where(|facts| facts.is_leisure_battery);
	let busbars = context.nodes_where(|facts| facts.is_busbar && !facts.is_negative_busbar && !facts.is_lynx_power_in && !facts.is_shunt);
	if batteries.is_empty() || busbars.is_empty() {
		return Vec::new();
	}
	let isolators = context.nodes_where(|facts| facts.is_isolation_switch);
	let switched_loads: Vec<&DiagramNode> = context.nodes.iter().filter(|node| {
		let facts = context.facts(node);
		(facts.is_dc_load || facts.is_inverter || facts.is_inverter_charger) && own_spec(node).always_on != Some(true)
	}).collect();
	let mut issues = Vec::new();
	for battery in batteries {
		let loads: Vec<&&DiagramNode> = switched_loads.iter().filter(|load| reaches(context, &battery.id, &load.id, dc_positive)).collect();
		let is_cut_by = |isolator: &&DiagramNode| {
			let avoid = BTreeSet::from([isolator.id.clone()]);
			!loads.iter().any(|load| reaches_avoiding(context, &battery.id, &load.id, dc_positive, &avoid))
		};
		if !loads.is_empty() && isolators.iter().any(is_cut_by) {
			continue;
		}
		for busbar in &busbars {
			let Some(path) = find_path(&battery.id, &busbar.id, context.view(), dc_positive) else { continue };
			if path.iter().any(|id| context.node(id).is_some_and(|node| context.facts(node).is_isolation_switch)) {
				continue;
			}
			let (from, to) = (display_name(battery), display_name(busbar));
			let message = format!("{from} connects to {to} without an isolation switch. Add a DC isolator between them for safe maintenance and emergency shutdown.");
			let explanation = format!("Add a battery isolation switch between {from} and {to}. This provides a single point to shut down the entire system for maintenance or emergencies. Use a switch rated for your battery bank's maximum current. Bilge pumps, alarms and CO detectors may stay connected ahead of it, each on its own fuse.");
			issues.push(Issue::new("R-16", message, vec![battery.id.clone(), busbar.id.clone()], Vec::new()).with_explanation(explanation));
			break;
		}
	}
	issues
}

/// R-19: a load on the bank but not on a shunt that's on the bank's negative. Only the first shunt is named.
pub fn load_bypasses_shunt(context: &Context) -> Vec<Issue> {
	let shunts = context.nodes_where(|facts| facts.is_shunt);
	let Some(first_shunt) = shunts.first() else { return Vec::new() };
	let batteries = context.nodes_where(|facts| facts.is_leisure_battery);
	let mut reported: HashSet<&str> = HashSet::new();
	let mut issues = Vec::new();
	for load in context.nodes_where(|facts| facts.is_dc_load) {
		if !batteries.iter().any(|battery| reaches(context, &battery.id, &load.id, dc_rail)) {
			continue;
		}
		let is_through_shunt = shunts.iter().any(|shunt| reaches(context, &shunt.id, &load.id, dc_negative) && batteries.iter().any(|battery| reaches(context, &battery.id, &shunt.id, dc_negative)));
		if is_through_shunt || !reported.insert(load.id.as_str()) {
			continue;
		}
		let (name, shunt) = (display_name(load), display_name(first_shunt));
		let message = format!("{name}'s DC- return appears to bypass {shunt}, which will make battery monitoring inaccurate.");
		let explanation = format!("Reroute {name}'s negative return so it passes through {shunt}. The shunt must be the only path between the battery negative and everything else. If {name} connects directly to the battery negative instead of through the shunt, the battery monitor will show inaccurate readings.");
		issues.push(Issue::new("R-19", message, vec![load.id.clone(), first_shunt.id.clone()], Vec::new()).with_explanation(explanation));
	}
	issues
}

/// R-22: an inverter's AC side, if a wire is on it. Loads on line count first: each must have AC protection on every way.
/// Without any such load, one piece of protection anywhere on the AC wiring is enough. Up to three things are named.
pub fn inverter_without_ac_protection(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for inverter in context.nodes_where(|facts| facts.is_inverter) {
		let has_ac_wire = context.wires.iter().any(|wire| {
			let Some(far) = other_end(wire, &inverter.id) else { return false };
			inverter.port(far.own_port_id).filter(|port| port.custom.is_none()).is_some_and(|port| {
				let end = EndType { port_type: port.port_type.as_deref().filter(|port_type| !port_type.is_empty()), chassis_stud: false };
				end.port_type.is_some() && ac_line_neutral_or_earth(&end)
			})
		});
		if !has_ac_wire {
			continue;
		}
		let on_ac: Vec<&DiagramNode> = context.nodes.iter().filter(|node| node.id != inverter.id && reaches(context, &inverter.id, &node.id, ac_line_neutral_or_earth)).collect();
		let loads: Vec<&&DiagramNode> = on_ac.iter().filter(|node| node_capabilities(node).is_ac_load && reaches(context, &inverter.id, &node.id, ac_line)).collect();
		let is_protected = if loads.is_empty() {
			on_ac.iter().any(|node| {
				if context.facts(node).is_ac_protection_device {
					return true;
				}
				let Some(path) = find_path(&inverter.id, &node.id, context.view(), ac_line_neutral_or_earth) else { return false };
				path.len() >= 3 && path[1..path.len() - 1].iter().any(|id| context.node(id).is_some_and(|node| context.facts(node).is_ac_protection_device))
			})
		} else {
			loads.iter().all(|load| every_way_through(context, &inverter.id, &load.id, ac_line, |facts| facts.is_ac_protection_device))
		};
		if is_protected || on_ac.is_empty() {
			continue;
		}
		let name = display_name(inverter);
		let names: Vec<&str> = on_ac.iter().take(3).map(|node| display_name(node)).collect();
		let message = format!("{name} AC output feeds {} without RCD/consumer unit protection.", names.join(", "));
		let explanation = format!("Add an RCD or RCBO on {name}'s AC output, before any AC loads. Use a 30mA Type A RCD. Important: the RCD only works if you also have a neutral-earth bond — check that your inverter has internal bonding or add an external N-E bond at the distribution point.");
		issues.push(Issue::new("R-22", message, vec![inverter.id.clone()], Vec::new()).with_explanation(explanation));
	}
	issues
}

/// R-23: each thing wired to an AC charger's DC+.
pub fn ac_charger_without_dc_protection(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for charger in context.nodes_where(|facts| facts.is_acdc_charger) {
		let name = display_name(charger);
		let advice = context.facts(charger).charger_output_current.map_or(String::new(), |amps| fuse_advice(continuous_buffer(context), amps, " output"));
		let neighbours = neighbours_on_dc_positive(context, charger);
		if neighbours.is_empty() {
			if charger.ports.iter().any(|port| has_port_type(port, "DC+")) {
				let message = format!("{name} DC+ is not connected through a fuse or breaker.{advice}");
				let explanation = format!("Add a DC fuse or circuit breaker on {name}'s DC+ output.{advice}");
				issues.push(Issue::new("R-23", message, vec![charger.id.clone()], Vec::new()).with_explanation(explanation));
			}
			continue;
		}
		for next in neighbours {
			if context.facts(next).is_dc_fuse_or_breaker || every_way_through(context, &next.id, &charger.id, dc_positive, |facts| facts.is_dc_fuse_or_breaker) || on_fused_slot_or_inline_fuse(context, &charger.id, &next.id) {
				continue;
			}
			let far_name = display_name(next);
			let message = format!("{name} is connected to {far_name} without a dedicated DC fuse or breaker.{advice}");
			let explanation = format!("Add a DC fuse or circuit breaker between {name}'s DC output and {far_name}.{advice}");
			issues.push(Issue::new("R-23", message, vec![charger.id.clone(), next.id.clone()], Vec::new()).with_explanation(explanation));
		}
	}
	issues
}

/// Where a panel's PV+ lead ends up after any inline MC4 fuses on it: the first thing that isn't one, with the port it
/// lands on, and whether any fuse was passed.
fn past_inline_fuses<'a>(context: &Context<'a>, panel_id: &str) -> (Option<(&'a DiagramNode, &'a str)>, bool) {
	let Some(panel) = context.node(panel_id) else { return (None, false) };
	let Some(port) = panel.ports.iter().find(|port| has_port_type(port, "PV+")) else { return (None, false) };
	let Some(far) = wire_on_port(context, panel_id, &port.id).and_then(|wire| other_end(wire, panel_id)) else { return (None, false) };
	let (mut previous, mut at, mut landing_port) = (panel_id.to_string(), far.node_id, far.port_id);
	let mut passed_fuse = false;
	// A ring of fuses would otherwise never end, and no walk that does end takes more steps than this.
	for _ in 0..=context.wires.len() {
		let Some(node) = context.node(at) else { return (None, passed_fuse) };
		if !context.facts(node).is_inline_mc4_fuse {
			return (Some((node, landing_port)), passed_fuse);
		}
		let leaving = context.wires.iter().filter_map(|wire| other_end(wire, at)).find(|next| next.node_id != previous);
		let Some(next) = leaving else { return (None, true) };
		previous = at.to_string();
		(at, landing_port) = (next.node_id, next.port_id);
		passed_fuse = true;
	}
	(None, passed_fuse)
}

/// The rating of the combiner slot a panel's lead lands on, with the combiner.
fn combiner_breaker<'a>(context: &Context<'a>, panel_id: &str) -> Option<(&'a DiagramNode, f64)> {
	let (combiner, port_id) = past_inline_fuses(context, panel_id).0?;
	if !own_spec(combiner).distributor.is_some_and(|distributor| distributor.protects == Protects::PvStrings) {
		return None;
	}
	let position = pv_positions(combiner).into_iter().find(|(_, port)| port.id == port_id)?.0;
	let fuse = combiner.data.fuses.iter().find(|fuse| fuse_position(fuse) == Some(position))?;
	let amps = fuse.amp.as_deref().and_then(extract_leading_number).filter(|amps| *amps > 0.0)?;
	Some((combiner, amps))
}

/// The inline fuse on a panel's lead, looking a few nodes along it, given that one was passed.
fn inline_fuse_on_lead<'a>(context: &Context<'a>, panel: &DiagramNode) -> Option<&'a DiagramNode> {
	const LOOK_AHEAD: u32 = 5;
	let port = panel.ports.iter().find(|port| has_port_type(port, "PV+"))?;
	let far = other_end(wire_on_port(context, &panel.id, &port.id)?, &panel.id)?;
	let (mut previous, mut at) = (panel.id.as_str(), far.node_id);
	for _ in 0..LOOK_AHEAD {
		let node = context.node(at)?;
		if context.facts(node).is_inline_mc4_fuse {
			return Some(node);
		}
		let next = context.wires.iter().filter_map(|wire| other_end(wire, at)).find(|next| next.node_id != previous)?;
		(previous, at) = (at, next.node_id);
	}
	None
}

/// R-17: three strings in parallel can backfeed one, so each needs a fuse, and two strings should at least match. Then each
/// panel's own limit against whatever protects its string.
pub fn parallel_strings_unprotected(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for controller in context.nodes_where(|facts| facts.is_charge_controller) {
		let panels = panels_feeding(context, controller);
		if panels.len() < 2 {
			continue;
		}
		let panel_ids = ids(&panels);
		let config = detect_string_configuration(&panel_ids, context.view());
		let is_unprotected = |string: &&SolarString| !string.panel_ids.iter().any(|id| past_inline_fuses(context, id).1 || combiner_breaker(context, id).is_some());
		let unprotected: Vec<&SolarString> = config.strings.iter().filter(is_unprotected).collect();
		let message = match config.parallel_string_count {
			2 if unprotected.len() < config.strings.len() => Some("Some parallel strings have fuses but others don't — add fuses to all strings for consistency.".to_string()),
			2 => None,
			count if count > 2 => Some(format!("{count} parallel strings detected — each string needs an inline MC4 fuse for backfeed protection (NEC 690.9).")),
			_ => None,
		};
		if let Some(message) = message {
			let mut related: Vec<String> = panel_ids.iter().filter(|id| unprotected.iter().any(|string| string.panel_ids.contains(id))).cloned().collect();
			if !related.is_empty() {
				related.push(controller.id.clone());
				issues.push(Issue::new("R-17", message, related, Vec::new()));
			}
		}
		for panel in &panels {
			let Some(limit) = context.facts(panel).panel_max_series_fuse else { continue };
			let limit_text = number_to_string(limit);
			if let Some((combiner, amps)) = combiner_breaker(context, &panel.id).filter(|(_, amps)| *amps > limit) {
				let message = format!("Combiner breaker rated {}A exceeds panel's max series fuse rating of {limit_text}A. Use a breaker ≤ {limit_text}A per the panel datasheet (NEC 690.9(B)).", number_to_string(amps));
				issues.push(Issue::new("R-17", message, vec![panel.id.clone(), combiner.id.clone()], Vec::new()));
			}
			if !past_inline_fuses(context, &panel.id).1 {
				continue;
			}
			let Some(fuse) = inline_fuse_on_lead(context, panel) else { continue };
			if let Some(amps) = context.facts(fuse).fuse_rating.filter(|amps| *amps > limit) {
				let message = format!("Inline fuse rated {}A exceeds panel's max series fuse rating of {limit_text}A. Use a fuse ≤ {limit_text}A per the panel datasheet (NEC 690.9(B)).", number_to_string(amps));
				issues.push(Issue::new("R-17", message, vec![panel.id.clone(), fuse.id.clone()], Vec::new()));
			}
		}
	}
	issues
}

/// R-27: figures compare exactly. A zero says nothing.
pub fn mixed_panel_types(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for controller in context.nodes_where(|facts| facts.is_charge_controller) {
		let panels = panels_feeding(context, controller);
		if panels.len() < 2 {
			continue;
		}
		let facts: Vec<&NodeFacts> = panels.iter().map(|panel| context.facts(panel)).collect();
		let types: BTreeSet<&str> = facts.iter().filter_map(|facts| facts.panel_type.as_deref()).filter(|text| !text.is_empty()).collect();
		let is_mixed = |reading: fn(&NodeFacts) -> Option<f64>| facts.iter().filter_map(|facts| reading(facts)).filter(|value| *value != 0.0 && !value.is_nan()).map(f64::to_bits).collect::<BTreeSet<u64>>().len() >= 2;
		let mut mixed = Vec::new();
		if types.len() >= 2 {
			mixed.push("types");
		}
		if is_mixed(|facts| facts.panel_voc) {
			mixed.push("Voc values");
		}
		if is_mixed(|facts| facts.panel_vmp) {
			mixed.push("Vmp values");
		}
		if is_mixed(|facts| facts.panel_imp) {
			mixed.push("Imp values");
		}
		if mixed.is_empty() {
			continue;
		}
		let mut related = ids(&panels);
		related.push(controller.id.clone());
		issues.push(Issue::new("R-27", format!("Mixed panel {} detected. Panels in a string should have identical specifications.", mixed.join(", ")), related, Vec::new()));
	}
	issues
}

/// R-24: a fuse on a wire to a negative terminal, unless the fuse is a part that has a negative terminal of its own.
pub fn fuse_on_negative_wire(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for node in context.nodes_where(|facts| facts.is_inline_fuse) {
		if node.ports.iter().any(|port| has_port_type(port, "DC-")) {
			continue;
		}
		let on_negative = |wire: &&Wire| other_end(wire, &node.id).is_some_and(|far| context.node(far.node_id).is_some_and(|far_node| port_is(far_node, far.port_id, "DC-")));
		let wires: Vec<&Wire> = context.wires.iter().filter(on_negative).collect();
		if wires.is_empty() {
			continue;
		}
		let name = display_name(node);
		let far_names: Vec<&str> = wires.iter().filter_map(|wire| context.node(other_end(wire, &node.id)?.node_id)).map(display_name).collect();
		let message = format!("{name} is on the negative (DC-) wire to {}. Move it to the positive (DC+) wire instead.", far_names.join(", "));
		let wire_ids = wires.iter().map(|wire| wire.id.clone()).collect();
		issues.push(Issue::new("R-24", message, vec![node.id.clone()], wire_ids).with_explanation(format!("Move {name} to the positive (DC+) wire instead. If the negative is fused but positive remains live, exposed metalwork can become energised during a fault.")));
	}
	issues
}

/// How fast a chemistry can reasonably be discharged, in C, where the battery doesn't say.
fn default_c_rate(chemistry: &str) -> f64 {
	let text = normalized_chemistry(chemistry);
	let has = |word: &str| text.contains(word);
	if has("lifepo4") || has("lithium") || has("sodium") || has("naion") {
		1.0
	} else if has("agm") {
		0.5
	} else if has("gel") {
		0.3
	} else if has("flooded") {
		0.2
	} else if has("lead") {
		0.3
	} else {
		0.5
	}
}

/// What current can pass straight through on the way from an inverter to its batteries.
fn passes_on_dc_feed(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	capabilities.is_busbar
		|| capabilities.is_lynx_distributor
		|| capabilities.is_fused_busbar
		|| matches!(node.component_key(), "fused-busbar-pos" | "fused-busbar-pos-neg")
		|| is_shunt(node)
		|| capabilities.is_isolation_switch
		|| (capabilities.is_dc_fuse_or_breaker && !capabilities.is_fuse_box)
}

/// The batteries an inverter's DC side reaches, in the order the walk meets them. It goes on past a battery.
fn batteries_feeding<'a>(context: &Context<'a>, inverter: &'a DiagramNode) -> Vec<&'a DiagramNode> {
	let mut found: Vec<&DiagramNode> = Vec::new();
	let mut visited: HashSet<&str> = HashSet::from([inverter.id.as_str()]);
	let mut selector_studs: HashSet<(&str, &str)> = HashSet::new();
	let mut queue: VecDeque<(&str, Option<&str>)> = VecDeque::from([(inverter.id.as_str(), None)]);
	while let Some((id, entry)) = queue.pop_front() {
		let Some(node) = context.node(id) else { continue };
		for wire in context.wires {
			let Some(far) = other_end(wire, id) else { continue };
			let Some(next) = context.node(far.node_id) else { continue };
			if let Some(port) = node.port(far.own_port_id) {
				if port.custom.is_some() || port.port_type.as_deref().is_some_and(|port_type| !port_type.is_empty() && port_type != "DC+") {
					continue;
				}
			}
			if entry.is_some_and(|entry| !switch_path_exists(node, entry, far.own_port_id)) {
				continue;
			}
			let facts = context.facts(next);
			let is_selector = facts.is_selector_switch;
			let is_new = if is_selector { selector_studs.insert((far.node_id, far.port_id)) } else { visited.insert(far.node_id) };
			if !is_new {
				continue;
			}
			if facts.is_leisure_battery || facts.is_battery {
				if !found.iter().any(|battery| battery.id == next.id) {
					found.push(next);
				}
				queue.push_back((far.node_id, None));
			} else if passes_on_dc_feed(next) {
				queue.push_back((far.node_id, is_selector.then_some(far.port_id)));
			}
		}
	}
	found
}

/// R-25: the bank's stated discharge limits if every battery has one, or else its capacity at what the chemistry allows.
pub fn inverter_oversized(context: &Context) -> Vec<Issue> {
	let inverters = context.nodes_where(|facts| facts.is_inverter || facts.is_inverter_charger);
	if inverters.is_empty() {
		return Vec::new();
	}
	let volts = context.system_voltage();
	let mut issues = Vec::new();
	for inverter in inverters {
		let Some(watts) = context.facts(inverter).inverter_wattage.filter(|watts| *watts != 0.0) else { continue };
		let batteries = batteries_feeding(context, inverter);
		if batteries.is_empty() {
			continue;
		}
		let (mut total_ah, mut total_limit, mut stating_limit, mut c_rate) = (0.0, 0.0, 0, 1.0);
		let mut chemistry: Option<&str> = None;
		for battery in &batteries {
			let facts = context.facts(battery);
			total_ah += facts.battery_ah.filter(|ah| *ah != 0.0).unwrap_or(0.0);
			if let Some(limit) = facts.battery_max_discharge_current {
				total_limit += limit;
				stating_limit += 1;
			}
			let stated = facts.battery_chemistry.as_deref();
			let rate = if key_capabilities(battery).is_battery { stated.map_or(0.5, default_c_rate) } else { 0.5 };
			c_rate = math_min(c_rate, rate);
			chemistry = chemistry.or(stated.filter(|text| !text.is_empty()));
		}
		if total_ah == 0.0 && total_limit == 0.0 {
			continue;
		}
		let (limit_watts, math) = if stating_limit == batteries.len() && total_limit > 0.0 {
			let limit_watts = volts * total_limit;
			(limit_watts, format!("Math: datasheet max continuous discharge {}A × {}V = {}W max.", number_to_string(total_limit), number_to_string(volts), number_to_string(math_round(limit_watts))))
		} else {
			let Some(chemistry) = chemistry.filter(|_| total_ah != 0.0) else { continue };
			let limit_watts = c_rate * (volts * total_ah);
			let rate = number_to_string(c_rate);
			(limit_watts, format!(
				"Math: {}Ah × {}V × {rate}C-rate = {}W max (chemistry-default {rate}C for {chemistry}; set a \"Max Continuous Discharge\" property on the battery for a datasheet-accurate check).",
				number_to_string(total_ah),
				number_to_string(volts),
				number_to_string(math_round(limit_watts)),
			))
		};
		if limit_watts * THRESHOLDS.inverter_oversize_tolerance < watts {
			let mut related = vec![inverter.id.clone()];
			related.extend(ids(&batteries));
			issues.push(Issue::new("R-25", format!("{}W inverter may be oversized for this battery bank. {math}", number_to_string(watts)), related, Vec::new()));
		}
	}
	issues
}

/// R-26: the string's open-circuit voltage on the coldest morning has to stay under the controller's limit.
pub fn pv_voltage_over_limit(context: &Context) -> Vec<Issue> {
	const UNSTATED_SITE_MIN_C: f64 = -10.0;
	let mut issues = Vec::new();
	for controller in context.nodes_where(|facts| facts.is_charge_controller) {
		let Some(limit) = context.facts(controller).controller_max_pv.filter(|limit| *limit != 0.0) else { continue };
		let panels = panels_feeding(context, controller);
		if panels.is_empty() {
			continue;
		}
		let panel_ids = ids(&panels);
		let summary = string_electrical_summary(&detect_string_configuration(&panel_ids, context.view()), context.nodes);
		let Some(string_voc) = summary.string_voc.filter(|voc| *voc != 0.0 && !voc.is_nan()) else { continue };
		let site_min = context.options.site_min_temp_c.unwrap_or(UNSTATED_SITE_MIN_C);
		let factor = cold_voc_multiplier(site_min);
		let cold_voc = string_voc * factor;
		if !(cold_voc > limit) {
			continue;
		}
		let one_decimal = |value: f64| number_to_string(math_round(value * 10.0) / 10.0);
		let shown_cold = one_decimal(cold_voc);
		let message = format!(
			"String Voc {shown_cold} V exceeds controller's {} V max PV input. Math: {} → string Voc {} V × {} cold-weather factor (NEC 690.7(A) @ site min {} °C) = {shown_cold} V.",
			number_to_string(limit),
			summary.config_description,
			one_decimal(string_voc),
			to_fixed(factor, 2),
			number_to_string(site_min),
		);
		let mut related = panel_ids;
		related.push(controller.id.clone());
		issues.push(Issue::new("R-26", message, related, Vec::new()));
	}
	issues
}

/// A protective earth terminal, or a ground terminal that isn't a chassis stud.
fn is_ground_terminal(port: &Port) -> bool {
	has_port_type(port, "PE") || (has_port_type(port, "GND") && !port.is_chassis_stud)
}

/// R-28: a consumer unit's ground has to land directly on a ground point. A wire that only states ground and negative
/// are common also counts.
pub fn consumer_unit_ground(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	let grounds = context.nodes_where(|facts| facts.is_chassis_ground);
	for unit in context.nodes_where(|facts| facts.is_consumer_unit) {
		let wires: Vec<&Wire> = unit.ports.iter().filter(|port| is_ground_terminal(port)).filter_map(|port| wire_on_port(context, &unit.id, &port.id)).collect();
		let has_terminal = unit.ports.iter().any(is_ground_terminal);
		let is_grounded = |wire: &&Wire| other_end(wire, &unit.id).and_then(|far| context.node(far.node_id)).is_some_and(|far| context.facts(far).is_chassis_ground) || is_plain_ground_link(context.nodes, wire);
		if !has_terminal || wires.iter().any(|wire| is_grounded(wire)) {
			continue;
		}
		if wires.is_empty() {
			issues.push(Issue::new("R-28", "Consumer unit ground terminal (PE/GND) is not connected. Must be grounded for safety.".to_string(), vec![unit.id.clone()], Vec::new()));
		} else {
			let mut related = vec![unit.id.clone()];
			related.extend(ids(&grounds));
			issues.push(Issue::new("R-28", "Consumer unit ground must be connected DIRECTLY to a ground point (single wire hop). Connection through other components is not valid.".to_string(), related, Vec::new()));
		}
	}
	issues
}

/// R-33: a charger or inverter stating a voltage other than the bank's. Anything on the far side of a converter that
/// bridges the two voltages is fine, as is a charger that itself changes voltage.
pub fn voltage_mismatch(context: &Context) -> Vec<Issue> {
	let batteries = context.nodes_where(|facts| facts.is_leisure_battery);
	if batteries.is_empty() {
		return Vec::new();
	}
	let bank_voltage = context.system_voltage();
	let converters: Vec<&DiagramNode> = context.nodes.iter().filter(|node| dcdc_changes_voltage(node)).collect();
	let is_bridged = |voltage: f64| {
		converters.iter().any(|converter| match dcdc_volts(converter) {
			(Some(input), output) if input == bank_voltage => output.is_some_and(|output| voltage == output || (bank_voltage == output && voltage == input)),
			(Some(input), Some(output)) => output == bank_voltage && voltage == input,
			_ => false,
		})
	};
	let mut issues = Vec::new();
	for node in context.nodes_where(|facts| facts.is_dcdc_charger || facts.is_acdc_charger || facts.is_inverter) {
		if dcdc_changes_voltage(node) {
			continue;
		}
		let Some(voltage) = context.facts(node).device_voltage.filter(|voltage| *voltage != 0.0 && !voltage.is_nan()) else { continue };
		if voltage == bank_voltage || is_bridged(voltage) {
			continue;
		}
		let message = format!(
			"{} is rated for {}V but the battery bank is {}V. This voltage mismatch could damage the device or cause unsafe operation.",
			display_name_or_undefined(node),
			number_to_string(voltage),
			number_to_string(bank_voltage),
		);
		let mut related = vec![node.id.clone()];
		related.extend(ids(&batteries));
		issues.push(Issue::new("R-33", message, related, Vec::new()));
	}
	issues
}

/// How fast a chemistry can reasonably be charged, in C, where the battery doesn't say.
fn default_charge_rate(chemistry: &str) -> f64 {
	let text = normalized_chemistry(chemistry);
	let has = |word: &str| text.contains(word);
	if has("lifepo4") || has("lithium") || has("sodium") || has("naion") {
		1.0
	} else if has("agm") {
		0.3
	} else if has("gel") || has("flooded") {
		0.2
	} else if has("lead") {
		0.25
	} else {
		0.5
	}
}

/// Whether DC rails join two batteries, not going into anything in `avoid`. Rails that only join negative to negative don't.
fn joined_on_rails(context: &Context, from: &DiagramNode, to: &DiagramNode, avoid: &BTreeSet<String>) -> bool {
	if from.id == to.id {
		return true;
	}
	let mut visited: HashSet<&str> = HashSet::new();
	let mut queue = VecDeque::from([from.id.as_str()]);
	while let Some(id) = queue.pop_front() {
		if !visited.insert(id) {
			continue;
		}
		for wire in context.wires {
			let Some(far) = other_end(wire, id) else { continue };
			if !wire_carries(context, wire, dc_rail) {
				continue;
			}
			if let (Some(source), Some(target)) = raw_wire_ends(context.nodes, wire)
				&& source.is("DC-")
				&& target.is("DC-")
			{
				continue;
			}
			if !visited.contains(far.node_id) && !avoid.contains(far.node_id) {
				queue.push_back(far.node_id);
			}
		}
	}
	visited.contains(to.id.as_str())
}

/// Which source of charge a charger is. Shore and alternator charging never run at once, so only the larger counts.
#[derive(Clone, Copy, PartialEq)]
enum ChargeSource {
	Always,
	Shore,
	Alternator,
}

/// R-34: for each bank, against its stated limits if every battery has one, or else its capacity at what the chemistry
/// allows. A controller counts for what its array can deliver if that's less than its rating.
pub fn charge_current_over_limit(context: &Context) -> Vec<Issue> {
	let batteries = context.nodes_where(|facts| facts.is_leisure_battery);
	if batteries.is_empty() {
		return Vec::new();
	}
	let chargers = context.nodes_where(|facts| facts.is_charge_controller || facts.is_dcdc_charger || facts.is_acdc_charger);
	let not_a_way_through: BTreeSet<String> = context.nodes_where(|facts| facts.is_dcdc_charger || facts.is_acdc_charger || facts.is_charge_controller || facts.is_inverter || facts.is_inverter_charger).iter().map(|node| node.id.clone()).collect();
	let mut banks: Vec<Vec<&DiagramNode>> = Vec::new();
	for battery in &batteries {
		match banks.iter_mut().find(|bank| bank.first().is_some_and(|first| joined_on_rails(context, first, battery, &not_a_way_through))) {
			Some(bank) => bank.push(battery),
			None => banks.push(vec![battery]),
		}
	}
	let mut issues = Vec::new();
	for bank in &banks {
		let mut avoid = not_a_way_through.clone();
		avoid.extend(batteries.iter().filter(|battery| !bank.iter().any(|member| member.id == battery.id)).map(|battery| battery.id.clone()));
		let feeding: Vec<&DiagramNode> = chargers.iter().filter(|charger| {
			let mut avoiding = avoid.clone();
			avoiding.remove(&charger.id);
			bank.iter().any(|member| reaches_avoiding(context, &charger.id, &member.id, dc_positive, &avoiding))
		}).copied().collect();
		let bank_nodes: Vec<DiagramNode> = bank.iter().map(|member| (*member).clone()).collect();
		let volts = system_voltage(DiagramView { nodes: &bank_nodes, wires: context.wires });
		let (mut total_ah, mut total_limit, mut stating_limit, mut c_rate) = (0.0, 0.0, 0, 1.0);
		let mut chemistry: Option<&str> = None;
		for battery in bank {
			let facts = context.facts(battery);
			total_ah += facts.battery_ah.filter(|ah| *ah != 0.0 && !ah.is_nan()).unwrap_or(0.0);
			if let Some(limit) = facts.battery_max_charge_current {
				total_limit += limit;
				stating_limit += 1;
			}
			let stated = facts.battery_chemistry.as_deref();
			let rate = if key_capabilities(battery).is_battery { stated.map_or(0.5, default_charge_rate) } else { 0.5 };
			c_rate = math_min(c_rate, rate);
			chemistry = chemistry.or(stated.filter(|text| !text.is_empty()));
		}
		if total_ah == 0.0 && total_limit == 0.0 {
			continue;
		}
		let (limit, math) = if stating_limit == bank.len() && total_limit > 0.0 {
			(total_limit, format!("Math: datasheet max charge current {}A (summed across {stating_limit} {}).", number_to_string(total_limit), if bank.len() > 1 { "batteryies" } else { "battery" }))
		} else {
			let Some(chemistry) = chemistry.filter(|_| total_ah != 0.0) else { continue };
			let limit = c_rate * total_ah;
			let rate = number_to_string(c_rate);
			(limit, format!(
				"Math: {}Ah × {rate}C-rate = {}A max (chemistry-default {rate}C for {chemistry}; set a \"Max Charge Current\" property on the battery for a datasheet-accurate check).",
				number_to_string(total_ah),
				number_to_string(math_round(limit)),
			))
		};
		let mut notes = String::new();
		let mut counted: Vec<(f64, ChargeSource, &DiagramNode)> = Vec::new();
		for charger in &feeding {
			let facts = context.facts(charger);
			if facts.is_vsr {
				continue;
			}
			if facts.is_dcdc_charger {
				let matches_bank = match voltage_range(charger, "output") {
					Some((low, high)) => low <= volts && volts <= high,
					None => dcdc_volts(charger).1.is_none_or(|output| output == volts),
				};
				if !matches_bank {
					continue;
				}
			}
			let Some(mut amps) = facts.charger_output_current.filter(|amps| *amps != 0.0 && !amps.is_nan()) else { continue };
			if facts.is_charge_controller && !facts.is_dcdc_charger && !facts.is_acdc_charger {
				let panels = panels_feeding(context, charger);
				let watts = if panels.is_empty() { None } else { panels.iter().try_fold(-0.0, |sum: f64, panel| panel_rated_power(panel).map(|watts| sum + watts)) };
				if let Some(watts) = watts {
					let deliverable = if volts <= 0.0 { amps } else { math_min(amps, watts * 1.25 / volts) };
					if math_round(deliverable) < math_round(amps) {
						notes.push_str(&format!(
							" {} counted at {}A, what its {}W array can deliver at {}V in strong sun, not its {}A rating.",
							display_name_or_undefined(charger),
							number_to_string(math_round(deliverable)),
							number_to_string(watts),
							number_to_string(volts),
							number_to_string(amps),
						));
					}
					amps = deliverable;
				}
			}
			let source = if facts.is_dcdc_charger == facts.is_acdc_charger {
				ChargeSource::Always
			} else if facts.is_charge_controller && !panels_feeding(context, charger).is_empty() {
				ChargeSource::Always
			} else if facts.is_acdc_charger {
				ChargeSource::Shore
			} else {
				ChargeSource::Alternator
			};
			counted.push((amps, source, charger));
		}
		let total_of = |source: ChargeSource| counted.iter().filter(|item| item.1 == source).fold(-0.0, |sum: f64, item| sum + item.0);
		let (shore, alternator) = (total_of(ChargeSource::Shore), total_of(ChargeSource::Alternator));
		let both_sources = shore > 0.0 && alternator > 0.0;
		let dropped = if !both_sources {
			None
		} else if alternator <= shore {
			Some(ChargeSource::Alternator)
		} else {
			Some(ChargeSource::Shore)
		};
		let total = counted.iter().filter(|item| Some(item.1) != dropped).fold(-0.0, |sum: f64, item| sum + item.0);
		if !(total > limit) {
			continue;
		}
		let mut related = ids(bank);
		related.extend(counted.iter().map(|item| item.2.id.clone()));
		let shore_note = if both_sources {
			format!(" Shore charging ({}A) and alternator charging ({}A) never run together, so only the larger is counted.", number_to_string(math_round(shore)), number_to_string(math_round(alternator)))
		} else {
			String::new()
		};
		let message = format!("Total charge current ({}A) exceeds the battery bank's recommended maximum. {math}{notes}{shore_note} Exceeding this can shorten battery life or trip the BMS.", number_to_string(math_round(total)));
		let mut issue = Issue::new("R-34", message, related, Vec::new());
		if both_sources {
			let explanation = format!("{} Shore (mains) and alternator charging are counted one at a time, the larger of the two, since they never run together.", issue.explanation);
			issue = issue.with_explanation(explanation);
		}
		issues.push(issue);
	}
	issues
}

/// A solar controller's stated limit on PV short-circuit current: its panel, or its own fields.
fn max_pv_isc(controller: &DiagramNode) -> Option<f64> {
	if !is_charge_controller_like(controller, &key_capabilities(controller)) {
		return None;
	}
	let concept_id = property_id("MAX_PV_ISC");
	let row = controller.data.properties.iter().find(|property| {
		let name = property.name.to_lowercase();
		matches!(property.id.as_str(), "max-pv-current" | "pv-current-limit" | "max-isc") || property.id == concept_id || name.contains("max pv current") || name.contains("pv current limit") || name.contains("max isc")
	});
	let positive = |number: Option<f64>| number.filter(|number| *number > 0.0);
	positive(row.and_then(property_number)).or_else(|| positive(data_number(&controller.data, "maxPvCurrent"))).or_else(|| positive(data_number(&controller.data, "max-pv-current")))
}

/// What a PV wire leads to: everything PV or DC wiring joins it to, not entering the nodes to avoid. A control with separate
/// circuits only passes on what it should.
fn reached_on_pv<'a>(context: &Context<'a>, start: &'a str, avoid: &BTreeSet<String>) -> HashSet<&'a str> {
	let separates_circuits = |node: &DiagramNode| node_capabilities(node).is_pass_through_control && node.ports.iter().any(|port| ordinals_are_circuits(node, port));
	let mut reached: HashSet<&str> = HashSet::from([start]);
	let mut seen: HashSet<(&str, Option<&str>)> = HashSet::new();
	let mut queue: VecDeque<(&str, Option<&str>)> = VecDeque::from([(start, None)]);
	while let Some((id, entry)) = queue.pop_front() {
		if !seen.insert((id, entry)) {
			continue;
		}
		let node = context.node(id);
		for wire in context.wires {
			let Some(far) = other_end(wire, id) else { continue };
			if !wire_carries(context, wire, pv_or_dc) {
				continue;
			}
			if let (Some(entry), Some(node)) = (entry, node)
				&& !pass_through_path_exists(node, entry, far.own_port_id)
			{
				continue;
			}
			if avoid.contains(far.node_id) {
				continue;
			}
			reached.insert(far.node_id);
			let next_entry = context.node(far.node_id).filter(|next| separates_circuits(next)).map(|_| far.port_id);
			queue.push_back((far.node_id, next_entry));
		}
	}
	reached
}

/// A controller's panels by the PV input they're on, in input order. Nothing if a wire's input can't be told, or a panel
/// isn't on exactly one input.
fn panels_by_pv_input(context: &Context, controller: &DiagramNode, panel_ids: &[String]) -> Option<Vec<(u32, Vec<String>)>> {
	let controllers: BTreeSet<String> = context.nodes_where(|facts| facts.is_charge_controller).iter().map(|node| node.id.clone()).collect();
	let mut inputs: Vec<(u32, Vec<String>)> = Vec::new();
	for wire in context.wires {
		let Some(far) = other_end(wire, &controller.id) else { continue };
		let Some(port) = controller.port(far.own_port_id) else { continue };
		let is_pv = port.custom.is_none() && matches!(port.port_type.as_deref(), Some("PV+" | "PV-"));
		if !is_pv {
			continue;
		}
		let ordinal = port.ordinal.filter(|ordinal| ordinal.is_finite() && (*ordinal >= 0.0 || *ordinal == 0.0))?;
		let reached = if controllers.contains(far.node_id) { HashSet::from([far.node_id]) } else { reached_on_pv(context, far.node_id, &controllers) };
		let input = ordinal as u32;
		let position = inputs.iter().position(|(known, _)| *known == input).unwrap_or_else(|| {
			inputs.push((input, Vec::new()));
			inputs.len() - 1
		});
		for id in panel_ids.iter().filter(|id| reached.contains(id.as_str())) {
			if !inputs[position].1.contains(id) {
				inputs[position].1.push(id.clone());
			}
		}
	}
	if inputs.is_empty() || !panel_ids.iter().all(|id| inputs.iter().filter(|(_, panels)| panels.contains(id)).count() == 1) {
		return None;
	}
	inputs.retain(|(_, panels)| !panels.is_empty());
	inputs.sort_by_key(|(input, _)| *input as i32);
	Some(inputs)
}

/// R-35: against the stated PV short-circuit limit if there is one, per input if the controller has separate MPPTs, and
/// otherwise against the charge current as a stand-in. Imp is used with a smaller margin when Isc isn't known.
pub fn array_current_over_limit(context: &Context) -> Vec<Issue> {
	const TOLERANCE: f64 = 1.01;
	let mut issues = Vec::new();
	for controller in context.nodes_where(|facts| facts.is_charge_controller) {
		let isc_limit = max_pv_isc(controller).filter(|limit| *limit != 0.0);
		let current_limit = context.facts(controller).controller_max_current.filter(|limit| *limit != 0.0 && !limit.is_nan());
		let Some(limit) = isc_limit.or(current_limit) else { continue };
		let panels = panels_feeding(context, controller);
		if panels.is_empty() {
			continue;
		}
		let panel_ids = ids(&panels);
		let per_input = if isc_limit.is_some() && node_capabilities(controller).has_independent_mppts { panels_by_pv_input(context, controller, &panel_ids) } else { None };
		let groups: Vec<(Option<u32>, Vec<String>)> = match per_input {
			Some(inputs) => inputs.into_iter().map(|(input, panels)| (Some(input), panels)).collect(),
			None => vec![(None, panel_ids)],
		};
		let name = label_or(controller, "Charge controller");
		let limit_name = if isc_limit.is_some() { "max PV short-circuit current" } else { "max input current" };
		for (input, group) in groups {
			let summary = string_electrical_summary(&detect_string_configuration(&group, context.view()), context.nodes);
			let usable = |current: Option<f64>| current.filter(|amps| *amps != 0.0 && !amps.is_nan());
			let (current, is_isc) = match (usable(summary.total_isc), usable(summary.total_imp)) {
				(Some(isc), _) => (isc, true),
				(None, Some(imp)) => (imp, false),
				(None, None) => continue,
			};
			let (factor, factor_text) = if is_isc { (1.25, "× 1.25 NEC safety factor") } else { (1.1, "× 1.10 safety factor") };
			let design_current = factor * current;
			if !(design_current > limit * TOLERANCE) {
				continue;
			}
			let watts = if summary.total_wattage > 0.0 { format!(" ({}W total)", number_to_string(summary.total_wattage)) } else { String::new() };
			let (subject, per_mppt) = match input {
				Some(input) => (format!("PV input {input} array"), " per MPPT"),
				None => ("Array".to_string(), ""),
			};
			let message = format!(
				"{subject} {} {}A {factor_text} = {}A exceeds {name}'s {}A {limit_name}{per_mppt} ({}){watts}. Use a larger controller or reduce parallel strings.",
				if is_isc { "Isc" } else { "Imp" },
				to_fixed(current, 1),
				to_fixed(design_current, 1),
				number_to_string(limit),
				summary.config_description,
			);
			let mut related = group;
			related.push(controller.id.clone());
			issues.push(Issue::new("R-35", message, related, Vec::new()));
		}
	}
	issues
}

/// Whether a port is one a cable run's length matters for: any rail, PV, AC or protective conductor, but not a chassis stud.
fn port_needs_run_length(node: &DiagramNode, port_id: &str) -> bool {
	let Some(port) = node.port(port_id).filter(|port| port.custom.is_none()) else { return false };
	let port_type = port.port_type.as_deref().filter(|port_type| !port_type.is_empty());
	let end = EndType { port_type, chassis_stud: false };
	end.is_either("DC+", "DC-") || end.is_either("PV+", "PV-") || end.is_ac_line() || end.is("N") || end.is("PE") || (end.is("GND") && !port.is_chassis_stud)
}

/// R-36: runs that aren't direct, leaving out negative returns because they follow the positive, and taking the AC runs
/// between the same two nodes as one. A run is sized once any of its wires has a length.
pub fn cable_lengths_missing(context: &Context) -> Vec<Issue> {
	let runs = trace_circuit_runs(context.view());
	let first_wire = |id: &str| context.wires.iter().find(|wire| wire.id == id);
	let mut absorbed: HashSet<&str> = HashSet::new();
	let mut unsized_runs: Vec<(&str, Vec<&str>, Vec<&str>)> = Vec::new();
	for run in &runs {
		if run.is_direct || run.kind == CircuitKind::DcNegative || absorbed.contains(run.id.as_str()) {
			continue;
		}
		let mut wire_ids = run.wire_ids.clone();
		if run.kind == CircuitKind::Ac {
			for other in runs.iter().filter(|other| other.id != run.id && other.kind == CircuitKind::Ac && other.has_same_ends(run)) {
				absorbed.insert(other.id.as_str());
				wire_ids.extend(other.wire_ids.iter().copied());
			}
		}
		let is_positive = |length: Option<f64>| length.is_some_and(|length| length > 0.0);
		if wire_ids.iter().filter_map(|id| first_wire(id)).any(|wire| is_positive(wire.wire_length) || is_positive(wire.circuit_run_length)) {
			continue;
		}
		let needs_length = wire_ids.iter().filter_map(|id| first_wire(id)).any(|wire| {
			let (Some(source), Some(target)) = (context.node(&wire.source_node_id), context.node(&wire.target_node_id)) else { return false };
			port_needs_run_length(source, &wire.source_port_id) || port_needs_run_length(target, &wire.target_port_id)
		});
		if !needs_length {
			continue;
		}
		let mut node_ids = vec![run.source_node_id];
		if run.load_node_id != run.source_node_id {
			node_ids.push(run.load_node_id);
		}
		unsized_runs.push((run.description.as_str(), wire_ids, node_ids));
	}
	if unsized_runs.is_empty() {
		return Vec::new();
	}
	fn unique<'a>(ids: impl Iterator<Item = &'a str>) -> Vec<String> {
		let mut seen: HashSet<&str> = HashSet::new();
		ids.filter(|id| seen.insert(id)).map(str::to_string).collect()
	}
	let wire_ids = unique(unsized_runs.iter().flat_map(|run| run.1.iter().copied()));
	let node_ids = unique(unsized_runs.iter().flat_map(|run| run.2.iter().copied()));
	let count = unsized_runs.len();
	let phrase = if count > 1 { "s do" } else { " does" };
	let mut issue = Issue::new("R-36", format!("{count} cable run{phrase} not have a length specified."), node_ids, wire_ids);
	issue.detail_label = Some("Unsized runs".to_string());
	issue.detail_items = Some(unsized_runs.iter().map(|run| run.0.to_string()).collect());
	issue.action_button = Some(ActionButton { label: "Set Cable Run Lengths".to_string(), action: "open-cable-run-lengths".to_string() });
	vec![issue]
}

/// R-37: a switch must carry what the largest fuse wired to it lets through. The first fuse found counts even at zero.
pub fn isolator_undersized(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for switch in context.nodes_where(|facts| facts.is_isolation_switch) {
		let Some(rating) = switch_rating(switch) else { continue };
		let mut largest: Option<(&DiagramNode, f64)> = None;
		for wire in context.wires {
			let Some(far) = other_end(wire, &switch.id).and_then(|far| context.node(far.node_id)) else { continue };
			let facts = context.facts(far);
			let Some(amps) = facts.fuse_rating.filter(|_| facts.is_dc_fuse_or_breaker) else { continue };
			if largest.is_none_or(|(_, most)| amps > most) {
				largest = Some((far, amps));
			}
		}
		let Some((fuse, amps)) = largest.filter(|(_, amps)| *amps > rating) else { continue };
		let (rating_text, amps_text) = (number_to_string(rating), number_to_string(amps));
		let message = format!(
			"{} rated at {rating_text}A is connected to a {amps_text}A {}. The switch may overheat before the fuse blows. Use a switch rated for at least {amps_text}A.",
			label_or(switch, "DC Isolator"),
			label_or(fuse, "Fuse"),
		);
		let fix = AutoFix::SetNodeProperty { node_id: switch.id.clone(), property_id: property_id("MAX_RATING").to_string(), value: format!("{amps_text} A") };
		issues.push(Issue::new("R-37", message, vec![switch.id.clone(), fuse.id.clone()], Vec::new()).with_auto_fix(fix));
	}
	issues
}

/// Whether an isolator can be found going out of an inverter's DC+ terminals. Each node's own DC+ ports lead on, through
/// fuses and shunts. Batteries, busbars and fuse boxes end the search.
fn has_isolator_on_feed(context: &Context, inverter: &DiagramNode) -> bool {
	let mut visited: HashSet<&str> = HashSet::from([inverter.id.as_str()]);
	let mut queue = VecDeque::from([inverter.id.as_str()]);
	while let Some(id) = queue.pop_front() {
		let Some(node) = context.node(id) else { continue };
		for wire in context.wires {
			let Some(far) = other_end(wire, id) else { continue };
			if !port_is(node, far.own_port_id, "DC+") || visited.contains(far.node_id) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			visited.insert(far.node_id);
			let facts = context.facts(next);
			if facts.is_isolation_switch {
				return true;
			}
			let stops_here = facts.is_battery || facts.is_busbar || facts.is_fuse_box || facts.is_lynx_distributor || facts.is_fused_busbar;
			if !stops_here && (facts.is_dc_fuse_or_breaker || facts.is_shunt) {
				queue.push_back(far.node_id);
			}
		}
	}
	false
}

/// R-40: nothing to say on a system with a Cerbo GX.
pub fn inverter_without_isolator(context: &Context) -> Vec<Issue> {
	if !context.nodes_where(|facts| facts.is_cerbo_gx).is_empty() {
		return Vec::new();
	}
	let mut issues = Vec::new();
	for inverter in context.nodes_where(|facts| facts.is_inverter) {
		if has_isolator_on_feed(context, inverter) {
			continue;
		}
		let message = format!("{} has no isolation switch on its DC feed. Add a DC isolator for safe maintenance and emergency shutdown.", label_or(inverter, "Inverter"));
		issues.push(Issue::new("R-40", message, vec![inverter.id.clone()], Vec::new()));
	}
	issues
}

/// R-18: only a system with a house battery, an inverter or a consumer unit needs one. Any wire on any ground point will do.
pub fn ground_point(context: &Context) -> Vec<Issue> {
	let first_of = |test: fn(&DiagramNode) -> bool| context.nodes.iter().find(|node| test(node));
	let (battery, inverter, consumer) = (first_of(is_leisure_battery), first_of(is_inverter), first_of(is_consumer_unit));
	let Some(subject) = battery.or(consumer).or(inverter) else { return Vec::new() };
	let grounds: Vec<&DiagramNode> = context.nodes.iter().filter(|node| is_chassis_ground(node)).collect();
	let is_wired = |ground: &&DiagramNode| context.wires.iter().any(|wire| wire.source_node_id == ground.id || wire.target_node_id == ground.id);
	if grounds.iter().any(|ground| is_wired(ground)) {
		return Vec::new();
	}
	let message = if grounds.is_empty() {
		"No ground point in this diagram. Add a chassis ground (van/boat) or mains earth point (home) and wire it in."
	} else {
		"A ground point exists but is not wired. Connect it to your system."
	};
	let mut related = vec![subject.id.clone()];
	related.extend(grounds.iter().map(|ground| ground.id.clone()));
	vec![Issue::new("R-18", message.to_string(), related, Vec::new())]
}

fn has_nmea_port(node: &DiagramNode) -> bool {
	node.ports.iter().any(is_nmea_port)
}

fn is_nmea_port(port: &crate::diagram::Port) -> bool {
	port.port_type.as_deref() == Some("NMEA2000")
}

/// The port a wire end names on a node. The first with that id decides, even if a later one would be NMEA.
fn nmea_port_named(node: &DiagramNode, port_id: &str) -> bool {
	node.ports.iter().find(|port| port.id == port_id).is_some_and(is_nmea_port)
}

/// NMEA 2000 networks: nodes with a bus port, joined by wires that land on bus ports at both ends. A member comes first
/// by its place in the diagram, and the rest as a breadth-first walk finds them.
fn nmea_networks<'a>(context: &Context<'a>) -> Vec<Vec<&'a DiagramNode>> {
	let nodes = context.nodes;
	let find = |id: &str| nodes.iter().find(|node| node.id == id);
	let members: HashSet<&str> = nodes.iter().filter(|node| has_nmea_port(node)).map(|node| node.id.as_str()).collect();
	let mut visited: HashSet<&str> = HashSet::new();
	let mut networks = Vec::new();
	for start in nodes.iter().filter(|node| has_nmea_port(node)) {
		if !visited.insert(start.id.as_str()) {
			continue;
		}
		let mut network = Vec::new();
		let mut queue = VecDeque::from([start.id.as_str()]);
		while let Some(id) = queue.pop_front() {
			let Some(node) = find(id) else { continue };
			network.push(node);
			for wire in context.wires {
				let (other, own_port, other_port) = if wire.source_node_id == id {
					(wire.target_node_id.as_str(), &wire.source_port_id, &wire.target_port_id)
				} else if wire.target_node_id == id {
					(wire.source_node_id.as_str(), &wire.target_port_id, &wire.source_port_id)
				} else {
					continue;
				};
				if visited.contains(other) || !members.contains(other) {
					continue;
				}
				let joined = nmea_port_named(node, own_port) && find(other).is_some_and(|other| nmea_port_named(other, other_port));
				if joined {
					visited.insert(other);
					queue.push_back(other);
				}
			}
		}
		networks.push(network);
	}
	networks
}

fn ids(nodes: &[&DiagramNode]) -> Vec<String> {
	nodes.iter().map(|node| node.id.clone()).collect()
}

/// A node with no component id reads the spec of an empty one, rather than falling back on its type.
fn own_spec(node: &DiagramNode) -> crate::spec::ComponentSpec {
	component_spec(node.data.component_id.as_deref().unwrap_or(""))
}

/// A bank and the loads on it, found by walking DC+ wiring out of one series string. Other strings the walk meets on a plain
/// run of wire join the bank. Past a selector they don't, since it may not be joining them at the time.
struct BankLoads<'a> {
	batteries: Vec<&'a DiagramNode>,
	loads: Vec<&'a DiagramNode>,
}

fn walk_bank_loads<'a>(context: &Context<'a>, start: &[&'a DiagramNode], strings: &[Vec<&'a DiagramNode>], visited: &mut HashSet<&'a str>) -> BankLoads<'a> {
	let mut bank = BankLoads { batteries: Vec::new(), loads: Vec::new() };
	let mut seen_states: HashSet<(&str, &str, bool)> = HashSet::new();
	let mut seen_loads: HashSet<&str> = HashSet::new();
	let mut queue: VecDeque<(&str, Option<&str>, bool)> = VecDeque::new();
	for member in start {
		visited.insert(member.id.as_str());
		bank.batteries.push(member);
		queue.push_back((member.id.as_str(), None, false));
	}
	while let Some((id, entry, past_selector)) = queue.pop_front() {
		let Some(node) = context.node(id) else { continue };
		let facts = context.facts(node);
		let capabilities = node_capabilities(node);
		let joins_ports = entry.is_none_or(str::is_empty) || facts.is_fuse_box || passes_on_dc_feed(node) || capabilities.is_pass_through_control || capabilities.is_wire_junction;
		let beyond_selector = past_selector || facts.is_selector_switch;
		for wire in context.wires {
			let Some(far) = other_end(wire, id) else { continue };
			if !wire_carries(context, wire, dc_positive) {
				continue;
			}
			if !joins_ports && entry != Some(far.own_port_id) {
				continue;
			}
			if !switch_path_exists(node, entry.unwrap_or(""), far.own_port_id) {
				continue;
			}
			if !seen_states.insert((far.node_id, far.port_id, beyond_selector)) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			if !beyond_selector && !visited.contains(far.node_id) {
				if let Some(string) = strings.iter().find(|string| string.iter().any(|member| member.id == far.node_id)) {
					for member in string {
						visited.insert(member.id.as_str());
						bank.batteries.push(member);
						queue.push_back((member.id.as_str(), None, false));
					}
					continue;
				}
			}
			let next_facts = context.facts(next);
			if next_facts.is_battery {
				continue;
			}
			queue.push_back((far.node_id, Some(far.port_id), beyond_selector));
			if next_facts.is_fuse_box || passes_on_dc_feed(next) {
				continue;
			}
			let next_capabilities = node_capabilities(next);
			if next_capabilities.is_pass_through_control || next_capabilities.is_wire_junction || key_capabilities(next).is_cranking_load {
				continue;
			}
			if (next_facts.is_inverter || next_facts.is_inverter_charger || next_facts.is_dc_load) && seen_loads.insert(next.id.as_str()) {
				bank.loads.push(next);
			}
		}
	}
	bank
}

/// What a series string can deliver is its weakest battery's limit, and strings in parallel add up. No answer unless every
/// battery states one.
fn bank_discharge_limit(context: &Context, batteries: &[&DiagramNode]) -> Option<f64> {
	let mut total = 0.0;
	for string in series_strings(batteries, context.view()) {
		let mut weakest = f64::INFINITY;
		for battery in string {
			let limit = Some(battery).filter(|battery| key_capabilities(battery).is_battery).and_then(|battery| concept_number(&battery.data.properties, "BATTERY_MAX_DISCHARGE", false, None)).filter(|limit| *limit > 0.0)?;
			weakest = math_min(weakest, limit);
		}
		if weakest.is_finite() {
			total += weakest;
		}
	}
	Some(total)
}

/// R-58: continuous loads add up. Of the intermittent ones, only the largest counts, or 10% of them all if that's more.
pub fn load_over_discharge_limit(context: &Context) -> Vec<Issue> {
	const SHOWN_LOADS: usize = 6;
	let batteries = context.nodes_where(|facts| facts.is_leisure_battery);
	if batteries.is_empty() {
		return Vec::new();
	}
	let volts = context.system_voltage();
	let strings = series_strings(&batteries, context.view());
	let mut visited: HashSet<&str> = HashSet::new();
	let mut banks = Vec::new();
	for string in &strings {
		if string.iter().any(|member| visited.contains(member.id.as_str())) {
			continue;
		}
		banks.push(walk_bank_loads(context, string, &strings, &mut visited));
	}
	let mut issues = Vec::new();
	for bank in banks {
		let Some(limit) = bank_discharge_limit(context, &bank.batteries).filter(|limit| *limit > 0.0) else { continue };
		let datasheet_sum = bank.batteries.iter().filter_map(|battery| context.facts(battery).battery_max_discharge_current).fold(-0.0, |sum: f64, amps| sum + amps);
		let weakest_note = if datasheet_sum > limit { " (a series string delivers only what its weakest battery can)" } else { "" };
		let mut draws: Vec<(f64, &DiagramNode, bool)> = bank.loads.iter().filter_map(|load| {
			let amps = if is_inverter(load) || key_capabilities(load).is_inverter_charger { Some(inverter_draw(load, volts)) } else { device_current(load, volts) };
			amps.filter(|amps| *amps > 0.0).map(|amps| (amps, *load, key_capabilities(load).is_intermittent_load))
		}).collect();
		let continuous: f64 = draws.iter().filter(|draw| !draw.2).fold(-0.0, |sum, draw| sum + draw.0);
		let intermittent: Vec<f64> = draws.iter().filter(|draw| draw.2).map(|draw| draw.0).collect();
		let largest = intermittent.iter().fold(0.0, |most, amps| math_max(most, *amps));
		let tenth = if intermittent.is_empty() { -0.0 } else { intermittent.iter().fold(-0.0, |sum, amps| sum + amps) * 0.1 };
		let intermittent_share = math_max(largest, tenth);
		let total = continuous + intermittent_share;
		if total <= limit {
			continue;
		}
		let mut related = ids(&bank.batteries);
		related.extend(draws.iter().map(|draw| draw.1.id.clone()));
		draws.sort_by(|one, other| other.0.total_cmp(&one.0));
		let shown: Vec<String> = draws.iter().take(SHOWN_LOADS).map(|(amps, load, is_intermittent)| {
			let name = label_or(load, load.component_key());
			format!("{name} {}A{}", number_to_string(*amps), if *is_intermittent { " (intermittent)" } else { "" })
		}).collect();
		let mut counted = shown.join(", ");
		if draws.len() > SHOWN_LOADS {
			counted.push_str(&format!(", +{} more", draws.len() - SHOWN_LOADS));
		}
		let intermittent_note = if intermittent.len() <= 1 {
			String::new()
		} else {
			format!(", taking the {} intermittent loads as {}A (the largest, or 10% of their total)", intermittent.len(), number_to_string(math_round(intermittent_share)))
		};
		let rounded_total = number_to_string(math_round(total));
		// Both figures for the limit are the rounded one, including where it's called the sum of the datasheets.
		let shown_limit = number_to_string(if limit.is_finite() { math_round(limit) } else { limit });
		let message = format!(
			"Connected DC load (~{rounded_total}A) exceeds the battery bank's max continuous discharge ({shown_limit}A). Math: sum of datasheet \"Max Continuous Discharge\" across {} batter{}{weakest_note} = {shown_limit}A; sum of {} connected load{} (rated current at {}V) = {rounded_total}A{intermittent_note}. Counted: {counted}.",
			bank.batteries.len(),
			if bank.batteries.len() > 1 { "ies" } else { "y" },
			draws.len(),
			if draws.len() > 1 { "s" } else { "" },
			number_to_string(volts),
		);
		issues.push(Issue::new("R-58", message, related, Vec::new()));
	}
	issues
}

/// R-59: a backbone has a terminator at each end, whether fitted separately or built into a part.
pub fn nmea_terminators(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for network in nmea_networks(context) {
		if network.len() < 2 {
			continue;
		}
		let terminators: u32 = network.iter().map(|node| own_spec(node).nmea2000.map_or(0, |nmea| u32::from(nmea.terminators))).sum();
		let message = match terminators {
			0 => "NMEA 2000 network has 0 terminators — add one to each end of the backbone.".to_string(),
			1 => "NMEA 2000 network has only 1 terminator — add a second one at the opposite end of the backbone.".to_string(),
			2 => continue,
			count => format!("NMEA 2000 network has {count} terminators — remove the extras so exactly two remain (one at each end)."),
		};
		issues.push(Issue::new("R-59", message, ids(&network), Vec::new()));
	}
	issues
}

/// R-60: something has to put 12 V on the backbone.
pub fn nmea_powered_tee(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for network in nmea_networks(context) {
		if network.len() >= 2 && !network.iter().any(|node| own_spec(node).nmea2000.is_some_and(|nmea| nmea.power_tee)) {
			issues.push(Issue::new("R-60", "NMEA 2000 network has no Powered Tee — add one to inject 12 V onto the backbone.".to_string(), ids(&network), Vec::new()));
		}
	}
	issues
}

fn is_common_fuse_run(wires: &[Wire], wire: &Wire) -> Option<u32> {
	let count = effective_parallel_count(wires, wire);
	(count >= 2 && wire.parallel_fuse_topology.as_deref() == Some("common")).then_some(count)
}

/// A wire from a neutral port to an earth port, going by the ports as they stand.
fn is_bond_wire(context: &Context, wire: &Wire) -> bool {
	let port_at = |node_id: &str, port_id: &str| context.node(node_id).and_then(|node| node.port(port_id));
	let (Some(source), Some(target)) = (port_at(&wire.source_node_id, &wire.source_port_id), port_at(&wire.target_node_id, &wire.target_port_id)) else { return false };
	let is_any = |types: &[&str]| [source, target].iter().any(|port| port.custom.is_none() && port.port_type.as_deref().is_some_and(|port_type| types.contains(&port_type)));
	is_any(&["N"]) && is_any(&["PE", "GND"])
}

/// Whether a part bonds its own neutral to earth: its panel says, or else its component does.
fn bonds_neutral_internally(node: &DiagramNode) -> bool {
	let bond_id = property_id("NEUTRAL_EARTH_BOND");
	let row = node.data.properties.iter().find(|property| base_id(&property.id) == bond_id || property.name.to_lowercase() == "neutral-earth bond");
	if let Some(row) = row {
		return !says_no(&property_text(row));
	}
	ac_bonds_neutral(&node.component_key().to_lowercase(), node.data.model.as_deref().filter(|model| !model.is_empty())) == Some(true)
}

/// Bond wires on an inverter's output: following neutral conductors from its N ports, up to another inverter or shore inlet,
/// any of which ends the search on that port with nothing found.
fn bonds_on_output<'a>(context: &Context<'a>, inverter: &DiagramNode, bonds: &[&'a Wire]) -> Vec<&'a Wire> {
	let is_neutral = |wire: &Wire| conductor_among(context.nodes, wire) == Some("N");
	let mut found: Vec<&Wire> = Vec::new();
	'ports: for port in inverter.ports.iter().filter(|port| has_port_type(port, "N")) {
		let mut reached: HashSet<&str> = HashSet::new();
		let mut queue: VecDeque<(&str, &str)> = VecDeque::new();
		for wire in context.wires.iter().filter(|wire| is_neutral(wire)) {
			let Some(far) = other_end(wire, &inverter.id).filter(|far| far.own_port_id == port.id) else { continue };
			if far.node_id != inverter.id && reached.insert(far.node_id) {
				queue.push_back((far.node_id, far.port_id));
			}
		}
		while let Some((id, entry)) = queue.pop_front() {
			let Some(node) = context.node(id) else { continue };
			let capabilities = node_capabilities(node);
			if capabilities.is_inverter || capabilities.is_shore_power {
				continue 'ports;
			}
			let is_selector = context.facts(node).is_selector_switch;
			for wire in context.wires.iter().filter(|wire| is_neutral(wire)) {
				let Some(far) = other_end(wire, id) else { continue };
				if is_selector && !switch_path_exists(node, entry, far.own_port_id) {
					continue;
				}
				if far.node_id != inverter.id && reached.insert(far.node_id) {
					queue.push_back((far.node_id, far.port_id));
				}
			}
		}
		for wire in bonds {
			let on_neutral = |node_id: &'a str, port_id: &'a str| context.node(node_id).and_then(|node| node.port(port_id)).filter(|end_port| has_port_type(end_port, "N")).map(|end_port| (node_id, end_port));
			let Some((node_id, end_port)) = on_neutral(&wire.source_node_id, &wire.source_port_id).or_else(|| on_neutral(&wire.target_node_id, &wire.target_port_id)) else { continue };
			let is_here = node_id == inverter.id && end_port.id == port.id;
			if (is_here || reached.contains(node_id)) && !found.iter().any(|known| known.id == wire.id) {
				found.push(wire);
			}
		}
	}
	found
}

/// R-42: bond wires, and inverters that bond internally with a bond wire on their output as well.
pub fn multiple_neutral_bonds(context: &Context) -> Vec<Issue> {
	let bonds: Vec<&Wire> = context.wires.iter().filter(|wire| is_bond_wire(context, wire)).collect();
	let bonding_inverters: Vec<&DiagramNode> = context.nodes_where(|facts| facts.is_inverter).into_iter().filter(|inverter| bonds_neutral_internally(inverter) && !bonds_on_output(context, inverter, &bonds).is_empty()).collect();
	let total = bonds.len() + bonding_inverters.len();
	if total < 2 {
		return Vec::new();
	}
	let mut seen: HashSet<&str> = HashSet::new();
	let mut related: Vec<String> = Vec::new();
	for id in bonds.iter().flat_map(|wire| [wire.source_node_id.as_str(), wire.target_node_id.as_str()]).chain(bonding_inverters.iter().map(|inverter| inverter.id.as_str())) {
		if seen.insert(id) {
			related.push(id.to_string());
		}
	}
	let message = if bonding_inverters.is_empty() {
		format!("{total} neutral-earth bonds found. Only one bond is typically allowed per system to prevent circulating ground currents.")
	} else {
		let names: Vec<&str> = bonding_inverters.iter().map(|inverter| label_or(inverter, "Inverter")).collect();
		let (bonds_word, its) = if bonding_inverters.len() == 1 { ("bonds", "its") } else { ("bond", "their") };
		format!("{total} neutral-earth bonds found: {} {bonds_word} {its} own neutral to earth while inverting, so a bond drawn on {its} output is a second one. Only one bond is typically allowed per system to prevent circulating ground currents.", names.join(", "))
	};
	vec![Issue::new("R-42", message, related, bonds.iter().map(|wire| wire.id.clone()).collect())]
}

/// What a port counts as for whether a selector passes it on to another: L1 is L, and SENSE is SIG. A custom port is an end of
/// no type, and a port without a type isn't an end.
fn selector_end<'a>(node: &'a DiagramNode, port_id: &str) -> Option<(Option<&'a str>, bool)> {
	let port = node.port(port_id)?;
	if port.custom.is_some() {
		return Some((None, false));
	}
	let port_type = port.port_type.as_deref().filter(|port_type| !port_type.is_empty())?;
	let is_stud = port_type == "GND" && port.is_chassis_stud;
	Some((Some(match port_type {
		"L" | "L1" => "L",
		"SIG" | "SENSE" => "SIG",
		other => other,
	}), is_stud))
}

/// What an inverter's AC output feeds: walked per port along line and neutral, leaving out any port's walk that meets a
/// source, since that side isn't only this inverter's.
fn fed_by_inverter_output<'a>(context: &Context<'a>, inverter: &'a DiagramNode) -> HashSet<&'a str> {
	let carries_ac: Carries = |end| end.is_ac_line() || end.is("N");
	let mut fed: HashSet<&str> = HashSet::new();
	'ports: for port in inverter.ports.iter().filter(|port| port.custom.is_none()) {
		let end = EndType { port_type: port.port_type.as_deref().filter(|port_type| !port_type.is_empty()), chassis_stud: false };
		if !carries_ac(&end) {
			continue;
		}
		let mut reached: HashSet<&str> = HashSet::new();
		let mut queue: VecDeque<(&DiagramNode, &str)> = VecDeque::new();
		for wire in context.wires {
			let Some(far) = other_end(wire, &inverter.id).filter(|far| far.own_port_id == port.id) else { continue };
			if !wire_carries(context, wire, carries_ac) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			if next.id != inverter.id && reached.insert(next.id.as_str()) {
				queue.push_back((next, far.port_id));
			}
		}
		while let Some((node, entry)) = queue.pop_front() {
			let facts = context.facts(node);
			if facts.is_inverter || facts.is_shore_power_inlet {
				continue 'ports;
			}
			let entry_end = selector_end(node, entry);
			for wire in context.wires {
				let Some(far) = other_end(wire, &node.id) else { continue };
				if !wire_carries(context, wire, carries_ac) {
					continue;
				}
				if facts.is_selector_switch {
					let (Some(from), Some(to)) = (entry_end, selector_end(node, far.own_port_id)) else { continue };
					if from != to || !switch_path_exists(node, entry, far.own_port_id) {
						continue;
					}
				}
				let Some(next) = context.node(far.node_id) else { continue };
				if next.id != inverter.id && reached.insert(next.id.as_str()) {
					queue.push_back((next, far.port_id));
				}
			}
		}
		fed.extend(reached);
	}
	fed
}

/// R-43: only in a system with no bond wire at all, and an inverter that doesn't bond its own neutral.
pub fn rcd_on_floating_neutral(context: &Context) -> Vec<Issue> {
	let residual_devices: Vec<&DiagramNode> = context.nodes.iter().filter(|node| own_spec(node).protection.is_some_and(|protection| protection.residual_current == Some(true)) || context.facts(node).is_consumer_unit).collect();
	if residual_devices.is_empty() || context.wires.iter().any(|wire| is_bond_wire(context, wire)) {
		return Vec::new();
	}
	let mut issues = Vec::new();
	for inverter in context.nodes_where(|facts| facts.is_inverter) {
		if bonds_neutral_internally(inverter) {
			continue;
		}
		let fed = fed_by_inverter_output(context, inverter);
		if !residual_devices.iter().any(|device| fed.contains(device.id.as_str())) {
			continue;
		}
		let message = format!("{} has a floating neutral and is connected to an RCD/RCBO. Without a neutral-earth bond, the RCD/RCBO may not trip during an earth fault.", label_or(inverter, "Inverter"));
		let mut related = vec![inverter.id.clone()];
		related.extend(ids(&residual_devices));
		issues.push(Issue::new("R-43", message, related, Vec::new()));
	}
	issues
}

/// What a battery-side walk can pass through to carry on looking: parts that only pass current on.
fn passes_current_on(node: &DiagramNode, facts: &NodeFacts) -> bool {
	let spec = own_spec(node);
	if spec.sizing_pass_through == Some(true) || spec.protection.is_some_and(|protection| protection.inline == Some(true)) {
		return true;
	}
	let capabilities = node_capabilities(node);
	capabilities.is_pass_through_control || capabilities.is_wire_junction || facts.is_busbar
}

/// Whether this device's DC+ side reaches a battery, or a converter whose output could be feeding it at this voltage.
/// Walks out along wires on DC+ ports. Without reaching either, only a converter's say-so can clear the device.
fn fed_at_own_voltage(context: &Context, device: &DiagramNode, voltage: f64) -> bool {
	let mut visited: HashSet<&str> = HashSet::from([device.id.as_str()]);
	let mut queue = VecDeque::from([device]);
	let mut feeds_it = false;
	while let Some(node) = queue.pop_front() {
		for wire in context.wires {
			let Some(far) = other_end(wire, &node.id) else { continue };
			if !port_is(node, far.own_port_id, "DC+") || visited.contains(far.node_id) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			let facts = context.facts(next);
			if facts.is_dcdc_voltage_converter {
				let Some(port) = next.port(far.port_id) else { continue };
				let is_output = matches!(port.role, Some(PortRole::Out | PortRole::Load | PortRole::Bat));
				if !has_port_type(port, "DC+") || !is_output {
					continue;
				}
				match voltage_range(next, "output") {
					Some((low, high)) => {
						if voltage >= low {
							feeds_it |= voltage <= high;
						}
					}
					None => feeds_it |= dcdc_volts(next).1 == Some(voltage),
				}
			} else if facts.is_battery {
				return false;
			} else if passes_current_on(next, facts) {
				visited.insert(far.node_id);
				queue.push_back(next);
			}
		}
	}
	feeds_it
}

/// R-53: a device on a voltage other than the bank's. A converter is fine as long as a side can match, and a controller
/// whose output range covers the bank.
pub fn component_voltage_mismatch(context: &Context) -> Vec<Issue> {
	let bank_voltage = context.system_voltage();
	if !(bank_voltage > 0.0) {
		return Vec::new();
	}
	let covers = |range: Option<(f64, f64)>| range.is_some_and(|(low, high)| bank_voltage >= low && bank_voltage <= high);
	let mut issues = Vec::new();
	for node in context.nodes_where(|facts| facts.is_inverter || facts.is_inverter_charger || facts.is_charge_controller || facts.is_dcdc_charger || facts.is_acdc_charger) {
		let facts = context.facts(node);
		let name = label_or(node, node.node_type.as_deref().filter(|node_type| !node_type.is_empty()).unwrap_or("Component"));
		if facts.is_dcdc_charger && facts.is_dcdc_voltage_converter {
			if covers(voltage_range(node, "input")) || covers(voltage_range(node, "output")) {
				continue;
			}
			if let (Some(input), Some(output)) = dcdc_volts(node) {
				if input != bank_voltage && output != bank_voltage {
					let message = format!(
						"{name} has input {}V and output {}V, but neither matches the {}V battery bank. One side of the converter should match the system voltage.",
						number_to_string(input),
						number_to_string(output),
						number_to_string(bank_voltage),
					);
					issues.push(Issue::new("R-53", message, vec![node.id.clone()], Vec::new()));
				}
			}
			continue;
		}
		if facts.is_charge_controller && covers(voltage_range(node, "output")) {
			continue;
		}
		let Some(voltage) = facts.device_voltage.filter(|voltage| *voltage != bank_voltage) else { continue };
		if fed_at_own_voltage(context, node, voltage) {
			continue;
		}
		let message = format!("{name} is rated for {}V but the battery bank is {}V. This voltage mismatch could damage the component or cause a fire.", number_to_string(voltage), number_to_string(bank_voltage));
		issues.push(Issue::new("R-53", message, vec![node.id.clone()], Vec::new()));
	}
	issues
}

/// A wire's conductor area. Numbers are mm². Text is read as `parseFloat` reads it, and with the unit AWG a gauge
/// becomes its area: a whole number from 0 to 18, or 1/0 to 4/0, which aren't the sizes `awg_to_mm2` has.
pub(super) fn wire_area(wire: &Wire) -> Option<f64> {
	const WHOLE_GAUGES: [f64; 19] = [53.5, 42.4, 33.6, 26.7, 21.2, 16.8, 13.3, 10.6, 8.37, 6.63, 5.26, 4.17, 3.31, 2.62, 2.08, 1.65, 1.31, 1.04, 0.82];
	match wire.wire_size.as_ref()? {
		Value::Number(number) => number.as_f64().filter(|area| area.is_finite()),
		Value::String(text) => {
			let text = text.trim().to_uppercase();
			let area = Some(parse_float(&text)).filter(|area| area.is_finite())?;
			if wire.wire_size_unit.as_deref() != Some("AWG") {
				return Some(area);
			}
			Some(match text.as_str() {
				"1/0" => 53.5,
				"2/0" => 67.4,
				"3/0" => 85.0,
				"4/0" => 107.2,
				digits if digits.bytes().all(|byte| byte.is_ascii_digit()) => digits.parse::<usize>().ok().and_then(|gauge| WHOLE_GAUGES.get(gauge)).copied().unwrap_or(area),
				_ => area,
			})
		}
		_ => None,
	}
}

/// R-54: the ground bond has to be able to carry what the DC+ feed can. A bond is a wire from a PE or GND port to a ground
/// point, or a wire that only states ground and negative are common.
pub fn ground_bond_undersized(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for inverter in context.nodes_where(|facts| facts.is_inverter) {
		let wires: Vec<(&Wire, &Port, &str)> = context.wires.iter().filter_map(|wire| {
			let far = other_end(wire, &inverter.id)?;
			Some((wire, inverter.port(far.own_port_id)?, far.node_id))
		}).collect();
		let mut feed: Option<(&Wire, f64)> = None;
		for (wire, port, _) in &wires {
			if !has_port_type(port, "DC+") {
				continue;
			}
			let Some(area) = wire_area(wire) else { continue };
			if area > feed.map_or(0.0, |(_, most)| most) {
				feed = Some((wire, area));
			}
		}
		let Some((feed_wire, feed_area)) = feed else { continue };
		let mut bond: Option<(&Wire, f64)> = None;
		for (wire, port, far) in &wires {
			if !has_port_type(port, "PE") && !has_port_type(port, "GND") {
				continue;
			}
			let reaches_ground = context.node(far).is_some_and(|far| context.facts(far).is_chassis_ground) || is_plain_ground_link(context.nodes, wire);
			if !reaches_ground {
				continue;
			}
			let Some(area) = wire_area(wire) else { continue };
			if area < bond.map_or(f64::INFINITY, |(_, least)| least) {
				bond = Some((wire, area));
			}
		}
		let Some((bond_wire, bond_area)) = bond.filter(|(_, area)| *area < feed_area * THRESHOLDS.ground_bond_slack) else { continue };
		let message = format!(
			"{} ground bond ({}mm²) is smaller than its DC positive feed ({}mm²). Size the grounding conductor equal to the DC+ cable so it can safely carry fault current back to ground.",
			label_or(inverter, "Inverter"),
			number_to_string(bond_area),
			number_to_string(feed_area),
		);
		let fix = AutoFix::SetWireSize { wire_ids: vec![bond_wire.id.clone()], mm2: feed_area, owned: Some(true) };
		issues.push(Issue::new("R-54", message, vec![inverter.id.clone()], vec![bond_wire.id.clone(), feed_wire.id.clone()]).with_auto_fix(fix));
	}
	issues
}

/// Whether AC line or neutral conductors join two nodes without a selector, or an inverter-charger, between them.
fn shares_ac_conductors(context: &Context, from: &str, to: &str) -> bool {
	let mut visited: HashSet<&str> = HashSet::from([from]);
	let mut queue = VecDeque::from([from]);
	while let Some(at) = queue.pop_front() {
		for wire in context.wires {
			let Some(far) = other_end(wire, at) else { continue };
			if context.node(at).is_none() {
				continue;
			}
			let (source, target) = wire_ends(context.nodes, wire);
			let near = if wire.source_node_id == at { source } else { target };
			let carries_ac = near.is_some_and(|end| end.is_ac_line() || end.is("N"));
			if !carries_ac || visited.contains(far.node_id) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			if far.node_id == to {
				return true;
			}
			let facts = context.facts(next);
			if !facts.is_ac_source_selection && !facts.is_inverter_charger {
				visited.insert(far.node_id);
				queue.push_back(far.node_id);
			}
		}
	}
	false
}

/// R-74: an inverter or shore inlet, in pairs. An inverter-charger has its own transfer switch.
pub fn ac_sources_without_selector(context: &Context) -> Vec<Issue> {
	let sources = context.nodes_where(|facts| !facts.is_inverter_charger && (facts.is_shore_power_inlet || facts.is_inverter));
	let mut found: HashSet<String> = HashSet::new();
	let mut issues = Vec::new();
	for (position, first) in sources.iter().enumerate() {
		for second in &sources[position + 1..] {
			let pair = pair_key(&first.id, &second.id, "|");
			if found.contains(&pair) || !shares_ac_conductors(context, &first.id, &second.id) {
				continue;
			}
			found.insert(pair);
			let name = |node: &DiagramNode| label_or(node, node.data.component_id.as_deref().filter(|id| !id.is_empty()).unwrap_or("AC source")).to_string();
			let message = format!("{} and {} share AC conductors with no selector or transfer switch between them. Either supply could backfeed the other.", name(first), name(second));
			issues.push(Issue::new("R-74", message, vec![first.id.clone(), second.id.clone()], Vec::new()));
		}
	}
	issues
}

/// R-76: the largest source a selector switches on its line studs, by what it draws or else its fuse rating.
pub fn ac_selector_undersized(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for selector in context.nodes_where(|facts| facts.is_ac_source_selector) {
		let Some(rating) = switch_rating(selector).filter(|rating| *rating != 0.0) else { continue };
		let mut largest = 0.0;
		let mut source_name = String::new();
		for wire in context.wires {
			let Some(far) = other_end(wire, &selector.id) else { continue };
			let (source, target) = wire_ends(context.nodes, wire);
			let near = if wire.source_node_id == selector.id { source } else { target };
			if !near.is_some_and(|end| end.is_ac_line()) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			let facts = context.facts(next);
			if !(facts.is_shore_power_inlet || facts.is_inverter || facts.is_inverter_charger || facts.is_ac_protection_device) {
				continue;
			}
			let amps = device_current(next, ac_voltage(context.view())).or(facts.fuse_rating);
			if let Some(amps) = amps.filter(|amps| *amps != 0.0 && !amps.is_nan() && *amps > largest) {
				largest = amps;
				source_name = label_or(next, next.data.component_id.as_deref().filter(|id| !id.is_empty()).unwrap_or("source")).to_string();
			}
		}
		if !(largest > rating) {
			continue;
		}
		let amps_text = number_to_string(largest);
		let message = format!("{} is rated {}A but selects a {amps_text}A {source_name}. Fit a switch rated at least {amps_text}A.", label_or(selector, "AC Source Selector"), number_to_string(rating));
		let fix = AutoFix::SetNodeProperty { node_id: selector.id.clone(), property_id: property_id("MAX_RATING").to_string(), value: format!("{amps_text} A") };
		issues.push(Issue::new("R-76", message, vec![selector.id.clone()], Vec::new()).with_auto_fix(fix));
	}
	issues
}

/// House batteries in banks: a battery joins each bank it's wired into, merging them. Members by their place in the diagram.
fn battery_banks<'a>(context: &Context<'a>) -> Vec<Vec<&'a DiagramNode>> {
	let mut banks: Vec<Vec<&DiagramNode>> = Vec::new();
	for battery in context.nodes_where(|facts| facts.is_leisure_battery) {
		let (joined, mut apart): (Vec<_>, Vec<_>) = banks.into_iter().partition(|bank: &Vec<&DiagramNode>| bank.iter().any(|member| in_same_bank(context, member, battery, switch_path_exists)));
		let mut merged: Vec<&DiagramNode> = joined.into_iter().flatten().collect();
		merged.push(battery);
		apart.push(merged);
		banks = apart;
	}
	for bank in &mut banks {
		bank.sort_by_key(|member| context.position(&member.id));
	}
	banks.sort_by_key(|bank| bank.first().and_then(|member| context.position(&member.id)));
	banks
}

/// Whether an external BMS can be found from a bank, through what carries its current on. A fuse box ends the search.
fn bms_on_bank(context: &Context, bank: &[&DiagramNode]) -> bool {
	let mut visited: HashSet<&str> = bank.iter().map(|member| member.id.as_str()).collect();
	let mut queue: VecDeque<&str> = bank.iter().map(|member| member.id.as_str()).collect();
	while let Some(id) = queue.pop_front() {
		for wire in context.wires {
			let Some(far) = other_end(wire, id) else { continue };
			if !visited.insert(far.node_id) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			let facts = context.facts(next);
			if facts.is_external_bms {
				return true;
			}
			let carries_on = facts.is_leisure_battery || facts.is_busbar || facts.is_lynx_distributor || facts.is_fused_busbar || facts.is_shunt || facts.is_isolation_switch || (facts.is_dc_fuse_or_breaker && !facts.is_fuse_box);
			if carries_on {
				queue.push_back(next.id.as_str());
			}
		}
	}
	false
}

/// R-75: for each pair of battery studs that a combining switch can join, each pair of batteries on them. Voltages count as
/// different past half a volt, and chemistries however they're written.
pub fn selector_combines_mismatched(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for selector in context.nodes {
		if !topology_of(selector).is_some_and(|topology| topology.combines) {
			continue;
		}
		let mut studs: Vec<(&str, Vec<&DiagramNode>)> = Vec::new();
		for wire in context.wires {
			let Some(far) = other_end(wire, &selector.id) else { continue };
			if !port_is(selector, far.own_port_id, "DC+") {
				continue;
			}
			let Some(battery) = context.node(far.node_id).filter(|node| context.facts(node).is_battery) else { continue };
			match studs.iter_mut().find(|(port, _)| *port == far.own_port_id) {
				Some((_, batteries)) => batteries.push(battery),
				None => studs.push((far.own_port_id, vec![battery])),
			}
		}
		for (position, (first_port, first_batteries)) in studs.iter().enumerate() {
			for (second_port, second_batteries) in &studs[position + 1..] {
				if !switch_path_exists(selector, first_port, second_port) {
					continue;
				}
				for first in first_batteries {
					for second in second_batteries {
						let (first_facts, second_facts) = (context.facts(first), context.facts(second));
						let mut reasons = Vec::new();
						if let (Some(one), Some(other)) = (first_facts.battery_voltage.filter(|volts| *volts != 0.0 && !volts.is_nan()), second_facts.battery_voltage.filter(|volts| *volts != 0.0 && !volts.is_nan()))
							&& (one - other).abs() > 0.5
						{
							reasons.push(format!("{}V vs {}V nominal", number_to_string(one), number_to_string(other)));
						}
						let (one, other) = (first_facts.battery_chemistry.as_deref().unwrap_or(""), second_facts.battery_chemistry.as_deref().unwrap_or(""));
						let (one_normal, other_normal) = (normalized_chemistry(one), normalized_chemistry(other));
						if !one_normal.is_empty() && !other_normal.is_empty() && one_normal != other_normal {
							reasons.push(format!("{one} vs {other}"));
						}
						if reasons.is_empty() {
							continue;
						}
						let message = format!("{} can parallel {} and {} in its combine position, but they are mismatched ({}).", label_or(selector, "Selector switch"), label_or(first, "Bank 1"), label_or(second, "Bank 2"), reasons.join("; "));
						issues.push(Issue::new("R-75", message, vec![selector.id.clone(), first.id.clone(), second.id.clone()], Vec::new()));
					}
				}
			}
		}
	}
	issues
}

/// Whether a wire joins opposite poles of the same family: a series link.
fn is_series_link(source: &EndType, target: &EndType) -> bool {
	let conductor = |end: &EndType| end.port_type.and_then(port_types::find).and_then(|row| row.conductor).and_then(conductor_types::find);
	let is_pv = |end: &EndType| end.is_either("PV+", "PV-");
	let (Some(one), Some(other)) = (conductor(source), conductor(target)) else { return false };
	is_pv(source) == is_pv(target) && one.family == other.family && one.polarity != Polarity::None && other.polarity != Polarity::None && one.polarity != other.polarity
}

/// The representative of a node's set, for joining nodes into strings.
fn string_root(parents: &mut HashMap<String, String>, id: &str) -> String {
	let mut root = id.to_string();
	while let Some(parent) = parents.get(&root) {
		if *parent == root {
			break;
		}
		root = parent.clone();
	}
	parents.insert(id.to_string(), root.clone());
	root
}

/// R-77: series links between two nodes, kept apart for PV and battery strings, and any link that closes a ring.
pub fn series_string_closed_loop(context: &Context) -> Vec<Issue> {
	let mut pv_parents: HashMap<String, String> = HashMap::new();
	let mut dc_parents: HashMap<String, String> = HashMap::new();
	let (mut pv_closing, mut dc_closing): (Vec<&Wire>, Vec<&Wire>) = (Vec::new(), Vec::new());
	let mut pv_first = None;
	for wire in context.wires {
		let (Some(source), Some(target)) = raw_wire_ends(context.nodes, wire) else { continue };
		if !is_series_link(&source, &target) || wire.source_node_id == wire.target_node_id {
			continue;
		}
		let is_pv = source.is_either("PV+", "PV-");
		let parents = if is_pv { &mut pv_parents } else { &mut dc_parents };
		let (one, other) = (string_root(parents, &wire.source_node_id), string_root(parents, &wire.target_node_id));
		if one == other {
			if pv_first.is_none() {
				pv_first = Some(is_pv);
			}
			if is_pv { pv_closing.push(wire) } else { dc_closing.push(wire) }
		} else {
			parents.insert(one, other);
		}
	}
	let in_order = if pv_first == Some(true) { [(pv_closing, "solar string"), (dc_closing, "battery string")] } else { [(dc_closing, "battery string"), (pv_closing, "solar string")] };
	let mut issues = Vec::new();
	for (closing, what) in in_order {
		for wire in closing {
			let (Some(source), Some(target)) = (context.node(&wire.source_node_id), context.node(&wire.target_node_id)) else { continue };
			let message = format!("The {what} through {} and {} is wired in a closed loop, shorting it across its own terminals. Remove this link so the string ends at two free poles.", display_name(source), display_name(target));
			issues.push(Issue::new("R-77", message, vec![source.id.clone(), target.id.clone()], vec![wire.id.clone()]));
		}
	}
	issues
}

/// R-78: once per bank, about the batteries in it that need a BMS. The advice goes by whether there's any BMS at all.
pub fn battery_without_bms(context: &Context) -> Vec<Issue> {
	let needing: Vec<&DiagramNode> = context.nodes_where(|facts| facts.is_leisure_battery && facts.battery_needs_external_bms);
	if needing.is_empty() {
		return Vec::new();
	}
	let any_bms = !context.nodes_where(|facts| facts.is_external_bms).is_empty();
	let advice = if any_bms { "A BMS is on the canvas but is not wired to this bank — connect it." } else { "Add an external BMS and wire it to the bank." };
	let banks = battery_banks(context);
	let mut handled: HashSet<&str> = HashSet::new();
	let mut issues = Vec::new();
	for battery in needing {
		if handled.contains(battery.id.as_str()) {
			continue;
		}
		let bank: Vec<&DiagramNode> = banks.iter().find(|bank| bank.iter().any(|member| member.id == battery.id)).cloned().unwrap_or_else(|| vec![battery]);
		let in_need: Vec<&DiagramNode> = bank.iter().filter(|member| context.facts(member).battery_needs_external_bms).copied().collect();
		handled.extend(in_need.iter().map(|member| member.id.as_str()));
		if bms_on_bank(context, &bank) {
			continue;
		}
		let subject = if in_need.len() <= 1 { format!("{} has", display_name(battery)) } else { format!("{} batteries in this bank have", in_need.len()) };
		issues.push(Issue::new("R-78", format!("{subject} no internal BMS and no external BMS on the bank. {advice}"), ids(&in_need), Vec::new()));
	}
	issues
}

/// R-81: a wired port of a switching part, on a conductor the part switches, that its plan has no terminal for.
pub fn selector_stud_unplaced(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for node in context.nodes {
		let Some(topology) = topology_of(node) else { continue };
		let terminals = port_terminals(node, topology);
		let unplaced = node.ports.iter().filter(|port| {
			!is_earth(port)
				&& !terminals.contains_key(&port.id)
				&& switched_conductor(port).is_some_and(|conductor| topology.terminals.iter().any(|terminal| terminal.conductor == conductor))
				&& wire_on_port(context, &node.id, &port.id).is_some()
		}).count();
		if unplaced == 0 {
			continue;
		}
		let (studs, them) = if unplaced == 1 { ("stud", "it") } else { ("studs", "them") };
		let message = format!("{} has {unplaced} wired {studs} its switching plan cannot place, so Wireframed treats {them} as joined to every other stud.", display_name(node));
		issues.push(Issue::new("R-81", message, vec![node.id.clone()], Vec::new()));
	}
	issues
}

/// R-61: only the positive feed is looked at. The tee's negative side never counts.
pub fn powered_tee_unfused(context: &Context) -> Vec<Issue> {
	let tees = context.nodes.iter().filter(|node| own_spec(node).nmea2000.is_some_and(|nmea| nmea.power_tee));
	tees.filter(|tee| first_part_past_port(context, tee, "DC+").is_none_or(|part| !is_dc_protection(context.facts(part))))
		.map(|tee| Issue::new("R-61", "Powered Tee DC+ feed is not protected by a fuse or breaker. Add a fuse rated to the tee's rated current (typically 3–5 A).".to_string(), vec![tee.id.clone()], Vec::new()))
		.collect()
}

/// R-71: wires sharing a parallel group id, in the order groups first appear. Figures compare as they read.
pub fn parallel_not_identical(context: &Context) -> Vec<Issue> {
	const LENGTH_TOLERANCE: f64 = 0.05;
	let mut groups: Vec<(&str, Vec<&Wire>)> = Vec::new();
	for wire in context.wires {
		let Some(group) = wire.extra.get("parallelGroupId").and_then(Value::as_str).filter(|group| !group.is_empty()) else { continue };
		match groups.iter_mut().find(|(id, _)| *id == group) {
			Some((_, members)) => members.push(wire),
			None => groups.push((group, vec![wire])),
		}
	}
	fn distinct(values: impl Iterator<Item = String>) -> Vec<String> {
		let mut seen: HashSet<String> = HashSet::new();
		values.filter(|value| seen.insert(value.clone())).collect()
	}
	let mut issues = Vec::new();
	for (_, members) in groups.iter().filter(|(_, members)| members.len() >= 2) {
		let mut reasons = Vec::new();
		// Text and a number that read the same are different sizes.
		let mut sizes: Vec<&Value> = Vec::new();
		for size in members.iter().filter_map(|wire| wire.wire_size.as_ref()).filter(|size| !size.is_null()) {
			if !sizes.iter().any(|known| std::mem::discriminant(*known) == std::mem::discriminant(size) && value_to_string(known) == value_to_string(size)) {
				sizes.push(size);
			}
		}
		if sizes.len() >= 2 {
			let shown: Vec<String> = sizes.iter().map(|size| value_to_string(size)).collect();
			reasons.push(format!("mixed sizes ({})", shown.join(", ")));
		}
		if distinct(members.iter().filter_map(|wire| wire.wire_size_unit.clone())).len() >= 2 {
			reasons.push("mixed size units (AWG vs mm²)".to_string());
		}
		let ratings = distinct(members.iter().filter_map(|wire| wire.temp_rating_override).map(|rating| number_to_string(f64::from(rating))));
		if ratings.len() >= 2 {
			reasons.push(format!("mixed insulation temp ratings ({}°C)", ratings.join("/")));
		}
		let lengths: Vec<f64> = members.iter().filter_map(|wire| wire.wire_length).filter(|length| *length > 0.0).collect();
		if lengths.len() >= 2 {
			let shortest = lengths.iter().fold(f64::INFINITY, |least, length| math_min(least, *length));
			let longest = lengths.iter().fold(f64::NEG_INFINITY, |most, length| math_max(most, *length));
			if longest > 0.0 && (longest - shortest) / longest > LENGTH_TOLERANCE {
				reasons.push(format!("length spread {}% (>5% tolerance)", to_fixed((longest - shortest) / longest * 100.0, 0)));
			}
		}
		if reasons.is_empty() {
			continue;
		}
		let message = format!("Parallel group ({} conductors) is inconsistent: {}.", members.len(), reasons.join("; "));
		issues.push(Issue::new("R-71", message, Vec::new(), members.iter().map(|wire| wire.id.clone()).collect()));
	}
	issues
}

/// R-72: a wire's size as a bare number, whatever its unit says. Text reads as `parseFloat` reads it.
fn stated_size(wire: &Wire) -> f64 {
	match &wire.wire_size {
		None | Some(Value::Null) => f64::NAN,
		Some(Value::Number(number)) => number.as_f64().unwrap_or(f64::NAN),
		Some(Value::String(text)) => parse_float(text),
		Some(other) => parse_float(&value_to_string(other)),
	}
}

/// R-72: where the standard has this minimum, for each conductor of a run. 1/0 AWG, within tolerance.
pub fn parallel_below_nec_minimum(context: &Context) -> Vec<Issue> {
	const NEC_MINIMUM_MM2: f64 = 53.45;
	if !matches!(context.options.standard_id().as_str(), "nec" | "abyc") {
		return Vec::new();
	}
	let mut issues = Vec::new();
	for wire in context.wires {
		let count = effective_parallel_count(context.wires, wire);
		let size = stated_size(wire);
		if count < 2 || !(size < NEC_MINIMUM_MM2 && size > 0.0) {
			continue;
		}
		let message = format!("Parallel run of {count} × {}mm² is below the NEC minimum of 1/0 AWG (53.5 mm²) for parallel conductors.", number_to_string(size));
		issues.push(Issue::new("R-72", message, Vec::new(), vec![wire.id.clone()]));
	}
	issues
}

/// R-70: only the ABYC standard forbids this.
pub fn parallel_common_fuse(context: &Context) -> Vec<Issue> {
	if context.options.standard_id() != "abyc" {
		return Vec::new();
	}
	context
		.wires
		.iter()
		.filter_map(|wire| {
			let count = is_common_fuse_run(context.wires, wire)?;
			let message = format!("Parallel run of {} conductors uses a single common fuse. ABYC E-11 requires per-conductor OCPDs at the source.", number_to_string(f64::from(count)));
			Some(Issue::new("R-70", message, Vec::new(), vec![wire.id.clone()]))
		})
		.collect()
}

/// A positive figure for a property, from its row, or if that has none, from the node's own fields.
fn stated_amps(node: &DiagramNode, property: &str) -> Option<f64> {
	let positive = |number: Option<f64>| number.filter(|number| *number > 0.0);
	let row = node.data.properties.iter().find(|row| base_id(&row.id) == property);
	positive(row.and_then(property_number)).or_else(|| positive(data_number(&node.data, property)))
}

/// Whether what's past this wire leads to a battery, or to the side of a charger or inverter that supplies this conductor.
/// Selectors, and those devices seen from anywhere else, end the search.
fn is_feed_wire(context: &Context, node: &DiagramNode, wire: &Wire, carries: Carries) -> bool {
	let Some(start) = other_end(wire, &node.id) else { return false };
	let mut visited: HashSet<&str> = HashSet::from([node.id.as_str(), start.node_id]);
	let mut queue = VecDeque::from([(start.node_id, start.port_id)]);
	while let Some((id, port_id)) = queue.pop_front() {
		let Some(here) = context.node(id) else { continue };
		let facts = context.facts(here);
		if facts.is_battery {
			return true;
		}
		if facts.is_selector_switch {
			continue;
		}
		if facts.is_dcdc_charger || facts.is_acdc_charger || facts.is_charge_controller || facts.is_inverter || facts.is_inverter_charger {
			let is_supply = match here.port(port_id).and_then(|port| port.role) {
				Some(PortRole::Out) => true,
				Some(PortRole::Bat) => !facts.is_inverter && !facts.is_inverter_charger,
				_ => false,
			};
			if is_supply {
				return true;
			}
			continue;
		}
		for onward in context.wires {
			if let Some(far) = other_end(onward, id)
				&& wire_carries(context, onward, carries)
				&& visited.insert(far.node_id)
			{
				queue.push_back((far.node_id, far.port_id));
			}
		}
	}
	false
}

/// What a board's circuits come to on this conductor: the devices past it, with the wires that feed it taken out of the diagram.
fn circuits_on_board(context: &Context, board: &DiagramNode, port_type: &str, voltage: f64) -> DeviceTally {
	let carries: Carries = if port_type == "DC-" { dc_negative } else { dc_positive };
	let feeds: Vec<&Wire> = context
		.wires
		.iter()
		.filter(|wire| {
			let (source, target) = wire_ends(context.nodes, wire);
			let near = if wire.source_node_id == board.id { source } else { target };
			other_end(wire, &board.id).is_some() && near.is_some_and(|end| end.is(port_type)) && is_feed_wire(context, board, wire, carries)
		})
		.collect();
	let wires: Vec<Wire> = context.wires.iter().filter(|wire| !feeds.iter().any(|feed| feed.id == wire.id)).cloned().collect();
	let view = DiagramView { nodes: context.nodes, wires: &wires };
	device_tally_at(&board.id, view, voltage, &TallyOptions { buffers: None, arrival_wire: None, port_type: Some(port_type) })
}

pub fn fuse_box_overloaded(context: &Context) -> Vec<Issue> {
	let voltage = context.system_voltage();
	let mut issues = Vec::new();
	for fuse_box in context.nodes_where(|facts| facts.is_fuse_box) {
		let Some(rating) = stated_amps(fuse_box, property_id("MAX_RATING")) else { continue };
		let tally = circuits_on_board(context, fuse_box, "DC+", voltage);
		let total = math_round((tally.loads + fuse_box_own_draw(fuse_box).unwrap_or(0.0)) * 100.0) / 100.0;
		if total <= rating {
			continue;
		}
		let message = format!(
			"{} is rated {}A but the circuits on it draw {}A. Its bus and feed stud carry that whether or not each circuit is fused correctly.",
			display_name(fuse_box),
			number_to_string(rating),
			number_to_string(total)
		);
		let related = std::iter::once(fuse_box.id.clone()).chain(tally.load_ids).collect();
		issues.push(Issue::new("R-79", message, related, Vec::new()));
	}
	issues
}

/// What a comb carries on its busiest line: for each circuit wire on a line, the loads past the comb. Every wire on the comb
/// other than a direct link is shut off for that walk, so only what hangs from direct links is ever counted.
fn comb_line_demand(context: &Context, comb: &DiagramNode) -> Option<f64> {
	let cache = view_cache::of(context.view());
	let netlist = cache.netlist();
	let on_comb: Vec<&Wire> = power_wires_at(netlist, &comb.id)
		.into_iter()
		.filter(|wire| wire.connection_type.as_deref() != Some("direct") && is_ac_wire(context.nodes, wire))
		.collect();
	let blocked: BTreeSet<String> = on_comb.iter().map(|wire| wire.id.clone()).collect();
	let volts = ac_voltage(context.view());
	let mut busiest: Option<f64> = None;
	for wire in on_comb {
		let Some(far) = other_end(wire, &comb.id) else { continue };
		if !comb.port(far.own_port_id).is_some_and(|port| ["L", "L1", "L2", "L3"].iter().any(|line| has_port_type(port, line))) {
			continue;
		}
		let walk = AcWalk { view: context.view(), cache: &cache, wire, volts, through_protection: true };
		let loads: f64 = parts_past_end(&walk, comb, Some(far.node_id), &blocked).iter().filter(|part| part.kind == AcPartKind::Load).map(|part| part.amps).sum();
		if loads > 0.0 {
			busiest = Some(busiest.map_or(loads, |most: f64| most.max(loads)));
		}
	}
	busiest
}

pub fn comb_busbar_overloaded(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for comb in context.nodes.iter().filter(|node| node_capabilities(node).is_comb_busbar) {
		let Some(rating) = stated_amps(comb, property_id("MAX_RATING")) else { continue };
		let Some(demand) = comb_line_demand(context, comb) else { continue };
		let demand = math_round(demand * 100.0) / 100.0;
		if demand <= rating {
			continue;
		}
		let mut related = vec![comb.id.clone()];
		for wire in context.wires.iter().filter(|wire| wire.connection_type.as_deref() == Some("direct")) {
			if let Some(far) = other_end(wire, &comb.id)
				&& !related.iter().any(|id| id == far.node_id)
			{
				related.push(far.node_id.to_string());
			}
		}
		let message = format!(
			"{} is rated {}A but the circuits on it draw {}A on one line. It carries all of them at once from where it is fed.",
			display_name(comb),
			number_to_string(rating),
			number_to_string(demand)
		);
		issues.push(Issue::new("R-82", message, related, Vec::new()));
	}
	issues
}

/// A distributor's current rating. Only busbars and Lynx distributors have one, in a row that reads like a rating or in their own fields.
fn distributor_rating(node: &DiagramNode) -> Option<f64> {
	let capabilities = key_capabilities(node);
	if !capabilities.is_busbar && !capabilities.is_lynx_distributor {
		return None;
	}
	let properties = &node.data.properties;
	let row = locate_property(properties, "distributor-rated-current").flatten().and_then(|at| property_number(&properties[at])).filter(|amps| *amps > 0.0);
	row.or_else(|| [property_id("MAX_RATING"), property_id("RATED_CURRENT"), "ratedCurrent"].iter().find_map(|key| data_number(&node.data, key).filter(|amps| *amps > 0.0)))
}

/// An inline fuse or breaker, not one that's part of a board.
fn is_lone_dc_protection(facts: &NodeFacts) -> bool {
	facts.is_dc_fuse_or_breaker && !facts.is_busbar && !facts.is_fuse_box
}

/// Whether an alternator reaches its batteries through a DC-DC charger. Inline protection and isolators are looked past, and anything else
/// on the way, even after a charger, means it doesn't.
fn alternator_behind_charger(context: &Context, alternator: &DiagramNode) -> bool {
	let mut behind = false;
	let mut visited: HashSet<&str> = HashSet::from([alternator.id.as_str()]);
	let mut queue = VecDeque::from([alternator]);
	while let Some(here) = queue.pop_front() {
		for wire in context.wires {
			let Some(far) = other_end(wire, &here.id) else { continue };
			if !port_is(here, far.own_port_id, "DC+") || !visited.insert(far.node_id) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			let facts = context.facts(next);
			if facts.is_dcdc_charger && !facts.is_vsr {
				behind = true;
			} else if is_lone_dc_protection(facts) || facts.is_isolation_switch {
				queue.push_back(next);
			} else {
				return false;
			}
		}
	}
	behind
}

/// The charging sources reached from a distributor along its own conductor, past fuses, isolators and shunts.
fn sources_on_distributor<'a>(context: &Context<'a>, distributor: &DiagramNode, port_type: &str, voltage: f64) -> Vec<(&'a DiagramNode, f64)> {
	let mut sources = Vec::new();
	let mut visited: HashSet<&str> = HashSet::from([distributor.id.as_str()]);
	let mut queue = VecDeque::from([distributor.id.as_str()]);
	while let Some(id) = queue.pop_front() {
		let Some(here) = context.node(id) else { continue };
		for wire in context.wires {
			let Some(far) = other_end(wire, id) else { continue };
			if !port_is(here, far.own_port_id, port_type) || visited.contains(far.node_id) {
				continue;
			}
			let Some(next) = context.node(far.node_id) else { continue };
			visited.insert(far.node_id);
			let facts = context.facts(next);
			if is_lone_dc_protection(facts) || facts.is_isolation_switch || facts.is_shunt {
				queue.push_back(far.node_id);
				continue;
			}
			if facts.is_alternator && alternator_behind_charger(context, next) {
				continue;
			}
			if facts.is_alternator || facts.is_charge_controller || facts.is_dcdc_charger || facts.is_acdc_charger {
				if let Some(amps) = device_current(next, voltage).filter(|amps| *amps != 0.0) {
					sources.push((next, amps));
				}
			}
		}
	}
	sources
}

pub fn distributor_rating_exceeded(context: &Context) -> Vec<Issue> {
	let voltage = context.system_voltage();
	let mut issues = Vec::new();
	for distributor in context.nodes_where(|facts| facts.is_distribution_point) {
		let Some(rating) = distributor_rating(distributor).filter(|rating| *rating != 0.0) else { continue };
		let is_negative = context.facts(distributor).is_negative_busbar;
		let port_type = if is_negative { "DC-" } else { "DC+" };
		let found = sources_on_distributor(context, distributor, port_type, voltage);
		let sources = math_round(found.iter().map(|(_, amps)| amps).sum::<f64>());
		let tally = circuits_on_board(context, distributor, port_type, voltage);
		let loads = math_round(tally.loads);
		if sources.max(loads) <= rating {
			continue;
		}
		let name = if is_negative { "Negative busbar" } else { "Distributor" };
		let rating_text = number_to_string(rating);
		let mut related = vec![distributor.id.clone()];
		let message = if !(sources > rating) {
			related.extend(tally.load_ids);
			format!("{name} rated for {rating_text}A but connected load devices total {}A.", number_to_string(loads))
		} else {
			related.extend(found.iter().map(|(node, _)| node.id.clone()));
			if !(loads > rating) {
				format!("{name} rated for {rating_text}A but connected source devices total {}A.", number_to_string(sources))
			} else {
				related.extend(tally.load_ids);
				format!("{name} rated for {rating_text}A but connected sources total {}A and loads total {}A.", number_to_string(sources), number_to_string(loads))
			}
		};
		issues.push(Issue::new("R-31", message, related, Vec::new()));
	}
	issues
}

/// The current a device on a fuse needs. `true` with it if that's its start-up figure rather than what it runs at.
fn device_draw(context: &Context, device: &DiagramNode, voltage: f64) -> Option<(f64, bool)> {
	let facts = context.facts(device);
	if facts.is_inverter {
		let volts = facts.device_voltage.filter(|volts| *volts != 0.0 && !volts.is_nan()).unwrap_or(voltage);
		let draw = match facts.inverter_wattage.filter(|watts| *watts != 0.0 && !watts.is_nan()) {
			Some(watts) => Some((watts / volts * 1.1).ceil()),
			None => device_current(device, volts),
		};
		return draw.map(|amps| (amps, false));
	}
	match (device_current(device, voltage), starting_current(device)) {
		(Some(running), Some(starting)) if starting > running => Some((starting, true)),
		(Some(running), _) => Some((running, false)),
		(None, Some(starting)) => Some((starting, true)),
		(None, None) => None,
	}
}

/// Whether any DC+ port of the device has a wire to something in the diagram, going by the first wire on each.
fn has_dc_positive_neighbour(context: &Context, device: &DiagramNode) -> bool {
	let Some(device) = context.node(&device.id) else { return false };
	device.ports.iter().filter(|port| has_port_type(port, "DC+")).any(|port| {
		wire_on_port(context, &device.id, &port.id).and_then(|wire| other_end(wire, &device.id)).is_some_and(|far| context.node(far.node_id).is_some())
	})
}

/// Whether this wire has the given conductor at this node, as the ends are named.
fn near_end_is(context: &Context, wire: &Wire, node: &DiagramNode, port_type: &str) -> bool {
	if context.node(&node.id).is_none() {
		return false;
	}
	let (source, target) = wire_ends(context.nodes, wire);
	let near = if wire.source_node_id == node.id { source } else { target };
	near.is_some_and(|end| end.is(port_type))
}

/// The fuses and breakers wired directly to a device's DC side, each once. A charge controller's has to have a DC+ wire of its own.
fn fuses_on_device<'a>(context: &Context<'a>, device: &DiagramNode) -> Vec<&'a DiagramNode> {
	let needs_positive = is_charge_controller_like(device, &key_capabilities(device));
	let mut fuses: Vec<&DiagramNode> = Vec::new();
	for wire in context.wires {
		let Some(far) = other_end(wire, &device.id) else { continue };
		if !near_end_is(context, wire, device, "DC+") && !near_end_is(context, wire, device, "DC-") {
			continue;
		}
		let Some(fuse) = context.node(far.node_id) else { continue };
		if !context.facts(fuse).is_dc_fuse_or_breaker {
			continue;
		}
		let has_positive = || context.wires.iter().any(|wire| other_end(wire, &fuse.id).is_some() && near_end_is(context, wire, fuse, "DC+"));
		if (!needs_positive || has_positive()) && !fuses.iter().any(|known| known.id == fuse.id) {
			fuses.push(fuse);
		}
	}
	fuses
}

/// What a fuse box's own circuits come to, seen along the wire from this fuse. Nothing if they share no DC+ wire.
fn box_load_past_fuse(context: &Context, fuse_box: &DiagramNode, fuse: &DiagramNode, voltage: f64) -> f64 {
	let joins = |wire: &&Wire| {
		let between = (wire.source_node_id == fuse_box.id && wire.target_node_id == fuse.id) || (wire.target_node_id == fuse_box.id && wire.source_node_id == fuse.id);
		between && near_end_is(context, wire, fuse_box, "DC+")
	};
	let Some(wire) = context.wires.iter().find(joins) else { return 0.0 };
	let tally = device_tally_at(&fuse_box.id, context.view(), voltage, &TallyOptions { buffers: None, arrival_wire: Some(&wire.id), port_type: None });
	math_round(tally.loads * 100.0) / 100.0
}

pub fn fuse_undersized_for_device(context: &Context) -> Vec<Issue> {
	let voltage = context.system_voltage();
	let mut issues = Vec::new();
	for device in context.nodes {
		let facts = context.facts(device);
		let always_checked = facts.is_inverter || facts.is_dcdc_charger || facts.is_acdc_charger || facts.is_charge_controller || facts.is_vsr || facts.is_fuse_box;
		if !always_checked && !starting_current(device).is_some_and(|starting| starting > device_current(device, voltage).unwrap_or(0.0)) {
			continue;
		}
		let Some((draw, is_starting)) = device_draw(context, device, voltage).filter(|(draw, _)| *draw != 0.0 && !draw.is_nan()) else { continue };
		if !has_dc_positive_neighbour(context, device) {
			continue;
		}
		for fuse in fuses_on_device(context, device) {
			let Some(rating) = context.facts(fuse).fuse_rating.filter(|rating| *rating != 0.0 && !rating.is_nan()) else { continue };
			let mut needed = draw;
			if facts.is_fuse_box {
				let past = box_load_past_fuse(context, device, fuse, voltage);
				if past > 0.0 {
					needed = past;
				}
			}
			if facts.is_dcdc_charger
				&& let Some(converter) = converter_draw_amps(device, fuse, context.view(), voltage)
			{
				needed = math_round(converter * 10.0) / 10.0;
			}
			if !(needed > rating) {
				continue;
			}
			let (fuse_name, device_name) = (display_name_or_undefined(fuse), display_name_or_undefined(device));
			let (rating, needed) = (number_to_string(rating), number_to_string(needed));
			let message = if is_starting {
				format!("{fuse_name} rated at {rating}A is undersized for {device_name} which draws {needed}A while it starts. The fuse may trip on every start.")
			} else {
				format!("{fuse_name} rated at {rating}A is undersized for {device_name} which draws {needed}A. The fuse may nuisance-trip under normal load.")
			};
			issues.push(Issue::new("R-32", message, vec![fuse.id.clone(), device.id.clone()], Vec::new()));
		}
	}
	issues
}

/// Batteries joined by `linked`, each in one group, in the order they're reached.
fn battery_groups<'a>(context: &Context<'a>, linked: fn(&Context, &DiagramNode, &DiagramNode) -> bool) -> Vec<Vec<&'a DiagramNode>> {
	let batteries = context.nodes_where(|facts| facts.is_leisure_battery);
	let mut seen: HashSet<&str> = HashSet::new();
	let mut groups = Vec::new();
	for battery in &batteries {
		if seen.contains(battery.id.as_str()) {
			continue;
		}
		let mut group = vec![*battery];
		let mut in_group: HashSet<&str> = HashSet::from([battery.id.as_str()]);
		let mut queue = VecDeque::from([*battery]);
		while let Some(member) = queue.pop_front() {
			for other in &batteries {
				if !in_group.contains(other.id.as_str()) && linked(context, member, other) {
					in_group.insert(&other.id);
					group.push(*other);
					queue.push_back(*other);
				}
			}
		}
		seen.extend(in_group);
		groups.push(group);
	}
	groups
}

fn wires_between<'a, 'c>(context: &'c Context<'a>, one: &'c DiagramNode, other: &'c DiagramNode) -> impl Iterator<Item = &'a Wire> + 'c {
	context.wires.iter().filter(move |wire| (wire.source_node_id == one.id && wire.target_node_id == other.id) || (wire.source_node_id == other.id && wire.target_node_id == one.id))
}

/// Whether a wire joins these two batteries pole to pole, in series or in parallel, by what the ends are.
fn wired_in_bank(context: &Context, one: &DiagramNode, other: &DiagramNode) -> bool {
	wires_between(context, one, other).any(|wire| {
		let (Some(source), Some(target)) = raw_wire_ends(context.nodes, wire) else { return false };
		(source.is("DC+") || source.is("DC-")) && (target.is("DC+") || target.is("DC-"))
	})
}

/// The first fuse or breaker a group's DC+ wires lead straight to, leaving the group.
fn first_fuse_leaving<'a>(context: &Context<'a>, group: &[&'a DiagramNode]) -> Option<&'a DiagramNode> {
	let in_group = |id: &str| group.iter().any(|member| member.id == id);
	for member in group {
		for wire in context.wires {
			let (Some(source), Some(target)) = (context.node(&wire.source_node_id), context.node(&wire.target_node_id)) else { continue };
			let far = if wire.source_node_id == member.id && port_is(source, &wire.source_port_id, "DC+") {
				target
			} else if wire.target_node_id == member.id && port_is(target, &wire.target_port_id, "DC+") {
				source
			} else {
				continue;
			};
			if !in_group(&far.id) && context.facts(far).is_dc_fuse_or_breaker {
				return Some(far);
			}
		}
	}
	None
}

/// R-38: only the first fuse a bank leads to is looked at, and it speaks for the bank.
pub fn main_fuse_undersized(context: &Context) -> Vec<Issue> {
	let buffers = SizingBuffers::from_args(context.options.buffers.as_ref());
	let (continuous_text, non_continuous_text) = (to_fixed(buffers.continuous, 2), to_fixed(buffers.non_continuous, 2));
	let voltage = context.system_voltage();
	let view = context.view();
	let rounded = |amps: f64| number_to_string(math_round(amps));
	let mut issues = Vec::new();
	for group in battery_groups(context, wired_in_series) {
		let Some(fuse) = first_fuse_leaving(context, &group) else { continue };
		let Some(rating) = context.facts(fuse).fuse_rating.filter(|rating| *rating != 0.0 && !rating.is_nan()) else { continue };
		let tally = device_tally_at(&fuse.id, view, voltage, &TallyOptions::default());
		let legs = parallel_battery_legs(fuse, view, view_cache::of(view).netlist()).unwrap_or(1);
		let (for_sources, for_loads) = (tally.sources * buffers.continuous, tally.loads * buffers.non_continuous);
		let (mut needed, mut note) = (for_sources.max(for_loads), String::new());
		if legs > 1 {
			note = format!(" ÷ {legs} parallel battery legs");
			needed /= f64::from(legs);
		}
		if rating >= needed {
			continue;
		}
		let (per_leg_sources, per_leg_loads) = (for_sources / f64::from(legs), for_loads / f64::from(legs));
		let name = label_or(fuse, "Main battery fuse");
		let rating_text = number_to_string(rating);
		let (sources, loads) = (rounded(tally.sources), rounded(tally.loads));
		let mut related = vec![fuse.id.clone()];
		related.extend(group.iter().map(|member| member.id.clone()));
		let sources_math = format!("{}A{note} = {}A", rounded(for_sources), rounded(per_leg_sources));
		let loads_math = format!("{}A{note} = {}A", rounded(for_loads), rounded(per_leg_loads));
		let message = if !(per_leg_sources > rating) {
			related.extend(tally.load_ids);
			format!("{name} rated at {rating_text}A is undersized for loads totaling {loads}A. Math: {loads}A × {non_continuous_text} = {loads_math}. Upgrade to at least {}A.", number_to_string(per_leg_loads.ceil()))
		} else if !(rating < per_leg_loads) {
			related.extend(tally.source_ids);
			format!("{name} rated at {rating_text}A is undersized for charging sources totaling {sources}A. Math: {sources}A × {continuous_text} = {sources_math}. Upgrade to at least {}A.", number_to_string(per_leg_sources.ceil()))
		} else {
			related.extend(tally.source_ids);
			related.extend(tally.load_ids);
			format!("{name} rated at {rating_text}A is undersized. Math: {sources}A charging × {continuous_text} = {sources_math}; {loads}A loads × {non_continuous_text} = {loads_math}. Upgrade to at least {}A.", number_to_string(needed.ceil()))
		};
		let fix = AutoFix::SetFuseRating { node_id: fuse.id.clone(), rating: next_fuse_size(needed) };
		issues.push(Issue::new("R-38", message, related, Vec::new()).with_auto_fix(fix));
	}
	issues
}

/// A lone battery: its DC+ wires have to lead to protection, through isolators and shunts if need be.
fn lone_battery_issue(context: &Context, battery: &DiagramNode, buffers: &SizingBuffers) -> Option<Issue> {
	if node_capabilities(battery).has_integrated_main_fuse {
		return None;
	}
	let onward: Vec<&str> = context.wires.iter().filter(|wire| near_end_is(context, wire, battery, "DC+")).filter_map(|wire| other_end(wire, &battery.id)).map(|far| far.node_id).collect();
	if onward.is_empty() || onward.iter().any(|far| fuse_beyond(context, far, &[battery.id.as_str()])) {
		return None;
	}
	let names: Vec<&str> = onward.iter().filter_map(|far| context.node(far)).map(display_name).collect();
	let name = display_name(battery);
	let message = format!("{name} has no fuse or breaker on its DC+ terminal before connecting to {}.", names.join(", "));
	let explanation = format!(
		"Add a fuse or circuit breaker directly on {name}'s DC+ terminal, before it connects to anything else. Size it to handle your total system current (typically {}× your largest charging source or {}× your total load current, whichever is greater).",
		to_fixed(buffers.continuous, 2),
		to_fixed(buffers.non_continuous, 2)
	);
	let related = std::iter::once(battery.id.clone()).chain(onward.iter().map(|far| far.to_string())).collect();
	Some(Issue::new("R-01", message, related, Vec::new()).with_explanation(explanation))
}

/// The arithmetic for the fuse a bank wants, from the busiest member's sources and loads. The leading space is part of it.
fn bank_fuse_advice(context: &Context, group: &[&DiagramNode], buffers: &SizingBuffers) -> String {
	let voltage = context.system_voltage();
	let (mut sources, mut loads) = (0.0_f64, 0.0_f64);
	for member in group {
		let tally = device_tally_at(&member.id, context.view(), voltage, &TallyOptions::default());
		sources = sources.max(tally.sources);
		loads = loads.max(tally.loads);
	}
	if !(sources.max(loads) > 0.0) {
		return String::new();
	}
	let (continuous, non_continuous) = (buffers.continuous, buffers.non_continuous);
	let rounded = |amps: f64| number_to_string(math_round(amps));
	let headroom = |buffer: f64| format!("{}%", rounded((buffer - 1.0) * 100.0));
	format!(
		" Size it for at least {}A. Math: {}A charging × {} = {}A; {}A loads × {} = {}A ({} headroom for continuous charging sources, {} for loads).",
		number_to_string(next_fuse_size((sources * continuous).max(loads * non_continuous))),
		rounded(sources),
		to_fixed(continuous, 2),
		rounded(continuous * sources),
		rounded(loads),
		to_fixed(non_continuous, 2),
		rounded(non_continuous * loads),
		headroom(continuous),
		headroom(non_continuous)
	)
}

/// A bank: a DC+ wire leaving it has to lead to protection. Unless every member has a main fuse of its own.
fn battery_bank_issue(context: &Context, group: &[&DiagramNode], buffers: &SizingBuffers) -> Option<Issue> {
	if group.iter().all(|member| node_capabilities(member).has_integrated_main_fuse) {
		return None;
	}
	let ids: Vec<&str> = group.iter().map(|member| member.id.as_str()).collect();
	for member in group {
		for wire in context.wires {
			let (source, target) = raw_wire_ends(context.nodes, wire);
			let is_positive = |end: Option<EndType>| end.is_some_and(|end| end.is("DC+"));
			let leaves = if wire.source_node_id == member.id && is_positive(source) {
				!ids.contains(&wire.target_node_id.as_str())
			} else {
				wire.target_node_id == member.id && is_positive(target) && !ids.contains(&wire.source_node_id.as_str())
			};
			if leaves && other_end(wire, &member.id).is_some_and(|far| fuse_beyond(context, far.node_id, &ids)) {
				return None;
			}
		}
	}
	let names: Vec<&str> = group.iter().map(|member| display_name(member)).collect();
	let advice = bank_fuse_advice(context, group, buffers);
	let message = format!("Battery bank ({}) has no fuse or breaker on its main DC+ output.{advice}", names.join(", "));
	let explanation = format!("Add a fuse or circuit breaker on the battery bank's main DC+ output, as close to the batteries as possible.{advice} This is the first line of defence against short-circuit faults.");
	Some(Issue::new("R-01", message, group.iter().map(|member| member.id.clone()).collect(), Vec::new()).with_explanation(explanation))
}

pub fn battery_without_primary_fuse(context: &Context) -> Vec<Issue> {
	let buffers = SizingBuffers::from_args(context.options.buffers.as_ref());
	battery_groups(context, wired_in_bank)
		.iter()
		.filter_map(|group| match group[..] {
			[battery] => lone_battery_issue(context, battery, &buffers),
			_ => battery_bank_issue(context, group, &buffers),
		})
		.collect()
}

/// What a slot stands for: what it's connected to, and what's grouped with that.
fn slot_node_ids(fuse: &DistributorFuse) -> Vec<String> {
	let grouped = fuse.extra.get("groupedNodeIds").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).map(str::to_string);
	fuse.connected_node_id.iter().cloned().chain(grouped).collect()
}

/// What a device takes through a distributor's slot. `true` with it if that's its start-up figure, then whether it's what the
/// input side of a converter takes.
fn draw_through_slot(context: &Context, device: &DiagramNode, distributor: &DiagramNode, voltage: f64) -> Option<(f64, bool, bool)> {
	let facts = context.facts(device);
	if !facts.is_inverter && facts.is_fuse_box {
		let draw = device_current(device, voltage).filter(|amps| *amps != 0.0 && !amps.is_nan());
		return Some((draw.unwrap_or_else(|| box_load_past_fuse(context, device, distributor, voltage)), false, false));
	}
	let (draw, is_starting) = device_draw(context, device, voltage)?;
	if !facts.is_inverter
		&& facts.is_dcdc_charger
		&& let (Some(input), Some(output)) = dcdc_volts(device)
		&& input > 0.0
		&& output > 0.0
		&& fuse_side_of_converter(device, distributor, context.view()) == Some(false)
	{
		return Some((converted_current(device, draw, input, output), is_starting, true));
	}
	Some((draw, is_starting, false))
}

/// R-39: a slot's fuse against the device on it, unless the way it's on can't take that anyway, which is R-80's to say.
pub fn distributor_fuse_undersized(context: &Context) -> Vec<Issue> {
	let voltage = context.system_voltage();
	let view = context.view();
	let continuous = SizingBuffers::from_args(context.options.buffers.as_ref()).continuous;
	let mut issues = Vec::new();
	for distributor in context.nodes {
		let Some(board) = component_spec(distributor.data.component_id.as_deref().unwrap_or("")).distributor.filter(|board| matches!(board.protects, Protects::Ways | Protects::AnyBranch)) else { continue };
		let connections = if board.kind == DistributorKind::FuseBox && board.protects == Protects::Ways {
			dc_appliances(distributor, view)
		} else {
			components_by_port(distributor, view).into_iter().map(|(_, component)| component).collect()
		};
		let mut reached: HashSet<&str> = HashSet::new();
		for connection in &connections {
			reached.insert(&connection.node_id);
			reached.extend(connection.grouped_nodes.iter().flatten().map(|node| node.node_id.as_str()));
		}
		for (index, fuse) in distributor.data.fuses.iter().enumerate() {
			let Some(fitted) = fuse.amp.as_deref().filter(|text| !text.is_empty()).map(parse_float).filter(|amps| *amps > 0.0) else { continue };
			let Some(connected) = fuse.connected_node_id.as_deref().filter(|id| !id.is_empty()) else { continue };
			let ids = slot_node_ids(fuse);
			if !ids.iter().any(|id| reached.contains(id.as_str())) {
				continue;
			}
			let Some(device) = context.node(connected) else { continue };
			let Some((draw, is_starting, is_input)) = draw_through_slot(context, device, distributor, voltage).filter(|(draw, _, _)| *draw > 0.0) else { continue };
			if way_limit(distributor, &ids, view).is_some_and(|limit| draw > limit) || !(draw > fitted) {
				continue;
			}
			let needed = draw * continuous;
			let rating = next_fuse_size(needed);
			let name = label_or(distributor, distributor.data.component_id.as_deref().filter(|id| !id.is_empty()).unwrap_or("Distributor"));
			let circumstance = if is_starting {
				" while it starts"
			} else if is_input {
				" on its input"
			} else {
				""
			};
			let message = format!(
				"{name} slot {} fuse ({}A) is undersized for {} which draws {}A{circumstance}. Math: {}A × {} = {}A → upgrade to {}A ({}% headroom for continuous loads).",
				index + 1,
				number_to_string(fitted),
				display_name(device),
				number_to_string(draw),
				number_to_string(math_round(draw)),
				to_fixed(continuous, 2),
				number_to_string(math_round(needed)),
				number_to_string(rating),
				number_to_string(math_round((continuous - 1.0) * 100.0))
			);
			let fix = AutoFix::SetDistributorFuse { node_id: distributor.id.clone(), slot_index: index as u32, rating };
			issues.push(Issue::new("R-39", message, vec![distributor.id.clone(), device.id.clone()], Vec::new()).with_auto_fix(fix));
		}
	}
	issues
}

/// How a slot is named: what's on it, or its number from 1.
fn slot_name<'a>(context: &Context<'a>, fuse: &DistributorFuse, number: usize) -> String {
	match fuse.connected_node_id.as_deref().and_then(|id| context.node(id)) {
		Some(node) => display_name(node).to_string(),
		None => format!("Slot {number}"),
	}
}

fn slot_issue(fuse_box: &DiagramNode, fuse: &DistributorFuse, message: String) -> Issue {
	let related = std::iter::once(fuse_box.id.clone()).chain(fuse.connected_node_id.iter().cloned()).collect();
	Issue::new("R-80", message, related, Vec::new())
}

/// The way that reaches these ids, if it has a limit: its number and the limit.
fn numbered_way_limit(fuse_box: &DiagramNode, ids: &[String], ways: &[(u32, f64)], view: DiagramView<'_>) -> Option<(u32, f64)> {
	let numbered: Vec<(u32, (u32, f64))> = ways.iter().map(|(way, limit)| (*way, (*way, *limit))).collect();
	way_value_reaching(fuse_box, ids, &numbered, view)
}

/// R-80: each circuit against the box's one figure, or where it has ways with limits of their own, against the one it's on.
pub fn circuit_over_box_rating(context: &Context) -> Vec<Issue> {
	let voltage = context.system_voltage();
	let view = context.view();
	let mut issues = Vec::new();
	for fuse_box in context.nodes_where(|facts| facts.is_fuse_box) {
		let ceiling = stated_amps(fuse_box, property_id("MAX_CIRCUIT_RATING"));
		let box_name = display_name(fuse_box);
		let ways = component_spec(fuse_box.data.component_id.as_deref().unwrap_or("")).distributor.map_or(&[][..], |board| board.way_max_a);
		for (index, fuse) in fuse_box.data.fuses.iter().enumerate() {
			let fitted = fuse.amp.as_deref().and_then(extract_leading_number).filter(|amps| *amps > 0.0);
			if ways.is_empty() {
				let (Some(ceiling), Some(fitted)) = (ceiling, fitted) else { continue };
				if ceiling >= fitted {
					continue;
				}
				let (fitted, slot) = (number_to_string(fitted), slot_name(context, fuse, index + 1));
				let message = format!("{slot} is on a {fitted}A fuse in {box_name}, whose circuits are rated {}A each. That circuit's stud carries the whole {fitted}A.", number_to_string(ceiling));
				issues.push(slot_issue(fuse_box, fuse, message));
				continue;
			}
			let ids = slot_node_ids(fuse);
			let way = numbered_way_limit(fuse_box, &ids, ways, view);
			let Some(limit) = way.map(|(_, limit)| limit).or(ceiling) else { continue };
			let way_name = way.map_or_else(|| "circuits".to_string(), |(number, _)| format!("output {number}"));
			let limit_text = number_to_string(limit);
			let slot = slot_name(context, fuse, index + 1);
			if let Some(fitted) = fitted.filter(|fitted| limit < *fitted) {
				let fitted = number_to_string(fitted);
				let message = format!("{slot} is on a {fitted}A fuse in {box_name}, whose {way_name} is rated {limit_text}A. That output carries the whole {fitted}A.");
				issues.push(slot_issue(fuse_box, fuse, message));
				continue;
			}
			let mut counted: HashSet<&str> = HashSet::new();
			let total: f64 = ids.iter().filter(|id| counted.insert(id)).filter_map(|id| context.node(id)).filter_map(|node| device_current(node, voltage)).filter(|amps| *amps > 0.0).sum();
			let total = math_round(total * 100.0) / 100.0;
			if total > limit && way.is_some() {
				let message = format!("{slot} draws {}A from {box_name}'s {way_name}, which is rated {limit_text}A. Move it to an output rated for it, or onto its own fuse.", number_to_string(total));
				issues.push(slot_issue(fuse_box, fuse, message));
			}
		}
	}
	issues
}
