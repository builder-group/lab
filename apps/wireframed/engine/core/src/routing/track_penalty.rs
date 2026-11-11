//! What it costs to put a run of a wire on a given track: crossings, other wires close by, zones and ports.
//!
//! The corridor passes after nesting and nudging compare tracks with this, so the runs are kept apart from the routes
//! and refreshed with [`TrackPenalties::set_routes`] as those change.

use crate::jsinterop::{math_max, math_min};
use crate::routing::board_keepins::{WireBoards, WireEnds};
use crate::routing::geometry::{Aabb, Point, port_anchor};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{RNode, RWire};
use crate::routing::zone_keepouts::ZoneKeepouts;

const FREE_REACH: f64 = 12.0;
const BOARD_REACH: f64 = 10.0;
/// A crossing costs 1, and this much more over a stretch that close to the run's end.
const CROSSING_NEAR_END: f64 = 40.0;
const CROSSING_NEAR_END_COST: f64 = 0.5;
const SHARED_TRACK_COST: f64 = 50.0;
const LONG_SIDE_BY_SIDE_COST: f64 = 25.0;
const LONG_SIDE_BY_SIDE: f64 = 200.0;
const MIN_SHARED_FOR_CROWDING: f64 = 20.0;
const MIN_SHARED_FOR_SAME_TRACK: f64 = 2.0;
const ZONE_REACH: f64 = 20.0;
const ZONE_COST: f64 = 1.5;
const PORT_COST: f64 = 100.0;
const CLOSE_PARALLEL_REACH: f64 = 7.4;

/// A straight piece of a route. `low_continues` says whether the wire goes on past that end.
#[derive(Clone, Debug, PartialEq)]
pub struct PenaltyRun {
	pub at: f64,
	pub low: f64,
	pub high: f64,
	pub half_width: f64,
	pub wire: usize,
	pub low_continues: bool,
	pub high_continues: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PenaltyPort {
	pub position: Point,
	pub reach: f64,
	pub node: usize,
}

#[derive(Clone, Debug)]
pub struct TrackPenalties {
	zones: ZoneKeepouts,
	half_widths: JsMap<String, f64>,
	widest_half_width: f64,
	wire_index: JsSet<String>,
	/// The nodes at a wire's ends. Only wires from the diagram have them; others are known by their routes alone.
	wire_ends: Vec<Option<(usize, usize)>>,
	wire_half_widths: Vec<f64>,
	wire_zones: Vec<Vec<usize>>,
	pub horizontal_runs: Vec<PenaltyRun>,
	pub vertical_runs: Vec<PenaltyRun>,
	pub ports_by_x: Vec<PenaltyPort>,
	pub ports_by_y: Vec<PenaltyPort>,
	boards: WireBoards,
	any_wire_on_board: bool,
}

/// `first index with at >= value`, by bisecting: NaN ats make this differ from a linear scan.
fn first_at_or_after(runs: &[PenaltyRun], value: f64) -> usize {
	let (mut low, mut high) = (0, runs.len());
	while low < high {
		let middle = (low + high) >> 1;
		if runs[middle].at < value {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	low
}

impl TrackPenalties {
	pub fn build<'a>(
		nodes: &[RNode],
		wires: &[&RWire],
		routes: impl IntoIterator<Item = (&'a str, Vec<Point>)>,
		half_widths: Option<&JsMap<String, f64>>,
	) -> Self {
		let half_widths = half_widths.cloned().unwrap_or_default();
		let widest_half_width = half_widths.values().fold(0.0, |widest: f64, &width| if width > widest { width } else { widest });
		let boards = WireBoards::build(nodes, wires.iter().map(|wire| WireEnds { id: &wire.id, source_node: &wire.source_node_id, target_node: &wire.target_node_id }));

		let mut node_index: JsSet<String> = JsSet::default();
		let mut ports = Vec::new();
		for node in nodes {
			let reach = if boards.keepins.board_of(&node.id).is_some() { BOARD_REACH } else { FREE_REACH };
			for port in &node.ports {
				if let Some(position) = port_anchor(nodes, &node.id, &port.id) {
					let node = node_index.insert_full(node.id.clone()).0;
					ports.push(PenaltyPort { position, reach, node });
				}
			}
		}
		let mut ports_by_x = ports.clone();
		js_sort_by(&mut ports_by_x, |right, left| right.position.x < left.position.x);
		let mut ports_by_y = ports;
		js_sort_by(&mut ports_by_y, |right, left| right.position.y < left.position.y);

		let any_wire_on_board = wires.iter().any(|wire| boards.boards_for_wire(&wire.id).is_some());
		let mut penalties = Self {
			zones: ZoneKeepouts::build(nodes),
			half_widths,
			widest_half_width,
			wire_index: JsSet::default(),
			wire_ends: Vec::new(),
			wire_half_widths: Vec::new(),
			wire_zones: Vec::new(),
			horizontal_runs: Vec::new(),
			vertical_runs: Vec::new(),
			ports_by_x,
			ports_by_y,
			boards,
			any_wire_on_board,
		};
		for wire in wires {
			let index = penalties.index_of_wire(&wire.id);
			let source = node_index.insert_full(wire.source_node_id.clone()).0;
			let target = node_index.insert_full(wire.target_node_id.clone()).0;
			penalties.wire_ends[index] = Some((source, target));
			if !penalties.zones.narrow.is_empty() {
				penalties.wire_zones[index] = penalties.zones.zones_excluding(&wire.source_node_id, &wire.target_node_id);
			}
		}
		penalties.set_routes(routes);
		penalties
	}

	fn index_of_wire(&mut self, wire_id: &str) -> usize {
		if let Some(index) = self.wire_index.get_index_of(wire_id) {
			return index;
		}
		let (index, _) = self.wire_index.insert_full(wire_id.to_string());
		self.wire_ends.push(None);
		self.wire_half_widths.push(self.half_widths.get(wire_id).copied().unwrap_or(0.0));
		self.wire_zones.push(Vec::new());
		index
	}

	/// Replaces the runs with those of these routes. A wire not seen before is added.
	pub fn set_routes<'a>(&mut self, routes: impl IntoIterator<Item = (&'a str, Vec<Point>)>) {
		self.horizontal_runs.clear();
		self.vertical_runs.clear();
		for (wire_id, route) in routes {
			let wire = self.index_of_wire(wire_id);
			if route.len() < 2 {
				continue;
			}
			let half_width = self.wire_half_widths[wire];
			for segment in 0..route.len() - 1 {
				let (from, to) = (route[segment], route[segment + 1]);
				let horizontal = (from.y - to.y).abs() < 1.0;
				if ((from.x - to.x).abs() < 1.0) == horizontal {
					continue;
				}
				let (start, end, at) = if horizontal { (from.x, to.x, from.y) } else { (from.y, to.y, from.x) };
				let ascending = if horizontal { end >= start } else { start <= end };
				let (has_before, has_after) = (segment != 0, route.len() > segment + 2);
				let run = PenaltyRun {
					at,
					low: math_min(start, end),
					high: math_max(start, end),
					half_width,
					wire,
					low_continues: if ascending { has_before } else { has_after },
					high_continues: if ascending { has_after } else { has_before },
				};
				if horizontal {
					self.horizontal_runs.push(run);
				} else {
					self.vertical_runs.push(run);
				}
			}
		}
		self.horizontal_runs.sort_by(|a, b| a.at.total_cmp(&b.at));
		self.vertical_runs.sort_by(|a, b| a.at.total_cmp(&b.at));
	}

	fn is_ignored(&self, other: usize, this: Option<usize>, exempt: Option<&JsSet<String>>) -> bool {
		this == Some(other) || exempt.is_some_and(|exempt| self.wire_index.get_index(other).is_some_and(|id| exempt.contains(id)))
	}

	fn join_same_nodes(&self, a: usize, b: usize) -> bool {
		match (self.wire_ends[a], self.wire_ends[b]) {
			(Some((a0, a1)), Some((b0, b1))) => (a0 == b0 && a1 == b1) || (a0 == b1 && b0 == a1),
			_ => false,
		}
	}

	/// The cost of this wire having a run on `track`, from `low` to `high`. Wires in `exempt` don't count.
	pub fn penalty(&self, wire_id: &str, horizontal: bool, low: f64, high: f64, track: f64, exempt: Option<&JsSet<String>>) -> f64 {
		let this = self.wire_index.get_index_of(wire_id);
		let (crossing_runs, parallel_runs) = if horizontal { (&self.vertical_runs, &self.horizontal_runs) } else { (&self.horizontal_runs, &self.vertical_runs) };
		let mut cost = 0.0;

		let first = first_at_or_after(crossing_runs, low + 0.5);
		for run in &crossing_runs[first..] {
			if run.at >= high - 0.5 || self.is_ignored(run.wire, this, exempt) {
				continue;
			}
			if !(track > run.low + 0.5) || !(track < run.high - 0.5) {
				continue;
			}
			cost += 1.0;
			if this.is_some_and(|this| self.join_same_nodes(this, run.wire)) {
				continue;
			}
			let mut from_an_end = math_min((run.at - low).abs(), (high - run.at).abs());
			if run.low_continues {
				from_an_end = math_min(from_an_end, track - run.low);
			}
			if run.high_continues {
				from_an_end = math_min(from_an_end, run.high - track);
			}
			if from_an_end < CROSSING_NEAR_END {
				cost += (from_an_end / -CROSSING_NEAR_END + 1.0) * CROSSING_NEAR_END_COST;
			}
		}

		let half_width = match this {
			Some(this) => self.wire_half_widths[this],
			None => self.half_widths.get(wire_id).copied().unwrap_or(0.0),
		};
		let on_board = self.any_wire_on_board && self.boards.board_around_run(wire_id, horizontal, track, low, high).is_some();
		let (close, crowded) = if on_board { (5.0, 10.0) } else { (10.0, 25.0) };

		let search = half_width + crowded + self.widest_half_width;
		let start = first_at_or_after(parallel_runs, track - search);
		for run in &parallel_runs[start..] {
			if run.at > track + search {
				break;
			}
			if self.is_ignored(run.wire, this, exempt) {
				continue;
			}
			let shared = math_min(high, run.high) - math_max(low, run.low);
			let gap = (run.at - track).abs() - half_width - run.half_width;
			if gap <= 1.0 {
				if shared > MIN_SHARED_FOR_SAME_TRACK {
					cost += SHARED_TRACK_COST;
				}
				continue;
			}
			let is_long = shared > LONG_SIDE_BY_SIDE;
			if is_long && gap < close {
				cost += LONG_SIDE_BY_SIDE_COST;
				continue;
			}
			if !(shared > MIN_SHARED_FOR_CROWDING) {
				continue;
			}
			if let Some(this) = this {
				if self.join_same_nodes(this, run.wire) {
					continue;
				}
				if !is_long && let (Some(a), Some(b)) = (self.wire_ends[this], self.wire_ends[run.wire]) && (a.1 == b.1 || a.1 == b.0 || b.1 == a.0 || b.0 == a.0) {
					continue;
				}
			}
			let mut crowding = 1.0 - gap / crowded;
			if on_board && !crowding.is_nan() && crowding <= 0.0 {
				crowding = 0.0;
			}
			cost += crowding + crowding;
		}

		let own_ends = this.and_then(|this| self.wire_ends[this]);
		if let (Some(_), Some(this)) = (own_ends, this) {
			for &zone in &self.wire_zones[this] {
				cost += self.zone_cost(&self.zones.narrow[zone], horizontal, low, high, track);
			}
		}

		let (ports, along, across): (&[PenaltyPort], fn(&PenaltyPort) -> f64, fn(&PenaltyPort) -> f64) = if horizontal {
			(&self.ports_by_x, |port| port.position.x, |port| port.position.y)
		} else {
			(&self.ports_by_y, |port| port.position.y, |port| port.position.x)
		};
		let (mut first, mut end) = (0, ports.len());
		while first < end {
			let middle = (first + end) >> 1;
			if along(&ports[middle]) < low + 0.5 {
				first = middle + 1;
			} else {
				end = middle;
			}
		}
		for port in &ports[first..] {
			if along(port) >= high - 0.5 {
				break;
			}
			if own_ends.is_some_and(|(source, target)| port.node == source || port.node == target) {
				continue;
			}
			if port.reach > (across(port) - track).abs() {
				cost += PORT_COST;
			}
		}
		cost
	}

	/// How many wires a stretch of this one crosses.
	pub fn crossings(&self, wire_id: &str, horizontal: bool, low: f64, high: f64, track: f64) -> f64 {
		let this = self.wire_index.get_index_of(wire_id);
		let runs = if horizontal { &self.vertical_runs } else { &self.horizontal_runs };
		let mut count = 0.0;
		for run in &runs[first_at_or_after(runs, low + 0.5)..] {
			if run.at >= high - 0.5 {
				break;
			}
			if self.is_ignored(run.wire, this, None) {
				continue;
			}
			if track > run.low + 0.5 && track < run.high - 0.5 {
				count += 1.0;
			}
		}
		count
	}

	/// How many other wires' runs go alongside this stretch, close enough to crowd it.
	pub fn close_parallels(&self, wire_id: &str, horizontal: bool, low: f64, high: f64, track: f64) -> u32 {
		let this = self.wire_index.get_index_of(wire_id);
		let runs = if horizontal { &self.horizontal_runs } else { &self.vertical_runs };
		let mut count = 0;
		for run in &runs[first_at_or_after(runs, track - CLOSE_PARALLEL_REACH)..] {
			if run.at > track + CLOSE_PARALLEL_REACH {
				break;
			}
			if this == Some(run.wire) {
				continue;
			}
			if math_min(high, run.high) - math_max(low, run.low) > MIN_SHARED_FOR_SAME_TRACK {
				count += 1;
			}
		}
		count
	}

	fn zone_cost(&self, zone: &Aabb, horizontal: bool, low: f64, high: f64, track: f64) -> f64 {
		let (across, across_size, along, along_size) = if horizontal { (zone.y, zone.height, zone.x, zone.width) } else { (zone.x, zone.width, zone.y, zone.height) };
		let far = across + across_size;
		if across + 0.5 < track && track < far - 0.5 {
			return 0.0;
		}
		let distance = if track <= across { across - track } else { track - far };
		if distance >= ZONE_REACH {
			return 0.0;
		}
		if math_min(high, along + along_size) - math_max(low, along) > MIN_SHARED_FOR_SAME_TRACK {
			(distance / -ZONE_REACH + 1.0) * ZONE_COST
		} else {
			0.0
		}
	}
}
