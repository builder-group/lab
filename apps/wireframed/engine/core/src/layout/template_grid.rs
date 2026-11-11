//! The fixed grid of zones the template layout draws: where each row goes, and where each zone sits along its row.

use crate::jsinterop::math_max;
use crate::layout::{Block, ZoneBand};
use crate::routing::geometry::{Aabb, Point, snap_to_grid};
use crate::routing::js_collections::JsMap;

/// Which edge of another zone's box a zone lines up with.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum AnchorEdge {
	Left,
	Right,
}

/// A zone's place in a row.
#[derive(Clone, Copy, Debug)]
pub struct GridCell {
	pub id: &'static str,
	min_width: f64,
	anchor: Option<(&'static str, AnchorEdge)>,
	/// The row is centred on this cell, not on all of them.
	is_row_centre: bool,
	/// What's inside sits in the middle of the box from top to bottom, not at the top.
	pub centres_contents: bool,
	/// Its nodes sit in a row across it, not down it, so what they're wired to fans out from their sides.
	pub runs_sideways: bool,
	/// The box is as tall as its block wants, not as tall as the row.
	keeps_own_height: bool,
}

struct GridRow {
	cells: &'static [GridCell],
	min_height: f64,
	/// Zones of this band with no cell of their own go on the end of this row.
	band: ZoneBand,
}

const fn cell(id: &'static str, min_width: f64) -> GridCell {
	GridCell { id, min_width, anchor: None, is_row_centre: false, centres_contents: true, runs_sideways: false, keeps_own_height: false }
}

const GRID: [GridRow; 4] = [
	GridRow {
		cells: &[cell("engine-charging", 720.0), cell("solar-engine-charging", 1440.0), cell("solar", 720.0), cell("shore", 700.0)],
		min_height: 1300.0,
		band: ZoneBand::Sources,
	},
	GridRow {
		cells: &[
			GridCell { anchor: Some(("dc-loads", AnchorEdge::Left)), ..cell("ground-left", 500.0) },
			GridCell { runs_sideways: true, ..cell("battery-beside-hub", 760.0) },
			GridCell { is_row_centre: true, ..cell("distribution", 1260.0) },
			GridCell { is_row_centre: true, ..cell("inverter-distribution", 1260.0) },
			GridCell { anchor: Some(("ac", AnchorEdge::Right)), ..cell("ground-right", 500.0) },
		],
		min_height: 400.0,
		band: ZoneBand::Distribution,
	},
	GridRow {
		cells: &[
			GridCell { centres_contents: false, runs_sideways: true, ..cell("dc-loads", 1060.0) },
			GridCell { is_row_centre: true, centres_contents: false, keeps_own_height: true, ..cell("monitoring", 500.0) },
			cell("ac", 1060.0),
		],
		min_height: 860.0,
		band: ZoneBand::Consumption,
	},
	GridRow { cells: &[GridCell { is_row_centre: true, ..cell("battery", 760.0) }], min_height: 760.0, band: ZoneBand::Storage },
];

/// Where the grid starts, and the line it's centred on.
const FIRST_ROW_TOP: f64 = 520.0;
const CENTRE_LINE: f64 = 2550.0;
/// Between boxes, in both directions.
const GUTTER: f64 = 140.0;
/// Marks the entry for a whole row among those for its zones.
const ROW_PREFIX: &str = "__row_";

/// The cell a zone has on the grid, if it has one.
pub fn grid_cell(zone: &str) -> Option<&'static GridCell> {
	GRID.iter().flat_map(|row| row.cells).find(|cell| cell.id == zone)
}

struct RowItem<'a> {
	width: f64,
	height: f64,
	id: &'a str,
	is_row_centre: bool,
}

/// Something with a place in a row. A row's own height is kept the same way, as the width of an entry at 0.
struct Placed {
	x: f64,
	width: f64,
	row: usize,
	id: String,
}

/// Left edges of a row's boxes: centred as a whole, unless a cell asks to be in the middle.
fn row_xs(items: &[RowItem]) -> Vec<f64> {
	let mut xs = vec![0.0; items.len()];
	match items.iter().position(|item| item.is_row_centre) {
		Some(centre) => {
			xs[centre] = items[centre].width * -0.5 + CENTRE_LINE;
			let mut x = xs[centre];
			for index in (0..centre).rev() {
				x -= items[index].width + GUTTER;
				xs[index] = x;
			}
			let mut right = xs[centre] + items[centre].width;
			for index in centre + 1..items.len() {
				xs[index] = right + GUTTER;
				right = xs[index] + items[index].width;
			}
		}
		None => {
			let total = items.iter().fold(-0.0, |total, item| total + item.width);
			let mut x = ((items.len() - 1) as f64 * GUTTER + total) * -0.5 + CENTRE_LINE;
			for (index, item) in items.iter().enumerate() {
				xs[index] = x;
				x += item.width + GUTTER;
			}
		}
	}
	xs
}

/// The rows, top to bottom. An empty row takes up no room.
fn place_rows(blocks: &[Block]) -> (Vec<Placed>, Vec<f64>) {
	let mut placed = Vec::new();
	let mut row_tops = Vec::new();
	let mut top = FIRST_ROW_TOP;
	for (row_index, row) in GRID.iter().enumerate() {
		let mut items: Vec<RowItem> = Vec::new();
		for cell in row.cells {
			if let Some(block) = blocks.iter().find(|block| block.id == cell.id) {
				items.push(RowItem { width: math_max(cell.min_width, block.width), height: block.height, id: &block.id, is_row_centre: cell.is_row_centre });
			}
		}
		for block in blocks.iter().filter(|block| block.band == row.band && grid_cell(&block.id).is_none()) {
			items.push(RowItem { width: block.width, height: block.height, id: &block.id, is_row_centre: false });
		}
		if items.is_empty() {
			row_tops.push(f64::NAN);
			continue;
		}
		let tallest = items.iter().fold(f64::NEG_INFINITY, |tallest, item| math_max(tallest, item.height));
		let height = math_max(row.min_height, tallest);
		row_tops.push(top);
		for (item, x) in items.iter().zip(row_xs(&items)) {
			placed.push(Placed { x, width: item.width, row: row_index, id: item.id.to_string() });
		}
		placed.push(Placed { x: 0.0, width: height, row: row_index, id: format!("{ROW_PREFIX}{row_index}") });
		top += height + GUTTER;
	}
	(placed, row_tops)
}

/// Zones anchored to another move to line up with it, unless that would run into anything else in the row.
fn line_up_anchored(placed: &mut [Placed]) {
	let mut moves: Vec<(&str, f64)> = Vec::new();
	for cell in GRID.iter().flat_map(|row| row.cells) {
		let Some((anchor_id, edge)) = cell.anchor else {
			continue;
		};
		let (Some(own), Some(anchor)) = (placed.iter().find(|item| item.id == cell.id), placed.iter().find(|item| item.id == anchor_id)) else {
			continue;
		};
		let x = match edge {
			AnchorEdge::Right => anchor.width + anchor.x - own.width,
			AnchorEdge::Left => anchor.x,
		};
		moves.push((cell.id, x));
	}
	for (id, x) in moves {
		let Some(index) = placed.iter().position(|item| item.id == id) else {
			continue;
		};
		let right = x + placed[index].width + GUTTER;
		let row = placed[index].row;
		let blocked = placed
			.iter()
			.enumerate()
			.filter(|(other_index, other)| *other_index != index && other.row == row && !other.id.starts_with(ROW_PREFIX) && right > other.x)
			.any(|(_, other)| !(other.x + other.width + GUTTER <= x));
		if !blocked {
			placed[index].x = x;
		}
	}
}

/// Each block's box on the grid. A block in a row no block's band leads to has none.
pub fn grid_boxes(blocks: &[Block]) -> JsMap<String, Aabb> {
	let (mut placed, row_tops) = place_rows(blocks);
	line_up_anchored(&mut placed);
	let mut boxes = JsMap::default();
	for block in blocks {
		let Some(item) = placed.iter().find(|item| item.id == block.id) else {
			continue;
		};
		let row_id = format!("{ROW_PREFIX}{}", item.row);
		let row_height = placed.iter().find(|other| other.id == row_id).map_or(0.0, |row| row.width);
		let height = if grid_cell(&block.id).is_some_and(|cell| cell.keeps_own_height) { block.height } else { row_height };
		let y = (row_height - height) * 0.5 + row_tops[item.row];
		boxes.insert(block.id.clone(), Aabb { x: snap_to_grid(item.x), y: snap_to_grid(y), width: snap_to_grid(item.width), height: snap_to_grid(height) });
	}
	boxes
}

/// Fits blocks to their boxes, with what's inside in the middle, and says where each block goes. A block with no box goes at 0.
pub fn fit_blocks_to_grid(blocks: &mut [Block]) -> Vec<Point> {
	let boxes = grid_boxes(blocks);
	let mut positions = Vec::with_capacity(blocks.len());
	for block in blocks.iter_mut() {
		let Some(rect) = boxes.get(&block.id) else {
			positions.push(Point { x: 0.0, y: 0.0 });
			continue;
		};
		block.width = rect.width;
		block.height = rect.height;
		block.padding_left = math_max(40.0, (rect.width - block.content_width) * 0.5);
		block.padding_top = if grid_cell(&block.id).is_none_or(|cell| cell.centres_contents) { math_max(120.0, (rect.height - block.content_height) * 0.5) } else { 120.0 };
		positions.push(Point { x: rect.x, y: rect.y });
	}
	positions
}
