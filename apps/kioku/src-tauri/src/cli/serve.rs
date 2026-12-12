//! `kioku serve [--port 1461] [--origin <url>] [folder]`: the command table over HTTP for the web build and the e2e
//! tests, in debug builds only, see `app::bridge`. The folder, or `KIOKU_WORKSPACE`, is what `launch_workspace`
//! answers.

#[cfg(debug_assertions)]
use crate::app::bridge::{self, Config};

#[cfg(debug_assertions)]
pub fn run(args: &[String]) -> i32 {
    return match parse(args).and_then(bridge::serve) {
        Ok(()) => 0,
        Err(message) => {
            eprintln!("{message}");
            1
        }
    };
}

#[cfg(not(debug_assertions))]
pub fn run(_args: &[String]) -> i32 {
    eprintln!(
        "`kioku serve` is part of debug builds only. Run it with `pnpm dev:web` in the app's folder."
    );
    return 2;
}

#[cfg(debug_assertions)]
fn parse(args: &[String]) -> Result<Config, String> {
    let mut config = Config::default();
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--port" => {
                let value = args.next().ok_or("--port needs a number")?;
                config.port = value.parse().map_err(|_| format!("{value} isn't a port"))?;
            }
            "--origin" => {
                config.origin = args.next().ok_or("--origin needs a URL")?.clone();
            }
            other if other.starts_with('-') => return Err(format!("Unknown option {other}")),
            folder => config.workspace = Some(folder.to_string()),
        }
    }
    return Ok(config);
}

// `parse` is part of debug builds only, as `kioku serve` is
#[cfg(all(test, debug_assertions))]
mod tests {
    use super::*;

    #[test]
    fn parses_port_origin_and_folder() {
        let args = [
            "--port",
            "1463",
            "--origin",
            "http://localhost:1462",
            "/tmp/notes",
        ]
        .map(String::from);
        let config = parse(&args).unwrap();
        assert_eq!(config.port, 1463);
        assert_eq!(config.origin, "http://localhost:1462");
        assert_eq!(config.workspace.as_deref(), Some("/tmp/notes"));
    }
}
