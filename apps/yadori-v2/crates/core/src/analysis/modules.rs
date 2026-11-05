//! The seam for analysis. A module adds what physics needs, and check types are the fixed vocabulary pack rules pick
//! from. To add a check type, implement `CheckType` and list it in your module's `check_types`; nothing else changes.

use super::{electrical, fluid, structure, AnalysisContext, Finding, Flows, Severity, Suggestion, Working};
use crate::ids::RuleId;
use crate::pack::Rule;

pub trait AnalysisModule: Sync {
    /// The name a pack's domain uses in `analysis`
    fn id(&self) -> &'static str;
    fn check_types(&self) -> &'static [&'static dyn CheckType];
    /// Behaviour types this module understands, with the units of their facts
    fn behaviours(&self) -> &'static [BehaviourSpec];
    /// Writes flows, suggestions and findings of its own. Runs before any rule, so check types can read the flows.
    fn run(&self, cx: &AnalysisContext, output: &mut ModuleOutput);
}

/// One type of check a pack rule can name
pub trait CheckType: Sync {
    fn id(&self) -> &'static str;
    /// What's wrong with this rule's parameters and table, for `pack validate`
    fn validate_rule(&self, rule: &Rule) -> Vec<String>;
    /// A rule whose input is missing gives a `not-verified` finding, never a pass
    fn run(&self, rule: &Rule, cx: &AnalysisContext, flows: &Flows, findings: &mut Vec<Finding>);
}

pub struct BehaviourSpec {
    pub behaviour_type: &'static str,
    pub facts: &'static [FactSpec],
}

pub struct FactSpec {
    pub name: &'static str,
    pub unit: &'static str,
}

#[derive(Debug, Default)]
pub struct ModuleOutput {
    pub findings: Vec<Finding>,
    pub suggestions: Vec<Suggestion>,
    pub flows: Flows,
}

pub static MODULES: &[&dyn AnalysisModule] = &[&structure::MODULE, &electrical::MODULE, &fluid::MODULE];

pub fn module(id: &str) -> Option<&'static dyn AnalysisModule> {
    return MODULES.iter().find(|module| module.id() == id).copied();
}

pub fn check_types() -> impl Iterator<Item = &'static dyn CheckType> {
    return MODULES.iter().flat_map(|module| module.check_types().iter().copied());
}

pub fn check_type(id: &str) -> Option<&'static dyn CheckType> {
    return check_types().find(|check| check.id() == id);
}

pub fn behaviour_spec(behaviour_type: &str) -> Option<&'static BehaviourSpec> {
    return MODULES.iter().flat_map(|module| module.behaviours().iter()).find(|spec| spec.behaviour_type == behaviour_type);
}

/// Runs every rule in the catalog through its check type
pub(super) fn run_rules(cx: &AnalysisContext, output: &mut ModuleOutput) {
    for rule in cx.catalog.rules() {
        match check_type(&rule.check_type) {
            Some(check) => check.run(rule, cx, &output.flows, &mut output.findings),
            None => output.findings.push(built_in_finding(
                format!("core.rule-type-unknown:{}", rule.id),
                "core.rule-type-unknown",
                Severity::NotVerified,
                format!("Rule {} was not applied", rule.id),
                format!("It uses the check type `{}`, which this version of Yadori doesn't have.", rule.check_type),
            )),
        }
    }
}

/// A finding from the core itself rather than a pack rule, so it has no source
pub fn built_in_finding(instance_key: String, rule_id: &str, severity: Severity, title: String, explanation: String) -> Finding {
    return Finding {
        rule_id: RuleId::new(rule_id),
        instance_key,
        severity,
        title,
        explanation,
        working: Working::default(),
        source: None,
        placement_ids: Vec::new(),
        run_ids: Vec::new(),
        fix: None,
        is_dismissed: false,
    };
}

/// For a module that doesn't analyse anything yet. Says so when the project uses its domains or behaviours, so a
/// project never reads as checked when it wasn't.
pub(super) fn report_not_analysed(module: &dyn AnalysisModule, title: &str, cx: &AnalysisContext, output: &mut ModuleOutput) {
    let uses_domain = structure::domains_in_use(cx).iter().any(|domain| domain.analysis.as_deref() == Some(module.id()));
    let uses_behaviour = cx.placed_parts().any(|(_, definition)| {
        definition.behaviours.iter().any(|behaviour| module.behaviours().iter().any(|spec| spec.behaviour_type == behaviour.behaviour_type))
    });
    if uses_domain || uses_behaviour {
        output.findings.push(built_in_finding(
            format!("{}.not-analysed", module.id()),
            &format!("{}.not-analysed", module.id()),
            Severity::NotVerified,
            title.to_string(),
            "This version of Yadori doesn't analyse these connections yet, so their checks are not verified. Have a qualified person check the installation.".to_string(),
        ));
    }
}
