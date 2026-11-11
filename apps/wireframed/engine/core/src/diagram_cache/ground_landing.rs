//! A wire that only says ground and negative are common has nothing to be sized against as it stands. To ask about one as a
//! real conductor, its negative end is landed on a made-up chassis ground point in a copy of the diagram.

use crate::diagram::{DiagramNode, NodeData, Port, Wire};
use crate::diagram_cache::{DiagramView, is_plain_ground_link};
use crate::sizing::netlist::raw_wire_ends;

const LANDING_PREFIX: &str = "case-ground-landing::";
const LANDING_COMPONENT: &str = "chassis-ground-point";

/// A copy of the diagram with every plain ground link landed, and the asked-about wire as it is in that copy.
#[derive(Clone, Debug)]
pub struct LandedWire {
	pub wire: Wire,
	pub nodes: Vec<DiagramNode>,
	pub wires: Vec<Wire>,
}

impl LandedWire {
	pub fn view(&self) -> DiagramView<'_> {
		DiagramView { nodes: &self.nodes, wires: &self.wires }
	}
}

/// `wire` and the diagram with its ground links landed, if `wire` is such a link and its negative end exists. Of wires
/// sharing `wire`'s id, the last is the one given back, whichever one was passed in.
pub fn land_ground_link(wire: &Wire, view: DiagramView<'_>) -> Option<LandedWire> {
	if !is_plain_ground_link(view.nodes, wire) {
		return None;
	}
	let mut landings = Vec::new();
	let mut landed_wire = None;
	let mut wires = Vec::with_capacity(view.wires.len() + 1);
	for other in view.wires {
		let landed = land(other, view.nodes, &mut landings).unwrap_or_else(|| other.clone());
		if landed.id == wire.id {
			landed_wire = Some(landed.clone());
		}
		wires.push(landed);
	}
	let landed_wire = match landed_wire {
		Some(landed_wire) => landed_wire,
		None => {
			let landed_wire = land(wire, view.nodes, &mut landings)?;
			wires.push(landed_wire.clone());
			landed_wire
		}
	};
	let mut nodes = view.nodes.to_vec();
	nodes.append(&mut landings);
	Some(LandedWire { wire: landed_wire, nodes, wires })
}

/// A copy of a plain ground link with its negative end moved to a landing, which is added to `landings` if it's new. The
/// landing has a chassis stud in place of the negative port, wherever that port was.
fn land(wire: &Wire, nodes: &[DiagramNode], landings: &mut Vec<DiagramNode>) -> Option<Wire> {
	if !is_plain_ground_link(nodes, wire) {
		return None;
	}
	let ground_is_source = raw_wire_ends(nodes, wire).0.is_some_and(|end| end.is_unstudded_ground());
	let (negative_node_id, negative_port_id) = if ground_is_source { (&wire.target_node_id, &wire.target_port_id) } else { (&wire.source_node_id, &wire.source_port_id) };
	let negative_node = crate::diagram_cache::view_cache::first_node(nodes, negative_node_id)?;
	let negative_port = negative_node.port(negative_port_id)?;

	let node_id = format!("{LANDING_PREFIX}{}", negative_node.id);
	let position = landings.iter().position(|landing| landing.id == node_id).unwrap_or_else(|| {
		landings.push(DiagramNode {
			id: node_id.clone(),
			node_type: Some(LANDING_COMPONENT.to_string()),
			x: negative_node.x,
			y: negative_node.y,
			data: NodeData { component_id: Some(LANDING_COMPONENT.to_string()), ..NodeData::default() },
			ports: Vec::new(),
		});
		landings.len() - 1
	});
	let port_id = format!("{LANDING_PREFIX}{negative_port_id}");
	let landing = &mut landings[position];
	if landing.port(&port_id).is_none() {
		landing.ports.push(Port {
			id: port_id.clone(),
			port_type: Some("GND".to_string()),
			conductor: Some("EARTH".to_string()),
			side: negative_port.side.clone(),
			index: negative_port.index,
			offset: negative_port.offset,
			is_chassis_stud: true,
			..Port::default()
		});
	}

	let mut landed = wire.clone();
	if ground_is_source {
		landed.target_node_id = node_id;
		landed.target_port_id = port_id;
	} else {
		landed.source_node_id = node_id;
		landed.source_port_id = port_id;
	}
	Some(landed)
}
