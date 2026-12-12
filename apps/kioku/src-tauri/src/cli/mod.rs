//! The commands `kioku` runs in a terminal instead of opening a window. Each parses its arguments here, calls a
//! module's plain function and answers the process's exit code: 0 when it succeeded, 1 when it failed and 2 for
//! arguments it can't take.

mod app;
mod import;
mod mcp;
mod serve;

/// Runs the command `args` name, the process's arguments after the program, and answers its exit code; `None` when
/// they name none, for the app to open its window
pub fn run(args: &[String]) -> Option<i32> {
    // The app too, which starts here
    crate::environment::log::note_panics();
    let (command, rest) = args.split_first()?;
    let code = match command.as_str() {
        "app" => app::run(rest),
        "mcp" => mcp::run(rest),
        "serve" => serve::run(rest),
        "import-notion" => import::import_notion(rest),
        "import-notion-api" => import::import_notion_api(rest),
        "notion-record" => import::notion_record(rest),
        _ => return None,
    };
    return Some(code);
}

/// The value after the option `name`, such as `3` of `--rate 3`
fn flag<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
    let at = args.iter().position(|a| a == name)?;
    return args.get(at + 1).map(String::as_str);
}
