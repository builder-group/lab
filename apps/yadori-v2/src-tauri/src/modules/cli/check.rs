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
        println!("{severity}{dismissed}: {}. {}", finding.title, finding.explanation);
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
    fn the_sample_project_has_an_error_so_it_exits_with_one() {
        let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/sample-van.yadori");
        assert_eq!(run(&[file, "--json"]), 1);
    }

    #[test]
    fn a_missing_file_or_a_bad_flag_cannot_run() {
        assert_eq!(run(&["/no/such/file.yadori"]), 2);
        assert_eq!(run(&["--nope"]), 2);
        assert_eq!(run(&[]), 2);
    }
}
