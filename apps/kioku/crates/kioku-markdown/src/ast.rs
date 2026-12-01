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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Document {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frontmatter: Option<Frontmatter>,
    /// The body's first block when it is a level-1 heading. A page without `title:` in its frontmatter takes its
    /// title from it, which the workspace format decides, so this is the heading either way. The heading stays
    /// `blocks[0]`; a caller that shows it as the title doesn't show it as a block.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub leading_heading: Option<LeadingHeading>,
    pub blocks: Vec<Block>,
}

/// The body's leading level-1 heading, see [`Document::leading_heading`]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LeadingHeading {
    /// The heading's span, `blocks[0].span`
    pub span: Span,
    /// The heading's text without inline syntax or attributes
    pub text: String,
}

/// YAML frontmatter between `---` lines at the start of the page, see [`frontmatter`](crate::frontmatter)
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Frontmatter {
    /// From the opening `---`, after a byte order mark, to the end of the closing one, without its line ending
    pub span: Span,
    /// The YAML between the fences, ending with its last line's line ending
    pub yaml: Span,
}

impl Frontmatter {
    /// Where the body starts in `text`, the page this frontmatter was read from: after the closing line's ending
    pub fn body(&self, text: &str) -> usize {
        self.span.end + crate::layout::ending_len(&text.as_bytes()[self.span.end..])
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Block {
    pub span: Span,
    #[serde(flatten)]
    pub kind: BlockKind,
}

impl Block {
    /// The blocks this one holds: an item's, a quote's, a callout's or a container's, none for the other kinds
    pub fn children(&self) -> &[Block] {
        match &self.kind {
            BlockKind::Item { children, .. }
            | BlockKind::Quote { children, .. }
            | BlockKind::Callout { children, .. }
            | BlockKind::Container { children, .. } => children,
            _ => &[],
        }
    }
}

/// Every block of `blocks` and every block they hold, at any depth, in page order: each block before its children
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
#[non_exhaustive]
pub enum BlockKind {
    Paragraph {
        content: Vec<Inline>,
        /// `{…}` ending the last line. The first paragraph of a list item or quote carries its holder's, which are
        /// the holder's here.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
    },
    Heading {
        level: u8,
        /// Underlined with `===` or `---` instead of starting with `#`
        #[serde(default, skip_serializing_if = "is_false")]
        setext: bool,
        content: Vec<Inline>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
    },
    /// A list item. Lists exist only through their items: consecutive items with the same `list.span` form one list.
    /// The item's first line, if it has one, is its first child block.
    Item {
        list: List,
        /// The marker, `-` or `10.`, without the space after it
        marker: Span,
        /// The item's number, for ordered lists
        #[serde(default, skip_serializing_if = "Option::is_none")]
        number: Option<u64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        task: Option<Task>,
        /// Columns from the marker's start to where the item's blocks start: 2 for `- [ ] task`, 4 for `10. ` or
        /// `-   `. Lines after the first are indented by this much, plus `lead`.
        indent: usize,
        /// Columns of spaces before the marker beyond its container's prefix, as for a list written four spaces in
        /// under `- `
        #[serde(default, skip_serializing_if = "is_zero")]
        lead: usize,
        /// The attributes ending its first paragraph's last line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        children: Vec<Block>,
    },
    Quote {
        /// The attributes ending its first paragraph's last line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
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
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        children: Vec<Block>,
    },
    /// A container, `:::name Title {attrs}` … `:::`: a block holding Markdown
    Container {
        /// The identity as written: `toggle`, or a third party's `acme-quiz@1`
        name: String,
        /// The number of colons on the opening line
        fence: usize,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<Line>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        /// Whether a closing line ends it; an unclosed container runs to the end of its parent
        closed: bool,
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
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        fenced: bool,
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
        /// The lines between the fences, with any container prefixes
        source: Span,
        /// The code without fences and container prefixes
        text: String,
    },
    /// A fenced block, ```` ```kioku-name@1 ```` with YAML inside: a block configured by settings only
    FencedBlock {
        /// The family after `kioku-`, such as `view`, empty for a bare `kioku`; a third party's whole identity, such
        /// as `acme-chart@2`
        name: String,
        /// The `@N` written after a Kioku family; without one it reads as the current version
        #[serde(default, skip_serializing_if = "Option::is_none")]
        version: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<Attrs>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<Anchor>,
        /// The whole info string, as written
        #[serde(default, skip_serializing_if = "String::is_empty")]
        info: String,
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
        source: Span,
        text: String,
    },
    /// `$$` on a line, LaTeX, `$$` on a line
    Math {
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
        source: Span,
        text: String,
    },
    Table {
        align: Vec<Align>,
        rows: Vec<Row>,
    },
    Rule,
    /// Raw HTML, kept as written
    Html {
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
        label: String,
        text: String,
    },
    /// A link reference definition, `[label]: url`, which Kioku never changes
    Definition {
        text: String,
    },
    /// A line holding only `^id` after a blank line: reserved, kept as written
    AnchorLine {
        id: String,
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
pub struct Anchor {
    /// From `^` to the end of the id
    pub span: Span,
    pub id: String,
}

/// The list an item belongs to
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct List {
    pub span: Span,
    pub kind: ListKind,
    /// `-`, `*` or `+` for bullets, `.` or `)` for ordered lists
    pub delimiter: char,
    /// The first item's number, for ordered lists
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<u64>,
    /// No blank lines between the list's items or their blocks
    pub tight: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ListKind {
    Bullet,
    Ordered,
}

/// A to-do's checkbox, `[ ]` or `[x]`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Task {
    /// The character between the brackets
    pub span: Span,
    pub checked: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Align {
    None,
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Row {
    pub span: Span,
    #[serde(default, skip_serializing_if = "is_false")]
    pub header: bool,
    pub cells: Vec<Cell>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Cell {
    /// The cell's content without the pipes and the spaces around it
    pub span: Span,
    pub content: Vec<Inline>,
}

/// A line of inline Markdown that is part of its block's syntax, such as a directive's or callout's title
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Line {
    pub span: Span,
    pub content: Vec<Inline>,
}

/// Pandoc's attributes, `{key=value .class #id}`, in the order written
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Attrs {
    /// From `{` to `}`
    pub span: Span,
    pub entries: Vec<Attr>,
}

impl Attrs {
    /// The value of the last `key=value` with this key
    pub fn get(&self, key: &str) -> Option<&str> {
        self.entries.iter().rev().find_map(|entry| match entry {
            Attr::Pair { key: k, value } if k == key => Some(value.as_str()),
            _ => None,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Attr {
    Pair { key: String, value: String },
    Class { class: String },
    Id { id: String },
}

/// The tags an underline is written between. Markdown has none, so Kioku writes HTML's `<u>`, which Obsidian, GitHub
/// and Pandoc read too.
pub(crate) const UNDERLINE: (&str, &str) = ("<u>", "</u>");

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Inline {
    pub span: Span,
    #[serde(flatten)]
    pub kind: InlineKind,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
#[non_exhaustive]
pub enum InlineKind {
    Text {
        text: String,
    },
    SoftBreak,
    /// Two spaces or a backslash at the end of a line
    LineBreak,
    Code {
        text: String,
    },
    Emph {
        children: Vec<Inline>,
    },
    Strong {
        children: Vec<Inline>,
    },
    Strike {
        children: Vec<Inline>,
    },
    /// `<u>text</u>`: Markdown has no underline, so it's written as HTML, as Obsidian and GitHub read it
    Underline {
        children: Vec<Inline>,
    },
    /// `==text==`
    Highlight {
        children: Vec<Inline>,
    },
    Link {
        url: String,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        title: String,
        /// `<https://…>` or a bare `www.…` link
        #[serde(default, skip_serializing_if = "is_false")]
        autolink: bool,
        children: Vec<Inline>,
    },
    Image {
        url: String,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        title: String,
        children: Vec<Inline>,
    },
    /// `[[target#heading|label]]`, or `![[target]]` to embed
    WikiLink {
        target: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        heading: Option<String>,
        #[serde(default, skip_serializing_if = "is_false")]
        embed: bool,
        /// The label after `|`, empty without one
        children: Vec<Inline>,
    },
    /// `@2026-12-02`, `@2026-12-02T09:30`, `@2026-11-23/2026-11-29`, or a template's `@{{date:iso}}`
    Date {
        /// What follows the `@`
        value: String,
        /// The first day, with its time; absent for a template's mention
        #[serde(default, skip_serializing_if = "Option::is_none")]
        start: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        end: Option<String>,
    },
    /// `[text]{attrs}`
    Span {
        attrs: Attrs,
        children: Vec<Inline>,
    },
    /// `$x$`, or `$$x$$` for display math
    Math {
        text: String,
        #[serde(default, skip_serializing_if = "is_false")]
        display: bool,
    },
    Html {
        text: String,
    },
    /// An Obsidian comment in a line, `%%…%%`: reserved, kept as written
    Comment {
        text: String,
    },
    /// A footnote reference, `[^1]`: reserved, kept as written
    Footnote {
        text: String,
    },
}

/// Inline nodes as the text a reader sees: marks dropped, links as their label, breaks as spaces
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
