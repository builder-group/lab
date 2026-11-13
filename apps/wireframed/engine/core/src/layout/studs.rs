//! Which stud of a busbar each wire lands on.

use crate::capabilities::node_capabilities;
use crate::diagram::{Diagram, Port};
use crate::routing::geometry::{find_node, node_aabb};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{RNode, RWire};

/// The ports a wire should land on instead of its own.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WirePorts {
	pub source: Option<String>,
	pub target: Option<String>,
}

/// The first part of the key that says two ports are interchangeable. Line and signal names have several spellings. The
/// text is the `Debug` of a tuple.
fn conductor_key(port: &Port) -> String {
	if port.custom.is_some() {
		return format!("{:?}", (None::<&str>, false));
	}
	let Some(port_type) = port.port_type.as_deref().filter(|port_type| !port_type.is_empty()) else {
		return "undefined".to_string();
	};
	let is_ground_stud = port.is_chassis_stud && port_type == "GND";
	let conductor = match port_type {
		"L" | "L1" => "L",
		"SIG" | "SENSE" => "SIG",
		other => other,
	};
	format!("{:?}", (Some(conductor), is_ground_stud))
}

fn interchange_key(port: &Port) -> String {
	let role = port.role.map_or("", |role| role.as_str());
	let side = port.side.as_deref().unwrap_or("undefined");
	format!("{}|{}|{}", conductor_key(port), role, side)
}

/// A wire on one of a group of interchangeable ports.
struct StudWire<'a> {
	wire: &'a RWire,
	/// How far along the group's edge the wire's other end is.
	other_end: f64,
	at_target: bool,
}

/// Where a wire leaves one of these ports, and how far along the edge the node at its other end is. `None` if it joins this
/// node to itself or to nothing placed, and the outer `None` if it isn't on these ports.
fn stud_wire<'a>(wire: &'a RWire, node_id: &str, ports: &JsSet<&str>, along_x: bool, nodes: &[RNode]) -> Option<Option<StudWire<'a>>> {
	let at_target = if wire.source_node_id == node_id && ports.contains(wire.source_port_id.as_str()) {
		false
	} else if wire.target_node_id == node_id && ports.contains(wire.target_port_id.as_str()) {
		true
	} else {
		return None;
	};
	let other = if wire.source_node_id == node_id { &wire.target_node_id } else { &wire.source_node_id };
	if other == node_id {
		return Some(None);
	}
	let Some(node) = find_node(nodes, other) else {
		return Some(None);
	};
	let bounds = node_aabb(node, 0.0);
	let other_end = if along_x { bounds.x + bounds.width * 0.5 } else { bounds.y + bounds.height * 0.5 };
	Some(Some(StudWire { wire, other_end, at_target }))
}

/// On a plain busbar, ports of the same kind on the same side are the same conductor, so wires can land on whichever keeps
/// them from crossing: the wire to the leftmost or topmost neighbour on the first stud, and so on. Any wire joined directly to
/// a stud stays where it is. Says, by wire id, which wires this moves.
pub fn wires_uncrossed_on_studs(nodes: &[RNode], diagram: &Diagram, wires: &[RWire]) -> JsMap<String, WirePorts> {
	let mut moved: JsMap<String, WirePorts> = JsMap::default();
	for node in nodes {
		let Some(session_node) = diagram.nodes.iter().find(|session_node| session_node.id == node.id) else {
			continue;
		};
		let capabilities = node_capabilities(session_node);
		if !capabilities.is_busbar || capabilities.is_fused_busbar || capabilities.is_lynx_distributor || capabilities.is_lynx_power_in {
			continue;
		}
		if node.data.rotation.unwrap_or(0.0) % 360.0 != 0.0 {
			continue;
		}

		let mut direct: JsSet<&str> = JsSet::default();
		for wire in wires.iter().filter(|wire| wire.connection_type.as_deref() == Some("direct")) {
			if wire.source_node_id == node.id {
				direct.insert(wire.source_port_id.as_str());
			}
			if wire.target_node_id == node.id {
				direct.insert(wire.target_port_id.as_str());
			}
		}
		let mut groups: JsMap<String, Vec<&Port>> = JsMap::default();
		for port in &session_node.ports {
			if !direct.contains(port.id.as_str()) {
				groups.entry(interchange_key(port)).or_default().push(port);
			}
		}

		for (key, group) in &groups {
			if group.len() < 2 {
				continue;
			}
			// Studs on a left or right edge run down it, and the rest across.
			let along_x = !matches!(key.split('|').nth(2), Some("left" | "right"));
			let ids: JsSet<&str> = group.iter().map(|port| port.id.as_str()).collect();
			let mut on_group: Vec<Option<StudWire>> = Vec::new();
			for wire in wires {
				if let Some(found) = stud_wire(wire, &node.id, &ids, along_x, nodes) {
					on_group.push(found);
				}
			}
			if on_group.len() < 2 || on_group.len() > group.len() || on_group.iter().any(Option::is_none) {
				continue;
			}
			let on_group: Vec<StudWire> = on_group.into_iter().flatten().collect();

			let mut studs: Vec<&Port> = group.clone();
			let along_edge = |port: &Port| port.offset.or(port.index).unwrap_or(0.0);
			js_sort_by(&mut studs, |right, left| along_edge(right) < along_edge(left));
			let mut order: Vec<usize> = (0..on_group.len()).collect();
			js_sort_by(&mut order, |&right, &left| on_group[right].other_end < on_group[left].other_end);

			for (stud, &index) in studs.iter().zip(&order) {
				let found = &on_group[index];
				let current = if found.at_target { &found.wire.target_port_id } else { &found.wire.source_port_id };
				if *current == stud.id {
					continue;
				}
				let entry = moved.entry(found.wire.id.clone()).or_default();
				if found.at_target {
					entry.target = Some(stud.id.clone());
				} else {
					entry.source = Some(stud.id.clone());
				}
			}
		}
	}
	moved
}
