//! A walk outwards through the netlist, a round at a time, recording how far each node is and which wires reach it.

use std::collections::{BTreeSet, HashMap, HashSet};

use crate::capabilities::node_capabilities;
use crate::diagram::DiagramNode;
use crate::diagram_cache::has_port_type;
use crate::sizing::netlist::Netlist;
use crate::switch_topology::{independent_throw_groups, ordinals_are_circuits, switch_path_exists, topology_of};

/// Where a walk begins. With no port, every way out of a switch is open.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WalkStart<'a> {
	pub node: usize,
	pub port_id: Option<&'a str>,
}

/// Which wires a walk may leave a node by.
#[derive(Clone, Copy, Default)]
pub struct WalkOptions<'f> {
	/// Only wires whose near end is of this type.
	pub port_type: Option<&'f str>,
	/// Asked of the node being left and the wire.
	pub edge_filter: Option<&'f dyn Fn(&Netlist<'_>, usize, usize) -> bool>,
	pub wire_filter: Option<fn(&Netlist<'_>, usize) -> bool>,
	/// Keep to what a switch's position connects to the port it was entered by, and record its throws in `Walk::exclusive`.
	pub respect_switches: bool,
	pub only_power: bool,
	/// Test `port_type` against the near port itself, rather than what the wire's end counts as.
	pub port_type_on_port: bool,
	/// `port_type` has to hold for what the far end counts as too.
	pub port_type_at_far_end: bool,
}

/// When a walk stops short, and whether its starts count as stops.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WalkLimits {
	/// A round isn't begun once more nodes than this have been seen. It's a limit on starting rounds, so it can be passed.
	pub max_nodes: Option<usize>,
	/// Ask the walk's `carry_on` about the starts too.
	pub check_starts: bool,
}

/// A wire by which a walk reached a node, and the port it came in on.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Arrival<'a> {
	pub port_id: &'a str,
	pub wire: usize,
}

/// A node the walk reached, in the order first reached. Its arrivals are all from the one round, sorted by wire id.
#[derive(Clone, Debug, PartialEq)]
pub struct ReachedNode<'a> {
	pub node: usize,
	pub arrivals: Vec<Arrival<'a>>,
}

/// A switch the walk left, with its outgoing wires grouped by which can't be connected at once.
#[derive(Clone, Debug, PartialEq)]
pub struct ExclusiveWires {
	pub node: usize,
	pub throws: Vec<BTreeSet<usize>>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Walk<'a> {
	/// The round each node was first seen in. Starts are 0.
	pub depth: HashMap<usize, usize>,
	/// Doesn't include starts: a walk never returns to one.
	pub reached: Vec<ReachedNode<'a>>,
	/// Sorted by node id.
	pub exclusive: Vec<ExclusiveWires>,
}

impl<'a> Walk<'a> {
	pub fn arrivals_at(&self, node: usize) -> &[Arrival<'a>] {
		self.reached.iter().find(|reached| reached.node == node).map_or(&[], |reached| reached.arrivals.as_slice())
	}
}

/// A switch or pass-through control, where the port a walk came in by decides how it can go on. Everywhere else one visit
/// covers all ports.
fn matters_which_port(node: &DiagramNode) -> bool {
	topology_of(node).is_some() || has_ordinal_circuits(node)
}

pub(crate) fn has_ordinal_circuits(node: &DiagramNode) -> bool {
	node_capabilities(node).is_pass_through_control && node.ports.iter().any(|port| ordinals_are_circuits(node, port))
}

struct WalkState<'a, 'f, 'n> {
	netlist: &'n Netlist<'a>,
	options: &'n WalkOptions<'f>,
	blocked_wires: &'n HashSet<usize>,
	carry_on: &'n mut dyn FnMut(usize) -> bool,
	/// `carry_on` is asked once per node.
	carry_on_answers: HashMap<usize, bool>,
	visits: HashSet<(usize, Option<&'a str>)>,
}

impl<'a> WalkState<'a, '_, '_> {
	fn carries_on(&mut self, node: usize) -> bool {
		*self.carry_on_answers.entry(node).or_insert_with(|| (self.carry_on)(node))
	}

	/// Whether this is the first visit to count: a node's visits only differ by port where the port matters.
	fn is_new_visit(&mut self, node: usize, port_id: Option<&'a str>) -> bool {
		let key_port = if self.options.respect_switches && matters_which_port(&self.netlist.nodes[node]) { port_id } else { None };
		self.visits.insert((node, key_port))
	}

	fn can_leave_by(&self, node: usize, entry_port: Option<&str>, wire: usize) -> bool {
		let (netlist, options) = (self.netlist, self.options);
		if self.blocked_wires.contains(&wire) || (options.only_power && !netlist.carries_power(wire)) {
			return false;
		}
		if options.wire_filter.is_some_and(|filter| !filter(netlist, wire)) || options.edge_filter.is_some_and(|filter| !filter(netlist, node, wire)) {
			return false;
		}
		let Some(own_end) = netlist.own_end(wire, node) else { return false };
		let node_data = &netlist.nodes[node];
		if let Some(port_type) = options.port_type {
			let is_type = if options.port_type_on_port {
				node_data.ports.iter().find(|port| port.id == own_end.port_id).is_some_and(|port| has_port_type(port, port_type))
			} else {
				own_end.end_type.is_some_and(|end| end.is(port_type))
			};
			if !is_type {
				return false;
			}
			if options.port_type_at_far_end && !netlist.far_end(wire, node).and_then(|far| far.end_type).is_some_and(|end| end.is(port_type)) {
				return false;
			}
		}
		!options.respect_switches || switch_path_exists(node_data, entry_port.unwrap_or(""), own_end.port_id)
	}
}

/// Walks outwards from `starts`, a round at a time, in an order fixed by node and wire ids. A node reached in one round
/// isn't reached again in a later one, and `carry_on` says whether the walk goes on from it once it has been reached.
pub fn walk<'a>(netlist: &Netlist<'a>, starts: &[WalkStart<'a>], options: &WalkOptions<'_>, blocked_wires: &HashSet<usize>, carry_on: &mut dyn FnMut(usize) -> bool, limits: WalkLimits) -> Walk<'a> {
	let mut state = WalkState { netlist, options, blocked_wires, carry_on, carry_on_answers: HashMap::new(), visits: HashSet::new() };
	let mut result = Walk::default();
	let mut reached_positions: HashMap<usize, usize> = HashMap::new();
	let mut switches_seen: HashSet<(usize, Option<&str>)> = HashSet::new();

	let mut frontier: Vec<WalkStart<'a>> = Vec::new();
	for &start in starts {
		result.depth.insert(start.node, 0);
		if limits.check_starts && !state.carries_on(start.node) {
			continue;
		}
		if state.is_new_visit(start.node, start.port_id) {
			frontier.push(start);
		}
	}
	let by_node_and_port = |a: &WalkStart, b: &WalkStart| netlist.nodes[a.node].id.as_bytes().cmp(netlist.nodes[b.node].id.as_bytes()).then_with(|| a.port_id.map(str::as_bytes).cmp(&b.port_id.map(str::as_bytes)));
	frontier.sort_by(by_node_and_port);

	let mut round = 0;
	while !frontier.is_empty() {
		if limits.max_nodes.is_some_and(|max_nodes| result.depth.len() > max_nodes) {
			break;
		}
		round += 1;
		let mut pending: Vec<(usize, &'a str, usize)> = Vec::new();
		for visit in &frontier {
			let mut wires: Vec<usize> = netlist.wires_at(visit.node).iter().copied().filter(|&wire| state.can_leave_by(visit.node, visit.port_id, wire)).collect();
			let own_port = |wire: usize| netlist.own_end(wire, visit.node).map_or("", |end| end.port_id);
			wires.sort_by(|&a, &b| own_port(a).as_bytes().cmp(own_port(b).as_bytes()).then_with(|| netlist.wires[a].id.as_bytes().cmp(netlist.wires[b].id.as_bytes())));
			let node = &netlist.nodes[visit.node];
			if options.respect_switches && matters_which_port(node) && switches_seen.insert((visit.node, visit.port_id)) {
				let own_ports: Vec<String> = wires.iter().map(|&wire| own_port(wire).to_string()).collect();
				if let Some(throws) = independent_throw_groups(node, visit.port_id, &own_ports) {
					let throws = throws.iter().map(|throw| wires_on_ports(&wires, &own_ports, throw)).collect();
					result.exclusive.push(ExclusiveWires { node: visit.node, throws });
				}
			}
			for &wire in &wires {
				let Some(far) = netlist.far_end(wire, visit.node) else { continue };
				if !starts.iter().any(|start| start.node == far.node) {
					pending.push((far.node, far.port_id, wire));
				}
			}
		}
		pending.sort_by(|a, b| {
			let by_node = netlist.nodes[a.0].id.as_bytes().cmp(netlist.nodes[b.0].id.as_bytes());
			by_node.then_with(|| a.2.cmp(&b.2)).then_with(|| a.1.as_bytes().cmp(b.1.as_bytes()))
		});

		// Everything a node takes from this round is one set of arrivals, so it's judged new before any of them land.
		let new_nodes: HashSet<usize> = pending.iter().map(|arrival| arrival.0).filter(|node| !reached_positions.contains_key(node)).collect();
		let mut next_frontier: Vec<WalkStart<'a>> = Vec::new();
		for (node, port_id, wire) in pending {
			if !new_nodes.contains(&node) {
				continue;
			}
			result.depth.entry(node).or_insert(round);
			let position = *reached_positions.entry(node).or_insert_with(|| {
				result.reached.push(ReachedNode { node, arrivals: Vec::new() });
				result.reached.len() - 1
			});
			let arrival = Arrival { port_id, wire };
			let arrivals = &mut result.reached[position].arrivals;
			if !arrivals.contains(&arrival) {
				arrivals.push(arrival);
			}
			if state.carries_on(node) && state.is_new_visit(node, Some(port_id)) {
				next_frontier.push(WalkStart { node, port_id: Some(port_id) });
			}
		}
		next_frontier.sort_by(by_node_and_port);
		frontier = next_frontier;
	}

	for reached in &mut result.reached {
		reached.arrivals.sort_by(|a, b| netlist.wires[a.wire].id.as_bytes().cmp(netlist.wires[b.wire].id.as_bytes()));
	}
	result.exclusive.sort_by(|a, b| netlist.nodes[a.node].id.as_bytes().cmp(netlist.nodes[b.node].id.as_bytes()));
	result
}

fn wires_on_ports(wires: &[usize], own_ports: &[String], throw: &[String]) -> BTreeSet<usize> {
	wires.iter().zip(own_ports).filter(|(_, port)| throw.contains(port)).map(|(&wire, _)| wire).collect()
}

/// Answers a question for each way a diagram's switches can be set: asks `explore` with some wires ruled out, and if that
/// met a switch, asks again per throw of the first one, with the other throws' wires ruled out too, and has `combine` merge
/// the answers. `budget` is shared out between throws, so a tree of switches ends in a bounded number of questions, and a
/// branch with none left stands as it is. A switch with no throws at all panics, as dividing the budget by them did.
pub fn over_switch_positions<R>(blocked_wires: &HashSet<usize>, budget: usize, explore: &mut dyn FnMut(&HashSet<usize>) -> (R, Vec<ExclusiveWires>), combine: &dyn Fn(Vec<R>) -> R) -> R {
	let (answer, exclusive) = explore(blocked_wires);
	let Some(switch) = exclusive.into_iter().next() else { return answer };
	if budget == 0 {
		return answer;
	}
	let budget_per_throw = budget / switch.throws.len();
	let mut answers = Vec::with_capacity(switch.throws.len());
	for (position, throw) in switch.throws.iter().enumerate() {
		let mut blocked = blocked_wires.clone();
		for (other_position, other) in switch.throws.iter().enumerate() {
			if other_position != position {
				blocked.extend(other.iter().copied().filter(|wire| !throw.contains(wire)));
			}
		}
		answers.push(over_switch_positions(&blocked, budget_per_throw, explore, combine));
	}
	combine(answers)
}
