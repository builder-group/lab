//! Nesting: the first of the corridor passes.
//!
//! Wires that run alongside each other in a corridor are put on evenly spaced tracks, in the order that crosses least.
//! A channel is a set of straight runs, each between two bends, that overlap enough to be sharing one corridor.
//!
//! The list of wires is shared: a pass that changes nothing hands back the same list, and the driver uses that to know
//! when to stop.

use std::cmp::Ordering;
use std::rc::Rc;

use crate::jsinterop::{compare_strings, math_max, math_min};
use crate::routing::board_keepins::{WireBoards, WireEnds};
use crate::routing::geometry::{Aabb, port_anchor, round_to_grid};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{Midpoint, RNode, RWire};
use crate::routing::nudge::CorridorObstacles;
use crate::routing::port_reach::PortReach;

pub type WireList = Rc<Vec<Rc<RWire>>>;

/// Where two parallel runs have to share this much to be in one channel.
const MIN_SHARED_RUN: f64 = 40.0;
/// How far apart two wires between different pairs of nodes can be and still share a channel.
const MAX_CHANNEL_WIDTH: f64 = 70.0;
/// A channel with one wire in it twice is really two, if its tracks have a gap this wide.
const MAX_TRACK_GAP: f64 = 140.0;
/// Track spacing between wires of one pair of nodes on a board, and between anything on a board.
const BOARD_SPACING: f64 = 10.0;
const LANE_SPACING: f64 = 25.0;
/// How much a crossing outweighs a unit of overlap when comparing layouts.
const OVERLAP_PER_CROSSING: f64 = 40.0;
const SCORE_TOLERANCE: f64 = 1e-6;
/// A candidate may add this much overlap to what the channel already has.
const OVERLAP_ALLOWANCE: f64 = 1.0;
/// Two crossing wires of the same pair of nodes count this many times, so they get sorted out first.
const SAME_PAIR_CROSSING_WEIGHT: f64 = 10.0;
/// The furthest a whole channel is shifted, in grid steps, to find room.
const MAX_SHIFT_STEPS: u32 = 5;
/// The run next to a bend has to stay at least this long, and more where that bend is at a port.
const MIN_LEG: f64 = 10.0;
const MIN_LEG_AT_PORT: f64 = 20.0;

/// What the corridor passes are told, from `tidy_corridors`' arguments or the router's.
#[derive(Clone, Debug, Default)]
pub struct CorridorOptions {
	pub grid: f64,
	/// Only channels with a wire among these are touched, if given.
	pub scope_wire_ids: Option<JsSet<String>>,
	/// These wires stay where they are, if given.
	pub fixed_wire_ids: Option<JsSet<String>>,
	pub lane_half_widths: Option<JsMap<String, f64>>,
}

/// A point on a wire's route as the corridor passes see it. The ends are the port anchors.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CorridorPoint {
	pub x: f64,
	pub y: f64,
	pub is_port_stub: bool,
	pub is_anchor: bool,
}

impl CorridorPoint {
	pub fn anchor(position: crate::routing::geometry::Point) -> Self {
		Self { x: position.x, y: position.y, is_port_stub: false, is_anchor: true }
	}

	pub fn across(&self, horizontal: bool) -> f64 {
		if horizontal { self.y } else { self.x }
	}

	pub fn along(&self, horizontal: bool) -> f64 {
		if horizontal { self.x } else { self.y }
	}

	fn set_across(&mut self, horizontal: bool, value: f64) {
		if horizontal {
			self.y = value;
		} else {
			self.x = value;
		}
	}
}

pub type Polylines = JsMap<String, Vec<CorridorPoint>>;

/// The wire's whole route: anchor, bends, anchor. `None` if either end isn't on a port that exists.
pub fn route_with_anchors(nodes: &[RNode], wire: &RWire) -> Option<Vec<CorridorPoint>> {
	let source = port_anchor(nodes, &wire.source_node_id, &wire.source_port_id)?;
	let target = port_anchor(nodes, &wire.target_node_id, &wire.target_port_id)?;
	let midpoints = wire.midpoints.as_deref().unwrap_or_default();
	let mut route = Vec::with_capacity(midpoints.len() + 2);
	route.push(CorridorPoint::anchor(source));
	route.extend(midpoints.iter().map(|midpoint| CorridorPoint {
		x: midpoint.x,
		y: midpoint.y,
		is_port_stub: midpoint.is_port_stub == Some(true),
		is_anchor: false,
	}));
	route.push(CorridorPoint::anchor(target));
	Some(route)
}

/// A route back as midpoints, each keeping the id the wire had in that position.
///
/// `isPortStub` survives only as `true`: an explicit `false` becomes absent.
pub fn midpoints_from_route(route: &[CorridorPoint], wire: &RWire) -> Vec<Midpoint> {
	let inner = if route.len() >= 2 { &route[1..route.len() - 1] } else { &[] };
	let old = wire.midpoints.as_deref().unwrap_or_default();
	inner
		.iter()
		.enumerate()
		.map(|(index, point)| Midpoint {
			id: old.get(index).and_then(|midpoint| midpoint.id.clone()),
			x: point.x,
			y: point.y,
			is_port_stub: point.is_port_stub.then_some(true),
		})
		.collect()
}

pub fn with_midpoints(wire: &RWire, midpoints: Vec<Midpoint>) -> Rc<RWire> {
	let mut changed = wire.clone();
	changed.midpoints = Some(midpoints);
	Rc::new(changed)
}

/// What groups wires that may run identically: their parallel group, or the two ports they join, either way round.
pub fn parallel_key(wire: &RWire) -> String {
	if let Some(group) = &wire.parallel_group_id {
		return format!("gid:{group}");
	}
	let source = format!("{}.{}", wire.source_node_id, wire.source_port_id);
	let target = format!("{}.{}", wire.target_node_id, wire.target_port_id);
	if compare_strings(&source, &target) == Ordering::Less { format!("ep:{source}__{target}") } else { format!("ep:{target}__{source}") }
}

/// The wires that just follow another: for each group sorted by id, those whose bends match the first's.
/// A follower isn't laid out itself, and takes its leader's route afterwards.
pub fn parallel_followers(wires: &[Rc<RWire>]) -> (JsMap<String, Vec<Rc<RWire>>>, JsSet<String>) {
	let mut groups: JsMap<String, Vec<Rc<RWire>>> = JsMap::default();
	for wire in wires {
		groups.entry(parallel_key(wire)).or_default().push(wire.clone());
	}
	let mut followers_of = JsMap::default();
	let mut follower_ids = JsSet::default();
	for group in groups.values().filter(|group| group.len() >= 2) {
		let mut sorted = group.clone();
		js_sort_by(&mut sorted, |right, left| compare_strings(&right.id, &left.id) == Ordering::Less);
		let leader = &sorted[0];
		let followers: Vec<Rc<RWire>> = sorted[1..].iter().filter(|wire| same_bends(wire, leader)).cloned().collect();
		if followers.is_empty() {
			continue;
		}
		follower_ids.extend(followers.iter().map(|wire| wire.id.clone()));
		followers_of.insert(leader.id.clone(), followers);
	}
	(followers_of, follower_ids)
}

fn same_bends(a: &RWire, b: &RWire) -> bool {
	let (a, b) = (a.midpoints.as_deref().unwrap_or_default(), b.midpoints.as_deref().unwrap_or_default());
	a.len() == b.len() && a.iter().zip(b).all(|(a, b)| !((a.x - b.x).abs() >= 1.0) && !((a.y - b.y).abs() >= 1.0))
}

/// The two nodes a wire joins, either way round.
pub fn node_pair_key(wire: &RWire) -> String {
	let (source, target) = (&wire.source_node_id, &wire.target_node_id);
	if compare_strings(source, target) == Ordering::Less { format!("{source}|{target}") } else { format!("{target}|{source}") }
}

/// A wire the corridor passes may move: not routed by hand, not in a bundle, not fixed by the caller.
pub fn is_movable(wire: &RWire, options: &CorridorOptions) -> bool {
	wire.routing_mode.as_deref() != Some("manual")
		&& wire.bundle_id.as_deref().is_none_or(str::is_empty)
		&& !options.fixed_wire_ids.as_ref().is_some_and(|fixed| fixed.contains(&wire.id))
}

/// A straight run between two bends, with the legs on either side of it perpendicular.
#[derive(Clone, Debug)]
pub struct ChannelRun {
	/// The fixed coordinate: y when horizontal.
	pub at: f64,
	pub low: f64,
	pub high: f64,
	pub start: f64,
	pub end: f64,
	/// Where the legs at each end come from and go to, across the run.
	pub before: f64,
	pub after: f64,
	/// The run starts at this point of the route.
	pub index: usize,
	pub wire_id: String,
	pub pair_key: String,
	pub horizontal: bool,
	pub movable: bool,
}

impl ChannelRun {
	fn middle(&self) -> f64 {
		(self.start + self.end) * 0.5
	}
}

fn runs_between_bends(polylines: &Polylines, movable: &JsSet<String>, pair_keys: &JsMap<String, String>) -> Vec<ChannelRun> {
	let mut runs = Vec::new();
	for (wire_id, route) in polylines {
		for index in 1..route.len().saturating_sub(2).max(1) {
			let (previous, from, to, next) = (&route[index - 1], &route[index], &route[index + 1], &route[index + 2]);
			let horizontal = (from.y - to.y).abs() < 1.0;
			if ((from.x - to.x).abs() < 1.0) == horizontal {
				continue;
			}
			let legs_square = (previous.along(horizontal) - from.along(horizontal)).abs() < 1.0
				&& (next.along(horizontal) - to.along(horizontal)).abs() < 1.0;
			if !legs_square {
				continue;
			}
			let (start, end) = (from.along(horizontal), to.along(horizontal));
			runs.push(ChannelRun {
				at: from.across(horizontal),
				low: math_min(start, end),
				high: math_max(start, end),
				start,
				end,
				before: previous.across(horizontal),
				after: next.across(horizontal),
				index,
				wire_id: wire_id.clone(),
				pair_key: pair_keys.get(wire_id).cloned().unwrap_or_else(|| wire_id.clone()),
				horizontal,
				movable: movable.contains(wire_id),
			});
		}
	}
	runs
}

struct UnionFind {
	parents: Vec<usize>,
}

impl UnionFind {
	fn new(size: usize) -> Self {
		Self { parents: (0..size).collect() }
	}

	fn root(&mut self, mut item: usize) -> usize {
		while self.parents[item] != item {
			self.parents[item] = self.parents[self.parents[item]];
			item = self.parents[item];
		}
		item
	}

	fn join(&mut self, a: usize, b: usize) {
		let (a, b) = (self.root(a), self.root(b));
		self.parents[a] = b;
	}
}

fn shared_length(a: &ChannelRun, b: &ChannelRun) -> f64 {
	let top = math_min(math_max(a.low, a.high), math_max(b.low, b.high));
	let bottom = math_max(math_min(a.low, a.high), math_min(b.low, b.high));
	math_max(0.0, top - bottom)
}

/// Runs of different wires, parallel, sharing enough length, and either between the same two nodes or close by.
fn channels_of(runs: &[ChannelRun]) -> Vec<Vec<usize>> {
	let mut sets = UnionFind::new(runs.len());
	for first in 0..runs.len() {
		let a = &runs[first];
		for second in first + 1..runs.len() {
			let b = &runs[second];
			if a.horizontal != b.horizontal || a.wire_id == b.wire_id || shared_length(a, b) < MIN_SHARED_RUN {
				continue;
			}
			if a.pair_key == b.pair_key || !((a.at - b.at).abs() > MAX_CHANNEL_WIDTH) {
				sets.join(first, second);
			}
		}
	}
	let mut components: JsMap<usize, Vec<usize>> = JsMap::default();
	for run in 0..runs.len() {
		components.entry(sets.root(run)).or_default().push(run);
	}

	let mut channels = Vec::new();
	for component in components.into_values() {
		let mut count: JsMap<&str, u32> = JsMap::default();
		for &run in &component {
			*count.entry(runs[run].wire_id.as_str()).or_insert(0) += 1;
		}
		if count.values().all(|&times| times <= 1) {
			channels.push(component);
			continue;
		}
		// A wire in there twice has two runs in what are really separate channels, so split where the tracks are far apart.
		let mut sorted = component;
		js_sort_by(&mut sorted, |&right, &left| runs[right].at < runs[left].at);
		let mut current: Vec<usize> = Vec::new();
		for run in sorted {
			if current.last().is_some_and(|&last| (runs[run].at - runs[last].at).abs() > MAX_TRACK_GAP) {
				channels.push(std::mem::take(&mut current));
			}
			current.push(run);
		}
		if !current.is_empty() {
			channels.push(current);
		}
	}
	channels
}

/// One of the three straight pieces of a run's route once it's on a track: the two legs, and the run itself.
#[derive(Clone, Copy)]
struct Stretch {
	at: f64,
	low: f64,
	high: f64,
	is_vertical_axis: bool,
}

fn stretches(run: &ChannelRun, track: f64) -> [Stretch; 3] {
	let leg = |at: f64, across: f64| Stretch { at, low: math_min(across, track), high: math_max(across, track), is_vertical_axis: !run.horizontal };
	[
		leg(run.start, run.before),
		leg(run.end, run.after),
		Stretch { at: track, low: math_min(run.start, run.end), high: math_max(run.start, run.end), is_vertical_axis: run.horizontal },
	]
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct ChannelCost {
	pub crossings: f64,
	pub overlap: f64,
}

/// How runs on these tracks conflict: crossings, weighted by whether the two wires join the same nodes, and length
/// running on top of each other. Runs without a track aren't looked at.
pub fn channel_conflicts(runs: &[&ChannelRun], tracks: &[f64]) -> ChannelCost {
	let pieces: Vec<[Stretch; 3]> = runs.iter().zip(tracks).map(|(run, &track)| stretches(run, track)).collect();
	let mut cost = ChannelCost::default();
	for first in 0..pieces.len() {
		for second in first + 1..pieces.len() {
			let weight = if runs[first].pair_key == runs[second].pair_key { SAME_PAIR_CROSSING_WEIGHT } else { 1.0 };
			for a in &pieces[first] {
				for b in &pieces[second] {
					if a.is_vertical_axis != b.is_vertical_axis {
						let (cross, along) = if a.is_vertical_axis { (b, a) } else { (a, b) };
						if cross.at > along.low + 0.5 && cross.at < along.high - 0.5 && along.at > cross.low + 0.5 && along.at < cross.high - 0.5 {
							cost.crossings += weight;
						}
					} else if !((a.at - b.at).abs() >= 1.0) {
						let shared = math_max(0.0, math_min(a.high, b.high) - math_max(a.low, b.low));
						if shared > 1.0 {
							cost.overlap += shared;
						}
					}
				}
			}
		}
	}
	cost
}

/// A way of laying out a channel, and what it costs.
#[derive(Clone, Debug)]
struct ChannelLayout<'a> {
	positions: JsMap<String, f64>,
	crossings: f64,
	overlap: f64,
	displacement: f64,
	order: Option<Vec<&'a ChannelRun>>,
}

impl ChannelLayout<'_> {
	fn score(&self) -> f64 {
		self.crossings + self.overlap / OVERLAP_PER_CROSSING
	}
}

struct Channel<'a> {
	movable: Vec<&'a ChannelRun>,
	fixed: Vec<&'a ChannelRun>,
	spacing: f64,
	gap_between_pairs: f64,
	center: f64,
	grid: f64,
}

impl<'a> Channel<'a> {
	fn cost(&self, positions: &JsMap<String, f64>) -> (ChannelCost, f64) {
		let all: Vec<&ChannelRun> = self.movable.iter().chain(&self.fixed).copied().collect();
		let tracks: Vec<f64> = all.iter().map(|run| positions.get(&run.wire_id).copied().unwrap_or(run.at)).collect();
		let conflicts = channel_conflicts(&all, &tracks);
		let displacement = self.movable.iter().fold(0.0, |total, run| total + (positions.get(&run.wire_id).copied().unwrap_or(run.at) - run.at).abs());
		(conflicts, displacement)
	}

	/// Tracks for runs in this order, closer within a pair of nodes, centred on the channel and snapped to the grid.
	fn layout(&self, order: Vec<&'a ChannelRun>) -> ChannelLayout<'a> {
		let mut offsets = vec![0.0];
		for pair in order.windows(2) {
			let gap = if pair[0].pair_key == pair[1].pair_key { self.spacing } else { self.gap_between_pairs };
			offsets.push(offsets[offsets.len() - 1] + gap);
		}
		let half_span = offsets[offsets.len() - 1] * 0.5;
		let mut positions = JsMap::default();
		for (run, offset) in order.iter().zip(&offsets) {
			positions.insert(run.wire_id.clone(), round_to_grid(offset + self.center - half_span, self.grid));
		}
		let (conflicts, displacement) = self.cost(&positions);
		ChannelLayout { positions, crossings: conflicts.crossings, overlap: conflicts.overlap, displacement, order: Some(order) }
	}

	/// Whether a pair of nodes is better laid out as sorted or the other way round.
	fn pair_in_best_order(&self, group: &[&'a ChannelRun]) -> Vec<&'a ChannelRun> {
		let tracks: Vec<f64> = (0..group.len()).map(|index| self.center + self.spacing * index as f64).collect();
		let reversed: Vec<&ChannelRun> = group.iter().rev().copied().collect();
		if channel_conflicts(&reversed, &tracks).crossings < channel_conflicts(group, &tracks).crossings { reversed } else { group.to_vec() }
	}
}

/// Takes `candidate` if it's better than `best` without making overlap much worse than it started.
fn keep_better<'a>(baseline_overlap: f64, best: &mut ChannelLayout<'a>, candidate: &ChannelLayout<'a>) {
	if candidate.overlap > baseline_overlap + OVERLAP_ALLOWANCE {
		return;
	}
	let (score, best_score) = (candidate.score(), best.score());
	if !(score < best_score - SCORE_TOLERANCE) && !((score - best_score).abs() <= SCORE_TOLERANCE && candidate.displacement < best.displacement) {
		return;
	}
	*best = candidate.clone();
}

/// `Math.sign`.
pub(crate) fn sign(value: f64) -> f64 {
	if value > 0.0 {
		1.0
	} else if value < 0.0 {
		-1.0
	} else {
		value
	}
}

/// Whether `rect` is in the way of a straight stretch at `at`, from `from` to `to`.
pub fn stretch_hits_rect(horizontal: bool, at: f64, from: f64, to: f64, rect: &Aabb) -> bool {
	let (near, far, start, end) = if horizontal { (rect.y, rect.height, rect.x, rect.width) } else { (rect.x, rect.width, rect.y, rect.height) };
	at > near + 0.5 && at < near + far - 0.5 && math_min(to, start + end) - math_max(from, start) > 0.5
}

/// Whether the legs either side of the run at `index` still go the same way, and are long enough, with it on `track`.
/// The run must have a point on each side of it.
pub(crate) fn legs_keep_shape(route: &[CorridorPoint], index: usize, horizontal: bool, track: f64) -> bool {
	let leg_keeps_shape = |far: &CorridorPoint, near: &CorridorPoint| {
		let moved = track - far.across(horizontal);
		sign(moved) == sign(near.across(horizontal) - far.across(horizontal)) && !(moved.abs() < if far.is_anchor { MIN_LEG_AT_PORT } else { MIN_LEG })
	};
	leg_keeps_shape(&route[index - 1], &route[index]) && leg_keeps_shape(&route[index + 2], &route[index + 1])
}

/// Whether a run can move to `track`: its legs keep their direction and enough length, nothing new is in the way of
/// the run or its legs, and it doesn't newly pass one of its own node's ports.
pub fn track_is_clear(run: &ChannelRun, track: f64, polylines: &Polylines, obstacles: &CorridorObstacles, reach: &PortReach) -> bool {
	let Some(route) = polylines.get(&run.wire_id) else {
		return false;
	};
	let index = run.index;
	if route.len() <= index + 2 || index == 0 {
		return false;
	}
	let horizontal = run.horizontal;
	if !legs_keep_shape(route, index, horizontal, track) {
		return false;
	}
	let (from, to) = (&route[index], &route[index + 1]);
	let (before, after) = (route[index - 1].across(horizontal), route[index + 2].across(horizontal));

	let old_track = from.across(horizontal);
	let legs = [(from.along(horizontal), before), (to.along(horizontal), after)];
	let newly_blocked = |rect: &Aabb| {
		if stretch_hits_rect(horizontal, track, run.low, run.high, rect) && !stretch_hits_rect(horizontal, old_track, run.low, run.high, rect) {
			return true;
		}
		legs.iter().any(|&(at, far)| {
			stretch_hits_rect(!horizontal, at, math_min(far, track), math_max(far, track), rect)
				&& !stretch_hits_rect(!horizontal, at, math_min(far, old_track), math_max(far, old_track), rect)
		})
	};
	if obstacles.around(&run.wire_id).any(newly_blocked) {
		return false;
	}
	!reach.move_newly_passes_port(&run.wire_id, horizontal, old_track, track, run.low, run.high)
}

/// The smallest whole number of grid steps, trying the negative way first, at which all of these can move.
fn shift_that_fits(assignments: &[(&ChannelRun, f64)], grid: f64, polylines: &Polylines, obstacles: &CorridorObstacles, reach: &PortReach) -> Option<f64> {
	for steps in 0..=MAX_SHIFT_STEPS {
		let directions: &[f64] = if steps == 0 { &[0.0] } else { &[-1.0, 1.0] };
		for direction in directions {
			let shift = grid * direction * f64::from(steps);
			if assignments.iter().all(|(run, track)| track_is_clear(run, shift + track, polylines, obstacles, reach)) {
				return Some(shift);
			}
		}
	}
	None
}

/// Lays out one channel and moves its runs in `polylines`, adding the wires it moved to `moved`.
fn nest_channel(
	members: &[&ChannelRun],
	options: &CorridorOptions,
	polylines: &mut Polylines,
	obstacles: &CorridorObstacles,
	boards: &WireBoards,
	reach: &PortReach,
	moved: &mut JsSet<String>,
) {
	let grid = options.grid;
	let on_one_board = {
		let board_of = |run: &ChannelRun| boards.board_around_run(&run.wire_id, run.horizontal, run.at, run.low, run.high);
		board_of(members[0]).is_some_and(|board| members.iter().all(|&run| board_of(run) == Some(board)))
	};
	let (spacing, gap_between_pairs) = if on_one_board { (BOARD_SPACING, BOARD_SPACING) } else { (LANE_SPACING, LANE_SPACING) };

	let movable: Vec<&ChannelRun> = members.iter().filter(|run| run.movable).copied().collect();
	if movable.len() < 2 {
		return;
	}
	if let Some(scope) = &options.scope_wire_ids
		&& !members.iter().any(|run| scope.contains(&run.wire_id))
	{
		return;
	}
	let fixed: Vec<&ChannelRun> = members.iter().filter(|run| !run.movable).copied().collect();

	let mut sorted = movable.clone();
	js_sort_by(&mut sorted, |right, left| {
		let difference = right.middle() - left.middle();
		let order = if difference < 0.0 {
			Ordering::Less
		} else if difference > 0.0 {
			Ordering::Greater
		} else {
			compare_strings(&right.wire_id, &left.wire_id)
		};
		order == Ordering::Less
	});
	let mean = members.iter().fold(0.0, |total, run| total + run.at) / members.len() as f64;
	let center = round_to_grid(mean, grid);
	let channel = Channel { movable, fixed, spacing, gap_between_pairs, center, grid };

	let mut by_pair: JsMap<&str, Vec<&ChannelRun>> = JsMap::default();
	for &run in &sorted {
		by_pair.entry(run.pair_key.as_str()).or_default().push(run);
	}
	let mut pair_groups: Vec<Vec<&ChannelRun>> = by_pair.into_values().collect();
	let mean_middle = |group: &Vec<&ChannelRun>| group.iter().fold(0.0, |total, run| total + run.middle()) / group.len() as f64;
	js_sort_by(&mut pair_groups, |right, left| mean_middle(right) < mean_middle(left));
	let arranged: Vec<&ChannelRun> = pair_groups.iter().flat_map(|group| channel.pair_in_best_order(group)).collect();

	let mut positions_now = JsMap::default();
	for run in &channel.movable {
		positions_now.insert(run.wire_id.clone(), run.at);
	}
	let (now, displacement) = channel.cost(&positions_now);
	let baseline_overlap = now.overlap;
	let mut best = ChannelLayout { positions: positions_now, crossings: now.crossings, overlap: now.overlap, displacement, order: None };

	let reversed: Vec<&ChannelRun> = sorted.iter().rev().copied().collect();
	let candidates = [channel.layout(sorted.clone()), channel.layout(reversed), channel.layout(arranged)];
	for candidate in &candidates {
		keep_better(baseline_overlap, &mut best, candidate);
	}

	// From the best of those, overlap allowance or not, try swapping neighbours.
	let mut seed = candidates[0].clone();
	for candidate in &candidates[1..] {
		if candidate.score() < seed.score() {
			seed = candidate.clone();
		}
	}
	let order_len = seed.order.as_ref().map_or(0, Vec::len);
	for _ in 0..channel.movable.len() {
		if order_len < 2 {
			break;
		}
		let mut improved = false;
		for at in 0..order_len - 1 {
			let mut order = seed.order.clone().expect("the seed is a laid out candidate");
			order.swap(at, at + 1);
			let candidate = channel.layout(order);
			if candidate.score() < seed.score() - SCORE_TOLERANCE {
				seed = candidate;
				improved = true;
			}
		}
		if !improved {
			break;
		}
	}
	keep_better(baseline_overlap, &mut best, &seed);

	let assignments: Vec<(&ChannelRun, f64)> =
		channel.movable.iter().filter_map(|&run| best.positions.get(&run.wire_id).map(|&track| (run, track))).collect();
	let mut shifts: JsMap<String, f64> = JsMap::default();
	if let Some(shift) = shift_that_fits(&assignments, grid, polylines, obstacles, reach) {
		for (run, _) in &assignments {
			shifts.insert(run.wire_id.clone(), shift);
		}
	} else {
		for chunk in assignments.chunk_by(|(a, _), (b, _)| a.pair_key == b.pair_key) {
			let shift = shift_that_fits(chunk, grid, polylines, obstacles, reach).unwrap_or(0.0);
			for (run, _) in chunk {
				shifts.insert(run.wire_id.clone(), shift);
			}
		}
	}

	for &(run, track) in &assignments {
		let track = track + shifts.get(&run.wire_id).copied().unwrap_or(0.0);
		if (track - run.at).abs() < 1.0 || !track_is_clear(run, track, polylines, obstacles, reach) {
			continue;
		}
		let Some(route) = polylines.get_mut(&run.wire_id) else {
			continue;
		};
		for point in route.iter_mut().skip(run.index).take(2) {
			point.set_across(run.horizontal, track);
		}
		moved.insert(run.wire_id.clone());
	}
}

/// Puts the wires in each corridor on evenly spaced tracks.
pub fn nest_corridors(nodes: &[RNode], wires: &WireList, options: &CorridorOptions) -> WireList {
	let (followers_of, follower_ids) = parallel_followers(wires);

	let mut polylines = Polylines::default();
	let mut movable = JsSet::default();
	let mut pair_keys = JsMap::default();
	for wire in wires.iter().filter(|wire| !follower_ids.contains(&wire.id)) {
		let Some(route) = route_with_anchors(nodes, wire) else {
			continue;
		};
		polylines.insert(wire.id.clone(), route);
		if is_movable(wire, options) {
			movable.insert(wire.id.clone());
		}
		pair_keys.insert(wire.id.clone(), node_pair_key(wire));
	}

	let runs = runs_between_bends(&polylines, &movable, &pair_keys);
	let channels = channels_of(&runs);

	let obstacles = CorridorObstacles::build(nodes, wires);
	let boards = WireBoards::build(nodes, wires.iter().map(|wire| WireEnds { id: &wire.id, source_node: &wire.source_node_id, target_node: &wire.target_node_id }));
	let reach = PortReach::build(nodes, wires.iter().map(Rc::as_ref));
	let mut moved = JsSet::default();
	for channel in &channels {
		if channel.len() < 2 {
			continue;
		}
		let members: Vec<&ChannelRun> = channel.iter().map(|&run| &runs[run]).collect();
		nest_channel(&members, options, &mut polylines, &obstacles, &boards, &reach, &mut moved);
	}

	apply_moved_routes(wires, &polylines, &moved, &followers_of)
}

/// A new list with the moved wires' routes and their followers', or the same list if nothing moved.
pub fn apply_moved_routes(wires: &WireList, polylines: &Polylines, moved: &JsSet<String>, followers_of: &JsMap<String, Vec<Rc<RWire>>>) -> WireList {
	if moved.is_empty() {
		return wires.clone();
	}
	let mut changed: JsMap<String, Rc<RWire>> = JsMap::default();
	for wire in wires.iter() {
		if moved.contains(&wire.id)
			&& let Some(route) = polylines.get(&wire.id)
		{
			changed.insert(wire.id.clone(), with_midpoints(wire, midpoints_from_route(route, wire)));
		}
	}
	for (leader, followers) in followers_of {
		let Some(leader) = changed.get(leader).cloned() else {
			continue;
		};
		for follower in followers {
			// A follower gets the bends but not their ids.
			let midpoints = leader.midpoints.as_deref().unwrap_or_default().iter().map(|midpoint| Midpoint { id: None, ..midpoint.clone() }).collect();
			changed.insert(follower.id.clone(), with_midpoints(follower, midpoints));
		}
	}
	Rc::new(wires.iter().map(|wire| changed.get(&wire.id).cloned().unwrap_or_else(|| wire.clone())).collect())
}
