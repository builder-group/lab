//! What a device draws or supplies, for sizing: what it states, what its rows imply, and what's assumed when it says nothing.

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::DiagramNode;
use crate::jsinterop::{math_round, parse_float, value_to_number};
use crate::property_registry::{base_id, concept_number, property_number, property_text};
use crate::simulation::ratings::{
	control_supply_current, dc_input_volts, first_decimal, first_row, inverter_input_current, is_acdc_charger, is_charge_controller_like, is_control_power, is_count_row, is_dcdc, is_inverter, leading_whole_number, positive, positive_finite, property_id,
	rated_field,
};

/// What a device was worked out to carry. An assumed current is a default for its kind of part, not something it says.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DeviceCurrent {
	pub amps: f64,
	pub is_assumed: bool,
}

fn stated(amps: f64) -> Option<DeviceCurrent> {
	Some(DeviceCurrent { amps, is_assumed: false })
}

fn assumed(amps: f64) -> Option<DeviceCurrent> {
	Some(DeviceCurrent { amps, is_assumed: true })
}

/// `a` unless `b` is larger or `a` isn't a number.
fn larger(a: f64, b: f64) -> f64 {
	if a.is_nan() || a < b { b } else { a }
}

/// What a board says it carries: its rated current, rounded, which a limit on it or on its circuits isn't.
pub(crate) fn stated_board_rating(node: &DiagramNode) -> Option<f64> {
	let rated_current = property_id("RATED_CURRENT");
	let (max_rating, max_circuit) = (property_id("MAX_RATING"), property_id("MAX_CIRCUIT_RATING"));
	let row = first_row(node, |property, name| {
		if property.id == max_rating || property.id == max_circuit || name.contains("max rating") || name.contains("max current") {
			return false;
		}
		property.id == rated_current || name.contains("rated current") || (name.contains("rated") && name.contains("current"))
	});
	row.and_then(leading_whole_number)
}

/// A fuse board's rating: what it states, or what its fuses add up to, or 40.
pub fn board_rating(node: &DiagramNode) -> f64 {
	if let Some(rating) = stated_board_rating(node) {
		return rating;
	}
	let total = node.data.fuses.iter().fold(0.0, |total, fuse| {
		let amps = parse_float(fuse.amp.as_deref().unwrap_or(""));
		if amps.is_finite() { total + amps } else { total }
	});
	if total > 0.0 { total } else { 40.0 }
}

/// The current a device draws or supplies at this voltage. A fuse board that states nothing only counts when `assume_board_rating`.
pub fn device_current(node: &DiagramNode, voltage: f64, continuous_buffer: f64, assume_board_rating: bool) -> Option<DeviceCurrent> {
	let capabilities = key_capabilities(node);
	if capabilities.has_dc_control_supply {
		return match control_supply_current(node, voltage) {
			Some(amps) => stated(amps),
			None => assumed(node_capabilities(node).default_dc_load_current.unwrap_or(5.0)),
		};
	}
	let own = node_capabilities(node);
	if own.is_fuse_box && own.is_acdc_charger {
		let charging = concept_number(&node.data.properties, "CHARGER_OUTPUT_CURRENT", false, None).map_or(0.0, |amps| math_round(amps * continuous_buffer));
		return stated(larger(charging, board_rating(node)));
	}
	if is_inverter(node)
		&& let Some(amps) = inverter_input_current(node, voltage)
	{
		return stated(amps);
	}

	let rated_current = property_id("RATED_CURRENT");
	let current_row = first_row(node, |property, name| property.id == rated_current || name.contains("rated current") || name.contains("output current") || name.contains("charge current") || name.contains("max current"));
	if let Some(amps) = current_row.and_then(property_number) {
		return stated(amps);
	}
	if let Some(amps) = ["ampRating", "ratedAmp"].into_iter().find_map(|key| rated_field(node, key)) {
		return stated(amps);
	}

	let is_controller = is_charge_controller_like(node, &capabilities);
	let is_ac_charger = is_acdc_charger(node, &capabilities);
	let dcdc = is_dcdc(node);
	if capabilities.is_dc_load || is_controller || is_ac_charger || dcdc || capabilities.is_dc_generator || node.data.category.as_deref() == Some("dc-outlets-switches") {
		if let Some(amps) = positive_finite(node.data.extra.get(rated_current).map(value_to_number)) {
			return stated(amps);
		}
	}
	if capabilities.is_electric_propulsion
		&& let Some(watts) = positive(concept_number(&node.data.properties, "PROPULSION_INPUT_POWER", false, None))
	{
		return stated((watts / positive(dc_input_volts(node)).unwrap_or(voltage)).ceil());
	}

	if !node.data.properties.is_empty() {
		let power_row = first_row(node, |property, name| (property.id == "wattage" || name.contains("wattage") || name.contains("power") || name == "watts") && !is_control_power(property));
		if let Some(watts) = positive(power_row.and_then(property_number)) {
			let volts = first_row(node, |_, name| name.contains("voltage")).and_then(property_number).filter(|volts| *volts != 0.0);
			return stated((watts / volts.unwrap_or(voltage)).ceil());
		}
		if dcdc {
			let output = first_row(node, |property, name| name.contains("output") && !is_count_row(property));
			return match output.and_then(leading_whole_number) {
				Some(amps) => stated(amps),
				None => assumed(30.0),
			};
		}
	}
	if dcdc {
		return assumed(30.0);
	}
	if is_controller {
		let output = first_row(node, |property, name| (name.contains("output") || name.contains("charge")) && !is_count_row(property));
		return match output.and_then(leading_whole_number) {
			Some(amps) => stated(amps),
			None => assumed(30.0),
		};
	}
	if is_ac_charger {
		return assumed(30.0);
	}
	if capabilities.is_fuse_box {
		if let Some(rating) = stated_board_rating(node) {
			return stated(rating);
		}
		return assume_board_rating.then(|| DeviceCurrent { amps: board_rating(node), is_assumed: true });
	}
	if capabilities.is_busbar {
		let row = first_row(node, |property, name| name.contains("rated") || property.id == rated_current);
		return match row.and_then(leading_whole_number) {
			Some(amps) => stated(amps),
			None => assumed(200.0),
		};
	}
	if capabilities.is_dc_load {
		let starting_current = property_id("STARTING_CURRENT");
		let from_rows = node.data.properties.iter().filter(|property| base_id(&property.id) != starting_current).find_map(|property| {
			let text = property_text(property).to_lowercase();
			if !text.contains('a') {
				return None;
			}
			Some(first_decimal(&text)?.ceil())
		});
		return match from_rows {
			Some(amps) => stated(amps),
			None => assumed(node_capabilities(node).default_dc_load_current.unwrap_or(5.0)),
		};
	}
	if node.data.category.as_deref() == Some("dc-outlets-switches") {
		return assumed(node_capabilities(node).default_dc_load_current.unwrap_or(10.0));
	}
	None
}

/// `device_current`, except that a board with a built-in charger is what it says it's rated for and nothing else.
pub fn sized_current(node: &DiagramNode, voltage: f64, continuous_buffer: f64) -> Option<DeviceCurrent> {
	let own = node_capabilities(node);
	if own.is_fuse_box && own.is_acdc_charger {
		let rated = concept_number(&node.data.properties, "DEVICE_RATED_CURRENT", false, None).filter(|amps| amps.is_finite())?;
		return stated(rated);
	}
	device_current(node, voltage, continuous_buffer, true)
}

/// What a device says it draws under the default buffers, not counting anything assumed.
pub fn stated_current(node: &DiagramNode, voltage: f64) -> Option<f64> {
	sized_current(node, voltage, 1.25).filter(|current| !current.is_assumed).map(|current| current.amps)
}

/// What a device's control supply takes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ControlSupply {
	pub amps: f64,
	pub watts: f64,
	pub volts: f64,
}

/// The current a device's control power comes to, if it states one, and its own voltage if it states that.
pub fn control_supply(node: &DiagramNode, voltage: f64) -> Option<ControlSupply> {
	let is_positive_finite = |number: &f64| *number > 0.0 && number.is_finite();
	let watts = concept_number(&node.data.properties, "CONTROL_POWER", false, None).filter(is_positive_finite)?;
	let volts = concept_number(&node.data.properties, "DEVICE_VOLTAGE", false, None).filter(is_positive_finite).unwrap_or(voltage);
	(volts > 0.0).then(|| ControlSupply { amps: (watts / volts).ceil(), watts, volts })
}
