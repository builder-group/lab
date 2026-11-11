//! What's wired to a distributor's slots: the batteries behind its feed side, and the parts on its outgoing side,
//! found by walking out through protection, switches and junctions. Offered to the UI as what each slot protects.

use std::collections::{HashSet, VecDeque};

use serde::{Deserialize, Serialize};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Port, PortRole, Wire};
use crate::diagram_cache::{DiagramView, has_port_type};
use crate::fuse_positions::rename_positions_in_json;
use crate::session::Session;
use crate::sizing::netlist::{EndType, wire_ends};
use crate::spec::{DistributorTrace, component_spec};
use crate::switch_topology::{independent_throw_groups, switch_path_exists};
use crate::vehicle_side::is_shunt;

/// A walk through protection and switches gives up after it has seen this many nodes.
const MAX_NODES_THROUGH_PROTECTION: usize = 20;
const MAX_NODES_TO_APPLIANCES: usize = 200;
/// The longest series string of appliances followed.
const MAX_SERIES_LENGTH: usize = 33;

/// One part of a group.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GroupedNode {
	#[serde(rename = "nodeId")]
	pub node_id: String,
	pub label: String,
	#[serde(rename = "componentId")]
	pub component_id: String,
}

/// Something a slot could protect: one part, or a group of them that share the slot.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ConnectedComponent {
	#[serde(rename = "nodeId")]
	pub node_id: String,
	pub label: String,
	#[serde(rename = "componentId")]
	pub component_id: String,
	#[serde(rename = "portKind")]
	pub port_kind: String,
	#[serde(default, rename = "groupedNodes", skip_serializing_if = "Option::is_none")]
	pub grouped_nodes: Option<Vec<GroupedNode>>,
	#[serde(default, rename = "groupType", skip_serializing_if = "Option::is_none")]
	pub group_type: Option<String>,
	/// The node ids of each independent branch of a group.
	#[serde(default, rename = "groupedStrings", skip_serializing_if = "Option::is_none")]
	pub grouped_strings: Option<Vec<Vec<String>>>,
	/// For each selector on the way: its throws, each with the node ids only that throw reaches.
	#[serde(default, rename = "exclusiveThrows", skip_serializing_if = "Option::is_none")]
	pub exclusive_throws: Option<Vec<Vec<Vec<String>>>>,
}

impl ConnectedComponent {
	fn single(node: &DiagramNode, fallback_label: &str, port_kind: &str) -> ConnectedComponent {
		ConnectedComponent {
			node_id: node.id.clone(),
			label: display_label(node, fallback_label).to_string(),
			component_id: node.data.component_id.clone().unwrap_or_default(),
			port_kind: port_kind.to_string(),
			grouped_nodes: None,
			group_type: None,
			grouped_strings: None,
			exclusive_throws: None,
		}
	}

	fn as_grouped_node(&self) -> GroupedNode {
		GroupedNode { node_id: self.node_id.clone(), label: self.label.clone(), component_id: self.component_id.clone() }
	}
}

/// The label, or failing that the component's id, or failing that `fallback`. Empty counts as absent.
fn display_label<'a>(node: &'a DiagramNode, fallback: &'a str) -> &'a str {
	let non_empty = |text: &'a Option<String>| text.as_deref().filter(|text| !text.is_empty());
	non_empty(&node.data.label).or(non_empty(&node.data.component_id)).unwrap_or(fallback)
}

/// Labels joined with " + ", with repeats counted: "2× Battery + Fridge".
pub(crate) fn joined_labels<'a>(labels: impl Iterator<Item = &'a str>) -> String {
	let mut counted: Vec<(&str, usize)> = Vec::new();
	for label in labels {
		match counted.iter_mut().find(|(seen, _)| *seen == label) {
			Some((_, count)) => *count += 1,
			None => counted.push((label, 1)),
		}
	}
	let parts: Vec<String> = counted.into_iter().map(|(label, count)| if count > 1 { format!("{count}× {label}") } else { label.to_string() }).collect();
	parts.join(" + ")
}

fn wires_at<'a>(wires: &'a [Wire], node_id: &str) -> Vec<&'a Wire> {
	wires.iter().filter(|wire| wire.source_node_id == node_id || wire.target_node_id == node_id).collect()
}

/// The node at the other end of a wire. A wire not on `node_id` gives its source.
fn far_node<'a>(wire: &'a Wire, node_id: &str) -> &'a str {
	if wire.source_node_id == node_id { &wire.target_node_id } else { &wire.source_node_id }
}

/// The wire's port on this node. A wire not on `node_id` gives its target's.
fn port_at<'a>(wire: &'a Wire, node_id: &str) -> &'a str {
	if wire.source_node_id == node_id { &wire.source_port_id } else { &wire.target_port_id }
}

/// What the wire's end on this node counts as. A wire not on `node_id` gives its target's.
fn end_at<'a>(nodes: &'a [DiagramNode], wire: &'a Wire, node_id: &str) -> Option<EndType<'a>> {
	let (source, target) = wire_ends(nodes, wire);
	if wire.source_node_id == node_id { source } else { target }
}

fn find_node<'a>(nodes: &'a [DiagramNode], id: &str) -> Option<&'a DiagramNode> {
	nodes.iter().find(|node| node.id == id)
}

fn is_type(end: Option<EndType>, port_type: &str) -> bool {
	end.is_some_and(|end| end.port_type == Some(port_type))
}

fn is_ac_line(end: EndType) -> bool {
	matches!(end.port_type, Some("L" | "L1"))
}

fn is_dc_rail(end: EndType) -> bool {
	matches!(end.port_type, Some("DC+" | "DC-"))
}

fn distributor_trace(node: &DiagramNode) -> DistributorTrace {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor_trace.unwrap_or_default()
}

/// Protection that sits in line, so what's behind it is what the slot really feeds. A fuse on a bus doesn't count.
pub(crate) fn has_inline_protection(node: &DiagramNode) -> bool {
	if distributor_trace(node).inline_protection == Some(true) {
		return true;
	}
	let capabilities = node_capabilities(node);
	capabilities.is_inline_fuse && !(capabilities.is_busbar || capabilities.is_lynx_distributor || capabilities.is_fuse_box || capabilities.is_fused_busbar)
}

pub(crate) fn is_isolator(node: &DiagramNode) -> bool {
	distributor_trace(node).isolator == Some(true) || key_capabilities(node).is_isolation_switch
}

pub(crate) fn is_pass_through(node: &DiagramNode) -> bool {
	if distributor_trace(node).pass_through == Some(true) {
		return true;
	}
	let capabilities = node_capabilities(node);
	capabilities.is_pass_through_control || capabilities.is_wire_junction
}

/// A busbar with no protection of its own.
fn is_plain_busbar(node: &DiagramNode) -> bool {
	let capabilities = node_capabilities(node);
	capabilities.is_busbar && !capabilities.is_fused_busbar && !capabilities.is_lynx_distributor
}

fn is_bms(node: &DiagramNode) -> bool {
	node.data.component_id.as_deref().unwrap_or("").to_lowercase().contains("bms")
}

/// A battery, its category's way of saying so, or a battery's management system. None of these are loads for a slot.
fn is_battery_side(node: &DiagramNode) -> bool {
	matches!(node.data.category.as_deref(), Some("batteries" | "battery")) || key_capabilities(node).is_battery || is_bms(node)
}

fn is_dc_appliance(node: &DiagramNode) -> bool {
	if is_pass_through(node) {
		return false;
	}
	if matches!(node.data.category.as_deref(), Some("general" | "dc-outlets-switches" | "dc-appliances")) {
		return true;
	}
	let capabilities = node_capabilities(node);
	capabilities.is_dc_load || capabilities.is_dc_outlet || matches!(node.data.component_id.as_deref(), Some("custom" | "custom-dc" | "custom-ac"))
}

/// A battery bank seen through one slot: what its members share, labelled together.
fn combine_parallel(components: &[ConnectedComponent], keep_strings: bool) -> ConnectedComponent {
	let mut members = Vec::new();
	let mut strings = Vec::new();
	for component in components {
		match component.grouped_nodes.as_deref() {
			Some(grouped) if !grouped.is_empty() => members.extend_from_slice(grouped),
			_ => members.push(component.as_grouped_node()),
		}
		match component.grouped_strings.as_deref() {
			Some(grouped) if keep_strings && !grouped.is_empty() => strings.extend_from_slice(grouped),
			_ => strings.push(vec![component.node_id.clone()]),
		}
	}
	let first = &components[0];
	ConnectedComponent {
		node_id: first.node_id.clone(),
		label: joined_labels(members.iter().map(|member| member.label.as_str())),
		component_id: first.component_id.clone(),
		port_kind: first.port_kind.clone(),
		grouped_nodes: Some(members),
		group_type: Some("parallel".to_string()),
		grouped_strings: Some(strings),
		exclusive_throws: None,
	}
}

/// What a junction leads to, walking on from it as a fuse's slot would: the parts, and any selectors' throws among them.
pub(crate) fn parts_through_junction(junction: &DiagramNode, fuse_id: &str, view: DiagramView<'_>) -> (Vec<ConnectedComponent>, Vec<Vec<Vec<String>>>) {
	let reached = walk_through_protection(junction, "", fuse_id, view, &HashSet::new());
	(reached.components, reached.exclusive_throws)
}

/// The batteries a distributor's feed side reaches, one to a port, as (port id, battery or bank).
///
/// Each wire on a power-in port gets the nearest battery behind it, and the first battery in id order at that distance.
pub fn batteries_by_port(node: &DiagramNode, view: DiagramView<'_>) -> Vec<(String, ConnectedComponent)> {
	let mut wires = wires_at(view.wires, &node.id);
	wires.sort_by(|a, b| wire_order(node, a).cmp_with(&wire_order(node, b)));

	let mut claimed: HashSet<String> = HashSet::new();
	let mut by_port: Vec<(&str, Vec<ConnectedComponent>)> = Vec::new();
	for wire in wires {
		let own_port_id = port_at(wire, &node.id);
		if own_port_id.is_empty() {
			continue;
		}
		let Some(own_port) = node.port(own_port_id) else { continue };
		if !is_battery_feed_port(own_port) {
			continue;
		}
		let Some(next) = find_node(view.nodes, far_node(wire, &node.id)) else { continue };
		let Some(battery) = nearest_battery(node, next, view, &claimed) else { continue };
		claimed.insert(battery.id.clone());
		let component = ConnectedComponent::single(battery, "Battery", "DC+");
		match by_port.iter_mut().find(|(port_id, _)| *port_id == own_port_id) {
			Some((_, components)) => components.push(component),
			None => by_port.push((own_port_id, vec![component])),
		}
	}

	let mut ports: Vec<&Port> = node.ports.iter().filter(|port| is_battery_feed_port(port)).collect();
	ports.sort_by(|a, b| a.ordinal.unwrap_or(f64::INFINITY).total_cmp(&b.ordinal.unwrap_or(f64::INFINITY)));
	let mut found = Vec::new();
	for port in ports {
		let Some((_, components)) = by_port.iter().find(|(port_id, _)| *port_id == port.id) else { continue };
		let component = if let [only] = components.as_slice() { only.clone() } else { combine_parallel(components, false) };
		found.push((port.id.clone(), component));
	}
	found
}

fn is_battery_feed_port(port: &Port) -> bool {
	has_port_type(port, "DC+") && matches!(port.role, Some(PortRole::In | PortRole::Bat))
}

/// Wires are taken in order of the port they land on, then the node they come from.
struct WireOrder<'a> {
	ordinal: f64,
	port_index: i32,
	far_node: &'a str,
}

impl WireOrder<'_> {
	fn cmp_with(&self, other: &Self) -> std::cmp::Ordering {
		self.ordinal.total_cmp(&other.ordinal).then(self.port_index.cmp(&other.port_index)).then_with(|| self.far_node.cmp(other.far_node))
	}
}

fn wire_order<'a>(node: &DiagramNode, wire: &'a Wire) -> WireOrder<'a> {
	let own_port_id = port_at(wire, &node.id);
	let port = node.ports.iter().enumerate().find(|(_, port)| port.id == own_port_id);
	WireOrder {
		ordinal: port.and_then(|(_, port)| port.ordinal).unwrap_or(f64::INFINITY),
		port_index: port.map_or(-1, |(index, _)| index as i32),
		far_node: far_node(wire, &node.id),
	}
}

/// Walks out from `start`, a level at a time, until a level holds a battery. `claimed` batteries are skipped.
fn nearest_battery<'a>(from: &'a DiagramNode, start: &'a DiagramNode, view: DiagramView<'a>, claimed: &HashSet<String>) -> Option<&'a DiagramNode> {
	if key_capabilities(start).is_battery {
		return Some(start);
	}
	let mut seen: HashSet<&str> = HashSet::from([from.id.as_str(), start.id.as_str()]);
	let mut level = vec![start.id.as_str()];
	while !level.is_empty() {
		let mut next_level = Vec::new();
		let mut batteries: Vec<&DiagramNode> = Vec::new();
		for &node_id in &level {
			for wire in wires_at(view.wires, node_id) {
				let (source, target) = wire_ends(view.nodes, wire);
				if !is_type(source, "DC+") && !is_type(target, "DC+") {
					continue;
				}
				let far = far_node(wire, node_id);
				if seen.contains(far) || claimed.contains(far) {
					continue;
				}
				seen.insert(far);
				let Some(node) = find_node(view.nodes, far) else { continue };
				if key_capabilities(node).is_battery {
					batteries.push(node);
				} else if conducts_toward_battery(node) {
					next_level.push(far);
				}
			}
		}
		if let Some(first) = batteries.into_iter().min_by(|a, b| a.id.cmp(&b.id)) {
			return Some(first);
		}
		level = next_level;
	}
	None
}

fn conducts_toward_battery(node: &DiagramNode) -> bool {
	has_inline_protection(node) || is_isolator(node) || is_shunt(node) || is_plain_busbar(node) || is_pass_through(node) || is_bms(node)
}

/// A selector's throws as a walk meets them: which throws of which selector this branch is only on.
#[derive(Clone, Debug)]
struct ThrowsTaken {
	selector: usize,
	throws: Vec<usize>,
}

/// A node still to visit, entered by this port.
struct Branch<'a> {
	node_id: &'a str,
	entry_port: &'a str,
	taken: Option<ThrowsTaken>,
}

/// What a walk found behind one wire.
#[derive(Default)]
struct Reached {
	components: Vec<ConnectedComponent>,
	strings: Vec<Vec<String>>,
	exclusive_throws: Vec<Vec<Vec<String>>>,
}

/// The selector at this node, if the walk has just met one: its throws, as lists of its ports.
struct SelectorHere {
	index: usize,
	throws: Vec<Vec<String>>,
}

/// Looks for a selector at `node` among the ports these wires leave by. Only ports with somewhere new to go count.
fn selector_among<'a>(node: &DiagramNode, entry_port: &str, wires: &[&'a Wire], seen: &HashSet<&str>, claimed: &HashSet<String>, exclusive_throws: &mut Vec<Vec<Vec<String>>>) -> Option<SelectorHere> {
	let mut candidates: Vec<String> = Vec::new();
	for wire in wires {
		let far = far_node(wire, &node.id);
		let own_port = port_at(wire, &node.id);
		if seen.contains(far) || claimed.contains(far) || candidates.iter().any(|port| port == own_port) {
			continue;
		}
		candidates.push(own_port.to_string());
	}
	let throws = independent_throw_groups(node, (!entry_port.is_empty()).then_some(entry_port), &candidates)?;
	let index = exclusive_throws.len();
	exclusive_throws.push(vec![Vec::new(); throws.len()]);
	Some(SelectorHere { index, throws })
}

/// Which throws a wire leaving by this port is on: those of the selector here, or else whatever the branch already had.
fn throws_taken(selector: &Option<SelectorHere>, inherited: &Option<ThrowsTaken>, own_port: &str) -> Option<ThrowsTaken> {
	match selector {
		Some(selector) => {
			let throws = (0..selector.throws.len()).filter(|&throw| selector.throws[throw].iter().any(|port| port == own_port)).collect();
			Some(ThrowsTaken { selector: selector.index, throws })
		}
		None => inherited.clone(),
	}
}

/// Drops selectors where fewer than two throws actually lead anywhere.
fn keep_real_selectors(exclusive_throws: &mut Vec<Vec<Vec<String>>>) {
	exclusive_throws.retain(|throws| throws.iter().filter(|nodes| !nodes.is_empty()).count() >= 2);
}

/// Everything behind a piece of inline protection or an isolator, as far as the first thing that isn't one.
fn walk_through_protection(start: &DiagramNode, entry_port: &str, origin_id: &str, view: DiagramView<'_>, claimed: &HashSet<String>) -> Reached {
	let mut reached = Reached::default();
	let mut seen: HashSet<&str> = HashSet::from([start.id.as_str(), origin_id]);
	let mut queue = VecDeque::from([Branch { node_id: &start.id, entry_port, taken: None }]);
	while let Some(branch) = queue.pop_front() {
		let Some(node) = find_node(view.nodes, branch.node_id) else { continue };
		let wires: Vec<&Wire> = wires_at(view.wires, branch.node_id)
			.into_iter()
			.filter(|wire| {
				let (source, target) = wire_ends(view.nodes, wire);
				let carries = |end: Option<EndType>| end.is_some_and(|end| end.port_type == Some("DC+") || is_ac_line(end));
				(carries(source) || carries(target)) && switch_path_exists(node, branch.entry_port, port_at(wire, branch.node_id))
			})
			.collect();
		let selector = if branch.taken.is_none() { selector_among(node, branch.entry_port, &wires, &seen, claimed, &mut reached.exclusive_throws) } else { None };
		for wire in &wires {
			let far = far_node(wire, branch.node_id);
			if seen.contains(far) || claimed.contains(far) {
				continue;
			}
			seen.insert(far);
			let Some(next) = find_node(view.nodes, far) else { continue };
			if is_battery_side(next) {
				continue;
			}
			let taken = throws_taken(&selector, &branch.taken, port_at(wire, branch.node_id));
			if has_inline_protection(next) || is_isolator(next) || is_shunt(next) || is_pass_through(next) {
				queue.push_back(Branch { node_id: far, entry_port: port_at(wire, far), taken });
			} else if !is_plain_busbar(next) {
				if let Some(taken) = taken {
					for throw in taken.throws {
						reached.exclusive_throws[taken.selector][throw].push(far.to_string());
					}
				}
				reached.components.push(ConnectedComponent::single(next, "Unknown", "DC+"));
			}
		}
		if seen.len() > MAX_NODES_THROUGH_PROTECTION {
			break;
		}
	}
	keep_real_selectors(&mut reached.exclusive_throws);
	reached
}

/// What one port or wire of a distributor feeds, while it's being gathered.
struct PortLoads {
	key: String,
	components: Vec<ConnectedComponent>,
	exclusive_throws: Vec<Vec<Vec<String>>>,
}

/// What a distributor's outgoing side feeds, one to a port, as (port id, part or group). A wire on no port stands for itself.
pub fn components_by_port(node: &DiagramNode, view: DiagramView<'_>) -> Vec<(String, ConnectedComponent)> {
	let mut claimed: HashSet<String> = HashSet::new();
	let mut by_port: Vec<PortLoads> = Vec::new();
	for wire in wires_at(view.wires, &node.id) {
		if wire.connection_type.as_deref() == Some("direct") {
			continue;
		}
		let far = far_node(wire, &node.id);
		if claimed.contains(far) {
			continue;
		}
		let Some(next) = find_node(view.nodes, far) else { continue };
		let Some(own_end) = end_at(view.nodes, wire, &node.id) else { continue };
		let port_kind = if own_end.port_type == Some("DC+") {
			"DC+"
		} else if is_ac_line(own_end) {
			"L"
		} else {
			continue;
		};
		if is_battery_side(next) {
			continue;
		}
		let (components, exclusive_throws) = if has_inline_protection(next) || is_isolator(next) {
			let reached = walk_through_protection(next, port_at(wire, far), &node.id, view, &claimed);
			claimed.extend(reached.components.iter().map(|component| component.node_id.clone()));
			(reached.components, reached.exclusive_throws)
		} else {
			if is_shunt(next) || is_plain_busbar(next) {
				continue;
			}
			claimed.insert(far.to_string());
			(vec![ConnectedComponent::single(next, "Unknown", port_kind)], Vec::new())
		};
		if components.is_empty() {
			continue;
		}
		let own_port = port_at(wire, &node.id);
		let key = if own_port.is_empty() { format!("__wire_{}", wire.id) } else { own_port.to_string() };
		match by_port.iter_mut().find(|loads| loads.key == key) {
			Some(loads) => {
				loads.components.extend(components);
				loads.exclusive_throws.extend(exclusive_throws);
			}
			None => by_port.push(PortLoads { key, components, exclusive_throws }),
		}
	}
	by_port
		.into_iter()
		.map(|mut loads| {
			let component = if loads.components.len() == 1 {
				loads.components.remove(0)
			} else {
				let mut combined = combine_parallel(&loads.components, true);
				if !loads.exclusive_throws.is_empty() {
					combined.exclusive_throws = Some(loads.exclusive_throws);
				}
				combined
			};
			(loads.key, component)
		})
		.collect()
}

/// Appliances in series after `start`: from each, along its negative to the one appliance whose positive that reaches.
/// Stops at a fork. Each appliance found joins `components`. Gives the ids in order, `start` first.
fn series_after<'a>(start: &'a str, view: DiagramView<'a>, seen: &mut HashSet<&'a str>, claimed: &HashSet<String>, components: &mut Vec<ConnectedComponent>) -> Vec<String> {
	let mut chain = vec![start.to_string()];
	let mut current = start;
	while let Some(node) = find_node(view.nodes, current) {
		let mut visited: HashSet<&str> = HashSet::from([node.id.as_str()]);
		let mut queue: VecDeque<(&str, bool)> = VecDeque::new();
		for wire in wires_at(view.wires, &node.id) {
			if !is_type(end_at(view.nodes, wire, &node.id), "DC-") {
				continue;
			}
			let far = far_node(wire, &node.id);
			if !visited.contains(far) {
				queue.push_back((far, is_type(end_at(view.nodes, wire, far), "DC+")));
			}
		}
		let mut candidates: Vec<&str> = Vec::new();
		while let Some((node_id, on_positive)) = queue.pop_front() {
			if !visited.insert(node_id) {
				continue;
			}
			let Some(reached) = find_node(view.nodes, node_id) else { continue };
			if is_battery_side(reached) {
				continue;
			}
			if is_dc_appliance(reached) {
				if on_positive && !seen.contains(node_id) && !claimed.contains(node_id) {
					candidates.push(node_id);
				}
			} else if is_pass_through(reached) {
				for wire in wires_at(view.wires, node_id) {
					let far = far_node(wire, node_id);
					if visited.contains(far) {
						continue;
					}
					let far_end = end_at(view.nodes, wire, far);
					if far_end.is_some_and(is_dc_rail) {
						queue.push_back((far, is_type(far_end, "DC+")));
					}
				}
			}
		}
		let [next] = candidates.as_slice() else { break };
		let next = *next;
		seen.insert(next);
		if let Some(appliance) = find_node(view.nodes, next) {
			components.push(ConnectedComponent::single(appliance, "Unknown", "DC+"));
		}
		chain.push(next.to_string());
		current = next;
		if chain.len() >= MAX_SERIES_LENGTH {
			break;
		}
	}
	chain
}

/// Every appliance on the positive side from `start`, through pass-through controls, each with its series string.
fn walk_to_appliances<'a>(start: &'a DiagramNode, entry_port: &'a str, origin_id: &'a str, view: DiagramView<'a>, claimed: &HashSet<String>) -> Reached {
	let mut reached = Reached::default();
	let mut seen: HashSet<&str> = HashSet::from([start.id.as_str(), origin_id]);
	if is_dc_appliance(start) {
		reached.components.push(ConnectedComponent::single(start, "Unknown", "DC+"));
		let string = series_after(&start.id, view, &mut seen, claimed, &mut reached.components);
		reached.strings.push(string);
	}
	let mut queue = VecDeque::from([Branch { node_id: &start.id, entry_port, taken: None }]);
	while let Some(branch) = queue.pop_front() {
		let Some(node) = find_node(view.nodes, branch.node_id) else { continue };
		let wires: Vec<&Wire> = wires_at(view.wires, branch.node_id)
			.into_iter()
			.filter(|wire| is_type(end_at(view.nodes, wire, branch.node_id), "DC+") && switch_path_exists(node, branch.entry_port, port_at(wire, branch.node_id)))
			.collect();
		let selector = if branch.taken.is_none() { selector_among(node, branch.entry_port, &wires, &seen, claimed, &mut reached.exclusive_throws) } else { None };
		for wire in &wires {
			let far = far_node(wire, branch.node_id);
			if seen.contains(far) || claimed.contains(far) {
				continue;
			}
			let Some(next) = find_node(view.nodes, far) else { continue };
			if is_battery_side(next) || !is_type(end_at(view.nodes, wire, far), "DC+") {
				continue;
			}
			seen.insert(far);
			let taken = throws_taken(&selector, &branch.taken, port_at(wire, branch.node_id));
			let entry_port = port_at(wire, far);
			if is_pass_through(next) {
				queue.push_back(Branch { node_id: far, entry_port, taken });
			} else if is_dc_appliance(next) {
				reached.components.push(ConnectedComponent::single(next, "Unknown", "DC+"));
				let string = series_after(far, view, &mut seen, claimed, &mut reached.components);
				if let Some(taken) = &taken {
					for &throw in &taken.throws {
						reached.exclusive_throws[taken.selector][throw].extend_from_slice(&string);
					}
				}
				reached.strings.push(string);
				queue.push_back(Branch { node_id: far, entry_port, taken });
			}
		}
		if seen.len() > MAX_NODES_TO_APPLIANCES {
			break;
		}
	}
	keep_real_selectors(&mut reached.exclusive_throws);
	reached
}

/// Appliances that share a slot. Any string longer than one means they're wired in series.
fn combine_appliances(reached: &Reached) -> ConnectedComponent {
	let group_type = if reached.strings.iter().any(|string| string.len() >= 2) { "series" } else { "parallel" };
	let first = &reached.components[0];
	ConnectedComponent {
		node_id: first.node_id.clone(),
		label: joined_labels(reached.components.iter().map(|component| component.label.as_str())),
		component_id: first.component_id.clone(),
		port_kind: "DC+".to_string(),
		grouped_nodes: Some(reached.components.iter().map(ConnectedComponent::as_grouped_node).collect()),
		group_type: Some(group_type.to_string()),
		grouped_strings: Some(reached.strings.clone()),
		exclusive_throws: (!reached.exclusive_throws.is_empty()).then(|| reached.exclusive_throws.clone()),
	}
}

/// The DC appliances a distributor's outgoing side feeds, a part or a group to each wire.
pub fn dc_appliances(node: &DiagramNode, view: DiagramView<'_>) -> Vec<ConnectedComponent> {
	let mut claimed: HashSet<String> = HashSet::new();
	let mut found = Vec::new();
	for wire in wires_at(view.wires, &node.id) {
		if wire.connection_type.as_deref() == Some("direct") {
			continue;
		}
		let far = far_node(wire, &node.id);
		if claimed.contains(far) {
			continue;
		}
		let Some(next) = find_node(view.nodes, far) else { continue };
		if !is_type(end_at(view.nodes, wire, &node.id), "DC+") || is_battery_side(next) {
			continue;
		}
		let through_control = is_pass_through(next);
		if !through_control && !is_dc_appliance(next) {
			continue;
		}
		let reached = walk_to_appliances(next, port_at(wire, far), &node.id, view, &claimed);
		match reached.components.as_slice() {
			[] if through_control => {}
			[only] if through_control => {
				claimed.insert(only.node_id.clone());
				found.push(only.clone());
			}
			[] | [_] => {
				claimed.insert(far.to_string());
				found.push(ConnectedComponent::single(next, "Unknown", "DC+"));
			}
			components => {
				claimed.extend(components.iter().map(|component| component.node_id.clone()));
				found.push(combine_appliances(&reached));
			}
		}
	}
	found
}

/// Runs a finder on a node and whatever positions were split from it, keeps the first entry per node, and gives the JSON,
/// with position nodes named as the user knows them.
fn find_connected<'a>(session: &'a Session, node_id: &str, finder: impl Fn(&'a DiagramNode, DiagramView<'a>) -> Vec<ConnectedComponent>) -> Result<String, String> {
	let view = session.electrical();
	if !view.nodes.iter().any(|node| node.id == node_id) {
		return Err(format!("no node \"{node_id}\" in this diagram"));
	}
	let positions = session.positions.iter().filter(|position| position.parent_id == node_id).map(|position| position.id.as_str());
	let mut found: Vec<ConnectedComponent> = Vec::new();
	for id in std::iter::once(node_id).chain(positions) {
		let Some(node) = find_node(view.nodes, id) else { continue };
		for component in finder(node, view) {
			if !found.iter().any(|existing| existing.node_id == component.node_id) {
				found.push(component);
			}
		}
	}
	let json = serde_json::to_string(&found).expect("these types always serialize");
	Ok(if session.is_split() { rename_positions_in_json(&session.positions, json) } else { json })
}

fn without_ports(found: Vec<(String, ConnectedComponent)>) -> Vec<ConnectedComponent> {
	found.into_iter().map(|(_, component)| component).collect()
}

pub fn find_connected_batteries(session: &Session, node_id: &str) -> Result<String, String> {
	find_connected(session, node_id, |node, view| without_ports(batteries_by_port(node, view)))
}

pub fn find_connected_components(session: &Session, node_id: &str) -> Result<String, String> {
	find_connected(session, node_id, |node, view| without_ports(components_by_port(node, view)))
}

pub fn find_connected_dc_appliances(session: &Session, node_id: &str) -> Result<String, String> {
	find_connected(session, node_id, dc_appliances)
}
