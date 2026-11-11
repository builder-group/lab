//! Position nodes and the wires that link them only exist inside analysis. Before a result leaves the engine, whatever it
//! says about them is put back in terms of what's on the canvas.

use serde_json::Value;

use crate::fuse_positions::PositionNode;

/// The start of the id of a wire that splitting added between positions. See `fuse_positions::internal_wire`.
const RELAY_LINK_PREFIX: &str = "xqzrelaylink::";

/// Rewrites a finished JSON result in terms of the canvas. A result that doesn't mention a position goes back untouched,
/// and one that does is parsed and written out again.
pub fn rename_positions(positions: &[PositionNode], json: String) -> String {
	if !mentions_positions(positions, &json) {
		return json;
	}
	let Ok(mut value) = serde_json::from_str::<Value>(&json) else { return json };
	rename_value(positions, &mut value);
	serde_json::to_string(&value).unwrap_or(json)
}

pub(crate) fn mentions_positions(positions: &[PositionNode], text: &str) -> bool {
	text.contains(RELAY_LINK_PREFIX) || positions.iter().any(|position| text.contains(&position.id) || text.contains(&position.token))
}

fn position_with_id<'p>(positions: &'p [PositionNode], id: &str) -> Option<&'p PositionNode> {
	positions.iter().find(|position| position.id == id)
}

pub(crate) fn rename_value(positions: &[PositionNode], value: &mut Value) {
	match value {
		Value::String(text) => rename_text(positions, text),
		Value::Array(items) => rename_list(positions, items),
		Value::Object(fields) => {
			let position = fields.get("connectedNodeId").and_then(Value::as_str).and_then(|id| position_with_id(positions, id)).map(|position| position.position);
			for field in fields.values_mut() {
				rename_value(positions, field);
			}
			if let Some(position) = position {
				fields.insert("connectedPosition".to_owned(), Value::from(position));
			}
		}
		_ => {}
	}
}

/// Text can hold a run id, with wire ids joined by `|`. Positions are replaced one after the other, so an earlier position's
/// display name is open to a later one's replacements.
fn rename_text(positions: &[PositionNode], text: &mut String) {
	if text.contains(RELAY_LINK_PREFIX) {
		*text = text.split('|').filter(|part| !part.starts_with(RELAY_LINK_PREFIX)).collect::<Vec<_>>().join("|");
	}
	for position in positions {
		*text = text.replace(&position.id, &position.parent_id);
		*text = text.replace(&position.token, &position.display_name);
	}
}

/// Entries about link wires go. A position's id becomes its parent's, once, and not if the list already named the parent.
fn rename_list(positions: &[PositionNode], items: &mut Vec<Value>) {
	let names_position = |item: &Value| item.as_str().is_some_and(|text| position_with_id(positions, text).is_some());
	let originals: Vec<Value> = items.iter().filter(|item| !names_position(item)).cloned().collect();
	let mut kept = Vec::with_capacity(items.len());
	for mut item in std::mem::take(items) {
		if is_relay_link_entry(&item) {
			continue;
		}
		if let Some(position) = item.as_str().and_then(|text| position_with_id(positions, text)) {
			let parent = Value::String(position.parent_id.clone());
			if !originals.contains(&parent) && !kept.contains(&parent) {
				kept.push(parent);
			}
			continue;
		}
		rename_value(positions, &mut item);
		kept.push(item);
	}
	*items = kept;
}

fn is_relay_link_entry(item: &Value) -> bool {
	let is_link_id = |id: &Value| id.as_str().is_some_and(|id| id.starts_with(RELAY_LINK_PREFIX));
	match item {
		Value::String(text) => text.starts_with(RELAY_LINK_PREFIX),
		Value::Object(fields) => match fields.get("wireIds") {
			Some(Value::Array(ids)) => !ids.is_empty() && ids.iter().all(is_link_id),
			_ => fields.get("wireId").is_some_and(is_link_id),
		},
		_ => false,
	}
}
