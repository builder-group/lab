//! A dismissal holds for what was dismissed and no longer. It records what the finding read when it was closed, and the
//! finding reopens when that has materially changed, by the same test for every rule in every domain:
//!
//! - its severity is different,
//! - it now concerns a connection or part it didn't, or
//! - a figure it states has moved by more than a tenth, and by more than the last digit shown.
//!
//! The figures are the numbers in its working, by name, and the numbers in its summary, by position. They're compared with
//! what was recorded and not with the last reading, so small steps can't add up unnoticed, and going back closes it again.

use super::{analyze, Finding, Severity, WorkingValue};
use crate::fact::{Actor, FactValue};
use crate::pack::Pack;
use crate::project::{DismissedAgainst, Dismissal, Project};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

const MATERIAL_SHARE: f64 = 0.1;
/// Readings are shown to one decimal, so a step of that is rounding
const LAST_DIGIT_SHOWN: f64 = 0.1;
const MOST_FIGURES_SAID: usize = 3;

/// A dismissal that no longer holds, kept apart from `dismissal`, so the finding reads as open and not as a proposal
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Reopened {
    pub by: Actor,
    pub reason: Option<String>,
    /// What it read when it was dismissed. Null when nothing recorded that.
    pub was_summary: Option<String>,
    /// What changed, in a sentence
    pub why: String,
}

/// What a finding reads now, for a dismissal to be held against
pub fn against_of(finding: &Finding) -> DismissedAgainst {
    let mut about: Vec<String> = finding.run_ids.iter().map(|id| id.as_str().to_string()).chain(finding.placement_ids.iter().map(|id| id.as_str().to_string())).collect();
    about.sort();
    about.dedup();
    return DismissedAgainst { severity: finding.severity, summary: finding.summary.clone(), figures: figures_of(finding), about };
}

fn figures_of(finding: &Finding) -> BTreeMap<String, Vec<f64>> {
    let mut figures: BTreeMap<String, Vec<f64>> = BTreeMap::new();
    let working = &finding.working;
    let mut add = |value: &WorkingValue| {
        if let Some(FactValue::Number(number)) = &value.value {
            figures.entry(value.name.clone()).or_default().push(*number);
        }
    };
    working.inputs.iter().chain(&working.numbers).chain(&working.deciding).for_each(&mut add);
    return figures;
}

/// The numbers a sentence quotes, in order. Nothing is read from the words around them.
fn numbers_in(text: &str) -> Vec<f64> {
    let mut numbers = Vec::new();
    let mut current = String::new();
    for character in text.chars().chain(std::iter::once(' ')) {
        if character.is_ascii_digit() || (character == '.' && !current.is_empty() && !current.contains('.')) {
            current.push(character);
        } else if !current.is_empty() {
            numbers.extend(current.trim_end_matches('.').parse::<f64>().ok());
            current.clear();
        }
    }
    return numbers;
}

fn has_moved(was: f64, is: f64) -> bool {
    let moved = (is - was).abs();
    return moved > was.abs() * MATERIAL_SHARE && moved > LAST_DIGIT_SHOWN;
}

fn severity_name(severity: Severity) -> &'static str {
    return match severity {
        Severity::Error => "an error",
        Severity::Warning => "a warning",
        Severity::NotVerified => "not verified",
        Severity::Info => "a note",
    };
}

/// Why this dismissal no longer closes this finding, or null when it still does
fn why_reopened(dismissal: &Dismissal, finding: &Finding) -> Option<String> {
    let Some(against) = &dismissal.against else {
        return Some("Nothing records what it read when it was dismissed.".to_string());
    };
    if against.severity != finding.severity {
        return Some(format!("It was {} when it was dismissed, and it's {} now.", severity_name(against.severity), severity_name(finding.severity)));
    }
    let now = against_of(finding);
    if now.about.iter().any(|id| !against.about.contains(id)) {
        return Some("It now concerns something it didn't when it was dismissed.".to_string());
    }
    let mut moved: Vec<String> = Vec::new();
    for (name, was) in &against.figures {
        let Some(is) = now.figures.get(name) else {
            continue;
        };
        if was.len() != is.len() {
            moved.push(format!("{name} counts {} now, and counted {}", is.len(), was.len()));
        } else if let Some((was, is)) = was.iter().zip(is).find(|(was, is)| has_moved(**was, **is)) {
            moved.push(format!("{name} was {} and is {}", short(*was), short(*is)));
        }
    }
    if !moved.is_empty() {
        moved.truncate(MOST_FIGURES_SAID);
        return Some(format!("{}.", capitalised(&moved.join(", "))));
    }
    let (was, is) = (numbers_in(&against.summary), numbers_in(&finding.summary));
    let is_summary_moved = was.len() != is.len() || was.iter().zip(&is).any(|(was, is)| has_moved(*was, *is));
    return is_summary_moved.then(|| "Its figures have moved since it was dismissed.".to_string());
}

fn short(number: f64) -> String {
    return ((number * 100.0).round() / 100.0).to_string();
}

fn capitalised(text: &str) -> String {
    let mut letters = text.chars();
    return letters.next().map_or_else(String::new, |first| first.to_uppercase().chain(letters).collect());
}

/// Puts each dismissal on its finding, or says why it no longer holds
pub fn apply(project: &Project, findings: &mut [Finding]) {
    for finding in findings {
        let Some(dismissal) = project.dismissed.get(&finding.instance_key) else {
            continue;
        };
        if let Some(why) = why_reopened(dismissal, finding) {
            finding.reopened = Some(Reopened {
                by: dismissal.by,
                reason: dismissal.reason.clone(),
                was_summary: dismissal.against.as_ref().map(|against| against.summary.clone()),
                why,
            });
            continue;
        }
        finding.dismissal = Some(dismissal.clone());
        // An agent can't close an error: its dismissal of one is a proposal until the person accepts it
        finding.is_dismissed = dismissal.by == Actor::Person || finding.severity != Severity::Error;
    }
}

/// Writes what each of these findings reads now on its dismissal, as the app does when a check is dismissed. A key with
/// no finding keeps no record, so a finding that later turns up under it is open.
pub fn record(project: &Project, packs: &[Pack], keys: &[String]) -> Project {
    let analysis = analyze(project, packs);
    let mut recorded = project.clone();
    for finding in analysis.findings.iter().filter(|finding| keys.contains(&finding.instance_key)) {
        if let Some(dismissal) = recorded.dismissed.get_mut(&finding.instance_key) {
            dismissal.against = Some(against_of(finding));
        }
    }
    return recorded;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_the_numbers_of_a_sentence() {
        assert_eq!(numbers_in("A 12.5 V cable, 3 strings. Up to 40."), vec![12.5, 3.0, 40.0]);
        assert!(numbers_in("No figure here.").is_empty());
    }

    #[test]
    fn a_tenth_and_the_last_digit_shown_are_what_counts_as_moved() {
        assert!(!has_moved(100.0, 110.0));
        assert!(has_moved(100.0, 111.0));
        assert!(has_moved(100.0, 89.0));
        assert!(!has_moved(0.1, 0.2));
        assert!(has_moved(0.0, 1.0));
    }
}
