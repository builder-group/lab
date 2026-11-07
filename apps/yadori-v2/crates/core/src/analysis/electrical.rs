//! Electrical analysis: nets and banks from the wiring (`model`), a DC and AC network solver (`solver`), cable and fuse
//! sizing (`sizing`, `circuits`) and the check types pack rules pick from (`checks`). `docs/checks.md` lists the facts it reads.

pub mod checks;
pub mod circuits;
pub mod model;
pub mod remedies;
pub mod sizing;
pub mod solver;

use super::modules::{built_in_finding, check_params, AnalysisModule, BehaviourSpec, CheckType, FactSpec, ModuleOutput, ModuleResults};
use super::structure::{domains_in_use, render};
use super::{AnalysisContext, CommandValue, DeviceControl, DeviceState, Finding, Fix, FixCommand, Flows, NetworkState, NetworkStatus, PortReading, RunReading, Severity, Suggestion, Working, WorkingValue};
use crate::fact::{known, Fact, FactValue};
use crate::pack::Rule;
use crate::units::{AmpHours, AmpSquaredSeconds, Amps, Celsius, Milliohms, Quantity, SquareMillimetres, Volts, Watts};
use circuits::{build_circuits, Circuit};
use model::{DeviceKind, Model};
use sizing::{SizingData, SizingStatus, SizingTest};
use solver::{simulate, DesignCurrents, DeviceRun, Element, Opening, Simulation, SimulationInput};
use std::collections::{BTreeMap, BTreeSet};

pub struct Electrical;
pub static MODULE: Electrical = Electrical;
pub const MODULE_ID: &str = "electrical";

const fn fact(name: &'static str, unit: &'static str) -> FactSpec {
    return FactSpec { name, unit };
}

static BEHAVIOURS: &[BehaviourSpec] = &[
    BehaviourSpec {
        behaviour_type: "battery",
        facts: &[
            fact("nominalVoltage", Volts::UNIT),
            fact("capacity", AmpHours::UNIT),
            fact("chargeVoltage", Volts::UNIT),
            fact("lowVoltage", Volts::UNIT),
            fact("maxDischargeCurrent", Amps::UNIT),
            fact("maxChargeCurrent", Amps::UNIT),
            fact("shortCircuitCurrent", Amps::UNIT),
            fact("internalResistance", Milliohms::UNIT),
        ],
    },
    BehaviourSpec {
        behaviour_type: "load",
        facts: &[
            fact("nominalVoltage", Volts::UNIT),
            fact("ratedCurrent", Amps::UNIT),
            fact("ratedPower", Watts::UNIT),
            fact("minVoltage", Volts::UNIT),
            fact("maxVoltage", Volts::UNIT),
            fact("cutOutVoltage", Volts::UNIT),
            fact("cutInVoltage", Volts::UNIT),
            fact("fuseMin", Amps::UNIT),
            fact("fuseMax", Amps::UNIT),
            fact("recommendedFuse", Amps::UNIT),
            fact("requiredFuse", Amps::UNIT),
            fact("terminalMaxArea", SquareMillimetres::UNIT),
            fact("requiredCableTemperature", Celsius::UNIT),
            fact("maxVoltageDrop", Volts::UNIT),
            fact("minCableArea", SquareMillimetres::UNIT),
        ],
    },
    BehaviourSpec {
        behaviour_type: "fuse",
        facts: &[fact("rating", Amps::UNIT), fact("maxVoltage", Volts::UNIT), fact("interruptRating", Amps::UNIT), fact("i2t", AmpSquaredSeconds::UNIT), fact("resistance", Milliohms::UNIT)],
    },
    BehaviourSpec {
        behaviour_type: "breaker",
        facts: &[fact("rating", Amps::UNIT), fact("maxVoltage", Volts::UNIT), fact("interruptRating", Amps::UNIT), fact("resistance", Milliohms::UNIT)],
    },
    BehaviourSpec { behaviour_type: "rcd", facts: &[fact("resistance", Milliohms::UNIT)] },
    BehaviourSpec { behaviour_type: "switch", facts: &[fact("rating", Amps::UNIT), fact("resistance", Milliohms::UNIT)] },
    BehaviourSpec { behaviour_type: "busbar", facts: &[fact("rating", Amps::UNIT)] },
    BehaviourSpec { behaviour_type: "shunt", facts: &[fact("rating", Amps::UNIT), fact("resistance", Milliohms::UNIT)] },
    BehaviourSpec { behaviour_type: "bms", facts: &[fact("resistance", Milliohms::UNIT)] },
    BehaviourSpec { behaviour_type: "balancer", facts: &[] },
    BehaviourSpec { behaviour_type: "monitor", facts: &[] },
    BehaviourSpec { behaviour_type: "chassis", facts: &[] },
    BehaviourSpec {
        behaviour_type: "converter",
        facts: &[
            fact("inputNominalVoltage", Volts::UNIT),
            fact("inputVoltageMin", Volts::UNIT),
            fact("inputVoltageMax", Volts::UNIT),
            fact("outputVoltage", Volts::UNIT),
            fact("outputNominalVoltage", Volts::UNIT),
            fact("maxPower", Watts::UNIT),
            fact("maxInputCurrent", Amps::UNIT),
            fact("outputCurrent", Amps::UNIT),
            fact("fuseMin", Amps::UNIT),
            fact("fuseMax", Amps::UNIT),
            fact("recommendedFuse", Amps::UNIT),
            fact("terminalMaxArea", SquareMillimetres::UNIT),
            fact("requiredCableTemperature", Celsius::UNIT),
            fact("minCableArea", SquareMillimetres::UNIT),
            fact("minBatteryCapacity", AmpHours::UNIT),
            fact("maxBatteryCapacity", AmpHours::UNIT),
        ],
    },
    BehaviourSpec {
        behaviour_type: "inverter-charger",
        facts: &[
            fact("nominalVoltage", Volts::UNIT),
            fact("acVoltage", Volts::UNIT),
            fact("continuousPower", Watts::UNIT),
            fact("continuousApparentPower", Watts::UNIT),
            fact("peakPower", Watts::UNIT),
            fact("inputVoltageMin", Volts::UNIT),
            fact("inputVoltageMax", Volts::UNIT),
            fact("chargeCurrent", Amps::UNIT),
            fact("recommendedFuse", Amps::UNIT),
            fact("requiredCableTemperature", Celsius::UNIT),
            fact("internalFuseMaxCable", crate::units::Metres::UNIT),
            fact("minBatteryCapacity", AmpHours::UNIT),
            fact("maxBatteryCapacity", AmpHours::UNIT),
            fact("maxAcInputProtection", Amps::UNIT),
            fact("minCableArea", SquareMillimetres::UNIT),
        ],
    },
    BehaviourSpec {
        behaviour_type: "solar-panel",
        facts: &[fact("ratedPower", Watts::UNIT), fact("openCircuitVoltage", Volts::UNIT), fact("maxPowerVoltage", Volts::UNIT), fact("shortCircuitCurrent", Amps::UNIT), fact("maxPowerCurrent", Amps::UNIT)],
    },
    BehaviourSpec {
        behaviour_type: "mppt",
        facts: &[
            fact("nominalVoltage", Volts::UNIT),
            fact("outputCurrent", Amps::UNIT),
            fact("maxPvVoltage", Volts::UNIT),
            fact("maxPvCurrent", Amps::UNIT),
            fact("maxPvPower", Watts::UNIT),
            fact("fuseMin", Amps::UNIT),
            fact("fuseMax", Amps::UNIT),
            fact("terminalMaxArea", SquareMillimetres::UNIT),
            fact("designMinTemperature", Celsius::UNIT),
            fact("minCableArea", SquareMillimetres::UNIT),
            fact("minBatteryCapacity", AmpHours::UNIT),
            fact("maxBatteryCapacity", AmpHours::UNIT),
        ],
    },
    BehaviourSpec { behaviour_type: "shore-inlet", facts: &[fact("nominalVoltage", Volts::UNIT), fact("ratedCurrent", Amps::UNIT)] },
    BehaviourSpec { behaviour_type: "alternator", facts: &[fact("nominalVoltage", Volts::UNIT), fact("ratedCurrent", Amps::UNIT)] },
];

/// What the module worked out, for its own check types
pub struct State<'a> {
    pub model: Model<'a>,
    pub data: Result<SizingData, String>,
    pub design: Option<DesignCurrents>,
    pub adjacency: Vec<Vec<usize>>,
    pub circuits: Vec<Circuit>,
    pub simulation: Simulation,
}

pub fn state_of<'c, 'a>(cx: &'c AnalysisContext<'a>) -> Option<&'c State<'a>> {
    return cx.electrical.get();
}

/// Check types that read a network's voltages, so one fault that makes those readings meaningless takes them with it
const READS_NETWORK_VOLTAGE: [&str; 6] = ["reversed-polarity", "device-voltage", "bank-voltage-mismatch", "device-minimum-voltage", "cable-voltage", "fuse-voltage"];

/// Check types whose finding says a whole network's readings can't be relied on, the most telling first. A reversal counts
/// only where it says where the polarity turned over, which marks it as more than one device wired backwards.
const INVALIDATES_NETWORK: [&str; 3] = ["source-short", "reversed-polarity", "bank-voltage-mismatch"];

/// Marks what follows from a fault that makes a network's voltages unreliable. Nothing is removed or lowered: each finding
/// says which one to start with.
pub fn mark_consequences(cx: &AnalysisContext, findings: &mut [crate::analysis::Finding]) {
    let Some(state) = state_of(cx) else {
        return;
    };
    let model = &state.model;
    let rules: BTreeMap<&crate::ids::RuleId, &Rule> = cx.catalog.rules().map(|rule| (&rule.id, rule)).collect();
    let type_of = |rule_id: &crate::ids::RuleId| rules.get(rule_id).map(|rule| rule.check_type.as_str());
    let networks_of = |finding: &crate::analysis::Finding| -> std::collections::BTreeSet<usize> {
        let mut networks = std::collections::BTreeSet::new();
        for device in model.devices.iter().filter(|device| finding.placement_ids.contains(device.placement_id)) {
            networks.extend(device.ports.iter().map(|&port| model.network_of_net[model.nets[port]]));
        }
        for wire in model.wires.iter().filter(|wire| finding.run_ids.contains(wire.run_id)) {
            networks.insert(model.network_of_net[model.nets[wire.a]]);
        }
        return networks;
    };
    let mut root_of_network: std::collections::BTreeMap<usize, (usize, String)> = std::collections::BTreeMap::new();
    for finding in findings.iter().filter(|finding| finding.severity != crate::analysis::Severity::NotVerified) {
        let Some(rank) = type_of(&finding.rule_id).and_then(|check_type| INVALIDATES_NETWORK.iter().position(|root| *root == check_type)) else {
            continue;
        };
        if INVALIDATES_NETWORK[rank] == "reversed-polarity" && !finding.instance_key.contains(checks::ORIGIN_KEY) {
            continue;
        }
        for network in networks_of(finding) {
            let entry = root_of_network.entry(network).or_insert((rank, finding.instance_key.clone()));
            if rank < entry.0 {
                *entry = (rank, finding.instance_key.clone());
            }
        }
    }
    if root_of_network.is_empty() {
        return;
    }
    let roots: std::collections::BTreeSet<String> = root_of_network.values().map(|(_, key)| key.clone()).collect();
    // Everything found on that network rests on readings this fault makes unreliable, so it's met first, however bad the rest is.
    // Something worse on another network still comes ahead of it.
    let mut worst_on_network: std::collections::BTreeMap<String, crate::analysis::Danger> = std::collections::BTreeMap::new();
    for finding in findings.iter().filter(|finding| matches!(finding.severity, crate::analysis::Severity::Error | crate::analysis::Severity::Warning)) {
        for (_, root) in networks_of(finding).into_iter().filter_map(|network| root_of_network.get(&network)) {
            let worst = worst_on_network.entry(root.clone()).or_insert(finding.danger);
            *worst = (*worst).min(finding.danger);
        }
    }
    for finding in findings.iter_mut() {
        if let Some(worst) = worst_on_network.get(&finding.instance_key) {
            finding.danger = finding.danger.min(*worst);
        }
    }
    for finding in findings.iter_mut() {
        if roots.contains(&finding.instance_key) || !type_of(&finding.rule_id).is_some_and(|check_type| READS_NETWORK_VOLTAGE.contains(&check_type)) {
            continue;
        }
        let root = networks_of(finding).into_iter().find_map(|network| root_of_network.get(&network).map(|(_, key)| key.clone()));
        finding.consequence_of = root;
    }
}

fn sizing_rule<'a>(cx: &AnalysisContext<'a>) -> Option<&'a Rule> {
    return cx.catalog.rules().find(|rule| rule.check_type == "cable-sizing");
}

fn uses_electrical(cx: &AnalysisContext) -> bool {
    return domains_in_use(cx).iter().any(|domain| domain.analysis.as_deref() == Some(MODULE_ID));
}

fn adjacency_of(design: &DesignCurrents) -> Vec<Vec<usize>> {
    let mut adjacency = vec![Vec::new(); design.network.size];
    for (position, branch) in design.network.branches.iter().enumerate() {
        adjacency[branch.a].push(position);
        adjacency[branch.b].push(position);
    }
    return adjacency;
}

impl AnalysisModule for Electrical {
    fn id(&self) -> &'static str {
        return MODULE_ID;
    }

    fn check_types(&self) -> &'static [&'static dyn CheckType] {
        return checks::CHECK_TYPES;
    }

    fn behaviours(&self) -> &'static [BehaviourSpec] {
        return BEHAVIOURS;
    }

    /// Studs of one polarity on one side are one terminal. What current only passes through needs two, per pole. An optional
    /// load or starter output is meant to be able to stay free.
    fn connection_role(&self, behaviours: &[crate::part::Behaviour], port: &crate::part::Port) -> Option<(String, usize)> {
        let text = |name: &str| crate::fact::text_of(&port.facts, name).unwrap_or("");
        if matches!(text("side"), "load" | "starter") {
            return None;
        }
        let passes_through = behaviours.iter().any(|behaviour| matches!(behaviour.behaviour_type.as_str(), "fuse" | "breaker" | "rcd" | "switch" | "busbar" | "shunt" | "bms"));
        if passes_through {
            return Some((format!("pole {}", text("pole")), 2));
        }
        return Some((format!("{} {} {}", port.kind, text("polarity"), text("side")), 1));
    }

    fn run<'a>(&self, cx: &AnalysisContext<'a>, output: &mut ModuleOutput) {
        if !uses_electrical(cx) {
            return;
        }
        let model = Model::build(cx);
        let rule = sizing_rule(cx);
        let data = match rule {
            Some(rule) => SizingData::from_rule(rule, cx.catalog),
            None => Err("no loaded pack has the sizing tables".to_string()),
        };
        if let Err(reason) = &data {
            output.findings.push(built_in_finding(
                "electrical.not-analysed".to_string(),
                "electrical.not-analysed",
                Severity::NotVerified,
                "Electrical connections are not fully analysed".to_string(),
                format!("Cable and fuse checks were not run because {reason}. Have a qualified person check the installation."),
            ));
        }

        let (design, circuit_list) = match &data {
            Ok(data) => {
                let (design, _graph, circuit_list) = build_circuits(&model, data);
                (design, circuit_list)
            }
            Err(_) => (solver::design_currents(&model, None, &BTreeMap::new()), Vec::new()),
        };
        let adjacency = adjacency_of(&design);

        let simulation = run_scenario(cx, &model, data.as_ref().ok());
        write_flows(cx, &model, &simulation, &mut output.results, &mut output.findings);
        report_unrecognised_banks(&model, &mut output.findings);

        if let (Some(rule), true) = (rule, data.is_ok()) {
            for circuit in &circuit_list {
                write_suggestions(rule, cx, circuit, &model, data.as_ref().ok(), &mut output.suggestions);
            }
        }

        let _ = cx.electrical.set(State { model, data, design: Some(design), adjacency, circuits: circuit_list, simulation });
    }
}

fn report_unrecognised_banks(model: &Model, findings: &mut Vec<Finding>) {
    for batteries in &model.unrecognised_banks {
        let names: Vec<&str> = batteries.iter().map(|&index| model.devices[index].name()).collect();
        let mut finding = built_in_finding(
            format!("electrical.bank-not-recognised:{}", batteries.iter().map(|&index| model.devices[index].placement_id.as_str()).collect::<Vec<_>>().join("+")),
            "electrical.bank-not-recognised",
            Severity::NotVerified,
            "A battery bank's layout was not recognised".to_string(),
            format!("{} aren't wired as plain series and parallel strings, or their polarity isn't marked, so what rests on the whole bank is not verified. What follows the cables out from their terminals is still checked.", names.join(", ")),
        );
        finding.placement_ids = batteries.iter().map(|&index| model.devices[index].placement_id.clone()).collect();
        findings.push(finding);
    }
}

fn run_scenario(cx: &AnalysisContext, model: &Model, data: Option<&SizingData>) -> Simulation {
    let scenario = &cx.project.scenario;
    let on = |device: usize| scenario.on.contains(model.devices[device].placement_id);
    let is_open = |device: usize| {
        let entry = &model.devices[device];
        return matches!(entry.kind, DeviceKind::Switch | DeviceKind::Breaker | DeviceKind::Rcd) && scenario.open.contains(entry.placement_id);
    };
    let opens_at = |device: usize| -> Option<Opening> {
        let entry = &model.devices[device];
        if !entry.kind.is_protective() {
            return None;
        }
        let rating = known::<Amps>(entry.facts, "rating")?;
        let Some(data) = data else {
            return Some(Opening { rating, opening: f64::INFINITY, assumption: Some(format!("{}: where it opens isn't known here, so it's read as staying closed", entry.name())) });
        };
        let (k2, assumption) = checks::k2_of(data, entry);
        return Some(Opening { rating, opening: rating * k2, assumption });
    };
    return simulate(model, data, &SimulationInput { on: &on, is_open: &is_open, opens_at: &opens_at });
}

fn known_number(value: f64, unit: &str) -> Fact<FactValue> {
    return Fact::known(FactValue::Number(value), Some(unit), None);
}

/// The polarity each connection is on, from the ports its net reaches through fuses and busbars. A cable has none of its
/// own, so this is how it comes to be drawn red or black. A net that reaches both sides of a supply says nothing.
fn write_run_polarities(model: &Model, flows: &mut Flows) {
    let mut by_net: BTreeMap<usize, BTreeSet<&'static str>> = BTreeMap::new();
    for (index, port) in model.ports.iter().enumerate() {
        if let Some(polarity) = port.polarity {
            by_net.entry(model.nets[index]).or_default().insert(polarity.id());
        }
    }
    let mut seen: BTreeSet<&crate::ids::RunId> = BTreeSet::new();
    for wire in &model.wires {
        if !seen.insert(wire.run_id) {
            continue;
        }
        let Some(polarities) = by_net.get(&model.nets[wire.a]) else {
            continue;
        };
        let live: Vec<&&str> = polarities.iter().filter(|polarity| **polarity != "earth").collect();
        let polarity = match live.as_slice() {
            [] => "earth",
            [only] => **only,
            _ => continue,
        };
        flows.runs.push(RunReading {
            run_id: wire.run_id.clone(),
            name: "polarity".to_string(),
            value: Fact::known(FactValue::Text(polarity.to_string()), None, None),
            is_moving: false,
            is_estimate: false,
        });
    }
}

fn write_flows(cx: &AnalysisContext, model: &Model, simulation: &Simulation, results: &mut ModuleResults, findings: &mut Vec<Finding>) {
    let flows: &mut Flows = &mut results.flows;
    write_run_polarities(model, flows);
    let is_estimate = !simulation.assumptions.is_empty();
    let has_load_on_no_data = simulation.load_state.values().any(|state| *state == DeviceRun::NoData);

    // Per network: solved, without a supply, or not settled
    let mut placements_by_network: BTreeMap<usize, BTreeSet<&crate::ids::PlacementId>> = BTreeMap::new();
    for device in &model.devices {
        if let Some(&port) = device.ports.first() {
            placements_by_network.entry(model.network_of_net[model.nets[port]]).or_default().insert(device.placement_id);
        }
    }
    let has_supply: BTreeSet<usize> = simulation.network.sources.iter().map(|source| simulation.network.piece[source.hot]).collect();
    for (network, placements) in &placements_by_network {
        let any_port = model.devices.iter().find_map(|device| device.ports.iter().copied().find(|&port| model.network_of_net[model.nets[port]] == *network));
        let piece_has_supply = any_port.is_some_and(|port| has_supply.contains(&simulation.network.piece[model.hard[port]]));
        let status = if !simulation.is_converged {
            NetworkStatus::NotConverged
        } else if !piece_has_supply {
            NetworkStatus::NoSupply
        } else if has_load_on_no_data {
            NetworkStatus::NotVerified
        } else {
            NetworkStatus::Solved
        };
        flows.networks.push(NetworkState {
            id: format!("electrical:{network}"),
            domain: "electrical".to_string(),
            status,
            iterations: simulation.iterations,
            assumptions: simulation.assumptions.clone(),
            placement_ids: placements.iter().map(|id| (*id).clone()).collect(),
        });
    }

    if !simulation.is_converged {
        findings.push(built_in_finding(
            "electrical.not-converged".to_string(),
            "electrical.not-converged",
            Severity::NotVerified,
            "The simulation didn't settle".to_string(),
            "The loads switched on pull the voltage down further the more they draw, so no steady state was found and no readings are given. Check that the source can supply them.".to_string(),
        ));
        return;
    }

    for (position, branch) in simulation.network.branches.iter().enumerate() {
        let Element::Wire(wire_index) = branch.element else {
            continue;
        };
        let wire = &model.wires[wire_index];
        let amps = simulation.currents[position].abs();
        flows.runs.push(RunReading {
            run_id: wire.run_id.clone(),
            name: "current".to_string(),
            value: known_number(amps, Amps::UNIT),
            is_moving: true,
            is_estimate: is_estimate || has_load_on_no_data,
        });
        let has_resistance = wire.area.is_some() && wire.length.or(wire.estimated_length).is_some();
        flows.runs.push(RunReading {
            run_id: wire.run_id.clone(),
            name: "voltageDrop".to_string(),
            value: if has_resistance { known_number(amps / branch.conductance, Volts::UNIT) } else { Fact::unknown() },
            is_moving: false,
            is_estimate: is_estimate || wire.length.is_none(),
        });
    }
    for (index, port) in model.ports.iter().enumerate() {
        let node = model.hard[index];
        if !has_supply.contains(&simulation.network.piece[node]) {
            flows.ports.push(PortReading {
                port: port.reference.clone(),
                name: "voltage".to_string(),
                value: Fact::unknown(),
                is_estimate: false,
            });
            continue;
        }
        flows.ports.push(PortReading {
            port: port.reference.clone(),
            name: "voltage".to_string(),
            value: known_number(simulation.voltages[node], Volts::UNIT),
            is_estimate,
        });
    }

    for (index, device) in model.devices.iter().enumerate() {
        let state = match device.kind {
            DeviceKind::Fuse | DeviceKind::Breaker | DeviceKind::Rcd | DeviceKind::Switch => {
                if simulation.blown.contains(&index) {
                    if device.kind == DeviceKind::Fuse { "blown" } else { "tripped" }
                } else if simulation.open.contains(&index) {
                    "open"
                } else if simulation.overloaded.contains(&index) {
                    "overloaded"
                } else {
                    "closed"
                }
            }
            DeviceKind::ShoreInlet | DeviceKind::SolarPanel => {
                if cx.project.scenario.on.contains(device.placement_id) {
                    "available"
                } else {
                    "unavailable"
                }
            }
            DeviceKind::Busbar | DeviceKind::Shunt | DeviceKind::Bms | DeviceKind::Chassis | DeviceKind::Battery | DeviceKind::Monitor => "connected",
            _ => match simulation.load_state.get(&index) {
                Some(DeviceRun::On) => "on",
                Some(DeviceRun::Off) | None => "off",
                Some(DeviceRun::NoSupply) => "no-supply",
                Some(DeviceRun::Undervoltage) => "undervoltage",
                Some(DeviceRun::ReversePolarity) => "reverse-polarity",
                Some(DeviceRun::NoData) => "not-verified",
            },
        };
        let control = match device.kind {
            DeviceKind::Switch | DeviceKind::Breaker | DeviceKind::Rcd => Some(DeviceControl::Open),
            DeviceKind::Fuse | DeviceKind::Busbar | DeviceKind::Shunt | DeviceKind::Bms | DeviceKind::Chassis | DeviceKind::Battery | DeviceKind::Monitor => None,
            _ => Some(DeviceControl::On),
        };
        flows.devices.push(DeviceState {
            placement_id: device.placement_id.clone(),
            behaviour_type: device.kind.id().to_string(),
            state: state.to_string(),
            control,
            has_acted: simulation.blown.contains(&index),
            stopped_by: if matches!(state, "no-supply" | "not-verified") && cx.project.scenario.on.contains(device.placement_id) { stopped_by(model, simulation, index) } else { Vec::new() },
        });
    }
}

/// The open switches and blown fuses standing between a device and every source. Empty when a source can still be reached, or
/// when nothing stands open on the way, as then something else is why. It crosses what passes power on, such as a converter.
fn stopped_by(model: &Model, simulation: &solver::Simulation, device: usize) -> Vec<crate::ids::PlacementId> {
    let Some(start) = model::terminals(model, device, None).0 else {
        return Vec::new();
    };
    let is_stopped = |index: usize| simulation.open.contains(&index) || simulation.blown.contains(&index);
    let passes_on: Vec<(usize, usize)> = model
        .devices
        .iter()
        .filter(|one| matches!(one.kind, DeviceKind::Converter | DeviceKind::InverterCharger | DeviceKind::Mppt))
        .flat_map(|one| one.ports.windows(2).map(|pair| (pair[0], pair[1])).collect::<Vec<_>>())
        .collect();
    let mut reached = vec![false; model.hard_count];
    reached[model.hard[start]] = true;
    let mut queue = vec![model.hard[start]];
    let mut found: Vec<crate::ids::PlacementId> = Vec::new();
    while let Some(node) = queue.pop() {
        let wires = model.wires.iter().map(|wire| (wire.a, wire.b, None));
        let bridges = model.bridges.iter().map(|bridge| (bridge.a, bridge.b, Some(bridge.device)));
        let across = passes_on.iter().map(|&(a, b)| (a, b, None));
        for (a, b, through) in wires.chain(bridges).chain(across) {
            let next = if model.hard[a] == node { model.hard[b] } else if model.hard[b] == node { model.hard[a] } else { continue };
            if let Some(index) = through.filter(|&index| is_stopped(index)) {
                let placement_id = model.devices[index].placement_id;
                if !found.contains(placement_id) {
                    found.push(placement_id.clone());
                }
            } else if !reached[next] {
                reached[next] = true;
                queue.push(next);
            }
        }
    }
    let reaches_source = model.devices.iter().filter(|one| matches!(one.kind, DeviceKind::Battery | DeviceKind::SolarPanel | DeviceKind::ShoreInlet | DeviceKind::Alternator)).any(|one| one.ports.iter().any(|&port| reached[model.hard[port]]));
    return if reaches_source { Vec::new() } else { found };
}

/// What a design current came from, when a device's power set it: the figures in `Ib = P / (efficiency × lowest voltage)`
fn design_current_inputs(circuit: &Circuit, model: &Model) -> Vec<WorkingValue> {
    let Some((device, _)) = circuit.device else {
        return Vec::new();
    };
    let facts = model.devices[device].facts;
    let power = known::<Watts>(facts, "ratedPower").or_else(|| known::<Watts>(facts, "continuousPower")).or_else(|| known::<Watts>(facts, "maxPower"));
    let (Some(power), Some(ib), Some(ivd), Some(nominal), None) = (power, circuit.ib, circuit.ivd, circuit.nominal, known::<Amps>(facts, "ratedCurrent")) else {
        return Vec::new();
    };
    if ib <= 0.0 || ivd <= 0.0 || nominal <= 0.0 {
        return Vec::new();
    }
    let efficiency = power / (ivd * nominal);
    return vec![WorkingValue::number("power", power, Watts::UNIT), WorkingValue::number("efficiency", efficiency, "x"), WorkingValue::number("lowest voltage", power / (ib * efficiency), Volts::UNIT)];
}

/// States the suggested rating on a fuse whose rating nobody has given, when the part is on the project once
fn fuse_rating_fix(cx: &AnalysisContext, device: &model::Device, rating: f64) -> Option<Fix> {
    let placement = cx.project.placements.get(device.placement_id)?;
    let count = cx.project.placements.values().filter(|other| other.part_id == placement.part_id).count();
    if count != 1 || !rating.is_finite() {
        return None;
    }
    let text = |value: &str| Some(CommandValue::Text(value.to_string()));
    let input = BTreeMap::from([
        ("id".to_string(), text(placement.part_id.as_str())),
        ("behaviour".to_string(), text(device.kind.id())),
        ("name".to_string(), text("rating")),
        ("value".to_string(), Some(CommandValue::Number(rating))),
        ("unit".to_string(), text(Amps::UNIT)),
    ]);
    return Some(Fix { label: format!("Use a {rating} A fuse"), commands: vec![FixCommand { name: "part.setFact".to_string(), input }] });
}

/// What a cable would come to with a fuse of its own in place of the family that sets its size now, when that's less
struct BetterFuse {
    rating: f64,
    family_name: String,
    area: f64,
}

fn better_fuse(circuit: &Circuit, data: &SizingData) -> Option<BetterFuse> {
    let suggested = circuit.sizing.suggested?.0;
    let family = circuit.sizing.fuse.as_ref()?.family.as_str();
    let other = sizing::size_circuit(&sizing::CircuitInput { fuse_family: None, ..circuit.input.clone() }, data);
    let area = other.suggested?.0;
    let fuse = other.fuse?;
    return (area < suggested - 1e-9 && fuse.family != family).then(|| BetterFuse { rating: fuse.rating.0, family_name: fuse.family_name, area });
}

/// Why a cable comes to its size, in a few words. A fuse that sets it says so, as the size then has little to do with what's on the
/// cable, with what a fuse of its own would come to where that's less.
fn why_this_size(sizing: &sizing::CircuitSizing, better: Option<&BetterFuse>, deciding_names: &[&str], data: Option<&SizingData>) -> Option<String> {
    let suggested = sizing.suggested?.0;
    let carried = sizing.test_size(SizingTest::Current);
    let is_set_by_fuse = sizing.deciding.contains(&SizingTest::Coordination) && carried.is_some_and(|size| size < suggested - 1e-9);
    let (Some(fuse), Some(values), true) = (sizing.fuse.as_ref(), sizing.values.as_ref(), is_set_by_fuse) else {
        return (!deciding_names.is_empty()).then(|| format!("Decided by {}.", deciding_names.join(" and ")));
    };
    let is_smallest = data.and_then(|data| data.family(&fuse.family)).and_then(|family| family.steps.first().copied()).is_some_and(|step| (step - fuse.rating.0).abs() < 1e-9);
    let opening = format!("Set by the fuse, not the {} A it carries: {} {} {} A.", checks::one_decimal(values.ib.0), fuse.family_name, if is_smallest { "starts at" } else { "is" }, fuse.rating.0);
    return Some(match better {
        Some(better) => format!("{opening} A {} A {} fuse of its own takes {} mm².", better.rating, better.family_name, better.area),
        None => opening,
    });
}

fn write_suggestions(rule: &Rule, cx: &AnalysisContext, circuit: &Circuit, model: &Model, data: Option<&SizingData>, suggestions: &mut Vec<Suggestion>) {
    let sizing = &circuit.sizing;
    let is_hand_picked = circuit.area.is_some();
    let deciding_names: Vec<&str> = sizing.deciding.iter().map(|test| test.plain()).collect();
    let values = sizing.values.as_ref();

    let mut inputs: Vec<WorkingValue> = Vec::new();
    // Known even when no size fits, so the answer can still show what was asked of it
    if let Some(ib) = values.map(|values| values.ib.0).or(circuit.ib) {
        inputs.push(WorkingValue::number("design current", ib, Amps::UNIT));
    }
    if let Some(ivd) = values.map(|values| values.ivd.0).or(circuit.ivd) {
        inputs.push(WorkingValue::number("current for voltage drop", ivd, Amps::UNIT));
    }
    match circuit.input.length {
        Some(length) => inputs.push(WorkingValue::number("one-way length", length, "m")),
        None => inputs.push(WorkingValue::unknown("one-way length")),
    }
    if let Some(nominal) = circuit.nominal {
        inputs.push(WorkingValue::number("system voltage", nominal, Volts::UNIT));
    }
    inputs.push(WorkingValue::text("circuit type", circuit.class.id()));
    inputs.extend(design_current_inputs(circuit, model));

    let mut numbers: Vec<WorkingValue> = sizing.per_test.iter().filter_map(|entry| Some(WorkingValue::number(entry.test.id(), entry.size?.0, SquareMillimetres::UNIT))).collect();
    if let Some(fuse) = sizing.fuse.as_ref() {
        numbers.push(WorkingValue::number("fuse", fuse.rating.0, Amps::UNIT));
    }
    let formula = values.and_then(|values| {
        let drop = values.voltage_drop?;
        return Some(format!("Capacity = {} A, with {:.2} for heat and {:.2} for bundling. Voltage drop = {:.2} V", values.iz.map_or("?".to_string(), |iz| format!("{:.1}", iz.0)), values.f_t.0, values.f_g.0, drop.0));
    });
    let assumptions: Vec<String> = sizing.assumptions.iter().map(|assumption| assumption.text.clone()).collect();

    let summary = match (sizing.status, sizing.suggested) {
        (SizingStatus::NoSuggestion, _) => format!("No suggestion yet: {}.", plain_reason(sizing.reason.as_deref())),
        (SizingStatus::Conflict, _) => format!("No size fits: {}.", plain_reason(sizing.reason.as_deref())),
        (_, Some(size)) => {
            let parallel = if sizing.parallel > 1 { format!("{} × ", sizing.parallel) } else { String::new() };
            let fuse = sizing.fuse.as_ref().map_or("no".to_string(), |fuse| format!("{} A", fuse.rating.0));
            render(&rule.wording.explanation, &[("size", format!("{parallel}{}", size.0)), ("fuse", fuse), ("test", deciding_names.join(" and "))])
        }
        _ => rule.wording.not_verified.clone(),
    };

    let deciding_value = sizing.suggested.map(|size| WorkingValue::number("suggested size", size.0, SquareMillimetres::UNIT));
    let deciding_test = sizing.deciding.first().map(|test: &SizingTest| test.id().to_string());
    let value = match sizing.suggested {
        Some(size) => Fact::known(FactValue::Number(size.0), Some(SquareMillimetres::UNIT), None),
        None => Fact::unknown(),
    };
    let working = Working {
        inputs,
        method: "Each test works out the size it needs by itself, and the largest decides. A maker's table counts as a minimum, and a value that isn't known is assumed at its worst and listed.".to_string(),
        numbers,
        deciding: deciding_value,
        formula_id: Some("cable-sizing".to_string()),
        formula,
        deciding_test,
        assumptions,
    };
    let better = data.and_then(|data| better_fuse(circuit, data));
    suggestions.push(Suggestion {
        rule_id: rule.id.clone(),
        instance_key: format!("{}:{}", rule.id, circuit.run_id),
        kind: "cable-size".to_string(),
        run_id: Some(circuit.run_id.clone()),
        placement_id: None,
        value,
        summary,
        why: why_this_size(sizing, better.as_ref(), &deciding_names, data),
        has_better_way: better.is_some(),
        working: working.clone(),
        source: Some(rule.source.clone()),
        guide_id: Some("cable-sizing".to_string()),
        // One press takes it. A choice already made stays until a person takes this, and `isHandPicked` says there is one.
        fix: if circuit.is_undecided { sizing.suggested.and_then(|size| checks::material_fix(cx, circuit, model, size.0)) } else { sizing.suggested.filter(|size| circuit.area.is_some_and(|area| (size.0 - area).abs() > 1e-9)).and_then(|size| checks::material_fix_at_least(cx, circuit, model, size.0)) },
        is_hand_picked,
        sizing: Some(sizing.clone()),
    });

    // A fuse placed on this path keeps its own rating. The suggestion stands beside it.
    if let Some(fuse) = sizing.fuse.as_ref() {
        let placement = circuit.protection.first().map(|&device| model.devices[device].placement_id.clone());
        let chosen = circuit.protection.first().and_then(|&device| known::<Amps>(model.devices[device].facts, "rating"));
        let fix = if chosen.is_none() { circuit.protection.first().and_then(|&device| fuse_rating_fix(cx, &model.devices[device], fuse.rating.0)) } else { None };
        suggestions.push(Suggestion {
            rule_id: rule.id.clone(),
            instance_key: format!("{}:{}:fuse", rule.id, circuit.run_id),
            kind: "fuse-rating".to_string(),
            run_id: Some(circuit.run_id.clone()),
            placement_id: placement,
            value: Fact::known(FactValue::Number(fuse.rating.0), Some(Amps::UNIT), None),
            summary: format!("A {} A {} fuse, decided by {}.", fuse.rating.0, fuse.family_name, deciding_names.join(" and ")),
            why: None,
            has_better_way: false,
            working,
            source: Some(rule.source.clone()),
            guide_id: Some("fuse-coordination".to_string()),
            fix,
            is_hand_picked: chosen.is_some(),
            sizing: None,
        });
    }
}

fn plain_reason(reason: Option<&str>) -> &'static str {
    return match reason {
        Some("voltage-needed") => "the system voltage is needed",
        Some("current-needed") => "it comes once this line reaches a device with a stated current",
        Some("vehicle-side") => "this is the vehicle's own wiring, which its body builder guide covers",
        Some("earth-conductor") => "this is an earth conductor, sized on the fault current, which isn't worked out here",
        Some("terminal") => "the protection tests want more than the device's terminal takes",
        Some("device-fuse-below-ib") => "the device's fuse is below its own current",
        Some("no-size") => "no size in the list meets every test",
        Some("no-fuse-family") => "no fuse family takes this voltage and current",
        Some("fuse-family-too-small") => "this fuse family doesn't reach the rating",
        Some("ambient-at-or-above-cable-limit") => "the ambient temperature reaches the cable's limit",
        Some("voltage-class-unsupported") => "there is no voltage drop limit for this voltage",
        _ => "something it needs is unknown",
    };
}

/// A rule that carries the sizing's tables. It gives no findings of its own: suggestions come from the module.
pub struct CableSizingRule;

impl CheckType for CableSizingRule {
    fn id(&self) -> &'static str {
        return "cable-sizing";
    }

    fn validate_rule(&self, rule: &Rule) -> Vec<String> {
        return check_params(rule, SizingData::table_params(), &[]);
    }

    fn run(&self, _rule: &Rule, _cx: &AnalysisContext, _results: &ModuleResults, _findings: &mut Vec<Finding>) {}
}
