//! Sizing one cable from nothing but its conditions: derating, then ampacity, then voltage drop, then the minimums. The
//! calculators use this directly. The guide also shows how the size was reached, as assumptions in the order they applied.

use serde::Serialize;

use super::{AWG_SIZES, ElectricalStandard, InstallationMethod, METRIC_SIZES, conductor_temp_c, format_wire_size, gauge_with_unit, metric_ampacity, gauge_ampacity, standard_or_default, voltage_drop_percent};
use crate::jsinterop::{math_round, number_to_string, to_fixed};

/// The smallest cable that takes MC4 connectors and survives UV, in mm². AWG systems get `PV_FLOOR_GAUGE`.
const PV_FLOOR_MM2: f64 = 2.5;
const PV_FLOOR_GAUGE: &str = "12";

/// Used for the display when no metric size carries a current.
const LARGEST_METRIC_MM2: f64 = 500.0;
const LARGEST_GAUGE: (&str, f64) = ("1000 kcmil", 506.7);

/// A metric size this close under a figure counts as meeting it.
const SIZE_TOLERANCE_MM2: f64 = 0.001;

/// An AWG size this close to the ampacity's size means both rules agree.
const SAME_GAUGE_TOLERANCE_MM2: f64 = 0.1;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AssumptionCategory {
	Circuit,
	Conductor,
	Sizing,
}

#[derive(Clone, Debug, Serialize)]
pub struct Assumption {
	pub text: String,
	pub category: AssumptionCategory,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SizingMethod {
	Ampacity,
	VoltageDrop,
	Both,
	Minimum,
	Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CurrentSource {
	FuseRating,
	InverterContinuous,
	BatteryMain,
	DeviceRating,
	UpstreamSum,
	AcStandard,
	Unknown,
}

/// The size a cable comes to, and why. This is the `sizing` field the app reads.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CableSizing {
	pub suggested_size: Option<f64>,
	pub suggested_unit: &'static str,
	pub suggested_size_display: Option<String>,
	pub exceeds_max_capacity: bool,
	pub ampacity: Option<f64>,
	pub voltage_drop_percent: Option<f64>,
	pub current_amps: Option<f64>,
	pub current_source: CurrentSource,
	pub raw_fuse_rating: Option<f64>,
	pub assumptions: Vec<Assumption>,
	pub warning: Option<String>,
	pub is_under_sized: bool,
	pub sizing_method: SizingMethod,
	pub ampacity_size_display: Option<String>,
	pub voltage_drop_size_display: Option<String>,
	/// Only the evaluator's AC paths say these: absent otherwise, and `null` where they could have applied and didn't.
	#[serde(skip_serializing_if = "Option::is_none")]
	pub minimum_size_display: Option<Option<String>>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub minimum_size_label: Option<Option<String>>,
	pub is_manufacturer_override: bool,
}

/// What a cable carries and where it runs. Nothing here comes from a diagram.
pub struct CableConditions<'a> {
	pub current: f64,
	pub voltage: f64,
	pub length_m: f64,
	pub allowed_drop_percent: f64,
	pub ambient_c: f64,
	pub grouped: f64,
	pub temperature_rating: u32,
	pub method: Option<&'a str>,
	pub standard: Option<&'a str>,
	pub metric: bool,
	/// A solar string cable: its PV floor governs over the raw sizes.
	pub pv_string: bool,
}

/// A sized cable, with the derating that went into it.
pub struct CableResult {
	pub sizing: CableSizing,
	pub ambient_factor: f64,
	pub grouping_factor: f64,
	pub method_factor: f64,
	pub method_label: &'static str,
	pub combined_derating: f64,
	pub required_ampacity: f64,
}

/// A size chosen so far, and the assumptions that can later be reworded if a floor overrides it.
pub(crate) struct SizePick {
	pub(crate) size: f64,
	pub(crate) ampacity_size: f64,
	pub(crate) ampacity_display: String,
	pub(crate) voltage_drop_display: Option<String>,
	pub(crate) exceeds_tables: bool,
	pub(crate) method: SizingMethod,
	pub(crate) ampacity_note: Option<usize>,
	pub(crate) voltage_drop_note: Option<usize>,
}

/// Grouped circuits at or under one aren't derated at all, whatever the table's first row says.
fn grouping_factor_for(standard: &ElectricalStandard, grouped: f64) -> f64 {
	if grouped <= 1.0 { 1.0 } else { standard.grouping_factor(standard.grouping_count(grouped, 2.0)) }
}

/// A zero ambient factor stays zero, and NaN or negative factors count as 1, as does a grouping factor that isn't positive.
pub(crate) fn combined_derating(ambient: f64, grouping: f64, method: &InstallationMethod) -> f64 {
	let ambient = if ambient == 0.0 {
		0.0
	} else if ambient > 0.0 {
		ambient
	} else {
		1.0
	};
	let conditions = ambient * if grouping > 0.0 { grouping } else { 1.0 };
	if method.factor != 1.0 { method.factor * conditions } else { conditions }
}

fn sizing_note(notes: &mut Vec<Assumption>, text: String) -> usize {
	notes.push(Assumption { text, category: AssumptionCategory::Sizing });
	notes.len() - 1
}

fn over_table_note(required: f64, largest: &str, capacity: Option<f64>) -> String {
	let capacity = capacity.map_or_else(|| " capacity".to_string(), |amps| format!(" capacity ({}A)", number_to_string(amps)));
	format!("{}A exceeds {largest}{capacity}, the largest single conductor in the cable tables - parallel cables required", to_fixed(required, 1))
}

pub(crate) fn size_for_ampacity_metric(required: f64, rating: u32, standard: &ElectricalStandard, method: &InstallationMethod, citation: &str, notes: &mut Vec<Assumption>) -> SizePick {
	let carrying = METRIC_SIZES.iter().find(|size| metric_ampacity(standard, rating, Some(method), **size).is_some_and(|amps| amps >= required));
	if let Some(&size) = carrying {
		let display = format!("{}mm²", number_to_string(size));
		let ampacity_note = sizing_note(notes, format!("Ampacity requires {display} — {citation}"));
		if standard.id == "abyc" {
			sizing_note(notes, "ABYC E-11 publishes AWG only; metric values use the IEC 60364 equivalent table.".to_string());
		}
		return SizePick { size, ampacity_size: size, ampacity_display: display, voltage_drop_display: None, exceeds_tables: false, method: SizingMethod::Ampacity, ampacity_note: Some(ampacity_note), voltage_drop_note: None };
	}
	let largest = METRIC_SIZES.iter().rev().find_map(|size| metric_ampacity(standard, rating, Some(method), *size).map(|amps| (*size, amps)));
	let size = largest.map_or(LARGEST_METRIC_MM2, |(size, _)| size);
	sizing_note(notes, over_table_note(required, &format!("{}mm²", number_to_string(size)), largest.map(|(_, amps)| amps)));
	SizePick { size, ampacity_size: size, ampacity_display: format!("> {}mm²", number_to_string(size)), voltage_drop_display: None, exceeds_tables: true, method: SizingMethod::Ampacity, ampacity_note: None, voltage_drop_note: None }
}

pub(crate) fn size_for_ampacity_gauge(required: f64, rating: u32, standard: &ElectricalStandard, method: &InstallationMethod, citation: &str, notes: &mut Vec<Assumption>) -> SizePick {
	let carrying = AWG_SIZES.iter().position(|(gauge, _)| gauge_ampacity(standard, rating, Some(method), gauge).is_some_and(|amps| amps >= required));
	if let Some(index) = carrying {
		let (gauge, area) = AWG_SIZES[index];
		let display = gauge_with_unit(gauge);
		let ampacity_note = sizing_note(notes, format!("Ampacity requires {display} ({}mm²) — {citation}", number_to_string(math_round(area))));
		if let Some(published) = &standard.published_maximum {
			let beyond_published = AWG_SIZES.iter().position(|(gauge, _)| *gauge == published.awg).is_some_and(|last| index > last);
			if beyond_published {
				sizing_note(notes, format!("{display} is above {} AWG, the largest size {} publishes — this ampacity comes from {}.", published.awg, standard.ampacity_citation, published.extension_citation));
			}
		}
		return SizePick { size: area, ampacity_size: area, ampacity_display: display, voltage_drop_display: None, exceeds_tables: false, method: SizingMethod::Ampacity, ampacity_note: Some(ampacity_note), voltage_drop_note: None };
	}
	let largest = AWG_SIZES.iter().rev().find_map(|(gauge, area)| gauge_ampacity(standard, rating, Some(method), gauge).map(|amps| (*gauge, *area, amps)));
	let (gauge, area) = largest.map_or(LARGEST_GAUGE, |(gauge, area, _)| (gauge, area));
	let display = gauge_with_unit(gauge);
	sizing_note(notes, over_table_note(required, &display, largest.map(|(_, _, amps)| amps)));
	SizePick { size: area, ampacity_size: area, ampacity_display: format!("> {display}"), voltage_drop_display: None, exceeds_tables: true, method: SizingMethod::Ampacity, ampacity_note: None, voltage_drop_note: None }
}

/// The conductor needed to keep a round trip within the allowed drop, in mm².
fn area_for_voltage_drop(conditions: &CableConditions, standard: &ElectricalStandard) -> f64 {
	let round_trip = conditions.length_m + conditions.length_m;
	let resistivity = super::resistivity_ohm_m2_per_m(standard, conditions.temperature_rating);
	round_trip * (conditions.current * resistivity) / (conditions.voltage * (conditions.allowed_drop_percent / 100.0)) * 1_000_000.0
}

/// Raises the pick to what a voltage drop needs, in mm², and says so.
pub(crate) fn raise_for_voltage_drop(pick: &mut SizePick, needed: f64, metric: bool, notes: &mut Vec<Assumption>) {
	if metric {
		match METRIC_SIZES.iter().find(|size| **size >= needed - SIZE_TOLERANCE_MM2) {
			Some(&size) => {
				let display = format!("{}mm²", number_to_string(size));
				pick.voltage_drop_note = Some(sizing_note(notes, format!("Voltage drop requires {display}")));
				pick.voltage_drop_display = Some(display);
				if size > pick.ampacity_size {
					pick.method = SizingMethod::VoltageDrop;
					pick.size = size;
				} else if size == pick.ampacity_size {
					pick.method = SizingMethod::Both;
				}
			}
			None => {
				let rounded = math_round(needed);
				pick.voltage_drop_display = Some(format!("{}mm²", number_to_string(rounded)));
				pick.voltage_drop_note = Some(sizing_note(notes, format!("Voltage drop requires {}mm² (exceeds standard sizes)", number_to_string(rounded))));
				pick.method = SizingMethod::VoltageDrop;
				pick.size = rounded;
			}
		}
	} else {
		match AWG_SIZES.iter().find(|(_, area)| *area >= needed) {
			Some(&(gauge, area)) => {
				let display = gauge_with_unit(gauge);
				pick.voltage_drop_note = Some(sizing_note(notes, format!("Voltage drop requires {display} ({}mm²)", number_to_string(math_round(area)))));
				pick.voltage_drop_display = Some(display);
				if area > pick.ampacity_size {
					pick.method = SizingMethod::VoltageDrop;
					pick.size = area;
				} else if (area - pick.ampacity_size).abs() < SAME_GAUGE_TOLERANCE_MM2 {
					pick.method = SizingMethod::Both;
				}
			}
			None => {
				let (largest, _) = LARGEST_GAUGE;
				pick.voltage_drop_display = Some(format!("> {largest}"));
				pick.voltage_drop_note = Some(sizing_note(notes, format!("Voltage drop requires {}mm² (exceeds {largest})", number_to_string(math_round(needed)))));
				pick.method = SizingMethod::VoltageDrop;
				pick.size = needed;
			}
		}
	}
}

/// Raises the pick if voltage drop needs more, and returns the drop on the final size. A run with no length has no drop,
/// and nothing to say about it.
fn apply_voltage_drop(pick: &mut SizePick, conditions: &CableConditions, standard: &ElectricalStandard, notes: &mut Vec<Assumption>) -> Option<f64> {
	if !(conditions.length_m > 0.0) {
		return None;
	}
	sizing_note(notes, format!("Wire length: {}m (one-way)", number_to_string(conditions.length_m)));
	sizing_note(notes, "Voltage drop: round-trip path (2× one-way length)".to_string());
	sizing_note(notes, format!("Conductor resistance taken at {}°C — {}", number_to_string(conductor_temp_c(standard, conditions.temperature_rating)), standard.conductor_temp_citation));
	sizing_note(notes, format!("Allowed voltage drop: {}%", number_to_string(conditions.allowed_drop_percent)));

	let needed = area_for_voltage_drop(conditions, standard);
	raise_for_voltage_drop(pick, needed, conditions.metric, notes);
	(pick.size > 0.0).then(|| voltage_drop_percent(conditions.current, conditions.length_m, pick.size, conditions.voltage, standard, conditions.temperature_rating, 2.0))
}

/// The size being settled on, and the notes that get reworded if a floor overrides it.
#[derive(Clone, Debug, PartialEq)]
pub struct SizeChoice {
	pub size: Option<f64>,
	pub ampacity_display: Option<String>,
	pub method: SizingMethod,
	pub ampacity_note: Option<usize>,
	pub voltage_drop_note: Option<usize>,
}

/// A string cable under the floor is raised to it, and what ampacity and voltage drop asked for is reworded as superseded.
fn apply_pv_floor(choice: &mut SizeChoice, metric: bool, notes: &mut Vec<Assumption>) {
	if !choice.size.is_some_and(|size| size < PV_FLOOR_MM2) {
		return;
	}
	let floor = if metric { format!("{}mm²", number_to_string(PV_FLOOR_MM2)) } else { gauge_with_unit(PV_FLOOR_GAUGE) };
	let superseded = format!(" — raw conductor minimum, superseded by the {floor} PV solar-cable floor");
	if let Some(index) = choice.ampacity_note {
		notes[index].text = format!("{}{superseded}", notes[index].text.replace("Ampacity requires", "Ampacity alone would allow"));
	}
	if let Some(index) = choice.voltage_drop_note {
		notes[index].text = format!("{}{superseded}", notes[index].text.replace("Voltage drop requires", "Voltage drop alone would allow"));
	}
	let governs = if metric {
		format!("PV solar-cable minimum sets the final size: {floor} for MC4/UV-rated string cable (practical UV/mechanical floor — governs over the raw ampacity and voltage-drop sizes above)")
	} else {
		format!("PV solar-cable minimum sets the final size: {floor} — nearest cable at or above the {}mm² practical UV/mechanical floor for MC4 string cable (governs over the raw ampacity and voltage-drop sizes above)", number_to_string(PV_FLOOR_MM2))
	};
	sizing_note(notes, governs);
	choice.size = Some(PV_FLOOR_MM2);
	choice.ampacity_display = Some(floor);
	choice.method = SizingMethod::Ampacity;
}

/// The standard's smallest DC conductor. On metric systems that's rounded up to a real size first. Its note is always in
/// mm², even in AWG.
fn apply_standard_minimum(choice: &mut SizeChoice, metric: bool, standard: &ElectricalStandard, notes: &mut Vec<Assumption>) {
	let minimum = standard.dc_minimum_mm2;
	let floor = if metric { METRIC_SIZES.iter().find(|size| **size >= minimum).copied().unwrap_or(minimum) } else { minimum };
	if !choice.size.is_some_and(|size| size < floor) {
		return;
	}
	sizing_note(notes, format!("Minimum wire size: upgraded to {}mm²", number_to_string(floor)));
	choice.size = Some(floor);
	if metric {
		choice.ampacity_display = Some(format!("{}mm²", number_to_string(floor)));
	} else if let Some((gauge, _)) = AWG_SIZES.iter().find(|(_, area)| *area >= floor) {
		choice.ampacity_display = Some(gauge_with_unit(gauge));
	}
	choice.method = SizingMethod::Ampacity;
}

/// Raises a size to the floors that apply: the PV cable's, for a string, and then the standard's.
pub fn apply_size_floors(choice: &mut SizeChoice, pv_string: bool, metric: bool, standard: &ElectricalStandard, notes: &mut Vec<Assumption>) {
	if pv_string {
		apply_pv_floor(choice, metric, notes);
	}
	apply_standard_minimum(choice, metric, standard, notes);
}

/// What the final size carries. This reads the metric table even when sizing in AWG: the next metric size up stands in.
fn derated_ampacity_of(size: f64, conditions: &CableConditions, standard: &ElectricalStandard, method: &InstallationMethod, combined: f64) -> Option<f64> {
	let stand_in = METRIC_SIZES.iter().find(|metric| **metric >= size - SIZE_TOLERANCE_MM2)?;
	metric_ampacity(standard, conditions.temperature_rating, Some(method), *stand_in).map(|amps| combined * amps)
}

/// Sizes a cable from its conditions alone.
pub fn size_cable(conditions: &CableConditions) -> CableResult {
	let standard = standard_or_default(conditions.standard);
	let method = standard.installation_method(conditions.method);
	let rating = conditions.temperature_rating;

	let ambient_factor = if conditions.ambient_c != 30.0 { standard.ambient_factor_for_rating(conditions.ambient_c, rating) } else { 1.0 };
	let grouping_factor = grouping_factor_for(standard, conditions.grouped);
	let combined = combined_derating(ambient_factor, grouping_factor, method);
	let required = if combined != 1.0 { conditions.current / combined } else { conditions.current };

	let citation = method.ampacity.as_ref().map_or(standard.ampacity_citation, |own| own.citation);
	let mut notes = Vec::with_capacity(4);
	let mut pick = if conditions.metric {
		size_for_ampacity_metric(required, rating, standard, method, citation, &mut notes)
	} else {
		size_for_ampacity_gauge(required, rating, standard, method, citation, &mut notes)
	};
	let drop_percent = apply_voltage_drop(&mut pick, conditions, standard, &mut notes);
	let mut choice = SizeChoice { size: Some(pick.size), ampacity_display: Some(pick.ampacity_display), method: pick.method, ampacity_note: pick.ampacity_note, voltage_drop_note: pick.voltage_drop_note };
	apply_size_floors(&mut choice, conditions.pv_string, conditions.metric, standard, &mut notes);
	pick.size = choice.size.expect("a floor only raises a size");
	pick.ampacity_display = choice.ampacity_display.expect("a floor only rewords a display");
	pick.method = choice.method;

	let over_limit = drop_percent.filter(|percent| *percent > conditions.allowed_drop_percent);
	let unit = if conditions.metric { "mm2" } else { "AWG" };
	let display = if pick.exceeds_tables { pick.ampacity_display.clone() } else { format_wire_size(pick.size, Some(unit)) };
	let sizing = CableSizing {
		suggested_size: Some(pick.size),
		suggested_unit: unit,
		suggested_size_display: Some(display),
		exceeds_max_capacity: pick.exceeds_tables,
		ampacity: derated_ampacity_of(pick.size, conditions, standard, method, combined),
		voltage_drop_percent: drop_percent,
		current_amps: Some(conditions.current),
		current_source: CurrentSource::DeviceRating,
		raw_fuse_rating: None,
		assumptions: notes,
		warning: over_limit.map(|percent| format!("Voltage drop {}% exceeds {}% limit", to_fixed(percent, 1), number_to_string(conditions.allowed_drop_percent))),
		is_under_sized: over_limit.is_some(),
		sizing_method: pick.method,
		ampacity_size_display: Some(pick.ampacity_display),
		voltage_drop_size_display: pick.voltage_drop_display,
		minimum_size_display: None,
		minimum_size_label: None,
		is_manufacturer_override: false,
	};
	CableResult { sizing, ambient_factor, grouping_factor, method_factor: method.factor, method_label: method.label, combined_derating: combined, required_ampacity: required }
}
