//! Which nodes layout may turn to suit their wires, and how each should end up facing.

use crate::capabilities::node_capabilities;
use crate::diagram::{Diagram, DiagramNode};
use crate::jsinterop::value_is_truthy;
use crate::layout::areas::{OrientationPlan, OrientationPorts, SideRequirement, best_rotation, find_zone_template};
use crate::layout::classify::{ZoneMap, is_power_type};
use crate::layout::interior::fuse_feeds;
use crate::layout::{FALLBACK_ZONE, ZoneBand, ZoneFlow, ZoneTemplate};
use crate::routing::geometry::{Side, find_node};
use crate::routing::js_collections::{JsMap, JsSet};
use crate::routing::bundle_model::RoutingDiagram;
use crate::routing::model::{RNode, RPort, RWire};
use crate::simulation::classify::is_decoration;

fn is_flag_set(node: &DiagramNode, flag: &str) -> bool {
	node.data.extra.get(flag).is_some_and(value_is_truthy)
}

/// Whether a wire of `direct` kind holds this node against whatever it's joined to.
fn is_directly_joined(node_id: &str, wires: &[RWire]) -> bool {
	wires.iter().any(|wire| wire.connection_type.as_deref() == Some("direct") && (wire.source_node_id == node_id || wire.target_node_id == node_id))
}

/// Ports that carry power and say which side of the node they're on count, others don't.
fn power_ports(node: &RNode) -> Vec<&RPort> {
	node.ports.iter().filter(|port| !port.is_custom && port.kind.as_deref().is_some_and(|kind| !kind.is_empty() && is_power_type(kind))).collect()
}

/// `L` and `L1` are one conductor type here.
fn conductor_group(kind: &str) -> &str {
	if matches!(kind, "L" | "L1") { "L" } else { kind }
}

fn are_opposite_sides(first: &str, second: &str) -> bool {
	matches!((first, second), ("left", "right") | ("right", "left") | ("top", "bottom") | ("bottom", "top"))
}

/// The first conductor type whose ports sit on exactly two sides, and those opposite each other. Current goes in on one and
/// out of the other, in the order the ports came.
fn through_ports(ports: &[&RPort]) -> Option<OrientationPorts> {
	let mut groups: JsMap<&str, JsMap<&str, Vec<String>>> = JsMap::default();
	for port in ports {
		let (Some(kind), Some(side)) = (port.kind.as_deref(), port.side.as_deref()) else {
			continue;
		};
		groups.entry(conductor_group(kind)).or_default().entry(side).or_default().push(port.id.clone());
	}
	for sides in groups.values() {
		if sides.len() != 2 {
			continue;
		}
		let mut sides = sides.iter();
		let (Some((first, input)), Some((second, output))) = (sides.next(), sides.next()) else {
			continue;
		};
		if are_opposite_sides(first, second) {
			return Some(OrientationPorts::Through { input: input.clone(), output: output.clone() });
		}
	}
	None
}

/// Every port faces the same way, so the node can face what they're wired to.
fn facing_ports(ports: &[&RPort]) -> Option<OrientationPorts> {
	let sides: JsSet<&str> = ports.iter().filter_map(|port| port.side.as_deref()).collect();
	(sides.len() == 1).then(|| OrientationPorts::Facing(ports.iter().map(|port| port.id.clone()).collect()))
}

/// The nodes worth turning, and how. Buses and things that distribute are left as they're drawn, and so is anything fixed to
/// something else. Alternators face what they feed. Fuses, switches and the like sit in line with their wires.
pub fn orientation_plans(diagram: &Diagram, routing: &RoutingDiagram) -> Vec<OrientationPlan> {
	let mut plans = Vec::new();
	for node in &diagram.nodes {
		if is_decoration(node) || is_flag_set(node, "locked") || is_flag_set(node, "attachedToId") || is_directly_joined(&node.id, &routing.wires) {
			continue;
		}
		let Some(routing_node) = find_node(&routing.nodes, &node.id) else {
			continue;
		};
		let capabilities = node_capabilities(node);
		if capabilities.is_busbar
			|| capabilities.is_fuse_box
			|| capabilities.is_fused_busbar
			|| capabilities.is_lynx_distributor
			|| capabilities.is_lynx_power_in
			|| capabilities.is_selector_switch
			|| capabilities.is_wire_junction
		{
			continue;
		}
		let ports = power_ports(routing_node);
		if ports.is_empty() {
			continue;
		}
		let in_line = capabilities.is_inline_fuse
			|| capabilities.is_dc_fuse_or_breaker
			|| capabilities.is_isolation_switch
			|| capabilities.is_shunt
			|| capabilities.is_mc4_connector
			|| (capabilities.is_pass_through_control && capabilities.is_switch_or_control);
		let plan = if capabilities.is_alternator {
			facing_ports(&ports)
		} else if in_line {
			through_ports(&ports)
		} else {
			None
		};
		if let Some(ports) = plan {
			plans.push(OrientationPlan { node_id: node.id.clone(), ports });
		}
	}
	plans
}

/// Whether current should run across this node rather than down it: true in a zone that lays out in a row, unless the zone
/// is one of the columns at the edges of the diagram.
pub fn runs_across_in_zone(node_id: &str, zones: &ZoneMap, templates: &[ZoneTemplate]) -> bool {
	let zone = zones.get(node_id).map_or(FALLBACK_ZONE, |zone| zone.as_str());
	match find_zone_template(zone, templates) {
		None => true,
		Some(template) => !matches!(template.band, ZoneBand::Sources | ZoneBand::Storage) && template.flow == ZoneFlow::Row,
	}
}

/// A first guess at each plan's rotation, from nothing but which way the node's zone runs. It's what the template layout
/// starts from, before it knows where anything is.
pub fn starting_rotations(plans: &[OrientationPlan], nodes: &[RNode], runs_across: &dyn Fn(&str) -> bool) -> JsMap<String, f64> {
	let mut rotations = JsMap::default();
	for plan in plans {
		let Some(node) = find_node(nodes, &plan.node_id) else {
			continue;
		};
		let across = runs_across(&plan.node_id);
		let requirement = match &plan.ports {
			OrientationPorts::Facing(ports) => SideRequirement { ports: ports.clone(), sides: vec![if across { Side::Right } else { Side::Bottom }] },
			OrientationPorts::Through { input, output } => {
				SideRequirement { ports: input.iter().chain(output).cloned().collect(), sides: if across { vec![Side::Left, Side::Right] } else { vec![Side::Top, Side::Bottom] } }
			}
		};
		rotations.insert(plan.node_id.clone(), best_rotation(node, std::slice::from_ref(&requirement)));
	}
	rotations
}

/// Fuses fed from the bottom of a fuse box run downwards, with the side wired to the box at the top.
pub fn point_fuses_down(plans: &[OrientationPlan], nodes: &[RNode], wires: &[RWire], rotations: &mut JsMap<String, f64>) {
	for feed in fuse_feeds(nodes, wires) {
		let Some(OrientationPorts::Through { input, output }) = plans.iter().find(|plan| plan.node_id == feed.fuse_node).map(|plan| &plan.ports) else {
			continue;
		};
		let Some(node) = find_node(nodes, feed.fuse_node) else {
			continue;
		};
		let (near, far) = if input.iter().any(|port| port == feed.fuse_port) { (input, output) } else { (output, input) };
		let requirements = [SideRequirement { ports: near.clone(), sides: vec![Side::Top] }, SideRequirement { ports: far.clone(), sides: vec![Side::Bottom] }];
		rotations.insert(feed.fuse_node.to_string(), best_rotation(node, &requirements));
	}
}
