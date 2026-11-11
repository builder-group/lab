//! Which zone of the template each node goes in, and what the template asks of the insides of particular zones.

use crate::capabilities::capabilities_for_component;
use crate::diagram::DiagramNode;
use crate::jsinterop::math_max;
use crate::layout::classify::{NodeAdjacency, ZoneMap};
use crate::layout::areas::{InteriorRules, find_zone_template};
use crate::layout::interior::{Interior, InteriorOptions, hang_fuses_below_feeds, lay_out_interior, lay_out_interior_among, line_up_left_of_far_nodes};
use crate::layout::{LayoutOptions, FALLBACK_ZONE, ZoneTemplate};
use crate::routing::geometry::Point;
use crate::routing::js_collections::{JsMap, JsSet};
use crate::routing::model::{RNode, RWire};

/// What goes in one box of the template.
#[derive(Clone, Debug)]
pub struct ZoneGroup {
	pub template: ZoneTemplate,
	pub members: Vec<String>,
}

/// Between the solar and engine sides of a shared zone.
const SOLAR_ENGINE_GUTTER: f64 = 140.0;

/// The box a zone's node goes in. It's usually the template's own, but grounds go on the side of the distribution their nodes
/// wire to, and with an inverter hub the batteries go beside it.
fn group_key(template: &ZoneTemplate, node_id: &str, own_zones: bool, batteries_beside_hub: bool, zones: &ZoneMap, adjacency: &NodeAdjacency) -> String {
	if template.id == "ground" && !own_zones {
		let on_ac_side = adjacency.get(node_id).is_some_and(|neighbours| neighbours.iter().any(|neighbour| zones.get(*neighbour).is_some_and(|zone| matches!(zone.as_str(), "ac" | "shore"))));
		return if on_ac_side { "ground-right" } else { "ground-left" }.to_string();
	}
	if batteries_beside_hub && template.id == "battery" {
		return "battery-beside-hub".to_string();
	}
	template.id.clone()
}

/// Sorts movable nodes into the template's boxes, leaving out what areas hold.
pub fn group_by_zone(
	movable: &[&DiagramNode],
	in_areas: &JsSet<String>,
	options: &LayoutOptions,
	templates: &[ZoneTemplate],
	zones: &ZoneMap,
	adjacency: &NodeAdjacency,
) -> JsMap<String, ZoneGroup> {
	let own_zones = !options.zones.is_empty();
	let batteries_beside_hub = !own_zones && zones.values().any(|zone| zone.as_str() == "inverter-distribution");
	let mut groups: JsMap<String, ZoneGroup> = JsMap::default();
	for node in movable {
		if in_areas.contains(&node.id) {
			continue;
		}
		let assigned = options.assignments.get(&node.id).and_then(|zone| templates.iter().find(|template| template.id == *zone));
		let zone = zones.get(&node.id).map_or(FALLBACK_ZONE, |zone| zone.as_str());
		let template = assigned.or_else(|| find_zone_template(zone, templates)).unwrap_or(&templates[0]);
		let key = group_key(template, &node.id, own_zones, batteries_beside_hub, zones, adjacency);
		groups.entry(key).or_insert_with(|| ZoneGroup { template: template.clone(), members: Vec::new() }).members.push(node.id.clone());
	}
	groups
}

/// What the engine side of a solar and engine zone holds: alternators and batteries, and whatever is wired directly to one,
/// short of chargers and anything with a solar port. Empty if that's everything in the zone, which then needs no split.
fn engine_side(members: &[&RNode], wires: &[RWire]) -> JsSet<String> {
	let can = |node: &RNode, test: &dyn Fn(&crate::capabilities::Capabilities) -> bool| {
		node.data.component_id.as_deref().filter(|id| !id.is_empty()).or(node.node_type.as_deref()).is_some_and(|kind| test(&capabilities_for_component(kind)))
	};
	let seeds: JsSet<String> = members.iter().filter(|node| can(node, &|caps| caps.is_battery || caps.is_alternator)).map(|node| node.id.clone()).collect();
	let mut side = seeds.clone();
	for node in members {
		if can(node, &|caps| caps.is_dcdc_charger || caps.is_charge_controller) {
			continue;
		}
		if node.ports.iter().any(|port| !port.is_custom && matches!(port.kind.as_deref(), Some("PV+" | "PV-"))) {
			continue;
		}
		let wired_to_seed = wires.iter().any(|wire| (wire.source_node_id == node.id && seeds.contains(&wire.target_node_id)) || (wire.target_node_id == node.id && seeds.contains(&wire.source_node_id)));
		if wired_to_seed {
			side.insert(node.id.clone());
		}
	}
	if side.len() == members.len() {
		side.clear();
	}
	side
}

/// Solar and engine charging share a zone, side by side, when both are there.
fn solar_engine_interior(members: &[&RNode], all_nodes: &[RNode], wires: &[RWire], options: &InteriorOptions, rules: &InteriorRules) -> Interior {
	let engine = engine_side(members, wires);
	if engine.is_empty() {
		return lay_out_interior_among(members, all_nodes, wires, options, rules);
	}
	let (engine_nodes, solar_nodes): (Vec<&RNode>, Vec<&RNode>) = members.iter().copied().partition(|node| engine.contains(&node.id));
	let engine = lay_out_interior_among(&engine_nodes, all_nodes, wires, options, rules);
	let solar = lay_out_interior_among(&solar_nodes, all_nodes, wires, options, rules);
	let solar_left = engine.width + SOLAR_ENGINE_GUTTER;
	let mut positions = engine.positions;
	for (id, position) in solar.positions {
		positions.insert(id, Point { x: solar_left + position.x, y: position.y });
	}
	Interior { positions, width: solar_left + solar.width, height: math_max(engine.height, solar.height) }
}

/// A zone's inside, for the template.
pub fn template_zone_interior(zone: &str, members: &[&RNode], all_nodes: &[RNode], wires: &[RWire], options: &InteriorOptions, rules: &InteriorRules) -> Interior {
	match zone {
		"solar-engine-charging" => solar_engine_interior(members, all_nodes, wires, options, rules),
		"ac" => line_up_left_of_far_nodes(lay_out_interior(members, all_nodes, wires, options, rules), members, all_nodes, wires, options),
		_ => hang_fuses_below_feeds(lay_out_interior(members, all_nodes, wires, options, rules), members, all_nodes, wires),
	}
}
