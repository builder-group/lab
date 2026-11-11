//! Turning wires into what the user sees as connections. A fuse or junction passing straight through on one terminal
//! isn't a stop: the wires either side of it are one run. Runs between the same two ports along the same way are then one
//! edge.

use std::collections::HashMap;

use crate::simulation::classify::NodeKind;
use crate::simulation::nets::{NetEdge, Nets};
use crate::simulation::sim_node::SimNode;

/// What current has to be, in amps, to count as flowing and to decide which way a run faces.
pub const FLOW_THRESHOLD: f64 = 0.01;

/// A run of wires between two ports.
#[derive(Clone, Debug)]
pub struct Run<'d> {
	pub amps: f64,
	/// Each wire, with whether it runs the same way as this run.
	pub wires: Vec<(usize, bool)>,
	/// Nodes passed through.
	pub via: Vec<usize>,
	pub from_node: usize,
	pub from_port: &'d str,
	pub to_node: usize,
	pub to_port: &'d str,
}

/// This node's port on an edge, and whether the edge starts here.
fn end_at<'d>(edge: &NetEdge<'d>, node: usize) -> (&'d str, bool) {
	let is_from = edge.from_node == node;
	(if is_from { edge.from_port } else { edge.to_port }, is_from)
}

/// The far end of an edge: its node and port.
fn far_end<'d>(edge: &NetEdge<'d>, is_from: bool) -> (usize, &'d str) {
	if is_from { (edge.to_node, edge.to_port) } else { (edge.from_node, edge.from_port) }
}

/// Protection or a junction with two wires, on different ports of one terminal, and not bolted to a battery.
fn passes_straight_through(nodes: &[SimNode], nets: &Nets, node: usize) -> bool {
	let sim = &nodes[node];
	if !matches!(sim.kind, NodeKind::Protection | NodeKind::Junction) || sim.is_terminal_fuse {
		return false;
	}
	let [first, second] = nets.node_edges[node][..] else { return false };
	let end = |index: usize| {
		let edge = &nets.edges[index];
		if edge.from_node == edge.to_node {
			return None;
		}
		let (port, is_from) = end_at(edge, node);
		Some((port, if is_from { edge.from_terminal } else { edge.to_terminal }))
	};
	match (end(first), end(second)) {
		(Some((port_a, terminal_a)), Some((port_b, terminal_b))) => port_a != port_b && terminal_a == terminal_b,
		_ => false,
	}
}

/// The run leaving `start` along `first_wire`. Stops at the first node that doesn't pass straight through, and also if it
/// has somehow passed through more nodes than there are, which a loop could otherwise do forever.
fn walk_run<'d>(nets: &Nets<'d>, straight: &[bool], visited: &mut [bool], start: usize, first_wire: usize) -> Run<'d> {
	let (from_port, is_from) = end_at(&nets.edges[first_wire], start);
	visited[first_wire] = true;
	let mut wires = vec![(first_wire, is_from)];
	let mut via = Vec::new();
	let (mut at, mut to_port) = far_end(&nets.edges[first_wire], is_from);
	let mut wire = first_wire;
	while straight[at] && via.len() <= straight.len() {
		via.push(at);
		let Some(&next) = nets.node_edges[at].iter().find(|edge| **edge != wire) else { break };
		let (_, next_is_from) = end_at(&nets.edges[next], at);
		wires.push((next, next_is_from));
		visited[next] = true;
		(at, to_port) = far_end(&nets.edges[next], next_is_from);
		wire = next;
	}
	Run { amps: 0.0, wires, via, from_node: start, from_port, to_node: at, to_port }
}

fn walk_runs<'d>(nets: &Nets<'d>, straight: &mut [bool]) -> Vec<Run<'d>> {
	let mut visited = vec![false; nets.edges.len()];
	let mut runs = Vec::new();
	loop {
		for node in 0..straight.len() {
			if straight[node] {
				continue;
			}
			for &wire in &nets.node_edges[node] {
				if !visited[wire] {
					let run = walk_run(nets, straight, &mut visited, node, wire);
					runs.push(run);
				}
			}
		}
		// Anything left is a loop of nothing but pass-throughs. Make the nodes on it real and go again.
		let unvisited: Vec<usize> = (0..visited.len()).filter(|wire| !visited[*wire]).collect();
		if unvisited.is_empty() {
			return runs;
		}
		for wire in unvisited {
			straight[nets.edges[wire].from_node] = false;
			straight[nets.edges[wire].to_node] = false;
		}
	}
}

/// Turns a run round.
fn reverse(run: &mut Run) {
	run.wires.reverse();
	for (_, forwards) in &mut run.wires {
		*forwards = !*forwards;
	}
	run.via.reverse();
	std::mem::swap(&mut run.from_node, &mut run.to_node);
	std::mem::swap(&mut run.from_port, &mut run.to_port);
}

/// The runs, facing the way their current flows, with parallel ones added together. Those with no current to speak of
/// face from their alphabetically first end.
pub fn collapse<'d>(nodes: &[SimNode<'d>], nets: &Nets<'d>, edge_amps: &[f64]) -> (Vec<bool>, Vec<Run<'d>>) {
	let mut straight: Vec<bool> = (0..nodes.len()).map(|node| passes_straight_through(nodes, nets, node)).collect();
	let runs = walk_runs(nets, &mut straight);

	type Key<'d> = (&'d str, &'d str, usize, usize, Vec<usize>);
	let mut by_ends: HashMap<Key<'d>, usize> = HashMap::new();
	let mut merged: Vec<Run<'d>> = Vec::new();
	for mut run in runs {
		let (first_wire, first_forwards) = run.wires[0];
		let amps = if first_forwards { edge_amps[first_wire] } else { -edge_amps[first_wire] };
		let magnitude = amps.abs();
		let backwards = if magnitude >= FLOW_THRESHOLD {
			amps < 0.0
		} else {
			(nodes[run.from_node].node.id.as_str(), run.from_port) > (nodes[run.to_node].node.id.as_str(), run.to_port)
		};
		if backwards {
			reverse(&mut run);
		}
		run.amps = magnitude;
		let key = (run.from_port, run.to_port, run.from_node, run.to_node, run.via.clone());
		match by_ends.get(&key) {
			Some(at) => {
				let existing = &mut merged[*at];
				existing.wires.extend(run.wires);
				existing.amps += magnitude;
			}
			None => {
				by_ends.insert(key, merged.len());
				merged.push(run);
			}
		}
	}
	(straight, merged)
}
