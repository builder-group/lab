//! Turning a diagram node into what the solver works with. A part becomes a set of terminals, with each port assigned to
//! one. Ports on the same terminal are the same electrical point inside that part.

use std::collections::HashMap;

use crate::capabilities::Capabilities;
use crate::diagram::{DiagramNode, Port, PortRole, Wire};
use crate::simulation::board::{self, BoardDevice, DeviceKind};
use crate::simulation::classify::{self, Circuit, NodeKind, OpenPorts};
use crate::simulation::options::NodeChoice;
use crate::simulation::ratings;
use crate::simulation::switch;
use crate::tables::archetypes::Archetype;

/// What a converter's output can give.
#[derive(Clone, Debug, Default)]
pub struct TerminalOutput {
	pub limit: Option<f64>,
	pub fed_by: Vec<u32>,
	pub integrated: bool,
	/// A DC-DC charger whose input and output are the same voltage, on its DC side.
	pub same_voltage: bool,
}

#[derive(Clone, Debug)]
pub struct Terminal {
	pub output: Option<TerminalOutput>,
	pub is_battery_side: bool,
	pub is_input: bool,
	/// `Some(on)` for a load's or source's own switch. `None` when nothing here can switch it.
	pub switched: Option<bool>,
	pub circuit: Circuit,
}

impl Terminal {
	pub fn plain(circuit: Circuit) -> Terminal {
		Terminal { output: None, is_battery_side: false, is_input: false, switched: None, circuit }
	}
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ControlKind {
	Toggle,
	Select,
}

/// A control the UI offers for a part.
#[derive(Clone, Debug)]
pub struct Control {
	pub kind: ControlKind,
	pub positions: Vec<(String, String)>,
	pub settable_amps: bool,
}

impl Control {
	pub fn toggle(settable_amps: bool) -> Control {
		Control { kind: ControlKind::Toggle, positions: vec![("on".into(), "ON".into()), ("off".into(), "OFF".into())], settable_amps }
	}

	pub fn select(positions: Vec<(String, String)>) -> Control {
		Control { kind: ControlKind::Select, positions, settable_amps: false }
	}
}

/// What a device on a board or switch is, for the output.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeviceRole {
	Main,
	Residual,
	Breaker,
	Other,
	SwitchWay,
}

/// A device reported on a node: what it joins, and what can be done with it.
#[derive(Clone, Debug)]
pub struct OutputDevice {
	pub id: String,
	pub label: String,
	/// Points in the node's device tree. Its power is read from the terminals at these.
	pub points: Vec<usize>,
	pub state: Option<String>,
	pub control: Option<Control>,
	pub port_id: Option<String>,
	pub role: DeviceRole,
}

pub struct SimNode<'d> {
	pub node: &'d DiagramNode,
	pub kind: NodeKind,
	pub rated_amps: Option<f64>,
	pub amps: Option<f64>,
	pub dc_rated_amps: Option<f64>,
	pub volts: Option<f64>,
	pub control: Option<Control>,
	pub port_terminals: HashMap<String, usize>,
	pub terminals: Vec<Terminal>,
	pub state: Option<String>,
	pub on: bool,
	/// Its protection has lowered `amps`.
	pub fuse_limited: bool,
	pub hybrid_source: bool,
	pub outlet: bool,
	pub is_breakerlike: bool,
	pub is_plain_distribution: bool,
	pub is_terminal_fuse: bool,
	/// A breaker's rating, by the board port its way comes out of.
	pub port_amps: HashMap<String, f64>,
	pub devices: Vec<OutputDevice>,
	/// The terminals at each point of the device tree.
	pub point_terminals: Vec<Vec<usize>>,
}

impl SimNode<'_> {
	/// One terminal per circuit, shared by all the ports on it.
	pub fn lower_per_circuit(&mut self, ports: &[(&Port, Circuit)], terminal: impl Fn(Circuit) -> Terminal) {
		let mut by_circuit = HashMap::new();
		for (port, circuit) in ports {
			let index = *by_circuit.entry(*circuit).or_insert_with(|| {
				self.terminals.push(terminal(*circuit));
				self.terminals.len() - 1
			});
			self.port_terminals.insert(port.id.clone(), index);
		}
	}

	/// Drops terminals no port is on, keeping the rest in order.
	pub fn drop_unused_terminals(&mut self) {
		let mut used: Vec<usize> = self.port_terminals.values().copied().collect();
		used.sort_unstable();
		used.dedup();
		let renumbered: HashMap<usize, usize> = used.iter().enumerate().map(|(new, old)| (*old, new)).collect();
		self.terminals = used.iter().map(|old| self.terminals[*old].clone()).collect();
		for terminal in self.port_terminals.values_mut() {
			*terminal = renumbered[terminal];
		}
	}
}

/// The system-wide values lowering reads.
pub struct LoweringContext<'d> {
	pub wires: &'d [Wire],
	pub system_volts: f64,
	pub ac_volts: f64,
	pub three_phase: bool,
}

fn has_l3(node: &DiagramNode) -> bool {
	node.ports.iter().any(|port| port.port_type.as_deref() == Some("L3"))
}

/// Ordinals round half away from zero, and a port without one is the first.
pub fn rounded_ordinal(port: &Port) -> u32 {
	port.ordinal.map_or(1, ratings::js_round_to_u32)
}

/// Lowers one node. `open_ports` is what wiring made of this node's OPEN ports.
pub fn lower<'d>(node: &'d DiagramNode, choice: &NodeChoice, device_states: Option<&HashMap<String, String>>, open_ports: &OpenPorts, context: &LoweringContext<'d>) -> SimNode<'d> {
	let capabilities = classify::capabilities(node);
	let is_panel = capabilities.is_solar_panel;
	let ports: Vec<(&Port, Circuit)> = node.ports.iter().filter_map(|port| Some((port, classify::port_circuit(port, is_panel, open_ports)?))).collect();
	let kind = classify::node_kind(node, &capabilities, &ports);
	let archetype = node.effective_archetype();
	let mut sim = SimNode {
		node,
		kind,
		rated_amps: None,
		amps: None,
		dc_rated_amps: None,
		volts: None,
		control: None,
		port_terminals: HashMap::new(),
		terminals: Vec::new(),
		state: None,
		on: true,
		fuse_limited: false,
		hybrid_source: false,
		outlet: false,
		is_breakerlike: kind == NodeKind::Protection || matches!(archetype, Some(Archetype::DcBreaker | Archetype::Mcb | Archetype::RcdRcbo)),
		is_plain_distribution: kind == NodeKind::Distribution && !classify::is_distribution(node, &capabilities),
		is_terminal_fuse: crate::simulation::spec_facts::is_terminal_fuse(node),
		port_amps: HashMap::new(),
		devices: Vec::new(),
		point_terminals: Vec::new(),
	};
	match kind {
		NodeKind::Passive => {}
		NodeKind::Storage => sim.lower_per_circuit(&ports, |circuit| Terminal { is_battery_side: true, ..Terminal::plain(circuit) }),
		NodeKind::Converter => lower_converter(&mut sim, &ports, &capabilities, context),
		NodeKind::Distribution => lower_distribution(&mut sim, &ports, device_states, context),
		NodeKind::Protection | NodeKind::Junction => sim.lower_per_circuit(&ports, Terminal::plain),
		NodeKind::Source => lower_source(&mut sim, &ports, &capabilities, choice, context),
		NodeKind::Load => lower_load(&mut sim, &ports, &capabilities, choice, context),
		NodeKind::Switch => switch::lower_switch(&mut sim, &ports, choice, device_states, context),
	}
	sim
}

/// A part's own on-off choice. Only "off" turns it off.
fn apply_switch_choice(sim: &mut SimNode, choice: &NodeChoice) -> bool {
	let on = choice.state.as_deref() != Some("off");
	sim.state = Some(if on { "on" } else { "off" }.to_string());
	sim.control = Some(Control::toggle(true));
	sim.on = on;
	on
}

fn has_line_port(ports: &[(&Port, Circuit)]) -> bool {
	ports.iter().any(|(_, circuit)| circuit.is_line())
}

fn lower_source(sim: &mut SimNode, ports: &[(&Port, Circuit)], capabilities: &Capabilities, choice: &NodeChoice, context: &LoweringContext) {
	let on = apply_switch_choice(sim, choice);
	let node = sim.node;
	let has_line = has_line_port(ports);
	if capabilities.is_solar_panel {
		sim.volts = ratings::panel_vmp(node).filter(|volts| *volts > 0.0);
		sim.rated_amps = ratings::panel_reading(node, "PANEL_IMP", "imp").or_else(|| ratings::panel_reading(node, "PANEL_ISC", "isc"));
	} else if has_line {
		sim.volts = Some(context.ac_volts * if has_l3(node) { 3.0 } else { 1.0 });
		sim.rated_amps = ratings::ac_output_rating(node, context.ac_volts).or_else(|| ratings::positive_property_or_extra(node, ratings::property_id("MAX_RATING")));
	} else {
		sim.rated_amps = ratings::generator_rating(node, context);
	}
	sim.amps = choice.amps.or(sim.rated_amps);
	if has_line && ports.iter().any(|(_, circuit)| !circuit.is_line()) {
		sim.hybrid_source = true;
		sim.dc_rated_amps = ratings::generator_rating(node, context);
	}
	sim.lower_per_circuit(ports, |circuit| Terminal { switched: Some(on), ..Terminal::plain(circuit) });
}

fn lower_load(sim: &mut SimNode, ports: &[(&Port, Circuit)], capabilities: &Capabilities, choice: &NodeChoice, context: &LoweringContext) {
	apply_switch_choice(sim, choice);
	let node = sim.node;
	sim.outlet = capabilities.is_dc_outlet || node.effective_archetype() == Some(Archetype::AcSocket);
	sim.rated_amps = if has_line_port(ports) {
		sim.volts = Some(ratings::load_volts(node, context));
		ratings::ac_load_amps(node, context)
	} else {
		ratings::generator_rating(node, context)
	};
	sim.amps = choice.amps.or(sim.rated_amps);
	sim.lower_per_circuit(ports, |circuit| Terminal { is_input: true, ..Terminal::plain(circuit) });
}

/// Which way a converter's port faces.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Side {
	Input,
	Output,
	/// Both ways: a battery connection on a charger-inverter.
	Battery,
	Unknown,
}

fn lower_converter(sim: &mut SimNode, ports: &[(&Port, Circuit)], capabilities: &Capabilities, context: &LoweringContext) {
	let node = sim.node;
	let inverter_like = capabilities.is_inverter || capabilities.is_inverter_charger;
	let pure_inverter = inverter_like && !capabilities.is_inverter_charger && !capabilities.is_acdc_charger;
	let pure_charger = capabilities.is_acdc_charger && !inverter_like;
	let integrated = capabilities.is_integrated_power_system;

	// What each port's role says, and `None` if it doesn't say.
	let declared: Vec<Option<Side>> = ports
		.iter()
		.map(|(port, circuit)| {
			if matches!(circuit, Circuit::Pv | Circuit::WildAc) {
				return Some(Side::Input);
			}
			match port.role? {
				PortRole::In => Some(Side::Input),
				PortRole::Out | PortRole::Load => Some(Side::Output),
				PortRole::Bat if pure_inverter => Some(Side::Input),
				PortRole::Bat if inverter_like => Some(Side::Battery),
				PortRole::Bat => Some(Side::Output),
				_ => None,
			}
		})
		.collect();
	let declared_with = |wanted: Side, circuit: Circuit| ports.iter().zip(&declared).any(|((_, other), side)| *other == circuit && *side == Some(wanted));
	let side_of = |index: usize| {
		let circuit = ports[index].1;
		declared[index].unwrap_or_else(|| {
			if integrated {
				Side::Output
			} else if pure_inverter {
				if circuit.is_line() { Side::Output } else { Side::Input }
			} else if pure_charger {
				if circuit.is_line() { Side::Input } else { Side::Output }
			} else if inverter_like {
				if circuit == Circuit::Dc { Side::Battery } else { Side::Output }
			} else if capabilities.is_charge_controller {
				Side::Output
			} else {
				match (declared_with(Side::Input, circuit), declared_with(Side::Output, circuit)) {
					(true, false) => Side::Output,
					(true, true) | (false, true) => Side::Input,
					(false, false) => Side::Unknown,
				}
			}
		})
	};

	let steps_voltage = ratings::is_dcdc(node) && !capabilities.is_vsr && !capabilities.is_inverter && !capabilities.is_inverter_charger && !ratings::dcdc_changes_voltage(node);
	let scales_generator = capabilities.is_wind_charge_controller || capabilities.is_hydro_converter;
	let mut by_key: HashMap<(Side, Circuit, u32), usize> = HashMap::new();
	for (index, (port, circuit)) in ports.iter().enumerate() {
		let side = side_of(index);
		let ordinal = if side == Side::Input { rounded_ordinal(port) } else { 0 };
		let terminal_index = *by_key.entry((side, *circuit, ordinal)).or_insert_with(|| {
			let output = matches!(side, Side::Output | Side::Battery).then(|| {
				let limit = if inverter_like {
					if side != Side::Battery && circuit.is_line() { ratings::ac_output_rating(node, context.ac_volts) } else { ratings::charger_output_rating(node) }
				} else {
					ratings::charge_current(node).or_else(|| ratings::controller_rating(node)).or_else(|| scales_generator.then(|| ratings::generator_rating(node, context)).flatten())
				};
				TerminalOutput { limit, fed_by: Vec::new(), integrated, same_voltage: steps_voltage && *circuit == Circuit::Dc }
			});
			sim.terminals.push(Terminal { output, is_battery_side: false, is_input: matches!(side, Side::Input | Side::Battery), switched: None, circuit: *circuit });
			sim.terminals.len() - 1
		});
		sim.port_terminals.insert(port.id.clone(), terminal_index);
	}
	connect_converter_sides(sim, integrated, node);
}

/// Which inputs feed each of a converter's outputs. A battery side only takes from inputs off the DC bus, and a line
/// output can pass through from the battery side too. An integrated system's own DC output is added last.
fn connect_converter_sides(sim: &mut SimNode, integrated: bool, node: &DiagramNode) {
	let plain_inputs: Vec<usize> = (0..sim.terminals.len()).filter(|at| sim.terminals[*at].is_input && sim.terminals[*at].output.is_none()).collect();
	let two_way: Vec<usize> = (0..sim.terminals.len()).filter(|at| sim.terminals[*at].is_input && sim.terminals[*at].output.is_some()).collect();
	let circuits: Vec<Circuit> = sim.terminals.iter().map(|terminal| terminal.circuit).collect();
	for (index, terminal) in sim.terminals.iter_mut().enumerate() {
		let is_line = terminal.circuit.is_line();
		let Some(output) = terminal.output.as_mut() else { continue };
		output.fed_by = if two_way.contains(&index) {
			plain_inputs.iter().copied().filter(|input| circuits[*input] != Circuit::Dc).map(|input| input as u32).collect()
		} else {
			let through: &[usize] = if is_line { &two_way } else { &[] };
			plain_inputs.iter().chain(through).map(|input| *input as u32).collect()
		};
	}
	if integrated && !plain_inputs.is_empty() {
		sim.terminals.push(Terminal {
			output: Some(TerminalOutput { limit: ratings::charger_output_rating(node), fed_by: plain_inputs.iter().map(|input| *input as u32).collect(), integrated: false, same_voltage: true }),
			is_battery_side: true,
			is_input: false,
			switched: None,
			circuit: Circuit::Dc,
		});
	}
}

/// Devices on a board joined by whichever are closed: those on the same set are one electrical point. Point 0 is the
/// supply side.
#[derive(Default)]
pub struct DeviceTree {
	parents: Vec<usize>,
}

impl DeviceTree {
	pub fn with_root() -> DeviceTree {
		DeviceTree { parents: vec![0] }
	}

	fn root(&self, mut at: usize) -> usize {
		while self.parents[at] != at {
			at = self.parents[at];
		}
		at
	}

	pub fn new_set(&mut self) -> usize {
		self.parents.push(self.parents.len());
		self.parents.len() - 1
	}

	pub fn union(&mut self, a: usize, b: usize) {
		let (a, b) = (self.root(a), self.root(b));
		self.parents[b] = a;
	}

	/// Adds a point beneath `parent`, joined to it if `closed`.
	pub fn add(&mut self, parent: usize, closed: bool) -> usize {
		let at = self.new_set();
		if closed {
			self.union(parent, at);
		}
		at
	}
}

/// Hands out terminals for the points of a finished tree: one per circuit on each joined set.
pub struct BoardPoints {
	roots: Vec<usize>,
	by_set: HashMap<(Circuit, usize), usize>,
	point_terminals: Vec<Vec<usize>>,
}

impl BoardPoints {
	pub fn new(tree: DeviceTree) -> BoardPoints {
		let roots: Vec<usize> = (0..tree.parents.len()).map(|at| tree.root(at)).collect();
		let point_terminals = vec![Vec::new(); roots.len()];
		BoardPoints { roots, by_set: HashMap::new(), point_terminals }
	}

	pub fn attach(&mut self, sim: &mut SimNode, port: &Port, circuit: Circuit, point: usize) {
		let root = self.roots[point];
		let terminal = match self.by_set.get(&(circuit, root)) {
			Some(terminal) => *terminal,
			None => {
				sim.terminals.push(Terminal::plain(circuit));
				let terminal = sim.terminals.len() - 1;
				self.by_set.insert((circuit, root), terminal);
				for (at, other) in self.roots.iter().enumerate() {
					if *other == root {
						self.point_terminals[at].push(terminal);
					}
				}
				terminal
			}
		};
		sim.port_terminals.insert(port.id.clone(), terminal);
	}

	pub fn into_point_terminals(self) -> Vec<Vec<usize>> {
		self.point_terminals
	}
}

pub fn is_wired(node: &DiagramNode, port: &Port, wires: &[Wire]) -> bool {
	wires.iter().any(|wire| (wire.source_node_id == node.id && wire.source_port_id == port.id) || (wire.target_node_id == node.id && wire.target_port_id == port.id))
}

fn lower_distribution(sim: &mut SimNode, ports: &[(&Port, Circuit)], device_states: Option<&HashMap<String, String>>, context: &LoweringContext) {
	let node = sim.node;
	let devices = node.data.extra.get("consumerUnitDevices").map(board::devices_from_json).unwrap_or_default();
	let has_way_ports = ports.iter().any(|(port, _)| matches!(port.role, Some(PortRole::In | PortRole::Out)));
	if !has_way_ports || board::rail_order(&devices).is_empty() {
		sim.lower_per_circuit(ports, Terminal::plain);
		return;
	}

	// Every way-side port counts here, including ones that carry no circuit of their own.
	let mut ways: Vec<u32> = node.ports.iter().filter(|port| port.role == Some(PortRole::Out)).map(rounded_ordinal).collect();
	ways.sort_unstable();
	ways.dedup();
	let wired_way = |ordinal: u32| {
		node.ports.iter().find(|port| port.role == Some(PortRole::Out) && rounded_ordinal(port) == ordinal && port.port_type.as_deref() == Some("L")).is_some_and(|port| is_wired(node, port, context.wires))
	};
	let used_ways = ways.iter().rposition(|ordinal| wired_way(*ordinal)).map_or(0, |at| at + 1);

	let way_devices = board::way_devices(&devices);
	let loose_ways = used_ways.saturating_sub(way_devices.len());
	let plan = board::plan(&devices, loose_ways);

	let closed = |device: &BoardDevice| device_states.and_then(|states| states.get(&device.id)).map(String::as_str) != Some("off");
	let mut tree = DeviceTree::with_root();
	let main_point = plan.main.map_or(0, |main| tree.add(0, closed(main)));
	// Each device on the tree: the point feeding it, and its own.
	let mut device_points: HashMap<*const BoardDevice, (usize, usize)> = HashMap::new();
	if let Some(main) = plan.main {
		device_points.insert(main, (0, main_point));
	}
	for rcd in &plan.other_rcds {
		let point = tree.add(main_point, closed(rcd));
		device_points.insert(*rcd, (main_point, point));
	}
	let mut loose_points = Vec::new();
	for group in &plan.groups {
		let parent = group.rcd.and_then(|rcd| device_points.get(&(rcd as *const _))).map_or(main_point, |(_, own)| *own);
		for way in &group.ways {
			match way {
				Some(device) => {
					let point = tree.add(parent, closed(device));
					device_points.insert(*device, (parent, point));
				}
				None => loose_points.push(parent),
			}
		}
	}

	sim.devices = rail_devices(&devices, &plan, &device_points, main_point, closed);
	let mut points = BoardPoints::new(tree);
	for (port, circuit) in ports {
		let (point, way_device) = match port.role {
			Some(PortRole::In) => (0, None),
			Some(PortRole::Out) => match ways.iter().position(|ordinal| *ordinal == rounded_ordinal(port)) {
				Some(at) if at < way_devices.len() => (device_points.get(&(way_devices[at] as *const _)).map_or(main_point, |(_, own)| *own), Some(way_devices[at])),
				Some(at) => (loose_points.get(at - way_devices.len()).copied().unwrap_or(main_point), None),
				None => (main_point, None),
			},
			_ => (main_point, None),
		};
		points.attach(sim, port, *circuit, point);
		if let Some(device) = way_device
			&& matches!(device.kind, DeviceKind::Mcb | DeviceKind::Rcbo)
			&& let Some(rating) = device.rated_current.as_deref().map(crate::jsinterop::parse_float).filter(|rating| rating.is_finite() && *rating > 0.0)
		{
			sim.port_amps.insert(port.id.clone(), rating);
		}
	}
	sim.point_terminals = points.into_point_terminals();
}

/// The board's devices in rail order, for the output. The main switch, RCDs and breakers can be switched.
fn rail_devices(devices: &[BoardDevice], plan: &board::BoardPlan, device_points: &HashMap<*const BoardDevice, (usize, usize)>, main_point: usize, closed: impl Fn(&BoardDevice) -> bool) -> Vec<OutputDevice> {
	board::rail_order(devices)
		.into_iter()
		.map(|device| {
			let role = match device.kind {
				DeviceKind::Mcb | DeviceKind::Rcbo => DeviceRole::Breaker,
				DeviceKind::Rcd => DeviceRole::Residual,
				DeviceKind::Isolator if plan.main.is_some_and(|main| std::ptr::eq(main, device)) => DeviceRole::Main,
				_ => DeviceRole::Other,
			};
			let switchable = role != DeviceRole::Other;
			OutputDevice {
				id: device.id.clone(),
				label: device.label.clone(),
				points: device_points.get(&(device as *const _)).map_or_else(|| vec![main_point], |(parent, own)| vec![*parent, *own]),
				state: switchable.then(|| if closed(device) { "on" } else { "off" }.to_string()),
				control: switchable.then(|| Control::toggle(false)),
				port_id: None,
				role,
			}
		})
		.collect()
}
