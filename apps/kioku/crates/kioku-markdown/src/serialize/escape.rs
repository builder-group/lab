//! Escaping text so it reads back as the same text. Each rule escapes a character only where it could start
//! syntax, so ordinary prose such as `snake_case`, `5 * 3`, `$5 and $10` or `[note]` stays as typed.

use crate::{attrs, date};

/// Where a text node stands
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct Context {
    /// At the start of a paragraph's line, where block syntax counts
    pub line_start: bool,
    /// At the start of a list item's first line, where `[ ] ` would make it a to-do
    pub item_start: bool,
    /// Before a line ending or the end of the block, where trailing spaces vanish
    pub line_end: bool,
    /// At the end of a paragraph, where trailing spaces vanish on reading but can be kept as typed
    pub block_end: bool,
    /// In a table cell, where `|` ends the cell
    pub cell: bool,
    /// Inside `[…]`, a link's text, a span or a page link's label
    pub bracket: bool,
    /// In an ATX heading, where trailing `#`s close it
    pub heading: bool,
    /// The character before the text in the output
    pub before: Option<char>,
    /// The first character after the text, as far as it's known
    pub after: Option<char>,
    /// Whether what follows on the line may hold a `$` that closes math, such as an equation
    pub dollar_after: bool,
}

/// `text` with the escapes it needs in `ctx`. A text can't keep spaces at the start of a line or before a line
/// break, so they're dropped there; at the end of a paragraph they're kept as typed, since nothing follows them.
pub(super) fn text(text: &str, ctx: Context) -> String {
    let mut text = text;
    if ctx.line_start {
        text = text.trim_start_matches([' ', '\t']);
    }
    if ctx.line_end && !ctx.block_end {
        text = text.trim_end_matches([' ', '\t']);
    }
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let math = math_openers(text, ctx.dollar_after);
    let tildes = text.matches('~').count() > 1;
    let equals = text.matches("==").count() > 1;
    let mut escape = vec![false; chars.len()];
    if ctx.line_start {
        if let Some(at) = block_start(text, ctx.item_start) {
            escape[at] = true;
        }
    }
    if ctx.heading {
        // A closing sequence: spaces, then only `#`s to the end
        let trimmed = text.trim_end_matches('#');
        if trimmed.len() < text.len() && (trimmed.is_empty() || trimmed.ends_with([' ', '\t'])) {
            let at = chars.iter().position(|(i, _)| *i == trimmed.len());
            if let Some(at) = at {
                escape[at] = true;
            }
        }
    }
    for (k, &(i, c)) in chars.iter().enumerate() {
        let prev = if k == 0 {
            ctx.before
        } else {
            Some(chars[k - 1].1)
        };
        let next = chars.get(k + 1).map(|(_, c)| *c).or(ctx.after);
        let needed = match c {
            '\\' => next.is_none_or(|n| n.is_ascii_punctuation()),
            '`' => true,
            '*' => {
                !(prev.is_some_and(char::is_whitespace) && next.is_some_and(char::is_whitespace))
            }
            '_' => {
                !(prev.is_some_and(char::is_alphanumeric)
                    && next.is_some_and(char::is_alphanumeric))
            }
            '~' => tildes || next == Some('~'),
            '=' => equals && next == Some('='),
            '[' => ctx.bracket || next == Some('[') || opens_bracket(&text[i..]),
            ']' => ctx.bracket || matches!(next, Some('(' | '[' | '{' | ':')),
            '!' => next == Some('['),
            '<' => next.is_some_and(|n| n.is_ascii_alphabetic() || matches!(n, '/' | '!' | '?')),
            '&' => entity_like(&text[i..]),
            '$' => math.contains(&i),
            '@' => date::mention_at(text, i, prev).is_some(),
            // Braces ending a lead text after a space, or that are all of it, would read as its attributes, as
            // would ones that marks or escapes after them complete
            '{' => {
                (prev.is_some_and(|p| p == ' ' || p == '\t') || (k == 0 && ctx.before.is_none()))
                    && (attrs::is_open(text, i)
                        || (ctx.after.is_none_or(|after| after == ' ')
                            && attrs::parse_braced(text, i)
                                .is_some_and(|(_, end)| text[end..].trim().is_empty())))
            }
            // ` ^id` ending a lead text would read as its anchor, and `^id` alone as an anchor line
            '^' => {
                (prev.is_some_and(|p| p == ' ' || p == '\t') || (k == 0 && ctx.line_start))
                    && ctx.after.is_none_or(char::is_alphanumeric)
                    && crate::syntax::is_anchor_id(text[i + 1..].trim_end())
            }
            // `%%` would open a comment
            '%' => next == Some('%') && prev != Some('%'),
            '|' => ctx.cell,
            _ => false,
        };
        escape[k] |= needed;
    }
    let mut out = String::with_capacity(text.len() + 4);
    for (k, &(_, c)) in chars.iter().enumerate() {
        if escape[k] {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// Whether a line of math, written at the start of a paragraph's line, would start a block there. `$$` alone
/// opens a block equation, while `$$x$$` is display math in a line.
pub(super) fn math_line_starts_block(line: &str) -> bool {
    let line = line.trim_start_matches([' ', '\t']);
    match line.strip_prefix("$$") {
        Some(rest) => !rest.starts_with('$') && rest.trim().is_empty(),
        None => block_start(line, false).is_some(),
    }
}

/// The character at the start of a line that would start a block, by its index in `text`'s characters. Only
/// ASCII characters start blocks, so the index is also a byte offset.
fn block_start(text: &str, item_start: bool) -> Option<usize> {
    let first = *text.as_bytes().first()?;
    if !first.is_ascii() {
        return None;
    }
    let rest = &text[1..];
    let ends_marker = |s: &str| s.is_empty() || s.starts_with([' ', '\t']);
    let all = |b: u8| {
        let mut count = 0;
        let only = text.bytes().all(|c| {
            count += usize::from(c == b);
            c == b || c == b' ' || c == b'\t'
        });
        only && count >= 1
    };
    match first {
        b'#' => {
            let hashes = text.bytes().take_while(|&b| b == b'#').count();
            (hashes <= 6 && ends_marker(&text[hashes..])).then_some(0)
        }
        b'>' => Some(0),
        b'-' | b'+' | b'*' if ends_marker(rest) => Some(0),
        b'-' | b'*' | b'_' | b'=' if all(first) => Some(0),
        b'`' | b'~' if text.starts_with("```") || text.starts_with("~~~") => Some(0),
        b':' if text.starts_with(":::") => Some(0),
        b'$' if text.starts_with("$$") => Some(0),
        b'<' => Some(0),
        b'[' if item_start && is_checkbox(text) => Some(0),
        b'|' | b'-' | b':' if delimiter_row(text) => Some(0),
        b'0'..=b'9' => {
            let digits = text.bytes().take_while(u8::is_ascii_digit).count();
            let after = &text[digits..];
            (digits <= 9 && after.starts_with(['.', ')']) && ends_marker(&after[1..]))
                .then_some(digits)
        }
        _ => None,
    }
}

fn is_checkbox(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.len() >= 3
        && bytes[2] == b']'
        && matches!(bytes[1], b' ' | b'x' | b'X')
        && bytes.get(3).is_none_or(|b| *b == b' ' || *b == b'\t')
}

/// A table's delimiter row, such as `|---|:-:|` or `--- | ---`
fn delimiter_row(text: &str) -> bool {
    let trimmed = text.trim();
    trimmed.contains('-')
        && (trimmed.contains('|') || trimmed.contains(':'))
        && trimmed
            .bytes()
            .all(|b| matches!(b, b'|' | b'-' | b':' | b' ' | b'\t'))
}

/// Whether the `[` starting `text` closes with a `]` that a link, span or definition would follow
fn opens_bracket(text: &str) -> bool {
    let mut depth = 0;
    let bytes = text.as_bytes();
    for (i, &b) in bytes.iter().enumerate() {
        match b {
            b'[' => depth += 1,
            b']' => {
                depth -= 1;
                if depth == 0 {
                    return matches!(bytes.get(i + 1), None | Some(b'(' | b'[' | b'{' | b':'));
                }
            }
            _ => {}
        }
    }
    false
}

/// `&name;`, `&#35;` or `&#x23;` at the start of `text`
fn entity_like(text: &str) -> bool {
    let body = &text[1..];
    let Some(end) = body.find(';') else {
        return false;
    };
    let name = &body[..end];
    if let Some(number) = name.strip_prefix('#') {
        match number.strip_prefix(['x', 'X']) {
            Some(hex) => (1..=6).contains(&hex.len()) && hex.bytes().all(|b| b.is_ascii_hexdigit()),
            None => (1..=7).contains(&number.len()) && number.bytes().all(|b| b.is_ascii_digit()),
        }
    } else {
        (1..=32).contains(&name.len())
            && name.as_bytes()[0].is_ascii_alphabetic()
            && name.bytes().all(|b| b.is_ascii_alphanumeric())
    }
}

/// The `$`s that would open math as comrak reads it, by their byte offsets: a `$` with no whitespace after it whose
/// next `$`, in the text or, when `dollar_after`, after it, has no whitespace before it and no digit after it.
/// Escaping an opener leaves the `$`s after it to be judged in turn. Two `$$` would read as display math, so then
/// every `$` is escaped.
fn math_openers(text: &str, dollar_after: bool) -> Vec<usize> {
    let bytes = text.as_bytes();
    if text.matches("$$").count() > 1 {
        return (0..bytes.len()).filter(|&i| bytes[i] == b'$').collect();
    }
    let space = |b: u8| b.is_ascii_whitespace() || b == 0x0b;
    let mut out = Vec::new();
    for i in 0..bytes.len() {
        let single = bytes[i] == b'$' && (i == 0 || bytes[i - 1] != b'$');
        if !single || bytes.get(i + 1).is_none_or(|&n| space(n) || n == b'$') {
            continue;
        }
        let closes = match (i + 1..bytes.len()).find(|&j| bytes[j] == b'$') {
            Some(j) => !space(bytes[j - 1]) && !bytes.get(j + 1).is_some_and(u8::is_ascii_digit),
            None => dollar_after,
        };
        if closes {
            out.push(i);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain(s: &str) -> String {
        text(s, Context::default())
    }

    fn line(s: &str) -> String {
        text(
            s,
            Context {
                line_start: true,
                ..Context::default()
            },
        )
    }

    #[test]
    fn leaves_prose_alone() {
        for s in [
            "snake_case",
            "5 * 3",
            "$5 and $10",
            "[note] here",
            "a ~ b",
            "me@x.com",
        ] {
            assert_eq!(plain(s), s);
        }
    }

    #[test]
    fn escapes_what_would_be_syntax() {
        assert_eq!(plain("*a*"), "\\*a\\*");
        assert_eq!(plain("[[Page]]"), "\\[[Page]]");
        assert_eq!(plain("[x]{color=red}"), "\\[x\\]{color=red}");
        assert_eq!(plain("on @2026-12-02"), "on \\@2026-12-02");
        assert_eq!(plain("==hi=="), "\\==hi\\==");
        // Only the `$` that would open math, by section 5.2 of the spec
        assert_eq!(plain("$x$"), "\\$x$");
        assert_eq!(plain("$SRC/$DST."), "\\$SRC/$DST.");
        assert_eq!(
            plain("It costs $5, and the area is $r^2$."),
            "It costs $5, and the area is \\$r^2$."
        );
        assert_eq!(plain("ends with ^fuses"), "ends with \\^fuses");
        assert_eq!(plain("50%% off"), "50\\%% off");
        assert_eq!(plain("{color=red}"), "\\{color=red}");
        assert_eq!(plain("a &amp; b"), "a \\&amp; b");
        assert_eq!(plain("Plans {color=red}"), "Plans \\{color=red}");
    }

    #[test]
    fn escapes_block_starts_at_a_line_start() {
        assert_eq!(line("# no"), "\\# no");
        assert_eq!(line("- no"), "\\- no");
        assert_eq!(line("1. no"), "1\\. no");
        assert_eq!(line(":::toggle no"), "\\:::toggle no");
        assert_eq!(line("> no"), "\\> no");
        assert_eq!(line("---"), "\\---");
        assert_eq!(line("#hashtag"), "#hashtag");
    }
}
