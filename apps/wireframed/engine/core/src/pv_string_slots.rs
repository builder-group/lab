//! Fuses for the solar strings wired to a combiner's positions, and which fuse family a slot takes.

use std::collections::{BTreeSet, HashSet, VecDeque};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::auto_distributor_fuses::is_user_override;
use crate::capabilities::key_capabilities;
use crate::diagram::{DiagramNode, DistributorFuse, Port, PortRole, Wire};
use crate::diagram_cache::{DiagramView, other_end, port_in};
use crate::fuse_ladders::{ladder_for_family, rating_at_or_above};
use crate::jsinterop::{number_to_string, to_fixed};
use crate::sizing::netlist::{end_type, wires_at_node, wires_touching};
use crate::solar_strings::{ISC_OVER_IMP, estimated_imp, largest, panel_imp, panel_isc, panel_rated_power, panel_vmp, strings_on_wire};
use crate::spec::{self, component_spec, model_spec};
use crate::tables::component_spec::FuseFamily;
use crate::wire_sizing::BufferArgs;

/// A string's fuse is sized at 1.25 × 1.25 times its short-circuit current.
const STRING_FUSE_MULTIPLIER: f64 = 1.5625;
const STRING_FUSE_MULTIPLIER_LABEL: &str = "1.25 × 1.25 = 1.5625 (PV string OCPD, NEC 690.9(B) / IEC §712.433)";
/// How many nodes to walk from a slot before giving up on finding what's wired to it.
const MAX_SLOT_WALK: usize = 200;

/// Options to the exports that size fuses for a node. Not all of them read every field.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FuseArgs {
	pub system_voltage: Option<f64>,
	pub installation_standard: Option<String>,
	pub buffers: Option<BufferArgs>,
	pub force: bool,
	pub every_position: bool,
}

/// How a string fuse's rating was arrived at, as kept on the fuse.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StringFuseCalculation<'a> {
	rated_current: f64,
	calculated_min: f64,
	source: String,
	was_auto_sized: bool,
	multiplier: f64,
	multiplier_label: &'a str,
	#[serde(skip_serializing_if = "Option::is_none")]
	family_cap_exceeded: Option<bool>,
	#[serde(skip_serializing_if = "Option::is_none")]
	family_max: Option<f64>,
}

/// A combiner's string inputs: its PV+ ports by the position in their ordinal, lowest first, one port per position.
pub fn pv_positions(node: &DiagramNode) -> Vec<(u32, &Port)> {
	let mut positions: Vec<(u32, &Port)> = node
		.ports
		.iter()
		.filter(|port| port.custom.is_none() && port.port_type.as_deref() == Some("PV+"))
		.filter_map(|port| {
			let ordinal = port.ordinal.filter(|ordinal| ordinal.is_finite() && *ordinal >= 1.0)?;
			Some((ordinal.round() as u32, port))
		})
		.collect();
	positions.sort_by_key(|(position, _)| *position);
	positions.dedup_by_key(|(position, _)| *position);
	positions
}

/// The position a fuse says it's at: a number from 1 up, rounded.
pub(crate) fn fuse_position(fuse: &DistributorFuse) -> Option<u32> {
	let position = fuse.extra.get("position").and_then(Value::as_f64)?;
	(position >= 1.0 && position.is_finite()).then(|| position.round() as u32)
}

/// What the holder comes fitted with, for a position with no string to size for.
fn fitted_rating(node: &DiagramNode) -> Option<f64> {
	let component_id = node.data.component_id.as_deref();
	let for_model = component_id.zip(node.data.model.as_deref()).and_then(|(id, model)| model_spec(id, model)).and_then(|spec| spec.fitted_slot_a);
	for_model.or_else(|| component_spec(component_id.unwrap_or("")).distributor.and_then(|distributor| distributor.empty_slot_a))
}

/// A wire on this port of this node.
fn is_on_port(wire: &Wire, node_id: &str, port_id: &str) -> bool {
	(wire.source_node_id == node_id && wire.source_port_id == port_id) || (wire.target_node_id == node_id && wire.target_port_id == port_id)
}

/// The panels behind a port: everything wired to it, onward through anything but a charger, battery, busbar or inverter.
fn panels_behind_port<'a>(node: &DiagramNode, port: &Port, view: DiagramView<'a>) -> Vec<&'a DiagramNode> {
	let mut seen: HashSet<&str> = HashSet::new();
	let mut queue: VecDeque<&str> = VecDeque::new();
	for wire in view.wires.iter().filter(|wire| is_on_port(wire, &node.id, &port.id)) {
		let far = other_end(wire, &node.id).expect("the wire is on this node").node_id;
		if seen.insert(far) {
			queue.push_back(far);
		}
	}
	let mut panels = Vec::new();
	while let Some(id) = queue.pop_front() {
		let Some(at) = view.nodes.iter().find(|candidate| candidate.id == id) else { continue };
		if at.id == node.id || stops_panel_search(at) {
			continue;
		}
		if key_capabilities(at).is_solar_panel {
			panels.push(at);
		}
		for wire in wires_touching(view.wires, id) {
			let far = other_end(wire, id).expect("the wire is on this node").node_id;
			if seen.insert(far) {
				queue.push_back(far);
			}
		}
	}
	panels
}

fn stops_panel_search(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	let category = node.data.category.as_deref();
	capabilities.is_charge_controller
		|| (category == Some("solar") && node.component_key().contains("mppt"))
		|| capabilities.is_battery
		|| capabilities.is_busbar
		|| capabilities.is_inverter
		|| category == Some("inverters")
		|| capabilities.is_inverter_charger
}

/// The current a string fuse has to carry: the array's Isc, and a description of where the figure came from.
///
/// When its wires find no strings, which only a fuse found by path rather than through its wires can see, the layout is
/// guessed by following each panel's positive: panels that end up at the same place are in parallel, otherwise in series.
pub(crate) fn array_current(panels: &[&DiagramNode], wires: &[&Wire], view: DiagramView<'_>) -> Option<(f64, String)> {
	let panel_ids: Vec<String> = panels.iter().map(|panel| panel.id.clone()).collect();

	let mut distinct_strings = BTreeSet::new();
	let mut longest = 0;
	for wire in wires {
		let Some(config) = strings_on_wire(wire, &panel_ids, view) else { continue };
		if config.total_panels == 0 {
			continue;
		}
		for string in &config.strings {
			let mut members = string.panel_ids.clone();
			members.sort();
			distinct_strings.insert(members.join("|"));
			longest = longest.max(string.panel_ids.len());
		}
	}
	let (in_series, in_parallel) = if distinct_strings.is_empty() { layout_from_panel_positives(panels, view) } else { (longest, distinct_strings.len()) };

	let watts = largest(panels, panel_rated_power);
	let (single_string, label) = if let Some(isc) = largest(panels, panel_isc) {
		(isc, "Isc")
	} else if let Some(imp) = largest(panels, panel_imp) {
		(imp * ISC_OVER_IMP, "est. Isc from Imp")
	} else if let Some(vmp) = watts.and(largest(panels, panel_vmp)) {
		(watts? / vmp * ISC_OVER_IMP, "est. Isc from W/Vmp")
	} else if watts.is_some() {
		(largest(panels, estimated_imp)? * ISC_OVER_IMP, "est. Isc from W/est-Vmp")
	} else {
		return None;
	};
	if single_string <= 0.0 {
		return None;
	}
	let total = single_string * in_parallel as f64;

	let panel_count = in_series * in_parallel;
	let layout = match (in_parallel > 1, in_series > 1) {
		(true, true) => format!(" ({panel_count} panels — {in_parallel} strings × {in_series} in series)"),
		(true, false) => format!(" ({panel_count}× parallel)"),
		(false, true) => format!(" ({panel_count}× series)"),
		(false, false) => String::new(),
	};
	Some((total, format!("Solar array {label} {}A{layout}", to_fixed(total, 1))))
}

/// Panels in series and strings in parallel, going by where each panel's positive leads.
fn layout_from_panel_positives(panels: &[&DiagramNode], view: DiagramView<'_>) -> (usize, usize) {
	if panels.len() < 2 {
		return (panels.len(), 1);
	}
	let destinations: Vec<String> = panels.iter().filter_map(|panel| where_positive_leads(panel, view)).collect();
	let shared = destinations.iter().enumerate().any(|(at, destination)| destinations.iter().position(|other| other == destination) != Some(at));
	if shared { (1, panels.len()) } else { (panels.len(), 1) }
}

/// The first thing that isn't a panel on the way out of a panel's positive, unless it comes back round or goes in at a negative.
fn where_positive_leads(panel: &DiagramNode, view: DiagramView<'_>) -> Option<String> {
	const MOST_STEPS: usize = 10;
	if !panel.ports.iter().any(|port| port.custom.is_none() && port.port_type.as_deref() == Some("PV+")) {
		return None;
	}
	let mut seen: HashSet<&str> = HashSet::from([panel.id.as_str()]);
	let mut at: &DiagramNode = panel;
	for _ in 0..MOST_STEPS {
		let wire = view.wires.iter().find(|wire| {
			let own = if wire.source_node_id == at.id {
				&wire.source_port_id
			} else if wire.target_node_id == at.id {
				&wire.target_port_id
			} else {
				return false;
			};
			end_type(std::slice::from_ref(at), &at.id, own).is_some_and(|end| end.is_either("PV+", "DC+"))
		})?;
		let far_id = if wire.source_node_id == at.id { &wire.target_node_id } else { &wire.source_node_id };
		if !seen.insert(far_id) {
			return None;
		}
		let far = view.nodes.iter().find(|node| &node.id == far_id)?;
		if !key_capabilities(far).is_solar_panel {
			return Some(far.id.clone());
		}
		let far_port = if wire.source_node_id == far.id { &wire.source_port_id } else { &wire.target_port_id };
		if end_type(std::slice::from_ref(far), &far.id, far_port).is_some_and(|end| end.is_either("PV-", "DC-")) {
			return None;
		}
		at = far;
	}
	None
}

/// A sized string fuse, before it's given a position.
struct SizedFuse {
	amp: String,
	calculation: Value,
	connected_node_id: Option<String>,
}

fn size_string_fuse(node: &DiagramNode, port: &Port, view: DiagramView<'_>, standard: Option<&str>) -> Option<SizedFuse> {
	let panels = panels_behind_port(node, port, view);
	let first_panel = panels.first()?;
	let wires: Vec<&Wire> = view.wires.iter().filter(|wire| is_on_port(wire, &node.id, &port.id)).collect();
	let (rated_current, source) = array_current(&panels, &wires, view)?;
	let calculated_min = rated_current * STRING_FUSE_MULTIPLIER;

	let family = spec::fuse_family(node.data.component_id.as_deref().unwrap_or(""), node.data.model.as_deref()).or(component_spec(node.component_key()).family);
	let ladder = ladder_for_family(family.map_or("", FuseFamily::name), standard);
	let pick = rating_at_or_above(calculated_min, ladder);
	let calculation = StringFuseCalculation {
		rated_current,
		calculated_min,
		source,
		was_auto_sized: true,
		multiplier: STRING_FUSE_MULTIPLIER,
		multiplier_label: STRING_FUSE_MULTIPLIER_LABEL,
		family_cap_exceeded: pick.above_top.then_some(true),
		family_max: if pick.above_top { ladder.last().copied() } else { None },
	};
	Some(SizedFuse {
		amp: format!("{}A", number_to_string(pick.rating)),
		calculation: serde_json::to_value(&calculation).expect("a struct of scalars serializes"),
		connected_node_id: Some(first_panel.id.clone()),
	})
}

/// One fuse per string input of a combiner. A position the user has set keeps its rating unless `force` is on. Without
/// `every_position`, a node with fuses already only gets the positions it has. Fuses at no position stay, after the rest.
pub fn build_pv_string_fuses(node: &DiagramNode, view: DiagramView<'_>, args: &FuseArgs) -> Vec<DistributorFuse> {
	let existing_fuses = &node.data.fuses;
	let standard = args.installation_standard.as_deref();
	let fill_all = args.every_position || existing_fuses.is_empty();

	let mut fuses = Vec::new();
	for (position, port) in pv_positions(node) {
		let existing = existing_fuses.iter().find(|fuse| fuse_position(fuse) == Some(position));
		if !fill_all && existing.is_none() {
			continue;
		}
		let sized = size_string_fuse(node, port, view, standard);
		let connected_node_id = sized.as_ref().and_then(|sized| sized.connected_node_id.clone());

		let kept = existing.filter(|fuse| !args.force && is_user_override(fuse.calculation_info.as_ref()));
		let mut fuse = match (kept, sized) {
			(Some(kept), _) => kept.clone(),
			(None, Some(sized)) => DistributorFuse { amp: Some(sized.amp), calculation_info: Some(sized.calculation), ..DistributorFuse::default() },
			(None, None) => DistributorFuse { amp: Some(fitted_rating(node).map_or(String::new(), |rating| format!("{}A", number_to_string(rating)))), ..DistributorFuse::default() },
		};
		fuse.label = Some(format!("String {position}"));
		fuse.connected_node_id = connected_node_id;
		fuse.extra.insert("position".to_string(), Value::from(position));
		if let Some(slot_id) = existing.and_then(|fuse| fuse.extra.get("slotId")) {
			fuse.extra.insert("slotId".to_string(), slot_id.clone());
		}
		fuses.push(fuse);
	}
	fuses.extend(existing_fuses.iter().filter(|fuse| fuse_position(fuse).is_none()).cloned());
	fuses
}

/// The family of the slot a port feeds, if the port is a slot's output and the slot has a family of its own.
fn way_value_of_port<T: Copy>(node: &DiagramNode, port_id: &str, ways: &[(u32, T)]) -> Option<T> {
	let port = node.port(port_id)?;
	if port.role != Some(PortRole::Out) {
		return None;
	}
	let way = port.ordinal?.round() as u32;
	ways.iter().find(|(number, _)| *number == way).map(|(_, value)| *value)
}

/// What's listed for the first way that reaches any of `connected` through ports of its own type.
pub(crate) fn way_value_reaching<T: Copy>(node: &DiagramNode, connected: &[String], ways: &[(u32, T)], view: DiagramView<'_>) -> Option<T> {
	for wire in wires_at_node(view.wires, &node.id) {
		let far = other_end(wire, &node.id).expect("the wire is on this node");
		let Some(value) = way_value_of_port(node, far.own_port_id, ways) else { continue };
		let port_type = node.port(far.own_port_id).and_then(|port| port.port_type.as_deref());
		let same_type = |wire: &Wire| {
			let Some(port_type) = port_type else { return false };
			let is_this_type = |node_id: &str, port_id: &str| port_in(view.nodes, node_id, port_id).is_some_and(|port| port.port_type.as_deref() == Some(port_type));
			is_this_type(&wire.source_node_id, &wire.source_port_id) && is_this_type(&wire.target_node_id, &wire.target_port_id)
		};

		let mut visited: HashSet<&str> = HashSet::from([node.id.as_str()]);
		let mut queue = VecDeque::from([far.node_id]);
		while let Some(at) = queue.pop_front() {
			if !visited.insert(at) {
				continue;
			}
			if connected.iter().any(|id| id == at) {
				return Some(value);
			}
			if visited.len() > MAX_SLOT_WALK {
				break;
			}
			for next in wires_at_node(view.wires, at).into_iter().filter(|wire| same_type(wire)) {
				queue.push_back(other_end(next, at).expect("the wire is on this node").node_id);
			}
		}
	}
	None
}

/// The fuse family a slot takes: the way that reaches what's connected, or else the way asked for or the first way, or
/// else the model's, or else the component's.
pub fn slot_fuse_family(node: &DiagramNode, connected: &[String], way: Option<u32>, view: DiagramView<'_>) -> Option<&'static str> {
	let way_families = component_spec(node.component_key()).distributor.map_or(&[][..], |distributor| distributor.way_families);
	if !way_families.is_empty()
		&& let Some(family) = way_value_reaching(node, connected, way_families, view)
	{
		return Some(family.name());
	}
	let asked_for = way.and_then(|way| way_families.iter().find(|(number, _)| *number == way));
	if let Some((_, family)) = asked_for.or(way_families.first()) {
		return Some(family.name());
	}
	let for_model = node.data.component_id.as_deref().zip(node.data.model.as_deref()).and_then(|(id, model)| model_spec(id, model)).and_then(|spec| spec.slot_family);
	for_model.or(component_spec(node.component_key()).family).map(FuseFamily::name)
}
