//! Areas, laid out as diagrams of their own, and what layout needs for its zones: turning nodes to suit their wires, standing
//! an assembly in as one node, narrowing interior rules to a set of nodes, and working out a zone's rules from its wiring.

use serde_json::Value;

use crate::capabilities::{Capabilities, capabilities_for_component};
use crate::diagram::{Diagram, DiagramNode, PortRole};
use crate::jsinterop::{math_max, math_min, value_is_truthy};
use crate::layout::assemblies::CollapsedDiagram;
use crate::layout::interior::{Interior, InteriorOptions, lay_out_interior};
use crate::layout::{LayoutOptions, ZoneBand, ZoneFlow, ZoneSpecArg, ZoneTemplate, built_in_zone_templates, lay_out};
use crate::layout::classify::is_power_type;
use crate::layout::pack::{AlignedPair, GridSlot, SeparationAxis};
use crate::layout::template_grid::grid_cell;
use crate::routing::bundle_model::RoutingDiagram;
use crate::routing::geometry::{Aabb, Point, Side, find_node, node_aabb, node_rotation, port_anchor, port_canvas_position, port_exit_side, port_exit_side_on, snap_to_grid};
use crate::routing::js_collections::{JsMap, JsSet, js_sort_by};
use crate::routing::model::{JsNumber, RNode, RNodeData, RPort, RPortLocal, RWire};
use crate::routing::zone_keepouts::is_zone;
use crate::simulation::classify::is_decoration;

/// A rectangle node the user drew to group others.
#[derive(Clone, Debug, PartialEq)]
pub struct Area {
	/// The area this one is inside.
	pub parent: Option<usize>,
	pub rect: Aabb,
	pub id: String,
	pub label: String,
	pub fill: String,
	pub stroke: String,
	pub members: Vec<String>,
	pub children: Vec<usize>,
}

/// An area drawn inside another, relative to the inside of the block that holds it.
#[derive(Clone, Debug, PartialEq)]
pub struct NestedArea {
	pub area: usize,
	pub x: f64,
	pub y: f64,
	pub width: f64,
	pub height: f64,
}

/// How an area's inside was laid out.
#[derive(Clone, Debug, Default)]
pub struct AreaInterior {
	/// Where each member sits, from the area's top left.
	pub member_offsets: JsMap<String, Point>,
	pub width: f64,
	pub height: f64,
	pub nested_areas: Vec<NestedArea>,
}

/// A node standing for an area, which follows the area's box.
#[derive(Clone, Debug, PartialEq)]
pub struct AreaMember {
	pub node_id: String,
	pub area: usize,
}

/// All a diagram's areas.
#[derive(Clone, Debug, Default)]
pub struct AreaLayout {
	/// The insides of the top-level areas that have enough in them to get a layout of their own.
	pub interiors: JsMap<usize, AreaInterior>,
	/// How those layouts turned nodes.
	pub rotations: JsMap<String, f64>,
	/// Every node those layouts placed.
	pub interior_nodes: JsSet<String>,
	pub areas: Vec<Area>,
	/// The areas no other is inside.
	pub roots: Vec<usize>,
	/// For each root, everything inside it, however deep.
	pub root_members: Vec<Vec<String>>,
	pub members: Vec<AreaMember>,
}

/// Labels of the areas layout draws for itself, from before those were marked `autoZone`.
const AUTO_ZONE_LABELS: [&str; 9] = ["Solar System", "Alternator Charging", "Shore Power", "Distribution", "Battery", "DC System", "AC System", "Monitoring", "Chassis"];

/// An area with this few members and no others inside isn't worth laying out by itself.
const MIN_MEMBERS_FOR_OWN_LAYOUT: usize = 9;
/// How deep areas inside areas get laid out by themselves.
const MAX_AREA_DEPTH: u32 = 2;

/// The areas layout drew on an earlier run, which it replaces.
pub fn auto_zone_areas(nodes: &[DiagramNode]) -> JsSet<String> {
	nodes
		.iter()
		.filter(|node| {
			node.node_type.as_deref() == Some("area")
				&& (node.data.extra.get("autoZone").is_some_and(value_is_truthy) || node.data.label.as_deref().is_some_and(|label| AUTO_ZONE_LABELS.contains(&label)))
		})
		.map(|node| node.id.clone())
		.collect()
}

fn centre_of(rect: &Aabb) -> Point {
	Point { x: rect.x + rect.width * 0.5, y: rect.y + rect.height * 0.5 }
}

/// The smallest of these areas with this point inside, the first of equals. `except` leaves one out.
fn smallest_area_around(rects: &[(usize, Aabb)], point: Point, except: Option<usize>) -> Option<usize> {
	let mut best: Option<(usize, f64)> = None;
	for (index, rect) in rects {
		let inside = point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
		if except == Some(*index) || !inside {
			continue;
		}
		let size = rect.width * rect.height;
		if best.is_none_or(|(_, smallest)| size < smallest) {
			best = Some((*index, size));
		}
	}
	best.map(|(index, _)| index)
}

/// Each area's members, then those of the areas inside it.
fn collect_members(areas: &[Area], area: usize, members: &mut Vec<String>, depth: usize) {
	members.extend_from_slice(&areas[area].members);
	if areas.len() < depth {
		return;
	}
	for &child in &areas[area].children {
		collect_members(areas, child, members, depth + 1);
	}
}

/// The areas inside this one, parents first.
fn collect_descendants(areas: &[Area], area: usize, descendants: &mut Vec<usize>, depth: usize) {
	if areas.len() < depth {
		return;
	}
	for &child in &areas[area].children {
		descendants.push(child);
		collect_descendants(areas, child, descendants, depth + 1);
	}
}

/// The areas the user drew, nested by which contains whose centre, keeping only those with something in them, directly or
/// further in.
fn drawn_areas(diagram: &Diagram, routing: &RoutingDiagram, collapsed: &CollapsedDiagram) -> AreaLayout {
	let auto_zones = auto_zone_areas(&diagram.nodes);
	let candidates: Vec<(&DiagramNode, Aabb)> = diagram
		.nodes
		.iter()
		.filter(|node| node.node_type.as_deref() == Some("area") && !auto_zones.contains(&node.id))
		.filter_map(|node| {
			let routing_node = find_node(&routing.nodes, &node.id).filter(|routing_node| is_zone(routing_node))?;
			Some((node, node_aabb(routing_node, 0.0)))
		})
		.collect();
	if candidates.is_empty() {
		return AreaLayout::default();
	}
	let rects: Vec<(usize, Aabb)> = candidates.iter().enumerate().map(|(index, (_, rect))| (index, *rect)).collect();
	let parents: Vec<Option<usize>> = rects
		.iter()
		.map(|(index, rect)| {
			let larger: Vec<(usize, Aabb)> = rects.iter().filter(|(_, other)| other.width * other.height > rect.width * rect.height).copied().collect();
			smallest_area_around(&larger, centre_of(rect), Some(*index))
		})
		.collect();

	let boxes = with_assemblies_as_boxes(&routing.nodes, collapsed);
	let mut members: Vec<Vec<String>> = vec![Vec::new(); candidates.len()];
	for node in &collapsed.nodes {
		if is_decoration(node) || node.data.extra.get("locked").is_some_and(value_is_truthy) {
			continue;
		}
		let Some(routing_node) = find_node(&boxes, &node.id) else {
			continue;
		};
		if let Some(area) = smallest_area_around(&rects, centre_of(&node_aabb(routing_node, 0.0)), None) {
			members[area].push(node.id.clone());
		}
	}

	// An area stays if it has members or anything inside it does. The count only guards against parents going in a circle,
	// which containment by strictly larger areas can't make.
	let mut kept = vec![false; candidates.len()];
	for start in 0..candidates.len() {
		if members[start].is_empty() {
			continue;
		}
		let mut area = start;
		for _ in 0..=candidates.len() {
			if kept[area] {
				break;
			}
			kept[area] = true;
			match parents[area] {
				Some(parent) => area = parent,
				None => break,
			}
		}
	}
	let mut next_index = 0;
	let new_index: Vec<Option<usize>> = kept
		.iter()
		.map(|&kept| {
			kept.then(|| {
				next_index += 1;
				next_index - 1
			})
		})
		.collect();

	let mut layout = AreaLayout::default();
	for (index, (node, rect)) in candidates.iter().enumerate() {
		if !kept[index] {
			continue;
		}
		layout.areas.push(Area {
			parent: parents[index].and_then(|parent| new_index[parent]),
			rect: *rect,
			id: node.id.clone(),
			label: node.data.label.clone().unwrap_or_default(),
			fill: string_setting(node, "fillColor", "#dbeafe"),
			stroke: string_setting(node, "strokeColor", "#3b82f6"),
			members: members[index].clone(),
			children: Vec::new(),
		});
	}
	for index in 0..layout.areas.len() {
		if let Some(parent) = layout.areas[index].parent {
			layout.areas[parent].children.push(index);
		}
	}
	layout.roots = (0..layout.areas.len()).filter(|&index| layout.areas[index].parent.is_none()).collect();
	layout.root_members = layout
		.roots
		.iter()
		.map(|&root| {
			let mut members = Vec::new();
			collect_members(&layout.areas, root, &mut members, 0);
			members
		})
		.collect();

	let kept_rects: Vec<(usize, Aabb)> = layout.areas.iter().enumerate().map(|(index, area)| (index, area.rect)).collect();
	for node in diagram.nodes.iter().filter(|node| node.node_type.as_deref() == Some("text")) {
		let Some(routing_node) = find_node(&routing.nodes, &node.id) else {
			continue;
		};
		if let Some(area) = smallest_area_around(&kept_rects, centre_of(&node_aabb(routing_node, 0.0)), None) {
			layout.members.push(AreaMember { node_id: node.id.clone(), area });
		}
	}
	layout
}

fn string_setting(node: &DiagramNode, key: &str, fallback: &str) -> String {
	node.data.extra.get(key).and_then(Value::as_str).filter(|value| !value.is_empty()).unwrap_or(fallback).to_string()
}

/// The part of the diagram inside one top-level area: its members with their assemblies, and the areas inside it.
fn area_subdiagram(diagram: &Diagram, routing: &RoutingDiagram, ids: &JsSet<String>, area_ids: &JsSet<String>) -> (Diagram, RoutingDiagram) {
	let wanted = |id: &str| ids.contains(id) || area_ids.contains(id);
	let sub_diagram = Diagram {
		nodes: diagram.nodes.iter().filter(|node| wanted(&node.id)).cloned().collect(),
		wires: diagram.wires.iter().filter(|wire| ids.contains(&wire.source_node_id) && ids.contains(&wire.target_node_id)).cloned().collect(),
	};
	let sub_routing = RoutingDiagram {
		nodes: routing.nodes.iter().filter(|node| wanted(&node.id)).cloned().collect(),
		wires: routing.wires.iter().filter(|wire| ids.contains(&wire.source_node_id) && ids.contains(&wire.target_node_id)).cloned().collect(),
	};
	(sub_diagram, sub_routing)
}

/// Lays out what's inside one top-level area as a diagram of its own, which gives the area its size and where each member
/// and nested area sits in it.
fn lay_out_area(layout: &mut AreaLayout, root: usize, position: usize, diagram: &Diagram, routing: &RoutingDiagram, collapsed: &CollapsedDiagram, depth: u32) {
	let members = layout.root_members[position].clone();
	let mut ids: JsSet<String> = JsSet::default();
	for id in &members {
		match collapsed.assemblies.get(id) {
			Some(assembly) => ids.extend(assembly.iter().cloned()),
			None => {
				ids.insert(id.clone());
			}
		}
	}
	let mut descendants = Vec::new();
	collect_descendants(&layout.areas, root, &mut descendants, 0);
	let area_ids: JsSet<String> = descendants.iter().map(|&area| layout.areas[area].id.clone()).collect();

	let (sub_diagram, sub_routing) = area_subdiagram(diagram, routing, &ids, &area_ids);
	let outcome = lay_out(&sub_diagram, &sub_routing, &LayoutOptions::default(), depth + 1);
	let (nodes, rotations) = if outcome.did_layout {
		(with_positions(&apply_rotations(&sub_routing.nodes, &outcome.rotations), &outcome.positions), outcome.rotations.clone())
	} else {
		(sub_routing.nodes.clone(), JsMap::default())
	};

	let mut nested: Vec<(usize, Aabb)> = Vec::new();
	for &area in &descendants {
		let area_id = &layout.areas[area].id;
		match outcome.zones.iter().find(|zone| zone.area_id.as_ref() == Some(area_id)) {
			Some(zone) => nested.push((area, zone.rect)),
			None if !outcome.did_layout => nested.push((area, layout.areas[area].rect)),
			None => {}
		}
	}
	let member_rects: Vec<(String, Aabb)> =
		with_assemblies_as_boxes(&nodes, collapsed).iter().filter(|node| members.contains(&node.id)).map(|node| (node.id.clone(), node_aabb(node, 0.0))).collect();

	let all_rects = || member_rects.iter().map(|(_, rect)| rect).chain(nested.iter().map(|(_, rect)| rect));
	let min_x = all_rects().fold(f64::INFINITY, |min, rect| math_min(min, rect.x));
	let min_y = all_rects().fold(f64::INFINITY, |min, rect| math_min(min, rect.y));
	let max_x = all_rects().fold(f64::NEG_INFINITY, |max, rect| math_max(max, rect.x + rect.width));
	let max_y = all_rects().fold(f64::NEG_INFINITY, |max, rect| math_max(max, rect.y + rect.height));
	let origin = if min_x.is_finite() && min_y.is_finite() { Point { x: snap_to_grid(min_x), y: snap_to_grid(min_y) } } else { Point { x: 0.0, y: 0.0 } };

	let member_offsets = member_rects.iter().map(|(id, rect)| (id.clone(), Point { x: rect.x - origin.x, y: rect.y - origin.y })).collect();
	let nested_areas = nested.iter().map(|(area, rect)| NestedArea { area: *area, x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height }).collect();
	let width = if max_x.is_finite() { max_x - origin.x } else { 0.0 };
	let height = if max_y.is_finite() { max_y - origin.y } else { 0.0 };
	layout.interiors.insert(root, AreaInterior { member_offsets, width, height, nested_areas });
	for (id, rotation) in rotations {
		layout.rotations.insert(id, rotation);
	}
	layout.interior_nodes.extend(ids);
}

/// The diagram's areas, with the insides of the big ones already laid out. Deep inside other areas, there are no areas.
pub fn lay_out_areas(diagram: &Diagram, routing: &RoutingDiagram, collapsed: &CollapsedDiagram, depth: u32) -> AreaLayout {
	if depth > MAX_AREA_DEPTH {
		return AreaLayout::default();
	}
	let mut layout = drawn_areas(diagram, routing, collapsed);
	for (position, root) in layout.roots.clone().into_iter().enumerate() {
		let area = &layout.areas[root];
		if !area.children.is_empty() || area.members.len() >= MIN_MEMBERS_FOR_OWN_LAYOUT {
			lay_out_area(&mut layout, root, position, diagram, routing, collapsed, depth);
		}
	}
	layout
}

/// What zone options say, as a template. Without a fill and a stroke it takes both from the built-in zones, in turn. Columns
/// suit the bands at either side, and rows the rest.
pub fn zone_templates(options: &[ZoneSpecArg]) -> Vec<ZoneTemplate> {
	if options.is_empty() {
		return built_in_zone_templates();
	}
	let palette = built_in_zone_templates();
	options
		.iter()
		.enumerate()
		.map(|(index, option)| {
			let (fill, stroke) = match (&option.fill, &option.stroke) {
				(Some(fill), Some(stroke)) => (fill.clone(), stroke.clone()),
				_ => {
					let colours = &palette[index % palette.len()];
					(colours.fill.clone(), colours.stroke.clone())
				}
			};
			let band = option.band.as_deref().map_or(ZoneBand::Consumption, ZoneBand::from_name);
			let flow = option.flow.as_deref().and_then(ZoneFlow::parse).unwrap_or(if matches!(band, ZoneBand::Sources | ZoneBand::Storage) { ZoneFlow::Column } else { ZoneFlow::Row });
			ZoneTemplate { id: option.id.clone(), label: option.label.clone(), fill, stroke, absorbs: option.absorbs.clone(), flow, catch_all: option.catch_all, band }
		})
		.collect()
}

/// Lays out a zone's members for itself, as a block will hold them.
pub fn zone_interior(zone: &str, band: ZoneBand, member_ids: &[String], nodes: &[RNode], wires: &[RWire], roots: &JsSet<String>, sideways: bool) -> Interior {
	let members: Vec<&RNode> = member_ids.iter().filter_map(|id| find_node(nodes, id)).collect();
	let rules = zone_interior_rules(&ZoneScope { zone, nodes: &members, all_nodes: nodes, wires, roots, band, template: false });
	let options = InteriorOptions {
		spacing: 120.0,
		gap: 50.0,
		separation: if sideways { SeparationAxis::Y } else { SeparationAxis::X },
		arrange_groups: true,
		tidy_lines: true,
		widen_busy_gaps: true,
	};
	lay_out_interior(&members, nodes, wires, &options, &rules)
}

/// The template a zone is drawn with: its own, one that absorbs it, then for `inverter-distribution` whatever
/// `distribution` would use, then the catch-all, then `dc-loads`, and at last the final template.
pub fn find_zone_template<'a>(zone: &str, templates: &'a [ZoneTemplate]) -> Option<&'a ZoneTemplate> {
	let matching = |zone: &str| {
		templates.iter().find(|template| template.id == zone).or_else(|| templates.iter().find(|template| template.absorbs.iter().any(|absorbed| absorbed == zone)))
	};
	matching(zone)
		.or_else(|| if zone == "inverter-distribution" { matching("distribution") } else { None })
		.or_else(|| templates.iter().find(|template| template.catch_all))
		.or_else(|| templates.iter().find(|template| template.id == crate::layout::FALLBACK_ZONE))
		.or_else(|| templates.last())
}

/// `((rotation % 360) + 360) % 360`, so a node's rotation can be compared with a quarter turn.
pub fn normalized_rotation(node: &RNode) -> f64 {
	(node_rotation(node) % 360.0 + 360.0) % 360.0
}

/// The node, turned.
fn with_rotation(node: &RNode, rotation: f64) -> RNode {
	let mut turned = node.clone();
	turned.data.rotation = Some(rotation);
	turned
}

/// Each node turned as `rotations` says, and the rest as they were.
pub fn with_positions(nodes: &[RNode], positions: &JsMap<String, Point>) -> Vec<RNode> {
	nodes
		.iter()
		.map(|node| {
			let mut node = node.clone();
			if let Some(position) = positions.get(&node.id) {
				node.x = JsNumber { value: position.x, is_finite: position.x.is_finite() };
				node.y = JsNumber { value: position.y, is_finite: position.y.is_finite() };
			}
			node
		})
		.collect()
}

pub fn apply_rotations(nodes: &[RNode], rotations: &JsMap<String, f64>) -> Vec<RNode> {
	nodes.iter().map(|node| rotations.get(&node.id).map_or_else(|| node.clone(), |&rotation| with_rotation(node, rotation))).collect()
}

/// The rotations that would change something. A node that isn't there can't.
pub fn changed_rotations(nodes: &[RNode], rotations: &JsMap<String, f64>) -> JsMap<String, f64> {
	let mut changed = JsMap::default();
	for (id, &rotation) in rotations {
		if find_node(nodes, id).is_some_and(|node| rotation != normalized_rotation(node)) {
			changed.insert(id.clone(), rotation);
		}
	}
	changed
}

/// Ports of a node, and the sides they'd do well to leave from.
#[derive(Clone, Debug, PartialEq)]
pub struct SideRequirement {
	pub ports: Vec<String>,
	pub sides: Vec<Side>,
}

/// The quarter turn meeting the most requirements. The node's own rotation wins a tie, and otherwise the lowest turn.
pub fn best_rotation(node: &RNode, requirements: &[SideRequirement]) -> f64 {
	let current = normalized_rotation(node);
	let mut best = current;
	let mut best_met = None;
	for rotation in [0.0, 90.0, 180.0, 270.0] {
		let turned = with_rotation(node, rotation);
		let met = requirements
			.iter()
			.filter(|requirement| {
				requirement.ports.iter().all(|id| turned.port(id).is_some_and(|port| requirement.sides.contains(&port_exit_side_on(&turned, port))))
			})
			.count();
		if best_met.is_none_or(|most| met > most || (met == most && rotation == current)) {
			best_met = Some(met);
			best = rotation;
		}
	}
	best
}

/// Which ports of a node to orient.
#[derive(Clone, Debug, PartialEq)]
pub enum OrientationPorts {
	/// Current comes in one way and out the other, so wires can be followed through the node.
	Through { input: Vec<String>, output: Vec<String> },
	/// One set of ports, facing whatever they're wired to.
	Facing(Vec<String>),
}

/// A node layout would like to turn.
#[derive(Clone, Debug, PartialEq)]
pub struct OrientationPlan {
	pub node_id: String,
	pub ports: OrientationPorts,
}

fn opposite(side: Side) -> Side {
	match side {
		Side::Left => Side::Right,
		Side::Right => Side::Left,
		Side::Top => Side::Bottom,
		Side::Bottom => Side::Top,
	}
}

/// The side something at this offset is on. A tie is horizontal.
fn side_towards(dx: f64, dy: f64) -> Side {
	if dx.abs() >= dy.abs() {
		if dx >= 0.0 { Side::Right } else { Side::Left }
	} else if dy >= 0.0 {
		Side::Bottom
	} else {
		Side::Top
	}
}

/// What these ports of this node are wired to. Each wire is seen once, from its source if it qualifies there.
fn far_ends<'a>(node_id: &str, ports: &[String], wires: &'a [RWire]) -> Vec<(&'a str, &'a str)> {
	let mut ends = Vec::new();
	for wire in wires {
		if wire.source_node_id == node_id && ports.contains(&wire.source_port_id) {
			ends.push((wire.target_node_id.as_str(), wire.target_port_id.as_str()));
		} else if wire.target_node_id == node_id && ports.contains(&wire.target_port_id) {
			ends.push((wire.source_node_id.as_str(), wire.source_port_id.as_str()));
		}
	}
	ends
}

/// Where wires from these ports finally lead: past any node that current runs through, out of its other side, to the
/// anchors of what's beyond. A node passed through with nothing beyond it counts for itself.
fn trace_anchors(node_id: &str, ports: &[String], plans: &[OrientationPlan], nodes: &[RNode], wires: &[RWire], visited: &mut JsSet<String>) -> Vec<Point> {
	let mut anchors = Vec::new();
	for (far_node, far_port) in far_ends(node_id, ports, wires) {
		if visited.contains(far_node) {
			continue;
		}
		let onward = plans.iter().find(|plan| plan.node_id == far_node).and_then(|plan| match &plan.ports {
			OrientationPorts::Through { input, output } if input.iter().any(|port| port == far_port) => Some(output),
			OrientationPorts::Through { input, output } if output.iter().any(|port| port == far_port) => Some(input),
			_ => None,
		});
		let beyond = onward.map_or_else(Vec::new, |onward| {
			visited.insert(far_node.to_string());
			trace_anchors(far_node, onward, plans, nodes, wires, visited)
		});
		if beyond.is_empty() {
			anchors.extend(port_anchor(nodes, far_node, far_port));
		} else {
			anchors.extend(beyond);
		}
	}
	anchors
}

/// The middle of some points. Their sum starts at -0, as an iterator's does.
fn mean(points: &[Point]) -> Option<Point> {
	if points.is_empty() {
		return None;
	}
	let count = points.len() as f64;
	Some(Point { x: points.iter().map(|point| point.x).sum::<f64>() / count, y: points.iter().map(|point| point.y).sum::<f64>() / count })
}

/// What a plan asks of its node.
fn requirements_for(plan: &OrientationPlan, plans: &[OrientationPlan], centre: Point, runs_across: &dyn Fn(&str) -> bool, nodes: &[RNode], wires: &[RWire]) -> Vec<SideRequirement> {
	let requirement = |ports: &[String], side: Side| SideRequirement { ports: ports.to_vec(), sides: vec![side] };
	match &plan.ports {
		OrientationPorts::Through { input, output } => {
			let mut visited: JsSet<String> = JsSet::default();
			visited.insert(plan.node_id.clone());
			// The two directions don't see each other's visits, or the first would hide nodes from the second.
			let upstream = mean(&trace_anchors(&plan.node_id, input, plans, nodes, wires, &mut visited.clone()));
			let downstream = mean(&trace_anchors(&plan.node_id, output, plans, nodes, wires, &mut visited));
			match (upstream, downstream) {
				(Some(from), Some(to)) => {
					let side = if runs_across(&plan.node_id) || (from.y - centre.y) * (to.y - centre.y) >= 0.0 {
						side_towards(to.x - from.x, to.y - from.y)
					} else if to.y > from.y {
						Side::Bottom
					} else {
						Side::Top
					};
					vec![requirement(input, opposite(side)), requirement(output, side)]
				}
				(None, Some(to)) => {
					let side = side_towards(to.x - centre.x, to.y - centre.y);
					vec![requirement(output, side), requirement(input, opposite(side))]
				}
				(Some(from), None) => {
					let side = side_towards(from.x - centre.x, from.y - centre.y);
					vec![requirement(input, side), requirement(output, opposite(side))]
				}
				(None, None) => vec![SideRequirement {
					ports: input.iter().chain(output).cloned().collect(),
					sides: if runs_across(&plan.node_id) { vec![Side::Left, Side::Right] } else { vec![Side::Top, Side::Bottom] },
				}],
			}
		}
		OrientationPorts::Facing(ports) => {
			let anchors: Vec<Point> = far_ends(&plan.node_id, ports, wires).into_iter().filter_map(|(node, port)| port_anchor(nodes, node, port)).collect();
			let side = match mean(&anchors) {
				Some(middle) => side_towards(middle.x - centre.x, middle.y - centre.y),
				None if runs_across(&plan.node_id) => Side::Right,
				None => Side::Bottom,
			};
			vec![requirement(ports, side)]
		}
	}
}

/// The rotation each plan's node should have, skipping plans whose node isn't there. `runs_across` says of a node whether
/// current should run across it rather than down it.
pub fn orient_nodes(plans: &[OrientationPlan], nodes: &[RNode], wires: &[RWire], runs_across: &dyn Fn(&str) -> bool) -> JsMap<String, f64> {
	let mut rotations = JsMap::default();
	for plan in plans {
		let Some(node) = find_node(nodes, &plan.node_id) else {
			continue;
		};
		let bounds = node_aabb(node, 0.0);
		let centre = Point { x: bounds.x + bounds.width * 0.5, y: bounds.y + bounds.height * 0.5 };
		let requirements = requirements_for(plan, plans, centre, runs_across, nodes, wires);
		rotations.insert(plan.node_id.clone(), best_rotation(node, &requirements));
	}
	rotations
}

/// The smallest of these, or infinity for none. Any NaN makes it NaN.
fn smallest(values: impl Iterator<Item = f64>) -> f64 {
	values.fold(f64::INFINITY, math_min)
}

/// The largest of these, or minus infinity for none. Any NaN makes it NaN.
fn largest(values: impl Iterator<Item = f64>) -> f64 {
	values.fold(f64::NEG_INFINITY, math_max)
}

/// The node an assembly lays out as: a box around its members, carrying all their ports, with each port's id made distinct
/// by `CollapsedDiagram`'s rule.
fn assembly_node(anchor: &RNode, members: &[String], nodes: &[RNode], collapsed: &CollapsedDiagram) -> RNode {
	let parts: Vec<&RNode> = members.iter().filter_map(|member| find_node(nodes, member)).collect();
	let boxes: Vec<Aabb> = parts.iter().map(|part| node_aabb(part, 0.0)).collect();
	let left = smallest(boxes.iter().map(|part| part.x));
	let top = smallest(boxes.iter().map(|part| part.y));
	let right = largest(boxes.iter().map(|part| part.x + part.width));
	let bottom = largest(boxes.iter().map(|part| part.y + part.height));
	let ports = parts
		.iter()
		.flat_map(|part| part.ports.iter().map(move |port| (*part, port)))
		.map(|(part, port)| {
			let position = port_canvas_position(part, port);
			RPort {
				id: collapsed.moved_end(&part.id, &port.id).1,
				side: Some(port_exit_side_on(part, port).as_str().to_string()),
				offset: None,
				local: Some(RPortLocal { x: Some(position.x - left), y: Some(position.y - top) }),
				kind: port.kind.clone(),
				is_custom: port.is_custom,
				role: port.role,
			}
		})
		.collect();
	RNode {
		id: anchor.id.clone(),
		node_type: anchor.node_type.clone(),
		x: JsNumber { value: left, is_finite: true },
		y: JsNumber { value: top, is_finite: true },
		ports,
		data: RNodeData {
			width: Some(right - left),
			height: Some(bottom - top),
			component_id: anchor.data.component_id.clone(),
			..RNodeData::default()
		},
	}
}

/// The nodes layout works with: an assembly's anchor becomes a box around the whole assembly, the rest of it goes, and all
/// other nodes stay as they are. `nodes` still has every member.
pub fn with_assemblies_as_boxes(nodes: &[RNode], collapsed: &CollapsedDiagram) -> Vec<RNode> {
	if collapsed.assemblies.is_empty() {
		return nodes.to_vec();
	}
	let mut result = Vec::with_capacity(nodes.len());
	for node in nodes {
		match collapsed.assemblies.get(&node.id) {
			Some(members) => result.push(assembly_node(node, members, nodes, collapsed)),
			None if collapsed.anchor_of.contains_key(&node.id) => {}
			None => result.push(node.clone()),
		}
	}
	result
}

/// Two nodes kept at a set distance on one axis, because of where the ports of a wire between them are.
#[derive(Clone, Debug, PartialEq)]
pub struct OffsetPair {
	/// Where `second` goes, relative to `first`.
	pub offset: f64,
	/// How many wires ask for this.
	pub weight: f64,
	pub first: String,
	pub second: String,
	pub along_y: bool,
}

/// What the interior of a zone or area has to respect. Rules naming nodes outside it mean nothing there.
#[derive(Clone, Debug, Default)]
pub struct InteriorRules {
	pub slots: JsMap<String, GridSlot>,
	/// Pairs of nodes, lower id first, whose wires shouldn't position them against each other.
	pub linked_pairs: JsSet<(String, String)>,
	/// The charge controller and what it feeds, in a solar zone. Unit 11.6 knows how. Narrowing to a set of nodes loses them.
	pub held_nodes: JsSet<String>,
	pub aligned_pairs: Vec<AlignedPair>,
	pub offset_pairs: Vec<OffsetPair>,
}

impl InteriorRules {
	/// The rules between these nodes, in the same order, for `layout::interior` to lay them out by.
	pub fn among(&self, nodes: &[&RNode]) -> InteriorRules {
		let ids: JsSet<&str> = nodes.iter().map(|node| node.id.as_str()).collect();
		let holds = |id: &String| ids.contains(id.as_str());
		InteriorRules {
			slots: self.slots.iter().filter(|(id, _)| holds(id)).map(|(id, slot)| (id.clone(), *slot)).collect(),
			linked_pairs: self.linked_pairs.iter().filter(|(first, second)| holds(first) && holds(second)).cloned().collect(),
			aligned_pairs: self.aligned_pairs.iter().filter(|pair| holds(&pair.first) && holds(&pair.second)).cloned().collect(),
			held_nodes: JsSet::default(),
			offset_pairs: self.offset_pairs.iter().filter(|pair| holds(&pair.first) && holds(&pair.second)).cloned().collect(),
		}
	}
}

/// What a zone's interior rules are worked out from.
pub struct ZoneScope<'a> {
	pub zone: &'a str,
	/// The zone's nodes.
	pub nodes: &'a [&'a RNode],
	pub all_nodes: &'a [RNode],
	pub wires: &'a [RWire],
	/// The diagram's distribution nodes. Ranks count wires away from these.
	pub roots: &'a JsSet<String>,
	/// The band its template puts the zone in.
	pub band: ZoneBand,
	/// Laying out for the grid template.
	pub template: bool,
}

/// The one key for a pair of nodes, whichever way round they're given.
fn ordered_pair(a: &str, b: &str) -> (String, String) {
	if a >= b { (b.to_string(), a.to_string()) } else { (a.to_string(), b.to_string()) }
}

/// What a node is, for comparing with another: its component, or failing that its type.
fn kind_of(node: &RNode) -> Option<&str> {
	node.data.component_id.as_deref().filter(|id| !id.is_empty()).or(node.node_type.as_deref())
}

fn node_can(node: &RNode, test: impl Fn(&Capabilities) -> bool) -> bool {
	kind_of(node).is_some_and(|kind| test(&capabilities_for_component(kind)))
}

/// A port's type, if it has one to go by.
fn declared_port_type(port: &RPort) -> Option<&str> {
	if port.is_custom { None } else { port.kind.as_deref().filter(|kind| !kind.is_empty()) }
}

fn port_type_at<'a>(nodes: &'a [RNode], node_id: &str, port_id: &str) -> Option<&'a str> {
	find_node(nodes, node_id)?.port(port_id).and_then(declared_port_type)
}

/// Whether this port is the live side of a supply.
fn is_feed_port(nodes: &[RNode], node_id: &str, port_id: &str) -> bool {
	port_type_at(nodes, node_id, port_id).is_some_and(|port_type| matches!(port_type, "DC+" | "PV+" | "L" | "L1"))
}

/// The type all a node's power ports share, taking `L` and `L1` as one. None if they differ.
fn shared_power_type(node: &RNode) -> Option<&str> {
	let as_line = |port_type| if matches!(port_type, "L" | "L1") { "L" } else { port_type };
	let mut shared = None;
	for port_type in node.ports.iter().filter_map(declared_port_type).filter(|port_type| is_power_type(port_type)) {
		match shared {
			None => shared = Some(port_type),
			Some(first) if as_line(first) == as_line(port_type) => {}
			Some(_) => return None,
		}
	}
	shared
}

fn zone_node<'a>(nodes: &[&'a RNode], id: &str) -> Option<&'a RNode> {
	nodes.iter().copied().find(|node| node.id == id)
}

/// Whether both are in the zone, and are the same kind of thing.
fn same_kind(nodes: &[&RNode], a: &str, b: &str) -> bool {
	let kind = |id| zone_node(nodes, id).and_then(kind_of);
	kind(a).is_some_and(|first| kind(b) == Some(first))
}

fn line_up(first: &str, second: &str, keeps_y: bool) -> AlignedPair {
	AlignedPair { weight: 1.0, first: first.to_string(), second: second.to_string(), keeps_y, soft: true }
}

fn offset_pair(offset: f64, weight: f64, first: &str, second: &str, along_y: bool) -> OffsetPair {
	OffsetPair { offset, weight, first: first.to_string(), second: second.to_string(), along_y }
}

/// Offsets centring `second` on `first` across the zone.
fn centred(first: &RNode, second: &RNode) -> OffsetPair {
	offset_pair((node_aabb(first, 0.0).width - node_aabb(second, 0.0).width) * 0.5, 2.0, &first.id, &second.id, false)
}

/// A wire, from one of its ends. A node at both ends counts as its source.
struct WireFrom<'a> {
	own_port: &'a str,
	far_node: &'a str,
	far_port: &'a str,
}

fn wire_from<'a>(wire: &'a RWire, node_id: &str) -> Option<WireFrom<'a>> {
	if wire.source_node_id == node_id {
		Some(WireFrom { own_port: &wire.source_port_id, far_node: &wire.target_node_id, far_port: &wire.target_port_id })
	} else if wire.target_node_id == node_id {
		Some(WireFrom { own_port: &wire.target_port_id, far_node: &wire.source_node_id, far_port: &wire.source_port_id })
	} else {
		None
	}
}

/// The wires between a zone's nodes.
struct ZoneWiring<'a> {
	wires: Vec<&'a RWire>,
	/// Pairs joined by a wire whose ends leave their nodes on different sides.
	cross_side_pairs: JsSet<(String, String)>,
}

impl<'a> ZoneWiring<'a> {
	fn new(scope: &ZoneScope<'a>) -> Self {
		let ids: JsSet<&str> = scope.nodes.iter().map(|node| node.id.as_str()).collect();
		let wires: Vec<&RWire> =
			scope.wires.iter().filter(|wire| wire.source_node_id != wire.target_node_id && ids.contains(wire.source_node_id.as_str()) && ids.contains(wire.target_node_id.as_str())).collect();
		let mut cross_side_pairs = JsSet::default();
		for wire in &wires {
			let source = port_exit_side(scope.all_nodes, &wire.source_node_id, &wire.source_port_id);
			let target = port_exit_side(scope.all_nodes, &wire.target_node_id, &wire.target_port_id);
			if source.is_some() && target.is_some() && source != target {
				cross_side_pairs.insert(ordered_pair(&wire.source_node_id, &wire.target_node_id));
			}
		}
		ZoneWiring { wires, cross_side_pairs }
	}

	fn wired(&self, a: &str, b: &str) -> bool {
		self.wires.iter().any(|wire| (wire.source_node_id == a && wire.target_node_id == b) || (wire.source_node_id == b && wire.target_node_id == a))
	}
}

/// Every node with only negative power ports lined up with every node with only positive ones.
fn opposite_polarity_pairs(nodes: &[&RNode]) -> Vec<AlignedPair> {
	let of_type = |port_type: &'static str| nodes.iter().filter(move |node| shared_power_type(node) == Some(port_type));
	of_type("DC-").flat_map(|negative| of_type("DC+").map(|positive| line_up(&negative.id, &positive.id, false))).collect()
}

/// A run of nodes of one kind wired end to end, as its kind and its nodes in order.
type Chain<'a> = (&'a str, Vec<&'a str>);

/// Runs of same-kind nodes joined by power wires whose ends leave on the same side, as parts stacked along a shared rail do.
/// A run starts at whichever end has current coming in from outside it, or at the end that comes first. Anything branching
/// isn't a run.
fn same_kind_chains<'a>(scope: &ZoneScope<'a>, wiring: &ZoneWiring<'a>) -> Vec<Chain<'a>> {
	let is_power_port = |node: &str, port: &str| port_type_at(scope.all_nodes, node, port).is_some_and(is_power_type);
	let mut neighbours: JsMap<&str, JsSet<&str>> = JsMap::default();
	for wire in &wiring.wires {
		let (source, target) = (wire.source_node_id.as_str(), wire.target_node_id.as_str());
		if same_kind(scope.nodes, source, target)
			&& !wiring.cross_side_pairs.contains(&ordered_pair(source, target))
			&& is_power_port(source, &wire.source_port_id)
			&& is_power_port(target, &wire.target_port_id)
		{
			neighbours.entry(source).or_default().insert(target);
			neighbours.entry(target).or_default().insert(source);
		}
	}
	let mut chains = Vec::new();
	if neighbours.is_empty() {
		return chains;
	}
	let mut visited: JsSet<&str> = JsSet::default();
	for node in scope.nodes {
		let id = node.id.as_str();
		if visited.contains(id) || !neighbours.contains_key(id) {
			continue;
		}
		let mut component: JsSet<&str> = JsSet::default();
		let mut stack = vec![id];
		while let Some(current) = stack.pop() {
			if component.insert(current) {
				stack.extend(neighbours.get(current).into_iter().flatten().copied());
			}
		}
		visited.extend(component.iter().copied());
		if component.iter().any(|member| neighbours.get(member).is_some_and(|around| around.len() > 2)) {
			continue;
		}
		let ends: Vec<&str> = scope
			.nodes
			.iter()
			.map(|node| node.id.as_str())
			.filter(|id| component.contains(*id) && neighbours.get(*id).is_some_and(|around| around.len() == 1))
			.collect();
		let [first_end, second_end] = ends[..] else {
			continue;
		};
		let fed_from_outside = |end: &str| {
			scope.wires.iter().filter_map(|wire| wire_from(wire, end)).any(|from| !component.contains(from.far_node) && is_feed_port(scope.all_nodes, end, from.own_port))
		};
		let start = if !fed_from_outside(first_end) && fed_from_outside(second_end) { second_end } else { first_end };
		let mut path = vec![start];
		let mut previous = None;
		let mut current = start;
		while let Some(next) = neighbours.get(current).and_then(|around| around.iter().copied().find(|&next| Some(next) != previous)) {
			path.push(next);
			previous = Some(current);
			current = next;
		}
		if let Some(kind) = zone_node(scope.nodes, start).and_then(kind_of) {
			chains.push((kind, path));
		}
	}
	chains
}

/// A line of the grid for each kind, with its chains one after another.
fn chain_slots(chains: &[Chain]) -> JsMap<String, GridSlot> {
	let mut slots: JsMap<String, GridSlot> = JsMap::default();
	let mut lines: JsMap<&str, u32> = JsMap::default();
	for (kind, path) in chains {
		let next_line = lines.len() as u32;
		let line = *lines.entry(kind).or_insert(next_line);
		let mut order = slots.values().filter(|slot| slot.line == line).count() as u32;
		for id in path {
			slots.insert(id.to_string(), GridSlot { line, order });
			order += 1;
		}
	}
	slots
}

/// Keeps each node with a slot one step from the node in the next one along its line.
fn slot_steps(nodes: &[&RNode], slots: &JsMap<String, GridSlot>, sideways: bool) -> Vec<OffsetPair> {
	let mut steps = Vec::new();
	for node in nodes {
		let Some(slot) = slots.get(&node.id) else {
			continue;
		};
		let following = nodes.iter().find(|other| slots.get(&other.id).is_some_and(|theirs| theirs.line == slot.line && theirs.order == slot.order + 1));
		if let Some(following) = following {
			steps.push(offset_pair(0.0, 1.0, &node.id, &following.id, !sideways));
		}
	}
	steps
}

/// Where something a node's wires reach sits along that side of it.
#[derive(Clone, Copy)]
struct FarEnd {
	position: f64,
	/// Reached from an output port, whose position stands whatever the others say.
	from_output: bool,
}

/// Gives a line of its own to two or more nodes wired to the same side of a node, in the order their wires leave it. Nodes
/// with a slot already keep it.
fn fan_out_slots(scope: &ZoneScope, wiring: &ZoneWiring, slots: &mut JsMap<String, GridSlot>, sideways: bool) {
	let mut line = slots.values().map(|slot| slot.line + 1).max().unwrap_or(0);
	for node in scope.nodes {
		let mut by_side: JsMap<&str, JsMap<&str, FarEnd>> = JsMap::default();
		for wire in &wiring.wires {
			let Some(from) = wire_from(wire, &node.id) else {
				continue;
			};
			let Some(port) = node.port(from.own_port) else {
				continue;
			};
			if !declared_port_type(port).is_some_and(is_power_type) {
				continue;
			}
			let Some(side) = port.side.as_deref() else {
				continue;
			};
			let on_wanted_side = if sideways { matches!(side, "left" | "right") } else { matches!(side, "top" | "bottom") };
			if !on_wanted_side {
				continue;
			}
			let Some(anchor) = port_anchor(scope.all_nodes, &node.id, from.own_port) else {
				continue;
			};
			let position = if sideways { anchor.y } else { anchor.x };
			let from_output = port.role == Some(PortRole::Out);
			let far_end = by_side.entry(side).or_default().entry(from.far_node).or_insert(FarEnd { position, from_output });
			if from_output {
				*far_end = FarEnd { position, from_output };
			} else if !far_end.from_output {
				far_end.position = math_min(far_end.position, position);
			}
		}
		for far_ends in by_side.values() {
			let mut ids: Vec<&str> = far_ends.keys().copied().filter(|id| !slots.contains_key(*id)).collect();
			if ids.len() < 2 {
				continue;
			}
			js_sort_by(&mut ids, |right, left| far_ends[right].position < far_ends[left].position);
			for (order, id) in ids.iter().enumerate() {
				slots.insert(id.to_string(), GridSlot { line, order: order as u32 });
			}
			line += 1;
		}
	}
}

/// With one battery in the zone: what charges it stands centred on it, each DC-DC charger too, and what's wired to both
/// a charger and the battery lines up with them, a set distance from the charger and from the charger's other fuses.
fn charging_hub_rules(scope: &ZoneScope, wiring: &ZoneWiring, rules: &mut InteriorRules) {
	let nodes = scope.nodes;
	let batteries: Vec<&RNode> = nodes.iter().copied().filter(|node| node_can(node, |can| can.is_battery)).collect();
	let [hub] = batteries[..] else {
		return;
	};
	let alternators: Vec<&RNode> = nodes.iter().copied().filter(|node| node_can(node, |can| can.is_alternator) && wiring.wired(&node.id, &hub.id)).collect();
	for alternator in &alternators {
		rules.offset_pairs.push(centred(hub, alternator));
	}
	for charger in nodes.iter().copied().filter(|node| node_can(node, |can| can.is_dcdc_charger)) {
		if wiring.wired(&charger.id, &hub.id) {
			rules.offset_pairs.push(centred(charger, hub));
		}
		for shared in nodes.iter().copied().filter(|node| wiring.wired(&node.id, &hub.id) && wiring.wired(&node.id, &charger.id)) {
			rules.offset_pairs.push(centred(charger, hub));
			rules.aligned_pairs.push(line_up(&shared.id, &hub.id, false));
			for alternator in &alternators {
				rules.aligned_pairs.push(line_up(&shared.id, &alternator.id, false));
			}
			let clearance = node_aabb(shared, 0.0).height + 80.0 + 120.0;
			rules.offset_pairs.push(offset_pair(clearance, 2.0, &shared.id, &charger.id, true));
			let is_other_fuse = |node: &&RNode| {
				node.id != shared.id
					&& wiring.wired(&node.id, &charger.id)
					&& !wiring.wired(&node.id, &hub.id)
					&& node_can(node, |can| can.is_inline_fuse || can.is_dc_fuse_or_breaker)
			};
			for fuse in nodes.iter().copied().filter(is_other_fuse) {
				rules.offset_pairs.push(offset_pair(clearance + node_aabb(charger, 0.0).height + 80.0, 2.0, &shared.id, &fuse.id, true));
			}
		}
	}
}

/// How many feed wires each node is from a root, leaving out wires between nodes of one kind.
fn ranks_from_roots<'a>(scope: &ZoneScope<'a>, wiring: &ZoneWiring<'a>) -> JsMap<&'a str, u32> {
	let mut ranks: JsMap<&str, u32> = JsMap::default();
	let mut frontier: Vec<&str> = Vec::new();
	for node in scope.nodes {
		let reaches_root = scope.wires.iter().filter_map(|wire| wire_from(wire, &node.id)).any(|from| {
			scope.roots.contains(from.far_node) && is_feed_port(scope.all_nodes, &node.id, from.own_port) && is_feed_port(scope.all_nodes, from.far_node, from.far_port)
		});
		if reaches_root {
			ranks.insert(&node.id, 0);
			frontier.push(&node.id);
		}
	}
	let mut next = 0;
	while next < frontier.len() {
		let current = frontier[next];
		let rank = ranks[current] + 1;
		for from in wiring.wires.iter().filter_map(|wire| wire_from(wire, current)) {
			if !ranks.contains_key(from.far_node)
				&& zone_node(scope.nodes, from.far_node).is_some()
				&& !same_kind(scope.nodes, current, from.far_node)
				&& is_feed_port(scope.all_nodes, current, from.own_port)
				&& is_feed_port(scope.all_nodes, from.far_node, from.far_port)
			{
				ranks.insert(from.far_node, rank);
				frontier.push(from.far_node);
			}
		}
		next += 1;
	}
	ranks
}

/// Lines up what's wired together a rank apart, so that current runs straight through the zone: away from the root, or in
/// a sources zone towards it. In a sources zone under the template a battery further out than what it's wired to goes with
/// it. Other pairs are offset to bring their ports level.
fn rank_rules(scope: &ZoneScope, wiring: &ZoneWiring, rules: &mut InteriorRules) {
	let ranks = ranks_from_roots(scope, wiring);
	let is_zone_battery = |id: &str| zone_node(scope.nodes, id).is_some_and(|node| node_can(node, |can| can.is_battery));
	let ranked = |wire: &RWire| Some((*ranks.get(wire.source_node_id.as_str())?, *ranks.get(wire.target_node_id.as_str())?));
	let in_sources = scope.band == ZoneBand::Sources;
	if scope.template && in_sources {
		for wire in &wiring.wires {
			let Some((source_rank, target_rank)) = ranked(wire) else {
				continue;
			};
			if (target_rank < source_rank && is_zone_battery(&wire.source_node_id)) || (target_rank > source_rank && is_zone_battery(&wire.target_node_id)) {
				rules.linked_pairs.insert(ordered_pair(&wire.source_node_id, &wire.target_node_id));
			}
		}
	}
	let beside_hub = scope.zone == "battery-beside-hub";
	let mut seen: JsSet<(String, String)> = JsSet::default();
	for wire in &wiring.wires {
		let Some((source_rank, target_rank)) = ranked(wire) else {
			continue;
		};
		let (source, target) = (wire.source_node_id.as_str(), wire.target_node_id.as_str());
		let key = ordered_pair(source, target);
		if source_rank == target_rank
			|| same_kind(scope.nodes, source, target)
			|| (wiring.cross_side_pairs.contains(&key) && !rules.linked_pairs.contains(&key))
			|| !seen.insert(key.clone())
		{
			continue;
		}
		let (lower, higher) = if source_rank > target_rank { (target, source) } else { (source, target) };
		rules.aligned_pairs.push(if beside_hub {
			line_up(higher, lower, false)
		} else if in_sources {
			line_up(higher, lower, true)
		} else {
			line_up(lower, higher, true)
		});
		if rules.linked_pairs.contains(&key) {
			continue;
		}
		let (Some(source_node), Some(target_node)) = (find_node(scope.all_nodes, source), find_node(scope.all_nodes, target)) else {
			continue;
		};
		let (Some(source_port), Some(target_port)) = (port_anchor(scope.all_nodes, source, &wire.source_port_id), port_anchor(scope.all_nodes, target, &wire.target_port_id)) else {
			continue;
		};
		let (source_box, target_box) = (node_aabb(source_node, 0.0), node_aabb(target_node, 0.0));
		let dx = if beside_hub {
			(source_port.y - source_box.y) - (target_port.y - target_box.y)
		} else {
			(source_port.x - source_box.x) - (target_port.x - target_box.x)
		};
		rules.offset_pairs.push(offset_pair(dx, 1.0, source, target, beside_hub));
	}
}

/// The node inside the zone that a wire brings current to from the near half of a direct-connect bus's outputs.
fn entry_from_bus<'a>(scope: &ZoneScope, wire: &'a RWire) -> Option<&'a str> {
	let (inside, outside, outside_port) = if zone_node(scope.nodes, &wire.source_node_id).is_some() {
		(&wire.source_node_id, &wire.target_node_id, &wire.target_port_id)
	} else {
		(&wire.target_node_id, &wire.source_node_id, &wire.source_port_id)
	};
	if zone_node(scope.nodes, outside).is_some() || zone_node(scope.nodes, inside).is_none() {
		return None;
	}
	let bus = find_node(scope.all_nodes, outside).filter(|node| node_can(node, |can| can.is_direct_connect_bus))?;
	let is_output = |port: &&RPort| port.role == Some(PortRole::Out) && port.kind.as_deref() == Some("DC+");
	let outputs: Vec<f64> = bus.ports.iter().filter(is_output).filter_map(|port| port_anchor(scope.all_nodes, outside, &port.id)).map(|anchor| anchor.x).collect();
	let port = bus.ports.iter().filter(is_output).find(|port| port.id == *outside_port)?;
	let anchor = port_anchor(scope.all_nodes, outside, &port.id)?;
	if outputs.len() < 2 {
		return None;
	}
	let middle = (smallest(outputs.iter().copied()) + largest(outputs.iter().copied())) * 0.5;
	(anchor.x < middle).then_some(inside.as_str())
}

/// A solar zone fed from a direct-connect bus: panels line up with where the bus comes in, what's on the controller's PV
/// side goes with the controller, and the controller sits a set distance from where the bus comes in.
fn solar_rules(scope: &ZoneScope, wiring: &ZoneWiring, rules: &mut InteriorRules) {
	let nodes = scope.nodes;
	let panels: Vec<&RNode> = nodes.iter().copied().filter(|node| node_can(node, |can| can.is_solar_panel)).collect();
	let Some(controller) = nodes.iter().copied().find(|node| node_can(node, |can| can.is_charge_controller)) else {
		return;
	};
	let Some(entry) = scope.wires.iter().find_map(|wire| entry_from_bus(scope, wire)) else {
		return;
	};
	if entry != controller.id && !wiring.wired(entry, &controller.id) {
		return;
	}
	for panel in &panels {
		rules.aligned_pairs.push(line_up(entry, &panel.id, false));
	}
	let pv_neighbour = wiring.wires.iter().filter_map(|wire| wire_from(wire, &controller.id)).find_map(|from| {
		let neighbour = zone_node(nodes, from.far_node)?;
		let is_pv = port_type_at(scope.all_nodes, &controller.id, from.own_port).is_some_and(|port_type| matches!(port_type, "PV+" | "PV-"));
		(is_pv && !panels.iter().any(|panel| panel.id == neighbour.id)).then_some(neighbour)
	});
	if let Some(neighbour) = pv_neighbour {
		let key = ordered_pair(&neighbour.id, &controller.id);
		rules.linked_pairs.insert(key.clone());
		rules.aligned_pairs.retain(|pair| !pair.keeps_y || ordered_pair(&pair.first, &pair.second) != key);
		for node in nodes {
			if node.id != controller.id && node.id != neighbour.id && wiring.wired(&node.id, &neighbour.id) {
				rules.aligned_pairs.push(line_up(&node.id, &controller.id, true));
			}
		}
		let dx = (node_aabb(neighbour, 0.0).height - node_aabb(controller, 0.0).height) * 0.5 + 120.0;
		rules.offset_pairs.push(offset_pair(dx, 2.0, &neighbour.id, &controller.id, true));
	}
	let Some(entry_node) = nodes.iter().copied().find(|node| node.id == entry && node.id != controller.id) else {
		return;
	};
	rules.held_nodes.extend([controller.id.clone(), entry_node.id.clone()]);
	rules.linked_pairs.insert(ordered_pair(&controller.id, &entry_node.id));
	rules.aligned_pairs.push(line_up(&controller.id, &entry_node.id, true));
	rules.offset_pairs.push(offset_pair(node_aabb(entry_node, 0.0).width + 35.0, 2.0, &entry_node.id, &controller.id, false));
	rules.offset_pairs.push(offset_pair(node_aabb(controller, 0.0).height + 210.0, 1.0, &controller.id, &entry_node.id, true));
}

/// The rules a zone's wiring implies for its interior.
pub fn zone_interior_rules(scope: &ZoneScope) -> InteriorRules {
	let mut rules = InteriorRules::default();
	if scope.zone == "distribution" {
		rules.aligned_pairs = opposite_polarity_pairs(scope.nodes);
		return rules;
	}
	let wiring = ZoneWiring::new(scope);
	rules.slots = chain_slots(&same_kind_chains(scope, &wiring));
	if let Some(cell) = grid_cell(scope.zone) {
		let sideways = cell.runs_sideways;
		rules.offset_pairs = slot_steps(scope.nodes, &rules.slots, sideways);
		if scope.template {
			fan_out_slots(scope, &wiring, &mut rules.slots, sideways);
		}
	}
	if scope.template && scope.band == ZoneBand::Sources {
		charging_hub_rules(scope, &wiring, &mut rules);
	}
	if scope.band != ZoneBand::Distribution && !scope.roots.is_empty() {
		rank_rules(scope, &wiring, &mut rules);
	}
	if scope.zone == "inverter-distribution" {
		rules.aligned_pairs.extend(opposite_polarity_pairs(scope.nodes));
	} else if scope.zone == "solar" && scope.template {
		solar_rules(scope, &wiring, &mut rules);
	}
	rules
}
