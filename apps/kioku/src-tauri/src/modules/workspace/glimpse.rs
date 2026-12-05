//! What Home shows of a workspace this device remembers, open or not: its name, when it was last edited, and pages
//! as cards show them. It reads the folder's files and nothing else: no index, no lock and no git, and it writes
//! nothing, so reading a workspace never sets it up or marks it opened (`environment::workspace::opened`). Paths
//! resolve inside the folder and never into hidden files, as every read the window names does.

use crate::modules::database::definition;
use crate::modules::files::{self, FileKind};
use crate::modules::pages::{blocks, settings};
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
    /// When a page or database in it last changed, in milliseconds since 1970, `None` without one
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
    pub is_database: bool,
    /// Its title in words for the reader's day, `""` for an untitled page
    pub title: String,
    pub icon: Option<Icon>,
    /// The titles of the pages, databases and folders above it, outermost first
    pub crumbs: Vec<String>,
    /// When its file last changed, in milliseconds since 1970
    pub edited: Option<f64>,
    /// Its first lines of text, none for a database
    pub lines: Vec<String>,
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
    return Ok(WorkspaceGlimpse {
        name: name(folder),
        edited: latest.as_ref().and_then(|(_, time)| *time),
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
    if let Some((title, icon)) = database(folder, path) {
        return Some(PageCard {
            path: path.to_string(),
            is_database: true,
            title,
            icon,
            crumbs,
            edited: edited(folder, &database_file(path)),
            lines: Vec::new(),
        });
    }
    if !names::is_page(path) {
        return None;
    }
    let text = read(folder, path)?;
    let (properties, _) = frontmatter::parse(&text);
    return Some(PageCard {
        path: path.to_string(),
        is_database: false,
        title: title::read(path, &text).words(days),
        icon: properties
            .get("icon")
            .and_then(|value| value.as_str())
            .and_then(Icon::read),
        crumbs,
        edited: edited(folder, path),
        lines: blocks::page_lines(&text),
    });
}

/// The names of the folders above `path`, as a breadcrumb shows them: a database's title, the title of the page
/// whose subpages a folder holds, else the folder's name
fn names_above(folder: &Path, path: &str, days: Days) -> Vec<String> {
    let parts: Vec<&str> = path.split('/').collect();
    return (1..parts.len())
        .map(|end| {
            let above = parts[..end].join("/");
            if let Some((title, _)) = database(folder, &above) {
                return title;
            }
            let page = format!("{above}.md");
            return read(folder, &page)
                .map(|text| title::read(&page, &text).words(days))
                .unwrap_or_else(|| names::name_of(&above).to_string());
        })
        .collect();
}

/// The title and icon of the database in the folder `path`, `None` when it holds none
fn database(folder: &Path, path: &str) -> Option<(String, Option<Icon>)> {
    let text = read(folder, &database_file(path))?;
    let definition = definition::parse(&text);
    let title = definition
        .title
        .filter(|title| !title.trim().is_empty())
        .unwrap_or_else(|| names::name_of(path).to_string());
    return Some((title, definition.icon.as_deref().and_then(Icon::read)));
}

/// The text of the file at `path`, `None` when it isn't there, hidden or outside the folder
fn read(folder: &Path, path: &str) -> Option<String> {
    let full = files::resolve_shown(folder, path).ok()?;
    return fs::read_to_string(full).ok();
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
    fn a_page_shows_its_title_icon_breadcrumb_and_first_lines() {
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
        assert_eq!(kyoto.lines, ["Tea in the morning.", "Temples"]);
        assert!(kyoto.edited.is_some());
        let books = &glimpse.pages[1];
        assert!(books.is_database);
        assert_eq!(books.title, "Reading list");
        assert_eq!(glimpse.pages[2].crumbs, ["Reading list"]);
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
