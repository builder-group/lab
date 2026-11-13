//! What kind of wire this is, going by its ends, the `Netlist`, and what's worked out on top of it.

use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};

use crate::capabilities::{key_capabilities, node_capabilities};
use crate::diagram::{DiagramNode, Port, PortRole, Wire};
use crate::diagram_cache::view_cache::{self, position_in};
use crate::diagram_cache::{DiagramView, declared_conductor, declared_conductor_between, other_end, port_in};
use crate::memo::FxHashMap;
use crate::property_values::extract_leading_number;
use crate::pv_string_slots::{fuse_position, pv_positions};
use crate::property_registry::concept_number;
use crate::simulation::classify::is_negative_busbar;
use crate::simulation::protection::{device_rating, fuse_box_slot_rating, panel_rating, slot_rating};
use crate::simulation::ratings::{dcdc_volts, is_acdc_charger, is_charge_controller_like, is_dcdc, is_inverter};
use crate::simulation::spec_facts::is_protection_device;
use crate::sizing::cable_demand::{Demand, DeviceFigures, add_charging, dcdc_supplies_side, device_label, feeds_devices, nonzero, powered_switch_panel};
use crate::sizing::trace::{has_dc_positive_end, highest_rated, inline_rating, is_pv_protection, nodes_by_depth};
use crate::sizing::walk::{Walk, WalkLimits, WalkOptions, WalkStart, walk};
use crate::solar_strings::SolarString;
use crate::spec::component_spec;
use crate::switch_topology::pass_through_path_exists;
use crate::tables::archetypes::{Archetype, archetype_for_component};
use crate::tables::component_spec::Protects;
use crate::tables::{conductor_types, port_types};
use crate::vehicle_side::{is_shunt, is_sizing_pass_through};

/// One end of a wire as sizing sees it. A custom port is an end with no type. An end on no port, or a port with no type,
/// isn't an end at all: that's the `None` in `WireEnds`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EndType<'a> {
	pub port_type: Option<&'a str>,
	/// A ground port that's a stud on the chassis, not a conductor to size.
	pub chassis_stud: bool,
}

impl EndType<'_> {
	pub fn is(&self, port_type: &str) -> bool {
		self.port_type == Some(port_type)
	}

	pub fn is_either(&self, a: &str, b: &str) -> bool {
		self.is(a) || self.is(b)
	}

	pub fn is_unstudded_ground(&self) -> bool {
		self.is("GND") && !self.chassis_stud
	}

	fn is_signal(&self) -> bool {
		self.is_either("SIG", "SENSE")
	}

	pub fn is_dc_rail(&self) -> bool {
		self.is_either("DC+", "DC-")
	}

	/// Whether the conductor this type carries is a live AC line.
	pub fn is_ac_line(&self) -> bool {
		let conductor = self.port_type.and_then(port_types::find).and_then(|row| row.conductor);
		conductor.and_then(conductor_types::find).is_some_and(|row| row.is_line)
	}
}

/// A wire's source and target.
pub type WireEnds<'a> = (Option<EndType<'a>>, Option<EndType<'a>>);

pub fn end_type<'a>(nodes: &'a [DiagramNode], node_id: &str, port_id: &str) -> Option<EndType<'a>> {
	end_type_of(port_in(nodes, node_id, port_id))
}

fn end_type_of(port: Option<&Port>) -> Option<EndType<'_>> {
	let port = port?;
	if port.custom.is_some() {
		return Some(EndType { port_type: None, chassis_stud: false });
	}
	let port_type = port.port_type.as_deref().filter(|port_type| !port_type.is_empty())?;
	Some(EndType { port_type: Some(port_type), chassis_stud: port_type == "GND" && port.is_chassis_stud })
}

/// What the ports at a wire's ends are, as they stand.
pub fn raw_wire_ends<'a>(nodes: &'a [DiagramNode], wire: &Wire) -> WireEnds<'a> {
	(end_type(nodes, &wire.source_node_id, &wire.source_port_id), end_type(nodes, &wire.target_node_id, &wire.target_port_id))
}

/// What a wire's ends count as for sizing. A declared conductor overrules both. On a wire from ground to a DC rail, or a
/// signal port to a DC rail, the ground or signal end names both.
///
/// A wire between two junctions' open ports reads as `OPEN` until the netlist of a view that's open holds it, and after that
/// as the netlist named it (`view_cache::settled_class`). So the answer depends on what was asked before, and call order
/// matters. Which reading should hold is a rule still to decide.
pub fn wire_ends<'a>(nodes: &'a [DiagramNode], wire: &'a Wire) -> WireEnds<'a> {
	if let Some(class) = view_cache::settled_class(nodes, wire) {
		return class.ends;
	}
	ends_as_declared(raw_wire_ends(nodes, wire), declared_conductor(nodes, wire))
}

fn ends_as_declared<'a>((source, target): WireEnds<'a>, declared: Option<&'a str>) -> WireEnds<'a> {
	if let Some(declared) = declared {
		let named = if declared == "EARTH" {
			// An earth wire takes its name from whichever end already is one, else it's protective earth.
			[source, target].into_iter().flatten().find(|end| end.is_either("PE", "GND")).unwrap_or(EndType { port_type: Some("PE"), chassis_stud: false })
		} else {
			EndType { port_type: Some(declared), chassis_stud: false }
		};
		return (Some(named), Some(named));
	}
	let names_both = |own: Option<EndType>, other: Option<EndType>| {
		let (Some(own), Some(other)) = (own, other) else { return false };
		(own.is_unstudded_ground() && other.is("DC-")) || (own.is_signal() && other.is_dc_rail())
	};
	if names_both(source, target) {
		(source, source)
	} else if names_both(target, source) {
		(target, target)
	} else {
		(source, target)
	}
}

/// Signal and data wires carry no current worth sizing for.
fn is_signal_wire(nodes: &[DiagramNode], wire: &Wire) -> bool {
	is_signal_given(raw_wire_ends(nodes, wire), declared_conductor(nodes, wire))
}

fn is_signal_given((source, target): WireEnds<'_>, declared: Option<&str>) -> bool {
	if let Some(declared) = declared {
		return matches!(declared, "NMEA2000" | "ETHERNET" | "SIG");
	}
	let is_data = |end: Option<EndType>| end.is_some_and(|end| end.is_either("NMEA2000", "ETHERNET"));
	if is_data(source) || is_data(target) {
		return true;
	}
	let signal_to_rail = |rail: Option<EndType>, signal: Option<EndType>| rail.is_some_and(|end| end.is_dc_rail()) && signal.is_some_and(|end| end.is_signal());
	signal_to_rail(source, target) || signal_to_rail(target, source)
}

pub fn has_custom_end(nodes: &[DiagramNode], wire: &Wire) -> bool {
	let is_custom = |node_id: &str, port_id: &str| port_in(nodes, node_id, port_id).is_some_and(|port| port.custom.is_some());
	is_custom(&wire.source_node_id, &wire.source_port_id) || is_custom(&wire.target_node_id, &wire.target_port_id)
}

/// A Lynx power-in, by what it can do or failing that by its label.
pub fn is_lynx_power_in(node: &DiagramNode) -> bool {
	if node_capabilities(node).is_lynx_power_in {
		return true;
	}
	let label = node.data.label.as_deref().unwrap_or("").to_lowercase();
	label.contains("lynx") && label.contains("power in")
}

/// A DC+ wire to one of a shunt's small terminals, rather than its in, out, load, battery or bus terminals.
fn is_shunt_sense_wire(nodes: &[DiagramNode], wire: &Wire) -> bool {
	let (source, target) = wire_ends(nodes, wire);
	if !source.is_some_and(|end| end.is("DC+")) && !target.is_some_and(|end| end.is("DC+")) {
		return false;
	}
	let is_sense_end = |node_id: &str, port_id: &str| {
		let Some(node) = view_cache::first_node(nodes, node_id) else { return false };
		if !is_shunt(node) || is_lynx_power_in(node) || node_capabilities(node).is_direct_connect_bus {
			return false;
		}
		let is_main_terminal = |role: Option<PortRole>| matches!(role, Some(PortRole::In | PortRole::Out | PortRole::Load | PortRole::Bat | PortRole::Bus));
		!node.ports.iter().any(|port| port.id == port_id && is_main_terminal(port.role))
	};
	is_sense_end(&wire.source_node_id, &wire.source_port_id) || is_sense_end(&wire.target_node_id, &wire.target_port_id)
}

/// Whether a wire is sized automatically: it has to carry power, on ports we know, and not be a direct busbar connection.
pub fn should_auto_size_wire(nodes: &[DiagramNode], wire: &Wire) -> bool {
	if wire.connection_type.as_deref() == Some("direct") || is_signal_wire(nodes, wire) || has_custom_end(nodes, wire) || is_shunt_sense_wire(nodes, wire) {
		return false;
	}
	let carries_power = |end: EndType| end.is_either("PV+", "DC+") || end.is_either("PV-", "DC-") || end.is_ac_line() || end.is_either("N", "PE") || end.is_unstudded_ground();
	let (source, target) = wire_ends(nodes, wire);
	source.is_some_and(carries_power) || target.is_some_and(carries_power)
}

/// One end of a wire, located in the netlist. An end on a node that isn't in the diagram isn't one of these.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NetEnd<'a> {
	pub node: usize,
	pub port_id: &'a str,
	/// What the end counts as for sizing, after `Netlist::new` has named open wires.
	pub end_type: Option<EndType<'a>>,
}

/// What a wire is, as the netlist has settled it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WireClass<'a> {
	/// What `wire_ends` gives, after `Netlist::new` has named open wires.
	pub ends: WireEnds<'a>,
	/// What `raw_wire_ends` gives.
	pub raw_ends: WireEnds<'a>,
	pub is_signal: bool,
	pub has_custom_end: bool,
}

/// A diagram as positions: which nodes each wire joins, which wires each node has, and what each wire carries. Nodes and wires
/// are referred to by position in the view it was built from.
pub struct Netlist<'a> {
	pub nodes: &'a [DiagramNode],
	pub wires: &'a [Wire],
	node_positions: FxHashMap<&'a str, usize>,
	ends: Vec<(Option<NetEnd<'a>>, Option<NetEnd<'a>>)>,
	wires_at: Vec<Vec<usize>>,
	carries_power: Vec<bool>,
	classes: Vec<WireClass<'a>>,
}

impl<'a> Netlist<'a> {
	pub fn new(view: DiagramView<'a>) -> Netlist<'a> {
		let mut node_positions = FxHashMap::with_capacity_and_hasher(view.nodes.len(), Default::default());
		for (position, node) in view.nodes.iter().enumerate() {
			// With two nodes of one id, the first is the one that counts.
			node_positions.entry(node.id.as_str()).or_insert(position);
		}
		let mut netlist = Netlist {
			nodes: view.nodes,
			wires: view.wires,
			node_positions,
			ends: Vec::with_capacity(view.wires.len()),
			wires_at: vec![Vec::new(); view.nodes.len()],
			carries_power: Vec::with_capacity(view.wires.len()),
			classes: Vec::with_capacity(view.wires.len()),
		};
		for (position, wire) in view.wires.iter().enumerate() {
			// `is_signal_wire`, `has_custom_end`, `wire_ends` and `raw_wire_ends`, each of which would look up both ports again.
			let port_on = |node_id: &str, port_id: &str| netlist.node_position(node_id).and_then(|node| view.nodes[node].port(port_id));
			let source_port = port_on(&wire.source_node_id, &wire.source_port_id);
			let target_port = port_on(&wire.target_node_id, &wire.target_port_id);
			let raw_ends = (end_type_of(source_port), end_type_of(target_port));
			let declared = declared_conductor_between(view.nodes, wire, source_port, target_port);
			let is_signal = is_signal_given(raw_ends, declared);
			let has_custom = [source_port, target_port].into_iter().flatten().any(|port| port.custom.is_some());
			let ends = ends_as_declared(raw_ends, declared);
			netlist.carries_power.push(!(is_signal || has_custom));
			netlist.classes.push(WireClass { ends, raw_ends, is_signal, has_custom_end: has_custom });
			let source = netlist.locate(&wire.source_node_id, &wire.source_port_id, ends.0);
			let target = netlist.locate(&wire.target_node_id, &wire.target_port_id, ends.1);
			netlist.ends.push((source, target));
			if let Some(source) = source {
				netlist.wires_at[source.node].push(position);
			}
			// A wire looped back onto one node is on its list once.
			if let Some(target) = target.filter(|target| source.is_none_or(|source| source.node != target.node)) {
				netlist.wires_at[target.node].push(position);
			}
		}
		netlist.name_open_wires();
		netlist
	}

	pub fn view(&self) -> DiagramView<'a> {
		DiagramView { nodes: self.nodes, wires: self.wires }
	}

	fn locate(&self, node_id: &str, port_id: &'a str, end_type: Option<EndType<'a>>) -> Option<NetEnd<'a>> {
		Some(NetEnd { node: self.node_position(node_id)?, port_id, end_type })
	}

	pub fn node_position(&self, node_id: &str) -> Option<usize> {
		self.node_positions.get(node_id).copied()
	}

	/// With two wires of one id, the first.
	pub fn wire_position(&self, wire_id: &str) -> Option<usize> {
		self.wires.iter().position(|wire| wire.id == wire_id)
	}

	/// A node's wires, in diagram order.
	pub fn wires_at(&self, node: usize) -> &[usize] {
		&self.wires_at[node]
	}

	/// Whether a wire carries current, so a walk along power should follow it: not signal, and not on a custom port.
	pub fn carries_power(&self, wire: usize) -> bool {
		self.carries_power[wire]
	}

	pub fn class(&self, wire: usize) -> &WireClass<'a> {
		&self.classes[wire]
	}

	/// What the netlist has settled about this very wire, if it's one of its own. A wire with the same id in another list
	/// isn't, which is how a caller tells whether to read this netlist or look at the wire afresh.
	pub fn class_of(&self, wire: &Wire) -> Option<&WireClass<'a>> {
		position_in(self.wires, wire).map(|position| &self.classes[position])
	}

	/// A wire's source and target.
	pub fn ends(&self, wire: usize) -> (Option<NetEnd<'a>>, Option<NetEnd<'a>>) {
		self.ends[wire]
	}

	/// The end of a wire that's on this node, its source if both are.
	pub fn own_end(&self, wire: usize, node: usize) -> Option<NetEnd<'a>> {
		let (source, target) = self.ends[wire];
		source.filter(|end| end.node == node).or(target.filter(|end| end.node == node))
	}

	/// The end of a wire away from this node. A wire looped back onto the node has none. A wire with only one end located has
	/// that end as its far end from anywhere else, and a wire with both located and neither on the node has none.
	pub fn far_end(&self, wire: usize, node: usize) -> Option<NetEnd<'a>> {
		match self.ends[wire] {
			(Some(source), Some(target)) => match (source.node == node, target.node == node) {
				(true, false) => Some(target),
				(false, true) => Some(source),
				_ => None,
			},
			(Some(only), None) | (None, Some(only)) => Some(only).filter(|end| end.node != node),
			(None, None) => None,
		}
	}

	/// A wire between two wire junctions' open ports says nothing about what it carries, so it takes the name of what the
	/// wires at its ends carry, if they all agree. Named wires can name the next one along, so this goes round until nothing
	/// changes, at most once per open wire.
	fn name_open_wires(&mut self) {
		let open_wires: Vec<usize> = (0..self.wires.len()).filter(|&wire| self.is_open_link(wire)).collect();
		for _ in 0..open_wires.len() {
			let mut any_named = false;
			for &wire in &open_wires {
				let (source, target) = self.classes[wire].ends;
				if port_type_name(source).is_some() || port_type_name(target).is_some() {
					continue;
				}
				if let Some(name) = self.name_from_neighbours(wire) {
					self.name_wire(wire, name);
					any_named = true;
				}
			}
			if !any_named {
				break;
			}
		}
	}

	fn is_open_link(&self, wire: usize) -> bool {
		let class = &self.classes[wire];
		let is_open = |end: Option<EndType>| end.is_some_and(|end| end.is("OPEN"));
		if class.has_custom_end || !is_open(class.ends.0) || !is_open(class.ends.1) {
			return false;
		}
		let on_junction = |end: Option<NetEnd>| end.is_some_and(|end| node_capabilities(&self.nodes[end.node]).is_wire_junction);
		let (source, target) = self.ends[wire];
		on_junction(source) && on_junction(target)
	}

	/// What the other wires reachable from this wire's ends carry, going by each one's first named end. `None` if there's
	/// nothing to go by, or they differ. The first to name it decides whether it's a chassis stud.
	fn name_from_neighbours(&self, wire: usize) -> Option<EndType<'a>> {
		let (source, target) = self.ends[wire];
		let mut name: Option<EndType<'a>> = None;
		for end in [source, target].into_iter().flatten() {
			let node = &self.nodes[end.node];
			let own_port = self.own_end(wire, end.node).map_or("", |own| own.port_id);
			for &other in &self.wires_at[end.node] {
				if other == wire || self.classes[other].is_signal {
					continue;
				}
				let other_port = self.own_end(other, end.node).map_or("", |own| own.port_id);
				if !pass_through_path_exists(node, own_port, other_port) {
					continue;
				}
				let (other_source, other_target) = self.classes[other].ends;
				let Some(other_end) = named_end(other_source).or(named_end(other_target)) else { continue };
				match name {
					None => name = Some(other_end),
					Some(name) if name.port_type != other_end.port_type => return None,
					Some(_) => {}
				}
			}
		}
		name
	}

	fn name_wire(&mut self, wire: usize, name: EndType<'a>) {
		let class = &mut self.classes[wire];
		class.ends = (Some(name), Some(name));
		class.is_signal = false;
		self.carries_power[wire] = true;
		let (source, target) = &mut self.ends[wire];
		for end in [source, target].into_iter().flatten() {
			end.end_type = Some(name);
		}
	}
}

/// An end that says what it carries: not missing, not custom, and not merely open.
fn named_end(end: Option<EndType<'_>>) -> Option<EndType<'_>> {
	end.filter(|end| end.port_type.is_some_and(|port_type| port_type != "OPEN"))
}

fn port_type_name(end: Option<EndType<'_>>) -> Option<&str> {
	named_end(end).and_then(|end| end.port_type)
}

/// The wires on a node, in diagram order. The netlist holds this as a table per node, which gives the same list.
///
/// This builds the netlist if need be, and that's something `wire_ends` can see, so asking can change later answers. Going
/// through the wires without that is `wires_touching`.
pub fn wires_at_node<'a>(wires: &'a [Wire], node_id: &str) -> Vec<&'a Wire> {
	view_cache::build_netlist_of(wires);
	wires_touching(wires, node_id)
}

/// The wires on a node, in diagram order, without asking for the netlist.
pub fn wires_touching<'a>(wires: &'a [Wire], node_id: &str) -> Vec<&'a Wire> {
	if let Some(found) = view_cache::wires_on_node(wires, node_id) {
		return found;
	}
	wires.iter().filter(|wire| wire.source_node_id == node_id || wire.target_node_id == node_id).collect()
}

/// The shortest way from one node to another across wires whose ends both pass `allows`, as node ids from `from` to `to`.
/// Ties go to whichever way a later wire offers, because a node's way back is overwritten until it's left the queue.
pub fn find_path(from: &str, to: &str, view: DiagramView<'_>, allows: fn(&EndType) -> bool) -> Option<Vec<String>> {
	find_path_avoiding(from, to, view, Some(allows), None)
}

/// `find_path` that may go across any wire when `allows` is `None`, and never into a node in `avoid`.
pub fn find_path_avoiding(from: &str, to: &str, view: DiagramView<'_>, allows: Option<fn(&EndType) -> bool>, avoid: Option<&BTreeSet<String>>) -> Option<Vec<String>> {
	let mut came_from: BTreeMap<&str, &str> = BTreeMap::new();
	let mut visited: BTreeSet<&str> = BTreeSet::new();
	let mut queue: VecDeque<&str> = VecDeque::from([from]);
	while let Some(at) = queue.pop_front() {
		if at == to {
			return walk_back(from, to, &came_from);
		}
		if !visited.insert(at) {
			continue;
		}
		for wire in wires_at_node(view.wires, at) {
			if allows.is_some_and(|allows| !wire_ends_allow(view.nodes, wire, allows)) {
				continue;
			}
			let next = other_end(wire, at).expect("the wire is on this node").node_id;
			if !visited.contains(next) && !avoid.is_some_and(|avoid| avoid.contains(next)) {
				came_from.insert(next, at);
				queue.push_back(next);
			}
		}
	}
	None
}

fn wire_ends_allow(nodes: &[DiagramNode], wire: &Wire, allows: fn(&EndType) -> bool) -> bool {
	matches!(wire_ends(nodes, wire), (Some(source), Some(target)) if allows(&source) && allows(&target))
}

fn walk_back(from: &str, to: &str, came_from: &BTreeMap<&str, &str>) -> Option<Vec<String>> {
	let mut path = Vec::new();
	let mut at = to;
	while at != from {
		path.push(at.to_string());
		at = came_from.get(at)?;
	}
	path.push(from.to_string());
	path.reverse();
	Some(path)
}

/// How two nodes join on the PV side: by PV wiring if they can, otherwise allowing DC rails and open ports too.
pub fn find_pv_path(from: &str, to: &str, view: DiagramView<'_>) -> Option<Vec<String>> {
	find_pv_path_avoiding(from, to, view, None)
}

/// `find_pv_path` that never goes into a node in `avoid`.
pub fn find_pv_path_avoiding(from: &str, to: &str, view: DiagramView<'_>, avoid: Option<&BTreeSet<String>>) -> Option<Vec<String>> {
	find_path_avoiding(from, to, view, Some(|end| end.is_either("PV+", "PV-")), avoid).or_else(|| find_path_avoiding(from, to, view, Some(|end| end.is_either("PV+", "PV-") || end.is_dc_rail() || end.is("OPEN")), avoid))
}

// What a wire is protected by: which fuse or breaker, of what rating, and what that serves.

/// Which of `wire_protection`'s searches settled it, in the order it tries them. The engine doesn't read this: it's for tests to
/// see which search answered.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ProtectionFoundBy {
	InlineAtEnd,
	DistributorAtEnd,
	DistributorBeyondEnds,
	FuseBoxAtEnd,
	PassThroughAtEnd,
	FuseBoxNearby,
	NearestIsolator,
	#[default]
	Nothing,
}

/// What protects a wire. Ids are of nodes in the view it was worked out from.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WireProtection<'a> {
	pub rating: Option<f64>,
	/// The part holding the fuse or breaker.
	pub protector: Option<&'a str>,
	/// The part it serves on this circuit.
	pub protected: Option<&'a str>,
	/// The board at the wire's end, where one decided it.
	pub board: Option<&'a str>,
	/// A DC- wire between batteries and distribution, not leaving a source-side board by its out port.
	pub is_battery_return: bool,
	pub on_pv_side: bool,
	pub found_by: ProtectionFoundBy,
}

fn is_source_side_board(node: &DiagramNode) -> bool {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor.is_some_and(|distributor| distributor.source_side)
}

/// A board with ways of its own: fuses here belong to the board, not to something inline.
fn is_board(node: &DiagramNode) -> bool {
	is_source_side_board(node) || node_capabilities(node).is_fuse_box
}

fn is_battery(node: &DiagramNode) -> bool {
	key_capabilities(node).is_battery
}

fn is_busbar(node: &DiagramNode) -> bool {
	key_capabilities(node).is_busbar
}

fn is_negative_bus(node: &DiagramNode) -> bool {
	is_negative_busbar(node, &key_capabilities(node))
}

fn is_inline_protection(node: &DiagramNode) -> bool {
	component_spec(node.data.component_id.as_deref().unwrap_or("")).protection.is_some_and(|protection| protection.inline == Some(true))
}

/// A DC fuse or breaker standing on its own.
fn is_standalone_protection(node: &DiagramNode) -> bool {
	key_capabilities(node).is_dc_fuse_or_breaker && !is_board(node)
}

pub(crate) fn is_ground_point(node: &DiagramNode) -> bool {
	let component_id = node.data.component_id.as_deref().unwrap_or("");
	matches!(component_id, "ground-point" | "chassis-ground" | "mains-earth-point" | "chassis-ground-point") || component_id.contains("chassis-ground") || archetype_for_component(component_id) == Some(Archetype::ChassisGround)
}

/// Not a battery, and nothing a circuit merely passes through: whatever's left uses or makes power.
pub fn is_device(node: &DiagramNode) -> bool {
	!is_battery(node) && !is_standalone_protection(node) && !is_sizing_pass_through(node) && !is_busbar(node) && !is_negative_bus(node) && !is_shunt(node) && !is_board(node) && !is_ground_point(node)
}

/// A device with a charger's input side.
fn is_charging_source(node: &DiagramNode) -> bool {
	let capabilities = key_capabilities(node);
	is_charge_controller_like(node, &capabilities) || is_dcdc(node) || is_acdc_charger(node, &capabilities)
}

fn rail_of_ends((source, target): WireEnds<'_>) -> Option<&'static str> {
	let either = |port_type: &str| source.is_some_and(|end| end.is(port_type)) || target.is_some_and(|end| end.is(port_type));
	if either("DC+") {
		Some("DC+")
	} else if either("DC-") {
		Some("DC-")
	} else {
		None
	}
}

/// Which DC rail a wire is on, going by what its ends count as. DC+ if either end is.
pub fn dc_polarity(nodes: &[DiagramNode], wire: &Wire) -> Option<&'static str> {
	rail_of_ends(wire_ends(nodes, wire))
}

/// A walk along one rail, through switches by their positions, that stops at batteries and anything that makes power.
fn walk_rail<'a>(netlist: &Netlist<'a>, rail: &str, start: WalkStart<'a>, blocked_nodes: &[usize], wire: Option<usize>) -> Walk<'a> {
	let mut blocked: HashSet<usize> = wire.into_iter().collect();
	for &node in blocked_nodes {
		blocked.extend(netlist.wires_at(node).iter().copied());
	}
	let on_rail = |_: &Netlist<'_>, _: usize, wire: usize| dc_polarity(netlist.nodes, &netlist.wires[wire]) == Some(rail);
	let options = WalkOptions { edge_filter: Some(&on_rail), respect_switches: true, only_power: true, ..WalkOptions::default() };
	let mut carry_on = |node: usize| {
		let data = &netlist.nodes[node];
		!is_battery(data) && !is_charging_source(data) && !is_inverter(data) && !key_capabilities(data).is_inverter_charger
	};
	walk(netlist, &[start], &options, &blocked, &mut carry_on, WalkLimits { max_nodes: None, check_starts: wire.is_some() })
}

fn reaches(netlist: &Netlist<'_>, walked: &Walk<'_>, is_wanted: fn(&DiagramNode) -> bool) -> bool {
	walked.reached.iter().any(|reached| is_wanted(&netlist.nodes[reached.node]))
}

fn start_and_reached<'w>(start: usize, walked: &'w Walk<'_>) -> impl Iterator<Item = usize> + 'w {
	std::iter::once(start).chain(walked.reached.iter().map(|reached| reached.node))
}

/// Nearest first; of equally near ones the highest rated, a part with no rating coming after any with one, then by id.
fn protection_order(netlist: &Netlist<'_>, a: (usize, usize), b: (usize, usize)) -> Ordering {
	let rating = |node: usize| panel_rating(&netlist.nodes[node]);
	a.1.cmp(&b.1).then_with(|| match (rating(a.0), rating(b.0)) {
		(Some(a_rating), Some(b_rating)) => b_rating.total_cmp(&a_rating),
		(Some(_), None) => Ordering::Less,
		(None, Some(_)) => Ordering::Greater,
		(None, None) => Ordering::Equal,
	})
	.then_with(|| netlist.nodes[a.0].id.as_bytes().cmp(netlist.nodes[b.0].id.as_bytes()))
}

/// The standalone protection that, of those every source can reach, isolates all of them from what's wanted: the nearest, as
/// the furthest any source is from it, with a part some source can't reach at all coming last. It always walks the DC+ rail,
/// even when it was asked on behalf of a DC- wire.
pub fn nearest_common_isolator(netlist: &Netlist<'_>, sources: &[usize], is_wanted: fn(&DiagramNode) -> bool) -> Option<usize> {
	let from_source = |source: usize| WalkStart { node: source, port_id: None };
	let walks: Vec<Walk> = sources.iter().map(|&source| walk_rail(netlist, "DC+", from_source(source), &[], None)).collect();
	if !walks.iter().any(|walked| reaches(netlist, walked, is_wanted)) {
		return None;
	}
	let mut candidates: Vec<(usize, usize)> = Vec::new();
	for walked in &walks {
		for reached in &walked.reached {
			if is_standalone_protection(&netlist.nodes[reached.node]) {
				let furthest = walks.iter().map(|walked| walked.depth.get(&reached.node).copied().unwrap_or(usize::MAX)).max().unwrap_or(usize::MAX);
				candidates.push((reached.node, furthest));
			}
		}
	}
	candidates.sort_by(|&a, &b| protection_order(netlist, a, b));
	candidates.dedup_by_key(|candidate| candidate.0);
	candidates.into_iter().map(|(node, _)| node).find(|&candidate| !sources.iter().any(|&source| reaches(netlist, &walk_rail(netlist, "DC+", from_source(source), &[candidate], None), is_wanted)))
}

/// The nearest standalone protection on this side of a wire, with how far it is, that cuts its start off from what's wanted
/// once the wire and the other side are gone too. The start itself counts without asking.
fn nearest_cut_on_side<'a>(netlist: &Netlist<'a>, start: WalkStart<'a>, walked: &Walk<'a>, other_side: usize, wire: usize, is_wanted: fn(&DiagramNode) -> bool) -> Option<(usize, usize)> {
	let depth_of = |node: usize| if node == start.node { 0 } else { walked.depth[&node] };
	let mut candidates: Vec<(usize, usize)> = start_and_reached(start.node, walked).filter(|&node| is_standalone_protection(&netlist.nodes[node])).map(|node| (node, depth_of(node))).collect();
	candidates.sort_by(|&a, &b| protection_order(netlist, a, b));
	candidates.dedup_by_key(|candidate| candidate.0);
	candidates.into_iter().find(|&(candidate, _)| candidate == start.node || !reaches(netlist, &walk_rail(netlist, "DC+", start, &[other_side, candidate], Some(wire)), is_wanted))
}

fn located_start<'a>(end: NetEnd<'a>) -> WalkStart<'a> {
	WalkStart { node: end.node, port_id: Some(end.port_id) }
}

/// On a DC+ wire between a battery side and a load side: whichever of the battery side's and the load side's nearest cuts is
/// nearer the wire, the battery side's on a tie.
fn isolator_on_positive_wire<'a>(netlist: &Netlist<'a>, wire: usize, source: NetEnd<'a>, target: NetEnd<'a>) -> Option<usize> {
	let walked_source = walk_rail(netlist, "DC+", located_start(source), &[target.node], Some(wire));
	let walked_target = walk_rail(netlist, "DC+", located_start(target), &[source.node], Some(wire));
	let battery_side = |end: NetEnd, walked: &Walk| is_battery(&netlist.nodes[end.node]) || reaches(netlist, walked, is_battery);
	let (feed, load, walked_feed, walked_load) = match (battery_side(source, &walked_source), battery_side(target, &walked_target)) {
		(true, false) => (source, target, &walked_source, &walked_target),
		(false, true) => (target, source, &walked_target, &walked_source),
		_ => return None,
	};
	let load_node = &netlist.nodes[load.node];
	if is_charging_source(load_node) {
		let role = load_node.ports.iter().find(|port| port.id == load.port_id).and_then(|port| port.role);
		if role != Some(PortRole::In) {
			return None;
		}
	}
	let toward_feed = if is_battery(&netlist.nodes[feed.node]) { None } else { nearest_cut_on_side(netlist, located_start(feed), walked_feed, load.node, wire, is_battery) };
	let toward_load = if is_device(load_node) || reaches(netlist, walked_load, is_device) { nearest_cut_on_side(netlist, located_start(load), walked_load, feed.node, wire, is_device) } else { None };
	match (toward_feed, toward_load) {
		(Some(feed_cut), Some(load_cut)) => Some(if load_cut.1 < feed_cut.1 { load_cut.0 } else { feed_cut.0 }),
		(Some(cut), None) | (None, Some(cut)) => Some(cut.0),
		(None, None) => None,
	}
}

/// On a DC- wire: from the batteries of a side with no devices, or else from the devices of the side without batteries.
fn isolator_on_negative_wire<'a>(netlist: &Netlist<'a>, wire: usize, source: NetEnd<'a>, target: NetEnd<'a>) -> Option<usize> {
	let walked_source = walk_rail(netlist, "DC-", located_start(source), &[target.node], Some(wire));
	let walked_target = walk_rail(netlist, "DC-", located_start(target), &[source.node], Some(wire));
	let mut batteries: Vec<usize> = Vec::new();
	for (end, walked) in [(source, &walked_source), (target, &walked_target)] {
		if !is_device(&netlist.nodes[end.node]) && !reaches(netlist, walked, is_device) {
			batteries.extend(start_and_reached(end.node, walked).filter(|&node| is_battery(&netlist.nodes[node])));
		}
	}
	if !batteries.is_empty() {
		batteries.sort_unstable();
		batteries.dedup();
		return nearest_common_isolator(netlist, &batteries, is_device);
	}
	let battery_side = |end: NetEnd, walked: &Walk| is_battery(&netlist.nodes[end.node]) || reaches(netlist, walked, is_battery);
	let (start, walked) = match (battery_side(source, &walked_source), battery_side(target, &walked_target)) {
		(true, false) => (target.node, &walked_target),
		(false, true) => (source.node, &walked_source),
		_ => return None,
	};
	let devices: Vec<usize> = start_and_reached(start, walked).filter(|&node| is_device(&netlist.nodes[node])).collect();
	nearest_common_isolator(netlist, &devices, is_battery)
}

/// The standalone protection that isolates a DC wire: `polarity` is the rail it's on, as `dc_polarity` gives. A wire has to
/// carry power, with both ends located on different nodes, and only one side of it having batteries.
pub fn isolator_for_wire(netlist: &Netlist<'_>, wire: usize, polarity: Option<&str>) -> Option<usize> {
	if !netlist.carries_power(wire) {
		return None;
	}
	let (Some(source), Some(target)) = netlist.ends(wire) else { return None };
	if source.node == target.node {
		return None;
	}
	match polarity? {
		"DC+" => isolator_on_positive_wire(netlist, wire, source, target),
		"DC-" => isolator_on_negative_wire(netlist, wire, source, target),
		_ => None,
	}
}

/// Walks out from `starts`, with `except`'s wires closed off and `except` not a start. `most` allows for `except`.
fn walk_out<'a>(netlist: &Netlist<'a>, starts: &[usize], except: Option<usize>, options: &WalkOptions<'_>, most: usize, carry_on: &mut dyn FnMut(usize) -> bool) -> Walk<'a> {
	let blocked: HashSet<usize> = except.into_iter().flat_map(|node| netlist.wires_at(node).iter().copied()).collect();
	let starts: Vec<WalkStart> = starts.iter().filter(|&&start| Some(start) != except).map(|&node| WalkStart { node, port_id: None }).collect();
	walk(netlist, &starts, options, &blocked, carry_on, WalkLimits { max_nodes: Some(most - usize::from(except.is_some())), check_starts: true })
}

fn any_end_on_dc_rail(netlist: &Netlist<'_>, wire: usize) -> bool {
	let (source, target) = netlist.ends(wire);
	[source, target].into_iter().flatten().any(|end| end.end_type.is_some_and(|end_type| end_type.is_dc_rail()))
}

fn dc_rail_options() -> WalkOptions<'static> {
	WalkOptions { wire_filter: Some(any_end_on_dc_rail), only_power: true, ..WalkOptions::default() }
}

fn dc_positive_options() -> WalkOptions<'static> {
	WalkOptions { wire_filter: Some(has_dc_positive_end), only_power: true, ..WalkOptions::default() }
}

/// The nearest level of a walk where `found` turns anything up.
fn nearest_level<T>(netlist: &Netlist<'_>, walked: &Walk<'_>, mut found: impl FnMut(&[usize]) -> Option<T>) -> Option<T> {
	nodes_by_depth(netlist, walked).iter().find_map(|level| found(level))
}

/// The rating of the way on `board` serving a device: the way wired to it or named like it, or failing that like a part on
/// the way there. Gives the best way and the part it serves.
fn board_way_toward(netlist: &Netlist<'_>, board: usize, device: usize) -> Option<(usize, f64)> {
	let way_for = |node: usize| slot_rating(&netlist.nodes[board], &netlist.nodes[node].id, netlist.nodes);
	let mut carry_on = |node: usize| way_for(node).is_none() && (is_sizing_pass_through(&netlist.nodes[node]) || is_dcdc(&netlist.nodes[node]));
	let walked = walk_out(netlist, &[device], Some(board), &dc_rail_options(), 40, &mut carry_on);
	nearest_level(netlist, &walked, |level| highest_rated(netlist, level.iter().filter_map(|&node| way_for(node).map(|rating| (node, rating)))))
}

/// The parts on the far side of a wire's end, past anything that merely passes current on: the nearest level of them.
fn parts_beyond(netlist: &Netlist<'_>, node: usize, other: Option<usize>) -> Vec<usize> {
	let Some(other) = other else { return Vec::new() };
	let mut carry_on = |node: usize| is_sizing_pass_through(&netlist.nodes[node]) || is_source_side_board(&netlist.nodes[node]);
	let walked = walk_out(netlist, &[other], Some(node), &dc_rail_options(), 25, &mut carry_on);
	nearest_level(netlist, &walked, |level| {
		let parts: Vec<usize> = level.iter().copied().filter(|&node| !is_sizing_pass_through(&netlist.nodes[node]) && !is_source_side_board(&netlist.nodes[node])).collect();
		(!parts.is_empty()).then_some(parts)
	})
	.unwrap_or_default()
}

/// What a level offers, by rating then id: a rating beats none, the highest wins, then the lowest id. The earlier of equals stays.
fn better_row<T: Copy>(netlist: &Netlist<'_>, rows: impl Iterator<Item = (T, Option<f64>)>, ids: impl Fn(T) -> (usize, usize)) -> Option<(T, Option<f64>)> {
	rows.reduce(|kept, offered| {
		let by_rating = match (kept.1, offered.1) {
			(Some(_), None) => Ordering::Less,
			(None, Some(_)) => Ordering::Greater,
			(Some(kept_rating), Some(offered_rating)) => offered_rating.total_cmp(&kept_rating),
			(None, None) => Ordering::Equal,
		};
		let (kept_ids, offered_ids) = (ids(kept.0), ids(offered.0));
		let id = |node: usize| netlist.nodes[node].id.as_bytes();
		let order = by_rating.then_with(|| id(kept_ids.0).cmp(id(offered_ids.0))).then_with(|| id(kept_ids.1).cmp(id(offered_ids.1)));
		if order == Ordering::Greater { offered } else { kept }
	})
}

/// The source-side board beyond a pass-through, and the way on it for `part`, which can't be a pass-through itself.
fn board_beyond_pass_through(netlist: &Netlist<'_>, pass_through: usize, part: usize) -> Option<(usize, Option<f64>)> {
	if is_sizing_pass_through(&netlist.nodes[part]) {
		return None;
	}
	let mut carry_on = |node: usize| {
		let data = &netlist.nodes[node];
		!is_source_side_board(data) && !is_battery(data) && (is_sizing_pass_through(data) || is_busbar(data) || is_negative_bus(data) || is_shunt(data))
	};
	let walked = walk_out(netlist, &[pass_through], Some(part), &dc_positive_options(), 15, &mut carry_on);
	nearest_level(netlist, &walked, |level| {
		let rows = level.iter().filter(|&&node| is_source_side_board(&netlist.nodes[node])).map(|&node| (node, slot_rating(&netlist.nodes[node], &netlist.nodes[part].id, netlist.nodes)));
		better_row(netlist, rows, |node| (node, node))
	})
}

/// The nearest rated inline protection through a pass-through, the highest rated of a level.
fn inline_beyond_pass_through(netlist: &Netlist<'_>, pass_through: usize) -> Option<(usize, f64)> {
	let mut carry_on = |node: usize| inline_rating(&netlist.nodes[node]).is_none() && is_sizing_pass_through(&netlist.nodes[node]);
	let walked = walk_out(netlist, &[pass_through], None, &dc_positive_options(), 10, &mut carry_on);
	nearest_level(netlist, &walked, |level| highest_rated(netlist, level.iter().filter_map(|&node| inline_rating(&netlist.nodes[node]).map(|rating| (node, rating)))))
}

/// Whether a battery lies along a rail from `from`, not going back through `excluding`.
fn battery_along_rail(netlist: &Netlist<'_>, from: &str, excluding: &str, polarity: &str) -> bool {
	let view = netlist.view();
	let mut seen: HashSet<&str> = HashSet::from([excluding, from]);
	let mut queue = VecDeque::from([from]);
	while let Some(at) = queue.pop_front() {
		if let Some(node) = view_cache::first_node(view.nodes, at) {
			if is_battery(node) {
				return true;
			}
			if is_charging_source(node) || is_inverter(node) || key_capabilities(node).is_inverter_charger {
				continue;
			}
		}
		for wire in view.wires {
			if (wire.source_node_id == at || wire.target_node_id == at) && dc_polarity(netlist.nodes, wire) == Some(polarity) {
				let next = other_end(wire, at).expect("the wire is on this node").node_id;
				if seen.insert(next) {
					queue.push_back(next);
				}
			}
		}
	}
	false
}

/// A wire's two ends, located, and what's been settled so far.
struct ProtectionSearch<'a, 'n> {
	netlist: &'n Netlist<'a>,
	wire: &'n Wire,
	source: Option<usize>,
	target: Option<usize>,
	/// Its located ends, a wire looped back onto a node having one.
	ends: Vec<usize>,
	found: WireProtection<'a>,
}

impl<'a> ProtectionSearch<'a, '_> {
	fn id(&self, node: usize) -> &'a str {
		&self.netlist.nodes[node].id
	}

	/// What this wire's ends count as.
	fn ends(&self) -> WireEnds<'_> {
		wire_ends(self.netlist.nodes, self.wire)
	}

	fn node(&self, node: usize) -> &'a DiagramNode {
		&self.netlist.nodes[node]
	}

	fn other_end(&self, end: usize) -> Option<usize> {
		if self.source? == end { self.target } else { self.source }
	}

	/// Those of its ends passing `filter`, in id order.
	fn ends_passing(&self, filter: impl Fn(usize) -> bool) -> Vec<usize> {
		let mut ends: Vec<usize> = self.ends.iter().copied().filter(|&end| filter(end)).collect();
		ends.sort_by(|&a, &b| self.id(a).as_bytes().cmp(self.id(b).as_bytes()));
		ends.dedup();
		ends
	}

	/// The strongest rating of those found, the earliest among equals, or else what the first with nothing to offer says.
	fn settle(&mut self, candidates: Vec<WireProtection<'a>>, fallback: Option<WireProtection<'a>>, found_by: ProtectionFoundBy) -> Option<WireProtection<'a>> {
		let strongest = candidates.into_iter().reduce(|kept, offered| match (kept.rating, offered.rating) {
			(Some(kept_rating), Some(offered_rating)) if offered_rating.total_cmp(&kept_rating) == Ordering::Greater => offered,
			(None, Some(_)) => offered,
			_ => kept,
		});
		if let Some(strongest) = strongest {
			return Some(WireProtection { found_by, ..strongest });
		}
		if let Some(fallback) = fallback {
			self.found = fallback;
		}
		None
	}

	fn inline_at_end(&self) -> Option<WireProtection<'a>> {
		let rated = |end: Option<usize>, other_id: &str| {
			let end = end?;
			is_inline_protection(self.node(end)).then(|| device_rating(self.node(end), other_id)).flatten().map(|rating| (end, rating))
		};
		let at_source = rated(self.source, &self.wire.target_node_id);
		let at_target = rated(self.target, &self.wire.source_node_id);
		let (protector, rating) = [at_source, at_target].into_iter().flatten().reduce(|kept, offered| {
			let order = kept.1.total_cmp(&offered.1).then_with(|| self.id(kept.0).as_bytes().cmp(self.id(offered.0).as_bytes()));
			if order == Ordering::Greater { offered } else { kept }
		})?;
		let protected = inline_fuse_and_load(self.wire, self.netlist.nodes).filter(|(fuse, _)| fuse.id == self.id(protector)).map(|(_, load)| load.id.as_str());
		Some(WireProtection { rating: Some(rating), protector: Some(self.id(protector)), protected, found_by: ProtectionFoundBy::InlineAtEnd, ..self.found })
	}

	fn distributor_at_end(&mut self) -> Option<WireProtection<'a>> {
		let mut candidates = Vec::new();
		let mut fallback = None;
		for end in self.ends_passing(|end| is_source_side_board(self.node(end))) {
			let other = self.other_end(end);
			let mut parts = parts_beyond(self.netlist, end, other);
			if parts.is_empty() {
				parts.extend(other);
			}
			let mut candidate = WireProtection { board: Some(self.id(end)), protected: parts.first().map(|&part| self.id(part)), ..self.found };
			let skips_ways = other.is_some_and(|other| {
				let data = self.node(other);
				is_source_side_board(data) || is_busbar(data) || is_negative_bus(data) || data.data.category.as_deref() == Some("busbar") || is_lynx_power_in(data)
			});
			let way = if skips_ways {
				None
			} else {
				highest_rated(self.netlist, parts.iter().filter_map(|&part| slot_rating(self.node(end), self.id(part), self.netlist.nodes).map(|rating| (part, rating)).or_else(|| board_way_toward(self.netlist, end, part))))
			};
			let Some((served, rating)) = way else {
				fallback = fallback.or(Some(candidate));
				continue;
			};
			candidate.protected = Some(self.id(served));
			if self.wires_on_this_port(end) < 2 {
				candidate.rating = Some(rating);
			}
			candidate.protector = Some(self.id(end));
			candidates.push(candidate);
		}
		self.settle(candidates, fallback, ProtectionFoundBy::DistributorAtEnd)
	}

	/// How many wires share the port this wire has on a node.
	fn wires_on_this_port(&self, end: usize) -> usize {
		let id = self.id(end);
		let port = if id == self.wire.source_node_id { &self.wire.source_port_id } else { &self.wire.target_port_id };
		self.netlist.wires.iter().filter(|wire| (wire.source_node_id == id && wire.source_port_id == *port) || (wire.target_node_id == id && wire.target_port_id == *port)).count()
	}

	fn distributor_beyond_ends(&self) -> Option<WireProtection<'a>> {
		let (Some(source), Some(target)) = (self.source, self.target) else { return None };
		let mut rows: Vec<(f64, usize, usize)> = Vec::new();
		for (first, other) in [(source, target), (target, source)] {
			let mut carry_on = |node: usize| {
				let data = self.node(node);
				is_source_side_board(data) || is_sizing_pass_through(data) || is_dcdc(data)
			};
			let walked = walk_out(self.netlist, &[first], Some(other), &dc_rail_options(), 40, &mut carry_on);
			let boards = nearest_level(self.netlist, &walked, |level| {
				let boards: Vec<usize> = level.iter().copied().filter(|&node| is_source_side_board(self.node(node))).collect();
				(!boards.is_empty()).then_some(boards)
			})
			.unwrap_or_default();
			rows.extend(boards.into_iter().filter_map(|board| board_way_toward(self.netlist, board, other).map(|(served, rating)| (rating, board, served))));
		}
		let (rating, board, served) = rows.into_iter().reduce(|kept, offered| {
			let order = offered.0.total_cmp(&kept.0).then_with(|| self.id(kept.1).as_bytes().cmp(self.id(offered.1).as_bytes())).then_with(|| self.id(kept.2).as_bytes().cmp(self.id(offered.2).as_bytes()));
			if order == Ordering::Greater { offered } else { kept }
		})?;
		Some(WireProtection { rating: Some(rating), board: Some(self.id(board)), protector: Some(self.id(board)), protected: Some(self.id(served)), found_by: ProtectionFoundBy::DistributorBeyondEnds, ..self.found })
	}

	/// The board feeding this fuse box, past what merely passes current on, and which part on the way its way serves.
	fn board_feeding(&self, fuse_box: usize) -> Option<((usize, usize), Option<f64>)> {
		let mut carry_on = |node: usize| !is_source_side_board(self.node(node)) && !is_battery(self.node(node));
		let walked = walk_out(self.netlist, &[fuse_box], None, &dc_positive_options(), 15, &mut carry_on);
		let mut feeders: HashMap<usize, BTreeSet<usize>> = HashMap::from([(fuse_box, BTreeSet::from([fuse_box]))]);
		for reached in &walked.reached {
			let mut fed = BTreeSet::new();
			for arrival in &reached.arrivals {
				let Some(far) = self.netlist.far_end(arrival.wire, reached.node) else { continue };
				let Some(known) = feeders.get(&far.node) else { continue };
				let data = self.node(far.node);
				let hands_on = is_sizing_pass_through(data) || is_shunt(data) || is_busbar(data) || is_negative_bus(data);
				fed.extend(known.iter().map(|&feeder| if hands_on { feeder } else { far.node }));
			}
			feeders.entry(reached.node).or_default().extend(fed);
		}
		let boards = nearest_level(self.netlist, &walked, |level| {
			let boards: Vec<usize> = level.iter().copied().filter(|&node| is_source_side_board(self.node(node))).collect();
			(!boards.is_empty()).then_some(boards)
		})
		.unwrap_or_default();
		let rows = boards.iter().flat_map(|&board| feeders.get(&board).into_iter().flatten().map(move |&fed| (board, fed))).map(|(board, fed)| ((board, fed), slot_rating(self.node(board), self.id(fed), self.netlist.nodes)));
		better_row(self.netlist, rows, |row| row)
	}

	fn fuse_box_at_end(&mut self) -> Option<WireProtection<'a>> {
		let mut list = self.ends_passing(|end| node_capabilities(self.node(end)).is_fuse_box);
		// With two, the one a battery lies behind comes first, if only one has that.
		let fuse_boxes: Vec<usize> = self.ends.iter().copied().filter(|&end| node_capabilities(self.node(end)).is_fuse_box).collect();
		if let (&[first, second], Some(polarity)) = (&fuse_boxes[..], rail_of_ends(self.ends())) {
			let behind_first = battery_along_rail(self.netlist, self.id(first), self.id(second), polarity);
			if behind_first != battery_along_rail(self.netlist, self.id(second), self.id(first), polarity) {
				let leading = if behind_first { first } else { second };
				if let Some(position) = list.iter().position(|&end| end == leading) {
					list.remove(position);
					list.insert(0, leading);
				}
			}
		}
		let mut candidates = Vec::new();
		let mut fallback = None;
		for end in list {
			let other = self.other_end(end);
			match self.fuse_box_candidate(end, other) {
				Ok(candidate) => candidates.push(candidate),
				Err(candidate) => fallback = fallback.or(Some(candidate)),
			}
		}
		self.settle(candidates, fallback, ProtectionFoundBy::FuseBoxAtEnd)
	}

	/// What a fuse box at this end offers, or `Err` with what's known when it has nothing to go on.
	fn fuse_box_candidate(&self, end: usize, other: Option<usize>) -> Result<WireProtection<'a>, WireProtection<'a>> {
		let mut candidate = self.found;
		if let Some(other) = other {
			let data = self.node(other);
			let is_supply_side = is_source_side_board(data) || is_shunt(data) || is_busbar(data) || is_negative_bus(data);
			let through = is_sizing_pass_through(data);
			if is_supply_side {
				if let Some(((board, fed), rating)) = self.board_feeding(end) {
					return Ok(WireProtection { board: Some(self.id(board)), protected: Some(self.id(fed)), rating, protector: Some(self.id(board)), ..candidate });
				}
			} else if through {
				if let Some((board, rating)) = board_beyond_pass_through(self.netlist, other, end) {
					return Ok(WireProtection { board: Some(self.id(board)), protected: Some(self.id(end)), rating, protector: Some(self.id(board)), ..candidate });
				}
				if let Some((inline, rating)) = inline_beyond_pass_through(self.netlist, other) {
					return Ok(WireProtection { protector: Some(self.id(inline)), rating: Some(rating), protected: Some(self.id(end)), ..candidate });
				}
			}
		}
		let mut parts = parts_beyond(self.netlist, end, other);
		if parts.is_empty() {
			parts.extend(other);
		}
		candidate.protected = parts.first().map(|&part| self.id(part));
		let served: Vec<usize> = parts.iter().copied().filter(|&part| !node_capabilities(self.node(part)).is_fuse_box).collect();
		let Some(&first_served) = served.first() else { return Err(candidate) };
		let rated = highest_rated(self.netlist, served.iter().filter_map(|&part| fuse_box_slot_rating(self.node(end), self.id(part), self.netlist.nodes).map(|rating| (part, rating))));
		Ok(match rated {
			Some((part, rating)) => WireProtection { protected: Some(self.id(part)), rating: Some(rating), protector: Some(self.id(end)), ..candidate },
			None => WireProtection { protected: Some(self.id(first_served)), ..candidate },
		})
	}

	fn pass_through_at_end(&mut self) -> Option<WireProtection<'a>> {
		let mut candidates = Vec::new();
		let mut fallback = None;
		for end in self.ends_passing(|end| is_sizing_pass_through(self.node(end)) && self.other_end(end).is_some()) {
			let other = self.other_end(end).expect("kept for having one");
			if let Some(candidate) = self.pass_through_candidate(end, other) {
				candidates.push(candidate);
			} else {
				fallback = fallback.or(Some(self.found));
			}
		}
		self.settle(candidates, fallback, ProtectionFoundBy::PassThroughAtEnd)
	}

	fn pass_through_candidate(&self, end: usize, other: usize) -> Option<WireProtection<'a>> {
		let candidate = self.found;
		if !is_sizing_pass_through(self.node(other)) {
			let mut carry_on = |node: usize| {
				let data = self.node(node);
				!node_capabilities(data).is_fuse_box && !is_battery(data) && (is_sizing_pass_through(data) || is_busbar(data) || is_shunt(data))
			};
			let walked = walk_out(self.netlist, &[end], Some(other), &dc_positive_options(), 15, &mut carry_on);
			let best = nearest_level(self.netlist, &walked, |level| {
				let rows = level.iter().filter(|&&node| node_capabilities(self.node(node)).is_fuse_box).map(|&node| (node, fuse_box_slot_rating(self.node(node), self.id(other), self.netlist.nodes)));
				better_row(self.netlist, rows, |node| (node, node))
			});
			if let Some((fuse_box, rating)) = best {
				return Some(WireProtection { protector: Some(self.id(fuse_box)), protected: Some(self.id(other)), rating: rating.or(candidate.rating), ..candidate });
			}
		}
		if let Some((board, rating)) = board_beyond_pass_through(self.netlist, end, other) {
			return Some(WireProtection { board: Some(self.id(board)), protected: Some(self.id(other)), rating, protector: Some(self.id(board)), ..candidate });
		}
		let (inline, rating) = inline_beyond_pass_through(self.netlist, end)?;
		Some(WireProtection { protector: Some(self.id(inline)), rating: Some(rating), protected: Some(self.id(other)), ..candidate })
	}

	/// The fuse box nearest the wire's ends with a way wired to or named like a device nearby.
	fn fuse_box_nearby(&self) -> Option<WireProtection<'a>> {
		let mut carry_on = |node: usize| {
			let data = self.node(node);
			!node_capabilities(data).is_fuse_box && !is_battery(data) && !is_busbar(data) && !is_negative_bus(data) && !is_shunt(data) && !is_source_side_board(data) && !is_ground_point(data) && !is_inline_protection(data)
		};
		let walked = walk_out(self.netlist, &self.ends, None, &dc_rail_options(), 40, &mut carry_on);
		let seen: Vec<usize> = nodes_by_depth(self.netlist, &walked).into_iter().flatten().collect();
		let devices: Vec<usize> = seen
			.iter()
			.copied()
			.filter(|&node| {
				let data = self.node(node);
				!node_capabilities(data).is_fuse_box && !is_battery(data) && !is_busbar(data) && !is_negative_bus(data) && !is_shunt(data) && !is_source_side_board(data) && !is_ground_point(data) && !is_inline_protection(data) && !is_sizing_pass_through(data)
			})
			.collect();
		let boards = seen.iter().copied().filter(|&node| node_capabilities(self.node(node)).is_fuse_box);
		let rows = boards.map(|board| {
			let way = highest_rated(self.netlist, devices.iter().filter_map(|&device| fuse_box_slot_rating(self.node(board), self.id(device), self.netlist.nodes).map(|rating| (device, rating))));
			(board, way)
		});
		let (board, way) = rows.reduce(|kept, offered| {
			let by_rating = match (kept.1, offered.1) {
				(Some(_), None) => Ordering::Less,
				(None, Some(_)) => Ordering::Greater,
				(Some(kept_way), Some(offered_way)) => offered_way.1.total_cmp(&kept_way.1),
				(None, None) => Ordering::Equal,
			};
			if by_rating.then_with(|| self.id(kept.0).as_bytes().cmp(self.id(offered.0).as_bytes())) == Ordering::Greater { offered } else { kept }
		})?;
		let (device, rating) = way?;
		Some(WireProtection { protector: Some(self.id(board)), rating: Some(rating), protected: self.found.protected.or(Some(self.id(device))), found_by: ProtectionFoundBy::FuseBoxNearby, ..self.found })
	}

	/// With nothing else said about what's protected: the wire's end that's a part in its own right, and if both are, the one
	/// with no battery behind it, or the lowest id.
	fn part_at_end(&self) -> Option<&'a str> {
		let parts: Vec<usize> = [self.target, self.source]
			.into_iter()
			.flatten()
			.filter(|&end| {
				let data = self.node(end);
				!is_battery(data) && !is_busbar(data) && !is_negative_bus(data) && !is_shunt(data) && !is_source_side_board(data) && !is_ground_point(data)
			})
			.collect();
		let battery_behind = |end: usize| {
			let other = if self.id(end) == self.wire.source_node_id { &self.wire.target_node_id } else { &self.wire.source_node_id };
			rail_of_ends(self.ends()).is_some_and(|polarity| battery_along_rail(self.netlist, self.id(end), other, polarity))
		};
		if let [first, second] = parts[..]
			&& self.id(first) != self.id(second)
		{
			let (first_behind, second_behind) = (battery_behind(first), battery_behind(second));
			if first_behind != second_behind {
				return Some(self.id(if first_behind { second } else { first }));
			}
		}
		parts.into_iter().map(|part| self.id(part)).reduce(|kept, offered| if kept.as_bytes() <= offered.as_bytes() { kept } else { offered })
	}
}

/// The fuse at one end of a wire and the load at its other, if its other end is a load that fuse can be said to serve.
pub(crate) fn inline_fuse_and_load<'a>(wire: &Wire, nodes: &'a [DiagramNode]) -> Option<(&'a DiagramNode, &'a DiagramNode)> {
	let find = |id: &str| view_cache::first_node(nodes, id);
	let (source, target) = (find(&wire.source_node_id)?, find(&wire.target_node_id)?);
	let (fuse, load) = if is_inline_protection(source) {
		(source, target)
	} else if is_inline_protection(target) {
		(target, source)
	} else {
		return None;
	};
	let capabilities = key_capabilities(load);
	let is_infrastructure = is_inverter(load) || capabilities.is_inverter_charger || capabilities.is_battery || capabilities.is_busbar || is_negative_bus(load) || is_board(load) || is_shunt(load) || is_ground_point(load) || is_sizing_pass_through(load) || is_protection_device(load) || is_inline_protection(load);
	(!is_infrastructure && device_rating(fuse, &load.id).is_some()).then_some((fuse, load))
}

/// Whether a wire is on the PV side of a charge controller: between PV ports, or from a PV port to a DC port on a pass-through,
/// or from a controller by way of a pass-through that leads to a panel.
fn is_on_pv_side(netlist: &Netlist<'_>, (source_type, target_type): WireEnds<'_>, source: Option<usize>, target: Option<usize>) -> bool {
	let is_pv = |end: Option<EndType>| end.is_some_and(|end| end.is_either("PV+", "PV-"));
	let is_dc = |end: Option<EndType>| end.is_some_and(|end| end.is_dc_rail());
	let pass_through = |end: Option<usize>| end.is_some_and(|end| is_sizing_pass_through(&netlist.nodes[end]));
	match (is_pv(source_type), is_pv(target_type)) {
		(true, true) => return true,
		(true, false) => return is_dc(target_type) && pass_through(target),
		(false, true) => return is_dc(source_type) && pass_through(source),
		(false, false) if !is_dc(source_type) || !is_dc(target_type) => return false,
		(false, false) => {}
	}
	let (Some(source), Some(target)) = (source, target) else { return false };
	let controller = |end: usize| {
		let data = &netlist.nodes[end];
		is_charge_controller_like(data, &key_capabilities(data))
	};
	let (start, through) = if controller(source) && pass_through(Some(target)) && !pass_through(Some(source)) {
		(source, target)
	} else if !controller(source) && pass_through(Some(source)) && controller(target) {
		(target, source)
	} else {
		return false;
	};
	let options = WalkOptions { wire_filter: Some(both_ends_pv_or_dc), only_power: true, ..WalkOptions::default() };
	let mut carry_on = |node: usize| !key_capabilities(&netlist.nodes[node]).is_solar_panel && is_sizing_pass_through(&netlist.nodes[node]);
	let walked = walk_out(netlist, &[through], Some(start), &options, 10, &mut carry_on);
	walked.depth.keys().any(|&node| key_capabilities(&netlist.nodes[node]).is_solar_panel)
}

fn both_ends_pv_or_dc(netlist: &Netlist<'_>, wire: usize) -> bool {
	let is_pv_or_dc = |end: Option<NetEnd>| end.and_then(|end| end.end_type).is_some_and(|end_type| end_type.is_either("PV+", "DC+") || end_type.is_either("PV-", "DC-"));
	let (source, target) = netlist.ends(wire);
	is_pv_or_dc(source) && is_pv_or_dc(target)
}

/// A distribution part, a battery or a shunt, which a DC- wire can run between.
fn is_return_point(node: Option<&DiagramNode>) -> bool {
	node.is_some_and(|node| is_battery(node) || is_negative_bus(node) || is_shunt(node) || is_source_side_board(node) || is_lynx_power_in(node) || (is_busbar(node) && !node_capabilities(node).is_fuse_box))
}

fn is_battery_return(netlist: &Netlist<'_>, wire: &Wire, (source_type, target_type): WireEnds<'_>, source: Option<usize>, target: Option<usize>) -> bool {
	if !source_type.is_some_and(|end| end.is("DC-")) || !target_type.is_some_and(|end| end.is("DC-")) {
		return false;
	}
	let node_at = |end: Option<usize>| end.map(|end| &netlist.nodes[end]);
	if !is_return_point(node_at(source)) || !is_return_point(node_at(target)) {
		return false;
	}
	let leaves_by_out_port = |end: Option<usize>, port_id: &str| node_at(end).is_some_and(|node| is_source_side_board(node) && node.ports.iter().any(|port| port.id == port_id && port.role == Some(PortRole::Out)));
	!leaves_by_out_port(source, &wire.source_port_id) && !leaves_by_out_port(target, &wire.target_port_id)
}

/// What protects a wire, trying in turn: inline protection at its ends, source-side boards at its ends, then beyond them, fuse
/// boxes at its ends, pass-throughs at its ends, fuse boxes nearby, and last the standalone protection that isolates it.
pub fn wire_protection<'a>(wire: &Wire, view: DiagramView<'a>) -> WireProtection<'a> {
	let cache = view_cache::of(view);
	let key = cache.position_of(wire);
	if let Some(found) = key.and_then(|key| cache.protections.borrow().get(&key).copied()) {
		return found;
	}
	let found = find_wire_protection(wire, cache.netlist());
	if let Some(key) = key {
		cache.protections.borrow_mut().insert(key, found);
	}
	found
}

fn find_wire_protection<'a>(wire: &Wire, netlist: &Netlist<'a>) -> WireProtection<'a> {
	let source = netlist.node_position(&wire.source_node_id);
	let target = netlist.node_position(&wire.target_node_id);
	let mut ends: Vec<usize> = [source, target].into_iter().flatten().collect();
	ends.dedup();
	let wire_types = wire_ends(netlist.nodes, wire);
	let found = WireProtection { is_battery_return: is_battery_return(&netlist, wire, wire_types, source, target), on_pv_side: is_on_pv_side(&netlist, wire_types, source, target), ..WireProtection::default() };
	let mut search = ProtectionSearch { netlist: &netlist, wire, source, target, ends, found };
	if let Some(found) = search.inline_at_end() {
		return found;
	}
	if let Some(found) = search.distributor_at_end() {
		return found;
	}
	if let Some(found) = search.distributor_beyond_ends() {
		return found;
	}
	if let Some(found) = search.fuse_box_at_end() {
		return found;
	}
	if let Some(found) = search.pass_through_at_end() {
		return found;
	}
	if let Some(found) = search.fuse_box_nearby() {
		return found;
	}
	let isolator = netlist.wire_position(&wire.id).and_then(|position| isolator_for_wire(&netlist, position, rail_of_ends(wire_types)));
	let mut settled = search.found;
	match isolator {
		Some(isolator) => {
			settled.protector = Some(&netlist.nodes[isolator].id);
			settled.rating = panel_rating(&netlist.nodes[isolator]);
			settled.found_by = ProtectionFoundBy::NearestIsolator;
		}
		None => settled.found_by = ProtectionFoundBy::Nothing,
	}
	if settled.protected.is_none() {
		settled.protected = search.part_at_end();
	}
	settled
}

/// The positions of a string's panels.
pub fn string_nodes(netlist: &Netlist<'_>, string: &SolarString) -> BTreeSet<usize> {
	string.panel_ids.iter().filter_map(|id| netlist.node_position(id)).collect()
}

/// A fuse on the way this port is, on a board with PV string ways, that's rated above nothing.
fn fused_pv_way(node: &DiagramNode, port_id: &str) -> Option<f64> {
	let distributor = component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor?;
	if distributor.protects != Protects::PvStrings {
		return None;
	}
	let (position, _) = pv_positions(node).into_iter().find(|(_, port)| port.id == port_id)?;
	let fuse = node.data.fuses.iter().find(|fuse| fuse_position(fuse) == Some(position))?;
	extract_leading_number(fuse.amp.as_deref().unwrap_or("")).filter(|amps| *amps > 0.0)
}

/// The other strings on the same conductor as this one, on its PV+ side or its PV- side. Spreads from `own_nodes` along wires of
/// that polarity, not through other charge controllers. With `stop_at_protection` it doesn't go on through fuses either.
pub fn strings_sharing_conductor(netlist: &Netlist<'_>, own_nodes: &BTreeSet<usize>, strings: &[SolarString], own_index: usize, negative: bool, stop_at_protection: bool) -> BTreeSet<usize> {
	let on_polarity = |end: Option<NetEnd>| {
		end.and_then(|end| end.end_type).is_some_and(|end_type| end_type.is(if negative { "PV-" } else { "PV+" }))
	};
	let mut seen = own_nodes.clone();
	let mut queue: VecDeque<usize> = own_nodes.iter().copied().collect();
	while let Some(at) = queue.pop_front() {
		let data = &netlist.nodes[at];
		if !own_nodes.contains(&at) && is_charge_controller_like(data, &key_capabilities(data)) {
			continue;
		}
		for &wire in netlist.wires_at(at) {
			let (source, target) = netlist.ends(wire);
			if !on_polarity(source) || !on_polarity(target) {
				continue;
			}
			let Some(far) = netlist.far_end(wire, at) else { continue };
			if stop_at_protection && (is_pv_protection(&netlist.nodes[far.node]) || fused_pv_way(&netlist.nodes[far.node], far.port_id).is_some()) {
				continue;
			}
			if seen.insert(far.node) {
				queue.push_back(far.node);
			}
		}
	}
	let panels: BTreeSet<usize> = seen.into_iter().filter(|&node| key_capabilities(&netlist.nodes[node]).is_solar_panel).collect();
	strings.iter().enumerate().filter(|&(index, string)| index != own_index && !string_nodes(netlist, string).is_disjoint(&panels)).map(|(index, _)| index).collect()
}

/// Whether a wire on a node's DC- side goes on through it, rather than ending at something that uses or makes power.
pub(crate) fn carries_return_on(node: &DiagramNode) -> bool {
	is_return_junction(node) || is_sizing_pass_through(node)
}

/// A part the DC- side is common to, with nothing to say about current of its own.
fn is_return_junction(node: &DiagramNode) -> bool {
	is_shunt(node) || is_negative_bus(node) || is_source_side_board(node) || is_lynx_power_in(node) || (is_busbar(node) && !node_capabilities(node).is_fuse_box)
}

/// What the devices on a node's DC- side draw and supply. A DC-DC converter counts as a source if it's on its output's voltage,
/// or has an alternator or similar behind it, and otherwise as a load.
pub fn return_side_demand(node: &DiagramNode, wire_id: &str, view: DiagramView<'_>, figures: &dyn DeviceFigures, voltage: f64) -> Demand {
	let cache = view_cache::of(view);
	let netlist = cache.netlist();
	match (netlist.node_position(&node.id), netlist.wire_position(wire_id)) {
		(Some(position), Some(wire)) => demand_along_return(netlist, position, wire, figures, voltage),
		_ => demand_by_ids(node, wire_id, netlist, figures, voltage),
	}
}

/// The larger of what a demand supplies and what it draws.
pub fn larger_side(demand: &Demand) -> f64 {
	if demand.sources.is_nan() || demand.sources < demand.loads { demand.loads } else { demand.sources }
}

fn demand_along_return(netlist: &Netlist<'_>, start: usize, wire: usize, figures: &dyn DeviceFigures, voltage: f64) -> Demand {
	let options = WalkOptions { port_type: Some("DC-"), only_power: true, port_type_at_far_end: true, ..WalkOptions::default() };
	let mut carry_on = |node: usize| carries_return_on(&netlist.nodes[node]);
	let walked = walk(netlist, &[WalkStart { node: start, port_id: None }], &options, &HashSet::from([wire]), &mut carry_on, WalkLimits::default());
	let mut demand = Demand::default();
	for reached in &walked.reached {
		let device = &netlist.nodes[reached.node];
		if is_return_junction(device) {
			continue;
		}
		let capabilities = key_capabilities(device);
		let name = device_label(device);
		let current = nonzero(figures.current(device, voltage, true));
		if capabilities.is_inverter_charger {
			if let Some(current) = current {
				demand.add_load(name.clone(), current);
			}
			add_charging(&mut demand, figures, netlist, device, &name, voltage);
		} else if is_dcdc(device) {
			if let Some(current) = current {
				if dcdc_supplies_side(netlist, device, None, voltage) {
					demand.add_source(name, current);
				} else {
					demand.add_load(name, current);
				}
			}
		} else if is_charge_controller_like(device, &capabilities) || is_acdc_charger(device, &capabilities) {
			if let Some(current) = current {
				demand.add_source(name, current);
			}
		} else if (is_inverter(device) || capabilities.is_fuse_box || powered_switch_panel(figures, netlist, device, voltage) || capabilities.is_dc_load)
			&& let Some(current) = current
		{
			demand.add_load(name, current);
		}
	}
	demand
}

const MOST_NODES_BY_ID: usize = 200;

/// The ids reachable from a node along wires with DC- at both ends, leaving out one wire, when the wire or the node isn't in the
/// diagram for a walk to be started. In the order found, and stops growing soon after it passes the limit.
pub(crate) fn ids_along_return<'a>(node: &'a DiagramNode, wire_id: &str, netlist: &Netlist<'a>) -> Vec<&'a str> {
	let view = netlist.view();
	let mut seen: Vec<&str> = Vec::new();
	let mut queue = VecDeque::from([node.id.as_str()]);
	while let Some(at) = queue.pop_front() {
		if seen.contains(&at) {
			continue;
		}
		seen.push(at);
		let Some(found) = view_cache::first_node(view.nodes, at) else { continue };
		if at != node.id && !carries_return_on(found) {
			continue;
		}
		for wire in wires_at_node(view.wires, at) {
			if wire.id == wire_id || is_signal_wire(view.nodes, wire) || has_custom_end(view.nodes, wire) {
				continue;
			}
			let (source, target) = wire_ends(netlist.nodes, wire);
			if !source.is_some_and(|end| end.is("DC-")) || !target.is_some_and(|end| end.is("DC-")) {
				continue;
			}
			let next = other_end(wire, at).expect("the wire is on this node").node_id;
			if !seen.contains(&next) {
				queue.push_back(next);
			}
		}
		if seen.len() > MOST_NODES_BY_ID {
			break;
		}
	}
	seen
}

/// `dcdc_supplies_side` with no walk or wire to go by.
fn dcdc_supplies_by_ids(node: &DiagramNode, view: DiagramView<'_>, voltage: f64) -> bool {
	if voltage > 0.0
		&& let (Some(input), Some(output)) = dcdc_volts(node)
		&& input > 0.0
		&& output > 0.0
	{
		let at_output = (output - voltage).abs() < 0.5;
		if at_output != ((input - voltage).abs() < 0.5) {
			return at_output;
		}
	}
	let mut seen = HashSet::from([node.id.as_str()]);
	let mut queue = VecDeque::from([node.id.as_str()]);
	while let Some(at) = queue.pop_front() {
		for wire in wires_at_node(view.wires, at) {
			let next = other_end(wire, at).expect("the wire is on this node").node_id;
			if !seen.insert(next) {
				continue;
			}
			let Some(found) = view_cache::first_node(view.nodes, next) else { continue };
			let capabilities = key_capabilities(found);
			if capabilities.is_alternator || capabilities.is_starter_battery {
				return true;
			}
			if capabilities.is_busbar || capabilities.is_dc_fuse_or_breaker || capabilities.is_fuse_box || capabilities.is_isolation_switch || is_shunt(found) {
				queue.push_back(next);
			}
		}
	}
	false
}

/// What's on the DC- side of a node, for when the wire or node isn't in the diagram.
pub fn demand_by_ids(node: &DiagramNode, wire_id: &str, netlist: &Netlist<'_>, figures: &dyn DeviceFigures, voltage: f64) -> Demand {
	let view = netlist.view();
	let mut demand = Demand::default();
	for id in ids_along_return(node, wire_id, netlist) {
		if id == node.id {
			continue;
		}
		let Some(device) = view_cache::first_node(view.nodes, id) else { continue };
		if is_return_junction(device) {
			continue;
		}
		let capabilities = key_capabilities(device);
		let name = device_label(device);
		let current = nonzero(figures.current(device, voltage, true));
		if capabilities.is_inverter_charger {
			if let Some(current) = current {
				demand.add_load(name.clone(), current);
			}
			if let Some(charging) = concept_number(&device.data.properties, "CHARGER_OUTPUT_CURRENT", false, None).filter(|&charging| charging != 0.0) {
				demand.add_source(format!("{name} (charger)"), charging);
			}
		} else if is_dcdc(device) {
			if let Some(current) = current {
				if dcdc_supplies_by_ids(device, view, voltage) {
					demand.add_source(name, current);
				} else {
					demand.add_load(name, current);
				}
			}
		} else if is_charge_controller_like(device, &capabilities) || is_acdc_charger(device, &capabilities) {
			if let Some(current) = current {
				demand.add_source(name, current);
			}
		} else if (is_inverter(device) || capabilities.is_fuse_box || capabilities.is_dc_load || (device.archetype_of_component() == Some(Archetype::SwitchPanel) && current.is_some_and(|current| current > 0.0) && !feeds_devices(netlist, device)))
			&& let Some(current) = current
		{
			demand.add_load(name, current);
		}
	}
	demand
}
