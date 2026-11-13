//! Alignment moves on a layout: which would straighten a wire, and trying them, keeping those that help.

use std::cmp::Ordering;
use std::rc::Rc;

use crate::jsinterop::compare_strings;
use crate::layout::assemblies::CollapsedDiagram;
use crate::routing::geometry::{Side, js_round, port_anchor, port_exit_side, round_to_grid, snap_to_grid};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{JsNumber, RNode, RWire};
use crate::routing::routing_graph::Axis;

/// A wire further out of line than this isn't one to straighten by moving a node.
const STRAIGHTEN_REACH: f64 = 120.0;
/// What moves round to.
const MOVE_GRID: f64 = 5.0;

/// One proposed shift of a node, or of the whole assembly it anchors.
#[derive(Clone, Debug, PartialEq)]
pub struct AlignMove {
	pub delta: f64,
	/// How much it's worth trying, for whoever orders the moves. Nothing here reads it.
	pub weight: f64,
	pub node_id: String,
	pub axis: Axis,
}

/// Tries each move in turn on the nodes as they stand after the moves before it, and returns the nodes and how many moves
/// were kept. A lone node lands on the grid. An assembly moves by exactly `delta`, so that its parts stay as they were.
/// A move is dropped unasked if any node it needs is missing.
///
/// `accept` gets the moved nodes, all the nodes before moving them, and the ids moved, and says whether to keep it.
pub fn apply_moves(
	nodes: &[RNode],
	moves: &[AlignMove],
	assemblies: &JsMap<String, Vec<String>>,
	accept: &mut dyn FnMut(&[RNode], &[RNode], &[&str]) -> bool,
) -> (Vec<RNode>, usize) {
	let mut current = nodes.to_vec();
	let mut kept = 0;
	for proposed in moves {
		let assembly = assemblies.get(&proposed.node_id);
		let members: Vec<&str> = match assembly {
			Some(members) => members.iter().map(String::as_str).collect(),
			None => vec![proposed.node_id.as_str()],
		};
		let indices: Vec<usize> = members.iter().filter_map(|&member| current.iter().position(|node| node.id == member)).collect();
		if indices.len() != members.len() {
			continue;
		}
		let moved: Vec<RNode> = indices
			.iter()
			.map(|&index| {
				let mut node = current[index].clone();
				let coordinate = match proposed.axis {
					Axis::X => &mut node.x,
					Axis::Y => &mut node.y,
				};
				let shifted = coordinate.value + proposed.delta;
				let value = if assembly.is_some() { shifted } else { snap_to_grid(shifted) };
				*coordinate = JsNumber { value, is_finite: value.abs() < f64::INFINITY };
				node
			})
			.collect();
		if accept(&moved, &current, &members) {
			for (&index, node) in indices.iter().zip(moved) {
				current[index] = node;
			}
			kept += 1;
		}
	}
	(current, kept)
}

/// The side a wire leaving by `side` would arrive on, to run straight.
pub(crate) fn facing_side(side: Side) -> Side {
	match side {
		Side::Left => Side::Right,
		Side::Right => Side::Left,
		Side::Top => Side::Bottom,
		Side::Bottom => Side::Top,
	}
}

/// The moves that would straighten wires between facing ports, most worthwhile first. A wire's far end moves if it can, otherwise its
/// near end. Moves of one node that disagree cancel out, and a node already straight on that axis needs more than
/// one wire asking.
pub fn proposed_moves(nodes: &[RNode], wires: &[Rc<RWire>], movable: &JsSet<String>, collapsed: &CollapsedDiagram) -> Vec<AlignMove> {
	if movable.is_empty() {
		return Vec::new();
	}
	let mut moves: Vec<AlignMove> = Vec::new();
	let mut straight: JsSet<(String, bool)> = JsSet::default();
	for wire in wires {
		let anchor = |id: &'_ str| collapsed.anchor_of.get(id).cloned();
		let source_anchor = anchor(&wire.source_node_id).unwrap_or_else(|| wire.source_node_id.clone());
		let target_anchor = anchor(&wire.target_node_id).unwrap_or_else(|| wire.target_node_id.clone());
		if source_anchor == target_anchor {
			continue;
		}
		let Some(source_side) = port_exit_side(nodes, &wire.source_node_id, &wire.source_port_id) else { continue };
		if port_exit_side(nodes, &wire.target_node_id, &wire.target_port_id) != Some(facing_side(source_side)) {
			continue;
		}
		let (Some(source), Some(target)) = (port_anchor(nodes, &wire.source_node_id, &wire.source_port_id), port_anchor(nodes, &wire.target_node_id, &wire.target_port_id)) else {
			continue;
		};
		let sideways = source_side.is_horizontal();
		let offset = if sideways { target.y - source.y } else { target.x - source.x };
		let axis = if sideways { Axis::Y } else { Axis::X };
		if offset == 0.0 {
			straight.insert((source_anchor, sideways));
			straight.insert((target_anchor, sideways));
			continue;
		}
		if offset.abs() > STRAIGHTEN_REACH {
			continue;
		}
		if movable.contains(&target_anchor) {
			moves.push(AlignMove { delta: js_round(offset / -MOVE_GRID) * MOVE_GRID, weight: 1.0, node_id: target_anchor, axis });
		} else if movable.contains(&source_anchor) {
			moves.push(AlignMove { delta: round_to_grid(offset, MOVE_GRID), weight: 1.0, node_id: source_anchor, axis });
		}
	}

	let mut merged: JsMap<String, Option<AlignMove>> = JsMap::default();
	for proposed in moves {
		if proposed.delta == 0.0 {
			continue;
		}
		match merged.get_mut(&proposed.node_id) {
			None => {
				merged.insert(proposed.node_id.clone(), Some(proposed));
			}
			Some(slot) => match slot {
				Some(existing) if existing.axis == proposed.axis && existing.delta == proposed.delta => existing.weight += proposed.weight,
				_ => *slot = None,
			},
		}
	}

	let mut kept: Vec<AlignMove> = merged
		.into_values()
		.flatten()
		.filter(|candidate| {
			let already = if straight.contains(&(candidate.node_id.clone(), candidate.axis == Axis::Y)) { 1.0 } else { 0.0 };
			already < candidate.weight
		})
		.collect();
	js_sort_by(&mut kept, |right, left| {
		let difference = left.weight - right.weight;
		difference < 0.0 || (!(difference > 0.0) && compare_strings(&right.node_id, &left.node_id) == Ordering::Less)
	});
	kept
}
