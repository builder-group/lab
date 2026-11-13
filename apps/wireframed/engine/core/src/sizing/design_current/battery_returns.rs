//! The DC- return from a battery: a starter battery's, and then the main negative, or a jumper between negative bars.

use std::collections::{BTreeSet, HashSet, VecDeque};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::has_port_type;
use crate::jsinterop::{number_to_string, to_fixed};
use crate::simulation::classify::is_negative_busbar;
use crate::simulation::protection::own_rating;
use crate::sizing::cable_demand::{Demand, DemandKind};
use crate::sizing::design_current::battery_links::fuse_after_battery;
use crate::sizing::design_current::{DesignCurrent, DesignInputs, far_node_id, find_node, has_inline_protection, is_source_side_distributor, labels_of_kind, node_label, own_port_id, port_named, powered_wires_at, rounded};
use crate::sizing::netlist::{carries_return_on, ids_along_return, is_lynx_power_in, larger_side, return_side_demand, wire_protection};
use crate::sizing::walk::{WalkLimits, WalkOptions, WalkStart, walk};
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};
use crate::wire_sizing::cable::CurrentSource;

/// A starter battery's negative: it returns what the starter's own circuits draw, not the house bank's.
pub(super) fn starter_return(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let source = find_node(view, &wire.source_node_id)?;
	let target = find_node(view, &wire.target_node_id)?;
	let (starter, other): (&DiagramNode, &DiagramNode) = if key_capabilities(source).is_starter_battery {
		(source, target)
	} else if key_capabilities(target).is_starter_battery {
		(target, source)
	} else {
		return None;
	};
	if key_capabilities(other).is_battery {
		return None;
	}
	let mut parts = Vec::new();
	let mut total = 0.0;
	for circuit in view.wires {
		if circuit.id == wire.id || super::joins_opposite_poles(circuit, inputs) {
			continue;
		}
		if circuit.source_node_id != starter.id && circuit.target_node_id != starter.id {
			continue;
		}
		let Some(port) = port_named(starter, own_port_id(circuit, &starter.id)) else { continue };
		if !has_port_type(port, "DC+") {
			continue;
		}
		let Some(far) = find_node(view, far_node_id(circuit, &starter.id)) else { continue };
		let capabilities = key_capabilities(far);
		if capabilities.is_alternator || capabilities.is_alternator_regulator {
			continue;
		}
		if inputs.in_progress.borrow().wires.contains(&circuit.id) {
			inputs.in_progress.borrow_mut().cycles_met += 1;
			continue;
		}
		inputs.in_progress.borrow_mut().wires.insert(wire.id.clone());
		let current = super::circuit_current(circuit, inputs.voltage, inputs).current_a;
		inputs.in_progress.borrow_mut().wires.remove(&wire.id);
		if let Some(current) = current.filter(|current| *current > 0.0) {
			parts.push(format!("{} {}A", node_label(far, "circuit"), number_to_string(current)));
			total += current;
		}
	}
	if !(total > 0.0) {
		return None;
	}
	let current_a = total.ceil();
	let detail = format!("Starter battery negative: returns only what {} feeds, not the house bank — {} = {}A", node_label(starter, "the starter battery"), parts.join(" + "), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail, source: CurrentSource::FuseRating })
}

const MOST_NODES_TO_BATTERY: usize = 8;
const MOST_NODES_ON_POSITIVE: usize = 300;
/// The margin over a fuse that a return mirrors it with.
const MIRROR_FUSE_MARGIN: f64 = 1.025;

fn is_bar(node: &DiagramNode) -> bool {
	key_capabilities(node).is_busbar || is_negative_bar(node)
}

fn is_negative_bar(node: &DiagramNode) -> bool {
	is_negative_busbar(node, &key_capabilities(node))
}

fn is_battery(node: &DiagramNode) -> bool {
	key_capabilities(node).is_battery
}

/// The battery found first going along DC- from a wire's ends, through shunts, negative bars, source-side boards and pass-throughs.
fn battery_along_return<'a>(wire: &'a Wire, inputs: &DesignInputs<'_, 'a>) -> Option<&'a DiagramNode> {
	let view = inputs.view;
	let mut seen: BTreeSet<&str> = BTreeSet::new();
	let mut to_visit: VecDeque<&str> = VecDeque::from([wire.source_node_id.as_str(), wire.target_node_id.as_str()]);
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if is_battery(node) {
			return Some(node);
		}
		if is_shunt(node) || is_negative_bar(node) || is_source_side_distributor(node) || is_sizing_pass_through(node) {
			for other in powered_wires_at(inputs.netlist, node_id) {
				let other = &view.wires[other];
				if inputs.has_both_ends(other, "DC-") {
					let far = far_node_id(other, node_id);
					if !seen.contains(far) {
						to_visit.push_back(far);
					}
				}
			}
		}
		if seen.len() > MOST_NODES_TO_BATTERY {
			return None;
		}
	}
	None
}

/// Whether a node passes the DC+ on, to look for the fuse on the positive of a return.
fn passes_positive_on(node: &DiagramNode) -> bool {
	let capabilities = node_capabilities(node);
	(key_capabilities(node).is_busbar && !capabilities.is_fuse_box) || is_source_side_distributor(node) || is_lynx_power_in(node) || (capabilities.is_pass_through_control && !has_inline_protection(node))
}

fn dc_positive_neighbours<'a>(node_id: &str, inputs: &DesignInputs<'_, 'a>) -> impl Iterator<Item = &'a str> {
	let view = inputs.view;
	let node_id = node_id.to_string();
	let positive: Vec<&'a str> = view.wires.iter().filter(|wire| (wire.source_node_id == node_id || wire.target_node_id == node_id) && inputs.has_both_ends(wire, "DC+")).map(|wire| far_node_id(wire, &node_id)).collect();
	positive.into_iter()
}

/// What can be said from the positive side about a jumper between two bars, starting from the nodes along its return.
struct PositiveFuse<'a> {
	fuse: Option<&'a DiagramNode>,
	rating: f64,
	/// Nothing but that one fuse connects what's on the positive to the rest of the system.
	is_only_way: bool,
}

fn positive_fuse_of_return<'a>(along_return: &[&'a str], inputs: &DesignInputs<'_, 'a>) -> PositiveFuse<'a> {
	let view = inputs.view;
	let mut found: Vec<&'a str> = Vec::new();
	let mut to_visit: VecDeque<&'a str> = VecDeque::new();
	for node_id in along_return {
		for far in dc_positive_neighbours(node_id, inputs) {
			if !found.contains(&far) {
				found.push(far);
				to_visit.push_back(far);
			}
		}
	}
	while let Some(node_id) = to_visit.pop_front() {
		if let Some(node) = find_node(view, node_id)
			&& passes_positive_on(node)
		{
			for far in dc_positive_neighbours(node_id, inputs) {
				if !found.contains(&far) {
					found.push(far);
					to_visit.push_back(far);
				}
			}
			if found.len() > MOST_NODES_ON_POSITIVE {
				break;
			}
		}
	}
	let mut fuse: Option<&DiagramNode> = None;
	let mut rating = 0.0;
	let mut fuses_to_outside = 0usize;
	for node_id in &found {
		let Some(node) = find_node(view, node_id).filter(|node| has_inline_protection(node)) else { continue };
		let Some(amps) = own_rating(node) else { continue };
		if dc_positive_neighbours(node_id, inputs).any(|far| !found.contains(&far) && !along_return.contains(&far)) {
			fuses_to_outside += 1;
		}
		if fuse.is_none() || amps > rating {
			fuse = Some(node);
			rating = amps;
		}
	}
	let closed = || found.iter().filter_map(|node_id| find_node(view, node_id).map(|node| (node_id, node))).filter(|(_, node)| !has_inline_protection(node)).all(|(node_id, _)| dc_positive_neighbours(node_id, inputs).all(|far| found.contains(&far)));
	let is_only_way = fuse.is_some() && fuses_to_outside <= 1 && closed();
	PositiveFuse { fuse, rating, is_only_way }
}

/// Which end of a jumper between bars faces away from the batteries: the side that doesn't reach one, or else the lesser.
fn jumper_load_side<'a>(wire: &Wire, source: &'a DiagramNode, target: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>, voltage: f64) -> (&'a DiagramNode, Demand) {
	let figures = inputs.figures();
	let source_side = return_side_demand(source, &wire.id, inputs.view, &figures, voltage);
	let target_side = return_side_demand(target, &wire.id, inputs.view, &figures, voltage);
	let netlist = inputs.netlist;
	let located = netlist.node_position(&source.id).zip(netlist.node_position(&target.id)).zip(netlist.wire_position(&wire.id));
	let reaches = located.map(|((source, target), wire)| (reaches_battery_on_return(inputs, source, wire), reaches_battery_on_return(inputs, target, wire)));
	let use_source = match reaches {
		Some((false, true)) => true,
		Some((true, false)) => false,
		_ => larger_side(&source_side) <= larger_side(&target_side),
	};
	if use_source { (source, source_side) } else { (target, target_side) }
}

fn reaches_battery_on_return(inputs: &DesignInputs<'_, '_>, node: usize, wire: usize) -> bool {
	let netlist = inputs.netlist;
	if is_battery(&netlist.nodes[node]) {
		return true;
	}
	let options = WalkOptions { port_type: Some("DC-"), respect_switches: true, only_power: true, port_type_at_far_end: true, ..WalkOptions::default() };
	let walked = walk(netlist, &[WalkStart { node, port_id: None }], &options, &HashSet::from([wire]), &mut |node| carries_return_on(&netlist.nodes[node]), WalkLimits::default());
	walked.reached.iter().any(|reached| is_battery(&netlist.nodes[reached.node]))
}

/// The strongest inline fuse on a battery's positive side, when the battery shares its negative bar with another battery.
fn fuse_of_shared_bar<'a>(battery: &'a DiagramNode, bar: &DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<(Option<&'a DiagramNode>, f64)> {
	let view = inputs.view;
	if !is_negative_bar(bar) && (!key_capabilities(bar).is_busbar || node_capabilities(bar).is_fuse_box) {
		return None;
	}
	let vehicle = inputs.vehicle_batteries();
	let house_batteries = view.wires.iter().filter(|wire| wire.source_node_id == bar.id || wire.target_node_id == bar.id).filter(|wire| find_node(view, far_node_id(wire, &bar.id)).is_some_and(|far| is_battery(far) && !key_capabilities(far).is_starter_battery && !vehicle.contains(far.id.as_str()))).count();
	if house_batteries <= 1 {
		return None;
	}
	let mut seen: BTreeSet<&str> = BTreeSet::from([battery.id.as_str()]);
	let mut to_visit: VecDeque<&str> = VecDeque::new();
	for far in dc_positive_neighbours(&battery.id, inputs) {
		if seen.insert(far) {
			to_visit.push_back(far);
		}
	}
	let (mut fuse, mut rating) = (None, 0.0);
	while let Some(node_id) = to_visit.pop_front() {
		let Some(node) = find_node(view, node_id) else { continue };
		if has_inline_protection(node) {
			if let Some(amps) = own_rating(node)
				&& (fuse.is_none() || amps > rating)
			{
				fuse = Some(node);
				rating = amps;
			}
			continue;
		}
		if !passes_positive_on(node) {
			continue;
		}
		for far in dc_positive_neighbours(node_id, inputs) {
			if seen.insert(far) {
				to_visit.push_back(far);
			}
		}
		if seen.len() > MOST_NODES_ON_POSITIVE {
			break;
		}
	}
	Some((fuse, rating))
}

/// The most the protected wires leaving a battery on DC+ are rated for.
fn strongest_positive_feed(battery: &DiagramNode, inputs: &DesignInputs<'_, '_>) -> Option<f64> {
	let view = inputs.view;
	let mut strongest: Option<f64> = None;
	for wire in powered_wires_at(inputs.netlist, &battery.id) {
		let wire = &view.wires[wire];
		if !inputs.has_both_ends(wire, "DC+") {
			continue;
		}
		if let Some(rating) = wire_protection(wire, view).rating {
			strongest = Some(strongest.map_or(rating, |strongest: f64| strongest.max(rating)));
		}
	}
	strongest
}

/// The lines that say which devices a figure came from, each side divided among the legs.
fn lines_of(demand: &Demand, per_leg_sources: f64, per_leg_loads: f64, inputs: &DesignInputs<'_, '_>) -> String {
	let buffers = &inputs.buffers;
	let mut lines = Vec::new();
	if let Some(labels) = labels_of_kind(demand, DemandKind::Source) {
		lines.push(format!("Sources: {labels} = {}A × {} = {}A", rounded(demand.sources), to_fixed(buffers.continuous, 2), rounded(per_leg_sources)));
	}
	if let Some(labels) = labels_of_kind(demand, DemandKind::Load) {
		lines.push(format!("Loads: {labels} = {}A × {} = {}A", rounded(demand.loads), to_fixed(buffers.non_continuous, 2), rounded(per_leg_loads)));
	}
	if lines.is_empty() { String::new() } else { format!("\n{}", lines.join("\n")) }
}

/// A DC- return from a battery or between negative bars: as much as what's on it, or the fuse on the positive it mirrors.
pub(super) fn negative_return<'a>(wire: &'a Wire, inputs: &DesignInputs<'_, 'a>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let source = find_node(view, &wire.source_node_id);
	let target = find_node(view, &wire.target_node_id);
	let battery_near = source.filter(|node| is_battery(node)).or(target.filter(|node| is_battery(node))).or_else(|| battery_along_return(wire, inputs));
	let voltage = inputs.system_voltage();
	let buffers = &inputs.buffers;
	let jumper = source.zip(target).filter(|(source, target)| is_bar(source) && is_bar(target));

	let demand: Demand;
	let mut fuse: Option<&DiagramNode> = None;
	let mut rating = 0.0;
	let mut must_mirror = false;
	let mut shares_bar = false;
	let battery_end = source.filter(|node| is_battery(node)).or(target.filter(|node| is_battery(node)));
	let mut legs = 1.0;
	if let Some((source, target)) = jumper {
		let (side, on_side) = jumper_load_side(wire, source, target, inputs, voltage);
		demand = on_side;
		let along_return = ids_along_return(side, &wire.id, inputs.netlist);
		if !along_return.is_empty() {
			let found = positive_fuse_of_return(&along_return, inputs);
			fuse = found.fuse;
			rating = found.rating;
			must_mirror = found.is_only_way;
		}
	} else {
		demand = battery_near.or(source).map_or_else(Demand::default, |node| inputs.demand_at(node, voltage, None));
		if let Some(battery) = battery_end {
			let other = if source.is_some_and(|node| node.id == battery.id) { target } else { source };
			if let Some(bar) = other
				&& let Some((found, amps)) = fuse_of_shared_bar(battery, bar, inputs)
			{
				fuse = found;
				rating = amps;
				shares_bar = true;
			}
		}
		let conductors = inputs.parallel_conductors(wire);
		if conductors >= 2 {
			legs = f64::from(if buffers.parallel_legs_n_minus_one { conductors - 1 } else { conductors });
		}
	}
	let shared = legs > 1.0 || shares_bar;
	let per_leg_sources = demand.sources * buffers.continuous / legs;
	let per_leg_loads = demand.loads * buffers.non_continuous / legs;
	let mut largest = per_leg_sources.max(per_leg_loads);
	let mut mirrors = false;
	let fuse_figure = (rating * MIRROR_FUSE_MARGIN).ceil();
	if fuse.is_some() && !shared && (fuse_figure > largest || must_mirror) {
		mirrors = true;
		largest = fuse_figure;
	}
	if largest <= 0.0 {
		return None;
	}
	let lines = lines_of(&demand, per_leg_sources, per_leg_loads, inputs);
	let current_a = largest.ceil();
	if mirrors {
		let name = fuse.map_or("fuse", |fuse| node_label(fuse, "fuse"));
		let detail = format!("DC- mirrors DC+ partner: {}A {name} × {} = {}A{lines}", number_to_string(rating), number_to_string(MIRROR_FUSE_MARGIN), number_to_string(fuse_figure));
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: Some(rating), detail, source: CurrentSource::FuseRating });
	}
	let name = if jumper.is_some() { "DC- sub-distribution jumper" } else { "Main negative" };
	let legs_text = if legs > 1.0 { format!(" ÷ {} parallel battery legs", number_to_string(legs)) } else { String::new() };
	let sources_govern = per_leg_sources >= per_leg_loads;
	let buffer = if sources_govern { format!("× {} continuous", to_fixed(buffers.continuous, 2)) } else { format!("× {} non-continuous", to_fixed(buffers.non_continuous, 2)) };
	let detail = format!(
		"{name} ({}V): max({}A sources, {}A loads) = {}A {} ({buffer}{legs_text}){lines}",
		number_to_string(voltage),
		rounded(per_leg_sources),
		rounded(per_leg_loads),
		number_to_string(current_a),
		if sources_govern { "sources" } else { "loads" },
	);
	let fuse_rating = if let Some(battery) = battery_end.filter(|_| shared) {
		strongest_positive_feed(battery, inputs)
	} else {
		battery_near.or_else(|| view.nodes.iter().find(|node| is_battery(node))).and_then(|battery| fuse_after_battery(battery, inputs))
	};
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating, detail, source: CurrentSource::BatteryMain })
}
