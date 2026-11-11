//! What each part is to the simulation, and which circuit each port and wire belongs to.

use crate::capabilities::{Capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Port, PortRole};
use crate::simulation::spec_facts;
use crate::switch_topology::topology_of;
use crate::tables::archetypes::Archetype;

/// The circuit a port or wire is on. `Open` is an unlabelled "OPEN" port, which takes what wiring says it is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Circuit {
	Dc,
	Pv,
	/// An AC source with no named line, such as a wind turbine's wild output.
	WildAc,
	L1,
	L2,
	L3,
}

impl Circuit {
	/// `L` and `L1` are the same line. Only positive and line conductors carry a circuit.
	pub fn from_conductor(conductor: &str) -> Option<Circuit> {
		match conductor {
			"DC+" => Some(Circuit::Dc),
			"PV+" => Some(Circuit::Pv),
			"L" | "L1" => Some(Circuit::L1),
			"L2" => Some(Circuit::L2),
			"L3" => Some(Circuit::L3),
			_ => None,
		}
	}

	pub fn is_line(self) -> bool {
		matches!(self, Circuit::L1 | Circuit::L2 | Circuit::L3)
	}
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NodeKind {
	Source,
	Storage,
	Converter,
	Distribution,
	Switch,
	Protection,
	Load,
	Junction,
	Passive,
}

impl NodeKind {
	pub fn as_str(self) -> &'static str {
		match self {
			NodeKind::Source => "source",
			NodeKind::Storage => "storage",
			NodeKind::Converter => "converter",
			NodeKind::Distribution => "distribution",
			NodeKind::Switch => "switch",
			NodeKind::Protection => "protection",
			NodeKind::Load => "load",
			NodeKind::Junction => "junction",
			NodeKind::Passive => "passive",
		}
	}
}

/// Node types that are drawings on the diagram, not parts.
const DECORATION_TYPES: [&str; 7] = ["rect", "circle", "triangle", "line", "text", "area", "image"];

pub fn is_decoration(node: &DiagramNode) -> bool {
	node.node_type.as_deref().is_some_and(|node_type| DECORATION_TYPES.contains(&node_type))
}

/// A busbar on the negative side, which by convention carries no circuit of its own.
pub fn is_negative_busbar(node: &DiagramNode, capabilities: &Capabilities) -> bool {
	matches!(node.component_key(), "negative-busbar" | "blue-sea-2300-neg" | "pv-negative-busbar")
		|| (capabilities.is_busbar && node.data.label.as_deref().is_some_and(|label| label.to_lowercase().contains("negative")))
}

/// Busbars, fuse boxes and anything else whose job is to share a supply out.
pub fn is_distribution(node: &DiagramNode, capabilities: &Capabilities) -> bool {
	capabilities.is_busbar
		|| capabilities.is_fuse_box
		|| capabilities.is_fused_busbar
		|| capabilities.is_lynx_distributor
		|| capabilities.is_lynx_power_in
		|| capabilities.is_direct_connect_bus
		|| capabilities.is_ac_distribution_panel
		|| capabilities.is_pv_combiner
		|| capabilities.is_din_rail
		|| spec_facts::is_consumer_unit(node)
		|| node.effective_archetype() == Some(Archetype::ConsumerUnit)
}

/// The circuit a port is on, or `None` for a port the simulation ignores: a custom port, a negative or a signal.
///
/// A panel's `PV-` counts as its PV circuit, since series strings run through it.
pub fn port_circuit(port: &Port, is_solar_panel: bool, open_ports: &OpenPorts) -> Option<Circuit> {
	if port.custom.is_some() {
		return None;
	}
	let port_type = port.port_type.as_deref().filter(|port_type| !port_type.is_empty())?;
	match port_type {
		"PV-" => is_solar_panel.then_some(Circuit::Pv),
		"OPEN" => open_ports.get(&port.id).copied(),
		_ => Circuit::from_conductor(port_type),
	}
}

/// What wiring made of a node's OPEN ports.
pub type OpenPorts = std::collections::HashMap<String, Circuit>;

/// A switch with no port on it yet to connect is still a part: the kind comes from what it is.
pub fn node_kind(node: &DiagramNode, capabilities: &Capabilities, ports: &[(&Port, Circuit)]) -> NodeKind {
	if ports.is_empty() || is_decoration(node) || is_negative_busbar(node, capabilities) {
		return NodeKind::Passive;
	}
	let archetype = node.effective_archetype();
	if capabilities.is_battery {
		return NodeKind::Storage;
	}
	if capabilities.is_solar_panel
		|| archetype == Some(Archetype::Ignition)
		|| capabilities.is_shore_power
		|| capabilities.is_alternator
		|| capabilities.is_dc_generator
		|| capabilities.is_wind_turbine
		|| capabilities.is_hydro_generator
		|| capabilities.is_marine_engine
	{
		return NodeKind::Source;
	}
	if capabilities.is_vsr || (capabilities.is_selector_switch && topology_of(node).is_some()) {
		return NodeKind::Switch;
	}
	let is_junction = capabilities.is_wire_junction;
	if ports.len() != 1 && (capabilities.is_isolation_switch || capabilities.is_pass_through_control) && !is_junction {
		return NodeKind::Switch;
	}
	if ports.len() != 1 && matches!(archetype, Some(Archetype::DcBreaker | Archetype::Mcb | Archetype::RcdRcbo)) {
		return NodeKind::Switch;
	}
	if is_distribution(node, capabilities) || capabilities.is_comb_busbar {
		return NodeKind::Distribution;
	}
	if capabilities.is_shunt {
		let in_line = ports.len() != 1
			&& ports.iter().any(|(port, circuit)| *circuit == Circuit::Dc && port.role.is_some_and(|role| matches!(role, PortRole::In | PortRole::Out | PortRole::Load | PortRole::Bat)));
		if !in_line {
			return NodeKind::Passive;
		}
		return if spec_facts::shunt_is_bms(node) { NodeKind::Switch } else { NodeKind::Distribution };
	}
	if archetype == Some(Archetype::IsolationTransformer)
		|| capabilities.is_inverter
		|| capabilities.is_inverter_charger
		|| capabilities.is_charge_controller
		|| capabilities.is_acdc_charger
		|| capabilities.is_dcdc_charger
		|| capabilities.is_integrated_power_system
		|| capabilities.is_ats
		|| capabilities.is_hydro_converter
		|| capabilities.is_wind_charge_controller
	{
		return NodeKind::Converter;
	}
	if capabilities.is_dc_fuse_or_breaker
		|| capabilities.is_inline_fuse
		|| capabilities.is_ac_protection
		|| spec_facts::is_protection_device(node)
		|| archetype == Some(Archetype::Spd)
	{
		return NodeKind::Protection;
	}
	if is_junction || capabilities.is_mc4_connector || capabilities.is_chassis_ground {
		return NodeKind::Junction;
	}
	NodeKind::Load
}

/// Capabilities are read often enough during lowering that callers keep them, but this is the one place they're taken.
pub fn capabilities(node: &DiagramNode) -> Capabilities {
	node_capabilities(node)
}
