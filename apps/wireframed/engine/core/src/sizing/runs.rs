//! A wire's conductor run: which wires count as one length of cable with it, and how long that makes it.

use std::collections::{BTreeMap, BTreeSet};

use crate::circuit_runs::{CircuitKind, branches_at, circuit_kind, conducts_through};
use crate::diagram::Wire;
use crate::diagram_cache::{DiagramView, view_cache};
use crate::sizing::netlist::Netlist;
use crate::switch_topology::switch_path_exists;
use serde_json::Value;

/// How long a wire counts as for voltage drop, and where that came from.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum RunLength {
	/// The wires of its run marked `isSegmentLength`, added up, which came to at least the longest of the others.
	Segments { segments: usize, wires: usize, total_m: f64 },
	/// The longest wire of its run.
	LongestInRun { length_m: f64 },
	/// Its own `circuitRunLength`.
	CircuitRunLength { length_m: f64 },
	/// Its own `wireLength`.
	WireLength { length_m: f64 },
	Unknown,
}

impl RunLength {
	pub fn length_m(&self) -> Option<f64> {
		match *self {
			RunLength::Segments { total_m, .. } => Some(total_m),
			RunLength::LongestInRun { length_m } | RunLength::CircuitRunLength { length_m } | RunLength::WireLength { length_m } => Some(length_m),
			RunLength::Unknown => None,
		}
	}

	/// Whether the length came from a run of wires, rather than the wire alone.
	pub fn is_from_run(&self) -> bool {
		matches!(self, RunLength::Segments { .. } | RunLength::LongestInRun { .. })
	}
}

/// A length in metres. A unit that isn't `cm`, `inch` or `feet` is taken as metres already, whatever it says.
pub fn length_in_metres(length: f64, unit: &str) -> f64 {
	match unit {
		"cm" => length / 100.0,
		"inch" => length * 0.0254,
		"feet" => length * 0.3048,
		_ => length,
	}
}

fn positive_wire_length_m(wire: &Wire) -> Option<f64> {
	wire.wire_length.filter(|&length| length > 0.0).map(|length| length_in_metres(length, wire.wire_length_unit.as_deref().unwrap_or("cm")))
}

/// How long a wire counts as. Its own `circuitRunLength` settles it. Otherwise its `wireLength` stands, unless the wire ends at
/// something current passes through and one of the runs it's part of is longer. That's how a wire with no length of its own
/// gets one, from wires of its own polarity only: a return that doesn't end at something inline stays `Unknown`, however long
/// its feed is.
pub fn run_length(wire: &Wire, view: DiagramView<'_>) -> RunLength {
	if let Some(length) = wire.circuit_run_length.filter(|&length| length > 0.0) {
		let length_m = length_in_metres(length, wire.circuit_run_length_unit.as_deref().unwrap_or("cm"));
		return if length_m > 0.0 { RunLength::CircuitRunLength { length_m } } else { RunLength::Unknown };
	}
	let own_length = wire.wire_length.filter(|&length| length != 0.0).map(|length| length_in_metres(length, wire.wire_length_unit.as_deref().unwrap_or("cm"))).filter(|&length_m| length_m > 0.0);
	let own = own_length.map_or(RunLength::Unknown, |length_m| RunLength::WireLength { length_m });

	let conducts = |node_id: &str| view_cache::first_node(view.nodes, node_id).is_some_and(conducts_through);
	if !conducts(&wire.source_node_id) && !conducts(&wire.target_node_id) {
		return own;
	}
	if !view.wires.iter().any(|other| other.id != wire.id && other.wire_length.is_some_and(|length| length > 0.0)) {
		return own;
	}
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	let Some(position) = netlist.wire_position(&wire.id) else { return own };
	let longest = runs_through(netlist, position)
		.into_iter()
		.filter(|run| run.len() > 1)
		.filter_map(|run| length_of_run(&run, view.wires))
		// The last of equals.
		.max_by(|a, b| a.length_m().unwrap_or_default().total_cmp(&b.length_m().unwrap_or_default()));
	match longest {
		Some(longest) if longest.length_m().unwrap_or_default() > own_length.unwrap_or(0.0) => longest,
		_ => own,
	}
}

fn is_segment_length(wire: &Wire) -> bool {
	wire.extra.get("isSegmentLength") == Some(&Value::Bool(true))
}

/// A run's length. Wires marked `isSegmentLength` are pieces of one length and add up. Any others are alternatives, and the
/// longest counts.
pub fn length_of_run(run: &[usize], wires: &[Wire]) -> Option<RunLength> {
	let wires: Vec<&Wire> = run.iter().map(|&wire| &wires[wire]).collect();
	let segments: Vec<f64> = wires.iter().filter(|wire| is_segment_length(wire)).filter_map(|wire| positive_wire_length_m(wire)).collect();
	let longest = wires.iter().filter(|wire| !is_segment_length(wire)).filter_map(|wire| positive_wire_length_m(wire)).fold(0.0, f64::max);
	if !segments.is_empty() {
		let total_m: f64 = segments.iter().sum();
		if total_m >= longest {
			return Some(RunLength::Segments { segments: segments.len(), wires: wires.len(), total_m });
		}
	}
	(longest > 0.0).then_some(RunLength::LongestInRun { length_m: longest })
}

/// How two wires at a node relate, for runs.
enum Link {
	/// Current passes from one to the other with nothing else joining: they're the same run.
	Same,
	/// The first passes through here, and the second ends here: a run on the first's side takes in the second's.
	IntoSecond,
	/// The other way round.
	IntoFirst,
}

/// Whether a run of this kind carries on through a node at this port.
fn passes_through(netlist: &Netlist<'_>, node: usize, kind: CircuitKind, port_id: &str) -> bool {
	let node = &netlist.nodes[node];
	conducts_through(node) && !branches_at(node, kind, netlist.view(), port_id)
}

fn link_at(netlist: &Netlist<'_>, node: usize, first: (usize, CircuitKind), second: (usize, CircuitKind)) -> Option<Link> {
	let (first_wire, first_kind) = first;
	let (second_wire, second_kind) = second;
	let compatible = first_kind == second_kind || matches!((first_kind, second_kind), (CircuitKind::DcPositive, CircuitKind::Pv) | (CircuitKind::Pv, CircuitKind::DcPositive));
	if first_kind == CircuitKind::Other || second_kind == CircuitKind::Other || !compatible {
		return None;
	}
	let first_end = netlist.own_end(first_wire, node)?;
	let second_end = netlist.own_end(second_wire, node)?;
	if !switch_path_exists(&netlist.nodes[node], first_end.port_id, second_end.port_id) {
		return None;
	}
	match (passes_through(netlist, node, first_kind, first_end.port_id), passes_through(netlist, node, second_kind, second_end.port_id)) {
		(true, true) => Some(Link::Same),
		(true, false) => Some(Link::IntoSecond),
		(false, true) => Some(Link::IntoFirst),
		(false, false) => None,
	}
}

/// The wires that can make up a run with this one, each sorted, and sorted among themselves. DC+ and PV count as one circuit
/// and DC+ and DC- as two, so a return conductor's run holds only returns. A wire on a custom port has no runs.
///
/// Wires joined by `Link::Same` form a group, and a group takes in whatever groups it runs into. Of those wholes, what's left
/// are the ones holding this wire, not inside a larger one, and ending somewhere rather than going round in a loop.
pub fn runs_through(netlist: &Netlist<'_>, wire: usize) -> Vec<Vec<usize>> {
	let kind_of = |wire: usize| circuit_kind(netlist.nodes, &netlist.wires[wire]);
	if kind_of(wire) == CircuitKind::Other {
		return Vec::new();
	}
	let mut kinds = BTreeMap::from([(wire, kind_of(wire))]);
	let mut found = BTreeSet::from([wire]);
	let mut to_visit = vec![wire];
	let mut same: Vec<(usize, usize)> = Vec::new();
	let mut into: BTreeSet<(usize, usize)> = BTreeSet::new();
	while let Some(current) = to_visit.pop() {
		let (source, target) = netlist.ends(current);
		let mut nodes: Vec<usize> = [source, target].into_iter().flatten().map(|end| end.node).collect();
		nodes.dedup();
		for node in nodes {
			for &other in netlist.wires_at(node) {
				if other == current {
					continue;
				}
				let other_kind = *kinds.entry(other).or_insert_with(|| kind_of(other));
				let link = link_at(netlist, node, (current, kinds[&current]), (other, other_kind));
				match link {
					None => continue,
					Some(Link::Same) => same.push((current, other)),
					Some(Link::IntoSecond) => {
						into.insert((current, other));
					}
					Some(Link::IntoFirst) => {
						into.insert((other, current));
					}
				}
				if found.insert(other) {
					to_visit.push(other);
				}
			}
		}
	}

	let found: Vec<usize> = found.into_iter().collect();
	let slot_of = |wire: &usize| found.binary_search(wire).expect("a found wire");
	let mut groups = Groups::new(found.len());
	for (first, second) in &same {
		groups.join(slot_of(first), slot_of(second));
	}
	let mut members: BTreeMap<usize, BTreeSet<usize>> = BTreeMap::new();
	for wire in &found {
		members.entry(groups.root(slot_of(wire))).or_default().insert(*wire);
	}
	let mut runs_into: BTreeMap<usize, BTreeSet<usize>> = BTreeMap::new();
	for (from, to) in &into {
		let (from, to) = (groups.root(slot_of(from)), groups.root(slot_of(to)));
		if from != to {
			runs_into.entry(from).or_default().insert(to);
		}
	}

	let wholes: Vec<BTreeSet<usize>> = members.keys().map(|&group| group_with_all_it_runs_into(group, &runs_into, &members)).collect();
	let mut runs: Vec<Vec<usize>> = wholes
		.iter()
		.filter(|run| run.contains(&wire))
		.filter(|run| !wholes.iter().any(|other| run.len() < other.len() && run.is_subset(other)))
		.filter(|run| ends_somewhere(netlist, run, &kinds))
		.map(|run| run.iter().copied().collect())
		.collect();
	runs.sort();
	runs.dedup();
	runs
}

fn group_with_all_it_runs_into(group: usize, runs_into: &BTreeMap<usize, BTreeSet<usize>>, members: &BTreeMap<usize, BTreeSet<usize>>) -> BTreeSet<usize> {
	let mut reached = BTreeSet::from([group]);
	let mut to_visit = vec![group];
	while let Some(current) = to_visit.pop() {
		for &next in runs_into.get(&current).into_iter().flatten() {
			if reached.insert(next) {
				to_visit.push(next);
			}
		}
	}
	reached.iter().filter_map(|group| members.get(group)).flatten().copied().collect()
}

/// Whether a run touches a node it doesn't pass through. A node counts as passed through if any of the run's wires does.
fn ends_somewhere(netlist: &Netlist<'_>, run: &BTreeSet<usize>, kinds: &BTreeMap<usize, CircuitKind>) -> bool {
	let mut touched = BTreeSet::new();
	let mut passed_through = BTreeSet::new();
	for &wire in run {
		let (source, target) = netlist.ends(wire);
		for end in [source, target].into_iter().flatten() {
			touched.insert(end.node);
			if passes_through(netlist, end.node, kinds[&wire], end.port_id) {
				passed_through.insert(end.node);
			}
		}
	}
	touched.iter().any(|node| !passed_through.contains(node))
}

/// Disjoint sets, each named by its lowest slot.
struct Groups {
	parents: Vec<usize>,
}

impl Groups {
	fn new(size: usize) -> Groups {
		Groups { parents: (0..size).collect() }
	}

	fn root(&mut self, slot: usize) -> usize {
		let mut root = slot;
		while self.parents[root] != root {
			root = self.parents[root];
		}
		self.parents[slot] = root;
		root
	}

	fn join(&mut self, first: usize, second: usize) {
		let (first, second) = (self.root(first), self.root(second));
		self.parents[first.max(second)] = first.min(second);
	}
}
