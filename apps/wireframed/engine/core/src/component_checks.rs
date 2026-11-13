//! What a node is and what its panel says: a diagram's voltages and battery capacity, and `NodeFacts`, which validation
//! rules and `describe_node` read.

use std::collections::VecDeque;

use serde::Serialize;

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::{ComponentProperty, DiagramNode, NodeData};
use crate::diagram_cache::{DiagramView, has_port_type, other_end, port_is, view_cache};
use crate::jsinterop::{parse_float, value_is_truthy, value_to_string};
use crate::property_registry::{base_id, concept_number, concept_text, is_fuse_rating, property_number, property_text};
use crate::pv_string_slots::pv_positions;
use crate::simulation::ratings::{
	charge_current, charger_output_rating, controller_rating, dcdc_changes_voltage, dcdc_volts, inverter_real_power, is_acdc_charger, is_charge_controller_like, is_dcdc, is_inverter, panel_vmp,
};
use crate::solar_strings::{self, panel_imp, panel_isc, panel_rated_power, panel_voc};
use crate::spec::{self, DistributorKind, FuseFamily, Instrument, Membership, Protects, component_spec};
use crate::tables::archetypes::{Archetype, archetype_for_component};
use crate::tables::property_registry::property_id;
use crate::vehicle_side::{is_vehicle_battery, vehicle_batteries};

/// What a diagram's DC system runs at when nothing says otherwise.
const DEFAULT_SYSTEM_VOLTAGE: f64 = 12.0;
/// What a diagram's AC side runs at when nothing says otherwise.
const DEFAULT_AC_VOLTAGE: f64 = 230.0;
/// The ratio of line voltage to phase voltage on a three-phase supply.
const SQRT_3: f64 = 1.7320508075688772;

/// The batteries that make up the house bank: all of them, less the vehicle's.
pub fn house_batteries(view: DiagramView<'_>) -> Vec<&DiagramNode> {
	let vehicle = vehicle_batteries(view);
	view.nodes.iter().filter(|node| key_capabilities(node).is_battery && !is_vehicle_battery(node, &vehicle)).collect()
}

/// The DC system's voltage: that of its highest series string, or failing any battery, the highest any component states.
/// Never below 12 V.
pub fn system_voltage(view: DiagramView<'_>) -> f64 {
	match view_cache::in_force(view) {
		Some(cache) => *cache.system_voltage.get_or_init(|| work_out_system_voltage(view)),
		None => work_out_system_voltage(view),
	}
}

fn work_out_system_voltage(view: DiagramView<'_>) -> f64 {
	let mut batteries = house_batteries(view);
	if batteries.is_empty() {
		batteries = view.nodes.iter().filter(|node| key_capabilities(node).is_battery).collect();
	}
	if batteries.is_empty() {
		return view.nodes.iter().filter_map(stated_voltage).fold(DEFAULT_SYSTEM_VOLTAGE, f64::max);
	}
	// Without wires there are no strings to find. This differs from the general case only for batteries sharing an id,
	// which are then each counted rather than resolving to the first.
	if view.wires.is_empty() {
		return batteries.into_iter().filter_map(nominal_voltage).fold(DEFAULT_SYSTEM_VOLTAGE, f64::max);
	}
	let string_voltage = |string: Vec<&DiagramNode>| string.into_iter().map(|battery| nominal_voltage(battery).unwrap_or(0.0)).sum::<f64>();
	series_strings(&batteries, view).into_iter().map(string_voltage).fold(DEFAULT_SYSTEM_VOLTAGE, f64::max)
}

/// The house bank's capacity: strings add, and a string only holds what its smallest battery does.
pub fn battery_bank_ah(view: DiagramView<'_>) -> Option<f64> {
	let batteries = house_batteries(view);
	if batteries.is_empty() {
		return None;
	}
	let string_ah = |string: Vec<&DiagramNode>| string.into_iter().filter_map(battery_capacity_ah).reduce(f64::min);
	let total: f64 = series_strings(&batteries, view).into_iter().filter_map(string_ah).sum();
	(total > 0.0).then_some(total)
}

/// Groups batteries into strings, following DC+ to DC- links between them. Every battery ends up in exactly one group.
pub fn series_strings<'a>(batteries: &[&'a DiagramNode], view: DiagramView<'a>) -> Vec<Vec<&'a DiagramNode>> {
	let mut seen: Vec<&str> = Vec::new();
	let mut strings = Vec::new();
	for battery in batteries {
		if seen.contains(&battery.id.as_str()) {
			continue;
		}
		let mut string = Vec::new();
		let mut queue = VecDeque::from([battery.id.as_str()]);
		while let Some(id) = queue.pop_front() {
			if seen.contains(&id) {
				continue;
			}
			seen.push(id);
			let Some(node) = view_cache::first_node(view.nodes, id).filter(|node| key_capabilities(node).is_battery) else { continue };
			string.push(node);
			for wire in view.wires {
				let Some(end) = other_end(wire, id) else { continue };
				if !batteries.iter().any(|battery| battery.id == end.node_id) || seen.contains(&end.node_id) {
					continue;
				}
				let Some(other) = view_cache::first_node(view.nodes, end.node_id) else { continue };
				let joins = |own: &str, theirs: &str| port_is(node, end.own_port_id, own) && port_is(other, end.port_id, theirs);
				if joins("DC+", "DC-") || joins("DC-", "DC+") {
					queue.push_back(end.node_id);
				}
			}
		}
		strings.push(string);
	}
	strings
}

/// A battery's voltage as a standard nominal figure. Its panel row wins, then its data, then 12 V. A figure that fits
/// no standard voltage gives nothing, rather than falling through to the next place to look.
pub fn nominal_voltage(battery: &DiagramNode) -> Option<f64> {
	let properties = &battery.data.properties;
	let voltage_id = property_id("SYSTEM_VOLTAGE");
	let row = properties.iter().find(|property| {
		let name = property.name.to_lowercase();
		property.id == voltage_id || name.contains("voltage") || name.contains("nominal")
	});
	if let Some(voltage) = row.and_then(property_number).filter(|voltage| *voltage > 0.0) {
		return standard_voltage(voltage);
	}
	match data_number(&battery.data, voltage_id) {
		Some(voltage) if voltage > 0.0 => standard_voltage(voltage),
		_ => Some(DEFAULT_SYSTEM_VOLTAGE),
	}
}

/// What a component's panel says the system's voltage is. A battery says its nominal voltage.
pub fn stated_voltage(node: &DiagramNode) -> Option<f64> {
	if key_capabilities(node).is_battery {
		return nominal_voltage(node);
	}
	let voltage_id = property_id("SYSTEM_VOLTAGE");
	let row = node.data.properties.iter().find(|property| {
		if property.id == voltage_id || property.id == "dc-voltage" {
			return true;
		}
		let name = property.name.to_lowercase();
		name.contains("system voltage") || name.contains("dc voltage") || (name.contains("voltage") && !name.contains("output") && !name.contains("input"))
	})?;
	property_number(row).filter(|voltage| *voltage > 0.0).and_then(standard_voltage)
}

/// The standard DC system voltage a figure belongs to, allowing for charged and resting values.
pub fn standard_voltage(voltage: f64) -> Option<f64> {
	match voltage {
		v if v > 60.0 => None,
		v if v >= 40.0 => Some(48.0),
		v if v >= 30.0 => Some(36.0),
		v if v >= 20.0 => Some(24.0),
		v if v >= 9.0 => Some(12.0),
		v if v >= 6.0 => Some(6.0),
		_ => None,
	}
}

/// A battery's capacity in amp hours. The panel comes first, then the older `capacity` and `ah` keys in its data.
fn battery_capacity_ah(battery: &DiagramNode) -> Option<f64> {
	if !key_capabilities(battery).is_battery {
		return None;
	}
	let is_positive = |ah: &f64| *ah > 0.0;
	concept_number(&battery.data.properties, "BATTERY_CAPACITY_AH", true, None)
		.filter(is_positive)
		.or_else(|| data_number(&battery.data, "capacity").filter(is_positive))
		.or_else(|| data_number(&battery.data, "ah").filter(is_positive))
}

/// `parseFloat(String(data[key] || ''))`, if finite.
pub fn data_number(data: &NodeData, key: &str) -> Option<f64> {
	let value = data.extra.get(key).filter(|value| value_is_truthy(value))?;
	Some(parse_float(&value_to_string(value))).filter(|number| number.is_finite())
}

/// A row's value as `parseFloat` reads it. Unlike `property_number` this can be infinite, which later checks let through.
fn row_number(property: &ComponentProperty) -> f64 {
	parse_float(&property_text(property))
}

/// The diagram's AC voltage. Inverters say first, then a shore inlet, then shore power generally, then AC batteries.
pub fn ac_voltage(view: DiagramView<'_>) -> f64 {
	inverter_ac_voltage(view)
		.or_else(|| shore_inlet_voltage(view))
		.or_else(|| shore_power_voltage(view))
		.or_else(|| ac_battery_voltage(view))
		.unwrap_or(DEFAULT_AC_VOLTAGE)
}

fn has_third_phase(node: &DiagramNode) -> bool {
	node.ports.iter().any(|port| has_port_type(port, "L3"))
}

/// On a three-phase supply, the lowest figure among `rows` that's above zero, as a phase voltage. Figures of 380 V and
/// up, or 200 to 210 V, are taken to be line voltages.
fn three_phase_voltage<'a>(rows: impl Iterator<Item = &'a ComponentProperty>) -> Option<f64> {
	let lowest = rows.map(row_number).filter(|voltage| *voltage > 0.0).reduce(f64::min)?;
	Some(if lowest >= 380.0 || (200.0..=210.0).contains(&lowest) { lowest / SQRT_3 } else { lowest })
}

fn is_ac_output_row(property: &ComponentProperty) -> bool {
	let name = property.name.to_lowercase();
	name.contains("ac voltage")
		|| name.contains("output voltage")
		|| property.id == "ac-voltage"
		|| property.id == property_id("AC_OUTPUT_VOLTAGE")
		|| property.id == property_id("AC_OUTPUT_VOLTAGE_MIN")
}

fn inverter_ac_voltage(view: DiagramView<'_>) -> Option<f64> {
	for node in view.nodes {
		let is_inverter = key_capabilities(node).is_inverter || node.data.category.as_deref() == Some("inverters");
		if !is_inverter {
			continue;
		}
		let properties = &node.data.properties;
		if has_third_phase(node)
			&& let Some(voltage) = three_phase_voltage(properties.iter().filter(|property| is_ac_output_row(property) || base_id(&property.id) == property_id("AC_OUTPUT_VOLTAGE_MAX")))
		{
			return Some(voltage);
		}
		if let Some(voltage) = properties.iter().find(|property| is_ac_output_row(property)).map(row_number).filter(|voltage| !voltage.is_nan()) {
			return Some(voltage);
		}
		let component_id = node.data.component_id.as_deref().unwrap_or("");
		if component_id.contains("120v") || component_id.contains("110v") {
			return Some(120.0);
		}
	}
	None
}

fn shore_inlet_voltage(view: DiagramView<'_>) -> Option<f64> {
	view.nodes.iter().filter(|node| node.data.component_id.as_deref() == Some("shore-power-inlet")).find_map(|node| {
		let row = node.data.properties.iter().find(|property| property.name.to_lowercase().contains("voltage") || property.id == "voltage")?;
		Some(row_number(row)).filter(|voltage| !voltage.is_nan())
	})
}

fn shore_power_voltage(view: DiagramView<'_>) -> Option<f64> {
	const SINGLE_FIGURES: [&str; 4] = ["AC_INPUT_VOLTAGE", "AC_OUTPUT_VOLTAGE", "AC_INPUT_VOLTAGE_MIN", "AC_OUTPUT_VOLTAGE_MIN"];
	const RANGE_TOPS: [&str; 2] = ["AC_INPUT_VOLTAGE_MAX", "AC_OUTPUT_VOLTAGE_MAX"];
	let is_any = |property: &ComponentProperty, names: &[&str]| names.iter().any(|name| base_id(&property.id) == property_id(name));
	for node in view.nodes.iter().filter(|node| key_capabilities(node).is_shore_power) {
		let properties = &node.data.properties;
		if has_third_phase(node)
			&& let Some(voltage) = three_phase_voltage(properties.iter().filter(|property| is_any(property, &SINGLE_FIGURES) || is_any(property, &RANGE_TOPS)))
		{
			return Some(voltage);
		}
		if let Some(voltage) = properties.iter().find(|property| is_any(property, &SINGLE_FIGURES)).map(row_number).filter(|voltage| *voltage > 0.0) {
			return Some(voltage);
		}
	}
	None
}

/// The lowest AC output any battery states, for batteries with a built-in inverter.
fn ac_battery_voltage(view: DiagramView<'_>) -> Option<f64> {
	let is_ac_output = |property: &&ComponentProperty| base_id(&property.id) == property_id("AC_OUTPUT_VOLTAGE") || base_id(&property.id) == property_id("AC_OUTPUT_VOLTAGE_MIN");
	view.nodes.iter()
		.filter(|node| node_capabilities(node).is_battery)
		.flat_map(|node| node.data.properties.iter().filter(is_ac_output))
		.map(row_number)
		.filter(|voltage| *voltage > 0.0)
		.reduce(f64::min)
}

/// What a node is and what it states, as `describe_node` reports it. Rules read the same facts. Field order is the JSON's.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeFacts {
	pub is_battery: bool,
	pub is_leisure_battery: bool,
	pub is_starter_battery: bool,
	pub is_busbar: bool,
	pub is_negative_busbar: bool,
	pub is_distribution_point: bool,
	pub is_fused_busbar: bool,
	pub is_lynx_distributor: bool,
	pub is_lynx_power_in: bool,
	#[serde(rename = "isPVCombiner")]
	pub is_pv_combiner: bool,
	pub is_fuse_box: bool,
	pub is_consumer_unit: bool,
	pub is_shunt: bool,
	#[serde(rename = "isCerboGX")]
	pub is_cerbo_gx: bool,
	#[serde(rename = "isExternalBMS")]
	pub is_external_bms: bool,
	pub fuse_family: Option<&'static str>,
	pub is_single_slot_fuse_holder: bool,
	pub is_fuse_holder_block: bool,
	pub is_auto_sizable_fuse: bool,
	pub is_distributor_component: bool,
	pub slot_capacity: Option<u32>,
	pub distributor_kind: Option<&'static str>,
	pub slot_protects: Option<&'static str>,
	pub is_source_side_distributor: bool,
	pub bonds_neutral_internally: Option<bool>,
	pub is_isolation_switch: bool,
	pub is_double_pole_isolator: bool,
	pub is_protection_device: bool,
	#[serde(rename = "isACProtectionDevice")]
	pub is_ac_protection_device: bool,
	#[serde(rename = "isDCFuseOrBreaker")]
	pub is_dc_fuse_or_breaker: bool,
	pub is_inline_fuse: bool,
	#[serde(rename = "isInlineMC4Fuse")]
	pub is_inline_mc4_fuse: bool,
	#[serde(rename = "isHighCurrentDCDevice")]
	pub is_high_current_dc_device: bool,
	pub is_solar_panel: bool,
	pub is_charge_controller: bool,
	pub is_wind_charge_controller: bool,
	pub is_hydro_converter: bool,
	pub is_wind_turbine: bool,
	pub is_hydro_generator: bool,
	#[serde(rename = "isDCDCCharger")]
	pub is_dcdc_charger: bool,
	#[serde(rename = "isACDCCharger")]
	pub is_acdc_charger: bool,
	pub is_any_charger: bool,
	#[serde(rename = "isDCDCVoltageConverter")]
	pub is_dcdc_voltage_converter: bool,
	pub is_inverter: bool,
	pub is_inverter_charger: bool,
	pub is_chassis_ground: bool,
	#[serde(rename = "isDCLoad")]
	pub is_dc_load: bool,
	pub is_changeover: bool,
	pub is_selector_switch: bool,
	#[serde(rename = "isACSourceSelector")]
	pub is_ac_source_selector: bool,
	pub is_battery_selector_switch: bool,
	#[serde(rename = "isACSourceSelection")]
	pub is_ac_source_selection: bool,
	pub is_shore_power_inlet: bool,
	pub is_alternator: bool,
	pub is_alternator_regulator: bool,
	#[serde(rename = "isDCGenerator")]
	pub is_dc_generator: bool,
	pub is_marine_engine: bool,
	pub is_electric_propulsion: bool,
	pub is_integrated_power_system: bool,
	#[serde(rename = "isVSR")]
	pub is_vsr: bool,
	#[serde(rename = "isVSROrDCDC")]
	pub is_vsr_or_dcdc: bool,
	pub battery_needs_external_bms: bool,
	pub battery_voltage: Option<f64>,
	pub battery_ah: Option<f64>,
	pub battery_chemistry: Option<String>,
	pub battery_max_charge_current: Option<f64>,
	pub battery_max_discharge_current: Option<f64>,
	pub charger_current: Option<f64>,
	pub charger_output_current: Option<f64>,
	pub controller_max_current: Option<f64>,
	#[serde(rename = "controllerMaxPV")]
	pub controller_max_pv: Option<f64>,
	pub device_voltage: Option<f64>,
	pub fuse_rating: Option<f64>,
	pub inverter_wattage: Option<f64>,
	pub panel_voc: Option<f64>,
	pub panel_vmp: Option<f64>,
	pub panel_imp: Option<f64>,
	pub panel_isc: Option<f64>,
	pub panel_wattage: Option<f64>,
	pub panel_voc_or_estimate: Option<f64>,
	pub panel_vmp_or_estimate: Option<f64>,
	pub panel_max_series_fuse: Option<f64>,
	pub panel_type: Option<String>,
}

/// Everything there is to say about a node. Some of it goes by the component id alone and some by `component_key`, which
/// falls back to the node's type: only nodes without a component id can tell the two apart.
pub fn node_facts(node: &DiagramNode) -> NodeFacts {
	let key = node.component_key();
	let capabilities = key_capabilities(node);
	let key_spec = component_spec(key);
	let id_spec = component_spec(component_id(node));
	let distributor = id_spec.distributor;

	let is_battery = capabilities.is_battery;
	let is_leisure = is_leisure_battery(node);
	let is_charge_controller = is_charge_controller_like(node, &capabilities);
	let is_dcdc_charger = is_dcdc(node);
	let is_acdc = is_acdc_charger(node, &capabilities);
	let archetype = archetype_for_component(key);
	let is_ac_source_selector = archetype == Some(Archetype::AcSourceSelector);
	let is_holder_block = distributor.is_some_and(|distributor| distributor.kind == DistributorKind::FuseBox) || node_capabilities(node).is_fuse_box;
	let auto_sized = id_spec.protection.and_then(|protection| protection.auto_size) == Some(true);

	NodeFacts {
		is_battery,
		is_leisure_battery: is_leisure,
		is_starter_battery: capabilities.is_starter_battery,
		is_busbar: capabilities.is_busbar,
		is_negative_busbar: is_negative_busbar(node),
		is_distribution_point: capabilities.is_busbar || capabilities.is_lynx_distributor,
		is_fused_busbar: matches!(key, "fused-busbar-pos" | "fused-busbar-pos-neg") || capabilities.is_fused_busbar,
		is_lynx_distributor: capabilities.is_lynx_distributor,
		is_lynx_power_in: capabilities.is_lynx_power_in,
		is_pv_combiner: capabilities.is_pv_combiner,
		is_fuse_box: capabilities.is_fuse_box,
		is_consumer_unit: is_consumer_unit(node),
		is_shunt: capabilities.is_shunt || key.contains("shunt"),
		is_cerbo_gx: key_spec.instrument == Some(Instrument::Gx),
		is_external_bms: key_spec.instrument == Some(Instrument::Bms),
		fuse_family: key_spec.family.map(FuseFamily::name),
		is_single_slot_fuse_holder: distributor.is_some_and(|distributor| distributor.protects == Protects::BatteryTerminal && distributor.slots == Some(1)),
		is_fuse_holder_block: is_holder_block,
		is_auto_sizable_fuse: !component_id(node).is_empty() && !is_holder_block && auto_sized,
		is_distributor_component: distributor.is_some(),
		slot_capacity: distributor.is_some().then(|| slot_capacity(node)),
		distributor_kind: distributor.map(|distributor| distributor_kind_name(distributor.kind)),
		slot_protects: distributor.map(|distributor| protects_name(distributor.protects)),
		is_source_side_distributor: distributor.is_some_and(|distributor| distributor.source_side),
		bonds_neutral_internally: spec::ac_bonds_neutral(component_id(node), node.data.model.as_deref().filter(|model| !model.is_empty())),
		is_isolation_switch: capabilities.is_isolation_switch,
		is_double_pole_isolator: key_spec.poles == Some(2),
		is_protection_device: key_spec.memberships.contains(&Membership::ProtectionDevice),
		is_ac_protection_device: capabilities.is_ac_protection,
		is_dc_fuse_or_breaker: capabilities.is_dc_fuse_or_breaker,
		is_inline_fuse: capabilities.is_inline_fuse,
		is_inline_mc4_fuse: key_spec.family == Some(FuseFamily::Mc4) && key_spec.distributor.is_none(),
		is_high_current_dc_device: key_spec.memberships.contains(&Membership::HighCurrentDcDevice),
		is_solar_panel: capabilities.is_solar_panel,
		is_charge_controller,
		is_wind_charge_controller: capabilities.is_wind_charge_controller,
		is_hydro_converter: capabilities.is_hydro_converter,
		is_wind_turbine: capabilities.is_wind_turbine,
		is_hydro_generator: capabilities.is_hydro_generator,
		is_dcdc_charger,
		is_acdc_charger: is_acdc,
		is_any_charger: is_charge_controller || is_dcdc_charger || is_acdc,
		is_dcdc_voltage_converter: dcdc_changes_voltage(node),
		is_inverter: is_inverter(node),
		is_inverter_charger: capabilities.is_inverter_charger,
		is_chassis_ground: capabilities.is_chassis_ground,
		is_dc_load: capabilities.is_dc_load,
		is_changeover: capabilities.is_ats,
		is_selector_switch: capabilities.is_selector_switch,
		is_ac_source_selector,
		is_battery_selector_switch: archetype == Some(Archetype::BatterySelectorSwitch),
		is_ac_source_selection: capabilities.is_ats || is_ac_source_selector,
		is_shore_power_inlet: capabilities.is_shore_power,
		is_alternator: capabilities.is_alternator,
		is_alternator_regulator: capabilities.is_alternator_regulator,
		is_dc_generator: capabilities.is_dc_generator,
		is_marine_engine: capabilities.is_marine_engine,
		is_electric_propulsion: capabilities.is_electric_propulsion,
		is_integrated_power_system: capabilities.is_integrated_power_system,
		is_vsr: capabilities.is_vsr,
		is_vsr_or_dcdc: capabilities.is_dcdc_charger || capabilities.is_vsr,
		battery_needs_external_bms: battery_needs_external_bms(node),
		battery_voltage: nominal_voltage(node),
		battery_ah: battery_capacity_ah(node),
		battery_chemistry: battery_chemistry(node),
		battery_max_charge_current: battery_limit(node, "BATTERY_MAX_CHARGE"),
		battery_max_discharge_current: battery_limit(node, "BATTERY_MAX_DISCHARGE"),
		charger_current: charger_output_rating(node),
		charger_output_current: charge_current(node),
		controller_max_current: controller_rating(node),
		controller_max_pv: controller_max_pv(node),
		device_voltage: device_voltage(node),
		fuse_rating: fuse_rating(node),
		inverter_wattage: inverter_real_power(node),
		panel_voc: panel_voc(node),
		panel_vmp: solar_strings::panel_vmp(node),
		panel_imp: panel_imp(node),
		panel_isc: panel_isc(node),
		panel_wattage: panel_rated_power(node),
		panel_voc_or_estimate: panel_voc_or_estimate(node),
		panel_vmp_or_estimate: panel_vmp(node),
		panel_max_series_fuse: panel_max_series_fuse(node),
		panel_type: panel_type(node),
	}
}

/// The node's own component id, without `component_key`'s fallback to its type.
fn component_id(node: &DiagramNode) -> &str {
	node.data.component_id.as_deref().unwrap_or("")
}

/// A start battery is never a leisure battery, whatever its category says.
pub fn is_leisure_battery(node: &DiagramNode) -> bool {
	node.component_key() != "start-battery" && (key_capabilities(node).is_leisure_battery || node.data.category.as_deref() == Some("batteries"))
}

pub fn is_consumer_unit(node: &DiagramNode) -> bool {
	component_spec(node.component_key()).memberships.contains(&Membership::ConsumerUnit)
}

/// One of the known negative busbars, or any busbar labelled as negative.
fn is_negative_busbar(node: &DiagramNode) -> bool {
	matches!(node.component_key(), "negative-busbar" | "blue-sea-2300-neg" | "pv-negative-busbar")
		|| (key_capabilities(node).is_busbar && node.data.label.as_deref().is_some_and(|label| label.to_lowercase().contains("negative")))
}

fn distributor_kind_name(kind: DistributorKind) -> &'static str {
	match kind {
		DistributorKind::FuseBox => "fuse-box",
		DistributorKind::FusedBusbar => "fused-busbar",
		DistributorKind::LynxDistributor => "lynx-distributor",
		DistributorKind::PowerIn => "power-in",
	}
}

fn protects_name(protects: Protects) -> &'static str {
	match protects {
		Protects::Ways => "ways",
		Protects::AnyBranch => "any-branch",
		Protects::BatteryTerminal => "battery-terminal",
		Protects::Feed => "feed",
		Protects::PvStrings => "pv-strings",
	}
}

/// How many fuses a distributor takes. A string combiner has a slot per string input, and a fuse box or fused busbar that
/// doesn't fix its slots has as many as it says.
pub fn slot_capacity(node: &DiagramNode) -> u32 {
	const UNSTATED_SLOTS: u32 = 12;
	const MOST_WAYS: u32 = 32;
	const OTHER_DISTRIBUTOR_SLOTS: u32 = 4;

	let stated_slots = |concept: &str| concept_number(&node.data.properties, concept, true, None).filter(|slots| *slots > 0.0).map_or(UNSTATED_SLOTS, |slots| slots.floor() as u32);
	let Some(distributor) = component_spec(component_id(node)).distributor else { return OTHER_DISTRIBUTOR_SLOTS };
	if distributor.protects == Protects::PvStrings {
		return pv_positions(node).len() as u32;
	}
	if let Some(slots) = distributor.slots {
		return slots;
	}
	match distributor.kind {
		DistributorKind::FuseBox => {
			if let Some(blades) = node.data.blade_count.filter(|blades| *blades > 0.0) {
				return (blades as u32).min(MOST_WAYS);
			}
			distributor.default_slots.unwrap_or_else(|| stated_slots("DISTRIBUTOR_FUSE_COUNT"))
		}
		DistributorKind::FusedBusbar => stated_slots("DISTRIBUTOR_MAX_FUSES"),
		DistributorKind::LynxDistributor | DistributorKind::PowerIn => OTHER_DISTRIBUTOR_SLOTS,
	}
}

/// A battery's charge or discharge limit, from its panel.
fn battery_limit(node: &DiagramNode, concept: &str) -> Option<f64> {
	if !key_capabilities(node).is_battery {
		return None;
	}
	concept_number(&node.data.properties, concept, false, None).filter(|amps| *amps > 0.0)
}

/// `String(data[key])`, if `data[key]` is truthy.
fn data_text(node: &DiagramNode, key: &str) -> Option<String> {
	node.data.extra.get(key).filter(|value| value_is_truthy(value)).map(value_to_string)
}

/// Whether a battery's panel says it has no BMS of its own.
fn battery_needs_external_bms(node: &DiagramNode) -> bool {
	if !is_leisure_battery(node) && !key_capabilities(node).is_battery {
		return false;
	}
	let integrated_bms = property_id("INTEGRATED_BMS");
	let row = node.data.properties.iter().find(|property| base_id(&property.id) == integrated_bms || property.name.to_lowercase() == "integrated bms");
	let text = row.map(property_text).or_else(|| data_text(node, integrated_bms));
	text.is_some_and(|text| says_no(&text))
}

/// `/^\s*no\b/i`.
pub fn says_no(text: &str) -> bool {
	let mut chars = text.trim_start().chars();
	let is_letter = |found: Option<char>, wanted: char| found.is_some_and(|found| found.eq_ignore_ascii_case(&wanted));
	is_letter(chars.next(), 'n') && is_letter(chars.next(), 'o') && !chars.next().is_some_and(|next| next.is_alphanumeric() || next == '_')
}

/// What a battery is made of: its panel, then its data, then what its component's id suggests.
fn battery_chemistry(node: &DiagramNode) -> Option<String> {
	if !is_leisure_battery(node) && !key_capabilities(node).is_battery {
		return None;
	}
	let chemistry = property_id("CHEMISTRY");
	let row = node.data.properties.iter().find(|property| property.name.to_lowercase() == chemistry || property.id == chemistry);
	if let Some(text) = row.map(property_text).or_else(|| data_text(node, "chemistry")) {
		return Some(text);
	}
	let key = node.component_key();
	let by_id = if key == "start-battery" {
		"Lead-acid"
	} else if key.contains("lithium") {
		"LiFePO4"
	} else if key == "agm-battery" || key.contains("-agm-") {
		"AGM"
	} else if key == "gel-battery" || key.contains("-gel-") {
		"Gel"
	} else if key == "flooded-battery" {
		"Flooded lead-acid"
	} else {
		return None;
	};
	Some(by_id.to_string())
}

/// The most PV voltage a solar charger takes.
fn controller_max_pv(node: &DiagramNode) -> Option<f64> {
	if !is_charge_controller_like(node, &key_capabilities(node)) {
		return None;
	}
	let is_positive = |volts: &f64| *volts > 0.0;
	concept_number(&node.data.properties, "MPPT_MAX_VOC", true, None)
		.filter(is_positive)
		.or_else(|| data_number(&node.data, "maxPvVoltage").filter(is_positive))
		.or_else(|| data_number(&node.data, "max-pv-voltage").filter(is_positive))
}

/// The DC voltage a device runs at, as a standard figure. A figure that fits no standard voltage gives nothing, rather than
/// falling through to the next place to look.
pub(crate) fn device_voltage(node: &DiagramNode) -> Option<f64> {
	let capabilities = key_capabilities(node);
	if capabilities.is_battery {
		return nominal_voltage(node);
	}
	if let (_, Some(output)) = dcdc_volts(node) {
		return Some(output);
	}
	if is_inverter(node) || capabilities.is_electric_propulsion { dc_side_voltage(node) } else { stated_system_voltage(node) }
}

/// The first row matching by lower-case id, as given, or by lower-case name, or failing that by the lower-case id alone.
fn voltage_row<'a>(node: &'a DiagramNode, ids: &[&str], names: impl Fn(&str) -> bool, range_ids: &[&str]) -> Option<&'a ComponentProperty> {
	let properties = &node.data.properties;
	properties
		.iter()
		.find(|property| ids.contains(&property.id.to_lowercase().as_str()) || names(&property.name.to_lowercase()))
		.or_else(|| properties.iter().find(|property| range_ids.contains(&property.id.to_lowercase().as_str())))
}

/// What an inverter or an electric drive runs from.
fn dc_side_voltage(node: &DiagramNode) -> Option<f64> {
	let (dc_input, dc_input_min) = (property_id("DC_INPUT_VOLTAGE"), property_id("DC_INPUT_VOLTAGE_MIN"));
	let names = |name: &str| name.contains("input voltage") || name.contains("dc voltage") || name.contains("battery voltage");
	let row = voltage_row(node, &[dc_input, "dc-voltage", property_id("SYSTEM_VOLTAGE")], names, &[dc_input_min, property_id("SYSTEM_VOLTAGE_MIN")]);
	if let Some(volts) = row.and_then(property_number).filter(|volts| *volts > 0.0) {
		return standard_voltage(volts);
	}
	let is_positive = |volts: &f64| *volts > 0.0;
	data_number(&node.data, dc_input)
		.or_else(|| data_number(&node.data, dc_input_min))
		.filter(is_positive)
		.or_else(|| data_number(&node.data, "dc-voltage").filter(is_positive))
		.and_then(standard_voltage)
}

/// What anything else says it runs at. A row named just "voltage" doesn't count on a DC-DC charger.
fn stated_system_voltage(node: &DiagramNode) -> Option<f64> {
	let (system, system_min) = (property_id("SYSTEM_VOLTAGE"), property_id("SYSTEM_VOLTAGE_MIN"));
	let (dc_output, dc_output_min) = (property_id("DC_OUTPUT_VOLTAGE"), property_id("DC_OUTPUT_VOLTAGE_MIN"));
	let (ac_output, ac_output_min) = (property_id("AC_OUTPUT_VOLTAGE"), property_id("AC_OUTPUT_VOLTAGE_MIN"));
	let is_dcdc_charger = is_dcdc(node);
	let names = |name: &str| {
		name.contains("system voltage") || name.contains("dc voltage") || name.contains("battery voltage") || name.contains("output voltage") || (name == "voltage" && !is_dcdc_charger)
	};
	let row = voltage_row(node, &[system, "dc-voltage", "voltage", dc_output, ac_output], names, &[dc_output_min, ac_output_min, system_min]);
	if let Some(volts) = row.and_then(property_number).filter(|volts| *volts > 0.0) {
		return standard_voltage(volts);
	}
	[(system, system_min), (dc_output, dc_output_min), (ac_output, ac_output_min)]
		.into_iter()
		.find_map(|(figure, range_low)| data_number(&node.data, figure).or_else(|| data_number(&node.data, range_low)).filter(|volts| *volts > 0.0))
		.and_then(standard_voltage)
}

/// A protection device's rating: its panel, then its `rating`. A consumer unit, RCD or AC isolator has none of its own.
fn fuse_rating(node: &DiagramNode) -> Option<f64> {
	let is_protection = component_spec(node.component_key()).memberships.contains(&Membership::ProtectionDevice) || key_capabilities(node).is_ac_protection;
	if !is_protection || matches!(node.component_key(), "rcd" | "consumer-unit" | "ac-isolation-switch") {
		return None;
	}
	if let Some(rating) = node.data.properties.iter().find(|property| is_fuse_rating(property)).and_then(property_number) {
		return Some(rating);
	}
	Some(parse_float(&value_to_string(node.data.rating.as_ref()?))).filter(|rating| rating.is_finite())
}

/// A panel's open-circuit voltage: stated, or from its maximum power voltage, or typical of a panel of its wattage.
fn panel_voc_or_estimate(node: &DiagramNode) -> Option<f64> {
	panel_voc(node).or_else(|| {
		if !key_capabilities(node).is_solar_panel {
			return None;
		}
		if let Some(vmp) = solar_strings::panel_vmp(node) {
			return Some(vmp / 0.82);
		}
		Some(match panel_rated_power(node)? {
			watts if watts <= 200.0 => 22.5,
			watts if watts <= 330.0 => 38.0,
			watts if watts <= 500.0 => 41.0,
			_ => 50.0,
		})
	})
}

fn panel_max_series_fuse(node: &DiagramNode) -> Option<f64> {
	if !key_capabilities(node).is_solar_panel {
		return None;
	}
	concept_number(&node.data.properties, "FUSE_MAX_SERIES", true, None).filter(|amps| *amps > 0.0)
}

/// A panel's construction: what its component's id says, or its panel row, normalised where it can be.
fn panel_type(node: &DiagramNode) -> Option<String> {
	if !key_capabilities(node).is_solar_panel {
		return None;
	}
	let normalised = |text: &str, mono: &str, poly: &str, flexible: &str| {
		if text.contains(mono) {
			Some("mono")
		} else if text.contains(poly) {
			Some("poly")
		} else if text.contains(flexible) {
			Some("flexible")
		} else {
			None
		}
	};
	if let Some(by_id) = normalised(node.component_key(), "mono", "poly", "flexible") {
		return Some(by_id.to_string());
	}
	let text = concept_text(&node.data.properties, "PANEL_TYPE", true)?;
	match normalised(&text.to_lowercase(), "mono", "poly", "flex") {
		Some(by_row) => Some(by_row.to_string()),
		None => Some(text),
	}
}
