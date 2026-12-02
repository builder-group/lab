// Prevents an additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // A command such as `kioku mcp` runs in the terminal instead of opening a window, see cli/mod.rs
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(code) = kioku_lib::run_cli(&args) {
        std::process::exit(code);
    }
    kioku_lib::run();
}
