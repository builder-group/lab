//! What a cable feeds: following DC+ from a point, adding up what
//! the devices reached draw and supply, and looking through DC-DC converters to what their other side draws.

use std::collections::{BTreeSet, HashMap, HashSet};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::component_checks::is_leisure_battery;
use crate::diagram::{DiagramNode, Port, PortRole};
use crate::diagram_cache::has_port_type;
use crate::jsinterop::{math_round, number_to_string};
use crate::property_registry::concept_number;
use crate::simulation::ratings::{dcdc_volts, is_acdc_charger, is_charge_controller_like, is_dcdc, is_inverter};
use crate::sizing::netlist::{Netlist, is_lynx_power_in};
use crate::sizing::walk::{ExclusiveWires, Walk, WalkLimits, WalkOptions, WalkStart, over_switch_positions, walk};
use crate::spec::{component_spec, model_spec};
use crate::tables::archetypes::Archetype;
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};
use crate::wire_sizing::effective_voltage::dc_side_of_port;

/// Which way an amount in a demand goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DemandKind {
	Load,
	Source,
}

impl DemandKind {
	pub fn as_str(self) -> &'static str {
		match self {
			DemandKind::Load => "load",
			DemandKind::Source => "source",
		}
	}
}

#[derive(Clone, Debug, PartialEq)]
pub struct DemandItem {
	pub kind: DemandKind,
	pub amount: f64,
	pub label: String,
}

/// What's drawn and supplied, with the reasons in the order found.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Demand {
	pub sources: f64,
	pub loads: f64,
	pub items: Vec<DemandItem>,
}

impl Demand {
	pub fn add_load(&mut self, label: String, amount: f64) {
		self.loads += amount;
		self.items.push(DemandItem { kind: DemandKind::Load, amount, label });
	}

	pub fn add_source(&mut self, label: String, amount: f64) {
		self.sources += amount;
		self.items.push(DemandItem { kind: DemandKind::Source, amount, label });
	}

	fn absorb(&mut self, other: Demand) {
		self.loads += other.loads;
		self.sources += other.sources;
		self.items.extend(other.items);
	}
}

/// A demand and the nodes it took in.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct DemandBeyond {
	pub demand: Demand,
	pub touched: BTreeSet<usize>,
}

/// What a device says about itself. `demand::SizingFigures` is the real answer, and a test can supply its own to check a walk
/// without the rest of sizing.
pub trait DeviceFigures {
	/// What it draws or supplies at this voltage, under the sizing options the implementer holds.
	fn current(&self, node: &DiagramNode, voltage: f64, include_surge: bool) -> Option<f64>;
	/// The voltage it declares.
	fn declared_voltage(&self, node: &DiagramNode) -> Option<f64>;
	/// What it charges with as well as what it draws, and how to describe that.
	fn own_charging(&self, netlist: &Netlist<'_>, node: &DiagramNode, voltage: f64) -> Option<(f64, String)>;
}

/// A device's name in a demand's reasons.
pub fn device_label(node: &DiagramNode) -> String {
	let non_empty = |text: &Option<String>| text.as_deref().filter(|text| !text.is_empty()).map(str::to_string);
	non_empty(&node.data.label).or_else(|| non_empty(&node.data.component_id)).unwrap_or_else(|| "device".to_string())
}

fn port_named<'a>(node: &'a DiagramNode, port_id: &str) -> Option<&'a Port> {
	node.ports.iter().find(|port| port.id == port_id)
}

fn is_switch_panel(node: &DiagramNode) -> bool {
	node.archetype_of_component() == Some(Archetype::SwitchPanel)
}

/// Whether a load can run at this voltage: what it declares has to be within 0.7 to 1.4 times it, and a load that doesn't
/// declare one is taken to.
fn runs_at_voltage(figures: &dyn DeviceFigures, node: &DiagramNode, voltage: f64) -> bool {
	let is_positive = |value: &f64| *value > 0.0 && value.is_finite();
	let property = concept_number(&node.data.properties, "DEVICE_VOLTAGE", false, None).filter(is_positive);
	let declared = property.or_else(|| ["dc-input-voltage", "system-voltage"].iter().find_map(|key| crate::simulation::ratings::extra_number(node, key).filter(|value| *value > 0.0))).or_else(|| figures.declared_voltage(node));
	let declared = declared.or_else(|| figures.declared_voltage(node));
	let Some(declared) = declared.filter(is_positive) else { return true };
	let ratio = declared / voltage;
	ratio >= 0.7 && ratio <= 1.4
}

/// Whether a DC-DC converter counts as a source from the side a wire reaches it. Going by voltage if that picks out one side,
/// and then by there being an alternator or similar behind it, and then by the port.
pub fn dcdc_supplies_side(netlist: &Netlist<'_>, node: &DiagramNode, arrival_wire: Option<usize>, voltage: f64) -> bool {
	if voltage > 0.0
		&& let (Some(input), Some(output)) = dcdc_volts(node)
		&& input > 0.0
		&& output > 0.0
	{
		let at_output = (output - voltage).abs() < 0.5;
		if at_output != ((input - voltage).abs() < 0.5) {
			return at_output;
		}
	}
	if reaches_alternator(netlist, node) {
		return true;
	}
	let Some(wire) = arrival_wire else { return false };
	let Some(position) = netlist.node_position(&node.id) else { return false };
	let Some(end) = netlist.own_end(wire, position) else { return false };
	port_named(node, end.port_id).is_some_and(|port| matches!(port.role, Some(PortRole::Out | PortRole::Load | PortRole::Bat)))
}

fn reaches_alternator(netlist: &Netlist<'_>, node: &DiagramNode) -> bool {
	let Some(position) = netlist.node_position(&node.id) else { return false };
	let carries_on = |node: usize| {
		let node = &netlist.nodes[node];
		let capabilities = key_capabilities(node);
		!(capabilities.is_alternator || capabilities.is_starter_battery) && (capabilities.is_busbar || capabilities.is_dc_fuse_or_breaker || capabilities.is_fuse_box || capabilities.is_isolation_switch || is_shunt(node))
	};
	let walked = walk(netlist, &[WalkStart { node: position, port_id: None }], &WalkOptions::default(), &HashSet::new(), &mut |node| carries_on(node), WalkLimits::default());
	walked.reached.iter().any(|reached| {
		let capabilities = key_capabilities(&netlist.nodes[reached.node]);
		capabilities.is_alternator || capabilities.is_starter_battery
	})
}

/// Whether there's a battery-side consumer behind a switch panel or fuse box, which then speaks for what's on it.
pub fn feeds_devices(netlist: &Netlist<'_>, node: &DiagramNode) -> bool {
	let Some(position) = netlist.node_position(&node.id) else { return false };
	let capabilities = key_capabilities(node);
	let edge_filter = move |netlist: &Netlist<'_>, at: usize, wire: usize| -> bool {
		let Some(end) = netlist.own_end(wire, at) else { return true };
		leaves_board_by(&netlist.nodes[at], end.port_id, at == position)
	};
	let options = if capabilities.is_fuse_box || is_switch_panel(node) { WalkOptions { edge_filter: Some(&edge_filter), ..WalkOptions::default() } } else { WalkOptions::default() };
	let walked = walk(netlist, &[WalkStart { node: position, port_id: None }], &options, &HashSet::new(), &mut |node| carries_through_board(&netlist.nodes[node]), WalkLimits::default());
	walked.reached.iter().any(|reached| {
		let node = &netlist.nodes[reached.node];
		let capabilities = key_capabilities(node);
		if capabilities.is_battery || is_leisure_battery(node) || capabilities.is_busbar || is_shunt(node) || capabilities.is_alternator || capabilities.is_starter_battery {
			return false;
		}
		capabilities.is_dc_load || is_inverter(node) || is_dcdc(node) || is_charge_controller_like(node, &capabilities) || is_acdc_charger(node, &capabilities)
	})
}

pub(crate) fn leaves_board_by(node: &DiagramNode, port_id: &str, is_start: bool) -> bool {
	let Some(port) = port_named(node, port_id) else { return true };
	match port.port_type.as_deref() {
		None => true,
		Some("DC+" | "DC-" | "OPEN") => !is_start || !matches!(port.role, Some(PortRole::In | PortRole::Bat)),
		Some(_) => false,
	}
}

fn carries_through_board(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	let stops = capabilities.is_battery
		|| is_leisure_battery(node)
		|| capabilities.is_busbar
		|| is_shunt(node)
		|| capabilities.is_alternator
		|| capabilities.is_starter_battery
		|| capabilities.is_dc_load
		|| is_inverter(node)
		|| is_dcdc(node)
		|| is_charge_controller_like(node, &capabilities)
		|| is_acdc_charger(node, &capabilities);
	!stops && (capabilities.is_dc_fuse_or_breaker || capabilities.is_isolation_switch || capabilities.is_fuse_box || is_switch_panel(node))
}

pub(crate) fn powered_switch_panel(figures: &dyn DeviceFigures, netlist: &Netlist<'_>, node: &DiagramNode, voltage: f64) -> bool {
	is_switch_panel(node) && figures.current(node, voltage, true).is_some_and(|current| current > 0.0) && !feeds_devices(netlist, node)
}

pub(crate) fn wires_at_with_dc_positive_out<'a>(netlist: &Netlist<'a>, node: &DiagramNode) -> Vec<usize> {
	(0..netlist.wires.len())
		.filter(|&wire| {
			let wire_ = &netlist.wires[wire];
			let port_id = if wire_.source_node_id == node.id {
				&wire_.source_port_id
			} else if wire_.target_node_id == node.id {
				&wire_.target_port_id
			} else {
				return false;
			};
			port_named(node, port_id).is_some_and(|port| has_port_type(port, "DC+") && !matches!(port.role, Some(PortRole::In)))
		})
		.collect()
}

pub(crate) const CONVERTER_EFFICIENCY: f64 = 0.87;

fn round_to_tenth(value: f64) -> f64 {
	math_round(value * 10.0) / 10.0
}

/// The current after a DC-DC conversion, limited by what the model takes in.
pub(crate) fn converted_current(node: &DiagramNode, amount: f64, input: f64, output: f64) -> f64 {
	let converted = round_to_tenth(amount * output / (input * CONVERTER_EFFICIENCY));
	let limit = node.data.component_id.as_deref().zip(node.data.model.as_deref()).and_then(|(component, model)| model_spec(component, model)).and_then(|spec| spec.input_limit_a);
	match limit {
		Some(limit) if converted > limit => limit,
		_ => converted,
	}
}

pub(crate) fn add_charging(demand: &mut Demand, figures: &dyn DeviceFigures, netlist: &Netlist<'_>, node: &DiagramNode, name: &str, voltage: f64) {
	if let Some((amount, description)) = figures.own_charging(netlist, node, voltage).filter(|(amount, _)| *amount > 0.0) {
		demand.add_source(format!("{name} ({description})"), amount);
	}
}

pub(crate) fn nonzero(current: Option<f64>) -> Option<f64> {
	current.filter(|&current| current != 0.0)
}

/// A load's powered output, which a walk doesn't leave by.
fn is_out_of_load(figures: &dyn DeviceFigures, netlist: &Netlist<'_>, node: usize, wire: usize, voltage: f64) -> bool {
	let is_out = netlist.own_end(wire, node).and_then(|end| port_named(&netlist.nodes[node], end.port_id)).is_some_and(|port| port.role == Some(PortRole::Out));
	let device = &netlist.nodes[node];
	is_out && key_capabilities(device).is_dc_load && nonzero(figures.current(device, voltage, true)).is_some()
}

fn counts_as_two_way_load(netlist: &Netlist<'_>, node: usize) -> bool {
	netlist.wires_at(node).iter().filter(|&&wire| netlist.carries_power(wire) && netlist.own_end(wire, node).and_then(|end| end.end_type).is_some_and(|end| end.is("DC+"))).count() > 1
}

/// Sizing's options, a voltage and what the caller has already covered, for one look along DC+.
pub struct DemandQuery<'q> {
	pub figures: &'q dyn DeviceFigures,
	pub voltage: f64,
	pub blocked_wires: &'q HashSet<usize>,
	/// Node the walk comes from. Nothing on its side counts.
	pub from: usize,
	/// DC-DC converters already looked through on the way here.
	pub visited: &'q BTreeSet<usize>,
	pub excluded: &'q BTreeSet<usize>,
}

/// Everything `start` feeds along DC+, seen from `from`, where each DC-DC converter met is looked through or counted as it is,
/// by whichever of the ways it's reached gives most.
pub fn demand_beyond(netlist: &Netlist<'_>, start: usize, query: &DemandQuery<'_>) -> DemandBeyond {
	let figures = query.figures;
	let voltage = query.voltage;
	let from = query.from;
	let nodes = netlist.nodes;
	let mut excluded = query.excluded.clone();
	excluded.remove(&start);

	// What's on the near side of `from` isn't downstream, so a walk that started there rules it out.
	let mut away: HashSet<usize> = HashSet::new();
	let from_node = &nodes[from];
	for &wire in netlist.wires_at(from) {
		let own_port = netlist.own_end(wire, from).and_then(|end| port_named(from_node, end.port_id));
		let leaves = own_port.is_some_and(|port| has_port_type(port, "DC+") && port.role == Some(PortRole::In));
		let goes_to_start = netlist.far_end(wire, from).is_some_and(|end| end.node == start);
		if !leaves || goes_to_start {
			away.insert(wire);
		}
	}
	let near_side_options = WalkOptions { port_type: Some("DC+"), only_power: true, port_type_on_port: true, ..WalkOptions::default() };
	let near_side = walk(netlist, &[WalkStart { node: from, port_id: None }], &near_side_options, &away, &mut |node| !is_dcdc(&nodes[node]), WalkLimits::default());
	excluded.extend(near_side.reached.iter().map(|reached| reached.node).filter(|&node| node != start));

	let mut settled: HashSet<usize> = HashSet::new();
	let mut suppressed: BTreeSet<usize> = BTreeSet::new();
	let mut converters: HashMap<usize, DemandBeyond> = HashMap::new();

	let edge_filter = |netlist: &Netlist<'_>, node: usize, wire: usize| -> bool { !is_out_of_load(figures, netlist, node, wire, voltage) };
	let options = WalkOptions { port_type: Some("DC+"), edge_filter: Some(&edge_filter), only_power: true, ..WalkOptions::default() };

	let final_walk: Walk<'_> = loop {
		let mut carry_on = |node: usize| carries_demand_on(figures, netlist, node, from, &excluded, &suppressed, voltage);
		let walked = walk(netlist, &[WalkStart { node: start, port_id: None }], &options, query.blocked_wires, &mut carry_on, WalkLimits::default());
		let is_next_converter = |node: usize| {
			let device = &nodes[node];
			if settled.contains(&node) || node == from || excluded.contains(&node) || suppressed.contains(&node) || !is_dcdc(device) || query.visited.contains(&node) {
				return false;
			}
			let capabilities = key_capabilities(device);
			if capabilities.is_battery || is_leisure_battery(device) || capabilities.is_alternator {
				return false;
			}
			!capabilities.is_dc_load || runs_at_voltage(figures, device, voltage)
		};
		let next = if is_next_converter(start) { Some(start) } else { walked.reached.iter().map(|reached| reached.node).find(|&node| is_next_converter(node)) };
		let Some(converter) = next else { break walked };
		settled.insert(converter);
		let depth = *walked.depth.get(&converter).expect("no entry found for key");

		let mut covered = excluded.clone();
		covered.insert(start);
		covered.insert(converter);
		for reached in &walked.reached {
			if *walked.depth.get(&reached.node).expect("no entry found for key") < depth {
				covered.insert(reached.node);
			}
		}
		covered.extend(suppressed.iter().copied());

		let arrivals: Vec<Option<usize>> = if converter == start { vec![None] } else { walked.arrivals_at(converter).iter().map(|arrival| Some(arrival.wire)).collect() };
		let mut best: Option<DemandBeyond> = None;
		for arrival in arrivals {
			let candidate = converter_demand(netlist, converter, arrival, query, &covered);
			let beats = best.as_ref().is_none_or(|best| !(best.demand.loads + best.demand.sources >= candidate.demand.loads + candidate.demand.sources));
			if beats {
				best = Some(candidate);
			}
		}
		if let Some(best) = best {
			for &node in &best.touched {
				if walked.depth.get(&node).is_none_or(|&reached_at| reached_at > depth) {
					suppressed.insert(node);
				}
			}
			converters.insert(converter, best);
		}
	};

	let mut total = DemandBeyond { demand: Demand::default(), touched: excluded.clone() };
	total.touched.extend(suppressed.iter().copied());
	for node in std::iter::once(start).chain(final_walk.reached.iter().map(|reached| reached.node)) {
		if excluded.contains(&node) || suppressed.contains(&node) {
			continue;
		}
		total.touched.insert(node);
		if node == from {
			continue;
		}
		let device = &nodes[node];
		let capabilities = key_capabilities(device);
		if capabilities.is_battery || is_leisure_battery(device) || capabilities.is_alternator {
			continue;
		}
		if capabilities.is_dc_load && !runs_at_voltage(figures, device, voltage) {
			continue;
		}
		let name = device_label(device);
		if capabilities.is_inverter_charger {
			let mut own = Demand::default();
			if let Some(current) = nonzero(figures.current(device, voltage, true)) {
				own.add_load(name.clone(), current);
			}
			add_charging(&mut own, figures, netlist, device, &name, voltage);
			total.demand.absorb(own);
		} else if is_dcdc(device) {
			if let Some(converter) = converters.remove(&node) {
				total.demand.absorb(converter.demand);
			}
		} else if is_charge_controller_like(device, &capabilities) || is_acdc_charger(device, &capabilities) {
			if let Some(current) = nonzero(figures.current(device, voltage, true)) {
				total.demand.add_source(name, current);
			}
		} else if is_inverter(device) {
			if let Some(current) = nonzero(figures.current(device, voltage, true)) {
				total.demand.add_load(name, current);
			}
		} else if capabilities.is_fuse_box {
			if !feeds_devices(netlist, device)
				&& let Some(current) = nonzero(figures.current(device, voltage, false))
			{
				total.demand.add_load(name, current);
			}
		} else if powered_switch_panel(figures, netlist, device, voltage) || capabilities.is_dc_load {
			if let Some(current) = nonzero(figures.current(device, voltage, true)) {
				total.demand.add_load(name, current);
			}
		}
	}
	total
}

/// Whether a walk adding up demand goes on through a node.
fn carries_demand_on(figures: &dyn DeviceFigures, netlist: &Netlist<'_>, node: usize, from: usize, excluded: &BTreeSet<usize>, suppressed: &BTreeSet<usize>, voltage: f64) -> bool {
	if node == from || excluded.contains(&node) || suppressed.contains(&node) {
		return false;
	}
	let device = &netlist.nodes[node];
	let capabilities = key_capabilities(device);
	if capabilities.is_battery || is_leisure_battery(device) || capabilities.is_alternator {
		return false;
	}
	if capabilities.is_dc_load && !runs_at_voltage(figures, device, voltage) {
		return false;
	}
	if capabilities.is_inverter_charger || is_dcdc(device) || is_charge_controller_like(device, &capabilities) || is_acdc_charger(device, &capabilities) || is_inverter(device) {
		return false;
	}
	if capabilities.is_fuse_box {
		return feeds_devices(netlist, device);
	}
	if powered_switch_panel(figures, netlist, device, voltage) {
		return false;
	}
	if capabilities.is_dc_load {
		return counts_as_two_way_load(netlist, node);
	}
	carries_through(device)
}

/// Inline parts and distribution, which a demand walk or a node's stop test passes through.
fn carries_through(device: &DiagramNode) -> bool {
	let spec = component_spec(device.data.component_id.as_deref().unwrap_or(""));
	key_capabilities(device).is_busbar
		|| spec.distributor.is_some_and(|distributor| distributor.source_side)
		|| is_lynx_power_in(device)
		|| is_shunt(device)
		|| is_sizing_pass_through(device)
		|| spec.protection.is_some_and(|protection| protection.inline == Some(true))
}

fn converter_demand(netlist: &Netlist<'_>, converter: usize, arrival: Option<usize>, query: &DemandQuery<'_>, covered: &BTreeSet<usize>) -> DemandBeyond {
	let figures = query.figures;
	let voltage = query.voltage;
	let device = &netlist.nodes[converter];
	let name = device_label(device);
	let mut demand = Demand::default();
	let mut touched = BTreeSet::new();

	let arrives_on_port = arrival.and_then(|wire| netlist.own_end(wire, converter)).and_then(|end| port_named(device, end.port_id)).is_some_and(|port| port.role == Some(PortRole::In));
	if dcdc_supplies_side(netlist, device, arrival, voltage) {
		if let Some(current) = nonzero(figures.current(device, voltage, true)) {
			demand.add_source(name, current);
		}
		return DemandBeyond { demand, touched };
	}
	let (input, output) = dcdc_volts(device);
	if let (true, Some(input), Some(output)) = (arrives_on_port, input, output)
		&& (input - output).abs() >= 0.5
		&& input > 0.0
		&& output > 0.0
	{
		let mut visited = query.visited.clone();
		visited.insert(converter);
		let mut beyond_covered = covered.clone();
		let mut notes: Vec<String> = Vec::new();
		let mut drawn = 0.0;
		let arrival_id = arrival.map(|wire| netlist.wires[wire].id.as_str());
		for wire in wires_at_with_dc_positive_out(netlist, device) {
			let wire_ = &netlist.wires[wire];
			if arrival_id == Some(wire_.id.as_str()) {
				continue;
			}
			let other_id = if wire_.source_node_id == device.id { &wire_.target_node_id } else { &wire_.source_node_id };
			let Some(other) = netlist.node_position(other_id) else { continue };
			let mut blocked = query.blocked_wires.clone();
			blocked.insert(netlist.wire_position(&wire_.id).expect("a wire"));
			let inner = DemandQuery { figures, voltage: output, blocked_wires: &blocked, from: converter, visited: &visited, excluded: &beyond_covered };
			let beyond = demand_beyond(netlist, other, &inner);
			for item in beyond.demand.items.iter().filter(|item| item.kind == DemandKind::Load) {
				notes.push(format!("{} {}A@{}V", item.label, number_to_string(math_round(item.amount)), number_to_string(output)));
			}
			beyond_covered.extend(beyond.touched.iter().copied());
			touched.extend(beyond.touched.iter().copied());
			drawn += beyond.demand.loads;
		}
		if drawn > 0.0 {
			notes.sort();
			let amount = round_to_tenth(output * drawn / (input * CONVERTER_EFFICIENCY));
			let label = format!("{name} look-through {}V→{}V ({} → {}A@{}V)", number_to_string(input), number_to_string(output), notes.join(" + "), number_to_string(amount), number_to_string(input));
			demand.add_load(label, amount);
			return DemandBeyond { demand, touched };
		}
	}
	if let Some(mut current) = nonzero(figures.current(device, voltage, true)) {
		if arrives_on_port
			&& let (Some(input), Some(output)) = (input, output)
			&& input > 0.0
			&& output > 0.0
		{
			current = converted_current(device, current, input, output);
		}
		demand.add_load(name, current);
	}
	DemandBeyond { demand, touched }
}

/// What a node adds to a sizing walk, and whether the walk goes on through it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct NodeDemand {
	pub demand: Demand,
	pub carries_on: bool,
}

/// What a walk asks each node it reaches, keeping the answers.
pub struct NodeDemands<'q> {
	pub figures: &'q dyn DeviceFigures,
	pub voltage: f64,
	/// The port type the walk follows.
	pub port_type: &'q str,
	answers: HashMap<usize, NodeDemand>,
}

pub(crate) fn fuse_box_own_draw(node: &DiagramNode) -> Option<f64> {
	let component = node.data.component_id.as_deref().unwrap_or("");
	let spec = node.data.model.as_deref().and_then(|model| model_spec(component, model));
	let own_draw = match spec.and_then(|spec| spec.own_draw_a) {
		Some(own_draw) => Some(own_draw),
		None => component_spec(component).distributor.and_then(|distributor| distributor.own_draw_a),
	};
	own_draw.filter(|&own_draw| own_draw > 0.0)
}

impl<'q> NodeDemands<'q> {
	pub fn new(figures: &'q dyn DeviceFigures, voltage: f64, port_type: &'q str) -> NodeDemands<'q> {
		NodeDemands { figures, voltage, port_type, answers: HashMap::new() }
	}

	pub fn of(&mut self, netlist: &Netlist<'_>, node: usize) -> NodeDemand {
		if let Some(answer) = self.answers.get(&node) {
			return answer.clone();
		}
		let answer = self.work_out(netlist, node);
		self.answers.insert(node, answer.clone());
		answer
	}

	fn work_out(&self, netlist: &Netlist<'_>, node: usize) -> NodeDemand {
		let (figures, voltage) = (self.figures, self.voltage);
		let device = &netlist.nodes[node];
		let capabilities = key_capabilities(device);
		let name = device_label(device);
		let current = || nonzero(figures.current(device, voltage, true));
		let mut demand = Demand::default();
		if capabilities.is_inverter_charger {
			if let Some(current) = current() {
				demand.add_load(name.clone(), current);
			}
			add_charging(&mut demand, figures, netlist, device, &name, voltage);
		} else if is_dcdc(device) {
			return NodeDemand { demand: self.converter(netlist, node, name), carries_on: false };
		} else if is_charge_controller_like(device, &capabilities) || is_acdc_charger(device, &capabilities) {
			if let Some(current) = current() {
				demand.add_source(name, current);
			}
		} else if is_inverter(device) {
			if let Some(current) = current() {
				demand.add_load(name, current);
			}
		} else if capabilities.is_fuse_box {
			if let Some(own_draw) = fuse_box_own_draw(device) {
				demand.add_load(format!("{name} (own draw)"), own_draw);
			}
			let feeds = feeds_devices(netlist, device);
			let is_own_fuse_box = node_capabilities(device).is_fuse_box;
			if !(is_own_fuse_box && feeds) {
				let draw = if feeds { current() } else { nonzero(figures.current(device, voltage, false)) };
				if let Some(draw) = draw {
					demand.add_load(name, draw);
				}
				return NodeDemand { demand, carries_on: false };
			}
		} else if powered_switch_panel(figures, netlist, device, voltage) {
			if let Some(current) = current() {
				demand.add_load(name, current);
			}
			return NodeDemand { demand, carries_on: false };
		} else if capabilities.is_dc_load {
			if !runs_at_voltage(figures, device, voltage) {
				return NodeDemand { demand, carries_on: false };
			}
			if let Some(current) = current() {
				demand.add_load(name, current);
			}
		}
		let carries_on = self.goes_on_through(netlist, node);
		NodeDemand { demand, carries_on }
	}

	fn goes_on_through(&self, netlist: &Netlist<'_>, node: usize) -> bool {
		let device = &netlist.nodes[node];
		let capabilities = key_capabilities(device);
		let feeds_as_board = node_capabilities(device).is_fuse_box && feeds_devices(netlist, device);
		if carries_through(device) || feeds_as_board {
			return true;
		}
		if !capabilities.is_dc_load {
			return false;
		}
		let on_followed_type = |wire: &&usize| netlist.carries_power(**wire) && netlist.own_end(**wire, node).and_then(|end| end.end_type).and_then(|end| end.port_type).is_some_and(|port_type| port_type == self.port_type);
		netlist.wires_at(node).iter().filter(on_followed_type).count() > 1
	}

	fn converter(&self, netlist: &Netlist<'_>, node: usize, name: String) -> Demand {
		let (figures, voltage) = (self.figures, self.voltage);
		let device = &netlist.nodes[node];
		let mut demand = Demand::default();
		let current = || nonzero(figures.current(device, voltage, true));
		if dcdc_supplies_side(netlist, device, None, voltage) {
			if let Some(current) = current() {
				demand.add_source(name, current);
			}
			return demand;
		}
		if let (Some(input), Some(output)) = dcdc_volts(device)
			&& input > 0.0
			&& output > 0.0
			&& (input - output).abs() >= 0.5
		{
			let mut drawn = 0.0;
			let mut notes: Vec<String> = Vec::new();
			for wire in wires_at_with_dc_positive_out(netlist, device) {
				let wire_ = &netlist.wires[wire];
				let other_id = if wire_.source_node_id == device.id { &wire_.target_node_id } else { &wire_.source_node_id };
				let Some(other) = netlist.node_position(other_id) else { continue };
				let blocked = HashSet::from([netlist.wire_position(&wire_.id).expect("a wire")]);
				let visited = BTreeSet::from([node]);
				let excluded = BTreeSet::new();
				let query = DemandQuery { figures, voltage: output, blocked_wires: &blocked, from: node, visited: &visited, excluded: &excluded };
				let beyond = demand_beyond(netlist, other, &query);
				for item in beyond.demand.items.iter().filter(|item| item.kind == DemandKind::Load) {
					notes.push(format!("{} {}A@{}V", item.label, number_to_string(math_round(item.amount)), number_to_string(output)));
				}
				drawn += beyond.demand.loads;
			}
			if drawn > 0.0 {
				notes.sort();
				let amount = round_to_tenth(output * drawn / (input * CONVERTER_EFFICIENCY));
				let label = if notes.is_empty() {
					format!("{name} look-through {}V→{}V: {}A@{}V", number_to_string(input), number_to_string(output), number_to_string(amount), number_to_string(input))
				} else {
					format!("{name} look-through {}V→{}V ({} → {}A@{}V)", number_to_string(input), number_to_string(output), notes.join(" + "), number_to_string(amount), number_to_string(input))
				};
				demand.add_load(label, amount);
				return demand;
			}
		}
		if let Some(current) = current() {
			demand.add_load(name, current);
		}
		demand
	}
}

/// Whether a node holds back whatever is behind it from a walk adding up what it feeds: a fuse box with nothing of its own to feed,
/// or a switch panel that's a load itself.
fn stops_node_walk(figures: &dyn DeviceFigures, netlist: &Netlist<'_>, node: usize, voltage: f64) -> bool {
	let device = &netlist.nodes[node];
	let capabilities = key_capabilities(device);
	if is_inverter(device) && !capabilities.is_inverter_charger {
		return false;
	}
	if capabilities.is_fuse_box {
		return !feeds_devices(netlist, device);
	}
	powered_switch_panel(figures, netlist, device, voltage)
}

/// Whether a walk adding up what a node feeds may leave it by this wire. A load with a current of its own doesn't feed on through
/// its output, unless it's a powered switch panel.
fn may_leave_node(figures: &dyn DeviceFigures, netlist: &Netlist<'_>, node: usize, wire: usize, voltage: f64) -> bool {
	let device = &netlist.nodes[node];
	let is_out = netlist.own_end(wire, node).and_then(|end| port_named(device, end.port_id)).is_some_and(|port| port.role == Some(PortRole::Out));
	if !is_out {
		return true;
	}
	let capabilities = key_capabilities(device);
	if (is_inverter(device) && !capabilities.is_inverter_charger) || capabilities.is_fuse_box || !capabilities.is_dc_load || nonzero(figures.current(device, voltage, true)).is_none() {
		return true;
	}
	powered_switch_panel(figures, netlist, device, voltage)
}

/// The most current any wire from a converter's near side has at its port: how much, and whether that port is its output.
fn current_at_arrival_ports(netlist: &Netlist<'_>, node: usize, arrival_port: Option<&str>, near_side: &BTreeSet<String>, rated: f64) -> Option<(bool, f64)> {
	let device = &netlist.nodes[node];
	let mut found: Option<(bool, f64)> = None;
	for &wire in netlist.wires_at(node) {
		if !netlist.carries_power(wire) {
			continue;
		}
		let wire_ = &netlist.wires[wire];
		let (far, own_port) = if wire_.source_node_id == device.id { (&wire_.target_node_id, &wire_.source_port_id) } else { (&wire_.source_node_id, &wire_.target_port_id) };
		if !near_side.contains(far.as_str()) && arrival_port != Some(own_port.as_str()) {
			continue;
		}
		let Some(is_output) = dc_side_of_port(device, port_named(device, own_port)) else { continue };
		let amps = if is_output {
			rated
		} else {
			let (Some(input), Some(output)) = dcdc_volts(device) else { continue };
			if !(input > 0.0 && output > 0.0) {
				continue;
			}
			converted_current(device, rated, input, output)
		};
		if found.is_none_or(|(_, most)| most < amps) {
			found = Some((is_output, amps));
		}
	}
	found
}

/// What a converter comes to for one way it's reached.
fn converter_by_arrival(netlist: &Netlist<'_>, node: usize, arrival_port: Option<&str>, near_side: &BTreeSet<String>, name: &str, figures: &dyn DeviceFigures, voltage: f64) -> Demand {
	let device = &netlist.nodes[node];
	let mut demand = Demand::default();
	let Some(rated) = nonzero(figures.current(device, voltage, true)) else { return demand };
	let found = current_at_arrival_ports(netlist, node, arrival_port, near_side, rated);
	if dcdc_supplies_side(netlist, device, None, voltage) {
		match found {
			Some((_, most)) if most > rated => demand.add_source(format!("{name} ({}A out → {}A in)", number_to_string(rated), number_to_string(most)), most),
			_ => demand.add_source(name.to_string(), rated),
		}
		return demand;
	}
	match dcdc_volts(device) {
		(Some(input), Some(output)) if input > 0.0 && output > 0.0 => {
			let converted = converted_current(device, rated, input, output);
			let (amount, note) = match found {
				Some((true, most)) if converted < most => (most, format!("{}A on its {}V output", number_to_string(most), number_to_string(output))),
				_ => (converted, format!("{}A out → {}A in", number_to_string(rated), number_to_string(converted))),
			};
			demand.add_load(format!("{name} ({}V→{}V, {note})", number_to_string(input), number_to_string(output)), amount);
		}
		_ => demand.add_load(name.to_string(), rated),
	}
	demand
}

/// What one node adds to the total. `looked_through` is a converter's look-through, where it has one.
fn node_total(netlist: &Netlist<'_>, node: usize, arrival_ports: &[Option<&str>], near_side: &BTreeSet<String>, looked_through: Option<&Demand>, figures: &dyn DeviceFigures, voltage: f64) -> Demand {
	let device = &netlist.nodes[node];
	let capabilities = key_capabilities(device);
	let name = device_label(device);
	let current = |include_surge: bool| nonzero(figures.current(device, voltage, include_surge));
	let mut demand = Demand::default();
	if capabilities.is_inverter_charger {
		if let Some(current) = current(true) {
			demand.add_load(name.clone(), current);
		}
		add_charging(&mut demand, figures, netlist, device, &name, voltage);
	} else if is_dcdc(device) {
		if let Some(looked_through) = looked_through {
			demand.absorb(looked_through.clone());
		} else {
			// The way it's reached that comes to most, the first of equals.
			let best = arrival_ports.iter().map(|port| converter_by_arrival(netlist, node, *port, near_side, &name, figures, voltage)).reduce(|best, next| if best.sources + best.loads >= next.sources + next.loads { best } else { next });
			if let Some(best) = best {
				demand.absorb(best);
			}
		}
	} else if (is_charge_controller_like(device, &capabilities) || is_acdc_charger(device, &capabilities))
		&& let Some(current) = current(true)
	{
		demand.add_source(name.clone(), current);
	}
	let draw = if is_inverter(device) && !capabilities.is_inverter_charger {
		current(true)
	} else if capabilities.is_fuse_box {
		if let Some(own_draw) = fuse_box_own_draw(device) {
			demand.add_load(format!("{name} (own draw)"), own_draw);
		}
		if feeds_devices(netlist, device) { None } else { current(false) }
	} else if powered_switch_panel(figures, netlist, device, voltage) || capabilities.is_dc_load {
		current(true)
	} else {
		None
	};
	if let Some(draw) = draw {
		demand.add_load(name, draw);
	}
	demand
}

/// A converter's far side seen through it, if it changes the voltage and anything's drawn there, with what that covers.
fn look_through_converter(netlist: &Netlist<'_>, converter: usize, near_side: &BTreeSet<String>, figures: &dyn DeviceFigures, voltage: f64) -> (Option<Demand>, BTreeSet<String>) {
	let device = &netlist.nodes[converter];
	let mut touched = BTreeSet::new();
	if dcdc_supplies_side(netlist, device, None, voltage) {
		return (None, touched);
	}
	let (Some(input), Some(output)) = dcdc_volts(device) else { return (None, touched) };
	if !(input > 0.0 && output > 0.0 && (input - output).abs() >= 0.5) {
		return (None, touched);
	}
	let name = device_label(device);
	let mut drawn = 0.0;
	let mut notes: Vec<String> = Vec::new();
	for wire in wires_at_with_dc_positive_out(netlist, device) {
		let wire_ = &netlist.wires[wire];
		let far_id = if wire_.source_node_id == device.id { &wire_.target_node_id } else { &wire_.source_node_id };
		let Some(far) = netlist.node_position(far_id) else { continue };
		let excluded: BTreeSet<usize> = near_side.iter().filter(|id| *id != far_id).filter_map(|id| netlist.node_position(id)).collect();
		let blocked = HashSet::from([netlist.wire_position(&wire_.id).expect("a wire")]);
		let visited = BTreeSet::from([converter]);
		let query = DemandQuery { figures, voltage: output, blocked_wires: &blocked, from: converter, visited: &visited, excluded: &excluded };
		let beyond = demand_beyond(netlist, far, &query);
		for item in beyond.demand.items.iter().filter(|item| item.kind == DemandKind::Load) {
			notes.push(format!("{} {}A@{}V", item.label, number_to_string(math_round(item.amount)), number_to_string(output)));
		}
		drawn += beyond.demand.loads;
		for node in beyond.touched {
			let id = &netlist.nodes[node].id;
			if !near_side.contains(id) {
				touched.insert(id.clone());
			}
		}
	}
	if !(drawn > 0.0) {
		return (None, touched);
	}
	notes.sort();
	let amount = round_to_tenth(output * drawn / (input * CONVERTER_EFFICIENCY));
	let label = if notes.is_empty() {
		format!("{name} look-through {}V→{}V: {}A@{}V", number_to_string(input), number_to_string(output), number_to_string(amount), number_to_string(input))
	} else {
		format!("{name} look-through {}V→{}V ({} → {}A@{}V)", number_to_string(input), number_to_string(output), notes.join(" + "), number_to_string(amount), number_to_string(input))
	};
	let mut demand = Demand::default();
	demand.add_load(label, amount);
	(Some(demand), touched)
}

/// What a node feeds along one port type with some wires blocked: a walk out from it, with each voltage-changing converter met
/// looked through, and what that covers left out of what the walk finds.
fn node_walk_total<'a>(netlist: &Netlist<'a>, start: usize, port_type: Option<&str>, figures: &dyn DeviceFigures, voltage: f64, blocked_wires: &HashSet<usize>) -> (Demand, Vec<ExclusiveWires>) {
	let nodes = netlist.nodes;
	let near_options = WalkOptions { port_type: Some("DC+"), respect_switches: true, only_power: true, port_type_on_port: true, ..WalkOptions::default() };
	let near = walk(netlist, &[WalkStart { node: start, port_id: None }], &near_options, blocked_wires, &mut |node| !is_dcdc(&nodes[node]), WalkLimits::default());
	let mut near_side: BTreeSet<String> = BTreeSet::from([nodes[start].id.clone()]);
	near_side.extend(near.reached.iter().map(|reached| nodes[reached.node].id.clone()));
	if stops_node_walk(figures, netlist, start, voltage) {
		return (node_total(netlist, start, &[None], &near_side, None, figures, voltage), Vec::new());
	}
	let edge_filter = |netlist: &Netlist<'_>, node: usize, wire: usize| -> bool { may_leave_node(figures, netlist, node, wire, voltage) };
	let options = WalkOptions { port_type, edge_filter: Some(&edge_filter), respect_switches: true, only_power: true, ..WalkOptions::default() };
	let mut suppressed: BTreeSet<String> = BTreeSet::new();
	let mut settled: HashSet<usize> = HashSet::new();
	let mut looked_through: HashMap<usize, Demand> = HashMap::new();
	let walked = loop {
		let mut carry_on = |node: usize| !stops_node_walk(figures, netlist, node, voltage) && !suppressed.contains(&nodes[node].id);
		let walked = walk(netlist, &[WalkStart { node: start, port_id: None }], &options, blocked_wires, &mut carry_on, WalkLimits::default());
		let is_next = |node: usize| !settled.contains(&node) && is_dcdc(&nodes[node]) && !suppressed.contains(&nodes[node].id);
		let next = if is_next(start) { Some(start) } else { walked.reached.iter().map(|reached| reached.node).find(|&node| is_next(node)) };
		let Some(converter) = next else { break walked };
		settled.insert(converter);
		let (demand, touched) = look_through_converter(netlist, converter, &near_side, figures, voltage);
		let depth = *walked.depth.get(&converter).expect("no entry found for key");
		for id in touched {
			let reached_at = netlist.node_position(&id).and_then(|node| walked.depth.get(&node));
			if reached_at.is_none_or(|reached_at| *reached_at > depth) {
				suppressed.insert(id);
			}
		}
		if let Some(demand) = demand {
			looked_through.insert(converter, demand);
		}
	};
	let mut total = node_total(netlist, start, &[None], &near_side, looked_through.get(&start), figures, voltage);
	for reached in &walked.reached {
		if suppressed.contains(&nodes[reached.node].id) {
			continue;
		}
		let arrival_ports: Vec<Option<&str>> = reached.arrivals.iter().map(|arrival| Some(arrival.port_id)).collect();
		total.absorb(node_total(netlist, reached.node, &arrival_ports, &near_side, looked_through.get(&reached.node), figures, voltage));
	}
	(total, walked.exclusive)
}

/// The largest figures of any position of a switch, with the items of whichever position gave the larger of them.
fn worst_position(answers: Vec<Demand>) -> Demand {
	let first_largest = |of: fn(&Demand) -> f64| {
		let mut best = 0;
		for (position, answer) in answers.iter().enumerate() {
			if of(answer) > of(&answers[best]) {
				best = position;
			}
		}
		best
	};
	let most_loads = first_largest(|answer| answer.loads);
	let most_sources = first_largest(|answer| answer.sources);
	let (loads, sources) = (answers[most_loads].loads, answers[most_sources].sources);
	let chosen = if loads >= sources { most_loads } else { most_sources };
	Demand { loads, sources, items: answers[chosen].items.clone() }
}

/// What a node feeds along one port type, or any if none is given, taking each switch at its worst position.
pub fn demand_at_node(netlist: &Netlist<'_>, node: usize, port_type: Option<&str>, figures: &dyn DeviceFigures, voltage: f64) -> Demand {
	const MOST_POSITIONS: usize = 64;
	let mut explore = |blocked: &HashSet<usize>| node_walk_total(netlist, node, port_type, figures, voltage, blocked);
	over_switch_positions(&HashSet::new(), MOST_POSITIONS, &mut explore, &worst_position)
}
