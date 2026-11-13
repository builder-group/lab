//! The facts about a node that rules read. `component_checks::node_facts` has them all, under the names
//! `describe_node` reports them by, and these are single ones for rules that need only one.

use crate::capabilities::key_capabilities;
pub use crate::component_checks::{NodeFacts, is_consumer_unit, is_leisure_battery, node_facts};
use crate::diagram::DiagramNode;
pub use crate::simulation::ratings::is_inverter;
use crate::jsinterop::{math_round, number_to_string, to_fixed, value_to_number};
use crate::property_registry::{base_id, concept_number, property_number};
use crate::simulation::ratings::{control_supply_current, dc_input_volts, inverter_real_power, property_id};
use crate::component_checks::data_number;

pub fn is_chassis_ground(node: &DiagramNode) -> bool {
	key_capabilities(node).is_chassis_ground
}

/// A node's label if it has one that isn't empty.
fn label(node: &DiagramNode) -> Option<&str> {
	node.data.label.as_deref().filter(|label| !label.is_empty())
}

/// A node's own label, or what a rule calls that kind of part.
pub fn label_or<'a>(node: &'a DiagramNode, fallback: &'a str) -> &'a str {
	label(node).unwrap_or(fallback)
}

fn component_id(node: &DiagramNode) -> Option<&str> {
	node.data.component_id.as_deref().filter(|id| !id.is_empty())
}

/// What a message calls a node: its label, its component id, its type, or else "component".
pub fn display_name(node: &DiagramNode) -> &str {
	label(node).or_else(|| component_id(node)).or_else(|| node.node_type.as_deref().filter(|node_type| !node_type.is_empty())).unwrap_or("component")
}

/// As `display_name`, for the rules that take a node's type as it stands, empty or not, and say "undefined" without one.
pub fn display_name_or_undefined(node: &DiagramNode) -> &str {
	label(node).or_else(|| component_id(node)).or(node.node_type.as_deref()).unwrap_or("undefined")
}

/// The current a switch is rated for: its panel row, or the node's own fields.
pub fn switch_rating(node: &DiagramNode) -> Option<f64> {
	let (max_rating, rated_current) = (property_id("MAX_RATING"), property_id("RATED_CURRENT"));
	let row = node.data.properties.iter().find(|property| {
		let id = base_id(&property.id);
		id == max_rating || id == rated_current
	});
	let positive = |number: Option<f64>| number.filter(|number| *number > 0.0);
	positive(row.and_then(property_number)).or_else(|| positive(data_number(&node.data, max_rating))).or_else(|| positive(data_number(&node.data, rated_current)))
}

/// The fuse size above a current: from the sizes a van or boat build uses, then in steps of 50 A.
pub fn next_fuse_size(amps: f64) -> f64 {
	const SIZES: [f64; 27] = [1.0, 2.0, 3.0, 5.0, 7.5, 10.0, 15.0, 20.0, 25.0, 30.0, 35.0, 40.0, 50.0, 60.0, 70.0, 80.0, 100.0, 125.0, 150.0, 175.0, 200.0, 225.0, 250.0, 300.0, 350.0, 400.0, 500.0];
	SIZES.iter().find(|size| **size >= amps).copied().unwrap_or_else(|| (amps / 50.0).ceil() * 50.0)
}

/// The sentence that says which fuse to fit for a continuous current, with its arithmetic. The leading space is part of it.
pub fn fuse_advice(buffer: f64, amps: f64, what: &str) -> String {
	let sized = buffer * amps;
	format!(
		" Use a {}A fuse ({}A{what} × {} = {}A; {}% headroom for continuous loads).",
		number_to_string(next_fuse_size(sized)),
		number_to_string(amps),
		to_fixed(buffer, 2),
		number_to_string(math_round(sized)),
		number_to_string(math_round((buffer - 1.0) * 100.0)),
	)
}

/// What a device draws as its panel or fields state it, or an inverter's full-power draw. Text in `ratedAmp` and `ampRating`
/// can be negative here, unlike the rated current before them.
pub fn device_current(node: &DiagramNode, system_volts: f64) -> Option<f64> {
	let capabilities = key_capabilities(node);
	if capabilities.has_dc_control_supply {
		return control_supply_current(node, system_volts);
	}
	let properties = &node.data.properties;
	if let Some(amps) = concept_number(properties, "DEVICE_RATED_CURRENT", false, None).filter(|amps| amps.is_finite()) {
		return Some(amps);
	}
	if let Some(amps) = data_number(&node.data, property_id("RATED_CURRENT")).filter(|amps| *amps > 0.0) {
		return Some(amps);
	}
	if let Some(amps) = data_number(&node.data, "ratedAmp").or_else(|| data_number(&node.data, "ampRating")) {
		return Some(amps);
	}
	if capabilities.is_electric_propulsion {
		let watts = concept_number(properties, "PROPULSION_INPUT_POWER", false, None);
		let volts = dc_input_volts(node).unwrap_or(system_volts);
		if let Some(watts) = watts.filter(|watts| *watts > 0.0 && volts > 0.0) {
			return Some((watts / volts).ceil());
		}
	}
	is_inverter(node).then(|| inverter_draw(node, system_volts))
}

/// What an inverter draws at full power, with a tenth more for losses. A figure in its fields stands in, or else 1 kW.
pub fn inverter_draw(node: &DiagramNode, system_volts: f64) -> f64 {
	const UNSTATED_WATTS: f64 = 1000.0;
	let stated = || node.data.extra.get("wattage").filter(|value| !value.is_null()).map_or(UNSTATED_WATTS, value_to_number);
	let watts = inverter_real_power(node).unwrap_or_else(stated);
	(watts / dc_input_volts(node).unwrap_or(system_volts) * 1.1).ceil()
}

/// What a device draws on starting, if it states that.
pub fn starting_current(node: &DiagramNode) -> Option<f64> {
	if key_capabilities(node).has_dc_control_supply {
		return None;
	}
	concept_number(&node.data.properties, "STARTING_CURRENT", false, None).filter(|amps| *amps > 0.0 && amps.is_finite())
}
