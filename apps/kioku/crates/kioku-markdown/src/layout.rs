//! Line prefixes. A nested block's lines start with its containers' prefixes: `> ` for quotes and callouts, a list
//! item's indent, a directive's indent. A [`Chain`] lists them from the outside in, so parse can tell how far a
//! block is indented within its container and serialize can move a block's lines from one container to another.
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

/// The column of byte `at` in `line`
pub(crate) fn column(line: &str, at: usize) -> usize {
    line.as_bytes()[..at].iter().fold(0, |col, &b| {
        if b == b'\t' {
            col + 4 - col % 4
        } else {
            col + 1
        }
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
    } else {
        (line, "")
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
    fn splits_tabs_by_column() {
        let c = chain(&[Seg::Space(2)]);
        let s = strip("\tx", &c, false);
        assert_eq!((s.pos, s.extra, s.col), (1, 2, 2));
        assert_eq!(column("-\tx", 2), 4);
    }
}
