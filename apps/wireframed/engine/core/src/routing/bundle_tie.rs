//! Tying loose wires into a bundle: which wires go together, the span and strand order that suit them, and growing the
//! bundle along its natural corridor once it's placed.

use std::cmp::Ordering;
use std::f64::consts::SQRT_2;
use std::rc::Rc;

use serde::Deserialize;
use serde_json::Map;

use crate::jsinterop::{compare_strings, math_hypot, math_max, math_min};
use crate::layout::tidy::RoutingResult;
use crate::routing::bundle_geometry::{BakeError, bundle_covers_spine, grow_bundle_wires, natural_corridor_of, offset_polyline, settle_bundle_wires, shared_corridor_span, with_spine};
use crate::routing::bundle_model::{BundleMember, LoomBundle, RoutingDiagram, coherent_bundles, loom_bundles, normalized_route, strand_width};
use crate::routing::geometry::{Point, Side, arc_at_closest_point, compute_member_offsets, is_routing_obstacle, js_round, node_aabb, polyline_length, port_anchor, port_exit_side, sub_polyline};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{BundleSpec, Midpoint, RNode, RWire};
use crate::routing::nest_corridors::parallel_key;
use crate::routing::route_all::{SharedWires, share_wires};
use crate::routing::wire_routing::{RouteOptions, WireRouter};

/// Another wire's bends within this of a wire's route can be affected by bundling it.
const NEARBY_DISTANCE: f64 = 80.0;
/// A span shorter than this isn't worth tying.
const MIN_SPAN_LENGTH: f64 = 60.0;
/// How far a route's own middle stops short of each end, at most.
const ROUTE_MIDDLE_INSET: f64 = 25.0;
/// Sideways shifts to try on a candidate's first and last long runs.
const SPAN_SHIFTS: [f64; 8] = [-40.0, -30.0, -20.0, -10.0, 10.0, 20.0, 30.0, 40.0];
/// How many of the shifted spans go on to be tried in full.
const SHIFTED_SPANS_KEPT: usize = 4;
/// Beyond this many strands, only the order they already lie in and its reverse are tried.
const MAX_STRANDS_TO_PERMUTE: usize = 3;
const OBSTACLE_HIT_COST: f64 = 1000.0;
/// Length running alongside another wire counts one crossing per this much.
const OVERLAP_PER_CROSSING: f64 = 60.0;
/// Two runs nearer than this are alongside each other.
const ALONGSIDE_DISTANCE: f64 = 3.0;
const ROUTE_BOUNDS_MARGIN: f64 = 3.0;
/// What counts as level, and how far a crossing has to be from a segment's end.
const AXIS_TOLERANCE: f64 = 0.5;
const ROUTE_LENGTH_COST: f64 = 0.3;
const GROWTH_ROUNDS: u32 = 4;
/// A grown spine has to gain more than this to be worth it.
const MIN_SPINE_GAIN: f64 = 1.0;
/// How close the search for the furthest workable span end gets before it stops.
const SPAN_SEARCH_STEP: f64 = 10.0;
/// How much longer a lead's route may get when its bundle grows.
const LEAD_DETOUR_ALLOWED: f64 = 20.0;
const SPINE_SAMPLE_SPACING: f64 = 5.0;
const MIN_SPINE_SAMPLES: u32 = 2;
const STRAND_SLACK: f64 = 2.0;
/// A bundle offered unasked has to be at least this long, and this share of its shortest lead.
const OFFER_MIN_LENGTH: f64 = 120.0;
const OFFER_MIN_SHARE: f64 = 0.25;
/// Above this many groups, `tie_groups` makes a single pass.
const MAX_GROUPS_FOR_ROUNDS: usize = 12;
const TIE_ROUNDS: u32 = 8;

fn default_grid() -> f64 {
	5.0
}

#[derive(Deserialize)]
struct BundleWiresArgs {
	#[serde(rename = "wireIds")]
	wire_ids: Vec<String>,
	#[serde(rename = "bundleId")]
	bundle_id: String,
	#[serde(default = "default_grid")]
	grid: f64,
	#[serde(rename = "firstFit", default)]
	first_fit: bool,
	#[serde(rename = "worthOffering", default)]
	worth_offering: bool,
}

#[derive(Deserialize)]
struct TieGroupsArgs {
	groups: Vec<TieGroup>,
	#[serde(default = "default_grid")]
	grid: f64,
}

#[derive(Deserialize)]
struct TieGroup {
	#[serde(rename = "wireIds")]
	wire_ids: Vec<String>,
	#[serde(rename = "bundleId")]
	bundle_id: String,
}

fn is_unbundled(wire: &RWire) -> bool {
	wire.bundle_id.as_deref().is_none_or(str::is_empty)
}

fn refs(wires: &[Rc<RWire>]) -> Vec<&RWire> {
	wires.iter().map(Rc::as_ref).collect()
}

/// Wires by what lets them run identically, in the order those first appear, each list sorted by id.
fn by_parallel_key<'a>(wires: impl Iterator<Item = &'a RWire>) -> Vec<Vec<&'a RWire>> {
	let mut groups: JsMap<String, Vec<&RWire>> = JsMap::default();
	for wire in wires {
		groups.entry(parallel_key(wire)).or_default().push(wire);
	}
	groups
		.into_values()
		.map(|mut group| {
			js_sort_by(&mut group, |right, left| compare_strings(&right.id, &left.id) == Ordering::Less);
			group
		})
		.collect()
}

/// The wires a request for a bundle really covers.
struct BundleScope<'a> {
	/// The loose wires running with those asked for, those asked for included.
	ids: JsSet<String>,
	/// The same wires, as strands.
	strands: Vec<Vec<&'a RWire>>,
}

impl<'a> BundleScope<'a> {
	fn of(wires: &'a SharedWires, wire_ids: &[String]) -> Self {
		let wanted: JsSet<&str> = wire_ids.iter().map(String::as_str).collect();
		let mut ids = JsSet::default();
		for group in by_parallel_key(wires.iter().map(Rc::as_ref)) {
			if group.iter().any(|wire| wanted.contains(wire.id.as_str())) {
				ids.extend(group.iter().filter(|wire| is_unbundled(wire)).map(|wire| wire.id.clone()));
			}
		}
		let strands = by_parallel_key(wires.iter().map(Rc::as_ref).filter(|wire| ids.contains(&wire.id)));
		BundleScope { ids, strands }
	}

	fn representatives(&self) -> Vec<&'a RWire> {
		self.strands.iter().map(|strand| strand[0]).collect()
	}
}

/// Each strand's first wire, routed freely around the loose wires that aren't excluded. One routed by hand stays as it is.
fn route_representatives(router: &mut WireRouter, wires: &SharedWires, representatives: &[&RWire], is_excluded: impl Fn(&str) -> bool, grid: f64) -> Vec<RWire> {
	let others: Vec<&RWire> = wires.iter().map(Rc::as_ref).filter(|wire| !is_excluded(&wire.id) && is_unbundled(wire)).collect();
	let all = refs(wires);
	representatives
		.iter()
		.map(|representative| {
			let mut routed = RWire::clone(representative);
			if representative.routing_mode.as_deref() != Some("manual") {
				routed.midpoints = None;
				let options = RouteOptions { grid: Some(grid), existing_wires: Some(&others), all_wires: Some(&all), ..RouteOptions::default() };
				routed.midpoints = Some(router.route(&routed, &options));
			}
			routed
		})
		.collect()
}

/// Whether the boxes around any segment of one polyline and any of the other are within `distance`.
fn segments_near(a: &[Point], b: &[Point], distance: f64) -> bool {
	a.windows(2).any(|one| {
		let (min_x, max_x) = (math_min(one[0].x, one[1].x), math_max(one[0].x, one[1].x));
		let (min_y, max_y) = (math_min(one[0].y, one[1].y), math_max(one[0].y, one[1].y));
		b.windows(2).any(|other| {
			let gap_x = math_max(math_max(0.0, math_min(other[0].x, other[1].x) - max_x), min_x - math_max(other[0].x, other[1].x));
			let gap_y = math_max(math_max(0.0, math_min(other[0].y, other[1].y) - max_y), min_y - math_max(other[0].y, other[1].y));
			gap_x <= distance && gap_y <= distance
		})
	})
}

#[derive(Clone, Copy)]
struct Bounds {
	min_x: f64,
	min_y: f64,
	max_x: f64,
	max_y: f64,
}

impl Bounds {
	fn of_route(route: &[Point]) -> Self {
		route.iter().fold(Bounds { min_x: f64::INFINITY, min_y: f64::INFINITY, max_x: f64::NEG_INFINITY, max_y: f64::NEG_INFINITY }, |bounds, point| Bounds {
			min_x: math_min(bounds.min_x, point.x + -ROUTE_BOUNDS_MARGIN),
			min_y: math_min(bounds.min_y, point.y + -ROUTE_BOUNDS_MARGIN),
			max_x: math_max(bounds.max_x, point.x + ROUTE_BOUNDS_MARGIN),
			max_y: math_max(bounds.max_y, point.y + ROUTE_BOUNDS_MARGIN),
		})
	}

	fn overlaps(&self, other: &Bounds) -> bool {
		self.min_x <= other.max_x && other.min_x <= self.max_x && self.min_y <= other.max_y && other.min_y <= self.max_y
	}
}

/// How many times two routes cross at right angles, away from the ends of their segments.
fn crossing_count(a: &[Point], b: &[Point]) -> u32 {
	let mut count = 0;
	for one in a.windows(2) {
		let is_level = (one[0].y - one[1].y).abs() < AXIS_TOLERANCE;
		for other in b.windows(2) {
			if is_level == ((other[0].y - other[1].y).abs() < AXIS_TOLERANCE) {
				continue;
			}
			let (level, upright) = if is_level { (one, other) } else { (other, one) };
			let (x, y) = (upright[0].x, level[0].y);
			if x > math_min(level[0].x, level[1].x) + AXIS_TOLERANCE
				&& x < math_max(level[0].x, level[1].x) + -AXIS_TOLERANCE
				&& y > math_min(upright[0].y, upright[1].y) + AXIS_TOLERANCE
				&& y < math_max(upright[0].y, upright[1].y) + -AXIS_TOLERANCE
			{
				count += 1;
			}
		}
	}
	count
}

/// The length over which two routes run alongside each other.
fn length_alongside(a: &[Point], b: &[Point]) -> f64 {
	let shared = |one_start: f64, one_end: f64, other_start: f64, other_end: f64| {
		let end = math_min(math_max(one_start, one_end), math_max(other_start, other_end));
		let start = math_max(math_min(one_start, one_end), math_min(other_start, other_end));
		math_max(0.0, end - start)
	};
	let mut total = 0.0;
	for one in a.windows(2) {
		let is_level = (one[0].y - one[1].y).abs() < AXIS_TOLERANCE;
		let is_upright = (one[0].x - one[1].x).abs() < AXIS_TOLERANCE;
		for other in b.windows(2) {
			if is_level && (other[0].y - other[1].y).abs() < AXIS_TOLERANCE && (one[0].y - other[0].y).abs() < ALONGSIDE_DISTANCE {
				total += shared(one[0].x, one[1].x, other[0].x, other[1].x);
			} else if is_upright && (other[0].x - other[1].x).abs() < AXIS_TOLERANCE && (one[0].x - other[0].x).abs() < ALONGSIDE_DISTANCE {
				total += shared(one[0].y, one[1].y, other[0].y, other[1].y);
			}
		}
	}
	total
}

/// The nearest point of a route. On a tie the earliest segment wins, and it starts from the first point.
fn closest_point(route: &[Point], x: f64, y: f64) -> Point {
	let mut closest = route[0];
	let mut closest_distance = f64::INFINITY;
	for segment in route.windows(2) {
		let (start, end) = (segment[0], segment[1]);
		let (dx, dy) = (end.x - start.x, end.y - start.y);
		let squared_length = dx * dx + dy * dy;
		let along = if squared_length < 0.000001 {
			0.0
		} else {
			let t = ((x - start.x) * dx + (y - start.y) * dy) / squared_length;
			if t > 1.0 {
				1.0
			} else if t < 0.0 {
				0.0
			} else {
				t
			}
		};
		let (nearest_x, nearest_y) = (start.x + dx * along, start.y + dy * along);
		let distance = math_hypot(nearest_x - x, nearest_y - y);
		if distance < closest_distance {
			closest = Point { x: nearest_x, y: nearest_y };
			closest_distance = distance;
		}
	}
	closest
}

/// A route belonging to a wire, whose own end nodes don't count as obstacles to its first and last segments.
struct WireRoute<'a> {
	wire: &'a RWire,
	points: Vec<Point>,
}

/// The obstacles a route goes through, in node order.
fn obstacles_hit<'n>(route: &WireRoute, nodes: &'n [RNode]) -> Vec<&'n str> {
	let goes_through = |node: &RNode| {
		let area = node_aabb(node, -1.0);
		let is_own_end = node.id == route.wire.source_node_id || node.id == route.wire.target_node_id;
		let points = if is_own_end && route.points.len() >= 2 { &route.points[1..route.points.len() - 1] } else { &route.points[..] };
		points.windows(2).any(|segment| {
			math_max(segment[0].x, segment[1].x) > area.x
				&& math_min(segment[0].x, segment[1].x) < area.x + area.width
				&& math_max(segment[0].y, segment[1].y) > area.y
				&& math_min(segment[0].y, segment[1].y) < area.y + area.height
		})
	};
	nodes.iter().filter(|node| is_routing_obstacle(node) && goes_through(node)).map(|node| node.id.as_str()).collect()
}

fn total_obstacle_hits(routes: &[WireRoute], nodes: &[RNode]) -> u32 {
	routes.iter().map(|route| obstacles_hit(route, nodes).len() as u32).sum()
}

fn crossings_between_routes(routes: &[WireRoute]) -> u32 {
	let mut total = 0;
	for (index, route) in routes.iter().enumerate() {
		for other in &routes[index + 1..] {
			total += crossing_count(&route.points, &other.points);
		}
	}
	total
}

/// A nearby wire that a bundle shouldn't run over.
struct OtherRoute {
	points: Vec<Point>,
	bounds: Bounds,
}

/// What a placement is judged against: how the strands fared routed freely, and the wires around them.
struct PlacementLimits<'s, 'n> {
	obstacle_hits: u32,
	crossings: u32,
	strand_count: usize,
	scope: &'s JsSet<String>,
	/// A bundle may only go through obstacles the free routes already did.
	obstacles: JsSet<&'n str>,
	others: Vec<OtherRoute>,
}

/// How good a placement is. Lower is better, in order: obstacle hits, crossings, bends that double back, then length.
#[derive(Clone, Copy)]
struct Cost {
	crossings: f64,
	length: f64,
	obstacle_hits: u32,
	double_backs: u32,
}

impl Cost {
	fn beats(&self, other: &Cost) -> bool {
		self.obstacle_hits
			.cmp(&other.obstacle_hits)
			.then_with(|| self.crossings.total_cmp(&other.crossings))
			.then_with(|| self.double_backs.cmp(&other.double_backs))
			.then_with(|| self.length.total_cmp(&other.length))
			.is_lt()
	}
}

/// The route of each strand's first wire.
fn lead_routes<'w>(wires: &'w SharedWires, nodes: &[RNode], scope: &JsSet<String>) -> Vec<WireRoute<'w>> {
	by_parallel_key(wires.iter().map(Rc::as_ref).filter(|wire| scope.contains(&wire.id)))
		.into_iter()
		.filter_map(|strand| {
			let wire = strand[0];
			normalized_route(wire, nodes).map(|points| WireRoute { wire, points })
		})
		.collect()
}

fn double_backs(route: &[Point]) -> u32 {
	route
		.windows(3)
		.filter(|bend| {
			let (in_x, in_y) = (bend[1].x - bend[0].x, bend[1].y - bend[0].y);
			let (out_x, out_y) = (bend[2].x - bend[1].x, bend[2].y - bend[1].y);
			math_hypot(in_x, in_y) >= 0.5 && math_hypot(out_x, out_y) >= 0.5 && (in_x * out_y - in_y * out_x).abs() < 0.5 && in_x * out_x + in_y * out_y < 0.0
		})
		.count() as u32
}

fn spine_of(wires: &SharedWires, nodes: &[RNode], bundle_id: &str) -> Option<Vec<Point>> {
	let wire_refs = refs(wires);
	loom_bundles(&wire_refs, nodes).get(bundle_id).map(|bundle| bundle.spec.spine.clone())
}

/// A placed bundle's cost. `None` if it fell apart, or does worse than the free routes on obstacles or crossings.
fn placement_cost(wires: &SharedWires, nodes: &[RNode], bundle_id: &str, limits: &PlacementLimits) -> Option<Cost> {
	let wire_refs = refs(wires);
	if !coherent_bundles(&loom_bundles(&wire_refs, nodes), nodes).contains_key(bundle_id) || !bundle_covers_spine(&wire_refs, nodes, bundle_id) {
		return None;
	}
	let routes = lead_routes(wires, nodes, limits.scope);
	let obstacle_hits = total_obstacle_hits(&routes, nodes);
	let crossings = crossings_between_routes(&routes);
	if routes.iter().any(|route| obstacles_hit(route, nodes).iter().any(|id| !limits.obstacles.contains(id))) || obstacle_hits > limits.obstacle_hits {
		return None;
	}
	let pairs = (limits.strand_count * (limits.strand_count - 1) / 2) as u32;
	if pairs.max(limits.crossings) < crossings {
		return None;
	}
	let mut crossings_of_others = 0;
	let mut alongside = 0.0;
	for route in &routes {
		let bounds = Bounds::of_route(&route.points);
		for other in limits.others.iter().filter(|other| bounds.overlaps(&other.bounds)) {
			crossings_of_others += crossing_count(&route.points, &other.points);
			alongside += length_alongside(&route.points, &other.points);
		}
	}
	let spine = spine_of(wires, nodes, bundle_id)?;
	let total_length = routes.iter().fold(-0.0, |total, route| total + polyline_length(&route.points));
	Some(Cost {
		crossings: alongside / OVERLAP_PER_CROSSING + (crossings_of_others + crossings) as f64,
		length: total_length * ROUTE_LENGTH_COST - polyline_length(&spine),
		obstacle_hits,
		double_backs: routes.iter().map(|route| double_backs(&route.points)).sum(),
	})
}

/// The orderings of `items`, in the order a depth-first choice of each next item gives.
fn permutations(items: &[usize], chosen: &mut Vec<usize>, out: &mut Vec<Vec<usize>>) {
	if items.is_empty() {
		out.push(chosen.clone());
		return;
	}
	for index in 0..items.len() {
		let mut rest = items.to_vec();
		let item = rest.remove(index);
		chosen.push(item);
		permutations(&rest, chosen, out);
		chosen.pop();
	}
}

/// The strand orders to try on a span: by where each lead passes its middle, sideways of its direction.
fn orders_for_span(span: &[Point], leads: &[&RWire], nodes: &[RNode]) -> Vec<Vec<usize>> {
	let middle = (span.len() - 1) / 2;
	let (start, end) = (span[middle], span[(middle + 1).min(span.len() - 1)]);
	let (dx, dy) = (end.x - start.x, end.y - start.y);
	let is_level = dx.abs() >= dy.abs();
	// -0.0 can decide a tie, since keys compare by total order.
	let normal = if is_level { Point { x: -0.0, y: if dx < 0.0 { -1.0 } else { 1.0 } } } else { Point { x: if dy < 0.0 { 1.0 } else { -1.0 }, y: 0.0 } };
	let centre = Point { x: (start.x + end.x) * 0.5, y: (start.y + end.y) * 0.5 };
	let keys: Vec<f64> = leads
		.iter()
		.map(|lead| {
			normalized_route(lead, nodes).map_or(0.0, |route| {
				let nearest = closest_point(&route, centre.x, centre.y);
				normal.x * (nearest.x - centre.x) + normal.y * (nearest.y - centre.y)
			})
		})
		.collect();
	let mut sorted: Vec<usize> = (0..leads.len()).collect();
	sorted.sort_by(|&a, &b| keys[a].total_cmp(&keys[b]).then_with(|| compare_strings(&leads[a].id, &leads[b].id)));
	if sorted.len() <= MAX_STRANDS_TO_PERMUTE {
		let mut orders = Vec::new();
		permutations(&sorted, &mut Vec::new(), &mut orders);
		orders
	} else {
		let reversed = sorted.iter().rev().copied().collect();
		vec![sorted, reversed]
	}
}

/// The spans to try: the corridor the free routes share, and the middle of each one on its own, without repeats.
fn candidate_spans(routes: &[WireRoute], leads: &[&RWire], nodes: &[RNode], grid: f64) -> Vec<Vec<Point>> {
	let mut candidates: Vec<Vec<Point>> = shared_corridor_span(leads, nodes, grid, None, None).into_iter().collect();
	candidates.extend(routes.iter().filter_map(|route| {
		let length = polyline_length(&route.points);
		let inset = math_min(ROUTE_MIDDLE_INSET, length / 3.0);
		let middle = sub_polyline(&route.points, inset, length - inset);
		(middle.len() >= 2 && polyline_length(&middle) >= MIN_SPAN_LENGTH).then_some(middle)
	}));
	let mut seen: Vec<Vec<Point>> = Vec::new();
	candidates.retain(|candidate| {
		let is_repeat = seen.iter().any(|other| other.len() == candidate.len() && other.iter().zip(candidate).all(|(a, b)| a.x == b.x && a.y == b.y));
		seen.push(candidate.clone());
		!is_repeat
	});
	candidates
}

/// What a strand's route would be if tied along this path: straight to and from its ends, with an elbow out of each port.
fn route_through(wire: &RWire, mut path: Vec<Point>, source: Point, target: Point, nodes: &[RNode]) -> Vec<Point> {
	let distance = |a: Point, b: Point| math_hypot(a.x - b.x, a.y - b.y);
	let (first, last) = (path[0], path[path.len() - 1]);
	if distance(source, first) + distance(target, last) > distance(source, last) + distance(target, first) {
		path.reverse();
	}
	let (first, last) = (path[0], path[path.len() - 1]);
	let leaves_sideways = |node_id: &str, port_id: &str| port_exit_side(nodes, node_id, port_id).is_some_and(|side| side.is_horizontal());
	let mut route = Vec::with_capacity(path.len() + 4);
	route.push(source);
	route.push(if leaves_sideways(&wire.source_node_id, &wire.source_port_id) { Point { x: first.x, y: source.y } } else { Point { x: source.x, y: first.y } });
	route.extend_from_slice(&path);
	route.push(if leaves_sideways(&wire.target_node_id, &wire.target_port_id) { Point { x: last.x, y: target.y } } else { Point { x: target.x, y: last.y } });
	route.push(target);
	route
}

/// A quick estimate of a span and strand order, without placing them.
fn estimate_span(span: &[Point], order: &[usize], strands: &[Vec<&RWire>], limits: &PlacementLimits, nodes: &[RNode]) -> f64 {
	let widths: Vec<f64> = order.iter().map(|&index| strand_width(&strands[index], nodes)).collect();
	let offsets = compute_member_offsets(&widths, 1.0);
	let routes: Vec<WireRoute> = order
		.iter()
		.zip(&offsets)
		.filter_map(|(&index, &offset)| {
			let wire = strands[index][0];
			let source = port_anchor(nodes, &wire.source_node_id, &wire.source_port_id)?;
			let target = port_anchor(nodes, &wire.target_node_id, &wire.target_port_id)?;
			Some(WireRoute { wire, points: route_through(wire, offset_polyline(span, offset), source, target, nodes) })
		})
		.collect();
	let hits = total_obstacle_hits(&routes, nodes);
	let mut cost = crossings_between_routes(&routes) as f64;
	for route in &routes {
		let bounds = Bounds::of_route(&route.points);
		for other in limits.others.iter().filter(|other| bounds.overlaps(&other.bounds)) {
			let crossings = crossing_count(&route.points, &other.points);
			cost += length_alongside(&route.points, &other.points) / OVERLAP_PER_CROSSING + crossings as f64;
		}
	}
	hits as f64 * OBSTACLE_HIT_COST + cost
}

/// The span moved sideways: its first and last runs, each by each of the shifts.
fn shifted_spans(span: &[Point]) -> Vec<Vec<Point>> {
	let mut runs = vec![0, span.len().saturating_sub(2)];
	runs.retain(|&run| run + 1 < span.len());
	runs.sort_unstable();
	runs.dedup();
	let mut shifted = Vec::with_capacity(runs.len() * SPAN_SHIFTS.len());
	for run in runs {
		let is_level = (span[run].y - span[run + 1].y).abs() < AXIS_TOLERANCE;
		for shift in SPAN_SHIFTS {
			let mut moved = span.to_vec();
			for point in &mut moved[run..=run + 1] {
				if is_level {
					point.y += shift;
				} else {
					point.x += shift;
				}
			}
			shifted.push(moved);
		}
	}
	shifted
}

/// Each candidate with each order, then, unless only the first fit is wanted, the best few shifted spans.
fn placements_to_try(candidates: &[Vec<Point>], leads: &[&RWire], strands: &[Vec<&RWire>], limits: &PlacementLimits, nodes: &[RNode], first_fit: bool) -> Vec<(Vec<Point>, Vec<usize>)> {
	let mut plans = Vec::new();
	let mut shifted: Vec<(f64, Vec<Point>, Vec<usize>)> = Vec::new();
	for candidate in candidates {
		let orders = orders_for_span(candidate, leads, nodes);
		plans.extend(orders.iter().map(|order| (candidate.clone(), order.clone())));
		if first_fit {
			continue;
		}
		for span in shifted_spans(candidate) {
			for order in &orders {
				shifted.push((estimate_span(&span, order, strands, limits, nodes), span.clone(), order.clone()));
			}
		}
	}
	shifted.sort_by(|a, b| a.0.total_cmp(&b.0));
	plans.extend(shifted.into_iter().take(SHIFTED_SPANS_KEPT).map(|(_, span, order)| (span, order)));
	plans
}

/// The wires with these strands tied along this span. The strand holding the first id overall carries the spine.
fn tied_along(wires: &[Rc<RWire>], span: &[Point], order: &[usize], strands: &[Vec<&RWire>], bundle_id: &str) -> SharedWires {
	let mut positions: JsMap<&str, f64> = JsMap::default();
	for (position, &index) in order.iter().enumerate() {
		for wire in &strands[index] {
			positions.insert(wire.id.as_str(), position as f64);
		}
	}
	let lead_id = positions.keys().copied().reduce(|lowest, id| if compare_strings(lowest, id) != Ordering::Greater { lowest } else { id }).unwrap_or_default();
	let tied = wires
		.iter()
		.map(|wire| {
			let Some(&position) = positions.get(wire.id.as_str()) else {
				return Rc::clone(wire);
			};
			let mut changed = RWire::clone(wire);
			changed.bundle_id = Some(bundle_id.to_string());
			changed.bundle_order = Some(position);
			changed.routing_mode = Some("auto".to_string());
			if wire.id == lead_id {
				changed.bundle_spec = Some(BundleSpec { spine: span.to_vec(), tie_spacing: None, baked_key: None, extra: Map::new() });
			}
			Rc::new(changed)
		})
		.collect();
	Rc::new(tied)
}

/// The wires, with those a placement has replaced.
fn with_replacements(wires: &SharedWires, placed: &SharedWires) -> SharedWires {
	let by_id: JsMap<&str, &Rc<RWire>> = placed.iter().map(|wire| (wire.id.as_str(), wire)).collect();
	Rc::new(wires.iter().map(|wire| Rc::clone(by_id.get(wire.id.as_str()).copied().unwrap_or(wire))).collect())
}

/// Whether a bundle is long enough, against its shortest lead, to be worth suggesting.
fn is_worth_offering(placed: &SharedWires, nodes: &[RNode], bundle_id: &str, scope: &JsSet<String>) -> bool {
	let Some(spine) = spine_of(placed, nodes, bundle_id) else {
		return false;
	};
	let length = polyline_length(&spine);
	let shortest = lead_routes(placed, nodes, scope).iter().fold(f64::INFINITY, |shortest, route| math_min(shortest, polyline_length(&route.points)));
	length >= OFFER_MIN_LENGTH && length >= shortest * OFFER_MIN_SHARE
}

/// Whether every strand stays within its lane of the whole spine, sampled along it.
fn strands_track_spine(wires: &SharedWires, nodes: &[RNode], bundle_id: &str) -> bool {
	let wire_refs = refs(wires);
	let bundles = loom_bundles(&wire_refs, nodes);
	let Some(bundle) = bundles.get(bundle_id) else {
		return false;
	};
	let spine = &bundle.spec.spine;
	let length = polyline_length(spine);
	let intervals = ((length / SPINE_SAMPLE_SPACING).ceil() as u32).max(MIN_SPINE_SAMPLES);
	let samples: Vec<Point> = (0..=intervals)
		.filter_map(|step| {
			let arc = length * step as f64 / intervals as f64;
			sub_polyline(spine, arc, arc).first().copied()
		})
		.collect();
	bundle.members.iter().all(|member| {
		let Some(route) = normalized_route(member.lead, nodes) else {
			return false;
		};
		let lane = member.offset.abs() * SQRT_2 + STRAND_SLACK;
		samples.iter().all(|sample| {
			let nearest = closest_point(&route, sample.x, sample.y);
			math_hypot(nearest.x - sample.x, nearest.y - sample.y) <= lane
		})
	})
}

struct Placement {
	wires: SharedWires,
	cost: Cost,
}

/// What stays the same while a placed bundle is grown.
struct Growth<'a, 'n> {
	nodes: &'n [RNode],
	bundle_id: &'a str,
	grid: f64,
	limits: &'a PlacementLimits<'a, 'n>,
}

impl Growth<'_, '_> {
	fn spine_length(&self, wires: &SharedWires) -> Option<f64> {
		spine_of(wires, self.nodes, self.bundle_id).map(|spine| polyline_length(&spine))
	}

	fn lead_lengths(&self, wires: &SharedWires) -> JsMap<String, f64> {
		lead_routes(wires, self.nodes, self.limits.scope).iter().map(|route| (route.wire.id.clone(), polyline_length(&route.points))).collect()
	}

	/// The bundle settled again on this spine.
	fn settled_with_spine(&self, current: &SharedWires, spine: &[Point]) -> SharedWires {
		settle_bundle_wires(self.nodes, &with_spine(current, self.bundle_id, spine), self.bundle_id, self.grid, true)
	}

	/// The bundle with one end of its spine moved to `arc` along the corridor. `None` if that isn't a clear gain.
	fn try_span_end(&self, current: &Placement, corridor: &[Point], fixed_arc: f64, arc: f64, from_start: bool, heading: Point, lead_lengths: &JsMap<String, f64>) -> Option<Placement> {
		let mut span = if from_start { sub_polyline(corridor, arc, fixed_arc) } else { sub_polyline(corridor, fixed_arc, arc) };
		if span.len() < 2 || polyline_length(&span) < MIN_SPAN_LENGTH {
			return None;
		}
		let (first, last) = (span[0], span[span.len() - 1]);
		if (last.x - first.x) * heading.x + (last.y - first.y) * heading.y < 0.0 {
			span.reverse();
		}
		let wires = self.settled_with_spine(&current.wires, &span);
		let cost = placement_cost(&wires, self.nodes, self.bundle_id, self.limits)?;
		let makes_detour = self.lead_lengths(&wires).iter().any(|(id, length)| lead_lengths.get(id).is_some_and(|before| *length > before + LEAD_DETOUR_ALLOWED));
		let new_length = self.spine_length(&wires).unwrap_or(0.0);
		let needed = self.spine_length(&current.wires).map_or(MIN_SPINE_GAIN, |length| length + MIN_SPINE_GAIN);
		let is_gain = needed < new_length && cost.obstacle_hits <= current.cost.obstacle_hits && cost.crossings <= current.cost.crossings && !makes_detour && cost.double_backs <= current.cost.double_backs;
		(is_gain && strands_track_spine(&wires, self.nodes, self.bundle_id)).then_some(Placement { wires, cost })
	}

	/// The furthest along its corridor that one end of the spine can go: all the way, or as near as a search finds.
	fn extended_end(&self, current: &Placement, spine: &[Point], corridor: &[Point], from_start: bool) -> Option<Placement> {
		let (moving, fixed) = if from_start { (spine[0], spine[spine.len() - 1]) } else { (spine[spine.len() - 1], spine[0]) };
		let fixed_arc = arc_at_closest_point(corridor, fixed.x, fixed.y);
		let moving_arc = arc_at_closest_point(corridor, moving.x, moving.y);
		let lead_lengths = self.lead_lengths(&current.wires);
		let heading = Point { x: spine[spine.len() - 1].x - spine[0].x, y: spine[spine.len() - 1].y - spine[0].y };
		let attempt = |arc: f64| self.try_span_end(current, corridor, fixed_arc, arc, from_start, heading, &lead_lengths);

		let mut furthest = if from_start { 0.0 } else { polyline_length(corridor) };
		if let Some(whole) = attempt(furthest) {
			return Some(whole);
		}
		if !((furthest - moving_arc).abs() > SPAN_SEARCH_STEP) {
			return None;
		}
		let mut reached = moving_arc + if furthest > moving_arc { SPAN_SEARCH_STEP } else { -SPAN_SEARCH_STEP };
		let mut best = attempt(reached)?;
		while (furthest - reached).abs() > SPAN_SEARCH_STEP {
			let halfway = (reached + furthest) * 0.5;
			match attempt(halfway) {
				Some(placement) => {
					best = placement;
					reached = halfway;
				}
				None => furthest = halfway,
			}
		}
		Some(best)
	}

	/// Grows the spine along its natural corridor from both ends, until a round gains nothing or the bundle is gone.
	fn extended_along_corridor(&self, mut current: Placement) -> Placement {
		let (mut start_failed, mut end_failed) = (false, false);
		for _ in 0..GROWTH_ROUNDS {
			let before = self.spine_length(&current.wires).map_or(MIN_SPINE_GAIN, |length| length + MIN_SPINE_GAIN);
			for from_start in [true, false] {
				if if from_start { start_failed } else { end_failed } {
					continue;
				}
				let Some((spine, corridor)) = self.spine_and_corridor(&current.wires) else {
					return current;
				};
				let Some(corridor) = corridor else {
					continue;
				};
				match self.extended_end(&current, &spine, &corridor, from_start) {
					Some(extended) => current = extended,
					None if from_start => start_failed = true,
					None => end_failed = true,
				}
			}
			if self.spine_length(&current.wires).unwrap_or(0.0) <= before {
				break;
			}
		}
		current
	}

	/// `None` if there's no such bundle any more.
	fn spine_and_corridor(&self, wires: &SharedWires) -> Option<(Vec<Point>, Option<Vec<Point>>)> {
		let wire_refs = refs(wires);
		let bundles = loom_bundles(&wire_refs, self.nodes);
		let bundle = bundles.get(self.bundle_id)?;
		Some((bundle.spec.spine.clone(), natural_corridor_of(bundle, self.nodes)))
	}

	/// The spine with this end in line with the ports its strands reach: midway between them, if they all reach one
	/// side of one node. The outer `None` means there's no such bundle any more, the inner that the spine stays as it is.
	fn aligned_spine(&self, wires: &SharedWires, from_start: bool) -> Option<Option<Vec<Point>>> {
		let wire_refs = refs(wires);
		let bundles = loom_bundles(&wire_refs, self.nodes);
		let bundle = bundles.get(self.bundle_id)?;
		Some(self.aligned_end(bundle, from_start))
	}

	fn aligned_end(&self, bundle: &LoomBundle, from_start: bool) -> Option<Vec<Point>> {
		let spine = &bundle.spec.spine;
		let (end, next) = if from_start { (0, 1) } else { (spine.len() - 1, spine.len().wrapping_sub(2)) };
		let tip = spine[end];
		let lands: Vec<PortLand> = bundle.members.iter().filter_map(|member| port_land(member, tip, self.nodes)).collect();
		if lands.len() != bundle.members.len() || !lands.iter().all(|land| land.node_id == lands[0].node_id && land.side == lands[0].side) {
			return None;
		}
		let is_sideways = lands[0].side.is_horizontal();
		let across = |land: &PortLand| if is_sideways { land.point.y } else { land.point.x };
		let lowest = lands.iter().fold(f64::INFINITY, |lowest, land| math_min(lowest, across(land)));
		let highest = lands.iter().fold(f64::NEG_INFINITY, |highest, land| math_max(highest, across(land)));
		let line = self.grid * js_round((lowest + highest) * 0.5 / self.grid);
		if is_sideways != ((spine[end].y - spine[next].y).abs() < AXIS_TOLERANCE) {
			return None;
		}
		let mut aligned = spine.to_vec();
		for index in [end, next] {
			if is_sideways {
				aligned[index].y = line;
			} else {
				aligned[index].x = line;
			}
		}
		let is_unchanged = aligned.iter().zip(spine).all(|(a, b)| a.x == b.x && a.y == b.y);
		(!is_unchanged).then_some(aligned)
	}

	/// Lines each end of the spine up with the ports its strands reach, where that costs nothing.
	fn with_ends_aligned(&self, placement: Placement) -> SharedWires {
		let Placement { wires: mut current, mut cost } = placement;
		for from_start in [true, false] {
			let Some(aligned) = self.aligned_spine(&current, from_start) else {
				break;
			};
			let Some(aligned) = aligned else {
				continue;
			};
			let wires = self.settled_with_spine(&current, &aligned);
			let Some(new_cost) = placement_cost(&wires, self.nodes, self.bundle_id, self.limits) else {
				continue;
			};
			let is_no_worse = new_cost.obstacle_hits <= cost.obstacle_hits && new_cost.crossings <= cost.crossings && new_cost.double_backs <= cost.double_backs;
			if !is_no_worse {
				continue;
			}
			let new_length = self.spine_length(&wires).unwrap_or(0.0);
			let allowed = self.spine_length(&current).map_or(-MIN_SPINE_GAIN, |length| length + -MIN_SPINE_GAIN);
			if allowed <= new_length && strands_track_spine(&wires, self.nodes, self.bundle_id) {
				current = wires;
				cost = new_cost;
			}
		}
		current
	}
}

/// Which port of a strand a spine end is nearer to.
struct PortLand<'a> {
	node_id: &'a str,
	point: Point,
	side: Side,
}

fn port_land<'a>(member: &BundleMember<'a>, tip: Point, nodes: &[RNode]) -> Option<PortLand<'a>> {
	let wire = member.lead;
	let source = port_anchor(nodes, &wire.source_node_id, &wire.source_port_id)?;
	let source_side = port_exit_side(nodes, &wire.source_node_id, &wire.source_port_id)?;
	let target = port_anchor(nodes, &wire.target_node_id, &wire.target_port_id)?;
	let target_side = port_exit_side(nodes, &wire.target_node_id, &wire.target_port_id)?;
	let to_source = math_hypot(source.x - tip.x, source.y - tip.y);
	let is_at_source = math_hypot(target.x - tip.x, target.y - tip.y) >= to_source;
	Some(if is_at_source {
		PortLand { node_id: &wire.source_node_id, point: source, side: source_side }
	} else {
		PortLand { node_id: &wire.target_node_id, point: target, side: target_side }
	})
}

/// What tying some wires came to: the wires, if a placement worked, and the wires near enough for that to matter.
struct TieOutcome {
	wires: Option<SharedWires>,
	nearby_ids: JsSet<String>,
}

/// What a request asks of a tie, beyond the wires.
#[derive(Clone, Copy)]
struct TieRequest<'a> {
	bundle_id: &'a str,
	grid: f64,
	first_fit: bool,
	worth_offering: bool,
}

/// Finds the best way to tie the strands into a bundle, from their freely routed leads.
fn tie_strands(nodes: &[RNode], wires: &SharedWires, scope: &BundleScope, routed: &[RWire], request: TieRequest) -> TieOutcome {
	let TieRequest { bundle_id, grid, first_fit, worth_offering } = request;
	let leads: Vec<&RWire> = routed.iter().collect();
	let routes: Vec<WireRoute> = routed.iter().filter_map(|wire| normalized_route(wire, nodes).map(|points| WireRoute { wire, points })).collect();

	let nearby: Vec<Rc<RWire>> = wires
		.iter()
		.filter(|wire| {
			scope.ids.contains(&wire.id) || normalized_route(wire, nodes).is_some_and(|route| routes.iter().any(|lead| segments_near(&route, &lead.points, NEARBY_DISTANCE)))
		})
		.cloned()
		.collect();
	let outside_scope = || nearby.iter().filter(|wire| !scope.ids.contains(&wire.id));
	let nearby_ids: JsSet<String> = outside_scope().map(|wire| wire.id.clone()).collect();
	let others: Vec<OtherRoute> = outside_scope()
		.filter_map(|wire| {
			let points = normalized_route(wire, nodes)?;
			let bounds = Bounds::of_route(&points);
			Some(OtherRoute { points, bounds })
		})
		.collect();

	let limits = PlacementLimits {
		obstacle_hits: total_obstacle_hits(&routes, nodes),
		crossings: crossings_between_routes(&routes),
		strand_count: scope.strands.len(),
		scope: &scope.ids,
		obstacles: routes.iter().flat_map(|route| obstacles_hit(route, nodes)).collect(),
		others,
	};
	let candidates = candidate_spans(&routes, &leads, nodes, grid);
	let plans = placements_to_try(&candidates, &leads, &scope.strands, &limits, nodes, first_fit);

	let mut best: Option<Placement> = None;
	for (span, order) in &plans {
		let tied = tied_along(&nearby, span, order, &scope.strands, bundle_id);
		let settled = settle_bundle_wires(nodes, &tied, bundle_id, grid, false);
		let Some(cost) = placement_cost(&settled, nodes, bundle_id, &limits) else {
			continue;
		};
		if first_fit {
			let grown = grow_bundle_wires(nodes, &settled, bundle_id, grid);
			let placed = if placement_cost(&grown, nodes, bundle_id, &limits).is_some() { grown } else { settled };
			if !worth_offering || is_worth_offering(&placed, nodes, bundle_id, &scope.ids) {
				return TieOutcome { wires: Some(with_replacements(wires, &placed)), nearby_ids };
			}
		} else if best.as_ref().is_none_or(|best| cost.beats(&best.cost)) {
			best = Some(Placement { wires: settled, cost });
		}
	}
	let Some(best) = best else {
		return TieOutcome { wires: None, nearby_ids };
	};

	let grown = grow_bundle_wires(nodes, &best.wires, bundle_id, grid);
	let grown_cost = placement_cost(&grown, nodes, bundle_id, &limits).filter(|cost| cost.obstacle_hits <= best.cost.obstacle_hits && cost.crossings <= best.cost.crossings);
	let placement = match grown_cost {
		Some(cost) => Placement { wires: grown, cost },
		None => best,
	};
	let growth = Growth { nodes, bundle_id, grid, limits: &limits };
	let extended = growth.extended_along_corridor(placement);
	let aligned = growth.with_ends_aligned(extended);
	TieOutcome { wires: Some(with_replacements(wires, &aligned)), nearby_ids }
}

/// The `bundle_wires` export. `null` if there's nothing to tie, or no way to tie it.
pub fn bundle_wires(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	let RoutingDiagram { nodes, wires } = serde_json::from_str(diagram_json)?;
	let args: BundleWiresArgs = serde_json::from_str(options_json)?;
	let before = share_wires(wires);
	let scope = BundleScope::of(&before, &args.wire_ids);
	if scope.strands.len() < 2 {
		return Ok("null".to_string());
	}
	let routed = route_representatives(&mut WireRouter::new(&nodes), &before, &scope.representatives(), |id| scope.ids.contains(id), args.grid);
	let request = TieRequest { bundle_id: &args.bundle_id, grid: args.grid, first_fit: args.first_fit, worth_offering: args.worth_offering };
	match tie_strands(&nodes, &before, &scope, &routed, request).wires {
		Some(after) => Ok(RoutingResult::between("bundle_wires", &before, &after).map_err(BakeError::Message)?.to_json()?),
		None => Ok("null".to_string()),
	}
}

/// What was worked out for a group when it was last tied, and what can invalidate it.
struct TiedGroup {
	nearby_ids: JsSet<String>,
	scope_ids: JsSet<String>,
	changes_seen: usize,
	generation: u32,
	routes: Vec<Vec<Point>>,
	routed: Vec<RWire>,
}

/// A wire that moved while groups were being tied.
struct WireChange {
	id: String,
	route: Vec<Point>,
}

impl TiedGroup {
	/// Whether tying its group again could turn out any differently.
	fn is_stale(&self, changes: &[WireChange], generation: u32) -> bool {
		self.generation != generation
			|| changes[self.changes_seen..].iter().any(|change| {
				!self.scope_ids.contains(&change.id)
					&& (self.nearby_ids.contains(&change.id) || self.routes.iter().any(|route| segments_near(&change.route, route, NEARBY_DISTANCE)))
			})
	}
}

fn same_midpoints(a: &RWire, b: &RWire) -> bool {
	let same = |a: &Midpoint, b: &Midpoint| a.x == b.x && a.y == b.y && a.id == b.id && a.is_port_stub == b.is_port_stub;
	let (a, b) = (a.midpoints.as_deref().unwrap_or_default(), b.midpoints.as_deref().unwrap_or_default());
	a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
}

/// The wires with any bundle a group's wires are in given up.
fn without_group_bundles(wires: &SharedWires, wire_ids: &[String]) -> (SharedWires, bool) {
	let bundles: JsSet<&str> = wires.iter().filter(|wire| wire_ids.contains(&wire.id)).filter_map(|wire| wire.bundle_id.as_deref()).collect();
	let without = wires
		.iter()
		.map(|wire| {
			if !wire.bundle_id.as_deref().is_some_and(|id| bundles.contains(id)) {
				return Rc::clone(wire);
			}
			let mut changed = RWire::clone(wire);
			changed.bundle_id = None;
			changed.bundle_order = None;
			changed.bundle_spec = None;
			Rc::new(changed)
		})
		.collect();
	(Rc::new(without), !bundles.is_empty())
}

/// The `tie_groups` export: ties each group in turn, going round again while that moves other groups' wires.
pub fn tie_groups(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	let RoutingDiagram { nodes, wires } = serde_json::from_str(diagram_json)?;
	let TieGroupsArgs { groups, grid } = serde_json::from_str(options_json)?;
	let before = share_wires(wires);
	let mut router = WireRouter::new(&nodes);
	let mut current = Rc::clone(&before);
	let mut tied_groups: Vec<Option<TiedGroup>> = groups.iter().map(|_| None).collect();
	let mut changes: Vec<WireChange> = Vec::new();
	// Wires in a bundle aren't obstacles to routing another group. All are taken to be until a group fails to tie.
	let mut tied_ids: JsSet<String> = groups.iter().flat_map(|group| group.wire_ids.iter().cloned()).collect();
	let mut generation = 0u32;
	let rounds = if groups.len() > MAX_GROUPS_FOR_ROUNDS { 1 } else { TIE_ROUNDS };

	for _ in 0..rounds {
		let mut changed = false;
		for (group, tied_group) in groups.iter().zip(tied_groups.iter_mut()) {
			if tied_group.as_ref().is_some_and(|tied| !tied.is_stale(&changes, generation)) {
				continue;
			}
			let (without, had_bundle) = without_group_bundles(&current, &group.wire_ids);
			let scope = BundleScope::of(&without, &group.wire_ids);
			let mut routed = Vec::new();
			let mut nearby_ids = JsSet::default();
			let mut after = Rc::clone(&without);
			if scope.strands.len() >= 2 {
				routed = match tied_group.as_ref().filter(|tied| tied.generation == generation) {
					Some(tied) => tied.routed.clone(),
					None => route_representatives(&mut router, &without, &scope.representatives(), |id| tied_ids.contains(id) || scope.ids.contains(id), grid),
				};
				let request = TieRequest { bundle_id: &group.bundle_id, grid, first_fit: false, worth_offering: false };
				let outcome = tie_strands(&nodes, &without, &scope, &routed, request);
				nearby_ids = outcome.nearby_ids;
				if let Some(wires) = outcome.wires {
					after = wires;
				}
			}
			let scope_ids = scope.ids;
			let is_tied = after.iter().any(|wire| scope_ids.contains(&wire.id) && !is_unbundled(wire));
			for (wire, previous) in after.iter().zip(current.iter()) {
				if scope_ids.contains(&wire.id) && !same_midpoints(wire, previous) {
					changes.push(WireChange { id: wire.id.clone(), route: normalized_route(wire, &nodes).unwrap_or_default() });
					changed = true;
				}
			}
			changed |= had_bundle != is_tied;
			let all_counted = group.wire_ids.iter().all(|id| tied_ids.contains(id));
			if is_tied != all_counted {
				for id in &group.wire_ids {
					if is_tied {
						tied_ids.insert(id.clone());
					} else {
						tied_ids.shift_remove(id);
					}
				}
				generation += 1;
			}
			let routes = routed.iter().filter_map(|wire| normalized_route(wire, &nodes)).collect();
			*tied_group = Some(TiedGroup { nearby_ids, scope_ids, changes_seen: changes.len(), generation, routes, routed });
			current = after;
		}
		if !changed {
			break;
		}
	}
	Ok(RoutingResult::between("tie_groups", &before, &current).map_err(BakeError::Message)?.to_json()?)
}
