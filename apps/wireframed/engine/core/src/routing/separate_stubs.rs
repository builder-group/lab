//! Separating stubs that run on top of each other.
//!
//! Two wires can leave ports in line and share their first stretch. One stops short of the other, or both do at a
//! short distance from their ports, so that they stay apart.

use crate::jsinterop::{math_max, math_min};
use crate::routing::flatten_jogs::with_routes_by_position;
use crate::routing::geometry::{Aabb, js_round};
use crate::routing::js_collections::JsSet;
use crate::routing::model::RNode;
use crate::routing::nest_corridors::{CorridorOptions, WireList, is_movable, sign, stretch_hits_rect};
use crate::routing::nudge::CorridorObstacles;
use crate::routing::order_channels::{RoutePoint, Routes, Stretch, route_positions, routes_of, track_penalties};
use crate::routing::track_penalty::TrackPenalties;

const MOST_SHARED: f64 = 5.0;
const STILL_SHARED_COST: f64 = 100.0;
/// A stub needs to be at least this long.
const MIN_STUB: f64 = 20.0;
const MOST_STEPS: u32 = 40;
const MIN_LEG: f64 = 10.0;
const MIN_LEG_AT_PORT: f64 = 20.0;

fn min_max(a: f64, b: f64) -> (f64, f64) {
	(math_min(a, b), math_max(a, b))
}

/// A wire's first or last stretch, from its port to its first turn.
#[derive(Clone, Debug)]
struct Stub {
	/// Across the stub, where the port is.
	level: f64,
	start: f64,
	end: f64,
	/// The route's points at the stub's end, and past that.
	turn: usize,
	next: usize,
	wire_id: String,
	horizontal: bool,
	movable: bool,
}

impl Stub {
	/// How far away from the port this stub would go in its own direction, and whether it has one.
	fn away_from_port(&self, distance: f64) -> f64 {
		let direction = sign(self.end - self.start);
		self.start + if direction < 0.0 || direction > 0.0 { direction * distance } else { distance }
	}
}

fn stubs_of(wire_id: &str, route: &[RoutePoint], movable: bool) -> Vec<Stub> {
	let count = route.len();
	let mut stubs = Vec::new();
	if count < 3 {
		return stubs;
	}
	for (port, turn, next) in [(0, 1, 2), (count - 1, count - 2, count - 3)] {
		let (from, to) = (&route[port], &route[turn]);
		let horizontal = (from.y - to.y).abs() < 1.0;
		if ((from.x - to.x).abs() < 1.0) == horizontal || ((to.y - route[next].y).abs() < 1.0) == horizontal {
			continue;
		}
		stubs.push(Stub {
			level: from.across(horizontal),
			start: from.along(horizontal),
			end: to.along(horizontal),
			turn,
			next,
			wire_id: wire_id.to_string(),
			horizontal,
			movable,
		});
	}
	stubs
}

fn shared_with_ends(a: &Stub, a_end: f64, b: &Stub, b_end: f64) -> f64 {
	let (a_low, a_high) = min_max(a.start, a_end);
	let (b_low, b_high) = min_max(b.start, b_end);
	math_min(a_high, b_high) - math_max(a_low, b_low)
}

struct Separator {
	penalties: TrackPenalties,
	obstacles: CorridorObstacles,
	routes: Routes,
	moved: JsSet<String>,
	grid: f64,
}

impl Separator {
	/// The stretches of a stub's route with its end at `end`: the stub, the leg from there, and the run after that.
	fn stretches(&self, stub: &Stub, end: f64) -> Option<[Stretch; 3]> {
		let route = self.routes.get(&stub.wire_id)?;
		let after_next = stub.next > stub.turn;
		if stub.next >= route.len() || (!after_next && stub.next == 0) {
			return None;
		}
		let after = if after_next { stub.next + 1 } else { stub.next - 1 };
		if after >= route.len() {
			return None;
		}
		let (next, after) = (&route[stub.next], &route[after]);
		let horizontal = stub.horizontal;
		if next.is_anchor || (after.across(horizontal) - next.across(horizontal)).abs() >= 1.0 {
			return None;
		}
		let next_level = next.across(horizontal);
		let (run_low, run_high) = min_max(stub.start, end);
		let (leg_low, leg_high) = min_max(stub.level, next_level);
		let (last_low, last_high) = min_max(end, after.along(horizontal));
		Some([
			Stretch { at: stub.level, low: run_low, high: run_high, horizontal },
			Stretch { at: end, low: leg_low, high: leg_high, horizontal: !horizontal },
			Stretch { at: next_level, low: last_low, high: last_high, horizontal },
		])
	}

	/// The first end on the grid, from `from` towards the current end, that the route can have.
	fn first_clear_end(&self, stub: &Stub, from: f64) -> Option<f64> {
		let (start, end, grid) = (stub.start, stub.end, self.grid);
		let direction = sign(end - start);
		let direction = if direction < 0.0 || direction > 0.0 { direction } else { 1.0 };
		let first = grid * js_round(from / grid);
		let rects: Vec<&Aabb> = self.obstacles.around(&stub.wire_id).collect();
		for step in 0..=MOST_STEPS {
			let candidate = first + grid * direction * f64::from(step);
			let past_end = if direction > 0.0 { candidate > end + 0.5 } else { candidate < end - 0.5 };
			if past_end {
				return None;
			}
			let too_short = if end < start { candidate > start - MIN_STUB } else { candidate < start + MIN_STUB };
			if !too_short && self.end_fits(stub, candidate, &rects) {
				return Some(candidate);
			}
		}
		None
	}

	fn end_fits(&self, stub: &Stub, candidate: f64, rects: &[&Aabb]) -> bool {
		let (Some(moved), Some(now)) = (self.stretches(stub, candidate), self.stretches(stub, stub.end)) else {
			return false;
		};
		let Some(route) = self.routes.get(&stub.wire_id) else {
			return false;
		};
		let after_next = stub.next > stub.turn;
		if !after_next && stub.next == 0 {
			return false;
		}
		let Some(after) = route.get(if after_next { stub.next + 1 } else { stub.next - 1 }) else {
			return false;
		};
		let along = after.along(stub.horizontal);
		let gap = along - candidate;
		if gap.abs() < if after.is_anchor { MIN_LEG_AT_PORT } else { MIN_LEG } || sign(gap) != sign(along - stub.end) {
			return false;
		}
		let hits = |stretches: &[Stretch; 3], rect: &Aabb| stretches.iter().any(|s| stretch_hits_rect(s.horizontal, s.at, s.low, s.high, rect));
		rects.iter().all(|rect| !hits(&moved, rect) || hits(&now, rect))
	}

	fn set_end(&mut self, stub: &Stub, end: f64) {
		if let Some(route) = self.routes.get_mut(&stub.wire_id) {
			for index in [stub.turn, stub.next] {
				if let Some(point) = route.get_mut(index) {
					point.set_along(stub.horizontal, end);
				}
			}
		}
	}

	/// A stub's penalties. Only on the stub itself is the other wire let off.
	fn stub_cost(&self, stub: &Stub, end: f64, other: &str) -> f64 {
		let Some(stretches) = self.stretches(stub, end) else {
			return 0.0;
		};
		let mut exempt: JsSet<String> = JsSet::default();
		exempt.insert(other.to_string());
		let mut cost = 0.0;
		for (index, stretch) in stretches.iter().enumerate() {
			let exempt = (index == 0).then_some(&exempt);
			cost += self.penalties.penalty(&stub.wire_id, stretch.horizontal, stretch.low, stretch.high, stretch.at, exempt);
		}
		cost
	}

	fn refresh_penalties(&mut self) {
		self.penalties.set_routes(route_positions(&self.routes));
	}

	/// What the pair costs with these ends. The routes come back as they were.
	fn pair_cost(&mut self, a: &Stub, a_end: f64, b: &Stub, b_end: f64) -> f64 {
		self.set_end(a, a_end);
		self.set_end(b, b_end);
		self.refresh_penalties();
		let a_cost = self.stub_cost(a, a_end, &b.wire_id);
		let b_cost = self.stub_cost(b, b_end, &a.wire_id);
		let shared = shared_with_ends(a, a_end, b, b_end);
		self.set_end(a, a.end);
		self.set_end(b, b.end);
		self.refresh_penalties();
		a_cost + b_cost + if shared > MOST_SHARED { STILL_SHARED_COST } else { 0.0 }
	}

	fn apply_end(&mut self, stub: &mut Stub, end: f64) {
		self.set_end(stub, end);
		stub.end = end;
		self.moved.insert(stub.wire_id.clone());
		self.refresh_penalties();
	}

	fn separate(&mut self, stubs: &mut [Stub], first: usize, second: usize) {
		let (a, b) = (stubs[first].clone(), stubs[second].clone());
		if shared_with_ends(&a, a.end, &b, b.end) <= MOST_SHARED {
			return;
		}
		let grid = self.grid;
		let mut options: Vec<(f64, f64)> = Vec::new();
		let short_of = |stub: &Stub, other: &Stub| {
			let (low, high) = min_max(other.start, other.end);
			if stub.end < stub.start { grid + high } else { low - grid }
		};
		if a.movable
			&& let Some(end) = self.first_clear_end(&a, short_of(&a, &b))
		{
			options.push((end, b.end));
		}
		if b.movable
			&& let Some(end) = self.first_clear_end(&b, short_of(&b, &a))
		{
			options.push((a.end, end));
		}
		let a_short = if a.movable { self.first_clear_end(&a, a.away_from_port(MIN_STUB)) } else { None };
		let b_short = if b.movable { self.first_clear_end(&b, b.away_from_port(MIN_STUB)) } else { None };
		if a_short.is_some() || b_short.is_some() {
			options.push((a_short.unwrap_or(a.end), b_short.unwrap_or(b.end)));
		}

		let mut best_cost = self.pair_cost(&a, a.end, &b, b.end);
		let mut best = None;
		for (a_end, b_end) in options {
			if shared_with_ends(&a, a_end, &b, b_end) > MOST_SHARED {
				continue;
			}
			let cost = self.pair_cost(&a, a_end, &b, b_end);
			if cost < best_cost {
				best_cost = cost;
				best = Some((a_end, b_end));
			}
		}
		if let Some((a_end, b_end)) = best {
			if stubs[first].end != a_end {
				self.apply_end(&mut stubs[first], a_end);
			}
			if stubs[second].end != b_end {
				self.apply_end(&mut stubs[second], b_end);
			}
		}
	}
}

/// Separates stubs of different wires that share more than a little of one line.
pub fn separate_stubs(nodes: &[RNode], wires: &WireList, options: &CorridorOptions) -> WireList {
	let routes = routes_of(nodes, wires);
	let mut stubs = Vec::new();
	for wire in wires.iter() {
		if let Some(route) = routes.get(&wire.id) {
			stubs.extend(stubs_of(&wire.id, route, is_movable(wire, options)));
		}
	}
	let mut pairs = Vec::new();
	for first in 0..stubs.len() {
		for second in first + 1..stubs.len() {
			let (a, b) = (&stubs[first], &stubs[second]);
			if a.wire_id == b.wire_id || a.horizontal != b.horizontal || (a.level - b.level).abs() >= 1.0 || (!a.movable && !b.movable) {
				continue;
			}
			if let Some(scope) = &options.scope_wire_ids
				&& !scope.contains(&a.wire_id)
				&& !scope.contains(&b.wire_id)
			{
				continue;
			}
			if shared_with_ends(a, a.end, b, b.end) <= MOST_SHARED {
				continue;
			}
			pairs.push((first, second));
		}
	}
	if pairs.is_empty() {
		return wires.clone();
	}
	let mut separator = Separator {
		penalties: track_penalties(nodes, wires, &routes, options),
		obstacles: CorridorObstacles::build(nodes, wires),
		routes,
		moved: JsSet::default(),
		grid: options.grid,
	};
	for (first, second) in pairs {
		separator.separate(&mut stubs, first, second);
	}
	with_routes_by_position(wires, &separator.routes, &separator.moved)
}
