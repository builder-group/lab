//! How a switch joins its terminals. A panel of changeover ways, a selector with a way per output, a switch with a known
//! topology in the position chosen, and otherwise a plain on-off switch.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use crate::diagram::{Port, PortRole};
use crate::simulation::classify::Circuit;
use crate::simulation::options::NodeChoice;
use crate::simulation::sim_node::{BoardPoints, Control, DeviceRole, DeviceTree, LoweringContext, OutputDevice, SimNode, Terminal, is_wired, rounded_ordinal};
use crate::switch_topology::{self, is_earth, lane, switched_conductor};
use crate::tables::archetypes::Archetype;
use crate::tables::switch_topology::{SwitchTopology, ThrowPosition};

type CircuitPorts<'p, 'd> = [(&'p Port, Circuit)];

/// Ordinals of the ports with this role, sorted and without repeats. A port without an ordinal doesn't count.
fn ordinals_with_role(ports: &CircuitPorts, role: PortRole) -> Vec<u32> {
	let mut ordinals: Vec<u32> = ports.iter().filter(|(port, _)| port.role == Some(role) && port.ordinal.is_some()).map(|(port, _)| rounded_ordinal(port)).collect();
	ordinals.sort_unstable();
	ordinals.dedup();
	ordinals
}

pub fn lower_switch(sim: &mut SimNode, ports: &CircuitPorts, choice: &NodeChoice, device_states: Option<&HashMap<String, String>>, context: &LoweringContext) {
	let node = sim.node;
	if let Some(topology) = switch_topology::topology_of(node) {
		lower_topology(sim, ports, topology, choice);
		return;
	}
	if matches!(node.effective_archetype(), Some(Archetype::Switch | Archetype::SwitchPanel)) {
		let commons = ordinals_with_role(ports, PortRole::Common);
		if !commons.is_empty() {
			lower_panel(sim, ports, &commons, device_states, context);
			return;
		}
		let outputs = ordinals_with_role(ports, PortRole::Out);
		if outputs.len() >= 2 {
			lower_selector(sim, ports, &outputs, device_states, context);
			return;
		}
	}
	lower_toggle(sim, ports, choice);
}

/// A panel of changeover switches. Each common has two positions, and ports count their positions in one run: the
/// positions of common `n` are `2n - 1` and `2n`.
fn lower_panel(sim: &mut SimNode, ports: &CircuitPorts, commons: &[u32], device_states: Option<&HashMap<String, String>>, context: &LoweringContext) {
	let node = sim.node;
	let mut tree = DeviceTree::with_root();
	let mut common_points = HashMap::new();
	let mut position_points = HashMap::new();
	for &common in commons {
		let id = format!("way-{common}");
		let (common_point, first, second) = (tree.new_set(), tree.new_set(), tree.new_set());
		let in_second = device_states.and_then(|states| states.get(&id)).map(String::as_str) == Some("2");
		tree.union(common_point, if in_second { second } else { first });
		common_points.insert(common, common_point);
		position_points.insert(2 * common - 1, first);
		position_points.insert(2 * common, second);
		let belongs = |port: &Port| {
			port.ordinal.is_some()
				&& match port.role {
					Some(PortRole::Common) => rounded_ordinal(port) == common,
					Some(PortRole::Position) => {
						let position = rounded_ordinal(port);
						position - (position >> 1) == common
					}
					_ => false,
				}
		};
		let wired = ports.iter().any(|(port, _)| belongs(port) && is_wired(node, port, context.wires));
		let port_id = ports.iter().find(|(port, _)| port.role == Some(PortRole::Common) && port.ordinal.is_some() && rounded_ordinal(port) == common).map(|(port, _)| port.id.clone());
		sim.devices.push(OutputDevice {
			id,
			label: String::new(),
			points: vec![common_point, first, second],
			state: wired.then(|| if in_second { "2" } else { "1" }.to_string()),
			control: wired.then(|| Control::select(vec![("1".to_string(), "L1".to_string()), ("2".to_string(), "L2".to_string())])),
			port_id,
			role: DeviceRole::SwitchWay,
		});
	}
	let mut points = BoardPoints::new(tree);
	for (port, circuit) in ports {
		let point = match (port.role, port.ordinal.is_some()) {
			(Some(PortRole::Common), true) => common_points.get(&rounded_ordinal(port)).copied().unwrap_or(0),
			(Some(PortRole::Position), true) => position_points.get(&rounded_ordinal(port)).copied().unwrap_or(0),
			_ => 0,
		};
		points.attach(sim, port, *circuit, point);
	}
	sim.point_terminals = points.into_point_terminals();
}

/// A selector: one way for each output, each with an input of the same ordinal if it has one. Inputs with no output of
/// their ordinal, and the lowest input whatever its ordinal, feed the common point.
fn lower_selector(sim: &mut SimNode, ports: &CircuitPorts, outputs: &[u32], device_states: Option<&HashMap<String, String>>, context: &LoweringContext) {
	let node = sim.node;
	let mut tree = DeviceTree::with_root();
	let mut inputs: BTreeMap<u32, usize> = BTreeMap::new();
	for (port, _) in ports {
		if port.role == Some(PortRole::In) && port.ordinal.is_some() && is_wired(node, port, context.wires) {
			let point = tree.new_set();
			inputs.entry(rounded_ordinal(port)).or_insert(point);
		}
	}
	for (at, (ordinal, point)) in inputs.iter().enumerate() {
		if at == 0 || !outputs.contains(ordinal) {
			tree.union(0, *point);
		}
	}

	let mut way_points = HashMap::new();
	for &output in outputs {
		let id = format!("way-{output}");
		let input_point = inputs.get(&output).copied().unwrap_or(0);
		let closed = device_states.and_then(|states| states.get(&id)).map(String::as_str) != Some("off");
		let way_point = tree.add(input_point, closed);
		way_points.insert(output, way_point);
		let carries_way = |port: &Port| port.role == Some(PortRole::Out) && port.ordinal.is_some() && rounded_ordinal(port) == output;
		let wired = ports.iter().any(|(port, _)| carries_way(port) && is_wired(node, port, context.wires));
		sim.devices.push(OutputDevice {
			id,
			label: String::new(),
			points: vec![input_point, way_point],
			state: wired.then(|| if closed { "on" } else { "off" }.to_string()),
			control: wired.then(|| Control::toggle(false)),
			port_id: ports.iter().find(|(port, _)| carries_way(port)).map(|(port, _)| port.id.clone()),
			role: DeviceRole::SwitchWay,
		});
	}

	let mut points = BoardPoints::new(tree);
	for (port, circuit) in ports {
		let point = match (port.role, port.ordinal.is_some()) {
			(Some(PortRole::In), true) => inputs.get(&rounded_ordinal(port)).copied().unwrap_or(0),
			(Some(PortRole::Out), true) => *way_points.get(&rounded_ordinal(port)).expect("no entry found for key"),
			_ => 0,
		};
		points.attach(sim, port, *circuit, point);
	}
	sim.point_terminals = points.into_point_terminals();
}

/// A plain switch. Only "off" opens it, when each port is left on its own. A multi-pole switch keeps each pole apart
/// when closed, recognised by every (circuit, ordinal) having at least two ports and there being at least two of them.
fn lower_toggle(sim: &mut SimNode, ports: &CircuitPorts, choice: &NodeChoice) {
	let on = choice.state.as_deref() != Some("off");
	sim.state = Some(if on { "on" } else { "off" }.to_string());
	sim.control = Some(Control::toggle(false));
	if !on {
		for (port, circuit) in ports {
			sim.terminals.push(Terminal::plain(*circuit));
			sim.port_terminals.insert(port.id.clone(), sim.terminals.len() - 1);
		}
		return;
	}
	if !poles_are_ordinals(ports) {
		sim.lower_per_circuit(ports, Terminal::plain);
		return;
	}
	let mut by_pole = HashMap::new();
	for (port, circuit) in ports {
		let terminal = *by_pole.entry((*circuit, port.ordinal.map_or(0, |_| rounded_ordinal(port)))).or_insert_with(|| {
			sim.terminals.push(Terminal::plain(*circuit));
			sim.terminals.len() - 1
		});
		sim.port_terminals.insert(port.id.clone(), terminal);
	}
}

fn poles_are_ordinals(ports: &CircuitPorts) -> bool {
	let mut counts: HashMap<(Circuit, u32), u32> = HashMap::new();
	for (port, circuit) in ports {
		if port.ordinal.is_none() {
			return false;
		}
		*counts.entry((*circuit, rounded_ordinal(port))).or_default() += 1;
	}
	counts.len() >= 2 && counts.values().all(|count| *count >= 2)
}

/// Which ports one position of a switch connects: groups of joined ports, and ports on a conductor the switch knows
/// with no terminal of their own.
struct Connections {
	groups: Vec<Vec<String>>,
	singles: Vec<String>,
}

fn connections(sim: &SimNode, topology: &SwitchTopology, position: &ThrowPosition) -> Connections {
	let node = sim.node;
	let terminals = switch_topology::port_terminals(node, topology);
	let conductors: BTreeSet<&str> = topology.terminals.iter().map(|terminal| terminal.conductor.as_str()).collect();
	let mut seen: BTreeSet<&str> = BTreeSet::new();
	let mut connections = Connections { groups: Vec::new(), singles: Vec::new() };
	for port in &node.ports {
		if is_earth(port) || seen.contains(port.id.as_str()) {
			continue;
		}
		let Some(terminal) = terminals.get(&port.id) else {
			if switched_conductor(port).is_some_and(|conductor| conductors.contains(conductor)) {
				connections.singles.push(port.id.clone());
			}
			continue;
		};
		let mut joined: BTreeSet<&str> = BTreeSet::from([terminal.group.as_str()]);
		loop {
			let mut grew = false;
			for join in &position.joins {
				if join.iter().any(|group| joined.contains(group.as_str())) {
					for group in join {
						grew |= joined.insert(group);
					}
				}
			}
			if !grew {
				break;
			}
		}
		let group: Vec<&Port> = node
			.ports
			.iter()
			.filter(|other| !is_earth(other) && terminals.get(&other.id).is_some_and(|their| lane(their) == lane(terminal) && joined.contains(their.group.as_str())))
			.collect();
		seen.extend(group.iter().map(|other| other.id.as_str()));
		connections.groups.push(group.into_iter().map(|other| other.id.clone()).collect());
	}
	connections
}

fn lower_topology(sim: &mut SimNode, ports: &CircuitPorts, topology: &'static SwitchTopology, choice: &NodeChoice) {
	let position = choice
		.state
		.as_deref()
		.and_then(|state| topology.positions.iter().find(|position| position.id == state))
		.or_else(|| topology.positions.iter().find(|position| !position.joins.is_empty()))
		.or(topology.positions.first())
		.expect("called `Option::unwrap()` on a `None` value");
	sim.state = Some(position.id.clone());
	sim.control = Some(Control::select(topology.positions.iter().map(|position| (position.id.clone(), position.label.clone())).collect()));

	let circuit_of: HashMap<&str, Circuit> = ports.iter().map(|(port, circuit)| (port.id.as_str(), *circuit)).collect();
	let connections = connections(sim, topology, position);
	for group in &connections.groups {
		let mut by_circuit = HashMap::new();
		for id in group {
			let Some(circuit) = circuit_of.get(id.as_str()) else { continue };
			let terminal = *by_circuit.entry(*circuit).or_insert_with(|| {
				sim.terminals.push(Terminal::plain(*circuit));
				sim.terminals.len() - 1
			});
			sim.port_terminals.insert(id.clone(), terminal);
		}
	}
	// A port with no terminal of its own stands for every port of its circuit, which then all meet.
	for id in &connections.singles {
		let Some(&circuit) = circuit_of.get(id.as_str()) else { continue };
		let shared = sim.terminals.iter().position(|terminal| terminal.circuit == circuit).unwrap_or_else(|| {
			sim.terminals.push(Terminal::plain(circuit));
			sim.terminals.len() - 1
		});
		for terminal in sim.port_terminals.values_mut() {
			if sim.terminals[*terminal].circuit == circuit {
				*terminal = shared;
			}
		}
		sim.port_terminals.insert(id.clone(), shared);
	}
	for (port, circuit) in ports {
		if !sim.port_terminals.contains_key(&port.id) {
			sim.terminals.push(Terminal::plain(*circuit));
			sim.port_terminals.insert(port.id.clone(), sim.terminals.len() - 1);
		}
	}
	sim.drop_unused_terminals();
}
