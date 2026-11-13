//! Polyline measurements and node geometry. The rest of this source file belongs to the routing passes.
//!
//! Lengths are compared and accumulated with `math_hypot` in some places and `sqrt(dx² + dy²)` in others, and the
//! two disagree at extreme coordinates (the second overflows). Which one a function uses is part of its answer.

use serde::{Deserialize, Serialize};

use crate::fdlibm;
use crate::jsinterop::{math_hypot, math_max, math_min};
use crate::routing::model::{RNode, RPort};
use crate::routing::orth_polyline::normalize_orth_polyline;
use crate::tables::component_sizes::COMPONENT_SIZES;

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
pub struct Point {
	pub x: f64,
	pub y: f64,
}

/// A segment whose squared length is below this has no direction, so a projection onto it stays at its start.
const DEGENERATE_SQUARED_LENGTH: f64 = 1e-6;

/// `point_at_arc`'s version of `DEGENERATE_SQUARED_LENGTH`. It tests the length itself, so it is much tighter.
const DEGENERATE_LENGTH: f64 = 1e-6;

/// `Math.max(0, Math.min(1, t))`. NaN stays NaN and -0 becomes +0.
fn clamp_to_unit(t: f64) -> f64 {
	math_max(0.0, math_min(1.0, t))
}

/// Where `(x, y)` projects onto the segment from `start` along `(dx, dy)`, from 0 at the start to 1 at the end.
fn project_onto_segment(x: f64, y: f64, start: Point, dx: f64, dy: f64, squared_length: f64) -> f64 {
	if squared_length < DEGENERATE_SQUARED_LENGTH {
		return 0.0;
	}
	clamp_to_unit(((x - start.x) * dx + (y - start.y) * dy) / squared_length)
}

/// Distance from `(x, y)` to the point a fraction `t` along the segment from `start` along `(dx, dy)`.
fn distance_to_segment_at(x: f64, y: f64, start: Point, dx: f64, dy: f64, t: f64) -> f64 {
	math_hypot(start.x + dx * t - x, start.y + dy * t - y)
}

/// Distance from `(px, py)` to the segment from `(ax, ay)` to `(bx, by)`.
///
/// A zero-length segment is detected with an exact comparison here, unlike `arc_at_closest_point` and
/// `is_on_bundle_span`, so a very short segment still gets a projection.
pub fn point_seg_dist(px: f64, py: f64, ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
	let (dx, dy) = (bx - ax, by - ay);
	let squared_length = dx * dx + dy * dy;
	let t = if squared_length == 0.0 { 0.0 } else { clamp_to_unit(((px - ax) * dx + (py - ay) * dy) / squared_length) };
	math_hypot(px - (ax + dx * t), py - (ay + dy * t))
}

/// Total length of a polyline. Under two points it is 0.
pub fn polyline_length(points: &[Point]) -> f64 {
	points.windows(2).fold(0.0, |length, segment| length + math_hypot(segment[0].x - segment[1].x, segment[0].y - segment[1].y))
}

/// The point at distance `arc` along a polyline. Past the end it clamps to the last segment's end, and before the
/// start to the first segment's start. NaN walks to the last segment and gives a NaN point.
fn point_at_arc(points: &[Point], arc: f64) -> Option<Point> {
	let last_segment = points.len().saturating_sub(2);
	let mut walked = 0.0;
	for (index, segment) in points.windows(2).enumerate() {
		let (start, end) = (segment[0], segment[1]);
		let (dx, dy) = (end.x - start.x, end.y - start.y);
		let length = math_hypot(dx, dy);
		let reached = walked + length;
		if index == last_segment || reached >= arc {
			let t = if length < DEGENERATE_LENGTH { 0.0 } else { clamp_to_unit((arc - walked) / length) };
			return Some(Point { x: start.x + dx * t, y: start.y + dy * t });
		}
		walked = reached;
	}
	points.last().copied()
}

/// The stretch of a polyline between two arc lengths, given in either order, cleaned up as an orthogonal route.
/// Empty only for an empty polyline. Vertices exactly at either arc are not kept: the cut points stand in for them.
pub fn sub_polyline(points: &[Point], from: f64, to: f64) -> Vec<Point> {
	let total_length = polyline_length(points);
	let start_arc = math_max(0.0, math_min(from, to));
	let end_arc = math_min(total_length, math_max(from, to));
	let (Some(start), Some(end)) = (point_at_arc(points, start_arc), point_at_arc(points, end_arc)) else {
		return Vec::new();
	};
	let mut stretch = vec![start];
	let mut walked = 0.0;
	for segment in points.windows(2) {
		walked += math_hypot(segment[1].x - segment[0].x, segment[1].y - segment[0].y);
		if walked > start_arc && walked < end_arc {
			stretch.push(segment[1]);
		}
	}
	stretch.push(end);
	normalize_orth_polyline(&stretch)
}

/// The arc length along a polyline of the point closest to `(x, y)`. On a tie the earliest segment wins, and with
/// under two points, or when every distance is NaN, it is 0.
pub fn arc_at_closest_point(points: &[Point], x: f64, y: f64) -> f64 {
	let mut closest_arc = 0.0;
	let mut closest_distance = f64::INFINITY;
	let mut walked = 0.0;
	for segment in points.windows(2) {
		let start = segment[0];
		let (dx, dy) = (segment[1].x - start.x, segment[1].y - start.y);
		let squared_length = dx * dx + dy * dy;
		let length = squared_length.sqrt();
		let t = project_onto_segment(x, y, start, dx, dy, squared_length);
		let distance = distance_to_segment_at(x, y, start, dx, dy, t);
		if distance < closest_distance {
			closest_arc = walked + length * t;
			closest_distance = distance;
		}
		walked += length;
	}
	closest_arc
}

/// Whether `(x, y)` is within `tolerance` of a polyline, inclusive. A single point has no span, so never.
pub fn is_on_bundle_span(points: &[Point], x: f64, y: f64, tolerance: f64) -> bool {
	points.windows(2).any(|segment| {
		let start = segment[0];
		let (dx, dy) = (segment[1].x - start.x, segment[1].y - start.y);
		let t = project_onto_segment(x, y, start, dx, dy, dx * dx + dy * dy);
		distance_to_segment_at(x, y, start, dx, dy, t) <= tolerance
	})
}

/// How many gaps separate `member_count` members.
///
/// Out of line on purpose. Seeing the count is only a function of the length, LLVM reorders `total_width + gap *
/// gap_count` to put the product first, and when both sides are NaN, V8's add on arm64 keeps the first one's bits. The
/// order here keeps a NaN width's payload in the returned array.
#[inline(never)]
fn gap_count(member_count: usize) -> f64 {
	math_max(0.0, member_count as f64 - 1.0)
}

/// Each member's centre across a bundle, from member widths and the gap between neighbours, centred on 0.
pub fn compute_member_offsets(widths: &[f64], gap: f64) -> Vec<f64> {
	// A fold from +0, as a JS reduce would be: `Iterator::sum` starts at -0.
	let total_width = widths.iter().fold(0.0, |total, width| total + width);
	let mut cursor = (total_width + gap * gap_count(widths.len())) * -0.5;
	widths
		.iter()
		.map(|width| {
			let centre = cursor + width * 0.5;
			cursor += gap + width;
			centre
		})
		.collect()
}

// ---------------------------------------------------------------------------------------- node geometry

/// Everything on the canvas sits on this grid, and so node positions and port positions are rounded to it.
const GRID: f64 = 5.0;
const PORT_SPACING: f64 = 25.0;
const DEFAULT_WIDTH: f64 = 200.0;
/// The height of a node with no size of its own and no known component.
const DEFAULT_MINIMUM_HEIGHT: f64 = 80.0;
/// What's added to a stack of ports on an edge, for the space above and below it.
const HEIGHT_MARGIN: f64 = 30.0;
/// A line with no stroke width still gets this much either side in its bounding box.
const DEFAULT_LINE_HALF_WIDTH: f64 = 1.0;
/// Shapes with no ports that wires are free to cross.
const DECORATIVE_TYPES: [&str; 7] = ["rect", "circle", "triangle", "line", "text", "area", "image"];

/// An edge of a node.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
	Left,
	Right,
	Top,
	Bottom,
}

impl Side {
	const ALL: [Side; 4] = [Side::Left, Side::Right, Side::Top, Side::Bottom];

	pub fn as_str(self) -> &'static str {
		match self {
			Side::Left => "left",
			Side::Right => "right",
			Side::Top => "top",
			Side::Bottom => "bottom",
		}
	}

	pub fn is_horizontal(self) -> bool {
		matches!(self, Side::Left | Side::Right)
	}
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NodeSize {
	pub width: f64,
	pub height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Aabb {
	pub x: f64,
	pub y: f64,
	pub width: f64,
	pub height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct LineEndpoints {
	#[serde(rename = "startX")]
	pub start_x: f64,
	#[serde(rename = "startY")]
	pub start_y: f64,
	#[serde(rename = "endX")]
	pub end_x: f64,
	#[serde(rename = "endY")]
	pub end_y: f64,
}

/// `value || fallback` for a number: zero and NaN both fall back.
fn truthy_or(value: f64, fallback: f64) -> f64 {
	if value != 0.0 && !value.is_nan() { value } else { fallback }
}

/// `Math.round`: halves go up, and a value rounding to zero keeps its sign.
pub fn js_round(value: f64) -> f64 {
	if !value.is_finite() {
		return value;
	}
	let nearest = value.round();
	let rounded = if value - nearest == 0.5 { nearest + 1.0 } else { nearest };
	if rounded == 0.0 && value.is_sign_negative() { -0.0 } else { rounded }
}

/// `Math.round(value / grid) * grid`.
pub fn round_to_grid(value: f64, grid: f64) -> f64 {
	js_round(value / grid) * grid
}

pub fn snap_to_grid(value: f64) -> f64 {
	round_to_grid(value, GRID)
}

/// The fixed width and height of a component, zero where it has none.
fn component_size(component_id: &str) -> Option<(f64, f64)> {
	let row = COMPONENT_SIZES.binary_search_by(|row| row.0.cmp(component_id)).ok()?;
	Some((COMPONENT_SIZES[row].1, COMPONENT_SIZES[row].2))
}

/// A node's own size, `data` first, then its component's, and then enough to stack its ports.
pub fn node_size(node: &RNode) -> NodeSize {
	let component = node.data.component_id.as_deref().and_then(component_size);
	let width = component.map_or(DEFAULT_WIDTH, |(width, _)| truthy_or(width, DEFAULT_WIDTH));
	let fixed_height = component.map_or(0.0, |(_, height)| height);
	let height = truthy_or(fixed_height, 0.0);
	let height = if height != 0.0 {
		height
	} else {
		height_for_ports(node, if component.is_some() { 0.0 } else { DEFAULT_MINIMUM_HEIGHT })
	};
	NodeSize {
		width: node.data.width.map_or(width, |given| truthy_or(given, width)),
		height: node.data.height.map_or(height, |given| truthy_or(given, height)),
	}
}

fn height_for_ports(node: &RNode, minimum: f64) -> f64 {
	let unplaced_on = |side: &str| node.ports.iter().filter(|port| port.finite_local().is_none() && port.side.as_deref() == Some(side)).count() as f64;
	let stacked = math_max(unplaced_on("left"), unplaced_on("right"));
	snap_to_grid(math_max(minimum, stacked * PORT_SPACING + HEIGHT_MARGIN))
}

/// A node's rotation in degrees, 0 if it has none.
pub fn node_rotation(node: &RNode) -> f64 {
	node.data.rotation.map_or(0.0, |rotation| truthy_or(rotation, 0.0))
}

fn rotate_about(point: Point, centre: Point, degrees: f64) -> Point {
	if degrees == 0.0 || degrees.is_nan() {
		return point;
	}
	let radians = degrees * std::f64::consts::PI / 180.0;
	let (dx, dy) = (point.x - centre.x, point.y - centre.y);
	let (cos, sin) = (fdlibm::cos(radians), fdlibm::sin(radians));
	Point {
		x: centre.x + dx * cos - dy * sin,
		y: dy * cos + (centre.y + dx * sin),
	}
}

/// The side a port is drawn on once the node is flipped. Only left and right swap horizontally, and top and bottom
/// vertically, so any other text is passed through.
fn flipped_side<'a>(side: Option<&'a str>, node: &RNode) -> Option<&'a str> {
	match side {
		Some("left") if node.data.flip_horizontal => Some("right"),
		Some("right") if node.data.flip_horizontal => Some("left"),
		Some("top") if node.data.flip_vertical => Some("bottom"),
		Some("bottom") if node.data.flip_vertical => Some("top"),
		other => other,
	}
}

/// A port's position in the node's frame, before rotation, and rounded to the grid.
fn unrotated_port_position(node: &RNode, size: NodeSize, port: &RPort) -> Point {
	let NodeSize { width, height } = size;
	let (flip_horizontal, flip_vertical) = (node.data.flip_horizontal, node.data.flip_vertical);
	let side = port.side.as_deref();
	let (x, y) = if let Some(local) = port.finite_local() {
		(if flip_horizontal { width - local.x } else { local.x }, if flip_vertical { height - local.y } else { local.y })
	} else if let Some(offset) = port.offset.filter(|offset| offset.is_finite()) {
		let along = clamp_to_unit(offset);
		let is_mirrored = match side {
			Some("top" | "bottom") => flip_horizontal,
			Some("left" | "right") => flip_vertical,
			_ => false,
		};
		let along = if is_mirrored { 1.0 - along } else { along };
		match flipped_side(side, node) {
			Some("top") => (width * along, 0.0),
			Some("left") => (0.0, height * along),
			Some("right") => (width, height * along),
			Some("bottom") => (width * along, height),
			_ => (0.0, 0.0),
		}
	} else {
		let (slot, slots) = slot_among_unplaced_ports(node, port);
		let spread = (slots - 1.0) * PORT_SPACING;
		let along = |length: f64, is_flipped: bool| {
			let position = (length - spread) * 0.5 + math_max(0.0, slot) * PORT_SPACING;
			if is_flipped { length - position } else { position }
		};
		match flipped_side(side, node) {
			Some("top") => (along(width, flip_horizontal), 0.0),
			Some("left") => (0.0, along(height, flip_vertical)),
			Some("right") => (width, along(height, flip_vertical)),
			Some("bottom") => (along(width, flip_horizontal), height),
			_ => (0.0, 0.0),
		}
	};
	Point { x: snap_to_grid(x), y: snap_to_grid(y) }
}

/// Where a port falls among the ports on its side that aren't placed explicitly, and how many there are. The slot is
/// the first port with its id, so ports sharing an id share a position, and -1 if it isn't on the node at all.
fn slot_among_unplaced_ports(node: &RNode, port: &RPort) -> (f64, f64) {
	let mut slot = -1.0;
	let mut slots = 0.0;
	for other in &node.ports {
		if other.side == port.side && other.finite_local().is_none() {
			if slot < 0.0 && other.id == port.id {
				slot = slots;
			}
			slots += 1.0;
		}
	}
	(slot, slots)
}

/// A port's position relative to the node's corner, with the node's flips and rotation applied.
pub fn port_position(node: &RNode, size: NodeSize, port: &RPort) -> Point {
	let centre = Point { x: size.width * 0.5, y: size.height * 0.5 };
	rotate_about(unrotated_port_position(node, size, port), centre, node_rotation(node))
}

/// The outward direction of a side, with the node's flips and rotation applied. An unknown side has no direction.
pub fn side_normal(node: &RNode, side: Option<&str>) -> Point {
	let (x, y) = match flipped_side(side, node) {
		Some("left") => (-1.0, 0.0),
		Some("right") => (1.0, 0.0),
		Some("top") => (0.0, -1.0),
		Some("bottom") => (0.0, 1.0),
		_ => (0.0, 0.0),
	};
	let radians = node_rotation(node) * std::f64::consts::PI / 180.0;
	let (cos, sin) = (fdlibm::cos(radians), fdlibm::sin(radians));
	Point { x: cos * x - sin * y, y: sin * x + cos * y }
}

/// The side of the node a direction mostly points to. A tie goes to left or right, and no direction at all to right.
fn side_from_normal(normal: Point) -> Side {
	if normal.x.abs() >= normal.y.abs() {
		if normal.x >= 0.0 { Side::Right } else { Side::Left }
	} else if normal.y >= 0.0 {
		Side::Bottom
	} else {
		Side::Top
	}
}

/// The node with this id. The first, if ids repeat.
pub fn find_node<'a>(nodes: &'a [RNode], id: &str) -> Option<&'a RNode> {
	nodes.iter().find(|node| node.id == id)
}

/// A port's position on the canvas, which is on the grid however rotation left it relative to the node.
pub fn port_canvas_position(node: &RNode, port: &RPort) -> Point {
	let relative = port_position(node, node_size(node), port);
	Point {
		x: snap_to_grid(relative.x + snap_to_grid(node.x.value)),
		y: snap_to_grid(relative.y + snap_to_grid(node.y.value)),
	}
}

/// Where a wire attaches, if both the node and the port exist.
pub fn port_anchor(nodes: &[RNode], node_id: &str, port_id: &str) -> Option<Point> {
	let node = find_node(nodes, node_id)?;
	Some(port_canvas_position(node, node.port(port_id)?))
}

/// The way a wire leaves this port, if both the node and the port exist.
pub fn port_exit_side(nodes: &[RNode], node_id: &str, port_id: &str) -> Option<Side> {
	let node = find_node(nodes, node_id)?;
	Some(port_exit_side_on(node, node.port(port_id)?))
}

/// The way a wire leaves this port of this node.
pub fn port_exit_side_on(node: &RNode, port: &RPort) -> Side {
	side_from_normal(side_normal(node, port.side.as_deref()))
}

/// Whether wires have to go around this node. A node with an unusable position doesn't count.
pub fn is_routing_obstacle(node: &RNode) -> bool {
	node.has_finite_position() && (!node.ports.is_empty() || !DECORATIVE_TYPES.contains(&node.node_type.as_deref().unwrap_or_default()))
}

/// Where a node of type `line` starts and ends. With no end given it runs along the node's width.
pub fn line_endpoints(node: &RNode) -> LineEndpoints {
	let size = node_size(node);
	let start = Point { x: snap_to_grid(node.x.value), y: snap_to_grid(node.y.value) };
	let end = Point {
		x: start.x + node.data.line_end_x.unwrap_or(size.width),
		y: start.y + node.data.line_end_y.unwrap_or(0.0),
	};
	let centre = Point { x: size.width * 0.5 + start.x, y: size.height * 0.5 + start.y };
	let rotation = node_rotation(node);
	let (start, end) = (rotate_about(start, centre, rotation), rotate_about(end, centre, rotation));
	LineEndpoints { start_x: start.x, start_y: start.y, end_x: end.x, end_y: end.y }
}

/// The box around a node, rotation included, grown by `padding` on each side.
pub fn node_aabb(node: &RNode, padding: f64) -> Aabb {
	if node.is_line() {
		return line_aabb(node, padding);
	}
	let NodeSize { width, height } = node_size(node);
	let (left, top) = (snap_to_grid(node.x.value), snap_to_grid(node.y.value));
	let (right, bottom) = (width + left, height + top);
	let centre = Point { x: width * 0.5 + left, y: height * 0.5 + top };
	let rotation = node_rotation(node);
	let corners = [Point { x: left, y: top }, Point { x: right, y: top }, Point { x: right, y: bottom }, Point { x: left, y: bottom }]
		.map(|corner| rotate_about(corner, centre, rotation));
	let min = |of: fn(&Point) -> f64| corners.iter().map(of).fold(f64::INFINITY, math_min);
	let max = |of: fn(&Point) -> f64| corners.iter().map(of).fold(f64::NEG_INFINITY, math_max);
	let (x, y) = (min(|corner| corner.x) - padding, min(|corner| corner.y) - padding);
	Aabb {
		x,
		y,
		width: padding + max(|corner| corner.x) - x,
		height: padding + max(|corner| corner.y) - y,
	}
}

fn line_aabb(node: &RNode, padding: f64) -> Aabb {
	let line = line_endpoints(node);
	let half_width = padding + node.data.stroke_width.map_or(DEFAULT_LINE_HALF_WIDTH, |width| width * 0.5);
	Aabb {
		x: math_min(line.start_x, line.end_x) - half_width,
		y: math_min(line.start_y, line.end_y) - half_width,
		width: (line.end_x - line.start_x).abs() + (half_width + half_width),
		height: (line.end_y - line.start_y).abs() + (half_width + half_width),
	}
}

#[derive(Serialize)]
struct NodeGeometry {
	width: f64,
	height: f64,
	#[serde(rename = "isRoutingObstacle")]
	is_routing_obstacle: bool,
	ports: Vec<PortGeometry>,
	#[serde(rename = "edgeNormals")]
	edge_normals: Vec<EdgeNormal>,
	aabb: Aabb,
	#[serde(rename = "lineEndpoints")]
	line_endpoints: Option<LineEndpoints>,
}

#[derive(Serialize)]
struct PortGeometry {
	id: String,
	x: f64,
	y: f64,
	#[serde(rename = "exitAxis")]
	exit_axis: &'static str,
	#[serde(rename = "normalX")]
	normal_x: f64,
	#[serde(rename = "normalY")]
	normal_y: f64,
}

#[derive(Serialize)]
struct EdgeNormal {
	side: &'static str,
	x: f64,
	y: f64,
}

/// The `node_geometry` export: everything the app draws a node with, computed the way routing sees it.
pub fn node_geometry(node_json: &str) -> Result<String, serde_json::Error> {
	let node: RNode = serde_json::from_str(node_json)?;
	let size = node_size(&node);
	let ports = node
		.ports
		.iter()
		.map(|port| {
			let position = port_position(&node, size, port);
			let normal = side_normal(&node, port.side.as_deref());
			PortGeometry {
				id: port.id.clone(),
				x: position.x,
				y: position.y,
				exit_axis: side_from_normal(normal).as_str(),
				normal_x: normal.x,
				normal_y: normal.y,
			}
		})
		.collect();
	let edge_normals = Side::ALL
		.iter()
		.map(|side| {
			let normal = side_normal(&node, Some(side.as_str()));
			EdgeNormal { side: side.as_str(), x: normal.x, y: normal.y }
		})
		.collect();
	serde_json::to_string(&NodeGeometry {
		width: size.width,
		height: size.height,
		is_routing_obstacle: is_routing_obstacle(&node),
		ports,
		edge_normals,
		aabb: node_aabb(&node, 0.0),
		line_endpoints: node.is_line().then(|| line_endpoints(&node)),
	})
}
