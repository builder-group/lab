pub mod auto_distributor_fuses;
pub mod auto_fuse_sizing;
pub mod board_devices;
pub mod capabilities;
pub mod circuit_runs;
pub mod component_checks;
pub mod diagram;
pub mod diagram_cache;
pub mod distributor_connections;
pub mod fdlibm;
pub mod fuse_ladders;
pub mod fuse_positions;
pub mod guides;
pub mod jsinterop;
pub mod memo;
pub mod layout;
pub mod parallel_conductors;
pub mod property_registry;
pub mod property_values;
pub mod position_names;
pub mod pv_string_slots;
pub mod relay_positions;
pub mod routing;
pub mod shared_sizing;
pub mod session;
pub mod simulation;
pub mod sizing;
pub mod solar_strings;
pub mod spec;
pub mod switch_topology;
pub mod system_design;
pub mod tables;
pub mod validation;
pub mod vehicle_side;
pub mod wire_sizing;

/// What the wasm crate needs from the serialization crates, so they stay declared in one place.
pub mod reexports {
	pub use serde::Serialize;
	pub use serde_json::{from_str, to_string};
}
