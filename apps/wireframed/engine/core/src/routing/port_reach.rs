//! How far in front of a port the corridor passes must stay clear.
//!
//! A run of a wire that passes close in front of another port on one of the wire's own two nodes would look connected
//! to it. Ports on other nodes don't count here: those are handled as obstacles.

use crate::routing::board_keepins::BoardKeepins;
use crate::routing::geometry::{Point, port_anchor};
use crate::routing::js_collections::{JsMap, js_sort_by};
use crate::routing::model::{RNode, RWire};

/// Reach of a port with no board around it.
const FREE_REACH: f64 = 12.0;
/// Reach of a port on a board, where wires run closer together.
const BOARD_REACH: f64 = 10.0;
/// The widest reach, which bounds how far from a track a port can matter.
const REACH_WINDOW: f64 = 12.0;
/// How close a port has to be to a wire's anchor to be that wire's own port.
const OWN_ANCHOR_TOLERANCE: f64 = 0.5;
/// A run has to pass this far inside a port's coordinate to count as passing it.
const ALONG_MARGIN: f64 = 0.5;

#[derive(Clone, Debug)]
struct ReachPort {
	position: Point,
	reach: f64,
	node_id: String,
}

#[derive(Clone, Debug)]
struct WireEnds {
	source_anchor: Option<Point>,
	target_anchor: Option<Point>,
	nodes: [String; 2],
}

/// Every port's reach, sorted both ways, and where each wire ends.
#[derive(Clone, Debug, Default)]
pub struct PortReach {
	wires: JsMap<String, WireEnds>,
	by_x: Vec<ReachPort>,
	by_y: Vec<ReachPort>,
}

impl PortReach {
	pub fn build<'a>(nodes: &[RNode], wires: impl IntoIterator<Item = &'a RWire>) -> Self {
		let boards = BoardKeepins::build(nodes);
		let mut ports = Vec::new();
		for node in nodes {
			let reach = if boards.board_of(&node.id).is_some() { BOARD_REACH } else { FREE_REACH };
			for port in &node.ports {
				if let Some(position) = port_anchor(nodes, &node.id, &port.id) {
					ports.push(ReachPort { position, reach, node_id: node.id.clone() });
				}
			}
		}
		let mut by_x = ports.clone();
		js_sort_by(&mut by_x, |right, left| right.position.x < left.position.x);
		let mut by_y = ports;
		js_sort_by(&mut by_y, |right, left| right.position.y < left.position.y);

		let mut ends = JsMap::default();
		for wire in wires {
			ends.insert(
				wire.id.clone(),
				WireEnds {
					source_anchor: port_anchor(nodes, &wire.source_node_id, &wire.source_port_id),
					target_anchor: port_anchor(nodes, &wire.target_node_id, &wire.target_port_id),
					nodes: [wire.source_node_id.clone(), wire.target_node_id.clone()],
				},
			);
		}
		Self { wires: ends, by_x, by_y }
	}

	/// Whether a run of the wire, with fixed coordinate `track` and spanning `low` to `high`, passes in front of a port
	/// on one of its own nodes that isn't where it ends.
	pub fn run_passes_port(&self, wire_id: &str, horizontal: bool, track: f64, low: f64, high: f64) -> bool {
		let Some(wire) = self.wires.get(wire_id) else {
			return false;
		};
		let (ports, across): (&[ReachPort], fn(&ReachPort) -> f64) =
			if horizontal { (&self.by_y, |port| port.position.y) } else { (&self.by_x, |port| port.position.x) };
		let first = ports.partition_point(|port| across(port) < track - REACH_WINDOW);
		for port in &ports[first..] {
			let at = across(port);
			if !(at <= track + REACH_WINDOW) {
				return false;
			}
			if !(port.reach > (at - track).abs()) {
				continue;
			}
			let along = if horizontal { port.position.x } else { port.position.y };
			if !(along > low + ALONG_MARGIN) || !(high - ALONG_MARGIN > along) {
				continue;
			}
			if !wire.nodes.contains(&port.node_id) {
				continue;
			}
			let is_own_anchor = |anchor: Option<Point>| {
				anchor.is_some_and(|anchor| {
					(anchor.x - port.position.x).abs() < OWN_ANCHOR_TOLERANCE && (anchor.y - port.position.y).abs() < OWN_ANCHOR_TOLERANCE
				})
			};
			if is_own_anchor(wire.source_anchor) || is_own_anchor(wire.target_anchor) {
				continue;
			}
			return true;
		}
		false
	}

	/// Whether moving a run from `old_track` to `new_track` puts it in front of a port it wasn't already in front of.
	pub fn move_newly_passes_port(&self, wire_id: &str, horizontal: bool, old_track: f64, new_track: f64, low: f64, high: f64) -> bool {
		self.run_passes_port(wire_id, horizontal, new_track, low, high) && !self.run_passes_port(wire_id, horizontal, old_track, low, high)
	}
}
