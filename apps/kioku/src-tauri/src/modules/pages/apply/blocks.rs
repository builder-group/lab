//! The ops of blocks that refer to blocks or become more than a block: `Anchor`, `Sync`, `Unsync`,
//! `DeleteOriginal`, `MoveBlocks`, `EditEmbeddedView` and `TableToDatabase`. Their
//! new texts come from `pages::blocks`; every page an op changes is planned with its checks and merge before the
//! first is written, so a refusal changes nothing.

use super::write::{create, plan_write, write};
use super::{Author, Base, Done, Failed, Merge, Step, Touched, Wrote};
use crate::common::KiokuError;
use crate::environment::git;
use crate::modules::database::edit::{in_page, ViewBlockChange};
use crate::modules::database::schema::Schemas;
use crate::modules::files;
use crate::modules::files::names::free_path;
use crate::modules::index;
use crate::modules::pages::blocks::{self, EmbedTarget, Shown};
use crate::modules::pages::resolve::IndexPages;
use kioku_format::names::{self, NameStyle};
use kioku_format::{database, frontmatter};
use kioku_markdown::{block_at, embed_of, plain_text, BlockKind, Span};
use serde_json::{Map, Value};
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
        let (original, copy) = match blocks::read_embed(root, &path, &link, &[])? {
            EmbedTarget::Block {
                path, text, span, ..
            } => (path, blocks::copy_of(&text, span.into())),
            EmbedTarget::Page { path, text } => (path, blocks::copy_of_page(&text)),
            _ => {
                return Err(Failed::from(KiokuError::invalid(
                    "This embed shows nothing to copy: what it names is missing",
                )))
            }
        };
        let copy = copy.map_err(KiokuError::invalid)?;
        let copy = blocks::carried(&copy, &original, &path, &[], &exists_in(root));
        let written = kioku_markdown::replaced_by(&text, block, &copy)
            .map_err(|e| KiokuError::invalid(e.to_string()))?;
        return write_all(
            root,
            author,
            vec![(path.clone(), written, base)],
            Done::Blocks(vec![path]),
        );
    }
    // Only a synced block's frame comes off: any other anchored block would be swapped for its children
    let anchor = kioku_markdown::anchor_of(found)
        .filter(|_| blocks::is_synced(&found.kind))
        .map(|a| a.id.clone());
    let Some(anchor) = anchor else {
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
    (anchor, view, tab): (Option<String>, usize, Option<usize>),
    base: Base,
    change: &ViewBlockChange,
) -> Result<Step, Failed> {
    let text = base_text(root, &path, &base)?;
    let schemas = Schemas::load(root)?;
    let written = in_page(&text, anchor.as_deref(), view, tab, &schemas, change)
        .map_err(KiokuError::invalid)?;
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
    runs: &[(Span, Span)],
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
    let moved = blocks::moved(&text, runs, &target, (&path, &to), &exists_in(root))
        .map_err(KiokuError::invalid)?;
    let schemas = Schemas::load(root)?;
    let writes = index::with_rescanned_index(root, |conn| {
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

pub(super) fn table_to_database(
    root: &Path,
    author: &Author,
    path: String,
    block: Span,
    base: Base,
    folder: &str,
) -> Result<Step, Failed> {
    let text = base_text(root, &path, &base)?;
    let document = kioku_markdown::parse(&text);
    let found = block_at(&document.blocks, block).ok_or_else(changed)?;
    let BlockKind::Table { rows, .. } = &found.kind else {
        return Err(Failed::from(KiokuError::invalid(
            "Only a table turns into a database",
        )));
    };
    let cells = |index: usize| -> Vec<String> {
        return rows.get(index).map_or_else(Vec::new, |row| {
            row.cells
                .iter()
                .map(|cell| plain_text(&cell.content).trim().to_string())
                .collect()
        });
    };
    let properties = column_names(&cells(0));
    let body: Vec<Vec<String>> = (1..rows.len()).map(cells).collect();

    let folder = folder.trim_matches('/');
    let database = free_path(root, folder, &names::file_name("", NameStyle::Slug), true);
    let page = kioku_markdown::replaced_by(&text, block, &database::view_block(&database))
        .map_err(|e| KiokuError::invalid(e.to_string()))?;
    // The page is checked first, so a page changed meanwhile writes nothing
    let planned = plan_write(root, author, &path, page, base, Merge::Refuse)?;

    let mut touched = Vec::new();
    let made = (|| -> Result<(), KiokuError> {
        let mut order = Vec::with_capacity(body.len());
        for row in &body {
            // One key at a time, so they follow the table's columns
            let mut text = String::new();
            for (name, value) in properties.iter().zip(row.iter().skip(1)) {
                if value.is_empty() {
                    continue;
                }
                let mut values = Map::new();
                values.insert(name.clone(), Value::String(value.clone()));
                text = frontmatter::set(&text, &values, &[])
                    .map_err(|_| KiokuError::invalid("A row's values couldn't be written"))?;
            }
            let title = kioku_format::title::escaped(row.first().map_or("", String::as_str));
            let made = create(root, author, &database, &title, &text, None)?;
            if let Done::Added(path) = &made.done {
                order.push(names::stem_of(path).to_string());
            }
            touched.extend(made.touched);
        }
        let yaml = database::new_file_with("", &properties, &order);
        let file = names::database_file(&database);
        touched.extend(write(root, author, file, yaml, Base::New, Merge::Refuse)?.touched);
        if let Some(content) = &planned.content {
            files::write_bytes(root, &path, content)?;
            touched.push(Touched {
                path: path.clone(),
                found: planned.found.clone(),
                record: true,
                kept: None,
                written: Some(content.clone()),
            });
        }
        return Ok(());
    })();
    if let Err(error) = made {
        // Nothing half made stays: the database goes again, and the page wasn't written
        let _ = files::remove(root, &database);
        touched.retain(|t| !t.path.starts_with(&format!("{database}/")));
        return Err(Failed { error, touched });
    }
    return Ok(Step {
        done: Done::Added(database),
        touched,
    });
}

/// The properties a table's header names after its first column, which is the rows' titles: each cell's words, a
/// column without any as "Column 2" and the like, and a name taken before or by the title with " 2" and on added
fn column_names(header: &[String]) -> Vec<String> {
    let mut taken: Vec<String> = Vec::new();
    let mut names = Vec::new();
    for (index, cell) in header.iter().enumerate().skip(1) {
        let wanted = if cell.is_empty() {
            format!("Column {}", index + 1)
        } else {
            cell.clone()
        };
        let mut name = wanted.clone();
        let mut next = 2;
        while database::is_title_name(&name) || taken.contains(&name.to_lowercase()) {
            name = format!("{wanted} {next}");
            next += 1;
        }
        taken.push(name.to_lowercase());
        names.push(name);
    }
    return names;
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
    let writes = index::with_rescanned_index(root, |conn| {
        let showing = blocks::shown_in(conn, &schemas, path, Some(anchor))?;
        let pages = IndexPages::new(conn, &schemas);
        let own = blocks::with_copies(&pages, &own, path, &original, &copy)?.unwrap_or(own);
        let mut writes = vec![(path.to_string(), own, base)];
        let exists = exists_in(root);
        for page in showing.into_iter().filter(|p| p != path) {
            let found = files::read(root, &page)?;
            let copy = blocks::carried(&copy, path, &page, &[], &exists);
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

/// Whether a file is at a workspace path, for the paths blocks carried to another page point at
fn exists_in(root: &Path) -> impl Fn(&str) -> bool + '_ {
    return move |path: &str| root.join(path).is_file();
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
