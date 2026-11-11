//! Multi-way fuse holders. The engine reasons about one fuse per node, so `load_diagram` splits a holder's wired
//! positions into a node each, keeping what's left on the holder itself.

use std::collections::HashMap;

use serde_json::Value;

use crate::auto_distributor_fuses::same_value;
use crate::diagram::{Diagram, DiagramNode, DistributorFuse, NodeData, Port, PortRole, Wire};
use crate::position_names::{rename_positions, rename_value};
use crate::spec;

/// A node made from one position of a holder or relay case.
#[derive(Clone, Debug, PartialEq)]
pub struct PositionNode {
	/// The holder or case.
	pub parent_id: String,
	pub id: String,
	/// The new node's label. Messages about it have this replaced with `display_name` afterwards.
	pub token: String,
	pub display_name: String,
	/// The parent's fuses when it was split. A relay position has none.
	pub parent_fuses: Vec<DistributorFuse>,
	pub position: u32,
}

/// What every internal wire and link id between positions starts with.
const INTERNAL_LINK_PREFIX: &str = "xqzrelaylink::";

fn position_by_id<'a>(positions: &'a [PositionNode], id: &str) -> Option<&'a PositionNode> {
	positions.iter().find(|position| position.id == id)
}

/// Turns finished JSON back into what the user knows: a position's node id becomes its parent's, its token its display
/// name, and internal links disappear. Text that isn't JSON, or doesn't mention a position, comes back as it was.
pub fn rename_positions_in_json(positions: &[PositionNode], json: String) -> String {
	let mentions_position = json.contains(INTERNAL_LINK_PREFIX) || positions.iter().any(|position| json.contains(&position.id) || json.contains(&position.token));
	if !mentions_position {
		return json;
	}
	let Ok(mut value) = serde_json::from_str::<Value>(&json) else { return json };
	rename_positions_in_value(positions, &mut value);
	serde_json::to_string(&value).unwrap_or(json)
}

fn rename_positions_in_value(positions: &[PositionNode], value: &mut Value) {
	match value {
		Value::String(text) => *text = rename_positions_in_text(positions, text),
		Value::Array(items) => *items = rename_positions_in_list(positions, std::mem::take(items)),
		Value::Object(fields) => {
			let position = fields.get("connectedNodeId").and_then(Value::as_str).and_then(|id| position_by_id(positions, id)).map(|position| position.position);
			for field in fields.values_mut() {
				rename_positions_in_value(positions, field);
			}
			if let Some(position) = position {
				fields.insert("connectedPosition".to_string(), Value::from(position));
			}
		}
		_ => {}
	}
}

fn rename_positions_in_text(positions: &[PositionNode], text: &str) -> String {
	let mut renamed = if text.contains(INTERNAL_LINK_PREFIX) {
		text.split('|').filter(|part| !part.starts_with(INTERNAL_LINK_PREFIX)).collect::<Vec<_>>().join("|")
	} else {
		text.to_string()
	};
	for position in positions {
		renamed = renamed.replace(&position.id, &position.parent_id).replace(&position.token, &position.display_name);
	}
	renamed
}

/// A list drops internal links, and a position's id becomes its parent's, once, unless the parent is in the list already.
fn rename_positions_in_list(positions: &[PositionNode], items: Vec<Value>) -> Vec<Value> {
	let is_position_id = |item: &Value| item.as_str().is_some_and(|id| position_by_id(positions, id).is_some());
	let originals: Vec<Value> = items.iter().filter(|item| !is_position_id(item)).cloned().collect();
	let mut kept: Vec<Value> = Vec::with_capacity(items.len());
	for mut item in items {
		if item.as_str().is_some_and(|text| text.starts_with(INTERNAL_LINK_PREFIX)) || is_about_internal_wires(&item) {
			continue;
		}
		match item.as_str().and_then(|id| position_by_id(positions, id)) {
			Some(position) => {
				let parent = Value::String(position.parent_id.clone());
				if !originals.contains(&parent) && !kept.contains(&parent) {
					kept.push(parent);
				}
			}
			None => {
				rename_positions_in_value(positions, &mut item);
				kept.push(item);
			}
		}
	}
	kept
}

/// An object whose `wireIds` are all internal links, or failing a `wireIds` list, whose `wireId` is. An empty list isn't.
fn is_about_internal_wires(item: &Value) -> bool {
	let Value::Object(fields) = item else { return false };
	let is_internal = |id: &Value| id.as_str().is_some_and(|id| id.starts_with(INTERNAL_LINK_PREFIX));
	match fields.get("wireIds") {
		Some(Value::Array(ids)) => !ids.is_empty() && ids.iter().all(is_internal),
		_ => fields.get("wireId").is_some_and(is_internal),
	}
}

/// A position stated in a fuse's JSON: a whole number from 1 up.
fn position_in_value(fuse: &Value) -> Option<u32> {
	let value = fuse.get("position")?.as_f64()?;
	(value >= 1.0 && value.fract() == 0.0).then_some(value as u32)
}

/// Puts a list of changed boards back in terms of the canvas: what came back for a position becomes that position's fuse on
/// its holder, alongside whatever else the holder has. A holder that's not on the list joins it if its fuses have changed. A
/// result that isn't a list has its names put back in the ordinary way.
pub fn restore_holder_fuses(positions: &[PositionNode], json: String) -> String {
	let Ok(Value::Array(items)) = serde_json::from_str::<Value>(&json) else {
		return rename_positions(positions, json);
	};
	let mut kept: Vec<Value> = Vec::with_capacity(items.len());
	let mut position_fuses: HashMap<&str, Value> = HashMap::new();
	for item in items {
		let position = item.get("nodeId").and_then(Value::as_str).and_then(|id| position_by_id(positions, id));
		match position {
			Some(position) => {
				if let Some(fuse) = item.get("fuses").and_then(Value::as_array).and_then(|fuses| fuses.first()) {
					position_fuses.insert(&position.id, fuse.clone());
				}
			}
			None => kept.push(item),
		}
	}

	let mut parents: Vec<&str> = Vec::new();
	for position in positions {
		if !parents.contains(&position.parent_id.as_str()) {
			parents.push(&position.parent_id);
		}
	}
	for parent in parents {
		let family: Vec<&PositionNode> = positions.iter().filter(|position| position.parent_id == parent).collect();
		let listed = kept.iter().position(|item| item.get("nodeId").and_then(Value::as_str) == Some(parent));
		if listed.is_none() && !family.iter().any(|position| position_fuses.contains_key(position.id.as_str())) {
			continue;
		}
		let original: Vec<Value> = family[0].parent_fuses.iter().map(|fuse| serde_json::to_value(fuse).unwrap_or(Value::Null)).collect();
		let is_in_family = |fuse: &Value| position_in_value(fuse).is_some_and(|at| family.iter().any(|position| position.position == at));
		let mut fuses: Vec<Value> = match listed {
			Some(at) => kept[at].get("fuses").and_then(Value::as_array).cloned().unwrap_or_default(),
			None => original.iter().filter(|fuse| !is_in_family(fuse)).cloned().collect(),
		};
		for position in &family {
			let fuse = position_fuses.get(position.id.as_str()).or_else(|| original.iter().find(|fuse| position_in_value(fuse) == Some(position.position)));
			if let Some(Value::Object(fields)) = fuse {
				let mut fields = fields.clone();
				fields.insert("position".to_string(), Value::from(position.position));
				fuses.push(Value::Object(fields));
			}
		}
		match listed {
			Some(at) => {
				if let Value::Object(item) = &mut kept[at] {
					item.insert("fuses".to_string(), Value::Array(fuses));
				}
			}
			None => {
				let fuses = Value::Array(fuses);
				if !same_value(&fuses, &Value::Array(original)) {
					let mut item = serde_json::Map::new();
					item.insert("nodeId".to_string(), Value::from(parent));
					item.insert("fuses".to_string(), fuses);
					kept.push(Value::Object(item));
				}
			}
		}
	}

	let mut finished = Value::Array(kept);
	rename_value(positions, &mut finished);
	serde_json::to_string(&finished).unwrap_or(json)
}

/// What wires connected to a split port now connect to: (parent id, port id) to the new node's id.
pub type PortRedirects = HashMap<(String, String), String>;

/// Everything position splitting adds up to, before wires are rewritten.
#[derive(Default)]
pub struct Split {
	pub new_nodes: Vec<DiagramNode>,
	pub positions: Vec<PositionNode>,
	pub redirects: PortRedirects,
	pub internal_wires: Vec<Wire>,
}

/// A name nothing else can contain, so that it can be swapped for a position's display name in finished text.
pub fn position_token(sequence: usize) -> String {
	let mut remaining = sequence;
	let mut letters = vec![b'a' + (remaining % 26) as u8];
	while remaining >= 26 {
		remaining = remaining / 26 - 1;
		letters.insert(0, b'a' + (remaining % 26) as u8);
	}
	format!("xqzfuseposition{}xqz", String::from_utf8(letters).expect("only ASCII letters were written"))
}

/// The label a position's messages name its parent by.
pub fn parent_label<'a>(data: &'a NodeData, fallback: &'a str) -> &'a str {
	match (&data.label, &data.component_id) {
		(Some(label), _) if !label.is_empty() => label,
		(_, Some(component_id)) => component_id,
		_ => fallback,
	}
}

/// A number stored in a fuse's free-form keys: a whole number from 1 up, or nothing.
fn fuse_position_key(fuse: &DistributorFuse, key: &str) -> Option<u32> {
	let value = fuse.extra.get(key).and_then(Value::as_f64)?;
	(value >= 1.0 && value.fract() == 0.0).then_some(value as u32)
}

pub fn connected_position(fuse: &DistributorFuse) -> Option<u32> {
	fuse_position_key(fuse, "connectedPosition")
}

fn is_at_position(port: &Port, position: u32) -> bool {
	port.port_type.as_deref() == Some("DC+") && matches!(port.role, Some(PortRole::In | PortRole::Out)) && port.ordinal == Some(f64::from(position))
}

fn role_port_at(node: &DiagramNode, position: u32, role: PortRole) -> Option<&Port> {
	node.ports.iter().find(|port| is_at_position(port, position) && port.role == Some(role))
}

fn is_wired(wires: &[Wire], node_id: &str, port_id: &str) -> bool {
	wires.iter().any(|wire| (wire.source_node_id == node_id && wire.source_port_id == port_id) || (wire.target_node_id == node_id && wire.target_port_id == port_id))
}

/// A wire the engine adds itself, not one the user drew.
pub fn internal_wire(id: String, source: (&str, &str), target: (&str, &str)) -> Wire {
	Wire {
		id,
		source_node_id: source.0.to_string(),
		source_port_id: source.1.to_string(),
		target_node_id: target.0.to_string(),
		target_port_id: target.1.to_string(),
		connection_type: Some("direct".to_string()),
		..Wire::default()
	}
}

/// Splits one holder. `holder` is what comes out of the split, and starts as a copy of `original`.
pub fn split_holder(original: &DiagramNode, holder: &mut DiagramNode, wires: &[Wire], split: &mut Split) {
	let positions = spec::fuse_positions(original.data.component_id.as_deref().unwrap_or(""), original.data.model.as_deref());
	let first_new = split.positions.len();

	for &(position, component_id) in positions {
		let ports: Vec<&Port> = original.ports.iter().filter(|port| is_at_position(port, position)).collect();
		if !ports.iter().any(|port| port.role == Some(PortRole::In)) {
			continue;
		}

		let id = format!("fuse-position::{}::{position}", original.id);
		let token = position_token(split.positions.len());
		let fuse = original.data.fuses.iter().find(|fuse| fuse_position_key(fuse, "position") == Some(position)).cloned();
		split.new_nodes.push(DiagramNode {
			id: id.clone(),
			node_type: Some("fuse".to_string()),
			x: original.x,
			y: original.y,
			data: NodeData {
				component_id: Some(component_id.to_string()),
				label: Some(token.clone()),
				properties: original.data.properties.clone(),
				rating: fuse.as_ref().and_then(|fuse| fuse.amp.clone()).map(Value::String),
				fuses: fuse.into_iter().collect(),
				blade_count: Some(1.0),
				..NodeData::default()
			},
			ports: ports.iter().map(|port| (*port).clone()).collect(),
		});
		for port in &ports {
			split.redirects.insert((original.id.clone(), port.id.clone()), id.clone());
		}

		holder.ports.retain(|port| !is_at_position(port, position));
		holder.data.fuses.retain(|fuse| fuse_position_key(fuse, "position") != Some(position));
		if let Some(blades) = holder.data.blade_count.filter(|blades| *blades > 1.0) {
			holder.data.blade_count = Some(blades - 1.0);
		}

		let label = parent_label(&original.data, "Fuse holder");
		split.positions.push(PositionNode {
			parent_id: original.id.clone(),
			id,
			token,
			display_name: format!("{label} (position {position})"),
			parent_fuses: original.data.fuses.clone(),
			position,
		});
	}

	let split_here = &split.positions[first_new..];
	let fed: Vec<&PositionNode> = split_here
		.iter()
		.filter(|entry| role_port_at(original, entry.position, PortRole::In).is_some_and(|port| is_wired(wires, &original.id, &port.id)))
		.collect();
	let mut bus_links = Vec::new();
	for entry in split_here {
		if fed.iter().any(|feeding| feeding.position == entry.position) {
			continue;
		}
		if !role_port_at(original, entry.position, PortRole::Out).is_some_and(|port| is_wired(wires, &original.id, &port.id)) {
			continue;
		}
		// The holder's bus reaches an unfed position from the nearest fed one below it, or else the first.
		let Some(feeding) = fed.iter().rev().find(|feeding| feeding.position < entry.position).or_else(|| fed.first()) else {
			continue;
		};
		let (Some(from), Some(to)) = (role_port_at(original, feeding.position, PortRole::In), role_port_at(original, entry.position, PortRole::In)) else {
			continue;
		};
		bus_links.push(internal_wire(format!("xqzrelaylink::{}::feed{}", original.id, entry.position), (&feeding.id, &from.id), (&entry.id, &to.id)));
	}
	split.internal_wires.append(&mut bus_links);
}

/// Rewrites the diagram after every holder and relay case has been split. `None` if nothing was.
pub fn apply(mut kept: Vec<DiagramNode>, wires: &[Wire], split: Split) -> Option<(Diagram, Vec<PositionNode>)> {
	if split.positions.is_empty() {
		return None;
	}
	let Split { new_nodes, positions, redirects, internal_wires } = split;

	let mut rewritten: Vec<Wire> = wires
		.iter()
		.map(|wire| {
			let mut wire = wire.clone();
			if let Some(id) = redirects.get(&(wire.source_node_id.clone(), wire.source_port_id.clone())) {
				wire.source_node_id = id.clone();
			}
			if let Some(id) = redirects.get(&(wire.target_node_id.clone(), wire.target_port_id.clone())) {
				wire.target_node_id = id.clone();
			}
			wire
		})
		.collect();
	rewritten.extend(internal_wires);

	for node in &mut kept {
		for fuse in &mut node.data.fuses {
			let Some(position) = connected_position(fuse) else { continue };
			let Some(connected) = fuse.connected_node_id.as_deref() else { continue };
			if let Some(entry) = positions.iter().find(|entry| entry.position == position && entry.parent_id == connected) {
				fuse.connected_node_id = Some(entry.id.clone());
				fuse.extra.remove("connectedPosition");
			}
		}
	}
	kept.extend(new_nodes);
	Some((Diagram { nodes: kept, wires: rewritten }, positions))
}
