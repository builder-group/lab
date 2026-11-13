//! From the network to circuits: what each cable carries at design current, what protects it, which device it serves and
//! what it should be. Reads the part facts listed in `docs/checks.md`.

use super::model::{terminals, terminals_as_wired, terminals_of_system, voltage_class, Device, DeviceKind, Model, Polarity};
use super::sizing::{size_circuit, Assumption, CableInput, CircuitClass, CircuitInput, CircuitSizing, Conditions, DeviceCableRow, DeviceLimits, Installation, PvInput, SizingData, SizingStatus};
use super::solver::{design_currents, DesignCurrents, DeviceCurrents, Element};
use crate::fact::{flag_of, known, number_of, text_of, value_of, FactValue};
use crate::ids::RunId;
use crate::units::{Amps, Celsius, Milliohms, Millimetres, SquareMillimetres, Volts, Watts};
use std::collections::{BTreeMap, BTreeSet};

/// Currents below this are numerical noise on a branch
const NEGLIGIBLE: f64 = 1e-4;
/// The temperature a conductor's resistance is published at, the kindest an unknown ambient gets for a voltage drop
const KINDEST_AMBIENT: f64 = 20.0;

pub struct Circuit {
    pub run_id: RunId,
    pub wires: Vec<usize>,
    pub class: CircuitClass,
    pub nominal: Option<f64>,
    pub max_voltage: Option<f64>,
    pub ib: Option<f64>,
    pub ivd: Option<f64>,
    /// `ib` and `ivd` with what's assumed about the devices it serves at their kindest. A failure that goes away with them rests on an assumption.
    pub ib_kindest: Option<f64>,
    pub ivd_kindest: Option<f64>,
    /// What's known of the current on a cable that also carries what something with no stated current draws. More only makes
    /// things worse, so a failure at this much is a failure, and a pass says nothing.
    pub floor: Option<CurrentFloor>,
    pub i_peak: Option<f64>,
    /// How many of the wires share one pair of nodes, carrying the current between them
    pub parallel: u32,
    /// The upstream devices protecting this cable. Several when branches come together.
    pub protection: Vec<usize>,
    /// The next fuse or breaker that everything leaving this cable goes through, with nothing branching off first
    pub fuse_ahead: Option<FuseAhead>,
    pub is_unprotected: bool,
    /// The one device this cable serves, with the port it reaches
    pub device: Option<(usize, usize)>,
    /// That device is at the cable's own end, not further along
    pub ends_at_device: bool,
    /// The person says this is the vehicle's own wiring, which its body builder guide governs
    pub is_stated_vehicle_side: bool,
    /// Bonds a case or a mains earth, and carries nothing in normal use
    pub is_earth_conductor: bool,
    /// The design current is the rating of the protection itself, so a margin against it says nothing
    pub is_current_from_protection: bool,
    /// The voltage here isn't one this project states: mains with no source drawn, or a bank with a battery's voltage unknown
    pub is_voltage_assumed: bool,
    /// How a cable size between the table's rows is read, such as an AWG size
    pub size_note: Option<String>,
    /// How many strings its bank has, on a cable carrying one string's share
    pub parallel_strings: Option<u32>,
    pub input: CircuitInput,
    pub sizing: CircuitSizing,
    pub is_undecided: bool,
    pub area: Option<f64>,
    pub is_length_confirmed: bool,
    pub max_temperature: Option<f64>,
}

/// A fuse further along a cable's own line, and how far from the cable's start it sits, when every length on the way is confirmed
#[derive(Debug, Clone, Copy)]
pub struct FuseAhead {
    pub device: usize,
    pub metres: Option<f64>,
}

/// A design current that can only be higher, with what's assumed about the known part at its kindest
#[derive(Debug, Clone, Copy)]
pub struct CurrentFloor {
    pub ib: f64,
    pub ivd: f64,
    pub ib_kindest: f64,
    pub ivd_kindest: f64,
}

impl Circuit {
    /// What feeds the rest of the system from the bank: anything not ending at one device, or a main cable that does, such
    /// as an inverter's. A fused branch to one ordinary load is that load's own cable, sized for it.
    pub fn is_system_cable(&self) -> bool {
        return !self.ends_at_device || self.class == CircuitClass::Main;
    }

    /// A device's maker figures for its cable and fuse are about the DC side. The mains and solar sides have their own rules.
    pub fn faces_a_battery(&self) -> bool {
        return !matches!(self.class, CircuitClass::Ac | CircuitClass::Pv);
    }
}

/// Where a device's current flows at design, per node
pub struct Graph {
    adjacency: Vec<Vec<usize>>,
    /// Cold node of a device drawing current, to its hot node
    cold_to_hot: BTreeMap<usize, Vec<(usize, usize)>>,
    /// Hot node of a device drawing current
    hot_devices: BTreeMap<usize, Vec<(usize, usize)>>,
    /// Hot node of something feeding current, such as a battery or charger
    source_hot: BTreeMap<usize, Vec<(usize, usize)>>,
}

pub fn build_graph(model: &Model, design: &DesignCurrents) -> Graph {
    let mut adjacency = vec![Vec::new(); design.network.size];
    for (position, branch) in design.network.branches.iter().enumerate() {
        adjacency[branch.a].push(position);
        adjacency[branch.b].push(position);
    }
    let mut cold_to_hot: BTreeMap<usize, Vec<(usize, usize)>> = BTreeMap::new();
    let mut hot_devices: BTreeMap<usize, Vec<(usize, usize)>> = BTreeMap::new();
    let mut source_hot: BTreeMap<usize, Vec<(usize, usize)>> = BTreeMap::new();
    for (index, device) in model.devices.iter().enumerate() {
        let draw_side = match device.kind {
            DeviceKind::Load => Some(None),
            DeviceKind::Converter => Some(Some("input")),
            DeviceKind::InverterCharger => Some(Some("dc")),
            _ => None,
        };
        if let Some(side) = draw_side {
            if let (Some(hot), Some(cold)) = terminals_as_wired(model, index, side) {
                cold_to_hot.entry(model.hard[cold]).or_default().push((index, model.hard[hot]));
                hot_devices.entry(model.hard[hot]).or_default().push((index, hot));
            }
        }
        let feed_sides: &[Option<&str>] = match device.kind {
            DeviceKind::Battery | DeviceKind::Alternator | DeviceKind::SolarPanel | DeviceKind::ShoreInlet => &[None],
            DeviceKind::Mppt | DeviceKind::Converter => &[Some("output")],
            DeviceKind::InverterCharger => &[Some("ac-output")],
            _ => &[],
        };
        for side in feed_sides {
            if let (Some(hot), Some(_)) = terminals(model, index, *side) {
                source_hot.entry(model.hard[hot]).or_default().push((index, hot));
            }
        }
    }
    return Graph { adjacency, cold_to_hot, hot_devices, source_hot };
}

fn low_ratio(data: &SizingData) -> f64 {
    return data.setting("lowVoltageRatio");
}

/// What each device draws or feeds at design current, following the method's table per kind of circuit
pub fn device_currents(model: &Model, data: &SizingData) -> BTreeMap<usize, DeviceCurrents> {
    let mut all = BTreeMap::new();
    for (index, device) in model.devices.iter().enumerate() {
        let mut entry = DeviceCurrents::default();
        let name = device.name();
        match device.kind {
            DeviceKind::Load => {
                let (hot, cold) = terminals(model, index, None);
                let seen = match (hot, cold) {
                    (Some(hot), Some(cold)) => model.voltage_across(hot, cold),
                    _ => None,
                };
                let nominal = seen.map(f64::abs).map(voltage_class).or_else(|| device.volts("nominalVoltage"));
                let is_ac = hot.is_some_and(|hot| model.ports[hot].polarity == Some(Polarity::Line));
                // With DC and mains terminals and no side between them, a figure on the part can't be taken to describe the ones in use
                let is_mixed_system = terminals_of_system(model, index, None, false).0.is_some() && terminals_of_system(model, index, None, true).0.is_some();
                // What a behaviour states describes the side facing the battery, so with its mains side in use it says nothing
                if is_mixed_system && is_ac {
                    entry.assumptions.push(format!("{name}: which of its DC and mains sides its figures describe isn't stated"));
                } else if let Some(amps) = device.rated_current(seen.map(f64::abs)) {
                    entry.ib = Some(amps);
                    entry.ivd = Some(amps);
                } else if let (Some(watts), Some(nominal)) = (known::<Watts>(device.facts, "ratedPower"), nominal) {
                    let efficiency = device.efficiency().unwrap_or(1.0);
                    if device.efficiency().is_none() {
                        entry.assumptions.push(super::solver::no_loss_assumption(name));
                    }
                    let lowest = if is_ac {
                        nominal
                    } else {
                        match device.volts("minVoltage").or_else(|| device.volts("cutOutVoltage")) {
                            Some(lowest) => lowest,
                            None => {
                                let assumed = nominal * low_ratio(data);
                                entry.assumptions.push(format!("{name}: lowest voltage unknown, assumed {assumed:.0} V"));
                                entry.ib_kindest = Some(watts / (nominal * efficiency));
                                assumed
                            }
                        }
                    };
                    entry.ib = Some(watts / (lowest * efficiency));
                    entry.ivd = Some(watts / (nominal * efficiency));
                }
            }
            DeviceKind::InverterCharger => {
                let (hot, cold) = terminals(model, index, Some("dc"));
                let nominal = match (hot, cold) {
                    (Some(hot), Some(cold)) => model.voltage_across(hot, cold).map(f64::abs).map(voltage_class),
                    _ => None,
                }
                .or_else(|| device.volts("nominalVoltage"));
                let stated_power = known::<Watts>(device.facts, "continuousPower");
                let power = stated_power.or_else(|| {
                    let apparent = known::<Watts>(device.facts, "continuousApparentPower");
                    if apparent.is_some() {
                        entry.assumptions.push(format!("{name}: no continuous power in watts, used its VA as watts"));
                    }
                    apparent
                });
                let stated_efficiency = device.efficiency();
                let efficiency = stated_efficiency.unwrap_or_else(|| {
                    let assumed = data.setting("assumedEfficiency");
                    entry.assumptions.push(format!("{name}: efficiency unknown, assumed {:.0} %", assumed * 100.0));
                    assumed
                });
                if let (Some(power), Some(nominal)) = (power, nominal) {
                    let stated_lowest = device.volts("inputVoltageMin");
                    let lowest = stated_lowest.unwrap_or_else(|| {
                        let assumed = nominal * low_ratio(data);
                        entry.assumptions.push(format!("{name}: lowest voltage unknown, assumed {assumed:.0} V"));
                        assumed
                    });
                    entry.ib = Some(power / (efficiency * lowest));
                    entry.ivd = Some(power / (efficiency * nominal));
                    entry.i_peak = known::<Watts>(device.facts, "peakPower").map(|peak| peak / (efficiency * lowest));
                    // Watts can be anything under the VA, so a failure resting on them has no floor. No loss is the kindest efficiency physics allows.
                    if stated_power.is_none() {
                        entry.ib_kindest = Some(0.0);
                        entry.ivd_kindest = Some(0.0);
                    } else if stated_efficiency.is_none() || stated_lowest.is_none() {
                        entry.ib_kindest = Some(power / (stated_efficiency.unwrap_or(1.0) * stated_lowest.unwrap_or(nominal)));
                        entry.ivd_kindest = Some(power / (stated_efficiency.unwrap_or(1.0) * nominal));
                    }
                }
                entry.charge = known::<Amps>(device.facts, "chargeCurrent");
                if entry.charge.is_none() && entry.ib.is_some() {
                    entry.assumptions.push(format!("{name}: no charge current given, sized as an inverter that doesn't charge"));
                }
            }
            DeviceKind::Converter => {
                let (hot, cold) = terminals(model, index, Some("input"));
                let nominal = match (hot, cold) {
                    (Some(hot), Some(cold)) => model.voltage_across(hot, cold).map(f64::abs).map(voltage_class),
                    _ => None,
                }
                .or_else(|| device.volts("inputNominalVoltage"));
                let power = known::<Watts>(device.facts, "maxPower");
                let stated_efficiency = device.efficiency();
                let efficiency = stated_efficiency.unwrap_or_else(|| {
                    let assumed = data.setting("assumedEfficiency");
                    if power.is_some() {
                        entry.assumptions.push(format!("{name}: efficiency unknown, assumed {:.0} %", assumed * 100.0));
                    }
                    assumed
                });
                let limit = known::<Amps>(device.facts, "maxInputCurrent");
                if let (Some(power), Some(nominal)) = (power, nominal) {
                    let stated_lowest = device.volts("inputVoltageMin");
                    let lowest = stated_lowest.unwrap_or_else(|| {
                        let assumed = nominal * low_ratio(data);
                        entry.assumptions.push(format!("{name}: lowest input voltage unknown, assumed {assumed:.0} V"));
                        assumed
                    });
                    entry.ib = Some(limit.unwrap_or(power / (efficiency * lowest)));
                    entry.ivd = Some(power / (efficiency * nominal));
                    if stated_efficiency.is_none() || stated_lowest.is_none() {
                        entry.ib_kindest = Some(limit.unwrap_or(power / (stated_efficiency.unwrap_or(1.0) * stated_lowest.unwrap_or(nominal))));
                        entry.ivd_kindest = Some(power / (stated_efficiency.unwrap_or(1.0) * nominal));
                    }
                } else if let Some(limit) = limit {
                    entry.ib = Some(limit);
                    entry.ivd = Some(limit);
                }
                entry.charge = known::<Amps>(device.facts, "outputCurrent").or_else(|| Some(power? / device.volts("outputVoltage")?));
            }
            DeviceKind::Mppt => {
                entry.charge = known::<Amps>(device.facts, "outputCurrent");
            }
            DeviceKind::Alternator => {
                entry.charge = known::<Amps>(device.facts, "ratedCurrent");
            }
            DeviceKind::SolarPanel => {
                entry.ib = known::<Amps>(device.facts, "shortCircuitCurrent").map(|isc| isc * data.setting("pvIscFactor"));
                entry.ivd = known::<Amps>(device.facts, "maxPowerCurrent");
            }
            _ => continue,
        }
        all.insert(index, entry);
    }
    return all;
}

/// Walks against the design current from a node, to what protects this cable: the first fuse or breaker on each branch
/// coming in. A return conductor crosses the device it comes from and carries on along that device's feed.
fn upstream_protection(model: &Model, design: &DesignCurrents, graph: &Graph, currents: &[f64], start: usize) -> (Vec<usize>, bool, Vec<usize>) {
    let mut found: BTreeSet<usize> = BTreeSet::new();
    let mut is_unprotected = false;
    let mut pending = vec![start];
    let mut seen: BTreeSet<usize> = BTreeSet::new();
    let mut sources = BTreeSet::new();
    while let Some(node) = pending.pop() {
        if !seen.insert(node) {
            continue;
        }
        let mut came_from_branch = false;
        for &position in &graph.adjacency[node] {
            let branch = &design.network.branches[position];
            let flows_in = if branch.a == node { currents[position] < -NEGLIGIBLE } else { currents[position] > NEGLIGIBLE };
            if !flows_in {
                continue;
            }
            came_from_branch = true;
            if let Element::Bridge(bridge) = branch.element {
                let device = model.bridges[bridge].device;
                if model.devices[device].kind.is_protective() {
                    found.insert(device);
                    continue;
                }
            }
            pending.push(if branch.a == node { branch.b } else { branch.a });
        }
        if !came_from_branch {
            if let Some(feeders) = graph.source_hot.get(&node) {
                is_unprotected = true;
                sources.extend(feeders.iter().map(|(device, _)| *device));
            } else if let Some(devices) = graph.cold_to_hot.get(&node) {
                for (_, hot) in devices {
                    pending.push(*hot);
                }
            }
        }
    }
    return (found.into_iter().collect(), is_unprotected, sources.into_iter().collect());
}

/// Drops each fuse whose own feed comes through another in the list
fn without_those_behind_another(model: &Model, design: &DesignCurrents, graph: &Graph, currents: &[f64], fuses: Vec<usize>) -> Vec<usize> {
    if fuses.len() < 2 {
        return fuses;
    }
    let is_behind = |fuse: usize| -> bool {
        // Walks on against the current from each side of this fuse, through other fuses too
        let mut pending: Vec<usize> = model.bridges.iter().filter(|bridge| bridge.device == fuse).flat_map(|bridge| [model.hard[bridge.a], model.hard[bridge.b]]).collect();
        let mut seen: BTreeSet<usize> = BTreeSet::new();
        while let Some(node) = pending.pop() {
            if !seen.insert(node) {
                continue;
            }
            for &position in &graph.adjacency[node] {
                let branch = &design.network.branches[position];
                let flows_in = if branch.a == node { currents[position] < -NEGLIGIBLE } else { currents[position] > NEGLIGIBLE };
                if !flows_in {
                    continue;
                }
                if let Element::Bridge(bridge) = branch.element {
                    let device = model.bridges[bridge].device;
                    if device != fuse && fuses.contains(&device) {
                        return true;
                    }
                }
                pending.push(if branch.a == node { branch.b } else { branch.a });
            }
        }
        return false;
    };
    let kept: Vec<usize> = fuses.iter().copied().filter(|&fuse| !is_behind(fuse)).collect();
    return if kept.is_empty() { fuses } else { kept };
}

/// Walks with the design current to the first fuse or breaker on each way. On a charger's cable this is the one that
/// faces the battery, whose fault current is what the cable has to survive.
fn downstream_protection(model: &Model, design: &DesignCurrents, graph: &Graph, currents: &[f64], start: usize) -> Vec<usize> {
    let mut found = BTreeSet::new();
    let mut pending = vec![start];
    let mut seen = BTreeSet::new();
    while let Some(node) = pending.pop() {
        if !seen.insert(node) {
            continue;
        }
        for &position in &graph.adjacency[node] {
            let branch = &design.network.branches[position];
            let flows_out = if branch.a == node { currents[position] > NEGLIGIBLE } else { currents[position] < -NEGLIGIBLE };
            if !flows_out {
                continue;
            }
            if let Element::Bridge(bridge) = branch.element {
                let device = model.bridges[bridge].device;
                if model.devices[device].kind.is_protective() {
                    found.insert(device);
                    continue;
                }
            }
            pending.push(if branch.a == node { branch.b } else { branch.a });
        }
    }
    return found.into_iter().collect();
}

/// Follows a cable onward from one end to the first fuse or breaker, as long as there's one way on. A device on the way or a
/// second way on is a branch, so the cable can carry more than that fuse does. What only feeds into the line isn't a way on.
fn fuse_ahead(model: &Model, design: &DesignCurrents, graph: &Graph, devices_at: &BTreeSet<usize>, flow: Option<&[f64]>, position: usize, start: usize, own_length: Option<f64>) -> Option<FuseAhead> {
    let mut node = start;
    let mut metres = own_length;
    let mut seen: BTreeSet<usize> = BTreeSet::from([position]);
    loop {
        if devices_at.contains(&node) {
            return None;
        }
        let onward: Vec<usize> = graph.adjacency[node]
            .iter()
            .copied()
            .filter(|step| !seen.contains(step))
            .filter(|&step| {
                let branch = &design.network.branches[step];
                return !flow.is_some_and(|flow| if branch.a == node { flow[step] < -NEGLIGIBLE } else { flow[step] > NEGLIGIBLE });
            })
            .collect();
        let other_end = |step: usize| {
            let branch = &design.network.branches[step];
            return if branch.a == node { branch.b } else { branch.a };
        };
        // Cables side by side between the same two nodes are one way on
        let next = other_end(*onward.first()?);
        if onward.iter().any(|&step| other_end(step) != next) {
            return None;
        }
        for &step in &onward {
            seen.insert(step);
            match design.network.branches[step].element {
                Element::Bridge(bridge) => {
                    let device = model.bridges[bridge].device;
                    if model.devices[device].kind.is_protective() {
                        return Some(FuseAhead { device, metres });
                    }
                }
                Element::Wire(wire) => metres = metres.zip(model.wires[wire].length).map(|(so_far, more)| so_far + more),
            }
        }
        node = next;
    }
}

/// The fuses or breakers nearest a node along the wiring, whichever way current would flow. Stops at each one it meets.
/// Fuses straight along a return cable from either end, with nothing branching off before them
fn series_fuses_on_return(model: &Model, design: &DesignCurrents, graph: &Graph, wire: usize, position: usize) -> Vec<usize> {
    let ends = [model.wires[wire].a, model.wires[wire].b];
    if !ends.iter().any(|&port| model.ports[port].polarity.is_some_and(Polarity::is_return)) {
        return Vec::new();
    }
    let branch = &design.network.branches[position];
    let mut found = Vec::new();
    for node in [branch.a, branch.b] {
        let onward: Vec<usize> = graph.adjacency[node].iter().copied().filter(|&other| other != position).collect();
        if let [next] = onward.as_slice() {
            if let Element::Bridge(bridge) = design.network.branches[*next].element {
                let device = model.bridges[bridge].device;
                if model.devices[device].kind.is_protective() {
                    found.push(device);
                }
            }
        }
    }
    return found;
}

fn nearest_protection(model: &Model, design: &DesignCurrents, graph: &Graph, start: usize) -> Vec<usize> {
    let mut found = BTreeSet::new();
    let mut pending = vec![start];
    let mut seen = BTreeSet::new();
    while let Some(node) = pending.pop() {
        if !seen.insert(node) {
            continue;
        }
        for &position in &graph.adjacency[node] {
            let branch = &design.network.branches[position];
            if let Element::Bridge(bridge) = branch.element {
                let device = model.bridges[bridge].device;
                if model.devices[device].kind.is_protective() {
                    found.insert(device);
                    continue;
                }
            }
            pending.push(if branch.a == node { branch.b } else { branch.a });
        }
    }
    return found.into_iter().collect();
}

/// What feeds a cable nothing is known to flow on, from how it's wired alone: the first fuse or breaker each way that has a
/// source behind it, and whether a source reaches it with none on the way. A fuse with nothing behind it is someone else's.
fn feeding_protection(model: &Model, design: &DesignCurrents, graph: &Graph, position: usize) -> (Vec<usize>, bool) {
    let branch = &design.network.branches[position];
    let walk = |starts: &[usize], skipped: Option<usize>, stops_at_fuses: bool| -> (BTreeSet<usize>, BTreeSet<(usize, usize)>) {
        let mut seen = BTreeSet::new();
        let mut fuses = BTreeSet::new();
        let mut pending = starts.to_vec();
        while let Some(node) = pending.pop() {
            if !seen.insert(node) {
                continue;
            }
            for &onward in &graph.adjacency[node] {
                if onward == position {
                    continue;
                }
                let step = &design.network.branches[onward];
                let next = if step.a == node { step.b } else { step.a };
                if let Element::Bridge(bridge) = step.element {
                    let device = model.bridges[bridge].device;
                    if Some(device) == skipped {
                        continue;
                    }
                    if stops_at_fuses && model.devices[device].kind.is_protective() {
                        fuses.insert((device, next));
                        continue;
                    }
                }
                pending.push(next);
            }
        }
        return (seen, fuses);
    };
    let reaches_source = |nodes: &BTreeSet<usize>| nodes.iter().any(|node| graph.source_hot.contains_key(node));
    let (near, fuses) = walk(&[branch.a, branch.b], None, true);
    let feeding: BTreeSet<usize> = fuses.into_iter().filter(|&(device, behind)| reaches_source(&walk(&[behind], Some(device), false).0)).map(|(device, _)| device).collect();
    return (feeding.into_iter().collect(), reaches_source(&near));
}

/// What a device's own data says a cable to this port carries, when nothing is solved for it. Only the side the figure
/// describes counts: an inverter's DC current says nothing about its mains side, nor a converter's input about its output.
fn current_at_port(model: &Model, device: &Device, port: usize, entry: &DeviceCurrents) -> (Option<f64>, Option<f64>) {
    let side = model.ports[port].side;
    return match (device.kind, side) {
        (DeviceKind::InverterCharger, Some("ac-input")) => (None, None),
        (DeviceKind::InverterCharger, Some("ac-output")) => {
            let power = known::<Watts>(device.facts, "continuousApparentPower").or_else(|| known::<Watts>(device.facts, "continuousPower"));
            let amps = power.zip(device.volts("acVoltage")).map(|(power, voltage)| power / voltage);
            (amps, amps)
        }
        (DeviceKind::Converter | DeviceKind::Mppt, Some("output")) => (entry.charge, entry.charge),
        (DeviceKind::Converter, Some("input")) => (entry.ib, entry.ivd),
        (DeviceKind::Mppt, Some("input")) => (None, None),
        // A side of its own, such as a small output to a starter battery, says what it gives on its port and nowhere else
        (DeviceKind::InverterCharger | DeviceKind::Converter | DeviceKind::Mppt, _) if !is_battery_side(model, device, port) => {
            let amps = known::<Amps>(model.ports[port].facts, "outputCurrent");
            (amps, amps)
        }
        _ => (entry.ib.or(entry.charge), entry.ivd.or(entry.charge)),
    };
}

/// Walks with the design current, to the devices this cable feeds
fn downstream_devices(design: &DesignCurrents, graph: &Graph, currents: &[f64], start: usize) -> Vec<(usize, usize)> {
    let mut found = BTreeSet::new();
    let mut pending = vec![start];
    let mut seen = BTreeSet::new();
    while let Some(node) = pending.pop() {
        if !seen.insert(node) {
            continue;
        }
        if let Some(devices) = graph.hot_devices.get(&node) {
            found.extend(devices.iter().copied());
        }
        for &position in &graph.adjacency[node] {
            let branch = &design.network.branches[position];
            let flows_out = if branch.a == node { currents[position] > NEGLIGIBLE } else { currents[position] < -NEGLIGIBLE };
            if flows_out {
                pending.push(if branch.a == node { branch.b } else { branch.a });
            }
        }
    }
    return found.into_iter().collect();
}

/// Walks against the design current on a return, to the devices whose current comes back this way
fn returning_devices(design: &DesignCurrents, graph: &Graph, currents: &[f64], start: usize) -> Vec<usize> {
    let mut found = BTreeSet::new();
    let mut pending = vec![start];
    let mut seen = BTreeSet::new();
    while let Some(node) = pending.pop() {
        if !seen.insert(node) {
            continue;
        }
        if let Some(devices) = graph.cold_to_hot.get(&node) {
            found.extend(devices.iter().map(|(device, _)| *device));
        }
        for &position in &graph.adjacency[node] {
            let branch = &design.network.branches[position];
            let flows_in = if branch.a == node { currents[position] < -NEGLIGIBLE } else { currents[position] > NEGLIGIBLE };
            if flows_in {
                pending.push(if branch.a == node { branch.b } else { branch.a });
            }
        }
    }
    return found.into_iter().collect();
}

/// A fuse, a cable table or a lowest voltage stated on a behaviour describes the side of the part that faces the battery. On
/// any other side, such as a controller's solar input or an inverter's mains side, only what's stated on the port counts.
pub fn is_battery_side(model: &Model, device: &Device, port: usize) -> bool {
    let side = model.ports[port].side;
    let has_dc_port = device.ports.iter().any(|&other| matches!(model.ports[other].polarity, Some(Polarity::Positive | Polarity::Negative)));
    return match device.kind {
        DeviceKind::Load if has_dc_port && model.ports[port].polarity.is_some_and(Polarity::is_ac) => false,
        DeviceKind::InverterCharger => matches!(side, None | Some("dc")),
        DeviceKind::Mppt => matches!(side, None | Some("output")),
        DeviceKind::Converter => matches!(side, None | Some("input")),
        _ => true,
    };
}

fn device_limits(model: &Model, device: &Device, port: usize) -> DeviceLimits {
    let is_whole_part_fact_here = is_battery_side(model, device, port);
    let is_mains_side = device.kind == DeviceKind::InverterCharger && !is_whole_part_fact_here;
    let port_facts = model.ports[port].facts;
    let amps = |name: &str| if is_whole_part_fact_here { device.fact::<Amps>(model, port, name) } else { known::<Amps>(port_facts, name) };
    let volts = |name: &str| if is_whole_part_fact_here { device.fact::<Volts>(model, port, name) } else { known::<Volts>(port_facts, name) };
    let value = |name: &str| if is_whole_part_fact_here { device.value(model, port, name) } else { value_of(port_facts, name) };
    let mut limits = DeviceLimits {
        fuse_min: amps("fuseMin"),
        fuse_max: amps("fuseMax"),
        fuse_value: amps("recommendedFuse"),
        // A terminal size or a cable class on the whole part holds for its other DC sides too. Its mains side is another matter.
        terminal_max: if is_mains_side { known::<SquareMillimetres>(port_facts, "terminalMaxArea") } else { device.fact::<SquareMillimetres>(model, port, "terminalMaxArea") },
        required_insulation: if is_mains_side { known::<Celsius>(port_facts, "requiredCableTemperature") } else { device.fact::<Celsius>(model, port, "requiredCableTemperature") },
        max_drop: volts("maxVoltageDrop"),
        min_voltage: volts("inputVoltageMin").or_else(|| volts("cutOutVoltage")).or_else(|| volts("minVoltage")),
        has_internal_fuse: flag_of(port_facts, "hasInternalFuse").or(device.flag("hasInternalFuse")).unwrap_or(false),
        ..DeviceLimits::default()
    };
    if let Some(rows) = value("cableTable").and_then(FactValue::as_list) {
        limits.cable_table = rows
            .iter()
            .filter_map(|row| {
                Some(DeviceCableRow {
                    max_length: row.field("maxLength")?.as_number()?,
                    area: row.field("area")?.as_number()?,
                    parallel: row.field("parallel").and_then(FactValue::as_number).map_or(1, |count| count as u32),
                })
            })
            .collect();
        limits.allows_parallel = limits.cable_table.iter().any(|row| row.parallel > 1);
    }
    // One size a maker asks for at any length is a table with one row that never runs out
    if limits.cable_table.is_empty() {
        if let Some(area) = if is_whole_part_fact_here { device.fact::<SquareMillimetres>(model, port, "minCableArea") } else { known::<SquareMillimetres>(port_facts, "minCableArea") } {
            limits.cable_table.push(DeviceCableRow { max_length: f64::INFINITY, area, parallel: 1 });
        }
    }
    if let Some(pair) = value("makerPair") {
        if let (Some(fuse), Some(area)) = (pair.field("fuse").and_then(FactValue::as_number), pair.field("area").and_then(FactValue::as_number)) {
            let parallel = pair.field("parallel").and_then(FactValue::as_number).map_or(1, |count| count as u32);
            limits.maker_pair = Some((fuse, area, parallel));
        }
    }
    return limits;
}

fn cable_of(model: &Model, wire_index: usize, data: &SizingData) -> Option<CableInput> {
    let wire = &model.wires[wire_index];
    let facts = &wire.material?.material.as_ref()?.facts;
    let typed = text_of(facts, "cableType").and_then(|id| data.cable_type(id));
    let mut cable = CableInput {
        max_temperature: known::<Celsius>(facts, "maxTemperature").or(typed.and_then(|cable| cable.max_temperature)),
        short_circuit_temperature: known::<Celsius>(facts, "shortCircuitTemperature").or(typed.and_then(|cable| cable.short_circuit_temperature)),
        rated_voltage: known::<Volts>(facts, "ratedVoltage").or(typed.and_then(|cable| cable.rated_voltage)),
        nominal_limit: known::<Volts>(facts, "nominalVoltageLimit").or(typed.and_then(|cable| cable.nominal_limit)),
        maker_ratings: Vec::new(),
    };
    if let (Some(rating), Some(area)) = (known::<Amps>(facts, "currentRating"), wire.area) {
        cable.maker_ratings.push((area, rating));
    }
    if cable.max_temperature.is_none() && cable.rated_voltage.is_none() {
        return None;
    }
    return Some(cable);
}

/// One string of a parallel bank: the cables from its two ends to where the strings meet, and the fuses in series with them
struct BankString {
    wires: BTreeSet<usize>,
    protection: Vec<usize>,
}

/// Follows each string's wiring out of the bank, through joints, fuses and switches, up to the first node where it branches
/// or reaches a device
fn bank_strings(model: &Model, design: &DesignCurrents, graph: &Graph) -> Vec<BankString> {
    // A string ends at a device and where strings meet, which a busbar is for
    let stops: BTreeSet<usize> = model.ports.iter().enumerate().filter(|(_, port)| port.device.is_some_and(|device| !model.devices[device].kind.is_pass_through() || model.devices[device].kind == DeviceKind::Busbar)).map(|(index, _)| model.hard[index]).collect();
    let mut strings = Vec::new();
    for bank in model.banks.iter().filter(|bank| bank.strings > 1) {
        let mut unused: BTreeSet<usize> = bank.batteries.iter().copied().collect();
        let tops: Vec<usize> = bank.batteries.iter().copied().filter(|&battery| terminals(model, battery, None).0.is_some_and(|hot| model.nets[hot] == bank.pos_net)).collect();
        for top in tops {
            unused.remove(&top);
            let mut bottom = top;
            while let Some(cold) = terminals(model, bottom, None).1.filter(|&cold| model.nets[cold] != bank.neg_net) {
                let next = unused.iter().copied().find(|&battery| terminals(model, battery, None).0.is_some_and(|hot| model.nets[hot] == model.nets[cold]));
                let Some(next) = next else {
                    break;
                };
                unused.remove(&next);
                bottom = next;
            }
            let mut string = BankString { wires: BTreeSet::new(), protection: Vec::new() };
            let ends = [terminals(model, top, None).0, terminals(model, bottom, None).1];
            for end in ends.into_iter().flatten() {
                follow_string(model, design, graph, &stops, model.hard[end], &mut string);
            }
            string.protection.sort_unstable();
            string.protection.dedup();
            strings.push(string);
        }
    }
    return strings;
}

fn follow_string(model: &Model, design: &DesignCurrents, graph: &Graph, stops: &BTreeSet<usize>, start: usize, string: &mut BankString) {
    let mut node = start;
    let mut previous = None;
    loop {
        let other_end = |position: usize| -> usize {
            let branch = &design.network.branches[position];
            return if branch.a == node { branch.b } else { branch.a };
        };
        let onward: Vec<usize> = graph.adjacency[node].iter().copied().filter(|&position| Some(other_end(position)) != previous).collect();
        // Cables side by side between the same two nodes are one way onward
        let Some(next) = onward.first().map(|&position| other_end(position)) else {
            return;
        };
        if onward.iter().any(|&position| other_end(position) != next) {
            return;
        }
        // A second fuse in a row with nothing between is the other string's, coming the other way
        let meets_a_fuse = |position: &usize| matches!(design.network.branches[*position].element, Element::Bridge(bridge) if model.devices[model.bridges[bridge].device].kind.is_protective());
        if !string.protection.is_empty() && onward.iter().any(meets_a_fuse) {
            return;
        }
        for &position in &onward {
            match design.network.branches[position].element {
                Element::Wire(wire) => {
                    string.wires.insert(wire);
                }
                Element::Bridge(bridge) => {
                    let device = model.bridges[bridge].device;
                    if model.devices[device].kind.is_protective() {
                        string.protection.push(device);
                    }
                }
            }
        }
        previous = Some(node);
        node = next;
        if stops.contains(&node) {
            return;
        }
    }
}

/// The batteries in a network: lithium, charge voltage, low voltage and short-circuit current, as far as known
struct BankFacts {
    is_lithium: bool,
    max_voltage: Option<f64>,
    low_voltage: Option<f64>,
    isc: Option<f64>,
    strings: Option<u32>,
}

impl BankFacts {
    fn none() -> Self {
        return Self { is_lithium: false, max_voltage: None, low_voltage: None, isc: None, strings: None };
    }
}

/// What's known of the banks a cable can belong to. On a shared return that's each of them, so a figure stands only where
/// every one has it, and the harshest one counts.
fn bank_facts(model: &Model, net: usize) -> BankFacts {
    let banks = model.banks_of_net(net);
    let each: Vec<BankFacts> = banks.iter().map(|bank| one_bank_facts(model, bank)).collect();
    let mut facts = BankFacts::none();
    facts.is_lithium = each.iter().any(|one| one.is_lithium);
    facts.max_voltage = each.iter().filter_map(|one| one.max_voltage).reduce(f64::max);
    facts.low_voltage = each.iter().map(|one| one.low_voltage).collect::<Option<Vec<f64>>>().and_then(|lows| lows.into_iter().reduce(f64::min));
    facts.isc = each.iter().map(|one| one.isc).collect::<Option<Vec<f64>>>().and_then(|currents| currents.into_iter().reduce(f64::max));
    facts.strings = if let [only] = each.as_slice() { only.strings } else { None };
    return facts;
}

fn one_bank_facts(model: &Model, bank: &super::model::Bank) -> BankFacts {
    let mut facts = BankFacts::none();
    facts.strings = Some(bank.strings);
    let mut every_isc = true;
    let mut isc_each: f64 = f64::INFINITY;
    let series = f64::from(bank.series);
    for &battery in &bank.batteries {
        let device = &model.devices[battery];
        if device.text("chemistry") == Some("lfp") {
            facts.is_lithium = true;
        }
        if let Some(charge) = device.volts("chargeVoltage") {
            facts.max_voltage = Some(facts.max_voltage.map_or(charge * series, |best: f64| best.max(charge * series)));
        }
        if let Some(low) = device.volts("lowVoltage") {
            facts.low_voltage = Some(facts.low_voltage.map_or(low * series, |best: f64| best.min(low * series)));
        }
        match battery_isc(device) {
            Some(isc) => isc_each = isc_each.min(isc),
            None => every_isc = false,
        }
    }
    if every_isc && isc_each.is_finite() {
        facts.isc = Some(isc_each * f64::from(bank.strings));
    }
    return facts;
}

/// One battery's short-circuit current: its published value, or its voltage over a resistance a person says they measured.
/// A series string adds voltage and resistance alike, so its current is one battery's. A datasheet's "up to" resistance
/// understates the fault current, so it only ever shares current between batteries.
pub fn battery_isc(device: &Device) -> Option<f64> {
    return known::<Amps>(device.facts, "shortCircuitCurrent").or_else(|| {
        // A measurement is a person's word, so an agent saying one was made isn't one
        let is_agents_word = device.facts.get("isResistanceMeasured").and_then(|fact| fact.details()).is_some_and(|fact| fact.by == Some(crate::fact::Actor::Agent));
        if device.flag("isResistanceMeasured") != Some(true) || is_agents_word {
            return None;
        }
        let resistance = known::<Milliohms>(device.facts, "internalResistance").filter(|milliohms| *milliohms > 0.0)?;
        return Some(device.volts("nominalVoltage")? * 1000.0 / resistance);
    });
}

/// Everything about a run's conditions a person can state
struct Stated {
    installation: Option<Installation>,
    ambient: Option<f64>,
    circuits: Option<u32>,
    class: Option<CircuitClass>,
    connections: Option<u32>,
    is_vehicle_side: bool,
}

fn stated_conditions(model: &Model, wire_index: usize) -> Stated {
    let wire = &model.wires[wire_index];
    let Some(facts) = wire.run.conditions.as_ref() else {
        return Stated { installation: None, ambient: None, circuits: None, class: None, connections: None, is_vehicle_side: false };
    };
    return Stated {
        installation: text_of(facts, "installation").and_then(Installation::parse),
        ambient: known::<Celsius>(facts, "ambient"),
        circuits: number_of(facts, "circuitsInRoute").map(|count| count as u32),
        class: text_of(facts, "circuitClass").and_then(CircuitClass::parse),
        connections: number_of(facts, "connections").map(|count| count as u32),
        is_vehicle_side: flag_of(facts, "isVehicleSide").unwrap_or(false),
    };
}

pub fn build_circuits(model: &Model, data: &SizingData) -> (DesignCurrents, Graph, Vec<Circuit>) {
    let currents = device_currents(model, data);
    let design = design_currents(model, Some(data), &currents);
    let graph = build_graph(model, &design);
    let strings = bank_strings(model, &design, &graph);

    let mut wires_by_run: BTreeMap<&RunId, Vec<usize>> = BTreeMap::new();
    for (index, wire) in model.wires.iter().enumerate() {
        wires_by_run.entry(wire.run_id).or_default().push(index);
    }
    // The branch of each wire
    let mut wire_branch: Vec<usize> = vec![usize::MAX; model.wires.len()];
    for (position, branch) in design.network.branches.iter().enumerate() {
        if let Element::Wire(wire) = branch.element {
            wire_branch[wire] = position;
        }
    }

    let mut pair_count: BTreeMap<(usize, usize), u32> = BTreeMap::new();
    for wire in &model.wires {
        let (a, b) = (model.hard[wire.a], model.hard[wire.b]);
        *pair_count.entry((a.min(b), a.max(b))).or_insert(0) += 1;
    }

    let devices_at: BTreeSet<usize> = model.ports.iter().enumerate().filter(|(_, port)| port.device.is_some_and(|device| !model.devices[device].kind.is_pass_through())).map(|(index, _)| model.hard[index]).collect();

    let mut circuits = Vec::new();
    for (run_id, wires) in wires_by_run {
        let mut ib = 0.0_f64;
        let mut ivd = 0.0_f64;
        let mut ib_kindest = 0.0_f64;
        let mut ivd_kindest = 0.0_f64;
        let mut is_floor = false;
        let mut worst = wires[0];
        let mut parallel = 1;
        for &wire in &wires {
            let position = wire_branch[wire];
            let here = design.discharge[position].abs().max(design.charge[position].abs());
            let pair = {
                let (a, b) = (model.hard[model.wires[wire].a], model.hard[model.wires[wire].b]);
                (a.min(b), a.max(b))
            };
            let count = pair_count.get(&pair).copied().unwrap_or(1);
            let group = here * f64::from(count);
            if group > ib {
                ib = group;
                worst = wire;
                parallel = count;
            }
            ivd = ivd.max(design.discharge_vd[position].abs().max(design.charge[position].abs()) * f64::from(count));
            ib_kindest = ib_kindest.max(design.discharge_kindest[position].abs().max(design.charge[position].abs()) * f64::from(count));
            ivd_kindest = ivd_kindest.max(design.discharge_vd_kindest[position].abs().max(design.charge[position].abs()) * f64::from(count));
            if design.unknown[position].abs() > NEGLIGIBLE {
                is_floor = true;
            }
        }

        // With nothing known on it, cables side by side are still side by side
        if ib <= NEGLIGIBLE {
            for &wire in &wires {
                let (a, b) = (model.hard[model.wires[wire].a], model.hard[model.wires[wire].b]);
                parallel = parallel.max(pair_count.get(&(a.min(b), a.max(b))).copied().unwrap_or(1));
            }
        }

        // Prefer the hot conductor of a multi-core run, as that's where the fuse is
        let hot_wire = wires.iter().copied().find(|&wire| model.ports[model.wires[wire].a].polarity.is_some_and(Polarity::is_hot) || model.ports[model.wires[wire].b].polarity.is_some_and(Polarity::is_hot)).unwrap_or(worst);
        let position = wire_branch[hot_wire];
        let branch = design.network.branches[position];
        let known_flow: &[f64] = if design.discharge[position].abs() >= design.charge[position].abs() { &design.discharge } else { &design.charge };
        // With nothing known on this cable, what an unknown device would draw or feed says where it leads, and not what others carry
        let is_unknown_feed = known_flow[position].abs() <= NEGLIGIBLE && design.unknown_draw[position].abs() <= NEGLIGIBLE && design.unknown_feed[position].abs() > NEGLIGIBLE;
        let flow: &[f64] = if known_flow[position].abs() > NEGLIGIBLE {
            known_flow
        } else if is_unknown_feed {
            &design.unknown_feed
        } else {
            &design.unknown_draw
        };
        let direction = flow[position];
        let has_direction = direction.abs() > NEGLIGIBLE;
        let (upstream_end, downstream_end) = if !has_direction || direction > 0.0 { (branch.a, branch.b) } else { (branch.b, branch.a) };
        // Where a device with no stated current shares this cable, its way counts too, or a fuse on it would be left out
        let with_unknown: Option<Vec<f64>> = (known_flow[position].abs() > NEGLIGIBLE && is_floor).then(|| known_flow.iter().zip(&design.unknown_draw).map(|(known, unknown)| known + unknown).collect());
        let flow_for_fuses: &[f64] = with_unknown.as_deref().unwrap_or(flow);
        let (mut protection, mut is_unprotected, mut sources) = upstream_protection(model, &design, &graph, flow_for_fuses, upstream_end);
        // A fuse with another of these further up has all its current through that one, so they don't add up
        protection = without_those_behind_another(model, &design, &graph, flow_for_fuses, protection);
        // A cable carrying nothing has no upstream, so which way round it was drawn can't decide: both ends count for what feeds
        // it. Its fuse needs no current to be held against its capacity, so what's wired before it is what protects it.
        if !has_direction {
            let (_, other_unprotected, other_sources) = upstream_protection(model, &design, &graph, flow, downstream_end);
            let (feeding, is_bare) = feeding_protection(model, &design, &graph, position);
            protection = feeding;
            is_unprotected = is_unprotected || other_unprotected || is_bare;
            sources.extend(other_sources);
        }
        // A way in that crosses no fuse means nothing protects this cable, whatever the other ways cross, as with a fuse bridged by a cable
        if is_unprotected {
            protection.clear();
        }
        // A return with a fuse in series has that fuse on all it carries, whatever feeds the other pole
        let series = series_fuses_on_return(model, &design, &graph, hot_wire, position);
        if !series.is_empty() {
            protection = series;
            is_unprotected = false;
        }
        // A link inside a bank has its fuse further along the same string
        let is_bank_internal = [model.wires[hot_wire].a, model.wires[hot_wire].b].iter().all(|&port| model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Battery));
        if protection.is_empty() && is_bank_internal {
            protection = downstream_protection(model, &design, &graph, flow, downstream_end);
            if !has_direction {
                protection.extend(downstream_protection(model, &design, &graph, flow, upstream_end));
                protection.sort_unstable();
                protection.dedup();
            }
            is_unprotected = protection.is_empty();
        }
        // A charger's cable is fed from the battery in a fault, so what protects it is the fuse on the way to the battery
        let is_charge_flow = design.charge[position].abs() > design.discharge[position].abs() || is_unknown_feed;
        if protection.is_empty() && is_charge_flow {
            protection = downstream_protection(model, &design, &graph, flow, downstream_end);
            is_unprotected = protection.is_empty();
        }

        let net = model.nets[model.wires[hot_wire].a];
        let network = model.network_of_net[net];
        // What a cable carries by its own ends: a neutral bonded to the chassis is still mains, and a DC return on that chassis isn't
        let is_ac = model.is_ac_net(net) || [model.wires[hot_wire].a, model.wires[hot_wire].b].iter().any(|&port| model.ports[port].polarity.is_some_and(Polarity::is_ac));
        // A bank's voltages and fault current say nothing about mains wiring, even when a bond joins the two into one network
        let bank = if is_ac { BankFacts::none() } else { bank_facts(model, net) };
        let string = strings.iter().find(|string| wires.iter().any(|wire| string.wires.contains(wire)));
        // A cable of one string is protected by that string's fuse, whichever side of the battery the fuse is on
        if let Some(string) = string.filter(|string| !string.protection.is_empty()) {
            protection.clone_from(&string.protection);
            is_unprotected = false;
        }
        let parallel_strings = bank.strings.filter(|&count| count > 1 && (string.is_some() || is_bank_internal));

        // The device it serves: at one of its ends, or the one thing further along. A string carries a share, so a device's
        // table for its whole cable doesn't apply to it.
        // With a device at each end, the one that says what the cable carries here, whichever end was drawn first
        let endpoint_device = [model.wires[hot_wire].a, model.wires[hot_wire].b]
            .iter()
            .filter_map(|&port| {
                let device = model.ports[port].device?;
                let kind = model.devices[device].kind;
                // A case or earth port isn't how a device is fed, so its bond serves nothing
                return (!kind.is_pass_through() && kind != DeviceKind::Battery && kind != DeviceKind::Chassis && model.ports[port].polarity != Some(Polarity::Earth)).then_some((device, port));
            })
            .min_by_key(|&(device, port)| {
                let states_current = currents.get(&device).is_some_and(|entry| current_at_port(model, &model.devices[device], port, entry).0.is_some());
                return (!states_current, model.devices[device].kind, model.devices[device].name(), model.ports[port].name);
            });
        let ends_at_device = endpoint_device.is_some();
        let further = if has_direction {
            downstream_devices(&design, &graph, flow, downstream_end)
        } else if design.network.sources.iter().any(|source| design.network.piece[source.hot] == design.network.piece[branch.a]) {
            // Solved with a source there and still no current, so this cable serves nothing
            Vec::new()
        } else {
            // No source drawn yet, and the one device at either end says what it will carry
            let mut both = downstream_devices(&design, &graph, flow, upstream_end);
            both.extend(downstream_devices(&design, &graph, flow, downstream_end));
            both.sort_unstable();
            both.dedup();
            both
        };
        let device = endpoint_device.or_else(|| match further.as_slice() {
            [single] => Some(*single),
            _ => None,
        });
        let device = device.filter(|_| parallel_strings.is_none());
        // Nothing is solved for an inverter's mains input, and what it can carry is what its inlet breaker lets through
        let mains_input = device.filter(|(index, port)| ends_at_device && ib <= NEGLIGIBLE && model.devices[*index].kind == DeviceKind::InverterCharger && model.ports[*port].side == Some("ac-input"));
        if let Some((_, port)) = mains_input.filter(|_| protection.is_empty()) {
            protection = nearest_protection(model, &design, &graph, model.hard[port]);
            is_unprotected = protection.is_empty();
        }

        let stated = stated_conditions(model, hot_wire);

        let touches_panel = wires.iter().any(|&wire| [model.wires[wire].a, model.wires[wire].b].iter().any(|&port| model.device_at(port).is_some_and(|device| device.kind == DeviceKind::SolarPanel) || (model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Mppt) && model.ports[port].side == Some("input"))));
        let port_side = device.and_then(|(_, port)| model.ports[port].side);
        let touches_battery = [model.wires[hot_wire].a, model.wires[hot_wire].b].iter().any(|&port| model.device_at(port).is_some_and(|device| device.kind == DeviceKind::Battery));
        let class = stated.class.unwrap_or_else(|| {
            if is_ac {
                return CircuitClass::Ac;
            }
            if touches_panel {
                return CircuitClass::Pv;
            }
            return match device.map(|(index, _)| model.devices[index].kind) {
                Some(DeviceKind::InverterCharger) if device.is_some_and(|(index, port)| !is_battery_side(model, &model.devices[index], port)) => CircuitClass::Charge,
                Some(DeviceKind::InverterCharger) => CircuitClass::Main,
                Some(DeviceKind::Converter) if port_side == Some("input") => CircuitClass::DcdcInput,
                Some(DeviceKind::Converter | DeviceKind::Mppt | DeviceKind::Alternator) => CircuitClass::Charge,
                Some(DeviceKind::Load) if device.is_some_and(|(index, _)| model.devices[index].flag("isSafetyCritical") == Some(true)) => CircuitClass::Critical,
                Some(_) => CircuitClass::General,
                None if touches_battery || is_bank_internal || parallel_strings.is_some() => CircuitClass::Main,
                None => CircuitClass::General,
            };
        });

        // A cable sees its own net's voltage above the lowest, except a return or a link inside a bank, which belongs to the system
        let own = model.potentials[net].filter(|potential| *potential > 0.0 && !is_bank_internal);
        // What the device states for the side this cable is on: an inverter's battery voltage says nothing of its mains side
        let device_nominal = device.and_then(|(index, port)| {
            let entry = &model.devices[index];
            return match (entry.kind, model.ports[port].side) {
                (DeviceKind::Converter, Some("output")) => entry.volts("outputNominalVoltage").or_else(|| entry.volts("outputVoltage")),
                (DeviceKind::Converter, _) => entry.volts("inputNominalVoltage").or_else(|| entry.volts("nominalVoltage")),
                (DeviceKind::InverterCharger, Some("ac-input" | "ac-output")) => entry.volts("acVoltage"),
                (DeviceKind::Mppt, Some("input")) => None,
                _ if is_ac => None,
                _ => entry.volts("nominalVoltage"),
            };
        });
        let nominal_seen = own.or_else(|| model.system_voltage(net)).or(device_nominal);
        let nominal = if is_ac { nominal_seen.or(Some(230.0)) } else if class == CircuitClass::Pv { nominal_seen } else { nominal_seen.map(voltage_class) };

        let mut assumptions: Vec<Assumption> = Vec::new();
        // A shared cable carries what all of them draw, so what's assumed about any of them is assumed here too
        let served: &[(usize, usize)] = if parallel_strings.is_some() || device.is_none() { &further } else { device.as_slice() };
        // A return carries what the devices it comes back from drew
        let returning = if device.is_none() && further.is_empty() { returning_devices(&design, &graph, flow, upstream_end) } else { Vec::new() };
        for index in served.iter().map(|(index, _)| *index).chain(returning) {
            if let Some(list) = design.assumptions_by_device.get(&index) {
                for text in list {
                    assumptions.push(Assumption::new("design-current", text.clone()));
                }
            }
        }

        let device_limit = device.map(|(index, port)| device_limits(model, &model.devices[index], port)).unwrap_or_default();
        let i_peak = device.filter(|(index, port)| is_battery_side(model, &model.devices[*index], *port)).and_then(|(index, _)| design_peak(model, data, index));
        let family = protection.first().and_then(|&fuse| model.devices[fuse].text("family")).map(str::to_string);
        let is_shore = wires.iter().any(|&wire| [model.wires[wire].a, model.wires[wire].b].iter().any(|&port| model.device_at(port).is_some_and(|device| device.kind == DeviceKind::ShoreInlet)));
        let shore_rating = wires.iter().find_map(|&wire| {
            [model.wires[wire].a, model.wires[wire].b].iter().find_map(|&port| {
                let device = model.device_at(port)?;
                return (device.kind == DeviceKind::ShoreInlet).then(|| known::<Amps>(device.facts, "ratedCurrent")).flatten();
            })
        });
        // With no source drawn yet, the one device at the end still says what this cable will carry
        let (device_ib, device_ivd) = device.and_then(|(index, port)| currents.get(&index).map(|entry| current_at_port(model, &model.devices[index], port, entry))).unwrap_or((None, None));
        let protection_amps: Option<f64> = (!protection.is_empty()).then(|| protection.iter().map(|&fuse| known::<Amps>(model.devices[fuse].facts, "rating")).sum::<Option<f64>>()).flatten();
        let mains_input_amps = mains_input.and_then(|(index, port)| protection_amps.or_else(|| model.devices[index].fact::<Amps>(model, port, "maxAcInputProtection")));
        // An earth conductor carries nothing in normal use. Its size comes from the fault current, which isn't worked out here.
        let is_earth_conductor = !ends_at_device && ib <= NEGLIGIBLE && !is_floor && wires.iter().all(|&wire| [model.wires[wire].a, model.wires[wire].b].iter().any(|&port| model.ports[port].polarity == Some(Polarity::Earth)));
        let solved_ib = (ib > NEGLIGIBLE).then_some(ib).or(device_ib).or(mains_input_amps).or(is_earth_conductor.then_some(0.0));
        let solved_ivd = (ivd > NEGLIGIBLE).then_some(ivd).or(device_ivd).or(mains_input_amps).or(is_earth_conductor.then_some(0.0));
        // Everything on a cable goes on through the fuse ahead of it, which is what opens on too much
        let ends_onward: Vec<usize> = if has_direction { vec![downstream_end] } else { vec![downstream_end, upstream_end] };
        let own_length = wires.iter().filter_map(|&wire| model.wires[wire].length).reduce(f64::max).filter(|_| wires.iter().all(|&wire| model.wires[wire].length.is_some()));
        let ahead = ends_onward.iter().find_map(|&end| fuse_ahead(model, &design, &graph, &devices_at, has_direction.then_some(flow_for_fuses), position, end, own_length)).filter(|ahead| !protection.contains(&ahead.device));
        let ahead_rating = ahead.and_then(|ahead| known::<Amps>(model.devices[ahead.device].facts, "rating"));
        let shore_limit = match (shore_rating, ahead_rating) {
            (Some(shore), Some(ahead)) => Some(shore.min(ahead)),
            (shore, _) => shore,
        };
        let final_ib = if is_shore { shore_limit.or(solved_ib) } else { solved_ib.filter(|_| !is_floor) };
        let final_ivd = if is_shore { final_ib } else { solved_ivd.filter(|_| !is_floor) };
        // The same with what's assumed about the device at its kindest, read the same way
        let (device_ib_kindest, device_ivd_kindest) = device.and_then(|(index, port)| currents.get(&index).map(|entry| current_at_port(model, &model.devices[index], port, &entry.kindest()))).unwrap_or((None, None));
        // A device's largest allowed breaker stands in for one whose rating isn't known, and says nothing of what flows
        let is_mains_current_assumed = mains_input.is_some() && protection_amps.is_none();
        let floor = (is_floor && !is_shore && ib > NEGLIGIBLE).then_some(CurrentFloor { ib, ivd, ib_kindest, ivd_kindest });
        let final_ib_kindest = if is_mains_current_assumed { final_ib.map(|_| 0.0) } else if is_shore || mains_input.is_some() { final_ib } else if ib > NEGLIGIBLE { final_ib.map(|_| ib_kindest) } else { final_ib.map(|amps| device_ib_kindest.map_or(amps, |kindest| kindest.min(amps))) };
        let final_ivd_kindest = if is_mains_current_assumed { final_ivd.map(|_| 0.0) } else if is_shore || mains_input.is_some() { final_ivd } else if ivd > NEGLIGIBLE { final_ivd.map(|_| ivd_kindest) } else { final_ivd.map(|amps| device_ivd_kindest.map_or(amps, |kindest| kindest.min(amps))) };

        let pv = if class == CircuitClass::Pv {
            let vmp = nominal_seen;
            match (final_ib, final_ivd, vmp) {
                (Some(ib), Some(ivd), Some(vmp)) => Some(PvInput { isc: ib / data.setting("pvIscFactor"), imp: ivd, strings: 1, vmp }),
                _ => None,
            }
        } else {
            None
        };

        let wire = &model.wires[hot_wire];
        let length = wire.length;
        let is_vehicle_side = stated.is_vehicle_side || device.is_some_and(|(index, _)| model.devices[index].kind == DeviceKind::Alternator) || further.iter().any(|(index, _)| model.devices[*index].kind == DeviceKind::Alternator) || sources.iter().any(|&index| model.devices[index].kind == DeviceKind::Alternator);
        let has_fuse_family_chosen = family.is_some();
        let no_fuse = class == CircuitClass::Pv && protection.is_empty();
        let input = CircuitInput {
            class: Some(class),
            nominal_voltage: nominal,
            max_voltage: if is_ac { nominal } else { bank.max_voltage.or(nominal_seen.filter(|_| class == CircuitClass::Pv)) },
            low_voltage: bank.low_voltage,
            ib: final_ib,
            ivd: final_ivd,
            i_peak,
            pv,
            length,
            installation: stated.installation,
            ambient: stated.ambient,
            circuits: stated.circuits,
            cable: cable_of(model, hot_wire, data),
            fuse_family: if class == CircuitClass::Ac && !has_fuse_family_chosen { Some("mcb-ac".to_string()) } else { family },
            no_fuse,
            device: device_limit,
            connections: stated.connections,
            extra_resistance: 0.0,
            isc: bank.isc,
            is_lithium: bank.is_lithium,
            is_first_on_bank: touches_battery || parallel_strings.is_some(),
            is_vehicle_side,
            source_limit: None,
            strings: None,
            assumptions,
        };
        let sizing = if is_earth_conductor { CircuitSizing::without_size(SizingStatus::NoSuggestion, "earth-conductor", input.assumptions.clone()) } else { size_circuit(&input, data) };
        circuits.push(Circuit {
            run_id: run_id.clone(),
            wires: wires.clone(),
            class,
            nominal,
            max_voltage: input.max_voltage,
            ib: final_ib,
            ivd: final_ivd,
            ib_kindest: final_ib_kindest,
            ivd_kindest: final_ivd_kindest,
            floor,
            i_peak,
            parallel,
            protection,
            fuse_ahead: ahead,
            is_unprotected,
            device,
            ends_at_device,
            is_stated_vehicle_side: stated.is_vehicle_side,
            is_earth_conductor,
            is_current_from_protection: mains_input_amps.is_some() && protection_amps.is_some(),
            is_voltage_assumed: if is_ac { nominal_seen.is_none() } else { model.banks.iter().any(|bank| bank.nominal.is_none() && model.network_of_net[bank.pos_net] == network) },
            size_note: wire.area.and_then(|area| {
                let (below, above) = data.between_rows(area)?;
                let gauge = wire.material.and_then(|definition| definition.material.as_ref()).and_then(|material| text_of(&material.facts, "gauge"));
                return Some(format!("{}{area} mm² sits between the table's {below} and {above} mm² rows, so its figures are read between them", gauge.map_or(String::new(), |gauge| format!("{gauge} is "))));
            }),
            parallel_strings,
            sizing,
            is_undecided: wire.run.material_id.is_none(),
            area: wire.area,
            is_length_confirmed: wire.length.is_some(),
            max_temperature: input.cable.as_ref().and_then(|cable| cable.max_temperature),
            input,
        });
    }
    size_strings_against_main_cable(model, data, &mut circuits);
    return (design, graph, circuits);
}

/// A string's sizing also checks the main cable the strings add up to, which is only known once every run is read
fn size_strings_against_main_cable(model: &Model, data: &SizingData, circuits: &mut [Circuit]) {
    let network_of = |circuit: &Circuit| model.network_of_net[model.nets[model.wires[circuit.wires[0]].a]];
    let main_areas: Vec<Option<f64>> = circuits
        .iter()
        .map(|circuit| {
            let all_strings = circuit.ib? * f64::from(circuit.parallel_strings?);
            let mains: Vec<&Circuit> = circuits.iter().filter(|other| other.parallel_strings.is_none() && other.class != CircuitClass::Ac && other.is_system_cable() && network_of(other) == network_of(circuit) && other.ib.is_some_and(|ib| ib >= all_strings * 0.95)).collect();
            // A device's own cable counts only where nothing else leaves the bank
            let shared: Vec<&&Circuit> = mains.iter().filter(|main| !main.ends_at_device).collect();
            let chosen: Vec<&Circuit> = if shared.is_empty() { mains.clone() } else { shared.into_iter().copied().collect() };
            return chosen.into_iter().filter_map(|main| main.area.map(|area| area * f64::from(main.parallel)).or(main.sizing.suggested.map(|size| size.0 * f64::from(main.sizing.parallel)))).reduce(f64::min);
        })
        .collect();
    for (circuit, main_area) in circuits.iter_mut().zip(main_areas) {
        if let (Some(count), Some(area)) = (circuit.parallel_strings, main_area) {
            circuit.input.strings = Some((count, area));
            circuit.sizing = size_circuit(&circuit.input, data);
        }
    }
}

fn design_peak(model: &Model, data: &SizingData, device: usize) -> Option<f64> {
    let entry = &model.devices[device];
    if entry.kind != DeviceKind::InverterCharger {
        return None;
    }
    let peak = known::<Watts>(entry.facts, "peakPower")?;
    let lowest = entry.volts("inputVoltageMin")?;
    return Some(peak / (entry.efficiency().unwrap_or(data.setting("assumedEfficiency")) * lowest));
}

/// The physics of a run's real cable under its real or assumed conditions, for the checks
pub fn conditions_of<'a>(circuit: &'a Circuit, data: &'a SizingData) -> (Conditions<'a>, Vec<String>) {
    let mut assumptions = Vec::new();
    let installation = circuit.input.installation.unwrap_or_else(|| {
        assumptions.push("Installation unknown, assumed inside insulation".to_string());
        Installation::InInsulation
    });
    let ambient = circuit.input.ambient.unwrap_or_else(|| {
        let assumed = data.setting("assumedAmbient");
        assumptions.push(format!("Temperature unknown, assumed {assumed:.0} °C"));
        assumed
    });
    let circuits = circuit.input.circuits.unwrap_or_else(|| {
        let assumed = data.setting("assumedCircuits") as u32;
        assumptions.push(format!("Bundling unknown, assumed {assumed} circuits"));
        assumed
    });
    let max_temperature = circuit.max_temperature.unwrap_or_else(|| {
        let assumed = data.setting("assumedMaxTemperature");
        assumptions.push(format!("Cable temperature limit unknown, assumed {assumed:.0} °C"));
        assumed
    });
    let connections = circuit.input.connections.unwrap_or(data.setting("connectionCount") as u32);
    let conditions = Conditions {
        data,
        installation,
        ambient,
        circuits,
        max_temperature,
        maker_ratings: circuit.input.cable.as_ref().map_or(&[], |cable| cable.maker_ratings.as_slice()),
        ivd: circuit.ivd.or(circuit.floor.map(|floor| floor.ivd)).unwrap_or(0.0),
        length: circuit.input.length,
        contacts: f64::from(connections) * data.setting("connectionResistance"),
    };
    return (conditions, assumptions);
}

/// The best the cable could do with every unknown at its kindest, to tell a real failure from one that only shows under
/// the worst-case assumptions
pub fn best_case_conditions<'a>(circuit: &'a Circuit, data: &'a SizingData) -> Conditions<'a> {
    let (mut conditions, _) = conditions_of(circuit, data);
    if circuit.input.installation.is_none() {
        conditions.installation = Installation::FreeAir;
    }
    if circuit.input.ambient.is_none() {
        conditions.ambient = 30.0;
    }
    if circuit.input.circuits.is_none() {
        conditions.circuits = 1;
    }
    if circuit.max_temperature.is_none() {
        conditions.max_temperature = 105.0;
    }
    return conditions;
}

/// The lowest voltage drop every unknown could give: at the kindest current, on a cable no warmer than what's known of it,
/// with no connections counted
pub fn kindest_drop(circuit: &Circuit, data: &SizingData, area: f64) -> Option<f64> {
    let mut conditions = best_case_conditions(circuit, data);
    conditions.ivd = circuit.ivd_kindest.or(circuit.floor.map(|floor| floor.ivd_kindest)).unwrap_or(0.0);
    if circuit.input.ambient.is_none() {
        conditions.ambient = KINDEST_AMBIENT;
    }
    if circuit.input.connections.is_none() {
        conditions.contacts = 0.0;
    }
    // A cable whose limit is unknown might run cooler than any figure for it, so only the air around it counts
    if circuit.max_temperature.is_none() {
        return conditions.cold_voltage_drop(area, circuit.parallel);
    }
    return conditions.voltage_drop(area, circuit.parallel);
}

pub fn fuse_distance(model: &Model, circuit: &Circuit) -> Option<f64> {
    let wire = &model.wires[circuit.wires[0]];
    return wire.run.conditions.as_ref().and_then(|facts| known::<Millimetres>(facts, "fuseDistance"));
}

pub fn is_sheathed(model: &Model, circuit: &Circuit) -> Option<bool> {
    let wire = &model.wires[circuit.wires[0]];
    return wire.run.conditions.as_ref().and_then(|facts| flag_of(facts, "isSheathed"));
}
