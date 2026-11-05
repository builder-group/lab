use super::{asked_for_help, load_packs, parse_args, print_json, read_project, usage, CHECK_HELP};
use crate::modules::mcp::read_tools::NOT_A_SAFETY_STATEMENT;
use serde_json::json;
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
    for finding in &analysis.findings {
        let severity = serde_json::to_value(finding.severity).ok().and_then(|value| value.as_str().map(str::to_string)).unwrap_or_default();
        let dismissed = if finding.is_dismissed { " (dismissed)" } else { "" };
        println!("{severity}{dismissed}: {}. {}", finding.title, finding.summary);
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
    fn a_project_with_an_open_error_exits_with_one_and_the_sample_with_none_exits_with_zero() {
        let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/example-van.yadori");
        assert_eq!(run(&[file, "--json"]), 0);

        // A run longer than any roll of its material is an error whatever the domain
        let text = std::fs::read_to_string(file).unwrap();
        let mut project: serde_json::Value = serde_json::from_str(&text).unwrap();
        project["runs"]["positive-link"]["length"]["metres"] = serde_json::json!(500);
        let too_long = std::env::temp_dir().join(format!("yadori-check-{}.yadori", std::process::id()));
        std::fs::write(&too_long, project.to_string()).unwrap();
        let code = run(&[too_long.to_str().unwrap(), "--json"]);
        std::fs::remove_file(&too_long).unwrap();
        assert_eq!(code, 1);
    }

    #[test]
    fn a_missing_file_or_a_bad_flag_cannot_run() {
        assert_eq!(run(&["/no/such/file.yadori"]), 2);
        assert_eq!(run(&["--nope"]), 2);
        assert_eq!(run(&[]), 2);
    }
}
