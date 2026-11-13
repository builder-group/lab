//! Finding things near a wire by walking out from it: a fuse, or the parts of a PV circuit, whichever is nearest.

use std::collections::HashSet;

use crate::capabilities::key_capabilities;
use crate::diagram::{DiagramNode, Wire};
use crate::diagram_cache::{DiagramView, view_cache};
use crate::simulation::protection::{own_rating, panel_rating};
use crate::sizing::netlist::{EndType, Netlist};
use crate::sizing::walk::{Walk, WalkLimits, WalkOptions, WalkStart, walk};
use crate::spec::component_spec;
use crate::vehicle_side::is_sizing_pass_through;

/// The nodes a walk saw, per round: `levels[0]` is its starts. Each round is in node id order.
pub fn nodes_by_depth(netlist: &Netlist<'_>, walked: &Walk<'_>) -> Vec<Vec<usize>> {
	let mut levels: Vec<Vec<usize>> = Vec::new();
	for (&node, &depth) in &walked.depth {
		if levels.len() <= depth {
			levels.resize(depth + 1, Vec::new());
		}
		levels[depth].push(node);
	}
	for level in &mut levels {
		level.sort_by(|&a, &b| netlist.nodes[a].id.as_bytes().cmp(netlist.nodes[b].id.as_bytes()));
	}
	levels
}

/// What's nearest a wire, of the parts that say something about a PV circuit.
#[derive(Clone, Copy, Debug, Default)]
pub struct NearbyPvParts<'a> {
	pub rated_fuse: Option<&'a DiagramNode>,
	pub charge_controller: Option<&'a DiagramNode>,
	pub solar_panel: Option<&'a DiagramNode>,
}

/// A part that protects a PV circuit, or whose id says it's a fuse or a breaker.
pub(crate) fn is_pv_protection(node: &DiagramNode) -> bool {
	let component_id = node.data.component_id.as_deref().unwrap_or("");
	component_spec(component_id).protection.is_some_and(|protection| protection.pv == Some(true)) || component_id.contains("mcb") || component_id.contains("fuse")
}

/// A solar charger of some kind.
pub(crate) fn is_charge_controller_like(node: &DiagramNode) -> bool {
	key_capabilities(node).is_charge_controller || (node.data.category.as_deref() == Some("solar") && node.component_key().contains("mppt"))
}

/// Whichever rated part has the highest rating, then the lowest id.
pub(crate) fn highest_rated(netlist: &Netlist<'_>, rated: impl Iterator<Item = (usize, f64)>) -> Option<(usize, f64)> {
	rated.min_by(|a, b| b.1.total_cmp(&a.1).then_with(|| netlist.nodes[a.0].id.as_bytes().cmp(netlist.nodes[b.0].id.as_bytes())))
}

fn lowest_id(netlist: &Netlist<'_>, nodes: impl Iterator<Item = usize>) -> Option<usize> {
	nodes.min_by(|&a, &b| netlist.nodes[a].id.as_bytes().cmp(netlist.nodes[b].id.as_bytes()))
}

fn highest_rated_fuse(netlist: &Netlist<'_>, nodes: &[usize]) -> Option<usize> {
	let rated = nodes.iter().filter_map(|&node| {
		let data = &netlist.nodes[node];
		if !is_pv_protection(data) {
			return None;
		}
		panel_rating(data).map(|rating| (node, rating))
	});
	highest_rated(netlist, rated).map(|(node, _)| node)
}

/// In the nearest round with a match, the match with the lowest id.
fn lowest_id_in_nearest_level(netlist: &Netlist<'_>, levels: &[Vec<usize>], matches: fn(&DiagramNode) -> bool) -> Option<usize> {
	levels.iter().find_map(|level| lowest_id(netlist, level.iter().copied().filter(|&node| matches(&netlist.nodes[node]))))
}

/// Which wires a search for PV parts follows: PV wires, and DC wires only out of something that just passes current on.
fn follows_pv_wiring(netlist: &Netlist<'_>, node: usize, wire: usize) -> bool {
	let is_pv = |end: &EndType| end.is_either("PV-", "PV+");
	let is_pv_or_dc = |end: &EndType| is_pv(end) || end.is_either("DC-", "DC+");
	let (source, target) = netlist.ends(wire);
	let (Some(source), Some(target)) = (source.and_then(|end| end.end_type), target.and_then(|end| end.end_type)) else { return false };
	if !is_pv_or_dc(&source) || !is_pv_or_dc(&target) {
		return false;
	}
	(is_pv(&source) && is_pv(&target)) || is_sizing_pass_through(&netlist.nodes[node])
}

/// The rated fuse, charge controller and panel nearest a wire. What's on the wire's own ends comes first, and if that
/// includes a rated fuse, nothing else is looked for: the others may then be missing though they're further along.
pub fn nearby_pv_parts<'a>(wire: &Wire, view: DiagramView<'a>) -> NearbyPvParts<'a> {
	const MOST_NODES: usize = 15;
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	let mut starts: Vec<usize> = [&wire.source_node_id, &wire.target_node_id].into_iter().filter_map(|id| netlist.node_position(id)).collect();
	starts.dedup();

	let mut rated_fuse = highest_rated_fuse(netlist, &starts);
	let mut charge_controller = lowest_id(netlist, starts.iter().copied().filter(|&node| is_charge_controller_like(&netlist.nodes[node])));
	let mut solar_panel = lowest_id(netlist, starts.iter().copied().filter(|&node| key_capabilities(&netlist.nodes[node]).is_solar_panel));

	if rated_fuse.is_none()
		&& let Some(position) = netlist.wire_position(&wire.id)
	{
		let blocked = HashSet::from([position]);
		let starts: Vec<WalkStart> = starts.iter().map(|&node| WalkStart { node, port_id: None }).collect();
		let options = WalkOptions { edge_filter: Some(&follows_pv_wiring), only_power: true, ..WalkOptions::default() };
		let walked = walk(netlist, &starts, &options, &blocked, &mut |_| true, WalkLimits { max_nodes: Some(MOST_NODES), check_starts: false });
		let levels = nodes_by_depth(netlist, &walked);
		rated_fuse = levels.iter().find_map(|level| highest_rated_fuse(netlist, level));
		charge_controller = charge_controller.or_else(|| lowest_id_in_nearest_level(netlist, &levels, is_charge_controller_like));
		solar_panel = solar_panel.or_else(|| lowest_id_in_nearest_level(netlist, &levels, |node| key_capabilities(node).is_solar_panel));
	}
	let node_at = |position: Option<usize>| position.map(|position| &view.nodes[position]);
	NearbyPvParts { rated_fuse: node_at(rated_fuse), charge_controller: node_at(charge_controller), solar_panel: node_at(solar_panel) }
}

pub(crate) fn has_dc_positive_end(netlist: &Netlist<'_>, wire: usize) -> bool {
	let (source, target) = netlist.ends(wire);
	[source, target].into_iter().flatten().any(|end| end.end_type.is_some_and(|end_type| end_type.is("DC+")))
}

/// An inline fuse or breaker found along a circuit.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct InlineProtection<'a> {
	pub rating_amps: f64,
	/// The part's label, or "fuse" if it has none.
	pub label: &'a str,
}

pub(crate) fn inline_rating(node: &DiagramNode) -> Option<f64> {
	let is_inline = component_spec(node.data.component_id.as_deref().unwrap_or("")).protection.is_some_and(|protection| protection.inline == Some(true));
	if is_inline { own_rating(node) } else { None }
}

/// The inline protection nearest a wire's far end from `node_id`, along DC+ wiring and going no further than the first
/// protection or battery. Nothing through `node_id` counts, and a wire looped back onto it finds nothing. The limit is one
/// node tighter when `node_id` is in the diagram, which looks like an allowance for it being seen first.
pub fn inline_protection_beyond<'a>(wire: &Wire, node_id: &str, view: DiagramView<'a>) -> Option<InlineProtection<'a>> {
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	let position = netlist.wire_position(&wire.id)?;
	let own_node = netlist.node_position(node_id);
	let far_id = if wire.source_node_id == node_id { &wire.target_node_id } else { &wire.source_node_id };
	let far_node = netlist.node_position(far_id)?;
	if own_node == Some(far_node) {
		return None;
	}
	let mut blocked = HashSet::from([position]);
	if let Some(own_node) = own_node {
		blocked.extend(netlist.wires_at(own_node).iter().copied());
	}
	let options = WalkOptions { wire_filter: Some(has_dc_positive_end), only_power: true, ..WalkOptions::default() };
	let limits = WalkLimits { max_nodes: Some(if own_node.is_some() { 9 } else { 10 }), check_starts: true };
	let mut carry_on = |node: usize| {
		let data = &netlist.nodes[node];
		inline_rating(data).is_none() && !key_capabilities(data).is_battery
	};
	let walked = walk(netlist, &[WalkStart { node: far_node, port_id: None }], &options, &blocked, &mut carry_on, limits);
	let levels = nodes_by_depth(netlist, &walked);
	let (protection, rating_amps) = levels.iter().find_map(|level| highest_rated(netlist, level.iter().filter_map(|&node| inline_rating(&netlist.nodes[node]).map(|rating| (node, rating)))))?;
	let label = view.nodes[protection].data.label.as_deref().filter(|label| !label.is_empty()).unwrap_or("fuse");
	Some(InlineProtection { rating_amps, label })
}
