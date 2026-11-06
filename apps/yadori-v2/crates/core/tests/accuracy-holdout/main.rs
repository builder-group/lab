//! A blind holdout of the checks: van systems built only from real catalog parts, with expected answers written from
//! the sources before the checks were run on them. Its value is the number in `first-run.md`, not a green test.
//!
//! Nothing here fails because a check gave a wrong answer. The tests hold the cases to their own rules: every part comes
//! from a pack with no facts added or changed, and every system loads. `write_result` runs the checks and writes what
//! they answered.

#[path = "../accuracy/judge.rs"]
#[allow(dead_code)]
mod judge;
#[path = "../accuracy/model.rs"]
#[allow(dead_code)]
mod model;

use judge::{Failure, Outcome};
use model::{Case, RunSpec, Tolerate, Topic};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};
use yadori_core::project::Project;
use yadori_core::{analyze, build_pack, Pack, PackFile, PackFiles};

const PACKS: [&str; 3] = ["electrical-eu", "water-eu", "gas-diesel"];

fn holdout_dir() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/accuracy-holdout");
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> T {
    let text = fs::read_to_string(path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    return serde_json::from_str(&text).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
}

fn load_cases() -> Vec<Case> {
    let mut paths: Vec<PathBuf> = fs::read_dir(holdout_dir().join("cases")).unwrap().map(|entry| entry.unwrap().path()).filter(|path| path.extension().is_some_and(|e| e == "json")).collect();
    paths.sort();
    let mut cases = Vec::new();
    for path in paths {
        let mut group: Vec<Case> = read_json(&path);
        cases.append(&mut group);
    }
    return cases;
}

fn pack_files(dir: &Path, sub: &str) -> Vec<PackFile> {
    let Ok(entries) = fs::read_dir(dir.join(sub)) else {
        return Vec::new();
    };
    let mut files: Vec<PackFile> = entries
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.is_file())
        .map(|path| PackFile {
            path: format!("{sub}/{}", path.file_name().unwrap().to_string_lossy()),
            text: fs::read_to_string(&path).unwrap(),
        })
        .collect();
    files.sort_by(|a, b| a.path.cmp(&b.path));
    return files;
}

fn load_pack(name: &str) -> Pack {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packs").join(name);
    let files = PackFiles {
        pack: fs::read_to_string(dir.join("pack.json")).unwrap(),
        port_kinds: fs::read_to_string(dir.join("port-kinds.json")).unwrap(),
        parts: pack_files(&dir, "parts"),
        art: pack_files(&dir, "art"),
        tables: pack_files(&dir, "tables"),
        rules: pack_files(&dir, "rules"),
        guide: pack_files(&dir, "guide"),
    };
    return build_pack(&files).unwrap_or_else(|issues| panic!("{name}: {issues:?}"));
}

/// Every catalog part as a person's project pins it: the pack's definition untouched, with its origin
struct Catalog {
    parts: BTreeMap<String, (Value, Value)>,
}

fn load_catalog(packs: &[Pack]) -> Catalog {
    let mut parts = BTreeMap::new();
    for pack in packs {
        let origin = json!({ "packId": pack.manifest.id, "version": pack.manifest.version });
        for part in &pack.parts {
            let definition = serde_json::to_value(part).unwrap();
            let id = definition["id"].as_str().unwrap().to_string();
            parts.insert(id, (definition, origin.clone()));
        }
    }
    return Catalog { parts };
}

fn fact(name: &str, value: &Value) -> Value {
    let unit = match name {
        "ambient" => Some("degC"),
        "fuseDistance" => Some("mm"),
        _ => None,
    };
    return json!({ "value": value, "unit": unit, "source": null });
}

fn conditions_for(run: &RunSpec, case: &Case) -> Value {
    let mut merged = Map::new();
    for layer in [case.system.conditions.as_ref(), run.conditions.as_ref()].into_iter().flatten() {
        for (name, value) in layer {
            merged.insert(name.clone(), fact(name, value));
        }
    }
    if merged.is_empty() {
        return Value::Null;
    }
    return Value::Object(merged);
}

fn port_ref(spec: &str) -> Value {
    let (placement, port) = spec.split_once('.').unwrap_or_else(|| panic!("`{spec}` should be placement.port"));
    return json!({ "placementId": placement, "portId": port });
}

fn project_part(id: &str, catalog: &Catalog) -> Result<Value, String> {
    let (definition, origin) = catalog.parts.get(id).ok_or_else(|| format!("no catalog part `{id}`"))?;
    return Ok(json!({
        "definition": definition,
        "origin": origin,
        "extraQuantity": 0,
        "purchase": { "status": "needed", "pricePaid": null },
    }));
}

fn project_json(case: &Case, catalog: &Catalog) -> Result<Value, String> {
    let mut parts = Map::new();
    let mut placements = Map::new();
    for (offset, (placement, part)) in case.system.parts.iter().enumerate() {
        parts.insert(part.template.clone(), project_part(&part.template, catalog)?);
        placements.insert(
            placement.clone(),
            json!({
                "canvasId": "canvas-1",
                "partId": part.template,
                "x": (offset as f64) * 500.0,
                "y": 0,
                "rotation": 0,
                "frameId": null,
                "groupId": null,
                "label": null,
            }),
        );
    }

    let mut runs = Map::new();
    for (index, run) in case.system.runs.iter().enumerate() {
        let mut conductors = vec![json!({ "a": port_ref(&run.a), "b": port_ref(&run.b) })];
        for [a, b] in &run.also {
            conductors.push(json!({ "a": port_ref(a), "b": port_ref(b) }));
        }
        if let Some(material) = &run.cable {
            parts.insert(material.clone(), project_part(material, catalog)?);
        }
        runs.insert(
            run.id.clone().unwrap_or_else(|| format!("r{}", index + 1)),
            json!({
                "canvasId": "canvas-1",
                "materialId": run.cable,
                "route": [{ "x": 0, "y": 0 }, { "x": 100, "y": 0 }],
                "length": { "metres": run.m, "status": if run.m.is_some() { "confirmed" } else { "drawn" } },
                "extraMetres": 0,
                "conductors": conductors,
                "conditions": conditions_for(run, case),
            }),
        );
    }

    let mut joints = Map::new();
    for (index, [a, b]) in case.system.joints.iter().enumerate() {
        joints.insert(format!("j{}", index + 1), json!({ "a": port_ref(a), "b": port_ref(b) }));
    }

    return Ok(json!({
        "format": "yadori.project/1",
        "parts": parts,
        "canvases": [{ "id": "canvas-1", "name": "Connections", "kind": "connections" }],
        "placements": placements,
        "frames": {},
        "groups": {},
        "runs": runs,
        "joints": joints,
        "notes": {},
        "scenario": { "on": case.system.on, "open": case.system.open },
        "dismissed": [],
    }));
}

fn project(case: &Case, catalog: &Catalog) -> Result<Project, String> {
    let value = project_json(case, catalog)?;
    return yadori_core::parse_project(&value.to_string()).map_err(|issues| {
        let lines: Vec<String> = issues.iter().map(|issue| format!("{}: {}", issue.path, issue.message)).collect();
        return lines.join("; ");
    });
}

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
    let topics: BTreeMap<String, Topic> = read_json(&holdout_dir().join("topics.json"));
    assert!(cases.len() >= 40, "only {} systems", cases.len());
    let mut seen = BTreeSet::new();
    let mut problems = Vec::new();
    for case in &cases {
        assert!(seen.insert(case.id.clone()), "{} appears twice", case.id);
        for problem in case_problems(case, &catalog) {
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
    for case in load_cases() {
        if let Err(problem) = project(&case, &catalog) {
            problems.push(format!("{}: {problem}", case.id));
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
    let _ = writeln!(out, "# Holdout result\n\nWritten by the runner, unedited. Topics: `{topics_path}`.\n");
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

/// One of the suite's own mistakes, with the source wording that shows it. `first-run.md` is never judged with these.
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

/// Runs the checks. `YADORI_HOLDOUT_OUT` is where to write the result, `YADORI_HOLDOUT_TOPICS` which topics file to
/// judge with, `topics.json` unless set, and `YADORI_HOLDOUT_CORRECTIONS` a file of the suite's own mistakes to take out.
#[test]
#[ignore = "runs the holdout; writes to YADORI_HOLDOUT_OUT"]
fn write_result() {
    let packs: Vec<Pack> = PACKS.iter().map(|name| load_pack(name)).collect();
    let catalog = load_catalog(&packs);
    let topics_file = std::env::var("YADORI_HOLDOUT_TOPICS").unwrap_or_else(|_| "topics.json".to_string());
    let topics: BTreeMap<String, Topic> = read_json(&holdout_dir().join(&topics_file));
    let background = BTreeMap::new();
    let corrections: Vec<Correction> = std::env::var("YADORI_HOLDOUT_CORRECTIONS").map_or(Vec::new(), |file| read_json(&holdout_dir().join(file)));
    let mut results = Vec::new();
    for mut case in load_cases() {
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
    let path = std::env::var("YADORI_HOLDOUT_OUT").expect("set YADORI_HOLDOUT_OUT to the file to write");
    fs::write(path, text).unwrap();
}
