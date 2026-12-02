//! The editor's two calls on the command line, for the editor kernel's tests (`src/modules/editor/testing`):
//! `cargo run --example json` reads one request from stdin and prints the answer, as `parse_page` and
//! `serialize_page` give it to the window. With `--lines` it answers one request per line until stdin closes, each
//! on one line, for the kernel's dry run over a folder of pages.
//!
//! - `{"parse": "text"}` prints the `Document`
//! - `{"serialize": edit, "original": "text"}` prints the `Output`, after the write guard; on one line, a refusal is
//!   `{"error": "…"}`

use std::io::{BufRead, Read, Write};

fn main() {
    if std::env::args().any(|arg| arg == "--lines") {
        let stdout = std::io::stdout();
        let mut out = stdout.lock();
        for line in std::io::stdin().lock().lines() {
            let line = line.expect("reads stdin");
            let request: serde_json::Value = serde_json::from_str(&line).expect("a JSON request");
            let answer =
                answer(&request).unwrap_or_else(|error| serde_json::json!({ "error": error }));
            writeln!(out, "{answer}").expect("writes stdout");
            out.flush().expect("flushes stdout");
        }
        return;
    }
    let mut input = String::new();
    std::io::stdin()
        .read_to_string(&mut input)
        .expect("reads stdin");
    let request: serde_json::Value = serde_json::from_str(&input).expect("a JSON request");
    match answer(&request) {
        Ok(answer) => println!("{answer}"),
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(1);
        }
    }
}

fn answer(request: &serde_json::Value) -> Result<serde_json::Value, String> {
    if let Some(text) = request["parse"].as_str() {
        return Ok(serde_json::to_value(kioku_markdown::parse(text)).expect("the tree serializes"));
    }
    let original = request["original"].as_str().expect("the original text");
    let edit: kioku_markdown::EditDocument =
        serde_json::from_value(request["serialize"].clone()).map_err(|e| e.to_string())?;
    let output = kioku_markdown::serialize(&edit, original).map_err(|e| e.to_string())?;
    kioku_markdown::check(original, &output.text, &output.changes).map_err(|e| e.to_string())?;
    Ok(serde_json::to_value(output).expect("the output serializes"))
}
