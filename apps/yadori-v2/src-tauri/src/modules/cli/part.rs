//! `yadori part validate` and `yadori part import`: the same checks and the same writer as the `add_part` tool

use super::{asked_for_help, parse_with, print_json, usage, PART_HELP};
use crate::modules::catalog::import::{part_files, submission_from_file};
use crate::modules::catalog::user_pack::{submit, Accepted, Rejected, Submission};
use crate::modules::catalog::PartIssue;
use crate::modules::packs::PackFolders;
use serde_json::json;
use std::path::Path;

pub fn part(args: &[String]) -> i32 {
    if asked_for_help(args, PART_HELP) {
        return 0;
    }
    return match args.split_first() {
        Some((subcommand, rest)) if subcommand == "validate" => validate(rest, &PackFolders::of_this_binary()),
        Some((subcommand, rest)) if subcommand == "import" => import(rest, &PackFolders::of_this_binary()),
        _ => usage(),
    };
}

fn validate(args: &[String], folders: &PackFolders) -> i32 {
    let Some(parsed) = parse_with(args, &[], &["--svg"]) else {
        return usage();
    };
    let [file] = parsed.positional[..] else {
        return usage();
    };
    let submission = match submission_from_file(Path::new(file), parsed.value("--svg").map(Path::new)) {
        Ok(submission) => submission,
        Err(message) => {
            eprintln!("{message}");
            return 2;
        }
    };
    let result = submit(folders, Submission { is_validate_only: true, ..submission });
    if parsed.is_json {
        print_json(&result.as_ref().map_or_else(|rejected| json!({ "ok": false, "issues": rejected.issues, "warnings": rejected.warnings }), |accepted| json!({ "ok": true, "part": accepted })));
    } else {
        print_result(file, &result);
    }
    return if result.is_ok() { 0 } else { 1 };
}

fn import(args: &[String], folders: &PackFolders) -> i32 {
    let Some(parsed) = parse_with(args, &["--replace", "--dry-run"], &[]) else {
        return usage();
    };
    let [folder] = parsed.positional[..] else {
        return usage();
    };
    if !Path::new(folder).is_dir() {
        eprintln!("{folder} is not a folder");
        return 2;
    }
    let files = part_files(Path::new(folder));
    if files.is_empty() {
        eprintln!("{folder} has no part files: a part is `name.json`, flat or under `parts/`");
        return 2;
    }

    let mut had_problem = false;
    let mut reports = Vec::new();
    for file in &files {
        let name = file.display().to_string();
        let result = submission_from_file(file, None).map_err(|message| Rejected {
            issues: vec![PartIssue::new("part-unreadable", &name, message)],
            warnings: Vec::new(),
        });
        let result = result.and_then(|submission| {
            return submit(
                folders,
                Submission {
                    is_replacing: parsed.has("--replace"),
                    is_validate_only: parsed.has("--dry-run"),
                    ..submission
                },
            );
        });
        had_problem |= result.is_err();
        if parsed.is_json {
            reports.push(result.as_ref().map_or_else(|rejected| json!({ "file": name, "ok": false, "issues": rejected.issues, "warnings": rejected.warnings }), |accepted| json!({ "file": name, "ok": true, "part": accepted })));
        } else {
            print_result(&name, &result);
        }
    }
    if parsed.is_json {
        print_json(&json!({ "ok": !had_problem, "parts": reports }));
    }
    return if had_problem { 1 } else { 0 };
}

fn print_result(name: &str, result: &Result<Accepted, Rejected>) {
    match result {
        Ok(accepted) => {
            let verb = match (accepted.is_written, accepted.is_replaced) {
                (false, _) => "is valid",
                (true, true) => "replaced in your pack",
                (true, false) => "added to your pack",
            };
            println!("{}: {verb}", accepted.part_id);
            for warning in &accepted.warnings {
                println!("  Warning, {warning}");
            }
            if !accepted.unknowns.is_empty() {
                println!("  Stays unknown: {}", accepted.unknowns.join(", "));
            }
        }
        Err(rejected) => {
            eprintln!("{name} is not a valid part:");
            for issue in &rejected.issues {
                eprintln!("  {issue}");
            }
            for warning in &rejected.warnings {
                eprintln!("  Warning, {warning}");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    static NEXT: AtomicU32 = AtomicU32::new(0);

    fn scratch() -> PathBuf {
        let folder = std::env::temp_dir().join(format!("yadori-cli-part-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::SeqCst)));
        fs::create_dir_all(&folder).unwrap();
        return folder;
    }

    fn folders(user: &Path) -> PackFolders {
        return PackFolders {
            bundled: Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("../packs")),
            user: Some(user.to_path_buf()),
        };
    }

    fn strings(items: &[&str]) -> Vec<String> {
        return items.iter().map(ToString::to_string).collect();
    }

    fn write_part(folder: &Path, name: &str) {
        let part = json!({
            "id": name,
            "name": "A part",
            "brand": null,
            "model": null,
            "category": null,
            "unit": "piece",
            "body": { "width": { "value": 20, "unit": "mm", "source": "s" }, "height": { "value": 10, "unit": "mm", "source": "s" }, "depth": null },
            "image": null,
            "referenceImage": null,
            "material": null,
            "price": null,
            "sources": { "s": { "title": "Measured", "link": null, "date": "2026-11-05", "access": "private" } }
        });
        fs::write(folder.join(format!("{name}.json")), part.to_string()).unwrap();
        fs::write(folder.join(format!("{name}.svg")), "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 20 10\"><g id=\"body\"><rect width=\"20\" height=\"10\"/></g></svg>").unwrap();
    }

    #[test]
    fn validate_reads_the_drawing_beside_the_part_and_writes_nothing() {
        let (user, parts) = (scratch(), scratch());
        write_part(&parts, "good");
        let file = parts.join("good.json").display().to_string();
        assert_eq!(validate(&strings(&[&file, "--json"]), &folders(&user)), 0);
        assert_eq!(fs::read_dir(&user).unwrap().count(), 0);

        let svg = parts.join("good.svg");
        fs::write(&svg, "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 99 10\"><rect width=\"99\" height=\"10\"/></svg>").unwrap();
        assert_eq!(validate(&strings(&[&file]), &folders(&user)), 1);
        fs::remove_dir_all(user).unwrap();
        fs::remove_dir_all(parts).unwrap();
    }

    #[test]
    fn validate_cant_run_on_a_missing_file() {
        let user = scratch();
        assert_eq!(validate(&strings(&["/no/such.json"]), &folders(&user)), 2);
        assert_eq!(validate(&strings(&[]), &folders(&user)), 2);
        fs::remove_dir_all(user).unwrap();
    }

    #[test]
    fn import_adds_the_valid_parts_and_reports_the_rest() {
        let (user, parts) = (scratch(), scratch());
        write_part(&parts, "one");
        write_part(&parts, "two");
        fs::write(parts.join("bad.json"), "{ \"id\": \"bad\" }").unwrap();
        let folder = parts.display().to_string();
        assert_eq!(import(&strings(&[&folder, "--json"]), &folders(&user)), 1);
        assert!(user.join("my-parts/parts/one.json").is_file());
        assert!(user.join("my-parts/art/two.svg").is_file());
        assert!(!user.join("my-parts/parts/bad.json").exists());
        fs::remove_dir_all(user).unwrap();
        fs::remove_dir_all(parts).unwrap();
    }

    #[test]
    fn a_dry_run_writes_nothing_and_a_second_import_needs_replace() {
        let (user, parts) = (scratch(), scratch());
        write_part(&parts, "one");
        let folder = parts.display().to_string();
        assert_eq!(import(&strings(&[&folder, "--dry-run"]), &folders(&user)), 0);
        assert!(!user.join("my-parts").exists());
        assert_eq!(import(&strings(&[&folder]), &folders(&user)), 0);
        assert_eq!(import(&strings(&[&folder]), &folders(&user)), 1);
        assert_eq!(import(&strings(&[&folder, "--replace"]), &folders(&user)), 0);
        fs::remove_dir_all(user).unwrap();
        fs::remove_dir_all(parts).unwrap();
    }

    #[test]
    fn import_needs_a_folder_with_parts() {
        let (user, empty) = (scratch(), scratch());
        assert_eq!(import(&strings(&["/no/such/folder"]), &folders(&user)), 2);
        assert_eq!(import(&strings(&[&empty.display().to_string()]), &folders(&user)), 2);
        fs::remove_dir_all(user).unwrap();
        fs::remove_dir_all(empty).unwrap();
    }

    #[test]
    fn a_subcommand_is_needed() {
        assert_eq!(part(&strings(&[])), 2);
        assert_eq!(part(&strings(&["nope"])), 2);
    }
}
