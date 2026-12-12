//! Performance budgets of the engine on a long page, from the architecture review: parsing a 5,000-block page, and
//! saving it with one changed block, the write guard included, as the editor's every save does, and saving pages of
//! thousands of spans, and pages built to make a pass quadratic. Timings are noisy
//! while other work runs and mean nothing in a debug build, so the test is ignored by default:
//!
//! ```sh
//! cargo test --release -p kioku-markdown --test budgets -- --ignored --nocapture
//! ```

mod support;

use std::time::{Duration, Instant};

use kioku_markdown::{
    check, extract, parse, serialize, serialize_unchecked, EditBlock, EditDocument, EditInline,
    EditInlineKind, EditInlineNode, EditKind, EditNode,
};

const BLOCKS: usize = 5000;

/// The median of `runs` timings of `work`
fn median(runs: usize, mut work: impl FnMut()) -> Duration {
    let mut times: Vec<Duration> = (0..runs)
        .map(|_| {
            let start = Instant::now();
            work();
            start.elapsed()
        })
        .collect();
    times.sort();
    times[runs / 2]
}

/// A long page like `tests/e2e/editor/perf.e2e.ts` writes: text, headings, lists, to-dos, quotes, code, links and dates
fn long_page() -> String {
    let blocks: Vec<String> = (0..BLOCKS)
        .map(|i| match i % 20 {
            0 => format!("## Section {i}"),
            3 => format!(
                "Paragraph {i} talks about the [[Garden plan]] and *the* weather on @2026-12-02."
            ),
            5 => format!("- [ ] Follow up on item {i}"),
            6 => format!("- Point {i} with **bold** words"),
            9 => format!("> A quote to remember, number {i}"),
            13 => format!("```ts\nconst value{i} = {i};\n```"),
            17 => format!("1. Step {i}"),
            _ => format!("Paragraph {i} talks about the garden, the beds and *the* weather today."),
        })
        .collect();
    format!("{}\n", blocks.join("\n\n"))
}

#[test]
#[ignore = "a timing budget, run in a release build"]
fn a_long_page_parses_and_saves_within_its_budgets() {
    let text = long_page();
    let document = parse(&text);
    assert_eq!(document.blocks.len(), BLOCKS);

    // The editor's save: every block kept but one paragraph in the middle, written with a word added
    let mut edit = EditDocument::untouched(&document);
    let middle = BLOCKS / 2 + 1;
    edit.blocks[middle] = EditBlock::Node(Box::new(EditNode {
        span: Some(document.blocks[middle].span),
        kind: EditKind::Paragraph {
            content: vec![EditInline::Node(Box::new(EditInlineNode {
                span: None,
                kind: EditInlineKind::Text {
                    text: "A changed paragraph".into(),
                },
            }))],
            attrs: None,
            anchor: None,
        },
    }));

    let parse_time = median(21, || {
        let document = parse(&text);
        let _ = extract(&document);
    });
    // The writer alone, then the guard that `serialize` runs after it
    let serialize_time = median(21, || {
        serialize_unchecked(&edit, &text).expect("serializes");
    });
    let output = serialize(&edit, &text).expect("serializes");
    let guard_time = median(21, || {
        check(&text, &output.text, &output.changes).expect("passes the guard");
    });
    support::placed_match(&output).expect("spans match the parse");
    println!(
        "kioku-markdown, {BLOCKS} blocks: parse and extract {parse_time:?}, serialize {serialize_time:?}, guard {guard_time:?}"
    );

    // The budgets with 1.5× headroom, see `docs/testing.md`, "Performance"
    assert!(
        parse_time <= Duration::from_micros(22_500),
        "parse {parse_time:?}"
    );
    assert!(
        serialize_time <= Duration::from_micros(7_500),
        "serialize {serialize_time:?}"
    );
    // Measured, with the same headroom: two parses and a comparison
    assert!(
        guard_time <= Duration::from_micros(15_000),
        "guard {guard_time:?}"
    );
}

/// Pages that once took time quadratic in what they hold: thousands of `[text]{attrs}` spans in one paragraph or
/// one per line, entities beside them, and `&`s that aren't entities. Each saves in a few milliseconds; the budget
/// is a generous bound that a quadratic pass breaks by far.
#[test]
#[ignore = "a timing budget, run in a release build"]
fn many_spans_parse_and_save_in_linear_time() {
    let pages = [
        format!("{}\n", "[a]{.x} ".repeat(2000)),
        "[a]{.x}\n".repeat(2000),
        format!("{}\n", "&amp; [a]{.x} &copy; ".repeat(2000)),
        format!("[a]{{.x}} {}\n", "& ".repeat(20_000)),
    ];
    for text in pages {
        let document = parse(&text);
        let edit = EditDocument::untouched(&document);
        let save_time = median(5, || {
            serialize(&edit, &text).expect("saves");
        });
        println!(
            "kioku-markdown, {} bytes of spans: save {save_time:?}",
            text.len()
        );
        assert!(save_time <= Duration::from_millis(50), "save {save_time:?}");
    }
}

/// Pages built to make a pass over nested or growing syntax quadratic: a link reference definition whose title runs
/// over many lines starting with `[`, which comrak reads as one definition, and `[text]{attrs}` spans and `<u>` tags
/// opened many times, around many pairs or around too deep a nesting. Each is 100,000 repeats and parses in tens of
/// milliseconds; a quadratic pass takes minutes.
#[test]
#[ignore = "a timing budget, run in a release build"]
fn hostile_pages_parse_in_linear_time() {
    const N: usize = 100_000;
    let pages = [
        format!("[a]: /u \"t\n{}end\"\n", "[b\n".repeat(N)),
        "[a]:\n/u\n".repeat(N),
        format!(
            "{}{}{}\n",
            "[".repeat(N),
            "[a]{.x} ".repeat(N),
            "]{.x}".repeat(N)
        ),
        format!("{}a{}\n", "[".repeat(N), "]{.x}".repeat(N)),
        format!("{}x{}\n", "<u>".repeat(N), "</u>".repeat(N)),
        format!(
            "{}{}{}\n",
            "<u>".repeat(N),
            "<u>a</u> ".repeat(N),
            "</u>".repeat(N)
        ),
    ];
    for text in pages {
        let parse_time = median(3, || {
            let _ = parse(&text);
        });
        println!(
            "kioku-markdown, {} bytes starting {:?}: parse {parse_time:?}",
            text.len(),
            &text[..12]
        );
        assert!(
            parse_time <= Duration::from_millis(500),
            "parse {parse_time:?}"
        );
    }
}
