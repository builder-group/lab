//! Simulating a diagram: which parts are live and what flows through each wire. `board_rail` is in `board`.

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;

use crate::capabilities::key_capabilities;
use crate::component_checks;
use crate::diagram::{DiagramNode, Port, Wire};
use crate::diagram_cache::{DiagramView, conductor_among, declared_conductor, has_port_type, port_in};
use crate::session::Session;
use crate::simulation::classify::{Circuit, NodeKind, OpenPorts, is_decoration};
use crate::simulation::collapse::{FLOW_THRESHOLD, Run, collapse};
use crate::simulation::flow::{FlowSolution, SolveContext};
use crate::simulation::nets::{Nets, WireEnds};
use crate::simulation::options::{Choices, NodeChoice};
use crate::simulation::sim_node::{Control, ControlKind, DeviceRole, LoweringContext, OutputDevice, SimNode};

pub mod board;
pub mod classify;
pub mod collapse;
pub mod flow;
pub mod nets;
pub mod options;
pub mod protection;
pub mod ratings;
pub mod sim_node;
pub mod solve;
pub mod spec_facts;
pub mod switch;

/// A port's type, unless it's custom or has none.
fn plain_type(port: Option<&Port>) -> Option<&str> {
	port.filter(|port| port.custom.is_none())?.port_type.as_deref().filter(|port_type| !port_type.is_empty())
}

/// Data and signal wires carry no power. A wire that says it's one goes by that, and otherwise by what its ends are.
fn is_signal_wire(nodes: &[DiagramNode], wire: &Wire) -> bool {
	if let Some(declared) = declared_conductor(nodes, wire) {
		return matches!(declared, "NMEA2000" | "ETHERNET" | "SIG");
	}
	let source = plain_type(port_in(nodes, &wire.source_node_id, &wire.source_port_id));
	let target = plain_type(port_in(nodes, &wire.target_node_id, &wire.target_port_id));
	let is_data = |port_type: Option<&str>| matches!(port_type, Some("NMEA2000" | "ETHERNET"));
	let is_supply = |port_type: Option<&str>| matches!(port_type, Some("DC+" | "DC-"));
	let is_sense = |port_type: Option<&str>| matches!(port_type, Some("SIG" | "SENSE"));
	is_data(source) || is_data(target) || (is_supply(source) && is_sense(target)) || (is_supply(target) && is_sense(source))
}

fn has_custom_end(nodes: &[DiagramNode], wire: &Wire) -> bool {
	let is_custom = |node: &str, port: &str| port_in(nodes, node, port).is_some_and(|port| port.custom.is_some());
	is_custom(&wire.source_node_id, &wire.source_port_id) || is_custom(&wire.target_node_id, &wire.target_port_id)
}

/// Which circuit a wire is on, if it carries power at all.
fn wire_circuit(nodes: &[DiagramNode], wire: &Wire) -> Option<Circuit> {
	if is_signal_wire(nodes, wire) || has_custom_end(nodes, wire) {
		return None;
	}
	let source = plain_type(port_in(nodes, &wire.source_node_id, &wire.source_port_id));
	let target = plain_type(port_in(nodes, &wire.target_node_id, &wire.target_port_id));
	match conductor_among(nodes, wire) {
		// PV+ to PV- is a series link, between two panels. On one panel it's nothing.
		Some("PV-") => (matches!((source, target), (Some("PV+"), Some("PV-")) | (Some("PV-"), Some("PV+"))) && wire.source_node_id != wire.target_node_id).then_some(Circuit::Pv),
		Some(conductor) => Circuit::from_conductor(conductor),
		None => {
			let makes_wild_ac = |id: &str| {
				nodes.iter().find(|node| node.id == id).is_some_and(|node| {
					let capabilities = key_capabilities(node);
					capabilities.is_wind_turbine || capabilities.is_hydro_generator
				})
			};
			(source == Some("OPEN") && target == Some("OPEN") && (makes_wild_ac(&wire.source_node_id) || makes_wild_ac(&wire.target_node_id))).then_some(Circuit::WildAc)
		}
	}
}

fn wire_ends<'d>(nodes: &[DiagramNode], wires: &'d [Wire]) -> Vec<WireEnds<'d>> {
	let mut first_of: HashMap<&str, usize> = HashMap::new();
	for (index, node) in nodes.iter().enumerate() {
		first_of.entry(&node.id).or_insert(index);
	}
	wires.iter().map(|wire| [first_of.get(wire.source_node_id.as_str()).map(|node| (*node, wire.source_port_id.as_str())), first_of.get(wire.target_node_id.as_str()).map(|node| (*node, wire.target_port_id.as_str()))]).collect()
}

/// What wiring makes each node's OPEN ports. The first wire to a port decides.
fn open_ports(nodes: &[DiagramNode], ends: &[WireEnds], circuits: &[Option<Circuit>]) -> Vec<OpenPorts> {
	let mut open = vec![OpenPorts::new(); nodes.len()];
	for (wire_ends, circuit) in ends.iter().zip(circuits) {
		let Some(circuit) = circuit else { continue };
		for (node, port_id) in wire_ends.iter().flatten() {
			let is_open = nodes[*node].port(port_id).is_some_and(|port| port.custom.is_none() && port.port_type.as_deref() == Some("OPEN"));
			if is_open {
				open[*node].entry((*port_id).to_string()).or_insert(*circuit);
			}
		}
	}
	open
}

/// Each house battery's bank voltage: the sum of its series string.
fn bank_volts(view: DiagramView<'_>) -> HashMap<String, f64> {
	let batteries = component_checks::house_batteries(view);
	let mut volts = HashMap::new();
	for string in component_checks::series_strings(&batteries, view) {
		let total = string.iter().filter_map(|battery| component_checks::nominal_voltage(battery)).fold(-0.0, |sum, volts| sum + volts);
		for battery in string {
			volts.insert(battery.id.clone(), total);
		}
	}
	volts
}

#[derive(Serialize)]
struct PositionOutput<'a> {
	id: &'a str,
	label: &'a str,
}

#[derive(Serialize)]
struct ControlOutput<'a> {
	kind: &'static str,
	positions: Vec<PositionOutput<'a>>,
	#[serde(rename = "settableAmps")]
	settable_amps: bool,
}

impl<'a> ControlOutput<'a> {
	fn new(control: &'a Control) -> ControlOutput<'a> {
		ControlOutput {
			kind: if control.kind == ControlKind::Select { "select" } else { "toggle" },
			positions: control.positions.iter().map(|(id, label)| PositionOutput { id, label }).collect(),
			settable_amps: control.settable_amps,
		}
	}
}

/// Whether a part is on a live net. The order matters where split nodes join: live wins.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Power {
	Live,
	Dead,
	Neutral,
}

impl Serialize for Power {
	fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
		serializer.serialize_str(match self {
			Power::Live => "live",
			Power::Dead => "dead",
			Power::Neutral => "neutral",
		})
	}
}

#[derive(Serialize)]
struct DeviceOutput<'a> {
	id: &'a str,
	label: &'a str,
	kind: &'static str,
	state: Option<&'a str>,
	control: Option<ControlOutput<'a>>,
	power: Power,
	#[serde(rename = "portId")]
	port_id: Option<&'a str>,
}

#[derive(Serialize)]
struct NodeOutput<'a> {
	id: &'a str,
	kind: &'static str,
	power: Power,
	state: Option<&'a str>,
	control: Option<ControlOutput<'a>>,
	collapsed: bool,
	decoration: bool,
	amps: Option<f64>,
	#[serde(rename = "ratedAmps")]
	rated_amps: Option<f64>,
	#[serde(rename = "suppliedFraction")]
	supplied_fraction: Option<f64>,
	#[serde(rename = "batteryMode")]
	battery_mode: Option<&'static str>,
	#[serde(rename = "maxAmps")]
	max_amps: Option<f64>,
	#[serde(rename = "fuseLimited")]
	fuse_limited: bool,
	outlet: bool,
	#[serde(rename = "wattsPerAmp")]
	watts_per_amp: Option<f64>,
	#[serde(rename = "arrayId")]
	array_id: Option<String>,
	#[serde(rename = "boardDevices")]
	board_devices: Option<Vec<DeviceOutput<'a>>>,
}

#[derive(Serialize)]
struct EdgeOutput<'a> {
	id: String,
	#[serde(rename = "fromNodeId")]
	from_node_id: &'a str,
	#[serde(rename = "fromPortId")]
	from_port_id: &'a str,
	#[serde(rename = "toNodeId")]
	to_node_id: &'a str,
	#[serde(rename = "toPortId")]
	to_port_id: &'a str,
	#[serde(rename = "wireIds")]
	wire_ids: Vec<&'a str>,
	#[serde(rename = "viaNodeIds")]
	via_node_ids: Vec<&'a str>,
	live: bool,
	flow: &'static str,
	direct: bool,
	circuit: &'static str,
	volts: f64,
	amps: f64,
	watts: f64,
}

#[derive(Serialize)]
struct SimulationOutput<'a> {
	nodes: Vec<NodeOutput<'a>>,
	edges: Vec<EdgeOutput<'a>>,
}

fn round_to(value: f64, scale: f64) -> f64 {
	let rounded = (value * scale).round() / scale;
	if rounded == 0.0 { 0.0 } else { rounded }
}

fn device_output<'a>(device: &'a OutputDevice, first_terminal: usize, node: &SimNode, nets: &Nets) -> DeviceOutput<'a> {
	let has_live_point = device.points.iter().any(|point| node.point_terminals[*point].iter().any(|terminal| nets.is_live(*terminal + first_terminal)));
	DeviceOutput {
		id: &device.id,
		label: &device.label,
		kind: match device.role {
			DeviceRole::Main => "main",
			DeviceRole::Residual => "rcd",
			DeviceRole::Breaker => "breaker",
			DeviceRole::Other => "other",
			DeviceRole::SwitchWay => "way",
		},
		state: device.state.as_deref(),
		control: device.control.as_ref().map(ControlOutput::new),
		power: if has_live_point { Power::Live } else { Power::Dead },
		port_id: device.port_id.as_deref(),
	}
}

fn node_power(sim: &SimNode, nets: &Nets, index: usize) -> Power {
	if sim.terminals.is_empty() {
		return Power::Neutral;
	}
	if !sim.on {
		return Power::Dead;
	}
	let holds_itself_up = sim.terminals.iter().any(|terminal| terminal.switched == Some(true) || terminal.is_battery_side);
	if holds_itself_up || nets.node_terminals(index).any(|terminal| nets.is_live(terminal)) { Power::Live } else { Power::Dead }
}

fn node_output<'a>(index: usize, sim: &'a SimNode, nets: &Nets, solution: &FlowSolution, straight: &[bool], limits: &[Option<f64>], array_ids: &[Option<String>]) -> NodeOutput<'a> {
	let terminals = nets.node_terminals(index);
	let is_storage = sim.kind == NodeKind::Storage;
	let balance = solution.balance_amps[terminals.clone()].iter().fold(-0.0, |sum, amps| sum + amps);
	let supplied_fraction = (sim.kind == NodeKind::Load).then(|| {
		if !sim.on {
			return 0.0;
		}
		let fractions = &solution.supplied_fraction[terminals.clone()];
		fractions.split_first().map_or(0.0, |(first, rest)| rest.iter().fold(*first, |least, fraction| if fraction.is_nan() || least < *fraction { least } else { *fraction }))
	});
	let battery_mode = is_storage.then(|| {
		if balance >= FLOW_THRESHOLD {
			"charging"
		} else if balance <= -FLOW_THRESHOLD {
			"discharging"
		} else {
			"idle"
		}
	});
	let watts_per_amp = sim.control.as_ref().filter(|control| control.settable_amps).and_then(|_| {
		sim.volts.or_else(|| terminals.clone().find(|terminal| !sim.hybrid_source || nets.terminals[*terminal].circuit.is_line()).map(|terminal| solution.terminal_volts[terminal]))
	});
	NodeOutput {
		id: &sim.node.id,
		kind: sim.kind.as_str(),
		power: node_power(sim, nets, index),
		state: sim.state.as_deref(),
		control: sim.control.as_ref().map(ControlOutput::new),
		collapsed: straight[index],
		decoration: is_decoration(sim.node),
		amps: if is_storage { Some(round_to(balance, 1000.0)) } else { sim.amps },
		rated_amps: sim.rated_amps,
		supplied_fraction,
		battery_mode,
		max_amps: limits[index],
		fuse_limited: sim.fuse_limited,
		outlet: sim.outlet,
		watts_per_amp,
		array_id: array_ids[index].clone(),
		board_devices: (!sim.devices.is_empty()).then(|| sim.devices.iter().map(|device| device_output(device, terminals.start, sim, nets)).collect()),
	}
}

fn circuit_name(circuit: Circuit) -> &'static str {
	match circuit {
		Circuit::Dc => "dc",
		Circuit::Pv => "pv",
		Circuit::WildAc | Circuit::L1 | Circuit::L2 | Circuit::L3 => "ac",
	}
}

fn edge_output<'a>(run: &Run<'a>, nodes: &[SimNode<'a>], wires: &'a [Wire], nets: &Nets, solution: &FlowSolution) -> EdgeOutput<'a> {
	let wire_of = |edge: usize| &wires[nets.edges[edge].wire];
	let wire_ids: Vec<&'a str> = run.wires.iter().map(|(edge, _)| wire_of(*edge).id.as_str()).collect();
	let mut sorted_ids = wire_ids.clone();
	sorted_ids.sort_unstable();
	let first_terminal = nets.edges[run.wires[0].0].from_terminal;
	let live = nets.is_live(first_terminal);
	let flowing = run.amps >= FLOW_THRESHOLD && live;
	let volts = solution.terminal_volts[first_terminal];
	EdgeOutput {
		id: sorted_ids.join("|"),
		from_node_id: &nodes[run.from_node].node.id,
		from_port_id: run.from_port,
		to_node_id: &nodes[run.to_node].node.id,
		to_port_id: run.to_port,
		wire_ids,
		via_node_ids: run.via.iter().map(|node| nodes[*node].node.id.as_str()).collect(),
		live,
		flow: if flowing { "forward" } else { "none" },
		direct: run.wires.iter().all(|(edge, _)| wire_of(*edge).connection_type.as_deref() == Some("direct")),
		circuit: circuit_name(nets.terminals[first_terminal].circuit),
		volts,
		amps: if flowing { round_to(run.amps, 1000.0) } else { 0.0 },
		watts: if flowing { round_to(run.amps * volts, 10.0) } else { 0.0 },
	}
}

/// Nodes made by splitting a holder or a relay case are reported as the part they came from. It's live if any of them is.
fn merge_positions<'a>(session: &'a Session, nodes: Vec<NodeOutput<'a>>, edges: &mut [EdgeOutput<'a>]) -> Vec<NodeOutput<'a>> {
	if !session.is_split() || session.positions.is_empty() {
		return nodes;
	}
	let parents: BTreeMap<&str, &'a str> = nodes.iter().filter_map(|node| session.positions.iter().find(|position| position.id == node.id).map(|position| (node.id, position.parent_id.as_str()))).collect();
	if parents.is_empty() {
		return nodes;
	}
	let (mut kept, positions): (Vec<_>, Vec<_>) = nodes.into_iter().partition(|node| !parents.contains_key(node.id));
	for position in positions {
		if let Some(parent) = kept.iter_mut().find(|node| node.id == parents[position.id]) {
			parent.power = parent.power.min(position.power);
		}
	}
	for edge in edges {
		let renamed = |id: &mut &'a str| {
			if let Some(parent) = parents.get(*id) {
				*id = parent;
			}
		};
		renamed(&mut edge.from_node_id);
		renamed(&mut edge.to_node_id);
		edge.via_node_ids.iter_mut().for_each(renamed);
		edge.via_node_ids.dedup();
	}
	kept
}

pub fn simulate_energy_flow(session: &Session, options_json: &str) -> Result<String, String> {
	let choices = Choices::parse(options_json)?;
	let view = session.electrical();
	let (nodes, wires) = (view.nodes, view.wires);

	let system_volts = component_checks::system_voltage(view);
	let ac_volts = component_checks::ac_voltage(view);
	let three_phase = nodes.iter().any(|node| node.ports.iter().any(|port| has_port_type(port, "L3")));
	let context = SolveContext { bank_volts: bank_volts(view), system_volts, ac_volts };
	let lowering = LoweringContext { wires, system_volts, ac_volts, three_phase };

	let ends = wire_ends(nodes, wires);
	let circuits: Vec<Option<Circuit>> = wires.iter().map(|wire| wire_circuit(nodes, wire)).collect();
	let open = open_ports(nodes, &ends, &circuits);

	let no_choice = NodeChoice::default();
	let mut lowered: Vec<SimNode> = nodes
		.iter()
		.zip(&open)
		.map(|(node, open)| sim_node::lower(node, choices.nodes.get(&node.id).unwrap_or(&no_choice), choices.devices.get(&node.id), open, &lowering))
		.collect();
	let nets = nets::build(&lowered, &ends, |wire| circuits[wire].is_some());
	let limits = protection::apply_limits(&mut lowered, nodes, &nets);
	let array_ids = nets::array_ids(&lowered, &nets);

	let mut network = flow::prepare(&lowered, &nets, &context);
	let order = flow::solve_order(&lowered, &nets, &mut network);
	let solution = flow::solve(&nets, &network, &order);
	let (straight, runs) = collapse(&lowered, &nets, &solution.edge_amps);

	let node_outputs: Vec<NodeOutput> = lowered.iter().enumerate().map(|(index, sim)| node_output(index, sim, &nets, &solution, &straight, &limits, &array_ids)).collect();
	let mut edges: Vec<EdgeOutput> = runs.iter().map(|run| edge_output(run, &lowered, wires, &nets, &solution)).collect();
	edges.sort_by(|a, b| (a.from_node_id, a.from_port_id, a.to_node_id, a.to_port_id, &a.id).cmp(&(b.from_node_id, b.from_port_id, b.to_node_id, b.to_port_id, &b.id)));
	let node_outputs = merge_positions(session, node_outputs, &mut edges);
	serde_json::to_string(&SimulationOutput { nodes: node_outputs, edges }).map_err(|error| error.to_string())
}
