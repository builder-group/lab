//! Conductors: their tables, and how wire sizes read. `evaluate` sizes a wire in its diagram, `cable` a cable with no diagram.

pub mod cable;
pub mod ac_demand;
pub mod pv_strings;
pub mod effective_voltage;
pub mod device_current;
pub mod evaluate;

use serde::Deserialize;
use serde_json::Value;

use crate::capabilities::capabilities_for_component;
use crate::jsinterop::{number_to_string, parse_float, to_fixed};
pub use crate::tables::wire_standards::{ElectricalStandard, FactorSteps, GaugeAmpacities, InstallationMethod, METRIC_SIZES, MetricAmpacities, STANDARDS};

/// Stroke widths for the wire classes thick, medium and anything else.
const WIRE_CLASS_WIDTHS: [f64; 3] = [3.0, 2.5, 2.0];

/// The standard anything without a standard of its own is sized to.
const DEFAULT_STANDARD: &str = "iec";

/// The normal ambient for a conductor table: no derating applies here.
pub const REFERENCE_AMBIENT_C: f64 = 30.0;

/// American wire gauges and kcmil sizes, smallest first, with their areas in mm².
pub const AWG_SIZES: [(&str, f64); 24] = [
	("18", 0.82),
	("16", 1.31),
	("14", 2.08),
	("12", 3.31),
	("10", 5.26),
	("8", 8.37),
	("6", 13.3),
	("4", 21.15),
	("3", 26.67),
	("2", 33.62),
	("1", 42.41),
	("1/0", 53.49),
	("2/0", 67.43),
	("3/0", 85.03),
	("4/0", 107.2),
	("250 kcmil", 126.7),
	("300 kcmil", 152.0),
	("350 kcmil", 177.3),
	("400 kcmil", 202.7),
	("500 kcmil", 253.4),
	("600 kcmil", 304.0),
	("700 kcmil", 354.7),
	("750 kcmil", 380.0),
	("1000 kcmil", 506.7),
];

/// What a wire's sizing current came from, in words. An unknown source has no label.
pub fn current_source_label(source: &str) -> Option<&'static str> {
	Some(match source {
		"fuse-rating" => "Wire sized to 102.5% of fuse rating (so fuse blows first)",
		"inverter-continuous" => "Sized to inverter max continuous draw \u{2014} fuse provides short-circuit protection only",
		"battery-main" => "Battery main cable sized to max of total sources or loads (fuse provides short-circuit protection only)",
		"device-rating" => "Based on connected device current draw",
		"upstream-sum" => "Based on max of total sources or loads",
		"ac-standard" => "Standard AC cable size for region",
		"unknown" => "Unable to determine current",
		_ => return None,
	})
}

/// The area of a gauge, written however the user wrote it.
pub fn awg_to_mm2(awg: &str) -> Option<f64> {
	let wanted = awg.trim().to_lowercase();
	AWG_SIZES.iter().find(|(gauge, _)| *gauge == wanted).map(|(_, area)| *area)
}

/// NEC 690.7(C): how far a solar panel's open-circuit voltage rises at this ambient temperature in °C. Anything warmer
/// than a row's temperature rounds to the next warmer row. Not a number means the table's standard 1.1.
pub fn cold_voc_multiplier(temperature: f64) -> f64 {
	const ROWS: [(f64, f64); 14] = [
		(25.0, 1.0),
		(20.0, 1.02),
		(15.0, 1.04),
		(10.0, 1.06),
		(5.0, 1.08),
		(0.0, 1.1),
		(-5.0, 1.12),
		(-10.0, 1.14),
		(-15.0, 1.16),
		(-20.0, 1.18),
		(-25.0, 1.2),
		(-30.0, 1.21),
		(-35.0, 1.23),
		(-40.0, 1.25),
	];
	if !temperature.is_finite() {
		return 1.1;
	}
	if temperature >= 25.0 {
		return 1.0;
	}
	if temperature <= -40.0 {
		return 1.25;
	}
	ROWS.iter().find(|(from, _)| temperature >= *from).map_or(1.25, |(_, multiplier)| *multiplier)
}

/// How thick to draw a wire: by its size in mm² on a log scale from 1.5 up to 8, or by its class if it has no size.
pub fn wire_stroke_width(class: &str, mm2: f64) -> f64 {
	if mm2 > 0.0 {
		let clamped = mm2.min(95.0).max(1.0);
		return clamped.ln() / 95f64.ln() * 6.5 + 1.5;
	}
	match class {
		"thick" => WIRE_CLASS_WIDTHS[0],
		"medium" => WIRE_CLASS_WIDTHS[1],
		_ => WIRE_CLASS_WIDTHS[2],
	}
}

/// The label for a wire of `size` mm². Only the unit `"AWG"` shows gauges: any other unit means mm².
pub fn format_wire_size(size: f64, unit: Option<&str>) -> String {
	if unit == Some("AWG") { awg_label(size) } else { mm2_label(size) }
}

/// A size close to a gauge's area is that gauge. Anything else rounds up to the next gauge.
fn awg_label(mm2: f64) -> String {
	let nearest = AWG_SIZES.iter().find(|(_, area)| (area - mm2).abs() < (area * 0.02).max(0.05));
	match nearest.or_else(|| AWG_SIZES.iter().find(|(_, area)| *area >= mm2)) {
		Some((gauge, _)) => gauge_with_unit(gauge),
		None => format!("> {}", gauge_with_unit("1000 kcmil")),
	}
}

/// kcmil sizes already name their unit.
pub fn gauge_with_unit(gauge: &str) -> String {
	if gauge.contains("kcmil") { gauge.to_string() } else { format!("{gauge} AWG") }
}

fn mm2_label(mm2: f64) -> String {
	let rounded = if mm2.fract() == 0.0 { mm2 } else { parse_float(&to_fixed(mm2, 1)) };
	format!("{}mm²", number_to_string(rounded))
}

/// The area of a wire whose size is a JSON number or text, such as a panel property. Numbers are mm². Text is a gauge
/// when the unit is `"AWG"`, or when there's no unit and `unitless_is_mm2` is false. Anything else, and any gauge not
/// found, reads as a number. Infinities count as no size.
pub fn wire_area_from_value(value: &Value, unit: Option<&str>, unitless_is_mm2: bool) -> Option<f64> {
	let area = match value {
		Value::Number(number) => number.as_f64()?,
		Value::String(text) => {
			let reads_as_gauge = match unit {
				None | Some("") => !unitless_is_mm2,
				Some(unit) => unit == "AWG",
			};
			// Upper-casing has two side effects: non-ASCII that upper-cases to ASCII can still name a gauge,
			// and "Infinity" stops reading as infinite.
			let text = text.trim().to_uppercase();
			if let Some(area) = awg_to_mm2(&text).filter(|_| reads_as_gauge) {
				return Some(area);
			}
			parse_float(&text)
		}
		_ => return None,
	};
	area.is_finite().then_some(area)
}

/// A number wins over text. A number that isn't finite is no size, even with text beside it.
pub fn wire_area_mm2(size: Option<f64>, size_text: Option<&str>, unit: Option<&str>) -> Option<f64> {
	let value = match (size, size_text) {
		(Some(size), _) => serde_json::Number::from_f64(size).map_or(Value::Null, Value::Number),
		(None, Some(text)) => Value::String(text.to_string()),
		(None, None) => Value::Null,
	};
	wire_area_from_value(&value, unit, true)
}

/// The standard with this id. Anything else means the default.
pub fn standard_or_default(id: Option<&str>) -> &'static ElectricalStandard {
	let by_id = |id: &str| STANDARDS.iter().find(|standard| standard.id == id);
	by_id(id.unwrap_or(DEFAULT_STANDARD)).or_else(|| by_id(DEFAULT_STANDARD)).expect("the default standard is always present")
}

impl ElectricalStandard {
	/// The ambient derating factor for a conductor of the standard's default temperature rating. A table by rating
	/// goes by steps; a single table interpolates, holding its ends beyond them. Not a number gets the last factor.
	pub fn ambient_factor(&self, ambient_c: f64) -> f64 {
		if !self.ambient_by_rating.is_empty() {
			return self.ambient_factor_for_rating(ambient_c, self.default_temp_rating);
		}
		let table = self.ambient;
		let (first_c, first_factor) = table[0];
		if first_c >= ambient_c {
			return first_factor;
		}
		let (last_c, last_factor) = table[table.len() - 1];
		if ambient_c >= last_c {
			return last_factor;
		}
		for pair in table.windows(2) {
			let ((below_c, below_factor), (above_c, above_factor)) = (pair[0], pair[1]);
			if ambient_c >= below_c && ambient_c <= above_c {
				return below_factor + (ambient_c - below_c) / (above_c - below_c) * (above_factor - below_factor);
			}
		}
		last_factor
	}

	/// The ambient derating factor for a conductor of this rating, from the highest column at or under it, or the
	/// first column if it's under them all. Ambients round up to a row, as the NEC's ranges do. Past the last row a
	/// conductor can't be used, so 0.
	pub fn ambient_factor_for_rating(&self, ambient_c: f64, temperature_rating: u32) -> f64 {
		if self.ambient_by_rating.is_empty() {
			return self.ambient_factor(ambient_c);
		}
		let column = self.ambient_by_rating.iter().filter(|(rating, _)| *rating <= temperature_rating).fold(None, |best: Option<&(u32, FactorSteps)>, row| match best {
			Some(best) if best.0 > row.0 => Some(best),
			_ => Some(row),
		});
		let (_, rows) = column.unwrap_or(&self.ambient_by_rating[0]);
		let ambient_c = ambient_c.ceil();
		rows.iter().find(|(row_c, _)| ambient_c <= *row_c).map_or(0.0, |(_, factor)| *factor)
	}

	/// The grouping factor for this many: the last row at or under the count, or the first row for anything else.
	pub fn grouping_factor(&self, count: f64) -> f64 {
		let table = self.grouping;
		let first = table[0].1;
		if count <= table[0].0 {
			return first;
		}
		table.iter().filter(|(from, _)| *from <= count).last().map_or(first, |(_, factor)| *factor)
	}

	/// What the grouping table should be read at: circuits, or their conductors when that's what the table counts.
	/// With conductors, there is always at least one circuit.
	pub fn grouping_count(&self, circuits: f64, conductors_per_circuit: f64) -> f64 {
		if self.grouping_counts_conductors { circuits.max(1.0) * conductors_per_circuit } else { circuits }
	}

	/// The installation method with this id, or the standard's default if there's none.
	pub fn installation_method(&self, id: Option<&str>) -> &'static InstallationMethod {
		let by_id = |id: &str| self.methods.iter().find(|method| method.id == id);
		id.and_then(by_id).or_else(|| by_id(self.default_method_id)).unwrap_or(&self.methods[0])
	}
}

fn table_ampacity<K: PartialEq>(table: &[(u32, &[(K, f64)])], temperature_rating: u32, size: &K) -> Option<f64> {
	let (_, rows) = table.iter().find(|(rating, _)| *rating == temperature_rating)?;
	rows.iter().find(|(row_size, _)| row_size == size).map(|(_, amps)| *amps)
}

/// The ampacity of a gauge in this column, from the method's table if it has one. A method's column cap reads the
/// standard's own table, not the method's.
pub fn gauge_ampacity(standard: &ElectricalStandard, temperature_rating: u32, method: Option<&InstallationMethod>, gauge: &str) -> Option<f64> {
	let table = method.and_then(|method| method.ampacity.as_ref()).map_or(standard.ampacity_awg, |own| own.awg);
	let amps = table_ampacity(table, temperature_rating, &gauge)?;
	match method.and_then(|method| method.max_ampacity_column_c) {
		Some(column) => Some(amps.min(table_ampacity(standard.ampacity_awg, column, &gauge)?)),
		None => Some(amps),
	}
}

/// The same for a metric size, which must be exactly one in the tables.
pub fn metric_ampacity(standard: &ElectricalStandard, temperature_rating: u32, method: Option<&InstallationMethod>, mm2: f64) -> Option<f64> {
	let table = method.and_then(|method| method.ampacity.as_ref()).map_or(standard.ampacity_metric, |own| own.metric);
	let amps = table_ampacity(table, temperature_rating, &mm2)?;
	match method.and_then(|method| method.max_ampacity_column_c) {
		Some(column) => Some(amps.min(table_ampacity(standard.ampacity_metric, column, &mm2)?)),
		None => Some(amps),
	}
}

/// The ampacity of a conductor of this area. Unless `metric`, an area that's a gauge's within 0.05 mm² rates as that
/// gauge, even if that gauge isn't in the table. Other areas rate as the largest metric size not over them, by 0.01 mm².
/// Under 0.49 mm² has none, nor does anything not positive and finite.
pub fn conductor_ampacity(mm2: f64, temperature_rating: u32, metric: bool, standard: &ElectricalStandard, method: Option<&InstallationMethod>) -> Option<f64> {
	if !(mm2 > 0.0 && mm2.is_finite()) {
		return None;
	}
	if !metric {
		if let Some((gauge, _)) = AWG_SIZES.iter().find(|(_, area)| (area - mm2).abs() < 0.05) {
			return gauge_ampacity(standard, temperature_rating, method, gauge);
		}
	}
	let limit = mm2 + 0.01;
	let size = METRIC_SIZES.iter().take_while(|size| **size <= limit).last()?;
	metric_ampacity(standard, temperature_rating, method, *size)
}

/// The temperature voltage drop is worked out at: the standard's, or the conductor's own rating.
pub fn conductor_temp_c(standard: &ElectricalStandard, temperature_rating: u32) -> f64 {
	standard.conductor_temp_c.unwrap_or(f64::from(temperature_rating))
}

/// Copper's resistivity in Ω·m²/m: from the standard's K in Ω·cmil/ft where it gives one, else copper's at temperature.
pub fn resistivity_ohm_m2_per_m(standard: &ElectricalStandard, temperature_rating: u32) -> f64 {
	const M2_PER_CMIL: f64 = 5.067074790974977e-10;
	const M_PER_FT: f64 = 0.3048;
	match standard.resistivity_ohm_cmil_per_ft {
		Some(k) => k * M2_PER_CMIL / M_PER_FT,
		None => ((conductor_temp_c(standard, temperature_rating) - 20.0) * 0.00393 + 1.0) * 1.724e-8,
	}
}

/// The drop along a conductor of `mm2`, as a percentage of `voltage`. `path_factor` is 2 for a round trip. No length or
/// no conductor has none.
pub fn voltage_drop_percent(current: f64, length_m: f64, mm2: f64, voltage: f64, standard: &ElectricalStandard, temperature_rating: u32, path_factor: f64) -> f64 {
	if length_m <= 0.0 || mm2 <= 0.0 {
		return 0.0;
	}
	let area_m2 = mm2 / 1_000_000.0;
	current * (length_m * path_factor * resistivity_ohm_m2_per_m(standard, temperature_rating)) / area_m2 / voltage * 100.0
}

/// Optional sizing settings, as they arrive from the app's settings.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BufferArgs {
	pub continuous: Option<f64>,
	pub non_continuous: Option<f64>,
	pub parallel_battery_leg_mode: Option<String>,
}

/// The sizing settings in effect.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SizingBuffers {
	pub continuous: f64,
	pub non_continuous: f64,
	/// `parallelBatteryLegMode` is `"N-1"`: legs in parallel are sized as if one had failed.
	pub parallel_legs_n_minus_one: bool,
}

impl SizingBuffers {
	/// Settings not given, and buffers not positive, take the defaults of 1.25 continuous and 1.1 otherwise.
	pub fn from_args(args: Option<&BufferArgs>) -> SizingBuffers {
		let positive = |value: Option<f64>| value.filter(|value| *value > 0.0);
		SizingBuffers {
			continuous: positive(args.and_then(|args| args.continuous)).unwrap_or(1.25),
			non_continuous: positive(args.and_then(|args| args.non_continuous)).unwrap_or(1.1),
			parallel_legs_n_minus_one: args.and_then(|args| args.parallel_battery_leg_mode.as_deref()) == Some("N-1"),
		}
	}
}

/// Which circuit a load is on, from what its ports are called: "ac" for live and neutral, else "dc" for both poles.
/// Components that aren't loads, and loads with other ports, are on none.
pub fn load_circuit(component_id: &str, port_types: &[String]) -> Option<&'static str> {
	let capabilities = capabilities_for_component(component_id);
	if !(capabilities.is_dc_load || capabilities.is_dc_outlet || capabilities.is_ac_load) {
		return None;
	}
	let has = |name: &str| port_types.iter().any(|port| port == name);
	if (has("L") || has("L1")) && has("N") {
		return Some("ac");
	}
	(has("DC+") && has("DC-")).then_some("dc")
}
