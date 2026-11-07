//! Known-good and known-bad systems that measure whether the checks can be trusted. Expected answers are written from
//! the sources, independently of the rules. `../README.md` says how to run it and how to read a failure.
//!
//! The suite is green only on purpose: a failing expectation must be on `ignored.json`, with the reason and a fix, and
//! an entry that starts passing must come off it. The report counts every ignored failure as a failure.

mod build;
mod judge;
mod model;
mod report;

use judge::Outcome;
use model::{Case, Ignored, Library, Topic};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use yadori_core::{analyze, build_pack, Pack, PackFile, PackFiles};

fn suite_dir() -> PathBuf {
    return Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/accuracy");
}

/// Where `write_report` puts what it writes: under the build folder, which git ignores
fn report_dir() -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("accuracy-reports/accuracy");
    fs::create_dir_all(&dir).unwrap();
    return dir;
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> T {
    let text = fs::read_to_string(path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    return serde_json::from_str(&text).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
}

fn load_cases() -> Vec<Case> {
    let mut paths: Vec<PathBuf> = fs::read_dir(suite_dir().join("cases")).unwrap().map(|entry| entry.unwrap().path()).filter(|path| path.extension().is_some_and(|e| e == "json")).collect();
    paths.sort();
    let mut cases = Vec::new();
    for path in paths {
        let mut group: Vec<Case> = read_json(&path);
        group.iter_mut().for_each(build::normalize);
        cases.append(&mut group);
    }
    return cases;
}

fn pack_files(dir: &Path, sub: &str) -> Vec<PackFile> {
    let folder = dir.join(sub);
    let Ok(entries) = fs::read_dir(&folder) else {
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

fn extra_pack(spec: &Value) -> Pack {
    let files = PackFiles {
        pack: spec["manifest"].to_string(),
        port_kinds: spec["portKinds"].to_string(),
        parts: Vec::new(),
        art: Vec::new(),
        tables: Vec::new(),
        rules: Vec::new(),
        guide: Vec::new(),
    };
    return build_pack(&files).unwrap_or_else(|issues| panic!("extra pack: {issues:?}"));
}

struct Suite {
    cases: Vec<Case>,
    library: Library,
    topics: BTreeMap<String, Topic>,
    ignored: BTreeMap<String, Ignored>,
    /// Rules a small system earns by leaving something out on purpose, with why. Each has its own cases.
    background: BTreeMap<String, String>,
    packs: Vec<Pack>,
}

fn load_suite() -> Suite {
    let dir = suite_dir();
    return Suite {
        cases: load_cases(),
        library: read_json(&dir.join("library.json")),
        topics: read_json(&dir.join("topics.json")),
        ignored: read_json(&dir.join("ignored.json")),
        background: read_json(&dir.join("background.json")),
        packs: ["electrical-eu", "water-eu", "gas-diesel"].iter().map(|name| load_pack(name)).collect(),
    };
}

struct Run {
    outcomes: Vec<Outcome>,
    claims: Vec<String>,
    analyses: Vec<(String, Value)>,
}

fn run_suite(suite: &Suite) -> Run {
    let mut run = Run {
        outcomes: Vec::new(),
        claims: Vec::new(),
        analyses: Vec::new(),
    };
    for case in &suite.cases {
        let project = build::project(case, &suite.library).unwrap_or_else(|problem| panic!("{}: the project doesn't load: {problem}", case.id));
        let mut packs = suite.packs.clone();
        if let Some(spec) = &case.system.extra_pack {
            packs.push(extra_pack(spec));
        }
        let analysis = serde_json::to_value(analyze(&project, &packs)).unwrap();
        run.outcomes.extend(judge::judge(case, &suite.topics, &suite.background, &analysis));
        run.claims.extend(judge::claims_of_safety(&analysis).into_iter().map(|claim| format!("{}: {claim}", case.id)));
        run.analyses.push((case.id.clone(), analysis));
    }
    return run;
}

/// Every case has a source, an access level and at least one expectation, so nothing passes by saying nothing
#[test]
fn the_suite_is_sound() {
    let suite = load_suite();
    assert!(suite.cases.len() >= 60, "the suite has only {} cases", suite.cases.len());

    let mut seen = BTreeSet::new();
    for case in &suite.cases {
        assert!(seen.insert(case.id.clone()), "{} appears twice", case.id);
        assert!(["read", "read-part", "second-hand", "not-read", "derived"].contains(&case.access.as_str()), "{}: bad access `{}`", case.id, case.access);
        assert!(!case.source.is_empty(), "{}: no source", case.id);
        let e = &case.expected;
        let count = e.flag.len() + e.no_flag.len() + e.not_verified.len() + e.not_covered.len() + e.numbers.len() + e.sizing.len() + e.states.len();
        assert!(count > 0, "{}: expects nothing", case.id);
        for quiet in e.no_flag.iter().chain(&e.not_verified).chain(&e.not_covered) {
            assert!(suite.topics.contains_key(&quiet.topic), "{}: unknown topic `{}`", case.id, quiet.topic);
        }
        for flag in &e.flag {
            assert!(suite.topics.contains_key(&flag.topic), "{}: unknown topic `{}`", case.id, flag.topic);
        }
        for allowed in &e.tolerate {
            assert!(suite.topics.contains_key(&allowed.topic), "{}: unknown topic `{}`", case.id, allowed.topic);
        }
    }
}

/// Every system is a project the app would open, so no answer rests on a file the app would refuse
#[test]
fn every_system_loads() {
    let suite = load_suite();
    let mut problems = Vec::new();
    for case in &suite.cases {
        if let Err(problem) = build::project(case, &suite.library) {
            problems.push(format!("{}: {problem}", case.id));
        }
    }
    assert!(problems.is_empty(), "{} systems don't load:\n{}", problems.len(), problems.join("\n"));
}

/// Green only on purpose: everything failing is listed with a reason and a fix, and nothing listed passes
#[test]
fn every_failure_is_on_the_ignore_list() {
    let suite = load_suite();
    let run = run_suite(&suite);
    let failing: BTreeSet<&str> = run.outcomes.iter().filter(|o| o.failure.is_some()).map(|o| o.key.as_str()).collect();

    let mut unlisted = Vec::new();
    for outcome in run.outcomes.iter().filter(|o| o.failure.is_some()) {
        if !suite.ignored.contains_key(&outcome.key) {
            unlisted.push(format!("{}\n    expected: {}\n    answered: {}", outcome.key, outcome.expected, outcome.actual));
        }
    }
    let stale: Vec<&String> = suite.ignored.keys().filter(|key| !failing.contains(key.as_str())).collect();

    assert!(unlisted.is_empty(), "{} failing and not on ignored.json:\n{}", unlisted.len(), unlisted.join("\n"));
    assert!(stale.is_empty(), "on ignored.json but passing now, so take them off: {stale:?}");
    for (key, entry) in &suite.ignored {
        assert!(!entry.reason.is_empty() && !entry.fix.is_empty(), "{key}: an ignore needs a reason and a fix");
    }
}

/// The app's best answer is that the checks it could run were met
#[test]
fn no_wording_claims_a_system_is_safe() {
    let suite = load_suite();
    let run = run_suite(&suite);
    assert!(run.claims.is_empty(), "{:#?}", run.claims);
}

/// `pnpm --filter @lab/yadori-v2 accuracy:report`. With `YADORI_ACCURACY_EXPORT=<folder>` it also writes each system as
/// a `.yadori` file, and with `YADORI_ACCURACY_DUMP=<file>` the answers as JSON.
#[test]
#[ignore = "writes accuracy-report.md; run it through accuracy:report"]
fn write_report() {
    let suite = load_suite();
    let run = run_suite(&suite);
    let text = report::render(&report::ReportInput {
        outcomes: &run.outcomes,
        ignored: &suite.ignored,
        topics: &suite.topics,
        case_count: suite.cases.len(),
        claims: &run.claims,
    });
    let path = report_dir().join("accuracy-report.md");
    fs::write(&path, text).unwrap();
    println!("wrote {}", path.display());

    if let Ok(folder) = std::env::var("YADORI_ACCURACY_EXPORT") {
        fs::create_dir_all(&folder).unwrap();
        for case in &suite.cases {
            let value = build::project_json(case, &suite.library).unwrap();
            fs::write(Path::new(&folder).join(format!("{}.yadori", case.id)), serde_json::to_string_pretty(&value).unwrap()).unwrap();
        }
    }
    if let Ok(path) = std::env::var("YADORI_ACCURACY_DUMP") {
        let mut dump = serde_json::Map::new();
        for (id, analysis) in &run.analyses {
            let findings: Vec<Value> = analysis["findings"]
                .as_array()
                .unwrap()
                .iter()
                .map(|f| json!({ "ruleId": f["ruleId"], "severity": f["severity"], "title": f["title"], "summary": f["summary"], "placementIds": f["placementIds"], "runIds": f["runIds"], "deciding": f["working"]["deciding"] }))
                .collect();
            let suggestions: Vec<Value> = analysis["suggestions"]
                .as_array()
                .unwrap()
                .iter()
                .map(|s| json!({ "kind": s["kind"], "runId": s["runId"], "placementId": s["placementId"], "isHandPicked": s["isHandPicked"], "summary": s["summary"], "status": s["sizing"]["status"], "reason": s["sizing"]["reason"], "suggested": s["sizing"]["suggested"], "minimumSize": s["sizing"]["minimumSize"], "parallel": s["sizing"]["parallel"], "fuse": s["sizing"]["fuse"], "deciding": s["sizing"]["deciding"], "statuses": s["sizing"]["statuses"], "flags": s["sizing"]["flags"], "assumptions": s["sizing"]["assumptions"] }))
                .collect();
            let not_covered: Vec<Value> = analysis["notCovered"].as_array().unwrap().iter().map(|l| l["id"].clone()).collect();
            dump.insert(id.clone(), json!({ "findings": findings, "suggestions": suggestions, "flows": analysis["flows"], "notCovered": not_covered }));
        }
        fs::write(path, serde_json::to_string_pretty(&Value::Object(dump)).unwrap()).unwrap();
    }
}
