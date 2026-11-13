//! Sizing a wire in its diagram: what `size_wire` answers. A wire's size needs its design current, and a design current can need
//! another wire sized, so `Evaluator` is both sides of `SizingCycle`.

use std::cell::RefCell;
use std::collections::{BTreeSet, VecDeque};
use std::rc::Rc;

use serde::Deserialize;

use super::ac_demand::{AcDemand, AcDemandFactors, ac_demand, is_ac_wire, phase_of_end};
use super::cable::{self, Assumption, AssumptionCategory, CableSizing, CurrentSource, SizeChoice, SizePick, SizingMethod, apply_size_floors, combined_derating, size_for_ampacity_gauge, size_for_ampacity_metric};
use super::effective_voltage::effective_voltage;
use super::{AWG_SIZES, BufferArgs, ElectricalStandard, InstallationMethod, METRIC_SIZES, SizingBuffers, conductor_temp_c, format_wire_size, gauge_ampacity, gauge_with_unit, metric_ampacity, resistivity_ohm_m2_per_m, standard_or_default, voltage_drop_percent, wire_area_from_value};
use crate::auto_fuse_sizing::{apparent_power, inverter_battery_volts};
use crate::capabilities::{key_capabilities, node_capabilities};
use crate::component_checks::ac_voltage;
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::ground_landing::land_ground_link;
use crate::diagram_cache::view_cache::{self, ViewCache};
use crate::diagram_cache::{DiagramView, effective_parallel_count, has_port_type};
use crate::jsinterop::{math_round, number_to_string, to_fixed};
use crate::parallel_conductors::{end_on_node, far_node_id, is_on_type, parallel_conductors_between};
use crate::sizing::design_current::conductors::parallel_conductors;
use crate::simulation::classify::is_negative_busbar;
use crate::sizing::design_current::dc_negative::inverter_of_wire;
use crate::sizing::design_current::{CircuitCurrent, DesignCurrent, DesignInputs, InProgress, SizingCycle, design_current, has_inline_protection, powered_wires_at};
use crate::sizing::netlist::{EndType, WireEnds, dc_polarity, is_lynx_power_in, raw_wire_ends, wire_ends, wire_protection};
use crate::sizing::runs::{RunLength, run_length};
use crate::session::Session;
use crate::spec::component_spec;
use crate::tables::component_spec::ManufacturerFigures;
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};

const SHAPE_TYPES: [&str; 6] = ["rect", "circle", "triangle", "line", "text", "area"];

/// Sizes a table lookup treats as meeting a figure when they're this close under it.
const SIZE_TOLERANCE_MM2: f64 = 0.001;
/// So a current that's a table's figure, but for rounding, still counts as carried.
const TABLE_TOLERANCE_AMPS: f64 = 1e-9;
/// A cable this far under what's suggested is flagged, so small differences in table rounding aren't.
const UNDER_SIZE_MARGIN: f64 = 0.95;
const NEC_TOP_COLUMN_C: u32 = 90;

/// What `size_wire` is told, as the app sends it. A positional array reads as these fields in this order.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SizingArgs {
	pub system_voltage: f64,
	#[serde(default = "default_temperature_rating")]
	pub temperature_rating: u32,
	#[serde(default = "default_voltage_drop")]
	pub allowed_voltage_drop: f64,
	#[serde(default)]
	pub preferred_unit: Option<String>,
	#[serde(default)]
	pub installation_standard: Option<String>,
	#[serde(default, rename = "defaultAmbientTempC")]
	pub default_ambient_temp_c: Option<f64>,
	#[serde(default)]
	pub default_grouped_circuits: Option<f64>,
	#[serde(default)]
	pub default_installation_method: Option<String>,
	#[serde(default)]
	pub buffers: Option<BufferArgs>,
}

fn default_temperature_rating() -> u32 {
	90
}

fn default_voltage_drop() -> f64 {
	3.0
}

/// The workshop's settings for sizing, however they were reached.
#[derive(Clone, Debug)]
pub struct SizingSettings {
	pub system_voltage: f64,
	pub temperature_rating: u32,
	pub allowed_voltage_drop: f64,
	pub metric: bool,
	pub standard: Option<String>,
	pub default_ambient_c: Option<f64>,
	pub default_grouped: Option<f64>,
	pub default_method: Option<String>,
}

impl From<&SizingArgs> for SizingSettings {
	fn from(args: &SizingArgs) -> SizingSettings {
		SizingSettings {
			system_voltage: args.system_voltage,
			temperature_rating: args.temperature_rating,
			allowed_voltage_drop: args.allowed_voltage_drop,
			metric: args.preferred_unit.as_deref() != Some("AWG"),
			standard: args.installation_standard.clone(),
			default_ambient_c: args.default_ambient_temp_c,
			default_grouped: args.default_grouped_circuits,
			default_method: args.default_installation_method.clone(),
		}
	}
}

impl SizingSettings {
	/// What a feeder is sized with when another wire asks what an AC wire carries, whatever the workshop's settings are.
	fn for_ac_feeder(voltage: f64) -> SizingSettings {
		SizingSettings { system_voltage: voltage, temperature_rating: 90, allowed_voltage_drop: 3.0, metric: true, standard: None, default_ambient_c: None, default_grouped: None, default_method: None }
	}
}

/// A sized wire. `design_amps` is what it carries before sharing it with any parallel conductors, which callers want and the
/// app isn't told.
#[derive(Clone, Debug)]
pub struct WireSizing {
	pub sizing: CableSizing,
	pub design_amps: Option<f64>,
}

/// Works out what wires of one view are to be sized to.
pub struct Evaluator<'a> {
	view: DiagramView<'a>,
	cache: Rc<ViewCache<'a>>,
}

/// Sizes one wire of a session: in the diagram with its ground links landed if it is one, otherwise in the electrical view,
/// with the session's cache for it open.
pub fn size_session_wire<'a>(session: &'a Session, wire: &'a Wire, settings: &SizingSettings, buffers: &SizingBuffers) -> WireSizing {
	let in_progress = RefCell::new(InProgress::default());
	if let Some(landed) = land_ground_link(wire, session.working().into()) {
		return size_within(&landed.wire, landed.view(), settings, buffers, &in_progress);
	}
	let electrical = session.electrical();
	session.open(electrical, || size_within(wire, electrical, settings, buffers, &in_progress))
}

/// Sizes one wire in the view given, which is how `settle` asks: it has already chosen between the working and electrical views.
pub fn size_wire_within<'a>(wire: &'a Wire, view: DiagramView<'a>, settings: &SizingSettings, buffers: &SizingBuffers) -> WireSizing {
	size_within(wire, view, settings, buffers, &RefCell::new(InProgress::default()))
}

fn size_within<'a>(wire: &'a Wire, view: DiagramView<'a>, settings: &SizingSettings, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>) -> WireSizing {
	if let Some(landed) = land_ground_link(wire, view) {
		return view_cache::scoped(landed.view(), || Evaluator::new(landed.view()).evaluate(&landed.wire, settings, buffers, in_progress, false));
	}
	view_cache::scoped(view, || Evaluator::new(view).evaluate(wire, settings, buffers, in_progress, false))
}

fn blank(notes: Vec<Assumption>, metric: bool) -> CableSizing {
	CableSizing {
		suggested_size: None,
		suggested_unit: if metric { "mm2" } else { "AWG" },
		suggested_size_display: None,
		exceeds_max_capacity: false,
		ampacity: None,
		voltage_drop_percent: None,
		current_amps: None,
		current_source: CurrentSource::Unknown,
		raw_fuse_rating: None,
		assumptions: notes,
		warning: None,
		is_under_sized: false,
		sizing_method: SizingMethod::Unknown,
		ampacity_size_display: None,
		voltage_drop_size_display: None,
		minimum_size_display: None,
		minimum_size_label: None,
		is_manufacturer_override: false,
	}
}

fn unsized_for(note: String, metric: bool) -> WireSizing {
	WireSizing { sizing: blank(vec![Assumption { text: note, category: AssumptionCategory::Circuit }], metric), design_amps: None }
}

fn note(notes: &mut Vec<Assumption>, category: AssumptionCategory, text: String) {
	notes.push(Assumption { text, category });
}

fn find_node<'a>(view: DiagramView<'a>, id: &str) -> Option<&'a DiagramNode> {
	view_cache::first_node(view.nodes, id)
}

fn component_id(node: &DiagramNode) -> &str {
	node.data.component_id.as_deref().unwrap_or("")
}

fn has_l3_port(node: &DiagramNode) -> bool {
	node.ports.iter().any(|port| has_port_type(port, "L3"))
}

fn joins_same_nodes(one: &Wire, other: &Wire) -> bool {
	(one.source_node_id == other.source_node_id && one.target_node_id == other.target_node_id) || (one.source_node_id == other.target_node_id && one.target_node_id == other.source_node_id)
}

fn is_dc_rail(end: &Option<EndType<'_>>) -> bool {
	end.as_ref().is_some_and(|end| end.is_either("DC+", "DC-"))
}

fn is_pv_rail(end: &Option<EndType<'_>>) -> bool {
	end.as_ref().is_some_and(|end| end.is_either("PV+", "PV-"))
}

fn is_gnd(end: &Option<EndType<'_>>) -> bool {
	end.as_ref().is_some_and(|end| end.is("GND"))
}

/// The wire's stated size in mm², if it has one that can be read.
fn stated_area(wire: &Wire, metric: bool) -> Option<f64> {
	wire.wire_size.as_ref().and_then(|size| wire_area_from_value(size, wire.wire_size_unit.as_deref(), metric))
}

/// The first metric size at or above an area, give or take a rounding error.
fn metric_size_for(area: f64) -> Option<f64> {
	METRIC_SIZES.iter().copied().find(|size| *size >= area - SIZE_TOLERANCE_MM2)
}

/// The smallest metric size that carries this current in the standard's own table.
pub(crate) fn metric_size_carrying(amps: f64, rating: u32, standard: &ElectricalStandard, method: Option<&InstallationMethod>) -> Option<f64> {
	METRIC_SIZES.iter().copied().find(|size| metric_ampacity(standard, rating, method, *size).is_some_and(|carried| carried >= amps))
}

/// The smallest gauge that carries this current in the standard's own table.
pub(crate) fn gauge_carrying(amps: f64, rating: u32, standard: &ElectricalStandard, method: Option<&InstallationMethod>) -> Option<(&'static str, f64)> {
	AWG_SIZES.iter().copied().find(|(gauge, _)| gauge_ampacity(standard, rating, method, gauge).is_some_and(|carried| carried >= amps))
}

/// What the note about a wire's length says. Every wire with a length has one.
fn length_note(run: &RunLength, wire: &Wire) -> String {
	match *run {
		RunLength::WireLength { .. } => format!("Wire length: {}{} (one-way)", number_to_string(wire.wire_length.unwrap_or(0.0)), wire.wire_length_unit.as_deref().unwrap_or("cm")),
		RunLength::CircuitRunLength { .. } => format!("Circuit run length: {}{} (source to load, one-way)", number_to_string(wire.circuit_run_length.unwrap_or(0.0)), wire.circuit_run_length_unit.as_deref().unwrap_or("cm")),
		RunLength::Segments { segments, wires, total_m } => {
			let total = number_to_string(math_round(total_m * 100.0) / 100.0);
			if segments != wires {
				format!("Circuit run length: at least {total}m, the {segments} of the run's {wires} cables measured so far — no run length entered (source to load, one-way)")
			} else {
				format!("Circuit run length: {total}m, the run's {segments} measured cables added together — no run length entered (source to load, one-way)")
			}
		}
		RunLength::LongestInRun { length_m } => format!("Circuit run length: {}m, the length a cable of this run carries — no run length entered (source to load, one-way)", number_to_string(math_round(length_m * 100.0) / 100.0)),
		RunLength::Unknown => String::new(),
	}
}

/// The area a current's voltage drop needs, in mm², for a path `path_factor` lengths long.
fn area_for_drop(length_m: f64, path_factor: f64, amps: f64, volts: f64, allowed_percent: f64, standard: &ElectricalStandard, rating: u32) -> f64 {
	(length_m * path_factor) * (amps * resistivity_ohm_m2_per_m(standard, rating)) / (volts * (allowed_percent / 100.0)) * 1_000_000.0
}

/// How the conditions a cable runs in were arrived at.
struct Conditions {
	ambient_source: &'static str,
	grouped_source: &'static str,
	method_source: &'static str,
	combined: f64,
	ambient_c: f64,
	ambient_factor: f64,
	grouped: f64,
	grouping_factor: f64,
	method: &'static InstallationMethod,
}

fn conditions_for(wire: &Wire, settings: &SizingSettings, standard: &'static ElectricalStandard, parallel: u32, rating: u32, conductors: f64) -> Conditions {
	let ambient_c = wire.ambient_temp_override.or(settings.default_ambient_c).unwrap_or(30.0);
	let (grouped, grouped_source) = if let Some(grouped) = wire.grouped_circuits_override {
		(grouped, "per-wire override")
	} else {
		let baseline = settings.default_grouped.unwrap_or(1.0);
		let total = ((f64::from(parallel) - 1.0).max(0.0) + baseline).max(1.0);
		let source = match (parallel <= 1, settings.default_grouped.is_some()) {
			(true, false) => "standard baseline",
			(true, true) => "workshop default",
			(false, false) => "standard baseline + parallel-conductor count",
			(false, true) => "workshop default + parallel-conductor count",
		};
		(total, source)
	};
	let own_method = wire.installation_method_override.as_deref().filter(|method| !method.is_empty());
	let method = standard.installation_method(own_method.or(settings.default_method.as_deref()));
	let ambient_factor = if ambient_c != 30.0 { standard.ambient_factor_for_rating(ambient_c, rating) } else { 1.0 };
	let grouping_factor = if grouped <= 1.0 { 1.0 } else { standard.grouping_factor(standard.grouping_count(grouped, conductors)) };
	let source_of = |own: bool, setting: bool, otherwise: &'static str| {
		if own {
			"per-wire override"
		} else if setting {
			"workshop default"
		} else {
			otherwise
		}
	};
	Conditions {
		ambient_source: source_of(wire.ambient_temp_override.is_some(), settings.default_ambient_c.is_some(), "standard baseline"),
		grouped_source,
		method_source: source_of(own_method.is_some(), settings.default_method.is_some(), "standard reference method"),
		combined: combined_derating(ambient_factor, grouping_factor, method),
		ambient_c,
		ambient_factor,
		grouped,
		grouping_factor,
		method,
	}
}

/// A manufacturer's recommended battery cable for an inverter-charger.
struct CableRecommendation {
	/// What each conductor is, if the manual says to run several, with its gauge where it gives one.
	parallel: Option<(f64, &'static str, u32)>,
	volts: f64,
	apparent_power: f64,
	mm2: f64,
	families: &'static [ManufacturerFigures],
	source: &'static str,
}

const fn row(volts: f64, apparent_power: f64, mm2: f64, source: &'static str) -> CableRecommendation {
	CableRecommendation { parallel: None, volts, apparent_power, mm2, families: &[], source }
}

const fn in_parallel(per_conductor: f64, gauge: &'static str, volts: f64, apparent_power: f64, mm2: f64, families: &'static [ManufacturerFigures], source: &'static str) -> CableRecommendation {
	CableRecommendation { parallel: Some((per_conductor, gauge, 2)), volts, apparent_power, mm2, families, source }
}

/// From Victron's manuals. Rows naming families are only for them, and are looked at first.
const VICTRON_CABLES: [CableRecommendation; 15] = [
	row(12.0, 2000.0, 70.0, "MultiPlus 2kVA manual"),
	row(24.0, 2000.0, 35.0, "MultiPlus 2kVA manual"),
	row(48.0, 2000.0, 25.0, "MultiPlus 2kVA manual"),
	in_parallel(50.0, "", 12.0, 3000.0, 95.0, &[], "MultiPlus-II / Quattro 3kVA manual"),
	row(24.0, 3000.0, 50.0, "MultiPlus-II / Quattro 3kVA manual"),
	row(48.0, 3000.0, 35.0, "MultiPlus-II / Quattro 3kVA manual"),
	in_parallel(70.0, "2/0", 12.0, 4000.0, 150.0, &[ManufacturerFigures::Multiplus], "MultiPlus-II 12/4k manual"),
	in_parallel(95.0, "", 12.0, 5000.0, 185.0, &[ManufacturerFigures::Multiplus, ManufacturerFigures::Easysolar], "MultiPlus-II 12/5000 manual"),
	in_parallel(50.0, "", 24.0, 5000.0, 95.0, &[], "MultiPlus-II / Quattro 5kVA manual"),
	row(48.0, 5000.0, 70.0, "MultiPlus-II / Quattro 5kVA manual"),
	in_parallel(120.0, "", 12.0, 5000.0, 240.0, &[ManufacturerFigures::Quattro], "Quattro 12/5000/200 manual"),
	in_parallel(70.0, "", 24.0, 8000.0, 150.0, &[ManufacturerFigures::Quattro], "Quattro 24/8000/200 manual"),
	in_parallel(50.0, "", 48.0, 8000.0, 95.0, &[], "MultiPlus-II / Quattro 48/8000 manual"),
	in_parallel(50.0, "", 48.0, 10000.0, 95.0, &[], "MultiPlus-II / Quattro 48/10000 manual"),
	in_parallel(95.0, "", 48.0, 15000.0, 185.0, &[], "MultiPlus-II / Quattro 48/15000 manual"),
];

fn victron_cable(device: &DiagramNode, system_volts: f64) -> Option<&'static CableRecommendation> {
	let family = component_spec(component_id(device)).manufacturer_figures?;
	let power = apparent_power(device)?;
	let volts = inverter_battery_volts(device, system_volts)?;
	let named = family != ManufacturerFigures::Unnamed;
	let for_family = |row: &CableRecommendation| named && row.families.contains(&family);
	let exact = VICTRON_CABLES.iter().find(|row| row.volts == volts && row.apparent_power == power && !row.families.is_empty() && for_family(row));
	exact.or_else(|| VICTRON_CABLES.iter().find(|row| row.volts == volts && row.apparent_power == power && row.families.is_empty())).or_else(|| {
		let mut nearest: Option<&'static CableRecommendation> = None;
		for row in VICTRON_CABLES.iter().filter(|row| row.volts == volts && (row.families.is_empty() || for_family(row))) {
			let ratio = power / row.apparent_power;
			if ratio >= 0.8 && ratio <= 1.2 && nearest.is_none_or(|best| (row.apparent_power - power).abs() < (best.apparent_power - power).abs()) {
				nearest = Some(row);
			}
		}
		nearest
	})
}

/// Whether a wire's run carries on through a node, so a branch beyond it still counts as this cable's.
fn is_trunk_node(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	capabilities.is_busbar
		|| is_negative_busbar(node, &capabilities)
		|| component_spec(component_id(node)).distributor.is_some_and(|distributor| distributor.source_side)
		|| is_lynx_power_in(node)
		|| node_capabilities(node).is_direct_connect_bus
		|| has_inline_protection(node)
		|| is_sizing_pass_through(node)
		|| is_shunt(node)
}

/// Whether a node is a battery of any kind, where a walk along the main cable stops.
fn is_any_battery(node: &DiagramNode) -> bool {
	key_capabilities(node).is_battery || component_id(node) == "start-battery" || key_capabilities(node).is_leisure_battery || node.data.category.as_deref() == Some("batteries")
}

impl<'a> Evaluator<'a> {
	pub fn new(view: DiagramView<'a>) -> Evaluator<'a> {
		Evaluator { view, cache: view_cache::of(view) }
	}

	/// This view's wire by that address, or failing that by id: other wires asked about always come from the view.
	fn own_wire(&self, wire: &Wire) -> Option<&'a Wire> {
		view_cache::position_in(self.view.wires, wire).map(|position| &self.view.wires[position]).or_else(|| self.view.wires.iter().find(|own| own.id == wire.id))
	}

	/// `design_current`, remembered for this wire and whatever it depends on, which includes the wires it can't ask about.
	fn design_current_for(&self, wire: &'a Wire, voltage: f64, is_ground: bool, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>) -> DesignCurrent {
		let position = self.cache.position_of(wire);
		let key = position.map(|position| {
			let wires: Vec<String> = in_progress.borrow().wires.iter().cloned().collect();
			(position, voltage.to_bits(), is_ground, [buffers.continuous.to_bits(), buffers.non_continuous.to_bits()], buffers.parallel_legs_n_minus_one, wires)
		});
		if let Some(found) = key.as_ref().and_then(|key| self.cache.design_currents.borrow().get(key).cloned()) {
			return found;
		}
		let inputs = self.design_inputs(voltage, is_ground, buffers, in_progress);
		let found = design_current(wire, &inputs);
		if let Some(key) = key {
			self.cache.design_currents.borrow_mut().insert(key, found.clone());
		}
		found
	}

	fn ends<'s>(&'s self, wire: &'s Wire) -> WireEnds<'s> {
		wire_ends(self.view.nodes, wire)
	}

	/// What a wire's ports are, as drawn.
	fn raw_ends(&self, wire: &Wire) -> WireEnds<'a> {
		raw_wire_ends(self.view.nodes, wire)
	}

	fn has_both_line_ends(&self, wire: &Wire) -> bool {
		let (source, target) = self.raw_ends(wire);
		source.is_some_and(|end| end.is_ac_line()) && target.is_some_and(|end| end.is_ac_line())
	}

	fn is_three_phase_line(&self, wire: &Wire) -> bool {
		self.has_both_line_ends(wire) && find_node(self.view, &wire.source_node_id).is_some_and(has_l3_port) && find_node(self.view, &wire.target_node_id).is_some_and(has_l3_port)
	}

	/// How many conductors a circuit has that carry current, for a grouping table that counts conductors.
	pub(crate) fn current_carrying_conductors(&self, wire: &Wire) -> f64 {
		if !self.is_three_phase_line(wire) {
			return 2.0;
		}
		let mut phases: Vec<&str> = Vec::new();
		for other in self.view.wires.iter().filter(|other| joins_same_nodes(other, wire) && self.has_both_line_ends(other)) {
			let phase = phase_of_end(self.raw_ends(other).0);
			if !phases.contains(&phase) {
				phases.push(phase);
			}
		}
		if phases.len() == 3 { 3.0 } else { 2.0 }
	}

	/// What a three-phase line's voltage drop counts its length as: 2 with its neutral carrying all of it, down to 1 balanced.
	fn path_factor(&self, wire: &Wire, volts: f64, factors: &AcDemandFactors, own_current: f64) -> f64 {
		if !self.is_three_phase_line(wire) || own_current <= 0.0 {
			return 2.0;
		}
		let own_phase = phase_of_end(self.raw_ends(wire).0);
		let own = ac_demand(wire, self.view, &self.cache, volts, factors).load_current.unwrap_or(own_current);
		if own <= 0.0 {
			return 2.0;
		}
		let mut others = 0.0;
		for phase in ["L1", "L2", "L3"].into_iter().filter(|phase| *phase != own_phase) {
			let mut largest = 0.0f64;
			for other in self.view.wires.iter().filter(|other| joins_same_nodes(other, wire) && self.has_both_line_ends(other) && phase_of_end(self.raw_ends(other).0) == phase) {
				if let Some(current) = ac_demand(other, self.view, &self.cache, volts, factors).load_current {
					largest = largest.max(current);
				}
			}
			others += largest;
		}
		let factor = 2.0 - others / (own + own);
		let floored = if factor < 1.0 { 1.0 } else { factor };
		if floored > 2.0 { 2.0 } else { floored }
	}

	/// The line a neutral or earth of a three-phase run follows: the one carrying most, if it can tell the lines apart.
	fn line_beside(&self, wire: &Wire, volts: f64, factors: &AcDemandFactors) -> Option<(&'a Wire, AcDemand)> {
		let (source, target) = self.raw_ends(wire);
		if source.is_some_and(|end| end.is_ac_line()) || target.is_some_and(|end| end.is_ac_line()) {
			return None;
		}
		let follows = |end: Option<EndType<'_>>| end.is_some_and(|end| end.is("N") || end.is("PE") || (end.is("GND") && !end.chassis_stud));
		if !follows(source) && !follows(target) {
			return None;
		}
		if !find_node(self.view, &wire.source_node_id).is_some_and(has_l3_port) && !find_node(self.view, &wire.target_node_id).is_some_and(has_l3_port) {
			return None;
		}
		let lines: Vec<&'a Wire> = self.view.wires.iter().filter(|other| other.id != wire.id && joins_same_nodes(other, wire) && self.has_both_line_ends(other)).collect();
		for node_id in [&wire.source_node_id, &wire.target_node_id] {
			let mut seen: Vec<&str> = Vec::new();
			for line in &lines {
				let node = find_node(self.view, node_id);
				let phase = node.map_or("other", |node| phase_of_end(end_on_node(node, line)));
				if seen.contains(&phase) {
					return None;
				}
				seen.push(phase);
			}
		}
		let mut best: Option<(&'a Wire, AcDemand)> = None;
		for line in lines {
			let demand = ac_demand(line, self.view, &self.cache, volts, factors);
			let Some(current) = demand.current else { continue };
			if best.as_ref().is_none_or(|(_, kept)| current > kept.current.unwrap_or(0.0)) {
				best = Some((line, demand));
			}
		}
		best
	}

	/// What an AC wire has to carry. A neutral or earth follows its line, or takes the smaller of its own demand and what the
	/// lines at its load carry.
	fn ac_wire_demand(&self, wire: &Wire, volts: f64, factors: &AcDemandFactors) -> AcDemand {
		if let Some((_, mut line)) = self.line_beside(wire, volts, factors) {
			let (source, target) = self.raw_ends(wire);
			let is_neutral = source.is_some_and(|end| end.is("N")) || target.is_some_and(|end| end.is("N"));
			line.note = format!("Three-phase {}: full-size, follows the largest line conductor of this run\n{}", if is_neutral { "neutral" } else { "earth" }, line.note);
			return line;
		}
		let own = ac_demand(wire, self.view, &self.cache, volts, factors);
		let mut best: Option<AcDemand> = None;
		for (node_id, far_id) in [(&wire.source_node_id, &wire.target_node_id), (&wire.target_node_id, &wire.source_node_id)] {
			let Some(node) = find_node(self.view, node_id) else { continue };
			let Some(port_id) = (if wire.source_node_id == node.id { Some(&wire.source_port_id) } else if wire.target_node_id == node.id { Some(&wire.target_port_id) } else { None }) else { continue };
			let Some(port) = node.ports.iter().find(|port| port.id == *port_id) else { continue };
			if !(has_port_type(port, "N") || has_port_type(port, "PE")) || !node_capabilities(node).is_ac_load {
				continue;
			}
			let shares_port = self.view.wires.iter().any(|other| other.id != wire.id && ((other.source_node_id == node.id && other.source_port_id == *port_id) || (other.target_node_id == node.id && other.target_port_id == *port_id)));
			if shares_port {
				continue;
			}
			let lines: Vec<&Wire> = self.view.wires.iter().filter(|other| other.id != wire.id && (other.source_node_id == node.id || other.target_node_id == node.id) && end_on_node(node, other).is_some_and(|end| end.is_ac_line())).collect();
			let towards_far: Vec<&Wire> = lines.iter().copied().filter(|other| other.source_node_id == *far_id || other.target_node_id == *far_id).collect();
			let candidates = if towards_far.is_empty() { lines } else { towards_far };
			let mut largest: Option<AcDemand> = None;
			for line in candidates {
				let demand = ac_demand(line, self.view, &self.cache, volts, factors);
				let keep = largest.as_ref().is_some_and(|kept| kept.current.unwrap_or(0.0) > demand.current.unwrap_or(0.0));
				if !keep {
					largest = Some(demand);
				}
			}
			let Some(largest) = largest else { continue };
			if best.as_ref().is_none_or(|kept| largest.current.unwrap_or(0.0) > kept.current.unwrap_or(0.0)) {
				best = Some(largest);
			}
		}
		match (best, own.current) {
			(Some(best), Some(own_current)) if best.current.is_some_and(|current| current < own_current) => best,
			_ => own,
		}
	}

	/// Conductors in parallel between what's either side of the inline fuse this wire goes to, if it does.
	fn conductors_past_inline_part(&self, wire: &Wire) -> u32 {
		let view = self.view;
		let (Some(source), Some(target)) = (find_node(view, &wire.source_node_id), find_node(view, &wire.target_node_id)) else { return 1 };
		let (Some(own), Some(far)) = (end_on_node(source, wire), end_on_node(target, wire)) else { return 1 };
		if !crate::auto_fuse_sizing::same_conductor(&own, &far) || !own.is_dc_rail() {
			return 1;
		}
		let port_type = own.port_type.unwrap_or("");
		let (part, other_end) = if has_inline_protection(source) {
			(source, &wire.target_node_id)
		} else if has_inline_protection(target) {
			(target, &wire.source_node_id)
		} else {
			return parallel_conductors_between(&wire.source_node_id, &wire.target_node_id, port_type, view, has_inline_protection).max(1);
		};
		let mut most = 1;
		for other in view.wires.iter().filter(|other| other.id != wire.id && (other.source_node_id == part.id || other.target_node_id == part.id) && is_on_type(other, port_type, view)) {
			let far = far_node_id(other, &part.id);
			if far != other_end.as_str() {
				most = u32::max(most, parallel_conductors_between(other_end, far, port_type, view, has_inline_protection));
			}
		}
		most
	}

	/// Sizes a wire. `inner` is for a branch being looked at on behalf of the cable feeding it, which stops the search there.
	pub fn evaluate(&self, wire: &'a Wire, settings: &SizingSettings, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>, inner: bool) -> WireSizing {
		let standard = standard_or_default(settings.standard.as_deref());
		let rating = wire.temp_rating_override.filter(|rating| matches!(*rating, 60 | 75 | 90 | 105)).unwrap_or(settings.temperature_rating);
		let view = self.view;
		let metric = settings.metric;
		let source_node = find_node(view, &wire.source_node_id);
		let target_node = find_node(view, &wire.target_node_id);

		if let Some(sized) = self.pre_supplied(source_node, target_node) {
			return sized;
		}
		let is_shape = |node: Option<&DiagramNode>| node.is_some_and(|node| SHAPE_TYPES.contains(&node.node_type.as_deref().unwrap_or("")));
		if is_shape(source_node) || is_shape(target_node) {
			return unsized_for("Endpoint is a shape (no electrical rating) — wire size not calculated".to_string(), metric);
		}

		let allowed_drop = wire.voltage_drop_override.filter(|percent| *percent > 0.0).unwrap_or(settings.allowed_voltage_drop);
		if is_ac_wire(view.nodes, wire) {
			return self.size_ac(wire, settings, buffers, in_progress, standard, rating, allowed_drop);
		}
		self.size_dc(wire, settings, buffers, in_progress, standard, rating, allowed_drop, inner)
	}

	fn pre_supplied(&self, source: Option<&DiagramNode>, target: Option<&DiagramNode>) -> Option<WireSizing> {
		let (id, mm2) = [source, target].into_iter().flatten().find_map(|node| Some((node.data.component_id.as_deref()?, component_spec(node.data.component_id.as_deref()?).pre_supplied_cable_mm2?)))?;
		let mut notes = Vec::with_capacity(2);
		if let Some(node) = self.view.nodes.iter().find(|node| node.data.component_id.as_deref() == Some(id)) {
			let name = node.data.label.as_deref().filter(|label| !label.is_empty()).unwrap_or(id);
			note(&mut notes, AssumptionCategory::Circuit, format!("Pre-supplied cable from {name}"));
		}
		note(&mut notes, AssumptionCategory::Circuit, "Manufacturer-provided power cable".to_string());
		let size = number_to_string(mm2);
		let mut sizing = blank(notes, true);
		sizing.suggested_size = Some(mm2);
		sizing.suggested_size_display = Some(format!("{size}mm² (supplied)"));
		sizing.ampacity_size_display = Some(format!("{size}mm²"));
		sizing.sizing_method = SizingMethod::Ampacity;
		sizing.current_source = CurrentSource::DeviceRating;
		Some(WireSizing { sizing, design_amps: None })
	}

	#[allow(clippy::too_many_arguments)]
	fn size_ac(&self, wire: &'a Wire, settings: &SizingSettings, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>, standard: &'static ElectricalStandard, rating: u32, allowed_drop: f64) -> WireSizing {
		let volts = ac_voltage(self.view);
		let on_sources = buffers.continuous.max(1.25);
		let on_loads = buffers.non_continuous.max(1.1);
		let factors = AcDemandFactors { sources: on_sources, load_sum: on_loads, largest_load: on_sources, branch_ocpds: on_loads };
		if let Some((line, _)) = self.line_beside(wire, volts, &factors) {
			return self.size_beside_line(wire, line, settings, buffers, in_progress);
		}
		if standard.termination_limit.is_some() {
			self.size_ac_with_termination_limit(wire, settings, standard, rating, allowed_drop, volts, &factors)
		} else {
			self.size_ac_by_table(wire, settings, standard, rating, allowed_drop, volts, &factors)
		}
	}

	/// A neutral or earth is the same conductor as the line it runs with, so it reads as that line, with a word to say so.
	fn size_beside_line(&self, wire: &Wire, line: &'a Wire, settings: &SizingSettings, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>) -> WireSizing {
		let mut sized = self.evaluate(line, settings, buffers, in_progress, false);
		let (source, target) = self.raw_ends(wire);
		let is_neutral = source.is_some_and(|end| end.is("N")) || target.is_some_and(|end| end.is("N"));
		let on_three_phase_node = find_node(self.view, &wire.source_node_id).is_some_and(has_l3_port) && find_node(self.view, &wire.target_node_id).is_some_and(has_l3_port);
		let text = if on_three_phase_node {
			format!("Three-phase {}: full-size — the same conductor as the largest line of this run, which is sized below", if is_neutral { "neutral" } else { "earth" })
		} else {
			format!("{}: the same conductor as the line it runs beside, which is sized below", if is_neutral { "Neutral" } else { "Earth" })
		};
		sized.sizing.assumptions.insert(0, Assumption { text, category: AssumptionCategory::Circuit });
		let suggested = sized.sizing.suggested_size;
		let stated = stated_area(wire, settings.metric).filter(|stated| *stated > 0.0);
		let is_under = matches!((stated, suggested), (Some(stated), Some(suggested)) if stated < suggested * UNDER_SIZE_MARGIN);
		sized.sizing.is_under_sized = is_under;
		if !is_under {
			sized.sizing.warning = None;
		}
		sized
	}

	/// Under a standard that limits a conductor by its termination's temperature. Each size has to pass both ways.
	#[allow(clippy::too_many_arguments)]
	fn size_ac_with_termination_limit(&self, wire: &Wire, settings: &SizingSettings, standard: &'static ElectricalStandard, rating: u32, allowed_drop: f64, volts: f64, factors: &AcDemandFactors) -> WireSizing {
		let metric = settings.metric;
		let limit = standard.termination_limit.as_ref().expect("this path is for standards with a limit");
		let demand = self.ac_wire_demand(wire, volts, factors);
		let conductors = self.current_carrying_conductors(wire);
		let conditions = conditions_for(wire, settings, standard, 1, rating, conductors);
		let mut notes: Vec<Assumption> = Vec::new();
		note(&mut notes, AssumptionCategory::Circuit, demand.note.clone());
		note(&mut notes, AssumptionCategory::Conductor, "Copper conductor".to_string());
		let column = rating.min(NEC_TOP_COLUMN_C);
		let top_column_note = if rating > NEC_TOP_COLUMN_C { " — the NEC publishes no 105 °C column, so the 90 °C figures apply" } else { "" };
		note(&mut notes, AssumptionCategory::Conductor, format!("Insulation temperature rating: {rating}°C{top_column_note}"));
		note(&mut notes, AssumptionCategory::Conductor, format!("Ambient {}°C ({}) → factor {} ({})", number_to_string(conditions.ambient_c), conditions.ambient_source, to_fixed(conditions.ambient_factor, 2), standard.ambient_citation));
		note(
			&mut notes,
			AssumptionCategory::Conductor,
			format!(
				"Grouped circuits: {} ({}) × {} current-carrying conductors each = {} → factor {} ({})",
				number_to_string(conditions.grouped),
				conditions.grouped_source,
				number_to_string(conductors),
				number_to_string(conductors * conditions.grouped.max(1.0)),
				to_fixed(conditions.grouping_factor, 2),
				standard.grouping_citation
			),
		);
		note(&mut notes, AssumptionCategory::Conductor, format!("Installation method: {} ({}) — {}", conditions.method.label, conditions.method_source, conditions.method.citation));

		let mut warning = None;
		let mut ampacity_display = None;
		let mut voltage_drop_display = None;
		let mut exceeds = false;
		let mut method = SizingMethod::Unknown;
		let mut chosen: Option<f64> = None;
		let mut allowable = None;
		let mut design = None;
		let measures_drop;
		match demand.current.filter(|current| *current > 0.0) {
			Some(current) => {
				let fuse = demand.fuse_rating.filter(|rating| *rating > 0.0);
				let breaker = fuse.filter(|_| demand.source == CurrentSource::FuseRating);
				let design_current = breaker.map_or(current, |rating| rating.min(current));
				design = Some(design_current);
				if breaker.is_some_and(|rating| rating <= design_current) {
					note(&mut notes, AssumptionCategory::Sizing, format!("NEC: the conductor is sized to the {}A breaker itself — the × 1.025 margin above applies to the other standards only", number_to_string(breaker.unwrap_or(0.0))));
				}
				if conditions.combined <= 0.0 {
					warning = Some(format!("A {} °C conductor may not be used at this ambient ({}) — choose a higher-rated conductor", rating, standard.ambient_citation));
				} else {
					let is_low = limit.threshold_amps >= fuse.unwrap_or(current);
					let termination_column = column.min(if is_low { limit.low_column_c } else { limit.high_column_c });
					let carrying = AWG_SIZES.iter().copied().find(|(gauge, _)| {
						gauge_ampacity(standard, column, Some(conditions.method), gauge).is_some_and(|amps| amps * conditions.combined + TABLE_TOLERANCE_AMPS >= design_current)
							&& gauge_ampacity(standard, termination_column, None, gauge).is_some_and(|amps| amps + TABLE_TOLERANCE_AMPS >= design_current)
					});
					let threshold = number_to_string(limit.threshold_amps);
					let circuit = if is_low { format!("— circuit of {threshold} A or less") } else { format!("— circuit over {threshold} A") };
					note(
						&mut notes,
						AssumptionCategory::Sizing,
						format!(
							"Design current {}A — the conductor's {column} °C figure × derate {} and its {termination_column} °C termination figure ({} {circuit}) must both reach it",
							to_fixed(design_current, 1),
							to_fixed(conditions.combined, 2),
							limit.citation
						),
					);
					match carrying {
						Some((gauge, area)) => {
							let derated = gauge_ampacity(standard, column, Some(conditions.method), gauge).map_or(0.0, |amps| amps * conditions.combined);
							let at_termination = gauge_ampacity(standard, termination_column, None, gauge).unwrap_or(0.0);
							let carried = derated.min(at_termination);
							let display = gauge_with_unit(gauge);
							let citation = conditions.method.ampacity.as_ref().map_or(standard.ampacity_citation, |own| own.citation);
							note(&mut notes, AssumptionCategory::Sizing, format!("Ampacity requires {display} ({}mm²) — {citation}, allowable {}A", number_to_string(math_round(area)), to_fixed(carried, 1)));
							ampacity_display = Some(display);
							allowable = Some(carried);
							chosen = Some(area);
							method = SizingMethod::Ampacity;
						}
						None => {
							note(&mut notes, AssumptionCategory::Sizing, format!("{}A exceeds the largest single conductor in the cable tables - parallel cables required", to_fixed(design_current, 1)));
							exceeds = true;
						}
					}
				}
				measures_drop = conditions.combined > 0.0;
			}
			None => {
				if let Some((gauge, area)) = AWG_SIZES.iter().copied().find(|(gauge, _)| *gauge == "14") {
					ampacity_display = Some(gauge_with_unit(gauge));
					note(&mut notes, AssumptionCategory::Sizing, "No rated current found — 14 AWG, the smallest conductor for general wiring (NEC 310.3(A))".to_string());
					chosen = Some(area);
					method = SizingMethod::Minimum;
				}
				measures_drop = false;
			}
		}

		let run = run_length(wire, self.view);
		let mut drop_percent = None;
		let mut size_after_drop = chosen.unwrap_or(0.0);
		let design_current = design.unwrap_or(0.0);
		if measures_drop && let Some(length) = run.length_m() {
			if run.is_from_run() {
				note(&mut notes, AssumptionCategory::Sizing, length_note(&run, wire));
			}
			let mut line_volts = volts;
			let path = match self.line_to_line_volts(wire, volts) {
				Some(across_lines) => {
					line_volts = across_lines;
					note(&mut notes, AssumptionCategory::Sizing, format!("Voltage drop line to line at {}V", number_to_string(math_round(across_lines))));
					2.0
				}
				None => {
					let path = self.path_factor(wire, volts, factors, design_current);
					if path != 2.0 {
						note(&mut notes, AssumptionCategory::Sizing, three_phase_note(path, volts));
					}
					path
				}
			};
			let needed = area_for_drop(length, path, design_current, line_volts, allowed_drop, standard, rating);
			if let Some((gauge, area)) = AWG_SIZES.iter().copied().find(|(_, area)| *area >= needed) {
				let display = gauge_with_unit(gauge);
				voltage_drop_display = Some(display.clone());
				if chosen.is_some() {
					if area > size_after_drop {
						note(&mut notes, AssumptionCategory::Sizing, format!("Voltage drop dominates: requires {display} for ≤{}%", number_to_string(allowed_drop)));
						method = SizingMethod::VoltageDrop;
						size_after_drop = area;
					} else if (area - size_after_drop).abs() < 1e-9 {
						method = SizingMethod::Both;
					}
				}
			}
			let stated = stated_area(wire, metric);
			let drop_on = stated.or(chosen.map(|_| size_after_drop));
			if let Some(area) = drop_on.filter(|area| *area > 0.0) {
				drop_percent = Some(voltage_drop_percent(design_current, length, area, line_volts, standard, rating, path));
			}
		}

		let suggested = match chosen {
			Some(_) if metric => Some(metric_size_for(size_after_drop).unwrap_or(size_after_drop)),
			Some(_) => Some(size_after_drop),
			None => None,
		};
		let over_limit = drop_percent.filter(|percent| *percent > allowed_drop);
		if over_limit.is_some() && warning.is_none() {
			warning = Some(format!("Voltage drop {}% exceeds {}% limit", to_fixed(over_limit.unwrap_or(0.0), 1), number_to_string(allowed_drop)));
		}
		let mut is_under_sized = over_limit.is_some();
		if let (Some(stated), Some(size)) = (stated_area(wire, metric), suggested)
			&& stated > 0.0
			&& stated < size * UNDER_SIZE_MARGIN
		{
			if warning.is_none() {
				warning = Some("Below suggested AC cable size".to_string());
			}
			is_under_sized = true;
		}
		let mut sizing = blank(notes, metric);
		sizing.suggested_size = suggested;
		sizing.suggested_size_display = suggested.map(|size| format_wire_size(size, Some(sizing.suggested_unit)));
		sizing.exceeds_max_capacity = exceeds;
		sizing.ampacity = if chosen.is_some() { allowable } else { None };
		sizing.voltage_drop_percent = drop_percent;
		sizing.current_amps = design;
		sizing.current_source = demand.source;
		sizing.raw_fuse_rating = demand.fuse_rating;
		sizing.warning = warning;
		sizing.is_under_sized = is_under_sized;
		sizing.sizing_method = method;
		sizing.ampacity_size_display = ampacity_display;
		sizing.voltage_drop_size_display = voltage_drop_display;
		sizing.minimum_size_display = Some(None);
		sizing.minimum_size_label = Some(None);
		WireSizing { sizing, design_amps: None }
	}

	/// The voltage a line's drop is measured against when it's two lines of a split or three-phase supply and no neutral, so it runs
	/// from line to line.
	fn line_to_line_volts(&self, wire: &Wire, volts: f64) -> Option<f64> {
		if !self.has_both_line_ends(wire) {
			return None;
		}
		let parallel: Vec<&Wire> = self.view.wires.iter().filter(|other| joins_same_nodes(other, wire)).collect();
		let has_neutral = parallel.iter().any(|other| {
			let (source, target) = self.raw_ends(other);
			source.is_some_and(|end| end.is("N")) || target.is_some_and(|end| end.is("N"))
		});
		if has_neutral {
			return None;
		}
		let lines: Vec<&Wire> = parallel.into_iter().filter(|other| self.has_both_line_ends(other)).collect();
		let [first, second] = lines[..] else { return None };
		for node_id in [&wire.source_node_id, &wire.target_node_id] {
			let node = find_node(self.view, node_id)?;
			if phase_of_end(end_on_node(node, first)) == phase_of_end(end_on_node(node, second)) {
				return None;
			}
		}
		let multiplier = if self.view.nodes.iter().any(has_l3_port) { 1.7320508075688772 } else { 2.0 };
		Some(volts * multiplier)
	}

	/// Under a standard with one table and a smallest size for a branch circuit, by the voltage.
	#[allow(clippy::too_many_arguments)]
	fn size_ac_by_table(&self, wire: &Wire, settings: &SizingSettings, standard: &'static ElectricalStandard, rating: u32, allowed_drop: f64, volts: f64, factors: &AcDemandFactors) -> WireSizing {
		let metric = settings.metric;
		let demand = self.ac_wire_demand(wire, volts, factors);
		let mut notes: Vec<Assumption> = Vec::new();
		note(&mut notes, AssumptionCategory::Circuit, demand.note.clone());

		let grouped = wire.grouped_circuits_override.or(settings.default_grouped).unwrap_or(1.0);
		let ambient = wire.ambient_temp_override.or(settings.default_ambient_c).unwrap_or(30.0);
		let own_method = wire.installation_method_override.as_deref().filter(|method| !method.is_empty());
		let method = standard.installation_method(own_method.or(settings.default_method.as_deref()));
		let ambient_factor = if ambient != 30.0 { standard.ambient_factor(ambient) } else { 1.0 };
		let grouping_factor = if grouped <= 1.0 { 1.0 } else { standard.grouping_factor(grouped) };
		let combined = method.factor * (if ambient_factor > 0.0 { ambient_factor } else { 1.0 }) * (if grouping_factor > 0.0 { grouping_factor } else { 1.0 });
		note(&mut notes, AssumptionCategory::Conductor, format!("Ambient {}°C, grouped circuits {}, installation {} → combined derate {}", number_to_string(ambient), number_to_string(grouped), method.label, to_fixed(combined, 2)));
		note(&mut notes, AssumptionCategory::Conductor, format!("Insulation temperature rating: {rating}°C"));

		let is_low_voltage = volts <= 130.0;
		let minimum = match (is_low_voltage, metric) {
			(true, true) => 4.0,
			(true, false) => 3.31,
			(false, true) => 2.5,
			(false, false) => 2.08,
		};
		let minimum_citation = if is_low_voltage { "12 AWG, NEC 210.19" } else { "BS 7671 Table 4D5" };
		let minimum_label = format!("{}V branch minimum", number_to_string(volts));
		let mut ampacity_display = format!("{}mm²", number_to_string(minimum));
		let mut minimum_display = None;
		let mut sizing_method = SizingMethod::Ampacity;
		let mut size = minimum;
		let current = demand.current.filter(|current| *current > 0.0);
		match current {
			Some(current) => {
				let required = current / combined;
				note(&mut notes, AssumptionCategory::Sizing, format!("Design current {}A ÷ derate {} = {}A required conductor ampacity", to_fixed(current, 1), to_fixed(combined, 2), to_fixed(required, 1)));
				match metric_size_carrying(required, rating, standard, None) {
					Some(carrying) => {
						ampacity_display = format!("{}mm²", number_to_string(carrying));
						size = carrying.max(minimum);
						if carrying < minimum {
							let display = format_wire_size(minimum, Some(if metric { "mm2" } else { "AWG" }));
							note(&mut notes, AssumptionCategory::Sizing, format!("{minimum_label} {display} ({minimum_citation}) exceeds the {}mm² the ampacity table asks for — the minimum governs", number_to_string(carrying)));
							minimum_display = Some(display);
							sizing_method = SizingMethod::Minimum;
						}
					}
					None => note(&mut notes, AssumptionCategory::Sizing, "Required ampacity exceeds standard cable table — please verify manually.".to_string()),
				}
			}
			None => {
				let display = format_wire_size(minimum, Some(if metric { "mm2" } else { "AWG" }));
				note(&mut notes, AssumptionCategory::Sizing, format!("{minimum_label} {display} ({minimum_citation}) sets the size"));
				minimum_display = Some(display);
				sizing_method = SizingMethod::Minimum;
			}
		}

		let run = run_length(wire, self.view);
		let mut drop_percent = None;
		let mut voltage_drop_display = None;
		if let (Some(current), Some(length)) = (current, run.length_m()) {
			if run.is_from_run() {
				note(&mut notes, AssumptionCategory::Sizing, length_note(&run, wire));
			}
			let path = self.path_factor(wire, volts, factors, current);
			if path != 2.0 {
				note(&mut notes, AssumptionCategory::Sizing, three_phase_note(path, volts));
			}
			let needed = area_for_drop(length, path, current, volts, allowed_drop, standard, rating) - SIZE_TOLERANCE_MM2;
			if let Some(for_drop) = METRIC_SIZES.iter().copied().find(|mm2| *mm2 >= needed) {
				voltage_drop_display = Some(format!("{}mm²", number_to_string(for_drop)));
				if for_drop > size {
					note(&mut notes, AssumptionCategory::Sizing, format!("Voltage drop dominates: requires {}mm² for ≤{}%", number_to_string(for_drop), number_to_string(allowed_drop)));
					sizing_method = SizingMethod::VoltageDrop;
					size = for_drop;
				} else if for_drop == size {
					sizing_method = SizingMethod::Both;
				}
			}
			let on = stated_area(wire, metric).unwrap_or(size);
			if on > 0.0 {
				drop_percent = Some(voltage_drop_percent(current, length, on, volts, standard, rating, path));
			}
		}
		if size < minimum {
			let display = format_wire_size(minimum, Some(if metric { "mm2" } else { "AWG" }));
			note(&mut notes, AssumptionCategory::Sizing, format!("{minimum_label} {display} ({minimum_citation}) sets the size"));
			minimum_display = Some(display);
			size = minimum;
			sizing_method = SizingMethod::Minimum;
		}
		let over_limit = drop_percent.filter(|percent| *percent > allowed_drop);
		let mut warning = over_limit.map(|percent| format!("Voltage drop {}% exceeds {}% limit", to_fixed(percent, 1), number_to_string(allowed_drop)));
		let mut is_under_sized = over_limit.is_some();
		if stated_area(wire, metric).is_some_and(|stated| stated > 0.0 && stated < size * UNDER_SIZE_MARGIN) {
			if warning.is_none() {
				warning = Some("Below suggested AC cable size".to_string());
			}
			is_under_sized = true;
		}
		let mut sizing = blank(notes, metric);
		sizing.suggested_size = Some(size);
		sizing.suggested_size_display = Some(format_wire_size(size, Some(sizing.suggested_unit)));
		sizing.voltage_drop_percent = drop_percent;
		sizing.current_amps = demand.current;
		sizing.current_source = demand.source;
		sizing.raw_fuse_rating = demand.fuse_rating;
		sizing.warning = warning;
		sizing.is_under_sized = is_under_sized;
		sizing.sizing_method = sizing_method;
		sizing.ampacity_size_display = Some(ampacity_display);
		sizing.voltage_drop_size_display = voltage_drop_display;
		sizing.minimum_size_label = Some(minimum_display.as_ref().map(|_| minimum_label.clone()));
		sizing.minimum_size_display = Some(minimum_display);
		WireSizing { sizing, design_amps: None }
	}

	#[allow(clippy::too_many_arguments)]
	fn size_dc(&self, wire: &'a Wire, settings: &SizingSettings, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>, standard: &'static ElectricalStandard, rating: u32, allowed_drop: f64, inner: bool) -> WireSizing {
		let view = self.view;
		let metric = settings.metric;
		// The ends are read on both sides of the voltage on purpose. Working out the voltage can name an open end for the first
		// time, so on a fresh session a wire that only reaches GND through junctions isn't a ground wire yet.
		let (source_end, target_end) = self.ends(wire);
		let is_safety_ground = (is_gnd(&source_end) || is_gnd(&target_end)) && self.is_dc_safety_ground(wire);
		let voltage = effective_voltage(wire, view, settings.system_voltage);
		let (source_end, target_end) = self.ends(wire);
		let is_ground = is_safety_ground && (is_gnd(&source_end) || is_gnd(&target_end));
		let design = self.design_current_for(wire, voltage.voltage, is_ground, buffers, in_progress);
		let parallel = self.conductors_past_inline_part(wire).max(effective_parallel_count(view.wires, wire));
		let shared = design.current_a.is_some() && parallel > 1;
		let Some(design_current) = design.current_a else {
			return unsized_for(design.detail, metric);
		};
		let current = if shared { design_current / f64::from(parallel) } else { design_current };

		let mut notes: Vec<Assumption> = Vec::new();
		if is_ground {
			note(&mut notes, AssumptionCategory::Circuit, "DC ground cable (sized same as power cable)".to_string());
		}
		for line in design.detail.split('\n') {
			note(&mut notes, AssumptionCategory::Circuit, line.to_string());
		}
		if shared {
			note(
				&mut notes,
				AssumptionCategory::Circuit,
				format!(
					"Parallel conductors: {parallel}× conductors share the load — per-conductor design current = {}A ÷ {parallel} = {}A. Grouping derating is applied automatically unless you set a per-wire override (IEC 60364 App. 4).",
					to_fixed(design_current, 1),
					to_fixed(design_current / f64::from(parallel), 1)
				),
			);
		}
		match design.source {
			CurrentSource::BatteryMain => note(&mut notes, AssumptionCategory::Circuit, format!("Design current: {}A (cable sized independently — fuse provides short-circuit protection only)", number_to_string(current))),
			CurrentSource::DeviceRating => {
				if design.detail.starts_with("PV wire:") {
					note(&mut notes, AssumptionCategory::Circuit, format!("Design current: PV Isc × 1.5625 = {}A (NEC 690.8 — 25% continuous source buffer)", number_to_string(current)));
				} else {
					note(&mut notes, AssumptionCategory::Circuit, format!("Design current: device rating × {} = {}A ({}% safety buffer)", to_fixed(buffers.continuous, 2), number_to_string(current), number_to_string(math_round((buffers.continuous - 1.0) * 100.0))));
				}
			}
			_ => {}
		}
		note(&mut notes, AssumptionCategory::Circuit, voltage.source.clone());
		note(&mut notes, AssumptionCategory::Circuit, format!("Effective voltage: {}V", number_to_string(voltage.voltage)));
		note(&mut notes, AssumptionCategory::Conductor, "Copper conductor".to_string());
		let rating_source = if wire.temp_rating_override.is_some() { " (per-wire override)" } else { " (workshop default)" };
		note(&mut notes, AssumptionCategory::Conductor, format!("Insulation temperature rating: {rating}°C{rating_source}"));

		let conductors = self.current_carrying_conductors(wire);
		let conditions = conditions_for(wire, settings, standard, parallel, rating, conductors);
		let single = if standard.grouping_counts_conductors { "not more than three current-carrying conductors" } else { "single circuit" };
		let reference = standard.methods.first().map_or_else(|| "reference installation method".to_string(), |method| format!("{} ({})", method.label, method.citation));
		note(&mut notes, AssumptionCategory::Conductor, format!("Base ampacity tables assume: 30°C ambient, {single}, {reference}. The deratings below adjust the table value to your install."));
		note(&mut notes, AssumptionCategory::Conductor, format!("Ambient {}°C ({}) → factor {} ({})", number_to_string(conditions.ambient_c), conditions.ambient_source, to_fixed(conditions.ambient_factor, 2), standard.ambient_citation));
		let per_circuit = if standard.grouping_counts_conductors { format!(" × {} current-carrying conductors each = {}", number_to_string(conductors), number_to_string(conductors * conditions.grouped.max(1.0))) } else { String::new() };
		let no_derate = if conditions.grouped <= 1.0 { " — no grouping derate applied" } else { "" };
		note(&mut notes, AssumptionCategory::Conductor, format!("Grouped circuits: {} ({}){per_circuit} → factor {} ({}){no_derate}", number_to_string(conditions.grouped), conditions.grouped_source, to_fixed(conditions.grouping_factor, 2), standard.grouping_citation));
		note(&mut notes, AssumptionCategory::Conductor, format!("Installation method: {} ({}) → factor {} ({})", conditions.method.label, conditions.method_source, to_fixed(conditions.method.factor, 2), conditions.method.citation));
		let combined = conditions.combined;
		let required = if combined == 1.0 {
			note(&mut notes, AssumptionCategory::Conductor, format!("Combined derating: 1.00 — ampacity requirement stays at {}A", number_to_string(current)));
			current
		} else {
			let required = current / combined;
			note(&mut notes, AssumptionCategory::Conductor, format!("Combined derating: {} → effective ampacity requirement = {}A ÷ {} = {}A", to_fixed(combined, 2), number_to_string(current), to_fixed(combined, 2), to_fixed(required, 1)));
			required
		};

		let citation = conditions.method.ampacity.as_ref().map_or(standard.ampacity_citation, |own| own.citation);
		let mut pick = if metric { size_for_ampacity_metric(required, rating, standard, conditions.method, citation, &mut notes) } else { size_for_ampacity_gauge(required, rating, standard, conditions.method, citation, &mut notes) };

		let run = run_length(wire, view);
		let mut drop_percent = None;
		if let Some(length) = run.length_m() {
			note(&mut notes, AssumptionCategory::Sizing, length_note(&run, wire));
			note(&mut notes, AssumptionCategory::Sizing, "Voltage drop: round-trip path (2× one-way length)".to_string());
			note(&mut notes, AssumptionCategory::Sizing, format!("Conductor resistance taken at {}°C — {}", number_to_string(conductor_temp_c(standard, rating)), standard.conductor_temp_citation));
			let own_limit = if wire.voltage_drop_override.is_some_and(|percent| percent > 0.0) { " (per-wire override)" } else { "" };
			note(&mut notes, AssumptionCategory::Sizing, format!("Allowed voltage drop: {}%{own_limit}", number_to_string(allowed_drop)));
			let needed = area_for_drop(length, 2.0, current, voltage.voltage, allowed_drop, standard, rating);
			cable::raise_for_voltage_drop(&mut pick, needed, metric, &mut notes);
			if let Some(area) = stated_area(wire, metric).or(Some(pick.size)).filter(|area| *area > 0.0) {
				drop_percent = Some(voltage_drop_percent(current, length, area, voltage.voltage, standard, rating, 2.0));
			}
		}

		let mut is_recommended = false;
		let on_dc_rail = is_dc_rail(&source_end) || is_dc_rail(&target_end);
		let early_source = matches!(design.source, CurrentSource::FuseRating | CurrentSource::InverterContinuous | CurrentSource::BatteryMain);
		if on_dc_rail && early_source {
			is_recommended = self.apply_victron_recommendation(wire, &mut pick, settings, parallel, metric, in_progress, voltage.voltage, buffers, &mut notes);
		}

		let mut choice = SizeChoice { size: Some(pick.size), ampacity_display: Some(pick.ampacity_display.clone()), method: pick.method, ampacity_note: pick.ampacity_note, voltage_drop_note: pick.voltage_drop_note };
		apply_size_floors(&mut choice, is_pv_rail(&source_end) || is_pv_rail(&target_end), metric, standard, &mut notes);
		pick.size = choice.size.expect("a floor only raises a size");
		pick.ampacity_display = choice.ampacity_display.expect("a floor only rewords a display");
		pick.method = choice.method;

		if !inner && design.source == CurrentSource::BatteryMain {
			self.floor_to_downstream_branches(wire, &mut pick, settings, buffers, in_progress, standard, rating, conditions.method, combined, parallel, &mut notes);
		}

		let sizing = finish_sizing(wire, pick, notes, metric, &design, current, drop_percent, allowed_drop, standard, rating, conditions.method, combined, is_recommended);
		let design_amps = design.current_a;
		if combined > 0.0 {
			return WireSizing { sizing, design_amps };
		}
		let mut sizing = sizing;
		sizing.suggested_size = None;
		sizing.suggested_size_display = None;
		sizing.exceeds_max_capacity = false;
		sizing.ampacity = None;
		sizing.voltage_drop_percent = None;
		sizing.ampacity_size_display = Some("not permitted".to_string());
		sizing.voltage_drop_size_display = None;
		sizing.warning = Some(format!("A {rating} °C conductor may not be used at this ambient ({}) — choose a higher-rated conductor", standard.ambient_citation));
		WireSizing { sizing, design_amps }
	}

	fn is_dc_safety_ground(&self, wire: &Wire) -> bool {
		let is_ac_point = |node_id: &str| find_node(self.view, node_id).is_some_and(crate::wire_sizing::ac_demand::is_ac_ground_point);
		!is_ac_point(&wire.source_node_id) && !is_ac_point(&wire.target_node_id)
	}

	fn design_inputs<'q>(&'q self, voltage: f64, is_ground: bool, buffers: &SizingBuffers, in_progress: &'q RefCell<InProgress>) -> DesignInputs<'q, 'a> {
		DesignInputs { view: self.view, netlist: self.cache.netlist(), voltage, is_ground, buffers: buffers.clone(), cycle: self, in_progress }
	}

	/// A manufacturer's table overrides what the sums say when it asks for more. Returns whether it applied.
	#[allow(clippy::too_many_arguments)]
	fn apply_victron_recommendation(&self, wire: &'a Wire, pick: &mut SizePick, settings: &SizingSettings, parallel: u32, metric: bool, in_progress: &RefCell<InProgress>, voltage: f64, buffers: &SizingBuffers, notes: &mut Vec<Assumption>) -> bool {
		let protection = wire_protection(wire, self.view);
		let inputs = self.design_inputs(voltage, false, buffers, in_progress);
		let Some(device) = inverter_of_wire(wire, &protection, &inputs) else { return false };
		let Some(row) = victron_cable(device, settings.system_voltage) else { return false };
		let recommended = format!("{}: {}mm² recommended ({}V/{}VA, 0–5 m run)", row.source, number_to_string(row.mm2), number_to_string(row.volts), number_to_string(row.apparent_power));
		let (size, main_note, display) = match row.parallel.filter(|(_, _, count)| parallel >= 2 && *count == parallel) {
			Some((per_conductor, gauge, count)) => {
				let by_gauge = if !metric && !gauge.is_empty() { AWG_SIZES.iter().find(|(name, _)| *name == gauge).map(|(name, area)| (gauge_with_unit(name), *area)) } else { None };
				let (display, area) = by_gauge.unwrap_or_else(|| (format!("{}mm²", number_to_string(per_conductor)), per_conductor));
				let name = recommended.split(':').next().unwrap_or(&recommended);
				let main = format!("{name}: Victron specifies {count}×{display} parallel runs ({}V/{}VA, 0–5 m) — {display} per conductor", number_to_string(row.volts), number_to_string(row.apparent_power));
				(area, main, display)
			}
			None if parallel > 1 => {
				let share = row.mm2 / f64::from(parallel);
				let snapped = METRIC_SIZES.iter().copied().find(|size| *size >= share - SIZE_TOLERANCE_MM2).unwrap_or(share);
				let main = format!("{recommended} — split across {parallel} parallel conductors → {}mm² per conductor (snapped up from {}mm²; Victron does not publish an explicit {parallel}× figure for this model)", number_to_string(snapped), to_fixed(share, 1));
				(snapped, main, format!("{}mm²", number_to_string(snapped)))
			}
			None => (row.mm2, recommended.clone(), format!("{}mm²", number_to_string(row.mm2))),
		};
		if size > pick.size {
			note(notes, AssumptionCategory::Sizing, main_note);
			note(notes, AssumptionCategory::Sizing, format!("Calculated {} upgraded to {display} per Victron guidelines", format_wire_size(pick.size, Some(if metric { "mm2" } else { "AWG" }))));
			set_size(pick, size, metric);
		} else {
			note(notes, AssumptionCategory::Sizing, format!("{main_note} — calculated size meets requirement"));
		}
		true
	}

	/// A main battery cable must not be smaller than any branch it feeds, which sizing the branches shows.
	#[allow(clippy::too_many_arguments)]
	fn floor_to_downstream_branches(&self, wire: &'a Wire, pick: &mut SizePick, settings: &SizingSettings, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>, standard: &'static ElectricalStandard, rating: u32, method: &'static InstallationMethod, combined: f64, parallel: u32, notes: &mut Vec<Assumption>) {
		let metric = settings.metric;
		let view = self.view;
		let mut branches: Vec<&'a Wire> = Vec::new();
		if let (Some(source), Some(target), Some(polarity)) = (find_node(view, &wire.source_node_id), find_node(view, &wire.target_node_id), dc_polarity(view.nodes, wire)) {
			let from_source = !is_any_battery(source) && is_trunk_node(source);
			let from_target = !is_any_battery(target) && is_trunk_node(target);
			if from_source || from_target {
				let mut seen_nodes: BTreeSet<&str> = BTreeSet::new();
				for (node, id) in [(source, &wire.source_node_id), (target, &wire.target_node_id)] {
					if is_any_battery(node) {
						seen_nodes.insert(id);
					}
				}
				let mut seen_wires: BTreeSet<&str> = BTreeSet::from([wire.id.as_str()]);
				let mut queue: VecDeque<&str> = VecDeque::new();
				if from_source {
					queue.push_back(&wire.source_node_id);
				}
				if from_target {
					queue.push_back(&wire.target_node_id);
				}
				while let Some(id) = queue.pop_front() {
					if !seen_nodes.insert(id) {
						continue;
					}
					if !find_node(view, id).is_some_and(is_trunk_node) {
						continue;
					}
					for wire_position in powered_wires_at(self.cache.netlist(), id) {
						let other = &view.wires[wire_position];
						if seen_wires.contains(other.id.as_str()) {
							continue;
						}
						let (from, to) = self.ends(other);
						if !(from.is_some_and(|end| end.is(polarity)) || to.is_some_and(|end| end.is(polarity))) {
							continue;
						}
						let far = far_node_id(other, id);
						let Some(far_node) = find_node(view, far) else { continue };
						if is_any_battery(far_node) {
							continue;
						}
						seen_wires.insert(&other.id);
						if !is_trunk_node(far_node) {
							branches.push(other);
						} else if !seen_nodes.contains(far) {
							queue.push_back(far);
						}
					}
				}
			}
		}
		let legs = parallel_conductors(wire, self.cache.netlist());
		let n_minus_one = buffers.parallel_legs_n_minus_one;
		let sharing = if legs < 2 {
			1.0
		} else if n_minus_one {
			f64::from(legs - 1)
		} else {
			f64::from(legs)
		};
		let mut largest = 0.0;
		let mut branch_amps = 0.0;
		let mut label = String::new();
		let mut display = String::new();
		for branch in &branches {
			let sized = self.evaluate(branch, settings, buffers, in_progress, true);
			let Some(size) = sized.sizing.suggested_size.filter(|size| *size > largest) else { continue };
			let (from, to) = (find_node(view, &branch.source_node_id), find_node(view, &branch.target_node_id));
			let not_through = from.filter(|node| !(key_capabilities(node).is_busbar || component_spec(component_id(node)).distributor.is_some_and(|d| d.source_side) || is_lynx_power_in(node) || node_capabilities(node).is_direct_connect_bus || has_inline_protection(node) || is_sizing_pass_through(node)));
			let named = match not_through {
				Some(node) if is_shunt(node) => to,
				Some(node) => Some(node),
				None => to,
			};
			label = named.and_then(|node| node.data.label.clone()).filter(|text| !text.is_empty()).unwrap_or_else(|| "branch".to_string());
			display = sized.sizing.suggested_size_display.clone().unwrap_or_else(|| format!("{}mm²", number_to_string(size)));
			branch_amps = if sized.design_amps.is_none() && sized.sizing.current_amps.is_none() { 0.0 } else { sized.design_amps.or(sized.sizing.current_amps).unwrap_or(0.0) };
			largest = size;
		}
		let mut floor = largest;
		let mut text = format!("Floored to largest downstream branch ({label} feed): {display} — main battery cable must not be smaller than any branch it feeds.");
		if parallel >= 2 && largest > 0.0 {
			let share = largest / f64::from(parallel);
			let snapped = if metric { METRIC_SIZES.iter().copied().find(|size| *size >= share - SIZE_TOLERANCE_MM2).map(|size| (size, format!("{}mm²", number_to_string(size)))) } else { AWG_SIZES.iter().find(|(_, area)| *area >= share).map(|(gauge, area)| (*area, gauge_with_unit(gauge))) };
			match snapped {
				Some((size, per_conductor)) => {
					text = format!("Floored to combined area of largest downstream branch ({label} feed: {display} ÷ {parallel} parallel conductors = {}mm² → {per_conductor} per conductor). The parallel trunk must keep at least the same total copper area as the branch floor.", to_fixed(share, 1));
					floor = size;
				}
				None => text = format!("Floored to largest downstream branch ({label} feed): {display} — per-conductor area lookup unavailable, using conservative branch size for {parallel} parallel conductors."),
			}
		} else if sharing >= 2.0 && branch_amps > 0.0 {
			let per_leg = branch_amps / sharing;
			let derated = per_leg / if combined > 0.0 { combined } else { 1.0 };
			let found = if metric {
				metric_size_carrying(derated, rating, standard, Some(method)).map(|size| (size, format!("{}mm²", number_to_string(size))))
			} else {
				gauge_carrying(derated, rating, standard, Some(method)).map(|(gauge, area)| (area, gauge_with_unit(gauge)))
			};
			match found {
				Some((size, per_leg_size)) => {
					let divisor = if n_minus_one { format!("{} (N−1 redundancy margin for {legs} parallel battery legs — sized so any single leg can drop out)", number_to_string(sharing)) } else { format!("{} parallel battery legs", number_to_string(sharing)) };
					text = format!("Floored to per-leg share of largest downstream branch ({label}: {}A ÷ {divisor} = {}A → {per_leg_size}). Each leg is an independent source-side circuit, not a \"parallel conductor\" per BS 7671 §523.7 / NEC 310.10(H); legs share the branch load.", number_to_string(math_round(branch_amps)), number_to_string(math_round(per_leg)));
					floor = size;
				}
				None => text = format!("Floored to largest downstream branch ({label} feed): {display} — per-leg share lookup unavailable, using conservative branch size for {} parallel battery legs.", number_to_string(sharing)),
			}
		}
		if floor > pick.size {
			note(notes, AssumptionCategory::Sizing, text);
			set_size(pick, floor, metric);
		}
	}
}

fn three_phase_note(path: f64, volts: f64) -> String {
	if path <= 1.0 {
		format!("Voltage drop: balanced three-phase line, √3 × I × R × L against {}V line-to-line (one-way length against {}V line-to-neutral)", number_to_string(math_round(volts * 1.7320508075688772)), number_to_string(volts))
	} else {
		format!("Voltage drop: unbalanced three-phase line — the neutral carries the imbalance, so {} × the one-way length against {}V line-to-neutral (2 would be single-phase, 1 balanced)", to_fixed(path, 2), number_to_string(volts))
	}
}

/// Raises a pick to a size, keeping what it said if there's no gauge to name it by.
fn set_size(pick: &mut SizePick, size: f64, metric: bool) {
	pick.size = size;
	pick.method = SizingMethod::Ampacity;
	if metric {
		pick.ampacity_display = format!("{}mm²", number_to_string(size));
	} else if let Some((gauge, _)) = AWG_SIZES.iter().find(|(_, area)| *area >= size) {
		pick.ampacity_display = gauge_with_unit(gauge);
	}
}

/// The fields that follow from a settled size: what it carries, and what's wrong with the size drawn.
#[allow(clippy::too_many_arguments)]
fn finish_sizing(wire: &Wire, pick: SizePick, notes: Vec<Assumption>, metric: bool, design: &DesignCurrent, current: f64, drop_percent: Option<f64>, allowed_drop: f64, standard: &ElectricalStandard, rating: u32, method: &InstallationMethod, combined: f64, is_recommended: bool) -> CableSizing {
	let over_limit = drop_percent.filter(|percent| *percent > allowed_drop);
	let mut warning = over_limit.map(|percent| format!("Voltage drop {}% exceeds {}% limit", to_fixed(percent, 1), number_to_string(allowed_drop)));
	let mut is_under_sized = over_limit.is_some();
	if let Some(stated) = stated_area(wire, metric)
		&& stated < pick.size * UNDER_SIZE_MARGIN
	{
		let mut reasons: Vec<String> = Vec::new();
		if let Some(percent) = over_limit {
			reasons.push(format!("VD {}%", to_fixed(percent, 1)));
		}
		let reads_metric = match wire.wire_size_unit.as_deref() {
			Some(unit) => unit != "AWG",
			None => metric,
		};
		let fuse_margin = (design.source == CurrentSource::FuseRating && reads_metric && !is_recommended)
			.then_some(design.fuse_rating)
			.flatten()
			.filter(|fuse| *fuse > 0.0)
			.and_then(|fuse| {
				let stand_in = metric_size_for(stated)?;
				let derated = combined * metric_ampacity(standard, rating, Some(method), stand_in).unwrap_or(0.0);
				(derated > 0.0 && fuse > derated * 1.15).then(|| format!("fuse {}A exceeds cable's derated ampacity {}A", number_to_string(fuse), to_fixed(derated, 0)))
			});
		reasons.push(fuse_margin.unwrap_or_else(|| "ampacity margin low".to_string()));
		warning = Some(format!("Below suggested ({})", reasons.join(" / ")));
		is_under_sized = true;
	}
	let stand_in = metric_size_for(pick.size);
	let ampacity = stand_in.and_then(|size| metric_ampacity(standard, rating, Some(method), size)).map(|amps| combined * amps);
	let unit = if metric { "mm2" } else { "AWG" };
	let display = if pick.exceeds_tables { pick.ampacity_display.clone() } else { format_wire_size(pick.size, Some(unit)) };
	let mut sizing = blank(notes, metric);
	sizing.suggested_size = Some(pick.size);
	sizing.suggested_size_display = Some(display);
	sizing.exceeds_max_capacity = pick.exceeds_tables;
	sizing.ampacity = ampacity;
	sizing.voltage_drop_percent = drop_percent;
	sizing.current_amps = Some(current);
	sizing.current_source = design.source;
	sizing.raw_fuse_rating = design.fuse_rating;
	sizing.warning = warning;
	sizing.is_under_sized = is_under_sized;
	sizing.sizing_method = pick.method;
	sizing.ampacity_size_display = Some(pick.ampacity_display);
	sizing.voltage_drop_size_display = pick.voltage_drop_display;
	sizing.is_manufacturer_override = is_recommended;
	sizing
}

impl<'a> SizingCycle for Evaluator<'a> {
	fn design_current_of(&self, wire: &Wire, voltage: f64, is_ground: bool, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>) -> DesignCurrent {
		match self.own_wire(wire) {
			Some(own) => self.design_current_for(own, voltage, is_ground, buffers, in_progress),
			None => DesignCurrent { current_a: None, fuse_rating: None, detail: String::new(), source: CurrentSource::Unknown },
		}
	}

	fn evaluated_ac_current(&self, wire: &Wire, voltage: f64, buffers: &SizingBuffers, in_progress: &RefCell<InProgress>) -> CircuitCurrent {
		let Some(own) = self.own_wire(wire) else { return CircuitCurrent::default() };
		let settings = SizingSettings::for_ac_feeder(voltage);
		let sized = match land_ground_link(own, self.view) {
			Some(landed) => Evaluator::new(landed.view()).evaluate(&landed.wire, &settings, buffers, in_progress, false),
			None => self.evaluate(own, &settings, buffers, in_progress, false),
		};
		CircuitCurrent { current_a: sized.design_amps.or(sized.sizing.current_amps), fuse_rating: sized.sizing.raw_fuse_rating }
	}
}
