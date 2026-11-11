//! The flow solution. Terminals joined by wires form groups, each at one voltage. Converters move power between groups,
//! sources and batteries feed them, and loads draw from them.
//!
//! How much of a group's load gets met depends on what's upstream, and what's upstream sees that load through the
//! converters between them. So each pass works out, from the loads up, what every group asks its converters for, then,
//! from the sources down, what it really gets. That repeats until nothing moves.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use crate::diagram::DiagramNode;
use crate::simulation::classify::{Circuit, NodeKind};
use crate::simulation::nets::{FlatTerminal, Nets};
use crate::simulation::ratings;
use crate::simulation::sim_node::{SimNode, Terminal};

/// What a wire between two terminals is on a PV string: which end is the positive one. `None` for any other wire, or
/// one joining the same polarity.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SeriesDirection {
	/// From a negative lead to a positive one.
	NegativeToPositive,
	PositiveToNegative,
}

/// A converter output and what feeds it.
#[derive(Clone, Debug)]
pub struct ConverterLink {
	pub limit: Option<f64>,
	/// Input terminals in other groups: plain inputs first, then two-way ones, each in terminal order.
	pub inputs: Vec<usize>,
	pub output: usize,
	pub group: usize,
	pub same_voltage: bool,
}

/// What feeds a group: one source's own terminal, or a PV string of panels in series.
#[derive(Clone, Debug)]
pub struct Supply {
	pub amps: f64,
	/// A string's total voltage. Not set on other sources.
	pub volts: f64,
	/// A string's series wires, with whether each runs positive to negative.
	pub series_wires: Option<Vec<(usize, bool)>>,
	pub group: usize,
	pub terminals: Vec<usize>,
}

/// Everything worked out from the nets before the solution itself.
pub struct Network {
	pub group_of: Vec<usize>,
	pub group_members: Vec<Vec<usize>>,
	/// The battery side of a part, or an integrated output: terminals that hold their group up themselves.
	pub self_powered: Vec<bool>,
	pub series: Vec<Option<SeriesDirection>>,
	pub links: Vec<ConverterLink>,
	pub group_links: Vec<Vec<usize>>,
	pub load_amps: Vec<f64>,
	pub group_live: Vec<bool>,
	pub group_self_powered: Vec<bool>,
	pub group_supplies: Vec<Vec<usize>>,
	pub group_volts: Vec<f64>,
	pub is_outlet_load: Vec<bool>,
	pub is_converter_input: Vec<bool>,
	pub supplies: Vec<Supply>,
	pub group_string_volts: Vec<Vec<f64>>,
}

fn terminal_of<'n>(nodes: &'n [SimNode], flat: &FlatTerminal) -> &'n Terminal {
	&nodes[flat.node].terminals[flat.terminal]
}

/// `Some(true)` for "PV+", `Some(false)` for "PV-", on a panel's own port. Anything else has no polarity.
fn panel_polarity(node: &SimNode, port_id: &str) -> Option<bool> {
	if !crate::simulation::classify::capabilities(node.node).is_solar_panel {
		return None;
	}
	let port = node.node.ports.iter().find(|port| port.id == port_id)?;
	if port.custom.is_some() {
		return None;
	}
	match port.port_type.as_deref()? {
		"PV+" => Some(true),
		"PV-" => Some(false),
		_ => None,
	}
}

fn series_directions(nodes: &[SimNode], nets: &Nets) -> Vec<Option<SeriesDirection>> {
	nets.edges
		.iter()
		.map(|edge| {
			if edge.from_node == edge.to_node {
				return None;
			}
			match (panel_polarity(&nodes[edge.from_node], edge.from_port)?, panel_polarity(&nodes[edge.to_node], edge.to_port)?) {
				(true, false) => Some(SeriesDirection::PositiveToNegative),
				(false, true) => Some(SeriesDirection::NegativeToPositive),
				_ => None,
			}
		})
		.collect()
}

/// Groups are numbered as their first terminal comes up, which later code iterates in.
fn groups_from_nets(net_of: &[usize]) -> (Vec<usize>, Vec<Vec<usize>>) {
	let mut by_net: HashMap<usize, usize> = HashMap::new();
	let mut members: Vec<Vec<usize>> = Vec::new();
	let mut group_of = Vec::with_capacity(net_of.len());
	for (at, net) in net_of.iter().enumerate() {
		let group = *by_net.entry(*net).or_insert_with(|| {
			members.push(Vec::new());
			members.len() - 1
		});
		members[group].push(at);
		group_of.push(group);
	}
	(group_of, members)
}

fn converter_links(nodes: &[SimNode], nets: &Nets, group_of: &[usize]) -> Vec<ConverterLink> {
	let mut links = Vec::new();
	for (at, flat) in nets.terminals.iter().enumerate() {
		if nodes[flat.node].kind != NodeKind::Converter {
			continue;
		}
		let Some(output) = &terminal_of(nodes, flat).output else { continue };
		if output.integrated {
			continue;
		}
		let first = nets.first_terminal[flat.node];
		let mut inputs: Vec<usize> = output.fed_by.iter().map(|input| *input as usize + first).filter(|input| group_of[*input] != group_of[at]).collect();
		inputs.sort_by_key(|input| (terminal_of(nodes, &nets.terminals[*input]).output.is_some(), *input));
		links.push(ConverterLink { limit: output.limit, inputs, output: at, group: group_of[at], same_voltage: output.same_voltage });
	}
	links
}

/// Amps a source gives on one terminal. A hybrid source's DC terminals have their own rating.
fn source_amps(node: &SimNode, circuit: Circuit) -> f64 {
	let amps = if node.hybrid_source && !circuit.is_line() { node.dc_rated_amps } else { node.amps };
	amps.unwrap_or(0.0)
}

/// A PV string's amps. Taken from the whole node, unlike `source_amps`, so a hybrid reads its DC rating here whatever the circuit.
fn string_panel_amps(node: &SimNode) -> f64 {
	if node.hybrid_source { node.dc_rated_amps } else { node.amps }.unwrap_or(0.0)
}

fn minimum(a: f64, b: f64) -> f64 {
	if b.is_nan() {
		a
	} else if a < b {
		a
	} else {
		b
	}
}

/// Sources and PV strings. Panels joined PV+ to PV- are one string, in order of their highest terminal.
fn supplies(nodes: &[SimNode], nets: &Nets, series: &[Option<SeriesDirection>], group_of: &[usize], group_count: usize, system_volts: f64) -> (Vec<Supply>, Vec<Vec<f64>>) {
	let mut parents: Vec<usize> = (0..nets.terminals.len()).collect();
	fn find(parents: &[usize], mut at: usize) -> usize {
		while parents[at] != at {
			at = parents[at];
		}
		at
	}
	for (edge, direction) in nets.edges.iter().zip(series) {
		if direction.is_some() {
			let (a, b) = (find(&parents, edge.from_terminal), find(&parents, edge.to_terminal));
			if a != b {
				parents[a.min(b)] = a.max(b);
			}
		}
	}

	let mut supplies = Vec::new();
	let mut strings: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
	for (at, flat) in nets.terminals.iter().enumerate() {
		let node = &nodes[flat.node];
		let Some(on) = terminal_of(nodes, flat).switched else { continue };
		if flat.circuit == Circuit::Pv {
			strings.entry(find(&parents, at)).or_default().push(at);
		} else if on {
			supplies.push(Supply { amps: source_amps(node, flat.circuit), volts: 0.0, series_wires: None, group: group_of[at], terminals: vec![at] });
		}
	}

	let mut string_volts = vec![Vec::new(); group_count];
	for members in strings.into_values() {
		let on_members: Vec<usize> = members.iter().copied().filter(|at| terminal_of(nodes, &nets.terminals[*at]).switched == Some(true)).collect();
		let amps = on_members.iter().map(|at| string_panel_amps(&nodes[nets.terminals[*at].node])).reduce(minimum).unwrap_or(0.0);
		let volts = on_members.iter().fold(-0.0, |total, at| total + ratings::panel_vmp(nodes[nets.terminals[*at].node].node).filter(|volts| *volts > 0.0).unwrap_or(system_volts));
		let mut terminals: Vec<usize> = members.iter().copied().filter(|at| nets.terminal_edges[*at].iter().any(|(edge, _)| series[*edge].is_none())).collect();
		if terminals.is_empty() {
			terminals.push(members[0]);
		}
		let series_wires = nets
			.edges
			.iter()
			.zip(series)
			.enumerate()
			.filter_map(|(index, (edge, direction))| {
				let direction = (*direction)?;
				members.contains(&edge.from_terminal).then_some((index, direction == SeriesDirection::PositiveToNegative))
			})
			.collect();
		let group = group_of[members[0]];
		if volts > 0.0 {
			string_volts[group].push(volts);
		}
		supplies.push(Supply { amps, volts, series_wires: Some(series_wires), group, terminals });
	}
	(supplies, string_volts)
}

/// System-wide values the solution reads.
pub struct SolveContext {
	/// Each house battery's bank voltage, by node id.
	pub bank_volts: HashMap<String, f64>,
	pub system_volts: f64,
	pub ac_volts: f64,
}

pub fn prepare(nodes: &[SimNode], nets: &Nets, context: &SolveContext) -> Network {
	let system_volts = context.system_volts;
	let terminals = &nets.terminals;
	let self_powered: Vec<bool> = terminals
		.iter()
		.map(|flat| {
			let terminal = terminal_of(nodes, flat);
			terminal.is_battery_side || terminal.output.as_ref().is_some_and(|output| output.integrated)
		})
		.collect();
	let series = series_directions(nodes, nets);
	let (group_of, group_members) = groups_from_nets(&nets.net_of);
	let links = converter_links(nodes, nets, &group_of);
	let mut group_links = vec![Vec::new(); group_members.len()];
	for (index, link) in links.iter().enumerate() {
		group_links[link.group].push(index);
	}
	let load_amps: Vec<f64> = terminals
		.iter()
		.map(|flat| {
			let node = &nodes[flat.node];
			if node.kind == NodeKind::Load && node.on && terminal_of(nodes, flat).is_input { node.amps.unwrap_or(0.0) } else { 0.0 }
		})
		.collect();
	let group_live: Vec<bool> = group_members.iter().map(|members| nets.live_nets[nets.net_of[members[0]]]).collect();
	let group_self_powered: Vec<bool> = group_members.iter().map(|members| members.iter().any(|at| self_powered[*at])).collect();
	let is_outlet_load: Vec<bool> = terminals.iter().zip(&load_amps).map(|(flat, amps)| *amps > 0.0 && nodes[flat.node].outlet).collect();
	let is_converter_input: Vec<bool> = terminals.iter().map(|flat| nodes[flat.node].kind == NodeKind::Converter && terminal_of(nodes, flat).is_input).collect();
	let (mut supplies, group_string_volts) = supplies(nodes, nets, &series, &group_of, group_members.len(), system_volts);
	let group_volts: Vec<f64> = group_members.iter().zip(&group_string_volts).map(|(members, string_volts)| group_voltage(nodes, nets, members, string_volts, context)).collect();
	let mut group_supplies = vec![Vec::new(); group_members.len()];
	for (index, supply) in supplies.iter_mut().enumerate() {
		// A string's amps are as seen at the group's voltage, which may not be the string's own.
		if supply.series_wires.is_some() {
			supply.amps *= supply.volts / group_volts[supply.group];
		}
		group_supplies[supply.group].push(index);
	}
	Network { group_of, group_members, self_powered, series, links, group_links, load_amps, group_live, group_self_powered, group_supplies, group_volts, is_outlet_load, is_converter_input, supplies, group_string_volts }
}

/// JS `Math.max` isn't this: NaN on the left is dropped.
fn maximum(a: f64, b: f64) -> f64 {
	if a.is_nan() {
		b
	} else if b.is_nan() || a >= b {
		a
	} else {
		b
	}
}

/// The largest of the values that are there, or `None`.
fn largest(values: impl Iterator<Item = Option<f64>>) -> Option<f64> {
	values.flatten().reduce(maximum)
}

/// A group's voltage. A battery's bank, or else its own voltage; on a DC group with no battery, the first DC-DC charger
/// that names a voltage for this side. Anything but a positive finite result falls to the system voltage, at least 1.
fn group_voltage(nodes: &[SimNode], nets: &Nets, members: &[usize], string_volts: &[f64], context: &SolveContext) -> f64 {
	let fallback = || maximum(context.system_volts, 1.0);
	let first = &nets.terminals[members[0]];
	let volts = match first.circuit {
		Circuit::Pv => {
			if string_volts.is_empty() {
				return fallback();
			}
			string_volts.iter().copied().fold(0.0, maximum)
		}
		Circuit::WildAc => context.system_volts,
		Circuit::L1 | Circuit::L2 | Circuit::L3 => context.ac_volts,
		Circuit::Dc => {
			let batteries: Vec<&DiagramNode> = members.iter().filter(|at| nets.terminals[**at].is_battery_side).map(|at| nodes[nets.terminals[*at].node].node).collect();
			let from_bank = batteries.iter().map(|battery| context.bank_volts.get(&battery.id).map(|volts| if *volts > 0.0 { *volts } else { context.system_volts }));
			largest(from_bank)
				.or_else(|| largest(batteries.iter().map(|battery| ratings::battery_volts(battery))))
				.or_else(|| {
					members.iter().find_map(|at| {
						let flat = &nets.terminals[*at];
						let node = nodes[flat.node].node;
						if !ratings::is_dcdc(node) {
							return None;
						}
						let (input_volts, output_volts) = ratings::dcdc_volts(node);
						let terminal = terminal_of(nodes, flat);
						if terminal.output.is_some() {
							output_volts
						} else if terminal.is_input {
							input_volts
						} else {
							None
						}
					})
				})
				.unwrap_or(context.system_volts)
		}
	};
	if volts > 0.0 && volts.is_finite() { volts } else { fallback() }
}

/// The first (node id, port id) of a group's terminals, to break ties between groups the same way every time.
fn group_key<'n>(nodes: &'n [SimNode], nets: &Nets, members: &[usize]) -> (&'n str, &'n str) {
	members
		.iter()
		.flat_map(|at| {
			let flat = &nets.terminals[*at];
			let node = &nodes[flat.node];
			node.port_terminals.iter().filter(|(_, terminal)| **terminal == flat.terminal).map(|(port, _)| (node.node.id.as_str(), port.as_str())).collect::<Vec<_>>()
		})
		.min()
		.unwrap_or(("", ""))
}

/// Groups in the order to solve them, upstream first: each after the groups its converters draw from. A cycle of
/// converters is broken at its best group, self-powered first and then by key, whose inputs from groups still waiting are
/// cut for good.
pub fn solve_order(nodes: &[SimNode], nets: &Nets, network: &mut Network) -> Vec<usize> {
	let keys: Vec<(&str, &str)> = network.group_members.iter().map(|members| group_key(nodes, nets, members)).collect();
	let mut pending: BTreeSet<usize> = (0..network.group_members.len()).collect();
	let mut order = Vec::with_capacity(pending.len());
	while !pending.is_empty() {
		let waiting_on = |group: usize, links: &[ConverterLink]| -> Vec<usize> {
			links.iter().filter(|link| link.group == group).flat_map(|link| link.inputs.iter()).map(|input| network.group_of[*input]).filter(|upstream| pending.contains(upstream)).collect()
		};
		if let Some(ready) = pending.iter().copied().find(|group| waiting_on(*group, &network.links).is_empty()) {
			pending.remove(&ready);
			order.push(ready);
			continue;
		}
		let on_cycle = |start: usize| {
			let mut seen = BTreeSet::new();
			let mut stack = waiting_on(start, &network.links);
			while let Some(group) = stack.pop() {
				if group == start {
					return true;
				}
				if seen.insert(group) {
					stack.extend(waiting_on(group, &network.links));
				}
			}
			false
		};
		let rank = |group: usize| (!network.group_self_powered[group], keys[group]);
		let cut = pending.iter().copied().filter(|group| on_cycle(*group)).min_by_key(|group| rank(*group));
		let Some(cut) = cut else { break };
		let (group_of, pending_now) = (&network.group_of, &pending);
		for link in network.links.iter_mut().filter(|link| link.group == cut) {
			link.inputs.retain(|input| !pending_now.contains(&group_of[*input]));
		}
	}
	order
}

/// What upstream can offer, by group. A group holding itself up has no limit on what it can pass on, except through a link
/// at its own voltage, which can only have what's left after its loads.
struct Headroom {
	amps: Vec<f64>,
	same_voltage_watts: Vec<f64>,
}

/// How much of what was asked for each group gets.
#[derive(Clone)]
struct Fractions {
	/// For a group with no battery: the share of its load it meets. It's also what anything fed from it gets.
	of_load: Vec<f64>,
	/// For a group with a battery: the share of what's asked for it can supply through a link at its own voltage.
	of_surplus: Vec<f64>,
}

impl Network {
	/// What feeds a group's own terminals.
	fn supply_amps(&self, group: usize) -> f64 {
		self.group_supplies[group].iter().fold(-0.0, |sum, supply| sum + self.supplies[*supply].amps)
	}

	/// A group's load, either on outlets or everything else.
	fn load_on(&self, group: usize, outlets: bool) -> f64 {
		self.group_members[group].iter().filter(|member| self.is_outlet_load[**member] == outlets).fold(-0.0, |sum, member| sum + self.load_amps[*member])
	}

	/// The watts a link could draw from one upstream group.
	fn available_from(&self, headroom: &Headroom, link: &ConverterLink, group: usize) -> f64 {
		let amps = headroom.amps[group];
		let watts = if amps.is_infinite() { f64::INFINITY } else { amps * self.group_volts[group] };
		if link.same_voltage { minimum(watts, headroom.same_voltage_watts[group]) } else { watts }
	}

	fn available_to(&self, headroom: &Headroom, link: &ConverterLink) -> f64 {
		link.inputs.iter().fold(-0.0, |sum, input| sum + self.available_from(headroom, link, self.group_of[*input]))
	}

	/// The amps a link can give its group, with this many watts at its inputs.
	fn link_capacity(&self, link: &ConverterLink, watts: f64) -> f64 {
		maximum(minimum(link.limit.unwrap_or(f64::INFINITY), watts / self.group_volts[link.group]), 0.0)
	}

	/// The amps a link would rather give its group than pass on. Its own rating, or else all it's offered.
	fn link_preference(&self, link: &ConverterLink, group: usize, watts: f64) -> f64 {
		match link.limit {
			Some(limit) => limit,
			None if watts.is_finite() => watts / self.group_volts[group],
			None => 0.0,
		}
	}

	/// What the share of a request gets through from an upstream group.
	fn share_from(&self, fractions: &Fractions, link: &ConverterLink, group: usize) -> f64 {
		if !self.group_self_powered[group] {
			fractions.of_load[group]
		} else if link.same_voltage {
			fractions.of_surplus[group]
		} else {
			1.0
		}
	}

	fn headroom(&self, order: &[usize]) -> Headroom {
		let groups = self.group_members.len();
		let mut headroom = Headroom { amps: vec![0.0; groups], same_voltage_watts: vec![f64::INFINITY; groups] };
		for group in order.iter().copied().filter(|group| self.group_live[*group]) {
			let supplied = self.supply_amps(group);
			let linked = self.group_links[group].iter().fold(-0.0, |sum, index| {
				let link = &self.links[*index];
				let watts = self.available_to(&headroom, link);
				let capacity = self.link_capacity(link, watts);
				sum + if self.group_self_powered[group] { minimum(self.link_preference(link, group, watts), capacity) } else { capacity }
			});
			if self.group_self_powered[group] {
				let surplus = supplied + linked - (self.load_on(group, false) + self.load_on(group, true));
				headroom.same_voltage_watts[group] = maximum(surplus * self.group_volts[group], 0.0);
				headroom.amps[group] = f64::INFINITY;
			} else {
				headroom.amps[group] = supplied + linked;
			}
		}
		headroom
	}

	/// How the amps a short group is missing are asked of its links: evenly among links with no limit if there are any, or
	/// else in proportion to what each can give.
	fn shortfall_requests(&self, group: usize, headroom: &Headroom, shortfall: f64) -> Vec<(usize, f64)> {
		let capacities: Vec<(usize, f64)> = self.group_links[group]
			.iter()
			.map(|index| {
				let link = &self.links[*index];
				(*index, self.link_capacity(link, self.available_to(headroom, link)))
			})
			.collect();
		let unlimited: Vec<usize> = capacities.iter().filter(|(_, amps)| amps.is_infinite()).map(|(index, _)| *index).collect();
		if !unlimited.is_empty() {
			let share = shortfall / unlimited.len() as f64;
			return unlimited.into_iter().map(|index| (index, share)).collect();
		}
		let total = capacities.iter().fold(-0.0, |sum, (_, amps)| sum + amps);
		let wanted = minimum(shortfall, total);
		capacities.into_iter().map(|(index, amps)| (index, if total > 0.0 { amps * wanted / total } else { 0.0 })).collect()
	}

	/// From the loads up: what every group asks of its links, and what that asks of the groups feeding them.
	fn request(&self, order: &[usize], headroom: &Headroom, fractions: &Fractions) -> Requests {
		let groups = self.group_members.len();
		let mut requests = Requests { from_link: vec![Vec::new(); self.links.len()], base_load: vec![0.0; groups], is_short: vec![false; groups] };
		let mut input_watts = vec![0.0; self.group_of.len()];
		for group in order.iter().rev().copied().filter(|group| self.group_live[*group]) {
			let volts = self.group_volts[group];
			let asks: Vec<(usize, f64)> = if self.group_self_powered[group] {
				self.group_links[group]
					.iter()
					.map(|index| {
						let link = &self.links[*index];
						let watts = self.available_to(headroom, link);
						(*index, minimum(self.link_preference(link, group, watts), self.link_capacity(link, watts)))
					})
					.collect()
			} else {
				let passed_on = self.group_members[group].iter().filter(|member| self.is_converter_input[**member]).fold(-0.0, |sum, member| sum + input_watts[*member] / volts);
				let base_load = passed_on + self.load_on(group, false);
				requests.base_load[group] = base_load;
				let demand = base_load + self.load_on(group, true);
				let supplied = self.supply_amps(group);
				let is_short = supplied < demand;
				requests.is_short[group] = is_short;
				if !is_short {
					continue;
				}
				self.shortfall_requests(group, headroom, demand - supplied)
			};
			for (index, amps) in asks {
				let link = &self.links[index];
				let mut watts = amps * volts;
				for input in &link.inputs {
					let upstream = self.group_of[*input];
					let drawn = minimum(watts, self.available_from(headroom, link, upstream));
					if drawn > 0.0 {
						requests.from_link[index].push((*input, drawn));
						input_watts[*input] += drawn;
						watts -= drawn * self.share_from(fractions, link, upstream);
					}
				}
			}
		}
		requests
	}

	/// From the sources down: what each group really gets of what it asked for.
	fn deliver(&self, order: &[usize], requests: &Requests) -> Delivery {
		let groups = self.group_members.len();
		let terminals = self.group_of.len();
		let mut delivery = Delivery {
			fractions: Fractions { of_load: vec![0.0; groups], of_surplus: vec![0.0; groups] },
			outlet_fraction: vec![1.0; terminals],
			supply_amps: vec![0.0; self.supplies.len()],
			link_amps: vec![0.0; self.links.len()],
			input_watts: vec![0.0; terminals],
		};
		// Who draws from each group.
		let mut draws: Vec<Vec<(usize, usize, f64)>> = vec![Vec::new(); groups];
		for (index, asked) in requests.from_link.iter().enumerate() {
			for (input, watts) in asked {
				draws[self.group_of[*input]].push((index, *input, *watts));
			}
		}
		let mut link_watts = vec![0.0; self.links.len()];
		for group in order.iter().copied() {
			let volts = self.group_volts[group];
			for index in &self.group_links[group] {
				delivery.link_amps[*index] = link_watts[*index] / volts;
			}
			if !self.group_live[group] {
				continue;
			}
			let supplied = self.supply_amps(group);
			let linked = self.group_links[group].iter().fold(-0.0, |sum, index| sum + delivery.link_amps[*index]);
			if self.group_self_powered[group] {
				for supply in &self.group_supplies[group] {
					delivery.supply_amps[*supply] = self.supplies[*supply].amps;
				}
				let surplus = maximum(volts * (supplied + linked - self.load_on(group, false) - self.load_on(group, true)), 0.0);
				let asked_same_voltage = draws[group].iter().fold(-0.0, |sum, (index, _, watts)| if self.links[*index].same_voltage { sum + watts } else { sum });
				delivery.fractions.of_load[group] = 1.0;
				delivery.fractions.of_surplus[group] = if asked_same_voltage > surplus { surplus / asked_same_voltage } else { 1.0 };
			} else {
				self.deliver_to_loads(group, supplied, linked, requests, &mut delivery);
			}
			for (index, input, watts) in &draws[group] {
				let delivered = watts * self.share_from(&delivery.fractions, &self.links[*index], group);
				link_watts[*index] += delivered;
				delivery.input_watts[*input] += delivered;
			}
		}
		delivery
	}

	/// Shares out what a group without a battery has. Its ordinary load and anything it passes on get an equal share; what's
	/// left goes to its outlets, the smallest first, each up to an even share of what remains.
	fn deliver_to_loads(&self, group: usize, supplied: f64, linked: f64, requests: &Requests, delivery: &mut Delivery) {
		let base_load = requests.base_load[group];
		let available = if requests.is_short[group] {
			for supply in &self.group_supplies[group] {
				delivery.supply_amps[*supply] = self.supplies[*supply].amps;
			}
			supplied + linked
		} else {
			let demand = base_load + self.load_on(group, true);
			if supplied > 0.0 {
				for supply in &self.group_supplies[group] {
					delivery.supply_amps[*supply] = demand * self.supplies[*supply].amps / supplied;
				}
			}
			demand
		};
		let fraction = if base_load > 1e-12 { minimum(available / base_load, 1.0) } else { 1.0 };
		delivery.fractions.of_load[group] = fraction;
		delivery.fractions.of_surplus[group] = fraction;
		let mut left = maximum(available - base_load * fraction, 0.0);
		let mut outlets: Vec<usize> = self.group_members[group].iter().copied().filter(|member| self.is_outlet_load[*member]).collect();
		outlets.sort_by(|a, b| self.load_amps[*a].total_cmp(&self.load_amps[*b]).then(a.cmp(b)));
		let mut remaining = outlets.len();
		for outlet in outlets {
			let load = self.load_amps[outlet];
			let given = minimum(load, left / remaining as f64);
			delivery.outlet_fraction[outlet] = given / load;
			left -= given;
			remaining -= 1;
		}
	}
}

struct Requests {
	/// By link: the input terminals asked, and the watts.
	from_link: Vec<Vec<(usize, f64)>>,
	/// By group: the load other than outlets, with what it passes on.
	base_load: Vec<f64>,
	is_short: Vec<bool>,
}

struct Delivery {
	fractions: Fractions,
	outlet_fraction: Vec<f64>,
	supply_amps: Vec<f64>,
	link_amps: Vec<f64>,
	input_watts: Vec<f64>,
}

/// Two passes this close count as settled.
const SETTLED: f64 = 1e-12;
/// How many more passes after the first to give it.
const MAX_REFINEMENTS: usize = 63;

fn settled(previous: &[f64], next: &[f64]) -> bool {
	previous.iter().zip(next).all(|(a, b)| (a - b).abs() <= SETTLED)
}

fn settle(network: &Network, order: &[usize]) -> Delivery {
	let headroom = network.headroom(order);
	let groups = network.group_members.len();
	let mut fractions = Fractions { of_load: vec![1.0; groups], of_surplus: vec![1.0; groups] };
	let mut delivery = network.deliver(order, &network.request(order, &headroom, &fractions));
	for _ in 0..MAX_REFINEMENTS {
		if settled(&fractions.of_load, &delivery.fractions.of_load) && settled(&fractions.of_surplus, &delivery.fractions.of_surplus) {
			break;
		}
		fractions = delivery.fractions.clone();
		delivery = network.deliver(order, &network.request(order, &headroom, &fractions));
	}
	delivery
}

/// The net current each terminal puts into its group. Terminals holding a group up are the balance, so they don't count.
fn terminal_injections(network: &Network, delivery: &Delivery) -> Vec<f64> {
	let mut injected = vec![0.0; network.group_of.len()];
	for (supply, amps) in network.supplies.iter().zip(&delivery.supply_amps) {
		if !supply.terminals.is_empty() {
			let share = amps / supply.terminals.len() as f64;
			for terminal in &supply.terminals {
				injected[*terminal] += share;
			}
		}
	}
	for (at, amps) in injected.iter_mut().enumerate() {
		let group = network.group_of[at];
		let share = if network.is_outlet_load[at] { delivery.outlet_fraction[at] } else { delivery.fractions.of_load[group] };
		*amps -= share * network.load_amps[at];
		if network.is_converter_input[at] {
			*amps -= delivery.input_watts[at] / network.group_volts[group];
		}
	}
	for (link, amps) in network.links.iter().zip(&delivery.link_amps) {
		injected[link.output] += amps;
	}
	for (at, amps) in injected.iter_mut().enumerate() {
		if network.self_powered[at] || !network.group_live[network.group_of[at]] {
			*amps = 0.0;
		}
	}
	injected
}

/// The worked-out flow, by edge and by flat terminal.
pub struct FlowSolution {
	pub edge_amps: Vec<f64>,
	/// Into each terminal holding a group up: what its battery charges at, or discharges at if negative.
	pub balance_amps: Vec<f64>,
	/// The share of its load each terminal gets.
	pub supplied_fraction: Vec<f64>,
	pub terminal_volts: Vec<f64>,
}

pub fn solve(nets: &Nets, network: &Network, order: &[usize]) -> FlowSolution {
	let delivery = settle(network, order);
	let injected = terminal_injections(network, &delivery);
	let mut edge_amps = vec![0.0; nets.edges.len()];

	let mut group_edges = vec![Vec::new(); network.group_members.len()];
	for (index, edge) in nets.edges.iter().enumerate() {
		if network.series[index].is_none() {
			group_edges[network.group_of[edge.from_terminal]].push(index);
		}
	}
	let mut local = vec![0; network.group_of.len()];
	for (members, edges) in network.group_members.iter().zip(&group_edges) {
		for (point, member) in members.iter().enumerate() {
			local[*member] = point;
		}
		let wires: Vec<(usize, usize)> = edges.iter().map(|edge| (local[nets.edges[*edge].from_terminal], local[nets.edges[*edge].to_terminal])).collect();
		let group_injected: Vec<f64> = members.iter().map(|member| injected[*member]).collect();
		let holding: Vec<bool> = members.iter().map(|member| network.self_powered[*member]).collect();
		let currents = crate::simulation::solve::wire_currents(&wires, &group_injected, &holding);
		for (edge, amps) in edges.iter().zip(currents) {
			edge_amps[*edge] = amps;
		}
	}

	for (index, supply) in network.supplies.iter().enumerate() {
		let Some(series_wires) = &supply.series_wires else { continue };
		let amps = if supply.volts > 0.0 { delivery.supply_amps[index] * network.group_volts[supply.group] / supply.volts } else { 0.0 };
		for (wire, forwards) in series_wires {
			edge_amps[*wire] = if *forwards { amps } else { -amps };
		}
	}

	let mut balance_amps = vec![0.0; network.group_of.len()];
	for (edge, amps) in nets.edges.iter().zip(&edge_amps) {
		if network.self_powered[edge.to_terminal] {
			balance_amps[edge.to_terminal] += amps;
		}
		if network.self_powered[edge.from_terminal] {
			balance_amps[edge.from_terminal] -= amps;
		}
	}
	let supplied_fraction = (0..network.group_of.len())
		.map(|at| {
			let group = network.group_of[at];
			if !network.group_live[group] {
				0.0
			} else if network.is_outlet_load[at] {
				delivery.outlet_fraction[at]
			} else {
				delivery.fractions.of_load[group]
			}
		})
		.collect();
	let terminal_volts = network.group_of.iter().map(|group| network.group_volts[*group]).collect();
	FlowSolution { edge_amps, balance_amps, supplied_fraction, terminal_volts }
}
