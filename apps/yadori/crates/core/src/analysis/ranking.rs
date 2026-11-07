//! The order a person meets findings in, and one row for what repeats. How dangerous a problem is comes from what its rule is
//! about, which a pack states, so an invented domain ranks the same way.

use super::{AnalysisContext, Finding, Severity};
use crate::fact::FactValue;
use crate::ids::{PlacementId, RuleId, RunId};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::{BTreeMap, BTreeSet};

/// What a rule's problem can lead to, worst first. A rule that doesn't say counts as `failure`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, Type)]
#[serde(rename_all = "kebab-case")]
pub enum Danger {
    /// Someone or the vehicle can come to harm: fire, shock, scalding, poison
    Harm,
    /// A part can be destroyed
    Damage,
    /// Something stops working or doesn't do its job
    #[default]
    Failure,
    /// It works, and ages faster or loses performance
    Wear,
    /// What a source advises, or something to know
    Advice,
}

/// One problem once, however many places it's in
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FindingRow {
    pub rule_id: RuleId,
    pub severity: Severity,
    pub danger: Danger,
    pub title: String,
    /// What the first of them says
    pub summary: String,
    /// The findings under this row, the one that speaks first. A problem found in several places, what several rules say about
    /// one place, and what follows from a fault further up all fold here.
    pub instance_keys: Vec<String>,
    pub run_ids: Vec<RunId>,
    pub placement_ids: Vec<PlacementId>,
}

/// What's found comes first, then what couldn't be checked, then what's only said. Within each the most dangerous comes first, and
/// within that an error before a warning.
fn stage(severity: Severity) -> u8 {
    return match severity {
        Severity::Error | Severity::Warning => 0,
        Severity::NotVerified => 1,
        Severity::Info => 2,
    };
}

/// Where to start takes the danger of the worst that follows from it, so it stays ahead of what it causes
pub(super) fn sort_by_danger(findings: &mut [Finding]) {
    let mut worst_following: BTreeMap<String, Danger> = BTreeMap::new();
    for finding in findings.iter() {
        if let Some(origin) = &finding.consequence_of {
            let worst = worst_following.entry(origin.clone()).or_insert(finding.danger);
            *worst = (*worst).min(finding.danger);
        }
    }
    let danger_of = |finding: &Finding| worst_following.get(&finding.instance_key).map_or(finding.danger, |worst| (*worst).min(finding.danger));
    findings.sort_by_cached_key(|finding| (stage(finding.severity), danger_of(finding), finding.severity, !worst_following.contains_key(&finding.instance_key), finding.consequence_of.is_some(), finding.instance_key.clone()));
}

/// The open findings as rows, in their order. A finding's row is its rule's. Where a rule of its family says more about the same
/// place, it folds under that one, and what follows from a fault folds under the fault.
pub(super) fn rows_of(cx: &AnalysisContext, findings: &[Finding]) -> Vec<FindingRow> {
    let families: BTreeMap<&RuleId, (&str, f64)> = cx.catalog.rules().filter_map(|rule| Some((&rule.id, (rule.params.get("family")?.as_text()?, rule.params.get("rank").and_then(FactValue::as_number).unwrap_or(0.0))))).collect();
    let open: Vec<&Finding> = findings.iter().filter(|finding| !finding.is_dismissed).collect();
    let place_of = |finding: &Finding| (finding.run_ids.clone(), finding.placement_ids.clone());
    // The one speaking for each family in each place: the worst, then the highest ranked
    let mut speaker: BTreeMap<(&str, (Vec<RunId>, Vec<PlacementId>)), &Finding> = BTreeMap::new();
    for finding in open.iter().copied().filter(|finding| finding.severity != Severity::NotVerified) {
        let Some(&(family, rank)) = families.get(&finding.rule_id) else {
            continue;
        };
        let rank_of = |one: &Finding| families.get(&one.rule_id).map_or(0.0, |member| member.1);
        speaker.entry((family, place_of(finding))).and_modify(|best| {
            if (finding.severity, -rank) < (best.severity, -rank_of(best)) {
                *best = finding;
            }
        }).or_insert(finding);
    }
    let speaks_for = |finding: &Finding| -> Option<&Finding> {
        let family = families.get(&finding.rule_id)?.0;
        return speaker.get(&(family, place_of(finding))).copied().filter(|best| best.instance_key != finding.instance_key);
    };
    let is_open = |key: &str| open.iter().any(|finding| finding.instance_key == key);
    let mut rows: Vec<FindingRow> = Vec::new();
    let mut index_of: BTreeMap<(RuleId, Severity, String), usize> = BTreeMap::new();
    let mut folded: Vec<(&Finding, String)> = Vec::new();
    for finding in open.iter().copied() {
        if let Some(best) = speaks_for(finding) {
            folded.push((finding, best.instance_key.clone()));
            continue;
        }
        if let Some(origin) = finding.consequence_of.as_ref().filter(|origin| is_open(origin) && **origin != finding.instance_key) {
            folded.push((finding, origin.clone()));
            continue;
        }
        let key = (finding.rule_id.clone(), finding.severity, finding.title.clone());
        let is_origin = open.iter().any(|one| one.consequence_of.as_deref() == Some(finding.instance_key.as_str()) && one.instance_key != finding.instance_key);
        // Where to start stands on its own row, since it's a different thing to do from others of its rule
        let existing = if is_origin { None } else { index_of.get(&key).copied() };
        let at = existing.unwrap_or_else(|| {
            rows.push(FindingRow { rule_id: finding.rule_id.clone(), severity: finding.severity, danger: finding.danger, title: finding.title.clone(), summary: finding.summary.clone(), instance_keys: Vec::new(), run_ids: Vec::new(), placement_ids: Vec::new() });
            if !is_origin {
                index_of.insert(key, rows.len() - 1);
            }
            return rows.len() - 1;
        });
        add_to_row(&mut rows[at], finding);
    }
    // Fold what's under another once every row stands, following a chain to the row that holds its head
    for _ in 0..=folded.len() {
        let mut waiting = Vec::new();
        for (finding, head) in folded {
            match rows.iter_mut().find(|row| row.instance_keys.contains(&head)) {
                Some(row) => add_to_row(row, finding),
                None => waiting.push((finding, head)),
            }
        }
        folded = waiting;
        if folded.is_empty() {
            break;
        }
    }
    for (finding, _) in folded {
        rows.push(FindingRow { rule_id: finding.rule_id.clone(), severity: finding.severity, danger: finding.danger, title: finding.title.clone(), summary: finding.summary.clone(), instance_keys: vec![finding.instance_key.clone()], run_ids: finding.run_ids.clone(), placement_ids: finding.placement_ids.clone() });
    }
    return rows;
}

fn add_to_row(row: &mut FindingRow, finding: &Finding) {
    if !row.instance_keys.contains(&finding.instance_key) {
        row.instance_keys.push(finding.instance_key.clone());
    }
    let runs: BTreeSet<RunId> = row.run_ids.iter().chain(&finding.run_ids).cloned().collect();
    let placements: BTreeSet<PlacementId> = row.placement_ids.iter().chain(&finding.placement_ids).cloned().collect();
    row.run_ids = runs.into_iter().collect();
    row.placement_ids = placements.into_iter().collect();
}
