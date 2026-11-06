//! The headless side of the binary. These link the core natively and open no window, so they work on a file with the app
//! closed.
//!
//! Exit codes: 0 fine, 1 the file has problems (an open error, or an invalid pack or part), 2 it couldn't run.

mod analysis;
mod check;
mod pack;
mod part;

use crate::modules::packs::{load_all, PackFolders};
pub use analysis::{materials, simulate, suggest};
pub use check::check;
pub use pack::pack;
pub use part::part;
use yadori_core::project::Project;
use yadori_core::{parse_project, Pack, ValidationIssue};

const USAGE: &str = "Yadori designs a van's wiring and plumbing. With no command it opens the app.

Check a project file, with the app open or closed:
  yadori check <file> [--json]         The checks: errors, warnings and what's not verified
  yadori suggest <file> [--json]       Suggested wire sizes and fuse ratings, with their working
  yadori simulate <file> [--json]      What flows for what's switched on
         [--on <ids>] [--off <ids>]    Try a scenario, without changing the file
         [--all-on]                    Start with everything on
  yadori materials <file> [--json]     The parts list, the rolls to buy and the budget

Work with packs and parts:
  yadori pack validate <dir> [--json]  Check a pack folder
  yadori part validate <file> [--json] [--svg <file>]
                                       Check a part and its drawing, and write nothing
  yadori part import <dir> [--json] [--replace] [--dry-run]
                                       Add a folder of parts to your own pack

For agents:
  yadori mcp                           Local MCP server. Connect it from Yadori's Agent menu.

Options:
  --json        Print JSON, for scripts and agents
  -h, --help    Show this, or a command's help with `yadori <command> --help`
  -V, --version Show the version

Exit codes:
  0  Fine. For `check`, no open error: this doesn't say the system is safe, only that no check found an error.
  1  The file has problems: an open error, or an invalid pack or part.
  2  It couldn't run: a bad command, a missing file, or a file that isn't a valid project.

Read more in docs/agents.md and docs/packs.md.";

const CHECK_HELP: &str = "yadori check <file> [--json]

Runs every check on a project and prints what it finds. `not-verified` means something is unknown, and is never a pass. It says what an agent dismissed or stated. An agent can't close an error: its dismissal of one is a proposal, and the error stays open until the person accepts it.

Exit codes: 0 no open error, 1 at least one open error, 2 it couldn't run.";

const SUGGEST_HELP: &str = "yadori suggest <file> [--json]

Prints suggested wire sizes and fuse ratings with their working. A value a person picked by hand is shown beside it and never overwritten. This changes nothing.

Exit codes: 0 it ran, 2 it couldn't run.";

const SIMULATE_HELP: &str = "yadori simulate <file> [--json] [--on <ids>] [--off <ids>] [--all-on]

Works out what flows: current or flow per connection, the value at each port and the state of each device, for what the project has switched on. `--on` and `--off` take placement IDs separated by commas, and try a scenario without changing the file.

Exit codes: 0 it ran, 2 it couldn't run.";

const MATERIALS_HELP: &str = "yadori materials <file> [--json]

Prints the parts list, the rolls to buy and the budget. A total says when it's incomplete, rather than treating an unknown price as zero.

Exit codes: 0 it ran, 2 it couldn't run.";

const PACK_HELP: &str = "yadori pack validate <dir> [--json]

Checks a pack folder and reports every problem at once, each with a named code and a path. Drawings get the strict check from the art guide. See docs/packs.md.

Exit codes: 0 valid, 1 invalid, 2 it couldn't run.";

const PART_HELP: &str = "yadori part validate <file> [--json] [--svg <file>]
  Checks one part and its drawing and writes nothing: the drawing against the body, allowed elements only, no text or logos, ports inside the body, unknowns said out loud, and every fact sourced. The drawing is `--svg`, or `name.svg` beside the part, or the part's `art` path.

yadori part import <dir> [--json] [--replace] [--dry-run]
  Adds each part in a folder to your own pack, so it's in the Catalog. A part is `name.json`, flat or under `parts/`, with `name.svg` beside it or at its `art` path, and an optional `name.png`, `.jpg`, `.jpeg` or `.webp`, your own photo of it. A `port-kinds.json` brings new kinds of connection. Invalid parts are reported and the valid ones still go in.

Exit codes: 0 all fine, 1 some part is invalid, 2 it couldn't run.";

pub fn usage() -> i32 {
    eprintln!("{USAGE}");
    return 2;
}

/// `yadori --help`
pub fn help() -> i32 {
    println!("{USAGE}");
    return 0;
}

pub fn version() -> i32 {
    println!("yadori {}", env!("CARGO_PKG_VERSION"));
    return 0;
}

/// `yadori mcp`
pub fn mcp() -> i32 {
    return crate::modules::mcp::stdio::run();
}

/// A command's own `--help`, when it was asked for
fn asked_for_help(args: &[String], text: &str) -> bool {
    let is_asked = args.iter().any(|arg| arg == "--help" || arg == "-h");
    if is_asked {
        println!("{text}");
    }
    return is_asked;
}

struct Parsed<'a> {
    positional: Vec<&'a str>,
    is_json: bool,
    flags: Vec<&'a str>,
    values: Vec<(&'a str, &'a str)>,
}

impl<'a> Parsed<'a> {
    fn has(&self, flag: &str) -> bool {
        return self.flags.contains(&flag);
    }

    fn value(&self, name: &str) -> Option<&'a str> {
        return self.values.iter().find(|(key, _)| *key == name).map(|(_, value)| *value);
    }
}

/// Splits `--json` and the named flags and values from the other arguments. Anything else with a dash is a usage error.
fn parse_with<'a>(args: &'a [String], flags: &[&str], values: &[&str]) -> Option<Parsed<'a>> {
    let mut parsed = Parsed {
        positional: Vec::new(),
        is_json: false,
        flags: Vec::new(),
        values: Vec::new(),
    };
    let mut rest = args.iter();
    while let Some(arg) = rest.next() {
        match arg.as_str() {
            "--json" => parsed.is_json = true,
            flag if flags.contains(&flag) => parsed.flags.push(flag),
            name if values.contains(&name) => parsed.values.push((name, rest.next()?.as_str())),
            flag if flag.starts_with('-') => return None,
            value => parsed.positional.push(value),
        }
    }
    return Some(parsed);
}

/// Splits `--json` from the other arguments. Any other flag is a usage error.
fn parse_args(args: &[String]) -> Option<(Vec<&str>, bool)> {
    return parse_with(args, &[], &[]).map(|parsed| (parsed.positional, parsed.is_json));
}

/// Reads and validates a project, or says why not and gives the exit code
fn read_project(file: &str, is_json: bool) -> Result<Project, i32> {
    let text = std::fs::read_to_string(file).map_err(|error| {
        eprintln!("Can't read {file}: {error}");
        return 2;
    })?;
    return parse_project(&text).map_err(|issues| report_invalid(file, &issues, is_json));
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

/// Every valid pack, saying on stderr which ones weren't, so stdout stays clean for `--json`
fn load_packs() -> Vec<Pack> {
    let mut packs = Vec::new();
    for load in load_all(&PackFolders::of_this_binary()) {
        for issue in &load.issues {
            eprintln!("Pack not loaded, {}: {issue}", load.location);
        }
        packs.extend(load.pack);
    }
    return packs;
}

fn print_json(value: &serde_json::Value) {
    println!("{}", serde_json::to_string_pretty(value).expect("JSON values serialize"));
}

/// How a fact reads for a person. Unknown stays a word and never becomes a number.
fn fact_text(fact: &yadori_core::fact::Fact<yadori_core::fact::FactValue>) -> String {
    let Some(known) = fact.details() else {
        return "not verified".to_string();
    };
    let value = serde_json::to_value(&known.value).map(|value| value.to_string().trim_matches('"').to_string()).unwrap_or_default();
    return match &known.unit {
        Some(unit) => format!("{value} {unit}"),
        None => value,
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    fn strings(items: &[&str]) -> Vec<String> {
        return items.iter().map(ToString::to_string).collect();
    }

    #[test]
    fn splits_flags_and_values_from_positions() {
        let args = strings(&["file", "--json", "--on", "a,b", "--all-on"]);
        let parsed = parse_with(&args, &["--all-on"], &["--on"]).unwrap();
        assert_eq!(parsed.positional, ["file"]);
        assert!(parsed.is_json);
        assert!(parsed.has("--all-on"));
        assert_eq!(parsed.value("--on"), Some("a,b"));
    }

    #[test]
    fn an_unknown_flag_or_a_value_with_nothing_after_it_is_a_usage_error() {
        assert!(parse_with(&strings(&["--nope"]), &[], &[]).is_none());
        assert!(parse_with(&strings(&["--on"]), &[], &["--on"]).is_none());
    }

    #[test]
    fn the_usage_names_every_command_and_the_exit_codes() {
        for word in ["check", "suggest", "simulate", "materials", "pack validate", "part validate", "part import", "mcp", "Exit codes", "--help"] {
            assert!(USAGE.contains(word), "{word}");
        }
    }

    #[test]
    fn help_is_not_a_usage_error() {
        assert_eq!(help(), 0);
        assert_eq!(version(), 0);
    }

    #[test]
    fn a_commands_help_answers_without_needing_a_file() {
        assert_eq!(check(&strings(&["--help"])), 0);
        assert_eq!(suggest(&strings(&["--help"])), 0);
        assert_eq!(simulate(&strings(&["-h"])), 0);
        assert_eq!(materials(&strings(&["--help"])), 0);
        assert_eq!(pack(&strings(&["--help"])), 0);
        assert_eq!(part(&strings(&["--help"])), 0);
    }
}
