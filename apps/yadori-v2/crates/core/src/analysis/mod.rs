//! `analyze(project, packs) -> Analysis`: a pure function, run after each finished edit.
//!
//! How it fits together: `modules::MODULES` lists the analysis modules. Each runs first and writes suggestions, flows
//! and its own findings. Then every pack rule runs through the check type it names, and may read those flows. Finally
//! the materials plan and budget are worked out. Nothing here depends on a particular kind of connection.

pub mod budget;
pub mod electrical;
pub mod fluid;
pub mod graph;
pub mod materials;
pub mod modules;
pub mod structure;

use crate::fact::{Fact, FactValue};
use crate::ids::{PartId, PlacementId, RuleId, RunId};
use crate::pack::{Catalog, Pack};
use crate::part::{PartDefinition, PartLook, Port, Source};
use crate::project::{LengthStatus, PortRef, Project, Run};
use crate::units::Metres;
use budget::Budget;
use graph::PortGraph;
use materials::Materials;
use modules::ModuleOutput;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Analysis {
    /// Each part's look, so the canvas, the panels and agents share one answer
    pub looks: BTreeMap<PartId, PartLook>,
    pub findings: Vec<Finding>,
    pub suggestions: Vec<Suggestion>,
    pub flows: Flows,
    pub materials: Materials,
    pub budget: Budget,
}

/// One problem a check found, or one thing it couldn't verify
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Finding {
    pub rule_id: RuleId,
    /// Stable across edits, so a dismissal stays with the same problem
    pub instance_key: String,
    pub severity: Severity,
    pub title: String,
    pub explanation: String,
    pub working: Working,
    pub source: Option<Source>,
    pub placement_ids: Vec<PlacementId>,
    pub run_ids: Vec<RunId>,
    pub fix: Option<Fix>,
    pub is_dismissed: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum Severity {
    Error,
    Warning,
    NotVerified,
    Info,
}

/// How a result was reached, so the app, the CLI and agents give the same explanation in layers. `deciding` is the
/// number the short answer quotes; the rest is "Show working". `formulaId` is the stable ID a Guide article explains.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Working {
    pub inputs: Vec<WorkingValue>,
    pub method: String,
    pub numbers: Vec<WorkingValue>,
    pub deciding: Option<WorkingValue>,
    pub formula_id: Option<String>,
}

/// `value` is null when the input is unknown
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkingValue {
    pub name: String,
    pub value: Option<FactValue>,
    pub unit: Option<String>,
}

impl WorkingValue {
    pub fn text(name: &str, value: impl Into<String>) -> Self {
        return Self {
            name: name.to_string(),
            value: Some(FactValue::Text(value.into())),
            unit: None,
        };
    }

    pub fn number(name: &str, value: f64, unit: &str) -> Self {
        return Self {
            name: name.to_string(),
            value: Some(FactValue::Number(value)),
            unit: Some(unit.to_string()),
        };
    }

    pub fn unknown(name: &str) -> Self {
        return Self {
            name: name.to_string(),
            value: None,
            unit: None,
        };
    }
}

/// A fix is a description: applying it runs ordinary edit commands, as one Undo step
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Fix {
    pub label: String,
    pub commands: Vec<FixCommand>,
}

/// The name and input of a command from `src/modules/project/commands`
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FixCommand {
    pub name: String,
    pub input: BTreeMap<String, Option<CommandValue>>,
}

/// Any JSON value but null, which `Option` stands for. Specta can't export `serde_json::Value`, as its numbers include
/// 64-bit integers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(untagged)]
pub enum CommandValue {
    Flag(bool),
    Number(#[specta(type = specta_typescript::Number)] f64),
    Text(String),
    List(Vec<Option<CommandValue>>),
    Record(BTreeMap<String, Option<CommandValue>>),
}

/// A proposed value with its working. A value a person picked by hand is never overwritten: `isHandPicked` says one
/// exists, and the app shows the suggestion next to it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Suggestion {
    pub rule_id: RuleId,
    pub instance_key: String,
    pub kind: String,
    pub run_id: Option<RunId>,
    pub placement_id: Option<PlacementId>,
    pub value: Fact<FactValue>,
    pub working: Working,
    pub is_hand_picked: bool,
}

/// What flows for the current scenario. Readings are named by the module that produced them.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Flows {
    pub runs: Vec<RunReading>,
    pub ports: Vec<PortReading>,
    pub devices: Vec<DeviceState>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunReading {
    pub run_id: RunId,
    pub name: String,
    pub value: Fact<FactValue>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PortReading {
    pub port: PortRef,
    pub name: String,
    pub value: Fact<FactValue>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeviceState {
    pub placement_id: PlacementId,
    pub behaviour_type: String,
    pub state: String,
}

/// What every module and check type reads
pub struct AnalysisContext<'a> {
    pub project: &'a Project,
    pub catalog: &'a Catalog<'a>,
    pub graph: &'a PortGraph,
}

impl<'a> AnalysisContext<'a> {
    pub fn definition_of(&self, placement_id: &PlacementId) -> Option<&'a PartDefinition> {
        let placement = self.project.placements.get(placement_id)?;
        return self.project.parts.get(&placement.part_id).map(|part| &part.definition);
    }

    pub fn port(&self, port: &PortRef) -> Option<&'a Port> {
        return self.definition_of(&port.placement_id)?.ports.iter().find(|candidate| candidate.id == port.port_id);
    }

    /// False for a dashed box, and for a placement that doesn't resolve
    pub fn is_true_scale(&self, placement_id: &PlacementId) -> bool {
        return self.definition_of(placement_id).is_some_and(|definition| definition.look().is_true_scale);
    }

    /// The one length a length-based check may use. Null until a person confirmed it, so the check answers "not
    /// verified" even when a drawn length exists.
    pub fn confirmed_length(&self, run: &Run) -> Option<Metres> {
        return match run.length.status {
            LengthStatus::Confirmed => run.length.metres,
            LengthStatus::Drawn => None,
        };
    }

    /// Parts with at least one placement, on any canvas
    pub fn placed_parts(&self) -> impl Iterator<Item = (&'a PartId, &'a PartDefinition)> {
        let project = self.project;
        return project.parts.iter().filter(move |(id, _)| project.placements.values().any(|placement| &placement.part_id == *id)).map(|(id, part)| (id, &part.definition));
    }
}

pub fn analyze(project: &Project, packs: &[Pack]) -> Analysis {
    let catalog = Catalog::new(packs);
    let graph = PortGraph::build(project);
    let cx = AnalysisContext {
        project,
        catalog: &catalog,
        graph: &graph,
    };

    let mut output = ModuleOutput::default();
    for module in modules::MODULES {
        module.run(&cx, &mut output);
    }
    modules::run_rules(&cx, &mut output);

    let (materials, mut material_findings) = materials::plan(project);
    output.findings.append(&mut material_findings);
    let budget = budget::work_out(project, &materials);

    let mut findings = output.findings;
    for finding in &mut findings {
        finding.is_dismissed = project.dismissed.contains(&finding.instance_key);
    }
    findings.sort_by(|a, b| a.severity.cmp(&b.severity).then_with(|| a.instance_key.cmp(&b.instance_key)));

    return Analysis {
        looks: project.parts.iter().map(|(id, part)| (id.clone(), part.definition.look())).collect(),
        findings,
        suggestions: output.suggestions,
        flows: output.flows,
        materials,
        budget,
    };
}
