//! Moving wires on a board apart where they run too close.
//!
//! On a board there's little room, so where two runs would touch, one of them moves over by as little as it can.

use std::rc::Rc;

use crate::jsinterop::{math_max, math_min};
use crate::routing::board_keepins::{WireBoards, WireEnds};
use crate::routing::geometry::Aabb;
use crate::routing::js_collections::JsMap;
use crate::routing::model::{RNode, RWire};
use crate::routing::nest_corridors::{CorridorOptions, CorridorPoint, WireList, is_movable, midpoints_from_route, route_with_anchors, stretch_hits_rect, with_midpoints};
use crate::routing::nudge::CorridorObstacles;

const CLEARANCE: f64 = 10.0;
const MOST_STEPS: u32 = 8;
const MIN_LEG: f64 = 10.0;
const MIN_LEG_AT_PORT: f64 = 20.0;

fn min_max(a: f64, b: f64) -> (f64, f64) {
	(math_min(a, b), math_max(a, b))
}

fn shared(low: f64, high: f64, other_low: f64, other_high: f64) -> f64 {
	math_min(high, other_high) - math_max(low, other_low)
}

struct LaneWire {
	/// The two ports it joins, as `node.port`.
	ports: [String; 2],
	half_width: f64,
	id: String,
	route: Vec<CorridorPoint>,
	movable: bool,
}

#[derive(Clone, Copy)]
struct Segment {
	at: f64,
	low: f64,
	high: f64,
	wire: usize,
	/// It starts at this point of the route.
	index: usize,
	horizontal: bool,
}

/// Where a segment could go, and how many others it would cross there.
#[derive(Clone, Copy)]
struct Lane {
	segment: Segment,
	track: f64,
	crossings: u32,
}

struct Lanes<'a> {
	grid: f64,
	wires: Vec<LaneWire>,
	boards: &'a WireBoards,
	obstacles: &'a CorridorObstacles,
	segments: Vec<Segment>,
}

impl Lanes<'_> {
	fn collect_segments(&mut self) {
		self.segments.clear();
		for (wire, lane_wire) in self.wires.iter().enumerate() {
			for (index, pair) in lane_wire.route.windows(2).enumerate() {
				let (from, to) = (&pair[0], &pair[1]);
				let horizontal = (from.y - to.y).abs() < 1.0;
				if horizontal == ((from.x - to.x).abs() < 1.0) {
					continue;
				}
				let (low, high) = min_max(from.along(horizontal), to.along(horizontal));
				self.segments.push(Segment { at: from.across(horizontal), low, high, wire, index, horizontal });
			}
		}
	}

	/// The same wire, or two that meet at a port.
	fn related(&self, a: usize, b: usize) -> bool {
		a == b || self.wires[a].ports.iter().any(|port| self.wires[b].ports.contains(port))
	}

	fn gap_needed(&self, a: usize, b: usize) -> f64 {
		self.wires[a].half_width + CLEARANCE + self.wires[b].half_width - 0.5
	}

	fn board_of(&self, wire: usize, horizontal: bool, at: f64, low: f64, high: f64) -> Option<usize> {
		self.boards.board_around_run(&self.wires[wire].id, horizontal, at, low, high)
	}

	fn board_of_segment(&self, segment: &Segment) -> Option<usize> {
		self.board_of(segment.wire, segment.horizontal, segment.at, segment.low, segment.high)
	}

	/// Whether two segments are too close, on one board.
	fn clash_at(&self, first: &Segment, second: &Segment) -> bool {
		if first.horizontal != second.horizontal
			|| self.related(first.wire, second.wire)
			|| !((first.at - second.at).abs() < self.gap_needed(first.wire, second.wire))
			|| !(shared(first.low, first.high, second.low, second.high) > self.grid)
		{
			return false;
		}
		let Some(board) = self.board_of_segment(first) else {
			return false;
		};
		self.board_of_segment(second) == Some(board)
	}

	/// The nearest free lane for a segment, on the same board.
	fn find_lane(&self, segment: &Segment) -> Option<Lane> {
		let lane_wire = &self.wires[segment.wire];
		if !lane_wire.movable || segment.index == 0 || lane_wire.route.len() < segment.index + 3 {
			return None;
		}
		let board = self.board_of_segment(segment)?;
		let horizontal = segment.horizontal;
		let route = &lane_wire.route;
		let index = segment.index;
		let legs = [(route[index].along(horizontal), route[index - 1]), (route[index + 1].along(horizontal), route[index + 2])];
		let rects: Vec<Aabb> = self.obstacles.around(&lane_wire.id).copied().collect();

		for step in 1..=MOST_STEPS {
			let mut found: Option<Lane> = None;
			for way in [1.0, -1.0] {
				let track = segment.at + self.grid * way * f64::from(step);
				if !self.lane_fits(segment, track, board, &legs, &rects) {
					continue;
				}
				let crossings = self.crossings_in_lane(segment, track, &legs);
				if found.is_none_or(|lane| crossings < lane.crossings) {
					found = Some(Lane { segment: *segment, track, crossings });
				}
			}
			if found.is_some() {
				return found;
			}
		}
		None
	}

	fn lane_fits(&self, segment: &Segment, track: f64, board: usize, legs: &[(f64, CorridorPoint); 2], rects: &[Aabb]) -> bool {
		let (horizontal, wire, grid) = (segment.horizontal, segment.wire, self.grid);
		let (low, high, now) = (segment.low, segment.high, segment.at);
		for (_, far) in legs {
			let far_level = far.across(horizontal);
			let (moved_by, gap) = (now - far_level, track - far_level);
			if !(moved_by.abs() >= 0.5) || gap.is_nan() || 1f64.copysign(moved_by) != 1f64.copysign(gap) {
				return false;
			}
			if !(gap.abs() >= if far.is_anchor { MIN_LEG_AT_PORT } else { MIN_LEG }) {
				return false;
			}
		}
		if self.board_of(wire, horizontal, track, low, high) != Some(board) {
			return false;
		}
		if rects.iter().any(|rect| stretch_hits_rect(horizontal, track, low, high, rect) && !stretch_hits_rect(horizontal, now, low, high, rect)) {
			return false;
		}
		let too_close = self.segments.iter().any(|other| {
			other.horizontal == horizontal
				&& !self.related(other.wire, wire)
				&& (other.at - track).abs() < self.gap_needed(other.wire, wire)
				&& shared(low, high, other.low, other.high) > grid
		});
		if too_close {
			return false;
		}
		legs.iter().all(|&(at, far)| {
			let far_level = far.across(horizontal);
			let (old_low, old_high) = min_max(far_level, now);
			let (new_low, new_high) = min_max(far_level, track);
			if rects.iter().any(|rect| stretch_hits_rect(!horizontal, at, new_low, new_high, rect) && !stretch_hits_rect(!horizontal, at, old_low, old_high, rect)) {
				return false;
			}
			self.segments.iter().all(|other| {
				let sharing = shared(new_low, new_high, other.low, other.high);
				if other.horizontal == horizontal || self.related(other.wire, wire) || !(grid < sharing) || !(self.gap_needed(other.wire, wire) > (other.at - at).abs()) {
					return true;
				}
				!(sharing > shared(old_low, old_high, other.low, other.high) + 0.5)
			})
		})
	}

	fn crossings_in_lane(&self, segment: &Segment, track: f64, legs: &[(f64, CorridorPoint); 2]) -> u32 {
		let horizontal = segment.horizontal;
		let mut crossings = 0;
		for other in self.segments.iter().filter(|other| other.wire != segment.wire) {
			if other.horizontal != horizontal && other.at > segment.low + 0.5 && other.at < segment.high - 0.5 && track < other.high - 0.5 && track > other.low + 0.5 {
				crossings += 1;
			}
			for (at, far) in legs {
				let (low, high) = min_max(far.across(horizontal), track);
				if other.horizontal == horizontal && other.at > low + 0.5 && other.at < high - 0.5 && *at < other.high - 0.5 && *at > other.low + 0.5 {
					crossings += 1;
				}
			}
		}
		crossings
	}

	/// The better lane for one of two clashing segments: the shorter move, then the fewer crossings.
	fn better_lane(&self, later: &Segment, earlier: &Segment) -> Option<Lane> {
		let moved = |lane: &Lane| (lane.track - lane.segment.at).abs().to_bits();
		match (self.find_lane(later), self.find_lane(earlier)) {
			(Some(a), Some(b)) => Some(if moved(&a) == moved(&b) {
				if b.crossings >= a.crossings { a } else { b }
			} else if moved(&a) <= moved(&b) {
				a
			} else {
				b
			}),
			(a, b) => a.or(b),
		}
	}

	/// Moves one segment out of a clash, if any clash can be fixed. Returns the wire.
	fn fix_a_clash(&mut self) -> Option<usize> {
		let segments = &self.segments;
		let mut lane = None;
		'pairs: for (index, first) in segments.iter().enumerate() {
			for second in &segments[index + 1..] {
				if self.clash_at(first, second) {
					lane = self.better_lane(second, first);
					if lane.is_some() {
						break 'pairs;
					}
				}
			}
		}
		let lane = lane?;
		let route = &mut self.wires[lane.segment.wire].route;
		for point in &mut route[lane.segment.index..lane.segment.index + 2] {
			if lane.segment.horizontal {
				point.y = lane.track;
			} else {
				point.x = lane.track;
			}
		}
		Some(lane.segment.wire)
	}
}

/// Separates runs on boards.
pub fn board_lanes(nodes: &[RNode], wires: &WireList, options: &CorridorOptions) -> WireList {
	let boards = WireBoards::build(nodes, wires.iter().map(|wire| WireEnds { id: &wire.id, source_node: &wire.source_node_id, target_node: &wire.target_node_id }));
	if !wires.iter().any(|wire| boards.boards_for_wire(&wire.id).is_some()) {
		return wires.clone();
	}
	let lane_wires: Vec<LaneWire> = wires.iter().filter_map(|wire| lane_wire(nodes, wire, &boards, options)).collect();
	let obstacles = CorridorObstacles::build(nodes, wires);
	let wire_count = lane_wires.len();
	let mut lanes = Lanes { grid: options.grid, wires: lane_wires, boards: &boards, obstacles: &obstacles, segments: Vec::new() };
	let mut moved = vec![false; wire_count];
	for _ in 0..wire_count * 4 {
		lanes.collect_segments();
		let Some(wire) = lanes.fix_a_clash() else {
			break;
		};
		moved[wire] = true;
	}
	if !moved.contains(&true) {
		return wires.clone();
	}
	let mut changed: JsMap<&str, Rc<RWire>> = JsMap::default();
	for (lane_wire, _) in lanes.wires.iter().zip(&moved).filter(|(_, moved)| **moved) {
		if let Some(wire) = wires.iter().find(|wire| wire.id == lane_wire.id) {
			changed.insert(&lane_wire.id, with_midpoints(wire, midpoints_from_route(&lane_wire.route, wire)));
		}
	}
	Rc::new(wires.iter().map(|wire| changed.get(wire.id.as_str()).cloned().unwrap_or_else(|| wire.clone())).collect())
}

fn lane_wire(nodes: &[RNode], wire: &RWire, boards: &WireBoards, options: &CorridorOptions) -> Option<LaneWire> {
	let route = route_with_anchors(nodes, wire)?;
	let on_a_board = boards.boards_for_wire(&wire.id).is_some_and(|boards| !boards.is_empty());
	let in_scope = options.scope_wire_ids.as_ref().is_none_or(|scope| scope.contains(&wire.id));
	Some(LaneWire {
		ports: [format!("{}.{}", wire.source_node_id, wire.source_port_id), format!("{}.{}", wire.target_node_id, wire.target_port_id)],
		half_width: options.lane_half_widths.as_ref().and_then(|widths| widths.get(&wire.id).copied()).unwrap_or(0.0),
		id: wire.id.clone(),
		route,
		movable: on_a_board && is_movable(wire, options) && in_scope,
	})
}
