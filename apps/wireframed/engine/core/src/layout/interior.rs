//! Laying out the inside of a zone or an area, relative to its own corner, and what the template layout then does to fuses and
//! feeders inside its zones.

use std::cmp::Ordering;

use crate::capabilities::{Capabilities, capabilities_for_component};
use crate::jsinterop::{math_max, math_min, math_round, number_to_string};
use crate::layout::areas::{InteriorRules, OffsetPair};
use crate::layout::coords::{Positions, largest, position_or_zero, positions_along, ranks_along, size_on_axis};
use crate::layout::pack::{AlignedPair, GridSlot, SeparationAxis, pack_apart, push_past_earlier};
use crate::routing::geometry::{Point, Side, find_node, node_aabb, port_anchor, port_exit_side, port_exit_side_on};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{RNode, RWire};

/// Nodes this close along a line share a position.
const LINE_SNAP_DISTANCE: f64 = 60.0;
/// A side holding at least this share of a block's wired ports decides how the block stacks.
const DOMINANT_SIDE_SHARE: f64 = 0.6666666666666666;
/// Fewer wired ports than this on the dominant side, and stacking isn't worth it.
const MIN_PORTS_TO_STACK: u32 = 8;
/// Fewer wires than this between two neighbours fit whatever gap they have.
const MIN_WIRES_TO_WIDEN: u32 = 8;
const WIDENED_GAP_BASE: f64 = 50.0;
const WIDENED_GAP_PER_WIRE: f64 = 25.0;
const WIDENED_GAP_MAX: f64 = 300.0;
/// Solar panels are only arranged in rows when there are this many.
const MIN_PANELS_FOR_ROWS: usize = 4;
const PANEL_ROW_GAP: f64 = 80.0;
/// Nodes sharing a grid line are only arranged in rows when there are this many.
const MIN_LINE_MEMBERS_FOR_ROWS: usize = 6;

/// How [`lay_out_interior`] goes about it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct InteriorOptions {
	/// Between one rank of nodes and the next.
	pub spacing: f64,
	/// Between nodes that would otherwise touch.
	pub gap: f64,
	/// Which way overlapping nodes separate.
	pub separation: SeparationAxis,
	/// Push nodes past each other in order once they're packed, and put solar panels and long grid lines in rows.
	pub arrange_groups: bool,
	/// Line up nodes that nearly share a position. Three or more nodes with no wires between them go in a grid instead.
	pub tidy_lines: bool,
	/// Open up the gap between neighbours with a lot of wires between them.
	pub widen_busy_gaps: bool,
}

/// An interior's nodes, with its top left corner at the origin.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Interior {
	pub positions: JsMap<String, Point>,
	pub width: f64,
	pub height: f64,
}

/// What wires between nodes ask of where those nodes go.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WireConstraints {
	pub aligned_pairs: Vec<AlignedPair>,
	pub offset_pairs: Vec<OffsetPair>,
	/// Wires leaving both ends from the same side, which ask for nothing.
	pub same_side_wires: usize,
}

/// Reads off every wire what it wants. A wire between facing sides wants its ends in order, with their ports level. One
/// that turns a corner only wants each end to be on the side its port faces, which [`AlignedPair::soft`] marks as a
/// preference. Wires with a `scope` only count if both ends are in it.
pub fn wire_constraints(nodes: &[RNode], wires: &[RWire], scope: Option<&JsSet<String>>) -> WireConstraints {
	let mut aligned: JsMap<String, AlignedPair> = JsMap::default();
	let mut offsets: JsMap<String, OffsetPair> = JsMap::default();
	let mut same_side_wires = 0;
	for wire in wires {
		let (source_id, target_id) = (wire.source_node_id.as_str(), wire.target_node_id.as_str());
		if source_id == target_id {
			continue;
		}
		if let Some(scope) = scope
			&& !(scope.contains(source_id) && scope.contains(target_id))
		{
			continue;
		}
		let (Some(source), Some(target)) = (find_node(nodes, source_id), find_node(nodes, target_id)) else {
			continue;
		};
		let (Some(source_side), Some(target_side)) =
			(port_exit_side(nodes, source_id, &wire.source_port_id), port_exit_side(nodes, target_id, &wire.target_port_id))
		else {
			continue;
		};
		if source_side == target_side {
			same_side_wires += 1;
			continue;
		}
		if target_side != opposite(source_side) {
			for (this, side, other) in [(source_id, source_side, target_id), (target_id, target_side, source_id)] {
				let (first, second) = if goes_first(side) { (this, other) } else { (other, this) };
				note_order(&mut aligned, !side.is_horizontal(), first, second, true);
			}
			continue;
		}
		let (first, second) = if goes_first(source_side) { (source_id, target_id) } else { (target_id, source_id) };
		note_order(&mut aligned, !source_side.is_horizontal(), first, second, false);
		let (Some(source_anchor), Some(target_anchor)) =
			(port_anchor(nodes, source_id, &wire.source_port_id), port_anchor(nodes, target_id, &wire.target_port_id))
		else {
			continue;
		};
		let (source_box, target_box) = (node_aabb(source, 0.0), node_aabb(target, 0.0));
		let along_y = source_side.is_horizontal();
		let offset = if along_y {
			(source_anchor.y - source_box.y) - (target_anchor.y - target_box.y)
		} else {
			(source_anchor.x - source_box.x) - (target_anchor.x - target_box.x)
		};
		let key = format!("{}|{source_id}|{target_id}|{}", axis_name(along_y), number_to_string(math_round(offset)));
		if let Some(pair) = offsets.get_mut(&key) {
			pair.weight += 1.0;
		} else {
			offsets.insert(key, OffsetPair { offset, weight: 1.0, first: source_id.to_string(), second: target_id.to_string(), along_y });
		}
	}
	WireConstraints { aligned_pairs: aligned.into_values().collect(), offset_pairs: offsets.into_values().collect(), same_side_wires }
}

fn opposite(side: Side) -> Side {
	match side {
		Side::Left => Side::Right,
		Side::Right => Side::Left,
		Side::Top => Side::Bottom,
		Side::Bottom => Side::Top,
	}
}

/// A node whose port faces this way comes before whatever the port leads to.
fn goes_first(side: Side) -> bool {
	matches!(side, Side::Right | Side::Bottom)
}

fn axis_name(along_y: bool) -> &'static str {
	if along_y { "y" } else { "x" }
}

/// Saying the same thing again counts for more, and leaves it soft only if every saying of it was.
fn note_order(pairs: &mut JsMap<String, AlignedPair>, along_y: bool, first: &str, second: &str, soft: bool) {
	if first == second {
		return;
	}
	let key = format!("{}|{first}|{second}", axis_name(along_y));
	if let Some(pair) = pairs.get_mut(&key) {
		pair.weight += 1.0;
		pair.soft &= soft;
	} else {
		pairs.insert(key, AlignedPair { weight: 1.0, first: first.to_string(), second: second.to_string(), keeps_y: along_y, soft });
	}
}

/// Lays out these nodes as the inside of one block.
///
/// `all_nodes` and `wires` are the whole diagram's. Only wires with both ends among `nodes` shape the interior, though all
/// of them count towards how busy a side is.
pub fn lay_out_interior(nodes: &[&RNode], all_nodes: &[RNode], wires: &[RWire], options: &InteriorOptions, rules: &InteriorRules) -> Interior {
	let ids: JsSet<String> = nodes.iter().map(|node| node.id.clone()).collect();
	let local_wires: Vec<RWire> = wires
		.iter()
		.filter(|wire| ids.contains(&wire.source_node_id) && ids.contains(&wire.target_node_id) && wire.source_node_id != wire.target_node_id)
		.cloned()
		.collect();
	let mut constraints = wire_constraints(all_nodes, &local_wires, Some(&ids));
	if !rules.linked_pairs.is_empty() {
		let unlinked = |first: &str, second: &str| !rules.linked_pairs.contains(&ordered_pair(first, second));
		constraints.aligned_pairs.retain(|pair| unlinked(&pair.first, &pair.second));
		constraints.offset_pairs.retain(|pair| unlinked(&pair.first, &pair.second));
	}

	if options.tidy_lines && nodes.len() >= 3 && local_wires.is_empty() {
		let (xs, ys) = if options.widen_busy_gaps {
			let (xs, ys) = stack_on_dominant_side(nodes, wires, options.gap).unwrap_or_else(|| grid(nodes, options.gap));
			widen_busy_gaps(nodes, wires, xs, ys)
		} else {
			grid(nodes, options.gap)
		};
		return normalised(nodes, &xs, &ys);
	}

	let mut aligned_pairs = constraints.aligned_pairs;
	for pair in &rules.aligned_pairs {
		let known = aligned_pairs.iter().any(|known| {
			known.keeps_y == pair.keeps_y
				&& ((known.first == pair.first && known.second == pair.second) || (known.first == pair.second && known.second == pair.first))
		});
		if !known {
			aligned_pairs.push(pair.clone());
		}
	}
	let mut offset_pairs = constraints.offset_pairs;
	offset_pairs.extend_from_slice(&rules.offset_pairs);

	let id_list: Vec<&str> = ids.iter().map(String::as_str).collect();
	let ranks_x = ranks_along(&id_list, &aligned_pairs, false);
	let ranks_y = ranks_along(&id_list, &aligned_pairs, true);
	let xs = positions_along(nodes, &offset_pairs, &aligned_pairs, options.spacing, &ranks_x, false);
	let ys = positions_along(nodes, &offset_pairs, &aligned_pairs, options.spacing, &ranks_y, true);

	let (mut xs, mut ys) = pack_apart(nodes, &xs, &ys, &aligned_pairs, options.separation, options.gap, &rules.slots);
	if options.arrange_groups {
		(xs, ys) = push_past_earlier(nodes, xs, ys, options.separation == SeparationAxis::Y, options.gap, &rules.slots);
	}
	if options.tidy_lines && options.separation != SeparationAxis::Shorter {
		let line_positions = if options.separation == SeparationAxis::Y { LineAxis::X } else { LineAxis::Y };
		snap_lines(nodes, &mut xs, &mut ys, line_positions, options.gap);
	}
	if options.arrange_groups {
		(xs, ys) = arrange_panels(nodes, &local_wires, xs, ys);
		(xs, ys) = arrange_grid_lines(nodes, &local_wires, &rules.slots, xs, ys, options.gap);
	}
	if options.widen_busy_gaps {
		(xs, ys) = widen_busy_gaps(nodes, wires, xs, ys);
	}
	normalised(nodes, &xs, &ys)
}

/// [`lay_out_interior`] with only the rules that concern these nodes.
pub fn lay_out_interior_among(nodes: &[&RNode], all_nodes: &[RNode], wires: &[RWire], options: &InteriorOptions, rules: &InteriorRules) -> Interior {
	lay_out_interior(nodes, all_nodes, wires, options, &rules.among(nodes))
}

/// The form `InteriorRules::linked_pairs` holds a pair in.
fn ordered_pair(a: &str, b: &str) -> (String, String) {
	if a >= b { (b.to_string(), a.to_string()) } else { (a.to_string(), b.to_string()) }
}

fn known_position(positions: &Positions, id: &str) -> f64 {
	*positions.get(id).expect("no entry found for key")
}

fn smallest(values: impl IntoIterator<Item = f64>) -> f64 {
	values.into_iter().fold(f64::INFINITY, math_min)
}

/// Rows of as many nodes as there are rows, in the order given.
fn grid(nodes: &[&RNode], gap: f64) -> (Positions, Positions) {
	let mut xs = Positions::default();
	let mut ys = Positions::default();
	if nodes.is_empty() {
		return (xs, ys);
	}
	let columns = ((nodes.len() as f64).sqrt().ceil() as usize).max(1);
	let mut y = 0.0;
	for row in nodes.chunks(columns) {
		let mut x = 0.0;
		let mut row_height: f64 = 0.0;
		for node in row {
			let bounds = node_aabb(node, 0.0);
			xs.insert(node.id.clone(), x);
			ys.insert(node.id.clone(), y);
			row_height = math_max(row_height, bounds.height);
			x += gap + bounds.width;
		}
		y += gap + row_height;
	}
	(xs, ys)
}

/// How many of a node's ports on each side, in [`Side`]'s order, have a wire.
fn wired_ports_by_side(node: &RNode, wired: &JsSet<(&str, &str)>) -> [u32; 4] {
	let mut counts = [0; 4];
	for port in &node.ports {
		if wired.contains(&(node.id.as_str(), port.id.as_str())) {
			counts[port_exit_side_on(node, port) as usize] += 1;
		}
	}
	counts
}

fn wired_ports<'a>(wires: &'a [RWire]) -> JsSet<(&'a str, &'a str)> {
	let mut wired = JsSet::default();
	for wire in wires {
		wired.insert((wire.source_node_id.as_str(), wire.source_port_id.as_str()));
		wired.insert((wire.target_node_id.as_str(), wire.target_port_id.as_str()));
	}
	wired
}

/// If most of a block's wires leave from one side and there are plenty of them, a single line of nodes with that side
/// flush keeps them all reachable. In their current order along that side.
fn stack_on_dominant_side(nodes: &[&RNode], wires: &[RWire], gap: f64) -> Option<(Positions, Positions)> {
	let wired = wired_ports(wires);
	let mut totals = [0_u32; 4];
	for node in nodes {
		for (total, count) in totals.iter_mut().zip(wired_ports_by_side(node, &wired)) {
			*total += count;
		}
	}
	let total: u32 = totals.iter().sum();
	if total == 0 {
		return None;
	}
	let needed = f64::from(total) * DOMINANT_SIDE_SHARE;
	let side = totals.iter().position(|&count| needed <= f64::from(count))?;
	let dominant = totals[side];
	if dominant < MIN_PORTS_TO_STACK || (dominant as usize) < nodes.len() * 2 {
		return None;
	}
	let side_is_horizontal = side < 2;
	let mut sorted = nodes.to_vec();
	js_sort_by(&mut sorted, |right, left| {
		let (right, left) = (node_aabb(right, 0.0), node_aabb(left, 0.0));
		if side_is_horizontal { right.y < left.y } else { right.x < left.x }
	});
	let boxes: Vec<_> = sorted.iter().map(|node| node_aabb(node, 0.0)).collect();
	let widest = largest(boxes.iter().map(|bounds| bounds.width));
	let tallest = largest(boxes.iter().map(|bounds| bounds.height));
	let mut xs = Positions::default();
	let mut ys = Positions::default();
	let mut along = 0.0;
	for (node, bounds) in sorted.iter().zip(&boxes) {
		let (x, y) = match side {
			0 => (0.0, along),
			1 => (widest - bounds.width, along),
			2 => (along, 0.0),
			_ => (along, tallest - bounds.height),
		};
		xs.insert(node.id.clone(), x);
		ys.insert(node.id.clone(), y);
		along += gap + if side_is_horizontal { bounds.height } else { bounds.width };
	}
	Some((xs, ys))
}

/// Which positions [`snap_lines`] evens out.
#[derive(Clone, Copy, PartialEq)]
enum LineAxis {
	X,
	Y,
}

/// In order along one axis, each node close after another takes that one's position, unless that lands it on something.
fn snap_lines(nodes: &[&RNode], xs: &mut Positions, ys: &mut Positions, axis: LineAxis, gap: f64) {
	let sizes: JsMap<&str, (f64, f64)> = nodes
		.iter()
		.map(|node| {
			let bounds = node_aabb(node, 0.0);
			(node.id.as_str(), (bounds.width, bounds.height))
		})
		.collect();
	let mut order = nodes.to_vec();
	{
		let lines: &Positions = if axis == LineAxis::X { &*xs } else { &*ys };
		js_sort_by(&mut order, |right, left| known_position(lines, &right.id) < known_position(lines, &left.id));
	}
	let mut anchor = None;
	for node in order {
		let id = node.id.as_str();
		let position = known_position(if axis == LineAxis::X { &*xs } else { &*ys }, id);
		let Some(at) = anchor.filter(|at| position - at <= LINE_SNAP_DISTANCE) else {
			anchor = Some(position);
			continue;
		};
		if position == at {
			continue;
		}
		let lines = if axis == LineAxis::X { &mut *xs } else { &mut *ys };
		lines.insert(id.to_string(), at);
		let (width, height) = *sizes.get(id).expect("no entry found for key");
		let (x, y) = (known_position(xs, id), known_position(ys, id));
		let collides = nodes.iter().any(|other| {
			if other.id == id {
				return false;
			}
			let (other_width, other_height) = *sizes.get(other.id.as_str()).expect("no entry found for key");
			let (other_x, other_y) = (known_position(xs, &other.id), known_position(ys, &other.id));
			other_x < gap + (width + x) && x < gap + (other_width + other_x) && other_y < gap + (height + y) && y < gap + (other_height + other_y)
		});
		if collides {
			let lines = if axis == LineAxis::X { &mut *xs } else { &mut *ys };
			lines.insert(id.to_string(), position);
		}
	}
}

/// Solar panels go in rows: one for each set of panels wired together, if the sets match in size, or a square otherwise.
fn arrange_panels(nodes: &[&RNode], local_wires: &[RWire], xs: Positions, ys: Positions) -> (Positions, Positions) {
	let panels: Vec<&RNode> = nodes
		.iter()
		.copied()
		.filter(|node| node.data.component_id.as_deref().is_some_and(|id| capabilities_for_component(id).is_solar_panel))
		.collect();
	if panels.len() < MIN_PANELS_FOR_ROWS {
		return (xs, ys);
	}
	let x_span = largest(panels.iter().map(|node| known_position(&xs, &node.id))) - smallest(panels.iter().map(|node| known_position(&xs, &node.id)));
	let y_span = largest(panels.iter().map(|node| known_position(&ys, &node.id))) - smallest(panels.iter().map(|node| known_position(&ys, &node.id)));
	let longer = if x_span >= y_span { &xs } else { &ys };
	let mut sorted = panels.clone();
	js_sort_by(&mut sorted, |right, left| known_position(longer, &right.id) < known_position(longer, &left.id));

	let index: JsMap<&str, usize> = sorted.iter().enumerate().map(|(at, node)| (node.id.as_str(), at)).collect();
	let mut parents: Vec<usize> = (0..sorted.len()).collect();
	for wire in local_wires {
		let (Some(&source), Some(&target)) = (index.get(wire.source_node_id.as_str()), index.get(wire.target_node_id.as_str())) else {
			continue;
		};
		let source = find_root(&mut parents, source);
		let target = find_root(&mut parents, target);
		parents[source] = target;
	}
	let mut groups: JsMap<usize, Vec<&RNode>> = JsMap::default();
	for (at, node) in sorted.iter().enumerate() {
		groups.entry(find_root(&mut parents, at)).or_default().push(node);
	}
	let sizes: JsSet<usize> = groups.values().map(Vec::len).collect();
	let rows: Vec<Vec<&RNode>> = if groups.len() >= 2 && sizes.len() == 1 && sizes[0] > 1 {
		groups.into_values().collect()
	} else {
		sorted.chunks((sorted.len() as f64).sqrt().ceil() as usize).map(<[&RNode]>::to_vec).collect()
	};
	arrange_rows(nodes, &panels, &rows, xs, ys, PANEL_ROW_GAP)
}

fn find_root(parents: &mut [usize], mut node: usize) -> usize {
	loop {
		let parent = parents[node];
		if parent == node {
			return node;
		}
		parents[node] = parents[parent];
		node = parents[node];
	}
}

/// Long grid lines go in rows: split where the next member isn't wired to the last, or else in a snaking square.
fn arrange_grid_lines(
	nodes: &[&RNode],
	local_wires: &[RWire],
	slots: &JsMap<String, GridSlot>,
	mut xs: Positions,
	mut ys: Positions,
	gap: f64,
) -> (Positions, Positions) {
	let mut lines: JsMap<u32, Vec<(u32, &RNode)>> = JsMap::default();
	for node in nodes {
		if let Some(slot) = slots.get(&node.id) {
			lines.entry(slot.line).or_default().push((slot.order, node));
		}
	}
	for mut line in lines.into_values() {
		if line.len() < MIN_LINE_MEMBERS_FOR_ROWS {
			continue;
		}
		js_sort_by(&mut line, |right, left| right.0 < left.0);
		let members: Vec<&RNode> = line.into_iter().map(|(_, node)| node).collect();
		let mut rows: Vec<Vec<&RNode>> = vec![vec![members[0]]];
		for pair in members.windows(2) {
			let joined = local_wires.iter().any(|wire| {
				(wire.source_node_id == pair[0].id && wire.target_node_id == pair[1].id) || (wire.source_node_id == pair[1].id && wire.target_node_id == pair[0].id)
			});
			if joined {
				rows.last_mut().expect("rows start with one").push(pair[1]);
			} else {
				rows.push(vec![pair[1]]);
			}
		}
		if rows.len() <= 1 {
			let count = members.len();
			let row_count = ((count as f64).sqrt().floor() as usize).max(1);
			let row_length = count.div_ceil(row_count);
			rows = members
				.chunks(row_length)
				.enumerate()
				.map(|(row, chunk)| {
					let mut chunk = chunk.to_vec();
					if row % 2 == 1 {
						chunk.reverse();
					}
					chunk
				})
				.collect();
		}
		(xs, ys) = arrange_rows(nodes, &members, &rows, xs, ys, gap);
	}
	(xs, ys)
}

/// Turns nodes in a single line into rows, stacked across the line, each centred in the longest free stretch of it nearest
/// the middle. What's in the way across the line moves aside to make room. Nothing happens if the nodes aren't in a single
/// line or no stretch fits the longest row.
fn arrange_rows(all_nodes: &[&RNode], members: &[&RNode], rows: &[Vec<&RNode>], xs: Positions, ys: Positions, gap: f64) -> (Positions, Positions) {
	if rows.len() < 2 {
		return (xs, ys);
	}
	let member_x = || members.iter().map(|node| known_position(&xs, &node.id));
	let member_y = || members.iter().map(|node| known_position(&ys, &node.id));
	let main_is_x = largest(member_x()) - smallest(member_x()) >= largest(member_y()) - smallest(member_y());
	let main_size = |node: &RNode| size_on_axis(node, !main_is_x);
	let cross_size = |node: &RNode| size_on_axis(node, main_is_x);
	let (main_positions, cross_positions) = if main_is_x { (&xs, &ys) } else { (&ys, &xs) };

	let cross_min = smallest(members.iter().map(|node| known_position(cross_positions, &node.id)));
	let cross_max = largest(members.iter().map(|node| known_position(cross_positions, &node.id)));
	if cross_max - cross_min > smallest(members.iter().map(|node| cross_size(node))) * 0.5 {
		return (xs, ys);
	}
	let main_min = smallest(members.iter().map(|node| known_position(main_positions, &node.id)));
	let main_end = largest(members.iter().map(|node| known_position(main_positions, &node.id) + main_size(node)));
	let pitch = largest(members.iter().map(|node| cross_size(node))) + gap;
	let cross_end = largest(members.iter().map(|node| known_position(cross_positions, &node.id) + cross_size(node)));
	let others: Vec<&RNode> = all_nodes.iter().copied().filter(|node| !members.iter().any(|member| member.id == node.id)).collect();

	let row_contents = |row: &Vec<&RNode>| row.iter().fold(-0.0, |total, node| total + main_size(node));
	let longest_row = largest(rows.iter().map(|row| row_contents(row) + gap * (row.len() as f64 - 1.0)));

	let is_past_end = |node: &RNode| known_position(cross_positions, &node.id) >= cross_end;
	let is_before_start = |node: &RNode| cross_min >= known_position(cross_positions, &node.id) + cross_size(node);
	let mut blocked: Vec<(f64, f64)> = others
		.iter()
		.filter(|node| !is_before_start(node) && !is_past_end(node))
		.map(|node| {
			let at = known_position(main_positions, &node.id);
			(at - gap, at + main_size(node) + gap)
		})
		.collect();
	js_sort_by(&mut blocked, |right, left| right.0 < left.0);
	let mut free = Vec::new();
	let mut reached = main_min;
	for &(start, end) in &blocked {
		if reached < start {
			free.push((reached, math_min(start, main_end)));
		}
		reached = math_max(reached, end);
	}
	if reached < main_end {
		free.push((reached, main_end));
	}

	let middle = (main_min + main_end) * 0.5;
	let half_row = longest_row * 0.5;
	let mut centre: Option<f64> = None;
	for &(start, end) in &free {
		if end - start < longest_row {
			continue;
		}
		let candidate = math_min(math_max(middle, half_row + start), end - half_row);
		if centre.is_none_or(|best| (candidate - middle).abs() < (best - middle).abs()) {
			centre = Some(candidate);
		}
	}
	let Some(centre) = centre else {
		return (xs, ys);
	};

	let before_count = others.iter().filter(|node| is_before_start(node)).count();
	let past_count = others.iter().filter(|node| is_past_end(node)).count();
	let direction = if before_count > past_count { 1.0 } else { -1.0 };
	let moved: Vec<&RNode> = others.iter().copied().filter(|node| if direction < 0.0 { is_before_start(node) } else { is_past_end(node) }).collect();
	let shift = pitch * (rows.len() as f64 - 1.0) * direction;
	let row_step = pitch * direction;

	let (mut xs, mut ys) = (xs, ys);
	let (main_positions, cross_positions) = if main_is_x { (&mut xs, &mut ys) } else { (&mut ys, &mut xs) };
	for node in moved {
		*cross_positions.get_mut(&node.id).expect("no entry found for key") += shift;
	}
	for (index, row) in rows.iter().enumerate() {
		if row.is_empty() {
			continue;
		}
		let cross = row_step * index as f64 + cross_min;
		let mut at = centre + (row_contents(row) + gap * (row.len() as f64 - 1.0)) * -0.5;
		for node in row {
			*main_positions.get_mut(&node.id).expect("no entry found for key") = at;
			*cross_positions.get_mut(&node.id).expect("no entry found for key") = cross;
			at += main_size(node) + gap;
		}
	}
	(xs, ys)
}

/// Neighbours with a lot of wires between them get a gap to suit, by moving them and everything beyond apart. Horizontally,
/// then vertically.
pub fn widen_busy_gaps(nodes: &[&RNode], wires: &[RWire], mut xs: Positions, mut ys: Positions) -> (Positions, Positions) {
	if nodes.len() < 2 {
		return (xs, ys);
	}
	let wired = wired_ports(wires);
	let wire_counts: Vec<[u32; 4]> = nodes.iter().map(|node| wired_ports_by_side(node, &wired)).collect();
	let boxes: Vec<_> = nodes.iter().map(|node| node_aabb(node, 0.0)).collect();
	for along_y in [false, true] {
		let (main, cross) = if along_y { (&mut ys, &xs) } else { (&mut xs, &ys) };
		let id = |index: usize| nodes[index].id.as_str();
		let main_size = |index: usize| if along_y { boxes[index].height } else { boxes[index].width };
		let cross_size = |index: usize| if along_y { boxes[index].width } else { boxes[index].height };
		let (near, far) = if along_y { (Side::Top as usize, Side::Bottom as usize) } else { (Side::Left as usize, Side::Right as usize) };

		let mut order: Vec<usize> = (0..nodes.len()).collect();
		js_sort_by(&mut order, |&right, &left| known_position(main, id(right)) < known_position(main, id(left)));
		for &current in &order {
			let current_main = known_position(main, id(current));
			let current_cross = known_position(cross, id(current));
			let current_cross_end = cross_size(current) + current_cross;
			let mut needed: f64 = 0.0;
			for other in (0..nodes.len()).filter(|&other| other != current) {
				let other_cross = known_position(cross, id(other));
				let gap = current_main - (known_position(main, id(other)) + main_size(other));
				let shared = math_min(cross_size(other) + other_cross, current_cross_end) - math_max(other_cross, current_cross);
				if gap < -0.5 || shared <= 0.0 {
					continue;
				}
				let wires_between = wire_counts[current][near] + wire_counts[other][far];
				if wires_between < MIN_WIRES_TO_WIDEN {
					continue;
				}
				let wanted = math_min(f64::from(wires_between) * WIDENED_GAP_PER_WIRE + WIDENED_GAP_BASE, WIDENED_GAP_MAX);
				needed = math_max(needed, wanted - gap);
			}
			if needed <= 0.0 {
				continue;
			}
			let beyond: Vec<usize> = (0..nodes.len()).filter(|&index| known_position(main, id(index)) >= current_main + -0.5).collect();
			for index in beyond {
				if let Some(position) = main.get_mut(id(index)) {
					*position += needed;
				}
			}
		}
	}
	(xs, ys)
}

/// The final positions, moved so that the nodes' box starts at the origin. A node without a position counts as at the origin
/// before that.
pub fn normalised(nodes: &[&RNode], xs: &Positions, ys: &Positions) -> Interior {
	let mut positions: JsMap<String, Point> = JsMap::default();
	let (mut min_x, mut min_y) = (f64::INFINITY, f64::INFINITY);
	let (mut max_x, mut max_y) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
	for node in nodes {
		let (x, y) = (position_or_zero(xs, &node.id), position_or_zero(ys, &node.id));
		let bounds = node_aabb(node, 0.0);
		positions.insert(node.id.clone(), Point { x, y });
		min_x = math_min(min_x, x);
		min_y = math_min(min_y, y);
		max_x = math_max(max_x, x + bounds.width);
		max_y = math_max(max_y, y + bounds.height);
	}
	if positions.is_empty() {
		return Interior::default();
	}
	for position in positions.values_mut() {
		position.x -= min_x;
		position.y -= min_y;
	}
	Interior { positions, width: max_x - min_x, height: max_y - min_y }
}

/// A wire from a fuse box's bottom to an inline fuse.
pub struct FuseFeed<'a> {
	pub feed_node: &'a str,
	pub feed_port: &'a str,
	pub fuse_node: &'a str,
	pub fuse_port: &'a str,
}

fn node_is(nodes: &[RNode], id: &str, test: impl Fn(&Capabilities) -> bool) -> bool {
	find_node(nodes, id).and_then(|node| node.data.component_id.as_deref().filter(|kind| !kind.is_empty()).or(node.node_type.as_deref())).is_some_and(|kind| test(&capabilities_for_component(kind)))
}

/// The wires that leave the bottom of a fuse box for a fuse that isn't one itself.
pub fn fuse_feeds<'a>(nodes: &[RNode], wires: &'a [RWire]) -> Vec<FuseFeed<'a>> {
	let leaves_fuse_box_bottom = |node: &str, port: &str| node_is(nodes, node, |capabilities| capabilities.is_fuse_box) && port_exit_side(nodes, node, port) == Some(Side::Bottom);
	let is_lone_fuse = |node: &str| node_is(nodes, node, |capabilities| capabilities.is_dc_fuse_or_breaker && !capabilities.is_fuse_box);
	wires
		.iter()
		.filter_map(|wire| {
			let (source, source_port) = (wire.source_node_id.as_str(), wire.source_port_id.as_str());
			let (target, target_port) = (wire.target_node_id.as_str(), wire.target_port_id.as_str());
			if leaves_fuse_box_bottom(source, source_port) && is_lone_fuse(target) {
				Some(FuseFeed { feed_node: source, feed_port: source_port, fuse_node: target, fuse_port: target_port })
			} else if leaves_fuse_box_bottom(target, target_port) && is_lone_fuse(source) {
				Some(FuseFeed { feed_node: target, feed_port: target_port, fuse_node: source, fuse_port: source_port })
			} else {
				None
			}
		})
		.collect()
}

fn splits_positions(interior: &Interior) -> (Positions, Positions) {
	(interior.positions.iter().map(|(id, position)| (id.clone(), position.x)).collect(), interior.positions.iter().map(|(id, position)| (id.clone(), position.y)).collect())
}

fn member_by_id<'a>(members: &[&'a RNode], id: &str) -> Option<&'a RNode> {
	members.iter().copied().find(|node| node.id == id)
}

/// How far below a fuse box its fuse starts, and how far a neighbour pushes the fuse further down.
const FUSE_DROP: f64 = 40.0;
const FUSE_CLEARANCE: f64 = 20.0;
/// How much lower a fuse can go to keep its wire's run clear of what's beside it.
const FUSE_MAX_EXTRA_DROP: f64 = 100.0;
const FUSE_LANE_START: f64 = 35.0;
const FUSE_LANE_END: f64 = 60.0;
const FUSE_LANE_MARGIN: f64 = 5.0;
const FUSE_LANE_GRID: f64 = 5.0;

/// Where a fuse hanging from a box at `top` can go: below whatever of the zone it would overlap, then further down until the
/// run of its wire leaving to the right misses what's there. If that goes too far, right below the overlaps it is.
fn clear_drop_for_fuse(fuse: &RNode, feed: &RNode, x: f64, mut top: f64, members: &[&RNode], xs: &Positions, ys: &Positions) -> f64 {
	let size = node_aabb(fuse, 0.0);
	let right = size.width + x;
	let others = || members.iter().copied().filter(|node| node.id != fuse.id && node.id != feed.id);
	'overlaps: loop {
		let bottom = (size.height + top) + FUSE_CLEARANCE;
		for other in others() {
			let bounds = node_aabb(other, 0.0);
			let (other_x, other_y) = (known_position(xs, &other.id), known_position(ys, &other.id));
			if other_x < right + FUSE_CLEARANCE && (other_x + bounds.width) + FUSE_CLEARANCE > x && bottom > other_y && (other_y + bounds.height) + FUSE_CLEARANCE > top {
				top = (other_y + bounds.height) + FUSE_CLEARANCE;
				continue 'overlaps;
			}
		}
		break;
	}
	let limit = top + FUSE_MAX_EXTRA_DROP;
	if !(top < limit) {
		return top;
	}
	let mut y = top;
	loop {
		let bottom = size.height + y;
		let (lane_start, lane_end) = (bottom + FUSE_LANE_START, bottom + FUSE_LANE_END);
		let in_lane = others().find(|other| {
			let other_y = known_position(ys, &other.id);
			known_position(xs, &other.id) >= right && other_y + -FUSE_LANE_MARGIN < lane_end && (other_y + node_aabb(other, 0.0).height) + FUSE_LANE_MARGIN > lane_start
		});
		let Some(other) = in_lane else {
			break;
		};
		let other_bottom = known_position(ys, &other.id) + node_aabb(other, 0.0).height;
		let clear = (((other_bottom + FUSE_LANE_MARGIN) - size.height) + -FUSE_LANE_START) / FUSE_LANE_GRID;
		y = math_max(y + FUSE_LANE_MARGIN, clear.ceil() * FUSE_LANE_GRID);
		if !(y < limit) {
			break;
		}
	}
	if y > limit { top } else { y }
}

/// Fuses fed from the bottom of a fuse box in the same zone hang below the port that feeds them.
pub fn hang_fuses_below_feeds(interior: Interior, members: &[&RNode], nodes: &[RNode], wires: &[RWire]) -> Interior {
	let (mut xs, mut ys) = splits_positions(&interior);
	let mut moved = false;
	for feed in fuse_feeds(nodes, wires) {
		let (Some(feed_node), Some(fuse)) = (member_by_id(members, feed.feed_node), member_by_id(members, feed.fuse_node)) else {
			continue;
		};
		let (Some(feed_anchor), Some(fuse_anchor)) = (port_anchor(nodes, feed.feed_node, feed.feed_port), port_anchor(nodes, feed.fuse_node, feed.fuse_port)) else {
			continue;
		};
		let (feed_bounds, fuse_bounds) = (node_aabb(feed_node, 0.0), node_aabb(fuse, 0.0));
		let x = ((feed_anchor.x - feed_bounds.x) + known_position(&xs, &feed_node.id)) - (fuse_anchor.x - fuse_bounds.x);
		let top = (feed_bounds.height + known_position(&ys, &feed_node.id)) + FUSE_DROP;
		let y = clear_drop_for_fuse(fuse, feed_node, x, top, members, &xs, &ys);
		xs.insert(fuse.id.clone(), x);
		ys.insert(fuse.id.clone(), y);
		moved = true;
	}
	if moved { normalised(members, &xs, &ys) } else { interior }
}

/// What a node wires only to, on that node's left side.
#[derive(Clone)]
struct FeederOf<'a> {
	node: &'a RNode,
	far_node: &'a RNode,
	/// The highest of the far ends it wires to.
	anchor_y: f64,
}

fn feeder_of<'a>(node: &'a RNode, members: &[&'a RNode], nodes: &[RNode], wires: &[RWire]) -> Option<FeederOf<'a>> {
	let far_ends: Vec<(&str, &str)> = wires
		.iter()
		.filter(|wire| (wire.source_node_id == node.id) != (wire.target_node_id == node.id))
		.map(|wire| if wire.source_node_id == node.id { (wire.target_node_id.as_str(), wire.target_port_id.as_str()) } else { (wire.source_node_id.as_str(), wire.source_port_id.as_str()) })
		.collect();
	let (far_id, _) = *far_ends.first()?;
	if far_ends.iter().any(|(id, _)| *id != far_id) {
		return None;
	}
	let far_node = member_by_id(members, far_id)?;
	let on_left = far_ends.iter().all(|(_, port_id)| far_node.ports.iter().find(|port| port.id == *port_id).is_some_and(|port| port.side.as_deref() == Some("left")));
	if !on_left {
		return None;
	}
	let anchor_y = far_ends.iter().filter_map(|(id, port)| port_anchor(nodes, id, port)).fold(f64::INFINITY, |lowest, anchor| math_min(lowest, anchor.y));
	Some(FeederOf { node, far_node, anchor_y })
}

/// Nodes in the AC zone that feed the left side of just one other go in a column to its left, top to bottom as their ports
/// are, clear of anything else.
pub fn line_up_left_of_far_nodes(interior: Interior, members: &[&RNode], nodes: &[RNode], wires: &[RWire], options: &InteriorOptions) -> Interior {
	let mut feeders: Vec<FeederOf> = members.iter().filter_map(|node| feeder_of(node, members, nodes, wires)).collect();
	if feeders.is_empty() {
		return interior;
	}
	js_sort_by(&mut feeders, |right, left| match right.far_node.id.cmp(&left.far_node.id) {
		Ordering::Less => true,
		Ordering::Greater => false,
		Ordering::Equal => right.anchor_y < left.anchor_y,
	});
	let mut waiting: JsSet<&str> = feeders.iter().map(|feeder| feeder.node.id.as_str()).collect();
	let (mut xs, mut ys) = splits_positions(&interior);
	let mut next_top: JsMap<&str, f64> = JsMap::default();
	let gap = options.gap;
	for feeder in &feeders {
		let node_id = feeder.node.id.as_str();
		let bounds = node_aabb(feeder.node, 0.0);
		let top = math_max(known_position(&ys, node_id), next_top.get(feeder.far_node.id.as_str()).copied().unwrap_or(f64::NEG_INFINITY));
		let bottom = gap + (bounds.height + top);
		let mut right = known_position(&xs, &feeder.far_node.id) - options.spacing;
		let left = 'search: loop {
			let left = right - bounds.width;
			let reach = gap + (bounds.width + left);
			for other in members {
				if other.id == node_id || waiting.contains(other.id.as_str()) {
					continue;
				}
				let other_bounds = node_aabb(other, 0.0);
				let (other_x, other_y) = (known_position(&xs, &other.id), known_position(&ys, &other.id));
				if other_x < reach && gap + (other_bounds.width + other_x) > left && other_y < bottom && gap + (other_bounds.height + other_y) > top {
					right = other_x - gap;
					continue 'search;
				}
			}
			break left;
		};
		xs.insert(node_id.to_string(), left);
		ys.insert(node_id.to_string(), top);
		next_top.insert(feeder.far_node.id.as_str(), bottom);
		waiting.shift_remove(node_id);
	}
	normalised(members, &xs, &ys)
}
