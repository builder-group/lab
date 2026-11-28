//! The editor's two calls on the command line, for writing test fixtures of the editor kernel
//! (`src/modules/editor/markdown/fixtures`): `cargo run --example json` reads one request from stdin and prints the
//! answer, as `parse_page` and `serialize_page` give it to the window.
//!
//! - `{"parse": "text"}` prints the `Document`
//! - `{"serialize": edit, "original": "text"}` prints the `Output`, after the write guard

use std::io::Read;

fn main() {
    let mut input = String::new();
    std::io::stdin()
        .read_to_string(&mut input)
        .expect("reads stdin");
    let request: serde_json::Value = serde_json::from_str(&input).expect("a JSON request");
    let answer = if let Some(text) = request["parse"].as_str() {
        serde_json::to_value(kioku_markdown::parse(text)).expect("the tree serializes")
    } else {
        let original = request["original"].as_str().expect("the original text");
        let edit: kioku_markdown::EditDocument =
            serde_json::from_value(request["serialize"].clone()).expect("an edit tree");
        let output = kioku_markdown::serialize(&edit, original).unwrap_or_else(|error| {
            eprintln!("{error}");
            std::process::exit(1);
        });
        if let Err(error) = kioku_markdown::check(original, &output.text, &output.changes) {
            eprintln!("{error}");
            std::process::exit(1);
        }
        serde_json::to_value(output).expect("the output serializes")
    };
    println!("{answer}");
}
