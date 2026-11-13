//! Moving single runs to tracks that cross and crowd fewer wires.

use std::rc::Rc;

use crate::jsinterop::{math_max, math_min};
use crate::routing::js_collections::JsSet;
use crate::routing::model::{RNode, RWire};
use crate::routing::nest_corridors::{CorridorOptions, WireList, is_movable, sign};
use crate::routing::nudge::CorridorObstacles;
use crate::routing::order_channels::{RoutePoint, route_positions, routes_of, track_penalties, with_moved_routes};
use crate::routing::port_reach::PortReach;
use crate::routing::track_penalty::TrackPenalties;

const MOST_PASSES: u32 = 4;
const MOST_STEPS: u32 = 40;
const MIN_LEG: f64 = 10.0;
const MIN_LEG_AT_PORT: f64 = 20.0;
const COST_TOLERANCE: f64 = 1e-9;
/// What being next to a parallel wire adds to a track's cost, on top of its penalties.
const CLOSE_PARALLEL_COST: f64 = 1.501;

fn min_max(a: f64, b: f64) -> (f64, f64) {
	(math_min(a, b), math_max(a, b))
}

/// A run between two bends, with the legs either side.
struct Run<'a> {
	wire_id: &'a str,
	horizontal: bool,
	track: f64,
	low: f64,
	high: f64,
	start: f64,
	end: f64,
	before: f64,
	after: f64,
	min_before: f64,
	min_after: f64,
}

impl<'a> Run<'a> {
	fn at(wire_id: &'a str, route: &[RoutePoint], index: usize) -> Option<Self> {
		let [previous, from, to, next] = route.get(index - 1..index + 3)? else {
			return None;
		};
		let horizontal = (from.y - to.y).abs() < 1.0;
		if ((from.x - to.x).abs() < 1.0) == horizontal {
			return None;
		}
		if !((previous.along(horizontal) - from.along(horizontal)).abs() < 1.0) || !((next.along(horizontal) - to.along(horizontal)).abs() < 1.0) {
			return None;
		}
		let (start, end) = (from.along(horizontal), to.along(horizontal));
		let (low, high) = min_max(start, end);
		Some(Self {
			wire_id,
			horizontal,
			track: from.across(horizontal),
			low,
			high,
			start,
			end,
			before: previous.across(horizontal),
			after: next.across(horizontal),
			min_before: if previous.is_anchor { MIN_LEG_AT_PORT } else { MIN_LEG },
			min_after: if next.is_anchor { MIN_LEG_AT_PORT } else { MIN_LEG },
		})
	}

	fn cost(&self, track: f64, penalties: &TrackPenalties) -> f64 {
		let (id, horizontal) = (self.wire_id, self.horizontal);
		let (before_low, before_high) = min_max(self.before, track);
		let (after_low, after_high) = min_max(self.after, track);
		let penalty = penalties.penalty(id, horizontal, self.low, self.high, track, None)
			+ penalties.penalty(id, !horizontal, before_low, before_high, self.start, None)
			+ penalties.penalty(id, !horizontal, after_low, after_high, self.end, None);
		let close = penalties.close_parallels(id, horizontal, self.low, self.high, track)
			+ penalties.close_parallels(id, !horizontal, before_low, before_high, self.start)
			+ penalties.close_parallels(id, !horizontal, after_low, after_high, self.end);
		penalty + f64::from(close) * CLOSE_PARALLEL_COST
	}

	/// The stretches of tracks that would newly put the run or a leg through something.
	fn blocked_tracks(&self, obstacles: &CorridorObstacles) -> BlockedTracks {
		let mut blocked = BlockedTracks::default();
		let (track, horizontal) = (self.track, self.horizontal);
		for rect in obstacles.around(self.wire_id) {
			let (near, depth, along, length) = if horizontal { (rect.y, rect.height, rect.x, rect.width) } else { (rect.x, rect.width, rect.y, rect.height) };
			let along_end = along + length;
			let (low_block, high_block) = (near + 0.5, near + depth - 0.5);
			let shared = math_min(self.high, along_end) - math_max(self.low, along);
			if shared > 0.5 && !(high_block > track && low_block < track) {
				blocked.run.push((low_block, high_block));
			}
			let (inside_low, inside_high) = (along + 0.5, along_end - 0.5);
			for (at, far, list) in [(self.start, self.before, &mut blocked.before), (self.end, self.after, &mut blocked.after)] {
				if !(at > inside_low) || !(at < inside_high) {
					continue;
				}
				let (leg_low, leg_high) = min_max(far, track);
				if !(math_min(leg_high, high_block) - math_max(leg_low, low_block) > 0.5) {
					list.push((low_block, high_block));
				}
			}
		}
		blocked
	}
}

#[derive(Default)]
struct BlockedTracks {
	run: Vec<(f64, f64)>,
	before: Vec<(f64, f64)>,
	after: Vec<(f64, f64)>,
}

fn leg_is_clear(blocks: &[(f64, f64)], far: f64, track: f64) -> bool {
	let (low, high) = min_max(far, track);
	blocks.iter().all(|&(block_low, block_high)| !(math_min(high, block_high) - math_max(low, block_low) > 0.5))
}

/// The nearest track that costs least, if any costs less than where it is.
fn better_track(run: &Run, penalties: &TrackPenalties, obstacles: &CorridorObstacles, reach: &PortReach, grid: f64) -> Option<f64> {
	let track = run.track;
	let mut cost = run.cost(track, penalties);
	if cost == 0.0 {
		return None;
	}
	let blocked = run.blocked_tracks(obstacles);
	let mut best = track;
	let mut step = 1;
	while cost > 0.0 {
		for way in [-1.0, 1.0] {
			let candidate = track + grid * way * f64::from(step);
			let gap = candidate - run.before;
			if sign(gap) != sign(track - run.before) || gap.abs() < run.min_before {
				continue;
			}
			let gap = candidate - run.after;
			if sign(gap) != sign(track - run.after) || gap.abs() < run.min_after {
				continue;
			}
			if blocked.run.iter().any(|&(low, high)| candidate > low && candidate < high)
				|| !leg_is_clear(&blocked.before, run.before, candidate)
				|| !leg_is_clear(&blocked.after, run.after, candidate)
				|| reach.move_newly_passes_port(run.wire_id, run.horizontal, track, candidate, run.low, run.high)
			{
				continue;
			}
			let candidate_cost = run.cost(candidate, penalties);
			if candidate_cost < cost - COST_TOLERANCE || ((candidate - track).abs() < (best - track).abs() && candidate_cost == cost) {
				cost = candidate_cost;
				best = candidate;
			}
		}
		if step >= MOST_STEPS {
			break;
		}
		step += 1;
	}
	(best != track).then_some(best)
}

/// Moves runs that are crossing or crowding others, a few times over.
pub fn decross(nodes: &[RNode], wires: &WireList, options: &CorridorOptions) -> WireList {
	let grid = options.grid;
	let mut routes = routes_of(nodes, wires);
	let mut penalties = track_penalties(nodes, wires, &routes, options);
	let obstacles = CorridorObstacles::build(nodes, wires);
	let reach = PortReach::build(nodes, wires.iter().map(Rc::as_ref));
	let candidates: JsSet<&str> = wires.iter().filter(|wire| is_movable(wire, options)).map(|wire: &Rc<RWire>| wire.id.as_str()).collect();

	let mut moved = JsSet::default();
	for _ in 0..MOST_PASSES {
		penalties.set_routes(route_positions(&routes));
		let mut changed = false;
		for at in 0..routes.len() {
			let (wire_id, route) = routes.get_index(at).expect("in range");
			let wire_id = wire_id.clone();
			if !candidates.contains(wire_id.as_str()) || options.scope_wire_ids.as_ref().is_some_and(|scope| !scope.contains(&wire_id)) {
				continue;
			}
			let last = route.len().saturating_sub(2);
			for index in 1..last {
				let route = &routes[at];
				let Some(run) = Run::at(&wire_id, route, index) else {
					continue;
				};
				let Some(track) = better_track(&run, &penalties, &obstacles, &reach, grid) else {
					continue;
				};
				let horizontal = run.horizontal;
				let route = &mut routes[at];
				route[index].set_across(horizontal, track);
				route[index + 1].set_across(horizontal, track);
				moved.insert(wire_id.clone());
				penalties.set_routes(route_positions(&routes));
				changed = true;
			}
		}
		if !changed {
			break;
		}
	}
	with_moved_routes(wires, &routes, &moved)
}
