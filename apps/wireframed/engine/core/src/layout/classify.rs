//! Which zone of the system each node belongs in, for layout to group by.
//!
//! Most nodes are placed by what they are. Those that could sit in more than one zone take the zone of what they're wired
//! to, spreading out from the placed nodes along the conductors, and whatever that leaves goes by a vote of its neighbours.

use std::collections::BTreeMap;

use crate::capabilities::{Capabilities, node_capabilities};
use crate::diagram::{Diagram, DiagramNode, Port, Wire};
use crate::diagram_cache::{has_port_type, other_end, port_in};
use crate::layout::coords::Zone;
use crate::routing::js_collections::{JsMap, JsSet};
use crate::simulation::classify::is_decoration;
use crate::tables::archetypes::Archetype;
use crate::tables::{conductor_types, port_types};

/// Each node's zone by id, in the order the nodes were first placed. Decorations aren't in it.
pub type ZoneMap = JsMap<String, Zone>;

/// The nodes a node shares a wire with, by id, in the order of the wires. Every node has an entry, decorations too.
pub type NodeAdjacency<'a> = JsMap<&'a str, JsSet<&'a str>>;

/// How many times undecided nodes get to look at their neighbours again, as each round can decide nodes for the next.
const VOTE_ROUNDS: usize = 3;

const SHORE_OR_AC: Drawn = Drawn::Within { allowed: &[Zone::Shore, Zone::Ac], fallback: Zone::Ac };
const ENGINE_CHARGING_OR_DC_LOADS: Drawn = Drawn::Within { allowed: &[Zone::EngineCharging, Zone::DcLoads], fallback: Zone::EngineCharging };

/// Where a node goes before looking at what it's wired to.
#[derive(Clone, Copy)]
enum Placement {
	Fixed(Zone),
	Drawn(Drawn),
}

/// A node whose zone comes from its neighbours.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Drawn {
	/// Only these zones can draw it in, and it goes in `fallback` if none does.
	Within { allowed: &'static [Zone], fallback: Zone },
	Anywhere,
}

impl Drawn {
	fn allows(self, zone: Zone) -> bool {
		match self {
			Drawn::Within { allowed, .. } => allowed.contains(&zone),
			Drawn::Anywhere => true,
		}
	}
}

/// What a load's ports show it runs on.
#[derive(Clone, Copy, PartialEq)]
enum Supply {
	Ac,
	Dc,
}

/// The zones of a diagram's nodes. Layout passes that have parsed the diagram call this; `classify_layout_zones` is the same as an export.
pub fn classify_zones(nodes: &[DiagramNode], wires: &[Wire]) -> ZoneMap {
	let mut zones = ZoneMap::default();
	let mut unplaced: JsMap<&str, Drawn> = JsMap::default();
	for node in nodes.iter().filter(|node| !is_decoration(node)) {
		match placement(node) {
			Placement::Fixed(zone) => {
				zones.insert(node.id.clone(), zone);
			}
			Placement::Drawn(drawn) => {
				unplaced.insert(&node.id, drawn);
			}
		}
	}

	if !unplaced.is_empty() {
		spread_along_conductors(nodes, wires, &mut zones, &mut unplaced);
	}

	let mut undecided = Vec::new();
	for node in nodes {
		match unplaced.get(node.id.as_str()) {
			Some(Drawn::Within { fallback, .. }) => {
				zones.insert(node.id.clone(), *fallback);
			}
			Some(Drawn::Anywhere) => undecided.push(node.id.as_str()),
			None => {}
		}
	}
	settle_undecided(nodes, wires, &mut zones, undecided);

	merge_hybrid_charging(nodes, wires, &mut zones);
	mark_inverter_distribution(nodes, wires, &mut zones);
	zones
}

/// The `classify_layout_zones` export: a JSON object of zone names by node id, sorted by id.
pub fn classify_layout_zones(diagram_json: &str) -> Result<String, serde_json::Error> {
	let diagram: Diagram = serde_json::from_str(diagram_json)?;
	let zones = classify_zones(&diagram.nodes, &diagram.wires);
	let sorted: BTreeMap<&str, Zone> = zones.iter().map(|(id, zone)| (id.as_str(), *zone)).collect();
	serde_json::to_string(&sorted)
}

/// The nodes each node shares a wire with. A wire can name a node that doesn't exist, which only adds to the end that does.
pub fn node_adjacency<'a>(nodes: &'a [DiagramNode], wires: &'a [Wire]) -> NodeAdjacency<'a> {
	let mut adjacency: NodeAdjacency = nodes.iter().map(|node| (node.id.as_str(), JsSet::default())).collect();
	for wire in wires {
		if let Some(neighbours) = adjacency.get_mut(wire.source_node_id.as_str()) {
			neighbours.insert(&wire.target_node_id);
		}
		if let Some(neighbours) = adjacency.get_mut(wire.target_node_id.as_str()) {
			neighbours.insert(&wire.source_node_id);
		}
	}
	adjacency
}

fn placement(node: &DiagramNode) -> Placement {
	let capabilities = node_capabilities(node);
	let placement = placement_by_kind(node, &capabilities);
	match (placement, load_supply(node, &capabilities)) {
		(Placement::Drawn(SHORE_OR_AC), Some(Supply::Dc)) => Placement::Fixed(Zone::DcLoads),
		(Placement::Fixed(Zone::DcLoads), Some(Supply::Ac)) => Placement::Drawn(SHORE_OR_AC),
		(placement, _) => placement,
	}
}

fn placement_by_kind(node: &DiagramNode, capabilities: &Capabilities) -> Placement {
	if capabilities.is_lynx_distributor || capabilities.is_lynx_power_in || (capabilities.is_busbar && capabilities.is_shunt) {
		return Placement::Fixed(Zone::Distribution);
	}
	if (capabilities.is_busbar || capabilities.is_fused_busbar) && carries_only_pv(node) {
		return Placement::Fixed(Zone::Solar);
	}
	if let Some(zone) = node.effective_archetype().and_then(archetype_zone) {
		return Placement::Fixed(zone);
	}
	placement_by_capabilities(node, capabilities)
}

/// The zone an archetype always means. An archetype not listed here is left to its capabilities.
fn archetype_zone(archetype: Archetype) -> Option<Zone> {
	use Archetype::*;
	Some(match archetype {
		AcDcCharger | GalvanicIsolator | IsolationTransformer | ShorePowerInlet => Zone::Shore,
		Alternator | AlternatorRegulator | Ignition | SplitChargeDiode | SplitChargeRelay | StarterBattery => Zone::EngineCharging,
		BatteryMonitoring | SystemMonitor => Zone::Monitoring,
		BatterySelectorSwitch | Busbar | DinRail | FusedBusbar => Zone::Distribution,
		ChassisGround => Zone::Ground,
		FlexibleSolarPanel | Mc4Connector | MpptController | PwmController | RigidSolarPanel => Zone::Solar,
		IntegratedPowerSystem | Inverter | InverterCharger | InverterChargerMppt => Zone::Ac,
		LeisureBattery => Zone::Battery,
		Actuator | DcElectronics | DcFridge | DcFuseBox | DcLighting | DcMotorLoad | DcOutlet | GenericController | HeatingSystem | LightingController | Sensor | SwitchPanel | UsbOutlet
		| VentilationFan | WaterPump => Zone::DcLoads,
		_ => return None,
	})
}

fn placement_by_capabilities(node: &DiagramNode, capabilities: &Capabilities) -> Placement {
	if capabilities.is_dcdc_charger {
		return Placement::Drawn(ENGINE_CHARGING_OR_DC_LOADS);
	}
	if capabilities.is_ac_protection || capabilities.is_ac_distribution_panel || capabilities.is_ats || capabilities.is_ac_load {
		return Placement::Drawn(SHORE_OR_AC);
	}
	let fixed = if capabilities.is_solar_panel || capabilities.is_charge_controller || capabilities.is_mc4_connector {
		Zone::Solar
	} else if capabilities.is_alternator || capabilities.is_alternator_regulator || capabilities.is_vsr {
		Zone::EngineCharging
	} else if capabilities.is_shore_power || capabilities.is_acdc_charger {
		Zone::Shore
	} else if capabilities.is_starter_battery {
		Zone::EngineCharging
	} else if capabilities.is_battery {
		Zone::Battery
	} else if capabilities.is_busbar || capabilities.is_fused_busbar {
		Zone::Distribution
	} else if capabilities.is_inverter || capabilities.is_inverter_charger || capabilities.is_integrated_power_system {
		Zone::Ac
	} else if capabilities.is_shunt {
		Zone::Monitoring
	} else if capabilities.is_chassis_ground {
		Zone::Ground
	} else if capabilities.is_dc_load || capabilities.is_dc_outlet || capabilities.is_fuse_box {
		Zone::DcLoads
	} else if has_port_where(node, is_ac_conductor) {
		return Placement::Drawn(SHORE_OR_AC);
	} else {
		return Placement::Drawn(Drawn::Anywhere);
	};
	Placement::Fixed(fixed)
}

/// Whether every power port on the node is a PV one, and it has at least one.
fn carries_only_pv(node: &DiagramNode) -> bool {
	let mut power_types = node.ports.iter().filter_map(declared_type).filter(|port_type| is_power_type(port_type)).peekable();
	power_types.peek().is_some() && power_types.all(is_pv_type)
}

/// For a load, the supply its terminals show. A load with both sets of terminals counts as AC.
fn load_supply(node: &DiagramNode, capabilities: &Capabilities) -> Option<Supply> {
	if !(capabilities.is_dc_load || capabilities.is_dc_outlet || capabilities.is_ac_load) {
		return None;
	}
	let has = |port_type: &str| node.ports.iter().any(|port| has_port_type(port, port_type));
	if (has("L") || has("L1")) && has("N") {
		Some(Supply::Ac)
	} else if has("DC+") && has("DC-") {
		Some(Supply::Dc)
	} else {
		None
	}
}

/// Lets each zone in turn claim the unplaced nodes wired to it, and what those are wired to. Wires between ground terminals
/// spread only the ground zone, and all other zones go along power wires.
fn spread_along_conductors<'a>(nodes: &'a [DiagramNode], wires: &'a [Wire], zones: &mut ZoneMap, unplaced: &mut JsMap<&'a str, Drawn>) {
	let (power, ground) = conductor_graphs(nodes, wires);
	for zone in Zone::ORDER {
		let graph = if zone == Zone::Ground { &ground } else { &power };
		let mut reached: Vec<&str> = nodes.iter().filter(|node| zones.get(&node.id) == Some(&zone)).map(|node| node.id.as_str()).collect();
		let mut next = 0;
		while next < reached.len() {
			for &neighbour in graph.get(reached[next]).into_iter().flatten() {
				if unplaced.get(neighbour).is_some_and(|drawn| drawn.allows(zone)) {
					unplaced.shift_remove(neighbour);
					zones.insert(neighbour.to_string(), zone);
					reached.push(neighbour);
				}
			}
			next += 1;
		}
	}
}

type ConductorGraph<'a> = JsMap<&'a str, Vec<&'a str>>;

/// Who is wired to whom over power conductors, and over ground ones. An end at an OPEN terminal doesn't count against the
/// wire, and a wire with any other kind of end, or an end with no type, is in neither.
fn conductor_graphs<'a>(nodes: &'a [DiagramNode], wires: &'a [Wire]) -> (ConductorGraph<'a>, ConductorGraph<'a>) {
	let mut power = ConductorGraph::default();
	let mut ground = ConductorGraph::default();
	for wire in wires.iter().filter(|wire| wire.source_node_id != wire.target_node_id) {
		let ends = [
			port_in(nodes, &wire.source_node_id, &wire.source_port_id).and_then(declared_type),
			port_in(nodes, &wire.target_node_id, &wire.target_port_id).and_then(declared_type),
		];
		let connected: Vec<Option<&str>> = ends.into_iter().filter(|end| *end != Some("OPEN")).collect();
		if connected.is_empty() {
			continue;
		}
		let graph = if connected.iter().all(|end| end.is_some_and(is_power_type)) {
			&mut power
		} else if connected.iter().all(|end| matches!(end, Some("PE" | "GND"))) {
			&mut ground
		} else {
			continue;
		};
		graph.entry(&wire.source_node_id).or_default().push(&wire.target_node_id);
		graph.entry(&wire.target_node_id).or_default().push(&wire.source_node_id);
	}
	(power, ground)
}

/// Nodes nothing has claimed take the commonest zone among their neighbours. What's still undecided after that is AC if it
/// has an AC terminal, and a DC load if not.
fn settle_undecided<'a>(nodes: &'a [DiagramNode], wires: &'a [Wire], zones: &mut ZoneMap, mut undecided: Vec<&'a str>) {
	let adjacency = node_adjacency(nodes, wires);
	for _ in 0..VOTE_ROUNDS {
		let mut any_decided = false;
		for id in undecided.clone() {
			let Some(zone) = adjacency.get(id).and_then(|neighbours| commonest_zone(neighbours, zones)) else {
				continue;
			};
			zones.insert(id.to_string(), zone);
			any_decided = true;
			if let Some(at) = undecided.iter().position(|other| *other == id) {
				undecided.remove(at);
			}
		}
		if !any_decided {
			break;
		}
	}
	for id in undecided {
		let has_ac_terminal = nodes.iter().find(|node| node.id == id).is_some_and(|node| has_port_where(node, is_ac_terminal));
		zones.insert(id.to_string(), if has_ac_terminal { Zone::Ac } else { Zone::DcLoads });
	}
}

/// The zone most of these nodes are in. The earlier zone wins a tie.
fn commonest_zone(neighbours: &JsSet<&str>, zones: &ZoneMap) -> Option<Zone> {
	let mut counts = [0u32; Zone::ORDER.len()];
	for neighbour in neighbours {
		if let Some(zone) = zones.get(*neighbour) {
			counts[zone.rank()] += 1;
		}
	}
	let mut commonest = None;
	let mut most = 0;
	for zone in Zone::ORDER {
		if counts[zone.rank()] > most {
			most = counts[zone.rank()];
			commonest = Some(zone);
		}
	}
	commonest
}

/// A charger that takes both solar and engine input puts the two zones together.
fn merge_hybrid_charging(nodes: &[DiagramNode], wires: &[Wire], zones: &mut ZoneMap) {
	let has_hybrid_charger = nodes.iter().any(|node| {
		matches!(zones.get(&node.id), Some(Zone::Solar | Zone::EngineCharging)) && {
			let capabilities = node_capabilities(node);
			capabilities.is_dcdc_charger && capabilities.is_charge_controller && has_wired_pv_port(node, wires)
		}
	});
	if has_hybrid_charger {
		for zone in zones.values_mut() {
			if matches!(zone, Zone::Solar | Zone::EngineCharging) {
				*zone = Zone::SolarEngineCharging;
			}
		}
	}
}

/// An inverter with its own solar input feeds its DC loads itself, so what hangs off its DC side is laid out with it:
/// everything in the AC zone reachable through DC terminals that has no AC terminal of its own, and fuses between it and
/// the batteries. Every distribution node goes with them, wired to it or not.
fn mark_inverter_distribution(nodes: &[DiagramNode], wires: &[Wire], zones: &mut ZoneMap) {
	let solar_inverters: Vec<&DiagramNode> = nodes
		.iter()
		.filter(|node| {
			zones.get(&node.id) == Some(&Zone::Ac) && {
				let capabilities = node_capabilities(node);
				(capabilities.is_inverter || capabilities.is_inverter_charger) && capabilities.is_charge_controller && has_wired_pv_port(node, wires)
			}
		})
		.collect();
	if solar_inverters.is_empty() {
		return;
	}
	let by_id: JsMap<&str, &DiagramNode> = nodes.iter().map(|node| (node.id.as_str(), node)).collect();

	let mut reached: JsSet<&str> = solar_inverters.iter().map(|node| node.id.as_str()).collect();
	let mut to_visit: Vec<&str> = reached.iter().copied().collect();
	while let Some(id) = to_visit.pop() {
		let Some(node) = by_id.get(id) else {
			continue;
		};
		for end in wires.iter().filter_map(|wire| other_end(wire, id)) {
			let onward = !reached.contains(end.node_id)
				&& is_dc_port(node, end.own_port_id)
				&& by_id.get(end.node_id).is_some_and(|other| zones.get(end.node_id) == Some(&Zone::Ac) && !has_port_where(other, is_ac_terminal));
			if onward {
				reached.insert(end.node_id);
				to_visit.push(end.node_id);
			}
		}
	}

	for inverter in &solar_inverters {
		for wire in wires {
			let far_end = if wire.source_node_id == inverter.id && is_dc_port(inverter, &wire.source_port_id) {
				&wire.target_node_id
			} else if wire.target_node_id == inverter.id && is_dc_port(inverter, &wire.target_port_id) {
				&wire.source_node_id
			} else {
				continue;
			};
			if is_battery_side_fuse(far_end, wires, zones, &by_id) {
				reached.insert(far_end);
			}
		}
	}

	for zone in zones.values_mut() {
		if *zone == Zone::Distribution {
			*zone = Zone::InverterDistribution;
		}
	}
	for id in reached {
		zones.insert(id.to_string(), Zone::InverterDistribution);
	}
}

/// An inline fuse placed in the battery zone that isn't actually wired to a battery.
fn is_battery_side_fuse(id: &str, wires: &[Wire], zones: &ZoneMap, by_id: &JsMap<&str, &DiagramNode>) -> bool {
	zones.get(id) == Some(&Zone::Battery)
		&& by_id.get(id).is_some_and(|node| node_capabilities(node).is_inline_fuse)
		&& wires
			.iter()
			.filter_map(|wire| other_end(wire, id))
			.all(|end| !by_id.get(end.node_id).is_some_and(|neighbour| node_capabilities(neighbour).is_battery))
}

/// Whether a wire ends on one of the node's PV ports.
fn has_wired_pv_port(node: &DiagramNode, wires: &[Wire]) -> bool {
	let is_pv_port = |port_id: &str| node.ports.iter().any(|port| port.id == port_id && declared_type(port).is_some_and(is_pv_type));
	wires.iter().any(|wire| (wire.source_node_id == node.id && is_pv_port(&wire.source_port_id)) || (wire.target_node_id == node.id && is_pv_port(&wire.target_port_id)))
}

/// Whether the node's first port with this id is plain DC, not PV.
fn is_dc_port(node: &DiagramNode, port_id: &str) -> bool {
	node.port(port_id).and_then(declared_type).is_some_and(|port_type| matches!(port_type, "DC+" | "DC-"))
}

fn has_port_where(node: &DiagramNode, matches_type: fn(&str) -> bool) -> bool {
	node.ports.iter().filter_map(declared_type).any(matches_type)
}

/// A port's type, if it has one to go by. A custom port doesn't, whatever it says.
fn declared_type(port: &Port) -> Option<&str> {
	if port.custom.is_some() { None } else { port.port_type.as_deref() }
}

fn is_pv_type(port_type: &str) -> bool {
	matches!(port_type, "PV+" | "PV-")
}

fn is_line_type(port_type: &str) -> bool {
	port_types::find(port_type).and_then(|row| row.conductor).and_then(conductor_types::find).is_some_and(|conductor| conductor.is_line)
}

fn is_ac_conductor(port_type: &str) -> bool {
	is_line_type(port_type) || port_type == "N"
}

fn is_ac_terminal(port_type: &str) -> bool {
	is_ac_conductor(port_type) || port_type == "PE"
}

pub(crate) fn is_power_type(port_type: &str) -> bool {
	matches!(port_type, "PV+" | "DC+" | "PV-" | "DC-") || is_ac_conductor(port_type)
}
