//! The electrical view of a project: which ports are electrical, what each part does, the nets they form and the
//! battery banks in them. Nothing is decided here that needs a limit from a pack.

use super::super::AnalysisContext;
use crate::fact::{flag_of, known, number_of, text_of, value_of, Facts};
use crate::ids::{PlacementId, RunId};
use crate::part::{Behaviour, PartDefinition};
use crate::project::{PortRef, Run};
use crate::units::{AmpHours, Metres, Percent, Quantity, SquareMillimetres, Volts};
use std::collections::{BTreeMap, BTreeSet, HashMap};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Polarity {
    Positive,
    Negative,
    Line,
    Neutral,
    Earth,
}

impl Polarity {
    fn parse(text: &str) -> Option<Self> {
        return match text {
            "positive" => Some(Self::Positive),
            "negative" => Some(Self::Negative),
            "line" => Some(Self::Line),
            "neutral" => Some(Self::Neutral),
            "earth" => Some(Self::Earth),
            _ => None,
        };
    }

    pub fn id(self) -> &'static str {
        return match self {
            Self::Positive => "positive",
            Self::Negative => "negative",
            Self::Line => "line",
            Self::Neutral => "neutral",
            Self::Earth => "earth",
        };
    }

    pub fn is_hot(self) -> bool {
        return matches!(self, Self::Positive | Self::Line);
    }

    pub fn is_return(self) -> bool {
        return matches!(self, Self::Negative | Self::Neutral);
    }

    pub fn is_ac(self) -> bool {
        return matches!(self, Self::Line | Self::Neutral);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum DeviceKind {
    Battery,
    Load,
    Fuse,
    Breaker,
    Rcd,
    Switch,
    Busbar,
    Shunt,
    Converter,
    InverterCharger,
    Mppt,
    SolarPanel,
    ShoreInlet,
    Alternator,
    Chassis,
    Bms,
}

impl DeviceKind {
    fn parse(behaviour: &str) -> Option<Self> {
        return match behaviour {
            "battery" => Some(Self::Battery),
            "load" => Some(Self::Load),
            "fuse" => Some(Self::Fuse),
            "breaker" => Some(Self::Breaker),
            "rcd" => Some(Self::Rcd),
            "switch" => Some(Self::Switch),
            "busbar" => Some(Self::Busbar),
            "shunt" => Some(Self::Shunt),
            "converter" => Some(Self::Converter),
            "inverter-charger" => Some(Self::InverterCharger),
            "mppt" => Some(Self::Mppt),
            "solar-panel" => Some(Self::SolarPanel),
            "shore-inlet" => Some(Self::ShoreInlet),
            "alternator" => Some(Self::Alternator),
            "chassis" => Some(Self::Chassis),
            "bms" => Some(Self::Bms),
            _ => None,
        };
    }

    pub fn id(self) -> &'static str {
        return match self {
            Self::Battery => "battery",
            Self::Load => "load",
            Self::Fuse => "fuse",
            Self::Breaker => "breaker",
            Self::Rcd => "rcd",
            Self::Switch => "switch",
            Self::Busbar => "busbar",
            Self::Shunt => "shunt",
            Self::Converter => "converter",
            Self::InverterCharger => "inverter-charger",
            Self::Mppt => "mppt",
            Self::SolarPanel => "solar-panel",
            Self::ShoreInlet => "shore-inlet",
            Self::Alternator => "alternator",
            Self::Chassis => "chassis",
            Self::Bms => "bms",
        };
    }

    /// Carries current through itself and has no energy of its own
    pub fn is_pass_through(self) -> bool {
        return matches!(self, Self::Fuse | Self::Breaker | Self::Rcd | Self::Switch | Self::Busbar | Self::Shunt | Self::Bms);
    }

    pub fn is_protective(self) -> bool {
        return matches!(self, Self::Fuse | Self::Breaker);
    }
}

#[derive(Debug, Clone)]
pub struct EPort<'a> {
    pub reference: PortRef,
    pub name: &'a str,
    pub facts: &'a Facts,
    pub polarity: Option<Polarity>,
    /// `input`, `output`, `ac-input`, `ac-output`, `dc`, `pv`. Null when the part has one side.
    pub side: Option<&'a str>,
    pub pole: Option<&'a str>,
    pub device: Option<usize>,
}

#[derive(Debug)]
pub struct Device<'a> {
    pub kind: DeviceKind,
    pub placement_id: &'a PlacementId,
    pub definition: &'a PartDefinition,
    pub facts: &'a Facts,
    pub ports: Vec<usize>,
}

impl<'a> Device<'a> {
    pub fn name(&self) -> &'a str {
        return &self.definition.name;
    }

    pub fn volts(&self, name: &str) -> Option<f64> {
        return known::<Volts>(self.facts, name);
    }

    /// The fact on this side's port first, then on the behaviour, so a two-sided part can differ per side
    pub fn fact<Q: Quantity>(&self, model: &Model, port: usize, name: &str) -> Option<f64> {
        return known::<Q>(model.ports[port].facts, name).or_else(|| known::<Q>(self.facts, name));
    }

    pub fn value<'b>(&self, model: &'b Model<'a>, port: usize, name: &str) -> Option<&'a crate::fact::FactValue> {
        return value_of(model.ports[port].facts, name).or_else(|| value_of(self.facts, name));
    }

    pub fn efficiency(&self) -> Option<f64> {
        return known::<Percent>(self.facts, "efficiency").map(|percent| percent / 100.0).or_else(|| number_of(self.facts, "efficiency"));
    }

    pub fn text(&self, name: &str) -> Option<&'a str> {
        return text_of(self.facts, name);
    }

    pub fn flag(&self, name: &str) -> Option<bool> {
        return flag_of(self.facts, name);
    }
}

/// One conductor of a run, between two electrical ports
#[derive(Debug)]
pub struct Wire<'a> {
    pub run_id: &'a RunId,
    pub run: &'a Run,
    pub a: usize,
    pub b: usize,
    pub length: Option<f64>,
    pub estimated_length: Option<f64>,
    pub area: Option<f64>,
    pub material: Option<&'a PartDefinition>,
}

/// Two hard nodes a pass-through device joins, with its resistance when known
#[derive(Debug, Clone, Copy)]
pub struct Bridge {
    pub device: usize,
    pub a: usize,
    pub b: usize,
}

/// The connected ports with nothing between them that has resistance worth counting
pub struct UnionFind {
    parent: Vec<u32>,
}

impl UnionFind {
    pub fn new(count: usize) -> Self {
        return Self { parent: (0..count as u32).collect() };
    }

    pub fn find(&mut self, item: usize) -> usize {
        let mut root = item;
        while self.parent[root] as usize != root {
            let up = self.parent[root] as usize;
            self.parent[root] = self.parent[up];
            root = up;
        }
        return root;
    }

    pub fn union(&mut self, a: usize, b: usize) {
        let (a, b) = (self.find(a), self.find(b));
        if a != b {
            self.parent[a.max(b)] = a.min(b) as u32;
        }
    }

    pub fn compact(&mut self) -> (Vec<usize>, usize) {
        let mut ids: HashMap<usize, usize> = HashMap::new();
        let mut mapped = Vec::with_capacity(self.parent.len());
        for item in 0..self.parent.len() {
            let root = self.find(item);
            let next = ids.len();
            mapped.push(*ids.entry(root).or_insert(next));
        }
        let count = ids.len();
        return (mapped, count);
    }
}

/// A battery bank recognised from its wiring
#[derive(Debug, Clone)]
pub struct Bank {
    pub batteries: Vec<usize>,
    pub series: u32,
    pub strings: u32,
    pub pos_net: usize,
    pub neg_net: usize,
    /// Sum of nominal voltages along a string. Null when a battery's voltage is unknown.
    pub nominal: Option<f64>,
    /// Nets inside the bank, with what they join
    pub midpoints: Vec<usize>,
}

impl Bank {
    pub fn describe(&self) -> String {
        return format!("{}S{}P", self.series, self.strings);
    }
}

#[derive(Debug, Clone)]
pub struct Short {
    pub batteries: Vec<usize>,
    pub net: usize,
    pub through: &'static str,
}

#[derive(Debug, Clone)]
pub struct BankMismatch {
    pub batteries: Vec<usize>,
    pub voltages: (Option<f64>, Option<f64>),
}

/// Batteries in one series string that differ in capacity or model
#[derive(Debug, Clone)]
pub struct SeriesMismatch {
    pub batteries: Vec<usize>,
    pub capacities: Option<(f64, f64)>,
}

#[derive(Debug, Clone)]
pub struct PotentialConflict {
    pub net: usize,
    pub devices: Vec<usize>,
    pub voltages: (f64, f64),
}

pub struct Model<'a> {
    pub ports: Vec<EPort<'a>>,
    pub devices: Vec<Device<'a>>,
    pub wires: Vec<Wire<'a>>,
    pub bridges: Vec<Bridge>,
    /// Port to node, joined only through joints, busbars and a device's own same-polarity ports
    pub hard: Vec<usize>,
    pub hard_count: usize,
    /// Port to net, joined through everything that conducts when closed
    pub nets: Vec<usize>,
    pub net_count: usize,
    /// Net to its potential above the lowest net of its network, from the sources' nominal voltages
    pub potentials: Vec<Option<f64>>,
    pub conflicts: Vec<PotentialConflict>,
    pub banks: Vec<Bank>,
    pub shorts: Vec<Short>,
    pub bank_mismatches: Vec<BankMismatch>,
    pub series_mismatches: Vec<SeriesMismatch>,
    /// Batteries in a series string whose capacity can't be compared
    pub series_unknown: Vec<usize>,
    pub unrecognised_banks: Vec<Vec<usize>>,
    /// Net to the devices with a port on it
    pub net_devices: Vec<Vec<usize>>,
    /// Net to its network, connected through wires and devices. Isolated converter sides stay apart.
    pub network_of_net: Vec<usize>,
    pub network_count: usize,
    pub net_is_ac: Vec<bool>,
    pub port_index: HashMap<PortRef, usize>,
}

/// The ports of a two-terminal device on one side: hot and return
pub fn terminals(model: &Model, device: usize, side: Option<&str>) -> (Option<usize>, Option<usize>) {
    let mut hot = None;
    let mut cold = None;
    for &port in &model.devices[device].ports {
        let entry = &model.ports[port];
        if side.is_some_and(|side| entry.side.is_some_and(|port_side| port_side != side)) {
            continue;
        }
        match entry.polarity {
            Some(polarity) if polarity.is_hot() && hot.is_none() => hot = Some(port),
            Some(polarity) if polarity.is_return() && cold.is_none() => cold = Some(port),
            _ => {}
        }
    }
    return (hot, cold);
}

impl<'a> Model<'a> {
    pub fn build(cx: &AnalysisContext<'a>) -> Self {
        let mut ports: Vec<EPort<'a>> = Vec::new();
        let mut devices: Vec<Device<'a>> = Vec::new();
        let mut port_index: HashMap<PortRef, usize> = HashMap::new();
        let is_electrical = |kind: &crate::ids::PortKindId| -> bool { cx.catalog.port_kind(kind).and_then(|kind| cx.catalog.domain(&kind.domain)).is_some_and(|domain| domain.analysis.as_deref() == Some(super::MODULE_ID)) };

        // Every electrical port of a placed part is listed, connected or not, since what's missing matters too
        for (placement_id, placement) in &cx.project.placements {
            let Some(part) = cx.project.parts.get(&placement.part_id) else {
                continue;
            };
            let mut device_ports: Vec<usize> = Vec::new();
            for port in part.definition.ports.iter().filter(|port| is_electrical(&port.kind)) {
                let reference = PortRef {
                    placement_id: placement_id.clone(),
                    port_id: port.id.clone(),
                };
                port_index.insert(reference.clone(), ports.len());
                device_ports.push(ports.len());
                ports.push(EPort {
                    reference,
                    name: &port.name,
                    facts: &port.facts,
                    polarity: text_of(&port.facts, "polarity").and_then(Polarity::parse),
                    side: text_of(&port.facts, "side"),
                    pole: text_of(&port.facts, "pole"),
                    device: None,
                });
            }
            if device_ports.is_empty() {
                continue;
            }
            for behaviour in &part.definition.behaviours {
                let Some(kind) = DeviceKind::parse(&behaviour.behaviour_type) else {
                    continue;
                };
                for &port in &device_ports {
                    if ports[port].device.is_none() {
                        ports[port].device = Some(devices.len());
                    }
                }
                devices.push(device_of(kind, placement_id, &part.definition, behaviour, device_ports.clone()));
            }
        }

        // Nodes joined with no resistance
        let mut hard_union = UnionFind::new(ports.len());
        for joint in cx.project.joints.values() {
            if let (Some(&a), Some(&b)) = (port_index.get(&joint.a), port_index.get(&joint.b)) {
                hard_union.union(a, b);
            }
        }
        let mut bridges: Vec<Bridge> = Vec::new();
        for (index, device) in devices.iter().enumerate() {
            match device.kind {
                DeviceKind::Busbar | DeviceKind::Chassis => {
                    let mut by_pole: BTreeMap<Option<&str>, Vec<usize>> = BTreeMap::new();
                    for &port in &device.ports {
                        by_pole.entry(ports[port].pole).or_default().push(port);
                    }
                    for members in by_pole.values() {
                        for pair in members.windows(2) {
                            hard_union.union(pair[0], pair[1]);
                        }
                    }
                }
                kind if kind.is_pass_through() => {
                    let mut by_pole: BTreeMap<Option<&str>, Vec<usize>> = BTreeMap::new();
                    for &port in &device.ports {
                        // Only live ports pass through. A case port with `earth` polarity stays off the current path.
                        if ports[port].polarity != Some(Polarity::Earth) {
                            by_pole.entry(ports[port].pole).or_default().push(port);
                        }
                    }
                    for members in by_pole.values() {
                        for pair in members.windows(2) {
                            bridges.push(Bridge { device: index, a: pair[0], b: pair[1] });
                        }
                    }
                }
                _ => {
                    // Several studs of one polarity on one side are one terminal
                    let mut by_role: BTreeMap<(Option<Polarity>, Option<&str>), Vec<usize>> = BTreeMap::new();
                    for &port in &device.ports {
                        if let Some(polarity) = ports[port].polarity {
                            by_role.entry((Some(polarity), ports[port].side)).or_default().push(port);
                        }
                    }
                    for members in by_role.values() {
                        for pair in members.windows(2) {
                            hard_union.union(pair[0], pair[1]);
                        }
                    }
                }
            }
        }
        // Every chassis point is the same metal
        let chassis_ports: Vec<usize> = devices.iter().filter(|device| device.kind == DeviceKind::Chassis).flat_map(|device| device.ports.iter().copied()).collect();
        for pair in chassis_ports.windows(2) {
            hard_union.union(pair[0], pair[1]);
        }

        let (hard, hard_count) = hard_union.compact();

        // Wires
        let mut wires: Vec<Wire<'a>> = Vec::new();
        for (run_id, run) in &cx.project.runs {
            let material = run.material_id.as_ref().and_then(|id| cx.project.parts.get(id)).map(|part| &part.definition);
            let area = material.and_then(|definition| definition.material.as_ref()).and_then(|material| known::<SquareMillimetres>(&material.facts, "crossSection"));
            for conductor in &run.conductors {
                if let (Some(&a), Some(&b)) = (port_index.get(&conductor.a), port_index.get(&conductor.b)) {
                    wires.push(Wire {
                        run_id,
                        run,
                        a,
                        b,
                        length: cx.confirmed_length(run).map(|metres: Metres| metres.0 + run.extra_metres.0),
                        estimated_length: run.length.metres.map(|metres| metres.0 + run.extra_metres.0),
                        area,
                        material,
                    });
                }
            }
        }

        // Nets
        let mut net_union = UnionFind::new(ports.len());
        let mut first_of_node: Vec<Option<usize>> = vec![None; hard_count];
        for port in 0..ports.len() {
            match first_of_node[hard[port]] {
                Some(first) => net_union.union(first, port),
                None => first_of_node[hard[port]] = Some(port),
            }
        }
        for wire in &wires {
            net_union.union(wire.a, wire.b);
        }
        for bridge in &bridges {
            net_union.union(bridge.a, bridge.b);
        }
        let (nets, net_count) = net_union.compact();

        let mut model = Self {
            ports,
            devices,
            wires,
            bridges,
            hard,
            hard_count,
            nets,
            net_count,
            potentials: vec![None; net_count],
            conflicts: Vec::new(),
            banks: Vec::new(),
            shorts: Vec::new(),
            bank_mismatches: Vec::new(),
            series_mismatches: Vec::new(),
            series_unknown: Vec::new(),
            unrecognised_banks: Vec::new(),
            net_devices: vec![Vec::new(); net_count],
            network_of_net: Vec::new(),
            network_count: 0,
            net_is_ac: vec![false; net_count],
            port_index,
        };
        for port in 0..model.ports.len() {
            if model.ports[port].polarity.is_some_and(Polarity::is_ac) {
                let net = model.nets[port];
                model.net_is_ac[net] = true;
            }
        }
        for (index, device) in model.devices.iter().enumerate() {
            if device.kind.is_pass_through() {
                continue;
            }
            let device_nets: BTreeSet<usize> = device.ports.iter().map(|&port| model.nets[port]).collect();
            for net in device_nets {
                model.net_devices[net].push(index);
            }
        }
        model.recognise_banks();
        model.work_out_networks();
        model.work_out_potentials();
        return model;
    }

    pub fn net_of(&self, port: usize) -> usize {
        return self.nets[port];
    }

    pub fn device_at(&self, port: usize) -> Option<&Device<'a>> {
        return self.ports[port].device.map(|index| &self.devices[index]);
    }

    pub fn system_voltage(&self, net: usize) -> Option<f64> {
        let network = self.network_of_net[net];
        let mut highest: Option<f64> = None;
        // A neutral bonded to the chassis can join mains and DC into one network, which is still two voltages
        for (candidate, potential) in self.potentials.iter().enumerate() {
            if self.network_of_net[candidate] == network && self.net_is_ac[candidate] == self.net_is_ac[net] {
                if let Some(value) = potential {
                    highest = Some(highest.map_or(*value, |best: f64| best.max(*value)));
                }
            }
        }
        return highest;
    }

    pub fn is_ac_net(&self, net: usize) -> bool {
        return self.net_is_ac[net];
    }

    /// Collapses batteries in series and in parallel until none can be reduced, so 2S2P and 2P2S read the same
    fn recognise_banks(&mut self) {
        #[derive(Clone)]
        struct Edge<'n> {
            pos: usize,
            neg: usize,
            batteries: Vec<usize>,
            series: u32,
            strings: u32,
            voltage: Option<f64>,
            capacity: Option<f64>,
            models: BTreeSet<(&'n str, &'n str)>,
            midpoints: Vec<usize>,
        }
        let mut edges: Vec<Edge<'a>> = Vec::new();
        for (index, device) in self.devices.iter().enumerate() {
            if device.kind != DeviceKind::Battery {
                continue;
            }
            let (hot, cold) = terminals(self, index, None);
            let (Some(hot), Some(cold)) = (hot, cold) else {
                self.unrecognised_banks.push(vec![index]);
                continue;
            };
            let voltage = device.volts("nominalVoltage");
            if self.nets[hot] == self.nets[cold] {
                self.shorts.push(Short { batteries: vec![index], net: self.nets[hot], through: "its own terminals" });
                continue;
            }
            edges.push(Edge { pos: self.nets[hot], neg: self.nets[cold], batteries: vec![index], series: 1, strings: 1, voltage, capacity: known::<AmpHours>(device.facts, "capacity"), models: device.definition.brand.as_deref().zip(device.definition.model.as_deref()).into_iter().collect(), midpoints: Vec::new() });
        }

        let mut changed = true;
        while changed {
            changed = false;
            // Parallel, and the same pair the other way round, which is a short
            'pairs: for first in 0..edges.len() {
                for second in (first + 1)..edges.len() {
                    if edges[first].pos == edges[second].neg && edges[first].neg == edges[second].pos {
                        let net = edges[first].pos;
                        let mut batteries = edges[first].batteries.clone();
                        batteries.extend(edges[second].batteries.iter().copied());
                        self.shorts.push(Short { batteries, net, through: "each other, positive to negative in a loop" });
                        edges.remove(second);
                        edges.remove(first);
                        changed = true;
                        break 'pairs;
                    }
                    if edges[first].pos == edges[second].pos && edges[first].neg == edges[second].neg {
                        let other = edges.remove(second);
                        let edge = &mut edges[first];
                        let different = match (edge.voltage, other.voltage) {
                            (Some(a), Some(b)) => (a - b).abs() > 0.05 * a.abs().max(b.abs()),
                            _ => false,
                        };
                        if different {
                            let mut batteries = edge.batteries.clone();
                            batteries.extend(other.batteries.iter().copied());
                            self.bank_mismatches.push(BankMismatch { batteries, voltages: (edge.voltage, other.voltage) });
                        }
                        edge.batteries.extend(other.batteries);
                        edge.strings += other.strings;
                        edge.capacity = edge.capacity.zip(other.capacity).map(|(a, b)| a + b);
                        edge.models.extend(other.models);
                        edge.series = edge.series.max(other.series);
                        edge.midpoints.extend(other.midpoints);
                        edge.voltage = match (edge.voltage, other.voltage) {
                            (Some(a), Some(b)) => Some(a.min(b)),
                            _ => None,
                        };
                        changed = true;
                        break 'pairs;
                    }
                }
            }
            if changed {
                continue;
            }
            // Series: a net where exactly two batteries meet, one by its positive and one by its negative
            for first in 0..edges.len() {
                let net = edges[first].neg;
                let touching: Vec<usize> = (0..edges.len()).filter(|&index| edges[index].pos == net || edges[index].neg == net).collect();
                if touching.len() != 2 {
                    continue;
                }
                let Some(&second) = touching.iter().find(|&&index| index != first && edges[index].pos == net) else {
                    continue;
                };
                let lower = edges[second].clone();
                let upper = edges[first].clone();
                if upper.pos == lower.neg {
                    continue;
                }
                let capacities = upper.capacity.zip(lower.capacity);
                if capacities.is_none() {
                    self.series_unknown.extend(upper.batteries.iter().chain(&lower.batteries).copied());
                }
                let is_capacity_different = capacities.is_some_and(|(a, b)| (a - b).abs() > 0.05 * a.max(b));
                // A part with no brand and model stated can't differ by them
                let is_model_different = !upper.models.is_empty() && !lower.models.is_empty() && upper.models != lower.models;
                if is_capacity_different || is_model_different {
                    let mut involved = upper.batteries.clone();
                    involved.extend(lower.batteries.iter().copied());
                    self.series_mismatches.push(SeriesMismatch { batteries: involved, capacities: capacities.filter(|_| is_capacity_different) });
                }
                let capacity = capacities.map(|(a, b)| a.min(b));
                let mut models = upper.models;
                models.extend(lower.models);
                let mut batteries = upper.batteries;
                batteries.extend(lower.batteries);
                let mut midpoints = upper.midpoints;
                midpoints.extend(lower.midpoints);
                midpoints.push(net);
                let merged = Edge {
                    pos: upper.pos,
                    neg: lower.neg,
                    batteries,
                    series: upper.series + lower.series,
                    strings: upper.strings.min(lower.strings),
                    voltage: match (upper.voltage, lower.voltage) {
                        (Some(a), Some(b)) => Some(a + b),
                        _ => None,
                    },
                    capacity,
                    models,
                    midpoints,
                };
                let (high, low) = (first.max(second), first.min(second));
                edges.remove(high);
                edges.remove(low);
                edges.push(merged);
                changed = true;
                break;
            }
        }

        // Two remaining banks that share a net in a way no rule reduces are not recognised, and say so
        let mut touches: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for (index, edge) in edges.iter().enumerate() {
            touches.entry(edge.pos).or_default().push(index);
            touches.entry(edge.neg).or_default().push(index);
        }
        let mut in_unrecognised: BTreeSet<usize> = BTreeSet::new();
        for members in touches.values() {
            if members.len() > 1 {
                in_unrecognised.extend(members.iter().copied());
            }
        }
        for (index, edge) in edges.iter().enumerate() {
            if in_unrecognised.contains(&index) {
                continue;
            }
            self.banks.push(Bank {
                batteries: edge.batteries.clone(),
                series: edge.series,
                strings: edge.strings,
                pos_net: edge.pos,
                neg_net: edge.neg,
                nominal: edge.voltage,
                midpoints: edge.midpoints.clone(),
            });
        }
        if !in_unrecognised.is_empty() {
            let batteries: Vec<usize> = in_unrecognised.iter().flat_map(|&index| edges[index].batteries.iter().copied()).collect();
            self.unrecognised_banks.push(batteries);
        }
    }

    /// Nets connected through anything that joins them electrically, with the two sides of an isolating converter apart
    fn work_out_networks(&mut self) {
        let mut union = UnionFind::new(self.net_count);
        for device in &self.devices {
            let sides: BTreeSet<Option<&str>> = device.ports.iter().map(|&port| self.ports[port].side).collect();
            let sided = sides.len() > 1;
            for side in sides {
                let members: Vec<usize> = device.ports.iter().copied().filter(|&port| !sided || self.ports[port].side == side).map(|port| self.nets[port]).collect();
                for pair in members.windows(2) {
                    union.union(pair[0], pair[1]);
                }
            }
        }
        let (mapped, count) = union.compact();
        self.network_of_net = mapped;
        self.network_count = count;
    }

    /// Each source's nominal voltage between its terminals, walked outwards. A contradiction is a voltage mismatch.
    fn work_out_potentials(&mut self) {
        struct Rise {
            high: usize,
            low: usize,
            voltage: f64,
            device: usize,
        }
        let mut rises: Vec<Rise> = Vec::new();
        for (index, device) in self.devices.iter().enumerate() {
            let side = match device.kind {
                DeviceKind::Battery | DeviceKind::Alternator | DeviceKind::SolarPanel | DeviceKind::ShoreInlet => None,
                DeviceKind::Converter | DeviceKind::Mppt => Some("output"),
                DeviceKind::InverterCharger => Some("dc"),
                _ => continue,
            };
            let voltage = match device.kind {
                DeviceKind::Battery | DeviceKind::Alternator => device.volts("nominalVoltage"),
                DeviceKind::SolarPanel => device.volts("maxPowerVoltage"),
                DeviceKind::ShoreInlet => device.volts("nominalVoltage"),
                DeviceKind::Converter => device.volts("outputNominalVoltage").or_else(|| device.volts("outputVoltage")),
                DeviceKind::Mppt | DeviceKind::InverterCharger => device.volts("nominalVoltage"),
                _ => None,
            };
            let (hot, cold) = terminals(self, index, side);
            if let (Some(hot), Some(cold), Some(voltage)) = (hot, cold, voltage) {
                let (high, low) = (self.nets[hot], self.nets[cold]);
                if high != low {
                    rises.push(Rise { high, low, voltage, device: index });
                }
            }
            if device.kind == DeviceKind::InverterCharger {
                let (hot, cold) = terminals(self, index, Some("ac-output"));
                if let (Some(hot), Some(cold), Some(voltage)) = (hot, cold, device.volts("acVoltage")) {
                    rises.push(Rise { high: self.nets[hot], low: self.nets[cold], voltage, device: index });
                }
            }
        }
        let mut touching: Vec<Vec<usize>> = vec![Vec::new(); self.net_count];
        for (index, rise) in rises.iter().enumerate() {
            touching[rise.high].push(index);
            touching[rise.low].push(index);
        }
        let mut reached_by: Vec<Option<usize>> = vec![None; self.net_count];
        for start in 0..self.net_count {
            if self.potentials[start].is_some() || touching[start].is_empty() {
                continue;
            }
            self.potentials[start] = Some(0.0);
            let mut pending = vec![start];
            let mut members = vec![start];
            while let Some(net) = pending.pop() {
                let here = self.potentials[net].unwrap_or(0.0);
                for &index in &touching[net] {
                    let rise = &rises[index];
                    let (other, there) = if rise.low == net { (rise.high, here + rise.voltage) } else { (rise.low, here - rise.voltage) };
                    match self.potentials[other] {
                        None => {
                            self.potentials[other] = Some(there);
                            reached_by[other] = Some(rise.device);
                            pending.push(other);
                            members.push(other);
                        }
                        Some(existing) => {
                            // Sources of one system differ a little, such as 12.8 V and 12 V, and the net at the bottom sits near zero
                            if (existing - there).abs() > 0.25 * existing.abs().max(there.abs()).max(rise.voltage).max(1.0) {
                                let mut devices = vec![rise.device];
                                if let Some(previous) = reached_by[other] {
                                    if previous != rise.device {
                                        devices.push(previous);
                                    }
                                }
                                if !self.conflicts.iter().any(|conflict| conflict.net == other) {
                                    self.conflicts.push(PotentialConflict { net: other, devices, voltages: (existing, there) });
                                }
                            }
                        }
                    }
                }
            }
            let lowest = members.iter().filter_map(|&net| self.potentials[net]).fold(f64::INFINITY, f64::min);
            for &net in &members {
                self.potentials[net] = self.potentials[net].map(|value| value - lowest);
            }
        }
    }

    /// The voltage a two-terminal device sees from the sources' nominal voltages. Negative means it's wired backwards.
    pub fn voltage_across(&self, hot: usize, cold: usize) -> Option<f64> {
        if self.network_of_net[self.nets[hot]] != self.network_of_net[self.nets[cold]] {
            return None;
        }
        return Some(self.potentials[self.nets[hot]]? - self.potentials[self.nets[cold]]?);
    }

}

fn device_of<'a>(kind: DeviceKind, placement_id: &'a PlacementId, definition: &'a PartDefinition, behaviour: &'a Behaviour, ports: Vec<usize>) -> Device<'a> {
    return Device {
        kind,
        placement_id,
        definition,
        facts: &behaviour.facts,
        ports,
    };
}

/// Resistance of one conductor at a temperature, in milliohms
pub fn wire_resistance(r20: f64, metres: f64, temperature: f64) -> f64 {
    return r20 * metres * (1.0 + 0.00393 * (temperature - 20.0));
}
