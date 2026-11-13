//! `design_alternatives`: the parts that could fill each role of a designed system by hand.
//!
//! Each part is tried alone in the role, with the rest of the plan fixed, so a row says whether that
//! part meets what the design needed.

use std::cmp::Ordering;

use serde::Serialize;

use crate::jsinterop::compare_strings;

use super::design::design;
use super::input::*;
use super::netlist::{ways_needed, NetlistInput};
use super::pick::*;
use super::plan::*;

/// What every row says about its part.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PartRow {
	component_id: String,
	model_id: String,
	preferred: bool,
	chosen: bool,
	meets: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BankRow {
	#[serde(flatten)]
	part: PartRow,
	unit_ah: f64,
	unit_voltage: u32,
	series: u32,
	parallel: u32,
	count: u32,
	total_ah: f64,
}

#[derive(Debug, Clone, Serialize)]
struct InverterRow {
	#[serde(flatten)]
	part: PartRow,
	#[serde(rename = "continuousW")]
	continuous_w: f64,
	#[serde(rename = "chargerA", skip_serializing_if = "Option::is_none")]
	charger_a: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
struct ChargerRow {
	#[serde(flatten)]
	part: PartRow,
	amps: f64,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	combo: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MpptRow {
	#[serde(flatten)]
	part: PartRow,
	amps: f64,
	max_voc: f64,
}

#[derive(Debug, Clone, Serialize)]
struct PanelRow {
	#[serde(flatten)]
	part: PartRow,
	#[serde(rename = "panelW")]
	panel_w: f64,
	count: u32,
	series: u32,
	parallel: u32,
	#[serde(rename = "totalW")]
	total_w: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DistributorRow {
	#[serde(flatten)]
	part: PartRow,
	ways: u32,
	units: u32,
	#[serde(rename = "maxA")]
	max_a: f64,
	branches: u32,
	#[serde(rename = "neededA")]
	needed_a: f64,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	bars: bool,
}

#[derive(Debug, Clone, Serialize)]
struct FeedRow {
	#[serde(flatten)]
	part: PartRow,
	units: u32,
	connections: u32,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	fused: bool,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	none: bool,
	strings: u32,
}

#[derive(Debug, Default, Serialize)]
struct Alternatives {
	bank: Vec<BankRow>,
	inverter: Vec<InverterRow>,
	acdc: Vec<ChargerRow>,
	dcdc: Vec<ChargerRow>,
	mppt: Vec<MpptRow>,
	panel: Vec<PanelRow>,
	distributor: Vec<DistributorRow>,
	feed: Vec<FeedRow>,
}

#[derive(Serialize)]
struct AlternativesOutcome<'a> {
	#[serde(skip_serializing_if = "Option::is_none")]
	alternatives: Option<&'a Alternatives>,
	#[serde(skip_serializing_if = "Option::is_none")]
	error: Option<&'a DesignError>,
}

/// Rows sort by their figure, then id, stably.
fn by_figure(a: f64, a_model: &str, b: f64, b_model: &str) -> Ordering {
	a.total_cmp(&b).then_with(|| compare_strings(a_model, b_model))
}

fn has(advisories: &[Advisory], code: AdvisoryCode) -> bool {
	advisories.iter().any(|advisory| advisory.code == code)
}

fn part_row(component_id: &str, model_id: &str, preferred: bool, chosen: bool, meets: bool) -> PartRow {
	PartRow { component_id: component_id.to_owned(), model_id: model_id.to_owned(), preferred, chosen, meets }
}

fn same(component_id: &str, model_id: &str, other_component: &str, other_model: &str) -> bool {
	component_id == other_component && model_id == other_model
}

pub fn design_alternatives(input: &DesignInput) -> Result<String, String> {
	let outcome = design(input);
	let (alternatives, error) = match &outcome {
		Ok((plan, demand)) => (Some(build(input, plan, demand)), None),
		Err(error) => (None, Some(error)),
	};
	Ok(serde_json::to_string(&AlternativesOutcome { alternatives: alternatives.as_ref(), error }).expect("rows always serialize"))
}

fn build(input: &DesignInput, plan: &Plan, demand: &Demand) -> Alternatives {
	let spec = normalize_spec(&input.spec).expect("the design already accepted this spec");
	let mut ignored = Vec::new();
	let listed = input.candidates.sanitized(&mut ignored);
	let fittable = listed.without_wide();
	let pins = spec.pins.clone().unwrap_or_default();

	let mut rows = Alternatives { bank: bank_rows(&spec, &listed, plan, demand), ..Alternatives::default() };
	rows.inverter = inverter_rows(&spec, &listed, &fittable, plan);
	if matches!(plan.ac_topology, AcTopology::AcdcOnly | AcTopology::InverterPlusAcdc) {
		rows.acdc = acdc_rows(&spec, &listed, plan);
	}
	let plan_combo = plan_combo(&listed, plan);
	if spec.alternator {
		rows.dcdc = dcdc_rows(&spec, &listed, &fittable, &pins, plan);
	}
	let (mppts, panels) = solar_rows(&spec, &listed, &pins, plan, plan_combo);
	rows.mppt = mppts;
	rows.panel = panels;
	if plan.netlist.instances.iter().any(|instance| matches!(instance.role, Role::BusPos | Role::Distributor)) {
		rows.distributor = distributor_rows(&spec, input, &listed, plan, demand);
	}
	rows.feed = feed_rows(&spec, &listed, plan, demand);
	rows
}

fn bank_rows(spec: &Spec, listed: &Candidates, plan: &Plan, demand: &Demand) -> Vec<BankRow> {
	let mut rows = Vec::new();
	for battery in &listed.batteries {
		let mut local = Vec::new();
		let Ok(bank) = pick_bank(spec, std::slice::from_ref(battery), demand, &mut local) else { continue };
		rows.push(BankRow {
			part: part_row(
				&battery.component_id,
				&battery.model_id,
				battery.preferred,
				same(&battery.component_id, &battery.model_id, &plan.bank.component_id, &plan.bank.model_id),
				!has(&local, AdvisoryCode::BankCountCapped),
			),
			unit_ah: bank.unit_ah,
			unit_voltage: bank.unit_voltage,
			series: bank.series,
			parallel: bank.parallel,
			count: bank.count,
			total_ah: bank.total_ah,
		});
	}
	rows.sort_by(|a, b| by_figure(a.unit_ah, &a.part.model_id, b.unit_ah, &b.part.model_id));
	rows
}

fn inverter_rows(spec: &Spec, listed: &Candidates, fittable: &Candidates, plan: &Plan) -> Vec<InverterRow> {
	let mut rows = Vec::new();
	let topology = plan.ac_topology;
	let is_chosen = |component_id: &str, model_id: &str| plan.inverter.as_ref().is_some_and(|unit| same(component_id, model_id, &unit.component_id, &unit.model_id));
	let on_shore = matches!(topology, AcTopology::InverterPlusAcdc | AcTopology::InverterCharger);
	if topology == AcTopology::InverterOnly || (on_shore && any_acdc_fits(spec, &fittable.acdcs)) {
		for unit in &listed.inverters {
			let mut local = Vec::new();
			let Ok(chosen) = pick_inverter(spec, std::slice::from_ref(unit), None, &mut local) else { continue };
			rows.push(InverterRow {
				part: part_row(&unit.component_id, &unit.model_id, unit.preferred, is_chosen(&unit.component_id, &unit.model_id), !has(&local, AdvisoryCode::InverterBelowRequest)),
				continuous_w: chosen.continuous_w,
				charger_a: chosen.charger_a,
			});
		}
	}
	if on_shore {
		for unit in &listed.inverter_chargers {
			let mut local = Vec::new();
			let Ok(chosen) = pick_inverter_charger(spec, std::slice::from_ref(unit), None, &mut local) else { continue };
			let meets = !has(&local, AdvisoryCode::InverterBelowRequest) && !has(&local, AdvisoryCode::ChargerBelowRequest);
			rows.push(InverterRow {
				part: part_row(&unit.component_id, &unit.model_id, unit.preferred, is_chosen(&unit.component_id, &unit.model_id), meets),
				continuous_w: chosen.continuous_w,
				charger_a: chosen.charger_a,
			});
		}
	}
	rows.sort_by(|a, b| by_figure(a.continuous_w, &a.part.model_id, b.continuous_w, &b.part.model_id));
	rows
}

fn acdc_rows(spec: &Spec, listed: &Candidates, plan: &Plan) -> Vec<ChargerRow> {
	let room = plan.charging.acdc_room_a.map(|room_a| ChargeRoom { room_a, acceptance_a: plan.charging.acceptance_a });
	let mut rows = Vec::new();
	for unit in &listed.acdcs {
		let mut local = Vec::new();
		let Ok(chosen) = pick_acdc(spec, plan.bank.total_ah, std::slice::from_ref(unit), room, &mut local) else { continue };
		let meets = if spec.charger_a.is_some() {
			!has(&local, AdvisoryCode::ChargerBelowRequest)
		} else {
			!has(&local, AdvisoryCode::ShoreChargerOutsideWindow) && room.is_none_or(|room| chosen.amps <= room.room_a + RATING_MARGIN)
		};
		let is_chosen = plan.acdc.as_ref().is_some_and(|plan_unit| same(&unit.component_id, &unit.model_id, &plan_unit.component_id, &plan_unit.model_id));
		rows.push(ChargerRow { part: part_row(&unit.component_id, &unit.model_id, unit.preferred, is_chosen, meets), amps: chosen.amps, combo: false });
	}
	rows.sort_by(|a, b| by_figure(a.amps, &a.part.model_id, b.amps, &b.part.model_id));
	rows
}

/// The combined charger the plan chose, as listed.
fn plan_combo<'a>(listed: &'a Candidates, plan: &Plan) -> Option<&'a ComboCandidate> {
	let alternator = plan.alternator.as_ref().filter(|alternator| alternator.charges_solar)?;
	listed.combos.iter().find(|combo| same(&combo.component_id, &combo.model_id, &alternator.dcdc.component_id, &alternator.dcdc.model_id))
}

fn dcdc_rows(spec: &Spec, listed: &Candidates, fittable: &Candidates, pins: &Pins, plan: &Plan) -> Vec<ChargerRow> {
	let total_ah = plan.bank.total_ah;
	let room = plan.charging.dcdc_room_a.map(|room_a| ChargeRoom { room_a, acceptance_a: plan.charging.acceptance_a });
	// With no target asked for, a row meets if it sits between what the design would pick and the room.
	let window = room.filter(|_| spec.dcdc_a.is_none()).and_then(|room| {
		let mut ignored = Vec::new();
		let baseline = pick_dcdc_and_alternator(spec, total_ah, &fittable.dcdcs, &fittable.alternators, Some(room), &mut ignored).ok()?.dcdc.amps;
		let usual = if total_ah <= 200.0 { 30.0 } else { 50.0 };
		Some((baseline.min(usual) - RATING_MARGIN, baseline.max(room.room_a) + RATING_MARGIN))
	});

	let mut rows: Vec<ChargerRow> = Vec::new();
	let plain_chosen = plan.alternator.as_ref().filter(|alternator| !alternator.charges_solar);
	for unit in &listed.dcdcs {
		let mut local = Vec::new();
		let Ok(chosen) = pick_dcdc_and_alternator(spec, total_ah, std::slice::from_ref(unit), &listed.alternators, room, &mut local) else { continue };
		let amps = chosen.dcdc.amps;
		let meets = match window {
			Some((low, high)) => amps >= low && high >= amps,
			None => !has(&local, AdvisoryCode::DcdcBelowTarget),
		};
		let is_chosen = plain_chosen.is_some_and(|alternator| same(&unit.component_id, &unit.model_id, &alternator.dcdc.component_id, &alternator.dcdc.model_id));
		rows.push(ChargerRow { part: part_row(&unit.component_id, &unit.model_id, unit.preferred, is_chosen, meets), amps, combo: false });
	}
	if spec.solar_w > 0.0 {
		let chosen_combo = plan_combo(listed, plan);
		let panels = panels_for_pin(listed, pins);
		for combo in &listed.combos {
			let mut local = Vec::new();
			let Some(panels) = &panels else { continue };
			let Some((_, alternator)) = pick_combo(spec, total_ah, &[combo], panels, true, None, &listed.alternators, &mut local) else { continue };
			let meets = !has(&local, AdvisoryCode::DcdcBelowTarget) && !has(&local, AdvisoryCode::MpptClipping);
			let is_chosen = chosen_combo.is_some_and(|chosen| same(&combo.component_id, &combo.model_id, &chosen.component_id, &chosen.model_id));
			rows.push(ChargerRow { part: part_row(&combo.component_id, &combo.model_id, combo.preferred, is_chosen, meets), amps: alternator.dcdc.amps, combo: true });
		}
	}

	// A part listed both ways keeps one row: the chosen one, else the combined one.
	let mut unique: Vec<ChargerRow> = Vec::new();
	for row in rows {
		match unique.iter_mut().find(|kept| same(&kept.part.component_id, &kept.part.model_id, &row.part.component_id, &row.part.model_id)) {
			None => unique.push(row),
			Some(kept) => {
				if row.part.chosen || (!kept.part.chosen && row.combo) {
					*kept = row;
				}
			}
		}
	}
	unique.sort_by(|a, b| by_figure(a.amps, &a.part.model_id, b.amps, &b.part.model_id));
	unique
}

fn panels_for_pin(listed: &Candidates, pins: &Pins) -> Option<Vec<PanelCandidate>> {
	match &pins.panel {
		Some(pin) => listed.panels.iter().find(|panel| pin.matches(&panel.component_id, &panel.model_id)).map(|panel| vec![panel.clone()]),
		None => Some(listed.panels.clone()),
	}
}

fn panel_row(panel: &PanelCandidate, array: &PlanArray, chosen: bool, meets: bool) -> PanelRow {
	PanelRow {
		part: part_row(&panel.component_id, &panel.model_id, panel.preferred, chosen, meets),
		panel_w: array.panel_w,
		count: array.count,
		series: array.series,
		parallel: array.parallel,
		total_w: array.total_w,
	}
}

fn solar_rows(spec: &Spec, listed: &Candidates, pins: &Pins, plan: &Plan, combo: Option<&ComboCandidate>) -> (Vec<MpptRow>, Vec<PanelRow>) {
	let (mut mppts, mut panels) = (Vec::new(), Vec::new());
	let Some(solar) = &plan.solar else { return (mppts, panels) };
	let wanted_a = plan.charging.solar_room_a;
	let plan_w = solar.array.total_w;
	let is_plan_panel = |panel: &PanelCandidate| same(&panel.component_id, &panel.model_id, &solar.array.component_id, &solar.array.model_id);
	let is_plan_mppt = |unit: &MpptCandidate| solar.mppt.as_ref().is_some_and(|mppt| same(&unit.component_id, &unit.model_id, &mppt.component_id, &mppt.model_id));
	let shrinks = |local: &[Advisory], total_w: f64| has(local, AdvisoryCode::ArrayCountCapped) && total_w < plan_w - RATING_MARGIN;
	let panel_meets = |local: &[Advisory]| !has(local, AdvisoryCode::MpptClipping) && !has(local, AdvisoryCode::VmpMarginDropped) && !has(local, AdvisoryCode::ArrayCountCapped);

	let mppt_row = |unit: &MpptCandidate, chosen: bool, meets: bool, built: &PlanSolar| {
		let fitted = built.mppt.as_ref();
		MpptRow {
			part: part_row(&unit.component_id, &unit.model_id, unit.preferred, chosen, meets),
			amps: fitted.map_or(unit.amps, |mppt| mppt.amps),
			max_voc: fitted.map_or(unit.max_voc, |mppt| mppt.max_voc),
		}
	};

	if let Some(combo) = combo {
		let room = plan.charging.dcdc_room_a.map(|room_a| ChargeRoom { room_a, acceptance_a: plan.charging.acceptance_a });
		// A pin on the combined charger holds it whatever it does; a pin on a controller rules it out.
		let pinned = pins.dcdc.is_some();
		let ruled_out = !pinned && pins.mppt.is_some();
		for panel in listed.panels.iter().filter(|_| !ruled_out) {
			let mut local = Vec::new();
			let Some((built, _)) = pick_combo(spec, plan.bank.total_ah, &[combo], std::slice::from_ref(panel), pinned, room, &listed.alternators, &mut local) else { continue };
			let meets = !has(&local, AdvisoryCode::MpptClipping) && !has(&local, AdvisoryCode::VmpMarginDropped);
			panels.push(panel_row(panel, &built.array, is_plan_panel(panel), meets));
		}
	} else if solar.mppt.is_some() {
		let plan_panel = listed.panels.iter().find(|panel| is_plan_panel(panel));
		if let Some(plan_panel) = plan_panel {
			for unit in &listed.mppts {
				let mut local = Vec::new();
				let Ok(built) = solar_on_mppts(spec, std::slice::from_ref(plan_panel), std::slice::from_ref(unit), wanted_a, &mut local) else { continue };
				if shrinks(&local, built.array.total_w) {
					continue;
				}
				mppts.push(mppt_row(unit, is_plan_mppt(unit), !has(&local, AdvisoryCode::MpptClipping), &built));
			}
		}
		let plan_mppt = listed.mppts.iter().find(|unit| is_plan_mppt(unit));
		let pinned_mppt = plan_mppt.filter(|unit| pins.mppt.as_ref().is_some_and(|pin| pin.matches(&unit.component_id, &unit.model_id)));
		let controllers: Vec<MpptCandidate> = match pinned_mppt {
			Some(unit) => vec![unit.clone()],
			None => listed.mppts.clone(),
		};
		for panel in &listed.panels {
			let mut local = Vec::new();
			let Ok(built) = solar_on_mppts(spec, std::slice::from_ref(panel), &controllers, wanted_a, &mut local) else { continue };
			if shrinks(&local, built.array.total_w) {
				continue;
			}
			panels.push(panel_row(panel, &built.array, is_plan_panel(panel), panel_meets(&local)));
		}
	} else if solar.on_inverter.is_some() {
		let builtin = plan.inverter.as_ref().and_then(|unit| {
			let charger = listed.inverter_chargers.iter().find(|c| same(&c.component_id, &c.model_id, &unit.component_id, &unit.model_id));
			match charger {
				Some(charger) if charger.pv.is_some() => charger.pv.as_ref(),
				_ => listed.inverters.iter().find(|c| same(&c.component_id, &c.model_id, &unit.component_id, &unit.model_id)).and_then(|c| c.pv.as_ref()),
			}
		});
		if let Some(builtin) = builtin {
			for unit in &listed.mppts {
				let mut local = Vec::new();
				let Ok(built) = solar_on_mppts(spec, &listed.panels, std::slice::from_ref(unit), wanted_a, &mut local) else { continue };
				if shrinks(&local, built.array.total_w) {
					continue;
				}
				mppts.push(mppt_row(unit, false, !has(&local, AdvisoryCode::MpptClipping), &built));
			}
			for panel in &listed.panels {
				let mut local = Vec::new();
				let built = match solar_on_inverter(spec, std::slice::from_ref(panel), builtin, wanted_a.unwrap_or(0.0), &mut local) {
					Some(built) => built,
					None => {
						local.clear();
						let Ok(built) = solar_on_mppts(spec, std::slice::from_ref(panel), &listed.mppts, wanted_a, &mut local) else { continue };
						built
					}
				};
				if shrinks(&local, built.array.total_w) {
					continue;
				}
				panels.push(panel_row(panel, &built.array, is_plan_panel(panel), panel_meets(&local)));
			}
		}
	}
	mppts.sort_by(|a, b| by_figure(a.amps, &a.part.model_id, b.amps, &b.part.model_id));
	panels.sort_by(|a, b| by_figure(a.panel_w, &a.part.model_id, b.panel_w, &b.part.model_id));
	(mppts, panels)
}

fn needed_bus_a(spec: &Spec, plan: &Plan, demand: &Demand) -> f64 {
	let inverter_a = plan.inverter.as_ref().map_or(0.0, |unit| (unit.continuous_w / spec.system_v() * 1.1).ceil());
	(demand.dc_load_a + inverter_a).max(plan.charging.total_a)
}

fn distributor_rows(spec: &Spec, input: &DesignInput, listed: &Candidates, plan: &Plan, demand: &Demand) -> Vec<DistributorRow> {
	let branches = match &plan.distributor {
		Some(distributor) => distributor.ways_used,
		None => ways_needed(&NetlistInput {
			spec,
			parts: &input.parts,
			bank: &plan.bank,
			main_fuse: &input.parts.main_fuse_class_t,
			topology: plan.ac_topology,
			inverter: plan.inverter.as_ref(),
			inverter_has_builtin_pv: false,
			acdc: plan.acdc.as_ref(),
			alternator: plan.alternator.as_ref(),
			solar: plan.solar.as_ref(),
			converter: plan.loads_converter.as_ref(),
			distributor: None,
			bars: None,
			loads: &plan.loads,
			no_dc_bus: false,
		}),
	};
	let needed_a = needed_bus_a(spec, plan, demand);
	let mut rows = Vec::new();
	for candidate in &listed.distributors {
		let Ok(fitted) = super::design::distributor_units(candidate, branches, needed_a) else { continue };
		let is_chosen = plan.distributor.as_ref().is_some_and(|chosen| same(&candidate.component_id, &candidate.model_id, &chosen.component_id, &chosen.model_id));
		rows.push(DistributorRow {
			part: part_row(&candidate.component_id, &candidate.model_id, candidate.preferred, is_chosen, true),
			ways: candidate.ways,
			units: fitted.units,
			max_a: candidate.max_a,
			branches,
			needed_a,
			bars: false,
		});
	}
	for candidate in &listed.bars {
		if candidate.max_a + RATING_MARGIN < needed_a {
			continue;
		}
		let is_chosen = plan.bars.as_ref().is_some_and(|chosen| same(&candidate.component_id, &candidate.model_id, &chosen.component_id, &chosen.model_id));
		rows.push(DistributorRow {
			part: part_row(&candidate.component_id, &candidate.model_id, candidate.preferred, is_chosen, true),
			ways: 0,
			units: 0,
			max_a: candidate.max_a,
			branches,
			needed_a,
			bars: true,
		});
	}
	rows.sort_by(|a, b| by_figure(a.max_a, &a.part.model_id, b.max_a, &b.part.model_id));
	rows
}

fn feed_rows(spec: &Spec, listed: &Candidates, plan: &Plan, demand: &Demand) -> Vec<FeedRow> {
	let Some(chosen) = &plan.distributor else { return Vec::new() };
	let Some(distributor) = listed.distributors.iter().find(|c| same(&c.component_id, &c.model_id, &chosen.component_id, &chosen.model_id)) else { return Vec::new() };
	let strings = plan.bank.parallel;
	let mut rows = vec![FeedRow {
		part: part_row(&distributor.component_id, &distributor.model_id, distributor.preferred, chosen.feed.is_none(), true),
		units: 0,
		connections: 0,
		fused: false,
		none: true,
		strings,
	}];
	let per_string = needed_bus_a(spec, plan, demand) / f64::from(strings.max(1));
	for feed in &distributor.feeds {
		let usable = !feed.fused || ((feed.stacks || strings <= feed.connections) && feed.fuse_max_a.is_none_or(|fuse| !(fuse + RATING_MARGIN < per_string)));
		if !usable {
			continue;
		}
		let model_id = feed.model_id.as_deref().unwrap_or("");
		let is_chosen = chosen.feed.as_ref().is_some_and(|plan_feed| feed.component_id == plan_feed.component_id && feed.model_id == plan_feed.model_id);
		let units = if feed.stacks { strings.div_ceil(feed.connections.max(1)).max(1) } else { 1 };
		rows.push(FeedRow {
			part: part_row(&feed.component_id, model_id, distributor.preferred, is_chosen, true),
			units,
			connections: feed.connections,
			fused: feed.fused,
			none: false,
			strings,
		});
	}
	rows
}
