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
        println!("{severity}{dismissed}: {}. {}", finding.title, finding.summary);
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
    fn a_project_with_an_open_error_exits_with_one_and_the_sample_with_none_exits_with_zero() {
        let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../fixtures/sample-van.yadori");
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
