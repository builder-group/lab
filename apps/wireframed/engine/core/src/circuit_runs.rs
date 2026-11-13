//! Circuit runs: the wires that make up one electrical path, followed through anything current simply passes through,
//! from one device to another. Also how runs relate: the return of a DC run, and the other runs of an AC or PV circuit.

use std::collections::{BTreeMap, HashSet};

use serde::Serialize;

use crate::capabilities::{Capabilities, key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::{view_cache, DiagramView, is_plain_ground_link, other_end, port_is};
use crate::simulation::classify::is_negative_busbar;
use crate::sizing::netlist::{EndType, has_custom_end, wire_ends};
use crate::switch_topology::switch_path_exists;
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};

/// What a wire carries, going by its ends.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum CircuitKind {
	#[serde(rename = "DC+")]
	DcPositive,
	#[serde(rename = "DC-")]
	DcNegative,
	#[serde(rename = "PV")]
	Pv,
	#[serde(rename = "AC")]
	Ac,
	#[serde(rename = "GND")]
	Ground,
	#[serde(rename = "other")]
	Other,
}

/// A wire's circuit. Where its ends differ the first of DC+, DC-, PV, AC and ground wins, and a wire on a custom port is `Other`.
pub fn circuit_kind(nodes: &[DiagramNode], wire: &Wire) -> CircuitKind {
	if has_custom_end(nodes, wire) {
		return CircuitKind::Other;
	}
	let (source, target) = wire_ends(nodes, wire);
	let either_end = |test: fn(&EndType) -> bool| source.as_ref().is_some_and(test) || target.as_ref().is_some_and(test);
	if either_end(|end| end.is("DC+")) {
		CircuitKind::DcPositive
	} else if either_end(|end| end.is("DC-")) {
		CircuitKind::DcNegative
	} else if either_end(|end| end.is_either("PV-", "PV+")) {
		CircuitKind::Pv
	} else if either_end(|end| end.is_ac_line() || end.is_either("N", "PE")) {
		CircuitKind::Ac
	} else if either_end(|end| end.is("GND")) {
		CircuitKind::Ground
	} else {
		CircuitKind::Other
	}
}

/// Whether a walk along a circuit of this kind can continue onto this wire. PV and DC+ count as one path, and a wire between
/// two wire junctions' open ports continues anything.
pub fn continues_circuit(kind: CircuitKind, nodes: &[DiagramNode], wire: &Wire) -> bool {
	let wire_kind = circuit_kind(nodes, wire);
	if wire_kind == kind || matches!((kind, wire_kind), (CircuitKind::DcPositive, CircuitKind::Pv) | (CircuitKind::Pv, CircuitKind::DcPositive)) {
		return true;
	}
	let is_open = |end: Option<EndType>| end.is_some_and(|end| end.is("OPEN"));
	let is_junction = |node_id: &str| view_cache::first_node(nodes, node_id).is_some_and(|node| node_capabilities(node).is_wire_junction);
	let (source, target) = wire_ends(nodes, wire);
	is_open(source) && is_open(target) && is_junction(&wire.source_node_id) && is_junction(&wire.target_node_id)
}

/// Whether a run carries on through a node rather than ending at it: something inline, not a device or a distribution
/// point. Fused busbars and fuse boxes count as distribution even though they have fuses.
pub fn conducts_through(node: &DiagramNode) -> bool {
	if is_sizing_pass_through(node) || is_shunt(node) {
		return true;
	}
	let capabilities = key_capabilities(node);
	capabilities.is_dc_fuse_or_breaker && !capabilities.is_busbar && !is_negative_busbar(node, &capabilities) && !capabilities.is_fuse_box && !capabilities.is_lynx_distributor && !is_fused_busbar(node, &capabilities)
}

fn is_fused_busbar(node: &DiagramNode, capabilities: &Capabilities) -> bool {
	matches!(node.component_key(), "fused-busbar-pos" | "fused-busbar-pos-neg") || capabilities.is_fused_busbar
}

/// Whether a circuit reaching `node` at this port fans out there: three or more wires of one sort reachable from the port.
/// Two are a way in and a way out, so the walk carries on.
pub fn branches_at(node: &DiagramNode, kind: CircuitKind, view: DiagramView<'_>, port_id: &str) -> bool {
	let mut wires_per_sort: BTreeMap<&str, u32> = BTreeMap::new();
	for wire in view.wires {
		let Some(end) = other_end(wire, &node.id) else { continue };
		if !continues_circuit(kind, view.nodes, wire) || !switch_path_exists(node, port_id, end.own_port_id) {
			continue;
		}
		let (source, target) = wire_ends(view.nodes, wire);
		let own_end = if wire.source_node_id == node.id { source } else { target };
		let count = wires_per_sort.entry(conductor_sort(own_end)).or_default();
		*count += 1;
		if *count >= 3 {
			return true;
		}
	}
	false
}

/// Groups ports for `branches_at`: both polarities' PV and DC together, and an unrecognised type stands for itself.
fn conductor_sort<'a>(end: Option<EndType<'a>>) -> &'a str {
	match end.and_then(|end| end.port_type) {
		None => "other",
		Some("PV+" | "DC+") => "positive",
		Some("PV-" | "DC-") => "negative",
		Some("GND") => "ground",
		Some("L" | "L1") => "L",
		Some("SIG" | "SENSE") => "SIG",
		Some(other) => other,
	}
}

/// How a node is named in a run's description.
fn display_label<'a>(node: &'a DiagramNode, fallback: &'a str) -> &'a str {
	let non_empty = |text: &'a Option<String>| text.as_deref().filter(|text| !text.is_empty());
	non_empty(&node.data.label).or(non_empty(&node.data.component_id)).unwrap_or(fallback)
}

/// One electrical path. Its id is its wires' ids in order, so it doesn't depend on which wire the trace started from.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CircuitRun<'a> {
	pub id: String,
	#[serde(rename = "wireIds")]
	pub wire_ids: Vec<&'a str>,
	#[serde(rename = "sourceNodeId")]
	pub source_node_id: &'a str,
	#[serde(rename = "loadNodeId")]
	pub load_node_id: &'a str,
	pub description: String,
	#[serde(rename = "circuitKind")]
	pub kind: CircuitKind,
	#[serde(rename = "isDirect")]
	pub is_direct: bool,
}

impl CircuitRun<'_> {
	/// Whether two runs join the same two nodes, either way round.
	pub fn has_same_ends(&self, other: &CircuitRun<'_>) -> bool {
		(self.source_node_id == other.source_node_id && self.load_node_id == other.load_node_id) || (self.source_node_id == other.load_node_id && self.load_node_id == other.source_node_id)
	}

	fn shares_an_end(&self, other: &CircuitRun<'_>) -> bool {
		self.source_node_id == other.source_node_id || self.source_node_id == other.load_node_id || self.load_node_id == other.source_node_id || self.load_node_id == other.load_node_id
	}
}

/// A walk outwards from one wire, collecting the wires of its run and the nodes the run ends at.
struct RunWalk<'a> {
	view: DiagramView<'a>,
	kind: CircuitKind,
	visited_nodes: HashSet<&'a str>,
	visited_wires: HashSet<&'a str>,
	wire_ids: Vec<&'a str>,
	ends: Vec<&'a DiagramNode>,
	/// The last node walked through, which stands in for a load if the run only has one end.
	last_through: Option<&'a DiagramNode>,
}

impl<'a> RunWalk<'a> {
	fn visit(&mut self, node_id: &'a str, port_id: &'a str) {
		if !self.visited_nodes.insert(node_id) {
			return;
		}
		let Some(node) = view_cache::first_node(self.view.nodes, node_id) else { return };
		let ground_reaches_negative = self.kind == CircuitKind::Ground && port_is(node, port_id, "DC-");
		if ground_reaches_negative || !conducts_through(node) || branches_at(node, self.kind, self.view, port_id) {
			if !self.ends.iter().any(|end| end.id == node.id) {
				self.ends.push(node);
			}
			return;
		}
		self.last_through = Some(node);
		for wire in self.view.wires {
			if self.visited_wires.contains(wire.id.as_str()) {
				continue;
			}
			let Some(far) = other_end(wire, node_id) else { continue };
			if !continues_circuit(self.kind, self.view.nodes, wire) || !switch_path_exists(node, port_id, far.own_port_id) {
				continue;
			}
			self.visited_wires.insert(&wire.id);
			self.wire_ids.push(&wire.id);
			self.visit(far.node_id, far.port_id);
		}
	}
}

/// Every run in a diagram, in the order of the first wire of each. A wire already in a run doesn't start another, but a later
/// run can still walk along it, so runs can overlap. A run that reaches no node is dropped.
pub fn trace_circuit_runs(view: DiagramView<'_>) -> Vec<CircuitRun<'_>> {
	let mut runs = Vec::new();
	let mut seen: HashSet<&str> = HashSet::new();
	for wire in view.wires {
		if seen.contains(wire.id.as_str()) {
			continue;
		}
		let kind = circuit_kind(view.nodes, wire);
		if kind == CircuitKind::Other {
			seen.insert(&wire.id);
			continue;
		}
		let mut walk = RunWalk {
			view,
			kind,
			visited_nodes: HashSet::new(),
			visited_wires: HashSet::from([wire.id.as_str()]),
			wire_ids: vec![wire.id.as_str()],
			ends: Vec::new(),
			last_through: None,
		};
		walk.visit(&wire.source_node_id, &wire.source_port_id);
		walk.visit(&wire.target_node_id, &wire.target_port_id);
		// A plain ground link looped back onto one node has two ends, though they're the same one.
		if wire.source_node_id == wire.target_node_id && walk.ends.len() == 1 && is_plain_ground_link(view.nodes, wire) {
			walk.ends.push(walk.ends[0]);
		}
		seen.extend(walk.wire_ids.iter().copied());
		if let Some(run) = finish_run(view, walk) {
			runs.push(run);
		}
	}
	runs
}

fn finish_run<'a>(view: DiagramView<'a>, walk: RunWalk<'a>) -> Option<CircuitRun<'a>> {
	let (source, load, description) = match walk.ends.as_slice() {
		[] => return None,
		[only] => {
			let (load, load_label) = match walk.last_through {
				Some(through) => (through, display_label(through, "Device")),
				None => (*only, "(unconnected)"),
			};
			(*only, load, format!("{} → {}", display_label(only, "Device"), load_label))
		}
		ends => {
			let (source, load) = source_and_load(ends, &walk.wire_ids, view.wires);
			(source, load, format!("{} → {}", display_label(source, "Source"), display_label(load, "Load")))
		}
	};
	let mut wire_ids = walk.wire_ids;
	wire_ids.sort_unstable();
	let is_direct = wire_ids.iter().all(|id| view.wires.iter().find(|wire| wire.id == *id).is_some_and(|wire| wire.connection_type.as_deref() == Some("direct")));
	Some(CircuitRun { id: wire_ids.join("|"), wire_ids, source_node_id: &source.id, load_node_id: &load.id, description, kind: walk.kind, is_direct })
}

/// Picks two of a run's ends to describe it by. With more than two, an end that several of the run's wires meet is the
/// load, and otherwise the load is the first end named differently from the first.
fn source_and_load<'a>(ends: &[&'a DiagramNode], wire_ids: &[&str], wires: &[Wire]) -> (&'a DiagramNode, &'a DiagramNode) {
	if let [source, load] = *ends {
		return (source, load);
	}
	let wires_meeting = |end: &DiagramNode| {
		let meets = |id: &str| wires.iter().find(|wire| wire.id == id).is_some_and(|wire| wire.source_node_id == end.id || wire.target_node_id == end.id);
		wire_ids.iter().filter(|id| meets(id)).count()
	};
	if let Some(hub) = ends.iter().find(|end| wires_meeting(end) > 1) {
		let source = ends.iter().find(|end| end.id != hub.id).unwrap_or(&ends[0]);
		return (*source, *hub);
	}
	let first_label = display_label(ends[0], "Device");
	let load = ends[1..].iter().find(|end| display_label(end, "Device") != first_label).unwrap_or(&ends[1]);
	(ends[0], *load)
}

/// The run carrying the other DC polarity between the same two nodes.
pub fn find_paired_dc_run<'r, 'a>(runs: &'r [CircuitRun<'a>], run_id: &str) -> Option<&'r CircuitRun<'a>> {
	let run = runs.iter().find(|run| run.id == run_id)?;
	let other_polarity = match run.kind {
		CircuitKind::DcPositive => CircuitKind::DcNegative,
		CircuitKind::DcNegative => CircuitKind::DcPositive,
		_ => return None,
	};
	runs.iter().find(|other| other.id != run.id && other.kind == other_polarity && other.has_same_ends(run))
}

/// The other AC runs between the same two nodes: a circuit's other conductors.
pub fn find_ac_peer_runs<'r, 'a>(runs: &'r [CircuitRun<'a>], run_id: &str) -> Vec<&'r CircuitRun<'a>> {
	let Some(run) = runs.iter().find(|run| run.id == run_id).filter(|run| run.kind == CircuitKind::Ac) else { return Vec::new() };
	runs.iter().filter(|other| other.id != run.id && other.kind == CircuitKind::Ac && other.has_same_ends(run)).collect()
}

/// The PV runs that could be this run's other polarity: those between the same two nodes, or failing that the one run that
/// shares a node with it, if there's exactly one. A run with no polarity to go by could pair with anything.
pub fn find_pv_peer_runs<'r, 'a>(runs: &'r [CircuitRun<'a>], run_id: &str, view: DiagramView<'_>) -> Vec<&'r CircuitRun<'a>> {
	let Some(run) = runs.iter().find(|run| run.id == run_id).filter(|run| run.kind == CircuitKind::Pv) else { return Vec::new() };
	let polarity = pv_polarity(run, view);
	let opposite: Vec<&CircuitRun> = runs.iter().filter(|other| other.id != run.id && other.kind == CircuitKind::Pv && (polarity.is_none() || pv_polarity(other, view) != polarity)).collect();
	let same_ends: Vec<&CircuitRun> = opposite.iter().filter(|other| other.has_same_ends(run)).copied().collect();
	if !same_ends.is_empty() {
		return same_ends;
	}
	let touching: Vec<&CircuitRun> = opposite.into_iter().filter(|other| other.shares_an_end(run)).collect();
	if touching.len() == 1 { touching } else { Vec::new() }
}

#[derive(Clone, Copy, PartialEq)]
enum PvPolarity {
	Positive,
	Negative,
}

/// The polarity of a run's first wire to have one. A wire with both ends' types is positive.
fn pv_polarity(run: &CircuitRun<'_>, view: DiagramView<'_>) -> Option<PvPolarity> {
	run.wire_ids.iter().find_map(|id| {
		let wire = view.wires.iter().find(|wire| wire.id == *id)?;
		let (source, target) = wire_ends(view.nodes, wire);
		let either_end = |port_type: &str| source.is_some_and(|end| end.is(port_type)) || target.is_some_and(|end| end.is(port_type));
		if either_end("PV+") {
			Some(PvPolarity::Positive)
		} else if either_end("PV-") {
			Some(PvPolarity::Negative)
		} else {
			None
		}
	})
}
