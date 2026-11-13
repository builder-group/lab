//! Where a bundle's spine can run, given the routes its strands already take, and laying its wires along it.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde::{Deserialize, Serialize};

use crate::jsinterop::{math_hypot, math_max, math_min, number_to_string};
use crate::layout::tidy::RoutingResult;
use crate::routing::bundle_model::{BundleMember, LoomBundle, RoutingDiagram, coherent_bundles, loom_bundles, normalized_route, raw_route, starts_where_it_ends};
use crate::routing::js_collections::js_sort_by;
use crate::routing::geometry::{
	Aabb, Point, Side, arc_at_closest_point, find_node, is_routing_obstacle, js_round, node_aabb, point_seg_dist, polyline_length, port_anchor, port_exit_side, round_to_grid,
	sub_polyline,
};
use crate::routing::model::{BundleSpec, Midpoint, RNode, RWire};
use crate::routing::orth_polyline::normalize_orth_polyline;
use crate::routing::route_all::{BakeArgs, SharedWires, share_wires};

/// An offset smaller than this leaves a polyline where it is.
const OFFSET_TOO_SMALL: f64 = 1e-6;
/// Closer than this on both axes, two points are in the same place, and on one axis they're lined up.
const POINT_LIKE: f64 = 0.5;
/// Two routes overlapping by no more than this aren't running together.
const RUN_OVERLAP: f64 = 2.0;
/// How close a bake lets a stretch run alongside another wire.
const RUN_CLEARANCE: f64 = 4.0;
/// How far a stub reaches out of its port, and how far from the ribbon a joining lane stays.
const STUB_LENGTH: f64 = 40.0;
/// How far out of line a stub can be before it needs a lane to join the ribbon.
const LINED_UP: f64 = 1.0;
/// How near a hand-placed bend has to be to a ribbon to count as on it.
const MANUAL_ON_RIBBON: f64 = 6.0;
/// How far a stretch can slide to get off another wire.
const SLIDE_REACH: f64 = 40.0;
/// How far a slid stretch stays from the stretches around it.
const ROOM_BETWEEN_BENDS: f64 = 5.0;
const ROOM_AFTER_STUB: f64 = 20.0;

/// How many times a spine can grow, and how much clear space each attempt tries leaving beyond `DEFAULT_END_INSET`.
const GROW_ROUNDS: u32 = 4;
const EXTRA_HOLD_BACKS: [f64; 4] = [0.0, 25.0, 50.0, 100.0];
/// A grown spine has to be longer than the old one by more than this.
const GROWTH_NEEDED: f64 = 0.5;
/// How far a spine segment can move to get off another wire, and the shortest one that bothers.
const SPREAD_REACH: f64 = 80.0;
const SHORTEST_SPREAD_SEGMENT: f64 = 10.0;
/// How far along a spine to step while finding where its strands join it, before refining that to the unit.
const KEPT_STEP: f64 = 10.0;
const OUTWARD_STEP: f64 = 10.0;
/// How far an end of a bundle a user has placed can be from the span and still shorten it.
const PLACED_REACH: f64 = 90.0;
/// How close a new span's end has to be to the old spine's end to be moved onto it.
const SNAP_ACROSS: f64 = 8.0;
const SNAP_ALONG: f64 = 60.0;

/// A jog up to this long between two runs doesn't separate them.
const LONGEST_JOG: f64 = 30.0;
/// How far apart two routes' runs can be and still be running together.
const RUNS_TOGETHER: f64 = 50.0;
/// Two runs have to overlap by this share of the shorter, up to `MOST_OVERLAP_NEEDED`, to be running together.
const OVERLAP_SHARE: f64 = 0.15;
const MOST_OVERLAP_NEEDED: f64 = 20.0;
/// How much of a span's ends is held back for wires to join, unless asked otherwise.
pub(crate) const DEFAULT_END_INSET: f64 = 45.0;
/// A span is at least this far from its lane's ends, if the lane's long enough.
const LANE_END_ROOM: f64 = 10.0;
/// How far a span's ends step back at a time, getting out of an obstacle.
const OBSTACLE_STEP: f64 = 4.0;
/// A span's end segment shorter than this is just a wire turning to reach it.
const SHORTEST_END_SEGMENT: f64 = 40.0;

/// A spine is sampled at least this many times along its length, and otherwise at least every `COVER_SAMPLE_SPACING`.
const MIN_COVER_SAMPLES: f64 = 12.0;
const COVER_SAMPLE_SPACING: f64 = 10.0;
/// How far outside its own lane a strand can stray and still be covering the spine.
const COVER_SLACK: f64 = 6.0;

/// How far past the spine's end the search for a corridor looks at a time, and how far it goes at most.
const WALK_STEP: f64 = 5.0;
const LONGEST_WALK: f64 = 2000.0;
/// How far strands can spread and still count as running together, when growing a spine.
const SPREAD_LIMIT: f64 = 50.0;
/// How close a strand's end has to be to the corridor for the corridor to stop there.
const END_REACH: f64 = 90.0;
/// A step shorter than this has no direction, and a segment with a squared length below it no projection.
const NO_DIRECTION: f64 = 1e-9;
/// Strands more than this far apart at the start of a walk have an order, and swapping it ends the walk.
const ORDER_TOLERANCE: f64 = 1.0;
/// A squared length below this is a point, for `distance_to_polyline`.
const DEGENERATE_SQUARED_LENGTH: f64 = 1e-6;

/// A span is left alone if strands reach to within this of both of its ends.
const END_MARGIN: f64 = 2.0;
/// Where strands stop short of a span's end, it's cut back this much further, to leave them room to join.
const JOIN_ROOM: f64 = 40.0;
/// A span shorter than this after cutting isn't worth having.
const SHORTEST_SPAN: f64 = 60.0;

/// Takes out points where a route doubles straight back on itself.
pub(crate) fn drop_backtracks(points: &[Point]) -> Vec<Point> {
	if points.len() < 3 {
		return points.to_vec();
	}
	// NaN and zero stay as they are, as `Math.sign` leaves them.
	let sign = |value: f64| if value > 0.0 { 1.0 } else if value < 0.0 { -1.0 } else { value };
	let mut kept = vec![points[0]];
	for &point in &points[1..] {
		while kept.len() >= 2 {
			let (before, last) = (kept[kept.len() - 2], kept[kept.len() - 1]);
			let (out_x, out_y) = (sign(point.x - last.x), sign(point.y - last.y));
			let (in_x, in_y) = (sign(last.x - before.x), sign(last.y - before.y));
			let reverses = out_x * in_x + out_y * in_y < 0.0;
			let turns = out_y * in_x - out_x * in_y != 0.0;
			if !reverses || turns {
				break;
			}
			kept.pop();
		}
		kept.push(point);
	}
	kept
}

/// Distance to a segment, treating a very short one as a point, unlike `point_seg_dist`.
fn distance_to_short_segment(point: Point, start: Point, end: Point) -> f64 {
	let (dx, dy) = (end.x - start.x, end.y - start.y);
	let squared_length = dx * dx + dy * dy;
	let along = if squared_length < DEGENERATE_SQUARED_LENGTH {
		0.0
	} else {
		math_max(0.0, math_min(1.0, ((point.x - start.x) * dx + (point.y - start.y) * dy) / squared_length))
	};
	math_hypot(start.x + dx * along - point.x, start.y + dy * along - point.y)
}

/// Distance to a polyline. With no segments it's infinite, so nothing is near it.
fn distance_to_polyline(point: Point, polyline: &[Point]) -> f64 {
	polyline.windows(2).fold(f64::INFINITY, |nearest, segment| math_min(nearest, distance_to_short_segment(point, segment[0], segment[1])))
}

/// Signed distance from `point` to the closest part of a route, measured across a direction of travel.
/// The first of two equally close segments wins.
fn sideways_offset(point: Point, route: &[Point], along: Point) -> f64 {
	let mut offset = 0.0;
	let mut nearest = f64::INFINITY;
	for segment in route.windows(2) {
		let (dx, dy) = (segment[1].x - segment[0].x, segment[1].y - segment[0].y);
		let squared_length = dx * dx + dy * dy;
		let fraction = if squared_length < NO_DIRECTION {
			0.0
		} else {
			math_max(0.0, math_min(1.0, (dx * (point.x - segment[0].x) + dy * (point.y - segment[0].y)) / squared_length))
		};
		let (closest_x, closest_y) = (segment[0].x + dx * fraction, segment[0].y + dy * fraction);
		let distance = math_hypot(point.x - closest_x, point.y - closest_y);
		if nearest > distance {
			offset = along.x * (closest_y - point.y) - along.y * (closest_x - point.x);
			nearest = distance;
		}
	}
	offset
}

/// Whether two strands more than `ORDER_TOLERANCE` apart at the start have since swapped sides.
fn order_has_swapped(start: &[f64], now: &[f64]) -> bool {
	start.iter().enumerate().any(|(first, &start_first)| {
		start.iter().enumerate().any(|(second, &start_second)| start_second - ORDER_TOLERANCE > start_first && now[first] > now[second] + ORDER_TOLERANCE)
	})
}

fn is_inside(point: Point, area: &Aabb) -> bool {
	point.x > area.x && point.x < area.x + area.width && point.y > area.y && point.y < area.y + area.height
}

/// A strand's route carried on past the end of the spine, with its start moved onto `anchor`.
fn route_beyond(route: &[Point], anchor: Point, inward: Point) -> Vec<Point> {
	let anchor_arc = arc_at_closest_point(route, anchor.x, anchor.y);
	let beyond = if anchor_arc >= arc_at_closest_point(route, inward.x, inward.y) {
		sub_polyline(route, anchor_arc, polyline_length(route))
	} else {
		let mut back_to_start = sub_polyline(route, 0.0, anchor_arc);
		back_to_start.reverse();
		back_to_start
	};
	let Some(&first) = beyond.first().filter(|_| beyond.len() >= 2) else {
		return Vec::new();
	};
	let (shift_x, shift_y) = (anchor.x - first.x, anchor.y - first.y);
	beyond.iter().map(|point| Point { x: point.x + shift_x, y: point.y + shift_y }).collect()
}

/// How far along `path` the strands all stay together. `routes` are every strand's route and how far it sits from
/// the centre of the bundle, and `own` is the one being followed.
fn walk_along(path: &[Point], routes: &[(Vec<Point>, f64)], own: usize, spine: &[Point], anchor: Point, obstacles: &[Aabb], spread_limit: f64) -> f64 {
	let longest = math_min(polyline_length(path), LONGEST_WALK);
	let mut walked = 0.0;
	let mut previous = anchor;
	let mut order_at_start: Option<Vec<f64>> = None;
	let mut arc = WALK_STEP;
	while arc <= longest {
		let stretch = sub_polyline(path, arc, arc);
		let Some(&point) = stretch.first() else {
			break;
		};
		let own_offset = routes[own].1;
		let strands_together = routes
			.iter()
			.enumerate()
			.all(|(index, (route, offset))| index == own || distance_to_polyline(point, route) <= spread_limit + (offset + own_offset));
		if !strands_together {
			break;
		}
		// Anywhere near the spine still counts as the spine, however far along it has got.
		if distance_to_polyline(point, spine) < spread_limit && math_hypot(point.x - anchor.x, point.y - anchor.y) > spread_limit {
			break;
		}
		if obstacles.iter().any(|obstacle| is_inside(point, obstacle)) {
			break;
		}

		let (step_x, step_y) = (point.x - previous.x, point.y - previous.y);
		let step = math_hypot(step_x, step_y);
		let along = if step < NO_DIRECTION { Point { x: 0.0, y: 0.0 } } else { Point { x: step_x / step, y: step_y / step } };
		let order: Vec<f64> = routes.iter().map(|(route, _)| sideways_offset(point, route, along)).collect();
		match &order_at_start {
			// Stays the first point's, rather than following the walk, so a slow drift is still caught.
			Some(start) => {
				if order_has_swapped(start, &order) {
					break;
				}
			}
			None => order_at_start = Some(order),
		}

		walked = arc;
		previous = point;
		arc = walked + WALK_STEP;
	}
	walked
}

/// Points carrying the spine on from one end, along whichever strand stays with the others longest. Empty if any
/// strand has no route, or there aren't two strands to speak of.
fn grown_end(spine: &[Point], bundle: &LoomBundle, nodes: &[RNode], from_end: bool, spread_limit: f64) -> Vec<Point> {
	if spine.len() < 2 {
		return Vec::new();
	}
	let (anchor, inward) = if from_end { (spine[spine.len() - 1], spine[spine.len() - 2]) } else { (spine[0], spine[1]) };

	let mut routes = Vec::with_capacity(bundle.members.len());
	for member in &bundle.members {
		let Some(route) = normalized_route(member.lead, nodes) else {
			return Vec::new();
		};
		routes.push((route, member.offset.abs()));
	}
	if routes.len() < 2 {
		return Vec::new();
	}

	let clearance = bundle.total_width * 0.5 + 1.0;
	let obstacles: Vec<Aabb> = nodes.iter().filter(|node| is_routing_obstacle(node)).map(|node| node_aabb(node, clearance)).collect();

	let mut best = Vec::new();
	let mut best_walk = 0.0;
	for (own, (route, _)) in routes.iter().enumerate() {
		let path = route_beyond(route, anchor, inward);
		if path.is_empty() {
			continue;
		}
		let walked = walk_along(&path, &routes, own, spine, anchor, &obstacles, spread_limit);
		if walked > best_walk {
			best = sub_polyline(&path, 0.0, walked);
			best_walk = walked;
		}
	}
	if best.len() >= 2 { best[1..].to_vec() } else { Vec::new() }
}

/// What's left of a span once it stops where the strands do.
#[derive(Clone, Debug, PartialEq)]
pub enum SpanTrim {
	/// The strands use all of it.
	Whole,
	Cut(Vec<Point>),
	/// Too little of it is shared to be worth keeping.
	TooShort,
}

/// Cuts a span back to the part all of a bundle's strands share, with room left at each end for them to join it.
///
/// A strand contributes the range of the span between the points closest to its ends. With `reach`, only an end
/// within that distance of the span counts, so a strand that leaves the span early doesn't shorten it.
pub fn trim_span_to_members(span: &[Point], bundle: &LoomBundle, nodes: &[RNode], reach: Option<f64>) -> SpanTrim {
	let total = polyline_length(span);
	let mut start: f64 = 0.0;
	let mut end = total;
	for BundleMember { lead, .. } in &bundle.members {
		let source = port_anchor(nodes, &lead.source_node_id, &lead.source_port_id);
		let target = port_anchor(nodes, &lead.target_node_id, &lead.target_port_id);
		let (Some(source), Some(target)) = (source, target) else {
			continue;
		};
		let source_arc = arc_at_closest_point(span, source.x, source.y);
		let target_arc = arc_at_closest_point(span, target.x, target.y);
		let Some(reach) = reach else {
			start = math_max(start, math_min(source_arc, target_arc));
			end = math_min(end, math_max(source_arc, target_arc));
			continue;
		};
		let within_reach = |end_point: Point, arc: f64| {
			sub_polyline(span, arc, arc).first().is_some_and(|on_span| math_hypot(end_point.x - on_span.x, end_point.y - on_span.y) <= reach)
		};
		for (end_point, arc, other_arc) in [(source, source_arc, target_arc), (target, target_arc, source_arc)] {
			if !within_reach(end_point, arc) {
				continue;
			}
			if arc <= other_arc {
				start = math_max(start, arc);
			} else {
				end = math_min(end, arc);
			}
		}
	}

	let last_margin = total - END_MARGIN;
	if start <= END_MARGIN && last_margin <= end {
		return SpanTrim::Whole;
	}
	if start > END_MARGIN {
		start = math_min(start + JOIN_ROOM, total);
	}
	if last_margin > end {
		end = math_max(end - JOIN_ROOM, 0.0);
	}
	if end - start < SHORTEST_SPAN {
		return SpanTrim::TooShort;
	}
	let cut = normalize_orth_polyline(&sub_polyline(span, start, end));
	if cut.len() < 2 { SpanTrim::TooShort } else { SpanTrim::Cut(cut) }
}

/// The corridor a bundle's strands would naturally share: its spine, grown past both ends for as long as the strands
/// stay together, then cut back to where they actually start and stop. `None` if the spine is too short to have ends.
pub fn natural_corridor_of(bundle: &LoomBundle, nodes: &[RNode]) -> Option<Vec<Point>> {
	let spine = &bundle.spec.spine;
	if spine.len() < 2 {
		return None;
	}
	let mut grown = grown_end(spine, bundle, nodes, false, SPREAD_LIMIT);
	grown.reverse();
	grown.extend_from_slice(spine);
	grown.extend(grown_end(spine, bundle, nodes, true, SPREAD_LIMIT));
	let path = normalize_orth_polyline(&grown);
	Some(match trim_span_to_members(&path, bundle, nodes, Some(END_REACH)) {
		SpanTrim::Cut(cut) => cut,
		SpanTrim::Whole | SpanTrim::TooShort => path,
	})
}

/// Whether every strand of a bundle still runs along all of its spine, each within its lane.
pub fn bundle_covers_spine(wires: &[&RWire], nodes: &[RNode], bundle_id: &str) -> bool {
	let bundles = loom_bundles(wires, nodes);
	let Some(bundle) = bundles.get(bundle_id) else {
		return false;
	};
	let spine = &bundle.spec.spine;
	if spine.len() < 2 {
		return false;
	}
	let length = polyline_length(spine);
	if length <= 0.0 {
		return false;
	}

	let mut routes = Vec::with_capacity(bundle.members.len());
	for member in &bundle.members {
		let Some(route) = normalized_route(member.lead, nodes) else {
			return false;
		};
		routes.push((drop_backtracks(&route), member.offset.abs() + COVER_SLACK));
	}

	// A length that isn't a number samples only the start, where it gives no point at all.
	let sample_count = math_max(MIN_COVER_SAMPLES, (length / COVER_SAMPLE_SPACING).ceil()) as u32;
	for sample in 0..=sample_count {
		let arc = length * f64::from(sample) / f64::from(sample_count);
		let stretch = sub_polyline(spine, arc, arc);
		let Some(&point) = stretch.first() else {
			return false;
		};
		for (route, allowance) in &routes {
			let nearest = route
				.windows(2)
				.fold(f64::INFINITY, |nearest, segment| math_min(nearest, point_seg_dist(point.x, point.y, segment[0].x, segment[0].y, segment[1].x, segment[1].y)));
			if *allowance < nearest {
				return false;
			}
		}
	}
	true
}

#[derive(Deserialize)]
struct CoverArgs {
	#[serde(rename = "bundleId")]
	bundle_id: String,
}

/// The `members_still_cover_spine` export. An error names which of the two arguments it was about, for the caller's
/// message, which is the same either way.
pub fn members_still_cover_spine(diagram_json: &str, options_json: &str) -> Result<bool, serde_json::Error> {
	let RoutingDiagram { nodes, wires } = serde_json::from_str(diagram_json)?;
	let CoverArgs { bundle_id } = serde_json::from_str(options_json)?;
	let wires: Vec<&RWire> = wires.iter().collect();
	Ok(bundle_covers_spine(&wires, &nodes, &bundle_id))
}

#[derive(Deserialize)]
struct CorridorArgs {
	/// Required, though nothing reads it.
	#[serde(rename = "bundleId")]
	#[allow(dead_code)]
	bundle_id: String,
	spine: Vec<Point>,
	#[serde(rename = "leadIds")]
	lead_ids: Vec<String>,
}

/// The `natural_corridor` export: the corridor for a bundle that doesn't exist yet, one strand per lead. A lead that
/// isn't a wire is ignored.
pub fn natural_corridor(diagram_json: &str, options_json: &str) -> Result<String, serde_json::Error> {
	let RoutingDiagram { nodes, wires } = serde_json::from_str(diagram_json)?;
	let CorridorArgs { spine, lead_ids, .. } = serde_json::from_str(options_json)?;
	let spec = BundleSpec { spine, ..BundleSpec::default() };
	let members = lead_ids
		.iter()
		.filter_map(|lead_id| wires.iter().find(|wire| wire.id == *lead_id))
		.map(|lead| BundleMember { width: 0.0, offset: 0.0, order: 0.0, lead, key: lead.id.clone(), wires: vec![lead] })
		.collect();
	let bundle = LoomBundle { total_width: 0.0, tie_spacing: 0.0, spec: &spec, id: String::new(), spec_wire_id: String::new(), members };
	serialize_points(natural_corridor_of(&bundle, &nodes).as_deref())
}

fn serialize_points(points: Option<&[Point]>) -> Result<String, serde_json::Error> {
	#[derive(Serialize)]
	struct Corridor<'a>(Option<&'a [Point]>);
	serde_json::to_string(&Corridor(points))
}

/// Which way a value lies, where zero and NaN stay as they are and so match neither way.
fn direction_of(value: f64) -> f64 {
	if value > 0.0 {
		1.0
	} else if value < 0.0 {
		-1.0
	} else {
		value
	}
}

/// Which way a value lies, taking zero and NaN to be forwards.
fn heading_of(value: f64) -> f64 {
	if value < 0.0 { -1.0 } else { 1.0 }
}

/// The direction of a segment, snapped to whichever axis it runs along more.
fn axis_direction(start: Point, end: Point) -> Point {
	let (dx, dy) = (end.x - start.x, end.y - start.y);
	if dx.abs() >= dy.abs() { Point { x: heading_of(dx), y: 0.0 } } else { Point { x: 0.0, y: heading_of(dy) } }
}

/// A polyline shifted sideways by `offset`, as a strand runs beside its spine. Each inner point moves by both of the
/// neighbouring segments' normals, which on a right-angled corner is what keeps the shifted segments straight.
pub fn offset_polyline(points: &[Point], offset: f64) -> Vec<Point> {
	if points.len() < 2 || offset.abs() < OFFSET_TOO_SMALL {
		return points.to_vec();
	}
	let normals: Vec<Point> = points
		.windows(2)
		.map(|segment| {
			let direction = axis_direction(segment[0], segment[1]);
			Point { x: -direction.y, y: direction.x }
		})
		.collect();
	let last = points.len() - 1;
	let mut shifted = Vec::with_capacity(points.len());
	shifted.push(Point { x: points[0].x + offset * normals[0].x, y: points[0].y + offset * normals[0].y });
	for index in 1..last {
		let (before, after) = (normals[index - 1], normals[index]);
		shifted.push(Point { x: points[index].x + offset * (before.x + after.x), y: points[index].y + offset * (before.y + after.y) });
	}
	shifted.push(Point { x: points[last].x + offset * normals[last - 1].x, y: points[last].y + offset * normals[last - 1].y });
	shifted
}

/// Whether a point is within `reach` of any segment.
fn is_near_polyline(point: Point, polyline: &[Point], reach: f64) -> bool {
	polyline.windows(2).any(|segment| distance_to_short_segment(point, segment[0], segment[1]) <= reach)
}

/// A straight stretch of a wire's route.
#[derive(Clone, Copy, Debug)]
struct RouteRun {
	/// Where it runs: its y if horizontal, otherwise its x.
	at: f64,
	start: f64,
	end: f64,
	low: f64,
	high: f64,
	/// Its position in its route.
	index: u32,
	horizontal: bool,
}

impl RouteRun {
	fn length(&self) -> f64 {
		self.high - self.low
	}
}

/// The straight stretches of a route. Anything less than half a unit long in both directions isn't one.
fn route_runs(route: &[Point]) -> Vec<RouteRun> {
	let mut runs: Vec<RouteRun> = Vec::new();
	for segment in route.windows(2) {
		let (start, end) = (segment[0], segment[1]);
		let (across, along) = ((end.y - start.y).abs(), (end.x - start.x).abs());
		if along < POINT_LIKE && across < POINT_LIKE {
			continue;
		}
		let horizontal = across <= along;
		let (from, to, at) = if horizontal { (start.x, end.x, start.y) } else { (start.y, end.y, start.x) };
		runs.push(RouteRun { at, start: from, end: to, low: math_min(from, to), high: math_max(from, to), index: runs.len() as u32, horizontal });
	}
	runs
}

/// A route's runs, with a small jog between two runs going the same way smoothed into one run, placed between them by
/// their lengths.
fn runs_without_jogs(route: &[Point]) -> Vec<RouteRun> {
	let mut merged: Vec<RouteRun> = Vec::new();
	for run in route_runs(route) {
		if let [.., before, jog] = merged[..] {
			let is_jog = before.horizontal == run.horizontal && jog.horizontal != run.horizontal && jog.length() <= LONGEST_JOG;
			if is_jog && direction_of(before.end - before.start) == direction_of(run.end - run.start) {
				let total = run.length() + before.length();
				let weight = if total != 0.0 && !total.is_nan() { total } else { 1.0 };
				merged.truncate(merged.len() - 2);
				merged.push(RouteRun {
					at: (before.at * before.length() + run.length() * run.at) / weight,
					start: before.start,
					end: run.end,
					low: math_min(before.start, run.end),
					high: math_max(before.start, run.end),
					index: 0,
					horizontal: run.horizontal,
				});
				continue;
			}
		}
		merged.push(run);
	}
	for (index, run) in merged.iter_mut().enumerate() {
		run.index = index as u32;
	}
	merged
}

/// Whether a stretch at `at` from `low` to `high` would run along one of these, closer than `tolerance` and overlapping
/// it by more than `RUN_OVERLAP`.
fn runs_alongside(runs: &[RouteRun], horizontal: bool, at: f64, low: f64, high: f64, tolerance: f64) -> bool {
	runs.iter().any(|run| run.horizontal == horizontal && (run.at - at).abs() < tolerance && math_min(run.high, high) - math_max(run.low, low) > RUN_OVERLAP)
}

/// Whether a stretch passes through an obstacle, more than half a unit inside it each way.
fn crosses_obstacle(horizontal: bool, at: f64, low: f64, high: f64, obstacle: &Aabb) -> bool {
	let (across_start, across_size, along_start, along_size) =
		if horizontal { (obstacle.y, obstacle.height, obstacle.x, obstacle.width) } else { (obstacle.x, obstacle.width, obstacle.y, obstacle.height) };
	at > across_start + POINT_LIKE && at < across_start + across_size + -POINT_LIKE && math_min(high, along_start + along_size) - math_max(low, along_start) > POINT_LIKE
}

/// How many obstacles a path goes through. An obstacle counts once, however many times.
fn obstacles_crossed(path: &[Point], obstacles: &[Aabb]) -> u32 {
	let crosses = |obstacle: &&Aabb| {
		path.windows(2).any(|segment| {
			let (start, end) = (segment[0], segment[1]);
			let horizontal = (end.x - start.x).abs() >= (end.y - start.y).abs();
			let (at, from, to) = if horizontal { (start.y, start.x, end.x) } else { (start.x, start.y, end.y) };
			crosses_obstacle(horizontal, at, math_min(from, to), math_max(from, to), obstacle)
		})
	};
	obstacles.iter().filter(crosses).count() as u32
}

/// One end of a strand: its port, and the end of its ribbon it has to reach.
struct RibbonEnd<'a> {
	port: Point,
	side: Side,
	ribbon: Point,
	/// Which way the ribbon runs from here, along one axis.
	direction: Point,
	grid: f64,
	/// The node the port is on, which a route shouldn't turn back through.
	node_box: Option<Aabb>,
	/// How far the ribbon sits from the spine, with the sign for this end.
	offset: f64,
	obstacles: &'a [Aabb],
}

impl RibbonEnd<'_> {
	/// The bends that take a wire from its port to its ribbon: out to a stub, and round to the ribbon's end.
	fn bends(&self) -> Vec<Point> {
		let &RibbonEnd { port, ribbon, .. } = self;
		let (exit_x, exit_y) = match self.side {
			Side::Left => (-1.0, 0.0),
			Side::Right => (1.0, 0.0),
			Side::Top => (0.0, -1.0),
			Side::Bottom => (0.0, 1.0),
		};
		let stub = Point { x: round_to_grid(port.x + exit_x * STUB_LENGTH, self.grid), y: round_to_grid(port.y + exit_y * STUB_LENGTH, self.grid) };
		let horizontal = exit_x != 0.0;
		let exit = if horizontal { exit_x } else { exit_y };
		let runs_along_exit = horizontal == (self.direction.y.abs() <= self.direction.x.abs());
		let bends = if runs_along_exit { self.bends_in_line(stub, horizontal, exit) } else { self.bends_at_right_angles(stub, horizontal, exit) };

		let mut path = Vec::with_capacity(bends.len() + 2);
		path.push(port);
		path.extend(bends);
		path.push(ribbon);
		let tidied = normalize_orth_polyline(&path);
		if tidied.len() <= 2 { Vec::new() } else { tidied[1..tidied.len() - 1].to_vec() }
	}

	/// The ribbon runs the same way as the stub. If they aren't lined up, a cross lane joins them, placed where it
	/// goes through fewest obstacles.
	fn bends_in_line(&self, stub: Point, horizontal: bool, exit: f64) -> Vec<Point> {
		let &RibbonEnd { port, ribbon, grid, .. } = self;
		let (stub_along, stub_across) = if horizontal { (stub.x, stub.y) } else { (stub.y, stub.x) };
		let (ribbon_along, ribbon_across) = if horizontal { (ribbon.x, ribbon.y) } else { (ribbon.y, ribbon.x) };
		if !((stub_across - ribbon_across).abs() > LINED_UP) {
			return vec![stub];
		}
		let heading = heading_of(if horizontal { self.direction.x } else { self.direction.y });
		let lane_before_ribbon = round_to_grid(ribbon_along - heading * STUB_LENGTH, grid);

		// A lane's corners, on the way from the stub to the ribbon.
		let lane_corners = |lane: f64| {
			if horizontal {
				(Point { x: lane, y: stub.y }, Point { x: lane, y: ribbon.y })
			} else {
				(Point { x: stub.x, y: lane }, Point { x: ribbon.x, y: lane })
			}
		};
		let crossed_by_lane = |lane: f64| {
			let (first, second) = lane_corners(lane);
			obstacles_crossed(&[port, stub, first, second, ribbon], self.obstacles)
		};
		let steps_to = |lane: f64| js_round(((lane - stub_along) / grid).abs()) as i32;
		let step = grid * exit;

		let lane = if exit != direction_of(ribbon_along - stub_along) {
			// The ribbon starts behind the stub. The lane has to be out past the stub, however far back the ribbon is.
			let start = if direction_of(lane_before_ribbon - stub_along) != exit { round_to_grid(stub_along + exit * STUB_LENGTH, grid) } else { lane_before_ribbon };
			let mut best = start;
			let mut fewest = crossed_by_lane(start);
			for count in 1..steps_to(start) {
				if fewest == 0 {
					break;
				}
				let candidate = stub_along + step * f64::from(count);
				let crossed = crossed_by_lane(candidate);
				if crossed < fewest {
					fewest = crossed;
					best = candidate;
				}
			}
			best
		} else if direction_of(lane_before_ribbon - stub_along) == exit {
			// The ribbon is ahead, and there's room for a lane before it. Straight across from the stub is the first choice.
			let straight_across = if horizontal { Point { x: stub.x, y: ribbon.y } } else { Point { x: ribbon.x, y: stub.y } };
			let mut best = stub_along;
			let mut fewest = obstacles_crossed(&[port, stub, stub, straight_across, ribbon], self.obstacles);
			for count in 1..=steps_to(lane_before_ribbon) {
				if fewest == 0 {
					break;
				}
				let candidate = stub_along + step * f64::from(count);
				let crossed = crossed_by_lane(candidate);
				if crossed < fewest {
					fewest = crossed;
					best = candidate;
				}
			}
			best
		} else {
			stub_along
		};
		let (first, second) = lane_corners(lane);
		vec![stub, first, second]
	}

	/// The ribbon runs across the stub. Usually one corner joins them. If the ribbon starts behind the port, the wire
	/// has to get round its own node first, in a lane clear of it, and meets the ribbon a step along.
	fn bends_at_right_angles(&self, stub: Point, horizontal: bool, exit: f64) -> Vec<Point> {
		let &RibbonEnd { port, ribbon, direction, grid, node_box, offset, .. } = self;
		let ribbon_along = if horizontal { ribbon.x } else { ribbon.y };
		let port_along = if horizontal { port.x } else { port.y };
		let starts_inside_node = node_box.is_some_and(|area| is_inside(ribbon, &area));
		if exit == direction_of(ribbon_along - port_along) || starts_inside_node {
			let corner = if horizontal { Point { x: ribbon.x, y: stub.y } } else { Point { x: stub.x, y: ribbon.y } };
			let is_at = |other: Point| (corner.x - other.x).abs() < LINED_UP && (corner.y - other.y).abs() < LINED_UP;
			return if is_at(stub) || is_at(ribbon) { vec![stub] } else { vec![stub, corner] };
		}

		// Where the ribbon would be with no offset. The lane is worked out as if for that, and shifted afterwards.
		let on_spine = Point { x: ribbon.x + direction.y * offset, y: ribbon.y - direction.x * offset };
		let spine_across = if horizontal { on_spine.y } else { on_spine.x };
		let heading = heading_of(if horizontal { direction.y } else { direction.x });
		let lane_before_spine = round_to_grid(spine_across + heading * -STUB_LENGTH, grid);

		let turn = |lane: f64| {
			let (corner, onto) = if horizontal {
				(Point { x: stub.x, y: lane }, Point { x: on_spine.x, y: lane })
			} else {
				(Point { x: lane, y: stub.y }, Point { x: lane, y: on_spine.y })
			};
			if (corner.x - stub.x).abs() < LINED_UP && (corner.y - stub.y).abs() < LINED_UP { vec![stub, onto] } else { vec![stub, corner, onto] }
		};
		let crossed_by_lane = |lane: f64| {
			let mut path = turn(lane);
			path.push(on_spine);
			obstacles_crossed(&path, self.obstacles)
		};

		let lane = match node_box {
			None => lane_before_spine,
			Some(area) => {
				let (node_start, node_end) = if horizontal { (area.y, area.y + area.height) } else { (area.x, area.x + area.width) };
				let clear_before = round_to_grid(node_start + -STUB_LENGTH, grid);
				let clear_after = round_to_grid(node_end + STUB_LENGTH, grid);
				if heading > 0.0 {
					let lane = math_min(lane_before_spine, clear_before);
					if spine_across >= node_end {
						math_min(math_max(lane_before_spine, clear_after), spine_across)
					} else if spine_across <= node_start {
						lane
					} else if crossed_by_lane(lane) > crossed_by_lane(clear_after) {
						clear_after
					} else {
						lane
					}
				} else {
					let lane = math_max(lane_before_spine, clear_after);
					if spine_across <= node_start {
						math_max(math_min(lane_before_spine, clear_before), spine_across)
					} else if spine_across >= node_end {
						lane
					} else if crossed_by_lane(lane) > crossed_by_lane(clear_before) {
						clear_before
					} else {
						lane
					}
				}
			}
		};

		let mut path = turn(lane);
		let last = path[path.len() - 1];
		path.push(Point { x: direction.x + last.x, y: direction.y + last.y });
		let mut shifted = offset_polyline(&path, offset);
		shifted.pop();
		shifted
	}
}

/// What a bundle was last baked from: a text that changes when anything baking depends on changes.
fn baked_key(bundle: &LoomBundle, nodes: &[RNode]) -> String {
	let rounded_point = |point: Point| format!("{},{}", number_to_string(js_round(point.x)), number_to_string(js_round(point.y)));
	let spine: Vec<String> = bundle.spec.spine.iter().map(|&point| rounded_point(point)).collect();
	let mut parts = vec![spine.join(" ")];
	for member in &bundle.members {
		let end_text = |node_id: &str, port_id: &str| port_anchor(nodes, node_id, port_id).map_or_else(|| "-".to_string(), rounded_point);
		let wires: Vec<String> = member
			.wires
			.iter()
			.map(|wire| format!("{}@{}>{}", wire.id, end_text(&wire.source_node_id, &wire.source_port_id), end_text(&wire.target_node_id, &wire.target_port_id)))
			.collect();
		parts.push(format!("{}|{}|{}|{}", number_to_string(member.order), number_to_string(js_round(member.width)), number_to_string(js_round(member.offset)), wires.join(",")));
	}
	parts.join(";")
}

/// The route of a wire a user placed by hand, kept outside the stretch that follows the ribbon: the bends before it
/// reaches the ribbon, and those after it leaves. `None` if it isn't manual, or never comes near the ribbon.
fn manual_ends(wire: &RWire, source: Point, target: Point, ribbon: &[Point]) -> Option<(Vec<Point>, Vec<Point>)> {
	if wire.routing_mode.as_deref() != Some("manual") {
		return None;
	}
	let midpoints = wire.midpoints.as_deref().filter(|midpoints| !midpoints.is_empty())?;
	let mut route = Vec::with_capacity(midpoints.len() + 2);
	route.push(source);
	route.extend(midpoints.iter().map(|midpoint| Point { x: midpoint.x, y: midpoint.y }));
	route.push(target);
	let route = normalize_orth_polyline(&route);
	let on_ribbon = |point: &Point| is_near_polyline(*point, ribbon, MANUAL_ON_RIBBON);
	let first = route.iter().position(on_ribbon)?;
	let last = route.iter().rposition(on_ribbon)?;
	let before = if first >= 2 { &route[1..first] } else { &[] };
	let after = if last + 1 < route.len().saturating_sub(1) { &route[last + 1..route.len() - 1] } else { &[] };
	Some((inner_bends(source, before, ribbon[0]), inner_bends(ribbon[ribbon.len() - 1], after, target)))
}

/// The bends between two points, tidied.
fn inner_bends(start: Point, bends: &[Point], end: Point) -> Vec<Point> {
	let mut path = Vec::with_capacity(bends.len() + 2);
	path.push(start);
	path.extend_from_slice(bends);
	path.push(end);
	let tidied = normalize_orth_polyline(&path);
	if tidied.len() <= 1 { Vec::new() } else { tidied[1..tidied.len() - 1].to_vec() }
}

/// Moves stretches of a baked route off other wires they'd otherwise run on top of, where a stretch has room to slide
/// between the bends either side of it. Stretches on the spine stay.
fn slide_off_other_wires(path: &mut [Point], spine: &[Point], offset: f64, grid: f64, others: &[RouteRun], obstacles: &[Aabb]) {
	if path.len() < 4 {
		return;
	}
	let spine_reach = offset.abs() + 1.0;
	let furthest_steps = (SLIDE_REACH / grid) as i32;
	for index in 1..path.len() - 2 {
		let (start, end) = (path[index], path[index + 1]);
		let horizontal = (start.y - end.y).abs() < POINT_LIKE;
		if !horizontal && (start.x - end.x).abs() >= POINT_LIKE {
			continue;
		}
		if is_near_polyline(Point { x: (start.x + end.x) * 0.5, y: (start.y + end.y) * 0.5 }, spine, spine_reach) {
			continue;
		}
		let (at, from, to) = if horizontal { (start.y, start.x, end.x) } else { (start.x, start.y, end.y) };
		let (low, high) = (math_min(from, to), math_max(from, to));
		if high - low < 1.0 || !runs_alongside(others, horizontal, at, low, high, RUN_CLEARANCE) {
			continue;
		}
		let (before, after) = (path[index - 1], path[index + 2]);
		let is_jog = if horizontal {
			(before.x - start.x).abs() < POINT_LIKE && (before.y - start.y).abs() >= POINT_LIKE && (end.x - after.x).abs() < POINT_LIKE && (end.y - after.y).abs() >= POINT_LIKE
		} else {
			(before.y - start.y).abs() < POINT_LIKE && (before.x - start.x).abs() >= POINT_LIKE && (end.y - after.y).abs() < POINT_LIKE && (end.x - after.x).abs() >= POINT_LIKE
		};
		if !is_jog {
			continue;
		}
		let (before_at, after_at) = if horizontal { (before.y, after.y) } else { (before.x, after.x) };
		let room_before = if index == 1 { ROOM_AFTER_STUB } else { ROOM_BETWEEN_BENDS };
		let is_free = |candidate: f64| {
			(candidate - before_at) * (at - before_at).signum() >= room_before
				&& (after_at - candidate) * (after_at - at).signum() >= ROOM_BETWEEN_BENDS
				&& !runs_alongside(others, horizontal, candidate, low, high, RUN_CLEARANCE)
				&& !obstacles.iter().any(|obstacle| crosses_obstacle(horizontal, candidate, low, high, obstacle))
		};
		let free = (1..=furthest_steps).flat_map(|step| [step, -step]).map(|step| at + grid * f64::from(step)).find(|&candidate| is_free(candidate));
		if let Some(free) = free {
			for point in [index, index + 1] {
				if horizontal {
					path[point].y = free;
				} else {
					path[point].x = free;
				}
			}
		}
	}
}

fn as_midpoints(points: &[Point]) -> Vec<Midpoint> {
	points.iter().map(|point| Midpoint { id: None, x: point.x, y: point.y, is_port_stub: None }).collect()
}

/// The bends of a strand's lead wire, in order from its source, with the bundle baked in.
fn baked_route(member: &BundleMember, spec_spine: &[Point], nodes: &[RNode], grid: f64, others: &[RouteRun], obstacles: &[Aabb]) -> Option<Vec<Point>> {
	let lead = member.lead;
	let source = port_anchor(nodes, &lead.source_node_id, &lead.source_port_id)?;
	let target = port_anchor(nodes, &lead.target_node_id, &lead.target_port_id)?;
	let ribbon = offset_polyline(spec_spine, member.offset);
	if ribbon.len() < 2 {
		return None;
	}
	let (first, last) = (ribbon[0], ribbon[ribbon.len() - 1]);
	let distance = |a: Point, b: Point| math_hypot(a.x - b.x, a.y - b.y);
	let runs_forward = distance(source, first) + distance(target, last) <= distance(source, last) + distance(target, first);
	let ribbon: Vec<Point> = if runs_forward { ribbon } else { ribbon.iter().rev().copied().collect() };
	let (first, last) = (ribbon[0], ribbon[ribbon.len() - 1]);

	let leaving = axis_direction(ribbon[0], ribbon[1]);
	let arriving = axis_direction(ribbon[ribbon.len() - 2], ribbon[ribbon.len() - 1]);
	let signed_offset = if runs_forward { member.offset } else { -member.offset };
	let (before, after) = match manual_ends(lead, source, target, &ribbon) {
		Some(ends) => ends,
		None => {
			let end_at = |node_id: &str, port_id: &str, port: Point, ribbon_end: Point, direction: Point, offset: f64| {
				RibbonEnd {
					port,
					// `port` was found on this node, so it always has a side.
					side: port_exit_side(nodes, node_id, port_id).unwrap_or(Side::Right),
					ribbon: ribbon_end,
					direction,
					grid,
					node_box: find_node(nodes, node_id).map(|node| node_aabb(node, 0.0)),
					offset,
					obstacles,
				}
				.bends()
			};
			let before = end_at(&lead.source_node_id, &lead.source_port_id, source, first, leaving, signed_offset);
			let backwards = Point { x: -arriving.x, y: -arriving.y };
			let mut after = end_at(&lead.target_node_id, &lead.target_port_id, target, last, backwards, -signed_offset);
			after.reverse();
			(before, after)
		}
	};

	let mut through = before;
	through.extend_from_slice(&ribbon);
	through.extend(after);
	let through = drop_backtracks(&through);
	let mut path = Vec::with_capacity(through.len() + 2);
	path.push(source);
	path.extend(through);
	path.push(target);
	slide_off_other_wires(&mut path, spec_spine, member.offset, grid, others, obstacles);
	path.pop();
	path.remove(0);
	Some(path)
}

/// The runs of every wire outside a bundle that takes up space. A direct connection doesn't.
fn runs_of_other_wires(wires: &[&RWire], bundle_id: &str, nodes: &[RNode]) -> Vec<RouteRun> {
	wires
		.iter()
		.filter(|wire| wire.bundle_id.as_deref() != Some(bundle_id) && wire.connection_type.as_deref() != Some("direct"))
		.filter_map(|wire| normalized_route(wire, nodes))
		.flat_map(|route| route_runs(&route))
		.collect()
}

/// Lays a bundle's wires out along its spine. The wires come back the same, and the same `Rc`s, if there's no such
/// bundle, if it's already baked as things stand, or if none of its strands can be baked.
pub fn bake_bundle_wires(nodes: &[RNode], wires: &SharedWires, bundle_id: &str, grid: f64) -> SharedWires {
	let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	let bundles = loom_bundles(&wire_refs, nodes);
	let Some(bundle) = bundles.get(bundle_id) else {
		return Rc::clone(wires);
	};
	let key = baked_key(bundle, nodes);
	if bundle.spec.baked_key.as_deref() == Some(key.as_str()) {
		return Rc::clone(wires);
	}

	let obstacles: Vec<Aabb> = nodes.iter().filter(|node| is_routing_obstacle(node)).map(|node| node_aabb(node, 0.0)).collect();
	let others = runs_of_other_wires(&wire_refs, bundle_id, nodes);

	let mut baked_bends: HashMap<&str, Vec<Point>> = HashMap::new();
	for member in &bundle.members {
		let Some(bends) = baked_route(member, &bundle.spec.spine, nodes, grid, &others, &obstacles) else {
			continue;
		};
		for wire in &member.wires {
			if wire.id != member.lead.id {
				let copied = if starts_where_it_ends(wire, member.lead) { bends.iter().rev().copied().collect() } else { bends.clone() };
				baked_bends.insert(&wire.id, copied);
			}
		}
		baked_bends.insert(&member.lead.id, bends);
	}
	if baked_bends.is_empty() {
		return Rc::clone(wires);
	}

	let rebaked = wires
		.iter()
		.map(|wire| {
			let bends = baked_bends.get(wire.id.as_str());
			let holds_spec = wire.id == bundle.spec_wire_id;
			if bends.is_none() && !holds_spec {
				return Rc::clone(wire);
			}
			let mut changed = RWire::clone(wire);
			if let Some(bends) = bends {
				changed.midpoints = Some(as_midpoints(bends));
			}
			if holds_spec {
				changed.bundle_spec = Some(BundleSpec { baked_key: Some(key.clone()), ..bundle.spec.clone() });
			}
			Rc::new(changed)
		})
		.collect();
	Rc::new(rebaked)
}

/// A stretch a shared span runs along.
#[derive(Clone, Copy, Debug)]
struct Lane {
	at: f64,
	start: f64,
	end: f64,
	horizontal: bool,
}

/// A span along a chain of one route's runs, each paired with the runs other routes have alongside it. Each lane sits
/// at the mean of its group's runs, snapped to the grid. Neighbouring lanes meet at a corner. The span's ends are
/// limited to what the first and last groups share, and held back by `inset`.
fn span_along_runs(runs: &[RouteRun], groups: &[Option<Vec<RouteRun>>], first: usize, last: usize, grid: f64, inset: f64) -> Option<Vec<Point>> {
	if first > last {
		return None;
	}
	let mut lanes = Vec::with_capacity(last - first + 1);
	for index in first..=last {
		let group = groups.get(index)?.as_ref()?;
		let run = runs.get(index)?;
		let sum = group.iter().fold(0.0, |sum, run| sum + run.at);
		lanes.push(Lane { at: round_to_grid(sum / group.len() as f64, grid), start: run.start, end: run.end, horizontal: run.horizontal });
	}
	let shared_range = |group: &[RouteRun]| {
		let low = group.iter().fold(f64::NEG_INFINITY, |low, run| math_max(low, run.low));
		let high = group.iter().fold(f64::INFINITY, |high, run| math_min(high, run.high));
		(low < high).then_some((low, high))
	};
	let final_lane = lanes.len() - 1;
	if let Some((low, high)) = groups[first].as_deref().and_then(shared_range) {
		let lane = &mut lanes[0];
		lane.start = if lane.start <= lane.end { math_max(lane.start, low) } else { math_min(lane.start, high) };
	}
	if let Some((low, high)) = groups[last].as_deref().and_then(shared_range) {
		let lane = &mut lanes[final_lane];
		lane.end = if lane.start <= lane.end { math_min(lane.end, high) } else { math_max(lane.end, low) };
	}
	for index in 0..final_lane {
		lanes[index].end = lanes[index + 1].at;
		lanes[index + 1].start = lanes[index].at;
	}

	let end_room = |lane: &Lane| math_min(inset, math_max(0.0, (lane.end - lane.start).abs() + -LANE_END_ROOM) * 0.5);
	let room_at_start = end_room(&lanes[0]);
	let room_at_end = end_room(&lanes[final_lane]);
	let heading = heading_of(lanes[0].end - lanes[0].start);
	lanes[0].start = round_to_grid(lanes[0].start + heading * room_at_start, grid);
	// After the line above: a single lane has both ends moved, and this one sees that.
	let lane = &mut lanes[final_lane];
	lane.end = round_to_grid(lane.end + room_at_end * heading_of(lane.start - lane.end), grid);

	let at_along = |lane: &Lane, along: f64| if lane.horizontal { Point { x: along, y: lane.at } } else { Point { x: lane.at, y: along } };
	let mut path = Vec::with_capacity(lanes.len() + 1);
	path.push(at_along(&lanes[0], lanes[0].start));
	for pair in lanes.windows(2) {
		path.push(at_along(&pair[0], pair[1].at));
	}
	path.push(at_along(&lanes[final_lane], lanes[final_lane].end));
	let tidied = normalize_orth_polyline(&path);
	(tidied.len() > 1).then_some(tidied)
}

/// The ways to hold back a span's ends, in the order to try them. A big inset can leave too little, so the smallest that
/// clears a stub comes next.
fn insets_to_try(inset: f64, grid: f64) -> Vec<f64> {
	let clears_a_stub = grid + STUB_LENGTH;
	if inset > clears_a_stub { vec![inset, clears_a_stub] } else { vec![inset] }
}

/// A span with its ends brought out of any obstacle they're inside. `None` if too little is left.
fn span_clear_of_obstacles(span: &[Point], nodes: &[RNode]) -> Option<Vec<Point>> {
	let obstacles: Vec<Aabb> = nodes.iter().filter(|node| is_routing_obstacle(node)).map(|node| node_aabb(node, 0.0)).collect();
	if obstacles.is_empty() {
		return Some(span.to_vec());
	}
	let length = polyline_length(span);
	if length <= 0.0 {
		return Some(span.to_vec());
	}
	let in_obstacle = |arc: f64| {
		sub_polyline(span, arc, arc).first().is_some_and(|point| {
			obstacles.iter().any(|area| {
				point.x > area.x + POINT_LIKE && point.x < area.x + area.width + -POINT_LIKE && point.y > area.y + POINT_LIKE && point.y < area.y + area.height + -POINT_LIKE
			})
		})
	};
	let mut start = 0.0;
	if length > 0.0 {
		while in_obstacle(start) {
			start += OBSTACLE_STEP;
			if !(start < length) {
				break;
			}
		}
	}
	let mut end = length;
	if end > start {
		while in_obstacle(end) {
			end += -OBSTACLE_STEP;
			if !(end > start) {
				break;
			}
		}
	}
	if start == 0.0 && end == length {
		return Some(span.to_vec());
	}
	if end - start < SHORTEST_SPAN {
		return None;
	}
	Some(sub_polyline(span, start, end))
}

/// A path with its end segments taken off for as long as `keeps` doesn't want them, down to the last two segments. The
/// start goes first. `keeps` is given where a segment ends up and the step along it to the other end.
fn trimmed_ends(path: &[Point], keeps: impl Fn(Point, Point) -> bool) -> Vec<Point> {
	let mut first = 0;
	while path.len() - first >= 3 && !keeps(path[first], path[first + 1]) {
		first += 1;
	}
	let mut count = path.len() - first;
	while count >= 3 && !keeps(path[first + count - 1], path[first + count - 2]) {
		count -= 1;
	}
	path[first..first + count].to_vec()
}

fn without_short_ends(span: &[Point]) -> Vec<Point> {
	trimmed_ends(span, |end, inward| !(math_hypot(end.x - inward.x, end.y - inward.y) < SHORTEST_END_SEGMENT))
}

fn without_ends_inside_stubs(span: &[Point], leads: &[&RWire], nodes: &[RNode]) -> Vec<Point> {
	trimmed_ends(span, |end, inward| end_clears_stubs(end, inward, leads, nodes))
}

/// Whether a span's end segment, running from `end` to `inward`, doesn't start before a lead's stub would finish.
/// The lead's end nearest to it decides, if the port there leaves along the same axis.
fn end_clears_stubs(end: Point, inward: Point, leads: &[&RWire], nodes: &[RNode]) -> bool {
	let (dx, dy) = (inward.x - end.x, inward.y - end.y);
	let horizontal = dx.abs() >= dy.abs();
	let heading = heading_of(direction_of(if horizontal { dx } else { dy }));
	let along = if horizontal { end.x } else { end.y };
	for lead in leads {
		let closest = [(&lead.source_node_id, &lead.source_port_id), (&lead.target_node_id, &lead.target_port_id)]
			.into_iter()
			.filter_map(|(node_id, port_id)| Some((port_anchor(nodes, node_id, port_id)?, port_exit_side(nodes, node_id, port_id)?)))
			.reduce(|best, candidate| {
				let distance = |port: Point| math_hypot(port.x - end.x, port.y - end.y);
				if distance(candidate.0) > distance(best.0) { best } else { candidate }
			});
		let Some((port, side)) = closest else {
			continue;
		};
		if side.is_horizontal() != horizontal {
			continue;
		}
		let port_along = if horizontal { port.x } else { port.y };
		if !(heading * (along - (heading * STUB_LENGTH + port_along)) >= 0.0) {
			return false;
		}
	}
	true
}

/// A run with the ones other routes have alongside it: itself first, then the one from each other route that overlaps
/// it best for how far away it is. `None` if any other route has nothing alongside it.
fn runs_alongside_each_route(run: &RouteRun, others: &[&Vec<RouteRun>]) -> Option<Vec<RouteRun>> {
	let mut group = Vec::with_capacity(others.len() + 1);
	group.push(*run);
	for other in others {
		let mut best = None;
		let mut best_score = f64::NEG_INFINITY;
		for candidate in other.iter().filter(|candidate| candidate.horizontal == run.horizontal) {
			let distance = (candidate.at - run.at).abs();
			if distance > RUNS_TOGETHER {
				continue;
			}
			let overlap = math_min(candidate.high, run.high) - math_max(candidate.low, run.low);
			if math_min(MOST_OVERLAP_NEEDED, math_min(candidate.length(), run.length()) * OVERLAP_SHARE) > overlap {
				continue;
			}
			let score = overlap - distance;
			if best_score < score {
				best = Some(*candidate);
				best_score = score;
			}
		}
		group.push(best?);
	}
	Some(group)
}

/// The order a group's runs lie in, from one side of the way the first is heading to the other. It's the same side
/// whichever way a corner turns, so groups with the same order haven't crossed.
fn side_by_side_order(group: &[RouteRun]) -> String {
	let Some(first) = group.first() else {
		return String::new();
	};
	let facing = if (first.start <= first.end) == first.horizontal { 1.0 } else { -1.0 };
	let mut order: Vec<(usize, f64)> = group.iter().enumerate().map(|(index, run)| (index, facing * (run.at - first.at))).collect();
	js_sort_by(&mut order, |right, left| {
		let difference = right.1 - left.1;
		difference < 0.0 || (!(difference > 0.0) && right.0 < left.0)
	});
	order.iter().map(|(index, _)| index.to_string()).collect::<Vec<_>>().join(",")
}

/// A stretch of consecutive runs along which the routes stay together.
#[derive(Clone, Copy, Debug)]
struct RunChain {
	length: f64,
	first: usize,
	last: usize,
}

/// Splits one route's runs into chains. A chain breaks where a run has nothing alongside it on another route, where the
/// routes change sides, or where another route doesn't step along its own runs one by one, and in the same direction.
fn chains_of_runs(runs: &[RouteRun], groups: &[Option<Vec<RouteRun>>]) -> Vec<RunChain> {
	let mut chains = Vec::new();
	let mut start = 0;
	while start < groups.len() {
		let Some(first_group) = &groups[start] else {
			start += 1;
			continue;
		};
		let order = side_by_side_order(first_group);
		let mut chain_steps: Option<Vec<i64>> = None;
		let mut length = 0.0;
		let mut next = start;
		while next < groups.len() {
			let Some(group) = &groups[next] else {
				break;
			};
			if side_by_side_order(group) != order {
				break;
			}
			if next > start {
				let Some(previous) = &groups[next - 1] else {
					break;
				};
				let steps: Vec<i64> = group[1..].iter().zip(&previous[1..]).map(|(run, before)| i64::from(run.index) - i64::from(before.index)).collect();
				if steps.iter().any(|step| step.abs() != 1) {
					break;
				}
				match &chain_steps {
					None => chain_steps = Some(steps),
					Some(expected) if expected.iter().zip(&steps).any(|(a, b)| a != b) => break,
					Some(_) => {}
				}
			}
			length += runs[next].length();
			next += 1;
		}
		chains.push(RunChain { length, first: start, last: next - 1 });
		start = next;
	}
	chains
}

/// How far a chain comes to `near`. With nothing to be near, every chain is as near as any other.
fn chain_distance(chain: &RunChain, runs: &[RouteRun], near: Option<Point>) -> f64 {
	let Some(near) = near else {
		return 0.0;
	};
	runs[chain.first..=chain.last].iter().fold(f64::INFINITY, |nearest, run| {
		let (along, across) = if run.horizontal { (near.x, near.y) } else { (near.y, near.x) };
		let beyond = math_max(math_max(0.0, run.low - along), along - run.high);
		math_min(nearest, math_hypot(beyond, across - run.at))
	})
}

/// The chain to build a span on: the nearest, or the longest where that doesn't decide it. The earlier of two the same.
fn best_chain(chains: &[RunChain], runs: &[RouteRun], near: Option<Point>) -> Option<RunChain> {
	chains.iter().copied().reduce(|best, chain| {
		let (best_distance, distance) = (chain_distance(&best, runs, near), chain_distance(&chain, runs, near));
		if best_distance > distance || (best_distance == distance && chain.length > best.length) { chain } else { best }
	})
}

/// The best span shared by the leads' routes, seen from each route in turn. `None` if any lead has no route, or no
/// route has a usable stretch. Nearest to `near` wins, then longest.
pub(crate) fn span_shared_by_routes(leads: &[&RWire], nodes: &[RNode], grid: f64, end_inset: f64, near: Option<Point>) -> Option<Vec<Point>> {
	if leads.len() < 2 {
		return None;
	}
	let routes = leads.iter().map(|lead| normalized_route(lead, nodes).filter(|route| route.len() >= 2)).collect::<Option<Vec<_>>>()?;
	let all_runs: Vec<Vec<RouteRun>> = routes.iter().map(|route| runs_without_jogs(route)).collect();

	let mut best: Option<(Vec<Point>, f64, f64)> = None;
	for (own, runs) in all_runs.iter().enumerate() {
		if runs.is_empty() {
			continue;
		}
		let others: Vec<&Vec<RouteRun>> = all_runs.iter().enumerate().filter(|(index, _)| *index != own).map(|(_, runs)| runs).collect();
		let groups: Vec<Option<Vec<RouteRun>>> = runs.iter().map(|run| runs_alongside_each_route(run, &others)).collect();
		let chains = chains_of_runs(runs, &groups);
		let Some(chain) = best_chain(&chains, runs, near) else {
			continue;
		};
		let span = insets_to_try(end_inset, grid).into_iter().find_map(|inset| {
			let span = span_along_runs(runs, &groups, chain.first, chain.last, grid, inset)?;
			let span = span_clear_of_obstacles(&span, nodes)?;
			let span = without_short_ends(&span);
			let span = if end_inset > 0.0 { without_ends_inside_stubs(&span, leads, nodes) } else { span };
			(span.len() > 1 && polyline_length(&span) >= SHORTEST_SPAN).then_some(span)
		});
		let Some(span) = span else {
			continue;
		};
		let distance = match near {
			Some(near) => span.windows(2).fold(f64::INFINITY, |nearest, segment| math_min(nearest, distance_to_short_segment(near, segment[0], segment[1]))),
			None => 0.0,
		};
		let length = polyline_length(&span);
		let wins = match &best {
			None => true,
			Some((_, best_distance, best_length)) => distance < *best_distance || (distance == *best_distance && length > *best_length),
		};
		if wins {
			best = Some((span, distance, length));
		}
	}
	best.map(|(span, _, _)| span)
}

/// The span a bundle of these leads should run along: what their routes share, or else, with no shared stretch to be
/// found, the longest straight run of the first lead. `None` if there aren't two leads, or nothing's long enough.
pub fn shared_corridor_span(leads: &[&RWire], nodes: &[RNode], grid: f64, end_inset: Option<f64>, near: Option<Point>) -> Option<Vec<Point>> {
	if leads.len() < 2 {
		return None;
	}
	let end_inset = end_inset.unwrap_or(DEFAULT_END_INSET);
	if let Some(span) = span_shared_by_routes(leads, nodes, grid, end_inset, near) {
		return Some(span);
	}
	let route = normalized_route(leads[0], nodes)?;
	if route.len() < 2 {
		return None;
	}
	let runs = route_runs(&route);
	let mut longest = 0;
	for (index, run) in runs.iter().enumerate() {
		if run.length() > runs[longest].length() {
			longest = index;
		}
	}
	if runs.is_empty() {
		return None;
	}
	let groups: Vec<Option<Vec<RouteRun>>> = runs.iter().map(|run| Some(vec![*run])).collect();
	insets_to_try(end_inset, grid)
		.into_iter()
		.filter_map(|inset| span_along_runs(&runs, &groups, longest, longest, grid, inset))
		.find(|span| polyline_length(span) >= SHORTEST_SPAN)
}

fn default_span_grid() -> f64 {
	5.0
}

#[derive(Deserialize)]
struct SpanArgs {
	nodes: Vec<RNode>,
	leads: Vec<RWire>,
	#[serde(default = "default_span_grid")]
	grid: f64,
	#[serde(rename = "endInset", default)]
	end_inset: Option<f64>,
	#[serde(default)]
	near: Option<Point>,
}

/// The `compute_shared_corridor_span` export.
pub fn compute_shared_corridor_span(args_json: &str) -> Result<String, serde_json::Error> {
	let SpanArgs { nodes, leads, grid, end_inset, near } = serde_json::from_str(args_json)?;
	let leads: Vec<&RWire> = leads.iter().collect();
	serialize_points(shared_corridor_span(&leads, &nodes, grid, end_inset, near).as_deref())
}

/// The bundle's wires with a new spine. It has to be baked again, so whatever key it had goes.
pub(crate) fn with_spine(wires: &SharedWires, bundle_id: &str, spine: &[Point]) -> SharedWires {
	let rewritten = wires
		.iter()
		.map(|wire| match &wire.bundle_spec {
			Some(spec) if wire.bundle_id.as_deref() == Some(bundle_id) => {
				let mut changed = RWire::clone(wire);
				changed.bundle_spec = Some(BundleSpec { spine: spine.to_vec(), baked_key: None, ..spec.clone() });
				Rc::new(changed)
			}
			_ => Rc::clone(wire),
		})
		.collect();
	Rc::new(rewritten)
}

/// The wires with a bundle given up: they keep their routes, and no longer say they're in it.
pub(crate) fn without_bundle(wires: &SharedWires, bundle_id: &str) -> SharedWires {
	let rewritten = wires
		.iter()
		.map(|wire| {
			if wire.bundle_id.as_deref() != Some(bundle_id) {
				return Rc::clone(wire);
			}
			let mut changed = RWire::clone(wire);
			changed.bundle_id = None;
			changed.bundle_order = None;
			changed.bundle_spec = None;
			Rc::new(changed)
		})
		.collect();
	Rc::new(rewritten)
}

fn rebaked_with_spine(nodes: &[RNode], wires: &SharedWires, bundle_id: &str, spine: &[Point], grid: f64) -> SharedWires {
	bake_bundle_wires(nodes, &with_spine(wires, bundle_id, spine), bundle_id, grid)
}

pub(crate) fn still_covers_spine(wires: &SharedWires, nodes: &[RNode], bundle_id: &str) -> bool {
	let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	bundle_covers_spine(&wire_refs, nodes, bundle_id)
}

fn leads_of<'a>(bundle: &LoomBundle<'a>) -> Vec<&'a RWire> {
	bundle.members.iter().map(|member| member.lead).collect()
}

/// How much further a spine could go from one end, on the strands' grown route, keeping `hold_back` clear at its far
/// end. Points are on the grid.
fn spine_extension(spine: &[Point], bundle: &LoomBundle, nodes: &[RNode], from_end: bool, hold_back: f64, grid: f64) -> Vec<Point> {
	let grown = grown_end(spine, bundle, nodes, from_end, SPREAD_LIMIT);
	if grown.is_empty() {
		return Vec::new();
	}
	let anchor = if from_end { spine[spine.len() - 1] } else { spine[0] };
	let mut path = Vec::with_capacity(grown.len() + 1);
	path.push(anchor);
	path.extend(grown);
	let usable = polyline_length(&path) - hold_back;
	if usable < grid {
		return Vec::new();
	}
	sub_polyline(&path, 0.0, usable).iter().skip(1).map(|point| Point { x: round_to_grid(point.x, grid), y: round_to_grid(point.y, grid) }).collect()
}

/// One attempt to lengthen a bundle's spine, being less greedy each time. `None` if it can't be made longer with all the
/// strands still covering it.
fn grown_once(nodes: &[RNode], wires: &SharedWires, bundle_id: &str, grid: f64) -> Option<SharedWires> {
	let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	let bundles = loom_bundles(&wire_refs, nodes);
	let bundle = bundles.get(bundle_id)?;
	let spine = &bundle.spec.spine;
	let must_exceed = polyline_length(spine) + GROWTH_NEEDED;
	let leads = leads_of(bundle);
	for extra_hold_back in EXTRA_HOLD_BACKS {
		let hold_back = extra_hold_back + DEFAULT_END_INSET;
		let mut before = spine_extension(spine, bundle, nodes, false, hold_back, grid);
		let after = spine_extension(spine, bundle, nodes, true, hold_back, grid);
		if before.is_empty() && after.is_empty() {
			return None;
		}
		before.reverse();
		before.extend_from_slice(spine);
		before.extend(after);
		let path = span_clear_of_obstacles(&normalize_orth_polyline(&before), nodes)?;
		let path = without_ends_inside_stubs(&without_short_ends(&path), &leads, nodes);
		if path.len() < 2 || polyline_length(&path) <= must_exceed {
			return None;
		}
		let candidate = match trim_span_to_members(&path, bundle, nodes, None) {
			SpanTrim::TooShort => continue,
			SpanTrim::Whole => path,
			SpanTrim::Cut(cut) => cut,
		};
		if polyline_length(&candidate) <= must_exceed {
			return None;
		}
		let rebaked = rebaked_with_spine(nodes, wires, bundle_id, &candidate, grid);
		if still_covers_spine(&rebaked, nodes, bundle_id) {
			return Some(rebaked);
		}
	}
	None
}

/// Moves a spine's segments off other wires they'd run on top of, and off obstacles, if the bundle can still follow it.
fn spread_off_other_wires(nodes: &[RNode], wires: &SharedWires, bundle_id: &str, grid: f64) -> SharedWires {
	let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	let bundles = loom_bundles(&wire_refs, nodes);
	let Some(bundle) = bundles.get(bundle_id) else {
		return Rc::clone(wires);
	};
	let mut spine = bundle.spec.spine.clone();
	if spine.len() < 2 {
		return Rc::clone(wires);
	}
	let clearance = bundle.total_width * 0.5 + COVER_SLACK;
	let others = runs_of_other_wires(&wire_refs, bundle_id, nodes);
	let mut joined_nodes: HashSet<&str> = HashSet::new();
	for member in &bundle.members {
		joined_nodes.insert(&member.lead.source_node_id);
		joined_nodes.insert(&member.lead.target_node_id);
	}
	// A bundle has to reach the nodes its strands join, so those don't get in the way.
	let obstacles: Vec<Aabb> = nodes.iter().filter(|node| is_routing_obstacle(node) && !joined_nodes.contains(node.id.as_str())).map(|node| node_aabb(node, 0.0)).collect();
	let furthest_steps = (SPREAD_REACH / grid) as i32;

	let mut moved = false;
	for index in 0..spine.len() - 1 {
		let (start, end) = (spine[index], spine[index + 1]);
		let horizontal = (start.y - end.y).abs() < POINT_LIKE;
		if !horizontal && (start.x - end.x).abs() >= POINT_LIKE {
			continue;
		}
		let (at, from, to) = if horizontal { (start.y, start.x, end.x) } else { (start.x, start.y, end.y) };
		let (low, high) = (math_min(from, to), math_max(from, to));
		if high - low < SHORTEST_SPREAD_SEGMENT || !runs_alongside(&others, horizontal, at, low, high, clearance) {
			continue;
		}
		let is_free = |candidate: f64| !runs_alongside(&others, horizontal, candidate, low, high, clearance) && !obstacles.iter().any(|obstacle| crosses_obstacle(horizontal, candidate, low, high, obstacle));
		let free = (1..=furthest_steps).flat_map(|step| [step, -step]).map(|step| at + grid * f64::from(step)).find(|&candidate| is_free(candidate));
		if let Some(free) = free {
			for point in [index, index + 1] {
				if horizontal {
					spine[point].y = free;
				} else {
					spine[point].x = free;
				}
			}
			moved = true;
		}
	}
	if !moved {
		return Rc::clone(wires);
	}
	let rebaked = rebaked_with_spine(nodes, wires, bundle_id, &normalize_orth_polyline(&spine), grid);
	if still_covers_spine(&rebaked, nodes, bundle_id) { rebaked } else { Rc::clone(wires) }
}

/// Grows a bundle's spine along its strands for as long as that works, then spreads it off other wires.
pub fn grow_bundle_wires(nodes: &[RNode], wires: &SharedWires, bundle_id: &str, grid: f64) -> SharedWires {
	let mut current = Rc::clone(wires);
	for _ in 0..GROW_ROUNDS {
		match grown_once(nodes, &current, bundle_id, grid) {
			Some(grown) => current = grown,
			None => break,
		}
	}
	spread_off_other_wires(nodes, &current, bundle_id, grid)
}

/// The part of a bundle's spine every strand stays with: the longest stretch from the first point they all reach to the
/// last, coarsely and then to the unit. `None` if a strand has no route, or that's all of it, or too little of it.
fn spine_kept_by_strands(wires: &SharedWires, nodes: &[RNode], bundle_id: &str) -> Option<Vec<Point>> {
	let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	let bundles = loom_bundles(&wire_refs, nodes);
	let bundle = bundles.get(bundle_id)?;
	let spine = &bundle.spec.spine;
	let length = polyline_length(spine);
	if length <= 0.0 {
		return None;
	}
	let mut routes = Vec::with_capacity(bundle.members.len());
	for member in &bundle.members {
		let route = normalized_route(member.lead, nodes)?;
		routes.push((drop_backtracks(&route), member.offset.abs() + COVER_SLACK));
	}
	let all_stay_at = |arc: f64| {
		let stretch = sub_polyline(spine, arc, arc);
		let Some(&point) = stretch.first() else {
			return false;
		};
		routes.iter().all(|(route, allowance)| {
			let nearest = route.windows(2).fold(f64::INFINITY, |nearest, segment| math_min(nearest, point_seg_dist(point.x, point.y, segment[0].x, segment[0].y, segment[1].x, segment[1].y)));
			nearest <= *allowance
		})
	};

	let mut start = 0.0;
	let mut found_start = false;
	if length > 0.0 {
		loop {
			found_start = all_stay_at(start);
			if found_start {
				break;
			}
			start += KEPT_STEP;
			if !(start < length) {
				break;
			}
		}
	}
	let mut end = length;
	if start < length {
		loop {
			if all_stay_at(end) {
				break;
			}
			end += -KEPT_STEP;
			if !(end > start) {
				break;
			}
		}
	}
	let mut kept_start = start;
	if start > 0.0 && found_start {
		loop {
			let earlier = kept_start + -1.0;
			if !(earlier >= 0.0) || !all_stay_at(earlier) {
				break;
			}
			kept_start = earlier;
		}
	}
	let mut kept_end = end;
	if end < length && kept_start < end {
		loop {
			let later = kept_end + 1.0;
			if !(later <= length) || !all_stay_at(later) {
				break;
			}
			kept_end = later;
		}
	}
	if (kept_start <= 0.0 && kept_end >= length) || kept_end - kept_start < SHORTEST_SPAN {
		return None;
	}
	let kept = normalize_orth_polyline(&sub_polyline(spine, math_min(kept_start, length), math_max(kept_end, 0.0)));
	(kept.len() > 1).then_some(kept)
}

/// How far straight on past one end of a spine all the strands still run, less what's kept clear for joining.
fn reach_past_spine_end(spine: &[Point], bundle: &LoomBundle, nodes: &[RNode], from_end: bool) -> f64 {
	if spine.len() < 2 {
		return 0.0;
	}
	let (end, inward) = if from_end { (spine[spine.len() - 1], spine[spine.len() - 2]) } else { (spine[0], spine[1]) };
	let (out_x, out_y) = (direction_of(end.x - inward.x), direction_of(end.y - inward.y));
	if out_y == 0.0 && out_x == 0.0 {
		return 0.0;
	}
	let mut routes = Vec::with_capacity(bundle.members.len());
	for member in &bundle.members {
		let Some(route) = raw_route(member.lead, nodes) else {
			return 0.0;
		};
		routes.push((route, member.offset.abs() + COVER_SLACK));
	}
	let mut walked = 0.0;
	let mut distance = OUTWARD_STEP;
	while distance <= LONGEST_WALK {
		let point = Point { x: end.x + out_x * distance, y: end.y + out_y * distance };
		let all_stay = routes.iter().all(|(route, allowance)| {
			let nearest = route.windows(2).fold(f64::INFINITY, |nearest, segment| math_min(nearest, distance_to_short_segment(point, segment[0], segment[1])));
			nearest <= *allowance
		});
		if !all_stay {
			break;
		}
		walked = distance;
		distance += OUTWARD_STEP;
	}
	math_max(0.0, walked + -DEFAULT_END_INSET)
}

/// A bundle's spine carried straight on from its ends where its strands go that way too, if that gets at least a grid
/// step at either end and makes it longer.
fn extended_straight_on(nodes: &[RNode], wires: &SharedWires, bundle_id: &str, grid: f64) -> SharedWires {
	let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	let bundles = loom_bundles(&wire_refs, nodes);
	let Some(bundle) = bundles.get(bundle_id) else {
		return Rc::clone(wires);
	};
	let spine = &bundle.spec.spine;
	if spine.len() < 2 {
		return Rc::clone(wires);
	}
	let (reach_before, reach_after) = (reach_past_spine_end(spine, bundle, nodes, false), reach_past_spine_end(spine, bundle, nodes, true));
	let (no_more_before, no_more_after) = (reach_before < grid, reach_after < grid);
	if no_more_before && no_more_after {
		return Rc::clone(wires);
	}
	let beyond = |end: Point, inward: Point, reach: f64| Point {
		x: round_to_grid(end.x + reach * direction_of(end.x - inward.x), grid),
		y: round_to_grid(end.y + reach * direction_of(end.y - inward.y), grid),
	};
	let mut path = Vec::with_capacity(spine.len() + 2);
	if !no_more_before {
		path.push(beyond(spine[0], spine[1], reach_before));
	}
	path.extend_from_slice(spine);
	if !no_more_after {
		path.push(beyond(spine[spine.len() - 1], spine[spine.len() - 2], reach_after));
	}
	let path = normalize_orth_polyline(&path);
	if path.len() < 2 || polyline_length(&path) <= polyline_length(spine) {
		return Rc::clone(wires);
	}
	rebaked_with_spine(nodes, wires, bundle_id, &path, grid)
}

/// A new span with its ends moved onto the old spine's, where those are nearly in line and a little further out, so
/// that settling doesn't shorten a spine by a bit for nothing.
pub(crate) fn span_reaching_spine_ends(span: &[Point], spine: &[Point]) -> Vec<Point> {
	let mut snapped = span.to_vec();
	if span.len() < 2 || spine.len() < 2 {
		return snapped;
	}
	let mut snap_end = |end: usize, inward: usize, target: Point| {
		let (point, next) = (snapped[end], snapped[inward]);
		let horizontal = (point.y - next.y).abs() < POINT_LIKE;
		let (across, target_across) = if horizontal { (point.y, target.y) } else { (point.x, target.x) };
		if (across - target_across).abs() > SNAP_ACROSS {
			return;
		}
		let (along, target_along, next_along) = if horizontal { (point.x, target.x, next.x) } else { (point.y, target.y, next.y) };
		let gap = target_along - along;
		if !(gap.abs() <= SNAP_ALONG) || !(gap.abs() > POINT_LIKE) {
			return;
		}
		if direction_of(gap) != -direction_of(next_along - along) {
			return;
		}
		if horizontal {
			snapped[end].x = target.x;
		} else {
			snapped[end].y = target.y;
		}
	};
	snap_end(0, 1, spine[0]);
	snap_end(span.len() - 1, span.len() - 2, spine[spine.len() - 1]);
	snapped
}

/// The point halfway along a spine.
pub(crate) fn middle_of_spine(spine: &[Point]) -> Point {
	let middle = polyline_length(spine) * 0.5;
	sub_polyline(spine, middle, middle).first().or(spine.first()).copied().unwrap_or(Point { x: f64::NAN, y: f64::NAN })
}

/// Brings a bundle into line with how its wires run now. If it's baked and coherent already, nothing changes. Otherwise
/// the spine is cut to what's used and baked, and if the strands have left it, a new span is looked for. If there's no
/// such span, the bundle is given up. `placed` says the bundle has just been placed by the user, which leaves more of
/// the spine alone when cutting it.
pub fn settle_bundle_wires(nodes: &[RNode], wires: &SharedWires, bundle_id: &str, grid: f64, placed: bool) -> SharedWires {
	let cut = {
		let wire_refs: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
		let bundles = loom_bundles(&wire_refs, nodes);
		let Some(bundle) = bundles.get(bundle_id) else {
			return settled_from(nodes, wires, bundle_id, grid);
		};
		if bundle.spec.baked_key.as_deref() == Some(baked_key(bundle, nodes).as_str())
			&& coherent_bundles(&bundles, nodes).get(bundle_id).is_some()
			&& bundle_covers_spine(&wire_refs, nodes, bundle_id)
		{
			return Rc::clone(wires);
		}
		match trim_span_to_members(&bundle.spec.spine, bundle, nodes, placed.then_some(PLACED_REACH)) {
			SpanTrim::Cut(cut) => Some(cut),
			SpanTrim::Whole | SpanTrim::TooShort => None,
		}
	};
	match cut {
		Some(cut) => settled_from(nodes, &with_spine(wires, bundle_id, &cut), bundle_id, grid),
		None => settled_from(nodes, wires, bundle_id, grid),
	}
}

fn settled_from(nodes: &[RNode], start: &SharedWires, bundle_id: &str, grid: f64) -> SharedWires {
	let baked = bake_bundle_wires(nodes, start, bundle_id, grid);
	let kept = match spine_kept_by_strands(&baked, nodes, bundle_id) {
		Some(kept) => rebaked_with_spine(nodes, &baked, bundle_id, &kept, grid),
		None => baked,
	};

	let wire_refs: Vec<&RWire> = kept.iter().map(Rc::as_ref).collect();
	let bundles = loom_bundles(&wire_refs, nodes);
	let Some(bundle) = bundles.get(bundle_id) else {
		return Rc::clone(&kept);
	};
	if coherent_bundles(&bundles, nodes).get(bundle_id).is_some() {
		return Rc::clone(&kept);
	}
	let leads = leads_of(bundle);
	let spine = &bundle.spec.spine;
	let near = middle_of_spine(spine);
	let Some(span) = span_shared_by_routes(&leads, nodes, grid, DEFAULT_END_INSET, Some(near)) else {
		return without_bundle(&kept, bundle_id);
	};
	let respanned = rebaked_with_spine(nodes, &kept, bundle_id, &span_reaching_spine_ends(&span, spine), grid);
	let extended = extended_straight_on(nodes, &respanned, bundle_id, grid);
	if still_covers_spine(&extended, nodes, bundle_id) {
		return extended;
	}
	match spine_kept_by_strands(&respanned, nodes, bundle_id) {
		Some(span) => rebaked_with_spine(nodes, &respanned, bundle_id, &span, grid),
		None => respanned,
	}
}

/// Settles every bundle the wires name, in order of each bundle's first wire. An empty `bundleId` names no bundle.
pub fn settle_all_bundles(nodes: &[RNode], wires: &SharedWires, grid: f64) -> SharedWires {
	let mut bundle_ids: Vec<String> = Vec::new();
	for wire in wires.iter() {
		if let Some(id) = wire.bundle_id.as_deref().filter(|id| !id.is_empty()) {
			if !bundle_ids.iter().any(|known| known == id) {
				bundle_ids.push(id.to_string());
			}
		}
	}
	bundle_ids.iter().fold(Rc::clone(wires), |current, id| settle_bundle_wires(nodes, &current, id, grid, false))
}

/// What the bundle exports can fail with.
#[derive(Debug)]
pub enum BakeError {
	Malformed(serde_json::Error),
	Message(String),
}

impl From<serde_json::Error> for BakeError {
	fn from(error: serde_json::Error) -> Self {
		BakeError::Malformed(error)
	}
}

fn run_pass(export: &str, diagram_json: &str, options_json: &str, pass: impl FnOnce(&[RNode], &SharedWires, Option<&str>, f64, bool) -> Result<SharedWires, BakeError>) -> Result<String, BakeError> {
	let RoutingDiagram { nodes, wires } = serde_json::from_str(diagram_json)?;
	let BakeArgs { bundle_id, grid, placed } = serde_json::from_str(options_json)?;
	let before = share_wires(wires);
	let after = pass(&nodes, &before, bundle_id.as_deref(), grid, placed)?;
	Ok(RoutingResult::between(export, &before, &after).map_err(BakeError::Message)?.to_json()?)
}

fn required_bundle_id<'a>(export: &str, bundle_id: Option<&'a str>) -> Result<&'a str, BakeError> {
	bundle_id.ok_or_else(|| BakeError::Message(format!("{export}: bundleId is required")))
}

/// The `bake_bundle` export.
pub fn bake_bundle(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	run_pass("bake_bundle", diagram_json, options_json, |nodes, wires, bundle_id, grid, _| Ok(bake_bundle_wires(nodes, wires, required_bundle_id("bake_bundle", bundle_id)?, grid)))
}

/// The `grow_bundle_span` export.
pub fn grow_bundle_span(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	run_pass("grow_bundle_span", diagram_json, options_json, |nodes, wires, bundle_id, grid, _| Ok(grow_bundle_wires(nodes, wires, required_bundle_id("grow_bundle_span", bundle_id)?, grid)))
}

/// The `settle_and_bake_bundle` export.
pub fn settle_and_bake_bundle(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	run_pass("settle_and_bake_bundle", diagram_json, options_json, |nodes, wires, bundle_id, grid, placed| {
		Ok(settle_bundle_wires(nodes, wires, required_bundle_id("settle_and_bake_bundle", bundle_id)?, grid, placed))
	})
}

/// The `bake_all_bundles` export. It takes the same options as the others, and ignores `bundleId`.
pub fn bake_all_bundles(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	run_pass("bake_all_bundles", diagram_json, options_json, |nodes, wires, _, grid, _| Ok(settle_all_bundles(nodes, wires, grid)))
}
