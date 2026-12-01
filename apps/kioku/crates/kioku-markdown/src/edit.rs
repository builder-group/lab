//! The tree [`serialize`](crate::serialize) writes: the editor's page, where nodes the person didn't touch are
//! [`Keep`] references into the page as it was read, and changed or new nodes are written out in full.
//!
//! A written node may name the node it was read as in `span`. That's its origin: the serializer keeps the
//! origin's formatting where it still fits, such as a list marker, an item's indent, a heading's closing `#`s or
//! the spaces before `{attrs}`, and the bytes between it and neighbors that stood next to it before.
//!
//! In JSON a kept node is `{"span": [start, end]}` and nothing else. A written node has a `type` and the fields
//! below, with an optional `span`.

use serde::de::Error as _;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use crate::ast::{Align, Attr, Block, BlockKind, Document, Inline, InlineKind, ListKind, Span};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EditDocument {
    /// `None` writes no frontmatter
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frontmatter: Option<EditFrontmatter>,
    pub blocks: Vec<EditBlock>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum EditFrontmatter {
    /// The frontmatter as it was, by its span
    Keep(Keep),
    /// New YAML, written between `---` lines
    Yaml { yaml: String },
}

/// A node the person didn't touch, by its span in the page as it was read. Its bytes are copied, with only the
/// line prefixes changed when it moved into another container.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Keep {
    pub span: Span,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum EditBlock {
    Keep(Keep),
    Node(Box<EditNode>),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EditNode {
    /// The block this one was read as, if any
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
    #[serde(flatten)]
    pub kind: EditKind,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum EditKind {
    Paragraph {
        content: Vec<EditInline>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
    },
    Heading {
        level: u8,
        /// Underlined with `===` or `---`; only levels 1 and 2 can be
        #[serde(default, skip_serializing_if = "is_false")]
        setext: bool,
        content: Vec<EditInline>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
    },
    /// A list item. Consecutive items of the same kind form one list, with the marker of the items around them.
    Item {
        list: ListKind,
        /// The number of an ordered item; without one, the one before it plus one
        #[serde(default, skip_serializing_if = "Option::is_none")]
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
        children: Vec<EditBlock>,
    },
    Quote {
        /// Written at the end of its first paragraph
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        children: Vec<EditBlock>,
    },
    Callout {
        kind: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        metadata: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        fold: Option<char>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<Vec<EditInline>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        children: Vec<EditBlock>,
    },
    /// A container, `:::name Title {attrs}` … `:::`, its colons counted by section 9.4 of the spec
    Directive {
        /// The identity, `toggle` or a third party's `acme-quiz@1`
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<Vec<EditInline>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        /// `false` leaves it without a closing line, when it's the last block in its container
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
        children: Vec<EditBlock>,
    },
    Code {
        #[serde(default, skip_serializing_if = "String::is_empty")]
        info: String,
        /// The code, each line ending with a line ending
        text: String,
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
    },
    /// A fenced block, ```` ```kioku-name@1 {attrs} ```` and its YAML
    Fence {
        /// The family after `kioku-`, empty for a bare `kioku`, or a third party's whole identity
        name: String,
        /// The `@N` to write; without one, the family's current version, see [`fence_version`](crate::fence_version)
        #[serde(default, skip_serializing_if = "Option::is_none")]
        version: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// The block anchor's id; without one, a node with an origin keeps its origin's
        #[serde(default, skip_serializing_if = "Option::is_none")]
        anchor: Option<String>,
        text: String,
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
    },
    Math {
        text: String,
        #[serde(default = "yes", skip_serializing_if = "is_true")]
        closed: bool,
    },
    Table {
        align: Vec<Align>,
        /// The header row first
        rows: Vec<EditRow>,
    },
    Rule,
    Html {
        text: String,
    },
    /// The reserved blocks, written as their lines: a block comment, a footnote definition, a link reference
    /// definition and an anchor line
    Comment {
        text: String,
    },
    Footnote {
        text: String,
    },
    Definition {
        text: String,
    },
    AnchorLine {
        text: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum EditRow {
    Keep(Keep),
    Row {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        span: Option<Span>,
        cells: Vec<EditCell>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EditCell {
    /// The cell this one was read as, if any
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
    pub content: Vec<EditInline>,
}

/// `{key=value .class #id}`. Written in Kioku's order, `color` and `background` first, then other keys, ids and
/// classes; kept as written when `span` names attributes with the same entries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EditAttrs {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
    pub entries: Vec<Attr>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum EditInline {
    Keep(Keep),
    Node(Box<EditInlineNode>),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EditInlineNode {
    /// The inline node this one was read as, if any
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
    #[serde(flatten)]
    pub kind: EditInlineKind,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum EditInlineKind {
    /// Written with the escapes it needs to read back as this text
    Text {
        text: String,
    },
    SoftBreak,
    LineBreak,
    Code {
        text: String,
    },
    Emph {
        children: Vec<EditInline>,
    },
    Strong {
        children: Vec<EditInline>,
    },
    Strike {
        children: Vec<EditInline>,
    },
    Underline {
        children: Vec<EditInline>,
    },
    Highlight {
        children: Vec<EditInline>,
    },
    Link {
        url: String,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        title: String,
        #[serde(default, skip_serializing_if = "is_false")]
        autolink: bool,
        children: Vec<EditInline>,
    },
    Image {
        url: String,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        title: String,
        children: Vec<EditInline>,
    },
    WikiLink {
        target: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        heading: Option<String>,
        #[serde(default, skip_serializing_if = "is_false")]
        embed: bool,
        children: Vec<EditInline>,
    },
    Date {
        value: String,
    },
    Span {
        attrs: EditAttrs,
        children: Vec<EditInline>,
    },
    Math {
        text: String,
        #[serde(default, skip_serializing_if = "is_false")]
        display: bool,
    },
    Html {
        text: String,
    },
    /// A comment in a line or a footnote reference, written as it is
    Comment {
        text: String,
    },
    Footnote {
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

// MARK: - From a parsed page

impl EditDocument {
    /// The page with nothing changed: every top-level block and the frontmatter kept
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
    pub fn keep(block: &Block) -> EditBlock {
        EditBlock::Keep(Keep { span: block.span })
    }

    /// The block written out in full, down to its text, with every node naming its origin
    pub fn written(block: &Block) -> EditBlock {
        EditBlock::Node(Box::new(EditNode::from_block(block, &|b| {
            EditBlock::written(b)
        })))
    }
}

impl EditNode {
    /// The block written out, its own inline content in full, its child blocks made by `child`
    pub fn from_block(block: &Block, child: &dyn Fn(&Block) -> EditBlock) -> EditNode {
        let children = |blocks: &[Block]| blocks.iter().map(child).collect::<Vec<_>>();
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
            BlockKind::Directive {
                name,
                title,
                attrs: a,
                anchor: n,
                closed,
                children: c,
                ..
            } => EditKind::Directive {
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
                text: text.clone(),
                closed: *closed,
            },
            BlockKind::Fence {
                name,
                version,
                attrs: a,
                anchor: n,
                text,
                closed,
                ..
            } => EditKind::Fence {
                name: name.clone(),
                version: *version,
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

impl EditInline {
    pub fn keep(node: &Inline) -> EditInline {
        EditInline::Keep(Keep { span: node.span })
    }

    pub fn written_all(nodes: &[Inline]) -> Vec<EditInline> {
        nodes.iter().map(EditInline::written).collect()
    }

    /// The node written out in full, with every node naming its origin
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
            InlineKind::Date { value, .. } => EditInlineKind::Date {
                value: value.clone(),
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

fn is_false(value: &bool) -> bool {
    !*value
}

fn is_true(value: &bool) -> bool {
    *value
}

fn yes() -> bool {
    true
}
