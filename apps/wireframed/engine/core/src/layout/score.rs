//! How good a set of wire routes looks, judged by length, bends, crossings and overlaps.
//!
//! Routes are judged by their final points, not by the points the router would draw: bends that barely move are dropped,
//! and a diagonal hop is squared off, so nearly-straight wires count as straight here.

use crate::jsinterop::{math_max, math_min};
use crate::routing::geometry::{Point, port_anchor};
use crate::routing::model::{RNode, RWire};

/// Coordinates closer than this count as lined up when a route is cleaned up.
const ALIGNMENT_TOLERANCE: f64 = 2.0;
/// A horizontal segment has to clear a vertical one's ends by this much, and the reverse, to count as crossing it.
const CROSSING_END_CLEARANCE: f64 = 3.0;

/// Two runs are close enough to look like one when they are this far apart.
const NEAR_RUN_DISTANCE: f64 = 7.4;
/// Two runs are drawn on top of each other when they are this far apart.
const COINCIDENT_RUN_DISTANCE: f64 = 1.0;
/// Runs have to share more than this much length before they count as overlapping at all.
const SHORTEST_OVERLAP: f64 = 5.0;

const BEND_PENALTY: f64 = 200.0;
const CROSSING_PENALTY: f64 = 300.0;
const OVERLAP_PENALTY: f64 = 1200.0;

/// What a set of routes scored. Lower `score` is better.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WiringScore {
	pub total_length: f64,
	pub score: f64,
	pub bends: u32,
	pub crossings: u32,
	/// Wires that end up a single straight segment.
	pub straight_wires: u32,
	/// Pairs of wires with nothing in common that run alongside each other.
	pub overlapping_pairs: u32,
	/// How many of those are drawn right on top of each other.
	pub coincident_pairs: u32,
}

/// One piece of a route.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RouteSegment {
	pub start: Point,
	pub end: Point,
	pub is_horizontal: bool,
}

/// Removes vertices lined up on one axis with both neighbours. Each is compared against the last vertex kept.
fn drop_collinear_points(points: &[Point]) -> Vec<Point> {
	if points.len() < 3 {
		return points.to_vec();
	}
	let lined_up = |a: f64, b: f64| (a - b).abs() < ALIGNMENT_TOLERANCE;
	let mut kept = vec![points[0]];
	for pair in points[1..].windows(2) {
		let (point, next) = (pair[0], pair[1]);
		let previous = kept[kept.len() - 1];
		let on_vertical = lined_up(previous.x, point.x) && lined_up(point.x, next.x);
		let on_horizontal = lined_up(previous.y, point.y) && lined_up(point.y, next.y);
		if !on_vertical && !on_horizontal {
			kept.push(point);
		}
	}
	kept.push(points[points.len() - 1]);
	kept
}

/// A wire's route, cleaned up and squared off. Empty if the node or the port at either end is missing.
pub fn wire_final_points(wire: &RWire, nodes: &[RNode]) -> Vec<Point> {
	let Some(source) = port_anchor(nodes, &wire.source_node_id, &wire.source_port_id) else {
		return Vec::new();
	};
	let Some(target) = port_anchor(nodes, &wire.target_node_id, &wire.target_port_id) else {
		return Vec::new();
	};
	let midpoints = wire.midpoints.as_deref().unwrap_or_default();
	let mut route = Vec::with_capacity(midpoints.len() + 2);
	route.push(source);
	route.extend(midpoints.iter().map(|midpoint| Point { x: midpoint.x, y: midpoint.y }));
	route.push(target);
	let cleaned = drop_collinear_points(&route);

	let mut squared = vec![cleaned[0]];
	for &point in &cleaned[1..] {
		let previous = squared[squared.len() - 1];
		if (previous.x - point.x).abs() > ALIGNMENT_TOLERANCE && (previous.y - point.y).abs() > ALIGNMENT_TOLERANCE {
			squared.push(Point { x: point.x, y: previous.y });
		}
		squared.push(point);
	}
	drop_collinear_points(&squared)
}

pub fn route_segments(points: &[Point]) -> Vec<RouteSegment> {
	points
		.windows(2)
		.map(|pair| RouteSegment { start: pair[0], end: pair[1], is_horizontal: (pair[0].y - pair[1].y).abs() < ALIGNMENT_TOLERANCE })
		.collect()
}

/// Whether a horizontal segment crosses a vertical one, away from both of their ends.
fn segments_cross(horizontal: &RouteSegment, vertical: &RouteSegment) -> bool {
	let y = horizontal.start.y;
	let x = vertical.start.x;
	let left = math_min(horizontal.start.x, horizontal.end.x) + CROSSING_END_CLEARANCE;
	let right = math_max(horizontal.start.x, horizontal.end.x) - CROSSING_END_CLEARANCE;
	let top = math_min(vertical.start.y, vertical.end.y) + CROSSING_END_CLEARANCE;
	let bottom = math_max(vertical.start.y, vertical.end.y) - CROSSING_END_CLEARANCE;
	top < y && left < x && x < right && y < bottom
}

/// How many times these wires cross. Wires in the same bundle are meant to run together, so they don't count.
pub fn count_crossings(routes: &[(&RWire, Vec<RouteSegment>)]) -> u32 {
	let mut crossings = 0;
	for (index, (wire, segments)) in routes.iter().enumerate() {
		for (other_wire, other_segments) in &routes[index + 1..] {
			if wire.bundle_id.is_some() && wire.bundle_id == other_wire.bundle_id {
				continue;
			}
			for segment in segments {
				for other in other_segments {
					if segment.is_horizontal == other.is_horizontal {
						continue;
					}
					let (horizontal, vertical) = if segment.is_horizontal { (segment, other) } else { (other, segment) };
					crossings += u32::from(segments_cross(horizontal, vertical));
				}
			}
		}
	}
	crossings
}

/// How far two spans along one axis overlap. Negative if there's a gap.
fn span_overlap(a_start: f64, a_end: f64, b_start: f64, b_end: f64) -> f64 {
	let start = math_max(math_min(a_start, a_end), math_min(b_start, b_end));
	let end = math_min(math_max(a_start, a_end), math_max(b_start, b_end));
	end - start
}

/// The longest stretch where two routes run side by side, within `distance` of each other. Never below zero.
pub fn longest_parallel_run(a: &[Point], b: &[Point], distance: f64) -> f64 {
	let is_level = |start: Point, end: Point| (start.y - end.y).abs() < 1.0;
	let mut longest = 0.0;
	for first in a.windows(2) {
		let first_level = is_level(first[0], first[1]);
		for second in b.windows(2) {
			if first_level != is_level(second[0], second[1]) {
				continue;
			}
			let (apart, overlap) = if first_level {
				((first[0].y - second[0].y).abs(), span_overlap(first[0].x, first[1].x, second[0].x, second[1].x))
			} else {
				((first[0].x - second[0].x).abs(), span_overlap(first[0].y, first[1].y, second[0].y, second[1].y))
			};
			if apart > distance {
				continue;
			}
			longest = math_max(longest, overlap);
		}
	}
	longest
}

/// Scores the routes of these wires. Wires with no usable route are left out.
pub fn score_wiring(nodes: &[RNode], wires: &[&RWire]) -> WiringScore {
	let mut result = WiringScore::default();
	let mut finished: Vec<(&RWire, Vec<Point>)> = Vec::new();
	for &wire in wires {
		let points = wire_final_points(wire, nodes);
		if points.len() < 2 {
			continue;
		}
		for segment in points.windows(2) {
			result.total_length = result.total_length + (segment[1].x - segment[0].x).abs() + (segment[1].y - segment[0].y).abs();
		}
		let bends = points.len() as u32 - 2;
		result.bends += bends;
		result.straight_wires += u32::from(bends == 0);
		finished.push((wire, points));
	}

	let routes: Vec<(&RWire, Vec<RouteSegment>)> = finished.iter().map(|(wire, points)| (*wire, route_segments(points))).collect();
	result.crossings = count_crossings(&routes);

	let ends = |wire: &RWire| [format!("{}:{}", wire.source_node_id, wire.source_port_id), format!("{}:{}", wire.target_node_id, wire.target_port_id)];
	for (index, (wire, points)) in finished.iter().enumerate() {
		let wire_ends = ends(wire);
		for (other_wire, other_points) in &finished[index + 1..] {
			if ends(other_wire).iter().any(|end| wire_ends.contains(end)) {
				continue;
			}
			if longest_parallel_run(points, other_points, NEAR_RUN_DISTANCE) <= SHORTEST_OVERLAP {
				continue;
			}
			result.overlapping_pairs += 1;
			result.coincident_pairs += u32::from(longest_parallel_run(points, other_points, COINCIDENT_RUN_DISTANCE) > SHORTEST_OVERLAP);
		}
	}

	result.score = result.total_length
		+ f64::from(result.bends) * BEND_PENALTY
		+ f64::from(result.crossings) * CROSSING_PENALTY
		+ f64::from(result.overlapping_pairs) * OVERLAP_PENALTY;
	result
}
