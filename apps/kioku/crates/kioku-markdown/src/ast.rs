//! The page tree `parse` returns. Every node carries a `span`: byte offsets `[start, end)` into the text that was
//! parsed, so `&text[span.start..span.end]` is the node's own Markdown. Spans exclude the line ending after a node's last
//! line. Values such as `text` hold what the Markdown means (escapes and entities resolved); spans hold where it is.

use serde::{Deserialize, Serialize};

/// Byte offsets `[start, end)` into the parsed text. In JSON it's a two-number array, `[start, end]`, and one whose
/// start is after its end doesn't read.
///
/// ```
/// use kioku_markdown::Span;
///
/// let text = "Pack the tent";
/// let span = Span::new(5, 8);
/// assert_eq!(span.of(text), "the");
/// assert_eq!(span.len(), 3);
/// assert_eq!(Span::new(5, 20).get(text), None);
/// ```
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default, Serialize, Deserialize,
)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
// A JavaScript number holds every offset of a page
#[cfg_attr(feature = "specta", specta(type = (u32, u32)))]
#[serde(try_from = "(usize, usize)", into = "(usize, usize)")]
pub struct Span {
    /// The first byte
    pub start: usize,
    /// The byte after the last
    pub end: usize,
}

impl Span {
    /// The span from `start` to `end`, which must not be before `start`
    #[must_use]
    pub const fn new(start: usize, end: usize) -> Span {
        debug_assert!(start <= end, "a span ends before it starts");
        Span { start, end }
    }

    /// Its length in bytes, 0 for a span whose end is before its start
    #[must_use]
    pub const fn len(self) -> usize {
        self.end.saturating_sub(self.start)
    }

    /// Whether it covers no byte
    #[must_use]
    pub const fn is_empty(self) -> bool {
        self.len() == 0
    }

    /// The bytes of `text` this span covers
    ///
    /// # Panics
    ///
    /// When the span isn't within `text` or doesn't start and end on character boundaries, as slicing panics. A
    /// span of the document `text` was parsed into never does; [`get`](Span::get) checks first.
    #[must_use]
    pub fn of(self, text: &str) -> &str {
        &text[self.start..self.end]
    }

    /// The bytes of `text` this span covers, `None` when it isn't within `text` on character boundaries
    #[must_use]
    pub fn get(self, text: &str) -> Option<&str> {
        text.get(self.start..self.end)
    }
}

impl TryFrom<(usize, usize)> for Span {
    type Error = SpanError;

    fn try_from((start, end): (usize, usize)) -> Result<Span, SpanError> {
        if start <= end {
            Ok(Span { start, end })
        } else {
            Err(SpanError { start, end })
        }
    }
}

impl From<Span> for (usize, usize) {
    fn from(span: Span) -> (usize, usize) {
        (span.start, span.end)
    }
}

/// A span read from `[start, end]` whose start is after its end
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SpanError {
    /// The start as given
    pub start: usize,
    /// The end as given, before `start`
    pub end: usize,
}

impl std::fmt::Display for SpanError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "the span [{}, {}] ends before it starts",
            self.start, self.end
        )
    }
}

impl std::error::Error for SpanError {}

/// A parsed page: its frontmatter, then its body's blocks, each with its byte span in the page
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Document {
    /// The YAML frontmatter, when the page starts with one
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frontmatter: Option<Frontmatter>,
    /// The body's first block, empty lines aside, when it is a level-1 heading. A page without `title:` in its
    /// frontmatter takes its title from it, which the workspace format decides, so this is the heading either way.
    /// The heading stays in `blocks`; a caller that shows it as the title doesn't show it as a block.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub leading_heading: Option<LeadingHeading>,
    /// The body's top-level blocks, in page order
    pub blocks: Vec<Block>,
}

impl Document {
    /// A body of `blocks` alone, without frontmatter or a leading heading, such as a part of a page to read on its own
    #[must_use]
    pub const fn of_blocks(blocks: Vec<Block>) -> Document {
        Document {
            frontmatter: None,
            leading_heading: None,
            blocks,
        }
    }
}

/// The body's leading level-1 heading, see [`Document::leading_heading`]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct LeadingHeading {
    /// The heading's span, that of the body's first block but for empty lines
    pub span: Span,
    /// The heading's text without inline syntax or attributes
    pub text: String,
}

/// YAML frontmatter between `---` lines at the start of the page, see [`frontmatter`](crate::frontmatter)
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Frontmatter {
    /// From the opening `---`, after a byte order mark, to the end of the closing one, without its line ending
    pub span: Span,
    /// The YAML between the fences, ending with its last line's line ending
    pub yaml: Span,
}

impl Frontmatter {
    /// Where the body starts in `text`, the page this frontmatter was read from: after the closing line's ending
    #[must_use]
    pub fn body(&self, text: &str) -> usize {
        self.span.end + crate::layout::ending_len(&text.as_bytes()[self.span.end..])
    }
}

/// A block of the body: where it is, and what it is
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Block {
    /// From the block's first byte, such as a list item's marker or a quote's `>`, to the end of its last line,
    /// without the line ending
    pub span: Span,
    /// What the block is, with its fields; in JSON they're the block's own, beside `type`
    #[serde(flatten)]
    pub kind: BlockKind,
}

impl Block {
    /// A block at `span`, as a writer of its own trees makes one
    #[must_use]
    pub const fn new(span: Span, kind: BlockKind) -> Block {
        Block { span, kind }
    }

    /// The blocks this one holds: an item's, a quote's, a callout's or a container's, none for the other kinds
    #[must_use]
    pub fn children(&self) -> &[Block] {
        match &self.kind {
            BlockKind::Item { children, .. }
            | BlockKind::Quote { children, .. }
            | BlockKind::Callout { children, .. }
            | BlockKind::Container { children, .. } => children,
            _ => &[],
        }
    }

    /// Whether it's an empty line a person left for room, an empty paragraph (the spec's section 2.2). Its span
    /// covers no byte: it is at the end of its blank line. A paragraph of attributes alone, `{color=red}`, isn't one.
    #[must_use]
    pub fn is_empty_line(&self) -> bool {
        self.span.is_empty() && matches!(&self.kind, BlockKind::Paragraph { .. })
    }
}

/// Every block of `blocks` and every block they hold, at any depth, in page order: each block before its children
///
/// ```
/// use kioku_markdown::{parse, walk, BlockKind};
///
/// let page = "- Tent\n  > [!note]\n  > Pegs\n";
/// let kinds: Vec<_> = walk(&parse(page).blocks).map(|b| b.kind.name().to_string()).collect();
/// assert_eq!(kinds, ["list item", "paragraph", "callout", "paragraph"]);
/// ```
#[must_use]
pub fn walk(blocks: &[Block]) -> Walk<'_> {
    Walk {
        stack: vec![blocks.iter()],
    }
}

/// The iterator `walk` returns
#[derive(Debug, Clone)]
pub struct Walk<'a> {
    stack: Vec<std::slice::Iter<'a, Block>>,
}

impl<'a> Iterator for Walk<'a> {
    type Item = &'a Block;

    fn next(&mut self) -> Option<&'a Block> {
        loop {
            let level = self.stack.last_mut()?;
            match level.next() {
                Some(block) => {
                    self.stack.push(block.children().iter());
                    return Some(block);
                }
                None => {
                    self.stack.pop();
                }
            }
        }
    }
}

/// What a block is. In JSON the variant is the block's `type`, in snake case, and its fields sit beside it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(tag = "type", rename_all = "snake_case")]
#[non_exhaustive]
pub enum BlockKind {
    /// A paragraph of inline content
    Paragraph {
        /// Its inline content
        content: Vec<Inline>,
        /// `{…}` ending the last line. The first paragraph of a list item or quote carries its holder's, which are
        /// the holder's here.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        /// The block anchor ` ^id` ending its lead text, see the spec's section 8.4
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
    },
    /// An ATX heading, `# Title`, or a setext heading underlined with `===` or `---`
    Heading {
        /// From 1 to 6
        level: u8,
        /// Underlined with `===` or `---` instead of starting with `#`
        #[serde(default, skip_serializing_if = "is_false")]
        setext: bool,
        /// Its inline content, without the `#`s, attributes and anchor
        content: Vec<Inline>,
        /// The attributes ending the heading
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        /// The block anchor ` ^id` ending its lead text, see the spec's section 8.4
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
    },
    /// A list item. Lists exist only through their items: consecutive items with the same `list.span` form one list.
    /// The item's first line, if it has one, is its first child block.
    Item {
        /// The list the item belongs to
        list: List,
        /// The marker, `-` or `10.`, without the space after it
        marker: Span,
        /// The item's number, for ordered lists
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "specta", specta(type = Option<u32>))]
        number: Option<u64>,
        /// The checkbox of a to-do
        #[serde(default, skip_serializing_if = "Option::is_none")]
        task: Option<Task>,
        /// Columns from the marker's start to where the item's blocks start: 2 for `- [ ] task`, 4 for `10. ` or
        /// `-   `. Lines after the first are indented by this much, plus `lead`.
        #[cfg_attr(feature = "specta", specta(type = u32))]
        indent: usize,
        /// Columns of spaces before the marker beyond its container's prefix, as for a list written four spaces in
        /// under `- `
        #[serde(default, skip_serializing_if = "is_zero")]
        #[cfg_attr(feature = "specta", specta(type = u32))]
        lead: usize,
        /// The attributes ending its first paragraph's last line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        /// The block anchor ` ^id` ending its lead text, see the spec's section 8.4
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        /// The blocks it holds
        children: Vec<Block>,
    },
    /// A block quote, `> …`, that isn't a callout
    Quote {
        /// The attributes ending its first paragraph's last line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        /// The block anchor ` ^id` ending its lead text, see the spec's section 8.4
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        /// The blocks it holds
        children: Vec<Block>,
    },
    /// `> [!kind|metadata]± Title {attrs}`, GitHub's alerts and Obsidian's callouts
    Callout {
        /// Lowercased, as `note` for `[!NOTE]`
        kind: String,
        /// What follows a `|` in the brackets, such as Obsidian's color in `[!note|red]`
        #[serde(default, skip_serializing_if = "Option::is_none")]
        metadata: Option<String>,
        /// `+` or `-` after the brackets
        #[serde(default, skip_serializing_if = "Option::is_none")]
        fold: Option<char>,
        /// The text after the brackets on the first line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<Line>,
        /// The attributes ending the callout's first line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        /// The block anchor ` ^id` ending its lead text, see the spec's section 8.4
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        /// The blocks it holds
        children: Vec<Block>,
    },
    /// A container, `:::name Title {attrs}` … `:::`: a block holding Markdown
    Container {
        /// The identity as written: `toggle`, or another owner's `acme.quiz`
        name: String,
        /// The number of colons on the opening line
        #[cfg_attr(feature = "specta", specta(type = u32))]
        fence: usize,
        /// The text after the identity on the opening line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<Line>,
        /// The attributes ending the opening line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        /// The block anchor ` ^id` ending its lead text, see the spec's section 8.4
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        /// Whether a closing line ends it; an unclosed container runs to the end of its parent
        closed: bool,
        /// The blocks it holds
        children: Vec<Block>,
    },
    /// Fenced or indented code. A ```` ```mermaid ```` fence is code with `lang` `mermaid`.
    Code {
        /// The whole info string after the opening fence, as written
        #[serde(default, skip_serializing_if = "String::is_empty")]
        info: String,
        /// The info string's first word
        #[serde(default, skip_serializing_if = "Option::is_none")]
        lang: Option<String>,
        /// The rest of the info string, when it reads as attributes
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        /// The block anchor ` ^id` ending its lead text, see the spec's section 8.4
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        /// Whether it's fenced, ```` ``` ```` or `~~~`, rather than indented
        fenced: bool,
        /// Whether a closing fence ends it; an unclosed one runs to the end of its container
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
        /// The lines between the fences, with any container prefixes
        source: Span,
        /// The code without fences and container prefixes
        text: String,
    },
    /// A fenced block, ```` ```kioku.name ```` with YAML inside: data a block draws
    FencedBlock {
        /// The identity as written, `kioku.view`
        name: String,
        /// The attributes after the identity on the opening line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        /// The block anchor ` ^id` ending its lead text, see the spec's section 8.4
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        /// The whole info string, as written
        #[serde(default, skip_serializing_if = "String::is_empty")]
        info: String,
        /// Whether a closing fence ends it; an unclosed one runs to the end of its container
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
        /// The lines between the fences, with any container prefixes
        source: Span,
        /// The block's settings, the YAML between the fences without container prefixes
        text: String,
    },
    /// `$$` on a line, LaTeX, `$$` on a line
    Math {
        /// Whether a closing `$$` ends it; an unclosed one runs to the end of its container
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
        /// The lines between the `$$` lines, with any container prefixes
        source: Span,
        /// The LaTeX without the `$$` lines and container prefixes
        text: String,
    },
    /// A GFM table
    Table {
        /// Each column's alignment, from the delimiter row
        align: Vec<Align>,
        /// The rows, the header first
        rows: Vec<Row>,
    },
    /// A thematic break, `---`, `***` or `___`, a divider
    Rule,
    /// Raw HTML, kept as written
    Html {
        /// The HTML's lines without container prefixes
        text: String,
    },
    /// A block comment, from a line starting with `%%` to the next `%%`: reserved, kept as written
    Comment {
        /// Its lines without container prefixes
        text: String,
        /// Whether a `%%` ends it; an unclosed one runs to the end of its container
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
    },
    /// A footnote definition, `[^1]: …` with its lines indented four spaces: reserved, kept as written
    Footnote {
        /// The label between `[^` and `]:`
        label: String,
        /// Its lines without container prefixes
        text: String,
    },
    /// A link reference definition, `[label]: url`, which Kioku never changes
    Definition {
        /// Its lines without container prefixes
        text: String,
    },
    /// A line holding only `^id` after a blank line: reserved, kept as written
    AnchorLine {
        /// The id after `^`
        id: String,
        /// The line as written
        text: String,
    },
}

impl BlockKind {
    /// What kind of block it is, as the write guard names it
    #[must_use]
    pub fn name(&self) -> BlockName {
        match self {
            BlockKind::Paragraph { .. } => BlockName::Paragraph,
            BlockKind::Heading { .. } => BlockName::Heading,
            BlockKind::Item { .. } => BlockName::Item,
            BlockKind::Quote { .. } => BlockName::Quote,
            BlockKind::Callout { .. } => BlockName::Callout,
            BlockKind::Container { .. } => BlockName::Container,
            BlockKind::Code { .. } => BlockName::Code,
            BlockKind::FencedBlock { .. } => BlockName::FencedBlock,
            BlockKind::Math { .. } => BlockName::Math,
            BlockKind::Table { .. } => BlockName::Table,
            BlockKind::Rule => BlockName::Rule,
            BlockKind::Html { .. } => BlockName::Html,
            BlockKind::Comment { .. } => BlockName::Comment,
            BlockKind::Footnote { .. } => BlockName::Footnote,
            BlockKind::Definition { .. } => BlockName::Definition,
            BlockKind::AnchorLine { .. } => BlockName::AnchorLine,
        }
    }

    /// The source of a block kept as written without being read, HTML and the reserved blocks, without container
    /// prefixes
    pub(crate) fn raw_text(&self) -> Option<&str> {
        match self {
            BlockKind::Html { text }
            | BlockKind::Comment { text, .. }
            | BlockKind::Footnote { text, .. }
            | BlockKind::Definition { text }
            | BlockKind::AnchorLine { text, .. } => Some(text),
            _ => None,
        }
    }
}

/// A block's kind without its fields, as [`BlockKind::name`] gives it. Its `Display` is the block's name in
/// English, as `list item` or `fenced block`.
#[non_exhaustive]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BlockName {
    /// [`BlockKind::Paragraph`]
    Paragraph,
    /// [`BlockKind::Heading`]
    Heading,
    /// [`BlockKind::Item`]
    Item,
    /// [`BlockKind::Quote`]
    Quote,
    /// [`BlockKind::Callout`]
    Callout,
    /// [`BlockKind::Container`]
    Container,
    /// [`BlockKind::Code`]
    Code,
    /// [`BlockKind::FencedBlock`]
    FencedBlock,
    /// [`BlockKind::Math`]
    Math,
    /// [`BlockKind::Table`]
    Table,
    /// [`BlockKind::Rule`]
    Rule,
    /// [`BlockKind::Html`]
    Html,
    /// [`BlockKind::Comment`]
    Comment,
    /// [`BlockKind::Footnote`]
    Footnote,
    /// [`BlockKind::Definition`]
    Definition,
    /// [`BlockKind::AnchorLine`]
    AnchorLine,
}

impl std::fmt::Display for BlockName {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            BlockName::Paragraph => "paragraph",
            BlockName::Heading => "heading",
            BlockName::Item => "list item",
            BlockName::Quote => "quote",
            BlockName::Callout => "callout",
            BlockName::Container => "container",
            BlockName::Code => "code block",
            BlockName::FencedBlock => "fenced block",
            BlockName::Math => "math block",
            BlockName::Table => "table",
            BlockName::Rule => "divider",
            BlockName::Html => "HTML block",
            BlockName::Comment => "comment",
            BlockName::Footnote => "footnote definition",
            BlockName::Definition => "link reference definition",
            BlockName::AnchorLine => "anchor line",
        })
    }
}

/// A block anchor, ` ^id` ending the line a block's attributes go on: reserved for block links, kept and not shown
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Anchor {
    /// From `^` to the end of the id
    pub span: Span,
    /// The id after `^`
    pub id: String,
}

/// The list an item belongs to
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct List {
    /// From the first item's marker to the end of the last item; items with the same span form one list
    pub span: Span,
    /// Bullets or numbers
    pub kind: ListKind,
    /// `-`, `*` or `+` for bullets, `.` or `)` for ordered lists
    pub delimiter: char,
    /// The first item's number, for ordered lists
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(type = Option<u32>))]
    pub start: Option<u64>,
    /// No blank lines between the list's items or their blocks
    pub tight: bool,
}

/// Whether a list has bullets or numbers
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "snake_case")]
pub enum ListKind {
    /// `-`, `*` or `+` items
    Bullet,
    /// `1.` or `1)` items
    Ordered,
}

/// A to-do's checkbox, `[ ]` or `[x]`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Task {
    /// The character between the brackets
    pub span: Span,
    /// Whether it's `[x]` or `[X]` rather than `[ ]`
    pub checked: bool,
}

/// A table column's alignment, from its delimiter row
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "snake_case")]
pub enum Align {
    /// `---`
    None,
    /// `:--`
    Left,
    /// `:-:`
    Center,
    /// `--:`
    Right,
}

/// A table's row
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Row {
    /// The row's line, from its first byte to its last, without the line ending
    pub span: Span,
    /// Whether it's the header row, above the delimiter row
    #[serde(default, skip_serializing_if = "is_false")]
    pub header: bool,
    /// Its cells, as many as written
    pub cells: Vec<Cell>,
}

/// A table's cell
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Cell {
    /// The cell's content without the pipes and the spaces around it
    pub span: Span,
    /// Its inline content
    pub content: Vec<Inline>,
}

/// A line of inline Markdown that is part of its block's syntax, such as a directive's or callout's title
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Line {
    /// From the line's first byte of content to its last, without the line ending
    pub span: Span,
    /// Its inline content
    pub content: Vec<Inline>,
}

/// Pandoc's attributes, `{key=value .class #id}`, in the order written
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Attrs {
    /// From `{` to `}`
    pub span: Span,
    /// The entries, in the order written
    pub entries: Vec<Attr>,
}

impl Attrs {
    /// The value of the last `key=value` with this key
    #[must_use]
    pub fn get(&self, key: &str) -> Option<&str> {
        self.entries.iter().rev().find_map(|entry| match entry {
            Attr::Pair { key: k, value } if k == key => Some(value.as_str()),
            _ => None,
        })
    }
}

/// One entry of attributes. In JSON it's `{key, value}`, `{class}` or `{id}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(untagged)]
pub enum Attr {
    /// `key=value` or `key="a value"`
    Pair {
        /// The key before `=`
        key: String,
        /// The value after `=`, without quotes
        value: String,
    },
    /// `.class`
    Class {
        /// The class after `.`
        class: String,
    },
    /// `#id`
    Id {
        /// The id after `#`
        id: String,
    },
}

/// The tags an underline is written between. Markdown has none, so Kioku writes HTML's `<u>`, which Obsidian, GitHub
/// and Pandoc read too.
pub(crate) const UNDERLINE: (&str, &str) = ("<u>", "</u>");

/// A line break in a table cell. A GFM cell is one line, so Kioku writes HTML's `<br>`, which GitHub and Obsidian
/// render as a break.
pub(crate) const CELL_BREAK: &str = "<br>";

/// An inline node of a paragraph, heading, title or table cell: where it is, and what it is
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[non_exhaustive]
pub struct Inline {
    /// The node's source, from its first byte to its last
    pub span: Span,
    /// What the node is, with its fields; in JSON they're the node's own, beside `type`
    #[serde(flatten)]
    pub kind: InlineKind,
}

impl Inline {
    /// An inline node at `span`, as a writer of its own trees makes one
    #[must_use]
    pub const fn new(span: Span, kind: InlineKind) -> Inline {
        Inline { span, kind }
    }

    /// The inline nodes this one holds: a mark's, link's or span's text, an image's alt text or a page link's label,
    /// none for the other kinds
    #[must_use]
    pub fn children(&self) -> &[Inline] {
        match &self.kind {
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::WikiLink { children, .. }
            | InlineKind::Span { children, .. } => children,
            _ => &[],
        }
    }

    /// [`children`](Inline::children) to change, `None` for the kinds that hold none
    pub(crate) fn children_mut(&mut self) -> Option<&mut Vec<Inline>> {
        match &mut self.kind {
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::WikiLink { children, .. }
            | InlineKind::Span { children, .. } => Some(children),
            _ => None,
        }
    }
}

/// What an inline node is. In JSON the variant is the node's `type`, in snake case, and its fields sit beside
/// it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(tag = "type", rename_all = "snake_case")]
#[non_exhaustive]
pub enum InlineKind {
    /// Text, with escapes and entities read
    Text {
        /// What the text says, which may differ from its source, as `*` for `\*`
        text: String,
    },
    /// A line ending within a paragraph
    SoftBreak,
    /// Two spaces or a backslash at the end of a line, or `<br>` in a table cell
    LineBreak,
    /// A code span, `` `code` ``
    Code {
        /// The code between the backticks
        text: String,
    },
    /// Emphasis, `*text*` or `_text_`
    Emph {
        /// The emphasized text
        children: Vec<Inline>,
    },
    /// Strong emphasis, `**text**` or `__text__`
    Strong {
        /// The emphasized text
        children: Vec<Inline>,
    },
    /// Strikethrough, `~~text~~`
    Strike {
        /// The struck text
        children: Vec<Inline>,
    },
    /// `<u>text</u>`: Markdown has no underline, so it's written as HTML, as Obsidian and GitHub read it
    Underline {
        /// The text between the tags
        children: Vec<Inline>,
    },
    /// `==text==`
    Highlight {
        /// The text between the `==`s
        children: Vec<Inline>,
    },
    /// A link, `[text](url "title")`, a reference link, or an autolink
    Link {
        /// The destination
        url: String,
        /// The title, empty without one
        #[serde(default, skip_serializing_if = "String::is_empty")]
        title: String,
        /// `<https://…>` or a bare `www.…` link
        #[serde(default, skip_serializing_if = "is_false")]
        autolink: bool,
        /// The link's text
        children: Vec<Inline>,
    },
    /// An image, `![alt](url "title")`
    Image {
        /// The image's address
        url: String,
        /// The title, empty without one
        #[serde(default, skip_serializing_if = "String::is_empty")]
        title: String,
        /// The alt text
        children: Vec<Inline>,
    },
    /// `[[target#heading|label]]`, or `![[target]]` to embed
    WikiLink {
        /// The page it names, before `#` or `|`
        target: String,
        /// The heading after `#`
        #[serde(default, skip_serializing_if = "Option::is_none")]
        heading: Option<String>,
        /// Whether it's an embed, `![[…]]`
        #[serde(default, skip_serializing_if = "is_false")]
        embed: bool,
        /// The label after `|`, empty without one
        children: Vec<Inline>,
    },
    /// `@2026-12-02`, `@2026-12-02T09:30`, `@2026-11-23/2026-11-29`, or a template's `@{{date}}`
    Date {
        /// What follows the `@`
        value: String,
        /// The first day, with its time; absent for a template's mention
        #[serde(default, skip_serializing_if = "Option::is_none")]
        start: Option<String>,
        /// The last day of a range, with its time
        #[serde(default, skip_serializing_if = "Option::is_none")]
        end: Option<String>,
    },
    /// `[text]{attrs}`
    Span {
        /// The attributes after the brackets
        attrs: Attrs,
        /// The text between the brackets
        children: Vec<Inline>,
    },
    /// `$x$`, or `$$x$$` for display math
    Math {
        /// The LaTeX between the `$`s
        text: String,
        /// Whether it's `$$x$$`, display math
        #[serde(default, skip_serializing_if = "is_false")]
        display: bool,
    },
    /// Inline HTML, a tag or comment, kept as written
    Html {
        /// The HTML as written
        text: String,
    },
    /// An Obsidian comment in a line, `%%…%%`: reserved, kept as written
    Comment {
        /// The comment as written, with its `%%`s
        text: String,
    },
    /// A footnote reference, `[^1]`: reserved, kept as written
    Footnote {
        /// The reference as written
        text: String,
    },
}

/// Inline nodes as the text a reader sees: marks dropped, links as their label, breaks as spaces
///
/// ```
/// let content = kioku_markdown::parse_inline("Pack the **tent** for [[Lisbon]] @2026-12-02");
/// assert_eq!(kioku_markdown::plain_text(&content), "Pack the tent for Lisbon @2026-12-02");
/// ```
#[must_use]
pub fn plain_text(nodes: &[Inline]) -> String {
    let mut out = String::new();
    push_plain(nodes, &mut out);
    out
}

fn push_plain(nodes: &[Inline], out: &mut String) {
    for node in nodes {
        match &node.kind {
            InlineKind::Text { text }
            | InlineKind::Code { text }
            | InlineKind::Math { text, .. } => out.push_str(text),
            InlineKind::SoftBreak | InlineKind::LineBreak => out.push(' '),
            InlineKind::WikiLink {
                target,
                heading,
                children,
                ..
            } => {
                if children.is_empty() {
                    out.push_str(target);
                    if let Some(heading) = heading {
                        out.push('#');
                        out.push_str(heading);
                    }
                } else {
                    push_plain(children, out);
                }
            }
            InlineKind::Date { value, .. } => {
                out.push('@');
                out.push_str(value);
            }
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::Span { children, .. } => push_plain(children, out),
            InlineKind::Html { .. } | InlineKind::Comment { .. } | InlineKind::Footnote { .. } => {}
        }
    }
}

// MARK: - Serde defaults, shared with the edit tree

pub(crate) fn is_false(value: &bool) -> bool {
    !*value
}

pub(crate) fn is_zero(value: &usize) -> bool {
    *value == 0
}

pub(crate) fn is_true(value: &bool) -> bool {
    *value
}

pub(crate) fn yes() -> bool {
    true
}
