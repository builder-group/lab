//! Empty lines, the spec's section 2.2: where blank lines read as one, and what an edit beside one writes. The fuzz
//! tests edit random pages around them.

mod support;

use kioku_markdown::{
    parse, walk, Block, BlockKind, EditBlock, EditDocument, EditInline, EditInlineKind,
    EditInlineNode, EditKind, EditNode, Span,
};
use support::{save, untouched};

/// A page's blocks in a line: an empty line as `_`, an item's blocks after `-`, a holder's in brackets, and any other
/// block's first character
fn outline(text: &str) -> String {
    fn push(blocks: &[Block], text: &str, out: &mut String) {
        for block in blocks {
            match &block.kind {
                BlockKind::Item { number, .. } => {
                    out.push_str(&number.map_or("-".into(), |number| number.to_string()));
                    push(block.children(), text, out);
                }
                BlockKind::Quote { .. }
                | BlockKind::Callout { .. }
                | BlockKind::Container { .. } => {
                    out.push('[');
                    push(block.children(), text, out);
                    out.push(']');
                }
                _ if block.is_empty_line() => out.push('_'),
                _ => out.extend(block.span.of(text).chars().next()),
            }
        }
    }
    let mut out = String::new();
    push(&parse(text).blocks, text, &mut out);
    out
}

#[test]
fn blank_lines_read_as_empty_lines_past_the_first() {
    for (text, expected) in [
        ("A\n\nB\n", "AB"),
        ("A\n\n\n\nB\n", "A__B"),
        ("A\r\n\r\n\r\nB\r\n", "A_B"),
        ("A\n  \n\t\nB\n", "A_B"),
        // A page's start and its end
        ("\nA\n", "A"),
        ("\n\nA\n\n\n", "_A"),
        ("\u{feff}\n\nA\n", "_A"),
        ("---\nT: 1\n---\n\n\nA\n", "_A"),
        ("\n\n---\n", "_-"),
        // Holders
        (":::toggle T\n\n\nA\n\n\nB\n\n\n:::\n", "[_A_B]"),
        ("> A\n>\n> \n> B\n>\n>\n", "[A_B]"),
        (">\n>\n> A\n", "[A]"),
        ("> [!note] T\n>\n>\n> A\n", "[A]"),
        ("- A\n\n\n  B\n", "-A_B"),
        ("-\n\n\n  B\n", "-_B"),
        ("- > - A\n  >\n  >\n  >   B\n", "-[-A_B]"),
        // Lists
        ("- A\n- B\n\n\n- C\n", "-A-B_-C"),
        ("- A\n  - B\n\n\n- C\n", "-A-B_-C"),
        ("1. A\n2. B\n\n\n5. C\n", "1A2B_5C"),
        // Lines that aren't blank, or belong to a block
        ("A\n\n[r]: /u\n\n\nB\n", "A[_B"),
        ("```\nA\n\n\n\nB\n```\n", "`"),
        ("<!--\n\n\n\n-->\n\n\nB\n", "<_B"),
    ] {
        assert_eq!(outline(text), expected, "{text:?}");
    }
}

#[test]
fn empty_lines_between_items_part_their_list() {
    let text = "1. A\n2. B\n\n\n4. C\n\n   D\n5. E\n";
    let lists: Vec<_> = parse(text)
        .blocks
        .iter()
        .filter_map(|block| match &block.kind {
            BlockKind::Item { list, .. } => Some((list.span.of(text), list.start, list.tight)),
            _ => None,
        })
        .collect();
    let (first, second) = ("1. A\n2. B", "4. C\n\n   D\n5. E");
    assert_eq!(
        lists,
        [
            (first, Some(1), true),
            (first, Some(1), true),
            (second, Some(4), false),
            (second, Some(4), false),
        ]
    );
}

#[test]
fn a_heading_after_empty_lines_is_the_pages_title() {
    let title = parse("\n\n\n# Lisbon\n\nA\n").leading_heading;
    assert_eq!(title.map(|title| title.text), Some("Lisbon".to_string()));
}

/// What to do with the page's block at a place, or an empty line's, counted from 0 in the order the blocks are read
enum Edit {
    /// Adds an empty line before it
    Before,
    /// Adds an empty line after it
    After,
    Delete,
    /// Empties it
    Clear,
    Type,
}

/// Saves an edit of one block of a page, and checks that the edit kept every other block
fn edit(text: &str, at: usize, how: &Edit) -> String {
    fn paragraph(span: Option<Span>, words: &str) -> EditBlock {
        let text = EditInlineNode {
            span: None,
            kind: EditInlineKind::Text { text: words.into() },
        };
        let content = match words {
            "" => Vec::new(),
            _ => vec![EditInline::Node(Box::new(text))],
        };
        EditBlock::Node(Box::new(EditNode {
            span,
            kind: EditKind::Paragraph {
                content,
                attrs: None,
                anchor: None,
            },
        }))
    }
    fn edited(blocks: &[Block], target: Span, how: &Edit) -> Vec<EditBlock> {
        let mut out = Vec::new();
        for block in blocks {
            if block.span == target {
                match how {
                    Edit::Before => out.extend([paragraph(None, ""), EditBlock::keep(block)]),
                    Edit::After => out.extend([EditBlock::keep(block), paragraph(None, "")]),
                    Edit::Delete => {}
                    Edit::Clear => out.push(paragraph(Some(target), "")),
                    Edit::Type => out.push(paragraph(Some(target), "X")),
                }
                continue;
            }
            let mut node = EditNode::from_block(block, EditBlock::keep);
            match &mut node.kind {
                EditKind::Item { children, .. }
                | EditKind::Quote { children, .. }
                | EditKind::Callout { children, .. }
                | EditKind::Container { children, .. } => {
                    *children = edited(block.children(), target, how);
                    out.push(EditBlock::Node(Box::new(node)));
                }
                _ => out.push(EditBlock::keep(block)),
            }
        }
        out
    }
    let document = parse(text);
    let target = walk(&document.blocks).nth(at).expect("a block").span;
    let edit = EditDocument {
        blocks: edited(&document.blocks, target, how),
        ..untouched(&document)
    };
    save(&edit, text).expect("saves").text
}

#[test]
fn an_edit_writes_its_empty_lines_and_keeps_the_others() {
    use Edit::{After, Before, Clear, Delete, Type};
    for (text, at, how, expected) in [
        ("A\n\nB\n", 1, Before, "A\n\n\nB\n"),
        ("A\r\n\r\nB\r\n", 1, Before, "A\r\n\r\n\r\nB\r\n"),
        ("A\n\n\nB\n", 2, Before, "A\n\n\n\nB\n"),
        // A kept separator's spaces go and stay with its line
        ("A\n\t\n  \n\nB\n", 1, Delete, "A\n\t\n\nB\n"),
        ("A\n\n\nB\n", 1, Type, "A\n\nX\n\nB\n"),
        ("A\n\nB\n\nC\n", 1, Clear, "A\n\n\nC\n"),
        ("A\n\nB\n", 0, Delete, "B\n"),
        // The start and end of a page
        ("A\n", 0, Before, "\n\nA\n"),
        ("---\nT: 1\n---\nA\n", 0, Before, "---\nT: 1\n---\n\n\nA\n"),
        ("\n\nA\n", 0, Delete, "\nA\n"),
        ("---\n\nA\n", 0, Before, "\n\n---\n\nA\n"),
        ("A\n\nB\n", 1, After, "A\n\nB\n"),
        ("A\n\n\nB\n", 2, Delete, "A\n"),
        // Holders
        (
            ":::toggle T\n\nA\n\n:::\n",
            1,
            Before,
            ":::toggle T\n\n\nA\n\n:::\n",
        ),
        (
            ":::toggle T\n:::\n\nB\n",
            1,
            Before,
            ":::toggle T\n:::\n\n\nB\n",
        ),
        (
            ":::toggle T\nA\n:::\n",
            1,
            Before,
            ":::toggle T\n\n\nA\n:::\n",
        ),
        ("> A\n>\n> B\n", 2, Before, "> A\n>\n>\n> B\n"),
        ("> A\n>\n>\n> B\n", 2, Delete, "> A\n>\n> B\n"),
        ("> A\n", 1, Before, "> A\n"),
        ("> - A\n>   - B\n", 4, After, "> - A\n>   - B\n"),
        // Lists: an empty line between two items parts them, and they are one again without it
        ("- A\n- B\n", 2, Before, "- A\n\n\n- B\n"),
        ("- A\n\n\n- B\n", 2, Delete, "- A\n\n- B\n"),
        ("- A\n\n\n- B\n", 2, Type, "- A\n\nX\n\n- B\n"),
        ("1. A\n2. B\n", 2, Before, "1. A\n\n\n2. B\n"),
        ("1. A\n\n\n1. B\n", 2, Delete, "1. A\n\n1. B\n"),
        ("- A\n\n  B\n", 2, Before, "- A\n\n\n  B\n"),
        ("- A\n", 1, Before, "- A\n"),
        ("> - A\n>\n>   > B\n", 3, Before, "> - A\n>\n>\n>   > B\n"),
    ] {
        let how_name = match how {
            Before => "before",
            After => "after",
            Delete => "delete",
            Clear => "clear",
            Type => "type",
        };
        let written = edit(text, at, &how);
        assert_eq!(written, expected, "{how_name} {at} in {text:?}");
    }
}

#[test]
fn a_moved_block_takes_no_empty_line_along() {
    let text = "A\n\n\nB\n\nC\n";
    let mut edit = untouched(&parse(text));
    edit.blocks.rotate_left(1);
    assert_eq!(save(&edit, text).expect("saves").text, "\n\nB\n\nC\n\nA\n");
}

#[test]
fn a_paragraph_of_spaces_and_line_breaks_is_an_empty_line() {
    for content in [
        r#"{"type": "line_break"}"#,
        r#"{"type": "text", "text": "  "}, {"type": "soft_break"}"#,
        r#"{"type": "strong", "children": [{"type": "text", "text": " "}]}"#,
    ] {
        let payload = format!(
            r#"{{"blocks": [{{"span": [0, 1]}}, {{"type": "paragraph", "content": [{content}]}}, {{"span": [3, 4]}}]}}"#
        );
        let edit: EditDocument = serde_json::from_str(&payload).expect("a payload");
        assert_eq!(
            save(&edit, "A\n\nB\n").expect("saves").text,
            "A\n\n\nB\n",
            "{content}"
        );
    }
}
