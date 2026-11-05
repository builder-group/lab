use super::{parse_args, usage};
use crate::environment::configs::app::AppConfig;
use crate::modules::packs::{load_all, PackFolders};
use yadori_core::{analyze, parse_project, Analysis, Pack, Severity, ValidationIssue};

pub fn check(args: &[String]) -> i32 {
    let Some((positional, is_json)) = parse_args(args) else {
        return usage();
    };
    let [file] = positional[..] else {
        return usage();
    };

    let text = match std::fs::read_to_string(file) {
        Ok(text) => text,
        Err(error) => {
            eprintln!("Can't read {file}: {error}");
            return 2;
        }
    };
    let project = match parse_project(&text) {
        Ok(project) => project,
        Err(issues) => return report_invalid(file, &issues, is_json),
    };

    let context = AppConfig::tauri_context();
    let folders = PackFolders::resolve(&context.config().identifier, context.package_info());
    let mut packs: Vec<Pack> = Vec::new();
    for load in load_all(&folders) {
        for issue in &load.issues {
            eprintln!("Pack not loaded, {}: {issue}", load.location);
        }
        packs.extend(load.pack);
    }

    let analysis = analyze(&project, &packs);
    if is_json {
        println!("{}", serde_json::to_string_pretty(&analysis).expect("the analysis serializes"));
    } else {
        print_summary(&analysis);
    }

    let has_open_error = analysis.findings.iter().any(|finding| finding.severity == Severity::Error && !finding.is_dismissed);
    return if has_open_error { 1 } else { 0 };
}

fn report_invalid(file: &str, issues: &[ValidationIssue], is_json: bool) -> i32 {
    if is_json {
        println!("{}", serde_json::json!({ "issues": issues }));
    } else {
        eprintln!("{file} is not a valid project:");
        for issue in issues {
            eprintln!("  {issue}");
        }
    }
    return 2;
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
    println!("This is not a statement that the system is safe. Have a qualified person check the installation.");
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
