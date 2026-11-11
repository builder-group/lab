//! Following one pole of a PV circuit: how far each panel terminal is along wires of the right sort, with the two poles of a
//! panel kept apart so a walk can't cross a panel from one to the other.

use std::collections::{BTreeSet, HashMap, VecDeque};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::DiagramNode;
use crate::sizing::netlist::{EndType, NetEnd, Netlist};
use crate::switch_topology::{ordinals_are_circuits, pass_through_path_exists};

/// How much of a node a walk has reached, which decides the wires it may leave by.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Reached<'a> {
	/// The positive side of a solar panel.
	Positive,
	/// The negative side of a solar panel.
	Negative,
	/// One port and what connects to it.
	Port(&'a str),
	/// All of the node.
	Whole,
}

/// A place a walk along a pole can be.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct PoleState<'a> {
	pub node: usize,
	pub reached: Reached<'a>,
}

/// Which side of a panel, or failing that which port, this end of a wire is on.
fn side_or_port<'a>(end: &NetEnd<'a>) -> Reached<'a> {
	match end.end_type {
		Some(end_type) if end_type.is_either("PV+", "DC+") => Reached::Positive,
		Some(end_type) if end_type.is_either("PV-", "DC-") => Reached::Negative,
		_ => Reached::Port(end.port_id),
	}
}

fn has_switched_circuits(node: &DiagramNode) -> bool {
	node_capabilities(node).is_pass_through_control && node.ports.iter().any(|port| ordinals_are_circuits(node, port))
}

/// What arriving at this end reaches. A panel in `open_panels` isn't kept to one side, and a panel elsewhere is.
pub fn arrive_at<'a>(netlist: &Netlist<'a>, open_panels: &BTreeSet<usize>, end: &NetEnd<'a>) -> PoleState<'a> {
	let node = &netlist.nodes[end.node];
	let reached = if !open_panels.contains(&end.node) && key_capabilities(node).is_solar_panel {
		side_or_port(end)
	} else if has_switched_circuits(node) {
		Reached::Port(end.port_id)
	} else {
		Reached::Whole
	};
	PoleState { node: end.node, reached }
}

/// Whether a walk that's reached this much of a node can leave by this wire.
fn can_leave_by(netlist: &Netlist<'_>, state: PoleState<'_>, wire: usize) -> bool {
	if state.reached == Reached::Whole {
		return true;
	}
	let Some(own_end) = netlist.own_end(wire, state.node) else { return false };
	let node = &netlist.nodes[state.node];
	match state.reached {
		Reached::Port(port_id) if has_switched_circuits(node) => pass_through_path_exists(node, port_id, own_end.port_id),
		reached => side_or_port(&own_end) == reached,
	}
}

/// Whether both ends of a wire are located, typed and allowed.
fn both_ends_allowed(netlist: &Netlist<'_>, wire: usize, allows: fn(&EndType<'_>) -> bool) -> bool {
	let (source, target) = netlist.ends(wire);
	[source, target].iter().all(|end| end.and_then(|end| end.end_type).is_some_and(|end_type| allows(&end_type)))
}

/// Ties between next steps go to the lowest node id, then to `Whole`, then the sides, then ports by name.
fn step_order<'a>(netlist: &Netlist<'a>, state: &PoleState<'a>) -> (&'a [u8], u8, &'a [u8]) {
	let (rank, port) = match state.reached {
		Reached::Whole => (0, ""),
		Reached::Positive => (1, ""),
		Reached::Negative => (2, ""),
		Reached::Port(port) => (3, port),
	};
	(netlist.nodes[state.node].id.as_bytes(), rank, port.as_bytes())
}

/// The nodes from `start` back down `distances` to wherever they were measured from, `start` first.
pub fn path_down_distances<'a>(netlist: &Netlist<'a>, open_panels: &BTreeSet<usize>, allows: fn(&EndType<'_>) -> bool, start: PoleState<'a>, distances: &HashMap<PoleState<'a>, usize>) -> Vec<usize> {
	let mut path = vec![start.node];
	let mut state = start;
	loop {
		let distance = distances.get(&state).copied().unwrap_or(0);
		if distance == 0 {
			return path;
		}
		let next = netlist
			.wires_at(state.node)
			.iter()
			.filter(|wire| both_ends_allowed(netlist, **wire, allows) && can_leave_by(netlist, state, **wire))
			.filter_map(|wire| netlist.far_end(*wire, state.node))
			.map(|end| arrive_at(netlist, open_panels, &end))
			.filter(|next| distances.get(next) == Some(&(distance - 1)))
			.min_by_key(|next| step_order(netlist, next));
		let Some(next) = next else { return path };
		path.push(next.node);
		state = next;
	}
}

/// Every state reachable from `starts` and how many wires it took, by wires whose two ends are both typed and allowed.
pub fn distances_along_pole<'a>(netlist: &Netlist<'a>, open_panels: &BTreeSet<usize>, allows: fn(&EndType<'_>) -> bool, starts: &[PoleState<'a>]) -> HashMap<PoleState<'a>, usize> {
	let mut distances: HashMap<PoleState<'a>, usize> = starts.iter().map(|&start| (start, 0)).collect();
	let mut to_visit: VecDeque<PoleState<'a>> = starts.iter().copied().collect();
	while let Some(state) = to_visit.pop_front() {
		let distance = distances[&state] + 1;
		for &wire in netlist.wires_at(state.node) {
			if !both_ends_allowed(netlist, wire, allows) || !can_leave_by(netlist, state, wire) {
				continue;
			}
			let Some(far_end) = netlist.far_end(wire, state.node) else { continue };
			let next = arrive_at(netlist, open_panels, &far_end);
			if !distances.contains_key(&next) {
				distances.insert(next, distance);
				to_visit.push_back(next);
			}
		}
	}
	distances
}
