//! Solves the network: nodal analysis on a sparse matrix, factorised once and re-used, so a scenario with constant-power
//! loads iterates only on the right-hand side. The iteration is bounded. A network that doesn't settle answers "not
//! verified", never a number.

use super::model::{has_side, terminals, terminals_as_wired, wire_resistance, DeviceKind, Model, Polarity};
use super::sizing::SizingData;
use crate::fact::known;
use crate::units::{Amps, Milliohms, Watts};
use std::collections::{BTreeMap, BTreeSet};

/// Conductance standing in for a joint-like element with unknown resistance: 0.05 mΩ, in siemens
const NEAR_SHORT: f64 = 20_000.0;
/// A source's resistance when it isn't known, 5 mΩ. It only keeps the matrix solvable and shares current evenly. The
/// network says the readings rest on it.
const REGULARISED_SOURCE_MILLIOHMS: f64 = 5.0;
const MAX_ITERATIONS: u32 = 200;

/// `LDLᵀ` of a symmetric matrix by elimination in minimum-degree order. Grounded nodes are not in the matrix.
pub struct Factor {
    size: usize,
    order: Vec<usize>,
    pivots: Vec<f64>,
    columns: Vec<Vec<(usize, f64)>>,
    grounded: Vec<bool>,
}

impl Factor {
    pub fn new(size: usize, entries: &[(usize, usize, f64)], grounded: Vec<bool>) -> Self {
        let mut rows: Vec<BTreeMap<usize, f64>> = vec![BTreeMap::new(); size];
        for &(a, b, value) in entries {
            if grounded[a] || grounded[b] {
                continue;
            }
            *rows[a].entry(b).or_insert(0.0) += value;
        }
        let mut order = Vec::with_capacity(size);
        let mut pivots = vec![0.0; size];
        let mut columns: Vec<Vec<(usize, f64)>> = vec![Vec::new(); size];
        let mut eliminated = vec![false; size];
        for _ in 0..size {
            let mut best: Option<(usize, usize)> = None;
            for node in 0..size {
                if !eliminated[node] && !grounded[node] {
                    let degree = rows[node].len();
                    if best.is_none_or(|(_, smallest)| degree < smallest) {
                        best = Some((node, degree));
                    }
                }
            }
            let Some((pivot, _)) = best else {
                break;
            };
            eliminated[pivot] = true;
            order.push(pivot);
            let row = std::mem::take(&mut rows[pivot]);
            let pivot_value = row.get(&pivot).copied().unwrap_or(0.0);
            pivots[pivot] = pivot_value;
            let others: Vec<(usize, f64)> = row.into_iter().filter(|(index, _)| *index != pivot && !eliminated[*index]).collect();
            for &(i, a_ip) in &others {
                rows[i].remove(&pivot);
                if pivot_value.abs() < 1e-30 {
                    continue;
                }
                for &(j, a_pj) in &others {
                    *rows[i].entry(j).or_insert(0.0) -= a_ip * a_pj / pivot_value;
                }
            }
            columns[pivot] = others;
        }
        return Self { size, order, pivots, columns, grounded };
    }

    pub fn solve(&self, rhs: &mut [f64]) {
        for &p in &self.order {
            let pivot = self.pivots[p];
            if pivot.abs() < 1e-30 {
                continue;
            }
            let value = rhs[p];
            for &(i, a) in &self.columns[p] {
                rhs[i] -= a / pivot * value;
            }
        }
        for &p in self.order.iter().rev() {
            let pivot = self.pivots[p];
            if pivot.abs() < 1e-30 {
                rhs[p] = 0.0;
                continue;
            }
            let mut value = rhs[p];
            for &(i, a) in &self.columns[p] {
                value -= a * rhs[i];
            }
            rhs[p] = value / pivot;
        }
        for node in 0..self.size {
            if self.grounded[node] {
                rhs[node] = 0.0;
            }
        }
    }
}

/// An element with resistance between two nodes
#[derive(Debug, Clone, Copy)]
pub enum Element {
    Wire(usize),
    Bridge(usize),
}

#[derive(Debug, Clone, Copy)]
pub struct Branch {
    pub element: Element,
    pub a: usize,
    pub b: usize,
    pub conductance: f64,
}

/// The linear part of a network, with some elements left out because they are open or blown
pub struct Network {
    pub branches: Vec<Branch>,
    pub sources: Vec<NortonSource>,
    pub factor: Factor,
    /// Node to the id of its connected piece
    pub piece: Vec<usize>,
    pub size: usize,
}

#[derive(Debug, Clone, Copy)]
pub struct NortonSource {
    pub device: usize,
    pub hot: usize,
    pub cold: usize,
    pub voltage: f64,
    pub conductance: f64,
}

fn union_find_pieces(size: usize, branches: &[Branch], sources: &[NortonSource]) -> Vec<usize> {
    let mut union = super::model::UnionFind::new(size);
    for branch in branches {
        union.union(branch.a, branch.b);
    }
    for source in sources {
        union.union(source.hot, source.cold);
    }
    return union.compact().0;
}

pub fn build_network(model: &Model, branches: Vec<Branch>, sources: Vec<NortonSource>) -> Network {
    let size = model.hard_count;
    let piece = union_find_pieces(size, &branches, &sources);
    let mut entries: Vec<(usize, usize, f64)> = Vec::with_capacity(branches.len() * 4 + sources.len() * 4 + size);
    let mut stamp = |a: usize, b: usize, g: f64| {
        entries.push((a, a, g));
        entries.push((b, b, g));
        entries.push((a, b, -g));
        entries.push((b, a, -g));
    };
    for branch in &branches {
        if branch.a != branch.b {
            stamp(branch.a, branch.b, branch.conductance);
        }
    }
    for source in &sources {
        if source.hot != source.cold {
            stamp(source.hot, source.cold, source.conductance);
        }
    }
    let mut grounded = vec![false; size];
    let mut seen: BTreeSet<usize> = BTreeSet::new();
    // Ground a source's cold side where there is one, so the readings are above the lowest terminal
    for source in &sources {
        if seen.insert(piece[source.cold]) {
            grounded[source.cold] = true;
        }
    }
    for node in 0..size {
        if seen.insert(piece[node]) {
            grounded[node] = true;
        }
    }
    entries.push((0, 0, 0.0));
    let factor = Factor::new(size, &entries, grounded);
    return Network { branches, sources, factor, piece, size };
}

/// Branch list of the project at design state, every switch closed. Unknown resistance counts as near zero.
pub fn branches(model: &Model, data: Option<&SizingData>, is_open: impl Fn(usize) -> bool) -> (Vec<Branch>, Vec<String>) {
    let mut list = Vec::with_capacity(model.wires.len() + model.bridges.len());
    let mut assumptions: BTreeSet<String> = BTreeSet::new();
    for (index, wire) in model.wires.iter().enumerate() {
        let r20 = wire.area.and_then(|area| data.and_then(|data| data.resistance_20(area)));
        let metres = wire.length.or(wire.estimated_length);
        let conductance = match (r20, metres) {
            (Some(r20), Some(metres)) if metres > 0.0 => 1000.0 / wire_resistance(r20, metres, 30.0),
            _ => {
                assumptions.insert("A cable has no known resistance yet, so its drop is left out".to_string());
                NEAR_SHORT
            }
        };
        if wire.length.is_none() && r20.is_some() && metres.is_some() {
            assumptions.insert("A length is not confirmed, so the drawn length is used".to_string());
        }
        list.push(Branch { element: Element::Wire(index), a: model.hard[wire.a], b: model.hard[wire.b], conductance });
    }
    for (index, bridge) in model.bridges.iter().enumerate() {
        if is_open(index) {
            continue;
        }
        let device = &model.devices[bridge.device];
        let conductance = known::<Milliohms>(device.facts, "resistance").map_or(NEAR_SHORT, |milliohms| 1000.0 / milliohms.max(0.001));
        list.push(Branch { element: Element::Bridge(index), a: model.hard[bridge.a], b: model.hard[bridge.b], conductance });
    }
    return (list, assumptions.into_iter().collect());
}

/// A current drawn from `hot` and returned at `cold`
#[derive(Debug, Clone, Copy)]
pub struct Injection {
    pub hot: usize,
    pub cold: usize,
    pub amps: f64,
}

/// Solves one set of injections with every source a fixed voltage. Injections with no way back are left out.
pub fn solve_injections(network: &Network, injections: &[Injection], with_source_voltage: bool) -> Vec<f64> {
    let mut rhs = vec![0.0; network.size];
    for injection in injections {
        if network.piece[injection.hot] != network.piece[injection.cold] {
            continue;
        }
        rhs[injection.hot] -= injection.amps;
        rhs[injection.cold] += injection.amps;
    }
    if with_source_voltage {
        for source in &network.sources {
            let current = source.voltage * source.conductance;
            rhs[source.hot] += current;
            rhs[source.cold] -= current;
        }
    }
    network.factor.solve(&mut rhs);
    return rhs;
}

pub fn branch_currents(network: &Network, voltages: &[f64]) -> Vec<f64> {
    return network.branches.iter().map(|branch| (voltages[branch.a] - voltages[branch.b]) * branch.conductance).collect();
}

/// The design current on every wire and pass-through device, signed from `a` to `b`
pub struct DesignCurrents {
    pub network: Network,
    /// By branch: the discharge case
    pub discharge: Vec<f64>,
    pub discharge_vd: Vec<f64>,
    /// By branch: the same two with what's assumed about each device at its kindest, for telling a failure that rests on
    /// an assumption from a real one
    pub discharge_kindest: Vec<f64>,
    pub discharge_vd_kindest: Vec<f64>,
    /// By branch: every charger on, loads off
    pub charge: Vec<f64>,
    /// By branch: how much current a device with unknown data would add. Non-zero means the design current is a floor.
    pub unknown: Vec<f64>,
    /// By branch: that for what draws, and for what feeds
    pub unknown_draw: Vec<f64>,
    pub unknown_feed: Vec<f64>,
    pub assumptions_by_device: BTreeMap<usize, Vec<String>>,
}

/// What one device draws, or feeds, for the design case
#[derive(Debug, Clone, Default)]
pub struct DeviceCurrents {
    pub ib: Option<f64>,
    pub ivd: Option<f64>,
    pub i_peak: Option<f64>,
    pub charge: Option<f64>,
    /// `ib` and `ivd` with what's assumed about this device at its kindest. Null when nothing is assumed.
    pub ib_kindest: Option<f64>,
    pub ivd_kindest: Option<f64>,
    pub assumptions: Vec<String>,
}

impl DeviceCurrents {
    /// This device's currents with what's assumed about it at its kindest
    pub fn kindest(&self) -> Self {
        return Self { ib: self.ib_kindest.or(self.ib), ivd: self.ivd_kindest.or(self.ivd), ..self.clone() };
    }
}

fn sources_for_design(model: &Model) -> Vec<NortonSource> {
    let mut sources = Vec::new();
    let conductance = 1000.0 / REGULARISED_SOURCE_MILLIOHMS;
    for (index, device) in model.devices.iter().enumerate() {
        let side = match device.kind {
            DeviceKind::Battery | DeviceKind::ShoreInlet => None,
            DeviceKind::Converter if !output_has_battery(model, index) => Some("output"),
            DeviceKind::InverterCharger => Some("ac-output"),
            DeviceKind::Mppt => Some("input"),
            _ => continue,
        };
        let (hot, cold) = terminals(model, index, side);
        if let (Some(hot), Some(cold)) = (hot, cold) {
            let conductance = known::<Milliohms>(device.facts, "internalResistance").map_or(conductance, |milliohms| 1000.0 / milliohms.max(0.001));
            sources.push(NortonSource { device: index, hot: model.hard[hot], cold: model.hard[cold], voltage: 0.0, conductance });
        }
    }
    return sources;
}

/// A converter that charges rather than regulates: fed from the mains, or set above its nominal output for absorption
fn is_charger(model: &Model, device: usize) -> bool {
    let entry = &model.devices[device];
    let is_mains_fed = terminals(model, device, Some("input")).0.is_some_and(|port| model.ports[port].polarity.is_some_and(Polarity::is_ac));
    let is_above_nominal = entry.volts("outputVoltage").zip(entry.volts("outputNominalVoltage")).is_some_and(|(output, nominal)| output > nominal * 1.05);
    return is_mains_fed || is_above_nominal;
}

pub fn output_has_battery(model: &Model, device: usize) -> bool {
    let (hot, _) = terminals(model, device, Some("output"));
    let Some(hot) = hot else {
        return false;
    };
    // Only a battery on the output's own conductor. A common negative joins a converter's output to the battery it draws from
    // without charging it, so a shared return says nothing.
    let net = model.nets[hot];
    return model.devices.iter().any(|candidate| candidate.kind == DeviceKind::Battery && candidate.ports.iter().any(|&port| model.nets[port] == net));
}

/// A mains charger has no AC output for its DC side to supply, so it never draws from the battery, whatever it states
fn draws_nothing(model: &Model, device: usize) -> bool {
    return model.devices[device].kind == DeviceKind::InverterCharger && !has_side(model, device, "ac-output");
}

pub fn design_currents(model: &Model, data: Option<&SizingData>, currents: &BTreeMap<usize, DeviceCurrents>) -> DesignCurrents {
    let (branch_list, _) = branches(model, data, |_| false);
    let network = build_network(model, branch_list, sources_for_design(model));
    let mut discharge = Vec::new();
    let mut discharge_vd = Vec::new();
    let mut discharge_kindest = Vec::new();
    let mut discharge_vd_kindest = Vec::new();
    let mut charge = Vec::new();
    let mut unknown = Vec::new();
    let mut unknown_draw = Vec::new();
    let mut unknown_feed = Vec::new();
    let mut has_kindest = false;
    for (index, device) in model.devices.iter().enumerate() {
        let Some(entry) = currents.get(&index) else {
            continue;
        };
        let drawing_side = match device.kind {
            DeviceKind::Load => Some(None),
            DeviceKind::Converter => Some(Some("input")),
            DeviceKind::InverterCharger => Some(Some("dc")),
            _ => None,
        };
        if let Some(side) = drawing_side {
            let (hot, cold) = terminals_as_wired(model, index, side);
            if let (Some(hot), Some(cold)) = (hot, cold) {
                let (hot, cold) = (model.hard[hot], model.hard[cold]);
                match entry.ib {
                    Some(amps) => {
                        let vd = entry.ivd.unwrap_or(amps);
                        discharge.push(Injection { hot, cold, amps });
                        discharge_vd.push(Injection { hot, cold, amps: vd });
                        discharge_kindest.push(Injection { hot, cold, amps: entry.ib_kindest.unwrap_or(amps) });
                        discharge_vd_kindest.push(Injection { hot, cold, amps: entry.ivd_kindest.unwrap_or(vd) });
                        has_kindest = has_kindest || entry.ib_kindest.is_some() || entry.ivd_kindest.is_some();
                    }
                    // A part with no way of drawing from this side, such as a mains charger's DC side, draws nothing
                    None if draws_nothing(model, index) => {}
                    None => {
                        unknown.push(Injection { hot, cold, amps: 1.0 });
                        unknown_draw.push(Injection { hot, cold, amps: 1.0 });
                    }
                }
            }
        }
        let feeding_side = match device.kind {
            DeviceKind::Converter if output_has_battery(model, index) => Some(Some("output")),
            DeviceKind::InverterCharger => Some(Some("dc")),
            DeviceKind::Mppt => Some(Some("output")),
            DeviceKind::Alternator => Some(None),
            _ => None,
        };
        if let Some(side) = feeding_side {
            let (hot, cold) = terminals_as_wired(model, index, side);
            if let (Some(hot), Some(cold)) = (hot, cold) {
                let (hot, cold) = (model.hard[hot], model.hard[cold]);
                match entry.charge {
                    // A feed is a draw the other way round
                    Some(amps) => charge.push(Injection { hot, cold, amps: -amps }),
                    // A plain inverter publishes no charge current, and what it draws still sizes the cable
                    // One with a mains input does charge, by a current nobody states
                    None if device.kind == DeviceKind::InverterCharger && entry.ib.is_some() => {
                        if model.devices[index].ports.iter().any(|&port| model.ports[port].side == Some("ac-input")) {
                            unknown_feed.push(Injection { hot, cold, amps: -1.0 });
                        }
                    }
                    None => {
                        unknown.push(Injection { hot, cold, amps: 1.0 });
                        unknown_feed.push(Injection { hot, cold, amps: -1.0 });
                    }
                }
            }
        }
        if device.kind == DeviceKind::SolarPanel {
            let (hot, cold) = terminals_as_wired(model, index, None);
            if let (Some(hot), Some(cold)) = (hot, cold) {
                let (hot, cold) = (model.hard[hot], model.hard[cold]);
                match (entry.ib, entry.ivd) {
                    (Some(amps), Some(vd)) => {
                        charge.push(Injection { hot, cold, amps: -amps });
                        discharge_vd.push(Injection { hot, cold, amps: -vd });
                        discharge_vd_kindest.push(Injection { hot, cold, amps: -vd });
                    }
                    _ => {
                        unknown.push(Injection { hot, cold, amps: 1.0 });
                        unknown_feed.push(Injection { hot, cold, amps: -1.0 });
                    }
                }
            }
        }
    }
    let to_branches = |set: &[Injection]| if set.is_empty() { vec![0.0; network.branches.len()] } else { branch_currents(&network, &solve_injections(&network, set, false)) };
    let discharge_currents = to_branches(&discharge);
    let discharge_vd_currents = to_branches(&discharge_vd);
    let (discharge_kindest_currents, discharge_vd_kindest_currents) = if has_kindest { (to_branches(&discharge_kindest), to_branches(&discharge_vd_kindest)) } else { (discharge_currents.clone(), discharge_vd_currents.clone()) };
    let charge_currents = to_branches(&charge);
    let unknown_currents = to_branches(&unknown);
    let unknown_draw_currents = to_branches(&unknown_draw);
    let unknown_feed_currents = to_branches(&unknown_feed);
    let assumptions_by_device = currents.iter().map(|(index, entry)| (*index, entry.assumptions.clone())).collect();
    return DesignCurrents {
        network,
        discharge: discharge_currents,
        discharge_vd: discharge_vd_currents,
        discharge_kindest: discharge_kindest_currents,
        discharge_vd_kindest: discharge_vd_kindest_currents,
        charge: charge_currents,
        unknown: unknown_currents,
        unknown_draw: unknown_draw_currents,
        unknown_feed: unknown_feed_currents,
        assumptions_by_device,
    };
}

/// What each device does when solved for the scenario
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeviceRun {
    Off,
    On,
    NoSupply,
    Undervoltage,
    ReversePolarity,
    NoData,
}

/// The scenario's answer for one connected network or the whole project
pub struct Simulation {
    pub voltages: Vec<f64>,
    pub network: Network,
    pub currents: Vec<f64>,
    pub is_converged: bool,
    pub iterations: u32,
    pub load_state: BTreeMap<usize, DeviceRun>,
    pub load_current: BTreeMap<usize, f64>,
    pub assumptions: Vec<String>,
    pub blown: BTreeSet<usize>,
    pub overloaded: BTreeSet<usize>,
    pub open: BTreeSet<usize>,
}

/// Where a protective device carries too much and where it opens. `assumption` says what the second rests on, and counts
/// only for a device past its rating, as below that it makes no difference.
pub struct Opening {
    pub rating: f64,
    pub opening: f64,
    pub assumption: Option<String>,
}

pub struct SimulationInput<'a> {
    pub on: &'a dyn Fn(usize) -> bool,
    pub is_open: &'a dyn Fn(usize) -> bool,
    pub opens_at: &'a dyn Fn(usize) -> Option<Opening>,
}

struct Draw {
    device: usize,
    hot: usize,
    cold: usize,
    kind: DrawKind,
    nominal: Option<f64>,
    cut_out: Option<f64>,
}

enum DrawKind {
    Current(f64),
    Power(f64),
    /// A converter's input: whatever its output delivered, divided by its efficiency
    Linked { output: usize, efficiency: f64 },
}

/// Where a converter's output is a fixed voltage or a current
fn feed_of(model: &Model, device: usize, on: &dyn Fn(usize) -> bool) -> Option<(usize, usize, f64)> {
    let entry = &model.devices[device];
    let (side, current) = match entry.kind {
        DeviceKind::Converter => ("output", known::<Amps>(entry.facts, "outputCurrent")),
        DeviceKind::Mppt => ("output", known::<Amps>(entry.facts, "outputCurrent")),
        DeviceKind::InverterCharger => ("dc", known::<Amps>(entry.facts, "chargeCurrent")),
        DeviceKind::Alternator => ("", known::<Amps>(entry.facts, "ratedCurrent")),
        _ => return None,
    };
    if !on(device) {
        return None;
    }
    let (hot, cold) = terminals(model, device, if side.is_empty() { None } else { Some(side) });
    return Some((model.hard[hot?], model.hard[cold?], current?));
}

fn shore_on_net(model: &Model, net: usize, on: &dyn Fn(usize) -> bool) -> bool {
    return model.devices.iter().enumerate().any(|(index, device)| device.kind == DeviceKind::ShoreInlet && on(index) && device.ports.iter().any(|&port| model.nets[port] == net));
}

/// What's said of a device whose rated power is taken as what it draws, as nothing says what it loses
pub(super) fn no_loss_assumption(name: &str) -> String {
    return format!("{name}: efficiency unknown, its rated power is taken as what it draws");
}

/// A device's stated efficiency, or the pack's assumed figure, and then says so
fn efficiency_or_assumed(device: &super::model::Device, data: Option<&SizingData>, assumptions: &mut Vec<String>) -> f64 {
    if let Some(stated) = device.efficiency() {
        return stated;
    }
    let assumed = data.map_or(1.0, |data| data.setting("assumedEfficiency"));
    let said = format!("{}: efficiency unknown, assumed {:.0} %", device.name(), assumed * 100.0);
    if !assumptions.contains(&said) {
        assumptions.push(said);
    }
    return assumed;
}

/// Runs the scenario. Fuses over their opening current blow one at a time and the network solves again.
pub fn simulate(model: &Model, data: Option<&SizingData>, input: &SimulationInput) -> Simulation {
    let mut blown: BTreeSet<usize> = BTreeSet::new();
    let mut opening_assumptions: BTreeSet<String> = BTreeSet::new();
    let mut total_iterations = 0;
    let open_bridges: Vec<bool> = model.bridges.iter().map(|bridge| (input.is_open)(bridge.device)).collect();
    loop {
        let result = solve_scenario(model, data, input, &open_bridges, &blown);
        total_iterations += result.iterations;
        let mut overloaded = BTreeSet::new();
        let mut worst: Option<(usize, f64)> = None;
        if result.is_converged {
            for (position, branch) in result.network.branches.iter().enumerate() {
                let Element::Bridge(bridge) = branch.element else {
                    continue;
                };
                let device = model.bridges[bridge].device;
                let Some(Opening { rating, opening, assumption }) = (input.opens_at)(device) else {
                    continue;
                };
                let amps = result.currents[position].abs();
                if amps > rating {
                    opening_assumptions.extend(assumption);
                }
                if amps > opening {
                    let ratio = amps / opening;
                    if worst.is_none_or(|(_, highest)| ratio > highest) {
                        worst = Some((device, ratio));
                    }
                } else if amps > rating {
                    overloaded.insert(device);
                }
            }
        }
        if let Some((device, _)) = worst {
            if blown.insert(device) {
                continue;
            }
        }
        let mut result = result;
        result.iterations = total_iterations;
        result.assumptions.extend(opening_assumptions);
        result.blown = blown;
        result.overloaded = overloaded;
        return result;
    }
}

fn solve_scenario(model: &Model, data: Option<&SizingData>, input: &SimulationInput, open_bridges: &[bool], blown: &BTreeSet<usize>) -> Simulation {
    let (branch_list, mut assumptions) = branches(model, data, |index| open_bridges[index] || blown.contains(&model.bridges[index].device));
    let mut sources: Vec<NortonSource> = Vec::new();
    let mut draws: Vec<Draw> = Vec::new();
    let mut feeds: Vec<(usize, usize, usize, f64)> = Vec::new();
    let mut linked_output_voltage: BTreeMap<usize, (usize, usize, usize)> = BTreeMap::new();
    let mut load_state: BTreeMap<usize, DeviceRun> = BTreeMap::new();
    let mut unknown_source = false;

    for (index, device) in model.devices.iter().enumerate() {
        let is_on = (input.on)(index);
        match device.kind {
            DeviceKind::Battery => {
                let (hot, cold) = terminals(model, index, None);
                let (Some(hot), Some(cold), Some(voltage)) = (hot, cold, device.volts("nominalVoltage")) else {
                    assumptions.push(format!("{} has no known voltage or polarity, so it is left out", device.name()));
                    continue;
                };
                let resistance = known::<Milliohms>(device.facts, "internalResistance");
                if resistance.is_none() {
                    unknown_source = true;
                }
                sources.push(NortonSource {
                    device: index,
                    hot: model.hard[hot],
                    cold: model.hard[cold],
                    voltage,
                    conductance: 1000.0 / resistance.unwrap_or(REGULARISED_SOURCE_MILLIOHMS).max(0.001),
                });
            }
            DeviceKind::ShoreInlet if is_on => {
                let (hot, cold) = terminals(model, index, None);
                if let (Some(hot), Some(cold), Some(voltage)) = (hot, cold, device.volts("nominalVoltage")) {
                    sources.push(NortonSource { device: index, hot: model.hard[hot], cold: model.hard[cold], voltage, conductance: 1000.0 / REGULARISED_SOURCE_MILLIOHMS });
                }
            }
            DeviceKind::Load => {
                let (hot, cold) = terminals(model, index, None);
                let (Some(hot), Some(cold)) = (hot, cold) else {
                    load_state.insert(index, DeviceRun::NoData);
                    continue;
                };
                if !is_on {
                    load_state.insert(index, DeviceRun::Off);
                    continue;
                }
                let current = device.rated_current(model.voltage_across(hot, cold).map(f64::abs));
                let power = known::<Watts>(device.facts, "ratedPower");
                let kind = match (current, power) {
                    (Some(amps), _) => DrawKind::Current(amps),
                    (None, Some(watts)) => {
                        if device.efficiency().is_none() {
                            assumptions.push(no_loss_assumption(device.name()));
                        }
                        DrawKind::Power(watts / device.efficiency().unwrap_or(1.0))
                    }
                    (None, None) => {
                        load_state.insert(index, DeviceRun::NoData);
                        assumptions.push(format!("{} has no known current or power, so its draw is left out", device.name()));
                        continue;
                    }
                };
                draws.push(Draw {
                    device: index,
                    hot: model.hard[hot],
                    cold: model.hard[cold],
                    kind,
                    nominal: device.volts("nominalVoltage"),
                    cut_out: device.volts("cutOutVoltage"),
                });
                load_state.insert(index, DeviceRun::On);
            }
            DeviceKind::Converter | DeviceKind::Mppt | DeviceKind::Alternator | DeviceKind::InverterCharger => {
                if device.kind == DeviceKind::InverterCharger && is_on {
                    let efficiency = efficiency_or_assumed(device, data, &mut assumptions);
                    let (ac_in_hot, ac_in_cold) = terminals(model, index, Some("ac-input"));
                    let has_shore = ac_in_hot.is_some_and(|port| shore_on_net(model, model.nets[port], input.on));
                    let (hot, cold) = terminals(model, index, Some("ac-output"));
                    if let (Some(hot), Some(cold), Some(voltage)) = (hot, cold, device.volts("acVoltage")) {
                        sources.push(NortonSource { device: index, hot: model.hard[hot], cold: model.hard[cold], voltage, conductance: 1000.0 / REGULARISED_SOURCE_MILLIOHMS });
                        linked_output_voltage.insert(index, (model.hard[hot], model.hard[cold], sources.len() - 1));
                    }
                    if has_shore {
                        // Shore power passes through and charges the battery. What it delivers comes off the AC input.
                        if let Some((dc_hot, dc_cold, amps)) = feed_of(model, index, input.on) {
                            feeds.push((index, dc_hot, dc_cold, amps));
                        }
                        if let (Some(in_hot), Some(in_cold)) = (ac_in_hot, ac_in_cold) {
                            draws.push(Draw {
                                device: index,
                                hot: model.hard[in_hot],
                                cold: model.hard[in_cold],
                                kind: DrawKind::Linked { output: index, efficiency },
                                nominal: device.volts("acVoltage"),
                                cut_out: None,
                            });
                        }
                    } else {
                        let (dc_hot, dc_cold) = terminals(model, index, Some("dc"));
                        if let (Some(dc_hot), Some(dc_cold)) = (dc_hot, dc_cold) {
                            draws.push(Draw {
                                device: index,
                                hot: model.hard[dc_hot],
                                cold: model.hard[dc_cold],
                                kind: DrawKind::Linked { output: index, efficiency },
                                nominal: device.volts("nominalVoltage"),
                                cut_out: device.volts("inputVoltageMin"),
                            });
                        }
                    }
                    load_state.insert(index, DeviceRun::On);
                    continue;
                }
                let has_battery_after = device.kind == DeviceKind::Alternator || device.kind == DeviceKind::Mppt || output_has_battery(model, index);
                if has_battery_after {
                    if let Some((hot, cold, amps)) = feed_of(model, index, input.on) {
                        feeds.push((index, hot, cold, amps));
                        load_state.insert(index, DeviceRun::On);
                        if device.kind == DeviceKind::Converter {
                            let (in_hot, in_cold) = terminals(model, index, Some("input"));
                            if let (Some(in_hot), Some(in_cold)) = (in_hot, in_cold) {
                                draws.push(Draw {
                                    device: index,
                                    hot: model.hard[in_hot],
                                    cold: model.hard[in_cold],
                                    kind: DrawKind::Linked { output: index, efficiency: efficiency_or_assumed(device, data, &mut assumptions) },
                                    nominal: device.volts("inputNominalVoltage"),
                                    cut_out: device.volts("inputVoltageMin"),
                                });
                            }
                        }
                    } else if is_on {
                        load_state.insert(index, DeviceRun::NoData);
                    } else {
                        load_state.insert(index, DeviceRun::Off);
                    }
                } else if device.kind == DeviceKind::Converter && is_on {
                    let (hot, cold) = terminals(model, index, Some("output"));
                    let voltage = device.volts("outputVoltage").or_else(|| device.volts("outputNominalVoltage"));
                    if let (Some(hot), Some(cold), Some(voltage)) = (hot, cold, voltage) {
                        sources.push(NortonSource { device: index, hot: model.hard[hot], cold: model.hard[cold], voltage, conductance: 1000.0 / REGULARISED_SOURCE_MILLIOHMS });
                        linked_output_voltage.insert(index, (model.hard[hot], model.hard[cold], sources.len() - 1));
                        if is_charger(model, index) {
                            assumptions.push(format!("{} has no battery to charge, and what it holds then isn't on its sheet", device.name()));
                        }
                        let (in_hot, in_cold) = terminals(model, index, Some("input"));
                        if let (Some(in_hot), Some(in_cold)) = (in_hot, in_cold) {
                            draws.push(Draw {
                                device: index,
                                hot: model.hard[in_hot],
                                cold: model.hard[in_cold],
                                kind: DrawKind::Linked { output: index, efficiency: efficiency_or_assumed(device, data, &mut assumptions) },
                                nominal: device.volts("inputNominalVoltage"),
                                cut_out: device.volts("inputVoltageMin"),
                            });
                        }
                        load_state.insert(index, DeviceRun::On);
                    } else {
                        load_state.insert(index, DeviceRun::NoData);
                    }
                } else {
                    load_state.insert(index, DeviceRun::Off);
                }
            }
            _ => {}
        }
    }
    if unknown_source && !sources.is_empty() {
        assumptions.push("A battery's internal resistance is not known, so a small fixed value shares the current".to_string());
    }

    let network = build_network(model, branch_list, sources);
    let mut currents_now: Vec<f64> = draws
        .iter()
        .map(|draw| match draw.kind {
            DrawKind::Current(amps) => amps,
            DrawKind::Power(watts) => watts / draw.nominal.unwrap_or(12.0).max(1.0),
            DrawKind::Linked { .. } => 0.0,
        })
        .collect();
    let mut output_power: BTreeMap<usize, f64> = BTreeMap::new();
    let mut active: Vec<bool> = draws.iter().map(|draw| network.piece[draw.hot] == network.piece[draw.cold] && network.sources.iter().any(|source| network.piece[source.hot] == network.piece[draw.hot])).collect();
    for (draw, is_active) in draws.iter().zip(&active) {
        if !is_active {
            load_state.insert(draw.device, DeviceRun::NoSupply);
        }
    }
    // A device wired backwards shows up in the sources' nominal voltages. It's left out of the solve.
    for (position, draw) in draws.iter().enumerate() {
        let side = match model.devices[draw.device].kind {
            DeviceKind::Converter => Some("input"),
            DeviceKind::InverterCharger => Some("dc"),
            _ => None,
        };
        if let (Some(hot), Some(cold)) = terminals(model, draw.device, side) {
            if model.voltage_across(hot, cold).is_some_and(|across| across < -0.01) {
                active[position] = false;
                load_state.insert(draw.device, DeviceRun::ReversePolarity);
            }
        }
    }

    let mut voltages = vec![0.0; network.size];
    let mut is_converged = false;
    let mut iterations = 0;
    while iterations < MAX_ITERATIONS {
        iterations += 1;
        let mut rhs = vec![0.0; network.size];
        for source in &network.sources {
            let current = source.voltage * source.conductance;
            rhs[source.hot] += current;
            rhs[source.cold] -= current;
        }
        for (position, draw) in draws.iter().enumerate() {
            if active[position] {
                rhs[draw.hot] -= currents_now[position];
                rhs[draw.cold] += currents_now[position];
            }
        }
        for &(_, hot, cold, amps) in &feeds {
            if network.piece[hot] == network.piece[cold] {
                rhs[hot] += amps;
                rhs[cold] -= amps;
            }
        }
        network.factor.solve(&mut rhs);
        let change = rhs.iter().zip(&voltages).map(|(new, old)| (new - old).abs()).fold(0.0, f64::max);
        voltages = rhs;

        // What each linked output delivers now
        output_power.clear();
        for (&device, &(hot, cold, position)) in &linked_output_voltage {
            let source = network.sources[position];
            let across = voltages[hot] - voltages[cold];
            *output_power.entry(device).or_insert(0.0) += (across * ((source.voltage - across) * source.conductance)).max(0.0);
        }
        for &(device, hot, cold, amps) in &feeds {
            *output_power.entry(device).or_insert(0.0) += ((voltages[hot] - voltages[cold]) * amps).max(0.0);
        }

        let mut change_in_current: f64 = 0.0;
        let mut collapsed = false;
        for (position, draw) in draws.iter().enumerate() {
            if !active[position] {
                continue;
            }
            let across = voltages[draw.hot] - voltages[draw.cold];
            if across <= 0.0 && currents_now[position] > 0.0 {
                collapsed = true;
                break;
            }
            if draw.cut_out.is_some_and(|limit| across < limit) && !matches!(draw.kind, DrawKind::Current(_)) {
                active[position] = false;
                load_state.insert(draw.device, DeviceRun::Undervoltage);
                change_in_current = f64::MAX;
                continue;
            }
            let wanted = match draw.kind {
                DrawKind::Current(amps) => amps,
                DrawKind::Power(watts) => {
                    if across <= 0.0 || draw.nominal.is_some_and(|nominal| across < 0.3 * nominal) {
                        collapsed = true;
                        watts / across.max(0.1)
                    } else {
                        watts / across
                    }
                }
                DrawKind::Linked { output, efficiency } => {
                    let delivered = output_power.get(&output).copied().unwrap_or(0.0);
                    if across <= 0.0 {
                        collapsed = collapsed || delivered > 0.0;
                        0.0
                    } else {
                        delivered / efficiency / across
                    }
                }
            };
            let next = currents_now[position] + 0.7 * (wanted - currents_now[position]);
            change_in_current = change_in_current.max((next - currents_now[position]).abs());
            currents_now[position] = next;
        }
        if collapsed {
            break;
        }
        if change < 1e-6 && change_in_current < 1e-5 {
            is_converged = true;
            break;
        }
    }

    let currents = branch_currents(&network, &voltages);
    let mut load_current = BTreeMap::new();
    for (position, draw) in draws.iter().enumerate() {
        if active[position] {
            load_current.insert(draw.device, currents_now[position]);
        }
    }
    let open: BTreeSet<usize> = model.bridges.iter().enumerate().filter(|(index, _)| open_bridges[*index]).map(|(_, bridge)| bridge.device).collect();
    return Simulation {
        voltages,
        network,
        currents,
        is_converged,
        iterations,
        load_state,
        load_current,
        assumptions,
        blown: BTreeSet::new(),
        overloaded: BTreeSet::new(),
        open,
    };
}

