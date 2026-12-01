//! Line-level forms of Kioku's own syntax, read from a line's text without comrak: container lines, identities,
//! block anchors and the info strings of fences.

/// A container's opening or closing line, from the start of its content after the container prefixes
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ColonLine {
    /// `:::name …`: the colons' offset, their count, and the identity's start and end, offsets into the line
    Open {
        at: usize,
        colons: usize,
        identity: (usize, usize),
    },
    /// Colons alone
    Close { at: usize, colons: usize },
}

/// Reads `line`, a line's content after its container prefixes, as a container line: up to three spaces, three or
/// more colons, then an identity, optionally after spaces, or nothing but spaces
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
    let len = identity_len(&rest[gap..])?;
    let after = &rest[gap + len..];
    if !(after.is_empty() || after.starts_with([' ', '\t', '{'])) {
        return None;
    }
    let start = at + colons + gap;
    Some(ColonLine::Open {
        at,
        colons,
        identity: (start, start + len),
    })
}

/// The length of a container identity at the start of `text`: a name, `letter { letter | digit | "-" }`, and an
/// optional `@` with a version
fn identity_len(text: &str) -> Option<usize> {
    let bytes = text.as_bytes();
    if !bytes.first()?.is_ascii_alphabetic() {
        return None;
    }
    let name = bytes
        .iter()
        .take_while(|b| b.is_ascii_alphanumeric() || **b == b'-')
        .count();
    if bytes.get(name) != Some(&b'@') {
        return Some(name);
    }
    let version = version_len(&text[name + 1..])?;
    Some(name + 1 + version)
}

/// `? a digit from 1 to 9 ? , { digit }`
fn version_len(text: &str) -> Option<usize> {
    let bytes = text.as_bytes();
    if !matches!(bytes.first(), Some(b'1'..=b'9')) {
        return None;
    }
    Some(bytes.iter().take_while(|b| b.is_ascii_digit()).count())
}

/// Whether a closing line with `colons` closes one of `open`, the colon counts of the containers open around it
/// from the outside in: the innermost with exactly as many, else the outermost with fewer
pub(crate) fn closes(open: &[usize], colons: usize) -> Option<usize> {
    open.iter()
        .rposition(|&c| c == colons)
        .or_else(|| open.iter().position(|&c| c < colons))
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

/// `( letter | digit ) , { letter | digit | "-" }`
pub(crate) fn is_anchor_id(id: &str) -> bool {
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

/// Reads a backtick fence's first word by section 10.7: an identity's form makes a block, whether known or not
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
        assert!(matches!(
            colon_line(":::toggle{a=b}"),
            Some(ColonLine::Open { .. })
        ));
        assert!(matches!(
            colon_line(":::acme-quiz@1 Q"),
            Some(ColonLine::Open { .. })
        ));
        assert_eq!(
            colon_line("  ::::  "),
            Some(ColonLine::Close { at: 2, colons: 4 })
        );
        for text in [
            ":: x",
            "    :::",
            ":::5",
            ":::toggle_x",
            ":::toggle@",
            ":::toggle@0",
            "::::{a=b}",
        ] {
            assert_eq!(colon_line(text), None, "{text:?}");
        }
    }

    #[test]
    fn closes_the_innermost_exact_else_the_outermost_with_fewer() {
        assert_eq!(closes(&[3, 3], 3), Some(1));
        assert_eq!(closes(&[4, 3], 4), Some(0));
        assert_eq!(closes(&[4, 3], 5), Some(0));
        assert_eq!(closes(&[5, 4], 3), None);
        assert_eq!(closes(&[3, 5], 4), Some(0));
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
