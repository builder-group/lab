//! A wire on the PV side of a charge controller, and a wire from an inline fuse to the one load it serves.

use std::collections::BTreeSet;

use crate::capabilities::key_capabilities;
use crate::diagram::{DiagramNode, Wire};
use crate::jsinterop::{number_to_string, to_fixed};
use crate::simulation::protection::panel_rating;
use crate::sizing::design_current::{DesignCurrent, DesignInputs, current_of_other, far_node_id, find_node, joins_opposite_poles, node_label};
use crate::simulation::protection::device_rating;
use crate::sizing::netlist::{find_pv_path_avoiding, inline_fuse_and_load, wire_ends};
use crate::sizing::trace::{is_charge_controller_like, is_pv_protection, nearby_pv_parts};
use crate::solar_strings::{StringConfiguration, detect_string_configuration, estimated_vmp, panel_imp, panel_isc, panel_rated_power, panel_vmp, strings_on_wire};
use crate::wire_sizing::cable::CurrentSource;
use crate::wire_sizing::pv_strings::{configuration_note, pv_wire_design_current};

/// NEC 690.8: 1.25 for irradiance, and 1.25 again for continuous duty.
const NEC_690_8_FACTOR: f64 = 1.5625;
const BREAKER_MARGIN: f64 = 1.025;
const IMP_TO_ISC: f64 = 1.1;

fn source_of_rating(fuse_rating: Option<f64>) -> CurrentSource {
	if fuse_rating.is_some() { CurrentSource::FuseRating } else { CurrentSource::DeviceRating }
}

/// The DC+ or PV+ wire a PV- wire runs beside: one between the same two nodes, or one at a fuse or breaker on its way, preferring
/// one that doesn't go straight to a controller.
fn positive_partner<'a>(wire: &Wire, inputs: &DesignInputs<'_, 'a>) -> Option<&'a Wire> {
	let view = inputs.view;
	let has_pv_positive = |other: &Wire| {
		let (source, target) = wire_ends(inputs.netlist.nodes, other);
		source.is_some_and(|end| end.is("PV+")) || target.is_some_and(|end| end.is("PV+"))
	};
	let is_candidate = |other: &&'a Wire| other.id != wire.id && !joins_opposite_poles(other, inputs) && has_pv_positive(other);
	let joins_same_nodes = |other: &&'a Wire| (other.source_node_id == wire.source_node_id && other.target_node_id == wire.target_node_id) || (other.source_node_id == wire.target_node_id && other.target_node_id == wire.source_node_id);
	if let Some(partner) = view.wires.iter().filter(is_candidate).find(joins_same_nodes) {
		return Some(partner);
	}
	for end_id in [&wire.source_node_id, &wire.target_node_id] {
		let Some(node) = find_node(view, end_id).filter(|node| is_pv_protection(node)) else { continue };
		let at_node: Vec<&'a Wire> = view.wires.iter().filter(is_candidate).filter(|other| other.source_node_id == node.id || other.target_node_id == node.id).collect();
		let chosen = at_node.iter().find(|other| !find_node(view, far_node_id(other, &node.id)).is_some_and(is_charge_controller_like)).or(at_node.first());
		if let Some(chosen) = chosen {
			return Some(chosen);
		}
	}
	None
}

/// A PV- wire takes what its PV+ partner carries.
fn matches_positive_partner<'a>(wire: &Wire, inputs: &DesignInputs<'_, 'a>) -> Option<DesignCurrent> {
	let has_pv_negative = {
		let (source, target) = wire_ends(inputs.netlist.nodes, wire);
		source.is_some_and(|end| end.is("PV-")) || target.is_some_and(|end| end.is("PV-"))
	};
	if !has_pv_negative || joins_opposite_poles(wire, inputs) {
		return None;
	}
	let partner = positive_partner(wire, inputs)?;
	let found = current_of_other(wire, partner, inputs)?;
	let current_a = found.current_a?;
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: found.fuse_rating, detail: format!("PV- matches PV+ partner: {}A", number_to_string(current_a)), source: source_of_rating(found.fuse_rating) })
}

/// How the panels that lead to a wire without going through a controller are laid out, and what they come to together: how much,
/// and how that's put.
fn array_current(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<(f64, String)> {
	let view = inputs.view;
	let controllers: BTreeSet<String> = view.nodes.iter().filter(|node| is_charge_controller_like(node)).map(|node| node.id.clone()).collect();
	let leads_to_wire = |panel: &DiagramNode| [&wire.source_node_id, &wire.target_node_id].into_iter().any(|end| find_pv_path_avoiding(&panel.id, end, view, Some(&controllers)).is_some());
	let panels: Vec<&DiagramNode> = view.nodes.iter().filter(|node| key_capabilities(node).is_solar_panel && leads_to_wire(node)).collect();
	if panels.is_empty() {
		return None;
	}
	let ids: Vec<String> = panels.iter().map(|panel| panel.id.clone()).collect();
	let config: StringConfiguration = strings_on_wire(wire, &ids, view).unwrap_or_else(|| detect_string_configuration(&ids, view));
	let most_of = |reading: fn(&DiagramNode) -> Option<f64>| -> Option<f64> {
		let readings: Vec<f64> = panels.iter().filter_map(|panel| reading(panel)).collect();
		(!readings.is_empty()).then(|| readings.into_iter().fold(f64::NEG_INFINITY, f64::max))
	};
	let (per_string, kind) = if let Some(isc) = most_of(panel_isc) {
		(isc, "Isc")
	} else if let Some(imp) = most_of(panel_imp) {
		(imp * IMP_TO_ISC, "estimated Isc from Imp")
	} else if let (Some(power), Some(vmp)) = (most_of(panel_rated_power), most_of(panel_vmp)) {
		if !(vmp > 0.0) {
			return None;
		}
		(power / vmp * IMP_TO_ISC, "estimated Isc from W/Vmp")
	} else {
		let per_vmp = |panel: &DiagramNode| -> Option<f64> {
			let power = panel_rated_power(panel).filter(|power| *power != 0.0)?;
			Some(power / estimated_vmp(panel).filter(|vmp| *vmp > 0.0)?)
		};
		let readings: Vec<f64> = panels.iter().filter_map(|panel| per_vmp(panel)).collect();
		if readings.is_empty() || most_of(panel_rated_power).is_none() {
			return None;
		}
		(readings.into_iter().fold(f64::NEG_INFINITY, f64::max) * IMP_TO_ISC, "estimated Isc from W/est-Vmp")
	};
	if !(per_string > 0.0) {
		return None;
	}
	let amps = per_string * config.parallel_string_count as f64;
	let layout = if config.is_pure_series {
		format!("{} series", config.total_panels)
	} else if config.is_pure_parallel {
		format!("{} parallel", config.total_panels)
	} else {
		format!("{} strings × {} in series", config.parallel_string_count, config.max_panels_per_string)
	};
	Some((amps, format!("Solar array {kind} {}A ({layout})", to_fixed(amps, 1))))
}

fn with_note(note: &Option<String>, text: String) -> String {
	match note {
		Some(note) => format!("{note}\n{text}"),
		None => text,
	}
}

/// A wire on the PV side.
pub(super) fn pv_wire(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let view = inputs.view;
	if let Some(found) = matches_positive_partner(wire, inputs) {
		return Some(found);
	}
	let nearby = nearby_pv_parts(wire, view);
	let panel_ids: Vec<String> = view.nodes.iter().filter(|node| key_capabilities(node).is_solar_panel).map(|node| node.id.clone()).collect();
	let note = if panel_ids.is_empty() {
		None
	} else {
		strings_on_wire(wire, &panel_ids, view).and_then(|config| configuration_note(&config.strings.iter().map(|string| string.panel_ids.len()).collect::<Vec<usize>>()))
	};
	if let Some(found) = pv_wire_design_current(wire, view) {
		return Some(DesignCurrent { current_a: Some(found.design_current), fuse_rating: found.fuse_rating, detail: found.note, source: source_of_rating(found.fuse_rating) });
	}
	if let Some(rating) = nearby.rated_fuse.and_then(panel_rating) {
		let current_a = (rating * BREAKER_MARGIN).ceil();
		let detail = format!("PV wire: {}A breaker × {} = {}A", number_to_string(rating), number_to_string(BREAKER_MARGIN), number_to_string(current_a));
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: Some(rating), detail: with_note(&note, detail), source: CurrentSource::FuseRating });
	}
	if let Some((amps, label)) = array_current(wire, inputs) {
		let current_a = (amps * NEC_690_8_FACTOR).ceil();
		let detail = format!("PV wire: {label} × {} (NEC 690.8) = {}A", number_to_string(NEC_690_8_FACTOR), number_to_string(current_a));
		return Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail: with_note(&note, detail), source: CurrentSource::DeviceRating });
	}
	let controller = nearby.charge_controller?;
	let rated = inputs.figures_current(controller)?;
	let continuous = inputs.buffers.continuous;
	let current_a = (rated * continuous).ceil();
	let detail = format!("PV wire: {}A controller × {} = {}A", number_to_string(rated), number_to_string(continuous), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: None, detail: with_note(&note, detail), source: CurrentSource::DeviceRating })
}

/// A wire from an inline fuse to the one load it serves: sized to the fuse.
pub(super) fn branch_fuse(wire: &Wire, inputs: &DesignInputs<'_, '_>) -> Option<DesignCurrent> {
	let (fuse, load) = inline_fuse_and_load(wire, inputs.view.nodes)?;
	let rating = device_rating(fuse, &load.id)?;
	let current_a = (rating * BREAKER_MARGIN).ceil();
	let detail = format!("Branch fuse for {}: {}A {} × {} = {}A", node_label(load, "device"), number_to_string(rating), node_label(fuse, "fuse"), number_to_string(BREAKER_MARGIN), number_to_string(current_a));
	Some(DesignCurrent { current_a: Some(current_a), fuse_rating: Some(rating), detail, source: CurrentSource::FuseRating })
}
