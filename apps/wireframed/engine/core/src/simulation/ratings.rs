//! How much current a part is rated for and what voltage it works at, read from its panel. Most of these search rows by
//! id or by name, and take the first that matches. Rows matched by name go by the name in lower case.

use crate::capabilities::{Capabilities, key_capabilities};
use crate::component_checks::{self, standard_voltage};
use crate::diagram::{ComponentProperty, DiagramNode};
use crate::diagram_cache::has_port_type;
use crate::jsinterop::{parse_float, value_is_truthy, value_to_number, value_to_string};
use crate::property_registry::{base_id, concept_number, property_number, property_text};
use crate::property_values::extract_leading_number;
use crate::simulation::sim_node::{LoweringContext, is_wired};
use crate::tables::capabilities::for_component;
use crate::tables::property_registry::PROPERTY_IDS;

/// The ratio of line voltage to phase voltage on a three-phase supply.
const SQRT_3: f64 = 1.7320508075688772;

/// The id of the property known by this constant name.
pub fn property_id(name: &str) -> &'static str {
	let at = PROPERTY_IDS.binary_search_by(|(candidate, _)| (*candidate).cmp(name)).expect("known property constant");
	PROPERTY_IDS[at].1
}

/// JS `Math.round`, saturated into a `u32`.
pub fn js_round_to_u32(value: f64) -> u32 {
	(value + 0.5f64.copysign(value)).trunc() as u32
}

/// JS `Math.round`: halves go up, not away from zero.
fn js_round(value: f64) -> f64 {
	if !value.is_finite() {
		return value;
	}
	let rounded = value.round();
	if value - rounded == 0.5 { rounded + 1.0 } else { rounded }
}

/// A number stored directly on the node's data, read the way JS would: falsy is absent, anything else goes through text.
pub(crate) fn extra_number(node: &DiagramNode, key: &str) -> Option<f64> {
	let value = node.data.extra.get(key).filter(|value| value_is_truthy(value))?;
	Some(parse_float(&value_to_string(value))).filter(|number| number.is_finite())
}

pub(crate) fn positive(number: Option<f64>) -> Option<f64> {
	number.filter(|number| *number > 0.0)
}

pub(crate) fn positive_finite(number: Option<f64>) -> Option<f64> {
	number.filter(|number| number.is_finite() && *number > 0.0)
}

pub(crate) fn name_of(property: &ComponentProperty) -> String {
	property.name.to_lowercase()
}

pub(crate) fn first_row<'n>(node: &'n DiagramNode, matches: impl Fn(&ComponentProperty, &str) -> bool) -> Option<&'n ComponentProperty> {
	node.data.properties.iter().find(|property| matches(property, &name_of(property)))
}

/// A row's text as `parseFloat` reads it, which can be infinite.
fn row_float(property: &ComponentProperty) -> f64 {
	parse_float(&property_text(property))
}

/// The number a row's text starts with, in whole units.
pub(crate) fn leading_whole_number(property: &ComponentProperty) -> Option<f64> {
	extract_leading_number(&property_text(property)).map(js_round)
}

/// The panel row with this id's base, positive, or the node's own field under the same name.
pub fn positive_property_or_extra(node: &DiagramNode, id: &str) -> Option<f64> {
	let row = node.data.properties.iter().find(|property| base_id(&property.id) == id);
	positive(row.and_then(property_number)).or_else(|| positive(extra_number(node, id)))
}

pub fn panel_reading(node: &DiagramNode, concept: &str, field: &str) -> Option<f64> {
	if !key_capabilities(node).is_solar_panel {
		return None;
	}
	positive(concept_number(&node.data.properties, concept, true, None)).or_else(|| positive(extra_number(node, field)))
}

/// A panel's maximum power voltage: stated, or from its open-circuit voltage, or typical of a panel of its wattage.
pub fn panel_vmp(node: &DiagramNode) -> Option<f64> {
	panel_reading(node, "PANEL_VMP", "vmp").or_else(|| {
		if !key_capabilities(node).is_solar_panel {
			return None;
		}
		if let Some(voc) = panel_reading(node, "PANEL_VOC", "voc") {
			return Some(voc * 0.82);
		}
		let watts = positive(concept_number(&node.data.properties, "PANEL_RATED_POWER", true, None)).or_else(|| positive(extra_number(node, property_id("RATED_POWER")))).or_else(|| positive(extra_number(node, "wattage")))?;
		Some(match watts {
			watts if watts <= 200.0 => 18.5,
			watts if watts <= 330.0 => 31.0,
			watts if watts <= 500.0 => 34.0,
			_ => 42.0,
		})
	})
}

/// A solar charger of some kind.
pub fn is_charge_controller_like(node: &DiagramNode, capabilities: &Capabilities) -> bool {
	let key = node.component_key();
	capabilities.is_charge_controller || (node.data.category.as_deref() == Some("solar") && key.contains("mppt"))
}

pub fn is_acdc_charger(node: &DiagramNode, capabilities: &Capabilities) -> bool {
	let key = node.component_key();
	let known = !key.is_empty() && (crate::tables::archetypes::archetype_for_component(key).is_some() || for_component(key).is_some());
	capabilities.is_acdc_charger || (!known && node.data.category.as_deref() == Some("acdc-chargers"))
}

pub fn is_dcdc(node: &DiagramNode) -> bool {
	key_capabilities(node).is_dcdc_charger || node.data.category.as_deref() == Some("dcdc-chargers")
}

pub fn is_inverter(node: &DiagramNode) -> bool {
	key_capabilities(node).is_inverter || node.data.category.as_deref() == Some("inverters")
}

/// What a generating source or a DC load draws or gives, when the panel says so.
pub fn generator_rating(node: &DiagramNode, context: &LoweringContext) -> Option<f64> {
	let capabilities = crate::capabilities::node_capabilities(node);
	let current = if capabilities.is_fuse_box && capabilities.is_acdc_charger {
		concept_number(&node.data.properties, "DEVICE_RATED_CURRENT", false, None).filter(|amps| amps.is_finite())
	} else {
		stated_current(node, context.system_volts)
	};
	positive_finite(current)
}

/// The current a panel states or implies. A part that says nothing has none here: sizing assumes a figure for it, but the
/// simulation doesn't count on one.
fn stated_current(node: &DiagramNode, system_volts: f64) -> Option<f64> {
	let capabilities = key_capabilities(node);
	if capabilities.has_dc_control_supply {
		return control_supply_current(node, system_volts);
	}
	if is_inverter(node)
		&& let Some(amps) = inverter_input_current(node, system_volts)
	{
		return Some(amps);
	}

	let rated_current = property_id("RATED_CURRENT");
	let current_row = first_row(node, |property, name| property.id == rated_current || name.contains("rated current") || name.contains("output current") || name.contains("charge current") || name.contains("max current"));
	if let Some(amps) = current_row.and_then(property_number) {
		return Some(amps);
	}
	if let Some(amps) = ["ampRating", "ratedAmp"].into_iter().find_map(|key| rated_field(node, key)) {
		return Some(amps);
	}

	let is_controller = is_charge_controller_like(node, &capabilities);
	let is_ac_charger = is_acdc_charger(node, &capabilities);
	let dcdc = is_dcdc(node);
	if capabilities.is_dc_load || is_controller || is_ac_charger || dcdc || capabilities.is_dc_generator || node.data.category.as_deref() == Some("dc-outlets-switches") {
		let field = node.data.extra.get(rated_current).map(value_to_number);
		if let Some(amps) = positive_finite(field) {
			return Some(amps);
		}
	}
	if capabilities.is_electric_propulsion
		&& let Some(watts) = positive(concept_number(&node.data.properties, "PROPULSION_INPUT_POWER", false, None))
	{
		return Some((watts / positive(dc_input_volts(node)).unwrap_or(system_volts)).ceil());
	}

	if !node.data.properties.is_empty() {
		let power_row = first_row(node, |property, name| (property.id == "wattage" || name.contains("wattage") || name.contains("power") || name == "watts") && !is_control_power(property));
		if let Some(watts) = positive(power_row.and_then(property_number)) {
			let voltage = first_row(node, |_, name| name.contains("voltage")).and_then(property_number).filter(|volts| *volts != 0.0);
			return Some((watts / voltage.unwrap_or(system_volts)).ceil());
		}
		if dcdc {
			let output = first_row(node, |property, name| name.contains("output") && !is_count_row(property));
			return output.and_then(leading_whole_number);
		}
	}
	if dcdc {
		return None;
	}
	if is_controller {
		let output = first_row(node, |property, name| (name.contains("output") || name.contains("charge")) && !is_count_row(property));
		return output.and_then(leading_whole_number);
	}
	if is_ac_charger {
		return None;
	}
	if capabilities.is_fuse_box {
		return fuse_box_rating(node);
	}
	if capabilities.is_busbar {
		let rated = first_row(node, |property, name| name.contains("rated") || property.id == rated_current);
		return rated.and_then(leading_whole_number);
	}
	if capabilities.is_dc_load {
		return node.data.properties.iter().filter(|property| base_id(&property.id) != property_id("STARTING_CURRENT")).find_map(|property| {
			let text = property_text(property).to_lowercase();
			if !text.contains('a') {
				return None;
			}
			Some(first_decimal(&text)?.ceil())
		});
	}
	None
}

/// A rating stored on the node's data as a non-zero number or a number in a string.
pub(crate) fn rated_field(node: &DiagramNode, key: &str) -> Option<f64> {
	match node.data.extra.get(key)? {
		serde_json::Value::Number(number) => number.as_f64().filter(|amps| *amps != 0.0),
		serde_json::Value::String(text) if !text.is_empty() => Some(parse_float(text)).filter(|amps| amps.is_finite()),
		_ => None,
	}
}

/// The first run of digits in some text, with its decimals if it has any.
pub(crate) fn first_decimal(text: &str) -> Option<f64> {
	let bytes = text.as_bytes();
	let start = bytes.iter().position(u8::is_ascii_digit)?;
	let digits_from = |from: usize| from + bytes[from..].iter().take_while(|byte| byte.is_ascii_digit()).count();
	let whole_end = digits_from(start);
	let end = if bytes.get(whole_end) == Some(&b'.') {
		let fraction_end = digits_from(whole_end + 1);
		if fraction_end > whole_end + 1 { fraction_end } else { whole_end }
	} else {
		whole_end
	};
	text[start..end].parse().ok()
}

/// A number of fuses or outputs, or a voltage, rather than a current.
pub(crate) fn is_count_row(property: &ComponentProperty) -> bool {
	let name = name_of(property);
	base_id(&property.id) == property_id("OUTPUTS") || name.trim() == "outputs" || name.contains("number of") || name.contains("count") || name.contains("voltage")
}

pub(crate) fn fuse_box_rating(node: &DiagramNode) -> Option<f64> {
	let max_rating = property_id("MAX_RATING");
	let max_circuit = property_id("MAX_CIRCUIT_RATING");
	let rated_current = property_id("RATED_CURRENT");
	let row = first_row(node, |property, name| {
		property.id == max_rating || property.id == max_circuit || name.contains("max rating") || name.contains("max current") || property.id == rated_current || name.contains("rated current") || (name.contains("rated") && name.contains("current"))
	});
	row.and_then(leading_whole_number)
}

/// A device's current from the control power it says it takes.
pub fn control_supply_current(node: &DiagramNode, system_volts: f64) -> Option<f64> {
	let positive_normal = |number: f64| number > 0.0 && number.is_finite();
	let watts = concept_number(&node.data.properties, "CONTROL_POWER", false, None).filter(|watts| positive_normal(*watts))?;
	let volts = concept_number(&node.data.properties, "DEVICE_VOLTAGE", false, None).filter(|volts| positive_normal(*volts)).unwrap_or(system_volts);
	(volts > 0.0).then(|| (watts / volts).ceil())
}

/// An inverter's DC draw at full power, with a tenth more for its losses.
pub(crate) fn inverter_input_current(node: &DiagramNode, system_volts: f64) -> Option<f64> {
	let watts = positive(inverter_real_power(node))?;
	let volts = positive(dc_input_volts(node)).unwrap_or(system_volts);
	(volts > 0.0).then(|| (watts / volts * 1.1).ceil())
}

/// An inverter's real power. A figure in volt-amps is taken at a power factor of 0.8.
pub fn inverter_real_power(node: &DiagramNode) -> Option<f64> {
	if !is_inverter(node) {
		return None;
	}
	let properties = &node.data.properties;
	let real = |watts: f64| js_round(watts * 0.8);
	positive(concept_number(properties, "INVERTER_REAL_POWER", false, None))
		.or_else(|| positive(concept_number(properties, "APPARENT_POWER", false, None)).map(real))
		.or_else(|| positive(extra_number(node, "inverter-power")))
		.or_else(|| positive(extra_number(node, property_id("CONTINUOUS_POWER"))))
		.or_else(|| positive(extra_number(node, property_id("APPARENT_POWER"))).map(real))
		.or_else(|| positive(extra_number(node, "wattage")))
}

/// The DC voltage a device says it runs at. An inverter or an electric drive reads its input rows, and anything else its
/// system and output rows, so "input voltage" on a load isn't what it runs at.
pub fn dc_input_volts(node: &DiagramNode) -> Option<f64> {
	component_checks::device_voltage(node)
}

/// The volts an AC load sees. A part wired to all three lines is on the line-to-line voltage, or three times its phase
/// voltage if it doesn't say; one wired to two lines is on the higher voltage it says it takes, at most line to line.
pub fn load_volts(node: &DiagramNode, context: &LoweringContext) -> f64 {
	let ac_volts = context.ac_volts;
	let wired = |port_type: &str| node.ports.iter().any(|port| has_port_type(port, port_type) && is_wired(node, port, context.wires));
	let wired_lines = usize::from(wired("L") || wired("L1")) + usize::from(wired("L2")) + usize::from(wired("L3"));
	let input_rows = || {
		let (input, input_max) = (property_id("AC_INPUT_VOLTAGE"), property_id("AC_INPUT_VOLTAGE_MAX"));
		node.data.properties.iter().filter(move |property| {
			let id = base_id(&property.id);
			id == input || id == input_max
		})
	};
	if wired_lines > 2 {
		let line_voltage = input_rows().map(row_float).filter(|volts| *volts >= 200.0 && *volts > ac_volts * 1.2).reduce(maximum);
		match line_voltage {
			Some(volts) if ac_volts > 0.0 => return minimum(volts * SQRT_3, ac_volts * 3.0),
			Some(volts) => return volts * SQRT_3,
			None if ac_volts > 0.0 => return ac_volts * 3.0,
			None => {}
		}
	}
	if !wired("L2") {
		return ac_volts;
	}
	let Some(volts) = input_rows().map(row_float).filter(|volts| *volts >= 200.0).reduce(maximum) else { return ac_volts };
	if context.three_phase { minimum(volts, ac_volts * SQRT_3) } else { volts }
}

/// The current an AC load draws: its stated current or what its stated power comes to, whichever is more.
pub fn ac_load_amps(node: &DiagramNode, context: &LoweringContext) -> Option<f64> {
	let volts = load_volts(node, context);
	let rated_current = property_id("RATED_CURRENT");
	let rated_power = property_id("RATED_POWER");
	let current_row = first_row(node, |property, name| property.id == rated_current || name.contains("rated current") || name.contains("full load amps") || name == "amps" || name == "current");
	let power_row = first_row(node, |property, name| {
		(property.id == rated_power || name.contains("rated power") || property.id == "wattage" || name.contains("wattage") || name.contains("power") || name == "watts") && !is_control_power(property)
	});
	let stated = current_row.map(row_float).filter(|amps| *amps > 0.0);
	let from_power = power_row.filter(|_| volts > 0.0).map(row_float).filter(|watts| *watts > 0.0).map(|watts| watts / volts);
	match (stated, from_power) {
		(Some(amps), Some(power_amps)) => Some(maximum(amps, power_amps)),
		(stated, from_power) => stated.or(from_power),
	}
}

fn minimum(a: f64, b: f64) -> f64 {
	if b.is_nan() {
		a
	} else if a < b {
		a
	} else {
		b
	}
}

fn maximum(a: f64, b: f64) -> f64 {
	if a.is_nan() {
		b
	} else if a < b {
		b
	} else {
		a
	}
}

/// An inverter's AC output current, or its power at the AC voltage when no current is listed, split across the phases
/// of a three-phase part.
pub fn ac_output_rating(node: &DiagramNode, ac_volts: f64) -> Option<f64> {
	let rated_current = property_id("RATED_CURRENT");
	let current_row = first_row(node, |property, name| {
		base_id(&property.id) == "ac-output-current" || name.contains("ac output current") || name.contains("output current") || property.id == rated_current || name.contains("rated current")
	});
	if let Some(amps) = positive(current_row.map(row_float)) {
		return Some(amps);
	}
	if !(ac_volts > 0.0) {
		return None;
	}
	let continuous_power = property_id("CONTINUOUS_POWER");
	let rated_power = property_id("RATED_POWER");
	let power_row = first_row(node, |property, name| {
		let names_power = property.id == continuous_power
			|| name.contains("continuous power")
			|| property.id == rated_power
			|| name.contains("rated power")
			|| name.contains("wattage")
			|| name == "watts"
			|| name.contains("power");
		names_power && !is_control_power(property)
	})?;
	let watts = positive(Some(row_float(power_row)))?;
	let phases = if node.ports.iter().any(|port| has_port_type(port, "L3")) { 3.0 } else { 1.0 };
	Some(watts / (ac_volts * phases))
}

pub(crate) fn is_control_power(property: &ComponentProperty) -> bool {
	base_id(&property.id) == property_id("CONTROL_POWER") || name_of(property).contains("control power")
}

pub fn charger_output_rating(node: &DiagramNode) -> Option<f64> {
	positive(concept_number(&node.data.properties, "CHARGER_OUTPUT_CURRENT", false, None))
}

/// A row saying `<side>...-<end>...` of a DC-DC charger's voltage, as a standard figure.
fn voltage_range_end(node: &DiagramNode, side: &str, end: &str) -> Option<f64> {
	let segment = format!("-{end}");
	let row = node.data.properties.iter().find(|property| {
		let id = property.id.to_lowercase();
		id.contains(side) && id.contains("voltage") && id.match_indices(&segment).any(|(at, _)| matches!(id.as_bytes().get(at + segment.len()), None | Some(b'-')))
	})?;
	positive(property_number(row)).and_then(standard_voltage)
}

/// The voltages one side of a converter can run across, where it states two that differ.
pub fn voltage_range(node: &DiagramNode, side: &str) -> Option<(f64, f64)> {
	let (low, high) = (voltage_range_end(node, side, "min")?, voltage_range_end(node, side, "max")?);
	(low != high).then_some((low, high))
}

/// Whether a DC-DC charger's input and output voltages are known to differ, or a side can run across a range.
pub fn dcdc_changes_voltage(node: &DiagramNode) -> bool {
	if !is_dcdc(node) {
		return false;
	}
	if voltage_range(node, "input").is_some() || voltage_range(node, "output").is_some() {
		return true;
	}
	matches!(dcdc_volts(node), (Some(input), Some(output)) if input != output)
}

/// A charger's output, from its panel.
pub fn charge_current(node: &DiagramNode) -> Option<f64> {
	let capabilities = key_capabilities(node);
	if !(is_charge_controller_like(node, &capabilities) || is_dcdc(node) || is_acdc_charger(node, &capabilities)) {
		return None;
	}
	let charge = property_id("CHARGE_CURRENT");
	let ac_charge = property_id("AC_CHARGER_CHARGE_CURRENT");
	let rated = property_id("RATED_CURRENT");
	let row = first_row(node, |property, name| {
		let id = property.id.to_lowercase();
		id == charge
			|| id == ac_charge
			|| id == "output-current"
			|| id == rated
			|| id == "max-current"
			|| name.contains("charge current")
			|| name.contains("output current")
			|| name.contains("max current")
			|| (name.contains("current") && name.contains("output"))
	});
	positive(row.and_then(property_number)).or_else(|| [charge, "output-current", rated].into_iter().find_map(|key| positive(extra_number(node, key))))
}

/// A charge controller's rating.
pub fn controller_rating(node: &DiagramNode) -> Option<f64> {
	if !is_charge_controller_like(node, &key_capabilities(node)) {
		return None;
	}
	let rated = property_id("RATED_CURRENT");
	let row = first_row(node, |property, name| {
		property.id == "rated-charge-current" || property.id == rated || property.id == "max-current" || name.contains("charge current") || name.contains("rated current") || name.contains("max current")
	});
	positive(row.and_then(property_number)).or_else(|| positive(extra_number(node, "ampRating"))).or_else(|| positive(extra_number(node, rated)))
}

/// A battery's own nominal voltage.
pub fn battery_volts(node: &DiagramNode) -> Option<f64> {
	component_checks::nominal_voltage(node)
}

/// A row about one side's voltage.
fn side_voltage(node: &DiagramNode, side: &str) -> Option<Option<f64>> {
	let row = node.data.properties.iter().find(|property| {
		let (id, name) = (property.id.to_lowercase(), name_of(property));
		(id.contains(side) && id.contains("voltage")) || (name.contains(side) && name.contains("voltage"))
	})?;
	Some(positive(property_number(row)).and_then(standard_voltage))
}

/// A DC-DC charger's input and output voltage, each if it says.
pub fn dcdc_volts(node: &DiagramNode) -> (Option<f64>, Option<f64>) {
	if !is_dcdc(node) {
		return (None, None);
	}
	let side = |side: &str, constant: &str, key: &str| {
		side_voltage(node, side).flatten().or_else(|| {
			let field = extra_number(node, property_id(constant)).or_else(|| extra_number(node, key));
			positive(field).and_then(standard_voltage)
		})
	};
	(side("input", "DC_INPUT_VOLTAGE", "input-voltage"), side("output", "DC_OUTPUT_VOLTAGE", "output-voltage"))
}
