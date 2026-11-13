//! What a routing pass reports back, and tidying: small moves that line nodes up without rearranging anything.

use std::cmp::Ordering;
use std::rc::Rc;

use serde::{Deserialize, Serialize};

use crate::diagram::{Diagram, DiagramNode};
use crate::jsinterop::{compare_strings, math_max, math_min, value_is_truthy};
use crate::layout::LayoutContext;
use crate::layout::ZoneBox;
use crate::layout::align::{apply_moves, facing_side, proposed_moves};
use crate::layout::assemblies::{CollapsedDiagram, collapse_assemblies};
use crate::layout::classify::classify_zones;
use crate::layout::cluster::cluster_nodes;
use crate::layout::place_compact::{JudgedPlacement, PortSeat};
use crate::layout::score::{WiringScore, score_wiring};
use crate::layout::studs::WirePorts;
use crate::routing::bundle_geometry::BakeError;
use crate::routing::bundle_model::RoutingDiagram;
use crate::routing::geometry::{Aabb, Point, find_node, node_aabb, port_anchor, port_exit_side, round_to_grid};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{BundleSpec, JsNumber, Midpoint, RNode, RWire};
use crate::routing::route_all::{PinnedTracks, RouteAllOptions, SharedWires, placed_wire_options, route_placed_wires, route_wires, share_wires};
use crate::routing::routing_graph::Axis;
use crate::routing::wire_routing::WireRouter;
use crate::simulation::classify::is_decoration;
use crate::tables::{conductor_types, port_types};

/// The parts of a wire a routing pass can change.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WireChange<'a> {
	midpoints: &'a [Midpoint],
	routing_mode: Option<&'a str>,
	bundle_id: Option<&'a str>,
	bundle_order: Option<f64>,
	bundle_spec: Option<&'a BundleSpec>,
}

impl<'a> From<&'a RWire> for WireChange<'a> {
	fn from(wire: &'a RWire) -> Self {
		WireChange {
			midpoints: wire.midpoints.as_deref().unwrap_or_default(),
			routing_mode: wire.routing_mode.as_deref(),
			bundle_id: wire.bundle_id.as_deref(),
			bundle_order: wire.bundle_order,
			bundle_spec: wire.bundle_spec.as_ref(),
		}
	}
}

/// What a routing pass did, wire by wire in the order they came in: `null` for one it left alone.
#[derive(Serialize)]
pub struct RoutingResult<'a> {
	same: bool,
	wires: Vec<Option<WireChange<'a>>>,
}

impl<'a> RoutingResult<'a> {
	/// `Err` holds the message for a pass that added or lost wires, which isn't allowed.
	pub fn between(export: &str, before: &SharedWires, after: &'a SharedWires) -> Result<Self, String> {
		if Rc::ptr_eq(before, after) {
			return Ok(RoutingResult { same: true, wires: Vec::new() });
		}
		if before.len() != after.len() {
			return Err(format!("{export}: {} wires in, {} out; a routing result keeps every wire in place", before.len(), after.len()));
		}
		let wires = after.iter().zip(before.iter()).map(|(after, before)| (!Rc::ptr_eq(after, before)).then(|| WireChange::from(after.as_ref()))).collect();
		Ok(RoutingResult { same: false, wires })
	}

	pub fn to_json(&self) -> Result<String, serde_json::Error> {
		serde_json::to_string(self)
	}
}

/// How far a node may stray unless the options say otherwise.
const DEFAULT_MAX_SHIFT: f64 = 150.0;
/// What tidying moves by, and rounds to.
const TIDY_GRID: f64 = 5.0;
/// Boxes closer than this should move apart, unless they started that close.
const CLEARANCE: f64 = 50.0;
/// Coordinates this close belong to one row or column.
const LINE_REACH: f64 = 60.0;
/// A gap further than this from the lane's usual gap means the lane isn't evenly spaced on purpose.
const GAP_REACH: f64 = 40.0;
const TOLERANCE: f64 = 1e-9;
/// Rounds of tidying before giving up on it settling.
const MAX_ROUNDS: usize = 4;
/// What a placement's boxes must keep clear of each other while being straightened.
const STRAIGHTENING_PADDING: f64 = 12.5;

fn start(rect: &Aabb, axis: Axis) -> f64 {
	match axis {
		Axis::X => rect.x,
		Axis::Y => rect.y,
	}
}

fn extent(rect: &Aabb, axis: Axis) -> f64 {
	match axis {
		Axis::X => rect.width,
		Axis::Y => rect.height,
	}
}

fn across(axis: Axis) -> Axis {
	match axis {
		Axis::X => Axis::Y,
		Axis::Y => Axis::X,
	}
}

fn shifted(rect: &Aabb, delta: f64, axis: Axis) -> Aabb {
	let (dx, dy) = match axis {
		Axis::X => (delta, 0.0),
		Axis::Y => (0.0, delta),
	};
	Aabb { x: dx + rect.x, y: dy + rect.y, width: rect.width, height: rect.height }
}

/// The box around boxes. All zeros around none.
fn bounding_box(rects: &[Aabb]) -> Aabb {
	if rects.is_empty() {
		return Aabb { x: 0.0, y: 0.0, width: 0.0, height: 0.0 };
	}
	let x = rects.iter().fold(f64::INFINITY, |least, rect| math_min(least, rect.x));
	let y = rects.iter().fold(f64::INFINITY, |least, rect| math_min(least, rect.y));
	let right = rects.iter().fold(f64::NEG_INFINITY, |most, rect| math_max(most, rect.x + rect.width));
	let bottom = rects.iter().fold(f64::NEG_INFINITY, |most, rect| math_max(most, rect.y + rect.height));
	Aabb { x, y, width: right - x, height: bottom - y }
}

/// How far apart two boxes are, on whichever axis they're furthest apart. Negative when they overlap.
fn gap_between(a: &Aabb, b: &Aabb) -> f64 {
	let horizontal = math_max(b.x - (a.x + a.width), a.x - (b.x + b.width));
	let vertical = math_max(b.y - (a.y + a.height), a.y - (b.y + b.height));
	math_max(horizontal, vertical)
}

fn contains(outer: &Aabb, inner: &Aabb) -> bool {
	inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height
}

/// The middle value, the lower of the two for an even count.
fn median(values: &[f64]) -> f64 {
	let mut sorted = values.to_vec();
	js_sort_by(&mut sorted, |right, left| right < left);
	sorted[(sorted.len() - 1) / 2]
}

/// A node, or a whole assembly, as tidying sees it.
#[derive(Clone, Debug)]
pub struct TidyBlock {
	/// Where it started.
	pub rect: Aabb,
	pub id: String,
	pub members: Vec<String>,
	pub movable: bool,
}

/// Every placeable block: each node that's not a decoration and isn't a part of another's assembly.
pub fn tidy_blocks(diagram_nodes: &[DiagramNode], collapsed: &CollapsedDiagram, nodes: &[RNode], is_movable: impl Fn(&str, &[String]) -> bool) -> Vec<TidyBlock> {
	let mut blocks = Vec::new();
	for node in diagram_nodes {
		if is_decoration(node) || collapsed.anchor_of.get(&node.id).is_some_and(|anchor| anchor != &node.id) {
			continue;
		}
		let members = collapsed.assemblies.get(&node.id).cloned().unwrap_or_else(|| vec![node.id.clone()]);
		let movable = is_movable(&node.id, &members);
		blocks.push(TidyBlock { rect: block_rect_among(&members, nodes), id: node.id.clone(), members, movable });
	}
	blocks
}

/// The box around a block's members. A repeated id means the first node with it.
fn block_rect_among(members: &[String], nodes: &[RNode]) -> Aabb {
	let rects: Vec<Aabb> = members.iter().filter_map(|member| find_node(nodes, member)).map(|node| node_aabb(node, 0.0)).collect();
	bounding_box(&rects)
}

/// Every block's box as the nodes stand.
fn block_rects(blocks: &[TidyBlock], nodes: &[RNode]) -> Vec<Aabb> {
	let mut index: JsMap<&str, usize> = JsMap::default();
	for (at, node) in nodes.iter().enumerate() {
		index.entry(&node.id).or_insert(at);
	}
	blocks
		.iter()
		.map(|block| {
			let rects: Vec<Aabb> = block.members.iter().filter_map(|member| index.get(member.as_str())).map(|&at| node_aabb(&nodes[at], 0.0)).collect();
			bounding_box(&rects)
		})
		.collect()
}

/// What a move must respect, from before anything moved.
pub struct TidyLimits<'a> {
	blocks: &'a [TidyBlock],
	/// The areas a block started inside, which it has to stay in.
	containers: JsMap<usize, Vec<Aabb>>,
	/// Blocks that started close, with how close: they can't be held to more than that.
	close_pairs: JsMap<(usize, usize), f64>,
	max_shift: f64,
}

impl<'a> TidyLimits<'a> {
	pub fn new(blocks: &'a [TidyBlock], areas: &[Aabb], max_shift: f64) -> Self {
		let mut containers = JsMap::default();
		for (at, block) in blocks.iter().enumerate() {
			let around: Vec<Aabb> = areas.iter().filter(|area| contains(area, &block.rect)).copied().collect();
			if !around.is_empty() {
				containers.insert(at, around);
			}
		}
		let mut close_pairs = JsMap::default();
		for (first, block) in blocks.iter().enumerate() {
			for (second, other) in blocks.iter().enumerate().skip(first + 1) {
				let gap = gap_between(&block.rect, &other.rect);
				if gap < CLEARANCE {
					close_pairs.insert((first, second), gap);
				}
			}
		}
		TidyLimits { blocks, containers, close_pairs, max_shift }
	}

	/// Whether a block can go to `trial`, moving along `axis`. `rects` is where every block is now.
	/// `stay_on_lines` also keeps it from landing near a line of other blocks without being on it.
	fn may_move(&self, at: usize, trial: &Aabb, rects: &[Aabb], axis: Axis, aligned: &AlignedPairs, stay_on_lines: bool) -> bool {
		let own = &self.blocks[at];
		if !own.movable {
			return false;
		}
		let reach = self.max_shift + TOLERANCE;
		if (trial.x - own.rect.x).abs() > reach || (trial.y - own.rect.y).abs() > reach {
			return false;
		}
		if let Some(areas) = self.containers.get(&at)
			&& !areas.iter().all(|area| contains(area, trial))
		{
			return false;
		}
		let (own_left, own_top) = (own.rect.x, own.rect.y);
		let (own_right, own_bottom) = (own_left + own.rect.width, own_top + own.rect.height);
		let (trial_right, trial_bottom) = (trial.x + trial.width, trial.y + trial.height);
		for (other, rect) in rects.iter().enumerate() {
			if other == at {
				continue;
			}
			if aligned.contains(&(at, other, axis == Axis::Y)) && start(trial, axis) != start(&rects[at], axis) {
				return false;
			}
			let started = &self.blocks[other].rect;
			let (left, top) = (started.x, started.y);
			let (right, bottom) = (left + started.width, top + started.height);
			if top < own_bottom && bottom > own_top {
				if left >= own_right && trial_right > rect.x {
					return false;
				}
				if right <= own_left && rect.x + rect.width > trial.x {
					return false;
				}
			}
			if left < own_right && right > own_left {
				if top >= own_bottom && trial_bottom > rect.y {
					return false;
				}
				if bottom <= own_top && rect.y + rect.height > trial.y {
					return false;
				}
			}
			let pair = (at.min(other), at.max(other));
			let clearance = self.close_pairs.get(&pair).map_or(CLEARANCE, |&gap| math_min(gap, CLEARANCE)) - TOLERANCE;
			if gap_between(trial, rect) < clearance {
				return false;
			}
		}
		if !stay_on_lines {
			return true;
		}
		let target = start(trial, axis);
		let others = || rects.iter().enumerate().filter(|&(other, _)| other != at).map(|(_, rect)| start(rect, axis));
		others().any(|value| value == target) || !others().any(|value| (value - target).abs() <= LINE_REACH)
	}
}

/// Pairs of blocks a straight wire holds level: `(first, second, the wire runs sideways)`, in both orders.
type AlignedPairs = JsSet<(usize, usize, bool)>;

/// How many blocks of a kind each pass dealt with.
#[derive(Clone, Copy, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TidyCounts {
	pub moved: u32,
	pub rows_aligned: u32,
	pub columns_aligned: u32,
	pub bands_spaced: u32,
	pub straightened: u32,
	pub rerouted: u32,
}

/// Runs of blocks along an axis: sorted by position, and split wherever the next is out of reach. Runs of one don't count.
fn runs_along(rects: &[Aabb], axis: Axis) -> Vec<Vec<usize>> {
	let mut order: Vec<usize> = (0..rects.len()).collect();
	js_sort_by(&mut order, |&right, &left| {
		let difference = start(&rects[right], axis) - start(&rects[left], axis);
		difference < 0.0 || (!(difference > 0.0) && right < left)
	});
	let mut runs = Vec::new();
	let mut run: Vec<usize> = Vec::new();
	let mut previous = None;
	for at in order {
		let value = start(&rects[at], axis);
		if previous.is_some_and(|before: f64| value - before > LINE_REACH) {
			if run.len() > 1 {
				runs.push(std::mem::take(&mut run));
			} else {
				run.clear();
			}
		}
		run.push(at);
		previous = Some(value);
	}
	if run.len() > 1 {
		runs.push(run);
	}
	runs
}

/// Moves a block's nodes. A lone node lands on the grid. An assembly moves as one, by what puts its anchor on the grid.
fn shift_block(nodes: &mut [RNode], block: &TidyBlock, dx: f64, dy: f64) {
	let is_assembly = block.members.len() > 1;
	let (mut dx, mut dy) = (dx, dy);
	if is_assembly && let Some(anchor) = find_node(nodes, &block.id) {
		dx = round_to_grid(dx + anchor.x.value, TIDY_GRID) - anchor.x.value;
		dy = round_to_grid(dy + anchor.y.value, TIDY_GRID) - anchor.y.value;
	}
	let place = |value: f64| if is_assembly { value } else { round_to_grid(value, TIDY_GRID) };
	let number = |value: f64| JsNumber { value, is_finite: value.abs() < f64::INFINITY };
	for node in nodes.iter_mut().filter(|node| block.members.contains(&node.id)) {
		node.x = number(place(dx + node.x.value));
		node.y = number(place(dy + node.y.value));
	}
}

/// Lines up each row (or column) that has something movable in it, on a block that can't move if it has one, otherwise
/// on its median. Returns how many lines moved at all.
fn align_lines(blocks: &[TidyBlock], nodes: &mut [RNode], limits: &TidyLimits, axis: Axis, aligned: &AlignedPairs) -> u32 {
	let mut lines_moved = 0;
	let initial = block_rects(blocks, nodes);
	for run in runs_along(&initial, axis) {
		if !run.iter().any(|&at| blocks[at].movable) {
			continue;
		}
		let values: Vec<f64> = run.iter().map(|&at| start(&initial[at], axis)).collect();
		let middle = median(&values);
		let fixed: Vec<f64> = run.iter().filter(|&&at| !blocks[at].movable).map(|&at| start(&initial[at], axis)).collect();
		let mut rects = block_rects(blocks, nodes);
		let target = match fixed.split_first() {
			Some((&first, rest)) => rest.iter().fold(first, |best, &value| if (value - middle).abs() < (best - middle).abs() { value } else { best }),
			None => round_to_grid(middle, TIDY_GRID),
		};
		let mut moved = false;
		for &at in &run {
			if !blocks[at].movable {
				continue;
			}
			let delta = round_to_grid(target - start(&rects[at], axis), TIDY_GRID);
			if delta == 0.0 {
				continue;
			}
			let trial = shifted(&rects[at], delta, axis);
			if !limits.may_move(at, &trial, &rects, axis, aligned, false) {
				continue;
			}
			let (dx, dy) = if axis == Axis::X { (delta, 0.0) } else { (0.0, delta) };
			shift_block(nodes, &blocks[at], dx, dy);
			rects[at] = block_rect_among(&blocks[at].members, nodes);
			moved = true;
		}
		lines_moved += u32::from(moved);
	}
	lines_moved
}

/// Evens out the gaps in each lane: three or more blocks in line, none of them also in a line the other way, at most one
/// of them fixed, whose gaps are close to the same but aren't. All of a lane moves or none of it does.
fn space_lanes(blocks: &[TidyBlock], nodes: &mut Vec<RNode>, limits: &TidyLimits, axis: Axis, aligned: &AlignedPairs) -> u32 {
	let spacing = across(axis);
	let rects = block_rects(blocks, nodes);
	let in_other_lanes: JsSet<usize> = runs_along(&rects, spacing).into_iter().flatten().collect();
	let mut spaced = 0;
	for lane in runs_along(&rects, axis) {
		if lane.len() < 3 || lane.iter().any(|at| in_other_lanes.contains(at)) || lane.iter().filter(|&&at| !blocks[at].movable).count() > 1 {
			continue;
		}
		let mut sorted = lane;
		// The positions are from before this pass, however earlier lanes moved things: only the trial below sees those.
		js_sort_by(&mut sorted, |&right, &left| {
			let difference = start(&rects[right], spacing) - start(&rects[left], spacing);
			difference < 0.0 || (!(difference > 0.0) && right < left)
		});
		let gaps: Vec<f64> = sorted.windows(2).map(|pair| start(&rects[pair[1]], spacing) - (start(&rects[pair[0]], spacing) + extent(&rects[pair[0]], spacing))).collect();
		let gap = round_to_grid(median(&gaps), TIDY_GRID);
		if gaps.iter().any(|&value| (value - gap).abs() > GAP_REACH) || gaps.iter().all(|&value| gap == value) {
			continue;
		}
		let fixed_at = sorted.iter().position(|&at| !blocks[at].movable).unwrap_or(0);
		let mut positions = vec![0.0; sorted.len()];
		positions[fixed_at] = start(&rects[sorted[fixed_at]], spacing);
		for at in fixed_at + 1..sorted.len() {
			positions[at] = gap + (positions[at - 1] + extent(&rects[sorted[at - 1]], spacing));
		}
		for at in (0..fixed_at).rev() {
			positions[at] = positions[at + 1] - gap - extent(&rects[sorted[at]], spacing);
		}

		let mut trial_nodes = nodes.clone();
		let mut trial_rects = block_rects(blocks, &trial_nodes);
		let mut fits = true;
		for (place, &at) in sorted.iter().enumerate() {
			if !blocks[at].movable {
				continue;
			}
			let delta = round_to_grid(positions[place] - start(&trial_rects[at], spacing), TIDY_GRID);
			if delta == 0.0 {
				continue;
			}
			let trial = shifted(&trial_rects[at], delta, spacing);
			if !limits.may_move(at, &trial, &trial_rects, spacing, aligned, true) {
				fits = false;
				break;
			}
			let (dx, dy) = if spacing == Axis::X { (delta, 0.0) } else { (0.0, delta) };
			shift_block(&mut trial_nodes, &blocks[at], dx, dy);
			trial_rects[at] = block_rect_among(&blocks[at].members, &trial_nodes);
		}
		if fits && !same_positions(nodes, &trial_nodes) {
			*nodes = trial_nodes;
			spaced += 1;
		}
	}
	spaced
}

fn same_positions(before: &[RNode], after: &[RNode]) -> bool {
	before.iter().zip(after).all(|(old, new)| old.x.value == new.x.value && old.y.value == new.y.value)
}

/// Pairs of blocks already joined by a straight wire between facing ports.
fn straight_wired_pairs(blocks: &[TidyBlock], nodes: &[RNode], wires: &[Rc<RWire>], collapsed: &CollapsedDiagram) -> AlignedPairs {
	let index = block_index(blocks);
	let block_of = |id: &str| index.get(collapsed.anchor_of.get(id).map_or(id, String::as_str)).copied();
	let mut pairs = AlignedPairs::default();
	for wire in wires {
		let (Some(first), Some(second)) = (block_of(&wire.source_node_id), block_of(&wire.target_node_id)) else { continue };
		if first == second {
			continue;
		}
		let (Some(source_side), Some(target_side)) = (port_exit_side(nodes, &wire.source_node_id, &wire.source_port_id), port_exit_side(nodes, &wire.target_node_id, &wire.target_port_id)) else {
			continue;
		};
		if target_side != facing_side(source_side) {
			continue;
		}
		let (Some(source), Some(target)) = (port_anchor(nodes, &wire.source_node_id, &wire.source_port_id), port_anchor(nodes, &wire.target_node_id, &wire.target_port_id)) else {
			continue;
		};
		let sideways = source_side.is_horizontal();
		if if sideways { source.y != target.y } else { source.x != target.x } {
			continue;
		}
		pairs.insert((first, second, sideways));
		pairs.insert((second, first, sideways));
	}
	pairs
}

fn block_index(blocks: &[TidyBlock]) -> JsMap<&str, usize> {
	blocks.iter().enumerate().map(|(at, block)| (block.id.as_str(), at)).collect()
}

/// Pushes apart blocks that ended up too close and didn't start that way, by the least that clears them. The block further along
/// moves on, or failing that the other moves back. Every other move already keeps clear, so what reaches this in practice is
/// boxes with a coordinate that isn't a number.
fn push_apart(blocks: &[TidyBlock], nodes: &mut [RNode], limits: &TidyLimits, aligned: &AlignedPairs) {
	let mut rects = block_rects(blocks, nodes);
	for first in 0..blocks.len() {
		for second in first + 1..blocks.len() {
			if limits.close_pairs.contains_key(&(first, second)) || gap_between(&rects[first], &rects[second]) >= CLEARANCE {
				continue;
			}
			let (a, b) = (rects[first], rects[second]);
			let overlap = |axis: Axis| {
				math_min(start(&a, axis) + extent(&a, axis), start(&b, axis) + extent(&b, axis)) - math_max(start(&a, axis), start(&b, axis)) + CLEARANCE
			};
			let (needed_x, needed_y) = (overlap(Axis::X), overlap(Axis::Y));
			let axis = if needed_y >= needed_x { Axis::X } else { Axis::Y };
			let needed = if axis == Axis::X { needed_x } else { needed_y };
			let amount = round_to_grid((needed / TIDY_GRID).ceil() * TIDY_GRID, TIDY_GRID);
			let middle = |rect: &Aabb| start(rect, axis) + extent(rect, axis) * 0.5;
			let (first_middle, second_middle) = (middle(&a), middle(&b));
			let first_goes_on = first_middle > second_middle || (first_middle == second_middle && compare_strings(&blocks[first].id, &blocks[second].id) == Ordering::Greater);
			let (onward, back) = if first_goes_on { (first, second) } else { (second, first) };
			for (at, delta) in [(onward, amount), (back, -amount)] {
				let trial = shifted(&rects[at], delta, axis);
				if limits.may_move(at, &trial, &rects, axis, aligned, true) {
					let (dx, dy) = if axis == Axis::X { (delta, 0.0) } else { (0.0, delta) };
					shift_block(nodes, &blocks[at], dx, dy);
					rects[at] = block_rect_among(&blocks[at].members, nodes);
					break;
				}
			}
		}
	}
}

/// Tidies the nodes where they are, in rounds, until a round changes nothing.
pub fn tidy_nodes(blocks: &[TidyBlock], nodes: &mut Vec<RNode>, limits: &TidyLimits, wires: &[Rc<RWire>], collapsed: &CollapsedDiagram, straighten: bool) -> TidyCounts {
	let mut counts = TidyCounts::default();
	for _ in 0..MAX_ROUNDS {
		let before = nodes.clone();
		let aligned = straight_wired_pairs(blocks, nodes, wires, collapsed);
		counts.rows_aligned += align_lines(blocks, nodes, limits, Axis::Y, &aligned);
		counts.columns_aligned += align_lines(blocks, nodes, limits, Axis::X, &aligned);
		counts.bands_spaced += space_lanes(blocks, nodes, limits, Axis::Y, &aligned);
		counts.bands_spaced += space_lanes(blocks, nodes, limits, Axis::X, &aligned);
		if straighten {
			counts.straightened += straighten_wires(blocks, nodes, limits, wires, collapsed, &aligned);
		}
		push_apart(blocks, nodes, limits, &aligned);
		if same_positions(&before, nodes) {
			break;
		}
	}
	counts
}

/// Tries the moves that would straighten wires, in the order they're worth. Blocks in a line stay on it.
fn straighten_wires(blocks: &[TidyBlock], nodes: &mut Vec<RNode>, limits: &TidyLimits, wires: &[Rc<RWire>], collapsed: &CollapsedDiagram, aligned: &AlignedPairs) -> u32 {
	let movable: JsSet<String> = blocks.iter().filter(|block| block.movable).map(|block| block.id.clone()).collect();
	let moves = proposed_moves(nodes, wires, &movable, collapsed);
	if moves.is_empty() {
		return 0;
	}
	let rects = block_rects(blocks, nodes);
	let in_rows: JsSet<usize> = runs_along(&rects, Axis::Y).into_iter().flatten().collect();
	let in_columns: JsSet<usize> = runs_along(&rects, Axis::X).into_iter().flatten().collect();
	let index = block_index(blocks);
	let mut accept = |moved: &[RNode], all: &[RNode], members: &[&str]| {
		let Some(&at) = members.first().and_then(|first| index.get(first)) else { return false };
		let rects = block_rects(blocks, all);
		let mut trial_nodes = all.to_vec();
		for node in moved {
			if let Some(slot) = trial_nodes.iter_mut().find(|slot| slot.id == node.id) {
				*slot = node.clone();
			}
		}
		let trial = block_rect_among(&blocks[at].members, &trial_nodes);
		let moves_along_y = trial.x == rects[at].x;
		let stays_in_line = if moves_along_y { in_rows.contains(&at) } else { in_columns.contains(&at) };
		!stays_in_line && limits.may_move(at, &trial, &rects, if moves_along_y { Axis::Y } else { Axis::X }, aligned, true)
	};
	let (straightened, kept) = apply_moves(nodes, &moves, &collapsed.assemblies, &mut accept);
	if kept > 0 {
		*nodes = straightened;
	}
	kept as u32
}

/// What's better about one routing than another: a lower score that doesn't come from drawing wires on top of each other.
pub fn routes_better(new: &WiringScore, old: &WiringScore) -> bool {
	if new.score >= old.score {
		return false;
	}
	if new.coincident_pairs != old.coincident_pairs {
		return new.coincident_pairs < old.coincident_pairs;
	}
	if new.overlapping_pairs != old.overlapping_pairs {
		return new.overlapping_pairs < old.overlapping_pairs;
	}
	new.crossings <= old.crossings
}

fn score_of(nodes: &[RNode], wires: &SharedWires) -> WiringScore {
	let references: Vec<&RWire> = wires.iter().map(Rc::as_ref).collect();
	score_wiring(nodes, &references)
}

/// What kind of current a port carries, so far as telling runs of wires apart goes.
fn run_kind(nodes: &[RNode], wire: &RWire) -> &'static str {
	let Some(port) = find_node(nodes, &wire.source_node_id).and_then(|node| node.port(&wire.source_port_id)) else { return "other" };
	if port.is_custom {
		return "other";
	}
	let kind = match port.kind.as_deref() {
		Some(kind) if !kind.is_empty() => kind,
		_ => return "other",
	};
	let is_ac_line = port_types::find(kind).and_then(|row| row.conductor).and_then(conductor_types::find).is_some_and(|row| row.is_line);
	match kind {
		"DC+" | "DC-" => "dc",
		_ if is_ac_line => "ac",
		"N" | "PE" => "ac",
		"PV+" | "PV-" => "pv",
		_ => "other",
	}
}

/// Better wiring from gathering runs.
pub struct GatheredRuns {
	pub score: WiringScore,
	pub wires: SharedWires,
	pub runs: usize,
}

/// Routes the wires that run between the same two clusters, carrying the same kind of current, along one track, and
/// keeps that if it's better. Wires already in a bundle stay out of it.
pub fn gather_runs(cluster_of: &JsMap<String, usize>, nodes: &[RNode], wires: &SharedWires) -> Option<GatheredRuns> {
	let mut runs: JsMap<(usize, usize, &str), Vec<(&str, f64, f64)>> = JsMap::default();
	for wire in wires.iter() {
		let (Some(&from), Some(&to)) = (cluster_of.get(&wire.source_node_id), cluster_of.get(&wire.target_node_id)) else { continue };
		if from == to || wire.bundle_id.is_some() {
			continue;
		}
		let (Some(source), Some(target)) = (port_anchor(nodes, &wire.source_node_id, &wire.source_port_id), port_anchor(nodes, &wire.target_node_id, &wire.target_port_id)) else {
			continue;
		};
		let key = (from.min(to), from.max(to), run_kind(nodes, wire));
		runs.entry(key).or_default().push((&wire.id, (source.x + target.x) * 0.5, (source.y + target.y) * 0.5));
	}
	let mut pinned = PinnedTracks::default();
	let mut count = 0;
	for run in runs.values().filter(|run| run.len() >= 2) {
		let total = run.len() as f64;
		let mean = |of: fn(&(&str, f64, f64)) -> f64| round_to_grid(run.iter().map(of).fold(-0.0, |sum, value| sum + value) / total, TIDY_GRID);
		let (x, y) = (mean(|wire| wire.1), mean(|wire| wire.2));
		for (id, _, _) in run {
			pinned.insert((*id).to_string(), (Some(x), Some(y)));
		}
		count += 1;
	}
	if count == 0 {
		return None;
	}
	let options = RouteAllOptions { pinned_tracks: Some(pinned), ..placed_wire_options() };
	let routed = route_wires(&mut WireRouter::new(nodes), wires, &options);
	let score = score_of(nodes, &routed);
	routes_better(&score, &score_of(nodes, wires)).then_some(GatheredRuns { score, wires: routed, runs: count })
}

/// A layout's answer, before it's written out.
pub struct LayoutOutcome {
	pub did_layout: bool,
	/// Where nodes go.
	pub positions: JsMap<String, Point>,
	pub rotations: JsMap<String, f64>,
	pub moved_wires: JsMap<String, WirePorts>,
	pub seated_ports: JsMap<String, JsMap<String, PortSeat>>,
	pub score: WiringScore,
	pub zones: Vec<ZoneBox>,
	pub zone_nodes_to_remove: Vec<String>,
	pub skipped: Vec<String>,
	/// The wires as they were before routing.
	pub wires: SharedWires,
	pub routed_wires: SharedWires,
	pub candidates_tried: usize,
	/// Only `tidy_layout` reports these.
	pub tidy: Option<TidyCounts>,
	/// The placement's blocks' and nested areas' boxes, and how many blocks. Nothing is written out from these.
	pub placed_rects: Vec<Aabb>,
	pub block_count: usize,
	/// How many runs of wires were gathered. Nothing is written out from this either.
	pub gathered_runs: usize,
}

impl LayoutOutcome {
	/// The answer of a layout that didn't do anything.
	pub fn nothing_done(skipped: Vec<String>, tidy: Option<TidyCounts>) -> Self {
		let wires = share_wires(Vec::new());
		LayoutOutcome {
			did_layout: false,
			positions: JsMap::default(),
			rotations: JsMap::default(),
			moved_wires: JsMap::default(),
			seated_ports: JsMap::default(),
			score: WiringScore::default(),
			zones: Vec::new(),
			zone_nodes_to_remove: Vec::new(),
			skipped,
			routed_wires: Rc::clone(&wires),
			wires,
			candidates_tried: 0,
			tidy,
			placed_rects: Vec::new(),
			block_count: 0,
			gathered_runs: 0,
		}
	}

	/// The answer as JSON.
	pub fn to_json(&self, export: &str) -> Result<String, BakeError> {
		let answer = LayoutAnswer {
			did_layout: self.did_layout,
			moves: self.positions.iter().map(|(id, position)| MoveAnswer { id, x: position.x, y: position.y }).collect(),
			rotations: self.rotations.iter().map(|(id, &rotation)| RotationAnswer { id, rotation }).collect(),
			zones: self.zones.iter().map(ZoneAnswer::from).collect(),
			zone_node_ids_to_remove: &self.zone_nodes_to_remove,
			wire_updates: self
				.moved_wires
				.iter()
				.map(|(wire_id, ports)| WireUpdateAnswer { wire_id, source_port_id: ports.source.as_deref(), target_port_id: ports.target.as_deref() })
				.collect(),
			stud_placements: self
				.seated_ports
				.iter()
				.flat_map(|(node_id, ports)| ports.iter().map(move |(port_id, seat)| StudPlacementAnswer { node_id, port_id, side: seat.side, offset: seat.offset }))
				.collect(),
			skipped: &self.skipped,
			routed: RoutingResult::between(export, &self.wires, &self.routed_wires).map_err(BakeError::Message)?,
			score: ScoreAnswer::from(&self.score),
			candidates_tried: self.candidates_tried,
			tidy: self.tidy,
		};
		Ok(serde_json::to_string(&answer)?)
	}
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LayoutAnswer<'a> {
	did_layout: bool,
	moves: Vec<MoveAnswer<'a>>,
	rotations: Vec<RotationAnswer<'a>>,
	zones: Vec<ZoneAnswer<'a>>,
	zone_node_ids_to_remove: &'a [String],
	wire_updates: Vec<WireUpdateAnswer<'a>>,
	stud_placements: Vec<StudPlacementAnswer<'a>>,
	skipped: &'a [String],
	routed: RoutingResult<'a>,
	score: ScoreAnswer,
	candidates_tried: usize,
	#[serde(skip_serializing_if = "Option::is_none")]
	tidy: Option<TidyCounts>,
}

#[derive(Serialize)]
struct MoveAnswer<'a> {
	id: &'a str,
	x: f64,
	y: f64,
}

#[derive(Serialize)]
struct RotationAnswer<'a> {
	id: &'a str,
	rotation: f64,
}

#[derive(Serialize)]
struct ZoneAnswer<'a> {
	key: &'a str,
	label: &'a str,
	x: f64,
	y: f64,
	width: f64,
	height: f64,
	fill: &'a str,
	stroke: &'a str,
	#[serde(rename = "nodeId", skip_serializing_if = "Option::is_none")]
	node_id: Option<&'a str>,
}

impl<'a> From<&'a ZoneBox> for ZoneAnswer<'a> {
	fn from(zone: &'a ZoneBox) -> Self {
		ZoneAnswer {
			key: &zone.id,
			label: &zone.label,
			x: zone.rect.x,
			y: zone.rect.y,
			width: zone.rect.width,
			height: zone.rect.height,
			fill: &zone.fill,
			stroke: &zone.stroke,
			node_id: zone.area_id.as_deref(),
		}
	}
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WireUpdateAnswer<'a> {
	wire_id: &'a str,
	#[serde(skip_serializing_if = "Option::is_none")]
	source_port_id: Option<&'a str>,
	#[serde(skip_serializing_if = "Option::is_none")]
	target_port_id: Option<&'a str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StudPlacementAnswer<'a> {
	node_id: &'a str,
	port_id: &'a str,
	side: &'a str,
	offset: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ScoreAnswer {
	length: f64,
	bends: u32,
	crossings: u32,
	straight: u32,
	overlap_pairs: u32,
	exact_overlap_pairs: u32,
	total: f64,
}

impl From<&WiringScore> for ScoreAnswer {
	fn from(score: &WiringScore) -> Self {
		ScoreAnswer {
			length: score.total_length,
			bends: score.bends,
			crossings: score.crossings,
			straight: score.straight_wires,
			overlap_pairs: score.overlapping_pairs,
			exact_overlap_pairs: score.coincident_pairs,
			total: score.score,
		}
	}
}

#[derive(Deserialize)]
#[serde(default)]
struct TidyOptions {
	only: Vec<String>,
	#[serde(rename = "maxShift")]
	max_shift: f64,
}

impl Default for TidyOptions {
	fn default() -> Self {
		TidyOptions { only: Vec::new(), max_shift: DEFAULT_MAX_SHIFT }
	}
}

/// Moves nodes a little, keeping everything as it was drawn, so that rows and columns line up, gaps even out and wires run straight.
pub fn tidy_layout(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	let diagram: Diagram = serde_json::from_str(diagram_json)?;
	let routing: RoutingDiagram = serde_json::from_str(diagram_json)?;
	let options: TidyOptions = serde_json::from_str(options_json)?;
	tidy_diagram(&diagram, routing, &options).to_json("tidy_layout")
}

fn tidy_diagram(diagram: &Diagram, routing: RoutingDiagram, options: &TidyOptions) -> LayoutOutcome {
	let collapsed = collapse_assemblies(diagram, &routing.nodes, &routing.wires);
	let locked: JsSet<&str> = diagram
		.nodes
		.iter()
		.filter(|node| !is_decoration(node) && node.data.extra.get("locked").is_some_and(value_is_truthy))
		.map(|node| node.id.as_str())
		.collect();
	let skipped: Vec<String> = locked.iter().map(|id| (*id).to_string()).collect();
	let only: JsSet<&str> = options.only.iter().map(|id| collapsed.anchor_of.get(id).unwrap_or(id).as_str()).collect();
	let areas: Vec<Aabb> = routing.nodes.iter().filter(|node| node.node_type.as_deref() == Some("area")).map(|node| node_aabb(node, 0.0)).collect();
	let blocks = tidy_blocks(&diagram.nodes, &collapsed, &routing.nodes, |id, members| {
		members.iter().all(|member| !locked.contains(member.as_str())) && (only.is_empty() || only.contains(id))
	});
	if blocks.len() < 2 || !blocks.iter().any(|block| block.movable) {
		return LayoutOutcome::nothing_done(skipped, Some(TidyCounts::default()));
	}

	let limits = TidyLimits::new(&blocks, &areas, options.max_shift);
	let before = share_wires(routing.wires.clone());
	let mut nodes = routing.nodes.clone();
	let mut counts = tidy_nodes(&blocks, &mut nodes, &limits, &before, &collapsed, true);

	let mut positions: JsMap<String, Point> = JsMap::default();
	for (node, original) in nodes.iter().zip(&routing.nodes) {
		if node.x.value != original.x.value || node.y.value != original.y.value {
			positions.insert(node.id.clone(), Point { x: node.x.value, y: node.y.value });
		}
	}
	counts.moved = positions.len() as u32;

	let route_options = RouteAllOptions { changed_node_ids: Some(positions.keys().cloned().collect()), ..placed_wire_options() };
	let mut routed = route_wires(&mut WireRouter::new(&nodes), &before, &route_options);
	let mut score = score_of(&nodes, &routed);

	let zones = classify_zones(&diagram.nodes, &diagram.wires);
	let collapsed_nodes: Vec<&DiagramNode> = collapsed.nodes.iter().collect();
	let clusters = cluster_nodes(&collapsed_nodes, &collapsed.routing_wires, &zones, &JsSet::default(), &[]);
	let mut cluster_of: JsMap<String, usize> = JsMap::default();
	for (at, cluster) in clusters.iter().enumerate() {
		for member in cluster {
			cluster_of.insert(member.clone(), at);
		}
	}
	add_assembly_members(&mut cluster_of, &nodes, &collapsed);

	let mut gathered = 0;
	if let Some(better) = gather_runs(&cluster_of, &nodes, &routed) {
		score = better.score;
		routed = better.wires;
		gathered = better.runs;
	}

	counts.rerouted = rerouted_count(&before, &routed);
	if counts.moved == 0 && counts.rerouted == 0 {
		return LayoutOutcome::nothing_done(skipped, Some(counts));
	}
	LayoutOutcome {
		did_layout: true,
		positions,
		rotations: JsMap::default(),
		moved_wires: JsMap::default(),
		seated_ports: JsMap::default(),
		score,
		zones: Vec::new(),
		zone_nodes_to_remove: Vec::new(),
		skipped,
		wires: before,
		routed_wires: routed,
		candidates_tried: 1,
		tidy: Some(counts),
		placed_rects: Vec::new(),
		block_count: clusters.len(),
		gathered_runs: gathered,
	}
}

/// Gives each assembly's members their anchor's cluster.
fn add_assembly_members(cluster_of: &mut JsMap<String, usize>, nodes: &[RNode], collapsed: &CollapsedDiagram) {
	for node in nodes {
		if let Some(anchor) = collapsed.anchor_of.get(&node.id)
			&& let Some(&cluster) = cluster_of.get(anchor)
		{
			cluster_of.insert(node.id.clone(), cluster);
		}
	}
}

/// How many wires ended up with different bends from what they started with. A wire that wasn't there before counts,
/// and a repeated id compares with the last wire that had it.
fn rerouted_count(before: &SharedWires, after: &SharedWires) -> u32 {
	let bends_of = |wire: &RWire| -> Vec<(f64, f64)> { wire.midpoints.iter().flatten().map(|bend| (bend.x, bend.y)).collect() };
	let earlier: JsMap<&str, Vec<(f64, f64)>> = before.iter().map(|wire| (wire.id.as_str(), bends_of(wire))).collect();
	after.iter().filter(|wire| earlier.get(wire.id.as_str()).is_none_or(|bends| *bends != bends_of(wire))).count() as u32
}

/// Whether nodes moved like this stay in their boxes (when there are any) and off every other node.
fn placement_allows(moved: &[RNode], all: &[RNode], members: &[&str], rects: &[Aabb]) -> bool {
	if !rects.is_empty() && !moved.iter().all(|node| {
		let rect = node_aabb(node, 0.0);
		rects.iter().any(|outer| contains(outer, &rect))
	}) {
		return false;
	}
	moved.iter().all(|node| {
		let rect = node_aabb(node, STRAIGHTENING_PADDING);
		!all.iter().any(|other| {
			if other.id == node.id || members.contains(&other.id.as_str()) || other.node_type.as_deref() == Some("area") || other.ports.is_empty() {
				return false;
			}
			let around = node_aabb(other, STRAIGHTENING_PADDING);
			rect.x < around.x + around.width && around.x < rect.x + rect.width && rect.y < around.y + around.height && around.y < rect.y + rect.height
		})
	})
}

/// The last step of a placement: tidies what it placed, straightens what wires it can, optionally gathers runs of wires, and
/// keeps each only if the wiring improves.
pub fn finish_placement(
	context: &LayoutContext,
	rotations: JsMap<String, f64>,
	judged: JudgedPlacement,
	candidates_tried: usize,
	skipped: Vec<String>,
	gather: bool,
) -> LayoutOutcome {
	let rects: Vec<Aabb> = judged.block_rects.iter().chain(&judged.nested_area_rects).copied().collect();
	let collapsed = context.collapsed;
	let mut nodes = judged.nodes;
	let mut routed = judged.routed_wires;
	let mut score = judged.score;

	let blocks = tidy_blocks(&context.diagram.nodes, collapsed, &nodes, |_, members| members.iter().all(|member| context.movable.contains(member)));
	if blocks.len() >= 2 && blocks.iter().any(|block| block.movable) {
		let limits = TidyLimits::new(&blocks, &rects, DEFAULT_MAX_SHIFT);
		let mut tidied = nodes.clone();
		tidy_nodes(&blocks, &mut tidied, &limits, &routed, collapsed, false);
		if !same_positions(&nodes, &tidied) {
			let rerouted = route_placed_wires(&tidied, &routed);
			let tidied_score = score_of(&tidied, &rerouted);
			if routes_better(&tidied_score, &score) {
				nodes = tidied;
				routed = rerouted;
				score = tidied_score;
			}
		}
	}

	let moves = proposed_moves(&nodes, &routed, &context.movable, collapsed);
	if !moves.is_empty() {
		let mut accept = |moved: &[RNode], all: &[RNode], members: &[&str]| placement_allows(moved, all, members, &rects);
		let (straightened, kept) = apply_moves(&nodes, &moves, &collapsed.assemblies, &mut accept);
		if kept > 0 {
			let rerouted = route_placed_wires(&straightened, &routed);
			let straightened_score = score_of(&straightened, &rerouted);
			if routes_better(&straightened_score, &score) {
				nodes = straightened;
				routed = rerouted;
				score = straightened_score;
			}
		}
	}

	let mut gathered_runs = 0;
	if gather {
		let mut cluster_of: JsMap<String, usize> = JsMap::default();
		for (at, block) in context.blocks.iter().enumerate() {
			for member in &block.members {
				cluster_of.insert(member.clone(), at);
			}
		}
		add_assembly_members(&mut cluster_of, &context.all_nodes, collapsed);
		if let Some(better) = gather_runs(&cluster_of, &nodes, &routed) {
			score = better.score;
			routed = better.wires;
			gathered_runs = better.runs;
		}
	}

	let mut positions: JsMap<String, Point> = JsMap::default();
	for id in judged.positions.keys() {
		if let Some(node) = find_node(&nodes, id) {
			positions.insert(id.clone(), Point { x: node.x.value, y: node.y.value });
		}
	}
	LayoutOutcome {
		did_layout: true,
		positions,
		rotations,
		moved_wires: judged.moved_wires,
		seated_ports: judged.seated_ports,
		score,
		zones: judged.boxes,
		zone_nodes_to_remove: context.excluded.iter().cloned().collect(),
		skipped,
		wires: judged.wires,
		routed_wires: routed,
		candidates_tried,
		tidy: None,
		placed_rects: rects,
		block_count: context.blocks.len(),
		gathered_runs,
	}
}
