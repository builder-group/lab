//! The names the workspace format gives its own files and folders, see `docs/workspace-format.md`. The window gets
//! them as constants of the same names.

/// A folder holding this file is a database, and the file its title, properties, views and templates' settings
pub const DATABASE_FILE: &str = "database.yaml";

/// The workspace's settings at its root, such as `favorites:`, and the workspace's format version
pub const SETTINGS_FILE: &str = "kioku.yaml";

/// Files at the workspace's root that are for its tools, such as agents' instructions, rather than pages people
/// browse: the sidebar doesn't list them
pub const HIDDEN_AT_ROOT: [&str; 3] = ["AGENTS.md", "README.md", "CLAUDE.md"];

/// A database's templates are the pages in this folder inside it, `trips/_templates/`. The name is reserved: no slug
/// starts with `_`, so it never clashes with a row, and it moves with its database.
pub const TEMPLATE_FOLDER: &str = "_templates";

/// The folder of the templates of the database in `database`
pub fn template_folder(database: &str) -> String {
    return crate::names::join(database, TEMPLATE_FOLDER);
}

/// The database whose template `path` is, `trips` for `trips/_templates/daily.md`; `None` for any other path
pub fn template_database(path: &str) -> Option<&str> {
    let folder = crate::names::parent(path);
    let database = folder.strip_suffix(TEMPLATE_FOLDER)?;
    return match database {
        "" => None,
        database => database
            .strip_suffix('/')
            .filter(|_| crate::names::is_page(path)),
    };
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_template_lives_in_its_databases_templates_folder() {
        assert_eq!(
            super::template_folder("trips/packing"),
            "trips/packing/_templates"
        );
        assert_eq!(
            super::template_database("trips/_templates/daily.md"),
            Some("trips")
        );
        assert_eq!(super::template_database("_templates/daily.md"), None);
        assert_eq!(super::template_database("trips/_templates/photo.png"), None);
        assert_eq!(super::template_database("trips/daily.md"), None);
    }
}
