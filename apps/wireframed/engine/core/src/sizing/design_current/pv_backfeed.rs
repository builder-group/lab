//! A string with no fuse of its own can have every other string in parallel with it feeding back through a fault, so its
//! wire has to take their combined current.

use crate::diagram::{DiagramNode, Wire};
use crate::jsinterop::{number_to_string, to_fixed};
use crate::sizing::netlist::{EndType, Netlist, string_nodes, strings_sharing_conductor};
use crate::solar_strings::SolarString;
use crate::wire_sizing::pv_strings::string_current;

/// IEC 62548-1 and NEC 690.9: each string's Isc with this margin.
const BACKFEED_FACTOR: f64 = 1.25;

fn is_pole(end: &EndType<'_>, negative: bool) -> bool {
	end.is(if negative { "PV-" } else { "PV+" })
}

/// The wire's pole, if both its ends are on the same one.
fn pole_of_wire(netlist: &Netlist<'_>, wire: usize) -> Option<bool> {
	let (source, target) = netlist.ends(wire);
	[false, true].into_iter().find(|negative| [source, target].iter().all(|end| end.and_then(|end| end.end_type).is_some_and(|end_type| is_pole(&end_type, *negative))))
}

/// What an unfused string's wire has to take from the strings in parallel with it, and why. `None` if it's fused off from
/// them on either pole, or has fewer than two others.
pub fn backfeed_floor(netlist: &Netlist<'_>, strings: &[SolarString], own: usize, wire: &Wire, nodes: &[DiagramNode]) -> Option<(f64, String)> {
	let own_string = &strings[own];
	let own_panels = string_nodes(netlist, own_string);
	if own_panels.is_empty() {
		return None;
	}
	if strings_sharing_conductor(netlist, &own_panels, strings, own, false, true).is_empty() || strings_sharing_conductor(netlist, &own_panels, strings, own, true, true).is_empty() {
		return None;
	}
	let wire_position = netlist.wire_position(&wire.id)?;
	let negative = pole_of_wire(netlist, wire_position)?;
	let others = strings_sharing_conductor(netlist, &own_panels, strings, own, negative, false);
	if others.len() < 2 {
		return None;
	}
	let own_current = string_current(&own_string.panel_ids, nodes)?;
	let floor: f64 = others.iter().map(|other| string_current(&strings[*other].panel_ids, nodes).unwrap_or(own_current) * BACKFEED_FACTOR).sum();
	let count = others.len();
	let why = format!(
		"back-feed from {count} other unfused strings in parallel: {count} × Isc × {} = {}A floor (IEC 62548-1, NEC 690.9) — a fuse on each string lifts it",
		number_to_string(BACKFEED_FACTOR),
		to_fixed(floor, 1)
	);
	Some((floor, why))
}
