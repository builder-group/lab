//! Parts bolted together: nodes on a direct wire or attached to another, drawn touching, are laid out as one. The biggest
//! part stands for the rest, and wires to the others move onto it.

use serde_json::Value;

use crate::diagram::{Diagram, DiagramNode, Wire};
use crate::jsinterop::value_is_truthy;
use crate::routing::geometry::{Aabb, node_aabb};
use crate::routing::js_collections::{JsMap, JsSet};
use crate::routing::model::{RNode, RWire};
use crate::simulation::classify::is_decoration;

/// Boxes this far apart still count as touching.
const TOUCHING_GAP: f64 = 10.0;

/// A diagram with each assembly reduced to its anchor.
#[derive(Clone, Debug, Default)]
pub struct CollapsedDiagram {
	pub nodes: Vec<DiagramNode>,
	pub wires: Vec<Wire>,
	/// Each anchor's assembly, with the anchor first and the rest in node order.
	pub assemblies: JsMap<String, Vec<String>>,
	/// Every assembly member's anchor. An anchor is its own.
	pub anchor_of: JsMap<String, String>,
	pub routing_wires: Vec<RWire>,
}

impl CollapsedDiagram {
	/// A wire's end after the assembly it goes to has collapsed: the anchor's id, and a port id that stays distinct.
	pub(crate) fn moved_end(&self, node_id: &str, port_id: &str) -> (String, String) {
		match self.anchor_of.get(node_id) {
			Some(anchor) if anchor != node_id => (anchor.clone(), format!("{node_id}/{port_id}")),
			Some(anchor) => (anchor.clone(), port_id.to_string()),
			None => (node_id.to_string(), port_id.to_string()),
		}
	}

	/// Whether a wire is now inside one assembly, which is all that takes it out. A node's wire to itself is kept if the
	/// node isn't in an assembly.
	fn is_internal(&self, source_id: &str, target_id: &str) -> bool {
		let source = self.anchor_of.get(source_id).map_or(source_id, String::as_str);
		let target = self.anchor_of.get(target_id).map_or(target_id, String::as_str);
		source == target && self.anchor_of.contains_key(source)
	}

	/// The anchor, standing for its whole assembly: no longer attached to anything, and locked if any member was.
	fn collapsed_node(&self, node: &DiagramNode, members: &[String], all_nodes: &[DiagramNode]) -> DiagramNode {
		let mut anchor = node.clone();
		anchor.data.extra.remove("attachedToId");
		let any_locked = members.iter().any(|member| {
			all_nodes.iter().filter(|other| &other.id == member).any(|other| other.data.extra.get("locked").is_some_and(value_is_truthy))
		});
		if any_locked {
			anchor.data.extra.insert("locked".to_string(), Value::Bool(true));
		}
		anchor
	}
}

/// `(x, width)` and `(y, height)`.
fn touching(a: &Aabb, b: &Aabb) -> bool {
	a.x - TOUCHING_GAP <= b.x + b.width && b.x - TOUCHING_GAP <= a.x + a.width && a.y - TOUCHING_GAP <= b.y + b.height && b.y - TOUCHING_GAP <= a.y + a.height
}

fn find_root(parents: &mut [usize], mut node: usize) -> usize {
	loop {
		let parent = parents[node];
		if parent == node {
			return node;
		}
		parents[node] = parents[parent];
		node = parents[node];
	}
}

/// What could be bolted together: direct wires, then attachments.
fn candidate_pairs<'a>(diagram: &'a Diagram, wires: &'a [RWire]) -> Vec<(&'a str, &'a str)> {
	let mut pairs: Vec<(&str, &str)> = wires
		.iter()
		.filter(|wire| wire.connection_type.as_deref() == Some("direct"))
		.map(|wire| (wire.source_node_id.as_str(), wire.target_node_id.as_str()))
		.collect();
	for node in &diagram.nodes {
		if let Some(attached_to) = node.data.extra.get("attachedToId").filter(|value| value_is_truthy(value)).and_then(Value::as_str) {
			pairs.push((node.id.as_str(), attached_to));
		}
	}
	pairs
}

/// The member that stands for an assembly: the one with the most wires other than direct ones, then the largest. The
/// first keeps a tie.
fn choose_anchor(group: &[usize], nodes: &[RNode], wires: &[RWire]) -> usize {
	let outside_wires = |node: &RNode| {
		wires
			.iter()
			.filter(|wire| wire.connection_type.as_deref() != Some("direct") && (wire.source_node_id == node.id || wire.target_node_id == node.id))
			.count()
	};
	let area = |node: &RNode| {
		let bounds = node_aabb(node, 0.0);
		bounds.width * bounds.height
	};
	let mut anchor = group[0];
	for &candidate in &group[1..] {
		let (wires_of_candidate, wires_of_anchor) = (outside_wires(&nodes[candidate]), outside_wires(&nodes[anchor]));
		if wires_of_anchor < wires_of_candidate || (wires_of_anchor == wires_of_candidate && area(&nodes[candidate]) > area(&nodes[anchor])) {
			anchor = candidate;
		}
	}
	anchor
}

/// Finds the assemblies of a diagram and collapses them. `nodes` and `wires` are the routing model of the same diagram.
pub fn collapse_assemblies(diagram: &Diagram, nodes: &[RNode], wires: &[RWire]) -> CollapsedDiagram {
	let mut index_of: JsMap<&str, usize> = JsMap::default();
	for (index, node) in nodes.iter().enumerate() {
		index_of.insert(&node.id, index);
	}
	let is_decoration_id = |id: &str| diagram.nodes.iter().find(|node| node.id == id).is_none_or(is_decoration);

	let mut parents: Vec<usize> = (0..nodes.len()).collect();
	let mut in_assembly: JsSet<usize> = JsSet::default();
	for (a, b) in candidate_pairs(diagram, wires) {
		if a == b || is_decoration_id(a) || is_decoration_id(b) {
			continue;
		}
		let (Some(&a), Some(&b)) = (index_of.get(a), index_of.get(b)) else { continue };
		let positioned = |node: &RNode| node.x.is_finite && node.y.is_finite;
		if !positioned(&nodes[a]) || !positioned(&nodes[b]) || !touching(&node_aabb(&nodes[a], 0.0), &node_aabb(&nodes[b], 0.0)) {
			continue;
		}
		let (root_a, root_b) = (find_root(&mut parents, a), find_root(&mut parents, b));
		if root_a != root_b {
			parents[root_a.max(root_b)] = root_a.min(root_b);
		}
		in_assembly.insert(a);
		in_assembly.insert(b);
	}

	let mut groups: JsMap<usize, Vec<usize>> = JsMap::default();
	for node in 0..nodes.len() {
		if in_assembly.contains(&node) {
			groups.entry(find_root(&mut parents, node)).or_default().push(node);
		}
	}

	let mut collapsed = CollapsedDiagram::default();
	for group in groups.values() {
		let anchor = choose_anchor(group, nodes, wires);
		let anchor_id = nodes[anchor].id.clone();
		let mut members = vec![anchor_id.clone()];
		members.extend(group.iter().filter(|&&node| node != anchor).map(|&node| nodes[node].id.clone()));
		for member in &members {
			collapsed.anchor_of.insert(member.clone(), anchor_id.clone());
		}
		collapsed.assemblies.insert(anchor_id, members);
	}

	collapsed.nodes = diagram
		.nodes
		.iter()
		.filter_map(|node| match collapsed.assemblies.get(&node.id) {
			Some(members) => Some(collapsed.collapsed_node(node, members, &diagram.nodes)),
			None => (!collapsed.anchor_of.contains_key(&node.id)).then(|| node.clone()),
		})
		.collect();
	collapsed.wires = diagram
		.wires
		.iter()
		.filter(|wire| !collapsed.is_internal(&wire.source_node_id, &wire.target_node_id))
		.map(|wire| {
			let (source_node_id, source_port_id) = collapsed.moved_end(&wire.source_node_id, &wire.source_port_id);
			let (target_node_id, target_port_id) = collapsed.moved_end(&wire.target_node_id, &wire.target_port_id);
			Wire { source_node_id, source_port_id, target_node_id, target_port_id, ..wire.clone() }
		})
		.collect();
	collapsed.routing_wires = wires
		.iter()
		.filter(|wire| !collapsed.is_internal(&wire.source_node_id, &wire.target_node_id))
		.map(|wire| {
			let (source_node_id, source_port_id) = collapsed.moved_end(&wire.source_node_id, &wire.source_port_id);
			let (target_node_id, target_port_id) = collapsed.moved_end(&wire.target_node_id, &wire.target_port_id);
			RWire { source_node_id, source_port_id, target_node_id, target_port_id, ..wire.clone() }
		})
		.collect();
	collapsed
}
