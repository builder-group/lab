//! A wire from a board's way or a pass-through part, which answers to the fuse before it, or else is a branch.

use std::collections::{HashSet, VecDeque};

use crate::capabilities::node_capabilities;
use crate::diagram::{DiagramNode, Wire};
use crate::jsinterop::number_to_string;
use crate::simulation::protection::own_rating;
use crate::sizing::design_current::{DesignCurrent, DesignInputs, far_node_id, find_node, is_source_side_distributor, node_label, powered_wires_at};
use crate::sizing::netlist::WireProtection;
use crate::spec::component_spec;
use crate::vehicle_side::is_sizing_pass_through;
use crate::wire_sizing::cable::CurrentSource;

const PASS_THROUGH_FUSE_MARGIN: f64 = 1.025;
const MOST_NODES_TO_FUSE: usize = 10;

fn has_inline_protection(node: &DiagramNode) -> bool {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).protection.is_some_and(|protection| protection.inline == Some(true))
}

fn is_fuse_box(node: &DiagramNode) -> bool {
	node_capabilities(node).is_fuse_box
}

/// The first rated inline fuse going out from a pass-through part, with its rating.
fn rated_fuse_beyond<'a>(start: &'a DiagramNode, inputs: &DesignInputs<'_, 'a>) -> Option<(&'a DiagramNode, f64)> {
	let view = inputs.view;
	let mut seen: HashSet<&str> = HashSet::new();
	let mut queued: VecDeque<&str> = VecDeque::from([start.id.as_str()]);
	while let Some(node_id) = queued.pop_front() {
		if !seen.insert(node_id) {
			continue;
		}
		let Some(node) = find_node(view, node_id) else { continue };
		if has_inline_protection(node)
			&& let Some(rating) = own_rating(node)
		{
			return Some((node, rating));
		}
		if !is_sizing_pass_through(node) {
			continue;
		}
		for other in powered_wires_at(inputs.netlist, node_id) {
			let other = &view.wires[other];
			if !inputs.has_end(other, "DC+") {
				continue;
			}
			let next = far_node_id(other, node_id);
			if !seen.contains(next) {
				queued.push_back(next);
			}
		}
		if seen.len() > MOST_NODES_TO_FUSE {
			return None;
		}
	}
	None
}

/// Whether a wire leaves a source-side board for a fuse box, in either direction.
fn joins_board_to_fuse_box(source: Option<&DiagramNode>, target: Option<&DiagramNode>) -> bool {
	let (Some(source), Some(target)) = (source, target) else { return false };
	(is_source_side_distributor(source) && is_fuse_box(target)) || (is_source_side_distributor(target) && is_fuse_box(source))
}

/// Whether a source-side board's fuse explains a wire by itself: it protects a fuse box, the wire isn't simply what joins the board
/// to a fuse box, and the wire is on a board or a pass-through part.
fn board_explains_wire(source: &DiagramNode, target: Option<&DiagramNode>, protected: &DiagramNode, joins_fuse_box: bool) -> bool {
	let Some(target) = target.filter(|_| is_fuse_box(protected)) else { return false };
	joins_fuse_box || is_source_side_distributor(source) || is_source_side_distributor(target) || is_sizing_pass_through(source) || is_sizing_pass_through(target)
}

/// A wire that's protected and isn't a return: sized from the fuse beyond a pass-through part that nothing else explains, or as
/// a branch. Being explained by a fuse elsewhere, with no pass-through fuse to name, gives nothing at all, so a later rule decides.
pub(super) fn pass_through_or_branch(wire: &Wire, protection: &WireProtection<'_>, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let view = inputs.view;
	let node = |id: Option<&str>| id.and_then(|id| find_node(view, id));
	let source = find_node(view, &wire.source_node_id);
	let target = find_node(view, &wire.target_node_id);
	let protector = node(protection.protector);
	let has_rating = protection.rating.is_some();
	let source_side_board = node(protection.board).filter(|board| has_rating && is_source_side_distributor(board));

	let joins_fuse_box = joins_board_to_fuse_box(source, target);
	let board_explains = match (source_side_board, source, node(protection.protected)) {
		(Some(_), Some(source), Some(protected)) => board_explains_wire(source, target, protected, joins_fuse_box),
		_ => false,
	};
	let board_is_protector = source_side_board.is_some_and(|board| protector.is_some_and(|protector| protector.id == board.id));

	// Whichever end is an inline fuse, except that a board and a fuse box joined by the wire say nothing of the source's.
	let inline_end = source.filter(|node| has_inline_protection(node)).or(target.filter(|node| has_inline_protection(node)));
	let protector_not_inline = protector.is_none_or(|protector| !has_inline_protection(protector));
	let pass_through = source.filter(|node| is_sizing_pass_through(node)).or(target.filter(|node| is_sizing_pass_through(node)));
	let fuse_beyond = pass_through.filter(|node| !has_inline_protection(node)).and_then(|node| rated_fuse_beyond(node, inputs));

	let rated_inline_end = inline_end.and_then(own_rating).is_some();
	let says_nothing_more = has_rating && !protector_not_inline;
	if says_nothing_more && inline_end.is_none() {
		return None;
	}
	if !says_nothing_more && !rated_inline_end && !board_explains && !board_is_protector && fuse_beyond.is_none() {
		return inputs.branch(wire, protection.rating);
	}
	if has_rating || !protector_not_inline {
		return None;
	}
	let (fuse, rating) = fuse_beyond?;
	let current_a = (rating * PASS_THROUGH_FUSE_MARGIN).ceil();
	let detail = format!("Pass-through to {}: {}A × {} = {}A", node_label(fuse, "inline fuse"), number_to_string(rating), number_to_string(PASS_THROUGH_FUSE_MARGIN), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: Some(rating), detail, source: CurrentSource::FuseRating })
}
