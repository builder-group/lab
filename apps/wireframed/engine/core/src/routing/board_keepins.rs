//! Boards are DIN rail enclosures and distribution panels. A wire between devices on one board has to stay on it, so
//! everything outside the board is walled off, with the board's own rails and devices as further obstacles.

use crate::jsinterop::{math_max, math_min};
use crate::routing::geometry::{Aabb, Point, is_routing_obstacle, node_aabb, node_size, port_canvas_position};
use crate::routing::js_collections::JsMap;
use crate::routing::model::{RNode, RPort};

const BOARD_COMPONENTS: [&str; 2] = ["din-rail-enclosure", "distribution-panel"];

/// Ports on one rail are at most this far apart, measured from the end of the rail, which is past the last port.
const RAIL_MAX_GAP: f64 = 37.5;
/// A rail extends this far beyond its first and last port.
const RAIL_OVERHANG: f64 = 12.5;
/// Half the height of the obstacle a rail makes.
const RAIL_HALF_HEIGHT: f64 = 5.0;
/// Ports within less than this vertically are on one rail.
const RAIL_ROW_TOLERANCE: f64 = 1.0;
/// Lengths below this are nothing, for the strips, gaps and seams measured here.
const SLIVER: f64 = 0.5;
/// How far the walls around a board reach out from it.
const WALL_REACH: f64 = 1_000_000.0;
/// How far the walls come inside the board, so a route along its very edge is walled off too.
const WALL_OVERLAP: f64 = 1.0;
/// A device's obstacle is this much bigger than it on every side, except at a seam.
const DEVICE_MARGIN: f64 = 1.0;

/// A run of ports on a board, in canvas coordinates. It's a DIN rail in the usual enclosure.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BoardRail {
	pub y: f64,
	pub x_start: f64,
	pub x_end: f64,
}

/// What's known about one board.
#[derive(Clone, Debug)]
pub struct BoardKeepin {
	pub id: String,
	pub bounds: Aabb,
	/// The part of the board beyond its rails, which is where its cable entry is not: from the lowest rail to the
	/// bottom edge, or from the top edge to the highest rail if every interior port is on the bottom.
	pub blocked_strip: Option<Aabb>,
	pub rails: Vec<BoardRail>,
	/// The boxes of nodes attached to this board, in node order, and alongside it their ids.
	pub attached: Vec<Aabb>,
	pub attached_ids: Vec<String>,
	/// Where a row of attached devices leaves the board free, to its left and right. Rows run from the topmost.
	pub row_gaps: Vec<Aabb>,
}

impl BoardKeepin {
	fn new(node: &RNode, bounds: Aabb) -> Self {
		let interior_ports: Vec<&RPort> = node.ports.iter().filter(|port| is_interior_port(node, port)).collect();
		let rails = rails_from_ports(node, &interior_ports);
		let on_bottom_only = !interior_ports.is_empty() && interior_ports.iter().all(|port| port.side.as_deref() == Some("bottom"));
		Self {
			id: node.id.clone(),
			bounds,
			blocked_strip: blocked_strip(&bounds, &rails, on_bottom_only),
			rails,
			attached: Vec::new(),
			attached_ids: Vec::new(),
			row_gaps: Vec::new(),
		}
	}

	/// What a wire on this board has to treat as solid, in the order the router tests them: all around the board,
	/// then the strip, the rails and the devices.
	///
	/// `seam` is an x from [`BoardKeepins::seam_between`]. An attached device gets no margin on a side that lies on
	/// it, so the wire between two neighbours isn't walled off.
	pub fn walls(&self, seam: Option<f64>) -> Vec<Aabb> {
		let Aabb { x, y, width, height } = self.bounds;
		let (outer_x, outer_y) = (x - WALL_REACH, y - WALL_REACH);
		let thickness = WALL_REACH + WALL_OVERLAP;
		let tall = height + 2.0 * WALL_REACH;
		let mut walls = vec![
			Aabb { x: outer_x, y: outer_y, width: thickness, height: tall },
			Aabb { x: x + width - WALL_OVERLAP, y: outer_y, width: thickness, height: tall },
			Aabb { x, y: outer_y, width, height: thickness },
			Aabb { x, y: y + height - WALL_OVERLAP, width, height: thickness },
		];
		walls.extend(self.blocked_strip);
		walls.extend(self.rails.iter().map(|rail| Aabb {
			x: rail.x_start,
			y: rail.y - RAIL_HALF_HEIGHT,
			width: rail.x_end - rail.x_start,
			height: 2.0 * RAIL_HALF_HEIGHT,
		}));
		walls.extend(self.attached.iter().map(|device| device_obstacle(device, seam)));
		walls
	}
}

fn device_obstacle(device: &Aabb, seam: Option<f64>) -> Aabb {
	let margin_at = |edge: f64| match seam {
		Some(seam) if (seam - edge).abs() < SLIVER => 0.0,
		_ => DEVICE_MARGIN,
	};
	let left_margin = margin_at(device.x);
	Aabb {
		x: device.x - left_margin,
		y: device.y - DEVICE_MARGIN,
		width: device.width + left_margin + margin_at(device.x + device.width),
		height: device.height + 2.0,
	}
}

/// Whether a port has a position strictly inside its node, so it's on the board's face rather than its edge.
fn is_interior_port(node: &RNode, port: &RPort) -> bool {
	let size = node_size(node);
	port.finite_local().is_some_and(|local| local.x > 0.0 && local.y > 0.0 && local.x < size.width && local.y < size.height)
}

fn rails_from_ports(node: &RNode, ports: &[&RPort]) -> Vec<BoardRail> {
	let mut positions: Vec<Point> = ports.iter().map(|port| port_canvas_position(node, port)).collect();
	positions.sort_by(|a, b| a.y.total_cmp(&b.y).then(a.x.total_cmp(&b.x)));

	let mut rails: Vec<BoardRail> = Vec::new();
	for Point { x, y } in positions {
		match rails.last_mut() {
			Some(rail) if (rail.y - y).abs() < RAIL_ROW_TOLERANCE && x - rail.x_end <= RAIL_MAX_GAP => rail.x_end = x + RAIL_OVERHANG,
			_ => rails.push(BoardRail { y, x_start: x - RAIL_OVERHANG, x_end: x + RAIL_OVERHANG }),
		}
	}
	rails
}

fn blocked_strip(bounds: &Aabb, rails: &[BoardRail], on_bottom_only: bool) -> Option<Aabb> {
	let first_rail = rails.first()?.y;
	let ys = rails[1..].iter().map(|rail| rail.y);
	let strip = |y: f64, height: f64| Aabb { x: bounds.x, y, width: bounds.width, height };
	if on_bottom_only {
		let highest = ys.fold(first_rail, math_min);
		(bounds.y + SLIVER < highest).then(|| strip(bounds.y, highest - bounds.y))
	} else {
		let lowest = ys.fold(first_rail, math_max);
		let bottom = bounds.y + bounds.height;
		(bottom - SLIVER > lowest).then(|| strip(lowest, bottom - lowest))
	}
}

/// Sorts devices by y, then merges those whose y starts inside the row so far, into one box per row.
fn rows_of_devices(devices: &[Aabb]) -> Vec<Aabb> {
	let mut sorted = devices.to_vec();
	sorted.sort_by(|a, b| a.y.total_cmp(&b.y));

	let mut rows: Vec<Aabb> = Vec::new();
	for device in sorted {
		match rows.last_mut() {
			Some(row) if device.y < row.y + row.height - SLIVER => {
				let bottom = row.y + row.height;
				let left = math_min(row.x, device.x);
				let right = math_max(row.x + row.width, device.x + device.width);
				let bottom = math_max(bottom, device.y + device.height);
				row.x = left;
				row.width = right - left;
				row.height = bottom - row.y;
			}
			_ => rows.push(device),
		}
	}
	rows
}

fn gaps_beside_row(row: &Aabb, bounds: &Aabb) -> impl Iterator<Item = Aabb> {
	let row_right = row.x + row.width;
	let board_right = bounds.x + bounds.width;
	let (y, height) = (row.y, row.height);
	let left = (bounds.x + SLIVER < row.x).then(|| Aabb { x: bounds.x, y, width: row.x - bounds.x, height });
	let right = (row_right < board_right - SLIVER).then(|| Aabb { x: row_right, y, width: board_right - row_right, height });
	left.into_iter().chain(right)
}

/// Every board, and which board each node is on.
#[derive(Clone, Debug, Default)]
pub struct BoardKeepins {
	pub boards: Vec<BoardKeepin>,
	board_of_node: JsMap<String, usize>,
}

impl BoardKeepins {
	/// A board needs a finite x and width (its y and height aren't checked). With ids
	/// repeated, the first such node wins, and a later node with that id is neither a board nor attached.
	pub fn build(nodes: &[RNode]) -> Self {
		let mut keepins = Self::default();
		for node in nodes {
			let is_board_component = node.data.component_id.as_deref().is_some_and(|component| BOARD_COMPONENTS.contains(&component));
			if !is_routing_obstacle(node) || !is_board_component || keepins.board_of_node.contains_key(&node.id) {
				continue;
			}
			let bounds = node_aabb(node, 0.0);
			if !bounds.x.is_finite() || !bounds.width.is_finite() {
				continue;
			}
			keepins.board_of_node.insert(node.id.clone(), keepins.boards.len());
			keepins.boards.push(BoardKeepin::new(node, bounds));
		}
		if keepins.boards.is_empty() {
			return keepins;
		}

		for node in nodes {
			let Some(board_id) = &node.data.attached_to_id else { continue };
			if !is_routing_obstacle(node) || keepins.board_of_node.contains_key(&node.id) {
				continue;
			}
			let Some(board) = keepins.boards.iter().position(|board| board.id == *board_id) else { continue };
			keepins.board_of_node.insert(node.id.clone(), board);
			keepins.boards[board].attached.push(node_aabb(node, 0.0));
			keepins.boards[board].attached_ids.push(node.id.clone());
		}

		for board in &mut keepins.boards {
			let bounds = board.bounds;
			board.row_gaps = rows_of_devices(&board.attached).iter().flat_map(|row| gaps_beside_row(row, &bounds)).collect();
		}
		keepins
	}

	/// The board this node is, or is attached to.
	pub fn board_of(&self, node_id: &str) -> Option<usize> {
		self.board_of_node.get(node_id).copied()
	}

	/// The boards at a wire's ends: none, one or two, source first.
	pub fn boards_of_wire(&self, source_node: &str, target_node: &str) -> Vec<usize> {
		match (self.board_of(source_node), self.board_of(target_node)) {
			(None, None) => Vec::new(),
			(Some(board), None) | (None, Some(board)) => vec![board],
			(Some(source), Some(target)) if source == target => vec![source],
			(Some(source), Some(target)) => vec![source, target],
		}
	}

	/// Where two devices on one board touch: the x of the left edge of whichever is on the right. They have to abut
	/// side by side with more than a sliver of height in common. The source is tried on the left first.
	pub fn seam_between(&self, source_node: &str, target_node: &str) -> Option<f64> {
		let board = &self.boards[self.board_of(source_node)?];
		if self.board_of(target_node)? != self.board_of(source_node)? {
			return None;
		}
		let device = |id: &str| board.attached.get(board.attached_ids.iter().position(|attached| attached == id)?);
		let (source, target) = (device(source_node)?, device(target_node)?);
		if abuts_on_right(source, target) {
			Some(target.x)
		} else if abuts_on_right(target, source) {
			Some(source.x)
		} else {
			None
		}
	}
}

fn abuts_on_right(left: &Aabb, right: &Aabb) -> bool {
	let common_height = math_min(left.y + left.height, right.y + right.height) - math_max(left.y, right.y);
	(left.x + left.width - right.x).abs() < SLIVER && common_height > SLIVER
}

/// Whether a segment lies wholly in a box, half a unit of slack allowed.
pub fn segment_within(rect: &Aabb, start: Point, end: Point) -> bool {
	let (left, right) = (rect.x - SLIVER, rect.x + rect.width + SLIVER);
	let (top, bottom) = (rect.y - SLIVER, rect.y + rect.height + SLIVER);
	start.x >= left && start.x <= right && start.y >= top && start.y <= bottom && end.x >= left && end.x <= right && end.y >= top && end.y <= bottom
}

/// A wire's id and the nodes at its ends. The corridor passes have their own wire type, so this is what's asked for.
#[derive(Clone, Copy, Debug)]
pub struct WireEnds<'a> {
	pub id: &'a str,
	pub source_node: &'a str,
	pub target_node: &'a str,
}

/// `BoardKeepins`, plus which boards each wire ends on.
#[derive(Clone, Debug, Default)]
pub struct WireBoards {
	pub keepins: BoardKeepins,
	boards_of_wire: JsMap<String, Vec<usize>>,
}

impl WireBoards {
	/// A wire that doesn't end on a board isn't kept, and a later wire with the same id replaces an earlier one.
	pub fn build<'a>(nodes: &[RNode], wires: impl IntoIterator<Item = WireEnds<'a>>) -> Self {
		let keepins = BoardKeepins::build(nodes);
		let mut boards_of_wire = JsMap::default();
		for wire in wires {
			let boards = keepins.boards_of_wire(wire.source_node, wire.target_node);
			if !boards.is_empty() {
				boards_of_wire.insert(wire.id.to_string(), boards);
			}
		}
		Self { keepins, boards_of_wire }
	}

	/// The boards this wire ends on, if any.
	pub fn boards_for_wire(&self, wire_id: &str) -> Option<&[usize]> {
		self.boards_of_wire.get(wire_id).map(Vec::as_slice)
	}

	/// The first of a wire's boards that a straight run of it stays inside. `at` is the run's fixed coordinate, its y
	/// when `horizontal`, and `from` and `to` are its ends.
	pub fn board_around_run(&self, wire_id: &str, horizontal: bool, at: f64, from: f64, to: f64) -> Option<usize> {
		let (start, end) = if horizontal {
			(Point { x: from, y: at }, Point { x: to, y: at })
		} else {
			(Point { x: at, y: from }, Point { x: at, y: to })
		};
		self.boards_of_wire.get(wire_id)?.iter().copied().find(|&board| segment_within(&self.keepins.boards[board].bounds, start, end))
	}
}

#[cfg(test)]
mod tests {
	use super::*;

	fn rect(x: f64, y: f64, width: f64, height: f64) -> Aabb {
		Aabb { x, y, width, height }
	}

	fn board(ports: serde_json::Value) -> RNode {
		serde_json::from_value(serde_json::json!({
			"id": "board", "type": "component", "x": 100, "y": 100,
			"data": { "componentId": "din-rail-enclosure", "width": 300, "height": 200 },
			"ports": ports,
		}))
		.unwrap()
	}

	fn device(id: &str, x: f64, y: f64) -> RNode {
		serde_json::from_value(serde_json::json!({
			"id": id, "type": "component", "x": x, "y": y,
			"data": { "attachedToId": "board", "width": 40, "height": 60 },
			"ports": [{ "id": "p", "side": "left" }],
		}))
		.unwrap()
	}

	fn interior_port(id: &str, x: f64, y: f64, side: &str) -> serde_json::Value {
		serde_json::json!({ "id": id, "side": side, "local": { "x": x, "y": y } })
	}

	#[test]
	fn ports_merge_into_rails_and_block_past_the_last_one() {
		let node = board(serde_json::json!([interior_port("a", 50.0, 50.0, "top"), interior_port("b", 75.0, 50.0, "top"), interior_port("c", 150.0, 50.0, "top")]));
		let keepin = &BoardKeepins::build(&[node]).boards[0];
		assert_eq!(
			keepin.rails,
			[BoardRail { y: 150.0, x_start: 137.5, x_end: 187.5 }, BoardRail { y: 150.0, x_start: 237.5, x_end: 262.5 }]
		);
		assert_eq!(keepin.blocked_strip, Some(rect(100.0, 150.0, 300.0, 150.0)));
	}

	#[test]
	fn bottom_ports_block_above_the_first_rail() {
		let node = board(serde_json::json!([interior_port("a", 50.0, 50.0, "bottom")]));
		assert_eq!(BoardKeepins::build(&[node]).boards[0].blocked_strip, Some(rect(100.0, 100.0, 300.0, 50.0)));
	}

	#[test]
	fn attached_devices_form_rows_and_seams() {
		let nodes = [board(serde_json::json!([])), device("a", 200.0, 120.0), device("b", 240.0, 130.0), device("c", 300.0, 220.0)];
		let keepins = BoardKeepins::build(&nodes);
		assert_eq!(keepins.board_of("b"), Some(0));
		assert_eq!(keepins.seam_between("a", "b"), Some(240.0));
		assert_eq!(keepins.seam_between("b", "a"), Some(240.0));
		assert_eq!(keepins.seam_between("a", "c"), None);
		assert_eq!(
			keepins.boards[0].row_gaps,
			[rect(100.0, 120.0, 100.0, 70.0), rect(280.0, 120.0, 120.0, 70.0), rect(100.0, 220.0, 200.0, 60.0), rect(340.0, 220.0, 60.0, 60.0)]
		);
		let walls = keepins.boards[0].walls(Some(240.0));
		assert_eq!(walls[0], rect(100.0 - 1e6, 100.0 - 1e6, 1e6 + 1.0, 200.0 + 2e6));
		assert_eq!(walls[1], rect(399.0, 100.0 - 1e6, 1e6 + 1.0, 200.0 + 2e6));
		assert_eq!(walls[4], rect(199.0, 119.0, 41.0, 62.0));
		assert_eq!(walls[5], rect(240.0, 129.0, 41.0, 62.0));
	}
}
