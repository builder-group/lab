//! The tree [`serialize`](crate::serialize) writes: the editor's page, where nodes the person didn't touch are
//! [`Keep`] references into the page as it was read, and changed or new nodes are written out in full.
//!
//! A written node may name the node it was read as in `span`. That's its origin: the serializer keeps the
//! origin's formatting where it still fits, such as a list marker, an item's indent, a heading's closing `#`s or
//! the spaces before `{attrs}`, and the bytes between it and neighbors that stood next to it before.
//!
//! In JSON a kept node is `{"span": [start, end]}` and nothing else. A written node has a `type` and the fields
//! below, with an optional `span`.

use serde::{Deserialize, Serialize};

use crate::ast::{Align, Attr, Block, BlockKind, Document, Inline, InlineKind, ListKind, Span};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EditDocument {
    /// `None` writes no frontmatter
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frontmatter: Option<EditFrontmatter>,
    pub blocks: Vec<EditBlock>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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
    },
    Heading {
        level: u8,
        /// Underlined with `===` or `---`; only levels 1 and 2 can be
        #[serde(default, skip_serializing_if = "is_false")]
        setext: bool,
        content: Vec<EditInline>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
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
        children: Vec<EditBlock>,
    },
    Quote {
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
        children: Vec<EditBlock>,
    },
    /// `:::name Title {attrs}` … `:::`. The fence is as long as it must be to hold the directives inside it.
    Directive {
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<Vec<EditInline>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<EditAttrs>,
        /// `false` leaves it without a closing fence, when it's the last block in its container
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
    Fence {
        name: String,
        /// The whole info string, `kioku-name` and what follows it; empty writes `kioku-name`
        #[serde(default, skip_serializing_if = "String::is_empty")]
        info: String,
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
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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
        let kind = match &block.kind {
            BlockKind::Paragraph { content, attrs: a } => EditKind::Paragraph {
                content: EditInline::written_all(content),
                attrs: attrs(a),
            },
            BlockKind::Heading {
                level,
                setext,
                content,
                attrs: a,
            } => EditKind::Heading {
                level: *level,
                setext: *setext,
                content: EditInline::written_all(content),
                attrs: attrs(a),
            },
            BlockKind::Item {
                list,
                number,
                task,
                children: c,
                ..
            } => EditKind::Item {
                list: list.kind,
                number: *number,
                task: task.as_ref().map(|t| t.checked),
                children: children(c),
            },
            BlockKind::Quote { children: c } => EditKind::Quote {
                children: children(c),
            },
            BlockKind::Callout {
                kind,
                metadata,
                fold,
                title,
                attrs: a,
                children: c,
            } => EditKind::Callout {
                kind: kind.clone(),
                metadata: metadata.clone(),
                fold: *fold,
                title: title.as_ref().map(|t| EditInline::written_all(&t.content)),
                attrs: attrs(a),
                children: children(c),
            },
            BlockKind::Directive {
                name,
                title,
                attrs: a,
                closed,
                children: c,
                ..
            } => EditKind::Directive {
                name: name.clone(),
                title: title.as_ref().map(|t| EditInline::written_all(&t.content)),
                attrs: attrs(a),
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
                info,
                text,
                closed,
                ..
            } => EditKind::Fence {
                name: name.clone(),
                info: info.clone(),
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
