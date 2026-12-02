//! Names on disk. How files are named is `kioku_format::names`; this adds what needs to read a folder.

use kioku_format::names::{database_file, free_name, join, name_key};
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

/// `free_path`, against which the name `own`, a page's or database's that is renamed, and its folder or page don't
/// clash
pub fn free_path_except(root: &Path, folder: &str, name: &str, is_dir: bool, own: &str) -> String {
    let mut taken = taken_in(root, folder);
    taken.remove(&name_key(own));
    return join(folder, &free_name(name, is_dir, |key| taken.contains(key)));
}

/// What is in `folder` on disk by the key names clash by (`name_key`), hidden files included. Empty for a folder that
/// isn't there.
pub fn taken_in(root: &Path, folder: &str) -> HashSet<String> {
    let Ok(entries) = std::fs::read_dir(root.join(folder)) else {
        return HashSet::new();
    };
    return entries
        .flatten()
        .map(|entry| name_key(&entry.file_name().to_string_lossy()))
        .collect();
}
