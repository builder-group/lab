//! Exports served by the simulation module.

use wasm_bindgen::prelude::*;
use wireframed_core::{session, simulation};

use crate::foundation::no_session;

#[wasm_bindgen]
pub fn board_rail(devices_json: &str, existing_ways: u32) -> Result<String, JsError> {
	simulation::board::board_rail(devices_json, existing_ways).map_err(|message| JsError::new(&message))
}

#[wasm_bindgen]
pub fn simulate_energy_flow(handle: u32, options_json: &str) -> Result<String, JsError> {
	session::with(handle, |session| simulation::simulate_energy_flow(session, options_json)).ok_or_else(|| no_session(handle))?.map_err(|message| JsError::new(&message))
}
