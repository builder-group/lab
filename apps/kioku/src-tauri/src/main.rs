// Prevents an additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `kioku mcp` serves agents on stdin and stdout instead of opening a window, see modules/agents/mcp.rs
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        std::process::exit(kioku_lib::run_mcp());
    }
    // `kioku import-notion <workspace> <export>` imports without a window, see modules/import/mod.rs
    if std::env::args().nth(1).as_deref() == Some("import-notion") {
        let args: Vec<String> = std::env::args().skip(2).collect();
        std::process::exit(kioku_lib::run_import(&args));
    }
    // `kioku notion-record --out <folder>` records Notion's API answers, and `kioku import-notion-api <workspace>`
    // imports through the API or from a recording, see modules/import/notion_api/mod.rs
    if std::env::args().nth(1).as_deref() == Some("notion-record") {
        let args: Vec<String> = std::env::args().skip(2).collect();
        std::process::exit(kioku_lib::run_notion_record(&args));
    }
    if std::env::args().nth(1).as_deref() == Some("import-notion-api") {
        let args: Vec<String> = std::env::args().skip(2).collect();
        std::process::exit(kioku_lib::run_notion_api_import(&args));
    }
    // `kioku convert-toggles <workspace> [--dry-run]` turns `<details>` into `:::toggle`, see modules/markdown/convert.rs
    if std::env::args().nth(1).as_deref() == Some("convert-toggles") {
        let args: Vec<String> = std::env::args().skip(2).collect();
        std::process::exit(kioku_lib::run_convert_toggles(&args));
    }
    // `kioku serve` runs the commands over HTTP instead of opening a window, see app/bridge.rs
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
    #[cfg(not(debug_assertions))]
    if std::env::args().nth(1).as_deref() == Some("serve") {
        eprintln!("`kioku serve` is part of debug builds only. Run it with `pnpm --filter @repo/kioku dev:web`.");
        std::process::exit(2);
    }
    kioku_lib::run();
}
