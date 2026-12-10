//! The page body's examples, taken from `SPEC.md`, `COMPATIBILITY.md` and `README.md` by their anchors:
//!
//! - `ex-…` is canonical text: it reads back byte for byte kept, written out with origins, and written from its
//!   tree alone as a writer writes new blocks
//! - `read-…` reads as the tree its `Tree:` line states, at the detail the line gives. When the text after it says
//!   "A writer writes it as", the `ex-…` that follows is what writing its tree gives.
//!
//! Every failure is listed, so one run shows how far the crate is from the spec.

mod support;

use std::fs;
use std::path::Path;

use kioku_markdown::{
    parse, serialize, Attr, Attrs, Block, BlockKind, Document, EditAttrs, EditBlock, EditDocument,
    EditFrontmatter, EditInline, EditKind, EditRow, Inline, InlineKind,
};
use support::{save, untouched, written};

/// Examples whose `Tree:` line disagrees with the rest of the spec, until the spec settles them: the reason, and
/// the tree they read as. The test fails once one of them reads as its line, so the list stays true.
const SPEC_QUESTIONS: &[(&str, &str)] = &[];

struct Example {
    id: String,
    text: String,
    /// The `Tree:` line of a `read-` example, and the text after it up to the next example
    tree: Option<String>,
    after: String,
}

/// The examples of the documents, each document's in its order, so "A writer writes it as" finds the next of its own
fn examples() -> Vec<Example> {
    let mut out = Vec::new();
    for document in ["SPEC.md", "COMPATIBILITY.md", "README.md"] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(document);
        let text = fs::read_to_string(path).expect(document);
        out.extend(examples_in(&text));
    }
    let mut ids: Vec<&str> = out.iter().map(|e| e.id.as_str()).collect();
    ids.sort();
    for pair in ids.windows(2) {
        assert_ne!(pair[0], pair[1], "two examples are {}", pair[0]);
    }
    out
}

fn examples_in(spec: &str) -> Vec<Example> {
    let lines: Vec<&str> = spec.lines().collect();
    let mut out: Vec<Example> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let Some(id) = lines[i]
            .strip_prefix("<a id=\"")
            .and_then(|rest| rest.strip_suffix("\"></a>"))
        else {
            if let Some(last) = out.last_mut() {
                if last.tree.is_none() {
                    if let Some(tree) = lines[i].strip_prefix("Tree: ") {
                        last.tree = Some(tree.to_string());
                    }
                } else if !lines[i].trim().is_empty() {
                    last.after.push_str(lines[i]);
                    last.after.push('\n');
                }
            }
            i += 1;
            continue;
        };
        // The fenced `md` block after the anchor
        let mut j = i + 1;
        while !lines[j].trim_start().starts_with('`') {
            j += 1;
        }
        let fence = lines[j].trim_start();
        let ticks = fence.bytes().take_while(|&b| b == b'`').count();
        assert_eq!(&fence[ticks..], "md", "{id}: the example is an md block");
        let close = "`".repeat(ticks);
        let mut k = j + 1;
        let mut text = String::new();
        while lines[k] != close {
            text.push_str(lines[k]);
            text.push('\n');
            k += 1;
        }
        out.push(Example {
            id: id.to_string(),
            text,
            tree: None,
            after: String::new(),
        });
        // The tree line of a `read-` example follows its block
        if let Some(tree) = lines[k + 1..]
            .iter()
            .take_while(|l| !l.starts_with("<a id="))
            .find_map(|l| l.strip_prefix("Tree: "))
        {
            if id.starts_with("read-") {
                out.last_mut().unwrap().tree = Some(tree.to_string());
            }
        }
        i = k + 1;
    }
    for example in &mut out {
        if !example.id.starts_with("read-") {
            example.tree = None;
        }
    }
    out
}

#[test]
fn every_example_is_found() {
    let examples = examples();
    assert!(examples.len() >= 40, "{} examples", examples.len());
    for example in &examples {
        assert!(
            example.id.starts_with("ex-") || example.id.starts_with("read-"),
            "{}",
            example.id
        );
        if example.id.starts_with("read-") {
            assert!(example.tree.is_some(), "{} has no Tree: line", example.id);
        }
    }
}

#[test]
fn canonical_examples_round_trip() {
    let mut failures = Vec::new();
    let mut checked = 0;
    for example in examples().iter().filter(|e| e.id.starts_with("ex-")) {
        checked += 1;
        let text = &example.text;
        let document = parse(text);
        for (how, edit) in [
            ("kept", untouched(&document)),
            ("written with origins", written(&document)),
        ] {
            match save(&edit, text) {
                Ok(output) if output.text == *text => {}
                Ok(output) => failures.push(format!(
                    "{} {how}:\n--- expected\n{text}--- written\n{}",
                    example.id, output.text
                )),
                Err(error) => failures.push(format!("{} {how}: {error}", example.id)),
            }
        }
        let fresh = canonical(&document, text);
        match serialize(&fresh, "") {
            Ok(output) if output.text == *text => {}
            Ok(output) => failures.push(format!(
                "{} written new:\n--- expected\n{text}--- written\n{}",
                example.id, output.text
            )),
            Err(error) => failures.push(format!("{} written new: {error}", example.id)),
        }
    }
    report(checked, failures);
}

#[test]
fn read_examples_read_as_their_trees() {
    let mut failures = Vec::new();
    let mut checked = 0;
    let all = examples();
    for (i, example) in all.iter().enumerate() {
        let Some(tree) = &example.tree else {
            continue;
        };
        checked += 1;
        let document = parse(&example.text);
        let expected = expected_tree(tree);
        let actual = describe(&document);
        let question = SPEC_QUESTIONS.iter().find(|(id, _)| *id == example.id);
        match (compare(&expected, &actual), question) {
            (Err(error), None) => failures.push(format!(
                "{}: {error}\n  expected {tree}\n  read     {}",
                example.id,
                render(&actual)
            )),
            (Ok(()), Some((id, _))) => failures.push(format!(
                "{id} reads as its tree now: take it off SPEC_QUESTIONS"
            )),
            _ => {}
        }
        // "A writer writes it as": the next example is its canonical form
        let next = all.get(i + 1);
        if example.after.contains("A writer writes it as") {
            let next = next.expect("an example after `writes it as`");
            match serialize(&canonical(&document, &example.text), "") {
                Ok(output) if output.text == next.text => {}
                Ok(output) => failures.push(format!(
                    "{} written as {}:\n--- expected\n{}--- written\n{}",
                    example.id, next.id, next.text, output.text
                )),
                Err(error) => failures.push(format!("{} written: {error}", example.id)),
            }
        }
        // "After the paragraph is edited": the next example is the page with only that paragraph changed
        if example.after.contains("After the paragraph is edited") {
            let next = next.expect("an example after `After the paragraph is edited`");
            let edited = parse(&next.text);
            let mut edit = untouched(&document);
            let position = document
                .blocks
                .iter()
                .position(|b| matches!(b.kind, BlockKind::Paragraph { .. }))
                .expect("a paragraph");
            let mut node = EditBlock::written(&edited.blocks[position]);
            if let EditBlock::Node(node) = &mut node {
                node.span = Some(document.blocks[position].span);
            }
            edit.blocks[position] = node;
            match save(&edit, &example.text) {
                Ok(output) if output.text == next.text => {}
                Ok(output) => failures.push(format!(
                    "{} edited as {}:\n--- expected\n{}--- written\n{}",
                    example.id, next.id, next.text, output.text
                )),
                Err(error) => failures.push(format!("{} edited: {error}", example.id)),
            }
        }
    }
    report(checked, failures);
}

fn report(checked: usize, failures: Vec<String>) {
    assert!(
        failures.is_empty(),
        "{} of {checked} examples fail:\n\n{}",
        failures.len(),
        failures.join("\n\n")
    );
}

// MARK: - Writing a tree new

/// The page's tree written out as a writer writes new blocks: no spans, so no bytes are copied
fn canonical(document: &Document, text: &str) -> EditDocument {
    let mut edit = written(document);
    edit.frontmatter = document
        .frontmatter
        .as_ref()
        .map(|f| EditFrontmatter::Yaml {
            yaml: f.yaml.of(text).to_string(),
        });
    edit.blocks.iter_mut().for_each(strip_block);
    edit
}

fn strip_block(block: &mut EditBlock) {
    let EditBlock::Node(node) = block else {
        panic!("a written tree has no kept blocks");
    };
    node.span = None;
    match &mut node.kind {
        EditKind::Paragraph { content, attrs, .. } | EditKind::Heading { content, attrs, .. } => {
            content.iter_mut().for_each(strip_inline);
            strip_attrs(attrs);
        }
        EditKind::Item {
            attrs, children, ..
        }
        | EditKind::Quote {
            attrs, children, ..
        } => {
            strip_attrs(attrs);
            children.iter_mut().for_each(strip_block);
        }
        EditKind::Callout {
            title,
            attrs,
            children,
            ..
        }
        | EditKind::Container {
            title,
            attrs,
            children,
            ..
        } => {
            if let Some(title) = title {
                title.iter_mut().for_each(strip_inline);
            }
            strip_attrs(attrs);
            children.iter_mut().for_each(strip_block);
        }
        EditKind::FencedBlock { attrs, .. } => strip_attrs(attrs),
        EditKind::Table { rows, .. } => {
            for row in rows {
                if let EditRow::Row { span, cells } = row {
                    *span = None;
                    for cell in cells {
                        cell.span = None;
                        cell.content.iter_mut().for_each(strip_inline);
                    }
                }
            }
        }
        _ => {}
    }
}

fn strip_attrs(attrs: &mut Option<EditAttrs>) {
    if let Some(attrs) = attrs {
        attrs.span = None;
    }
}

fn strip_inline(node: &mut EditInline) {
    let EditInline::Node(node) = node else {
        panic!("a written tree has no kept inline nodes");
    };
    node.span = None;
    use kioku_markdown::EditInlineKind as K;
    match &mut node.kind {
        K::Emph { children }
        | K::Strong { children }
        | K::Strike { children }
        | K::Underline { children }
        | K::Highlight { children }
        | K::Link { children, .. }
        | K::Image { children, .. }
        | K::WikiLink { children, .. } => children.iter_mut().for_each(strip_inline),
        K::Span { attrs, children } => {
            attrs.span = None;
            children.iter_mut().for_each(strip_inline);
        }
        _ => {}
    }
}

// MARK: - Trees

/// A node of a tree as the spec's `Tree:` lines write it: `kind "title" {attrs} ^anchor [children]`
#[derive(Debug, Clone, PartialEq)]
struct Node {
    kind: String,
    title: Option<String>,
    attrs: Option<String>,
    anchor: Option<String>,
    /// `None` where the line doesn't say what the node holds
    children: Option<Vec<Node>>,
}

impl Node {
    fn new(kind: &str) -> Node {
        Node {
            kind: kind.to_string(),
            title: None,
            attrs: None,
            anchor: None,
            children: None,
        }
    }
}

/// The nodes a `Tree:` line states: an optional `title "…"`, then the backticked tree
fn expected_tree(line: &str) -> Vec<Node> {
    let mut out = Vec::new();
    let mut rest = line;
    if let Some(after) = rest.strip_prefix("title \"") {
        let end = after.find('"').expect("a closed title");
        let mut title = Node::new("title");
        title.title = Some(after[..end].to_string());
        out.push(title);
        rest = after[end + 1..].trim_start_matches([',', ' ']);
    }
    let start = rest.find('`').expect("a backticked tree");
    let end = start + 1 + rest[start + 1..].find('`').expect("a closed tree");
    let mut parser = TreeParser {
        text: &rest[start + 1..end],
        at: 0,
    };
    out.extend(parser.list());
    out
}

struct TreeParser<'t> {
    text: &'t str,
    at: usize,
}

impl TreeParser<'_> {
    fn rest(&self) -> &str {
        &self.text[self.at..]
    }

    fn skip_spaces(&mut self) {
        while self.rest().starts_with(' ') {
            self.at += 1;
        }
    }

    fn list(&mut self) -> Vec<Node> {
        let mut nodes = vec![self.node()];
        loop {
            self.skip_spaces();
            if self.rest().starts_with(',') {
                self.at += 1;
                nodes.push(self.node());
            } else {
                return nodes;
            }
        }
    }

    fn node(&mut self) -> Node {
        self.skip_spaces();
        let end = self
            .rest()
            .find(['"', '{', '^', '[', ',', ']'])
            .unwrap_or(self.rest().len());
        let phrase = self.rest()[..end].trim().to_string();
        self.at += end;
        let kind = if phrase.contains("page link") {
            "page link".to_string()
        } else {
            phrase
        };
        let mut node = Node::new(&kind);
        self.skip_spaces();
        if self.rest().starts_with('"') {
            let close = 1 + self.rest()[1..].find('"').expect("a closed quote");
            node.title = Some(self.rest()[1..close].to_string());
            self.at += close + 1;
            self.skip_spaces();
        }
        if self.rest().starts_with('{') {
            let close = self.rest().find('}').expect("closed braces");
            node.attrs = Some(self.rest()[..=close].to_string());
            self.at += close + 1;
            self.skip_spaces();
        }
        if self.rest().starts_with('^') {
            let len = self.rest()[1..]
                .find(|c: char| !(c.is_ascii_alphanumeric() || c == '-'))
                .map_or(self.rest().len(), |i| i + 1);
            node.anchor = Some(self.rest()[1..len].to_string());
            self.at += len;
            self.skip_spaces();
        }
        if self.rest().starts_with('[') {
            self.at += 1;
            node.children = Some(self.list());
            self.skip_spaces();
            assert!(
                self.rest().starts_with(']'),
                "a closed list at {:?}",
                self.rest()
            );
            self.at += 1;
        }
        node
    }
}

/// The page as a tree in the spec's terms: a title read from a heading, lists holding their items
fn describe(document: &Document) -> Vec<Node> {
    let mut out = Vec::new();
    let mut blocks = document.blocks.as_slice();
    if let Some(title) = &document.leading_heading {
        let mut node = Node::new("title");
        node.title = Some(title.text.clone());
        out.push(node);
        blocks = &blocks[1..];
    }
    out.extend(describe_blocks(blocks));
    out
}

fn describe_blocks(blocks: &[Block]) -> Vec<Node> {
    let mut out: Vec<Node> = Vec::new();
    let mut list: Option<kioku_markdown::Span> = None;
    for block in blocks {
        let node = describe_block(block);
        if let BlockKind::Item { list: l, .. } = &block.kind {
            if list == Some(l.span) {
                out.last_mut()
                    .and_then(|n| n.children.as_mut())
                    .expect("the list")
                    .push(node);
            } else {
                let mut holder = Node::new("list");
                holder.children = Some(vec![node]);
                out.push(holder);
                list = Some(l.span);
            }
            continue;
        }
        list = None;
        out.push(node);
    }
    out
}

fn describe_block(block: &Block) -> Node {
    let text_of = |content: &[Inline]| kioku_markdown::plain_text(content);
    let mut node = match &block.kind {
        BlockKind::Paragraph { content, .. } => {
            let mut node = Node::new("paragraph");
            node.children = Some(describe_inlines(content));
            node
        }
        BlockKind::Heading { content, .. } => {
            let mut node = Node::new("heading");
            node.title = Some(text_of(content));
            node
        }
        BlockKind::Item { children, .. } => {
            let mut node = Node::new("item");
            node.children = Some(describe_blocks(children));
            node
        }
        BlockKind::Quote { children, .. } => {
            let mut node = Node::new("quote");
            node.children = Some(describe_blocks(children));
            node
        }
        BlockKind::Callout {
            title, children, ..
        } => {
            let mut node = Node::new("callout");
            node.title = title.as_ref().map(|t| text_of(&t.content));
            node.children = Some(describe_blocks(children));
            node
        }
        BlockKind::Container {
            name,
            title,
            children,
            ..
        } => {
            let mut node = Node::new(name);
            node.title = title.as_ref().map(|t| text_of(&t.content));
            node.children = Some(describe_blocks(children));
            node
        }
        BlockKind::Code { .. } => Node::new("code"),
        BlockKind::FencedBlock { name, .. } => Node::new(&format!("fence {name}")),
        BlockKind::Math { .. } => Node::new("math"),
        BlockKind::Table { .. } => Node::new("table"),
        BlockKind::Rule => Node::new("divider"),
        BlockKind::Html { .. } => Node::new("html"),
        BlockKind::Comment { .. } => Node::new("comment"),
        BlockKind::Footnote { .. } => Node::new("footnote definition"),
        BlockKind::Definition { .. } => Node::new("link reference definition"),
        BlockKind::AnchorLine { .. } => Node::new("anchor line"),
        other => panic!("a block the spec's trees don't name: {other:?}"),
    };
    let (attrs, anchor) = match &block.kind {
        BlockKind::Paragraph { attrs, anchor, .. }
        | BlockKind::Heading { attrs, anchor, .. }
        | BlockKind::Item { attrs, anchor, .. }
        | BlockKind::Quote { attrs, anchor, .. }
        | BlockKind::Callout { attrs, anchor, .. }
        | BlockKind::Container { attrs, anchor, .. }
        | BlockKind::Code { attrs, anchor, .. }
        | BlockKind::FencedBlock { attrs, anchor, .. } => (attrs.as_ref(), anchor.as_ref()),
        _ => (None, None),
    };
    node.attrs = attrs.map(render_attrs);
    node.anchor = anchor.map(|a| a.id.clone());
    node
}

fn describe_inlines(nodes: &[Inline]) -> Vec<Node> {
    let mut out: Vec<Node> = Vec::new();
    for inline in nodes {
        let node = match &inline.kind {
            InlineKind::Text { .. } | InlineKind::SoftBreak | InlineKind::LineBreak => {
                if out.last().is_some_and(|n| n.kind == "text") {
                    continue;
                }
                Node::new("text")
            }
            InlineKind::Math { text, .. } => {
                let mut node = Node::new("math");
                node.title = Some(text.clone());
                node
            }
            InlineKind::WikiLink { .. } => Node::new("page link"),
            InlineKind::Date { .. } => Node::new("mention"),
            InlineKind::Html { .. } => Node::new("html"),
            InlineKind::Code { .. } => Node::new("code"),
            InlineKind::Link { .. } => Node::new("link"),
            InlineKind::Image { .. } => Node::new("image"),
            InlineKind::Comment { .. } => Node::new("comment"),
            InlineKind::Footnote { .. } => Node::new("footnote"),
            InlineKind::Span { .. } => Node::new("span"),
            InlineKind::Emph { .. } => Node::new("emphasis"),
            InlineKind::Strong { .. } => Node::new("strong"),
            InlineKind::Strike { .. } => Node::new("strikethrough"),
            InlineKind::Underline { .. } => Node::new("underline"),
            InlineKind::Highlight { .. } => Node::new("highlight"),
            other => panic!("an inline node the spec's trees don't name: {other:?}"),
        };
        out.push(node);
    }
    out
}

fn render_attrs(attrs: &Attrs) -> String {
    let parts: Vec<String> = attrs
        .entries
        .iter()
        .map(|entry| match entry {
            Attr::Pair { key, value } => format!("{key}={value}"),
            Attr::Id { id } => format!("#{id}"),
            Attr::Class { class } => format!(".{class}"),
        })
        .collect();
    format!("{{{}}}", parts.join(" "))
}

fn render(nodes: &[Node]) -> String {
    nodes
        .iter()
        .map(|n| {
            let mut out = n.kind.clone();
            if let Some(title) = &n.title {
                out.push_str(&format!(" {title:?}"));
            }
            if let Some(attrs) = &n.attrs {
                out.push(' ');
                out.push_str(attrs);
            }
            if let Some(anchor) = &n.anchor {
                out.push_str(&format!(" ^{anchor}"));
            }
            if let Some(children) = &n.children {
                out.push_str(&format!(" [{}]", render(children)));
            }
            out
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// Compares at the detail `expected` gives: its titles and children where it states them, and attributes and
/// anchors always, so a node it gives none must have none
fn compare(expected: &[Node], actual: &[Node]) -> Result<(), String> {
    if expected.len() != actual.len() {
        return Err(format!(
            "{} nodes where {} are expected",
            actual.len(),
            expected.len()
        ));
    }
    for (e, a) in expected.iter().zip(actual) {
        if e.kind != a.kind {
            return Err(format!("{} where {} is expected", a.kind, e.kind));
        }
        if e.title.is_some() && e.title != a.title {
            return Err(format!(
                "{} titled {:?}, not {:?}",
                a.kind, a.title, e.title
            ));
        }
        if e.attrs != a.attrs {
            return Err(format!("{} with {:?}, not {:?}", a.kind, a.attrs, e.attrs));
        }
        if e.anchor != a.anchor {
            return Err(format!(
                "{} anchored {:?}, not {:?}",
                a.kind, a.anchor, e.anchor
            ));
        }
        if let Some(children) = &e.children {
            compare(children, a.children.as_deref().unwrap_or(&[]))
                .map_err(|error| format!("in {}: {error}", e.kind))?;
        }
    }
    Ok(())
}
