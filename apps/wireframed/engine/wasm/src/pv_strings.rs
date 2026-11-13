//! Exports for solar strings and the fuses on them.

use wasm_bindgen::prelude::*;
use wireframed_core::diagram::DiagramNode;
use wireframed_core::diagram_cache::DiagramView;
use wireframed_core::pv_string_slots::{self, FuseArgs};
use wireframed_core::reexports::{Serialize, from_str, to_string};
use wireframed_core::session::{self, Session};
use wireframed_core::sizing::netlist;
use wireframed_core::solar_strings::{self, StringConfiguration};

use crate::foundation::{malformed, no_session};

/// An answer in JSON, with any position nodes called what the user knows them as.
fn named_json<T: Serialize>(session: &Session, value: &T) -> String {
	session.name_positions(to_string(value).expect("these types always serialize"))
}

fn node_in<'a>(view: DiagramView<'a>, node_id: &str) -> Result<&'a DiagramNode, JsError> {
	view.nodes.iter().find(|node| node.id == node_id).ok_or_else(|| JsError::new(&format!("no node \"{node_id}\" in this diagram")))
}

#[wasm_bindgen]
pub fn find_pv_path(handle: u32, from: &str, to: &str) -> Result<String, JsError> {
	session::with_electrical(handle, |session| named_json(session, &netlist::find_pv_path(from, to, session.electrical()))).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn detect_string_configuration(handle: u32, panel_ids_json: &str) -> Result<String, JsError> {
	let panel_ids: Vec<String> = from_str(panel_ids_json).map_err(|error| malformed("detect_string_configuration", error))?;
	session::with_electrical(handle, |session| named_json(session, &solar_strings::detect_string_configuration(&panel_ids, session.electrical()))).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn get_string_electrical_summary(handle: u32, config_json: &str) -> Result<String, JsError> {
	let config: StringConfiguration = from_str(config_json).map_err(|error| malformed("get_string_electrical_summary", error))?;
	session::with_electrical(handle, |session| named_json(session, &solar_strings::string_electrical_summary(&config, session.electrical().nodes))).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn build_pv_string_fuses(handle: u32, node_id: &str, options_json: &str) -> Result<String, JsError> {
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("build_pv_string_fuses", error))?;
	session::with_electrical(handle, |session| {
		let view = session.electrical();
		Ok(named_json(session, &pv_string_slots::build_pv_string_fuses(node_in(view, node_id)?, view, &args)))
	})
	.ok_or_else(|| no_session(handle))?
}

#[wasm_bindgen]
pub fn slot_fuse_family(handle: u32, node_id: &str, connected_json: &str, way: Option<u32>) -> Result<String, JsError> {
	let connected: Vec<String> = from_str(connected_json).map_err(|error| malformed("slot_fuse_family", error))?;
	session::with_electrical(handle, |session| {
		let view = session.electrical();
		Ok(named_json(session, &pv_string_slots::slot_fuse_family(node_in(view, node_id)?, &connected, way, view)))
	})
	.ok_or_else(|| no_session(handle))?
}
