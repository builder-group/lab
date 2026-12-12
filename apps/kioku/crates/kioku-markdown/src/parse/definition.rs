//! Where a link reference definition ends, as comrak reads one at the start of a paragraph's content: a label, `:`,
//! a destination and an optional title, each of which may start on the next line, and a title over several. comrak
//! reads definitions without a node and keeps this scanner private, so Kioku finds the lines of each with the same
//! steps, in one pass over a run of lines, however many definitions or lines of a title it holds.

/// comrak's longest label, in bytes
const MAX_LABEL: usize = 1000;

/// comrak's deepest nesting of parentheses in a destination
const MAX_PARENS: usize = 32;

/// The length of the definition at the start of `text`, lines joined by `\n`, with its line ending: where the next
/// definition can start. `None` when `text` doesn't start with one.
pub(super) fn len(text: &str) -> Option<usize> {
    let b = text.as_bytes();
    let label = label(b)?;
    if b.get(label) != Some(&b':') {
        return None;
    }
    let mut at = spnl(b, label + 1);
    at += destination(&b[at..])?;
    let before_title = at;
    let title_at = spnl(b, at);
    let title = (title_at != before_title)
        .then(|| title(&b[title_at..]))
        .flatten();
    if let Some(title) = title {
        if let Some(end) = line_end(b, skip_spaces(b, title_at + title)) {
            return Some(end);
        }
    }
    line_end(b, skip_spaces(b, before_title))
}

/// The byte after the label's `]`
fn label(b: &[u8]) -> Option<usize> {
    if b.first() != Some(&b'[') {
        return None;
    }
    let mut at = 1;
    loop {
        match *b.get(at)? {
            b']' => break,
            b'[' => return None,
            b'\\' if b.get(at + 1).is_some_and(u8::is_ascii_punctuation) => at += 2,
            _ => at += 1,
        }
        if at - 1 > MAX_LABEL {
            return None;
        }
    }
    let is_blank = b[1..at].iter().all(|&c| is_space(c));
    (!is_blank).then_some(at + 1)
}

/// The destination's length: `<…>` on one line, or bytes up to a space or control character with balanced
/// parentheses, which can be none at all before a `)`
fn destination(b: &[u8]) -> Option<usize> {
    if b.first() == Some(&b'<') {
        let mut at = 1;
        while at < b.len() {
            match b[at] {
                b'>' => return (at + 1 < b.len()).then_some(at + 1),
                b'\\' => at += 2,
                b'\n' | b'<' => return None,
                _ => at += 1,
            }
        }
        return None;
    }
    let mut at = 0;
    let mut parens = 0;
    while at < b.len() {
        match b[at] {
            b'\\' if b.get(at + 1).is_some_and(u8::is_ascii_punctuation) => at += 2,
            b'(' => {
                parens += 1;
                if parens > MAX_PARENS {
                    return None;
                }
                at += 1;
            }
            b')' if parens == 0 => break,
            b')' => {
                parens -= 1;
                at += 1;
            }
            c if is_space(c) || (c.is_ascii_control() && c != 0) => {
                if at == 0 {
                    return None;
                }
                break;
            }
            _ => at += 1,
        }
    }
    (!b.is_empty() && parens == 0).then_some(at)
}

/// The title's length, `"…"`, `'…'` or `(…)`, over lines too. As comrak's scanner matches the longest title, a closing
/// character after a backslash may end it or be escaped, and one without a backslash before it ends it.
fn title(b: &[u8]) -> Option<usize> {
    let close = match b.first()? {
        b'"' => b'"',
        b'\'' => b'\'',
        b'(' => b')',
        _ => return None,
    };
    let mut end = None;
    for at in 1..b.len() {
        let is_escaped = b[at - 1] == b'\\';
        if b[at] == close {
            end = Some(at + 1);
            if !is_escaped {
                break;
            }
        } else if close == b')' && b[at] == b'(' && !is_escaped {
            break;
        }
    }
    end
}

/// Spaces and tabs, then at most one line ending and spaces and tabs again
fn spnl(b: &[u8], at: usize) -> usize {
    let at = skip_spaces(b, at);
    match b.get(at) {
        Some(b'\n') => skip_spaces(b, at + 1),
        _ => at,
    }
}

fn skip_spaces(b: &[u8], mut at: usize) -> usize {
    while matches!(b.get(at), Some(b' ' | b'\t')) {
        at += 1;
    }
    at
}

/// After the line ending at `at`, or the text's end
fn line_end(b: &[u8], at: usize) -> Option<usize> {
    match b.get(at) {
        Some(b'\n') => Some(at + 1),
        None => Some(at),
        Some(_) => None,
    }
}

fn is_space(c: u8) -> bool {
    matches!(c, b' ' | b'\t' | b'\n' | b'\r')
}

#[cfg(test)]
mod tests {
    use super::len;

    #[test]
    fn a_definition_ends_where_comrak_ends_it() {
        let cases = [
            ("[a]: /u\n[b]: /v\n", Some(8)),
            ("[a]:\n/u\n[b]: /v\n", Some(8)),
            ("[a]: /u\n'title'\n", Some(16)),
            ("[a]: /u \"t\n[b\nend\"\n[c]: /v\n", Some(19)),
            // A title with text after it is left out, and the definition ends at its destination
            ("[a]: /u\n\"t\" x\n", Some(8)),
            ("[a]: /u \"t\" x\n", None),
            // An escaped closing quote ends the title when nothing later does
            ("[a]: /u \"x\\\"\n", Some(13)),
            ("[a]: <u v>\n", Some(11)),
            ("[a]: <u\n", None),
            ("[ ]: /u\n", None),
            ("[a[b]: /u\n", None),
            ("[a]:\n\n", None),
            ("[a]: (u\n", None),
            ("[a]: /u (t (x) t)\n", None),
        ];
        for (text, expected) in cases {
            assert_eq!(len(text), expected, "{text:?}");
        }
    }
}
