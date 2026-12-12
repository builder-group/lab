//! The tree [`serialize`](crate::serialize) writes, see [`EditDocument`].

use serde::de::Error as _;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use crate::ast::{
    is_false, is_true, yes, Align, Attr, Block, BlockKind, Document, Inline, InlineKind, ListKind,
    Span,
};

/// The editor's page, which [`serialize`](crate::serialize) writes over the page it was read from. Nodes the
/// person didn't touch are [`Keep`] references into that page, and changed or new nodes are written out in full.
///
/// A written node may name the node it was read as in `span`. That's its origin: the serializer keeps the
/// origin's formatting where it still fits, such as a list marker, an item's indent, a heading's closing `#`s or
/// the spaces before `{attrs}`, and the bytes between it and neighbors that stood next to it before. Spans are
/// always into the page as it was read, also for nodes that moved.
///
/// In JSON a kept node is `{"span": [start, end]}` and nothing else. A written node has a `type`, its fields as
/// [`parse`](crate::parse) returns them without the spans it needs, and an optional `span`:
///
/// ```json
/// {
///   "frontmatter": { "span": [0, 24] },
///   "blocks": [
///     { "span": [26, 33] },
///     {
///       "type": "item",
///       "span": [35, 52],
///       "list": "bullet",
///       "task": true,
///       "children": [
///         {
///           "type": "paragraph",
///           "span": [41, 52],
///           "content": [{ "span": [41, 45] }, { "type": "text", "span": [45, 52], "text": " stove!" }]
///         },
///         { "span": [55, 70] }
///       ]
///     },
///     { "type": "paragraph", "content": [{ "type": "text", "text": "A new paragraph" }] }
///   ]
/// }
/// ```
///
/// - A list has no node: consecutive items of the same kind form one list, with the marker of the items around
///   them. An ordered item without a `number` gets the one before it plus one.
/// - Attributes are `{span?, entries}`; with a `span` naming unchanged attributes they're kept as written. A list
///   item's or quote's attributes are written at the end of its first paragraph, which may carry them instead.
/// - Without an `anchor` a written node keeps its origin's, since a writer adds none.
/// - An empty paragraph is an empty line, a blank line beyond the separator (the spec's section 2.2), and its placed
///   span is empty. One that means nothing where it is, such as at the end of the page or of a quote, isn't written
///   and has no placed span.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct EditDocument {
    /// `None` writes no frontmatter
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frontmatter: Option<EditFrontmatter>,
    /// The page's top-level blocks, in order
    pub blocks: Vec<EditBlock>,
}

/// The frontmatter to write
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(untagged)]
pub enum EditFrontmatter {
    /// The frontmatter as it was, by its span
    Keep(Keep),
    /// New YAML, written between `---` lines
    Yaml {
        /// The YAML, its last line ending with a line ending
        yaml: String,
    },
}

/// A node the person didn't touch, by its span in the page as it was read. Its bytes are copied, with only the
/// line prefixes changed when it moved into another container.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(deny_unknown_fields)]
pub struct Keep {
    /// The node's span in the page as it was read
    pub span: Span,
}

/// A block of the edit tree: kept by its span, or written out
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(untagged)]
pub enum EditBlock {
    /// A block the person didn't touch, `{"span": [start, end]}`
    Keep(Keep),
    /// A changed or new block, written out with its `type`
    Node(Box<EditNode>),
}

/// A changed or new block
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct EditNode {
    /// The block this one was read as, if any
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
    /// What to write, with its fields; in JSON they're the node's own, beside `type`
    #[serde(flatten)]
    pub kind: EditKind,
}

/// What a written block is. In JSON the variant is the block's `type`, as in [`BlockKind`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(tag = "type", rename_all = "snake_case")]
#[non_exhaustive]
pub enum EditKind {
    /// A paragraph
    Paragraph {
        /// Its inline content
        content: Vec<EditInline>,
        /// The attributes `{…}` ending its lead text, see the spec's section 8.2
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
    },
    /// A heading
    Heading {
        /// From 1 to 6; another level isn't written
        level: u8,
        /// Underlined with `===` or `---`; only levels 1 and 2 can be
        #[serde(default, skip_serializing_if = "is_false")]
        setext: bool,
        /// Its inline content
        content: Vec<EditInline>,
        /// The attributes ending the heading
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
    },
    /// A list item. Consecutive items of the same kind form one list, with the marker of the items around them.
    Item {
        /// Bullets or numbers
        list: ListKind,
        /// The number of an ordered item; without one, the one before it plus one
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "specta", specta(type = Option<u32>))]
        number: Option<u64>,
        /// Whether a to-do is checked; `None` for an item that isn't a to-do
        #[serde(default, skip_serializing_if = "Option::is_none")]
        task: Option<bool>,
        /// Written at the end of its first paragraph
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        /// The blocks it holds
        children: Vec<EditBlock>,
    },
    /// A block quote
    Quote {
        /// Written at the end of its first paragraph
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        /// The blocks it holds
        children: Vec<EditBlock>,
    },
    /// A callout, `> [!kind|metadata]± Title {attrs}`
    Callout {
        /// The kind between `[!` and `]`, such as `note`
        kind: String,
        /// What follows a `|` in the brackets
        #[serde(default, skip_serializing_if = "Option::is_none")]
        metadata: Option<String>,
        /// `+` or `-` after the brackets
        #[serde(default, skip_serializing_if = "Option::is_none")]
        fold: Option<char>,
        /// The text after the brackets on the first line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<Vec<EditInline>>,
        /// The attributes ending the callout's first line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        /// The blocks it holds
        children: Vec<EditBlock>,
    },
    /// A container, `:::name Title {attrs}` … `:::`, its colons counted by section 9.4 of the spec
    Container {
        /// The identity, `toggle` or another owner's `acme.quiz`
        name: String,
        /// The text after the identity on the opening line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<Vec<EditInline>>,
        /// The attributes ending the opening line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        /// `false` leaves it without a closing line, when it's the last block in its container
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
        /// The blocks it holds
        children: Vec<EditBlock>,
    },
    /// Fenced code; code kept as indented code stays indented while its text is unchanged
    Code {
        /// The info string after the opening fence, as the language and anything after it
        #[serde(default, skip_serializing_if = "String::is_empty")]
        info: String,
        /// The attributes to write in place of those `info` holds, such as `{color=gray}`; without them
        /// `info` is written as it is
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The code, each line ending with a line ending
        text: String,
        /// `false` leaves it without a closing fence, when it's the last block in its container
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
    },
    /// A fenced block, ```` ```kioku.name {attrs} ```` and its YAML
    FencedBlock {
        /// The identity, `kioku.view`
        name: String,
        /// The attributes after the identity on the opening line
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        /// The block's settings, each line ending with a line ending
        text: String,
        /// `false` leaves it without a closing fence, when it's the last block in its container
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
    },
    /// A math block, `$$` lines around LaTeX
    Math {
        /// The LaTeX, each line ending with a line ending
        text: String,
        /// `false` leaves it without a closing `$$`, when it's the last block in its container
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
    },
    /// A GFM table
    Table {
        /// Each column's alignment
        align: Vec<Align>,
        /// The header row first
        rows: Vec<EditRow>,
    },
    /// A divider
    Rule,
    /// An HTML block, written as its lines
    Html {
        /// The HTML's lines
        text: String,
    },
    /// The reserved blocks, written as their lines: a block comment, a footnote definition, a link reference
    /// definition and an anchor line
    Comment {
        /// Its lines, `%%` included
        text: String,
    },
    /// A footnote definition, written as its lines
    Footnote {
        /// Its lines
        text: String,
    },
    /// A link reference definition, written as its lines
    Definition {
        /// Its lines
        text: String,
    },
    /// An anchor line, `^id`, written as its line
    AnchorLine {
        /// The line
        text: String,
    },
}

/// A table row of the edit tree: kept by its span, or written as its cells
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(untagged)]
pub enum EditRow {
    /// A row the person didn't touch
    Keep(Keep),
    /// A changed or new row
    Row {
        /// The row this one was read as, if any
        #[serde(default, skip_serializing_if = "Option::is_none")]
        span: Option<Span>,
        /// Its cells, no more than the header's
        cells: Vec<EditCell>,
    },
}

/// A written row's cell
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct EditCell {
    /// The cell this one was read as, if any
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
    /// Its inline content
    pub content: Vec<EditInline>,
}

/// `{key=value .class #id}`. Written in Kioku's order, `color` and `background` first, then other keys, ids and
/// classes; kept as written when `span` names attributes with the same entries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct EditAttrs {
    /// The attributes these were read as, if any
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
    /// The entries
    pub entries: Vec<Attr>,
}

/// An inline node of the edit tree: kept by its span, or written out
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(untagged)]
pub enum EditInline {
    /// An inline node the person didn't touch, `{"span": [start, end]}`
    Keep(Keep),
    /// A changed or new inline node, written out with its `type`
    Node(Box<EditInlineNode>),
}

/// A changed or new inline node
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct EditInlineNode {
    /// The inline node this one was read as, if any
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
    /// What to write, with its fields; in JSON they're the node's own, beside `type`
    #[serde(flatten)]
    pub kind: EditInlineKind,
}

/// What a written inline node is. In JSON the variant is the node's `type`, as in [`InlineKind`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(tag = "type", rename_all = "snake_case")]
#[non_exhaustive]
pub enum EditInlineKind {
    /// Written with the escapes it needs to read back as this text
    Text {
        /// The text as it should read
        text: String,
    },
    /// A line ending within a paragraph
    SoftBreak,
    /// A hard line break, written as `\` at the end of the line
    LineBreak,
    /// A code span
    Code {
        /// The code, written between as many backticks as it needs
        text: String,
    },
    /// Emphasis
    Emph {
        /// The emphasized text
        children: Vec<EditInline>,
    },
    /// Strong emphasis
    Strong {
        /// The emphasized text
        children: Vec<EditInline>,
    },
    /// Strikethrough
    Strike {
        /// The struck text
        children: Vec<EditInline>,
    },
    /// An underline, written between `<u>` and `</u>`
    Underline {
        /// The text between the tags
        children: Vec<EditInline>,
    },
    /// A highlight, `==text==`
    Highlight {
        /// The text between the `==`s
        children: Vec<EditInline>,
    },
    /// A link
    Link {
        /// The destination
        url: String,
        /// The title, empty without one
        #[serde(default, skip_serializing_if = "String::is_empty")]
        title: String,
        /// Whether its text is its address, written bare or as `<url>`
        #[serde(default, skip_serializing_if = "is_false")]
        autolink: bool,
        /// The link's text
        children: Vec<EditInline>,
    },
    /// An image
    Image {
        /// The image's address
        url: String,
        /// The title, empty without one
        #[serde(default, skip_serializing_if = "String::is_empty")]
        title: String,
        /// The alt text
        children: Vec<EditInline>,
    },
    /// A page link, `[[target#heading|label]]`
    WikiLink {
        /// The page it names, which can't hold `]]`, `|`, `#` or a line ending
        target: String,
        /// The heading after `#`
        #[serde(default, skip_serializing_if = "Option::is_none")]
        heading: Option<String>,
        /// Whether it's an embed, `![[…]]`
        #[serde(default, skip_serializing_if = "is_false")]
        embed: bool,
        /// The label after `|`, empty for none
        children: Vec<EditInline>,
    },
    /// A date mention, which the serializer writes `@start` or `@start/end`; a range whose ends are the same is the day
    Date {
        /// The day, `YYYY-MM-DD` with a time `THH:MM` or without; absent for a template's mention of the day a page is
        /// made for, `@{{date}}`
        #[serde(default, skip_serializing_if = "Option::is_none")]
        start: Option<String>,
        /// A range's last day, with a time or without
        #[serde(default, skip_serializing_if = "Option::is_none")]
        end: Option<String>,
    },
    /// A span, `[text]{attrs}`
    Span {
        /// The attributes after the brackets
        attrs: EditAttrs,
        /// The text between the brackets
        children: Vec<EditInline>,
    },
    /// Inline math
    Math {
        /// The LaTeX, without spaces at its ends or a `$`
        text: String,
        /// Whether it's `$$x$$`, display math
        #[serde(default, skip_serializing_if = "is_false")]
        display: bool,
    },
    /// Inline HTML, written as it is
    Html {
        /// The HTML
        text: String,
    },
    /// A comment in a line or a footnote reference, written as it is
    Comment {
        /// The comment with its `%%`s
        text: String,
    },
    /// A footnote reference, written as it is
    Footnote {
        /// The reference, `[^label]`
        text: String,
    },
}

// MARK: - Reading the payload

// A kept node and a written one differ by a key, `type` for nodes, `yaml` for frontmatter and `cells` for a row, so
// each reads as the one its keys say and reports that one's error, such as a missing field, rather than serde's
// "did not match any variant" of an untagged enum.

impl<'de> Deserialize<'de> for EditFrontmatter {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Yaml {
            yaml: String,
        }
        let value = Value::deserialize(deserializer)?;
        if value.get("yaml").is_some() {
            Yaml::deserialize(value).map(|y| EditFrontmatter::Yaml { yaml: y.yaml })
        } else {
            Keep::deserialize(value).map(EditFrontmatter::Keep)
        }
        .map_err(D::Error::custom)
    }
}

impl<'de> Deserialize<'de> for EditBlock {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        if value.get("type").is_some() {
            EditNode::deserialize(value).map(|node| EditBlock::Node(Box::new(node)))
        } else {
            Keep::deserialize(value).map(EditBlock::Keep)
        }
        .map_err(D::Error::custom)
    }
}

impl<'de> Deserialize<'de> for EditRow {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        struct Row {
            #[serde(default)]
            span: Option<Span>,
            cells: Vec<EditCell>,
        }
        let value = Value::deserialize(deserializer)?;
        if value.get("cells").is_some() {
            Row::deserialize(value).map(|row| EditRow::Row {
                span: row.span,
                cells: row.cells,
            })
        } else {
            Keep::deserialize(value).map(EditRow::Keep)
        }
        .map_err(D::Error::custom)
    }
}

impl<'de> Deserialize<'de> for EditInline {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        if value.get("type").is_some() {
            EditInlineNode::deserialize(value).map(|node| EditInline::Node(Box::new(node)))
        } else {
            Keep::deserialize(value).map(EditInline::Keep)
        }
        .map_err(D::Error::custom)
    }
}

/// How deep an edit payload's JSON may nest: an object and an array for each of the deepest blocks and inline nodes
/// that [`parse`](crate::parse) reads, and a few levels for the page, a table's rows and attributes
const MAX_JSON_DEPTH: usize = 4 * crate::parse::MAX_DEPTH + 16;

/// Reads an edit payload, an [`EditDocument`] or inline nodes, from JSON as deep as the trees
/// [`parse`](crate::parse) reads. `serde_json` alone stops at 128 levels, which a tree of about 60 nested blocks
/// passes.
///
/// ```
/// use kioku_markdown::{edit_from_json, EditDocument};
///
/// let item = |inner: String| format!(r#"{{"type": "item", "list": "bullet", "children": [{inner}]}}"#);
/// let deep = (0..90).fold(r#"{"type": "rule"}"#.to_string(), |inner, _| item(inner));
/// let edit: EditDocument = edit_from_json(&format!(r#"{{"blocks": [{deep}]}}"#))?;
/// assert_eq!(edit.blocks.len(), 1);
/// # Ok::<(), serde_json::Error>(())
/// ```
///
/// # Errors
///
/// When the JSON doesn't read as `T` or nests deeper than any tree `parse` reads.
pub fn edit_from_json<T: serde::de::DeserializeOwned>(json: &str) -> serde_json::Result<T> {
    let mut depth = 0usize;
    let mut deepest = 0;
    let (mut in_string, mut escaped) = (false, false);
    for byte in json.bytes() {
        match byte {
            _ if escaped => escaped = false,
            b'\\' if in_string => escaped = true,
            b'"' => in_string = !in_string,
            b'{' | b'[' if !in_string => {
                depth += 1;
                deepest = deepest.max(depth);
            }
            b'}' | b']' if !in_string => depth = depth.saturating_sub(1),
            _ => {}
        }
    }
    if deepest > MAX_JSON_DEPTH {
        return Err(serde_json::Error::custom(format!(
            "the tree nests deeper than {MAX_JSON_DEPTH} levels of JSON"
        )));
    }
    let mut deserializer = serde_json::Deserializer::from_str(json);
    // The depth is checked above
    deserializer.disable_recursion_limit();
    let value = T::deserialize(&mut deserializer)?;
    deserializer.end()?;
    Ok(value)
}

// MARK: - From a parsed page

impl EditDocument {
    /// The page with nothing changed: every top-level block and the frontmatter kept
    ///
    /// ```
    /// use kioku_markdown::{parse, serialize, EditDocument};
    ///
    /// let page = "---\ntitle: Plans\n---\n* Tent\n\n\n\nSome   text\n";
    /// let output = serialize(&EditDocument::untouched(&parse(page)), page)?;
    /// assert_eq!(output.text, page);
    /// assert!(output.changes.is_empty());
    /// # Ok::<(), kioku_markdown::SaveError>(())
    /// ```
    #[must_use]
    pub fn untouched(document: &Document) -> EditDocument {
        EditDocument {
            frontmatter: document
                .frontmatter
                .as_ref()
                .map(|f| EditFrontmatter::Keep(Keep { span: f.span })),
            blocks: document.blocks.iter().map(EditBlock::keep).collect(),
        }
    }
}

impl EditBlock {
    /// The node kept as it was read, by its span
    #[must_use]
    pub fn keep(block: &Block) -> EditBlock {
        EditBlock::Keep(Keep { span: block.span })
    }

    /// The block written out in full, down to its text, with every node naming its origin
    #[must_use]
    pub fn written(block: &Block) -> EditBlock {
        EditBlock::Node(Box::new(EditNode::from_block(block, EditBlock::written)))
    }
}

impl EditNode {
    /// The block written out, its own inline content in full, its child blocks made by `child`, such as
    /// [`EditBlock::keep`] to keep them as they are while the block itself changes
    #[must_use]
    pub fn from_block(block: &Block, child: impl Fn(&Block) -> EditBlock) -> EditNode {
        let children = |blocks: &[Block]| blocks.iter().map(&child).collect::<Vec<_>>();
        let attrs = |attrs: &Option<crate::ast::Attrs>| attrs.as_ref().map(EditAttrs::from);
        let anchor = |anchor: &Option<crate::ast::Anchor>| anchor.as_ref().map(|a| a.id.clone());
        let kind = match &block.kind {
            BlockKind::Paragraph {
                content,
                attrs: a,
                anchor: n,
            } => EditKind::Paragraph {
                content: EditInline::written_all(content),
                attrs: attrs(a),
                anchor: anchor(n),
            },
            BlockKind::Heading {
                level,
                setext,
                content,
                attrs: a,
                anchor: n,
            } => EditKind::Heading {
                level: *level,
                setext: *setext,
                content: EditInline::written_all(content),
                attrs: attrs(a),
                anchor: anchor(n),
            },
            BlockKind::Item {
                list,
                number,
                task,
                attrs: a,
                anchor: n,
                children: c,
                ..
            } => EditKind::Item {
                list: list.kind,
                number: *number,
                task: task.as_ref().map(|t| t.checked),
                attrs: attrs(a),
                anchor: anchor(n),
                children: children(c),
            },
            BlockKind::Quote {
                attrs: a,
                anchor: n,
                children: c,
            } => EditKind::Quote {
                attrs: attrs(a),
                anchor: anchor(n),
                children: children(c),
            },
            BlockKind::Callout {
                kind,
                metadata,
                fold,
                title,
                attrs: a,
                anchor: n,
                children: c,
            } => EditKind::Callout {
                kind: kind.clone(),
                metadata: metadata.clone(),
                fold: *fold,
                title: title.as_ref().map(|t| EditInline::written_all(&t.content)),
                attrs: attrs(a),
                anchor: anchor(n),
                children: children(c),
            },
            BlockKind::Container {
                name,
                title,
                attrs: a,
                anchor: n,
                closed,
                children: c,
                ..
            } => EditKind::Container {
                name: name.clone(),
                title: title.as_ref().map(|t| EditInline::written_all(&t.content)),
                attrs: attrs(a),
                anchor: anchor(n),
                closed: *closed,
                children: children(c),
            },
            BlockKind::Code {
                info, text, closed, ..
            } => EditKind::Code {
                info: info.clone(),
                attrs: None,
                text: text.clone(),
                closed: *closed,
            },
            BlockKind::FencedBlock {
                name,
                attrs: a,
                anchor: n,
                text,
                closed,
                ..
            } => EditKind::FencedBlock {
                name: name.clone(),
                attrs: attrs(a),
                anchor: anchor(n),
                text: text.clone(),
                closed: *closed,
            },
            BlockKind::Math { text, closed, .. } => EditKind::Math {
                text: text.clone(),
                closed: *closed,
            },
            BlockKind::Table { align, rows } => EditKind::Table {
                align: align.clone(),
                rows: rows
                    .iter()
                    .map(|row| EditRow::Row {
                        span: Some(row.span),
                        cells: row
                            .cells
                            .iter()
                            .map(|cell| EditCell {
                                span: Some(cell.span),
                                content: EditInline::written_all(&cell.content),
                            })
                            .collect(),
                    })
                    .collect(),
            },
            BlockKind::Rule => EditKind::Rule,
            BlockKind::Html { text } => EditKind::Html { text: text.clone() },
            BlockKind::Comment { text, .. } => EditKind::Comment { text: text.clone() },
            BlockKind::Footnote { text, .. } => EditKind::Footnote { text: text.clone() },
            BlockKind::Definition { text } => EditKind::Definition { text: text.clone() },
            BlockKind::AnchorLine { text, .. } => EditKind::AnchorLine { text: text.clone() },
        };
        EditNode {
            span: Some(block.span),
            kind,
        }
    }
}

impl From<&crate::ast::Attrs> for EditAttrs {
    fn from(attrs: &crate::ast::Attrs) -> Self {
        EditAttrs {
            span: Some(attrs.span),
            entries: attrs.entries.clone(),
        }
    }
}

impl EditInlineKind {
    /// The inline nodes it holds: a mark's, link's or span's text, an image's alt text or a page link's label
    #[must_use]
    pub fn children(&self) -> &[EditInline] {
        match self {
            EditInlineKind::Emph { children }
            | EditInlineKind::Strong { children }
            | EditInlineKind::Strike { children }
            | EditInlineKind::Underline { children }
            | EditInlineKind::Highlight { children }
            | EditInlineKind::Link { children, .. }
            | EditInlineKind::Image { children, .. }
            | EditInlineKind::WikiLink { children, .. }
            | EditInlineKind::Span { children, .. } => children,
            EditInlineKind::Text { .. }
            | EditInlineKind::SoftBreak
            | EditInlineKind::LineBreak
            | EditInlineKind::Code { .. }
            | EditInlineKind::Date { .. }
            | EditInlineKind::Math { .. }
            | EditInlineKind::Html { .. }
            | EditInlineKind::Comment { .. }
            | EditInlineKind::Footnote { .. } => &[],
        }
    }
}

impl EditInline {
    /// The node kept as it was read, by its span
    #[must_use]
    pub fn keep(node: &Inline) -> EditInline {
        EditInline::Keep(Keep { span: node.span })
    }

    /// The nodes written out in full, see [`EditInline::written`]
    #[must_use]
    pub fn written_all(nodes: &[Inline]) -> Vec<EditInline> {
        nodes.iter().map(EditInline::written).collect()
    }

    /// The node written out in full, with every node naming its origin
    #[must_use]
    pub fn written(node: &Inline) -> EditInline {
        let children = EditInline::written_all;
        let kind = match &node.kind {
            InlineKind::Text { text } => EditInlineKind::Text { text: text.clone() },
            InlineKind::SoftBreak => EditInlineKind::SoftBreak,
            InlineKind::LineBreak => EditInlineKind::LineBreak,
            InlineKind::Code { text } => EditInlineKind::Code { text: text.clone() },
            InlineKind::Emph { children: c } => EditInlineKind::Emph {
                children: children(c),
            },
            InlineKind::Strong { children: c } => EditInlineKind::Strong {
                children: children(c),
            },
            InlineKind::Strike { children: c } => EditInlineKind::Strike {
                children: children(c),
            },
            InlineKind::Underline { children: c } => EditInlineKind::Underline {
                children: children(c),
            },
            InlineKind::Highlight { children: c } => EditInlineKind::Highlight {
                children: children(c),
            },
            InlineKind::Link {
                url,
                title,
                autolink,
                children: c,
            } => EditInlineKind::Link {
                url: url.clone(),
                title: title.clone(),
                autolink: *autolink,
                children: children(c),
            },
            InlineKind::Image {
                url,
                title,
                children: c,
            } => EditInlineKind::Image {
                url: url.clone(),
                title: title.clone(),
                children: children(c),
            },
            InlineKind::WikiLink {
                target,
                heading,
                embed,
                children: c,
            } => EditInlineKind::WikiLink {
                target: target.clone(),
                heading: heading.clone(),
                embed: *embed,
                children: children(c),
            },
            InlineKind::Date { start, end, .. } => EditInlineKind::Date {
                start: start.clone(),
                end: end.clone(),
            },
            InlineKind::Span { attrs, children: c } => EditInlineKind::Span {
                attrs: EditAttrs::from(attrs),
                children: children(c),
            },
            InlineKind::Math { text, display } => EditInlineKind::Math {
                text: text.clone(),
                display: *display,
            },
            InlineKind::Html { text } => EditInlineKind::Html { text: text.clone() },
            InlineKind::Comment { text } => EditInlineKind::Comment { text: text.clone() },
            InlineKind::Footnote { text } => EditInlineKind::Footnote { text: text.clone() },
        };
        EditInline::Node(Box::new(EditInlineNode {
            span: Some(node.span),
            kind,
        }))
    }
}
