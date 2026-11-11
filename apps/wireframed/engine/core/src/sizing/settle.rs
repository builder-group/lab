//! Sizes a whole system. A fuse's rating depends on what it feeds and a cable's size on its fuse, and each of those can change
//! what the next one sees, so everything is sized in turn on a copy of the diagram until a round changes nothing.
//!
//! The answer is what a caller has to write back: each fuse rated, each board's slots, each cable whose size changed.
//! Nothing here touches the session. Every pass reads the copy as the passes before it left it, and the copy is what's
//! compared, in its serialized form, which is why `DiagramNode` serializes as it does: a number that parsed as `5` and was
//! rewritten as `5.0` is a change, so a diagram that's already right still takes a second round.

use std::cell::RefCell;
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::auto_distributor_fuses::{self, BoardFuses, MirrorRating, position_ports};
use crate::auto_fuse_sizing::{self, FuseSizing, FuseSuggestion};
use crate::component_checks::system_voltage;
use crate::diagram::{ComponentProperty, DiagramNode, Wire};
use crate::diagram_cache::{DiagramView, is_plain_ground_link, view_cache};
use crate::jsinterop::{math_round, number_to_string};
use crate::pv_string_slots::FuseArgs;
use crate::session::Session;
use crate::sizing::design_current::InProgress;
use crate::sizing::netlist::should_auto_size_wire;
use crate::tables::property_registry::property_id;
use crate::wire_sizing::evaluate::{Evaluator, SizingArgs, SizingSettings, size_wire_within};
use crate::wire_sizing::{BufferArgs, SizingBuffers};

/// How many rounds a system gets to settle in.
const MAX_ROUNDS: u32 = 4;

/// One step of a round.
#[derive(Clone, Copy, PartialEq)]
enum Pass {
	InlineFuses,
	NewBoardFuses,
	BoardFuses,
	MainBatteryFuses,
	Cables,
}

const PROTECTION: [Pass; 4] = [Pass::InlineFuses, Pass::NewBoardFuses, Pass::BoardFuses, Pass::MainBatteryFuses];
const PROTECTION_AND_CABLES: [Pass; 5] = [Pass::InlineFuses, Pass::NewBoardFuses, Pass::BoardFuses, Pass::MainBatteryFuses, Pass::Cables];

/// What `settle` is told, as the app sends it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettleArgs {
	#[serde(default)]
	scope: ScopeArgs,
	#[serde(default)]
	force: bool,
	#[serde(default)]
	only_auto_sized: bool,
	#[serde(default)]
	cables: bool,
	#[serde(default)]
	catalogue: BTreeMap<String, CatalogueLibrary>,
	/// Accepted and read by nothing: the voltage comes from the diagram.
	#[serde(default)]
	#[allow(dead_code)]
	connection_voltage: Option<f64>,
	#[serde(flatten)]
	sizing: SettleSizing,
}

/// Which fuses a call may change.
#[derive(Default, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum ScopeArgs {
	#[default]
	Whole,
	/// Inline fuses are only sized from these wires. Any board or main battery fuse may still change.
	Around {
		#[serde(rename = "wireIds")]
		wire_ids: Vec<String>,
	},
	/// Only these nodes change, and a holder's positions along with it.
	Nodes {
		#[serde(rename = "nodeIds")]
		node_ids: Vec<String>,
	},
}

/// The same settings `size_wire` takes, but with defaults for the two the fuse dialogs don't send.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettleSizing {
	system_voltage: f64,
	#[serde(default = "default_temperature_rating")]
	temperature_rating: u32,
	#[serde(default = "default_voltage_drop")]
	allowed_voltage_drop: f64,
	preferred_unit: Option<String>,
	installation_standard: Option<String>,
	#[serde(rename = "defaultAmbientTempC")]
	default_ambient_temp_c: Option<f64>,
	default_grouped_circuits: Option<f64>,
	default_installation_method: Option<String>,
	buffers: Option<BufferArgs>,
}

fn default_temperature_rating() -> u32 {
	90
}

fn default_voltage_drop() -> f64 {
	3.0
}

/// A part's range of fuses or breakers.
#[derive(Deserialize)]
struct CatalogueLibrary {
	title: String,
	models: Vec<CatalogueModel>,
}

#[derive(Deserialize)]
struct CatalogueModel {
	id: String,
	amps: f64,
	series: Option<String>,
}

/// What a fuse is rated from, whichever kind of sizing it came from.
struct FuseRating<'a> {
	suggested_rating: f64,
	based_on_device: &'a str,
	based_on_current: f64,
	multiplier: Option<f64>,
	multiplier_label: Option<&'a str>,
	source_breakdown: Option<&'a [String]>,
	comparison: Option<&'a str>,
	family_cap_exceeded: Option<bool>,
	family_max: Option<f64>,
}

impl<'a> From<&'a FuseSuggestion> for FuseRating<'a> {
	fn from(suggestion: &'a FuseSuggestion) -> FuseRating<'a> {
		FuseRating {
			suggested_rating: suggestion.suggested_rating,
			based_on_device: &suggestion.based_on_device,
			based_on_current: suggestion.based_on_current,
			multiplier: suggestion.multiplier,
			multiplier_label: suggestion.multiplier_label.as_deref(),
			source_breakdown: suggestion.source_breakdown.as_deref(),
			comparison: suggestion.comparison.as_deref(),
			family_cap_exceeded: suggestion.family_cap_exceeded,
			family_max: suggestion.family_max,
		}
	}
}

impl<'a> From<&'a MirrorRating> for FuseRating<'a> {
	fn from(mirror: &'a MirrorRating) -> FuseRating<'a> {
		FuseRating {
			suggested_rating: mirror.rating,
			based_on_device: &mirror.based_on_device,
			based_on_current: mirror.based_on_current,
			multiplier: Some(mirror.multiplier),
			multiplier_label: Some(&mirror.multiplier_label),
			source_breakdown: None,
			comparison: None,
			family_cap_exceeded: mirror.family_cap_exceeded,
			family_max: mirror.family_max,
		}
	}
}

/// A rating the caller is to write back.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RatedFuse {
	fuse_node_id: String,
	rating: f64,
	value: String,
	calculation_info: Value,
	force: bool,
	#[serde(skip_serializing_if = "Option::is_none")]
	model_id: Option<String>,
	#[serde(skip_serializing_if = "Option::is_none")]
	over_capacity: Option<OverCapacity>,
}

/// Nothing in the part's range goes high enough.
#[derive(Serialize)]
struct OverCapacity {
	title: String,
	required: f64,
	largest: f64,
}

/// A cable whose size changed.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SizedWire {
	wire_id: String,
	wire_size: f64,
	wire_size_unit: String,
}

/// What a round may do, and what the rounds have changed so far. A fuse rated again keeps its place in the answer.
struct Answer<'a> {
	force: bool,
	only_auto_sized: bool,
	nodes_in_scope: Option<Vec<String>>,
	catalogue: &'a BTreeMap<String, CatalogueLibrary>,
	fuses: Vec<RatedFuse>,
	slots: Vec<BoardFuses>,
}

impl Answer<'_> {
	fn in_scope(&self, node_id: &str) -> bool {
		self.nodes_in_scope.as_ref().is_none_or(|ids| ids.iter().any(|id| id == node_id))
	}

	fn add_fuse(&mut self, fuse: RatedFuse) {
		match self.fuses.iter_mut().find(|known| known.fuse_node_id == fuse.fuse_node_id) {
			Some(known) => *known = fuse,
			None => self.fuses.push(fuse),
		}
	}

	fn add_slots(&mut self, board: BoardFuses) {
		match self.slots.iter_mut().find(|known| known.node_id == board.node_id) {
			Some(known) => *known = board,
			None => self.slots.push(board),
		}
	}
}

/// Settles a session's diagram and says what changed.
pub fn settle(session: &Session, args: &SettleArgs) -> String {
	let working = session.working();
	let mut nodes = working.nodes.clone();
	let mut wires = working.wires.clone();
	let mut answer = Answer {
		force: args.force,
		only_auto_sized: args.only_auto_sized,
		nodes_in_scope: if let ScopeArgs::Nodes { node_ids } = &args.scope { Some(with_positions(session, node_ids)) } else { None },
		catalogue: &args.catalogue,
		fuses: Vec::new(),
		slots: Vec::new(),
	};
	let (settled, rounds) = if wires.is_empty() {
		populate_unwired_boards(&mut nodes, args, &mut answer);
		(true, 0)
	} else {
		run_rounds(&mut nodes, &mut wires, args, &mut answer)
	};

	let sized_wires: Vec<SizedWire> = wires.iter().zip(&working.wires).filter_map(|(now, before)| changed_wire(now, before)).collect();
	let fuses = session.name_positions(serde_json::to_string(&answer.fuses).expect("these types always serialize"));
	let slots = session.name_board_fuses(serde_json::to_string(&answer.slots).expect("these types always serialize"));
	let sized_wires = session.name_positions(serde_json::to_string(&sized_wires).expect("these types always serialize"));
	format!(r#"{{"fuses":{fuses},"slots":{slots},"wires":{sized_wires},"rounds":{rounds},"settled":{settled}}}"#)
}

/// These nodes, each followed by the positions it was split into.
fn with_positions(session: &Session, node_ids: &[String]) -> Vec<String> {
	node_ids
		.iter()
		.flat_map(|id| {
			let positions = session.positions.iter().filter(move |position| session.is_split() && position.parent_id == *id).map(|position| position.id.clone());
			std::iter::once(id.clone()).chain(positions)
		})
		.collect()
}

/// Rounds until one changes nothing. Gives whether that happened, and how many it took.
fn run_rounds(nodes: &mut Vec<DiagramNode>, wires: &mut Vec<Wire>, args: &SettleArgs, answer: &mut Answer<'_>) -> (bool, u32) {
	let passes: &[Pass] = if args.cables { &PROTECTION_AND_CABLES } else { &PROTECTION };
	let settings = SizingSettings::from(&args.sizing.as_sizing_args());
	let buffers = SizingBuffers::from_args(args.sizing.buffers.as_ref());
	let fuse_args = args.sizing.as_fuse_args(args.force);
	for round in 1..=MAX_ROUNDS {
		let mut next_nodes = nodes.clone();
		let mut next_wires = wires.clone();
		for pass in passes {
			run_pass(*pass, &mut next_nodes, &mut next_wires, args, &settings, &buffers, &fuse_args, answer);
		}
		let same = same_when_serialized(&next_nodes, nodes) && same_when_serialized(&next_wires, wires);
		*nodes = next_nodes;
		*wires = next_wires;
		if same {
			return (true, round);
		}
	}
	(false, MAX_ROUNDS)
}

fn same_when_serialized<T: Serialize>(a: &T, b: &T) -> bool {
	serde_json::to_value(a).ok() == serde_json::to_value(b).ok()
}

#[allow(clippy::too_many_arguments)]
fn run_pass(pass: Pass, nodes: &mut [DiagramNode], wires: &mut Vec<Wire>, args: &SettleArgs, settings: &SizingSettings, buffers: &SizingBuffers, fuse_args: &FuseArgs, answer: &mut Answer<'_>) {
	let electrical = electrical_wires(nodes, wires);
	let electrical_list = electrical.as_deref().unwrap_or(&wires[..]);
	let view = DiagramView { nodes: &*nodes, wires: electrical_list };
	// The pass reads this view until what it found is written back, so the answers it works out can be shared.
	match pass {
		Pass::InlineFuses => {
			let suggestions = view_cache::scoped(view, || match &args.scope {
				ScopeArgs::Around { wire_ids } => inline_fuses_around(wire_ids, view, fuse_args),
				_ => auto_fuse_sizing::recalculate_inline_fuses(view, fuse_args),
			});
			apply_suggestions(nodes, &suggestions, answer);
		}
		Pass::MainBatteryFuses => {
			let suggestions = view_cache::scoped(view, || auto_distributor_fuses::recalculate_main_battery_fuses(view, fuse_args));
			apply_suggestions(nodes, &suggestions, answer);
		}
		Pass::NewBoardFuses => {
			let boards = view_cache::scoped(view, || auto_distributor_fuses::auto_populate_board_fuses(view, fuse_args));
			apply_boards(nodes, boards, answer);
		}
		Pass::BoardFuses => {
			let boards = view_cache::scoped(view, || auto_distributor_fuses::recalculate_board_fuses(view, fuse_args));
			apply_boards(nodes, boards, answer);
		}
		Pass::Cables => {
			let sized = view_cache::scoped(view, || size_cables(view.nodes, wires, electrical_list, settings, buffers));
			*wires = sized;
		}
	}
}

/// The wires left when plain ground links are taken out, if there are any to take out. See `Session::electrical`.
fn electrical_wires(nodes: &[DiagramNode], wires: &[Wire]) -> Option<Vec<Wire>> {
	wires.iter().any(|wire| is_plain_ground_link(nodes, wire)).then(|| wires.iter().filter(|wire| !is_plain_ground_link(nodes, wire)).cloned().collect())
}

/// The inline fuses on these wires, in the order the wires are named, once for each time one is. A wire that isn't there adds nothing.
fn inline_fuses_around(wire_ids: &[String], view: DiagramView<'_>, args: &FuseArgs) -> Vec<FuseSuggestion> {
	let sizing = FuseSizing { view, voltage: system_voltage(view), standard: args.installation_standard.as_deref(), buffers: SizingBuffers::from_args(args.buffers.as_ref()) };
	wire_ids
		.iter()
		.filter_map(|id| view.wires.iter().find(|wire| wire.id == *id))
		.filter_map(|wire| auto_fuse_sizing::size_fuse_on_wire(wire, &sizing))
		.collect()
}

/// With no wires there's nothing to size and nothing to settle, but a holder still gets a fuse for each of its positions.
fn populate_unwired_boards(nodes: &mut [DiagramNode], args: &SettleArgs, answer: &mut Answer<'_>) {
	let view = DiagramView { nodes: &*nodes, wires: &[] };
	let boards = auto_distributor_fuses::auto_populate_board_fuses(view, &args.sizing.as_fuse_args(args.force));
	let boards: Vec<BoardFuses> = boards.into_iter().filter(|board| view.nodes.iter().find(|node| node.id == board.node_id).is_some_and(|node| position_ports(node).is_some())).collect();
	apply_boards(nodes, boards, answer);
}

/// Rates the fuses suggested, of those this call may change.
fn apply_suggestions(nodes: &mut [DiagramNode], suggestions: &[FuseSuggestion], answer: &mut Answer<'_>) {
	for suggestion in suggestions {
		if !answer.in_scope(&suggestion.fuse_node_id) {
			continue;
		}
		let Some(node) = nodes.iter_mut().find(|node| node.id == suggestion.fuse_node_id) else { continue };
		if answer.only_auto_sized && !is_auto_rated(node) {
			continue;
		}
		let force = answer.force;
		rate_fuse(node, &suggestion.into(), force, answer);
	}
}

/// Puts boards' new slots on them, and rates a holder that follows what's in its slots.
fn apply_boards(nodes: &mut [DiagramNode], boards: Vec<BoardFuses>, answer: &mut Answer<'_>) {
	for board in boards {
		if !answer.in_scope(&board.node_id) {
			continue;
		}
		let Some(node) = nodes.iter_mut().find(|node| node.id == board.node_id) else { continue };
		if let Some(mirror) = &board.mirror_rating {
			rate_fuse(node, &mirror.into(), mirror.force, answer);
		}
		node.data.fuses.clone_from(&board.fuses);
		answer.add_slots(BoardFuses { mirror_rating: None, ..board });
	}
}

/// The row a fuse's rating is kept in.
fn rated_current_index(node: &DiagramNode) -> Option<usize> {
	let rated_current = property_id("RATED_CURRENT");
	node.data.properties.iter().position(|property| property.id == rated_current || property.id == "rating" || property.name.to_lowercase() == "rated current")
}

fn calculation_flag<'a>(property: &'a ComponentProperty, name: &str) -> Option<&'a Value> {
	property.calculation_info.as_ref()?.as_object()?.get(name)
}

/// Whether a rating was typed in, so that sizing leaves it alone unless forced.
fn is_manual_rating(node: &DiagramNode) -> bool {
	let Some(index) = rated_current_index(node) else { return false };
	let property = &node.data.properties[index];
	if calculation_flag(property, "userOverride").and_then(Value::as_bool) == Some(true) {
		return true;
	}
	property.user_edited == Some(true) && calculation_flag(property, "wasAutoSized").and_then(Value::as_bool) != Some(true)
}

/// Whether a rating came from sizing in the first place.
fn is_auto_rated(node: &DiagramNode) -> bool {
	let Some(index) = rated_current_index(node) else { return false };
	calculation_flag(&node.data.properties[index], "wasAutoSized").and_then(Value::as_bool) == Some(true) && !is_manual_rating(node)
}

/// The model to fit: the lowest rating that's enough, in the series of the model fitted now if that has one at this rating.
fn model_for<'a>(library: &'a CatalogueLibrary, required: f64, current_model: Option<&str>) -> Option<&'a CatalogueModel> {
	let lowest = library.models.iter().filter(|model| model.amps >= required).min_by(|a, b| a.amps.total_cmp(&b.amps))?;
	let series = current_model.and_then(|id| library.models.iter().find(|model| model.id == id)).and_then(|model| model.series.as_ref());
	let same_series = series.and_then(|series| library.models.iter().find(|model| model.amps == lowest.amps && model.series.as_ref() == Some(series)));
	Some(same_series.unwrap_or(lowest))
}

/// Rates one fuse, unless it was rated by hand. What a rating means to the part is kept on its rated current row, which is
/// added if it doesn't have one, and the fuse's model follows if its range is in the catalogue.
fn rate_fuse(node: &mut DiagramNode, rating: &FuseRating<'_>, force: bool, answer: &mut Answer<'_>) {
	if is_manual_rating(node) && !force {
		return;
	}
	let current = math_round(rating.based_on_current * 100.0) / 100.0;
	let multiplier = rating.multiplier.filter(|multiplier| *multiplier != 0.0).unwrap_or(1.0);
	let required = larger(rating.suggested_rating, rating.based_on_current * multiplier);

	let mut rated = rating.suggested_rating;
	let mut model_id = None;
	let mut over_capacity = None;
	let library = node.data.component_id.as_ref().and_then(|id| answer.catalogue.get(id)).filter(|library| !library.models.is_empty());
	if let Some(library) = library {
		if let Some(model) = model_for(library, required, node.data.model.as_deref()) {
			rated = model.amps;
			model_id = Some(model.id.clone());
		} else {
			let largest = library.models.iter().fold(0.0, |largest, model| larger(largest, model.amps));
			over_capacity = Some(OverCapacity { title: library.title.clone(), required: required.ceil(), largest });
		}
	}

	let value = format!("{}A", number_to_string(rated));
	let calculation = Value::Object(rating.calculation(current, multiplier));
	let value_cell = Value::String(value.clone());
	match rated_current_index(node) {
		Some(index) => {
			let property = &mut node.data.properties[index];
			property.value = Some(value_cell.clone());
			property.calculation_info = Some(calculation.clone());
		}
		None => node.data.properties.push(ComponentProperty {
			id: property_id("RATED_CURRENT").to_string(),
			name: "Rated Current".to_string(),
			value: Some(value_cell.clone()),
			visible: true,
			is_default: Some(true),
			user_edited: None,
			calculation_info: Some(calculation.clone()),
		}),
	}
	node.data.rating = Some(value_cell);
	if model_id.is_some() {
		node.data.model.clone_from(&model_id);
	} else if over_capacity.is_some() {
		node.data.model = None;
		node.data.model_name = None;
	}
	answer.add_fuse(RatedFuse { fuse_node_id: node.id.clone(), rating: rated, value, calculation_info: calculation, force, model_id, over_capacity });
}

impl FuseRating<'_> {
	/// The working kept with a rating, which `multiplier` and the current are the figures of.
	fn calculation(&self, current: f64, multiplier: f64) -> Map<String, Value> {
		let mut calculation = Map::new();
		calculation.insert("ratedCurrent".to_string(), Value::from(current));
		calculation.insert("calculatedMin".to_string(), Value::from(current * multiplier));
		calculation.insert("source".to_string(), Value::String(format!("{}: {}A", self.based_on_device, number_to_string(current))));
		calculation.insert("wasAutoSized".to_string(), Value::Bool(true));
		if let Some(multiplier) = self.multiplier {
			calculation.insert("multiplier".to_string(), Value::from(multiplier));
		}
		if let Some(label) = self.multiplier_label {
			calculation.insert("multiplierLabel".to_string(), Value::String(label.to_string()));
		}
		if let Some(breakdown) = self.source_breakdown {
			calculation.insert("sourceBreakdown".to_string(), breakdown.iter().map(|line| Value::String(line.clone())).collect());
		}
		if let Some(comparison) = self.comparison {
			calculation.insert("comparison".to_string(), Value::String(comparison.to_string()));
		}
		calculation.insert("userOverride".to_string(), Value::Bool(false));
		if let Some(exceeded) = self.family_cap_exceeded {
			calculation.insert("familyCapExceeded".to_string(), Value::Bool(exceeded));
		}
		if let Some(largest) = self.family_max {
			calculation.insert("familyMax".to_string(), Value::from(largest));
		}
		calculation
	}
}

/// The larger of two figures. A `NaN` is never the larger, unless it's the second and the first is one too.
fn larger(a: f64, b: f64) -> f64 {
	if a.is_nan() || a < b { b } else { a }
}

/// Every wire, sized if it's automatic. A plain ground link is sized in the view that has such links, everything else in the
/// electrical one, and a wire sizing gives no size for stays as it was. The wires are the round's own, not the electrical view's
/// copies, so their open ends aren't named when it has left any links out: see `wire_ends`.
fn size_cables(nodes: &[DiagramNode], wires: &[Wire], electrical: &[Wire], settings: &SizingSettings, buffers: &SizingBuffers) -> Vec<Wire> {
	let evaluator = Evaluator::new(DiagramView { nodes, wires: electrical });
	wires
		.iter()
		.map(|wire| {
			if !should_auto_size_wire(nodes, wire) || wire.is_auto_sized == Some(false) {
				return wire.clone();
			}
			let sized = if is_plain_ground_link(nodes, wire) {
				size_wire_within(wire, DiagramView { nodes, wires }, settings, buffers)
			} else {
				evaluator.evaluate(wire, settings, buffers, &RefCell::new(InProgress::default()), false)
			};
			let mut resized = wire.clone();
			if let Some(size) = sized.sizing.suggested_size {
				resized.wire_size = Some(Value::from(size));
				resized.wire_size_unit = Some(sized.sizing.suggested_unit.to_string());
				resized.is_auto_sized = Some(true);
			}
			resized
		})
		.collect()
}

/// What to tell the caller about a wire, if anything about its size has changed and it still has one.
fn changed_wire(now: &Wire, before: &Wire) -> Option<SizedWire> {
	let size = |wire: &Wire| wire.wire_size.as_ref().and_then(Value::as_f64);
	let same = size(now) == size(before) && now.wire_size_unit == before.wire_size_unit && now.is_auto_sized == before.is_auto_sized;
	if same {
		return None;
	}
	Some(SizedWire { wire_id: now.id.clone(), wire_size: size(now)?, wire_size_unit: now.wire_size_unit.clone()? })
}

impl SettleSizing {
	fn as_sizing_args(&self) -> SizingArgs {
		SizingArgs {
			system_voltage: self.system_voltage,
			temperature_rating: self.temperature_rating,
			allowed_voltage_drop: self.allowed_voltage_drop,
			preferred_unit: self.preferred_unit.clone(),
			installation_standard: self.installation_standard.clone(),
			default_ambient_temp_c: self.default_ambient_temp_c,
			default_grouped_circuits: self.default_grouped_circuits,
			default_installation_method: self.default_installation_method.clone(),
			buffers: self.buffers.clone(),
		}
	}

	/// What the fuse passes want to know. Their voltage comes from the diagram.
	fn as_fuse_args(&self, force: bool) -> FuseArgs {
		FuseArgs { system_voltage: None, installation_standard: self.installation_standard.clone(), buffers: self.buffers.clone(), force, every_position: false }
	}
}
