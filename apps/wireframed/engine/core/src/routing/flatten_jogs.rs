//! Taking out small jogs, and stepping long stubs off the line of their port.
//!
//! A jog is two parallel runs a short step apart, going the same way. If one track between or near them costs no more,
//! the wire goes straight along that instead. A long stub is a run straight out of a port: where lots of others cross
//! it, leaving the port's line soon after the port can cross fewer.

use std::rc::Rc;

use crate::jsinterop::{math_max, math_min};
use crate::routing::geometry::{Aabb, js_round};
use crate::routing::js_collections::{JsSet, NumberKey, NumberSet};
use crate::routing::model::{Midpoint, RNode, RWire};
use crate::routing::nest_corridors::{CorridorOptions, WireList, is_movable, sign, stretch_hits_rect, with_midpoints};
use crate::routing::nudge::CorridorObstacles;
use crate::routing::order_channels::{RoutePoint, Routes, route_positions, routes_of, track_penalties, with_moved_routes};
use crate::routing::track_penalty::TrackPenalties;

const MAX_JOG: f64 = 50.0;
/// How far past the jog's two tracks others are tried, in grid steps.
const TRACK_SEARCH_STEPS: f64 = 20.0;
const MIN_LEG: f64 = 10.0;
const MIN_LEG_AT_PORT: f64 = 20.0;
const COST_TOLERANCE: f64 = 1e-9;

const MIN_LONG_STUB: f64 = 200.0;
/// Where a long stub leaves its port's line, and how much of it has to be left over after.
const STUB_BEND: f64 = 30.0;
const MIN_STUB_LEFT: f64 = 10.0;
const MOST_STUB_STEPS: u32 = 40;
/// A long stub only moves for at least two crossings fewer.
const MIN_CROSSINGS_SAVED: f64 = 1.999999999;

fn min_max(a: f64, b: f64) -> (f64, f64) {
	(math_min(a, b), math_max(a, b))
}

/// The wires these passes may change: movable, and in scope if there is one.
fn in_play(wire: &RWire, options: &CorridorOptions) -> bool {
	is_movable(wire, options) && options.scope_wire_ids.as_ref().is_none_or(|scope| scope.contains(&wire.id))
}

/// A jog in a route: bends `index` to `index + 3`, with a leg either side of those.
struct Jog {
	horizontal: bool,
	levels: (f64, f64),
	/// The two runs, each from low to high.
	first_run: (f64, f64),
	second_run: (f64, f64),
	span: (f64, f64),
	/// Where the legs either side come from, and how much each needs left.
	before: f64,
	after: f64,
	min_before: f64,
	min_after: f64,
	/// The legs at each end, and the step between, along the runs.
	before_at: f64,
	step_at: f64,
	after_at: f64,
}

impl Jog {
	fn at(route: &[RoutePoint], index: usize) -> Option<Self> {
		let [before, first, second, third, fourth, after] = route.get(index - 1..index + 5)? else {
			return None;
		};
		let horizontal = (first.y - second.y).abs() < 1.0;
		if ((first.x - second.x).abs() < 1.0) == horizontal {
			return None;
		}
		let (along, across) = (|point: &RoutePoint| point.along(horizontal), |point: &RoutePoint| point.across(horizontal));
		if (across(third) - across(fourth)).abs() >= 1.0
			|| (along(third) - along(fourth)).abs() < 1.0
			|| (along(second) - along(third)).abs() >= 1.0
		{
			return None;
		}
		let size = (across(third) - across(second)).abs();
		if size < 1.0 || size > MAX_JOG {
			return None;
		}
		if (along(before) - along(first)).abs() >= 1.0
			|| (along(after) - along(fourth)).abs() >= 1.0
			|| sign(along(second) - along(first)) != sign(along(fourth) - along(third))
		{
			return None;
		}
		let first_run = min_max(along(first), along(second));
		let second_run = min_max(along(third), along(fourth));
		Some(Self {
			horizontal,
			levels: (across(first), across(third)),
			first_run,
			second_run,
			span: (math_min(first_run.0, second_run.0), math_max(first_run.1, second_run.1)),
			before: across(before),
			after: across(after),
			min_before: if before.is_anchor { MIN_LEG_AT_PORT } else { MIN_LEG },
			min_after: if after.is_anchor { MIN_LEG_AT_PORT } else { MIN_LEG },
			before_at: along(first),
			step_at: along(second),
			after_at: along(fourth),
		})
	}

	fn cost_now(&self, wire_id: &str, penalties: &TrackPenalties) -> f64 {
		let (first, second) = self.levels;
		let horizontal = self.horizontal;
		let (step_low, step_high) = min_max(first, second);
		let (before_low, before_high) = min_max(self.before, first);
		let (after_low, after_high) = min_max(second, self.after);
		penalties.penalty(wire_id, horizontal, self.first_run.0, self.first_run.1, first, None)
			+ penalties.penalty(wire_id, horizontal, self.second_run.0, self.second_run.1, second, None)
			+ penalties.penalty(wire_id, !horizontal, step_low, step_high, self.step_at, None)
			+ penalties.penalty(wire_id, !horizontal, before_low, before_high, self.before_at, None)
			+ penalties.penalty(wire_id, !horizontal, after_low, after_high, self.after_at, None)
	}

	/// The track that costs least for a straight run instead, and what it costs. Going through something that one of
	/// the runs goes through already is allowed.
	fn best_track(&self, wire_id: &str, penalties: &TrackPenalties, rects: &[Aabb], grid: f64) -> Option<(f64, f64)> {
		let (first, second) = self.levels;
		let horizontal = self.horizontal;
		let hit_now: JsSet<usize> = rects
			.iter()
			.enumerate()
			.filter(|(_, rect)| {
				stretch_hits_rect(horizontal, first, self.first_run.0, self.first_run.1, rect)
					|| stretch_hits_rect(horizontal, second, self.second_run.0, self.second_run.1, rect)
			})
			.map(|(index, _)| index)
			.collect();

		let mut tracks: NumberSet = NumberSet::default();
		tracks.insert(NumberKey::from(first));
		tracks.insert(NumberKey::from(second));
		let (lowest, highest) = min_max(first, second);
		let reach = grid * TRACK_SEARCH_STEPS;
		let mut track = grid * js_round((lowest - reach) / grid);
		while track <= reach + highest {
			tracks.insert(NumberKey::from(track));
			track += grid;
		}

		let mut best = None;
		let (mut best_cost, mut best_moved) = (f64::INFINITY, f64::INFINITY);
		for track in tracks.iter().map(|track| track.value()) {
			let gap = track - self.before;
			if sign(gap) != sign(first - self.before) || gap.abs() < self.min_before {
				continue;
			}
			let gap = track - self.after;
			if sign(gap) != sign(second - self.after) || gap.abs() < self.min_after {
				continue;
			}
			let blocked = rects.iter().enumerate().any(|(index, rect)| stretch_hits_rect(horizontal, track, self.span.0, self.span.1, rect) && !hit_now.contains(&index));
			if blocked {
				continue;
			}
			let (before_low, before_high) = min_max(self.before, track);
			let (after_low, after_high) = min_max(track, self.after);
			let run = penalties.penalty(wire_id, horizontal, self.span.0, self.span.1, track, None);
			let before = penalties.penalty(wire_id, !horizontal, before_low, before_high, self.before_at, None);
			let cost = penalties.penalty(wire_id, !horizontal, after_low, after_high, self.after_at, None) + run + before;
			let moved = (track - first).abs() + (track - second).abs();
			if cost < best_cost - COST_TOLERANCE || ((cost - best_cost).abs() <= COST_TOLERANCE && moved < best_moved) {
				best = Some(track);
				best_cost = cost;
				best_moved = moved;
			}
		}
		best.map(|track| (track, best_cost))
	}
}

fn without_jog(route: &[RoutePoint], index: usize, horizontal: bool, track: f64) -> Vec<RoutePoint> {
	let mut straight = Vec::with_capacity(route.len() - 2);
	straight.extend_from_slice(&route[..index]);
	for point in [&route[index], &route[index + 3]] {
		let mut point = point.clone();
		point.set_across(horizontal, track);
		straight.push(point);
	}
	straight.extend_from_slice(&route[index + 4..]);
	straight
}

/// Takes out the jogs that can go.
pub fn flatten_jogs(nodes: &[RNode], wires: &WireList, options: &CorridorOptions) -> WireList {
	let grid = options.grid;
	let mut routes = routes_of(nodes, wires);
	let mut penalties = track_penalties(nodes, wires, &routes, options);
	let obstacles = CorridorObstacles::build(nodes, wires);
	let mut moved = JsSet::default();
	for wire in wires.iter() {
		if !in_play(wire, options) {
			continue;
		}
		let Some(mut route) = routes.get(&wire.id).cloned() else {
			continue;
		};
		let rects: Vec<Aabb> = obstacles.around(&wire.id).copied().collect();
		let mut index = 1;
		while index + 4 < route.len() {
			let replaced = Jog::at(&route, index).and_then(|jog| {
				let cost_now = jog.cost_now(&wire.id, &penalties);
				let (track, cost) = jog.best_track(&wire.id, &penalties, &rects, grid)?;
				(!(cost > cost_now)).then(|| without_jog(&route, index, jog.horizontal, track))
			});
			let Some(straight) = replaced else {
				index += 1;
				continue;
			};
			route = straight;
			routes.insert(wire.id.clone(), route.clone());
			penalties.set_routes(route_positions(&routes));
			moved.insert(wire.id.clone());
			index = 1;
		}
	}
	with_moved_routes(wires, &routes, &moved)
}

/// A run straight out of a port.
struct LongStub {
	wire_id: String,
	port: usize,
	stub: usize,
	next: usize,
	horizontal: bool,
}

fn long_stubs_of(wire: &RWire, route: &[RoutePoint]) -> Vec<LongStub> {
	let mut stubs = Vec::new();
	let count = route.len();
	if count < 3 {
		return stubs;
	}
	for (port, stub, next) in [(0, 1, 2), (count - 1, count - 2, count - 3)] {
		let (from, to) = (&route[port], &route[stub]);
		let horizontal = (from.y - to.y).abs() < 1.0;
		if ((from.x - to.x).abs() < 1.0) == horizontal || (if horizontal { to.x - from.x } else { to.y - from.y }).abs() < MIN_LONG_STUB {
			continue;
		}
		if ((to.y - route[next].y).abs() < 1.0) == horizontal {
			continue;
		}
		stubs.push(LongStub { wire_id: wire.id.clone(), port, stub, next, horizontal });
	}
	stubs
}

/// The three corners that replace a stub, port side first, if some track for it crosses enough fewer wires.
fn stepped_off(stub: &LongStub, route: &[RoutePoint], penalties: &TrackPenalties, obstacles: &CorridorObstacles, grid: f64) -> Option<[RoutePoint; 3]> {
	let (port, end, next) = (route.get(stub.port)?, route.get(stub.stub)?, route.get(stub.next)?);
	let (horizontal, id) = (stub.horizontal, stub.wire_id.as_str());
	if (end.across(horizontal) - port.across(horizontal)).abs() >= 1.0 {
		return None;
	}
	let level = port.across(horizontal);
	let (start, stub_end) = (port.along(horizontal), end.along(horizontal));
	let direction = sign(stub_end - start);
	let bend = start + if direction < 0.0 || direction > 0.0 { direction * STUB_BEND } else { STUB_BEND };
	if (stub_end - bend).abs() < MIN_STUB_LEFT {
		return None;
	}
	let next_level = next.across(horizontal);

	let whole = min_max(start, stub_end);
	let leg = min_max(level, next_level);
	let crossings_now = penalties.crossings(id, horizontal, whole.0, whole.1, level) + penalties.crossings(id, !horizontal, leg.0, leg.1, stub_end);
	let cost_now = penalties.penalty(id, horizontal, whole.0, whole.1, level, None) + penalties.penalty(id, !horizontal, leg.0, leg.1, stub_end, None) + COST_TOLERANCE;
	let leg_direction = sign(level - next_level);
	let kept = min_max(start, bend);
	let moved_run = min_max(bend, stub_end);

	let rects: Vec<&Aabb> = obstacles.around_without_walls(id).collect();
	let mut best = None;
	let mut best_saved = MIN_CROSSINGS_SAVED;
	for step in 1..=MOST_STUB_STEPS {
		for way in [-1.0, 1.0] {
			let track = level + grid * way * f64::from(step);
			let first_leg = min_max(track, level);
			let last_leg = min_max(track, next_level);
			let blocked = rects.iter().any(|rect| stretch_hits_rect(horizontal, track, moved_run.0, moved_run.1, rect))
				|| rects.iter().any(|rect| stretch_hits_rect(!horizontal, bend, first_leg.0, first_leg.1, rect))
				|| rects.iter().any(|rect| stretch_hits_rect(!horizontal, stub_end, last_leg.0, last_leg.1, rect));
			if blocked {
				continue;
			}
			let gap = track - next_level;
			if gap.abs() < MIN_LEG || sign(gap) != leg_direction {
				continue;
			}
			let on_kept = penalties.penalty(id, horizontal, kept.0, kept.1, level, None);
			let on_moved = penalties.penalty(id, horizontal, moved_run.0, moved_run.1, track, None);
			let on_first = penalties.penalty(id, !horizontal, first_leg.0, first_leg.1, bend, None);
			let on_last = penalties.penalty(id, !horizontal, last_leg.0, last_leg.1, stub_end, None);
			let crossings = penalties.crossings(id, horizontal, kept.0, kept.1, level)
				+ penalties.crossings(id, horizontal, moved_run.0, moved_run.1, track)
				+ penalties.crossings(id, !horizontal, first_leg.0, first_leg.1, bend)
				+ penalties.crossings(id, !horizontal, last_leg.0, last_leg.1, stub_end);
			if on_last + on_first + on_kept + on_moved > cost_now {
				continue;
			}
			let saved = crossings_now - crossings;
			if saved > best_saved {
				best_saved = saved;
				best = Some(track);
			}
		}
	}
	let track = best?;
	let corner = |along: f64, across: f64| if horizontal { RoutePoint::corner(along, across) } else { RoutePoint::corner(across, along) };
	Some([corner(bend, level), corner(bend, track), corner(stub_end, track)])
}

/// The routes back as bends. Each bend takes the id the wire had in that position, wherever the bend came from.
pub fn with_routes_by_position(wires: &WireList, routes: &Routes, moved: &JsSet<String>) -> WireList {
	if moved.is_empty() {
		return wires.clone();
	}
	Rc::new(
		wires
			.iter()
			.map(|wire| match routes.get(&wire.id) {
				Some(route) if moved.contains(&wire.id) => {
					let old = wire.midpoints.as_deref().unwrap_or_default();
					let inner = if route.len() >= 2 { &route[1..route.len() - 1] } else { &[] };
					let midpoints = inner
						.iter()
						.enumerate()
						.map(|(index, point)| Midpoint {
							id: old.get(index).and_then(|midpoint| midpoint.id.clone()),
							x: point.x,
							y: point.y,
							is_port_stub: point.is_port_stub.then_some(true),
						})
						.collect();
					with_midpoints(wire, midpoints)
				}
				_ => wire.clone(),
			})
			.collect(),
	)
}

/// Steps long stubs off their port's line where that saves crossings.
pub fn step_off_long_stubs(nodes: &[RNode], wires: &WireList, options: &CorridorOptions) -> WireList {
	let mut routes = routes_of(nodes, wires);
	let mut stubs = Vec::new();
	for wire in wires.iter() {
		if let Some(route) = routes.get(&wire.id)
			&& in_play(wire, options)
		{
			stubs.extend(long_stubs_of(wire, route));
		}
	}
	if stubs.is_empty() {
		return wires.clone();
	}
	let mut penalties = track_penalties(nodes, wires, &routes, options);
	let obstacles = CorridorObstacles::build(nodes, wires);
	let mut moved = JsSet::default();
	for stub in &stubs {
		let Some(corners) = routes.get(&stub.wire_id).and_then(|route| stepped_off(stub, route, &penalties, &obstacles, options.grid)) else {
			continue;
		};
		let Some(route) = routes.get_mut(&stub.wire_id) else {
			continue;
		};
		if stub.port == 0 {
			route.splice(1..2, corners);
		} else {
			let [nearest, middle, last] = corners;
			let stub_at = route.len() - 2;
			route.splice(stub_at..stub_at + 1, [last, middle, nearest]);
		}
		moved.insert(stub.wire_id.clone());
		penalties.set_routes(route_positions(&routes));
	}
	with_routes_by_position(wires, &routes, &moved)
}
