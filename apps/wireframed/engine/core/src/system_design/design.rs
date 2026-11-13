//! The design itself: what the rest of the system demands of the bank, one pass of choosing parts
//! against those demands, and a second pass when the first shows the bank was the limit.

use super::input::*;
use super::netlist::{build_netlist, ways_needed, NetlistInput};
use super::pick::*;
use super::plan::*;

const PLAN_VERSION: u32 = 1;
/// Ampacity of the distribution bus when no isolator is listed.
const DEFAULT_ISOLATOR_LADDER: [f64; 5] = [100.0, 200.0, 300.0, 500.0, 600.0];

/// Runs the design, returning the plan and the demand it settled on.
pub fn design(input: &DesignInput) -> Result<(Plan, Demand), DesignError> {
	let spec = normalize_spec(&input.spec)?;
	let mut ignored = Vec::new();
	let candidates = input.candidates.without_wide().sanitized(&mut ignored);
	let pins = spec.pins.clone().unwrap_or_default();

	let mut omitted = Vec::new();
	let loads = resolve_loads(&spec, &input.spec, &input.parts.loads, &mut omitted);
	let dc_load_a = dc_load_at_battery(&spec, &loads);

	let preview = preview_inverter(&spec, &candidates, &pins);
	let shore_charger_a = if !spec.shore {
		0.0
	} else {
		let any_inverter = candidates.inverters.iter().any(|unit| spec.matches_system_v(unit.dc_voltage) && spec.matches_ac_v(unit.ac_voltage));
		let on_acdc = if any_inverter { likely_acdc_amps(&spec, &candidates.acdcs) } else { 0.0 };
		if on_acdc > 0.0 { on_acdc } else { preview.as_ref().and_then(|unit| unit.charger_a).unwrap_or(0.0) }
	};
	let solar_a = likely_solar_a(&spec, &candidates);
	let alternator_a = alternator_estimate_a(&spec, spec.capacity_ah, &candidates, &pins);
	let demand = Demand {
		dc_load_a,
		preview_inverter_w: preview.as_ref().map_or(0.0, |unit| unit.continuous_w),
		charge_a: solar_a + alternator_a.max(shore_charger_a),
		solar_a,
		inverter: None,
	};

	let context = PlanContext { input, spec: &spec, candidates: &candidates, pins: &pins, loads: &loads, ignored: &ignored, omitted: &omitted };
	let first = plan_once(&context, &demand)?;

	if let Some(wanted) = inverter_wanted_by_brand(&spec, &candidates, &pins, &first) {
		let retried = Demand { inverter: Some(wanted), ..demand };
		if let Ok(second) = plan_once(&context, &retried) {
			if inverter_wanted_by_brand(&spec, &candidates, &pins, &second).is_none() {
				return Ok((second, retried));
			}
		}
	}
	if let Some(wanted) = inverter_bank_cannot_run(&spec, &candidates, &pins, &first, &demand) {
		let retried = Demand { inverter: Some(wanted), ..demand };
		if let Ok(second) = plan_once(&context, &retried) {
			if inverter_bank_cannot_run(&spec, &candidates, &pins, &second, &retried).is_none() {
				return Ok((second, retried));
			}
		}
	}
	Ok((first, demand))
}

/// The design fell back to another brand's inverter though the list has a preferred one, because of
/// the bank: ask again with a bank sized for it.
fn inverter_wanted_by_brand(spec: &Spec, candidates: &Candidates, pins: &Pins, plan: &Plan) -> Option<InverterDemand> {
	let fell_back = plan.advisories.iter().any(|advisory| advisory.code == AdvisoryCode::BrandFallback && advisory.role == Some(Role::Inverter));
	if !fell_back || pins.inverter.is_some() {
		return None;
	}
	let unit = preview_inverter(spec, candidates, pins)?;
	let is_preferred = candidates.inverters.iter().any(|c| c.preferred && c.component_id == unit.component_id && c.model_id == unit.model_id)
		|| candidates.inverter_chargers.iter().any(|c| c.preferred && c.component_id == unit.component_id && c.model_id == unit.model_id);
	is_preferred.then(|| InverterDemand { continuous_w: unit.continuous_w, charger_a: unit.charger_a.unwrap_or(0.0), for_preferred_brand: true })
}

/// The bank can't actually run the inverter the design chose.
fn inverter_bank_cannot_run(spec: &Spec, candidates: &Candidates, pins: &Pins, plan: &Plan, demand: &Demand) -> Option<InverterDemand> {
	let inverter = plan.inverter.as_ref()?;
	if pins.inverter.is_some() {
		return None;
	}
	let limits = planned_bank_limits(spec, &plan.bank, &candidates.batteries);
	if limits_run_inverter(limits, spec.system_v(), inverter.continuous_w, demand.dc_load_a) {
		return None;
	}
	Some(InverterDemand { continuous_w: inverter.continuous_w, charger_a: inverter.charger_a.unwrap_or(0.0), for_preferred_brand: false })
}

#[derive(Clone, Copy)]
struct PlanContext<'a> {
	input: &'a DesignInput,
	spec: &'a Spec,
	candidates: &'a Candidates,
	pins: &'a Pins,
	loads: &'a [PlanLoad],
	ignored: &'a [Advisory],
	omitted: &'a [Advisory],
}

fn find_pinned<'a, T>(list: &'a [T], pin: &Pin, id: impl Fn(&T) -> (&str, &str)) -> Option<&'a T> {
	list.iter().find(|item| {
		let (component_id, model_id) = id(item);
		pin.matches(component_id, model_id)
	})
}

/// The pinned bank alone, or why it was rejected, then the whole list.
fn choose_bank(context: &PlanContext, demand: &Demand, advisories: &mut Vec<Advisory>) -> Result<PlanBank, DesignError> {
	let spec = context.spec;
	let batteries = &context.candidates.batteries;
	if let Some(pin) = &context.pins.bank {
		let found = find_pinned(batteries, pin, |c| (&c.component_id, &c.model_id));
		if let Some(battery) = found {
			let mut local = Vec::new();
			if let Ok(bank) = pick_bank(spec, std::slice::from_ref(battery), demand, &mut local) {
				advisories.append(&mut local);
				return Ok(bank);
			}
		}
		advisories.push(match found {
			Some(battery) => {
				let unit_v = battery.voltage.round() as u32;
				if unit_v == 0 || spec.system_voltage % unit_v != 0 {
					pin_voltage_rejection(Role::Bank, spec, battery.voltage, battery.voltage)
				} else {
					Advisory::pin_ignored(Role::Bank, PinReason::Other)
				}
			}
			None => Advisory::pin_ignored(Role::Bank, PinReason::Other),
		});
	}
	pick_bank(spec, batteries, demand, advisories)
}

fn choose_inverter(context: &PlanContext, topology: AcTopology, room: &BankRoom, advisories: &mut Vec<Advisory>) -> Result<Option<PlanInverter>, DesignError> {
	let (spec, candidates) = (context.spec, context.candidates);
	let pin = context.pins.inverter.as_ref();
	match topology {
		AcTopology::InverterOnly | AcTopology::InverterPlusAcdc => {
			if let Some(pin) = pin {
				if let Some(unit) = find_pinned(&candidates.inverters, pin, |c| (&c.component_id, &c.model_id)) {
					let mut local = Vec::new();
					if let Ok(chosen) = pick_inverter(spec, std::slice::from_ref(unit), Some(room), &mut local) {
						advisories.append(&mut local);
						return Ok(Some(chosen));
					}
				}
				advisories.push(inverter_pin_rejection(spec, candidates, topology, pin));
			}
			pick_inverter(spec, &candidates.inverters, Some(room), advisories).map(Some)
		}
		AcTopology::InverterCharger => {
			if let Some(pin) = pin {
				if let Some(unit) = find_pinned(&candidates.inverter_chargers, pin, |c| (&c.component_id, &c.model_id)) {
					let mut local = Vec::new();
					if let Ok(chosen) = pick_inverter_charger(spec, std::slice::from_ref(unit), Some(room), &mut local) {
						advisories.append(&mut local);
						return Ok(Some(chosen));
					}
				}
				advisories.push(inverter_pin_rejection(spec, candidates, topology, pin));
			}
			pick_inverter_charger(spec, &candidates.inverter_chargers, Some(room), advisories).map(Some)
		}
		_ => Ok(None),
	}
}

/// Pins for the array and its controller, honoured unless they make the array smaller than it could be.
fn pinned_solar(context: &PlanContext, wanted_a: f64, advisories: &mut Vec<Advisory>) -> Result<PlanSolar, DesignError> {
	let (spec, candidates, pins) = (context.spec, context.candidates, context.pins);
	let any_pin = pins.panel.is_some() || pins.mppt.is_some();
	if any_pin {
		let panels: Option<Vec<PanelCandidate>> = match &pins.panel {
			Some(pin) => {
				let found = find_pinned(&candidates.panels, pin, |c| (&c.component_id, &c.model_id));
				found.map(|panel| vec![panel.clone()])
			}
			None => Some(candidates.panels.clone()),
		};
		let mppts: Option<Vec<MpptCandidate>> = match &pins.mppt {
			Some(pin) => find_pinned(&candidates.mppts, pin, |c| (&c.component_id, &c.model_id)).map(|mppt| vec![mppt.clone()]),
			None => Some(candidates.mppts.clone()),
		};
		if let (Some(panels), Some(mppts)) = (panels, mppts) {
			let mut local = Vec::new();
			if let Ok(solar) = solar_on_mppts(spec, &panels, &mppts, Some(wanted_a), &mut local) {
				let capped = local.iter().any(|advisory| advisory.code == AdvisoryCode::ArrayCountCapped);
				let beaten = capped && {
					let mut scratch = Vec::new();
					solar_on_mppts(spec, &candidates.panels, &candidates.mppts, Some(wanted_a), &mut scratch).is_ok_and(|open| open.array.total_w > solar.array.total_w + RATING_MARGIN)
				};
				if !beaten {
					advisories.append(&mut local);
					return Ok(solar);
				}
			}
		}
		if pins.panel.is_some() {
			advisories.push(Advisory::pin_ignored(Role::Array, PinReason::Other));
		}
		if let Some(pin) = &pins.mppt {
			advisories.push(mppt_pin_rejection(spec, candidates, pin));
		}
	}
	solar_on_mppts(spec, &candidates.panels, &candidates.mppts, Some(wanted_a), advisories)
}

fn mppt_pin_rejection(spec: &Spec, candidates: &Candidates, pin: &Pin) -> Advisory {
	let Some(mppt) = find_pinned(&candidates.mppts, pin, |c| (&c.component_id, &c.model_id)) else {
		return Advisory::pin_ignored(Role::Mppt, PinReason::Other);
	};
	let system_v = spec.system_v();
	if !(system_v >= mppt.dc_min_v - RATING_MARGIN && mppt.dc_max_v + RATING_MARGIN >= system_v) {
		return pin_voltage_rejection(Role::Mppt, spec, mppt.dc_min_v, mppt.dc_max_v);
	}
	match mppt.max_pv_w {
		Some(limit) if spec.solar_w > limit => Advisory::pin_ignored(Role::Mppt, PinReason::TooSmall).value("pinnedW", limit).value("neededW", spec.solar_w),
		_ => Advisory::pin_ignored(Role::Mppt, PinReason::Other),
	}
}

enum ComboOutcome {
	Chosen(PlanSolar, PlanAlternator),
	/// A pinned combined charger didn't work, so its pins no longer hold.
	PinsRejected { panel_pinned: bool },
	NotApplicable,
}

fn try_combo(context: &PlanContext, total_ah: f64, room: ChargeRoom, advisories: &mut Vec<Advisory>) -> ComboOutcome {
	let (spec, candidates, pins) = (context.spec, context.candidates, context.pins);
	if !spec.alternator || spec.solar_w <= 0.0 || candidates.combos.is_empty() {
		return ComboOutcome::NotApplicable;
	}
	let combos: Vec<&ComboCandidate> = match &pins.dcdc {
		Some(pin) => match find_pinned(&candidates.combos, pin, |c| (&c.component_id, &c.model_id)) {
			Some(combo) => vec![combo],
			None => return ComboOutcome::NotApplicable,
		},
		None if pins.mppt.is_some() => return ComboOutcome::NotApplicable,
		None => candidates.combos.iter().collect(),
	};
	let panels: Option<Vec<PanelCandidate>> = match &pins.panel {
		Some(pin) => find_pinned(&candidates.panels, pin, |c| (&c.component_id, &c.model_id)).map(|panel| vec![panel.clone()]),
		None => Some(candidates.panels.clone()),
	};
	let chosen = panels.and_then(|panels| pick_combo(spec, total_ah, &combos, &panels, pins.dcdc.is_some(), Some(room), &candidates.alternators, advisories));
	if let Some((solar, alternator)) = chosen {
		return ComboOutcome::Chosen(solar, alternator);
	}
	let Some(pin) = &pins.dcdc else { return ComboOutcome::NotApplicable };
	if find_pinned(&candidates.dcdcs, pin, |c| (&c.component_id, &c.model_id)).is_some() {
		return ComboOutcome::NotApplicable;
	}
	advisories.push(combo_pin_rejection(spec, candidates, pin));
	if pins.panel.is_some() {
		advisories.push(Advisory::pin_ignored(Role::Array, PinReason::Other));
	}
	ComboOutcome::PinsRejected { panel_pinned: pins.panel.is_some() }
}

fn combo_pin_rejection(spec: &Spec, candidates: &Candidates, pin: &Pin) -> Advisory {
	let Some(combo) = find_pinned(&candidates.combos, pin, |c| (&c.component_id, &c.model_id)) else {
		return Advisory::pin_ignored(Role::Dcdc, PinReason::Other);
	};
	let rejection = dcdc_pin_rejection(spec, candidates, pin);
	if rejection.reason != Some(PinReason::Other) {
		return rejection;
	}
	match combo.max_pv_w {
		Some(limit) if spec.solar_w > limit => Advisory::pin_ignored(Role::Dcdc, PinReason::TooSmall).value("pinnedW", limit).value("neededW", spec.solar_w),
		_ => rejection,
	}
}

fn choose_alternator(context: &PlanContext, total_ah: f64, room: ChargeRoom, advisories: &mut Vec<Advisory>) -> Result<PlanAlternator, DesignError> {
	let (spec, candidates) = (context.spec, context.candidates);
	if let Some(pin) = &context.pins.dcdc {
		if let Some(dcdc) = find_pinned(&candidates.dcdcs, pin, |c| (&c.component_id, &c.model_id)) {
			let mut local = Vec::new();
			if let Ok(chosen) = pick_dcdc_and_alternator(spec, total_ah, std::slice::from_ref(dcdc), &candidates.alternators, Some(room), &mut local) {
				advisories.append(&mut local);
				return Ok(chosen);
			}
		}
		advisories.push(dcdc_pin_rejection(spec, candidates, pin));
	}
	pick_dcdc_and_alternator(spec, total_ah, &candidates.dcdcs, &candidates.alternators, Some(room), advisories)
}

fn choose_acdc(context: &PlanContext, total_ah: f64, room: ChargeRoom, advisories: &mut Vec<Advisory>) -> Result<RatedPart, DesignError> {
	let (spec, acdcs) = (context.spec, &context.candidates.acdcs);
	if let Some(pin) = &context.pins.acdc {
		let found = find_pinned(acdcs, pin, |c| (&c.component_id, &c.model_id));
		if let Some(unit) = found {
			let mut local = Vec::new();
			if let Ok(chosen) = pick_acdc(spec, total_ah, std::slice::from_ref(unit), Some(room), &mut local) {
				advisories.append(&mut local);
				return Ok(chosen);
			}
		}
		advisories.push(match found {
			None => Advisory::pin_ignored(Role::Acdc, PinReason::Other),
			Some(unit) if !spec.matches_system_v(unit.out_v) => pin_voltage_rejection(Role::Acdc, spec, unit.out_v, unit.out_v),
			Some(unit) => match unit.ac_voltage {
				Some(volts) if !spec.matches_ac_v(volts) => Advisory::pin_ignored(Role::Acdc, PinReason::AcVoltage).value("pinnedAcV", volts).value("acV", spec.ac_v()),
				_ => Advisory::pin_ignored(Role::Acdc, PinReason::Other),
			},
		});
	}
	pick_acdc(spec, total_ah, acdcs, Some(room), advisories)
}

fn choose_converter(context: &PlanContext, loads: &[PlanLoad], advisories: &mut Vec<Advisory>) -> Result<Option<RatedPart>, DesignError> {
	let spec = context.spec;
	if spec.load_voltage == spec.system_voltage {
		return Ok(None);
	}
	let dc_loads = || loads.iter().filter(|load| load.circuit == Circuit::Dc);
	if !spec.dc_spare && dc_loads().next().is_none() {
		return Ok(None);
	}
	let sum: f64 = dc_loads().map(|load| load.current_a).sum();
	let target = (sum * 1.25).max(20.0);
	let converters = &context.candidates.converters;
	let any_preferred = converters.iter().any(|c| c.preferred);
	let fitting: Vec<&ConverterCandidate> = converters.iter().filter(|c| (c.in_v - spec.system_v()).abs() < VOLTAGE_MARGIN && (c.out_v - f64::from(spec.load_voltage)).abs() < VOLTAGE_MARGIN).collect();
	let pick = smallest_meeting_or_largest(&fitting, target)
		.ok_or_else(|| DesignError::no_candidates(Role::LoadsConverter, format!("no {} V to {} V converter for the DC loads", spec.system_voltage, spec.load_voltage)))?;
	if !pick.meets {
		advisories.push(Advisory::new(AdvisoryCode::ConverterBelowTarget, Role::LoadsConverter).value("targetA", target).value("chosenA", pick.item.amps));
	}
	push_brand_fallback(advisories, Role::LoadsConverter, any_preferred && !pick.item.preferred);
	Ok(Some(RatedPart { component_id: pick.item.component_id.clone(), model_id: pick.item.model_id.clone(), amps: pick.item.amps }))
}

fn isolator_plan(candidates: &Candidates, advisories: &mut Vec<Advisory>) -> IsolatorPlan {
	let mut rungs: Vec<IsolatorRung> = candidates.isolators.iter().map(|c| IsolatorRung { max_a: c.max_a, model_id: Some(c.model_id.clone()) }).collect();
	rungs.sort_by(|a, b| {
		a.max_a.total_cmp(&b.max_a).then_with(|| crate::jsinterop::compare_strings(a.model_id.as_deref().unwrap_or(""), b.model_id.as_deref().unwrap_or("")))
	});
	rungs.dedup_by(|next, kept| (next.max_a - kept.max_a).abs() < VOLTAGE_MARGIN);
	if rungs.is_empty() {
		advisories.push(Advisory::new(AdvisoryCode::IsolatorLadderDefaulted, Role::MainIsolator));
		rungs = DEFAULT_ISOLATOR_LADDER.iter().map(|&max_a| IsolatorRung { max_a, model_id: None }).collect();
	}
	IsolatorPlan { rule: "smallest-at-least-adjacent-fuse", ladder: rungs }
}

pub(super) fn distributor_units(candidate: &DistributorCandidate, ways_used: u32, amps: f64) -> Result<PlanDistributor, DistributorProblem> {
	let units = ways_used.div_ceil(candidate.ways).max(1);
	if units > candidate.max_units {
		return Err(DistributorProblem::TooFewWays { needed: ways_used, available: candidate.ways * candidate.max_units });
	}
	if candidate.max_a + RATING_MARGIN < amps {
		return Err(DistributorProblem::TooSmall { needed_a: amps, rated_a: candidate.max_a });
	}
	Ok(PlanDistributor {
		component_id: candidate.component_id.clone(),
		model_id: candidate.model_id.clone(),
		units,
		ways: candidate.ways,
		ways_used,
		max_a: candidate.max_a,
		strings: 1,
		feed: None,
	})
}

pub(super) enum DistributorProblem {
	TooFewWays { needed: u32, available: u32 },
	TooSmall { needed_a: f64, rated_a: f64 },
}

fn distributor_rejection(problem: Option<DistributorProblem>) -> Advisory {
	match problem {
		None => Advisory::pin_ignored(Role::Distributor, PinReason::Other),
		Some(DistributorProblem::TooFewWays { needed, available }) => Advisory::pin_ignored(Role::Distributor, PinReason::TooFewWays).value("pinnedWays", f64::from(available)).value("neededWays", f64::from(needed)),
		Some(DistributorProblem::TooSmall { needed_a, rated_a }) => Advisory::pin_ignored(Role::Distributor, PinReason::BarTooSmall).value("pinnedA", rated_a).value("neededA", needed_a),
	}
}

/// The feed for a distributor: the pin if it works, else fused where the chemistry calls for it.
fn choose_feed<'a>(distributor: &'a DistributorCandidate, pin: Option<&Pin>, strings: u32, amps: f64, chemistry: Chemistry, advisories: &mut Vec<Advisory>) -> Option<&'a RailFeed> {
	let per_string = amps / f64::from(strings.max(1));
	if let Some(pin) = pin {
		if pin.matches(&distributor.component_id, &distributor.model_id) {
			return None;
		}
		let found = distributor.feeds.iter().find(|feed| pin.component_id == feed.component_id && pin.model_id == feed.model_id.as_deref().unwrap_or(""));
		match found {
			None => advisories.push(Advisory::pin_ignored(Role::DistributorFeed, PinReason::Other)),
			Some(feed) => {
				if !feed.fused {
					return Some(feed);
				}
				if !feed.stacks && strings > feed.connections {
					advisories.push(
						Advisory::pin_ignored(Role::DistributorFeed, PinReason::TooManyBatteries).value("pinnedStrings", f64::from(feed.connections)).value("neededStrings", f64::from(strings)),
					);
				} else {
					match feed.fuse_max_a {
						Some(fuse) if per_string > fuse + RATING_MARGIN => advisories.push(Advisory::pin_ignored(Role::DistributorFeed, PinReason::FeedFuseTooSmall).value("pinnedA", fuse).value("neededA", per_string)),
						_ => return Some(feed),
					}
				}
			}
		}
	}
	let first_unfused = distributor.feeds.iter().find(|feed| !feed.fused);
	if chemistry == Chemistry::Agm {
		if let Some(feed) = first_unfused {
			return Some(feed);
		}
	}
	let usable_fused = distributor.feeds.iter().find(|feed| feed.fused && (feed.stacks || strings <= feed.connections) && feed.fuse_max_a.is_none_or(|fuse| !(per_string > fuse + RATING_MARGIN)));
	if usable_fused.is_some() {
		return usable_fused;
	}
	first_unfused.filter(|_| strings > 1)
}

fn with_feed(mut plan: PlanDistributor, feed: Option<&RailFeed>, strings: u32) -> PlanDistributor {
	plan.strings = if feed.is_some() { strings } else { 1 };
	plan.feed = feed.map(|feed| {
		let connections = feed.connections;
		let units = if feed.stacks { strings.div_ceil(connections.max(1)).max(1) } else { 1 };
		PlanFeed { component_id: feed.component_id.clone(), model_id: feed.model_id.clone(), units, connections, fused: feed.fused }
	});
	plan
}

/// How the bus is built: a distributor, a pair of bars, or the catalogue's plain busbars.
fn choose_bus(context: &PlanContext, ways_used: u32, amps: f64, strings: u32, advisories: &mut Vec<Advisory>) -> (Option<PlanDistributor>, Option<PlanBars>) {
	let (spec, candidates, pins, parts) = (context.spec, context.candidates, context.pins, &context.input.parts);
	let feed_pin = pins.feed.as_ref();
	if let Some(pin) = &pins.distributor {
		if pin.component_id == parts.busbar_pos.component_id && pin.model_id == parts.busbar_pos.model_id.as_deref().unwrap_or("") {
			return (None, None);
		}
		if let Some(candidate) = find_pinned(&candidates.distributors, pin, |c| (&c.component_id, &c.model_id)) {
			return match distributor_units(candidate, ways_used, amps) {
				Ok(plan) => {
					let feed = choose_feed(candidate, feed_pin, strings, amps, spec.chemistry, advisories);
					(Some(with_feed(plan, feed, strings)), None)
				}
				Err(problem) => {
					advisories.push(distributor_rejection(Some(problem)));
					(None, None)
				}
			};
		}
		return match find_pinned(&candidates.bars, pin, |c| (&c.component_id, &c.model_id)) {
			None => {
				advisories.push(distributor_rejection(None));
				(None, None)
			}
			Some(bars) if bars.max_a + RATING_MARGIN < amps => {
				advisories.push(distributor_rejection(Some(DistributorProblem::TooSmall { needed_a: amps, rated_a: bars.max_a })));
				(None, None)
			}
			Some(bars) => (None, Some(PlanBars { component_id: bars.component_id.clone(), model_id: bars.model_id.clone(), negative_model_id: bars.negative_model_id.clone(), max_a: bars.max_a })),
		};
	}
	for candidate in candidates.distributors.iter().filter(|candidate| candidate.preferred) {
		if let Ok(plan) = distributor_units(candidate, ways_used, amps) {
			let feed = choose_feed(candidate, feed_pin, strings, amps, spec.chemistry, advisories);
			return (Some(with_feed(plan, feed, strings)), None);
		}
	}
	(None, None)
}

/// One pass: every part chosen against the demand, then wired.
fn plan_once(context: &PlanContext, demand: &Demand) -> Result<Plan, DesignError> {
	let (spec_in, candidates, parts) = (context.spec, context.candidates, &context.input.parts);
	let mut pins = context.pins.clone();
	let mut spec = spec_in.clone();
	let mut advisories: Vec<Advisory> = context.ignored.to_vec();

	let bank = choose_bank(context, demand, &mut advisories)?;
	let limits = planned_bank_limits(&spec, &bank, &candidates.batteries);
	let alternator_estimate = alternator_estimate_a(&spec, bank.total_ah, candidates, &pins);
	let room = BankRoom { dc_load_a: demand.dc_load_a, charger_room_a: limits.charge_a - demand.solar_a, limits };
	let topology = ac_topology(&spec, candidates, Some(&room), pins.inverter.as_ref());
	let inverter = choose_inverter(context, topology, &room, &mut advisories)?;

	if context.input.spec.monitoring.is_none() && spec.monitoring && monitoring_built_in(&bank, inverter.as_ref()) {
		spec.monitoring = false;
		advisories.push(Advisory::new(AdvisoryCode::MonitoringBuiltIn, Role::Bank));
	}

	let builtin_pv = inverter.as_ref().and_then(|unit| {
		let charger = candidates.inverter_chargers.iter().find(|c| c.component_id == unit.component_id && c.model_id == unit.model_id);
		match charger {
			Some(charger) if charger.pv.is_some() => charger.pv.as_ref(),
			_ => candidates.inverters.iter().find(|c| c.component_id == unit.component_id && c.model_id == unit.model_id).and_then(|c| c.pv.as_ref()),
		}
	});
	let acceptance_a = limits.charge_a;
	let mut inverter_charger_a = inverter.as_ref().and_then(|unit| unit.charger_a).unwrap_or(0.0);

	let needs_acdc = matches!(topology, AcTopology::AcdcOnly | AcTopology::InverterPlusAcdc);
	let estimated_acdc_a = if !needs_acdc {
		0.0
	} else {
		let pinned: Vec<AcdcCandidate> = pins.acdc.as_ref().map_or_else(Vec::new, |pin| candidates.acdcs.iter().filter(|c| pin.matches(&c.component_id, &c.model_id)).cloned().collect());
		estimated_charger_amps(&spec, bank.total_ah, if pinned.is_empty() { &candidates.acdcs } else { &pinned })
	};
	let estimated_chargers_a = inverter_charger_a + estimated_acdc_a;
	let charger_room_a = acceptance_a - estimated_chargers_a;

	let combo = try_combo(context, bank.total_ah, ChargeRoom { room_a: charger_room_a, acceptance_a }, &mut advisories);
	if let ComboOutcome::PinsRejected { panel_pinned } = combo {
		pins.dcdc = None;
		if panel_pinned {
			pins.panel = None;
		}
	}
	let context = &PlanContext { pins: &pins, ..*context };

	let solar_wanted_a = acceptance_a - estimated_chargers_a.max(alternator_estimate);
	let (solar, alternator, solar_room_a, dcdc_room_a) = if let ComboOutcome::Chosen(solar, alternator) = combo {
		(Some(solar), Some(alternator), None, Some(charger_room_a))
	} else {
		let solar = if spec.solar_w > 0.0 {
			let on_inverter = match (builtin_pv, pins.mppt.is_none()) {
				(Some(pv), true) => {
					let panels: Option<Vec<PanelCandidate>> = match &pins.panel {
						Some(pin) => find_pinned(&candidates.panels, pin, |c| (&c.component_id, &c.model_id)).map(|panel| vec![panel.clone()]),
						None => Some(candidates.panels.clone()),
					};
					panels.and_then(|panels| solar_on_inverter(&spec, &panels, pv, solar_wanted_a, &mut advisories))
				}
				_ => None,
			};
			match on_inverter {
				Some(solar) => Some(solar),
				None => Some(pinned_solar(context, solar_wanted_a, &mut advisories)?),
			}
		} else {
			None
		};
		let dcdc_room = acceptance_a - solar_amps(solar.as_ref(), spec.system_voltage);
		let alternator = if spec.alternator { Some(choose_alternator(context, bank.total_ah, ChargeRoom { room_a: dcdc_room, acceptance_a }, &mut advisories)?) } else { None };
		(solar.clone(), alternator, solar.is_some().then_some(solar_wanted_a), spec.alternator.then_some(dcdc_room))
	};

	let solar_a = solar_amps(solar.as_ref(), spec.system_voltage);
	if solar.as_ref().is_some_and(|solar| solar.on_inverter.is_some()) {
		inverter_charger_a = (inverter_charger_a - solar_a).max(0.0);
	}
	let (mut steady_charge_a, mut alternator_a) = (solar_a, 0.0);
	if let Some(plan) = &alternator {
		if plan.charges_solar {
			steady_charge_a += plan.dcdc.amps;
		} else {
			alternator_a = plan.dcdc.amps;
		}
	}
	let acdc_room_a = acceptance_a - (inverter_charger_a + steady_charge_a);
	let acdc = if needs_acdc { Some(choose_acdc(context, bank.total_ah, ChargeRoom { room_a: acdc_room_a, acceptance_a }, &mut advisories)?) } else { None };
	let total_charge_a = steady_charge_a + (inverter_charger_a + acdc.as_ref().map_or(0.0, |unit| unit.amps)).max(alternator_a);
	if total_charge_a > acceptance_a + RATING_MARGIN {
		advisories.push(Advisory::new(AdvisoryCode::ChargeOverBank, Role::Bank).value("chargeA", total_charge_a).value("acceptanceA", acceptance_a));
	}
	advisories.extend_from_slice(context.omitted);

	if let Some(unit) = &inverter {
		let ac_loads_w: f64 = context.loads.iter().filter(|load| load.circuit == Circuit::Ac).map(|load| load.watts.unwrap_or(spec.ac_v() * load.current_a)).sum();
		if unit.continuous_w + RATING_MARGIN < ac_loads_w {
			advisories.push(Advisory::new(AdvisoryCode::AcLoadsExceedInverter, Role::Inverter).value("acLoadsW", ac_loads_w).value("inverterW", unit.continuous_w));
		}
	}

	let converter = choose_converter(context, context.loads, &mut advisories)?;

	let no_dc_bus = builtin_pv.is_some()
		&& alternator.is_none()
		&& acdc.is_none()
		&& converter.is_none()
		&& solar.as_ref().is_some_and(|solar| solar.on_inverter.is_some())
		&& !spec.dc_spare
		&& !context.loads.iter().any(|load| load.circuit == Circuit::Dc);

	let isolator = isolator_plan(candidates, &mut advisories);
	let main_fuse = match spec.chemistry {
		Chemistry::Lithium => &parts.main_fuse_class_t,
		Chemistry::Agm => &parts.main_fuse_mega,
	};

	let bus_spec = spec.clone();
	let mut bus_input = NetlistInput {
		spec: &bus_spec,
		parts,
		bank: &bank,
		main_fuse,
		topology,
		inverter: inverter.as_ref(),
		inverter_has_builtin_pv: builtin_pv.is_some(),
		acdc: acdc.as_ref(),
		alternator: alternator.as_ref(),
		solar: solar.as_ref(),
		converter: converter.as_ref(),
		distributor: None,
		bars: None,
		loads: context.loads,
		no_dc_bus,
	};
	let (distributor, bars) = if no_dc_bus {
		(None, None)
	} else {
		let ways_used = ways_needed(&bus_input);
		let inverter_a = inverter.as_ref().map_or(0.0, |unit| (unit.continuous_w / spec.system_v() * 1.1).ceil());
		let bus_a = (demand.dc_load_a + inverter_a).max(total_charge_a);
		choose_bus(context, ways_used, bus_a, bank.parallel, &mut advisories)
	};

	let wired_spec = spec.clone();
	bus_input.spec = &wired_spec;
	bus_input.distributor = distributor.as_ref();
	bus_input.bars = bars.as_ref();
	let netlist = build_netlist(&bus_input);

	Ok(Plan {
		version: PLAN_VERSION,
		spec: PlanSpec {
			system_voltage: spec.system_voltage,
			chemistry: spec.chemistry,
			capacity_ah: spec.capacity_ah,
			inverter_w: spec.inverter_w,
			solar_w: spec.solar_w,
			alternator: spec.alternator,
			shore: spec.shore,
			loads: spec.loads,
			monitoring: spec.monitoring,
			ac_voltage: spec.ac_voltage,
			site_min_temp_c: spec.site_min_temp_c,
			load_voltage: spec.load_voltage,
			dcdc_a: spec.dcdc_a,
			charger_a: spec.charger_a,
			pins: spec.pins.clone(),
			dc_spare: spec.dc_spare,
		},
		bank,
		main_fuse_family: match spec.chemistry {
			Chemistry::Lithium => MainFuseFamily::ClassT,
			Chemistry::Agm => MainFuseFamily::Mega,
		},
		isolator,
		ac_topology: topology,
		inverter,
		acdc,
		alternator,
		solar,
		loads_converter: converter,
		distributor,
		bars,
		loads: context.loads.to_vec(),
		charging: ChargingSummary {
			acceptance_a,
			total_a: total_charge_a,
			solar_room_a,
			dcdc_room_a,
			acdc_room_a: needs_acdc.then_some(acdc_room_a),
		},
		netlist,
		advisories,
	})
}

/// A battery that talks to its inverter needs no separate monitor.
fn monitoring_built_in(bank: &PlanBank, inverter: Option<&PlanInverter>) -> bool {
	let Some(inverter) = inverter else { return false };
	crate::spec::bms_comms(&bank.component_id, Some(&bank.model_id)).closed_loop_comms == Some(true) && crate::spec::bms_comms(&inverter.component_id, Some(&inverter.model_id)).reads_bms == Some(true)
}
