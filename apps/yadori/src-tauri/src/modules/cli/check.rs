use super::{asked_for_help, load_packs, parse_args, print_json, read_project, usage, CHECK_HELP};
use crate::modules::mcp::read_tools::NOT_A_SAFETY_STATEMENT;
use serde_json::json;
use yadori_core::fact::{Actor, FactValue};
use yadori_core::{analyze, Analysis, Severity};

pub fn check(args: &[String]) -> i32 {
    if asked_for_help(args, CHECK_HELP) {
        return 0;
    }
    let Some((positional, is_json)) = parse_args(args) else {
        return usage();
    };
    let [file] = positional[..] else {
        return usage();
    };
    let project = match read_project(file, is_json) {
        Ok(project) => project,
        Err(code) => return code,
    };

    let analysis = analyze(&project, &load_packs());
    if is_json {
        let mut value = json!(analysis);
        value["notice"] = json!(NOT_A_SAFETY_STATEMENT);
        print_json(&value);
    } else {
        print_summary(&analysis);
    }

    let has_open_error = analysis.findings.iter().any(|finding| finding.severity == Severity::Error && !finding.is_dismissed);
    return if has_open_error { 1 } else { 0 };
}

fn print_summary(analysis: &Analysis) {
    let severity_of = |severity: Severity| serde_json::to_value(severity).ok().and_then(|value| value.as_str().map(str::to_string)).unwrap_or_default();
    // Most dangerous first, with what repeats on one line. A proposal waits on the person, so it keeps its own.
    for row in &analysis.rows {
        let places = row.run_ids.len().max(row.placement_ids.len());
        let count = if places > 1 { format!(" ({places} places)") } else { String::new() };
        println!("{}: {}{count}. {}", severity_of(row.severity), row.title, row.summary);
    }
    for finding in analysis.findings.iter().filter(|finding| finding.dismissal.is_some()) {
        let closed = match (finding.is_dismissed, &finding.dismissal) {
            (true, Some(dismissal)) if dismissal.by == Actor::Agent => " (dismissed by agent)",
            (true, _) => " (dismissed)",
            (false, _) => " (agent proposes dismissing, the person hasn't answered)",
        };
        let reason = finding.dismissal.as_ref().and_then(|dismissal| dismissal.reason.as_deref()).map_or(String::new(), |reason| format!(" Agent's reason: {reason}"));
        println!("{}{closed}: {}. {}{reason}", severity_of(finding.severity), finding.title, finding.summary);
    }
    for finding in analysis.findings.iter().filter(|finding| finding.reopened.is_some()) {
        let why = finding.reopened.as_ref().map_or("", |reopened| reopened.why.as_str());
        println!("{} (dismissed earlier, and open again): {}. {why}", severity_of(finding.severity), finding.title);
    }
    for stated in &analysis.stated_by_agent {
        let thing = stated.part_id.as_ref().map(ToString::to_string).or_else(|| stated.run_id.as_ref().map(ToString::to_string)).unwrap_or_else(|| "project".to_string());
        let value = match &stated.value {
            FactValue::Number(number) => number.to_string(),
            FactValue::Text(text) => text.clone(),
            other => serde_json::to_string(other).unwrap_or_default(),
        };
        println!("stated by agent: {thing} {} {value} {}", stated.name, stated.unit.as_deref().unwrap_or_default());
    }
    if analysis.findings.is_empty() {
        println!("No findings.");
    }
    println!("{NOT_A_SAFETY_STATEMENT}");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(args: &[&str]) -> i32 {
        return check(&args.iter().map(|arg| arg.to_string()).collect::<Vec<_>>());
    }

    #[test]
    fn a_project_with_an_open_error_exits_with_one_and_the_example_with_none_exits_with_zero() {
        let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/example-van.yadori");
        assert_eq!(run(&[file, "--json"]), 0);

        // A run longer than any roll of its material is an error whatever the domain
        let text = std::fs::read_to_string(file).unwrap();
        let mut project: serde_json::Value = serde_json::from_str(&text).unwrap();
        project["runs"]["pump-to-tap"]["length"]["metres"] = serde_json::json!(500);
        let too_long = std::env::temp_dir().join(format!("yadori-check-{}.yadori", std::process::id()));
        std::fs::write(&too_long, project.to_string()).unwrap();
        let code = run(&[too_long.to_str().unwrap(), "--json"]);
        std::fs::remove_file(&too_long).unwrap();
        assert_eq!(code, 1);
    }

    #[test]
    fn an_error_an_agent_dismissed_stays_open_until_the_person_did() {
        let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/example-van.yadori");
        let mut project: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap();
        project["runs"]["pump-to-tap"]["length"]["metres"] = serde_json::json!(500);
        let parsed: yadori_core::Project = serde_json::from_value(project.clone()).unwrap();
        let analysis = analyze(&parsed, &load_packs());
        let keys: Vec<&str> = analysis.findings.iter().filter(|finding| finding.severity == Severity::Error).map(|finding| finding.instance_key.as_str()).collect();
        assert!(!keys.is_empty());

        let keys: Vec<String> = keys.iter().map(ToString::to_string).collect();
        let dismissed_by = |by: &str| -> serde_json::Value {
            let mut dismissed = project.clone();
            dismissed["dismissed"] = keys.iter().map(|key| (key.clone(), serde_json::json!({ "by": by, "reason": "Cut from a drum" }))).collect::<serde_json::Map<_, _>>().into();
            let dismissed: yadori_core::Project = serde_json::from_value(dismissed).unwrap();
            return serde_json::to_value(yadori_core::analysis::dismissal::record(&dismissed, &load_packs(), &keys)).unwrap();
        };
        let exit_code_of = |by: &str, dismissed: &serde_json::Value| -> i32 {
            let path = std::env::temp_dir().join(format!("yadori-check-{by}-{}.yadori", std::process::id()));
            std::fs::write(&path, dismissed.to_string()).unwrap();
            let code = run(&[path.to_str().unwrap(), "--json"]);
            std::fs::remove_file(&path).unwrap();
            return code;
        };
        assert_eq!(exit_code_of("agent", &dismissed_by("agent")), 1);
        assert_eq!(exit_code_of("person", &dismissed_by("person")), 0);

        // A dismissal doesn't outlive what was dismissed
        let mut grown = dismissed_by("person");
        grown["runs"]["pump-to-tap"]["length"]["metres"] = serde_json::json!(1500);
        assert_eq!(exit_code_of("grown", &grown), 1);
    }

    #[test]
    fn a_missing_file_or_a_bad_flag_cannot_run() {
        assert_eq!(run(&["/no/such/file.yadori"]), 2);
        assert_eq!(run(&["--nope"]), 2);
        assert_eq!(run(&[]), 2);
    }
}
