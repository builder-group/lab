use super::{parse_args, usage};
use crate::modules::packs::load_folder;
use std::path::Path;
use yadori_core::PackLoadOrigin;

/// `yadori pack validate <dir> [--json]`
pub fn pack(args: &[String]) -> i32 {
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

    let load = load_folder(PackLoadOrigin::User, Path::new(folder));
    if is_json {
        println!("{}", serde_json::json!({ "ok": load.pack.is_some(), "issues": load.issues }));
    } else if let Some(pack) = &load.pack {
        println!("{} {} is valid: {} parts, {} port kinds, {} rules", pack.manifest.id, pack.manifest.version, pack.parts.len(), pack.port_kinds.len(), pack.rules.len());
    } else {
        eprintln!("{folder} is not a valid pack:");
        for issue in &load.issues {
            eprintln!("  {issue}");
        }
    }
    return if load.pack.is_some() { 0 } else { 1 };
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(args: &[&str]) -> i32 {
        return pack(&args.iter().map(|arg| arg.to_string()).collect::<Vec<_>>());
    }

    #[test]
    fn validates_the_sample_pack() {
        assert_eq!(run(&["validate", concat!(env!("CARGO_MANIFEST_DIR"), "/../packs/core-sample")]), 0);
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
}
