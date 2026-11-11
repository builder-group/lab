//! Zones are `area` nodes: wires between two other things stay out of them, while a wire to something inside a zone may
//! enter it.

use std::rc::Rc;

use crate::jsinterop::{math_max, math_min};
use crate::routing::geometry::{Aabb, Point, is_routing_obstacle, node_aabb, port_anchor};
use crate::routing::js_collections::{JsMap, JsSet};
use crate::routing::model::{RNode, RWire};
use crate::routing::nest_corridors::stretch_hits_rect;

/// Keepouts land on this grid, rounded outwards.
const KEEPOUT_GRID: f64 = 5.0;
const NARROW_KEEPOUT_PADDING: f64 = 5.0;
const WIDE_KEEPOUT_PADDING: f64 = 25.0;
/// An obstacle within this of a zone's box counts as being in the zone, even if it only touches from outside.
const MEMBER_TOLERANCE: f64 = 0.5;

/// Whether this node is a zone: an `area` with a usable position and a size that's positive on both axes.
pub fn is_zone(node: &RNode) -> bool {
	let positive = |side: Option<f64>| side.is_some_and(|side| side.is_finite() && side > 0.0);
	node.node_type.as_deref() == Some("area") && node.has_finite_position() && positive(node.data.width) && positive(node.data.height)
}

/// Every zone's keepouts and members, indexed alike.
#[derive(Clone, Debug, Default)]
pub struct ZoneKeepouts {
	/// The zone's box, padded by 5.
	pub narrow: Vec<Aabb>,
	/// The zone's box, padded by 25. A wire in this band runs close to the zone without crossing it.
	pub wide: Vec<Aabb>,
	pub zone_ids: Vec<String>,
	/// For each zone, the routing obstacles overlapping it, in node order. A zone isn't its own member.
	pub members: Vec<JsSet<String>>,
}

impl ZoneKeepouts {
	/// A zone whose x or width isn't finite is left out altogether, so it has no index here. Its y and height aren't
	/// checked.
	pub fn build(nodes: &[RNode]) -> Self {
		let obstacles: Vec<(&RNode, Aabb)> = nodes.iter().filter(|node| is_routing_obstacle(node)).map(|node| (node, node_aabb(node, 0.0))).collect();

		let mut keepouts = Self::default();
		for zone in nodes.iter().filter(|node| is_zone(node)) {
			let bounds = node_aabb(zone, 0.0);
			if !bounds.x.is_finite() || !bounds.width.is_finite() {
				continue;
			}
			keepouts.narrow.push(grown_onto_grid(&bounds, NARROW_KEEPOUT_PADDING));
			keepouts.wide.push(grown_onto_grid(&bounds, WIDE_KEEPOUT_PADDING));
			keepouts.zone_ids.push(zone.id.clone());
			keepouts.members.push(
				obstacles
					.iter()
					.filter(|(obstacle, obstacle_bounds)| obstacle.id != zone.id && overlaps_with_tolerance(obstacle_bounds, &bounds))
					.map(|(obstacle, _)| obstacle.id.clone())
					.collect(),
			);
		}
		keepouts
	}

	/// The zones holding neither end of a wire, which is to say the ones it must stay out of, by index.
	pub fn zones_excluding(&self, source_node: &str, target_node: &str) -> Vec<usize> {
		(0..self.narrow.len()).filter(|&zone| self.holds_neither(zone, source_node, target_node)).collect()
	}

	pub fn holds_neither(&self, zone: usize, source_node: &str, target_node: &str) -> bool {
		!self.members[zone].contains(source_node) && !self.members[zone].contains(target_node)
	}
}

fn grown_onto_grid(bounds: &Aabb, padding: f64) -> Aabb {
	let (x, width) = grow_span_onto_grid(bounds.x, bounds.width, padding);
	let (y, height) = grow_span_onto_grid(bounds.y, bounds.height, padding);
	Aabb { x, y, width, height }
}

fn grow_span_onto_grid(start: f64, extent: f64, padding: f64) -> (f64, f64) {
	let low = ((start - padding) / KEEPOUT_GRID).floor() * KEEPOUT_GRID;
	let high = ((start + extent + padding) / KEEPOUT_GRID).ceil() * KEEPOUT_GRID;
	(low, high - low)
}

fn overlaps_with_tolerance(a: &Aabb, b: &Aabb) -> bool {
	a.x <= b.x + b.width + MEMBER_TOLERANCE
		&& a.x + a.width >= b.x - MEMBER_TOLERANCE
		&& a.y <= b.y + b.height + MEMBER_TOLERANCE
		&& a.y + a.height >= b.y - MEMBER_TOLERANCE
}

/// Which zone a node belongs to, for telling apart wires that cross between zones.
#[derive(Clone, Debug, Default)]
pub struct ZoneOwnership {
	/// Stands in for each zone: the first zone with the same id, which is itself unless ids repeat.
	pub representatives: Vec<usize>,
	/// A node in several zones belongs to the smallest. The earlier zone keeps it on a tie, and also if an area is NaN.
	pub owning_zone: JsMap<String, usize>,
}

impl ZoneOwnership {
	pub fn build(keepouts: &ZoneKeepouts) -> Self {
		let area = |zone: usize| keepouts.narrow[zone].width * keepouts.narrow[zone].height;

		let mut owning_zone: JsMap<String, usize> = JsMap::default();
		for (zone, members) in keepouts.members.iter().enumerate() {
			for member in members {
				if owning_zone.get(member).is_none_or(|&owner| area(zone) < area(owner)) {
					owning_zone.insert(member.clone(), zone);
				}
			}
		}

		let representatives = keepouts
			.zone_ids
			.iter()
			.enumerate()
			.map(|(zone, id)| keepouts.zone_ids.iter().position(|other| other == id).unwrap_or(zone))
			.collect();
		Self { representatives, owning_zone }
	}

	/// The zones of two nodes, lower first, or nothing unless both nodes are in one. It can be the same zone twice.
	pub fn zone_pair(&self, node: &str, other_node: &str) -> Option<(usize, usize)> {
		let zone = self.representatives[*self.owning_zone.get(node)?];
		let other_zone = self.representatives[*self.owning_zone.get(other_node)?];
		Some((zone.min(other_zone), zone.max(other_zone)))
	}
}

/// The automatic, unbundled wires that now run through a zone in `changed_node_ids`, a zone that holds neither of their
/// ends. Zones move as nodes do, so these wires need routing again even though neither end has moved.
pub fn wires_crossing_changed_zones(nodes: &[RNode], wires: &[Rc<RWire>], changed_node_ids: &JsSet<String>) -> JsSet<String> {
	let is_changed_zone = |id: &String| nodes.iter().find(|node| node.id == *id).is_some_and(is_zone);
	let changed_zones: JsSet<&String> = changed_node_ids.iter().filter(|id| is_changed_zone(id)).collect();
	let mut crossing = JsSet::default();
	if changed_zones.is_empty() {
		return crossing;
	}
	let keepouts = ZoneKeepouts::build(nodes);
	let moved: Vec<usize> = (0..keepouts.zone_ids.len()).filter(|&zone| changed_zones.contains(&keepouts.zone_ids[zone])).collect();
	if moved.is_empty() {
		return crossing;
	}
	for wire in wires {
		let is_bundled = wire.bundle_id.as_deref().is_some_and(|id| !id.is_empty());
		if wire.routing_mode.as_deref() == Some("manual") || is_bundled {
			continue;
		}
		let excluded: Vec<usize> = moved.iter().copied().filter(|&zone| keepouts.holds_neither(zone, &wire.source_node_id, &wire.target_node_id)).collect();
		if !excluded.is_empty() && runs_through(wire, nodes, &excluded, &keepouts) {
			crossing.insert(wire.id.clone());
		}
	}
	crossing
}

/// Whether a straight stretch of a wire's route enters one of these zones. A wire whose ports can't be found has no route.
fn runs_through(wire: &RWire, nodes: &[RNode], zones: &[usize], keepouts: &ZoneKeepouts) -> bool {
	let (Some(source), Some(target)) = (port_anchor(nodes, &wire.source_node_id, &wire.source_port_id), port_anchor(nodes, &wire.target_node_id, &wire.target_port_id)) else {
		return false;
	};
	let points: Vec<Point> = std::iter::once(source).chain(wire.midpoints.iter().flatten().map(|bend| Point { x: bend.x, y: bend.y })).chain([target]).collect();
	points.windows(2).any(|segment| {
		let (start, end) = (segment[0], segment[1]);
		let horizontal = (start.y - end.y).abs() < 1.0;
		if horizontal == ((start.x - end.x).abs() < 1.0) {
			return false;
		}
		let (at, low, high) = if horizontal { (start.y, math_min(start.x, end.x), math_max(start.x, end.x)) } else { (start.x, math_min(start.y, end.y), math_max(start.y, end.y)) };
		zones.iter().any(|&zone| stretch_hits_rect(horizontal, at, low, high, &keepouts.narrow[zone]))
	})
}

#[cfg(test)]
mod tests {
	use super::*;

	fn node(id: &str, node_type: &str, x: f64, y: f64, width: f64, height: f64) -> RNode {
		serde_json::from_value(serde_json::json!({
			"id": id, "type": node_type, "x": x, "y": y, "data": { "width": width, "height": height },
		}))
		.unwrap()
	}

	#[test]
	fn keepouts_round_outwards_after_padding() {
		let nodes = [node("zone", "area", 100.0, 100.0, 101.0, 100.0), node("inside", "panel", 150.0, 150.0, 20.0, 20.0), node("outside", "panel", 900.0, 900.0, 20.0, 20.0)];
		let keepouts = ZoneKeepouts::build(&nodes);
		assert_eq!(keepouts.narrow, [Aabb { x: 95.0, y: 95.0, width: 115.0, height: 110.0 }]);
		assert_eq!(keepouts.wide, [Aabb { x: 75.0, y: 75.0, width: 155.0, height: 150.0 }]);
		assert_eq!(keepouts.members[0].iter().collect::<Vec<_>>(), ["inside"]);
		assert_eq!(keepouts.zones_excluding("inside", "outside"), Vec::<usize>::new());
		assert_eq!(keepouts.zones_excluding("outside", "outside"), [0]);
	}

	#[test]
	fn a_node_belongs_to_its_smallest_zone() {
		let nodes = [
			node("big", "area", 0.0, 0.0, 500.0, 500.0),
			node("small", "area", 100.0, 100.0, 100.0, 100.0),
			node("both", "panel", 150.0, 150.0, 20.0, 20.0),
			node("big only", "panel", 400.0, 400.0, 20.0, 20.0),
		];
		let ownership = ZoneOwnership::build(&ZoneKeepouts::build(&nodes));
		assert_eq!(ownership.zone_pair("both", "big only"), Some((0, 1)));
		assert_eq!(ownership.zone_pair("both", "both"), Some((1, 1)));
		assert_eq!(ownership.zone_pair("both", "nowhere"), None);
	}
}
