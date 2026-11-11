//! Exports served by the sizing cluster.

use wasm_bindgen::prelude::*;
use wireframed_core::diagram_cache::DiagramView;
use wireframed_core::diagram::DiagramNode;
use wireframed_core::reexports::{Serialize, from_str, to_string};
use wireframed_core::sizing::netlist;
use wireframed_core::sizing::settle::SettleArgs;
use wireframed_core::wire_sizing::SizingBuffers;
use wireframed_core::wire_sizing::effective_voltage::effective_voltage;
use wireframed_core::wire_sizing::evaluate::{SizingArgs, SizingSettings, size_session_wire};
use wireframed_core::{circuit_runs, component_checks, diagram_cache, session, vehicle_side};

use crate::foundation::{malformed, no_session};

/// What voltage a wire runs at. A plain ground link is asked about as a real conductor, and its landing's chassis stud is
/// why the whole diagram, not the electrical view, is what it's landed in.
#[wasm_bindgen]
pub fn get_effective_voltage_for_wire(handle: u32, wire_id: &str, fallback_voltage: f64) -> Result<String, JsError> {
	let outcome = session::with(handle, |session| {
		let working = session.working();
		let wire = diagram_cache::wire(working, wire_id).ok_or_else(|| format!("no wire \"{wire_id}\" in this diagram"))?;
		let voltage = match diagram_cache::ground_landing::land_ground_link(wire, working.into()) {
			Some(landed) => effective_voltage(&landed.wire, landed.view(), fallback_voltage),
			None => session.open(session.electrical(), || effective_voltage(wire, session.electrical(), fallback_voltage)),
		};
		Ok::<String, String>(session.name_positions(to_string(&voltage).expect("these types always serialize")))
	});
	outcome.ok_or_else(|| no_session(handle))?.map_err(|message| JsError::new(&message))
}

/// Sizes a whole system to a fixed point, and says what to write back.
#[wasm_bindgen]
pub fn settle(handle: u32, options_json: &str) -> Result<String, JsError> {
	let args: SettleArgs = from_str(options_json).map_err(|error| malformed("settle", error))?;
	session::with_working(handle, |session| wireframed_core::sizing::settle::settle(session, &args)).ok_or_else(|| no_session(handle))
}

/// What a wire is to be sized to. A plain ground link is asked about as a real conductor, landed as `get_effective_voltage_for_wire`'s is.
#[wasm_bindgen]
pub fn size_wire(handle: u32, wire_id: &str, options_json: &str) -> Result<String, JsError> {
	let args: SizingArgs = from_str(options_json).map_err(|error| malformed("size_wire", error))?;
	let outcome = session::with(handle, |session| {
		let working = session.working();
		let wire = diagram_cache::wire(working, wire_id).ok_or_else(|| format!("no wire \"{wire_id}\" in this diagram"))?;
		let settings = SizingSettings::from(&args);
		let buffers = SizingBuffers::from_args(args.buffers.as_ref());
		let sized = size_session_wire(session, wire, &settings, &buffers);
		Ok::<String, String>(session.name_positions(to_string(&sized.sizing).expect("these types always serialize")))
	});
	outcome.ok_or_else(|| no_session(handle))?.map_err(|message| JsError::new(&message))
}

#[wasm_bindgen]
pub fn get_system_voltage(handle: u32) -> Result<f64, JsError> {
	session::with_electrical(handle, |session| component_checks::system_voltage(session.electrical())).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn get_ac_voltage(handle: u32) -> Result<f64, JsError> {
	session::with_electrical(handle, |session| component_checks::ac_voltage(session.electrical())).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn get_battery_bank_ah(handle: u32) -> Result<Option<f64>, JsError> {
	session::with_electrical(handle, |session| component_checks::battery_bank_ah(session.electrical())).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn vehicle_battery_ids(handle: u32) -> Result<String, JsError> {
	session::with_electrical(handle, |session| to_string(&vehicle_side::vehicle_battery_node_ids(session.electrical())).expect("these types always serialize")).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn should_auto_size_wire(handle: u32, wire_id: &str) -> Result<bool, JsError> {
	session::with_working(handle, |session| {
		let working = session.working();
		diagram_cache::wire(working, wire_id).is_some_and(|wire| netlist::should_auto_size_wire(&working.nodes, wire))
	})
	.ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn effective_parallel_count(handle: u32, wire_id: &str) -> Result<u32, JsError> {
	let outcome = session::with_working(handle, |session| {
		let working = session.working();
		let wire = diagram_cache::wire(working, wire_id).ok_or_else(|| format!("no wire \"{wire_id}\" in this diagram"))?;
		Ok::<u32, String>(diagram_cache::effective_parallel_count(&working.wires, wire))
	});
	outcome.ok_or_else(|| no_session(handle))?.map_err(|message| JsError::new(&message))
}

/// Whether this wire is bolted straight between two buses, so there's no cable to size.
#[wasm_bindgen]
pub fn is_lynx_bolted_bus_connection(handle: u32, wire_id: &str) -> Result<bool, JsError> {
	session::with_working(handle, |session| diagram_cache::wire(session.working(), wire_id).is_some_and(|wire| wire.connection_type.as_deref() == Some("direct"))).ok_or_else(|| no_session(handle))
}

#[wasm_bindgen]
pub fn trace_circuit_runs(handle: u32) -> Result<String, JsError> {
	session::with_working(handle, |session| {
		let runs = circuit_runs::trace_circuit_runs(session.working().into());
		session.name_positions(to_string(&runs).expect("these types always serialize"))
	})
	.ok_or_else(|| no_session(handle))
}

/// Answers a question about a run with something to serialize, then names any positions in it.
fn query_runs<T: Serialize>(handle: u32, query: impl FnOnce(&[circuit_runs::CircuitRun<'_>], DiagramView<'_>) -> T) -> Result<String, JsError> {
	session::with_working(handle, |session| {
		let view = DiagramView::from(session.working());
		let answer = query(&circuit_runs::trace_circuit_runs(view), view);
		session.name_positions(to_string(&answer).expect("these types always serialize"))
	})
	.ok_or_else(|| no_session(handle))
}

fn run_ids(runs: Vec<&circuit_runs::CircuitRun<'_>>) -> Vec<String> {
	runs.into_iter().map(|run| run.id.clone()).collect()
}

#[wasm_bindgen]
pub fn find_paired_dc_run(handle: u32, run_id: &str) -> Result<String, JsError> {
	query_runs(handle, |runs, _| circuit_runs::find_paired_dc_run(runs, run_id).map(|run| run.id.clone()))
}

#[wasm_bindgen]
pub fn find_ac_peer_runs(handle: u32, run_id: &str) -> Result<String, JsError> {
	query_runs(handle, |runs, _| run_ids(circuit_runs::find_ac_peer_runs(runs, run_id)))
}

#[wasm_bindgen]
pub fn find_pv_peer_runs(handle: u32, run_id: &str) -> Result<String, JsError> {
	query_runs(handle, |runs, view| run_ids(circuit_runs::find_pv_peer_runs(runs, run_id, view)))
}

#[wasm_bindgen]
pub fn describe_node(node_json: &str) -> Result<String, JsError> {
	let node: DiagramNode = from_str(node_json).map_err(|error| malformed("describe_node", error))?;
	Ok(to_string(&component_checks::node_facts(&node)).expect("node facts always serialize"))
}
