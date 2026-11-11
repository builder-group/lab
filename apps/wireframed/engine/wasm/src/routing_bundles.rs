//! Exports served by the bundle model and bundle geometry.

use wasm_bindgen::prelude::*;
use wireframed_core::layout::tidy;
use wireframed_core::routing::{bundle_geometry, bundle_model, bundle_tie, route_all};

fn malformed(export: &str, error: impl std::fmt::Display) -> JsError {
	JsError::new(&format!("{export}: malformed JSON: {error}"))
}

#[wasm_bindgen]
pub fn loom_geometry(args_json: &str) -> Result<String, JsError> {
	bundle_model::loom_geometry(args_json).map_err(|error| malformed("loom_geometry", error))
}

#[wasm_bindgen]
pub fn members_still_cover_spine(diagram_json: &str, options_json: &str) -> Result<bool, JsError> {
	bundle_geometry::members_still_cover_spine(diagram_json, options_json).map_err(|error| malformed("members_still_cover_spine", error))
}

#[wasm_bindgen]
pub fn natural_corridor(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	bundle_geometry::natural_corridor(diagram_json, options_json).map_err(|error| malformed("natural_corridor", error))
}

fn pass_error(export: &str, error: bundle_geometry::BakeError) -> JsError {
	match error {
		bundle_geometry::BakeError::Malformed(error) => malformed(export, error),
		bundle_geometry::BakeError::Message(message) => JsError::new(&message),
	}
}

#[wasm_bindgen]
pub fn bake_bundle(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	bundle_geometry::bake_bundle(diagram_json, options_json).map_err(|error| pass_error("bake_bundle", error))
}

#[wasm_bindgen]
pub fn grow_bundle_span(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	bundle_geometry::grow_bundle_span(diagram_json, options_json).map_err(|error| pass_error("grow_bundle_span", error))
}

#[wasm_bindgen]
pub fn settle_and_bake_bundle(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	bundle_geometry::settle_and_bake_bundle(diagram_json, options_json).map_err(|error| pass_error("settle_and_bake_bundle", error))
}

#[wasm_bindgen]
pub fn bake_all_bundles(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	bundle_geometry::bake_all_bundles(diagram_json, options_json).map_err(|error| pass_error("bake_all_bundles", error))
}

#[wasm_bindgen]
pub fn compute_shared_corridor_span(args_json: &str) -> Result<String, JsError> {
	bundle_geometry::compute_shared_corridor_span(args_json).map_err(|error| malformed("compute_shared_corridor_span", error))
}

#[wasm_bindgen]
pub fn auto_layout(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	wireframed_core::layout::auto_layout(diagram_json, options_json).map_err(|error| pass_error("auto_layout", error))
}

#[wasm_bindgen]
pub fn tidy_layout(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	tidy::tidy_layout(diagram_json, options_json).map_err(|error| pass_error("tidy_layout", error))
}

#[wasm_bindgen]
pub fn tidy_corridors(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	route_all::tidy_corridors(diagram_json, options_json).map_err(|error| pass_error("tidy_corridors", error))
}

#[wasm_bindgen]
pub fn route_new_wire(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	route_all::route_new_wire(diagram_json, options_json).map_err(|error| pass_error("route_new_wire", error))
}

#[wasm_bindgen]
pub fn route_all_auto_wires(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	route_all::route_all_auto_wires(diagram_json, options_json).map_err(|error| pass_error("route_all_auto_wires", error))
}

#[wasm_bindgen]
pub fn bundle_wires(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	bundle_tie::bundle_wires(diagram_json, options_json).map_err(|error| pass_error("bundle_wires", error))
}

#[wasm_bindgen]
pub fn tie_groups(diagram_json: &str, options_json: &str) -> Result<String, JsError> {
	bundle_tie::tie_groups(diagram_json, options_json).map_err(|error| pass_error("tie_groups", error))
}
