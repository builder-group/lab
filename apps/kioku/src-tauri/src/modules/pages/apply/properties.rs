//! The ops that change properties line by line: `SetProperties` on one page, `RenameProperty` and `RenameOption`
//! across a database's rows and the `database.yaml` files naming them together, and `EditDatabase` of one
//! `database.yaml`

use super::write::{check_config, check_format};
use super::{found, refused, resolve, Author, Base, Done, Step, Touched, Wrote};
use crate::common::{format_words, ErrorKind, KiokuError};
use crate::environment::git;
use crate::modules::database::edit::{self, BrokenProperty, DatabaseEdit, DatabaseEdited};
use crate::modules::database::schema::Schemas;
use crate::modules::database::{option_rename, property_rename, view_blocks};
use crate::modules::files::names::is_database;
use crate::modules::files::{self, trust};
use crate::modules::history::agent_edits;
use crate::modules::pages::links as pages_links;
use crate::modules::pages::rename;
use crate::modules::templates::{self, render};
use kioku_format::frontmatter::{self, Refusal};
use kioku_format::names::{database_file, fold, is_page, stem_of};
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::path::Path;

pub(super) fn set_properties(
    root: &Path,
    author: &Author,
    path: String,
    set: Map<String, Value>,
    remove: Vec<String>,
    empty: Vec<String>,
    rename: Vec<(String, String)>,
    base: Base,
) -> Result<Step, KiokuError> {
    let file = resolve(root, &path)?;
    if !is_page(&path) {
        return Err(KiokuError::invalid(format!(
            "{path} isn't a page, so it has no properties"
        )));
    }
    if trust::has_outside_change(root, &path)? {
        return Err(row_outside_changed(author, &path));
    }
    if !file.is_file() {
        return Err(refused(author, ErrorKind::DeletedSinceRead, &path));
    }
    let current = std::fs::read_to_string(&file).map_err(|e| format!("Can't read {path}: {e}"))?;
    let base = match base {
        Base::New => {
            return Err(KiokuError::invalid(
                "Properties are set on a page that exists",
            ))
        }
        Base::Text(text) => text,
        Base::Blob(id) => git::read_blob(root, &id)?.ok_or_else(|| {
            KiokuError::invalid(format!("Unknown base {id:?}. Read {path} again."))
        })?,
    };
    // A property changed since the base to another value than this sets would be overwritten unseen. Changes of
    // other properties or of the text since stay.
    let mut wrote = Wrote::Written;
    if current != base {
        let (was, _) = frontmatter::parse(&base);
        let (now, _) = frontmatter::parse(&current);
        let renamed = rename.iter().map(|(from, _)| from);
        for key in set.keys().chain(&remove).chain(&empty).chain(renamed) {
            let wanted = if empty.contains(key) {
                Some(&Value::Null)
            } else {
                set.get(key).filter(|v| !v.is_null())
            };
            if was.get(key) != now.get(key) && now.get(key) != wanted {
                return Err(refused(author, ErrorKind::ChangedSinceRead, &path));
            }
        }
        wrote = Wrote::Merged;
    }
    let mut text = current.clone();
    for (from, to) in &rename {
        text = frontmatter::rename_key(&text, from, to)
            .map_err(|refusal| frontmatter_refused(author, refusal, &path))?;
    }
    let text = frontmatter::set_with_empty(&text, &set, &remove, &empty)
        .map_err(|refusal| frontmatter_refused(author, refusal, &path))?;
    if text == current {
        return Ok(Step {
            done: Done::Properties {
                wrote: Wrote::Unchanged,
                text,
            },
            touched: Vec::new(),
        });
    }
    // New aliases change what links by name may mean, so the links that would name another page keep theirs
    let aliases = |text: &str| kioku_format::title::aliases(&frontmatter::parse(text).0);
    let (before, after) = (aliases(&current), aliases(&text));
    let rewrites = if before == after {
        Vec::new()
    } else {
        links_kept(root, &path, after)?
    };
    let found = match author {
        Author::Agent { .. } => Some(agent_edits::store_text(root, &current)?),
        Author::You => None,
    };
    files::write(root, &path, &text)?;
    let written = Some(text.clone().into_bytes());
    let mut touched = vec![Touched {
        path,
        found,
        record: true,
        kept: None,
        written,
    }];
    for (source, before, next) in rewrites {
        let found = match author {
            Author::Agent { .. } => Some(agent_edits::store_text(root, &before)?),
            Author::You => None,
        };
        files::write(root, &source, &next)?;
        touched.push(Touched {
            record: !trust::has_outside_change(root, &source)?,
            path: source,
            found,
            kept: None,
            written: Some(next.into_bytes()),
        });
    }
    return Ok(Step {
        done: Done::Properties { wrote, text },
        touched,
    });
}

/// The files whose links `aliases`, the page at `path`'s new ones, would make name another page or more than one,
/// with their text and the text that keeps every link naming what it named (`rename::links_to_keep`)
pub(super) fn links_kept(
    root: &Path,
    path: &str,
    aliases: Vec<String>,
) -> Result<Vec<(String, String, String)>, KiokuError> {
    let schemas = Schemas::load(root)?;
    let change = rename::Change {
        moves: &[],
        pages: &[],
        title: None,
        aliases: Some((path.to_string(), aliases)),
        is_copy: false,
    };
    let mut out = Vec::new();
    for (source, targets) in rename::links_to_keep(root, &schemas, &change)? {
        if source == path {
            continue;
        }
        let text = files::read(root, &source)?;
        let next = pages_links::rewrite(&text, |target| targets.get(&fold(target)).cloned());
        if let Some(next) = next {
            check_format(&source, Some(&text), &next)?;
            out.push((source, text, next));
        }
    }
    return Ok(out);
}

/// A rename of a property as one change: its rows, and every `database.yaml` that names it, worked out from the
/// files as they are (`database::property_rename`). Every file is checked before any is written, so a refusal
/// leaves them as they were.
pub(super) fn rename_property(
    root: &Path,
    author: &Author,
    database: &str,
    from: &str,
    to: &str,
) -> Result<Step, KiokuError> {
    let database = database.trim_matches('/');
    resolve(root, database)?;
    let schemas = Schemas::load(root)?;
    let Some(schema) = schemas.get(database) else {
        return Err(KiokuError::invalid(format!("{database} is not a database")));
    };
    let title = &schema.title;
    if schema.property(from).is_none() {
        return Err(KiokuError::invalid(format!(
            "{title} has no property {from}."
        )));
    }
    if to.trim().is_empty() || to != to.trim() {
        return Err(KiokuError::invalid(
            "A property's name can't be empty or start or end with a space.",
        ));
    }
    // The title column is `title:` in rows and Name in views
    if schema.property(to).is_some() || to == "Name" || to == "title" {
        return Err(KiokuError::invalid(format!(
            "{title} has a property called {to} already."
        )));
    }
    let mut schema_texts = Vec::new();
    for folder in schemas.folders() {
        let path = database_file(&folder);
        let Ok(current) = std::fs::read_to_string(resolve(root, &path)?) else {
            continue;
        };
        let next = match property_rename::in_file(&current, &folder, &schemas, database, from, to) {
            Ok(Some(next)) => next,
            Ok(None) => continue,
            // Another database's file that doesn't read names nothing
            Err(_) if folder != database && kioku_format::yaml::to_json(&current).is_err() => {
                continue
            }
            Err(error) => return Err(KiokuError::invalid(error)),
        };
        if trust::has_outside_change(root, &path)? {
            return Err(row_outside_changed(author, &path));
        }
        check_config(
            root,
            author,
            &path,
            Some(current.as_bytes()),
            next.as_bytes(),
        )?;
        schema_texts.push(NewText {
            path,
            before: current,
            after: next.into_bytes(),
        });
    }
    // Computed values other than relations are worked out per query, so rows have none to rename
    let rows = if property_rename::is_stored(&schemas, database, from) {
        let in_row = |text: &str| frontmatter::rename_key(text, from, to);
        in_rows(root, author, database, from, in_row)?
    } else {
        Vec::new()
    };
    let in_blocks = |text: &str| view_blocks::rename_property(text, &schemas, database, from, to);
    let pages = in_view_blocks(root, author, rows, in_blocks)?;
    return write_whole(root, author, pages, schema_texts);
}

/// A file's new content, worked out before any file of its op is written
pub(super) struct NewText {
    path: String,
    before: String,
    after: Vec<u8>,
}

/// Writes the rows a rename across a database changed, then its `schemas`. When a write fails, such as on a disk
/// error, the files written before it get their text back, so the rename is whole or not done.
pub(super) fn write_whole(
    root: &Path,
    author: &Author,
    rows: Vec<NewText>,
    schemas: Vec<NewText>,
) -> Result<Step, KiokuError> {
    let done = Done::Rows(rows.iter().map(|row| row.path.clone()).collect());
    let texts: Vec<NewText> = rows.into_iter().chain(schemas).collect();
    let mut touched = Vec::with_capacity(texts.len());
    for file in &texts {
        let found = match author {
            Author::Agent { .. } => Some(agent_edits::store_text(root, &file.before)?),
            Author::You => None,
        };
        touched.push(Touched {
            path: file.path.clone(),
            found,
            record: true,
            kept: None,
            written: Some(file.after.clone()),
        });
    }
    for (i, file) in texts.iter().enumerate() {
        if let Err(error) = files::write_bytes(root, &file.path, &file.after) {
            let undone = texts[..i]
                .iter()
                .rev()
                .try_for_each(|done| files::write(root, &done.path, &done.before));
            return Err(KiokuError::from(rename::after_undo(error, undone)));
        }
    }
    return Ok(Step { done, touched });
}

/// The new texts of every row of `database` changed by `change`, and of its templates in its `_templates/` folder,
/// read under the lock, for `write_whole`. A template's frontmatter is read with its `{{…}}` variables
/// masked, so they stay as written. Every page is checked before any is written, so a refused one leaves the
/// database as it was. A page whose frontmatter can't be read is refused only when its YAML names `property`.
pub(super) fn in_rows(
    root: &Path,
    author: &Author,
    database: &str,
    property: &str,
    change: impl Fn(&str) -> Result<String, Refusal>,
) -> Result<Vec<NewText>, KiokuError> {
    let database = database.trim_matches('/');
    resolve(root, database)?;
    if !is_database(root, database) {
        return Err(KiokuError::invalid(format!("{database} is not a database")));
    }
    let outside: HashSet<String> = trust::changes(root)?
        .into_iter()
        .filter(|c| c.origin == trust::Origin::Outside)
        .map(|c| c.path)
        .collect();
    let mut changed = Vec::new();
    let templates = rows(root, &templates::template_folder(database)).unwrap_or_default();
    let pages = rows(root, database)?.into_iter().map(|p| (p, false));
    for (path, is_template) in pages.chain(templates.into_iter().map(|p| (p, true))) {
        let Ok(text) = std::fs::read_to_string(root.join(&path)) else {
            continue;
        };
        let result = if is_template {
            render::with_variables_masked(&text, &change)
        } else {
            change(&text)
        };
        let next = match result {
            Ok(next) => next,
            Err(Refusal::Unreadable)
                if !frontmatter::split(&text).is_some_and(|s| s.yaml.contains(property)) =>
            {
                continue
            }
            Err(refusal) => return Err(frontmatter_refused(author, refusal, &path)),
        };
        if next == text {
            continue;
        }
        if outside.contains(&path) {
            return Err(row_outside_changed(author, &path));
        }
        changed.push(NewText {
            path,
            before: text,
            after: next.into_bytes(),
        });
    }
    return Ok(changed);
}

/// A database's rows: the pages directly in its folder, sorted
pub(super) fn rows(root: &Path, database: &str) -> Result<Vec<String>, KiokuError> {
    let entries = std::fs::read_dir(root.join(database))
        .map_err(|e| format!("Can't read {database}: {e}"))?;
    let mut rows: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
        .map(|entry| entry.file_name().to_string_lossy().to_string())
        .filter(|name| !name.starts_with('.') && is_page(&name))
        .map(|name| format!("{database}/{name}"))
        .collect();
    rows.sort();
    return Ok(rows);
}

/// An outside change refusing a property edit, which the person can make from a table, so it names the row
pub(super) fn row_outside_changed(author: &Author, path: &str) -> KiokuError {
    return match author {
        Author::You => KiokuError::new(
            ErrorKind::OutsideChanged,
            format!(
                "{} changed outside Kioku. Review the change first.",
                stem_of(path)
            ),
        ),
        Author::Agent { .. } => refused(author, ErrorKind::OutsideChanged, path),
    };
}

/// A frontmatter that can't be changed, naming the page by its title for the person and by its path for an agent
pub(super) fn frontmatter_refused(author: &Author, refusal: Refusal, path: &str) -> KiokuError {
    let name = match author {
        Author::You => stem_of(path),
        Author::Agent { .. } => path,
    };
    return KiokuError::invalid(format_words::refusal(refusal, name));
}

/// `Op::RenameOption`: an option of `property` renamed in every row of `database` that has it and its templates,
/// or removed where `to` is `None`, and in its `database.yaml` wherever that names it (`database::option_rename`),
/// all worked out before any file is written
pub(super) fn rename_option(
    root: &Path,
    author: &Author,
    database: &str,
    property: &str,
    from: &str,
    to: Option<&str>,
) -> Result<Step, KiokuError> {
    let database = database.trim_matches('/');
    resolve(root, database)?;
    let schemas = Schemas::load(root)?;
    let Some(schema) = schemas.get(database) else {
        return Err(KiokuError::invalid(format!("{database} is not a database")));
    };
    let title = &schema.title;
    let Some(options) = schema.property(property).and_then(|p| p.kind.options()) else {
        return Err(KiokuError::invalid(format!(
            "{title} has no select, multi-select or status property {property}."
        )));
    };
    if let Some(to) = to {
        if to.trim().is_empty() || to != to.trim() {
            return Err(KiokuError::invalid(
                "An option's name can't be empty or start or end with a space.",
            ));
        }
        if to != from && options.iter().any(|option| option == to) {
            return Err(KiokuError::invalid(format!(
                "{property} has an option called {to} already."
            )));
        }
    }
    let path = database_file(database);
    let current = std::fs::read_to_string(resolve(root, &path)?)
        .map_err(|e| KiokuError::from(format!("Can't read {path}: {e}")))?;
    let mut schema_texts = Vec::new();
    // A renamed option keeps the color it shows in, also one picked from its old name
    let kept = match to {
        Some(_) => edit::with_color_kept(&current, database, &schemas, property, from)
            .map_err(KiokuError::invalid)?,
        None => current.clone(),
    };
    if let Some(next) =
        option_rename::in_file(&kept, property, from, to).map_err(KiokuError::invalid)?
    {
        if trust::has_outside_change(root, &path)? {
            return Err(row_outside_changed(author, &path));
        }
        check_config(
            root,
            author,
            &path,
            Some(current.as_bytes()),
            next.as_bytes(),
        )?;
        schema_texts.push(NewText {
            path,
            before: current,
            after: next.into_bytes(),
        });
    }
    let in_row = |text: &str| frontmatter::rename_option(text, property, from, to);
    let rows = in_rows(root, author, database, property, in_row)?;
    let pages = match to {
        Some(to) => {
            let in_blocks = |text: &str| {
                return view_blocks::rename_option(text, &schemas, database, property, from, to);
            };
            in_view_blocks(root, author, rows, in_blocks)?
        }
        // A view block's filter on an option no row has any more matches nothing, as a saved view's does
        None => rows,
    };
    return write_whole(root, author, pages, schema_texts);
}

/// `pages`, the new texts of a rename's rows, with every page whose ` ```kioku-view ` blocks `change` changes, a row
/// among them changed further, all read under the lock and checked before any is written, for `write_whole`
fn in_view_blocks(
    root: &Path,
    author: &Author,
    mut pages: Vec<NewText>,
    change: impl Fn(&str) -> Result<Option<String>, String>,
) -> Result<Vec<NewText>, KiokuError> {
    for entry in files::list(root)? {
        if entry.is_dir || !is_page(&entry.path) {
            continue;
        }
        let at = pages.iter().position(|page| page.path == entry.path);
        let text = match at {
            Some(at) => String::from_utf8_lossy(&pages[at].after).to_string(),
            None => match std::fs::read_to_string(root.join(&entry.path)) {
                Ok(text) => text,
                Err(_) => continue,
            },
        };
        if !view_blocks::has_view_blocks(&text) {
            continue;
        }
        let Some(next) = change(&text).map_err(KiokuError::invalid)? else {
            continue;
        };
        match at {
            Some(at) => pages[at].after = next.into_bytes(),
            None => {
                if trust::has_outside_change(root, &entry.path)? {
                    return Err(row_outside_changed(author, &entry.path));
                }
                pages.push(NewText {
                    path: entry.path,
                    before: text,
                    after: next.into_bytes(),
                });
            }
        }
    }
    return Ok(pages);
}

/// `Op::EditDatabase`: `database`'s `database.yaml` changed as `edit` says (`database::edit`), checked as every write
/// of it is. A removed property's readers are named, of every database (`property_rename::readers`).
pub(super) fn edit_database(
    root: &Path,
    author: &Author,
    database: &str,
    edit: &DatabaseEdit,
) -> Result<Step, KiokuError> {
    let database = database.trim_matches('/');
    resolve(root, database)?;
    let schemas = Schemas::load(root)?;
    if schemas.get(database).is_none() {
        return Err(KiokuError::invalid(format!("{database} is not a database")));
    }
    let path = database_file(database);
    let before = std::fs::read_to_string(resolve(root, &path)?)
        .map_err(|e| KiokuError::from(format!("Can't read {path}: {e}")))?;
    if trust::has_outside_change(root, &path)? {
        return Err(row_outside_changed(author, &path));
    }
    let after = edit::in_file(&before, database, &schemas, edit).map_err(KiokuError::invalid)?;
    let broken = match edit {
        DatabaseEdit::RemoveProperty { name } => broken_by_removal(root, &schemas, database, name)?,
        _ => Vec::new(),
    };
    let done = Done::Database(DatabaseEdited {
        before: before.clone(),
        after: after.clone(),
        broken,
    });
    if after == before {
        return Ok(Step {
            done,
            touched: Vec::new(),
        });
    }
    check_config(
        root,
        author,
        &path,
        Some(before.as_bytes()),
        after.as_bytes(),
    )?;
    let found = found(root, author, &path)?;
    files::write(root, &path, &after)?;
    return Ok(Step {
        done,
        touched: vec![Touched {
            path,
            found,
            record: true,
            kept: None,
            written: Some(after.into_bytes()),
        }],
    });
}

/// The rollups and formulas of every database that read the property `name` of `database`, and for a relation those
/// that read the side it adds to the other database, which goes with it
fn broken_by_removal(
    root: &Path,
    schemas: &Schemas,
    database: &str,
    name: &str,
) -> Result<Vec<BrokenProperty>, KiokuError> {
    use crate::modules::database::schema::Kind;
    let mut read = vec![(database.to_string(), name.to_string())];
    if let Some(Kind::Relation {
        database: target,
        reverse: Some(reverse),
        ..
    }) = schemas
        .get(database)
        .and_then(|s| s.property(name))
        .map(|p| &p.kind)
    {
        read.push((target.clone(), reverse.clone()));
    }
    let mut broken = Vec::new();
    for folder in schemas.folders() {
        let Ok(text) = std::fs::read_to_string(resolve(root, &database_file(&folder))?) else {
            continue;
        };
        let Ok(doc) = kioku_format::yaml::to_json(&text) else {
            continue;
        };
        let title = schemas
            .get(&folder)
            .map_or_else(|| folder.clone(), |s| s.title.clone());
        for (of, property) in &read {
            for reader in property_rename::readers(&doc, &folder, schemas, of, property) {
                let item = BrokenProperty {
                    database: folder.clone(),
                    title: title.clone(),
                    property: reader,
                };
                if !broken.contains(&item) {
                    broken.push(item);
                }
            }
        }
    }
    return Ok(broken);
}
