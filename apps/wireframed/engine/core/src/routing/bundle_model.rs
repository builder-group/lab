//! What a loom is made of: wires pair up into strands, and strands lie side by side in a bundle.

use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

use crate::jsinterop::{compare_strings, math_hypot, math_max, math_min, value_to_number};
use crate::layout::score::{count_crossings, route_segments, wire_final_points};
use crate::routing::geometry::{Point, compute_member_offsets, point_seg_dist, port_anchor};
use crate::routing::js_collections::{JsMap, js_sort_by};
use crate::routing::model::{BundleSpec, RNode, RWire};
use crate::routing::orth_polyline::normalize_orth_polyline;
use crate::tables::conductor_types::{self, ConductorFamily};
use crate::tables::port_types;
use crate::wire_sizing::wire_stroke_width;

/// Space between neighbouring wires of a strand.
const STRAND_WIRE_GAP: f64 = 10.0;
/// Space between neighbouring strands of a bundle.
const MEMBER_GAP: f64 = 1.0;
const DEFAULT_TIE_SPACING: f64 = 14.0;
/// How thick a wire is drawn when an end of it can't be found.
const FALLBACK_STROKE_WIDTH: f64 = 2.0;
/// A bundle's spine is checked at least this often along each segment.
const COHERENCE_SAMPLE_SPACING: f64 = 60.0;
/// A strand that strays further than this from its spine has left the bundle.
const COHERENCE_DISTANCE: f64 = 45.0;

/// One strand of a bundle: wires that run together, drawn as one.
#[derive(Clone, Debug)]
pub struct BundleMember<'a> {
	pub width: f64,
	pub offset: f64,
	pub order: f64,
	pub lead: &'a RWire,
	pub key: String,
	pub wires: Vec<&'a RWire>,
}

#[derive(Clone, Debug)]
pub struct LoomBundle<'a> {
	pub total_width: f64,
	pub tie_spacing: f64,
	pub spec: &'a BundleSpec,
	pub id: String,
	pub spec_wire_id: String,
	pub members: Vec<BundleMember<'a>>,
}

/// What groups a wire into a strand: its `parallelGroupId`, or else the pair of ports it joins, whichever way round.
pub fn strand_key(wire: &RWire) -> String {
	if let Some(group) = &wire.parallel_group_id {
		return format!("gid:{group}");
	}
	let source = format!("{}.{}", wire.source_node_id, wire.source_port_id);
	let target = format!("{}.{}", wire.target_node_id, wire.target_port_id);
	if compare_strings(&source, &target) == Ordering::Less {
		format!("ep:{source}__{target}")
	} else {
		format!("ep:{target}__{source}")
	}
}

/// Wires by strand, in order of each strand's first wire, with the wires of a strand sorted by id.
pub fn strand_groups<'a>(wires: &[&'a RWire]) -> JsMap<String, Vec<&'a RWire>> {
	let mut groups: JsMap<String, Vec<&'a RWire>> = JsMap::default();
	for &wire in wires {
		groups.entry(strand_key(wire)).or_default().push(wire);
	}
	for group in groups.values_mut() {
		js_sort_by(group, |right, left| compare_strings(&right.id, &left.id) == Ordering::Less);
	}
	groups
}

/// The port type at one end of a wire. `None` if the node or port is missing, or the port says nothing about its type.
/// A custom port is there but has no type, which is `Some(None)`.
fn wire_end_kind<'a>(nodes: &'a [RNode], node_id: &str, port_id: &str) -> Option<Option<&'a str>> {
	let node = nodes.iter().find(|node| node.id == node_id)?;
	let port = node.port(port_id)?;
	if port.is_custom {
		return Some(None);
	}
	port.kind.as_deref().filter(|kind| !kind.is_empty()).map(Some)
}

/// Which conductor a wire is drawn as. The wire's own `type` wins if it's a conductor one of its ports carries, or if
/// neither port carries one. Otherwise it goes by the ports: the one with the lower rank when both have a conductor,
/// and the source's when they tie.
fn drawn_conductor<'a>(wire_type: Option<&'a str>, source: Option<&'a str>, target: Option<&'a str>) -> Option<&'a str> {
	if let Some(stated) = wire_type.and_then(conductor_types::find) {
		let carried = source == Some(stated.id) || target == Some(stated.id);
		if carried || (source.is_none() && target.is_none()) {
			return Some(stated.id);
		}
	}
	let rank = |conductor: &str| conductor_types::find(conductor).map_or(-1, |row| i64::from(row.rank));
	match (source, target) {
		(Some(source), Some(target)) => Some(if rank(source) > rank(target) { target } else { source }),
		(source, target) => source.or(target),
	}
}

/// How thick a wire is drawn: its own `strokeWidth`, or else by its size and what it carries.
pub fn wire_draw_width(wire: &RWire, nodes: &[RNode]) -> f64 {
	if let Some(width) = wire.stroke_width {
		return width;
	}
	let source = wire_end_kind(nodes, &wire.source_node_id, &wire.source_port_id);
	let target = wire_end_kind(nodes, &wire.target_node_id, &wire.target_port_id);
	let (Some(source), Some(target)) = (source, target) else {
		return FALLBACK_STROKE_WIDTH;
	};
	let family = match (source, target) {
		(Some(source), Some(target)) => {
			let conductor_of = |kind| port_types::find(kind).and_then(|row| row.conductor);
			drawn_conductor(wire.wire_type.as_deref(), conductor_of(source), conductor_of(target))
				.and_then(conductor_types::find)
				.map(|row| row.family)
		}
		_ => None,
	};
	let class = match family {
		Some(ConductorFamily::Dc) => "thick",
		Some(ConductorFamily::Ac | ConductorFamily::Earth) => "medium",
		_ => "thin",
	};
	wire_stroke_width(class, wire.wire_size.as_ref().map_or(0.0, value_to_number))
}

/// How wide a strand is drawn: its thickest wire, and a gap's worth for each wire after the first. The wires of a
/// strand overlap once they're bundled, so this is the thickest rather than the sum.
pub fn strand_width(wires: &[&RWire], nodes: &[RNode]) -> f64 {
	let thickest = wires.iter().fold(f64::NEG_INFINITY, |thickest, wire| math_max(thickest, wire_draw_width(wire, nodes)));
	if wires.len() < 2 { thickest } else { thickest + (wires.len() - 1) as f64 * STRAND_WIRE_GAP }
}

/// The bundle made of these wires. `None` if none of them says how it's laid out, or the first that does has no spine
/// to speak of, or they all form a single strand.
fn build_bundle<'a>(id: &str, wires: &[&'a RWire], nodes: &[RNode]) -> Option<LoomBundle<'a>> {
	let spec_wire = wires.iter().find(|wire| wire.bundle_spec.is_some())?;
	let spec = spec_wire.bundle_spec.as_ref()?;
	if spec.spine.len() < 2 {
		return None;
	}
	let mut members: Vec<BundleMember<'a>> = strand_groups(wires)
		.into_iter()
		.map(|(key, wires)| {
			let lead = wires[0];
			BundleMember { width: strand_width(&wires, nodes), offset: 0.0, order: lead.bundle_order.unwrap_or(0.0), lead, key, wires }
		})
		.collect();
	if members.len() < 2 {
		return None;
	}
	// Same order, or an order that isn't a number: by the lead wire's id.
	js_sort_by(&mut members, |right, left| {
		let difference = right.order - left.order;
		if difference < 0.0 {
			true
		} else if difference > 0.0 {
			false
		} else {
			compare_strings(&right.lead.id, &left.lead.id) == Ordering::Less
		}
	});
	let widths: Vec<f64> = members.iter().map(|member| member.width).collect();
	let offsets = compute_member_offsets(&widths, MEMBER_GAP);
	for (index, member) in members.iter_mut().enumerate() {
		member.offset = offsets[index];
		member.order = index as f64;
	}
	let width_sum = widths.iter().fold(0.0, |sum, width| sum + width);
	Some(LoomBundle {
		total_width: width_sum + (members.len() as f64 - 1.0) * MEMBER_GAP,
		tie_spacing: spec.tie_spacing.unwrap_or(DEFAULT_TIE_SPACING),
		spec,
		id: id.to_string(),
		spec_wire_id: spec_wire.id.clone(),
		members,
	})
}

/// Every bundle these wires name, in order of each bundle's first wire. An empty `bundleId` names no bundle.
pub fn loom_bundles<'a>(wires: &[&'a RWire], nodes: &[RNode]) -> JsMap<String, LoomBundle<'a>> {
	let mut by_bundle: JsMap<&str, Vec<&'a RWire>> = JsMap::default();
	for &wire in wires {
		if let Some(id) = wire.bundle_id.as_deref().filter(|id| !id.is_empty()) {
			by_bundle.entry(id).or_default().push(wire);
		}
	}
	by_bundle.iter().filter_map(|(id, wires)| Some((id.to_string(), build_bundle(id, wires, nodes)?))).collect()
}

/// The points a strand has to stay close to: the spine's corners, and evenly spaced points along each of its segments.
fn spine_samples(spine: &[Point]) -> Vec<Point> {
	let mut samples = spine.to_vec();
	for segment in spine.windows(2) {
		let (start, end) = (segment[0], segment[1]);
		let (dx, dy) = (end.x - start.x, end.y - start.y);
		let inner_count = (math_hypot(dx, dy) / COHERENCE_SAMPLE_SPACING).floor();
		let mut step = 1.0;
		while step <= inner_count {
			let fraction = step / (inner_count + 1.0);
			samples.push(Point { x: start.x + dx * fraction, y: start.y + dy * fraction });
			step += 1.0;
		}
	}
	samples
}

/// A wire's route, squared off. `None` if an end of it can't be found.
pub fn normalized_route(wire: &RWire, nodes: &[RNode]) -> Option<Vec<Point>> {
	Some(normalize_orth_polyline(&raw_route(wire, nodes)?))
}

/// A wire's route as it stands, bends and all. `None` if an end of it can't be found.
pub fn raw_route(wire: &RWire, nodes: &[RNode]) -> Option<Vec<Point>> {
	let source = port_anchor(nodes, &wire.source_node_id, &wire.source_port_id)?;
	let target = port_anchor(nodes, &wire.target_node_id, &wire.target_port_id)?;
	let midpoints = wire.midpoints.as_deref().unwrap_or_default();
	let mut route = Vec::with_capacity(midpoints.len() + 2);
	route.push(source);
	route.extend(midpoints.iter().map(|midpoint| Point { x: midpoint.x, y: midpoint.y }));
	route.push(target);
	Some(route)
}

fn stays_near(wire: &RWire, samples: &[Point], nodes: &[RNode]) -> bool {
	let Some(route) = raw_route(wire, nodes) else {
		return false;
	};
	samples.iter().all(|sample| {
		let nearest = route.windows(2).fold(f64::INFINITY, |nearest, segment| {
			math_min(nearest, point_seg_dist(sample.x, sample.y, segment[0].x, segment[0].y, segment[1].x, segment[1].y))
		});
		nearest <= COHERENCE_DISTANCE
	})
}

/// The bundles whose strands still all follow their spine.
pub fn coherent_bundles<'a>(bundles: &JsMap<String, LoomBundle<'a>>, nodes: &[RNode]) -> JsMap<String, LoomBundle<'a>> {
	bundles
		.iter()
		.filter(|(_, bundle)| {
			let samples = spine_samples(&bundle.spec.spine);
			bundle.members.iter().all(|member| stays_near(member.lead, &samples, nodes))
		})
		.map(|(id, bundle)| (id.clone(), bundle.clone()))
		.collect()
}

fn flatten(points: impl IntoIterator<Item = Point>) -> Vec<f64> {
	points.into_iter().flat_map(|point| [point.x, point.y]).collect()
}

/// A diagram as the bundle exports take it.
#[derive(Deserialize)]
pub struct RoutingDiagram {
	#[serde(default)]
	pub nodes: Vec<RNode>,
	#[serde(default)]
	pub wires: Vec<RWire>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MemberGeometry<'a> {
	key: &'a str,
	wire_ids: Vec<&'a str>,
	lead_id: &'a str,
	width: f64,
	offset: f64,
	order: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BundleGeometry<'a> {
	id: &'a str,
	spec_wire_id: &'a str,
	total_width: f64,
	tie_spacing: f64,
	members: Vec<MemberGeometry<'a>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoomGeometry<'a> {
	strand_groups: Vec<(&'a str, Vec<&'a str>)>,
	lane_half_widths: Vec<(&'a str, f64)>,
	stroke_widths: Vec<(&'a str, f64)>,
	skeletons: Vec<(&'a str, Vec<f64>)>,
	final_points: Vec<(&'a str, Vec<f64>)>,
	strand_copies: Vec<(&'a str, &'a str, bool, Vec<f64>)>,
	bundles: Vec<BundleGeometry<'a>>,
	coherent_bundle_ids: Vec<&'a str>,
	crossing_count: u32,
}

/// Whether `wire` runs the opposite way to `other`, going by where `other` starts.
pub fn starts_where_it_ends(other: &RWire, wire: &RWire) -> bool {
	other.source_node_id == wire.target_node_id && other.source_port_id == wire.target_port_id
}

/// A wire's bends as `other` would follow them, so reversed if the two run opposite ways.
fn copied_bends(wire: &RWire, other: &RWire) -> Vec<Point> {
	let mut bends: Vec<Point> = wire.midpoints.as_deref().unwrap_or_default().iter().map(|midpoint| Point { x: midpoint.x, y: midpoint.y }).collect();
	if starts_where_it_ends(other, wire) {
		bends.reverse();
	}
	bends
}

fn ids<'a>(wires: &[&'a RWire]) -> Vec<&'a str> {
	wires.iter().map(|wire| wire.id.as_str()).collect()
}

/// The `loom_geometry` export.
pub fn loom_geometry(args_json: &str) -> Result<String, serde_json::Error> {
	let RoutingDiagram { nodes, wires } = serde_json::from_str(args_json)?;
	let wires: Vec<&RWire> = wires.iter().collect();

	let bundles = loom_bundles(&wires, &nodes);
	let coherent = coherent_bundles(&bundles, &nodes);
	let groups = strand_groups(&wires);

	let mut lane_half_widths: JsMap<&str, f64> = JsMap::default();
	for group in groups.values().filter(|group| group.len() > 1) {
		let half_width = (group.len() - 1) as f64 * STRAND_WIRE_GAP * 0.5;
		for wire in group {
			lane_half_widths.insert(&wire.id, half_width);
		}
	}

	let mut strand_copies = Vec::new();
	for group in groups.values() {
		for wire in group {
			for other in group {
				strand_copies.push((wire.id.as_str(), other.id.as_str(), starts_where_it_ends(other, wire), flatten(copied_bends(wire, other))));
			}
		}
	}

	let routes: Vec<(&RWire, _)> = wires
		.iter()
		.filter_map(|&wire| {
			let points = wire_final_points(wire, &nodes);
			(points.len() >= 2).then(|| (wire, route_segments(&points)))
		})
		.collect();

	serde_json::to_string(&LoomGeometry {
		strand_groups: groups.iter().map(|(key, group)| (key.as_str(), ids(group))).collect(),
		lane_half_widths: lane_half_widths.into_iter().collect(),
		stroke_widths: wires.iter().map(|wire| (wire.id.as_str(), wire_draw_width(wire, &nodes))).collect(),
		skeletons: wires
			.iter()
			.filter_map(|wire| Some((wire.id.as_str(), flatten(normalized_route(wire, &nodes)?))))
			.collect(),
		final_points: wires.iter().map(|wire| (wire.id.as_str(), flatten(wire_final_points(wire, &nodes)))).collect(),
		strand_copies,
		bundles: bundles
			.values()
			.map(|bundle| BundleGeometry {
				id: &bundle.id,
				spec_wire_id: &bundle.spec_wire_id,
				total_width: bundle.total_width,
				tie_spacing: bundle.tie_spacing,
				members: bundle
					.members
					.iter()
					.map(|member| MemberGeometry {
						key: &member.key,
						wire_ids: ids(&member.wires),
						lead_id: &member.lead.id,
						width: member.width,
						offset: member.offset,
						order: member.order,
					})
					.collect(),
			})
			.collect(),
		coherent_bundle_ids: coherent.keys().map(String::as_str).collect(),
		crossing_count: count_crossings(&routes),
	})
}
