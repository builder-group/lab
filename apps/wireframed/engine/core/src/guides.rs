//! The calculators' guides. Each takes what the user typed and shows the working behind the sizes.

use serde::{Deserialize, Serialize};

use crate::fuse_ladders::{ladder_for_family, rating_at_or_above};
use crate::wire_sizing::cable::{CableConditions, CableSizing, size_cable};
use crate::wire_sizing::{AWG_SIZES, BufferArgs, METRIC_SIZES, SizingBuffers, cold_voc_multiplier, conductor_ampacity, conductor_temp_c, gauge_with_unit, standard_or_default, voltage_drop_percent};
use crate::jsinterop::{math_round, number_to_string};

/// A wire should carry just over its fuse's rating, so that the fuse blows first.
const FUSE_WIRE_MARGIN: f64 = 1.025;

/// What an inverter draws from its battery over its rated output.
const INVERTER_LOSS_FACTOR: f64 = 1.1;

/// What DC-DC chargers are assumed to pass on.
const CONVERTER_EFFICIENCY: f64 = 0.87;

/// Any unit but `"AWG"`, or none, sizes in mm².
fn is_metric(preferred_unit: Option<&str>) -> bool {
	preferred_unit != Some("AWG")
}

/// The larger, with a NaN first argument taking the second. `f64::max` leaves which zero wins unspecified.
fn larger(a: f64, b: f64) -> f64 {
	if a.is_nan() || a < b { b } else { a }
}

/// The nearest American gauge a metric size can be swapped for: the first at least 90% of its area.
fn nearest_gauge(mm2: f64) -> Option<&'static str> {
	let wanted = mm2 * 0.9;
	AWG_SIZES.iter().find(|(_, area)| *area >= wanted).map(|(gauge, _)| *gauge)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuideFuseArgs {
	pub amps: f64,
	pub continuous: bool,
	pub families: Vec<String>,
	#[serde(default)]
	pub installation_standard: Option<String>,
	#[serde(default)]
	pub buffers: Option<BufferArgs>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FamilyFuse {
	pub family: String,
	pub rating: f64,
	pub at_max: bool,
	pub under_min: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FuseGuide {
	pub circuit_current: f64,
	pub design_current: f64,
	pub load_multiplier: f64,
	pub families: Vec<FamilyFuse>,
}

pub fn guide_fuse_size(args: &GuideFuseArgs) -> FuseGuide {
	let buffers = SizingBuffers::from_args(args.buffers.as_ref());
	let load_multiplier = if args.continuous { buffers.continuous } else { buffers.non_continuous };
	let design_current = args.amps * load_multiplier;
	let families = args
		.families
		.iter()
		.map(|family| {
			let pick = rating_at_or_above(design_current, ladder_for_family(family, args.installation_standard.as_deref()));
			FamilyFuse { family: family.clone(), rating: pick.rating, at_max: pick.above_top, under_min: pick.below_bottom }
		})
		.collect();
	FuseGuide { circuit_current: args.amps, design_current, load_multiplier, families }
}

/// The conditions every cable in a fused circuit shares.
struct LegConditions<'a> {
	ambient_c: f64,
	allowed_drop_percent: f64,
	temperature_rating: u32,
	standard: Option<&'a str>,
	metric: bool,
	continuous_buffer: f64,
}

/// One leg of a circuit: a fuse, and a cable the fuse protects.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CircuitLeg {
	pub voltage: f64,
	pub current: f64,
	pub current_label: String,
	pub design_current: f64,
	pub length_m: f64,
	#[serde(rename = "roundTripLengthM")]
	pub round_trip_length_m: f64,
	pub allowed_voltage_drop: f64,
	#[serde(rename = "voltageDropConductorTempC")]
	pub voltage_drop_conductor_temp_c: f64,
	pub voltage_drop_conductor_temp_citation: &'static str,
	pub cable: CableSizing,
	pub fuse: FamilyFuse,
}

/// The fuse covers the buffered current, and the cable has to be good for that or for what the fuse lets through. A leg
/// carrying nothing ignores its fuse.
fn circuit_leg(voltage: f64, current: f64, current_label: String, family: &str, length_m: f64, conditions: &LegConditions) -> CircuitLeg {
	let buffered = current * conditions.continuous_buffer;
	let fuse = rating_at_or_above(buffered, ladder_for_family(family, conditions.standard));
	let fuse_current = if current > 0.0 { (fuse.rating * FUSE_WIRE_MARGIN).ceil() } else { 0.0 };
	let design_current = larger(buffered.ceil(), fuse_current);
	let cable = size_cable(&CableConditions {
		current: design_current,
		voltage,
		length_m,
		allowed_drop_percent: conditions.allowed_drop_percent,
		ambient_c: conditions.ambient_c,
		grouped: 1.0,
		temperature_rating: conditions.temperature_rating,
		method: None,
		standard: conditions.standard,
		metric: conditions.metric,
		pv_string: false,
	});
	let standard = standard_or_default(conditions.standard);
	CircuitLeg {
		voltage,
		current,
		current_label,
		design_current,
		length_m,
		round_trip_length_m: length_m + length_m,
		allowed_voltage_drop: conditions.allowed_drop_percent,
		voltage_drop_conductor_temp_c: conductor_temp_c(standard, conditions.temperature_rating),
		voltage_drop_conductor_temp_citation: standard.conductor_temp_citation,
		cable: cable.sizing,
		fuse: FamilyFuse { family: family.to_string(), rating: fuse.rating, at_max: fuse.above_top, under_min: fuse.below_bottom },
	}
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuideCircuitArgs {
	pub amps: f64,
	pub voltage: f64,
	pub temperature_rating: u32,
	#[serde(rename = "ambientC")]
	pub ambient_c: f64,
	pub length_m: f64,
	pub allowed_voltage_drop: f64,
	#[serde(default)]
	pub installation_standard: Option<String>,
	pub fuse_family: String,
	#[serde(default)]
	pub preferred_unit: Option<String>,
	#[serde(default)]
	pub buffers: Option<BufferArgs>,
}

pub fn guide_circuit(args: &GuideCircuitArgs) -> CircuitLeg {
	let conditions = LegConditions {
		ambient_c: args.ambient_c,
		allowed_drop_percent: args.allowed_voltage_drop,
		temperature_rating: args.temperature_rating,
		standard: args.installation_standard.as_deref(),
		metric: is_metric(args.preferred_unit.as_deref()),
		continuous_buffer: SizingBuffers::from_args(args.buffers.as_ref()).continuous,
	};
	circuit_leg(args.voltage, args.amps, format!("{}A", number_to_string(args.amps)), &args.fuse_family, args.length_m, &conditions)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuideInverterArgs {
	pub continuous_watts: f64,
	pub bank_voltage: f64,
	pub temperature_rating: u32,
	#[serde(rename = "ambientC")]
	pub ambient_c: f64,
	pub length_m: f64,
	pub allowed_voltage_drop: f64,
	#[serde(default)]
	pub installation_standard: Option<String>,
	pub fuse_family: String,
	#[serde(default)]
	pub preferred_unit: Option<String>,
	#[serde(default)]
	pub buffers: Option<BufferArgs>,
}

pub fn guide_inverter(args: &GuideInverterArgs) -> CircuitLeg {
	let conditions = LegConditions {
		ambient_c: args.ambient_c,
		allowed_drop_percent: args.allowed_voltage_drop,
		temperature_rating: args.temperature_rating,
		standard: args.installation_standard.as_deref(),
		metric: is_metric(args.preferred_unit.as_deref()),
		continuous_buffer: SizingBuffers::from_args(args.buffers.as_ref()).continuous,
	};
	let (watts, voltage) = (args.continuous_watts, args.bank_voltage);
	let drawn = (watts / voltage * INVERTER_LOSS_FACTOR).ceil();
	let current = if watts > 0.0 && drawn > 0.0 && drawn.is_finite() { drawn } else { 0.0 };
	let label = format!("{}W at {}V = {}A", number_to_string(watts), number_to_string(voltage), number_to_string(current));
	circuit_leg(voltage, current, label, &args.fuse_family, args.length_m, &conditions)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuideDcDcArgs {
	pub charger_amps: f64,
	pub input_voltage: f64,
	pub output_voltage: f64,
	pub temperature_rating: u32,
	#[serde(rename = "ambientC")]
	pub ambient_c: f64,
	#[serde(rename = "inputLengthM")]
	pub input_length_m: f64,
	#[serde(rename = "outputLengthM")]
	pub output_length_m: f64,
	pub allowed_voltage_drop: f64,
	#[serde(default)]
	pub installation_standard: Option<String>,
	pub input_family: String,
	pub output_family: String,
	#[serde(default)]
	pub preferred_unit: Option<String>,
	#[serde(default)]
	pub buffers: Option<BufferArgs>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DcDcGuide {
	pub input: CircuitLeg,
	pub output: CircuitLeg,
	pub load_multiplier: f64,
}

/// The battery system a voltage reads as: 12.8 is a 12 V system. Over 60 V or under 6 V isn't one.
fn nominal_system_voltage(voltage: f64) -> Option<f64> {
	if !(voltage > 0.0) || voltage > 60.0 {
		return None;
	}
	const FROM: [(f64, f64); 5] = [(40.0, 48.0), (30.0, 36.0), (20.0, 24.0), (9.0, 12.0), (6.0, 6.0)];
	FROM.iter().find(|(from, _)| voltage >= *from).map(|(_, nominal)| *nominal)
}

/// What the input side of a charger draws for its rated output, at its assumed efficiency.
fn converter_input_current(rated_output: f64, input_nominal: f64, output_nominal: f64) -> f64 {
	math_round(rated_output * output_nominal / (input_nominal * CONVERTER_EFFICIENCY) * 10.0) / 10.0
}

/// Each side of a charger is its own circuit. A rating that isn't positive leaves both sides unlabelled and carrying nothing.
pub fn guide_dcdc(args: &GuideDcDcArgs) -> DcDcGuide {
	let buffers = SizingBuffers::from_args(args.buffers.as_ref());
	let conditions = LegConditions {
		ambient_c: args.ambient_c,
		allowed_drop_percent: args.allowed_voltage_drop,
		temperature_rating: args.temperature_rating,
		standard: args.installation_standard.as_deref(),
		metric: is_metric(args.preferred_unit.as_deref()),
		continuous_buffer: buffers.continuous,
	};
	let rated = args.charger_amps;
	let rated_text = number_to_string(rated);
	let nominals = nominal_system_voltage(args.input_voltage).zip(nominal_system_voltage(args.output_voltage));
	let (input_current, input_label) = match nominals {
		_ if !(rated > 0.0) => (0.0, String::new()),
		Some((input, output)) => {
			let drawn = converter_input_current(rated, input, output);
			(drawn, format!("{}A in ({}V × {rated_text}A ÷ ({}V × {}))", number_to_string(drawn), number_to_string(output), number_to_string(input), number_to_string(CONVERTER_EFFICIENCY)))
		}
		None => (rated, format!("{rated_text}A")),
	};
	let (output_current, output_label) = match nominals {
		_ if !(rated > 0.0) => (0.0, String::new()),
		Some((input, output)) if (input - output).abs() >= 0.5 => (rated, format!("{rated_text}A out")),
		_ => (rated, format!("{rated_text}A")),
	};
	DcDcGuide {
		input: circuit_leg(args.input_voltage, input_current, input_label, &args.input_family, args.input_length_m, &conditions),
		output: circuit_leg(args.output_voltage, output_current, output_label, &args.output_family, args.output_length_m, &conditions),
		load_multiplier: buffers.continuous,
	}
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuideSolarArrayArgs {
	pub panel_watts: f64,
	pub vmp: f64,
	pub imp: f64,
	pub voc: f64,
	pub isc: f64,
	pub count: usize,
	pub series: usize,
	pub system_voltage: u32,
	#[serde(rename = "siteMinTempC")]
	pub site_min_temp_c: f64,
	pub temperature_rating: u32,
	#[serde(rename = "ambientC")]
	pub ambient_c: f64,
	pub length_m: f64,
	pub allowed_voltage_drop: f64,
	#[serde(default)]
	pub installation_standard: Option<String>,
	#[serde(default)]
	pub preferred_unit: Option<String>,
	#[serde(default)]
	pub splits: Vec<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SolarSplit {
	pub series: usize,
	pub parallel: usize,
	pub string_voc: f64,
	pub cold_voc: f64,
	pub string_isc: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SolarGuide {
	pub parallel_strings: usize,
	pub cold_voc_factor: f64,
	pub string_voc: f64,
	pub cold_voc: f64,
	pub total_isc: f64,
	pub total_imp: f64,
	pub total_wattage: f64,
	pub charging_voltage: f64,
	pub required_charge_current: f64,
	pub pv_multiplier: f64,
	pub pv_design_current: f64,
	pub string_vmp: f64,
	#[serde(rename = "voltageDropConductorTempC")]
	pub voltage_drop_conductor_temp_c: f64,
	pub voltage_drop_conductor_temp_citation: &'static str,
	pub cable: CableSizing,
	pub cable_design_current: f64,
	pub array_ocpd: f64,
	pub array_ocpd_at_max: bool,
	pub string_fuse: f64,
	pub string_fuse_at_max: bool,
	pub string_fuse_needed: bool,
	pub splits: Vec<SolarSplit>,
}

/// NEC 690.8: 125% for sustained sun on top of 125% for irradiance above STC.
const PV_MULTIPLIER: f64 = 1.5625;

/// The current a panel's short circuit is assumed to reach when all that's known is its operating current.
const ISC_OVER_IMP: f64 = 1.06;

/// More strings than this need a fuse each, because a shorted string can be fed by more than one other.
const STRINGS_WITHOUT_FUSES: usize = 2;

fn positive(value: f64) -> Option<f64> {
	Some(value).filter(|value| *value > 0.0)
}

/// A panel's maximum power voltage when it isn't given: from its Voc, or else typical for its size.
fn estimated_vmp(voc: Option<f64>, watts: f64) -> f64 {
	match voc {
		Some(voc) => voc * 0.82,
		None if watts <= 200.0 => 18.5,
		None if watts <= 330.0 => 31.0,
		None if watts <= 500.0 => 34.0,
		None => 42.0,
	}
}

/// How identical panels split into strings, and what that gives. Only positive panel figures count: a missing or
/// non-positive current is worked out from the others. Watts add up one panel at a time, which rounding can see.
struct ArrayLayout {
	series: usize,
	parallel: usize,
	string_voc: f64,
	total_isc: Option<f64>,
	total_imp: Option<f64>,
	panel_isc: Option<f64>,
	total_watts: f64,
}

fn array_layout(args: &GuideSolarArrayArgs, series: usize) -> ArrayLayout {
	let count = args.count;
	if count == 0 {
		return ArrayLayout { series: 0, parallel: 0, string_voc: 0.0, total_isc: None, total_imp: None, panel_isc: None, total_watts: -0.0 };
	}
	let per_string = if series == 0 { 1 } else { series.min(count) };
	let parallel = count.div_ceil(per_string);

	let (watts, vmp, imp, voc, isc) = (positive(args.panel_watts), positive(args.vmp), positive(args.imp), positive(args.voc), positive(args.isc));
	let from_power = watts.and_then(|watts| match vmp {
		Some(vmp) => Some(watts / vmp),
		None => positive(estimated_vmp(voc, watts)).map(|vmp| watts / vmp),
	});
	let panel_isc = isc.or(imp.map(|imp| imp * ISC_OVER_IMP)).or(from_power.map(|current| current * ISC_OVER_IMP));
	let panel_imp = imp.or(from_power);
	let total_watts = match watts {
		Some(watts) => (0..count).fold(-0.0, |total, _| total + watts),
		None => -0.0,
	};
	let in_parallel = parallel as f64;
	ArrayLayout {
		series: per_string,
		parallel,
		string_voc: voc.map_or(0.0, |voc| voc * per_string as f64),
		total_isc: panel_isc.map(|current| current * in_parallel),
		total_imp: panel_imp.map(|current| current * in_parallel),
		panel_isc,
		total_watts,
	}
}

/// The voltage a battery system charges at: its row if within 10% of one, the closest such row, or else in proportion
/// to a 12 V system's. Ties keep the first.
pub(crate) fn charging_voltage(system_voltage: f64) -> f64 {
	const ROWS: [(f64, f64); 3] = [(12.0, 14.4), (24.0, 28.8), (48.0, 57.6)];
	let off_by = |nominal: f64| (system_voltage / nominal - 1.0).abs();
	let closest = ROWS.iter().filter(|(nominal, _)| off_by(*nominal) <= 0.1).fold(None, |best: Option<&(f64, f64)>, row| match best {
		Some(best) if off_by(row.0) >= off_by(best.0) => Some(best),
		_ => Some(row),
	});
	closest.map_or(system_voltage * 14.4 / 12.0, |(_, charging)| *charging)
}

pub fn guide_solar_array(args: &GuideSolarArrayArgs) -> SolarGuide {
	let layout = array_layout(args, args.series);
	let cold_voc_factor = cold_voc_multiplier(args.site_min_temp_c);
	let standard_id = args.installation_standard.as_deref();

	let total_isc = layout.total_isc.unwrap_or(0.0);
	let pv_design_current = total_isc * PV_MULTIPLIER;
	let array_fuse = rating_at_or_above(pv_design_current, ladder_for_family("pv-mcb", standard_id));
	let string_fuse = rating_at_or_above(layout.panel_isc.map_or(0.0, |current| current * PV_MULTIPLIER), ladder_for_family("mc4", standard_id));
	let string_vmp = larger(args.vmp * layout.series as f64, 0.0);
	// A breaker off the top of its ladder can't set the cable's size.
	let cable_design_current = if total_isc > 0.0 && !array_fuse.above_top { larger(pv_design_current, (array_fuse.rating * FUSE_WIRE_MARGIN).ceil()) } else { pv_design_current };

	let cable = size_cable(&CableConditions {
		current: cable_design_current,
		voltage: string_vmp,
		length_m: if string_vmp > 0.0 { args.length_m } else { 0.0 },
		allowed_drop_percent: args.allowed_voltage_drop,
		ambient_c: args.ambient_c,
		grouped: 1.0,
		temperature_rating: args.temperature_rating,
		method: None,
		standard: standard_id,
		metric: is_metric(args.preferred_unit.as_deref()),
		pv_string: true,
	});
	let standard = standard_or_default(standard_id);
	let charging_voltage = charging_voltage(f64::from(args.system_voltage));
	let splits = args
		.splits
		.iter()
		.map(|series| {
			let split = array_layout(args, *series);
			SolarSplit {
				series: split.series,
				parallel: split.parallel,
				string_voc: split.string_voc,
				cold_voc: cold_voc_factor * split.string_voc,
				string_isc: split.total_isc.unwrap_or(0.0),
			}
		})
		.collect();

	SolarGuide {
		parallel_strings: layout.parallel,
		cold_voc_factor,
		string_voc: layout.string_voc,
		cold_voc: cold_voc_factor * layout.string_voc,
		total_isc,
		total_imp: layout.total_imp.unwrap_or(0.0),
		total_wattage: layout.total_watts,
		charging_voltage,
		required_charge_current: (layout.total_watts / charging_voltage).ceil(),
		pv_multiplier: PV_MULTIPLIER,
		pv_design_current,
		string_vmp,
		voltage_drop_conductor_temp_c: conductor_temp_c(standard, args.temperature_rating),
		voltage_drop_conductor_temp_citation: standard.conductor_temp_citation,
		cable: cable.sizing,
		cable_design_current,
		array_ocpd: array_fuse.rating,
		array_ocpd_at_max: array_fuse.above_top,
		string_fuse: string_fuse.rating,
		string_fuse_at_max: string_fuse.above_top,
		string_fuse_needed: layout.parallel > STRINGS_WITHOUT_FUSES,
		splits,
	}
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuideWireSizeArgs {
	pub amps: f64,
	pub voltage: f64,
	pub length_m: f64,
	pub allowed_voltage_drop: f64,
	pub temperature_rating: u32,
	pub ambient_c: f64,
	pub grouped_circuits: f64,
	#[serde(default)]
	pub installation_method: Option<String>,
	#[serde(default)]
	pub installation_standard: Option<String>,
	pub continuous: bool,
	#[serde(default)]
	pub preferred_unit: Option<String>,
	#[serde(default)]
	pub fuse_rating: Option<f64>,
	#[serde(default)]
	pub buffers: Option<BufferArgs>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WireGuideRow {
	pub mm2: f64,
	pub label: String,
	pub awg: Option<String>,
	pub base_ampacity: Option<f64>,
	pub derated_ampacity: Option<f64>,
	pub passes_ampacity: bool,
	pub voltage_drop_volts: f64,
	pub voltage_drop_percent: f64,
	pub passes_voltage_drop: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WireGuide {
	pub circuit_current: f64,
	pub design_current: f64,
	pub load_multiplier: f64,
	#[serde(default)]
	pub fuse_rating: Option<f64>,
	pub design_current_from_fuse: bool,
	pub ambient_factor: f64,
	pub grouping_factor: f64,
	pub method_factor: f64,
	pub method_label: &'static str,
	pub combined_derating: f64,
	pub required_ampacity: f64,
	#[serde(rename = "roundTripLengthM")]
	pub round_trip_length_m: f64,
	#[serde(rename = "voltageDropConductorTempC")]
	pub voltage_drop_conductor_temp_c: f64,
	pub voltage_drop_conductor_temp_citation: &'static str,
	pub sizing: CableSizing,
	pub recommended_awg: Option<String>,
	pub rows: Vec<WireGuideRow>,
}

pub fn guide_wire_size(args: &GuideWireSizeArgs) -> WireGuide {
	let buffers = SizingBuffers::from_args(args.buffers.as_ref());
	let load_multiplier = if args.continuous { buffers.continuous } else { buffers.non_continuous };
	let draw_current = (args.amps * load_multiplier).ceil();
	let fuse_rating = args.fuse_rating.filter(|rating| *rating > 0.0 && rating.is_finite());
	let fuse_current = fuse_rating.filter(|_| args.amps > 0.0).map_or(0.0, |rating| (rating * FUSE_WIRE_MARGIN).ceil());
	let design_current = larger(draw_current, fuse_current);

	let metric = is_metric(args.preferred_unit.as_deref());
	let standard = standard_or_default(args.installation_standard.as_deref());
	let method = standard.installation_method(args.installation_method.as_deref());
	let cable = size_cable(&CableConditions {
		current: design_current,
		voltage: args.voltage,
		length_m: args.length_m,
		allowed_drop_percent: args.allowed_voltage_drop,
		ambient_c: args.ambient_c,
		grouped: args.grouped_circuits,
		temperature_rating: args.temperature_rating,
		method: args.installation_method.as_deref(),
		standard: args.installation_standard.as_deref(),
		metric,
		pv_string: false,
	});

	let row = |mm2: f64, label: String, awg: Option<String>| {
		let base_ampacity = conductor_ampacity(mm2, args.temperature_rating, metric, standard, Some(method));
		let derated_ampacity = base_ampacity.map(|amps| amps * cable.combined_derating);
		let percent = voltage_drop_percent(design_current, args.length_m, mm2, args.voltage, standard, args.temperature_rating, 2.0);
		WireGuideRow {
			mm2,
			label,
			awg,
			base_ampacity,
			derated_ampacity,
			passes_ampacity: derated_ampacity.is_some_and(|amps| design_current <= amps),
			voltage_drop_volts: args.voltage * (percent / 100.0),
			voltage_drop_percent: percent,
			passes_voltage_drop: args.allowed_voltage_drop >= percent,
		}
	};
	let rows = if metric {
		METRIC_SIZES.iter().map(|mm2| row(*mm2, format!("{}mm²", number_to_string(*mm2)), nearest_gauge(*mm2).map(str::to_string))).collect()
	} else {
		AWG_SIZES
			.iter()
			.map(|(gauge, area)| {
				let label = gauge_with_unit(gauge);
				row(*area, label.clone(), Some(label))
			})
			.collect()
	};
	let recommended_awg = if metric {
		cable.sizing.suggested_size.and_then(nearest_gauge).map(str::to_string)
	} else {
		cable.sizing.suggested_size_display.clone()
	};

	WireGuide {
		circuit_current: args.amps,
		design_current,
		load_multiplier,
		fuse_rating,
		design_current_from_fuse: fuse_current > draw_current,
		ambient_factor: cable.ambient_factor,
		grouping_factor: cable.grouping_factor,
		method_factor: cable.method_factor,
		method_label: cable.method_label,
		combined_derating: cable.combined_derating,
		required_ampacity: cable.required_ampacity,
		round_trip_length_m: args.length_m + args.length_m,
		voltage_drop_conductor_temp_c: conductor_temp_c(standard, args.temperature_rating),
		voltage_drop_conductor_temp_citation: standard.conductor_temp_citation,
		sizing: cable.sizing,
		recommended_awg,
		rows,
	}
}
