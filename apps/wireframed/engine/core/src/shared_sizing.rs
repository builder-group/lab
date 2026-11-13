//! What devices come to from a point in a diagram, for sizing a fuse or a wire there.

use std::collections::{BTreeSet, HashSet};

use crate::diagram_cache::{DiagramView, view_cache};
use crate::sizing::demand::{CurrentReading, DemandQuery, DeviceTally, SWITCH_POSITION_BUDGET, demand_from};

use crate::wire_sizing::SizingBuffers;

/// How to look from a point.
#[derive(Clone, Copy, Debug, Default)]
pub struct TallyOptions<'a> {
	/// Size devices under these, assuming what a part doesn't state. Without them, only the catalogue's figures count.
	pub buffers: Option<SizingBuffers>,
	/// The wire arrived by, which isn't followed back.
	pub arrival_wire: Option<&'a str>,
	/// Which port type to follow, DC+ if not given.
	pub port_type: Option<&'a str>,
}

/// What's reachable from a node along a port type comes to, seen at this voltage. A node that isn't there has nothing behind it.
pub fn device_tally_at(node_id: &str, view: DiagramView<'_>, voltage: f64, options: &TallyOptions<'_>) -> DeviceTally {
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	let Some(node) = netlist.node_position(node_id) else { return DeviceTally::default() };
	let reading = options.buffers.map_or(CurrentReading::Catalogue, CurrentReading::Sized);
	let arrival_wire = options.arrival_wire.and_then(|wire| netlist.wire_position(wire));
	let query = DemandQuery { reading, arrival_wire, port_type: options.port_type.unwrap_or("DC+"), voltage, node };
	demand_from(netlist, &query, &BTreeSet::new(), SWITCH_POSITION_BUDGET, HashSet::new())
}
