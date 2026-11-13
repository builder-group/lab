//! What a wire in a PV array has to carry, worked out from which strings reach a charge controller through it and what
//! protects them on the way.

use std::collections::{BTreeMap, BTreeSet};

use crate::capabilities::key_capabilities;
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::{DiagramView, view_cache};
use crate::jsinterop::{number_to_string, to_fixed};
use crate::simulation::protection::panel_rating;
use crate::sizing::design_current::pv_backfeed::backfeed_floor;
use crate::sizing::netlist::{EndType, NetEnd, Netlist};
use crate::sizing::pv::{PoleState, Reached, arrive_at, distances_along_pole, path_down_distances};
use crate::sizing::trace::{is_charge_controller_like, is_pv_protection};
use crate::solar_strings::{SolarString, detect_string_configuration, estimated_vmp, panel_imp, panel_isc, panel_rated_power, panel_vmp};

/// A fuse is taken as carrying this much over its rating.
const FUSE_MARGIN: f64 = 1.025;
/// NEC 690.8: 1.25 for irradiance, 1.25 again for continuous duty.
const NEC_690_8_FACTOR: f64 = 1.5625;
/// Imp stands in for Isc with this much added.
const IMP_TO_ISC: f64 = 1.1;
/// Currents this close read as one figure, however many strings have it.
const SAME_CURRENT_TOLERANCE: f64 = 0.05;

/// What a PV wire is sized for. `None` from `pv_wire_design_current` means the wire isn't on any string's way to a controller.
#[derive(Clone, Debug, PartialEq)]
pub struct PvWireCurrent {
	/// The protection that sets the size, when one does.
	pub fuse_rating: Option<f64>,
	pub design_current: f64,
	pub note: String,
	/// How many strings come through the wire.
	pub string_count: usize,
}

/// One string through the wire.
struct StringThrough<'a> {
	index: usize,
	panel_count: usize,
	/// The smallest protection between the panels and the wire, wire included.
	fuse: Option<(&'a str, f64)>,
	current: Option<f64>,
}

/// The strings that share a fuse.
struct SharedFuse {
	rating: f64,
	/// What the strings known to have a current add up to.
	total: f64,
	currents: Vec<f64>,
	strings: usize,
	all_known: bool,
}

fn is_pv_end(end: &EndType<'_>) -> bool {
	end.is_either("PV-", "PV+")
}

/// An open port says nothing about what it carries, so it can be part of a PV run.
fn is_pv_or_dc_end(end: &EndType<'_>) -> bool {
	is_pv_end(end) || end.is_either("DC+", "DC-") || end.is("OPEN")
}

fn whole(node: usize) -> PoleState<'static> {
	PoleState { node, reached: Reached::Whole }
}

/// The current one panel's own power implies.
fn current_from_power(panel: &DiagramNode) -> Option<f64> {
	let watts = panel_rated_power(panel)?;
	let vmp = panel_vmp(panel).or_else(|| estimated_vmp(panel)).filter(|vmp| *vmp > 0.0)?;
	Some(watts / vmp * IMP_TO_ISC)
}

/// A series string carries what its weakest panel does: every panel's Isc if all state one, or else every panel's Imp with a
/// margin, or else what any panel's power implies.
pub fn string_current(panel_ids: &[String], nodes: &[DiagramNode]) -> Option<f64> {
	let panels: Vec<&DiagramNode> = panel_ids.iter().filter_map(|id| view_cache::first_node(nodes, id)).collect();
	let weakest = |readings: Vec<f64>| readings.into_iter().fold(f64::INFINITY, f64::min);
	let readings_of = |reading: fn(&DiagramNode) -> Option<f64>| -> Vec<f64> { panels.iter().filter_map(|panel| reading(panel)).collect() };
	let isc = readings_of(panel_isc);
	if !isc.is_empty() && isc.len() == panels.len() {
		return Some(weakest(isc));
	}
	let imp = readings_of(panel_imp);
	if !imp.is_empty() && imp.len() == panels.len() {
		return Some(weakest(imp) * IMP_TO_ISC);
	}
	let from_power = readings_of(current_from_power);
	(!from_power.is_empty()).then(|| weakest(from_power))
}

/// The path from a string's panels to a controller, if there's a shortest one that takes in this wire's two nodes. It goes
/// by PV cable alone if the controller can be reached that way.
fn path_through_wire<'a>(netlist: &Netlist<'a>, string: &SolarString, controller: &DiagramNode, wire: &Wire) -> Option<Vec<usize>> {
	let controller = netlist.node_position(&controller.id)?;
	let panels: BTreeSet<usize> = string.panel_ids.iter().filter_map(|id| netlist.node_position(id)).collect();
	if panels.is_empty() {
		return None;
	}
	let source = netlist.node_position(&wire.source_node_id)?;
	let target = netlist.node_position(&wire.target_node_id)?;

	let starts: Vec<PoleState<'a>> = panels.iter().map(|panel| whole(*panel)).collect();
	let goal = whole(controller);
	let by_pv_alone = distances_along_pole(netlist, &panels, is_pv_end, &starts).contains_key(&goal);
	let allows = if by_pv_alone { is_pv_end } else { is_pv_or_dc_end };
	let from_panels = distances_along_pole(netlist, &panels, allows, &starts);
	let from_controller = distances_along_pole(netlist, &panels, allows, &[goal]);
	let total = *from_panels.get(&goal)?;

	let is_allowed = |end: Option<NetEnd<'_>>| end.and_then(|end| end.end_type).is_some_and(|end_type| allows(&end_type));
	let links: Vec<(PoleState<'a>, PoleState<'a>)> = netlist
		.wires_at(source)
		.iter()
		.filter(|link| {
			let (a, b) = netlist.ends(**link);
			is_allowed(a) && is_allowed(b)
		})
		.filter_map(|link| {
			let far = netlist.far_end(*link, source).filter(|end| end.node == target)?;
			let own = netlist.own_end(*link, source)?;
			Some((arrive_at(netlist, &panels, &own), arrive_at(netlist, &panels, &far)))
		})
		.collect();
	if links.is_empty() {
		return None;
	}

	if panels.contains(&source) && panels.contains(&target) {
		// A wire between two of the string's own panels: it leads to whichever is nearer the controller.
		let closeness = |node: usize| (from_controller.get(&whole(node)).copied().unwrap_or(usize::MAX), netlist.nodes[node].id.as_bytes());
		let (nearer, further) = if closeness(target) <= closeness(source) { (target, source) } else { (source, target) };
		from_controller.get(&whole(nearer))?;
		let mut path = vec![further];
		path.extend(path_down_distances(netlist, &panels, allows, whole(nearer), &from_controller));
		return Some(path);
	}

	let is_on_a_shortest_path = |panel_side: &PoleState<'a>, controller_side: &PoleState<'a>| match (from_panels.get(panel_side), from_controller.get(controller_side)) {
		(Some(to_panels), Some(to_controller)) => to_panels + to_controller + 1 == total,
		_ => false,
	};
	let (panel_side, controller_side) = links.iter().find_map(|(own, far)| {
		if is_on_a_shortest_path(own, far) {
			Some((*own, *far))
		} else if is_on_a_shortest_path(far, own) {
			Some((*far, *own))
		} else {
			None
		}
	})?;
	let mut path = path_down_distances(netlist, &panels, allows, panel_side, &from_panels);
	path.reverse();
	path.extend(path_down_distances(netlist, &panels, allows, controller_side, &from_controller));
	Some(path)
}

/// The protection along a stretch of path, with its rating. A later part only takes over from a smaller rating.
fn smallest_protection<'a>(path: &[usize], netlist: &Netlist<'a>) -> Option<(&'a DiagramNode, f64)> {
	let mut smallest: Option<(&'a DiagramNode, f64)> = None;
	for position in path {
		// A path is ids really: where two nodes share one, it's the first that counts.
		let Some(node) = netlist.nodes.iter().find(|node| node.id == netlist.nodes[*position].id) else { continue };
		if !is_pv_protection(node) {
			continue;
		}
		let Some(rating) = panel_rating(node) else { continue };
		if smallest.is_none_or(|(_, least)| rating < least) {
			smallest = Some((node, rating));
		}
	}
	smallest
}

/// One figure if every string's current is the same to within the tolerance, or each of them.
fn currents_label(currents: &[f64]) -> String {
	let Some(first) = currents.first() else { return String::new() };
	if currents.iter().all(|current| (current - first).abs() < SAME_CURRENT_TOLERANCE) {
		format!("{}A", to_fixed(*first, 1))
	} else {
		currents.iter().map(|current| format!("{}A", to_fixed(*current, 1))).collect::<Vec<_>>().join(" + ")
	}
}

/// Why strings sharing a fuse need what they need. `combined` is their natural current, when it's above what the fuse lets by.
fn shared_fuse_note(fuse: &SharedFuse, label: &str, fuse_limit: f64, combined: f64) -> String {
	let rating = number_to_string(fuse.rating);
	let strings = fuse.strings;
	let total = to_fixed(fuse.total, 1);
	if !(combined > fuse_limit) {
		return if strings <= 1 {
			format!("{rating}A fuse")
		} else if label.is_empty() {
			format!("{rating}A fuse (shared by {strings} strings)")
		} else {
			format!("{rating}A fuse caps {strings} strings × {label}/string (combined Isc {total}A); design current = {rating}A × {} = {}A", number_to_string(FUSE_MARGIN), to_fixed(fuse.rating * FUSE_MARGIN, 1))
		};
	}
	let factor = number_to_string(NEC_690_8_FACTOR);
	let natural = to_fixed(fuse.total * NEC_690_8_FACTOR, 1);
	if strings > 1 && !label.is_empty() {
		return format!("{strings} strings × {label}/string = {total}A combined Isc × {factor} (NEC 690.8) = {natural}A — exceeds {rating}A fuse, so wire sized to natural Isc");
	}
	let prefix = if strings > 1 { format!("{strings} strings combined ") } else { String::new() };
	format!("{prefix}Isc {total}A × {factor} = {natural}A (exceeds {rating}A fuse)")
}

/// How the panels feeding a wire are arranged, from the panel count of each string. Strings of no panels don't count.
pub fn configuration_note(panel_counts: &[usize]) -> Option<String> {
	let counts: Vec<usize> = panel_counts.iter().copied().filter(|count| *count != 0).collect();
	let strings = counts.len();
	match counts.as_slice() {
		[] => None,
		[1] => Some("Configuration: 1 panel feeding this wire".to_string()),
		[panels] => Some(format!("Configuration: 1 string of {panels} panels in series")),
		many if many.iter().all(|count| *count == 1) => Some(format!("Configuration: {strings} panels in parallel feeding this wire")),
		many if many.iter().all(|count| *count == many[0]) => Some(format!("Configuration: {strings} strings of {} panels in series, combined in parallel", many[0])),
		many => {
			let each = many.iter().map(usize::to_string).collect::<Vec<_>>().join(" + ");
			Some(format!("Configuration: {strings} parallel strings ({each} panels in series)"))
		}
	}
}

/// What a wire has to carry for the strings that reach a controller through it.
pub fn pv_wire_design_current(wire: &Wire, view: DiagramView<'_>) -> Option<PvWireCurrent> {
	let panel_ids: Vec<String> = view.nodes.iter().filter(|node| key_capabilities(node).is_solar_panel).map(|node| node.id.clone()).collect();
	if panel_ids.is_empty() {
		return None;
	}
	let controllers: Vec<&DiagramNode> = view.nodes.iter().filter(|node| is_charge_controller_like(node)).collect();
	if controllers.is_empty() {
		return None;
	}
	let strings = detect_string_configuration(&panel_ids, view).strings;
	let cache = view_cache::of(view);
	let netlist = cache.netlist();

	let mut through: Vec<StringThrough<'_>> = Vec::new();
	// Not reset between strings: the smallest protection past the wire on any string's way to the controller.
	let mut downstream: Option<f64> = None;
	for (index, string) in strings.iter().enumerate() {
		let Some(path) = controllers.iter().find_map(|controller| path_through_wire(netlist, string, controller, wire)) else { continue };
		let is_wire_end = |position: &usize| {
			let id = &netlist.nodes[*position].id;
			*id == wire.source_node_id || *id == wire.target_node_id
		};
		let Some(wire_at) = path.iter().position(is_wire_end) else { continue };
		let fuse = smallest_protection(&path[..=wire_at], netlist);
		if let Some((_, rating)) = smallest_protection(&path[wire_at + 1..], netlist) {
			downstream = Some(downstream.map_or(rating, |least| if rating < least { rating } else { least }));
		}
		let current = string_current(&string.panel_ids, view.nodes);
		if fuse.is_none() && current.is_none_or(|current| current <= 0.0) {
			continue;
		}
		through.push(StringThrough { index, panel_count: string.panel_ids.len(), fuse: fuse.map(|(node, rating)| (node.id.as_str(), rating)), current });
	}
	if through.is_empty() {
		return None;
	}

	let mut by_fuse: BTreeMap<&str, SharedFuse> = BTreeMap::new();
	let mut fuse_order: Vec<&str> = Vec::new();
	for string in &through {
		let Some((name, rating)) = string.fuse else { continue };
		let known = string.current.filter(|current| *current > 0.0);
		let shared = by_fuse.entry(name).or_insert_with(|| {
			fuse_order.push(name);
			SharedFuse { rating, total: 0.0, currents: Vec::new(), strings: 0, all_known: true }
		});
		shared.strings += 1;
		shared.total += known.unwrap_or(0.0);
		shared.all_known &= known.is_some();
		shared.currents.extend(known);
	}

	let mut notes: Vec<String> = Vec::new();
	let mut combined = 0.0;
	let mut smallest_fuse: Option<f64> = None;
	for name in &fuse_order {
		let fuse = &by_fuse[name];
		let fuse_limit = fuse.rating * FUSE_MARGIN;
		let natural = if fuse.all_known && fuse.strings != 0 { fuse.total * NEC_690_8_FACTOR } else { 0.0 };
		notes.push(shared_fuse_note(fuse, &currents_label(&fuse.currents), fuse_limit, natural));
		smallest_fuse = Some(smallest_fuse.map_or(fuse.rating, |least| if fuse.rating < least { fuse.rating } else { least }));
		combined += fuse_limit.max(natural);
	}
	for string in through.iter().filter(|string| string.fuse.is_none()) {
		let Some(current) = string.current.filter(|current| *current > 0.0) else { continue };
		let natural = current * NEC_690_8_FACTOR;
		notes.push(format!("Isc {}A × {} = {}A", to_fixed(current, 1), number_to_string(NEC_690_8_FACTOR), to_fixed(natural, 1)));
		combined += natural;
	}
	if combined <= 0.0 {
		return None;
	}

	let mut design_current = combined;
	let mut backfeed_note = None;
	let mut downstream_governs = false;
	let mut note = if let [only] = through.as_slice() {
		if only.fuse.is_none()
			&& let Some((floor, why)) = backfeed_floor(netlist, &strings, only.index, wire, view.nodes)
			&& floor > combined
		{
			design_current = floor;
			backfeed_note = Some(why);
		}
		format!("PV wire: 1 string ({}) = {}A", notes[0], number_to_string(combined.ceil()))
	} else {
		if let Some(rating) = downstream {
			let limit = rating * FUSE_MARGIN;
			if limit > combined {
				downstream_governs = true;
				design_current = limit;
			}
		}
		format!("PV wire: {} strings combined = {}A ({})", through.len(), number_to_string(combined.ceil()), notes.join(" + "))
	};
	if let Some(why) = backfeed_note {
		note.push_str(&format!("; {why}"));
	}
	if downstream_governs {
		let rating = downstream.expect("only a downstream breaker can govern");
		note.push_str(&format!("; downstream {}A breaker × {} = {}A floor applied", number_to_string(rating), number_to_string(FUSE_MARGIN), number_to_string(design_current.ceil())));
	}
	let panel_counts: Vec<usize> = through.iter().map(|string| string.panel_count).collect();
	if let Some(configuration) = configuration_note(&panel_counts) {
		note = format!("{configuration}\n{note}");
	}

	Some(PvWireCurrent { fuse_rating: if downstream_governs { downstream } else { smallest_fuse }, design_current: design_current.ceil(), note, string_count: through.len() })
}
