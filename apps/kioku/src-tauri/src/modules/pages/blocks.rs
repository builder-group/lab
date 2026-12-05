//! Blocks that refer to other blocks, by the body spec's anchors, embeds and synced block: what an embed,
//! `![[page]]` or `![[page#^id]]`, shows, which pages show a block, and the new texts of the ops that anchor, sync
//! and unsync blocks, which `pages::apply` writes. The grammar is `kioku_markdown`'s, a new anchor's id is
//! `kioku_format::anchors`', and an embed names its page as a link does, by `pages::resolve`.

use crate::modules::database::schema::Schemas;
use crate::modules::files;
use crate::modules::index;
use crate::modules::pages::resolve::IndexPages;
use crate::modules::pages::{images, links};
use kioku_format::anchors;
use kioku_format::links::{resolve, target, Resolved};
use kioku_markdown::{anchored, block_at, embeds, BlockKind, Document, Span};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// How many embeds deep a page shows an embed, counting it: deeper, it shows a line saying so
pub const MAX_DEPTH: usize = 4;

/// The container a synced block's original is
pub const SYNCED: &str = "synced";

/// A block's place in a page's text as the caller read it: its byte span, as `parse_page` gives it
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct BlockSpan {
    pub start: u32,
    pub end: u32,
}

impl From<BlockSpan> for Span {
    fn from(span: BlockSpan) -> Span {
        return Span::new(
            span.start as usize,
            (span.end as usize).max(span.start as usize),
        );
    }
}

impl From<Span> for BlockSpan {
    fn from(span: Span) -> BlockSpan {
        return BlockSpan {
            start: span.start as u32,
            end: span.end as u32,
        };
    }
}

/// A run of sibling blocks by its first and last block's places, as Move to takes each run of a selection
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct BlockRun {
    pub first: BlockSpan,
    pub last: BlockSpan,
}

/// A page or one of its blocks that an embed shows: the page's path, and the block's anchor, `None` for the page
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct Shown {
    pub path: String,
    pub anchor: Option<String>,
}

impl Shown {
    /// Whether showing `self` inside `around` would show it inside itself: the same block, or a page inside one of
    /// its own blocks
    fn is_inside(&self, around: &Shown) -> bool {
        if self.path != around.path {
            return false;
        }
        return match (&self.anchor, &around.anchor) {
            (Some(a), Some(b)) => anchors::same(a, b),
            (None, _) => true,
            (Some(_), None) => false,
        };
    }
}

/// What an embed shows
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum EmbedTarget {
    /// A block: its page, its anchor as the page writes it, the page's text as read now and the block's span in it.
    /// `is_synced` for a synced block's original, whose blocks show without its frame.
    #[serde(rename_all = "camelCase")]
    Block {
        path: String,
        anchor: String,
        text: String,
        span: BlockSpan,
        is_synced: bool,
    },
    /// A whole page: its path and text as read now
    Page { path: String, text: String },
    /// The page holds no block with the anchor. `found_in` is the one other page that holds it, when one does, so
    /// the embed can be pointed there.
    #[serde(rename_all = "camelCase")]
    BlockMissing {
        path: String,
        anchor: String,
        found_in: Option<String>,
    },
    /// No page fits the target, as written
    Missing { target: String },
    /// More than one page fits, sorted by path
    Ambiguous { paths: Vec<String> },
    /// It would show a page or block already shown around it
    Cycle,
    /// It is more than `MAX_DEPTH` embeds deep
    TooDeep,
}

/// What the embed `link`, its text between `[[` and `]]` such as `van/wiring#^fuses`, in the page `host` shows, inside
/// the embeds `around`, outermost first. A link to a block, `[[van/wiring#^fuses]]`, is read alike with nothing
/// around it.
pub fn read_embed(
    root: &Path,
    host: &str,
    link: &str,
    around: &[Shown],
) -> Result<EmbedTarget, String> {
    if around.len() >= MAX_DEPTH {
        return Ok(EmbedTarget::TooDeep);
    }
    let wanted = target(link).to_string();
    let anchor = anchors::of_link(link).map(str::to_string);
    let path = match resolve_link(root, host, &wanted)? {
        Resolved::Page(path) => path,
        Resolved::Ambiguous(paths) => return Ok(EmbedTarget::Ambiguous { paths }),
        _ => return Ok(EmbedTarget::Missing { target: wanted }),
    };
    let shown = Shown {
        path: path.clone(),
        anchor: anchor.clone(),
    };
    let host_page = Shown {
        path: host.to_string(),
        anchor: None,
    };
    let is_cycle = around.iter().any(|a| shown.is_inside(a))
        || (anchor.is_none() && shown.is_inside(&host_page));
    if is_cycle {
        return Ok(EmbedTarget::Cycle);
    }
    files::resolve_shown(root, &path)?;
    let text = files::read(root, &path)?;
    let Some(anchor) = anchor else {
        return Ok(EmbedTarget::Page { path, text });
    };
    let document = kioku_markdown::parse(&text);
    let Some(block) = anchored(&document.blocks, &anchor) else {
        let found_in = index::with_index(root, |conn| {
            let mut holding = index::anchored_in(conn, &anchor)?;
            holding.retain(|p| *p != path);
            return Ok(match holding.as_slice() {
                [one] => Some(one.clone()),
                _ => None,
            });
        })?;
        return Ok(EmbedTarget::BlockMissing {
            path,
            anchor,
            found_in,
        });
    };
    let written = kioku_markdown::anchor_of(block)
        .map(|a| a.id.clone())
        .unwrap_or(anchor);
    return Ok(EmbedTarget::Block {
        path,
        anchor: written,
        is_synced: is_synced(&block.kind),
        span: block.span.into(),
        text,
    });
}

/// What a page link's target, `wanted`, names from the page `host`, as every link names a page, on a fresh index
fn resolve_link(root: &Path, host: &str, wanted: &str) -> Result<Resolved, String> {
    let schemas = Schemas::load(root)?;
    return index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        let pages = IndexPages::new(conn, &schemas);
        let resolved = resolve(&pages, host, wanted);
        return pages.checked(resolved);
    });
}

/// What a page link's hover card shows of the page or block it names, as Notion's preview of a page: the page, the
/// block's anchor as the page writes it for a link to a block, and the first lines of its text without Markdown's
/// marks, the block's own and its blocks' for a link to a block
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct PageGlimpse {
    /// The page, or the database's folder for a link to a database, which shows no lines
    pub path: String,
    pub anchor: Option<String>,
    pub lines: Vec<String>,
}

/// The glimpse of what the page link `link`, its text between `[[` and `]]`, in the page `host` names, `None` when it
/// names no one page or database. A link to a block the page doesn't hold shows the page.
pub fn glimpse(root: &Path, host: &str, link: &str) -> Result<Option<PageGlimpse>, String> {
    let path = match resolve_link(root, host, target(link))? {
        Resolved::Page(path) => path,
        Resolved::Database(folder) => {
            return Ok(Some(PageGlimpse {
                path: folder,
                anchor: None,
                lines: Vec::new(),
            }))
        }
        _ => return Ok(None),
    };
    let text = files::read(root, &path)?;
    let document = kioku_markdown::parse(&text);
    let block = anchors::of_link(link).and_then(|id| anchored(&document.blocks, id));
    let (anchor, blocks) = match block {
        Some(block) => (
            kioku_markdown::anchor_of(block).map(|a| a.id.clone()),
            std::slice::from_ref(block),
        ),
        None => (None, body_blocks(&document, &text)),
    };
    return Ok(Some(PageGlimpse {
        path,
        anchor,
        lines: glimpse_lines(blocks),
    }));
}

/// The first lines of the page `text` without its title, as much as a card shows, such as Home's preview of a page
pub fn page_lines(text: &str) -> Vec<String> {
    let document = kioku_markdown::parse(text);
    return glimpse_lines(body_blocks(&document, text));
}

/// The blocks of `document`, the page `text`, without its title: a page's leading heading is its title while it has
/// no `title:`, which a card shows already
fn body_blocks<'a>(document: &'a Document, text: &str) -> &'a [kioku_markdown::Block] {
    let is_title = document.leading_heading.is_some()
        && !kioku_format::frontmatter::parse(text)
            .0
            .contains_key("title");
    return &document.blocks[usize::from(is_title)..];
}

/// The first lines of `blocks` as plain text, as much as a card shows
fn glimpse_lines(blocks: &[kioku_markdown::Block]) -> Vec<String> {
    let first = Document {
        frontmatter: None,
        leading_heading: None,
        blocks: blocks.iter().take(GLIMPSE_LINES).cloned().collect(),
    };
    let mut chars = 0;
    return kioku_markdown::search_text(&first)
        .lines()
        .take(GLIMPSE_LINES)
        .take_while(|line| {
            let fits = chars < GLIMPSE_CHARS;
            chars += line.chars().count();
            return fits;
        })
        .map(str::to_string)
        .collect();
}

// About what a card's glimpse shows of a page
const GLIMPSE_LINES: usize = 8;
const GLIMPSE_CHARS: usize = 480;

/// Whether a block is a synced block's original, the `synced` container
pub fn is_synced(kind: &BlockKind) -> bool {
    return matches!(kind, BlockKind::Container { name, .. } if name == SYNCED);
}

/// The pages that show the page at `path`, or with `anchor` its block, through an embed, the most recently changed
/// first, each once; the page itself too when it shows its own block. Run on a fresh index.
pub fn shown_in(
    conn: &mut Connection,
    schemas: &Schemas,
    path: &str,
    anchor: Option<&str>,
) -> Result<Vec<String>, String> {
    let candidates = index::embeds_naming(conn, path)?;
    let pages = IndexPages::new(conn, schemas);
    let mut found: Vec<String> = Vec::new();
    for (source, target, id) in candidates {
        let is_same_block = match (anchor, id.as_deref()) {
            (None, None) => true,
            (Some(a), Some(b)) => anchors::same(a, b),
            _ => false,
        };
        if !is_same_block || found.contains(&source) {
            continue;
        }
        if matches!(resolve(&pages, &source, &target), Resolved::Page(named) if named == path) {
            found.push(source);
        }
    }
    return pages.checked(found);
}

/// `shown_in` with its own index
pub fn pages_showing(root: &Path, path: &str, anchor: Option<&str>) -> Result<Vec<String>, String> {
    let schemas = Schemas::load(root)?;
    return index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        return shown_in(conn, &schemas, path, anchor);
    });
}

// MARK: - New texts for the ops

/// A block's anchor and the page's text with it: the anchor the block has, or a new one made by
/// `kioku_format::anchors`
pub fn anchored_text(text: &str, block: Span) -> Result<(String, String), String> {
    let document = kioku_markdown::parse(text);
    let found = block_at(&document.blocks, block).ok_or_else(no_block)?;
    if let Some(anchor) = kioku_markdown::anchor_of(found) {
        return Ok((anchor.id.clone(), text.to_string()));
    }
    let id = anchors::new_id_of(found, &document);
    let written = kioku_markdown::with_anchor(text, block, &id).map_err(|e| e.to_string())?;
    return Ok((id, written));
}

/// The anchor of a synced block holding the blocks from `first` to `last`, and the page's text with it: the blocks
/// wrapped in a new one, or the one they are when they are one already
pub fn synced_text(text: &str, first: Span, last: Span) -> Result<(String, String), String> {
    let document = kioku_markdown::parse(text);
    let found = block_at(&document.blocks, first).ok_or_else(no_block)?;
    if first == last && is_synced(&found.kind) {
        if let Some(anchor) = kioku_markdown::anchor_of(found) {
            return Ok((anchor.id.clone(), text.to_string()));
        }
    }
    let (words, _) = anchors::words_of(found);
    let id = anchors::new_id(&words, SYNCED, &kioku_markdown::anchor_ids(&document));
    let written =
        kioku_markdown::wrapped_in(text, first, last, SYNCED, &id).map_err(|e| e.to_string())?;
    return Ok((id, written));
}

/// The Markdown a copy of the block at `block` of `text` becomes: a synced block's blocks without its frame, any
/// other block itself, without anchors
pub fn copy_of(text: &str, block: Span) -> Result<String, String> {
    let document = kioku_markdown::parse(text);
    let found = block_at(&document.blocks, block).ok_or_else(no_block)?;
    let spans: Vec<Span> = if is_synced(&found.kind) {
        found.children().iter().map(|b| b.span).collect()
    } else {
        vec![found.span]
    };
    return copied(text, &spans);
}

/// The Markdown a copy of the whole page `text` becomes: its body without anchors
pub fn copy_of_page(text: &str) -> Result<String, String> {
    let document = kioku_markdown::parse(text);
    let spans: Vec<Span> = document.blocks.iter().map(|b| b.span).collect();
    return copied(text, &spans);
}

fn copied(text: &str, spans: &[Span]) -> Result<String, String> {
    let markdown = kioku_markdown::blocks_markdown(text, spans).map_err(|e| e.to_string())?;
    return Ok(kioku_markdown::without_anchors(&markdown));
}

/// `text`, the page at `from`, with every embed of `original` replaced by `copy`, `None` when it has none
pub fn with_copies(
    pages: &IndexPages,
    text: &str,
    from: &str,
    original: &Shown,
    copy: &str,
) -> Result<Option<String>, String> {
    let matching = |document: &Document| -> Vec<Span> {
        return embeds(document)
            .into_iter()
            .filter(|embed| {
                let is_block = match (&embed.anchor, &original.anchor) {
                    (Some(a), Some(b)) => anchors::same(a, b),
                    (None, None) => true,
                    _ => false,
                };
                return is_block
                    && matches!(resolve(pages, from, &embed.target), Resolved::Page(p) if p == original.path);
            })
            .map(|embed| embed.span)
            .collect();
    };
    let count = matching(&kioku_markdown::parse(text)).len();
    if count == 0 {
        return Ok(None);
    }
    let mut out = text.to_string();
    // From the last, so the embeds before it keep their places
    for i in (0..count).rev() {
        let spans = matching(&kioku_markdown::parse(&out));
        let Some(span) = spans.get(i) else {
            continue;
        };
        out = kioku_markdown::replaced_by(&out, *span, copy).map_err(|e| e.to_string())?;
    }
    return Ok(Some(out));
}

/// `text` with `blocks`, Markdown of their own, after its body's last block and a blank line, its frontmatter as
/// written, as Move to sends blocks to the end of another page
pub fn appended(text: &str, blocks: &str) -> String {
    let body_at =
        kioku_format::frontmatter::split(text).map_or(0, |split| text.len() - split.body.len());
    let body = text[body_at..].trim_end();
    let gap = if body.is_empty() { "" } else { "\n\n" };
    return format!("{}{body}{gap}{}\n", &text[..body_at], blocks.trim());
}

/// A move of runs of sibling blocks of a page, `text` as read, to the end of another, `target` as read: both pages'
/// new texts, and each anchor the blocks hold with the id it has there, `(id, new id)`. An id the other page has gets
/// `-2` or more, as a new one does (the body spec's block anchors).
pub struct BlocksMoved {
    pub from: String,
    pub to: String,
    pub anchors: Vec<(String, String)>,
}

/// Moves the runs, each from its first to its last sibling block, in the order they have in `text`, the page at `from`,
/// after the last block of `target`, the page at `to`, their paths and links carried there (`carried`)
pub fn moved(
    text: &str,
    runs: &[(Span, Span)],
    target: &str,
    (from, to): (&str, &str),
    exists: &dyn Fn(&str) -> bool,
) -> Result<BlocksMoved, String> {
    let document = kioku_markdown::parse(text);
    let mut runs = runs.to_vec();
    runs.sort_by_key(|(first, _)| first.start);
    if runs.is_empty() {
        return Err(no_block());
    }
    let mut spans = Vec::new();
    for &(first, last) in &runs {
        let list = siblings(&document.blocks, first).ok_or_else(no_block)?;
        let start = list
            .iter()
            .position(|b| b.span == first)
            .ok_or_else(no_block)?;
        let count = spans.len();
        for block in &list[start..] {
            spans.push(block.span);
            if block.span == last {
                break;
            }
        }
        if spans.len() == count || spans.last() != Some(&last) {
            return Err(no_block());
        }
    }
    let markdown = kioku_markdown::blocks_markdown(text, &spans).map_err(|e| e.to_string())?;
    let mut taken = kioku_markdown::anchor_ids(&kioku_markdown::parse(target));
    let mut anchors = Vec::new();
    for id in kioku_markdown::anchor_ids(&kioku_markdown::parse(&markdown)) {
        let new = anchors::free(&id, &taken);
        taken.push(new.clone());
        anchors.push((id, new));
    }
    let renames: Vec<(String, String)> = anchors
        .iter()
        .filter(|(id, new)| !anchors::same(id, new))
        .cloned()
        .collect();
    let markdown = kioku_markdown::with_anchors_renamed(&markdown, &renames);
    let markdown = carried(&markdown, from, to, &anchors, exists);
    // From the last run, so the runs before it keep their places
    let mut from = text.to_string();
    for &(first, last) in runs.iter().rev() {
        from = kioku_markdown::without_blocks(&from, first, last).map_err(|e| e.to_string())?;
    }
    return Ok(BlocksMoved {
        from,
        to: appended(target, &markdown),
        anchors,
    });
}

/// `markdown`, blocks of the page `from` written into the page `to`, as a moved page's paths and links are kept true:
/// each relative path to a file that `exists`, an image's, a file's, a Markdown link's or a bookmark's, pointed at it
/// from `to`, and each link to a block without a page, `[[#^id]]`, named by `from`'s path, or for an anchor of
/// `moved`, `(id, id in to)`, the blocks took along, by its id in `to`
pub fn carried(
    markdown: &str,
    from: &str,
    to: &str,
    moved: &[(String, String)],
    exists: &dyn Fn(&str) -> bool,
) -> String {
    if from == to {
        return markdown.to_string();
    }
    // A line break first, so a run starting with a divider is never read as frontmatter
    let framed = format!("\n{markdown}");
    let rebased = images::follow(&framed, from, to, &|_| None, exists)
        .ok()
        .flatten()
        .unwrap_or(framed);
    let page = kioku_format::links::target_for(from);
    let linked = links::rewrite_with_heading(&rebased, |target, heading| {
        let id = anchors::of_link(&format!("#{}", heading?))?.to_string();
        let id = id.as_str();
        if !target.is_empty() {
            return None;
        }
        return match moved.iter().find(|(old, _)| anchors::same(old, id)) {
            Some((_, new)) if new != id => Some(format!("#^{new}")),
            Some(_) => None,
            None => Some(format!("{page}#^{id}")),
        };
    })
    .unwrap_or(rebased);
    return linked[1..].to_string();
}

/// The list of sibling blocks holding the block at `span`, at any depth
fn siblings(blocks: &[kioku_markdown::Block], span: Span) -> Option<&[kioku_markdown::Block]> {
    if blocks.iter().any(|b| b.span == span) {
        return Some(blocks);
    }
    return blocks
        .iter()
        .filter(|b| b.span.start <= span.start && span.end <= b.span.end)
        .find_map(|b| siblings(b.children(), span));
}

/// `text`, the page at `page`, with every link and embed naming one of `anchors` of the page `from` pointed at the
/// page `to` and the anchor's id there, `None` when it has none
pub fn with_block_links_moved(
    pages: &IndexPages,
    text: &str,
    page: &str,
    from: &str,
    to: &str,
    anchors: &[(String, String)],
) -> Option<String> {
    let form = kioku_format::links::target_for(to);
    return links::rewrite_with_heading(text, |target, heading| {
        let id = anchors::of_link(&format!("#{}", heading?))?.to_string();
        let (_, new) = anchors.iter().find(|(old, _)| anchors::same(old, &id))?;
        let names_from = if target.is_empty() {
            page == from
        } else {
            matches!(resolve(pages, page, target), Resolved::Page(p) if p == from)
        };
        return names_from.then(|| format!("{form}#^{new}"));
    });
}

fn no_block() -> String {
    return "The page changed and has no block there now. Try again.".to_string();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::database::commands::edit_embedded_view;
    use crate::modules::database::edit::ViewBlockChange;
    use crate::modules::files::commands::read_text;
    use crate::modules::pages::apply::{self, Author, Base, Done, Op};
    use crate::modules::pages::commands::{
        anchor_block, delete_original, move_blocks, read_embed as read_embed_command, rename_path,
        shown_in as shown_in_command, sync_blocks, table_to_database, unsync_block,
    };
    use crate::modules::testing::{agent, credits_of, read, write_text};

    const COMMITMENT: &str = "---\ntitle: Commitments\n---\n# Commitments\n\n:::synced ^read-my-commitment\n\n> [!tip] Read my commitment\n\n:::\n\nThe fuse list. ^fuses\n";

    fn workspace() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        crate::modules::testing::opened(dir.path());
        let root = dir.path().to_string_lossy().to_string();
        for (path, text) in [
            ("life.md", COMMITMENT),
            (
                "daily/monday.md",
                "Morning\n\n![[life#^read-my-commitment]]\n\n- Notes\n\n  ![[Life#^READ-MY-COMMITMENT]]\n",
            ),
            (
                "daily/tuesday.md",
                "![[life#^fuses]]\n\n[[life#^read-my-commitment]]\n",
            ),
        ] {
            write_text(root.clone(), path.into(), text.into()).unwrap();
        }
        return (dir, root);
    }

    /// The span of the block whose source is `part`
    fn span(text: &str, part: &str) -> BlockSpan {
        let document = kioku_markdown::parse(text);
        let found = kioku_markdown::walk(&document.blocks)
            .find(|b| b.span.of(text) == part)
            .unwrap_or_else(|| panic!("no block {part:?}"));
        return found.span.into();
    }

    /// The span of the top-level block starting with `start`
    fn block_from(text: &str, start: &str) -> BlockSpan {
        let document = kioku_markdown::parse(text);
        let found = document
            .blocks
            .iter()
            .find(|b| b.span.of(text).starts_with(start))
            .unwrap_or_else(|| panic!("no block from {start:?}"));
        return found.span.into();
    }

    fn embed(root: &str, host: &str, link: &str, around: &[Shown]) -> EmbedTarget {
        return read_embed_command(root.into(), host.into(), link.into(), around.to_vec()).unwrap();
    }

    fn shown(path: &str, anchor: Option<&str>) -> Shown {
        return Shown {
            path: path.into(),
            anchor: anchor.map(str::to_string),
        };
    }

    #[test]
    fn a_table_turns_into_a_database_of_its_rows_with_a_view_in_its_place() {
        let (dir, root) = workspace();
        let page = "---\ntitle: Garden\n---\nBeds:\n\n| Bed | Crop | | crop |\n| --- | --- | --- | --- |\n| North | **Carrots** | 4 | |\n| South | Beans | | x |\n\nAfter\n";
        write_text(root.clone(), "garden.md".into(), page.into()).unwrap();

        let database = table_to_database(
            root.clone(),
            "garden.md".into(),
            block_from(page, "| Bed"),
            page.into(),
            "garden".into(),
        )
        .unwrap();

        assert_eq!(database, "garden/untitled");
        assert_eq!(
            read(&dir, "garden.md"),
            "---\ntitle: Garden\n---\nBeds:\n\n```kioku-view@1\ndatabase: garden/untitled\n```\n\nAfter\n"
        );
        // The first column is the Name, the others text properties by the header, an empty or taken name made unique,
        // and the rows keep the table's order
        assert_eq!(
            read(&dir, "garden/untitled/database.yaml"),
            "$kioku: database@1\ntitle: \"\"\nproperties:\n  - name: Crop\n    type: text\n  - name: Column 3\n    type: text\n  - name: crop 2\n    type: text\nviews:\n  - name: Table\n    type: table\n    order:\n      - North\n      - South\n"
        );
        assert_eq!(
            read(&dir, "garden/untitled/north.md"),
            "---\ntitle: North\nCrop: Carrots\nColumn 3: \"4\"\n---\n"
        );
        assert_eq!(
            read(&dir, "garden/untitled/south.md"),
            "---\ntitle: South\nCrop: Beans\ncrop 2: x\n---\n"
        );

        // A page changed since, or a block that isn't a table, changes nothing
        let other = "Text\n";
        write_text(root.clone(), "other.md".into(), other.into()).unwrap();
        assert!(table_to_database(
            root.clone(),
            "other.md".into(),
            block_from(other, "Text"),
            other.into(),
            "other".into(),
        )
        .is_err());
        assert!(!dir.path().join("other").exists());
    }

    #[test]
    fn an_embed_shows_its_originals_block_or_page_named_as_a_link_names_it() {
        let (_dir, root) = workspace();

        let EmbedTarget::Block {
            path,
            anchor,
            text,
            span,
            is_synced,
        } = embed(&root, "daily/monday.md", "Life#^READ-my-commitment", &[])
        else {
            panic!("not a block");
        };

        assert_eq!(
            (path.as_str(), anchor.as_str(), is_synced),
            ("life.md", "read-my-commitment", true)
        );
        assert_eq!(text, COMMITMENT);
        assert!(Span::from(span)
            .of(&text)
            .starts_with(":::synced ^read-my-commitment"));
        assert!(matches!(
            embed(&root, "daily/monday.md", "life", &[]),
            EmbedTarget::Page { path, .. } if path == "life.md"
        ));
        assert_eq!(
            embed(&root, "daily/monday.md", "nowhere#^x", &[]),
            EmbedTarget::Missing {
                target: "nowhere".into()
            }
        );
    }

    #[test]
    fn a_link_glimpses_its_pages_first_lines_or_its_block() {
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "notes.md".into(),
            "# Notes\n\nFirst **line**.\n\n```kioku-view\ndatabase: x\n```\n".into(),
        )
        .unwrap();
        let glimpse = |link: &str| {
            return glimpse(Path::new(&root), "daily/monday.md", link)
                .unwrap()
                .map(|g| (g.path, g.anchor, g.lines));
        };

        assert_eq!(
            glimpse("Life#^FUSES"),
            Some((
                "life.md".into(),
                Some("fuses".into()),
                vec!["The fuse list.".into()]
            ))
        );
        // The leading heading is the title of a page without `title:`, so only its text shows
        assert_eq!(
            glimpse("notes"),
            Some(("notes.md".into(), None, vec!["First line.".into()]))
        );
        assert_eq!(
            glimpse("life#^nowhere").map(|(path, anchor, _)| (path, anchor)),
            Some(("life.md".into(), None))
        );
        assert_eq!(glimpse("nowhere"), None);
    }

    #[test]
    fn a_missing_block_names_the_one_page_that_holds_its_id() {
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "moved.md".into(),
            "Moved here. ^stray\n".into(),
        )
        .unwrap();

        assert_eq!(
            embed(&root, "daily/monday.md", "life#^stray", &[]),
            EmbedTarget::BlockMissing {
                path: "life.md".into(),
                anchor: "stray".into(),
                found_in: Some("moved.md".into()),
            }
        );
    }

    #[test]
    fn an_embed_inside_itself_or_too_deep_shows_why() {
        let (_dir, root) = workspace();
        let around = [shown("life.md", Some("Read-My-Commitment"))];

        assert_eq!(
            embed(
                &root,
                "daily/monday.md",
                "life#^read-my-commitment",
                &around
            ),
            EmbedTarget::Cycle
        );
        // A page inside one of its own blocks, and a page showing itself
        assert_eq!(
            embed(&root, "daily/monday.md", "life", &around),
            EmbedTarget::Cycle
        );
        assert_eq!(embed(&root, "life.md", "life", &[]), EmbedTarget::Cycle);
        // Another block of the same page shows
        assert!(matches!(
            embed(&root, "daily/monday.md", "life#^fuses", &around),
            EmbedTarget::Block { .. }
        ));
        let deep: Vec<Shown> = (0..MAX_DEPTH)
            .map(|n| shown(&format!("p{n}.md"), None))
            .collect();
        assert_eq!(
            embed(&root, "daily/monday.md", "life#^fuses", &deep),
            EmbedTarget::TooDeep
        );
    }

    #[test]
    fn lists_the_pages_showing_a_block_once_each() {
        let (_dir, root) = workspace();

        let showing = |anchor: Option<&str>| {
            let mut pages =
                shown_in_command(root.clone(), "life.md".into(), anchor.map(str::to_string))
                    .unwrap();
            pages.sort();
            return pages;
        };

        assert_eq!(showing(Some("read-my-commitment")), ["daily/monday.md"]);
        assert_eq!(showing(Some("FUSES")), ["daily/tuesday.md"]);
        assert!(showing(None).is_empty());
    }

    #[test]
    fn anchoring_a_block_writes_an_id_from_its_words_once() {
        let (dir, root) = workspace();
        let text = "Fuses ^fuses\n\nFuses and relays in the van\n\n| a |\n| --- |\n";
        write_text(root.clone(), "van.md".into(), text.into()).unwrap();

        let id = anchor_block(
            root.clone(),
            "van.md".into(),
            span(text, "Fuses and relays in the van"),
            text.into(),
        )
        .unwrap();
        let again = read(&dir, "van.md");
        let same = anchor_block(
            root.clone(),
            "van.md".into(),
            span(&again, "Fuses and relays in the van ^fuses-and-relays"),
            again.clone(),
        )
        .unwrap();
        let table = anchor_block(
            root.clone(),
            "van.md".into(),
            span(&again, "| a |\n| --- |"),
            again.clone(),
        );

        assert_eq!(id, "fuses-and-relays");
        assert_eq!(same, id);
        assert_eq!(
            read(&dir, "van.md"),
            "Fuses ^fuses\n\nFuses and relays in the van ^fuses-and-relays\n\n| a |\n| --- |\n"
        );
        assert!(table.is_err());
    }

    #[test]
    fn syncing_wraps_the_blocks_once_with_an_id_the_page_has_not() {
        let (dir, root) = workspace();
        let text = "Fuses ^fuses\n\n## Fuses\n\n| a |\n| --- |\n";
        write_text(root.clone(), "van.md".into(), text.into()).unwrap();

        let id = sync_blocks(
            root.clone(),
            "van.md".into(),
            span(text, "## Fuses"),
            span(text, "| a |\n| --- |"),
            text.into(),
        )
        .unwrap();
        let written = read(&dir, "van.md");
        let synced = block_from(&written, ":::synced");
        let again = sync_blocks(
            root.clone(),
            "van.md".into(),
            synced,
            synced,
            written.clone(),
        )
        .unwrap();

        assert_eq!(id, "fuses-2");
        assert_eq!(again, id);
        assert_eq!(
            written,
            "Fuses ^fuses\n\n:::synced ^fuses-2\n\n## Fuses\n\n| a |\n| --- |\n\n:::\n"
        );
    }

    #[test]
    fn unsyncing_a_copy_writes_the_originals_blocks_in_its_place() {
        let (dir, root) = workspace();
        let text = read(&dir, "daily/monday.md");

        let pages = unsync_block(
            root.clone(),
            "daily/monday.md".into(),
            span(&text, "![[Life#^READ-MY-COMMITMENT]]"),
            text.clone(),
        )
        .unwrap();

        assert_eq!(pages, ["daily/monday.md"]);
        assert_eq!(
            read(&dir, "daily/monday.md"),
            "Morning\n\n![[life#^read-my-commitment]]\n\n- Notes\n\n  > [!tip] Read my commitment\n"
        );
        assert_eq!(read(&dir, "life.md"), COMMITMENT);
    }

    #[test]
    fn unsyncing_the_original_makes_every_copy_its_own_blocks() {
        let (dir, root) = workspace();
        let block = block_from(COMMITMENT, ":::synced");

        let pages = unsync_block(root.clone(), "life.md".into(), block, COMMITMENT.into()).unwrap();

        assert_eq!(pages, ["life.md", "daily/monday.md"]);
        assert_eq!(
            read(&dir, "life.md"),
            "---\ntitle: Commitments\n---\n# Commitments\n\n> [!tip] Read my commitment\n\nThe fuse list. ^fuses\n"
        );
        assert_eq!(
            read(&dir, "daily/monday.md"),
            "Morning\n\n> [!tip] Read my commitment\n\n- Notes\n\n  > [!tip] Read my commitment\n"
        );
        // A link to the block stays, and names its page now
        assert_eq!(
            read(&dir, "daily/tuesday.md"),
            "![[life#^fuses]]\n\n[[life#^read-my-commitment]]\n"
        );
    }

    #[test]
    fn unsyncing_an_anchored_block_that_isnt_synced_changes_nothing() {
        let (dir, root) = workspace();
        let list = "- Relays ^relays\n  - Fuse box\n\nThe fuse list. ^fuses\n";
        write_text(root.clone(), "inbox.md".into(), list.into()).unwrap();

        for block in ["- Relays ^relays\n  - Fuse box", "The fuse list. ^fuses"] {
            let refused = unsync_block(
                root.clone(),
                "inbox.md".into(),
                span(list, block),
                list.into(),
            );
            assert!(refused.is_err(), "{block:?} stopped syncing");
        }
        assert_eq!(read(&dir, "inbox.md"), list);
        assert_eq!(read(&dir, "life.md"), COMMITMENT);
    }

    #[test]
    fn deleting_an_original_keeps_its_copies_or_makes_them_its_blocks() {
        let (dir, root) = workspace();
        let fuses = span(COMMITMENT, "The fuse list. ^fuses");

        let kept = delete_original(
            root.clone(),
            "life.md".into(),
            fuses,
            false,
            COMMITMENT.into(),
        )
        .unwrap();
        assert_eq!(kept, ["life.md"]);
        assert_eq!(
            read(&dir, "daily/tuesday.md"),
            "![[life#^fuses]]\n\n[[life#^read-my-commitment]]\n"
        );

        let text = read(&dir, "life.md");
        let synced = block_from(&text, ":::synced");
        let pages = delete_original(root.clone(), "life.md".into(), synced, true, text).unwrap();

        assert_eq!(pages, ["life.md", "daily/monday.md"]);
        assert_eq!(
            read(&dir, "life.md"),
            "---\ntitle: Commitments\n---\n# Commitments\n"
        );
        assert_eq!(
            read(&dir, "daily/monday.md"),
            "Morning\n\n> [!tip] Read my commitment\n\n- Notes\n\n  > [!tip] Read my commitment\n"
        );
    }

    #[test]
    fn a_rename_points_embeds_and_block_links_at_the_new_path() {
        let (dir, root) = workspace();

        rename_path(root.clone(), "life.md".into(), "areas/health.md".into()).unwrap();

        assert_eq!(
            read(&dir, "daily/monday.md"),
            "Morning\n\n![[areas/health#^read-my-commitment]]\n\n- Notes\n\n  ![[areas/health#^READ-MY-COMMITMENT]]\n"
        );
        assert_eq!(
            read(&dir, "daily/tuesday.md"),
            "![[areas/health#^fuses]]\n\n[[areas/health#^read-my-commitment]]\n"
        );
    }

    #[test]
    fn moved_blocks_go_after_a_blank_line_keeping_the_frontmatter_as_written() {
        let front = "---\nStatus:  Draft\n---\n";
        assert_eq!(
            appended(&format!("{front}Body\n\n"), "- Milk\n"),
            format!("{front}Body\n\n- Milk\n")
        );
        assert_eq!(appended(front, "- Milk\n"), format!("{front}- Milk\n"));
        assert_eq!(appended("", "- Milk\n"), "- Milk\n");
    }

    #[test]
    fn moving_anchored_blocks_carries_their_anchors_and_points_links_at_them() {
        let (dir, root) = workspace();
        write_text(
            root.clone(),
            "inbox.md".into(),
            "Keep\n\nThe fuse list. ^fuses\n\n- Relays ^relays\n\nSee [[#^relays]].\n".into(),
        )
        .unwrap();
        write_text(
            root.clone(),
            "notes.md".into(),
            "![[inbox#^fuses]] and [[inbox#^relays|the relays]]\n".into(),
        )
        .unwrap();
        let text = read(&dir, "inbox.md");

        let pages = move_blocks(
            root.clone(),
            "inbox.md".into(),
            vec![BlockRun {
                first: span(&text, "The fuse list. ^fuses"),
                last: span(&text, "- Relays ^relays"),
            }],
            text.clone(),
            "life.md".into(),
        )
        .unwrap();

        assert_eq!(pages, ["inbox.md", "life.md", "notes.md"]);
        assert_eq!(read(&dir, "inbox.md"), "Keep\n\nSee [[life#^relays]].\n");
        // life.md had ^fuses, so the moved block takes ^fuses-2
        assert!(read(&dir, "life.md")
            .ends_with("The fuse list. ^fuses\n\nThe fuse list. ^fuses-2\n\n- Relays ^relays\n"));
        assert_eq!(
            read(&dir, "notes.md"),
            "![[life#^fuses-2]] and [[life#^relays|the relays]]\n"
        );
        // A link to the block that stayed in life.md still names it
        assert_eq!(
            read(&dir, "daily/tuesday.md"),
            "![[life#^fuses]]\n\n[[life#^read-my-commitment]]\n"
        );
    }

    #[test]
    fn moving_several_runs_carries_them_in_their_order_with_their_anchors() {
        let (dir, root) = workspace();
        write_text(
            root.clone(),
            "inbox.md".into(),
            "One ^one\n\nStays\n\nTwo\n\nThree ^three\n\nSee [[#^three]].\n".into(),
        )
        .unwrap();
        write_text(root.clone(), "notes.md".into(), "[[inbox#^one]]\n".into()).unwrap();
        let text = read(&dir, "inbox.md");
        let one = span(&text, "One ^one");

        // In the selection's order, which needn't be the page's
        let pages = move_blocks(
            root.clone(),
            "inbox.md".into(),
            vec![
                BlockRun {
                    first: span(&text, "Two"),
                    last: span(&text, "Three ^three"),
                },
                BlockRun {
                    first: one,
                    last: one,
                },
            ],
            text.clone(),
            "notes.md".into(),
        )
        .unwrap();

        assert_eq!(pages, ["inbox.md", "notes.md"]);
        assert_eq!(read(&dir, "inbox.md"), "Stays\n\nSee [[notes#^three]].\n");
        assert_eq!(
            read(&dir, "notes.md"),
            "[[notes#^one]]\n\nOne ^one\n\nTwo\n\nThree ^three\n"
        );
    }

    #[test]
    fn moved_and_copied_blocks_keep_their_files_and_block_links_from_the_new_page() {
        let (dir, root) = workspace();
        std::fs::create_dir_all(dir.path().join("notes/inbox")).unwrap();
        std::fs::write(dir.path().join("notes/inbox/photo.png"), b"png").unwrap();
        write_text(root.clone(), "plan.md".into(), "Plan\n".into()).unwrap();
        let inbox = "Stays ^stays\n\n![Photo](inbox/photo.png) and [the plan](../plan.md)\n\nThe fuse list. ^fuses\n\nSee [[#^fuses]] and [[#^stays]].\n\n:::synced ^box\n\n![Photo](inbox/photo.png) as in [[#^stays]]\n\n:::\n";
        write_text(root.clone(), "notes/inbox.md".into(), inbox.into()).unwrap();
        write_text(
            root.clone(),
            "daily/friday.md".into(),
            "![[notes/inbox#^box]]\n".into(),
        )
        .unwrap();

        // A copy made where it shows points at the original's files and blocks from its own page
        let friday = read(&dir, "daily/friday.md");
        unsync_block(
            root.clone(),
            "daily/friday.md".into(),
            span(&friday, "![[notes/inbox#^box]]"),
            friday,
        )
        .unwrap();
        assert_eq!(
            read(&dir, "daily/friday.md"),
            "![Photo](../notes/inbox/photo.png) as in [[notes/inbox#^stays]]\n"
        );

        // life.md has ^fuses, so the moved block's link to it follows it to ^fuses-2
        move_blocks(
            root.clone(),
            "notes/inbox.md".into(),
            vec![BlockRun {
                first: span(
                    inbox,
                    "![Photo](inbox/photo.png) and [the plan](../plan.md)",
                ),
                last: span(inbox, "See [[#^fuses]] and [[#^stays]]."),
            }],
            inbox.into(),
            "life.md".into(),
        )
        .unwrap();
        assert!(read(&dir, "life.md").ends_with(
            "The fuse list. ^fuses\n\n![Photo](notes/inbox/photo.png) and [the plan](plan.md)\n\nThe fuse list. ^fuses-2\n\nSee [[#^fuses-2]] and [[notes/inbox#^stays]].\n"
        ));
    }

    #[test]
    fn a_view_an_embed_shows_changes_in_its_originals_fence() {
        let (dir, root) = workspace();
        write_text(
            root.clone(),
            "Books/database.yaml".into(),
            "properties: []\n".into(),
        )
        .unwrap();
        let text = ":::synced ^shelf\n\n```kioku-view@1\ndatabase: Books\n```\n\n:::\n";
        write_text(root.clone(), "shelf.md".into(), text.into()).unwrap();
        let change = ViewBlockChange {
            limit: Some(Some(5)),
            ..ViewBlockChange::default()
        };
        let edit = |base: &str| {
            return edit_embedded_view(
                root.clone(),
                "shelf.md".into(),
                Some("SHELF".into()),
                0,
                None,
                base.into(),
                change.clone(),
            );
        };

        edit(text).unwrap();
        let limited =
            ":::synced ^shelf\n\n```kioku-view@1\ndatabase: Books\nlimit: 5\n```\n\n:::\n";
        assert_eq!(read(&dir, "shelf.md"), limited);

        // A view put before it since is no reason to change that one: the embed's text names the view it showed
        let before = format!("```kioku-view@1\ndatabase: Books\nview: Mine\n```\n\n{limited}");
        write_text(root.clone(), "shelf.md".into(), before.clone()).unwrap();
        let change = ViewBlockChange {
            limit: Some(Some(9)),
            ..ViewBlockChange::default()
        };
        edit_embedded_view(
            root.clone(),
            "shelf.md".into(),
            None,
            0,
            None,
            limited.into(),
            change,
        )
        .unwrap();
        assert_eq!(
            read(&dir, "shelf.md"),
            before.replace("limit: 5", "limit: 9")
        );

        // A change of the same view since refuses the edit
        assert!(edit(text).is_err());
        assert_eq!(
            read(&dir, "shelf.md"),
            before.replace("limit: 5", "limit: 9")
        );
    }

    #[test]
    fn an_agent_anchors_a_block_from_the_text_it_read_merged_and_credited() {
        let (dir, root) = workspace();
        let author = Author::Agent {
            agent: agent("s1"),
            reason: "Link the fuse list".into(),
            summary: None,
        };
        let text = read_text(root.clone(), "daily/tuesday.md".into()).unwrap();
        write_text(
            root.clone(),
            "daily/tuesday.md".into(),
            format!("Added since\n\n{text}"),
        )
        .unwrap();

        let done = apply::apply_one(
            Path::new(&root),
            &author,
            Op::Anchor {
                path: "daily/tuesday.md".into(),
                block: span(&text, "[[life#^read-my-commitment]]").into(),
                base: Base::Text(text),
            },
        )
        .unwrap();

        assert_eq!(done, Done::Anchored("life-read-my".into()));
        assert_eq!(
            read(&dir, "daily/tuesday.md"),
            "Added since\n\n![[life#^fuses]]\n\n[[life#^read-my-commitment]] ^life-read-my\n"
        );
        assert!(credits_of(&root, "daily/tuesday.md").is_some_and(|credits| !credits.is_empty()));
    }
}
