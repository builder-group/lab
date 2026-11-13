//! `analyze(project, packs) -> Analysis`: a pure function, run after each finished edit.
//!
//! How it fits together: `modules::MODULES` lists the analysis modules. Each runs first and writes suggestions, flows
//! and its own findings. Then every pack rule runs through the check type it names, and may read those flows. Finally
//! the materials plan and budget are worked out. Nothing here depends on a particular kind of connection.

pub mod budget;
pub mod dismissal;
pub mod electrical;
pub mod fluid;
pub mod graph;
pub mod materials;
pub mod modules;
pub mod ranking;
pub mod remedies;
pub mod stated;
pub mod structure;

use crate::fact::{Fact, FactValue};
use crate::ids::{DomainId, PartId, PlacementId, PortId, RuleId, RunId};
use crate::pack::{Catalog, Pack, Rule};
use crate::part::{PartDefinition, PartLook, Port, Source};
use crate::project::{Dismissal, LengthStatus, PortRef, Project, Run};
use crate::units::Metres;
use budget::Budget;
use electrical::sizing::CircuitSizing;
use graph::PortGraph;
use materials::Materials;
use modules::ModuleOutput;
pub use ranking::{Danger, FindingRow};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::cell::OnceCell;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Analysis {
    /// Each part's look, so the canvas, the panels and agents share one answer
    pub looks: BTreeMap<PartId, PartLook>,
    /// Most dangerous first. What's found comes ahead of what couldn't be checked, and that ahead of what's only said.
    pub findings: Vec<Finding>,
    /// The open findings in that order, with what repeats folded into one row
    pub rows: Vec<FindingRow>,
    pub suggestions: Vec<Suggestion>,
    pub flows: Flows,
    pub materials: Materials,
    pub budget: Budget,
    /// What the checks don't look at, and which standard does
    pub not_covered: Vec<NotCovered>,
    /// What isn't connected yet. A person may still be drawing it, so this is no fault and no question, only what's so.
    pub not_connected: Vec<NotConnected>,
    /// What an agent stated, as stated and not as a part's own sourced facts, so a person can see it all in one place
    #[serde(default)]
    pub stated_by_agent: Vec<stated::StatedByAgent>,
    /// What the fixes' `part.add` commands bring, by part ID. A definition is large and many fixes bring the same one, so it's here once.
    pub fix_parts: BTreeMap<String, FixPart>,
}

/// A part a fix puts on the parts list
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FixPart {
    pub definition: crate::part::PartDefinition,
    pub origin: crate::project::PartOrigin,
}

/// A placed part with ports nothing is on yet
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NotConnected {
    pub placement_id: PlacementId,
    pub part_name: String,
    /// Nothing on this part is connected at all
    pub is_whole_part: bool,
    pub ports: Vec<NotConnectedPort>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NotConnectedPort {
    pub port_id: PortId,
    pub name: String,
}

/// One line of the list of what's not checked
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NotCovered {
    pub id: RuleId,
    pub what: String,
    pub standard: String,
    pub domain: Option<DomainId>,
    /// The Guide article on it, when there is one
    pub guide_id: Option<String>,
    pub source: Source,
}

/// One problem a check found, or one thing it couldn't verify
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Finding {
    pub rule_id: RuleId,
    /// Stable across edits, so a dismissal stays with the same problem
    pub instance_key: String,
    pub severity: Severity,
    /// What the problem can lead to, from what its rule is about. A fault that makes a network's readings unreliable takes the worst
    /// found on that network, as that's where to start.
    #[serde(default)]
    pub danger: Danger,
    pub title: String,
    /// One plain sentence, quoting the deciding number when there is one
    pub summary: String,
    pub working: Working,
    pub source: Option<Source>,
    /// The Guide article that explains this, named after the formula or rule
    pub guide_id: Option<String>,
    pub placement_ids: Vec<PlacementId>,
    pub run_ids: Vec<RunId>,
    pub fix: Option<Fix>,
    /// Where a person has to judge, what they can choose between. Each is one Undo step, as a fix is.
    #[serde(default)]
    pub choices: Vec<Fix>,
    /// What to do about it, in a sentence, for a person, when no press settles it. It comes from the rule's wording.
    #[serde(default)]
    pub to_do: Option<String>,
    /// Closed. An agent can't close an error, so with an agent's dismissal on one this stays false, and that's a proposal.
    pub is_dismissed: bool,
    /// Who dismissed it or proposes to, and why
    #[serde(default)]
    pub dismissal: Option<Dismissal>,
    /// A dismissal that no longer holds, as what it was dismissed against has materially changed. `dismissal` is then null.
    #[serde(default)]
    pub reopened: Option<dismissal::Reopened>,
    /// The `instanceKey` of the finding that makes this one's reading unreliable, such as a reversal further up. It stays a
    /// finding at its own severity, and that one is where to start.
    pub consequence_of: Option<String>,
    /// What stopped a check that couldn't run. Empty for a problem it found.
    #[serde(default)]
    pub missing: Vec<Missing>,
    /// Where a network's readings turn unreliable, so what else is on it follows from this. Only the analysis reads it.
    #[serde(skip)]
    #[specta(skip)]
    pub starts_network_fault: bool,
}

/// One reason a check couldn't run, what it concerns, and what would answer it, so one answer can settle many checks
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Missing {
    pub reason: String,
    /// What one answer settles, in a sentence. Reasons that the same look at a sheet answers share it, so a person is asked once.
    pub question: String,
    /// `length`, `material`, or `condition:<id>` for a condition a pack's domain describes. Null when only the part's
    /// own data can answer it.
    pub ask: Option<String>,
    pub run_ids: Vec<RunId>,
    pub placement_ids: Vec<PlacementId>,
}

/// A rule's title names the problem. When it couldn't be checked, the title must not read as if the problem was found.
fn unverified_title(title: &str) -> String {
    let mut letters = title.chars();
    let first = letters.next().map(|letter| letter.to_ascii_lowercase()).unwrap_or_default();
    let is_acronym = letters.next().is_some_and(char::is_uppercase);
    return if is_acronym { format!("Not checked whether {title}") } else { format!("Not checked whether {first}{}", &title[1..]) };
}

impl Finding {
    /// A finding of a pack rule. Its key is the rule ID plus what it's about, so a dismissal stays with the same problem.
    pub fn of_rule(rule: &Rule, about: &str, severity: Severity, summary: String, working: Working) -> Self {
        return Self {
            rule_id: rule.id.clone(),
            instance_key: format!("{}:{about}", rule.id),
            severity,
            danger: rule.danger.unwrap_or_default(),
            title: if severity == Severity::NotVerified { unverified_title(&rule.wording.title) } else { rule.wording.title.clone() },
            summary,
            working,
            source: Some(rule.source.clone()),
            guide_id: Some(guide_id_of(rule)),
            placement_ids: Vec::new(),
            run_ids: Vec::new(),
            fix: None,
            choices: Vec::new(),
            to_do: if severity == Severity::NotVerified { None } else { rule.wording.to_do.clone() },
            is_dismissed: false,
            dismissal: None,
            reopened: None,
            consequence_of: None,
            missing: Vec::new(),
            starts_network_fault: false,
        };
    }

    pub fn on_run(mut self, run_id: &RunId) -> Self {
        self.run_ids.push(run_id.clone());
        return self;
    }

    pub fn on_placement(mut self, placement_id: &PlacementId) -> Self {
        self.placement_ids.push(placement_id.clone());
        return self;
    }

    pub fn on_placements<'a>(mut self, placement_ids: impl IntoIterator<Item = &'a PlacementId>) -> Self {
        self.placement_ids.extend(placement_ids.into_iter().cloned());
        return self;
    }

    pub fn with_fix(mut self, fix: Option<Fix>) -> Self {
        self.fix = fix;
        return self;
    }
}

/// A rule's `guideId` parameter, or its own ID when it has an article of its own
pub fn guide_id_of(rule: &Rule) -> String {
    return match rule.params.get("guideId") {
        Some(FactValue::Text(id)) => id.clone(),
        _ => rule.id.as_str().to_string(),
    };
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
    /// The formula with this project's numbers in it
    pub formula: Option<String>,
    /// Which test decided, when several were compared
    pub deciding_test: Option<String>,
    /// What was assumed because it isn't known, each labelled as an assumption
    pub assumptions: Vec<String>,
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
    /// One plain sentence with the deciding number
    pub summary: String,
    /// Why it comes to this, in a few words, for beside the value at rest
    pub why: Option<String>,
    /// A different choice elsewhere would make this one far less, and `why` says which
    pub has_better_way: bool,
    pub working: Working,
    pub source: Option<Source>,
    pub guide_id: Option<String>,
    pub fix: Option<Fix>,
    pub is_hand_picked: bool,
    /// The whole result as data, per test
    pub sizing: Option<CircuitSizing>,
}

/// What flows for the current scenario. Readings are named by the module that produced them.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Flows {
    pub runs: Vec<RunReading>,
    pub ports: Vec<PortReading>,
    pub devices: Vec<DeviceState>,
    /// How each connected network solved. A network that didn't converge has no readings and says so here.
    pub networks: Vec<NetworkState>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkState {
    pub id: String,
    pub domain: String,
    pub status: NetworkStatus,
    pub iterations: u32,
    /// What a reading in this network rests on, such as a source resistance that isn't known
    pub assumptions: Vec<String>,
    pub placement_ids: Vec<PlacementId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum NetworkStatus {
    Solved,
    NoSupply,
    NotConverged,
    NotVerified,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RunReading {
    pub run_id: RunId,
    pub name: String,
    pub value: Fact<FactValue>,
    /// This reading is what travels along the connection, such as a current, so the canvas animates by it
    pub is_moving: bool,
    /// It rests on something unknown, so it's an estimate. A known reading of a solved network is otherwise exact to the model.
    pub is_estimate: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PortReading {
    pub port: PortRef,
    pub name: String,
    pub value: Fact<FactValue>,
    pub is_estimate: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeviceState {
    pub placement_id: PlacementId,
    pub behaviour_type: String,
    pub state: String,
    /// How a person operates it in a scenario, or null when they can't
    pub control: Option<DeviceControl>,
    /// It acted on its own and has to be dealt with, such as a blown fuse
    pub has_acted: bool,
    /// What stands open between it and any supply, when it has none
    #[serde(default)]
    pub stopped_by: Vec<PlacementId>,
}

/// `on` goes through `scenario.on`, for what's turned on or made available. `open` goes through `scenario.open`, for what
/// breaks a connection when opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum DeviceControl {
    On,
    Open,
}

/// What every module and check type reads
pub struct AnalysisContext<'a> {
    pub project: &'a Project,
    pub catalog: &'a Catalog<'a>,
    pub graph: &'a PortGraph,
    /// What the electrical module worked out, for its own check types
    pub electrical: OnceCell<electrical::State<'a>>,
    /// What the fluid module worked out, for its own check types
    pub fluid: OnceCell<fluid::State<'a>>,
}

impl<'a> AnalysisContext<'a> {
    /// What's asked when a fact isn't known, in a pack's words, or else the fact's own name in words
    pub fn fact_asks(&self, fact: &str) -> String {
        let asks = self.catalog.packs().iter().find_map(|pack| pack.facts.get(fact).and_then(|wording| wording.asks.clone()));
        return asks.unwrap_or_else(|| {
            let mut words = String::new();
            for character in fact.chars() {
                if character.is_uppercase() {
                    words.push(' ');
                }
                words.extend(character.to_lowercase());
            }
            return words;
        });
    }

    pub fn new(project: &'a Project, catalog: &'a Catalog<'a>, graph: &'a PortGraph) -> Self {
        return Self {
            project,
            catalog,
            graph,
            electrical: OnceCell::new(),
            fluid: OnceCell::new(),
        };
    }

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
    let stated_by_agent = stated::stated_by_agent(project);
    // What's stated for the whole project reads as if stated on each connection, unless that connection says otherwise
    let with_conditions;
    let project = if project.conditions.is_empty() {
        project
    } else {
        with_conditions = project.with_conditions_on_runs();
        &with_conditions
    };
    let catalog = Catalog::new(packs);
    let graph = PortGraph::build(project);
    let cx = AnalysisContext::new(project, &catalog, &graph);

    let mut output = ModuleOutput::default();
    for module in modules::MODULES {
        module.run(&cx, &mut output);
    }
    modules::run_rules(&cx, &mut output);
    let not_covered = structure::not_covered(&cx);
    let not_connected = structure::not_connected(&cx);

    let (materials, mut material_findings) = materials::plan(project);
    output.findings.append(&mut material_findings);
    let budget = budget::work_out(project, &materials);

    let mut findings = output.findings;
    modules::say_unverified_once_per_family(&cx, &mut findings);
    electrical::mark_consequences(&cx, &mut findings);
    electrical::remedies::attach(&cx, &mut findings);
    fluid::attach_remedies(&cx, &mut findings);
    structure::attach_remedies(&cx, &mut findings);
    dismissal::apply(project, &mut findings);
    ranking::sort_by_danger(&mut findings);
    let rows = ranking::rows_of(&cx, &findings);

    let fix_parts = remedies::fix_parts(&cx, findings.iter().flat_map(|finding| finding.fix.iter().chain(&finding.choices)).chain(output.suggestions.iter().filter_map(|suggestion| suggestion.fix.as_ref())));

    return Analysis {
        looks: project.parts.iter().map(|(id, part)| (id.clone(), part.definition.look())).collect(),
        findings,
        rows,
        suggestions: output.suggestions,
        flows: output.results.flows,
        materials,
        budget,
        not_covered,
        not_connected,
        stated_by_agent,
        fix_parts,
    };
}

/// Only the suggestions, for `yadori suggest`: wire sizes and fuse ratings with their working
pub fn suggest(project: &Project, packs: &[Pack]) -> Vec<Suggestion> {
    let catalog = Catalog::new(packs);
    let graph = PortGraph::build(project);
    let cx = AnalysisContext::new(project, &catalog, &graph);
    let mut output = ModuleOutput::default();
    for module in modules::MODULES {
        module.run(&cx, &mut output);
    }
    return output.suggestions;
}
