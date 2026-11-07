//! Van systems built only from real catalog parts, with expected answers written from the sources rather than from the
//! rules. It measures the checks: `write_result` runs them and writes a scored report. It is not a gate, and its
//! expected answers include ones the checks are known to miss. `../README.md` says how to read it.
//!
//! The tests that always run hold the cases to their own rules: every part comes from a pack with no facts added or
//! changed, and every system loads.

#[path = "../accuracy/judge.rs"]
#[allow(dead_code)]
mod judge;
#[path = "../accuracy/model.rs"]
#[allow(dead_code)]
mod model;

mod systems;

use judge::{Failure, Outcome};
use model::{Case, Tolerate, Topic};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::fs;
use systems::{catalog_dir, load_cases, load_catalog, load_pack, no_longer_load, project, read_json, Catalog, PACKS};
use yadori_core::{analyze, Pack};

/// The ports a case names must exist on the real part, and the part must arrive with no facts added
fn case_problems(case: &Case, catalog: &Catalog) -> Vec<String> {
    let mut problems = Vec::new();
    let system = &case.system;
    if system.circuit.is_some() || system.ac_out.is_some() || system.extra_pack.is_some() || !system.pipes.is_empty() {
        problems.push("uses a shorthand or a pack of its own".to_string());
    }
    for (placement, part) in &system.parts {
        if !part.facts.is_empty() || !part.ports.is_empty() || !part.without_ports.is_empty() {
            problems.push(format!("{placement}: changes a real part"));
        }
        if !catalog.parts.contains_key(&part.template) {
            problems.push(format!("{placement}: `{}` isn't in a pack", part.template));
        }
    }
    let port_known = |spec: &str| -> bool {
        let Some((placement, port)) = spec.split_once('.') else {
            return false;
        };
        let Some(part) = system.parts.get(placement) else {
            return false;
        };
        let Some((definition, _)) = catalog.parts.get(&part.template) else {
            return false;
        };
        return definition["ports"].as_array().is_some_and(|ports| ports.iter().any(|known| known["id"].as_str() == Some(port)));
    };
    let mut specs: Vec<&String> = Vec::new();
    for joint in &system.joints {
        specs.extend(joint.iter());
    }
    for run in &system.runs {
        specs.push(&run.a);
        specs.push(&run.b);
        for pair in &run.also {
            specs.extend(pair.iter());
        }
        match &run.cable {
            Some(material) if catalog.parts.get(material).is_some_and(|(definition, _)| !definition["material"].is_null()) => {}
            Some(material) => problems.push(format!("`{material}` isn't a catalog material")),
            None => problems.push(format!("{} to {}: a run has no material", run.a, run.b)),
        }
    }
    for spec in specs {
        if !port_known(spec) {
            problems.push(format!("no port `{spec}`"));
        }
    }
    return problems;
}

#[test]
fn the_cases_are_sound() {
    let packs: Vec<Pack> = PACKS.iter().map(|name| load_pack(name)).collect();
    let catalog = load_catalog(&packs);
    let cases = load_cases();
    let topics: BTreeMap<String, Topic> = read_json(&catalog_dir().join("topics.json"));
    assert!(cases.len() >= 40, "only {} systems", cases.len());
    let mut seen = BTreeSet::new();
    let mut problems = Vec::new();
    let retired = no_longer_load();
    for case in &cases {
        assert!(seen.insert(case.id.clone()), "{} appears twice", case.id);
        for problem in case_problems(case, &catalog).into_iter().filter(|_| !retired.contains_key(&case.id)) {
            problems.push(format!("{}: {problem}", case.id));
        }
        let e = &case.expected;
        if e.flag.len() + e.no_flag.len() + e.not_verified.len() + e.not_covered.len() == 0 {
            problems.push(format!("{}: expects nothing", case.id));
        }
        if !["read", "read-part", "second-hand", "not-read", "derived"].contains(&case.access.as_str()) {
            problems.push(format!("{}: bad access", case.id));
        }
        let named = e.flag.iter().map(|f| &f.topic).chain(e.no_flag.iter().chain(&e.not_verified).chain(&e.not_covered).map(|q| &q.topic)).chain(e.tolerate.iter().map(|t| &t.topic));
        for topic in named {
            if !topics.contains_key(topic) {
                problems.push(format!("{}: no topic `{topic}`", case.id));
            }
        }
    }
    assert!(problems.is_empty(), "{} problems:\n{}", problems.len(), problems.join("\n"));
}

#[test]
fn every_system_loads() {
    let packs: Vec<Pack> = PACKS.iter().map(|name| load_pack(name)).collect();
    let catalog = load_catalog(&packs);
    let mut problems = Vec::new();
    let retired = no_longer_load();
    for case in load_cases() {
        match project(&case, &catalog) {
            Err(problem) if !retired.contains_key(&case.id) => problems.push(format!("{}: {problem}", case.id)),
            Ok(_) if retired.contains_key(&case.id) => problems.push(format!("{}: loads again, so it comes off no-longer-load.json", case.id)),
            _ => {}
        }
    }
    assert!(problems.is_empty(), "{} systems don't load:\n{}", problems.len(), problems.join("\n"));
}

fn text(value: &Value, name: &str) -> String {
    return value.get(name).and_then(Value::as_str).unwrap_or_default().to_string();
}

fn failure_name(failure: Failure) -> &'static str {
    return match failure {
        Failure::MissedError => "missed error",
        Failure::MissedWarning => "missed warning",
        Failure::MissedInfo => "missed info",
        Failure::FalseAlarm => "false alarm",
        Failure::NotVerifiedButAnswerExists => "not verified where an answer exists",
        Failure::AnsweredWithoutItsInput => "answered without its input",
        Failure::SilentPass => "silent pass",
        Failure::WrongNumber => "wrong number",
        Failure::NotDisclosed => "not disclosed",
    };
}

fn one_line(text: &str) -> String {
    return text.replace('\n', " ").replace('|', "/");
}

struct Answered {
    case_id: String,
    title: String,
    group: String,
    outcomes: Vec<Outcome>,
    analysis: Value,
}

fn render(results: &[Answered], topics_path: &str) -> String {
    let outcomes: Vec<&Outcome> = results.iter().flat_map(|r| r.outcomes.iter()).collect();
    let written: Vec<&&Outcome> = outcomes.iter().filter(|o| !o.key.contains("/unexpected:")).collect();
    let fully = results.iter().filter(|r| r.outcomes.iter().all(|o| o.failure.is_none())).count();
    let passed = written.iter().filter(|o| o.failure.is_none()).count();
    let count = |kind: Failure| outcomes.iter().filter(|o| o.failure == Some(kind)).count();

    let mut out = String::new();
    let _ = writeln!(out, "# Catalog suite result\n\nWritten by the runner, unedited. Topics: `{topics_path}`.\n");
    let _ = writeln!(out, "| Measure | Number |\n| --- | --- |");
    let _ = writeln!(out, "| Systems | {} |", results.len());
    let _ = writeln!(out, "| Systems fully correct | {fully} |");
    let _ = writeln!(out, "| Expectations written | {} |", written.len());
    let _ = writeln!(out, "| Expectations correct | {passed} |");
    for kind in [Failure::MissedError, Failure::MissedWarning, Failure::MissedInfo, Failure::FalseAlarm, Failure::NotVerifiedButAnswerExists, Failure::AnsweredWithoutItsInput, Failure::SilentPass, Failure::WrongNumber, Failure::NotDisclosed] {
        let _ = writeln!(out, "| {} | {} |", failure_name(kind), count(kind));
    }
    let unexpected = outcomes.iter().filter(|o| o.key.contains("/unexpected:")).count();
    let _ = writeln!(out, "| of the false alarms, findings no expectation named | {unexpected} |");

    let mut by_rule: BTreeMap<String, (usize, usize, String)> = BTreeMap::new();
    let mut severities: BTreeMap<String, usize> = BTreeMap::new();
    let mut sizing: BTreeMap<String, usize> = BTreeMap::new();
    for result in results {
        for finding in result.analysis["findings"].as_array().into_iter().flatten() {
            let severity = text(finding, "severity");
            *severities.entry(severity.clone()).or_default() += 1;
            let entry = by_rule.entry(text(finding, "ruleId")).or_default();
            if severity == "not-verified" {
                entry.0 += 1;
                if entry.2.is_empty() {
                    entry.2 = text(finding, "summary");
                }
            } else {
                entry.1 += 1;
            }
        }
        for suggestion in result.analysis["suggestions"].as_array().into_iter().flatten() {
            let status = suggestion["sizing"]["status"].as_str().unwrap_or("none").to_string();
            *sizing.entry(status).or_default() += 1;
        }
    }

    let _ = writeln!(out, "\n## Findings by severity, across all systems\n");
    for (severity, total) in &severities {
        let _ = writeln!(out, "- {severity}: {total}");
    }
    let _ = writeln!(out, "\n## Sizing answers, across all systems\n");
    for (status, total) in &sizing {
        let _ = writeln!(out, "- {status}: {total}");
    }

    let _ = writeln!(out, "\n## Every failure\n");
    for kind in [Failure::MissedError, Failure::FalseAlarm, Failure::NotVerifiedButAnswerExists, Failure::MissedWarning, Failure::MissedInfo, Failure::AnsweredWithoutItsInput, Failure::SilentPass, Failure::WrongNumber, Failure::NotDisclosed] {
        let list: Vec<&&Outcome> = outcomes.iter().filter(|o| o.failure == Some(kind)).collect();
        if list.is_empty() {
            continue;
        }
        let _ = writeln!(out, "### {} ({})\n", failure_name(kind), list.len());
        for outcome in list {
            let _ = writeln!(out, "- `{}`\n  - expected: {}\n  - answered: {}\n  - why: {}\n  - source: {} ({})", outcome.key, outcome.expected, one_line(&outcome.actual), one_line(&outcome.why), outcome.source, outcome.access);
        }
        let _ = writeln!(out);
    }

    let _ = writeln!(out, "## By rule: not verified and answered, across all systems\n");
    let _ = writeln!(out, "| Rule | Not verified | Answered | First not-verified wording |\n| --- | --- | --- | --- |");
    for (rule, (unverified, answered, wording)) in &by_rule {
        let _ = writeln!(out, "| `{rule}` | {unverified} | {answered} | {} |", one_line(wording));
    }

    let _ = writeln!(out, "\n## Each system\n");
    for result in results {
        let correct = result.outcomes.iter().filter(|o| o.failure.is_none()).count();
        let _ = writeln!(out, "### {} ({}, {correct}/{})\n\n{}\n", result.case_id, result.group, result.outcomes.len(), result.title);
        for outcome in &result.outcomes {
            let mark = outcome.failure.map_or("ok".to_string(), |failure| failure_name(failure).to_uppercase());
            let _ = writeln!(out, "- {mark}: {} -> {}", outcome.expected, one_line(&outcome.actual));
        }
        let _ = writeln!(out, "\nAll findings:\n");
        for finding in result.analysis["findings"].as_array().into_iter().flatten() {
            let _ = writeln!(out, "- {} `{}` {} {}: {}", text(finding, "severity"), text(finding, "ruleId"), finding["placementIds"], finding["runIds"], one_line(&text(finding, "summary")));
        }
        let lines: Vec<String> = result.analysis["notCovered"].as_array().into_iter().flatten().map(|line| text(line, "id")).collect();
        let _ = writeln!(out, "\nNot covered: {}\n", lines.join(", "));
    }
    return out;
}

/// One of the suite's own mistakes, with the source wording that shows it. Applied only when asked, so the expected
/// answers stay as written.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Correction {
    /// A case ID, or `*` for all of them
    case: String,
    /// `tolerate`, `remove`, `lower` or `set-on`
    op: String,
    /// `flag:topic`, `quiet:topic` or `unverified:topic`, with `@subject` if the expectation has one
    #[serde(default)]
    key: Option<String>,
    #[serde(default)]
    topic: Option<String>,
    #[serde(default)]
    min: Option<String>,
    #[serde(default)]
    on: Option<String>,
    why: String,
}

fn named(kind: &str, topic: &str, on: Option<&String>) -> String {
    return format!("{kind}:{topic}{}", on.map_or(String::new(), |subject| format!("@{subject}")));
}

fn apply_corrections(case: &mut Case, corrections: &[Correction]) {
    for correction in corrections.iter().filter(|c| c.case == "*" || c.case == case.id) {
        let key = correction.key.as_deref().unwrap_or_default();
        let e = &mut case.expected;
        let before = e.flag.len() + e.no_flag.len() + e.not_verified.len();
        match correction.op.as_str() {
            "tolerate" => e.tolerate.push(Tolerate { topic: correction.topic.clone().expect("a topic"), why: correction.why.clone() }),
            "remove" => {
                e.flag.retain(|f| named("flag", &f.topic, f.on.as_ref()) != key);
                e.no_flag.retain(|q| named("quiet", &q.topic, q.on.as_ref()) != key);
                e.not_verified.retain(|q| named("unverified", &q.topic, q.on.as_ref()) != key);
                assert!(e.flag.len() + e.no_flag.len() + e.not_verified.len() < before, "{}: nothing to remove at {key}", case.id);
            }
            "lower" => {
                let flag = e.flag.iter_mut().find(|f| named("flag", &f.topic, f.on.as_ref()) == key).unwrap_or_else(|| panic!("{}: no {key}", case.id));
                flag.min = correction.min.clone().expect("a min");
            }
            "set-on" => {
                let on = correction.on.clone().expect("a subject");
                if let Some(flag) = e.flag.iter_mut().find(|f| named("flag", &f.topic, f.on.as_ref()) == key) {
                    flag.on = Some(on);
                } else if let Some(quiet) = e.no_flag.iter_mut().find(|q| named("quiet", &q.topic, q.on.as_ref()) == key) {
                    quiet.on = Some(on);
                } else {
                    panic!("{}: no {key}", case.id);
                }
            }
            other => panic!("unknown correction `{other}`"),
        }
    }
}

/// Runs the checks and writes the scored result under the build folder, or to `YADORI_CATALOG_OUT` if set.
/// `YADORI_CATALOG_TOPICS` is the topics file to judge with, `topics.json` unless set, and `YADORI_CATALOG_CORRECTIONS` a
/// file of the suite's own mistakes to take out, such as `corrections.json`.
#[test]
#[ignore = "runs the checks and writes a report"]
fn write_result() {
    let packs: Vec<Pack> = PACKS.iter().map(|name| load_pack(name)).collect();
    let catalog = load_catalog(&packs);
    let topics_file = std::env::var("YADORI_CATALOG_TOPICS").unwrap_or_else(|_| "topics.json".to_string());
    let topics: BTreeMap<String, Topic> = read_json(&catalog_dir().join(&topics_file));
    let background = BTreeMap::new();
    let corrections: Vec<Correction> = std::env::var("YADORI_CATALOG_CORRECTIONS").map_or(Vec::new(), |file| read_json(&catalog_dir().join(file)));
    let mut results = Vec::new();
    let retired = no_longer_load();
    for mut case in load_cases().into_iter().filter(|case| !retired.contains_key(&case.id)) {
        apply_corrections(&mut case, &corrections);
        let project = project(&case, &catalog).unwrap_or_else(|problem| panic!("{}: {problem}", case.id));
        let analysis = serde_json::to_value(analyze(&project, &packs)).unwrap();
        let outcomes = judge::judge(&case, &topics, &background, &analysis);
        results.push(Answered {
            case_id: case.id.clone(),
            title: case.title.clone(),
            group: case.group.clone(),
            outcomes,
            analysis,
        });
    }
    let text = render(&results, &topics_file);
    let path = std::env::var("YADORI_CATALOG_OUT").map_or_else(
        |_| {
            let dir = std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join("accuracy-reports/accuracy-catalog");
            fs::create_dir_all(&dir).unwrap();
            dir.join("result.md")
        },
        std::path::PathBuf::from,
    );
    fs::write(&path, text).unwrap();
    println!("wrote {}", path.display());
}
