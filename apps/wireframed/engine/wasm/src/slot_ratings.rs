//! Exports suggesting what a slot on a fuse board should be rated, and sizing the fuses in front of a battery bank.

use wasm_bindgen::prelude::*;
use wireframed_core::auto_distributor_fuses::{self, position_serving};
use wireframed_core::diagram::DiagramNode;
use wireframed_core::diagram_cache::DiagramView;
use wireframed_core::distributor_connections::ConnectedComponent;
use wireframed_core::pv_string_slots::FuseArgs;
use wireframed_core::reexports::{from_str, to_string};
use wireframed_core::session;

use crate::foundation::{malformed, no_session};

fn node_in<'a>(view: DiagramView<'a>, node_id: &str) -> Result<&'a DiagramNode, JsError> {
	view.nodes.iter().find(|node| node.id == node_id).ok_or_else(|| JsError::new(&format!("no node \"{node_id}\" in this diagram")))
}

#[wasm_bindgen]
pub fn recalculate_main_battery_fuses(handle: u32, options_json: &str) -> Result<String, JsError> {
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("recalculate_main_battery_fuses", error))?;
	session::with_electrical(handle, |session| {
		let fuses = auto_distributor_fuses::recalculate_main_battery_fuses(session.electrical(), &args);
		session.name_positions(to_string(&fuses).expect("these types always serialize"))
	})
	.ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn suggest_distributor_slot_rating(handle: u32, fuse_id: &str, connection_id: &str, options_json: &str) -> Result<String, JsError> {
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("suggest_distributor_slot_rating", error))?;
	session::with_electrical(handle, |session| {
		let view = session.electrical();
		let fuse_id = if session.is_split() { position_serving(&session.positions, fuse_id, &[connection_id], view) } else { fuse_id };
		let fuse = node_in(view, fuse_id)?;
		let connection = node_in(view, connection_id)?;
		let rating = auto_distributor_fuses::suggest_slot_rating(fuse, connection, view, &args);
		Ok(session.name_positions(to_string(&rating).expect("these types always serialize")))
	})
	.ok_or_else(|| no_session(handle))?
}

#[wasm_bindgen]
pub fn suggest_distributor_slot_rating_for_group(handle: u32, fuse_id: &str, group_json: &str, options_json: &str) -> Result<String, JsError> {
	let group: ConnectedComponent = from_str(group_json).map_err(|error| malformed("suggest_distributor_slot_rating_for_group", error))?;
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("suggest_distributor_slot_rating_for_group", error))?;
	session::with_electrical(handle, |session| {
		let view = session.electrical();
		let fuse_id = if session.is_split() {
			let mut connected = vec![group.node_id.as_str()];
			connected.extend(group.grouped_nodes.iter().flatten().map(|member| member.node_id.as_str()));
			position_serving(&session.positions, fuse_id, &connected, view)
		} else {
			fuse_id
		};
		let fuse = node_in(view, fuse_id)?;
		let rating = auto_distributor_fuses::suggest_slot_rating_for_group(fuse, &group, view, &args);
		Ok(session.name_positions(to_string(&rating).expect("these types always serialize")))
	})
	.ok_or_else(|| no_session(handle))?
}
