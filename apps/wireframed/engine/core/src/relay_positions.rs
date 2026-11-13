//! Multi-relay cases, such as Egis XD. Each relay becomes a node of its own, joined to its neighbours by a shared stud
//! and a shared ground, so that the engine sees a chain of ordinary switches.

use crate::capabilities::capabilities_for_component;
use crate::diagram::{DiagramNode, NodeData, Port, PortRole};
use crate::fuse_positions::{PositionNode, Split, internal_wire, parent_label, position_token};
use crate::spec;

const LINK_STUD: &str = "xqzrelaylinkstud";
const LINK_GROUND: &str = "xqzrelaylinkgnd";

fn stud(node: &DiagramNode, ordinal: usize) -> Option<&Port> {
	node.ports.iter().find(|port| port.port_type.as_deref() == Some("DC+") && port.ordinal == Some(ordinal as f64))
}

fn with_id(port: &Port, id: &str) -> Port {
	Port { id: id.to_string(), ..port.clone() }
}

/// Splits one case. Returns whether it was, in which case the case itself goes. It needs all of its studs to split.
pub fn split_case(case: &DiagramNode, split: &mut Split) -> bool {
	let relays = spec::relay_positions(case.data.component_id.as_deref().unwrap_or(""), case.data.model.as_deref());
	if relays.len() < 2 {
		return false;
	}
	let Some(studs) = (1..=relays.len() + 1).map(|ordinal| stud(case, ordinal)).collect::<Option<Vec<&Port>>>() else {
		return false;
	};
	let ground = case.ports.iter().find(|port| port.is_ground());
	let first_token = split.positions.len();
	let label = parent_label(&case.data, "Relay");
	let position_id = |number: usize| format!("relay-position::{}::{number}", case.id);
	let mut redirected: Vec<(&str, String)> = Vec::new();

	for (at, &component_id) in relays.iter().enumerate() {
		let number = at + 1;
		let is_last = number == relays.len();
		let id = position_id(number);
		let is_vsr = capabilities_for_component(component_id).is_vsr;
		let role = is_vsr.then_some(PortRole::Out);

		let mut near = studs[at].clone();
		let mut far = if is_last { studs[number].clone() } else { with_id(studs[number], LINK_STUD) };
		// A voltage-sensitive relay has a direction, which the rest of the engine reads from its first and second studs.
		near.role = role;
		near.ordinal = is_vsr.then_some(1.0);
		far.role = role;
		far.ordinal = is_vsr.then_some(2.0);
		let mut ports = vec![near, far];
		if let Some(ground) = ground {
			ports.push(if at == 0 { ground.clone() } else { with_id(ground, LINK_GROUND) });
		}
		for signal in case.ports.iter().filter(|port| port.port_type.as_deref() == Some("SIG") && port.ordinal == Some(number as f64)) {
			ports.push(Port { ordinal: None, ..signal.clone() });
			redirected.push((&signal.id, id.clone()));
		}

		redirected.push((&studs[at].id, id.clone()));
		if is_last {
			redirected.push((&studs[number].id, id.clone()));
		} else {
			let link = format!("xqzrelaylink::{}::{number}", case.id);
			split.internal_wires.push(internal_wire(link, (&id, LINK_STUD), (&position_id(number + 1), &studs[number].id)));
		}
		if let Some(ground) = ground {
			if at == 0 {
				redirected.push((&ground.id, id.clone()));
			} else {
				let link = format!("xqzrelaylink::{}::gnd{number}", case.id);
				split.internal_wires.push(internal_wire(link, (&position_id(1), &ground.id), (&id, LINK_GROUND)));
			}
		}

		split.new_nodes.push(DiagramNode {
			id,
			node_type: Some(if is_vsr { "dcdc" } else { "isolator" }.to_string()),
			x: case.x,
			y: case.y,
			data: NodeData {
				component_id: Some(component_id.to_string()),
				label: Some(position_token(first_token + at)),
				properties: case.data.properties.clone(),
				..NodeData::default()
			},
			ports,
		});
	}

	for (at, _) in relays.iter().enumerate() {
		split.positions.push(PositionNode {
			parent_id: case.id.clone(),
			id: position_id(at + 1),
			token: position_token(first_token + at),
			display_name: format!("{label} (position {})", at + 1),
			parent_fuses: Vec::new(),
			position: (at + 1) as u32,
		});
	}
	for (port_id, id) in redirected {
		split.redirects.insert((case.id.clone(), port_id.to_string()), id);
	}
	true
}
