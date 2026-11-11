//! Turns a chosen set of parts into instances and the wires between them.
//!
//! Instance and edge order is part of the output, so the builder follows a fixed walk: the battery
//! and its protection, charging sources, shore and inverter, then the loads.

use serde::Serialize;

use super::input::{MonitorLink, Part, Parts};
use super::pick::{Circuit, LoadKind, Spec};
use super::plan::*;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Conductor {
	#[serde(rename = "DC+")]
	DcPos,
	#[serde(rename = "DC-")]
	DcNeg,
	#[serde(rename = "PV+")]
	PvPos,
	#[serde(rename = "PV-")]
	PvNeg,
	L,
	N,
	#[serde(rename = "PE")]
	Pe,
	#[serde(rename = "GND")]
	Gnd,
	#[serde(rename = "VE.Direct")]
	VeDirect,
	#[serde(rename = "SIG")]
	Sig,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Hint {
	#[serde(rename = "in")]
	In,
	#[serde(rename = "out")]
	Out,
	#[serde(rename = "battery-side")]
	BatterySide,
	#[serde(rename = "load-side")]
	LoadSide,
	#[serde(rename = "sense")]
	Sense,
	#[serde(rename = "ac-in")]
	AcIn,
	#[serde(rename = "ac-out")]
	AcOut,
	#[serde(rename = "takeoff")]
	Takeoff,
	#[serde(rename = "way")]
	Way,
	#[serde(rename = "bus")]
	Bus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Port {
	#[serde(rename = "type")]
	pub conductor: Conductor,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub hint: Option<Hint>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub slot: Option<u32>,
}

impl Port {
	fn new(conductor: Conductor, hint: Option<Hint>) -> Self {
		Port { conductor, hint, slot: None }
	}

	fn plain(conductor: Conductor) -> Self {
		Port::new(conductor, None)
	}

	fn hinted(conductor: Conductor, hint: Hint) -> Self {
		Port::new(conductor, Some(hint))
	}

	fn at_slot(mut self, slot: u32) -> Self {
		self.slot = Some(slot);
		self
	}
}

#[derive(Debug, Clone, Serialize)]
pub struct EdgeEnd {
	pub node: String,
	pub port: Port,
}

#[derive(Debug, Clone, Serialize)]
pub struct Edge {
	pub from: EdgeEnd,
	pub to: EdgeEnd,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	pub optional: bool,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	pub joint: bool,
	pub net: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
	pub id: String,
	pub role: Role,
	pub component_id: String,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub model_id: Option<String>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub load_kind: Option<LoadKind>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Netlist {
	pub instances: Vec<Instance>,
	pub edges: Vec<Edge>,
}

/// The nth instance of a role: the first has the bare name.
fn numbered(base: &str, number: u32) -> String {
	if number == 1 { base.to_owned() } else { format!("{base}-{number}") }
}

fn distributor_name(unit: u32) -> String {
	numbered(Role::Distributor.id(), unit)
}

/// Inputs the wiring needs: the chosen parts, and which layout the DC bus takes.
pub struct NetlistInput<'a> {
	pub spec: &'a Spec,
	pub parts: &'a Parts,
	pub bank: &'a PlanBank,
	pub main_fuse: &'a Part,
	pub topology: AcTopology,
	pub inverter: Option<&'a PlanInverter>,
	pub inverter_has_builtin_pv: bool,
	pub acdc: Option<&'a RatedPart>,
	pub alternator: Option<&'a PlanAlternator>,
	pub solar: Option<&'a PlanSolar>,
	pub converter: Option<&'a RatedPart>,
	pub distributor: Option<&'a PlanDistributor>,
	pub bars: Option<&'a PlanBars>,
	pub loads: &'a [PlanLoad],
	/// An all-in-one system with nothing on the DC side but the inverter: no bus at all.
	pub no_dc_bus: bool,
}

/// How many ways a distributor must have free.
pub fn ways_needed(input: &NetlistInput) -> u32 {
	let groups = LoadGroups::new(input.spec, input.loads);
	let on_mppt = input.solar.is_some_and(|solar| solar.on_inverter.is_none() && solar.mppt.is_some());
	let extra_boxes = if input.converter.is_none() { groups.fuse_boxes.saturating_sub(1) + groups.big.len() as u32 } else { 0 };
	u32::from(groups.needs_fuse_box) + extra_boxes + u32::from(on_mppt) + u32::from(input.alternator.is_some()) + u32::from(input.acdc.is_some()) + u32::from(input.inverter.is_some())
}

/// DC loads split: too big for a fuse box way, and the rest, in tens to a box.
struct LoadGroups<'a> {
	big: Vec<&'a PlanLoad>,
	small: Vec<&'a PlanLoad>,
	needs_fuse_box: bool,
	fuse_boxes: u32,
}

impl<'a> LoadGroups<'a> {
	fn new(spec: &Spec, loads: &'a [PlanLoad]) -> Self {
		let (mut big, mut small) = (Vec::new(), Vec::new());
		for load in loads.iter().filter(|load| load.circuit == Circuit::Dc) {
			if load.current_a.is_finite() && load.current_a * 1.1 > 30.0 {
				big.push(load);
			} else {
				small.push(load);
			}
		}
		let needs_fuse_box = spec.dc_spare || loads.iter().any(|load| load.circuit == Circuit::Dc);
		let fuse_boxes = (small.len() as u32).div_ceil(10).max(u32::from(needs_fuse_box));
		LoadGroups { big, small, needs_fuse_box, fuse_boxes }
	}
}

const AC_CONDUCTORS: [Conductor; 3] = [Conductor::L, Conductor::N, Conductor::Pe];

struct Builder {
	instances: Vec<Instance>,
	edges: Vec<Edge>,
	/// The priority of each way taken so far, when there is a distributor.
	ways: Vec<u8>,
	ways_per_unit: Option<u32>,
}

/// Where the next device on the distributor lands.
struct Way {
	node: String,
	slot: u32,
}

impl Builder {
	fn instance(&mut self, id: impl Into<String>, role: Role, component_id: &str, model_id: Option<&str>) {
		self.instances.push(Instance { id: id.into(), role, component_id: component_id.to_owned(), model_id: model_id.map(str::to_owned), load_kind: None });
	}

	fn part(&mut self, role: Role, part: &Part) {
		self.instance(role.id(), role, &part.component_id, part.model_id.as_deref());
	}

	fn rated(&mut self, role: Role, part: &RatedPart) {
		self.instance(role.id(), role, &part.component_id, Some(&part.model_id));
	}

	fn load(&mut self, load: &PlanLoad) {
		self.instances.push(Instance {
			id: load.instance_id.clone(),
			role: Role::Load,
			component_id: load.component_id.clone(),
			model_id: load.model_id.clone(),
			load_kind: load.kind,
		});
	}

	fn wire(&mut self, net: &'static str, from: impl Into<String>, from_port: Port, to: impl Into<String>, to_port: Port) {
		self.edges.push(Edge { from: EdgeEnd { node: from.into(), port: from_port }, to: EdgeEnd { node: to.into(), port: to_port }, optional: false, joint: false, net });
	}

	fn optional_wire(&mut self, net: &'static str, from: impl Into<String>, from_port: Port, to: impl Into<String>, to_port: Port) {
		self.wire(net, from, from_port, to, to_port);
		if let Some(edge) = self.edges.last_mut() {
			edge.optional = true;
		}
	}

	fn bus_joint(&mut self, from: String, to: String) {
		self.wire("bus-joint", from, Port::plain(Conductor::DcPos), to, Port::plain(Conductor::DcPos));
		if let Some(edge) = self.edges.last_mut() {
			edge.joint = true;
		}
	}

	fn take_way(&mut self, priority: u8) -> Way {
		let index = self.ways.len() as u32;
		self.ways.push(priority);
		let per_unit = self.ways_per_unit.unwrap_or(0);
		// A distributor always has ways, so this never divides by zero.
		Way { node: distributor_name(index / per_unit + 1), slot: index % per_unit + 1 }
	}

	/// A device straight onto the distributor.
	fn device_on_way(&mut self, nets: (&'static str, &'static str), priority: u8, device_pos: (&str, Port), device_neg: (&str, Port)) {
		let way = self.take_way(priority);
		self.wire(nets.0, device_pos.0, device_pos.1, way.node.clone(), Port::hinted(Conductor::DcPos, Hint::Out).at_slot(way.slot));
		self.wire(nets.1, device_neg.0, device_neg.1, way.node, Port::hinted(Conductor::DcNeg, Hint::Out).at_slot(way.slot));
	}

	/// A device on the distributor through an isolator.
	fn isolated_on_way(&mut self, nets: (&'static str, &'static str), priority: u8, isolator: (&str, Role, &Part), device_pos: (&str, Port), device_neg: (&str, Port)) {
		let (name, role, part) = isolator;
		self.instance(name, role, &part.component_id, part.model_id.as_deref());
		let way = self.take_way(priority);
		self.wire(nets.0, way.node.clone(), Port::hinted(Conductor::DcPos, Hint::Out).at_slot(way.slot), name, Port::hinted(Conductor::DcPos, Hint::In));
		self.wire(nets.0, name, Port::hinted(Conductor::DcPos, Hint::Out), device_pos.0, device_pos.1);
		self.wire(nets.1, device_neg.0, device_neg.1, way.node, Port::hinted(Conductor::DcNeg, Hint::Out).at_slot(way.slot));
	}

	/// Ways are handed out as devices come up, then sorted so like devices sit together.
	fn sort_ways(&mut self) {
		let Some(per_unit) = self.ways_per_unit else { return };
		let mut order: Vec<usize> = (0..self.ways.len()).collect();
		order.sort_by_key(|&index| self.ways[index]);
		let mut position = vec![0u32; order.len()];
		for (new_index, &old_index) in order.iter().enumerate() {
			position[old_index] = new_index as u32;
		}
		for edge in &mut self.edges {
			for end in [&mut edge.from, &mut edge.to] {
				let Some(unit) = distributor_unit(&end.node) else { continue };
				let (Some(slot), Some(Hint::Out)) = (end.port.slot, end.port.hint) else { continue };
				let index = slot + (unit - 1) * per_unit - 1;
				let Some(&new_index) = position.get(index as usize) else { continue };
				end.node = distributor_name(new_index / per_unit + 1);
				end.port.slot = Some(new_index % per_unit + 1);
			}
		}
	}
}

/// Which unit a node names, if it's a distributor: "distributor" or "distributor-N".
fn distributor_unit(node: &str) -> Option<u32> {
	if node == "distributor" {
		return Some(1);
	}
	node.strip_prefix("distributor-")?.parse().ok()
}

fn dc_pos(hint: Hint) -> Port {
	Port::hinted(Conductor::DcPos, hint)
}

fn dc_neg(hint: Hint) -> Port {
	Port::hinted(Conductor::DcNeg, hint)
}

/// Builds the netlist. `input.spec.monitoring` is the flag after any built-in monitor has cleared it.
pub fn build_netlist(input: &NetlistInput) -> Netlist {
	let parts = input.parts;
	let distributor = input.distributor;
	let mut net = Builder { instances: Vec::new(), edges: Vec::new(), ways: Vec::new(), ways_per_unit: distributor.map(|d| d.ways) };
	let monitoring = input.spec.monitoring;
	let no_bus = input.no_dc_bus;
	let plain_pos = Port::plain(Conductor::DcPos);
	let plain_neg = Port::plain(Conductor::DcNeg);
	let has_distributor = distributor.is_some();

	// With no bus, the negative return lands on the shunt or the battery itself.
	let (return_node, return_port) = if !no_bus {
		(Role::BusNeg.id(), plain_neg)
	} else if monitoring {
		(Role::Shunt.id(), dc_neg(Hint::LoadSide))
	} else {
		(Role::Bank.id(), dc_neg(Hint::Takeoff))
	};

	match distributor {
		None => {
			net.instance(Role::Bank.id(), Role::Bank, &input.bank.component_id, Some(&input.bank.model_id));
			net.part(Role::MainFuse, input.main_fuse);
			net.part(Role::MainIsolator, &parts.isolator);
			if !no_bus {
				match input.bars {
					Some(bars) => {
						net.instance(Role::BusPos.id(), Role::BusPos, &bars.component_id, Some(&bars.model_id));
						net.instance(Role::BusNeg.id(), Role::BusNeg, &bars.component_id, Some(&bars.negative_model_id));
					}
					None => {
						net.part(Role::BusPos, &parts.busbar_pos);
						net.part(Role::BusNeg, &parts.busbar_neg);
					}
				}
			}
			net.part(Role::GroundDc, &parts.ground);
			net.wire("battery-positive", "bank", dc_pos(Hint::Takeoff), "mainFuse", dc_pos(Hint::In));
			net.wire("battery-positive", "mainFuse", dc_pos(Hint::Out), "mainIsolator", dc_pos(Hint::In));
			if !no_bus {
				net.wire("battery-positive", "mainIsolator", dc_pos(Hint::Out), "busPos", plain_pos);
			}
			if monitoring {
				net.part(Role::Shunt, &parts.shunt);
				if let Some(monitor) = &parts.monitor {
					net.part(Role::Monitor, monitor);
				}
				net.wire("battery-negative", "bank", dc_neg(Hint::Takeoff), "shunt", dc_neg(Hint::BatterySide));
				if !no_bus {
					net.wire("battery-negative", "shunt", dc_neg(Hint::LoadSide), "busNeg", plain_neg);
				}
				monitor_wires(&mut net, parts);
			} else if !no_bus {
				net.wire("battery-negative", "bank", dc_neg(Hint::Takeoff), "busNeg", plain_neg);
			}
			net.wire("dc-ground", return_node, return_port, "groundDc", Port::plain(Conductor::Gnd));
		}
		Some(distributor) => battery_onto_distributor(&mut net, input, distributor),
	}

	alternator_wires(&mut net, input, has_distributor);
	solar_wires(&mut net, input, has_distributor);
	shore_wires(&mut net, input);
	acdc_wires(&mut net, input, has_distributor);
	inverter_wires(&mut net, input, has_distributor, return_node, return_port);
	load_wires(&mut net, input, has_distributor);
	ac_load_wires(&mut net, input);

	net.sort_ways();
	Netlist { instances: net.instances, edges: net.edges }
}

fn monitor_wires(net: &mut Builder, parts: &Parts) {
	net.wire("shunt-sense", "shunt", dc_pos(Hint::Sense), "bank", dc_pos(Hint::Takeoff));
	if parts.monitor.is_none() {
		return;
	}
	let Some(link) = parts.monitor_link else { return };
	let conductor = match link {
		MonitorLink::VeDirect => Conductor::VeDirect,
		MonitorLink::Sig => Conductor::Sig,
	};
	net.optional_wire("monitor-data", "shunt", Port::plain(conductor), "monitor", Port::plain(conductor));
}

fn battery_onto_distributor(net: &mut Builder, input: &NetlistInput, distributor: &PlanDistributor) {
	let parts = input.parts;
	let bank = input.bank;
	let feed = distributor.feed.as_ref();
	let fused_feed = feed.is_some_and(|feed| feed.fused);
	let strings = distributor.strings;
	let bus_node = if feed.is_some() { Role::DistributorFeed.id().to_owned() } else { distributor_name(1) };

	for string in 1..=strings {
		net.instance(numbered("bank", string), Role::Bank, &bank.component_id, Some(&bank.model_id));
		if !fused_feed {
			net.instance(numbered("mainFuse", string), Role::MainFuse, &input.main_fuse.component_id, input.main_fuse.model_id.as_deref());
		}
		net.instance(numbered("mainIsolator", string), Role::MainIsolator, &parts.isolator.component_id, parts.isolator.model_id.as_deref());
	}
	let feed_units = feed.map_or(0, |feed| feed.units);
	if let Some(feed) = feed {
		for unit in 1..=feed.units {
			net.instance(numbered("distributorFeed", unit), Role::DistributorFeed, &feed.component_id, feed.model_id.as_deref());
		}
	}
	for unit in 1..=distributor.units {
		net.instance(distributor_name(unit), Role::Distributor, &distributor.component_id, Some(&distributor.model_id));
	}
	for unit in 1..feed_units.max(1) {
		net.bus_joint(numbered("distributorFeed", unit), numbered("distributorFeed", unit + 1));
	}
	if feed_units >= 1 {
		net.bus_joint(numbered("distributorFeed", feed_units.max(1)), distributor_name(1));
	}
	for unit in 1..distributor.units {
		net.bus_joint(distributor_name(unit), distributor_name(unit + 1));
	}
	net.part(Role::GroundDc, &parts.ground);

	let connections = feed.map_or(1, |feed| feed.connections.max(1));
	let units = feed_units.max(1);
	// Strings share out across the feed units' connections, in order.
	let landing = |string: u32, conductor: Conductor| -> (String, Port) {
		if feed.is_none() {
			return (bus_node.clone(), Port::hinted(conductor, Hint::Bus));
		}
		let index = string - 1;
		let unit = (index / connections) % units + 1;
		let slot = index % connections + 1;
		(numbered("distributorFeed", unit), Port::hinted(conductor, Hint::BatterySide).at_slot(slot))
	};

	for string in 1..=strings {
		let (bank_name, fuse, isolator) = (numbered("bank", string), numbered("mainFuse", string), numbered("mainIsolator", string));
		if fused_feed {
			net.wire("battery-positive", bank_name, dc_pos(Hint::Takeoff), isolator.clone(), dc_pos(Hint::In));
		} else {
			net.wire("battery-positive", bank_name, dc_pos(Hint::Takeoff), fuse.clone(), dc_pos(Hint::In));
			net.wire("battery-positive", fuse, dc_pos(Hint::Out), isolator.clone(), dc_pos(Hint::In));
		}
		let (node, port) = landing(string, Conductor::DcPos);
		net.wire("battery-positive", isolator, dc_pos(Hint::Out), node, port);
	}

	if input.spec.monitoring {
		net.part(Role::Shunt, &parts.shunt);
		if let Some(monitor) = &parts.monitor {
			net.part(Role::Monitor, monitor);
		}
		for string in 1..=strings {
			net.wire("battery-negative", numbered("bank", string), dc_neg(Hint::Takeoff), "shunt", dc_neg(Hint::BatterySide));
		}
		let (node, port) = landing(1, Conductor::DcNeg);
		net.wire("battery-negative", "shunt", dc_neg(Hint::LoadSide), node, port);
		monitor_wires(net, parts);
	} else {
		for string in 1..=strings {
			let (node, port) = landing(string, Conductor::DcNeg);
			net.wire("battery-negative", numbered("bank", string), dc_neg(Hint::Takeoff), node, port);
		}
	}
	net.wire("dc-ground", distributor_name(1), Port::plain(Conductor::Gnd), "groundDc", Port::plain(Conductor::Gnd));
}

fn alternator_wires(net: &mut Builder, input: &NetlistInput, has_distributor: bool) {
	let Some(plan) = input.alternator else { return };
	let parts = input.parts;
	net.rated(Role::Alternator, &plan.alternator);
	net.part(Role::StarterBattery, &parts.starter_battery);
	net.part(Role::DcdcInFuse, &parts.branch_fuse);
	net.rated(Role::Dcdc, &plan.dcdc);
	if !has_distributor {
		net.part(Role::DcdcOutFuse, &parts.branch_fuse);
	}
	let (plain_pos, plain_neg) = (Port::plain(Conductor::DcPos), Port::plain(Conductor::DcNeg));
	net.wire("alternator-positive", "alternator", plain_pos, "starterBattery", plain_pos);
	net.wire("alternator-negative", "alternator", plain_neg, "starterBattery", plain_neg);
	net.wire("starter-positive", "starterBattery", plain_pos, "dcdcInFuse", dc_pos(Hint::In));
	net.wire("starter-positive", "dcdcInFuse", dc_pos(Hint::Out), "dcdc", dc_pos(Hint::In));
	if !plan.shared_negative {
		net.wire("starter-negative", "starterBattery", plain_neg, "dcdc", dc_neg(Hint::In));
	} else if has_distributor {
		let bus = input.distributor.and_then(|d| d.feed.as_ref()).map_or_else(|| distributor_name(1), |_| "distributorFeed".to_owned());
		net.wire("starter-negative", "starterBattery", plain_neg, bus, dc_neg(Hint::Bus));
	} else {
		net.wire("starter-negative", "starterBattery", plain_neg, "busNeg", plain_neg);
	}
	if has_distributor {
		net.device_on_way(("dcdc-positive", "dcdc-negative"), 1, ("dcdc", dc_pos(Hint::Out)), ("dcdc", dc_neg(Hint::Out)));
	} else {
		net.wire("dcdc-positive", "dcdc", dc_pos(Hint::Out), "dcdcOutFuse", dc_pos(Hint::In));
		net.wire("dcdc-positive", "dcdcOutFuse", dc_pos(Hint::Out), "busPos", plain_pos);
		net.wire("dcdc-negative", "dcdc", dc_neg(Hint::Out), "busNeg", plain_neg);
	}
	net.optional_wire("dcdc-ground", "dcdc", Port::plain(Conductor::Gnd), "groundDc", Port::plain(Conductor::Gnd));
}

fn solar_wires(net: &mut Builder, input: &NetlistInput, has_distributor: bool) {
	let Some(solar) = input.solar else { return };
	let parts = input.parts;
	let takeoff = |conductor| Port::hinted(conductor, Hint::Takeoff);
	let inp = |conductor| Port::hinted(conductor, Hint::In);
	let out = |conductor| Port::hinted(conductor, Hint::Out);

	if let Some(on_inverter) = solar.on_inverter {
		for input_number in 1..=on_inverter.inputs {
			let array = numbered("array", input_number);
			let breaker = numbered("pvBreaker", input_number);
			net.instance(array.clone(), Role::Array, &solar.array.component_id, Some(&solar.array.model_id));
			net.instance(breaker.clone(), Role::PvBreaker, &parts.pv_breaker.component_id, parts.pv_breaker.model_id.as_deref());
			for (conductor, wire) in [(Conductor::PvPos, "pv-positive"), (Conductor::PvNeg, "pv-negative")] {
				net.wire(wire, array.clone(), takeoff(conductor), breaker.clone(), inp(conductor));
				net.wire(wire, breaker.clone(), out(conductor), "inverter", Port::plain(conductor).at_slot(input_number));
			}
		}
		return;
	}

	net.instance("array", Role::Array, &solar.array.component_id, Some(&solar.array.model_id));
	net.part(Role::PvBreaker, &parts.pv_breaker);
	let controller = match &solar.mppt {
		Some(mppt) => {
			net.instance("mppt", Role::Mppt, &mppt.component_id, Some(&mppt.model_id));
			if !has_distributor {
				net.part(Role::MpptBreaker, &parts.dc_breaker);
			}
			"mppt"
		}
		// The array lands on the combined charger.
		None => "dcdc",
	};
	net.wire("pv-positive", "array", takeoff(Conductor::PvPos), "pvBreaker", inp(Conductor::PvPos));
	net.wire("pv-negative", "array", takeoff(Conductor::PvNeg), "pvBreaker", inp(Conductor::PvNeg));
	net.wire("pv-positive", "pvBreaker", out(Conductor::PvPos), controller, Port::plain(Conductor::PvPos));
	net.wire("pv-negative", "pvBreaker", out(Conductor::PvNeg), controller, Port::plain(Conductor::PvNeg));
	if solar.mppt.is_none() {
		return;
	}
	if has_distributor {
		net.isolated_on_way(("mppt-positive", "mppt-negative"), 0, ("mpptIsolator", Role::MpptIsolator, &parts.isolator), ("mppt", dc_pos(Hint::BatterySide)), ("mppt", dc_neg(Hint::BatterySide)));
	} else {
		net.wire("mppt-positive", "mppt", dc_pos(Hint::BatterySide), "mpptBreaker", dc_pos(Hint::In));
		net.wire("mppt-positive", "mpptBreaker", dc_pos(Hint::Out), "busPos", Port::plain(Conductor::DcPos));
		net.wire("mppt-negative", "mppt", dc_neg(Hint::BatterySide), "busNeg", Port::plain(Conductor::DcNeg));
	}
	net.optional_wire("mppt-ground", "mppt", Port::plain(Conductor::Gnd), "groundDc", Port::plain(Conductor::Gnd));
}

fn shore_wires(net: &mut Builder, input: &NetlistInput) {
	let parts = input.parts;
	match input.topology {
		AcTopology::None => return,
		AcTopology::InverterOnly => {
			net.part(Role::GroundAc, &parts.ground);
			return;
		}
		_ => {}
	}
	net.part(Role::GroundAc, &parts.ground);
	net.part(Role::ShoreInlet, &parts.shore_inlet);
	net.part(Role::ShoreConsumerUnit, &parts.consumer_unit);
	if let Some(source) = &parts.shore_source {
		net.part(Role::ShoreSource, source);
		for conductor in AC_CONDUCTORS {
			net.wire("shore-supply", "shoreSource", Port::plain(conductor), "shoreInlet", Port::hinted(conductor, Hint::In));
			net.wire("shore-supply", "shoreInlet", Port::hinted(conductor, Hint::Out), "shoreConsumerUnit", Port::hinted(conductor, Hint::In));
		}
	} else {
		for conductor in AC_CONDUCTORS {
			net.wire("shore-supply", "shoreInlet", Port::plain(conductor), "shoreConsumerUnit", Port::hinted(conductor, Hint::In));
		}
	}
	net.wire("shore-earth", "shoreConsumerUnit", Port::plain(Conductor::Gnd), "groundAc", Port::plain(Conductor::Gnd));
}

fn acdc_wires(net: &mut Builder, input: &NetlistInput, has_distributor: bool) {
	let Some(acdc) = input.acdc else { return };
	let parts = input.parts;
	net.rated(Role::Acdc, acdc);
	if !has_distributor {
		net.part(Role::AcdcFuse, &parts.branch_fuse);
	}
	for conductor in AC_CONDUCTORS {
		net.wire("charger-supply", "shoreConsumerUnit", Port::hinted(conductor, Hint::Out).at_slot(1), "acdc", Port::plain(conductor));
	}
	let (plain_pos, plain_neg) = (Port::plain(Conductor::DcPos), Port::plain(Conductor::DcNeg));
	if has_distributor {
		net.device_on_way(("charger-positive", "charger-negative"), 4, ("acdc", plain_pos), ("acdc", plain_neg));
	} else {
		net.wire("charger-positive", "acdc", plain_pos, "acdcFuse", dc_pos(Hint::In));
		net.wire("charger-positive", "acdcFuse", dc_pos(Hint::Out), "busPos", plain_pos);
		net.wire("charger-negative", "acdc", plain_neg, "busNeg", plain_neg);
	}
	net.optional_wire("charger-ground", "acdc", Port::plain(Conductor::Gnd), "groundDc", Port::plain(Conductor::Gnd));
}

fn inverter_wires(net: &mut Builder, input: &NetlistInput, has_distributor: bool, return_node: &str, return_port: Port) {
	let Some(inverter) = input.inverter else { return };
	let parts = input.parts;
	let (plain_pos, plain_neg) = (Port::plain(Conductor::DcPos), Port::plain(Conductor::DcNeg));
	net.instance("inverter", Role::Inverter, &inverter.component_id, Some(&inverter.model_id));
	let no_bus = input.no_dc_bus;
	if !has_distributor {
		net.part(Role::InvFuse, &parts.branch_fuse);
		if !no_bus {
			net.part(Role::InvIsolator, &parts.isolator);
		}
	}
	net.part(Role::AcConsumerUnit, &parts.consumer_unit);
	net.part(Role::Socket, &parts.socket);
	if no_bus {
		net.wire("inverter-positive", "mainIsolator", dc_pos(Hint::Out), "invFuse", dc_pos(Hint::In));
		net.wire("inverter-positive", "invFuse", dc_pos(Hint::Out), "inverter", plain_pos);
		net.wire("inverter-negative", "inverter", plain_neg, return_node, return_port);
	} else if has_distributor {
		net.isolated_on_way(("inverter-positive", "inverter-negative"), 3, ("invIsolator", Role::InvIsolator, &parts.isolator), ("inverter", plain_pos), ("inverter", plain_neg));
	} else {
		net.wire("inverter-positive", "busPos", plain_pos, "invIsolator", dc_pos(Hint::In));
		net.wire("inverter-positive", "invIsolator", dc_pos(Hint::Out), "invFuse", dc_pos(Hint::In));
		net.wire("inverter-positive", "invFuse", dc_pos(Hint::Out), "inverter", plain_pos);
		net.wire("inverter-negative", "inverter", plain_neg, return_node, return_port);
	}
	net.optional_wire("inverter-ground", "inverter", Port::plain(Conductor::Gnd), "groundAc", Port::plain(Conductor::Gnd));
	if input.topology == AcTopology::InverterCharger {
		let second_input = input.inverter_has_builtin_pv && parts.shore_source.is_some();
		for conductor in AC_CONDUCTORS {
			let to = Port::hinted(conductor, Hint::AcIn);
			let to = if second_input { to.at_slot(2) } else { to };
			net.wire("inverter-supply", "shoreConsumerUnit", Port::hinted(conductor, Hint::Out).at_slot(1), "inverter", to);
		}
	}
	for conductor in AC_CONDUCTORS {
		net.wire("inverter-output", "inverter", Port::hinted(conductor, Hint::AcOut), "acConsumerUnit", Port::hinted(conductor, Hint::In));
	}
	for conductor in AC_CONDUCTORS {
		net.wire("socket-circuit", "acConsumerUnit", Port::hinted(conductor, Hint::Out).at_slot(1), "socket", Port::plain(conductor));
	}
	net.wire("ac-earth", "acConsumerUnit", Port::plain(Conductor::Gnd), "groundAc", Port::plain(Conductor::Gnd));
	if !inverter.bonds_neutral_internally {
		net.wire("neutral-earth-bond", "inverter", Port::hinted(Conductor::N, Hint::AcOut), "groundAc", Port::plain(Conductor::Gnd));
	}
}

fn load_wires(net: &mut Builder, input: &NetlistInput, has_distributor: bool) {
	let parts = input.parts;
	let converter = input.converter;
	let groups = LoadGroups::new(input.spec, input.loads);
	let (plain_pos, plain_neg) = (Port::plain(Conductor::DcPos), Port::plain(Conductor::DcNeg));

	if groups.needs_fuse_box {
		let way = has_distributor.then(|| net.take_way(2));
		if way.is_none() {
			net.part(Role::LoadsBreaker, &parts.dc_breaker);
		}
		net.part(Role::FuseBox, &parts.fuse_box);
		let supply = if let Some(way) = &way {
			net.part(Role::LoadsIsolator, &parts.isolator);
			net.wire("loads-positive", way.node.clone(), dc_pos(Hint::Out).at_slot(way.slot), "loadsIsolator", dc_pos(Hint::In));
			"loadsIsolator"
		} else {
			net.wire("loads-positive", "busPos", plain_pos, "loadsBreaker", dc_pos(Hint::In));
			"loadsBreaker"
		};
		let (return_node, return_port) = match &way {
			Some(way) => (way.node.clone(), dc_neg(Hint::Out).at_slot(way.slot)),
			None => ("busNeg".to_owned(), plain_neg),
		};
		if let Some(converter) = converter {
			net.rated(Role::LoadsConverter, converter);
			net.wire("loads-positive", supply, dc_pos(Hint::Out), "loadsConverter", dc_pos(Hint::In));
			net.wire("loads-negative", "loadsConverter", dc_neg(Hint::In), return_node, return_port);
			net.wire("converted-positive", "loadsConverter", dc_pos(Hint::Out), "fuseBox", dc_pos(Hint::In));
			net.wire("converted-negative", "fuseBox", dc_neg(Hint::In), "loadsConverter", dc_neg(Hint::Out));
			net.optional_wire("converter-ground", "loadsConverter", Port::plain(Conductor::Gnd), "groundDc", Port::plain(Conductor::Gnd));
		} else {
			net.wire("loads-positive", supply, dc_pos(Hint::Out), "fuseBox", dc_pos(Hint::In));
			net.wire("loads-negative", "fuseBox", dc_neg(Hint::In), return_node, return_port);
		}
	}

	for number in 2..=groups.fuse_boxes {
		let box_name = numbered("fuseBox", number);
		net.instance(box_name.clone(), Role::FuseBox, &parts.fuse_box.component_id, parts.fuse_box.model_id.as_deref());
		if converter.is_some() {
			net.wire("converted-positive", "loadsConverter", dc_pos(Hint::Out), box_name.clone(), dc_pos(Hint::In));
			net.wire("converted-negative", box_name, dc_neg(Hint::In), "loadsConverter", dc_neg(Hint::Out));
		} else if has_distributor {
			let isolator = numbered("loadsIsolator", number);
			net.isolated_on_way(("loads-positive", "loads-negative"), 2, (&isolator, Role::LoadsIsolator, &parts.isolator), (&box_name, dc_pos(Hint::In)), (&box_name, dc_neg(Hint::In)));
		} else {
			let breaker = numbered("loadsBreaker", number);
			net.instance(breaker.clone(), Role::LoadsBreaker, &parts.dc_breaker.component_id, parts.dc_breaker.model_id.as_deref());
			net.wire("loads-positive", "busPos", plain_pos, breaker.clone(), dc_pos(Hint::In));
			net.wire("loads-positive", breaker, dc_pos(Hint::Out), box_name.clone(), dc_pos(Hint::In));
			net.wire("loads-negative", box_name, dc_neg(Hint::In), "busNeg", plain_neg);
		}
	}

	for (index, load) in groups.small.iter().enumerate() {
		let index = index as u32;
		let box_name = numbered("fuseBox", index / 10 + 1);
		net.load(load);
		let slot = index % 10 + 1;
		net.wire("load-positive", load.instance_id.clone(), plain_pos, box_name.clone(), dc_pos(Hint::Way).at_slot(slot));
		net.wire("load-negative", load.instance_id.clone(), plain_neg, box_name, dc_neg(Hint::Way).at_slot(slot));
	}

	let (source_pos, source_neg, source_hint) = if converter.is_some() { ("loadsConverter", "loadsConverter", Some(Hint::Out)) } else { ("busPos", "busNeg", None) };
	let mut breakers = 0;
	let mut isolators = 0;
	for load in &groups.big {
		net.load(load);
		if converter.is_none() && has_distributor {
			isolators += 1;
			let isolator = numbered("loadIsolator", isolators);
			net.isolated_on_way(
				("load-positive", "load-negative"),
				2,
				(&isolator, Role::LoadIsolator, &parts.isolator),
				(&load.instance_id, plain_pos),
				(&load.instance_id, plain_neg),
			);
		} else {
			breakers += 1;
			let breaker = numbered("loadBreaker", breakers);
			let moved = net.instances.pop();
			net.instance(breaker.clone(), Role::LoadBreaker, &parts.dc_breaker.component_id, parts.dc_breaker.model_id.as_deref());
			net.instances.extend(moved);
			net.wire("load-positive", source_pos, Port::new(Conductor::DcPos, source_hint), breaker.clone(), dc_pos(Hint::In));
			net.wire("load-positive", breaker, dc_pos(Hint::Out), load.instance_id.clone(), plain_pos);
			net.wire("load-negative", load.instance_id.clone(), plain_neg, source_neg, Port::new(Conductor::DcNeg, source_hint));
		}
	}
}

fn ac_load_wires(net: &mut Builder, input: &NetlistInput) {
	let panel = match input.topology {
		AcTopology::None => return,
		AcTopology::AcdcOnly => "shoreConsumerUnit",
		_ => "acConsumerUnit",
	};
	let mut slot = 2;
	for load in input.loads.iter().filter(|load| load.circuit == Circuit::Ac) {
		net.load(load);
		for conductor in AC_CONDUCTORS {
			net.wire("appliance-circuit", panel, Port::hinted(conductor, Hint::Out).at_slot(slot), load.instance_id.clone(), Port::plain(conductor));
		}
		slot += 1;
	}
}
