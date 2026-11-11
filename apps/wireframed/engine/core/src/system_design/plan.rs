//! What `design_system` answers: the plan, its advisories and its errors. Field order is the output's.

use serde::Serialize;

use super::input::{Chemistry, LoadLevel, Pins};
use super::netlist::Netlist;
use super::pick::{Circuit, LoadKind};

/// Which part of the system something belongs to. Also names netlist instances.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
	Bank,
	MainFuse,
	MainIsolator,
	BusPos,
	BusNeg,
	DistributorFeed,
	Distributor,
	Shunt,
	Monitor,
	GroundDc,
	GroundAc,
	Alternator,
	StarterBattery,
	DcdcInFuse,
	Dcdc,
	DcdcOutFuse,
	Array,
	PvBreaker,
	Mppt,
	MpptBreaker,
	MpptIsolator,
	ShoreSource,
	ShoreInlet,
	ShoreConsumerUnit,
	Acdc,
	AcdcFuse,
	Inverter,
	InvFuse,
	InvIsolator,
	AcConsumerUnit,
	Socket,
	LoadsBreaker,
	LoadsIsolator,
	LoadBreaker,
	LoadIsolator,
	LoadsConverter,
	FuseBox,
	Load,
}

impl Role {
	/// How netlist ids spell the role.
	pub fn id(self) -> &'static str {
		match self {
			Role::Bank => "bank",
			Role::MainFuse => "mainFuse",
			Role::MainIsolator => "mainIsolator",
			Role::BusPos => "busPos",
			Role::BusNeg => "busNeg",
			Role::DistributorFeed => "distributorFeed",
			Role::Distributor => "distributor",
			Role::Shunt => "shunt",
			Role::Monitor => "monitor",
			Role::GroundDc => "groundDc",
			Role::GroundAc => "groundAc",
			Role::Alternator => "alternator",
			Role::StarterBattery => "starterBattery",
			Role::DcdcInFuse => "dcdcInFuse",
			Role::Dcdc => "dcdc",
			Role::DcdcOutFuse => "dcdcOutFuse",
			Role::Array => "array",
			Role::PvBreaker => "pvBreaker",
			Role::Mppt => "mppt",
			Role::MpptBreaker => "mpptBreaker",
			Role::MpptIsolator => "mpptIsolator",
			Role::ShoreSource => "shoreSource",
			Role::ShoreInlet => "shoreInlet",
			Role::ShoreConsumerUnit => "shoreConsumerUnit",
			Role::Acdc => "acdc",
			Role::AcdcFuse => "acdcFuse",
			Role::Inverter => "inverter",
			Role::InvFuse => "invFuse",
			Role::InvIsolator => "invIsolator",
			Role::AcConsumerUnit => "acConsumerUnit",
			Role::Socket => "socket",
			Role::LoadsBreaker => "loadsBreaker",
			Role::LoadsIsolator => "loadsIsolator",
			Role::LoadBreaker => "loadBreaker",
			Role::LoadIsolator => "loadIsolator",
			Role::LoadsConverter => "loadsConverter",
			Role::FuseBox => "fuseBox",
			Role::Load => "load",
		}
	}
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum DesignErrorCode {
	InvalidSpec,
	NoCandidates,
	NoFeasibleArray,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesignError {
	pub code: DesignErrorCode,
	pub message: String,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub field: Option<&'static str>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub role: Option<Role>,
}

impl DesignError {
	pub fn invalid_spec(field: &'static str, message: impl Into<String>) -> Self {
		DesignError { code: DesignErrorCode::InvalidSpec, message: message.into(), field: Some(field), role: None }
	}

	pub fn no_candidates(role: Role, message: impl Into<String>) -> Self {
		DesignError { code: DesignErrorCode::NoCandidates, message: message.into(), field: None, role: Some(role) }
	}

	pub fn no_feasible_array(role: Role, message: impl Into<String>) -> Self {
		DesignError { code: DesignErrorCode::NoFeasibleArray, message: message.into(), field: None, role: Some(role) }
	}
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AdvisoryCode {
	CandidateIgnored,
	BankCountCapped,
	ArrayCountCapped,
	InverterBelowRequest,
	InverterNearRequest,
	DcdcBelowTarget,
	AlternatorBelowTarget,
	ShoreChargerOutsideWindow,
	MpptClipping,
	VmpMarginDropped,
	ConverterBelowTarget,
	IsolatorLadderDefaulted,
	BrandFallback,
	LoadOmitted,
	AcLoadsExceedInverter,
	PinIgnored,
	ChargerSizedToBank,
	ChargeOverBank,
	BankSizedToCharging,
	ChargerBelowRequest,
	BankSizedToInverter,
	BankSizedToRunInverter,
	MonitoringBuiltIn,
}

/// Why a pinned part was not used.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum PinReason {
	DcVoltage,
	AlternatorVoltage,
	AcVoltage,
	TooSmall,
	NeedsInverterCharger,
	NeedsInverter,
	TooFewWays,
	BarTooSmall,
	TooManyBatteries,
	FeedFuseTooSmall,
	Other,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdvisoryValue {
	pub key: &'static str,
	pub value: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Advisory {
	pub code: AdvisoryCode,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub role: Option<Role>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub subject: Option<String>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub reason: Option<PinReason>,
	#[serde(skip_serializing_if = "Vec::is_empty")]
	pub values: Vec<AdvisoryValue>,
}

impl Advisory {
	pub fn new(code: AdvisoryCode, role: Role) -> Self {
		Advisory { code, role: Some(role), subject: None, reason: None, values: Vec::new() }
	}

	pub fn subject(mut self, subject: impl Into<String>) -> Self {
		self.subject = Some(subject.into());
		self
	}

	pub fn reason(mut self, reason: PinReason) -> Self {
		self.reason = Some(reason);
		self
	}

	pub fn value(mut self, key: &'static str, value: f64) -> Self {
		self.values.push(AdvisoryValue { key, value });
		self
	}

	pub fn pin_ignored(role: Role, reason: PinReason) -> Self {
		Advisory::new(AdvisoryCode::PinIgnored, role).reason(reason)
	}
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanSpec {
	pub system_voltage: u32,
	pub chemistry: Chemistry,
	pub capacity_ah: f64,
	#[serde(rename = "inverterW")]
	pub inverter_w: f64,
	#[serde(rename = "solarW")]
	pub solar_w: f64,
	pub alternator: bool,
	pub shore: bool,
	pub loads: LoadLevel,
	pub monitoring: bool,
	pub ac_voltage: u32,
	#[serde(rename = "siteMinTempC")]
	pub site_min_temp_c: f64,
	pub load_voltage: u32,
	#[serde(rename = "dcdcA", skip_serializing_if = "Option::is_none")]
	pub dcdc_a: Option<f64>,
	#[serde(rename = "chargerA", skip_serializing_if = "Option::is_none")]
	pub charger_a: Option<f64>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub pins: Option<Pins>,
	#[serde(skip_serializing_if = "super::input::is_dc_spare_default")]
	pub dc_spare: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanBank {
	pub component_id: String,
	pub model_id: String,
	pub unit_voltage: u32,
	pub unit_ah: f64,
	pub series: u32,
	pub parallel: u32,
	pub count: u32,
	pub total_ah: f64,
	pub nominal_voltage: u32,
	pub parallel_mode: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum MainFuseFamily {
	#[serde(rename = "mega")]
	Mega,
	#[serde(rename = "class-t")]
	ClassT,
}

#[derive(Debug, Clone, Serialize)]
pub struct IsolatorPlan {
	pub rule: &'static str,
	pub ladder: Vec<IsolatorRung>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IsolatorRung {
	#[serde(rename = "maxA")]
	pub max_a: f64,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub model_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AcTopology {
	None,
	InverterOnly,
	AcdcOnly,
	InverterPlusAcdc,
	InverterCharger,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanInverter {
	pub component_id: String,
	pub model_id: String,
	#[serde(rename = "continuousW")]
	pub continuous_w: f64,
	#[serde(rename = "chargerA", skip_serializing_if = "Option::is_none")]
	pub charger_a: Option<f64>,
	pub bonds_neutral_internally: bool,
}

/// A part rated in amps: charger, alternator, converter.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RatedPart {
	pub component_id: String,
	pub model_id: String,
	pub amps: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanAlternator {
	pub alternator: RatedPart,
	pub dcdc: RatedPart,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	pub charges_solar: bool,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	pub shared_negative: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Combine {
	None,
	Mc4,
	Busbar,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanArray {
	pub component_id: String,
	pub model_id: String,
	#[serde(rename = "panelW")]
	pub panel_w: f64,
	pub voc: f64,
	pub vmp: f64,
	pub imp: f64,
	pub isc: f64,
	pub count: u32,
	pub series: u32,
	pub parallel: u32,
	pub combine: Combine,
	pub string_fuses: bool,
	pub string_voc: f64,
	pub string_vmp: f64,
	pub cold_voc_multiplier: f64,
	pub cold_voc: f64,
	pub array_isc: f64,
	#[serde(rename = "totalW")]
	pub total_w: f64,
	pub charging_voltage: f64,
	pub required_charge_a: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanMppt {
	pub component_id: String,
	pub model_id: String,
	pub amps: f64,
	pub max_voc: f64,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub max_isc: Option<f64>,
	#[serde(rename = "maxPvW", skip_serializing_if = "Option::is_none")]
	pub max_pv_w: Option<f64>,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct OnInverter {
	pub inputs: u32,
	pub amps: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanSolar {
	pub array: PlanArray,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub mppt: Option<PlanMppt>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub on_inverter: Option<OnInverter>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanFeed {
	pub component_id: String,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub model_id: Option<String>,
	pub units: u32,
	pub connections: u32,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	pub fused: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanDistributor {
	pub component_id: String,
	pub model_id: String,
	pub units: u32,
	pub ways: u32,
	pub ways_used: u32,
	#[serde(rename = "maxA")]
	pub max_a: f64,
	pub strings: u32,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub feed: Option<PlanFeed>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanBars {
	pub component_id: String,
	pub model_id: String,
	pub negative_model_id: String,
	#[serde(rename = "maxA")]
	pub max_a: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanLoad {
	pub instance_id: String,
	pub circuit: Circuit,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub kind: Option<LoadKind>,
	pub component_id: String,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub model_id: Option<String>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub label: Option<String>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub archetype: Option<String>,
	pub current_a: f64,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub watts: Option<f64>,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct ChargingSummary {
	#[serde(rename = "acceptanceA")]
	pub acceptance_a: f64,
	#[serde(rename = "totalA")]
	pub total_a: f64,
	#[serde(rename = "solarRoomA", skip_serializing_if = "Option::is_none")]
	pub solar_room_a: Option<f64>,
	#[serde(rename = "dcdcRoomA", skip_serializing_if = "Option::is_none")]
	pub dcdc_room_a: Option<f64>,
	#[serde(rename = "acdcRoomA", skip_serializing_if = "Option::is_none")]
	pub acdc_room_a: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
	pub version: u32,
	pub spec: PlanSpec,
	pub bank: PlanBank,
	pub main_fuse_family: MainFuseFamily,
	pub isolator: IsolatorPlan,
	pub ac_topology: AcTopology,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub inverter: Option<PlanInverter>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub acdc: Option<RatedPart>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub alternator: Option<PlanAlternator>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub solar: Option<PlanSolar>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub loads_converter: Option<RatedPart>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub distributor: Option<PlanDistributor>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub bars: Option<PlanBars>,
	pub loads: Vec<PlanLoad>,
	pub charging: ChargingSummary,
	pub netlist: Netlist,
	pub advisories: Vec<Advisory>,
}
