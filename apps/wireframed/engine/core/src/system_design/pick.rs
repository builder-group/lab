//! Reading the request, and choosing parts: the bank, the inverter, the solar array and its controller.
//!
//! Most choices follow one rule: of the parts rated for the job, the smallest, keeping to preferred
//! brands if any qualify; if none is rated for it, the largest. The orders here decide which part
//! wins, so a tie-break that looks arbitrary is still behaviour.

use std::cmp::Ordering;

use crate::jsinterop::compare_strings;
use crate::wire_sizing::cold_voc_multiplier;

use super::input::*;
use super::plan::*;

/// The tolerance most rating checks allow, so a rounded figure still counts as meeting a target.
pub(super) const RATING_MARGIN: f64 = 1e-9;
/// How close two voltages must be to count as the same nominal voltage.
pub(super) const VOLTAGE_MARGIN: f64 = 0.5;
/// An inverter this close to the request counts as meeting it, with an advisory.
const NEAR_REQUEST: f64 = 0.9;
/// A bank never has more batteries than this.
const MAX_BANK_UNITS: u32 = 8;
/// An array never has more panels than this.
const MAX_ARRAY_PANELS: u32 = 12;

/// The request, checked, with its defaults filled in.
#[derive(Debug, Clone)]
pub struct Spec {
	pub dcdc_a: Option<f64>,
	pub charger_a: Option<f64>,
	pub pins: Option<Pins>,
	pub capacity_ah: f64,
	pub inverter_w: f64,
	pub solar_w: f64,
	pub site_min_temp_c: f64,
	pub system_voltage: u32,
	pub ac_voltage: u32,
	pub load_voltage: u32,
	pub chemistry: Chemistry,
	pub alternator: bool,
	pub shore: bool,
	pub monitoring: bool,
	pub dc_spare: bool,
	pub loads: LoadLevel,
}

impl Spec {
	pub(super) fn system_v(&self) -> f64 {
		f64::from(self.system_voltage)
	}

	pub(super) fn ac_v(&self) -> f64 {
		f64::from(self.ac_voltage)
	}

	pub(super) fn matches_system_v(&self, volts: f64) -> bool {
		(volts - self.system_v()).abs() < VOLTAGE_MARGIN
	}

	pub(super) fn matches_ac_v(&self, volts: f64) -> bool {
		(volts - self.ac_v()).abs() < VOLTAGE_MARGIN
	}
}

fn is_positive(value: f64) -> bool {
	value.is_finite() && value > 0.0
}

fn is_zero_or_positive(value: f64) -> bool {
	value.is_finite() && value >= 0.0
}

fn built_in_load_count(level: LoadLevel) -> usize {
	built_in_loads(level).len()
}

/// Which built-in loads each level asks for, in the order they get their instance numbers.
fn built_in_loads(level: LoadLevel) -> &'static [LoadKind] {
	use LoadKind::*;
	match level {
		LoadLevel::None => &[],
		LoadLevel::Light => &[LedLamp, UsbOutlet],
		LoadLevel::Typical => &[LedLamp, UsbOutlet, DcFridge, DiaphragmPump],
		LoadLevel::Heavy => &[LedLamp, UsbOutlet, DcFridge, DiaphragmPump, ExtractorFan, LedLamp, UsbOutlet],
	}
}

/// Checks the request, in the order that decides which problem gets reported.
pub fn normalize_spec(spec: &DesignSpec) -> Result<Spec, DesignError> {
	let system_voltage = spec.system_voltage;
	if ![12, 24, 48].contains(&system_voltage) {
		return Err(DesignError::invalid_spec("systemVoltage", format!("{system_voltage} V is not a supported system voltage (12, 24 or 48)")));
	}
	let capacity_ah = spec.battery.capacity_ah;
	if !is_positive(capacity_ah) {
		return Err(DesignError::invalid_spec("battery.capacityAh", "must be a positive number of amp-hours"));
	}
	let watts = |value: Option<f64>, field: &'static str| match value {
		Some(w) if !is_zero_or_positive(w) => Err(DesignError::invalid_spec(field, "must be zero or a positive number")),
		Some(w) => Ok(w),
		None => Ok(0.0),
	};
	let inverter_w = watts(spec.inverter_w, "inverterW")?;
	let solar_w = watts(spec.solar_w, "solarW")?;
	let ac_voltage = spec.ac_voltage.unwrap_or(230);
	if ![120, 230].contains(&ac_voltage) {
		return Err(DesignError::invalid_spec("acVoltage", format!("{ac_voltage} V is not a supported AC voltage (120 or 230)")));
	}
	let site_min_temp_c = spec.site_min_temp_c.unwrap_or(-10.0);
	if !site_min_temp_c.is_finite() {
		return Err(DesignError::invalid_spec("siteMinTempC", "must be a temperature in °C"));
	}
	let amps = |value: Option<f64>, field: &'static str| match value {
		Some(a) if !is_positive(a) => Err(DesignError::invalid_spec(field, "must be a positive number of amps")),
		other => Ok(other),
	};
	let dcdc_a = amps(spec.dcdc_a, "dcdcA")?;
	let charger_a = amps(spec.charger_a, "chargerA")?;

	for (field, loads) in [("dcLoads", &spec.dc_loads), ("acLoads", &spec.ac_loads)] {
		if loads.iter().any(|load| load.component_id.trim().is_empty()) {
			return Err(DesignError::invalid_spec(field, "every load needs a componentId"));
		}
	}
	let loads = spec.loads.unwrap_or(if spec.dc_loads.is_empty() { LoadLevel::Typical } else { LoadLevel::None });
	let dc_count = built_in_load_count(loads) + spec.dc_loads.len();
	if dc_count > 30 {
		return Err(DesignError::invalid_spec("dcLoads", format!("{dc_count} DC loads is more than the 30 that three fuse boxes take")));
	}
	let ac_count = spec.ac_loads.len();
	if ac_count > 8 {
		return Err(DesignError::invalid_spec("acLoads", format!("{ac_count} AC loads is more than the 8 that one consumer unit takes")));
	}
	if ac_count > 0 && inverter_w <= 0.0 && !spec.shore {
		return Err(DesignError::invalid_spec("acLoads", "AC loads need an inverter or shore power to run from"));
	}

	Ok(Spec {
		dcdc_a,
		charger_a,
		pins: spec.pins.clone(),
		capacity_ah,
		inverter_w,
		solar_w,
		site_min_temp_c,
		system_voltage,
		ac_voltage,
		// A 48 V system still runs its small loads at 12 V, through a converter.
		load_voltage: if system_voltage == 48 { 12 } else { system_voltage },
		chemistry: spec.battery.chemistry,
		alternator: spec.alternator,
		shore: spec.shore,
		monitoring: spec.monitoring.unwrap_or(spec.battery.chemistry == Chemistry::Lithium),
		dc_spare: spec.dc_spare,
		loads,
	})
}

impl Candidates {
	/// `wide` parts are listed for the user to choose from, not for the engine to fit.
	pub(super) fn without_wide(&self) -> Candidates {
		fn keep<T: Clone>(list: &[T], wide: impl Fn(&T) -> bool) -> Vec<T> {
			list.iter().filter(|item| !wide(item)).cloned().collect()
		}
		Candidates {
			batteries: keep(&self.batteries, |c| c.wide),
			inverters: keep(&self.inverters, |c| c.wide),
			inverter_chargers: keep(&self.inverter_chargers, |c| c.wide),
			mppts: keep(&self.mppts, |c| c.wide),
			dcdcs: keep(&self.dcdcs, |c| c.wide),
			combos: keep(&self.combos, |c| c.wide),
			acdcs: keep(&self.acdcs, |c| c.wide),
			panels: keep(&self.panels, |c| c.wide),
			alternators: keep(&self.alternators, |c| c.wide),
			isolators: keep(&self.isolators, |c| c.wide),
			converters: keep(&self.converters, |c| c.wide),
			distributors: keep(&self.distributors, |c| c.wide),
			bars: keep(&self.bars, |c| c.wide),
		}
	}

	/// Drops parts with unusable figures, saying so. Every list keeps its order.
	pub(super) fn sanitized(&self, advisories: &mut Vec<Advisory>) -> Candidates {
		fn keep<T: Clone>(list: &[T], role: Role, advisories: &mut Vec<Advisory>, model: impl Fn(&T) -> &str, usable: impl Fn(&T) -> bool) -> Vec<T> {
			let mut kept = Vec::with_capacity(list.len());
			for item in list {
				if usable(item) {
					kept.push(item.clone());
				} else {
					advisories.push(Advisory::new(AdvisoryCode::CandidateIgnored, role).subject(model(item)));
				}
			}
			kept
		}
		let optional = |value: Option<f64>| value.is_none_or(is_positive);
		let pv_limit = |isc: Option<f64>, pv: Option<f64>| optional(isc) && optional(pv) && (isc.is_some() || pv.is_some());
		let built_in = |pv: &Option<BuiltInMppt>| match pv {
			None => true,
			Some(pv) => pv.trackers != 0 && is_positive(pv.amps) && is_positive(pv.max_voc) && pv_limit(pv.max_isc, pv.max_pv_w),
		};
		Candidates {
			// maxDischargeA is not checked here, though maxChargeA is. See RULES-TO-REVIEW.
			batteries: keep(&self.batteries, Role::Bank, advisories, |c| &c.model_id, |c| is_positive(c.voltage) && is_positive(c.ah) && optional(c.max_charge_a)),
			inverters: keep(&self.inverters, Role::Inverter, advisories, |c| &c.model_id, |c| is_positive(c.dc_voltage) && is_positive(c.ac_voltage) && is_positive(c.continuous_w) && built_in(&c.pv)),
			inverter_chargers: keep(&self.inverter_chargers, Role::Inverter, advisories, |c| &c.model_id, |c| {
				is_positive(c.dc_voltage) && is_positive(c.ac_voltage) && is_positive(c.continuous_w) && is_positive(c.charger_a) && built_in(&c.pv)
			}),
			mppts: keep(&self.mppts, Role::Mppt, advisories, |c| &c.model_id, |c| {
				is_positive(c.amps) && is_positive(c.max_voc) && pv_limit(c.max_isc, c.max_pv_w) && is_positive(c.dc_min_v) && c.dc_max_v >= c.dc_min_v
			}),
			dcdcs: keep(&self.dcdcs, Role::Dcdc, advisories, |c| &c.model_id, |c| {
				is_positive(c.amps) && is_positive(c.in_min_v) && c.in_max_v >= c.in_min_v && is_positive(c.out_min_v) && c.out_max_v >= c.out_min_v
			}),
			combos: keep(&self.combos, Role::Dcdc, advisories, |c| &c.model_id, |c| {
				is_positive(c.amps)
					&& is_positive(c.in_min_v)
					&& c.in_max_v >= c.in_min_v
					&& is_positive(c.out_min_v)
					&& c.out_max_v >= c.out_min_v
					&& is_positive(c.max_voc)
					&& pv_limit(c.max_isc, c.max_pv_w)
			}),
			acdcs: keep(&self.acdcs, Role::Acdc, advisories, |c| &c.model_id, |c| is_positive(c.amps) && is_positive(c.out_v) && optional(c.ac_voltage)),
			panels: keep(&self.panels, Role::Array, advisories, |c| &c.model_id, |c| is_positive(c.w) && is_positive(c.voc) && is_positive(c.vmp) && is_positive(c.imp) && is_positive(c.isc)),
			alternators: keep(&self.alternators, Role::Alternator, advisories, |c| &c.model_id, |c| is_positive(c.v) && is_positive(c.amps)),
			isolators: keep(&self.isolators, Role::MainIsolator, advisories, |c| &c.model_id, |c| is_positive(c.max_a)),
			converters: keep(&self.converters, Role::LoadsConverter, advisories, |c| &c.model_id, |c| is_positive(c.in_v) && is_positive(c.out_v) && is_positive(c.amps)),
			distributors: keep(&self.distributors, Role::Distributor, advisories, |c| &c.model_id, |c| {
				c.ways != 0 && is_positive(c.max_a) && c.max_units != 0 && c.feeds.iter().all(|feed| feed.connections != 0 && optional(feed.fuse_max_a))
			}),
			bars: keep(&self.bars, Role::BusPos, advisories, |c| &c.model_id, |c| is_positive(c.max_a) && !c.negative_model_id.is_empty()),
		}
	}
}

/// The built-in loads a catalogue part can stand for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum LoadKind {
	LedLamp,
	UsbOutlet,
	DcFridge,
	DiaphragmPump,
	ExtractorFan,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Circuit {
	Dc,
	Ac,
}

impl LoadParts {
	fn part(&self, kind: LoadKind) -> &LoadPart {
		match kind {
			LoadKind::LedLamp => &self.led_lamp,
			LoadKind::UsbOutlet => &self.usb_outlet,
			LoadKind::DcFridge => &self.dc_fridge,
			LoadKind::DiaphragmPump => &self.diaphragm_pump,
			LoadKind::ExtractorFan => &self.extractor_fan,
		}
	}
}

/// The variant to use: the requested model at this voltage, else any at this voltage, else one that
/// doesn't mind. A negative or non-finite current rules a variant out.
fn pick_variant<'a>(variants: &'a [LoadVariant], model_id: Option<&str>, voltage: f64) -> Option<&'a LoadVariant> {
	let usable = |variant: &&LoadVariant| is_zero_or_positive(variant.current_a);
	let near = |variant: &&LoadVariant, volts: f64| (volts - voltage).abs() < VOLTAGE_MARGIN && usable(variant);
	if let Some(model_id) = model_id {
		let named = variants.iter().find(|variant| {
			usable(variant) && variant.voltage.is_none_or(|volts| (volts - voltage).abs() < VOLTAGE_MARGIN) && variant.model_id.as_deref() == Some(model_id)
		});
		if named.is_some() {
			return named;
		}
	}
	variants.iter().find(|variant| variant.voltage.is_some_and(|volts| near(variant, volts))).or_else(|| variants.iter().find(|variant| variant.voltage.is_none() && usable(variant)))
}

/// Every load in the design, with what each draws. Named loads come after the built-in ones.
pub fn resolve_loads(spec: &Spec, input: &DesignSpec, parts: &LoadParts, advisories: &mut Vec<Advisory>) -> Vec<PlanLoad> {
	let mut loads: Vec<PlanLoad> = Vec::new();
	let load_voltage = f64::from(spec.load_voltage);
	let omitted = |subject: String, voltage: f64| Advisory::new(AdvisoryCode::LoadOmitted, Role::Load).subject(subject).value("loadVoltage", voltage);

	for &kind in built_in_loads(spec.loads) {
		let part = parts.part(kind);
		match pick_variant(&part.variants, None, load_voltage) {
			Some(variant) => loads.push(PlanLoad {
				instance_id: format!("load-{}", loads.len() + 1),
				circuit: Circuit::Dc,
				kind: Some(kind),
				component_id: part.component_id.clone(),
				model_id: variant.model_id.clone(),
				label: None,
				archetype: None,
				current_a: variant.current_a,
				watts: variant.watts,
			}),
			None => advisories.push(omitted(part.component_id.clone(), load_voltage)),
		}
	}

	for (requests, circuit, prefix, voltage) in [(&input.dc_loads, Circuit::Dc, "load", load_voltage), (&input.ac_loads, Circuit::Ac, "acLoad", spec.ac_v())] {
		for request in requests {
			let label = request.label.as_deref().map(str::trim).filter(|label| !label.is_empty()).map(str::to_owned);
			match pick_variant(&request.variants, request.model_id.as_deref(), voltage) {
				Some(variant) => {
					let number = loads.iter().filter(|load| load.circuit == circuit).count() + 1;
					loads.push(PlanLoad {
						instance_id: format!("{prefix}-{number}"),
						circuit,
						kind: None,
						component_id: request.component_id.clone(),
						model_id: variant.model_id.clone(),
						label,
						archetype: request.archetype.clone(),
						current_a: variant.current_a,
						watts: variant.watts,
					});
				}
				None => advisories.push(omitted(label.unwrap_or_else(|| request.component_id.clone()), voltage)),
			}
		}
	}
	loads
}

/// The DC draw of the loads, as seen at the battery. Starts at -0.0, as `Iterator::sum` does.
pub(super) fn dc_load_at_battery(spec: &Spec, loads: &[PlanLoad]) -> f64 {
	let ratio = f64::from(spec.load_voltage) / spec.system_v();
	loads.iter().filter(|load| load.circuit == Circuit::Dc).map(|load| ratio * load.current_a).sum()
}

/// A candidate chosen by one figure.
pub(super) trait Rated {
	fn rating(&self) -> f64;
	fn preferred(&self) -> bool;
	fn model(&self) -> &str;
}

macro_rules! rated_by {
	($($candidate:ty => $field:ident),* $(,)?) => {
		$(impl Rated for $candidate {
			fn rating(&self) -> f64 {
				self.$field
			}
			fn preferred(&self) -> bool {
				self.preferred
			}
			fn model(&self) -> &str {
				&self.model_id
			}
		})*
	};
}

rated_by!(
	InverterCandidate => continuous_w,
	InverterChargerCandidate => continuous_w,
	AcdcCandidate => amps,
	DcdcCandidate => amps,
	AlternatorCandidate => amps,
	ConverterCandidate => amps,
);

/// Smallest first, then lowest id.
fn smallest_first<T: Rated>(a: &&T, b: &&T) -> Ordering {
	a.rating().total_cmp(&b.rating()).then_with(|| compare_strings(a.model(), b.model()))
}

/// Largest first, then preferred, then lowest id.
fn largest_first<T: Rated>(a: &&T, b: &&T) -> Ordering {
	b.rating().total_cmp(&a.rating()).then_with(|| b.preferred().cmp(&a.preferred())).then_with(|| compare_strings(a.model(), b.model()))
}

/// The usual choice among candidates that already fit: among those rated for `target`, the smallest,
/// from preferred brands if any of them qualify.
pub(super) fn smallest_meeting<'a, T: Rated>(items: &[&'a T], target: f64) -> Option<&'a T> {
	let meeting: Vec<&T> = items.iter().copied().filter(|item| item.rating() >= target - RATING_MARGIN).collect();
	let any_preferred = meeting.iter().any(|item| item.preferred());
	meeting.into_iter().filter(|item| !any_preferred || item.preferred()).min_by(smallest_first)
}

pub(super) struct Picked<'a, T> {
	pub item: &'a T,
	pub meets: bool,
}

/// `smallest_meeting`, falling back to the largest there is.
pub(super) fn smallest_meeting_or_largest<'a, T: Rated>(items: &[&'a T], target: f64) -> Option<Picked<'a, T>> {
	if let Some(item) = smallest_meeting(items, target) {
		return Some(Picked { item, meets: true });
	}
	items.iter().copied().min_by(largest_first).map(|item| Picked { item, meets: false })
}

fn acdc_matches(spec: &Spec, acdc: &AcdcCandidate) -> bool {
	spec.matches_system_v(acdc.out_v) && acdc.ac_voltage.is_none_or(|volts| spec.matches_ac_v(volts))
}

pub(super) fn any_acdc_fits(spec: &Spec, acdcs: &[AcdcCandidate]) -> bool {
	acdcs.iter().any(|acdc| acdc_matches(spec, acdc))
}

/// The charger a shore supply would get.
pub(super) fn likely_acdc_amps(spec: &Spec, acdcs: &[AcdcCandidate]) -> f64 {
	let fitting: Vec<&AcdcCandidate> = acdcs.iter().filter(|acdc| acdc_matches(spec, acdc)).collect();
	match spec.charger_a {
		Some(target) => smallest_meeting_or_largest(&fitting, target).map_or(0.0, |pick| pick.item.amps),
		None => fitting.iter().map(|acdc| acdc.amps).reduce(f64::min).unwrap_or(0.0),
	}
}

/// What the bank can take and give, as the rest of the design sees it.
#[derive(Debug, Clone, Copy)]
pub(super) struct BankLimits {
	pub charge_a: f64,
	pub discharge_a: f64,
	pub discharge_limited: bool,
}

/// `maxChargeA` is scaled by every unit, series as well as parallel, and `maxDischargeA` by parallel
/// alone. See RULES-TO-REVIEW.
fn bank_limits(battery: &BatteryCandidate, series: u32, parallel: u32, chemistry: Chemistry) -> BankLimits {
	let (charge_rate, discharge_rate) = match chemistry {
		Chemistry::Lithium => (1.0, 1.0),
		Chemistry::Agm => (0.3, 0.5),
	};
	let units = f64::from(series * parallel);
	let strings = f64::from(parallel);
	BankLimits {
		charge_a: match battery.max_charge_a {
			Some(max) => max * units,
			None => battery.ah * units * charge_rate,
		},
		discharge_a: match battery.max_discharge_a {
			Some(max) => max * strings,
			None => battery.ah * strings * discharge_rate,
		},
		discharge_limited: battery.max_discharge_a.is_some(),
	}
}

/// What a planned bank gives: the catalogue's figures if it's still a candidate, otherwise just its size.
pub(super) fn planned_bank_limits(spec: &Spec, bank: &PlanBank, batteries: &[BatteryCandidate]) -> BankLimits {
	match batteries.iter().find(|battery| battery.component_id == bank.component_id && battery.model_id == bank.model_id) {
		Some(battery) => bank_limits(battery, bank.series, bank.parallel, spec.chemistry),
		None => {
			let units = f64::from(bank.series * bank.parallel);
			let strings = f64::from(bank.parallel);
			let (charge_rate, discharge_rate) = match spec.chemistry {
				Chemistry::Lithium => (1.0, 1.0),
				Chemistry::Agm => (0.3, 0.5),
			};
			BankLimits { charge_a: bank.unit_ah * units * charge_rate, discharge_a: bank.unit_ah * strings * discharge_rate, discharge_limited: false }
		}
	}
}

/// Whether a bank can run an inverter: its surge allowance, and its continuous limit where the
/// catalogue gives one, with the DC loads on top.
pub(super) fn limits_run_inverter(limits: BankLimits, system_v: f64, inverter_w: f64, dc_load_a: f64) -> bool {
	let continuous = !limits.discharge_limited || (inverter_w / system_v * 1.1).ceil() + dc_load_a <= limits.discharge_a + RATING_MARGIN;
	inverter_w <= limits.discharge_a * system_v * 1.2 + RATING_MARGIN && continuous
}

/// A bank asked to run a particular inverter, in place of the one the first attempt could afford.
#[derive(Debug, Clone, Copy)]
pub struct InverterDemand {
	pub continuous_w: f64,
	pub charger_a: f64,
	/// True when asked for because the design otherwise fell back to another brand.
	pub for_preferred_brand: bool,
}

/// What the rest of the system asks of the bank.
#[derive(Debug, Clone, Copy)]
pub struct Demand {
	pub dc_load_a: f64,
	pub preview_inverter_w: f64,
	pub charge_a: f64,
	pub solar_a: f64,
	pub inverter: Option<InverterDemand>,
}

/// One way to build the bank.
#[derive(Debug, Clone, Copy)]
struct BankOption<'a> {
	battery: &'a BatteryCandidate,
	unit_voltage: u32,
	series: u32,
	parallel: u32,
	/// More strings than the capacity needs.
	over_capacity: bool,
}

impl BankOption<'_> {
	fn units(&self) -> u32 {
		self.series * self.parallel
	}

	fn total_ah(&self) -> f64 {
		self.battery.ah * f64::from(self.parallel)
	}

	fn limits(&self, chemistry: Chemistry) -> BankLimits {
		bank_limits(self.battery, self.series, self.parallel, chemistry)
	}

	fn can_run(&self, spec: &Spec, inverter_w: f64, demand: &Demand) -> bool {
		limits_run_inverter(self.limits(spec.chemistry), spec.system_v(), inverter_w, demand.dc_load_a)
	}

	/// Whether the bank can run the inverter asked for and take its charger.
	fn suits_inverter(&self, spec: &Spec, inverter: &InverterDemand, demand: &Demand) -> bool {
		self.can_run(spec, inverter.continuous_w, demand) && inverter.charger_a <= self.limits(spec.chemistry).charge_a - demand.solar_a + RATING_MARGIN
	}
}

/// Every string of the right voltage, from just enough capacity up to a full bank of units.
fn bank_options<'a>(spec: &Spec, batteries: &'a [BatteryCandidate]) -> Vec<BankOption<'a>> {
	let mut options = Vec::new();
	for battery in batteries {
		let unit_voltage = battery.voltage.round() as u32;
		if unit_voltage == 0 || spec.system_voltage % unit_voltage != 0 {
			continue;
		}
		let series = spec.system_voltage / unit_voltage;
		let needed = ((spec.capacity_ah / battery.ah - RATING_MARGIN).ceil() as u32).max(1);
		for parallel in needed..=needed.max(MAX_BANK_UNITS / series) {
			options.push(BankOption { battery, unit_voltage, series, parallel, over_capacity: parallel > needed });
		}
	}
	options
}

fn is_standard_size(ah: f64) -> bool {
	[100.0, 200.0].iter().any(|size: &f64| (size - ah).abs() < VOLTAGE_MARGIN)
}

fn bank_order<'o>(spec: &'o Spec, demand: &'o Demand) -> impl Fn(&BankOption, &BankOption) -> Ordering + 'o {
	move |a, b| {
		let runs = |option: &BankOption, watts: f64| option.can_run(spec, watts, demand);
		b.battery.preferred.cmp(&a.battery.preferred).then_with(|| a.units().cmp(&b.units()))
			.then_with(|| runs(b, spec.inverter_w).cmp(&runs(a, spec.inverter_w)))
			.then_with(|| a.series.cmp(&b.series))
			.then_with(|| a.total_ah().total_cmp(&b.total_ah()))
			.then_with(|| runs(b, demand.preview_inverter_w).cmp(&runs(a, demand.preview_inverter_w)))
			.then_with(|| (!is_standard_size(a.battery.ah)).cmp(&!is_standard_size(b.battery.ah)))
			.then_with(|| compare_strings(&a.battery.model_id, &b.battery.model_id))
	}
}

fn no_battery(spec: &Spec) -> DesignError {
	let voltage = spec.system_voltage;
	DesignError::no_candidates(Role::Bank, format!("no battery builds {} {voltage} V bank", article(u64::from(voltage))))
}

/// The bank: the smallest that holds the capacity, grown if charging or the inverter need more.
pub(super) fn pick_bank(spec: &Spec, batteries: &[BatteryCandidate], demand: &Demand, advisories: &mut Vec<Advisory>) -> Result<PlanBank, DesignError> {
	let options = bank_options(spec, batteries);
	if options.is_empty() {
		return Err(no_battery(spec));
	}
	let any_preferred = batteries.iter().any(|battery| battery.preferred);
	let order = bank_order(spec, demand);
	let within_units = |option: &&BankOption| option.units() <= MAX_BANK_UNITS;

	let mut chosen: Option<BankOption> = options.iter().filter(within_units).filter(|option| !option.over_capacity).min_by(|a, b| order(a, b)).copied();

	if let Some(base) = chosen {
		if demand.charge_a > base.limits(spec.chemistry).charge_a + RATING_MARGIN {
			let grown = options
				.iter()
				.filter(within_units)
				.filter(|option| option.battery.preferred == base.battery.preferred && demand.charge_a <= option.limits(spec.chemistry).charge_a + RATING_MARGIN)
				.min_by(|a, b| order(a, b))
				.copied();
			if let Some(grown) = grown {
				if base.total_ah() + RATING_MARGIN < grown.total_ah() {
					advisories.push(
						Advisory::new(AdvisoryCode::BankSizedToCharging, Role::Bank)
							.value("requestedAh", base.total_ah())
							.value("deliveredAh", grown.total_ah())
							.value("chargeA", demand.charge_a),
					);
				}
				chosen = Some(grown);
			}
		}
	}

	if let (Some(current), Some(inverter)) = (chosen, demand.inverter.as_ref()) {
		if !current.suits_inverter(spec, inverter, demand) {
			let grown = options
				.iter()
				.filter(within_units)
				.filter(|option| {
					option.battery.preferred == current.battery.preferred
						&& demand.charge_a <= option.limits(spec.chemistry).charge_a + RATING_MARGIN
						&& option.suits_inverter(spec, inverter, demand)
				})
				.min_by(|a, b| order(a, b))
				.copied();
			if let Some(grown) = grown {
				if current.total_ah() + RATING_MARGIN < grown.total_ah() || grown.units() > current.units() {
					let code = if inverter.for_preferred_brand { AdvisoryCode::BankSizedToInverter } else { AdvisoryCode::BankSizedToRunInverter };
					advisories.push(
						Advisory::new(code, Role::Bank)
							.value("requestedAh", current.total_ah())
							.value("deliveredAh", grown.total_ah())
							.value("units", f64::from(grown.units()))
							.value("inverterW", inverter.continuous_w),
					);
				}
				chosen = Some(grown);
			}
		}
	}

	let chosen = match chosen {
		Some(chosen) => chosen,
		None => {
			let capped = capped_bank(&options).ok_or_else(|| no_battery(spec))?;
			advisories.push(
				Advisory::new(AdvisoryCode::BankCountCapped, Role::Bank)
					.value("requestedAh", spec.capacity_ah)
					.value("deliveredAh", capped.total_ah()),
			);
			capped
		}
	};

	push_brand_fallback(advisories, Role::Bank, any_preferred && !chosen.battery.preferred);
	Ok(PlanBank {
		component_id: chosen.battery.component_id.clone(),
		model_id: chosen.battery.model_id.clone(),
		unit_voltage: chosen.unit_voltage,
		unit_ah: chosen.battery.ah,
		series: chosen.series,
		parallel: chosen.parallel,
		count: chosen.units(),
		total_ah: chosen.total_ah(),
		nominal_voltage: chosen.series * chosen.unit_voltage,
		parallel_mode: "daisy-chain",
	})
}

/// When no bank holds the capacity within the unit limit: as big as the limit allows.
fn capped_bank<'a>(options: &[BankOption<'a>]) -> Option<BankOption<'a>> {
	options
		.iter()
		.filter(|option| option.series <= MAX_BANK_UNITS)
		.map(|option| BankOption { parallel: MAX_BANK_UNITS / option.series, ..*option })
		.min_by(|a, b| {
			b.total_ah()
				.total_cmp(&a.total_ah())
				.then_with(|| b.battery.preferred.cmp(&a.battery.preferred))
				.then_with(|| compare_strings(&a.battery.model_id, &b.battery.model_id))
		})
}

pub(super) fn push_brand_fallback(advisories: &mut Vec<Advisory>, role: Role, fell_back: bool) {
	if fell_back {
		advisories.push(Advisory::new(AdvisoryCode::BrandFallback, role));
	}
}

/// "a" or "an" before a number read aloud.
pub(super) fn article(number: u64) -> &'static str {
	let mut leading = number;
	while leading >= 1000 {
		leading /= 1000;
	}
	if matches!(leading, 8 | 11 | 18 | 80..=89 | 800..=899) { "an" } else { "a" }
}

/// What a bank that is already chosen leaves for the inverter and its charger.
#[derive(Debug, Clone, Copy)]
pub(super) struct BankRoom {
	pub dc_load_a: f64,
	pub charger_room_a: f64,
	pub limits: BankLimits,
}

impl BankRoom {
	fn runs(&self, spec: &Spec, inverter_w: f64) -> bool {
		limits_run_inverter(self.limits, spec.system_v(), inverter_w, self.dc_load_a)
	}
}

fn inverter_matches(spec: &Spec, dc_voltage: f64, ac_voltage: f64) -> bool {
	spec.matches_system_v(dc_voltage) && spec.matches_ac_v(ac_voltage)
}

fn inverter_suits_room(room: &BankRoom, spec: &Spec, inverter: &InverterCandidate) -> bool {
	inverter_matches(spec, inverter.dc_voltage, inverter.ac_voltage) && room.runs(spec, inverter.continuous_w)
}

fn charger_suits_room(room: &BankRoom, spec: &Spec, unit: &InverterChargerCandidate, need_charger_fit: bool) -> bool {
	let charger_fits = match spec.charger_a {
		None => unit.charger_a <= room.charger_room_a + RATING_MARGIN,
		Some(wanted) => unit.charger_a >= wanted - RATING_MARGIN,
	};
	inverter_matches(spec, unit.dc_voltage, unit.ac_voltage) && room.runs(spec, unit.continuous_w) && (!need_charger_fit || charger_fits)
}

/// How mains gets in and out, given the request and what's on the list.
pub(super) fn ac_topology(spec: &Spec, candidates: &Candidates, room: Option<&BankRoom>, pin: Option<&Pin>) -> AcTopology {
	if spec.inverter_w <= 0.0 {
		return if spec.shore { AcTopology::AcdcOnly } else { AcTopology::None };
	}
	if !spec.shore {
		return AcTopology::InverterOnly;
	}
	if let Some(pin) = pin {
		if candidates.inverter_chargers.iter().any(|unit| pin.matches(&unit.component_id, &unit.model_id) && inverter_matches(spec, unit.dc_voltage, unit.ac_voltage)) {
			return AcTopology::InverterCharger;
		}
		if candidates.inverters.iter().any(|unit| pin.matches(&unit.component_id, &unit.model_id) && inverter_matches(spec, unit.dc_voltage, unit.ac_voltage)) && any_acdc_fits(spec, &candidates.acdcs) {
			return AcTopology::InverterPlusAcdc;
		}
	}
	if let Some(room) = room {
		let acdc_fits = any_acdc_fits(spec, &candidates.acdcs);
		let acdc_meets = acdc_fits
			&& spec.charger_a.is_none_or(|wanted| {
				candidates.acdcs.iter().any(|acdc| acdc_matches(spec, acdc) && acdc.amps >= wanted - RATING_MARGIN)
			});
		let floor = spec.inverter_w * NEAR_REQUEST - RATING_MARGIN;
		let chargers = &candidates.inverter_chargers;
		let inverters = &candidates.inverters;
		if chargers.iter().any(|unit| unit.preferred && unit.continuous_w >= floor && charger_suits_room(room, spec, unit, true)) {
			return AcTopology::InverterCharger;
		}
		if acdc_fits && inverters.iter().any(|unit| unit.preferred && unit.continuous_w >= floor && inverter_suits_room(room, spec, unit)) {
			return AcTopology::InverterPlusAcdc;
		}
		if chargers.iter().any(|unit| floor <= unit.continuous_w && charger_suits_room(room, spec, unit, true)) {
			return AcTopology::InverterCharger;
		}
		if acdc_meets && inverters.iter().any(|unit| floor <= unit.continuous_w && inverter_suits_room(room, spec, unit)) {
			return AcTopology::InverterPlusAcdc;
		}
		if chargers.iter().any(|unit| floor <= unit.continuous_w && charger_suits_room(room, spec, unit, false)) {
			return AcTopology::InverterCharger;
		}
		if acdc_fits && inverters.iter().any(|unit| floor <= unit.continuous_w && inverter_suits_room(room, spec, unit)) {
			return AcTopology::InverterPlusAcdc;
		}
	}
	let matching_chargers = candidates.inverter_chargers.iter().filter(|unit| inverter_matches(spec, unit.dc_voltage, unit.ac_voltage));
	let mut any_charger = false;
	for unit in matching_chargers {
		any_charger = true;
		if unit.preferred {
			return AcTopology::InverterCharger;
		}
	}
	if candidates.inverters.iter().any(|unit| unit.preferred && inverter_matches(spec, unit.dc_voltage, unit.ac_voltage)) {
		return AcTopology::InverterPlusAcdc;
	}
	if any_charger { AcTopology::InverterCharger } else { AcTopology::InverterPlusAcdc }
}

fn no_inverter(spec: &Spec) -> DesignError {
	let (dc, ac) = (spec.system_voltage, spec.ac_voltage);
	DesignError::no_candidates(Role::Inverter, format!("no {dc} V inverter with {} {ac} V output", article(u64::from(ac))))
}

fn inverter_advisories(spec: &Spec, meets: bool, chosen_w: f64, fell_back: bool, advisories: &mut Vec<Advisory>) {
	let requested = spec.inverter_w;
	if !meets {
		advisories.push(Advisory::new(AdvisoryCode::InverterBelowRequest, Role::Inverter).value("requestedW", requested).value("chosenW", chosen_w));
	} else if chosen_w < requested - RATING_MARGIN {
		advisories.push(Advisory::new(AdvisoryCode::InverterNearRequest, Role::Inverter).value("requestedW", requested).value("chosenW", chosen_w));
	}
	push_brand_fallback(advisories, Role::Inverter, fell_back);
}

/// A plain inverter.
pub(super) fn pick_inverter(spec: &Spec, inverters: &[InverterCandidate], room: Option<&BankRoom>, advisories: &mut Vec<Advisory>) -> Result<PlanInverter, DesignError> {
	let any_preferred = inverters.iter().any(|unit| unit.preferred);
	let floor = spec.inverter_w * NEAR_REQUEST;

	let in_room = room.and_then(|room| {
		let fitting: Vec<&InverterCandidate> = inverters.iter().filter(|unit| inverter_suits_room(room, spec, unit)).collect();
		smallest_meeting(&fitting, floor).map(|item| Picked { item, meets: true })
	});
	let pick = match in_room {
		Some(pick) => pick,
		None => {
			let fitting: Vec<&InverterCandidate> = inverters.iter().filter(|unit| inverter_matches(spec, unit.dc_voltage, unit.ac_voltage)).collect();
			smallest_meeting_or_largest(&fitting, floor).ok_or_else(|| no_inverter(spec))?
		}
	};
	inverter_advisories(spec, pick.meets, pick.item.continuous_w, any_preferred && !pick.item.preferred, advisories);
	Ok(PlanInverter {
		charger_a: None,
		continuous_w: pick.item.continuous_w,
		component_id: pick.item.component_id.clone(),
		model_id: pick.item.model_id.clone(),
		bonds_neutral_internally: pick.item.bonds_neutral_internally,
	})
}

/// An inverter with its own mains charger.
pub(super) fn pick_inverter_charger(spec: &Spec, units: &[InverterChargerCandidate], room: Option<&BankRoom>, advisories: &mut Vec<Advisory>) -> Result<PlanInverter, DesignError> {
	let any_preferred = units.iter().any(|unit| unit.preferred);
	let floor = spec.inverter_w * NEAR_REQUEST;

	let in_room = |need_charger_fit: bool| {
		room.and_then(|room| {
			let fitting: Vec<&InverterChargerCandidate> = units.iter().filter(|unit| charger_suits_room(room, spec, unit, need_charger_fit)).collect();
			smallest_meeting(&fitting, floor).map(|item| Picked { item, meets: true })
		})
	};
	let requested_charger = || {
		spec.charger_a.and_then(|wanted| {
			let fitting: Vec<&InverterChargerCandidate> =
				units.iter().filter(|unit| inverter_matches(spec, unit.dc_voltage, unit.ac_voltage) && unit.charger_a >= wanted - RATING_MARGIN).collect();
			smallest_meeting(&fitting, floor).map(|item| Picked { item, meets: true })
		})
	};
	let pick = match in_room(true).or_else(|| in_room(false)).or_else(requested_charger) {
		Some(pick) => pick,
		None => {
			let fitting: Vec<&InverterChargerCandidate> = units.iter().filter(|unit| inverter_matches(spec, unit.dc_voltage, unit.ac_voltage)).collect();
			smallest_meeting_or_largest(&fitting, floor).ok_or_else(|| no_inverter(spec))?
		}
	};
	inverter_advisories(spec, pick.meets, pick.item.continuous_w, any_preferred && !pick.item.preferred, advisories);
	if let Some(wanted) = spec.charger_a {
		if pick.item.charger_a < wanted - RATING_MARGIN {
			advisories.push(Advisory::new(AdvisoryCode::ChargerBelowRequest, Role::Inverter).value("requestedA", wanted).value("chosenA", pick.item.charger_a));
		}
	}
	Ok(PlanInverter {
		charger_a: Some(pick.item.charger_a),
		continuous_w: pick.item.continuous_w,
		component_id: pick.item.component_id.clone(),
		model_id: pick.item.model_id.clone(),
		bonds_neutral_internally: pick.item.bonds_neutral_internally,
	})
}

/// Why a pinned inverter can't be used.
pub(super) fn inverter_pin_rejection(spec: &Spec, candidates: &Candidates, topology: AcTopology, pin: &Pin) -> Advisory {
	let plain = candidates.inverters.iter().find(|unit| pin.matches(&unit.component_id, &unit.model_id)).map(|unit| (unit.dc_voltage, unit.ac_voltage));
	let charger = candidates.inverter_chargers.iter().find(|unit| pin.matches(&unit.component_id, &unit.model_id)).map(|unit| (unit.dc_voltage, unit.ac_voltage));
	let wants_charger = topology == AcTopology::InverterCharger;
	let wanted_kind_found = if wants_charger { charger.is_some() } else { plain.is_some() };
	let volts = match (wants_charger, plain, charger) {
		(_, None, None) => return Advisory::pin_ignored(Role::Inverter, PinReason::Other),
		(true, _, Some(found)) => found,
		(_, Some(found), _) => found,
		(_, None, Some(found)) => found,
	};
	if !spec.matches_system_v(volts.0) {
		return pin_voltage_rejection(Role::Inverter, spec, volts.0, volts.0);
	}
	if !spec.matches_ac_v(volts.1) {
		return Advisory::pin_ignored(Role::Inverter, PinReason::AcVoltage).value("pinnedAcV", volts.1).value("acV", spec.ac_v());
	}
	if wanted_kind_found {
		Advisory::pin_ignored(Role::Inverter, PinReason::Other)
	} else if wants_charger {
		Advisory::pin_ignored(Role::Inverter, PinReason::NeedsInverterCharger)
	} else {
		Advisory::pin_ignored(Role::Inverter, PinReason::NeedsInverter)
	}
}

/// A pinned part on the wrong DC voltage.
pub(super) fn pin_voltage_rejection(role: Role, spec: &Spec, min_v: f64, max_v: f64) -> Advisory {
	let advisory = Advisory::pin_ignored(role, PinReason::DcVoltage);
	let advisory = if (min_v - max_v).abs() < VOLTAGE_MARGIN { advisory.value("pinnedV", min_v) } else { advisory.value("pinnedMinV", min_v).value("pinnedMaxV", max_v) };
	advisory.value("systemV", spec.system_v())
}

/// The inverter a pin or the list would give, before any bank exists. Advisories don't count here.
pub(super) fn preview_inverter(spec: &Spec, candidates: &Candidates, pins: &Pins) -> Option<PlanInverter> {
	let pin = pins.inverter.as_ref();
	let topology = ac_topology(spec, candidates, None, pin);
	let mut ignored = Vec::new();
	match topology {
		AcTopology::InverterOnly | AcTopology::InverterPlusAcdc => {
			if let Some(pin) = pin {
				let pinned: Vec<InverterCandidate> = candidates.inverters.iter().filter(|unit| pin.matches(&unit.component_id, &unit.model_id)).take(1).cloned().collect();
				if !pinned.is_empty() {
					if let Ok(unit) = pick_inverter(spec, &pinned, None, &mut ignored) {
						return Some(unit);
					}
				}
			}
			pick_inverter(spec, &candidates.inverters, None, &mut ignored).ok()
		}
		AcTopology::InverterCharger => {
			if let Some(pin) = pin {
				let pinned: Vec<InverterChargerCandidate> = candidates.inverter_chargers.iter().filter(|unit| pin.matches(&unit.component_id, &unit.model_id)).take(1).cloned().collect();
				if !pinned.is_empty() {
					if let Ok(unit) = pick_inverter_charger(spec, &pinned, None, &mut ignored) {
						return Some(unit);
					}
				}
			}
			pick_inverter_charger(spec, &candidates.inverter_chargers, None, &mut ignored).ok()
		}
		_ => None,
	}
}

/// Charging voltage for a nominal system voltage: the nearest row within 10%, else scaled from 12 V.
pub(super) fn charging_voltage(nominal: f64) -> f64 {
	const ROWS: [(u32, f64); 3] = [(12, 14.4), (24, 28.8), (48, 57.6)];
	let relative_gap = |row_v: u32| (nominal / f64::from(row_v) - 1.0).abs();
	let mut nearest: Option<(u32, f64)> = None;
	for row in ROWS {
		if relative_gap(row.0) <= 0.1 && nearest.is_none_or(|best| relative_gap(row.0) < relative_gap(best.0)) {
			nearest = Some(row);
		}
	}
	nearest.map_or(nominal * 14.4 / 12.0, |row| row.1)
}

/// Something that can charge from an array.
#[derive(Debug, Clone)]
pub(super) struct Controller<'a> {
	pub model_id: &'a str,
	pub max_isc: Option<f64>,
	pub max_pv_w: Option<f64>,
	pub amps: f64,
	pub max_voc: f64,
	pub dc_min_v: f64,
	pub dc_max_v: f64,
	/// Where the candidate it came from sits in its list.
	pub index: usize,
	pub inputs: u32,
	pub preferred: bool,
}

/// One controller and wiring for one array.
#[derive(Debug, Clone)]
struct ArrayOption<'a> {
	controller: &'a Controller<'a>,
	cold_voc: f64,
	array_isc: f64,
	shortfall_a: f64,
	series: u32,
	parallel: u32,
	inputs: u32,
	vmp_margin: bool,
	meets_amps: bool,
}

struct ArrayRequest<'a> {
	nominal_v: f64,
	charging_v: f64,
	cold_multiplier: f64,
	controllers: &'a [Controller<'a>],
	wanted_a: Option<f64>,
	role: Role,
}

fn array_option_order(a: &ArrayOption, b: &ArrayOption) -> Ordering {
	b.vmp_margin
		.cmp(&a.vmp_margin)
		.then_with(|| b.meets_amps.cmp(&a.meets_amps))
		.then_with(|| a.shortfall_a.total_cmp(&b.shortfall_a))
		.then_with(|| b.controller.preferred.cmp(&a.controller.preferred))
		.then_with(|| a.controller.max_voc.total_cmp(&b.controller.max_voc))
		.then_with(|| if a.meets_amps { a.controller.amps.total_cmp(&b.controller.amps) } else { b.controller.amps.total_cmp(&a.controller.amps) })
		.then_with(|| b.series.cmp(&a.series))
		.then_with(|| compare_strings(a.controller.model_id, b.controller.model_id))
}

/// The best wiring of `count` panels: every series/parallel split against every controller.
fn best_array_option<'a>(request: &ArrayRequest<'a>, panel: &PanelCandidate, count: u32, required_a: f64) -> Option<ArrayOption<'a>> {
	if count == 0 {
		return None;
	}
	let nominal = request.nominal_v;
	// A DC-DC combo holds its own current, so the array's limit doesn't apply to it.
	let clipped_by_array = !(nominal <= 0.0) && request.role != Role::Dcdc;
	let total_w = panel.w * f64::from(count);
	let array_limit_a = total_w * 1.25 / nominal;
	let min_vmp = request.charging_v + 5.0;
	let mut best: Option<ArrayOption<'a>> = None;
	for series in (1..=count).filter(|series| count % series == 0) {
		let parallel = count / series;
		let cold_voc = request.cold_multiplier * (panel.voc * f64::from(series));
		let array_isc = panel.isc * f64::from(parallel);
		let vmp_margin = panel.vmp * f64::from(series) >= min_vmp;
		for controller in request.controllers {
			let inputs = (2..=controller.inputs.min(parallel)).rev().find(|inputs| parallel % inputs == 0).unwrap_or(1);
			let strings_per_input = parallel / inputs;
			let fits = controller.dc_min_v - RATING_MARGIN <= nominal
				&& nominal <= controller.dc_max_v + RATING_MARGIN
				&& cold_voc <= controller.max_voc
				&& controller.max_isc.is_none_or(|max| max >= panel.isc * f64::from(strings_per_input) * 1.25)
				&& controller.max_pv_w.is_none_or(|max| total_w <= max + RATING_MARGIN);
			if !fits {
				continue;
			}
			let usable_a = if clipped_by_array { controller.amps.min(array_limit_a) } else { controller.amps };
			let shortfall_a = request.wanted_a.map_or(0.0, |wanted| (usable_a - wanted).max(0.0));
			let option = ArrayOption { controller, cold_voc, array_isc, shortfall_a, series, parallel, inputs, vmp_margin, meets_amps: controller.amps >= required_a - RATING_MARGIN };
			best = match best {
				Some(current) if array_option_order(&current, &option) != Ordering::Greater => Some(current),
				_ => Some(option),
			};
		}
	}
	best
}

fn sized_array_order(a: &(&PanelCandidate, u32), b: &(&PanelCandidate, u32)) -> Ordering {
	let total = |entry: &(&PanelCandidate, u32)| entry.0.w * f64::from(entry.1);
	let from_200w = |entry: &(&PanelCandidate, u32)| (entry.0.w - 200.0).abs();
	b.0.preferred
		.cmp(&a.0.preferred)
		.then_with(|| total(a).total_cmp(&total(b)))
		.then_with(|| from_200w(a).total_cmp(&from_200w(b)))
		.then_with(|| a.1.cmp(&b.1))
		.then_with(|| compare_strings(&a.0.model_id, &b.0.model_id))
}

/// The most panels of one kind any controller can take.
fn largest_array_for_panel<'a>(request: &ArrayRequest<'a>, panel: &PanelCandidate) -> Option<(u32, f64, ArrayOption<'a>)> {
	(1..=MAX_ARRAY_PANELS).rev().find_map(|count| {
		let required_a = (panel.w * f64::from(count) / request.charging_v - RATING_MARGIN).ceil();
		best_array_option(request, panel, count, required_a).map(|option| (count, required_a, option))
	})
}

/// An array and the controller it goes on.
#[derive(Debug, Clone)]
pub(super) struct SolarPick {
	pub array: PlanArray,
	pub controller_index: usize,
	pub inputs: u32,
	pub meets_amps: bool,
	pub vmp_margin: bool,
	pub capped: bool,
}

/// Chooses panels and how to wire them, trying each panel at the count the request needs, then the
/// largest array that any controller will take.
pub(super) fn pick_solar(spec: &Spec, panels: &[PanelCandidate], controllers: &[Controller<'_>], role: Role, wanted_a: Option<f64>, advisories: &mut Vec<Advisory>) -> Result<SolarPick, DesignError> {
	if controllers.is_empty() {
		return Err(DesignError::no_candidates(role, "no solar charge controller candidates"));
	}
	let solar_w = spec.solar_w;
	let nominal_v = spec.system_v();
	let charging_v = charging_voltage(nominal_v);
	let cold_multiplier = cold_voc_multiplier(spec.site_min_temp_c);
	let big_enough: Vec<&PanelCandidate> = panels.iter().filter(|panel| panel.w >= solar_w.min(100.0) - RATING_MARGIN).collect();
	if big_enough.is_empty() {
		let article = article((solar_w.abs().trunc()) as u64);
		return Err(DesignError::no_candidates(Role::Array, format!("no solar panel builds {article} {solar_w} W array")));
	}
	let request = ArrayRequest { nominal_v, charging_v, cold_multiplier, controllers, wanted_a, role };

	let mut sized: Vec<(&PanelCandidate, u32)> = big_enough
		.iter()
		.filter_map(|panel| {
			let count = (solar_w / panel.w - RATING_MARGIN).ceil() as u32;
			(count <= MAX_ARRAY_PANELS).then_some((*panel, count.max(1)))
		})
		.collect();
	sized.sort_by(sized_array_order);

	let capped = sized.is_empty();
	let required_a = (solar_w / charging_v - RATING_MARGIN).ceil();
	let found = if capped {
		largest_array_overall(&request, &big_enough)
	} else {
		sized.iter().find_map(|&(panel, count)| best_array_option(&request, panel, count, required_a).map(|option| (panel, count, required_a, option)))
	};
	let Some((panel, count, required_a, option)) = found else {
		let article = article((solar_w.abs().trunc()) as u64);
		return Err(DesignError::no_feasible_array(Role::Array, format!("no charge controller takes {article} {solar_w} W array at {} V", spec.system_voltage)));
	};

	let total_w = panel.w * f64::from(count);
	if capped {
		advisories.push(Advisory::new(AdvisoryCode::ArrayCountCapped, Role::Array).value("requestedW", solar_w).value("deliveredW", total_w).value("panels", f64::from(count)));
	}
	let string_vmp = panel.vmp * f64::from(option.series);
	if !option.vmp_margin {
		advisories.push(Advisory::new(AdvisoryCode::VmpMarginDropped, Role::Array).value("stringVmp", string_vmp).value("chargingVoltage", charging_v));
	}
	if !option.meets_amps {
		advisories.push(Advisory::new(AdvisoryCode::MpptClipping, role).value("requiredA", required_a).value("chosenA", option.controller.amps));
	}
	push_brand_fallback(advisories, Role::Array, panels.iter().any(|panel| panel.preferred) && !panel.preferred);
	push_brand_fallback(advisories, role, controllers.iter().any(|controller| controller.preferred) && !option.controller.preferred);

	let strings_per_input = option.parallel / option.inputs;
	Ok(SolarPick {
		array: PlanArray {
			component_id: panel.component_id.clone(),
			model_id: panel.model_id.clone(),
			panel_w: panel.w,
			voc: panel.voc,
			vmp: panel.vmp,
			imp: panel.imp,
			isc: panel.isc,
			count,
			series: option.series,
			parallel: option.parallel,
			combine: match strings_per_input {
				0 | 1 => Combine::None,
				2..=4 => Combine::Mc4,
				_ => Combine::Busbar,
			},
			string_fuses: strings_per_input > 2,
			string_voc: panel.voc * f64::from(option.series),
			string_vmp,
			cold_voc_multiplier: cold_multiplier,
			cold_voc: option.cold_voc,
			array_isc: option.array_isc,
			total_w,
			charging_voltage: charging_v,
			required_charge_a: required_a,
		},
		controller_index: option.controller.index,
		inputs: option.inputs,
		meets_amps: option.meets_amps,
		vmp_margin: option.vmp_margin,
		capped,
	})
}

/// When no panel reaches the request within the panel limit.
fn largest_array_overall<'a, 'p>(request: &ArrayRequest<'a>, panels: &[&'p PanelCandidate]) -> Option<(&'p PanelCandidate, u32, f64, ArrayOption<'a>)> {
	let mut best: Option<(&PanelCandidate, u32, f64, ArrayOption<'a>)> = None;
	for &panel in panels {
		let Some((count, required_a, option)) = largest_array_for_panel(request, panel) else { continue };
		best = match best {
			Some(current) => {
				let current_total = current.0.w * f64::from(current.1);
				let next_total = panel.w * f64::from(count);
				let order = next_total
					.total_cmp(&current_total)
					.then_with(|| panel.preferred.cmp(&current.0.preferred))
					.then_with(|| option.vmp_margin.cmp(&current.3.vmp_margin))
					.then_with(|| option.meets_amps.cmp(&current.3.meets_amps))
					.then_with(|| current.1.cmp(&count))
					.then_with(|| compare_strings(&current.0.model_id, &panel.model_id));
				if order == Ordering::Greater { Some((panel, count, required_a, option)) } else { Some(current) }
			}
			None => Some((panel, count, required_a, option)),
		};
	}
	best
}

pub(super) fn mppt_controllers(mppts: &[MpptCandidate]) -> Vec<Controller<'_>> {
	mppts
		.iter()
		.enumerate()
		.map(|(index, mppt)| Controller {
			model_id: &mppt.model_id,
			max_isc: mppt.max_isc,
			max_pv_w: mppt.max_pv_w,
			amps: mppt.amps,
			max_voc: mppt.max_voc,
			dc_min_v: mppt.dc_min_v,
			dc_max_v: mppt.dc_max_v,
			index,
			inputs: 1,
			preferred: mppt.preferred,
		})
		.collect()
}

/// A rough charger size for a bank, before the bank's real room is known.
pub(super) fn estimated_charger_amps(spec: &Spec, total_ah: f64, acdcs: &[AcdcCandidate]) -> f64 {
	if spec.charger_a.is_some() {
		return likely_acdc_amps(spec, acdcs);
	}
	let (low, high) = (total_ah * 0.1, total_ah * 0.2);
	let in_window = |acdc: &&AcdcCandidate| acdc_matches(spec, acdc) && acdc.amps >= low - RATING_MARGIN && acdc.amps <= high + RATING_MARGIN;
	if let Some(amps) = acdcs.iter().filter(in_window).map(|acdc| acdc.amps).reduce(f64::min) {
		return amps;
	}
	let fitting: Vec<&AcdcCandidate> = acdcs.iter().filter(|acdc| acdc_matches(spec, acdc)).collect();
	smallest_meeting_or_largest(&fitting, low).map_or(0.0, |pick| pick.item.amps)
}

/// What charging room the bank has left for a source.
#[derive(Debug, Clone, Copy)]
pub(super) struct ChargeRoom {
	pub room_a: f64,
	pub acceptance_a: f64,
}

fn rated(component_id: &str, model_id: &str, amps: f64) -> RatedPart {
	RatedPart { component_id: component_id.to_owned(), model_id: model_id.to_owned(), amps }
}

fn no_mains_charger(spec: &Spec) -> DesignError {
	DesignError::no_candidates(Role::Acdc, format!("no {} V mains charger", spec.system_voltage))
}

/// A mains charger: as asked for, or about a seventh of the bank's capacity and within its room.
pub(super) fn pick_acdc(spec: &Spec, total_ah: f64, acdcs: &[AcdcCandidate], room: Option<ChargeRoom>, advisories: &mut Vec<Advisory>) -> Result<RatedPart, DesignError> {
	let any_preferred = acdcs.iter().any(|acdc| acdc.preferred);
	let fitting: Vec<&AcdcCandidate> = acdcs.iter().filter(|acdc| acdc_matches(spec, acdc)).collect();
	let done = |chosen: &AcdcCandidate, advisories: &mut Vec<Advisory>| {
		push_brand_fallback(advisories, Role::Acdc, any_preferred && !chosen.preferred);
		rated(&chosen.component_id, &chosen.model_id, chosen.amps)
	};

	if let Some(wanted) = spec.charger_a {
		let pick = smallest_meeting_or_largest(&fitting, wanted).ok_or_else(|| no_mains_charger(spec))?;
		if !pick.meets {
			advisories.push(Advisory::new(AdvisoryCode::ChargerBelowRequest, Role::Acdc).value("requestedA", wanted).value("chosenA", pick.item.amps));
		}
		return Ok(done(pick.item, advisories));
	}

	let (low, high, ideal) = (total_ah * 0.1, total_ah * 0.2, total_ah * 0.15);
	let window: Vec<&AcdcCandidate> = fitting.iter().copied().filter(|c| c.amps >= low - RATING_MARGIN && c.amps <= high + RATING_MARGIN).collect();
	let nearest = |within_room: bool, only_preferred: bool| {
		window
			.iter()
			.copied()
			.filter(|c| !(within_room && room.is_some_and(|room| c.amps > room.room_a + RATING_MARGIN)) && (!only_preferred || c.preferred))
			.min_by(|a, b| {
				(a.amps - ideal)
					.abs()
					.total_cmp(&(b.amps - ideal).abs())
					.then_with(|| a.amps.total_cmp(&b.amps))
					.then_with(|| compare_strings(&a.model_id, &b.model_id))
			})
	};
	let largest_in_room = room.filter(|_| !window.is_empty()).and_then(|room| {
		let in_room: Vec<&AcdcCandidate> = fitting.iter().copied().filter(|c| c.amps <= room.room_a + RATING_MARGIN).collect();
		let any_preferred = in_room.iter().any(|c| c.preferred);
		in_room
			.into_iter()
			.filter(|c| !any_preferred || c.preferred)
			.max_by(|a, b| a.amps.total_cmp(&b.amps).then_with(|| compare_strings(&b.model_id, &a.model_id)))
	});

	if let Some(chosen) = nearest(true, true).or_else(|| nearest(true, false)) {
		return Ok(done(chosen, advisories));
	}
	if let Some(chosen) = largest_in_room {
		let acceptance = room.map_or(0.0, |room| room.acceptance_a);
		advisories.push(Advisory::new(AdvisoryCode::ChargerSizedToBank, Role::Acdc).value("wantedA", low).value("chosenA", chosen.amps).value("acceptanceA", acceptance));
		return Ok(done(chosen, advisories));
	}
	if room.is_some() {
		let any_preferred = window.iter().any(|c| c.preferred);
		if let Some(chosen) = window.iter().copied().filter(|c| !any_preferred || c.preferred).min_by(|a, b| a.amps.total_cmp(&b.amps).then_with(|| compare_strings(&a.model_id, &b.model_id))) {
			return Ok(done(chosen, advisories));
		}
	}
	if let Some(chosen) = nearest(false, true).or_else(|| nearest(false, false)) {
		return Ok(done(chosen, advisories));
	}
	let pick = smallest_meeting_or_largest(&fitting, low).ok_or_else(|| no_mains_charger(spec))?;
	advisories.push(Advisory::new(AdvisoryCode::ShoreChargerOutsideWindow, Role::Acdc).value("minA", low).value("maxA", high).value("chosenA", pick.item.amps));
	Ok(done(pick.item, advisories))
}

/// A DC-DC charger that runs from a 12 V alternator and charges this bank.
fn dcdc_fits(spec: &Spec, dcdc: &DcdcCandidate) -> bool {
	let bank_v = spec.system_v();
	dcdc.in_min_v - RATING_MARGIN <= 12.0 && dcdc.in_max_v + RATING_MARGIN >= 12.0 && bank_v >= dcdc.out_min_v - RATING_MARGIN && dcdc.out_max_v + RATING_MARGIN >= bank_v
}

fn no_dcdc(spec: &Spec) -> DesignError {
	DesignError::no_candidates(Role::Dcdc, format!("no DC-DC charger from a 12 V alternator to {} V", spec.system_voltage))
}

/// The usual charge rate of a bank from its alternator, as asked for or by size.
fn dcdc_target_a(spec: &Spec, total_ah: f64) -> f64 {
	spec.dcdc_a.unwrap_or(if total_ah <= 200.0 { 30.0 } else { 50.0 })
}

fn pick_alternator(dcdc_amps: f64, alternators: &[AlternatorCandidate], advisories: &mut Vec<Advisory>) -> Result<RatedPart, DesignError> {
	let target = dcdc_amps / 0.35;
	let any_preferred = alternators.iter().any(|alternator| alternator.preferred);
	let fitting: Vec<&AlternatorCandidate> = alternators.iter().filter(|alternator| (alternator.v - 12.0).abs() < VOLTAGE_MARGIN).collect();
	let pick = smallest_meeting_or_largest(&fitting, target).ok_or_else(|| DesignError::no_candidates(Role::Alternator, "no 12 V alternator"))?;
	if !pick.meets {
		advisories.push(Advisory::new(AdvisoryCode::AlternatorBelowTarget, Role::Alternator).value("targetA", target).value("chosenA", pick.item.amps));
	}
	push_brand_fallback(advisories, Role::Alternator, any_preferred && !pick.item.preferred);
	Ok(rated(&pick.item.component_id, &pick.item.model_id, pick.item.amps))
}

/// The DC-DC charger and the alternator behind it.
pub(super) fn pick_dcdc_and_alternator(spec: &Spec, total_ah: f64, dcdcs: &[DcdcCandidate], alternators: &[AlternatorCandidate], room: Option<ChargeRoom>, advisories: &mut Vec<Advisory>) -> Result<PlanAlternator, DesignError> {
	let target = dcdc_target_a(spec, total_ah);
	let any_preferred = dcdcs.iter().any(|dcdc| dcdc.preferred);
	let fitting: Vec<&DcdcCandidate> = dcdcs.iter().filter(|dcdc| dcdc_fits(spec, dcdc)).collect();

	let (chosen, fell_back) = match room.filter(|_| spec.dcdc_a.is_none()) {
		None => {
			let pick = smallest_meeting_or_largest(&fitting, target).ok_or_else(|| no_dcdc(spec))?;
			if !pick.meets {
				advisories.push(Advisory::new(AdvisoryCode::DcdcBelowTarget, Role::Dcdc).value("targetA", target).value("chosenA", pick.item.amps));
			}
			(pick.item, any_preferred && !pick.item.preferred)
		}
		Some(room) => {
			let in_room: Vec<&DcdcCandidate> = fitting.iter().copied().filter(|c| c.amps <= room.room_a + RATING_MARGIN).collect();
			let chosen = match smallest_meeting(&in_room, target) {
				Some(chosen) => chosen,
				None => {
					let any_in_room_preferred = in_room.iter().any(|c| c.preferred);
					let largest = in_room.iter().copied().filter(|c| !any_in_room_preferred || c.preferred).max_by(|a, b| a.amps.total_cmp(&b.amps).then_with(|| compare_strings(&b.model_id, &a.model_id)));
					match largest {
						Some(chosen) => chosen,
						None => smallest_meeting_or_largest(&fitting, room.room_a).ok_or_else(|| no_dcdc(spec))?.item,
					}
				}
			};
			if chosen.amps < target - RATING_MARGIN {
				advisories.push(Advisory::new(AdvisoryCode::ChargerSizedToBank, Role::Dcdc).value("wantedA", target).value("chosenA", chosen.amps).value("acceptanceA", room.acceptance_a));
			}
			(chosen, any_preferred && !chosen.preferred)
		}
	};
	push_brand_fallback(advisories, Role::Dcdc, fell_back);
	let alternator = pick_alternator(chosen.amps, alternators, advisories)?;
	Ok(PlanAlternator {
		alternator,
		dcdc: rated(&chosen.component_id, &chosen.model_id, chosen.amps),
		charges_solar: false,
		shared_negative: chosen.shared_negative,
	})
}

/// How much an alternator is likely to put into the bank, before anything else has been chosen.
pub(super) fn alternator_estimate_a(spec: &Spec, total_ah: f64, candidates: &Candidates, pins: &Pins) -> f64 {
	if !spec.alternator {
		return 0.0;
	}
	let pinned: Vec<DcdcCandidate> = pins.dcdc.as_ref().map_or_else(Vec::new, |pin| candidates.dcdcs.iter().filter(|dcdc| pin.matches(&dcdc.component_id, &dcdc.model_id)).take(1).cloned().collect());
	if pinned.is_empty() && spec.dcdc_a.is_none() {
		return candidates.dcdcs.iter().filter(|dcdc| dcdc_fits(spec, dcdc)).map(|dcdc| dcdc.amps).reduce(f64::min).unwrap_or(0.0);
	}
	let list = if pinned.is_empty() { &candidates.dcdcs } else { &pinned };
	let mut ignored = Vec::new();
	pick_dcdc_and_alternator(spec, total_ah, list, &candidates.alternators, None, &mut ignored).map_or(0.0, |plan| plan.dcdc.amps)
}

/// Why a pinned DC-DC charger can't be used.
pub(super) fn dcdc_pin_rejection(spec: &Spec, candidates: &Candidates, pin: &Pin) -> Advisory {
	let windows = candidates
		.dcdcs
		.iter()
		.find(|c| pin.matches(&c.component_id, &c.model_id))
		.map(|c| (c.in_min_v, c.in_max_v, c.out_min_v, c.out_max_v))
		.or_else(|| candidates.combos.iter().find(|c| pin.matches(&c.component_id, &c.model_id)).map(|c| (c.in_min_v, c.in_max_v, c.out_min_v, c.out_max_v)));
	let Some((in_min, in_max, out_min, out_max)) = windows else {
		return Advisory::pin_ignored(Role::Dcdc, PinReason::Other);
	};
	if !(in_min - RATING_MARGIN <= 12.0 && in_max + RATING_MARGIN >= 12.0) {
		let advisory = Advisory::pin_ignored(Role::Dcdc, PinReason::AlternatorVoltage);
		let advisory = if (in_min - in_max).abs() < VOLTAGE_MARGIN { advisory.value("pinnedV", in_min) } else { advisory.value("pinnedMinV", in_min).value("pinnedMaxV", in_max) };
		return advisory.value("alternatorV", 12.0);
	}
	let bank_v = spec.system_v();
	if !(bank_v >= out_min - RATING_MARGIN && out_max + RATING_MARGIN >= bank_v) {
		return pin_voltage_rejection(Role::Dcdc, spec, out_min, out_max);
	}
	Advisory::pin_ignored(Role::Dcdc, PinReason::Other)
}

/// What the plan's solar charging would deliver.
pub(super) fn solar_amps(solar: Option<&PlanSolar>, system_voltage: u32) -> f64 {
	let Some(solar) = solar else { return 0.0 };
	let amps = match (&solar.mppt, solar.on_inverter) {
		(Some(mppt), _) => mppt.amps,
		(None, Some(on_inverter)) => on_inverter.amps,
		(None, None) => return 0.0,
	};
	if system_voltage == 0 {
		return amps;
	}
	amps.min(solar.array.total_w * 1.25 / f64::from(system_voltage))
}

/// Solar on a list of charge controllers.
pub(super) fn solar_on_mppts(spec: &Spec, panels: &[PanelCandidate], mppts: &[MpptCandidate], wanted_a: Option<f64>, advisories: &mut Vec<Advisory>) -> Result<PlanSolar, DesignError> {
	let controllers = mppt_controllers(mppts);
	let pick = pick_solar(spec, panels, &controllers, Role::Mppt, wanted_a, advisories)?;
	let mppt = &mppts[pick.controller_index];
	Ok(PlanSolar {
		array: pick.array,
		mppt: Some(PlanMppt { component_id: mppt.component_id.clone(), model_id: mppt.model_id.clone(), amps: mppt.amps, max_voc: mppt.max_voc, max_isc: mppt.max_isc, max_pv_w: mppt.max_pv_w }),
		on_inverter: None,
	})
}

/// The inverter's built-in charger, if it can take the array and meet what the system needs.
pub(super) fn solar_on_inverter(spec: &Spec, panels: &[PanelCandidate], builtin: &BuiltInMppt, wanted_a: f64, advisories: &mut Vec<Advisory>) -> Option<PlanSolar> {
	let controller = Controller {
		model_id: "",
		max_isc: builtin.max_isc,
		max_pv_w: builtin.max_pv_w,
		amps: builtin.amps,
		max_voc: builtin.max_voc,
		dc_min_v: spec.system_v(),
		dc_max_v: spec.system_v(),
		index: 0,
		inputs: builtin.trackers,
		preferred: true,
	};
	let mut own = Vec::new();
	let pick = pick_solar(spec, panels, std::slice::from_ref(&controller), Role::Inverter, Some(wanted_a), &mut own).ok()?;
	if !(pick.meets_amps && !pick.capped) {
		return None;
	}
	advisories.append(&mut own);
	Some(PlanSolar { array: pick.array, mppt: None, on_inverter: Some(OnInverter { inputs: pick.inputs, amps: builtin.amps }) })
}

/// The amps a solar charger is likely to need, before the bank is known.
pub(super) fn likely_solar_a(spec: &Spec, candidates: &Candidates) -> f64 {
	if spec.solar_w <= 0.0 {
		return 0.0;
	}
	let system_v = spec.system_v();
	let delivered = |mppt: &MpptCandidate| -> Option<f64> {
		let mut local = Vec::new();
		let solar = solar_on_mppts(spec, &candidates.panels, std::slice::from_ref(mppt), None, &mut local).ok()?;
		if local.iter().any(|advisory| advisory.code == AdvisoryCode::MpptClipping) {
			return None;
		}
		Some(mppt.amps.min(solar.array.total_w * 1.25 / system_v))
	};
	match candidates.mppts.iter().filter_map(delivered).reduce(f64::min) {
		Some(amps) => amps,
		None => ((spec.solar_w / charging_voltage(system_v) - RATING_MARGIN).ceil() * 1.25).ceil().min(spec.solar_w * 1.25 / system_v),
	}
}

/// A combined DC-DC and solar charger, and the alternator behind it, when one suits the system.
pub(super) fn pick_combo(spec: &Spec, total_ah: f64, combos: &[&ComboCandidate], panels: &[PanelCandidate], pinned: bool, room: Option<ChargeRoom>, alternators: &[AlternatorCandidate], advisories: &mut Vec<Advisory>) -> Option<(PlanSolar, PlanAlternator)> {
	let target = dcdc_target_a(spec, total_ah);
	let room = room.filter(|_| spec.dcdc_a.is_none() && !pinned);
	let bank_v = spec.system_v();
	let mut list: Vec<&ComboCandidate> = combos
		.iter()
		.copied()
		.filter(|c| {
			c.in_min_v - RATING_MARGIN <= 12.0
				&& c.in_max_v + RATING_MARGIN >= 12.0
				&& bank_v >= c.out_min_v - RATING_MARGIN
				&& bank_v <= c.out_max_v + RATING_MARGIN
				&& (pinned || (c.preferred && room.is_none_or(|room| c.amps <= room.room_a + RATING_MARGIN)))
		})
		.collect();
	let meets_target = |c: &&ComboCandidate| c.amps >= target - RATING_MARGIN;
	let held_back_by_bank = room.is_some() && !list.iter().any(meets_target);
	if !held_back_by_bank && !pinned {
		list.retain(meets_target);
	}
	list.sort_by(|a, b| a.amps.total_cmp(&b.amps).then_with(|| compare_strings(&a.model_id, &b.model_id)));
	if held_back_by_bank {
		list.reverse();
	}
	for combo in list {
		let controller = Controller {
			model_id: &combo.model_id,
			max_isc: combo.max_isc,
			max_pv_w: combo.max_pv_w,
			amps: combo.amps,
			max_voc: combo.max_voc,
			dc_min_v: combo.out_min_v,
			dc_max_v: combo.out_max_v,
			index: 0,
			inputs: 1,
			preferred: combo.preferred,
		};
		let mut local = Vec::new();
		let Ok(pick) = pick_solar(spec, panels, std::slice::from_ref(&controller), Role::Dcdc, None, &mut local) else { continue };
		if pick.capped || !(pinned || (pick.meets_amps && pick.vmp_margin)) {
			continue;
		}
		// The charger's own advisories read before the array's, whichever was worked out first.
		let mut own = Vec::new();
		if combo.amps < target - RATING_MARGIN {
			own.push(if held_back_by_bank {
				Advisory::new(AdvisoryCode::ChargerSizedToBank, Role::Dcdc).value("wantedA", target).value("chosenA", combo.amps).value("acceptanceA", room.map_or(0.0, |room| room.acceptance_a))
			} else {
				Advisory::new(AdvisoryCode::DcdcBelowTarget, Role::Dcdc).value("targetA", target).value("chosenA", combo.amps)
			});
		}
		let alternator = pick_alternator(combo.amps, alternators, &mut own).ok()?;
		advisories.append(&mut own);
		advisories.append(&mut local);
		return Some((
			PlanSolar { array: pick.array, mppt: None, on_inverter: None },
			PlanAlternator { alternator, dcdc: rated(&combo.component_id, &combo.model_id, combo.amps), charges_solar: true, shared_negative: combo.shared_negative },
		));
	}
	None
}
