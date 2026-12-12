//! The CommonMark spec's examples and GFM's extension examples, in `tests/conformance/`: each parses without a
//! panic, comes back byte for byte when kept, and, without Kioku's own syntax in it, has the blocks comrak reads with
//! [`options`]: the same kinds at the same spans, in page order. Kioku adds blocks where comrak has none, a link
//! reference definition and an empty line, which aren't compared.

use std::path::Path;

use comrak::nodes::{AstNode, NodeValue};
use comrak::{parse_document, Arena};
use serde::Deserialize;

use super::{options, parse, Ctx};
use crate::ast::{walk, BlockKind, BlockName, Span};
use crate::edit::EditDocument;

#[derive(Deserialize)]
struct Example {
    example: usize,
    section: String,
    markdown: String,
}

/// Examples whose blocks differ from comrak's on purpose, by spec and number, see COMPATIBILITY's "CommonMark and
/// GFM": a page starting with a `---` line closed by another is frontmatter
const DIFFERENT: &[(&str, usize)] = &[("commonmark", 96), ("commonmark", 98)];

/// What only Kioku reads, so an example holding it can't read as comrak reads it: attributes, anchors, date mentions
/// and containers' heads
fn has_own_syntax(text: &str) -> bool {
    text.contains(['{', '^', '@']) || text.contains(":::")
}

#[test]
fn spec_examples_read_as_comrak_reads_them() {
    let mut failures = Vec::new();
    for spec in ["commonmark", "gfm"] {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("tests/conformance/{spec}.json"));
        let examples: Vec<Example> =
            serde_json::from_str(&std::fs::read_to_string(path).expect("examples")).expect("JSON");
        for example in examples {
            let text = &example.markdown;
            let name = format!("{spec} {} ({})", example.example, example.section);
            let Ok(document) = std::panic::catch_unwind(|| parse(text)) else {
                failures.push(format!("{name}: parse panicked"));
                continue;
            };
            match crate::serialize(&EditDocument::untouched(&document), text) {
                Ok(output) if output.text == *text => {}
                Ok(output) => {
                    failures.push(format!("{name}: kept, it changed to {:?}", output.text))
                }
                Err(error) => failures.push(format!("{name}: kept, it can't be saved: {error}")),
            }
            if has_own_syntax(text) {
                continue;
            }
            let ours: Vec<(BlockName, Span)> = walk(&document.blocks)
                .filter(|b| !b.is_empty_line() && !matches!(b.kind, BlockKind::Definition { .. }))
                .map(|b| (b.kind.name(), b.span))
                .collect();
            let theirs = comrak_blocks(text);
            let is_different = DIFFERENT.contains(&(spec, example.example));
            if (ours == theirs) == is_different {
                failures.push(format!(
                    "{name}: {:?}\n  Kioku  {ours:?}\n  comrak {theirs:?}",
                    if is_different {
                        "reads as comrak now"
                    } else {
                        "blocks differ"
                    }
                ));
            }
        }
    }
    assert!(
        failures.is_empty(),
        "{} failures:\n{}",
        failures.len(),
        failures.join("\n")
    );
}

/// comrak's blocks as Kioku names them, in page order, lists left out, as Kioku has items only
fn comrak_blocks(text: &str) -> Vec<(BlockName, Span)> {
    fn visit<'a>(node: &'a AstNode<'a>, ctx: &Ctx, out: &mut Vec<(BlockName, Span)>) {
        let data = node.data.borrow();
        let name = match &data.value {
            NodeValue::Paragraph => Some(BlockName::Paragraph),
            NodeValue::Heading(_) => Some(BlockName::Heading),
            NodeValue::Item(_) | NodeValue::TaskItem(_) => Some(BlockName::Item),
            NodeValue::BlockQuote => Some(BlockName::Quote),
            NodeValue::Callout(_) => Some(BlockName::Callout),
            NodeValue::BlockDirective(_) => Some(BlockName::Container),
            NodeValue::CodeBlock(_) => Some(BlockName::Code),
            NodeValue::MathBlock(_) => Some(BlockName::Math),
            NodeValue::Table(_) => Some(BlockName::Table),
            NodeValue::ThematicBreak(_) => Some(BlockName::Rule),
            NodeValue::HtmlBlock(_) => Some(BlockName::Html),
            NodeValue::FootnoteDefinition(_) => Some(BlockName::Footnote),
            NodeValue::MultilineComment(_) => Some(BlockName::Comment),
            _ => None,
        };
        if let Some(name) = name {
            out.push((name, ctx.block_span(data.sourcepos)));
        }
        let is_leaf = matches!(
            data.value,
            NodeValue::Paragraph | NodeValue::Heading(_) | NodeValue::Table(_)
        );
        drop(data);
        if !is_leaf {
            for child in node.children() {
                visit(child, ctx, out);
            }
        }
    }
    let arena = Arena::new();
    let root = parse_document(&arena, text, &options());
    let ctx = Ctx::new(text);
    let mut out = Vec::new();
    visit(root, &ctx, &mut out);
    out
}
