//! Plain text whose only syntax is date mentions and page links, such as a text property's value in frontmatter.
//! Markdown's other characters are the text's own there, so `C:\temp`, `*` and `_` mean themselves. A backslash
//! right before text that would read as a mention or a link makes it text, as in Markdown; a pair of backslashes
//! there is one. Backslashes anywhere else are the text's own.

use crate::ast::{Inline, InlineKind, Span};
use crate::date;
use crate::edit::{EditInline, EditInlineKind, EditInlineNode};
use crate::error::{NodeKind, SerializeError, Unwritable};
use crate::parse::parse_inline;
use crate::serialize::serialize_inline;

/// The inline nodes of plain `text`: its date mentions and page links, and the text between them as it is, with the
/// backslashes read that keep text from reading as one
///
/// ```
/// use kioku_markdown::{parse_plain, InlineKind};
///
/// let nodes = parse_plain(r"Call *Ana* on @2026-12-02, see [[Trip]], not \[[Plan]]");
/// assert!(matches!(&nodes[0].kind, InlineKind::Text { text } if text == "Call *Ana* on "));
/// assert!(matches!(&nodes[1].kind, InlineKind::Date { value, .. } if value == "2026-12-02"));
/// assert!(matches!(&nodes[3].kind, InlineKind::WikiLink { target, .. } if target == "Trip"));
/// assert!(matches!(&nodes[4].kind, InlineKind::Text { text } if text == ", not [[Plan]]"));
/// ```
#[must_use]
pub fn parse_plain(text: &str) -> Vec<Inline> {
    let mut out = Vec::new();
    // The text read since the last node, which differs from its source where that has escapes
    let mut run = String::new();
    let mut run_start = 0;
    let mut at = 0;
    while let Some(found) = next(text, at) {
        run.push_str(&text[at..found.start - found.slashes]);
        run.push_str(&text[found.start - found.slashes / 2..found.start]);
        at = found.start;
        if found.is_escaped() {
            at += found.opening();
            run.push_str(&text[found.start..at]);
            continue;
        }
        out.extend(text_node(&mut run, run_start, found.start));
        out.push(Inline {
            span: Span::new(found.start, found.end),
            kind: found.kind,
        });
        at = found.end;
        run_start = at;
    }
    run.push_str(&text[at..]);
    out.extend(text_node(&mut run, run_start, text.len()));
    out
}

fn text_node(run: &mut String, start: usize, end: usize) -> Option<Inline> {
    (!run.is_empty()).then(|| Inline {
        span: Span::new(start, end),
        kind: InlineKind::Text {
            text: std::mem::take(run),
        },
    })
}

/// Plain text holding `content`, text, date mentions and page links, written so that [`parse_plain`] reads it back
///
/// ```
/// use kioku_markdown::{serialize_plain, EditInline};
///
/// let content: Vec<EditInline> = serde_json::from_str(
///     r#"[{"type": "text", "text": "*Not* [[Plan]] but "},
///         {"type": "wiki_link", "target": "Trip", "children": []}]"#,
/// )?;
/// assert_eq!(serialize_plain(&content)?, r"*Not* \[[Plan]] but [[Trip]]");
/// # Ok::<(), Box<dyn std::error::Error>>(())
/// ```
///
/// # Errors
///
/// A [`SerializeError`] when the content holds a node plain text has no form for, such as emphasis, or a mention or
/// link that wouldn't read as one where it is, such as a mention right after a letter.
pub fn serialize_plain(content: &[EditInline]) -> Result<String, SerializeError> {
    // The text with no escapes, and where the mentions and links are in it
    let mut plain = String::new();
    let mut nodes: Vec<(Span, &EditInlineNode)> = Vec::new();
    for item in content {
        let node = match item {
            EditInline::Node(node) => node,
            EditInline::Keep(keep) => {
                return Err(SerializeError::UnknownSpan {
                    node: NodeKind::Inline,
                    span: keep.span,
                })
            }
        };
        let start = plain.len();
        match &node.kind {
            EditInlineKind::Text { text } => plain.push_str(text),
            EditInlineKind::Date { .. } | EditInlineKind::WikiLink { embed: false, .. } => {
                plain.push_str(&serialize_inline(std::slice::from_ref(item))?);
                nodes.push((Span::new(start, plain.len()), node));
            }
            _ => return Err(Unwritable::InlineInPlain.into()),
        }
    }
    let mut nodes = nodes.into_iter().peekable();
    let mut out = String::with_capacity(plain.len());
    let mut at = 0;
    while let Some(found) = next(&plain, at) {
        let is_date = matches!(found.kind, InlineKind::Date { .. });
        let is_node = nodes
            .peek()
            .is_some_and(|(span, _)| *span == Span::new(found.start, found.end));
        out.push_str(&plain[at..found.start]);
        // Backslashes right before it read in pairs. One before a mention's `@` keeps it text, however many they are
        out.push_str(&plain[found.start - found.slashes..found.start]);
        if !is_node && (found.slashes == 0 || !is_date) {
            out.push('\\');
        }
        if is_node && found.slashes > 0 && is_date {
            break;
        }
        at = found.start
            + match is_node {
                true => found.end - found.start,
                false => found.opening(),
            };
        if is_node {
            nodes.next();
        }
        out.push_str(&plain[found.start..at]);
    }
    if let Some((_, node)) = nodes.next() {
        return Err(unreadable(&node.kind));
    }
    out.push_str(&plain[at..]);
    Ok(out)
}

/// The error of a mention or link that wouldn't read as one where it is
fn unreadable(kind: &EditInlineKind) -> SerializeError {
    match kind {
        EditInlineKind::Date { start, end } => Unwritable::DateMention {
            value: date::mention_value(start.as_deref(), end.as_deref()),
        },
        EditInlineKind::WikiLink { target, .. } => Unwritable::PageLinkTarget {
            target: target.clone(),
        },
        _ => Unwritable::InlineInPlain,
    }
    .into()
}

/// What reads as a date mention or a page link unless the backslashes right before it make it text
struct Found {
    slashes: usize,
    start: usize,
    end: usize,
    kind: InlineKind,
}

impl Found {
    /// Whether it is text: a link after an odd backslash, and a mention after any, as none starts a word there
    fn is_escaped(&self) -> bool {
        match self.kind {
            InlineKind::Date { .. } => self.slashes > 0,
            _ => self.slashes % 2 == 1,
        }
    }

    /// The length of its `@` or `[[`, after which text that isn't it goes on
    fn opening(&self) -> usize {
        match self.kind {
            InlineKind::Date { .. } => 1,
            _ => 2,
        }
    }
}

/// The first mention or link of `text` from `from` on, also one that backslashes make text
fn next(text: &str, from: usize) -> Option<Found> {
    let mut at = from;
    while let Some(found) = text[at..].find(['@', '[']) {
        let start = at + found;
        let slashes = text[from..start]
            .bytes()
            .rev()
            .take_while(|b| *b == b'\\')
            .count();
        let read = match text.as_bytes()[start] {
            b'@' => mention(text, start, slashes > 0),
            _ => link(&text[start..]),
        };
        if let Some((len, kind)) = read {
            return Some(Found {
                slashes,
                start,
                end: start + len,
                kind,
            });
        }
        at = start + 1;
    }
    None
}

fn mention(text: &str, start: usize, is_after_slash: bool) -> Option<(usize, InlineKind)> {
    let before = match is_after_slash {
        true => None,
        false => text[..start].chars().next_back(),
    };
    let mention = date::mention_at(text, start, before)?;
    let kind = InlineKind::Date {
        value: mention.value,
        start: mention.start,
        end: mention.end,
    };
    Some((mention.len, kind))
}

/// The page link `text` starts with. Of three brackets the inner two are the link's.
fn link(text: &str) -> Option<(usize, InlineKind)> {
    if !text.starts_with("[[") || text.starts_with("[[[") {
        return None;
    }
    let len = text.find("]]")? + 2;
    let source = &text[..len];
    if source[2..].contains("[[") || source.contains(['\n', '\r']) {
        return None;
    }
    let mut nodes = parse_inline(source);
    let kind = nodes.pop()?.kind;
    let is_link = matches!(&kind, InlineKind::WikiLink { target, embed: false, .. } if !target.trim().is_empty());
    (is_link && nodes.is_empty()).then_some((len, kind))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What plain text reads as: `@` before a mention's value, a link as `<target>`, its label after `|`
    fn read(text: &str) -> Vec<String> {
        parse_plain(text)
            .into_iter()
            .map(|node| match node.kind {
                InlineKind::Text { text } => text,
                InlineKind::Date { value, .. } => format!("@{value}"),
                InlineKind::WikiLink {
                    target, children, ..
                } => format!("<{target}|{}>", crate::plain_text(&children)),
                other => format!("{other:?}"),
            })
            .collect()
    }

    /// `text`'s nodes as the editor hands them back
    fn edited(text: &str) -> Vec<EditInline> {
        let nodes = serde_json::to_value(parse_plain(text)).unwrap();
        let mut nodes = nodes.as_array().unwrap().clone();
        for node in &mut nodes {
            let node = node.as_object_mut().unwrap();
            node.remove("span");
            for child in node
                .get_mut("children")
                .and_then(|children| children.as_array_mut())
                .into_iter()
                .flatten()
            {
                child.as_object_mut().unwrap().remove("span");
            }
        }
        serde_json::from_value(nodes.into()).unwrap()
    }

    fn text(text: &str) -> EditInline {
        EditInline::Node(Box::new(EditInlineNode {
            span: None,
            kind: EditInlineKind::Text {
                text: text.to_string(),
            },
        }))
    }

    #[test]
    fn reads_mentions_and_links_and_every_other_character_as_itself() {
        assert_eq!(
            read("Call @2026-12-02T09:30, see [[van/wiring|the *wiring*]]."),
            [
                "Call ",
                "@2026-12-02T09:30",
                ", see ",
                "<van/wiring|the wiring>",
                "."
            ]
        );
        for text in [
            r"C:\temp\@ben *not* _this_ `code` <b> &amp; # | $5 ~~x~~",
            "ana@example.com",
            "a@2026-12-02",
            "@2026-02-30",
            "[[",
            "[[]] [[ ]] [x] [[a\nb]]",
            "[[a",
            r"\\server\share",
        ] {
            assert_eq!(read(text), [text], "{text}");
            assert_eq!(serialize_plain(&edited(text)).unwrap(), text);
        }
        assert_eq!(read("[[[ana]]]"), ["[", "<ana|>", "]"]);
        assert_eq!(read(""), Vec::<String>::new());
    }

    #[test]
    fn a_backslash_makes_a_mention_or_a_link_text() {
        assert_eq!(read(r"\@2026-12-02"), ["@2026-12-02"]);
        assert_eq!(read(r"\\@2026-12-02"), [r"\@2026-12-02"]);
        assert_eq!(read(r"\[[ana]]"), ["[[ana]]"]);
        assert_eq!(read(r"\\[[ana]]"), [r"\", "<ana|>"]);
        assert_eq!(read(r"\\\[[ana]]"), [r"\[[ana]]"]);
        // What text the brackets hold is read
        assert_eq!(
            read(r"\[[on @2026-12-02 ]]"),
            ["[[on ", "@2026-12-02", " ]]"]
        );
    }

    #[test]
    fn writes_text_so_that_it_reads_back() {
        for typed in [
            "@2026-12-02",
            "[[ana]] and @2026-12-02",
            r"\@2026-12-02",
            r"\\@2026-12-02",
            r"\[[ana]]",
            r"\\[[ana]]",
            "[[[ana]]]",
            "[[on @2026-12-02 ]]",
            r"C:\temp",
        ] {
            let written = serialize_plain(&[text(typed)]).unwrap();
            assert_eq!(read(&written), [typed], "{written}");
        }
        for written in [
            "@2026-12-02/2026-12-04 in [[van/wiring#Fuses|the fuses]]",
            r"\\[[ana]] \@2026-12-02",
            "@{{date}}",
            r"\[[on @2026-12-02 ]]",
        ] {
            assert_eq!(serialize_plain(&edited(written)).unwrap(), written);
        }
    }

    #[test]
    fn refuses_a_mention_that_would_read_as_text() {
        let mention = &edited("@2026-12-02")[0];
        for content in [
            vec![text("a"), mention.clone()],
            vec![mention.clone(), text("a")],
            vec![text(r"\"), mention.clone()],
        ] {
            assert!(matches!(
                serialize_plain(&content),
                Err(SerializeError::Unwritable(Unwritable::DateMention { .. }))
            ));
        }
    }
}
