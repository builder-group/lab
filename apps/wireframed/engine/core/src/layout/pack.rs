//! Pushing overlapping nodes apart until they're all a gap away from each other, or it's clear they won't be.

use crate::jsinterop::{math_max, math_min};
use crate::routing::geometry::node_aabb;
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::RNode;

/// Sweeps give up after this many.
const MAX_SWEEPS: usize = 12;

/// Which way an overlapping pair separates, when nothing fixes it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SeparationAxis {
	X,
	Y,
	/// Whichever means the smaller move. X on a tie.
	Shorter,
}

/// Two nodes lined up on one axis, so that they can only separate along the other.
#[derive(Clone, Debug, PartialEq)]
pub struct AlignedPair {
	/// How many wires ask for this.
	pub weight: f64,
	pub first: String,
	pub second: String,
	/// `first` goes before `second` on y, so they separate in x. Otherwise the other way round.
	pub keeps_y: bool,
	/// Only a preference: no wire between facing sides asks for it. Gives way to those that do.
	pub soft: bool,
}

/// Where a node sits in a grid: nodes on one line keep their order along it, whatever their positions say.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GridSlot {
	pub line: u32,
	pub order: u32,
}

struct PackBox {
	id: String,
	x: f64,
	y: f64,
	width: f64,
	height: f64,
}

fn overlap(start_a: f64, end_a: f64, start_b: f64, end_b: f64) -> f64 {
	math_min(end_a, end_b) - math_max(start_a, start_b)
}

/// The same two nodes give the same key either way round.
fn pair_key(a: &str, b: &str) -> String {
	if a >= b { format!("{b}|{a}") } else { format!("{a}|{b}") }
}

/// Moves nodes apart until no two are within `gap` of each other on both axes, sharing each move between the two. A sweep
/// sees each pair once, and later pairs see the moves of earlier ones. Returns the new `xs` and `ys`.
pub fn pack_apart(
	nodes: &[&RNode],
	xs: &JsMap<String, f64>,
	ys: &JsMap<String, f64>,
	aligned_pairs: &[AlignedPair],
	axis: SeparationAxis,
	gap: f64,
	slots: &JsMap<String, GridSlot>,
) -> (JsMap<String, f64>, JsMap<String, f64>) {
	let mut xs = xs.clone();
	let mut ys = ys.clone();
	let mut sizes: JsMap<&str, (f64, f64)> = JsMap::default();
	for node in nodes {
		let bounds = node_aabb(node, 0.0);
		sizes.insert(&node.id, (bounds.width, bounds.height));
	}
	let mut keep_x: JsSet<String> = JsSet::default();
	let mut keep_y: JsSet<String> = JsSet::default();
	for pair in aligned_pairs {
		let key = pair_key(&pair.first, &pair.second);
		if pair.keeps_y {
			keep_y.insert(key);
		} else {
			keep_x.insert(key);
		}
	}
	let at = |positions: &JsMap<String, f64>, id: &str| positions.get(id).copied().unwrap_or(0.0);

	for _ in 0..MAX_SWEEPS {
		let mut boxes: Vec<PackBox> = nodes
			.iter()
			.map(|node| {
				let (width, height) = sizes.get(node.id.as_str()).copied().unwrap_or((0.0, 0.0));
				PackBox { id: node.id.clone(), x: at(&xs, &node.id), y: at(&ys, &node.id), width, height }
			})
			.collect();
		let mut moved = false;
		for first in 0..boxes.len() {
			for second in first + 1..boxes.len() {
				let (a, b) = (&boxes[first], &boxes[second]);
				let need_x = gap + overlap(a.x, a.x + a.width, b.x, b.x + b.width);
				if need_x <= 0.0 {
					continue;
				}
				let need_y = gap + overlap(a.y, a.y + a.height, b.y, b.y + b.height);
				if need_y <= 0.0 {
					continue;
				}
				let key = pair_key(&a.id, &b.id);
				let along_y = match (keep_x.contains(&key), keep_y.contains(&key)) {
					(true, true) => continue,
					(true, false) => true,
					(false, true) => false,
					(false, false) => match axis {
						SeparationAxis::X => false,
						SeparationAxis::Y => true,
						// A NaN goes to y.
						SeparationAxis::Shorter => !(need_y >= need_x),
					},
				};
				let needed = if along_y { need_y } else { need_x };
				let positions = if along_y { &mut ys } else { &mut xs };
				let in_order = match (slots.get(&a.id), slots.get(&b.id)) {
					(Some(slot_a), Some(slot_b))
						if slot_a.line == slot_b.line && slot_a.order != slot_b.order && axis == (if along_y { SeparationAxis::Y } else { SeparationAxis::X }) =>
					{
						slot_a.order < slot_b.order
					}
					_ => at(positions, &b.id) >= at(positions, &a.id),
				};
				let (lower, upper) = if in_order { (&a.id, &b.id) } else { (&b.id, &a.id) };
				let half = needed * 0.5;
				let lowered = at(positions, lower) - half;
				positions.insert(lower.clone(), lowered);
				let raised = half + at(positions, upper);
				positions.insert(upper.clone(), raised);
				let ids = (a.id.clone(), b.id.clone());
				(boxes[first].x, boxes[first].y) = (at(&xs, &ids.0), at(&ys, &ids.0));
				(boxes[second].x, boxes[second].y) = (at(&xs, &ids.1), at(&ys, &ids.1));
				moved = true;
			}
		}
		if !moved {
			break;
		}
	}
	(xs, ys)
}

/// Goes through the nodes in order along one axis, and moves each past any earlier one it's within `gap` of and shares some
/// of the other axis with. Nodes on one grid line, level on this axis, keep their order. Returns the new `xs` and `ys`.
pub fn push_past_earlier(
	nodes: &[&RNode],
	xs: JsMap<String, f64>,
	ys: JsMap<String, f64>,
	along_y: bool,
	gap: f64,
	slots: &JsMap<String, GridSlot>,
) -> (JsMap<String, f64>, JsMap<String, f64>) {
	struct Sized<'a> {
		id: &'a str,
		along: f64,
		across: f64,
	}
	let at = |positions: &JsMap<String, f64>, id: &str| positions.get(id).copied().unwrap_or(0.0);
	let boxes: Vec<Sized> = nodes
		.iter()
		.map(|node| {
			let bounds = node_aabb(node, 0.0);
			let (along, across) = if along_y { (bounds.height, bounds.width) } else { (bounds.width, bounds.height) };
			Sized { id: &node.id, along, across }
		})
		.collect();
	let (mut along, across) = if along_y { (ys, xs) } else { (xs, ys) };

	let mut order: Vec<usize> = (0..boxes.len()).collect();
	js_sort_by(&mut order, |&right, &left| {
		let (right, left) = (boxes[right].id, boxes[left].id);
		let difference = at(&along, right) - at(&along, left);
		if difference < 0.0 {
			return true;
		}
		if difference > 0.0 {
			return false;
		}
		// A NaN difference comes here too.
		match (slots.get(right), slots.get(left)) {
			(Some(right), Some(left)) => right.line == left.line && right.order < left.order,
			_ => false,
		}
	});

	for (done, &current) in order.iter().enumerate() {
		let node = &boxes[current];
		let start = at(&across, node.id);
		let end = node.across + start;
		loop {
			let mut moved = false;
			for &earlier in &order[..done] {
				let other = &boxes[earlier];
				let other_start = at(&across, other.id);
				let shared = math_min(end, other.across + other_start) - math_max(start, other_start);
				if shared <= 0.0 {
					continue;
				}
				let position = at(&along, node.id);
				let other_position = at(&along, other.id);
				let cleared = gap + (other.along + other_position);
				if position < cleared && other_position < gap + (node.along + position) {
					along.insert(node.id.to_string(), cleared);
					moved = true;
				}
			}
			if !moved {
				break;
			}
		}
	}
	if along_y { (across, along) } else { (along, across) }
}
