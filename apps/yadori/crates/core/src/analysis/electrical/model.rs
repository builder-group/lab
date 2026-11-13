//! The electrical view of a project: which ports are electrical, what each part does, the nets they form and the
//! battery banks in them. Nothing is decided here that needs a limit from a pack.

use super::super::AnalysisContext;
use crate::fact::{flag_of, known, number_of, text_of, value_of, Facts};
use crate::ids::{PlacementId, RunId};
use crate::part::{Behaviour, PartDefinition};
use crate::project::{PortRef, Run};
use crate::units::{AmpHours, Amps, Metres, Percent, Quantity, SquareMillimetres, Volts};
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
    /// Draws so little that nothing asks what it draws, and it still has a cable from the battery
    Monitor,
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
            "monitor" => Some(Self::Monitor),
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
            Self::Monitor => "monitor",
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

/// How far a supply may sit from a part's nominal voltage and still be that voltage
pub const NOMINAL_TOLERANCE: f64 = 0.25;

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

    /// The rows of a part that states its current at each voltage it runs on
    pub fn voltage_options(&self) -> Vec<(f64, f64)> {
        let Some(rows) = value_of(self.facts, "currentByVoltage").and_then(crate::fact::FactValue::as_list) else {
            return Vec::new();
        };
        return rows.iter().filter_map(|row| Some((row.field("voltage")?.as_number()?, row.field("current")?.as_number()?))).collect();
    }

    /// What a load draws on this supply: the row for that voltage where it states them, and otherwise its one rated current.
    /// With no supply to go by, or none of its voltages, a part that states rows has no figure.
    pub fn rated_current(&self, supply: Option<f64>) -> Option<f64> {
        let options = self.voltage_options();
        if options.is_empty() {
            return known::<Amps>(self.facts, "ratedCurrent");
        }
        let supply = supply?;
        return options.iter().filter(|(voltage, _)| (supply - voltage).abs() <= voltage * NOMINAL_TOLERANCE).min_by(|a, b| (supply - a.0).abs().total_cmp(&(supply - b.0).abs())).map(|(_, current)| *current);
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
    /// Net to which way round it sits against the sources, with a voltage nobody states counted as one volt. How a thing is
    /// wired doesn't wait for a figure, so this reads polarity where no potential can.
    pub signs: Vec<Option<(usize, f64)>>,
    /// Net to the walk that gave it a potential. Two nets of different walks have no known voltage between them.
    pub potential_piece: Vec<Option<usize>>,
    /// Walks that gave one net two voltages, so nothing inside them is known
    pub conflicted_pieces: BTreeSet<usize>,
    pub conflicts: Vec<PotentialConflict>,
    pub banks: Vec<Bank>,
    pub shorts: Vec<Short>,
    pub bank_mismatches: Vec<BankMismatch>,
    pub series_mismatches: Vec<SeriesMismatch>,
    /// Batteries in a series string whose capacity can't be compared
    pub series_unknown: Vec<usize>,
    /// Batteries in parallel whose voltages can't be compared
    pub parallel_unknown: Vec<usize>,
    pub unrecognised_banks: Vec<Vec<usize>>,
    /// What's left of a layout no rule reduces, each piece by its own terminals. What rests on the whole bank doesn't read these,
    /// and what follows a cable out from a terminal does, since that doesn't depend on how the bank is laid out.
    pub unread_banks: Vec<Bank>,
    /// Net to the devices with a port on it
    pub net_devices: Vec<Vec<usize>>,
    /// Net to its network, connected through wires and devices. Isolated converter sides stay apart.
    pub network_of_net: Vec<usize>,
    pub network_count: usize,
    pub net_is_ac: Vec<bool>,
    pub port_index: HashMap<PortRef, usize>,
    /// Ports with a cable or joint on them
    pub wired_ports: Vec<bool>,
    /// A placement to the others it reaches over signal links: ports in a domain nothing analyses, such as a BMS cable
    pub signal_peers: BTreeMap<&'a PlacementId, BTreeSet<&'a PlacementId>>,
}

/// The ports of a two-terminal device on one side: hot and return. They come from one system, since a part can have a DC
/// pair and a mains pair with no side between them: the complete pair, the wired one when both are, and DC when both are.
impl Model<'_> {
    /// The wires on the shortest way from a port to the nearest of `ends`, through what joins ports with no cable and
    /// through closed devices. Empty when the two already sit on one hard node.
    pub fn path_to_any(&self, from: usize, ends: &[usize]) -> Vec<usize> {
        let mut came_by: Vec<Option<(usize, Option<usize>)>> = vec![None; self.hard_count];
        let start = self.hard[from];
        let targets: Vec<usize> = ends.iter().map(|&end| self.hard[end]).collect();
        let mut seen = vec![false; self.hard_count];
        seen[start] = true;
        let mut queue = std::collections::VecDeque::from([start]);
        while let Some(node) = queue.pop_front() {
            if targets.contains(&node) && node != start {
                let mut wires = Vec::new();
                let mut at = node;
                while let Some((previous, wire)) = came_by[at] {
                    wires.extend(wire);
                    at = previous;
                }
                return wires;
            }
            let steps = self.wires.iter().enumerate().map(|(index, wire)| (self.hard[wire.a], self.hard[wire.b], Some(index))).chain(self.bridges.iter().map(|bridge| (self.hard[bridge.a], self.hard[bridge.b], None)));
            for (a, b, wire) in steps {
                let next = if a == node { b } else if b == node { a } else { continue };
                if !seen[next] {
                    seen[next] = true;
                    came_by[next] = Some((node, wire));
                    queue.push_back(next);
                }
            }
        }
        return Vec::new();
    }
}

/// The system a nominal voltage belongs to, so a 12.8 V and a 12 V battery are both 12 V
pub fn voltage_class(voltage: f64) -> f64 {
    for class in [12.0, 24.0, 48.0] {
        if (voltage - class).abs() <= class * 0.25 {
            return class;
        }
    }
    return voltage;
}

pub fn terminals(model: &Model, device: usize, side: Option<&str>) -> (Option<usize>, Option<usize>) {
    let dc = terminals_of_system(model, device, side, false);
    let ac = terminals_of_system(model, device, side, true);
    let is_complete = |pair: (Option<usize>, Option<usize>)| pair.0.is_some() && pair.1.is_some();
    let is_wired = |pair: (Option<usize>, Option<usize>)| pair.0.is_some_and(|port| model.wired_ports[port]) || pair.1.is_some_and(|port| model.wired_ports[port]);
    return match (is_complete(dc), is_complete(ac)) {
        (true, true) => {
            if is_wired(ac) && !is_wired(dc) {
                ac
            } else {
                dc
            }
        }
        (true, false) => dc,
        (false, true) => ac,
        (false, false) => {
            if dc.0.is_some() || (ac.0.is_none() && dc.1.is_some()) {
                dc
            } else {
                ac
            }
        }
    };
}

/// The ports through which a device's current really goes in and out: its hot and return, the other way round where it's wired
/// backwards. A reversed part is its own fault, and nothing else's current should read as if it fed that part.
pub fn terminals_as_wired(model: &Model, device: usize, side: Option<&str>) -> (Option<usize>, Option<usize>) {
    let (hot, cold) = terminals(model, device, side);
    return match (hot, cold) {
        (Some(hot), Some(cold)) if model.voltage_across(hot, cold).is_some_and(|across| across < -0.01) => (Some(cold), Some(hot)),
        pair => pair,
    };
}

/// The hot and return ports of one system on one side. Ports that state no side count on every side.
pub fn terminals_of_system(model: &Model, device: usize, side: Option<&str>, is_ac: bool) -> (Option<usize>, Option<usize>) {
    let mut hot = None;
    let mut cold = None;
    for &port in &model.devices[device].ports {
        let entry = &model.ports[port];
        if side.is_some_and(|side| entry.side.is_some_and(|port_side| port_side != side)) {
            continue;
        }
        match entry.polarity {
            Some(polarity) if polarity.is_ac() != is_ac => {}
            Some(polarity) if polarity.is_hot() && hot.is_none() => hot = Some(port),
            Some(polarity) if polarity.is_return() && cold.is_none() => cold = Some(port),
            _ => {}
        }
    }
    return (hot, cold);
}

/// True when a part has a port on this side at all: a charger has no mains output to ask about
pub fn has_side(model: &Model, device: usize, side: &str) -> bool {
    return model.devices[device].ports.iter().any(|&port| model.ports[port].side.is_none_or(|port_side| port_side == side));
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

        let slots = open_fuse_slots(cx, &ports, &devices, &port_index);
        let held_fuses: Vec<(usize, usize)> = slots.iter().map(|(&holder, _)| holder).enumerate().map(|(offset, holder)| (holder, devices.len() + offset)).collect();
        for &(holder, fuse) in &held_fuses {
            let (placement_id, definition, facts) = (devices[holder].placement_id, devices[holder].definition, devices[holder].facts);
            let held = &slots[&holder];
            let mut fuse_ports: Vec<usize> = held.iter().map(|&(_, root)| root).collect();
            fuse_ports.sort_unstable();
            fuse_ports.dedup();
            fuse_ports.extend(held.iter().map(|&(slot, _)| slot));
            for &(slot, _) in held {
                ports[slot].device = Some(fuse);
            }
            devices.push(Device { kind: DeviceKind::Fuse, placement_id, definition, facts, ports: fuse_ports });
        }
        let is_open_slot = |port: usize| slots.values().flatten().any(|&(slot, _)| slot == port);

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
                    for port in device.ports.iter().copied().filter(|&port| !is_open_slot(port)) {
                        by_pole.entry(ports[port].pole).or_default().push(port);
                    }
                    for members in by_pole.values() {
                        for pair in members.windows(2) {
                            hard_union.union(pair[0], pair[1]);
                        }
                    }
                }
                DeviceKind::Fuse if held_fuses.iter().any(|&(_, fuse)| fuse == index) => {
                    for (holder, fuse) in held_fuses.iter().copied() {
                        if fuse == index {
                            bridges.extend(slots[&holder].iter().map(|&(slot, root)| Bridge { device: fuse, a: root, b: slot }));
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

        let mut wired_ports = vec![false; ports.len()];
        for wire in &wires {
            wired_ports[wire.a] = true;
            wired_ports[wire.b] = true;
        }
        for joint in cx.project.joints.values() {
            for end in [&joint.a, &joint.b] {
                if let Some(&port) = port_index.get(end) {
                    wired_ports[port] = true;
                }
            }
        }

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
            signs: vec![None; net_count],
            potential_piece: vec![None; net_count],
            conflicted_pieces: BTreeSet::new(),
            conflicts: Vec::new(),
            banks: Vec::new(),
            shorts: Vec::new(),
            bank_mismatches: Vec::new(),
            series_mismatches: Vec::new(),
            series_unknown: Vec::new(),
            parallel_unknown: Vec::new(),
            unrecognised_banks: Vec::new(),
            unread_banks: Vec::new(),
            net_devices: vec![Vec::new(); net_count],
            network_of_net: Vec::new(),
            network_count: 0,
            net_is_ac: vec![false; net_count],
            port_index,
            wired_ports,
            signal_peers: signal_peers(cx, &is_electrical),
        };
        // A neutral bonded to the chassis shares a net with the DC return, and that net stays DC
        let mut has_dc_polarity = vec![false; net_count];
        for port in 0..model.ports.len() {
            let net = model.nets[port];
            match model.ports[port].polarity {
                Some(polarity) if polarity.is_ac() => model.net_is_ac[net] = true,
                Some(Polarity::Positive | Polarity::Negative) => has_dc_polarity[net] = true,
                _ => {}
            }
        }
        for net in 0..net_count {
            model.net_is_ac[net] = model.net_is_ac[net] && !has_dc_polarity[net];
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
        model.work_out_signs();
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

        let mut parallel_unknown: Vec<usize> = Vec::new();
        let mut is_parallel_uneven = false;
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
                            (Some(a), Some(b)) => (voltage_class(a) - voltage_class(b)).abs() > 0.05 * a.abs().max(b.abs()),
                            _ => false,
                        };
                        if different {
                            let mut batteries = edge.batteries.clone();
                            batteries.extend(other.batteries.iter().copied());
                            self.bank_mismatches.push(BankMismatch { batteries, voltages: (edge.voltage, other.voltage) });
                        }
                        if edge.voltage.is_none() || other.voltage.is_none() {
                            parallel_unknown.extend(edge.batteries.iter().chain(&other.batteries).copied());
                            is_parallel_uneven = is_parallel_uneven || edge.series != other.series;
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
                // Batteries of one part can't differ from each other, whatever that part states
                let involved_now: Vec<usize> = upper.batteries.iter().chain(&lower.batteries).copied().collect();
                let is_one_part = involved_now.iter().all(|&battery| std::ptr::eq(self.devices[battery].definition, self.devices[involved_now[0]].definition));
                let is_model_known_different = !upper.models.is_empty() && !lower.models.is_empty() && upper.models != lower.models;
                // And the same part, more of it on one side than the other, holds more there, whatever it holds
                let is_strings_different = is_one_part && upper.strings != lower.strings;
                if capacities.is_none() && !is_one_part && !is_model_known_different {
                    self.series_unknown.extend(involved_now.iter().copied());
                }
                let is_capacity_different = is_strings_different || capacities.is_some_and(|(a, b)| (a - b).abs() > 0.05 * a.max(b));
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

        // Strings of the same part and the same length can't differ from each other, whatever that part's voltage is
        let is_all_one_part = parallel_unknown.iter().all(|&battery| std::ptr::eq(self.devices[battery].definition, self.devices[parallel_unknown[0]].definition));
        if !is_all_one_part || is_parallel_uneven {
            self.parallel_unknown = parallel_unknown;
        }
        // Two remaining banks that share a net in a way no rule reduces are not recognised, and say so
        let mut touches: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for (index, edge) in edges.iter().enumerate() {
            touches.entry(edge.pos).or_default().push(index);
            touches.entry(edge.neg).or_default().push(index);
        }
        let mut in_unrecognised: BTreeSet<usize> = BTreeSet::new();
        for (net, members) in &touches {
            // Sharing only a negative is a common ground, as a starter and a house battery have on the chassis, and each stays a bank
            let is_common_ground = members.iter().all(|&index| edges[index].neg == *net);
            if members.len() > 1 && !is_common_ground {
                in_unrecognised.extend(members.iter().copied());
            }
        }
        for (index, edge) in edges.iter().enumerate() {
            let bank = Bank {
                batteries: edge.batteries.clone(),
                series: edge.series,
                strings: edge.strings,
                pos_net: edge.pos,
                neg_net: edge.neg,
                nominal: edge.voltage,
                midpoints: edge.midpoints.clone(),
            };
            if in_unrecognised.contains(&index) {
                self.unread_banks.push(bank);
            } else {
                self.banks.push(bank);
            }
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
    ///
    /// Batteries, panels and a shore inlet set what a net is. A charger, a converter's output, an alternator or an inverter's
    /// DC side takes its network's voltage where one of those has set it, so a wrong one is that device's voltage fault, and
    /// not two sources disagreeing. Only where nothing else sets the voltage do they, as a charger with no battery does.
    fn work_out_potentials(&mut self) {
        let mut sets: Vec<Rise> = Vec::new();
        let mut follows: Vec<Rise> = Vec::new();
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
                    let rise = Rise { high, low, voltage, device: index };
                    if matches!(device.kind, DeviceKind::Battery | DeviceKind::SolarPanel | DeviceKind::ShoreInlet) {
                        sets.push(rise);
                    } else {
                        follows.push(rise);
                    }
                }
            }
            if device.kind == DeviceKind::InverterCharger {
                let (hot, cold) = terminals(self, index, Some("ac-output"));
                if let (Some(hot), Some(cold), Some(voltage)) = (hot, cold, device.volts("acVoltage")) {
                    if self.nets[hot] != self.nets[cold] {
                        follows.push(Rise { high: self.nets[hot], low: self.nets[cold], voltage, device: index });
                    }
                }
            }
        }
        self.walk_rises(&sets);
        // A device on a net that's already set and one that isn't takes that voltage across, as it's what it's wired to
        let mut changed = true;
        while changed {
            changed = false;
            for rise in &follows {
                match (self.potentials[rise.high], self.potentials[rise.low]) {
                    (Some(high), None) => {
                        self.potentials[rise.low] = Some(high - rise.voltage);
                        self.potential_piece[rise.low] = self.potential_piece[rise.high];
                        changed = true;
                    }
                    (None, Some(low)) => {
                        self.potentials[rise.high] = Some(low + rise.voltage);
                        self.potential_piece[rise.high] = self.potential_piece[rise.low];
                        changed = true;
                    }
                    _ => {}
                }
            }
        }
        let unset: Vec<Rise> = follows.into_iter().filter(|rise| self.potentials[rise.high].is_none() && self.potentials[rise.low].is_none()).collect();
        self.walk_rises(&unset);
    }

    /// Which way round each net sits, from the sources' terminals alone
    fn work_out_signs(&mut self) {
        let mut rises: Vec<(usize, usize, f64)> = Vec::new();
        for (index, device) in self.devices.iter().enumerate().filter(|(_, device)| matches!(device.kind, DeviceKind::Battery | DeviceKind::SolarPanel | DeviceKind::ShoreInlet)) {
            if let (Some(hot), Some(cold)) = terminals(self, index, None) {
                if self.nets[hot] != self.nets[cold] {
                    let voltage = if device.kind == DeviceKind::SolarPanel { device.volts("maxPowerVoltage").or_else(|| device.volts("openCircuitVoltage")) } else { device.volts("nominalVoltage") };
                    rises.push((self.nets[hot], self.nets[cold], voltage.unwrap_or(1.0)));
                }
            }
        }
        for start in 0..self.net_count {
            if self.signs[start].is_some() || !rises.iter().any(|&(high, low, _)| high == start || low == start) {
                continue;
            }
            self.signs[start] = Some((start, 0.0));
            let mut pending = vec![start];
            while let Some(net) = pending.pop() {
                let here = self.signs[net].map_or(0.0, |(_, value)| value);
                for &(high, low, voltage) in &rises {
                    let next = if low == net { (high, here + voltage) } else if high == net { (low, here - voltage) } else { continue };
                    if self.signs[next.0].is_none() {
                        self.signs[next.0] = Some((start, next.1));
                        pending.push(next.0);
                    }
                }
            }
        }
    }

    /// True when a two-terminal device's positive sits on the lower side of what feeds it, whether or not the figures are known
    pub fn reads_reversed_by_wiring(&self, hot: usize, cold: usize) -> bool {
        return match (self.signs[self.nets[hot]], self.signs[self.nets[cold]]) {
            (Some((a, high)), Some((b, low))) => a == b && high < low,
            _ => false,
        };
    }

    /// Walks a set of rises out from each net none has reached, setting each piece's lowest net to zero
    fn walk_rises(&mut self, rises: &[Rise]) {
        let mut touching: Vec<Vec<usize>> = vec![Vec::new(); self.net_count];
        for (index, rise) in rises.iter().enumerate() {
            touching[rise.high].push(index);
            touching[rise.low].push(index);
        }
        for start in 0..self.net_count {
            if self.potentials[start].is_some() || touching[start].is_empty() {
                continue;
            }
            self.potentials[start] = Some(0.0);
            self.potential_piece[start] = Some(start);
            let mut pending = vec![start];
            let mut members = vec![start];
            let mut conflict = None;
            while let Some(net) = pending.pop() {
                let here = self.potentials[net].unwrap_or(0.0);
                for &index in &touching[net] {
                    let rise = &rises[index];
                    let (other, there) = if rise.low == net { (rise.high, here + rise.voltage) } else { (rise.low, here - rise.voltage) };
                    match self.potentials[other] {
                        None => {
                            self.potentials[other] = Some(there);
                            self.potential_piece[other] = Some(start);
                            pending.push(other);
                            members.push(other);
                        }
                        Some(existing) => {
                            // Sources of one system differ a little, such as 12.8 V and 12 V, and the net at the bottom sits near zero
                            if conflict.is_none() && (existing - there).abs() > 0.25 * existing.abs().max(there.abs()).max(rise.voltage).max(1.0) {
                                conflict = Some((other, existing, there));
                            }
                        }
                    }
                }
            }
            let lowest = members.iter().filter_map(|&net| self.potentials[net]).fold(f64::INFINITY, f64::min);
            for &net in &members {
                self.potentials[net] = self.potentials[net].map(|value| value - lowest);
            }
            // Which net the walk reaches first depends on how things are numbered, so the whole piece answers for it, and no
            // voltage inside it can be read
            if let Some((net, existing, there)) = conflict {
                let devices: BTreeSet<usize> = rises.iter().filter(|rise| members.contains(&rise.high) || members.contains(&rise.low)).map(|rise| rise.device).collect();
                let (a, b) = ((existing - lowest).abs(), (there - lowest).abs());
                self.conflicts.push(PotentialConflict { net, devices: devices.into_iter().collect(), voltages: (a.min(b), a.max(b)) });
                self.conflicted_pieces.insert(start);
            }
        }
    }

    /// The banks a net can belong to: the one whose positive it is, or else every one on its network, as a common ground has
    pub fn banks_of_net(&self, net: usize) -> Vec<&Bank> {
        let own: Vec<&Bank> = self.banks.iter().filter(|bank| bank.pos_net == net).collect();
        return if own.is_empty() { self.banks.iter().filter(|bank| self.network_of_net[bank.pos_net] == self.network_of_net[net]).collect() } else { own };
    }

    /// True when a port is on a network whose voltages contradict each other
    pub fn is_in_conflict(&self, port: usize) -> bool {
        return self.potential_piece[self.nets[port]].is_some_and(|piece| self.conflicted_pieces.contains(&piece));
    }

    /// The voltage a two-terminal device sees from the sources' nominal voltages. Negative means it's wired backwards.
    pub fn voltage_across(&self, hot: usize, cold: usize) -> Option<f64> {
        let (hot, cold) = (self.nets[hot], self.nets[cold]);
        if self.network_of_net[hot] != self.network_of_net[cold] || self.potential_piece[hot] != self.potential_piece[cold] || self.potential_piece[hot].is_some_and(|piece| self.conflicted_pieces.contains(&piece)) {
            return None;
        }
        return Some(self.potentials[hot]? - self.potentials[cold]?);
    }

}

/// What a source's terminals say about the two nets they sit on
struct Rise {
    high: usize,
    low: usize,
    voltage: f64,
    device: usize,
}

/// Which placements reach each other over links in a domain with no analysis of its own, including a chain through a part
fn signal_peers<'a>(cx: &AnalysisContext<'a>, is_electrical: &impl Fn(&crate::ids::PortKindId) -> bool) -> BTreeMap<&'a PlacementId, BTreeSet<&'a PlacementId>> {
    let is_signal = |port: &PortRef| -> bool {
        let Some(part) = cx.project.placements.get(&port.placement_id).and_then(|placement| cx.project.parts.get(&placement.part_id)) else {
            return false;
        };
        return part.definition.ports.iter().find(|candidate| candidate.id == port.port_id).is_some_and(|candidate| !is_electrical(&candidate.kind) && cx.catalog.port_kind(&candidate.kind).and_then(|kind| cx.catalog.domain(&kind.domain)).is_some_and(|domain| domain.analysis.is_none()));
    };
    let mut links: Vec<(&'a PortRef, &'a PortRef)> = Vec::new();
    for joint in cx.project.joints.values() {
        links.push((&joint.a, &joint.b));
    }
    for run in cx.project.runs.values() {
        for conductor in &run.conductors {
            links.push((&conductor.a, &conductor.b));
        }
    }
    let links: Vec<(&'a PortRef, &'a PortRef)> = links.into_iter().filter(|(a, b)| is_signal(a) && is_signal(b)).collect();
    let mut ids: HashMap<&PortRef, usize> = HashMap::new();
    for (a, b) in &links {
        for end in [*a, *b] {
            let next = ids.len();
            ids.entry(end).or_insert(next);
        }
    }
    let mut union = UnionFind::new(ids.len());
    for (a, b) in &links {
        union.union(ids[a], ids[b]);
    }
    let mut groups: BTreeMap<usize, BTreeSet<&'a PlacementId>> = BTreeMap::new();
    for (a, b) in &links {
        for end in [*a, *b] {
            groups.entry(union.find(ids[end])).or_default().insert(&end.placement_id);
        }
    }
    let mut peers: BTreeMap<&'a PlacementId, BTreeSet<&'a PlacementId>> = BTreeMap::new();
    for group in groups.values() {
        for &placement in group {
            peers.entry(placement).or_default().extend(group.iter().copied());
        }
    }
    return peers;
}

/// A part that holds fuses, as a fuse block or a holder does: a port with `fuseSlot` is reached through a fuse the part holds, whose
/// rating nobody has stated. A fuse that states its rating, right against that port or the holder's other side, is what's fitted
/// there, and the slot is only the way through to it. Per holder: each slot still open, with the port on its pole it's fed from.
fn open_fuse_slots(cx: &AnalysisContext, ports: &[EPort], devices: &[Device], port_index: &HashMap<PortRef, usize>) -> BTreeMap<usize, Vec<(usize, usize)>> {
    let mut neighbours: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    let ends = cx.project.joints.values().map(|joint| (&joint.a, &joint.b)).chain(cx.project.runs.values().flat_map(|run| run.conductors.iter().map(|conductor| (&conductor.a, &conductor.b))));
    for (a, b) in ends {
        if let (Some(&a), Some(&b)) = (port_index.get(a), port_index.get(b)) {
            neighbours.entry(a).or_default().push(b);
            neighbours.entry(b).or_default().push(a);
        }
    }
    let beside_a_rated_fuse = |port: usize| neighbours.get(&port).is_some_and(|others| others.iter().any(|&other| ports[other].device.is_some_and(|device| devices[device].kind.is_protective() && known::<Amps>(devices[device].facts, "rating").is_some())));
    let mut open: BTreeMap<usize, Vec<(usize, usize)>> = BTreeMap::new();
    for (index, device) in devices.iter().enumerate().filter(|(_, device)| device.kind == DeviceKind::Busbar) {
        let is_slot = |port: usize| crate::fact::flag_of(ports[port].facts, "fuseSlot") == Some(true);
        let slots: Vec<usize> = device.ports.iter().copied().filter(|&port| is_slot(port)).collect();
        for &slot in &slots {
            let Some(root) = device.ports.iter().copied().find(|&port| !is_slot(port) && ports[port].pole == ports[slot].pole) else {
                continue;
            };
            let is_fitted = beside_a_rated_fuse(slot) || (slots.len() == 1 && beside_a_rated_fuse(root));
            if !is_fitted && neighbours.contains_key(&slot) {
                open.entry(index).or_default().push((slot, root));
            }
        }
    }
    return open;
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
