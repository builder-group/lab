//! Exports for the electrical standards, conductor tables and breaker ratings.

use wasm_bindgen::prelude::*;
use wireframed_core::fuse_ladders::{self, BreakerAtMostArgs};
use wireframed_core::reexports::{from_str, to_string};
use wireframed_core::wire_sizing;

/// The error text every JSON-taking export gives for input it can't parse.
fn malformed(export: &str, error: impl std::fmt::Display) -> JsError {
	JsError::new(&format!("{export}: malformed JSON: {error}"))
}

#[wasm_bindgen]
pub fn ambient_derating_factor(standard: Option<String>, ambient_c: f64, temperature_rating: Option<u32>) -> f64 {
	let standard = wire_sizing::standard_or_default(standard.as_deref());
	match temperature_rating {
		Some(rating) => standard.ambient_factor_for_rating(ambient_c, rating),
		None => standard.ambient_factor(ambient_c),
	}
}

#[wasm_bindgen]
pub fn grouping_derating_factor(standard: Option<String>, count: f64, conductors_per_circuit: Option<f64>) -> f64 {
	let standard = wire_sizing::standard_or_default(standard.as_deref());
	standard.grouping_factor(standard.grouping_count(count, conductors_per_circuit.unwrap_or(2.0)))
}

#[wasm_bindgen]
pub fn installation_method_id(standard: Option<String>, method: Option<String>) -> String {
	wire_sizing::standard_or_default(standard.as_deref()).installation_method(method.as_deref()).id.to_string()
}

/// Without a table entry, not a number.
#[wasm_bindgen]
pub fn guide_conductor_ampacity(mm2: f64, temperature_rating: u32, standard: Option<String>) -> f64 {
	let standard = wire_sizing::standard_or_default(standard.as_deref());
	wire_sizing::conductor_ampacity(mm2, temperature_rating, false, standard, None).unwrap_or(f64::NAN)
}

#[wasm_bindgen]
pub fn wire_area_mm2(size: Option<f64>, size_text: Option<String>, unit: Option<String>) -> Option<f64> {
	wire_sizing::wire_area_mm2(size, size_text.as_deref(), unit.as_deref())
}

#[wasm_bindgen]
pub fn breaker_at_most(options_json: &str) -> Result<String, JsError> {
	let args: BreakerAtMostArgs = from_str(options_json).map_err(|error| malformed("breaker_at_most", error))?;
	Ok(to_string(&fuse_ladders::breaker_at_most(&args)).expect("an optional number always serializes"))
}

#[wasm_bindgen]
pub fn load_circuit(component_id: &str, port_types_json: &str) -> Result<Option<String>, JsError> {
	let port_types: Vec<String> = from_str(port_types_json).map_err(|error| malformed("load_circuit", error))?;
	Ok(wire_sizing::load_circuit(component_id, &port_types).map(str::to_string))
}
