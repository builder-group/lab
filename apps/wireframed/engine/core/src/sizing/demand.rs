//! What a point in the system feeds along one port type: walking out from it through whatever passes current, adding up what the
//! devices reached draw and supply, with a line saying why for each. A DC-DC converter is looked through to what its far side
//! draws, and a switch's positions are tried one at a time.

use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, HashSet};

use crate::capabilities::key_capabilities;
use crate::component_checks::is_leisure_battery;
use crate::diagram::{DiagramNode, PortRole, Wire};
use crate::diagram_cache::{DiagramView, has_port_type};
use crate::jsinterop::{math_round, number_to_string};
use crate::property_registry::{base_id, concept_number, concept_property, property_number};
use crate::simulation::ratings::{charger_output_rating, dc_input_volts, dcdc_volts, inverter_real_power, is_acdc_charger, is_charge_controller_like, is_dcdc, is_inverter, property_id};
use crate::sizing::cable_demand::{DeviceFigures, converted_current, dcdc_supplies_side, device_label, feeds_devices, fuse_box_own_draw};
use crate::sizing::netlist::{Netlist, find_pv_path_avoiding};
use crate::sizing::walk::{ExclusiveWires, ReachedNode, WalkLimits, WalkOptions, WalkStart, over_switch_positions, walk};
use crate::solar_strings::panel_rated_power;
use crate::spec::component_spec;
use crate::tables::archetypes::Archetype;
use crate::validation::facts::device_current as catalogue_current;
use crate::vehicle_side::is_shunt;
use crate::wire_sizing::SizingBuffers;
use crate::wire_sizing::device_current::{device_current, sized_current};
use crate::wire_sizing::effective_voltage::dc_side_of_port;

/// What a walk's devices come to: totals, why, and which devices, kept separately for sources and loads.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct DeviceTally {
	pub sources: f64,
	pub loads: f64,
	pub source_labels: Vec<String>,
	pub load_labels: Vec<String>,
	pub source_ids: Vec<String>,
	pub load_ids: Vec<String>,
}

impl DeviceTally {
	pub fn add_source(&mut self, node: &DiagramNode, amount: f64, label: String) {
		self.sources += amount;
		self.source_labels.push(label);
		self.source_ids.push(node.id.clone());
	}

	pub fn add_load(&mut self, node: &DiagramNode, amount: f64, label: String) {
		self.loads += amount;
		self.load_labels.push(label);
		self.load_ids.push(node.id.clone());
	}

	pub fn absorb(&mut self, other: DeviceTally) {
		self.sources += other.sources;
		self.loads += other.loads;
		self.source_labels.extend(other.source_labels);
		self.load_labels.extend(other.load_labels);
		self.source_ids.extend(other.source_ids);
		self.load_ids.extend(other.load_ids);
	}

	/// For alternatives that can't all be true at once: the most any of them supplies and the most any draws, each with its
	/// reasons. Those can come from different alternatives. The first wins a tie.
	pub fn worst_of(alternatives: Vec<DeviceTally>) -> DeviceTally {
		let strongest = |amount: fn(&DeviceTally) -> f64| {
			let mut best = 0;
			for (position, alternative) in alternatives.iter().enumerate() {
				if amount(alternative) > amount(&alternatives[best]) {
					best = position;
				}
			}
			best
		};
		let source = strongest(|tally| tally.sources);
		let load = strongest(|tally| tally.loads);
		let (source, load) = (&alternatives[source], &alternatives[load]);
		DeviceTally {
			sources: source.sources,
			loads: load.loads,
			source_labels: source.source_labels.clone(),
			load_labels: load.load_labels.clone(),
			source_ids: source.source_ids.clone(),
			load_ids: load.load_ids.clone(),
		}
	}

	/// The later alternative only replaces an earlier one that comes to strictly less.
	fn or_better(best: Option<DeviceTally>, next: DeviceTally) -> Option<DeviceTally> {
		match best {
			Some(best) if best.loads + best.sources >= next.loads + next.sources => Some(best),
			_ => Some(next),
		}
	}
}

/// How a device's own current is read.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum CurrentReading {
	/// `RATED_CURRENT` and the like, as the catalogue gives them.
	Catalogue,
	/// Sized under these buffers, with assumptions for what a part doesn't say.
	Sized(SizingBuffers),
	/// Sized under these buffers, not counting anything assumed.
	SizedStatedOnly(SizingBuffers),
}

impl CurrentReading {
	pub fn current(&self, node: &DiagramNode, voltage: f64) -> Option<f64> {
		match self {
			CurrentReading::Catalogue => catalogue_current(node, voltage),
			CurrentReading::Sized(buffers) => sized_current(node, voltage, buffers.continuous).map(|current| current.amps),
			CurrentReading::SizedStatedOnly(buffers) => sized_current(node, voltage, buffers.continuous).filter(|current| !current.is_assumed).map(|current| current.amps),
		}
	}
}

/// Where to look from, and how.
#[derive(Clone, Copy, Debug)]
pub struct DemandQuery<'q> {
	pub reading: CurrentReading,
	/// The wire arrived by: it's left out, and only what the port it lands on connects to counts.
	pub arrival_wire: Option<usize>,
	pub port_type: &'q str,
	pub voltage: f64,
	pub node: usize,
}

/// The most positions of switches tried on one look.
pub const SWITCH_POSITION_BUDGET: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DeviceClass {
	Excluded,
	PassesThrough,
	InverterCharger,
	Converter,
	Silent,
	Generator,
	PowerSystem,
	Charger,
	Inverter,
	Load,
	FlowLoad,
	SharedBoard,
}

fn classify(netlist: &Netlist<'_>, node: &DiagramNode, query: &DemandQuery<'_>) -> DeviceClass {
	let capabilities = key_capabilities(node);
	if is_leisure_battery(node) {
		return DeviceClass::Excluded;
	}
	if query.port_type == "DC+" && capabilities.is_fuse_box && component_spec(node.data.component_id.as_deref().unwrap_or("")).distributor.is_some_and(|board| board.separate_feeds.is_some()) && (feeds_devices(netlist, node) || fuse_box_own_draw(node).is_some()) {
		return DeviceClass::SharedBoard;
	}
	if capabilities.is_busbar || (capabilities.is_dc_fuse_or_breaker && !capabilities.is_fuse_box) || capabilities.is_isolation_switch || is_shunt(node) {
		return DeviceClass::PassesThrough;
	}
	if capabilities.is_inverter_charger {
		return DeviceClass::InverterCharger;
	}
	if is_dcdc(node) {
		return DeviceClass::Converter;
	}
	if capabilities.is_alternator || capabilities.is_marine_engine {
		return DeviceClass::Silent;
	}
	if capabilities.is_dc_generator {
		return DeviceClass::Generator;
	}
	if capabilities.is_alternator_regulator || capabilities.is_wind_turbine || capabilities.is_hydro_generator {
		return DeviceClass::Silent;
	}
	if capabilities.is_integrated_power_system {
		return DeviceClass::PowerSystem;
	}
	if is_charge_controller_like(node, &capabilities) || is_acdc_charger(node, &capabilities) {
		return DeviceClass::Charger;
	}
	if is_inverter(node) {
		return DeviceClass::Inverter;
	}
	if capabilities.is_fuse_box || is_powered_switch_panel(node, query.voltage) {
		return if feeds_devices(netlist, node) { DeviceClass::PassesThrough } else { DeviceClass::Load };
	}
	if capabilities.is_dc_load { DeviceClass::FlowLoad } else { DeviceClass::PassesThrough }
}

/// A switch panel that says it takes current of its own.
pub(crate) fn is_powered_switch_panel(node: &DiagramNode, voltage: f64) -> bool {
	node.archetype_of_component() == Some(Archetype::SwitchPanel) && catalogue_current(node, voltage).is_some_and(|amps| amps > 0.0)
}

struct Classes<'c, 'q> {
	netlist: &'c Netlist<'c>,
	query: &'c DemandQuery<'q>,
	known: RefCell<HashMap<usize, DeviceClass>>,
}

impl Classes<'_, '_> {
	fn of(&self, node: usize) -> DeviceClass {
		if let Some(class) = self.known.borrow().get(&node) {
			return *class;
		}
		let class = classify(self.netlist, &self.netlist.nodes[node], self.query);
		self.known.borrow_mut().insert(node, class);
		class
	}
}

/// What's fed from `query.node`, the wires in `blocked` left out and converters in `looked_through` not looked through again.
pub fn demand_from<'a>(netlist: &Netlist<'a>, query: &DemandQuery<'_>, looked_through: &BTreeSet<usize>, budget: usize, blocked: HashSet<usize>) -> DeviceTally {
	let start_port = query.arrival_wire.and_then(|wire| netlist.own_end(wire, query.node)).map(|end| end.port_id);
	let mut blocked = blocked;
	if let Some(wire) = query.arrival_wire {
		blocked.insert(wire);
	}
	let classes = Classes { netlist, query, known: RefCell::new(HashMap::new()) };
	let options = WalkOptions { port_type: Some(query.port_type), respect_switches: true, ..WalkOptions::default() };
	let start = [WalkStart { node: query.node, port_id: start_port }];
	let mut explore = |blocked: &HashSet<usize>| -> (DeviceTally, Vec<ExclusiveWires>) {
		let mut carry_on = |node: usize| classes.of(node) == DeviceClass::PassesThrough;
		let walked = walk(netlist, &start, &options, blocked, &mut carry_on, WalkLimits::default());
		let mut tally = DeviceTally::default();
		for reached in &walked.reached {
			let look = Look { netlist, query, looked_through, budget, blocked, classes: &classes, depth: &walked.depth };
			look.add_device(&mut tally, reached);
		}
		(tally, walked.exclusive)
	};
	over_switch_positions(&blocked, budget, &mut explore, &DeviceTally::worst_of)
}

struct Look<'l, 'a, 'q> {
	netlist: &'l Netlist<'a>,
	query: &'l DemandQuery<'q>,
	looked_through: &'l BTreeSet<usize>,
	budget: usize,
	blocked: &'l HashSet<usize>,
	classes: &'l Classes<'l, 'q>,
	depth: &'l HashMap<usize, usize>,
}

impl Look<'_, '_, '_> {
	fn add_device(&self, tally: &mut DeviceTally, reached: &ReachedNode<'_>) {
		let query = self.query;
		let node = &self.netlist.nodes[reached.node];
		let name = device_label(node);
		let voltage = query.voltage;
		match self.classes.of(reached.node) {
			DeviceClass::PassesThrough => {
				if key_capabilities(node).is_fuse_box
					&& let Some(own_draw) = fuse_box_own_draw(node)
				{
					tally.add_load(node, own_draw, format!("{name} (own draw): {}A", number_to_string(own_draw)));
				}
			}
			DeviceClass::InverterCharger => {
				add_inverter_load(tally, node, &name, query);
				let view = self.netlist.view();
				if let Some(figures) = charging_figures(node, voltage, Some(view))
					&& figures.amount > 0.0
				{
					tally.add_source(node, figures.amount, format!("{name} ({}): {}A", figures.description(), figures.amount_text()));
				}
			}
			DeviceClass::Converter => {
				let best = reached.arrivals.iter().fold(None, |best, arrival| DeviceTally::or_better(best, self.converter_from(reached.node, arrival.wire, &name)));
				if let Some(best) = best {
					tally.absorb(best);
				}
			}
			DeviceClass::Generator => {
				if let Some(amps) = query.reading.current(node, voltage).filter(|amps| *amps > 0.0) {
					tally.add_source(node, amps, format!("{name}: {}A", number_to_string(amps)));
				}
			}
			DeviceClass::PowerSystem => {
				let best = reached.arrivals.iter().fold(None, |best, arrival| DeviceTally::or_better(best, power_system_from(node, arrival.port_id, &name)));
				if let Some(best) = best {
					tally.absorb(best);
				}
			}
			DeviceClass::Charger => {
				if let Some(amps) = query.reading.current(node, voltage).filter(|amps| *amps != 0.0) {
					tally.add_source(node, amps, format!("{name}: {}A", number_to_string(amps)));
				}
			}
			DeviceClass::Inverter => add_inverter_load(tally, node, &name, query),
			DeviceClass::Load => {
				let amps = match query.reading {
					CurrentReading::Sized(buffers) | CurrentReading::SizedStatedOnly(buffers) if key_capabilities(node).is_fuse_box => device_current(node, voltage, buffers.continuous, false).map(|current| current.amps),
					reading => reading.current(node, voltage),
				};
				if let Some(amps) = amps.filter(|amps| *amps != 0.0) {
					tally.add_load(node, amps, format!("{name}: {}A", number_to_string(amps)));
				}
			}
			DeviceClass::FlowLoad => {
				if let Some(amps) = query.reading.current(node, voltage).filter(|amps| *amps > 0.0) {
					tally.add_load(node, amps, format!("{name}: {}A", number_to_string(amps)));
				}
			}
			DeviceClass::SharedBoard => tally.absorb(self.shared_board(reached.node, &name)),
			DeviceClass::Excluded | DeviceClass::Silent => {}
		}
	}

	/// A DC-DC converter as seen arriving by one wire: a source if that's the side it feeds, otherwise what its far side draws
	/// brought back through it, or if that isn't known what it says it takes.
	fn converter_from(&self, converter: usize, wire: usize, name: &str) -> DeviceTally {
		let netlist = self.netlist;
		let query = self.query;
		let node = &netlist.nodes[converter];
		let mut tally = DeviceTally::default();
		let supplies = dcdc_supplies_side(netlist, node, Some(wire), query.voltage);
		if !supplies
			&& let (Some(input), Some(output)) = dcdc_volts(node)
			&& input > 0.0
			&& output > 0.0
			&& (input - output).abs() >= 0.5
			&& !self.looked_through.contains(&converter)
			&& feeds_devices(netlist, node)
		{
			let mut looked_through = self.looked_through.clone();
			looked_through.insert(converter);
			let beyond = DemandQuery { reading: query.reading, arrival_wire: Some(wire), port_type: query.port_type, voltage: output, node: converter };
			let downstream = demand_from(netlist, &beyond, &looked_through, SWITCH_POSITION_BUDGET, HashSet::new());
			let counts = match query.reading {
				CurrentReading::Sized(buffers) => {
					let stated = DemandQuery { reading: CurrentReading::SizedStatedOnly(buffers), ..beyond };
					!(demand_from(netlist, &stated, &looked_through, SWITCH_POSITION_BUDGET, HashSet::new()).loads <= 0.0)
				}
				_ => true,
			};
			if counts && downstream.loads > 0.0 {
				let amount = math_round(output * downstream.loads / (input * 0.87) * 10.0) / 10.0;
				if amount > 0.0 {
					tally.loads += amount;
					tally.load_labels.push(format!(
						"{name} (look-through {}V→{}V, downstream {}A @ {}V): {}A @ {}V",
						number_to_string(input),
						number_to_string(output),
						number_to_string(math_round(downstream.loads * 10.0) / 10.0),
						number_to_string(output),
						number_to_string(amount),
						number_to_string(input)
					));
					tally.load_ids.extend(downstream.load_ids);
					return tally;
				}
			}
		}
		if let Some(side) = converter_on_wire(node, &netlist.wires[wire], query.voltage)
			&& side.amount > 0.0
		{
			let text = match side.note {
				Some(note) => note,
				None => format!("{}A", number_to_string(math_round(side.amount * 10.0) / 10.0)),
			};
			let label = format!("{name}: {text}");
			if supplies {
				tally.add_source(node, side.amount, label);
			} else {
				tally.add_load(node, side.amount, label);
			}
		}
		tally
	}

	/// A board fed from more than one place shares out what it feeds: each feed that's on this side of the walk carries its part.
	fn shared_board(&self, board: usize, name: &str) -> DeviceTally {
		let netlist = self.netlist;
		let query = self.query;
		let node = &netlist.nodes[board];
		let feeds: Vec<Vec<usize>> = node
			.ports
			.iter()
			.filter(|port| has_port_type(port, "DC+") && port.role == Some(PortRole::In))
			.map(|port| netlist.wires_at(board).iter().copied().filter(|&wire| netlist.own_end(wire, board).is_some_and(|end| end.port_id == port.id)).collect::<Vec<usize>>())
			.filter(|wires| !wires.is_empty())
			.collect();
		let total_feeds = feeds.len();
		let feeds_here = feeds
			.iter()
			.filter(|wires| {
				wires.iter().any(|&wire| {
					if self.blocked.contains(&wire) {
						return false;
					}
					let Some(far) = netlist.far_end(wire, board) else { return false };
					far.node == query.node || (self.depth.contains_key(&far.node) && self.classes.of(far.node) == DeviceClass::PassesThrough)
				})
			})
			.count();
		let own_wires: HashSet<usize> = feeds.iter().flatten().copied().collect();
		let beyond = DemandQuery { reading: query.reading, arrival_wire: None, port_type: query.port_type, voltage: query.voltage, node: board };
		let mut downstream = demand_from(netlist, &beyond, self.looked_through, self.budget, own_wires);
		if let Some(own_draw) = fuse_box_own_draw(node) {
			downstream.add_load(node, own_draw, format!("{name} (own draw): {}A", number_to_string(own_draw)));
		}
		if total_feeds <= feeds_here {
			return downstream;
		}
		let share = feeds_here as f64 / total_feeds as f64;
		let shared_loads = downstream.loads * share;
		let mut load_labels = vec![format!(
			"{name}: {}A shared across its {total_feeds} feeds, {feeds_here} of them here = {}A",
			number_to_string(math_round(downstream.loads * 100.0) / 100.0),
			number_to_string(math_round(shared_loads * 100.0) / 100.0)
		)];
		load_labels.extend(downstream.load_labels.iter().map(|label| format!("  {label}")));
		DeviceTally { sources: share * downstream.sources, loads: shared_loads, source_labels: downstream.source_labels, load_labels, source_ids: downstream.source_ids, load_ids: downstream.load_ids }
	}
}

/// An inverter's load, by its power if it states one.
fn add_inverter_load(tally: &mut DeviceTally, node: &DiagramNode, name: &str, query: &DemandQuery<'_>) {
	let volts = dc_input_volts(node).filter(|volts| *volts != 0.0).unwrap_or(query.voltage);
	if let Some(watts) = inverter_real_power(node).filter(|watts| *watts != 0.0) {
		let amps = (watts / volts * 1.1).ceil();
		tally.add_load(node, amps, format!("{name}: {}W ÷ {}V × 1.1 = {}A", number_to_string(watts), number_to_string(volts), number_to_string(amps)));
	} else if let Some(amps) = query.reading.current(node, volts).filter(|amps| *amps != 0.0) {
		tally.add_load(node, amps, format!("{name}: {}A", number_to_string(amps)));
	}
}

/// An all-in-one power system: reached on its charger input it takes charge, reached on an output its battery supplies.
fn power_system_from(node: &DiagramNode, port_id: &str, name: &str) -> DeviceTally {
	let mut tally = DeviceTally::default();
	let Some(port) = node.ports.iter().find(|port| port.id == port_id) else { return tally };
	match port.role {
		None => {}
		Some(PortRole::In) => {
			if let Some(amps) = concept_number(&node.data.properties, "CHARGER_OUTPUT_CURRENT", false, None).filter(|amps| *amps > 0.0) {
				tally.add_load(node, amps, format!("{name} (charging its internal battery): {}A", number_to_string(amps)));
			}
		}
		Some(PortRole::Out | PortRole::Load | PortRole::Bat) => {
			if let Some(amps) = concept_number(&node.data.properties, "BATTERY_MAX_DISCHARGE", false, None).filter(|amps| *amps > 0.0) {
				tally.add_source(node, amps, format!("{name} (internal battery): {}A", number_to_string(amps)));
			}
		}
		Some(_) => {}
	}
	tally
}

/// What a converter carries on one of its sides, and how that was arrived at when it isn't simply its current.
pub struct ConverterSide {
	pub amount: f64,
	pub note: Option<String>,
	/// How a fuse's working puts it: `note`, or else the current, marked if it's the output of a converter that changes voltage.
	pub text: String,
}

/// `is_output` is which side, if known.
fn converter_side(node: &DiagramNode, is_output: Option<bool>, voltage: f64) -> Option<ConverterSide> {
	let rated = catalogue_current(node, voltage).filter(|amps| *amps > 0.0)?;
	let plain = ConverterSide { amount: rated, note: None, text: format!("{}A", number_to_string(rated)) };
	let (Some(is_output), (Some(input), Some(output))) = (is_output, dcdc_volts(node)) else { return Some(plain) };
	if is_output {
		return Some(if (input - output).abs() >= 0.5 { ConverterSide { text: format!("{}A out", number_to_string(rated)), ..plain } } else { plain });
	}
	if !(input > 0.0 && output > 0.0) {
		return Some(plain);
	}
	let unlimited = math_round(rated * output / (input * 0.87) * 10.0) / 10.0;
	let converted = converted_current(node, rated, input, output);
	let note = if unlimited > converted {
		format!("{}A in (the model's input limit)", number_to_string(converted))
	} else {
		format!("{}A in ({}V × {}A ÷ ({}V × {}))", number_to_string(converted), number_to_string(output), number_to_string(rated), number_to_string(input), number_to_string(0.87))
	};
	Some(ConverterSide { amount: converted, text: note.clone(), note: Some(note) })
}

/// A converter's current on the side a wire reaches it: the side at this voltage, or the side its port is marked. If the port
/// says something else, the larger of the two.
pub fn converter_on_wire(node: &DiagramNode, wire: &Wire, voltage: f64) -> Option<ConverterSide> {
	let own_port = if wire.source_node_id == node.id { &wire.source_port_id } else { &wire.target_port_id };
	let port = node.ports.iter().find(|port| &port.id == own_port);
	let by_voltage = match dcdc_volts(node) {
		(Some(input), Some(output)) if input > 0.0 && output > 0.0 && voltage > 0.0 && (input - output).abs() >= 0.5 => match ((input - voltage).abs() < 0.5, (output - voltage).abs() < 0.5) {
			(true, false) => Some(false),
			(false, true) => Some(true),
			_ => None,
		},
		_ => None,
	};
	let side = by_voltage.or_else(|| match port.and_then(|port| port.role) {
		Some(PortRole::In) => Some(false),
		Some(PortRole::Out | PortRole::Load | PortRole::Bat) => Some(true),
		_ => None,
	});
	let first = converter_side(node, side, voltage)?;
	let Some(other) = dc_side_of_port(node, port).filter(|other| Some(*other) != side) else { return Some(first) };
	match converter_side(node, Some(other), voltage) {
		Some(second) if second.amount > first.amount => Some(second),
		_ => Some(first),
	}
}

/// What a device with a charger of its own puts in, from which parts.
#[derive(Clone, Debug, PartialEq)]
pub struct ChargingFigures {
	/// Solar counted as well as the charger, and whether what the array supplies limits it.
	pub solar: Option<bool>,
	pub array_watts: f64,
	pub cap: Option<f64>,
	pub charger: f64,
	pub solar_amps: f64,
	pub amount: f64,
}

impl ChargingFigures {
	fn is_limited_by_array(&self) -> bool {
		self.solar == Some(true)
	}

	fn rounded_if_limited(&self, value: f64) -> String {
		number_to_string(if self.is_limited_by_array() { math_round(value) } else { value })
	}

	fn solar_text(&self) -> String {
		if self.is_limited_by_array() {
			format!("solar {}A from its {}W array", self.rounded_if_limited(self.solar_amps), number_to_string(self.array_watts))
		} else {
			format!("solar {}A", number_to_string(self.solar_amps))
		}
	}

	pub fn description(&self) -> String {
		if self.solar.is_none() {
			return "charger".to_string();
		}
		let parts = if self.charger > 0.0 { format!("charger {}A + {}", number_to_string(self.charger), self.solar_text()) } else { self.solar_text() };
		match self.cap {
			Some(cap) => format!("{parts} capped at {}A", number_to_string(cap)),
			None => parts,
		}
	}

	/// The same parts in a fuse's reasons, adding up to the amount.
	pub fn fuse_text(&self) -> String {
		if self.solar.is_none() {
			return format!("Charge Current: {}A", number_to_string(self.amount));
		}
		let prefix = if self.solar == Some(false) { "Solar Charge Current: " } else { "Solar: " };
		let solar = if self.is_limited_by_array() {
			format!("{prefix}{}A from its {}W array", self.rounded_if_limited(self.solar_amps), number_to_string(self.array_watts))
		} else {
			format!("{prefix}{}A", number_to_string(self.solar_amps))
		};
		let parts = if self.charger > 0.0 { format!("Charge Current: {}A + {solar}", number_to_string(self.charger)) } else { solar };
		let cap = self.cap.map_or(String::new(), |cap| format!(", capped at Max Charge Current: {}A", number_to_string(cap)));
		format!("{parts}{cap} = {}A", self.rounded_if_limited(self.amount))
	}

	pub fn amount_text(&self) -> String {
		if self.solar.is_some() { self.rounded_if_limited(self.amount) } else { number_to_string(self.amount) }
	}
}

fn row_by_base_id<'n>(node: &'n DiagramNode, concept: &str) -> Option<f64> {
	let id = property_id(concept);
	node.data.properties.iter().find(|property| base_id(&property.id) == id).and_then(property_number).filter(|amps| *amps > 0.0)
}

/// The panels feeding a controller without going through another controller.
fn array_watts(controller: &DiagramNode, view: DiagramView<'_>) -> Option<f64> {
	let others: BTreeSet<String> = view.nodes.iter().filter(|node| node.id != controller.id && is_charge_controller_like(node, &key_capabilities(node))).map(|node| node.id.clone()).collect();
	let panels: Vec<&DiagramNode> = view.nodes.iter().filter(|node| key_capabilities(node).is_solar_panel && find_pv_path_avoiding(&node.id, &controller.id, view, Some(&others)).is_some()).collect();
	if panels.is_empty() {
		return None;
	}
	panels.iter().try_fold(-0.0, |total, panel| Some(total + panel_rated_power(panel)?))
}

/// A charger's current, and solar on top if it has a controller built in, limited by the panels it can see and any cap it states.
pub fn charging_figures(node: &DiagramNode, voltage: f64, view: Option<DiagramView<'_>>) -> Option<ChargingFigures> {
	let charger = charger_output_rating(node).unwrap_or(0.0);
	let capabilities = key_capabilities(node);
	let solar = is_charge_controller_like(node, &capabilities).then(|| {
		let id = property_id("SOLAR_CHARGE_CURRENT");
		let row = node.data.properties.iter().find(|property| base_id(&property.id) == id)?;
		if concept_property(&node.data.properties, "CHARGER_OUTPUT_CURRENT", false).is_some_and(|charger_row| std::ptr::eq(charger_row, row)) {
			return None;
		}
		property_number(row).filter(|amps| *amps > 0.0)
	});
	let Some(Some(solar)) = solar else {
		return Some(ChargingFigures { solar: None, array_watts: 0.0, cap: None, charger, solar_amps: 0.0, amount: charger });
	};
	let array = view.and_then(|view| array_watts(node, view));
	let volts = dc_input_volts(node).unwrap_or(voltage);
	let solar_amps = match array {
		Some(watts) if volts > 0.0 => {
			let from_array = watts * 1.25 / volts;
			if solar.is_nan() || solar > from_array { from_array } else { solar }
		}
		_ => solar,
	};
	let total = charger + solar_amps;
	let stated_cap = row_by_base_id(node, "MAX_CHARGE_CURRENT");
	let cap = stated_cap.filter(|cap| *cap < total);
	if cap.is_some_and(|cap| cap <= charger) {
		return Some(ChargingFigures { solar: None, array_watts: array.unwrap_or(0.0), cap, charger, solar_amps, amount: charger });
	}
	let limited = array.is_some() && solar > solar_amps;
	Some(ChargingFigures { solar: Some(limited), array_watts: array.unwrap_or(0.0), cap, charger, solar_amps, amount: cap.unwrap_or(total) })
}

/// What `cable_demand` asks of devices, answered from here.
pub struct SizingFigures {
	pub buffers: SizingBuffers,
}

impl DeviceFigures for SizingFigures {
	fn current(&self, node: &DiagramNode, voltage: f64, include_surge: bool) -> Option<f64> {
		device_current(node, voltage, self.buffers.continuous, include_surge).map(|current| current.amps)
	}

	fn declared_voltage(&self, node: &DiagramNode) -> Option<f64> {
		dc_input_volts(node)
	}

	fn own_charging(&self, netlist: &Netlist<'_>, node: &DiagramNode, voltage: f64) -> Option<(f64, String)> {
		let view = netlist.view();
		let figures = charging_figures(node, voltage, Some(view))?;
		Some((figures.amount, figures.description()))
	}
}
