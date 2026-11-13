//! What `design_system` and `design_alternatives` read: a system spec, the parts to choose from, and
//! the fixed parts every design uses. Field order shows in serde's messages.

use serde::{Deserialize, Serialize};

fn yes() -> bool {
	true
}

fn is_true(value: &bool) -> bool {
	*value
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DesignInput {
	pub spec: DesignSpec,
	#[serde(default)]
	pub candidates: Candidates,
	pub parts: Parts,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DesignSpec {
	pub system_voltage: u32,
	pub battery: BatterySpec,
	#[serde(default, rename = "inverterW")]
	pub inverter_w: Option<f64>,
	#[serde(default, rename = "solarW")]
	pub solar_w: Option<f64>,
	#[serde(default)]
	pub alternator: bool,
	#[serde(default)]
	pub shore: bool,
	#[serde(default)]
	pub loads: Option<LoadLevel>,
	#[serde(default)]
	pub dc_loads: Vec<LoadRequest>,
	#[serde(default)]
	pub ac_loads: Vec<LoadRequest>,
	#[serde(default)]
	pub monitoring: Option<bool>,
	#[serde(default)]
	pub ac_voltage: Option<u32>,
	#[serde(default, rename = "siteMinTempC")]
	pub site_min_temp_c: Option<f64>,
	#[serde(default, rename = "dcdcA")]
	pub dcdc_a: Option<f64>,
	#[serde(default, rename = "chargerA")]
	pub charger_a: Option<f64>,
	#[serde(default)]
	pub pins: Option<Pins>,
	#[serde(default = "yes")]
	pub dc_spare: bool,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BatterySpec {
	pub chemistry: Chemistry,
	pub capacity_ah: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Chemistry {
	Lithium,
	Agm,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LoadLevel {
	None,
	Light,
	Typical,
	Heavy,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Pins {
	#[serde(default, skip_serializing_if = "Option::is_none")]
	pub bank: Option<Pin>,
	#[serde(default, skip_serializing_if = "Option::is_none")]
	pub inverter: Option<Pin>,
	#[serde(default, skip_serializing_if = "Option::is_none")]
	pub acdc: Option<Pin>,
	#[serde(default, skip_serializing_if = "Option::is_none")]
	pub dcdc: Option<Pin>,
	#[serde(default, skip_serializing_if = "Option::is_none")]
	pub mppt: Option<Pin>,
	#[serde(default, skip_serializing_if = "Option::is_none")]
	pub panel: Option<Pin>,
	#[serde(default, skip_serializing_if = "Option::is_none")]
	pub distributor: Option<Pin>,
	#[serde(default, skip_serializing_if = "Option::is_none")]
	pub feed: Option<Pin>,
}

/// A part the user chose for a role.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Pin {
	pub component_id: String,
	pub model_id: String,
}

impl Pin {
	pub fn matches(&self, component_id: &str, model_id: &str) -> bool {
		self.component_id == component_id && self.model_id == model_id
	}
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LoadRequest {
	pub component_id: String,
	#[serde(default)]
	pub model_id: Option<String>,
	#[serde(default)]
	pub label: Option<String>,
	#[serde(default)]
	pub archetype: Option<String>,
	#[serde(default)]
	pub variants: Vec<LoadVariant>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LoadVariant {
	#[serde(default)]
	pub voltage: Option<f64>,
	#[serde(default)]
	pub model_id: Option<String>,
	pub current_a: f64,
	#[serde(default)]
	pub watts: Option<f64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Candidates {
	#[serde(default)]
	pub batteries: Vec<BatteryCandidate>,
	#[serde(default)]
	pub inverters: Vec<InverterCandidate>,
	#[serde(default, rename = "inverterChargers")]
	pub inverter_chargers: Vec<InverterChargerCandidate>,
	#[serde(default)]
	pub mppts: Vec<MpptCandidate>,
	#[serde(default)]
	pub dcdcs: Vec<DcdcCandidate>,
	#[serde(default)]
	pub combos: Vec<ComboCandidate>,
	#[serde(default)]
	pub acdcs: Vec<AcdcCandidate>,
	#[serde(default)]
	pub panels: Vec<PanelCandidate>,
	#[serde(default)]
	pub alternators: Vec<AlternatorCandidate>,
	#[serde(default)]
	pub isolators: Vec<IsolatorCandidate>,
	#[serde(default)]
	pub converters: Vec<ConverterCandidate>,
	#[serde(default)]
	pub distributors: Vec<DistributorCandidate>,
	#[serde(default)]
	pub bars: Vec<BarsCandidate>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BatteryCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub voltage: f64,
	pub ah: f64,
	#[serde(default, rename = "maxDischargeA")]
	pub max_discharge_a: Option<f64>,
	#[serde(default, rename = "maxChargeA")]
	pub max_charge_a: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct InverterCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub dc_voltage: f64,
	pub ac_voltage: f64,
	#[serde(rename = "continuousW")]
	pub continuous_w: f64,
	pub bonds_neutral_internally: bool,
	#[serde(default)]
	pub pv: Option<BuiltInMppt>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct InverterChargerCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub dc_voltage: f64,
	pub ac_voltage: f64,
	#[serde(rename = "continuousW")]
	pub continuous_w: f64,
	#[serde(rename = "chargerA")]
	pub charger_a: f64,
	pub bonds_neutral_internally: bool,
	#[serde(default)]
	pub pv: Option<BuiltInMppt>,
}

/// The solar charger inside an all-in-one inverter.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BuiltInMppt {
	pub trackers: u32,
	pub amps: f64,
	pub max_voc: f64,
	#[serde(default)]
	pub max_isc: Option<f64>,
	#[serde(default, rename = "maxPvW")]
	pub max_pv_w: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct MpptCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub amps: f64,
	pub max_voc: f64,
	#[serde(default)]
	pub max_isc: Option<f64>,
	#[serde(default, rename = "maxPvW")]
	pub max_pv_w: Option<f64>,
	#[serde(rename = "dcMinV")]
	pub dc_min_v: f64,
	#[serde(rename = "dcMaxV")]
	pub dc_max_v: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DcdcCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub amps: f64,
	#[serde(rename = "inMinV")]
	pub in_min_v: f64,
	#[serde(rename = "inMaxV")]
	pub in_max_v: f64,
	#[serde(rename = "outMinV")]
	pub out_min_v: f64,
	#[serde(rename = "outMaxV")]
	pub out_max_v: f64,
	#[serde(default)]
	pub shared_negative: bool,
}

/// One box that is both a DC-DC charger and a solar charger.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ComboCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub amps: f64,
	#[serde(rename = "inMinV")]
	pub in_min_v: f64,
	#[serde(rename = "inMaxV")]
	pub in_max_v: f64,
	#[serde(rename = "outMinV")]
	pub out_min_v: f64,
	#[serde(rename = "outMaxV")]
	pub out_max_v: f64,
	pub max_voc: f64,
	#[serde(default)]
	pub max_isc: Option<f64>,
	#[serde(default, rename = "maxPvW")]
	pub max_pv_w: Option<f64>,
	#[serde(default)]
	pub shared_negative: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct AcdcCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub amps: f64,
	#[serde(rename = "outV")]
	pub out_v: f64,
	#[serde(default)]
	pub ac_voltage: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PanelCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub w: f64,
	pub voc: f64,
	pub vmp: f64,
	pub imp: f64,
	pub isc: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct AlternatorCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub v: f64,
	pub amps: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct IsolatorCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	#[serde(rename = "maxA")]
	pub max_a: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ConverterCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	#[serde(rename = "inV")]
	pub in_v: f64,
	#[serde(rename = "outV")]
	pub out_v: f64,
	pub amps: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DistributorCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub ways: u32,
	#[serde(rename = "maxA")]
	pub max_a: f64,
	pub max_units: u32,
	#[serde(default)]
	pub feeds: Vec<RailFeed>,
}

/// What feeds a distributor from the battery: a power-in module, fused or not.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct RailFeed {
	pub component_id: String,
	#[serde(default)]
	pub model_id: Option<String>,
	pub connections: u32,
	#[serde(default)]
	pub fused: bool,
	#[serde(default, rename = "fuseMaxA")]
	pub fuse_max_a: Option<f64>,
	#[serde(default)]
	pub stacks: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BarsCandidate {
	pub component_id: String,
	pub model_id: String,
	#[serde(default)]
	pub preferred: bool,
	#[serde(default)]
	pub wide: bool,
	pub negative_model_id: String,
	#[serde(rename = "maxA")]
	pub max_a: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Parts {
	pub main_fuse_class_t: Part,
	pub main_fuse_mega: Part,
	pub branch_fuse: Part,
	pub dc_breaker: Part,
	pub isolator: Part,
	pub busbar_pos: Part,
	pub busbar_neg: Part,
	pub shunt: Part,
	#[serde(default)]
	pub monitor: Option<Part>,
	#[serde(default)]
	pub monitor_link: Option<MonitorLink>,
	pub pv_breaker: Part,
	pub starter_battery: Part,
	pub shore_inlet: Part,
	#[serde(default)]
	pub shore_source: Option<Part>,
	pub consumer_unit: Part,
	pub socket: Part,
	pub fuse_box: Part,
	pub ground: Part,
	pub loads: LoadParts,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Part {
	pub component_id: String,
	#[serde(default)]
	pub model_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub enum MonitorLink {
	#[serde(rename = "VE.Direct")]
	VeDirect,
	#[serde(rename = "SIG")]
	Sig,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LoadParts {
	pub led_lamp: LoadPart,
	pub usb_outlet: LoadPart,
	pub dc_fridge: LoadPart,
	pub diaphragm_pump: LoadPart,
	pub extractor_fan: LoadPart,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LoadPart {
	pub component_id: String,
	#[serde(default)]
	pub variants: Vec<LoadVariant>,
}

pub(super) fn is_dc_spare_default(value: &bool) -> bool {
	is_true(value)
}
