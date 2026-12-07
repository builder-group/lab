//! Line-level forms of Kioku's own syntax, read from a line's text without comrak: container lines, identities,
//! block anchors and the info strings of fences.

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
/// or `{`. A word without an identity's form, such as `toggle_x`, names an unknown container.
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

/// `? a digit from 1 to 9 ? , { digit }`
fn version_len(text: &str) -> Option<usize> {
    let bytes = text.as_bytes();
    if !matches!(bytes.first(), Some(b'1'..=b'9')) {
        return None;
    }
    Some(bytes.iter().take_while(|b| b.is_ascii_digit()).count())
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

/// What a backtick fence's first word says it is
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum FenceWord {
    /// `kioku`, or `kioku-` and a family with an optional `@N`
    Kioku { name: String, version: Option<u32> },
    /// A third party's `<owner>-<name>@N`
    Party(String),
    /// A language, or nothing: code
    Code,
}

/// Reads a backtick fence's first word by section 9.7: an identity's form makes a block, whether known or not
pub(crate) fn fence_word(word: &str) -> FenceWord {
    if word == "kioku" {
        return FenceWord::Kioku {
            name: String::new(),
            version: None,
        };
    }
    if let Some(rest) = word.strip_prefix("kioku-") {
        // A family with a version that doesn't read keeps it in its name, so no block claims it
        return match rest.split_once('@') {
            Some((name, version))
                if version_len(version) == Some(version.len()) && !name.is_empty() =>
            {
                FenceWord::Kioku {
                    name: name.to_string(),
                    version: version.parse().ok(),
                }
            }
            _ => FenceWord::Kioku {
                name: rest.to_string(),
                version: None,
            },
        };
    }
    if is_party_identity(word) {
        return FenceWord::Party(word.to_string());
    }
    FenceWord::Code
}

/// `<owner>-<name>@N`, the owner letters and digits starting with a letter, and not `kioku`
pub(crate) fn is_party_identity(word: &str) -> bool {
    let Some((owner, rest)) = word.split_once('-') else {
        return false;
    };
    let Some((name, version)) = rest.rsplit_once('@') else {
        return false;
    };
    owner != "kioku"
        && owner
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphabetic)
        && owner.bytes().all(|b| b.is_ascii_alphanumeric())
        && name.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        && version_len(version) == Some(version.len())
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
    fn reads_anchors_and_fence_words() {
        assert_eq!(trailing_anchor("text {a=b} ^fuses"), Some((11, 17, 10)));
        assert_eq!(trailing_anchor("2^10"), None);
        assert_eq!(trailing_anchor("x ^y z"), None);
        assert_eq!(
            fence_word("kioku-view@1"),
            FenceWord::Kioku {
                name: "view".into(),
                version: Some(1)
            }
        );
        assert_eq!(
            fence_word("kioku-view"),
            FenceWord::Kioku {
                name: "view".into(),
                version: None
            }
        );
        assert_eq!(
            fence_word("acme-chart@2"),
            FenceWord::Party("acme-chart@2".into())
        );
        assert_eq!(fence_word("objective-c"), FenceWord::Code);
        assert_eq!(
            fence_word("kioku-chart@2x").clone(),
            FenceWord::Kioku {
                name: "chart@2x".into(),
                version: None
            }
        );
    }
}
