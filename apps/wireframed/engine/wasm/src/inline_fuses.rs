//! Exports sizing the inline fuses of a diagram.

use wasm_bindgen::prelude::*;
use wireframed_core::auto_fuse_sizing::{self, FuseSizing};
use wireframed_core::component_checks::system_voltage;
use wireframed_core::pv_string_slots::FuseArgs;
use wireframed_core::reexports::{from_str, to_string};
use wireframed_core::session;
use wireframed_core::wire_sizing::SizingBuffers;

use crate::foundation::{malformed, no_session};

#[wasm_bindgen]
pub fn auto_size_fuse_on_connection(handle: u32, wire_id: &str, options_json: &str) -> Result<String, JsError> {
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("auto_size_fuse_on_connection", error))?;
	session::with_electrical(handle, |session| {
		let view = session.electrical();
		let suggestion = view.wires.iter().find(|wire| wire.id == wire_id).and_then(|wire| {
			let voltage = args.system_voltage.unwrap_or_else(|| system_voltage(view));
			let sizing = FuseSizing { view, voltage, standard: args.installation_standard.as_deref(), buffers: SizingBuffers::from_args(args.buffers.as_ref()) };
			auto_fuse_sizing::size_fuse_on_wire(wire, &sizing)
		});
		session.name_positions(to_string(&suggestion).expect("these types always serialize"))
	})
	.ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn recalculate_all_inline_fuses(handle: u32, options_json: &str) -> Result<String, JsError> {
	let args: FuseArgs = from_str(options_json).map_err(|error| malformed("recalculate_all_inline_fuses", error))?;
	session::with_electrical(handle, |session| session.name_positions(to_string(&auto_fuse_sizing::recalculate_inline_fuses(session.electrical(), &args)).expect("these types always serialize")))
		.ok_or_else(|| no_session(handle))
}
