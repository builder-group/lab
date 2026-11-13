//! Arranging blocks compactly. Several placing orders each feed a small beam search, the best results get
//! improved by moving and swapping blocks, and each survivor is judged as a real placement on the canvas.

use crate::diagram::Diagram;
use crate::jsinterop::{math_max, math_min, math_round};
use crate::layout::score::{WiringScore, score_wiring};
use crate::layout::studs::{WirePorts, wires_uncrossed_on_studs};
use crate::layout::{BlockPlacement, BlockPort, BlockWire, LayoutContext, ZoneBox, place_blocks};
use crate::routing::geometry::{Aabb, Point, Side, node_aabb, port_anchor, port_canvas_position};
use crate::routing::js_collections::{JsMap, js_sort_by};
use crate::routing::model::{JsNumber, RNode, RNodeData, RWire};
use crate::routing::route_all::{SharedWires, route_placed_wires, share_wires};
use crate::tables::archetypes::Archetype;

/// How far a wire runs straight out of its port before it may turn.
const STUB_LENGTH: f64 = 40.0;
const BEND_COST: f64 = 200.0;
const CROSSING_COST: f64 = 300.0;
/// Charged for a wire passing over a block, on top of `OVERLAP_LENGTH_COST` for each unit it runs inside it.
const OVERLAP_COST: f64 = 600.0;
const OVERLAP_LENGTH_COST: f64 = 8.0;
/// Positions stay on this grid.
const GRID: f64 = 5.0;
/// A block without a gap of its own wants this much room.
const DEFAULT_GAP: f64 = 140.0;
/// Each wire between two blocks asks for this much more room, up to `MAX_GAP`.
const GAP_PER_WIRE: f64 = 30.0;
const MAX_GAP: f64 = 260.0;
/// Most candidates a beam state passes on, and most states a beam keeps.
const BEAM_WIDTH: usize = 3;
const MAX_IMPROVEMENT_PASSES: usize = 8;
const MAX_NUDGES: usize = 400;

fn direction(side: Side) -> (f64, f64) {
	match side {
		Side::Left => (-1.0, 0.0),
		Side::Right => (1.0, 0.0),
		Side::Top => (0.0, -1.0),
		Side::Bottom => (0.0, 1.0),
	}
}

fn snap(value: f64) -> f64 {
	math_round(value / GRID) * GRID
}

/// A horizontal or vertical stretch of a route: `at` is the coordinate that doesn't change.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RouteSegment {
	pub at: f64,
	pub from: f64,
	pub to: f64,
}

/// The rough shape a wire will take, enough to count what it crosses.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WireRoute {
	/// Horizontal segments, then vertical ones.
	segments: [RouteSegment; 5],
	horizontal_count: usize,
	vertical_count: usize,
	points: [Point; 6],
	point_count: usize,
	pub min_x: f64,
	pub max_x: f64,
	pub min_y: f64,
	pub max_y: f64,
}

impl WireRoute {
	/// Out of each port by a stub, then one or two turns between the stubs, meeting halfway when both stubs run the same way.
	pub fn between(start: Point, start_side: Side, end: Point, end_side: Side) -> WireRoute {
		let (start_dx, start_dy) = direction(start_side);
		let (end_dx, end_dy) = direction(end_side);
		let stub = Point { x: start.x + start_dx * STUB_LENGTH, y: start.y + start_dy * STUB_LENGTH };
		let end_stub = Point { x: end.x + end_dx * STUB_LENGTH, y: end.y + end_dy * STUB_LENGTH };
		let mut points = [start; 6];
		points[1] = stub;
		let point_count = match (start_dx == 0.0, end_dx == 0.0) {
			(true, true) => {
				let middle = (stub.y + end_stub.y) * 0.5;
				points[2] = Point { x: stub.x, y: middle };
				points[3] = Point { x: end_stub.x, y: middle };
				points[4] = end_stub;
				points[5] = end;
				6
			}
			(true, false) => {
				points[2] = Point { x: stub.x, y: end_stub.y };
				points[3] = end_stub;
				points[4] = end;
				5
			}
			(false, true) => {
				points[2] = Point { x: end_stub.x, y: stub.y };
				points[3] = end_stub;
				points[4] = end;
				5
			}
			(false, false) => {
				let middle = (stub.x + end_stub.x) * 0.5;
				points[2] = Point { x: middle, y: stub.y };
				points[3] = Point { x: middle, y: end_stub.y };
				points[4] = end_stub;
				points[5] = end;
				6
			}
		};

		let mut horizontal = Vec::with_capacity(5);
		let mut vertical = Vec::with_capacity(5);
		for pair in points[..point_count].windows(2) {
			let (a, b) = (pair[0], pair[1]);
			if a.y != b.y {
				vertical.push(RouteSegment { at: a.x, from: math_min(a.y, b.y), to: math_max(a.y, b.y) });
			} else {
				horizontal.push(RouteSegment { at: a.y, from: math_min(a.x, b.x), to: math_max(a.x, b.x) });
			}
		}
		let mut segments = [RouteSegment::default(); 5];
		let (horizontal_count, vertical_count) = (horizontal.len(), vertical.len());
		for (slot, segment) in segments.iter_mut().zip(horizontal.into_iter().chain(vertical)) {
			*slot = segment;
		}

		let (mut min_x, mut max_x, mut min_y, mut max_y) = (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY);
		for point in &points[..point_count] {
			min_x = math_min(min_x, point.x);
			max_x = math_max(max_x, point.x);
			min_y = math_min(min_y, point.y);
			max_y = math_max(max_y, point.y);
		}
		WireRoute { segments, horizontal_count, vertical_count, points, point_count, min_x, max_x, min_y, max_y }
	}

	pub fn horizontals(&self) -> &[RouteSegment] {
		&self.segments[..self.horizontal_count]
	}

	pub fn verticals(&self) -> &[RouteSegment] {
		&self.segments[self.horizontal_count..self.horizontal_count + self.vertical_count]
	}

	pub fn first_point(&self) -> Point {
		self.points[0]
	}

	pub fn last_point(&self) -> Point {
		self.points[self.point_count - 1]
	}

	/// How many times this route properly crosses another. Touching doesn't count.
	pub fn crossings_with(&self, other: &WireRoute) -> u32 {
		if self.max_x < other.min_x || other.max_x < self.min_x || self.max_y < other.min_y || other.max_y < self.min_y {
			return 0;
		}
		let crossing = |horizontal: &RouteSegment, vertical: &RouteSegment| {
			vertical.at > horizontal.from && vertical.at < horizontal.to && horizontal.at > vertical.from && horizontal.at < vertical.to
		};
		let mut count = 0;
		for horizontal in self.horizontals() {
			count += other.verticals().iter().filter(|vertical| crossing(horizontal, vertical)).count() as u32;
		}
		for vertical in self.verticals() {
			count += other.horizontals().iter().filter(|horizontal| crossing(horizontal, vertical)).count() as u32;
		}
		count
	}
}

/// How much of the straight line between two points runs inside a rectangle, in Manhattan length.
pub fn length_inside(start: Point, end: Point, rect: Aabb) -> f64 {
	let (dx, dy) = (end.x - start.x, end.y - start.y);
	let directions = [-dx, dx, -dy, dy];
	let limits = [start.x - rect.x, rect.x + rect.width - start.x, start.y - rect.y, rect.y + rect.height - start.y];
	let (mut enter, mut leave) = (0.0, 1.0);
	for (direction, limit) in directions.into_iter().zip(limits) {
		if direction == 0.0 {
			if limit < 0.0 {
				return 0.0;
			}
			continue;
		}
		let at = limit / direction;
		if direction < 0.0 {
			if at > leave {
				return 0.0;
			}
			if at > enter {
				enter = at;
			}
		} else {
			if at < enter {
				return 0.0;
			}
			if at < leave {
				leave = at;
			}
		}
	}
	if leave <= enter {
		return 0.0;
	}
	(dx.abs() + dy.abs()) * (leave - enter)
}

/// How many bends a wire needs between two ports facing these ways.
pub fn bends_between(start: Point, start_side: Side, end: Point, end_side: Side) -> f64 {
	let (start_dx, start_dy) = direction(start_side);
	let (end_dx, end_dy) = direction(end_side);
	let (dx, dy) = (end.x - start.x, end.y - start.y);
	let ahead = dx * start_dx + dy * start_dy;
	let sideways = if start_dx != 0.0 { dy } else { dx };
	if start_dx == -end_dx && start_dy == -end_dy {
		// Facing each other. Behind one another takes a loop around.
		if !(ahead > 0.0) {
			4.0
		} else if sideways != 0.0 {
			2.0
		} else {
			0.0
		}
	} else if start_dx == end_dx && start_dy == end_dy {
		if sideways == 0.0 { 4.0 } else { 3.0 }
	} else if ahead > 0.0 && dx * end_dx + dy * end_dy < 0.0 {
		1.0
	} else {
		3.0
	}
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BlockSize {
	pub width: f64,
	pub height: f64,
}

/// What the compact search knows about blocks: their sizes and how wires join them.
pub struct BlockGraph<'a> {
	/// For each pair of blocks, how many wires join them.
	wire_counts: Vec<Vec<f64>>,
	pub sizes: Vec<BlockSize>,
	gaps: Vec<f64>,
	columns: Vec<u8>,
	ports: &'a [BlockPort],
	wires: &'a [BlockWire],
}

/// A wire's position in the arrangement being scored.
struct PlacedWire {
	from: usize,
	to: usize,
	route: WireRoute,
}

/// Costs of an arrangement with one block taken out, so that trying places for that block only has to add what it changes.
pub struct CostWithout {
	pub total: f64,
	pub aspect: f64,
	pub flow: f64,
	/// Each wire that doesn't touch the block, by its index, if both ends are placed.
	pub routes: Vec<(usize, WireRoute)>,
}

/// Costs of an arrangement kept for trying swaps against.
pub struct ScoredRoutes {
	pub total: f64,
	pub aspect: f64,
	pub flow: f64,
	/// Each wire's cost and route, if both its ends are placed.
	pub routes: Vec<Option<(f64, WireRoute)>>,
	/// How many times each pair of wires crosses, as `wire * wires + other`.
	pub crossings: Vec<u8>,
}

impl<'a> BlockGraph<'a> {
	pub fn new(sizes: Vec<BlockSize>, gaps: Vec<f64>, columns: Vec<u8>, ports: &'a [BlockPort], wires: &'a [BlockWire]) -> Self {
		let count = sizes.len();
		let mut wire_counts = vec![vec![0.0; count]; count];
		for wire in wires {
			let (Some(from), Some(to)) = (ports.get(wire.from), ports.get(wire.to)) else {
				continue;
			};
			if from.block < count && to.block < count && from.block != to.block {
				wire_counts[from.block][to.block] += 1.0;
				wire_counts[to.block][from.block] += 1.0;
			}
		}
		BlockGraph { wire_counts, sizes, gaps, columns, ports, wires }
	}

	pub fn from_context(context: &'a LayoutContext) -> Self {
		let sizes = context.blocks.iter().map(|block| BlockSize { width: block.width, height: block.height }).collect();
		let gaps = context.blocks.iter().map(|block| block.gap).collect();
		let columns = context.blocks.iter().map(|block| block.column).collect();
		BlockGraph::new(sizes, gaps, columns, &context.block_ports.ports, &context.block_ports.wires)
	}

	fn rect_of(&self, block: usize, position: Point) -> Aabb {
		let size = self.sizes[block];
		Aabb { x: position.x, y: position.y, width: size.width, height: size.height }
	}

	/// Penalises a layout for being much longer one way than the other.
	fn aspect_cost(&self, position_of: impl Fn(usize) -> Option<Point>) -> f64 {
		let (mut min_x, mut min_y, mut max_x, mut max_y) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
		let mut any = false;
		for (block, size) in self.sizes.iter().enumerate() {
			let Some(position) = position_of(block) else {
				continue;
			};
			any = true;
			min_x = math_min(min_x, position.x);
			min_y = math_min(min_y, position.y);
			max_x = math_max(max_x, position.x + size.width);
			max_y = math_max(max_y, position.y + size.height);
		}
		if !any {
			return 0.0;
		}
		let (width, height) = (max_x - min_x, max_y - min_y);
		math_max(0.0, math_max(width, height) + math_min(width, height) * -1.6) * 4.0
	}

	/// How much wiring runs against the layout's best direction. Wires between columns should all run one way, from the
	/// earlier column to the later, and any way will do so long as it's the same for all of them.
	fn flow_cost(&self, position_of: impl Fn(usize) -> Option<Point>) -> f64 {
		let column = |block: usize| self.columns.get(block).copied().unwrap_or(1);
		let mut against = [0.0; 4];
		let mut any = false;
		for wire in self.wires {
			let (from, to) = (self.ports[wire.from].block, self.ports[wire.to].block);
			let (from_column, to_column) = (column(from), column(to));
			if from_column == to_column {
				continue;
			}
			let (Some(from_position), Some(to_position)) = (position_of(from), position_of(to)) else {
				continue;
			};
			any = true;
			let (later, later_position, earlier, earlier_position) =
				if to_column > from_column { (to, to_position, from, from_position) } else { (from, from_position, to, to_position) };
			let (later_size, earlier_size) = (self.sizes[later], self.sizes[earlier]);
			let dx = (later_position.x + later_size.width * 0.5) - (earlier_position.x + earlier_size.width * 0.5);
			let dy = (later_position.y + later_size.height * 0.5) - (earlier_position.y + earlier_size.height * 0.5);
			against[0] += wire.weight * math_max(0.0, -dy);
			against[1] += wire.weight * math_max(0.0, dy);
			against[2] += wire.weight * math_max(0.0, -dx);
			against[3] += wire.weight * math_max(0.0, dx);
		}
		if !any {
			return 0.0;
		}
		against.into_iter().fold(f64::INFINITY, math_min)
	}

	/// Where a port is, if its block has been placed.
	fn port_position(&self, placements: &[Option<Point>], port: usize) -> Option<Point> {
		let port = &self.ports[port];
		placements[port.block].map(|position| Point { x: position.x + port.x, y: position.y + port.y })
	}

	/// What it costs for a wire's line to run over the blocks it doesn't belong to.
	fn overlap_cost(&self, start: Point, end: Point, placements: &[Option<Point>], ends: (usize, usize)) -> f64 {
		let mut cost = 0.0;
		for (block, position) in placements.iter().enumerate() {
			let Some(position) = position else {
				continue;
			};
			if block == ends.0 || block == ends.1 {
				continue;
			}
			let inside = length_inside(start, end, self.rect_of(block, *position));
			if inside > 0.0 {
				cost += inside * OVERLAP_LENGTH_COST + OVERLAP_COST;
			}
		}
		cost
	}

	/// The cost and route of one wire, if both ends are placed.
	fn wire_cost(&self, placements: &[Option<Point>], wire: &BlockWire) -> Option<(f64, WireRoute)> {
		let start = self.port_position(placements, wire.from)?;
		let end = self.port_position(placements, wire.to)?;
		let (from, to) = (&self.ports[wire.from], &self.ports[wire.to]);
		let bends = bends_between(start, from.side, end, to.side);
		let overlap = self.overlap_cost(start, end, placements, (from.block, to.block));
		let route = WireRoute::between(start, from.side, end, to.side);
		Some((wire.weight * ((end.x - start.x).abs() + (end.y - start.y).abs() + bends * BEND_COST + overlap), route))
	}

	/// Two wires on the same port meet there, and that isn't a crossing.
	fn share_a_port(&self, first: (usize, usize), second: (usize, usize)) -> bool {
		first.0 == second.0 || first.0 == second.1 || first.1 == second.0 || first.1 == second.1
	}

	/// Everything an arrangement costs.
	pub fn arrangement_cost(&self, placements: &[Option<Point>]) -> f64 {
		let position_of = |block: usize| placements[block];
		let mut total = self.aspect_cost(position_of) + self.flow_cost(position_of);
		let mut placed = Vec::with_capacity(self.wires.len());
		for wire in self.wires {
			if let Some((cost, route)) = self.wire_cost(placements, wire) {
				total += cost;
				placed.push(PlacedWire { from: wire.from, to: wire.to, route });
			}
		}
		for (index, first) in placed.iter().enumerate() {
			for second in &placed[index + 1..] {
				if !self.share_a_port((first.from, first.to), (second.from, second.to)) {
					total += f64::from(first.route.crossings_with(&second.route)) * CROSSING_COST;
				}
			}
		}
		total
	}

	/// The costs of an arrangement that `block` is about to be placed into.
	pub fn cost_without(&self, placements: &[Option<Point>], block: usize) -> CostWithout {
		let total = self.arrangement_cost(placements);
		let mut routes = Vec::new();
		for (index, wire) in self.wires.iter().enumerate() {
			let (from, to) = (&self.ports[wire.from], &self.ports[wire.to]);
			if from.block == block || to.block == block {
				continue;
			}
			let (Some(start), Some(end)) = (self.port_position(placements, wire.from), self.port_position(placements, wire.to)) else {
				continue;
			};
			routes.push((index, WireRoute::between(start, from.side, end, to.side)));
		}
		let position_of = |block: usize| placements[block];
		let aspect = self.aspect_cost(position_of);
		let flow = self.flow_cost(position_of);
		CostWithout { total, aspect, flow, routes }
	}

	/// The cost of an arrangement with `block` at a position, given the costs without it.
	pub fn cost_with_block_at(&self, placements: &[Option<Point>], block: usize, position: Point, base: &CostWithout) -> f64 {
		let position_of = |index: usize| if index == block { Some(position) } else { placements[index] };
		let aspect = self.aspect_cost(position_of);
		let flow = self.flow_cost(position_of);
		let mut total = base.total - base.aspect - base.flow + aspect + flow;

		let mut moved = Vec::new();
		for wire in self.wires {
			let (from, to) = (&self.ports[wire.from], &self.ports[wire.to]);
			if from.block != block && to.block != block {
				continue;
			}
			let (Some(from_position), Some(to_position)) = (position_of(from.block), position_of(to.block)) else {
				continue;
			};
			let start = Point { x: from_position.x + from.x, y: from_position.y + from.y };
			let end = Point { x: to_position.x + to.x, y: to_position.y + to.y };
			let bends = bends_between(start, from.side, end, to.side);
			let overlap = self.overlap_cost(start, end, placements, (from.block, to.block));
			total += ((end.x - start.x).abs() + (end.y - start.y).abs() + bends * BEND_COST + overlap) * wire.weight;
			moved.push(PlacedWire { from: wire.from, to: wire.to, route: WireRoute::between(start, from.side, end, to.side) });
		}

		for (index, wire) in moved.iter().enumerate() {
			let ports = (wire.from, wire.to);
			for (other, route) in &base.routes {
				let other = &self.wires[*other];
				if !self.share_a_port(ports, (other.from, other.to)) {
					total += f64::from(wire.route.crossings_with(route)) * CROSSING_COST;
				}
			}
			for other in &moved[index + 1..] {
				if !self.share_a_port(ports, (other.from, other.to)) {
					total += f64::from(wire.route.crossings_with(&other.route)) * CROSSING_COST;
				}
			}
		}

		// Other wires now run over this block.
		let rect = self.rect_of(block, position);
		for (index, route) in &base.routes {
			let wire = &self.wires[*index];
			if self.ports[wire.from].block == block || self.ports[wire.to].block == block {
				continue;
			}
			let inside = length_inside(route.first_point(), route.last_point(), rect);
			if inside > 0.0 {
				total += (inside * OVERLAP_LENGTH_COST + OVERLAP_COST) * wire.weight;
			}
		}
		total
	}

	/// The costs of an arrangement, with what trying swaps needs.
	pub fn scored_routes(&self, placements: &[Option<Point>]) -> ScoredRoutes {
		let routes: Vec<_> = self.wires.iter().map(|wire| self.wire_cost(placements, wire)).collect();
		let position_of = |block: usize| placements[block];
		let aspect = self.aspect_cost(position_of);
		let flow = self.flow_cost(position_of);
		let wire_total = routes.iter().flatten().fold(-0.0, |sum: f64, (cost, _)| sum + cost);
		let mut total = aspect + flow + wire_total;
		let count = self.wires.len();
		let mut crossings = vec![0u8; count * count];
		for (index, route) in routes.iter().enumerate() {
			let Some((_, route)) = route else {
				continue;
			};
			let ports = (self.wires[index].from, self.wires[index].to);
			for (other_index, other) in routes.iter().enumerate().skip(index + 1) {
				let Some((_, other)) = other else {
					continue;
				};
				if self.share_a_port(ports, (self.wires[other_index].from, self.wires[other_index].to)) {
					continue;
				}
				let count_crossing = route.crossings_with(other);
				crossings[index * count + other_index] = count_crossing as u8;
				crossings[other_index * count + index] = count_crossing as u8;
				total += f64::from(count_crossing) * CROSSING_COST;
			}
		}
		ScoredRoutes { total, aspect, flow, routes, crossings }
	}

	/// The cost of placements in which `first` and `second` have just swapped, given the score from before the swap.
	pub fn cost_after_swap(&self, placements: &[Option<Point>], first: usize, second: usize, before: &ScoredRoutes) -> f64 {
		let position_of = |block: usize| placements[block];
		let aspect = self.aspect_cost(position_of);
		let flow = self.flow_cost(position_of);
		let mut total = flow + (aspect + (before.total - before.aspect - before.flow));
		let touches = |wire: &BlockWire| {
			let (from, to) = (self.ports[wire.from].block, self.ports[wire.to].block);
			from == first || to == second || from == second || to == first
		};

		let mut changed: Vec<(usize, Option<(f64, WireRoute)>)> = Vec::new();
		for (index, wire) in self.wires.iter().enumerate() {
			if !touches(wire) {
				continue;
			}
			if let Some((cost, _)) = &before.routes[index] {
				total -= cost;
			}
			let replacement = self.wire_cost(placements, wire);
			if let Some((cost, _)) = &replacement {
				total += cost;
			}
			changed.push((index, replacement));
		}

		let count = self.wires.len();
		for (position, (index, replacement)) in changed.iter().enumerate() {
			let wire = &self.wires[*index];
			let ports = (wire.from, wire.to);
			let new_route = replacement.as_ref().map(|(_, route)| route);
			for (other_index, other) in self.wires.iter().enumerate() {
				if touches(other) || self.share_a_port(ports, (other.from, other.to)) {
					continue;
				}
				let old = f64::from(before.crossings[index * count + other_index]);
				let now = match (new_route, &before.routes[other_index]) {
					(Some(route), Some((_, other_route))) => f64::from(route.crossings_with(other_route)),
					_ => 0.0,
				};
				total += (now - old) * CROSSING_COST;
			}
			for (other_index, other_replacement) in &changed[position + 1..] {
				let other = &self.wires[*other_index];
				if self.share_a_port(ports, (other.from, other.to)) {
					continue;
				}
				let old = f64::from(before.crossings[index * count + other_index]);
				let now = match (new_route, other_replacement) {
					(Some(route), Some((_, other_route))) => f64::from(route.crossings_with(other_route)),
					_ => 0.0,
				};
				total += (now - old) * CROSSING_COST;
			}
		}

		// Wires that stay put now run over these blocks in different places. Each block's old place is the other's new one.
		for (index, wire) in self.wires.iter().enumerate() {
			if touches(wire) {
				continue;
			}
			let Some((_, route)) = &before.routes[index] else {
				continue;
			};
			for (block, other_block) in [(first, second), (second, first)] {
				for (position, sign) in [(placements[other_block], -1.0), (placements[block], 1.0)] {
					let Some(position) = position else {
						continue;
					};
					let inside = length_inside(route.first_point(), route.last_point(), self.rect_of(block, position));
					if inside > 0.0 {
						total += (inside * OVERLAP_LENGTH_COST + OVERLAP_COST) * (sign * wire.weight);
					}
				}
			}
		}
		total
	}

	/// The room to leave between two blocks.
	fn gap_between(&self, first: usize, second: usize) -> f64 {
		let gap_of = |block: usize| self.gaps.get(block).copied().unwrap_or(DEFAULT_GAP);
		let wires = self.wire_counts.get(first).and_then(|row| row.get(second)).map_or(0.0, |count| count * GAP_PER_WIRE);
		math_min(math_max(gap_of(first), gap_of(second)) + wires, MAX_GAP)
	}

	/// Whether two blocks are too close, forgiving `slack` of the room they should leave.
	fn too_close(&self, first: usize, at: Point, second: usize, other: Point, slack: f64) -> bool {
		let room = self.gap_between(first, second) - slack;
		let (first_size, second_size) = (self.sizes[first], self.sizes[second]);
		at.x < room + (other.x + second_size.width)
			&& other.x < room + (at.x + first_size.width)
			&& at.y < room + (other.y + second_size.height)
			&& other.y < room + (at.y + first_size.height)
	}

	fn is_free(&self, placements: &[Option<Point>], block: usize, at: Point) -> bool {
		placements.iter().enumerate().all(|(other, position)| match position {
			Some(position) if other != block => !self.too_close(block, at, other, *position, 0.0),
			_ => true,
		})
	}

	/// Where a block might go: beside each placed block, lined up with it or with the wires between them, and failing that,
	/// past everything.
	pub fn candidate_positions(&self, placements: &[Option<Point>], block: usize) -> Vec<Point> {
		let size = self.sizes[block];
		let mut candidates: Vec<Point> = Vec::new();
		let add = |candidates: &mut Vec<Point>, x: f64, y: f64| {
			if !candidates.iter().any(|candidate| candidate.x == x && candidate.y == y) {
				candidates.push(Point { x, y });
			}
		};
		let mut any_placed = false;
		for (other, position) in placements.iter().enumerate() {
			let Some(position) = position else {
				continue;
			};
			if other == block {
				continue;
			}
			any_placed = true;
			let other_size = self.sizes[other];
			let (mut wired_xs, mut wired_ys) = (Vec::new(), Vec::new());
			for wire in self.wires {
				let (from, to) = (&self.ports[wire.from], &self.ports[wire.to]);
				let (mine, theirs) = if from.block == block && to.block == other {
					(from, to)
				} else if from.block == other && to.block == block {
					(to, from)
				} else {
					continue;
				};
				let (my_dx, my_dy) = direction(mine.side);
				let (their_dx, their_dy) = direction(theirs.side);
				if my_dx != 0.0 && -my_dx == their_dx {
					wired_ys.push(position.y + theirs.y - mine.y);
				} else if my_dy != 0.0 && -my_dy == their_dy {
					wired_xs.push(position.x + theirs.x - mine.x);
				}
			}
			let ys = aligned_coordinates(position.y, other_size.height, size.height, wired_ys);
			let xs = aligned_coordinates(position.x, other_size.width, size.width, wired_xs);
			let gap = self.gap_between(block, other);

			let left = snap(position.x - gap - size.width);
			let right = snap(gap + (position.x + other_size.width));
			for y in ys {
				let y = snap(y);
				add(&mut candidates, right, y);
				add(&mut candidates, left, y);
			}
			let above = snap(position.y - gap - size.height);
			let below = snap(gap + (position.y + other_size.height));
			for x in xs {
				let x = snap(x);
				add(&mut candidates, x, below);
				add(&mut candidates, x, above);
			}
		}
		if !any_placed {
			return vec![Point { x: 0.0, y: 0.0 }];
		}
		candidates.retain(|candidate| self.is_free(placements, block, *candidate));
		if !candidates.is_empty() {
			return candidates;
		}

		let (mut min_x, mut min_y, mut max_x, mut max_y) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
		let mut largest_gap = 0.0;
		for (other, position) in placements.iter().enumerate() {
			let Some(position) = position else {
				continue;
			};
			if other == block {
				continue;
			}
			let other_size = self.sizes[other];
			min_x = math_min(min_x, position.x);
			min_y = math_min(min_y, position.y);
			max_x = math_max(max_x, position.x + other_size.width);
			max_y = math_max(max_y, position.y + other_size.height);
			largest_gap = math_max(largest_gap, self.gap_between(block, other));
		}
		vec![
			Point { x: ((max_x + largest_gap) / GRID).ceil() * GRID, y: snap(min_y) },
			Point { x: snap(min_x), y: ((max_y + largest_gap) / GRID).ceil() * GRID },
		]
	}

	/// The lowest-cost candidate. Of equals, the first.
	fn best_candidate(&self, placements: &[Option<Point>], block: usize, candidates: &[Point], base: &CostWithout) -> Option<(Point, f64)> {
		let mut best: Option<(Point, f64)> = None;
		for candidate in candidates {
			let cost = self.cost_with_block_at(placements, block, *candidate, base);
			if best.is_none_or(|(_, best_cost)| best_cost > cost) {
				best = Some((*candidate, cost));
			}
		}
		best
	}

	fn wire_weight_of(&self, block: usize) -> f64 {
		self.wires
			.iter()
			.filter(|wire| self.ports[wire.from].block == block || self.ports[wire.to].block == block)
			.fold(-0.0, |sum, wire| sum + wire.weight)
	}

	/// The orders to try placing blocks in: most wired first, breadth first from there, as given, and largest first. Their
	/// order decides between arrangements of equal cost.
	fn placing_orders(&self) -> [Vec<usize>; 4] {
		let count = self.sizes.len();
		let mut most_wired: Vec<usize> = (0..count).collect();
		let weights: Vec<f64> = (0..count).map(|block| self.wire_weight_of(block)).collect();
		js_sort_by(&mut most_wired, |&right, &left| {
			let difference = weights[left] - weights[right];
			difference < 0.0 || (!(difference > 0.0) && right < left)
		});

		let mut largest: Vec<usize> = (0..count).collect();
		let area = |block: usize| self.sizes[block].width * self.sizes[block].height;
		js_sort_by(&mut largest, |&right, &left| {
			let difference = area(left) - area(right);
			difference < 0.0 || (!(difference > 0.0) && left > right)
		});

		let breadth_first = self.breadth_first_order(&most_wired);
		[most_wired, breadth_first, (0..count).collect(), largest]
	}

	fn breadth_first_order(&self, starts: &[usize]) -> Vec<usize> {
		let mut visited: Vec<usize> = Vec::with_capacity(starts.len());
		for &start in starts {
			if visited.contains(&start) {
				continue;
			}
			visited.push(start);
			let mut queue = std::collections::VecDeque::from([start]);
			while let Some(block) = queue.pop_front() {
				let mut neighbours: Vec<(usize, f64)> = Vec::new();
				for wire in self.wires {
					let (from, to) = (self.ports[wire.from].block, self.ports[wire.to].block);
					let neighbour = if from == block {
						to
					} else if to == block {
						from
					} else {
						continue;
					};
					if neighbour == block || visited.contains(&neighbour) {
						continue;
					}
					match neighbours.iter_mut().find(|(known, _)| *known == neighbour) {
						Some((_, weight)) => *weight += wire.weight,
						None => neighbours.push((neighbour, wire.weight)),
					}
				}
				js_sort_by(&mut neighbours, |right, left| {
					let difference = left.1 - right.1;
					difference < 0.0 || (!(difference > 0.0) && right.0 < left.0)
				});
				for (neighbour, _) in neighbours {
					if !visited.contains(&neighbour) {
						visited.push(neighbour);
						queue.push_back(neighbour);
					}
				}
			}
		}
		visited
	}

	/// Places blocks one by one in this order, keeping the best few arrangements after each.
	fn beam_search(&self, order: &[usize]) -> Vec<Vec<Option<Point>>> {
		let mut beam: Vec<(Vec<Option<Point>>, f64)> = vec![(vec![None; self.sizes.len()], 0.0)];
		for &block in order {
			let mut next: Vec<(Vec<Option<Point>>, f64)> = Vec::new();
			for (state, _) in &beam {
				let mut placements = state.clone();
				let base = self.cost_without(&placements, block);
				let mut scored: Vec<(Point, f64)> = self
					.candidate_positions(&placements, block)
					.into_iter()
					.map(|candidate| (candidate, self.cost_with_block_at(&placements, block, candidate, &base)))
					.collect();
				js_sort_by(&mut scored, |right, left| right.1 < left.1);
				scored.truncate(BEAM_WIDTH);
				if scored.is_empty() {
					placements[block] = Some(Point { x: 0.0, y: 0.0 });
					let cost = self.arrangement_cost(&placements);
					next.push((placements, cost));
					continue;
				}
				for (candidate, cost) in scored {
					let mut placed = state.clone();
					placed[block] = Some(candidate);
					if !next.iter().any(|(known, _)| *known == placed) {
						next.push((placed, cost));
					}
				}
			}
			js_sort_by(&mut next, |right, left| right.1 < left.1);
			next.truncate(BEAM_WIDTH);
			beam = next;
		}
		beam.into_iter().map(|(placements, _)| placements).collect()
	}

	/// Moves each block to its best place, then tries swapping each pair, until a pass changes nothing.
	fn improve(&self, placements: &mut [Option<Point>]) {
		for _ in 0..MAX_IMPROVEMENT_PASSES {
			let mut changed = false;
			for block in 0..placements.len() {
				let current = placements[block].take();
				let base = self.cost_without(placements, block);
				let current_cost = match current {
					Some(position) => self.cost_with_block_at(placements, block, position, &base),
					None => base.total,
				};
				let candidates = self.candidate_positions(placements, block);
				let best = self.best_candidate(placements, block, &candidates, &base);
				placements[block] = current;
				if let Some((position, cost)) = best {
					let same = current.is_some_and(|current| current.x == position.x && current.y == position.y);
					if !same && cost < current_cost {
						placements[block] = Some(position);
						changed = true;
					}
				}
			}

			let mut scored = self.scored_routes(placements);
			for first in 0..placements.len() {
				for second in first + 1..placements.len() {
					placements.swap(first, second);
					if self.any_too_close(placements) || self.cost_after_swap(placements, first, second, &scored) >= scored.total {
						placements.swap(first, second);
					} else {
						scored = self.scored_routes(placements);
						changed = true;
					}
				}
			}
			if !changed {
				break;
			}
		}
	}

	fn any_too_close(&self, placements: &[Option<Point>]) -> bool {
		placements.iter().enumerate().any(|(first, position)| {
			let Some(position) = position else {
				return false;
			};
			placements.iter().enumerate().skip(first + 1).any(|(second, other)| match other {
				Some(other) => self.too_close(first, *position, second, *other, 0.0),
				None => false,
			})
		})
	}

	/// Steps each block towards the middle of the layout, a grid step at a time, while that costs no more.
	fn nudge_towards_centre(&self, placements: &mut [Option<Point>]) {
		let count = placements.len();
		if count < 2 {
			return;
		}
		for block in 0..count {
			for along_x in [true, false] {
				let Some(mut at) = placements[block] else {
					continue;
				};
				placements[block] = None;
				let base = self.cost_without(placements, block);
				placements[block] = Some(at);
				for _ in 0..MAX_NUDGES {
					let (mut sum_x, mut sum_y) = (0.0, 0.0);
					for (index, position) in placements.iter().enumerate() {
						if let Some(position) = position {
							sum_x += position.x + self.sizes[index].width * 0.5;
							sum_y += position.y + self.sizes[index].height * 0.5;
						}
					}
					let (mean, centre) = if along_x {
						(sum_x / count as f64, at.x + self.sizes[block].width * 0.5)
					} else {
						(sum_y / count as f64, at.y + self.sizes[block].height * 0.5)
					};
					let step = if mean > centre + GRID * 0.5 {
						GRID
					} else if mean < centre - GRID * 0.5 {
						-GRID
					} else {
						break;
					};
					let next = if along_x { Point { x: at.x + step, y: at.y } } else { Point { x: at.x, y: at.y + step } };
					if !self.is_free(placements, block, next) {
						break;
					}
					let current = self.cost_with_block_at(placements, block, at, &base);
					if self.cost_with_block_at(placements, block, next, &base) > current {
						break;
					}
					placements[block] = Some(next);
					at = next;
				}
			}
		}
	}

	/// Every candidate arrangement, best first. Larger diagrams get fewer, since each is expensive to judge.
	pub fn search(&self, diagram_size: usize, warm_start: Option<&WarmStart>) -> Vec<CompactCandidate> {
		match warm_start {
			Some(warm_start) => self.repair(warm_start).into_iter().collect(),
			None => self.search_from_scratch(diagram_size),
		}
	}

	/// Reuses an earlier arrangement, moving only the blocks that have ended up too close, as long as it stays about as good.
	fn repair(&self, warm_start: &WarmStart) -> Option<CompactCandidate> {
		if self.sizes.is_empty() || self.sizes.len() != warm_start.positions.len() {
			return None;
		}
		let mut placements: Vec<Option<Point>> = warm_start.positions.iter().copied().map(Some).collect();
		for block in 0..placements.len() {
			let Some(at) = placements[block].take() else {
				continue;
			};
			let clashes = placements
				.iter()
				.enumerate()
				.any(|(other, position)| position.is_some_and(|position| self.too_close(block, at, other, position, GRID)));
			let mut placed = at;
			if clashes {
				let base = self.cost_without(&placements, block);
				let candidates = self.candidate_positions(&placements, block);
				if let Some((position, _)) = self.best_candidate(&placements, block, &candidates, &base) {
					placed = position;
				}
			}
			placements[block] = Some(placed);
		}
		let cost = self.arrangement_cost(&placements);
		let positions = normalised_positions(&placements);
		(cost <= warm_start.reference_cost * 1.1).then_some(CompactCandidate { cost, positions })
	}

	fn search_from_scratch(&self, diagram_size: usize) -> Vec<CompactCandidate> {
		let count = self.sizes.len();
		if count == 0 {
			return Vec::new();
		}
		let wanted = match diagram_size {
			0..=40 => 6,
			41..=80 => 4,
			81..=200 => 2,
			_ => 1,
		};

		let mut starts: Vec<(Vec<Option<Point>>, f64)> = Vec::new();
		for order in self.placing_orders() {
			for placements in self.beam_search(&order) {
				if !starts.iter().any(|(known, _)| *known == placements) {
					let cost = self.arrangement_cost(&placements);
					starts.push((placements, cost));
				}
			}
		}
		let most_starts = BEAM_WIDTH.max(wanted * 3);
		if starts.len() > most_starts {
			let mut cheapest: Vec<usize> = (0..starts.len()).collect();
			js_sort_by(&mut cheapest, |&right, &left| starts[right].1 < starts[left].1);
			cheapest.truncate(most_starts);
			let mut index = 0;
			starts.retain(|_| {
				let keep = cheapest.contains(&index);
				index += 1;
				keep
			});
		}

		let mut results: Vec<CompactCandidate> = Vec::new();
		for (mut placements, _) in starts {
			self.improve(&mut placements);
			self.nudge_towards_centre(&mut placements);
			let cost = self.arrangement_cost(&placements);
			let positions = normalised_positions(&placements);
			if !results.iter().any(|known| known.positions == positions) {
				results.push(CompactCandidate { cost, positions });
			}
		}
		js_sort_by(&mut results, |right, left| right.cost < left.cost);
		results.truncate(wanted);
		results
	}
}

/// Coordinates to try along one axis: flush with either edge of the other block, centred on it, each place wires ask for,
/// and the middle of those.
fn aligned_coordinates(at: f64, other_extent: f64, extent: f64, mut wired: Vec<f64>) -> Vec<f64> {
	let mut coordinates = vec![at, at + other_extent - extent, at + (other_extent - extent) * 0.5];
	coordinates.extend_from_slice(&wired);
	if !wired.is_empty() {
		crate::routing::js_collections::sort_numbers(&mut wired);
		coordinates.push(wired[wired.len() / 2]);
	}
	coordinates
}

/// Positions relative to the top left block, on the grid. Blocks not placed count as being at the origin.
pub fn normalised_positions(placements: &[Option<Point>]) -> Vec<Point> {
	let position = |placement: &Option<Point>| placement.unwrap_or(Point { x: 0.0, y: 0.0 });
	let min_x = placements.iter().fold(f64::INFINITY, |min, placement| math_min(min, position(placement).x));
	let min_y = placements.iter().fold(f64::INFINITY, |min, placement| math_min(min, position(placement).y));
	placements
		.iter()
		.map(|placement| {
			let at = position(placement);
			Point { x: snap(at.x - min_x), y: snap(at.y - min_y) }
		})
		.collect()
}

/// An earlier arrangement to start from.
pub struct WarmStart<'a> {
	pub positions: &'a [Point],
	/// What the earlier arrangement cost. One much worse than this is dropped.
	pub reference_cost: f64,
}

/// An arrangement of blocks and what the search thinks of it.
#[derive(Clone, Debug, PartialEq)]
pub struct CompactCandidate {
	pub cost: f64,
	pub positions: Vec<Point>,
}

/// Where a port of a chassis ground has been moved to.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PortSeat {
	pub side: &'static str,
	pub offset: f64,
}

/// A port of a chassis ground waiting for its seat.
struct SeatRequest<'a> {
	port: &'a str,
	side: &'static str,
	/// How far along the side it wants to be.
	along: f64,
}

/// How far apart seats go on a side.
const SEAT_SPACING: f64 = 25.0;
const SEAT_SIDES: [&str; 4] = ["left", "right", "top", "bottom"];

fn is_side_way(side: &str) -> bool {
	side == "left" || side == "right"
}

/// Turns each chassis ground's ports towards what they're wired to, evenly spread along each side, and says what it did.
/// Nodes that turn or flip, have custom or placed ports, or have a direct wire are left alone. Moves ports in `nodes` as it
/// goes, so a later chassis ground sees where an earlier one's ports went.
pub fn seat_chassis_ground_ports(nodes: &mut [RNode], diagram: &Diagram, wires: &[RWire]) -> JsMap<String, JsMap<String, PortSeat>> {
	let mut seated: JsMap<String, JsMap<String, PortSeat>> = JsMap::default();
	for index in 0..nodes.len() {
		let node = &nodes[index];
		let Some(session_node) = diagram.nodes.iter().find(|session_node| session_node.id == node.id) else {
			continue;
		};
		if session_node.archetype_of_component() != Some(Archetype::ChassisGround)
			|| node.data.rotation.unwrap_or(0.0) % 360.0 != 0.0
			|| node.data.flip_horizontal
			|| node.data.flip_vertical
			|| node.ports.iter().any(|port| port.is_custom || port.local.is_some())
		{
			continue;
		}
		let is_direct = |wire: &RWire| wire.connection_type.as_deref() == Some("direct") && (wire.source_node_id == node.id || wire.target_node_id == node.id);
		if wires.iter().any(is_direct) {
			continue;
		}

		let bounds = node_aabb(node, 0.0);
		let centre = Point { x: bounds.x + bounds.width * 0.5, y: bounds.y + bounds.height * 0.5 };
		let mut requests: Vec<SeatRequest> = Vec::new();
		let mut anything_changes = false;
		for port in &node.ports {
			let on_port = |wire: &&RWire| {
				(wire.source_node_id == node.id && wire.source_port_id == port.id) || (wire.target_node_id == node.id && wire.target_port_id == port.id)
			};
			let attached: Vec<&RWire> = wires.iter().filter(on_port).collect();
			let far_end = match attached[..] {
				[wire] if wire.source_node_id != wire.target_node_id => {
					let (far_node, far_port) = if wire.source_node_id == node.id {
						(&wire.target_node_id, &wire.target_port_id)
					} else {
						(&wire.source_node_id, &wire.source_port_id)
					};
					port_anchor(nodes, far_node, far_port)
				}
				_ => None,
			};
			let (side, towards) = match far_end {
				Some(far) => {
					let (dx, dy) = (far.x - centre.x, far.y - centre.y);
					let side = if dx.abs() >= dy.abs() {
						if dx < 0.0 { "left" } else { "right" }
					} else if dy < 0.0 {
						"top"
					} else {
						"bottom"
					};
					(side, far)
				}
				None => {
					let side = match port.side.as_deref() {
						Some("left") => "left",
						Some("right") => "right",
						Some("top") => "top",
						_ => "bottom",
					};
					(side, port_canvas_position(node, port))
				}
			};
			anything_changes |= port.side.as_deref() != Some(side);
			requests.push(SeatRequest { port: &port.id, side, along: if is_side_way(side) { towards.y } else { towards.x } });
		}
		if !anything_changes {
			continue;
		}

		let mut seats: JsMap<String, PortSeat> = JsMap::default();
		for side in SEAT_SIDES {
			let mut on_side: Vec<&SeatRequest> = requests.iter().filter(|request| request.side == side).collect();
			js_sort_by(&mut on_side, |right, left| right.along < left.along);
			let extent = if is_side_way(side) { bounds.height } else { bounds.width };
			let start = (extent + (on_side.len() as i32 - 1) as f64 * -SEAT_SPACING) * 0.5;
			for (position, request) in on_side.iter().enumerate() {
				seats.insert(request.port.to_string(), PortSeat { side, offset: (start + position as f64 * SEAT_SPACING) / extent });
			}
		}
		let node_id = node.id.clone();
		for port in &mut nodes[index].ports {
			if let Some(seat) = seats.get(&port.id) {
				port.side = Some(seat.side.to_string());
				port.offset = Some(seat.offset);
			}
		}
		seated.insert(node_id, seats);
	}
	seated
}

/// Turns a placement into the nodes it means: moved, with areas and zones sized to their boxes.
fn placed_nodes(context: &LayoutContext, placement: &BlockPlacement) -> Vec<RNode> {
	let mut nodes: Vec<RNode> = context
		.all_nodes
		.iter()
		.filter(|node| !context.excluded.contains(node.id.as_str()))
		.map(|node| {
			let mut node = node.clone();
			if let Some(position) = placement.positions.get(&node.id) {
				node.x = JsNumber { value: position.x, is_finite: position.x.is_finite() };
				node.y = JsNumber { value: position.y, is_finite: position.y.is_finite() };
			}
			node
		})
		.collect();
	for drawn in &placement.boxes {
		let rect = drawn.rect;
		match &drawn.area_id {
			Some(area_id) => {
				if let Some(node) = nodes.iter_mut().find(|node| node.id == *area_id) {
					node.x = JsNumber { value: rect.x, is_finite: true };
					node.y = JsNumber { value: rect.y, is_finite: true };
					node.data.width = Some(rect.width);
					node.data.height = Some(rect.height);
					node.data.rotation = None;
				}
			}
			None => nodes.push(RNode {
				id: format!("__auto_zone__{}", drawn.id),
				node_type: Some("area".to_string()),
				x: JsNumber { value: rect.x, is_finite: true },
				y: JsNumber { value: rect.y, is_finite: true },
				ports: Vec::new(),
				data: RNodeData { width: Some(rect.width), height: Some(rect.height), ..RNodeData::default() },
			}),
		}
	}
	nodes
}

/// A placement carried through to routed wires, which is what placements are compared by.
pub struct JudgedPlacement {
	pub score: WiringScore,
	pub positions: JsMap<String, Point>,
	/// The wires that land on other studs, by wire id.
	pub moved_wires: JsMap<String, WirePorts>,
	/// The ports that moved on chassis grounds, by node id and port id.
	pub seated_ports: JsMap<String, JsMap<String, PortSeat>>,
	/// The wires as they went into routing: on their new studs, and out of any bundle.
	pub wires: SharedWires,
	pub routed_wires: SharedWires,
	pub boxes: Vec<ZoneBox>,
	pub block_rects: Vec<Aabb>,
	pub nested_area_rects: Vec<Aabb>,
	pub nodes: Vec<RNode>,
}

/// Carries a placement through to routed wires.
pub fn judge_placement(context: &LayoutContext, placement: BlockPlacement) -> JudgedPlacement {
	let mut nodes = placed_nodes(context, &placement);
	let moved_wires = wires_uncrossed_on_studs(&nodes, context.diagram, context.wires);
	let on_studs: Vec<RWire> = context
		.wires
		.iter()
		.map(|wire| {
			let mut wire = wire.clone();
			if let Some(moved) = moved_wires.get(&wire.id) {
				if let Some(source) = &moved.source {
					wire.source_port_id = source.clone();
				}
				if let Some(target) = &moved.target {
					wire.target_port_id = target.clone();
				}
			}
			wire
		})
		.collect();
	let seated_ports = seat_chassis_ground_ports(&mut nodes, context.diagram, &on_studs);
	let unbundled: Vec<RWire> = on_studs
		.into_iter()
		.map(|mut wire| {
			if wire.bundle_id.is_some() {
				wire.bundle_id = None;
				wire.bundle_order = None;
				wire.bundle_spec = None;
			}
			wire
		})
		.collect();
	let wires = share_wires(unbundled);
	let routed_wires = route_placed_wires(&nodes, &wires);
	let routed_refs: Vec<&RWire> = routed_wires.iter().map(|wire| wire.as_ref()).collect();
	let score = score_wiring(&nodes, &routed_refs);
	JudgedPlacement {
		score,
		positions: placement.positions,
		moved_wires,
		seated_ports,
		wires,
		routed_wires,
		boxes: placement.boxes,
		block_rects: placement.block_rects,
		nested_area_rects: placement.nested_area_rects,
		nodes,
	}
}

/// The best arrangement the compact search found.
pub struct CompactPlacement {
	pub judged: JudgedPlacement,
	/// How many arrangements were judged.
	pub candidates: usize,
	/// What the search thought of the winner.
	pub cost: f64,
}

/// Searches for compact arrangements of the context's blocks, and picks the one whose wires route best. The first of equals.
pub fn place_compact(context: &LayoutContext, diagram_size: usize, warm_start: Option<&WarmStart>) -> Option<CompactPlacement> {
	let candidates = BlockGraph::from_context(context).search(diagram_size, warm_start);
	let count = candidates.len();
	let mut best: Option<CompactPlacement> = None;
	for candidate in candidates {
		let judged = judge_placement(context, place_blocks(context, &candidate.positions));
		if best.as_ref().is_none_or(|best| judged.score.score < best.judged.score.score) {
			best = Some(CompactPlacement { judged, candidates: count, cost: candidate.cost });
		}
	}
	best
}
