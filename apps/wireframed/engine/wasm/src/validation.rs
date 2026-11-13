//! The export that runs every validation rule.

use wasm_bindgen::prelude::*;
use wireframed_core::{session, validation};

use crate::foundation::no_session;

#[wasm_bindgen]
pub fn run_validation(handle: u32, options_json: &str) -> Result<String, JsError> {
	session::with_working(handle, |session| validation::run_validation(session, options_json)).ok_or_else(|| no_session(handle))?.map_err(|message| JsError::new(&message))
}
