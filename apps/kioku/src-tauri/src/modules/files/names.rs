//! Names on disk. How files are named is `kioku_format::names`; this adds what needs to read a folder.

use kioku_format::names::{database_file, fold, free_name, join};
use std::collections::HashSet;
use std::path::Path;

/// Whether `folder` on disk is a database: it holds a `database.yaml`, and isn't the top level
pub fn is_database(root: &Path, folder: &str) -> bool {
    return !folder.is_empty() && root.join(database_file(folder)).is_file();
}

/// A free path in `folder` on disk for `name`, a file or, with `is_dir`, a folder, see `free_name`
pub fn free_path(root: &Path, folder: &str, name: &str, is_dir: bool) -> String {
    let taken = taken_in(root, folder);
    return join(folder, &free_name(name, is_dir, |key| taken.contains(key)));
}

/// The names of what is in `folder` on disk, folded, hidden files included. Empty for a folder that isn't there.
pub fn taken_in(root: &Path, folder: &str) -> HashSet<String> {
    let Ok(entries) = std::fs::read_dir(root.join(folder)) else {
        return HashSet::new();
    };
    return entries
        .flatten()
        .map(|entry| fold(&entry.file_name().to_string_lossy()))
        .collect();
}

#[cfg(test)]
mod tests {
    use crate::modules::agents::mcp::{self, CreatePageArgs};
    use crate::modules::import::import_notion;
    use crate::modules::pages::apply::Author;
    use crate::modules::pages::commands::create_page;
    use crate::modules::templates::{self, FromTemplate};
    use crate::modules::testing::{agent, write_text};
    use std::fs;

    /// Titles and the one name every writer gives them, in a folder that has `Café.md`
    fn titles() -> Vec<(String, String)> {
        let long = "é".repeat(150);
        return [
            ("Ame\u{301}lie", "Amélie"),
            ("Tab\there\u{7}bell", "Tab here bell"),
            ("Q1/Q2 plan", "Q1\u{2215}Q2 plan"),
            ("Plan: Q4?", "Plan\u{A789} Q4"),
            ("..[[Draft]] #1", "Draft 1"),
            (long.as_str(), &"é".repeat(100)),
            ("cafe", "cafe 2"),
        ]
        .into_iter()
        .map(|(title, name)| (title.to_string(), name.to_string()))
        .collect();
    }

    fn workspace() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::environment::workspace::init(dir.path()).unwrap();
        let write = |path: &str, text: &str| write_text(root.clone(), path.into(), text.into());
        write("Notes/database.yaml", "properties: []\n").unwrap();
        write("Notes/Café.md", "x\n").unwrap();
        write("Templates/Notes/Idea.md", "An idea\n").unwrap();
        return (dir, root);
    }

    #[test]
    fn every_writer_names_a_page_for_its_title_the_same_way() {
        // The window's New and Duplicate
        let (_dir, root) = workspace();
        for (title, name) in titles() {
            let made =
                create_page(root.clone(), "Notes".into(), title, String::new(), None).unwrap();
            assert_eq!(made, format!("Notes/{name}.md"));
        }

        // A template's row
        let (dir, _root) = workspace();
        for (title, name) in titles() {
            let args = FromTemplate {
                database: "Notes".into(),
                template: Some("Idea".into()),
                title: Some(title),
                ..FromTemplate::default()
            };
            let today = chrono::NaiveDate::from_ymd_opt(2026, 11, 29).unwrap();
            let made = templates::create_from_template(dir.path(), &Author::You, args, today);
            assert_eq!(made.unwrap().path, format!("Notes/{name}.md"));
        }

        // An agent's page in a database, which is refused a title the database has rather than given ` 2`
        let (dir, _root) = workspace();
        for (title, name) in titles() {
            let args = CreatePageArgs {
                path: None,
                database: Some("Notes".into()),
                title: Some(title),
                properties: None,
                body: None,
                reason: "Add it".into(),
                summary: None,
            };
            let made = mcp::create_page(dir.path(), &agent("s1"), args);
            if name == "cafe 2" {
                assert!(made
                    .unwrap_err()
                    .contains("Notes already has a page called Café"));
            } else {
                made.unwrap();
                assert!(
                    dir.path().join(format!("Notes/{name}.md")).is_file(),
                    "{name}"
                );
            }
        }
        // A title with `/` stays in the database rather than making a folder
        assert!(!dir.path().join("Notes/Q1").exists());

        // The Notion import, which reads a page's title from its `# ` line
        let (dir, _root) = workspace();
        let export = tempfile::tempdir().unwrap();
        for (i, (title, _)) in titles().iter().enumerate() {
            let file = export.path().join(format!("Page {i} 2b{i:030}.md"));
            fs::write(file, format!("# {title}\n\nText\n")).unwrap();
        }
        fs::rename(dir.path().join("Notes/Café.md"), dir.path().join("Café.md")).unwrap();
        import_notion(dir.path(), export.path(), &|_| {}).unwrap();
        for (_, name) in titles() {
            assert!(dir.path().join(format!("{name}.md")).is_file(), "{name}");
        }
    }
}
