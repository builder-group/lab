//! Pandoc's attribute syntax, `{key=value key="quoted value" .class #id}`, by the spec's section 8.1: braces whose
//! inside isn't attributes, such as `{name}` or `{a b}`, stay text.

use crate::ast::{Attr, Attrs, Span};
use crate::{layout, syntax};

/// The attributes in `{…}` starting at `start` in `text`, with the offset after the closing brace. `None` when the
/// braces hold something else.
pub(crate) fn parse_braced(text: &str, start: usize) -> Option<(Attrs, usize)> {
    match scan(text, start) {
        Scan::Attributes(attrs, end) => Some((attrs, end)),
        Scan::Open | Scan::Text => None,
    }
}

/// Whether `text` ends within braces starting at `start` that read as attributes so far, so what follows `text` on
/// its line may complete them
pub(crate) fn is_open(text: &str, start: usize) -> bool {
    matches!(scan(text, start), Scan::Open)
}

/// What braces are
enum Scan {
    /// Attributes, and the offset after their closing brace
    Attributes(Attrs, usize),
    /// Attributes so far, the text ending before their closing brace
    Open,
    /// Something else
    Text,
}

fn scan(text: &str, start: usize) -> Scan {
    if !text[start..].starts_with('{') {
        return Scan::Text;
    }
    let mut entries = Vec::new();
    let mut at = start + 1;
    loop {
        let rest = text[at..].trim_start_matches([' ', '\t']);
        let gap = text.len() - at - rest.len();
        at += gap;
        if rest.is_empty() {
            return if entries.is_empty() {
                Scan::Text
            } else {
                Scan::Open
            };
        }
        if rest.starts_with('}') {
            if entries.is_empty() {
                return Scan::Text;
            }
            let span = Span::new(start, at + 1);
            return Scan::Attributes(Attrs { span, entries }, at + 1);
        }
        // Entries are separated by spaces
        if gap == 0 && !entries.is_empty() {
            return Scan::Text;
        }
        match token(rest) {
            Token::Entry(entry, used) => {
                entries.push(entry);
                at += used;
            }
            Token::Open => return Scan::Open,
            Token::Text => return Scan::Text,
        }
    }
}

/// What starts where an entry may
enum Token {
    /// An entry, and the bytes it used
    Entry(Attr, usize),
    /// An entry so far, the text ending within its value
    Open,
    /// Something else
    Text,
}

/// One `key=value`, `.class` or `#id` at the start of `text`
fn token(text: &str) -> Token {
    let bytes = text.as_bytes();
    match bytes[0] {
        b'.' => {
            let len = class_len(&text[1..]);
            let class = text[1..1 + len].to_string();
            return if is_class(&class) {
                Token::Entry(Attr::Class { class }, 1 + len)
            } else {
                Token::Text
            };
        }
        b'#' => {
            let len = identifier_len(&text[1..]);
            let id = text[1..1 + len].to_string();
            return if is_identifier(&id) {
                Token::Entry(Attr::Id { id }, 1 + len)
            } else {
                Token::Text
            };
        }
        _ => {}
    }
    let key_len = key_len(text);
    let key = text[..key_len].to_string();
    if !is_key(&key) || bytes.get(key_len) != Some(&b'=') {
        return Token::Text;
    }
    let rest = &text[key_len + 1..];
    let (value, used) = match rest.as_bytes().first() {
        None => return Token::Open,
        Some(b'"') => match double_quoted(rest) {
            Some(read) => read,
            None => return Token::Open,
        },
        Some(b'\'') => match rest[1..].find('\'') {
            Some(close) => (rest[1..1 + close].to_string(), close + 2),
            None => return Token::Open,
        },
        _ => {
            let len = rest
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '{' | '}'))
                .unwrap_or(rest.len());
            if len == 0 {
                return Token::Text;
            }
            (rest[..len].to_string(), len)
        }
    };
    if layout::has_ending(&value) {
        return Token::Text;
    }
    Token::Entry(Attr::Pair { key, value }, key_len + 1 + used)
}

/// Whether `text` is an attribute's key: an identifier, or names parted by dots, whose owner the first ones are, as
/// `acme.shuffle`
pub(crate) fn is_key(text: &str) -> bool {
    !text.is_empty() && text.split('.').all(is_identifier)
}

/// Whether `text` is a class: an identifier, or a block's identity, as an inline block names itself
pub(crate) fn is_class(text: &str) -> bool {
    is_identifier(text) || syntax::is_identity(text)
}

/// Whether `text` is `[A-Za-z_][A-Za-z0-9_-]*`
pub(crate) fn is_identifier(text: &str) -> bool {
    text.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && identifier_len(text) == text.len()
}

fn identifier_len(text: &str) -> usize {
    len_of(text, &['_', '-'])
}

fn key_len(text: &str) -> usize {
    len_of(text, &['_', '-', '.'])
}

fn class_len(text: &str) -> usize {
    len_of(text, &['_', '-', '.', '@'])
}

/// The bytes at the start of `text` that are ASCII letters, digits or one of `also`
fn len_of(text: &str, also: &[char]) -> usize {
    text.find(|c: char| !(c.is_ascii_alphanumeric() || also.contains(&c)))
        .unwrap_or(text.len())
}

/// A `"…"` value with `\"` and `\\` escapes, and the bytes it used
fn double_quoted(text: &str) -> Option<(String, usize)> {
    let mut value = String::new();
    let mut chars = text.char_indices().skip(1);
    while let Some((i, c)) = chars.next() {
        match c {
            '"' => return Some((value, i + 1)),
            '\\' => match chars.next()?.1 {
                c @ ('"' | '\\') => value.push(c),
                c => value.extend(['\\', c]),
            },
            _ => value.push(c),
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries(braces: &str) -> Option<Vec<Attr>> {
        parse_braced(braces, 0)
            .filter(|(_, end)| *end == braces.len())
            .map(|(attrs, _)| attrs.entries)
    }

    fn pair(key: &str, value: &str) -> Attr {
        Attr::Pair {
            key: key.into(),
            value: value.into(),
        }
    }

    #[test]
    fn reads_pairs_classes_and_ids() {
        let read = entries(
            r#"{color=red icon=🌱 title="a \"b\" {c=d}" k='v w' acme.x=1 .wide .acme.due@2 #plans}"#,
        );
        assert_eq!(
            read.unwrap(),
            vec![
                pair("color", "red"),
                pair("icon", "🌱"),
                pair("title", "a \"b\" {c=d}"),
                pair("k", "v w"),
                pair("acme.x", "1"),
                Attr::Class {
                    class: "wide".into()
                },
                Attr::Class {
                    class: "acme.due@2".into()
                },
                Attr::Id { id: "plans".into() },
            ]
        );
        assert_eq!(
            entries(r#"{path="C:\a"}"#).unwrap(),
            vec![pair("path", r"C:\a")]
        );
    }

    #[test]
    fn braces_that_hold_something_else_are_text() {
        for braces in [
            "{5}",
            "{name}",
            "{a b}",
            "{}",
            "{  }",
            "{x=}",
            "{=1}",
            "{a=1 b}",
            "{a=\"open}",
            "{a=\"b\"c=d}",
            "{a=\"b\nc\"}",
            "{a.=1}",
        ] {
            assert_eq!(entries(braces), None, "{braces:?}");
        }
    }

    #[test]
    fn braces_may_be_open() {
        for text in ["{a=", "{a=\"b", "{a=b ", "{a=b", "{a='b"] {
            assert!(is_open(text, 0), "{text:?}");
        }
        for text in ["{", "{a", "{a=b}", "{a=b c ", "{5="] {
            assert!(!is_open(text, 0), "{text:?}");
        }
    }
}
