//! What the engine calls each property, and how to recognise one in a node's panel. Rows stay sorted: lookups binary-search
//! them.

/// How to find a concept's property. Tried in this order: `exact_ids`, then any group of `name_all_of` whose fragments
/// are all in the lowercased name, then any of `name_any` in the name, then any of `value_any` in the value as text. The two name
/// steps skip properties with `name_excludes` in the name or `value_excludes` in the value as text.
pub struct Concept {
	pub name: &'static str,
	pub name_any: &'static [&'static str],
	pub name_all_of: &'static [&'static [&'static str]],
	pub name_excludes: &'static [&'static str],
	pub value_any: &'static [&'static str],
	pub value_excludes: &'static [&'static str],
	pub exact_ids: &'static [&'static str],
	pub range_low_ids: &'static [&'static str],
	pub range_high_ids: &'static [&'static str],
	pub kind: u8,
}

/// Property ids by constant name, sorted by name.
pub const PROPERTY_IDS: [(&str, &str); 52] = [
	("AC_CHARGER_CHARGE_CURRENT", "ac-charger-charge-current"),
	("AC_INPUT_VOLTAGE", "ac-input-voltage"),
	("AC_INPUT_VOLTAGE_MAX", "ac-input-voltage-max"),
	("AC_INPUT_VOLTAGE_MIN", "ac-input-voltage-min"),
	("AC_OUTPUT_CURRENT", "ac-output-current"),
	("AC_OUTPUT_VOLTAGE", "ac-output-voltage"),
	("AC_OUTPUT_VOLTAGE_MAX", "ac-output-voltage-max"),
	("AC_OUTPUT_VOLTAGE_MIN", "ac-output-voltage-min"),
	("ALTERNATOR_CHARGE_CURRENT", "alternator-charge-current"),
	("APPARENT_POWER", "apparent-power"),
	("CAPACITY", "capacity"),
	("CHARGE_CURRENT", "charge-current"),
	("CHEMISTRY", "chemistry"),
	("CONTINUOUS_POWER", "continuous-power"),
	("CONTROL_POWER", "control-power"),
	("DC_INPUT_VOLTAGE", "dc-input-voltage"),
	("DC_INPUT_VOLTAGE_MAX", "dc-input-voltage-max"),
	("DC_INPUT_VOLTAGE_MIN", "dc-input-voltage-min"),
	("DC_OUTPUT_VOLTAGE", "dc-output-voltage"),
	("DC_OUTPUT_VOLTAGE_MAX", "dc-output-voltage-max"),
	("DC_OUTPUT_VOLTAGE_MIN", "dc-output-voltage-min"),
	("GALVANIC_ISOLATION", "galvanic-isolation"),
	("IMP", "imp"),
	("INTEGRATED_BMS", "integrated-bms"),
	("INTEGRATED_FUSE_RATING", "integrated-fuse-rating"),
	("ISC", "isc"),
	("MAX_CHARGE_CURRENT", "max-charge-current"),
	("MAX_CIRCUIT_RATING", "max-circuit-rating"),
	("MAX_CONTINUOUS_DISCHARGE", "max-continuous-discharge"),
	("MAX_PV_ISC", "max-pv-isc"),
	("MAX_PV_POWER", "max-pv-power"),
	("MAX_PV_VOC", "max-pv-voc"),
	("MAX_RATING", "max-rating"),
	("MAX_VOLTAGE", "max-voltage"),
	("NEUTRAL_EARTH_BOND", "neutral-earth-bond"),
	("OUTPUTS", "outputs"),
	("POLES", "poles"),
	("RATED_CURRENT", "rated-current"),
	("RATED_POWER", "rated-power"),
	("RCD_TYPE", "type"),
	("RESIDUAL_CURRENT", "residual-current"),
	("SHUNT_RATING", "shunt-rating"),
	("SOLAR_CHARGE_CURRENT", "solar-charge-current"),
	("STARTING_CURRENT", "starting-current"),
	("SURGE_POWER", "surge-power"),
	("SYSTEM_VOLTAGE", "system-voltage"),
	("SYSTEM_VOLTAGE_MAX", "system-voltage-max"),
	("SYSTEM_VOLTAGE_MIN", "system-voltage-min"),
	("TRANSFER_SWITCH_RATING", "transfer-switch-rating"),
	("TRIP_CURVE", "trip-curve"),
	("VMP", "vmp"),
	("VOC", "voc"),
];

/// Sorted by name.
pub const CONCEPTS: [Concept; 42] = [
	Concept { name: "AC_OUTPUT_VOLTAGE", name_any: &["ac voltage", "output voltage"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["ac-voltage", "ac-output-voltage"], range_low_ids: &["ac-output-voltage-min"], range_high_ids: &["ac-output-voltage-max"], kind: 0 },
	Concept { name: "AC_VOLTAGE", name_any: &["ac voltage", "ac input", "output voltage"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["ac-input-voltage", "ac-output-voltage"], range_low_ids: &["ac-input-voltage-min", "ac-output-voltage-min"], range_high_ids: &["ac-input-voltage-max", "ac-output-voltage-max"], kind: 0 },
	Concept { name: "ANY_VOLTAGE", name_any: &["voltage"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["voltage", "ac-output-voltage", "ac-input-voltage", "dc-output-voltage", "dc-input-voltage", "system-voltage"], range_low_ids: &["system-voltage-min", "ac-input-voltage-min", "ac-output-voltage-min", "dc-input-voltage-min", "dc-output-voltage-min"], range_high_ids: &["system-voltage-max", "ac-input-voltage-max", "ac-output-voltage-max", "dc-input-voltage-max", "dc-output-voltage-max"], kind: 0 },
	Concept { name: "APPARENT_POWER", name_any: &["apparent"], name_all_of: &[], name_excludes: &[], value_any: &["va"], value_excludes: &[], exact_ids: &["apparent-power"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "BATTERY_CAPACITY_AH", name_any: &["capacity", "amp hour", "ah"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["capacity", "ah"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "BATTERY_MAX_CHARGE", name_any: &["max charge current", "max charge"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["max-charge-current", "max-charge"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "BATTERY_MAX_DISCHARGE", name_any: &["max discharge", "continuous discharge"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["max-continuous-discharge", "max-discharge", "peak-discharge"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "CHARGER_OUTPUT_CURRENT", name_any: &["charger current", "charge current", "rated charge", "output current", "alternator charge"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["charge-current", "ac-charger-charge-current", "alternator-charge-current", "charger-current", "rated-charge-current", "rated-output-current", "max-charge-current", "output-current", "rated-current"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "CHEMISTRY", name_any: &["chemistry"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["chemistry"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "CONTROL_POWER", name_any: &[], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["control-power"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "DCDC_INPUT_VOLTAGE", name_any: &["input voltage"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["dc-input-voltage"], range_low_ids: &["dc-input-voltage-min"], range_high_ids: &["dc-input-voltage-max"], kind: 0 },
	Concept { name: "DCDC_OUTPUT_VOLTAGE", name_any: &["output voltage"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["dc-output-voltage"], range_low_ids: &["dc-output-voltage-min"], range_high_ids: &["dc-output-voltage-max"], kind: 0 },
	Concept { name: "DC_SYSTEM_VOLTAGE", name_any: &["system voltage", "nominal voltage", "dc voltage", "battery voltage"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["system-voltage", "nominal-voltage", "dc-input-voltage", "supported-voltage"], range_low_ids: &["system-voltage-min", "dc-input-voltage-min"], range_high_ids: &["system-voltage-max", "dc-input-voltage-max"], kind: 0 },
	Concept { name: "DEVICE_RATED_CURRENT", name_any: &[], name_all_of: &[&["rated", "current"], &["charge", "current"]], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["rated-current", "charge-current", "ac-charger-charge-current", "alternator-charge-current"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "DEVICE_VOLTAGE", name_any: &["dc input voltage", "system voltage", "dc voltage", "nominal voltage"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["dc-input-voltage", "system-voltage", "nominal-voltage", "supported-voltage"], range_low_ids: &["dc-input-voltage-min", "system-voltage-min"], range_high_ids: &["dc-input-voltage-max", "system-voltage-max"], kind: 0 },
	Concept { name: "DISPLAY_CAPACITY", name_any: &["capacity", "ah"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["capacity", "ah"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "DISPLAY_CURRENT", name_any: &["current", "amp"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["rated-current", "charge-current"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "DISPLAY_WATTAGE", name_any: &["watt", "power"], name_all_of: &[], name_excludes: &["control power"], value_any: &[], value_excludes: &[], exact_ids: &["continuous-power", "rated-power", "wattage"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "DISTRIBUTOR_FUSE_COUNT", name_any: &[], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["fuse-count"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "DISTRIBUTOR_MAX_FUSES", name_any: &[], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["max-fuses"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "EFFICIENCY", name_any: &["efficiency"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["efficiency"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "FUSE_MAX_SERIES", name_any: &["max series fuse", "max fuse"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["max-series-fuse"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "FUSE_RATED_CURRENT", name_any: &[], name_all_of: &[&["rated", "current"]], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["rated-current", "rating"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "FUSE_SIZING_INPUT_CURRENT", name_any: &[], name_all_of: &[&["rated", "current"], &["rated", "amp"]], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["rated-current", "rated-charge-current", "solar-charge-current", "charge-current", "ac-charger-charge-current", "alternator-charge-current", "charger-current", "rated-output-current", "output-current", "max-current"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "INTEGRATED_FUSE_RATING", name_any: &[], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["integrated-fuse-rating"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "INVERTER_REAL_POWER", name_any: &["watt", "power"], name_all_of: &[], name_excludes: &["apparent", "control power"], value_any: &[], value_excludes: &["va"], exact_ids: &["inverter-power", "continuous-power", "wattage", "power"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "MPPT_MAX_POWER", name_any: &["max pv power", "max solar input power"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["max-pv-power"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "MPPT_MAX_PV_CURRENT", name_any: &["max pv current", "pv current limit", "max isc", "max pv short circuit", "pv short circuit"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["max-pv-isc", "max-pv-current", "pv-current-limit", "max-isc"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "MPPT_MAX_VOC", name_any: &["max pv", "max voc", "maximum pv"], name_all_of: &[], name_excludes: &["max pv power"], value_any: &[], value_excludes: &[], exact_ids: &["max-pv-voltage", "max-voc", "max-pv-voc"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "MPPT_OUTPUT_CURRENT", name_any: &["rated charge", "mppt current", "charge current"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["rated-charge-current", "solar-charge-current", "charge-current", "ac-charger-charge-current", "alternator-charge-current", "rated-current"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "PANEL_IMP", name_any: &["imp", "max power current"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["imp"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "PANEL_ISC", name_any: &["isc", "short circuit"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["isc"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "PANEL_RATED_POWER", name_any: &["power", "watt"], name_all_of: &[], name_excludes: &["control power"], value_any: &[], value_excludes: &[], exact_ids: &["rated-power", "wattage"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "PANEL_TYPE", name_any: &["panel type", "type"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["panel-type"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "PANEL_VMP", name_any: &["vmp", "max power voltage"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["vmp"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "PANEL_VOC", name_any: &["voc", "open circuit"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["voc"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "PROPULSION_INPUT_POWER", name_any: &[], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["continuous-power"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "STARTING_CURRENT", name_any: &[], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["starting-current"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "SURGE_POWER", name_any: &["surge", "peak power"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["surge-power", "surge-power-3s"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "TRANSFER_SWITCH_RATING", name_any: &["transfer switch"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["transfer-switch-rating"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "WIRE_SIZING_DEVICE_CURRENT", name_any: &["rated current", "output current", "charge current", "max current"], name_all_of: &[], name_excludes: &[], value_any: &[], value_excludes: &[], exact_ids: &["rated-current"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
	Concept { name: "WIRE_SIZING_WATTAGE", name_any: &["watt", "power"], name_all_of: &[], name_excludes: &["control power"], value_any: &[], value_excludes: &[], exact_ids: &["wattage"], range_low_ids: &[], range_high_ids: &[], kind: 2 },
];

/// The id of a property, by its constant name. Asking for one that doesn't exist is a programming error.
pub fn property_id(name: &str) -> &'static str {
	match PROPERTY_IDS.binary_search_by(|(constant, _)| constant.as_bytes().cmp(name.as_bytes())) {
		Ok(at) => PROPERTY_IDS[at].1,
		Err(_) => panic!("unknown property constant {name}"),
	}
}

pub fn concept(name: &str) -> Option<&'static Concept> {
	let at = CONCEPTS.binary_search_by(|row| row.name.as_bytes().cmp(name.as_bytes())).ok()?;
	Some(&CONCEPTS[at])
}
