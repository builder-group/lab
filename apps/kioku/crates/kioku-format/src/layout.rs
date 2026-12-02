//! The names the workspace format gives its own files and folders, by the format spec's "Reserved names". The path
//! rules that use them, such as which database a template belongs to, are in [`names`](crate::names).

/// A folder holding this file is a database, and the file holds its title, properties and views
pub const DATABASE_FILE: &str = "database.yaml";

/// The workspace's manifest at its root: its format version and the settings its people share
pub const SETTINGS_FILE: &str = "kioku.yaml";

/// A database's templates are the pages in this folder inside it, `trips/_templates/`. No slug starts with `_`, so it
/// never clashes with a row, and it moves with its database.
pub const TEMPLATE_FOLDER: &str = "_templates";
