//! Cables between batteries: they're sized like the main cable of the bank they make, not by what's on them.

use std::collections::{BTreeSet, VecDeque};

use crate::capabilities::key_capabilities;
use crate::diagram::{DiagramNode, Port, Wire};
use crate::diagram_cache::has_port_type;
use crate::jsinterop::{math_round, number_to_string, to_fixed};
use crate::simulation::protection::panel_rating;
use crate::sizing::design_current::{DesignCurrent, DesignInputs, far_node_id, find_node, port_named, powered_wires_at};
use crate::wire_sizing::SizingBuffers;
use crate::wire_sizing::cable::CurrentSource;

/// The margin over the fuse that a series link with nothing else to go on is sized to. Nothing says why it is this figure.
const SERIES_FUSE_MARGIN: f64 = 1.025;

fn is_battery(node: &DiagramNode) -> bool {
	key_capabilities(node).is_battery
}

/// A wire's two ends, if they're batteries, with its ports on opposite poles.
pub(super) fn series_link<'a>(wire: &Wire, inputs: &DesignInputs<'_, 'a>) -> Option<(&'a DiagramNode, &'a DiagramNode)> {
	let source = find_node(inputs.view, &wire.source_node_id)?;
	let target = find_node(inputs.view, &wire.target_node_id);
	let target = target?;
	if !is_battery(source) || !is_battery(target) {
		return None;
	}
	let source_port = port_named(source, &wire.source_port_id)?;
	let target_port = port_named(target, &wire.target_port_id)?;
	let joins = |a: &Port, b: &Port| has_port_type(a, "DC+") && has_port_type(b, "DC-");
	(joins(source_port, target_port) || joins(target_port, source_port)).then_some((source, target))
}

/// The rating of the fuse or breaker straight after a battery on its DC+ side, or one step on, through a busbar.
pub(super) fn fuse_after_battery(battery: &DiagramNode, inputs: &DesignInputs<'_, '_>) -> Option<f64> {
	let view = inputs.view;
	for wire in powered_wires_at(inputs.netlist, &battery.id) {
		let wire = &view.wires[wire];
		if !inputs.has_end(wire, "DC+") {
			continue;
		}
		let Some(next) = find_node(view, far_node_id(wire, &battery.id)) else { continue };
		if key_capabilities(next).is_dc_fuse_or_breaker
			&& let Some(rating) = panel_rating(next)
		{
			return Some(rating);
		}
		if !key_capabilities(next).is_busbar {
			continue;
		}
		for other in powered_wires_at(inputs.netlist, &next.id) {
			let other = &view.wires[other];
			if other.id == wire.id {
				continue;
			}
			if let Some(beyond) = find_node(view, far_node_id(other, &next.id))
				&& key_capabilities(beyond).is_dc_fuse_or_breaker
				&& let Some(rating) = panel_rating(beyond)
			{
				return Some(rating);
			}
		}
	}
	None
}

/// The batteries joined in series to a battery bank with this wire, source and target first, each found by breadth.
fn series_string<'a>(first: &'a DiagramNode, second: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Vec<&'a DiagramNode> {
	let view = inputs.view;
	let mut members = vec![first, second];
	let mut queued: BTreeSet<&str> = BTreeSet::from([first.id.as_str(), second.id.as_str()]);
	let mut to_visit: VecDeque<&str> = VecDeque::from([first.id.as_str(), second.id.as_str()]);
	let mut seen: BTreeSet<&str> = BTreeSet::new();
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) || find_node(view, node_id).is_none() {
			continue;
		}
		for wire in powered_wires_at(inputs.netlist, node_id) {
			let wire = &view.wires[wire];
			let Some(next) = find_node(view, far_node_id(wire, node_id)) else { continue };
			if !is_battery(next) || queued.contains(next.id.as_str()) || series_link(wire, inputs).is_none() {
				continue;
			}
			queued.insert(&next.id);
			members.push(next);
			to_visit.push_back(&next.id);
		}
	}
	members
}

/// How many parallel legs the bank's main cables share. A bank of batteries that leaves by more than one cable on each pole, and
/// that nothing else about it rules out, has that many. Anything else is one.
fn parallel_legs_of_string(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> u32 {
	let view = inputs.view;
	let vehicle_batteries = inputs.vehicle_batteries();
	let mut members: BTreeSet<&str> = BTreeSet::new();
	let mut to_visit: Vec<&str> = vec![&wire.source_node_id, &wire.target_node_id];
	while let Some(node_id) = to_visit.pop() {
		if !members.insert(node_id) {
			continue;
		}
		for other in view.wires.iter().filter(|other| other.source_node_id == node_id || other.target_node_id == node_id) {
			if series_link(other, inputs).is_some() {
				to_visit.push(far_node_id(other, node_id));
			}
		}
	}
	for node_id in &members {
		let Some(node) = find_node(view, node_id) else { return 1 };
		if !is_battery(node) || key_capabilities(node).is_starter_battery || vehicle_batteries.contains(node.id.as_str()) {
			return 1;
		}
	}
	let (mut positive, mut negative): (Option<u32>, Option<u32>) = (None, None);
	for node_id in &members {
		let Some(node) = find_node(view, node_id) else { return 1 };
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			let far = far_node_id(other, node_id);
			if members.contains(far) {
				continue;
			}
			if find_node(view, far).is_some_and(is_battery) {
				return 1;
			}
			let own_port = if other.source_node_id == *node_id { &other.source_port_id } else { &other.target_port_id };
			let Some(port) = port_named(node, own_port) else { continue };
			let side = if has_port_type(port, "DC+") {
				&mut positive
			} else if has_port_type(port, "DC-") {
				&mut negative
			} else {
				continue;
			};
			let count = inputs.parallel_conductors(other);
			*side = Some(side.map_or(count, |least| least.min(count)));
		}
	}
	match (positive, negative) {
		(Some(positive), Some(negative)) => negative.min(positive),
		_ => 1,
	}
}

/// What's said about dividing by parallel legs, if there are any to divide by.
pub(super) fn legs_text(buffers: &SizingBuffers, legs: u32, sized_for: f64) -> String {
	if !(sized_for > 1.0) {
		return String::new();
	}
	if buffers.parallel_legs_n_minus_one {
		format!(" ÷ {} (N−1 redundancy for {legs} parallel battery legs)", number_to_string(sized_for))
	} else {
		format!(" ÷ {} parallel battery legs", number_to_string(sized_for))
	}
}

fn rounded(value: f64) -> String {
	number_to_string(math_round(value))
}

/// A cable from one battery to the next in series: what the bank's main cable carries, shared among its legs if it has them, or
/// failing that what the fuse after the bank lets through.
pub(super) fn series_interconnect(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let (first, second) = series_link(wire, inputs)?;
	let fuse = series_string(first, second, inputs).into_iter().find_map(|battery| fuse_after_battery(battery, inputs));
	let voltage = inputs.system_voltage();
	let demand = inputs.demand_at(first, voltage, Some("DC+"));
	let buffers = &inputs.buffers;
	let from_sources = demand.sources * buffers.continuous;
	let from_loads = demand.loads * buffers.non_continuous;
	let legs = parallel_legs_of_string(wire, inputs);
	let sharing = if legs >= 2 { legs - u32::from(buffers.parallel_legs_n_minus_one) } else { 1 };
	let sized_for = f64::from(sharing);
	let per_leg = if sharing > 1 { (from_sources / sized_for).max(from_loads / sized_for) } else { from_sources.max(from_loads) };
	if per_leg > 0.0 {
		let current_a = per_leg.ceil();
		let detail = format!(
			"Series battery interconnect ({}V) — matches main bank cable: max({}A sources × {}, {}A loads × {}){} = {}A",
			number_to_string(voltage),
			rounded(from_sources),
			to_fixed(buffers.continuous, 2),
			rounded(from_loads),
			to_fixed(buffers.non_continuous, 2),
			legs_text(buffers, legs, sized_for),
			number_to_string(current_a),
		);
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: fuse, detail, source: CurrentSource::BatteryMain });
	}
	let fuse = fuse?;
	let current_a = (fuse * SERIES_FUSE_MARGIN).ceil();
	let detail = format!("Series battery interconnect (no sources/loads detected): {}A fuse × {} = {}A", number_to_string(fuse), number_to_string(SERIES_FUSE_MARGIN), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: Some(fuse), detail, source: CurrentSource::FuseRating })
}

/// A cable from one battery to another on the same pole: what the bank's main cable carries, shared among as many cables as run
/// alongside this one.
pub(super) fn parallel_interconnect(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let source = find_node(inputs.view, &wire.source_node_id)?;
	let target = find_node(inputs.view, &wire.target_node_id)?;
	if !is_battery(source) || !is_battery(target) {
		return None;
	}
	let source_port = port_named(source, &wire.source_port_id)?;
	let target_port = port_named(target, &wire.target_port_id)?;
	let polarity = ["DC+", "DC-"].into_iter().find(|polarity| has_port_type(source_port, polarity) && has_port_type(target_port, polarity))?;
	let fuse = [source, target].into_iter().filter_map(|battery| fuse_after_battery(battery, inputs)).reduce(f64::max);
	let voltage = inputs.system_voltage();
	let demand = inputs.demand_at(source, voltage, Some("DC+"));
	let buffers = &inputs.buffers;
	let from_sources = demand.sources * buffers.continuous;
	let from_loads = demand.loads * buffers.non_continuous;
	let conductors = inputs.parallel_conductors(wire);
	let sized_for = if conductors < 2 {
		1.0
	} else if buffers.parallel_legs_n_minus_one {
		f64::from(conductors - 1)
	} else {
		f64::from(conductors)
	};
	let per_leg = (from_sources / sized_for).max(from_loads / sized_for);
	if !(per_leg > 0.0) {
		return None;
	}
	let current_a = per_leg.ceil();
	if current_a <= 0.0 {
		return None;
	}
	let detail = format!(
		"Parallel battery interconnect ({polarity}, {}V) — matches main bank cable: max({}A sources × {}, {}A loads × {}){} = {}A",
		number_to_string(voltage),
		rounded(from_sources),
		to_fixed(buffers.continuous, 2),
		rounded(from_loads),
		to_fixed(buffers.non_continuous, 2),
		legs_text(buffers, conductors, sized_for),
		number_to_string(current_a),
	);
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: fuse, detail, source: CurrentSource::BatteryMain })
}
