//! Rules of writing, one by one: escaping, canonical forms, moves between containers, the payload, and the write
//! guard refusing what a broken serializer would write.

mod support;

use kioku_markdown::{
    check, parse, serialize, serialize_plainly, serialize_unchecked, Align, Attr, BlockKind,
    BlockName, Change, EditAttrs, EditBlock, EditCell, EditDocument, EditInline, EditInlineKind,
    EditInlineNode, EditKind, EditNode, EditRow, GuardErrorKind, InlineKind, Keep, ListKind,
    SaveError, SerializeError, Span, Unwritable,
};
use support::{meaning, save};

fn text(s: &str) -> EditInline {
    inline(EditInlineKind::Text { text: s.into() })
}

fn inline(kind: EditInlineKind) -> EditInline {
    EditInline::Node(Box::new(EditInlineNode { span: None, kind }))
}

fn node(kind: EditKind) -> EditBlock {
    EditBlock::Node(Box::new(EditNode { span: None, kind }))
}

fn paragraph(content: Vec<EditInline>) -> EditBlock {
    node(EditKind::Paragraph {
        content,
        attrs: None,
        anchor: None,
    })
}

fn page(blocks: Vec<EditBlock>) -> EditDocument {
    EditDocument {
        frontmatter: None,
        blocks,
    }
}

/// Writes a new page and parses it back
fn write(blocks: Vec<EditBlock>) -> (String, kioku_markdown::Document) {
    let output = save(&page(blocks), "").expect("saves");
    let document = parse(&output.text);
    (output.text, document)
}

fn first_text(document: &kioku_markdown::Document) -> String {
    match &document.blocks[0].kind {
        BlockKind::Paragraph { content, .. } => kioku_markdown::plain_text(content),
        other => panic!("not a paragraph: {other:?}"),
    }
}

#[test]
fn a_callouts_empty_own_line_before_its_blocks_is_a_blank_line_after_its_first() {
    let callout = |title: Option<Vec<EditInline>>, children: Vec<EditBlock>, span: Option<Span>| {
        EditBlock::Node(Box::new(EditNode {
            span,
            kind: EditKind::Callout {
                kind: "note".into(),
                metadata: None,
                fold: None,
                title,
                attrs: None,
                anchor: None,
                children,
            },
        }))
    };
    let title_of = |document: &kioku_markdown::Document| match &document.blocks[0].kind {
        BlockKind::Callout { title, .. } => title.as_ref().map(|t| t.content.len()),
        other => panic!("not a callout: {other:?}"),
    };

    // Prepare: a callout whose first paragraph is its own line, as GitHub's alerts are written
    let original = "> [!note]\n> Body\n";
    let read = parse(original);
    let BlockKind::Callout { children, .. } = &read.blocks[0].kind else {
        panic!("not a callout");
    };
    let body = EditBlock::Keep(Keep {
        span: children[0].span,
    });

    // Act: the own line empties and its text becomes its first block, as Enter at the line's start does
    let moved = save(
        &page(vec![callout(
            Some(Vec::new()),
            vec![body],
            Some(read.blocks[0].span),
        )]),
        original,
    )
    .expect("saves")
    .text;

    // Assert: the blank line says the own line is empty, and reads back so
    assert_eq!(moved, "> [!note]\n>\n> Body\n");
    assert_eq!(title_of(&parse(&moved)), Some(0));
    assert_eq!(title_of(&parse(original)), None);
    // A title typed into the empty line takes the blank line's place, and an empty one alone writes none
    let (titled, _) = write(vec![callout(
        Some(vec![text("Budget")]),
        vec![paragraph(vec![text("Body")])],
        None,
    )]);
    assert_eq!(titled, "> [!note] Budget\n> Body\n");
    let (alone, document) = write(vec![callout(Some(Vec::new()), Vec::new(), None)]);
    assert_eq!((alone.as_str(), title_of(&document)), ("> [!note]\n", None));
}

#[test]
fn a_fenced_block_takes_an_identity_and_keeps_its_line_while_its_data_changes() {
    let fence = |name: &str| EditKind::FencedBlock {
        name: name.into(),
        attrs: None,
        anchor: None,
        text: "database: books\n".into(),
        closed: true,
    };
    assert_eq!(
        write(vec![node(fence("kioku.view@1"))]).0,
        "```kioku.view@1\ndatabase: books\n```\n"
    );
    // Any other word would read as a language
    for name in ["view", "acme.habits"] {
        let blocks = page(vec![node(fence(name))]);
        assert!(save(&blocks, "").is_err(), "{name}");
    }

    let original = "```kioku.view  {width=420}\ndatabase: films\n```\n";
    let document = parse(original);
    let mut edited = EditNode::from_block(&document.blocks[0], EditBlock::keep);
    if let EditKind::FencedBlock { text, .. } = &mut edited.kind {
        *text = "database: books\n".into();
    }
    let blocks = page(vec![EditBlock::Node(Box::new(edited))]);
    assert_eq!(
        save(&blocks, original).expect("saves").text,
        original.replace("films", "books")
    );
}

#[test]
fn an_attribute_holds_any_text_of_a_line() {
    for caption in [
        "A *tide* chart, `low` at [[Porto]]",
        "Braces {a=b} and \"quotes\" \\ a backslash",
        "https://example.com/a_b_c?d=1&e=2",
    ] {
        let attrs = EditAttrs {
            span: None,
            entries: vec![Attr::Pair {
                key: "caption".into(),
                value: caption.into(),
            }],
        };
        let (out, document) = write(vec![node(EditKind::Paragraph {
            content: vec![text("Tides")],
            attrs: Some(attrs.clone()),
            anchor: None,
        })]);
        let BlockKind::Paragraph {
            content,
            attrs: read,
            ..
        } = &document.blocks[0].kind
        else {
            panic!("{out}");
        };
        assert_eq!(
            read.as_ref().map(|read| &read.entries),
            Some(&attrs.entries),
            "{out}"
        );
        assert_eq!(kioku_markdown::plain_text(content), "Tides", "{out}");
    }
    // Text that reads as attributes stays text, also before an anchor
    let (out, _) = write(vec![node(EditKind::Paragraph {
        content: vec![text("Costs {a=b}")],
        attrs: None,
        anchor: Some("costs".into()),
    })]);
    assert_eq!(out, "Costs \\{a=b} ^costs\n");
    let text_only = r#"Costs {a="x" *b*"}"#;
    let (out, document) = write(vec![paragraph(vec![text(text_only)])]);
    assert!(
        matches!(&document.blocks[0].kind, BlockKind::Paragraph { attrs: None, content, .. }
            if kioku_markdown::plain_text(content) == text_only),
        "{out}"
    );
}

#[test]
fn a_code_blocks_attributes_go_after_its_language_and_before_its_anchor() {
    let edited = |original: &str, entries: Vec<Attr>| {
        let span = parse(original).blocks[0].span;
        let info = match &parse(original).blocks[0].kind {
            BlockKind::Code { info, .. } => info.clone(),
            other => panic!("not code: {other:?}"),
        };
        let block = EditBlock::Node(Box::new(EditNode {
            span: Some(span),
            kind: EditKind::Code {
                info,
                attrs: Some(EditAttrs {
                    span: None,
                    entries,
                }),
                text: "let a = 1;\n".into(),
                closed: true,
            },
        }));
        save(&page(vec![block]), original).expect("saves").text
    };
    let color = |value: &str| {
        vec![Attr::Pair {
            key: "color".into(),
            value: value.into(),
        }]
    };
    assert_eq!(
        edited("```js\nlet a = 1;\n```\n", color("gray")),
        "```js {color=gray}\nlet a = 1;\n```\n"
    );
    assert_eq!(
        edited("```js {color=gray} ^flow\nlet a = 1;\n```\n", color("blue")),
        "```js {color=blue} ^flow\nlet a = 1;\n```\n"
    );
    assert_eq!(
        edited("```js {color=gray}\nlet a = 1;\n```\n", Vec::new()),
        "```js\nlet a = 1;\n```\n"
    );
    // The same attributes keep the line as written, and other text after the language can't take them
    assert_eq!(
        edited("```js  {color=gray}\nlet a = 1;\n```\n", color("gray")),
        "```js  {color=gray}\nlet a = 1;\n```\n"
    );
    assert_eq!(
        edited("```js title=a\nlet a = 1;\n```\n", color("gray")),
        "```js title=a\nlet a = 1;\n```\n"
    );
    // Braces in first place would be read as the language
    assert_eq!(
        edited("```\nlet a = 1;\n```\n", color("gray")),
        "```text {color=gray}\nlet a = 1;\n```\n"
    );
}

#[test]
fn a_date_mention_is_written_from_its_days() {
    let mention = |start: Option<&str>, end: Option<&str>| {
        let (text, _) = write(vec![paragraph(vec![
            text("On "),
            inline(EditInlineKind::Date {
                start: start.map(String::from),
                end: end.map(String::from),
            }),
        ])]);
        text
    };
    assert_eq!(mention(Some("2026-12-02"), None), "On @2026-12-02\n");
    assert_eq!(
        mention(Some("2026-11-23"), Some("2026-11-29T18:00")),
        "On @2026-11-23/2026-11-29T18:00\n"
    );
    // A range of one day is the day, and a mention without a day is a template's of the day a page is made for
    assert_eq!(
        mention(Some("2026-12-02"), Some("2026-12-02")),
        "On @2026-12-02\n"
    );
    assert_eq!(
        mention(None, None),
        format!("On @{}\n", kioku_markdown::TEMPLATE_TODAY)
    );
    // Text after a time that would read as its zone, which is reserved, is set apart
    for zone in ["+01:00", "-05:00", "Z"] {
        let (written, _) = write(vec![paragraph(vec![
            inline(EditInlineKind::Date {
                start: Some("2026-12-02T09:30".into()),
                end: None,
            }),
            text(zone),
        ])]);
        assert_eq!(written, format!("@2026-12-02T09:30 {zone}\n"));
    }
}

#[test]
fn text_that_would_read_as_syntax_is_escaped() {
    let cases = [
        "# not a heading",
        "- not a list",
        "+ not a list",
        "1. not a list",
        "2) not a list",
        "> not a quote",
        ":::toggle not a toggle",
        "```not code",
        "$$",
        "---",
        "<div>not html</div>",
        "[ ] not a to-do",
        "[label]: not-a-definition",
        "*not emphasis*",
        "_not emphasis_",
        "**not strong**",
        "~~not struck~~ and ~one~",
        "==not highlighted==",
        "`not code`",
        "[[Not a page link]]",
        "![[Not an embed]]",
        "[not a span]{color=red}",
        "[not a link](https://example.com)",
        "<https://not.an.autolink>",
        "on @2026-12-02 and @2026-11-23/2026-11-29",
        "$x^2$ is not math",
        "&amp; and &#35; stay as typed",
        "Ends with attributes {color=red}",
        "a backslash \\ and one at the end \\",
        "snake_case, 5 * 3, $5 and $10, [note], me@x.com",
    ];
    for case in cases {
        let (written, document) = write(vec![paragraph(vec![text(case)])]);
        assert_eq!(document.blocks.len(), 1, "{case:?} wrote {written:?}");
        assert_eq!(first_text(&document), case, "{case:?} wrote {written:?}");
    }
    // Prose is written as typed
    let (written, _) = write(vec![paragraph(vec![text(
        "snake_case, 5 * 3, $5 and $10, [note], me@x.com",
    )])]);
    assert_eq!(written, "snake_case, 5 * 3, $5 and $10, [note], me@x.com\n");
}

#[test]
fn a_new_autolink_is_written_bare_where_it_reads_back_as_one() {
    let auto = |url: &str| {
        inline(EditInlineKind::Link {
            url: url.into(),
            title: String::new(),
            autolink: true,
            children: vec![text(url)],
        })
    };
    let cases = [
        // Typed in text, as the editor links a web address
        (
            vec![
                text("see "),
                auto("https://example.com/a/b?q=1#top"),
                text(" now"),
            ],
            "see https://example.com/a/b?q=1#top now\n",
        ),
        (
            vec![auto("http://example.com"), text(".")],
            "http://example.com.\n",
        ),
        // Where GFM would read it otherwise: right after a letter, with emphasis characters, a trailing dot, or
        // not a web address
        (
            vec![text("x"), auto("https://example.com")],
            "x<https://example.com>\n",
        ),
        (
            vec![text("see "), auto("https://en.wikipedia.org/wiki/Foo_bar")],
            "see <https://en.wikipedia.org/wiki/Foo_bar>\n",
        ),
        (
            vec![auto("https://example.com/.")],
            "<https://example.com/.>\n",
        ),
        (
            vec![auto("mailto:me@example.com")],
            "<mailto:me@example.com>\n",
        ),
    ];
    for (content, expected) in cases {
        let (written, document) = write(vec![paragraph(content)]);
        assert_eq!(written, expected);
        let BlockKind::Paragraph { content, .. } = &document.blocks[0].kind else {
            panic!("not a paragraph: {written:?}");
        };
        let is_link = content.iter().any(|node| {
            matches!(
                &node.kind,
                kioku_markdown::InlineKind::Link { autolink: true, .. }
            )
        });
        assert!(is_link, "{written:?} doesn't read back as an autolink");
    }
}

#[test]
fn spaces_typed_at_a_paragraphs_end_are_kept_and_dropped_before_a_break() {
    // Typed before a `/` menu turned the line, or after a link picked from the page search
    let (written, _) = write(vec![paragraph(vec![text("Intro ")])]);
    assert_eq!(written, "Intro \n");
    let (written, document) = write(vec![paragraph(vec![
        text("One  "),
        inline(EditInlineKind::SoftBreak),
        text("Two"),
    ])]);
    assert_eq!(written, "One\nTwo\n");
    assert_eq!(first_text(&document), "One Two");
    // Leading spaces would read as indentation, so they still go
    let (written, _) = write(vec![paragraph(vec![text("  Indented ")])]);
    assert_eq!(written, "Indented \n");
}

#[test]
fn spaces_at_a_marks_edges_stay_inside_a_mark_that_shows_on_them_and_go_beside_the_others() {
    let link = |children| EditInlineKind::Link {
        url: "https://kioku.app".into(),
        title: String::new(),
        autolink: false,
        children,
    };
    let span = |key: &str, children| EditInlineKind::Span {
        attrs: EditAttrs {
            span: None,
            entries: vec![Attr::Pair {
                key: key.into(),
                value: "red".into(),
            }],
        },
        children,
    };
    let color = |children| span("color", children);
    let background = |children| span("background", children);
    let underline = |children| EditInlineKind::Underline { children };
    let strong = |children| EditInlineKind::Strong { children };
    let emph = |children| EditInlineKind::Emph { children };
    let strike = |children| EditInlineKind::Strike { children };
    let highlight = |children| EditInlineKind::Highlight { children };
    let word = || vec![text("word ")];
    let bold_struck = strong(vec![inline(strike(word()))]);
    let colored_bold = color(vec![inline(strong(word()))]);
    for (mark, expected) in [
        (link(word()), "[word ](https://kioku.app)"),
        (background(word()), "[word ]{background=red}"),
        (underline(word()), "<u>word </u>"),
        (strong(word()), "**word** "),
        (emph(word()), "*word* "),
        (strike(word()), "~~word~~ "),
        (highlight(word()), "==word== "),
        (color(word()), "[word]{color=red} "),
        (bold_struck, "**~~word~~** "),
        (colored_bold, "[**word**]{color=red} "),
    ] {
        let mark = inline(mark);
        let (written, document) = write(vec![paragraph(vec![mark.clone(), text("next")])]);
        assert_eq!(written, format!("{expected}next\n"));
        assert_eq!(first_text(&document), "word next", "{written:?}");
        // At a line's end, where a space goes unless a mark's end follows it
        let (written, _) = write(vec![node(EditKind::Heading {
            level: 1,
            setext: false,
            content: vec![mark],
            attrs: None,
            anchor: None,
        })]);
        assert_eq!(written, format!("# {}\n", expected.trim_end()));
    }
    for (content, expected) in [
        (
            vec![text("a"), inline(strong(vec![text(" word")]))],
            "a **word**\n",
        ),
        (
            vec![text("a"), inline(background(vec![text(" word")]))],
            "a[ word]{background=red}\n",
        ),
        // Where `* word*` would be a list
        (vec![inline(emph(vec![text(" word")]))], "*word*\n"),
        // A mark on a space alone
        (
            vec![text("a"), inline(strong(vec![text(" ")])), text("b")],
            "a b\n",
        ),
    ] {
        assert_eq!(write(vec![paragraph(content)]).0, expected);
    }
    // Text kept from the page, at its mark's end once what stood after it is gone
    let original = "Say **one _two_** three\n";
    let mut page = EditDocument::untouched(&parse(original));
    page.blocks[0] = serde_json::from_str(
        r#"{"type": "paragraph", "span": [0, 23], "content": [
            {"span": [0, 4]},
            {"type": "strong", "span": [4, 17], "children": [{"span": [6, 10]}]},
            {"span": [17, 23]}
        ]}"#,
    )
    .unwrap();
    let output = save(&page, original).expect("saves");
    assert_eq!(output.text, "Say **one**  three\n");
}

#[test]
fn a_line_break_at_a_marks_end_stays_a_line_break() {
    let bold = || {
        inline(EditInlineKind::Strong {
            children: vec![text("one"), inline(EditInlineKind::LineBreak)],
        })
    };
    let (written, _) = write(vec![paragraph(vec![bold(), text("two")])]);
    assert_eq!(written, "**one**\\\ntwo\n");
    let row = |content| EditRow::Row {
        span: None,
        cells: vec![EditCell {
            span: None,
            content,
        }],
    };
    let (written, _) = write(vec![node(EditKind::Table {
        align: vec![Align::None],
        rows: vec![row(vec![text("Head")]), row(vec![bold(), text("two")])],
    })]);
    assert!(written.ends_with("| **one**<br>two |\n"), "{written}");
}

#[test]
fn text_at_a_continuation_line_is_escaped_too() {
    for case in [
        "# no",
        "- no",
        "===",
        "---",
        "| --- | --- |",
        "1. no",
        "> no",
    ] {
        let content = vec![text("First"), inline(EditInlineKind::SoftBreak), text(case)];
        let (written, document) = write(vec![paragraph(content)]);
        assert_eq!(document.blocks.len(), 1, "{case:?} wrote {written:?}");
        let BlockKind::Paragraph { content, .. } = &document.blocks[0].kind else {
            panic!("a paragraph: {written:?}");
        };
        assert_eq!(content.len(), 3, "{case:?} wrote {written:?}");
        assert_eq!(kioku_markdown::plain_text(&content[2..]), case);
    }
}

#[test]
fn table_cells_escape_pipes() {
    let cell = |s: &str| kioku_markdown::EditCell {
        span: None,
        content: vec![text(s)],
    };
    let code = |s: &str| kioku_markdown::EditCell {
        span: None,
        content: vec![inline(EditInlineKind::Code { text: s.into() })],
    };
    let row = |cells| kioku_markdown::EditRow::Row { span: None, cells };
    let (written, document) = write(vec![node(EditKind::Table {
        align: vec![kioku_markdown::Align::None, kioku_markdown::Align::Right],
        rows: vec![
            row(vec![cell("a | b"), cell("Cost")]),
            row(vec![code("x|y"), cell("5")]),
        ],
    })]);
    assert_eq!(
        written,
        "| a \\| b | Cost |\n| --- | --: |\n| `x\\|y` | 5 |\n"
    );
    let BlockKind::Table { rows, .. } = &document.blocks[0].kind else {
        panic!("a table");
    };
    assert_eq!(
        kioku_markdown::plain_text(&rows[0].cells[0].content),
        "a | b"
    );
}

#[test]
fn an_edited_cell_rewrites_only_its_row() {
    let original = "| Item   | Qty |\n| :----- | --: |\n| Tent   |   1 |\n| Stove  |   2 |\n";
    let document = parse(original);
    let BlockKind::Table { align, rows } = &document.blocks[0].kind else {
        panic!("a table");
    };
    let keep =
        |i: usize| kioku_markdown::EditRow::Keep(kioku_markdown::Keep { span: rows[i].span });
    let cells = &rows[2].cells;
    let edited = kioku_markdown::EditRow::Row {
        span: Some(rows[2].span),
        cells: vec![
            kioku_markdown::EditCell {
                span: Some(cells[0].span),
                content: vec![text("Gas stove")],
            },
            kioku_markdown::EditCell {
                span: Some(cells[1].span),
                content: vec![EditInline::Keep(kioku_markdown::Keep {
                    span: cells[1].content[0].span,
                })],
            },
        ],
    };
    let edit = page(vec![EditBlock::Node(Box::new(EditNode {
        span: Some(document.blocks[0].span),
        kind: EditKind::Table {
            align: align.clone(),
            rows: vec![keep(0), keep(1), edited],
        },
    }))]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(
        output.text,
        "| Item   | Qty |\n| :----- | --: |\n| Tent   |   1 |\n| Gas stove  |   2 |\n"
    );
    support::placed_match(&output).expect("rows and cells match the parse");
    let rows = &output.blocks[0].children;
    assert!(rows[0].children.is_empty(), "a copied row places no cells");
    assert_eq!(rows[2].children.len(), 2);
}

#[test]
fn text_typed_into_an_empty_cell_gets_one_space_on_each_side() {
    let original = "| Item | Qty |  |\n| --- | --- | --- |\n| Stove | 2 |  |\n";
    let document = parse(original);
    let BlockKind::Table { align, rows } = &document.blocks[0].kind else {
        panic!("a table");
    };
    let keep = |span: Span| EditInline::Keep(kioku_markdown::Keep { span });
    let cells = &rows[0].cells;
    let edited = EditRow::Row {
        span: Some(rows[0].span),
        cells: vec![
            EditCell {
                span: Some(cells[0].span),
                content: vec![keep(cells[0].content[0].span)],
            },
            EditCell {
                span: Some(cells[1].span),
                content: vec![keep(cells[1].content[0].span)],
            },
            EditCell {
                span: Some(cells[2].span),
                content: vec![text("Bag")],
            },
        ],
    };
    let edit = page(vec![EditBlock::Node(Box::new(EditNode {
        span: Some(document.blocks[0].span),
        kind: EditKind::Table {
            align: align.clone(),
            rows: vec![edited, EditRow::Keep(Keep { span: rows[1].span })],
        },
    }))]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(
        output.text,
        "| Item | Qty | Bag |\n| --- | --- | --- |\n| Stove | 2 |  |\n"
    );
    support::placed_match(&output).expect("rows and cells match the parse");
}

#[test]
fn a_new_tables_rows_have_no_padding_and_place_their_cells() {
    let cell = |s: &str| kioku_markdown::EditCell {
        span: None,
        content: vec![text(s)],
    };
    let row = |cells| kioku_markdown::EditRow::Row { span: None, cells };
    let edit = page(vec![node(EditKind::Table {
        align: vec![kioku_markdown::Align::None, kioku_markdown::Align::None],
        rows: vec![
            row(vec![cell("Name"), cell("")]),
            row(vec![cell("Tent"), cell("1")]),
        ],
    })]);
    let output = save(&edit, "").expect("saves");
    assert_eq!(output.text, "| Name |  |\n| --- | --- |\n| Tent | 1 |\n");
    support::placed_match(&output).expect("rows and cells match the parse");
}

#[test]
fn a_line_break_in_a_cell_is_written_as_br_and_reads_back() {
    let line_break = || inline(EditInlineKind::LineBreak);
    let cell = |content| EditCell {
        span: None,
        content,
    };
    let row = |cells| EditRow::Row { span: None, cells };
    let (written, document) = write(vec![node(EditKind::Table {
        align: vec![Align::None, Align::None],
        rows: vec![
            row(vec![cell(vec![text("Plan")]), cell(vec![text("<br>")])]),
            row(vec![
                cell(vec![text("a "), line_break(), text(" b")]),
                cell(vec![text("c\\"), line_break(), line_break()]),
            ]),
        ],
    })]);
    assert_eq!(
        written,
        "| Plan | \\<br> |\n| --- | --- |\n| a <br> b | c\\\\<br><br> |\n"
    );
    let BlockKind::Table { rows, .. } = &document.blocks[0].kind else {
        panic!("a table");
    };
    let kinds = |k: usize, c: usize| -> Vec<InlineKind> {
        rows[k].cells[c]
            .content
            .iter()
            .map(|n| n.kind.clone())
            .collect()
    };
    let text_kind = |s: &str| InlineKind::Text { text: s.into() };
    assert_eq!(
        kioku_markdown::plain_text(&rows[0].cells[1].content),
        "<br>"
    );
    assert_eq!(
        kinds(1, 0),
        vec![text_kind("a "), InlineKind::LineBreak, text_kind(" b")]
    );
    assert_eq!(
        kinds(1, 1),
        vec![
            text_kind("c\\"),
            InlineKind::LineBreak,
            InlineKind::LineBreak
        ]
    );
}

#[test]
fn an_edited_cell_keeps_the_form_of_a_break_it_didnt_touch() {
    let original = "| Plan |\n| --- |\n| Pack<BR/>Leave |\n";
    let document = parse(original);
    let BlockKind::Table { align, rows } = &document.blocks[0].kind else {
        panic!("a table");
    };
    let cell = &rows[1].cells[0];
    let [_, line_break, after] = cell.content.as_slice() else {
        panic!("text, a break and text: {:?}", cell.content);
    };
    assert_eq!(line_break.kind, InlineKind::LineBreak);
    let edited = EditRow::Row {
        span: Some(rows[1].span),
        cells: vec![EditCell {
            span: Some(cell.span),
            content: vec![
                text("Pack the car"),
                EditInline::Keep(Keep {
                    span: line_break.span,
                }),
                EditInline::Keep(Keep { span: after.span }),
            ],
        }],
    };
    let edit = page(vec![EditBlock::Node(Box::new(EditNode {
        span: Some(document.blocks[0].span),
        kind: EditKind::Table {
            align: align.clone(),
            rows: vec![EditRow::Keep(Keep { span: rows[0].span }), edited],
        },
    }))]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(
        output.text,
        "| Plan |\n| --- |\n| Pack the car<BR/>Leave |\n"
    );
    support::placed_match(&output).expect("rows and cells match the parse");
}

#[test]
fn a_break_outside_a_cell_stays_written_as_a_line_ending() {
    let (written, document) = write(vec![paragraph(vec![
        text("Pack"),
        inline(EditInlineKind::LineBreak),
        text("Leave"),
    ])]);
    assert_eq!(written, "Pack\\\nLeave\n");
    assert_eq!(first_text(&document), "Pack Leave");
    let document = parse("Pack<br>Leave\n");
    let BlockKind::Paragraph { content, .. } = &document.blocks[0].kind else {
        panic!("a paragraph");
    };
    assert!(matches!(content[1].kind, InlineKind::Html { .. }));
}

#[test]
fn kiokus_forms_are_written_canonically() {
    let attrs = |entries: Vec<Attr>| EditAttrs {
        span: None,
        entries,
    };
    let pair = |k: &str, v: &str| Attr::Pair {
        key: k.into(),
        value: v.into(),
    };
    let blocks = vec![
        node(EditKind::Callout {
            kind: "note".into(),
            metadata: None,
            fold: Some('-'),
            title: Some(vec![text("Packing")]),
            attrs: Some(attrs(vec![pair("icon", "🌱"), pair("background", "red")])),
            children: vec![paragraph(vec![
                inline(EditInlineKind::WikiLink {
                    target: "Trips/Lisbon".into(),
                    heading: Some("Day 1".into()),
                    embed: false,
                    children: vec![text("Lisbon")],
                }),
                text(" on "),
                inline(EditInlineKind::Date {
                    start: Some("2026-12-02T09:30".into()),
                    end: None,
                }),
                text(", "),
                inline(EditInlineKind::Highlight {
                    children: vec![text("marked")],
                }),
                text(", "),
                inline(EditInlineKind::Span {
                    attrs: attrs(vec![pair("color", "blue")]),
                    children: vec![text("blue")],
                }),
                text(" and "),
                inline(EditInlineKind::Math {
                    text: "x^2".into(),
                    display: false,
                }),
            ])],
            anchor: None,
        }),
        node(EditKind::Item {
            list: ListKind::Bullet,
            number: None,
            task: Some(true),
            attrs: None,
            anchor: None,
            children: vec![paragraph(vec![text("Done")])],
        }),
        node(EditKind::Item {
            list: ListKind::Bullet,
            number: None,
            task: Some(false),
            attrs: None,
            anchor: None,
            children: vec![paragraph(vec![text("Open")])],
        }),
        node(EditKind::Heading {
            level: 2,
            setext: false,
            content: vec![text("Plans # 1 #")],
            attrs: Some(attrs(vec![
                Attr::Class {
                    class: "wide".into(),
                },
                pair("title", "a \"b\""),
                pair("color", "gray"),
            ])),
            anchor: None,
        }),
        node(EditKind::Math {
            text: "E = mc^2\n".into(),
            closed: true,
        }),
        node(EditKind::Rule),
    ];
    let (written, document) = write(blocks.clone());
    assert_eq!(
        written,
        "> [!note]- Packing {background=red icon=🌱}\n\
         > [[Trips/Lisbon#Day 1|Lisbon]] on @2026-12-02T09:30, ==marked==, [blue]{color=blue} and $x^2$\n\
         \n\
         - [x] Done\n\
         - [ ] Open\n\
         \n\
         ## Plans # 1 # {color=gray title=\"a \\\"b\\\"\" .wide}\n\
         \n\
         $$\nE = mc^2\n$$\n\
         \n\
         ---\n"
    );
    assert_eq!(document.blocks.len(), 6);
}

#[test]
fn a_closing_sequence_typed_into_a_heading_is_escaped() {
    let (written, document) = write(vec![node(EditKind::Heading {
        level: 2,
        setext: false,
        content: vec![text("Plans #")],
        attrs: None,
        anchor: None,
    })]);
    assert_eq!(written, "## Plans \\#\n");
    let BlockKind::Heading { content, .. } = &document.blocks[0].kind else {
        panic!("a heading");
    };
    assert_eq!(kioku_markdown::plain_text(content), "Plans #");
}

#[test]
fn a_page_links_label_with_brackets_is_escaped_and_reads_back() {
    let link = inline(EditInlineKind::WikiLink {
        target: "notes/tide-table".into(),
        heading: None,
        embed: false,
        children: vec![text("[T]")],
    });
    let (written, document) = write(vec![paragraph(vec![link, text(" after")])]);
    assert_eq!(written, "[[notes/tide-table|\\[T\\]]] after\n");
    let BlockKind::Paragraph { content, .. } = &document.blocks[0].kind else {
        panic!("a paragraph");
    };
    let InlineKind::WikiLink { children, .. } = &content[0].kind else {
        panic!("a page link: {content:?}");
    };
    assert_eq!(kioku_markdown::plain_text(children), "[T]");
    assert_eq!(first_text(&document), "[T] after");
}

#[test]
fn nested_toggles_get_longer_outer_fences() {
    let toggle = |title: &str, children| {
        node(EditKind::Container {
            name: "toggle".into(),
            title: Some(vec![text(title)]),
            attrs: None,
            closed: true,
            children,
            anchor: None,
        })
    };
    let (written, _) = write(vec![toggle(
        "Outer",
        vec![toggle("Inner", vec![paragraph(vec![text("Deep")])])],
    )]);
    assert_eq!(
        written,
        "::::toggle Outer\n:::toggle Inner\n\nDeep\n\n:::\n::::\n"
    );
}

#[test]
fn moving_a_toggle_into_another_lengthens_the_outer_fences() {
    let original = ":::toggle Outer\nBody\n:::\n\n:::toggle Moved\nInside\n:::\n\nAfter\n";
    let document = parse(original);
    let outer = &document.blocks[0];
    let moved = &document.blocks[1];
    let BlockKind::Container { children, .. } = &outer.kind else {
        panic!("a toggle");
    };
    // The outer toggle gets the moved one as its last block; both keep their text
    let mut node_outer = EditNode::from_block(outer, EditBlock::keep);
    if let EditKind::Container { children: c, .. } = &mut node_outer.kind {
        *c = vec![EditBlock::keep(&children[0]), EditBlock::keep(moved)];
    }
    let edit = EditDocument {
        frontmatter: None,
        blocks: vec![
            EditBlock::Node(Box::new(node_outer)),
            EditBlock::keep(&document.blocks[2]),
        ],
    };
    let output = save(&edit, original).expect("saves");
    assert_eq!(
        output.text,
        "::::toggle Outer\nBody\n\n:::toggle Moved\nInside\n:::\n::::\n\nAfter\n"
    );
    let BlockKind::Container { children, .. } = &parse(&output.text).blocks[0].kind else {
        panic!("a toggle");
    };
    assert_eq!(children.len(), 2);
}

#[test]
fn a_block_moved_into_a_list_item_takes_its_indent() {
    let original = "- Item\n\n> Quoted\n> on two lines\n";
    let document = parse(original);
    let mut item = EditNode::from_block(&document.blocks[0], EditBlock::keep);
    if let EditKind::Item { children, .. } = &mut item.kind {
        children.push(EditBlock::keep(&document.blocks[1]));
    }
    let edit = page(vec![EditBlock::Node(Box::new(item))]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(output.text, "- Item\n\n  > Quoted\n  > on two lines\n");
    support::placed_match(&output).expect("spans match the parse");
}

#[test]
fn adjacent_items_moved_into_an_item_are_each_indented() {
    let original = "- A\n- B\n- C\n";
    let document = parse(original);
    let mut item = EditNode::from_block(&document.blocks[0], EditBlock::keep);
    if let EditKind::Item { children, .. } = &mut item.kind {
        children.push(EditBlock::keep(&document.blocks[1]));
        children.push(EditBlock::keep(&document.blocks[2]));
    }
    let edit = page(vec![EditBlock::Node(Box::new(item))]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(output.text, "- A\n  - B\n  - C\n");
    support::placed_match(&output).expect("spans match the parse");
}

#[test]
fn items_moved_out_of_a_notion_list_are_indented_alike() {
    // Notion writes an item's children four spaces in, two more than its marker needs
    let original = "- Parent\n    - A\n    - B\n        - B1\n- After\n";
    let document = parse(original);
    let parent = &document.blocks[0];
    let BlockKind::Item { children, .. } = &parent.kind else {
        panic!("an item");
    };
    let mut node = EditNode::from_block(parent, EditBlock::keep);
    if let EditKind::Item { children: c, .. } = &mut node.kind {
        c.truncate(1);
    }
    let edit = page(vec![
        EditBlock::Node(Box::new(node)),
        EditBlock::keep(&children[1]),
        EditBlock::keep(&children[2]),
        EditBlock::keep(&document.blocks[1]),
    ]);
    let output = save(&edit, original).expect("saves");
    // B keeps its place beside A, and B1 its own four spaces under B
    assert_eq!(output.text, "- Parent\n- A\n- B\n    - B1\n- After\n");
    support::placed_match(&output).expect("spans match the parse");
}

#[test]
fn items_moved_from_a_notion_list_into_a_toggle_are_indented_alike() {
    let original = "- Parent\n    - A\n\n    - B\n\n:::toggle Box\nInside\n:::\n";
    let document = parse(original);
    let parent = &document.blocks[0];
    let BlockKind::Item { children, .. } = &parent.kind else {
        panic!("an item");
    };
    let BlockKind::Container {
        children: inside, ..
    } = &document.blocks[1].kind
    else {
        panic!("a toggle");
    };
    let mut item = EditNode::from_block(parent, EditBlock::keep);
    if let EditKind::Item { children: c, .. } = &mut item.kind {
        c.truncate(1);
    }
    let mut toggle = EditNode::from_block(&document.blocks[1], EditBlock::keep);
    if let EditKind::Container { children: c, .. } = &mut toggle.kind {
        *c = vec![
            EditBlock::keep(&inside[0]),
            EditBlock::keep(&children[1]),
            EditBlock::keep(&children[2]),
        ];
    }
    let edit = page(vec![
        EditBlock::Node(Box::new(item)),
        EditBlock::Node(Box::new(toggle)),
    ]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(
        output.text,
        "- Parent\n\n:::toggle Box\nInside\n\n- A\n\n- B\n:::\n"
    );
    let BlockKind::Container { children, .. } = &parse(&output.text).blocks[1].kind else {
        panic!("a toggle");
    };
    assert_eq!(children.len(), 3);
}

#[test]
fn a_notion_bullet_turned_into_a_to_do_keeps_its_blocks_inside() {
    let original = "- Shelf\n    \n    ```kioku.view@1\n    database: Books\n    ```\n";
    let document = parse(original);
    let mut item = EditNode::from_block(&document.blocks[0], EditBlock::keep);
    if let EditKind::Item { task, .. } = &mut item.kind {
        *task = Some(false);
    }
    let output = save(&page(vec![EditBlock::Node(Box::new(item))]), original).expect("saves");
    assert_eq!(
        output.text,
        "- [ ] Shelf\n    \n    ```kioku.view@1\n    database: Books\n    ```\n"
    );
    let BlockKind::Item { children, .. } = &parse(&output.text).blocks[0].kind else {
        panic!("an item");
    };
    assert!(matches!(children[1].kind, BlockKind::FencedBlock { .. }));
}

#[test]
fn a_to_do_without_text_puts_its_first_block_on_the_next_line() {
    // Notion exports a bullet holding only code as an empty item with the code inside
    let original = "- \n    ```js\n    x\n    ```\n";
    let document = parse(original);
    let BlockKind::Item { children, .. } = &document.blocks[0].kind else {
        panic!("an item");
    };
    let edit = page(vec![node(EditKind::Item {
        list: ListKind::Bullet,
        number: None,
        task: Some(false),
        attrs: None,
        anchor: None,
        children: vec![EditBlock::keep(&children[0])],
    })]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(output.text, "- [ ]\n  ```js\n  x\n  ```\n");
    let BlockKind::Item { task, children, .. } = &parse(&output.text).blocks[0].kind else {
        panic!("an item");
    };
    assert!(task.is_some());
    assert!(matches!(children[0].kind, BlockKind::Code { .. }));
}

#[test]
fn a_block_turned_into_a_heading_keeps_the_indents_around_it() {
    // Notion's empty bullet, its blocks four spaces in on the lines below
    let original = "- \n    \n    One\n\n    Two\n\n    Three\n";
    let document = parse(original);
    let BlockKind::Item { children, .. } = &document.blocks[0].kind else {
        panic!("an item");
    };
    let mut item = EditNode::from_block(&document.blocks[0], EditBlock::keep);
    if let EditKind::Item { children: c, .. } = &mut item.kind {
        c[1] = EditBlock::Node(Box::new(EditNode {
            span: Some(children[1].span),
            kind: EditKind::Heading {
                level: 2,
                setext: false,
                content: vec![text("Two")],
                attrs: None,
                anchor: None,
            },
        }));
    }
    let output = save(&page(vec![EditBlock::Node(Box::new(item))]), original).expect("saves");
    assert_eq!(
        output.text,
        "- \n    \n    One\n\n    ## Two\n\n    Three\n"
    );
}

#[test]
fn an_editors_empty_page_writes_nothing() {
    let edit = page(vec![paragraph(Vec::new())]);
    let output = save(&edit, "").expect("saves");
    assert_eq!(output.text, "");
    assert_eq!(output.blocks.len(), 1);
}

/// `original` with its top-level blocks edited, each by its index
fn edited(original: &str, change: impl Fn(Vec<EditBlock>) -> Vec<EditBlock>) -> String {
    let blocks = parse(original).blocks.iter().map(EditBlock::keep).collect();
    let output = save(&page(change(blocks)), original).expect("saves");
    output.text
}

#[test]
fn a_kept_block_that_would_read_otherwise_is_written_out() {
    let new = |at: usize, block: EditBlock| {
        move |mut blocks: Vec<EditBlock>| {
            blocks.insert(at.min(blocks.len()), block.clone());
            blocks
        }
    };
    // A first divider, once another below would make frontmatter of what is between them
    let rule = node(EditKind::Rule);
    assert_eq!(
        edited("---\n\nText\n", new(2, rule)),
        "***\n\nText\n\n---\n"
    );
    // Blocks without a closing line, once a block comes after them
    let text_after = || paragraph(vec![text("After")]);
    assert_eq!(
        edited("```\ncode\n", new(1, text_after())),
        "```\ncode\n```\n\nAfter\n"
    );
    assert_eq!(
        edited(":::toggle A\n\nText\n", new(1, text_after())),
        ":::toggle A\n\nText\n\n:::\n\nAfter\n"
    );
    // Indented code, once an item it would be in comes before it
    let item = node(EditKind::Item {
        list: ListKind::Bullet,
        number: None,
        task: None,
        attrs: None,
        anchor: None,
        children: vec![paragraph(vec![text("Item")])],
    });
    assert_eq!(
        edited("    code\n", new(0, item)),
        "- Item\n\n```\ncode\n```\n"
    );
}

#[test]
fn a_list_item_turned_into_text_right_after_another_stands_on_its_own() {
    // Backspace at the start of an item, whose paragraph would go on the one before it as a lazy line
    let original = "- One\n- Two\n";
    let document = parse(original);
    let two = document.blocks[1].children()[0].clone();
    let mut paragraph = EditNode::from_block(&two, EditBlock::keep);
    paragraph.span = Some(document.blocks[1].span);
    let edit = page(vec![
        EditBlock::keep(&document.blocks[0]),
        EditBlock::Node(Box::new(paragraph)),
    ]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(output.text, "- One\n\nTwo\n");
}

#[test]
fn an_items_attributes_stand_alone_before_a_first_block_that_takes_none() {
    let edit = page(vec![node(EditKind::Item {
        list: ListKind::Bullet,
        number: None,
        task: None,
        attrs: Some(EditAttrs {
            span: None,
            entries: vec![Attr::Pair {
                key: "color".into(),
                value: "red".into(),
            }],
        }),
        anchor: None,
        children: vec![node(EditKind::Code {
            info: String::new(),
            attrs: None,
            text: "code\n".into(),
            closed: true,
        })],
    })]);
    let output = save(&edit, "").expect("saves");
    assert_eq!(output.text, "- {color=red}\n\n  ```\n  code\n  ```\n");
    // The line they're on has a place, as it has read again
    assert_eq!(output.blocks[0].children.len(), 2);
}

#[test]
fn a_piece_of_text_kept_beside_a_changed_one_keeps_the_escape_it_starts_with() {
    let original = "`code`\\*starred*\n";
    let document = parse(original);
    let BlockKind::Paragraph { content, .. } = &document.blocks[0].kind else {
        panic!("not a paragraph");
    };
    let edit = page(vec![EditBlock::Node(Box::new(EditNode {
        span: Some(document.blocks[0].span),
        kind: EditKind::Paragraph {
            content: vec![
                text("text"),
                EditInline::Keep(Keep {
                    span: content[1].span,
                }),
            ],
            attrs: None,
            anchor: None,
        },
    }))]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(output.text, "text\\*starred*\n");
}

#[test]
fn what_a_save_refuses_is_written_plainly_with_the_rest_as_it_was() {
    let original = "First\n\n> Quote\n>\n> Linked\n\n* Last\n";
    let document = parse(original);
    let children = document.blocks[1].children();
    // A page link whose target can't be written, in a quote
    let link = inline(EditInlineKind::WikiLink {
        target: "a]]b".into(),
        heading: None,
        embed: false,
        children: vec![],
    });
    let edit = page(vec![
        EditBlock::keep(&document.blocks[0]),
        EditBlock::Node(Box::new(EditNode {
            span: Some(document.blocks[1].span),
            kind: EditKind::Quote {
                attrs: None,
                anchor: None,
                children: vec![
                    EditBlock::keep(&children[0]),
                    paragraph(vec![text("Linked to "), link]),
                ],
            },
        })),
        EditBlock::keep(&document.blocks[2]),
    ]);
    assert!(serialize(&edit, original).is_err());

    let output = serialize_plainly(&edit, original).expect("saves");
    assert_eq!(
        output.text,
        "First\n\n> Quote\n>\n> Linked to a]]b\n\n* Last\n"
    );
    check(original, &output.text, &output.changes).expect("passes the guard");
    assert!(output.is_plain);
    // The block's words have no place, since the page doesn't hold it as it is
    let places: Vec<bool> = output.blocks[1]
        .children
        .iter()
        .map(|place| place.span.is_some())
        .collect();
    assert_eq!(places, [true, false]);
    // What can be written is written as ever
    let same = serialize_plainly(&page(vec![EditBlock::keep(&document.blocks[0])]), original);
    assert!(!same.expect("saves").is_plain);
}

#[test]
fn a_divider_moved_to_the_top_is_not_read_as_frontmatter() {
    let original = "Intro\n\n---\n\nMiddle\n\n---\n";
    let document = parse(original);
    let edit = page(vec![
        EditBlock::keep(&document.blocks[1]),
        EditBlock::keep(&document.blocks[0]),
        EditBlock::keep(&document.blocks[2]),
        EditBlock::keep(&document.blocks[3]),
    ]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(output.text, "***\n\nIntro\n\nMiddle\n\n---\n");
    assert!(parse(&output.text).frontmatter.is_none());
}

#[test]
fn an_anchor_line_first_after_frontmatter_keeps_its_blank_line() {
    let edit = EditDocument {
        frontmatter: Some(kioku_markdown::EditFrontmatter::Yaml {
            yaml: "a: 1\n".into(),
        }),
        blocks: vec![node(EditKind::AnchorLine {
            text: "^fuses".into(),
        })],
    };
    let output = save(&edit, "").expect("saves");
    assert_eq!(output.text, "---\na: 1\n---\n\n^fuses\n");
    assert!(matches!(
        parse(&output.text).blocks[0].kind,
        BlockKind::AnchorLine { .. }
    ));
}

#[test]
fn a_divider_on_a_nested_bullets_marker_line_is_written_with_stars() {
    let item = |list: ListKind, children: Vec<EditBlock>| {
        node(EditKind::Item {
            list,
            number: None,
            task: None,
            attrs: None,
            anchor: None,
            children,
        })
    };
    let rule = item(ListKind::Bullet, vec![node(EditKind::Rule)]);
    let (written, document) = write(vec![item(ListKind::Ordered, vec![rule])]);
    // `1. - ---` would read as a divider of the whole line
    assert_eq!(written, "1. - ***\n");
    let BlockKind::Item { children, .. } = &document.blocks[0].kind else {
        panic!("an item");
    };
    assert!(matches!(&children[0].kind, BlockKind::Item { children, .. }
        if matches!(children[0].kind, BlockKind::Rule)));
}

#[test]
fn a_new_item_matches_its_neighbors() {
    let original = "* One\n* Two\n\n3) Three\n";
    let document = parse(original);
    let item = |list| {
        node(EditKind::Item {
            list,
            number: None,
            task: None,
            attrs: None,
            anchor: None,
            children: vec![paragraph(vec![text("New")])],
        })
    };
    let edit = page(vec![
        EditBlock::keep(&document.blocks[0]),
        item(ListKind::Bullet),
        EditBlock::keep(&document.blocks[1]),
        EditBlock::keep(&document.blocks[2]),
        item(ListKind::Ordered),
    ]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(output.text, "* One\n* New\n* Two\n\n3) Three\n4) New\n");
}

#[test]
fn toggling_a_to_do_changes_its_checkbox_only() {
    let original = "- [ ]  Pack  {color=red}\n";
    let document = parse(original);
    let mut item = EditNode::from_block(&document.blocks[0], EditBlock::keep);
    if let EditKind::Item { task, .. } = &mut item.kind {
        *task = Some(true);
    }
    let output = save(&page(vec![EditBlock::Node(Box::new(item))]), original).expect("saves");
    assert_eq!(output.text, "- [x]  Pack  {color=red}\n");
}

#[test]
fn the_payload_reads_from_json() {
    let original = "# Plans\n\nPack the tent\n";
    let edit: EditDocument = serde_json::from_str(
        r#"{
            "blocks": [
                {"span": [0, 7]},
                {"type": "paragraph", "span": [9, 22], "content": [
                    {"span": [9, 22], "type": "text", "text": "Pack the stove"}
                ]},
                {"type": "item", "list": "bullet", "task": false, "children": [
                    {"type": "paragraph", "content": [{"type": "text", "text": "New to-do"}]}
                ]}
            ]
        }"#,
    )
    .expect("a payload");
    let output = serialize(&edit, original).expect("serializes");
    assert_eq!(
        output.text,
        "# Plans\n\nPack the stove\n\n- [ ] New to-do\n"
    );
    assert_eq!(
        serde_json::to_value(&output.blocks).expect("json"),
        serde_json::json!([
            {"span": [0, 7]},
            {"span": [9, 23]},
            {"span": [25, 40], "children": [{"span": [31, 40]}]}
        ])
    );
    check(original, &output.text, &output.changes).expect("passes the guard");
    // A span that ends before it starts doesn't read
    let error = serde_json::from_str::<EditDocument>(r#"{"blocks": [{"span": [7, 0]}]}"#)
        .expect_err("a backwards span");
    assert!(
        error.to_string().contains("ends before it starts"),
        "{error}"
    );
    // A written node's error names what's wrong with it
    let error = serde_json::from_str::<EditDocument>(r#"{"blocks": [{"type": "paragraph"}]}"#)
        .expect_err("a paragraph without content");
    assert!(
        error.to_string().contains("missing field `content`"),
        "{error}"
    );
}

#[test]
fn unwritable_nodes_are_refused() {
    let link = |target: &str| {
        paragraph(vec![inline(EditInlineKind::WikiLink {
            target: target.into(),
            heading: None,
            embed: false,
            children: vec![],
        })])
    };
    let unwritable = |edit: EditDocument| match serialize(&edit, "") {
        Err(SaveError::Serialize(SerializeError::Unwritable(what))) => what,
        other => panic!("not refused as unwritable: {other:?}"),
    };
    assert_eq!(
        unwritable(page(vec![link("a]]b")])),
        Unwritable::PageLinkTarget {
            target: "a]]b".into()
        }
    );
    let wide_row = node(EditKind::Table {
        align: vec![Align::None],
        rows: vec![
            EditRow::Row {
                span: None,
                cells: vec![EditCell {
                    span: None,
                    content: vec![text("a")],
                }],
            },
            EditRow::Row {
                span: None,
                cells: vec![
                    EditCell {
                        span: None,
                        content: vec![text("1")],
                    };
                    2
                ],
            },
        ],
    });
    assert_eq!(
        unwritable(page(vec![wide_row])),
        Unwritable::TableRowTooWide {
            cells: 2,
            columns: 1
        }
    );
}

// MARK: - The write guard

/// A save of one new paragraph after the first of two, and the guard's verdict on texts a broken serializer
/// might write instead
#[test]
fn the_guard_refuses_what_a_broken_serializer_writes() {
    let original =
        "First paragraph\n\nKept paragraph\n\n[ref]: https://example.com\n\nA [link][ref]\n";
    let good =
        "First paragraph\n\nNew\n\nKept paragraph\n\n[ref]: https://example.com\n\nA [link][ref]\n";
    // The new paragraph replaces nothing: an insertion after the first paragraph's blank line
    let changes = |output: &str| {
        let inserted = output.len() - original.len();
        vec![Change {
            original: Span::new(17, 17),
            output: Span::new(17, 17 + inserted),
        }]
    };
    check(original, good, &changes(good)).expect("a good save passes");

    // Without the blank line, the kept paragraph joins the new one
    let joined =
        "First paragraph\n\nNew\nKept paragraph\n\n[ref]: https://example.com\n\nA [link][ref]\n";
    let broken = changes(joined);
    let error = check(original, joined, &broken).expect_err("joining blocks is refused");
    assert_eq!(error.line, 3);
    assert_eq!(
        error.kind,
        GuardErrorKind::BlockJoined {
            block: BlockName::Paragraph
        }
    );

    // A change outside the changed ranges is refused even when it parses
    let sneaky = good.replace("Kept paragraph", "Kept paragraxh");
    let error = check(original, &sneaky, &changes(&sneaky)).expect_err("hidden bytes are refused");
    assert_eq!(error.kind, GuardErrorKind::BytesChanged, "{error}");

    // A paragraph line right before a definition swallows it, so the kept link that uses it breaks
    let lost = original.replace("[ref]:", "New\n[ref]:");
    let at = original.find("[ref]:").expect("the definition");
    let lost_changes = vec![Change {
        original: Span::new(at, at),
        output: Span::new(at, at + 4),
    }];
    assert!(check(original, &lost, &lost_changes).is_err(), "{lost}");
}

#[test]
fn the_guard_refuses_a_change_that_ends_inside_a_character() {
    // A broken serializer says the first three bytes changed, which ends inside the "ü", and changes "Zwei" too
    let original = "Grüße\n\nZwei\n";
    let output = "Grüße\n\nDrei\n";
    let broken = vec![Change {
        original: Span::new(0, 3),
        output: Span::new(0, 3),
    }];
    let error = check(original, output, &broken).expect_err("is refused, not a panic");
    assert_eq!((error.span.start, error.line), (3, 1));
}

#[test]
fn a_new_last_block_in_a_toggle_passes_the_guard() {
    // The change starts at the toggle's end, which counts as touching it
    let original = ":::toggle A\nOne\n:::\n\nAfter\n";
    let document = parse(original);
    let mut toggle = EditNode::from_block(&document.blocks[0], EditBlock::keep);
    if let EditKind::Container { children, .. } = &mut toggle.kind {
        children.push(paragraph(vec![text("Two")]));
    }
    let edit = page(vec![
        EditBlock::Node(Box::new(toggle)),
        EditBlock::keep(&document.blocks[1]),
    ]);
    let output = save(&edit, original).expect("saves");
    assert_eq!(output.text, ":::toggle A\nOne\n\nTwo\n:::\n\nAfter\n");
    assert_eq!(
        meaning(&parse(&output.text)).as_array().map(Vec::len),
        Some(2)
    );
}

#[test]
fn underline_is_written_as_html_u_and_reads_back() {
    let (written, document) = write(vec![paragraph(vec![
        text("a "),
        inline(EditInlineKind::Underline {
            children: vec![
                text("line "),
                inline(EditInlineKind::Strong {
                    children: vec![text("bold")],
                }),
            ],
        }),
        text(" </u> after"),
    ])]);
    assert_eq!(written, "a <u>line **bold**</u> \\</u> after\n");
    let BlockKind::Paragraph { content, .. } = &document.blocks[0].kind else {
        panic!("not a paragraph");
    };
    assert!(matches!(
        &content[1].kind,
        InlineKind::Underline { children } if children.len() == 2
    ));
    assert_eq!(first_text(&document), "a line bold </u> after");
}

#[test]
fn underline_pairs_its_tags_and_keeps_a_lone_tag_as_html() {
    let original = "<u>one [two]{color=red}</u> and <U>three</U>, <u>open and `</u>`\n";
    let document = parse(original);
    let BlockKind::Paragraph { content, .. } = &document.blocks[0].kind else {
        panic!("not a paragraph");
    };
    let kinds: Vec<&str> = content
        .iter()
        .map(|node| match &node.kind {
            InlineKind::Underline { .. } => "underline",
            InlineKind::Html { .. } => "html",
            InlineKind::Code { .. } => "code",
            _ => "other",
        })
        .collect();
    assert_eq!(
        kinds,
        [
            "underline",
            "other",
            "underline",
            "other",
            "html",
            "other",
            "code"
        ]
    );
    let InlineKind::Underline { children } = &content[0].kind else {
        panic!("not an underline");
    };
    assert!(matches!(children[1].kind, InlineKind::Span { .. }));
    let untouched = save(&EditDocument::untouched(&document), original).expect("saves");
    assert_eq!(untouched.text, original);
}

#[test]
fn a_block_naming_the_origin_of_the_block_it_is_in_is_refused_before_anything_is_written() {
    // A paragraph turned into a to-do, sent as if both the to-do and its line were read from the paragraph
    let original = "Notes\n\n/todo\n";
    let todo = EditBlock::Node(Box::new(EditNode {
        span: Some(Span::new(7, 12)),
        kind: EditKind::Item {
            list: ListKind::Bullet,
            number: None,
            task: Some(false),
            attrs: None,
            anchor: None,
            children: vec![EditBlock::Node(Box::new(EditNode {
                span: Some(Span::new(7, 12)),
                kind: EditKind::Paragraph {
                    content: Vec::new(),
                    attrs: None,
                    anchor: None,
                },
            }))],
        },
    }));
    let edit = page(vec![
        EditBlock::Keep(Keep {
            span: Span::new(0, 5),
        }),
        todo,
    ]);
    let nested = SerializeError::NestedOrigin {
        span: Span::new(7, 12),
    };
    assert_eq!(
        serialize(&edit, original),
        Err(SaveError::Serialize(nested.clone()))
    );
    assert_eq!(serialize_unchecked(&edit, original), Err(nested));
}

#[test]
fn a_new_to_do_of_an_empty_line_is_written_as_an_empty_to_do() {
    let todo = node(EditKind::Item {
        list: ListKind::Bullet,
        number: None,
        task: Some(false),
        attrs: None,
        anchor: None,
        children: vec![paragraph(Vec::new())],
    });
    let edit = page(vec![
        EditBlock::Keep(Keep {
            span: Span::new(0, 5),
        }),
        todo,
    ]);
    let output = save(&edit, "Notes\n").expect("saves");
    assert_eq!(output.text, "Notes\n\n- [ ]\n");
    support::placed_match(&output).expect("spans match the parse");
}
