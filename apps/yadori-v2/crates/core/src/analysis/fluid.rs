//! Fluid analysis: the water network as a directed graph of ports, the worst pressure and temperature that can reach
//! each part, and the check types pack rules pick from. Limits stay on the part, since they differ by device: the same
//! rule asks one boiler for a check valve and forbids it on another. `docs/checks.md` lists the facts it reads.

use super::modules::{check_params, AnalysisModule, BehaviourSpec, CheckType, FactSpec, ModuleOutput, ModuleResults};
use super::structure::{domains_in_use, render};
use super::{AnalysisContext, DeviceControl, DeviceState, Finding, Missing, NetworkState, NetworkStatus, RunReading, Severity, Working, WorkingValue};
use crate::fact::{flag_of, known, text_of, value_of, Fact, FactValue, Facts};
use crate::ids::{PlacementId, RunId};
use crate::pack::Rule;
use crate::part::{Behaviour, PartDefinition};
use crate::project::{PortRef, Run};
use crate::units::{Bar, Celsius, Kilograms, Litres, LitresPerMinute, Metres, Millimetres, Quantity};
use std::collections::{BTreeMap, BTreeSet, HashMap};

pub struct Fluid;
pub static MODULE: Fluid = Fluid;
pub const MODULE_ID: &str = "fluid";

const fn fact(name: &'static str, unit: &'static str) -> FactSpec {
    return FactSpec { name, unit };
}

const fn no_facts(behaviour_type: &'static str) -> BehaviourSpec {
    return BehaviourSpec { behaviour_type, facts: &[] };
}

static BEHAVIOURS: &[BehaviourSpec] = &[
    BehaviourSpec {
        behaviour_type: "pump",
        facts: &[
            fact("maxFlow", LitresPerMinute::UNIT),
            fact("shutOffPressure", Bar::UNIT),
            fact("shutOffTolerance", Bar::UNIT),
            fact("restartPressure", Bar::UNIT),
            fact("inletMaxPressure", Bar::UNIT),
            fact("maxLiquidTemperature", Celsius::UNIT),
            fact("minPipeBore", Millimetres::UNIT),
            fact("primeHeight", Metres::UNIT),
            fact("minFlexibleHose", Metres::UNIT),
            fact("maxPressure", Bar::UNIT),
        ],
    },
    BehaviourSpec {
        behaviour_type: "tank",
        facts: &[fact("capacity", Litres::UNIT), fact("fullLevelHeight", Millimetres::UNIT)],
    },
    BehaviourSpec {
        behaviour_type: "valve",
        facts: &[fact("outletPressure", Bar::UNIT), fact("maxPressure", Bar::UNIT)],
    },
    BehaviourSpec { behaviour_type: "filter", facts: &[fact("maxPressure", Bar::UNIT)] },
    BehaviourSpec { behaviour_type: "outlet", facts: &[fact("maxPressure", Bar::UNIT)] },
    BehaviourSpec {
        behaviour_type: "boiler",
        facts: &[fact("capacity", Litres::UNIT), fact("maxPressure", Bar::UNIT), fact("maxTemperature", Celsius::UNIT), fact("reliefPressure", Bar::UNIT)],
    },
    BehaviourSpec { behaviour_type: "manifold", facts: &[fact("maxPressure", Bar::UNIT)] },
    BehaviourSpec { behaviour_type: "fitting", facts: &[fact("maxPressure", Bar::UNIT)] },
    BehaviourSpec { behaviour_type: "mains-inlet", facts: &[fact("supplyPressure", Bar::UNIT), fact("maxPressure", Bar::UNIT)] },
    BehaviourSpec { behaviour_type: "accumulator", facts: &[fact("preCharge", Bar::UNIT), fact("maxPressure", Bar::UNIT)] },
    no_facts("trap"),
    no_facts("drain-outlet"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Pump,
    Tank,
    Valve,
    Filter,
    Outlet,
    Boiler,
    Manifold,
    Fitting,
    MainsInlet,
    Accumulator,
    Trap,
    DrainOutlet,
}

impl Kind {
    fn parse(behaviour: &str) -> Option<Self> {
        return match behaviour {
            "pump" => Some(Self::Pump),
            "tank" => Some(Self::Tank),
            "valve" => Some(Self::Valve),
            "filter" => Some(Self::Filter),
            "outlet" => Some(Self::Outlet),
            "boiler" => Some(Self::Boiler),
            "manifold" => Some(Self::Manifold),
            "fitting" => Some(Self::Fitting),
            "mains-inlet" => Some(Self::MainsInlet),
            "accumulator" => Some(Self::Accumulator),
            "trap" => Some(Self::Trap),
            "drain-outlet" => Some(Self::DrainOutlet),
            _ => None,
        };
    }
}

#[derive(Debug)]
pub struct FPort<'a> {
    pub reference: PortRef,
    pub name: &'a str,
    pub facts: &'a Facts,
    pub device: Option<usize>,
}

impl<'a> FPort<'a> {
    fn text(&self, name: &str) -> Option<&'a str> {
        return text_of(self.facts, name);
    }

    fn direction(&self) -> Option<&'a str> {
        return self.text("flowDirection");
    }

    fn height(&self) -> Option<f64> {
        return known::<Millimetres>(self.facts, "heightAboveReference");
    }

    fn medium(&self) -> Option<&'a str> {
        return self.text("medium");
    }
}

#[derive(Debug)]
pub struct Device<'a> {
    pub kind: Kind,
    pub placement_id: &'a PlacementId,
    pub definition: &'a PartDefinition,
    pub facts: &'a Facts,
    pub ports: Vec<usize>,
}

impl<'a> Device<'a> {
    fn name(&self) -> &'a str {
        return &self.definition.name;
    }

    fn flag(&self, name: &str) -> Option<bool> {
        return flag_of(self.facts, name);
    }

    fn text(&self, name: &str) -> Option<&'a str> {
        return text_of(self.facts, name);
    }

    fn is_check_valve(&self) -> bool {
        return (self.kind == Kind::Valve && self.text("valveType") == Some("check")) || (self.kind == Kind::Pump && self.flag("hasBuiltInCheckValve") == Some(true));
    }

    fn is_reducer(&self) -> bool {
        return self.kind == Kind::Valve && self.text("valveType") == Some("reducer");
    }

    fn is_drain_valve(&self) -> bool {
        return self.kind == Kind::Valve && matches!(self.text("valveType"), Some("safety-drain" | "drain"));
    }

    fn is_backflow_device(&self) -> bool {
        return self.kind == Kind::Valve && matches!(self.text("valveType"), Some("check" | "backflow-preventer" | "pipe-interrupter"));
    }

    /// A valve that doesn't say what kind it is could be the one a rule asks for, so it decides nothing either way
    fn is_unknown_valve(&self) -> bool {
        return self.kind == Kind::Valve && self.text("valveType").is_none();
    }

    fn inlet(&self, model: &Model) -> Option<usize> {
        return self.ports.iter().copied().find(|&port| model.ports[port].direction() == Some("in"));
    }

    fn outlet(&self, model: &Model) -> Option<usize> {
        return self.ports.iter().copied().find(|&port| model.ports[port].direction() == Some("out"));
    }

    /// A tank open to the air stops pressure and backflow: `Some(true)` when it states a vent or has a vent port. Null when
    /// nothing says, on anything else as well.
    fn is_open_to_air(&self, model: &Model) -> Option<bool> {
        if self.kind != Kind::Tank {
            return Some(false);
        }
        if self.ports.iter().any(|&port| model.ports[port].text("purpose") == Some("vent")) {
            return Some(true);
        }
        return self.flag("hasVent");
    }

    /// Where a source's water enters the system: its outlets, as an inlet's other port faces the outside. Every port when
    /// none is marked, whichever order the part lists them in.
    fn delivery_ports(&self, model: &Model) -> Vec<usize> {
        let outlets: Vec<usize> = self.ports.iter().copied().filter(|&port| model.ports[port].direction() == Some("out")).collect();
        return if outlets.is_empty() { self.ports.clone() } else { outlets };
    }
}

#[derive(Debug)]
pub struct Hose<'a> {
    pub run_id: &'a RunId,
    pub run: &'a Run,
    pub a: usize,
    pub b: usize,
    pub material: Option<&'a PartDefinition>,
    pub length: Option<f64>,
}

impl<'a> Hose<'a> {
    fn facts(&self) -> Option<&'a Facts> {
        return self.material.and_then(|definition| definition.material.as_ref()).map(|material| &material.facts);
    }
}

pub struct Model<'a> {
    pub ports: Vec<FPort<'a>>,
    pub devices: Vec<Device<'a>>,
    pub hoses: Vec<Hose<'a>>,
    /// Port to node: joined through joints
    pub nodes: Vec<usize>,
    pub node_count: usize,
    /// Node to what leaves it, with the device crossed when it isn't a hose
    edges: Vec<Vec<Edge>>,
    /// Node to what water reaches it from: `edges` turned round, so a pump or a check valve is crossed against the flow only
    upstream: Vec<Vec<Edge>>,
    /// Hoses by node, in both directions
    pub port_index: HashMap<PortRef, usize>,
}

#[derive(Debug, Clone, Copy)]
struct Edge {
    to: usize,
    device: Option<usize>,
    /// Crossing a device from its inlet to its outlet
    is_forward: bool,
}

/// The worst that can reach each place, from walking out from the pumps and inlets
#[derive(Debug, Clone, Copy, Default)]
struct Worst {
    /// Bar, including its tolerance when known
    pressure: f64,
    is_tolerance_known: bool,
    is_resolved: bool,
    source: Option<usize>,
    temperature: Option<f64>,
}

pub struct State<'a> {
    pub model: Model<'a>,
    worst_at_node: Vec<Option<Worst>>,
    /// Whether a place was reached by a source whose pressure isn't known
    has_unknown_source: Vec<bool>,
    /// The hottest water that can reach a place, whatever's known of the pressure behind it. Infinite when how hot isn't known.
    hottest_at_node: Vec<Option<f64>>,
    /// Boilers that say they have a relief and not at what pressure, closed in with this place
    has_unknown_relief: Vec<bool>,
    /// What heating alone can reach here: a boiler's relief pressure, on the lines closed in with it
    relief_at_node: Vec<Option<f64>>,
}

pub fn state_of<'c, 'a>(cx: &'c AnalysisContext<'a>) -> Option<&'c State<'a>> {
    return cx.fluid.get();
}

fn build_model<'a>(cx: &AnalysisContext<'a>) -> Model<'a> {
    let is_fluid = |kind: &crate::ids::PortKindId| -> bool { cx.catalog.port_kind(kind).and_then(|kind| cx.catalog.domain(&kind.domain)).is_some_and(|domain| domain.analysis.as_deref() == Some(MODULE_ID)) };
    let mut ports: Vec<FPort<'a>> = Vec::new();
    let mut devices: Vec<Device<'a>> = Vec::new();
    let mut port_index: HashMap<PortRef, usize> = HashMap::new();

    for (placement_id, placement) in &cx.project.placements {
        let Some(part) = cx.project.parts.get(&placement.part_id) else {
            continue;
        };
        let mut device_ports = Vec::new();
        for port in part.definition.ports.iter().filter(|port| is_fluid(&port.kind)) {
            let reference = PortRef {
                placement_id: placement_id.clone(),
                port_id: port.id.clone(),
            };
            port_index.insert(reference.clone(), ports.len());
            device_ports.push(ports.len());
            ports.push(FPort { reference, name: &port.name, facts: &port.facts, device: None });
        }
        if device_ports.is_empty() {
            continue;
        }
        for behaviour in &part.definition.behaviours {
            let Some(kind) = Kind::parse(&behaviour.behaviour_type) else {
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

    let mut union = super::electrical::model::UnionFind::new(ports.len());
    for joint in cx.project.joints.values() {
        if let (Some(&a), Some(&b)) = (port_index.get(&joint.a), port_index.get(&joint.b)) {
            union.union(a, b);
        }
    }
    let (nodes, node_count) = union.compact();

    let mut hoses: Vec<Hose<'a>> = Vec::new();
    for (run_id, run) in &cx.project.runs {
        let material = run.material_id.as_ref().and_then(|id| cx.project.parts.get(id)).map(|part| &part.definition);
        for conductor in &run.conductors {
            if let (Some(&a), Some(&b)) = (port_index.get(&conductor.a), port_index.get(&conductor.b)) {
                hoses.push(Hose { run_id, run, a, b, material, length: cx.confirmed_length(run).map(|metres: Metres| metres.0 + run.extra_metres.0) });
            }
        }
    }

    let mut edges: Vec<Vec<Edge>> = vec![Vec::new(); node_count];
    for hose in &hoses {
        let (a, b) = (nodes[hose.a], nodes[hose.b]);
        edges[a].push(Edge { to: b, device: None, is_forward: true });
        edges[b].push(Edge { to: a, device: None, is_forward: true });
    }
    for (index, device) in devices.iter().enumerate() {
        let inlets: Vec<usize> = device.ports.iter().copied().filter(|&port| ports[port].direction() == Some("in")).collect();
        let outlets: Vec<usize> = device.ports.iter().copied().filter(|&port| ports[port].direction() == Some("out")).collect();
        let unmarked: Vec<usize> = device.ports.iter().copied().filter(|&port| ports[port].direction().is_none()).collect();
        let pass_both_ways = |edges: &mut Vec<Vec<Edge>>, list: &[usize]| {
            for &a in list {
                for &b in list {
                    if a != b {
                        edges[nodes[a]].push(Edge { to: nodes[b], device: Some(index), is_forward: true });
                    }
                }
            }
        };
        match device.kind {
            Kind::Pump | Kind::Boiler | Kind::Filter | Kind::Valve | Kind::Trap => {
                // Forward through it, and for what doesn't hold a direction, back as well
                for &a in &inlets {
                    for &b in &outlets {
                        edges[nodes[a]].push(Edge { to: nodes[b], device: Some(index), is_forward: true });
                        let is_one_way = device.kind == Kind::Pump || device.is_check_valve() || device.is_reducer();
                        if !is_one_way {
                            edges[nodes[b]].push(Edge { to: nodes[a], device: Some(index), is_forward: false });
                        }
                    }
                }
                pass_both_ways(&mut edges, &unmarked);
            }
            Kind::Manifold | Kind::Fitting | Kind::Tank | Kind::Accumulator => {
                let all: Vec<usize> = device.ports.clone();
                pass_both_ways(&mut edges, &all);
            }
            Kind::Outlet | Kind::MainsInlet | Kind::DrainOutlet => {}
        }
    }
    let mut upstream: Vec<Vec<Edge>> = vec![Vec::new(); node_count];
    for (from, leaving) in edges.iter().enumerate() {
        for edge in leaving {
            upstream[edge.to].push(Edge { to: from, ..*edge });
        }
    }
    return Model { ports, devices, hoses, nodes, node_count, edges, upstream, port_index };
}

fn device_of<'a>(kind: Kind, placement_id: &'a PlacementId, definition: &'a PartDefinition, behaviour: &'a Behaviour, ports: Vec<usize>) -> Device<'a> {
    return Device { kind, placement_id, definition, facts: &behaviour.facts, ports };
}

/// Walks out from every source, keeping per node the highest pressure and the hottest water that can reach it
fn work_out_worst(model: &Model) -> (Vec<Option<Worst>>, Vec<bool>, Vec<Option<f64>>) {
    let mut worst: Vec<Option<Worst>> = vec![None; model.node_count];
    let mut unknown_source = vec![false; model.node_count];
    let mut hottest: Vec<Option<f64>> = vec![None; model.node_count];
    for (index, device) in model.devices.iter().enumerate() {
        let start_pressure = match device.kind {
            Kind::Pump => Some(pump_worst(device)),
            Kind::MainsInlet => Some(match known::<Bar>(device.facts, "supplyPressure") {
                Some(pressure) => (pressure, true, true),
                None => (f64::NAN, false, true),
            }),
            _ => None,
        };
        let Some((pressure, tolerance, resolved)) = start_pressure else {
            continue;
        };
        let starts: Vec<usize> = match device.kind {
            Kind::Pump => device.outlet(model).into_iter().collect(),
            _ => device.delivery_ports(model),
        };
        let mut pending: Vec<(usize, f64, Option<f64>, bool)> = starts.into_iter().map(|port| (model.nodes[port], pressure, None, false)).collect();
        let mut seen: BTreeMap<usize, (f64, f64)> = BTreeMap::new();
        let mut seen_unknown: BTreeSet<usize> = BTreeSet::new();
        while let Some((node, here, temperature, is_set_by_reducer)) = pending.pop() {
            let temp_key = temperature.unwrap_or(f64::NEG_INFINITY);
            // A way that bypasses a reducer brings an unknown pressure even after a known one got here
            if let Some(&(best_pressure, best_temp)) = seen.get(&node) {
                let no_news = (if here.is_nan() { seen_unknown.contains(&node) } else { here <= best_pressure }) && temp_key <= best_temp;
                if no_news {
                    continue;
                }
            }
            let (best_pressure, best_temp) = seen.get(&node).copied().unwrap_or((f64::NEG_INFINITY, f64::NEG_INFINITY));
            seen.insert(node, (if here.is_nan() { best_pressure } else { here.max(best_pressure) }, temp_key.max(best_temp)));
            if here.is_nan() {
                seen_unknown.insert(node);
            }
            if let Some(temperature) = temperature {
                hottest[node] = Some(hottest[node].map_or(temperature, |value: f64| value.max(temperature)));
            }
            if here.is_nan() {
                unknown_source[node] = true;
            } else {
                let entry = worst[node].get_or_insert(Worst { pressure: f64::NEG_INFINITY, is_tolerance_known: true, is_resolved: true, source: None, temperature: None });
                if here > entry.pressure {
                    entry.pressure = here;
                    // Past a reducer that set the pressure, what the source's sheet says no longer matters
                    entry.is_tolerance_known = tolerance || is_set_by_reducer;
                    entry.is_resolved = resolved || is_set_by_reducer;
                    entry.source = Some(index);
                }
                entry.temperature = match (entry.temperature, temperature) {
                    (Some(a), Some(b)) => Some(a.max(b)),
                    (a, b) => a.or(b),
                };
            }
            for edge in &model.edges[node] {
                let mut next_pressure = here;
                let mut next_temperature = temperature;
                let mut next_is_set = is_set_by_reducer;
                if let Some(device_index) = edge.device {
                    let crossed = &model.devices[device_index];
                    // Another pump's outlet can't feed backwards, and its inlet is where this walk stops at the pump
                    if crossed.kind == Kind::Pump {
                        continue;
                    }
                    // Past a tank open to the air there's no pressure from this source. Past one nobody says is, it isn't known.
                    match crossed.is_open_to_air(model) {
                        Some(true) => continue,
                        None => next_pressure = f64::NAN,
                        Some(false) => {}
                    }
                    // Hot water may or may not come through a valve that doesn't say what it is
                    if crossed.is_unknown_valve() {
                        next_pressure = f64::NAN;
                        next_temperature = temperature.map(|_| f64::INFINITY);
                    }
                    if crossed.is_reducer() {
                        match known::<Bar>(crossed.facts, "outletPressure") {
                            Some(setting) => {
                                next_is_set = next_is_set || here.is_nan() || here >= setting;
                                next_pressure = if here.is_nan() { setting } else { here.min(setting) };
                            }
                            None => next_pressure = f64::NAN,
                        }
                    }
                    if crossed.kind == Kind::Boiler {
                        // Pressure reaches back through a boiler. Heat is what leaves its outlet.
                        // A boiler with an unknown limit makes water of an unknown temperature, which no rating covers.
                        next_temperature = if edge.is_forward { Some(known::<Celsius>(crossed.facts, "maxTemperature").unwrap_or(f64::INFINITY)) } else { None };
                    }
                }
                pending.push((edge.to, next_pressure, next_temperature, next_is_set));
            }
        }
    }
    return (worst, unknown_source, hottest);
}

/// A boiler's relief pressure on everything closed in with it: heating can raise those lines to it, whatever the pump does.
/// Pumps and check valves are where the closed section ends.
fn work_out_relief(model: &Model) -> (Vec<Option<f64>>, Vec<bool>) {
    let mut relief: Vec<Option<f64>> = vec![None; model.node_count];
    let mut unknown = vec![false; model.node_count];
    for device in model.devices.iter().filter(|device| device.kind == Kind::Boiler) {
        let pressure = known::<Bar>(device.facts, "reliefPressure");
        if pressure.is_none() && device.flag("hasRelief") != Some(true) {
            continue;
        }
        for &port in &device.ports {
            let (nodes, _) = reach(model, model.nodes[port], |crossed| crossed.kind == Kind::Pump || crossed.is_check_valve() || crossed.is_unknown_valve() || crossed.is_open_to_air(model) != Some(false));
            for node in nodes {
                match pressure {
                    Some(pressure) => relief[node] = Some(relief[node].map_or(pressure, |value: f64| value.max(pressure))),
                    None => unknown[node] = true,
                }
            }
        }
    }
    return (relief, unknown);
}

/// Shut-off plus tolerance, whether the tolerance was known, and whether the sheet is clear about the shut-off
fn pump_worst(device: &Device) -> (f64, bool, bool) {
    let is_resolved = device.flag("isShutOffUnresolved") != Some(true);
    let Some(shut_off) = known::<Bar>(device.facts, "shutOffPressure") else {
        return (f64::NAN, false, is_resolved);
    };
    return match known::<Bar>(device.facts, "shutOffTolerance") {
        Some(tolerance) => (shut_off + tolerance, true, is_resolved),
        None => (shut_off, false, is_resolved),
    };
}

/// The pressure limit of a rating list at a temperature: the lowest pressure among the pairs at or above it. Null when
/// the list stops below the temperature.
fn rating_at(ratings: &[FactValue], temperature: Option<f64>) -> Option<f64> {
    let pairs: Vec<(f64, f64)> = ratings.iter().filter_map(|pair| Some((pair.field("pressureBar")?.as_number()?, pair.field("temperatureC")?.as_number()?))).collect();
    if pairs.is_empty() {
        return None;
    }
    return match temperature {
        Some(temperature) => pairs.iter().filter(|(_, rated)| *rated >= temperature).map(|(pressure, _)| *pressure).fold(None, |best: Option<f64>, pressure| Some(best.map_or(pressure, |value| value.min(pressure)))),
        // No heater on the way: cold water, so the coolest pair applies
        None => pairs.iter().min_by(|a, b| a.1.total_cmp(&b.1)).map(|(pressure, _)| *pressure),
    };
}

/// The stricter of a part's rating pairs and its flat limit, since a part can state both
fn limit_from(facts: &Facts, temperature: Option<f64>) -> Option<f64> {
    let rated = value_of(facts, "ratings").and_then(FactValue::as_list).and_then(|ratings| rating_at(ratings, temperature));
    let flat = known::<Bar>(facts, "maxPressure");
    return match (rated, flat) {
        (Some(rated), Some(flat)) => Some(rated.min(flat)),
        (rated, flat) => rated.or(flat),
    };
}

/// The hottest temperature a list of rating pairs reaches, when it stops below this one
fn top_rating_below(facts: &Facts, temperature: f64) -> Option<f64> {
    let ratings = value_of(facts, "ratings").and_then(FactValue::as_list)?;
    let top = ratings.iter().filter_map(|pair| pair.field("temperatureC")?.as_number()).fold(f64::NEG_INFINITY, f64::max);
    return (top.is_finite() && top < temperature).then_some(top);
}

/// Everything reachable from a node. `blocks` stops at a device.
fn reach(model: &Model, start: usize, blocks: impl Fn(&Device) -> bool) -> (BTreeSet<usize>, BTreeSet<usize>) {
    return walk(&model.edges, model, start, blocks);
}

/// Everything water reaches a node from, against the flow. `blocks` stops at a device.
fn reach_upstream(model: &Model, start: usize, blocks: impl Fn(&Device) -> bool) -> (BTreeSet<usize>, BTreeSet<usize>) {
    return walk(&model.upstream, model, start, blocks);
}

fn walk(edges: &[Vec<Edge>], model: &Model, start: usize, blocks: impl Fn(&Device) -> bool) -> (BTreeSet<usize>, BTreeSet<usize>) {
    let mut nodes = BTreeSet::new();
    let mut crossed = BTreeSet::new();
    let mut pending = vec![start];
    while let Some(node) = pending.pop() {
        if !nodes.insert(node) {
            continue;
        }
        for edge in &edges[node] {
            if let Some(device) = edge.device {
                crossed.insert(device);
                if blocks(&model.devices[device]) {
                    continue;
                }
            }
            pending.push(edge.to);
        }
    }
    return (nodes, crossed);
}

/// Everything reachable from all of a device's ports, whichever order its part lists them in
fn reach_from_ports(model: &Model, ports: &[usize], blocks: impl Fn(&Device) -> bool) -> (BTreeSet<usize>, BTreeSet<usize>) {
    let mut nodes = BTreeSet::new();
    let mut crossed = BTreeSet::new();
    for &port in ports {
        if !nodes.contains(&model.nodes[port]) {
            let (more_nodes, more_crossed) = reach(model, model.nodes[port], &blocks);
            nodes.extend(more_nodes);
            crossed.extend(more_crossed);
        }
    }
    return (nodes, crossed);
}

/// A port with a hose or another part on it
fn is_connected(model: &Model, port: usize) -> bool {
    let node = model.nodes[port];
    return model.hoses.iter().any(|hose| model.nodes[hose.a] == node || model.nodes[hose.b] == node) || model.nodes.iter().filter(|&&other| other == node).count() > 1;
}

/// Which devices have a port on one of these nodes
fn devices_on(model: &Model, nodes: &BTreeSet<usize>) -> BTreeSet<usize> {
    let mut found = BTreeSet::new();
    for (index, device) in model.devices.iter().enumerate() {
        if device.ports.iter().any(|&port| nodes.contains(&model.nodes[port])) {
            found.insert(index);
        }
    }
    return found;
}

fn uses_fluid(cx: &AnalysisContext) -> bool {
    return domains_in_use(cx).iter().any(|domain| domain.analysis.as_deref() == Some(MODULE_ID));
}

impl AnalysisModule for Fluid {
    fn id(&self) -> &'static str {
        return MODULE_ID;
    }

    fn check_types(&self) -> &'static [&'static dyn CheckType] {
        return CHECK_TYPES;
    }

    fn behaviours(&self) -> &'static [BehaviourSpec] {
        return BEHAVIOURS;
    }

    /// Ports of one direction are one terminal. A capped port or a tank's vent is meant to stay free, and a tee needs two.
    fn connection_role(&self, behaviours: &[crate::part::Behaviour], port: &crate::part::Port) -> Option<(String, usize)> {
        let purpose = text_of(&port.facts, "purpose").unwrap_or("");
        if matches!(purpose, "capped" | "vent") {
            return None;
        }
        let direction = text_of(&port.facts, "flowDirection");
        let is_through = behaviours.iter().any(|behaviour| matches!(behaviour.behaviour_type.as_str(), "valve" | "filter" | "fitting" | "manifold"));
        return Some((format!("{} {purpose}", direction.unwrap_or("")), if direction.is_none() && is_through { 2 } else { 1 }));
    }

    fn run<'a>(&self, cx: &AnalysisContext<'a>, output: &mut ModuleOutput) {
        if !uses_fluid(cx) {
            return;
        }
        let model = build_model(cx);
        let (worst_at_node, has_unknown_source, hottest_at_node) = work_out_worst(&model);
        let (relief_at_node, has_unknown_relief) = work_out_relief(&model);
        write_flows(cx, &model, &worst_at_node, output);
        let has_rules = cx.catalog.rules().any(|rule| CHECK_TYPES.iter().any(|check| check.id() == rule.check_type));
        if !has_rules {
            output.findings.push(super::modules::built_in_finding(
                "fluid.not-analysed".to_string(),
                "fluid.not-analysed",
                Severity::NotVerified,
                "Fluid connections are not fully analysed".to_string(),
                "No loaded pack has water rules, so these connections are not verified. Have a qualified person check the installation.".to_string(),
            ));
        }
        let _ = cx.fluid.set(State { model, worst_at_node, has_unknown_source, hottest_at_node, has_unknown_relief, relief_at_node });
    }
}

/// What the scenario can answer: the worst pressure per run and each pump's and tap's state. Flow per run stays unknown,
/// because fitting losses and tap resistance have no public numbers.
fn write_flows(cx: &AnalysisContext, model: &Model, worst: &[Option<Worst>], output: &mut ModuleOutput) {
    let on = &cx.project.scenario.on;
    let mut networks: BTreeMap<usize, BTreeSet<&PlacementId>> = BTreeMap::new();
    for device in &model.devices {
        // A device belongs to every network it's connected to, as a tap's hot and cold can be two. One with nothing connected is its own.
        let connected: Vec<usize> = device.ports.iter().copied().filter(|&port| is_connected(model, port)).collect();
        let ports = if connected.is_empty() { device.ports.iter().copied().min_by_key(|&port| model.nodes[port]).into_iter().collect() } else { connected };
        for port in ports {
            let (nodes, _) = reach(model, model.nodes[port], |_| false);
            if let Some(&key) = nodes.iter().min() {
                networks.entry(key).or_default().insert(device.placement_id);
            }
        }
    }
    for (key, placements) in &networks {
        output.results.flows.networks.push(NetworkState {
            id: format!("fluid:{key}"),
            domain: MODULE_ID.to_string(),
            status: NetworkStatus::NotVerified,
            iterations: 0,
            assumptions: vec!["Flow per tap isn't worked out: fitting losses and tap resistance have no public numbers".to_string()],
            placement_ids: placements.iter().map(|id| (*id).clone()).collect(),
        });
    }

    for hose in &model.hoses {
        let pressure = worst[model.nodes[hose.a]].or(worst[model.nodes[hose.b]]);
        let value = match pressure {
            Some(worst) if worst.pressure.is_finite() => Fact::known(FactValue::Number(worst.pressure), Some(Bar::UNIT), None),
            _ => Fact::unknown(),
        };
        output.results.flows.runs.push(RunReading {
            run_id: hose.run_id.clone(),
            name: "worstPressure".to_string(),
            value,
            is_moving: false,
            is_estimate: pressure.is_some_and(|worst| !worst.is_tolerance_known),
        });
    }
    let mut flow_by_run: BTreeMap<&RunId, Fact<FactValue>> = BTreeMap::new();
    for hose in &model.hoses {
        flow_by_run.entry(hose.run_id).or_insert_with(Fact::unknown);
    }
    for device in model.devices.iter().filter(|device| device.kind == Kind::Pump) {
        let is_on = on.contains(device.placement_id);
        output.results.flows.devices.push(DeviceState {
            placement_id: device.placement_id.clone(),
            behaviour_type: "pump".to_string(),
            state: if is_on { "on".to_string() } else { "off".to_string() },
            control: Some(DeviceControl::On),
            has_acted: false,
            stopped_by: Vec::new(),
        });
    }
    // What water only passes through has nothing to switch, so a person isn't offered one
    for device in model.devices.iter().filter(|device| !matches!(device.kind, Kind::Pump | Kind::Outlet)) {
        output.results.flows.devices.push(DeviceState {
            placement_id: device.placement_id.clone(),
            behaviour_type: "passive".to_string(),
            state: "connected".to_string(),
            control: None,
            has_acted: false,
            stopped_by: Vec::new(),
        });
    }
    // The same for a tank or a valve in a domain this module doesn't model, such as a diesel line
    for (placement_id, placement) in &cx.project.placements {
        let is_passive = cx.project.parts.get(&placement.part_id).is_some_and(|part| part.definition.behaviours.iter().any(|behaviour| Kind::parse(behaviour.behaviour_type.as_str()).is_some_and(|kind| !matches!(kind, Kind::Pump | Kind::Outlet | Kind::Boiler))));
        if is_passive && !model.devices.iter().any(|device| device.placement_id == placement_id) {
            output.results.flows.devices.push(DeviceState { placement_id: placement_id.clone(), behaviour_type: "passive".to_string(), state: "connected".to_string(), control: None, has_acted: false, stopped_by: Vec::new() });
        }
    }
    for device in model.devices.iter().filter(|device| device.kind == Kind::Outlet) {
        output.results.flows.devices.push(DeviceState {
            placement_id: device.placement_id.clone(),
            behaviour_type: "outlet".to_string(),
            state: if on.contains(device.placement_id) { "open".to_string() } else { "closed".to_string() },
            control: Some(DeviceControl::On),
            has_acted: false,
            stopped_by: Vec::new(),
        });
    }
    for (run_id, value) in flow_by_run {
        output.results.flows.runs.push(RunReading { run_id: run_id.clone(), name: "flow".to_string(), value, is_moving: true, is_estimate: false });
    }
}

// Check types

struct Output<'a> {
    rule: &'a Rule,
    findings: &'a mut Vec<Finding>,
    missing: BTreeMap<String, (BTreeSet<RunId>, BTreeSet<PlacementId>)>,
    notes: &'a BTreeMap<crate::ids::NoteId, crate::project::Note>,
}

impl Output<'_> {
    fn missing_placement(&mut self, reason: &str, placement_id: &PlacementId) {
        self.missing.entry(reason.to_string()).or_default().1.insert(placement_id.clone());
    }

    fn missing_run(&mut self, reason: &str, run_id: &RunId) {
        self.missing.entry(reason.to_string()).or_default().0.insert(run_id.clone());
    }

    fn device(&mut self, device: &Device, about: &str, summary_values: &[(&str, String)], working: Working) {
        let summary = render(&self.rule.wording.explanation, summary_values);
        self.findings.push(Finding::of_rule(self.rule, &format!("{}{about}", device.placement_id), self.rule.severity, summary, working).on_placement(device.placement_id));
    }

    fn run(&mut self, run_id: &RunId, summary_values: &[(&str, String)], working: Working) {
        let summary = render(&self.rule.wording.explanation, summary_values);
        self.findings.push(Finding::of_rule(self.rule, run_id.as_str(), self.rule.severity, summary, working).on_run(run_id));
    }

    fn finish(self) {
        let Output { rule, findings, missing, .. } = self;
        if missing.is_empty() {
            return;
        }
        let reasons: Vec<&str> = missing.keys().map(String::as_str).collect();
        let mut runs = BTreeSet::new();
        let mut placements = BTreeSet::new();
        for (entry_runs, entry_placements) in missing.values() {
            runs.extend(entry_runs.iter().cloned());
            placements.extend(entry_placements.iter().cloned());
        }
        let working = Working {
            inputs: reasons.iter().map(|reason| WorkingValue::unknown(reason)).collect(),
            method: "One or more inputs of this check aren't known, so it could not run.".to_string(),
            ..Working::default()
        };
        let count = runs.len() + placements.len();
        let summary = render(&rule.wording.not_verified, &[("count", count.to_string()), ("reason", reasons.join("; "))]);
        let mut finding = Finding::of_rule(rule, "not-verified", Severity::NotVerified, summary, working);
        finding.run_ids = runs.into_iter().collect();
        finding.placement_ids = placements.into_iter().collect();
        finding.missing = missing.into_iter().map(|(reason, (run_ids, placement_ids))| Missing { question: question_of(&reason), reason, ask: None, run_ids: run_ids.into_iter().collect(), placement_ids: placement_ids.into_iter().collect() }).collect();
        findings.push(finding);
    }
}

struct Check {
    id: &'static str,
    required: &'static [&'static str],
    optional: &'static [&'static str],
    run: fn(&Rule, &State, &mut Output),
}

impl CheckType for Check {
    fn id(&self) -> &'static str {
        return self.id;
    }

    fn validate_rule(&self, rule: &Rule) -> Vec<String> {
        return check_params(rule, self.required, self.optional);
    }

    fn run(&self, rule: &Rule, cx: &AnalysisContext, _results: &ModuleResults, findings: &mut Vec<Finding>) {
        let Some(state) = state_of(cx) else {
            return;
        };
        let mut output = Output { rule, findings, missing: BTreeMap::new(), notes: &cx.project.notes };
        (self.run)(rule, state, &mut output);
        output.finish();
    }
}

fn number(value: f64) -> String {
    let text = format!("{value:.2}");
    return text.trim_end_matches('0').trim_end_matches('.').to_string();
}

fn text_param<'r>(rule: &'r Rule, name: &str) -> Option<&'r str> {
    return rule.params.get(name).and_then(FactValue::as_text);
}

/// Ports mate only with the same family, size basis, size and, for `system`, the same system
fn port_match(rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let test = text_param(rule, "test").unwrap_or("size");
    for hose in &model.hoses {
        let (first, second) = (&model.ports[hose.a], &model.ports[hose.b]);
        let compare_port_to_material = |port: &FPort, output: &mut Output| {
            let Some(facts) = hose.facts() else {
                output.missing_run("a connection has no hose chosen yet", hose.run_id);
                return;
            };
            let family = port.text("family");
            let port_system = port.text("system");
            let hose_system = text_of(facts, "system");
            // What's known decides on its own: two stated systems differ whatever anyone knows about their sizes
            if test == "system" {
                match (port_system, hose_system) {
                    (Some(a), Some(b)) if a != b => {
                        let working = Working {
                            inputs: vec![WorkingValue::text("port's system", a), WorkingValue::text("hose's system", b)],
                            method: "No maker statement says these two systems mate.".to_string(),
                            ..Working::default()
                        };
                        output.run(hose.run_id, &[("port", port.name.to_string()), ("a", a.to_string()), ("b", b.to_string())], working);
                    }
                    (None, _) | (_, None) if family == Some("push-fit") => output.missing_run("a push-fit's system isn't known", hose.run_id),
                    // One side says what system it is, and the other might not be
                    (Some(_), None) | (None, Some(_)) => output.missing_run("a port's or a hose's system isn't known", hose.run_id),
                    _ => {}
                }
                return;
            }
            // Inside one system its own nominal sizes are what mate
            let nominal_of = |facts: &Facts| known::<Millimetres>(facts, "nominalSize").or_else(|| crate::fact::number_of(facts, "nominalSize"));
            let is_same_system = port_system.zip(hose_system).is_some_and(|(a, b)| a == b);
            if let (true, Some(port_nominal), Some(hose_nominal)) = (is_same_system, nominal_of(port.facts), nominal_of(facts)) {
                if (port_nominal - hose_nominal).abs() > 0.5 {
                    let working = Working {
                        inputs: vec![WorkingValue::number("port's nominal size", port_nominal, Millimetres::UNIT), WorkingValue::number("hose's nominal size", hose_nominal, Millimetres::UNIT)],
                        method: "Inside one system, the system's nominal sizes have to match.".to_string(),
                        deciding: Some(WorkingValue::number("hose's nominal size", hose_nominal, Millimetres::UNIT)),
                        ..Working::default()
                    };
                    output.run(hose.run_id, &[("port", port.name.to_string()), ("size", number(port_nominal)), ("other", number(hose_nominal))], working);
                }
                return;
            }
            let (Some(port_basis), Some(port_size)) = (port.text("sizeBasis"), known::<Millimetres>(port.facts, "size")) else {
                output.missing_run("a port's size or size basis isn't known", hose.run_id);
                return;
            };
            let hose_size = match port_basis {
                "inner-diameter" => known::<Millimetres>(facts, "outerDiameter"),
                "outer-diameter" => known::<Millimetres>(facts, "innerDiameter"),
                _ => None,
            };
            // With no family it could meet either side, so only a size that fits neither is a mismatch
            if family.is_none() {
                let sides = [known::<Millimetres>(facts, "innerDiameter"), known::<Millimetres>(facts, "outerDiameter")];
                if !sides.iter().all(|side| side.is_some_and(|side| (side - port_size).abs() > 0.5)) {
                    output.missing_run("a port's family isn't known", hose.run_id);
                    return;
                }
            }
            // A barb fits inside a hose, a socket takes a tube: a port's size meets the matching side of the material
            let side = match family {
                Some("barb") => known::<Millimetres>(facts, "innerDiameter"),
                Some("push-fit" | "socket") => known::<Millimetres>(facts, "outerDiameter"),
                _ => hose_size,
            };
            let Some(side) = side else {
                output.missing_run("a hose's inner or outer diameter isn't stated", hose.run_id);
                return;
            };
            if (side - port_size).abs() > 0.5 {
                let working = Working {
                    inputs: vec![WorkingValue::number("port", port_size, Millimetres::UNIT), WorkingValue::text("port measures", port_basis), WorkingValue::number("hose side it meets", side, Millimetres::UNIT)],
                    method: "A nominal number means different things by system, so the port's size is compared with the side of the hose it meets.".to_string(),
                    deciding: Some(WorkingValue::number("hose side it meets", side, Millimetres::UNIT)),
                    ..Working::default()
                };
                output.run(hose.run_id, &[("port", port.name.to_string()), ("size", number(port_size)), ("other", number(side))], working);
            }
        };
        compare_port_to_material(first, output);
        compare_port_to_material(second, output);
    }
    if test == "size" {
        compare_joined_ports(rule, model, output);
    } else {
        compare_joined_systems(rule, model, output);
    }
}

/// Ports joined with no hose, pair by pair
fn joined_pairs(model: &Model) -> Vec<(usize, usize)> {
    let mut by_node: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for (index, &node) in model.nodes.iter().enumerate() {
        by_node.entry(node).or_default().push(index);
    }
    // A tap's spout runs into what's under it, with nothing to mate
    let is_spout = |port: usize| is_drain_water(&model.ports[port]) && model.ports[port].direction() == Some("out") && model.ports[port].device.is_some_and(|device| model.devices[device].kind == Kind::Outlet);
    return by_node.values().flat_map(|ports| ports.windows(2).map(|pair| (pair[0], pair[1])).collect::<Vec<_>>()).filter(|&(first, second)| !is_spout(first) && !is_spout(second)).collect();
}

/// Same family and size, different system: nobody says they mate
fn compare_joined_systems(rule: &Rule, model: &Model, output: &mut Output) {
    for (first, second) in joined_pairs(model) {
        let (first, second) = (&model.ports[first], &model.ports[second]);
        match (first.text("system"), second.text("system")) {
            (Some(a), Some(b)) if a != b => {
                let working = Working {
                    inputs: vec![WorkingValue::text("one port's system", a), WorkingValue::text("other port's system", b)],
                    method: "No maker statement says these two systems mate.".to_string(),
                    ..Working::default()
                };
                let about = format!("{}.{}~{}.{}", first.reference.placement_id, first.reference.port_id, second.reference.placement_id, second.reference.port_id);
                let summary = render(&rule.wording.explanation, &[("port", first.name.to_string()), ("a", a.to_string()), ("b", b.to_string())]);
                output.findings.push(Finding::of_rule(rule, &about, rule.severity, summary, working).on_placement(&first.reference.placement_id).on_placement(&second.reference.placement_id));
            }
            (None, _) | (_, None) if [first, second].iter().any(|port| port.text("family") == Some("push-fit")) => {
                output.missing_placement("a joined push-fit's system isn't known", &first.reference.placement_id);
                output.missing_placement("a joined push-fit's system isn't known", &second.reference.placement_id);
            }
            // One side says what system it is, and the other might not be
            (Some(_), None) | (None, Some(_)) => {
                output.missing_placement("a joined port's system isn't known", &first.reference.placement_id);
                output.missing_placement("a joined port's system isn't known", &second.reference.placement_id);
            }
            _ => {}
        }
    }
}

/// Two ports joined with no hose have to share a family and a size. A thread needs an adapter to meet a barb.
fn compare_joined_ports(rule: &Rule, model: &Model, output: &mut Output) {
    for (first, second) in joined_pairs(model) {
        let (first, second) = (&model.ports[first], &model.ports[second]);
        let size = |port: &FPort| known::<Millimetres>(port.facts, "size");
        let (first_family, second_family) = (first.text("family"), second.text("family"));
        let is_other_family = first_family.zip(second_family).is_some_and(|(a, b)| a != b);
        // Two families need an adapter whatever their sizes are
        let is_mismatch = if is_other_family {
            true
        } else {
            let (Some(first_size), Some(second_size)) = (size(first), size(second)) else {
                let nominal = |port: &FPort| known::<Millimetres>(port.facts, "nominalSize").or_else(|| crate::fact::number_of(port.facts, "nominalSize"));
                if first.text("system").is_some() && first.text("system") == second.text("system") && nominal(first).zip(nominal(second)).is_some_and(|(a, b)| (a - b).abs() <= 0.5) {
                    continue;
                }
                output.missing_placement("a joined port's family or size isn't known", &first.reference.placement_id);
                output.missing_placement("a joined port's family or size isn't known", &second.reference.placement_id);
                continue;
            };
            // A number with nothing to say what it measures can't be compared
            let (first_basis, second_basis) = (first.text("sizeBasis"), second.text("sizeBasis"));
            if first_basis.is_none() || second_basis.is_none() || first_family.is_none() || second_family.is_none() {
                output.missing_placement("a joined port's size basis isn't known", &first.reference.placement_id);
                output.missing_placement("a joined port's size basis isn't known", &second.reference.placement_id);
                continue;
            }
            first_basis != second_basis || (first_size - second_size).abs() > 0.5
        };
        if is_mismatch {
            let describe = |port: &FPort| format!("{} {}", port.text("family").unwrap_or("unknown"), size(port).map_or("unknown size".to_string(), |value| format!("{} mm", number(value))));
            let working = Working {
                inputs: vec![WorkingValue::text("one port", describe(first)), WorkingValue::text("other port", describe(second))],
                method: "Two ports joined directly need the same family, size basis and size, or an adapter in the path.".to_string(),
                ..Working::default()
            };
            let about = format!("{}.{}~{}.{}", first.reference.placement_id, first.reference.port_id, second.reference.placement_id, second.reference.port_id);
            let say = |port: &FPort| size(port).map_or_else(|| port.text("family").unwrap_or("unknown").to_string(), number);
            let summary = render(&rule.wording.explanation, &[("port", first.name.to_string()), ("size", say(first)), ("other", say(second))]);
            output.findings.push(Finding::of_rule(rule, &about, rule.severity, summary, working).on_placement(&first.reference.placement_id).on_placement(&second.reference.placement_id));
        }
    }
}

/// Worst-case pressure and temperature against each part's own limit. `scope` is `boiler`, or `others` for every other part and hose.
fn pressure_limit(rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let scope = text_param(rule, "scope").unwrap_or("others");
    let check = |limit: Option<f64>, worst: Worst, name: &str, push: &mut dyn FnMut(Severity, f64, f64, &str)| {
        let Some(limit) = limit else {
            return false;
        };
        if worst.pressure > limit + 1e-9 {
            push(Severity::Error, worst.pressure, limit, name);
        } else if !worst.is_tolerance_known || !worst.is_resolved {
            push(Severity::NotVerified, worst.pressure, limit, name);
        }
        return true;
    };
    for device in &model.devices {
        if (scope == "boiler") != (device.kind == Kind::Boiler) {
            continue;
        }
        // A tank open to the air holds no pressure to compare
        if device.kind == Kind::Pump || device.is_open_to_air(model) == Some(true) {
            continue;
        }
        let nodes: Vec<usize> = device.ports.iter().map(|&port| model.nodes[port]).collect();
        let found_worst = nodes.iter().filter_map(|&node| state.worst_at_node[node]).max_by(|a, b| a.pressure.total_cmp(&b.pressure));
        let has_unknown_source = nodes.iter().any(|&node| state.has_unknown_source[node]);
        // A boiler's own limit is on what feeds it. Everything else closed in with it also sees its relief pressure.
        let relief = if scope == "boiler" { None } else { nodes.iter().filter_map(|&node| state.relief_at_node[node]).reduce(f64::max) };
        let Some(worst) = found_worst.map(|worst| with_relief(worst, relief)) else {
            if has_unknown_source {
                output.missing_placement("a pump or inlet's pressure isn't known", device.placement_id);
            }
            continue;
        };
        let source_name = worst.source.map_or("Heating", |source| model.devices[source].name());
        let limit = limit_from(device.facts, worst.temperature).or_else(|| device.ports.iter().find_map(|&port| limit_from(model.ports[port].facts, worst.temperature)));
        let rule_severity = rule.severity;
        let mut pushes: Vec<(Severity, f64, f64)> = Vec::new();
        let known = check(limit, worst, device.name(), &mut |severity, pressure, limit_value, _| pushes.push((severity, pressure, limit_value)));
        if !known {
            output.missing_placement("a part's pressure limit isn't known", device.placement_id);
            continue;
        }
        // A pass only speaks for the sources whose pressure is known
        if pushes.is_empty() && has_unknown_source {
            output.missing_placement("a pump or inlet's pressure isn't known", device.placement_id);
        }
        if pushes.is_empty() && scope != "boiler" && nodes.iter().any(|&node| state.has_unknown_relief[node]) {
            output.missing_placement("the pressure a boiler's relief lets through isn't known", device.placement_id);
        }
        for (severity, pressure, limit_value) in pushes {
            if severity == Severity::NotVerified {
                output.missing_placement(if worst.is_resolved { "a pump's shut-off tolerance isn't known" } else { "a pump's sheet disagrees with itself about its shut-off" }, device.placement_id);
                continue;
            }
            let working = Working {
                inputs: vec![WorkingValue::text("source", source_name), WorkingValue::number("worst pressure", pressure, Bar::UNIT), WorkingValue::number("limit", limit_value, Bar::UNIT)],
                method: "The worst pressure is the source's shut-off plus its tolerance, taken through reducers and past check valves, or the relief pressure of a boiler closed in with this part.".to_string(),
                formula: Some(format!("{} bar > {} bar", number(pressure), number(limit_value))),
                deciding: Some(WorkingValue::number("worst pressure", pressure, Bar::UNIT)),
                formula_id: Some("worst-pressure".to_string()),
                deciding_test: Some("pressure-limit".to_string()),
                assumptions: if worst.is_tolerance_known { Vec::new() } else { vec!["The source's tolerance isn't known, so this is its shut-off alone".to_string()] },
                ..Working::default()
            };
            let summary = render(&rule.wording.explanation, &[("device", device.name().to_string()), ("pressure", number(pressure)), ("limit", number(limit_value)), ("source", source_name.to_string())]);
            output.findings.push(Finding::of_rule(rule, device.placement_id.as_str(), rule_severity, summary, working).on_placement(device.placement_id));
        }
    }
    if scope != "boiler" {
        for hose in &model.hoses {
            let has_unknown_source = state.has_unknown_source[model.nodes[hose.a]] || state.has_unknown_source[model.nodes[hose.b]];
            let Some(worst) = state.worst_at_node[model.nodes[hose.a]].or(state.worst_at_node[model.nodes[hose.b]]) else {
                if has_unknown_source {
                    output.missing_run("a pump or inlet's pressure isn't known", hose.run_id);
                }
                continue;
            };
            let relief = state.relief_at_node[model.nodes[hose.a]].or(state.relief_at_node[model.nodes[hose.b]]);
            let worst = with_relief(worst, relief);
            let Some(facts) = hose.facts() else {
                output.missing_run("a connection has no hose chosen yet", hose.run_id);
                continue;
            };
            // Hotter than its ratings reach is `hose-temperature`'s answer, and it's known, not unknown
            if worst.temperature.is_some_and(|temperature| temperature.is_finite() && top_rating_below(facts, temperature).is_some()) {
                continue;
            }
            let Some(limit) = limit_from(facts, worst.temperature) else {
                output.missing_run("a hose's pressure rating at this temperature isn't stated", hose.run_id);
                continue;
            };
            if worst.pressure > limit + 1e-9 {
                let working = Working {
                    inputs: vec![WorkingValue::number("worst pressure", worst.pressure, Bar::UNIT), WorkingValue::number("limit", limit, Bar::UNIT)],
                    method: "A hose's rating falls with temperature, so the rating at this temperature applies. Lines closed in with a boiler also see its relief pressure.".to_string(),
                    formula: Some(format!("{} bar > {} bar", number(worst.pressure), number(limit))),
                    deciding: Some(WorkingValue::number("worst pressure", worst.pressure, Bar::UNIT)),
                    assumptions: if worst.is_tolerance_known { Vec::new() } else { vec!["The source's tolerance isn't known, so this is its shut-off alone".to_string()] },
                    ..Working::default()
                };
                let source = worst.source.map_or("Heating", |source| model.devices[source].name());
                output.run(hose.run_id, &[("device", hose.material.map_or("the hose", |material| material.name.as_str()).to_string()), ("pressure", number(worst.pressure)), ("limit", number(limit)), ("source", source.to_string())], working);
            } else if !worst.is_tolerance_known || !worst.is_resolved {
                output.missing_run("a pump's shut-off isn't known exactly", hose.run_id);
            } else if has_unknown_source {
                output.missing_run("a pump or inlet's pressure isn't known", hose.run_id);
            } else if state.has_unknown_relief[model.nodes[hose.a]] || state.has_unknown_relief[model.nodes[hose.b]] {
                output.missing_run("the pressure a boiler's relief lets through isn't known", hose.run_id);
            }
        }
    }
}

/// The worst pressure once a boiler's relief is counted
fn with_relief(worst: Worst, relief: Option<f64>) -> Worst {
    return match relief {
        Some(relief) if relief > worst.pressure => Worst { pressure: relief, is_tolerance_known: true, is_resolved: true, source: None, ..worst },
        _ => worst,
    };
}

/// A hose's rating pairs stop below the water that can reach it
fn hose_temperature(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for hose in &model.hoses {
        let at = |port: usize| state.hottest_at_node[model.nodes[port]];
        let temperature = match (at(hose.a), at(hose.b)) {
            (Some(a), Some(b)) => Some(a.max(b)),
            (a, b) => a.or(b),
        };
        let (Some(temperature), Some(facts)) = (temperature.filter(|temperature| temperature.is_finite()), hose.facts()) else {
            if temperature.is_some() {
                output.missing_run("how hot the water here gets, or the hose, isn't known", hose.run_id);
            }
            continue;
        };
        let has_ratings = value_of(facts, "ratings").and_then(FactValue::as_list).is_some_and(|ratings| !ratings.is_empty());
        if !has_ratings {
            output.missing_run("a hose's temperature ratings aren't stated", hose.run_id);
            continue;
        }
        let Some(top) = top_rating_below(facts, temperature) else {
            continue;
        };
        let working = Working {
            inputs: vec![WorkingValue::number("water", temperature, Celsius::UNIT), WorkingValue::number("hottest rating", top, Celsius::UNIT)],
            method: "A hose's rating pairs say up to what temperature it holds. Above the hottest one it has no rating at all.".to_string(),
            deciding: Some(WorkingValue::number("water", temperature, Celsius::UNIT)),
            ..Working::default()
        };
        output.run(hose.run_id, &[("device", hose.material.map_or("the hose", |material| material.name.as_str()).to_string()), ("temperature", number(temperature)), ("limit", number(top))], working);
    }
}

/// Follows the line from a pump's outlet until it branches, the source's first branch. True when a check valve comes first.
fn check_valve_before_first_branch(model: &Model, start: usize) -> bool {
    let mut seen = BTreeSet::from([start]);
    let mut node = start;
    loop {
        let onward: BTreeMap<usize, Option<usize>> = model.edges[node].iter().filter(|edge| !seen.contains(&edge.to)).map(|edge| (edge.to, edge.device)).collect();
        if onward.len() != 1 {
            return false;
        }
        let Some((&next, &device)) = onward.iter().next() else {
            return false;
        };
        if device.is_some_and(|device| model.devices[device].is_check_valve()) {
            return true;
        }
        seen.insert(next);
        node = next;
    }
}

/// A valve a device's maker asks for or forbids between a pump and that device
fn valve_requirement(rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let flag = text_param(rule, "flag").unwrap_or("");
    let pump_type = text_param(rule, "pumpType").unwrap_or("submersible");
    let is_forbid = text_param(rule, "mode") == Some("forbid");
    let is_before_first_branch = matches!(rule.params.get("beforeFirstBranch"), Some(FactValue::Flag(true)));
    for device in model.devices.iter().filter(|device| device.kind == Kind::Boiler) {
        let Some(inlet) = device.inlet(model).or_else(|| device.ports.first().copied()) else {
            continue;
        };
        // A boiler whose data says nothing about valves can't be taken to need none
        if ["requiresCheckValveWithSubmersible", "forbidsCheckValveWithSubmersible", "recommendsCheckValveWithPressurePump"].iter().all(|name| device.flag(name).is_none()) {
            // Where what's fitted already agrees with the rule, the maker's word can't change this
            let asks = |pump: &Device| {
                let Some(port) = pump.outlet(model) else {
                    return false;
                };
                let start = model.nodes[port];
                if !reach(model, start, |_| false).0.contains(&model.nodes[inlet]) {
                    return false;
                }
                let has_valve = pump.flag("hasBuiltInCheckValve") == Some(true) || if is_before_first_branch { check_valve_before_first_branch(model, start) } else { !reach(model, start, |crossed| crossed.is_check_valve()).0.contains(&model.nodes[inlet]) };
                return has_valve == is_forbid;
            };
            if model.devices.iter().filter(|candidate| candidate.kind == Kind::Pump && candidate.text("pumpType") == Some(pump_type)).any(asks) {
                output.missing_placement("a boiler's word on a one-way valve isn't stated", device.placement_id);
            }
            continue;
        }
        if device.flag(flag) == Some(false) {
            continue;
        }
        // Asked for and forbidden can't both hold, so a word on one settles the other
        let settled_by = if is_forbid { ["requiresCheckValveWithSubmersible", "recommendsCheckValveWithPressurePump"].iter().any(|name| device.flag(name) == Some(true)) } else { flag == "requiresCheckValveWithSubmersible" && device.flag("forbidsCheckValveWithSubmersible") == Some(true) };
        if device.flag(flag).is_none() && settled_by {
            continue;
        }
        let is_flag_unknown = device.flag(flag).is_none();
        for pump in model.devices.iter().filter(|candidate| candidate.kind == Kind::Pump) {
            let Some(pump_type_here) = pump.text("pumpType") else {
                output.missing_placement("a pump's type isn't known", pump.placement_id);
                continue;
            };
            if pump_type_here != pump_type {
                continue;
            }
            let Some(start) = pump.outlet(model) else {
                output.missing_placement("a pump's flow direction isn't marked", pump.placement_id);
                continue;
            };
            let (open_way, _) = reach(model, model.nodes[start], |crossed| crossed.is_check_valve());
            let (any_way, _) = reach(model, model.nodes[start], |_| false);
            if !any_way.contains(&model.nodes[inlet]) {
                continue;
            }
            let has_built_in = pump.flag("hasBuiltInCheckValve") == Some(true);
            let has_valve_in_place = if is_before_first_branch { check_valve_before_first_branch(model, model.nodes[start]) } else { !open_way.contains(&model.nodes[inlet]) };
            let is_wrong = if is_forbid { !open_way.contains(&model.nodes[inlet]) && !has_built_in } else { !has_built_in && !has_valve_in_place };
            // A valve that doesn't say what it is might be the one that's forbidden
            if is_forbid && !is_wrong && !has_built_in && !reach(model, model.nodes[start], |crossed| crossed.is_check_valve() || crossed.is_unknown_valve()).0.contains(&model.nodes[inlet]) {
                output.missing_placement("a valve on the way doesn't say what kind it is", device.placement_id);
                continue;
            }
            if is_wrong && is_flag_unknown {
                output.missing_placement("a boiler's word on a one-way valve isn't stated", device.placement_id);
                continue;
            }
            if is_wrong {
                let (past_unknown, _) = reach(model, model.nodes[start], |crossed| crossed.is_check_valve() || crossed.is_unknown_valve());
                if !is_forbid && open_way.contains(&model.nodes[inlet]) && !past_unknown.contains(&model.nodes[inlet]) {
                    output.missing_placement("a valve on the way doesn't say what kind it is", device.placement_id);
                    continue;
                }
                let working = Working {
                    inputs: vec![WorkingValue::text("device", device.name()), WorkingValue::text("pump", pump.name()), WorkingValue::text("pump type", pump_type_here)],
                    method: if is_before_first_branch { "Following the line from the pump, a check valve has to come before its first branch.".to_string() } else { "Following the water from the pump to this device, looking for a check valve on the way.".to_string() },
                    ..Working::default()
                };
                output.device(device, &format!(":{}", pump.placement_id), &[("device", device.name().to_string()), ("pump", pump.name().to_string())], working);
            }
        }
    }
}

/// A device of `behaviour` with `flag` has to find a part of `required` next to it in the same segment
fn drain_valve_required(rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let flag = text_param(rule, "flag").unwrap_or("");
    for device in model.devices.iter().filter(|device| device.kind == Kind::Boiler) {
        if device.flag(flag) == Some(false) {
            continue;
        }
        let Some(inlet) = device.inlet(model).or_else(|| device.ports.first().copied()) else {
            continue;
        };
        // Its cold feed isn't drawn yet, so nothing can be said of what's on it
        if !is_connected(model, inlet) {
            continue;
        }
        let (nodes, _) = reach(model, model.nodes[inlet], |crossed| crossed.kind == Kind::Pump || crossed.is_check_valve());
        let on_the_way = devices_on(model, &nodes);
        // A valve that opens onto a drain outlet is a drain valve, whatever else it can do
        let (short_of_valves, _) = reach(model, model.nodes[inlet], |crossed| crossed.kind == Kind::Pump || crossed.kind == Kind::Valve);
        let reaches_drain = |nodes: &BTreeSet<usize>| devices_on(model, nodes).into_iter().any(|index| model.devices[index].kind == Kind::DrainOutlet);
        let has = on_the_way.iter().any(|&index| model.devices[index].is_drain_valve()) || (reaches_drain(&nodes) && !reaches_drain(&short_of_valves));
        // One fitted answers it, whatever the maker asks
        if !has && device.flag(flag).is_none() {
            output.missing_placement("whether a boiler needs a drain valve isn't stated", device.placement_id);
            continue;
        }
        if !has && on_the_way.iter().any(|&index| model.devices[index].is_unknown_valve()) {
            output.missing_placement("a valve on the way doesn't say what kind it is", device.placement_id);
            continue;
        }
        if !has {
            let working = Working {
                inputs: vec![WorkingValue::text("device", device.name())],
                method: "The device's cold feed has no safety or drain valve between it and the first pump or check valve.".to_string(),
                ..Working::default()
            };
            output.device(device, "", &[("device", device.name().to_string())], working);
        }
    }
}

/// A mains inlet: everything downstream of it must cross `valveTypes` before it reaches a boiler or outlet
/// What one answer settles. Everything one sheet answers is one question, and a reason nothing else shares is its own.
fn question_of(reason: &str) -> String {
    let question = if reason.contains("a pump's") || reason.contains("whether a pump") {
        "what a pump's maker asks for isn't stated"
    } else if reason.contains("hose") {
        "what a hose is isn't fully stated"
    } else if reason.contains("boiler") {
        "what a boiler's maker asks for isn't stated"
    } else if reason.contains("pump") && !reason.contains("inlet's pressure") || reason.contains("pre-charge") {
        "what a pump's maker asks for isn't stated"
    } else if reason.contains("port") || reason.contains("push-fit") || reason.contains("drain flows") {
        "how a part's water ports are made and how high they sit isn't stated"
    } else if reason.contains("tank") {
        "what a tank has isn't fully stated"
    } else if reason.contains("pressure") || reason.contains("water source") {
        "what pressure reaches the parts, and what they take, isn't stated"
    } else if reason.contains("valve") || reason.contains("tap") {
        "what a valve or tap is isn't stated"
    } else {
        reason
    };
    return question.to_string();
}

fn is_named_valve_of(device: &Device, kinds: &[&str]) -> bool {
    return device.kind == Kind::Valve && device.text("valveType").is_some_and(|valve| kinds.contains(&valve));
}

fn mains_needs(rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let kinds: Vec<&str> = rule.params.get("valveTypes").and_then(FactValue::as_list).map(|items| items.iter().filter_map(FactValue::as_text).collect()).unwrap_or_default();
    let targets: Vec<&str> = rule.params.get("targets").and_then(FactValue::as_list).map(|items| items.iter().filter_map(FactValue::as_text).collect()).unwrap_or_default();
    let is_target = |kind: Kind| -> bool {
        return match kind {
            Kind::Boiler => targets.contains(&"boiler"),
            Kind::Outlet => targets.contains(&"outlet"),
            _ => false,
        };
    };
    for device in model.devices.iter().filter(|device| device.kind == Kind::MainsInlet) {
        let starts = device.delivery_ports(model);
        // Water from somewhere nobody says isn't taken for the mains, so what it reaches stays open
        if device.flag("isSupplyUnstated") == Some(true) {
            let (reached, _) = reach_from_ports(model, &starts, |crossed| crossed.kind == Kind::Trap || is_named_valve_of(crossed, &kinds));
            if devices_on(model, &reached).into_iter().any(|index| is_target(model.devices[index].kind)) {
                output.missing_placement("what a water source is and what pressure it gives isn't stated", device.placement_id);
            }
            continue;
        }
        let is_named_valve = |crossed: &Device| crossed.kind == Kind::Valve && crossed.text("valveType").is_some_and(|valve| kinds.contains(&valve));
        // A tank open to the air is the break a mains feed needs. One nobody says is open can't be counted on, nor against.
        // Water doesn't come up a drain through its trap
        let (nodes, _) = reach_from_ports(model, &starts, |crossed| crossed.kind == Kind::Trap || is_named_valve(crossed) || crossed.is_unknown_valve() || crossed.is_open_to_air(model) != Some(false));
        let exposed = devices_on(model, &nodes).into_iter().find(|&index| is_target(model.devices[index].kind));
        if let Some(index) = exposed {
            let target = &model.devices[index];
            let working = Working {
                inputs: vec![WorkingValue::text("reaches", target.name()), WorkingValue::text("needed in the path", kinds.join(" or "))],
                method: "Following the water from the inlet reaches this part with none of the named valves on the way.".to_string(),
                ..Working::default()
            };
            output.device(device, "", &[("device", device.name().to_string()), ("target", target.name().to_string())], working);
            continue;
        }
        let (past_unknown, _) = reach_from_ports(model, &starts, |crossed| crossed.kind == Kind::Trap || is_named_valve(crossed) || crossed.is_open_to_air(model) == Some(true));
        if devices_on(model, &past_unknown).into_iter().any(|index| is_target(model.devices[index].kind)) {
            output.missing_placement("whether a tank or valve on the way stops this isn't known", device.placement_id);
        }
    }
}

/// Inlet pressure of a pump: any source feeding it
fn pump_inlet_limit(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Pump) {
        let Some(inlet) = device.inlet(model) else {
            output.missing_placement("a pump's flow direction isn't marked", device.placement_id);
            continue;
        };
        let has_unknown_source = state.has_unknown_source[model.nodes[inlet]];
        let Some(worst) = state.worst_at_node[model.nodes[inlet]] else {
            if has_unknown_source {
                output.missing_placement("the pressure reaching a pump's inlet isn't known", device.placement_id);
            }
            continue;
        };
        let Some(limit) = known::<Bar>(device.facts, "inletMaxPressure") else {
            output.missing_placement("a pump's inlet limit isn't known", device.placement_id);
            continue;
        };
        if worst.pressure <= limit && has_unknown_source {
            output.missing_placement("the pressure reaching a pump's inlet isn't known", device.placement_id);
        }
        if worst.pressure > limit {
            let working = Working {
                inputs: vec![WorkingValue::number("pressure at the inlet", worst.pressure, Bar::UNIT), WorkingValue::number("limit", limit, Bar::UNIT)],
                method: "Pressure from another source reaches this pump's inlet.".to_string(),
                deciding: Some(WorkingValue::number("pressure at the inlet", worst.pressure, Bar::UNIT)),
                ..Working::default()
            };
            output.device(device, "", &[("device", device.name().to_string()), ("pressure", number(worst.pressure)), ("limit", number(limit))], working);
        }
    }
}

/// Hot water reaching a pump's liquid limit
fn pump_liquid_temperature(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Pump) {
        let Some(limit) = known::<Celsius>(device.facts, "maxLiquidTemperature") else {
            output.missing_placement("a pump's liquid temperature limit isn't known", device.placement_id);
            continue;
        };
        let Some(inlet) = device.inlet(model) else {
            continue;
        };
        // Water at the outlet reaches the pump unless its own check valve holds it back
        let outlet = device.outlet(model).filter(|_| device.flag("hasBuiltInCheckValve") != Some(true));
        let hottest = [Some(inlet), outlet].into_iter().flatten().filter_map(|port| state.hottest_at_node[model.nodes[port]]).reduce(f64::max);
        let Some(temperature) = hottest else {
            continue;
        };
        if !temperature.is_finite() {
            output.missing_placement("how hot a boiler gets isn't known", device.placement_id);
            continue;
        }
        if temperature > limit {
            let working = Working {
                inputs: vec![WorkingValue::number("water", temperature, Celsius::UNIT), WorkingValue::number("limit", limit, Celsius::UNIT)],
                method: "Hot water from a boiler can reach this pump.".to_string(),
                deciding: Some(WorkingValue::number("water", temperature, Celsius::UNIT)),
                ..Working::default()
            };
            output.device(device, "", &[("device", device.name().to_string()), ("temperature", number(temperature)), ("limit", number(limit))], working);
        }
    }
}

/// A pump's minimum bore against what's connected, on its inlet and outlet
fn min_bore(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Pump) {
        // With no hose on it yet there's nothing to hold to its figure
        if !model.hoses.iter().any(|hose| device.ports.contains(&hose.a) || device.ports.contains(&hose.b)) {
            continue;
        }
        let Some(minimum) = known::<Millimetres>(device.facts, "minPipeBore") else {
            output.missing_placement("a pump's smallest hose bore isn't stated", device.placement_id);
            continue;
        };
        for hose in model.hoses.iter().filter(|hose| device.ports.contains(&hose.a) || device.ports.contains(&hose.b)) {
            let Some(facts) = hose.facts() else {
                output.missing_run("a connection has no hose chosen yet", hose.run_id);
                continue;
            };
            let Some(bore) = known::<Millimetres>(facts, "bore").or_else(|| known::<Millimetres>(facts, "innerDiameter")) else {
                output.missing_run("a hose's bore isn't stated", hose.run_id);
                continue;
            };
            if bore + 1e-9 < minimum {
                let working = Working {
                    inputs: vec![WorkingValue::number("hose bore", bore, Millimetres::UNIT), WorkingValue::number("pump's minimum", minimum, Millimetres::UNIT)],
                    method: "The hose's inner bore is compared with the size the pump's maker states.".to_string(),
                    deciding: Some(WorkingValue::number("hose bore", bore, Millimetres::UNIT)),
                    ..Working::default()
                };
                output.run(hose.run_id, &[("device", device.name().to_string()), ("bore", number(bore)), ("minimum", number(minimum))], working);
            }
        }
    }
}

/// How high a pump lifts from its tank against its prime height
fn prime_height(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Pump) {
        let Some(inlet) = device.inlet(model) else {
            continue;
        };
        let (nodes, _) = reach(model, model.nodes[inlet], |crossed| crossed.kind == Kind::Pump);
        // With no tank on its inlet there's no lift to compare
        if !devices_on(model, &nodes).into_iter().any(|index| model.devices[index].kind == Kind::Tank) {
            continue;
        }
        let Some(limit) = known::<Metres>(device.facts, "primeHeight") else {
            output.missing_placement("a pump's prime height isn't stated", device.placement_id);
            continue;
        };
        for tank_index in devices_on(model, &nodes) {
            let tank = &model.devices[tank_index];
            if tank.kind != Kind::Tank {
                continue;
            }
            let tank_height = tank.ports.iter().filter_map(|&port| model.ports[port].height()).fold(None, |best: Option<f64>, height| Some(best.map_or(height, |value| value.min(height))));
            let (Some(tank_height), Some(pump_height)) = (tank_height, model.ports[inlet].height()) else {
                output.missing_placement("a port's height isn't known", device.placement_id);
                continue;
            };
            let lift = (pump_height - tank_height) / 1000.0;
            if lift > limit {
                let working = Working {
                    inputs: vec![WorkingValue::number("lift", lift, Metres::UNIT), WorkingValue::number("prime height", limit, Metres::UNIT)],
                    method: "The height from the tank's port up to the pump's inlet.".to_string(),
                    deciding: Some(WorkingValue::number("lift", lift, Metres::UNIT)),
                    ..Working::default()
                };
                output.device(device, &format!(":{}", tank.placement_id), &[("device", device.name().to_string()), ("lift", number(lift)), ("limit", number(limit))], working);
            }
        }
    }
}

/// A pump asking for a strainer before it, or a flexible hose at its ports
fn pump_installation(rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let test = text_param(rule, "test").unwrap_or("strainer");
    for device in model.devices.iter().filter(|device| device.kind == Kind::Pump) {
        match test {
            "strainer" => {
                let requires = device.flag("requiresStrainer");
                if requires == Some(false) {
                    continue;
                }
                let Some(inlet) = device.inlet(model) else {
                    continue;
                };
                // Its inlet isn't drawn yet, so nothing can be said of what's before it
                if !is_connected(model, inlet) {
                    continue;
                }
                // What water reaches this pump through, against the flow. A way from its source with no filter on it isn't filtered,
                // whatever filter sits on another way.
                let is_stop = |candidate: &Device| matches!(candidate.kind, Kind::Tank | Kind::Filter) || std::ptr::eq(candidate, device);
                let (nodes, crossed) = reach_upstream(model, model.nodes[inlet], is_stop);
                let on_the_way: BTreeSet<usize> = crossed.iter().copied().chain(devices_on(model, &nodes)).collect();
                let reaches_source = on_the_way.iter().any(|&index| matches!(model.devices[index].kind, Kind::Tank | Kind::MainsInlet));
                let has = !reaches_source && on_the_way.iter().any(|&index| model.devices[index].kind == Kind::Filter);
                // One fitted answers it, whatever the maker asks. Without one, it depends on the maker.
                if !has && requires.is_none() {
                    output.missing_placement("whether a pump needs a filter before it isn't stated", device.placement_id);
                    continue;
                }
                if !has {
                    let working = Working {
                        inputs: vec![WorkingValue::text("pump", device.name())],
                        method: "Between the tank and this pump's inlet there's no filter.".to_string(),
                        ..Working::default()
                    };
                    output.device(device, "", &[("device", device.name().to_string())], working);
                }
            }
            _ => {
                if !model.hoses.iter().any(|hose| device.ports.contains(&hose.a) || device.ports.contains(&hose.b)) {
                    continue;
                }
                let Some(minimum) = known::<Metres>(device.facts, "minFlexibleHose") else {
                    output.missing_placement("a pump's shortest flexible hose isn't stated", device.placement_id);
                    continue;
                };
                for hose in model.hoses.iter().filter(|hose| device.ports.contains(&hose.a) || device.ports.contains(&hose.b)) {
                    let Some(facts) = hose.facts() else {
                        output.missing_run("a connection has no hose chosen yet", hose.run_id);
                        continue;
                    };
                    // A rigid pipe at the pump has answered this, whatever its length
                    let is_flexible = flag_of(facts, "isFlexible");
                    let is_settled_rigid = is_flexible == Some(false);
                    if !is_settled_rigid && (is_flexible.is_none() || hose.length.is_none()) {
                        output.missing_run("whether a hose is flexible, or its confirmed length, isn't known", hose.run_id);
                        continue;
                    }
                    if is_settled_rigid || hose.length.is_some_and(|length| length < minimum) {
                        let length_input = hose.length.map_or_else(|| WorkingValue::unknown("length"), |length| WorkingValue::number("length", length, Metres::UNIT));
                        let working = Working {
                            inputs: vec![length_input, WorkingValue::number("maker's length", minimum, Metres::UNIT)],
                            method: "The pump's maker asks for flexible hose at its ports.".to_string(),
                            ..Working::default()
                        };
                        output.run(hose.run_id, &[("device", device.name().to_string()), ("minimum", number(minimum))], working);
                    }
                }
            }
        }
    }
}

/// An accumulator's pre-charge should equal its pump's restart pressure. A by-pass pump doesn't need one.
fn accumulator_precharge(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Accumulator) {
        let Some(&port) = device.ports.first() else {
            continue;
        };
        let (nodes, _) = reach(model, model.nodes[port], |_| false);
        for pump_index in devices_on(model, &nodes) {
            let pump = &model.devices[pump_index];
            if pump.kind != Kind::Pump {
                continue;
            }
            let (Some(charge), Some(restart)) = (known::<Bar>(device.facts, "preCharge"), known::<Bar>(pump.facts, "restartPressure")) else {
                output.missing_placement("a pre-charge or a pump's restart pressure isn't known", device.placement_id);
                continue;
            };
            if (charge - restart).abs() > 0.1 {
                let working = Working {
                    inputs: vec![WorkingValue::number("pre-charge", charge, Bar::UNIT), WorkingValue::number("pump restarts at", restart, Bar::UNIT)],
                    method: "The maker sets the pre-charge at the pump's cut-in.".to_string(),
                    deciding: Some(WorkingValue::number("pre-charge", charge, Bar::UNIT)),
                    ..Working::default()
                };
                output.device(device, "", &[("device", device.name().to_string()), ("charge", number(charge)), ("restart", number(restart))], working);
            }
        }
    }
}

/// An accumulator stores what a pump pushes, so it sits past a pump's outlet. One only on what the pump draws from has nothing to
/// hold pressure against.
fn accumulator_side(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let is_past_a_source = |node: usize| state.worst_at_node[node].is_some() || state.has_unknown_source[node];
    for device in model.devices.iter().filter(|device| device.kind == Kind::Accumulator) {
        let Some(&port) = device.ports.first() else {
            continue;
        };
        let nodes: Vec<usize> = device.ports.iter().map(|&port| model.nodes[port]).collect();
        if nodes.iter().copied().any(is_past_a_source) {
            continue;
        }
        let pumps_on_it: Vec<&Device> = devices_on(model, &reach(model, model.nodes[port], |candidate| candidate.is_open_to_air(model) == Some(true)).0).into_iter().map(|index| &model.devices[index]).filter(|candidate| candidate.kind == Kind::Pump).collect();
        // Which way a pump faces decides this, and one that doesn't say can't be taken to face either way
        if pumps_on_it.iter().any(|pump| pump.inlet(model).is_none() || pump.outlet(model).is_none()) {
            output.missing_placement("a pump's flow direction isn't marked", device.placement_id);
            continue;
        }
        let feeds = |pump: &&&Device| pump.inlet(model).is_some_and(|inlet| reach_upstream(model, model.nodes[inlet], |candidate| candidate.kind == Kind::Pump).0.iter().any(|node| nodes.contains(node)));
        let Some(pump) = pumps_on_it.iter().find(|pump| feeds(pump)) else {
            continue;
        };
        let working = Working {
            inputs: vec![WorkingValue::text("accumulator", device.name()), WorkingValue::text("pump", pump.name())],
            method: "Following the water from the pump's outlet doesn't reach this accumulator, and following it back from the pump's inlet does.".to_string(),
            ..Working::default()
        };
        output.device(device, "", &[("device", device.name().to_string()), ("pump", pump.name().to_string())], working);
    }
}

/// A safety drain valve opens to let water out, so it leads outside. Into a tank or a waste line it can't dump when it opens.
fn safety_drain_route(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Valve && device.text("valveType") == Some("safety-drain")) {
        let Some(drain) = device.ports.iter().copied().find(|&port| model.ports[port].text("purpose") == Some("drain")) else {
            output.missing_placement("which port a safety valve drains by isn't marked", device.placement_id);
            continue;
        };
        if !is_connected(model, drain) {
            continue;
        }
        let (nodes, _) = reach(model, model.nodes[drain], |crossed| std::ptr::eq(crossed, device));
        let ends_in = devices_on(model, &nodes).into_iter().map(|index| &model.devices[index]).find(|candidate| !std::ptr::eq(*candidate, device) && matches!(candidate.kind, Kind::Tank | Kind::Boiler | Kind::Pump | Kind::Trap | Kind::Outlet));
        if let Some(end) = ends_in {
            let working = Working {
                inputs: vec![WorkingValue::text("valve", device.name()), WorkingValue::text("it leads to", end.name())],
                method: "Following the water from the valve's drain reaches a part that holds or carries water, and not only a way outside.".to_string(),
                ..Working::default()
            };
            let mut finding = Finding::of_rule(output.rule, device.placement_id.as_str(), output.rule.severity, render(&output.rule.wording.explanation, &[("device", device.name().to_string()), ("end", end.name().to_string())]), working).on_placement(device.placement_id).on_placement(end.placement_id);
            for hose in model.hoses.iter().filter(|hose| nodes.contains(&model.nodes[hose.a]) || nodes.contains(&model.nodes[hose.b])) {
                finding = finding.on_run(hose.run_id);
            }
            output.findings.push(finding);
        }
    }
}

/// Where drinking water is held or used: its port's `medium` says what's in it. On what water only passes through, a valve, a
/// filter, a fitting, a manifold, a pump or an accumulator, it says what the part is made for, so a ball valve made for
/// drinking water carries grey on a waste line.
fn holds_drinking_water(model: &Model, port: &FPort) -> bool {
    let is_labelled = port.medium().is_some_and(|medium| medium.starts_with("potable"));
    return is_labelled && port.device.is_none_or(|device| matches!(model.devices[device].kind, Kind::Tank | Kind::Boiler | Kind::Outlet | Kind::MainsInlet));
}

fn is_other_water(port: &FPort) -> bool {
    return port.medium().is_some_and(|medium| !medium.starts_with("potable"));
}

/// The first place other water sits on the way out from drinking water, with the way there
struct Meeting {
    from: usize,
    other: usize,
    devices: BTreeSet<usize>,
    hoses: BTreeSet<usize>,
}

/// Follows the water out from every place that holds drinking water, nearest first, as far as the first port of other water on
/// each way. One fault is where the two meet, so what lies past it isn't another.
fn meetings(model: &Model, blocks: impl Fn(&Device) -> bool) -> Vec<Meeting> {
    let others_at = |node: usize| -> Vec<usize> { (0..model.ports.len()).filter(|&port| model.nodes[port] == node && is_other_water(&model.ports[port])).collect() };
    // Node to the node it was reached from and the device crossed, and where the walk began
    let mut came_from: BTreeMap<usize, (Option<usize>, Option<usize>, usize)> = BTreeMap::new();
    let mut pending: std::collections::VecDeque<usize> = std::collections::VecDeque::new();
    for (index, _) in model.ports.iter().enumerate().filter(|(_, port)| holds_drinking_water(model, port)) {
        let node = model.nodes[index];
        if !came_from.contains_key(&node) {
            came_from.insert(node, (None, None, index));
            pending.push_back(node);
        }
    }
    let mut found = Vec::new();
    let mut said: BTreeSet<(usize, usize)> = BTreeSet::new();
    while let Some(node) = pending.pop_front() {
        let others = others_at(node);
        if !others.is_empty() {
            let (mut devices, mut hoses) = (BTreeSet::new(), BTreeSet::new());
            let mut at = node;
            while let Some(&(Some(previous), device, _)) = came_from.get(&at) {
                match device {
                    Some(device) => {
                        devices.insert(device);
                    }
                    None => hoses.extend((0..model.hoses.len()).filter(|&hose| {
                        let ends = (model.nodes[model.hoses[hose].a], model.nodes[model.hoses[hose].b]);
                        return ends == (at, previous) || ends == (previous, at);
                    })),
                }
                at = previous;
            }
            let from = came_from[&node].2;
            for other in others {
                if said.insert((from, model.ports[other].device.unwrap_or(other))) {
                    found.push(Meeting { from, other, devices: devices.clone(), hoses: hoses.clone() });
                }
            }
            continue;
        }
        for edge in &model.edges[node] {
            if edge.device.is_some_and(|device| blocks(&model.devices[device])) || came_from.contains_key(&edge.to) {
                continue;
            }
            let start = came_from[&node].2;
            came_from.insert(edge.to, (Some(node), edge.device, start));
            pending.push_back(edge.to);
        }
    }
    return found;
}

/// Potable and non-potable may not join without a safety device. It's said once, where they meet.
fn potable_separation(rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let certain = meetings(model, |candidate| candidate.is_backflow_device() || candidate.is_unknown_valve());
    for meeting in meetings(model, |candidate| candidate.is_backflow_device()) {
        let (port, candidate) = (&model.ports[meeting.from], &model.ports[meeting.other]);
        if !certain.iter().any(|known| known.other == meeting.other) {
            output.missing_placement("a valve between drinking water and another medium doesn't say what kind it is", &port.reference.placement_id);
            continue;
        }
        let medium = candidate.medium().unwrap_or_default();
        let working = Working {
            inputs: vec![WorkingValue::text("drinking water port", port.name), WorkingValue::text("other port", candidate.name), WorkingValue::text("carries", medium)],
            method: "Following the water from where drinking water is held reaches a port of other water, with no safety device on the way.".to_string(),
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("port", port.name.to_string()), ("other", candidate.name.to_string()), ("medium", medium.to_string())]);
        let about = format!("{}.{}~{}.{}", port.reference.placement_id, port.reference.port_id, candidate.reference.placement_id, candidate.reference.port_id);
        let mut finding = Finding::of_rule(rule, &about, rule.severity, summary, working).on_placement(&port.reference.placement_id).on_placement(&candidate.reference.placement_id);
        finding = finding.on_placements(meeting.devices.iter().map(|&device| model.devices[device].placement_id));
        for &hose in &meeting.hoses {
            finding = finding.on_run(model.hoses[hose].run_id);
        }
        output.findings.push(finding);
    }
}

/// Where drinking water can get to: what it's held in and on the way from there, up to the first port of other water
fn drinking_water_nodes(model: &Model) -> BTreeSet<usize> {
    let mut nodes = BTreeSet::new();
    let mut pending: Vec<usize> = model.ports.iter().enumerate().filter(|(_, port)| holds_drinking_water(model, port)).map(|(index, _)| model.nodes[index]).collect();
    while let Some(node) = pending.pop() {
        if !nodes.insert(node) || (0..model.ports.len()).any(|port| model.nodes[port] == node && is_other_water(&model.ports[port])) {
            continue;
        }
        pending.extend(model.edges[node].iter().map(|edge| edge.to));
    }
    return nodes;
}

/// A material fact on hoses in a medium: a certificate named on potable lines, or no clear or garden hose
fn hose_on_potable(rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let test = text_param(rule, "test").unwrap_or("certificate");
    let drinking_water = drinking_water_nodes(model);
    for hose in &model.hoses {
        if !drinking_water.contains(&model.nodes[hose.a]) && !drinking_water.contains(&model.nodes[hose.b]) {
            continue;
        }
        let Some(facts) = hose.facts() else {
            output.missing_run("a connection has no hose chosen yet", hose.run_id);
            continue;
        };
        if test == "certificate" {
            match text_of(facts, "potableCertificate") {
                Some("none") => {
                    let working = Working {
                        inputs: vec![WorkingValue::text("hose", hose.material.map_or("?", |material| material.name.as_str()))],
                        method: "The hose's data names no drinking water certificate.".to_string(),
                        ..Working::default()
                    };
                    output.run(hose.run_id, &[("device", hose.material.map_or("?", |material| material.name.as_str()).to_string())], working);
                }
                Some(_) => {}
                None => output.missing_run("whether a hose has a drinking water certificate isn't stated", hose.run_id),
            }
        } else {
            // A rigid pipe is no garden hose
            let is_garden = flag_of(facts, "isGardenOrClearHose").or((flag_of(facts, "isFlexible") == Some(false)).then_some(false));
            match is_garden {
                Some(true) => {
                    let working = Working {
                        inputs: vec![WorkingValue::text("hose", hose.material.map_or("?", |material| material.name.as_str()))],
                        method: "The hose is marked as clear or garden hose.".to_string(),
                        ..Working::default()
                    };
                    output.run(hose.run_id, &[("device", hose.material.map_or("?", |material| material.name.as_str()).to_string())], working);
                }
                Some(false) => {}
                None => output.missing_run("whether a hose is clear or garden hose isn't stated", hose.run_id),
            }
        }
    }
}

/// A drain as water runs through it: each hose from the end it enters to the end it leaves, with the height it last knew on
/// the way, so a rise reads across a part that states none. Starts at whatever lets grey or black water out, and past a part
/// only goes on the way that part lets water through.
struct DrainFlow {
    /// Hose index to the port water enters it by, the port it leaves by and the last height known before it
    hoses: BTreeMap<usize, (usize, usize, Option<f64>)>,
}

fn is_drain_water(port: &FPort) -> bool {
    return matches!(port.medium(), Some("grey" | "black"));
}

/// A part water leaves by this port on its way down a drain: not back in by a port it's meant to leave by
fn goes_on_through(from: &FPort, to: &FPort) -> bool {
    return !(from.direction() == Some("out") && to.direction() == Some("in"));
}

fn drain_flow(model: &Model) -> DrainFlow {
    let mut flow = DrainFlow { hoses: BTreeMap::new() };
    let mut pending: Vec<(usize, Option<f64>)> = model.ports.iter().enumerate().filter(|(_, port)| is_drain_water(port) && port.direction() == Some("out")).map(|(index, port)| (index, port.height())).collect();
    let mut seen: BTreeSet<usize> = BTreeSet::new();
    while let Some((port, last_height)) = pending.pop() {
        if !seen.insert(port) {
            continue;
        }
        let node = model.nodes[port];
        // Along the hoses and joints on this node
        for (index, hose) in model.hoses.iter().enumerate() {
            let (near, far) = if model.nodes[hose.a] == node { (hose.a, hose.b) } else if model.nodes[hose.b] == node { (hose.b, hose.a) } else { continue };
            if model.ports[far].direction() == Some("out") && model.ports[near].direction() != Some("out") {
                continue;
            }
            flow.hoses.entry(index).or_insert((near, far, last_height));
            let height = model.ports[far].height().or(last_height);
            pending.push((far, height));
        }
        // And through the part on the far side, where water goes on. A tank is where it ends.
        for other in (0..model.ports.len()).filter(|&other| model.nodes[other] == node && other != port) {
            pending.push((other, model.ports[other].height().or(last_height)));
        }
        // Water that arrived by this port goes on through the part, unless this is where it was leaving from
        let device = model.ports[port].device.map(|device| &model.devices[device]).filter(|device| !matches!(device.kind, Kind::Tank | Kind::Pump | Kind::Boiler | Kind::Outlet));
        if let Some(device) = device.filter(|_| model.ports[port].direction() != Some("out")) {
            for &other in device.ports.iter().filter(|&&other| other != port && goes_on_through(&model.ports[port], &model.ports[other])) {
                pending.push((other, model.ports[other].height().or(last_height)));
            }
        }
    }
    return flow;
}

/// Drains fall to the tank. Rising and level answer with the rule's severity, which is why heights have to be known. Which
/// way it runs is what the network says, and where a port states no height the last one known counts.
fn drain_fall(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let flow = drain_flow(model);
    for (index, hose) in model.hoses.iter().enumerate() {
        let (a, b) = (&model.ports[hose.a], &model.ports[hose.b]);
        let is_drain = [a, b].iter().any(|port| is_drain_water(port)) || flow.hoses.contains_key(&index);
        if !is_drain {
            continue;
        }
        let way = flow.hoses.get(&index).copied().or(match (a.direction(), b.direction()) {
            (Some("out"), _) => Some((hose.a, hose.b, None)),
            (_, Some("out")) => Some((hose.b, hose.a, None)),
            _ => None,
        });
        let Some((enters, leaves, last_height)) = way else {
            output.missing_run("which way a drain flows isn't marked", hose.run_id);
            continue;
        };
        let (high, low) = (&model.ports[enters], &model.ports[leaves]);
        let Some(to) = low.height() else {
            output.missing_run("a port's height isn't known", hose.run_id);
            continue;
        };
        let Some(from) = high.height().or(last_height) else {
            output.missing_run("a port's height isn't known", hose.run_id);
            continue;
        };
        let fall = from - to;
        if fall <= 0.0 {
            let working = Working {
                inputs: vec![WorkingValue::number("start height", from, Millimetres::UNIT), WorkingValue::number("end height", to, Millimetres::UNIT)],
                method: "The drain's start has to be above its end for it to empty by gravity.".to_string(),
                formula: Some(format!("{} mm − {} mm = {} mm", number(from), number(to), number(fall))),
                deciding: Some(WorkingValue::number("fall", fall, Millimetres::UNIT)),
                ..Working::default()
            };
            output.run(hose.run_id, &[("fall", number(fall))], working);
        } else if high.height().is_none() {
            // It falls from the last height known, and what's between isn't known to
            output.missing_run("a port's height isn't known", hose.run_id);
        }
    }
}

fn grey_inlet_height(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Tank && device.text("contents") == Some("grey")) {
        let inlet = device.ports.iter().copied().find(|&port| model.ports[port].text("purpose") == Some("inlet"));
        let (Some(inlet), Some(full)) = (inlet, known::<Millimetres>(device.facts, "fullLevelHeight")) else {
            output.missing_placement("a tank's inlet or full level isn't known", device.placement_id);
            continue;
        };
        let Some(height) = model.ports[inlet].height() else {
            output.missing_placement("a port's height isn't known", device.placement_id);
            continue;
        };
        if height < full {
            let working = Working {
                inputs: vec![WorkingValue::number("inlet height", height, Millimetres::UNIT), WorkingValue::number("full level", full, Millimetres::UNIT)],
                method: "An inlet below the full level backs up into the drain.".to_string(),
                deciding: Some(WorkingValue::number("inlet height", height, Millimetres::UNIT)),
                ..Working::default()
            };
            output.device(device, "", &[("device", device.name().to_string()), ("height", number(height)), ("full", number(full))], working);
        }
    }
}

fn tank_vent(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Tank) {
        let has_port = device.ports.iter().any(|&port| model.ports[port].text("purpose") == Some("vent"));
        match device.flag("hasVent") {
            Some(false) if !has_port => {
                let working = Working {
                    inputs: vec![WorkingValue::text("tank", device.name())],
                    method: "The tank's data says it has no vent, and it has no vent port.".to_string(),
                    ..Working::default()
                };
                output.device(device, "", &[("device", device.name().to_string())], working);
            }
            None if !has_port => output.missing_placement("whether a tank has a vent isn't known", device.placement_id),
            _ => {}
        }
    }
}

/// Each water-holding section should reach a drain at or below its lowest point. A section is what water can reach from a
/// boiler or a tap, so a tap's hot and cold are two, and it's one-way past a check valve or a pump.
fn low_point_drain(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let holds_water = |kind: Kind| matches!(kind, Kind::Boiler | Kind::Outlet | Kind::Tank);
    let mut sections: BTreeSet<BTreeSet<usize>> = BTreeSet::new();
    // A grey tank's outlet has its own rule
    for device in model.devices.iter().filter(|device| holds_water(device.kind) && !(device.kind == Kind::Tank && device.text("contents") != Some("fresh"))) {
        for &port in &device.ports {
            sections.insert(reach(model, model.nodes[port], |_| false).0);
        }
    }
    let mut undrained: Vec<(BTreeSet<usize>, f64)> = Vec::new();
    for nodes in &sections {
        // A section nothing is connected to yet is just a part
        if !(0..model.ports.len()).any(|port| nodes.contains(&model.nodes[port]) && is_connected(model, port)) {
            continue;
        }
        let on_it: Vec<usize> = devices_on(model, nodes).into_iter().filter(|&index| holds_water(model.devices[index].kind)).collect();
        let ports_here: Vec<&FPort> = model.ports.iter().enumerate().filter(|(index, _)| nodes.contains(&model.nodes[*index])).map(|(_, port)| port).collect();
        if ports_here.iter().any(|port| port.height().is_none()) {
            // With no drain on the section at all, there's none at its lowest point, wherever that is. It's said at `info` while
            // heights aren't stated, as a system being drawn often has none yet, and stating them gives the rule's own answer.
            let has_any_drain = devices_on(model, nodes).into_iter().any(|index| model.devices[index].is_drain_valve()) || model.ports.iter().enumerate().any(|(index, port)| nodes.contains(&model.nodes[index]) && port.text("purpose") == Some("drain"));
            if !has_any_drain {
                undrained.push((nodes.clone(), f64::NAN));
                continue;
            }
            for index in on_it {
                output.missing_placement("a port's height isn't known", model.devices[index].placement_id);
            }
            continue;
        }
        let lowest = ports_here.iter().filter_map(|port| port.height()).fold(f64::INFINITY, f64::min);
        let by_valve = devices_on(model, nodes).into_iter().filter(|&index| model.devices[index].is_drain_valve()).any(|index| model.devices[index].ports.iter().filter_map(|&candidate| model.ports[candidate].height()).any(|height| height <= lowest + 1.0));
        // A tank's own drain, capped until it's opened, at the lowest point
        let by_tank_port = model.ports.iter().enumerate().any(|(index, port)| nodes.contains(&model.nodes[index]) && port.text("purpose") == Some("drain") && port.height().is_some_and(|height| height <= lowest + 1.0) && !is_connected(model, index));
        if !by_valve && !by_tank_port {
            undrained.push((nodes.clone(), lowest));
        }
    }
    for (nodes, lowest) in &undrained {
        // What's reached from further along is part of the larger section that says this already
        if undrained.iter().any(|(other, other_lowest)| nodes != other && nodes.is_subset(other) && (lowest >= other_lowest || lowest.is_nan() || other_lowest.is_nan())) {
            continue;
        }
        let on_it: Vec<&Device> = devices_on(model, nodes).into_iter().map(|index| &model.devices[index]).filter(|device| holds_water(device.kind)).collect();
        let Some(named) = on_it.iter().find(|device| device.kind == Kind::Boiler).or(on_it.first()) else {
            continue;
        };
        let lowest = *lowest;
        let is_any_height = lowest.is_nan();
        let working = Working {
            inputs: vec![if is_any_height { WorkingValue::unknown("lowest point") } else { WorkingValue::number("lowest point", lowest, Millimetres::UNIT) }],
            method: if is_any_height { "This section has no drain valve anywhere, so it has none at its lowest point, whatever the heights are.".to_string() } else { "No drain valve sits at the lowest point of this section, so water can stay in it and freeze.".to_string() },
            deciding: (!is_any_height).then(|| WorkingValue::number("lowest point", lowest, Millimetres::UNIT)),
            ..Working::default()
        };
        // The lowest node keeps a tap's hot and cold apart in one key
        let about = nodes.iter().next().map_or(String::new(), |node| format!(":{node}"));
        let wording = output.rule.params.get("anyHeightExplanation").and_then(FactValue::as_text).filter(|_| is_any_height).unwrap_or(&output.rule.wording.explanation);
        let summary = render(wording, &[("device", named.name().to_string()), ("lowest", number(lowest))]);
        let finding = Finding::of_rule(output.rule, &format!("{}{about}", named.placement_id), if is_any_height { Severity::Info } else { output.rule.severity }, summary, working).on_placements(on_it.iter().map(|device| device.placement_id));
        output.findings.push(finding);
    }
}

/// Litres a note states, with the unit right after the figure. A figure with a sign before it, or one of several, is a limit or a
/// choice, and a rate in litres per minute isn't a volume.
fn litres_in_note(text: &str) -> Vec<f64> {
    let characters: Vec<char> = text.chars().collect();
    let mut figures = Vec::new();
    let mut at = 0;
    while at < characters.len() {
        if !characters[at].is_ascii_digit() || (at > 0 && (characters[at - 1].is_alphanumeric() || characters[at - 1] == '.' || characters[at - 1] == ',')) {
            at += 1;
            continue;
        }
        let start = at;
        while at < characters.len() && (characters[at].is_ascii_digit() || ((characters[at] == '.' || characters[at] == ',') && characters.get(at + 1).is_some_and(char::is_ascii_digit))) {
            at += 1;
        }
        let digits: String = characters[start..at].iter().map(|character| if *character == ',' { '.' } else { *character }).collect();
        let before = characters[..start].iter().rev().find(|character| !character.is_whitespace()).copied();
        let rest: String = characters[at..].iter().skip_while(|character| **character == ' ').take(12).collect();
        let word: String = rest.chars().take_while(|character| character.is_alphabetic()).collect();
        let is_limit_or_choice = matches!(before, Some('<' | '>' | '≤' | '≥' | '~' | '±' | '/' | '-' | '–')) || rest.starts_with(['/', '-', '–']);
        let is_rate = rest[word.len()..].starts_with('/');
        if matches!(word.as_str(), "L" | "l" | "Liter" | "liter" | "Litre" | "litre" | "Litres" | "litres" | "Liters" | "liters") && !is_limit_or_choice && !is_rate {
            figures.extend(digits.parse::<f64>().ok());
        }
    }
    return figures;
}

/// Litres in a note against what the tanks and boilers on the drawing hold. It only asks, and only with every one's capacity known.
fn note_capacity(rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let holding: Vec<&Device> = model.devices.iter().filter(|device| matches!(device.kind, Kind::Tank | Kind::Boiler)).collect();
    let capacities: Vec<f64> = holding.iter().filter_map(|device| known::<Litres>(device.facts, "capacity")).collect();
    if capacities.is_empty() || capacities.len() != holding.len() {
        return;
    }
    let notes = output.notes;
    for (id, note) in notes {
        let differing: Vec<String> = litres_in_note(&note.text).into_iter().filter(|litres| !capacities.iter().any(|capacity| (capacity - litres).abs() <= capacity * 0.05)).map(|litres| format!("{} L", number(litres))).collect();
        if differing.is_empty() {
            continue;
        }
        let figures = differing.join(", ");
        let working = Working {
            inputs: vec![WorkingValue::text("note", note.text.as_str()), WorkingValue::text("figures nothing on the drawing has", figures.as_str())],
            method: "Litres in a note are compared with what the tanks and boilers on the drawing hold. The note's words aren't read, so this is a question and not a fault.".to_string(),
            ..Working::default()
        };
        let summary = render(&rule.wording.explanation, &[("figures", figures), ("note", note.text.clone())]);
        output.findings.push(Finding::of_rule(rule, id.as_str(), rule.severity, summary, working));
    }
}

/// Heated water with every way out closed has nowhere to expand. It can leave through anything open or forward through a
/// check valve, and back through a pump only when that pump holds no check valve of its own.
fn heated_volume_relief(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let holds_back = |pump: &Device| pump.flag("hasBuiltInCheckValve");
    for device in model.devices.iter().filter(|device| device.kind == Kind::Boiler) {
        // Nothing connected to it yet says nothing about ways out
        if !device.ports.iter().any(|&port| is_connected(model, port)) {
            continue;
        }
        // A stated relief pressure says it has one
        let has_own_relief = device.flag("hasRelief").or(known::<Bar>(device.facts, "reliefPressure").map(|_| true));
        if has_own_relief == Some(true) {
            continue;
        }
        let mut seen = BTreeSet::new();
        let mut pending: Vec<usize> = device.ports.iter().map(|&port| model.nodes[port]).collect();
        let mut is_way_unknown = false;
        while let Some(node) = pending.pop() {
            if !seen.insert(node) {
                continue;
            }
            // A shut-off can be closed like a tap, so it's no way out. A valve that doesn't say what kind it is might be one.
            for edge in &model.edges[node] {
                let crossed = edge.device.map(|index| &model.devices[index]);
                if crossed.is_some_and(Device::is_unknown_valve) {
                    is_way_unknown = true;
                    continue;
                }
                if !crossed.is_some_and(|device| device.kind == Kind::Pump || device.text("valveType") == Some("shutoff")) {
                    pending.push(edge.to);
                }
            }
            for pump in model.devices.iter().filter(|candidate| candidate.kind == Kind::Pump && candidate.outlet(model).is_some_and(|port| model.nodes[port] == node)) {
                match holds_back(pump) {
                    Some(true) => {}
                    Some(false) => pending.extend(pump.inlet(model).map(|port| model.nodes[port])),
                    None => is_way_unknown = true,
                }
            }
        }
        let reached = devices_on(model, &seen);
        let has_way_out = reached.into_iter().any(|index| {
            let candidate = &model.devices[index];
            return matches!(candidate.kind, Kind::Tank | Kind::Accumulator | Kind::MainsInlet | Kind::DrainOutlet) || candidate.is_drain_valve() || candidate.text("valveType") == Some("relief");
        });
        if has_way_out {
            continue;
        }
        if is_way_unknown {
            output.missing_placement("whether a pump or valve holds water back isn't known", device.placement_id);
            continue;
        }
        if has_own_relief.is_none() {
            output.missing_placement("whether this boiler has its own relief isn't known", device.placement_id);
            continue;
        }
        let working = Working {
            inputs: vec![WorkingValue::text("device", device.name())],
            method: "With the taps closed, following the water from this device every way out ends at a check valve or a closed tap, with no relief or safety valve.".to_string(),
            ..Working::default()
        };
        output.device(device, "", &[("device", device.name().to_string())], working);
    }
}

/// A boiler asking for taps with an electrical switch
fn switched_taps(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Boiler) {
        if device.flag("requiresSwitchedTaps") == Some(false) {
            continue;
        }
        let (nodes, _) = reach_from_ports(model, &device.ports, |candidate| candidate.kind == Kind::Pump);
        // With no tap on it there's nothing to ask
        if device.flag("requiresSwitchedTaps").is_none() {
            // Taps that all say they have one have answered it, whatever the boiler's maker asks
            if devices_on(model, &nodes).into_iter().any(|index| model.devices[index].kind == Kind::Outlet && model.devices[index].flag("hasSwitch") != Some(true)) {
                output.missing_placement("whether a boiler needs switched taps isn't stated", device.placement_id);
            }
            continue;
        }
        for index in devices_on(model, &nodes) {
            let tap = &model.devices[index];
            if tap.kind != Kind::Outlet {
                continue;
            }
            match tap.flag("hasSwitch") {
                Some(false) => {
                    let working = Working {
                        inputs: vec![WorkingValue::text("tap", tap.name()), WorkingValue::text("device", device.name())],
                        method: "This boiler's maker asks for taps with an electrical switch.".to_string(),
                        ..Working::default()
                    };
                    output.device(tap, "", &[("device", tap.name().to_string()), ("boiler", device.name().to_string())], working);
                }
                Some(true) => {}
                None => output.missing_placement("whether a tap has a switch isn't known", tap.placement_id),
            }
        }
    }
}

/// A one-way valve lets water through from its in port to its out port, so the feed has to reach the in port
fn flow_direction(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let is_one_way = |device: &&Device| device.kind == Kind::Valve && matches!(device.text("valveType"), Some("check" | "backflow-preventer" | "reducer" | "pipe-interrupter"));
    for device in model.devices.iter().filter(is_one_way) {
        let port_facing = |direction: &str| device.ports.iter().copied().find(|&port| model.ports[port].direction() == Some(direction));
        let (Some(inlet), Some(outlet)) = (port_facing("in"), port_facing("out")) else {
            continue;
        };
        let side = |port: usize| reach(model, model.nodes[port], |crossed| std::ptr::eq(crossed, device) || crossed.kind == Kind::Pump).0;
        let (in_side, out_side) = (side(inlet), side(outlet));
        let is_fed = |nodes: &BTreeSet<usize>| model.devices.iter().filter(|candidate| matches!(candidate.kind, Kind::Pump | Kind::MainsInlet)).any(|source| source.delivery_ports(model).iter().any(|&port| nodes.contains(&model.nodes[port])));
        let draws = |nodes: &BTreeSet<usize>| model.devices.iter().filter(|candidate| candidate.kind == Kind::Pump).any(|pump| pump.ports.iter().any(|&port| model.ports[port].direction() == Some("in") && nodes.contains(&model.nodes[port])));
        let is_fed_at_outlet = is_fed(&out_side) && !is_fed(&in_side);
        let draws_at_inlet = !is_fed(&in_side) && !is_fed(&out_side) && draws(&in_side) && !draws(&out_side);
        if is_fed_at_outlet || draws_at_inlet {
            let working = Working {
                inputs: vec![WorkingValue::text("valve", device.name()), WorkingValue::text("its out port faces", if is_fed_at_outlet { "what feeds it" } else { "the tank" })],
                method: "Following the water from what drives it reaches this valve's out port first, and a one-way valve only lets water through from in to out.".to_string(),
                ..Working::default()
            };
            output.device(device, "", &[("device", device.name().to_string())], working);
        }
    }
}

/// A tee or manifold port with nothing on it, on drinking water
fn dead_end(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    let mut connected: BTreeSet<usize> = BTreeSet::new();
    for hose in &model.hoses {
        connected.insert(model.nodes[hose.a]);
        connected.insert(model.nodes[hose.b]);
    }
    let mut node_ports: BTreeMap<usize, u32> = BTreeMap::new();
    for &node in &model.nodes {
        *node_ports.entry(node).or_insert(0) += 1;
    }
    // A valve that doesn't say what it is might be a shut-off with nothing after it
    for device in model.devices.iter().filter(|device| device.is_unknown_valve()) {
        let is_potable = device.ports.iter().any(|&port| model.ports[port].medium().is_some_and(|medium| medium.starts_with("potable")));
        let is_fed = device.ports.iter().any(|&port| connected.contains(&model.nodes[port]) && (state.worst_at_node[model.nodes[port]].is_some() || state.has_unknown_source[model.nodes[port]]));
        if is_potable && is_fed && device.ports.iter().any(|&port| !connected.contains(&model.nodes[port]) && node_ports.get(&model.nodes[port]).copied().unwrap_or(0) <= 1) {
            output.missing_placement("a valve on the way doesn't say what kind it is", device.placement_id);
        }
    }
    // A branch under pressure that ends at a shut-off with nothing after it is capped too, only further along
    for device in model.devices.iter().filter(|device| device.kind == Kind::Valve && device.text("valveType") == Some("shutoff")) {
        let is_potable = device.ports.iter().any(|&port| model.ports[port].medium().is_some_and(|medium| medium.starts_with("potable")));
        let is_fed = device.ports.iter().any(|&port| connected.contains(&model.nodes[port]) && (state.worst_at_node[model.nodes[port]].is_some() || state.has_unknown_source[model.nodes[port]]));
        if !is_potable || !is_fed {
            continue;
        }
        for &port in &device.ports {
            let node = model.nodes[port];
            if !connected.contains(&node) && node_ports.get(&node).copied().unwrap_or(0) <= 1 {
                let working = Working {
                    inputs: vec![WorkingValue::text("port", model.ports[port].name)],
                    method: "A branch on drinking water ends at this valve with nothing after it, so water stands in it. No numeric limit applies: the building values don't transfer.".to_string(),
                    ..Working::default()
                };
                output.device(device, &format!(":{}", model.ports[port].reference.port_id), &[("device", device.name().to_string()), ("port", model.ports[port].name.to_string())], working);
            }
        }
    }
    for device in model.devices.iter().filter(|device| matches!(device.kind, Kind::Manifold | Kind::Fitting)) {
        let is_potable = device.ports.iter().any(|&port| model.ports[port].medium().is_some_and(|medium| medium.starts_with("potable")));
        let is_used = device.ports.iter().any(|&port| connected.contains(&model.nodes[port]));
        if !is_potable || !is_used {
            continue;
        }
        for &port in &device.ports {
            let node = model.nodes[port];
            // A manifold sold with outlets to spare has one in use and others only not connected yet. A tee's third way is a branch.
            let is_spare_outlet = device.kind == Kind::Manifold && model.ports[port].direction() == Some("out") && device.ports.iter().any(|&other| model.ports[other].direction() == Some("out") && connected.contains(&model.nodes[other]));
            // A cap keeps the water in, and it still stands there
            if !is_spare_outlet && !connected.contains(&node) && node_ports.get(&node).copied().unwrap_or(0) <= 1 {
                let working = Working {
                    inputs: vec![WorkingValue::text("port", model.ports[port].name)],
                    method: "A port on drinking water has nothing connected, so water stands in it. No numeric limit applies: the building values don't transfer.".to_string(),
                    ..Working::default()
                };
                output.device(device, &format!(":{}", model.ports[port].reference.port_id), &[("device", device.name().to_string()), ("port", model.ports[port].name.to_string())], working);
            }
        }
    }
}

/// Each grey tank has a closable outlet
fn grey_outlet(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for device in model.devices.iter().filter(|device| device.kind == Kind::Tank && device.text("contents") == Some("grey")) {
        // A port water leaves by is the outlet, whether it's called a drain or not
        let is_way_out = |port: &usize| model.ports[*port].direction() == Some("out") && !matches!(model.ports[*port].text("purpose"), Some("vent" | "capped"));
        let stated_drain = device.ports.iter().copied().find(|&port| model.ports[port].text("purpose") == Some("drain"));
        let Some(outlet) = stated_drain.or_else(|| device.ports.iter().copied().find(is_way_out)) else {
            output.missing_placement("a grey tank's outlet isn't known", device.placement_id);
            continue;
        };
        if !device.ports.iter().any(|&port| is_connected(model, port)) {
            continue;
        }
        let (nodes, _) = reach(model, model.nodes[outlet], |candidate| candidate.kind == Kind::Tank);
        let has_valve = devices_on(model, &nodes).into_iter().any(|index| model.devices[index].kind == Kind::Valve);
        if !has_valve {
            let working = Working {
                inputs: vec![WorkingValue::text("tank", device.name())],
                method: "No valve on this tank's outlet.".to_string(),
                ..Working::default()
            };
            output.device(device, "", &[("device", device.name().to_string())], working);
        }
    }
}

/// Where a drain line starts: what lets grey or black water out with nothing of the same kind running into it. A tap's spout
/// into a sink is a feed, so the sink is the fixture. A dump point takes water in and lets none out, so no trap is asked of it.
fn starts_a_drain(model: &Model, index: usize) -> bool {
    let device = &model.devices[index];
    if !matches!(device.kind, Kind::DrainOutlet | Kind::Fitting | Kind::Outlet) {
        return false;
    }
    let lets_out: Vec<usize> = device.ports.iter().copied().filter(|&port| is_drain_water(&model.ports[port]) && model.ports[port].direction() == Some("out") && is_connected(model, port)).collect();
    if lets_out.is_empty() {
        return false;
    }
    let is_fixture_on = |port: usize, kinds: &[Kind]| model.hoses.iter().filter_map(|hose| if model.nodes[hose.a] == model.nodes[port] { Some(hose.b) } else if model.nodes[hose.b] == model.nodes[port] { Some(hose.a) } else { None }).chain((0..model.ports.len()).filter(|&other| other != port && model.nodes[other] == model.nodes[port])).any(|other| model.ports[other].device.is_some_and(|there| there != index && kinds.contains(&model.devices[there].kind)));
    return match device.kind {
        // A spout runs into what's under it, which is then the fixture
        Kind::Outlet => !lets_out.iter().any(|&port| is_fixture_on(port, &[Kind::Fitting, Kind::DrainOutlet])),
        // A tray fed by another fixture isn't where this drain starts
        _ => !device.ports.iter().any(|&port| model.ports[port].direction() == Some("in") && is_drain_water(&model.ports[port]) && is_fixture_on(port, &[Kind::Fitting, Kind::DrainOutlet])),
    };
}

/// What water from these ports reaches on its way down, and whether it reached a tank without passing a trap the right way
/// round. A trap on another fixture's branch, past the tank or fitted against the flow is no trap on this way.
fn reaches_tank_without_trap(model: &Model, starts: &[usize]) -> (bool, bool) {
    let mut reaches = false;
    let mut passed_backwards = false;
    let mut seen: BTreeSet<usize> = BTreeSet::new();
    let mut pending: Vec<usize> = starts.to_vec();
    while let Some(port) = pending.pop() {
        if !seen.insert(port) {
            continue;
        }
        let node = model.nodes[port];
        let across: Vec<usize> = model.hoses.iter().filter_map(|hose| if model.nodes[hose.a] == node { Some(hose.b) } else if model.nodes[hose.b] == node { Some(hose.a) } else { None }).chain((0..model.ports.len()).filter(|&other| other != port && model.nodes[other] == node)).collect();
        for arrived in across {
            let Some(device) = model.ports[arrived].device.map(|device| &model.devices[device]) else {
                continue;
            };
            // Water comes out of this one, and doesn't go in by it
            if model.ports[arrived].direction() == Some("out") && device.kind != Kind::Trap {
                continue;
            }
            match device.kind {
                Kind::Tank => reaches = true,
                Kind::Trap if model.ports[arrived].direction() != Some("out") => {}
                Kind::Trap => {
                    passed_backwards = true;
                    pending.extend(device.ports.iter().copied().filter(|&other| other != arrived));
                }
                Kind::Pump | Kind::Boiler | Kind::Outlet | Kind::DrainOutlet => {}
                _ => pending.extend(device.ports.iter().copied().filter(|&other| other != arrived && goes_on_through(&model.ports[arrived], &model.ports[other]))),
            }
        }
    }
    return (reaches, passed_backwards);
}

/// A fixture draining to a tank passes a trap on the way
fn fixture_trap(_rule: &Rule, state: &State, output: &mut Output) {
    let model = &state.model;
    for (_, device) in model.devices.iter().enumerate().filter(|(index, _)| starts_a_drain(model, *index)) {
        let lets_out: Vec<usize> = device.ports.iter().copied().filter(|&port| is_drain_water(&model.ports[port]) && model.ports[port].direction() == Some("out") && is_connected(model, port)).collect();
        let (reaches_tank, passed_backwards) = reaches_tank_without_trap(model, &lets_out);
        if reaches_tank {
            let working = Working {
                inputs: vec![WorkingValue::text("fixture", device.name())],
                method: if passed_backwards { "Following the water from this fixture to the tank passes a trap fitted against the flow, and no other.".to_string() } else { "Following the water from this fixture to the tank passes no trap.".to_string() },
                ..Working::default()
            };
            output.device(device, "", &[("device", device.name().to_string())], working);
        }
    }
}

/// The mass of a full tank, to think about the axle load
fn tank_mass(_rule: &Rule, state: &State, output: &mut Output) {
    for device in state.model.devices.iter().filter(|device| device.kind == Kind::Tank) {
        let Some(litres) = known::<Litres>(device.facts, "capacity") else {
            output.missing_placement("a tank's capacity isn't known", device.placement_id);
            continue;
        };
        let working = Working {
            inputs: vec![WorkingValue::number("capacity", litres, Litres::UNIT)],
            method: "A litre of water is about a kilogram.".to_string(),
            deciding: Some(WorkingValue::number("water when full", litres, Kilograms::UNIT)),
            ..Working::default()
        };
        output.device(device, "", &[("device", device.name().to_string()), ("mass", number(litres))], working);
    }
}

/// A valve the mains ask for, or a trap, put into the connection that leaves the part. Where no part in the packs is one, or
/// more than one way leaves it, the finding says what to do in words.
pub fn attach_remedies(cx: &AnalysisContext, findings: &mut [Finding]) {
    use crate::analysis::remedies::{behaviour_named, candidates, fits_between, insert_fix, run_leaving, set_fixes, text_list};
    let rules: BTreeMap<&crate::ids::RuleId, &Rule> = cx.catalog.rules().filter(|rule| matches!(rule.check_type.as_str(), "mains-needs" | "fixture-trap")).map(|rule| (&rule.id, rule)).collect();
    for finding in findings.iter_mut().filter(|finding| finding.severity != Severity::NotVerified && finding.fix.is_none()) {
        let Some(&rule) = rules.get(&finding.rule_id) else {
            continue;
        };
        let valve_types = text_list(rule, "valveTypes");
        let wants = |definition: &crate::part::PartDefinition| -> bool {
            return match rule.check_type.as_str() {
                "mains-needs" => behaviour_named(definition, &["valve"]).is_some_and(|valve| text_of(&valve.facts, "valveType").is_some_and(|kind| valve_types.contains(&kind))),
                "fixture-trap" => behaviour_named(definition, &["trap"]).is_some(),
                _ => false,
            };
        };
        if !matches!(rule.check_type.as_str(), "mains-needs" | "fixture-trap") {
            continue;
        }
        let Some((run_id, is_a_to_b)) = finding.placement_ids.first().and_then(|placement| run_leaving(cx, placement, |port| text_of(&port.facts, "flowDirection") != Some("in") && port.kind.as_str() == "water")) else {
            continue;
        };
        let parts = candidates(cx, |definition| wants(definition) && fits_between(cx, definition, &run_id, is_a_to_b));
        set_fixes(finding, parts.iter().take(4).filter_map(|candidate| insert_fix(cx, candidate, &run_id, is_a_to_b)).collect());
    }
}

macro_rules! check {
    ($name:ident, $id:literal, $required:expr, $optional:expr, $run:ident) => {
        static $name: Check = Check { id: $id, required: $required, optional: $optional, run: $run };
    };
}

check!(PORT_MATCH, "fluid-port-match", &["test"], &[], port_match);
check!(PRESSURE, "pressure-limit", &["scope"], &[], pressure_limit);
check!(HOSE_T, "hose-temperature", &[], &[], hose_temperature);
check!(VALVE, "valve-requirement", &["flag", "pumpType", "mode"], &["beforeFirstBranch"], valve_requirement);
check!(DRAIN_VALVE, "drain-valve-required", &["flag"], &[], drain_valve_required);
check!(MAINS, "mains-needs", &["valveTypes", "targets"], &[], mains_needs);
check!(INLET, "pump-inlet-limit", &[], &[], pump_inlet_limit);
check!(LIQUID, "pump-liquid-temperature", &[], &[], pump_liquid_temperature);
check!(BORE, "pump-min-bore", &[], &[], min_bore);
check!(PRIME, "prime-height", &[], &[], prime_height);
check!(PUMP_INSTALL, "pump-installation", &["test"], &[], pump_installation);
check!(PRECHARGE, "accumulator-precharge", &[], &[], accumulator_precharge);
check!(ACCUMULATOR_SIDE, "accumulator-side", &[], &[], accumulator_side);
check!(SAFETY_DRAIN, "safety-drain-route", &[], &[], safety_drain_route);
check!(POTABLE, "potable-separation", &[], &[], potable_separation);
check!(HOSE, "potable-hose", &["test"], &[], hose_on_potable);
check!(FALL, "drain-fall", &[], &[], drain_fall);
check!(GREY_INLET, "grey-inlet-height", &[], &[], grey_inlet_height);
check!(VENT, "tank-vent", &[], &[], tank_vent);
check!(NOTE_CAPACITY, "note-capacity", &[], &[], note_capacity);
check!(LOW_POINT, "low-point-drain", &[], &["anyHeightExplanation"], low_point_drain);
check!(RELIEF, "heated-volume-relief", &[], &[], heated_volume_relief);
check!(TAPS, "switched-taps", &[], &[], switched_taps);
check!(DEAD_END, "dead-end", &[], &[], dead_end);
check!(GREY_OUTLET, "grey-outlet", &[], &[], grey_outlet);
check!(TRAP, "fixture-trap", &[], &[], fixture_trap);
check!(MASS, "tank-mass", &[], &[], tank_mass);
check!(FLOW_DIRECTION, "flow-direction", &[], &[], flow_direction);

pub static CHECK_TYPES: &[&dyn CheckType] = &[&NOTE_CAPACITY, &PORT_MATCH, &PRESSURE, &HOSE_T, &VALVE, &DRAIN_VALVE, &MAINS, &INLET, &LIQUID, &BORE, &PRIME, &PUMP_INSTALL, &PRECHARGE, &ACCUMULATOR_SIDE, &SAFETY_DRAIN, &POTABLE, &HOSE, &FALL, &GREY_INLET, &VENT, &LOW_POINT, &RELIEF, &TAPS, &DEAD_END, &GREY_OUTLET, &TRAP, &MASS, &FLOW_DIRECTION];
