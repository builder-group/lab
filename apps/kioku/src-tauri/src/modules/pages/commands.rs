//! The app's commands that change a workspace's files, and those for pages: writing a file from a base, adding a
//! file, removing, renaming or moving with what belongs to them and what points at them, resolving links, and
//! changing properties. Changes go through `pages::apply`.

use crate::common::clock;
use crate::common::timing::lap;
use crate::common::{format_words, KiokuError};
use crate::environment::workspace::root;
use crate::modules::database::edit::TypeChange;
use crate::modules::database::new_row::RowLink;
use crate::modules::files::{self, FileEntry};
use crate::modules::index;
use crate::modules::pages::apply::{self, Author, Base, Done, Merge, Op, Relocated, Wrote};
use crate::modules::pages::blocks::{self, BlockRun, BlockSpan, EmbedTarget, Shown};
use crate::modules::pages::listing::{self, Listed};
use crate::modules::pages::order;
use crate::modules::pages::resolve::{self, Backlink, LinkTarget};
use crate::modules::pages::settings;
use crate::modules::pages::settings::{SettingsChange, WorkspaceSettings};
use crate::modules::pages::shown;
use kioku_format::frontmatter;
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::links;
use kioku_format::media::{self, Icon};
use kioku_format::names::name_of;
use kioku_format::title::{self, Days};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::path::Path;

/// Every file and folder of the workspace, in the order the sidebar lists them, see `pages::listing`
#[tauri::command]
#[specta::specta]
pub fn file_entries(root_path: String) -> Result<Vec<FileEntry>, KiokuError> {
    return Ok(listing::entries(&root(&root_path)?)?);
}

/// Titles of pages and databases by path, in words as they show on `today`, the window's day, `YYYY-MM-DD`, and as
/// written, see `pages::shown`
#[tauri::command]
#[specta::specta]
pub fn page_titles(root_path: String, today: String) -> Result<shown::PageTitles, KiokuError> {
    let root = root(&root_path)?;
    let today = clock::day(&today)?;
    return Ok(index::read(&root, index::Scope::All, |conn| {
        shown::page_titles(conn, &root, today)
    })?);
}

/// A title as the window gives it: text typed in a plain field, the page title's editor's content, or a title as
/// `title:` holds it, which `page_titles` gave
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum TitleInput {
    /// Text as it is, such as one pasted in a table's Name cell, which a mention or link in it doesn't start
    Text(String),
    /// The editor's inline nodes as JSON of `kioku_markdown::EditInline`s: text, date mentions and page links
    Content(String),
    /// A title as `title:` holds it
    Written(String),
}

impl TitleInput {
    /// The title as `title:` holds it, see `kioku_format::title`
    pub fn written(&self) -> Result<String, KiokuError> {
        return match self {
            TitleInput::Text(text) => Ok(title::escaped(text)),
            TitleInput::Written(written) => Ok(written.trim().to_string()),
            TitleInput::Content(json) => {
                let content: Vec<kioku_markdown::EditInline> = kioku_markdown::edit_from_json(json)
                    .map_err(|e| KiokuError::invalid(format!("The title doesn't read: {e}")))?;
                title::write(&content).map_err(|_| {
                    KiokuError::invalid("A title holds text, date mentions and page links only")
                })
            }
        };
    }
}

/// Tests rename by text typed in a plain field
#[cfg(test)]
impl From<&str> for TitleInput {
    fn from(text: &str) -> TitleInput {
        return TitleInput::Text(text.to_string());
    }
}

/// `title` in words as the title of the page at `path` shows it on `today`, the window's day, as the tab and the
/// sidebar show a title as it is typed, before the rename writes it
#[tauri::command]
#[specta::specta]
pub fn shown_title(
    root_path: String,
    path: String,
    title: TitleInput,
    today: String,
) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let written = title.written()?;
    let days = Days::Shown {
        today: clock::day(&today)?,
    };
    return Ok(shown::words_in(&root, &path, &written, days)?);
}

/// Icons of pages and databases by path, see `pages::shown`
#[tauri::command]
#[specta::specta]
pub fn page_icons(root_path: String) -> Result<HashMap<String, Icon>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(index::read(&root, index::Scope::All, |conn| {
        shown::icons(conn, &root)
    })?);
}

/// Writes a file the app read and changed, such as a row with a new cell value. `base` is the text it read, `None`
/// for a file it creates. When the file changed since, such as by an agent's write, the two merge three ways, and
/// the write is refused with `ChangedSinceRead` where both change the same lines. An outside change of the file is
/// credited to Outside Kioku first, so the write never makes it the person's.
#[tauri::command]
#[specta::specta]
pub fn write_text(
    root_path: String,
    path: String,
    content: String,
    base: Option<String>,
) -> Result<Wrote, KiokuError> {
    return write(&root_path, path, content, base, Merge::Refuse);
}

/// Writes a page's text the person typed from `base`, the text the page last read or wrote. When an agent wrote
/// the file meanwhile, the typing is merged with its write. Where both change the same lines the typing wins, since
/// it is what the person sees, and the answer says so, so the page can tell them.
#[tauri::command]
#[specta::specta]
pub fn save_page(
    root_path: String,
    path: String,
    content: String,
    base: Option<String>,
) -> Result<Wrote, KiokuError> {
    return write(&root_path, path, content, base, Merge::KeepNew);
}

fn write(
    root_path: &str,
    path: String,
    text: String,
    base: Option<String>,
    merge: Merge,
) -> Result<Wrote, KiokuError> {
    let op = Op::Write {
        path,
        text,
        base: base.map(Base::Text).unwrap_or(Base::New),
        merge,
    };
    return match apply::apply_one(&root(root_path)?, &Author::You, op)? {
        Done::Wrote(wrote) => Ok(wrote),
        _ => Ok(Wrote::Written),
    };
}

/// Writes an older version's text over the page at `path`, where it is today, as `write_text` does. A title the text
/// has and the page hasn't renames the page to it, with everything a rename takes along, so a version from before a
/// rename comes back with its name, and its links into the page's own folder lead there again.
#[tauri::command]
#[specta::specta]
pub fn restore_text(
    root_path: String,
    path: String,
    content: String,
    base: String,
) -> Result<Listed<Relocated>, KiokuError> {
    let root = root(&root_path)?;
    let op = Op::Write {
        path: path.clone(),
        text: content,
        base: Base::Text(base),
        merge: Merge::Refuse,
    };
    let mut relocated = match apply::apply_one(&root, &Author::You, op)? {
        Done::Moved(relocated) => relocated,
        _ => Relocated {
            path,
            moves: Vec::new(),
            rewritten: Vec::new(),
        },
    };
    relocated.rewritten.push(relocated.path.clone());
    return Ok(listed(&root, relocated, &[]));
}

/// A file added to a page: its workspace path, and how the page links it
#[derive(Debug, Clone, Serialize, specta::Type)]
pub struct AddedFile {
    pub path: String,
    /// Relative to the page, written as `form` asked, see `kioku_format::media::link`
    pub link: String,
}

/// Adds a file to the page or database whose file is `page`, such as an uploaded icon or cover or a file block's
/// upload, in the folder its files go in (`kioku_format::media::folder`) under the file's own name, with `-2` added
/// when that is taken. Pages, YAML and hidden files are refused, since they would be read as pages or settings.
#[tauri::command]
#[specta::specta]
pub fn add_file(
    root_path: String,
    page: String,
    name: String,
    bytes: Vec<u8>,
    form: media::LinkForm,
) -> Result<AddedFile, KiokuError> {
    let op = Op::Add {
        folder: media::folder(&page),
        name,
        bytes,
    };
    return match apply::apply_one(&root(&root_path)?, &Author::You, op)? {
        Done::Added(path) => Ok(AddedFile {
            link: media::link(&page, &path, form),
            path,
        }),
        _ => Err(KiokuError::from("The file wasn't added")),
    };
}

/// `add_file` for the app's window, with the file's bytes as the request's body rather than a list of numbers in
/// JSON, so a large video or recording goes over as it is. The workspace, page, name and link form are its headers
/// `Kioku-Root`, `Kioku-Page`, `Kioku-Name` and `Kioku-LinkForm`, each percent-encoded. Not in the typed bindings, since
/// its body is raw: the window calls it through `addFileBytes` in `src/environment`.
#[tauri::command]
pub fn add_file_bytes(request: tauri::ipc::Request<'_>) -> Result<AddedFile, KiokuError> {
    let header = |name: &str| -> Result<String, KiokuError> {
        let value = request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| KiokuError::invalid(format!("The file's {name} is missing")))?;
        return Ok(percent_encoding::percent_decode_str(value)
            .decode_utf8_lossy()
            .to_string());
    };
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(KiokuError::invalid("The file's bytes are missing"));
    };
    let form = serde_json::from_value(Value::String(header("Kioku-LinkForm")?))
        .map_err(|e| KiokuError::invalid(format!("The file's link form doesn't read: {e}")))?;
    return add_file(
        header("Kioku-Root")?,
        header("Kioku-Page")?,
        header("Kioku-Name")?,
        bytes.clone(),
        form,
    );
}

/// Like `add_file` for an image the person picked in the app's file dialog, by its absolute path
#[tauri::command]
#[specta::specta]
pub fn copy_file(
    root_path: String,
    page: String,
    source: String,
    form: media::LinkForm,
) -> Result<AddedFile, KiokuError> {
    if files::is_hidden_path(&source) {
        return Err(KiokuError::invalid(format!(
            "{source} is hidden, and Kioku doesn't open hidden files or folders"
        )));
    }
    let source = Path::new(&source);
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .ok_or_else(|| KiokuError::invalid(format!("{} isn't a file", source.display())))?;
    if !files::is_image(&name) {
        return Err(KiokuError::invalid(format!(
            "{name} isn't an image. Choose a PNG, JPG, GIF, SVG or WebP file."
        )));
    }
    let bytes = std::fs::read(source).map_err(|e| format!("Can't read {name}: {e}"))?;
    return add_file(root_path, page, name, bytes, form);
}

/// What a delete removed
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct Removed {
    /// Every file it deleted, which the window's Undo brings back (`bring_back`)
    pub files: Vec<String>,
}

/// Deletes a page or folder with everything in it, and answers the files it deleted
#[tauri::command]
#[specta::specta]
pub fn remove_path(root_path: String, path: String) -> Result<Listed<Removed>, KiokuError> {
    let root = root(&root_path)?;
    let op = Op::Delete { path: path.clone() };
    return match apply::apply_one(&root, &Author::You, op)? {
        Done::Deleted(files) => Ok(Listed::at(&root, Removed { files }, &[path])),
        _ => Err(KiokuError::from("Nothing was deleted")),
    };
}

/// A page or database just made: its path, how a link names it, `kioku_format::links::target_for`, and the rows a
/// link to it was written in
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct Created {
    pub path: String,
    pub link: String,
    pub linked: Vec<String>,
}

impl Created {
    // What was made at `path`, with how the file list is now there
    fn listed(root: &Path, path: String, linked: Vec<String>) -> Listed<Created> {
        let link = links::target_for(&path);
        let at = [path.clone()];
        return Listed::at(root, Created { path, link, linked }, &at);
    }
}

/// Makes a page in `folder` with `text` and returns its path and link, titled `title`, text as typed, which a mention
/// or link in it doesn't start (`kioku_format::title::escaped`): named for it as every writer names pages
/// (`kioku_format::names::file_name`), with `-2` added when that name or its folder of subpages is taken there.
/// Given `last_among`, the rest of the folder as the sidebar shows it, the page goes last there, and a row of the
/// database at `folder` gets `links` from other rows, such as those `new_row_values` gives, in the same op; see
/// `Op::Create`.
#[tauri::command]
#[specta::specta]
pub fn create_page(
    root_path: String,
    folder: String,
    title: String,
    text: String,
    last_among: Option<Vec<String>>,
    links: Option<Vec<RowLink>>,
) -> Result<Listed<Created>, KiokuError> {
    let root = root(&root_path)?;
    let links = links.unwrap_or_default();
    let linked = links.iter().map(|l| l.target.clone()).collect();
    let op = Op::Create {
        folder,
        title: title::escaped(&title),
        text,
        at: None,
        last_among,
        links,
    };
    return match apply::apply_one(&root, &Author::You, op)? {
        Done::Added(path) => Ok(Created::listed(&root, path, linked)),
        _ => Err(KiokuError::from("The page wasn't made")),
    };
}

/// Makes a database titled the text `title` in `folder` and returns its folder's path and link, named for `title` as a
/// page is, with `-2` added when that is taken there: a `database.yaml` with no property but the title, and one table
/// view, see `Op::CreateDatabase`. Given `last_among`, it goes last in the folder like `create_page`'s page.
#[tauri::command]
#[specta::specta]
pub fn create_database(
    root_path: String,
    folder: String,
    title: String,
    last_among: Option<Vec<String>>,
) -> Result<Listed<Created>, KiokuError> {
    let root = root(&root_path)?;
    let op = Op::CreateDatabase {
        folder,
        title: title::escaped(&title),
        last_among,
    };
    return match apply::apply_one(&root, &Author::You, op)? {
        Done::Added(path) => Ok(Created::listed(&root, path, Vec::new())),
        _ => Err(KiokuError::from("The database wasn't made")),
    };
}

/// Copies the page or database `path` beside it, named like it with `-2` added, with its subpages, rows and files,
/// and returns the copy's path, see `Op::Duplicate`
#[tauri::command]
#[specta::specta]
pub fn duplicate_path(root_path: String, path: String) -> Result<String, KiokuError> {
    let op = Op::Duplicate { path };
    return match apply::apply_one(&root(&root_path)?, &Author::You, op)? {
        Done::Added(path) => Ok(path),
        _ => Err(KiokuError::from("Nothing was copied")),
    };
}

/// Renames a page or database for a new title, see `Op::Retitle`, refused like `rename_path`, and with `seen`, the
/// title the caller last saw, such as an undo's, with `changedSinceRead` when it changed since
#[tauri::command]
#[specta::specta]
pub fn retitle_page(
    root_path: String,
    path: String,
    title: TitleInput,
    seen: Option<TitleInput>,
) -> Result<Listed<Relocated>, KiokuError> {
    let op = Op::Retitle {
        from: path,
        title: title.written()?,
        seen: seen.map(|seen| seen.written()).transpose()?,
    };
    return relocated(&root(&root_path)?, op, &[]);
}

/// Renames a database to the name its title gives it, once a title typed into its `database.yaml` is done, see
/// `Op::NameByTitle`
#[tauri::command]
#[specta::specta]
pub fn name_by_title(root_path: String, path: String) -> Result<Listed<Relocated>, KiokuError> {
    return relocated(&root(&root_path)?, Op::NameByTitle { path }, &[]);
}

/// Renames or moves a page or folder to `to` with its folder of subpages and images, its database's templates, its
/// favorites and the links and database names that point at it, as one change, see `pages::rename`. A name a file
/// has there is refused with `createdMeanwhile`.
#[tauri::command]
#[specta::specta]
pub fn rename_path(
    root_path: String,
    from: String,
    to: String,
) -> Result<Listed<Relocated>, KiokuError> {
    let op = Op::Rename { from, to };
    return relocated(&root(&root_path)?, op, &[]);
}

/// Moves a page or folder into `folder`, `""` for the top level, like `rename_path` under its own name, or with `-2`
/// added when that is taken there
#[tauri::command]
#[specta::specta]
pub fn move_path(
    root_path: String,
    path: String,
    folder: String,
) -> Result<Listed<Relocated>, KiokuError> {
    let op = Op::Move { from: path, folder };
    return relocated(&root(&root_path)?, op, &[]);
}

/// Puts a page, folder or database the person dragged in the sidebar into `folder`, `""` for the top level, at
/// `index` among `others`, the names of the rest of `folder` in the order the sidebar shows them, and keeps that
/// order in the folder's page, see `Op::Place`. Without `index`, as for a page dropped onto another, it goes after
/// the pages the folder lists.
#[tauri::command]
#[specta::specta]
pub fn place_path(
    root_path: String,
    path: String,
    folder: String,
    others: Vec<String>,
    index: Option<u32>,
) -> Result<Listed<Relocated>, KiokuError> {
    let root = root(&root_path)?;
    // The file that keeps the folder's order, which the place may have made, such as the first `kioku.yaml`, and
    // which the page is placed after when it is the one before it
    let holder = order::holder(&root, &folder);
    let op = Op::Place {
        from: path,
        folder,
        others,
        index: index.map(|index| index as usize),
    };
    return relocated(&root, op, holder.as_slice());
}

// Applies a rename, move or place, and answers what moved, see `listed`
fn relocated(root: &Path, op: Op, also: &[String]) -> Result<Listed<Relocated>, KiokuError> {
    return match apply::apply_one(root, &Author::You, op)? {
        Done::Moved(relocated) => Ok(listed(root, relocated, also)),
        _ => Err(KiokuError::from("Nothing was moved")),
    };
}

// What moved, with how the file list is now where it was and went, where the page or folder is placed, also when it
// stayed in its folder, and at `also`, files the op may have made
fn listed(root: &Path, relocated: Relocated, also: &[String]) -> Listed<Relocated> {
    let mut paths = listing::moved(&relocated.moves);
    for path in std::iter::once(&relocated.path).chain(also) {
        if !paths.contains(path) {
            paths.push(path.clone());
        }
    }
    let _listing = lap("move: file list change");
    return Listed::at(root, relocated, &paths);
}

/// What each of `links`, as written between the brackets in the page at `from`, names, see `pages::resolve`
#[tauri::command]
#[specta::specta]
pub fn resolve_links(
    root_path: String,
    from: String,
    links: Vec<String>,
) -> Result<Vec<LinkTarget>, KiokuError> {
    return Ok(resolve::resolve_links(&root(&root_path)?, &from, &links)?);
}

/// The pages that link to the page at `path`, each once, for its panel's Linked from, see `resolve::backlinks`
#[tauri::command]
#[specta::specta]
pub fn backlinks(root_path: String, path: String) -> Result<Vec<Backlink>, KiokuError> {
    let root = root(&root_path)?;
    files::resolve(&root, &path).map_err(KiokuError::invalid)?;
    return Ok(resolve::backlinks(&root, &path)?);
}

/// What an embed shows, `link` its text between `[[` and `]]` such as `van/wiring#^fuses`, in the page `host`,
/// inside the embeds `around` it, outermost first: the original's page path and text, with the block's span in that
/// text, or why it shows nothing, a cycle or more than four embeds deep included. A link to a block reads the same
/// with nothing around it. See `pages::blocks::read_embed`.
#[tauri::command]
#[specta::specta]
pub fn read_embed(
    root_path: String,
    host: String,
    link: String,
    around: Vec<Shown>,
) -> Result<EmbedTarget, KiokuError> {
    return Ok(blocks::read_embed(
        &root(&root_path)?,
        &host,
        &link,
        &around,
    )?);
}

/// What the hover card of the page link `link`, its text between `[[` and `]]`, in the page `host` shows: the page or
/// database it names and the first lines of the page or of the block it links to, `None` while it names no one page.
/// See `pages::blocks::glimpse`.
#[tauri::command]
#[specta::specta]
pub fn page_glimpse(
    root_path: String,
    host: String,
    link: String,
) -> Result<Option<blocks::PageGlimpse>, KiokuError> {
    return Ok(blocks::glimpse(&root(&root_path)?, &host, &link)?);
}

/// The pages that show the page at `path` through an embed, or with `anchor` its block, most recently changed first,
/// for "Shown in N pages" and before deleting an original
#[tauri::command]
#[specta::specta]
pub fn shown_in(
    root_path: String,
    path: String,
    anchor: Option<String>,
) -> Result<Vec<String>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(blocks::pages_showing(&root, &path, anchor.as_deref())?);
}

/// Gives the block at `block` of the page `path`, its span in `base`, the text the page has, an anchor and answers
/// it, or the one it has, for Copy link to block and a link or embed made to it; see `Op::Anchor`
#[tauri::command]
#[specta::specta]
pub fn anchor_block(
    root_path: String,
    path: String,
    block: BlockSpan,
    base: String,
) -> Result<String, KiokuError> {
    let op = Op::Anchor {
        path,
        block: block.into(),
        base: Base::Text(base),
    };
    return anchored(&root_path, op);
}

/// Turns the sibling blocks from `first` to `last` of the page `path`, spans in `base`, into a synced block and
/// answers its anchor, as Turn into synced block; see `Op::Sync`
#[tauri::command]
#[specta::specta]
pub fn sync_blocks(
    root_path: String,
    path: String,
    first: BlockSpan,
    last: BlockSpan,
    base: String,
) -> Result<String, KiokuError> {
    let op = Op::Sync {
        path,
        first: first.into(),
        last: last.into(),
        base: Base::Text(base),
    };
    return anchored(&root_path, op);
}

/// Stops syncing the embed or synced block at `block` of the page `path`, its span in `base`, and answers the pages
/// written, the block's own first; see `Op::Unsync`
#[tauri::command]
#[specta::specta]
pub fn unsync_block(
    root_path: String,
    path: String,
    block: BlockSpan,
    base: String,
) -> Result<Vec<String>, KiokuError> {
    let op = Op::Unsync {
        path,
        block: block.into(),
        base: Base::Text(base),
    };
    return written_blocks(&root_path, op);
}

/// Deletes the block at `block` of the page `path`, its span in `base`, with `unsync` writing a copy of it in place
/// of every embed of it first, as Notion's Delete and unsync copies, and answers the pages written; see
/// `Op::DeleteOriginal`
#[tauri::command]
#[specta::specta]
pub fn delete_original(
    root_path: String,
    path: String,
    block: BlockSpan,
    unsync: bool,
    base: String,
) -> Result<Vec<String>, KiokuError> {
    let op = Op::DeleteOriginal {
        path,
        block: block.into(),
        unsync,
        base: Base::Text(base),
    };
    return written_blocks(&root_path, op);
}

/// Moves runs of sibling blocks of the page `path`, spans in `base`, to the end of the page `to` in their order, as
/// Move to does, with their anchors, pointing every link and embed naming one at `to`, and answers the pages written;
/// see `Op::MoveBlocks`
#[tauri::command]
#[specta::specta]
pub fn move_blocks(
    root_path: String,
    path: String,
    runs: Vec<BlockRun>,
    base: String,
    to: String,
) -> Result<Vec<String>, KiokuError> {
    let op = Op::MoveBlocks {
        path,
        runs: runs
            .into_iter()
            .map(|run| (run.first.into(), run.last.into()))
            .collect(),
        base: Base::Text(base),
        to,
    };
    return written_blocks(&root_path, op);
}

/// Turns the simple table at `block` of the page `path`, its span in `base`, into a database in `folder`, with a view
/// of it in the table's place, as Notion's Turn into database, and answers the database's folder; see
/// `Op::TableToDatabase`
#[tauri::command]
#[specta::specta]
pub fn table_to_database(
    root_path: String,
    path: String,
    block: BlockSpan,
    base: String,
    folder: String,
) -> Result<String, KiokuError> {
    let op = Op::TableToDatabase {
        path,
        block: block.into(),
        base: Base::Text(base),
        folder,
    };
    return match apply::apply_one(&root(&root_path)?, &Author::You, op)? {
        Done::Added(database) => Ok(database),
        _ => Err(KiokuError::from("The database wasn't made")),
    };
}

fn anchored(root_path: &str, op: Op) -> Result<String, KiokuError> {
    return match apply::apply_one(&root(root_path)?, &Author::You, op)? {
        Done::Anchored(id) => Ok(id),
        _ => Err(KiokuError::from("No anchor was written")),
    };
}

fn written_blocks(root_path: &str, op: Op) -> Result<Vec<String>, KiokuError> {
    return match apply::apply_one(&root(root_path)?, &Author::You, op)? {
        Done::Blocks(pages) => Ok(pages),
        _ => Ok(Vec::new()),
    };
}

/// `text` with the links whose target is `link`'s pointed at the page at `path` in the form a writer writes, its full
/// path `[[ideas/garden-plan]]`, for picking the page an ambiguous link means
#[tauri::command]
#[specta::specta]
pub fn with_link_pointed(text: String, link: String, path: String) -> Result<String, KiokuError> {
    return Ok(resolve::with_link_pointed(&text, &link, &path));
}

/// Adds a page or database to the sidebar's Favorites, before the favorite `before` or at their end, or takes it
/// out, and returns the favorites after, see `Op::SetFavorite`
#[tauri::command]
#[specta::specta]
pub fn set_favorite(
    root_path: String,
    path: String,
    is_favorite: bool,
    before: Option<String>,
) -> Result<Vec<String>, KiokuError> {
    let root = root(&root_path)?;
    let op = Op::SetFavorite {
        path,
        is_favorite,
        before,
    };
    apply::apply_one(&root, &Author::You, op)?;
    let text = files::read(&root, SETTINGS_FILE).unwrap_or_default();
    let list = settings::favorites(&text).unwrap_or_default();
    return Ok(list
        .into_iter()
        .filter_map(|item| Some(settings::favorite_path(&root, item.as_str()?)))
        .collect());
}

/// The workspace's name, Favorites and property types from `kioku.yaml`, none without the file, see
/// `settings::read`
#[tauri::command]
#[specta::specta]
pub fn read_settings(root_path: String) -> Result<WorkspaceSettings, KiokuError> {
    let root = root(&root_path)?;
    let text = match files::resolve(&root, SETTINGS_FILE) {
        Ok(path) if path.is_file() => files::read(&root, SETTINGS_FILE)?,
        _ => String::new(),
    };
    return Ok(settings::read(&root, &text));
}

/// What a change of `kioku.yaml` from `before` to `after` does, for Changes and History, see
/// `settings::describe_change`
#[tauri::command]
#[specta::specta]
pub fn describe_settings_change(
    root_path: String,
    before: String,
    after: String,
) -> Result<Vec<SettingsChange>, KiokuError> {
    let root = root(&root_path)?;
    return Ok(settings::describe_change(&root, &before, &after));
}

/// Names the workspace with `name:` in `kioku.yaml`, which the sidebar and Settings show. An empty name takes the
/// key out, so the folder's name shows again.
#[tauri::command]
#[specta::specta]
pub fn set_workspace_name(root_path: String, name: String) -> Result<(), KiokuError> {
    let root = root(&root_path)?;
    let name = name.trim();
    if name.is_empty() && !root.join(SETTINGS_FILE).is_file() {
        return Ok(());
    }
    let value = if name.is_empty() {
        Value::Null
    } else {
        Value::String(name.to_string())
    };
    let set = Map::from_iter([("name".to_string(), value)]);
    apply::apply_one(&root, &Author::You, Op::SetSettings { set })?;
    return Ok(());
}

/// Changes the workspace's type of the property `name` of pages outside a database, in `kioku.yaml`, see
/// `Op::SetPropertyType`. Answers the entry it had before, `null` for none, for an undo.
#[tauri::command]
#[specta::specta]
pub fn set_property_type(
    root_path: String,
    name: String,
    change: TypeChange,
) -> Result<TypeEntry, KiokuError> {
    let root = root(&root_path)?;
    let text = files::read(&root, SETTINGS_FILE).unwrap_or_default();
    let before = settings::property_type(&text, &name).unwrap_or_default();
    apply::apply_one(&root, &Author::You, Op::SetPropertyType { name, change })?;
    return Ok(TypeEntry(before));
}

/// A property type's entry in `kioku.yaml` as written, `null` for none
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(transparent)]
pub struct TypeEntry(#[specta(type = Option<specta_typescript::Unknown>)] pub Option<Value>);

/// Properties to change: values to set, where `null` removes, names to remove, names to keep with no value, written
/// `Name:`, and properties to rename, which keep their place and value. A date is set as `{ start, end }`, `end` null
/// for one day, and written as the format writes dates.
#[derive(Debug, Clone, Default, Deserialize, specta::Type)]
pub struct PropertyChanges {
    #[serde(default)]
    #[specta(type = std::collections::HashMap<String, specta_typescript::Unknown>)]
    pub set: Map<String, Value>,
    #[serde(default)]
    pub remove: Vec<String>,
    #[serde(default)]
    pub empty: Vec<String>,
    #[serde(default)]
    pub rename: Vec<PropertyRename>,
}

/// A property renamed on one page
#[derive(Debug, Clone, Deserialize, specta::Type)]
pub struct PropertyRename {
    pub from: String,
    pub to: String,
}

/// The values the person saw of the properties a change sets or removes, by name, `null` for none
#[derive(Debug, Clone, Default, Deserialize, specta::Type)]
#[serde(transparent)]
pub struct SeenValues(
    #[specta(type = std::collections::HashMap<String, specta_typescript::Unknown>)]
    pub  Map<String, Value>,
);

/// Changes properties in a page's frontmatter, only their lines, and returns the page's text after. `seen` holds the
/// value the person saw of each property changed, `null` for none: one an agent changed since to another value is
/// refused with `changedSinceRead`, and other changes since stay. A frontmatter that can't be read is refused with
/// `invalid`.
#[tauri::command]
#[specta::specta]
pub fn set_properties(
    root_path: String,
    path: String,
    changes: PropertyChanges,
    seen: SeenValues,
) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let base = seen_base(&root, &path, &seen.0);
    let op = Op::SetProperties {
        path,
        set: changes.set,
        remove: changes.remove,
        empty: changes.empty,
        rename: changes.rename.into_iter().map(|r| (r.from, r.to)).collect(),
        base: Base::Text(base),
    };
    return match apply::apply_one(&root, &Author::You, op)? {
        Done::Properties { text, .. } => Ok(text),
        _ => Err(KiokuError::from("The properties weren't set")),
    };
}

/// The page as it is with the changed properties as the person saw them, which `SetProperties` checks the change
/// against property by property under the lock. A number seen as `5` where the file has `5.0` counts as the same, a
/// date seen as the window handed it, `{ start, end }`, as the same date however the file writes it, and a relation's
/// rows, `{ path, title }`, as the links that name them, however they are written.
fn seen_base(root: &Path, path: &str, seen: &Map<String, Value>) -> String {
    // A page that isn't there or can't be read is refused by `apply` before its base counts
    let Ok(current) = files::read(root, path) else {
        return String::new();
    };
    let (now, _) = frontmatter::parse(&current);
    let seen: Map<String, Value> = seen
        .iter()
        .filter(|(key, value)| !shows_rows(root, path, key, &now, value))
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect();
    let seen = apply::written_values(seen);
    let differs: Map<String, Value> = seen
        .iter()
        .filter(|(key, value)| !is_same(now.get(key.as_str()).unwrap_or(&Value::Null), value))
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect();
    if differs.is_empty() {
        return current;
    }
    // A `null` removes the property, as the person saw none
    return frontmatter::set(&current, &differs, &[]).unwrap_or(current);
}

/// Whether the relation `key` of the page at `path` still shows the rows `seen`
fn shows_rows(root: &Path, path: &str, key: &str, now: &Map<String, Value>, seen: &Value) -> bool {
    let rows = match seen {
        Value::Null => Some(Vec::new()),
        Value::Array(rows) => rows
            .iter()
            .map(|row| row.get("path").and_then(Value::as_str))
            .collect(),
        _ => None,
    };
    let Some(rows) = rows else {
        return false;
    };
    let now = now.get(key).unwrap_or(&Value::Null);
    if now.is_null() || links::in_value(now).is_empty() {
        return false;
    }
    return apply::related_rows(root, path, key, now)
        .ok()
        .flatten()
        .is_some_and(|shown| shown == rows);
}

fn is_same(a: &Value, b: &Value) -> bool {
    return match (a, b) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        // A range written `{ start, end }`, as before, and the same range written `start/end`
        (Value::Object(_), _) | (_, Value::Object(_)) => {
            let date = kioku_format::dates::from_json;
            a == b || date(a).is_some_and(|d| date(b) == Some(d))
        }
        _ => a == b,
    };
}

/// `text` with properties changed like `set_properties` does, for a page not written yet, such as a new row or a
/// page from a template that waits in memory for its first edit
#[tauri::command]
#[specta::specta]
pub fn with_properties(text: String, changes: PropertyChanges) -> Result<String, KiokuError> {
    let refused = |refusal: frontmatter::Refusal| {
        KiokuError::invalid(format_words::refusal(refusal, "the page"))
    };
    let rename: Vec<(String, String)> = changes
        .rename
        .into_iter()
        .map(|PropertyRename { from, to }| (from, to))
        .collect();
    return apply::with_properties(&text, changes.set, &changes.remove, &changes.empty, &rename)
        .map_err(refused);
}

/// A page's text split as every reader splits it (`kioku_format::frontmatter`), for the window, which never reads
/// frontmatter itself
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PageFile {
    /// The properties of its frontmatter, none without one
    #[specta(type = std::collections::HashMap<String, specta_typescript::Unknown>)]
    pub properties: Map<String, Value>,
    /// The frontmatter as written, its `---` lines and a byte order mark before it included, `None` without one
    pub frontmatter: Option<String>,
    /// The frontmatter isn't YAML properties, such as a half-typed edit by hand. Its properties then read as none
    /// and can't be changed, so a change never drops the keys that are there.
    pub is_unreadable: bool,
    /// The text after the frontmatter
    pub body: String,
    /// The page's `icon:`, an emoji or a file, `None` without one
    pub icon: Option<media::Icon>,
    /// The properties whose value is one page link or a list of only page links, by name, see
    /// `kioku_format::links::only_in_value`
    pub links: HashMap<String, Vec<PropertyLink>>,
    /// `title:`'s inline nodes, text, date mentions and page links, as JSON of `kioku_markdown::Inline`s, which the
    /// page's title edits (`kioku_format::title::parts`); `None` without the key
    pub title: Option<String>,
    /// The body's leading level-1 heading is the page's title, on a page without `title:`
    /// (`kioku_format::title::is_heading_title`), so where the page shows its title the heading isn't a block. Every
    /// other page shows a leading heading as the block it is.
    pub is_heading_title: bool,
}

/// A page link in a property's value
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PropertyLink {
    /// The link as written, `[[Pillars/Health|Health]]`, which `resolve_links` takes
    pub text: String,
    /// The name of the page it names, `Health`, which shows while it names no page
    pub name: String,
}

/// `text`, a page's, split into its properties, its frontmatter as written and its body, see `PageFile`
#[tauri::command]
#[specta::specta]
pub fn read_page_file(text: String) -> Result<PageFile, KiokuError> {
    return Ok(page_file(&text));
}

/// A page's file as opening it needs it, in one call: its text as `read_text` reads it, split as `read_page_file`
/// splits it, and its body as `parse_page` reads it. `NotFound` when there is no file at `path`.
#[tauri::command]
#[specta::specta]
pub fn read_page(root_path: String, path: String) -> Result<PageRead, KiokuError> {
    let text = files::commands::read_text(root_path, path)?;
    let file = page_file(&text);
    let body = serde_json::to_string(&kioku_markdown::parse(&file.body))
        .map_err(|e| KiokuError::from(e.to_string()))?;
    return Ok(PageRead { text, file, body });
}

/// What `read_page` answers
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PageRead {
    pub text: String,
    pub file: PageFile,
    /// The file's body as `parse_page` answers it, JSON of `kioku_markdown::Document`
    pub body: String,
}

fn page_file(text: &str) -> PageFile {
    let is_heading_title =
        title::is_heading_title(&frontmatter::parse(text).0, &kioku_markdown::parse(text));
    let Some(split) = frontmatter::split(text) else {
        return PageFile {
            properties: Map::new(),
            frontmatter: None,
            is_unreadable: false,
            body: text.to_string(),
            icon: None,
            links: HashMap::new(),
            title: None,
            is_heading_title,
        };
    };
    let read = frontmatter::read(text);
    let is_unreadable = read.is_err();
    let properties = read.unwrap_or_default();
    let icon = properties
        .get("icon")
        .and_then(Value::as_str)
        .and_then(media::Icon::read);
    let links = properties
        .iter()
        .filter_map(|(name, value)| {
            let links = links::only_in_value(value)?
                .into_iter()
                .map(|(text, target)| PropertyLink {
                    text: text.to_string(),
                    name: name_of(target).to_string(),
                })
                .collect();
            return Some((name.clone(), links));
        })
        .collect();
    let title = properties.get(title::TITLE_KEY).map(|_| {
        let written = title::read("", text).written;
        return serde_json::to_string(&title::parts(&written)).unwrap_or_default();
    });
    return PageFile {
        is_unreadable,
        links,
        title,
        properties,
        frontmatter: Some(text[..text.len() - split.body.len()].to_string()),
        body: split.body.to_string(),
        icon,
        is_heading_title,
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
    use crate::modules::changes::agent_edits;
    use crate::modules::changes::commands::changes;
    use crate::modules::database::commands::{link_row, LinkRow};
    use crate::modules::files::commands::read_text;
    use crate::modules::files::trust;
    use crate::modules::testing::write_text;
    use crate::modules::testing::*;
    use serde_json::json;

    fn props(pairs: &[(&str, Value)]) -> PropertyChanges {
        let set = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect();
        return PropertyChanges {
            set,
            remove: Vec::new(),
            ..Default::default()
        };
    }

    #[test]
    fn a_favorite_is_added_and_taken_out_of_kioku_yaml() {
        let (dir, root) = workspace();
        let star = |path: &str, is_favorite: bool| {
            return set_favorite(root.clone(), path.into(), is_favorite, None);
        };
        write_text(root.clone(), "Garden.md".into(), String::new()).unwrap();
        // A new kioku.yaml starts with its format's tag
        assert_eq!(star("Garden.md", true).unwrap(), ["Garden.md"]);
        assert_eq!(
            read(&dir, "kioku.yaml"),
            "format: 1\nfavorites:\n  - Garden\n"
        );
        assert_eq!(star("Books", true).unwrap(), ["Garden.md", "Books"]);
        assert_eq!(star("Garden.md", false).unwrap(), ["Books"]);
        assert_eq!(star("Books", false).unwrap(), Vec::<String>::new());
        assert_eq!(read(&dir, "kioku.yaml"), "format: 1\n");
        assert_eq!(origin_of(&root, "kioku.yaml"), Some(trust::Origin::You));

        // Written by hand, half done
        files::write(Path::new(&root), "kioku.yaml", "theme: [unclosed\n").unwrap();
        trust::trust_current(Path::new(&root), &["kioku.yaml".to_string()]).unwrap();
        let refused = star("Books", true).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert_eq!(read(&dir, "kioku.yaml"), "theme: [unclosed\n");
    }

    #[test]
    fn a_property_is_kept_empty_and_renamed_in_its_place() {
        let (dir, root) = workspace();
        let path = "Garden plan.md";
        write_text(
            root.clone(),
            path.into(),
            "---\nstatus: draft\nicon: 🍅\n---\nBody\n".into(),
        )
        .unwrap();
        let change = |changes: PropertyChanges, seen: Value| {
            let seen = seen.as_object().unwrap().clone();
            return set_properties(root.clone(), path.into(), changes, SeenValues(seen)).unwrap();
        };

        // A new property with no value yet, as "Add a property" makes it
        let empty = PropertyChanges {
            empty: vec!["Due".into()],
            ..Default::default()
        };
        change(empty, json!({ "Due": null }));
        assert_eq!(
            read(&dir, path),
            "---\nstatus: draft\nicon: 🍅\nDue:\n---\nBody\n"
        );

        // Renamed where it is, then given a value
        let rename = PropertyChanges {
            rename: vec![PropertyRename {
                from: "status".into(),
                to: "Stage".into(),
            }],
            ..Default::default()
        };
        change(rename, json!({ "status": "draft" }));
        change(
            props(&[("Due", json!("2026-12-02"))]),
            json!({ "Due": null }),
        );
        assert_eq!(
            read(&dir, path),
            "---\nStage: draft\nicon: 🍅\nDue: 2026-12-02\n---\nBody\n"
        );
    }

    #[test]
    fn a_relation_is_set_to_the_rows_a_view_shows_however_the_links_seen_are_written() {
        let (dir, root) = workspace();
        let relation =
            "---\nproperties:\n  - name: Project\n    type: relation\n    database: Projects\n";
        for (path, text) in [
            ("Projects/database.yaml", "properties: []\n"),
            ("Tasks/database.yaml", relation),
            ("Projects/Website.md", "Site\n"),
            ("Projects/Garden.md", "Beds\n"),
            (
                "Tasks/Paint.md",
                "---\nProject: \"[[Website]]\"\n---\nWalls\n",
            ),
        ] {
            write_text(root.clone(), path.into(), text.into()).unwrap();
        }
        let path = "Tasks/Paint.md";
        let row = |path: &str| json!({ "path": path, "title": path });
        let set = |value: Value, seen: Value| {
            let seen = Map::from_iter([("Project".to_string(), seen)]);
            let changes = props(&[("Project", value)]);
            return set_properties(root.clone(), path.into(), changes, SeenValues(seen));
        };
        let (site, garden) = (row("Projects/Website.md"), row("Projects/Garden.md"));

        // Seen as the row its short link names
        set(json!([garden, site]), json!([site])).unwrap();
        assert_eq!(
            read(&dir, path),
            "---\nProject:\n  - \"[[Projects/Garden]]\"\n  - \"[[Projects/Website]]\"\n---\nWalls\n"
        );
        // Other rows than were seen are there
        let refused = set(json!([site]), json!([site])).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::ChangedSinceRead);
        // A link that names no row shows none
        write_text(
            root.clone(),
            path.into(),
            "---\nProject: \"[[Shed]]\"\n---\nWalls\n".into(),
        )
        .unwrap();
        set(json!([site]), json!(null)).unwrap();
        assert_eq!(
            read(&dir, path),
            "---\nProject:\n  - \"[[Projects/Website]]\"\n---\nWalls\n"
        );
    }

    #[test]
    fn setting_properties_keeps_an_agents_write_since_of_other_lines() {
        let (dir, root) = workspace();
        let path = "Goals/Lift.md";
        let row = "---\n# from the template\nTerm: Short\nPillar: \"[[Health]]\"\n---\nNotes\n";
        write_text(root.clone(), path.into(), row.into()).unwrap();
        let by_agent = row
            .replace("[[Health]]", "[[Career]]")
            .replace("Notes", "Notes by the agent");
        agent_writes(dir.path(), "s1", path, &by_agent);

        // The person saw Term as Short, so only the Term line of the file as it is now changes
        let set = |changes: PropertyChanges, seen: Value| {
            let seen = seen.as_object().unwrap().clone();
            return set_properties(root.clone(), path.into(), changes, SeenValues(seen));
        };
        let text = set(
            props(&[("Term", json!("Long"))]),
            json!({ "Term": "Short" }),
        )
        .unwrap();
        assert_eq!(text, by_agent.replace("Term: Short", "Term: Long"));
        assert_eq!(read(&dir, path), text);

        // The agent changes Term again before the person's pick shows it: the pick is refused, unless it is the
        // agent's value
        agent_writes(dir.path(), "s1", path, &text.replace("Long", "Medium"));
        let refused = set(
            props(&[("Term", json!("Short"))]),
            json!({ "Term": "Long" }),
        )
        .unwrap_err();
        assert_eq!(refused.kind, ErrorKind::ChangedSinceRead);
        assert!(set(
            props(&[("Term", json!("Medium"))]),
            json!({ "Term": "Long" })
        )
        .is_ok());
        let remove = PropertyChanges {
            set: Map::new(),
            remove: vec!["Pillar".into()],
            ..Default::default()
        };
        let removed = set(remove, json!({ "Pillar": "[[Career]]" })).unwrap();
        assert_eq!(
            removed,
            "---\n# from the template\nTerm: Medium\n---\nNotes by the agent\n"
        );
    }

    #[test]
    fn setting_properties_refuses_what_it_cant_write() {
        let (dir, root) = workspace();
        let term = props(&[("Term", json!("Long"))]);
        let broken = "---\nTerm: Short\nAuthor: [Herbert\n---\n";
        write_text(root.clone(), "Goals/Broken.md".into(), broken.into()).unwrap();
        let refused = set_properties(
            root.clone(),
            "Goals/Broken.md".into(),
            term.clone(),
            SeenValues::default(),
        )
        .unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert!(
            refused
                .message
                .contains("frontmatter of Broken can't be read"),
            "{}",
            refused.message
        );
        assert_eq!(read(&dir, "Goals/Broken.md"), broken);

        let refused = set_properties(
            root,
            "Goals/database.yaml".into(),
            term,
            SeenValues::default(),
        );
        assert_eq!(refused.unwrap_err().kind, ErrorKind::Invalid);
    }

    #[test]
    fn a_page_not_written_yet_gets_its_properties_the_same_way() {
        let text = with_properties(
            "Body\n".into(),
            props(&[("Status", json!("Done")), ("Tags", json!(["a", "b"]))]),
        )
        .unwrap();
        assert_eq!(text, "---\nStatus: Done\nTags: [a, b]\n---\nBody\n");
    }

    #[test]
    fn a_date_is_written_as_the_format_writes_dates() {
        let (dir, root) = workspace();
        let set = |name: &str, value: Value| {
            let path = format!("{name}.md");
            write_text(root.clone(), path.clone(), "Body\n".into()).unwrap();
            let seen = Map::from_iter([("When".to_string(), Value::Null)]);
            let changes = props(&[("When", value)]);
            set_properties(root.clone(), path.clone(), changes, SeenValues(seen)).unwrap();
            return read(&dir, &path);
        };
        // One day, a range of one day, and a range with a time on one end
        assert_eq!(
            set("Day", json!({ "start": "2026-11-30", "end": null })),
            "---\nWhen: 2026-11-30\n---\nBody\n"
        );
        assert_eq!(
            set(
                "Same",
                json!({ "start": "2026-11-30", "end": "2026-11-30" })
            ),
            "---\nWhen: 2026-11-30\n---\nBody\n"
        );
        assert_eq!(
            set(
                "Range",
                json!({ "start": "2026-11-30T09:30", "end": "2026-12-02" })
            ),
            "---\nWhen: 2026-11-30T09:30/2026-12-02T00:00\n---\nBody\n"
        );
        // A change made before the window read the last one back, which it saw as it handed it over
        let path = "Range.md";
        let seen = Map::from_iter([(
            "When".to_string(),
            json!({ "start": "2026-11-30T09:30", "end": "2026-12-02" }),
        )]);
        let changes = props(&[("When", json!({ "start": "2026-12-01", "end": null }))]);
        set_properties(root.clone(), path.into(), changes, SeenValues(seen)).unwrap();
        assert_eq!(read(&dir, path), "---\nWhen: 2026-12-01\n---\nBody\n");
        // A range a file still writes `{ start, end }` is the range the window saw, and is written as one
        let path = "Old.md";
        let old = "---\nWhen: { start: 2026-11-02, end: 2026-11-08 }\n---\nBody\n";
        write_text(root.clone(), path.into(), old.into()).unwrap();
        let seen = Map::from_iter([(
            "When".to_string(),
            json!({ "start": "2026-11-02", "end": "2026-11-08" }),
        )]);
        let changes = props(&[(
            "When",
            json!({ "start": "2026-11-09", "end": "2026-11-15" }),
        )]);
        set_properties(root.clone(), path.into(), changes, SeenValues(seen)).unwrap();
        assert_eq!(
            read(&dir, path),
            "---\nWhen: 2026-11-09/2026-11-15\n---\nBody\n"
        );
        // A page not written yet the same way
        let text = with_properties(
            "Body\n".into(),
            props(&[(
                "When",
                json!({ "start": "2026-11-30", "end": "2026-11-30" }),
            )]),
        )
        .unwrap();
        assert_eq!(text, "---\nWhen: 2026-11-30\n---\nBody\n");
    }

    #[test]
    fn a_rename_leaves_links_in_code_as_written() {
        let (_dir, root) = workspace();
        let page = "See [[Health]], not `[[Health]]`.\n\n```md\n[[Health]]\n```\n";
        let only_code = "Write `[[Health]]` for a link.\n";
        write_text(root.clone(), "Notes.md".into(), page.into()).unwrap();
        write_text(root.clone(), "Help.md".into(), only_code.into()).unwrap();
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert_eq!(
            read("Notes.md"),
            "See [[Pillars/Body]], not `[[Health]]`.\n\n```md\n[[Health]]\n```\n"
        );
        assert_eq!(read("Help.md"), only_code);
    }

    #[test]
    fn a_title_with_mentions_and_links_names_its_file_by_its_words_and_links_find_it_by_them() {
        let (_dir, root) = workspace();
        let content = |json: &str| TitleInput::Content(json.to_string());
        // A date mention typed in the title, and a link to a page there
        let dated = create_page(root.clone(), "".into(), "".into(), "".into(), None, None)
            .unwrap()
            .answer
            .path;
        let dated = retitle_page(
            root.clone(),
            dated,
            content(r#"[{"type": "text", "text": "Notes for "}, {"type": "date", "start": "2026-12-03"}]"#), None,
        )
        .unwrap();
        let linked = create_page(root.clone(), "".into(), "".into(), "".into(), None, None)
            .unwrap()
            .answer
            .path;
        let linked = retitle_page(
            root.clone(),
            linked,
            content(r#"[{"type": "text", "text": "Review of "}, {"type": "wiki_link", "target": "Pillars/Health", "children": []}]"#), None,
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();

        // Each is named by its words, with the day as written and the link as its page's title
        assert_eq!(dated.path, "notes-for-2026-12-03.md");
        assert!(read(&dated.path).starts_with("---\ntitle: Notes for @2026-12-03\n---\n"));
        assert_eq!(linked.path, "review-of-health.md");
        assert!(read(&linked.path).starts_with("---\ntitle: Review of [[Pillars/Health]]\n---\n"));

        // Links by title name them by those words
        let found = resolve_links(
            root.clone(),
            "Journal.md".into(),
            vec!["Notes for 2026-12-03".into(), "Review of Health".into()],
        )
        .unwrap();
        assert_eq!(
            found,
            [
                LinkTarget::Page {
                    path: dated.path.clone()
                },
                LinkTarget::Page {
                    path: linked.path.clone()
                }
            ]
        );

        // The window shows the date in words for the day, and has each title as written, for where it is edited and for
        // Undo
        let titles = index::read(
            &crate::environment::workspace::root(&root).unwrap(),
            index::Scope::All,
            |conn| {
                shown::page_titles(
                    conn,
                    &crate::environment::workspace::root(&root).unwrap(),
                    chrono::NaiveDate::from_ymd_opt(2026, 12, 3).unwrap(),
                )
            },
        )
        .unwrap();
        assert_eq!(titles.shown[&dated.path], "Notes for Today");
        assert_eq!(titles.shown[&linked.path], "Review of Health");
        assert_eq!(titles.written[&dated.path].title, "Notes for @2026-12-03");
        assert_eq!(
            titles.written[&dated.path].parts,
            serde_json::to_string(&title::parts("Notes for @2026-12-03")).unwrap()
        );
        assert!(!titles.written.contains_key("Journal.md"));

        // A day written as text stays text, and the link in a title follows its page when it is renamed
        let plain = create_page(root.clone(), "".into(), "".into(), "".into(), None, None)
            .unwrap()
            .answer
            .path;
        let plain = retitle_page(root.clone(), plain, "Plan for 2026-12-04".into(), None).unwrap();
        assert!(read(&plain.path).starts_with("---\ntitle: Plan for 2026-12-04\n---\n"));
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        assert!(read(&linked.path).starts_with("---\ntitle: Review of [[Pillars/Body]]\n---\n"));
    }

    #[test]
    fn a_databases_title_holds_mentions_and_links_as_a_pages_does() {
        let (_dir, root) = workspace();
        let at = crate::environment::workspace::root(&root).unwrap();
        let make = |title: &str| {
            let made = create_database(root.clone(), "".into(), title.into(), None);
            return made.unwrap().answer.path;
        };
        let content = r#"[{"type": "text", "text": "Log of "}, {"type": "wiki_link", "target": "Pillars/Health", "children": []},
            {"type": "text", "text": " for "}, {"type": "date", "start": "2026-12-03"}]"#;
        let title = TitleInput::Content(content.to_string());
        let log = retitle_page(root.clone(), make(""), title, None)
            .unwrap()
            .answer
            .path;
        let file = |folder: &str| {
            read_text(root.clone(), kioku_format::names::database_file(folder)).unwrap()
        };

        // Named and linked by its words, and shown with the day in words
        assert_eq!(log, "log-of-health-for-2026-12-03");
        let written = "Log of [[Pillars/Health]] for @2026-12-03";
        assert!(file(&log).starts_with(&format!("title: {written}\n")));
        let named = resolve_links(
            root.clone(),
            "Journal.md".into(),
            vec!["Log of Health for 2026-12-03".into()],
        );
        assert_eq!(named.unwrap(), [LinkTarget::Page { path: log.clone() }]);
        let titles = index::read(&at, index::Scope::All, |conn| {
            let today = chrono::NaiveDate::from_ymd_opt(2026, 12, 3).unwrap();
            shown::page_titles(conn, &at, today)
        })
        .unwrap();
        assert_eq!(titles.shown[&log], "Log of Health for Today");
        assert_eq!(titles.written[&log].title, written);

        // A link in it counts and follows its page
        let health = backlinks(root.clone(), "Pillars/Health.md".into()).unwrap();
        assert!(health.iter().any(|b| b.path == log && b.property.is_none()));
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        assert!(file(&log).starts_with("title: Log of [[Pillars/Body]] for @2026-12-03\n"));

        // Text typed where no mention shows stays text
        let text = make("Plan @2026-12-04");
        assert_eq!(text, "plan-2026-12-04");
        assert!(file(&text).starts_with("title: Plan \\@2026-12-04\n"));
    }

    #[test]
    fn a_link_in_a_texts_words_counts_as_a_link_and_follows_its_page() {
        let (_dir, root) = workspace();
        let text = "---\nNote: See [[Pillars/Health]] or \\[[Health]]\nMail: a@b.c\n---\n";
        write_text(root.clone(), "Call.md".into(), text.into()).unwrap();
        let listed = index::read(
            &crate::environment::workspace::root(&root).unwrap(),
            index::Scope::All,
            |conn| index::links_in(conn, "Call.md"),
        )
        .unwrap();
        assert_eq!(listed, [(Some("Note".into()), "Pillars/Health".into())]);

        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        assert_eq!(
            read_text(root.clone(), "Call.md".into()).unwrap(),
            "---\nNote: See [[Pillars/Body]] or \\[[Health]]\nMail: a@b.c\n---\n"
        );
    }

    #[test]
    fn a_title_two_pages_share_keeps_links_by_title_outside_relations() {
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "Archive/Health.md".into(),
            "Old notes\n".into(),
        )
        .unwrap();
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        // A relation's link names a row of its database, so it follows the row
        assert!(read("Goals/Squat.md").starts_with("---\nPillar: \"[[Pillars/Body]]\""));
        // A link two pages fit names neither, so it stays as written
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Pillars/Body|my health]] and [[Health]].\n"
        );
    }

    #[test]
    fn renaming_keeps_outside_changes_credited() {
        let (dir, root) = workspace();
        let agent = "Felt good, see [[Pillars/Health|my health]] and [[Health]]. Agent was here.\n";
        std::fs::write(dir.path().join("Journal.md"), agent).unwrap();
        std::fs::write(dir.path().join("Goals/Run.md"), "---\nTerm: Agent\n---\n").unwrap();

        let moved = rename_path(root.clone(), "Goals/Run.md".into(), "Goals/Jog.md".into());
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();

        // The page changed outside Kioku moves with its change, and a page whose links the rename rewrote keeps its
        // own, still credited to Outside Kioku
        moved.unwrap();
        assert_eq!(
            read_text(root.clone(), "Goals/Jog.md".into()).unwrap(),
            "---\nTerm: Agent\n---\n"
        );
        assert_eq!(
            read_text(root.clone(), "Journal.md".into()).unwrap(),
            "Felt good, see [[Pillars/Body|my health]] and [[Pillars/Body]]. Agent was here.\n"
        );
        assert_eq!(credits_of(&root, "Journal.md"), outside_only());
        assert_eq!(credits_of(&root, "Goals/Jog.md"), outside_only());
        assert_eq!(credits_of(&root, "Goals/Squat.md"), Some(Vec::new()));
    }

    #[test]
    fn renaming_a_database_folder_rewrites_what_names_it() {
        let (_dir, root) = workspace();
        let dashboard =
            "# Home\n\n```kioku.view@1\ndatabase: Pillars # all of them\nview: All\n```\n";
        write_text(root.clone(), "Home.md".into(), dashboard.into()).unwrap();

        rename_path(root.clone(), "Pillars".into(), "Life/Areas".into()).unwrap();

        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        // A database is named by its folder's path
        assert!(read("Goals/database.yaml").contains("    database: Life/Areas\n"));
        assert_eq!(
            read("Home.md"),
            "# Home\n\n```kioku.view@1\ndatabase: Life/Areas # all of them\nview: All\n```\n"
        );
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Life/Areas/Health|my health]] and [[Health]].\n"
        );
        // A link by title still names the moved page, so it stays as written
        assert!(read("Goals/Squat.md").contains("Pillar: \"[[Health]]\""));
        let outside: Vec<String> = changes(root.clone())
            .unwrap()
            .into_iter()
            .filter(|c| c.agents.iter().any(|a| a.outside))
            .map(|c| c.change.path)
            .collect();
        assert!(outside.is_empty(), "{outside:?}");
    }

    #[test]
    fn writes_to_a_page_changed_outside_merge_with_that_change_and_keep_its_credit() {
        let (dir, root) = workspace();
        std::fs::write(dir.path().join("Goals/Run.md"), "---\nTerm: Agent\n---\n").unwrap();

        let link = link_row(
            root.clone(),
            LinkRow {
                database: "Goals".into(),
                path: "Goals/Run.md".into(),
                property: "Pillar".into(),
                target: "Pillars/Health.md".into(),
                linked: true,
            },
        );

        link.unwrap();
        let typed = "---\nTerm: Agent\nPillar:\n  - \"[[Pillars/Health]]\"\n---\nmine\n";
        write_text(root.clone(), "Goals/Run.md".into(), typed.into()).unwrap();

        assert_eq!(
            read_text(root.clone(), "Goals/Run.md".into()).unwrap(),
            typed
        );
        assert_eq!(credits_of(&root, "Goals/Run.md"), outside_only());
    }

    #[test]
    fn saving_a_page_merges_with_an_agents_write_since_it_was_read() {
        let (dir, root) = workspace();
        write_text(
            root.clone(),
            "Plan.md".into(),
            "One\n\nTwo\n\nThree\n".into(),
        )
        .unwrap();
        let agent = agent_edits::Agent {
            name: "Claude Code".to_string(),
            session: "s1".to_string(),
        };
        let base = agent_edits::disk_blob(dir.path(), "Plan.md").unwrap();
        let edit = |text: &str| Edit::Text {
            base: base.clone(),
            text: text.to_string(),
        };
        agent_write(
            dir.path(),
            &agent,
            "Plan.md",
            edit("One\n\nTwo\n\nThree by agent\n"),
            "Why",
            None,
        )
        .unwrap();

        // Typed from the text before the agent's write
        let typed = "One typed\n\nTwo\n\nThree\n";
        let before = Some("One\n\nTwo\n\nThree\n".to_string());
        assert_eq!(
            save_page(root.clone(), "Plan.md".into(), typed.into(), before.clone()),
            Ok(Wrote::Merged)
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("Plan.md")).unwrap(),
            "One typed\n\nTwo\n\nThree by agent\n"
        );
        // Where both change the same lines, the typing wins, and the answer says so
        let typed = "One typed\n\nTwo\n\nThree typed\n";
        let before = Some("One typed\n\nTwo\n\nThree\n".to_string());
        assert_eq!(
            save_page(root, "Plan.md".into(), typed.into(), before),
            Ok(Wrote::Replaced)
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("Plan.md")).unwrap(),
            typed
        );
    }

    #[test]
    fn adds_files_next_to_a_page_under_a_free_name_and_answers_how_it_links_them() {
        let (dir, root) = workspace();
        let add = |page: &str, name: &str, bytes: &[u8], form: media::LinkForm| {
            add_file(root.clone(), page.into(), name.into(), bytes.to_vec(), form)
        };
        let first = add("Trip.md", "pho/to.PNG", b"a", media::LinkForm::Value).unwrap();
        assert_eq!(
            (first.path.as_str(), first.link.as_str()),
            ("Trip/pho-to.png", "Trip/pho-to.png")
        );
        let second = add("Trip.md", "pho to.png", b"b", media::LinkForm::Markdown).unwrap();
        assert_eq!(second.path, "Trip/pho-to-2.png");
        assert_eq!(
            std::fs::read(dir.path().join("Trip/pho-to-2.png")).unwrap(),
            b"b"
        );
        // The app wrote it, so it is the person's change, not one to review
        assert_eq!(
            origin_of(&root, "Trip/pho-to.png"),
            Some(trust::Origin::You)
        );
        // Any file a file block uploads, its link escaped for Markdown, and a database's in its own folder
        let report = add(
            "Trip.md",
            "Café report.pdf",
            b"x",
            media::LinkForm::Markdown,
        )
        .unwrap();
        assert_eq!(report.path, "Trip/café-report.pdf");
        assert_eq!(report.link, "Trip/caf%C3%A9-report.pdf");
        let cover = add(
            "Books/database.yaml",
            "cover 1.png",
            b"x",
            media::LinkForm::Value,
        )
        .unwrap();
        assert_eq!(
            (cover.path.as_str(), cover.link.as_str()),
            ("Books/cover-1.png", "cover-1.png")
        );
        // But never a page or settings, which would be read as one
        assert!(add("", "notes.md", b"x", media::LinkForm::Value).is_err());
        assert!(add("Trip.md", "database.yaml", b"x", media::LinkForm::Value).is_err());
        assert!(add("../out.md", "a.png", b"x", media::LinkForm::Value).is_err());
    }

    #[test]
    fn typing_merges_with_an_agents_write_on_a_git_older_than_2_43() {
        let (dir, root) = saved_plan();
        let read_by_app = read(&dir, "Plan.md");
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            "One\n\nTwo\n\nThree\n\nFour by agent\n",
        );
        // Such a git doesn't know `merge-file --object-id`
        let _merge = crate::environment::git::faults::fail(&["merge-file", "-p", "--object-id"]);
        let _keeping =
            crate::environment::git::faults::fail(&["merge-file", "-p", "--theirs", "--object-id"]);

        let wrote = save_page(
            root.clone(),
            "Plan.md".into(),
            "One set\n\nTwo\n\nThree\n\nFour\n".into(),
            Some(read_by_app.clone()),
        );
        assert_eq!(wrote, Ok(Wrote::Merged));
        assert_eq!(
            read(&dir, "Plan.md"),
            "One set\n\nTwo\n\nThree\n\nFour by agent\n"
        );

        // The same lines: the typing takes them
        let wrote = save_page(
            root.clone(),
            "Plan.md".into(),
            "One set\n\nTwo\n\nThree\n\nFour by app\n".into(),
            Some(read_by_app),
        );
        assert_eq!(wrote, Ok(Wrote::Replaced));
        assert_eq!(
            read(&dir, "Plan.md"),
            "One set\n\nTwo\n\nThree\n\nFour by app\n"
        );
    }

    #[test]
    fn a_write_from_an_older_read_merges_with_an_agents_write_or_is_refused() {
        let (dir, root) = saved_plan();
        // The app reads the file, then an agent's write lands before the app writes
        let read_by_app = read(&dir, "Plan.md");
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            "One\n\nTwo\n\nThree\n\nFour by agent\n",
        );

        let wrote = super::write_text(
            root.clone(),
            "Plan.md".into(),
            "One set\n\nTwo\n\nThree\n\nFour\n".into(),
            Some(read_by_app.clone()),
        );
        assert_eq!(wrote, Ok(Wrote::Merged));
        assert_eq!(
            read(&dir, "Plan.md"),
            "One set\n\nTwo\n\nThree\n\nFour by agent\n"
        );

        // The same lines: refused, and the agent's write stays
        let stale = "One set\n\nTwo\n\nThree\n\nFour\n".to_string();
        let wrote = super::write_text(
            root.clone(),
            "Plan.md".into(),
            "One set\n\nTwo\n\nThree\n\nFour by app\n".into(),
            Some(stale),
        );
        assert_eq!(wrote.unwrap_err().kind, ErrorKind::ChangedSinceRead);
        assert_eq!(
            read(&dir, "Plan.md"),
            "One set\n\nTwo\n\nThree\n\nFour by agent\n"
        );

        // A file the app means to create that is there meanwhile, and one deleted since it was read
        let create = super::write_text(root.clone(), "Plan.md".into(), "New\n".into(), None);
        assert_eq!(create.unwrap_err().kind, ErrorKind::CreatedMeanwhile);
        std::fs::remove_file(dir.path().join("Journal.md")).unwrap();
        trust::trust_current(dir.path(), &["Journal.md".to_string()]).unwrap();
        let edit = super::write_text(root, "Journal.md".into(), "x\n".into(), Some("y\n".into()));
        assert_eq!(edit.unwrap_err().kind, ErrorKind::DeletedSinceRead);
    }

    fn linked_from(root: &str, path: &str) -> Vec<(String, Option<String>)> {
        return backlinks(root.to_string(), path.into())
            .unwrap()
            .into_iter()
            .map(|b| (b.path, b.property))
            .collect();
    }

    #[test]
    fn backlinks_list_each_linking_page_once_with_its_property() {
        let (_dir, root) = workspace();
        let write = |path: &str, text: &str| {
            write_text(root.clone(), path.into(), text.into()).unwrap();
        };
        write("Plan.md", "Plain page\n");
        write(
            "Ideas.md",
            "---\nRelated: \"[[Plan]]\"\n---\nSee [[Plan]] and [[plan#Goals]].\n",
        );
        write("Diary.md", "Thinking about [[Plan]].\n");

        let mut found = linked_from(&root, "Plan.md");
        found.sort();
        assert_eq!(
            found,
            [
                ("Diary.md".to_string(), None),
                ("Ideas.md".to_string(), Some("Related".to_string()))
            ]
        );
    }

    #[test]
    fn backlinks_of_a_row_leave_out_pages_its_reverse_relation_shows() {
        let (_dir, root) = workspace();
        // Squat links Health through Pillar, which Health's Goals shows, and in its text too
        assert_eq!(
            linked_from(&root, "Pillars/Health.md"),
            [("Journal.md".to_string(), None)]
        );
    }

    #[test]
    fn a_link_to_a_database_names_its_folder_where_no_page_fits() {
        let (_dir, root) = workspace();
        let resolve = |links: &[&str]| {
            let links = links.iter().map(|link| link.to_string()).collect();
            return resolve_links(root.clone(), "Journal.md".into(), links).unwrap();
        };
        let page = |path: &str| LinkTarget::Page { path: path.into() };

        // A full-page database's link line names it by path, and a link by its folder name names it too
        assert_eq!(
            resolve(&["Pillars", "Goals|my goals", "Nowhere#Plans"]),
            [
                page("Pillars"),
                page("Goals"),
                LinkTarget::Missing {
                    target: "Nowhere".into()
                }
            ]
        );
        // A relation's value names its page the same way
        assert_eq!(
            resolve(&["[[Pillars]]", "[[Nowhere|somewhere]]"]),
            [
                page("Pillars"),
                LinkTarget::Missing {
                    target: "Nowhere".into()
                }
            ]
        );
        // A page of the name, such as the page that introduces the database, comes first
        write_text(root.clone(), "Goals.md".into(), "What I aim for\n".into()).unwrap();
        assert_eq!(resolve(&["Goals"]), [page("Goals.md")]);
    }

    #[test]
    fn backlinks_count_only_links_that_name_the_page() {
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "Other/Health.md".into(),
            "Same title\n".into(),
        )
        .unwrap();
        write_text(
            root.clone(),
            "Note.md".into(),
            "See [[Other/Health]].\n".into(),
        )
        .unwrap();

        // Journal's `[[Health]]` fits both pages now, and its `[[Pillars/Health]]` names the first
        assert_eq!(
            linked_from(&root, "Pillars/Health.md"),
            [("Journal.md".to_string(), None)]
        );
        assert_eq!(
            linked_from(&root, "Other/Health.md"),
            [("Note.md".to_string(), None)]
        );
    }

    #[test]
    fn a_page_reads_in_one_call_as_its_text_its_split_and_its_parsed_body() {
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "Note.md".into(),
            "---\nStatus: Done\n---\nBody text\n".into(),
        )
        .unwrap();
        let read = read_page(root.clone(), "Note.md".into()).unwrap();
        assert_eq!(
            read.text,
            read_text(root.clone(), "Note.md".into()).unwrap()
        );
        assert_eq!(read.file, read_page_file(read.text.clone()).unwrap());
        assert_eq!(
            read.body,
            serde_json::to_string(&kioku_markdown::parse("Body text\n")).unwrap()
        );
        assert_eq!(
            read_page(root, "Missing.md".into()).unwrap_err().kind,
            ErrorKind::NotFound
        );
    }

    #[test]
    fn a_page_file_keeps_its_frontmatter_as_written_and_reads_a_broken_one_as_unreadable() {
        let page = page_file("\u{feff}---\r\nStatus: Done # by hand\r\n---\r\nBody\n");
        assert_eq!(
            page.frontmatter.as_deref(),
            Some("\u{feff}---\r\nStatus: Done # by hand\r\n---\r\n")
        );
        assert_eq!(page.properties["Status"], Value::from("Done"));
        assert_eq!(page.body, "Body\n");

        let broken = page_file("---\n- a list\n---\nBody\n");
        assert!(broken.is_unreadable && broken.properties.is_empty());
        assert_eq!(broken.body, "Body\n");

        let plain = page_file("No frontmatter\n");
        assert_eq!(
            (plain.frontmatter, plain.body.as_str()),
            (None, "No frontmatter\n")
        );
    }

    #[test]
    fn a_page_files_leading_heading_is_its_title_only_without_title() {
        // Another tool's README takes its title from the heading, which the page then doesn't show as a block
        assert!(page_file("# Project\n\nInstall it.\n").is_heading_title);
        assert!(page_file("---\nStatus: Done\n---\n# Project\n").is_heading_title);
        // A page with `title:`, every page Kioku writes, shows its leading heading as the block it is
        assert!(!page_file("---\ntitle: Notes\n---\n# Soil\n\nBeds.\n").is_heading_title);
        assert!(!page_file("---\ntitle: \"\"\n---\n# Soil\n").is_heading_title);
        assert!(!page_file("---\ntitle: Notes\n---\nBeds.\n").is_heading_title);
        assert!(!page_file("Intro\n\n# Later\n").is_heading_title);
    }

    #[test]
    fn a_page_file_reads_its_icon_as_an_emoji_or_a_file() {
        let emoji = page_file("---\nicon: 🌱\n---\n").icon.unwrap();
        assert!(!emoji.is_file);
        let file = page_file("---\nicon: Garden/logo.png\n---\n").icon.unwrap();
        assert_eq!(
            (file.value.as_str(), file.is_file),
            ("Garden/logo.png", true)
        );
        assert_eq!(page_file("---\nicon: 3\n---\n").icon, None);
    }

    #[test]
    fn a_page_file_reads_the_properties_that_hold_only_page_links() {
        let page = page_file(
            "---\nPillar: '[[Pillars/Health#Goals|the body]]'\nGoals: ['[[Run]]', '[[Sleep]]']\nTags: ['[[Run]]', garden]\nNote: see [[Run]]\n---\n",
        );
        let names = |property: &str| -> Vec<(String, String)> {
            return page.links[property]
                .iter()
                .map(|link| (link.text.clone(), link.name.clone()))
                .collect();
        };
        assert_eq!(
            names("Pillar"),
            [(
                "[[Pillars/Health#Goals|the body]]".to_string(),
                "Health".to_string()
            )]
        );
        assert_eq!(
            names("Goals"),
            [
                ("[[Run]]".to_string(), "Run".to_string()),
                ("[[Sleep]]".to_string(), "Sleep".to_string())
            ]
        );
        assert!(!page.links.contains_key("Tags") && !page.links.contains_key("Note"));
    }

    // Placed among its siblings, a page moves nothing, so the answer places it, as the whole list would
    #[test]
    fn a_place_within_the_folder_answers_where_the_page_goes() {
        let (_dir, root) = crate::modules::testing::workspace();
        for (path, text) in [
            ("garden-plan.md", "---\ntitle: Garden plan\n---\n"),
            ("notes.md", "---\ntitle: Notes\n---\n"),
            ("trips.md", "---\ntitle: Trips\n---\n"),
        ] {
            write_text(root.clone(), path.into(), text.into()).unwrap();
        }
        let whole = |root: &str| -> Vec<String> {
            return listing::entries(Path::new(root))
                .unwrap()
                .into_iter()
                .filter(|e| !e.path.contains('/'))
                .map(|e| e.path)
                .collect();
        };
        let before = whole(&root);
        let others: Vec<String> = before
            .iter()
            .filter(|p| p.as_str() != "notes.md" && !p.ends_with(".yaml"))
            .map(|p| p.trim_end_matches(".md").to_string())
            .collect();

        let placed = place_path(
            root.clone(),
            "notes.md".into(),
            "".into(),
            others.clone(),
            Some(others.len() as u32),
        )
        .unwrap();

        // As the whole list places it, after an entry the answer lists too, such as the `kioku.yaml` the place made,
        // which a window that never listed it couldn't place it after
        let after = whole(&root);
        let at = after.iter().position(|p| p == "notes.md").unwrap();
        let before_it = at.checked_sub(1).map(|i| after[i].clone());
        let answered: Vec<(&str, Option<&str>)> = placed
            .tree
            .entries
            .iter()
            .map(|e| (e.entry.path.as_str(), e.after.as_deref()))
            .collect();
        assert!(!before.contains(&"kioku.yaml".to_string()));
        assert_eq!(before_it.as_deref(), Some("kioku.yaml"));
        assert_eq!(
            answered,
            [
                ("kioku.yaml", Some("trips.md")),
                ("notes.md", Some("kioku.yaml"))
            ]
        );
    }
}
