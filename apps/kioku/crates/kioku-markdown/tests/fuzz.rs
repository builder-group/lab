//! Random pages from the page format's constructs, the ones read wrongly most easily put together: containers with
//! every colon count, closed or not and with stray closing lines, code and comments that hold container lines,
//! fenced blocks with attributes, anchors, the reserved forms, lists, quotes and callouts nested in each other.
//!
//! For each page:
//!
//! - kept, and written out with origins, it comes back byte for byte and passes the write guard
//! - one block edited, the guard passes, which holds every other block to its bytes, and the edit reads back
//! - its tree written new, as a writer writes new blocks, reads back as the same tree (`written_new`)
//! - blocks deleted, cleared, moved and typed, and empty lines added, it reads back as the edited tree
//!   (`edited_around_empty_lines`)
//!
//! Arbitrary text, pieces of syntax with lone `\r`s, control characters and nestings thousands deep, never panics or
//! overflows the stack, every span is in the text, kept it comes back byte for byte, and written with origins it
//! passes the write guard (`arbitrary_text`).
//!
//! A few hundred pages of each run with the crate's tests, and thousands in a release build in `check:release`:
//!
//! ```sh
//! cargo test --release -p kioku-markdown --test fuzz -- --ignored
//! KIOKU_FUZZ_CASES=20000 KIOKU_FUZZ_SEED=7 cargo test --release -p kioku-markdown --test fuzz -- --ignored
//! ```
//!
//! A failure prints its case's seed, so `KIOKU_FUZZ_SEED` and `KIOKU_FUZZ_CASES=1` run it alone. A run stops after
//! `KIOKU_FUZZ_MAX_FAILURES` failures, 10 by default, and `KIOKU_FUZZ_DUMP` names a file to write them all to.

mod support;

use kioku_markdown::{
    block_at, extract, outline, parse, search_text, serialize, serialize_unchecked, walk, Block,
    BlockKind, Document, EditBlock, EditDocument, EditFrontmatter, EditInline, EditInlineKind,
    EditInlineNode, EditKind, EditNode, Inline, InlineKind, SaveError, SerializeError, Span,
};
use serde_json::Value;
use support::{save, untouched, written};

#[test]
#[ignore = "thousands of pages; runs in check:release"]
fn random_pages_keep_their_bytes_and_edits_pass_the_guard() {
    run(kept_and_edited);
}

#[test]
fn random_pages_written_new_read_back_as_the_same_tree() {
    run_on(|seed| Page::new(seed).text(), 300, written_new);
}

#[test]
#[ignore = "thousands of pages; runs in check:release"]
fn random_pages_written_new_keep_their_tree() {
    run(written_new);
}

#[test]
fn edits_around_empty_lines_read_back() {
    run_on(
        |seed| Page::new(seed).text(),
        300,
        edited_around_empty_lines,
    );
}

#[test]
#[ignore = "thousands of pages; runs in check:release"]
fn random_edits_around_empty_lines_read_back() {
    run(edited_around_empty_lines);
}

#[test]
fn arbitrary_pages_never_panic() {
    run_on(arbitrary, 300, kept_untouched_and_written);
}

#[test]
#[ignore = "thousands of pages; runs in check:release"]
fn arbitrary_pages_keep_their_bytes() {
    run_on(arbitrary, 3000, kept_untouched_and_written);
}

/// The nestings the crate review found to overflow the stack, on a thread with a spawned thread's 2 MiB of stack
#[test]
fn deep_nesting_stays_within_the_stack() {
    let pages = [
        format!("{} x\n", ">".repeat(10_000)),
        format!("{}x{}\n", "*".repeat(10_000), "*".repeat(10_000)),
        format!("{}x{}\n", "_".repeat(5_000), "_".repeat(5_000)),
        format!("{}x{}\n", "[".repeat(5_000), "]{.a}".repeat(5_000)),
        format!("{}x{}\n", "<u>".repeat(5_000), "</u>".repeat(5_000)),
        format!("{}x{}\n", "[".repeat(5_000), "](u)".repeat(5_000)),
        format!("{}x\n", "- ".repeat(5_000)),
        format!("{}x\n", "> - ".repeat(3_000)),
        format!("{}x\n", "> [!note]\n".repeat(3_000)),
        ":::toggle\n".repeat(5_000),
        (1..2_000)
            .rev()
            .map(|n| format!("{}toggle\n", ":".repeat(n + 2)))
            .collect(),
    ];
    for page in pages {
        let head: String = page.chars().take(12).collect();
        std::thread::Builder::new()
            .stack_size(2 << 20)
            .spawn(move || kept_untouched_and_written(&page))
            .expect("a thread")
            .join()
            .unwrap_or_else(|_| panic!("{head:?}…: panicked"))
            .unwrap_or_else(|error| panic!("{head:?}…: {error}"));
    }
}

/// A page link's label nests no deeper than the tree, and an edit tree as deep as a page nests reads from the
/// editor's JSON, past `serde_json`'s own limit of 128 levels, and saves
#[test]
fn one_depth_limit_holds_for_labels_and_edits() {
    /// How deep inline nodes nest in a parsed page, in its JSON
    fn depth(value: &Value) -> usize {
        let nested = |key: &str| {
            value[key]
                .as_array()
                .map_or(0, |nodes| nodes.iter().map(depth).max().unwrap_or(0))
        };
        match value {
            Value::Array(values) => values.iter().map(depth).max().unwrap_or(0),
            Value::Object(_) => {
                usize::from(value.get("type").is_some())
                    + nested("children")
                        .max(nested("content"))
                        .max(nested("blocks"))
            }
            _ => 0,
        }
    }
    let label = format!("{}b{}", "<u>".repeat(90), "</u>".repeat(90));
    let page = format!("{}[[p|{label}]]{}\n", "*".repeat(180), "*".repeat(180));
    let tree = serde_json::to_value(parse(&page)).expect("JSON");
    // The paragraph, then at most 100 levels of inline nodes
    assert!(depth(&tree) <= 101, "{}", depth(&tree));

    let page = format!("{}x\n", "- ".repeat(100));
    let document = parse(&page);
    let edit = EditDocument {
        frontmatter: None,
        blocks: document.blocks.iter().map(EditBlock::written).collect(),
    };
    let json = serde_json::to_string(&edit).expect("JSON");
    let read: EditDocument = kioku_markdown::edit_from_json(&json).expect("reads");
    assert_eq!(read, edit);
    assert_eq!(serialize(&read, &page).expect("saves").text, page);
    let deeper = format!("{}{}", "[".repeat(1000), "]".repeat(1000));
    assert!(kioku_markdown::edit_from_json::<EditDocument>(&deeper).is_err());
}

/// The inputs the crate review found to panic, with lone `\r` line endings
#[test]
fn lone_carriage_returns_end_lines() {
    for text in [
        "a\rb\r```\rcode\r```\r",
        "- a\r  - b\r",
        ":::toggle A\rText\r:::\r",
        "# T\r\r> q\r> [!note] t\r> x\r\r| a |\r| - |\r| 1 |\r",
        "a\r\nb\rc\nd",
    ] {
        kept_untouched_and_written(text).unwrap_or_else(|error| panic!("{text:?}: {error}"));
    }
    // Found by `cargo fuzz`: frontmatter closed after a lone `\r` line, and a to-do further down
    for text in ["---\r---\n\n- [ ] ", "---\r---\r\n\n- [ ] x\n"] {
        kept_untouched_and_written(text).unwrap_or_else(|error| panic!("{text:?}: {error}"));
    }
    let document = parse(":::toggle A\rText\r:::\rAfter\r");
    assert!(matches!(
        &document.blocks[0].kind,
        BlockKind::Container { closed: true, children, .. } if children.len() == 1
    ));
    assert_eq!(document.blocks.len(), 2);
}

/// The pages behind the rare seeds of the thousands a release build runs, each cut down to what it needs
#[test]
fn rare_seeds_read_back() {
    // Written new, a line of colons alone in inline HTML over lines, as in a to-do, gives the container around it
    // more colons, as the same line in an HTML block does (seeds 24721, 34646, 40664 and 88576). An anchor line
    // first in a quote, a callout or the page gets the blank line it reads as one after (95585). A link reference
    // definition on an item's first line is the item's first block, so the anchor line after it stays one (176176,
    // 180103), and a definition takes its destination or title from a next line that starts with `[` (187117).
    for text in [
        "::::toggle\n\n- [ ] <!--\n:::\n-->\n\n::::\n",
        "::::toggle\n\nText <!--\n:::\n--> after\n\n::::\n",
        ">\n> ^fuses\n",
        "> [!note] Title\n>\n> ^fuses\n",
        "\n^fuses\n",
        "- [ref]: https://example.com\n\n  ^fuses\n",
        "- > [ref]: https://example.com\n",
        "[f]:\n[\n",
        "[a]: /u \"title\n[b]: x\"\n",
    ] {
        match written_new(text) {
            Ok(Outcome::Checked) => {}
            Ok(Outcome::Unwritable) => panic!("{text:?}: the writer refuses it"),
            Err(error) => panic!("{text:?}: {error}"),
        }
    }
    // Written new, math over a paragraph's lines with a line that would start a block, which nothing in math can
    // escape, is refused (234646). A to-do's text stands four columns into its item, where no line starts a block.
    for text in ["a\n    $$\n    x\n    $$\n", "a $x\n    # y$\n"] {
        assert!(
            matches!(written_new(text), Ok(Outcome::Unwritable)),
            "{text:?}: the writer writes it"
        );
    }
    let todo = "- [ ] $$\n      x\n      $$\n";
    assert!(
        matches!(written_new(todo), Ok(Outcome::Checked)),
        "{todo:?}"
    );
    // Written with origins, a callout without blocks keeps the `>` line that ends it before text (59940, 61740)
    for text in [">[!e]\n>\n|", "> [!note]\n>\nText\n"] {
        kept_untouched_and_written(text).unwrap_or_else(|error| panic!("{text:?}: {error}"));
    }
}

fn run(check_page: fn(&str) -> Result<Outcome, String>) {
    run_on(|seed| Page::new(seed).text(), 3000, check_page);
}

fn run_on(
    page: fn(u64) -> String,
    default_cases: u64,
    check_page: fn(&str) -> Result<Outcome, String>,
) {
    let cases: u64 = env("KIOKU_FUZZ_CASES", default_cases);
    let first: u64 = env("KIOKU_FUZZ_SEED", 1);
    let mut failures = Vec::new();
    let mut unwritable = 0;
    for seed in first..first + cases {
        let text = page(seed);
        match check_page(&text) {
            Ok(Outcome::Checked) => {}
            Ok(Outcome::Unwritable) => unwritable += 1,
            Err(error) => {
                failures.push(format!("seed {seed}: {error}\n--- page\n{text}---"));
                if failures.len() as u64 >= env("KIOKU_FUZZ_MAX_FAILURES", 10) {
                    break;
                }
            }
        }
    }
    println!(
        "{cases} pages from seed {first}; {unwritable} with a tree the writer refuses; {} failures",
        failures.len()
    );
    if let Ok(path) = std::env::var("KIOKU_FUZZ_DUMP") {
        std::fs::write(path, failures.join("\n\n")).expect("the dump is written");
    }
    assert!(
        failures.is_empty(),
        "{} failures:\n\n{}",
        failures.len(),
        failures.join("\n\n")
    );
}

fn env(name: &str, default: u64) -> u64 {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

enum Outcome {
    Checked,
    /// The tree holds a node a writer can't write new, such as a container title over lines
    Unwritable,
}

fn kept_and_edited(text: &str) -> Result<Outcome, String> {
    let document = parse(text);
    for (how, edit) in [
        ("kept", untouched(&document)),
        ("written with origins", written(&document)),
    ] {
        let output = save(&edit, text).map_err(|e| format!("{how}: {e}"))?;
        if output.text != text {
            return Err(format!("{how} changed it:\n--- written\n{}", output.text));
        }
    }
    edit_one(&document, text)?;
    Ok(Outcome::Checked)
}

/// Parses arbitrary text and checks every span. Kept, it comes back byte for byte; written with origins, it passes
/// the write guard, though a node read from such text may be written in another form.
fn kept_untouched_and_written(text: &str) -> Result<Outcome, String> {
    let document =
        std::panic::catch_unwind(|| parse(text)).map_err(|_| "parse panicked".to_string())?;
    spans_in(text, &document)?;
    let _ = (
        extract(&document),
        outline(&document),
        search_text(&document),
    );
    let kept = save(&untouched(&document), text).map_err(|e| format!("kept: {e}"))?;
    if kept.text != text {
        return Err(format!("kept, it changed:\n--- written\n{:?}", kept.text));
    }
    match std::panic::catch_unwind(|| serialize_unchecked(&written(&document), text))
        .map_err(|_| "written with origins: panicked".to_string())?
    {
        Ok(output) => {
            kioku_markdown::check(text, &output.text, &output.changes)
                .map_err(|e| format!("written with origins: guard: {e}"))?;
            support::placed_match(&output).map_err(|e| {
                format!(
                    "written with origins: places: {e}\n--- written\n{}",
                    output.text
                )
            })?;
        }
        Err(kioku_markdown::SerializeError::Unwritable(_)) => return Ok(Outcome::Unwritable),
        Err(error) => return Err(format!("written with origins: {error}")),
    }
    Ok(Outcome::Checked)
}

/// Every span of the tree within the text and on character boundaries
fn spans_in(text: &str, document: &Document) -> Result<(), String> {
    fn span(text: &str, span: Span, what: &str) -> Result<(), String> {
        let fits = span.start <= span.end
            && span.end <= text.len()
            && text.is_char_boundary(span.start)
            && text.is_char_boundary(span.end);
        fits.then_some(())
            .ok_or_else(|| format!("{what} at {span:?} isn't in the text"))
    }
    fn inlines(text: &str, nodes: &[Inline]) -> Result<(), String> {
        let mut stack: Vec<&Inline> = nodes.iter().collect();
        while let Some(node) = stack.pop() {
            span(text, node.span, "an inline node")?;
            if let InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Span { children, .. }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::WikiLink { children, .. } = &node.kind
            {
                stack.extend(children);
            }
        }
        Ok(())
    }
    for block in kioku_markdown::walk(&document.blocks) {
        span(text, block.span, "a block")?;
        match &block.kind {
            BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } => {
                inlines(text, content)?
            }
            BlockKind::Callout {
                title: Some(title), ..
            }
            | BlockKind::Container {
                title: Some(title), ..
            } => inlines(text, &title.content)?,
            BlockKind::Table { rows, .. } => {
                for cell in rows.iter().flat_map(|row| &row.cells) {
                    inlines(text, &cell.content)?;
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn written_new(text: &str) -> Result<Outcome, String> {
    let document = parse(text);
    // An equation holding a `$$` line can't be written new, so it's written as code
    let holds_fence = |block: &Block| matches!(&block.kind, BlockKind::Math { text, .. } if text.lines().any(|line| line.trim() == "$$"));
    if walk(&document.blocks).any(holds_fence) {
        return Ok(Outcome::Unwritable);
    }
    let fresh = canonical(&document, text);
    let output = match serialize_unchecked(&fresh, "") {
        Ok(output) => output,
        Err(kioku_markdown::SerializeError::Unwritable(_)) => return Ok(Outcome::Unwritable),
        Err(error) => return Err(format!("written new: {error}")),
    };
    support::placed_match(&output)
        .map_err(|e| format!("written new: places: {e}\n--- written\n{}", output.text))?;
    let again = parse(&output.text);
    let (a, b) = (shape(&document), shape(&again));
    if a != b {
        return Err(format!(
            "written new, it reads as another tree:\n--- written\n{}--- read\n{}\n--- now\n{}",
            output.text,
            serde_json::to_string(&a).unwrap(),
            serde_json::to_string(&b).unwrap()
        ));
    }
    Ok(Outcome::Checked)
}

/// Appends a word to the first paragraph, at any depth, written out with its origin and the rest kept: the guard
/// holds every other block to its bytes, and the word reads back in a paragraph
fn edit_one(document: &Document, text: &str) -> Result<(), String> {
    fn find(blocks: &[Block], path: &mut Vec<usize>) -> bool {
        for (i, block) in blocks.iter().enumerate() {
            path.push(i);
            if matches!(&block.kind, BlockKind::Paragraph { content, .. } if !content.is_empty()) {
                return true;
            }
            if find(block.children(), path) {
                return true;
            }
            path.pop();
        }
        false
    }
    fn rebuild(blocks: &[Block], path: &[usize]) -> Vec<EditBlock> {
        blocks
            .iter()
            .enumerate()
            .map(|(i, block)| {
                if i != path[0] {
                    return EditBlock::keep(block);
                }
                if path.len() == 1 {
                    let mut node = EditNode::from_block(block, EditBlock::keep);
                    if let EditKind::Paragraph { content, .. } = &mut node.kind {
                        content.push(EditInline::Node(Box::new(EditInlineNode {
                            span: None,
                            kind: EditInlineKind::Text {
                                text: " zebra".into(),
                            },
                        })));
                    }
                    return EditBlock::Node(Box::new(node));
                }
                let mut node = EditNode::from_block(block, EditBlock::keep);
                let children = rebuild(block.children(), &path[1..]);
                match &mut node.kind {
                    EditKind::Item { children: c, .. }
                    | EditKind::Quote { children: c, .. }
                    | EditKind::Callout { children: c, .. }
                    | EditKind::Container { children: c, .. } => *c = children,
                    _ => {}
                }
                EditBlock::Node(Box::new(node))
            })
            .collect()
    }
    let mut path = Vec::new();
    if !find(&document.blocks, &mut path) {
        return Ok(());
    }
    let mut edit = untouched(document);
    edit.blocks = rebuild(&document.blocks, &path);
    let output = match serialize_unchecked(&edit, text) {
        Ok(output) => output,
        Err(kioku_markdown::SerializeError::Unwritable(_)) => return Ok(()),
        Err(error) => return Err(format!("edited: {error}")),
    };
    kioku_markdown::check(text, &output.text, &output.changes).map_err(|e| {
        format!(
            "edited, the guard refuses it: {e}\n--- written\n{}",
            output.text
        )
    })?;
    support::placed_match(&output)
        .map_err(|e| format!("edited: places: {e}\n--- written\n{}", output.text))?;
    let again = parse(&output.text);
    let has_word = kioku_markdown::walk(&again.blocks).any(|b| {
        matches!(&b.kind, BlockKind::Paragraph { content, .. }
            if kioku_markdown::plain_text(content).ends_with("zebra"))
    });
    if !has_word {
        return Err(format!(
            "edited, the word doesn't read back:\n--- written\n{}",
            output.text
        ));
    }
    Ok(())
}

/// Deletes each empty line of the page, then edits it as a person would around empty lines, blocks deleted, cleared, moved, typed and kept, and empty
/// lines added between them at every depth, and checks that it reads back as the edited tree, but for the empty
/// lines the spec's section 2.2 gives no meaning
fn edited_around_empty_lines(text: &str) -> Result<Outcome, String> {
    let document = parse(text);
    let seed = text.bytes().fold(0xcbf2_9ce4_8422_2325, |hash: u64, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    });
    deleted_empty_lines(text, &document)?;
    let mut rng = Rng(seed | 1);
    let mut edit = untouched(&document);
    edit.blocks = edited(&document.blocks, &mut rng);
    let check = |edit: &EditDocument| -> Result<Outcome, String> {
        let output = match serialize(edit, text) {
            Ok(output) => output,
            Err(SaveError::Serialize(SerializeError::Unwritable(_))) => {
                return Ok(Outcome::Unwritable)
            }
            Err(error) => {
                let written = serialize_unchecked(edit, text).map(|output| output.text);
                let edit = serde_json::to_string(edit).expect("an edit tree serializes");
                return Err(format!(
                    "edited: {error}\n--- edit\n{edit}\n--- written\n{}",
                    written.unwrap_or_default()
                ));
            }
        };
        let (mut expected, mut read) = (Vec::new(), Vec::new());
        edited_lines(&edit.blocks, None, false, &document, &mut expected, 0);
        read_lines(&parse(&output.text).blocks, &mut read, 0);
        if expected != read {
            return Err(format!(
                "edited, it reads otherwise:\n--- written\n{}--- expected\n{expected:?}\n--- read\n{read:?}",
                output.text
            ));
        }
        Ok(Outcome::Checked)
    };
    check(&edit).or_else(|error| {
        // What fails without the empty lines too, or with text on them, isn't theirs
        let (mut without, mut filled) = (edit.clone(), edit.clone());
        remove_empty_lines(&mut without.blocks);
        fill_empty_lines(&mut filled.blocks);
        let is_theirs = [&without, &filled]
            .into_iter()
            .all(|edit| matches!(check(edit), Ok(Outcome::Checked)));
        match is_theirs {
            true => Err(error),
            false => Ok(Outcome::Unwritable),
        }
    })
}

/// Deletes each of the page's empty lines in turn, and checks that exactly its line goes
fn deleted_empty_lines(text: &str, document: &Document) -> Result<(), String> {
    fn without(blocks: &[Block], at: Span) -> Vec<EditBlock> {
        let others = blocks.iter().filter(|block| block.span != at);
        others
            .map(|block| {
                let mut node = EditNode::from_block(block, EditBlock::keep);
                match held(&mut node.kind) {
                    Some(children) if block.span.start < at.start && at.end < block.span.end => {
                        *children = without(block.children(), at);
                        EditBlock::Node(Box::new(node))
                    }
                    _ => EditBlock::keep(block),
                }
            })
            .collect()
    }
    // An item that starts with a definition ends at two blank lines, but not at the one left of them
    let is_definition = |block: &&Block| matches!(block.kind, BlockKind::Definition { .. });
    let is_odd = |block: &Block| {
        matches!(block.kind, BlockKind::Item { .. })
            && block.children().first().filter(is_definition).is_some()
    };
    if walk(&document.blocks).any(is_odd) {
        return Ok(());
    }
    for block in walk(&document.blocks).filter(|block| block.is_empty_line()) {
        let at = block.span;
        let mut edit = untouched(document);
        edit.blocks = without(&document.blocks, at);
        let output = serialize(&edit, text).map_err(|e| format!("deleting {at:?}: {e}"))?;
        let start = text[..at.start].rfind(['\n', '\r']).map_or(0, |i| i + 1);
        let end = at.end
            + if text[at.end..].starts_with("\r\n") {
                2
            } else {
                1
            };
        let expected = [&text[..start], &text[end..]].concat();
        if output.text != expected {
            return Err(format!(
                "deleting {at:?}:\n{}\n--- text\n{text}",
                output.text
            ));
        }
    }
    Ok(())
}

fn paragraph(span: Option<Span>, words: &str) -> EditBlock {
    let content = (!words.is_empty()).then(|| {
        EditInline::Node(Box::new(EditInlineNode {
            span: None,
            kind: EditInlineKind::Text { text: words.into() },
        }))
    });
    EditBlock::Node(Box::new(EditNode {
        span,
        kind: EditKind::Paragraph {
            content: content.into_iter().collect(),
            attrs: None,
            anchor: None,
        },
    }))
}

/// `blocks` after a person's edits, at every depth
fn edited(blocks: &[Block], rng: &mut Rng) -> Vec<EditBlock> {
    let mut out = Vec::new();
    for block in blocks {
        if rng.chance(12) {
            out.push(paragraph(None, ""));
        }
        match rng.below(10) {
            // Deleted, cleared and typed
            0 => continue,
            1 if matches!(block.kind, BlockKind::Paragraph { .. }) => {
                out.push(paragraph(Some(block.span), ""));
            }
            2 if block.is_empty_line() => out.push(paragraph(Some(block.span), "zebra")),
            _ if !block.children().is_empty() && rng.chance(50) => {
                let mut node = EditNode::from_block(block, EditBlock::keep);
                if let EditKind::Item { children, .. }
                | EditKind::Quote { children, .. }
                | EditKind::Callout { children, .. }
                | EditKind::Container { children, .. } = &mut node.kind
                {
                    *children = edited(block.children(), rng);
                }
                out.push(EditBlock::Node(Box::new(node)));
            }
            3 => out.push(EditBlock::written(block)),
            _ => out.push(EditBlock::keep(block)),
        }
    }
    if rng.chance(12) {
        out.push(paragraph(None, ""));
    }
    if out.len() > 1 && rng.chance(15) {
        let moved = out.remove(rng.below(out.len()));
        out.insert(rng.below(out.len() + 1), moved);
    }
    out
}

fn is_empty_line(block: &EditBlock) -> bool {
    match block {
        EditBlock::Keep(keep) => keep.span.is_empty(),
        EditBlock::Node(node) => matches!(
            &node.kind,
            EditKind::Paragraph { content, attrs: None, anchor: None } if content.is_empty()
        ),
    }
}

fn held(kind: &mut EditKind) -> Option<&mut Vec<EditBlock>> {
    match kind {
        EditKind::Item { children, .. }
        | EditKind::Quote { children, .. }
        | EditKind::Callout { children, .. }
        | EditKind::Container { children, .. } => Some(children),
        _ => None,
    }
}

fn fill_empty_lines(blocks: &mut [EditBlock]) {
    for block in blocks {
        if is_empty_line(block) {
            *block = paragraph(None, "zebra");
        } else if let EditBlock::Node(node) = block {
            if let Some(held) = held(&mut node.kind) {
                fill_empty_lines(held);
            }
        }
    }
}

fn remove_empty_lines(blocks: &mut Vec<EditBlock>) {
    blocks.retain(|block| !is_empty_line(block));
    for block in blocks {
        if let EditBlock::Node(node) = block {
            held(&mut node.kind).map(remove_empty_lines);
        }
    }
}

/// The kinds of an edit tree's blocks as they should read, in order and each with its depth, with the empty lines the
/// spec's section 2.2 gives a meaning. `leads` when the attributes of what holds them make a paragraph of the first.
fn edited_lines(
    blocks: &[EditBlock],
    holder: Option<&EditKind>,
    leads: bool,
    document: &Document,
    out: &mut Vec<(usize, String)>,
    depth: usize,
) {
    let last = blocks.iter().rposition(|block| !is_empty_line(block));
    let mut has_room = matches!(holder, None | Some(EditKind::Container { .. }));
    for (i, block) in blocks.iter().enumerate() {
        let is_lead = leads && i == 0;
        if is_empty_line(block) && !is_lead {
            if has_room && Some(i) < last {
                out.push((depth, "empty".into()));
            }
            continue;
        }
        let mut is_definition = false;
        match block {
            // Where the holder's attributes go
            EditBlock::Keep(keep) if keep.span.is_empty() => out.push((depth, "paragraph".into())),
            EditBlock::Keep(keep) => {
                let block = block_at(&document.blocks, keep.span).expect("a kept block");
                is_definition = matches!(block.kind, BlockKind::Definition { .. });
                read_lines(std::slice::from_ref(block), out, depth);
            }
            EditBlock::Node(node) => {
                out.push((depth, kind_name(&node.kind)));
                let has_lead = match &node.kind {
                    EditKind::Item { attrs, .. } | EditKind::Quote { attrs, .. } => {
                        is_lead || attrs.is_some()
                    }
                    _ => false,
                };
                let mut kind = node.kind.clone();
                if let Some(children) = held(&mut kind) {
                    edited_lines(
                        children,
                        Some(&node.kind),
                        has_lead,
                        document,
                        out,
                        depth + 1,
                    );
                }
            }
        }
        has_room |= !(is_definition && matches!(holder, Some(EditKind::Item { .. })));
    }
}

fn read_lines(blocks: &[Block], out: &mut Vec<(usize, String)>, depth: usize) {
    for block in blocks {
        let name = match block.is_empty_line() {
            true => "empty".into(),
            false => kind_name(&block.kind),
        };
        out.push((depth, name));
        read_lines(block.children(), out, depth + 1);
    }
}

/// A block's kind as its JSON names it. A paragraph of an anchor or a definition alone is the same as one.
fn kind_name(kind: &impl serde::Serialize) -> String {
    let value = serde_json::to_value(kind).expect("a kind serializes");
    match value["type"].as_str().expect("a kind has a name") {
        "anchor_line" | "definition" => "paragraph".into(),
        name => name.into(),
    }
}

/// The tree written out without spans, so nothing is copied
fn canonical(document: &Document, text: &str) -> EditDocument {
    fn strip(value: &mut Value) {
        match value {
            Value::Object(map) => {
                map.remove("span");
                map.values_mut().for_each(strip);
            }
            Value::Array(items) => items.iter_mut().for_each(strip),
            _ => {}
        }
    }
    let mut edit = written(document);
    edit.frontmatter = document
        .frontmatter
        .as_ref()
        .map(|f| EditFrontmatter::Yaml {
            yaml: f.yaml.of(text).to_string(),
        });
    let mut value = serde_json::to_value(&edit).expect("an edit tree serializes");
    strip(&mut value);
    serde_json::from_value(value).expect("an edit tree without spans reads")
}

/// What a page means, without what a writer is free to choose: spans, list markers, numbers and looseness, colon
/// counts, a heading's underline, and which of neighboring text nodes holds a character
fn shape(document: &Document) -> Value {
    fn clean(value: &Value) -> Value {
        match value {
            Value::Object(map) => {
                let mut out = serde_json::Map::new();
                for (key, value) in map {
                    match key.as_str() {
                        "span" | "marker" | "source" | "yaml" | "lead" | "indent" | "list"
                        | "number" | "fenced" | "version" | "fence" | "setext" | "closed"
                        | "info" | "start" => {}
                        _ => {
                            out.insert(key.clone(), clean(value));
                        }
                    }
                }
                Value::Object(out)
            }
            Value::Array(items) => {
                let mut out: Vec<Value> = Vec::new();
                for item in items.iter().map(clean) {
                    let is_text = |v: &Value| {
                        matches!(
                            v.get("type").and_then(Value::as_str),
                            Some("text" | "soft_break" | "line_break")
                        )
                    };
                    match out.last_mut() {
                        Some(last) if is_text(last) && is_text(&item) => {
                            let joined = format!("{}{}", text_of(last), text_of(&item));
                            *last = serde_json::json!({ "type": "text", "text": joined });
                        }
                        _ => out.push(item),
                    }
                }
                Value::Array(out)
            }
            _ => value.clone(),
        }
    }
    fn text_of(value: &Value) -> String {
        match value.get("type").and_then(Value::as_str) {
            Some("text") => value["text"].as_str().unwrap_or_default().to_string(),
            _ => " ".to_string(),
        }
    }
    clean(&serde_json::to_value(&document.blocks).expect("blocks serialize"))
}

// MARK: - Arbitrary text

/// Pieces of syntax put together in any order, with every line ending, control characters and multi-byte
/// characters, and now and then a piece repeated thousands of times
fn arbitrary(seed: u64) -> String {
    const PIECES: &[&str] = &[
        "\r",
        "\r",
        "\n",
        "\r\n",
        "\n\n",
        "> ",
        "- ",
        "* ",
        "1. ",
        "- [ ] ",
        "  ",
        "    ",
        "\t",
        ":::toggle A",
        ":::toggle Q1: 10:30",
        ":::",
        "::::",
        "::: x",
        ":::toggle_x",
        "```",
        "~~~",
        "```kioku.view@1",
        "$$",
        "$",
        "%%",
        "*",
        "**",
        "_",
        "~~",
        "==",
        "[",
        "]",
        "(",
        ")",
        "{color=red}",
        "{",
        "}",
        " ^id",
        "^id",
        "`",
        "<u>",
        "</u>",
        "<!--",
        "-->",
        "<div>",
        "|",
        "| --- |",
        "---",
        "***",
        "#",
        "# ",
        "@2026-12-02",
        "[[a]]",
        "[[a|b]]",
        "![[a]]",
        "![[a#^id]]",
        "[^1]",
        "[^1]: x",
        "[ref]: /u",
        "&amp;",
        "&#35;",
        "\\",
        "é",
        "🙂",
        "\u{feff}",
        "\u{0}",
        "\u{2028}",
        "\u{85}",
        "\u{a0}",
        "[x]{a=b}",
        "text",
        "x",
        "> [!note] T",
        "+++",
        "=",
    ];
    let mut rng = Rng(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1);
    let mut out = String::new();
    for _ in 0..1 + rng.below(60) {
        let piece = rng.pick(PIECES);
        if rng.chance(2) {
            out.push_str(&piece.repeat(1 + rng.below(3000)));
        } else {
            out.push_str(piece);
        }
    }
    out
}

// MARK: - Pages

/// xorshift64*: deterministic, so a seed names a page
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    fn chance(&mut self, percent: usize) -> bool {
        self.below(100) < percent
    }

    fn pick<'a>(&mut self, items: &[&'a str]) -> &'a str {
        items[self.below(items.len())]
    }
}

struct Page {
    rng: Rng,
}

const WORDS: &[&str] = &[
    "Plan",
    "beds",
    "the",
    "tent",
    "Lisbon",
    "soil",
    "5",
    "and",
    "x",
    "snake_case",
    "a ~ b",
    "50%",
];

const INLINE: &[&str] = &[
    "*soft*",
    "**bold**",
    "~~gone~~",
    "==marked==",
    "`code`",
    "[[garden-plan]]",
    "[[van/wiring#Fuses|fuses]]",
    "[[van/wiring#^fuses]]",
    "![[van/wiring#^fuses]]",
    "@2026-12-02",
    "@2026-11-23/2026-11-29",
    "$r^2$",
    "$5",
    "$$x$$",
    "[red]{color=red}",
    "<u>under</u>",
    "[link](https://example.com \"t\")",
    "%% note %%",
    "[^1]",
    "<span>raw</span>",
    "{5}",
    "{name}",
    "{a=\"b",
    "2^10",
    "\\*",
];

const ATTRS: &[&str] = &[
    "{color=red}",
    "{background=gray}",
    "{color=blue #intro}",
    "{ratio=2}",
    "{heading=2}",
    "{.wide}",
    "{acme.x=1}",
    "{.acme.due@2}",
    "{caption=\"a *b* [c](d) {e=f}\"}",
    "{caption=\"a \\\"b\\\" `c\"}",
];

impl Page {
    fn new(seed: u64) -> Page {
        Page {
            rng: Rng(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1),
        }
    }

    fn text(&mut self) -> String {
        let mut out = String::new();
        if self.rng.chance(15) {
            out.push_str("---\ntitle: Garden\nTags: [a, b]\n---\n");
        }
        let blocks = 1 + self.rng.below(8);
        let mut lines = Vec::new();
        for _ in 0..blocks {
            self.block(0, &mut lines);
            if self.rng.chance(85) {
                self.blank(&mut lines);
            }
        }
        out.push_str(&lines.join("\n"));
        if !out.ends_with('\n') {
            out.push('\n');
        }
        if self.rng.chance(5) {
            out = out.replace('\n', "\r\n");
        }
        out
    }

    fn words(&mut self, max: usize) -> String {
        let n = 1 + self.rng.below(max);
        let mut parts = Vec::with_capacity(n);
        for _ in 0..n {
            if self.rng.chance(25) {
                parts.push(self.rng.pick(INLINE).to_string());
            } else {
                parts.push(self.rng.pick(WORDS).to_string());
            }
        }
        parts.join(" ")
    }

    /// A blank line, and now and then empty lines after it
    fn blank(&mut self, lines: &mut Vec<String>) {
        lines.push(String::new());
        while self.rng.chance(25) {
            lines.push(self.rng.pick(&["", "", "", "  "]).to_string());
        }
    }

    /// A lead text's ending: attributes, an anchor, both or neither
    fn tail(&mut self) -> String {
        let mut out = String::new();
        if self.rng.chance(20) {
            out.push(' ');
            out.push_str(self.rng.pick(ATTRS));
        }
        if self.rng.chance(10) {
            out.push_str(" ^");
            out.push_str(self.rng.pick(&["fuses", "a1", "plan-b"]));
        }
        out
    }

    fn block(&mut self, depth: usize, lines: &mut Vec<String>) {
        let deep = depth >= 3;
        match self.rng.below(if deep { 6 } else { 16 }) {
            0..=2 => {
                let first = self.words(6);
                if self.rng.chance(20) {
                    let second = self.words(4);
                    lines.push(first);
                    lines.push(format!("{second}{}", self.tail()));
                } else {
                    lines.push(format!("{first}{}", self.tail()));
                }
            }
            3 => {
                let level = 1 + self.rng.below(3);
                let words = self.words(4);
                lines.push(format!("{} {words}{}", "#".repeat(level), self.tail()));
            }
            4 => lines.push(self.rng.pick(&["---", "***"]).to_string()),
            5 => {
                let fence = self.rng.pick(&["```", "````", "~~~"]);
                let info = self.rng.pick(&[
                    "",
                    "js",
                    "text {.x}",
                    "md",
                    "kioku.view",
                    "acme.map {width=420}",
                    "acme.chart@2",
                    "kioku.contents",
                    "bash ^setup",
                    "kioku.view ^view",
                ]);
                lines.push(format!("{fence}{info}"));
                for _ in 0..self.rng.below(3) {
                    let line = self.rng.pick(&[
                        "let x = 1",
                        ":::",
                        "::::toggle A",
                        "database: work",
                        "",
                        "%%",
                    ]);
                    lines.push(line.to_string());
                }
                if self.rng.chance(85) {
                    lines.push(fence.to_string());
                }
            }
            6 => {
                // A list
                let marker = self.rng.pick(&["- ", "* ", "1. ", "- [ ] ", "- [x] "]);
                let items = 1 + self.rng.below(3);
                let loose = self.rng.chance(30);
                for i in 0..items {
                    let marker = marker.replace("1.", &format!("{}.", i + 1));
                    let mut inner = Vec::new();
                    self.lead_block(depth + 1, &mut inner);
                    if self.rng.chance(25) {
                        self.blank(&mut inner);
                        self.block(depth + 1, &mut inner);
                    }
                    let indent = " ".repeat(marker.len());
                    for (k, line) in inner.iter().enumerate() {
                        if k == 0 {
                            lines.push(format!("{marker}{line}"));
                        } else if line.is_empty() {
                            lines.push(String::new());
                        } else {
                            lines.push(format!("{indent}{line}"));
                        }
                    }
                    if loose && i + 1 < items {
                        self.blank(lines);
                    }
                }
            }
            7 => {
                // A quote or a callout
                let mut inner = Vec::new();
                if self.rng.chance(40) {
                    let kind = self.rng.pick(&["note", "tip", "WARNING", "custom"]);
                    let title = if self.rng.chance(60) {
                        format!(" {}", self.words(3))
                    } else {
                        String::new()
                    };
                    inner.push(format!("[!{kind}]{title}{}", self.tail()));
                    self.block(depth + 1, &mut inner);
                } else {
                    self.lead_block(depth + 1, &mut inner);
                    if self.rng.chance(30) {
                        self.blank(&mut inner);
                        self.block(depth + 1, &mut inner);
                    }
                }
                for line in inner {
                    lines.push(if line.is_empty() {
                        ">".to_string()
                    } else {
                        format!("> {line}")
                    });
                }
            }
            8..=10 => self.container(depth, lines),
            11 => {
                lines.push("$$".to_string());
                lines.push("A = \\pi r^2".to_string());
                if self.rng.chance(80) {
                    lines.push("$$".to_string());
                }
            }
            12 => {
                lines.push("%%".to_string());
                lines.push(
                    self.rng
                        .pick(&["hidden", ":::", ":::toggle Old"])
                        .to_string(),
                );
                if self.rng.chance(70) {
                    lines.push("%%".to_string());
                }
            }
            13 => {
                lines.push(
                    self.rng
                        .pick(&[
                            "[^1]: A footnote",
                            "[ref]: https://example.com",
                            "<div>",
                            "<!--\n:::\n-->",
                            "^fuses",
                        ])
                        .to_string(),
                );
            }
            14 => {
                lines.push("| a | b |".to_string());
                lines.push("| --- | :-: |".to_string());
                lines.push(format!("| {} | 1 |", self.words(2).replace('|', "")));
            }
            _ => lines.push(
                self.rng
                    .pick(&[":::", "::::", "::: x", ":::toggle"])
                    .to_string(),
            ),
        }
    }

    /// A block that can stand on a list item's or quote's first line
    fn lead_block(&mut self, depth: usize, lines: &mut Vec<String>) {
        if self.rng.chance(70) || depth >= 3 {
            let words = self.words(4);
            lines.push(format!("{words}{}", self.tail()));
        } else {
            self.block(depth, lines);
        }
    }

    fn container(&mut self, depth: usize, lines: &mut Vec<String>) {
        let colons = ":".repeat(3 + self.rng.below(3));
        let name = self.rng.pick(&[
            "toggle",
            "toggle",
            "columns",
            "column",
            "synced",
            "Toggle",
            "acme.quiz",
            "acme.quiz@2",
        ]);
        let space = if self.rng.chance(10) { " " } else { "" };
        let title = if self.rng.chance(50) {
            format!(" {}", self.words(3))
        } else {
            String::new()
        };
        let attrs = if self.rng.chance(25) {
            format!(" {}", self.rng.pick(ATTRS))
        } else {
            String::new()
        };
        let anchor = if self.rng.chance(20) { " ^plan" } else { "" };
        lines.push(format!("{colons}{space}{name}{title}{attrs}{anchor}"));
        if self.rng.chance(60) {
            self.blank(lines);
        }
        let blocks = self.rng.below(3);
        for _ in 0..blocks {
            self.block(depth + 1, lines);
            if self.rng.chance(60) {
                self.blank(lines);
            }
        }
        if self.rng.chance(85) {
            // Mostly its own count, sometimes another
            let close = if self.rng.chance(80) {
                colons.clone()
            } else {
                ":".repeat(3 + self.rng.below(3))
            };
            lines.push(close);
        }
    }
}
