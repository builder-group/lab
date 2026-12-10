//! What Home shows of a workspace this device remembers, open or not: its name, when it was last edited, and pages
//! as cards show them. It reads the folder's files and git's record of its versions, no index and no lock, and it
//! writes nothing, so reading a workspace never sets it up or marks it opened (`environment::workspace::opened`).
//! When something was edited is the page header's rule, `history::commands::last_edit_in`, so Home and the page say
//! the same, a copy or a pull that resets files' times included; a folder git can't read counts by its files' times.
//! Paths resolve inside the folder and never into hidden files, as every read the window names does.

use crate::modules::database::definition;
use crate::modules::files::{self, FileKind};
use crate::modules::history::commands::last_edit_in;
use crate::modules::pages::settings;
use chrono::NaiveDate;
use kioku_format::frontmatter;
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::media::Icon;
use kioku_format::names::{self, database_file};
use kioku_format::title::{self, Days};
use serde::Serialize;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

/// A workspace as Home shows it
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGlimpse {
    /// `name:` in its `kioku.yaml`, else its folder's name
    pub name: String,
    /// When it was last edited, as the page header says it, in milliseconds since 1970, `None` without a page
    pub edited: Option<f64>,
    /// The pages asked for that are there, in the order asked
    pub pages: Vec<PageCard>,
    /// The page edited last, for a preview when none of the pages asked for is there
    pub latest: Option<PageCard>,
}

/// A page or database as a card shows it
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PageCard {
    /// The page's path, or the database's folder
    pub path: String,
    /// Whether it shows as a database: one, or the page that introduces one, `Daily.md` beside `Daily/`
    pub is_database: bool,
    /// Its title in words for the reader's day, `""` for an untitled page
    pub title: String,
    /// Its own icon, else the one of what is one with it: the database a page introduces, or the page introducing one
    pub icon: Option<Icon>,
    /// The titles of the pages, databases and folders above it, outermost first
    pub crumbs: Vec<String>,
    /// When it was last edited, as the page header says it, in milliseconds since 1970
    pub edited: Option<f64>,
}

/// The glimpse of the workspace in `folder` with the cards of `pages`, titles in words for `today`
pub fn glimpse(
    folder: &Path,
    pages: &[String],
    today: NaiveDate,
) -> Result<WorkspaceGlimpse, String> {
    let days = Days::Shown { today };
    let cards = pages
        .iter()
        .filter_map(|path| card(folder, path, days))
        .collect();
    let _latest = crate::common::timing::lap("glimpse: latest page");
    let latest = latest_page(folder)?;
    // The workspace's own last edit, the newest change not in a version yet, else its last version
    let edited = last_edited(folder, ".").or_else(|| latest.as_ref().and_then(|(_, time)| *time));
    return Ok(WorkspaceGlimpse {
        name: name(folder),
        edited,
        pages: cards,
        latest: latest.and_then(|(path, _)| card(folder, &path, days)),
    });
}

/// `name:` of the folder's `kioku.yaml`, else the folder's own name
fn name(folder: &Path) -> String {
    let named = files::read(folder, SETTINGS_FILE)
        .ok()
        .and_then(|text| settings::read(&text).name)
        .filter(|name| !name.trim().is_empty());
    return named.unwrap_or_else(|| {
        folder.file_name().map_or_else(
            || folder.display().to_string(),
            |n| n.to_string_lossy().to_string(),
        )
    });
}

/// The page or database edited last, by its file's time, with that time; templates and the hidden files at the
/// top, such as `AGENTS.md`, don't count
fn latest_page(folder: &Path) -> Result<Option<(String, Option<f64>)>, String> {
    let mut latest: Option<(String, Option<f64>)> = None;
    for entry in files::list(folder)? {
        let file = match entry.kind {
            FileKind::Page if !entry.is_hidden && entry.template_of.is_none() => entry.path.clone(),
            FileKind::Database => database_file(&entry.path),
            _ => continue,
        };
        // The listing holds no links and nothing hidden, so its paths need no `resolve_shown`, whose checks for a
        // path the window names would cost more than the time it reads, file after file
        let time = modified(&folder.join(&file));
        if latest.as_ref().is_none_or(|(_, newest)| time > *newest) {
            latest = Some((entry.path, time));
        }
    }
    return Ok(latest);
}

/// The card of the page or database at `path`, `None` when it isn't there
fn card(folder: &Path, path: &str, days: Days) -> Option<PageCard> {
    let crumbs = names_above(folder, path, days);
    if let Some((title, icon)) = database(folder, path, days) {
        return Some(PageCard {
            path: path.to_string(),
            is_database: true,
            title,
            icon: icon.or_else(|| page_icon(&read(folder, &beside(path, true)?)?)),
            crumbs,
            edited: last_edited(folder, path).or_else(|| edited(folder, &database_file(path))),
        });
    }
    if !names::is_page(path) {
        return None;
    }
    let text = read(folder, path)?;
    let introduced =
        beside(path, false).and_then(|database_at| database(folder, &database_at, days));
    return Some(PageCard {
        path: path.to_string(),
        is_database: introduced.is_some(),
        title: title::read(path, &text).words(days),
        icon: page_icon(&text).or_else(|| introduced.and_then(|(_, icon)| icon)),
        crumbs,
        edited: last_edited(folder, path).or_else(|| edited(folder, path)),
    });
}

/// The names of the folders above `path`, as a breadcrumb shows them: a database's title, the title of the page
/// whose subpages a folder holds, else the folder's name
fn names_above(folder: &Path, path: &str, days: Days) -> Vec<String> {
    let parts: Vec<&str> = path.split('/').collect();
    return (1..parts.len())
        .map(|end| {
            let above = parts[..end].join("/");
            if let Some((title, _)) = database(folder, &above, days) {
                return title;
            }
            let page = format!("{above}.md");
            return read(folder, &page)
                .map(|text| title::read(&page, &text).words(days))
                .unwrap_or_else(|| names::name_of(&above).to_string());
        })
        .collect();
}

/// The folder named as the page at `path`, or the page named as the folder there, there or not
fn beside(path: &str, is_dir: bool) -> Option<String> {
    return names::companion(names::name_of(path), is_dir)
        .map(|name| names::join(names::parent(path), &name));
}

/// The `icon:` of a page's `text`
fn page_icon(text: &str) -> Option<Icon> {
    let (properties, _) = frontmatter::parse(text);
    return properties
        .get("icon")
        .and_then(|value| value.as_str())
        .and_then(Icon::read);
}

/// The title in words by `days` and the icon of the database in the folder `path`, `None` when it holds none
fn database(folder: &Path, path: &str, days: Days) -> Option<(String, Option<Icon>)> {
    let text = read(folder, &database_file(path))?;
    let definition = definition::parse(&text);
    let title = definition
        .title
        .map(|written| title::words_alone(&written, days))
        .filter(|title| !title.trim().is_empty())
        .unwrap_or_else(|| names::name_of(path).to_string());
    return Some((title, definition.icon.as_deref().and_then(Icon::read)));
}

/// The text of the file at `path`, `None` when it isn't there, hidden or outside the folder
fn read(folder: &Path, path: &str) -> Option<String> {
    let full = files::resolve_shown(folder, path).ok()?;
    return fs::read_to_string(full).ok();
}

/// When `path`, or the whole folder for `.`, was last edited as the page header says it, in milliseconds since 1970,
/// `None` where git can't say, such as in a folder that isn't a repository
fn last_edited(folder: &Path, path: &str) -> Option<f64> {
    let edit = last_edit_in(folder, path).ok()??;
    return Some(edit.time as f64 * 1000.0);
}

/// When the file at `path` last changed, in milliseconds since 1970
fn edited(folder: &Path, path: &str) -> Option<f64> {
    return modified(&files::resolve_shown(folder, path).ok()?);
}

/// When the file at `full` last changed, in milliseconds since 1970
fn modified(full: &Path) -> Option<f64> {
    let modified = fs::metadata(full).ok()?.modified().ok()?;
    return Some(modified.duration_since(UNIX_EPOCH).ok()?.as_millis() as f64);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, path: &str, text: &str) {
        let full = root.join(path);
        fs::create_dir_all(full.parent().unwrap()).unwrap();
        fs::write(full, text).unwrap();
    }

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 5).unwrap()
    }

    #[test]
    fn a_page_shows_its_title_icon_and_breadcrumb() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(root, "kioku.yaml", "name: Garden\n");
        write(root, "Trips.md", "---\ntitle: Trips\n---\n");
        write(
            root,
            "Trips/Kyoto.md",
            "---\ntitle: Kyoto on @2026-12-05\nicon: 🍵\n---\nTea in the morning.\n\n- Temples\n",
        );
        write(
            root,
            "Books/database.yaml",
            "title: Reading list\nicon: 📚\n",
        );
        write(
            root,
            "Books/Piranesi.md",
            "---\ntitle: Piranesi\n---\nA house of halls.\n",
        );

        let glimpse = glimpse(
            root,
            &[
                "Trips/Kyoto.md".to_string(),
                "Gone.md".to_string(),
                "Books".to_string(),
                "Books/Piranesi.md".to_string(),
                "../outside.md".to_string(),
            ],
            today(),
        )
        .unwrap();

        assert_eq!(glimpse.name, "Garden");
        let paths: Vec<&str> = glimpse.pages.iter().map(|p| p.path.as_str()).collect();
        assert_eq!(paths, ["Trips/Kyoto.md", "Books", "Books/Piranesi.md"]);
        let kyoto = &glimpse.pages[0];
        assert_eq!(kyoto.title, "Kyoto on Today");
        assert_eq!(kyoto.icon.as_ref().map(|i| i.value.as_str()), Some("🍵"));
        assert_eq!(kyoto.crumbs, ["Trips"]);
        assert!(kyoto.edited.is_some());
        let books = &glimpse.pages[1];
        assert!(books.is_database);
        assert_eq!(books.title, "Reading list");
        assert_eq!(glimpse.pages[2].crumbs, ["Reading list"]);
    }

    #[test]
    fn the_page_that_introduces_a_database_shows_the_databases_icon_unless_it_has_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(root, "Daily.md", "---\ntitle: Daily\n---\n");
        write(root, "Daily/database.yaml", "icon: ☀️\n");
        write(root, "Weekly.md", "---\ntitle: Weekly\nicon: 📅\n---\n");
        write(root, "Weekly/database.yaml", "icon: ☀️\n");
        write(root, "Trips.md", "---\ntitle: Trips\n---\n");
        write(root, "Trips/Kyoto.md", "Tea.\n");

        let pages = ["Daily.md", "Weekly.md", "Weekly", "Trips.md"].map(String::from);
        let glimpse = glimpse(root, &pages, today()).unwrap();

        let shown: Vec<(Option<&str>, bool)> = glimpse
            .pages
            .iter()
            .map(|page| {
                (
                    page.icon.as_ref().map(|i| i.value.as_str()),
                    page.is_database,
                )
            })
            .collect();
        assert_eq!(
            shown,
            [
                (Some("☀️"), true),
                (Some("📅"), true),
                (Some("☀️"), true),
                (None, false)
            ]
        );
    }

    #[test]
    fn the_latest_page_is_the_one_edited_last_and_a_folder_names_the_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Notes");
        write(&root, "AGENTS.md", "# Guide\n");
        write(&root, "Older.md", "Old\n");
        write(&root, "Newer.md", "New\n");
        let older = fs::File::options()
            .write(true)
            .open(root.join("Older.md"))
            .unwrap();
        older
            .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(3600))
            .unwrap();

        let glimpse = glimpse(&root, &[], today()).unwrap();

        assert_eq!(glimpse.name, "Notes");
        assert!(glimpse.pages.is_empty());
        let latest = glimpse.latest.unwrap();
        assert_eq!(latest.path, "Newer.md");
        assert_eq!(glimpse.edited, latest.edited);
    }

    #[test]
    fn a_card_says_when_its_page_was_edited_as_the_page_header_does_whatever_its_files_time() {
        use crate::modules::history::commands::last_edit;
        use crate::modules::testing::{save_version, workspace};
        let (dir, root) = workspace();
        save_version(root.clone(), vec!["Journal.md".into()], "Journal".into()).unwrap();
        // A copy of the folder, a checkout or a pull, which gives the file a new time without editing it
        let journal = fs::File::options()
            .write(true)
            .open(dir.path().join("Journal.md"))
            .unwrap();
        journal
            .set_modified(std::time::SystemTime::now() + std::time::Duration::from_secs(3600))
            .unwrap();

        let glimpse = glimpse(dir.path(), &["Journal.md".to_string()], today()).unwrap();

        let header = last_edit(root, "Journal.md".into()).unwrap().unwrap();
        assert_eq!(glimpse.pages[0].edited, Some(header.time as f64 * 1000.0));
    }

    #[test]
    fn reading_a_workspace_writes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(root, "Page.md", "Text\n");

        glimpse(root, &["Page.md".to_string()], today()).unwrap();

        let mut names: Vec<String> = fs::read_dir(root)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        names.sort();
        assert_eq!(names, ["Page.md"]);
    }
}
