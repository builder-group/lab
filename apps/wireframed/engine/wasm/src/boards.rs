//! Exports filling in and sizing again the fuses on a diagram's boards.

use wasm_bindgen::prelude::*;
use wireframed_core::auto_distributor_fuses;
use wireframed_core::pv_string_slots::FuseArgs;
use wireframed_core::reexports::{from_str, to_string};
use wireframed_core::session;

use crate::foundation::{malformed, no_session};

#[wasm_bindgen]
pub fn auto_populate_distributor_fuses(handle: u32, options_json: &str) -> Result<String, JsError> {
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("auto_populate_distributor_fuses", error))?;
	session::with_electrical(handle, |session| {
		let boards = auto_distributor_fuses::auto_populate_board_fuses(session.electrical(), &args);
		session.name_board_fuses(to_string(&boards).expect("these types always serialize"))
	})
	.ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn recalculate_distributor_fuses(handle: u32, options_json: &str) -> Result<String, JsError> {
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("recalculate_distributor_fuses", error))?;
	session::with_electrical(handle, |session| {
		let boards = auto_distributor_fuses::recalculate_board_fuses(session.electrical(), &args);
		session.name_board_fuses(to_string(&boards).expect("these types always serialize"))
	})
	.ok_or_else(|| no_session(handle))
}
