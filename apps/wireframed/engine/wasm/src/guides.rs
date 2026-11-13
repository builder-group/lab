//! Exports for the calculators' guides.

use wasm_bindgen::prelude::*;
use wireframed_core::guides;
use wireframed_core::reexports::{Serialize, from_str, to_string};

/// The error text every JSON-taking export gives for input it can't parse.
fn malformed(export: &str, error: impl std::fmt::Display) -> JsError {
	JsError::new(&format!("{export}: malformed JSON: {error}"))
}

fn json(guide: &impl Serialize) -> String {
	to_string(guide).expect("a guide always serializes")
}

#[wasm_bindgen]
pub fn guide_circuit(options_json: &str) -> Result<String, JsError> {
	let args = from_str(options_json).map_err(|error| malformed("guide_circuit", error))?;
	Ok(json(&guides::guide_circuit(&args)))
}

#[wasm_bindgen]
pub fn guide_dcdc(options_json: &str) -> Result<String, JsError> {
	let args = from_str(options_json).map_err(|error| malformed("guide_dcdc", error))?;
	Ok(json(&guides::guide_dcdc(&args)))
}

#[wasm_bindgen]
pub fn guide_inverter(options_json: &str) -> Result<String, JsError> {
	let args = from_str(options_json).map_err(|error| malformed("guide_inverter", error))?;
	Ok(json(&guides::guide_inverter(&args)))
}

#[wasm_bindgen]
pub fn guide_fuse_size(options_json: &str) -> Result<String, JsError> {
	let args = from_str(options_json).map_err(|error| malformed("guide_fuse_size", error))?;
	Ok(json(&guides::guide_fuse_size(&args)))
}

#[wasm_bindgen]
pub fn guide_solar_array(options_json: &str) -> Result<String, JsError> {
	let args = from_str(options_json).map_err(|error| malformed("guide_solar_array", error))?;
	Ok(json(&guides::guide_solar_array(&args)))
}

#[wasm_bindgen]
pub fn guide_wire_size(options_json: &str) -> Result<String, JsError> {
	let args = from_str(options_json).map_err(|error| malformed("guide_wire_size", error))?;
	Ok(json(&guides::guide_wire_size(&args)))
}
