//! Exports served by the routing and layout passes.

use wasm_bindgen::prelude::*;
use wireframed_core::layout::classify;
use wireframed_core::routing::{geometry, wire_routing};

fn malformed(export: &str, error: impl std::fmt::Display) -> JsError {
	JsError::new(&format!("{export}: malformed JSON: {error}"))
}

#[wasm_bindgen]
pub fn node_geometry(node_json: &str) -> Result<String, JsError> {
	geometry::node_geometry(node_json).map_err(|error| malformed("node_geometry", error))
}

#[wasm_bindgen]
pub fn adjust_wire_for_node_move(args_json: &str) -> Result<String, JsError> {
	wire_routing::adjust_wire_for_node_move(args_json).map_err(|error| malformed("adjust_wire_for_node_move", error))
}

#[wasm_bindgen]
pub fn route_wire_midpoints(args_json: &str) -> Result<String, JsError> {
	wire_routing::route_wire_midpoints(args_json).map_err(|error| malformed("route_wire_midpoints", error))
}

#[wasm_bindgen]
pub fn classify_layout_zones(diagram_json: &str) -> Result<String, JsError> {
	classify::classify_layout_zones(diagram_json).map_err(|error| malformed("classify_layout_zones", error))
}
