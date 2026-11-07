//! A third blind test of the checks. Its value is the number in `first-run.md`, not a green test.
//!
//! Nothing here fails because a check gave a wrong answer. `the_cases_are_sound` and `every_system_loads` hold the cases to
//! their own rules without showing any finding. `write_first_run` runs the checks once, scores them next to a checker that
//! returns nothing and one that answers not verified on everything, and refuses to overwrite an earlier first run.
//! `write_corrected_run` shows both columns, with the suite's own mistakes from `corrections.json` taken out.
//! `write_after_fixes` scores the fixed checks the same way, as a new file, and isn't blind.

mod judge;
mod model;
mod systems;

use judge::{
    describe, failure_name, gives_value, identity, in_topic, judge, names_any, rank,
    severity_is_right, text, Failure, Outcome, ALL_FAILURES,
};
use model::{Case, Flag, Quiet, Tolerate, Topic, Topics};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::fs;
use systems::{blind_dir, load_cases, load_catalog, load_pack, project, read_json, Catalog, PACKS};
use yadori_core::{analyze, Pack};

const GROUPS: [&str; 6] = [
    "with",
    "without",
    "known-good",
    "adversarial",
    "missing-data",
    "half-drawn",
];

fn load_all() -> (Vec<Pack>, Catalog, Vec<Case>, Topics) {
    let packs: Vec<Pack> = PACKS.iter().map(|name| load_pack(name)).collect();
    let catalog = load_catalog(&packs);
    let cases = load_cases();
    let topics: Topics = read_json(&blind_dir().join("topics.json"));
    return (packs, catalog, cases, topics);
}

fn case_problems(case: &Case, catalog: &Catalog, topics: &Topics) -> Vec<String> {
    let mut problems = Vec::new();
    let system = &case.system;
    for (placement, part) in &system.parts {
        if !catalog.parts.contains_key(part) {
            problems.push(format!("{placement}: `{part}` isn't in a pack"));
        }
    }
    let port_known = |spec: &str| -> bool {
        let Some((placement, port)) = spec.split_once('.') else {
            return false;
        };
        let Some((definition, _)) = system
            .parts
            .get(placement)
            .and_then(|part| catalog.parts.get(part))
        else {
            return false;
        };
        return definition["ports"]
            .as_array()
            .is_some_and(|ports| ports.iter().any(|known| known["id"].as_str() == Some(port)));
    };
    let mut specs: Vec<&String> = Vec::new();
    for joint in &system.joints {
        specs.extend(joint.iter());
    }
    let mut run_ids = BTreeSet::new();
    for run in &system.runs {
        if !run_ids.insert(run.id.clone()) {
            problems.push(format!("run `{}` appears twice", run.id));
        }
        specs.push(&run.a);
        specs.push(&run.b);
        for pair in &run.also {
            specs.extend(pair.iter());
        }
        if let Some(material) = &run.cable {
            if !catalog
                .parts
                .get(material)
                .is_some_and(|(definition, _)| !definition["material"].is_null())
            {
                problems.push(format!("`{material}` isn't a catalog material"));
            }
        }
    }
    for spec in specs {
        if !port_known(spec) {
            problems.push(format!("no port `{spec}`"));
        }
    }
    let known_subject =
        |subject: &String| system.parts.contains_key(subject) || run_ids.contains(subject);
    for name in system.on.iter().chain(&system.open) {
        if !system.parts.contains_key(name) {
            problems.push(format!("scenario names `{name}`, not a placement"));
        }
    }
    let e = &case.expected;
    if e.flag.len() + e.quiet.len() + e.not_verified.len() == 0 {
        problems.push("expects nothing".to_string());
    }
    for flag in &e.flag {
        if flag.on.is_empty() {
            problems.push(format!("flag {} names no subject", flag.topic));
        }
        for subject in flag.on.iter().filter(|s| !known_subject(s)) {
            problems.push(format!(
                "flag {} names `{subject}`, not in the system",
                flag.topic
            ));
        }
        let words = flag.quote.split_whitespace().count();
        if words == 0 || words >= 15 {
            problems.push(format!("flag {}: quote has {words} words", flag.topic));
        }
        if flag.why.is_empty() || flag.source.is_empty() {
            problems.push(format!("flag {}: no why or source", flag.topic));
        }
        if !["error", "warning"].contains(&flag.severity.as_str()) {
            problems.push(format!("flag {}: severity {}", flag.topic, flag.severity));
        }
        if !topics.contains_key(&flag.topic) {
            problems.push(format!("no topic `{}`", flag.topic));
        }
    }
    for quiet in e.quiet.iter().chain(&e.not_verified) {
        for subject in quiet.on.iter().filter(|s| !known_subject(s)) {
            problems.push(format!(
                "expectation on {} names `{subject}`, not in the system",
                quiet.topic
            ));
        }
        if !topics.contains_key(&quiet.topic) {
            problems.push(format!("no topic `{}`", quiet.topic));
        }
        if quiet.why.is_empty() || quiet.source.is_empty() {
            problems.push(format!("{}: no why or source", quiet.topic));
        }
    }
    for tolerate in &e.tolerate {
        if !topics.contains_key(&tolerate.topic) {
            problems.push(format!("no topic `{}`", tolerate.topic));
        }
        if tolerate.on.is_empty() {
            problems.push(format!("tolerate {} names no subject", tolerate.topic));
        }
        for subject in tolerate.on.iter().filter(|s| !known_subject(s)) {
            problems.push(format!("tolerate {} names `{subject}`", tolerate.topic));
        }
    }
    for not_verified in &e.not_verified {
        if not_verified.on.is_empty() {
            problems.push(format!(
                "not verified on {} names no subject",
                not_verified.topic
            ));
        }
    }
    return problems;
}

/// Every `placement.port` no run or joint is on
fn open_ports(case: &Case, catalog: &Catalog) -> BTreeSet<String> {
    let mut wired: BTreeSet<&String> = BTreeSet::new();
    for joint in &case.system.joints {
        wired.extend(joint.iter());
    }
    for run in &case.system.runs {
        wired.insert(&run.a);
        wired.insert(&run.b);
        for pair in &run.also {
            wired.extend(pair.iter());
        }
    }
    let mut open = BTreeSet::new();
    for (placement, part) in &case.system.parts {
        let Some((definition, _)) = catalog.parts.get(part) else {
            continue;
        };
        for port in definition["ports"].as_array().into_iter().flatten() {
            let spec = format!("{placement}.{}", text(port, "id"));
            if !wired.contains(&spec) {
                open.insert(spec);
            }
        }
    }
    return open;
}

/// A port a finished system may leave open: a data or signal socket nothing needs, a spare way on something that distributes,
/// a vent or a capped opening, or an inlet that takes a hose from outside
fn may_stay_open(case: &Case, catalog: &Catalog, spec: &str) -> bool {
    let (placement, id) = spec.split_once('.').expect("placement.port");
    let part = &case.system.parts[placement];
    let (definition, _) = &catalog.parts[part];
    let port = definition["ports"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|p| text(p, "id") == id)
        .expect("a real port");
    let kind = text(port, "kind");
    if [
        "signal-wire",
        "ve-direct",
        "ve-bus",
        "ve-can",
        "usb",
        "ethernet",
    ]
    .contains(&kind.as_str())
    {
        return true;
    }
    let purpose = port["facts"]["purpose"]["value"]
        .as_str()
        .unwrap_or_default();
    if ["vent", "capped", "inlet"].contains(&purpose) {
        return true;
    }
    let category = text(definition, "category");
    return ["busbar", "distribution", "manifold"].contains(&category.as_str());
}

/// What a pair's two systems don't share
fn differences(a: &model::System, b: &model::System) -> Vec<String> {
    let mut out = Vec::new();
    for (placement, part) in &a.parts {
        match b.parts.get(placement) {
            Some(other) if other == part => {}
            Some(other) => out.push(format!("{placement}: {part} with, {other} without")),
            None => out.push(format!("{placement} ({part}) only with")),
        }
    }
    for (placement, part) in &b.parts {
        if !a.parts.contains_key(placement) {
            out.push(format!("{placement} ({part}) only without"));
        }
    }
    let run_text = |run: &model::RunSpec| {
        format!(
            "{}: {} to {} on {:?}, {:?} m, also {:?}, {:?}",
            run.id,
            run.a,
            run.b,
            run.cable,
            run.m,
            run.also,
            run.conditions
                .as_ref()
                .map(|c| serde_json::to_string(c).unwrap())
        )
    };
    let runs_a: BTreeSet<String> = a.runs.iter().map(run_text).collect();
    let runs_b: BTreeSet<String> = b.runs.iter().map(run_text).collect();
    out.extend(
        runs_a
            .difference(&runs_b)
            .map(|r| format!("run only with: {r}")),
    );
    out.extend(
        runs_b
            .difference(&runs_a)
            .map(|r| format!("run only without: {r}")),
    );
    let joints_a: BTreeSet<&[String; 2]> = a.joints.iter().collect();
    let joints_b: BTreeSet<&[String; 2]> = b.joints.iter().collect();
    out.extend(
        joints_a
            .difference(&joints_b)
            .map(|j| format!("joint only with: {} to {}", j[0], j[1])),
    );
    out.extend(
        joints_b
            .difference(&joints_a)
            .map(|j| format!("joint only without: {} to {}", j[0], j[1])),
    );
    if a.on != b.on {
        out.push(format!("on: {:?} with, {:?} without", a.on, b.on));
    }
    if a.open != b.open {
        out.push(format!("open: {:?} with, {:?} without", a.open, b.open));
    }
    return out;
}

#[test]
fn the_cases_are_sound() {
    let (_, catalog, cases, topics) = load_all();
    let mut problems = Vec::new();
    let mut seen = BTreeSet::new();
    for case in &cases {
        if !seen.insert(case.id.clone()) {
            problems.push(format!("{} appears twice", case.id));
        }
        if !GROUPS.contains(&case.group.as_str()) {
            problems.push(format!("{}: group {}", case.id, case.group));
        }
        for problem in case_problems(case, &catalog, &topics) {
            problems.push(format!("{}: {problem}", case.id));
        }
    }
    let count = |group: &str| cases.iter().filter(|c| c.group == group).count();
    assert!(
        count("with") >= 30 && count("with") == count("without"),
        "pairs: {} with, {} without",
        count("with"),
        count("without")
    );
    for case in cases.iter().filter(|c| c.group == "with") {
        let pair = case
            .pair
            .as_deref()
            .unwrap_or_else(|| panic!("{}: no pair", case.id));
        let other = cases
            .iter()
            .find(|c| c.group == "without" && c.pair.as_deref() == Some(pair))
            .unwrap_or_else(|| panic!("{pair}: no without"));
        if case.expected.flag.is_empty() {
            problems.push(format!("{pair}: `with` flags nothing"));
        }
        let differs = differences(&case.system, &other.system);
        if differs.is_empty() || differs.len() > 8 {
            problems.push(format!("{pair}: the two differ in {} ways", differs.len()));
        }
        for flag in &case.expected.flag {
            if !other
                .expected
                .quiet
                .iter()
                .any(|q| q.topic == flag.topic && !q.on.is_empty())
            {
                problems.push(format!(
                    "{pair}: `without` doesn't expect {} quiet on a subject",
                    flag.topic
                ));
            }
        }
    }
    assert!(
        count("known-good") >= 12,
        "{} good systems",
        count("known-good")
    );
    for case in cases.iter().filter(|c| c.group == "known-good") {
        let parts = case.system.parts.len();
        assert!((5..=40).contains(&parts), "{}: {parts} parts", case.id);
        if case.expected.numbers.is_empty() {
            problems.push(format!(
                "{}: known-good with no reading to get right",
                case.id
            ));
        }
        for port in open_ports(case, &catalog) {
            match case.system.open_ports.get(&port) {
                None => problems.push(format!("{}: {port} is open and no one says why", case.id)),
                Some(_) if !may_stay_open(case, &catalog, &port) => {
                    problems.push(format!("{}: {port} can't be left open", case.id));
                }
                Some(_) => {}
            }
        }
    }
    for case in &cases {
        let open = open_ports(case, &catalog);
        for port in case.system.open_ports.keys() {
            if !open.contains(port) {
                problems.push(format!("{}: {port} is declared open and is wired", case.id));
            }
        }
    }
    assert!(
        count("adversarial") >= 10,
        "{} adversarial",
        count("adversarial")
    );
    assert!(
        count("missing-data") >= 8,
        "{} missing data",
        count("missing-data")
    );
    assert!(
        count("half-drawn") >= 5,
        "{} half drawn",
        count("half-drawn")
    );
    for case in cases.iter().filter(|c| c.group == "half-drawn") {
        if case.expected.flag.is_empty() || case.expected.listed_open.is_empty() {
            problems.push(format!(
                "{}: a half-drawn system needs a fault and an open port",
                case.id
            ));
        }
        let open = open_ports(case, &catalog);
        for port in &case.expected.listed_open {
            if !open.contains(port) {
                problems.push(format!("{}: {port} isn't open", case.id));
            }
        }
    }
    for case in cases.iter().filter(|c| c.group == "missing-data") {
        if case.expected.not_verified.is_empty() {
            problems.push(format!("{}: expects no not verified", case.id));
        }
    }
    for case in cases.iter().filter(|c| c.group == "without") {
        if case.expected.numbers.is_empty() && case.domain != "gas" {
            problems.push(format!(
                "{}: a checker that returns nothing would pass",
                case.id
            ));
        }
    }
    let flags: Vec<&Flag> = cases.iter().flat_map(|c| &c.expected.flag).collect();
    let valued = flags.iter().filter(|f| f.value.is_some()).count();
    assert!(
        valued * 100 >= flags.len() * 40,
        "{valued} of {} flags check a figure",
        flags.len()
    );
    assert!(
        problems.is_empty(),
        "{} problems:\n{}",
        problems.len(),
        problems.join("\n")
    );
}

#[test]
fn every_system_loads() {
    let (_, catalog, cases, _) = load_all();
    let problems: Vec<String> = cases
        .iter()
        .filter_map(|case| {
            project(case, &catalog)
                .err()
                .map(|problem| format!("{}: {problem}", case.id))
        })
        .collect();
    assert!(
        problems.is_empty(),
        "{} systems don't load:\n{}",
        problems.len(),
        problems.join("\n")
    );
}

fn one_line(text: &str) -> String {
    return text.replace('\n', " ").replace('|', "/");
}

/// A checker that returns nothing
fn null_answer() -> Value {
    return json!({ "findings": [], "suggestions": [], "notCovered": [], "flows": { "runs": [], "ports": [], "devices": [], "networks": [] } });
}

/// A checker that answers not verified on everything, for every rule, naming everything
fn all_unverified_answer(case: &Case, rule_ids: &[String]) -> Value {
    let placements: Vec<&String> = case.system.parts.keys().collect();
    let runs: Vec<&String> = case.system.runs.iter().map(|r| &r.id).collect();
    let findings: Vec<Value> = rule_ids.iter().map(|id| json!({ "ruleId": id, "severity": "not-verified", "summary": "", "placementIds": placements, "runIds": runs, "working": {}, "consequenceOf": null })).collect();
    return json!({ "findings": findings, "suggestions": [], "notCovered": [], "flows": { "runs": [], "ports": [], "devices": [], "networks": [] } });
}

#[derive(Clone)]
struct Scored {
    case: Case,
    outcomes: Vec<Outcome>,
}

fn pair_shared(
    cases: &[Case],
    analyses: &BTreeMap<String, Value>,
) -> BTreeMap<String, BTreeSet<String>> {
    let mut shared = BTreeMap::new();
    for case in cases.iter().filter(|c| c.group == "with") {
        let other = cases
            .iter()
            .find(|c| c.group == "without" && c.pair == case.pair)
            .expect("a pair");
        let set: BTreeSet<String> = analyses[&other.id]["findings"]
            .as_array()
            .into_iter()
            .flatten()
            .map(identity)
            .collect();
        shared.insert(case.id.clone(), set);
    }
    return shared;
}

fn score(cases: &[Case], topics: &Topics, analyses: &BTreeMap<String, Value>) -> Vec<Scored> {
    let shared = pair_shared(cases, analyses);
    let none = BTreeSet::new();
    return cases
        .iter()
        .map(|case| Scored {
            case: case.clone(),
            outcomes: judge(
                case,
                topics,
                &analyses[&case.id],
                shared.get(&case.id).unwrap_or(&none),
            ),
        })
        .collect();
}

#[derive(Default, Clone)]
struct Tally {
    systems: usize,
    fully: usize,
    written: usize,
    correct: usize,
    by_failure: BTreeMap<Failure, usize>,
    unexpected: usize,
    not_verified_findings: usize,
}

fn tally(scored: &[Scored], analyses: &BTreeMap<String, Value>, group: Option<&str>) -> Tally {
    let mut t = Tally::default();
    for s in scored
        .iter()
        .filter(|s| group.is_none_or(|g| s.case.group == g))
    {
        t.systems += 1;
        if s.outcomes.iter().all(|o| o.failure.is_none()) {
            t.fully += 1;
        }
        for outcome in &s.outcomes {
            if outcome.is_unexpected {
                t.unexpected += 1;
            } else {
                t.written += 1;
                if outcome.failure.is_none() {
                    t.correct += 1;
                }
            }
            if let Some(failure) = outcome.failure {
                *t.by_failure.entry(failure).or_default() += 1;
            }
        }
        t.not_verified_findings += analyses[&s.case.id]["findings"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|f| text(f, "severity") == "not-verified")
            .count();
    }
    return t;
}

fn tally_table(out: &mut String, title: &str, columns: &[(String, Tally)]) {
    let _ = writeln!(out, "\n### {title}\n");
    let heads: Vec<&str> = columns.iter().map(|(name, _)| name.as_str()).collect();
    let _ = writeln!(
        out,
        "| Measure | {} |\n| --- |{}",
        heads.join(" | "),
        " --- |".repeat(columns.len())
    );
    let row = |out: &mut String, name: &str, pick: &dyn Fn(&Tally) -> usize| {
        let cells: Vec<String> = columns.iter().map(|(_, t)| pick(t).to_string()).collect();
        let _ = writeln!(out, "| {name} | {} |", cells.join(" | "));
    };
    row(out, "Systems", &|t| t.systems);
    row(out, "Systems fully correct", &|t| t.fully);
    row(out, "Expectations written", &|t| t.written);
    row(out, "Expectations correct", &|t| t.correct);
    for failure in ALL_FAILURES {
        row(out, failure_name(failure), &|t| {
            t.by_failure.get(&failure).copied().unwrap_or(0)
        });
    }
    row(
        out,
        "of the false alarms, findings no expectation named",
        &|t| t.unexpected,
    );
    row(out, "Not-verified findings, all", &|t| {
        t.not_verified_findings
    });
}

struct PairScore {
    pair: String,
    appears: bool,
    subject: bool,
    severity: bool,
    value: bool,
    absent: bool,
    extra_with: Vec<String>,
    extra_without: Vec<String>,
    shared_loud: Vec<String>,
    differs: Vec<String>,
}

impl PairScore {
    /// The fault's finding is there, on the right subject, at the right severity, with its figure, gone without the fault, and
    /// nothing else loud differs between the two.
    fn is_right(&self) -> bool {
        return self.appears
            && self.subject
            && self.severity
            && self.value
            && self.absent
            && self.extra_with.is_empty()
            && self.extra_without.is_empty();
    }
}

fn differential(
    cases: &[Case],
    topics: &Topics,
    analyses: &BTreeMap<String, Value>,
) -> Vec<PairScore> {
    let mut scores = Vec::new();
    let empty = Vec::new();
    // A pair whose flag a correction moved away has no fault to score here
    for case in cases
        .iter()
        .filter(|c| c.group == "with" && !c.expected.flag.is_empty())
    {
        let other = cases
            .iter()
            .find(|c| c.group == "without" && c.pair == case.pair)
            .expect("a pair");
        let with = analyses[&case.id]["findings"].as_array().unwrap_or(&empty);
        let without = analyses[&other.id]["findings"].as_array().unwrap_or(&empty);
        let (mut appears, mut subject, mut severity, mut value, mut absent) =
            (true, true, true, true, true);
        for flag in &case.expected.flag {
            let topic = &topics[&flag.topic];
            let answered = |f: &&Value| rank(&text(f, "severity")) > 0 && in_topic(topic, f);
            appears &= with.iter().any(|f| answered(&f));
            subject &= with.iter().any(|f| answered(&f) && names_any(f, &flag.on));
            severity &= with.iter().any(|f| {
                answered(&f)
                    && names_any(f, &flag.on)
                    && severity_is_right(flag, &text(f, "severity"))
            });
            if let Some(v) = flag.value {
                let tol = flag.tol.unwrap_or(v.abs() * 0.02);
                value &= with
                    .iter()
                    .any(|f| answered(&f) && names_any(f, &flag.on) && gives_value(f, v, tol));
            }
            absent &= !without.iter().any(|f| {
                in_topic(topic, f) && rank(&text(f, "severity")) >= 2 && names_any(f, &flag.on)
            });
        }
        let loud = |list: &Vec<Value>| -> BTreeMap<String, (String, Value)> {
            list.iter()
                .filter(|f| rank(&text(f, "severity")) >= 2)
                .map(|f| {
                    (
                        identity(f),
                        (
                            format!(
                                "{} `{}` {} {}",
                                text(f, "severity"),
                                text(f, "ruleId"),
                                f["placementIds"],
                                f["runIds"]
                            ),
                            f.clone(),
                        ),
                    )
                })
                .collect()
        };
        let (a, b) = (loud(with), loud(without));
        // Only the fault's own finding, on its own subject, or a tolerance that names this subject, may appear with the fault alone
        let is_expected = |f: &Value| {
            case.expected
                .flag
                .iter()
                .any(|flag| in_topic(&topics[&flag.topic], f) && names_any(f, &flag.on))
                || case
                    .expected
                    .tolerate
                    .iter()
                    .any(|t| in_topic(&topics[&t.topic], f) && names_any(f, &t.on))
        };
        scores.push(PairScore {
            pair: case.pair.clone().unwrap_or_default(),
            appears,
            subject,
            severity,
            value,
            absent,
            extra_with: a
                .iter()
                .filter(|(k, (_, f))| !b.contains_key(*k) && !is_expected(f))
                .map(|(_, (v, _))| v.clone())
                .collect(),
            extra_without: b
                .iter()
                .filter(|(k, (_, f))| {
                    !a.contains_key(*k)
                        && !other
                            .expected
                            .tolerate
                            .iter()
                            .any(|t| in_topic(&topics[&t.topic], f) && names_any(f, &t.on))
                })
                .map(|(_, (v, _))| v.clone())
                .collect(),
            shared_loud: a
                .iter()
                .filter(|(k, _)| b.contains_key(*k))
                .map(|(_, (v, _))| v.clone())
                .collect(),
            differs: differences(&case.system, &other.system),
        });
    }
    return scores;
}

fn yes(value: bool) -> &'static str {
    return if value { "yes" } else { "NO" };
}

fn render_differential(out: &mut String, scores: &[PairScore]) {
    let all = scores.iter().filter(|s| s.is_right()).count();
    let _ = writeln!(out, "\n## Differential score, fault by fault\n");
    let _ = writeln!(out, "Pairs: {}. Fully right (found, right subject, right severity, figure given, absent without the fault, and no other error or warning differs between the two): {all}.\n", scores.len());
    let c = |f: &dyn Fn(&PairScore) -> bool| scores.iter().filter(|s| f(s)).count();
    let _ = writeln!(out, "- Finding appears with the fault: {}\n- On the right subject: {}\n- At the right severity: {}\n- Gives the figure: {}\n- Absent without the fault: {}\n- No other error or warning differs: {}\n", c(&|s| s.appears), c(&|s| s.subject), c(&|s| s.severity), c(&|s| s.value), c(&|s| s.absent), c(&|s| s.extra_with.is_empty() && s.extra_without.is_empty()));
    let _ = writeln!(out, "| Pair | Appears | Subject | Severity | Figure | Absent without | Other errors and warnings only with | Other errors and warnings only without | Errors and warnings on both | The two differ by |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for s in scores {
        let _ = writeln!(
            out,
            "| {} | {} | {} | {} | {} | {} | {} | {} | {} | {} |",
            s.pair,
            yes(s.appears),
            yes(s.subject),
            yes(s.severity),
            yes(s.value),
            yes(s.absent),
            one_line(&s.extra_with.join("; ")),
            one_line(&s.extra_without.join("; ")),
            one_line(&s.shared_loud.join("; ")),
            one_line(&s.differs.join("; "))
        );
    }
}

fn run_checks(packs: &[Pack], catalog: &Catalog, cases: &[Case]) -> BTreeMap<String, Value> {
    return cases
        .iter()
        .map(|case| {
            let project =
                project(case, catalog).unwrap_or_else(|problem| panic!("{}: {problem}", case.id));
            return (
                case.id.clone(),
                serde_json::to_value(analyze(&project, packs)).unwrap(),
            );
        })
        .collect();
}

fn every_rule(packs: &[Pack]) -> Vec<String> {
    let mut ids = BTreeSet::new();
    for pack in packs {
        for rule in serde_json::to_value(&pack.rules)
            .unwrap()
            .as_array()
            .into_iter()
            .flatten()
        {
            ids.insert(text(rule, "id"));
        }
    }
    return ids.into_iter().collect();
}

fn group_columns(scored: &[Scored], analyses: &BTreeMap<String, Value>) -> Vec<(String, Tally)> {
    let mut columns = vec![("All".to_string(), tally(scored, analyses, None))];
    for group in GROUPS {
        columns.push((group.to_string(), tally(scored, analyses, Some(group))));
    }
    return columns;
}

fn render_failures(out: &mut String, scored: &[Scored]) {
    let outcomes: Vec<&Outcome> = scored.iter().flat_map(|s| s.outcomes.iter()).collect();
    let _ = writeln!(out, "\n## Every failure\n");
    for failure in ALL_FAILURES {
        let list: Vec<&&Outcome> = outcomes
            .iter()
            .filter(|o| o.failure == Some(failure))
            .collect();
        if list.is_empty() {
            continue;
        }
        let _ = writeln!(out, "### {} ({})\n", failure_name(failure), list.len());
        for outcome in list {
            let _ = writeln!(
                out,
                "- `{}`\n  - expected: {}\n  - answered: {}\n  - why: {}\n  - source: {}",
                outcome.key,
                outcome.expected,
                one_line(&outcome.actual),
                one_line(&outcome.why),
                outcome.source
            );
        }
        let _ = writeln!(out);
    }
}

fn render_first_run(
    cases: &[Case],
    topics: &Topics,
    packs: &[Pack],
    analyses: &BTreeMap<String, Value>,
) -> String {
    let scored = score(cases, topics, analyses);
    let mut out = String::new();
    let _ = writeln!(out, "# First run\n\nWritten by the runner, unedited. Topics: `topics.json`. Nothing here has been classified.");
    let mapped = topics.values().filter(|t| !t.rule_ids.is_empty()).count();
    let _ = writeln!(
        out,
        "\nTopics {}, mapped to a rule {mapped}, unmapped {} (an unmapped topic finds nothing).",
        topics.len(),
        topics.len() - mapped
    );

    let _ = writeln!(out, "\n## The checks, by group");
    tally_table(&mut out, "The checks", &group_columns(&scored, analyses));

    let rule_ids = every_rule(packs);
    let nulls: BTreeMap<String, Value> = cases
        .iter()
        .map(|c| (c.id.clone(), null_answer()))
        .collect();
    let unverified: BTreeMap<String, Value> = cases
        .iter()
        .map(|c| (c.id.clone(), all_unverified_answer(c, &rule_ids)))
        .collect();
    let null_scored = score(cases, topics, &nulls);
    let unverified_scored = score(cases, topics, &unverified);
    let _ = writeln!(out, "\n## Baselines");
    tally_table(
        &mut out,
        "A checker that returns nothing",
        &group_columns(&null_scored, &nulls),
    );
    tally_table(
        &mut out,
        "A checker that answers not verified on everything",
        &group_columns(&unverified_scored, &unverified),
    );

    render_differential(&mut out, &differential(cases, topics, analyses));

    let _ = writeln!(out, "\n## Errors and warnings on the known-good systems\n");
    for case in cases.iter().filter(|c| c.group == "known-good") {
        let loud: Vec<&Value> = analyses[&case.id]["findings"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|f| rank(&text(f, "severity")) >= 2)
            .collect();
        let _ = writeln!(
            out,
            "- `{}` ({} parts): {}",
            case.id,
            case.system.parts.len(),
            if loud.is_empty() {
                "none".to_string()
            } else {
                format!("{}", loud.len())
            }
        );
        for finding in loud {
            let _ = writeln!(out, "  - {}", one_line(&describe(finding)));
        }
    }

    render_failures(&mut out, &scored);

    let _ = writeln!(out, "## Ports left open\n");
    let catalog_for_open = load_catalog(packs);
    for case in cases.iter().filter(|c| c.group != "with") {
        let open = open_ports(case, &catalog_for_open);
        let _ = writeln!(
            out,
            "- `{}` ({}): {}",
            case.id,
            case.group,
            if open.is_empty() {
                "none".to_string()
            } else {
                open.into_iter().collect::<Vec<_>>().join(", ")
            }
        );
    }
    let _ = writeln!(out);

    let _ = writeln!(out, "## Each system\n");
    for s in &scored {
        let correct = s.outcomes.iter().filter(|o| o.failure.is_none()).count();
        let _ = writeln!(
            out,
            "### {} ({}, {correct}/{})\n\n{}\n",
            s.case.id,
            s.case.group,
            s.outcomes.len(),
            s.case.title
        );
        for outcome in &s.outcomes {
            let mark = outcome.failure.map_or("ok".to_string(), |failure| {
                failure_name(failure).to_uppercase()
            });
            let _ = writeln!(
                out,
                "- {mark}: {} -> {}",
                outcome.expected,
                one_line(&outcome.actual)
            );
        }
        let _ = writeln!(out, "\nAll findings:\n");
        for finding in analyses[&s.case.id]["findings"]
            .as_array()
            .into_iter()
            .flatten()
        {
            let _ = writeln!(out, "- {}", one_line(&describe(finding)));
        }
        let _ = writeln!(out);
    }
    return out;
}

/// Runs the checks once. An earlier first run stays: it is the honest number.
#[test]
#[ignore = "runs the checks and writes first-run.md"]
fn write_first_run() {
    let path = blind_dir().join("first-run.md");
    assert!(
        !path.exists(),
        "first-run.md exists, and a first run happens once"
    );
    let (packs, catalog, cases, topics) = load_all();
    let analyses = run_checks(&packs, &catalog, &cases);
    fs::write(path, render_first_run(&cases, &topics, &packs, &analyses)).unwrap();
}

/// One of the suite's own mistakes, with the source wording that shows it. `first-run.md` is never judged with these.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Correction {
    /// A case ID, or `*` for all of them
    case: String,
    /// `remove-flag`, `remove-quiet`, `remove-unverified`, `remove-number`, `reading-run`, `tolerate`, `severity`, `on`, `value`, `map`, `not-answered` or `unverified-instead`
    op: String,
    /// The topic, or for `remove-number` the reading
    topic: String,
    #[serde(default)]
    severity: Option<String>,
    #[serde(default)]
    also_right: Option<Vec<String>>,
    #[serde(default)]
    on: Option<Vec<String>>,
    #[serde(default)]
    value: Option<f64>,
    #[serde(default)]
    tol: Option<f64>,
    /// For `map`: a rule ID the topic should have listed
    #[serde(default)]
    rule_id: Option<String>,
    /// Source wording, under 15 words
    quote: String,
    source: String,
}

fn apply(case: &mut Case, corrections: &[Correction]) {
    for c in corrections
        .iter()
        .filter(|c| c.case == "*" || c.case == case.id)
    {
        let e = &mut case.expected;
        let flag = e.flag.iter_mut().find(|f| f.topic == c.topic);
        match c.op.as_str() {
            "remove-flag" => e.flag.retain(|f| f.topic != c.topic),
            "remove-quiet" => e.quiet.retain(|q: &Quiet| q.topic != c.topic),
            "remove-unverified" => e.not_verified.retain(|q: &Quiet| q.topic != c.topic),
            "remove-number" => e.numbers.retain(|n| {
                let on_it = c.on.as_ref().is_none_or(|on| {
                    n.runs.iter().any(|run| on.contains(run))
                        || n.port.as_ref().is_some_and(|port| on.contains(port))
                });
                return n.reading != c.topic || !on_it;
            }),
            "not-answered" => {
                e.quiet
                    .iter_mut()
                    .find(|q| q.topic == c.topic)
                    .unwrap_or_else(|| panic!("{}: no quiet {}", case.id, c.topic))
                    .answered = false;
            }
            "unverified-instead" => {
                let flag = flag.unwrap_or_else(|| panic!("{}: no flag {}", case.id, c.topic));
                let moved = Quiet {
                    topic: flag.topic.clone(),
                    on: c.on.clone().unwrap_or_else(|| flag.on.clone()),
                    answered: false,
                    why: c.quote.clone(),
                    source: c.source.clone(),
                };
                e.flag.retain(|f| f.topic != c.topic);
                e.not_verified.push(moved);
            }
            "tolerate" => e.tolerate.push(Tolerate {
                topic: c.topic.clone(),
                on: c.on.clone().expect("a tolerance names its subjects"),
                why: c.quote.clone(),
            }),
            "severity" => {
                let flag = flag.unwrap_or_else(|| panic!("{}: no flag {}", case.id, c.topic));
                if let Some(severity) = &c.severity {
                    flag.severity = severity.clone();
                }
                if let Some(also) = &c.also_right {
                    flag.also_right = also.clone();
                }
            }
            "on" => {
                let on = c.on.clone().expect("subjects");
                if let Some(flag) = flag {
                    flag.on = on;
                } else {
                    e.quiet
                        .iter_mut()
                        .chain(e.not_verified.iter_mut())
                        .find(|q| q.topic == c.topic)
                        .unwrap_or_else(|| panic!("{}: no {}", case.id, c.topic))
                        .on = on;
                }
            }
            "reading-run" => {
                let check = e
                    .numbers
                    .iter_mut()
                    .find(|n| n.reading == c.topic)
                    .unwrap_or_else(|| panic!("{}: no reading {}", case.id, c.topic));
                check.runs = c.on.clone().expect("runs");
                check.port = None;
            }
            "value" => {
                let flag = flag.unwrap_or_else(|| panic!("{}: no flag {}", case.id, c.topic));
                flag.value = c.value;
                flag.tol = c.tol;
            }
            "map" => {}
            other => panic!("unknown correction `{other}`"),
        }
    }
}

/// The expected answers and topics with these corrections applied
fn corrected_with(cases: &[Case], topics: &Topics, corrections: &[Correction]) -> (Vec<Case>, Topics) {
    for c in corrections {
        assert!(
            !c.quote.is_empty() && c.quote.split_whitespace().count() < 15 && !c.source.is_empty(),
            "a correction needs source wording: {}/{}",
            c.case,
            c.topic
        );
    }
    let mut fixed_topics = topics.clone();
    for c in corrections.iter().filter(|c| c.op == "map") {
        let topic = fixed_topics
            .entry(c.topic.clone())
            .or_insert_with(|| Topic {
                what: c.quote.clone(),
                rule_ids: Vec::new(),
                sizing_answers: false,
                note: None,
            });
        topic.rule_ids.push(c.rule_id.clone().expect("a rule"));
    }
    let mut fixed_cases = cases.to_vec();
    for case in &mut fixed_cases {
        apply(case, corrections);
    }
    return (fixed_cases, fixed_topics);
}

fn corrected_inputs(cases: &[Case], topics: &Topics) -> (Vec<Case>, Topics) {
    let corrections: Vec<Correction> = read_json(&blind_dir().join("corrections.json"));
    return corrected_with(cases, topics, &corrections);
}

/// A separate reader's judging of the corrections, from `second-read.json`: what it rejected taken back out, and what it adds
#[derive(Deserialize)]
struct SecondRead {
    rejected: Vec<RejectedCorrection>,
    added: Vec<Correction>,
}

#[derive(Deserialize)]
struct RejectedCorrection {
    case: String,
    op: String,
    topic: String,
}

fn second_read_inputs(cases: &[Case], topics: &Topics) -> (Vec<Case>, Topics) {
    let mut corrections: Vec<Correction> = read_json(&blind_dir().join("corrections.json"));
    let read: SecondRead = read_json(&blind_dir().join("second-read.json"));
    for rejected in &read.rejected {
        let before = corrections.len();
        corrections.retain(|c| !(c.case == rejected.case && c.op == rejected.op && c.topic == rejected.topic));
        assert!(corrections.len() < before, "nothing to reject: {}/{}", rejected.case, rejected.topic);
    }
    corrections.extend(read.added);
    return corrected_with(cases, topics, &corrections);
}

/// The questions a person is asked: what one answer settles, and the not-verified findings gather under them
fn questions_of(analysis: &Value) -> BTreeSet<String> {
    let mut questions = BTreeSet::new();
    for finding in analysis["findings"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|finding| text(finding, "severity") == "not-verified")
    {
        let missing = finding["missing"].as_array().cloned().unwrap_or_default();
        if missing.is_empty() {
            questions.insert(text(finding, "ruleId"));
        }
        for entry in &missing {
            questions.insert(text(entry, "question"));
        }
    }
    return questions;
}

/// What a checker with no rules at all would answer: the true readings and what nothing is connected to, and no finding or suggestion
fn readings_only(analyses: &BTreeMap<String, Value>) -> BTreeMap<String, Value> {
    return analyses
        .iter()
        .map(|(id, analysis)| {
            let mut bare = analysis.clone();
            bare["findings"] = json!([]);
            bare["suggestions"] = json!([]);
            return (id.clone(), bare);
        })
        .collect();
}

/// Both columns: the first run as it was, and with the suite's own mistakes taken out
#[test]
#[ignore = "runs the checks and writes corrected-run.md"]
fn write_corrected_run() {
    let (packs, catalog, cases, topics) = load_all();
    let corrections: Vec<Correction> = read_json(&blind_dir().join("corrections.json"));
    let (fixed_cases, fixed_topics) = corrected_inputs(&cases, &topics);
    let analyses = run_checks(&packs, &catalog, &cases);
    let first = score(&cases, &topics, &analyses);
    let corrected = score(&fixed_cases, &fixed_topics, &analyses);

    let mut out = String::new();
    let _ = writeln!(out, "# Corrected run\n\nWritten by the runner. `First run` judges with the expected answers as committed before the checks ran. `Corrected` takes out the {} entries in `corrections.json`, each with source wording. `first-run.md` is never changed.", corrections.len());
    let mut columns = Vec::new();
    columns.push(("First run, all".to_string(), tally(&first, &analyses, None)));
    columns.push((
        "Corrected, all".to_string(),
        tally(&corrected, &analyses, None),
    ));
    for group in GROUPS {
        columns.push((
            format!("First, {group}"),
            tally(&first, &analyses, Some(group)),
        ));
        columns.push((
            format!("Corrected, {group}"),
            tally(&corrected, &analyses, Some(group)),
        ));
    }
    tally_table(&mut out, "Both columns", &columns);
    let _ = writeln!(out, "\n## Differential, first run");
    render_differential(&mut out, &differential(&cases, &topics, &analyses));
    let _ = writeln!(out, "\n## Differential, corrected");
    render_differential(
        &mut out,
        &differential(&fixed_cases, &fixed_topics, &analyses),
    );
    let _ = writeln!(out, "\n## What remains failing after corrections");
    render_failures(&mut out, &corrected);
    fs::write(blind_dir().join("corrected-run.md"), out).unwrap();
}

/// The same scoring on the fixed checks. It isn't blind: the fixes were made reading `first-run.md`.
#[test]
#[ignore = "runs the checks and writes after-fixes.md"]
fn write_after_fixes() {
    fs::write(blind_dir().join("after-fixes.md"), after_fixes_report("# After the fixes\n\nNot blind: the checks were fixed after reading `first-run.md`, so this measures the fixes, not the checks' standing.")).unwrap();
}

/// The same scoring again after the capability gaps a reading of a real project found were closed. It isn't blind either.
#[test]
#[ignore = "runs the checks and writes after-gap-fixes.md"]
fn write_after_gap_fixes() {
    fs::write(blind_dir().join("after-gap-fixes.md"), after_fixes_report("# After the gap fixes\n\nNot blind: these cases were read before the checks were fixed, and this run follows further fixes for capability gaps a reading of a real project found. It measures whether those fixes kept this suite's answers, not the checks' standing.")).unwrap();
}

fn after_fixes_report(heading: &str) -> String {
    let (packs, catalog, cases, topics) = load_all();
    let (fixed_cases, fixed_topics) = corrected_inputs(&cases, &topics);
    let (read_cases, read_topics) = second_read_inputs(&cases, &topics);
    let analyses = run_checks(&packs, &catalog, &cases);
    if let Ok(path) = std::env::var("YADORI_BLIND_DUMP") {
        fs::write(path, serde_json::to_string(&analyses).unwrap()).unwrap();
    }
    let first = score(&cases, &topics, &analyses);
    let corrected = score(&fixed_cases, &fixed_topics, &analyses);
    let second = score(&read_cases, &read_topics, &analyses);

    let mut out = String::new();
    let _ = writeln!(out, "{heading} Written by the runner. `As committed` judges with the expected answers as first committed. `Corrected` takes out the entries in `corrections.json`. `Second reader` is that with the separate reader's verdicts from `second-read.json`: the corrections it rejected taken back, and what it holds true added, each with source wording. No expected answer was edited. Two topics that were unmapped because no rule existed now name the rules written for them, so those flags can pass in every column.");
    let mut columns = vec![
        ("As committed, all".to_string(), tally(&first, &analyses, None)),
        ("Corrected, all".to_string(), tally(&corrected, &analyses, None)),
        ("Second reader, all".to_string(), tally(&second, &analyses, None)),
    ];
    for group in GROUPS {
        columns.push((format!("As committed, {group}"), tally(&first, &analyses, Some(group))));
        columns.push((format!("Corrected, {group}"), tally(&corrected, &analyses, Some(group))));
        columns.push((format!("Second reader, {group}"), tally(&second, &analyses, Some(group))));
    }
    tally_table(&mut out, "All columns", &columns);

    let bare = readings_only(&analyses);
    let bare_first = score(&cases, &topics, &bare);
    let bare_corrected = score(&fixed_cases, &fixed_topics, &bare);
    let bare_second = score(&read_cases, &read_topics, &bare);
    let _ = writeln!(out, "\n## What true readings alone would score\n\nA checker with no rules: this run's readings and what's not connected, and no finding or suggestion. Read the numbers above against this. A system with no flag or not-verified expectation passes on readings alone, so the fault-side columns and the differential say more than the total.");
    let mut bare_columns = vec![
        ("As committed, all".to_string(), tally(&bare_first, &bare, None)),
        ("Corrected, all".to_string(), tally(&bare_corrected, &bare, None)),
        ("Second reader, all".to_string(), tally(&bare_second, &bare, None)),
    ];
    for group in GROUPS {
        bare_columns.push((format!("Second reader, {group}"), tally(&bare_second, &bare, Some(group))));
    }
    tally_table(&mut out, "No rules, true readings", &bare_columns);

    let per_system: Vec<usize> = analyses.values().map(|analysis| questions_of(analysis).len()).collect();
    let _ = writeln!(out, "\n## What a person is asked\n");
    let _ = writeln!(out, "Questions across the {} systems: {}. Per system: {:.1} on average, {} at most. A question is what one answer settles, and the not-verified findings above gather under them.", per_system.len(), per_system.iter().sum::<usize>(), per_system.iter().sum::<usize>() as f64 / per_system.len() as f64, per_system.iter().max().copied().unwrap_or(0));
    let mut by_question: BTreeMap<String, usize> = BTreeMap::new();
    for analysis in analyses.values() {
        for question in questions_of(analysis) {
            *by_question.entry(question).or_default() += 1;
        }
    }
    let mut ranked: Vec<(String, usize)> = by_question.into_iter().collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let _ = writeln!(out, "\n| Question | Systems asking |\n| --- | --- |");
    for (question, count) in ranked {
        let _ = writeln!(out, "| {question} | {count} |");
    }

    let _ = writeln!(out, "\n## Differential, as committed");
    render_differential(&mut out, &differential(&cases, &topics, &analyses));
    let _ = writeln!(out, "\n## Differential, corrected");
    render_differential(&mut out, &differential(&fixed_cases, &fixed_topics, &analyses));
    let _ = writeln!(out, "\n## What still fails, second reader");
    render_failures(&mut out, &second);
    let _ = writeln!(out, "\n## What still fails, corrected");
    render_failures(&mut out, &corrected);
    let _ = writeln!(out, "\n## What still fails, as committed");
    render_failures(&mut out, &first);
    return out;
}
