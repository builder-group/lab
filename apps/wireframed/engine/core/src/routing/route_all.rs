//! What the bundle exports ask for, and the wires they share.

use std::rc::Rc;

use serde::Deserialize;

use crate::layout::tidy::RoutingResult;
use crate::routing::board_lanes::board_lanes;
use crate::jsinterop::{math_max, math_min};
use crate::routing::bundle_geometry::{
	BakeError, DEFAULT_END_INSET, drop_backtracks, grow_bundle_wires, middle_of_spine, settle_all_bundles, settle_bundle_wires, shared_corridor_span, span_reaching_spine_ends, span_shared_by_routes, still_covers_spine,
	without_bundle,
};
use crate::routing::bundle_model::{coherent_bundles, loom_bundles, strand_groups, strand_key};
use crate::routing::geometry::{Aabb, Point, is_routing_obstacle, node_aabb, polyline_length, port_anchor};
use crate::routing::pair_uncross::uncross_pairs;
use crate::routing::zone_keepouts::wires_crossing_changed_zones;
use crate::routing::bundle_model::RoutingDiagram;
use crate::routing::decross::decross;
use crate::routing::flatten_jogs::{flatten_jogs, step_off_long_stubs};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{BundleSpec, Midpoint, RNode, RWire};
use crate::routing::nest_corridors::{CorridorOptions, nest_corridors, with_midpoints};
use crate::routing::nudge::{nudge, nudge_until_settled};
use crate::routing::order_channels::order_channels;
use crate::routing::separate_stubs::separate_stubs;
use crate::routing::wire_routing::{RouteOptions, WireRouter, bends_following, midpoints_after_node_move};

/// Space between neighbouring wires of a strand, for the width it needs in a corridor.
const STRAND_WIRE_PITCH: f64 = 10.0;
/// How far into a wire's own end node its route can go without counting as crossing it.
const OWN_END_INSET: f64 = -6.0;
/// How far into any other node a route can go without counting as crossing it.
const OTHER_NODE_INSET: f64 = -2.0;
/// How much longer a bundle's spine has to be for the other way of settling it to win.
const LONGER_SPINE_MARGIN: f64 = 0.5;

fn default_grid() -> f64 {
	5.0
}

/// What the bundle exports are asked to do.
#[derive(Deserialize)]
pub struct BakeArgs {
	#[serde(rename = "bundleId", default)]
	pub bundle_id: Option<String>,
	#[serde(default = "default_grid")]
	pub grid: f64,
	#[serde(default)]
	pub placed: bool,
}

/// A routing pass's wires. A pass that leaves a wire alone hands back the same `Rc`, which is how a result says what changed.
pub type SharedWires = Rc<Vec<Rc<RWire>>>;

pub fn share_wires(wires: Vec<RWire>) -> SharedWires {
	Rc::new(wires.into_iter().map(Rc::new).collect())
}

#[derive(Deserialize)]
struct RouteAllArgs {
	#[serde(default)]
	grid: Option<f64>,
	#[serde(rename = "changedNodeIds", default)]
	changed_node_ids: Option<Vec<String>>,
	#[serde(rename = "rigidWhenBothChanged", default)]
	rigid_when_both_changed: Option<bool>,
	#[serde(default)]
	force: Option<bool>,
	#[serde(rename = "adjustManual", default)]
	adjust_manual: Option<bool>,
	#[serde(rename = "rerouteManual", default)]
	reroute_manual: Option<bool>,
	#[serde(rename = "onlyWireIds", default)]
	only_wire_ids: Option<Vec<String>>,
}

/// The `route_all_auto_wires` export.
pub fn route_all_auto_wires(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	let RoutingDiagram { nodes, wires } = serde_json::from_str(diagram_json)?;
	let args: RouteAllArgs = serde_json::from_str(options_json)?;
	let options = RouteAllOptions {
		grid: args.grid,
		changed_node_ids: args.changed_node_ids.map(|ids| ids.into_iter().collect()),
		pinned_tracks: None,
		only_wire_ids: args.only_wire_ids.map(|ids| ids.into_iter().collect()),
		rigid_when_both_changed: args.rigid_when_both_changed.unwrap_or(true),
		force: args.force.unwrap_or(false),
		adjust_manual: args.adjust_manual.unwrap_or(false),
		reroute_manual: args.reroute_manual.unwrap_or(false),
	};
	let before = share_wires(wires);
	let after = route_wires(&mut WireRouter::new(&nodes), &before, &options);
	Ok(RoutingResult::between("route_all_auto_wires", &before, &after).map_err(BakeError::Message)?.to_json()?)
}

/// The tracks to centre a wire's search on, by wire id.
pub type PinnedTracks = JsMap<String, (Option<f64>, Option<f64>)>;

/// What to route and how.
#[derive(Clone, Debug, Default)]
pub struct RouteAllOptions {
	pub grid: Option<f64>,
	/// The nodes that moved. Without this, nothing has, and only `force` or `only_wire_ids` routes anything.
	pub changed_node_ids: Option<JsSet<String>>,
	pub pinned_tracks: Option<PinnedTracks>,
	/// Only these wires are routed, and the rest are fixed where they are.
	pub only_wire_ids: Option<JsSet<String>>,
	/// A wire with both ends on moved nodes moves with them, as if rigid, rather than being routed.
	pub rigid_when_both_changed: bool,
	/// Route everything, shortest wires first, then tidy everywhere rather than only around what moved.
	pub force: bool,
	/// Manual wires on a moved node keep their bends, adjusted for the move.
	pub adjust_manual: bool,
	/// Manual wires are routed like the rest.
	pub reroute_manual: bool,
}

/// A bundled wire's bundle while it is being routed on its own.
struct BundleMembership {
	bundle_id: Option<String>,
	bundle_order: Option<f64>,
	bundle_spec: Option<BundleSpec>,
}

/// What layout routes with once nodes are placed: everything, manual wires included.
pub fn placed_wire_options() -> RouteAllOptions {
	RouteAllOptions { grid: Some(default_grid()), rigid_when_both_changed: true, force: true, reroute_manual: true, ..RouteAllOptions::default() }
}

/// Routes every wire afresh among placed nodes.
pub fn route_placed_wires(nodes: &[RNode], wires: &SharedWires) -> SharedWires {
	route_wires(&mut WireRouter::new(nodes), wires, &placed_wire_options())
}

/// Routes the wires as asked, tidies around what moved and settles the bundles. A wire that's a direct connection takes
/// no part and loses any bends it had.
pub fn route_wires(router: &mut WireRouter, wires: &SharedWires, options: &RouteAllOptions) -> SharedWires {
	let mut direct: JsMap<usize, Rc<RWire>> = JsMap::default();
	for (index, wire) in wires.iter().enumerate().filter(|(_, wire)| is_direct(wire)) {
		let without_bends = if wire.midpoints.as_ref().is_some_and(|bends| !bends.is_empty()) { with_midpoints(wire, Vec::new()) } else { Rc::clone(wire) };
		direct.insert(index, without_bends);
	}
	if !direct.is_empty() {
		let others: SharedWires = Rc::new(wires.iter().enumerate().filter(|(index, _)| !direct.contains_key(index)).map(|(_, wire)| Rc::clone(wire)).collect());
		let routed = route_wires(router, &others, options);
		if Rc::ptr_eq(&routed, &others) && direct.iter().all(|(&index, wire)| Rc::ptr_eq(wire, &wires[index])) {
			return Rc::clone(wires);
		}
		let mut routed = routed.iter();
		return Rc::new(wires.iter().enumerate().filter_map(|(index, _)| direct.get(&index).or_else(|| routed.next()).cloned()).collect());
	}

	let nodes = router.nodes();
	let grid = options.grid.unwrap_or_else(default_grid);
	let is_changed = |id: &str| options.changed_node_ids.as_ref().is_some_and(|changed| changed.contains(id));

	let crossing_changed_zones = (!options.force)
		.then_some(options.changed_node_ids.as_ref())
		.flatten()
		.map(|changed| wires_crossing_changed_zones(nodes, wires, changed));

	let mut touched_bundles: JsSet<String> = JsSet::default();
	for wire in wires.iter() {
		if let Some(bundle_id) = bundle_of(wire) {
			if is_changed(&wire.source_node_id) || is_changed(&wire.target_node_id) {
				touched_bundles.insert(bundle_id.to_string());
			}
		}
	}

	// Wires of a bundle with an end on a moved node route on their own, and rejoin it afterwards.
	let mut memberships: JsMap<String, BundleMembership> = JsMap::default();
	let unbundled: SharedWires = if touched_bundles.is_empty() {
		Rc::clone(wires)
	} else {
		let released = wires.iter().map(|wire| {
			if !bundle_of(wire).is_some_and(|id| touched_bundles.contains(id)) {
				return Rc::clone(wire);
			}
			memberships.insert(wire.id.clone(), BundleMembership { bundle_id: wire.bundle_id.clone(), bundle_order: wire.bundle_order, bundle_spec: wire.bundle_spec.clone() });
			let mut released = RWire::clone(wire);
			released.bundle_id = None;
			released.bundle_order = None;
			released.bundle_spec = None;
			if !is_manual(wire) {
				released.routing_mode = Some("auto".to_string());
			}
			Rc::new(released)
		});
		Rc::new(released.collect())
	};

	let mut fixed: JsSet<String> = JsSet::default();
	let mut to_route: Vec<usize> = Vec::new();
	let mut placed: Vec<Option<Rc<RWire>>> = vec![None; unbundled.len()];
	for (index, wire) in unbundled.iter().enumerate() {
		enum Action {
			Keep,
			Fix,
			Move,
		}
		let action = if is_bundled(wire) {
			Action::Keep
		} else if let Some(only) = &options.only_wire_ids {
			if only.contains(&wire.id) { Action::Move } else { Action::Fix }
		} else if options.force {
			Action::Move
		} else {
			let (source_changed, target_changed) = (is_changed(&wire.source_node_id), is_changed(&wire.target_node_id));
			let crosses_zone = crossing_changed_zones.as_ref().is_some_and(|crossing| crossing.contains(&wire.id));
			if source_changed && target_changed && options.rigid_when_both_changed {
				Action::Fix
			} else if source_changed || target_changed || crosses_zone {
				Action::Move
			} else {
				Action::Keep
			}
		};
		if matches!(action, Action::Fix) {
			fixed.insert(wire.id.clone());
		}
		let moved = matches!(action, Action::Move);
		if moved && (!is_manual(wire) || options.reroute_manual) {
			to_route.push(index);
		} else if moved && options.only_wire_ids.is_none() && options.adjust_manual && options.changed_node_ids.is_some() {
			placed[index] = Some(manual_wire_after_moves(wire, options, nodes, grid));
		} else {
			placed[index] = Some(Rc::clone(wire));
		}
	}

	let mut order = to_route.clone();
	if options.force {
		let lengths: Vec<f64> = unbundled.iter().map(|wire| router.port_distance(wire)).collect();
		js_sort_by(&mut order, |&right, &left| {
			let difference = lengths[right] - lengths[left];
			difference < 0.0 || (!(difference > 0.0) && right < left)
		});
	}

	let spacing: Vec<&RWire> = unbundled.iter().map(Rc::as_ref).collect();
	let mut rerouted: JsSet<String> = JsSet::default();
	for &index in &order {
		let wire = Rc::clone(&unbundled[index]);
		let route = {
			let existing: Vec<&RWire> = placed.iter().flatten().map(Rc::as_ref).collect();
			let route_options = RouteOptions {
				grid: Some(grid),
				existing_wires: Some(&existing),
				all_wires: Some(&spacing),
				pinned_tracks: pinned_tracks_of(options.pinned_tracks.as_ref(), &wire),
				..RouteOptions::default()
			};
			router.route(&wire, &route_options)
		};
		placed[index] = Some(if !is_same_route(&route, wire.midpoints.as_deref().unwrap_or_default()) {
			rerouted.insert(wire.id.clone());
			with_automatic_route(&wire, route)
		} else if is_manual(&wire) {
			rerouted.insert(wire.id.clone());
			let mut automatic = RWire::clone(&wire);
			automatic.routing_mode = Some("auto".to_string());
			Rc::new(automatic)
		} else {
			Rc::clone(&wire)
		});
	}

	let mut routed: Vec<Rc<RWire>> = placed.into_iter().flatten().collect();
	if options.force {
		let rerouting = Rerouting { grid, spacing: &spacing, pinned_tracks: options.pinned_tracks.as_ref() };
		reroute_in_turn(router, &mut routed, &order, &rerouting, |wire| {
			rerouted.insert(wire.id.clone());
		});
	}
	let mut routed: SharedWires = Rc::new(routed);

	let scope = if options.force {
		let uncrossed = uncross_pairs(router, &routed, grid);
		if !Rc::ptr_eq(&uncrossed, &routed) {
			for (now, before) in uncrossed.iter().zip(routed.iter()) {
				if !Rc::ptr_eq(now, before) {
					rerouted.insert(now.id.clone());
				}
			}
			routed = uncrossed;
		}
		None
	} else {
		Some(rerouted.clone())
	};

	let tidied = tidy_with_strands_together(nodes, &routed, grid, scope, fixed);
	let settled = with_unchanged_wires_as_they_were(&tidied, &unbundled);
	let rebundled = rejoined_bundles(&settled, &memberships);

	let mut current = Rc::clone(&rebundled);
	let mut bundles_given_up: JsSet<String> = JsSet::default();
	for bundle_id in &touched_bundles {
		current = with_bundle_respanned(nodes, &current, bundle_id, &rerouted, &mut bundles_given_up, grid);
	}

	let mut result = settle_all_bundles(nodes, &current, grid);
	for bundle_id in &touched_bundles {
		let grown = grow_bundle_wires(nodes, &result, bundle_id, grid);
		let grown = if still_covers_spine(&grown, nodes, bundle_id) { grown } else { settle_bundle_wires(nodes, &grown, bundle_id, grid, false) };
		if bundles_given_up.contains(bundle_id) {
			result = grown;
			continue;
		}
		// What the bundle would be on the wires as they were before it was respanned, if that makes for a longer span.
		let settled_first = settle_bundle_wires(nodes, &rebundled, bundle_id, grid, false);
		let alternative = grow_bundle_wires(nodes, &settled_first, bundle_id, grid);
		result = if alternative_is_better(nodes, &alternative, &grown, bundle_id) { with_bundle_taken_from(&grown, &alternative, bundle_id) } else { grown };
	}
	result
}

/// A manual wire's bends after each of the moved nodes at its ends has moved.
fn manual_wire_after_moves(wire: &Rc<RWire>, options: &RouteAllOptions, nodes: &[RNode], grid: f64) -> Rc<RWire> {
	let mut route = wire.midpoints.clone().unwrap_or_default();
	for moved in options.changed_node_ids.iter().flatten() {
		if *moved == wire.source_node_id || *moved == wire.target_node_id {
			let at_route = RWire { midpoints: Some(route), ..RWire::clone(wire) };
			route = midpoints_after_node_move(&at_route, moved, nodes, grid);
		}
	}
	if is_same_route(&route, wire.midpoints.as_deref().unwrap_or_default()) {
		return Rc::clone(wire);
	}
	Rc::new(RWire { midpoints: Some(route), routing_mode: Some("manual".to_string()), ..RWire::clone(wire) })
}

/// Tidies the wires with one wire of each strand standing for the rest, which then follow it. Strands take up the width
/// of their wires.
fn tidy_with_strands_together(nodes: &[RNode], wires: &SharedWires, grid: f64, scope: Option<JsSet<String>>, fixed: JsSet<String>) -> SharedWires {
	let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	let strands = strand_groups(&wire_refs);

	let mut followers: JsMap<String, String> = JsMap::default();
	let mut lane_half_widths: JsMap<String, f64> = JsMap::default();
	for strand in strands.values().filter(|strand| strand.len() >= 2) {
		let leader = strand.iter().find(|wire| is_manual(wire)).or_else(|| strand.iter().find(|wire| wire.midpoints.as_ref().is_some_and(|bends| !bends.is_empty()))).unwrap_or(&strand[0]);
		for wire in strand.iter().filter(|wire| wire.id != leader.id) {
			followers.insert(wire.id.clone(), leader.id.clone());
		}
		let half_width = (strand.len() - 1) as f64 * STRAND_WIRE_PITCH * 0.5;
		for wire in strand {
			lane_half_widths.insert(wire.id.clone(), half_width);
		}
	}

	let leaders: SharedWires = if followers.is_empty() { Rc::clone(wires) } else { Rc::new(wires.iter().filter(|wire| !followers.contains_key(&wire.id)).cloned().collect()) };
	let options = CorridorOptions { grid, scope_wire_ids: scope, fixed_wire_ids: Some(fixed), lane_half_widths: Some(lane_half_widths) };
	let tidied = tidy_wires(nodes, &leaders, &options);
	if followers.is_empty() {
		return tidied;
	}

	let mut by_id: JsMap<&str, &Rc<RWire>> = JsMap::default();
	for wire in tidied.iter() {
		by_id.insert(&wire.id, wire);
	}
	let rejoined = wires.iter().map(|wire| match followers.get(&wire.id) {
		Some(leader) => match by_id.get(leader.as_str()) {
			Some(leader) => {
				let routing_mode = leader.routing_mode.clone().or_else(|| Some("auto".to_string()));
				Rc::new(RWire { midpoints: Some(bends_following(leader, wire)), routing_mode, ..RWire::clone(wire) })
			}
			None => Rc::clone(wire),
		},
		None => by_id.get(wire.id.as_str()).map_or_else(|| Rc::clone(wire), |&tidied| Rc::clone(tidied)),
	});
	Rc::new(rejoined.collect())
}

/// Takes back the wire from before routing wherever it would come out the same to within a unit, in the same mode.
fn with_unchanged_wires_as_they_were(wires: &SharedWires, before: &SharedWires) -> SharedWires {
	let mode = |wire: &RWire| wire.routing_mode.clone().unwrap_or_else(|| "auto".to_string());
	let kept: Vec<Rc<RWire>> = wires
		.iter()
		.enumerate()
		.map(|(index, wire)| match before.get(index) {
			Some(earlier)
				if !Rc::ptr_eq(wire, earlier)
					&& is_same_route(wire.midpoints.as_deref().unwrap_or_default(), earlier.midpoints.as_deref().unwrap_or_default())
					&& mode(wire) == mode(earlier) =>
			{
				Rc::clone(earlier)
			}
			_ => Rc::clone(wire),
		})
		.collect();
	if kept.len() == before.len() && kept.iter().zip(before.iter()).all(|(now, earlier)| Rc::ptr_eq(now, earlier)) { Rc::clone(before) } else { Rc::new(kept) }
}

fn rejoined_bundles(wires: &SharedWires, memberships: &JsMap<String, BundleMembership>) -> SharedWires {
	if memberships.is_empty() {
		return Rc::clone(wires);
	}
	let rejoined = wires.iter().map(|wire| match memberships.get(&wire.id) {
		Some(membership) => Rc::new(RWire {
			bundle_id: membership.bundle_id.clone(),
			bundle_order: membership.bundle_order,
			bundle_spec: membership.bundle_spec.clone(),
			..RWire::clone(wire)
		}),
		None => Rc::clone(wire),
	});
	Rc::new(rejoined.collect())
}

/// Gives a bundle a new span over the routes its wires have now, if any of them was rerouted or is manual. A span that
/// can't be found loses the bundle if a wire is manual, and otherwise leaves it alone. Bundles with a manual wire go in
/// `given_up`, even if a span is found.
fn with_bundle_respanned(nodes: &[RNode], wires: &SharedWires, bundle_id: &str, rerouted: &JsSet<String>, given_up: &mut JsSet<String>, grid: f64) -> SharedWires {
	let members: Vec<&Rc<RWire>> = wires.iter().filter(|wire| wire.bundle_id.as_deref() == Some(bundle_id)).collect();
	if members.len() < 2 || !members.iter().any(|wire| rerouted.contains(&wire.id) || is_manual(wire)) {
		return Rc::clone(wires);
	}
	let has_manual = members.iter().any(|wire| is_manual(wire));
	if has_manual {
		given_up.insert(bundle_id.to_string());
	}
	let member_refs: Vec<&RWire> = members.iter().map(|wire| wire.as_ref()).collect();
	let strands = strand_groups(&member_refs);
	let leads: Vec<&RWire> = strands.values().map(|strand| strand[0]).collect();
	if leads.len() < 2 {
		return Rc::clone(wires);
	}

	let spec = members.iter().find_map(|wire| wire.bundle_spec.as_ref());
	let spine: &[Point] = spec.map_or(&[], |spec| &spec.spine);
	let near = (!spine.is_empty()).then(|| middle_of_spine(spine));

	let mut found = span_shared_by_routes(&leads, nodes, grid, DEFAULT_END_INSET, near).map(|span| (span, leads.clone()));
	if found.is_none() && leads.len() >= 3 {
		let mut longest = 0.0;
		for left_out in 0..leads.len() {
			let others: Vec<&RWire> = leads.iter().enumerate().filter(|&(index, _)| index != left_out).map(|(_, &lead)| lead).collect();
			if let Some(span) = span_shared_by_routes(&others, nodes, grid, DEFAULT_END_INSET, near) {
				let length = polyline_length(&span);
				if longest < length {
					longest = length;
					found = Some((span, others));
				}
			}
		}
	}
	if found.is_none() {
		if has_manual {
			return without_bundle(wires, bundle_id);
		}
		found = shared_corridor_span(&leads, nodes, grid, None, near).map(|span| (span, leads.clone()));
	}
	let Some((span, chosen_leads)) = found else {
		return Rc::clone(wires);
	};

	let new_spine = span_reaching_spine_ends(&span, spine);
	let chosen_strands: JsSet<String> = chosen_leads.iter().map(|lead| strand_key(lead)).collect();
	let mut kept_ids: Vec<String> = members.iter().filter(|wire| chosen_strands.contains(&strand_key(wire))).map(|wire| wire.id.clone()).collect();
	kept_ids.sort();
	let spec_wire = kept_ids.first().cloned();
	let kept_ids: JsSet<String> = kept_ids.into_iter().collect();

	let respanned = wires.iter().map(|wire| {
		if wire.bundle_id.as_deref() != Some(bundle_id) {
			return Rc::clone(wire);
		}
		if !kept_ids.contains(&wire.id) {
			return Rc::new(RWire { bundle_id: None, bundle_order: None, bundle_spec: None, ..RWire::clone(wire) });
		}
		let bundle_spec = (spec_wire.as_deref() == Some(wire.id.as_str())).then(|| BundleSpec { spine: new_spine.clone(), baked_key: None, ..spec.cloned().unwrap_or_default() });
		Rc::new(RWire { routing_mode: Some("auto".to_string()), bundle_spec, ..RWire::clone(wire) })
	});
	Rc::new(respanned.collect())
}

/// How long a bundle's spine is, as long as the bundle holds together and covers it.
fn working_spine_length(nodes: &[RNode], wires: &SharedWires, bundle_id: &str) -> f64 {
	let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	let bundles = loom_bundles(&wire_refs, nodes);
	let Some(bundle) = bundles.get(bundle_id) else {
		return 0.0;
	};
	if coherent_bundles(&bundles, nodes).get(bundle_id).is_none() || !still_covers_spine(wires, nodes, bundle_id) {
		return 0.0;
	}
	polyline_length(&bundle.spec.spine)
}

/// How many times a bundle's wires run through a node. A wire's own end nodes are checked with more leeway and leave out
/// its first and last segments.
fn node_crossings(nodes: &[RNode], wires: &SharedWires, bundle_id: &str) -> u32 {
	let mut crossings = 0;
	for wire in wires.iter().filter(|wire| wire.bundle_id.as_deref() == Some(bundle_id)) {
		let (Some(source), Some(target)) = (port_anchor(nodes, &wire.source_node_id, &wire.source_port_id), port_anchor(nodes, &wire.target_node_id, &wire.target_port_id)) else {
			continue;
		};
		let points: Vec<Point> = std::iter::once(source).chain(wire.midpoints.iter().flatten().map(|bend| Point { x: bend.x, y: bend.y })).chain([target]).collect();
		let route = drop_backtracks(&points);
		for node in nodes.iter().filter(|node| is_routing_obstacle(node)) {
			let is_own_end = node.id == wire.source_node_id || node.id == wire.target_node_id;
			let bounds = node_aabb(node, if is_own_end { OWN_END_INSET } else { OTHER_NODE_INSET });
			let checked = if is_own_end && route.len() >= 3 { &route[1..route.len() - 1] } else { &route[..] };
			if checked.windows(2).any(|segment| segment_enters(segment[0], segment[1], &bounds)) {
				crossings += 1;
			}
		}
	}
	crossings
}

/// Whether a segment's box overlaps this one, edges apart. A NaN coordinate doesn't.
fn segment_enters(start: Point, end: Point, bounds: &Aabb) -> bool {
	let (low_x, high_x, low_y, high_y) = (math_min(start.x, end.x), math_max(start.x, end.x), math_min(start.y, end.y), math_max(start.y, end.y));
	high_x > bounds.x && low_x < bounds.x + bounds.width && high_y > bounds.y && low_y < bounds.y + bounds.height
}

fn alternative_is_better(nodes: &[RNode], alternative: &SharedWires, current: &SharedWires, bundle_id: &str) -> bool {
	let length = working_spine_length(nodes, current, bundle_id);
	if !(working_spine_length(nodes, alternative, bundle_id) > length + LONGER_SPINE_MARGIN) {
		return false;
	}
	!(length > 0.0) || node_crossings(nodes, alternative, bundle_id) <= node_crossings(nodes, current, bundle_id)
}

/// The wires of `bundle_id` in either list as they are in `source`.
fn with_bundle_taken_from(wires: &SharedWires, source: &SharedWires, bundle_id: &str) -> SharedWires {
	let mut by_id: JsMap<&str, &Rc<RWire>> = JsMap::default();
	for wire in source.iter() {
		by_id.insert(&wire.id, wire);
	}
	let taken = wires.iter().map(|wire| match by_id.get(wire.id.as_str()) {
		Some(&other) if other.bundle_id.as_deref() == Some(bundle_id) || wire.bundle_id.as_deref() == Some(bundle_id) => Rc::clone(other),
		_ => Rc::clone(wire),
	});
	Rc::new(taken.collect())
}

/// The bundle a wire is in. An empty `bundleId` is none.
fn bundle_of(wire: &RWire) -> Option<&str> {
	wire.bundle_id.as_deref().filter(|id| !id.is_empty())
}

#[derive(Deserialize)]
struct RouteNewWireArgs {
	fresh: RWire,
	#[serde(default)]
	grid: Option<f64>,
}

/// The `route_new_wire` export.
pub fn route_new_wire(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	let RoutingDiagram { nodes, wires } = serde_json::from_str(diagram_json)?;
	let RouteNewWireArgs { fresh, grid } = serde_json::from_str(options_json)?;
	let wires = share_wires(wires);
	let fresh = Rc::new(fresh);
	let before: SharedWires = Rc::new(wires.iter().cloned().chain([Rc::clone(&fresh)]).collect());
	let after = lay_new_wire_among(&mut WireRouter::new(&nodes), &nodes, &wires, &fresh, grid.unwrap_or_else(default_grid));
	Ok(RoutingResult::between("route_new_wire", &before, &after).map_err(BakeError::Message)?.to_json()?)
}

/// Every wire with `fresh` added last, routed, and the wires beside it making room.
pub fn lay_new_wire_among(router: &mut WireRouter, nodes: &[RNode], wires: &SharedWires, fresh: &Rc<RWire>, grid: f64) -> SharedWires {
	let all: Vec<Rc<RWire>> = wires.iter().cloned().chain([Rc::clone(fresh)]).collect();
	if is_direct(fresh) {
		return Rc::new(all);
	}

	let all_refs: Vec<&RWire> = all.iter().map(Rc::as_ref).collect();
	let initial = RouteOptions { grid: Some(grid), existing_wires: Some(&all_refs), all_wires: Some(&all_refs), ..RouteOptions::default() };
	let routed: Vec<Rc<RWire>> = all
		.iter()
		.map(|wire| if makes_room_for(wire, fresh) { with_midpoints(wire, router.route(wire, &initial)) } else { Rc::clone(wire) })
		.collect();

	let mut scope: JsSet<String> = JsSet::default();
	scope.insert(fresh.id.clone());
	for wire in routed.iter().filter(|wire| makes_room_for(wire, fresh)) {
		scope.insert(wire.id.clone());
	}
	let in_scope: Vec<usize> = routed.iter().enumerate().filter(|(_, wire)| scope.contains(&wire.id)).map(|(index, _)| index).collect();

	let spacing: Vec<&RWire> = routed.iter().map(Rc::as_ref).collect();
	let mut settled = routed.clone();
	reroute_in_turn(router, &mut settled, &in_scope, &Rerouting { grid, spacing: &spacing, pinned_tracks: None }, |_| {});
	let options = CorridorOptions { grid, scope_wire_ids: Some(scope), fixed_wire_ids: None, lane_half_widths: None };
	let tidied = tidy_wires(nodes, &Rc::new(settled), &options);
	settle_all_bundles(nodes, &tidied, grid)
}

/// What a round of rerouting works with besides the wires.
struct Rerouting<'a> {
	grid: f64,
	/// What decides how much room wires between the same two nodes need. It doesn't follow the routes as they change.
	spacing: &'a [&'a RWire],
	pinned_tracks: Option<&'a PinnedTracks>,
}

/// Routes each of these wires again among the current routes, keeping what the router keeps. A second round follows if
/// the first changed anything, and that's the last.
fn reroute_in_turn(router: &mut WireRouter, wires: &mut [Rc<RWire>], indices: &[usize], rerouting: &Rerouting, mut on_change: impl FnMut(&RWire)) {
	for _ in 0..2 {
		let mut changed = false;
		for &index in indices {
			let wire = Rc::clone(&wires[index]);
			let route = {
				let existing: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
				let options = RouteOptions {
					grid: Some(rerouting.grid),
					existing_wires: Some(&existing),
					all_wires: Some(rerouting.spacing),
					compare_to: wire.midpoints.as_deref(),
					pinned_tracks: pinned_tracks_of(rerouting.pinned_tracks, &wire),
					..RouteOptions::default()
				};
				router.route(&wire, &options)
			};
			if !is_same_route(&route, wire.midpoints.as_deref().unwrap_or_default()) {
				wires[index] = with_automatic_route(&wire, route);
				on_change(&wires[index]);
				changed = true;
			}
		}
		if !changed {
			break;
		}
	}
}

fn pinned_tracks_of(pinned: Option<&PinnedTracks>, wire: &RWire) -> Option<(Option<f64>, Option<f64>)> {
	pinned.and_then(|tracks| tracks.get(&wire.id)).copied()
}

fn is_direct(wire: &RWire) -> bool {
	wire.connection_type.as_deref() == Some("direct")
}

fn is_manual(wire: &RWire) -> bool {
	wire.routing_mode.as_deref() == Some("manual")
}

fn is_bundled(wire: &RWire) -> bool {
	bundle_of(wire).is_some()
}

/// Whether a wire is rerouted to make room for a new one: free to move, and joining the same two nodes.
fn makes_room_for(wire: &RWire, fresh: &RWire) -> bool {
	if wire.id == fresh.id || is_manual(wire) || bundle_of(wire).is_some() {
		return false;
	}
	(wire.source_node_id == fresh.source_node_id && wire.target_node_id == fresh.target_node_id)
		|| (wire.source_node_id == fresh.target_node_id && wire.target_node_id == fresh.source_node_id)
}

/// Whether two routes are the same to within a unit, stub flags included. A NaN coordinate counts as matching.
fn is_same_route(first: &[Midpoint], second: &[Midpoint]) -> bool {
	let is_stub = |midpoint: &Midpoint| midpoint.is_port_stub == Some(true);
	first.len() == second.len()
		&& first.iter().zip(second).all(|(a, b)| !((a.x - b.x).abs() >= 1.0) && !((a.y - b.y).abs() >= 1.0) && is_stub(a) == is_stub(b))
}

pub(crate) fn with_automatic_route(wire: &RWire, midpoints: Vec<Midpoint>) -> Rc<RWire> {
	Rc::new(RWire { midpoints: Some(midpoints), routing_mode: Some("auto".to_string()), ..wire.clone() })
}

#[derive(Deserialize)]
struct TidyArgs {
	#[serde(default)]
	grid: Option<f64>,
	#[serde(rename = "scopeWireIds", default)]
	scope_wire_ids: Option<Vec<String>>,
	#[serde(rename = "fixedWireIds", default)]
	fixed_wire_ids: Option<Vec<String>>,
	#[serde(rename = "laneHalfWidths", default)]
	lane_half_widths: Option<Vec<(String, f64)>>,
}

/// Every corridor pass in turn. A pass that moved something gets the wires nudged again before the next one.
pub fn tidy_wires(nodes: &[RNode], wires: &SharedWires, options: &CorridorOptions) -> SharedWires {
	let renudged = |before: &SharedWires, after: SharedWires| if Rc::ptr_eq(before, &after) { after } else { nudge_until_settled(nodes, &after, options) };

	let nested = nudge_until_settled(nodes, &nest_corridors(nodes, wires, options), options);
	let ordered = renudged(&nested, order_channels(nodes, &nested, options));
	let flattened = renudged(&ordered, flatten_jogs(nodes, &ordered, options));
	let stepped = renudged(&flattened, step_off_long_stubs(nodes, &flattened, options));
	let decrossed = decross(nodes, &stepped, options);
	let decrossed = if Rc::ptr_eq(&stepped, &decrossed) { decrossed } else { nudge(nodes, &decrossed, options) };
	let separated = separate_stubs(nodes, &decrossed, options);
	board_lanes(nodes, &separated, options)
}

/// The `tidy_corridors` export.
pub fn tidy_corridors(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	let RoutingDiagram { nodes, wires } = serde_json::from_str(diagram_json)?;
	let TidyArgs { grid, scope_wire_ids, fixed_wire_ids, lane_half_widths } = serde_json::from_str(options_json)?;
	let options = CorridorOptions {
		grid: grid.unwrap_or_else(default_grid),
		scope_wire_ids: scope_wire_ids.map(|ids| ids.into_iter().collect()),
		fixed_wire_ids: fixed_wire_ids.map(|ids| ids.into_iter().collect()),
		lane_half_widths: lane_half_widths.map(|widths| widths.into_iter().collect()),
	};
	let before = share_wires(wires);
	let after = tidy_wires(&nodes, &before, &options);
	Ok(RoutingResult::between("tidy_corridors", &before, &after).map_err(BakeError::Message)?.to_json()?)
}

