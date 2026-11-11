//! The search over route shapes. There's no shortest-path search and no open set: it tries a fixed list of shapes between a
//! wire's two stubs, over the graph's tracks, and keeps the cheapest. With `m` horizontal tracks, `n` vertical ones, and `t`
//! after thinning with `nearest_tracks`, in the order they're listed:
//!
//! | Shape | Inner points | `base_cost` | `rank` |
//! |---|---:|---:|---:|
//! | Straight, if the stubs line up on an axis | 2 | 0 | 0 |
//! | One horizontal track, index `j` | 4 | 0.15 x distance from the middle | `j + 1` |
//! | One vertical track, index `i` | 4 | 0.15 x distance from the middle | `i + m + 1` |
//! | Two thinned tracks, along x first | 5 | 0.15 x sum of distances | `m + n + 2 x (t x i + j) + 1` |
//! | Two thinned tracks, along y first | 5 | the same | the same `+ 2` |

use std::cmp::Ordering;

use crate::jsinterop::{math_max, math_min};
use crate::routing::board_keepins::segment_within;
use crate::routing::geometry::{Aabb, Point, round_to_grid};
use crate::routing::js_collections::{NumberKey, NumberSet};
use crate::routing::routing_graph::{PortAnchor, RoutingGraph};

/// What each bend costs, on top of the wire's length.
pub const BEND_COST: f64 = 200.0;
/// What each unexcused crossing of a board's edge costs.
const BOARD_CROSSING_COST: f64 = 800.0;
/// What it costs for a bend to land on another wire, and how much less inside a board.
const BEND_ON_WIRE_COST: f64 = 350.0;
const BEND_ON_WIRE_COST_ON_BOARD: f64 = 75.0;
/// How near a bend has to be to a run of another wire, across it, to count as on it.
const BEND_ON_WIRE_REACH: f64 = 2.5;
/// How far past the end of a run a bend still counts as on it.
const BEND_ON_WIRE_OVERHANG: f64 = 2.0;
/// Candidates in a list longer than this are thinned out, and this many are kept.
const MOST_NEAREST_TRACKS: usize = 48;
/// Most points a candidate can keep once cleaned up. Any more are dropped.
const MOST_CANDIDATE_POINTS: usize = 8;
/// A candidate's points once the two ends are added have to fit in that too.
const MOST_INNER_POINTS: usize = MOST_CANDIDATE_POINTS - 2;
/// A track lands this far from a run of an existing wire.
const OFFSET_FROM_RUN: f64 = 25.0;
/// Below this on both axes two points are the same, and below this on one axis a segment runs along the other.
const SAME_COORDINATE: f64 = 1.0;
/// Boards count a point as inside only this far in from their edge.
const BOARD_INSET: f64 = 0.5;
/// The search looks at tracks this far outside the stubs and the boxes of the wire's ends.
const SEARCH_MARGIN: f64 = 160.0;
/// What each unit of distance from the middle adds to a track, so that routes keep to the middle given the choice.
const TRACK_DISTANCE_COST: f64 = 0.15;
/// Lanes run this far inside a board's edge and outside the devices on it. Passing that close is what the slim box charges.
const BOARD_LANE_INSET: f64 = 5.0;
/// A wire can't turn this close either side of a port in a device's row.
const PORT_COLUMN_HALF_WIDTH: f64 = 12.0;
/// On a board, a lane goes this far either side of another wire's run.
const BESIDE_RUN_ON_BOARD: f64 = 10.0;
/// A run of a wire in the same zones gets lanes either side if it's at least this long.
const LONG_SHARED_RUN: f64 = 100.0;
/// What going through something costs at once, before the rate per unit of overlap.
const OBSTACLE_COST: f64 = 600.0;
const KEEPOUT_COST: f64 = 600.0;
const HARD_OBSTACLE_COST: f64 = 1800.0;
/// Per unit of overlap for running inside a box's clearance.
const NEAR_OBSTACLE_RATE: f64 = 4.0;
/// For going over a rail. A flat charge, however much of the rail is touched.
const RAIL_COST: f64 = 6000.0;
/// For passing another port too closely.
const NEAR_PORT_COST: f64 = 320.0;
const PORT_SEARCH_REACH: f64 = 12.0;
const PORT_REACH_ON_BOARD: f64 = 10.0;
/// Inside a board, wires alongside only count this far away. Elsewhere it's `OFFSET_FROM_RUN`.
const ALONGSIDE_REACH_ON_BOARD: f64 = 10.0;
/// Running this close to another wire reads as touching it.
const TOUCHING_RUN_GAP: f64 = 7.4;
/// Two runs have to share more than this to count as alongside each other.
const SAME_RUN_OVERLAP: f64 = 2.0;
/// A crossing has to be this far inside the segment.
const CROSSING_INSET: f64 = 0.25;
const CROSSING_COST: f64 = 300.0;
const CROSSING_COST_ON_BOARD: f64 = 75.0;
/// A crossing nearer than this to a corner costs extra, up to `CROSSING_NEAR_CORNER_COST`.
const CROSSING_NEAR_CORNER: f64 = 40.0;
const CROSSING_NEAR_CORNER_COST: f64 = 200.0;

/// How much a candidate may cost before it's abandoned: `limit`, less what's already `spent` on it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CostBudget {
	pub spent: f64,
	pub limit: f64,
}

impl CostBudget {
	/// For a cost that's only wanted for its value.
	pub const UNLIMITED: Self = Self { spent: 0.0, limit: f64::INFINITY };

	/// Whether `cost` on top of what's spent is over the limit. A rounding error's worth over is not.
	pub fn is_exceeded_by(&self, cost: f64) -> bool {
		is_over_limit(cost + self.spent, self.limit)
	}
}

/// `total` over `limit`, by more than float error at that size.
pub fn is_over_limit(total: f64, limit: f64) -> bool {
	total + (total.abs() + 1.0) * -1e-9 > limit
}

/// `Math.sign`, which leaves zeros and NaN as they are.
fn math_sign(value: f64) -> f64 {
	if value > 0.0 {
		1.0
	} else if value < 0.0 {
		-1.0
	} else {
		value
	}
}

/// How a route through a board's edge is charged. A wire with exactly one end on the board has one free crossing.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BoardCrossing {
	pub board: usize,
	/// The board's own obstacle, which is not an obstacle to this wire.
	pub board_obstacle: Option<usize>,
	pub bounds: Aabb,
	pub free_crossings: u32,
}

/// Everything about a graph that depends on which wire is being routed.
#[derive(Clone, Debug)]
pub struct WireContext<'a> {
	pub graph: &'a RoutingGraph,
	/// The x where two neighbouring devices on a board touch, if this wire joins two such.
	pub seam: Option<f64>,
	pub source_obstacle: Option<usize>,
	pub target_obstacle: Option<usize>,
	/// The keepouts of the zones holding neither end, in narrow and wide versions.
	pub narrow_keepouts: Vec<Aabb>,
	pub wide_keepouts: Vec<Aabb>,
	/// One for each board at an end of the wire, source's first. Two at most.
	pub crossings: Vec<BoardCrossing>,
}

impl<'a> WireContext<'a> {
	pub fn new(graph: &'a RoutingGraph, source_node: &str, target_node: &str, source_anchor: Point, target_anchor: Point) -> Self {
		let obstacle_named = |id: &str| graph.obstacle_ids.iter().position(|obstacle| obstacle == id);
		let excluded_zones = graph.zones.zones_excluding(source_node, target_node);
		Self {
			graph,
			seam: graph.boards.seam_between(source_node, target_node),
			source_obstacle: obstacle_named(source_node),
			target_obstacle: obstacle_named(target_node),
			narrow_keepouts: excluded_zones.iter().map(|&zone| graph.zones.narrow[zone]).collect(),
			wide_keepouts: excluded_zones.iter().map(|&zone| graph.zones.wide[zone]).collect(),
			crossings: graph
				.boards
				.boards_of_wire(source_node, target_node)
				.into_iter()
				.map(|board| {
					let bounds = graph.boards.boards[board].bounds;
					let one_end_inside = is_inside_board(&bounds, source_anchor) != is_inside_board(&bounds, target_anchor);
					BoardCrossing {
						board,
						board_obstacle: graph.obstacle_of_board[board],
						bounds,
						free_crossings: u32::from(one_end_inside),
					}
				})
				.collect(),
		}
	}

	/// Whether a point is well inside one of the boards at this wire's ends.
	pub fn is_on_own_board(&self, point: Point) -> bool {
		self.crossings.iter().any(|crossing| is_inside_board(&crossing.bounds, point))
	}
}

fn is_inside_board(bounds: &Aabb, point: Point) -> bool {
	point.x > bounds.x + BOARD_INSET
		&& point.x < bounds.x + bounds.width - BOARD_INSET
		&& point.y > bounds.y + BOARD_INSET
		&& point.y < bounds.y + bounds.height - BOARD_INSET
}

/// A wire already routed, as the next one sees it, with its end points included.
#[derive(Clone, Debug, PartialEq)]
pub struct ExistingWire {
	pub points: Vec<Point>,
	pub is_manual: bool,
	/// Its ends are in the same pair of zones as those of the wire being routed.
	pub shares_zones: bool,
}

/// A straight stretch of an existing wire.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WireRun {
	/// The y of a horizontal run, the x of a vertical one.
	pub at: f64,
	pub low: f64,
	pub high: f64,
	pub is_manual: bool,
	pub shares_zones: bool,
	/// The wire carries on past this end of the run, rather than finishing at a port.
	pub continues_past_low: bool,
	pub continues_past_high: bool,
}

/// All the runs of existing wires, ordered by `at`, with -0 and 0 the same and ties in wire order.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WireRuns {
	pub horizontal: Vec<WireRun>,
	pub vertical: Vec<WireRun>,
}

impl WireRuns {
	/// Sloped segments and those too short to have a direction make no run.
	pub fn collect(wires: &[ExistingWire]) -> Self {
		let mut runs = Self::default();
		for wire in wires {
			let last = wire.points.len().saturating_sub(1);
			for (index, pair) in wire.points.windows(2).enumerate() {
				let (start, end) = (pair[0], pair[1]);
				let vertical = (start.x - end.x).abs() < SAME_COORDINATE;
				let horizontal = (start.y - end.y).abs() < SAME_COORDINATE;
				if vertical == horizontal {
					continue;
				}
				let (at, run_start, run_end) = if horizontal { (start.y, start.x, end.x) } else { (start.x, start.y, end.y) };
				let continues_before = index != 0;
				let continues_after = index + 1 < last;
				let start_is_low = run_start <= run_end;
				let run = WireRun {
					at,
					low: math_min(run_start, run_end),
					high: math_max(run_start, run_end),
					is_manual: wire.is_manual,
					shares_zones: wire.shares_zones,
					continues_past_low: if start_is_low { continues_before } else { continues_after },
					continues_past_high: if start_is_low { continues_after } else { continues_before },
				};
				if horizontal { runs.horizontal.push(run) } else { runs.vertical.push(run) }
			}
		}
		let by_at = |a: &WireRun, b: &WireRun| (a.at + 0.0).total_cmp(&(b.at + 0.0));
		runs.horizontal.sort_by(by_at);
		runs.vertical.sort_by(by_at);
		runs
	}
}

/// The index of the first run at or after `at`. A NaN either side counts as not before, so it stops the search early.
pub fn first_run_at_or_after(runs: &[WireRun], at: f64) -> usize {
	let (mut low, mut high) = (0, runs.len());
	while low < high {
		let middle = (low + high) / 2;
		if runs[middle].at < at {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	low
}

/// The value just before `low` and the value just after `high` in a sorted list, where there are such.
pub fn values_outside(sorted: &[f64], low: f64, high: f64) -> (Option<f64>, Option<f64>) {
	let first_inside = sorted.partition_point(|&value| value < low);
	let first_after = sorted.partition_point(|&value| value <= high);
	(first_inside.checked_sub(1).map(|index| sorted[index]), sorted.get(first_after).copied())
}

/// How many points in a polyline turn from level to not level, or back.
pub fn bend_count(points: &[Point]) -> u32 {
	let is_level = |a: &Point, b: &Point| (a.y - b.y).abs() < SAME_COORDINATE;
	points.windows(3).map(|triple| u32::from(is_level(&triple[0], &triple[1]) != is_level(&triple[1], &triple[2]))).sum()
}

/// Whether a point adds nothing to the line through its neighbours, which is to say it stays vertical or stays level.
fn is_straight_through(before: Point, point: Point, after: Point) -> bool {
	let near = |a: f64, b: f64| (a - b).abs() < SAME_COORDINATE;
	(near(before.x, point.x) && near(point.x, after.x)) || (near(before.y, point.y) && near(point.y, after.y))
}

fn is_same_place(a: Point, b: Point) -> bool {
	(a.x - b.x).abs() < SAME_COORDINATE && (a.y - b.y).abs() < SAME_COORDINATE
}

/// Repeats dropped, then points on a straight line, working back from the end.
pub fn without_repeats_or_straight_points(points: &[Point]) -> Vec<Point> {
	let mut path: Vec<Point> = Vec::with_capacity(points.len());
	for &point in points {
		if !path.last().is_some_and(|&last| is_same_place(last, point)) {
			path.push(point);
		}
	}
	for index in (2..path.len()).rev() {
		if is_straight_through(path[index - 2], path[index - 1], path[index]) {
			path.remove(index - 1);
		}
	}
	path
}

/// A candidate route cleaned up the way the search compares them: as `without_repeats_or_straight_points`, except that
/// it stops reading at eight points, and works back from the second to last rather than the last.
fn tidied_candidate(points: &[Point]) -> Vec<Point> {
	let mut path: Vec<Point> = Vec::with_capacity(MOST_CANDIDATE_POINTS);
	for &point in points {
		if path.last().is_some_and(|&last| is_same_place(last, point)) {
			continue;
		}
		if path.len() == MOST_CANDIDATE_POINTS {
			break;
		}
		path.push(point);
	}
	for index in (1..path.len().saturating_sub(1)).rev() {
		if is_straight_through(path[index - 1], path[index], path[index + 1]) {
			path.remove(index);
		}
	}
	path
}

/// The tracks between `low` and `high`, along with a track either side of every run of another wire, sorted and with
/// repeats removed. -0 comes out as 0.
pub fn tracks_in_window(tracks: &[f64], runs: &[WireRun], low: f64, high: f64) -> Vec<f64> {
	let in_window = |track: &f64| *track >= low && high >= *track;
	let beside_runs = runs.iter().flat_map(|run| [run.at - OFFSET_FROM_RUN, run.at + OFFSET_FROM_RUN]);
	let mut window: Vec<f64> = tracks.iter().copied().chain(beside_runs).filter(in_window).map(|track| track + 0.0).collect();
	window.sort_by(f64::total_cmp);
	window.dedup();
	window
}

/// Adds a track to a list that starts with `sorted_len` sorted values, unless it's already there.
pub fn add_track(tracks: &mut Vec<f64>, sorted_len: usize, track: f64) {
	let key = |value: f64| value + 0.0;
	let is_known = tracks[..sorted_len].binary_search_by(|&value| compare_tracks(key(value), key(track))).is_ok()
		|| tracks[sorted_len..].iter().any(|&value| value == track || (value.is_nan() && track.is_nan()));
	if !is_known {
		tracks.push(track);
	}
}

fn compare_tracks(a: f64, b: f64) -> Ordering {
	a.total_cmp(&b)
}

/// A long list thinned down to the 48 values nearest `anchor`, and any that are `pinned`, in their original order.
/// A list of 48 or fewer comes back as it is. Otherwise -0 comes out as 0. Distance ties keep the earlier value.
pub fn nearest_tracks(tracks: &[f64], anchor: f64, pinned: Option<&NumberSet>) -> Vec<f64> {
	if tracks.len() <= MOST_NEAREST_TRACKS {
		return tracks.to_vec();
	}
	let distance: Vec<f64> = tracks.iter().map(|track| (track - anchor).abs()).collect();
	let mut by_distance: Vec<usize> = (0..tracks.len()).collect();
	by_distance.select_nth_unstable_by(MOST_NEAREST_TRACKS - 1, |&a, &b| distance[a].total_cmp(&distance[b]).then(a.cmp(&b)));
	let mut is_nearest = vec![false; tracks.len()];
	for &index in &by_distance[..MOST_NEAREST_TRACKS] {
		is_nearest[index] = true;
	}
	tracks
		.iter()
		.enumerate()
		.filter(|&(index, &track)| is_nearest[index] || pinned.is_some_and(|set| set.contains(&NumberKey::from(track))))
		.map(|(_, track)| track + 0.0)
		.collect()
}

/// One straight stretch of a candidate, for the per-segment cost to judge.
#[derive(Clone, Copy, Debug)]
pub struct SegmentQuery<'a, 'graph> {
	pub context: &'a WireContext<'graph>,
	pub start: Point,
	pub end: Point,
	pub index: usize,
	pub count: usize,
	pub budget: &'a CostBudget,
}

/// Adds a segment's cost to the running total, and says whether that took the candidate over budget.
pub trait SegmentCost {
	fn add_cost(&mut self, running_total: &mut f64, segment: &SegmentQuery) -> bool;
}

impl<F: FnMut(&mut f64, &SegmentQuery) -> bool> SegmentCost for F {
	fn add_cost(&mut self, running_total: &mut f64, segment: &SegmentQuery) -> bool {
		self(running_total, segment)
	}
}

/// What a complete route costs, or nothing as soon as it's over budget.
///
/// `bends` go in at 200 each. Each segment of length 1 or more adds its length and whatever `segment_cost` says, then
/// board crossings past the free ones. After that a bend landing on a run of another wire costs extra, once per run,
/// which is how wires avoid sharing corners. Only the first two of the wire's boards are counted, and there are never
/// more.
pub fn route_cost(
	points: &[Point],
	context: &WireContext,
	bends: u32,
	budget: &CostBudget,
	runs: Option<&WireRuns>,
	segment_cost: &mut impl SegmentCost,
) -> Option<f64> {
	let mut total = f64::from(bends) * BEND_COST;
	let mut crossings_used = [0u32; 2];
	for (index, pair) in points.windows(2).enumerate() {
		let (start, end) = (pair[0], pair[1]);
		let length = (end.x - start.x).abs() + (end.y - start.y).abs();
		if length < 1.0 {
			continue;
		}
		total += length;
		let segment = SegmentQuery { context, start, end, index, count: points.len(), budget };
		if segment_cost.add_cost(&mut total, &segment) {
			return None;
		}
		for (crossing, used) in context.crossings.iter().zip(&mut crossings_used) {
			let crossed = times_crossing_board(&crossing.bounds, start, end);
			if crossed == 0 {
				continue;
			}
			let used_before = *used;
			*used += crossed;
			let excused = crossing.free_crossings.min(*used) - crossing.free_crossings.min(used_before);
			total += f64::from(crossed - excused) * BOARD_CROSSING_COST;
			if budget.is_exceeded_by(total) {
				return None;
			}
		}
	}

	let Some(runs) = runs else { return Some(total) };
	if points.len() < 3 {
		return Some(total);
	}
	for &point in &points[1..points.len() - 1] {
		let surcharge = if context.is_on_own_board(point) { BEND_ON_WIRE_COST_ON_BOARD } else { BEND_ON_WIRE_COST };
		for (nearby, across, along) in [(&runs.horizontal, point.y, point.x), (&runs.vertical, point.x, point.y)] {
			for run in nearby[first_run_at_or_after(nearby, across - BEND_ON_WIRE_REACH)..].iter().take_while(|run| !(run.at >= across + BEND_ON_WIRE_REACH)) {
				if (across - run.at).abs() < BEND_ON_WIRE_REACH && along > run.low - BEND_ON_WIRE_OVERHANG && along < run.high + BEND_ON_WIRE_OVERHANG {
					total += surcharge;
					if budget.is_exceeded_by(total) {
						return None;
					}
				}
			}
		}
	}
	Some(total)
}

/// How many times a segment goes through a board's edge: once if one end is inside, none if both are, and twice if it
/// passes right through.
fn times_crossing_board(bounds: &Aabb, start: Point, end: Point) -> u32 {
	let start_inside = is_inside_board(bounds, start);
	let end_inside = is_inside_board(bounds, end);
	if start_inside || end_inside {
		return u32::from(start_inside != end_inside);
	}
	let (right, bottom) = (bounds.x + bounds.width, bounds.y + bounds.height);
	let passes_through = if (start.y - end.y).abs() < SAME_COORDINATE {
		let (low, high) = (math_min(start.x, end.x), math_max(start.x, end.x));
		start.y < bottom - BOARD_INSET && start.y > bounds.y + BOARD_INSET && low < bounds.x + BOARD_INSET && high > right - BOARD_INSET
	} else {
		let (low, high) = (math_min(start.y, end.y), math_max(start.y, end.y));
		start.x < right - BOARD_INSET && start.x > bounds.x + BOARD_INSET && low < bounds.y + BOARD_INSET && high > bottom - BOARD_INSET
	};
	if passes_through { 2 } else { 0 }
}

/// The search's state as it tries candidates: the two ends, the ways a route may not leave and arrive, and the best
/// so far.
#[derive(Clone, Debug)]
pub struct CandidateSearch<'a, 'graph> {
	pub context: &'a WireContext<'graph>,
	pub runs: Option<&'a WireRuns>,
	pub start: Point,
	pub end: Point,
	/// A route starting this way, in signs of x and y, is rejected. It would run back into the source.
	pub forbidden_first_step: Point,
	pub forbidden_last_step: Point,
	/// The inner points of the best route.
	pub best: Option<Vec<Point>>,
	/// What to beat. This starts out as a limit: nothing costing more is accepted even if nothing has been found.
	pub best_cost: f64,
	pub best_rank: u32,
}

impl CandidateSearch<'_, '_> {
	/// Tries the route with these inner points. `base_cost` is added on top and `rank` decides between equal totals,
	/// the lower winning, with the earlier candidate winning if ranks are equal too.
	///
	/// Length and bends alone are checked against the best first, which is what keeps the search fast.
	pub fn try_candidate(&mut self, inner_points: &[Point], base_cost: f64, rank: u32, segment_cost: &mut impl SegmentCost) {
		let inner = tidied_candidate(inner_points);
		let step = |from: Point, to: Point| (math_sign(to.x - from.x), math_sign(to.y - from.y));
		let is_step = |(x, y): (f64, f64), forbidden: Point| x == forbidden.x && y == forbidden.y;
		match inner.len() {
			0 => return,
			1 => {}
			len => {
				if is_step(step(inner[0], inner[1]), self.forbidden_first_step) || is_step(step(inner[len - 2], inner[len - 1]), self.forbidden_last_step) {
					return;
				}
			}
		}
		assert!(inner.len() <= MOST_INNER_POINTS, "a route shape has more points than its array holds");

		let mut with_ends = Vec::with_capacity(inner.len() + 2);
		with_ends.push(self.start);
		with_ends.extend_from_slice(&inner);
		with_ends.push(self.end);
		let route = tidied_candidate(&with_ends);

		let bends = bend_count(&route);
		let length: f64 = route
			.windows(2)
			.map(|pair| (pair[1].x - pair[0].x).abs() + (pair[1].y - pair[0].y).abs())
			.filter(|length| !(*length < 1.0))
			.fold(f64::from(bends) * BEND_COST, |total, length| total + length);
		if !self.would_win(base_cost + length, rank) {
			return;
		}

		let budget = CostBudget { spent: base_cost, limit: self.best_cost };
		let Some(cost) = route_cost(&route, self.context, bends, &budget, self.runs, segment_cost) else { return };
		let total = base_cost + cost;
		if self.would_win(total, rank) {
			self.best = Some(inner);
			self.best_cost = total;
			self.best_rank = rank;
		}
	}

	fn would_win(&self, total: f64, rank: u32) -> bool {
		total < self.best_cost || (total == self.best_cost && self.best.is_some() && rank < self.best_rank)
	}
}

/// What the search and the per-segment cost need to know about a wire, beyond the graph.
#[derive(Clone, Debug)]
pub struct RouteRequest {
	/// Coordinates the search centres on instead of halfway between the stubs. They also stay among the thinned tracks.
	pub pinned_x: Option<f64>,
	pub pinned_y: Option<f64>,
	/// The runs of the wires already routed, if there are any.
	pub runs: Option<WireRuns>,
	pub source_anchor: Point,
	pub target_anchor: Point,
	/// Where a wire can first turn after leaving a port.
	pub source_stub: Point,
	pub target_stub: Point,
	/// The way out of each port.
	pub source_normal: Point,
	pub target_normal: Point,
	pub source_node: String,
	pub target_node: String,
	/// The vertical runs of all other wires, kept only on a diagram with boards. They decide if a seam is taken.
	pub vertical_runs_near_seams: Vec<WireRun>,
}

/// The cheapest route found: its cost, and its points between the two ports.
#[derive(Clone, Debug, PartialEq)]
pub struct FoundRoute {
	pub cost: f64,
	pub inner: Vec<Point>,
}

/// Finds the cheapest route costing no more than `limit`, if there is one.
///
/// Shapes are tried in a fixed order, and ranks only count on equal totals. When both ends leave along an axis, the shapes are visited cheapest bound first so that most of
/// them can be skipped. That only changes what gets costed, since the bound never exceeds a route's real cost.
pub fn search_route(graph: &RoutingGraph, request: &RouteRequest, limit: f64) -> Option<FoundRoute> {
	let context = WireContext::new(graph, &request.source_node, &request.target_node, request.source_anchor, request.target_anchor);
	let tracks = SearchTracks::gather(graph, &context, request);
	let mut charges = SegmentCharges { request };
	let mut search = CandidateSearch {
		context: &context,
		runs: request.runs.as_ref(),
		start: request.source_anchor,
		end: request.target_anchor,
		forbidden_first_step: Point { x: -request.source_normal.x, y: -request.source_normal.y },
		forbidden_last_step: request.target_normal,
		best: None,
		best_cost: limit,
		best_rank: u32::MAX,
	};

	let (source, target) = (request.source_stub, request.target_stub);
	if (source.x - target.x).abs() < SAME_COORDINATE || (source.y - target.y).abs() < SAME_COORDINATE {
		search.try_candidate(&[source, target], 0.0, 0, &mut charges);
	}
	match StraightExits::new(request, tracks.middle) {
		Some(exits) => {
			try_one_track_routes_by_bound(&exits, &tracks, &mut search, &mut charges);
			try_two_track_routes_by_bound(&exits, &tracks, &mut search, &mut charges);
		}
		None => try_every_route(request, &tracks, &mut search, &mut charges),
	}
	let CandidateSearch { best, best_cost, .. } = search;
	best.map(|inner| FoundRoute { cost: best_cost, inner })
}

fn track_cost(track: f64, middle: f64) -> f64 {
	(track - middle).abs() * TRACK_DISTANCE_COST
}

fn level_route(source: Point, target: Point, y: f64) -> [Point; 4] {
	[source, Point { x: source.x, y }, Point { x: target.x, y }, target]
}

fn upright_route(source: Point, target: Point, x: f64) -> [Point; 4] {
	[source, Point { x, y: source.y }, Point { x, y: target.y }, target]
}

/// The two routes using both a vertical and a horizontal track: along `x` first, and along `y` first.
fn two_track_routes(source: Point, target: Point, x: f64, y: f64) -> [[Point; 5]; 2] {
	[
		[source, Point { x, y: source.y }, Point { x, y }, Point { x: target.x, y }, target],
		[source, Point { x: source.x, y }, Point { x, y }, Point { x, y: target.y }, target],
	]
}

/// A two-track route's rank, for the pair of tracks it uses. The route along `x` first is 1 higher than `base`.
fn two_track_rank_base(tracks: &SearchTracks, x_index: usize, y_index: usize) -> u32 {
	(tracks.ys.len() + tracks.xs.len() + (tracks.thinned_ys.len() * x_index + y_index) * 2) as u32
}

/// The fallback when a port doesn't leave along an axis, or something isn't finite: every shape, with nothing skipped.
fn try_every_route(request: &RouteRequest, tracks: &SearchTracks, search: &mut CandidateSearch, charges: &mut SegmentCharges) {
	let (source, target) = (request.source_stub, request.target_stub);
	for (index, &y) in tracks.ys.iter().enumerate() {
		search.try_candidate(&level_route(source, target, y), track_cost(y, tracks.middle.y), index as u32 + 1, charges);
	}
	for (index, &x) in tracks.xs.iter().enumerate() {
		search.try_candidate(&upright_route(source, target, x), track_cost(x, tracks.middle.x), (index + tracks.ys.len()) as u32 + 1, charges);
	}
	for x_index in 0..tracks.thinned_xs.len() {
		for y_index in 0..tracks.thinned_ys.len() {
			try_two_track_routes(request, tracks, x_index, y_index, search, charges);
		}
	}
}

fn try_two_track_routes(request: &RouteRequest, tracks: &SearchTracks, x_index: usize, y_index: usize, search: &mut CandidateSearch, charges: &mut SegmentCharges) {
	let (x, y) = (tracks.thinned_xs[x_index], tracks.thinned_ys[y_index]);
	let base_cost = ((x - tracks.middle.x).abs() + (y - tracks.middle.y).abs()) * TRACK_DISTANCE_COST;
	let rank = two_track_rank_base(tracks, x_index, y_index);
	let [along_x_first, along_y_first] = two_track_routes(request.source_stub, request.target_stub, x, y);
	search.try_candidate(&along_x_first, base_cost, rank + 1, charges);
	search.try_candidate(&along_y_first, base_cost, rank + 2, charges);
}

/// Both ports leaving along an axis, by a stub of at least 1, with everything finite. Only then can a route's cost be
/// bounded from its tracks alone.
struct StraightExits<'a> {
	request: &'a RouteRequest,
	stubs_length: f64,
	source_exits_level: bool,
	target_exits_level: bool,
}

impl<'a> StraightExits<'a> {
	fn new(request: &'a RouteRequest, middle: Point) -> Option<Self> {
		let is_axis = |normal: Point| (normal.x.abs() == 1.0 && normal.y == 0.0) || (normal.x == 0.0 && normal.y.abs() == 1.0);
		let (source_normal, target_normal) = (request.source_normal, request.target_normal);
		if !is_axis(source_normal) || !is_axis(target_normal) {
			return None;
		}
		let all_finite = [request.source_stub, request.target_stub, request.source_anchor, request.target_anchor, middle].iter().all(|point| point.x.is_finite() && point.y.is_finite());
		if !all_finite {
			return None;
		}
		let stub_length = |stub: Point, anchor: Point, normal: Point| {
			let (x, y) = (stub.x - anchor.x, stub.y - anchor.y);
			let across = if normal.x == 0.0 { x } else { y };
			let along = normal.x * x + normal.y * y;
			(across == 0.0 && along >= 1.0).then_some(along)
		};
		let source_length = stub_length(request.source_stub, request.source_anchor, source_normal)?;
		let target_length = stub_length(request.target_stub, request.target_anchor, target_normal)?;
		Some(Self {
			request,
			stubs_length: source_length + target_length,
			source_exits_level: source_normal.y == 0.0,
			target_exits_level: target_normal.y == 0.0,
		})
	}

	/// Whether a horizontal track at `y` would make the wire double back on either of its stubs.
	fn level_track_doubles_back(&self, y: f64) -> bool {
		let RouteRequest { source_stub, target_stub, source_normal, target_normal, .. } = *self.request;
		(!self.source_exits_level && -source_normal.y == math_sign(y - source_stub.y)) || (!self.target_exits_level && target_normal.y == math_sign(target_stub.y - y))
	}

	/// Whether a vertical track at `x` would make the wire double back on either of its stubs.
	fn upright_track_doubles_back(&self, x: f64) -> bool {
		let RouteRequest { source_stub, target_stub, source_normal, target_normal, .. } = *self.request;
		(self.source_exits_level && -source_normal.x == math_sign(x - source_stub.x)) || (self.target_exits_level && target_normal.x == math_sign(target_stub.x - x))
	}
}

/// A lower bound on a route, with the index of the track it would use.
type BoundedTrack = (f64, usize);

fn sort_by_bound(tracks: &mut [BoundedTrack]) {
	tracks.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
}

/// Routes over one track, visited by ascending bound with ties going to the horizontal ones, until the best can't be beaten.
/// A track too close to a stub for its bound to hold is tried at once. One that doubles back is never tried.
fn try_one_track_routes_by_bound(exits: &StraightExits, tracks: &SearchTracks, search: &mut CandidateSearch, charges: &mut SegmentCharges) {
	let (source, target) = (exits.request.source_stub, exits.request.target_stub);
	let (span_x, span_y) = ((target.x - source.x).abs(), (target.y - source.y).abs());
	let y_count = tracks.ys.len();

	let mut level_tracks: Vec<BoundedTrack> = Vec::new();
	for (index, &y) in tracks.ys.iter().enumerate() {
		let (from_source, from_target) = ((y - source.y).abs(), (y - target.y).abs());
		if span_x >= 1.0 && y.is_finite() && from_source >= 1.0 && from_target >= 1.0 {
			if !exits.level_track_doubles_back(y) {
				level_tracks.push((from_source + from_target + track_cost(y, tracks.middle.y), index));
			}
		} else {
			search.try_candidate(&level_route(source, target, y), track_cost(y, tracks.middle.y), index as u32 + 1, charges);
		}
	}
	let mut upright_tracks: Vec<BoundedTrack> = Vec::new();
	for (index, &x) in tracks.xs.iter().enumerate() {
		let (from_source, from_target) = ((x - source.x).abs(), (x - target.x).abs());
		if span_y >= 1.0 && x.is_finite() && from_source >= 1.0 && from_target >= 1.0 {
			if !exits.upright_track_doubles_back(x) {
				upright_tracks.push((from_source + from_target + track_cost(x, tracks.middle.x), index));
			}
		} else {
			search.try_candidate(&upright_route(source, target, x), track_cost(x, tracks.middle.x), (index + y_count) as u32 + 1, charges);
		}
	}
	sort_by_bound(&mut level_tracks);
	sort_by_bound(&mut upright_tracks);

	// A stub that doesn't run along the track's direction adds a bend at each end.
	let (source_level, target_level) = (u32::from(exits.source_exits_level), u32::from(exits.target_exits_level));
	let level_base = span_x + (exits.stubs_length + f64::from((target_level + source_level + 2) * 200));
	let upright_base = span_y + (exits.stubs_length + f64::from(((target_level ^ 1) + (source_level ^ 3)) * 200));
	let (mut next_level, mut next_upright) = (0, 0);
	loop {
		let level = level_tracks.get(next_level).map(|&(bound, index)| (level_base + bound, index));
		let upright = upright_tracks.get(next_upright).map(|&(bound, index)| (upright_base + bound, index));
		let (bound, index, is_level) = match (level, upright) {
			(Some((level_bound, index)), Some((upright_bound, _))) if level_bound <= upright_bound => (level_bound, index, true),
			(Some((level_bound, index)), None) => (level_bound, index, true),
			(_, Some((upright_bound, index))) => (upright_bound, index, false),
			(None, None) => break,
		};
		if is_over_limit(bound, search.best_cost) {
			break;
		}
		if is_level {
			let y = tracks.ys[index];
			search.try_candidate(&level_route(source, target, y), track_cost(y, tracks.middle.y), index as u32 + 1, charges);
			next_level += 1;
		} else {
			let x = tracks.xs[index];
			search.try_candidate(&upright_route(source, target, x), track_cost(x, tracks.middle.x), (index + y_count) as u32 + 1, charges);
			next_upright += 1;
		}
	}
}

/// The thinned tracks with what the two-track bounds need of them.
struct ThinnedTracks {
	/// Far enough from both stubs to have a bound.
	usable_x: Vec<bool>,
	usable_y: Vec<bool>,
	bound_x: Vec<f64>,
	bound_y: Vec<f64>,
}

impl ThinnedTracks {
	fn new(exits: &StraightExits, tracks: &SearchTracks) -> Self {
		let (source, target) = (exits.request.source_stub, exits.request.target_stub);
		let usable = |track: f64, from: f64, to: f64| track.is_finite() && (track - from).abs() >= 1.0 && (track - to).abs() >= 1.0;
		let bound = |track: f64, from: f64, to: f64, middle: f64| (track - from).abs() + (track - to).abs() + track_cost(track, middle);
		Self {
			usable_x: tracks.thinned_xs.iter().map(|&x| usable(x, source.x, target.x)).collect(),
			usable_y: tracks.thinned_ys.iter().map(|&y| usable(y, source.y, target.y)).collect(),
			bound_x: tracks.thinned_xs.iter().map(|&x| bound(x, source.x, target.x, tracks.middle.x)).collect(),
			bound_y: tracks.thinned_ys.iter().map(|&y| bound(y, source.y, target.y, tracks.middle.y)).collect(),
		}
	}
}

/// What's known of a two-track shape before choosing its tracks: the cost of any stubs that stay separate from the
/// route's runs, and each track's bound with the cost of its outer segment, cheapest first.
struct OrderedTracks {
	base: f64,
	xs: Vec<BoundedTrack>,
	ys: Vec<BoundedTrack>,
}

fn order_two_track_shape(
	exits: &StraightExits,
	tracks: &SearchTracks,
	thinned: &ThinnedTracks,
	along_x_first: bool,
	search: &CandidateSearch,
	charges: &mut SegmentCharges,
) -> OrderedTracks {
	let RouteRequest { source_anchor, target_anchor, source_stub, target_stub, source_normal, target_normal, .. } = *exits.request;
	let (source_level, target_level) = (exits.source_exits_level, exits.target_exits_level);
	// A stub in line with the run after it is one segment with that run.
	let source_stub_separate = along_x_first != source_level;
	let target_stub_separate = along_x_first == target_level;
	let first_point = if source_stub_separate { source_stub } else { source_anchor };
	let last_point = if target_stub_separate { target_stub } else { target_anchor };
	let first_run = usize::from(source_stub_separate);
	let last_run = 3 + first_run;
	let count = last_run + 2 + usize::from(target_stub_separate);

	let mut segment = |start: Point, end: Point, index: usize| {
		let mut cost = 0.0;
		let query = SegmentQuery { context: search.context, start, end, index, count, budget: &CostBudget::UNLIMITED };
		charges.add_cost(&mut cost, &query);
		cost
	};

	let bends = (if source_stub_separate { 4 } else { 3 }) + u32::from(target_stub_separate);
	let mut base = exits.stubs_length + f64::from(bends * 200);
	if source_stub_separate {
		base = segment(source_anchor, source_stub, 0) + base;
	}
	if target_stub_separate {
		base = segment(target_stub, target_anchor, count - 2) + base;
	}

	let x_is_usable = |index: usize| {
		let x = tracks.thinned_xs[index];
		thinned.usable_x[index]
			&& if along_x_first {
				!source_level || -source_normal.x != math_sign(x - source_stub.x)
			} else {
				!target_level || target_normal.x != math_sign(target_stub.x - x)
			}
	};
	let y_is_usable = |index: usize| {
		let y = tracks.thinned_ys[index];
		thinned.usable_y[index]
			&& if along_x_first {
				target_level || target_normal.y != math_sign(target_stub.y - y)
			} else {
				source_level || -source_normal.y != math_sign(y - source_stub.y)
			}
	};
	let least_x = (0..tracks.thinned_xs.len()).filter(|&index| x_is_usable(index)).fold(f64::INFINITY, |least, index| math_min(least, thinned.bound_x[index]));
	let least_y = (0..tracks.thinned_ys.len()).filter(|&index| y_is_usable(index)).fold(f64::INFINITY, |least, index| math_min(least, thinned.bound_y[index]));

	let mut xs: Vec<BoundedTrack> = (0..tracks.thinned_xs.len())
		.filter(|&index| x_is_usable(index) && !is_over_limit(base + thinned.bound_x[index] + least_y, search.best_cost))
		.map(|index| {
			let x = tracks.thinned_xs[index];
			let outer = if along_x_first {
				segment(first_point, Point { x, y: source_stub.y }, first_run)
			} else {
				segment(Point { x, y: target_stub.y }, last_point, last_run)
			};
			(thinned.bound_x[index] + outer, index)
		})
		.collect();
	let mut ys: Vec<BoundedTrack> = (0..tracks.thinned_ys.len())
		.filter(|&index| y_is_usable(index) && !is_over_limit(base + least_x + thinned.bound_y[index], search.best_cost))
		.map(|index| {
			let y = tracks.thinned_ys[index];
			let outer = if along_x_first {
				segment(Point { x: target_stub.x, y }, last_point, last_run)
			} else {
				segment(first_point, Point { x: source_stub.x, y }, first_run)
			};
			(thinned.bound_y[index] + outer, index)
		})
		.collect();
	sort_by_bound(&mut xs);
	sort_by_bound(&mut ys);
	OrderedTracks { base, xs, ys }
}

fn try_two_track_routes_by_bound(exits: &StraightExits, tracks: &SearchTracks, search: &mut CandidateSearch, charges: &mut SegmentCharges) {
	let thinned = ThinnedTracks::new(exits, tracks);
	let (source, target) = (exits.request.source_stub, exits.request.target_stub);

	for along_x_first in [true, false] {
		let ordered = order_two_track_shape(exits, tracks, &thinned, along_x_first, search, charges);
		let Some(&(cheapest_y, _)) = ordered.ys.first() else { continue };
		for &(x_bound, x_index) in &ordered.xs {
			let so_far = ordered.base + x_bound;
			if is_over_limit(cheapest_y + so_far, search.best_cost) {
				break;
			}
			for &(y_bound, y_index) in &ordered.ys {
				if is_over_limit(so_far + y_bound, search.best_cost) {
					break;
				}
				let (x, y) = (tracks.thinned_xs[x_index], tracks.thinned_ys[y_index]);
				let base_cost = ((x - tracks.middle.x).abs() + (y - tracks.middle.y).abs()) * TRACK_DISTANCE_COST;
				let rank = two_track_rank_base(tracks, x_index, y_index);
				let [route_x_first, route_y_first] = two_track_routes(source, target, x, y);
				if along_x_first {
					search.try_candidate(&route_x_first, base_cost, rank + 1, charges);
				} else {
					search.try_candidate(&route_y_first, base_cost, rank + 2, charges);
				}
			}
		}
	}

	// Tracks with no bound, too close to a stub, still get tried, in both shapes.
	for (x_index, _) in thinned.usable_x.iter().enumerate().filter(|(_, usable)| !**usable) {
		for y_index in 0..tracks.thinned_ys.len() {
			try_two_track_routes(exits.request, tracks, x_index, y_index, search, charges);
		}
	}
	for (x_index, _) in thinned.usable_x.iter().enumerate().filter(|(_, usable)| **usable) {
		for (y_index, _) in thinned.usable_y.iter().enumerate().filter(|(_, usable)| !**usable) {
			try_two_track_routes(exits.request, tracks, x_index, y_index, search, charges);
		}
	}
}

/// The tracks a search may use.
struct SearchTracks {
	xs: Vec<f64>,
	ys: Vec<f64>,
	/// The tracks that two-track routes choose from, which `xs` and `ys` thinned to those near the middle.
	thinned_xs: Vec<f64>,
	thinned_ys: Vec<f64>,
	middle: Point,
}

/// The tracks while they're being gathered. A lane is a track that must survive the thinning.
struct TrackGathering {
	min_x: f64,
	max_x: f64,
	min_y: f64,
	max_y: f64,
	xs: Vec<f64>,
	ys: Vec<f64>,
	sorted_xs: usize,
	sorted_ys: usize,
	lanes_x: NumberSet,
	lanes_y: NumberSet,
}

impl TrackGathering {
	fn add_x(&mut self, x: f64) {
		add_track(&mut self.xs, self.sorted_xs, x);
	}

	fn add_y(&mut self, y: f64) {
		add_track(&mut self.ys, self.sorted_ys, y);
	}

	fn add_lane_x(&mut self, x: f64) {
		self.add_x(x);
		self.lanes_x.insert(x.into());
	}

	fn add_lane_y(&mut self, y: f64) {
		self.add_y(y);
		self.lanes_y.insert(y.into());
	}

	/// Adds a lane if it's in the search window and strictly inside the board.
	fn add_lane_x_on_board(&mut self, x: f64, bounds: &Aabb) {
		if x >= self.min_x && x <= self.max_x && x > bounds.x && x < bounds.x + bounds.width {
			self.add_lane_x(x);
		}
	}

	fn add_lane_y_on_board(&mut self, y: f64, bounds: &Aabb) {
		if y >= self.min_y && y <= self.max_y && y > bounds.y && y < bounds.y + bounds.height {
			self.add_lane_y(y);
		}
	}

	/// Lanes along a box's four edges, each moved out by `margin`, where they fall on the board.
	fn add_lanes_around(&mut self, rect: &Aabb, margin: f64, bounds: &Aabb) {
		self.add_lane_x_on_board(rect.x - margin, bounds);
		self.add_lane_x_on_board(margin + (rect.x + rect.width), bounds);
		self.add_lane_y_on_board(rect.y - margin, bounds);
		self.add_lane_y_on_board(margin + (rect.y + rect.height), bounds);
	}

	/// Lanes either side of an obstacle or keepout near the stubs.
	fn add_board_lanes(&mut self, graph: &RoutingGraph, context: &WireContext, crossing: &BoardCrossing, runs: (&[WireRun], &[WireRun])) {
		let bounds = crossing.bounds;
		self.add_lanes_around(&bounds, -BOARD_LANE_INSET, &bounds);
		let attached = || graph.obstacles.iter().enumerate().filter(|&(obstacle, _)| is_attached_to(graph, crossing, obstacle));
		for (_, rect) in attached() {
			self.add_lanes_around(rect, BOARD_LANE_INSET, &bounds);
		}
		if let Some(seam) = context.seam {
			self.add_lane_x_on_board(seam, &bounds);
		}

		let grid = graph.grid;
		let rails = &graph.boards.boards[crossing.board].rails;
		for (index, rail) in rails.iter().enumerate() {
			let starts_row = index == 0 || (rails[index - 1].y - rail.y).abs() >= SAME_COORDINATE;
			if starts_row {
				self.add_lane_x_on_board(grid * ((rail.x_start - BOARD_LANE_INSET) / grid).floor(), &bounds);
			}
			match rails.get(index + 1).filter(|next| (next.y - rail.y).abs() < SAME_COORDINATE) {
				Some(next) => {
					let between = round_to_grid((rail.x_end + next.x_start) * 0.5, grid);
					if rail.x_end <= between - BOARD_LANE_INSET && between + BOARD_LANE_INSET <= next.x_start {
						self.add_lane_x_on_board(between, &bounds);
					}
				}
				None => self.add_lane_x_on_board(grid * ((rail.x_end + BOARD_LANE_INSET) / grid).ceil(), &bounds),
			}
		}

		if crossing.free_crossings == 0 {
			for (obstacle, rect) in attached() {
				self.add_lanes_between_ports(graph, obstacle, rect, &bounds);
			}
		}

		let (horizontal, vertical) = runs;
		for run in vertical {
			if run.at > bounds.x && run.at < bounds.x + bounds.width && !(bounds.y > run.high) && !(run.low > bounds.y + bounds.height) {
				self.add_lane_x_on_board(run.at - BESIDE_RUN_ON_BOARD, &bounds);
				self.add_lane_x_on_board(run.at + BESIDE_RUN_ON_BOARD, &bounds);
			}
		}
		for run in horizontal {
			if run.at > bounds.y && run.at < bounds.y + bounds.height && !(bounds.x > run.high) && !(run.low > bounds.x + bounds.width) {
				self.add_lane_y_on_board(run.at - BESIDE_RUN_ON_BOARD, &bounds);
				self.add_lane_y_on_board(run.at + BESIDE_RUN_ON_BOARD, &bounds);
			}
		}
	}

	/// One lane in each gap between a device's edges and port columns: the grid line nearest the gap's middle.
	fn add_lanes_between_ports(&mut self, graph: &RoutingGraph, obstacle: usize, rect: &Aabb, bounds: &Aabb) {
		let grid = graph.grid;
		let mut columns = vec![(rect.x, 0.0), (rect.x + rect.width, 0.0)];
		columns.extend(graph.ports_by_x.iter().filter(|port| port.obstacle == obstacle).map(|port| (port.x, PORT_COLUMN_HALF_WIDTH)));
		columns.sort_by(|a, b| a.0.total_cmp(&b.0));
		for pair in columns.windows(2) {
			let (low, high) = (pair[0].0 + pair[0].1, pair[1].0 - pair[1].1);
			let middle = (pair[0].0 + pair[1].0) * 0.5;
			let lines = ((low / grid).floor() as i64)..=((high / grid).ceil() as i64);
			let nearest = lines
				.map(|line| grid * line as f64)
				.filter(|&line| line > low && line < high)
				.min_by(|a, b| (a - middle).abs().total_cmp(&(b - middle).abs()));
			if let Some(line) = nearest {
				self.add_lane_x_on_board(line, bounds);
			}
		}
	}
}

/// Whether an obstacle sits on this board, apart from being the board.
fn is_attached_to(graph: &RoutingGraph, crossing: &BoardCrossing, obstacle: usize) -> bool {
	graph.board_of_obstacle.get(obstacle).is_some_and(|&board| board == Some(crossing.board)) && crossing.board_obstacle != Some(obstacle)
}

impl SearchTracks {
	fn gather(graph: &RoutingGraph, context: &WireContext, request: &RouteRequest) -> Self {
		let (source, target) = (request.source_stub, request.target_stub);
		let end_boxes: Vec<&Aabb> = [context.source_obstacle, context.target_obstacle].into_iter().flatten().filter_map(|obstacle| graph.padded_obstacles.get(obstacle)).collect();

		let mut min_x = math_min(source.x, target.x);
		let mut max_x = math_max(source.x, target.x);
		let mut min_y = math_min(source.y, target.y);
		let mut max_y = math_max(source.y, target.y);
		for rect in &end_boxes {
			min_x = math_min(math_min(min_x, rect.x), rect.x + rect.width);
			max_x = math_max(math_max(max_x, rect.x), rect.x + rect.width);
			min_y = math_min(math_min(min_y, rect.y), rect.y + rect.height);
			max_y = math_max(math_max(max_y, rect.y), rect.y + rect.height);
		}
		min_x += -SEARCH_MARGIN;
		max_x += SEARCH_MARGIN;
		min_y += -SEARCH_MARGIN;
		max_y += SEARCH_MARGIN;
		for crossing in &context.crossings {
			let bounds = crossing.bounds;
			min_x = math_min(min_x, bounds.x);
			max_x = math_max(max_x, bounds.x + bounds.width);
			min_y = math_min(min_y, bounds.y);
			max_y = math_max(max_y, bounds.y + bounds.height);
		}

		let (horizontal, vertical): (&[WireRun], &[WireRun]) = match &request.runs {
			Some(runs) => (&runs.horizontal, &runs.vertical),
			None => (&[], &[]),
		};
		let xs = tracks_in_window(&graph.xs, vertical, min_x, max_x);
		let ys = tracks_in_window(&graph.ys, horizontal, min_y, max_y);
		let mut gathering = TrackGathering {
			min_x,
			max_x,
			min_y,
			max_y,
			sorted_xs: xs.len(),
			sorted_ys: ys.len(),
			xs,
			ys,
			lanes_x: NumberSet::default(),
			lanes_y: NumberSet::default(),
		};

		// The box the two stubs make, which is what counts as near them.
		let (stubs_low_x, stubs_high_x) = (math_min(source.x, target.x), math_max(source.x, target.x));
		let (stubs_low_y, stubs_high_y) = (math_min(source.y, target.y), math_max(source.y, target.y));
		let is_near_stubs = |rect: &Aabb| !(rect.x > stubs_high_x || rect.x + rect.width < stubs_low_x || rect.y > stubs_high_y || rect.y + rect.height < stubs_low_y);

		// Stubs that run into a padded box, which the wire will need a way around.
		let mut x_gaps: Vec<(f64, f64)> = Vec::new();
		let mut y_gaps: Vec<(f64, f64)> = Vec::new();
		let exits = [(request.source_anchor, source, request.source_normal), (request.target_anchor, target, request.target_normal)];
		for (index, rect) in graph.padded_obstacles.iter().enumerate() {
			if !is_near_stubs(rect) {
				continue;
			}
			gathering.add_x(rect.x);
			gathering.add_x(rect.x + rect.width);
			gathering.add_y(rect.y);
			gathering.add_y(rect.y + rect.height);
			let right = rect.x + rect.width - BOARD_INSET;
			let left = rect.x + BOARD_INSET;
			let bottom = rect.y + rect.height - BOARD_INSET;
			let top = rect.y + BOARD_INSET;
			if source.x > left && request.source_normal.x == 0.0 && source.x < right {
				gathering.lanes_y.insert(rect.y.into());
				gathering.lanes_y.insert((rect.y + rect.height).into());
			}
			if left < target.x && request.target_normal.x == 0.0 && target.x < right {
				gathering.lanes_y.insert(rect.y.into());
				gathering.lanes_y.insert((rect.y + rect.height).into());
			}
			if source.y > top && request.source_normal.y == 0.0 && source.y < bottom {
				gathering.lanes_x.insert(rect.x.into());
				gathering.lanes_x.insert((rect.x + rect.width).into());
			}
			if top < target.y && request.target_normal.y == 0.0 && target.y < bottom {
				gathering.lanes_x.insert(rect.x.into());
				gathering.lanes_x.insert((rect.x + rect.width).into());
			}

			let Some(tight) = graph.obstacles.get(index) else { continue };
			for (anchor, stub, normal) in exits {
				let leaves_level = normal.x != 0.0;
				let faces_box = if leaves_level {
					stub.y > tight.y + BOARD_INSET && stub.y < tight.y + tight.height - BOARD_INSET
				} else {
					stub.x > tight.x + BOARD_INSET && stub.x < tight.x + tight.width - BOARD_INSET
				};
				if !faces_box {
					continue;
				}
				let distance = if leaves_level {
					if normal.x > 0.0 { rect.x - stub.x } else { stub.x - (rect.x + rect.width) }
				} else if normal.y > 0.0 {
					rect.y - stub.y
				} else {
					stub.y - (rect.y + rect.height)
				};
				if distance >= 0.0 && distance < (stub.x - anchor.x).abs() + (stub.y - anchor.y).abs() {
					if leaves_level {
						y_gaps.push((rect.y, rect.y + rect.height));
					} else {
						x_gaps.push((rect.x, rect.x + rect.width));
					}
				}
			}
		}

		for (index, narrow) in context.narrow_keepouts.iter().enumerate() {
			if !is_near_stubs(narrow) {
				continue;
			}
			let wide = context.wide_keepouts.get(index).unwrap_or(narrow);
			gathering.add_x(narrow.x);
			gathering.add_x(narrow.x + narrow.width);
			gathering.add_y(narrow.y);
			gathering.add_y(narrow.y + narrow.height);
			gathering.add_lane_x(wide.x);
			gathering.add_lane_x(wide.width + wide.x);
			gathering.add_lane_y(wide.y);
			gathering.add_lane_y(wide.height + wide.y);
		}

		for crossing in &context.crossings {
			gathering.add_board_lanes(graph, context, crossing, (horizontal, vertical));
		}

		for run in vertical.iter().filter(|run| run.shares_zones) {
			if !(run.high - run.low < LONG_SHARED_RUN || run.high < stubs_low_y || run.low > stubs_high_y) {
				gathering.add_lane_x(run.at - OFFSET_FROM_RUN);
				gathering.add_lane_x(run.at + OFFSET_FROM_RUN);
			}
		}
		for run in horizontal.iter().filter(|run| run.shares_zones) {
			if !(run.high - run.low < LONG_SHARED_RUN || run.high < stubs_low_x || run.low > stubs_high_x) {
				gathering.add_lane_y(run.at - OFFSET_FROM_RUN);
				gathering.add_lane_y(run.at + OFFSET_FROM_RUN);
			}
		}

		let TrackGathering { mut xs, mut ys, mut lanes_x, mut lanes_y, .. } = gathering;
		let by_value = |a: &f64, b: &f64| compare_tracks(a + 0.0, b + 0.0);
		xs.sort_by(by_value);
		ys.sort_by(by_value);
		for (low, high) in x_gaps {
			let (before, after) = values_outside(&xs, low, high);
			for lane in before.into_iter().chain(after) {
				lanes_x.insert(lane.into());
			}
		}
		for (low, high) in y_gaps {
			let (before, after) = values_outside(&ys, low, high);
			for lane in before.into_iter().chain(after) {
				lanes_y.insert(lane.into());
			}
		}

		let middle = Point {
			x: request.pinned_x.unwrap_or((source.x + target.x) * 0.5),
			y: request.pinned_y.unwrap_or((source.y + target.y) * 0.5),
		};
		Self {
			thinned_xs: nearest_tracks(&xs, middle.x, Some(&lanes_x)),
			thinned_ys: nearest_tracks(&ys, middle.y, Some(&lanes_y)),
			xs,
			ys,
			middle,
		}
	}
}

/// One candidate segment as the per-segment cost sees it: `at` is its fixed coordinate.
#[derive(Clone, Copy)]
struct Stretch {
	is_level: bool,
	at: f64,
	low: f64,
	high: f64,
}

impl Stretch {
	/// How much of it lies alongside the span from `start`, which is along its direction.
	fn overlap(&self, start: f64, extent: f64) -> f64 {
		let end = start + extent;
		math_min(self.high, math_max(start, end)) - math_max(self.low, math_min(start, end))
	}

	/// A box's start and extent along the stretch, then across it.
	fn spans_of(&self, rect: &Aabb) -> ((f64, f64), (f64, f64)) {
		if self.is_level { ((rect.x, rect.width), (rect.y, rect.height)) } else { ((rect.y, rect.height), (rect.x, rect.width)) }
	}

	/// The overlap with a box, if the stretch is well inside it across its direction.
	fn overlap_inside(&self, rect: &Aabb) -> Option<f64> {
		let ((along, along_extent), (across, across_extent)) = self.spans_of(rect);
		(self.at > across + BOARD_INSET && self.at < across + across_extent - BOARD_INSET).then(|| self.overlap(along, along_extent)).filter(|&overlap| overlap > 0.5)
	}
}

/// The per-segment cost of a route, which `route_cost` adds to each segment's length.
#[derive(Clone, Copy, Debug)]
pub struct SegmentCharges<'a> {
	pub request: &'a RouteRequest,
}

impl SegmentCost for SegmentCharges<'_> {
	/// Charges in a fixed order, since totals are compared exactly: obstacles, the wire's own boards, zone keepouts,
	/// other ports, wires alongside and wires crossed.
	fn add_cost(&mut self, total: &mut f64, query: &SegmentQuery) -> bool {
		let &SegmentQuery { context, start, end, index, count, budget } = query;
		let request = self.request;
		let is_level = (start.y - end.y).abs() < SAME_COORDINATE;
		let (low, high) = if is_level { (math_min(start.x, end.x), math_max(start.x, end.x)) } else { (math_min(start.y, end.y), math_max(start.y, end.y)) };
		let stretch = Stretch { is_level, at: if is_level { start.y } else { start.x }, low, high };

		let is_last = count == index + 2;
		let is_end_segment = index == 0 || is_last;
		let direction = (math_sign(end.x - start.x), math_sign(end.y - start.y));
		let leaves_source = index == 0 && direction == (request.source_normal.x, request.source_normal.y);
		let enters_target = is_last && direction == (-request.target_normal.x, -request.target_normal.y);

		charge_obstacles(total, context, request, stretch, leaves_source, enters_target);
		if budget.is_exceeded_by(*total) {
			return true;
		}
		for crossing in &context.crossings {
			charge_own_board(total, context.graph, crossing, stretch, start, end);
		}
		for rect in &context.narrow_keepouts {
			if let Some(overlap) = stretch.overlap_inside(rect) {
				*total = overlap * 8.0 + KEEPOUT_COST + *total;
			}
		}
		if budget.is_exceeded_by(*total) {
			return true;
		}
		charge_nearby_ports(total, context.graph, request, stretch);
		let is_over = budget.is_exceeded_by(*total);
		let Some(runs) = request.runs.as_ref().filter(|_| !is_over) else { return is_over };

		let on_own_board = context.crossings.iter().any(|crossing| segment_within(&crossing.bounds, start, end));
		let (parallel, across) = if is_level { (&runs.horizontal, &runs.vertical) } else { (&runs.vertical, &runs.horizontal) };
		charge_wires_alongside(total, parallel, stretch, on_own_board, is_end_segment);
		if budget.is_exceeded_by(*total) {
			return true;
		}
		charge_wires_crossed(total, context, across, stretch, index != 0, !is_last, budget)
	}
}

/// How much a segment costs for going near or through obstacles. A stub leaving its own device is exempt.
fn charge_obstacles(total: &mut f64, context: &WireContext, request: &RouteRequest, stretch: Stretch, leaves_source: bool, enters_target: bool) {
	let graph = context.graph;
	let nearby = if stretch.is_level { graph.padded_along_y.near(stretch.at) } else { graph.padded_along_x.near(stretch.at) };
	for &obstacle in nearby {
		let Some(tight) = graph.obstacles.get(obstacle) else { continue };
		if context.crossings.iter().any(|crossing| crossing.board_obstacle == Some(obstacle)) {
			// Inside its own board a wire may cross the board's box. Running along the edge is what costs.
			let ((along, along_extent), (across, across_extent)) = stretch.spans_of(tight);
			if (stretch.at - across).abs() < BOARD_INSET || (stretch.at - (across + across_extent)).abs() < BOARD_INSET {
				let overlap = stretch.overlap(along, along_extent);
				*total += at_least_zero(overlap) * NEAR_OBSTACLE_RATE;
			}
			continue;
		}

		let is_source = context.source_obstacle == Some(obstacle);
		let is_target = context.target_obstacle == Some(obstacle);
		let is_exempt = (is_source && leaves_source) || (is_target && enters_target);
		let attached_board = graph.board_of_obstacle.get(obstacle).copied().flatten().filter(|&board| context.crossings.iter().any(|crossing| crossing.board == board));
		let ((along, along_extent), (across, across_extent)) = stretch.spans_of(tight);
		let across_end = across + across_extent;

		let mut near_box = Some(if attached_board.is_some() { NearBox::Slim } else { NearBox::Padded });
		let is_inside = if attached_board.is_some() {
			!seam_is_free(context, request, stretch, across, across_end, along, along_extent) && stretch.at > across - BOARD_INSET && stretch.at < across_end + BOARD_INSET
		} else {
			stretch.at > across + BOARD_INSET && stretch.at < across_end - BOARD_INSET
		};

		if is_inside {
			let overlap = stretch.overlap(along, along_extent);
			if overlap > 0.5 {
				if is_source || is_target {
					if !is_exempt {
						*total = overlap * 36.0 + HARD_OBSTACLE_COST + *total;
					}
				} else if let Some(board) = attached_board {
					if context.crossings.iter().any(|crossing| crossing.board == board && crossing.free_crossings == 0) {
						*total = overlap + 100.0 + *total;
						near_box = None;
					} else {
						*total = overlap * 36.0 + HARD_OBSTACLE_COST + *total;
					}
				} else {
					*total = overlap * 12.0 + OBSTACLE_COST + *total;
				}
			}
		}

		let rect = match near_box {
			None => continue,
			Some(NearBox::Slim) => slim_box(tight, context.seam),
			Some(NearBox::Padded) => match graph.padded_obstacles.get(obstacle) {
				Some(padded) => *padded,
				None => continue,
			},
		};
		let ((along, along_extent), (across, across_extent)) = stretch.spans_of(&rect);
		let across_end = across + across_extent;
		let is_near = match near_box {
			Some(NearBox::Slim) => stretch.at > across + BOARD_INSET && stretch.at < across_end - BOARD_INSET,
			_ => across <= stretch.at && across_end >= stretch.at,
		};
		if is_near && !is_exempt {
			let overlap = stretch.overlap(along, along_extent);
			if overlap > 0.5 {
				*total = overlap * NEAR_OBSTACLE_RATE + *total;
			}
		}
	}
}

/// NaN stays NaN.
fn at_least_zero(value: f64) -> f64 {
	if value < 0.0 { 0.0 } else { value }
}

/// Which box stands for an obstacle when charging a wire for passing close to it.
#[derive(Clone, Copy)]
enum NearBox {
	Padded,
	Slim,
}

/// A device on one of the wire's own boards, grown only slightly, and not at all on a side that's the seam.
fn slim_box(tight: &Aabb, seam: Option<f64>) -> Aabb {
	let margin = |edge: f64| if seam.is_some_and(|seam| (seam - edge).abs() < BOARD_INSET) { 0.0 } else { BOARD_LANE_INSET };
	let left = margin(tight.x);
	Aabb {
		x: tight.x - left,
		y: tight.y + -BOARD_LANE_INSET,
		width: tight.width + left + margin(tight.x + tight.width),
		height: tight.height + 2.0 * BOARD_LANE_INSET,
	}
}

/// Whether this is a vertical segment on the seam beside this device, with no other wire already along it.
fn seam_is_free(context: &WireContext, request: &RouteRequest, stretch: Stretch, across: f64, across_end: f64, along: f64, along_extent: f64) -> bool {
	let Some(seam) = context.seam else { return false };
	if stretch.is_level || !((stretch.at - seam).abs() < BOARD_INSET) {
		return false;
	}
	if !((seam - across).abs() < BOARD_INSET || (seam - across_end).abs() < BOARD_INSET) {
		return false;
	}
	let (shared_a, shared_b) = (math_max(stretch.low, along), math_min(stretch.high, along + along_extent));
	let (shared_low, shared_high) = (math_min(shared_a, shared_b), math_max(shared_a, shared_b));
	let runs = &request.vertical_runs_near_seams;
	!runs[first_run_at_or_after(runs, seam - BOARD_INSET)..]
		.iter()
		.take_while(|run| run.at <= seam + BOARD_INSET)
		.any(|run| math_min(shared_high, math_max(run.low, run.high)) - math_max(shared_low, math_min(run.low, run.high)) > SAME_RUN_OVERLAP)
}

/// What a segment costs on one of the wire's own boards.
fn charge_own_board(total: &mut f64, graph: &RoutingGraph, crossing: &BoardCrossing, stretch: Stretch, start: Point, end: Point) {
	let board = &graph.boards.boards[crossing.board];
	if crossing.free_crossings != 0 {
		// A wire leaving a board has only one way to go, and length inside it counts double.
		let ((along, along_extent), (across, across_extent)) = stretch.spans_of(&crossing.bounds);
		if stretch.at < across + across_extent - BOARD_INSET && stretch.at > across + BOARD_INSET {
			let overlap = stretch.overlap(along, along_extent);
			*total = at_least_zero(overlap) + *total;
		}
		for gap in &board.row_gaps {
			if let Some(overlap) = stretch.overlap_inside(gap) {
				*total = overlap * 12.0 + OBSTACLE_COST + *total;
			}
		}
	}
	for rail in &board.rails {
		let hits_rail = if stretch.is_level {
			let (left, right) = (math_min(start.x, end.x), math_max(start.x, end.x));
			(start.y - rail.y).abs() < 5.0 && math_min(right, rail.x_end) - math_max(left, rail.x_start) > 0.5
		} else {
			let (top, bottom) = (math_min(start.y, end.y), math_max(start.y, end.y));
			start.x > rail.x_start && start.x < rail.x_end && top < rail.y + -BOARD_INSET && bottom > rail.y + BOARD_INSET
		};
		if hits_rail {
			*total += RAIL_COST;
		}
	}
	if stretch.is_level {
		if let Some(overlap) = board.blocked_strip.as_ref().and_then(|strip| stretch.overlap_inside(strip)) {
			*total = overlap * 12.0 + OBSTACLE_COST + *total;
		}
	}
}

/// 320 for each port of another wire passing close across the segment.
fn charge_nearby_ports(total: &mut f64, graph: &RoutingGraph, request: &RouteRequest, stretch: Stretch) {
	let (ports, key): (_, fn(&PortAnchor) -> f64) = if stretch.is_level { (&graph.ports_by_y, |port| port.y) } else { (&graph.ports_by_x, |port| port.x) };
	let first = lower_bound(ports.len(), |index| key(&ports[index]) < stretch.at + -PORT_SEARCH_REACH);
	let is_at = |port: &PortAnchor, anchor: Point| (anchor.x - port.x).abs() < BOARD_INSET && (anchor.y - port.y).abs() < BOARD_INSET;
	for port in ports[first..].iter().take_while(|port| !(key(port) > stretch.at + PORT_SEARCH_REACH)) {
		if is_at(port, request.source_anchor) || is_at(port, request.target_anchor) {
			continue;
		}
		let (along, across) = if stretch.is_level { (port.x, (port.y - stretch.at).abs()) } else { (port.y, (port.x - stretch.at).abs()) };
		let reach = if !graph.boards.boards.is_empty() && graph.boards.board_of(&port.node_id).is_some() { PORT_REACH_ON_BOARD } else { PORT_SEARCH_REACH };
		if along > stretch.low + BOARD_INSET && along < stretch.high + -BOARD_INSET && reach > across {
			*total += NEAR_PORT_COST;
		}
	}
}

/// For running alongside another wire: a lot within 7.4, and tailing off until the reach. Manual wires, wires in the
/// same zones, and the first and last segments only pay inside 7.4.
fn charge_wires_alongside(total: &mut f64, parallel: &[WireRun], stretch: Stretch, on_own_board: bool, is_end_segment: bool) {
	let reach = if on_own_board { ALONGSIDE_REACH_ON_BOARD } else { OFFSET_FROM_RUN };
	for run in parallel[first_run_at_or_after(parallel, stretch.at + -OFFSET_FROM_RUN)..].iter().take_while(|run| !(run.at > stretch.at + OFFSET_FROM_RUN)) {
		let overlap = math_min(stretch.high, math_max(run.low, run.high)) - math_max(stretch.low, math_min(run.low, run.high));
		if !overlap.is_nan() && !(overlap > SAME_RUN_OVERLAP) {
			continue;
		}
		let gap = (run.at - stretch.at).abs();
		if gap <= TOUCHING_RUN_GAP {
			*total = if on_own_board { overlap * 3.0 + 600.0 } else { overlap * 10.0 + 1200.0 } + *total;
		} else if !run.is_manual && gap < reach && !is_end_segment && !run.shares_zones {
			*total = (1.0 - gap / reach) * (overlap * 6.0) + *total;
		}
	}
}

/// For crossing another wire: less on the wire's own board, and more close to a port or a corner of either wire.
fn charge_wires_crossed(total: &mut f64, context: &WireContext, across: &[WireRun], stretch: Stretch, has_segment_before: bool, has_segment_after: bool, budget: &CostBudget) -> bool {
	let (low, high) = (stretch.low + CROSSING_INSET, stretch.high + -CROSSING_INSET);
	for run in across[first_run_at_or_after(across, low)..].iter().take_while(|run| !(run.at > high)) {
		if run.at <= low || !(run.low + BEND_ON_WIRE_OVERHANG < stretch.at) || !(stretch.at < run.high + -BEND_ON_WIRE_OVERHANG) {
			continue;
		}
		let point = if stretch.is_level { Point { x: run.at, y: stretch.at } } else { Point { x: stretch.at, y: run.at } };
		if context.is_on_own_board(point) {
			*total += CROSSING_COST_ON_BOARD;
			if budget.is_exceeded_by(*total) {
				return true;
			}
			continue;
		}
		*total += CROSSING_COST;
		if budget.is_exceeded_by(*total) {
			return true;
		}
		let mut to_corner = f64::INFINITY;
		if run.continues_past_low {
			to_corner = math_min(to_corner, stretch.at - run.low);
		}
		if run.continues_past_high {
			to_corner = math_min(to_corner, run.high - stretch.at);
		}
		if has_segment_before {
			to_corner = math_min(to_corner, (run.at - stretch.low).abs());
		}
		if has_segment_after {
			to_corner = math_min(to_corner, (stretch.high - run.at).abs());
		}
		if to_corner < CROSSING_NEAR_CORNER {
			*total += (to_corner / -CROSSING_NEAR_CORNER + 1.0) * CROSSING_NEAR_CORNER_COST;
		}
	}
	false
}

/// The first index from which `is_before` no longer holds, by bisection. A NaN either side stops the search early.
fn lower_bound(len: usize, is_before: impl Fn(usize) -> bool) -> usize {
	let (mut low, mut high) = (0, len);
	while low < high {
		let middle = (low + high) / 2;
		if is_before(middle) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	low
}

#[cfg(test)]
mod tests {
	use super::*;

	fn point(x: f64, y: f64) -> Point {
		Point { x, y }
	}

	#[test]
	fn runs_split_by_direction_and_know_their_ends() {
		let wire = ExistingWire { points: vec![point(0.0, 0.0), point(100.0, 0.0), point(100.0, -50.0), point(120.0, -70.0)], is_manual: true, shares_zones: false };
		let runs = WireRuns::collect(&[wire]);
		assert_eq!(runs.horizontal.len(), 1);
		assert!(!runs.horizontal[0].continues_past_low && runs.horizontal[0].continues_past_high);
		assert_eq!(runs.vertical.len(), 1);
		let vertical = &runs.vertical[0];
		assert_eq!((vertical.at, vertical.low, vertical.high), (100.0, -50.0, 0.0));
		assert!(vertical.continues_past_low && vertical.continues_past_high);
		assert!(vertical.is_manual);
	}

	#[test]
	fn thinning_keeps_the_nearest_and_the_pinned() {
		let tracks: Vec<f64> = (0..60).map(|index| f64::from(index) * 10.0).collect();
		let pinned: NumberSet = [590.0].into_iter().map(Into::into).collect();
		let kept = nearest_tracks(&tracks, 0.0, Some(&pinned));
		assert_eq!(kept.len(), 49);
		assert_eq!(kept[47], 470.0);
		assert_eq!(kept[48], 590.0);
		assert_eq!(nearest_tracks(&tracks[..48], 0.0, None).len(), 48);
	}

	#[test]
	fn tidying_a_candidate_drops_repeats_and_straight_points() {
		let tidied = tidied_candidate(&[point(0.0, 0.0), point(0.5, 0.5), point(10.0, 0.0), point(20.0, 0.0), point(20.0, 30.0)]);
		assert_eq!(tidied, [point(0.0, 0.0), point(20.0, 0.0), point(20.0, 30.0)]);
	}

	#[test]
	fn crossings_count_ends_inside_and_passing_through() {
		let bounds = Aabb { x: 0.0, y: 0.0, width: 100.0, height: 100.0 };
		assert_eq!(times_crossing_board(&bounds, point(50.0, 50.0), point(200.0, 50.0)), 1);
		assert_eq!(times_crossing_board(&bounds, point(10.0, 50.0), point(90.0, 50.0)), 0);
		assert_eq!(times_crossing_board(&bounds, point(-10.0, 50.0), point(200.0, 50.0)), 2);
		assert_eq!(times_crossing_board(&bounds, point(-10.0, -50.0), point(200.0, -50.0)), 0);
	}

	/// A search between two points with nothing to charge, so that mirrored routes tie exactly.
	fn tie_breaks(candidates: &[(f64, u32)]) -> (f64, u32) {
		let node: crate::routing::model::RNode = serde_json::from_value(serde_json::json!({ "id": "far", "type": "custom", "x": 5000, "y": 5000, "ports": [], "data": { "width": 10, "height": 10 } })).unwrap();
		let graph = RoutingGraph::build(&[node], 5.0, 25.0).unwrap();
		let (start, end) = (point(0.0, 0.0), point(100.0, 0.0));
		let context = WireContext::new(&graph, "a", "b", start, end);
		let mut search = CandidateSearch {
			context: &context,
			runs: None,
			start,
			end,
			forbidden_first_step: point(9.0, 9.0),
			forbidden_last_step: point(9.0, 9.0),
			best: None,
			best_cost: f64::INFINITY,
			best_rank: u32::MAX,
		};
		let mut no_charge = |_: &mut f64, _: &SegmentQuery| false;
		for &(y, rank) in candidates {
			search.try_candidate(&[point(0.0, y), point(100.0, y)], 0.0, rank, &mut no_charge);
		}
		(search.best.unwrap()[0].y, search.best_rank)
	}

	#[test]
	fn on_equal_totals_the_lower_rank_wins_and_otherwise_the_earlier() {
		assert_eq!(tie_breaks(&[(50.0, 7), (-50.0, 3)]), (-50.0, 3));
		assert_eq!(tie_breaks(&[(50.0, 3), (-50.0, 7)]), (50.0, 3));
		assert_eq!(tie_breaks(&[(50.0, 3), (-50.0, 3)]), (50.0, 3));
	}

	#[test]
	fn a_higher_rank_still_wins_with_a_lower_total() {
		assert_eq!(tie_breaks(&[(60.0, 1), (50.0, 9)]), (50.0, 9));
	}

	#[test]
	fn values_outside_finds_neighbours() {
		assert_eq!(values_outside(&[0.0, 10.0, 20.0, 30.0], 10.0, 20.0), (Some(0.0), Some(30.0)));
		assert_eq!(values_outside(&[10.0, 20.0], 10.0, 20.0), (None, None));
	}
}
