//! What refers to a block and what it refers to: block anchors, `^id` (the spec's section 8.4), and embed blocks,
//! `![[page#^id]]` (section 6.3), read from the tree; and the edits of the blocks they name, written through
//! [`serialize`](crate::serialize) so every other block keeps its bytes: an anchor added, blocks wrapped in a
//! container such as a synced block or taken out of one, a block removed, and a block replaced by blocks of another
//! page.
//!
//! ```
//! use kioku_markdown::{anchored, embeds, parse, with_anchor};
//!
//! let page = "Intro\n\nThe fuse list. ^fuses\n\n![[van/wiring#^fuses]]\n";
//! let document = parse(page);
//! assert_eq!(anchored(&document.blocks, "FUSES").unwrap().span.of(page), "The fuse list. ^fuses");
//! assert_eq!(embeds(&document)[0].target, "van/wiring");
//! assert_eq!(embeds(&document)[0].anchor.as_deref(), Some("fuses"));
//!
//! let intro = document.blocks[0].span;
//! assert_eq!(with_anchor(page, intro, "intro")?, page.replacen("Intro\n", "Intro ^intro\n", 1));
//! # Ok::<(), kioku_markdown::BlockEditError>(())
//! ```

use std::fmt;

use crate::ast::{plain_text, walk, Anchor, Block, BlockKind, Document, Inline, InlineKind, Span};
use crate::edit::{EditBlock, EditDocument, EditFrontmatter, EditKind, EditNode, Keep};
use crate::error::SaveError;
use crate::syntax::identity;

pub use crate::syntax::is_anchor_id;

/// An embed block: a paragraph holding only `![[target]]` or `![[target#^id]]` on one line
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Embed {
    /// The embed block's span
    pub span: Span,
    /// The page it names, before `#` or `|`
    pub target: String,
    /// The anchor's id after `#^`, `None` for a whole page
    pub anchor: Option<String>,
}

/// The anchor ending a block's lead text, `None` for a block without one or of a kind that takes none
#[must_use]
pub fn anchor_of(block: &Block) -> Option<&Anchor> {
    match &block.kind {
        BlockKind::Paragraph { anchor, .. }
        | BlockKind::Heading { anchor, .. }
        | BlockKind::Item { anchor, .. }
        | BlockKind::Quote { anchor, .. }
        | BlockKind::Callout { anchor, .. }
        | BlockKind::Container { anchor, .. }
        | BlockKind::Code { anchor, .. }
        | BlockKind::FencedBlock { anchor, .. } => anchor.as_ref(),
        _ => None,
    }
}

/// Whether a writer may give the block an anchor: every block with a lead line but a table, a divider, a block
/// equation, an embed block, an empty line, indented code and the blocks only kept
#[must_use]
pub fn takes_anchor(block: &Block) -> bool {
    match &block.kind {
        BlockKind::Paragraph { .. } => embed_of(block).is_none() && !block.is_empty_line(),
        BlockKind::Code { fenced, .. } => *fenced,
        BlockKind::Heading { .. }
        | BlockKind::Item { .. }
        | BlockKind::Quote { .. }
        | BlockKind::Callout { .. }
        | BlockKind::Container { .. }
        | BlockKind::FencedBlock { .. } => true,
        _ => false,
    }
}

/// The ids of the page's anchors in page order, at every depth
#[must_use]
pub fn anchor_ids(document: &Document) -> Vec<String> {
    walk(&document.blocks)
        .filter_map(anchor_of)
        .map(|anchor| anchor.id.clone())
        .collect()
}

/// The block holding the anchor `id`, compared without case: the first in page order, at any depth
#[must_use]
pub fn anchored<'a>(blocks: &'a [Block], id: &str) -> Option<&'a Block> {
    walk(blocks).find(|block| anchor_of(block).is_some_and(|a| a.id.eq_ignore_ascii_case(id)))
}

/// The block whose span is `span`, at any depth
#[must_use]
pub fn block_at(blocks: &[Block], span: Span) -> Option<&Block> {
    walk(blocks).find(|block| block.span == span)
}

/// The embed a block is, when it is a paragraph holding only one embed, `![[…]]`, of a page or a block's anchor. An
/// embed of a file with an extension, a heading or inside text is none.
#[must_use]
pub fn embed_of(block: &Block) -> Option<Embed> {
    let BlockKind::Paragraph {
        content,
        attrs: None,
        anchor: None,
    } = &block.kind
    else {
        return None;
    };
    let [node] = content.as_slice() else {
        return None;
    };
    let InlineKind::WikiLink {
        target,
        heading,
        embed: true,
        ..
    } = &node.kind
    else {
        return None;
    };
    let anchor = match heading {
        None => None,
        Some(heading) => Some(
            heading
                .strip_prefix('^')
                .filter(|id| is_anchor_id(id))?
                .to_string(),
        ),
    };
    if has_extension(target) {
        return None;
    }
    Some(Embed {
        span: block.span,
        target: target.trim().to_string(),
        anchor,
    })
}

/// Whether a target ends in a file's extension other than `.md`, which makes `![[…]]` a media block
fn has_extension(target: &str) -> bool {
    let name = target.rsplit('/').next().unwrap_or(target);
    let Some((_, extension)) = name.rsplit_once('.') else {
        return false;
    };
    (1..=5).contains(&extension.len())
        && extension.bytes().all(|b| b.is_ascii_alphanumeric())
        && extension.bytes().any(|b| b.is_ascii_alphabetic())
        && !extension.eq_ignore_ascii_case("md")
}

/// The page's embed blocks in page order, at every depth
#[must_use]
pub fn embeds(document: &Document) -> Vec<Embed> {
    walk(&document.blocks).filter_map(embed_of).collect()
}

/// What a new anchor of the block is made from: the block's words, its text or title, or for a block without them
/// the words of the first block inside it that has some, and its kind, which names it when it has no words. A fenced
/// block's words are what `settings` reads from its identity and YAML, such as a view's name, since this crate reads
/// no YAML: `kioku_format::anchors::words_of` passes the format's.
#[must_use]
pub fn anchor_words(
    block: &Block,
    settings: &dyn Fn(&str, &str) -> Option<String>,
) -> (String, String) {
    (
        words_of(block, settings).unwrap_or_default(),
        kind_of(block),
    )
}

fn words_of(block: &Block, settings: &dyn Fn(&str, &str) -> Option<String>) -> Option<String> {
    let own = match &block.kind {
        BlockKind::Paragraph { content, .. } if !is_media(block) && !is_address(content) => {
            Some(plain_text(content))
        }
        BlockKind::Heading { content, .. } => Some(plain_text(content)),
        BlockKind::Callout { title, .. } | BlockKind::Container { title, .. } => {
            title.as_ref().map(|t| plain_text(&t.content))
        }
        BlockKind::FencedBlock { name, text, .. } => settings(name, text),
        _ => None,
    }
    .filter(|words| !words.trim().is_empty());
    match &block.kind {
        BlockKind::Item { .. }
        | BlockKind::Quote { .. }
        | BlockKind::Callout { .. }
        | BlockKind::Container { .. } => {
            own.or_else(|| block.children().iter().find_map(|b| words_of(b, settings)))
        }
        _ => own,
    }
}

/// Whether a paragraph is a media or file block, one image or link alone, whose text is an alt text or a file's name
fn is_media(block: &Block) -> bool {
    media_kind(block).is_some() && shown_link(block).is_none()
}

/// Whether a paragraph is a web address alone, whose words are no one's
fn is_address(content: &[Inline]) -> bool {
    matches!(content, [node] if matches!(node.kind, InlineKind::Link { autolink: true, .. }))
}

/// The block a paragraph holding only a web address is by its attribute `show` (the spec's section 4.1): `bookmark`,
/// `embed`, or `None`
///
/// ```
/// use kioku_markdown::{parse, shown_link};
///
/// let page = parse("[Tides](https://example.com/tides) {show=card}\n\n[Tides](https://example.com/tides)\n");
/// assert_eq!(shown_link(&page.blocks[0]), Some("bookmark"));
/// assert_eq!(shown_link(&page.blocks[1]), None);
/// ```
#[must_use]
pub fn shown_link(block: &Block) -> Option<&'static str> {
    let BlockKind::Paragraph {
        content,
        attrs: Some(attrs),
        ..
    } = &block.kind
    else {
        return None;
    };
    let [Inline {
        kind: InlineKind::Link { url, .. },
        ..
    }] = content.as_slice()
    else {
        return None;
    };
    if !url.is_empty() && !url.contains("://") {
        return None;
    }
    match attrs.get("show")? {
        "card" => Some("bookmark"),
        "embed" => Some("embed"),
        _ => None,
    }
}

fn media_kind(block: &Block) -> Option<&'static str> {
    if let Some(kind) = shown_link(block) {
        return Some(kind);
    }
    let BlockKind::Paragraph { content, .. } = &block.kind else {
        return None;
    };
    let [node] = content.as_slice() else {
        return None;
    };
    let path = match &node.kind {
        InlineKind::Image { url, .. } => url,
        InlineKind::Link {
            url,
            autolink: false,
            ..
        } if !url.contains("://") => {
            return (!url.is_empty() && !url.to_ascii_lowercase().ends_with(".md"))
                .then_some("file");
        }
        _ => return None,
    };
    let name = path.split(['?', '#']).next().unwrap_or(path);
    let extension = name
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    Some(match extension.as_str() {
        "mp4" | "m4v" | "mov" | "webm" | "ogv" => "video",
        "mp3" | "m4a" | "aac" | "wav" | "ogg" | "oga" | "opus" | "flac" => "audio",
        "pdf" => "pdf",
        _ => "image",
    })
}

fn kind_of(block: &Block) -> String {
    let plain = |word: &str| {
        let name = identity(word).map_or(word, |identity| identity.name);
        if is_anchor_id(name) && name.bytes().all(|b| b.is_ascii_lowercase()) {
            name.to_string()
        } else {
            "block".to_string()
        }
    };
    match &block.kind {
        BlockKind::Paragraph { .. } => media_kind(block).unwrap_or("paragraph").to_string(),
        BlockKind::Heading { .. } => "heading".to_string(),
        BlockKind::Item { .. } => "item".to_string(),
        BlockKind::Quote { .. } => "quote".to_string(),
        BlockKind::Callout { .. } => "callout".to_string(),
        BlockKind::Container { name, .. } => plain(name),
        BlockKind::Code { .. } => "code".to_string(),
        BlockKind::FencedBlock { name, .. } => plain(name),
        _ => "block".to_string(),
    }
}

// MARK: - Edits

/// Why an edit of a page's blocks can't be made
#[derive(Debug, Clone, PartialEq)]
#[non_exhaustive]
pub enum BlockEditError {
    /// No block of the page has the span
    NoBlock(Span),
    /// The blocks to wrap aren't siblings in one list of blocks, the first before the last
    NotSiblings,
    /// The block takes no anchor (the spec's section 8.4)
    TakesNoAnchor,
    /// The id isn't an anchor's
    NotAnId(String),
    /// The page ends in a block left open, such as an unclosed container or code block, so blocks can't be put in
    UnclosedEnd,
    /// The writer refused the result
    Save(SaveError),
}

impl fmt::Display for BlockEditError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            BlockEditError::NoBlock(span) => {
                write!(f, "no block of the page is at [{}, {}]", span.start, span.end)
            }
            BlockEditError::NotSiblings => {
                f.write_str("the blocks aren't side by side in one list of blocks")
            }
            BlockEditError::TakesNoAnchor => f.write_str(
                "the block takes no anchor; a table, divider, block equation or embed is wrapped in a synced block instead",
            ),
            BlockEditError::NotAnId(id) => write!(f, "{id:?} isn't an anchor's id"),
            BlockEditError::UnclosedEnd => {
                f.write_str("the page ends in a block left open, so nothing can go after it")
            }
            BlockEditError::Save(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for BlockEditError {}

impl From<SaveError> for BlockEditError {
    fn from(error: SaveError) -> BlockEditError {
        BlockEditError::Save(error)
    }
}

type Result<T> = std::result::Result<T, BlockEditError>;

/// `text` with the anchor `^id` on the block at `block`, every other byte kept. A block with an anchor keeps it.
///
/// # Errors
///
/// When no block is at `block`, it takes no anchor, or `id` isn't an anchor's id.
pub fn with_anchor(text: &str, block: Span, id: &str) -> Result<String> {
    if !is_anchor_id(id) {
        return Err(BlockEditError::NotAnId(id.to_string()));
    }
    let document = crate::parse(text);
    let target = block_at(&document.blocks, block).ok_or(BlockEditError::NoBlock(block))?;
    if anchor_of(target).is_some() {
        return Ok(text.to_string());
    }
    if !takes_anchor(target) {
        return Err(BlockEditError::TakesNoAnchor);
    }
    let blocks = replaced(&document.blocks, block, block, &mut |found| {
        let mut node = EditNode::from_block(&found[0], EditBlock::keep);
        set_anchor(&mut node.kind, id);
        vec![EditBlock::Node(Box::new(node))]
    })?;
    write(&document, blocks, text)
}

fn set_anchor(kind: &mut EditKind, id: &str) {
    match kind {
        EditKind::Paragraph { anchor, .. }
        | EditKind::Heading { anchor, .. }
        | EditKind::Item { anchor, .. }
        | EditKind::Quote { anchor, .. }
        | EditKind::Callout { anchor, .. }
        | EditKind::Container { anchor, .. }
        | EditKind::FencedBlock { anchor, .. } => *anchor = Some(id.to_string()),
        // A code block's anchor ends its info string, after a language so GitHub doesn't read it as one
        EditKind::Code { info, .. } => {
            let language = if info.trim().is_empty() {
                "text"
            } else {
                info.trim_end()
            };
            *info = format!("{language} ^{id}");
        }
        _ => {}
    }
}

/// `text` with the sibling blocks from `first` to `last` in a new container `name` with the anchor `^id`, as a
/// synced block wraps the blocks it shows
///
/// # Errors
///
/// When the blocks aren't siblings, the first before the last, or `id` isn't an anchor's id.
pub fn wrapped_in(text: &str, first: Span, last: Span, name: &str, id: &str) -> Result<String> {
    if !is_anchor_id(id) {
        return Err(BlockEditError::NotAnId(id.to_string()));
    }
    let document = crate::parse(text);
    let blocks = replaced(&document.blocks, first, last, &mut |found| {
        vec![EditBlock::Node(Box::new(EditNode {
            span: None,
            kind: EditKind::Container {
                name: name.to_string(),
                title: None,
                attrs: None,
                anchor: Some(id.to_string()),
                closed: true,
                children: found.iter().map(EditBlock::keep).collect(),
            },
        }))]
    })?;
    write(&document, blocks, text)
}

/// `text` with the container at `container` replaced by the blocks it holds
///
/// # Errors
///
/// When no block is at `container`.
pub fn unwrapped(text: &str, container: Span) -> Result<String> {
    let document = crate::parse(text);
    let blocks = replaced(&document.blocks, container, container, &mut |found| {
        found[0].children().iter().map(EditBlock::keep).collect()
    })?;
    write(&document, blocks, text)
}

/// `text` without the block at `block`
///
/// # Errors
///
/// When no block is at `block`.
pub fn without_block(text: &str, block: Span) -> Result<String> {
    without_blocks(text, block, block)
}

/// `text` without the sibling blocks from `first` to `last`
///
/// # Errors
///
/// When the blocks aren't siblings, the first before the last.
pub fn without_blocks(text: &str, first: Span, last: Span) -> Result<String> {
    let document = crate::parse(text);
    let blocks = replaced(&document.blocks, first, last, &mut |_| Vec::new())?;
    write(&document, blocks, text)
}

/// `text` with the anchors `renames` names given their new ids, `(id, new id)`, each id compared without case,
/// every other byte kept, as blocks moved into a page that has their ids are written
#[must_use]
pub fn with_anchors_renamed(text: &str, renames: &[(String, String)]) -> String {
    let document = crate::parse(text);
    let mut cuts: Vec<(Span, &str)> = walk(&document.blocks)
        .filter_map(anchor_of)
        .filter_map(|anchor| {
            let (_, new) = renames
                .iter()
                .find(|(old, _)| old.eq_ignore_ascii_case(&anchor.id))?;
            Some((anchor.span, new.as_str()))
        })
        .collect();
    cuts.sort_by_key(|(span, _)| *span);
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    for (span, new) in cuts {
        out.push_str(&text[copied..span.start]);
        out.push('^');
        out.push_str(new);
        copied = span.end;
    }
    out.push_str(&text[copied..]);
    out
}

/// `text` with the YAML of the fenced block at `block` replaced by `body`, as a view block's settings change, every
/// other line kept
///
/// # Errors
///
/// When no fenced block is at `block`.
pub fn with_fenced_text(text: &str, block: Span, body: &str) -> Result<String> {
    let document = crate::parse(text);
    let found = block_at(&document.blocks, block).ok_or(BlockEditError::NoBlock(block))?;
    if !matches!(found.kind, BlockKind::FencedBlock { .. }) {
        return Err(BlockEditError::NoBlock(block));
    }
    let blocks = replaced(&document.blocks, block, block, &mut |found| {
        let mut node = EditNode::from_block(&found[0], EditBlock::keep);
        if let EditKind::FencedBlock { text, .. } = &mut node.kind {
            *text = body.to_string();
        }
        vec![EditBlock::Node(Box::new(node))]
    })?;
    write(&document, blocks, text)
}

/// The blocks at `spans` of `text`, siblings in order, as Markdown of their own: at the top level, with their bytes
/// but their line prefixes. A copy of them takes no anchors (the spec's section 8.4), which [`without_anchors`] takes
/// out.
///
/// # Errors
///
/// When a span isn't a block of `text`.
pub fn blocks_markdown(text: &str, spans: &[Span]) -> Result<String> {
    let document = crate::parse(text);
    for span in spans {
        block_at(&document.blocks, *span).ok_or(BlockEditError::NoBlock(*span))?;
    }
    let edit = EditDocument {
        frontmatter: None,
        blocks: spans
            .iter()
            .map(|span| EditBlock::Keep(Keep { span: *span }))
            .collect(),
    };
    Ok(crate::serialize(&edit, text)?.text.trim().to_string())
}

/// `text` without its blocks' anchors, each with the spaces before it, as a copy of blocks is written
#[must_use]
pub fn without_anchors(text: &str) -> String {
    let document = crate::parse(text);
    let mut cuts: Vec<Span> = walk(&document.blocks)
        .filter_map(anchor_of)
        .map(|anchor| anchor.span)
        .collect();
    cuts.sort();
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    for cut in cuts {
        let start = text[..cut.start].trim_end_matches([' ', '\t']).len();
        out.push_str(&text[copied..start]);
        copied = cut.end;
    }
    out.push_str(&text[copied..]);
    out
}

/// `text` with the block at `block` replaced by the blocks of `markdown`, Markdown of its own such as
/// [`blocks_markdown`] gives, each written with its bytes and the line prefixes of where it goes
///
/// # Errors
///
/// When no block is at `block`, or the page ends in a block left open.
pub fn replaced_by(text: &str, block: Span, markdown: &str) -> Result<String> {
    let markdown = markdown.trim();
    if markdown.is_empty() {
        return without_block(text, block);
    }
    let ending = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let body_end = text.trim_end_matches(['\n', '\r']).len();
    // The blocks go after the page's own, from where the writer moves them into place
    let mut combined = text[..body_end].to_string();
    combined.push_str(ending);
    combined.push_str(ending);
    combined.push_str(&markdown.replace("\r\n", "\n").replace('\n', ending));
    combined.push_str(ending);
    let own = crate::parse(text);
    let document = crate::parse(&combined);
    let count = own.blocks.len();
    let is_same = document.blocks.len() > count
        && own
            .blocks
            .iter()
            .zip(&document.blocks)
            .all(|(a, b)| a.span == b.span && a.kind.name() == b.kind.name());
    if !is_same {
        return Err(BlockEditError::UnclosedEnd);
    }
    block_at(&own.blocks, block).ok_or(BlockEditError::NoBlock(block))?;
    // The page's last line may be spaces, a blank line more between its blocks and these
    let added: Vec<EditBlock> = document.blocks[count..]
        .iter()
        .skip_while(|block| block.is_empty_line())
        .map(EditBlock::keep)
        .collect();
    let blocks = replaced(&document.blocks[..count], block, block, &mut |_| {
        added.clone()
    })?;
    let written = write(&document, blocks, &combined)?;
    // The page ends as it did
    let mut out = written.trim_end_matches(['\n', '\r']).to_string();
    out.push_str(&text[body_end..]);
    Ok(out)
}

/// The edit tree of `blocks` with the siblings from `first` to `last` replaced by what `make` gives for them, and the
/// blocks around them written with their other blocks kept
fn replaced(
    blocks: &[Block],
    first: Span,
    last: Span,
    make: &mut dyn FnMut(&[Block]) -> Vec<EditBlock>,
) -> Result<Vec<EditBlock>> {
    if let Some(i) = blocks.iter().position(|b| b.span == first) {
        let j = blocks[i..]
            .iter()
            .position(|b| b.span == last)
            .map(|n| i + n)
            .ok_or(BlockEditError::NotSiblings)?;
        let mut out: Vec<EditBlock> = blocks[..i].iter().map(EditBlock::keep).collect();
        out.extend(make(&blocks[i..=j]));
        out.extend(blocks[j + 1..].iter().map(EditBlock::keep));
        return Ok(out);
    }
    let holder = blocks
        .iter()
        .position(|b| {
            b.span.start <= first.start && first.end <= b.span.end && !b.children().is_empty()
        })
        .ok_or(BlockEditError::NoBlock(first))?;
    let inner = replaced(blocks[holder].children(), first, last, make)?;
    let mut node = EditNode::from_block(&blocks[holder], EditBlock::keep);
    match &mut node.kind {
        EditKind::Item { children, .. }
        | EditKind::Quote { children, .. }
        | EditKind::Callout { children, .. }
        | EditKind::Container { children, .. } => *children = inner,
        _ => return Err(BlockEditError::NoBlock(first)),
    }
    let mut out: Vec<EditBlock> = blocks.iter().map(EditBlock::keep).collect();
    out[holder] = EditBlock::Node(Box::new(node));
    Ok(out)
}

fn write(document: &Document, blocks: Vec<EditBlock>, text: &str) -> Result<String> {
    let edit = EditDocument {
        frontmatter: document
            .frontmatter
            .as_ref()
            .map(|f| EditFrontmatter::Keep(Keep { span: f.span })),
        blocks,
    };
    Ok(crate::serialize(&edit, text)?.text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse;

    fn span_of(text: &str, part: &str) -> Span {
        let document = parse(text);
        walk(&document.blocks)
            .find(|b| b.span.of(text) == part)
            .map(|b| b.span)
            .unwrap_or_else(|| panic!("no block {part:?}"))
    }

    #[test]
    fn anchors_every_block_that_takes_one_where_its_attributes_go() {
        let cases = [
            (
                "A line {color=red}\n",
                "A line {color=red}",
                "A line {color=red} ^a\n",
            ),
            ("## Fuses\n", "## Fuses", "## Fuses ^a\n"),
            ("- One\n  - Two\n", "- One\n  - Two", "- One ^a\n  - Two\n"),
            (
                "> [!tip] Hint\n> Body\n",
                "> [!tip] Hint\n> Body",
                "> [!tip] Hint ^a\n> Body\n",
            ),
            (
                ":::toggle Plan\n\nText\n\n:::\n",
                ":::toggle Plan\n\nText\n\n:::",
                ":::toggle Plan ^a\n\nText\n\n:::\n",
            ),
            (
                "```bash\nls\n```\n",
                "```bash\nls\n```",
                "```bash ^a\nls\n```\n",
            ),
            ("```\nls\n```\n", "```\nls\n```", "```text ^a\nls\n```\n"),
            (
                "```kioku.view@1\ndatabase: parts\n```\n",
                "```kioku.view@1\ndatabase: parts\n```",
                "```kioku.view@1 ^a\ndatabase: parts\n```\n",
            ),
            (
                "![Box](box.png)\n",
                "![Box](box.png)",
                "![Box](box.png) ^a\n",
            ),
            (
                "Intro\n\n> Quoted\n> more\n",
                "> Quoted\n> more",
                "Intro\n\n> Quoted\n> more ^a\n",
            ),
        ];
        for (text, block, expected) in cases {
            let written = with_anchor(text, span_of(text, block), "a").unwrap();
            assert_eq!(written, expected, "{block}");
            let document = parse(&written);
            let found = anchored(&document.blocks, "A").unwrap();
            assert_eq!(
                found.kind.name(),
                parse(text).blocks.last().unwrap().kind.name(),
                "{block}"
            );
        }
    }

    #[test]
    fn a_table_divider_equation_or_embed_takes_no_anchor() {
        for (text, block) in [
            ("| a |\n| --- |\n", "| a |\n| --- |"),
            ("---\n\nText\n", "Text"),
            ("$$\nx\n$$\n", "$$\nx\n$$"),
            ("![[van/wiring]]\n", "![[van/wiring]]"),
        ] {
            let span = parse(text).blocks[0].span;
            if block == "Text" {
                continue;
            }
            assert_eq!(
                with_anchor(text, span, "a"),
                Err(BlockEditError::TakesNoAnchor),
                "{block}"
            );
        }
        assert_eq!(
            with_anchor("***\n", parse("***\n").blocks[0].span, "a"),
            Err(BlockEditError::TakesNoAnchor)
        );
    }

    #[test]
    fn reads_embeds_of_pages_and_blocks_on_lines_of_their_own() {
        let text = "![[van/wiring]]\n\n- ![[van/wiring#^Fuses]]\n\n![[photo.png]]\n\nSee ![[van/wiring]] here\n\n![[van/wiring#Heading]]\n";
        let found: Vec<(String, Option<String>)> = embeds(&parse(text))
            .into_iter()
            .map(|e| (e.target, e.anchor))
            .collect();
        assert_eq!(
            found,
            [
                ("van/wiring".to_string(), None),
                ("van/wiring".to_string(), Some("Fuses".to_string()))
            ]
        );
    }

    #[test]
    fn the_first_block_holds_an_id_and_ids_compare_without_case() {
        let text = "One ^dup\n\nTwo ^DUP\n";
        let document = parse(text);
        assert_eq!(
            anchored(&document.blocks, "Dup").unwrap().span.of(text),
            "One ^dup"
        );
        assert_eq!(anchor_ids(&document), ["dup", "DUP"]);
    }

    #[test]
    fn words_come_from_the_block_or_the_first_block_inside_it() {
        // A stand-in for the format's reading of a view's YAML
        let named = |identity: &str, yaml: &str| {
            let name = yaml.strip_prefix("name: ")?.trim();
            (identity == "kioku.view@1").then(|| name.to_string())
        };
        let words = |text: &str| anchor_words(&parse(text).blocks[0], &named);
        assert_eq!(words("Read *my* commitment\n").0, "Read my commitment");
        assert_eq!(
            words(":::synced\n\n```kioku.view@1\nname: Inbox\n```\n\n:::\n").0,
            "Inbox"
        );
        assert_eq!(
            words(":::synced\n\n::::columns\n:::column\n\nLeft side\n\n:::\n::::\n\n:::\n").0,
            "Left side"
        );
        assert_eq!(words(":::synced\n\n> [!tip] Read it\n\n:::\n").0, "Read it");
        assert_eq!(
            words(":::synced\n\n| a |\n| --- |\n\n:::\n"),
            (String::new(), "synced".into())
        );
        assert_eq!(words("![Box](box.png)\n"), (String::new(), "image".into()));
        assert_eq!(
            words("[report.pdf](a/report.pdf)\n"),
            (String::new(), "file".into())
        );
        assert_eq!(
            words("```kioku.view@1\ndatabase: x\n```\n"),
            (String::new(), "view".into())
        );
    }

    #[test]
    fn wraps_siblings_in_a_synced_block_and_takes_them_out_again() {
        let text = "Before\n\n> [!tip] Read my commitment\n\n- a\n- b\n\nAfter\n";
        let first = span_of(text, "> [!tip] Read my commitment");
        let last = span_of(text, "- b");
        let wrapped = wrapped_in(text, first, last, "synced", "read-my").unwrap();
        assert_eq!(
            wrapped,
            "Before\n\n:::synced ^read-my\n\n> [!tip] Read my commitment\n\n- a\n- b\n\n:::\n\nAfter\n"
        );
        let container = parse(&wrapped).blocks[1].span;
        assert_eq!(unwrapped(&wrapped, container).unwrap(), text);
    }

    #[test]
    fn a_nested_block_wraps_with_its_prefixes_and_more_colons_outside() {
        let text = ":::toggle Plan\n\nKeep\n\nWrap me\n\n:::\n";
        let block = span_of(text, "Wrap me");
        let wrapped = wrapped_in(text, block, block, "synced", "wrap-me").unwrap();
        assert_eq!(
            wrapped,
            "::::toggle Plan\n\nKeep\n\n:::synced ^wrap-me\n\nWrap me\n\n:::\n::::\n"
        );
    }

    #[test]
    fn a_copy_of_blocks_has_their_bytes_without_prefixes_or_anchors() {
        let text = "- Outer\n  - Pack ^pack\n    - the **tent**  {color=red} ^tent\n";
        let item = span_of(text, "- Pack ^pack\n    - the **tent**  {color=red} ^tent");
        let moved = blocks_markdown(text, &[item]).unwrap();
        assert_eq!(moved, "- Pack ^pack\n  - the **tent**  {color=red} ^tent");
        assert_eq!(
            without_anchors(&moved),
            "- Pack\n  - the **tent**  {color=red}"
        );
        let renamed = [("TENT".to_string(), "tent-2".to_string())];
        assert_eq!(
            with_anchors_renamed(&moved, &renamed),
            "- Pack ^pack\n  - the **tent**  {color=red} ^tent-2"
        );
    }

    #[test]
    fn puts_blocks_in_place_of_an_embed_at_any_depth() {
        let copy = "> [!tip] Read my commitment\n\n:::toggle More\n\nText\n\n:::";
        let text = "Top\n\n![[a#^b]]\n";
        let embed = span_of(text, "![[a#^b]]");
        assert_eq!(
            replaced_by(text, embed, copy).unwrap(),
            format!("Top\n\n{copy}\n")
        );
        let text = "- Item\n\n  ![[a#^b]]\n\n- Next\n";
        let embed = span_of(text, "![[a#^b]]");
        assert_eq!(
            replaced_by(text, embed, copy).unwrap(),
            "- Item\n\n  > [!tip] Read my commitment\n\n  :::toggle More\n\n  Text\n\n  :::\n\n- Next\n"
        );
        let text = ":::toggle Outer\n\n![[a#^b]]\n\n:::\n";
        let embed = span_of(text, "![[a#^b]]");
        assert_eq!(
            replaced_by(text, embed, copy).unwrap(),
            "::::toggle Outer\n\n> [!tip] Read my commitment\n\n:::toggle More\n\nText\n\n:::\n::::\n"
        );
    }

    #[test]
    fn puts_no_blocks_after_a_block_left_open() {
        let text = "![[a#^b]]\n\n```js\nlet x\n";
        let embed = span_of(text, "![[a#^b]]");
        assert_eq!(
            replaced_by(text, embed, "Text"),
            Err(BlockEditError::UnclosedEnd)
        );
    }

    #[test]
    fn removes_a_block_and_changes_a_fences_text() {
        let text = "One\n\nTwo\n\nThree\n";
        assert_eq!(
            without_block(text, span_of(text, "Two")).unwrap(),
            "One\n\nThree\n"
        );
        let text = "> ```kioku.view@1 ^v\n> database: a\n> ```\n";
        let fence = span_of(text, "```kioku.view@1 ^v\n> database: a\n> ```");
        assert_eq!(
            with_fenced_text(text, fence, "database: a\nview: All").unwrap(),
            "> ```kioku.view@1 ^v\n> database: a\n> view: All\n> ```\n"
        );
    }
}
