//! The headless side of the binary: `check`, `pack validate` and `mcp`. These link the core natively, with no window.
//!
//! Exit codes: 0 fine, 1 the file has problems (errors found, or a pack is invalid), 2 it couldn't run.

mod check;
mod pack;

pub use check::check;
pub use pack::pack;

const USAGE: &str = "Usage:
  yadori                               Open the app
  yadori check <file.yadori> [--json]  Analyse a project and print its findings
  yadori pack validate <dir> [--json]  Validate a pack folder
  yadori mcp                           Local MCP server for agents";

pub fn usage() -> i32 {
    eprintln!("{USAGE}");
    return 2;
}

/// `yadori mcp`: not implemented yet
pub fn mcp() -> i32 {
    eprintln!("yadori mcp isn't implemented yet: the MCP server is still to come.");
    return 2;
}

/// Splits `--json` from the other arguments. Any other flag is a usage error.
fn parse_args(args: &[String]) -> Option<(Vec<&str>, bool)> {
    let mut is_json = false;
    let mut positional = Vec::new();
    for arg in args {
        match arg.as_str() {
            "--json" => is_json = true,
            flag if flag.starts_with('-') => return None,
            value => positional.push(value),
        }
    }
    return Some((positional, is_json));
}
