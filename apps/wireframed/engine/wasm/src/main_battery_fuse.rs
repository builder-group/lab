//! Exports sizing the fuse that protects a battery bank.

use wasm_bindgen::prelude::*;
use wireframed_core::auto_distributor_fuses::{self, MainFuseRequest};
use wireframed_core::diagram::DiagramNode;
use wireframed_core::diagram_cache::DiagramView;
use wireframed_core::pv_string_slots::FuseArgs;
use wireframed_core::reexports::{from_str, to_string};
use wireframed_core::session;

use crate::foundation::{malformed, no_session};

fn node_in<'a>(view: DiagramView<'a>, node_id: &str) -> Result<&'a DiagramNode, JsError> {
	view.nodes.iter().find(|node| node.id == node_id).ok_or_else(|| JsError::new(&format!("no node \"{node_id}\" in this diagram")))
}

#[wasm_bindgen]
pub fn size_main_battery_fuse_at_node(handle: u32, node_id: &str, options_json: &str) -> Result<String, JsError> {
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("size_main_battery_fuse_at_node", error))?;
	session::with_electrical(handle, |session| {
		let view = session.electrical();
		let node = node_in(view, node_id)?;
		let sizing = auto_distributor_fuses::size_main_fuse(&MainFuseRequest::for_args(node, view, &args), &auto_distributor_fuses::POWER_IN_CLASS_T);
		Ok(session.name_positions(to_string(&sizing).expect("these types always serialize")))
	})
	.ok_or_else(|| no_session(handle))?
}

#[wasm_bindgen]
pub fn build_class_t_power_in_fuses(handle: u32, node_id: &str, options_json: &str) -> Result<String, JsError> {
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("build_class_t_power_in_fuses", error))?;
	session::with_electrical(handle, |session| {
		let view = session.electrical();
		let node = node_in(view, node_id)?;
		let request = MainFuseRequest::for_args(node, view, &args);
		let fuses = auto_distributor_fuses::build_class_t_power_in_fuses(node, view, request.voltage, request.buffers, args.force);
		Ok(session.name_positions(to_string(&fuses).expect("these types always serialize")))
	})
	.ok_or_else(|| no_session(handle))?
}
