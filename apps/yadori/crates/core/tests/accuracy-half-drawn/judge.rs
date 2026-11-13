//! Compares what a checker answered with what a case expects. No keyword ever decides: a finding belongs to a topic only
//! through the rule IDs in `topics.json`, and a topic with none finds nothing.

use crate::model::{Case, Flag, Quiet, Topic, Topics};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Failure {
    MissedError,
    MissedWarning,
    /// The topic fired, but not on the subject that has the fault
    WrongSubject,
    SeverityTooLow,
    /// Above what the source's wording supports
    SeverityTooHigh,
    /// Right finding, but it doesn't give the figure at stake
    WrongValue,
    /// Every input is stated, so an answer exists
    NotVerifiedInstead,
    FalseAlarm,
    /// A verdict on a fact the part doesn't state
    AnsweredWithoutInput,
    /// The fact is missing and nothing says so
    SilentPass,
    WrongReading,
    /// The finding is there, and the system without the fault has it too, so it isn't an answer to the fault
    SameWithoutTheFault,
    /// A half-drawn system's open port isn't listed as not connected
    OpenPortNotListed,
}

pub const ALL_FAILURES: [Failure; 13] = [
    Failure::MissedError,
    Failure::MissedWarning,
    Failure::WrongSubject,
    Failure::SeverityTooLow,
    Failure::SeverityTooHigh,
    Failure::WrongValue,
    Failure::NotVerifiedInstead,
    Failure::FalseAlarm,
    Failure::AnsweredWithoutInput,
    Failure::SilentPass,
    Failure::WrongReading,
    Failure::SameWithoutTheFault,
    Failure::OpenPortNotListed,
];

pub fn failure_name(failure: Failure) -> &'static str {
    return match failure {
        Failure::MissedError => "missed error",
        Failure::MissedWarning => "missed warning",
        Failure::WrongSubject => "wrong subject",
        Failure::SeverityTooLow => "severity too low",
        Failure::SeverityTooHigh => "severity above the source",
        Failure::WrongValue => "figure not given",
        Failure::NotVerifiedInstead => "not verified where an answer exists",
        Failure::FalseAlarm => "false alarm",
        Failure::AnsweredWithoutInput => "verdict without its input",
        Failure::SilentPass => "silent on a missing fact",
        Failure::WrongReading => "wrong reading",
        Failure::SameWithoutTheFault => "same finding without the fault",
        Failure::OpenPortNotListed => "open port not listed",
    };
}

#[derive(Debug, Clone)]
pub struct Outcome {
    #[allow(dead_code)]
    pub case_id: String,
    #[allow(dead_code)]
    pub group: String,
    /// `<case>/<kind>:<what>`
    pub key: String,
    pub expected: String,
    pub actual: String,
    pub why: String,
    pub source: String,
    pub failure: Option<Failure>,
    /// A finding no expectation named, rather than an expectation
    pub is_unexpected: bool,
}

pub fn rank(severity: &str) -> i32 {
    return match severity {
        "error" => 3,
        "warning" => 2,
        "info" => 1,
        _ => 0,
    };
}

pub fn text(value: &Value, name: &str) -> String {
    return value
        .get(name)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
}

pub fn describe(finding: &Value) -> String {
    return format!(
        "{} [{}] on {} {}: {}",
        text(finding, "severity"),
        text(finding, "ruleId"),
        finding["placementIds"],
        finding["runIds"],
        text(finding, "summary")
    );
}

pub fn in_topic(topic: &Topic, finding: &Value) -> bool {
    let rule = text(finding, "ruleId");
    return topic.rule_ids.iter().any(|id| id == &rule);
}

pub fn names_any(finding: &Value, subjects: &[String]) -> bool {
    for field in ["placementIds", "runIds"] {
        if let Some(list) = finding.get(field).and_then(Value::as_array) {
            if list.iter().any(|id| {
                id.as_str()
                    .is_some_and(|id| subjects.iter().any(|s| s == id))
            }) {
                return true;
            }
        }
    }
    return false;
}

/// Every figure a finding gives: its working, and the numbers in its one sentence
pub fn figures(finding: &Value) -> Vec<f64> {
    let mut out = Vec::new();
    if let Some(value) = finding["working"]["deciding"]["value"].as_f64() {
        out.push(value);
    }
    for list in ["numbers", "inputs"] {
        for entry in finding["working"][list].as_array().into_iter().flatten() {
            if let Some(value) = entry["value"].as_f64() {
                out.push(value);
            }
        }
    }
    let summary = text(finding, "summary");
    let mut current = String::new();
    for ch in summary.chars().chain(std::iter::once(' ')) {
        if ch.is_ascii_digit() || (ch == '.' && !current.is_empty()) {
            current.push(ch);
        } else {
            if let Ok(value) = current.trim_end_matches('.').parse::<f64>() {
                out.push(value);
            }
            current.clear();
        }
    }
    return out;
}

pub fn gives_value(finding: &Value, value: f64, tol: f64) -> bool {
    return figures(finding)
        .iter()
        .any(|got| (got - value).abs() <= tol);
}

pub fn severity_is_right(flag: &Flag, found: &str) -> bool {
    return flag.severity == found || flag.also_right.iter().any(|also| also == found);
}

struct Judge<'a> {
    case: &'a Case,
    topics: &'a Topics,
    findings: Vec<Value>,
    suggestions: Vec<Value>,
    flows: Value,
    /// Findings the pair's other system also has. They don't answer a flag on `with`.
    shared: &'a BTreeSet<String>,
    outcomes: Vec<Outcome>,
}

/// What makes two findings the same across a pair
pub fn identity(finding: &Value) -> String {
    return format!(
        "{}|{}|{}",
        text(finding, "ruleId"),
        finding["placementIds"],
        finding["runIds"]
    );
}

impl Judge<'_> {
    fn topic(&self, name: &str) -> &Topic {
        return self
            .topics
            .get(name)
            .unwrap_or_else(|| panic!("{}: no topic `{name}`", self.case.id));
    }

    fn push(
        &mut self,
        key: String,
        expected: String,
        actual: String,
        why: &str,
        source: &str,
        failure: Option<Failure>,
        is_unexpected: bool,
    ) {
        self.outcomes.push(Outcome {
            case_id: self.case.id.clone(),
            group: self.case.group.clone(),
            key: format!("{}/{key}", self.case.id),
            expected,
            actual,
            why: why.to_string(),
            source: source.to_string(),
            failure,
            is_unexpected,
        });
    }

    fn judge_flag(&mut self, flag: &Flag) {
        let topic = self.topic(&flag.topic).clone();
        let all: Vec<Value> = self
            .findings
            .iter()
            .filter(|f| in_topic(&topic, f))
            .cloned()
            .collect();
        let on_subject: Vec<&Value> = all.iter().filter(|f| names_any(f, &flag.on)).collect();
        let on_subject_answers: Vec<&Value> = on_subject
            .iter()
            .copied()
            .filter(|f| rank(&text(f, "severity")) > 0)
            .collect();
        // On a `with` system a finding its twin also has says nothing about the fault
        let answered: Vec<&Value> = on_subject_answers
            .iter()
            .copied()
            .filter(|f| !self.shared.contains(&identity(f)))
            .collect();
        let list = |items: &[&Value]| {
            items
                .iter()
                .map(|f| describe(f))
                .collect::<Vec<_>>()
                .join(" | ")
        };
        let elsewhere: Vec<&Value> = all
            .iter()
            .filter(|f| rank(&text(f, "severity")) > 0)
            .collect();

        let (failure, actual) = if answered.is_empty() {
            if !on_subject_answers.is_empty() {
                (
                    Some(Failure::SameWithoutTheFault),
                    list(&on_subject_answers),
                )
            } else if !on_subject.is_empty() {
                (Some(Failure::NotVerifiedInstead), list(&on_subject))
            } else if !elsewhere.is_empty() {
                (
                    Some(Failure::WrongSubject),
                    format!("only elsewhere: {}", list(&elsewhere)),
                )
            } else if flag.severity == "error" {
                (
                    Some(Failure::MissedError),
                    "no finding on this topic".to_string(),
                )
            } else {
                (
                    Some(Failure::MissedWarning),
                    "no finding on this topic".to_string(),
                )
            }
        } else if !answered
            .iter()
            .any(|f| severity_is_right(flag, &text(f, "severity")))
        {
            let best = answered
                .iter()
                .map(|f| rank(&text(f, "severity")))
                .max()
                .unwrap_or(0);
            let failure = if best < rank(&flag.severity) {
                Failure::SeverityTooLow
            } else {
                Failure::SeverityTooHigh
            };
            (Some(failure), list(&answered))
        } else if let Some(value) = flag.value {
            let tol = flag.tol.unwrap_or(value.abs() * 0.02);
            let right: Vec<&Value> = answered
                .iter()
                .copied()
                .filter(|f| severity_is_right(flag, &text(f, "severity")))
                .collect();
            if right.iter().any(|f| gives_value(f, value, tol)) {
                (None, list(&right))
            } else {
                (
                    Some(Failure::WrongValue),
                    format!("gives no {value} ± {tol}: {}", list(&right)),
                )
            }
        } else {
            (None, list(&answered))
        };
        let value = flag.value.map_or(String::new(), |v| {
            format!(
                ", giving {v} ± {} {}",
                flag.tol.unwrap_or(v.abs() * 0.02),
                flag.unit.clone().unwrap_or_default()
            )
        });
        let also = if flag.also_right.is_empty() {
            String::new()
        } else {
            format!(" (or {})", flag.also_right.join(", "))
        };
        let expected = format!(
            "{}{also} on {} at {}{value}",
            flag.severity,
            flag.topic,
            flag.on.join("/")
        );
        let source = format!("{}: \"{}\" ({})", flag.source, flag.quote, flag.access);
        self.push(
            format!("flag:{}", flag.topic),
            expected,
            actual,
            &flag.why,
            &source,
            failure,
            false,
        );
    }

    fn relevant(&self, quiet: &Quiet) -> Vec<Value> {
        let topic = self.topic(&quiet.topic);
        return self
            .findings
            .iter()
            .filter(|f| in_topic(topic, f))
            .filter(|f| quiet.on.is_empty() || names_any(f, &quiet.on))
            .cloned()
            .collect();
    }

    fn judge_quiet(&mut self, quiet: &Quiet) {
        let matches = self.relevant(quiet);
        let loud: Vec<String> = matches
            .iter()
            .filter(|f| rank(&text(f, "severity")) >= 2)
            .map(describe)
            .collect();
        let unverified: Vec<String> = matches
            .iter()
            .filter(|f| text(f, "severity") == "not-verified")
            .map(describe)
            .collect();
        let (failure, actual) = if !loud.is_empty() {
            (Some(Failure::FalseAlarm), loud.join(" | "))
        } else if quiet.answered && !unverified.is_empty() {
            (Some(Failure::NotVerifiedInstead), unverified.join(" | "))
        } else {
            (None, "quiet".to_string())
        };
        let expected = format!(
            "no warning or error on {}{}{}",
            quiet.topic,
            if quiet.on.is_empty() {
                String::new()
            } else {
                format!(" at {}", quiet.on.join("/"))
            },
            if quiet.answered {
                ", and not 'not verified'"
            } else {
                ""
            }
        );
        self.push(
            format!("quiet:{}", quiet.topic),
            expected,
            actual,
            &quiet.why,
            &quiet.source,
            failure,
            false,
        );
    }

    fn sizing_says_not_verified(&self, quiet: &Quiet) -> bool {
        if !self.topic(&quiet.topic).sizing_answers {
            return false;
        }
        return self.suggestions.iter().any(|suggestion| {
            let on_run = quiet.on.iter().any(|run| run == &text(suggestion, "runId"));
            let sizing = &suggestion["sizing"];
            let any_test = sizing["perTest"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|entry| text(entry, "answer") == "not-verified");
            return on_run && (any_test || text(sizing, "status") == "not-verified");
        });
    }

    fn judge_not_verified(&mut self, quiet: &Quiet) {
        let matches = self.relevant(quiet);
        let unverified: Vec<String> = matches
            .iter()
            .filter(|f| text(f, "severity") == "not-verified")
            .map(describe)
            .collect();
        let others: Vec<String> = matches
            .iter()
            .filter(|f| rank(&text(f, "severity")) > 0)
            .map(describe)
            .collect();
        let loud: Vec<String> = matches
            .iter()
            .filter(|f| rank(&text(f, "severity")) >= 2)
            .map(describe)
            .collect();
        // A verdict next to the not verified is still a verdict on a fact nobody has
        let (failure, actual) = if !loud.is_empty() {
            (Some(Failure::AnsweredWithoutInput), loud.join(" | "))
        } else if !unverified.is_empty() {
            (None, unverified.join(" | "))
        } else if self.sizing_says_not_verified(quiet) {
            (None, "the sizing answers not verified".to_string())
        } else if !others.is_empty() {
            (Some(Failure::AnsweredWithoutInput), others.join(" | "))
        } else {
            (Some(Failure::SilentPass), "no answer at all".to_string())
        };
        let expected = format!("not verified on {} at {}", quiet.topic, quiet.on.join("/"));
        self.push(
            format!("unverified:{}", quiet.topic),
            expected,
            actual,
            &quiet.why,
            &quiet.source,
            failure,
            false,
        );
    }

    fn judge_numbers(&mut self) {
        let case = self.case;
        for check in &case.expected.numbers {
            let place = if check.runs.is_empty() {
                check.port.clone().unwrap_or_default()
            } else {
                check.runs.join("+")
            };
            let expected = format!(
                "{} on {place} within {}..{}",
                check.reading, check.min, check.max
            );
            let reading: Option<f64> = if check.runs.is_empty() {
                let port = check
                    .port
                    .as_deref()
                    .expect("a number check needs runs or a port");
                let (placement, id) = port.split_once('.').expect("placement.port");
                self.flows["ports"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .find(|entry| {
                        entry["port"]["placementId"].as_str() == Some(placement)
                            && entry["port"]["portId"].as_str() == Some(id)
                            && text(entry, "name") == check.reading
                    })
                    .and_then(|entry| entry["value"]["value"].as_f64())
            } else {
                let mut per_run = Vec::new();
                for run in &check.runs {
                    let values: Vec<f64> = self.flows["runs"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|entry| {
                            text(entry, "runId") == *run && text(entry, "name") == check.reading
                        })
                        .filter_map(|entry| entry["value"]["value"].as_f64())
                        .collect();
                    if !values.is_empty() {
                        per_run.push(if check.reading == "voltageDrop" {
                            values.iter().sum()
                        } else {
                            values[0]
                        });
                    }
                }
                if per_run.is_empty() {
                    None
                } else if check.reading == "voltageDrop" {
                    Some(per_run.iter().sum())
                } else {
                    Some(per_run[0])
                }
            };
            let (failure, actual) = match reading {
                None => (Some(Failure::WrongReading), "no reading".to_string()),
                Some(value) => (
                    if value >= check.min && value <= check.max {
                        None
                    } else {
                        Some(Failure::WrongReading)
                    },
                    format!("{value:.3}"),
                ),
            };
            self.push(
                format!("number:{}@{place}", check.reading),
                expected,
                actual,
                &check.why,
                &check.source,
                failure,
                false,
            );
        }
    }

    fn known(&self, finding: &Value) -> bool {
        let e = &self.case.expected;
        let is = |topic: &str, on: &[String]| {
            in_topic(self.topic(topic), finding) && (on.is_empty() || names_any(finding, on))
        };
        return e.flag.iter().any(|f| is(&f.topic, &f.on))
            || e.quiet
                .iter()
                .chain(&e.not_verified)
                .any(|q| is(&q.topic, &q.on))
            || e.tolerate.iter().any(|t| is(&t.topic, &t.on));
    }

    fn known_flag(&self, finding: &Value) -> bool {
        return self
            .case
            .expected
            .flag
            .iter()
            .any(|f| in_topic(self.topic(&f.topic), finding) && names_any(finding, &f.on));
    }

    fn judge_listed_open(&mut self, listed: &Value) {
        let case = self.case;
        for spec in &case.expected.listed_open {
            let (placement, port) = spec.split_once('.').expect("placement.port");
            let is_listed = listed.as_array().into_iter().flatten().any(|entry| {
                text(entry, "placementId") == placement
                    && entry["ports"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .any(|p| text(p, "portId") == port)
            });
            self.push(
                format!("listed-open:{spec}"),
                format!("{spec} is listed as not connected"),
                if is_listed { "listed" } else { "not listed" }.to_string(),
                "It is unfinished, and saying so is the right answer",
                "docs: what isn't connected is no fault and no question",
                if is_listed {
                    None
                } else {
                    Some(Failure::OpenPortNotListed)
                },
                false,
            );
        }
    }

    fn judge_unexpected(&mut self) {
        let mut by_rule: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for finding in &self.findings {
            if rank(&text(finding, "severity")) < 2 || self.known(finding) {
                continue;
            }
            // What follows from an expected finding, by the finding's own word, isn't a second false alarm. Nothing else is let off,
            // and a finding the twin shares counts on both systems.
            let follows_expected = finding["consequenceOf"].as_str().is_some_and(|key| {
                self.findings
                    .iter()
                    .any(|other| text(other, "instanceKey") == key && self.known_flag(other))
            });
            if follows_expected {
                continue;
            }
            by_rule
                .entry(text(finding, "ruleId"))
                .or_default()
                .push(describe(finding));
        }
        for (rule, lines) in by_rule {
            self.push(
                format!("unexpected:{rule}"),
                format!("nothing from {rule}"),
                lines.join(" | "),
                "The system was written without this problem",
                "No finding of this kind was expected",
                Some(Failure::FalseAlarm),
                true,
            );
        }
    }
}

pub fn judge(
    case: &Case,
    topics: &Topics,
    analysis: &Value,
    shared: &BTreeSet<String>,
) -> Vec<Outcome> {
    let mut judge = Judge {
        case,
        topics,
        findings: analysis["findings"].as_array().cloned().unwrap_or_default(),
        suggestions: analysis["suggestions"]
            .as_array()
            .cloned()
            .unwrap_or_default(),
        flows: analysis["flows"].clone(),
        shared,
        outcomes: Vec::new(),
    };
    for flag in &case.expected.flag {
        judge.judge_flag(flag);
    }
    for quiet in &case.expected.quiet {
        judge.judge_quiet(quiet);
    }
    for quiet in &case.expected.not_verified {
        judge.judge_not_verified(quiet);
    }
    judge.judge_numbers();
    judge.judge_listed_open(&analysis["notConnected"]);
    judge.judge_unexpected();
    return judge.outcomes;
}
