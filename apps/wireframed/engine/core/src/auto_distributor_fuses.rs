//! The fuses on boards and holders: the count of user overrides, the main battery fuse, fuses in front of a bank, what a slot
//! should be rated, and filling and recalculating a whole board.

use std::collections::{BTreeMap, BTreeSet, HashSet, VecDeque};

use serde::Serialize;
use serde_json::{Value, json};

use crate::auto_fuse_sizing::{FuseSizing, FuseSuggestion, StartUpPeak, family_pick, inverter_charger_current, is_continuous_source, is_inline_fuse_node, is_not_a_draw, name_or_device, nearest_upstream_protection, reaches_through, start_up_peak, victron_recommended};
use crate::capabilities::{key_capabilities, node_capabilities};
use crate::component_checks::{is_leisure_battery, slot_capacity, system_voltage};
use crate::diagram::{DiagramNode, DistributorFuse, Port, PortRole, Wire};
use crate::diagram_cache::{DiagramView, has_port_type, view_cache};
use crate::distributor_connections::{ConnectedComponent, GroupedNode, batteries_by_port, components_by_port, dc_appliances, has_inline_protection, is_isolator, is_pass_through, joined_labels, parts_through_junction};
use crate::fuse_positions::PositionNode;
use crate::fuse_ladders::{RatingPick, ladder_for_family, rating_at_or_above};
use crate::jsinterop::{math_round, number_to_string, parse_float, to_fixed, value_is_truthy, value_to_number};
use crate::parallel_conductors::{far_node_id, node_with_id};
use crate::property_registry::{base_id, concept_number, concept_property, property_text};
use crate::pv_string_slots::{FuseArgs, build_pv_string_fuses, fuse_position, way_value_reaching};
use crate::session::Session;
use crate::simulation::ratings::{dcdc_volts, is_dcdc, is_inverter, property_id};
use crate::shared_sizing::{TallyOptions, device_tally_at};
use crate::sizing::cable_demand::device_label;
use crate::sizing::netlist::{Netlist, wire_ends, wires_at_node};
use crate::spec::{self, component_spec};
use crate::tables::component_spec::{DistributorKind, FuseFamily, Protects};
use crate::validation::facts::starting_current;
use crate::vehicle_side::is_shunt;
use crate::wire_sizing::device_current::{control_supply, sized_current};
use crate::wire_sizing::{SizingBuffers, standard_or_default};

/// How many fuses on boards the user has set by hand.
pub fn count_user_overridden_distributor_fuses(session: &Session) -> u32 {
	let boards = session.working().nodes.iter().filter(|node| spec::has_fuse_board(node.data.component_id.as_deref().unwrap_or("")));
	boards.flat_map(|node| &node.data.fuses).filter(|fuse| is_user_override(fuse.calculation_info.as_ref())).count() as u32
}

/// Whether a calculation record says the user set this value.
pub fn is_user_override(calculation_info: Option<&Value>) -> bool {
	calculation_info.and_then(|info| info.get("userOverride")).and_then(Value::as_bool).unwrap_or(false)
}

/// The Class T ratings a power-in fuse comes in.
pub const POWER_IN_CLASS_T: [f64; 4] = [225.0, 250.0, 350.0, 400.0];

/// What a main fuse is sized for: a node, the diagram around it, and the sizing settings.
pub struct MainFuseRequest<'a> {
	pub node: &'a DiagramNode,
	pub view: DiagramView<'a>,
	pub voltage: f64,
	pub buffers: SizingBuffers,
	pub installation_standard: Option<&'a str>,
}

impl<'a> MainFuseRequest<'a> {
	pub fn for_args(node: &'a DiagramNode, view: DiagramView<'a>, args: &'a FuseArgs) -> MainFuseRequest<'a> {
		MainFuseRequest {
			node,
			view,
			voltage: args.system_voltage.unwrap_or_else(|| system_voltage(view)),
			buffers: SizingBuffers::from_args(args.buffers.as_ref()),
			installation_standard: args.installation_standard.as_deref(),
		}
	}
}

/// How a main fuse's rating was arrived at, as kept with it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MainFuseCalculation {
	pub rated_current: f64,
	pub calculated_min: f64,
	pub source: String,
	pub was_auto_sized: bool,
	pub multiplier: f64,
	pub multiplier_label: String,
	#[serde(skip_serializing_if = "Vec::is_empty")]
	pub source_breakdown: Vec<String>,
	#[serde(skip_serializing_if = "String::is_empty")]
	pub comparison: String,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub standard_citation: Option<String>,
}

/// A main fuse's size. `rating_amps` is its value on the ladder, and `family_max` the ladder's top when the current is above it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MainFuseSizing {
	pub rating: String,
	pub calculation_info: MainFuseCalculation,
	#[serde(skip)]
	pub rating_amps: f64,
	#[serde(skip)]
	pub family_max: Option<f64>,
	#[serde(skip)]
	pub exceeds_family: bool,
}

/// How many conductors a node's largest fused set of parallel wires has.
fn parallel_conductors_at(node: &DiagramNode, wires: &[Wire]) -> f64 {
	let mut largest: f64 = 1.0;
	for wire in wires {
		if wire.source_node_id != node.id && wire.target_node_id != node.id {
			continue;
		}
		if wire.parallel_fuse_topology.as_deref() != Some("per-strand") {
			continue;
		}
		let stated = wire.parallel_count.map_or(1.0, f64::floor);
		let joining_same_ports = wires.iter().filter(|other| same_ports(other, wire)).count() as f64;
		let count = larger(stated, joining_same_ports);
		if count > largest {
			largest = count;
		}
	}
	larger(largest, 1.0)
}

fn same_ports(a: &Wire, b: &Wire) -> bool {
	let same_way = a.source_node_id == b.source_node_id && a.source_port_id == b.source_port_id && a.target_node_id == b.target_node_id && a.target_port_id == b.target_port_id;
	same_way || (a.source_node_id == b.target_node_id && a.source_port_id == b.target_port_id && a.target_node_id == b.source_node_id && a.target_port_id == b.source_port_id)
}

/// `a` unless `b` is larger or `a` isn't a number.
pub(crate) fn larger(a: f64, b: f64) -> f64 {
	if a.is_nan() || a < b { b } else { a }
}

fn percent_of(buffer: f64) -> String {
	format!("{}%", number_to_string(math_round((buffer - 1.0) * 100.0)))
}

/// The buffer text a continuous source or load is sized under.
pub(crate) fn non_continuous_load_label(buffers: &SizingBuffers) -> String {
	format!("{} non-continuous load buffer", percent_of(buffers.non_continuous))
}

pub(crate) fn continuous_source_label(buffers: &SizingBuffers) -> String {
	format!("{} continuous source buffer", percent_of(buffers.continuous))
}

pub(crate) fn continuous_load_label(buffers: &SizingBuffers) -> String {
	format!("{} continuous load buffer", percent_of(buffers.continuous))
}

/// One side of a breakdown: a heading with its total and a line for each device, or that there's nothing.
pub(crate) fn breakdown_side(lines: &mut Vec<String>, heading: &str, amps: f64, labels: &[String]) {
	if labels.is_empty() && !(amps > 0.0) {
		lines.push(format!("{heading}: none detected"));
		return;
	}
	lines.push(format!("{heading} ({}A total):", number_to_string(math_round(amps))));
	if labels.is_empty() {
		lines.push("  • (no devices detected)".to_string());
	}
	lines.extend(labels.iter().map(|label| format!("  • {label}")));
}

/// The running totals, and which of them decides.
pub(crate) fn comparison(sources: f64, loads: f64, sources_win: bool, buffers: &SizingBuffers) -> String {
	let side = |amps: f64, buffer: f64| format!("{}A × {} = {}A", number_to_string(math_round(amps)), number_to_string(buffer), to_fixed(amps * buffer, 1));
	let verdict = if !(sources <= 0.0) {
		if loads <= 0.0 {
			"sources only"
		} else if sources_win {
			"sources win"
		} else {
			"loads win"
		}
	} else if loads <= 0.0 {
		"no devices detected"
	} else {
		"loads only"
	};
	format!("Sources {}  vs  Loads {} — {verdict}", side(sources, buffers.continuous), side(loads, buffers.non_continuous))
}

/// Sizes the fuse protecting what's at a node: the larger of what the sources and the loads beyond it come to under their
/// buffers, raised for a start-up peak and to coordinate with what's upstream, split across parallel conductors, and taken up
/// to the next rating on `ladder`. Nothing to size for, no fuse.
pub fn size_main_fuse(request: &MainFuseRequest<'_>, ladder: &[f64]) -> Option<MainFuseSizing> {
	let MainFuseRequest { node, view, voltage, buffers, installation_standard } = *request;
	let options = TallyOptions { buffers: Some(buffers), arrival_wire: None, port_type: None };
	let tally = device_tally_at(&node.id, view, voltage, &options);
	let from_sources = buffers.continuous * tally.sources;
	let from_loads = buffers.non_continuous * tally.loads;
	let mut needed = larger(from_sources, from_loads);
	if needed <= 0.0 {
		return None;
	}
	let peak: Option<StartUpPeak> = start_up_peak(node, &tally.load_ids, view, voltage, &buffers).filter(|peak| peak.amps > needed);
	if let Some(peak) = &peak {
		needed = peak.amps;
	}

	let conductors = parallel_conductors_at(node, view.wires);
	let calculated_min = needed / conductors;
	let mut pick = rating_at_or_above(calculated_min, ladder);
	let mut rating_amps = pick.rating;
	let mut coordination = None;
	let upstream = nearest_upstream_protection(node, view);
	if let Some(name) = &upstream.name
		&& upstream.rating != 0.0
		&& upstream.rating > rating_amps
	{
		pick = rating_at_or_above(upstream.rating, ladder);
		rating_amps = pick.rating;
		coordination = Some(format!("Raised to {}A to coordinate with {name}", number_to_string(rating_amps)));
	}

	let sources_win = from_sources >= from_loads;
	let decided_by = if sources_win {
		format!("Sources {}A × {} = {}A", number_to_string(math_round(tally.sources)), number_to_string(buffers.continuous), to_fixed(from_sources, 1))
	} else {
		format!("Loads {}A × {} = {}A", number_to_string(math_round(tally.loads)), number_to_string(buffers.non_continuous), to_fixed(from_loads, 1))
	};
	let mut breakdown = Vec::new();
	breakdown_side(&mut breakdown, "Sources", tally.sources, &tally.source_labels);
	breakdown_side(&mut breakdown, "Loads", tally.loads, &tally.load_labels);
	if conductors > 1.0 {
		breakdown.push(format!("Per-conductor OCPD: aggregate ÷ {} parallel conductors = {}A per fuse", number_to_string(conductors), to_fixed(calculated_min, 1)));
	}
	if let Some(peak) = &peak {
		breakdown.push(format!("Raised so {}'s start-up peak does not trip it: {}A × {} = {}A (running totals unchanged)", peak.name, number_to_string(peak.starting_current), number_to_string(peak.buffer), to_fixed(peak.amps, 1)));
	}
	breakdown.extend(coordination);

	let (rated_current, multiplier, multiplier_label) = match &peak {
		Some(peak) if peak.is_continuous => (peak.starting_current, peak.buffer, continuous_load_label(&buffers)),
		Some(peak) => (peak.starting_current, peak.buffer, non_continuous_load_label(&buffers)),
		None if sources_win => (tally.sources, buffers.continuous, continuous_source_label(&buffers)),
		None => (tally.loads, buffers.non_continuous, non_continuous_load_label(&buffers)),
	};
	let source = if breakdown.is_empty() { decided_by } else { format!("{decided_by} — {}", breakdown.join("; ")) };
	let standard_citation = installation_standard.map(|name| standard_or_default(Some(name)).continuous_citation.to_string());
	Some(MainFuseSizing {
		rating: format!("{}A", number_to_string(rating_amps)),
		calculation_info: MainFuseCalculation {
			rated_current,
			calculated_min,
			source,
			was_auto_sized: true,
			multiplier,
			multiplier_label,
			source_breakdown: breakdown,
			comparison: comparison(tally.sources, tally.loads, sources_win, &buffers),
			standard_citation,
		},
		rating_amps,
		family_max: if pick.above_top { ladder.last().copied() } else { None },
		exceeds_family: pick.above_top,
	})
}

/// What's kept of a fuse's sizing on the fuse itself.
pub(crate) fn calculation_value(sizing: &MainFuseSizing) -> Value {
	let calculation = &sizing.calculation_info;
	let mut value = serde_json::Map::new();
	value.insert("ratedCurrent".to_string(), json!(calculation.rated_current));
	value.insert("calculatedMin".to_string(), json!(calculation.calculated_min));
	value.insert("source".to_string(), json!(calculation.source));
	value.insert("wasAutoSized".to_string(), json!(calculation.was_auto_sized));
	value.insert("multiplier".to_string(), json!(calculation.multiplier));
	value.insert("multiplierLabel".to_string(), json!(calculation.multiplier_label));
	value.insert("sourceBreakdown".to_string(), json!(calculation.source_breakdown));
	value.insert("comparison".to_string(), json!(calculation.comparison));
	if let Some(citation) = &calculation.standard_citation {
		value.insert("standardCitation".to_string(), json!(citation));
	}
	Value::Object(value)
}

/// What a fuse says it's connected to on its way: its connection, and those of a group.
fn group_ids(fuse: &DistributorFuse) -> Vec<&str> {
	let ids = fuse.extra.get("groupedNodeIds").and_then(Value::as_array);
	ids.map_or(Vec::new(), |ids| ids.iter().filter_map(Value::as_str).collect())
}

/// Whether a fuse is on a slot with nothing recorded against it.
pub(crate) fn has_no_connection(fuse: &DistributorFuse) -> bool {
	fuse.connected_node_id.as_deref().is_none_or(str::is_empty) && group_ids(fuse).is_empty()
}

/// Whether a fuse is already connected to something a slot's battery group holds.
pub(crate) fn is_for_connection(fuse: &DistributorFuse, connection: &ConnectedComponent) -> bool {
	let targets: Vec<&str> = match connection.grouped_nodes.as_deref() {
		Some(nodes) if !nodes.is_empty() => nodes.iter().map(|node| node.node_id.as_str()).collect(),
		_ => vec![connection.node_id.as_str()],
	};
	fuse.connected_node_id.as_deref().is_some_and(|id| targets.contains(&id)) || group_ids(fuse).iter().any(|id| targets.contains(id))
}

/// A new fuse takes on its slot's identity and look from the fuse it replaces.
pub(crate) fn inherit_slot_style(fuse: &mut DistributorFuse, from: Option<&DistributorFuse>) {
	let Some(from) = from else { return };
	for key in ["slotId", "style"] {
		if let Some(value) = from.extra.get(key).filter(|value| value_is_truthy(value)) {
			fuse.extra.insert(key.to_string(), value.clone());
		}
	}
}

pub(crate) fn empty_fuse(from: Option<&DistributorFuse>) -> DistributorFuse {
	let mut fuse = DistributorFuse { label: Some(String::new()), amp: Some(String::new()), connected_node_id: None, calculation_info: None, extra: BTreeMap::new() };
	inherit_slot_style(&mut fuse, from);
	fuse
}

pub(crate) fn write_connection(fuse: &mut DistributorFuse, connection: &ConnectedComponent) {
	fuse.connected_node_id = Some(connection.node_id.clone());
	let mut set = |key: &str, value: Option<Value>| {
		match value {
			Some(value) => fuse.extra.insert(key.to_string(), value),
			None => fuse.extra.remove(key),
		};
	};
	set("groupedNodeIds", connection.grouped_nodes.as_ref().map(|nodes| json!(nodes.iter().map(|node| &node.node_id).collect::<Vec<_>>())));
	set("groupType", connection.group_type.as_ref().map(|group| json!(group)));
	set("groupedStrings", connection.grouped_strings.as_ref().map(|strings| json!(strings)));
	set("exclusiveThrows", connection.exclusive_throws.as_ref().map(|throws| json!(throws)));
}

/// The fuse for a slot holding a connection: whichever one the user set by hand and still applies, otherwise sized anew. `existing`
/// is the fuse found for this connection, and `in_slot` the one that was in this position.
pub(crate) fn fuse_for_slot(index: usize, connection: &ConnectedComponent, existing: Option<&DistributorFuse>, in_slot: Option<&DistributorFuse>, sizing: Option<&MainFuseSizing>, force: bool) -> DistributorFuse {
	let slot_name = || format!("Battery {}", index + 1);
	let non_empty = |text: &Option<String>| text.as_deref().filter(|text| !text.is_empty()).map(str::to_string);
	let kept = existing.filter(|fuse| {
		!force && is_user_override(fuse.calculation_info.as_ref()) && fuse.connected_node_id.as_deref().is_none_or(|id| id.is_empty() || id == connection.node_id)
	});
	let mut fuse = if let Some(existing) = kept {
		let mut fuse = existing.clone();
		fuse.label = Some(non_empty(&existing.label).or_else(|| Some(connection.label.clone()).filter(|label| !label.is_empty())).unwrap_or_else(slot_name));
		if !same_fuse(Some(existing), in_slot) {
			fuse.extra.remove("slotId");
			inherit_slot_style(&mut fuse, in_slot);
		}
		fuse
	} else {
		let label = if connection.label.is_empty() { slot_name() } else { connection.label.clone() };
		let amp = sizing.map(|sizing| sizing.rating.clone()).filter(|rating| !rating.is_empty()).or_else(|| existing.and_then(|fuse| non_empty(&fuse.amp))).unwrap_or_default();
		let mut fuse = DistributorFuse { label: Some(label), amp: Some(amp), connected_node_id: None, calculation_info: sizing.map(calculation_value), extra: BTreeMap::new() };
		inherit_slot_style(&mut fuse, in_slot);
		fuse
	};
	write_connection(&mut fuse, connection);
	fuse
}

fn same_fuse(a: Option<&DistributorFuse>, b: Option<&DistributorFuse>) -> bool {
	match (a, b) {
		(Some(a), Some(b)) => std::ptr::eq(a, b),
		(None, None) => true,
		_ => false,
	}
}

/// Ports standing for a board's positions in order, if its row says it has them and every one is there.
pub(crate) fn position_ports(node: &DiagramNode) -> Option<Vec<&str>> {
	let spec = component_spec(node.data.component_id.as_deref().unwrap_or(""));
	let board = spec.distributor?;
	let is_position: fn(&Port) -> bool = match board.protects {
		Protects::Feed => |port| has_port_type(port, "DC+") && matches!(port.role, Some(PortRole::In | PortRole::Bat)),
		Protects::Ways if board.kind != DistributorKind::FuseBox => |port| has_port_type(port, "DC+") && port.role == Some(PortRole::Out),
		_ => return None,
	};
	let slots = board.slots?;
	(1..=slots).map(|ordinal| node.ports.iter().find(|port| is_position(port) && port.ordinal == Some(f64::from(ordinal))).map(|port| port.id.as_str())).collect()
}

/// The fuses a power-in block or holder should carry: one for each thing connected, keeping fuses the user set and slots with
/// nothing on them, all sized for the bank as a whole on the Class T ratings.
pub fn build_class_t_power_in_fuses(node: &DiagramNode, view: DiagramView<'_>, voltage: f64, buffers: SizingBuffers, force: bool) -> Vec<DistributorFuse> {
	let existing = &node.data.fuses;
	let request = MainFuseRequest { node, view, voltage, buffers, installation_standard: None };
	let sizing = size_main_fuse(&request, &POWER_IN_CLASS_T);
	let sizing = sizing.as_ref();
	let mut connections = batteries_by_port(node, view);
	let Some(positions) = position_ports(node) else {
		let capacity = slot_capacity(node) as usize;
		let rows: Vec<ConnectedComponent> = connections.into_iter().take(capacity).map(|(_, connection)| connection).collect();
		let mut fuses: Vec<DistributorFuse> = rows.iter().enumerate().map(|(index, connection)| fuse_for_slot(index, connection, existing.get(index), existing.get(index), sizing, force)).collect();
		let spare = capacity.saturating_sub(rows.len());
		fuses.extend(existing.iter().skip(rows.len()).filter(|fuse| fuse.connected_node_id.as_deref().is_none_or(str::is_empty)).take(spare).cloned());
		return fuses;
	};

	let mut in_position: Vec<Option<ConnectedComponent>> = Vec::with_capacity(positions.len());
	for port in &positions {
		let found = connections.iter().position(|(connected_port, _)| connected_port == port);
		in_position.push(found.map(|found| connections.swap_remove(found).1));
	}
	let already_placed: Vec<bool> = existing.iter().enumerate().map(|(index, fuse)| in_position.get(index).and_then(Option::as_ref).is_some_and(|connection| is_for_connection(fuse, connection))).collect();
	let last_connected = in_position.iter().rposition(Option::is_some).map_or(0, |position| position + 1);
	let count = last_connected.max(in_position.len().min(existing.len()));

	let mut used: BTreeSet<usize> = BTreeSet::new();
	let mut fuses: Vec<Option<DistributorFuse>> = Vec::with_capacity(count);
	for index in 0..count {
		let Some(connection) = in_position[index].as_ref() else {
			fuses.push(None);
			continue;
		};
		let in_slot = existing.get(index);
		let keeps_own = match in_slot {
			Some(fuse) => is_for_connection(fuse, connection) || (is_user_override(fuse.calculation_info.as_ref()) && has_no_connection(fuse) && !force),
			None => existing.is_empty(),
		};
		let mut found = in_slot;
		if !keeps_own {
			let other = (0..existing.len()).find(|&other| other != index && !used.contains(&other) && !already_placed[other] && is_for_connection(&existing[other], connection));
			if let Some(other) = other {
				used.insert(other);
				found = Some(&existing[other]);
			}
		}
		fuses.push(Some(fuse_for_slot(index, connection, found, in_slot, sizing, force)));
	}
	fuses
		.into_iter()
		.enumerate()
		.map(|(index, fuse)| {
			fuse.unwrap_or_else(|| {
				let in_slot = existing.get(index);
				match in_slot {
					Some(in_slot) if !used.contains(&index) && has_no_connection(in_slot) => in_slot.clone(),
					_ => empty_fuse(in_slot),
				}
			})
		})
		.collect()
}

/// The end of a wire on this node is DC+.
fn is_positive_at(netlist: &Netlist<'_>, node: &DiagramNode, wire: &Wire) -> bool {
	let (source, target) = wire_ends(netlist.nodes, wire);
	let own = if wire.source_node_id == node.id { source } else { target };
	own.is_some_and(|end| end.is("DC+"))
}

/// Something current only passes through on its way to what's beyond.
fn passes_current_on(node: &DiagramNode, view: DiagramView<'_>) -> bool {
	let capabilities = key_capabilities(node);
	capabilities.is_busbar || capabilities.is_isolation_switch || is_shunt(node) || is_not_a_draw(node, view)
}

/// How many nodes the walk from a fuse sees before deciding it isn't only in front of batteries.
const MAX_NODES_TO_BATTERIES: usize = 80;

/// Whether all a fuse is in front of is batteries: one directly on its positive side, or reached on one of its wires only
/// through what passes current on, with nothing else drawing along the way.
pub fn guards_only_batteries(fuse: &DiagramNode, view: DiagramView<'_>) -> bool {
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	let is_positive = |node: &DiagramNode, wire: &Wire| is_positive_at(netlist, node, wire);
	wires_at_node(view.wires, &fuse.id).into_iter().filter(|wire| is_positive(fuse, wire)).any(|first_wire| {
		let Some(first) = node_with_id(view, far_node_id(first_wire, &fuse.id)) else { return false };
		if is_leisure_battery(first) && is_positive(first, first_wire) {
			return true;
		}
		if !passes_current_on(first, view) {
			return false;
		}
		let mut visited: HashSet<&str> = HashSet::from([fuse.id.as_str(), first.id.as_str()]);
		let mut queue: VecDeque<&str> = VecDeque::from([first.id.as_str()]);
		let mut found_battery = false;
		while let Some(at) = queue.pop_front() {
			let Some(node) = node_with_id(view, at) else { continue };
			for wire in view.wires.iter().filter(|wire| wire.id != first_wire.id && (wire.source_node_id == at || wire.target_node_id == at) && is_positive(node, wire)) {
				let next_id = far_node_id(wire, at);
				if next_id == fuse.id || !visited.insert(next_id) {
					continue;
				}
				let Some(next) = node_with_id(view, next_id) else { continue };
				if is_leisure_battery(next) {
					if !is_positive(next, wire) {
						return false;
					}
					found_battery = true;
				} else if passes_current_on(next, view) {
					queue.push_back(next_id);
				} else {
					return false;
				}
			}
			if visited.len() > MAX_NODES_TO_BATTERIES {
				return false;
			}
		}
		found_battery
	})
}

/// The ratings a fuse node comes in.
fn fuse_ladder(fuse: &DiagramNode, standard: Option<&str>) -> &'static [f64] {
	ladder_for_family(component_spec(fuse.component_key()).family.map_or("", FuseFamily::name), standard)
}

/// A board that takes each of its feeds on a fuse of its own, if the far end of this wire lands on a feed of one.
fn board_fed_by<'a>(wire: &Wire, fuse: &DiagramNode, view: DiagramView<'a>) -> Option<&'a DiagramNode> {
	let (far_node, far_port) = if wire.source_node_id == fuse.id { (&wire.target_node_id, &wire.target_port_id) } else { (&wire.source_node_id, &wire.source_port_id) };
	let board = node_with_id(view, far_node)?;
	component_spec(board.data.component_id.as_deref().unwrap_or("")).distributor?.separate_feeds?;
	let port = board.port(far_port)?;
	(has_port_type(port, "DC+") && port.role == Some(PortRole::In)).then_some(board)
}

/// The largest rung within a limit. A limit under the whole ladder stands as it is.
fn largest_rung_within(limit: f64, ladder: &[f64]) -> f64 {
	ladder.iter().copied().filter(|rung| limit >= *rung).reduce(f64::max).unwrap_or(limit)
}

/// A fuse in a wire to one feed of a board with separate feeds: what's reached going on through the board, up to what the board
/// allows on a feed. Nothing for any other fuse.
pub fn size_board_feed_fuse(fuse: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	let &FuseSizing { view, voltage, buffers, standard, .. } = sizing;
	let wires = wires_at_node(view.wires, &fuse.id);
	let mut feeding = wires.iter().filter_map(|wire| board_fed_by(wire, fuse, view));
	let board = feeding.next()?;
	if feeding.next().is_some() || wires.len() != 2 {
		return None;
	}
	let arrival_wire = wires.iter().find(|wire| board_fed_by(wire, fuse, view).is_none())?;
	let options = TallyOptions { buffers: Some(buffers), arrival_wire: Some(&arrival_wire.id), port_type: None };
	let tally = device_tally_at(&fuse.id, view, voltage, &options);
	let (from_sources, from_loads) = (buffers.continuous * tally.sources, buffers.non_continuous * tally.loads);
	if larger(from_sources, from_loads) <= 0.0 {
		return None;
	}
	let sources_win = from_sources >= from_loads;
	let (based_on_current, multiplier, deciding_side, multiplier_label) = if sources_win {
		(tally.sources, buffers.continuous, "sources", continuous_source_label(&buffers))
	} else {
		(tally.loads, buffers.non_continuous, "loads", non_continuous_load_label(&buffers))
	};
	let needed = based_on_current * multiplier;
	let pick = family_pick(needed, fuse, standard);
	let board_name = name_or_device(board);
	let mut breakdown = Vec::new();
	breakdown_side(&mut breakdown, "Sources", tally.sources, &tally.source_labels);
	breakdown_side(&mut breakdown, "Loads", tally.loads, &tally.load_labels);
	let mut suggested_rating = pick.rating;
	let mut exceeded = pick.exceeded;
	let limit = component_spec(board.data.component_id.as_deref().unwrap_or("")).distributor.and_then(|board| board.separate_feeds).and_then(|feeds| feeds.max_fuse_a);
	if let Some(limit) = limit.filter(|limit| *limit < pick.rating) {
		suggested_rating = largest_rung_within(limit, fuse_ladder(fuse, standard));
		exceeded = false;
		breakdown.push(format!("Held to {}A: {board_name} takes no more than a {}A fuse on each feed, though this feed's share needs {}A", number_to_string(suggested_rating), number_to_string(limit), to_fixed(needed, 1)));
	}
	Some(FuseSuggestion {
		fuse_node_id: fuse.id.clone(),
		suggested_rating,
		based_on_device: format!("One feed of {board_name} ({deciding_side} {}A × {})", number_to_string(math_round(based_on_current * 100.0) / 100.0), number_to_string(multiplier)),
		based_on_current,
		multiplier: Some(multiplier),
		multiplier_label: Some(multiplier_label),
		source_breakdown: Some(breakdown),
		comparison: Some(comparison(tally.sources, tally.loads, sources_win, &buffers)),
		family_cap_exceeded: exceeded.then_some(true),
		family_max: exceeded.then_some(pick.family_max),
	})
}

/// Component ids that count as a bank's common positive busbar whatever their capabilities say.
const COMMON_POSITIVE_BUSES: [&str; 5] = ["fused-busbar-pos", "fused-busbar-pos-neg", "victron-lynx-distributor", "victron-lynx-class-t-power-in", "busbar-pos"];

fn is_common_positive_bus(node: &DiagramNode) -> bool {
	let id = node.data.component_id.as_deref().unwrap_or("");
	key_capabilities(node).is_busbar || COMMON_POSITIVE_BUSES.contains(&id) || (node.data.category.as_deref() == Some("busbar") && id.contains("pos"))
}

/// How many batteries share a common positive bus with the one this fuse is on, if it's in one leg of a parallel bank: its two
/// positive wires go to a battery and that bus, and the bus reaches at least two batteries, directly or through inline fuses.
pub(crate) fn parallel_battery_legs(fuse: &DiagramNode, view: DiagramView<'_>, netlist: &Netlist<'_>) -> Option<u32> {
	let is_positive = |node: &DiagramNode, wire: &Wire| is_positive_at(netlist, node, wire);
	let wires: Vec<&Wire> = wires_at_node(view.wires, &fuse.id).into_iter().filter(|wire| is_positive(fuse, wire)).collect();
	let [first_wire, second_wire] = wires[..] else { return None };
	let mut own_battery = None;
	let mut bus = None;
	for wire in [first_wire, second_wire] {
		let far = node_with_id(view, far_node_id(wire, &fuse.id))?;
		if is_leisure_battery(far) && is_positive(far, wire) {
			if own_battery.replace(far).is_some() {
				return None;
			}
		} else if is_common_positive_bus(far) && is_positive(far, wire) {
			if bus.replace(far).is_some() {
				return None;
			}
		} else {
			return None;
		}
	}
	let (own_battery, bus) = (own_battery?, bus?);
	let mut batteries: BTreeSet<&str> = BTreeSet::new();
	for wire in wires_at_node(view.wires, &bus.id).into_iter().filter(|wire| is_positive(bus, wire)) {
		let Some(far) = node_with_id(view, far_node_id(wire, &bus.id)) else { continue };
		if is_leisure_battery(far) && is_positive(far, wire) {
			batteries.insert(&far.id);
		} else if key_capabilities(far).is_inline_fuse {
			for onward in view.wires.iter().filter(|onward| onward.id != wire.id && (onward.source_node_id == far.id || onward.target_node_id == far.id) && is_positive(far, onward)) {
				let Some(beyond) = node_with_id(view, far_node_id(onward, &far.id)) else { continue };
				if is_leisure_battery(beyond) && is_positive(beyond, onward) {
					batteries.insert(&beyond.id);
				}
			}
		}
	}
	(batteries.len() >= 2 && batteries.contains(own_battery.id.as_str())).then_some(batteries.len() as u32)
}

/// A fuse in front of a battery bank: the larger of the sources and loads beyond it under their buffers, raised for a start-up
/// peak and to match what's upstream, then for one leg of a parallel bank, its share. Nothing behind it, no fuse.
pub fn size_battery_side_fuse(fuse: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	let &FuseSizing { view, voltage, buffers, standard, .. } = sizing;
	let options = TallyOptions { buffers: Some(buffers), arrival_wire: None, port_type: None };
	let tally = device_tally_at(&fuse.id, view, voltage, &options);
	let legs = parallel_battery_legs(fuse, view, view_cache::of(view).netlist()).unwrap_or(1);
	let (from_sources, from_loads) = (buffers.continuous * tally.sources, buffers.non_continuous * tally.loads);
	let most_needed = larger(from_sources, from_loads);
	if most_needed <= 0.0 {
		return None;
	}
	let sources_win = from_sources >= from_loads;
	let needed = if sources_win { tally.sources * buffers.continuous } else { tally.loads * buffers.non_continuous };
	let mut pick = family_pick(needed, fuse, standard);
	let mut protected_rating = pick.rating;

	let peak = start_up_peak(fuse, &tally.load_ids, view, voltage, &buffers).filter(|peak| peak.amps > most_needed);
	let mut peak_note = None;
	if let Some(peak) = peak {
		let raised = family_pick(peak.starting_current * peak.buffer, fuse, standard);
		if protected_rating < raised.rating {
			peak_note = Some(format!("Raised to {}A so {}'s start-up peak does not trip it: {}A × {} = {}A (running totals unchanged)", number_to_string(raised.rating), peak.name, number_to_string(peak.starting_current), number_to_string(peak.buffer), to_fixed(peak.amps, 1)));
			protected_rating = raised.rating;
			pick = raised;
		}
	}

	let mut coordination_note = None;
	let upstream = nearest_upstream_protection(fuse, view);
	if let Some(name) = &upstream.name {
		if legs == 1 {
			let raised = family_pick(upstream.rating, fuse, standard);
			if protected_rating < raised.rating {
				protected_rating = raised.rating;
				pick = raised;
				coordination_note = Some(format!("Raised to {}A to match {name} (surge coordination)", number_to_string(protected_rating)));
			}
		} else if upstream.rating > protected_rating {
			protected_rating = upstream.rating;
			let rating = number_to_string(protected_rating);
			coordination_note = Some(format!("Aggregate protected rating raised to {rating}A to match {name}; this leg fuse uses {rating}A ÷ {legs}"));
		}
	}

	let (based_on_current, multiplier, deciding) = if legs > 1 {
		let share = protected_rating / f64::from(legs);
		pick = family_pick(share, fuse, standard);
		(share, 1.0, format!("Aggregate protected rating ({}A ÷ {legs} battery legs)", number_to_string(protected_rating)))
	} else if sources_win {
		(tally.sources, buffers.continuous, format!("Sources ({}A × {})", number_to_string(math_round(tally.sources)), number_to_string(buffers.continuous)))
	} else {
		(tally.loads, buffers.non_continuous, format!("Loads ({}A × {})", number_to_string(math_round(tally.loads)), number_to_string(buffers.non_continuous)))
	};
	let suggested_rating = if legs > 1 { pick.rating } else { protected_rating };

	let mut breakdown = Vec::new();
	breakdown_side(&mut breakdown, "Sources", tally.sources, &tally.source_labels);
	breakdown_side(&mut breakdown, "Loads", tally.loads, &tally.load_labels);
	breakdown.extend(peak_note.clone());
	breakdown.extend(coordination_note.clone());
	let based_on_device = if legs > 1 {
		breakdown.push(format!("Per-battery leg fuse: {}A aggregate ÷ {legs} parallel battery legs = {}A minimum on this leg (OCPD must not exceed this leg conductor's ampacity; use equal-length/equal-gauge legs for current sharing)", number_to_string(protected_rating), to_fixed(based_on_current, 1)));
		format!("{deciding} — per-battery leg (÷{legs})")
	} else if coordination_note.is_some() {
		format!("{deciding} — raised for surge coordination")
	} else if peak_note.is_some() {
		format!("{deciding} — raised for a start-up peak")
	} else {
		deciding
	};
	let multiplier_label = if legs > 1 {
		"per-battery leg share".to_string()
	} else if sources_win {
		continuous_source_label(&buffers)
	} else {
		non_continuous_load_label(&buffers)
	};
	Some(FuseSuggestion {
		fuse_node_id: fuse.id.clone(),
		suggested_rating,
		based_on_device,
		based_on_current,
		multiplier: Some(multiplier),
		multiplier_label: Some(multiplier_label),
		source_breakdown: Some(breakdown),
		comparison: Some(comparison(tally.sources, tally.loads, sources_win, &buffers)),
		family_cap_exceeded: pick.exceeded.then_some(true),
		family_max: pick.exceeded.then_some(pick.family_max),
	})
}

/// Inline fuses a battery bank's current passes through: those wired to a battery's positive, then any other that's only in
/// front of batteries.
fn main_battery_fuses<'a>(view: DiagramView<'a>) -> Vec<&'a DiagramNode> {
	let mut seen: HashSet<&str> = HashSet::new();
	let mut fuses = Vec::new();
	for battery in view.nodes.iter().filter(|node| is_leisure_battery(node)) {
		for wire in view.wires {
			let (own_port, far) = if wire.source_node_id == battery.id {
				(&wire.source_port_id, &wire.target_node_id)
			} else if wire.target_node_id == battery.id {
				(&wire.target_port_id, &wire.source_node_id)
			} else {
				continue;
			};
			if !battery.port(own_port).is_some_and(|port| has_port_type(port, "DC+")) {
				continue;
			}
			if let Some(fuse) = node_with_id(view, far).filter(|node| is_inline_fuse_node(node))
				&& seen.insert(&fuse.id)
			{
				fuses.push(fuse);
			}
		}
	}
	for fuse in view.nodes.iter().filter(|node| is_inline_fuse_node(node)) {
		if !seen.contains(fuse.id.as_str()) && guards_only_batteries(fuse, view) {
			seen.insert(&fuse.id);
			fuses.push(fuse);
		}
	}
	fuses
}

/// Sizes every fuse in front of a battery bank that has anything behind it. Always at the system's own voltage, whatever
/// the options say.
pub fn recalculate_main_battery_fuses(view: DiagramView<'_>, args: &FuseArgs) -> Vec<FuseSuggestion> {
	let voltage = system_voltage(view);
	let buffers = SizingBuffers::from_args(args.buffers.as_ref());
	let sizing = FuseSizing { view, voltage, standard: args.installation_standard.as_deref(), buffers };
	let options = TallyOptions { buffers: Some(buffers), arrival_wire: None, port_type: None };
	main_battery_fuses(view)
		.into_iter()
		.filter_map(|fuse| {
			let tally = device_tally_at(&fuse.id, view, voltage, &options);
			if larger(tally.sources, tally.loads) <= 0.0 {
				return None;
			}
			size_board_feed_fuse(fuse, &sizing).or_else(|| size_battery_side_fuse(fuse, &sizing))
		})
		.collect()
}

/// How a slot's rating was arrived at, as kept on the fuse.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotCalculation {
	pub rated_current: f64,
	pub calculated_min: f64,
	pub source: String,
	pub was_auto_sized: bool,
	pub multiplier: f64,
	pub multiplier_label: String,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub family_cap_exceeded: Option<bool>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub family_max: Option<f64>,
}

/// What a slot should be rated. Nothing to go on is an empty rating and no calculation.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotRating {
	pub rating: String,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub calculation_info: Option<SlotCalculation>,
}

impl From<MainFuseSizing> for SlotRating {
	fn from(sizing: MainFuseSizing) -> SlotRating {
		let MainFuseSizing { rating, calculation_info, family_max, exceeds_family, .. } = sizing;
		SlotRating {
			rating,
			calculation_info: Some(SlotCalculation {
				rated_current: calculation_info.rated_current,
				calculated_min: calculation_info.calculated_min,
				source: calculation_info.source,
				was_auto_sized: calculation_info.was_auto_sized,
				multiplier: calculation_info.multiplier,
				multiplier_label: calculation_info.multiplier_label,
				family_cap_exceeded: exceeds_family.then_some(true),
				family_max,
			}),
		}
	}
}

/// What the options to a slot rating come to. Voltage isn't among them: slots go by what the batteries say.
#[derive(Clone, Copy)]
pub(crate) struct SlotOptions<'a> {
	pub(crate) standard: Option<&'a str>,
	pub(crate) buffers: SizingBuffers,
}

impl<'a> SlotOptions<'a> {
	pub(crate) fn from_args(args: &'a FuseArgs) -> SlotOptions<'a> {
		SlotOptions { standard: args.installation_standard.as_deref(), buffers: SizingBuffers::from_args(args.buffers.as_ref()) }
	}
}

/// What a fuse in a slot is sized at: the first leisure battery stating a system voltage, or 12V.
pub(crate) fn slot_voltage(nodes: &[DiagramNode]) -> f64 {
	let stated = nodes.iter().filter(|node| is_leisure_battery(node)).find_map(|node| concept_number(&node.data.properties, "DC_SYSTEM_VOLTAGE", true, None).filter(|volts| *volts > 0.0));
	stated.unwrap_or(12.0)
}

/// How many conductors join a slot's fuse node and what it protects: the most stated on a per-strand wire between them, or the
/// number of wires between them if that's more. Other wires don't count, so one conductor is the answer without per-strand fuses.
pub(crate) fn conductors_between(fuse_id: &str, connection_id: &str, wires: &[Wire]) -> f64 {
	let joins = |wire: &&Wire| (wire.source_node_id == fuse_id && wire.target_node_id == connection_id) || (wire.target_node_id == fuse_id && wire.source_node_id == connection_id);
	let joining = wires.iter().filter(joins).count() as f64;
	let mut most: f64 = 1.0;
	for wire in wires.iter().filter(joins).filter(|wire| wire.parallel_fuse_topology.as_deref() == Some("per-strand")) {
		let conductors = larger(wire.parallel_count.map_or(1.0, f64::floor), joining);
		if conductors > most {
			most = conductors;
		}
	}
	larger(most, 1.0)
}

/// The largest fuse a slot takes where the way reaching what's connected has a limit of its own.
pub(crate) fn way_limit(fuse: &DiagramNode, connected: &[String], view: DiagramView<'_>) -> Option<f64> {
	let board = component_spec(fuse.data.component_id.as_deref().unwrap_or("")).distributor?;
	if board.way_max_a.is_empty() || view.nodes.is_empty() {
		return None;
	}
	way_value_reaching(fuse, connected, board.way_max_a, view)
}

/// A rung of the ladder for what a slot feeds, and what became of the current on it.
struct SlotPick {
	ladder: &'static [f64],
	pick: RatingPick,
	/// The way's limit, when it held the rating down.
	held_to: Option<f64>,
	rating: f64,
}

/// What a slot's rating comes to for a current: the rung of its family that covers it, kept to the limit of the way it's on.
fn pick_slot_rating(amps: f64, fuse: &DiagramNode, connected: &[String], view: DiagramView<'_>, standard: Option<&str>) -> SlotPick {
	let way_families = component_spec(fuse.component_key()).distributor.map_or(&[][..], |board| board.way_families);
	let way_family = if way_families.is_empty() { None } else { way_value_reaching(fuse, connected, way_families, view) };
	let ladder = way_family.map_or_else(|| fuse_ladder(fuse, standard), |family| ladder_for_family(family.name(), standard));
	let pick = rating_at_or_above(amps, ladder);
	match way_limit(fuse, connected, view).filter(|limit| pick.rating > *limit) {
		Some(limit) => SlotPick { ladder, pick, held_to: Some(limit), rating: largest_rung_within(limit, ladder) },
		None => SlotPick { ladder, pick, held_to: None, rating: pick.rating },
	}
}

impl SlotPick {
	fn held_note(&self) -> String {
		self.held_to.map_or_else(String::new, |limit| format!(" — held to the output's {}A rating", number_to_string(limit)))
	}

	fn family_max(&self) -> Option<f64> {
		self.pick.above_top.then(|| self.ladder.last().copied().unwrap_or(0.0))
	}
}

fn parallel_note(conductors: f64, per_fuse: f64) -> String {
	if conductors > 1.0 { format!(" ÷ {} parallel conductors = {}A per fuse", number_to_string(conductors), to_fixed(per_fuse, 1)) } else { String::new() }
}

/// The current a device needs protecting for, and how that was arrived at.
struct DeviceDemand {
	amps: f64,
	text: String,
}

/// What a property or field says when it isn't just zero.
fn non_zero(value: Option<f64>) -> Option<f64> {
	value.filter(|value| *value != 0.0 && !value.is_nan())
}

fn extra_value(node: &DiagramNode, key: &str) -> Option<f64> {
	node.data.extra.get(key).map(value_to_number)
}

/// A fuse's side of a converter: whether what's between them passes current on, on a positive port that says which side it is.
/// Routes from both sides make it neither.
fn fuse_is_on_converter_output(converter: &DiagramNode, fuse: &DiagramNode, view: DiagramView<'_>) -> bool {
	fuse_side_of_converter(converter, fuse, view) == Some(true)
}

/// `true` for the output side.
pub(crate) fn fuse_side_of_converter(converter: &DiagramNode, fuse: &DiagramNode, view: DiagramView<'_>) -> Option<bool> {
	let mut side = None;
	for wire in wires_at_node(view.wires, &converter.id) {
		let own_port = if wire.source_node_id == converter.id { &wire.source_port_id } else { &wire.target_port_id };
		let Some(port) = converter.port(own_port).filter(|port| has_port_type(port, "DC+")) else { continue };
		let is_output = match port.role {
			Some(PortRole::In) => false,
			Some(PortRole::Out | PortRole::Load | PortRole::Bat) => true,
			_ => continue,
		};
		if reaches_through(converter, far_node_id(wire, &converter.id), fuse, view, &joins_conductors) {
			if side.is_some_and(|side| side != is_output) {
				return None;
			}
			side = Some(is_output);
		}
	}
	side
}

/// Protection that sizes itself or sits inline, and what only passes current between conductors.
fn joins_conductors(node: &DiagramNode) -> bool {
	let protection = component_spec(node.data.component_id.as_deref().unwrap_or("")).protection;
	let capabilities = node_capabilities(node);
	protection.is_some_and(|protection| protection.auto_size == Some(true) || protection.inline == Some(true)) || capabilities.is_pass_through_control || capabilities.is_wire_junction
}

/// A converter's current on the input side, up to what the model says it takes.
fn converter_input_current(converter: &DiagramNode, output_amps: f64, input_volts: f64, output_volts: f64) -> (f64, bool) {
	/// The efficiency assumed when working back from output to input.
	const EFFICIENCY: f64 = 0.87;
	let amps = math_round(output_amps * output_volts / (input_volts * EFFICIENCY) * 10.0) / 10.0;
	let limit = converter.data.component_id.as_deref().zip(converter.data.model.as_deref()).and_then(|(id, model)| spec::model_spec(id, model)).and_then(|spec| spec.input_limit_a);
	match limit.filter(|limit| amps > *limit) {
		Some(limit) => (limit, true),
		None => (amps, false),
	}
}

/// What a device takes through a slot's fuse. Each kind of figure can overrule the last: control power, an inverter-charger, a
/// stated input current, a converter's side, an inverter's power, a drawn current, a board's default, a start-up peak.
fn device_demand(node: &DiagramNode, voltage: f64, fuse: &DiagramNode, buffers: &SizingBuffers, view: DiagramView<'_>, with_start_up: bool) -> Option<DeviceDemand> {
	let mut text = String::new();
	let mut known = false;
	let mut stated = 0.0;
	let runs_from_control_supply = key_capabilities(node).has_dc_control_supply;
	if runs_from_control_supply && let Some(supply) = control_supply(node, voltage) {
		text = format!("Control Power: {}W ÷ {}V = {}A", number_to_string(supply.watts), number_to_string(supply.volts), number_to_string(supply.amps));
		known = true;
		stated = supply.amps;
	}
	if !runs_from_control_supply {
		if let Some(current) = inverter_charger_current(node, voltage, view, None) {
			text = current.label;
			known = true;
			stated = current.amps;
		} else if let Some(property) = concept_property(&node.data.properties, "FUSE_SIZING_INPUT_CURRENT", false).filter(|property| property.value.as_ref().is_some_and(value_is_truthy)) {
			let amps = parse_float(&property_text(property));
			if amps > 0.0 {
				let base = base_id(&property.id).to_lowercase();
				// A slot says "Max Current" where a fuse on a connection says "Max Continuous Current".
				let what = if base == "max-current" { "Max Current" } else { crate::auto_fuse_sizing::input_current_label(&base).unwrap_or(&property.name) };
				text = format!("{what}: {}A", number_to_string(amps));
				known = true;
				stated = amps;
			}
		}
	}

	let mut amps = stated;
	let on_output = !view.nodes.is_empty() && fuse_is_on_converter_output(node, fuse, view);
	if known
		&& stated != 0.0
		&& is_dcdc(node)
		&& let (Some(input_volts), Some(output_volts)) = dcdc_volts(node)
		&& input_volts > 0.0
		&& output_volts > 0.0
	{
		if on_output {
			text = format!("{}V→{}V, output side: {}A", number_to_string(input_volts), number_to_string(output_volts), number_to_string(stated));
		} else {
			let (input_amps, limited) = converter_input_current(node, stated, input_volts, output_volts);
			let beside = if limited { " (the model's input limit)" } else { "" };
			text = format!("{}V→{}V, {}A out → {}A in{beside}", number_to_string(input_volts), number_to_string(output_volts), number_to_string(stated), number_to_string(input_amps));
			amps = input_amps;
		}
	}

	if is_inverter(node) && !(known && amps != 0.0) {
		let stated_watts = non_zero(concept_number(&node.data.properties, "INVERTER_REAL_POWER", true, None));
		let watts = stated_watts.or_else(|| non_zero(extra_value(node, "inverter-power"))).or_else(|| non_zero(extra_value(node, "wattage")));
		if let Some(watts) = watts {
			let from_property = non_zero(concept_number(&node.data.properties, "DEVICE_VOLTAGE", true, None));
			let from_field = || extra_value(node, property_id("DC_INPUT_VOLTAGE")).or_else(|| extra_value(node, property_id("DC_INPUT_VOLTAGE_MIN")));
			let volts = from_property.or_else(|| non_zero(from_field())).unwrap_or(voltage);
			amps = (watts / volts * 1.1).ceil();
			text = format!("{}W ÷ {}V × 1.1 = {}A", number_to_string(watts), number_to_string(volts), number_to_string(amps));
			known = true;
		}
	}

	if (!known || amps == 0.0)
		&& let Some(drawn) = sized_current(node, voltage, buffers.continuous).filter(|current| !current.is_assumed && current.amps > 0.0)
	{
		text = format!("Device draw: {}A", number_to_string(drawn.amps));
		known = true;
		amps = drawn.amps;
	}

	let row = component_spec(node.component_key());
	if row.distributor.is_some_and(|board| board.kind == DistributorKind::FuseBox && board.protects != Protects::BatteryTerminal) {
		if !known || amps == 0.0 {
			text = "Default for DC Fuse Box: 40A".to_string();
			amps = 40.0;
		}
		known = true;
	}

	if with_start_up && let Some(peak) = starting_current(node) {
		let running = if known && amps > 0.0 { amps } else { 0.0 };
		if peak > running {
			text = format!("Starting Current: {}A (start-up peak, {}A running)", number_to_string(peak), number_to_string(running));
			known = true;
			amps = peak;
		}
	}
	(known && amps > 0.0).then_some(DeviceDemand { amps, text })
}

/// The buffer and its wording for what a slot feeds.
fn slot_buffer(is_continuous: bool, buffers: &SizingBuffers) -> (f64, String) {
	if is_continuous { (buffers.continuous, continuous_load_label(buffers)) } else { (buffers.non_continuous, non_continuous_load_label(buffers)) }
}

/// A slot's fuse for one thing connected to it: a recommendation from the maker, what's behind it if it only joins conductors,
/// or what it takes under its buffer, split across parallel conductors.
pub(crate) fn rate_slot_for_device(node: &DiagramNode, voltage: f64, fuse: &DiagramNode, options: SlotOptions<'_>, conductors: f64, view: DiagramView<'_>, with_start_up: bool) -> SlotRating {
	let SlotOptions { standard, buffers } = options;
	if node_capabilities(node).is_wire_junction {
		return rate_slot_past_junction(node, voltage, fuse, options, conductors, view, with_start_up);
	}
	let connected = [node.id.clone()];
	if let Some(recommended) = victron_recommended(node, voltage) {
		let slot = pick_slot_rating(recommended.amps, fuse, &connected, view, standard);
		return SlotRating {
			rating: format!("{}A", number_to_string(slot.rating)),
			calculation_info: Some(SlotCalculation {
				rated_current: recommended.amps,
				calculated_min: recommended.amps,
				source: recommended.label,
				was_auto_sized: true,
				multiplier: 1.0,
				multiplier_label: "Manufacturer recommended".to_string(),
				family_cap_exceeded: slot.pick.above_top.then_some(true),
				family_max: slot.family_max(),
			}),
		};
	}
	let Some(demand) = device_demand(node, voltage, fuse, &buffers, view, with_start_up) else {
		return SlotRating::default();
	};
	let (multiplier, multiplier_label) = slot_buffer(is_continuous_source(node), &buffers);
	let divisor = larger(conductors, 1.0);
	let calculated_min = demand.amps * multiplier / divisor;
	let slot = pick_slot_rating(calculated_min, fuse, &connected, view, standard);
	SlotRating {
		rating: format!("{}A", number_to_string(slot.rating)),
		calculation_info: Some(SlotCalculation {
			rated_current: demand.amps,
			calculated_min,
			source: format!("{} × {}{}{}", demand.text, number_to_string(multiplier), parallel_note(divisor, calculated_min), slot.held_note()),
			was_auto_sized: true,
			multiplier,
			multiplier_label,
			family_cap_exceeded: slot.pick.above_top.then_some(true),
			family_max: slot.family_max(),
		}),
	}
}

/// A junction in a slot's way stands for what's behind it: the one part there, or all of them as parallel branches.
fn rate_slot_past_junction(junction: &DiagramNode, voltage: f64, fuse: &DiagramNode, options: SlotOptions<'_>, conductors: f64, view: DiagramView<'_>, with_start_up: bool) -> SlotRating {
	let (parts, exclusive_throws) = parts_through_junction(junction, &fuse.id, view);
	let mut rating = match &parts[..] {
		[] => return SlotRating::default(),
		[only] => {
			let Some(node) = node_with_id(view, &only.node_id) else { return SlotRating::default() };
			rate_slot_for_device(node, voltage, fuse, options, conductors, view, with_start_up)
		}
		[first, ..] => {
			let selected = !exclusive_throws.is_empty();
			let group = ConnectedComponent {
				node_id: first.node_id.clone(),
				label: first.label.clone(),
				component_id: first.component_id.clone(),
				port_kind: first.port_kind.clone(),
				grouped_nodes: Some(parts.iter().map(|part| GroupedNode { node_id: part.node_id.clone(), label: part.label.clone(), component_id: part.component_id.clone() }).collect()),
				group_type: Some("parallel".to_string()),
				grouped_strings: selected.then(|| parts.iter().map(|part| vec![part.node_id.clone()]).collect()),
				exclusive_throws: selected.then_some(exclusive_throws),
			};
			rate_slot_for_group(&group, view, voltage, fuse, options, conductors)
		}
	};
	if let Some(calculation) = &mut rating.calculation_info {
		let through = junction.data.label.as_deref().unwrap_or("connector");
		calculation.source = format!("Through {through}: {}", calculation.source);
	}
	rating
}

/// One independent way through a group's strings: the worst member in it, and how many are there.
struct GroupBranch<'a> {
	amps: f64,
	members: usize,
	ids: &'a [String],
}

/// The description of a group with independent strings, and what they come to: branches on no selector add up, and each
/// selector adds only its worst position.
fn describe_strings(strings: &[Vec<String>], exclusive_throws: &[Vec<Vec<String>>], rated: &[(&DiagramNode, f64)]) -> (String, f64) {
	let mut branches: Vec<GroupBranch<'_>> = Vec::new();
	for ids in strings {
		let amps: Vec<f64> = ids.iter().filter_map(|id| rated.iter().find(|(node, _)| &node.id == id).map(|(_, amps)| *amps)).collect();
		if !amps.is_empty() {
			branches.push(GroupBranch { amps: amps.iter().copied().fold(f64::NEG_INFINITY, larger), members: amps.len(), ids });
		}
	}
	let mut parts = Vec::new();
	let mut total = 0.0;
	for branch in &branches {
		let selected = exclusive_throws.iter().flatten().any(|throw| branch.ids.iter().any(|id| throw.contains(id)));
		if selected {
			continue;
		}
		let amps = number_to_string(branch.amps);
		parts.push(if branch.members <= 1 { format!("{amps}A") } else { format!("{}×series @ {amps}A", branch.members) });
		total += branch.amps;
	}
	for throws in exclusive_throws {
		let positions: Vec<f64> = throws
			.iter()
			.map(|throw| branches.iter().filter(|branch| branch.ids.iter().any(|id| throw.contains(id))).fold(-0.0, |sum, branch| sum + branch.amps))
			.collect();
		let worst = positions.iter().copied().fold(0.0, larger);
		let listed: Vec<String> = positions.iter().map(|amps| format!("{}A", number_to_string(*amps))).collect();
		parts.push(format!("worst of {} selector positions ({})", positions.len(), listed.join(" | ")));
		total += worst;
	}
	let plural = if parts.len() > 1 { "es" } else { "" };
	(format!("{} parallel branch{plural}: {} = {}A", parts.len(), parts.join(" + "), to_fixed(total, 2)), total)
}

/// A slot's fuse for a group: the branches' currents together, or a start-up peak if that's more, under the buffer the group
/// calls for. One member is just that member.
pub(crate) fn rate_slot_for_group(group: &ConnectedComponent, view: DiagramView<'_>, voltage: f64, fuse: &DiagramNode, options: SlotOptions<'_>, conductors: f64) -> SlotRating {
	let SlotOptions { standard, buffers } = options;
	let grouped = group.grouped_nodes.as_deref().unwrap_or_default();
	if grouped.len() < 2 {
		let Some(node) = node_with_id(view, &group.node_id) else { return SlotRating::default() };
		return rate_slot_for_device(node, voltage, fuse, options, conductors, view, true);
	}
	let members: Vec<&DiagramNode> = grouped.iter().filter_map(|member| node_with_id(view, &member.node_id)).collect();
	let rated: Vec<(&DiagramNode, f64)> = members
		.iter()
		.filter_map(|member| {
			let rating = rate_slot_for_device(member, voltage, fuse, options, 1.0, view, false);
			rating.calculation_info.map(|calculation| (*member, calculation.rated_current))
		})
		.collect();
	if rated.is_empty() && !members.iter().any(|member| starting_current(member).is_some()) {
		return SlotRating::default();
	}

	let strings = group.grouped_strings.as_deref().filter(|strings| !strings.is_empty());
	let (mut description, mut total) = if let Some(strings) = strings {
		describe_strings(strings, group.exclusive_throws.as_deref().unwrap_or_default(), &rated)
	} else {
		let total = rated.iter().fold(-0.0, |sum, (_, amps)| sum + amps);
		let name = if group.group_type.as_deref() == Some("series") { "Series-parallel" } else { "Parallel" };
		let listed: Vec<String> = rated.iter().map(|(_, amps)| format!("{}A", number_to_string(*amps))).collect();
		(format!("{name} branch: {} = {}A", listed.join(" + "), number_to_string(total)), total)
	};

	let mut peak: Option<(f64, String)> = None;
	for member in &members {
		let running = rated.iter().find(|(node, _)| node.id == member.id).map_or(0.0, |(_, amps)| *amps);
		if let Some(amps) = starting_current(member).filter(|amps| running < *amps)
			&& peak.as_ref().is_none_or(|(most, _)| amps > *most)
		{
			peak = Some((amps, device_label(member)));
		}
	}
	if let Some((amps, name)) = peak.filter(|(amps, _)| total < *amps) {
		description = format!("{description}, raised to {name}'s start-up peak {}A", number_to_string(amps));
		total = amps;
	}

	let (multiplier, multiplier_label) = slot_buffer(members.iter().any(|member| is_continuous_source(member)), &buffers);
	let divisor = larger(conductors, 1.0);
	let calculated_min = total * multiplier / divisor;
	let ids: Vec<String> = grouped.iter().map(|member| member.node_id.clone()).collect();
	let slot = pick_slot_rating(calculated_min, fuse, &ids, view, standard);
	SlotRating {
		rating: format!("{}A", number_to_string(slot.rating)),
		calculation_info: Some(SlotCalculation {
			rated_current: total,
			calculated_min,
			source: format!("{description} × {}{}{}", number_to_string(multiplier), parallel_note(divisor, calculated_min), slot.held_note()),
			was_auto_sized: true,
			multiplier,
			multiplier_label,
			family_cap_exceeded: None,
			family_max: None,
		}),
	}
}

/// How many fuses a holder that sits on a battery's terminal has.
fn battery_terminal_slots(node: &DiagramNode) -> Option<u32> {
	let board = component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor?;
	(board.protects == Protects::BatteryTerminal).then_some(board.slots?)
}

/// The ranges the holder's models take, one model's if it says which, otherwise from the smallest to the largest of any.
fn holder_fuse_range(node: &DiagramNode) -> Option<(f64, f64)> {
	let id = node.data.component_id.as_deref()?;
	if let Some(model) = node.data.model.as_deref().filter(|model| !model.is_empty()) {
		return spec::model_spec(id, model).and_then(|spec| spec.fuse_range_a);
	}
	spec::models_of(id).iter().filter_map(|row| row.spec.fuse_range_a).reduce(|(low, high), (min, max)| (if min < low { min } else { low }, if max > high { max } else { high }))
}

/// A battery-terminal holder sized for the bank as a whole, on the fuses it can hold.
fn size_battery_terminal_holder(holder: &DiagramNode, view: DiagramView<'_>, voltage: f64, options: SlotOptions<'_>) -> Option<MainFuseSizing> {
	let ladder = fuse_ladder(holder, options.standard);
	let fitting: Vec<f64> = match holder_fuse_range(holder) {
		Some((min, max)) => ladder.iter().copied().filter(|rung| min <= *rung && *rung <= max).collect(),
		None => ladder.to_vec(),
	};
	let request = MainFuseRequest { node: holder, view, voltage, buffers: options.buffers, installation_standard: None };
	size_main_fuse(&request, &fitting)
}

pub(crate) fn rate_battery_terminal_holder(holder: &DiagramNode, view: DiagramView<'_>, voltage: f64, options: SlotOptions<'_>) -> SlotRating {
	size_battery_terminal_holder(holder, view, voltage, options).map_or_else(SlotRating::default, SlotRating::from)
}

/// A two-way holder sized for one of its branches: what else is on the holder's positive side doesn't count.
fn size_holder_branch(holder: &DiagramNode, branch_id: &str, view: DiagramView<'_>, voltage: f64, options: SlotOptions<'_>) -> Option<MainFuseSizing> {
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	let wires: Vec<Wire> = view.wires.iter().filter(|wire| !is_on_other_branch(wire, holder, branch_id, view, netlist)).cloned().collect();
	size_battery_terminal_holder(holder, DiagramView { nodes: view.nodes, wires: &wires }, voltage, options)
}

/// Whether a part ranks after the others on a two-way holder: what distributes or holds charge rather than draws.
fn ranks_after_branches(node: &DiagramNode) -> bool {
	let capabilities = node_capabilities(node);
	node.data.category.as_deref() == Some("busbars")
		|| capabilities.is_busbar
		|| component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor.is_some()
		|| capabilities.is_battery
		|| (capabilities.is_shunt && node.data.component_id.as_deref().unwrap_or("").to_lowercase().contains("bms"))
}

/// What a holder's positive wires protect, apart from its feed. Sorted by `ranks_after_branches`, unless a battery is among
/// what it reaches: then in wire order, without the battery.
pub(crate) fn protected_branches(holder: &DiagramNode, view: DiagramView<'_>) -> Vec<ConnectedComponent> {
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	let mut seen: HashSet<&str> = HashSet::new();
	let mut rows: Vec<(bool, ConnectedComponent)> = Vec::new();
	let mut found_battery = false;
	for wire in wires_at_node(view.wires, &holder.id) {
		if !is_positive_at(netlist, holder, wire) {
			continue;
		}
		let own_port = if wire.source_node_id == holder.id { &wire.source_port_id } else { &wire.target_port_id };
		if holder.port(own_port).is_some_and(|port| port.role == Some(PortRole::In)) {
			continue;
		}
		let far = far_node_id(wire, &holder.id);
		if !seen.insert(far) {
			continue;
		}
		let Some(node) = node_with_id(view, far) else { continue };
		if key_capabilities(node).is_battery {
			found_battery = true;
			continue;
		}
		let non_empty = |text: &Option<String>| text.as_deref().filter(|text| !text.is_empty()).map(str::to_string);
		let row = ConnectedComponent {
			node_id: far.to_string(),
			label: non_empty(&node.data.label).or_else(|| non_empty(&node.data.component_id)).unwrap_or_else(|| "Protected branch".to_string()),
			component_id: node.data.component_id.clone().unwrap_or_default(),
			port_kind: "DC+".to_string(),
			grouped_nodes: None,
			group_type: None,
			grouped_strings: None,
			exclusive_throws: None,
		};
		rows.push((ranks_after_branches(node), row));
	}
	if !found_battery {
		rows.sort_by_key(|(ranks_after, _)| *ranks_after);
	}
	rows.into_iter().map(|(_, row)| row).collect()
}

/// A wire on a two-way holder that belongs to the rest of the holder, when sizing it for one of its branches.
fn is_on_other_branch(wire: &Wire, holder: &DiagramNode, branch_id: &str, view: DiagramView<'_>, netlist: &Netlist<'_>) -> bool {
	if wire.source_node_id != holder.id && wire.target_node_id != holder.id {
		return false;
	}
	if !is_positive_at(netlist, holder, wire) {
		return false;
	}
	let far = far_node_id(wire, &holder.id);
	far != branch_id && !node_with_id(view, far).is_some_and(|node| key_capabilities(node).is_battery)
}

/// A battery-terminal holder's rating: one slot for the bank, or on a two-way one, its share for this branch alone. Other
/// holders aren't sized here.
pub(crate) fn rate_holder_for(holder: &DiagramNode, connection_id: &str, view: DiagramView<'_>, options: SlotOptions<'_>) -> Option<SlotRating> {
	let slots = battery_terminal_slots(holder);
	if !matches!(slots, Some(1 | 2)) {
		return None;
	}
	let voltage = slot_voltage(view.nodes);
	if slots == Some(2) && protected_branches(holder, view).iter().any(|branch| branch.node_id == connection_id) {
		return Some(size_holder_branch(holder, connection_id, view, voltage, options).map_or_else(SlotRating::default, SlotRating::from));
	}
	Some(rate_battery_terminal_holder(holder, view, voltage, options))
}

/// The rating a slot on `fuse` should have for one part wired to it.
pub fn suggest_slot_rating(fuse: &DiagramNode, connection: &DiagramNode, view: DiagramView<'_>, args: &FuseArgs) -> SlotRating {
	let options = SlotOptions::from_args(args);
	rate_holder_for(fuse, &connection.id, view, options).unwrap_or_else(|| {
		let conductors = conductors_between(&fuse.id, &connection.id, view.wires);
		rate_slot_for_device(connection, slot_voltage(view.nodes), fuse, options, conductors, view, true)
	})
}

/// The rating a slot on `fuse` should have for a part or group of them sharing it.
pub fn suggest_slot_rating_for_group(fuse: &DiagramNode, group: &ConnectedComponent, view: DiagramView<'_>, args: &FuseArgs) -> SlotRating {
	let options = SlotOptions::from_args(args);
	rate_holder_for(fuse, &group.node_id, view, options).unwrap_or_else(|| {
		let conductors = conductors_between(&fuse.id, &group.node_id, view.wires);
		rate_slot_for_group(group, view, slot_voltage(view.nodes), fuse, options, conductors)
	})
}

/// A split holder is asked about by its own id: the position of it wired to any of these parts answers instead.
pub fn position_serving<'a>(positions: &'a [PositionNode], holder_id: &'a str, connected: &[&str], view: DiagramView<'a>) -> &'a str {
	for position in positions.iter().filter(|position| position.parent_id == holder_id) {
		let Some(node) = node_with_id(view, &position.id) else { continue };
		let serves = |component: &ConnectedComponent| {
			connected.contains(&component.node_id.as_str()) || component.grouped_nodes.iter().flatten().any(|member| connected.contains(&member.node_id.as_str()))
		};
		if components_by_port(node, view).iter().any(|(_, component)| serves(component)) {
			return &position.id;
		}
	}
	holder_id
}


/// One board whose fuses should change: what `auto_populate_distributor_fuses` and `recalculate_distributor_fuses` give, a list of.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct BoardFuses {
	#[serde(rename = "nodeId")]
	pub node_id: String,
	pub fuses: Vec<DistributorFuse>,
	/// What the holder's own rating should follow, on a one-way battery-terminal holder.
	#[serde(rename = "mirrorRating", skip_serializing_if = "Option::is_none")]
	pub mirror_rating: Option<MirrorRating>,
}

impl BoardFuses {
	fn new(board: &DiagramNode, fuses: Vec<DistributorFuse>) -> BoardFuses {
		BoardFuses { node_id: board.id.clone(), fuses, mirror_rating: None }
	}
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MirrorRating {
	pub rating: f64,
	pub based_on_device: String,
	pub based_on_current: f64,
	pub multiplier: f64,
	pub multiplier_label: String,
	pub force: bool,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub family_cap_exceeded: Option<bool>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub family_max: Option<f64>,
}

/// A number that doesn't parse has nothing to follow.
fn mirror_rating(sizing: &MainFuseSizing, device: &str, force: bool) -> Option<MirrorRating> {
	let rating = parse_float(&sizing.rating);
	if rating.is_nan() {
		return None;
	}
	let calculation = &sizing.calculation_info;
	Some(MirrorRating {
		rating,
		based_on_device: if calculation.source.is_empty() { device.to_string() } else { calculation.source.clone() },
		based_on_current: calculation.rated_current,
		multiplier: calculation.multiplier,
		multiplier_label: calculation.multiplier_label.clone(),
		force,
		family_cap_exceeded: sizing.exceeds_family.then_some(true),
		family_max: sizing.family_max,
	})
}

/// Sizing as kept on a holder's fuse.
fn holder_calculation(sizing: &MainFuseSizing) -> Value {
	let mut value = calculation_value(sizing);
	if sizing.exceeds_family
		&& let Value::Object(fields) = &mut value
	{
		fields.insert("familyCapExceeded".to_string(), Value::Bool(true));
		if let Some(family_max) = sizing.family_max {
			fields.insert("familyMax".to_string(), json!(family_max));
		}
	}
	value
}

fn slot_calculation_value(rating: &SlotRating) -> Option<Value> {
	rating.calculation_info.as_ref().map(|calculation| serde_json::to_value(calculation).expect("a struct of scalars serializes"))
}

/// Whether two values say the same to the app: numbers by value, whichever way they're written, and an object's fields in the
/// same order. Not `==`, which holds 1 and 1.0 different, and ignores order.
pub(crate) fn same_value(a: &Value, b: &Value) -> bool {
	match (a, b) {
		(Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
		(Value::Array(a), Value::Array(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same_value(a, b)),
		(Value::Object(a), Value::Object(b)) => a.len() == b.len() && a.iter().zip(b).all(|((key_a, a), (key_b, b))| key_a == key_b && same_value(a, b)),
		_ => a == b,
	}
}

fn same_optional_value(a: Option<&Value>, b: Option<&Value>) -> bool {
	match (a, b) {
		(Some(a), Some(b)) => same_value(a, b),
		(None, None) => true,
		_ => false,
	}
}

fn set_extra(fuse: &mut DistributorFuse, key: &str, value: Option<Value>) {
	match value {
		Some(value) => fuse.extra.insert(key.to_string(), value),
		None => fuse.extra.remove(key),
	};
}

fn non_empty_text(text: Option<&String>) -> Option<&str> {
	text.map(String::as_str).filter(|text| !text.is_empty())
}

/// Whether a fuse on a board says something other than a part is on it.
fn points_at_distribution(fuse: &DistributorFuse, view: DiagramView<'_>) -> bool {
	non_empty_text(fuse.connected_node_id.as_ref()).and_then(|id| node_with_id(view, id)).is_some_and(ranks_after_branches)
}

/// A slot whose fuse holds nothing worth keeping, so something unconnected can have it. Slot identity and look don't count.
fn is_blank_slot(fuse: &DistributorFuse) -> bool {
	let is_blank = |text: &Option<String>| text.as_deref().is_none_or(|text| text.trim().is_empty());
	is_blank(&fuse.connected_node_id)
		&& is_blank(&fuse.label)
		&& is_blank(&fuse.amp)
		&& ["groupedNodeIds", "position", "connectedPosition"].iter().all(|key| match fuse.extra.get(*key) {
			None | Some(Value::Null) => true,
			Some(Value::Array(items)) => items.is_empty(),
			Some(_) => false,
		})
}

fn holds_part(connection: &ConnectedComponent, id: &str) -> bool {
	connection.node_id == id || connection.grouped_nodes.iter().flatten().any(|member| member.node_id == id)
}

/// What a fuse's connection leads to among these, walking on through protection, isolators and pass-through devices, giving up
/// after 20 nodes.
fn connection_through(start: &str, connections: &[ConnectedComponent], view: DiagramView<'_>) -> Option<usize> {
	let can_pass = |node: &DiagramNode| has_inline_protection(node) || is_isolator(node) || is_pass_through(node);
	if !node_with_id(view, start).is_some_and(can_pass) {
		return None;
	}
	let mut seen: HashSet<&str> = HashSet::from([start]);
	let mut waiting: VecDeque<&str> = VecDeque::from([start]);
	while let Some(at) = waiting.pop_front() {
		for wire in view.wires.iter().filter(|wire| wire.source_node_id == at || wire.target_node_id == at) {
			let far = far_node_id(wire, at);
			if !seen.insert(far) {
				continue;
			}
			if let Some(found) = connections.iter().position(|connection| holds_part(connection, far)) {
				return Some(found);
			}
			if node_with_id(view, far).is_some_and(can_pass) {
				waiting.push_back(far);
			}
		}
		if seen.len() > 20 {
			return None;
		}
	}
	None
}

/// Whether a board's fuse is for this slot's connection, directly or through what passes current on.
fn fuse_reaches(fuse: &DistributorFuse, connection: &ConnectedComponent, view: DiagramView<'_>) -> bool {
	is_for_connection(fuse, connection)
		|| non_empty_text(fuse.connected_node_id.as_ref()).is_some_and(|id| connection_through(id, std::slice::from_ref(connection), view).is_some())
}

fn take_port_connection(by_port: &mut Vec<(String, ConnectedComponent)>, port: &str) -> Option<ConnectedComponent> {
	let at = by_port.iter().position(|(id, _)| id == port)?;
	Some(by_port.swap_remove(at).1)
}

/// What a board has to work with, the same through a whole pass.
#[derive(Clone, Copy)]
struct Board<'a> {
	node: &'a DiagramNode,
	view: DiagramView<'a>,
	voltage: f64,
	options: SlotOptions<'a>,
}

impl<'a> Board<'a> {
	/// A new fuse for what's on a slot.
	fn new_fuse(&self, connection: &ConnectedComponent) -> DistributorFuse {
		let conductors = conductors_between(&self.node.id, &connection.node_id, self.view.wires);
		let rating = rate_slot_for_group(connection, self.view, self.voltage, self.node, self.options, conductors);
		let mut fuse = DistributorFuse {
			label: Some(connection.label.clone()),
			amp: Some(rating.rating.clone()),
			connected_node_id: Some(connection.node_id.clone()),
			calculation_info: slot_calculation_value(&rating),
			extra: BTreeMap::new(),
		};
		write_connection(&mut fuse, connection);
		fuse
	}

	fn connections(&self, spec: &crate::tables::component_spec::Distributor) -> Vec<ConnectedComponent> {
		if spec.kind == DistributorKind::FuseBox && spec.protects == Protects::Ways {
			dc_appliances(self.node, self.view)
		} else {
			components_by_port(self.node, self.view).into_iter().map(|(_, connection)| connection).collect()
		}
	}

	/// A PV board's fuses as they should be, if that's different.
	fn changed_string_fuses(&self, args: &FuseArgs, force: bool) -> Option<BoardFuses> {
		let args = FuseArgs { force, every_position: false, ..args.clone() };
		let fuses = build_pv_string_fuses(self.node, self.view, &args);
		let same_fuse = |(old, new): (&DistributorFuse, &DistributorFuse)| {
			old.amp == new.amp
				&& old.label == new.label
				&& old.connected_node_id == new.connected_node_id
				&& fuse_position(old) == fuse_position(new)
				&& same_optional_value(old.calculation_info.as_ref(), new.calculation_info.as_ref())
		};
		let unchanged = self.node.data.fuses.len() == fuses.len() && self.node.data.fuses.iter().zip(&fuses).all(same_fuse);
		(!unchanged).then(|| BoardFuses::new(self.node, fuses))
	}

	/// A power-in block's fuses as they should be, if what the user would see has changed.
	fn changed_power_in_fuses(&self, existing: &[DistributorFuse], force: bool) -> Option<BoardFuses> {
		let fuses = build_class_t_power_in_fuses(self.node, self.view, self.voltage, self.options.buffers, force);
		(!same_slot_contents(existing, &fuses)).then(|| BoardFuses::new(self.node, fuses))
	}
}

/// The parts of a fuse a slot's contents are told by. How it was sized isn't one.
fn same_slot_contents(a: &[DistributorFuse], b: &[DistributorFuse]) -> bool {
	a.len() == b.len()
		&& a.iter().zip(b).all(|(a, b)| a.amp == b.amp && a.label == b.label && a.connected_node_id == b.connected_node_id && a.extra.get("groupedNodeIds") == b.extra.get("groupedNodeIds"))
}

/// Whether the rated current on a node is one the user set by hand.
fn has_overridden_rating(node: &DiagramNode) -> bool {
	let rated = node.data.properties.iter().find(|property| property.id == property_id("RATED_CURRENT") || property.id == "rating" || property.name.to_lowercase() == "rated current");
	rated.is_some_and(|property| is_user_override(property.calculation_info.as_ref()))
}

/// Labels a one-way holder's fuse: what it protects, what it says already, or failing those, "Protected branch".
fn single_way_label(branches: &[ConnectedComponent], existing: Option<&DistributorFuse>) -> String {
	let from_branch = branches.first().map(|branch| branch.label.as_str()).filter(|label| !label.is_empty());
	let from_fuse = existing.and_then(|fuse| non_empty_text(fuse.label.as_ref()));
	from_branch.or(from_fuse).unwrap_or("Protected branch").to_string()
}

fn single_way_connection(branches: &[ConnectedComponent], existing: Option<&DistributorFuse>) -> Option<String> {
	let from_branch = branches.first().map(|branch| branch.node_id.as_str()).filter(|id| !id.is_empty());
	from_branch.map(str::to_string).or_else(|| existing.and_then(|fuse| fuse.connected_node_id.clone()))
}

/// `protected_branches` always names a branch, so past the first line is only what happens if that changes.
fn two_way_label(branch: &ConnectedComponent, existing: Option<&DistributorFuse>, index: usize) -> String {
	if !branch.label.is_empty() {
		return branch.label.clone();
	}
	existing.and_then(|fuse| non_empty_text(fuse.label.as_ref())).map_or_else(|| format!("Slot {}", index + 1), str::to_string)
}

fn with_mirror(board: &DiagramNode, fuse: DistributorFuse, mirror: Option<MirrorRating>, unchanged: bool, force: bool) -> Option<BoardFuses> {
	let keep_as_is = match mirror {
		None => unchanged,
		Some(_) => !force && unchanged && has_overridden_rating(board),
	};
	(!keep_as_is).then(|| BoardFuses { node_id: board.id.clone(), fuses: vec![fuse], mirror_rating: mirror })
}

/// What a populated one-way holder should say, if anything's changed.
fn populate_single_way(board: Board<'_>, existing: &[DistributorFuse]) -> Option<BoardFuses> {
	let first = existing.first();
	if first.is_some_and(|fuse| is_user_override(fuse.calculation_info.as_ref())) {
		return None;
	}
	let sizing = size_battery_terminal_holder(board.node, board.view, board.voltage, board.options)?;
	let branches = protected_branches(board.node, board.view);
	let label = single_way_label(&branches, first);
	let mut fuse = DistributorFuse {
		amp: Some(sizing.rating.clone()),
		connected_node_id: single_way_connection(&branches, first),
		calculation_info: Some(holder_calculation(&sizing)),
		label: Some(label.clone()),
		extra: BTreeMap::new(),
	};
	inherit_slot_style(&mut fuse, first);
	let mirror = mirror_rating(&sizing, &label, false);
	let unchanged = first.is_some_and(|old| {
		old.amp == fuse.amp && old.label == fuse.label && old.connected_node_id == fuse.connected_node_id && same_optional_value(old.calculation_info.as_ref(), fuse.calculation_info.as_ref())
	});
	with_mirror(board.node, fuse, mirror, unchanged, false)
}

/// What a populated two-way holder should say, if anything's changed: a fuse for each branch it has room for.
fn populate_two_way(board: Board<'_>, existing: &[DistributorFuse]) -> Option<BoardFuses> {
	let branches = protected_branches(board.node, board.view);
	let room = slot_capacity(board.node) as usize;
	let fuses: Vec<DistributorFuse> = branches
		.iter()
		.take(room)
		.enumerate()
		.map(|(index, branch)| {
			let old = existing.get(index);
			if let Some(old) = old.filter(|old| is_user_override(old.calculation_info.as_ref())) {
				return old.clone();
			}
			let sizing = size_holder_branch(board.node, &branch.node_id, board.view, board.voltage, board.options);
			let sized_rating = sizing.as_ref().map(|sizing| sizing.rating.clone()).filter(|rating| !rating.is_empty());
			let amp = sized_rating.or_else(|| old.and_then(|old| non_empty_text(old.amp.as_ref())).map(str::to_string)).unwrap_or_default();
			let mut fuse = DistributorFuse {
				label: Some(two_way_label(branch, old, index)),
				amp: Some(amp),
				connected_node_id: Some(branch.node_id.clone()),
				calculation_info: sizing.as_ref().map(holder_calculation),
				extra: BTreeMap::new(),
			};
			inherit_slot_style(&mut fuse, old);
			write_connection(&mut fuse, branch);
			fuse
		})
		.collect();
	(!same_slot_contents(&fuses, existing)).then(|| BoardFuses::new(board.node, fuses))
}

/// A board with numbered positions: each position's fuse follows what's wired to it, wherever that fuse was.
fn populate_positions(board: Board<'_>, ports: &[&str], existing: &[DistributorFuse]) -> Option<BoardFuses> {
	let mut by_port = components_by_port(board.node, board.view);
	let slots: Vec<Option<ConnectedComponent>> = ports.iter().map(|port| take_port_connection(&mut by_port, port)).collect();
	let in_place: Vec<bool> = existing.iter().enumerate().map(|(at, fuse)| slots.get(at).and_then(Option::as_ref).is_some_and(|slot| fuse_reaches(fuse, slot, board.view))).collect();

	let last_filled = slots.iter().rposition(Option::is_some).map_or(0, |at| at + 1);
	let positions = last_filled.max(slots.len().min(existing.len()));
	let mut moved: BTreeSet<usize> = BTreeSet::new();
	let placed: Vec<Option<DistributorFuse>> = (0..positions)
		.map(|at| {
			let slot = slots[at].as_ref()?;
			let in_slot = existing.get(at);
			if let Some(fuse) = in_slot {
				if fuse_reaches(fuse, slot, board.view) {
					return Some(fuse.clone());
				}
				if is_user_override(fuse.calculation_info.as_ref()) && has_no_connection(fuse) {
					let mut kept = fuse.clone();
					if non_empty_text(kept.label.as_ref()).is_none() {
						kept.label = Some(slot.label.clone());
					}
					write_connection(&mut kept, slot);
					return Some(kept);
				}
			}
			let elsewhere = existing.iter().enumerate().find(|(other, fuse)| *other != at && !moved.contains(other) && !in_place[*other] && is_for_connection(fuse, slot));
			let mut fuse = match elsewhere {
				Some((other, fuse)) => {
					moved.insert(other);
					fuse.clone()
				}
				None => board.new_fuse(slot),
			};
			fuse.extra.remove("slotId");
			inherit_slot_style(&mut fuse, in_slot);
			Some(fuse)
		})
		.collect();

	let mut fuses: Vec<DistributorFuse> = placed
		.into_iter()
		.enumerate()
		.map(|(at, fuse)| {
			fuse.unwrap_or_else(|| {
				let old = existing.get(at);
				match old {
					Some(old) if !moved.contains(&at) && has_no_connection(old) => old.clone(),
					_ => empty_fuse(old),
				}
			})
		})
		.collect();
	// What was on a position past the board's last keeps its place at the end, unless it's been placed.
	let is_placed = |fuse: &DistributorFuse| slots.iter().flatten().any(|slot| is_for_connection(fuse, slot));
	fuses.extend(existing.iter().enumerate().skip(ports.len()).filter(|(at, fuse)| !moved.contains(at) && !is_placed(fuse)).map(|(_, fuse)| fuse.clone()));

	(fuses != existing).then(|| BoardFuses::new(board.node, fuses))
}

/// A board without numbered positions: what's not on a fuse yet takes the blank ones, then any room that's left.
fn populate_free_slots(board: Board<'_>, connections: &[ConnectedComponent], existing: &[DistributorFuse]) -> Option<BoardFuses> {
	let mut on_a_fuse: HashSet<&str> = HashSet::new();
	for fuse in existing {
		on_a_fuse.extend(non_empty_text(fuse.connected_node_id.as_ref()));
		on_a_fuse.extend(group_ids(fuse));
	}
	let is_unplaced = |connection: &&ConnectedComponent| !on_a_fuse.contains(connection.node_id.as_str()) && connection.grouped_nodes.iter().flatten().all(|member| !on_a_fuse.contains(member.node_id.as_str()));
	let mut unplaced = connections.iter().filter(is_unplaced);

	let mut fuses = existing.to_vec();
	let mut filled_any = false;
	for fuse in fuses.iter_mut().filter(|fuse| is_blank_slot(fuse)) {
		let Some(connection) = unplaced.next() else { break };
		let mut new = board.new_fuse(connection);
		inherit_slot_style(&mut new, Some(fuse));
		*fuse = new;
		filled_any = true;
	}
	let room = (slot_capacity(board.node) as usize).saturating_sub(fuses.len());
	let added: Vec<DistributorFuse> = unplaced.take(room).map(|connection| board.new_fuse(connection)).collect();
	if !filled_any && added.is_empty() {
		return None;
	}
	fuses.extend(added);
	Some(BoardFuses::new(board.node, fuses))
}

/// Fills in the fuses a diagram's boards don't have yet, leaving what the user has set. Lists the boards that change, and a board
/// that loses fuses to something that isn't a part is listed for that before anything else.
pub fn auto_populate_board_fuses(view: DiagramView<'_>, args: &FuseArgs) -> Vec<BoardFuses> {
	let voltage = slot_voltage(view.nodes);
	let options = SlotOptions::from_args(args);
	let mut changes = Vec::new();
	for node in view.nodes {
		let Some(spec) = component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor else { continue };
		let board = Board { node, view, voltage, options };
		if spec.protects == Protects::PvStrings {
			changes.extend(board.changed_string_fuses(args, false));
			continue;
		}
		let mut existing = node.data.fuses.clone();
		if spec.kind == DistributorKind::FuseBox && spec.protects != Protects::BatteryTerminal {
			let kept: Vec<DistributorFuse> = existing.iter().filter(|fuse| !points_at_distribution(fuse, view)).cloned().collect();
			if kept.len() != existing.len() {
				changes.push(BoardFuses::new(node, kept.clone()));
				existing = kept;
			}
		}
		let change = if spec.kind == DistributorKind::PowerIn {
			board.changed_power_in_fuses(&existing, false)
		} else if spec.protects == Protects::BatteryTerminal && spec.slots == Some(1) {
			populate_single_way(board, &existing)
		} else if spec.protects == Protects::BatteryTerminal && spec.slots == Some(2) {
			populate_two_way(board, &existing)
		} else if let Some(ports) = position_ports(node) {
			populate_positions(board, &ports, &existing)
		} else {
			populate_free_slots(board, &board.connections(&spec), &existing)
		};
		changes.extend(change);
	}
	changes
}

/// A one-way holder sized again, if anything about it has changed.
fn recalculate_single_way(board: Board<'_>, existing: &[DistributorFuse], force: bool) -> Option<BoardFuses> {
	let first = existing.first();
	if !force && first.is_some_and(|fuse| is_user_override(fuse.calculation_info.as_ref())) {
		return None;
	}
	let sizing = size_battery_terminal_holder(board.node, board.view, board.voltage, board.options)?;
	let branches = protected_branches(board.node, board.view);
	let label = single_way_label(&branches, first);
	let mut fuse = first.cloned().unwrap_or_default();
	fuse.connected_node_id = single_way_connection(&branches, first);
	fuse.amp = Some(sizing.rating.clone());
	fuse.calculation_info = Some(holder_calculation(&sizing));
	fuse.label = Some(label.clone());
	let mirror = mirror_rating(&sizing, &label, force);
	let unchanged = first.is_some_and(|old| old.amp == fuse.amp && same_optional_value(old.calculation_info.as_ref(), fuse.calculation_info.as_ref()));
	with_mirror(board.node, fuse, mirror, unchanged, force)
}

/// A two-way holder sized again. A holder none of whose branches can be sized stays as it is. A branch is one part, so unlike
/// `populate_two_way`, what a fuse says about a group stays on it.
fn recalculate_two_way(board: Board<'_>, existing: &[DistributorFuse], force: bool) -> Option<BoardFuses> {
	let mut branches = protected_branches(board.node, board.view);
	branches.truncate(slot_capacity(board.node) as usize);
	let sized: Vec<Option<MainFuseSizing>> = branches.iter().map(|branch| size_holder_branch(board.node, &branch.node_id, board.view, board.voltage, board.options)).collect();
	if sized.iter().all(Option::is_none) {
		return None;
	}
	let mut changed = false;
	let fuses: Vec<DistributorFuse> = branches
		.iter()
		.zip(&sized)
		.enumerate()
		.map(|(index, (branch, sizing))| {
			let old = existing.get(index);
			if let Some(old) = old.filter(|old| !force && is_user_override(old.calculation_info.as_ref())) {
				return old.clone();
			}
			let mut fuse = old.cloned().unwrap_or_default();
			fuse.label = Some(two_way_label(branch, old, index));
			fuse.connected_node_id = if branch.node_id.is_empty() { old.and_then(|old| old.connected_node_id.clone()) } else { Some(branch.node_id.clone()) };
			if let Some(sizing) = sizing {
				fuse.calculation_info = Some(holder_calculation(sizing));
				fuse.amp = Some(sizing.rating.clone());
			}
			match old {
				Some(old)
					if old.amp == fuse.amp && old.label == fuse.label && old.connected_node_id == fuse.connected_node_id && same_optional_value(old.calculation_info.as_ref(), fuse.calculation_info.as_ref()) =>
				{
					old.clone()
				}
				_ => {
					changed = true;
					fuse
				}
			}
		})
		.collect();
	(changed || fuses.len() != existing.len()).then(|| BoardFuses::new(board.node, fuses))
}

/// A group as a fuse remembers it, for when what the group was can't be found on the board any more.
fn group_remembered_by(fuse: &DistributorFuse, connected: &str, view: DiagramView<'_>) -> ConnectedComponent {
	let member = |id: &str| {
		let node = node_with_id(view, id);
		let text = |field: fn(&DiagramNode) -> Option<&String>| node.and_then(field).cloned().unwrap_or_default();
		GroupedNode { node_id: id.to_string(), label: text(|node| node.data.label.as_ref()), component_id: text(|node| node.data.component_id.as_ref()) }
	};
	ConnectedComponent {
		node_id: connected.to_string(),
		label: fuse.label.clone().unwrap_or_default(),
		component_id: String::new(),
		port_kind: "DC+".to_string(),
		grouped_nodes: Some(group_ids(fuse).into_iter().map(member).collect()),
		group_type: fuse.extra.get("groupType").and_then(Value::as_str).map(str::to_string),
		grouped_strings: fuse.extra.get("groupedStrings").cloned().and_then(|value| serde_json::from_value(value).ok()),
		exclusive_throws: fuse.extra.get("exclusiveThrows").cloned().and_then(|value| serde_json::from_value(value).ok()),
	}
}

/// A group as this fuse lists it: members in the fuse's order, then the rest by id, and the group named for them in that order.
fn group_in_fuse_order(group: &ConnectedComponent, fuse: &DistributorFuse) -> ConnectedComponent {
	let order = group_ids(fuse);
	let rank = |id: &str| order.iter().position(|member| *member == id).unwrap_or(usize::MAX);
	let mut members = group.grouped_nodes.clone().unwrap_or_default();
	members.sort_by(|a, b| rank(&a.node_id).cmp(&rank(&b.node_id)).then_with(|| a.node_id.cmp(&b.node_id)));
	let mut ordered = group.clone();
	if let Some(strings) = &mut ordered.grouped_strings {
		strings.sort_by_key(|string| string.first().and_then(|first| members.iter().position(|member| member.node_id == *first)));
	}
	ordered.node_id = members[0].node_id.clone();
	ordered.component_id = members[0].component_id.clone();
	ordered.label = joined_labels(members.iter().map(|member| member.label.as_str()));
	ordered.grouped_nodes = Some(members);
	ordered
}

/// Branches of a group that are the same whichever order they're in, and whichever order their parts are in.
fn canonical_strings(value: Option<&Value>) -> Option<BTreeSet<Vec<String>>> {
	let strings: Vec<Vec<String>> = serde_json::from_value(value?.clone()).ok()?;
	Some(strings.into_iter().map(|mut string| {
		string.sort();
		string
	}).collect())
}

/// A connected fuse rated for a group again.
fn recalculate_group_fuse(board: Board<'_>, fuse: &DistributorFuse, connected: &str, target: Option<&ConnectedComponent>, changed: &mut bool) -> DistributorFuse {
	let connection = match target {
		None => group_remembered_by(fuse, connected, board.view),
		Some(target) if target.grouped_nodes.as_ref().is_some_and(|members| members.len() >= 2) => group_in_fuse_order(target, fuse),
		Some(target) => target.clone(),
	};
	// The wires that count are those to what the slot says it's on, whichever member now leads the group.
	let conductors = conductors_between(&board.node.id, target.map_or(connected, |target| &target.node_id), board.view.wires);
	let rating = rate_slot_for_group(&connection, board.view, board.voltage, board.node, board.options, conductors);
	if rating.rating.is_empty() {
		return fuse.clone();
	}

	let new_label = if target.is_some() { connection.label.clone() } else { fuse.label.clone().unwrap_or_default() };
	let new_connected = if target.is_some() { connection.node_id.as_str() } else { connected };
	let calculation = slot_calculation_value(&rating);
	let mut written = fuse.clone();
	write_connection(&mut written, &connection);
	let new_or_old = |key: &str| written.extra.get(key).or_else(|| fuse.extra.get(key)).cloned();
	let new_strings = new_or_old("groupedStrings");
	let new_ids = new_or_old("groupedNodeIds");
	let group_type = new_or_old("groupType");
	let old_strings = fuse.extra.get("groupedStrings");
	let old_ids = fuse.extra.get("groupedNodeIds");

	let members_on_fuse: BTreeSet<&str> = group_ids(fuse).into_iter().collect();
	let members_now: BTreeSet<&str> = match connection.grouped_nodes.as_deref() {
		Some(members) if !members.is_empty() => members.iter().map(|member| member.node_id.as_str()).collect(),
		_ => BTreeSet::from([connection.node_id.as_str()]),
	};
	let same_group = !members_on_fuse.is_empty() && members_on_fuse == members_now && members_on_fuse.contains(connected);
	let (label, connected_id, ids, strings) = if same_group {
		let strings = if canonical_strings(old_strings) == canonical_strings(new_strings.as_ref()) { old_strings.cloned() } else { new_strings };
		(fuse.label.clone().unwrap_or(new_label), connected, old_ids.cloned(), strings)
	} else {
		(new_label, new_connected, new_ids, new_strings)
	};

	let unchanged = connected_id == connected
		&& fuse.amp.as_deref() == Some(rating.rating.as_str())
		&& same_optional_value(calculation.as_ref(), fuse.calculation_info.as_ref())
		&& same_optional_value(strings.as_ref(), old_strings)
		&& same_optional_value(ids.as_ref(), old_ids)
		&& fuse.label.as_deref() == Some(label.as_str())
		&& group_type.as_ref() == fuse.extra.get("groupType");
	if unchanged {
		return fuse.clone();
	}
	*changed = true;
	let mut next = fuse.clone();
	next.label = Some(label);
	next.connected_node_id = Some(connected_id.to_string());
	next.amp = Some(rating.rating);
	next.calculation_info = calculation;
	set_extra(&mut next, "groupedStrings", strings);
	set_extra(&mut next, "groupedNodeIds", ids);
	set_extra(&mut next, "groupType", group_type);
	next
}

/// A connected fuse rated again, for the device it's on or the group that device is in.
fn recalculate_connected_fuse(board: Board<'_>, fuse: &DistributorFuse, connections: &[ConnectedComponent], all_fuses: &[DistributorFuse], force: bool, changed: &mut bool) -> DistributorFuse {
	let Some(connected) = non_empty_text(fuse.connected_node_id.as_ref()) else { return fuse.clone() };
	if !force && is_user_override(fuse.calculation_info.as_ref()) {
		return fuse.clone();
	}
	let members = group_ids(fuse);
	let direct = connections.iter().find(|connection| holds_part(connection, connected) || members.iter().any(|member| holds_part(connection, member)));
	let target = direct.or_else(|| {
		let found = &connections[connection_through(connected, connections, board.view)?];
		(!all_fuses.iter().any(|other| other.connected_node_id.as_deref() == Some(found.node_id.as_str()))).then_some(found)
	});
	let target_is_group = target.is_some_and(|target| target.grouped_nodes.as_ref().is_some_and(|members| members.len() > 1));
	if target_is_group || members.len() >= 2 {
		return recalculate_group_fuse(board, fuse, connected, target, changed);
	}

	let device_id = target.map_or(connected, |target| target.node_id.as_str());
	let Some(device) = node_with_id(board.view, device_id) else { return fuse.clone() };
	let conductors = conductors_between(&board.node.id, device_id, board.view.wires);
	let rating = rate_slot_for_device(device, board.voltage, board.node, board.options, conductors, board.view, true);
	if rating.rating.is_empty() {
		return fuse.clone();
	}
	let calculation = slot_calculation_value(&rating);
	if device_id == connected && fuse.amp.as_deref() == Some(rating.rating.as_str()) && same_optional_value(calculation.as_ref(), fuse.calculation_info.as_ref()) {
		return fuse.clone();
	}
	*changed = true;
	let mut next = fuse.clone();
	if let Some(target) = target {
		next.label = Some(target.label.clone());
	}
	next.connected_node_id = Some(device_id.to_string());
	next.amp = Some(rating.rating);
	next.calculation_info = calculation;
	next
}

/// A board's fuses sized again, without placing anything new. Fuses that point at what's no longer on the board go.
fn recalculate_board(board: Board<'_>, spec: &crate::tables::component_spec::Distributor, existing: Vec<DistributorFuse>, force: bool) -> Option<BoardFuses> {
	let connections = board.connections(spec);
	let mut existing = existing;
	let mut changed = false;
	if spec.kind == DistributorKind::FuseBox && spec.protects != Protects::BatteryTerminal {
		let is_gone = |fuse: &DistributorFuse| points_at_distribution(fuse, board.view) && !connections.iter().any(|connection| Some(connection.node_id.as_str()) == fuse.connected_node_id.as_deref());
		let before = existing.len();
		existing.retain(|fuse| !is_gone(fuse));
		changed = existing.len() != before;
	}
	let fuses: Vec<DistributorFuse> = existing.iter().map(|fuse| recalculate_connected_fuse(board, fuse, &connections, &existing, force, &mut changed)).collect();
	changed.then(|| BoardFuses::new(board.node, fuses))
}

/// Sizes the fuses already on a diagram's boards again. Lists the boards that change.
pub fn recalculate_board_fuses(view: DiagramView<'_>, args: &FuseArgs) -> Vec<BoardFuses> {
	let voltage = slot_voltage(view.nodes);
	let options = SlotOptions::from_args(args);
	let force = args.force;
	let mut changes = Vec::new();
	for node in view.nodes {
		let Some(spec) = component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor else { continue };
		let board = Board { node, view, voltage, options };
		if spec.protects == Protects::PvStrings {
			changes.extend(board.changed_string_fuses(args, force));
			continue;
		}
		let existing = node.data.fuses.clone();
		let change = if spec.kind == DistributorKind::PowerIn {
			board.changed_power_in_fuses(&existing, force)
		} else if spec.protects == Protects::BatteryTerminal && spec.slots == Some(1) {
			recalculate_single_way(board, &existing, force)
		} else if spec.protects == Protects::BatteryTerminal && spec.slots == Some(2) {
			recalculate_two_way(board, &existing, force)
		} else if existing.is_empty() {
			None
		} else {
			recalculate_board(board, &spec, existing, force)
		};
		changes.extend(change);
	}
	changes
}
