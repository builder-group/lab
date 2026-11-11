//! Nudging: spreads wires that run on top of each other.
//!
//! Unlike nesting, this looks at every straight run of every wire. Runs that are too close, overlap, and don't share a
//! port are grouped into channels, and each channel's movable runs get new tracks if that doesn't make things worse.

use std::cmp::Ordering;
use std::collections::HashMap;
use std::rc::Rc;

use crate::jsinterop::{compare_strings, math_max, math_min};
use crate::routing::board_keepins::{WireBoards, WireEnds, segment_within};
use crate::routing::geometry::{Aabb, Point, is_routing_obstacle, node_aabb, round_to_grid};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by, sort_numbers};
use crate::routing::model::{RNode, RWire};
use crate::routing::nest_corridors::{
	CorridorOptions, Polylines, WireList, apply_moved_routes, is_movable, legs_keep_shape, node_pair_key, parallel_followers, route_with_anchors, sign,
	stretch_hits_rect,
};
use crate::routing::port_reach::PortReach;
use crate::routing::zone_keepouts::ZoneKeepouts;

/// Tracks between wires. On one board they can be closer.
const LANE_GAP: f64 = 25.0;
const BOARD_GAP: f64 = 10.0;
/// Wires of one pair of nodes can join a channel from this many lanes away, if the pair has this many wires.
const SAME_PAIR_REACH_LANES: f64 = 3.0;
const SAME_PAIR_MIN_WIRES: u32 = 3;
/// Two runs further apart than their half widths and this don't count as overlapping.
const OVERLAP_CLEARANCE: f64 = 7.4;
const GAP_TOLERANCE: f64 = 0.5;
/// How many other tracks to try, half each way, one grid step further each time.
const MOST_SHIFTS: u32 = 12;

/// Up to this many nudge rounds run, stopping early once one changes nothing.
const MOST_ROUNDS: usize = 3;

/// A straight piece of a wire's route.
#[derive(Clone, Debug)]
struct Run {
	/// The fixed coordinate: y when horizontal.
	at: f64,
	low: f64,
	high: f64,
	/// Halfway between where the legs at either end come from, so where the run sits most naturally.
	middle: f64,
	route: usize,
	segment: usize,
	wire_id: String,
	horizontal: bool,
	movable: bool,
}

fn overlap(a: &Run, b: &Run) -> f64 {
	math_min(a.high, b.high) - math_max(a.low, b.low)
}

fn union_find_root(parents: &mut [usize], mut item: usize) -> usize {
	while parents[item] != item {
		parents[item] = parents[parents[item]];
		item = parents[item];
	}
	item
}

/// Which runs were found to be close to something, in the order they were found.
struct JoinedRuns {
	parents: Vec<usize>,
	is_joined: Vec<bool>,
	in_order: Vec<usize>,
}

impl JoinedRuns {
	fn new(count: usize) -> Self {
		Self { parents: (0..count).collect(), is_joined: vec![false; count], in_order: Vec::new() }
	}

	fn join(&mut self, a: usize, b: usize) {
		let (root_a, root_b) = (union_find_root(&mut self.parents, a), union_find_root(&mut self.parents, b));
		self.parents[root_a] = root_b;
		for run in [a, b] {
			if !self.is_joined[run] {
				self.is_joined[run] = true;
				self.in_order.push(run);
			}
		}
	}
}

/// Everything about the wires that's fixed for a round, and the runs and routes it updates.
struct Round<'a> {
	runs: Vec<Run>,
	routes: Polylines,
	/// Interned ids of the two ports each route joins.
	route_ports: Vec<(usize, usize)>,
	half_widths: Vec<f64>,
	/// Empty if no wire ends on a board.
	run_boards: Vec<Option<usize>>,
	run_at: HashMap<(usize, usize), usize>,
	boards: WireBoards,
	obstacles: &'a CorridorObstacles,
	reach: &'a PortReach,
	grid: f64,
}

/// A run's tracks when a channel's tracks are laid out one way.
struct Layout {
	center: f64,
	half_span: f64,
	offsets: Vec<f64>,
}

impl Layout {
	fn tracks(&self, shift: f64, grid: f64) -> Vec<f64> {
		self.offsets.iter().map(|offset| round_to_grid(self.center + offset - self.half_span + shift, grid)).collect()
	}
}

/// The `step`th shift to try: one grid step up, one down, two up and so on.
fn shift_for_step(step: u32, grid: f64) -> f64 {
	let size = (f64::from(step) * 0.5).ceil();
	(if step & 1 == 1 { size } else { -size }) * grid
}

impl Round<'_> {
	fn shares_port(&self, a: usize, b: usize) -> bool {
		let (a, b) = (self.route_ports[a], self.route_ports[b]);
		[a.0, a.1].iter().any(|port| *port == b.0 || *port == b.1)
	}

	/// How far apart two movable runs have to be.
	fn gap(&self, a: usize, b: usize) -> f64 {
		let (route_a, route_b) = (self.runs[a].route, self.runs[b].route);
		if !self.run_boards.is_empty() && matches!((self.run_boards[a], self.run_boards[b]), (Some(x), Some(y)) if x == y) {
			return self.half_widths[route_a] + BOARD_GAP + self.half_widths[route_b];
		}
		LANE_GAP + self.half_widths[route_a] + self.half_widths[route_b]
	}

	fn tracks_keep_gaps(&self, order: &[usize], tracks: &[f64], others: &[usize], mask: Option<&[bool]>) -> bool {
		for (position, &track) in tracks.iter().enumerate() {
			if mask.is_some_and(|mask| !mask[position]) {
				continue;
			}
			let run = order[position];
			let route = self.runs[run].route;
			for &other in others {
				let other_route = self.runs[other].route;
				if other_route == route || self.shares_port(route, other_route) {
					continue;
				}
				if !((self.runs[other].at - track).abs() >= self.gap(run, other) - GAP_TOLERANCE) {
					return false;
				}
			}
		}
		true
	}

	fn overlaps_any(&self, order: &[usize], tracks: &[f64], others: &[usize]) -> bool {
		for (&run, &track) in order.iter().zip(tracks) {
			let this = &self.runs[run];
			for &other in others {
				let that = &self.runs[other];
				if that.route == this.route || self.shares_port(this.route, that.route) || (that.at - track).abs() >= 1.0 {
					continue;
				}
				if self.grid < overlap(this, that) {
					return true;
				}
			}
		}
		false
	}

	/// How many runs of other wires the run and its two legs would cross on this track.
	fn crossings_on_track(&self, run: usize, track: f64) -> f64 {
		let this = &self.runs[run];
		let Some(route) = self.routes.get_index(this.route).map(|(_, route)| route) else {
			return 0.0;
		};
		let segment = this.segment;
		if segment == 0 || segment + 2 >= route.len() {
			return 0.0;
		}
		let horizontal = this.horizontal;
		let (before, from, to, after) = (route[segment - 1], route[segment], route[segment + 1], route[segment + 2]);
		let leg = |at: f64, far: f64| (at, math_min(far, track), math_max(far, track), !horizontal);
		let stretches = [(track, this.low, this.high, horizontal), leg(from.along(horizontal), before.across(horizontal)), leg(to.along(horizontal), after.across(horizontal))];
		let mut count = 0.0;
		for (at, low, high, along_x) in stretches {
			for other in &self.runs {
				if other.route == this.route || other.horizontal == along_x {
					continue;
				}
				if low < other.at && other.at < high && other.low < at && at < other.high {
					count += 1.0;
				}
			}
		}
		count
	}

	/// How much the legs next to this run would overlap other runs, with the run on this track.
	fn leg_overlap(&self, run: usize, track: f64) -> f64 {
		let this = &self.runs[run];
		let mut total = 0.0;
		let neighbours = [(this.segment != 0).then(|| this.segment.wrapping_sub(1)), Some(this.segment + 1)];
		for segment in neighbours.into_iter().flatten() {
			let Some(&neighbour) = self.run_at.get(&(this.route, segment)) else {
				continue;
			};
			let leg = &self.runs[neighbour];
			let (from, to) = if (leg.low - this.at).abs() < 1.0 {
				(track, leg.high)
			} else if (leg.high - this.at).abs() < 1.0 {
				(leg.low, track)
			} else {
				continue;
			};
			let (low, high) = (math_min(from, to), math_max(from, to));
			for other in &self.runs {
				if other.horizontal != leg.horizontal || other.route == leg.route || self.shares_port(leg.route, other.route) {
					continue;
				}
				if (other.at - leg.at).abs() - self.half_widths[leg.route] - self.half_widths[other.route] > OVERLAP_CLEARANCE {
					continue;
				}
				let shared = math_min(high, other.high) - math_max(low, other.low);
				if shared > self.grid {
					total += shared;
				}
			}
		}
		total
	}

	/// How much this run on `track` overlaps others, wherever `position_of` says they are.
	fn run_overlap(&self, run: usize, track: f64, others: &[usize], position_of: impl Fn(usize) -> Option<f64>) -> f64 {
		let this = &self.runs[run];
		let mut total = 0.0;
		for &other in others {
			let that = &self.runs[other];
			if that.route == this.route || self.shares_port(this.route, that.route) {
				continue;
			}
			let Some(position) = position_of(other) else {
				continue;
			};
			if (position - track).abs() - self.half_widths[this.route] - self.half_widths[that.route] > OVERLAP_CLEARANCE {
				continue;
			}
			let shared = overlap(this, that);
			if shared > self.grid {
				total += shared;
			}
		}
		total
	}

	/// Whether this run alone can go to `track`: its legs keep their direction and length, and it doesn't newly pass a
	/// port or newly run into something. Its legs aren't tested against obstacles here.
	fn can_move(&self, run: usize, track: Option<f64>) -> bool {
		let Some(track) = track else {
			return false;
		};
		let this = &self.runs[run];
		if (track - this.at).abs() < 1.0 {
			return false;
		}
		let Some((_, route)) = self.routes.get_index(this.route) else {
			return false;
		};
		let segment = this.segment;
		if segment == 0 || segment + 2 >= route.len() {
			return false;
		}
		let horizontal = this.horizontal;
		if !legs_keep_shape(route, segment, horizontal, track) {
			return false;
		}
		if self.reach.move_newly_passes_port(&this.wire_id, horizontal, this.at, track, this.low, this.high) {
			return false;
		}
		!self.obstacles.around(&this.wire_id).any(|rect| {
			stretch_hits_rect(horizontal, track, this.low, this.high, rect) && !stretch_hits_rect(horizontal, this.at, this.low, this.high, rect)
		})
	}

	/// Whether the kept runs on these tracks stay clear of the runs dropped from the channel.
	fn stays_clear_of_dropped(&self, order: &[usize], keep: &[bool], dropped: &[usize], tracks: &[f64]) -> bool {
		for (position, &run) in order.iter().enumerate() {
			if !keep[position] || dropped.is_empty() {
				continue;
			}
			let this = &self.runs[run];
			let mut closest = f64::INFINITY;
			for &other in dropped {
				let that = &self.runs[other];
				if that.route == this.route || !(self.grid < overlap(this, that)) {
					continue;
				}
				closest = math_min(closest, (tracks[position] - that.at).abs() - self.gap(run, other));
			}
			if !(closest >= -GAP_TOLERANCE) {
				return false;
			}
		}
		true
	}

	fn nudge_channel(&mut self, channel: &[usize], options: &CorridorOptions, moved: &mut JsSet<String>) {
		let grid = self.grid;
		if let Some(scope) = &options.scope_wire_ids
			&& !channel.iter().any(|&run| scope.contains(&self.runs[run].wire_id))
		{
			return;
		}
		let mut order: Vec<usize> = channel.iter().copied().filter(|&run| self.runs[run].movable).collect();
		if order.is_empty() {
			return;
		}
		let mut ats: Vec<f64> = order.iter().map(|&run| self.runs[run].at).collect();
		sort_numbers(&mut ats);
		let tracks_are_distinct = order.len() > 1 && !ats.windows(2).any(|pair| pair[1] - pair[0] < 1.0);
		{
			let runs = &self.runs;
			// Wider and earlier-ending runs go first among equals, so a nested shape keeps its nesting.
			js_sort_by(&mut order, |&right, &left| {
				let (right, left) = (&runs[right], &runs[left]);
				let key = |run: &Run| if tracks_are_distinct { run.at } else { run.middle };
				let difference = key(right) - key(left);
				if difference != 0.0 && !difference.is_nan() {
					return difference < 0.0;
				}
				for difference in [left.low - right.low, left.high - right.high] {
					if difference < 0.0 {
						return true;
					}
					if difference > 0.0 {
						return false;
					}
				}
				match compare_strings(&right.wire_id, &left.wire_id) {
					Ordering::Less => true,
					Ordering::Greater => false,
					Ordering::Equal => right.segment < left.segment,
				}
			});
		}

		let mean = channel.iter().fold(0.0, |total, &run| total + self.runs[run].at) / channel.len() as f64;
		let mut offsets = vec![0.0];
		for pair in order.windows(2) {
			offsets.push(offsets[offsets.len() - 1] + self.gap(pair[0], pair[1]));
		}
		let layout = Layout { center: round_to_grid(mean, grid), half_span: offsets[offsets.len() - 1] * 0.5, offsets };

		let mut in_channel = vec![false; self.runs.len()];
		for &run in channel {
			in_channel[run] = true;
		}
		let low = channel.iter().fold(f64::INFINITY, |low, &run| math_min(low, self.runs[run].low));
		let high = channel.iter().fold(f64::NEG_INFINITY, |high, &run| math_max(high, self.runs[run].high));
		let horizontal = self.runs[channel[0]].horizontal;
		let others: Vec<usize> = (0..self.runs.len())
			.filter(|&run| {
				let that = &self.runs[run];
				!in_channel[run] && that.horizontal == horizontal && grid < math_min(high, that.high) - math_max(low, that.low)
			})
			.collect();
		let fixed: Vec<usize> = channel.iter().copied().filter(|&run| !self.runs[run].movable).collect();

		let Some(mut tracks) = self.choose_tracks(&order, channel, &fixed, &others, &layout) else {
			return;
		};

		let crossings = |round: &Self, runs: &[usize]| runs.iter().zip(&tracks).fold(0.0, |total, (&run, &track)| total + round.crossings_on_track(run, track));
		let as_sorted = crossings(self, &order);
		if as_sorted > 0.0 {
			let reversed: Vec<usize> = order.iter().rev().copied().collect();
			if as_sorted > crossings(self, &reversed) {
				order.reverse();
			}
		}

		let mut keep: Vec<bool> = order.iter().enumerate().map(|(position, &run)| self.can_move(run, tracks.get(position).copied())).collect();
		let position_in_order: HashMap<usize, usize> = order.iter().enumerate().map(|(position, &run)| (run, position)).collect();
		let everything: Vec<usize> = channel.iter().chain(&others).copied().collect();
		let improves: Vec<bool> = order
			.iter()
			.zip(&tracks)
			.map(|(&run, &track)| self.crossings_on_track(run, track) < self.crossings_on_track(run, self.runs[run].at))
			.collect();

		loop {
			let mut any_dropped = false;
			for position in 0..order.len() {
				if !keep[position] {
					continue;
				}
				let run = order[position];
				let track = tracks[position];
				let this = &self.runs[run];
				let lands_on_a_dropped_run = order.iter().enumerate().any(|(other_position, &other)| {
					other_position != position
						&& !keep[other_position]
						&& (self.runs[other].at - track).abs() < 1.0
						&& overlap(this, &self.runs[other]) > grid
				});
				let lands_on_a_neighbour_on_a_board = self.lands_on_other_run_on_board(run, track, &others);

				let current = self.run_overlap(run, this.at, &everything, |other| Some(self.runs[other].at)) + self.leg_overlap(run, this.at);
				let at_track = self.run_overlap(run, track, &everything, |other| {
					let Some(&other_position) = position_in_order.get(&other) else {
						return Some(self.runs[other].at);
					};
					if keep[other_position] {
						return Some(tracks[other_position]);
					}
					let unchanged = self.runs[order[other_position]].at;
					let towards = this.at - unchanged;
					if !(towards.abs() < 1.0) && !improves[position] {
						return Some(self.runs[other].at);
					}
					let moving = sign(track - unchanged);
					if moving == sign(towards) || moving != if other_position < position { 1.0 } else { -1.0 } {
						return Some(self.runs[other].at);
					}
					None
				});
				if lands_on_a_neighbour_on_a_board || lands_on_a_dropped_run || at_track + self.leg_overlap(run, track) > current {
					keep[position] = false;
					any_dropped = true;
				}
			}
			if !any_dropped {
				break;
			}
		}

		let dropped: Vec<usize> = order.iter().zip(&keep).filter(|(_, keep)| !**keep).map(|(&run, _)| run).collect();
		if !dropped.is_empty() && keep.contains(&true) && !self.stays_clear_of_dropped(&order, &keep, &dropped, &tracks) {
			for step in 1..=MOST_SHIFTS {
				let candidate = layout.tracks(shift_for_step(step, grid), grid);
				if self.tracks_keep_gaps(&order, &candidate, &fixed, Some(&keep))
					&& self.tracks_keep_gaps(&order, &candidate, &others, Some(&keep))
					&& self.stays_clear_of_dropped(&order, &keep, &dropped, &candidate)
					&& order.iter().enumerate().all(|(position, &run)| !keep[position] || self.can_move(run, candidate.get(position).copied()))
				{
					tracks = candidate;
					break;
				}
			}
		}

		for (position, &run) in order.iter().enumerate() {
			if !keep[position] {
				continue;
			}
			let track = tracks[position];
			let (route, segment, run_horizontal, was_at) = {
				let this = &self.runs[run];
				(this.route, this.segment, this.horizontal, this.at)
			};
			if let Some((_, points)) = self.routes.get_index_mut(route) {
				for point in points.iter_mut().skip(segment).take(2) {
					if run_horizontal {
						point.y = track;
					} else {
						point.x = track;
					}
				}
			}
			let neighbours = [(segment != 0).then(|| segment.wrapping_sub(1)), Some(segment + 1)];
			for neighbour in neighbours.into_iter().flatten() {
				let Some(&neighbour) = self.run_at.get(&(route, neighbour)) else {
					continue;
				};
				let leg = &mut self.runs[neighbour];
				let (low, high) = if (leg.low - was_at).abs() < 1.0 {
					(track, leg.high)
				} else if (leg.high - was_at).abs() < 1.0 {
					(leg.low, track)
				} else {
					continue;
				};
				leg.low = math_min(low, high);
				leg.high = math_max(low, high);
			}
			self.runs[run].at = track;
			moved.insert(self.runs[run].wire_id.clone());
		}
	}

	/// Tracks for the channel, from where it naturally goes to the shifts that fit. `None` means leave it alone.
	fn choose_tracks(&self, order: &[usize], channel: &[usize], fixed: &[usize], others: &[usize], layout: &Layout) -> Option<Vec<f64>> {
		let grid = self.grid;
		let mut tracks = layout.tracks(0.0, grid);
		let fixed_fit = self.tracks_keep_gaps(order, &tracks, fixed, None);
		if fixed_fit && self.tracks_keep_gaps(order, &tracks, others, None) {
			return Some(tracks);
		}
		let ats: Vec<f64> = order.iter().map(|&run| self.runs[run].at).collect();
		let everything: Vec<usize> = channel.iter().chain(others).copied().collect();
		let overlaps_now = self.overlaps_any(order, &ats, &everything);

		let mut no_overlap = None;
		let mut some_overlap = None;
		let mut had_overlap = false;
		for step in 1..=MOST_SHIFTS {
			let candidate = layout.tracks(shift_for_step(step, grid), grid);
			if !self.tracks_keep_gaps(order, &candidate, fixed, None) {
				continue;
			}
			if self.tracks_keep_gaps(order, &candidate, others, None) {
				no_overlap = None;
				tracks = candidate;
				break;
			}
			if fixed_fit || no_overlap.is_some() {
				continue;
			}
			if !self.overlaps_any(order, &candidate, others) {
				no_overlap = Some(candidate);
				continue;
			}
			had_overlap = true;
			if overlaps_now && some_overlap.is_none() {
				some_overlap = Some(candidate);
			}
		}
		if let Some(found) = no_overlap {
			return Some(found);
		}
		if let Some(found) = some_overlap {
			return Some(found);
		}
		// This also gives up on a shift that was found, if an earlier one overlapped.
		if had_overlap { None } else { Some(tracks) }
	}

	/// Whether moving this run would put it on top of another wire's run where both are inside a board.
	fn lands_on_other_run_on_board(&self, run: usize, track: f64, others: &[usize]) -> bool {
		if self.run_boards.is_empty() {
			return false;
		}
		let this = &self.runs[run];
		for &other in others {
			let that = &self.runs[other];
			let (from, to) = (math_max(this.low, that.low), math_min(this.high, that.high));
			if that.route == this.route || self.shares_port(that.route, this.route) {
				continue;
			}
			if !((that.at - track).abs() < 1.0) || !((that.at - this.at).abs() >= 1.0) || !(to - from > self.grid) {
				continue;
			}
			let (start, end) = if this.horizontal {
				(Point { x: from, y: that.at }, Point { x: to, y: that.at })
			} else {
				(Point { x: that.at, y: from }, Point { x: that.at, y: to })
			};
			if self.boards.keepins.boards.iter().any(|board| segment_within(&board.bounds, start, end)) {
				return true;
			}
		}
		false
	}
}

/// Splits runs into those that really overlap: sorted by where they start, a run past the end of all the current ones
/// starts a new group.
fn split_by_extent(ids: &[usize], runs: &[Run], grid: f64) -> Vec<Vec<usize>> {
	if ids.len() < 2 {
		return vec![ids.to_vec()];
	}
	let mut sorted = ids.to_vec();
	js_sort_by(&mut sorted, |&right, &left| {
		let (right, left) = (&runs[right], &runs[left]);
		let difference = right.low - left.low;
		if difference < 0.0 {
			true
		} else if difference > 0.0 {
			false
		} else {
			right.high < left.high
		}
	});
	let mut groups = Vec::new();
	let mut current = Vec::new();
	let mut earliest_end = f64::INFINITY;
	for run in sorted {
		if !current.is_empty() && runs[run].low > earliest_end - grid {
			groups.push(std::mem::take(&mut current));
			earliest_end = f64::INFINITY;
		}
		current.push(run);
		earliest_end = math_min(earliest_end, runs[run].high);
	}
	if !current.is_empty() {
		groups.push(current);
	}
	groups
}

/// One round of nudging. Hands back the same list if nothing moved.
pub fn nudge(nodes: &[RNode], wires: &WireList, options: &CorridorOptions) -> WireList {
	let grid = options.grid;
	let (followers_of, follower_ids) = parallel_followers(wires);

	let mut routes = Polylines::default();
	let mut route_movable: Vec<bool> = Vec::new();
	let mut route_ports: Vec<(usize, usize)> = Vec::new();
	let mut route_pairs: Vec<usize> = Vec::new();
	let mut interned: JsSet<String> = JsSet::default();
	for wire in wires.iter().filter(|wire| !follower_ids.contains(&wire.id)) {
		let Some(route) = route_with_anchors(nodes, wire) else {
			continue;
		};
		let (index, _) = routes.insert_full(wire.id.clone(), route);
		if index == route_movable.len() {
			route_movable.push(false);
			route_ports.push((0, 0));
			route_pairs.push(0);
		}
		if is_movable(wire, options) {
			route_movable[index] = true;
		}
		let source_port = interned.insert_full(format!("{}.{}", wire.source_node_id, wire.source_port_id)).0;
		let target_port = interned.insert_full(format!("{}.{}", wire.target_node_id, wire.target_port_id)).0;
		route_ports[index] = (source_port, target_port);
		route_pairs[index] = interned.insert_full(node_pair_key(wire)).0;
	}
	let half_widths: Vec<f64> = routes.keys().map(|id| options.lane_half_widths.as_ref().and_then(|widths| widths.get(id)).copied().unwrap_or(0.0)).collect();

	let mut runs = Vec::new();
	for (route_index, (wire_id, route)) in routes.iter().enumerate() {
		for segment in 0..route.len().saturating_sub(1) {
			let (from, to) = (&route[segment], &route[segment + 1]);
			let horizontal = (from.y - to.y).abs() < 1.0;
			if ((from.x - to.x).abs() < 1.0) == horizontal {
				continue;
			}
			let (start, end) = (from.along(horizontal), to.along(horizontal));
			let is_inner = segment != 0 && segment + 3 <= route.len();
			let at = from.across(horizontal);
			runs.push(Run {
				at,
				low: math_min(start, end),
				high: math_max(start, end),
				middle: if is_inner { (route[segment - 1].across(horizontal) + route[segment + 2].across(horizontal)) * 0.5 } else { at },
				route: route_index,
				segment,
				wire_id: wire_id.clone(),
				horizontal,
				movable: route_movable[route_index] && is_inner,
			});
		}
	}
	let run_at: HashMap<(usize, usize), usize> = runs.iter().enumerate().map(|(index, run)| ((run.route, run.segment), index)).collect();

	let boards = WireBoards::build(nodes, wires.iter().map(|wire| WireEnds { id: &wire.id, source_node: &wire.source_node_id, target_node: &wire.target_node_id }));
	let run_boards: Vec<Option<usize>> = if wires.iter().any(|wire| boards.boards_for_wire(&wire.id).is_some()) {
		runs.iter().map(|run| boards.board_around_run(&run.wire_id, run.horizontal, run.at, run.low, run.high)).collect()
	} else {
		Vec::new()
	};

	let mut joined = JoinedRuns::new(runs.len());
	let shares_port = |a: usize, b: usize| {
		let (a, b) = (route_ports[a], route_ports[b]);
		[a.0, a.1].iter().any(|port| *port == b.0 || *port == b.1)
	};
	for first in 0..runs.len() {
		for second in first + 1..runs.len() {
			let (a, b) = (&runs[first], &runs[second]);
			if a.horizontal != b.horizontal || a.route == b.route || !(a.movable || b.movable) {
				continue;
			}
			let on_same_board = !run_boards.is_empty() && matches!((run_boards[first], run_boards[second]), (Some(x), Some(y)) if x == y);
			let reach = if on_same_board { BOARD_GAP } else { LANE_GAP };
			if reach <= (a.at - b.at).abs() || grid >= overlap(a, b) || shares_port(a.route, b.route) {
				continue;
			}
			joined.join(first, second);
		}
	}

	let mut wires_of_pair = vec![0u32; interned.len()];
	let mut route_counted = vec![false; routes.len()];
	for run in &runs {
		if !route_counted[run.route] {
			route_counted[run.route] = true;
			wires_of_pair[route_pairs[run.route]] += 1;
		}
	}
	let same_pair_reach = LANE_GAP * SAME_PAIR_REACH_LANES;
	for _ in 0..runs.len() {
		let mut any_joined = false;
		for first in 0..runs.len() {
			for second in first + 1..runs.len() {
				let (a, b) = (&runs[first], &runs[second]);
				if joined.is_joined[first] == joined.is_joined[second] || a.horizontal != b.horizontal || a.route == b.route || !(a.movable || b.movable) {
					continue;
				}
				let pair = route_pairs[a.route];
				if pair != route_pairs[b.route] || wires_of_pair[pair] < SAME_PAIR_MIN_WIRES || (a.at - b.at).abs() > same_pair_reach {
					continue;
				}
				let shared = overlap(a, b);
				if shared <= grid || math_min(a.high - a.low, b.high - b.low) * 0.5 > shared {
					continue;
				}
				joined.join(first, second);
				any_joined = true;
			}
		}
		if !any_joined {
			break;
		}
	}

	let mut components: JsMap<usize, Vec<usize>> = JsMap::default();
	for &run in &joined.in_order {
		components.entry(union_find_root(&mut joined.parents, run)).or_default().push(run);
	}
	let mut channels: Vec<Vec<usize>> = Vec::new();
	for component in components.values() {
		let mut count: JsMap<usize, u32> = JsMap::default();
		for &run in component {
			*count.entry(runs[run].route).or_insert(0) += 1;
		}
		if count.values().all(|&times| times <= 1) {
			channels.extend(split_by_extent(component, &runs, grid));
			continue;
		}
		// A wire with several runs here: first fit into groups with one run per wire.
		let mut sorted = component.clone();
		js_sort_by(&mut sorted, |&right, &left| {
			let (right, left) = (&runs[right], &runs[left]);
			let difference = right.at - left.at;
			if difference < 0.0 {
				return true;
			}
			if difference > 0.0 {
				return false;
			}
			match compare_strings(&right.wire_id, &left.wire_id) {
				Ordering::Less => true,
				Ordering::Greater => false,
				Ordering::Equal => right.segment < left.segment,
			}
		});
		let mut groups: Vec<Vec<usize>> = Vec::new();
		for run in sorted {
			match groups.iter_mut().find(|group| !group.iter().any(|&member| runs[member].route == runs[run].route)) {
				Some(group) => group.push(run),
				None => groups.push(vec![run]),
			}
		}
		for group in &groups {
			channels.extend(split_by_extent(group, &runs, grid));
		}
	}

	let obstacles = CorridorObstacles::build(nodes, wires);
	let reach = PortReach::build(nodes, wires.iter().map(Rc::as_ref));
	let mut moved = JsSet::default();
	let mut round = Round { runs, routes, route_ports, half_widths, run_boards, run_at, boards, obstacles: &obstacles, reach: &reach, grid };
	for channel in &channels {
		round.nudge_channel(channel, options, &mut moved);
	}
	apply_moved_routes(wires, &round.routes, &moved, &followers_of)
}

/// Nudges until a round changes nothing, within the limit.
pub fn nudge_until_settled(nodes: &[RNode], wires: &WireList, options: &CorridorOptions) -> WireList {
	let mut current = wires.clone();
	for _ in 0..MOST_ROUNDS {
		let next = nudge(nodes, &current, options);
		if Rc::ptr_eq(&next, &current) {
			break;
		}
		current = next;
	}
	current
}

/// What a corridor pass has to keep a wire out of: obstacles, the zones holding neither of its ends, and the walls of
/// the boards it ends on.
#[derive(Clone, Debug, Default)]
pub struct CorridorObstacles {
	rects: Vec<Aabb>,
	zones: ZoneKeepouts,
	zones_for_wire: JsMap<String, Vec<usize>>,
	every_zone: Vec<usize>,
	walls_for_wire: JsMap<String, Vec<Aabb>>,
}

impl CorridorObstacles {
	pub fn build(nodes: &[RNode], wires: &[Rc<RWire>]) -> Self {
		let rects = nodes.iter().filter(|node| is_routing_obstacle(node)).map(|node| node_aabb(node, 0.0)).collect();
		let boards = WireBoards::build(nodes, wires.iter().map(|wire| WireEnds { id: &wire.id, source_node: &wire.source_node_id, target_node: &wire.target_node_id }));
		let zones = ZoneKeepouts::build(nodes);
		let mut zones_for_wire = JsMap::default();
		let mut walls_for_wire = JsMap::default();
		for wire in wires {
			if !zones.narrow.is_empty() {
				zones_for_wire.insert(wire.id.clone(), zones.zones_excluding(&wire.source_node_id, &wire.target_node_id));
			}
			if let Some(ends_on) = boards.boards_for_wire(&wire.id)
				&& !ends_on.is_empty()
			{
				let seam = boards.keepins.seam_between(&wire.source_node_id, &wire.target_node_id);
				let walls = ends_on.iter().flat_map(|&board| boards.keepins.boards[board].walls(seam)).collect();
				walls_for_wire.insert(wire.id.clone(), walls);
			}
		}
		let every_zone = (0..zones.narrow.len()).collect();
		Self { rects, zones, zones_for_wire, every_zone, walls_for_wire }
	}

	/// Everything in this wire's way, in the order it's tested.
	pub fn around(&self, wire_id: &str) -> impl Iterator<Item = &Aabb> {
		let walls = self.walls_for_wire.get(wire_id).map_or(&[][..], Vec::as_slice);
		self.around_without_walls(wire_id).chain(walls)
	}

	/// The same, ignoring whether a wire on a board has to stay on it.
	pub fn around_without_walls(&self, wire_id: &str) -> impl Iterator<Item = &Aabb> {
		let zones = self.zones_for_wire.get(wire_id).unwrap_or(&self.every_zone);
		self.rects.iter().chain(zones.iter().map(|&zone| &self.zones.narrow[zone]))
	}
}
