//! Line-level forms of Kioku's own syntax, read from a line's text without comrak: container lines, identities, and
//! the attributes and block anchors ending a lead text.

use crate::ast::{Anchor, Attrs, Span};
use crate::attrs;

/// A container's opening or closing line, from the start of its content after the container prefixes
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ColonLine {
    /// `:::name …`: the colons' offset, their count, and the first word's start and end, offsets into the line
    Open {
        at: usize,
        colons: usize,
        identity: (usize, usize),
    },
    /// Colons alone
    Close { at: usize, colons: usize },
}

/// Reads `line`, a line's content after its container prefixes, as a container line the way comrak's
/// `block_directive_require_name` reads it: up to three spaces and three or more colons, then nothing but spaces and
/// tabs, or a letter after optional spaces or tabs. An opening line's identity is its first word, up to whitespace
/// or `{`, whatever it names.
pub(crate) fn colon_line(line: &str) -> Option<ColonLine> {
    let spaces = line.bytes().take_while(|&b| b == b' ').count();
    if spaces > 3 {
        return None;
    }
    let colons = line[spaces..].bytes().take_while(|&b| b == b':').count();
    if colons < 3 {
        return None;
    }
    let at = spaces;
    let rest = &line[at + colons..];
    if rest.trim_matches([' ', '\t']).is_empty() {
        return Some(ColonLine::Close { at, colons });
    }
    let gap = rest.len() - rest.trim_start_matches([' ', '\t']).len();
    let word = &rest[gap..];
    if !word.as_bytes()[0].is_ascii_alphabetic() {
        return None;
    }
    let len = word
        .find(|c: char| c.is_whitespace() || c == '{')
        .unwrap_or(word.len());
    let start = at + colons + gap;
    Some(ColonLine::Open {
        at,
        colons,
        identity: (start, start + len),
    })
}

/// A block anchor ending `text`: ` ^id` after a space or tab, at the very end but for trailing spaces. Returns
/// the `^`'s offset, the id's end and where the text before the anchor's whitespace ends.
pub(crate) fn trailing_anchor(text: &str) -> Option<(usize, usize, usize)> {
    let trimmed = text.trim_end_matches([' ', '\t']);
    let caret = trimmed.rfind('^')?;
    let id = &trimmed[caret + 1..];
    if !is_anchor_id(id) {
        return None;
    }
    let before = &trimmed[..caret];
    let text_end = before.trim_end_matches([' ', '\t']).len();
    if text_end == before.len() {
        return None;
    }
    Some((caret, trimmed.len(), text_end))
}

/// Whether `id` is a block anchor's id, `( letter | digit ) , { letter | digit | "-" }` (the spec's section 8.4)
pub fn is_anchor_id(id: &str) -> bool {
    id.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// Whether `word` has the form of a block's identity, `owner.name` or `owner.name@N`, as `kioku.view` and
/// `com.acme.habits@2` do: names parted by dots, the last one the block's, and a version from 1
///
/// ```
/// assert!(kioku_markdown::is_identity("acme.habits"));
/// assert!(!kioku_markdown::is_identity("habits"));
/// ```
#[must_use]
pub fn is_identity(word: &str) -> bool {
    identity(word).is_some()
}

/// Who a block is, as its opening line names it (the spec's section 9.2)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Identity<'a> {
    /// Who makes the block, `kioku` or `com.acme`
    pub owner: &'a str,
    /// The block's name, `view`
    pub name: &'a str,
    /// The version of the block's own format, 1 where none is written
    pub version: u32,
}

/// The identity `word` is, `None` when it isn't one, see [`is_identity`]
///
/// ```
/// let read = kioku_markdown::identity("kioku.view@2").unwrap();
/// assert_eq!((read.owner, read.name, read.version), ("kioku", "view", 2));
/// assert_eq!(kioku_markdown::identity("acme.habits").unwrap().version, 1);
/// ```
#[must_use]
pub fn identity(word: &str) -> Option<Identity<'_>> {
    let (names, version) = match word.split_once('@') {
        Some((names, version)) => (names, Some(version)),
        None => (word, None),
    };
    let (owner, name) = names.rsplit_once('.')?;
    let is_version = |version: &str| {
        !version.starts_with('0')
            && !version.is_empty()
            && version.bytes().all(|b| b.is_ascii_digit())
    };
    if !names.split('.').all(is_name) || !version.is_none_or(is_version) {
        return None;
    }
    Some(Identity {
        owner,
        name,
        version: version.map_or(1, |version| version.parse().unwrap_or(u32::MAX)),
    })
}

/// Whether a backtick fence whose first word is `word` is a block: an identity of Kioku's, `kioku.view@1`. Any other word is
/// a language, also one with a dot, such as `go.mod`, or another owner's identity (the spec's section 9.6).
pub(crate) fn is_fenced_block(word: &str) -> bool {
    identity(word).is_some_and(|identity| identity.owner == "kioku")
}

/// `letter , { letter | digit | "-" }`
fn is_name(name: &str) -> bool {
    name.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// What ends a lead text: its attributes and its anchor
#[derive(Debug, Default)]
pub(crate) struct Tail {
    /// The attributes, their span an offset into the text
    pub attrs: Option<Attrs>,
    /// The anchor, its span an offset into the text
    pub anchor: Option<Anchor>,
    /// Where the text before them ends, without the spaces between
    pub text_end: usize,
}

/// The attributes and anchor ending `text`, the source of a lead text's last line: `text {attrs} ^id`, each after a
/// space or tab. Attributes may also be all of it when `is_whole`, `text` being the lead text from its start.
/// They are read before the text is read as Markdown, as a code span is, so nothing in their values is Markdown.
pub(crate) fn tail(text: &str, is_whole: bool) -> Tail {
    let mut out = Tail {
        text_end: text.trim_end_matches([' ', '\t']).len(),
        ..Tail::default()
    };
    if let Some((caret, id_end, text_end)) = trailing_anchor(text) {
        out.anchor = Some(Anchor {
            span: Span::new(caret, id_end),
            id: text[caret + 1..id_end].to_string(),
        });
        out.text_end = text_end;
    }
    let head = &text[..out.text_end];
    if !head.ends_with('}') {
        return out;
    }
    // From the last brace on, since a quoted value may hold braces
    for (open, _) in head.rmatch_indices('{') {
        let before = head[..open].trim_end_matches([' ', '\t']);
        let is_apart = before.len() < open || (is_whole && open == 0);
        if !is_apart {
            continue;
        }
        if let Some((attrs, end)) = attrs::parse_braced(head, open) {
            if end == head.len() {
                out.attrs = Some(attrs);
                out.text_end = before.len();
                break;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_container_lines() {
        assert_eq!(
            colon_line(":::toggle Plan {color=red}"),
            Some(ColonLine::Open {
                at: 0,
                colons: 3,
                identity: (3, 9)
            })
        );
        assert_eq!(
            colon_line("::: tip"),
            Some(ColonLine::Open {
                at: 0,
                colons: 3,
                identity: (4, 7)
            })
        );
        assert_eq!(
            colon_line(":::toggle{a=b}"),
            Some(ColonLine::Open {
                at: 0,
                colons: 3,
                identity: (3, 9)
            })
        );
        assert!(matches!(
            colon_line(":::toggle Day 1: 10:30"),
            Some(ColonLine::Open { .. })
        ));
        assert_eq!(
            colon_line("  ::::  "),
            Some(ColonLine::Close { at: 2, colons: 4 })
        );
        for text in [":: x", "    :::", ":::5", "::::{a=b}", "::: :::"] {
            assert_eq!(colon_line(text), None, "{text:?}");
        }
    }

    #[test]
    fn reads_anchors_and_identities() {
        assert_eq!(trailing_anchor("text {a=b} ^fuses"), Some((11, 17, 10)));
        assert_eq!(trailing_anchor("2^10"), None);
        assert_eq!(trailing_anchor("x ^y z"), None);
        for word in [
            "kioku.view",
            "acme.habits@2",
            "com.acme.habits",
            "a-b.c-d@10",
        ] {
            assert!(is_identity(word), "{word}");
        }
        for word in [
            "js",
            "objective-c",
            "c++",
            "kioku",
            ".gitignore",
            "acme.",
            "acme.2048",
            "acme.habits@",
            "acme.habits@0",
            "acme.habits@x",
            "toggle@2",
        ] {
            assert!(!is_identity(word), "{word}");
        }
        assert!(is_fenced_block("kioku.view@2"));
        for word in [
            "go.mod",
            "acme.habits",
            "kioku",
            "kiokus.view",
            "kioku.view.js",
        ] {
            assert!(!is_fenced_block(word), "{word}");
        }
    }

    #[test]
    fn reads_the_attributes_ending_a_lead_text() {
        let read = |text: &str| {
            let tail = tail(text, true);
            (
                text[..tail.text_end].to_string(),
                tail.attrs.map(|a| a.entries.len()),
                tail.anchor.map(|a| a.id),
            )
        };
        let none = |text: &str| (text.to_string(), None, None);
        assert_eq!(
            read("Plans {background=gray}  "),
            ("Plans".into(), Some(1), None)
        );
        assert_eq!(
            read("Plans {a=b c=d} ^x"),
            ("Plans".into(), Some(2), Some("x".into()))
        );
        assert_eq!(read("{color=red}"), (String::new(), Some(1), None));
        assert_eq!(
            read(r#"[a](b) {caption="a *b* {c=d}"}"#),
            ("[a](b)".into(), Some(1), None)
        );
        for text in [
            "Plans{color=red}",
            "Costs {5}",
            "Hello {name}",
            "a \\{b=c}",
            "{a=b} c",
        ] {
            assert_eq!(read(text), none(text), "{text}");
        }
        assert!(tail("{color=red}", false).attrs.is_none());
    }
}
