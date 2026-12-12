//! The ops that move a page to another path or place: `Rename`, `Retitle`, `Move`, `Place` with the sidebar's
//! order, and `Duplicate`

use super::properties::frontmatter_refused;
use super::remove::restore;
use super::write::{check_format, plan_write, write};
use super::{
    found, record, refused, resolve, then, Author, Base, Discarded, Done, Failed, Merge, Moved,
    Relocated, Reverted, Step, Touched,
};
use crate::common::timing::lap;
use crate::common::{ErrorKind, KiokuError};
use crate::environment::git;
use crate::environment::log;
use crate::modules::changes::agent_edits;
use crate::modules::changes::discarded;
use crate::modules::changes::renames;
use crate::modules::database::definition;
use crate::modules::database::schema::Schemas;
use crate::modules::files;
use crate::modules::files::names::{self as disk_names, free_path, is_database};
use crate::modules::index;
use crate::modules::pages::links;
use crate::modules::pages::resolve::IndexPages;
use crate::modules::pages::settings;
use crate::modules::pages::{order, rename, shown};
use kioku_format::frontmatter::{self, Refusal};
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::links::{resolve as resolve_link, Resolved};
use kioku_format::names::{
    self, database_file, database_of, fold, is_page, parent, stem_of, strip_md, NameStyle,
};
use kioku_format::title::{self, Days};
use kioku_format::{versions, yaml};
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::path::Path;

/// A rename or move as one change, with a new title when `title` says one: `rename::plan` works out every move and
/// new text and refuses before anything changed, then the checks here, then `rename::carry_out`. So a refusal leaves
/// every file as it was.
pub(super) fn rename(
    root: &Path,
    author: &Author,
    from: String,
    to: String,
    title: Option<(String, bool)>,
) -> Result<Step, KiokuError> {
    let Some(plan) = prepare(root, author, &from, &to, title.as_ref())? else {
        return Ok(Step {
            done: Done::Moved(unmoved(to)),
            touched: Vec::new(),
        });
    };
    let mut touched = Vec::new();
    for (path, _) in &plan.files {
        let found = found(root, author, path)?;
        touched.push(Touched {
            path: path.clone(),
            found,
            record: true,
            kept: None,
            written: None,
        });
    }
    // A moved file is new at its path either way, so only files rewritten in place are touched as such
    let mut rewritten = Vec::new();
    for rewrite in plan.rewrites.iter().filter(|r| r.path == r.from) {
        let found = match author {
            Author::Agent { .. } => Some(git::store_bytes(root, rewrite.before.as_bytes())?),
            Author::You => None,
        };
        rewritten.push(rewrite.path.clone());
        touched.push(Touched {
            path: rewrite.path.clone(),
            found,
            record: true,
            kept: None,
            written: Some(rewrite.text.clone().into_bytes()),
        });
    }
    // When each moved page was made goes with it, so a database lists it where it was: read while the old paths are
    // there, and given to the new ones once the move is made. It is the index's, a cache, so a failure moves the page
    // all the same.
    let pages: Vec<(String, String)> = plan
        .files
        .iter()
        .filter(|(from, _)| is_page(from))
        .cloned()
        .collect();
    let made = index::created::before_move(root, &pages).unwrap_or_else(|e| {
        log::note(format_args!(
            "Couldn't read when the moved pages were made: {e}"
        ));
        return Vec::new();
    });
    let carrying = lap("move: carry out");
    rename::carry_out(root, &plan)?;
    drop(carrying);
    if let Err(e) = index::created::carry(root, &made) {
        log::note(format_args!(
            "Couldn't carry when the moved pages were made: {e}"
        ));
    }
    // So the version holding it names the move, which a small row's likeness can't tell
    renames::record_locked(root, &plan.moves)?;
    // Credits go with their files, so an agent's change or one made outside Kioku stays credited where the file went.
    // An agent's own move then credits on from the file as it was found.
    let followed = agent_edits::follow_moves_locked(root, &plan.files)?;
    let found_at = |from: &str| -> Option<String> {
        return touched
            .iter()
            .find(|t| t.path == from)
            .and_then(|t| t.found.clone());
    };
    let arrived: Vec<Touched> = plan
        .files
        .iter()
        .map(|(from, path)| Touched {
            path: path.clone(),
            found: followed.contains(path).then(|| found_at(from)).flatten(),
            record: true,
            kept: None,
            written: None,
        })
        .collect();
    touched.extend(arrived);
    let mut seen = HashSet::new();
    touched.retain(|t| seen.insert(t.path.clone()));
    let moves = plan
        .moves
        .into_iter()
        .map(|(from, to)| Moved { from, to })
        .collect();
    return Ok(Step {
        done: Done::Moved(Relocated {
            path: to,
            moves,
            rewritten,
        }),
        touched,
    });
}

/// A rename's checks and plan, before anything changes, `None` for a rename that changes nothing. Outside changes of
/// the files it moves or rewrites are credited first, so the rename never makes them the author's.
fn prepare(
    root: &Path,
    author: &Author,
    from: &str,
    to: &str,
    title: Option<&(String, bool)>,
) -> Result<Option<rename::Plan>, KiokuError> {
    let (from, to) = (from.to_string(), to.to_string());
    let source = resolve(root, &from)?;
    let target = resolve(root, &to)?;
    if from == to && title.is_none() {
        return Ok(None);
    }
    if !source.exists() {
        return Err(refused(author, ErrorKind::NotFound, &from));
    }
    if from != to && target.exists() && !rename::is_case_change(&from, &to) {
        let message = match author {
            Author::You => format!(
                "There's already a page or folder called {} there. Choose another name.",
                stem_of(&to)
            ),
            Author::Agent { .. } => format!("{to} already exists. Choose another path."),
        };
        return Err(KiokuError::new(ErrorKind::CreatedMeanwhile, message));
    }
    let own = strip_md(&from);
    if to.starts_with(&format!("{own}/")) {
        return Err(into_itself(&from));
    }
    // A page without `.md` drops out of every list, and its folder of subpages wouldn't follow it
    if is_page(&from) && source.is_file() && !is_page(&to) {
        return Err(KiokuError::invalid(match author {
            Author::You => format!("{} stays a page, so its name ends in .md", stem_of(&from)),
            Author::Agent { .. } => format!("{from} is a page, so {to} must end in .md too"),
        }));
    }
    let title = title.as_ref().map(|(text, is_written)| rename::NewTitle {
        text,
        is_written: *is_written,
    });
    let planning = lap("move: plan");
    let plan = rename::plan(root, &from, &to, title)?;
    drop(planning);
    for rewrite in &plan.rewrites {
        check_format(&rewrite.path, &rewrite.text)?;
    }
    let touched: Vec<String> = plan
        .files
        .iter()
        .map(|(from, _)| from.clone())
        .chain(plan.rewrites.iter().map(|r| r.from.clone()))
        .collect();
    let _crediting = lap("move: credit outside changes");
    agent_edits::credit_outside_at(root, &touched)?;
    return Ok(Some(plan));
}

/// `Revert::Rename`: the page at `path`, found as `found`, which was at `from` in the last version, renamed back. The
/// rename points the links the first one changed back at it, by their
/// full path where they would name another page, so its text then goes back to its last version, and so does each
/// file the rename rewrote whose links, read as what they name (`links::as_named`), are all that differs from its
/// last version, so they read as they did. What the page was, with its records, is kept for `Op::Undiscard` at `from`.
pub(super) fn unrename(
    root: &Path,
    path: String,
    from: String,
    found: Option<String>,
) -> Result<Step, Failed> {
    // What the page was, with who made its change, taken before the rename carries its records along
    agent_edits::credit_outside_at(root, std::slice::from_ref(&path))?;
    let copy = discarded::Copy::of(root, &path, &from, found.clone())?;
    let moved = rename(root, &Author::You, path.clone(), from.clone(), None)?;
    let Done::Moved(relocated) = moved.done else {
        return Err(KiokuError::from("The rename wasn't discarded").into());
    };
    let mut touched = moved.touched;
    let reverted = put_back(root, &from, &relocated, &mut touched).and_then(|()| {
        discarded::keep(root, copy)?;
        agent_edits::forget_locked(root, &path)?;
        return agent_edits::forget_locked(root, &from);
    });
    if let Err(error) = reverted {
        return Err(Failed {
            error: KiokuError::from(error),
            touched,
        });
    }
    let content = std::fs::read(root.join(&from)).ok();
    let id = content.as_deref().map(files::blob_id);
    let text = content.and_then(|bytes| String::from_utf8(bytes).ok());
    return Ok(Step {
        done: Done::Reverted(vec![Reverted {
            path: from,
            discarded: Discarded::Done {
                text,
                id,
                kept: found,
            },
            relocated: Some(relocated),
        }]),
        touched,
    });
}

/// After a rename back to `from`: the page's text back to its last version, and each page the rename rewrote whose
/// links are then all that differs from its last version. Each file written is added to `touched`.
fn put_back(
    root: &Path,
    from: &str,
    relocated: &Relocated,
    touched: &mut Vec<Touched>,
) -> Result<(), String> {
    // The page first, so its links are read with its title as it was
    put_last_version(root, from, touched)?;
    let others: Vec<&str> = relocated
        .rewritten
        .iter()
        .map(String::as_str)
        .filter(|p| *p != from && is_page(p))
        .collect();
    if others.is_empty() {
        return Ok(());
    }
    for file in same_links(root, &others)? {
        put_last_version(root, &file, touched)?;
    }
    return Ok(());
}

/// Writes the last version of `path` over it when it differs, adding it to `touched`
fn put_last_version(root: &Path, path: &str, touched: &mut Vec<Touched>) -> Result<(), String> {
    let Some(last) = git::read_blob_bytes(root, &format!("HEAD:{path}"))? else {
        return Ok(());
    };
    if std::fs::read(root.join(path)).ok().as_deref() == Some(last.as_slice()) {
        return Ok(());
    }
    files::write_bytes(root, path, &last)?;
    let wrote = Touched {
        path: path.to_string(),
        found: None,
        record: true,
        kept: None,
        written: Some(last),
    };
    *touched = then(std::mem::take(touched), vec![wrote]);
    return Ok(());
}

/// Of `paths`, pages whose links, read as what they name, are all that differs from their last version
fn same_links(root: &Path, paths: &[&str]) -> Result<Vec<String>, String> {
    let schemas = Schemas::load(root)?;
    return index::with_rescanned_index(root, |conn| {
        let pages = IndexPages::new(conn, &schemas);
        let mut same = Vec::new();
        for path in paths {
            let (Ok(now), Some(last)) = (
                files::read(root, path),
                git::read_blob(root, &format!("HEAD:{path}"))?,
            ) else {
                continue;
            };
            let named = |target: &str| match resolve_link(&pages, path, target) {
                Resolved::Page(page) | Resolved::Database(page) => page,
                Resolved::Ambiguous(pages) => pages.join("|"),
                _ => format!("?{}", fold(target)),
            };
            if now != last
                && links::as_named(&now, path, named) == links::as_named(&last, path, named)
            {
                same.push(path.to_string());
            }
        }
        return pages.checked(same);
    });
}

/// `Op::Move`: into `folder` under the page's own name, with `-2` added when that is taken there
pub(super) fn move_into(
    root: &Path,
    author: &Author,
    from: String,
    folder: String,
) -> Result<Step, KiokuError> {
    let folder = folder.trim_matches('/').to_string();
    // `""` is the top level, which `resolve` refuses as no file's path
    if !folder.is_empty() {
        resolve(root, &folder)?;
    }
    let own = strip_md(&from);
    if folder == own || folder.starts_with(&format!("{own}/")) {
        return Err(into_itself(&from));
    }
    if parent(&from) == folder {
        return Ok(Step {
            done: Done::Moved(unmoved(from)),
            touched: Vec::new(),
        });
    }
    let is_dir = root.join(&from).is_dir();
    let to = free_path(root, &folder, names::name_of(&from), is_dir);
    return rename(root, author, from, to, None);
}

/// `Op::Place`. The folder's order is checked before anything moves, so a list that can't be written leaves the
/// page where it was. Should writing the order fail all the same, such as on a disk error, the move stays and is
/// recorded, see `Failed`.
pub(super) fn place(
    root: &Path,
    author: &Author,
    from: String,
    folder: String,
    others: Vec<String>,
    index: Option<usize>,
) -> Result<Step, Failed> {
    let folder = folder.trim_matches('/').to_string();
    let holder = order::holder(root, &folder);
    if let Some(holder) = &holder {
        agent_edits::credit_outside_at(root, std::slice::from_ref(holder))?;
        let text = files::read(root, holder).unwrap_or_default();
        order::with_list(holder, &text, &others).map_err(|r| unwritable(author, r, holder))?;
    }
    let moved = move_into(root, author, from, folder.clone())?;
    let (Some(holder), Done::Moved(relocated)) = (holder, &moved.done) else {
        return Ok(moved);
    };
    let wrote = match ordered(root, author, &folder, &holder, others, index, relocated) {
        Ok(Some(wrote)) => wrote,
        Ok(None) => return Ok(moved),
        Err(error) => {
            return Err(Failed {
                error,
                touched: moved.touched,
            })
        }
    };
    let Done::Moved(mut relocated) = moved.done else {
        return Err(Failed::from(KiokuError::from("Nothing was moved")));
    };
    let mut touched = moved.touched;
    if !wrote.touched.is_empty() && !relocated.rewritten.contains(&holder) {
        relocated.rewritten.push(holder);
    }
    touched.extend(wrote.touched);
    let mut seen = HashSet::new();
    touched.retain(|t| seen.insert(t.path.clone()));
    return Ok(Step {
        done: Done::Moved(relocated),
        touched,
    });
}

/// An order that can't be written, worded for the person when it is kioku.yaml's
pub(super) fn unwritable(author: &Author, refusal: Refusal, holder: &str) -> KiokuError {
    return match author {
        Author::You if holder == SETTINGS_FILE => KiokuError::invalid(
            "The order can't be kept, since kioku.yaml doesn't read as settings. Fix its YAML first.",
        ),
        _ => frontmatter_refused(author, refusal, holder),
    };
}

/// `Op::Place`'s order once the page moved: `holder` written with the moved page at `index` among `others`, or after
/// the listed pages without `index`. Only the place changes: the list keeps what it listed and grows only by the
/// pages the drop passed, see `order::shortest`. `None` when the file stays as it is, such as for a page dropped
/// where its title puts it in a folder that lists none.
pub(super) fn ordered(
    root: &Path,
    author: &Author,
    folder: &str,
    holder: &str,
    others: Vec<String>,
    index: Option<usize>,
    relocated: &Relocated,
) -> Result<Option<Step>, KiokuError> {
    let name = stem_of(&relocated.path).to_string();
    let children = order::children(root, folder);
    let current = root
        .join(holder)
        .is_file()
        .then(|| files::read(root, holder))
        .transpose()?;
    // A new kioku.yaml starts with its format's version, see "Versions" in crates/kioku-format/SPEC.md
    let text = current.clone().unwrap_or_else(versions::line);
    let before = order::read(holder, &text).unwrap_or_default();
    let listed: Vec<String> = order::kept(&before, &children)
        .into_iter()
        .filter(|listed| fold(listed) != fold(&name))
        .collect();
    let shown = match index {
        Some(index) => {
            let mut shown = others;
            shown.insert(index.min(shown.len()), name);
            order::kept(&shown, &children)
        }
        None if listed.is_empty() => return Ok(None),
        None => {
            let rest = order::unlisted(&children, &listed, &name);
            listed.iter().cloned().chain([name]).chain(rest).collect()
        }
    };
    let list = order::shortest(&shown, &listed, &children);
    if list.is_empty() && before.is_empty() {
        return Ok(None);
    }
    let next = order::with_list(holder, &text, list).map_err(|r| unwritable(author, r, holder))?;
    if current.as_deref() == Some(next.as_str()) {
        return Ok(None);
    }
    let base = current.map_or(Base::New, Base::Text);
    let wrote = write(root, author, holder.to_string(), next, base, Merge::Never)?;
    return Ok(Some(wrote));
}

/// Writes `others` and then `name` as `folder`'s order, for a new page that goes last, and what it touched. One alone
/// in a folder without an order needs none. The page is made already, so an order that can't be kept, such as in a
/// parent with an outside change waiting for review or YAML that doesn't read, leaves it where its title puts it
/// rather than failing.
pub(super) fn put_last(
    root: &Path,
    author: &Author,
    folder: &str,
    others: Vec<String>,
    name: &str,
) -> Vec<Touched> {
    let Some(holder) = order::holder(root, folder) else {
        return Vec::new();
    };
    let current = root
        .join(&holder)
        .is_file()
        .then(|| files::read(root, &holder).ok())
        .flatten();
    // A new kioku.yaml starts with its format's version, see "Versions" in crates/kioku-format/SPEC.md
    let text = current.clone().unwrap_or_else(versions::line);
    let mut list = others;
    list.push(name.to_string());
    let list = order::kept(&list, &order::children(root, folder));
    // Alone in its folder, it is last already
    if list.len() < 2 && order::read(&holder, &text).is_ok_and(|listed| listed.is_empty()) {
        return Vec::new();
    }
    let Ok(next) = order::with_list(&holder, &text, &list) else {
        return Vec::new();
    };
    if current.as_deref() == Some(next.as_str()) {
        return Vec::new();
    }
    let base = current.map_or(Base::New, Base::Text);
    return write(root, author, holder, next, base, Merge::Never)
        .map(|wrote| wrote.touched)
        .unwrap_or_default();
}

/// `Op::Duplicate`: plans a rename of `path` to the copy's free name (`rename::plan`), which works out what moves with
/// it and the new text of the files that point inside it, then writes every file the rename would move at its new
/// path instead, by `restore`, leaving the original and every other file as they are. So a write that fails takes the
/// copy away again. The copy's `title:` takes the number its name took, see `copy_title`.
pub(super) fn duplicate(root: &Path, author: &Author, path: &str) -> Result<Step, KiokuError> {
    let path = path.trim_matches('/');
    let source = resolve(root, path)?;
    let is_database = is_database(root, path);
    if !is_database && !(is_page(path) && source.is_file()) {
        return Err(KiokuError::invalid(format!(
            "{path} isn't a page or a database"
        )));
    }
    let to = free_path(root, parent(path), names::name_of(path), is_database);
    let plan = rename::plan_copy(root, path, &to)?;
    let texts: std::collections::HashMap<&str, &str> = plan
        .rewrites
        .iter()
        .map(|rewrite| (rewrite.from.as_str(), rewrite.text.as_str()))
        .collect();
    let titled = if is_database {
        database_file(&to)
    } else {
        to.clone()
    };
    let mut copies = Vec::new();
    for (from, copy) in &plan.files {
        let mut bytes = match texts.get(from.as_str()) {
            Some(text) => text.as_bytes().to_vec(),
            None => std::fs::read(resolve(root, from)?).map_err(|e| e.to_string())?,
        };
        if *copy == titled {
            if let Some(text) = copy_title(&String::from_utf8_lossy(&bytes), path, &to, is_database)
            {
                bytes = text.into_bytes();
            }
        }
        copies.push((copy.clone(), bytes));
    }
    let mut touched = restore(root, author, copies)?.touched;
    touched.extend(put_after(root, author, path, &to));
    return Ok(Step {
        done: Done::Added(to),
        touched,
    });
}

/// The text of a copy's page or `database.yaml` with its `title:` numbered as its name was, "Van list 2" for
/// `van-list-2.md` beside "Van list", so the two read apart wherever titles show. A title from a heading or the file
/// name, or a name without a number, leaves the text as it is: `None`.
fn copy_title(text: &str, original: &str, copy: &str, is_database: bool) -> Option<String> {
    let number = stem_of(copy)
        .strip_prefix(stem_of(original))?
        .strip_prefix('-')?
        .parse::<u32>()
        .ok()?;
    if is_database {
        let title = definition::parse(text).title?;
        let mut set = Map::new();
        set.insert(
            kioku_format::title::TITLE_KEY.to_string(),
            Value::String(format!("{title} {number}")),
        );
        return settings::with_keys(text, &set).ok();
    }
    let title = title::read(original, text);
    if title.source != kioku_format::title::Source::Key {
        return None;
    }
    return title::with_title(text, &format!("{} {number}", title.written), false).ok();
}

/// Puts `copy` right after `original` in their parent's `order:`, as Notion puts a duplicate below its page, when the
/// order lists the original; one that doesn't keeps the copy after it by title. A list that can't be written stays.
fn put_after(root: &Path, author: &Author, original: &str, copy: &str) -> Vec<Touched> {
    let Some(holder) = order::holder(root, parent(original)) else {
        return Vec::new();
    };
    if !root.join(&holder).is_file() {
        return Vec::new();
    }
    let Ok(text) = files::read(root, &holder) else {
        return Vec::new();
    };
    let Ok(mut list) = order::read(&holder, &text) else {
        return Vec::new();
    };
    let Some(at) = list.iter().position(|name| name == stem_of(original)) else {
        return Vec::new();
    };
    list.insert(at + 1, stem_of(copy).to_string());
    let Ok(next) = order::with_list(&holder, &text, &list) else {
        return Vec::new();
    };
    return write(root, author, holder, next, Base::Text(text), Merge::Never)
        .map(|wrote| wrote.touched)
        .unwrap_or_default();
}

/// `retitle` as the first step of a write or property change that gives a page a new title: recorded at once, so the
/// step after it writes the moved page as the author's, and its files kept in the step for the watcher and the event
/// A write of the page or `database.yaml` at `path` whose text gives it a new title, as one op: the write's checks and merge first, so
/// a refused write renames nothing; then the rename, from the page as it is, so links by its old title follow it,
/// recorded at once so the page at its new path is its author's; then the merged text there, taking the lines the
/// rename rewrote in it too. A write the disk stops after the rename fails with the rename recorded.
pub(super) fn write_with_title(
    root: &Path,
    author: &Author,
    path: String,
    title: String,
    text: String,
    base: Base,
    merge: Merge,
) -> Result<Step, Failed> {
    let planned = plan_write(root, author, &path, text, base, merge)?;
    let before =
        String::from_utf8_lossy(planned.current.as_deref().unwrap_or_default()).to_string();
    let text = match planned.content {
        None => before.clone(),
        Some(content) => String::from_utf8(content)
            .map_err(|_| KiokuError::invalid(format!("{path} isn't text")))?,
    };
    let database = database_of(&path).map(str::to_string);
    let titled = database.clone().unwrap_or(path);
    let mut step = retitle_as(root, author, titled, title, false)?;
    let Done::Moved(relocated) = step.done.clone() else {
        return Ok(step);
    };
    if let Err(error) = record(root, author, &step.touched) {
        return Err(Failed {
            error,
            touched: step.touched,
        });
    }
    for touched in &mut step.touched {
        touched.record = false;
    }
    let file = match database {
        Some(_) => database_file(&relocated.path),
        None => relocated.path.clone(),
    };
    return match write(root, author, file, text, Base::Text(before), Merge::KeepNew) {
        Ok(wrote) => Ok(Step {
            done: Done::Moved(relocated),
            touched: then(step.touched, wrote.touched),
        }),
        Err(error) => Err(Failed {
            error,
            touched: step.touched,
        }),
    };
}

/// A change of the page at `path`, `change`, that also gives it a new title, as one op: the rename's checks, then
/// the change at the page's path, then the rename to the name the title gets, writing the title into the page with
/// `is_written`. A refusal of either changes nothing. The change is recorded before the rename, which moves the page
/// as its author's; a rename the disk stops after the change landed fails with the change recorded.
pub(super) fn with_title(
    root: &Path,
    author: &Author,
    path: String,
    title: String,
    is_written: bool,
    change: impl FnOnce(&str) -> Result<Step, KiokuError>,
) -> Result<Step, Failed> {
    let Some(to) = retitle_path(root, &path, &title)? else {
        return Ok(change(&path)?);
    };
    let title = (title, is_written);
    // Every refusal of the rename comes before the change
    prepare(root, author, &path, &to, Some(&title))?;
    let mut changed = change(&path)?;
    if let Err(error) = record(root, author, &changed.touched) {
        return Err(Failed {
            error,
            touched: changed.touched,
        });
    }
    for touched in &mut changed.touched {
        touched.record = false;
    }
    return match rename(root, author, path, to, Some(title)) {
        Ok(moved) => Ok(Step {
            done: moved.done,
            touched: then(changed.touched, moved.touched),
        }),
        Err(error) => Err(Failed {
            error,
            touched: changed.touched,
        }),
    };
}

/// The new title `text` gives the existing page at `path` in `title:`, or an agent's the database whose
/// `database.yaml` it is, `None` when it gives none or the one it has. The window's own writes of a `database.yaml`,
/// such as ⌘Z's, hold the title as it was, and its title changes through `Op::Retitle`.
pub(super) fn new_title_in(root: &Path, author: &Author, path: &str, text: &str) -> Option<String> {
    let Some(folder) = database_of(path) else {
        return new_title(root, path, &frontmatter::parse(text).0);
    };
    let title = yaml::to_json(text).ok()?["title"].as_str()?.to_string();
    let current = written_title(root, folder).ok()??;
    return (matches!(author, Author::Agent { .. }) && current != title).then_some(title);
}

/// The new title `properties` give the existing page at `path` in `title:`, `None` when they give none or the one it
/// has
pub(super) fn new_title(
    root: &Path,
    path: &str,
    properties: &Map<String, Value>,
) -> Option<String> {
    let title = match properties.get(kioku_format::title::TITLE_KEY)? {
        Value::String(title) => title.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    };
    if !is_page(path) {
        return None;
    }
    let current = files::read(root, path).ok()?;
    return (title::read(path, &current).written != title).then_some(title);
}

/// `Op::Retitle`: the new title and the name it gets, as one rename (`rename`), or only the title when the name
/// stays. The page's own name and folder don't count as taken.
pub(super) fn retitle(
    root: &Path,
    author: &Author,
    from: String,
    title: String,
    seen: Option<String>,
) -> Result<Step, KiokuError> {
    if let Some(seen) = seen {
        if written_title(root, &from)?.as_deref() != Some(seen.as_str()) {
            return Err(KiokuError::new(
                ErrorKind::ChangedSinceRead,
                format!("The title of {from} changed since, so it wasn't changed."),
            ));
        }
    }
    return retitle_as(root, author, from, title, true);
}

/// `retitle`, writing the title into the file with `is_written`, else leaving it for the write that follows
fn retitle_as(
    root: &Path,
    author: &Author,
    from: String,
    title: String,
    is_written: bool,
) -> Result<Step, KiokuError> {
    let Some(to) = retitle_path(root, &from, &title)? else {
        return Ok(Step {
            done: Done::Moved(unmoved(from)),
            touched: Vec::new(),
        });
    };
    return rename(root, author, from, to, Some((title, is_written)));
}

/// Where `title` puts the page or database at `from`: the name it gets in its folder, `from` itself when that is its
/// name already, with `-2` added when another has it. `None` when `title` is the one it has, which changes nothing,
/// so a page renamed outside Kioku keeps its name.
fn retitle_path(root: &Path, from: &str, title: &str) -> Result<Option<String>, KiokuError> {
    if written_title(root, from)?.as_deref() == Some(title) {
        return Ok(None);
    }
    return Ok(Some(titled_path(root, from, title)?));
}

/// The title of the page or database at `from` as its file writes it
fn written_title(root: &Path, from: &str) -> Result<Option<String>, KiokuError> {
    if is_database(root, from) {
        return Ok(Schemas::load(root)?
            .get(from)
            .map(|schema| schema.written_title.clone()));
    }
    if !is_page(from) {
        return Err(KiokuError::invalid(format!(
            "{from} isn't a page or a database"
        )));
    }
    return Ok(files::read(root, from)
        .ok()
        .map(|text| title::read(from, &text).written));
}

/// `Op::NameByTitle`: `retitle` to the title the page or database has
pub(super) fn name_by_title(
    root: &Path,
    author: &Author,
    path: String,
) -> Result<Step, KiokuError> {
    let Some(title) = written_title(root, &path)? else {
        return Err(refused(author, ErrorKind::NotFound, &path));
    };
    let to = titled_path(root, &path, &title)?;
    if to == path {
        return Ok(Step {
            done: Done::Moved(unmoved(path)),
            touched: Vec::new(),
        });
    }
    return rename(root, author, path, to, None);
}

/// Where `title` puts the page or database at `from`, whatever title it has, see `retitle_path`
fn titled_path(root: &Path, from: &str, title: &str) -> Result<String, KiokuError> {
    // Named by its title's words with its days as written
    let words = shown::words_in(root, from, title, Days::Written)?;
    let name = names::file_name(&words, NameStyle::Slug);
    if names::same(&name, stem_of(from)) {
        return Ok(from.to_string());
    }
    let is_database = is_database(root, from);
    let extension = if is_database { "" } else { ".md" };
    return Ok(disk_names::free_path_except(
        root,
        parent(from),
        &format!("{name}{extension}"),
        is_database,
        stem_of(from),
    ));
}

/// A rename or move that left the page where it is
fn unmoved(path: String) -> Relocated {
    return Relocated {
        path,
        moves: Vec::new(),
        rewritten: Vec::new(),
    };
}

fn into_itself(from: &str) -> KiokuError {
    return KiokuError::invalid(format!(
        "{} can't move into itself or its own folder",
        stem_of(from)
    ));
}

#[cfg(test)]
mod tests {
    use crate::modules::pages::commands::write_text;
    use crate::modules::testing::{read, workspace};

    #[test]
    fn a_duplicated_database_copies_its_files_and_templates_under_a_free_name() {
        use crate::modules::pages::commands::{create_database, duplicate_path};
        let (dir, root) = workspace();
        let books = create_database(root.clone(), "".into(), "Books".into(), None).unwrap();
        assert_eq!(
            (books.path.as_str(), books.link.as_str()),
            ("books", "books")
        );
        std::fs::write(dir.path().join("books/piranesi.md"), "Halls.\n").unwrap();
        std::fs::create_dir(dir.path().join("books/piranesi")).unwrap();
        std::fs::write(dir.path().join("books/piranesi/cover.png"), [1u8, 2, 3]).unwrap();
        std::fs::create_dir_all(dir.path().join("books/_templates")).unwrap();
        std::fs::write(dir.path().join("books/_templates/review.md"), "Verdict:\n").unwrap();
        let copy = duplicate_path(root.clone(), books.path.clone()).unwrap();
        // Under a free name, its title numbered as its name is, so the two read apart
        assert_eq!(copy, "books-2");
        assert_eq!(read(&dir, "books-2/piranesi.md"), "Halls.\n");
        assert_eq!(
            read(&dir, "books-2/database.yaml"),
            read(&dir, "books/database.yaml").replace("title: Books\n", "title: Books 2\n")
        );
        assert!(read(&dir, "books/database.yaml").contains("title: Books\n"));
        assert_eq!(
            std::fs::read(dir.path().join("books-2/piranesi/cover.png")).unwrap(),
            vec![1u8, 2, 3]
        );
        assert_eq!(read(&dir, "books-2/_templates/review.md"), "Verdict:\n");
        assert_eq!(read(&dir, "books/_templates/review.md"), "Verdict:\n");
        assert_eq!(
            duplicate_path(root.clone(), books.answer.path).unwrap(),
            "books-3"
        );
        std::fs::create_dir(dir.path().join("Plain")).unwrap();
        assert!(duplicate_path(root, "Plain".into()).is_err());
    }

    #[test]
    fn a_duplicated_page_copies_its_subpages_and_points_its_links_and_order_at_them() {
        use crate::modules::pages::commands::duplicate_path;
        let (dir, root) = workspace();
        let list = "---\norder:\n  - Fuses\n  - Inverter notes\n---\n![Wiring](Van%20list/wiring.png)\n\n[[Van list/Inverter notes]]\n\n[[Van list/Fuses|fuses]] and [[Elsewhere]]\n";
        for (path, text) in [
            (
                "Projects.md",
                "---\norder:\n  - Van list\n  - Garden\n---\n",
            ),
            ("Projects/Van list.md", list),
            ("Projects/Van list/Inverter notes.md", "Pure sine.\n"),
            (
                "Projects/Van list/Fuses.md",
                "Back to [[Projects/Van list]].\n",
            ),
            ("Projects/Van list/wiring.png", "png"),
            ("Projects/Garden.md", "Beds.\n"),
            ("Elsewhere.md", "See [[Projects/Van list/Fuses]].\n"),
        ] {
            write_text(root.clone(), path.into(), text.into(), None).unwrap();
        }
        let copy = duplicate_path(root.clone(), "Projects/Van list.md".into()).unwrap();
        assert_eq!(copy, "Projects/Van list-2.md");
        let copied = read(&dir, "Projects/Van list-2.md");
        assert!(
            copied.contains("![Wiring](Van%20list-2/wiring.png)"),
            "{copied}"
        );
        // Its links into what it copied name the copies, by their full path
        assert!(
            copied.contains("[[Projects/Van list-2/Inverter notes]]"),
            "{copied}"
        );
        assert!(
            copied.contains("[[Projects/Van list-2/Fuses|fuses]]"),
            "{copied}"
        );
        assert!(copied.contains("[[Elsewhere]]"), "{copied}");
        assert!(
            copied.contains("  - Fuses\n  - Inverter notes\n"),
            "{copied}"
        );
        assert_eq!(
            read(&dir, "Projects/Van list-2/Inverter notes.md"),
            "Pure sine.\n"
        );
        assert_eq!(
            read(&dir, "Projects/Van list-2/Fuses.md"),
            "Back to [[Projects/Van list-2]].\n"
        );
        assert!(dir.path().join("Projects/Van list-2/wiring.png").is_file());
        // The original and the pages linking to it stay as they were
        assert_eq!(read(&dir, "Projects/Van list.md"), list);
        assert_eq!(
            read(&dir, "Elsewhere.md"),
            "See [[Projects/Van list/Fuses]].\n"
        );
        // Right after the original in the parent's order
        assert_eq!(
            read(&dir, "Projects.md"),
            "---\norder:\n  - Van list\n  - Van list-2\n  - Garden\n---\n"
        );
    }
}
