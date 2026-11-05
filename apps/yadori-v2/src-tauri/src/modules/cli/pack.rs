use super::{asked_for_help, parse_args, usage, PACK_HELP};
use crate::modules::catalog::drawing::{review_drawing, BodySize};
use crate::modules::catalog::PartIssue;
use crate::modules::packs::{load_folder, PackFolders};
use std::path::Path;
use yadori_core::{Pack, PackLoadOrigin};

/// `yadori pack validate <dir> [--json]`
pub fn pack(args: &[String]) -> i32 {
    if asked_for_help(args, PACK_HELP) {
        return 0;
    }
    let Some((subcommand, rest)) = args.split_first() else {
        return usage();
    };
    if subcommand != "validate" {
        return usage();
    }
    let Some((positional, is_json)) = parse_args(rest) else {
        return usage();
    };
    let [folder] = positional[..] else {
        return usage();
    };
    if !Path::new(folder).is_dir() {
        eprintln!("{folder} is not a folder");
        return 2;
    }

    let load = load_folder(origin_of(Path::new(folder)), Path::new(folder));
    let core_issues: Vec<PartIssue> = load.issues.iter().map(PartIssue::from_core).collect();
    let (drawing_issues, warnings) = load.pack.as_ref().map_or_else(|| (Vec::new(), Vec::new()), review_drawings);
    let issues: Vec<&PartIssue> = core_issues.iter().chain(drawing_issues.iter()).collect();
    let is_valid = load.pack.is_some() && issues.is_empty();

    if is_json {
        println!("{}", serde_json::json!({ "ok": is_valid, "issues": issues, "warnings": warnings }));
    } else {
        for warning in &warnings {
            println!("Warning, {warning}");
        }
        match (&load.pack, is_valid) {
            (Some(pack), true) => println!("{} {} is valid: {} parts, {} port kinds, {} rules", pack.manifest.id, pack.manifest.version, pack.parts.len(), pack.port_kinds.len(), pack.rules.len()),
            _ => {
                eprintln!("{folder} is not a valid pack:");
                for issue in &issues {
                    eprintln!("  {issue}");
                }
            }
        }
    }
    return if is_valid { 0 } else { 1 };
}

/// A folder in the person's own pack folder may embed their own images. Any other pack stores links.
fn origin_of(folder: &Path) -> PackLoadOrigin {
    let user = PackFolders::of_this_binary().user.and_then(|user| user.canonicalize().ok());
    let is_users = user.zip(folder.canonicalize().ok()).is_some_and(|(user, folder)| folder.starts_with(user));
    return if is_users { PackLoadOrigin::User } else { PackLoadOrigin::Bundled };
}

/// The art guide's strict check on each drawing a part uses, on top of the core's own
fn review_drawings(pack: &Pack) -> (Vec<PartIssue>, Vec<PartIssue>) {
    let mut issues = Vec::new();
    let mut warnings = Vec::new();
    for part in &pack.parts {
        let Some(svg) = part.art.as_ref().and_then(|path| pack.art.get(path)) else {
            continue;
        };
        let body = part.body.as_ref();
        let size = BodySize {
            width: body.and_then(|body| body.width.details()).map(|known| known.value.0),
            height: body.and_then(|body| body.height.details()).map(|known| known.value.0),
        };
        let review = review_drawing(svg, size, part.art.as_deref().unwrap_or_default());
        issues.extend(review.issues);
        warnings.extend(review.warnings);
    }
    return (issues, warnings);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(args: &[&str]) -> i32 {
        return pack(&args.iter().map(|arg| arg.to_string()).collect::<Vec<_>>());
    }

    #[test]
    fn validates_the_sample_pack() {
        assert_eq!(run(&["validate", concat!(env!("CARGO_MANIFEST_DIR"), "/../crates/core/tests/packs/core-sample")]), 0);
    }

    #[test]
    fn rejects_a_folder_that_is_not_a_pack() {
        assert_eq!(run(&["validate", concat!(env!("CARGO_MANIFEST_DIR"), "/../docs")]), 1);
    }

    #[test]
    fn needs_a_subcommand_and_a_real_folder() {
        assert_eq!(run(&[]), 2);
        assert_eq!(run(&["publish"]), 2);
        assert_eq!(run(&["validate", "/no/such/folder"]), 2);
    }

    #[test]
    fn the_strict_check_rejects_writing_in_a_drawing_the_core_lets_through() {
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../crates/core/tests/packs/core-sample");
        let copy = std::env::temp_dir().join(format!("yadori-pack-strict-{}", std::process::id()));
        for folder in ["parts", "art", "rules"] {
            std::fs::create_dir_all(copy.join(folder)).unwrap();
            for entry in std::fs::read_dir(source.join(folder)).unwrap().flatten() {
                std::fs::copy(entry.path(), copy.join(folder).join(entry.file_name())).unwrap();
            }
        }
        std::fs::copy(source.join("pack.json"), copy.join("pack.json")).unwrap();
        std::fs::copy(source.join("port-kinds.json"), copy.join("port-kinds.json")).unwrap();
        assert_eq!(run(&["validate", copy.to_str().unwrap()]), 0);
        let art = copy.join("art/battery.svg");
        let svg = std::fs::read_to_string(&art).unwrap().replace("</svg>", "<text>Brand</text></svg>");
        std::fs::write(&art, svg).unwrap();
        assert_eq!(run(&["validate", copy.to_str().unwrap()]), 1);
        std::fs::remove_dir_all(copy).unwrap();
    }
}
