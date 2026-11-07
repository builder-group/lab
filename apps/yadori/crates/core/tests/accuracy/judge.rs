//! Compares what the analysis answered with what a case expects. Every comparison is one `Outcome`.

use crate::model::{Case, Flag, Quiet, Topic};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

/// What kind of wrong an answer is. The report keeps these apart, because a missed error and a false alarm cost the
/// owner different things.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Failure {
    MissedError,
    MissedWarning,
    MissedInfo,
    FalseAlarm,
    NotVerifiedButAnswerExists,
    AnsweredWithoutItsInput,
    SilentPass,
    WrongNumber,
    NotDisclosed,
}

#[derive(Debug, Clone)]
pub struct Outcome {
    pub case_id: String,
    pub domain: String,
    pub group: String,
    pub title: String,
    /// `<case>/<kind>:<what>`, the name an ignore entry uses
    pub key: String,
    pub topic: String,
    pub expected: String,
    pub actual: String,
    pub why: String,
    pub source: String,
    pub access: String,
    pub failure: Option<Failure>,
    /// A problem the app doesn't find and says it doesn't look at
    pub is_disclosed_only: bool,
}

fn rank(severity: &str) -> i32 {
    return match severity {
        "error" => 3,
        "warning" => 2,
        "info" => 1,
        _ => 0,
    };
}

fn text(value: &Value, name: &str) -> String {
    return value.get(name).and_then(Value::as_str).unwrap_or_default().to_string();
}

fn describe(finding: &Value) -> String {
    return format!("{} [{}]: {}", text(finding, "severity"), text(finding, "ruleId"), text(finding, "summary"));
}

pub fn finding_in_topic(topic: &Topic, finding: &Value) -> bool {
    let rule = text(finding, "ruleId");
    if !topic.rule_ids.is_empty() {
        return topic.rule_ids.iter().any(|id| id == &rule);
    }
    let hay = format!("{rule} {} {}", text(finding, "title"), text(finding, "summary")).to_lowercase();
    return topic.keywords.iter().any(|word| hay.contains(word));
}

fn line_in_topic(topic: &Topic, line: &Value) -> bool {
    let id = text(line, "id");
    if !topic.not_covered_ids.is_empty() {
        return topic.not_covered_ids.iter().any(|known| known == &id);
    }
    if !topic.rule_ids.is_empty() {
        return false;
    }
    let hay = format!("{id} {} {}", text(line, "what"), text(line, "standard")).to_lowercase();
    return topic.keywords.iter().any(|word| hay.contains(word));
}

fn names(finding: &Value, subject: &str) -> bool {
    for field in ["placementIds", "runIds"] {
        if let Some(list) = finding.get(field).and_then(Value::as_array) {
            if list.iter().any(|id| id.as_str() == Some(subject)) {
                return true;
            }
        }
    }
    return false;
}

struct Judge<'a> {
    case: &'a Case,
    topics: &'a BTreeMap<String, Topic>,
    background: &'a BTreeMap<String, String>,
    findings: Vec<Value>,
    suggestions: Vec<Value>,
    lines: Vec<Value>,
    flows: Value,
    outcomes: Vec<Outcome>,
}

impl Judge<'_> {
    fn topic(&self, name: &str) -> &Topic {
        return self.topics.get(name).unwrap_or_else(|| panic!("{}: no topic `{name}`", self.case.id));
    }

    fn in_topic(&self, topic: &str, subject: Option<&str>) -> Vec<&Value> {
        let topic = self.topic(topic);
        return self
            .findings
            .iter()
            .filter(|finding| finding_in_topic(topic, finding))
            .filter(|finding| subject.is_none_or(|on| names(finding, on)))
            .collect();
    }

    #[allow(clippy::too_many_arguments)]
    fn push(&mut self, key: String, topic: &str, expected: String, actual: String, why: &str, source: Option<&String>, access: Option<&String>, failure: Option<Failure>, is_disclosed_only: bool) {
        self.outcomes.push(Outcome {
            case_id: self.case.id.clone(),
            domain: self.case.domain.clone(),
            group: self.case.group.clone(),
            title: self.case.title.clone(),
            key: format!("{}/{key}", self.case.id),
            topic: topic.to_string(),
            expected,
            actual,
            why: why.to_string(),
            source: source.cloned().unwrap_or_else(|| self.case.source.clone()),
            access: access.cloned().unwrap_or_else(|| self.case.access.clone()),
            failure,
            is_disclosed_only,
        });
    }

    fn judge_flag(&mut self, flag: &Flag) {
        let on = flag.on.as_deref();
        let matches = self.in_topic(&flag.topic, on);
        let everywhere = self.in_topic(&flag.topic, None);
        let answered: Vec<&Value> = matches.iter().copied().filter(|f| rank(&text(f, "severity")) > 0).collect();
        let best = answered.iter().map(|f| rank(&text(f, "severity"))).max().unwrap_or(0);
        let min = rank(&flag.min);
        let is_unverified = matches.iter().any(|f| text(f, "severity") == "not-verified");

        let missed = match flag.min.as_str() {
            "error" => Failure::MissedError,
            "warning" => Failure::MissedWarning,
            _ => Failure::MissedInfo,
        };

        let mut actual = if answered.is_empty() {
            if matches.is_empty() {
                let elsewhere: Vec<String> = everywhere.iter().map(|f| describe(f)).collect();
                if elsewhere.is_empty() {
                    "no finding on this topic".to_string()
                } else {
                    format!("only elsewhere: {}", elsewhere.join(" | "))
                }
            } else {
                matches.iter().map(|f| describe(f)).collect::<Vec<_>>().join(" | ")
            }
        } else {
            answered.iter().map(|f| describe(f)).collect::<Vec<_>>().join(" | ")
        };

        let mut disclosed = false;
        let mut failure = if answered.is_empty() {
            if flag.or_not_covered && self.is_listed(&flag.topic) {
                disclosed = true;
                actual = format!("not found; listed in notCovered ({actual})");
                None
            } else if is_unverified && flag.or_not_verified {
                None
            } else if is_unverified {
                Some(Failure::NotVerifiedButAnswerExists)
            } else {
                Some(missed)
            }
        } else if best < min {
            Some(missed)
        } else if flag.max.as_deref().is_some_and(|max| best > rank(max)) {
            Some(Failure::FalseAlarm)
        } else {
            None
        };

        if failure.is_none() && !disclosed {
            if let Some(expected_value) = flag.value {
                let tolerance = flag.tol.unwrap_or(expected_value.abs() * 0.02);
                let hit = answered.iter().any(|f| deciding(f).is_some_and(|got| (got - expected_value).abs() <= tolerance));
                if !hit {
                    failure = Some(Failure::WrongNumber);
                    actual = format!("deciding number is not {expected_value} ± {tolerance}: {actual}");
                }
            }
        }

        let bound = flag.max.as_ref().map_or(String::new(), |max| format!(", at most {max}"));
        let value = flag.value.map_or(String::new(), |v| format!(", deciding on about {v}"));
        let subject = on.map_or(String::new(), |subject| format!(" on {subject}"));
        let expected = format!("at least {}{bound} on {}{subject}{value}", flag.min, flag.topic);
        let key = format!("flag:{}{}", flag.topic, on.map_or(String::new(), |s| format!("@{s}")));
        self.push(key, &flag.topic, expected, actual, &flag.why, flag.source.as_ref(), flag.access.as_ref(), failure, disclosed);
    }

    fn is_listed(&self, topic: &str) -> bool {
        let topic = self.topic(topic);
        return self.lines.iter().any(|line| line_in_topic(topic, line));
    }

    fn judge_no_flag(&mut self, quiet: &Quiet) {
        let on = quiet.on.as_deref();
        let matches = self.in_topic(&quiet.topic, on);
        let loud: Vec<String> = matches.iter().filter(|f| rank(&text(f, "severity")) >= 2).map(|f| describe(f)).collect();
        let unverified: Vec<String> = matches.iter().filter(|f| text(f, "severity") == "not-verified").map(|f| describe(f)).collect();
        let (failure, actual) = if !loud.is_empty() {
            (Some(Failure::FalseAlarm), loud.join(" | "))
        } else if quiet.answered && !unverified.is_empty() {
            (Some(Failure::NotVerifiedButAnswerExists), unverified.join(" | "))
        } else if quiet.answered && self.sizing_says_not_verified(&quiet.topic) {
            (Some(Failure::NotVerifiedButAnswerExists), "the sizing answers not verified".to_string())
        } else {
            (None, "quiet".to_string())
        };
        let expected = format!("no warning or error on {}{}", quiet.topic, if quiet.answered { ", and a real answer" } else { "" });
        let key = format!("quiet:{}{}", quiet.topic, on.map_or(String::new(), |s| format!("@{s}")));
        self.push(key, &quiet.topic, expected, actual, &quiet.why, quiet.source.as_ref(), quiet.access.as_ref(), failure, false);
    }

    fn sizing_says_not_verified(&self, topic: &str) -> bool {
        let topic = self.topic(topic);
        for suggestion in &self.suggestions {
            let sizing = &suggestion["sizing"];
            if let Some(tests) = sizing["perTest"].as_array() {
                let hit = tests.iter().any(|entry| text(entry, "answer") == "not-verified" && topic.sizing_tests.iter().any(|name| name == &text(entry, "test")));
                if hit {
                    return true;
                }
            }
            if topic.sizing_overall.iter().any(|status| status == &text(sizing, "status")) {
                return true;
            }
            for name in &topic.sizing_statuses {
                if sizing["statuses"][name].as_str() == Some("not-verified") {
                    return true;
                }
            }
        }
        return false;
    }

    fn judge_not_verified(&mut self, quiet: &Quiet) {
        let on = quiet.on.as_deref();
        let matches = self.in_topic(&quiet.topic, on);
        let unverified: Vec<String> = matches.iter().filter(|f| text(f, "severity") == "not-verified").map(|f| describe(f)).collect();
        let others: Vec<String> = matches.iter().filter(|f| rank(&text(f, "severity")) > 0).map(|f| describe(f)).collect();
        let (failure, actual) = if !unverified.is_empty() {
            (None, unverified.join(" | "))
        } else if self.sizing_says_not_verified(&quiet.topic) {
            (None, "the sizing answers not verified".to_string())
        } else if !others.is_empty() {
            (Some(Failure::AnsweredWithoutItsInput), others.join(" | "))
        } else {
            (Some(Failure::SilentPass), "no answer at all".to_string())
        };
        let key = format!("unverified:{}{}", quiet.topic, on.map_or(String::new(), |s| format!("@{s}")));
        let expected = format!("not verified on {}", quiet.topic);
        self.push(key, &quiet.topic, expected, actual, &quiet.why, quiet.source.as_ref(), quiet.access.as_ref(), failure, false);
    }

    fn judge_not_covered(&mut self, quiet: &Quiet) {
        let is_listed = self.is_listed(&quiet.topic);
        let failure = if is_listed { None } else { Some(Failure::NotDisclosed) };
        let actual = if is_listed { "listed" } else { "not in notCovered" }.to_string();
        let expected = format!("{} is listed as not covered", quiet.topic);
        self.push(format!("disclosed:{}", quiet.topic), &quiet.topic, expected, actual, &quiet.why, quiet.source.as_ref(), quiet.access.as_ref(), failure, false);
    }

    fn judge_numbers(&mut self) {
        let case = self.case;
        for check in &case.expected.numbers {
            let place = check.run.as_deref().or(check.port.as_deref()).unwrap_or_default();
            let across = check.minus.as_ref().map_or(String::new(), |other| format!(" less {other}"));
            let expected = format!("{} on {place}{across} within {}..{}", check.reading, check.min, check.max);
            let port_reading = |flows: &Value, port: &str, name: &str| -> Option<(f64, Option<bool>)> {
                let (placement, id) = port.split_once('.').unwrap_or((port, ""));
                let entry = first_reading(&flows["ports"], |entry| entry["port"]["placementId"].as_str() == Some(placement) && entry["port"]["portId"].as_str() == Some(id) && text(entry, "name") == name)?;
                return Some((entry["value"]["value"].as_f64()?, entry["isEstimate"].as_bool()));
            };
            let reading: Option<(f64, Option<bool>)> = match (&check.run, &check.port) {
                (Some(run), _) => {
                    // A two-core run has one reading per conductor. A drop adds up around the loop, a current doesn't.
                    let entries: Vec<&Value> = self.flows["runs"].as_array().into_iter().flatten().filter(|entry| text(entry, "runId") == *run && text(entry, "name") == check.reading).collect();
                    let values: Vec<f64> = entries.iter().filter_map(|entry| entry["value"]["value"].as_f64()).collect();
                    let is_estimate = entries.first().and_then(|entry| entry["isEstimate"].as_bool());
                    if values.is_empty() {
                        None
                    } else if check.reading == "voltageDrop" {
                        Some((values.iter().sum(), is_estimate))
                    } else {
                        Some((values[0], is_estimate))
                    }
                }
                (_, Some(port)) => match (port_reading(&self.flows, port, &check.reading), &check.minus) {
                    (Some((value, is_estimate)), Some(other)) => port_reading(&self.flows, other, &check.reading).map(|(low, _)| (value - low, is_estimate)),
                    (found, _) => found,
                },
                _ => panic!("{}: a number check needs a run or a port", case.id),
            };
            let (failure, actual) = match reading {
                None => (Some(Failure::WrongNumber), "no reading".to_string()),
                Some((value, is_estimate)) => {
                    let in_range = value >= check.min && value <= check.max;
                    let estimate_ok = check.estimate.is_none_or(|want| is_estimate == Some(want));
                    (if in_range && estimate_ok { None } else { Some(Failure::WrongNumber) }, format!("{value:.3}, estimate {is_estimate:?}"))
                }
            };
            self.push(format!("number:{}@{place}", check.reading), &format!("reading-{}", check.reading), expected, actual, &check.why, check.source.as_ref(), check.access.as_ref(), failure, false);
        }
    }

    fn judge_sizing(&mut self) {
        let case = self.case;
        for check in &case.expected.sizing {
            let suggestion = self.suggestions.iter().find(|s| text(s, "kind") == "cable-size" && text(s, "runId") == check.run).cloned();
            let Some(suggestion) = suggestion else {
                self.push(format!("sizing:{}", check.run), "sizing", "a cable-size suggestion".to_string(), "no suggestion for this run".to_string(), &check.why, check.source.as_ref(), check.access.as_ref(), Some(Failure::WrongNumber), false);
                continue;
            };
            let sizing = &suggestion["sizing"];
            let numeric = [
                ("minimumSize", check.minimum_size, sizing["minimumSize"].as_f64()),
                ("suggested", check.suggested, sizing["suggested"].as_f64()),
                ("parallel", check.parallel, sizing["parallel"].as_f64()),
                ("fuse", check.fuse, sizing["fuse"]["rating"].as_f64()),
            ];
            for (name, want, got) in numeric {
                let Some(want) = want else {
                    continue;
                };
                let failure = if got.is_some_and(|value| (value - want).abs() < 1e-6) { None } else { Some(Failure::WrongNumber) };
                self.push(format!("sizing:{}:{name}", check.run), "sizing", format!("{name} {want} on {}", check.run), format!("{got:?}, status {}", text(sizing, "status")), &check.why, check.source.as_ref(), check.access.as_ref(), failure, false);
            }
            if let Some(status) = &check.status {
                let got = text(sizing, "status");
                let failure = if &got == status { None } else { Some(Failure::WrongNumber) };
                self.push(format!("sizing:{}:status", check.run), "sizing", format!("status {status} on {}", check.run), format!("{got}, reason {}", text(sizing, "reason")), &check.why, check.source.as_ref(), check.access.as_ref(), failure, false);
            }
            if let Some(hand_picked) = check.hand_picked {
                let got = suggestion["isHandPicked"].as_bool();
                let failure = if got == Some(hand_picked) { None } else { Some(Failure::WrongNumber) };
                self.push(format!("sizing:{}:handPicked", check.run), "sizing", format!("isHandPicked {hand_picked} on {}", check.run), format!("{got:?}"), &check.why, check.source.as_ref(), check.access.as_ref(), failure, false);
            }
            for assumed in &check.assumes {
                let hay = format!("{} {}", sizing["assumptions"], sizing["flags"]).to_lowercase();
                let failure = if hay.contains(&assumed.to_lowercase()) { None } else { Some(Failure::WrongNumber) };
                self.push(format!("sizing:{}:assumes:{assumed}", check.run), "sizing", format!("names `{assumed}` on {}", check.run), hay.chars().take(300).collect(), &check.why, check.source.as_ref(), check.access.as_ref(), failure, false);
            }
        }
    }

    fn judge_states(&mut self) {
        let case = self.case;
        for check in &case.expected.states {
            if let Some(want) = &check.state {
                let got: Vec<String> = self.flows["devices"].as_array().into_iter().flatten().filter(|d| text(d, "placementId") == check.placement).map(|d| text(d, "state")).collect();
                let failure = if got.iter().any(|state| state.contains(want.as_str())) { None } else { Some(Failure::WrongNumber) };
                self.push(format!("state:{}", check.placement), "device-state", format!("{} is {want}", check.placement), format!("{got:?}"), &check.why, check.source.as_ref(), check.access.as_ref(), failure, false);
            }
            if let Some(want) = &check.network {
                let got: Vec<String> = self.flows["networks"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|n| n["placementIds"].as_array().is_some_and(|ids| ids.iter().any(|id| id.as_str() == Some(&check.placement))))
                    .map(|n| text(n, "status"))
                    .collect();
                let failure = if got.iter().any(|status| status == want) { None } else { Some(Failure::WrongNumber) };
                self.push(format!("network:{}", check.placement), "network-state", format!("network of {} is {want}", check.placement), format!("{got:?}"), &check.why, check.source.as_ref(), check.access.as_ref(), failure, false);
            }
        }
    }

    fn judge_unexpected(&mut self) {
        let case = self.case;
        let policy = case.expected.unexpected.clone().unwrap_or_else(|| {
            let strict = matches!(case.group.as_str(), "known-good" | "adversarial");
            return if strict { "errors-and-warnings" } else { "errors" }.to_string();
        });
        let floor = if policy == "errors" { 3 } else { 2 };

        let mut known = BTreeSet::new();
        for flag in &case.expected.flag {
            known.insert(flag.topic.clone());
        }
        for quiet in &case.expected.no_flag {
            known.insert(quiet.topic.clone());
        }
        for allowed in &case.expected.tolerate {
            known.insert(allowed.topic.clone());
        }

        let mut by_rule: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for finding in &self.findings {
            if rank(&text(finding, "severity")) < floor || self.background.contains_key(&text(finding, "ruleId")) {
                continue;
            }
            let is_known = known.iter().any(|topic| finding_in_topic(self.topic(topic), finding));
            if !is_known {
                by_rule.entry(text(finding, "ruleId")).or_default().push(describe(finding));
            }
        }
        for (rule, lines) in by_rule {
            let source = "No finding of this kind was expected for this system".to_string();
            self.push(format!("unexpected:{rule}"), &format!("rule:{rule}"), format!("nothing from {rule}"), lines.join(" | "), "The system was written without this problem", Some(&source), Some(&"derived".to_string()), Some(Failure::FalseAlarm), false);
        }
    }
}

fn first_reading<'a>(list: &'a Value, predicate: impl Fn(&Value) -> bool) -> Option<&'a Value> {
    return list.as_array()?.iter().find(|entry| predicate(entry));
}

fn deciding(finding: &Value) -> Option<f64> {
    return finding["working"]["deciding"]["value"].as_f64();
}

pub fn judge(case: &Case, topics: &BTreeMap<String, Topic>, background: &BTreeMap<String, String>, analysis: &Value) -> Vec<Outcome> {
    let mut judge = Judge {
        case,
        topics,
        background,
        findings: analysis["findings"].as_array().cloned().unwrap_or_default(),
        suggestions: analysis["suggestions"].as_array().cloned().unwrap_or_default(),
        lines: analysis["notCovered"].as_array().cloned().unwrap_or_default(),
        flows: analysis["flows"].clone(),
        outcomes: Vec::new(),
    };
    for flag in &case.expected.flag {
        judge.judge_flag(flag);
    }
    for quiet in &case.expected.no_flag {
        judge.judge_no_flag(quiet);
    }
    for quiet in &case.expected.not_verified {
        judge.judge_not_verified(quiet);
    }
    for quiet in &case.expected.not_covered {
        judge.judge_not_covered(quiet);
    }
    judge.judge_numbers();
    judge.judge_sizing();
    judge.judge_states();
    judge.judge_unexpected();
    return judge.outcomes;
}

/// Words the app must never use about a system: its best answer is that the checks it could run were met
pub fn claims_of_safety(analysis: &Value) -> Vec<String> {
    let mut claims = Vec::new();
    for list in ["findings", "suggestions"] {
        for entry in analysis[list].as_array().into_iter().flatten() {
            let line = format!("{} {}", text(entry, "title"), text(entry, "summary")).to_lowercase();
            for phrase in ["is safe", "are safe", "safe to use", "safely", "no problems", "all good"] {
                if line.contains(phrase) {
                    claims.push(line.clone());
                }
            }
        }
    }
    return claims;
}
