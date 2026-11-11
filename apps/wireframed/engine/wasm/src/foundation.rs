//! Exports served by the foundation layer: tables, capabilities, property numbers and sessions.

use wasm_bindgen::prelude::*;
use wireframed_core::diagram::DiagramNode;
use wireframed_core::tables::switch_topology as topologies;
use wireframed_core::diagram::NodeData;
use wireframed_core::property_registry;
use wireframed_core::{auto_distributor_fuses, auto_fuse_sizing, capabilities, diagram, diagram_cache, jsinterop, property_values, session, switch_topology, validation, wire_sizing};

use wireframed_core::reexports::{Serialize, from_str, to_string};

fn to_json<T: Serialize>(value: &T) -> String {
	to_string(value).expect("these types always serialize")
}

/// The error text every JSON-taking export gives for input it can't parse.
pub(crate) fn malformed(export: &str, error: impl std::fmt::Display) -> JsError {
	JsError::new(&format!("{export}: malformed JSON: {error}"))
}

#[wasm_bindgen]
pub fn load_diagram(diagram_json: &str) -> Result<u32, JsError> {
	match session::load(diagram_json) {
		Ok(handle) => Ok(handle),
		Err(message) => Err(JsError::new(&format!("load_diagram: malformed diagram JSON: {message}"))),
	}
}

#[wasm_bindgen]
pub fn free_diagram(handle: u32) {
	session::remove(handle);
}

#[wasm_bindgen]
pub fn session_count() -> u32 {
	session::count()
}

#[wasm_bindgen]
pub fn engine_version() -> String {
	"0.1.0".to_string()
}

#[wasm_bindgen]
pub fn compare_ids(first: &str, second: &str) -> i32 {
	jsinterop::compare_strings(first, second) as i32
}

#[wasm_bindgen]
pub fn extract_leading_number(text: Option<String>) -> Option<f64> {
	property_values::extract_leading_number(text.as_deref()?)
}

#[wasm_bindgen]
pub fn effective_archetype(component_id: &str, classified_archetype: Option<String>) -> Option<String> {
	diagram::effective_archetype(component_id, classified_archetype.as_deref()).map(|archetype| archetype.name().to_string())
}

#[wasm_bindgen]
pub fn component_capabilities(component_id: &str, archetype: Option<String>) -> Result<String, JsError> {
	Ok(to_json(&capabilities::capabilities_for_classified_component(component_id, archetype.as_deref())))
}

#[wasm_bindgen]
pub fn archetype_capabilities(archetype: &str) -> Result<String, JsError> {
	let found = wireframed_core::tables::archetypes::Archetype::from_name(archetype);
	Ok(to_json(&found.map(capabilities::archetype_capabilities).unwrap_or_default()))
}

/// The error every session export gives for a handle that isn't loaded.
pub(crate) fn no_session(handle: u32) -> JsError {
	JsError::new(&format!("no diagram loaded for handle {handle} \u{2014} upload it again"))
}

#[wasm_bindgen]
pub fn wire_type(handle: u32, wire_id: &str) -> Result<String, JsError> {
	let outcome = session::with(handle, |session| {
		let Some(wire) = diagram_cache::wire(&session.diagram, wire_id) else {
			return Err(format!("no wire \"{wire_id}\" in this diagram"));
		};
		Ok(to_json(&diagram_cache::wire_conductor(&session.diagram, wire)))
	});
	outcome.ok_or_else(|| no_session(handle))?.map_err(|message| JsError::new(&message))
}

#[wasm_bindgen]
pub fn switch_topologies() -> Result<String, JsError> {
	Ok(to_json(&topologies::all()))
}

#[wasm_bindgen]
pub fn switch_topology(node_json: &str) -> Result<String, JsError> {
	let node: DiagramNode = from_str(node_json).map_err(|error| malformed("switch_topology", error))?;
	Ok(to_json(&switch_topology::topology_of(&node)))
}

#[wasm_bindgen]
pub fn is_multi_step_topology(id: &str) -> bool {
	topologies::is_multi_step(id)
}

#[wasm_bindgen]
pub fn multi_step_plan(id: &str) -> Option<String> {
	topologies::multi_step_plan(id).map(str::to_string)
}

#[wasm_bindgen]
pub fn cold_voc_multiplier(temperature: f64) -> f64 {
	wire_sizing::cold_voc_multiplier(temperature)
}

#[wasm_bindgen]
pub fn awg_to_mm2(awg: &str) -> Option<f64> {
	wire_sizing::awg_to_mm2(awg)
}

#[wasm_bindgen]
pub fn wire_stroke_width(class: &str, mm2: f64) -> f64 {
	wire_sizing::wire_stroke_width(class, mm2)
}

#[wasm_bindgen]
pub fn count_user_overridden_fuses(handle: u32) -> Result<u32, JsError> {
	session::with_electrical(handle, auto_fuse_sizing::count_user_overridden_fuses).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn count_user_overridden_distributor_fuses(handle: u32) -> Result<u32, JsError> {
	session::with_electrical(handle, auto_distributor_fuses::count_user_overridden_distributor_fuses).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn current_source_label(source: &str) -> Option<String> {
	wire_sizing::current_source_label(source).map(str::to_string)
}

#[wasm_bindgen]
pub fn read_concept(concept_json: &str) -> Result<String, JsError> {
	match from_str(concept_json) {
		Ok(request) => property_registry::read_concept(&request).map(|reading| to_json(&reading)).map_err(|message| JsError::new(&message)),
		Err(error) => Err(malformed("read_concept", error)),
	}
}

#[wasm_bindgen]
pub fn locate_property(data_json: &str, locator: &str) -> Result<Option<u32>, JsError> {
	let data: NodeData = from_str(data_json).map_err(|error| malformed("locate_property", error))?;
	match property_registry::locate_property(&data.properties, locator) {
		Some(found) => Ok(found.map(|at| at as u32)),
		None => Err(JsError::new(&format!("locate_property: no locator {locator:?}"))),
	}
}

#[wasm_bindgen]
pub fn validation_rules() -> Result<String, JsError> {
	Ok(to_json(&validation::validation_rules()))
}

#[wasm_bindgen]
pub fn validation_thresholds() -> Result<String, JsError> {
	Ok(to_json(&validation::THRESHOLDS))
}
