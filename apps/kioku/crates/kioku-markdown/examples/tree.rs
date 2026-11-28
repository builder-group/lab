//! Prints a page's tree and extract as JSON: `cargo run --example tree -- page.md`

fn main() {
    let Some(path) = std::env::args().nth(1) else {
        eprintln!("usage: tree <page.md>");
        std::process::exit(2);
    };
    let text = std::fs::read_to_string(&path).unwrap_or_else(|error| {
        eprintln!("{path}: {error}");
        std::process::exit(1);
    });
    let document = kioku_markdown::parse(&text);
    let extract = kioku_markdown::extract(&document);
    let out = serde_json::json!({ "document": document, "extract": extract });
    println!(
        "{}",
        serde_json::to_string_pretty(&out).expect("the tree serializes")
    );
}
