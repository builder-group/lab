//! What a session works out once from its diagram, so that lookups don't rescan it. `view_cache` holds the rest.

pub mod ground_landing;
pub mod view_cache;

use std::collections::HashMap;

use crate::diagram::{Diagram, DiagramNode, Port, PortRole, Wire};
use crate::tables::archetypes::Archetype;
use crate::tables::conductor_types;

/// Nodes and wires to analyse, which needn't come from the same `Diagram`. See `Session::electrical`.
#[derive(Clone, Copy, Debug)]
pub struct DiagramView<'a> {
	pub nodes: &'a [DiagramNode],
	pub wires: &'a [Wire],
}

impl<'a> From<&'a Diagram> for DiagramView<'a> {
	fn from(diagram: &'a Diagram) -> DiagramView<'a> {
		DiagramView { nodes: &diagram.nodes, wires: &diagram.wires }
	}
}

/// Indexes into the diagram. A duplicate id resolves to its first occurrence.
#[derive(Clone, Debug, Default)]
pub struct DiagramCache {
	node_at: HashMap<String, usize>,
}

impl DiagramCache {
	pub fn new(diagram: &Diagram) -> DiagramCache {
		let mut node_at = HashMap::with_capacity(diagram.nodes.len());
		for (position, node) in diagram.nodes.iter().enumerate() {
			node_at.entry(node.id.clone()).or_insert(position);
		}
		DiagramCache { node_at }
	}

	pub fn node<'a>(&self, diagram: &'a Diagram, id: &str) -> Option<&'a DiagramNode> {
		diagram.nodes.get(*self.node_at.get(id)?)
	}

	pub fn port<'a>(&self, diagram: &'a Diagram, node_id: &str, port_id: &str) -> Option<&'a Port> {
		self.node(diagram, node_id)?.port(port_id)
	}
}

/// The first wire with this id.
pub fn wire<'a>(diagram: &'a Diagram, id: &str) -> Option<&'a Wire> {
	diagram.wires.iter().find(|wire| wire.id == id)
}

/// The far end of a wire, seen from one of its nodes.
#[derive(Clone, Copy, Debug)]
pub struct WireEnd<'a> {
	pub node_id: &'a str,
	pub port_id: &'a str,
	/// The port on the near side.
	pub own_port_id: &'a str,
}

/// The far end of `wire` from `node_id`, or `None` if it doesn't touch that node. A wire from a node to itself looks at its target.
pub fn other_end<'a>(wire: &'a Wire, node_id: &str) -> Option<WireEnd<'a>> {
	if wire.source_node_id == node_id {
		Some(WireEnd { node_id: &wire.target_node_id, port_id: &wire.target_port_id, own_port_id: &wire.source_port_id })
	} else if wire.target_node_id == node_id {
		Some(WireEnd { node_id: &wire.source_node_id, port_id: &wire.source_port_id, own_port_id: &wire.target_port_id })
	} else {
		None
	}
}

/// Whether a port is of this type. A custom port never is, whatever it says.
pub fn has_port_type(port: &Port, port_type: &str) -> bool {
	port.custom.is_none() && port.port_type.as_deref() == Some(port_type)
}

/// Whether a node's port with this id is of this type.
pub fn port_is(node: &DiagramNode, port_id: &str, port_type: &str) -> bool {
	node.port(port_id).is_some_and(|port| has_port_type(port, port_type))
}

/// A wire from a GND port to a DC- port, with nothing on the wire saying it's more than that. Such a wire only states that
/// the two are common, so electrical questions leave it out of their wires. A chassis stud's wire is a real connection.
pub fn is_plain_ground_link(nodes: &[DiagramNode], wire: &Wire) -> bool {
	let source = port_in(nodes, &wire.source_node_id, &wire.source_port_id);
	let target = port_in(nodes, &wire.target_node_id, &wire.target_port_id);
	let links = |ground: Option<&Port>, negative: Option<&Port>| {
		ground.is_some_and(|port| has_port_type(port, "GND") && !port.is_chassis_stud) && negative.is_some_and(|port| has_port_type(port, "DC-"))
	};
	(links(source, target) || links(target, source)) && declared_conductor(nodes, wire).is_none()
}

/// What a wire's own type makes it, where that's different from what its ends imply.
pub fn declared_conductor<'a>(nodes: &'a [DiagramNode], wire: &'a Wire) -> Option<&'a str> {
	wire.wire_type.as_deref()?;
	let source = port_in(nodes, &wire.source_node_id, &wire.source_port_id);
	let target = port_in(nodes, &wire.target_node_id, &wire.target_port_id);
	declared_conductor_between(nodes, wire, source, target)
}

/// `declared_conductor` for a caller that has already found the wire's two ports.
pub(crate) fn declared_conductor_between<'a>(nodes: &'a [DiagramNode], wire: &'a Wire, source: Option<&'a Port>, target: Option<&'a Port>) -> Option<&'a str> {
	wire.wire_type.as_deref()?;
	let conductor = conductor_between(nodes, wire, source, target)?;
	(inferred_conductor(nodes, wire, source, target, BusNegative::Counts) != Some(conductor)).then_some(conductor)
}

/// How many conductors a wire stands for: what it says, or as many wires as run between the same two ports or share its
/// parallel group, whichever is more. Wires have to have both ends set to be counted against each other.
pub fn effective_parallel_count(wires: &[Wire], wire: &Wire) -> u32 {
	let stated = wire.parallel_count.filter(|count| *count >= 1.0 && count.is_finite()).map_or(1, |count| count.floor() as u32);
	if wires.is_empty() || wire.source_node_id.is_empty() || wire.target_node_id.is_empty() {
		return stated;
	}
	let group = parallel_group_id(wire);
	let is_parallel = |other: &&Wire| {
		let same_way = other.source_node_id == wire.source_node_id && other.source_port_id == wire.source_port_id && other.target_node_id == wire.target_node_id && other.target_port_id == wire.target_port_id;
		let reversed = other.source_node_id == wire.target_node_id && other.source_port_id == wire.target_port_id && other.target_node_id == wire.source_node_id && other.target_port_id == wire.source_port_id;
		same_way || reversed || (group.is_some() && parallel_group_id(other) == group)
	};
	stated.max(wires.iter().filter(is_parallel).count() as u32)
}

fn parallel_group_id(wire: &Wire) -> Option<&str> {
	wire.extra.get("parallelGroupId")?.as_str()
}

/// The conductor a wire carries, or `None` if nothing says, which includes any wire on a custom port.
pub fn wire_conductor<'a>(diagram: &'a Diagram, wire: &'a Wire) -> Option<&'a str> {
	conductor_among(&diagram.nodes, wire)
}

pub fn conductor_among<'a>(nodes: &'a [DiagramNode], wire: &'a Wire) -> Option<&'a str> {
	let source = port_in(nodes, &wire.source_node_id, &wire.source_port_id);
	let target = port_in(nodes, &wire.target_node_id, &wire.target_port_id);
	conductor_between(nodes, wire, source, target)
}

fn conductor_between<'a>(nodes: &'a [DiagramNode], wire: &'a Wire, source: Option<&'a Port>, target: Option<&'a Port>) -> Option<&'a str> {
	let is_custom = |port: Option<&Port>| port.is_some_and(|port| port.custom.is_some());

	// A wire can name its own conductor, if nothing about its ends contradicts that.
	if !is_custom(source)
		&& !is_custom(target)
		&& let Some(declared) = wire.wire_type.as_deref().filter(|name| conductor_types::find(name).is_some())
	{
		let source_known = known_conductor(source);
		let target_known = known_conductor(target);
		if (source_known.is_none() && target_known.is_none()) || source_known == Some(declared) || target_known == Some(declared) {
			return Some(declared);
		}
	}
	inferred_conductor(nodes, wire, source, target, BusNegative::IsReal)
}

/// Whether a bus's negative port is treated like any other negative when deciding if a wire to chassis is a bond.
#[derive(Clone, Copy, PartialEq)]
enum BusNegative {
	Counts,
	IsReal,
}

/// A port on the first node with this id.
pub fn port_in<'a>(nodes: &'a [DiagramNode], node_id: &str, port_id: &str) -> Option<&'a Port> {
	view_cache::first_node(nodes, node_id)?.port(port_id)
}

fn known_conductor(port: Option<&Port>) -> Option<&str> {
	port?.conductor.as_deref().filter(|name| conductor_types::find(name).is_some())
}

/// What the two ends say the wire is.
fn inferred_conductor<'a>(nodes: &'a [DiagramNode], wire: &'a Wire, source: Option<&'a Port>, target: Option<&'a Port>, bus_negative: BusNegative) -> Option<&'a str> {
	if source.is_some_and(|port| port.custom.is_some()) || target.is_some_and(|port| port.custom.is_some()) {
		return None;
	}
	let conductor = match (known_conductor(source), known_conductor(target)) {
		(Some(a), Some(b)) if a != b => {
			let rank = |name: &str| conductor_types::find(name).map_or(u32::MAX, |row| row.rank);
			if rank(a) > rank(b) { b } else { a }
		}
		(Some(a), _) => a,
		(None, Some(b)) => b,
		(None, None) => return None,
	};
	match conductor {
		"EARTH" if is_negative_earth_bond(nodes, wire, source, target, bus_negative) => Some("DC-"),
		"PV+" if is_pv_pair_return(source, target) => Some("PV-"),
		other => Some(other),
	}
}

/// A negative conductor bonded to a chassis ground is sized and drawn as DC-, not as an earth wire. A bus usually doesn't
/// count: its bonding wire is a real earth.
fn is_negative_earth_bond(nodes: &[DiagramNode], wire: &Wire, source: Option<&Port>, target: Option<&Port>, bus_negative: BusNegative) -> bool {
	let is_negative_non_bus = |port: &Port| port.conductor.as_deref() == Some("DC-") && (bus_negative == BusNegative::Counts || port.role != Some(PortRole::Bus));
	let is_chassis = |node_id: &str| view_cache::first_node(nodes, node_id).is_some_and(|node| node.archetype_of_component() == Some(Archetype::ChassisGround));
	let (Some(source), Some(target)) = (source, target) else { return false };
	if source.is_ground() && is_negative_non_bus(target) && is_chassis(&wire.source_node_id) {
		return true;
	}
	target.is_ground() && is_negative_non_bus(source) && is_chassis(&wire.target_node_id)
}

/// PV+ joined to PV- by one wire is the return side.
fn is_pv_pair_return(source: Option<&Port>, target: Option<&Port>) -> bool {
	let (Some(source), Some(target)) = (source, target) else { return false };
	let (Some(a), Some(b)) = (source.port_type.as_deref(), target.port_type.as_deref()) else { return false };
	matches!((a, b), ("PV+", "PV-") | ("PV-", "PV+"))
}
