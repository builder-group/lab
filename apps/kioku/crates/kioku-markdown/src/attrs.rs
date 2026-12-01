//! Pandoc's attribute syntax, `{key=value key="quoted value" .class #id}`. The same rules as the app's
//! `blocks/kit/attributes.ts`: braces whose inside isn't attributes, such as `{5}` or `{a b}`, stay text.

use crate::ast::{Attr, Attrs, Span};

/// The attributes in `{…}` starting at `start` in `text`, with the offset after the closing brace. `None` when the
/// braces hold something else.
pub(crate) fn parse_braced(text: &str, start: usize) -> Option<(Attrs, usize)> {
    let bytes = text.as_bytes();
    if bytes.get(start) != Some(&b'{') {
        return None;
    }
    let close = start + 1 + text[start + 1..].find(['}', '{', '\n', '\r'])?;
    if bytes[close] != b'}' {
        return None;
    }
    let entries = parse_inner(&text[start + 1..close])?;
    Some((
        Attrs {
            span: Span::new(start, close + 1),
            entries,
        },
        close + 1,
    ))
}

/// Attributes ending a line after a space or tab, `Title {color=red}`: the attributes and where the text before
/// the whitespace ends. Trailing spaces after the `}` are allowed.
pub(crate) fn split_trailing(line: &str) -> Option<(Attrs, usize)> {
    let trimmed = line.trim_end_matches([' ', '\t']);
    if !trimmed.ends_with('}') {
        return None;
    }
    let open = trimmed.rfind('{')?;
    let before = &trimmed[..open];
    let text_end = before.trim_end_matches([' ', '\t']).len();
    if text_end == before.len() {
        return None;
    }
    let (attrs, end) = parse_braced(trimmed, open)?;
    (end == trimmed.len()).then_some((attrs, text_end))
}

/// The entries between the braces, `None` when it isn't attributes
pub(crate) fn parse_inner(inner: &str) -> Option<Vec<Attr>> {
    let mut entries = Vec::new();
    let mut rest = inner.trim_start();
    if rest.trim_end().is_empty() {
        return None;
    }
    while !rest.is_empty() {
        let (entry, used) = token(rest)?;
        entries.push(entry);
        let after = &rest[used..];
        // Tokens are separated by whitespace
        if !after.is_empty() && !after.starts_with(char::is_whitespace) {
            return None;
        }
        rest = after.trim_start();
    }
    Some(entries)
}

/// One `key=value`, `.class` or `#id` at the start of `text`, with the bytes it used
fn token(text: &str) -> Option<(Attr, usize)> {
    let bytes = text.as_bytes();
    if bytes[0] == b'.' || bytes[0] == b'#' {
        let name_len = identifier(&text[1..])?;
        let name = text[1..1 + name_len].to_string();
        let entry = if bytes[0] == b'.' {
            Attr::Class { class: name }
        } else {
            Attr::Id { id: name }
        };
        return Some((entry, 1 + name_len));
    }
    let key_len = identifier(text)?;
    if bytes.get(key_len) != Some(&b'=') {
        return None;
    }
    let key = text[..key_len].to_string();
    let rest = &text[key_len + 1..];
    let (value, used) = match rest.as_bytes().first() {
        Some(b'"') => double_quoted(rest)?,
        Some(b'\'') => {
            let close = rest[1..].find('\'')?;
            (rest[1..1 + close].to_string(), close + 2)
        }
        _ => {
            let len = rest
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '{' | '}'))
                .unwrap_or(rest.len());
            if len == 0 {
                return None;
            }
            (rest[..len].to_string(), len)
        }
    };
    Some((Attr::Pair { key, value }, key_len + 1 + used))
}

/// `[A-Za-z_][\w-]*`, its length
fn identifier(text: &str) -> Option<usize> {
    let mut chars = text.char_indices();
    match chars.next() {
        Some((_, c)) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return None,
    }
    let len = chars
        .find(|(_, c)| !(c.is_ascii_alphanumeric() || *c == '_' || *c == '-'))
        .map_or(text.len(), |(i, _)| i);
    Some(len)
}

/// A `"…"` value with `\"` and `\\` escapes, and the bytes it used
fn double_quoted(text: &str) -> Option<(String, usize)> {
    let mut value = String::new();
    let mut chars = text.char_indices().skip(1);
    while let Some((i, c)) = chars.next() {
        match c {
            '"' => return Some((value, i + 1)),
            '\\' => value.push(chars.next()?.1),
            _ => value.push(c),
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pairs(inner: &str) -> Option<Vec<Attr>> {
        parse_inner(inner)
    }

    #[test]
    fn reads_pairs_classes_and_ids() {
        let entries = pairs(r#"color=red icon=🌱 title="a \"b\"" k='v w' .wide #plans"#).unwrap();
        assert_eq!(
            entries,
            vec![
                Attr::Pair {
                    key: "color".into(),
                    value: "red".into()
                },
                Attr::Pair {
                    key: "icon".into(),
                    value: "🌱".into()
                },
                Attr::Pair {
                    key: "title".into(),
                    value: "a \"b\"".into()
                },
                Attr::Pair {
                    key: "k".into(),
                    value: "v w".into()
                },
                Attr::Class {
                    class: "wide".into()
                },
                Attr::Id { id: "plans".into() },
            ]
        );
    }

    #[test]
    fn rejects_braces_that_are_text() {
        for inner in ["5", "a b", "", "  ", "x=", "=1", "a=1 b", "a=\"open"] {
            assert_eq!(pairs(inner), None, "{inner:?}");
        }
    }

    #[test]
    fn splits_trailing_attributes() {
        let (attrs, end) = split_trailing("Plans {background=gray}  ").unwrap();
        assert_eq!(end, 5);
        assert_eq!(attrs.span, Span::new(6, 23));
        assert_eq!(attrs.get("background"), Some("gray"));
        assert!(split_trailing("Plans{color=red}").is_none());
        assert!(split_trailing("Costs {5}").is_none());
        assert!(split_trailing("{color=red}").is_none());
    }
}
