//! The rules that compare a cable with what it ought to be: R-09, R-10, R-21, R-41 and R-73. These are the only rules
//! that size wires, so these are the ones that can be slow on a large diagram.

use std::collections::{HashSet, VecDeque};

use serde_json::Value;

use crate::capabilities::{Capabilities, key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Wire};
use crate::jsinterop::{math_round, number_to_string, value_is_truthy, value_to_number};
use crate::simulation::protection::slot_rating;
use crate::simulation::ratings::{dcdc_changes_voltage, is_acdc_charger, is_charge_controller_like, is_dcdc, is_inverter};
use crate::sizing::netlist::{EndType, end_type, should_auto_size_wire, wire_ends};
use crate::tables::component_spec::Membership;
use crate::spec::component_spec;
use crate::validation::Context;
use crate::validation::facts::{device_current, display_name, is_leisure_battery, label_or, starting_current};
use crate::validation::issue::{AutoFix, Issue, StrandStepper, WireSizeFix};
use crate::validation::paths::{Carries, dc_or_pv_positive, dc_positive, wire_carries};
use crate::validation::rules::wire_area;
use crate::vehicle_side::is_shunt;
use crate::wire_sizing::ac_demand::is_ac_wire;
use crate::wire_sizing::cable::CurrentSource;
use crate::wire_sizing::evaluate::{Evaluator, gauge_carrying, metric_size_carrying};
use crate::wire_sizing::{METRIC_SIZES, conductor_ampacity, format_wire_size, metric_ampacity, standard_or_default};

/// How far past its cable a fuse may go before it's called out, since cable tables are conservative.
const FUSE_HEADROOM: f64 = 1.15;
const FUSE_HEADROOM_TOLERANCE: f64 = 1e-9;
/// A cable this far under what's suggested is flagged, so small differences in table rounding aren't.
const UNDERSIZED_BELOW: f64 = 0.95;
/// What R-21 suggests when it has nothing to go on.
const UNKNOWN_CABLE_MM2: f64 = 2.5;
/// The largest flexible battery cable most suppliers stock.
const LARGEST_STOCKED_MM2: f64 = 95.0;
/// A size is large enough to suggest splitting, and how the suggestion puts it, from these up.
const LARGE_CABLE_MM2: f64 = 120.0;
const UNCOMMON_CABLE_MM2: f64 = 185.0;
const RARE_CABLE_MM2: f64 = 240.0;
/// Categories that mean a part draws from the DC system, whatever it's called.
const LOAD_CATEGORIES: [&str; 3] = ["dc-appliances", "dc-outlets-switches", "general"];

/// Whether a wire's sizes read in mm²: what its own unit says, or failing that the run's preference.
fn wire_is_metric(context: &Context, wire: &Wire) -> bool {
	match wire.wire_size_unit.as_deref() {
		Some("AWG") => false,
		Some("mm2") => true,
		_ => context.metric(),
	}
}

fn size_label(mm2: f64, metric: bool) -> String {
	format_wire_size(mm2, if metric { None } else { Some("AWG") })
}

/// What a wire of this area carries where it runs, given its overrides and the run's defaults.
fn derated_ampacity(context: &Context, wire: &Wire, mm2: f64, metric: bool) -> f64 {
	let options = context.options;
	let standard = standard_or_default(options.installation_standard.as_deref());
	let rating = options.temperature_rating;
	let grouped = wire.grouped_circuits_override.or(options.default_grouped_circuits).unwrap_or(1.0);
	let ambient = wire.ambient_temp_override.or(options.default_ambient_temp_c).unwrap_or(30.0);
	let ambient_factor = if ambient != 30.0 { standard.ambient_factor_for_rating(ambient, rating) } else { 1.0 };
	let grouping_factor = if grouped <= 1.0 {
		1.0
	} else {
		let conductors = Evaluator::new(context.view()).current_carrying_conductors(wire);
		standard.grouping_factor(standard.grouping_count(grouped, conductors))
	};
	let own_method = wire.installation_method_override.as_deref().filter(|method| !method.is_empty());
	let method = standard.installation_method(own_method.or(options.default_installation_method.as_deref()));
	conductor_ampacity(mm2, rating, metric, standard, Some(method)).unwrap_or(0.0) * (method.factor * (ambient_factor * grouping_factor))
}

/// The size that carries this much in the default standard, whatever standard the run is under, as these messages advise it.
fn size_carrying(context: &Context, amps: f64, metric: bool) -> Option<f64> {
	let standard = standard_or_default(None);
	let rating = context.options.temperature_rating;
	if metric { metric_size_carrying(amps, rating, standard, None) } else { gauge_carrying(amps, rating, standard, None).map(|(_, area)| area) }
}

/// A wire's end, as a message names it.
fn end_label<'a>(context: &Context<'a>, node_id: &str) -> &'a str {
	context.node(node_id).map_or("component", |node| label_or(node, "component"))
}

/// The nodes a finding about a wire is about. A wire needn't name both.
fn wire_ends_ids(wire: &Wire) -> Vec<String> {
	[&wire.source_node_id, &wire.target_node_id].into_iter().filter(|id| !id.is_empty()).cloned().collect()
}

/// R-09: the current a cable carries is over what it can carry here. A wire's id is only looked at once, whichever comes first.
pub fn undersized_cable(context: &Context) -> Vec<Issue> {
	let options = context.options;
	let standard = standard_or_default(options.installation_standard.as_deref());
	let mut seen = HashSet::new();
	let mut issues = Vec::new();
	for wire in context.wires {
		let Some(stated) = wire_area(wire) else { continue };
		if !seen.insert(wire.id.as_str()) || !should_auto_size_wire(context.nodes, wire) {
			continue;
		}
		let sizing = &context.sizing_of(wire).sizing;
		let Some(amps) = sizing.current_amps.filter(|amps| *amps > 0.0) else { continue };
		let metric = wire_is_metric(context, wire);
		let mut capacity = derated_ampacity(context, wire, stated, metric);
		if let Some(limit) = &standard.termination_limit
			&& is_ac_wire(context.nodes, wire)
		{
			let is_low = limit.threshold_amps >= sizing.raw_fuse_rating.unwrap_or(amps);
			let column = (if is_low { limit.low_column_c } else { limit.high_column_c }).min(options.temperature_rating).min(90);
			capacity = capacity.min(conductor_ampacity(stated, column, metric, standard, None).unwrap_or(0.0));
		}
		if capacity <= 0.0 || amps <= capacity {
			continue;
		}
		let suggested = sizing.suggested_size.unwrap_or_else(|| size_carrying(context, amps, metric).unwrap_or(stated));
		let wanted = sizing.suggested_size_display.clone().unwrap_or_else(|| size_label(suggested, metric));
		let run = format!("{} ↔ {}", end_label(context, &wire.source_node_id), end_label(context, &wire.target_node_id));
		let amps_text = number_to_string(math_round(amps));
		let message = format!("Cable undersized: {} ({}A capacity) for {amps_text}A on {run}. Upgrade to at least {wanted}.", size_label(stated, metric), number_to_string(capacity));
		let explanation = format!("Increase this cable to at least {wanted} to safely carry {amps_text}A on {run}. Select the wire and change its gauge in the properties panel, or enable auto-sizing.");
		issues.push(
			Issue::new("R-09", message, wire_ends_ids(wire), vec![wire.id.clone()])
				.with_explanation(explanation)
				.with_auto_fix(AutoFix::SetWireSize { wire_ids: vec![wire.id.clone()], mm2: suggested, owned: None }),
		);
	}
	issues
}

/// R-41: a cable under what sizing suggests for it, however that came about.
pub fn undersized_wire(context: &Context) -> Vec<Issue> {
	let mut issues = Vec::new();
	for wire in context.wires {
		let Some(size) = &wire.wire_size else { continue };
		if !should_auto_size_wire(context.nodes, wire) {
			continue;
		}
		let sizing = &context.sizing_of(wire).sizing;
		let Some(suggested) = sizing.suggested_size else { continue };
		let stated = value_to_number(size);
		if !(stated < suggested * UNDERSIZED_BELOW) {
			continue;
		}
		let message = format!(
			"Wire between {} and {} is {} but should be at least {}. {}",
			end_label(context, &wire.source_node_id),
			end_label(context, &wire.target_node_id),
			size_label(stated, context.metric()),
			sizing.suggested_size_display.as_deref().unwrap_or(""),
			sizing.warning.as_deref().unwrap_or(""),
		);
		issues.push(
			Issue::new("R-41", message.trim().to_string(), wire_ends_ids(wire), vec![wire.id.clone()])
				.with_auto_fix(AutoFix::SetWireSize { wire_ids: vec![wire.id.clone()], mm2: suggested, owned: None }),
		);
	}
	issues
}

fn on_negative(end: &EndType) -> bool {
	end.is_either("PV-", "DC-")
}

fn far_end<'w>(wire: &'w Wire, node_id: &str) -> &'w str {
	if wire.source_node_id == node_id { &wire.target_node_id } else { &wire.source_node_id }
}

fn touches(wire: &Wire, node_id: &str) -> bool {
	wire.source_node_id == node_id || wire.target_node_id == node_id
}

/// The wires a fuse is on, along its rail, through anything that only passes current on. Stops at anything that makes or
/// uses power, at a board, and at another fuse. Each wire once.
fn wires_along_rail<'a>(context: &Context<'a>, start: &'a str, carries: Carries) -> Vec<&'a Wire> {
	let mut found: Vec<&'a Wire> = Vec::new();
	let mut seen_nodes: HashSet<&str> = HashSet::from([start]);
	let mut seen_wires: HashSet<&str> = HashSet::new();
	let mut queue = VecDeque::from([start]);
	while let Some(at) = queue.pop_front() {
		if context.node(at).is_none() {
			continue;
		}
		let onward: Vec<&'a Wire> = context.wires.iter().filter(|wire| touches(wire, at) && !seen_wires.contains(wire.id.as_str()) && wire_carries(context, wire, carries)).collect();
		for wire in onward {
			seen_wires.insert(&wire.id);
			found.push(wire);
			let far = far_end(wire, at);
			if seen_nodes.contains(far) {
				continue;
			}
			let Some(node) = context.node(far) else { continue };
			let capabilities = key_capabilities(node);
			if capabilities.is_battery || makes_power(node, &capabilities) || uses_power(node, &capabilities) || is_board(&capabilities) {
				continue;
			}
			if far != start && capabilities.is_dc_fuse_or_breaker {
				continue;
			}
			seen_nodes.insert(far);
			queue.push_back(far);
		}
	}
	let mut once = HashSet::new();
	found.retain(|wire| once.insert(wire.id.as_str()));
	found
}

fn is_board(capabilities: &Capabilities) -> bool {
	capabilities.is_busbar || capabilities.is_fuse_box || capabilities.is_lynx_power_in
}

/// Whether a walk from `from` away from `avoid` finds a part like this, through bus parts, fuses, switches and shunts, on
/// any wire other than this one.
fn finds_past_wire(context: &Context, wire: &Wire, from: &str, avoid: &str, is_wanted: fn(&DiagramNode) -> bool) -> bool {
	if context.node(from).is_some_and(is_wanted) {
		return true;
	}
	let mut seen: HashSet<&str> = HashSet::from([from, avoid]);
	let mut queue = VecDeque::from([from.to_string()]);
	while let Some(at) = queue.pop_front() {
		if context.node(&at).is_none() {
			continue;
		}
		for other in context.wires.iter().filter(|other| touches(other, &at) && other.id != wire.id) {
			let far = far_end(other, &at);
			if !seen.insert(far) {
				continue;
			}
			let Some(node) = context.node(far) else { continue };
			if is_wanted(node) {
				return true;
			}
			let capabilities = key_capabilities(node);
			if capabilities.is_busbar || capabilities.is_dc_fuse_or_breaker || capabilities.is_isolation_switch || is_shunt(node) {
				queue.push_back(far.to_string());
			}
		}
	}
	false
}

/// A link between a leisure battery and a board, which a battery's main fuse needn't match: that's for R-38.
fn is_battery_to_board_link(context: &Context, wire: &Wire) -> bool {
	let (source, target) = (wire.source_node_id.as_str(), wire.target_node_id.as_str());
	fn board(node: &DiagramNode) -> bool {
		is_board(&key_capabilities(node))
	}
	(finds_past_wire(context, wire, source, target, is_leisure_battery) && finds_past_wire(context, wire, target, source, board))
		|| (finds_past_wire(context, wire, target, source, is_leisure_battery) && finds_past_wire(context, wire, source, target, board))
}

fn both_ends_are(context: &Context, wire: &Wire, port_type: &str) -> bool {
	matches!(wire_ends(context.nodes, wire), (Some(source), Some(target)) if source.is(port_type) && target.is(port_type))
}

/// R-10: a fuse too large for a cable on its rail. Cables are rated here under plain conditions, not the workshop's.
pub fn fuse_cable_mismatch(context: &Context) -> Vec<Issue> {
	let mut seen = HashSet::new();
	let mut issues = Vec::new();
	for fuse in context.nodes_where(|facts| facts.is_dc_fuse_or_breaker) {
		let facts = context.facts(fuse);
		let Some(rating) = facts.fuse_rating.filter(|rating| *rating != 0.0) else { continue };
		let mut wires = wires_along_rail(context, &fuse.id, dc_or_pv_positive);
		if facts.is_double_pole_isolator {
			wires.extend(wires_along_rail(context, &fuse.id, on_negative));
		}
		for wire in wires {
			let Some(stated) = wire_area(wire) else { continue };
			if !seen.insert(format!("{}-{}", fuse.id, wire.id)) || is_battery_to_board_link(context, wire) {
				continue;
			}
			let sizing = &context.plain_sizing_of(wire).sizing;
			if let Some(limit) = sizing.raw_fuse_rating
				&& (limit < rating || (sizing.current_source == CurrentSource::InverterContinuous && limit == rating))
			{
				continue;
			}
			let metric = wire_is_metric(context, wire);
			let capacity = derated_ampacity(context, wire, stated, metric);
			if capacity == 0.0 {
				continue;
			}
			if (both_ends_are(context, wire, "PV+") || both_ends_are(context, wire, "PV-")) && sizing.current_amps.is_some_and(|amps| amps <= capacity) {
				continue;
			}
			if rating <= capacity * FUSE_HEADROOM + FUSE_HEADROOM_TOLERANCE {
				continue;
			}
			let name = display_name(fuse);
			let target = size_carrying(context, rating, metric).unwrap_or(stated);
			let (size, wanted) = (size_label(stated, metric), size_label(target, metric));
			let (rating_text, whole_capacity) = (number_to_string(rating), number_to_string(capacity.floor()));
			let message = format!("{name} ({rating_text}A) is too large for {size} cable ({}A max). Either upgrade cable to {wanted} or reduce fuse to ≤{whole_capacity}A.", number_to_string(capacity));
			let explanation = format!(
				"The fuse must always blow before the cable overheats. Either: (1) Upgrade the cable to {wanted} to handle the {rating_text}A fuse, or (2) Reduce {name} to ≤{whole_capacity}A to match the {size} cable."
			);
			issues.push(
				Issue::new("R-10", message, vec![fuse.id.clone()], vec![wire.id.clone()])
					.with_explanation(explanation)
					.with_auto_fix(AutoFix::SetWireSize { wire_ids: vec![wire.id.clone()], mm2: target, owned: Some(true) }),
			);
		}
	}
	issues
}

/// Whether a wire is left without a size: it says none, and it's not a direct connection, and it joins ports that carry DC power.
fn wants_a_size(context: &Context, wire: &Wire) -> bool {
	if wire.wire_size.as_ref().is_some_and(value_is_truthy) || wire.connection_type.as_deref() == Some("direct") {
		return false;
	}
	if context.node(&wire.source_node_id).is_none() || context.node(&wire.target_node_id).is_none() {
		return false;
	}
	!is_not_dc_power(context, &wire.source_node_id, &wire.source_port_id) && !is_not_dc_power(context, &wire.target_node_id, &wire.target_port_id)
}

/// Whether a port is for AC, signals or data. A port the node doesn't have isn't.
fn is_not_dc_power(context: &Context, node_id: &str, port_id: &str) -> bool {
	let Some(end) = end_type(context.nodes, node_id, port_id) else { return false };
	end.is_ac_line() || end.is_either("N", "PE") || end.is_either("SIG", "SENSE") || end.is_either("USB", "HDMI") || end.is_either("VE.Can", "VE.Bus") || end.is("VE.Direct")
}

/// Something that puts power onto a DC system. A DC-DC that changes voltage isn't: it counts as a load, in `uses_power`.
fn makes_power(node: &DiagramNode, capabilities: &Capabilities) -> bool {
	!dcdc_changes_voltage(node) && (is_dcdc(node) || is_acdc_charger(node, capabilities) || is_charge_controller_like(node, capabilities) || capabilities.is_solar_panel)
}

/// Something that takes power from a DC system.
fn uses_power(node: &DiagramNode, capabilities: &Capabilities) -> bool {
	is_inverter(node) || capabilities.is_dc_load || is_high_current_device(node) || capabilities.is_fuse_box || dcdc_changes_voltage(node)
}

fn is_high_current_device(node: &DiagramNode) -> bool {
	component_spec(node.component_key()).memberships.contains(&Membership::HighCurrentDcDevice)
}

fn is_active(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	makes_power(node, &capabilities) || uses_power(node, &capabilities)
}

fn passes_current(node: &DiagramNode) -> bool {
	let capabilities = node_capabilities(node);
	capabilities.is_pass_through_control || capabilities.is_wire_junction
}

fn is_fuse_box(node: &DiagramNode) -> bool {
	key_capabilities(node).is_fuse_box
}

/// An appliance on a fuse box's far side.
fn is_appliance(node: &DiagramNode) -> bool {
	if passes_current(node) {
		return false;
	}
	if node.data.category.as_deref().is_some_and(|category| LOAD_CATEGORIES.contains(&category)) {
		return true;
	}
	let capabilities = node_capabilities(node);
	capabilities.is_dc_load || capabilities.is_dc_outlet || key_capabilities(node).is_dc_load || is_high_current_device(node)
}

/// The wires a positive-rail walk leaves a node by.
fn positive_wires_from<'a>(context: &Context<'a>, at: &str, seen_wires: &HashSet<&str>) -> Vec<&'a Wire> {
	context.wires.iter().filter(|wire| touches(wire, at) && !seen_wires.contains(wire.id.as_str()) && wire_carries(context, wire, dc_positive)).collect()
}

/// The first part wanted on the positive rail from `first`, not going back through `behind` or along `wire`, through
/// only what passes current on.
fn find_on_rail<'a>(context: &Context<'a>, behind: &'a str, first: &'a str, wire: &'a Wire, is_wanted: fn(&DiagramNode) -> bool) -> Option<&'a DiagramNode> {
	let mut seen: HashSet<&str> = HashSet::from([behind]);
	let mut seen_wires: HashSet<&str> = HashSet::from([wire.id.as_str()]);
	let mut queue = VecDeque::from([first]);
	while let Some(at) = queue.pop_front() {
		if !seen.insert(at) {
			continue;
		}
		let Some(node) = context.node(at) else { continue };
		if is_wanted(node) {
			return Some(node);
		}
		if !passes_current(node) {
			continue;
		}
		for onward in positive_wires_from(context, at, &seen_wires) {
			seen_wires.insert(&onward.id);
			let far = far_end(onward, at);
			if !seen.contains(far) {
				queue.push_back(far);
			}
		}
	}
	None
}

/// What's met first on each branch from `start`, on the positive rail and not along `wire`, past whatever only passes
/// current on. `stop` says what to look at and go no further; `Some(true)` ends the walk.
fn walk_rail<'a>(context: &Context<'a>, start: &'a str, wire: &'a Wire, mut visit: impl FnMut(&'a DiagramNode) -> Option<bool>) {
	let mut seen: HashSet<&str> = HashSet::from([start]);
	let mut seen_wires: HashSet<&str> = HashSet::from([wire.id.as_str()]);
	let mut queue = VecDeque::from([start]);
	while let Some(at) = queue.pop_front() {
		let Some(node) = context.node(at) else { continue };
		match visit(node) {
			Some(true) => return,
			Some(false) => continue,
			None => {}
		}
		for onward in positive_wires_from(context, at, &seen_wires) {
			seen_wires.insert(&onward.id);
			let far = far_end(onward, at);
			if seen.insert(far) {
				queue.push_back(far);
			}
		}
	}
}

fn reaches_battery<'a>(context: &Context<'a>, start: &'a str, wire: &'a Wire) -> bool {
	let mut found = false;
	walk_rail(context, start, wire, |node| {
		if key_capabilities(node).is_battery {
			found = true;
			return Some(true);
		}
		is_active(node).then_some(false)
	});
	found
}

fn active_parts_past<'a>(context: &Context<'a>, start: &'a str, wire: &'a Wire) -> Vec<&'a DiagramNode> {
	let mut parts = Vec::new();
	walk_rail(context, start, wire, |node| {
		if is_active(node) {
			parts.push(node);
			return Some(false);
		}
		key_capabilities(node).is_battery.then_some(false)
	});
	parts
}

/// A device's current, or what it takes to start if that's more.
fn peak_current(node: &DiagramNode, volts: f64) -> Option<f64> {
	match (device_current(node, volts), starting_current(node)) {
		(Some(running), Some(starting)) if starting > running => Some(starting),
		(Some(running), _) => Some(running),
		(None, starting) => starting,
	}
}

/// What a fuse box gives a device on one of its ways: the way's rating if it can be told, or what the device takes.
fn current_on_way(context: &Context, board: &DiagramNode, device: &DiagramNode, volts: f64) -> f64 {
	slot_rating(board, &device.id, context.nodes).or_else(|| peak_current(device, volts)).unwrap_or(0.0)
}

fn current_of(node: &DiagramNode, volts: f64) -> Option<f64> {
	device_current(node, volts).filter(|amps| *amps != 0.0)
}

fn total_current(parts: &[&DiagramNode], volts: f64) -> f64 {
	parts.iter().filter_map(|part| current_of(part, volts)).fold(0.0, |total, amps| total + amps)
}

/// What sources feed in or loads take out past a battery, whichever is more.
fn larger_of_sources_and_loads(parts: &[&DiagramNode], volts: f64) -> f64 {
	let (mut sources, mut loads) = (0.0, 0.0);
	for part in parts {
		let Some(amps) = current_of(part, volts) else { continue };
		let capabilities = key_capabilities(part);
		if makes_power(part, &capabilities) {
			sources += amps;
		} else if uses_power(part, &capabilities) {
			loads += amps;
		}
	}
	if sources >= loads { sources } else { loads }
}

/// What a wire with no size and no sizing to go on should be thought to carry, from what's on it. Zero if nothing says.
fn likely_current<'a>(context: &Context<'a>, wire: &'a Wire) -> f64 {
	let (Some(source), Some(target)) = (context.node(&wire.source_node_id), context.node(&wire.target_node_id)) else {
		return 0.0;
	};
	let volts = context.system_voltage();
	if !wire_carries(context, wire, dc_positive) {
		return 0.0;
	}
	let (source_id, target_id) = (source.id.as_str(), target.id.as_str());
	let (source_is_box, target_is_box) = (is_fuse_box(source), is_fuse_box(target));
	let (source_passes, target_passes) = (passes_current(source), passes_current(target));
	if source_is_box
		&& target_passes
		&& let Some(device) = find_on_rail(context, source_id, target_id, wire, is_appliance)
	{
		return current_on_way(context, source, device, volts);
	}
	if target_is_box
		&& source_passes
		&& let Some(device) = find_on_rail(context, target_id, source_id, wire, is_appliance)
	{
		return current_on_way(context, target, device, volts);
	}
	if source_passes
		&& is_appliance(target)
		&& let Some(board) = find_on_rail(context, target_id, source_id, wire, is_fuse_box)
	{
		return current_on_way(context, board, target, volts);
	}
	if target_passes {
		if is_appliance(source)
			&& let Some(board) = find_on_rail(context, source_id, target_id, wire, is_fuse_box)
		{
			return current_on_way(context, board, source, volts);
		}
		if source_passes {
			let board = find_on_rail(context, target_id, source_id, wire, is_fuse_box);
			let device = find_on_rail(context, board.map_or(source_id, |board| board.id.as_str()), target_id, wire, is_appliance);
			if let (Some(board), Some(device)) = (board, device) {
				return current_on_way(context, board, device, volts);
			}
		}
	}
	let (source_active, target_active) = (is_active(source), is_active(target));
	if source_active && !target_active && !key_capabilities(target).is_battery {
		return peak_current(source, volts).unwrap_or(0.0);
	}
	if target_active && !source_active && !key_capabilities(source).is_battery {
		return peak_current(target, volts).unwrap_or(0.0);
	}
	if source_active && target_active {
		if source_is_box && is_appliance(target) {
			return current_on_way(context, source, target, volts);
		}
		if target_is_box && is_appliance(source) {
			return current_on_way(context, target, source, volts);
		}
		return device_current(source, volts).unwrap_or(0.0).max(device_current(target, volts).unwrap_or(0.0));
	}
	let source_is_battery = key_capabilities(source).is_battery;
	if source_is_battery || key_capabilities(target).is_battery {
		let far = if source_is_battery { &wire.target_node_id } else { &wire.source_node_id };
		return larger_of_sources_and_loads(&active_parts_past(context, far, wire), volts);
	}
	match (reaches_battery(context, &wire.source_node_id, wire), reaches_battery(context, &wire.target_node_id, wire)) {
		(true, false) => larger_of_sources_and_loads(&active_parts_past(context, &wire.target_node_id, wire), volts),
		(false, true) => larger_of_sources_and_loads(&active_parts_past(context, &wire.source_node_id, wire), volts),
		_ => {
			let (from_source, from_target) = (total_current(&active_parts_past(context, &wire.source_node_id, wire), volts), total_current(&active_parts_past(context, &wire.target_node_id, wire), volts));
			if from_source <= from_target { from_source } else { from_target }
		}
	}
}

/// R-21: DC cables with no size. One finding for all of them, with a size for each ready to apply.
pub fn cable_size_missing(context: &Context) -> Vec<Issue> {
	let wires: Vec<&Wire> = context.wires.iter().filter(|wire| wants_a_size(context, wire)).collect();
	if wires.is_empty() {
		return Vec::new();
	}
	let standard = standard_or_default(None);
	let rating = context.options.temperature_rating;
	let fixes = wires
		.iter()
		.map(|wire| {
			let suggested = context.sizing_of(wire).sizing.suggested_size.filter(|size| *size > 0.0 && size.is_finite());
			let mm2 = suggested.unwrap_or_else(|| {
				let amps = likely_current(context, wire);
				if !(amps > 0.0) {
					return UNKNOWN_CABLE_MM2;
				}
				METRIC_SIZES.iter().copied().find(|size| metric_ampacity(standard, rating, None, *size).unwrap_or(0.0) >= amps).unwrap_or(UNKNOWN_CABLE_MM2)
			});
			WireSizeFix { wire_id: wire.id.clone(), mm2 }
		})
		.collect();
	let message = format!("Some DC cables ({}) do not have a size specified.", wires.len());
	vec![Issue::new("R-21", message, Vec::new(), wires.iter().map(|wire| wire.id.clone()).collect()).with_auto_fix(AutoFix::SetWireSizes { fixes })]
}

/// R-73: a cable large enough that parallel conductors would be easier, with what each would come to.
pub fn large_cable(context: &Context) -> Vec<Issue> {
	let metric = context.metric();
	let mut issues = Vec::new();
	for wire in context.wires {
		if !should_auto_size_wire(context.nodes, wire) {
			continue;
		}
		if wire.extra.get("parallelGroupId").and_then(Value::as_str).is_some_and(|group| !group.is_empty()) {
			continue;
		}
		let Some(size) = context.sizing_of(wire).sizing.suggested_size.filter(|size| size.is_finite() && *size >= LARGE_CABLE_MM2) else { continue };
		let (conductors, each) = split_of(context, wire).unwrap_or((2, size * 0.5));
		// An empty label stays empty here, unlike in the other rules' messages.
		let named = |id: &str| context.node(id).and_then(|node| node.data.label.as_deref()).unwrap_or("component");
		let (source, target) = (named(&wire.source_node_id), named(&wire.target_node_id));
		let label = size_label(size, metric);
		let opening = if size >= RARE_CABLE_MM2 {
			format!("Wire between {source} and {target} sizes to {label} — that size is rarely stocked by van/marine suppliers and hard to bend.")
		} else if size >= UNCOMMON_CABLE_MM2 {
			format!("Wire between {source} and {target} sizes to {label} — above the mainstream flexible-battery-cable range.")
		} else {
			format!("Wire between {source} and {target} sizes to {label} — comfortably large.")
		};
		let message = format!(
			"{opening} Splitting into {conductors} parallel conductors resizes each conductor to {} (per the engine — ampacity shares current; voltage-drop and trunk-area floors preserve total copper).",
			size_label(each, metric)
		);
		let mut issue = Issue::new("R-73", message, wire_ends_ids(wire), vec![wire.id.clone()]);
		issue.strand_stepper = Some(StrandStepper { wire_id: wire.id.clone(), current_count: 1, suggested_count: conductors });
		issues.push(issue);
	}
	issues
}

/// The fewest parallel conductors, of two or three, that come within what's stocked, or else two if sized at all, by sizing each.
fn split_of(context: &Context, wire: &Wire) -> Option<(u32, f64)> {
	let mut first = None;
	for conductors in [2u32, 3] {
		let Some(each) = context.size_as_parallel(wire, conductors).filter(|each| each.is_finite()) else { continue };
		first.get_or_insert((conductors, each));
		if each <= LARGEST_STOCKED_MM2 {
			return Some((conductors, each));
		}
	}
	first
}
