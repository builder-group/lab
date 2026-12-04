//! The ops of blocks that refer to blocks: `Anchor`, `Sync`, `Unsync`, `DeleteOriginal`, `MoveBlocks` and
//! `EditEmbeddedView`. Their
//! new texts come from `pages::blocks`; every page an op changes is planned with its checks and merge before the
//! first is written, so a refusal changes nothing.

use super::write::plan_write;
use super::{Author, Base, Done, Failed, Merge, Step, Touched, Wrote};
use crate::common::KiokuError;
use crate::environment::git;
use crate::modules::database::edit::{in_page, ViewBlockChange};
use crate::modules::database::schema::Schemas;
use crate::modules::files;
use crate::modules::index;
use crate::modules::pages::blocks::{self, EmbedTarget, Shown};
use crate::modules::pages::resolve::IndexPages;
use kioku_markdown::{block_at, embed_of, Span};
use std::path::Path;

pub(super) fn anchor(
    root: &Path,
    author: &Author,
    path: String,
    block: Span,
    base: Base,
) -> Result<Step, Failed> {
    let text = base_text(root, &path, &base)?;
    let (id, written) = blocks::anchored_text(&text, block).map_err(KiokuError::invalid)?;
    return write_all(
        root,
        author,
        vec![(path, written, base)],
        Done::Anchored(id),
    );
}

pub(super) fn sync(
    root: &Path,
    author: &Author,
    path: String,
    first: Span,
    last: Span,
    base: Base,
) -> Result<Step, Failed> {
    let text = base_text(root, &path, &base)?;
    let (id, written) = blocks::synced_text(&text, first, last).map_err(KiokuError::invalid)?;
    return write_all(
        root,
        author,
        vec![(path, written, base)],
        Done::Anchored(id),
    );
}

pub(super) fn unsync(
    root: &Path,
    author: &Author,
    path: String,
    block: Span,
    base: Base,
) -> Result<Step, Failed> {
    let text = base_text(root, &path, &base)?;
    let document = kioku_markdown::parse(&text);
    let found = block_at(&document.blocks, block).ok_or_else(changed)?;
    if let Some(embed) = embed_of(found) {
        let link = match &embed.anchor {
            Some(anchor) => format!("{}#^{anchor}", embed.target),
            None => embed.target.clone(),
        };
        let copy = match blocks::read_embed(root, &path, &link, &[])? {
            EmbedTarget::Block { text, span, .. } => blocks::copy_of(&text, span.into()),
            EmbedTarget::Page { text, .. } => blocks::copy_of_page(&text),
            _ => {
                return Err(Failed::from(KiokuError::invalid(
                    "This embed shows nothing to copy: what it names is missing",
                )))
            }
        }
        .map_err(KiokuError::invalid)?;
        let written = kioku_markdown::replaced_by(&text, block, &copy)
            .map_err(|e| KiokuError::invalid(e.to_string()))?;
        return write_all(
            root,
            author,
            vec![(path.clone(), written, base)],
            Done::Blocks(vec![path]),
        );
    }
    let Some(anchor) = kioku_markdown::anchor_of(found).map(|a| a.id.clone()) else {
        return Err(Failed::from(KiokuError::invalid(
            "Only an embed or a synced block can stop syncing",
        )));
    };
    let own =
        kioku_markdown::unwrapped(&text, block).map_err(|e| KiokuError::invalid(e.to_string()))?;
    let writes = with_copies_everywhere(root, &path, &text, block, &anchor, own, base)?;
    let pages = writes.iter().map(|(p, _, _)| p.clone()).collect();
    return write_all(root, author, writes, Done::Blocks(pages));
}

pub(super) fn delete_original(
    root: &Path,
    author: &Author,
    path: String,
    block: Span,
    unsync: bool,
    base: Base,
) -> Result<Step, Failed> {
    let text = base_text(root, &path, &base)?;
    let document = kioku_markdown::parse(&text);
    let found = block_at(&document.blocks, block).ok_or_else(changed)?;
    let anchor = kioku_markdown::anchor_of(found).map(|a| a.id.clone());
    let own = kioku_markdown::without_block(&text, block)
        .map_err(|e| KiokuError::invalid(e.to_string()))?;
    let writes = match anchor.filter(|_| unsync) {
        Some(anchor) => with_copies_everywhere(root, &path, &text, block, &anchor, own, base)?,
        None => vec![(path.clone(), own, base)],
    };
    let pages = writes.iter().map(|(p, _, _)| p.clone()).collect();
    return write_all(root, author, writes, Done::Blocks(pages));
}

pub(super) fn edit_embedded_view(
    root: &Path,
    author: &Author,
    path: String,
    anchor: Option<String>,
    view: usize,
    tab: Option<usize>,
    change: &ViewBlockChange,
) -> Result<Step, Failed> {
    let text = files::read(root, &path).map_err(KiokuError::invalid)?;
    let schemas = Schemas::load(root)?;
    let written = in_page(&text, anchor.as_deref(), view, tab, &schemas, change)
        .map_err(KiokuError::invalid)?;
    let base = Base::Text(text);
    return write_all(
        root,
        author,
        vec![(path, written, base)],
        Done::Wrote(Wrote::Written),
    );
}

pub(super) fn move_blocks(
    root: &Path,
    author: &Author,
    path: String,
    first: Span,
    last: Span,
    base: Base,
    to: String,
) -> Result<Step, Failed> {
    if to == path {
        return Err(Failed::from(KiokuError::invalid(
            "The blocks are in that page already",
        )));
    }
    let text = base_text(root, &path, &base)?;
    let target = files::read(root, &to).map_err(KiokuError::not_found)?;
    let moved = blocks::moved(&text, first, last, &target).map_err(KiokuError::invalid)?;
    let schemas = Schemas::load(root)?;
    let writes = index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        let pages = IndexPages::new(conn, &schemas);
        let pointed = |text: &str, page: &str| {
            return blocks::with_block_links_moved(&pages, text, page, &path, &to, &moved.anchors);
        };
        let own = pointed(&moved.from, &path).unwrap_or(moved.from.clone());
        let theirs = pointed(&moved.to, &to).unwrap_or(moved.to.clone());
        let mut writes = vec![
            (path.clone(), own, base.clone()),
            (to.clone(), theirs, Base::Text(target.clone())),
        ];
        if !moved.anchors.is_empty() {
            for page in index::linking_pages(conn, &path)? {
                if page == path || page == to {
                    continue;
                }
                let found = files::read(root, &page)?;
                if let Some(written) = pointed(&found, &page) {
                    writes.push((page, written, Base::Text(found)));
                }
            }
        }
        return pages.checked(writes);
    })?;
    let pages = writes.iter().map(|(p, _, _)| p.clone()).collect();
    return write_all(root, author, writes, Done::Blocks(pages));
}

/// The writes that stop syncing the anchored block at `block` of the page `path`, `text` as read: the page as `own`
/// with its own embeds of the block made copies, and every other page showing the block with its embeds made copies
fn with_copies_everywhere(
    root: &Path,
    path: &str,
    text: &str,
    block: Span,
    anchor: &str,
    own: String,
    base: Base,
) -> Result<Vec<(String, String, Base)>, Failed> {
    let copy = blocks::copy_of(text, block).map_err(KiokuError::invalid)?;
    let original = Shown {
        path: path.to_string(),
        anchor: Some(anchor.to_string()),
    };
    let schemas = Schemas::load(root)?;
    let writes = index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        let showing = blocks::shown_in(conn, &schemas, path, Some(anchor))?;
        let pages = IndexPages::new(conn, &schemas);
        let own = blocks::with_copies(&pages, &own, path, &original, &copy)?.unwrap_or(own);
        let mut writes = vec![(path.to_string(), own, base)];
        for page in showing.into_iter().filter(|p| p != path) {
            let found = files::read(root, &page)?;
            if let Some(written) = blocks::with_copies(&pages, &found, &page, &original, &copy)? {
                writes.push((page, written, Base::Text(found)));
            }
        }
        return pages.checked(writes);
    })?;
    return Ok(writes);
}

/// Writes each `(path, text, base)` from its base, refused where it changed since in the same lines; every write is
/// planned before the first is made
fn write_all(
    root: &Path,
    author: &Author,
    writes: Vec<(String, String, Base)>,
    done: Done,
) -> Result<Step, Failed> {
    let mut planned = Vec::new();
    for (path, text, base) in writes {
        let plan = plan_write(root, author, &path, text, base, Merge::Refuse)?;
        planned.push((path, plan));
    }
    let mut touched = Vec::new();
    for (path, plan) in planned {
        let Some(content) = plan.content else {
            continue;
        };
        if let Err(error) = files::write_bytes(root, &path, &content) {
            return Err(Failed {
                error: KiokuError::from(error),
                touched,
            });
        }
        touched.push(Touched {
            path,
            found: plan.found,
            record: true,
            kept: None,
            written: Some(content),
        });
    }
    return Ok(Step { done, touched });
}

/// The text `base` names
fn base_text(root: &Path, path: &str, base: &Base) -> Result<String, KiokuError> {
    return match base {
        Base::Text(text) => Ok(text.clone()),
        Base::Blob(id) => git::read_blob(root, id)?
            .ok_or_else(|| KiokuError::invalid(format!("Unknown base {id:?}. Read {path} again."))),
        Base::New => Err(KiokuError::invalid(format!(
            "{path} has no block to change"
        ))),
    };
}

fn changed() -> KiokuError {
    return KiokuError::invalid("The page changed and has no block there now. Try again.");
}
