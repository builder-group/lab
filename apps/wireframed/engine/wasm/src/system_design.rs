//! Exports served by the system design module.

use wasm_bindgen::prelude::*;
use wireframed_core::system_design;

#[wasm_bindgen]
pub fn design_system(input_json: &str) -> Result<String, JsError> {
	system_design::design_system(input_json).map_err(|message| JsError::new(&message))
}

#[wasm_bindgen]
pub fn design_alternatives(input_json: &str) -> Result<String, JsError> {
	system_design::design_alternatives(input_json).map_err(|message| JsError::new(&message))
}
