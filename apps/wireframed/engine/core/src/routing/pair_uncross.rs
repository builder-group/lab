//! Untangling pairs of wires that run between the same two zones and cross each other. One wire's longest middle run is
//! moved aside and the other is routed again around it, and that's kept if it crosses less overall without costing more.

use std::cmp::Ordering;
use std::rc::Rc;

use crate::jsinterop::{compare_strings, math_max, math_min};
use crate::routing::geometry::Aabb;
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{Midpoint, RWire};
use crate::routing::nest_corridors::{CorridorOptions, sign, stretch_hits_rect};
use crate::routing::nudge::CorridorObstacles;
use crate::routing::order_channels::{RoutePoint, Routes, route_positions, routes_of, track_penalties};
use crate::routing::route_all::{SharedWires, with_automatic_route};
use crate::routing::track_penalty::TrackPenalties;
use crate::routing::wire_routing::{RouteOptions, WireRouter};
use crate::routing::zone_keepouts::{ZoneKeepouts, ZoneOwnership};

/// Only this many crossing pairs are tried, in order of their wires' ids.
const MOST_PAIRS: usize = 8;
/// A shorter run isn't worth moving.
const MIN_RUN_TO_MOVE: f64 = 200.0;
const TRACK_STEP: f64 = 20.0;
const MOST_TRACK_STEPS: u32 = 40;
/// Only this many tracks are routed around, for each wire of a pair.
const MOST_TRACKS_TRIED: u32 = 16;
/// How much more the moved run may cost before routing around it isn't even tried.
const MOST_PENALTY_RISE: f64 = 2.000000001;
const MIN_LEG: f64 = 10.0;
const MIN_LEG_AT_PORT: f64 = 20.0;

/// A straight stretch of a route. Anything diagonal or with no length isn't one.
struct Segment {
	low: f64,
	high: f64,
	at: f64,
	horizontal: bool,
}

fn segments(route: &[RoutePoint]) -> Vec<Segment> {
	let mut segments = Vec::new();
	for pair in route.windows(2) {
		let (start, end) = (&pair[0], &pair[1]);
		let horizontal = (start.y - end.y).abs() < 1.0;
		if ((start.x - end.x).abs() < 1.0) == horizontal {
			continue;
		}
		let (at, from, to) = if horizontal { (start.y, start.x, end.x) } else { (start.x, start.y, end.y) };
		segments.push(Segment { low: math_min(from, to), high: math_max(from, to), at, horizontal });
	}
	segments
}

/// How many times two routes cross, going by how they run rather than their ends.
fn route_crossings(first: &[RoutePoint], second: &[RoutePoint]) -> u32 {
	let others = segments(second);
	let mut count = 0;
	for segment in segments(first) {
		for other in others.iter().filter(|other| other.horizontal != segment.horizontal) {
			let crosses = other.at > segment.low + 0.5 && other.at < segment.high - 0.5 && segment.at > other.low + 0.5 && segment.at < other.high - 0.5;
			count += u32::from(crosses);
		}
	}
	count
}

fn crossings_along(penalties: &TrackPenalties, wire_id: &str, route: &[RoutePoint]) -> f64 {
	segments(route).iter().fold(0.0, |total, segment| total + penalties.crossings(wire_id, segment.horizontal, segment.low, segment.high, segment.at))
}

fn penalty_along(penalties: &TrackPenalties, wire_id: &str, route: &[RoutePoint]) -> f64 {
	segments(route).iter().fold(0.0, |total, segment| total + penalties.penalty(wire_id, segment.horizontal, segment.low, segment.high, segment.at, None))
}

fn bends_in(route: &[RoutePoint]) -> u32 {
	route.windows(3).map(|points| u32::from(((points[1].y - points[0].y).abs() < 1.0) != ((points[2].y - points[1].y).abs() < 1.0))).sum()
}

/// Where the longest run with a turn at each end starts, if one is long enough to move.
fn longest_middle_run(route: &[RoutePoint]) -> Option<usize> {
	if route.len() < 4 {
		return None;
	}
	let mut longest = MIN_RUN_TO_MOVE;
	let mut found = None;
	for run in 1..=route.len() - 3 {
		let (start, end) = (&route[run], &route[run + 1]);
		let horizontal = (start.y - end.y).abs() < 1.0;
		if ((start.x - end.x).abs() < 1.0) == horizontal {
			continue;
		}
		let (before, after) = (&route[run - 1], &route[run + 2]);
		let turns_at_both_ends = (before.along(horizontal) - start.along(horizontal)).abs() < 1.0 && (after.along(horizontal) - end.along(horizontal)).abs() < 1.0;
		let length = (end.along(horizontal) - start.along(horizontal)).abs();
		if turns_at_both_ends && length > longest {
			longest = length;
			found = Some(run);
		}
	}
	found
}

/// The tracks a run could move to, nearest first, on the side of its legs it's on now and clear of everything.
fn tracks_for_run(route: &[RoutePoint], run: usize, rects: &[&Aabb]) -> Vec<f64> {
	let (start, end) = (&route[run], &route[run + 1]);
	let horizontal = (start.y - end.y).abs() < 1.0;
	let track = start.across(horizontal);
	let (before, after) = (route[run - 1].across(horizontal), route[run + 2].across(horizontal));
	let leg_for = |point: &RoutePoint| if point.is_anchor { MIN_LEG_AT_PORT } else { MIN_LEG };
	let (min_before, min_after) = (leg_for(&route[run - 1]), leg_for(&route[run + 2]));
	let (side_of_before, side_of_after) = (sign(track - before), sign(track - after));
	let blocked = |horizontal: bool, at: f64, from: f64, to: f64| {
		let (low, high) = (math_min(from, to), math_max(from, to));
		rects.iter().any(|rect| stretch_hits_rect(horizontal, at, low, high, rect))
	};

	let mut tracks = Vec::new();
	for step in 1..=MOST_TRACK_STEPS {
		for way in [-1.0, 1.0] {
			let candidate = track + way * f64::from(step) * TRACK_STEP;
			let keeps_leg = |far: f64, side: f64, least: f64| sign(candidate - far) == side && !((candidate - far).abs() < least);
			if keeps_leg(before, side_of_before, min_before)
				&& keeps_leg(after, side_of_after, min_after)
				&& !blocked(horizontal, candidate, start.along(horizontal), end.along(horizontal))
				&& !blocked(!horizontal, start.along(horizontal), before, candidate)
				&& !blocked(!horizontal, end.along(horizontal), candidate, after)
			{
				tracks.push(candidate);
			}
		}
	}
	tracks
}

/// A route's inner points as bends, each with the id the wire had in that position.
fn bends_by_position(wire: &RWire, route: &[RoutePoint]) -> Vec<Midpoint> {
	if route.len() < 2 {
		return Vec::new();
	}
	let old = wire.midpoints.as_deref().unwrap_or_default();
	route[1..route.len() - 1]
		.iter()
		.enumerate()
		.map(|(index, point)| Midpoint { id: old.get(index).and_then(|midpoint| midpoint.id.clone()), x: point.x, y: point.y, is_port_stub: point.is_port_stub.then_some(true) })
		.collect()
}

/// What a crossing pair looks like now, to compare a change with.
struct PairBefore {
	crossings: f64,
	bends: u32,
	penalty: f64,
	crossings_with_each_other: u32,
}

/// Tries moving each wire of a pair in turn. Gives back the best pair of new wires, the moved one first.
fn better_pair(
	router: &mut WireRouter,
	pair: [&Rc<RWire>; 2],
	pair_routes: [&Vec<RoutePoint>; 2],
	routes: &mut Routes,
	penalties: &mut TrackPenalties,
	obstacles: &CorridorObstacles,
	by_id: &JsMap<String, Rc<RWire>>,
	all_wires: &[&RWire],
	grid: f64,
) -> Option<[Rc<RWire>; 2]> {
	let nodes = router.nodes();
	let [first, second] = pair;
	let [first_route, second_route] = pair_routes;
	let before = PairBefore {
		crossings: crossings_along(penalties, &first.id, first_route) + crossings_along(penalties, &second.id, second_route),
		bends: bends_in(first_route) + bends_in(second_route),
		penalty: penalty_along(penalties, &first.id, first_route) + penalty_along(penalties, &second.id, second_route),
		crossings_with_each_other: route_crossings(first_route, second_route),
	};

	let mut best = None;
	let mut fewest_crossings = before.crossings;
	for (mover, other, route) in [(first, second, first_route), (second, first, second_route)] {
		let Some(run) = longest_middle_run(route) else { continue };
		let horizontal = (route[run].y - route[run + 1].y).abs() < 1.0;
		let rects: Vec<&Aabb> = obstacles.around_without_walls(&mover.id).collect();
		let tracks = tracks_for_run(route, run, &rects);
		let own_penalty = penalty_along(penalties, &mover.id, route);

		let mut tried = 0;
		for &track in &tracks {
			if tried >= MOST_TRACKS_TRIED {
				break;
			}
			let mut moved_route = route.clone();
			for point in [run, run + 1] {
				if horizontal {
					moved_route[point].y = track;
				} else {
					moved_route[point].x = track;
				}
			}
			let penalty_rise = penalty_along(penalties, &mover.id, &moved_route) - own_penalty;
			if penalty_rise > MOST_PENALTY_RISE {
				continue;
			}
			tried += 1;

			let moved = with_automatic_route(mover, bends_by_position(mover, &moved_route));
			let rerouted = {
				let existing: Vec<&RWire> = by_id.values().map(|wire| if wire.id == mover.id { moved.as_ref() } else { wire.as_ref() }).collect();
				let options = RouteOptions { grid: Some(grid), existing_wires: Some(&existing), all_wires: Some(all_wires), ..RouteOptions::default() };
				with_automatic_route(other, router.route(other, &options))
			};
			let Some(rerouted_route) = routes_of(nodes, std::slice::from_ref(&rerouted)).swap_remove(&rerouted.id) else {
				continue;
			};

			routes.insert(moved.id.clone(), moved_route.clone());
			routes.insert(rerouted.id.clone(), rerouted_route.clone());
			penalties.set_routes(route_positions(routes));
			let crossings = crossings_along(penalties, &moved.id, &moved_route) + crossings_along(penalties, &rerouted.id, &rerouted_route);
			let bends = bends_in(&moved_route) + bends_in(&rerouted_route);
			let penalty = penalty_along(penalties, &moved.id, &moved_route) + penalty_along(penalties, &rerouted.id, &rerouted_route);
			routes.insert(first.id.clone(), first_route.clone());
			routes.insert(second.id.clone(), second_route.clone());
			penalties.set_routes(route_positions(routes));

			let saved = before.crossings - crossings;
			if saved <= 0.0 || penalty_rise > saved {
				continue;
			}
			let with_each_other = route_crossings(&moved_route, &rerouted_route);
			if with_each_other >= before.crossings_with_each_other
				|| penalty > before.penalty
				|| fewest_crossings <= crossings
				|| f64::from(bends) - f64::from(before.bends) > saved
			{
				continue;
			}
			best = Some([moved, rerouted]);
			fewest_crossings = crossings;
			if with_each_other == 0 {
				return best;
			}
		}
	}
	best
}

/// Untangles crossing pairs of automatic, unbundled wires with both ends in zones and the same two zones. Gives back the
/// same list if nothing changed.
pub fn uncross_pairs(router: &mut WireRouter, wires: &SharedWires, grid: f64) -> SharedWires {
	let nodes = router.nodes();
	let keepouts = ZoneKeepouts::build(nodes);
	let ownership = ZoneOwnership::build(&keepouts);
	let mut groups: JsMap<(usize, usize), Vec<&Rc<RWire>>> = JsMap::default();
	for wire in wires.iter() {
		let is_bundled = wire.bundle_id.as_deref().is_some_and(|id| !id.is_empty());
		if wire.routing_mode.as_deref() == Some("manual") || is_bundled {
			continue;
		}
		if let Some(zones) = ownership.zone_pair(&wire.source_node_id, &wire.target_node_id) {
			groups.entry(zones).or_default().push(wire);
		}
	}
	if groups.is_empty() {
		return Rc::clone(wires);
	}

	let options = CorridorOptions { grid, scope_wire_ids: None, fixed_wire_ids: None, lane_half_widths: None };
	let mut routes = routes_of(nodes, wires);
	let mut penalties = track_penalties(nodes, wires, &routes, &options);
	let obstacles = CorridorObstacles::build(nodes, wires);

	let mut pairs: Vec<(&Rc<RWire>, &Rc<RWire>)> = Vec::new();
	for group in groups.values() {
		for (index, &first) in group.iter().enumerate() {
			for &second in &group[index + 1..] {
				if let (Some(a), Some(b)) = (routes.get(&first.id), routes.get(&second.id))
					&& route_crossings(a, b) != 0
				{
					pairs.push((first, second));
				}
			}
		}
	}
	if pairs.is_empty() {
		return Rc::clone(wires);
	}
	let key = |pair: &(&Rc<RWire>, &Rc<RWire>)| format!("{}{}", pair.0.id, pair.1.id);
	js_sort_by(&mut pairs, |right, left| match compare_strings(&key(right), &key(left)) {
		Ordering::Equal => compare_strings(&right.0.id, &left.0.id) == Ordering::Less,
		order => order == Ordering::Less,
	});
	pairs.truncate(MOST_PAIRS);

	let mut by_id: JsMap<String, Rc<RWire>> = JsMap::default();
	for wire in wires.iter() {
		by_id.insert(wire.id.clone(), Rc::clone(wire));
	}
	let all_wires: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	let mut moved_ids: JsSet<String> = JsSet::default();
	for (first, second) in pairs {
		let (Some(first), Some(second)) = (by_id.get(&first.id).cloned(), by_id.get(&second.id).cloned()) else {
			continue;
		};
		let (Some(first_route), Some(second_route)) = (routes.get(&first.id).cloned(), routes.get(&second.id).cloned()) else {
			continue;
		};
		let Some(better) = better_pair(router, [&first, &second], [&first_route, &second_route], &mut routes, &mut penalties, &obstacles, &by_id, &all_wires, grid) else {
			continue;
		};
		for wire in better {
			if let Some(route) = routes_of(nodes, std::slice::from_ref(&wire)).swap_remove(&wire.id) {
				routes.insert(wire.id.clone(), route);
			}
			moved_ids.insert(wire.id.clone());
			by_id.insert(wire.id.clone(), wire);
		}
		penalties.set_routes(route_positions(&routes));
	}
	if moved_ids.is_empty() {
		return Rc::clone(wires);
	}
	let uncrossed = wires.iter().map(|wire| if moved_ids.contains(&wire.id) { by_id.get(&wire.id).map_or_else(|| Rc::clone(wire), Rc::clone) } else { Rc::clone(wire) });
	Rc::new(uncrossed.collect())
}
