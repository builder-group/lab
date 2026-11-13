//! Sizing inline fuses: for the devices past them, and on their own wire.

use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};

use serde::Serialize;
use serde_json::Value;

use crate::auto_distributor_fuses::{comparison, continuous_load_label, continuous_source_label, guards_only_batteries, is_user_override, larger, non_continuous_load_label, size_battery_side_fuse, size_board_feed_fuse};
use crate::capabilities::{key_capabilities, node_capabilities};
use crate::component_checks::{ac_voltage, is_leisure_battery, system_voltage};
use crate::diagram::{DiagramNode, Port, PortRole, Wire};
use crate::diagram_cache::{view_cache, DiagramView, has_port_type};
use crate::fuse_ladders::{ladder_for_family, rating_at_or_above};
use crate::guides::charging_voltage;
use crate::jsinterop::{math_round, number_to_string, parse_float, to_fixed, value_is_truthy, value_to_number, value_to_string};
use crate::parallel_conductors::{end_on_node, far_node_id, is_on_node, node_with_id, size_per_conductor_fuse};
use crate::property_registry::{base_id, concept_number, concept_property, property_text};
use crate::pv_string_slots::{FuseArgs, array_current};
use crate::session::Session;
use crate::simulation::ratings::{ac_load_amps, ac_output_rating, charger_output_rating, dc_input_volts, dcdc_volts, inverter_real_power, is_acdc_charger, is_charge_controller_like, is_dcdc, is_inverter, property_id};
use crate::simulation::sim_node::LoweringContext;
use crate::sizing::cable_demand::{converted_current, leaves_board_by};
use crate::sizing::demand::{charging_figures, converter_on_wire};
use crate::sizing::netlist::{EndType, find_path, find_pv_path_avoiding, wires_at_node};
use crate::spec::{self, component_spec};
use crate::tables::archetypes::Archetype;
use crate::tables::component_spec::FuseFamily;
use crate::validation::facts::{device_current as catalogue_current, starting_current};
use crate::vehicle_side::is_shunt;
use crate::wire_sizing::SizingBuffers;
use crate::wire_sizing::ac_demand::{ac_passes_through, is_transfer_pole};
use crate::wire_sizing::device_current::{control_supply, stated_current};

const CONVERTER_EFFICIENCY: f64 = 0.87;
const PASS_THROUGH_LABEL: &str = "the maker's pass-through rating, unbuffered";

/// What sizing a fuse depends on besides the diagram's shape.
#[derive(Clone, Copy, Debug)]
pub struct FuseSizing<'a> {
	pub view: DiagramView<'a>,
	pub voltage: f64,
	pub standard: Option<&'a str>,
	pub buffers: SizingBuffers,
}

/// A rating suggested for an inline fuse, and the working behind it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FuseSuggestion {
	pub fuse_node_id: String,
	pub suggested_rating: f64,
	pub based_on_device: String,
	pub based_on_current: f64,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub multiplier: Option<f64>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub multiplier_label: Option<String>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub source_breakdown: Option<Vec<String>>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub comparison: Option<String>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub family_cap_exceeded: Option<bool>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub family_max: Option<f64>,
}

/// A rating from the ladder of the family a fuse belongs to.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FamilyPick {
	pub rating: f64,
	/// The top of the ladder.
	pub family_max: f64,
	/// The current was more than the ladder goes up to.
	pub exceeded: bool,
}

/// The rating covering a current in a fuse's own family.
pub fn family_pick(amps: f64, fuse: &DiagramNode, standard: Option<&str>) -> FamilyPick {
	let family = component_spec(fuse.component_key()).family;
	let ladder = ladder_for_family(family.map_or("", FuseFamily::name), standard);
	let pick = rating_at_or_above(amps, ladder);
	FamilyPick { rating: pick.rating, family_max: ladder.last().copied().unwrap_or(0.0), exceeded: pick.above_top }
}

/// What a fuse sized for one device calls it: its label, or just "device". Not its component, unlike `name_or_device`.
fn label_or_device(node: &DiagramNode) -> String {
	node.data.label.as_deref().filter(|label| !label.is_empty()).unwrap_or("device").to_string()
}

/// A panel, fuse box or the like that passes current on to devices.
fn distributes_to_devices(node: &DiagramNode, view: DiagramView<'_>) -> bool {
	let is_fuse_box = key_capabilities(node).is_fuse_box;
	(is_fuse_box || node.archetype_of_component() == Some(Archetype::SwitchPanel)) && reaches_a_device(node, view)
}

/// Whether anything that takes or makes current is out past this board.
pub(crate) fn reaches_a_device(start: &DiagramNode, view: DiagramView<'_>) -> bool {
	let is_board = key_capabilities(start).is_fuse_box || start.archetype_of_component() == Some(Archetype::SwitchPanel);
	let next_of = |node: &DiagramNode, wire: &Wire, queue: &mut VecDeque<String>, is_start: bool| {
		if wire.source_node_id == node.id && (!is_board || leaves_board_by(node, &wire.source_port_id, is_start)) {
			queue.push_back(wire.target_node_id.clone());
		} else if wire.target_node_id == node.id && (!is_board || leaves_board_by(node, &wire.target_port_id, is_start)) {
			queue.push_back(wire.source_node_id.clone());
		}
	};
	let mut queue = VecDeque::new();
	for wire in view.wires {
		next_of(start, wire, &mut queue, true);
	}
	let mut visited: HashSet<String> = HashSet::from([start.id.clone()]);
	while let Some(id) = queue.pop_front() {
		if !visited.insert(id.clone()) {
			continue;
		}
		let Some(node) = node_with_id(view, &id) else { continue };
		let capabilities = key_capabilities(node);
		if capabilities.is_battery || is_leisure_battery(node) || capabilities.is_busbar || is_shunt(node) || capabilities.is_alternator || capabilities.is_starter_battery {
			continue;
		}
		if capabilities.is_dc_load || is_inverter(node) || is_dcdc(node) || is_charge_controller_like(node, &capabilities) || is_acdc_charger(node, &capabilities) {
			return true;
		}
		if capabilities.is_dc_fuse_or_breaker || capabilities.is_isolation_switch || capabilities.is_fuse_box || node.archetype_of_component() == Some(Archetype::SwitchPanel) {
			for wire in view.wires {
				next_of(node, wire, &mut queue, node.id == start.id);
			}
		}
	}
	false
}

/// What a device is taking, for a fuse in front of it. A device with a DC control supply on a fuse in an AC circuit counts what
/// it draws on that side. `with_start_up` lets a higher starting current speak for it.
fn current_through_fuse(fuse: &DiagramNode, device: &DiagramNode, voltage: f64, view: DiagramView<'_>, with_start_up: bool) -> Option<FuseCurrent> {
	if key_capabilities(device).has_dc_control_supply && is_on_ac_only(fuse, view) {
		return ac_draw(device, view);
	}
	let running = fuse_current(device, voltage, view);
	if !with_start_up || is_not_a_draw(device, view) {
		return running;
	}
	let running_amps = running.as_ref().map_or(0.0, |current| current.amps);
	match starting_current(device).filter(|peak| *peak > running_amps) {
		Some(peak) => Some(FuseCurrent {
			amps: peak,
			label: format!("{} Starting Current: {}A (start-up peak, {}A running)", name_or_device(device), number_to_string(peak), number_to_string(running_amps)),
		}),
		None => running,
	}
}

/// A fuse with wires on it, all at an AC line or neutral.
fn is_on_ac_only(fuse: &DiagramNode, view: DiagramView<'_>) -> bool {
	let ends: Vec<_> = wires_at_node(view.wires, &fuse.id).into_iter().map(|wire| end_on_node(fuse, wire)).collect();
	!ends.is_empty() && ends.into_iter().all(|end| end.is_some_and(|end| end.is_ac_line() || end.is("N")))
}

fn ac_draw(device: &DiagramNode, view: DiagramView<'_>) -> Option<FuseCurrent> {
	let context = LoweringContext { wires: view.wires, system_volts: 0.0, ac_volts: ac_voltage(view), three_phase: false };
	let amps = ac_load_amps(device, &context).filter(|amps| *amps > 0.0 && amps.is_finite())?;
	Some(FuseCurrent { amps, label: format!("{} AC draw: {}A", name_or_device(device), number_to_string(amps)) })
}

/// The wires to go on by, arriving at a node from another. On a DC rail, only those on the rail it arrived on. In a fuse box, not back out of the slot it arrived at.
fn onward_wires<'a>(node: &DiagramNode, from: Option<&str>, wires: &'a [Wire]) -> Vec<&'a Wire> {
	let mut onward = wires_at_node(wires, &node.id);
	let Some(from) = from.filter(|_| !wires.is_empty()) else { return onward };
	let Some(arrival) = wires.iter().find(|wire| (wire.source_node_id == node.id && wire.target_node_id == from) || (wire.target_node_id == node.id && wire.source_node_id == from)) else {
		return onward;
	};
	if let Some(arrived_on) = end_on_node(node, arrival).filter(EndType::is_dc_rail) {
		onward.retain(|wire| end_on_node(node, wire).is_none_or(|end| same_conductor(&end, &arrived_on)));
	}
	if key_capabilities(node).is_fuse_box
		&& let Some(arrival_port) = port_of_wire(node, arrival)
	{
		onward.retain(|wire| port_of_wire(node, wire).is_none_or(|port| !same_slot(port, arrival_port)));
	}
	onward
}

fn port_of_wire<'a>(node: &'a DiagramNode, wire: &Wire) -> Option<&'a Port> {
	let port_id = if wire.source_node_id == node.id { &wire.source_port_id } else { &wire.target_port_id };
	node.ports.iter().find(|port| &port.id == port_id)
}

/// Two ends on the same conductor, every line counting as one and signal and sense as another.
pub(crate) fn same_conductor(a: &EndType<'_>, b: &EndType<'_>) -> bool {
	fn name(port_type: Option<&str>) -> Option<&str> {
		match port_type {
			Some("L" | "L1") => Some("L"),
			Some("SIG" | "SENSE") => Some("SIG"),
			other => other,
		}
	}
	name(a.port_type) == name(b.port_type) && a.chassis_stud == b.chassis_stud
}

/// The same role, or, with no roles to go on, the same side.
fn same_slot(a: &Port, b: &Port) -> bool {
	if a.role.is_some() || b.role.is_some() {
		return a.role == b.role;
	}
	a.side == b.side
}

/// What's found behind a fuse going out through one of its wires.
#[derive(Clone, Debug, Default)]
struct DeviceBranch {
	devices: Vec<String>,
	/// `devices`, without alternators.
	draws: Vec<String>,
	/// The device at the start of the branch, when it's a draw in its own right.
	own_device: Option<String>,
	has_alternator: bool,
	reaches_battery: bool,
	reaches_board: bool,
}

fn device_branch(fuse: &DiagramNode, start: &DiagramNode, voltage: f64, view: DiagramView<'_>) -> DeviceBranch {
	let draws_itself = current_through_fuse(fuse, start, voltage, view, false).is_some()
		&& !is_not_a_draw(start, view)
		&& !(key_capabilities(start).is_alternator || distributes_to_devices(start, view) || is_protection_or_board(start));
	let mut branch = DeviceBranch { own_device: draws_itself.then(|| start.id.clone()), ..DeviceBranch::default() };

	let mut visited: HashSet<&str> = HashSet::from([fuse.id.as_str()]);
	let mut queue: VecDeque<(&str, &str)> = VecDeque::from([(start.id.as_str(), fuse.id.as_str())]);
	let mut found: Vec<&str> = Vec::new();
	while let Some((id, from)) = queue.pop_front() {
		if !visited.insert(id) {
			continue;
		}
		let Some(node) = node_with_id(view, id) else { continue };
		if is_leisure_battery(node) {
			branch.reaches_battery = true;
			continue;
		}
		branch.has_alternator |= key_capabilities(node).is_alternator;
		let onward: Vec<&Wire> = if is_inline_fuse_node(node) {
			let past: Vec<&Wire> = view.wires.iter().filter(|wire| is_on_node(wire, id) && !is_on_node(wire, from)).collect();
			let devices: Vec<&DiagramNode> = past.iter().filter_map(|wire| node_with_id(view, far_node_id(wire, id))).collect();
			let all_draws = !devices.is_empty()
				&& devices.iter().all(|device| {
					let capabilities = key_capabilities(device);
					!is_not_a_draw(device, view)
						&& !distributes_to_devices(device, view)
						&& !capabilities.is_fuse_box
						&& !is_inline_fuse_node(device)
						&& !is_leisure_battery(device)
						&& !capabilities.is_alternator
						&& current_through_fuse(fuse, device, voltage, view, false).is_some()
				});
			if all_draws { past } else { Vec::new() }
		} else {
			let distributes = distributes_to_devices(node, view);
			branch.reaches_board |= distributes;
			if distributes || is_not_a_draw(node, view) {
				onward_wires(node, Some(from), view.wires)
			} else {
				let draws = current_through_fuse(fuse, node, voltage, view, false).is_some_and(|current| current.amps > 0.0);
				if draws || starting_current(node).is_some() {
					found.push(id);
				}
				Vec::new()
			}
		};
		for wire in onward {
			let far = far_node_id(wire, id);
			if !visited.contains(far) {
				queue.push_back((far, id));
			}
		}
	}

	let mut seen: HashSet<&str> = HashSet::new();
	found.retain(|id| seen.insert(id));
	branch.draws = found.iter().filter(|id| node_with_id(view, id).is_some_and(|node| !key_capabilities(node).is_alternator)).map(|id| id.to_string()).collect();
	branch.devices = found.into_iter().map(str::to_string).collect();
	branch
}

/// Protective devices and the like, which don't count as draws however they're rated.
fn is_protection_or_board(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	(capabilities.is_dc_fuse_or_breaker && !capabilities.is_fuse_box) || capabilities.is_ac_protection
}

/// The devices past a fuse, leaving out anything back at `behind`: through boards and the like, up to the first thing that takes current.
fn devices_past<'a>(fuse: &DiagramNode, behind: &str, sizing: &FuseSizing<'a>) -> Vec<&'a DiagramNode> {
	let view = sizing.view;
	let mut visited: HashSet<&str> = HashSet::from([fuse.id.as_str(), behind]);
	let mut queue: VecDeque<(&str, &str)> = VecDeque::new();
	let mut devices = Vec::new();
	for wire in wires_at_node(view.wires, &fuse.id) {
		let far = far_node_id(wire, &fuse.id);
		if visited.insert(far) {
			queue.push_back((far, &fuse.id));
		}
	}
	while let Some((id, from)) = queue.pop_front() {
		let Some(node) = node_with_id(view, id) else { continue };
		if is_leisure_battery(node) || is_inline_fuse_node(node) {
			continue;
		}
		if distributes_to_devices(node, view) || is_not_a_draw(node, view) {
			for wire in onward_wires(node, Some(from), view.wires) {
				let far = far_node_id(wire, id);
				if visited.insert(far) {
					queue.push_back((far, id));
				}
			}
		} else if current_through_fuse(fuse, node, sizing.voltage, view, false).is_some_and(|current| current.amps > 0.0) {
			devices.push(node);
		}
	}
	devices
}

/// Whether a walk starting from `first`, having come from `start`, gets to `target` through nothing but what `can_pass` allows.
pub(crate) fn reaches_through(start: &DiagramNode, first: &str, target: &DiagramNode, view: DiagramView<'_>, can_pass: &dyn Fn(&DiagramNode) -> bool) -> bool {
	let mut visited: HashSet<&str> = HashSet::from([start.id.as_str()]);
	let mut queue: VecDeque<&str> = VecDeque::from([first]);
	while let Some(id) = queue.pop_front() {
		if id == target.id {
			return true;
		}
		if !visited.insert(id) {
			continue;
		}
		let Some(node) = node_with_id(view, id).filter(|node| can_pass(node)) else { continue };
		for wire in wires_at_node(view.wires, &node.id) {
			let far = far_node_id(wire, id);
			if !visited.contains(far) {
				queue.push_back(far);
			}
		}
	}
	false
}

/// Which side of a converter a fuse is on, going by the role of the port a route to it leaves by.
pub(crate) fn converter_side_towards(converter: &DiagramNode, fuse: &DiagramNode, view: DiagramView<'_>) -> Option<ConverterPort> {
	for wire in wires_at_node(view.wires, &converter.id) {
		let side = match port_of_wire(converter, wire).and_then(|port| port.role) {
			Some(PortRole::In) => ConverterPort::Input,
			Some(PortRole::Out | PortRole::Load | PortRole::Bat) => ConverterPort::Output,
			_ => continue,
		};
		if reaches_through(converter, far_node_id(wire, &converter.id), fuse, view, &|node| is_not_a_draw(node, view)) {
			return Some(side);
		}
	}
	None
}

/// A side of a DC-DC converter.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ConverterPort {
	Input,
	Output,
}

/// The one converter a fuse protects, if only one could be meant.
fn converter_behind_fuse<'a>(fuse: &DiagramNode, sizing: &FuseSizing<'a>) -> Option<&'a DiagramNode> {
	let view = sizing.view;
	let wires = wires_at_node(view.wires, &fuse.id);
	let far_nodes: Vec<&DiagramNode> = wires.iter().filter_map(|wire| node_with_id(view, far_node_id(wire, &fuse.id))).collect();

	let mut seen = HashSet::new();
	let adjacent: Vec<&DiagramNode> = far_nodes.iter().copied().filter(|node| is_dcdc(node) && seen.insert(node.id.as_str())).collect();
	if let [only] = adjacent[..] {
		return Some(only);
	}

	let branches: Vec<DeviceBranch> = far_nodes.iter().map(|node| device_branch(fuse, node, sizing.voltage, view)).collect();
	let starts_at_another_draw = branches.iter().any(|branch| branch.own_device.as_deref().and_then(|id| node_with_id(view, id)).is_some_and(|node| !is_dcdc(node)));
	if far_nodes.iter().any(|node| key_capabilities(node).is_fuse_box) || starts_at_another_draw {
		return None;
	}

	let found: Vec<(&DiagramNode, &DeviceBranch)> = branches
		.iter()
		.filter_map(|branch| {
			let mut seen = HashSet::new();
			let converters: Vec<&DiagramNode> = branch
				.draws
				.iter()
				.filter_map(|id| node_with_id(view, id))
				.filter(|node| is_dcdc(node) && converter_side_towards(node, fuse, view).is_some() && seen.insert(node.id.as_str()))
				.collect();
			match converters[..] {
				[only] => Some((only, branch)),
				_ => None,
			}
		})
		.collect();
	if let [(only, _)] = found[..] {
		return Some(only);
	}
	let alone: Vec<&DiagramNode> = found.iter().filter(|(_, branch)| branch.draws.len() == 1).map(|(node, _)| *node).collect();
	if let [only] = alone[..] {
		return Some(only);
	}

	let mut seen = HashSet::new();
	let everything: Vec<&DiagramNode> = branches.iter().flat_map(|branch| &branch.draws).filter_map(|id| node_with_id(view, id)).filter(|node| seen.insert(node.id.as_str())).collect();
	match everything[..] {
		[only] if is_dcdc(only) => Some(only),
		_ => None,
	}
}

/// What a converter takes on the side a fuse is on.
struct ConverterDraw {
	side: ConverterPort,
	input_volts: f64,
	output_volts: f64,
	rated_amps: f64,
	amps: f64,
	limited_by_model: bool,
}

/// The current on the side of a converter a fuse is on, for validation's R-32.
pub(crate) fn converter_draw_amps(converter: &DiagramNode, fuse: &DiagramNode, view: DiagramView<'_>, voltage: f64) -> Option<f64> {
	converter_draw(converter, fuse, view, voltage).map(|draw| draw.amps)
}

fn converter_draw(converter: &DiagramNode, fuse: &DiagramNode, view: DiagramView<'_>, voltage: f64) -> Option<ConverterDraw> {
	if !is_dcdc(converter) {
		return None;
	}
	let side = converter_side_towards(converter, fuse, view)?;
	let (Some(input_volts), Some(output_volts)) = dcdc_volts(converter) else { return None };
	if input_volts <= 0.0 || output_volts <= 0.0 {
		return None;
	}
	if side == ConverterPort::Output && (input_volts - output_volts).abs() < 0.5 {
		return None;
	}
	let rated_amps = fuse_current(converter, voltage, view)?.amps;
	if rated_amps <= 0.0 {
		return None;
	}
	let (amps, limited_by_model) = if side == ConverterPort::Input {
		let converted = converted_current(converter, rated_amps, input_volts, output_volts);
		(converted, math_round(rated_amps * output_volts / (input_volts * CONVERTER_EFFICIENCY) * 10.0) / 10.0 > converted)
	} else {
		(rated_amps, false)
	};
	(amps > 0.0 && amps.is_finite()).then_some(ConverterDraw { side, input_volts, output_volts, rated_amps, amps, limited_by_model })
}

/// A fuse on a converter's wire is sized for the current on that side of it, as a continuous source.
fn size_converter_fuse(converter: &DiagramNode, fuse: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	let draw = converter_draw(converter, fuse, sizing.view, sizing.voltage)?;
	let name = name_or_device(converter);
	let watts = math_round(draw.output_volts * draw.rated_amps);
	let amps = math_round(draw.amps * 10.0) / 10.0;
	let buffer = sizing.buffers.continuous;
	let needed = buffer * amps;
	let pick = family_pick(needed, fuse, sizing.standard);
	let (input_text, output_text, amps_text) = (number_to_string(draw.input_volts), number_to_string(draw.output_volts), number_to_string(amps));
	let side_name = if draw.side == ConverterPort::Input { "input side" } else { "output side" };
	let on_this_side = if draw.limited_by_model {
		format!("Input current = {amps_text}A (the model's input limit)")
	} else if draw.side == ConverterPort::Input {
		format!("Input current ≈ {}W ÷ ({input_text}V × {}) = {amps_text}A", number_to_string(watts), number_to_string(CONVERTER_EFFICIENCY))
	} else {
		format!("Output current = {amps_text}A")
	};
	Some(FuseSuggestion {
		fuse_node_id: fuse.id.clone(),
		suggested_rating: pick.rating,
		based_on_device: format!("{name} ({side_name}, {input_text}V → {output_text}V)"),
		based_on_current: amps,
		multiplier: Some(buffer),
		multiplier_label: Some(continuous_source_label(&sizing.buffers)),
		source_breakdown: Some(vec![
			format!("{name}: {input_text}V → {output_text}V @ {}A output", number_to_string(draw.rated_amps)),
			format!("Power: {output_text}V × {}A = {}W", number_to_string(draw.rated_amps), number_to_string(watts)),
			on_this_side,
			format!("{amps_text}A × {} = {}A → {}A", number_to_string(buffer), to_fixed(needed, 1), number_to_string(pick.rating)),
		]),
		comparison: None,
		family_cap_exceeded: pick.exceeded.then_some(true),
		family_max: pick.exceeded.then_some(pick.family_max),
	})
}

/// Victron's published fuses for their inverter-chargers: nominal volts, VA and amps. Exact rows first, then the nearest within 20%.
const VICTRON_RECOMMENDED: [(f64, f64, f64); 25] = [
	(12.0, 3000.0, 400.0),
	(24.0, 3000.0, 300.0),
	(48.0, 3000.0, 125.0),
	(12.0, 4000.0, 600.0),
	(12.0, 5000.0, 600.0),
	(24.0, 5000.0, 400.0),
	(48.0, 5000.0, 200.0),
	(48.0, 8000.0, 300.0),
	(48.0, 10000.0, 400.0),
	(48.0, 15000.0, 600.0),
	(12.0, 2000.0, 300.0),
	(24.0, 2000.0, 200.0),
	(48.0, 2000.0, 100.0),
	(12.0, 500.0, 125.0),
	(12.0, 800.0, 150.0),
	(12.0, 1200.0, 200.0),
	(12.0, 1600.0, 200.0),
	(24.0, 500.0, 60.0),
	(24.0, 800.0, 80.0),
	(24.0, 1200.0, 100.0),
	(24.0, 1600.0, 125.0),
	(48.0, 500.0, 30.0),
	(48.0, 800.0, 40.0),
	(48.0, 1200.0, 50.0),
	(48.0, 1600.0, 60.0),
];

/// A positive, finite number from a value's text. No value, or a null, reads as nothing.
fn positive_number_in(value: Option<&Value>) -> Option<f64> {
	let number = parse_float(&value.filter(|value| !value.is_null()).map(value_to_string).unwrap_or_default());
	(number > 0.0 && number.is_finite()).then_some(number)
}

/// A device's apparent power in VA, as stated, or from its continuous power at a power factor of 0.8.
pub(crate) fn apparent_power(node: &DiagramNode) -> Option<f64> {
	let id = property_id("APPARENT_POWER");
	let row = node.data.properties.iter().find(|property| {
		let text = property.value.as_ref().map_or_else(String::new, value_to_string);
		base_id(&property.id) == id || property.name.to_lowercase().contains("apparent") || text.to_lowercase().contains("va")
	});
	if let Some(power) = row.and_then(|row| positive_number_in(row.value.as_ref())) {
		return Some(power);
	}
	if let Some(power) = positive_number_in(node.data.extra.get(id)) {
		return Some(power);
	}
	let continuous = ["inverter-power", property_id("CONTINUOUS_POWER")].into_iter().find_map(|key| node.data.extra.get(key).filter(|value| !value.is_null()))?;
	Some(math_round(positive_number_in(Some(continuous))? / 0.8))
}

fn nominal_battery_volts(volts: f64) -> f64 {
	if volts >= 40.0 {
		48.0
	} else if volts >= 20.0 {
		24.0
	} else {
		12.0
	}
}

/// The battery voltage an inverter-charger is built for. A device that says 12V, or nothing, gives way to a system that isn't.
pub(crate) fn inverter_battery_volts(node: &DiagramNode, system_volts: f64) -> Option<f64> {
	let ids = [property_id("DC_OUTPUT_VOLTAGE"), property_id("DC_INPUT_VOLTAGE"), property_id("SYSTEM_VOLTAGE")];
	let row = node.data.properties.iter().find(|property| {
		let name = property.name.to_lowercase();
		ids.contains(&base_id(&property.id)) || name.contains("output voltage") || name.contains("input voltage") || name.contains("battery voltage")
	});
	let stated = row.and_then(|row| positive_number_in(row.value.as_ref()));
	let keys = ["DC_OUTPUT_VOLTAGE", "DC_INPUT_VOLTAGE", "SYSTEM_VOLTAGE", "DC_OUTPUT_VOLTAGE_MIN", "DC_INPUT_VOLTAGE_MIN", "SYSTEM_VOLTAGE_MIN"].map(property_id);
	let in_extras = keys.into_iter().find_map(|key| node.data.extra.get(key).filter(|value| !value.is_null())).and_then(|value| positive_number_in(Some(value)));
	let declared = match (stated, in_extras) {
		(None, None) => dc_input_volts(node),
		(stated, in_extras) => stated.or(in_extras),
	};
	let own = declared.filter(|volts| *volts != 0.0).map(nominal_battery_volts);
	if let Some(volts) = own.filter(|volts| *volts != 12.0) {
		return Some(volts);
	}
	let system = nominal_battery_volts(system_volts);
	if system_volts != 0.0 && system != 12.0 {
		return Some(system);
	}
	own.or((system_volts != 0.0).then_some(system))
}

/// Victron's own recommendation for an inverter-charger, when it's one they publish a figure for.
pub(crate) fn victron_recommended(device: &DiagramNode, system_volts: f64) -> Option<FuseCurrent> {
	component_spec(device.data.component_id.as_deref().unwrap_or("")).manufacturer_figures?;
	let power = apparent_power(device)?;
	let volts = inverter_battery_volts(device, system_volts)?;
	let exact = VICTRON_RECOMMENDED.iter().find(|row| row.0 == volts && row.1 == power);
	let row = exact.or_else(|| {
		let mut nearest: Option<&(f64, f64, f64)> = None;
		for row in VICTRON_RECOMMENDED.iter().filter(|row| row.0 == volts) {
			let ratio = power / row.1;
			if ratio >= 0.8 && ratio <= 1.2 && nearest.is_none_or(|best| (row.1 - power).abs() < (best.1 - power).abs()) {
				nearest = Some(row);
			}
		}
		nearest
	})?;
	Some(FuseCurrent { amps: row.2, label: format!("Victron recommended: {}A ({}V/{}VA)", number_to_string(row.2), number_to_string(row.0), number_to_string(row.1)) })
}

fn size_for_recommendation(fuse: &DiagramNode, device: &DiagramNode, recommended: FuseCurrent, sizing: &FuseSizing<'_>) -> FuseSuggestion {
	let pick = family_pick(recommended.amps, fuse, sizing.standard);
	FuseSuggestion {
		fuse_node_id: fuse.id.clone(),
		suggested_rating: pick.rating,
		based_on_device: label_or_device(device),
		based_on_current: recommended.amps,
		multiplier: Some(1.0),
		multiplier_label: Some(recommended.label),
		source_breakdown: None,
		comparison: None,
		family_cap_exceeded: pick.exceeded.then_some(true),
		family_max: pick.exceeded.then_some(pick.family_max),
	}
}

/// Whether a device is a source of current for sizing, not a load on it.
pub(crate) fn is_continuous_source(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	is_charge_controller_like(node, &capabilities) || is_dcdc(node) || is_acdc_charger(node, &capabilities) || capabilities.is_alternator
}

/// A fuse for one device: the maker's recommendation if there is one, or its current with the buffer that suits it.
fn size_for_device(fuse: &DiagramNode, device: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	if let Some(recommended) = victron_recommended(device, sizing.voltage) {
		return Some(size_for_recommendation(fuse, device, recommended, sizing));
	}
	let amps = current_through_fuse(fuse, device, sizing.voltage, sizing.view, true)?.amps;
	if amps <= 0.0 {
		return None;
	}
	let source = is_continuous_source(device);
	let buffer = if source { sizing.buffers.continuous } else { sizing.buffers.non_continuous };
	let pick = family_pick(buffer * amps, fuse, sizing.standard);
	Some(FuseSuggestion {
		fuse_node_id: fuse.id.clone(),
		suggested_rating: pick.rating,
		based_on_device: label_or_device(device),
		based_on_current: amps,
		multiplier: Some(buffer),
		multiplier_label: Some(if source { continuous_load_label(&sizing.buffers) } else { non_continuous_load_label(&sizing.buffers) }),
		source_breakdown: None,
		comparison: None,
		family_cap_exceeded: pick.exceeded.then_some(true),
		family_max: pick.exceeded.then_some(pick.family_max),
	})
}

/// A fuse on the wire from a solar array to its controller: 1.25 × 1.25 of the array's Isc.
fn size_pv_fuse(fuse: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	const MULTIPLIER: f64 = 1.5625;
	let view = sizing.view;
	let is_collector = |node: &DiagramNode| {
		let capabilities = key_capabilities(node);
		capabilities.is_battery || capabilities.is_busbar || is_inverter(node) || capabilities.is_inverter_charger
	};
	let is_controller = |node: &DiagramNode| is_charge_controller_like(node, &key_capabilities(node));

	let not_past: BTreeSet<String> = view
		.nodes
		.iter()
		.filter(|node| is_controller(node) || (node.id != fuse.id && !key_capabilities(node).is_solar_panel && is_collector(node)))
		.map(|node| node.id.clone())
		.collect();
	let panels: Vec<&DiagramNode> =
		view.nodes.iter().filter(|node| key_capabilities(node).is_solar_panel && find_pv_path_avoiding(&node.id, &fuse.id, view, Some(&not_past)).is_some()).collect();
	if panels.is_empty() {
		return None;
	}
	let not_towards: BTreeSet<String> = view.nodes.iter().filter(|node| node.id != fuse.id && !is_controller(node) && is_collector(node)).map(|node| node.id.clone()).collect();
	view.nodes.iter().filter(|node| is_controller(node)).find(|node| find_pv_path_avoiding(&fuse.id, &node.id, view, Some(&not_towards)).is_some())?;

	let (isc, source) = array_current(&panels, &wires_at_node(view.wires, &fuse.id), view)?;
	let pick = family_pick(isc * MULTIPLIER, fuse, sizing.standard);
	Some(FuseSuggestion {
		fuse_node_id: fuse.id.clone(),
		suggested_rating: pick.rating,
		based_on_device: source,
		based_on_current: isc,
		multiplier: Some(MULTIPLIER),
		multiplier_label: Some("1.25 × 1.25 = 1.5625 (PV OCPD, NEC 690.9(B) / IEC §712.433)".to_string()),
		source_breakdown: None,
		comparison: None,
		family_cap_exceeded: pick.exceeded.then_some(true),
		family_max: pick.exceeded.then_some(pick.family_max),
	})
}

/// Whether a DC-DC charger is on its output side here, or else has an alternator or starter battery on the wiring around it.
fn converter_supplies_here(converter: &DiagramNode, voltage: f64, view: DiagramView<'_>) -> bool {
	if voltage > 0.0
		&& let (Some(input), Some(output)) = dcdc_volts(converter)
		&& input > 0.0
		&& output > 0.0
	{
		match ((output - voltage).abs() < 0.5, (input - voltage).abs() < 0.5) {
			(true, false) => return true,
			(false, true) => return false,
			_ => {}
		}
	}
	let mut visited: HashSet<&str> = HashSet::from([converter.id.as_str()]);
	let mut queue: VecDeque<&str> = VecDeque::from([converter.id.as_str()]);
	while let Some(id) = queue.pop_front() {
		for wire in wires_at_node(view.wires, id) {
			let far = far_node_id(wire, id);
			if !visited.insert(far) {
				continue;
			}
			let Some(node) = node_with_id(view, far) else { continue };
			let capabilities = key_capabilities(node);
			if capabilities.is_alternator || capabilities.is_starter_battery {
				return true;
			}
			if capabilities.is_busbar || capabilities.is_dc_fuse_or_breaker || capabilities.is_fuse_box || capabilities.is_isolation_switch || is_shunt(node) {
				queue.push_back(far);
			}
		}
	}
	false
}

/// Which way a device's current counts at a fuse.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum CurrentRole {
	Source,
	Load,
}

fn current_role(node: &DiagramNode, voltage: f64, view: DiagramView<'_>) -> Option<CurrentRole> {
	let capabilities = key_capabilities(node);
	if is_not_a_draw(node, view) || is_leisure_battery(node) || capabilities.is_alternator || capabilities.is_alternator_regulator || capabilities.is_marine_engine {
		return None;
	}
	if capabilities.is_electric_propulsion {
		return Some(CurrentRole::Load);
	}
	if capabilities.is_dc_generator {
		return Some(CurrentRole::Source);
	}
	if capabilities.is_integrated_power_system {
		return None;
	}
	if capabilities.is_inverter_charger {
		return Some(CurrentRole::Load);
	}
	if capabilities.is_wind_turbine || capabilities.is_hydro_generator {
		return None;
	}
	if is_charge_controller_like(node, &capabilities) || is_acdc_charger(node, &capabilities) {
		return Some(CurrentRole::Source);
	}
	if !is_inverter(node) && is_dcdc(node) && converter_supplies_here(node, voltage, view) {
		return Some(CurrentRole::Source);
	}
	Some(CurrentRole::Load)
}

/// One device on an AC fuse's circuit.
#[derive(Clone, Debug)]
struct AcItem {
	amps: f64,
	label: String,
	feeds: bool,
	continuous: bool,
	/// The rating is the maker's pass-through figure, which takes no buffer.
	unbuffered: bool,
}

fn ac_item(node: &DiagramNode, fuse: &DiagramNode, ac_volts: f64, sizing: &FuseSizing<'_>) -> Option<AcItem> {
	let view = sizing.view;
	let capabilities = key_capabilities(node);
	if !(is_inverter(node) || capabilities.is_inverter_charger || is_acdc_charger(node, &capabilities)) {
		let feeds = if capabilities.is_shore_power { true } else { current_role(node, sizing.voltage, view)? == CurrentRole::Source };
		let current = if capabilities.has_dc_control_supply { ac_draw(node, view) } else { fuse_current(node, sizing.voltage, view) }?;
		return (current.amps > 0.0).then(|| AcItem { amps: current.amps, label: name_or_device(node).to_string(), feeds, continuous: is_continuous_source(node), unbuffered: false });
	}
	let name = name_or_device(node);
	if is_inverter(node) || capabilities.is_inverter_charger {
		let mut ports: Vec<&Port> = Vec::new();
		for wire in wires_at_node(view.wires, &node.id) {
			let Some(port) = port_of_wire(node, wire) else { continue };
			let Some(end) = end_on_node(node, wire) else { continue };
			if !(end.is_ac_line() || end.is("N")) {
				continue;
			}
			let can_pass = |at: &DiagramNode| ac_passes_through(at);
			if reaches_through(node, far_node_id(wire, &node.id), fuse, view, &can_pass) && !ports.iter().any(|known| known.id == port.id) {
				ports.push(port);
			}
		}
		let is_input = !ports.is_empty() && ports.iter().all(|port| port.role == Some(PortRole::In));
		let side = if is_input { "AC input" } else { "AC output" };
		let feeds = !is_input;
		let rated = ac_output_rating(node, ac_volts);
		let has_rating = rated.is_some_and(|amps| amps > 0.0);
		if let Some(pass_through) = concept_number(&node.data.properties, "TRANSFER_SWITCH_RATING", true, None).filter(|amps| *amps > 0.0 && amps.is_finite())
			&& ports.iter().any(|port| is_transfer_pole(node, &port.id))
			&& !(feeds && has_rating && pass_through < sizing.buffers.continuous * rated.unwrap_or(0.0))
		{
			return Some(AcItem { amps: pass_through, label: format!("{name} {side} (its transfer switch rating)"), feeds, continuous: false, unbuffered: true });
		}
		return has_rating.then(|| AcItem { amps: rated.unwrap_or(0.0), label: format!("{name} {side} (its rated AC current)"), feeds, continuous: true, unbuffered: false });
	}
	let charger_amps = charger_output_rating(node)?;
	let charging_volts = charging_voltage(dc_input_volts(node).unwrap_or(sizing.voltage));
	let mains_volts = concept_property(&node.data.properties, "AC_VOLTAGE", true)
		.filter(|property| base_id(&property.id) == property_id("AC_INPUT_VOLTAGE"))
		.map(|property| parse_float(&property_text(property)))
		.filter(|volts| *volts > 0.0)
		.unwrap_or(ac_volts);
	if charging_volts <= 0.0 || mains_volts <= 0.0 {
		return None;
	}
	let amps = math_round(charger_amps * charging_volts / (mains_volts * CONVERTER_EFFICIENCY) * 10.0) / 10.0;
	(amps > 0.0).then(|| AcItem {
		amps,
		label: format!("{name} AC draw ({}A × {}V ÷ ({} × {}V))", number_to_string(charger_amps), number_to_string(charging_volts), number_to_string(CONVERTER_EFFICIENCY), number_to_string(mains_volts)),
		feeds: false,
		continuous: true,
		unbuffered: false,
	})
}

/// Which side of an AC fuse a wire leaves by. Only the first two ever merge.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum AcSide {
	Downstream,
	Upstream,
	Unmarked,
}

/// A fuse in an AC circuit with an inverter or a charger on it. `None` when this isn't one, `Some(None)` when it is but has nothing to size for.
fn size_ac_circuit_fuse(fuse: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<Option<FuseSuggestion>> {
	let view = sizing.view;
	if !is_on_ac_only(fuse, view) {
		return None;
	}
	let mut sides: Vec<(AcSide, Vec<String>)> = Vec::new();
	for wire in wires_at_node(view.wires, &fuse.id) {
		let Some(far) = node_with_id(view, far_node_id(wire, &fuse.id)) else { continue };
		let side = match port_of_wire(fuse, wire).map(|port| port.role) {
			Some(Some(PortRole::In)) => AcSide::Upstream,
			Some(Some(PortRole::Out | PortRole::Load | PortRole::Bat)) => AcSide::Downstream,
			_ => AcSide::Unmarked,
		};
		let branch = device_branch(fuse, far, sizing.voltage, view);
		let at = match sides.iter().position(|(known, _)| side != AcSide::Unmarked && *known == side) {
			Some(at) => at,
			None => {
				sides.push((side, Vec::new()));
				sides.len() - 1
			}
		};
		for id in branch.draws {
			if !sides[at].1.contains(&id) {
				sides[at].1.push(id);
			}
		}
	}
	let matters = |id: &String| {
		node_with_id(view, id).is_some_and(|node| {
			let capabilities = key_capabilities(node);
			is_inverter(node) || capabilities.is_inverter_charger || is_acdc_charger(node, &capabilities)
		})
	};
	if !sides.iter().any(|(_, ids)| ids.iter().any(matters)) {
		return None;
	}

	let ac_volts = ac_voltage(view);
	let items_by_side: Vec<(AcSide, Vec<AcItem>)> = sides
		.iter()
		.map(|(side, ids)| (*side, ids.iter().filter_map(|id| node_with_id(view, id)).filter_map(|node| ac_item(node, fuse, ac_volts, sizing)).collect()))
		.filter(|(_, items): &(AcSide, Vec<AcItem>)| !items.is_empty())
		.collect();
	let items = match &items_by_side[..] {
		[] => return Some(None),
		[(_, items)] => items,
		many => {
			let only_sources: Vec<usize> = many.iter().enumerate().filter(|(_, (_, items))| items.iter().all(|item| item.feeds)).map(|(at, _)| at).collect();
			let chosen = if let [source_side] = only_sources[..] {
				many.iter().enumerate().find(|(at, _)| *at != source_side)
			} else {
				many.iter().enumerate().find(|(_, (side, _))| *side == AcSide::Downstream).or(many.iter().enumerate().next())
			};
			&chosen.expect("at least two sides").1.1
		}
	};
	Some(Some(size_for_ac_items(fuse, items, sizing)))
}

fn size_for_ac_items(fuse: &DiagramNode, items: &[AcItem], sizing: &FuseSizing<'_>) -> FuseSuggestion {
	let buffers = &sizing.buffers;
	let suggestion = |based_on_device: String, based_on_current: f64, multiplier: f64, label: String, breakdown: Option<Vec<String>>| {
		let pick = family_pick(multiplier * based_on_current, fuse, sizing.standard);
		FuseSuggestion {
			fuse_node_id: fuse.id.clone(),
			suggested_rating: pick.rating,
			based_on_device,
			based_on_current,
			multiplier: Some(multiplier),
			multiplier_label: Some(label),
			source_breakdown: breakdown,
			comparison: None,
			family_cap_exceeded: pick.exceeded.then_some(true),
			family_max: pick.exceeded.then_some(pick.family_max),
		}
	};
	if let [item] = items {
		let multiplier = if item.unbuffered {
			1.0
		} else if item.continuous {
			buffers.continuous
		} else {
			buffers.non_continuous
		};
		let label = if item.unbuffered {
			PASS_THROUGH_LABEL.to_string()
		} else if !item.continuous {
			non_continuous_load_label(buffers)
		} else if item.feeds {
			continuous_source_label(buffers)
		} else {
			continuous_load_label(buffers)
		};
		return suggestion(item.label.clone(), item.amps, multiplier, label, None);
	}
	let sources = items.iter().filter(|item| item.feeds).fold(-0.0, |total, item| total + item.amps);
	let loads = items.iter().filter(|item| !item.feeds).fold(-0.0, |total, item| total + item.amps);
	let (mut largest_scaled, mut largest_amps, mut largest_multiplier) = (0.0, 0.0, 1.0);
	for item in items.iter().filter(|item| !item.feeds && (item.continuous || item.unbuffered)) {
		let multiplier = if item.unbuffered { 1.0 } else { buffers.continuous };
		let scaled = if item.unbuffered { item.amps } else { item.amps * multiplier };
		if scaled > largest_scaled {
			(largest_scaled, largest_amps, largest_multiplier) = (scaled, item.amps, multiplier);
		}
	}
	let mut breakdown = vec!["AC circuit:".to_string()];
	breakdown.extend(items.iter().map(|item| format!("  • {}: {}A ({})", item.label, to_fixed(item.amps, 1), if item.feeds { "feeds" } else { "draws" })));
	let scaled_loads = loads * buffers.non_continuous;
	if sources * buffers.continuous >= larger(scaled_loads, largest_scaled) {
		let based_on = format!("Sources ({}A × {})", number_to_string(math_round(sources)), number_to_string(buffers.continuous));
		suggestion(based_on, sources, buffers.continuous, continuous_source_label(buffers), Some(breakdown))
	} else if largest_scaled > scaled_loads {
		let based_on = format!("Largest single load ({}A × {})", number_to_string(largest_amps), number_to_string(largest_multiplier));
		let label = if largest_multiplier == 1.0 { PASS_THROUGH_LABEL.to_string() } else { continuous_load_label(buffers) };
		suggestion(based_on, largest_amps, largest_multiplier, label, Some(breakdown))
	} else {
		let based_on = format!("Loads ({}A × {})", number_to_string(math_round(loads)), number_to_string(buffers.non_continuous));
		suggestion(based_on, loads, buffers.non_continuous, non_continuous_load_label(buffers), Some(breakdown))
	}
}

/// One line of a shared fuse's working, and the current behind it.
struct DeviceLine {
	amps: f64,
	line: String,
}

/// How a DC-DC charger's current reads on the side a fuse is on, when it has more to say than its rating.
fn converter_line(converter: &DiagramNode, fuse: &DiagramNode, name: &str, sizing: &FuseSizing<'_>) -> Option<DeviceLine> {
	if !is_dcdc(converter) {
		return None;
	}
	let side = converter_side_towards(converter, fuse, sizing.view)?;
	let port = converter.ports.iter().find(|port| match port.role {
		Some(PortRole::In) => side == ConverterPort::Input,
		Some(PortRole::Out | PortRole::Load | PortRole::Bat) => side == ConverterPort::Output,
		_ => false,
	});
	let probe = Wire {
		id: "__dcdc_side_probe__".to_string(),
		source_node_id: converter.id.clone(),
		source_port_id: port.map_or(String::new(), |port| port.id.clone()),
		target_node_id: fuse.id.clone(),
		..Wire::default()
	};
	let reading = converter_on_wire(converter, &probe, sizing.voltage)?;
	(reading.amount > 0.0).then(|| DeviceLine { amps: reading.amount, line: format!("{name} ({})", reading.text) })
}

fn device_line(device: &DiagramNode, fuse: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<DeviceLine> {
	let name = name_or_device(device);
	if let Some(recommended) = victron_recommended(device, sizing.voltage) {
		return Some(DeviceLine { amps: recommended.amps, line: format!("{name} ({}A Victron)", number_to_string(recommended.amps)) });
	}
	if let Some(line) = converter_line(device, fuse, name, sizing) {
		return Some(line);
	}
	let amps = current_through_fuse(fuse, device, sizing.voltage, sizing.view, false)?.amps;
	(amps > 0.0).then(|| DeviceLine { amps, line: format!("{name} ({}A)", number_to_string(amps)) })
}

/// A load whose start-up peak is more than the fuse would otherwise allow for.
struct PeakLoad {
	scaled: f64,
	starting: f64,
	multiplier: f64,
	name: String,
	source: bool,
}

/// A fuse shared by several devices: whichever is more of what they supply and what they take, unless a load's start-up peak is more than either.
fn size_for_devices(fuse: &DiagramNode, devices: &[&DiagramNode], sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	let mut seen = HashSet::new();
	let devices: Vec<&DiagramNode> = devices.iter().copied().filter(|device| seen.insert(device.id.as_str())).collect();
	match devices[..] {
		[] => return None,
		[only] => return size_for_device(fuse, only, sizing),
		_ => {}
	}
	let (view, voltage, buffers) = (sizing.view, sizing.voltage, &sizing.buffers);

	let mut sources: Vec<DeviceLine> = Vec::new();
	let mut loads: Vec<DeviceLine> = Vec::new();
	let mut peak_candidates: Vec<&DiagramNode> = Vec::new();
	for device in devices {
		let Some(role) = current_role(device, voltage, view) else { continue };
		match device_line(device, fuse, sizing) {
			Some(line) => {
				if role == CurrentRole::Load {
					loads.push(line);
					peak_candidates.push(device);
				} else {
					sources.push(line);
				}
				if key_capabilities(device).is_inverter_charger
					&& let Some(figures) = charging_figures(device, voltage, Some(view)).filter(|figures| figures.amount > 0.0)
				{
					let line = format!("{} ({}: {}A)", label_or_device(device), figures.description(), figures.amount_text());
					sources.push(DeviceLine { amps: figures.amount, line });
				}
			}
			None => {
				if role == CurrentRole::Load && starting_current(device).is_some() {
					peak_candidates.push(device);
				}
			}
		}
	}

	let total_of = |lines: &[DeviceLine]| lines.iter().fold(-0.0, |total, line| total + line.amps);
	let (total_sources, total_loads) = (total_of(&sources), total_of(&loads));
	let (scaled_sources, scaled_loads) = (total_sources * buffers.continuous, total_loads * buffers.non_continuous);
	let sources_win = scaled_sources >= scaled_loads;

	let mut peak: Option<PeakLoad> = None;
	for device in peak_candidates {
		if is_not_a_draw(device, view) {
			continue;
		}
		let running = fuse_current(device, voltage, view).map_or(0.0, |current| current.amps);
		let Some(starting) = starting_current(device).filter(|starting| running < *starting) else { continue };
		let source = is_continuous_source(device);
		let multiplier = if source { buffers.continuous } else { buffers.non_continuous };
		let scaled = starting * multiplier;
		if peak.as_ref().is_none_or(|best| scaled > best.scaled) {
			peak = Some(PeakLoad { scaled, starting, multiplier, name: name_or_device(device).to_string(), source });
		}
	}
	let peak = peak.filter(|peak| peak.scaled > larger(scaled_sources, scaled_loads));
	if peak.is_none() && total_sources <= 0.0 && total_loads <= 0.0 {
		return None;
	}

	let (based_on_current, multiplier) = match &peak {
		Some(peak) => (peak.starting, peak.multiplier),
		None if sources_win => (total_sources, buffers.continuous),
		None => (total_loads, buffers.non_continuous),
	};
	let pick = family_pick(based_on_current * multiplier, fuse, sizing.standard);

	let mut breakdown = Vec::new();
	let mut add_side = |heading: String, lines: &[DeviceLine], total: f64, buffer: f64, scaled: f64| {
		if lines.is_empty() {
			return;
		}
		breakdown.push(heading);
		breakdown.extend(lines.iter().map(|line| format!("  • {}", line.line)));
		breakdown.push(format!("  → {}A × {} = {}A", number_to_string(math_round(total)), number_to_string(buffer), to_fixed(scaled, 1)));
	};
	add_side(format!("Sources (× {}):", number_to_string(buffers.continuous)), &sources, total_sources, buffers.continuous, scaled_sources);
	add_side(format!("Loads (× {}):", number_to_string(buffers.non_continuous)), &loads, total_loads, buffers.non_continuous, scaled_loads);
	if let Some(peak) = &peak {
		breakdown.push(format!(
			"Raised to {}A so {}'s start-up peak does not trip it: {}A × {} = {}A",
			number_to_string(pick.rating),
			peak.name,
			number_to_string(peak.starting),
			number_to_string(peak.multiplier),
			to_fixed(peak.scaled, 1)
		));
	}

	let (based_on_device, multiplier_label) = match &peak {
		Some(peak) => (
			format!("{} start-up ({}A)", peak.name, number_to_string(peak.starting)),
			if peak.source { continuous_load_label(buffers) } else { non_continuous_load_label(buffers) },
		),
		None if sources_win => (format!("Sources ({}A × {})", number_to_string(math_round(total_sources)), number_to_string(buffers.continuous)), continuous_source_label(buffers)),
		None => (format!("Loads ({}A × {})", number_to_string(math_round(total_loads)), number_to_string(buffers.non_continuous)), non_continuous_load_label(buffers)),
	};
	Some(FuseSuggestion {
		fuse_node_id: fuse.id.clone(),
		suggested_rating: pick.rating,
		based_on_device,
		based_on_current,
		multiplier: Some(multiplier),
		multiplier_label: Some(multiplier_label),
		source_breakdown: Some(breakdown),
		comparison: Some(comparison(total_sources, total_loads, sources_win, buffers)),
		family_cap_exceeded: pick.exceeded.then_some(true),
		family_max: pick.exceeded.then_some(pick.family_max),
	})
}

fn nodes_named<'a>(ids: &[String], view: DiagramView<'a>) -> Vec<&'a DiagramNode> {
	ids.iter().filter_map(|id| node_with_id(view, id)).collect()
}

/// The devices among these that count as loads.
fn loads_among<'a>(ids: &[String], sizing: &FuseSizing<'a>) -> Vec<&'a DiagramNode> {
	nodes_named(ids, sizing.view).into_iter().filter(|node| current_role(node, sizing.voltage, sizing.view) == Some(CurrentRole::Load)).collect()
}

/// A DC fuse, from the devices found out through each of its wires, working out which of them it's there for.
fn size_from_branches(fuse: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	let (view, voltage) = (sizing.view, sizing.voltage);
	let starts: Vec<&DiagramNode> = wires_at_node(view.wires, &fuse.id).into_iter().filter_map(|wire| node_with_id(view, far_node_id(wire, &fuse.id))).collect();
	let branches: Vec<(&DiagramNode, DeviceBranch)> = starts.iter().map(|start| (*start, device_branch(fuse, start, voltage, view))).collect();

	if let Some((_, branch)) = branches.iter().find(|(_, branch)| branch.own_device.is_some() && !branch.draws.is_empty()) {
		let own = branch.own_device.as_deref().unwrap_or_default();
		return size_for_devices(fuse, &node_with_id(view, own).into_iter().collect::<Vec<_>>(), sizing);
	}

	if let Some((start, branch)) = branches.iter().find(|(start, _)| key_capabilities(start).is_fuse_box) {
		let loads = loads_among(&branch.draws, sizing);
		if !loads.is_empty() {
			return size_for_devices(fuse, &loads, sizing);
		}
		if let Some(sized) = size_for_devices(fuse, &[*start], sizing) {
			return Some(sized);
		}
		let name = start.data.label.as_deref().filter(|label| !label.is_empty()).unwrap_or("the fuse box");
		return Some(FuseSuggestion {
			fuse_node_id: fuse.id.clone(),
			suggested_rating: family_pick(0.0, fuse, sizing.standard).rating,
			based_on_device: format!("No loads on {name}"),
			based_on_current: 0.0,
			multiplier: Some(1.0),
			multiplier_label: None,
			source_breakdown: None,
			comparison: None,
			family_cap_exceeded: None,
			family_max: None,
		});
	}

	if let Some((_, branch)) = branches.iter().find(|(_, branch)| branch.reaches_board && !branch.draws.is_empty()) {
		let loads = loads_among(&branch.draws, sizing);
		if !loads.is_empty() {
			return size_for_devices(fuse, &loads, sizing);
		}
	}

	for (at, (_, branch)) in branches.iter().enumerate() {
		let roles: Vec<CurrentRole> = nodes_named(&branch.draws, view).into_iter().filter_map(|node| current_role(node, voltage, view)).collect();
		let is_supply = branch.has_alternator || branch.reaches_battery || (!roles.contains(&CurrentRole::Load) && roles.contains(&CurrentRole::Source));
		if is_supply {
			return match branches.iter().enumerate().find(|(other, (_, branch))| *other != at && !branch.draws.is_empty()) {
				Some((_, (_, other))) => size_for_devices(fuse, &nodes_named(&other.draws, view), sizing),
				None => size_from_every_branch(fuse, &branches, sizing),
			};
		}
	}

	size_from_every_branch(fuse, &branches, sizing)
}

fn size_from_every_branch(fuse: &DiagramNode, branches: &[(&DiagramNode, DeviceBranch)], sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	let view = sizing.view;
	let with_draws: Vec<&(&DiagramNode, DeviceBranch)> = branches.iter().filter(|(_, branch)| !branch.draws.is_empty()).collect();
	match with_draws[..] {
		[] => {
			let every: Vec<String> = branches.iter().flat_map(|(_, branch)| branch.devices.iter().cloned()).collect();
			size_for_devices(fuse, &nodes_named(&every, view), sizing)
		}
		[(_, only)] => size_for_devices(fuse, &nodes_named(&only.draws, view), sizing),
		_ => {
			let chosen = with_draws.iter().find(|(start, branch)| branch.reaches_board || distributes_to_devices(start, view)).copied().unwrap_or_else(|| {
				let mut largest = with_draws[0];
				for candidate in &with_draws[1..] {
					if candidate.1.draws.len() > largest.1.draws.len() {
						largest = candidate;
					}
				}
				largest
			});
			if chosen.1.reaches_board {
				size_for_devices(fuse, &loads_among(&chosen.1.draws, sizing), sizing)
			} else {
				size_for_devices(fuse, &nodes_named(&chosen.1.draws, view), sizing)
			}
		}
	}
}

/// A fuse sized from what's out past it: in an AC circuit, or from its branches.
pub(crate) fn size_from_devices(fuse: &DiagramNode, sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	match size_ac_circuit_fuse(fuse, sizing) {
		Some(sized) => sized,
		None => size_from_branches(fuse, sizing),
	}
}

/// The fuse on one wire, if an end of it is an inline fuse.
pub fn size_fuse_on_wire(wire: &Wire, sizing: &FuseSizing<'_>) -> Option<FuseSuggestion> {
	let view = sizing.view;
	let source = node_with_id(view, &wire.source_node_id)?;
	let target = node_with_id(view, &wire.target_node_id)?;
	let (fuse, far) = if is_inline_fuse_node(source) {
		(source, target)
	} else if is_inline_fuse_node(target) {
		(target, source)
	} else {
		return None;
	};
	if let Some(sized) = size_board_feed_fuse(fuse, sizing) {
		return Some(sized);
	}
	let lands_on_battery_positive = is_leisure_battery(far) && port_of_wire(far, wire).is_some_and(|port| port.port_type.as_deref() == Some("DC+"));
	if lands_on_battery_positive || guards_only_batteries(fuse, view) {
		return size_battery_side_fuse(fuse, sizing);
	}
	if let Some(sized) = size_pv_fuse(fuse, sizing).or_else(|| size_per_conductor_fuse(fuse, sizing)) {
		return Some(sized);
	}
	if let Some(sized) = converter_behind_fuse(fuse, sizing).and_then(|converter| size_converter_fuse(converter, fuse, sizing)) {
		return Some(sized);
	}
	if let Some(sized) = size_ac_circuit_fuse(fuse, sizing) {
		return sized;
	}
	if let Some(sized) = size_from_branches(fuse, sizing) {
		return Some(sized);
	}
	if key_capabilities(far).is_alternator {
		let devices = devices_past(fuse, &far.id, sizing);
		match devices[..] {
			[] => return size_for_device(fuse, far, sizing),
			[only] => return size_for_device(fuse, only, sizing),
			_ => return size_for_devices(fuse, &devices, sizing).or_else(|| size_for_device(fuse, far, sizing)),
		}
	}
	let distributes = distributes_to_devices(far, view);
	if !(is_not_a_draw(far, view) || distributes) {
		return size_for_device(fuse, far, sizing);
	}
	let mut devices = devices_past(fuse, "", sizing);
	devices.retain(|device| !key_capabilities(device).is_alternator);
	match devices[..] {
		[] if distributes => size_for_device(fuse, far, sizing),
		[] => None,
		[only] => size_for_device(fuse, only, sizing),
		_ => size_for_devices(fuse, &devices, sizing).or_else(|| size_for_device(fuse, far, sizing)),
	}
}

/// Every inline fuse that sizes itself, apart from those on battery banks, which have their own pass.
pub fn recalculate_inline_fuses(view: DiagramView<'_>, args: &FuseArgs) -> Vec<FuseSuggestion> {
	let sizing = FuseSizing { view, voltage: system_voltage(view), standard: args.installation_standard.as_deref(), buffers: SizingBuffers::from_args(args.buffers.as_ref()) };
	let on_batteries: HashSet<&str> = view.nodes.iter().filter(|node| is_inline_fuse_node(node) && guards_only_batteries(node, view)).map(|node| node.id.as_str()).collect();
	view.nodes
		.iter()
		.filter(|node| is_inline_fuse_node(node) && !on_batteries.contains(node.id.as_str()))
		.filter_map(|fuse| {
			size_board_feed_fuse(fuse, &sizing)
				.or_else(|| size_pv_fuse(fuse, &sizing))
				.or_else(|| size_per_conductor_fuse(fuse, &sizing))
				.or_else(|| converter_behind_fuse(fuse, &sizing).and_then(|converter| size_converter_fuse(converter, fuse, &sizing)))
				.or_else(|| size_from_devices(fuse, &sizing))
		})
		.collect()
}

/// How many inline fuses the user has set by hand.
pub fn count_user_overridden_fuses(session: &Session) -> u32 {
	let overridden = |node: &&DiagramNode| {
		is_inline_fuse_node(node)
			&& concept_property(&node.data.properties, "FUSE_RATED_CURRENT", true).is_some_and(|property| is_user_override(property.calculation_info.as_ref()))
	};
	session.working().nodes.iter().filter(overridden).count() as u32
}

/// A fuse node that sizes itself, not a fuse box or a slot on a board.
pub fn is_inline_fuse_node(node: &DiagramNode) -> bool {
	let Some(component_id) = node.data.component_id.as_deref().filter(|id| !id.is_empty()) else {
		return false;
	};
	let is_box = spec::board_makes_fuse_box(component_id) || node_capabilities(node).is_fuse_box;
	!is_box && spec::is_inline_fuse(component_id)
}

/// A device that isn't sized as a draw of its own: something that only passes current on, or whose nameplate figure isn't what it takes.
pub fn is_not_a_draw(node: &DiagramNode, view: DiagramView<'_>) -> bool {
	if node.archetype_of_component() == Some(Archetype::SwitchPanel)
		&& stated_current(node, 12.0).is_some_and(|amps| amps > 0.0)
		&& !reaches_a_device(node, view)
	{
		return false;
	}
	if component_spec(node.data.component_id.as_deref().unwrap_or("")).nameplate_not_a_draw == Some(true) {
		return true;
	}
	let own = node_capabilities(node);
	own.is_busbar || own.is_isolation_switch || own.is_switch_or_control || own.is_wire_junction || (own.is_shunt && !own.is_battery)
}

/// A label from the node, its component, or failing those what it is.
pub(crate) fn name_or_device(node: &DiagramNode) -> &str {
	let label = node.data.label.as_deref().filter(|text| !text.is_empty());
	label.or(node.data.component_id.as_deref().filter(|text| !text.is_empty())).unwrap_or("device")
}

/// The current a fuse has to carry for a device, and how that was arrived at.
#[derive(Clone, Debug, PartialEq)]
pub struct FuseCurrent {
	pub amps: f64,
	pub label: String,
}

/// What a fuse in front of a device should allow for. Nothing for what isn't a draw.
pub fn fuse_current(node: &DiagramNode, voltage: f64, view: DiagramView<'_>) -> Option<FuseCurrent> {
	if is_not_a_draw(node, view) {
		return None;
	}
	let name = name_or_device(node);
	let capabilities = key_capabilities(node);
	if capabilities.has_dc_control_supply {
		let supply = control_supply(node, voltage)?;
		return Some(FuseCurrent { amps: supply.amps, label: format!("{name} Control Power: {}W ÷ {}V = {}A", number_to_string(supply.watts), number_to_string(supply.volts), number_to_string(supply.amps)) });
	}
	if let Some(inverter_charger) = inverter_charger_current(node, voltage, view, Some(name)) {
		return Some(inverter_charger);
	}
	if let Some(property) = concept_property(&node.data.properties, "FUSE_SIZING_INPUT_CURRENT", false)
		&& property.value.as_ref().is_some_and(value_is_truthy)
	{
		let amps = parse_float(&property_text(property));
		if amps > 0.0 {
			let what = input_current_label(&base_id(&property.id).to_lowercase()).map_or_else(|| property.name.clone(), str::to_string);
			return Some(FuseCurrent { amps, label: format!("{name} {what}: {}A", number_to_string(amps)) });
		}
	}
	if is_inverter(node) {
		let watts = inverter_real_power(node).or_else(|| node.data.extra.get("wattage").map(value_to_number));
		if let Some(watts) = watts.filter(|watts| *watts != 0.0 && !watts.is_nan()) {
			let volts = dc_input_volts(node).unwrap_or(voltage);
			let amps = (watts / volts * 1.1).ceil();
			return Some(FuseCurrent { amps, label: format!("{name}: {}W ÷ {}V × 1.1 = {}A", number_to_string(watts), number_to_string(volts), number_to_string(amps)) });
		}
	}
	let amps = stated_current(node, voltage).filter(|amps| *amps > 0.0)?;
	Some(FuseCurrent { amps, label: format!("{name}: {}A", number_to_string(amps)) })
}

/// What an input property is called in a fuse's reasons, for those the table names.
pub(crate) fn input_current_label(base: &str) -> Option<&'static str> {
	let names = [
		(property_id("RATED_CURRENT"), "Rated Current"),
		("rated-charge-current", "Rated Charge Current"),
		(property_id("SOLAR_CHARGE_CURRENT"), "Solar Charge Current"),
		("charger-current", "Charger Current"),
		("rated-output-current", "Rated Output Current"),
		("output-current", "Output Current"),
		(property_id("CHARGE_CURRENT"), "Charge Current"),
		(property_id("AC_CHARGER_CHARGE_CURRENT"), "AC Charger Charge Current"),
		("max-current", "Max Continuous Current"),
	];
	names.iter().find(|(id, _)| *id == base).map(|(_, name)| *name)
}

/// The device behind a main fuse most able to trip it starting up.
#[derive(Clone, Debug, PartialEq)]
pub struct StartUpPeak {
	pub amps: f64,
	pub starting_current: f64,
	pub buffer: f64,
	pub name: String,
	pub is_continuous: bool,
}

/// Whether some protection stands between two nodes on the way along DC+.
fn is_protected_between(from: &str, to: &str, view: DiagramView<'_>) -> bool {
	let Some(path) = find_path(from, to, view, |end| end.is("DC+")) else { return false };
	path.len() >= 3
		&& path[1..path.len() - 1].iter().any(|id| {
			view_cache::first_node(view.nodes, id).is_some_and(|node| {
				let capabilities = key_capabilities(node);
				capabilities.is_dc_fuse_or_breaker || capabilities.is_fuse_box || is_fused_busbar(node) || capabilities.is_lynx_distributor
			})
		})
}

/// Among the loads with nothing else protecting them, whichever device's starting current under its buffer comes to most, as
/// long as it starts above what it runs at.
pub fn start_up_peak(start: &DiagramNode, load_ids: &[String], view: DiagramView<'_>, voltage: f64, buffers: &SizingBuffers) -> Option<StartUpPeak> {
	// A repeated id means the last node with it.
	let by_id: HashMap<&str, &DiagramNode> = view.nodes.iter().map(|node| (node.id.as_str(), node)).collect();
	let mut best: Option<StartUpPeak> = None;
	for node in load_ids.iter().filter_map(|id| by_id.get(id.as_str()).copied()) {
		if is_protected_between(&start.id, &node.id, view) || is_not_a_draw(node, view) {
			continue;
		}
		let running = fuse_current(node, voltage, view).map_or(0.0, |current| current.amps);
		let Some(starting_current) = starting_current(node) else { continue };
		if !(running < starting_current) {
			continue;
		}
		let capabilities = key_capabilities(node);
		let is_continuous = is_charge_controller_like(node, &capabilities) || is_dcdc(node) || is_acdc_charger(node, &capabilities) || capabilities.is_alternator;
		let buffer = if is_continuous { buffers.continuous } else { buffers.non_continuous };
		let amps = starting_current * buffer;
		if best.as_ref().is_some_and(|best| !(amps > best.amps)) {
			continue;
		}
		best = Some(StartUpPeak { amps, starting_current, buffer, name: name_or_device(node).to_string(), is_continuous });
	}
	best
}

/// The largest protection found going out from a node, and what it is. Nothing found has no name and a rating of zero.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct UpstreamProtection {
	pub rating: f64,
	pub name: Option<String>,
}

fn is_on_battery_positive(fuse: &DiagramNode, view: DiagramView<'_>) -> bool {
	view.wires.iter().any(|wire| {
		let (far_id, far_port) = if wire.source_node_id == fuse.id {
			(&wire.target_node_id, &wire.target_port_id)
		} else if wire.target_node_id == fuse.id {
			(&wire.source_node_id, &wire.source_port_id)
		} else {
			return false;
		};
		let Some(far) = view.nodes.iter().find(|node| &node.id == far_id) else { return false };
		is_leisure_battery(far) && far.ports.iter().find(|port| &port.id == far_port).is_some_and(|port| has_port_type(port, "DC+"))
	})
}

/// Going out from a node through what passes current, and stopping at batteries, the largest protection met: a fuse, or the
/// largest slot on a board.
pub fn nearest_upstream_protection(start: &DiagramNode, view: DiagramView<'_>) -> UpstreamProtection {
	let mut best = UpstreamProtection::default();
	let mut seen: HashSet<&str> = HashSet::from([start.id.as_str()]);
	let mut queue: VecDeque<&str> = VecDeque::from([start.id.as_str()]);
	while let Some(id) = queue.pop_front() {
		if !view.nodes.iter().any(|node| node.id == id) {
			continue;
		}
		for wire in wires_at_node(view.wires, id) {
			let far_id = if wire.source_node_id == id { wire.target_node_id.as_str() } else { wire.source_node_id.as_str() };
			if !seen.insert(far_id) {
				continue;
			}
			let Some(far) = view_cache::first_node(view.nodes, far_id) else { continue };
			if is_leisure_battery(far) {
				continue;
			}
			let capabilities = key_capabilities(far);
			let mut take = |rating: f64, name: String| {
				if best.name.is_none() || rating > best.rating {
					best = UpstreamProtection { rating, name: Some(name) };
				}
			};
			if capabilities.is_inline_fuse {
				if is_on_battery_positive(far, view) {
					continue;
				}
				if let Some(rating) = catalogue_current(far, 12.0).filter(|rating| *rating != 0.0) {
					if rating > 0.0 {
						take(rating, name_or_device(far).to_string());
					}
				}
				queue.push_back(far_id);
			} else if capabilities.is_lynx_distributor || is_fused_busbar(far) || capabilities.is_fuse_box {
				let board = far.data.label.as_deref().filter(|label| !label.is_empty()).or(far.data.component_id.as_deref().filter(|id| !id.is_empty())).unwrap_or("distributor");
				for fuse in &far.data.fuses {
					let rating = parse_float(fuse.amp.as_deref().unwrap_or(""));
					if !(rating > 0.0) {
						continue;
					}
					let name = match fuse.label.as_deref().filter(|label| !label.is_empty()) {
						Some(label) => format!("{board} → {label} ({}A)", number_to_string(rating)),
						None => format!("{board} ({}A slot)", number_to_string(rating)),
					};
					take(rating, name);
				}
				queue.push_back(far_id);
			} else if is_not_a_draw(far, view) || capabilities.is_busbar || capabilities.is_isolation_switch || is_shunt(far) {
				queue.push_back(far_id);
			}
		}
	}
	best
}

/// An inverter-charger's current through a fuse: whichever of charging and inverting is the more, and what the other was.
pub(crate) fn inverter_charger_current(node: &DiagramNode, voltage: f64, view: DiagramView<'_>, name: Option<&str>) -> Option<FuseCurrent> {
	if !key_capabilities(node).is_inverter_charger {
		return None;
	}
	let charging = charging_figures(node, voltage, Some(view))?;
	let named = |text: String, joint: &str| name.map_or_else(|| text.clone(), |name| format!("{name}{joint}{text}"));
	let stated_watts = node.data.extra.get("wattage").map_or(f64::NAN, value_to_number);
	let watts = inverter_real_power(node).unwrap_or(if stated_watts > 0.0 { stated_watts } else { 0.0 });
	let volts = dc_input_volts(node).unwrap_or(voltage);
	let inverting = if watts != 0.0 && !watts.is_nan() && volts > 0.0 { (watts / volts * 1.1).ceil() } else { 0.0 };
	if inverting > 0.0 && inverting >= charging.amount {
		let beside = if charging.amount > 0.0 { format!(" (inverting, over {}A charging)", charging.amount_text()) } else { " (inverting)".to_string() };
		return Some(FuseCurrent { amps: inverting, label: named(format!("{}W ÷ {}V × 1.1 = {}A{beside}", number_to_string(watts), number_to_string(volts), number_to_string(inverting)), ": ") });
	}
	if !(charging.amount > 0.0) {
		return None;
	}
	let beside = if inverting > 0.0 { format!(" (charging, over {}A inverting)", number_to_string(inverting)) } else { " (charging)".to_string() };
	Some(FuseCurrent { amps: charging.amount, label: named(format!("{}{beside}", charging.fuse_text()), " ") })
}

fn is_fused_busbar(node: &DiagramNode) -> bool {
	let key = node.component_key();
	key == "fused-busbar-pos" || key == "fused-busbar-pos-neg" || key_capabilities(node).is_fused_busbar
}
