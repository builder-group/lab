//! What the sidebar, tabs, links and ⌘K show of every page and database by path: its title and its icon, pages'
//! from the index and databases' from their `database.yaml`, so one call answers for both. A title shows as its
//! words (`kioku_format::title::words`): its date mentions in words for the day, Today or Dec 3, 2026, and its page
//! links as the titles of the pages they name.

use crate::modules::database::schema::Schemas;
use crate::modules::index;
use crate::modules::pages::resolve::IndexPages;
use chrono::{Local, NaiveDate};
use kioku_format::links::{resolve, Resolved};
use kioku_format::media::Icon;
use kioku_format::title::{self, Days};
use rusqlite::Connection;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

/// Titles by path, in words with their days as written, as the sidebar orders them: every page's, and every
/// database's keyed by its folder
pub fn titles(conn: &Connection, root: &Path) -> Result<HashMap<String, String>, String> {
    let mut titles = index::titles(conn)?;
    for (folder, schema) in Schemas::load(root)?.databases {
        let title = index::title_words(conn, &folder, &schema.written_title);
        titles.insert(folder, title);
    }
    return Ok(titles);
}

/// `titles` of the pages and databases right in `folders`, for a list of a few folders
pub fn titles_in(
    conn: &Connection,
    root: &Path,
    folders: &[&str],
) -> Result<HashMap<String, String>, String> {
    let mut titles = index::titles_in(conn, folders)?;
    for (folder, schema) in Schemas::load(root)?.databases {
        if folders.contains(&kioku_format::names::parent(&folder)) {
            let title = index::title_words(conn, &folder, &schema.written_title);
            titles.insert(folder, title);
        }
    }
    return Ok(titles);
}

/// The titles of every page and database, as the window names them
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PageTitles {
    /// Each title in words as they show on `today`, by path, a database's by its folder: a date mention as Today or
    /// "Dec 3, 2026", a page link as its page's title, `""` for an untitled page
    pub shown: HashMap<String, String>,
    /// Each title as its page or database writes it, by path, where it isn't its words as shown
    pub written: HashMap<String, WrittenTitle>,
}

/// A title as its page or database writes it, for where it is edited and for a rename's Undo, which gives it back
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WrittenTitle {
    /// What `title:` holds
    pub title: String,
    /// Its inline nodes, text, date mentions and page links, as JSON of `kioku_markdown::Inline`s, see
    /// `kioku_format::title::parts`
    pub parts: String,
}

impl PageTitles {
    /// Takes the title of the page or database at `path`, `written` in its file and `shown` in words
    fn take(&mut self, path: &str, written: String, shown: String) {
        if shown != written {
            let parts = serde_json::to_string(&title::parts(&written)).unwrap_or_default();
            let title = WrittenTitle {
                title: written,
                parts,
            };
            self.written.insert(path.to_string(), title);
        }
        self.shown.insert(path.to_string(), shown);
    }
}

/// The titles and icons of some pages and databases, as `PageTitles` and `icons` give them, such as those a write
/// made or moved, which the window lists from its answer
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Names {
    pub titles: PageTitles,
    pub icons: HashMap<String, Icon>,
}

/// The titles and icons of the pages and databases at `paths`, for `today`; other paths are left out
pub fn names_of(
    conn: &Connection,
    root: &Path,
    paths: &[&str],
    today: NaiveDate,
) -> Result<Names, String> {
    let schemas = Schemas::load(root)?;
    let mut names = Names::default();
    for &path in paths {
        if let Some(schema) = schemas.get(path) {
            let written = schema.written_title.clone();
            let shown = words(conn, &schemas, path, &written, Days::Shown { today });
            names.titles.take(path, written, shown);
            if let Some(icon) = schema.icon.as_deref().and_then(Icon::read) {
                names.icons.insert(path.to_string(), icon);
            }
            continue;
        }
        let Some((written, icon)) = index::name_of(conn, path)? else {
            continue;
        };
        let shown = words(conn, &schemas, path, &written, Days::Shown { today });
        names.titles.take(path, written, shown);
        if let Some(icon) = icon.as_deref().and_then(Icon::read) {
            names.icons.insert(path.to_string(), icon);
        }
    }
    return Ok(names);
}

/// Every page's and database's title, see `PageTitles`
pub fn page_titles(conn: &Connection, root: &Path, today: NaiveDate) -> Result<PageTitles, String> {
    let mut titles = PageTitles {
        shown: titles(conn, root)?,
        written: HashMap::new(),
    };
    let schemas = Schemas::load(root)?;
    for (path, written) in index::written_titles(conn)? {
        let shown = words(conn, &schemas, &path, &written, Days::Shown { today });
        titles.take(&path, written, shown);
    }
    for (folder, schema) in &schemas.databases {
        let written = schema.written_title.clone();
        let shown = words(conn, &schemas, folder, &written, Days::Shown { today });
        titles.take(folder, written, shown);
    }
    return Ok(titles);
}

/// The words of `written`, the title of the page or database at `from`, by `days`, its links read as the titles of the pages they
/// name in the index, each read with its own links alone
pub fn words(
    conn: &Connection,
    schemas: &Schemas,
    from: &str,
    written: &str,
    days: Days,
) -> String {
    if title::link_targets(written).is_empty() {
        return title::words_alone(written, days);
    }
    let pages = IndexPages::new(conn, schemas);
    return title::words(written, days, |target| {
        let Resolved::Page(path) = resolve(&pages, from, target) else {
            return None;
        };
        if let Some(schema) = schemas.get(&path) {
            return Some(title::words_alone(&schema.written_title, days));
        }
        return index::written_title(conn, &path)
            .ok()
            .flatten()
            .map(|linked| title::words_alone(&linked, days));
    });
}

/// [`words`] with the workspace's index, which it brings up to date first
pub fn words_in(root: &Path, from: &str, written: &str, days: Days) -> Result<String, String> {
    if title::link_targets(written).is_empty() {
        return Ok(title::words_alone(written, days));
    }
    let schemas = Schemas::load(root)?;
    return index::read(root, index::Scope::All, |conn| {
        return Ok(words(conn, &schemas, from, written, days));
    });
}

/// The reader's day, which shows a title's mentions as Today, Tomorrow or Yesterday
pub fn today() -> Days {
    return Days::Shown {
        today: Local::now().date_naive(),
    };
}

/// Icons by path: every page's, and every database's keyed by its folder, each an emoji or a file
pub fn icons(conn: &Connection, root: &Path) -> Result<HashMap<String, Icon>, String> {
    let mut icons = index::icons(conn)?;
    for (folder, schema) in Schemas::load(root)?.databases {
        if let Some(icon) = schema.icon.as_deref().and_then(Icon::read) {
            icons.insert(folder, icon);
        }
    }
    return Ok(icons);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(root: &Path, path: &str, text: &str) {
        let full = root.join(path);
        fs::create_dir_all(full.parent().unwrap()).unwrap();
        fs::write(full, text).unwrap();
    }

    #[test]
    fn icons_and_titles_come_from_frontmatter_and_database_files() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join(".git")).unwrap();
        write(dir.path(), "Trips.md", "---\nicon: 🧭\n---\nWhere next\n");
        write(dir.path(), "Notes.md", "---\nicon: ''\n---\n");
        write(dir.path(), "Kyoto.md", "---\nicon: Kyoto/tea.png\n---\n");
        write(
            dir.path(),
            "Books/database.yaml",
            "title: Library\nicon: 📚\nproperties:\n  - name: Status\n    type: select\n",
        );
        write(dir.path(), "Books/Piranesi.md", "---\nStatus: Done\n---\n");
        let mut conn = index::open(dir.path()).unwrap();

        index::refresh(&mut conn, dir.path(), None).unwrap();

        let icons = icons(&conn, dir.path()).unwrap();
        let titles = titles(&conn, dir.path()).unwrap();

        assert_eq!(icons.get("Trips.md"), Icon::read("🧭").as_ref());
        assert_eq!(icons.get("Books"), Icon::read("📚").as_ref());
        assert!(!icons["Trips.md"].is_file);
        assert!(icons["Kyoto.md"].is_file);
        assert!(!icons.contains_key("Notes.md"));
        assert!(!icons.contains_key("Books/Piranesi.md"));
        assert_eq!(titles["Books"], "Library");
        assert_eq!(titles["Books/Piranesi.md"], "Piranesi");
    }
}
