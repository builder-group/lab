//! What an AC wire has to carry: everything reachable from each of its ends, and what that adds up to.

use std::collections::{BTreeSet, VecDeque};

use crate::capabilities::node_capabilities;
use crate::diagram::{DiagramNode, PortRole, Wire};
use crate::diagram_cache::{view_cache, DiagramView, other_end};
use crate::jsinterop::{number_to_string, to_fixed};
use crate::property_registry::concept_number;
use crate::simulation::protection::panel_rating;
use crate::simulation::ratings::{ac_load_amps, ac_output_rating};
use crate::simulation::sim_node::LoweringContext;
use crate::diagram_cache::view_cache::ViewCache;
use crate::sizing::netlist::{EndType, wire_ends};
use crate::switch_topology::{independent_throw_groups, switch_path_exists};
use crate::tables::archetypes::Archetype;
use crate::wire_sizing::cable::CurrentSource;
use crate::wire_sizing::effective_voltage::power_wires_at;

/// How many nodes a walk looks at before it settles for what it has.
const MAX_NODES_WALKED: usize = 64;
/// How many times a walk can split at switches, shared between its branches.
const SPLIT_BUDGET: i64 = 64;
/// A wire has to survive its protection tripping, which takes a little over the rating.
const TRIP_MARGIN: f64 = 1.025;

/// What a part reached by an AC walk is to the wire.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AcPartKind {
	Source,
	Load,
	Ocpd,
	Supply,
	Limit,
}

impl AcPartKind {
	fn name(self) -> &'static str {
		match self {
			AcPartKind::Source => "source",
			AcPartKind::Load => "load",
			AcPartKind::Ocpd => "ocpd",
			AcPartKind::Supply => "supply",
			AcPartKind::Limit => "limit",
		}
	}
}

#[derive(Clone, Debug, PartialEq)]
pub struct AcPart {
	pub kind: AcPartKind,
	pub label: String,
	pub amps: f64,
}

/// What an AC walk needs throughout.
#[derive(Clone, Copy)]
pub struct AcWalk<'w, 'a> {
	pub view: DiagramView<'a>,
	/// For the netlist, which is asked for only once a walk has to leave a node. Whether it's been asked for can show: see `wire_ends`.
	pub cache: &'w ViewCache<'a>,
	/// The wire it starts along.
	pub wire: &'w Wire,
	pub volts: f64,
	/// Walk through protection rather than stopping at it. Reads the protection itself as nothing.
	pub through_protection: bool,
}

fn label_or<'a>(node: &'a DiagramNode, default: &'a str) -> &'a str {
	node.data.label.as_deref().filter(|label| !label.is_empty()).unwrap_or(default)
}

fn has_three_phase_port(node: &DiagramNode) -> bool {
	node.ports.iter().any(|port| port.custom.is_none() && port.port_type.as_deref() == Some("L3"))
}

fn is_line_or_neutral(end: &EndType<'_>) -> bool {
	end.is_ac_line() || end.is("N")
}

/// Whether this port is one of a transfer switch's single AC poles.
pub(crate) fn is_transfer_pole(node: &DiagramNode, port_id: &str) -> bool {
	let Some(port) = node.ports.iter().find(|port| port.id == port_id) else { return false };
	if port.custom.is_some() {
		return false;
	}
	let Some(port_type) = port.port_type.as_deref().filter(|port_type| !port_type.is_empty()) else { return false };
	let end = EndType { port_type: Some(port_type), chassis_stud: false };
	is_line_or_neutral(&end) && matches!(port.role, Some(PortRole::In | PortRole::Out)) && port.ordinal.is_none_or(|ordinal| ordinal <= 1.0)
}

/// Whether an AC circuit carries on through a part with no rating of its own to say about it.
pub(crate) fn ac_passes_through(node: &DiagramNode) -> bool {
	let capabilities = node_capabilities(node);
	if capabilities.is_ac_distribution_panel
		|| capabilities.is_ats
		|| capabilities.is_isolation_switch
		|| capabilities.is_selector_switch
		|| capabilities.is_wire_junction
		|| capabilities.is_comb_busbar
		|| matches!(node.archetype_of_component(), Some(Archetype::GalvanicIsolator | Archetype::IsolationTransformer))
	{
		return true;
	}
	capabilities.is_ac_protection && panel_rating(node).is_none_or(|rating| rating <= 0.0)
}

/// Adds what this part contributes to the wire. `true` means there's nothing to say about it and a walk should carry on past.
fn read_part(node: &DiagramNode, port_id: Option<&str>, parts: &mut Vec<AcPart>, walk: &AcWalk<'_, '_>, three_phase: bool) -> bool {
	let capabilities = node_capabilities(node);
	if capabilities.is_ac_protection
		&& !capabilities.is_ac_distribution_panel
		&& let Some(rating) = panel_rating(node).filter(|rating| *rating > 0.0)
	{
		if walk.through_protection {
			return true;
		}
		parts.push(AcPart { kind: AcPartKind::Ocpd, label: label_or(node, "AC OCPD").to_string(), amps: rating });
		return false;
	}
	if capabilities.is_ac_load {
		let context = LoweringContext { wires: walk.view.wires, system_volts: 0.0, ac_volts: walk.volts, three_phase };
		if let Some(amps) = ac_load_amps(node, &context) {
			parts.push(AcPart { kind: AcPartKind::Load, label: label_or(node, "AC load").to_string(), amps });
		}
		return false;
	}
	if let Some(rating) = concept_number(&node.data.properties, "TRANSFER_SWITCH_RATING", true, None).filter(|rating| *rating > 0.0 && rating.is_finite()) {
		match port_id.filter(|port_id| is_transfer_pole(node, port_id)) {
			Some(port_id) => {
				let label = format!("{} transfer switch", label_or(node, "Inverter"));
				let is_output = node.ports.iter().any(|port| port.id == port_id && port.role == Some(PortRole::Out));
				if !is_output {
					parts.push(AcPart { kind: AcPartKind::Limit, label, amps: rating });
					return false;
				}
				parts.push(AcPart { kind: AcPartKind::Supply, label, amps: rating });
				if !capabilities.is_inverter && !capabilities.is_shore_power {
					return false;
				}
			}
			None => {
				if capabilities.is_ats {
					return false;
				}
			}
		}
	}
	if capabilities.is_inverter || capabilities.is_shore_power {
		if let Some(amps) = ac_output_rating(node, walk.volts) {
			parts.push(AcPart { kind: AcPartKind::Source, label: label_or(node, "AC source").to_string(), amps });
		}
		return false;
	}
	ac_passes_through(node)
}

/// The phases on these ports of a node. Lines win over anything else there.
fn phases_on_ports(node: &DiagramNode, port_ids: &[String]) -> Vec<&'static str> {
	let mut phases: Vec<&'static str> = Vec::new();
	for port_id in port_ids {
		let phase = phase_of_port(node, port_id);
		if !phases.contains(&phase) {
			phases.push(phase);
		}
	}
	if phases.iter().any(|phase| is_line_phase(phase)) {
		phases.retain(|phase| is_line_phase(phase));
	}
	phases
}

fn is_line_phase(phase: &str) -> bool {
	matches!(phase, "L1" | "L2" | "L3")
}

fn phase_of_port(node: &DiagramNode, port_id: &str) -> &'static str {
	let Some(port) = node.ports.iter().find(|port| port.id == port_id) else { return "other" };
	if port.custom.is_some() {
		return "other";
	}
	phase_of_type(port.port_type.as_deref())
}

fn phase_of_type(port_type: Option<&str>) -> &'static str {
	match port_type {
		Some("L" | "L1") => "L1",
		Some("L2") => "L2",
		Some("L3") => "L3",
		Some("N") => "N",
		Some("PE" | "GND") => "E",
		_ => "other",
	}
}

/// Which line, neutral or earth the end of a wire is.
pub(crate) fn phase_of_end(end: Option<EndType<'_>>) -> &'static str {
	phase_of_type(end.and_then(|end| end.port_type))
}

/// Whether a wire is part of an AC circuit, a bonding wire to an AC part included.
pub fn is_ac_wire(nodes: &[DiagramNode], wire: &Wire) -> bool {
	let (source, target) = wire_ends(nodes, wire);
	let is_ac_end = |end: Option<EndType<'_>>| end.is_some_and(|end| end.is_ac_line() || end.is_either("N", "PE"));
	if is_ac_end(source) || is_ac_end(target) {
		return true;
	}
	let is_unstudded_ground = |end: Option<EndType<'_>>| end.is_some_and(|end| end.is("GND") && !end.chassis_stud);
	if !is_unstudded_ground(source) && !is_unstudded_ground(target) {
		return false;
	}
	let bonds_ac = |node_id: &str| view_cache::first_node(nodes, node_id).is_some_and(is_ac_ground_point);
	bonds_ac(&wire.source_node_id) || bonds_ac(&wire.target_node_id)
}

pub(crate) fn is_ac_ground_point(node: &DiagramNode) -> bool {
	if node.data.ground_type.as_deref() == Some("AC") {
		return true;
	}
	let capabilities = node_capabilities(node);
	capabilities.is_ac_distribution_panel && !capabilities.is_fuse_box
}

/// The wires a walk can leave a node by, having arrived by these ports.
fn wires_onward<'a>(walk: &AcWalk<'_, 'a>, node: &DiagramNode, arrival_ports: &[String], blocked_wires: &BTreeSet<String>) -> Vec<&'a Wire> {
	let mut wires = power_wires_at(walk.cache.netlist(), &node.id);
	wires.retain(|wire| {
		if wire.id == walk.wire.id || blocked_wires.contains(&wire.id) || !is_ac_wire(walk.view.nodes, wire) {
			return false;
		}
		let own_port = own_port_of(wire, &node.id);
		if has_three_phase_port(node) {
			let phases = phases_on_ports(node, arrival_ports);
			if !phases.contains(&"other") && !phases.contains(&phase_of_port(node, own_port)) {
				return false;
			}
		}
		switch_path_exists(node, &arrival_ports[0], own_port)
	});
	wires
}

/// The wire's port on this node, whichever end it is. A wire that doesn't touch the node is taken at its target.
fn own_port_of<'a>(wire: &'a Wire, node_id: &str) -> &'a str {
	if wire.source_node_id == node_id { &wire.source_port_id } else { &wire.target_port_id }
}

fn far_node_of<'a>(wire: &'a Wire, node_id: &str) -> &'a str {
	other_end(wire, node_id).map_or(&wire.source_node_id, |end| end.node_id)
}

fn total_amps(parts: &[AcPart]) -> f64 {
	parts.iter().map(|part| part.amps).sum()
}

/// The parts past a node, breadth first. A switch with separate throws sends a walk down each in turn, with the budget
/// divided between them, and only the heaviest branch counts. What the walk had found by then is dropped with it.
pub fn walk_ac_parts(walk: &AcWalk<'_, '_>, start: &DiagramNode, seen_at_start: &BTreeSet<String>, blocked_wires: &BTreeSet<String>, budget: i64) -> Vec<AcPart> {
	let three_phase = walk.view.nodes.iter().any(has_three_phase_port);
	let mut parts = Vec::new();
	let mut visited = seen_at_start.clone();
	let mut to_visit: VecDeque<(String, Vec<String>)> = VecDeque::from([(start.id.clone(), vec![own_port_of(walk.wire, &start.id).to_string()])]);
	let mut nodes_walked = 0;
	while let Some((node_id, arrival_ports)) = to_visit.pop_front() {
		if nodes_walked == MAX_NODES_WALKED {
			break;
		}
		nodes_walked += 1;
		let Some(node) = view_cache::first_node(walk.view.nodes, &node_id) else { continue };
		let onward = wires_onward(walk, node, &arrival_ports, blocked_wires);

		if budget > 0 {
			let own_ports: Vec<String> = onward.iter().map(|wire| own_port_of(wire, &node_id).to_string()).collect();
			if let Some(throws) = independent_throw_groups(node, Some(&arrival_ports[0]), &own_ports) {
				let branch_budget = (budget as f64 / throws.len() as f64).floor() as i64;
				let branches = throws.iter().map(|throw| {
					let mut blocked = blocked_wires.clone();
					blocked.extend(onward.iter().filter(|wire| !throw.iter().any(|port| port == own_port_of(wire, &node_id))).map(|wire| wire.id.clone()));
					walk_ac_parts(walk, start, seen_at_start, &blocked, branch_budget)
				});
				return branches.reduce(|heaviest, branch| if total_amps(&heaviest) < total_amps(&branch) { branch } else { heaviest }).unwrap_or_default();
			}
		}

		for wire in &onward {
			let next_id = far_node_of(wire, &node_id);
			if !visited.insert(next_id.to_string()) {
				continue;
			}
			let Some(next) = view_cache::first_node(walk.view.nodes, next_id) else { continue };
			let next_three_phase = has_three_phase_port(next);
			let ports: Vec<String> = if next_three_phase {
				onward.iter().filter(|other| far_node_of(other, &node_id) == next_id).map(|other| own_port_of(other, next_id).to_string()).collect()
			} else {
				vec![own_port_of(wire, next_id).to_string()]
			};
			let first_new = parts.len();
			let carry_on = read_part(next, ports.first().map(String::as_str), &mut parts, walk, three_phase);
			if next_three_phase {
				let lines = phases_on_ports(next, &ports).iter().filter(|phase| is_line_phase(phase)).count();
				if lines > 1 {
					for part in &mut parts[first_new..] {
						part.amps *= lines as f64;
					}
				}
			}
			if carry_on {
				to_visit.push_back((next_id.to_string(), ports));
			}
		}
	}
	parts
}

/// The parts one end of a wire leads to: the part there, or if that says nothing, what's past it.
pub fn parts_past_end(walk: &AcWalk<'_, '_>, node: &DiagramNode, far_node_id: Option<&str>, blocked_wires: &BTreeSet<String>) -> Vec<AcPart> {
	let mut seen = BTreeSet::from([node.id.clone()]);
	seen.extend(far_node_id.map(str::to_string));
	let three_phase = walk.view.nodes.iter().any(has_three_phase_port);
	let mut parts = Vec::new();
	if read_part(node, Some(own_port_of(walk.wire, &node.id)), &mut parts, walk, three_phase) {
		parts = walk_ac_parts(walk, node, &seen, blocked_wires, SPLIT_BUDGET);
	}
	parts
}

/// What each kind of figure is multiplied by to size a cable.
#[derive(Clone, Copy, Debug)]
pub struct AcDemandFactors {
	pub sources: f64,
	pub load_sum: f64,
	pub largest_load: f64,
	pub branch_ocpds: f64,
}

/// What an AC wire has to carry.
#[derive(Clone, Debug, PartialEq)]
pub struct AcDemand {
	pub current: Option<f64>,
	/// The protection that a cable has to survive.
	pub fuse_rating: Option<f64>,
	pub load_current: Option<f64>,
	pub note: String,
	/// Each part it found, in a line of its own.
	pub parts: Vec<String>,
	pub source: CurrentSource,
}

/// What's beyond one end of a wire.
struct EndSummary {
	/// A single OCPD with nothing else beyond it.
	only_ocpd: Option<f64>,
	loads: f64,
	largest_load: f64,
	sources: f64,
	/// What two or more OCPDs add up to.
	branch_ocpds: f64,
	supply: f64,
	limit: f64,
	has_parts: bool,
}

impl EndSummary {
	fn of(parts: &[AcPart]) -> EndSummary {
		let amps_of = |kind: AcPartKind| parts.iter().filter(move |part| part.kind == kind).map(|part| part.amps);
		let ocpds = amps_of(AcPartKind::Ocpd).count();
		let has_loads = amps_of(AcPartKind::Load).next().is_some();
		let has_sources = amps_of(AcPartKind::Source).next().is_some();
		EndSummary {
			only_ocpd: if ocpds == 1 && !has_loads && !has_sources { amps_of(AcPartKind::Ocpd).next() } else { None },
			loads: amps_of(AcPartKind::Load).sum(),
			largest_load: amps_of(AcPartKind::Load).fold(0.0, f64::max),
			sources: amps_of(AcPartKind::Source).sum(),
			branch_ocpds: if ocpds >= 2 { amps_of(AcPartKind::Ocpd).sum() } else { 0.0 },
			supply: amps_of(AcPartKind::Supply).fold(0.0, f64::max),
			limit: amps_of(AcPartKind::Limit).fold(0.0, f64::max),
			has_parts: !parts.is_empty(),
		}
	}

	/// The most any one figure here asks of the cable.
	fn demand(&self, factors: &AcDemandFactors) -> f64 {
		let mut demand: f64 = 0.0;
		if self.branch_ocpds > 0.0 {
			demand = demand.max(self.branch_ocpds * factors.branch_ocpds);
		}
		if self.loads > 0.0 {
			demand = demand.max((self.loads * factors.load_sum).max(self.largest_load * factors.largest_load));
		}
		if self.sources > 0.0 {
			demand = demand.max(self.sources * factors.sources);
		}
		demand
	}
}

fn listed(parts: &[&AcPart], digits: usize) -> String {
	parts.iter().map(|part| format!("{} {}A", part.label, to_fixed(part.amps, digits))).collect::<Vec<_>>().join(" + ")
}

/// The figures that were weighed, and which came out largest.
#[derive(Default)]
struct Governing {
	figures: Vec<String>,
	largest: f64,
	name: &'static str,
}

impl Governing {
	fn weigh(&mut self, name: &'static str, amps: f64) {
		self.figures.push(format!("{}A {name}", to_fixed(amps, 1)));
		if self.largest < amps {
			self.largest = amps;
			self.name = name;
		}
	}
}

/// What an AC wire has to carry, from what's beyond each of its ends.
pub fn ac_demand<'a>(wire: &Wire, view: DiagramView<'a>, cache: &ViewCache<'a>, volts: f64, factors: &AcDemandFactors) -> AcDemand {
	let walk = AcWalk { view, cache, wire, volts, through_protection: false };
	let ends: Vec<&DiagramNode> = [&wire.source_node_id, &wire.target_node_id].iter().filter_map(|id| view_cache::first_node(view.nodes, *id)).collect();
	let blocked = BTreeSet::new();
	let sides: Vec<Vec<AcPart>> = ends
		.iter()
		.enumerate()
		.map(|(index, node)| {
			let far = if index == 0 { ends.get(1) } else { ends.first() };
			parts_past_end(&walk, node, far.map(|far| far.id.as_str()), &blocked)
		})
		.collect();
	let all_parts: Vec<&AcPart> = sides.iter().flatten().collect();
	let part_lines: Vec<String> = all_parts.iter().map(|part| format!("{}: {} {}A", part.kind.name(), part.label, to_fixed(part.amps, 1))).collect();

	let summaries: Vec<EndSummary> = sides.iter().map(|parts| EndSummary::of(parts)).collect();
	let only_ocpds: Vec<f64> = summaries.iter().filter_map(|summary| summary.only_ocpd).filter(|rating| *rating > 0.0).collect();
	let smallest_ocpd = only_ocpds.iter().copied().fold(f64::INFINITY, f64::min);
	let supply = summaries.iter().map(|summary| summary.supply).fold(0.0, f64::max);
	let limit = summaries.iter().map(|summary| summary.limit).fold(0.0, f64::max);
	let floor = if only_ocpds.is_empty() { supply.max(limit) * TRIP_MARGIN } else { (smallest_ocpd * TRIP_MARGIN).max(supply * TRIP_MARGIN) };
	let demand = summaries.iter().map(|summary| summary.demand(factors)).fold(0.0, f64::max);

	let current = floor.max(demand);
	if !(current > 0.0) {
		let note = if summaries.iter().any(|summary| summary.has_parts) {
			"AC endpoints found but no rated current derivable — using AC minimum branch cable"
		} else {
			"No AC OCPD, load or source identified — using AC minimum branch cable"
		};
		return AcDemand { current: None, fuse_rating: None, load_current: None, note: note.to_string(), parts: part_lines, source: CurrentSource::AcStandard };
	}

	let of_kind = |kind: AcPartKind| -> Vec<&AcPart> { all_parts.iter().copied().filter(|part| part.kind == kind).collect() };
	let loads = of_kind(AcPartKind::Load);
	let sources = of_kind(AcPartKind::Source);
	let branches = summaries.iter().position(|summary| summary.branch_ocpds > 0.0);
	let branch_ocpds: Vec<&AcPart> = branches.map_or(Vec::new(), |side| sides[side].iter().filter(|part| part.kind == AcPartKind::Ocpd).collect());
	let source_total: f64 = sources.iter().map(|part| part.amps).sum();
	let load_total: f64 = loads.iter().map(|part| part.amps).sum();
	let largest_load = loads.iter().map(|part| part.amps).fold(0.0, f64::max);
	let branch_total: f64 = branch_ocpds.iter().map(|part| part.amps).sum();

	let mut governing = Governing { name: "protection", ..Governing::default() };
	if source_total > 0.0 {
		governing.weigh("sources", source_total * factors.sources);
	}
	if load_total > 0.0 {
		governing.weigh("loads", (load_total * factors.load_sum).max(largest_load * factors.largest_load));
	}
	if branch_total > 0.0 {
		governing.weigh("branch OCPDs", branch_total * factors.branch_ocpds);
	}
	if floor > 0.0 {
		governing.weigh("protection floor", floor);
	}

	let mut lines = vec![format!("AC {}V circuit: max({}) = {}A {}", number_to_string(volts), governing.figures.join(", "), to_fixed(current, 1), governing.name)];
	if !sources.is_empty() {
		lines.push(format!("Sources: {} = {}A × {} = {}A", listed(&sources, 1), to_fixed(source_total, 1), to_fixed(factors.sources, 2), to_fixed(source_total * factors.sources, 1)));
	}
	if !loads.is_empty() {
		let by_sum = load_total * factors.load_sum;
		let by_largest = largest_load * factors.largest_load;
		let governs = if by_sum >= by_largest { format!("sum × {} = {}A", to_fixed(factors.load_sum, 2), to_fixed(by_sum, 1)) } else { format!("largest × {} = {}A", to_fixed(factors.largest_load, 2), to_fixed(by_largest, 1)) };
		lines.push(format!(
			"Loads: {} = {}A → max(sum × {}, largest × {}) → {governs} = {}A",
			listed(&loads, 1),
			to_fixed(load_total, 1),
			to_fixed(factors.load_sum, 2),
			to_fixed(factors.largest_load, 2),
			to_fixed(by_sum.max(by_largest), 1)
		));
	}
	if !branch_ocpds.is_empty() {
		let side = match branches {
			Some(0) => "Battery/source side",
			Some(1) => "Load side",
			_ => "panel side",
		};
		lines.push(format!(
			"Downstream branch OCPDs ({side}): {} = {}A × {} = {}A aggregate feeder demand",
			listed(&branch_ocpds, 0),
			to_fixed(branch_total, 0),
			to_fixed(factors.branch_ocpds, 2),
			to_fixed(branch_total * factors.branch_ocpds, 1)
		));
	}
	if floor > 0.0 && supply <= smallest_ocpd && !only_ocpds.is_empty() {
		lines.push(format!("Series protection: {}A OCPD × 1.025 = {}A cable-survives-trip floor", to_fixed(smallest_ocpd, 0), to_fixed(floor, 1)));
	}
	if supply > 0.0 && (if only_ocpds.is_empty() { supply >= limit } else { supply > smallest_ocpd && supply >= limit }) {
		lines.push(format!("Supply-end protection: {}A × 1.025 = {}A cable-survives-trip floor", to_fixed(supply, 0), to_fixed(supply * TRIP_MARGIN, 1)));
	}
	if supply < limit && only_ocpds.is_empty() {
		lines.push(format!("Pass-through: {}A transfer switch × 1.025 = {}A", to_fixed(limit, 0), to_fixed(limit * TRIP_MARGIN, 1)));
	}

	let fuse_rating = if supply > 0.0 {
		Some(if only_ocpds.is_empty() { supply } else { smallest_ocpd.max(supply) })
	} else {
		(!only_ocpds.is_empty()).then_some(smallest_ocpd)
	};
	let load_current = summaries.iter().map(|summary| summary.branch_ocpds.max(summary.loads)).fold(0.0, f64::max);
	AcDemand {
		current: Some(current),
		fuse_rating,
		load_current: (load_current > 0.0).then_some(load_current),
		note: lines.join("\n"),
		parts: part_lines,
		source: if floor >= demand { CurrentSource::FuseRating } else { CurrentSource::DeviceRating },
	}
}
