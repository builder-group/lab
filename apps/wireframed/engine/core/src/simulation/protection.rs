//! The most current protection lets through to a source or load, found by walking out from it along the wires. Where the
//! walk stops depends on which way it's looking for energy: a source looks for what it feeds, a load for what feeds it.

use serde_json::Value;

use crate::capabilities::key_capabilities;
use crate::diagram::{ComponentProperty, DiagramNode, DistributorFuse};
use crate::jsinterop::{parse_float, value_to_string};
use crate::property_registry::property_number;
use crate::property_values::extract_leading_number;
use crate::simulation::classify::{Circuit, NodeKind};
use crate::simulation::nets::{NetEdge, Nets};
use crate::simulation::ratings::property_id;
use crate::simulation::sim_node::SimNode;

/// How far a walk goes before giving up.
const MAX_STEPS: u32 = 4096;

fn minimum(a: f64, b: f64) -> f64 {
	if b.is_nan() {
		a
	} else if a < b {
		a
	} else {
		b
	}
}

/// A node's ports that are on a terminal, with its circuit. A port without a terminal ends the list's use only by being left out.
fn circuits_on_ports<'n>(node: &'n SimNode) -> impl Iterator<Item = (&'n str, Circuit)> {
	node.node.ports.iter().filter_map(|port| {
		let terminal = *node.port_terminals.get(&port.id)?;
		Some((port.id.as_str(), node.terminals[terminal].circuit))
	})
}

struct Walk<'w, 'd> {
	nodes: &'w [SimNode<'d>],
	diagram_nodes: &'d [DiagramNode],
	nets: &'w Nets<'d>,
	root: usize,
	from_source: bool,
	visited: Vec<bool>,
	steps: u32,
	limit: Option<f64>,
}

impl Walk<'_, '_> {
	fn record(&mut self, cap: f64) {
		if cap.is_finite() {
			self.limit = Some(self.limit.map_or(cap, |limit| minimum(limit, cap)));
		}
	}

	fn far_end<'e>(edge: &'e NetEdge, node: usize, port: &str) -> Option<(usize, &'e str)> {
		if edge.from_node == node && edge.from_port == port {
			Some((edge.to_node, edge.to_port))
		} else if edge.to_node == node && edge.to_port == port {
			Some((edge.from_node, edge.from_port))
		} else {
			None
		}
	}

	fn walk(&mut self, node: usize, port: &str, cap: f64) {
		let (nets, nodes) = (self.nets, self.nodes);
		for &edge in &nets.node_edges[node] {
			let Some((next, entry)) = Self::far_end(&nets.edges[edge], node, port) else { continue };
			if self.visited[next] || self.steps >= MAX_STEPS {
				continue;
			}
			self.steps += 1;
			let sim = &nodes[next];
			let Some(&terminal) = sim.port_terminals.get(entry) else { continue };
			let terminal = &sim.terminals[terminal];
			let passes = match sim.kind {
				NodeKind::Storage => false,
				NodeKind::Converter if self.from_source => !terminal.is_input,
				NodeKind::Converter => terminal.output.is_none(),
				NodeKind::Distribution if !self.from_source && sim.is_plain_distribution => true,
				NodeKind::Distribution => {
					let way = self.way_rating(sim, entry);
					self.record(way.map_or(cap, |way| minimum(cap, way)));
					continue;
				}
				NodeKind::Load => !self.from_source,
				NodeKind::Passive => continue,
				NodeKind::Source => self.from_source,
				NodeKind::Switch | NodeKind::Protection | NodeKind::Junction => true,
			};
			if !passes {
				self.record(cap);
				continue;
			}
			self.visited[next] = true;
			let own_rating = (sim.is_breakerlike && !has_no_own_limit(sim.node)).then(|| device_rating(sim.node, self.diagram_nodes[self.root].id.as_str())).flatten().filter(|rating| *rating > 0.0 && rating.is_finite());
			let onward = own_rating.map_or(cap, |rating| minimum(cap, rating));
			for (other, circuit) in circuits_on_ports(sim).collect::<Vec<_>>() {
				if circuit != terminal.circuit {
					continue;
				}
				if other == entry {
					self.walk(next, other, cap);
				} else if sim.kind != NodeKind::Switch || crate::switch_topology::switch_path_exists(sim.node, entry, other) {
					self.walk(next, other, onward);
				}
			}
			self.visited[next] = false;
		}
	}

	/// What a board port's way allows: its breaker's rating, or else what the board says of its slot for this load.
	fn way_rating(&self, sim: &SimNode, port: &str) -> Option<f64> {
		if !sim.devices.is_empty()
			&& let Some(rating) = sim.port_amps.get(port)
		{
			return Some(*rating);
		}
		limit_at_board_way(sim.node, self.diagram_nodes[self.root].id.as_str(), self.diagram_nodes).filter(|rating| *rating > 0.0 && rating.is_finite())
	}
}

/// The limit protection puts on one settable source or load. Sources and loads with no control have none.
fn node_limit(nodes: &[SimNode], diagram_nodes: &[DiagramNode], nets: &Nets, root: usize) -> Option<f64> {
	let sim = &nodes[root];
	if !sim.control.as_ref().is_some_and(|control| control.settable_amps) {
		return None;
	}
	let mut walk = Walk { nodes, diagram_nodes, nets, root, from_source: sim.kind == NodeKind::Source, visited: vec![false; nodes.len()], steps: 0, limit: None };
	walk.visited[root] = true;
	for (port, circuit) in circuits_on_ports(sim).collect::<Vec<_>>() {
		if circuit.is_line() || !sim.hybrid_source {
			walk.walk(root, port, f64::INFINITY);
		}
	}
	walk.limit
}

/// Caps each settable part's current at what its protection allows, and marks it fuse-limited if that lowered it. Gives
/// back each part's limit.
pub fn apply_limits(nodes: &mut [SimNode], diagram_nodes: &[DiagramNode], nets: &Nets) -> Vec<Option<f64>> {
	let limits: Vec<Option<f64>> = (0..nodes.len()).map(|root| node_limit(nodes, diagram_nodes, nets, root)).collect();
	for (node, limit) in nodes.iter_mut().zip(&limits) {
		if let (Some(limit), Some(amps)) = (*limit, node.amps)
			&& limit < amps
		{
			node.amps = Some(limit);
			node.fuse_limited = true;
		}
	}
	limits
}

fn positive_finite(rating: f64) -> Option<f64> {
	(rating > 0.0 && rating.is_finite()).then_some(rating)
}

/// A distributor slot's rating towards this part. A fuse box's own reading of its slots comes first.
fn limit_at_board_way(board: &DiagramNode, part_id: &str, diagram_nodes: &[DiagramNode]) -> Option<f64> {
	if crate::capabilities::node_capabilities(board).is_fuse_box
		&& let Some(rating) = fuse_box_slot_rating(board, part_id, diagram_nodes).and_then(positive_finite)
	{
		return Some(rating);
	}
	slot_rating(board, part_id, diagram_nodes).and_then(positive_finite)
}

/// Text as compared between fuse labels and part names: lower case letters and digits only.
fn comparable(text: &str) -> String {
	text.to_lowercase().chars().filter(|character| character.is_ascii_lowercase() || character.is_ascii_digit()).collect()
}

fn either_contains(a: &str, b: &str) -> bool {
	!a.is_empty() && !b.is_empty() && (a.contains(b) || b.contains(a))
}

pub(crate) fn amp_text(fuse: &DistributorFuse) -> &str {
	fuse.amp.as_deref().unwrap_or("")
}

/// A fuse's amps as the first run of digits in its text, and its decimals.
fn amps_in_text(text: &str) -> Option<f64> {
	let bytes = text.as_bytes();
	let start = bytes.iter().position(u8::is_ascii_digit)?;
	let digits_from = |from: usize| from + bytes[from..].iter().take_while(|byte| byte.is_ascii_digit()).count();
	let whole_end = digits_from(start);
	let end = if bytes.get(whole_end) == Some(&b'.') {
		let fraction_end = digits_from(whole_end + 1);
		if fraction_end > whole_end + 1 { fraction_end } else { whole_end }
	} else {
		whole_end
	};
	text[start..end].parse().ok()
}

fn names_in_group(fuse: &DistributorFuse, part_id: &str) -> bool {
	fuse.extra.get("groupedNodeIds").and_then(Value::as_array).is_some_and(|ids| ids.iter().any(|id| id.as_str() == Some(part_id)))
}

/// A slot on a fuse box for this part: one wired to it or naming it in its group, or whose label is like the part's label
/// or component.
pub(crate) fn fuse_box_slot_rating(board: &DiagramNode, part_id: &str, diagram_nodes: &[DiagramNode]) -> Option<f64> {
	let fuses = &board.data.fuses;
	for fuse in fuses {
		if fuse.connected_node_id.as_deref() == Some(part_id)
			&& let Some(amps) = amps_in_text(amp_text(fuse))
		{
			return Some(amps);
		}
		if names_in_group(fuse, part_id)
			&& let Some(amps) = amps_in_text(amp_text(fuse))
		{
			return Some(amps);
		}
	}
	if fuses.is_empty() {
		return None;
	}
	let part = diagram_nodes.iter().find(|node| node.id == part_id)?;
	let label = comparable(part.data.label.as_deref().unwrap_or(""));
	let component = comparable(part.data.component_id.as_deref().unwrap_or(""));
	fuses.iter().find_map(|fuse| {
		let fuse_label = comparable(fuse.label.as_deref().unwrap_or(""));
		(either_contains(&label, &fuse_label) || either_contains(&component, &fuse_label)).then(|| amps_in_text(amp_text(fuse))).flatten()
	})
}

pub(crate) fn whole_amps_in_text(text: &str) -> Option<f64> {
	let amps = extract_leading_number(text)?;
	let rounded = amps.round();
	Some(if amps - rounded == 0.5 { rounded + 1.0 } else { rounded })
}

/// A slot wired to this part, or whose label is like the part's name.
pub(crate) fn slot_rating(board: &DiagramNode, part_id: &str, diagram_nodes: &[DiagramNode]) -> Option<f64> {
	let fuses = &board.data.fuses;
	if let Some(amps) = fuses.iter().filter(|fuse| fuse.connected_node_id.as_deref() == Some(part_id)).find_map(|fuse| whole_amps_in_text(amp_text(fuse))) {
		return Some(amps);
	}
	let part = diagram_nodes.iter().find(|node| node.id == part_id)?;
	let component = part.data.component_id.as_deref().unwrap_or("");
	let name = comparable(part.data.label.as_deref().filter(|label| !label.is_empty()).unwrap_or(component));
	let component = comparable(component);
	fuses.iter().find_map(|fuse| {
		let fuse_label = comparable(fuse.label.as_deref().unwrap_or(""));
		if fuse_label.is_empty() || name.is_empty() {
			return None;
		}
		(either_contains(&component, &fuse_label) || either_contains(&name, &fuse_label)).then(|| whole_amps_in_text(amp_text(fuse))).flatten()
	})
}

/// A fuse or breaker's rating: of the position serving this part if it has more than one, or else its own.
pub(crate) fn device_rating(node: &DiagramNode, part_id: &str) -> Option<f64> {
	let fuses = &node.data.fuses;
	if fuses.len() >= 2
		&& let Some(fuse) = fuses.iter().find(|fuse| fuse.connected_node_id.as_deref() == Some(part_id) || names_in_group(fuse, part_id))
		&& let Some(amps) = extract_leading_number(amp_text(fuse)).filter(|amps| *amps > 0.0)
	{
		return Some(amps);
	}
	own_rating(node)
}

/// The rating on a device's panel or data, or the largest of its fuses.
pub(crate) fn own_rating(node: &DiagramNode) -> Option<f64> {
	if let Some(rating) = panel_rating(node) {
		return Some(rating);
	}
	node.data.fuses.iter().filter_map(|fuse| extract_leading_number(amp_text(fuse))).filter(|amps| *amps > 0.0).fold(None, |largest: Option<f64>, amps| match largest {
		Some(best) if best >= amps => Some(best),
		_ => Some(amps),
	})
}

/// What the panel or the node's `rating` says, on a part that's for protection at all. An RCD, a consumer unit and an AC
/// isolation switch have no rating of their own.
pub(crate) fn panel_rating(node: &DiagramNode) -> Option<f64> {
	if !crate::simulation::spec_facts::is_protection_device(node) && !key_capabilities(node).is_ac_protection {
		return None;
	}
	if matches!(node.component_key(), "rcd" | "consumer-unit" | "ac-isolation-switch") {
		return None;
	}
	if let Some(rating) = node.data.properties.iter().find(|property| is_rating_row(property)).and_then(property_number) {
		return Some(rating);
	}
	match node.data.rating.as_ref()? {
		Value::Null | Value::Bool(false) => None,
		value => Some(parse_float(&value_to_string(value))).filter(|rating| rating.is_finite()),
	}
}

fn is_rating_row(property: &ComponentProperty) -> bool {
	let name = property.name.to_lowercase();
	let id = property.id.as_str();
	if id == property_id("MAX_RATING") || id == property_id("MAX_CIRCUIT_RATING") || name.contains("max rating") || name.contains("max current") {
		return false;
	}
	id == property_id("RATED_CURRENT") || id == "rating" || name == "rating" || name.contains("rated current") || (name.contains("rated") && name.contains("current")) || name.contains("amp")
}

fn has_no_own_limit(node: &DiagramNode) -> bool {
	crate::spec::component_spec(node.data.component_id.as_deref().unwrap_or("")).protection.is_some_and(|protection| protection.no_overcurrent == Some(true))
}
