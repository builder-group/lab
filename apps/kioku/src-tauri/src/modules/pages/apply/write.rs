//! The ops that write a file's text or add one: `Write` with its merge and checks, `Create`, `CreateDatabase`
//! and `Add`

use super::relocate::put_last;
use super::{refused, resolve, Author, Base, Done, Merge, Step, Touched, Wrote};
use crate::common::{format_words, ErrorKind, KiokuError};
use crate::environment::git;
use crate::environment::log;
use crate::modules::changes::agent_edits;
use crate::modules::database::definition;
use crate::modules::files;
use crate::modules::files::names::free_path;
use crate::modules::index;
use crate::modules::pages::shown;
use kioku_format::frontmatter;
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::names::{self, database_file, database_of, is_database_file, NameStyle};
use kioku_format::title::{self, Days};
use kioku_format::{versions, yaml};
use serde_json::Value;
use std::path::Path;

pub(super) fn write(
    root: &Path,
    author: &Author,
    path: String,
    text: String,
    base: Base,
    merge: Merge,
) -> Result<Step, KiokuError> {
    // Another app may write the file between its read and the rename, as an editor's autosave can. The write is then
    // planned again from the file as it is, which credits that change to Outside Kioku and merges as with any other.
    for _ in 0..WRITE_ATTEMPTS {
        let Planned {
            content,
            wrote,
            found,
            current,
        } = plan_write(root, author, &path, text.clone(), base.clone(), merge)?;
        let Some(content) = content else {
            return Ok(Step {
                done: Done::Wrote(Wrote::Unchanged),
                touched: Vec::new(),
            });
        };
        if !files::write_bytes_over(root, &path, &content, current.as_deref())? {
            continue;
        }
        return Ok(Step {
            done: Done::Wrote(wrote),
            touched: vec![Touched {
                path,
                found,
                record: true,
                kept: None,
                written: Some(content),
            }],
        });
    }
    return Err(KiokuError::new(
        ErrorKind::ChangedSinceRead,
        format!("Another app kept changing {path} while Kioku wrote it, so it wasn't written. Try again."),
    ));
}

/// How often `write` plans again when another app wrote the file meanwhile
const WRITE_ATTEMPTS: usize = 3;

/// What a write makes of a file, worked out with all of its checks and its merge, with nothing written yet
pub(super) struct Planned {
    /// The file's new bytes, `None` when it stays as it is
    pub content: Option<Vec<u8>>,
    pub wrote: Wrote,
    /// The file as it is, `None` for no file
    pub current: Option<Vec<u8>>,
    /// Its blob before the write, for an agent's credit
    pub found: Option<String>,
}

/// `write` up to its write: every refusal comes here
pub(super) fn plan_write(
    root: &Path,
    author: &Author,
    path: &str,
    text: String,
    base: Base,
    merge: Merge,
) -> Result<Planned, KiokuError> {
    let path = path.to_string();
    let file = resolve(root, &path)?;
    agent_edits::credit_outside_at(root, std::slice::from_ref(&path))?;
    let current = if file.is_file() {
        Some(std::fs::read(&file).map_err(|e| format!("Can't read {path}: {e}"))?)
    } else {
        None
    };
    let found = match (author, &current) {
        (Author::Agent { .. }, Some(bytes)) => Some(git::store_bytes(root, bytes)?),
        _ => None,
    };
    let base = match base {
        Base::New => None,
        Base::Text(text) => Some(text.into_bytes()),
        Base::Blob(id) => Some(git::read_blob_bytes(root, &id)?.ok_or_else(|| {
            KiokuError::invalid(format!("Unknown base {id:?}. Read {path} again."))
        })?),
    };
    let (content, wrote) = match (base, &current) {
        (None, None) => (text.into_bytes(), Wrote::Written),
        (None, Some(_)) => return Err(refused(author, ErrorKind::CreatedMeanwhile, &path)),
        (Some(_), None) => return Err(refused(author, ErrorKind::DeletedSinceRead, &path)),
        (Some(base), Some(current)) if *current == base => (text.into_bytes(), Wrote::Written),
        // Already what the write wants, whatever changed since its base
        (Some(_), Some(current)) if *current == text.as_bytes() => {
            (text.into_bytes(), Wrote::Unchanged)
        }
        (Some(base), Some(current)) => merged(root, author, &path, current, &base, &text, merge)?,
    };
    if current.as_deref() == Some(content.as_slice()) {
        return Ok(Planned {
            content: None,
            wrote: Wrote::Unchanged,
            current,
            found,
        });
    }
    check_config(root, author, &path, current.as_deref(), &content)?;
    return Ok(Planned {
        content: Some(content),
        wrote,
        current,
        found,
    });
}

/// Keeps the YAML files Kioku reads readable, see `check_format`. A `database.yaml` an agent writes must also add no
/// problem its reader would list, such as a view naming a property the database doesn't have, which it is refused with
/// so it can fix it. The person's editors make a view stale only through another change, such as a property's new type,
/// and the view then says so in its place.
pub(super) fn check_config(
    root: &Path,
    author: &Author,
    path: &str,
    current: Option<&[u8]>,
    content: &[u8],
) -> Result<(), KiokuError> {
    let current = current.map(String::from_utf8_lossy);
    let text = String::from_utf8_lossy(content);
    check_format(path, &text)?;
    let Some(folder) = database_of(path) else {
        return Ok(());
    };
    let added =
        definition::check(root, folder, current.as_deref(), &text).map_err(KiokuError::invalid)?;
    if let (Author::Agent { .. }, Some(first)) = (author, added.first()) {
        return Err(KiokuError::invalid(definition::refusal(path, first)));
    }
    return Ok(());
}

/// The check of `check_config` that needs the text alone: a `database.yaml` or `kioku.yaml` that doesn't read as YAML
/// is never written, nor a version this build doesn't know into `kioku.yaml`. A rename's rewrites are checked only
/// so, since they change names of folders that don't exist yet while it is worked out.
pub(super) fn check_format(path: &str, text: &str) -> Result<(), KiokuError> {
    if !is_database_file(path) && path != SETTINGS_FILE {
        return Ok(());
    }
    let holds = yaml::to_json(text).map_err(|error| {
        return KiokuError::invalid(format!(
            "{path} doesn't read as YAML ({error}), so it wasn't written"
        ));
    })?;
    if !matches!(holds, Value::Object(_) | Value::Null) {
        return Err(KiokuError::invalid(format!(
            "{path} holds keys such as `title:`, and this text has none, so it was not written"
        )));
    }
    if path == SETTINGS_FILE && versions::is_newer(text) {
        return Err(KiokuError::invalid(format!(
            "{path} names a version of the format, `{}:`, that this Kioku doesn't know, so it was not written",
            versions::KEY
        )));
    }
    return Ok(());
}

/// `text`, made from `base`, merged three ways with `current`, the file as it is now
pub(super) fn merged(
    root: &Path,
    author: &Author,
    path: &str,
    current: &[u8],
    base: &[u8],
    text: &str,
    merge: Merge,
) -> Result<(Vec<u8>, Wrote), KiokuError> {
    if merge == Merge::Never {
        return Err(refused(author, ErrorKind::ChangedSinceRead, path));
    }
    if let Some(text) = merged_by_parts(root, current, base, text)? {
        return Ok((text.into_bytes(), Wrote::Merged));
    }
    let (current_bytes, base_bytes) = (current, base);
    let current = git::store_bytes(root, current)?;
    let base = git::store_bytes(root, base)?;
    let proposed = git::store_bytes(root, text.as_bytes())?;
    if let Some(bytes) = agent_edits::merge(root, &current, &base, &proposed)? {
        return Ok((bytes, Wrote::Merged));
    }
    if let Some(text) = merged_yaml(path, current_bytes, base_bytes, text) {
        return Ok((text.into_bytes(), Wrote::Merged));
    }
    if merge == Merge::KeepNew {
        let bytes = agent_edits::merge_keeping_proposed(root, &current, &base, &proposed)?;
        return Ok((bytes, Wrote::Replaced));
    }
    return Err(refused(author, ErrorKind::ChangedSinceRead, path));
}

/// A YAML file's `text`, made from `base`, merged with `current` by entries where their lines touch, as a sync merges
/// two devices' YAML (`kioku_format::yaml_merge`), such as a view added here while another app added one. `None` for
/// another file, or where both changed the same entry or the result doesn't read as YAML.
fn merged_yaml(path: &str, current: &[u8], base: &[u8], text: &str) -> Option<String> {
    if !names::is_yaml(path) {
        return None;
    }
    let current = std::str::from_utf8(current).ok()?;
    let base = std::str::from_utf8(base).ok()?;
    let merged = kioku_format::yaml_merge::merge_mapping(base, current, text).ok()?;
    return yaml::to_json(&merged).is_ok().then_some(merged);
}

/// `merged` for a page whose frontmatter changed on one side only, such as by a retitle while its text was typed:
/// the frontmatter of the side that changed it, and the text merged on its own, so a new first line and a new
/// `title:` above it don't count as touching the same lines. `None` when both changed the frontmatter, or the texts
/// don't merge.
fn merged_by_parts(
    root: &Path,
    current: &[u8],
    base: &[u8],
    text: &str,
) -> Result<Option<String>, KiokuError> {
    let (Ok(current), Ok(base)) = (std::str::from_utf8(current), std::str::from_utf8(base)) else {
        return Ok(None);
    };
    let parts = |text: &str| -> (String, String) {
        return match frontmatter::split(text) {
            Some(split) => (
                format!("{}{}{}", split.open, split.yaml, split.close),
                split.body.to_string(),
            ),
            None => (String::new(), text.to_string()),
        };
    };
    // `split` reads past a byte order mark, which stays first
    let mark = |text: &str| {
        if text.starts_with('\u{feff}') {
            "\u{feff}"
        } else {
            ""
        }
    };
    let (current_head, current_body) = parts(current);
    let (base_head, base_body) = parts(base);
    let (proposed_head, proposed_body) = parts(text);
    let head = if proposed_head == base_head {
        current_head
    } else if current_head == base_head {
        proposed_head
    } else {
        return Ok(None);
    };
    let body = if current_body == base_body {
        proposed_body
    } else if proposed_body == base_body {
        current_body
    } else {
        let stored = |text: &str| git::store_bytes(root, text.as_bytes());
        let merged = agent_edits::merge(
            root,
            &stored(&current_body)?,
            &stored(&base_body)?,
            &stored(&proposed_body)?,
        )?;
        match merged.map(String::from_utf8) {
            Some(Ok(body)) => body,
            _ => return Ok(None),
        }
    };
    let mark = if head.is_empty() { "" } else { mark(text) };
    return Ok(Some(format!("{mark}{head}{body}")));
}

pub(super) fn add(
    root: &Path,
    folder: String,
    name: String,
    bytes: Vec<u8>,
) -> Result<Step, KiokuError> {
    let name = names::asset_name(&name, NameStyle::Slug);
    // A page or a settings file added this way would be read as one
    let extension = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
    if matches!(extension.as_deref(), Some("md" | "yaml" | "yml")) || name.starts_with('.') {
        return Err(KiokuError::invalid(format!(
            "{name} can't be added as a file. Import Markdown pages instead."
        )));
    }
    let path = free_path(root, folder.trim_matches('/'), &name, false);
    resolve(root, &path)?;
    files::write_bytes(root, &path, &bytes)?;
    return Ok(Step {
        done: Done::Added(path.clone()),
        touched: vec![Touched {
            path,
            found: None,
            record: true,
            kept: None,
            written: Some(bytes),
        }],
    });
}

/// The page of `Op::Create`: titled `title` in `folder`, at `at`, else named by its title under a free name. Its
/// links and its place in the folder's order are the op's next steps.
pub(super) fn create(
    root: &Path,
    author: &Author,
    folder: &str,
    title: &str,
    text: &str,
    at: Option<String>,
) -> Result<Step, KiokuError> {
    let folder = folder.trim_matches('/');
    let path = at.unwrap_or_else(|| {
        let words = shown::words_in(root, &format!("{folder}/"), title, Days::Written)
            .unwrap_or_else(|_| title::words_alone(title, Days::Written));
        let name = format!("{}.md", names::file_name(&words, NameStyle::Slug));
        return free_path(root, folder, &name, false);
    });
    let text = title::with_title(text, title, true)
        .map_err(|refusal| KiokuError::invalid(format_words::refusal(refusal, title)))?;
    let touched = write(root, author, path.clone(), text, Base::New, Merge::Refuse)?.touched;
    // It is the index's, a cache, so a failure makes the page all the same, and the index looks the time up instead
    if let Err(e) = index::created::made_now(root, std::slice::from_ref(&path)) {
        log::note(format_args!("Couldn't record when the page was made: {e}"));
    }
    return Ok(Step {
        done: Done::Added(path),
        touched,
    });
}

/// `Op::CreateDatabase`: a database titled `title` in `folder`, with a table view and `properties`, as `create` makes
/// a page
pub(super) fn create_database(
    root: &Path,
    author: &Author,
    folder: &str,
    title: &str,
    last_among: Option<Vec<String>>,
    properties: &[kioku_format::apps::ShapeProperty],
) -> Result<Step, KiokuError> {
    let folder = folder.trim_matches('/');
    let words = shown::words_in(root, folder, title, Days::Written)?;
    let path = free_path(
        root,
        folder,
        &names::file_name(&words, NameStyle::Slug),
        true,
    );
    let file = database_file(&path);
    let mut text = kioku_format::database::new_file(title);
    // Each property as the database's own Add property makes it, so a status starts with its options
    for property in properties {
        let edit = crate::modules::database::edit::DatabaseEdit::AddProperty {
            name: property.name.clone(),
            kind: property.kind,
            settings: std::collections::BTreeMap::new(),
        };
        text = crate::modules::database::edit::in_file(&text, &path, &Default::default(), &edit)
            .map_err(KiokuError::invalid)?;
    }
    let mut touched = write(root, author, file, text, Base::New, Merge::Refuse)?.touched;
    if let Some(others) = last_among {
        touched.extend(put_last(
            root,
            author,
            folder,
            others,
            names::name_of(&path),
        ));
    }
    return Ok(Step {
        done: Done::Added(path),
        touched,
    });
}

#[cfg(test)]
mod tests {
    use crate::modules::pages::commands::write_text;
    use crate::modules::testing::{credits_of, origin_of, outside_only, read, workspace};

    #[test]
    fn a_yaml_write_merges_by_entries_with_an_outside_change_of_the_same_lines() {
        let (dir, root) = workspace();
        let path = "Goals/database.yaml";
        let base = format!(
            "{}views:\n  - name: Table\n    type: table\n",
            read(&dir, path)
        );
        write_text(
            root.clone(),
            path.into(),
            base.clone(),
            Some(read(&dir, path)),
        )
        .unwrap();
        // Another app adds a view at the end, and the window adds another from the text it read before
        let board = "  - name: Board\n    type: board\n";
        std::fs::write(dir.path().join(path), format!("{base}{board}")).unwrap();
        let list = "  - name: List\n    type: list\n";

        let wrote = write_text(
            root.clone(),
            path.into(),
            format!("{base}{list}"),
            Some(base.clone()),
        );

        assert_eq!(wrote, Ok(crate::modules::pages::apply::Wrote::Merged));
        let merged = read(&dir, path);
        assert!(merged.starts_with(&base), "{merged}");
        assert!(merged.contains(board) && merged.contains(list), "{merged}");
        assert_eq!(credits_of(&root, path), outside_only());
    }

    #[test]
    fn a_new_database_reads_as_one_with_a_table_view_and_takes_a_title() {
        use crate::modules::database::commands::read_database;
        use crate::modules::pages::commands::{create_database, retitle_page};
        let (dir, root) = workspace();
        // Inside a page, in its folder of subpages, and under a free name
        let first = create_database(root.clone(), "Journal".into(), "".into(), None)
            .unwrap()
            .answer
            .path;
        let second = create_database(root.clone(), "Journal".into(), "".into(), None)
            .unwrap()
            .answer
            .path;
        assert_eq!(first, "Journal/untitled");
        assert_eq!(second, "Journal/untitled-2");
        let database = read_database(root.clone(), first.clone()).unwrap();
        assert!(database.properties.is_empty());
        assert_eq!(database.views.len(), 1);
        assert_eq!(database.views[0].name, "Table");
        assert!(database.diagnostics.is_empty());
        assert_eq!(
            origin_of(&root, "Journal/untitled/database.yaml"),
            Some(crate::modules::files::trust::Origin::You)
        );
        assert_eq!(
            read(&dir, "Journal/untitled/database.yaml"),
            "title: \"\"\nviews:\n  - name: Table\n    type: table\n"
        );
        // Its title goes into its file and renames the folder and the link line that names it, and the title it has
        // leaves it as it is
        let journal = read(&dir, "Journal.md");
        let linked = format!("{journal}\n[[Journal/untitled]]\n");
        write_text(
            root.clone(),
            "Journal.md".into(),
            linked,
            Some(journal.clone()),
        )
        .unwrap();
        let renamed = retitle_page(root.clone(), first, "Reading list".into(), None).unwrap();
        assert_eq!(renamed.path, "Journal/reading-list");
        assert_eq!(
            read(&dir, "Journal.md"),
            format!("{journal}\n[[Journal/reading-list]]\n")
        );
        assert!(
            read(&dir, "Journal/reading-list/database.yaml").starts_with("title: Reading list\n")
        );
        let moved = read_database(root.clone(), renamed.answer.path).unwrap();
        assert_eq!(moved.views[0].name, "Table");
        let kept = retitle_page(root.clone(), second.clone(), "".into(), None).unwrap();
        assert_eq!(kept.path, second);
        // A plain folder isn't retitled
        std::fs::create_dir(dir.path().join("Plain")).unwrap();
        assert!(retitle_page(root, "Plain".into(), "Other".into(), None).is_err());
    }
}
