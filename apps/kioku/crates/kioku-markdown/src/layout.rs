//! Lines and their prefixes. A line ends with `\r\n`, `\n` or a lone `\r`, as in CommonMark and comrak, so every
//! line index here matches comrak's line numbers. A nested block's lines start with its containers' prefixes: `> `
//! for quotes and callouts, a list item's indent. A [`Chain`] lists them from the outside in, so parse can tell how
//! far a block is indented within its container and serialize can move a block's lines from one container to
//! another.
//!
//! Columns count tabs to the next multiple of four, as CommonMark does.

/// One container's part of a line prefix
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Seg {
    /// Up to this many columns of spaces and tabs, written as spaces
    Space(usize),
    /// `>` after up to three spaces, with one optional space after it, written as `> `
    Quote,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Chain(Vec<Seg>);

impl Chain {
    pub(crate) fn with(&self, seg: Seg) -> Chain {
        let mut segs = self.0.clone();
        match (segs.last_mut(), seg) {
            (_, Seg::Space(0)) => {}
            (Some(Seg::Space(last)), Seg::Space(n)) => *last += n,
            _ => segs.push(seg),
        }
        Chain(segs)
    }

    /// The prefix as Kioku writes it on a line with content
    pub(crate) fn render(&self) -> String {
        let mut out = String::new();
        for seg in &self.0 {
            match seg {
                Seg::Space(n) => out.extend(std::iter::repeat_n(' ', *n)),
                Seg::Quote => out.push_str("> "),
            }
        }
        out
    }

    /// The prefix on a blank line: without trailing spaces, so `>` in a quote and nothing in a list item
    pub(crate) fn render_blank(&self) -> String {
        self.render().trim_end().to_string()
    }
}

/// Where stripping a chain from a line stopped
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Stripped {
    /// The byte where the rest of the line starts
    pub pos: usize,
    /// Columns of a tab the chain only partly used, to be written as spaces before the rest
    pub extra: usize,
    /// The column reached
    pub col: usize,
    /// Whether every part of the chain was there, as it is on a line that isn't a lazy continuation line
    pub full: bool,
}

/// Strips `chain` from the start of `line`. On a block's first line (`heads`), a container's marker fills its
/// columns, as `- ` does for an item's children; elsewhere only spaces and tabs do. Stops early where a line has
/// less prefix than the chain, as a lazy continuation line has.
pub(crate) fn strip(line: &str, chain: &Chain, heads: bool) -> Stripped {
    let mut cursor = Cursor {
        bytes: line.as_bytes(),
        pos: 0,
        col: 0,
        tab_left: 0,
    };
    let mut full = true;
    'segs: for seg in &chain.0 {
        match *seg {
            Seg::Space(n) => {
                let target = cursor.col + n;
                while cursor.col < target {
                    if !cursor.space() && !(heads && cursor.any()) {
                        full = false;
                        break 'segs;
                    }
                }
            }
            Seg::Quote => {
                let start = cursor;
                for _ in 0..3 {
                    if cursor.peek() != Some(b' ') {
                        break;
                    }
                    cursor.space();
                }
                if cursor.tab_left > 0 || cursor.peek() != Some(b'>') {
                    cursor = start;
                    full = false;
                    break 'segs;
                }
                cursor.pos += 1;
                cursor.col += 1;
                if matches!(cursor.peek(), Some(b' ' | b'\t')) {
                    cursor.space();
                }
            }
        }
    }
    let extra = cursor.tab_left;
    let pos = if extra > 0 {
        cursor.pos + 1
    } else {
        cursor.pos
    };
    Stripped {
        pos,
        extra,
        col: cursor.col,
        full,
    }
}

/// The column of byte `at` in `line`: a tab moves to the next multiple of 4, and every other character counts
/// one, as `Cursor` counts them
pub(crate) fn column(line: &str, at: usize) -> usize {
    line.as_bytes()[..at].iter().fold(0, |col, &b| match b {
        b'\t' => col + 4 - col % 4,
        // A UTF-8 continuation byte is part of the character before it
        0x80..=0xbf => col,
        _ => col + 1,
    })
}

#[derive(Clone, Copy)]
struct Cursor<'a> {
    bytes: &'a [u8],
    pos: usize,
    col: usize,
    /// Columns left of the tab at `pos` after part of it was used
    tab_left: usize,
}

impl Cursor<'_> {
    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.pos).copied()
    }

    /// Takes one column of a space or tab
    fn space(&mut self) -> bool {
        if self.tab_left > 0 {
            self.tab_left -= 1;
            self.col += 1;
            if self.tab_left == 0 {
                self.pos += 1;
            }
            return true;
        }
        match self.peek() {
            Some(b' ') => {
                self.pos += 1;
                self.col += 1;
                true
            }
            Some(b'\t') => {
                let width = 4 - self.col % 4;
                self.col += 1;
                if width == 1 {
                    self.pos += 1;
                } else {
                    self.tab_left = width - 1;
                }
                true
            }
            _ => false,
        }
    }

    /// Takes one column of any character but a line ending
    fn any(&mut self) -> bool {
        match self.peek() {
            None | Some(b'\n' | b'\r') => false,
            Some(b' ' | b'\t') => self.space(),
            Some(b) => {
                let len = match b {
                    0xf0..=0xff => 4,
                    0xe0..=0xef => 3,
                    0xc0..=0xdf => 2,
                    _ => 1,
                };
                self.pos += len;
                self.col += 1;
                true
            }
        }
    }
}

/// A line without its line ending, and the line ending
pub(crate) fn split_ending(line: &str) -> (&str, &str) {
    if let Some(body) = line.strip_suffix("\r\n") {
        (body, "\r\n")
    } else if let Some(body) = line.strip_suffix('\n') {
        (body, "\n")
    } else if let Some(body) = line.strip_suffix('\r') {
        (body, "\r")
    } else {
        (line, "")
    }
}

/// The length of the line ending at the start of `bytes`, 0 when there is none
pub(crate) fn ending_len(bytes: &[u8]) -> usize {
    match bytes {
        [b'\r', b'\n', ..] => 2,
        [b'\r' | b'\n', ..] => 1,
        _ => 0,
    }
}

/// The end of the line holding `at`, before its line ending
pub(crate) fn line_end(text: &str, at: usize) -> usize {
    text.as_bytes()[at..]
        .iter()
        .position(|&b| b == b'\n' || b == b'\r')
        .map_or(text.len(), |i| at + i)
}

/// The start of the line holding `at`
pub(crate) fn line_start(text: &str, at: usize) -> usize {
    text.as_bytes()[..at]
        .iter()
        .rposition(|&b| b == b'\n' || b == b'\r')
        .map_or(0, |i| i + 1)
}

/// Whether `text` holds a line ending
pub(crate) fn has_ending(text: &str) -> bool {
    text.contains(['\n', '\r'])
}

/// The lines of `text`, each with its line ending
pub(crate) fn lines_inclusive(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = text;
    std::iter::from_fn(move || {
        if rest.is_empty() {
            return None;
        }
        let end = line_end(rest, 0);
        let len = end + ending_len(&rest.as_bytes()[end..]);
        let (line, after) = rest.split_at(len);
        rest = after;
        Some(line)
    })
}

/// The lines of `text` without their line endings, with an empty last one after a final line ending, as
/// `str::split('\n')` gives them
pub(crate) fn lines(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = Some(text);
    std::iter::from_fn(move || {
        let current = rest?;
        let end = line_end(current, 0);
        let len = ending_len(&current.as_bytes()[end..]);
        rest = (len > 0).then(|| &current[end + len..]);
        Some(&current[..end])
    })
}

/// Where each line of `text` starts
pub(crate) fn line_starts(text: &str) -> Vec<usize> {
    let bytes = text.as_bytes();
    let mut starts = vec![0];
    let mut at = 0;
    while at < bytes.len() {
        match ending_len(&bytes[at..]) {
            0 => at += 1,
            len => {
                at += len;
                starts.push(at);
            }
        }
    }
    starts
}

/// The end of line `line`'s content, before its line ending, given where lines start
pub(crate) fn content_end(text: &str, starts: &[usize], line: usize) -> usize {
    let start = starts[line];
    match starts.get(line + 1) {
        Some(&next) => line_end(text, start).min(next),
        None => text.len(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chain(segs: &[Seg]) -> Chain {
        segs.iter().fold(Chain::default(), |c, s| c.with(*s))
    }

    #[test]
    fn strips_item_indents_and_quotes() {
        let c = chain(&[Seg::Space(2), Seg::Quote]);
        assert_eq!(strip("  > text", &c, false).pos, 4);
        assert_eq!(strip("- > text", &c, true).pos, 4);
        assert_eq!(strip("  >text", &c, false).pos, 3);
        // A lazy line stops where its prefix ends
        assert_eq!(strip("text", &c, false).pos, 0);
        assert_eq!(strip("  text", &c, false).pos, 2);
    }

    #[test]
    fn ends_lines_at_lone_carriage_returns() {
        let text = "a\rb\r\nc\nd";
        assert_eq!(line_starts(text), vec![0, 2, 5, 7]);
        assert_eq!(content_end(text, &line_starts(text), 1), 3);
        assert_eq!(lines(text).collect::<Vec<_>>(), ["a", "b", "c", "d"]);
        assert_eq!(lines("a\r").collect::<Vec<_>>(), ["a", ""]);
        assert_eq!(
            lines_inclusive(text).collect::<Vec<_>>(),
            ["a\r", "b\r\n", "c\n", "d"]
        );
        assert_eq!((line_start(text, 3), line_end(text, 3)), (2, 3));
        assert_eq!(split_ending("x\r"), ("x", "\r"));
    }

    #[test]
    fn splits_tabs_by_column() {
        let c = chain(&[Seg::Space(2)]);
        let s = strip("\tx", &c, false);
        assert_eq!((s.pos, s.extra, s.col), (1, 2, 2));
        assert_eq!(column("-\tx", 2), 4);
        // A character counts one column, however many bytes it takes
        assert_eq!(column("ü\tx", 3), 4);
        assert_eq!(column("→ -", 4), 2);
    }
}
