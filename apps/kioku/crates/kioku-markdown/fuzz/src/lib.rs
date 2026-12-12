//! The properties the fuzz targets hold, each a panic when it breaks:
//!
//! - [`parsed`]: any text parses, and every span of the tree lies within it on character boundaries
//! - [`round_trip`]: kept, a page comes back byte for byte, and written out with origins it passes the write guard
//! - [`edited`]: an edit tree made from the page and arbitrary bytes, with blocks dropped, moved, wrapped, new and
//!   kept by arbitrary spans, is written or refused without a panic, and what is written passes the guard

use kioku_markdown::{
    check, edit_from_json, extract, outline, parse, search_text, serialize, serialize_plainly,
    serialize_unchecked, Document, EditBlock, EditDocument, EditInline, EditInlineKind,
    EditInlineNode, EditKind, EditNode, Keep, ListKind, SaveError, SerializeError, Span,
};
use serde_json::Value;

/// The page parsed, with every span checked and the readers that walk the tree run over it
pub fn parsed(text: &str) -> Document {
    let document = parse(text);
    let tree = serde_json::to_value(&document).expect("a tree writes as JSON");
    spans_within(&tree, text);
    let _ = (
        extract(&document),
        outline(&document),
        search_text(&document),
    );
    document
}

fn spans_within(value: &Value, text: &str) {
    match value {
        Value::Object(map) => {
            for (key, value) in map {
                if key == "span" {
                    if let Some([start, end]) = value.as_array().map(Vec::as_slice) {
                        let (start, end) = (start.as_u64().unwrap() as usize, end.as_u64().unwrap() as usize);
                        assert!(
                            start <= end && text.get(start..end).is_some(),
                            "the span {start}..{end} isn't within the text"
                        );
                    }
                }
                spans_within(value, text);
            }
        }
        Value::Array(values) => values.iter().for_each(|v| spans_within(v, text)),
        _ => {}
    }
}

pub fn round_trip(text: &str) {
    let document = parsed(text);
    let kept = serialize(&EditDocument::untouched(&document), text).expect("a kept page saves");
    assert_eq!(kept.text, text, "a kept page changed");
    assert!(kept.changes.is_empty(), "a kept page has changes");
    let written = EditDocument {
        frontmatter: EditDocument::untouched(&document).frontmatter,
        blocks: document.blocks.iter().map(EditBlock::written).collect(),
    };
    match serialize_unchecked(&written, text) {
        Ok(output) => {
            if let Err(error) = check(text, &output.text, &output.changes) {
                panic!("written with origins, the guard refuses it: {error}");
            }
        }
        Err(SerializeError::Unwritable(_)) => {}
        Err(error) => panic!("written with origins: {error}"),
    }
}

/// `data`: the page, then a `0xff` byte, which UTF-8 never holds, and the bytes that pick the edits, so any page is a
/// seed
pub fn edited(data: &[u8]) {
    let (page, picks) = match data.iter().position(|&b| b == 0xff) {
        Some(at) => (&data[..at], &data[at + 1..]),
        None => (data, &[][..]),
    };
    let Ok(text) = std::str::from_utf8(page) else {
        return;
    };
    let document = parsed(text);
    let mut bytes = Bytes(picks);
    let mut edit = EditDocument::untouched(&document);
    // Some blocks written out from the start, the rest kept
    for (block, read) in edit.blocks.iter_mut().zip(&document.blocks) {
        if bytes.next() % 2 == 0 {
            *block = EditBlock::written(read);
        }
    }
    while !bytes.0.is_empty() {
        edit_blocks(&mut edit.blocks, &mut bytes, 0);
    }
    let json = serde_json::to_string(&edit).expect("an edit tree writes as JSON");
    let read: EditDocument = edit_from_json(&json).expect("an edit tree reads back from JSON");
    assert_eq!(read, edit, "an edit tree changed through JSON");
    match serialize(&edit, text) {
        Ok(output) => {
            assert!(check(text, &output.text, &output.changes).is_ok(), "the guard refuses a save it passed");
        }
        Err(SaveError::Refused(_)) => {
            // A refused save is written plainly, as the editor asks for then, also without a panic
            let _ = serialize_plainly(&edit, text);
        }
        Err(_) => {}
    }
}

struct Bytes<'a>(&'a [u8]);

impl Bytes<'_> {
    fn next(&mut self) -> u8 {
        let Some((&first, rest)) = self.0.split_first() else {
            return 0;
        };
        self.0 = rest;
        first
    }

    fn below(&mut self, n: usize) -> usize {
        if n == 0 {
            return 0;
        }
        usize::from(self.next()) % n
    }

    fn offset(&mut self) -> usize {
        usize::from(u16::from_le_bytes([self.next(), self.next()]))
    }

    fn text(&mut self) -> String {
        let len = self.below(16);
        let (taken, rest) = self.0.split_at(len.min(self.0.len()));
        self.0 = rest;
        String::from_utf8_lossy(taken).into_owned()
    }
}

/// One edit of `blocks` or of the blocks in one of them
fn edit_blocks(blocks: &mut Vec<EditBlock>, bytes: &mut Bytes, depth: usize) {
    let at = bytes.below(blocks.len() + 1);
    match bytes.next() % 8 {
        0 if at < blocks.len() => {
            blocks.remove(at);
        }
        1 if at < blocks.len() => {
            let block = blocks.remove(at);
            let to = bytes.below(blocks.len() + 1);
            blocks.insert(to, block);
        }
        2 => {
            let start = bytes.offset();
            let span = Span::new(start, start + bytes.below(64));
            blocks.insert(at, EditBlock::Keep(Keep { span }));
        }
        3 => {
            let text = bytes.text();
            blocks.insert(at, paragraph(text));
        }
        4 if at < blocks.len() => {
            let inner = blocks.remove(at);
            let kind = match bytes.next() % 3 {
                0 => EditKind::Item {
                    list: if bytes.next() % 2 == 0 { ListKind::Bullet } else { ListKind::Ordered },
                    number: None,
                    task: None,
                    attrs: None,
                    anchor: None,
                    children: vec![inner],
                },
                1 => EditKind::Quote {
                    attrs: None,
                    anchor: None,
                    children: vec![inner],
                },
                _ => EditKind::Container {
                    name: "toggle".into(),
                    title: None,
                    attrs: None,
                    anchor: None,
                    closed: bytes.next() % 2 == 0,
                    children: vec![inner],
                },
            };
            blocks.insert(at, EditBlock::Node(Box::new(EditNode { span: None, kind })));
        }
        5 if at < blocks.len() => {
            // Its children lifted out after it
            if let EditBlock::Node(node) = &mut blocks[at] {
                let children = match &mut node.kind {
                    EditKind::Item { children, .. }
                    | EditKind::Quote { children, .. }
                    | EditKind::Callout { children, .. }
                    | EditKind::Container { children, .. } => std::mem::take(children),
                    _ => Vec::new(),
                };
                for (i, child) in children.into_iter().enumerate() {
                    blocks.insert(at + 1 + i, child);
                }
            }
        }
        6 if at < blocks.len() => {
            // A word added to its text
            if let EditBlock::Node(node) = &mut blocks[at] {
                if let EditKind::Paragraph { content, .. } | EditKind::Heading { content, .. } = &mut node.kind {
                    let to = bytes.below(content.len() + 1);
                    content.insert(to, text(bytes.text()));
                }
            }
        }
        7 if at < blocks.len() && depth < 8 => {
            if let EditBlock::Node(node) = &mut blocks[at] {
                if let EditKind::Item { children, .. }
                | EditKind::Quote { children, .. }
                | EditKind::Callout { children, .. }
                | EditKind::Container { children, .. } = &mut node.kind
                {
                    edit_blocks(children, bytes, depth + 1);
                }
            }
        }
        _ => {}
    }
}

fn paragraph(text: String) -> EditBlock {
    EditBlock::Node(Box::new(EditNode {
        span: None,
        kind: EditKind::Paragraph {
            content: vec![self::text(text)],
            attrs: None,
            anchor: None,
        },
    }))
}

fn text(text: String) -> EditInline {
    EditInline::Node(Box::new(EditInlineNode {
        span: None,
        kind: EditInlineKind::Text { text },
    }))
}
