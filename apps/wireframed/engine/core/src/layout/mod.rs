//! `auto_layout`, the blocks it arranges and the zones they're drawn as, and turning block positions into node positions.
//! `tidy_layout` is in `tidy`.

pub mod align;
pub mod areas;
pub mod assemblies;
pub mod classify;
pub mod cluster;
pub mod coords;
pub mod interior;
pub mod orient;
pub mod pack;
pub mod place_compact;
pub mod score;
pub mod studs;
pub mod template_conventions;
pub mod template_grid;
pub mod tidy;

use std::collections::BTreeMap;

use serde::Deserialize;

use crate::diagram::{Diagram, DiagramNode};
use crate::jsinterop::{math_max, math_min, value_is_truthy};
use crate::layout::areas::{
	AreaLayout, OrientationPlan, ZoneScope, apply_rotations, auto_zone_areas, changed_rotations, find_zone_template, lay_out_areas, orient_nodes, with_assemblies_as_boxes, with_positions, zone_interior, zone_interior_rules, zone_templates,
};
use crate::layout::assemblies::{CollapsedDiagram, collapse_assemblies};
use crate::layout::classify::{ZoneMap, classify_zones, node_adjacency};
use crate::layout::cluster::cluster_nodes;
use crate::layout::coords::zone_rank;
use crate::layout::interior::{Interior, InteriorOptions, normalised, widen_busy_gaps, wire_constraints};
use crate::layout::orient::{orientation_plans, point_fuses_down, runs_across_in_zone, starting_rotations};
use crate::layout::pack::{SeparationAxis, pack_apart, push_past_earlier};
use crate::layout::place_compact::{WarmStart, judge_placement, place_compact};
use crate::layout::template_conventions::{group_by_zone, template_zone_interior};
use crate::layout::template_grid::{fit_blocks_to_grid, grid_cell};
use crate::layout::tidy::{LayoutOutcome, finish_placement};
use crate::routing::bundle_geometry::BakeError;
use crate::routing::bundle_model::RoutingDiagram;
use crate::routing::geometry::{Aabb, Point, Side, find_node, node_aabb, port_anchor, port_exit_side_on, snap_to_grid};
use crate::routing::js_collections::{JsMap, JsSet};
use crate::routing::model::{RNode, RWire};
use crate::simulation::classify::is_decoration;

/// The zone everything falls back on.
pub const FALLBACK_ZONE: &str = "dc-loads";

/// The side of the diagram a zone belongs on, by what it does for the system.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ZoneBand {
	Sources,
	Distribution,
	Consumption,
	Storage,
}

impl ZoneBand {
	/// A band by name. Anything else is consumption.
	pub fn from_name(name: &str) -> ZoneBand {
		match name {
			"sources" => ZoneBand::Sources,
			"distribution" => ZoneBand::Distribution,
			"storage" => ZoneBand::Storage,
			_ => ZoneBand::Consumption,
		}
	}

	/// Which column of the layout it goes in. Storage shares consumption's.
	pub fn column(self) -> u8 {
		match self {
			ZoneBand::Sources => 0,
			ZoneBand::Distribution => 1,
			ZoneBand::Consumption | ZoneBand::Storage => 2,
		}
	}
}

/// How a zone stacks what's in it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ZoneFlow {
	Column,
	Row,
}

impl ZoneFlow {
	/// A flow by name. Anything but `column` is a row.
	pub fn from_name(name: &str) -> ZoneFlow {
		if name == "column" { ZoneFlow::Column } else { ZoneFlow::Row }
	}

	/// A flow by name, if it is one.
	pub fn parse(name: &str) -> Option<ZoneFlow> {
		match name {
			"column" => Some(ZoneFlow::Column),
			"row" => Some(ZoneFlow::Row),
			_ => None,
		}
	}
}

/// A zone as it's drawn: the built-in ones, or those a template's options give.
#[derive(Clone, Debug, PartialEq)]
pub struct ZoneTemplate {
	pub id: String,
	pub label: String,
	pub fill: String,
	pub stroke: String,
	/// Other zones this one takes the place of.
	pub absorbs: Vec<String>,
	pub flow: ZoneFlow,
	/// Takes whatever no other template claims.
	pub catch_all: bool,
	pub band: ZoneBand,
}

/// The built-in templates, in layout order: `(id, label, fill, stroke, band, flow, catch_all)`.
const BUILT_IN_ZONES: [(&str, &str, &str, &str, &str, &str, bool); 11] = [
	("engine-charging", "Engine Charging", "#FFEDD5", "#FDBA74", "sources", "column", false),
	("solar-engine-charging", "Solar & Engine Charging", "#FEF3C7", "#FCD34D", "sources", "column", false),
	("solar", "Solar", "#FEF9C3", "#FDE047", "sources", "column", false),
	("shore", "Shore Power", "#D8F8F3", "#5EEAD4", "sources", "column", false),
	("distribution", "DC Distribution", "#EDE9FE", "#C4B5FD", "distribution", "row", false),
	("inverter-distribution", "Inverter", "#EDE9FE", "#C4B5FD", "distribution", "row", false),
	("ground", "Grounding", "#E2E8F0", "#CBD5E1", "distribution", "column", false),
	("dc-loads", "DC Loads", "#D2F4DE", "#86EFAC", "consumption", "row", true),
	("monitoring", "Monitoring", "#F3F4F6", "#D1D5DB", "consumption", "row", false),
	("ac", "AC System", "#FFE4E6", "#FDA4AF", "consumption", "row", false),
	("battery", "Batteries", "#DBEAFE", "#93C5FD", "storage", "column", false),
];

/// The zones a diagram gets when no template says otherwise.
pub fn built_in_zone_templates() -> Vec<ZoneTemplate> {
	BUILT_IN_ZONES
		.iter()
		.map(|&(id, label, fill, stroke, band, flow, catch_all)| ZoneTemplate {
			id: id.to_string(),
			label: label.to_string(),
			fill: fill.to_string(),
			stroke: stroke.to_string(),
			absorbs: Vec::new(),
			flow: ZoneFlow::from_name(flow),
			catch_all,
			band: ZoneBand::from_name(band),
		})
		.collect()
}

/// The built-in template for the zone most of these nodes are in. An equal count goes to the zone earlier in layout order.
/// A node with no zone counts towards [`FALLBACK_ZONE`].
pub fn dominant_zone_template<'a>(node_ids: &[String], zone_of: impl Fn(&str) -> Option<&'a str>) -> ZoneTemplate {
	let templates = built_in_zone_templates();
	let mut counts: JsMap<&str, u32> = JsMap::default();
	for id in node_ids {
		*counts.entry(zone_of(id).unwrap_or(FALLBACK_ZONE)).or_insert(0) += 1;
	}
	let mut most = 0;
	let mut dominant = FALLBACK_ZONE;
	for (&zone, &count) in &counts {
		if count > most || (count == most && zone_rank(zone) < zone_rank(dominant)) {
			most = count;
			dominant = zone;
		}
	}
	find_zone_template(dominant, &templates).expect("the built-in templates aren't empty").clone()
}

/// A rectangle of nodes that layout places as one: a zone's contents, or a member of an area.
#[derive(Clone, Debug)]
pub struct Block {
	/// The area this block is the inside of.
	pub area: Option<usize>,
	/// Where each member sits inside the block.
	pub member_offsets: JsMap<String, Point>,
	/// The size of what's inside, before padding.
	pub content_width: f64,
	pub content_height: f64,
	/// The zone this block is drawn as.
	pub template: Option<ZoneTemplate>,
	pub width: f64,
	pub height: f64,
	pub padding_left: f64,
	pub padding_top: f64,
	/// How much room the compact search leaves around this block.
	pub gap: f64,
	pub padding_bottom: f64,
	pub id: String,
	pub members: Vec<String>,
	/// The zone's row of the template grid runs sideways, so members stack down the block.
	pub runs_sideways: bool,
	/// Keep the block's inside on the grid, as well as its corner.
	pub snap_inside: bool,
	pub band: ZoneBand,
	/// [`ZoneBand::column`] of `band`.
	pub column: u8,
}

/// A port of a node in a block, positioned relative to the block's corner.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BlockPort {
	pub x: f64,
	pub y: f64,
	pub block: usize,
	pub side: Side,
}

/// A wire between two blocks, as indexes into the block ports.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BlockWire {
	pub weight: f64,
	pub from: usize,
	pub to: usize,
}

/// What wires see of a set of blocks.
#[derive(Clone, Debug, Default)]
pub struct BlockPorts {
	/// `node:port` to its index in `ports`.
	pub index: JsMap<String, usize>,
	pub ports: Vec<BlockPort>,
	pub wires: Vec<BlockWire>,
}

/// Where every port of every block's members is, and which of them wires join across blocks. A wire inside one block
/// doesn't count.
pub fn block_ports(nodes: &[RNode], blocks: &[Block], wires: &[RWire]) -> BlockPorts {
	let mut result = BlockPorts::default();
	let mut block_of: JsMap<&str, usize> = JsMap::default();
	for (block_index, block) in blocks.iter().enumerate() {
		for member in &block.members {
			block_of.insert(member, block_index);
			let (Some(node), Some(offset)) = (find_node(nodes, member), block.member_offsets.get(member)) else {
				continue;
			};
			let corner = node_aabb(node, 0.0);
			for port in &node.ports {
				let Some(anchor) = port_anchor(nodes, &node.id, &port.id) else {
					continue;
				};
				result.index.insert(format!("{}:{}", node.id, port.id), result.ports.len());
				result.ports.push(BlockPort {
					x: block.padding_left + offset.x + (anchor.x - corner.x),
					y: block.padding_top + offset.y + (anchor.y - corner.y),
					block: block_index,
					side: port_exit_side_on(node, port),
				});
			}
		}
	}
	for wire in wires {
		let (Some(source_block), Some(target_block)) = (block_of.get(wire.source_node_id.as_str()), block_of.get(wire.target_node_id.as_str())) else {
			continue;
		};
		if source_block == target_block {
			continue;
		}
		let from = result.index.get(&format!("{}:{}", wire.source_node_id, wire.source_port_id));
		let to = result.index.get(&format!("{}:{}", wire.target_node_id, wire.target_port_id));
		if let (Some(&from), Some(&to)) = (from, to) {
			result.wires.push(BlockWire { weight: 1.0, from, to });
		}
	}
	result
}

/// Everything placing blocks needs, shared by the passes that try different arrangements of them.
pub struct LayoutContext<'a> {
	/// Filled by [`LayoutContext::index_block_ports`].
	pub block_ports: BlockPorts,
	/// Nodes layout may move.
	pub movable: JsSet<String>,
	/// Nodes that don't take part in a placement's result.
	pub excluded: JsSet<String>,
	pub diagram: &'a Diagram,
	/// Every wire of the diagram, as routing sees it.
	pub wires: &'a [RWire],
	pub collapsed: &'a CollapsedDiagram,
	pub areas: &'a AreaLayout,
	/// Nodes with assemblies collapsed, as `CollapsedDiagram` left them.
	pub nodes: Vec<RNode>,
	/// Every node, members of assemblies included.
	pub all_nodes: Vec<RNode>,
	pub blocks: Vec<Block>,
}

impl LayoutContext<'_> {
	pub fn index_block_ports(&mut self) {
		self.block_ports = block_ports(&self.nodes, &self.blocks, &self.collapsed.routing_wires);
	}
}

/// A labelled rectangle a placement draws.
#[derive(Clone, Debug, PartialEq)]
pub struct ZoneBox {
	pub rect: Aabb,
	/// The area this draws, if it isn't a zone's own box.
	pub area_id: Option<String>,
	pub id: String,
	pub label: String,
	pub fill: String,
	pub stroke: String,
}

/// Blocks turned into positions on the canvas.
#[derive(Clone, Debug, Default)]
pub struct BlockPlacement {
	/// Where each node goes, in the order they were worked out.
	pub positions: JsMap<String, Point>,
	pub boxes: Vec<ZoneBox>,
	/// Each block's rectangle, in block order.
	pub block_rects: Vec<Aabb>,
	/// Each area drawn inside a block.
	pub nested_area_rects: Vec<Aabb>,
}

/// The extent of a set of rectangles. A NaN edge stays NaN.
struct Extent {
	min_x: f64,
	min_y: f64,
	max_x: f64,
	max_y: f64,
}

impl Extent {
	fn new() -> Self {
		Extent { min_x: f64::INFINITY, min_y: f64::INFINITY, max_x: f64::NEG_INFINITY, max_y: f64::NEG_INFINITY }
	}

	fn add(&mut self, x: f64, y: f64, width: f64, height: f64) {
		self.min_x = math_min(self.min_x, x);
		self.min_y = math_min(self.min_y, y);
		self.max_x = math_max(self.max_x, x + width);
		self.max_y = math_max(self.max_y, y + height);
	}

	fn is_finite(&self) -> bool {
		self.min_x.is_finite() && self.min_y.is_finite() && self.max_x.is_finite() && self.max_y.is_finite()
	}
}

/// How far to shift blocks so that they sit where the diagram's nodes already were, centre on centre. Nothing moves if the
/// diagram has no nodes to go by.
fn recentring_shift(context: &LayoutContext, block_positions: &[Point]) -> Point {
	let mut blocks = Extent::new();
	for (index, block) in context.blocks.iter().enumerate() {
		let position = block_positions[index];
		blocks.add(position.x, position.y, block.width, block.height);
	}
	let mut nodes = Extent::new();
	for node in context.diagram.nodes.iter().filter(|node| !is_decoration(node)) {
		if let Some(node) = find_node(&context.all_nodes, &node.id) {
			let bounds = node_aabb(node, 0.0);
			nodes.add(bounds.x, bounds.y, bounds.width, bounds.height);
		}
	}
	if !nodes.is_finite() {
		return Point { x: 0.0, y: 0.0 };
	}
	Point {
		x: nodes.min_x + (nodes.max_x - nodes.min_x) * 0.5 - (blocks.max_x + blocks.min_x) * 0.5,
		y: nodes.min_y + (nodes.max_y - nodes.min_y) * 0.5 - (blocks.max_y + blocks.min_y) * 0.5,
	}
}

/// Puts each block at its position and reads off where everything in it ends up. Assemblies then follow their anchors, and
/// members of areas follow their area's box.
pub fn place_blocks(context: &LayoutContext, block_positions: &[Point]) -> BlockPlacement {
	let shift = recentring_shift(context, block_positions);
	let areas = context.areas;
	let mut placement = BlockPlacement::default();
	for (index, block) in context.blocks.iter().enumerate() {
		let position = block_positions[index];
		let corner = Point { x: snap_to_grid(shift.x + position.x), y: snap_to_grid(shift.y + position.y) };
		let mut inside = Point { x: corner.x + block.padding_left, y: corner.y + block.padding_top };
		if block.snap_inside {
			inside = Point { x: snap_to_grid(inside.x), y: snap_to_grid(inside.y) };
		}
		for member in &block.members {
			let (Some(node), Some(offset)) = (find_node(&context.nodes, member), block.member_offsets.get(member)) else {
				continue;
			};
			let bounds = node_aabb(node, 0.0);
			let x = inside.x + offset.x + (node.x.value - bounds.x);
			let y = inside.y + offset.y + (node.y.value - bounds.y);
			placement.positions.insert(member.clone(), Point { x: snap_to_grid(x), y: snap_to_grid(y) });
		}
		let rect = Aabb { x: corner.x, y: corner.y, width: snap_to_grid(block.width), height: snap_to_grid(block.height) };
		placement.block_rects.push(rect);
		if let Some(template) = &block.template {
			placement.boxes.push(ZoneBox {
				rect,
				area_id: None,
				id: block.id.clone(),
				label: template.label.clone(),
				fill: template.fill.clone(),
				stroke: template.stroke.clone(),
			});
		}
		if let Some(area_index) = block.area {
			let area = &areas.areas[area_index];
			placement.boxes.push(ZoneBox {
				rect,
				area_id: Some(area.id.clone()),
				id: block.id.clone(),
				label: area.label.clone(),
				fill: area.fill.clone(),
				stroke: area.stroke.clone(),
			});
			let Some(interior) = areas.interiors.get(&area_index) else {
				continue;
			};
			for nested in &interior.nested_areas {
				let area = &areas.areas[nested.area];
				let rect = Aabb { x: inside.x + nested.x, y: inside.y + nested.y, width: nested.width, height: nested.height };
				placement.nested_area_rects.push(rect);
				placement.boxes.push(ZoneBox {
					rect,
					area_id: Some(area.id.clone()),
					id: format!("area:{}", area.id),
					label: area.label.clone(),
					fill: area.fill.clone(),
					stroke: area.stroke.clone(),
				});
			}
		}
	}
	place_assembly_members(context, &mut placement);
	place_area_members(context, &mut placement);
	placement
}

/// Each member of an assembly moves by what its anchor moved, snapped, so that the parts keep their places.
fn place_assembly_members(context: &LayoutContext, placement: &mut BlockPlacement) {
	for (anchor, members) in &context.collapsed.assemblies {
		let (Some(&position), Some(node)) = (placement.positions.get(anchor), find_node(&context.nodes, anchor)) else {
			continue;
		};
		let moved_x = snap_to_grid(position.x - node.x.value);
		let moved_y = snap_to_grid(position.y - node.y.value);
		for member in members {
			if let Some(node) = find_node(&context.all_nodes, member) {
				placement.positions.insert(member.clone(), Point { x: moved_x + node.x.value, y: moved_y + node.y.value });
			}
		}
	}
}

/// An area's own node goes wherever its area's box went, keeping its place relative to the area.
fn place_area_members(context: &LayoutContext, placement: &mut BlockPlacement) {
	for member in &context.areas.members {
		let area = &context.areas.areas[member.area];
		let drawn = placement.boxes.iter().find(|drawn| drawn.area_id.as_ref() == Some(&area.id)).map(|drawn| drawn.rect);
		let (Some(drawn), Some(node)) = (drawn, find_node(&context.all_nodes, &member.node_id)) else {
			continue;
		};
		let x = snap_to_grid(node.x.value + drawn.x - area.rect.x);
		let y = snap_to_grid(node.y.value + drawn.y - area.rect.y);
		placement.positions.insert(member.node_id.clone(), Point { x, y });
	}
}

/// A zone in the options, for layouts that bring their own.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct ZoneSpecArg {
	pub id: String,
	pub label: String,
	#[serde(default)]
	pub fill: Option<String>,
	#[serde(default)]
	pub stroke: Option<String>,
	#[serde(default)]
	pub band: Option<String>,
	#[serde(default)]
	pub flow: Option<String>,
	#[serde(default)]
	pub absorbs: Vec<String>,
	#[serde(default, rename = "catchAll")]
	pub catch_all: bool,
}

/// The second argument of [`auto_layout`].
#[derive(Clone, Debug, Default, Deserialize)]
pub struct LayoutOptions {
	/// Lay out on the fixed grid of zones, rather than searching for a compact arrangement.
	#[serde(default)]
	pub template: bool,
	#[serde(default)]
	pub zones: Vec<ZoneSpecArg>,
	/// Node ids to the zone they must go in.
	#[serde(default)]
	pub assignments: BTreeMap<String, String>,
}

/// Lays out a whole diagram, and writes out where everything goes.
pub fn auto_layout(diagram_json: &str, options_json: &str) -> Result<String, BakeError> {
	let diagram: Diagram = serde_json::from_str(diagram_json)?;
	let routing: RoutingDiagram = serde_json::from_str(diagram_json)?;
	let options: LayoutOptions = serde_json::from_str(options_json)?;
	lay_out(&diagram, &routing, &options, 0).to_json("auto_layout")
}

const ZONE_PADDING: Padding = Padding { left: 60.0, top: 120.0, gap: 140.0, bottom: 60.0, width_extra: 120.0, has_heading: true };
const CLUSTER_PADDING: Padding = Padding { left: 30.0, top: 30.0, gap: 110.0, bottom: 30.0, width_extra: 60.0, has_heading: false };
/// In the template, boxes get fitted to the grid after this, so what these give is only a size to ask for.
const GRID_ZONE_BOX_PADDING: Padding = Padding { left: 60.0, top: 120.0, gap: 140.0, bottom: 40.0, width_extra: 80.0, has_heading: true };
const GRID_ZONE_PADDING: Padding = Padding { left: 40.0, top: 120.0, gap: 140.0, bottom: 40.0, width_extra: 80.0, has_heading: true };

/// The room a block leaves around what's in it.
struct Padding {
	left: f64,
	top: f64,
	gap: f64,
	bottom: f64,
	/// What the block adds to its contents' width. It doesn't have to be the left padding twice.
	width_extra: f64,
	has_heading: bool,
}

/// A block around an interior. Blocks for zones and areas have room for a heading, and clusters don't need to.
struct BlockSpec<'a> {
	interior: Interior,
	members: Vec<String>,
	id: String,
	area: Option<usize>,
	template: Option<ZoneTemplate>,
	band: ZoneBand,
	padding: &'a Padding,
	runs_sideways: bool,
	snap_inside: bool,
}

impl BlockSpec<'_> {
	fn into_block(self) -> Block {
		let padding = self.padding;
		// The two are added in a different order, which can round differently.
		let height = if padding.has_heading { self.interior.height + padding.top + padding.bottom } else { self.interior.height + (padding.top + padding.bottom) };
		Block {
			area: self.area,
			width: self.interior.width + padding.width_extra,
			height,
			content_width: self.interior.width,
			content_height: self.interior.height,
			member_offsets: self.interior.positions,
			template: self.template,
			padding_left: padding.left,
			padding_top: padding.top,
			gap: padding.gap,
			padding_bottom: padding.bottom,
			id: self.id,
			members: self.members,
			runs_sideways: self.runs_sideways,
			snap_inside: self.snap_inside,
			band: self.band,
			column: self.band.column(),
		}
	}
}

/// The nodes a layout can arrange, if there are enough to bother with.
struct LayoutCandidates<'a> {
	auto_zones: JsSet<String>,
	movable: Vec<&'a DiagramNode>,
}

/// Locked nodes count against nothing, but they don't move. Fewer than three that can move isn't worth a layout, and gives
/// the locked ones back to say what was skipped.
fn layout_candidates(collapsed: &CollapsedDiagram) -> Result<LayoutCandidates<'_>, Vec<String>> {
	let auto_zones = auto_zone_areas(&collapsed.nodes);
	let candidates: Vec<&DiagramNode> = collapsed.nodes.iter().filter(|node| !is_decoration(node)).collect();
	let is_locked = |node: &&DiagramNode| node.data.extra.get("locked").is_some_and(value_is_truthy);
	let movable: Vec<&DiagramNode> = candidates.iter().copied().filter(|node| !is_locked(node)).collect();
	if movable.len() >= MIN_MOVABLE_NODES {
		Ok(LayoutCandidates { auto_zones, movable })
	} else {
		Err(candidates.iter().filter(|node| is_locked(node)).map(|node| node.id.clone()).collect())
	}
}

const MIN_MOVABLE_NODES: usize = 3;
/// Past this many wires, a second search after turning nodes takes too long.
const MAX_WIRES_FOR_SECOND_SEARCH: usize = 200;

fn runs_sideways(zone: &str) -> bool {
	grid_cell(zone).is_some_and(|cell| cell.runs_sideways)
}

fn zone_name<'a>(zones: &'a ZoneMap, id: &str) -> Option<&'a str> {
	zones.get(id).map(|zone| zone.as_str())
}

/// Blocks for the compact search: zones the options name, one each, then the areas, then clusters of whatever's left.
fn compact_blocks(
	options: &LayoutOptions,
	movable: &[&DiagramNode],
	boxes: &[RNode],
	collapsed: &CollapsedDiagram,
	zones: &ZoneMap,
	areas: &AreaLayout,
) -> Vec<Block> {
	let templates = if options.zones.is_empty() { Vec::new() } else { zone_templates(&options.zones) };
	let in_areas: JsSet<String> = areas.root_members.iter().flatten().cloned().collect();
	let mut zone_members: Vec<Vec<String>> = vec![Vec::new(); templates.len()];
	let mut unzoned: Vec<&DiagramNode> = Vec::new();
	for &node in movable {
		if in_areas.contains(&node.id) {
			continue;
		}
		let assigned = options.assignments.get(&node.id).and_then(|zone| templates.iter().position(|template| template.id == *zone));
		let zone = zone_name(zones, &node.id).unwrap_or(FALLBACK_ZONE);
		let claimed = assigned
			.or_else(|| templates.iter().position(|template| template.absorbs.iter().any(|absorbed| absorbed == zone)))
			.or_else(|| templates.iter().position(|template| template.catch_all));
		match claimed {
			Some(template) => zone_members[template].push(node.id.clone()),
			None => unzoned.push(node),
		}
	}
	let excluded: JsSet<String> = zone_members.iter().flatten().cloned().collect();
	let wires = &collapsed.routing_wires;
	let clusters = cluster_nodes(&unzoned, wires, zones, &excluded, &areas.root_members);
	let roots: JsSet<String> = movable.iter().filter(|node| matches!(zone_name(zones, &node.id), Some("distribution" | "inverter-distribution"))).map(|node| node.id.clone()).collect();

	let mut blocks = Vec::new();
	for (template, members) in templates.iter().zip(&zone_members) {
		if members.is_empty() {
			continue;
		}
		let sideways = runs_sideways(&template.id);
		blocks.push(
			BlockSpec {
				interior: zone_interior(&template.id, template.band, members, boxes, wires, &roots, sideways),
				members: members.clone(),
				id: template.id.clone(),
				area: None,
				template: Some(template.clone()),
				band: template.band,
				padding: &ZONE_PADDING,
				runs_sideways: sideways,
				snap_inside: false,
			}
			.into_block(),
		);
	}
	let zone_of = |id: &str| zone_name(zones, id);
	for (position, &root) in areas.roots.iter().enumerate() {
		let members = &areas.root_members[position];
		let dominant = dominant_zone_template(members, zone_of);
		let sideways = runs_sideways(&dominant.id);
		let laid_out = areas.interiors.get(&root);
		let interior = match laid_out {
			Some(interior) => Interior { positions: interior.member_offsets.clone(), width: interior.width, height: interior.height },
			None => zone_interior(&dominant.id, dominant.band, members, boxes, wires, &roots, sideways),
		};
		blocks.push(
			BlockSpec {
				interior,
				members: members.clone(),
				id: format!("area:{}", areas.areas[root].id),
				area: Some(root),
				template: None,
				band: dominant.band,
				padding: &ZONE_PADDING,
				runs_sideways: sideways,
				snap_inside: laid_out.is_some(),
			}
			.into_block(),
		);
	}
	for (index, members) in clusters.iter().enumerate() {
		let dominant = dominant_zone_template(members, zone_of);
		let sideways = runs_sideways(&dominant.id);
		blocks.push(
			BlockSpec {
				interior: zone_interior(&dominant.id, dominant.band, members, boxes, wires, &roots, sideways),
				members: members.clone(),
				id: format!("cluster-{index}"),
				area: None,
				template: None,
				band: dominant.band,
				padding: &CLUSTER_PADDING,
				runs_sideways: sideways,
				snap_inside: false,
			}
			.into_block(),
		);
	}
	blocks
}

/// A block again after nodes have turned: members keep their centres, are pushed apart if they now overlap, and the block
/// fits around them. Gives the block and how far the top left of its contents moved. Areas with their own layout don't change.
fn refit_block(block: &Block, old_nodes: &[RNode], boxes: &[RNode], wires: &[RWire]) -> (Block, Point) {
	if block.snap_inside {
		return (block.clone(), Point { x: 0.0, y: 0.0 });
	}
	let members: Vec<&RNode> = block.members.iter().filter_map(|id| find_node(boxes, id)).collect();
	let member_ids: JsSet<String> = block.members.iter().cloned().collect();
	let local_wires: Vec<RWire> =
		wires.iter().filter(|wire| member_ids.contains(&wire.source_node_id) && member_ids.contains(&wire.target_node_id) && wire.source_node_id != wire.target_node_id).cloned().collect();
	let constraints = wire_constraints(boxes, &local_wires, Some(&member_ids));

	let (mut xs, mut ys): (JsMap<String, f64>, JsMap<String, f64>) = (JsMap::default(), JsMap::default());
	for node in &members {
		let Some(offset) = block.member_offsets.get(&node.id) else {
			continue;
		};
		let (mut x, mut y) = (offset.x, offset.y);
		if let Some(old) = find_node(old_nodes, &node.id) {
			let (before, after) = (node_aabb(old, 0.0), node_aabb(node, 0.0));
			y += (before.height - after.height) * 0.5;
			x += (before.width - after.width) * 0.5;
		}
		xs.insert(node.id.clone(), x);
		ys.insert(node.id.clone(), y);
	}
	let axis = if block.runs_sideways { SeparationAxis::Y } else { SeparationAxis::X };
	let no_slots = JsMap::default();
	let (xs, ys) = pack_apart(&members, &xs, &ys, &constraints.aligned_pairs, axis, 50.0, &no_slots);
	let (xs, ys) = push_past_earlier(&members, xs, ys, block.runs_sideways, 50.0, &no_slots);
	let (xs, ys) = if block.template.is_some() { (xs, ys) } else { widen_busy_gaps(&members, wires, xs, ys) };

	let position = |positions: &JsMap<String, f64>, id: &str| positions.get(id).copied().unwrap_or(0.0);
	let min_x = members.iter().fold(f64::INFINITY, |min, node| math_min(min, position(&xs, &node.id)));
	let min_y = members.iter().fold(f64::INFINITY, |min, node| math_min(min, position(&ys, &node.id)));
	let shift = if min_x.is_finite() && min_y.is_finite() { Point { x: min_x, y: min_y } } else { Point { x: 0.0, y: 0.0 } };

	let interior = normalised(&members, &xs, &ys);
	let mut refitted = block.clone();
	refitted.width = interior.width + block.padding_left + block.padding_left;
	refitted.height = interior.height + block.padding_top + block.padding_bottom;
	refitted.content_width = interior.width;
	refitted.content_height = interior.height;
	refitted.member_offsets = interior.positions;
	(refitted, shift)
}

fn same_rotations(first: &JsMap<String, f64>, second: &JsMap<String, f64>) -> bool {
	first.len() == second.len() && first.iter().all(|(id, rotation)| second.get(id).is_some_and(|other| rotation == other))
}

/// The diagram laid out as compactly as the search can, with nodes turned to suit their wires, and searched again if turning
/// them changed anything.
fn lay_out_compact(
	diagram: &Diagram,
	routing: &RoutingDiagram,
	options: &LayoutOptions,
	zones: &ZoneMap,
	collapsed: &CollapsedDiagram,
	areas: &AreaLayout,
	plans: &[OrientationPlan],
	skipped: Vec<String>,
) -> LayoutOutcome {
	let rotations = changed_rotations(&routing.nodes, &areas.rotations);
	let rotated = apply_rotations(&routing.nodes, &areas.rotations);
	let boxes = with_assemblies_as_boxes(&rotated, collapsed);
	let candidates = match layout_candidates(collapsed) {
		Ok(candidates) => candidates,
		Err(locked) => return LayoutOutcome::nothing_done(locked, None),
	};
	let blocks = compact_blocks(options, &candidates.movable, &boxes, collapsed, zones, areas);
	let mut context = LayoutContext {
		block_ports: BlockPorts::default(),
		movable: candidates.movable.iter().map(|node| node.id.clone()).collect(),
		excluded: candidates.auto_zones,
		diagram,
		wires: &routing.wires,
		collapsed,
		areas,
		nodes: boxes,
		all_nodes: rotated,
		blocks,
	};
	context.index_block_ports();

	let wire_count = routing.wires.len();
	let Some(first) = place_compact(&context, wire_count, None) else {
		return LayoutOutcome::nothing_done(skipped, None);
	};
	let built_in = built_in_zone_templates();
	let runs_across = |id: &str| runs_across_in_zone(id, zones, &built_in);
	let turned = orient_nodes(plans, &first.judged.nodes, &routing.wires, &runs_across);
	let mut merged = areas.rotations.clone();
	for (id, rotation) in &turned {
		merged.insert(id.clone(), *rotation);
	}
	let new_rotations = changed_rotations(&routing.nodes, &merged);
	if same_rotations(&new_rotations, &rotations) || wire_count > MAX_WIRES_FOR_SECOND_SEARCH {
		return finish_placement(&context, rotations, first.judged, first.candidates, skipped, true);
	}

	let all_nodes = apply_rotations(&routing.nodes, &merged);
	let boxes = with_assemblies_as_boxes(&all_nodes, collapsed);
	let (blocks, shifts): (Vec<Block>, Vec<Point>) = context.blocks.iter().map(|block| refit_block(block, &context.nodes, &boxes, &collapsed.routing_wires)).unzip();
	let mut second_context = LayoutContext {
		block_ports: BlockPorts::default(),
		movable: context.movable.clone(),
		excluded: context.excluded.clone(),
		diagram,
		wires: &routing.wires,
		collapsed,
		areas,
		nodes: boxes,
		all_nodes,
		blocks,
	};
	second_context.index_block_ports();
	let positions: Vec<Point> = first.judged.block_rects.iter().zip(&shifts).map(|(rect, shift)| Point { x: rect.x + shift.x, y: rect.y + shift.y }).collect();
	let warm_start = WarmStart { positions: &positions, reference_cost: first.cost };
	match place_compact(&second_context, wire_count, Some(&warm_start)) {
		Some(second) => {
			let total = first.candidates + second.candidates;
			if first.judged.score.score > second.judged.score.score {
				finish_placement(&second_context, new_rotations, second.judged, total, skipped, true)
			} else {
				finish_placement(&context, rotations, first.judged, total, skipped, true)
			}
		}
		None => finish_placement(&context, rotations, first.judged, first.candidates, skipped, true),
	}
}

/// The template's blocks for this arrangement of rotations: one for each of its boxes that has something in it, then the areas.
fn template_blocks(
	options: &LayoutOptions,
	templates: &[ZoneTemplate],
	movable: &[&DiagramNode],
	boxes: &[RNode],
	collapsed: &CollapsedDiagram,
	zones: &ZoneMap,
	areas: &AreaLayout,
) -> (Vec<Block>, JsSet<String>) {
	let in_areas: JsSet<String> = areas.root_members.iter().flatten().cloned().collect();
	let adjacency = node_adjacency(&collapsed.nodes, &collapsed.wires);
	let groups = group_by_zone(movable, &in_areas, options, templates, zones, &adjacency);
	let hub_members: JsSet<String> = ["distribution", "inverter-distribution"].iter().filter_map(|key| groups.get(*key)).flat_map(|group| group.members.iter().cloned()).collect();
	let wires = &collapsed.routing_wires;
	let mut held: JsSet<String> = JsSet::default();
	let mut blocks = Vec::new();
	for (key, group) in &groups {
		let members: Vec<&RNode> = group.members.iter().filter_map(|id| find_node(boxes, id)).collect();
		let (spacing, gap) = if key == "dc-loads" || key == "ac" { (240.0, 120.0) } else { (80.0, 40.0) };
		let interior_options = InteriorOptions {
			spacing,
			gap,
			separation: match grid_cell(key) {
				Some(cell) if cell.runs_sideways => SeparationAxis::Y,
				Some(_) => SeparationAxis::X,
				None => SeparationAxis::Shorter,
			},
			arrange_groups: true,
			tidy_lines: false,
			widen_busy_gaps: false,
		};
		let rules = zone_interior_rules(&ZoneScope { zone: key, nodes: &members, all_nodes: boxes, wires, roots: &hub_members, band: group.template.band, template: true });
		held.extend(rules.held_nodes.iter().cloned());
		blocks.push(
			BlockSpec {
				interior: template_zone_interior(key, &members, boxes, wires, &interior_options, &rules),
				members: group.members.clone(),
				id: key.clone(),
				area: None,
				template: Some(group.template.clone()),
				band: group.template.band,
				padding: &GRID_ZONE_BOX_PADDING,
				runs_sideways: runs_sideways(key),
				snap_inside: false,
			}
			.into_block(),
		);
	}
	let roots: JsSet<String> = movable.iter().filter(|node| matches!(zone_name(zones, &node.id), Some("distribution" | "inverter-distribution"))).map(|node| node.id.clone()).collect();
	let zone_of = |id: &str| zone_name(zones, id);
	for (position, &root) in areas.roots.iter().enumerate() {
		let members = &areas.root_members[position];
		let dominant = dominant_zone_template(members, zone_of);
		let sideways = runs_sideways(&dominant.id);
		let laid_out = areas.interiors.get(&root);
		let interior = match laid_out {
			Some(interior) => Interior { positions: interior.member_offsets.clone(), width: interior.width, height: interior.height },
			None => zone_interior(&dominant.id, dominant.band, members, boxes, wires, &roots, sideways),
		};
		blocks.push(
			BlockSpec {
				interior,
				members: members.clone(),
				id: format!("area:{}", areas.areas[root].id),
				area: Some(root),
				template: None,
				band: dominant.band,
				padding: &GRID_ZONE_PADDING,
				runs_sideways: sideways,
				snap_inside: laid_out.is_some(),
			}
			.into_block(),
		);
	}
	(blocks, held)
}

/// The most times the template layout turns nodes and lays out again, waiting for the turns to settle.
const MAX_TEMPLATE_PASSES: usize = 3;

/// The diagram laid out on the fixed grid of zones. Where nodes end up changes how they should turn, which changes how big
/// their zones are, so this goes round until that settles, then takes whichever pass routes best.
fn lay_out_template(
	diagram: &Diagram,
	routing: &RoutingDiagram,
	options: &LayoutOptions,
	zones: &ZoneMap,
	collapsed: &CollapsedDiagram,
	areas: &AreaLayout,
	plans: &[OrientationPlan],
	skipped: Vec<String>,
) -> LayoutOutcome {
	let templates = zone_templates(&options.zones);
	let runs_across = |id: &str| runs_across_in_zone(id, zones, &templates);
	let merged_with_areas = |rotations: &JsMap<String, f64>| {
		let mut merged = areas.rotations.clone();
		for (id, rotation) in rotations {
			merged.insert(id.clone(), *rotation);
		}
		merged
	};

	let mut starting = starting_rotations(plans, &routing.nodes, &runs_across);
	point_fuses_down(plans, &routing.nodes, &routing.wires, &mut starting);
	let mut merged = merged_with_areas(&starting);
	let mut passes = Vec::new();
	for _ in 0..MAX_TEMPLATE_PASSES {
		let rotations = changed_rotations(&routing.nodes, &merged);
		let all_nodes = apply_rotations(&routing.nodes, &merged);
		let boxes = with_assemblies_as_boxes(&all_nodes, collapsed);
		let candidates = match layout_candidates(collapsed) {
			Ok(candidates) => candidates,
			Err(locked) => return LayoutOutcome::nothing_done(locked, None),
		};
		let (blocks, held) = template_blocks(options, &templates, &candidates.movable, &boxes, collapsed, zones, areas);
		let mut context = LayoutContext {
			block_ports: BlockPorts::default(),
			movable: candidates.movable.iter().filter(|node| !held.contains(&node.id)).map(|node| node.id.clone()).collect(),
			excluded: candidates.auto_zones,
			diagram,
			wires: &routing.wires,
			collapsed,
			areas,
			nodes: boxes,
			all_nodes,
			blocks,
		};
		let positions = fit_blocks_to_grid(&mut context.blocks);
		context.index_block_ports();
		let placement = place_blocks(&context, &positions);
		let placed = with_positions(&context.all_nodes, &placement.positions);
		let mut turned = orient_nodes(plans, &placed, &routing.wires, &runs_across);
		point_fuses_down(plans, &routing.nodes, &routing.wires, &mut turned);
		let next = merged_with_areas(&turned);
		let settled = same_rotations(&next, &merged);
		passes.push((context, rotations, placement));
		if settled {
			passes.drain(..passes.len() - 1);
			break;
		}
		merged = next;
	}

	let pass_count = passes.len();
	let mut best = None;
	for (context, rotations, placement) in passes {
		let judged = judge_placement(&context, placement);
		let is_better = match &best {
			None => true,
			Some((_, _, leader)) => {
				let leader: &crate::layout::place_compact::JudgedPlacement = leader;
				judged.score.score < leader.score.score
			}
		};
		if is_better {
			best = Some((context, rotations, judged));
		}
	}
	match best {
		Some((context, rotations, judged)) => finish_placement(&context, rotations, judged, pass_count, skipped, false),
		None => LayoutOutcome::nothing_done(skipped, None),
	}
}

/// What `auto_layout` does, which also lays out the insides of areas as diagrams of their own.
pub fn lay_out(diagram: &Diagram, routing: &RoutingDiagram, options: &LayoutOptions, depth: u32) -> LayoutOutcome {
	let zones = classify_zones(&diagram.nodes, &diagram.wires);
	let skipped: Vec<String> = diagram.nodes.iter().filter(|node| !is_decoration(node) && node.data.extra.get("locked").is_some_and(value_is_truthy)).map(|node| node.id.clone()).collect();
	let collapsed = collapse_assemblies(diagram, &routing.nodes, &routing.wires);
	let areas = lay_out_areas(diagram, routing, &collapsed, depth);
	let mut plans = orientation_plans(diagram, routing);
	plans.retain(|plan| !areas.interior_nodes.contains(&plan.node_id));
	if options.template {
		return lay_out_template(diagram, routing, options, &zones, &collapsed, &areas, &plans, skipped);
	}
	lay_out_compact(diagram, routing, options, &zones, &collapsed, &areas, &plans, skipped)
}
