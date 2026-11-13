// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("mcp") => std::process::exit(midimarble_v4_lib::run_mcp()),
        Some("split") => std::process::exit(midimarble_v4_lib::run_split(&args[2..])),
        _ => {}
    }
    midimarble_v4_lib::run();
}
