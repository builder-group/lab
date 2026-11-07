//! The seam for analysis. A module adds what physics needs, and check types are the fixed vocabulary pack rules pick
//! from. To add a check type, implement `CheckType` and list it in your module's `check_types`; nothing else changes.

use super::{electrical, fluid, structure, AnalysisContext, Finding, Flows, Severity, Suggestion, Working};
use crate::fact::FactValue;
use crate::ids::RuleId;
use crate::pack::Rule;
use crate::part::{Behaviour, Port};
use std::collections::{BTreeMap, BTreeSet};

pub trait AnalysisModule: Sync {
    /// The name a pack's domain uses in `analysis`
    fn id(&self) -> &'static str;
    fn check_types(&self) -> &'static [&'static dyn CheckType];
    /// Behaviour types this module understands, with the units of their facts
    fn behaviours(&self) -> &'static [BehaviourSpec];
    /// How a port counts towards a part being connected, for a part with these behaviours: which ports are one terminal, and how
    /// many of them it takes. Null for a port that's meant to stay free. Each port stands alone unless a module says otherwise.
    fn connection_role(&self, _behaviours: &[Behaviour], port: &Port) -> Option<(String, usize)> {
        return Some((port.id.to_string(), 1));
    }
    /// Writes flows, suggestions and findings of its own. Runs before any rule, so check types can read the flows.
    fn run<'a>(&self, cx: &AnalysisContext<'a>, output: &mut ModuleOutput);
}

/// One type of check a pack rule can name
pub trait CheckType: Sync {
    fn id(&self) -> &'static str;
    /// What's wrong with this rule's parameters and table, for `pack validate`
    fn validate_rule(&self, rule: &Rule) -> Vec<String>;
    /// A rule whose input is missing gives a `not-verified` finding, never a pass
    fn run(&self, rule: &Rule, cx: &AnalysisContext, results: &ModuleResults, findings: &mut Vec<Finding>);
}

pub struct BehaviourSpec {
    pub behaviour_type: &'static str,
    pub facts: &'static [FactSpec],
}

pub struct FactSpec {
    pub name: &'static str,
    pub unit: &'static str,
}

/// What the modules worked out that any check type may read
#[derive(Debug, Default)]
pub struct ModuleResults {
    pub flows: Flows,
}

#[derive(Debug, Default)]
pub struct ModuleOutput {
    pub findings: Vec<Finding>,
    pub suggestions: Vec<Suggestion>,
    pub results: ModuleResults,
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
            Some(check) => check.run(rule, cx, &output.results, &mut output.findings),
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

/// Rules of one family describe one problem, so one thing they can't answer is said by the highest ranked and not again by
/// the rest. Answering it brings all of them back with their own answers.
pub(super) fn say_unverified_once_per_family(cx: &AnalysisContext, findings: &mut Vec<Finding>) {
    let families: BTreeMap<&RuleId, (&str, f64)> = cx.catalog.rules().filter_map(|rule| Some((&rule.id, (rule.params.get("family")?.as_text()?, rule.params.get("rank").and_then(FactValue::as_number).unwrap_or(0.0))))).collect();
    let member = |id: &RuleId| families.get(id).copied();
    let mut ranked: Vec<(usize, f64)> = findings.iter().enumerate().filter(|(_, finding)| finding.severity == Severity::NotVerified).filter_map(|(index, finding)| Some((index, member(&finding.rule_id)?.1))).collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
    let mut said: BTreeSet<(String, String, String)> = BTreeSet::new();
    let mut repeats: BTreeSet<usize> = BTreeSet::new();
    for (index, _) in ranked {
        let finding = &findings[index];
        let Some((family, _)) = member(&finding.rule_id) else {
            continue;
        };
        let keys: Vec<(String, String, String)> = finding.missing.iter().flat_map(|missing| missing.run_ids.iter().map(|id| id.to_string()).chain(missing.placement_ids.iter().map(|id| id.to_string())).map(|subject| (family.to_string(), missing.reason.clone(), subject)).collect::<Vec<_>>()).collect();
        if !keys.is_empty() && keys.iter().all(|key| said.contains(key)) {
            repeats.insert(index);
        }
        said.extend(keys);
    }
    let mut position = 0;
    findings.retain(|_| {
        position += 1;
        return !repeats.contains(&(position - 1));
    });
}

/// A finding from the core itself rather than a pack rule, so it has no source
pub fn built_in_finding(instance_key: String, rule_id: &str, severity: Severity, title: String, summary: String) -> Finding {
    return Finding {
        rule_id: RuleId::new(rule_id),
        instance_key,
        severity,
        danger: super::Danger::default(),
        title,
        summary,
        working: Working::default(),
        source: None,
        guide_id: None,
        placement_ids: Vec::new(),
        run_ids: Vec::new(),
        fix: None,
        choices: Vec::new(),
        to_do: None,
        is_dismissed: false,
        dismissal: None,
        reopened: None,
        consequence_of: None,
        missing: Vec::new(),
        starts_network_fault: false,
    };
}

/// What a check type accepts: a rule may also name its Guide article with `guideId`, and with `family` and `rank` say it
/// describes one problem with other rules of that family, where the highest rank says it best
pub fn check_params(rule: &Rule, required: &[&str], optional: &[&str]) -> Vec<String> {
    let mut problems = Vec::new();
    for name in required {
        if !rule.params.contains_key(*name) {
            problems.push(format!("this check type needs the param `{name}`"));
        }
    }
    for name in rule.params.keys() {
        let is_known = ["guideId", "family", "rank"].contains(&name.as_str()) || required.contains(&name.as_str()) || optional.contains(&name.as_str());
        if !is_known {
            problems.push(format!("this check type has no param `{name}`"));
        }
    }
    return problems;
}
