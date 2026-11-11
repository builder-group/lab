//! Keeping a wire attached when one of its ends moves, and deciding how to route a wire before and after the search.

use std::rc::Rc;

use serde::Deserialize;

use crate::jsinterop::math_round;
use crate::routing::geometry::{Point, Side, node_aabb, port_anchor, port_canvas_position, port_exit_side, port_exit_side_on, round_to_grid};
use crate::routing::js_collections::{JsMap, NumberKey};
use crate::routing::model::{Midpoint, RNode, RWire};
use crate::routing::routing_graph::RoutingGraph;
use crate::routing::template_router::{
	CostBudget, ExistingWire, RouteRequest, SegmentCharges, WireContext, WireRuns, bend_count, route_cost, search_route, without_repeats_or_straight_points,
};

/// How far a wire leaves a port in a straight line before it can turn.
const STUB_LENGTH: f64 = 40.0;
const DEFAULT_GRID: f64 = 5.0;

fn default_grid() -> f64 {
	DEFAULT_GRID
}

#[derive(Deserialize)]
struct AdjustArgs {
	nodes: Vec<RNode>,
	wire: RWire,
	#[serde(rename = "movedNodeId")]
	moved_node_id: String,
	#[serde(default = "default_grid")]
	grid: f64,
}

/// The `adjust_wire_for_node_move` export.
pub fn adjust_wire_for_node_move(args_json: &str) -> Result<String, serde_json::Error> {
	let AdjustArgs { nodes, wire, moved_node_id, grid } = serde_json::from_str(args_json)?;
	serde_json::to_string(&midpoints_after_node_move(&wire, &moved_node_id, &nodes, grid))
}

/// A wire's bends once `moved_node_id` has moved. Bends away from the moved end stay as they are, the stub at that end is
/// replaced, and one more bend is added if the new stub no longer lines up with the bend after it.
pub fn midpoints_after_node_move(wire: &RWire, moved_node_id: &str, nodes: &[RNode], grid: f64) -> Vec<Midpoint> {
	let existing = wire.midpoints.clone().unwrap_or_default();
	let source = port_anchor(nodes, &wire.source_node_id, &wire.source_port_id);
	let target = port_anchor(nodes, &wire.target_node_id, &wire.target_port_id);
	let (Some(source), Some(target)) = (source, target) else {
		return existing;
	};
	let source_is_moved = moved_node_id == wire.source_node_id;
	let target_is_moved = moved_node_id == wire.target_node_id;
	// Both anchors were found, so both ports exist.
	let source_side = port_exit_side(nodes, &wire.source_node_id, &wire.source_port_id).expect("the port has an anchor");
	let target_side = port_exit_side(nodes, &wire.target_node_id, &wire.target_port_id).expect("the port has an anchor");
	let source = Point { x: round_to_grid(source.x, grid), y: round_to_grid(source.y, grid) };
	let target = Point { x: round_to_grid(target.x, grid), y: round_to_grid(target.y, grid) };
	let source_stub = stub_end(source, source_side, grid);
	let target_stub = stub_end(target, target_side, grid);

	if existing.is_empty() {
		let is_apart = (source_stub.x - target_stub.x).abs() > grid || (source_stub.y - target_stub.y).abs() > grid;
		let mut route = Vec::new();
		if is_apart {
			let corner = if source_side.is_horizontal() { Point { x: source_stub.x, y: target_stub.y } } else { Point { x: target_stub.x, y: source_stub.y } };
			route = vec![bend(source_stub, None), bend(corner, None), bend(target_stub, None)];
		}
		return without_repeated_bends(source, target, &route, grid);
	}

	let mut bends = existing;
	if source_is_moved && is_stub(&bends[0]) {
		bends.remove(0);
	}
	if target_is_moved && bends.last().is_some_and(is_stub) {
		bends.pop();
	}
	if bends.is_empty() {
		let route = [bend(source_stub, Some(true)), bend(target_stub, Some(true))];
		return without_repeated_bends(source, target, &route, grid);
	}

	if source_is_moved {
		let mut start = vec![bend(source_stub, Some(true))];
		start.extend(realigning_bend(source_stub, source_side, &bends[0], grid));
		start.append(&mut bends);
		bends = start;
	}
	if target_is_moved {
		let last = &bends[bends.len() - 1];
		let realigned = realigning_bend(target_stub, target_side, last, grid);
		bends.extend(realigned);
		bends.push(bend(target_stub, Some(true)));
	}
	without_repeated_bends(source, target, &bends, grid)
}

fn bend(point: Point, is_port_stub: Option<bool>) -> Midpoint {
	Midpoint { id: None, x: point.x, y: point.y, is_port_stub }
}

fn is_stub(midpoint: &Midpoint) -> bool {
	midpoint.is_port_stub == Some(true)
}

/// Where the straight run out of a port ends.
fn stub_end(port: Point, side: Side, grid: f64) -> Point {
	let (dx, dy) = match side {
		Side::Left => (-STUB_LENGTH, 0.0),
		Side::Right => (STUB_LENGTH, 0.0),
		Side::Top => (0.0, -STUB_LENGTH),
		Side::Bottom => (0.0, STUB_LENGTH),
	};
	Point { x: round_to_grid(port.x + dx, grid), y: round_to_grid(port.y + dy, grid) }
}

/// The corner needed between a stub and a bend that no longer lines up with it. A stub leaves the port along its side,
/// so the next run has to cross that direction.
fn realigning_bend(stub: Point, side: Side, neighbour: &Midpoint, grid: f64) -> Option<Midpoint> {
	if side.is_horizontal() {
		(grid < (stub.y - neighbour.y).abs()).then(|| bend(Point { x: stub.x, y: neighbour.y }, None))
	} else {
		(grid < (stub.x - neighbour.x).abs()).then(|| bend(Point { x: neighbour.x, y: stub.y }, None))
	}
}

/// Drops bends within half a grid square of the one before, counting the wire's ends, and rounds what's left to the grid.
///
/// The ends are taken off afterwards by position. If the target itself was dropped as a repeat, the last thing kept is a
/// real bend, and it goes instead.
fn without_repeated_bends(source: Point, target: Point, bends: &[Midpoint], grid: f64) -> Vec<Midpoint> {
	let source = bend(source, None);
	let target = bend(target, None);
	let half_grid = grid * 0.5;
	let mut kept = vec![&source];
	for candidate in bends.iter().chain([&target]) {
		let previous = kept[kept.len() - 1];
		let is_repeat = half_grid >= (previous.x - candidate.x).abs() && (previous.y - candidate.y).abs() <= half_grid;
		if !is_repeat {
			kept.push(candidate);
		}
	}
	kept.iter()
		.skip(1)
		.take(kept.len().saturating_sub(2))
		.map(|midpoint| Midpoint {
			id: midpoint.id.clone(),
			x: round_to_grid(midpoint.x, grid),
			y: round_to_grid(midpoint.y, grid),
			is_port_stub: midpoint.is_port_stub,
		})
		.collect()
}

/// A polyline with its backtracking, loops and redundant bends taken out.
///
/// Points closer than 1 on both axes are the same point. Coming back to the point before last undoes the last one, and
/// coming back to a point seen earlier, by rounded position, undoes everything since. Then bends with no turn in them
/// go, in two passes. The second looks only at y: a point stays only if exactly one of its neighbouring runs is level,
/// so two sloped runs in a row lose the point between them too.
pub fn without_loops_and_straight_bends(points: &[Point]) -> Vec<Point> {
	if points.len() < 3 {
		return points.to_vec();
	}
	let path = without_loops(points);
	if path.len() < 3 {
		return path;
	}
	let straightened = without_straight_bends(&path);
	if straightened.len() < 3 {
		return straightened;
	}
	without_points_between_like_runs(&straightened)
}

fn near(a: f64, b: f64) -> bool {
	(a - b).abs() < 1.0
}

fn without_loops(points: &[Point]) -> Vec<Point> {
	let key = |point: &Point| (NumberKey::from(math_round(point.x)), NumberKey::from(math_round(point.y)));
	let same_place = |a: &Point, b: &Point| near(a.x, b.x) && near(a.y, b.y);

	let mut path: Vec<Point> = Vec::new();
	let mut visited: JsMap<(NumberKey, NumberKey), usize> = JsMap::default();
	for point in points {
		if path.last().is_some_and(|last| same_place(last, point)) {
			continue;
		}
		if path.len() >= 2 && same_place(&path[path.len() - 2], point) {
			if let Some(last) = path.pop() {
				visited.swap_remove(&key(&last));
			}
			continue;
		}
		if let Some(&visit) = visited.get(&key(point)) {
			for removed in path.drain(visit + 1..) {
				visited.swap_remove(&key(&removed));
			}
			continue;
		}
		visited.insert(key(point), path.len());
		path.push(*point);
	}
	path
}

fn without_straight_bends(path: &[Point]) -> Vec<Point> {
	let mut kept = vec![path[0]];
	for window in path[1..].windows(2) {
		let (bend, next) = (window[0], window[1]);
		let last = kept[kept.len() - 1];
		let stays_vertical = near(last.x, bend.x) && near(bend.x, next.x);
		let stays_level = near(last.y, bend.y) && near(bend.y, next.y);
		if !stays_vertical && !stays_level {
			kept.push(bend);
		}
	}
	kept.push(path[path.len() - 1]);
	kept
}

fn without_points_between_like_runs(path: &[Point]) -> Vec<Point> {
	let mut kept = vec![path[0]];
	for window in path[1..].windows(2) {
		let (bend, next) = (window[0], window[1]);
		if near(kept[kept.len() - 1].y, bend.y) != near(bend.y, next.y) {
			kept.push(bend);
		}
	}
	kept.push(path[path.len() - 1]);
	kept
}

/// How far apart routing keeps wires from obstacles unless told otherwise.
const DEFAULT_PADDING: f64 = 25.0;
/// How much cheaper a new route has to be to replace one the user has, unless it has fewer bends.
const REROUTE_MARGIN: f64 = 150.0;
/// Which keeps a wire clear of other wires between the same two nodes, for a route squeezed between facing ports.
const SHARED_ROUTE_SPACING: f64 = 25.0;
const SHARED_ROUTE_CLEARANCE: f64 = 20.0;

#[derive(Deserialize)]
struct RouteWireArgs {
	nodes: Vec<RNode>,
	wire: RWire,
	#[serde(rename = "existingWires", default)]
	existing_wires: Option<Vec<RWire>>,
	#[serde(rename = "allWires", default)]
	all_wires: Option<Vec<RWire>>,
	#[serde(rename = "allWiresAreExisting", default)]
	all_wires_are_existing: bool,
	#[serde(rename = "compareTo", default)]
	compare_to: Option<Vec<Midpoint>>,
	#[serde(default)]
	grid: Option<f64>,
	#[serde(default)]
	padding: Option<f64>,
	#[serde(rename = "exitDistance", default)]
	exit_distance: Option<f64>,
}

/// The `route_wire_midpoints` export.
pub fn route_wire_midpoints(args_json: &str) -> Result<String, serde_json::Error> {
	let args: RouteWireArgs = serde_json::from_str(args_json)?;
	let existing_wires: Option<Vec<&RWire>> = args.existing_wires.as_ref().map(|wires| wires.iter().collect());
	let all_wires: Option<Vec<&RWire>> = args.all_wires.as_ref().map(|wires| wires.iter().collect());
	let options = RouteOptions {
		grid: args.grid,
		padding: args.padding,
		exit_distance: args.exit_distance,
		pinned_tracks: None,
		existing_wires: existing_wires.as_deref(),
		all_wires: if args.all_wires_are_existing { existing_wires.as_deref() } else { all_wires.as_deref() },
		compare_to: args.compare_to.as_deref(),
	};
	let midpoints = WireRouter::new(&args.nodes).route(&args.wire, &options);
	serde_json::to_string(&midpoints)
}

/// What a route depends on beyond the diagram.
#[derive(Clone, Copy, Debug, Default)]
pub struct RouteOptions<'a> {
	pub grid: Option<f64>,
	pub padding: Option<f64>,
	pub exit_distance: Option<f64>,
	/// The x and y of the tracks to centre the search on. If absent, a wire joining a busy node to a quieter one
	/// goes by the side of the busy one.
	pub pinned_tracks: Option<(Option<f64>, Option<f64>)>,
	pub existing_wires: Option<&'a [&'a RWire]>,
	/// What decides how much room wires between the same two nodes need. Without it, the existing wires.
	pub all_wires: Option<&'a [&'a RWire]>,
	/// A route the wire already has, kept unless a new one is sufficiently better.
	pub compare_to: Option<&'a [Midpoint]>,
}

/// Routes wires on one diagram, reusing what it works out about the nodes.
#[derive(Debug)]
pub struct WireRouter<'a> {
	nodes: &'a [RNode],
	node_index: JsMap<&'a str, usize>,
	/// By node then port, where each port is and which way it leaves.
	ports: Vec<Vec<(Point, Side)>>,
	/// Graphs already built, by grid and clearance.
	graphs: Vec<(f64, f64, Option<Rc<RoutingGraph>>)>,
	/// How the last route came about: "parallel", "kept", "stubs" or "template".
	pub last_reason: &'static str,
	/// The cost of the last route the search found, if it found one.
	pub last_cost: Option<f64>,
}

/// One wire's ends, on the grid.
#[derive(Clone, Copy, Debug)]
struct WireEndPoints {
	source_node: usize,
	target_node: usize,
	source_side: Side,
	target_side: Side,
	source_anchor: Point,
	target_anchor: Point,
	source_normal: Point,
	target_normal: Point,
	source_stub: Point,
	target_stub: Point,
}

impl<'a> WireRouter<'a> {
	pub fn new(nodes: &'a [RNode]) -> Self {
		let mut node_index: JsMap<&str, usize> = JsMap::default();
		for (index, node) in nodes.iter().enumerate() {
			node_index.entry(node.id.as_str()).or_insert(index);
		}
		Self {
			nodes,
			node_index,
			ports: nodes.iter().map(|node| node.ports.iter().map(|port| (port_canvas_position(node, port), port_exit_side_on(node, port))).collect()).collect(),
			graphs: Vec::new(),
			last_reason: "none",
			last_cost: None,
		}
	}

	pub fn nodes(&self) -> &'a [RNode] {
		self.nodes
	}

	/// How far apart a wire's ports are, across and along added up. Infinite if either can't be found.
	pub fn port_distance(&self, wire: &RWire) -> f64 {
		let source = self.port_end(&wire.source_node_id, &wire.source_port_id);
		let target = self.port_end(&wire.target_node_id, &wire.target_port_id);
		match (source, target) {
			(Some((_, source, _)), Some((_, target, _))) => (target.x - source.x).abs() + (target.y - source.y).abs(),
			_ => f64::INFINITY,
		}
	}

	/// The node holding a wire's end, then where its port is and which way it leaves. The first node with an id counts,
	/// and the first port on it.
	fn port_end(&self, node_id: &str, port_id: &str) -> Option<(usize, Point, Side)> {
		let node = *self.node_index.get(node_id)?;
		let port = self.nodes[node].ports.iter().position(|port| port.id == port_id)?;
		let (anchor, side) = self.ports[node][port];
		Some((node, anchor, side))
	}

	fn end_points(&self, wire: &RWire, grid: f64, exit_distance: f64) -> Option<WireEndPoints> {
		let (source_node, source, source_side) = self.port_end(&wire.source_node_id, &wire.source_port_id)?;
		let (target_node, target, target_side) = self.port_end(&wire.target_node_id, &wire.target_port_id)?;
		let snapped = |point: Point| Point { x: round_to_grid(point.x, grid), y: round_to_grid(point.y, grid) };
		let stub = |anchor: Point, normal: Point| Point { x: round_to_grid(exit_distance * normal.x + anchor.x, grid), y: round_to_grid(exit_distance * normal.y + anchor.y, grid) };
		let (source_anchor, target_anchor) = (snapped(source), snapped(target));
		let (source_normal, target_normal) = (exit_normal(source_side), exit_normal(target_side));
		Some(WireEndPoints {
			source_node,
			target_node,
			source_side,
			target_side,
			source_anchor,
			target_anchor,
			source_normal,
			target_normal,
			source_stub: stub(source_anchor, source_normal),
			target_stub: stub(target_anchor, target_normal),
		})
	}

	/// A wire's points as drawn, port to port, off the grid if its ports are.
	fn drawn_points(&self, wire: &RWire) -> Option<Vec<Point>> {
		let (_, source, _) = self.port_end(&wire.source_node_id, &wire.source_port_id)?;
		let (_, target, _) = self.port_end(&wire.target_node_id, &wire.target_port_id)?;
		let bends = wire.midpoints.iter().flatten().map(|midpoint| Point { x: midpoint.x, y: midpoint.y });
		Some(std::iter::once(source).chain(bends).chain([target]).collect())
	}

	fn graph(&mut self, grid: f64, clearance: f64) -> Option<Rc<RoutingGraph>> {
		let same = |a: f64, b: f64| a == b || (a.is_nan() && b.is_nan());
		if let Some((_, _, graph)) = self.graphs.iter().find(|(known_grid, known_clearance, _)| same(*known_grid, grid) && same(*known_clearance, clearance)) {
			return graph.clone();
		}
		let graph = RoutingGraph::build(self.nodes, grid, clearance).map(Rc::new);
		self.graphs.push((grid, clearance, graph.clone()));
		graph
	}

	/// A wire's bends. There are none for a wire whose ports don't exist.
	///
	/// A wire with a parallel twin follows it. Otherwise ports close enough for a stub each to run into the other get a
	/// simple route if one fits, and then it's the search, or if that finds nothing, a route through the stubs.
	pub fn route(&mut self, wire: &RWire, options: &RouteOptions) -> Vec<Midpoint> {
		let grid = options.grid.unwrap_or(DEFAULT_GRID);
		let padding = options.padding.unwrap_or(DEFAULT_PADDING);
		let exit_distance = options.exit_distance.unwrap_or(STUB_LENGTH);
		let Some(ends) = self.end_points(wire, grid, exit_distance) else { return Vec::new() };

		let existing = options.existing_wires.unwrap_or_default();
		if let Some(twin) = existing.iter().find(|other| is_other_wire(other, wire) && joins_same_ports(other, wire)) {
			self.last_reason = "parallel";
			return bends_following(twin, wire);
		}
		let wires_for_spacing = options.all_wires.or(options.existing_wires).unwrap_or_default();
		if let Some(short_route) = short_route_between_close_ports(&ends, wire, wires_for_spacing, grid, exit_distance) {
			return short_route;
		}

		let Some(graph) = self.graph(grid, padding) else { return route_through_stubs(&ends) };
		let request = self.route_request(&graph, wire, &ends, options, exit_distance);

		let with_ends = |bends: &mut dyn Iterator<Item = Point>| -> Vec<Point> { std::iter::once(ends.source_anchor).chain(bends).chain([ends.target_anchor]).collect() };
		let compared = options.compare_to.map(|bends| {
			let points = with_ends(&mut bends.iter().map(|bend| Point { x: bend.x, y: bend.y }));
			let tidied = without_repeats_or_straight_points(&points);
			let context = WireContext::new(&graph, &request.source_node, &request.target_node, ends.source_anchor, ends.target_anchor);
			let cost = route_cost(&tidied, &context, bend_count(&tidied), &CostBudget::UNLIMITED, request.runs.as_ref(), &mut SegmentCharges { request: &request }).unwrap_or(f64::INFINITY);
			(bends, bends_of_tidied(&points), cost)
		});
		let limit = compared.as_ref().map_or(f64::INFINITY, |&(_, _, cost)| if cost.is_finite() { cost } else { f64::INFINITY });
		let found = search_route(&graph, &request, limit);

		let Some(found) = found else {
			if let Some((bends, _, cost)) = compared {
				if cost.is_finite() {
					self.last_reason = "kept";
					self.last_cost = None;
					return bends.to_vec();
				}
			}
			self.last_reason = "stubs";
			self.last_cost = None;
			return route_through_stubs(&ends);
		};
		self.last_cost = Some(found.cost);
		self.last_reason = "template";
		let points = with_ends(&mut found.inner.iter().copied());
		if let Some((bends, bends_before, cost)) = compared {
			let margin = if bend_count(&without_repeats_or_straight_points(&points)) < bends_before { 0.0 } else { REROUTE_MARGIN };
			if cost <= found.cost + margin {
				self.last_reason = "kept";
				return bends.to_vec();
			}
		}
		with_port_stubs(&without_loops_and_straight_bends(&points), &ends)
	}

	fn route_request(&self, graph: &RoutingGraph, wire: &RWire, ends: &WireEndPoints, options: &RouteOptions, exit_distance: f64) -> RouteRequest {
		let existing = options.existing_wires.unwrap_or_default();
		let own_zones = graph.zone_ownership.zone_pair(&wire.source_node_id, &wire.target_node_id);
		let existing_wires: Vec<ExistingWire> = existing
			.iter()
			.filter(|other| is_other_wire(other, wire))
			.filter_map(|other| {
				// Wires between the same two nodes are expected to run together, unless someone placed them by hand.
				let same_nodes = joins_same_nodes(other, wire);
				if same_nodes && other.routing_mode.as_deref() != Some("manual") {
					return None;
				}
				let points = self.drawn_points(other)?;
				let shares_zones = !same_nodes && own_zones.is_some() && graph.zone_ownership.zone_pair(&other.source_node_id, &other.target_node_id) == own_zones;
				Some(ExistingWire { points, is_manual: same_nodes, shares_zones })
			})
			.collect();
		let vertical_runs_near_seams = if graph.boards.boards.is_empty() {
			Vec::new()
		} else {
			let others: Vec<ExistingWire> = existing
				.iter()
				.filter(|other| is_other_wire(other, wire))
				.filter_map(|other| self.drawn_points(other))
				.map(|points| ExistingWire { points, is_manual: false, shares_zones: false })
				.collect();
			WireRuns::collect(&others).vertical
		};
		let (pinned_x, pinned_y) = options.pinned_tracks.unwrap_or_else(|| self.tracks_past_busier_node(ends, exit_distance));
		RouteRequest {
			pinned_x,
			pinned_y,
			runs: (!existing_wires.is_empty()).then(|| WireRuns::collect(&existing_wires)),
			source_anchor: ends.source_anchor,
			target_anchor: ends.target_anchor,
			source_stub: ends.source_stub,
			target_stub: ends.target_stub,
			source_normal: ends.source_normal,
			target_normal: ends.target_normal,
			source_node: wire.source_node_id.clone(),
			target_node: wire.target_node_id.clone(),
			vertical_runs_near_seams,
		}
	}

	/// With two or more ports' difference between the nodes, a wire reaching a node with more ports from beyond its
	/// side centres on a track clear of that node.
	fn tracks_past_busier_node(&self, ends: &WireEndPoints, exit_distance: f64) -> (Option<f64>, Option<f64>) {
		let (source_node, target_node) = (&self.nodes[ends.source_node], &self.nodes[ends.target_node]);
		let (source_ports, target_ports) = (source_node.ports.len(), target_node.ports.len());
		if source_ports.abs_diff(target_ports) < 2 {
			return (None, None);
		}
		let (busier, quieter) = if source_ports >= target_ports { (source_node, target_node) } else { (target_node, source_node) };
		let (busier, quieter) = (node_aabb(busier, 0.0), node_aabb(quieter, 0.0));
		let (span_x, span_y) = ((ends.target_anchor.x - ends.source_anchor.x).abs(), (ends.target_anchor.y - ends.source_anchor.y).abs());

		let past = |busy_start: f64, busy_extent: f64, quiet_start: f64, quiet_extent: f64| {
			let busy_middle = busy_start + busy_extent * 0.5;
			let quiet_middle = quiet_start + quiet_extent * 0.5;
			((quiet_middle - busy_middle).abs() > busy_extent).then(|| if busy_middle < quiet_middle { exit_distance + (busy_start + busy_extent) } else { busy_start - exit_distance })
		};
		let pinned_y = if span_x >= span_y { past(busier.y, busier.height, quieter.y, quieter.height) } else { None };
		let pinned_x = if span_x <= span_y { past(busier.x, busier.width, quieter.x, quieter.width) } else { None };
		(pinned_x, pinned_y)
	}
}

fn exit_normal(side: Side) -> Point {
	match side {
		Side::Left => Point { x: -1.0, y: 0.0 },
		Side::Right => Point { x: 1.0, y: 0.0 },
		Side::Top => Point { x: 0.0, y: -1.0 },
		Side::Bottom => Point { x: 0.0, y: 1.0 },
	}
}

/// A wire with no id counts as different from every wire.
fn is_other_wire(other: &RWire, wire: &RWire) -> bool {
	wire.id.is_empty() || other.id != wire.id
}

fn joins_same_ports(other: &RWire, wire: &RWire) -> bool {
	(other.source_node_id == wire.source_node_id && other.source_port_id == wire.source_port_id && other.target_node_id == wire.target_node_id && other.target_port_id == wire.target_port_id)
		|| (other.source_node_id == wire.target_node_id && other.source_port_id == wire.target_port_id && other.target_node_id == wire.source_node_id && other.target_port_id == wire.source_port_id)
}

fn joins_same_nodes(other: &RWire, wire: &RWire) -> bool {
	(other.source_node_id == wire.source_node_id && other.target_node_id == wire.target_node_id) || (other.source_node_id == wire.target_node_id && other.target_node_id == wire.source_node_id)
}

/// The twin's bends, in `wire`'s direction, with their ids left behind.
pub(crate) fn bends_following(twin: &RWire, wire: &RWire) -> Vec<Midpoint> {
	let mut bends: Vec<Midpoint> = twin.midpoints.iter().flatten().map(|midpoint| Midpoint { id: None, ..midpoint.clone() }).collect();
	if wire.source_node_id == twin.target_node_id && wire.source_port_id == twin.target_port_id {
		bends.reverse();
	}
	bends
}

/// A route for ports closer than their stubs allow, if the ports suit one.
fn short_route_between_close_ports(ends: &WireEndPoints, wire: &RWire, wires_for_spacing: &[&RWire], grid: f64, exit_distance: f64) -> Option<Vec<Midpoint>> {
	let (source, target) = (ends.source_anchor, ends.target_anchor);
	let (source_normal, target_normal) = (ends.source_normal, ends.target_normal);
	if source_normal.x == -target_normal.x && source_normal.y == -target_normal.y {
		let (span_x, span_y) = (target.x - source.x, target.y - source.y);
		let gap = source_normal.x * span_x + source_normal.y * span_y;
		if gap > 0.0 && gap < exit_distance + exit_distance {
			let exits_upright = source_normal.y != 0.0;
			if (if exits_upright { span_x } else { span_y }).abs() < 1.0 {
				return Some(Vec::new());
			}
			let (from, to) = if exits_upright { (source.y, target.y) } else { (source.x, target.x) };
			let between = round_to_grid((to + from) * 0.5, grid);
			let sharing = wires_for_spacing.iter().filter(|other| is_other_wire(other, wire) && joins_same_nodes(other, wire)).count();
			let needed = if sharing == 0 { grid } else { sharing as f64 * SHARED_ROUTE_SPACING * 0.5 + SHARED_ROUTE_CLEARANCE };
			if needed <= (between - from).abs() && (between - to).abs() >= needed {
				let (first, second) = if source_normal.y == 0.0 {
					(Point { x: between, y: source.y }, Point { x: between, y: target.y })
				} else {
					(Point { x: source.x, y: between }, Point { x: target.x, y: between })
				};
				return Some(vec![bend(first, None), bend(second, None)]);
			}
		}
	}

	if (source_normal.x * target_normal.x + source_normal.y * target_normal.y).abs() < 1.0 {
		let exits_level = source_normal.x != 0.0;
		let corner = if exits_level { Point { x: target.x, y: source.y } } else { Point { x: source.x, y: target.y } };
		let from_source = source_normal.x * (corner.x - source.x) + source_normal.y * (corner.y - source.y);
		let from_target = target_normal.x * (corner.x - target.x) + target_normal.y * (corner.y - target.y);
		if from_source > 0.0 && from_target > 0.0 && from_source.min(from_target) < exit_distance && from_source.max(from_target) < exit_distance + exit_distance {
			return Some(vec![bend(corner, Some(true))]);
		}
	}
	None
}

/// What's left when the search finds nothing, or nothing's an obstacle.
fn route_through_stubs(ends: &WireEndPoints) -> Vec<Midpoint> {
	let (source, target) = (ends.source_anchor, ends.target_anchor);
	let corner = if ends.source_side.is_horizontal() { Point { x: target.x, y: source.y } } else { Point { x: source.x, y: target.y } };
	let points = [source, ends.source_stub, corner, ends.target_stub, target];
	with_port_stubs(&without_loops_and_straight_bends(&points), ends)
}

fn bends_of_tidied(points: &[Point]) -> u32 {
	bend_count(&without_repeats_or_straight_points(points))
}

/// The inner points of a route as bends, with a stub added at either end that doesn't already reach as far as one, and
/// any bend on a stub marked as one.
fn with_port_stubs(points: &[Point], ends: &WireEndPoints) -> Vec<Midpoint> {
	let inner = points.get(1..points.len().saturating_sub(1)).unwrap_or_default();
	let mut bends: Vec<Midpoint> = inner.iter().map(|&point| bend(point, None)).collect();

	let reaches_stub = |bend: &Midpoint, anchor: Point, stub: Point, side: Side| match side {
		Side::Bottom => near(bend.x, anchor.x) && stub.y <= bend.y,
		Side::Top => near(bend.x, anchor.x) && stub.y >= bend.y,
		Side::Right => near(bend.y, anchor.y) && stub.x <= bend.x,
		Side::Left => near(bend.y, anchor.y) && stub.x >= bend.x,
	};
	if !bends.first().is_some_and(|first| reaches_stub(first, ends.source_anchor, ends.source_stub, ends.source_side)) {
		bends.insert(0, bend(ends.source_stub, Some(true)));
	}
	if !bends.last().is_some_and(|last| reaches_stub(last, ends.target_anchor, ends.target_stub, ends.target_side)) {
		bends.push(bend(ends.target_stub, Some(true)));
	}

	let is_at = |bend: &Midpoint, stub: Point| near(bend.x, stub.x) && near(bend.y, stub.y);
	if let Some(first) = bends.first_mut().filter(|first| is_at(first, ends.source_stub)) {
		first.is_port_stub = Some(true);
	}
	if let Some(last) = bends.last_mut().filter(|last| is_at(last, ends.target_stub)) {
		last.is_port_stub = Some(true);
	}
	bends
}
