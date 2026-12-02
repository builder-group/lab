//! What the sidebar, tabs, links and ⌘K show of every page and database by path: its title and its icon, pages'
//! from the index and databases' from their `database.yaml`, so one call answers for both.

use crate::modules::database::schema::Schemas;
use crate::modules::index;
use kioku_format::media::Icon;
use rusqlite::Connection;
use std::collections::HashMap;
use std::path::Path;

/// Titles by path: every page's, and every database's keyed by its folder
pub fn titles(conn: &mut Connection, root: &Path) -> Result<HashMap<String, String>, String> {
    let mut titles = index::titles(conn, root)?;
    for (folder, schema) in Schemas::load(root)?.databases {
        titles.insert(folder, schema.title);
    }
    return Ok(titles);
}

/// Icons by path: every page's, and every database's keyed by its folder, each an emoji or a file
pub fn icons(conn: &mut Connection, root: &Path) -> Result<HashMap<String, Icon>, String> {
    let mut icons = index::icons(conn, root)?;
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

        let icons = icons(&mut conn, dir.path()).unwrap();
        let titles = titles(&mut conn, dir.path()).unwrap();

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
