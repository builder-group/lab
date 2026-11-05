// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// One binary: no arguments opens the app, a subcommand runs headless and exits
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = match args.first().map(String::as_str) {
        None => {
            yadori_v2_lib::run();
            return;
        }
        // macOS may pass a process serial number when launching the bundle
        Some(arg) if arg.starts_with("-psn_") => {
            yadori_v2_lib::run();
            return;
        }
        Some("check") => yadori_v2_lib::cli::check(&args[1..]),
        Some("pack") => yadori_v2_lib::cli::pack(&args[1..]),
        Some("mcp") => yadori_v2_lib::cli::mcp(),
        Some(_) => yadori_v2_lib::cli::usage(),
    };
    std::process::exit(code);
}
