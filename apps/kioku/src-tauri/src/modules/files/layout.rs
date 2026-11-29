//! The names the workspace format gives its own files and folders, see `docs/workspace-format.md`. The window gets
//! them as constants of the same names.

/// A folder holding this file is a database, and the file its properties, views and templates
pub const DATABASE_FILE: &str = "database.yaml";

/// The workspace's settings at its root, such as `favorites:`
pub const SETTINGS_FILE: &str = "kioku.yaml";

/// Templates live in `Templates/<database name>/`
pub const TEMPLATE_FOLDER: &str = "Templates";
