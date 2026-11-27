// Prevents an additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `kioku serve` runs the commands over HTTP instead of opening a window, see bridge.rs
    #[cfg(debug_assertions)]
    {
        let args: Vec<String> = std::env::args().skip(1).collect();
        if args.first().map(String::as_str) == Some("serve") {
            if let Err(message) = kioku_lib::serve(&args[1..]) {
                eprintln!("{message}");
                std::process::exit(1);
            }
            return;
        }
    }
    kioku_lib::run();
}
