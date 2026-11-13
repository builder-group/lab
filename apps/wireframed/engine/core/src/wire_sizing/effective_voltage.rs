//! Which voltage a wire's current is worked out from, and how the app should describe where that figure came from.

use std::collections::{BTreeSet, VecDeque};

use serde::Serialize;

use crate::capabilities::key_capabilities;
use crate::component_checks::{nominal_voltage, series_strings, system_voltage};
use crate::diagram::{DiagramNode, Port, PortRole, Wire};
use crate::diagram_cache::{DiagramView, has_port_type, other_end, view_cache};
use crate::jsinterop::{number_to_string, to_fixed};
use crate::simulation::ratings::{dcdc_changes_voltage, dcdc_volts, is_dcdc, is_inverter};
use crate::diagram_cache::view_cache::ViewCache;
use crate::sizing::netlist::{EndType, Netlist, WireEnds, find_pv_path_avoiding, wire_ends, wires_at_node};
use crate::sizing::trace::{is_charge_controller_like, nearby_pv_parts};
use crate::sizing::walk::has_ordinal_circuits;
use crate::solar_strings::{SolarString, detect_string_configuration, estimated_vmp, panel_vmp, strings_on_wire};
use crate::switch_topology::pass_through_path_exists;
use crate::vehicle_side::is_sizing_pass_through;

/// A voltage and where it came from.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct EffectiveVoltage {
	pub voltage: f64,
	pub source: String,
}

impl EffectiveVoltage {
	fn new(voltage: f64, source: String) -> EffectiveVoltage {
		EffectiveVoltage { voltage, source }
	}

	fn dcdc_output(volts: f64) -> EffectiveVoltage {
		EffectiveVoltage::new(volts, format!("DC-DC output: {}V", number_to_string(volts)))
	}

	fn dcdc_input(volts: f64) -> EffectiveVoltage {
		EffectiveVoltage::new(volts, format!("DC-DC input side: {}V", number_to_string(volts)))
	}
}

const MOST_NODES_TO_A_PANEL: usize = 10;
const MOST_NODES_TO_A_BATTERY: usize = 30;
const MOST_NODES_TO_A_CONVERTER: usize = 200;
const MOST_NODES_ALONG_THE_POSITIVE: usize = 200;

/// The voltage a wire runs at. A PV circuit runs at its string's Vmp and nothing can lower that. Anything else starts from
/// the nearest voltage-changing DC-DC converter, or else the system, and is then capped by what's on the same positive.
/// `fallback` stands in for the system voltage when the diagram only has the default to go on.
pub fn effective_voltage<'a>(wire: &'a Wire, view: DiagramView<'a>, fallback: f64) -> EffectiveVoltage {
	let cache = view_cache::of(view);
	let key = cache.position_of(wire).map(|position| (position, fallback.to_bits()));
	if let Some(found) = key.and_then(|key| cache.effective_voltages.borrow().get(&key).cloned()) {
		return found;
	}
	let found = work_out_effective_voltage(wire, view, &cache, fallback);
	if let Some(key) = key {
		cache.effective_voltages.borrow_mut().insert(key, found.clone());
	}
	found
}

fn work_out_effective_voltage<'a>(wire: &'a Wire, view: DiagramView<'a>, cache: &ViewCache<'a>, fallback: f64) -> EffectiveVoltage {
	let search = Search { view, cache };
	let ends = wire_ends(view.nodes, wire);
	let source = find_node(view, &wire.source_node_id);
	let target = find_node(view, &wire.target_node_id);

	if is_on_solar_side(ends, source, target, &search)
		&& let Some(voltage) = pv_string_voltage(wire, &search)
	{
		return voltage;
	}
	let candidate = voltage_at_converter_on_wire(wire, ends, [(source, &wire.target_node_id), (target, &wire.source_node_id)], &search, fallback)
		.or_else(|| voltage_at_nearest_converter(wire, &search))
		.unwrap_or_else(|| {
			let system = system_voltage(view);
			if system == 12.0 {
				EffectiveVoltage::new(fallback, format!("System setting: {}V", number_to_string(fallback)))
			} else {
				EffectiveVoltage::new(system, format!("Battery system: {}V", number_to_string(system)))
			}
		});
	capped_by_positive_rail(candidate, wire, &search)
}

/// What the searches here all need.
struct Search<'n, 'a> {
	view: DiagramView<'a>,
	/// For the netlist, which is asked for only once a search has to go somewhere. Whether it's been asked for can show: see `wire_ends`.
	cache: &'n ViewCache<'a>,
}

impl<'a> Search<'_, 'a> {
	fn ends(&self, wire: &'a Wire) -> WireEnds<'a> {
		wire_ends(self.view.nodes, wire)
	}

	fn netlist(&self) -> &Netlist<'a> {
		self.cache.netlist()
	}
}

fn find_node<'a>(view: DiagramView<'a>, id: &str) -> Option<&'a DiagramNode> {
	view_cache::first_node(view.nodes, id)
}

/// The port a wire arrives by at `node_id`. A wire that doesn't start there is taken to end there.
fn own_port_id<'a>(wire: &'a Wire, node_id: &str) -> &'a str {
	if wire.source_node_id == node_id { &wire.source_port_id } else { &wire.target_port_id }
}

fn far_node_id<'a>(wire: &'a Wire, node_id: &str) -> &'a str {
	if wire.source_node_id == node_id { &wire.target_node_id } else { &wire.source_node_id }
}

/// The wires at a node that carry power, in the netlist's order.
pub(crate) fn power_wires_at<'a>(netlist: &Netlist<'a>, node_id: &str) -> Vec<&'a Wire> {
	let Some(node) = netlist.node_position(node_id) else { return Vec::new() };
	let wires = netlist.view().wires;
	netlist.wires_at(node).iter().filter(|&&wire| netlist.carries_power(wire)).map(|&wire| &wires[wire]).collect()
}

fn is_pv(end: &EndType) -> bool {
	end.is_either("PV+", "PV-")
}

fn is_dc(end: &EndType) -> bool {
	end.is_dc_rail()
}

/// A DC conductor or a ground that isn't just a stud on the chassis: what a search for a battery or converter goes along.
fn carries_dc(ends: WireEnds<'_>) -> bool {
	let counts = |end: Option<EndType>| end.is_some_and(|end| is_dc(&end) || end.is_unstudded_ground());
	counts(ends.0) || counts(ends.1)
}

/// Whether a wire is on the panels' side of a charge controller. PV on both ends is. PV on one end is if the DC end is
/// something that just passes current on. DC on both ends is if one end is a controller, and panels can be reached from the
/// other without going back through it.
fn is_on_solar_side<'a>(ends: WireEnds<'a>, source: Option<&DiagramNode>, target: Option<&DiagramNode>, search: &Search<'_, 'a>) -> bool {
	let passes_on = |node: Option<&DiagramNode>| node.is_some_and(is_sizing_pass_through);
	let (Some(source_end), Some(target_end)) = ends else {
		return false;
	};
	match (is_pv(&source_end), is_pv(&target_end)) {
		(true, true) => true,
		(true, false) => is_dc(&target_end) && passes_on(target),
		(false, true) => is_dc(&source_end) && passes_on(source),
		(false, false) => {
			let (Some(source), Some(target)) = (source, target) else { return false };
			if !is_dc(&source_end) || !is_dc(&target_end) {
				return false;
			}
			let panels_beyond = |controller: &DiagramNode, far: &DiagramNode| is_charge_controller_like(controller) && is_sizing_pass_through(far) && reaches_panel(&far.id, &controller.id, search);
			panels_beyond(source, target) || panels_beyond(target, source)
		}
	}
}

/// Whether there's a panel within a few nodes of `from` through parts that only pass current on, not going through `avoid`.
fn reaches_panel<'s, 'a: 's>(from: &'s str, avoid: &'s str, search: &Search<'_, 'a>) -> bool {
	let view = search.view;
	let mut visited = BTreeSet::from([avoid]);
	let mut queue = VecDeque::from([from]);
	while let Some(at) = queue.pop_front() {
		if !visited.insert(at) {
			continue;
		}
		let Some(node) = find_node(view, at) else { continue };
		if key_capabilities(node).is_solar_panel {
			return true;
		}
		if !is_sizing_pass_through(node) {
			continue;
		}
		for wire in power_wires_at(search.netlist(), at) {
			let (Some(source), Some(target)) = search.ends(wire) else { continue };
			let is_pv_or_dc = |end: &EndType| is_pv(end) || is_dc(end);
			if !is_pv_or_dc(&source) || !is_pv_or_dc(&target) {
				continue;
			}
			let far = far_node_id(wire, at);
			if !visited.contains(far) {
				queue.push_back(far);
			}
		}
		if visited.len() > MOST_NODES_TO_A_PANEL {
			return false;
		}
	}
	false
}

/// The Vmp of the longest string feeding this wire: stated if every panel in it says, otherwise estimated if that's possible.
/// Nothing, if no panels are found or neither gives a positive figure for every panel.
fn pv_string_voltage<'a>(wire: &'a Wire, search: &Search<'_, 'a>) -> Option<EffectiveVoltage> {
	let view = search.view;
	let panel_ids = panels_feeding(wire, search);
	if panel_ids.is_empty() {
		return None;
	}
	let configuration = strings_on_wire(wire, &panel_ids, view).unwrap_or_else(|| detect_string_configuration(&panel_ids, view));
	let longest = longest_string(&configuration.strings)?;
	let panels: Vec<&DiagramNode> = longest.panel_ids.iter().filter_map(|id| find_node(view, id)).collect();

	let readings = |reading: &dyn Fn(&DiagramNode) -> Option<f64>| panels.iter().map(|panel| reading(panel).filter(|volts| *volts > 0.0)).collect::<Option<Vec<f64>>>();
	if let Some(stated) = readings(&panel_vmp) {
		let total = stated.iter().fold(-0.0, |sum, volts| sum + volts);
		let each: Vec<String> = stated.iter().map(|volts| number_to_string(*volts)).collect();
		return Some(EffectiveVoltage::new(total, format!("PV string Vmp: {}V = {}V", each.join("V + "), to_fixed(total, 1))));
	}
	let estimated = readings(&|panel| panel_vmp(panel).or_else(|| estimated_vmp(panel)))?;
	let total = estimated.iter().fold(-0.0, |sum, volts| sum + volts);
	Some(EffectiveVoltage::new(total, format!("PV string estimated Vmp: {} panels ≈ {}V", longest.panel_ids.len(), to_fixed(total, 0))))
}

/// The first of the strings with the most panels.
fn longest_string(strings: &[SolarString]) -> Option<&SolarString> {
	let mut longest = strings.first()?;
	for string in strings {
		if string.panel_ids.len() > longest.panel_ids.len() {
			longest = string;
		}
	}
	Some(longest)
}

/// The panels behind the nearest charge controller, or with none nearby, those connected to either end of the wire. In
/// diagram order.
fn panels_feeding<'a>(wire: &'a Wire, search: &Search<'_, 'a>) -> Vec<String> {
	let view = search.view;
	let is_panel = |node: &&DiagramNode| key_capabilities(node).is_solar_panel;
	let ids = |feeds: &dyn Fn(&str) -> bool| view.nodes.iter().filter(is_panel).filter(|node| feeds(&node.id)).map(|node| node.id.clone()).collect();
	match nearby_pv_parts(wire, view).charge_controller {
		Some(controller) => {
			let other_controllers: BTreeSet<String> = view.nodes.iter().filter(|node| is_charge_controller_like(node) && node.id != controller.id).map(|node| node.id.clone()).collect();
			let connected = connected_ids(&controller.id, None, search, Some(&other_controllers));
			ids(&|id| connected.contains(id) || (other_controllers.contains(id) && find_pv_path_avoiding(id, &controller.id, view, Some(&other_controllers)).is_some()))
		}
		None => {
			let from_source = connected_ids(&wire.source_node_id, Some(&wire.source_port_id), search, None);
			let from_target = connected_ids(&wire.target_node_id, Some(&wire.target_port_id), search, None);
			ids(&|id| from_source.contains(id) || from_target.contains(id))
		}
	}
}

/// The ids reachable from `start` by wires whose ends are both PV, DC or open, including `start` itself. Where a switch
/// keeps its circuits apart, only what's on the circuit entered is followed. Never goes into a node in `stop_at`.
fn connected_ids<'a>(start: &str, start_port: Option<&str>, search: &Search<'_, 'a>, stop_at: Option<&BTreeSet<String>>) -> BTreeSet<String> {
	let view = search.view;
	let entered_by = |node_id: &str, port_id: Option<&str>| -> Option<String> {
		let port_id = port_id?;
		find_node(view, node_id).is_some_and(has_ordinal_circuits).then(|| port_id.to_string())
	};
	let mut connected = BTreeSet::from([start.to_string()]);
	let mut seen: BTreeSet<(String, Option<String>)> = BTreeSet::new();
	let mut queue = VecDeque::from([(start.to_string(), entered_by(start, start_port))]);
	while let Some((id, port)) = queue.pop_front() {
		if !seen.insert((id.clone(), port.clone())) {
			continue;
		}
		let node = find_node(view, &id);
		for wire in wires_at_node(view.wires, &id) {
			let allows = |end: &EndType| is_pv(end) || is_dc(end) || end.is("OPEN");
			let (Some(source), Some(target)) = search.ends(wire) else { continue };
			if !allows(&source) || !allows(&target) {
				continue;
			}
			let Some(far) = other_end(wire, &id) else { continue };
			if let (Some(entry), Some(node)) = (&port, node)
				&& !pass_through_path_exists(node, entry, far.own_port_id)
			{
				continue;
			}
			if stop_at.is_some_and(|stop_at| stop_at.contains(far.node_id)) {
				continue;
			}
			connected.insert(far.node_id.to_string());
			queue.push_back((far.node_id.to_string(), entered_by(far.node_id, Some(far.port_id))));
		}
	}
	connected
}

/// The side of a voltage-changing DC-DC converter on this wire's end, for either end that has one. Takes the lower of the
/// side its port says and the side it would be from whether a battery lies beyond.
fn voltage_at_converter_on_wire<'a>(wire: &Wire, ends: WireEnds<'a>, ends_and_far: [(Option<&'a DiagramNode>, &'a String); 2], search: &Search<'_, 'a>, fallback: f64) -> Option<EffectiveVoltage> {
	let view = search.view;
	for (node, far_id) in ends_and_far {
		let Some(node) = node.filter(|node| dcdc_changes_voltage(node)) else { continue };
		let (Some(input), Some(output)) = dcdc_volts(node) else { continue };
		if !(ends.0.is_some_and(|end| is_dc(&end)) || ends.1.is_some_and(|end| is_dc(&end))) || input == 0.0 || output == 0.0 {
			continue;
		}
		let reaches_battery = battery_beyond(&node.id, far_id, search);
		let system = system_voltage(view);
		let by_system = side_by_system_voltage(input, output, if system != 0.0 { system } else { fallback }, reaches_battery);
		let port = node.port(own_port_id(wire, &node.id));
		let by_port = match dc_side_of_port(node, port) {
			Some(true) => Some(EffectiveVoltage::dcdc_output(output)),
			Some(false) => Some(EffectiveVoltage::dcdc_input(input)),
			None if port.is_some_and(|port| has_port_type(port, "DC-")) && node.ports.iter().filter(|port| has_port_type(port, "DC-")).count() == 1 => {
				Some(if output >= input { EffectiveVoltage::dcdc_input(input) } else { EffectiveVoltage::dcdc_output(output) })
			}
			None => None,
		};
		return Some(match by_port {
			Some(by_port) if by_port.voltage < by_system.voltage => by_port,
			_ => by_system,
		});
	}
	None
}

/// Whether a battery can be reached by way of `far_id`, without going back through the converter.
fn battery_beyond<'a>(converter_id: &'a str, far_id: &'a str, search: &Search<'_, 'a>) -> bool {
	let view = search.view;
	let mut visited = BTreeSet::from([converter_id]);
	let mut queue = VecDeque::from([far_id]);
	while let Some(at) = queue.pop_front() {
		if !visited.insert(at) {
			continue;
		}
		let Some(node) = find_node(view, at) else { continue };
		if key_capabilities(node).is_battery {
			return true;
		}
		for wire in power_wires_at(search.netlist(), at) {
			if !carries_dc(search.ends(wire)) {
				continue;
			}
			let far = far_node_id(wire, at);
			if !visited.contains(far) {
				queue.push_back(far);
			}
		}
		if visited.len() > MOST_NODES_TO_A_BATTERY {
			return false;
		}
	}
	false
}

/// Which side a wire is on, judging by whether that side's battery, if it has one, is the system's. With a battery beyond,
/// the side nearer the system voltage is the input; with none, it's the output. These read as reversed, and answers depend on them.
fn side_by_system_voltage(input: f64, output: f64, system: f64, reaches_battery: bool) -> EffectiveVoltage {
	let nearer_input = (system - input).abs() <= (system - output).abs();
	if reaches_battery != nearer_input { EffectiveVoltage::dcdc_output(output) } else { EffectiveVoltage::dcdc_input(input) }
}

/// Which side of a DC-DC converter a positive port is on: `Some(true)` for output, `Some(false)` for input. Nothing unless
/// the converter's positives are marked for both sides.
pub(crate) fn dc_side_of_port(node: &DiagramNode, port: Option<&Port>) -> Option<bool> {
	if !is_dcdc(node) || key_capabilities(node).is_vsr || is_inverter(node) {
		return None;
	}
	let side_of = |port: &Port| match port.role {
		Some(PortRole::In) => Some(false),
		Some(PortRole::Out | PortRole::Load | PortRole::Bat) => Some(true),
		_ => None,
	};
	let port = port.filter(|port| has_port_type(port, "DC+"))?;
	let side = side_of(port)?;
	let sides: Vec<bool> = node.ports.iter().filter(|port| has_port_type(port, "DC+")).filter_map(side_of).collect();
	(sides.contains(&true) && sides.contains(&false)).then_some(side)
}

/// The first voltage-changing converter found going out from the wire along DC, unless a battery is found first.
fn voltage_at_nearest_converter<'a>(wire: &'a Wire, search: &Search<'_, 'a>) -> Option<EffectiveVoltage> {
	let view = search.view;
	let mut visited: BTreeSet<&str> = BTreeSet::new();
	let mut seen_wires = BTreeSet::from([wire.id.as_str()]);
	let mut queue = VecDeque::from([wire.source_node_id.as_str(), wire.target_node_id.as_str()]);
	let mut found = None;
	while let Some(at) = queue.pop_front() {
		if !visited.insert(at) {
			continue;
		}
		let Some(node) = find_node(view, at) else { continue };
		if key_capabilities(node).is_battery {
			return None;
		}
		if dcdc_changes_voltage(node) {
			if found.is_none()
				&& let (Some(input), Some(output)) = dcdc_volts(node)
				&& input != 0.0
				&& output != 0.0
			{
				let system = system_voltage(view);
				found = Some(side_by_system_voltage(input, output, if system != 0.0 { system } else { 12.0 }, false));
			}
			continue;
		}
		for next in power_wires_at(search.netlist(), at) {
			if !seen_wires.insert(&next.id) || !carries_dc(search.ends(next)) {
				continue;
			}
			let far = far_node_id(next, at);
			if !visited.contains(far) {
				queue.push_back(far);
			}
		}
		if visited.len() > MOST_NODES_TO_A_CONVERTER {
			break;
		}
	}
	found
}

/// The lower of `candidate` and any lower voltage set by a battery or DC-DC converter on the wire's ends: at a negative
/// terminal of a battery directly, and on a positive wire anywhere along the positive rail.
fn capped_by_positive_rail(candidate: EffectiveVoltage, wire: &Wire, search: &Search<'_, '_>) -> EffectiveVoltage {
	let view = search.view;
	let mut limits = VoltageLimits { view, banks: None, found: Vec::new() };
	for id in [&wire.source_node_id, &wire.target_node_id] {
		let Some(node) = find_node(view, id).filter(|node| key_capabilities(node).is_battery) else { continue };
		let is_negative = node.port(own_port_id(wire, id)).is_some_and(|port| has_port_type(port, "DC-") || (has_port_type(port, "GND") && !port.is_chassis_stud));
		if is_negative {
			limits.note(wire, node);
		}
	}
	if is_positive_wire(wire, view) {
		let mut queue: VecDeque<&str> = VecDeque::new();
		for id in [&wire.source_node_id, &wire.target_node_id] {
			if find_node(view, id).is_some_and(|node| limits.note(wire, node)) {
				queue.push_back(id);
			}
		}
		let mut visited: BTreeSet<&str> = BTreeSet::new();
		while let Some(at) = queue.pop_front() {
			if !visited.insert(at) {
				continue;
			}
			for next in power_wires_at(search.netlist(), at) {
				if next.id == wire.id || !is_positive_wire(next, view) {
					continue;
				}
				let far = far_node_id(next, at);
				if visited.contains(far) {
					continue;
				}
				if find_node(view, far).is_some_and(|node| limits.note(next, node)) {
					queue.push_back(far);
				}
			}
			if visited.len() > MOST_NODES_ALONG_THE_POSITIVE {
				break;
			}
		}
	}
	let mut found = limits.found.into_iter();
	let Some(mut lowest) = found.next() else { return candidate };
	for limit in found {
		if limit.voltage < lowest.voltage {
			lowest = limit;
		}
	}
	if lowest.voltage < candidate.voltage { lowest } else { candidate }
}

/// A wire whose own ports at both ends are DC+.
fn is_positive_wire(wire: &Wire, view: DiagramView<'_>) -> bool {
	let is_positive = |id: &str| find_node(view, id).and_then(|node| node.port(own_port_id(wire, id))).is_some_and(|port| has_port_type(port, "DC+"));
	is_positive(&wire.source_node_id) && is_positive(&wire.target_node_id)
}

struct VoltageLimits<'a> {
	view: DiagramView<'a>,
	/// Every battery's series string, worked out when first needed.
	banks: Option<Vec<Vec<&'a DiagramNode>>>,
	found: Vec<EffectiveVoltage>,
}

impl<'a> VoltageLimits<'a> {
	/// Adds what this node says about the voltage on a wire at it, and tells whether the search should go on past it. A
	/// battery, converter, charge controller or integrated power system stops the search, whether it set a limit or not.
	fn note(&mut self, wire: &Wire, node: &'a DiagramNode) -> bool {
		let capabilities = key_capabilities(node);
		if capabilities.is_battery {
			if let Some(limit) = self.battery_limit(node) {
				self.found.push(limit);
			}
			return false;
		}
		if !is_dcdc(node) && !is_charge_controller_like(node) && !capabilities.is_integrated_power_system {
			return true;
		}
		let (input, output) = dcdc_volts(node);
		match dc_side_of_port(node, node.port(own_port_id(wire, &node.id))) {
			Some(true) => self.found.extend(output.map(EffectiveVoltage::dcdc_output)),
			Some(false) => self.found.extend(input.map(EffectiveVoltage::dcdc_input)),
			None => {}
		}
		false
	}

	/// The voltage of the battery's series string, or its own if it isn't in one.
	fn battery_limit(&mut self, battery: &DiagramNode) -> Option<EffectiveVoltage> {
		let view = self.view;
		let banks = self.banks.get_or_insert_with(|| {
			let batteries: Vec<&DiagramNode> = view.nodes.iter().filter(|node| key_capabilities(node).is_battery).collect();
			series_strings(&batteries, view)
		});
		let voltage = match banks.iter().find(|bank| bank.iter().any(|member| member.id == battery.id)) {
			Some(bank) => bank.iter().fold(-0.0, |sum, member| sum + nominal_voltage(member).unwrap_or(0.0)),
			None => nominal_voltage(battery)?,
		};
		if !(voltage > 0.0) {
			return None;
		}
		let name = battery.data.label.as_deref().filter(|label| !label.is_empty()).unwrap_or("battery");
		Some(EffectiveVoltage::new(voltage, format!("Battery system: {}V ({name})", number_to_string(voltage))))
	}
}
