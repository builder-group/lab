//! The span-validity check shared by the corpus test and the run over real pages: every node's bytes,
//! `text[span]`, parse on their own to the same node.
//!
//! A nested block's lines carry its containers' prefixes (`> `, a list item's indent), so they are removed before
//! the bytes are parsed again: from each line after the first, up to as many spaces, tabs and `>` as the block's
//! first line is indented by. When nothing was removed, the spans of the new parse must match too, shifted.

use kioku_markdown::{
    parse, parse_inline, plain_text, Block, BlockKind, Document, Inline, InlineKind, Span,
};
use serde_json::Value;

#[derive(Default)]
pub struct Report {
    pub errors: Vec<String>,
    /// Nodes the check can't judge on their own bytes, such as reference links, whose definition is elsewhere
    pub skipped: usize,
    pub checked: usize,
}

pub fn check(text: &str, document: &Document) -> Report {
    let mut checker = Checker {
        text,
        definitions: definitions(text),
        cell: false,
        links: 0,
        carrying: None,
        report: Report::default(),
    };
    if let Some(frontmatter) = &document.frontmatter {
        checker.bounds("frontmatter", frontmatter.span, Span::new(0, text.len()));
        checker.bounds("frontmatter yaml", frontmatter.yaml, frontmatter.span);
    }
    checker.blocks(&document.blocks, Span::new(0, text.len()));
    checker.report
}

struct Checker<'t> {
    text: &'t str,
    /// The page's link reference definitions, added to a block that needs them
    definitions: String,
    /// Inside a table cell, where `\|` is a `|` before inline parsing
    cell: bool,
    /// How many links the node is inside of: a link's text can't hold another link, so it's parsed in one
    links: usize,
    /// The span of a block whose lead text ends with its list item's or quote's attributes, which it reads as its
    /// own when parsed alone
    carrying: Option<Span>,
    report: Report,
}

impl Checker<'_> {
    fn error(&mut self, what: &str, span: Span, message: String) {
        let source: String = self
            .text
            .get(span.start..span.end)
            .unwrap_or("<bad span>")
            .chars()
            .take(80)
            .collect();
        self.report
            .errors
            .push(format!("{what} at {span:?} {source:?}: {message}"));
    }

    fn bounds(&mut self, what: &str, span: Span, parent: Span) -> bool {
        let fits = span.start <= span.end && span.start >= parent.start && span.end <= parent.end;
        if !fits || !self.text.is_char_boundary(span.start) || !self.text.is_char_boundary(span.end)
        {
            self.error(
                what,
                span,
                format!("outside {parent:?} or off a character boundary"),
            );
            return false;
        }
        true
    }

    fn siblings(&mut self, what: &str, spans: impl Iterator<Item = Span>) {
        let mut end = 0;
        for span in spans {
            if span.start < end {
                self.error(
                    what,
                    span,
                    format!("overlaps the node before it, which ends at {end}"),
                );
            }
            end = end.max(span.end);
        }
    }

    fn blocks(&mut self, blocks: &[Block], parent: Span) {
        self.siblings("block", blocks.iter().map(|b| b.span));
        for block in blocks {
            if self.bounds("block", block.span, parent) {
                self.block(block);
            }
        }
    }

    fn block(&mut self, block: &Block) {
        self.reparse_block(block);
        let carries = match &block.kind {
            BlockKind::Item { attrs, anchor, .. } | BlockKind::Quote { attrs, anchor, .. } => {
                attrs.is_some() || anchor.is_some() || self.carrying == Some(block.span)
            }
            _ => false,
        };
        if carries {
            self.carrying = block.children().first().map(|b| b.span);
        }
        match &block.kind {
            BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } => {
                self.inlines(content, block.span)
            }
            BlockKind::Item {
                children, marker, ..
            } => {
                self.bounds("item marker", *marker, block.span);
                self.blocks(children, block.span);
            }
            BlockKind::Quote { children, .. } => self.blocks(children, block.span),
            BlockKind::Callout {
                title, children, ..
            }
            | BlockKind::Container {
                title, children, ..
            } => {
                if let Some(title) = title {
                    if self.bounds("title", title.span, block.span) {
                        self.reparse_inlines("title", title.span, &title.content);
                        self.inlines(&title.content, title.span);
                    }
                }
                self.blocks(children, block.span);
            }
            BlockKind::Table { rows, .. } => {
                for row in rows {
                    self.bounds("row", row.span, block.span);
                    for cell in &row.cells {
                        if self.bounds("cell", cell.span, row.span) {
                            self.cell = true;
                            self.inlines(&cell.content, row.span);
                            self.cell = false;
                        }
                    }
                }
            }
            BlockKind::Code { source, .. }
            | BlockKind::FencedBlock { source, .. }
            | BlockKind::Math { source, .. } => {
                self.bounds("code source", *source, block.span);
            }
            // The other blocks hold no nodes
            _ => {}
        }
    }

    fn reparse_block(&mut self, block: &Block) {
        if matches!(block.kind, BlockKind::Code { fenced: false, .. }) {
            // Indented code needs its indent, which its span starts after
            self.report.skipped += 1;
            return;
        }
        self.report.checked += 1;
        // An empty line is a block of its blank line alone
        if block.is_empty_line() {
            let line = self.text[..block.span.start].rfind(['\n', '\r']);
            let before = &self.text[line.map_or(0, |at| at + 1)..block.span.start];
            let after = self.text[block.span.end..].starts_with(['\n', '\r']);
            if !after || !before.chars().all(|c| matches!(c, ' ' | '\t' | '>')) {
                self.error("empty line", block.span, "isn't a blank line".into());
            }
            return;
        }
        let expected = shape(&block_value(block), None);
        // A block's last line ends with its line ending, which an unclosed fence's text holds
        let ending = line_ending(&self.text[block.span.end..]);
        // How far the block is indented within its container isn't known here, such as a nested list's marker
        // written two spaces in, so up to three columns of it are tried
        let mut first = None;
        for lead in 0..=3 {
            let Some(dedented) = dedent(self.text, block.span, lead) else {
                break;
            };
            let mut found = self.parse_block(&format!("{}{ending}", dedented.text), &expected);
            if self.carrying == Some(block.span) {
                if let Some(Value::Object(map)) = found.as_mut() {
                    map.remove("attrs");
                    map.remove("anchor");
                }
            }
            if found.as_ref().is_some_and(|b| shape(b, None) == expected) {
                let spans = shape(&block_value(block), Some(block.span.start as i64));
                if lead == 0
                    && !dedented.shifted
                    && found.as_ref().map(|b| shape(b, Some(0))) != Some(spans)
                {
                    self.error("block", block.span, "parses with other spans".into());
                }
                return;
            }
            first.get_or_insert((found, dedented.lazy));
        }
        match first {
            Some((_, true)) => self.report.skipped += 1,
            Some((Some(found), false)) => self.error(
                "block",
                block.span,
                format!("parses to {}", brief(&shape(&found, None))),
            ),
            _ => self.error("block", block.span, "parses to nothing".into()),
        }
    }

    /// The first block of `source` as JSON, parsed again with the page's link definitions when it doesn't have
    /// the `expected` shape without them
    fn parse_block(&self, source: &str, expected: &Value) -> Option<Value> {
        let found = parse(source).blocks.first().map(block_value);
        if found.as_ref().is_some_and(|b| shape(b, None) == *expected)
            || self.definitions.is_empty()
        {
            return found;
        }
        parse(&format!("{source}\n\n{}", self.definitions))
            .blocks
            .first()
            .map(block_value)
    }

    fn inlines(&mut self, nodes: &[Inline], parent: Span) {
        self.siblings("inline", nodes.iter().map(|n| n.span));
        for node in nodes {
            if !self.bounds("inline", node.span, parent) {
                continue;
            }
            self.inline(node);
            match &node.kind {
                InlineKind::Emph { children }
                | InlineKind::Strong { children }
                | InlineKind::Strike { children }
                | InlineKind::Underline { children }
                | InlineKind::Highlight { children }
                | InlineKind::WikiLink { children, .. } => self.inlines(children, node.span),
                InlineKind::Link { children, .. } | InlineKind::Image { children, .. } => {
                    self.links += 1;
                    self.inlines(children, node.span);
                    self.links -= 1;
                }
                InlineKind::Span { attrs, children } => {
                    self.bounds("span attrs", attrs.span, node.span);
                    self.inlines(children, node.span);
                }
                _ => {}
            }
        }
    }

    fn inline(&mut self, node: &Inline) {
        let source = &self.text[node.span.start..node.span.end];
        match &node.kind {
            InlineKind::LineBreak if self.cell => {
                self.report.checked += 1;
                if !is_break_tag(source) {
                    self.error("break", node.span, "isn't a `<br>` tag".into());
                }
            }
            InlineKind::SoftBreak | InlineKind::LineBreak => {
                if !source.ends_with('\n') {
                    self.error("break", node.span, "doesn't end a line".into());
                }
            }
            InlineKind::Text { text } => {
                self.report.checked += 1;
                let (source, _) = self.source(node.span);
                // Delimiters comrak left as text, such as an unmatched `**`, may pair up when parsed alone, so
                // reading the escapes and entities is enough
                let found = plain_text(&self.parse_inline(&source));
                if found.trim() != text.trim() && unescape(&source).trim() != text.trim() {
                    self.error(
                        "text",
                        node.span,
                        format!("parses to {found:?}, not {text:?}"),
                    );
                }
            }
            InlineKind::Html { text } => {
                // Alone on a line, a tag would start an HTML block
                self.report.checked += 1;
                if text != source {
                    self.error("html", node.span, format!("holds {text:?}"));
                }
            }
            InlineKind::Link {
                autolink: false, ..
            }
            | InlineKind::Image { .. }
                if !source.ends_with(')') =>
            {
                // A reference link: its destination is defined elsewhere on the page
                self.report.skipped += 1;
            }
            _ => self.reparse_inlines("inline", node.span, std::slice::from_ref(node)),
        }
    }

    /// Inline bytes to parse again, and whether they differ from `text[span]`
    fn source(&self, span: Span) -> (String, bool) {
        let Dedented { text, shifted, .. } = dedent(self.text, span, 0).expect("no lead to keep");
        if self.cell && text.contains("\\|") {
            return (text.replace("\\|", "|"), true);
        }
        (text, shifted)
    }

    /// Inline Markdown, read inside a link's text when the node is, with `<br>` a line break in a cell
    fn parse_inline(&self, source: &str) -> Vec<Inline> {
        let mut nodes = self.parse_inline_in_link(source);
        if self.cell {
            cell_breaks(&mut nodes);
        }
        nodes
    }

    fn parse_inline_in_link(&self, source: &str) -> Vec<Inline> {
        if self.links == 0 {
            return parse_inline(source);
        }
        let wrapped = parse_inline(&format!("[{source}](#)"));
        match wrapped.as_slice() {
            [Inline {
                kind: InlineKind::Link { children, .. },
                ..
            }] => {
                let mut children = children.clone();
                shift(&mut children);
                children
            }
            _ => wrapped,
        }
    }

    fn reparse_inlines(&mut self, what: &str, span: Span, nodes: &[Inline]) {
        self.report.checked += 1;
        let (source, shifted) = self.source(span);
        let found = self.parse_inline(&source);
        let expected = inlines_value(nodes);
        if shape(&inlines_value(&found), None) != shape(&expected, None) {
            self.error(
                what,
                span,
                format!("parses to {}", brief(&inlines_value(&found))),
            );
        } else if !shifted
            && shape(&inlines_value(&found), Some(0)) != shape(&expected, Some(span.start as i64))
        {
            self.error(what, span, "parses with other spans".into());
        }
    }
}

/// The span's bytes with its containers' prefixes removed from the lines after the first
pub struct Dedented {
    pub text: String,
    /// Whether any prefix was removed, so spans differ from the original's
    pub shifted: bool,
    /// Whether a line had less prefix than the first: a lazy continuation, which may read differently alone
    pub lazy: bool,
}

/// `lead` keeps that many columns of the first line's indent, as spaces before it
pub fn dedent(text: &str, span: Span, lead: usize) -> Option<Dedented> {
    let source = &text[span.start..span.end];
    let line_start = text[..span.start].rfind('\n').map_or(0, |i| i + 1);
    let indent = (span.start - line_start).checked_sub(lead)?;
    let mut out = Dedented {
        text: " ".repeat(lead),
        shifted: lead > 0,
        lazy: false,
    };
    for (i, line) in source.split_inclusive('\n').enumerate() {
        if i == 0 {
            out.text.push_str(line);
            continue;
        }
        let strip = line
            .bytes()
            .take(indent)
            .take_while(|b| matches!(b, b' ' | b'\t' | b'>'))
            .count();
        out.shifted |= strip > 0;
        out.lazy |= strip < indent && !line.trim().is_empty();
        out.text.push_str(&line[strip..]);
    }
    Some(out)
}

fn is_break_tag(source: &str) -> bool {
    matches!(
        source.to_ascii_lowercase().as_str(),
        "<br>" | "<br/>" | "<br />"
    )
}

/// A cell's `<br>` tags as line breaks, as a cell reads them
fn cell_breaks(nodes: &mut [Inline]) {
    for node in nodes {
        if matches!(&node.kind, InlineKind::Html { text } if is_break_tag(text)) {
            node.kind = InlineKind::LineBreak;
            continue;
        }
        match &mut node.kind {
            InlineKind::Span { children, .. }
            | InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::WikiLink { children, .. } => cell_breaks(children),
            _ => {}
        }
    }
}

/// Spans moved back by the `[` a link's text was wrapped in
fn shift(nodes: &mut [Inline]) {
    for node in nodes {
        node.span = Span::new(node.span.start - 1, node.span.end - 1);
        match &mut node.kind {
            InlineKind::Span { attrs, children } => {
                attrs.span = Span::new(attrs.span.start - 1, attrs.span.end - 1);
                shift(children);
            }
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::WikiLink { children, .. } => shift(children),
            _ => {}
        }
    }
}

/// Backslash escapes and entities read, each entity by parsing it alone
fn unescape(source: &str) -> String {
    let mut out = String::new();
    let mut rest = source;
    while let Some(c) = rest.chars().next() {
        let next = rest[c.len_utf8()..].chars().next();
        if c == '\\' && next.is_some_and(|n| n.is_ascii_punctuation()) {
            out.push(next.unwrap_or_default());
            rest = &rest[2..];
        } else if let Some(end) = rest.find(';').filter(|&end| c == '&' && end < 34) {
            out.push_str(&plain_text(&parse_inline(&rest[..=end])));
            rest = &rest[end + 1..];
        } else {
            out.push(c);
            rest = &rest[c.len_utf8()..];
        }
    }
    out
}

fn line_ending(after: &str) -> &str {
    if after.starts_with("\r\n") {
        "\r\n"
    } else if after.starts_with('\n') {
        "\n"
    } else {
        ""
    }
}

/// Link reference definition lines, found roughly: enough to give a reference link its target
fn definitions(text: &str) -> String {
    text.lines()
        .map(str::trim)
        .filter(|line| line.starts_with('[') && !line.starts_with("[[") && line.contains("]:"))
        .collect::<Vec<_>>()
        .join("\n")
}

fn block_value(block: &Block) -> Value {
    serde_json::to_value(block).expect("blocks serialize")
}

fn inlines_value(nodes: &[Inline]) -> Value {
    serde_json::to_value(nodes).expect("inlines serialize")
}

/// The node as JSON for comparing: without spans when `offset` is `None`, else with spans shifted back by it. A
/// list item's list and every block's lead are left out: alone, an item is a list of its own, at no indent.
fn shape(value: &Value, offset: Option<i64>) -> Value {
    match value {
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (key, value) in map {
                let is_span = matches!(key.as_str(), "span" | "marker" | "source" | "yaml");
                if key == "lead" {
                } else if key == "list" {
                    out.insert(
                        key.clone(),
                        Value::String(value["kind"].to_string() + &value["delimiter"].to_string()),
                    );
                } else if is_span {
                    if let (Some(offset), Some([s, e])) =
                        (offset, value.as_array().map(Vec::as_slice))
                    {
                        let shift = |v: &Value| Value::from(v.as_i64().unwrap_or(0) - offset);
                        out.insert(key.clone(), Value::Array(vec![shift(s), shift(e)]));
                    }
                } else {
                    out.insert(key.clone(), shape(value, offset));
                }
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.iter().map(|v| shape(v, offset)).collect()),
        _ => value.clone(),
    }
}

fn brief(value: &Value) -> String {
    let text = value.to_string();
    text.chars().take(200).collect()
}
