//! `kioku mcp [--read-only]`: serves agents such as Claude Code on stdin and stdout, see `modules::agents::mcp`

pub fn run(args: &[String]) -> i32 {
    let mut is_read_only = false;
    for arg in args {
        match arg.as_str() {
            "--read-only" => is_read_only = true,
            other => {
                eprintln!("Unknown option {other}. Usage: kioku mcp [--read-only]");
                return 2;
            }
        }
    }
    return match crate::modules::agents::mcp::serve(is_read_only) {
        Ok(()) => 0,
        Err(message) => {
            eprintln!("{message}");
            1
        }
    };
}
