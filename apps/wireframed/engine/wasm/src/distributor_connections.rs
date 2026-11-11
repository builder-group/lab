//! Exports for what's wired to a distributor.

use wasm_bindgen::prelude::*;
use wireframed_core::distributor_connections;
use wireframed_core::session::{self, Session};

use crate::foundation::no_session;

fn answer(handle: u32, node_id: &str, find: fn(&Session, &str) -> Result<String, String>) -> Result<String, JsError> {
	session::with_electrical(handle, |session| find(session, node_id)).ok_or_else(|| no_session(handle))?.map_err(|message| JsError::new(&message))
}

#[wasm_bindgen]
pub fn find_connected_batteries(handle: u32, node_id: &str) -> Result<String, JsError> {
	answer(handle, node_id, distributor_connections::find_connected_batteries)
}

#[wasm_bindgen]
pub fn find_connected_components(handle: u32, node_id: &str) -> Result<String, JsError> {
	answer(handle, node_id, distributor_connections::find_connected_components)
}

#[wasm_bindgen]
pub fn find_connected_dc_appliances(handle: u32, node_id: &str) -> Result<String, JsError> {
	answer(handle, node_id, distributor_connections::find_connected_dc_appliances)
}
