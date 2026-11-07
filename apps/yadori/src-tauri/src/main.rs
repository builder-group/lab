// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// One binary: no arguments opens the app, a subcommand runs headless and exits
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = match args.first().map(String::as_str) {
        None => {
            yadori_lib::run();
            return;
        }
        // macOS may pass a process serial number when launching the bundle
        Some(arg) if arg.starts_with("-psn_") => {
            yadori_lib::run();
            return;
        }
        Some("check") => yadori_lib::cli::check(&args[1..]),
        Some("suggest") => yadori_lib::cli::suggest(&args[1..]),
        Some("simulate") => yadori_lib::cli::simulate(&args[1..]),
        Some("materials") => yadori_lib::cli::materials(&args[1..]),
        Some("pack") => yadori_lib::cli::pack(&args[1..]),
        Some("part") => yadori_lib::cli::part(&args[1..]),
        Some("mcp") => yadori_lib::cli::mcp(),
        Some("--help" | "-h" | "help") => yadori_lib::cli::help(),
        Some("--version" | "-V") => yadori_lib::cli::version(),
        Some(arg) if arg.ends_with(".yadori") => {
            yadori_lib::run_with_file(std::path::absolute(arg).unwrap_or_else(|_| arg.into()));
            return;
        }
        Some(_) => yadori_lib::cli::usage(),
    };
    std::process::exit(code);
}
