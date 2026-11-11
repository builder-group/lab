//! The JS API.

use wasm_bindgen::prelude::*;
use wireframed_core::wire_sizing;

mod boards;
mod distributor_connections;
mod foundation;
mod guides;
mod inline_fuses;
mod main_battery_fuse;
mod pv_strings;
mod routing;
mod routing_bundles;
mod polylines;
mod simulation;
mod slot_ratings;
mod sizing;
mod switch_paths;
mod system_design;
mod validation;
mod wire_tables;

pub use wire_tables::*;
pub use distributor_connections::*;
pub use foundation::*;
pub use guides::*;
pub use pv_strings::*;
pub use routing::*;
pub use routing_bundles::*;
pub use polylines::*;
pub use simulation::*;
pub use sizing::*;
pub use switch_paths::*;
pub use system_design::*;
pub use validation::*;

#[wasm_bindgen]
pub fn format_wire_size(size: f64, unit: Option<String>) -> String {
	wire_sizing::format_wire_size(size, unit.as_deref())
}
