//! How solar panels are strung together, and what a set of strings adds up to electrically.

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use crate::capabilities::key_capabilities;
use crate::component_checks::data_number;
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::{view_cache, DiagramView, other_end};
use crate::property_registry::concept_number;
use crate::sizing::netlist::{EndType, raw_wire_ends};
use crate::switch_topology::pass_through_path_exists;
use crate::tables::property_registry::property_id;

/// Without a stated Isc, it's taken as this much above Imp.
pub const ISC_OVER_IMP: f64 = 1.06;

/// The panels wired in series as one string.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SolarString {
	pub panel_ids: Vec<String>,
}

/// A set of panels divided into strings.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StringConfiguration {
	pub strings: Vec<SolarString>,
	pub max_panels_per_string: usize,
	pub parallel_string_count: usize,
	pub total_panels: usize,
	pub is_pure_parallel: bool,
	pub is_pure_series: bool,
}

impl StringConfiguration {
	fn of_strings(strings: Vec<SolarString>, total_panels: usize) -> StringConfiguration {
		let max_panels_per_string = strings.iter().map(|string| string.panel_ids.len()).max().unwrap_or(0);
		let parallel_string_count = strings.len();
		StringConfiguration {
			strings,
			max_panels_per_string,
			parallel_string_count,
			total_panels,
			is_pure_parallel: max_panels_per_string == 1 && parallel_string_count > 1,
			is_pure_series: parallel_string_count == 1,
		}
	}
}

/// What a set of strings gives, for one string and for the array. Figures no panel states are `None`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StringElectricalSummary {
	pub string_voc: Option<f64>,
	pub total_isc: Option<f64>,
	pub total_imp: Option<f64>,
	pub total_wattage: f64,
	pub single_string_isc: Option<f64>,
	pub single_string_imp: Option<f64>,
	pub config_description: String,
}

fn panel_reading(node: &DiagramNode, concept: &str, data_key: &str) -> Option<f64> {
	if !key_capabilities(node).is_solar_panel {
		return None;
	}
	let is_positive = |value: &f64| *value > 0.0;
	concept_number(&node.data.properties, concept, true, None).filter(is_positive).or_else(|| data_number(&node.data, data_key).filter(is_positive))
}

pub fn panel_voc(node: &DiagramNode) -> Option<f64> {
	panel_reading(node, "PANEL_VOC", "voc")
}

pub fn panel_vmp(node: &DiagramNode) -> Option<f64> {
	panel_reading(node, "PANEL_VMP", "vmp")
}

pub fn panel_isc(node: &DiagramNode) -> Option<f64> {
	panel_reading(node, "PANEL_ISC", "isc")
}

pub fn panel_imp(node: &DiagramNode) -> Option<f64> {
	panel_reading(node, "PANEL_IMP", "imp")
}

pub fn panel_rated_power(node: &DiagramNode) -> Option<f64> {
	if !key_capabilities(node).is_solar_panel {
		return None;
	}
	let is_positive = |value: &f64| *value > 0.0;
	concept_number(&node.data.properties, "PANEL_RATED_POWER", true, None)
		.filter(is_positive)
		.or_else(|| data_number(&node.data, property_id("RATED_POWER")).filter(is_positive))
		.or_else(|| data_number(&node.data, "wattage").filter(is_positive))
}

/// A panel's Vmp if it doesn't say: from its Voc, or failing that the usual voltage for a panel of its power.
pub fn estimated_vmp(node: &DiagramNode) -> Option<f64> {
	if let Some(voc) = panel_voc(node) {
		return Some(voc * 0.82);
	}
	Some(match panel_rated_power(node)? {
		watts if watts <= 200.0 => 18.5,
		watts if watts <= 330.0 => 31.0,
		watts if watts <= 500.0 => 34.0,
		_ => 42.0,
	})
}

/// A panel's Imp if it doesn't say: its power over its estimated Vmp.
pub fn estimated_imp(node: &DiagramNode) -> Option<f64> {
	let watts = panel_rated_power(node)?;
	let vmp = estimated_vmp(node).filter(|vmp| *vmp > 0.0)?;
	Some(watts / vmp)
}

/// The largest of the readings, if any panel has one.
pub fn largest(panels: &[&DiagramNode], reading: fn(&DiagramNode) -> Option<f64>) -> Option<f64> {
	panels.iter().filter_map(|panel| reading(panel)).reduce(f64::max)
}

/// Divides panels into strings: a wire from one panel's positive to another's negative puts them in the same string.
pub fn detect_string_configuration(panel_ids: &[String], view: DiagramView<'_>) -> StringConfiguration {
	if panel_ids.len() < 2 {
		let strings = panel_ids.iter().map(|id| SolarString { panel_ids: vec![id.clone()] }).collect();
		return StringConfiguration::of_strings(strings, panel_ids.len());
	}
	let neighbours = series_neighbours(panel_ids, view);

	let mut seen: Vec<&str> = Vec::new();
	let mut strings = Vec::new();
	for start in 0..panel_ids.len() {
		if seen.contains(&panel_ids[start].as_str()) {
			continue;
		}
		let mut members = Vec::new();
		let mut queue = VecDeque::from([start]);
		while let Some(at) = queue.pop_front() {
			let id = panel_ids[at].as_str();
			if seen.contains(&id) {
				continue;
			}
			seen.push(id);
			members.push(id.to_string());
			queue.extend(neighbours[at].iter().filter(|next| !seen.contains(&panel_ids[**next].as_str())));
		}
		strings.push(SolarString { panel_ids: members });
	}
	StringConfiguration::of_strings(strings, panel_ids.len())
}

/// Each panel's series neighbours, by index into `panel_ids`.
fn series_neighbours(panel_ids: &[String], view: DiagramView<'_>) -> Vec<Vec<usize>> {
	let mut neighbours = vec![Vec::new(); panel_ids.len()];
	let index_of = |id: &str| panel_ids.iter().position(|panel_id| panel_id == id);
	for wire in view.wires {
		let (Some(source), Some(target)) = (index_of(&wire.source_node_id), index_of(&wire.target_node_id)) else { continue };
		if wire.source_node_id == wire.target_node_id {
			continue;
		}
		let (Some(source_end), Some(target_end)) = raw_wire_ends(view.nodes, wire) else { continue };
		let positive = |end: &EndType| end.is_either("PV+", "DC+");
		let negative = |end: &EndType| end.is_either("PV-", "DC-");
		if (positive(&source_end) && negative(&target_end)) || (negative(&source_end) && positive(&target_end)) {
			push_new(&mut neighbours[source], target);
			push_new(&mut neighbours[target], source);
		}
	}
	neighbours
}

fn push_new(list: &mut Vec<usize>, value: usize) {
	if !list.contains(&value) {
		list.push(value);
	}
}

/// The strings a wire belongs to. Those both its ends touch, or failing that those either end touches, or failing that
/// all of them. `None` if there are no strings.
pub fn strings_on_wire(wire: &Wire, panel_ids: &[String], view: DiagramView<'_>) -> Option<StringConfiguration> {
	let all = detect_string_configuration(panel_ids, view);
	if all.total_panels == 0 || all.strings.is_empty() {
		return None;
	}
	let at_source = strings_at_end(&all, &wire.source_node_id, &wire.source_port_id, view);
	let at_target = strings_at_end(&all, &wire.target_node_id, &wire.target_port_id, view);

	let mut chosen = Vec::new();
	for index in at_source.iter().filter(|index| at_target.contains(index)) {
		push_new(&mut chosen, *index);
	}
	if chosen.is_empty() {
		for index in at_source.iter().chain(&at_target) {
			push_new(&mut chosen, *index);
		}
	}
	if chosen.is_empty() {
		return Some(all);
	}
	let strings: Vec<SolarString> = chosen.iter().map(|index| all.strings[*index].clone()).collect();
	let total_panels = strings.iter().map(|string| string.panel_ids.len()).sum();
	Some(StringConfiguration::of_strings(strings, total_panels))
}

/// The strings at one end of a wire: its node's own, or else those reached by wires on that node that this port connects
/// through to.
fn strings_at_end(config: &StringConfiguration, node_id: &str, port_id: &str, view: DiagramView<'_>) -> Vec<usize> {
	let string_of = |id: &str| config.strings.iter().position(|string| string.panel_ids.iter().any(|panel| panel == id));
	if let Some(own) = string_of(node_id) {
		return vec![own];
	}
	let node = view_cache::first_node(view.nodes, node_id);
	let mut found = Vec::new();
	for wire in view.wires {
		let Some(far) = other_end(wire, node_id) else { continue };
		if node.is_some_and(|node| !pass_through_path_exists(node, port_id, far.own_port_id)) {
			continue;
		}
		if let Some(index) = string_of(far.node_id) {
			push_new(&mut found, index);
		}
	}
	found
}

/// Adds up a configuration from its panels. Panels not in the diagram are skipped, and the largest figure among the rest
/// stands for all of them.
pub fn string_electrical_summary(config: &StringConfiguration, nodes: &[DiagramNode]) -> StringElectricalSummary {
	let panels: Vec<&DiagramNode> = config.strings.iter().flat_map(|string| &string.panel_ids).filter_map(|id| view_cache::first_node(nodes, id)).collect();

	let voc = largest(&panels, panel_voc);
	let stated_imp = largest(&panels, panel_imp);
	let imp_from_power = largest(&panels, panel_rated_power).zip(largest(&panels, panel_vmp)).map(|(watts, vmp)| watts / vmp);
	let estimated = largest(&panels, estimated_imp);

	let single_string_isc = largest(&panels, panel_isc).or(stated_imp.map(|imp| imp * ISC_OVER_IMP)).or(imp_from_power.map(|imp| imp * ISC_OVER_IMP)).or(estimated.map(|imp| imp * ISC_OVER_IMP));
	let single_string_imp = stated_imp.or(imp_from_power).or(estimated);
	let total_wattage = panels.iter().filter_map(|panel| panel_rated_power(panel)).fold(-0.0_f64, |sum, watts| sum + watts);

	let parallel = config.parallel_string_count as f64;
	let config_description = if config.is_pure_series {
		format!("{} panels in series", config.total_panels)
	} else if config.is_pure_parallel {
		format!("{} panels in parallel", config.total_panels)
	} else {
		format!("{} strings × {} panels in series", config.parallel_string_count, config.max_panels_per_string)
	};
	StringElectricalSummary {
		string_voc: voc.map(|voc| voc * config.max_panels_per_string as f64),
		total_isc: single_string_isc.map(|isc| isc * parallel),
		total_imp: single_string_imp.map(|imp| imp * parallel),
		total_wattage,
		single_string_isc,
		single_string_imp,
		config_description,
	}
}
