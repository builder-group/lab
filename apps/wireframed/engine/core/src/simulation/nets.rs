//! Flattening every node's terminals into one list, joining them by wires into nets, and working out which nets can be
//! live at all.

use crate::simulation::classify::Circuit;
use crate::simulation::sim_node::SimNode;

/// A terminal in the flat list every node's terminals share.
#[derive(Clone, Debug)]
pub struct FlatTerminal {
	pub integrated: bool,
	/// For an output, the flat terminals feeding it. `None` if this terminal gives no output.
	pub fed_by: Option<Vec<usize>>,
	pub node: usize,
	pub terminal: usize,
	pub is_battery_side: bool,
	/// A source's own switch, on.
	pub switched_on: bool,
	pub circuit: Circuit,
}

/// A wire between two flat terminals.
#[derive(Clone, Debug)]
pub struct NetEdge<'d> {
	pub from_port: &'d str,
	pub to_port: &'d str,
	pub wire: usize,
	pub from_terminal: usize,
	pub to_terminal: usize,
	pub from_node: usize,
	pub to_node: usize,
}

/// One wire's two resolved ends: the node's index and the port id.
pub type WireEnds<'d> = [Option<(usize, &'d str)>; 2];

pub struct Nets<'d> {
	pub terminals: Vec<FlatTerminal>,
	/// Where each node's terminals start in `terminals`.
	pub first_terminal: Vec<usize>,
	pub edges: Vec<NetEdge<'d>>,
	pub node_edges: Vec<Vec<usize>>,
	/// Each terminal's wires: the edge and the terminal at its far end.
	pub terminal_edges: Vec<Vec<(usize, usize)>>,
	/// Which net each terminal is on. The number is the highest terminal on it only by chance of joining order.
	pub net_of: Vec<usize>,
	pub live_nets: Vec<bool>,
}

impl Nets<'_> {
	/// Whether a flat terminal is on a net that can be live.
	pub fn is_live(&self, terminal: usize) -> bool {
		self.live_nets[self.net_of[terminal]]
	}

	/// The flat range of a node's terminals.
	pub fn node_terminals(&self, node: usize) -> std::ops::Range<usize> {
		let start = self.first_terminal[node];
		start..self.first_terminal.get(node + 1).copied().unwrap_or(self.terminals.len())
	}
}

fn flatten(nodes: &[SimNode]) -> (Vec<FlatTerminal>, Vec<usize>) {
	let mut terminals = Vec::new();
	let mut first_terminal = Vec::with_capacity(nodes.len());
	for (node_index, node) in nodes.iter().enumerate() {
		let first = terminals.len();
		first_terminal.push(first);
		for (terminal_index, terminal) in node.terminals.iter().enumerate() {
			terminals.push(FlatTerminal {
				integrated: terminal.output.as_ref().is_some_and(|output| output.integrated),
				fed_by: terminal.output.as_ref().map(|output| output.fed_by.iter().map(|input| *input as usize + first).collect()),
				node: node_index,
				terminal: terminal_index,
				is_battery_side: terminal.is_battery_side,
				switched_on: terminal.switched == Some(true),
				circuit: terminal.circuit,
			});
		}
	}
	(terminals, first_terminal)
}

fn find(parents: &[usize], mut at: usize) -> usize {
	while parents[at] != at {
		at = parents[at];
	}
	at
}

pub fn build<'d>(nodes: &[SimNode], wires: &[WireEnds<'d>], wire_has_circuit: impl Fn(usize) -> bool) -> Nets<'d> {
	let (terminals, first_terminal) = flatten(nodes);
	let mut edges = Vec::new();
	let mut node_edges = vec![Vec::new(); nodes.len()];
	let mut terminal_edges = vec![Vec::new(); terminals.len()];
	let flat = |node: usize, port: &str| nodes[node].port_terminals.get(port).map(|terminal| terminal + first_terminal[node]);
	for (wire, ends) in wires.iter().enumerate() {
		if !wire_has_circuit(wire) {
			continue;
		}
		let [Some((from_node, from_port)), Some((to_node, to_port))] = *ends else { continue };
		let (Some(from_terminal), Some(to_terminal)) = (flat(from_node, from_port), flat(to_node, to_port)) else { continue };
		let edge = edges.len();
		edges.push(NetEdge { from_port, to_port, wire, from_terminal, to_terminal, from_node, to_node });
		node_edges[from_node].push(edge);
		if to_node != from_node {
			node_edges[to_node].push(edge);
		}
		terminal_edges[from_terminal].push((edge, to_terminal));
		if to_terminal != from_terminal {
			terminal_edges[to_terminal].push((edge, from_terminal));
		}
	}
	let mut parents: Vec<usize> = (0..terminals.len()).collect();
	for edge in &edges {
		let (a, b) = (find(&parents, edge.from_terminal), find(&parents, edge.to_terminal));
		if a != b {
			parents[a.min(b)] = a.max(b);
		}
	}
	let net_of: Vec<usize> = (0..terminals.len()).map(|at| find(&parents, at)).collect();
	let live_nets = live_nets(&terminals, &net_of);
	Nets { terminals, first_terminal, edges, node_edges, terminal_edges, net_of, live_nets }
}

/// A net is live if it has a battery, a source that's on, or an integrated output, or an output fed from a live net.
fn live_nets(terminals: &[FlatTerminal], net_of: &[usize]) -> Vec<bool> {
	let mut live = vec![false; terminals.len()];
	let mut energised: Vec<bool> = terminals.iter().map(|terminal| terminal.fed_by.is_some() && terminal.integrated).collect();
	for (at, terminal) in terminals.iter().enumerate() {
		if terminal.is_battery_side || terminal.switched_on || energised[at] {
			live[net_of[at]] = true;
		}
	}
	let mut changed = true;
	while changed {
		changed = false;
		for (at, terminal) in terminals.iter().enumerate() {
			let Some(fed_by) = &terminal.fed_by else { continue };
			if !energised[at] && fed_by.iter().any(|input| live[net_of[*input]]) {
				energised[at] = true;
				live[net_of[at]] = true;
				changed = true;
			}
		}
	}
	live
}

/// Which array each PV source belongs to: the first PV source on its net names the array.
pub fn array_ids(nodes: &[SimNode], nets: &Nets) -> Vec<Option<String>> {
	let mut first_on_net = std::collections::HashMap::new();
	nodes
		.iter()
		.enumerate()
		.map(|(index, node)| {
			let pv = nets.node_terminals(index).find(|at| nets.terminals[*at].circuit == Circuit::Pv)?;
			if node.kind != crate::simulation::classify::NodeKind::Source {
				return None;
			}
			let first = *first_on_net.entry(nets.net_of[pv]).or_insert(index);
			Some(nodes[first].node.id.clone())
		})
		.collect()
}
