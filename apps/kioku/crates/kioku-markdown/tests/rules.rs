//! Rules of the grammar the index and editor rely on, stated one by one. The corpus covers the full trees.

use kioku_markdown::{extract, parse, parse_inline, BlockKind, InlineKind, Span};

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
        &text[found.dates[0].span.0..found.dates[0].span.1],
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
    assert_eq!(found.directives[0].name, "toggle");
}

#[test]
fn spans_are_bytes_in_the_original_text() {
    let text = "\u{feff}# Café {color=red}\r\n\r\n- [x] Done @2026-12-02\r\n";
    let document = parse(text);
    let at = |span: Span| &text[span.0..span.1];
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
    let text = ":::toggle Day 1: **Arrival** {level=2}\nBody\n:::\n";
    let BlockKind::Directive {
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
    assert_eq!(attrs.as_ref().and_then(|a| a.get("level")), Some("2"));
    let title = title.as_ref().expect("a title");
    assert_eq!(&text[title.span.0..title.span.1], "Day 1: **Arrival**");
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
    assert_eq!(content[0].span, Span(0, 9));
    assert!(matches!(content[1].kind, InlineKind::Emph { .. }));
}
