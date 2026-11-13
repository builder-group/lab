//! How much current a wire has to carry, which decides its size. `design_current` tries each kind of wire in turn, in the order
//! below, and the first that recognises the wire settles it.

pub mod battery_links;
pub mod battery_main;
pub mod battery_returns;
pub mod conductors;
pub mod dc_negative;
pub mod ground;
pub mod lynx;
pub mod pv_backfeed;
pub mod pass_through;
pub mod pv_wire;
pub mod return_feed;
pub mod split_charge;
pub mod feeds;

use std::cell::RefCell;
use std::collections::{BTreeSet, VecDeque};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Port, PortRole, Wire};
use crate::diagram_cache::{DiagramView, has_port_type, view_cache};
use crate::jsinterop::{math_round, number_to_string, to_fixed};
use crate::simulation::protection::slot_rating;
use crate::simulation::ratings::is_inverter;
use crate::sizing::cable_demand::{Demand, DemandKind, DeviceFigures, NodeDemands, demand_at_node};
use crate::component_checks;
use crate::sizing::demand::SizingFigures;
use crate::sizing::netlist::{EndType, Netlist, dc_polarity, is_lynx_power_in, raw_wire_ends, wire_ends, wire_protection};
use crate::validation::facts::starting_current;
use crate::vehicle_side::vehicle_batteries;
use crate::wire_sizing::SizingBuffers;
use crate::wire_sizing::cable::CurrentSource;
use crate::tables::conductor_types::{self, Polarity};
use crate::tables::port_types;
use crate::wire_sizing::ac_demand::{is_ac_ground_point, is_ac_wire};
use crate::wire_sizing::effective_voltage::effective_voltage;
use crate::sizing::trace::inline_protection_beyond;
use crate::sizing::walk::{WalkLimits, WalkOptions, WalkStart, walk};
use crate::spec::component_spec;
use crate::switch_topology::{is_earth, lane, port_terminals, topology_of};
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};

/// A switch's port, and what it joins to in each position.
#[derive(Clone, Debug, PartialEq)]
pub struct SelectorReach {
	/// The role of the port's terminal.
	pub role: String,
	pub positions: Vec<PositionReach>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PositionReach {
	pub label: String,
	/// The other ports joined to it in this position, by id, with their terminal's role. In port id order.
	pub ports: Vec<(String, String)>,
}

/// What each position of a switch joins a port to, on the port's own lane. Earth ports and ports the switch's terminals don't
/// name have none.
pub fn selector_reach(node: &DiagramNode, port_id: &str) -> Option<SelectorReach> {
	let topology = topology_of(node)?;
	let port = node.ports.iter().find(|port| port.id == port_id)?;
	if is_earth(port) {
		return None;
	}
	let terminals = port_terminals(node, topology);
	let own = *terminals.get(port_id)?;
	let positions = topology
		.positions
		.iter()
		.map(|position| {
			let mut joined: BTreeSet<&str> = BTreeSet::from([own.group.as_str()]);
			// Groups can join each other through a shared terminal, so this goes round until nothing changes.
			loop {
				let mut changed = false;
				for group in &position.joins {
					if group.iter().any(|terminal| joined.contains(terminal.as_str())) {
						for terminal in group {
							changed |= joined.insert(terminal);
						}
					}
				}
				if !changed {
					break;
				}
			}
			let ports = terminals
				.iter()
				.filter(|(other_port, terminal)| other_port.as_str() != port_id && lane(terminal) == lane(own) && joined.contains(terminal.group.as_str()))
				.map(|(other_port, terminal)| (other_port.clone(), terminal.role.clone()))
				.collect();
			PositionReach { label: position.label.clone(), ports }
		})
		.collect();
	Some(SelectorReach { role: own.role.clone(), positions })
}

/// A port's role and ordinal, by which a device's feeds are told apart.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PortClass {
	pub role: PortRole,
	pub ordinal: Option<i64>,
}

/// A port's class, if it's there and has a role. An ordinal is cut to a whole number, saturating.
pub fn port_class(node: &DiagramNode, port_id: &str) -> Option<PortClass> {
	let port = node.ports.iter().find(|port| port.id == port_id)?;
	Some(PortClass { role: port.role?, ordinal: port.ordinal.map(|ordinal| ordinal as i64) })
}

/// A fuse or breaker that protects a device's feed.
#[derive(Clone, Debug, PartialEq)]
pub struct FeedProtection {
	pub rating_amps: f64,
	pub label: String,
}

pub(crate) fn has_dc_positive_end(nodes: &[DiagramNode], wire: &Wire) -> bool {
	let (source, target) = wire_ends(nodes, wire);
	source.is_some_and(|end| end.is("DC+")) || target.is_some_and(|end| end.is("DC+"))
}

pub(crate) fn is_source_side_distributor(node: &DiagramNode) -> bool {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor.is_some_and(|distributor| distributor.source_side)
}

pub(crate) fn has_inline_protection(node: &DiagramNode) -> bool {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).protection.is_some_and(|protection| protection.inline == Some(true))
}

/// The end of a wire away from a node. A wire that doesn't touch the node gives its source.
pub(crate) fn far_node_id<'w>(wire: &'w Wire, node_id: &str) -> &'w str {
	if wire.source_node_id == node_id { &wire.target_node_id } else { &wire.source_node_id }
}

pub(crate) fn own_port_id<'w>(wire: &'w Wire, node_id: &str) -> &'w str {
	if wire.source_node_id == node_id { &wire.source_port_id } else { &wire.target_port_id }
}

pub(crate) fn powered_wires_at<'n>(netlist: &'n Netlist<'_>, node_id: &str) -> Vec<usize> {
	netlist.node_position(node_id).map_or_else(Vec::new, |node| netlist.wires_at(node).iter().copied().filter(|&wire| netlist.carries_power(wire)).collect())
}

/// What protects one of a device's feeds: the distributor it's fed from, through nothing but pass-through parts and busbars, or
/// failing that an inline fuse.
fn feed_protection(netlist: &Netlist<'_>, device: &DiagramNode, feed: &Wire) -> Option<FeedProtection> {
	const MOST_NODES: usize = 10;
	let view = netlist.view();
	let mut seen_nodes: BTreeSet<&str> = BTreeSet::from([device.id.as_str()]);
	let mut seen_wires: BTreeSet<&str> = BTreeSet::from([feed.id.as_str()]);
	let mut to_visit: VecDeque<&str> = VecDeque::from([far_node_id(feed, &device.id)]);
	let mut distributor = None;
	while let Some(node_id) = to_visit.pop_front() {
		if !seen_nodes.insert(node_id) {
			continue;
		}
		let Some(node) = view_cache::first_node(view.nodes, node_id) else { continue };
		if is_source_side_distributor(node) {
			distributor = Some(node);
			break;
		}
		let capabilities = key_capabilities(node);
		if capabilities.is_battery || has_inline_protection(node) || !(is_sizing_pass_through(node) || capabilities.is_busbar) {
			continue;
		}
		for wire in powered_wires_at(netlist, node_id) {
			let wire = &view.wires[wire];
			if !seen_wires.insert(&wire.id) || !has_dc_positive_end(view.nodes, wire) {
				continue;
			}
			let next = far_node_id(wire, node_id);
			if !seen_nodes.contains(next) {
				to_visit.push_back(next);
			}
		}
		if seen_nodes.len() > MOST_NODES {
			break;
		}
	}
	if let Some(distributor) = distributor
		&& let Some(rating_amps) = slot_rating(distributor, &device.id, view.nodes)
	{
		let name = distributor.data.label.as_deref().filter(|label| !label.is_empty()).unwrap_or("distributor");
		return Some(FeedProtection { rating_amps, label: format!("{name} fuse") });
	}
	inline_protection_beyond(feed, &device.id, view).map(|found| FeedProtection { rating_amps: found.rating_amps, label: found.label.to_string() })
}

/// The highest rating, and of equals the first label in order.
fn strongest(found: impl Iterator<Item = FeedProtection>) -> Option<FeedProtection> {
	found.reduce(|best, next| if next.rating_amps > best.rating_amps || (next.rating_amps == best.rating_amps && next.label < best.label) { next } else { best })
}

/// The protection on a device's DC+ feeds, preferring feeds on ports of the class given.
pub fn device_feed_protection(device: &DiagramNode, class: Option<PortClass>, view: DiagramView<'_>) -> Option<FeedProtection> {
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	let feeds: Vec<&Wire> = powered_wires_at(netlist, &device.id).into_iter().map(|wire| &view.wires[wire]).filter(|wire| has_dc_positive_end(view.nodes, wire)).collect();
	let protection_of = |wire: &&Wire| feed_protection(netlist, device, wire);
	if class.is_some()
		&& let Some(found) = strongest(feeds.iter().filter(|wire| port_class(device, own_port_id(wire, &device.id)) == class).filter_map(protection_of))
	{
		return Some(found);
	}
	strongest(feeds.iter().filter_map(protection_of))
}

/// What a branch cable has to carry.
#[derive(Clone, Debug, PartialEq)]
pub struct BranchCurrent {
	pub current_a: f64,
	pub voltage: f64,
	/// How it was worked out, one line each, the first the summary.
	pub detail: String,
}

/// The multipliers for current that runs for a long time and for current that doesn't.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BranchBuffers {
	pub continuous: f64,
	pub non_continuous: f64,
}

/// A device's outlet on a fuse box, which counts as the far end of a branch.
fn is_fuse_box_outlet(node: &DiagramNode, port_id: &str) -> bool {
	node_capabilities(node).is_fuse_box && node.ports.iter().find(|port| port.id == port_id).is_some_and(|port: &Port| port.role == Some(PortRole::Out) && has_port_type(port, "DC+"))
}

fn is_distribution(node: &DiagramNode) -> bool {
	key_capabilities(node).is_busbar || is_source_side_distributor(node) || is_lynx_power_in(node) || is_shunt(node) || is_sizing_pass_through(node)
}

/// Whether a battery can be reached from a node, keeping to wires of this polarity and leaving out this wire. With
/// `outlets_count`, reaching a fuse box's outlet counts as well. Gives up after 60 nodes.
fn reaches_battery(start: &str, polarity: &str, wire: &Wire, view: DiagramView<'_>, netlist: &Netlist<'_>, outlets_count: bool) -> bool {
	const MOST_NODES: usize = 60;
	let mut seen: BTreeSet<&str> = BTreeSet::new();
	let mut to_visit: VecDeque<&str> = VecDeque::from([start]);
	while let Some(node_id) = to_visit.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = view_cache::first_node(view.nodes, node_id) else { continue };
		let capabilities = key_capabilities(node);
		if capabilities.is_battery {
			return true;
		}
		if !(capabilities.is_busbar || is_source_side_distributor(node)) && !(has_inline_protection(node) || is_sizing_pass_through(node) || is_shunt(node) || is_lynx_power_in(node)) {
			continue;
		}
		for other in powered_wires_at(netlist, node_id) {
			let other = &view.wires[other];
			if other.id == wire.id {
				continue;
			}
			let (source, target) = wire_ends(view.nodes, other);
			if !(source.is_some_and(|end| end.is(polarity)) || target.is_some_and(|end| end.is(polarity))) {
				continue;
			}
			let next = far_node_id(other, node_id);
			if outlets_count
				&& let Some(next_node) = view_cache::first_node(view.nodes, next)
				&& is_fuse_box_outlet(next_node, own_port_id(other, next))
			{
				return true;
			}
			if !seen.contains(next) {
				to_visit.push_back(next);
			}
		}
		if seen.len() > MOST_NODES {
			return false;
		}
	}
	false
}

/// Whether going out from a node away from this wire comes to something `is_target` picks out, passing only through what
/// `passes` does. The start node is passed through whatever it is.
fn leads_to(start: &str, polarity: &str, wire: &Wire, view: DiagramView<'_>, is_target: fn(&DiagramNode) -> bool, passes: fn(&DiagramNode) -> bool) -> bool {
	let mut seen: BTreeSet<&str> = BTreeSet::from([start]);
	let mut to_visit: VecDeque<&str> = VecDeque::from([start]);
	while let Some(node_id) = to_visit.pop_front() {
		let Some(node) = view_cache::first_node(view.nodes, node_id) else { continue };
		if node_id != start {
			if is_target(node) {
				return true;
			}
			if !passes(node) {
				continue;
			}
		}
		for other in view.wires {
			if other.id == wire.id || dc_polarity(view.nodes, other) != Some(polarity_str(polarity)) {
				continue;
			}
			let next = if other.source_node_id == node_id {
				other.target_node_id.as_str()
			} else if other.target_node_id == node_id {
				other.source_node_id.as_str()
			} else {
				continue;
			};
			if seen.insert(next) {
				to_visit.push_back(next);
			}
		}
	}
	false
}

fn polarity_str(polarity: &str) -> &'static str {
	if polarity == "DC+" { "DC+" } else { "DC-" }
}

fn is_inverter_like(node: &DiagramNode) -> bool {
	is_inverter(node) || key_capabilities(node).is_inverter_charger
}

fn passes_upstream(node: &DiagramNode) -> bool {
	key_capabilities(node).is_busbar || is_sizing_pass_through(node) || is_shunt(node) || is_lynx_power_in(node)
}

fn passes_towards_inverter(node: &DiagramNode) -> bool {
	is_sizing_pass_through(node) || is_shunt(node)
}

/// The downstream end of a branch cable, if the wire is one: a distribution point at one end at least, with a battery behind
/// exactly one end.
fn branch_start<'a>(wire: &Wire, view: DiagramView<'a>, netlist: &Netlist<'_>, polarity: &'static str) -> Option<&'a DiagramNode> {
	let find = |id: &str| view_cache::first_node(view.nodes, id);
	let source = find(&wire.source_node_id)?;
	let target = find(&wire.target_node_id)?;
	let is_positive = polarity == "DC+";
	let is_busbar = |node: &DiagramNode| key_capabilities(node).is_busbar;
	let is_battery = |node: &DiagramNode| key_capabilities(node).is_battery;
	let is_outlet = |node: &DiagramNode| is_fuse_box_outlet(node, own_port_id(wire, &node.id));

	if !is_distribution(source) && !(is_positive && is_busbar(target) && is_outlet(source)) {
		return None;
	}
	if !is_distribution(target) && !(is_positive && is_busbar(source) && is_outlet(target)) {
		return None;
	}
	let upstream_at = |node: &DiagramNode, other: &DiagramNode, outlets_count: bool| is_battery(node) || (is_positive && is_busbar(other) && is_outlet(node)) || reaches_battery(&node.id, polarity, wire, view, netlist, outlets_count);
	let mut source_up = upstream_at(source, target, false);
	let mut target_up = upstream_at(target, source, false);
	if !source_up && !target_up && is_positive {
		source_up = upstream_at(source, target, true);
		target_up = upstream_at(target, source, true);
	}
	if source_up == target_up {
		return None;
	}
	Some(if source_up { target } else { source })
}

/// The design current of a cable feeding a branch: what's beyond it, as the larger of what its sources and its loads need. Not
/// for a cable with a battery behind both ends or neither, or one that leads back to a source-side distributor or on to an
/// inverter, which are sized by other means.
pub fn branch_current(wire: &Wire, view: DiagramView<'_>, figures: &dyn DeviceFigures, voltage: f64, buffers: BranchBuffers) -> Option<BranchCurrent> {
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	let polarity = dc_polarity(view.nodes, wire)?;
	let start = branch_start(wire, view, netlist, polarity)?;
	if is_source_side_distributor(start) || leads_to(&start.id, polarity, wire, view, is_source_side_distributor, passes_upstream) || is_inverter_like(start) || (is_sizing_pass_through(start) && leads_to(&start.id, polarity, wire, view, is_inverter_like, passes_towards_inverter)) {
		return None;
	}
	let demand = beyond_branch(netlist, start, wire, figures, voltage, polarity);
	summarise(&demand, polarity, voltage, buffers)
}

fn beyond_branch(netlist: &Netlist<'_>, start: &DiagramNode, wire: &Wire, figures: &dyn DeviceFigures, voltage: f64, polarity: &'static str) -> Demand {
	let (Some(start), Some(wire)) = (netlist.node_position(&start.id), netlist.wire_position(&wire.id)) else {
		// Both `size_wire` and `settle` only ask about a wire in the view they ask it in.
		unreachable!("a wire is sized in a view that has it");
	};
	let answers = std::cell::RefCell::new(NodeDemands::new(figures, voltage, polarity));
	let options = WalkOptions { port_type: Some(polarity), only_power: true, ..WalkOptions::default() };
	let blocked = std::collections::HashSet::from([wire]);
	let walked = walk(netlist, &[WalkStart { node: start, port_id: None }], &options, &blocked, &mut |node| answers.borrow_mut().of(netlist, node).carries_on, WalkLimits::default());
	let mut total = Demand::default();
	for reached in &walked.reached {
		let node = answers.borrow_mut().of(netlist, reached.node);
		total.loads += node.demand.loads;
		total.sources += node.demand.sources;
		total.items.extend(node.demand.items);
	}
	total
}

fn labels_of(demand: &Demand, kind: DemandKind) -> Option<String> {
	demand.items.iter().any(|item| item.kind == kind).then(|| demand.items.iter().filter(|item| item.kind == kind).map(|item| format!("{} {}A", item.label, number_to_string(math_round(item.amount)))).collect::<Vec<_>>().join(" + "))
}

fn summarise(demand: &Demand, polarity: &str, voltage: f64, buffers: BranchBuffers) -> Option<BranchCurrent> {
	let rounded = |value: f64| number_to_string(math_round(value));
	let from_sources = buffers.continuous * demand.sources;
	let from_loads = buffers.non_continuous * demand.loads;
	let largest = from_sources.max(from_loads);
	if largest <= 0.0 {
		return None;
	}
	let mut lines: Vec<String> = Vec::new();
	if let Some(labels) = labels_of(demand, DemandKind::Source) {
		lines.push(format!("Sources: {labels} = {}A × {} = {}A", rounded(demand.sources), to_fixed(buffers.continuous, 2), rounded(from_sources)));
	}
	if let Some(labels) = labels_of(demand, DemandKind::Load) {
		lines.push(format!("Loads: {labels} = {}A × {} = {}A", rounded(demand.loads), to_fixed(buffers.non_continuous, 2), rounded(from_loads)));
	}
	let sources_govern = from_loads <= from_sources;
	let buffer = if sources_govern { format!("× {} continuous", to_fixed(buffers.continuous, 2)) } else { format!("× {} non-continuous", to_fixed(buffers.non_continuous, 2)) };
	let current_a = largest.ceil();
	let mut detail = format!(
		"Sub-distribution branch ({polarity}, {}V): downstream max({}A sources, {}A loads) = {}A {} ({buffer})",
		number_to_string(voltage),
		rounded(from_sources),
		rounded(from_loads),
		number_to_string(current_a),
		if sources_govern { "sources" } else { "loads" },
	);
	if !lines.is_empty() {
		detail.push('\n');
		detail.push_str(&lines.join("\n"));
	}
	Some(BranchCurrent { current_a, voltage, detail })
}

/// How much current a wire has to carry, and why.
#[derive(Clone, Debug, PartialEq)]
pub struct DesignCurrent {
	/// `None` when nothing says what the wire carries.
	pub current_a: Option<f64>,
	/// The fuse or breaker the figure answers to, where one was found.
	pub fuse_rating: Option<f64>,
	/// How it was worked out, one line each, the first the summary.
	pub detail: String,
	pub source: CurrentSource,
}

/// What a wire feeding a circuit carries.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CircuitCurrent {
	pub current_a: Option<f64>,
	pub fuse_rating: Option<f64>,
}

/// Wires whose current is being worked out further up the stack, since working out one wire's can need another's. `cycles_met`
/// counts how often that came back to one already in hand.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct InProgress {
	pub wires: BTreeSet<String>,
	pub cycles_met: u32,
}

/// What a feeder's current comes to when it's worked out by the evaluator or by this module again, which each call the other. A
/// test can answer these itself, to check each side of the cycle without the other.
pub trait SizingCycle {
	/// The cached design current of another wire.
	fn design_current_of(&self, wire: &Wire, voltage: f64, is_ground: bool, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>) -> DesignCurrent;
	/// What the evaluator says an AC wire carries, at 90 degrees and a 3% drop.
	fn evaluated_ac_current(&self, wire: &Wire, voltage: f64, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>) -> CircuitCurrent;
}

/// The current to size for a device.
pub(crate) struct DeviceFigure {
	pub running: Option<f64>,
	pub design: f64,
	pub is_start_up: bool,
}

impl DeviceFigure {
	/// `amount` is what's being sized for: the design figure, or that as a converter's other side sees it.
	pub(crate) fn describe(&self, amount: f64) -> String {
		match self.running {
			Some(running) if self.is_start_up && self.design > 0.0 => format!("{}A start-up peak ({}A running)", number_to_string(amount), number_to_string(amount * running / self.design)),
			None if self.is_start_up => format!("{}A start-up peak", number_to_string(amount)),
			_ => format!("{}A", number_to_string(amount)),
		}
	}
}

/// What's fixed for one wire's design current.
pub struct DesignInputs<'q, 'a> {
	pub view: DiagramView<'a>,
	pub netlist: &'q Netlist<'a>,
	/// The voltage of the wire's own circuit, from the evaluator.
	pub voltage: f64,
	/// Whether it's a safety ground, for which the first rules below are meant.
	pub is_ground: bool,
	pub buffers: SizingBuffers,
	pub cycle: &'q dyn SizingCycle,
	pub in_progress: &'q RefCell<InProgress>,
}

impl<'a> DesignInputs<'_, 'a> {
	/// Whether either end of a wire is of this type, as `wire_ends` reads it.
	pub(crate) fn has_end(&self, wire: &Wire, port_type: &str) -> bool {
		let (source, target) = wire_ends(self.netlist.nodes, wire);
		source.is_some_and(|end| end.is(port_type)) || target.is_some_and(|end| end.is(port_type))
	}

	/// Whether both ends of a wire are of this type.
	pub(crate) fn has_both_ends(&self, wire: &Wire, port_type: &str) -> bool {
		let (source, target) = wire_ends(self.netlist.nodes, wire);
		source.is_some_and(|end| end.is(port_type)) && target.is_some_and(|end| end.is(port_type))
	}

	pub(crate) fn system_voltage(&self) -> f64 {
		component_checks::system_voltage(self.view)
	}

	pub(crate) fn vehicle_batteries(&self) -> BTreeSet<String> {
		vehicle_batteries(self.view)
	}

	pub(crate) fn figures(&self) -> SizingFigures {
		SizingFigures { buffers: self.buffers.clone() }
	}

	/// What a node feeds, along one port type or any, taking each switch at its worst position.
	pub(crate) fn demand_at(&self, node: &DiagramNode, voltage: f64, port_type: Option<&'static str>) -> Demand {
		let position = self.netlist.node_position(&node.id).expect("a node of this view");
		demand_at_node(self.netlist, position, port_type, &self.figures(), voltage)
	}

	/// How many conductors a wire shares its current with.
	pub(crate) fn parallel_conductors(&self, wire: &'a Wire) -> u32 {
		conductors::parallel_conductors(wire, self.netlist)
	}

	/// What a device is rated at, with any surge.
	pub(crate) fn figures_current(&self, device: &DiagramNode) -> Option<f64> {
		self.figures().current(device, self.voltage, true)
	}

	/// What a device draws at a voltage, with any surge.
	pub(crate) fn figures_current_at(&self, device: &DiagramNode, voltage: f64) -> Option<f64> {
		self.figures().current(device, voltage, true)
	}

	/// What to size for a device: what it runs at, or what it starts at if it says that's more.
	pub(crate) fn device_figure(&self, device: &DiagramNode, voltage: f64) -> Option<DeviceFigure> {
		let running = self.figures_current_at(device, voltage);
		match (running, starting_current(device)) {
			(Some(running_a), Some(starting)) if starting > running_a => Some(DeviceFigure { running, design: starting, is_start_up: true }),
			(Some(running_a), _) => Some(DeviceFigure { running, design: running_a, is_start_up: false }),
			(None, Some(starting)) => Some(DeviceFigure { running, design: starting, is_start_up: true }),
			(None, None) => None,
		}
	}

	/// What's on a branch cable, with the rating to report beside it.
	pub(crate) fn branch(&self, wire: &Wire, fuse_rating: Option<f64>) -> Option<DesignCurrent> {
		let buffers = BranchBuffers { continuous: self.buffers.continuous, non_continuous: self.buffers.non_continuous };
		let found = branch_current(wire, self.view, &self.figures(), self.voltage, buffers)?;
		Some(DesignCurrent { current_a: Some(found.current_a), fuse_rating, detail: found.detail, source: CurrentSource::UpstreamSum })
	}
}

/// Works out what a wire has to carry.
pub fn design_current<'a>(wire: &'a Wire, inputs: &DesignInputs<'_, 'a>) -> DesignCurrent {
	let protection = wire_protection(wire, inputs.view);
	let rules = || {
		ground::shunt_sense_lead(wire, inputs)
			.or_else(|| lynx::lynx_trunk(wire, inputs))
			.or_else(|| ground::safety_ground(wire, &protection, inputs))
			.or_else(|| battery_links::series_interconnect(wire, inputs))
			.or_else(|| battery_links::parallel_interconnect(wire, inputs))
			.or_else(|| lynx::negative_trunk(wire, inputs))
			.or_else(|| if protection.is_battery_return { None } else { pass_through::pass_through_or_branch(wire, &protection, inputs) })
			.or_else(|| if protection.is_battery_return { battery_returns::starter_return(wire, inputs) } else { None })
			.or_else(|| if protection.is_battery_return { battery_returns::negative_return(wire, inputs) } else { None })
			.or_else(|| if protection.on_pv_side { pv_wire::pv_wire(wire, inputs) } else { None })
			.or_else(|| pv_wire::branch_fuse(wire, inputs))
			.or_else(|| dc_negative::dc_negative(wire, &protection, inputs))
			.or_else(|| dc_negative::inverter_circuit(wire, &protection, inputs))
			.or_else(|| battery_main::battery_main(wire, &protection, inputs))
			.or_else(|| if protection.rating.is_none() { split_charge::charging_through_split(wire, inputs) } else { None })
			.or_else(|| feeds::parallel_branch(wire, &protection, inputs))
			.or_else(|| feeds::sized_for_fuse(&protection, inputs))
			.or_else(|| feeds::feed_to_board(wire, &protection, inputs))
			.or_else(|| feeds::sized_for_protected_device(wire, &protection, inputs))
			.or_else(|| feeds::feed_to_selector(wire, inputs))
			.or_else(|| feeds::total_connected_load(wire, inputs))
			.or_else(|| feeds::dcdc_wire(wire, inputs))
	};
	rules().unwrap_or_else(|| DesignCurrent { current_a: None, fuse_rating: None, detail: "Unable to determine current - no fuse, device rating, or load data".to_string(), source: CurrentSource::Unknown })
}

pub(crate) fn find_node<'a>(view: DiagramView<'a>, node_id: &str) -> Option<&'a DiagramNode> {
	view_cache::first_node(view.nodes, node_id)
}

pub(crate) fn port_named<'n>(node: &'n DiagramNode, port_id: &str) -> Option<&'n Port> {
	node.ports.iter().find(|port| port.id == port_id)
}

pub(crate) fn node_label<'n>(node: &'n DiagramNode, fallback: &'n str) -> &'n str {
	node.data.label.as_deref().filter(|label| !label.is_empty()).unwrap_or(fallback)
}

/// A demand's two sides against the buffers each is sized with.
pub(crate) struct BufferedDemand {
	pub from_sources: f64,
	pub from_loads: f64,
	pub largest: f64,
}

impl BufferedDemand {
	pub(crate) fn of(demand: &Demand, buffers: &SizingBuffers) -> BufferedDemand {
		let from_sources = demand.sources * buffers.continuous;
		let from_loads = demand.loads * buffers.non_continuous;
		BufferedDemand { from_sources, from_loads, largest: from_sources.max(from_loads) }
	}
}

pub(crate) fn rounded(value: f64) -> String {
	number_to_string(math_round(value))
}

/// The lines that say which devices a figure came from: "Sources: ... = ...A × ... = ...A", then loads.
pub(crate) fn contribution_lines(demand: &Demand, buffered: &BufferedDemand, buffers: &SizingBuffers) -> Vec<String> {
	let mut lines = Vec::new();
	if let Some(labels) = labels_of(demand, DemandKind::Source) {
		lines.push(format!("Sources: {labels} = {}A × {} = {}A", rounded(demand.sources), to_fixed(buffers.continuous, 2), rounded(buffered.from_sources)));
	}
	if let Some(labels) = labels_of(demand, DemandKind::Load) {
		lines.push(format!("Loads: {labels} = {}A × {} = {}A", rounded(demand.loads), to_fixed(buffers.non_continuous, 2), rounded(buffered.from_loads)));
	}
	lines
}

/// `reaches_battery`, for the rules in this module's files.
pub(crate) fn reaches_battery_from(start: &str, polarity: &str, wire: &Wire, view: DiagramView<'_>, netlist: &Netlist<'_>, outlets_count: bool) -> bool {
	reaches_battery(start, polarity, wire, view, netlist, outlets_count)
}

pub(crate) fn labels_of_kind(demand: &Demand, kind: DemandKind) -> Option<String> {
	labels_of(demand, kind)
}

/// Whether a wire's two ports are of the same family of conductor and on opposite poles. It may be drawn, but it's no circuit, and
/// a declared conductor doesn't change that.
pub(crate) fn joins_opposite_poles(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> bool {
	let (source, target) = raw_wire_ends(inputs.view.nodes, wire);
	let (Some(source), Some(target)) = (source, target) else { return false };
	let conductor = |end: EndType<'_>| end.port_type.and_then(port_types::find).and_then(|row| row.conductor).and_then(conductor_types::find);
	let (Some(source_conductor), Some(target_conductor)) = (conductor(source), conductor(target)) else { return false };
	let is_pv = |end: EndType<'_>| end.is_either("PV+", "PV-");
	if is_pv(source) != is_pv(target) || source_conductor.family != target_conductor.family {
		return false;
	}
	source_conductor.polarity != Polarity::None && target_conductor.polarity != Polarity::None && source_conductor.polarity != target_conductor.polarity
}

const SHAPE_TYPES: [&str; 6] = ["rect", "circle", "triangle", "line", "text", "area"];

fn is_shape(node: &DiagramNode) -> bool {
	SHAPE_TYPES.contains(&node.node_type.as_deref().unwrap_or(""))
}

/// Whether an end of a wire is a GND port with no AC ground point on either end, so a safety ground on the DC side.
fn is_dc_ground(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> bool {
	let (source, target) = wire_ends(inputs.netlist.nodes, wire);
	if !(source.is_some_and(|end| end.is("GND")) || target.is_some_and(|end| end.is("GND"))) {
		return false;
	}
	let is_ac_point = |node_id: &str| find_node(inputs.view, node_id).is_some_and(is_ac_ground_point);
	!is_ac_point(&wire.source_node_id) && !is_ac_point(&wire.target_node_id)
}

/// What another wire carries, as long as it isn't one already being worked out, with this wire marked as such meanwhile.
pub(crate) fn current_of_other(wire: &Wire, other: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<CircuitCurrent> {
	if inputs.in_progress.borrow().wires.contains(&other.id) {
		inputs.in_progress.borrow_mut().cycles_met += 1;
		return None;
	}
	inputs.in_progress.borrow_mut().wires.insert(wire.id.clone());
	let found = circuit_current(other, inputs.voltage, inputs);
	inputs.in_progress.borrow_mut().wires.remove(&wire.id);
	found.current_a.is_some().then_some(found)
}

/// What a wire feeding a circuit carries: what the evaluator says for AC, and for DC the wire's own design current at its own
/// voltage. Cables that come with a device, and lines between shapes, carry nothing to size for.
pub(crate) fn circuit_current(wire: &Wire, voltage: f64, inputs: &DesignInputs<'_, '_>) -> CircuitCurrent {
	let view = inputs.view;
	if is_ac_wire(view.nodes, wire) {
		return inputs.cycle.evaluated_ac_current(wire, voltage, &inputs.buffers, inputs.in_progress);
	}
	let ends = [find_node(view, &wire.source_node_id), find_node(view, &wire.target_node_id)];
	let has_own_cable = |node: &DiagramNode| node.data.component_id.as_deref().is_some_and(|id| component_spec(id).pre_supplied_cable_mm2.is_some());
	if ends.into_iter().flatten().any(has_own_cable) || ends.into_iter().flatten().any(is_shape) {
		return CircuitCurrent::default();
	}
	let own_voltage = effective_voltage(wire, view, voltage).voltage;
	let found = inputs.cycle.design_current_of(wire, own_voltage, is_dc_ground(wire, inputs), &inputs.buffers, inputs.in_progress);
	CircuitCurrent { current_a: found.current_a, fuse_rating: found.fuse_rating }
}
