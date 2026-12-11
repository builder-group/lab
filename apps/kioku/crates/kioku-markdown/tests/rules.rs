//! Rules of the grammar the index and editor rely on, stated one by one. The corpus covers the full trees.

use kioku_markdown::{
    extract, frontmatter, outline, parse, parse_inline, search_text, BlockKind, InlineKind, Span,
};

#[test]
fn the_outline_holds_headings_and_toggle_headings_in_page_order() {
    let text = "# Trip\n\n::::toggle Plans {heading=2}\n### Day 1: [[Lisbon]]\n:::toggle Not a heading\nText\n:::\n::::\n\n- :::toggle *Packing* {heading=3}\n  Tent\n  :::\n\n:::toggle Too deep {heading=7}\n:::\n\n```\n# Code\n```\n";
    let headings: Vec<_> = outline(&parse(text))
        .into_iter()
        .map(|heading| (heading.level, heading.text))
        .collect();
    assert_eq!(
        headings,
        [
            (1, "Trip".to_string()),
            (2, "Plans".to_string()),
            (3, "Day 1: Lisbon".to_string()),
            (3, "Packing".to_string()),
        ]
    );
}

#[test]
fn search_text_is_what_a_reader_sees() {
    let text = "---\nTags: [a]\n---\n# **Bold** [[Folder/Page|label]]\n\n> [!note] Callout title\n> Body @2026-12-02\n\n| a | `b` |\n|---|---|\n\n```sh\nmake build\n```\n\n```kioku.view@1\ndatabase: Tasks\n```\n\n<details><summary>More</summary>\n";
    assert_eq!(
        search_text(&parse(text)),
        "Bold label\nCallout title\nBody @2026-12-02\na b\nmake build\nMore\n"
    );
}

#[test]
fn links_and_dates_in_code_dont_count() {
    let text = "`[[A]]` and @2026-12-02 in code\n\n```\n[[B]] @2026-12-03\n```\n\n    [[C]]\n\n$[[D]]$ and [[E]]\n";
    let found = extract(&parse(text));
    let targets: Vec<_> = found
        .links
        .iter()
        .map(|link| link.target.as_str())
        .collect();
    assert_eq!(targets, ["E"]);
    assert_eq!(found.dates.len(), 1);
    assert_eq!(
        &text[found.dates[0].span.start..found.dates[0].span.end],
        "@2026-12-02"
    );
}

#[test]
fn extract_finds_links_at_every_depth() {
    let text = "- > [!note] See [[Title link]]\n  > :::toggle [[In a title]]\n  > | [[Cell]] |\n  > |---|\n  > :::\n";
    let found = extract(&parse(text));
    let targets: Vec<_> = found
        .links
        .iter()
        .map(|link| link.target.as_str())
        .collect();
    assert_eq!(targets, ["Title link", "In a title", "Cell"]);
    assert_eq!(found.containers[0].name, "toggle");
}

#[test]
fn spans_are_bytes_in_the_original_text() {
    let text = "\u{feff}# Café {color=red}\r\n\r\n- [x] Done @2026-12-02\r\n";
    let document = parse(text);
    let at = |span: Span| &text[span.start..span.end];
    let BlockKind::Heading { content, attrs, .. } = &document.blocks[0].kind else {
        panic!("a heading first");
    };
    assert_eq!(at(document.blocks[0].span), "# Café {color=red}");
    assert_eq!(at(content[0].span), "Café");
    assert_eq!(at(attrs.as_ref().expect("attributes").span), "{color=red}");
    let BlockKind::Item {
        marker,
        task,
        children,
        ..
    } = &document.blocks[1].kind
    else {
        panic!("a to-do second");
    };
    assert_eq!(at(*marker), "-");
    assert_eq!(at(task.as_ref().expect("a checkbox").span), "x");
    let BlockKind::Paragraph { content, .. } = &children[0].kind else {
        panic!("the to-do's line");
    };
    assert_eq!(at(content[1].span), "@2026-12-02");
}

#[test]
fn a_directive_title_is_inline_markdown_with_colons() {
    let text = ":::toggle Day 1: **Arrival** {heading=2}\nBody\n:::\n";
    let BlockKind::Container {
        name,
        title,
        attrs,
        closed,
        children,
        ..
    } = &parse(text).blocks[0].kind
    else {
        panic!("a directive");
    };
    assert_eq!(name, "toggle");
    assert!(*closed);
    assert_eq!(attrs.as_ref().and_then(|a| a.get("heading")), Some("2"));
    let title = title.as_ref().expect("a title");
    assert_eq!(
        &text[title.span.start..title.span.end],
        "Day 1: **Arrival**"
    );
    assert!(matches!(title.content[1].kind, InlineKind::Strong { .. }));
    assert_eq!(children.len(), 1);
}

#[test]
fn a_fence_without_a_name_is_text() {
    let blocks = parse(":::\nnot swallowed\n:::\n\n# Heading\n").blocks;
    assert!(matches!(blocks[0].kind, BlockKind::Paragraph { .. }));
    assert!(matches!(blocks[1].kind, BlockKind::Heading { .. }));
}

#[test]
fn a_line_that_would_start_a_block_reads_as_text_inline() {
    let content = parse_inline("1. Intro *now*");
    let InlineKind::Text { text } = &content[0].kind else {
        panic!("text first");
    };
    assert_eq!(text, "1. Intro ");
    assert_eq!(content[0].span, Span::new(0, 9));
    assert!(matches!(content[1].kind, InlineKind::Emph { .. }));
}

#[test]
fn frontmatter_ends_at_the_next_line_that_is_three_dashes_with_any_line_ending() {
    let kinds = |text: &str| -> Vec<&'static str> {
        parse(text)
            .blocks
            .iter()
            .map(|block| match block.kind {
                BlockKind::Heading { .. } => "heading",
                BlockKind::Paragraph { .. } => "paragraph",
                BlockKind::Rule => "rule",
                _ => "other",
            })
            .collect()
    };
    // Empty frontmatter is frontmatter, not two dividers
    let empty = "---\n---\n# Heading\n";
    let front = frontmatter(empty).unwrap();
    assert_eq!(
        (front.yaml.of(empty), &empty[front.body(empty)..]),
        ("", "# Heading\n")
    );
    assert_eq!(parse(empty).frontmatter, Some(front));
    assert_eq!(kinds(empty), ["heading"]);
    // A lone `\r` ends a line here as everywhere
    let cr = "---\rA: 1\r---\rBody\r";
    let front = frontmatter(cr).unwrap();
    assert_eq!(
        (front.yaml.of(cr), &cr[front.body(cr)..]),
        ("A: 1\r", "Body\r")
    );
    assert_eq!(kinds(cr), ["paragraph"]);
    assert_eq!(parse(cr).blocks[0].span.of(cr), "Body");
    // After a byte order mark, and closed at the end of the text
    let bom = "\u{feff}---\r\nA: 1\r\n---";
    assert_eq!(frontmatter(bom).unwrap().yaml.of(bom), "A: 1\r\n");
    // No closing line, or an opening line with more on it, is no frontmatter
    assert_eq!(frontmatter("---\nA: 1\n"), None);
    assert_eq!(frontmatter("--- \nA: 1\n---\n"), None);
    assert_eq!(kinds("---\nA: 1\n"), ["rule", "paragraph"]);
}
