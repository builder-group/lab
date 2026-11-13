//! Which topology a switch node has, which terminal each port lands on, and whether current can pass
//! between two ports, and how a selector's ports split into throws.

use std::collections::BTreeMap;

use serde::Serialize;

use crate::capabilities::node_capabilities;
use crate::diagram::{DiagramNode, Port, PortRole};
use crate::tables::switch_topology::{self, SwitchTopology, Terminal};

/// What a port's conductor counts as on a switch. L1 is L, and SENSE is SIG. Custom and PV ports don't count.
pub fn switched_conductor(port: &Port) -> Option<&str> {
	if port.custom.is_some() {
		return None;
	}
	match port.port_type.as_deref()? {
		"" | "PV+" | "PV-" => None,
		"L" | "L1" => Some("L"),
		"SIG" | "SENSE" => Some("SIG"),
		other => Some(other),
	}
}

/// A switch's topology: set on the node, fixed for the component, or worked out from a selector's terminals.
pub fn topology_of(node: &DiagramNode) -> Option<&'static SwitchTopology> {
	let chosen = node.data.extra.get("switchTopology").and_then(|value| value.as_str()).and_then(switch_topology::find);
	if chosen.is_some() {
		return chosen;
	}
	let fixed = switch_topology::component_topology_id(node.component_key()).and_then(switch_topology::find);
	if fixed.is_some() {
		return fixed;
	}
	if !node_capabilities(node).is_selector_switch {
		return None;
	}
	switch_topology::find(selector_topology_id(node)?)
}

fn selector_topology_id(node: &DiagramNode) -> Option<&'static str> {
	let count = |conductor: &str, role: PortRole| node.ports.iter().filter(|port| switched_conductor(port) == Some(conductor) && port.role == Some(role)).count();
	let dc_ports = node.ports.iter().filter(|port| port.port_type.as_deref() == Some("DC+")).count();

	if dc_ports <= 1 {
		let is_split = count("L2", PortRole::In) > 0;
		return match count("L", PortRole::In) {
			2 => Some(if is_split { "ac-source-2-split" } else { "ac-source-2" }),
			3 => Some(if is_split { "ac-source-3-split" } else { "ac-source-3" }),
			4 => Some("ac-source-4"),
			_ => None,
		};
	}
	if count("DC+", PortRole::Position) != 2 {
		return None;
	}
	match count("DC+", PortRole::Common) {
		1 => Some("selector-4-position"),
		2 => Some("dual-circuit"),
		_ => None,
	}
}

/// Which terminal of the topology each port of the node lands on, by port id.
///
/// Ports with an ordinal go first, and take the terminals of their conductor, role and ordinal in turn: the nth such
/// port gets the nth such terminal, and a surplus port gets none. A terminal without an ordinal counts as ordinal 1.
/// Ports without an ordinal then take the first free terminal of their conductor and role, whatever its ordinal.
/// A repeated port id keeps the last terminal it was given, and the earlier one stays taken.
pub fn port_terminals<'t>(node: &DiagramNode, topology: &'t SwitchTopology) -> BTreeMap<String, &'t Terminal> {
	let mut slots: BTreeMap<(&str, &str, u32), Vec<usize>> = BTreeMap::new();
	for (index, terminal) in topology.terminals.iter().enumerate() {
		slots.entry((&terminal.conductor, &terminal.role, terminal.ordinal.unwrap_or(1))).or_default().push(index);
	}

	let mut taken = vec![false; topology.terminals.len()];
	let mut assigned = BTreeMap::new();
	let mut arrivals: BTreeMap<(&str, &str, u32), usize> = BTreeMap::new();
	for port in &node.ports {
		let (Some(role), Some(ordinal)) = (port.role, port.ordinal) else {
			continue;
		};
		let slot = (switched_conductor(port).unwrap_or(""), role.as_str(), ordinal.round() as u32);
		let arrival = arrivals.entry(slot).or_insert(0);
		let turn = *arrival;
		*arrival += 1;
		if let Some(&index) = slots.get(&slot).and_then(|indices| indices.get(turn)) {
			taken[index] = true;
			assigned.insert(port.id.clone(), &topology.terminals[index]);
		}
	}

	for port in &node.ports {
		let (Some(role), None) = (port.role, port.ordinal) else {
			continue;
		};
		let conductor = switched_conductor(port).unwrap_or("");
		let free = topology.terminals.iter().enumerate().find(|(index, terminal)| !taken[*index] && terminal.conductor == conductor && terminal.role == role.as_str());
		if let Some((index, terminal)) = free {
			taken[index] = true;
			assigned.insert(port.id.clone(), terminal);
		}
	}
	assigned
}

/// The circuit a terminal belongs to: its lane if it names one, and otherwise its conductor.
pub fn lane(terminal: &Terminal) -> &str {
	terminal.lane.as_deref().unwrap_or(&terminal.conductor)
}

#[derive(Serialize)]
pub struct TerminalGroup<'t> {
	pub group: &'t str,
	pub lane: &'t str,
}

/// The group and lane of each port that lands on a terminal. Empty for a node with no topology.
pub fn resolve_terminal_groups(node: &DiagramNode) -> BTreeMap<String, TerminalGroup<'static>> {
	let Some(topology) = topology_of(node) else {
		return BTreeMap::new();
	};
	port_terminals(node, topology).into_iter().map(|(port, terminal)| (port, TerminalGroup { group: &terminal.group, lane: lane(terminal) })).collect()
}

/// Whether two ports are throws of one circuit that no position of the switch joins, so only one is ever live.
pub fn are_alternative_throws(node: &DiagramNode, a: &str, b: &str) -> bool {
	if a.is_empty() || b.is_empty() || a == b {
		return false;
	}
	let Some(topology) = topology_of(node) else {
		return false;
	};
	let terminals = port_terminals(node, topology);
	let (Some(from), Some(to)) = (terminals.get(a), terminals.get(b)) else {
		return false;
	};
	lane(from) == lane(to) && !switch_path_exists(node, a, b)
}

/// Whether current can pass between two ports of a node.
///
/// Anything this can't place counts as connected: an empty id, a port the node doesn't have, or a port on no terminal.
pub fn switch_path_exists(node: &DiagramNode, a: &str, b: &str) -> bool {
	if a.is_empty() || b.is_empty() || a == b {
		return true;
	}
	let Some(topology) = topology_of(node) else {
		return pass_through_path_exists(node, a, b);
	};
	let (Some(port_a), Some(port_b)) = (find_port(node, a), find_port(node, b)) else {
		return true;
	};
	match (is_earth(port_a), is_earth(port_b)) {
		(true, true) => return true,
		(false, false) => {}
		_ => return false,
	}
	let terminals = port_terminals(node, topology);
	let (Some(from), Some(to)) = (terminals.get(a), terminals.get(b)) else {
		return true;
	};
	lane(from) == lane(to) && any_position_joins(topology, &from.group, &to.group)
}

/// How these ports of a selector split into throws, where only one throw is live at a time: a list of ports per throw,
/// each throw also holding whatever ports aren't on a throw at all. Ports whose groups some position joins are one throw.
/// `None` if the node has no topology, or the ports don't amount to two throws. The entry port's own group isn't a throw.
pub fn independent_throw_groups(node: &DiagramNode, entry_port: Option<&str>, ports: &[String]) -> Option<Vec<Vec<String>>> {
	if ports.len() < 2 {
		return None;
	}
	let topology = topology_of(node)?;
	let terminals = port_terminals(node, topology);
	let entry_group = entry_port.and_then(|port| terminals.get(port)).map(|terminal| terminal.group.as_str());

	let mut groups: Vec<&str> = Vec::new();
	let mut ports_by_group: BTreeMap<&str, Vec<String>> = BTreeMap::new();
	let mut unswitched: Vec<String> = Vec::new();
	for port in ports {
		let terminal = find_port(node, port).filter(|found| !is_earth(found)).and_then(|_| terminals.get(port.as_str()));
		match terminal.map(|terminal| terminal.group.as_str()).filter(|group| Some(*group) != entry_group) {
			Some(group) => {
				if !ports_by_group.contains_key(group) {
					groups.push(group);
				}
				ports_by_group.entry(group).or_default().push(port.clone());
			}
			None => unswitched.push(port.clone()),
		}
	}
	if ports_by_group.len() < 2 {
		return None;
	}

	let mut parent: BTreeMap<&str, &str> = groups.iter().map(|&group| (group, group)).collect();
	for (index, &a) in groups.iter().enumerate() {
		for &b in &groups[index + 1..] {
			if !any_position_joins(topology, a, b) {
				continue;
			}
			let (root_a, root_b) = (group_root(&parent, a), group_root(&parent, b));
			if root_a != root_b {
				parent.insert(root_a, root_b);
			}
		}
	}

	let mut roots: Vec<&str> = Vec::new();
	let mut ports_by_root: BTreeMap<&str, Vec<String>> = BTreeMap::new();
	for &group in &groups {
		let root = group_root(&parent, group);
		if !ports_by_root.contains_key(root) {
			roots.push(root);
		}
		ports_by_root.entry(root).or_default().extend_from_slice(&ports_by_group[group]);
	}
	if ports_by_root.len() < 2 {
		return None;
	}
	Some(
		roots
			.iter()
			.map(|root| {
				let mut throw = ports_by_root.remove(root).expect("a root of its own group");
				throw.extend_from_slice(&unswitched);
				throw
			})
			.collect(),
	)
}

fn group_root<'a>(parent: &BTreeMap<&'a str, &'a str>, group: &'a str) -> &'a str {
	let mut root = group;
	while let Some(&next) = parent.get(root) {
		if next == root {
			break;
		}
		root = next;
	}
	root
}

/// Whether some single position joins the two groups. A position's join lists don't chain, either within a position or
/// from one position to the next: those are moments in time, not one network.
fn any_position_joins(topology: &SwitchTopology, a: &str, b: &str) -> bool {
	let joined = |join: &Vec<String>| join.iter().any(|group| group == a) && join.iter().any(|group| group == b);
	a == b || topology.positions.iter().any(|position| position.joins.iter().any(joined))
}

/// Whether two ports stay joined whichever position the switch is in. Anything without a say in it counts as joined: no
/// topology, an earth, a port on no terminal, or the same port twice.
pub fn joined_in_every_position(node: &DiagramNode, a: &str, b: &str) -> bool {
	if !switch_path_exists(node, a, b) {
		return false;
	}
	if a == b {
		return true;
	}
	let Some(topology) = topology_of(node) else { return true };
	let Some(entry) = find_port(node, a).filter(|port| !is_earth(port)) else { return true };
	let terminals = port_terminals(node, topology);
	let Some(entry_terminal) = terminals.get(entry.id.as_str()) else { return true };
	let Some(other) = terminals.get(b) else { return false };
	topology.positions.iter().all(|position| {
		let mut groups: Vec<&str> = vec![entry_terminal.group.as_str()];
		loop {
			let before = groups.len();
			for join in &position.joins {
				if join.iter().any(|group| groups.contains(&group.as_str())) {
					for group in join {
						if !groups.contains(&group.as_str()) {
							groups.push(group);
						}
					}
				}
			}
			if groups.len() == before {
				break;
			}
		}
		lane(other) == lane(entry_terminal) && groups.contains(&other.group.as_str())
	})
}

/// The same question for a node without a topology. Only a pass-through control can separate its ports, when they are on
/// different ordinals and at least one of them has an ordinal that stands for a separate circuit.
pub fn pass_through_path_exists(node: &DiagramNode, a: &str, b: &str) -> bool {
	if !node_capabilities(node).is_pass_through_control {
		return true;
	}
	let (Some(port_a), Some(port_b)) = (find_port(node, a), find_port(node, b)) else {
		return true;
	};
	let (Some(ordinal_a), Some(ordinal_b)) = (port_a.ordinal, port_b.ordinal) else {
		return true;
	};
	ordinal_a == ordinal_b || !(ordinals_are_circuits(node, port_a) || ordinals_are_circuits(node, port_b))
}

/// Whether the ordinals among this port's type look like separate circuits: at least two ordinals, each with more than one
/// port, such as an in and an out. The name is a reading of the rule, which nothing states. Ordinals are compared unrounded
/// here, unlike in `port_terminals`, and a missing type counts as a type of its own.
pub fn ordinals_are_circuits(node: &DiagramNode, port: &Port) -> bool {
	if port.ordinal.is_none() {
		return false;
	}
	let mut ports_per_ordinal: Vec<(f64, usize)> = Vec::new();
	for ordinal in node.ports.iter().filter(|other| other.port_type == port.port_type).filter_map(|other| other.ordinal) {
		match ports_per_ordinal.iter_mut().find(|(seen, _)| *seen == ordinal) {
			Some((_, count)) => *count += 1,
			None => ports_per_ordinal.push((ordinal, 1)),
		}
	}
	ports_per_ordinal.len() >= 2 && ports_per_ordinal.iter().all(|(_, count)| *count > 1)
}

fn find_port<'n>(node: &'n DiagramNode, id: &str) -> Option<&'n Port> {
	node.ports.iter().find(|port| port.id == id)
}

/// PE and GND ports, which a switch never interrupts. Unlike `Port::is_ground` this takes in PE and leaves out custom ports.
pub fn is_earth(port: &Port) -> bool {
	port.custom.is_none() && matches!(port.port_type.as_deref(), Some("PE" | "GND"))
}
