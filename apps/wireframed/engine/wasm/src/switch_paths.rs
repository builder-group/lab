//! Exports asking which ports of a switch current can pass between.

use wasm_bindgen::prelude::*;
use wireframed_core::diagram::DiagramNode;
use wireframed_core::reexports::{from_str, to_string};
use wireframed_core::switch_topology;

fn parse_node(export: &str, json: &str) -> Result<DiagramNode, JsError> {
	from_str(json).map_err(|error| JsError::new(&format!("{export}: malformed JSON: {error}")))
}

#[wasm_bindgen]
pub fn resolve_terminal_groups(node_json: &str) -> Result<String, JsError> {
	let node = parse_node("resolve_terminal_groups", node_json)?;
	Ok(to_string(&switch_topology::resolve_terminal_groups(&node)).expect("these types always serialize"))
}

#[wasm_bindgen]
pub fn are_alternative_throws(node_json: &str, first_port: &str, second_port: &str) -> Result<bool, JsError> {
	let node = parse_node("are_alternative_throws", node_json)?;
	Ok(switch_topology::are_alternative_throws(&node, first_port, second_port))
}

#[wasm_bindgen]
pub fn switch_path_exists(node_json: &str, first_port: &str, second_port: &str) -> Result<bool, JsError> {
	let node = parse_node("switch_path_exists", node_json)?;
	Ok(switch_topology::switch_path_exists(&node, first_port, second_port))
}
