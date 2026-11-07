//! Which files the page may reach by path. The page holds whatever a shared file put in it, so it never gets the whole disk:
//! only `.yadori` files, and of those only what the person chose or named, or an agent named over its own socket.

use super::ProjectFileError;
use serde_json::Value;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Default)]
pub struct FileAccess {
    granted: Mutex<HashSet<PathBuf>>,
}

pub fn is_project_file(path: &Path) -> bool {
    return path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("yadori"));
}

impl FileAccess {
    /// A dialog's answer, Finder, Open Recent, the command line or an agent named this file
    pub fn grant(&self, path: &Path) {
        if is_project_file(path) {
            if let Ok(mut granted) = self.granted.lock() {
                granted.insert(path.to_path_buf());
            }
        }
    }

    pub fn allows(&self, path: &Path) -> bool {
        return is_project_file(path) && self.granted.lock().is_ok_and(|granted| granted.contains(path));
    }

    pub fn check(&self, path: &Path) -> Result<(), ProjectFileError> {
        if !is_project_file(path) {
            return Err(ProjectFileError::Io { message: format!("{} isn't a .yadori file, so Yadori won't open or save it.", path.display()) });
        }
        if !self.allows(path) {
            return Err(ProjectFileError::Io { message: format!("Nobody has chosen {} in this session, so Yadori won't open or save it.", path.display()) });
        }
        return Ok(());
    }

    /// An agent's call came over its own socket, so every `path` it names is one it asked for
    pub fn grant_named_in(&self, arguments: &Value) {
        match arguments {
            Value::Object(fields) => {
                for (key, value) in fields {
                    match value.as_str() {
                        Some(path) if key == "path" => self.grant(Path::new(path)),
                        _ => self.grant_named_in(value),
                    }
                }
            }
            Value::Array(items) => items.iter().for_each(|item| self.grant_named_in(item)),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn refuses_what_nobody_chose_and_anything_but_a_project() {
        let access = FileAccess::default();
        assert!(access.check(Path::new("/Users/a/van.yadori")).is_err());
        access.grant(Path::new("/Users/a/van.yadori"));
        access.grant(Path::new("/Users/a/.ssh/id_rsa"));
        assert!(access.check(Path::new("/Users/a/van.yadori")).is_ok());
        assert!(access.check(Path::new("/Users/a/.ssh/id_rsa")).is_err());
        assert!(access.check(Path::new("/Users/a/other.yadori")).is_err());
        assert!(access.check(Path::new("/Users/a/x/../van.yadori")).is_err());
    }

    #[test]
    fn grants_what_an_agents_call_names_in_any_of_its_shapes() {
        let access = FileAccess::default();
        access.grant_named_in(&json!({ "name": "project.open", "input": { "path": "/a/one.yadori" } }));
        access.grant_named_in(&json!({ "commands": [{ "name": "project.saveAs", "input": { "path": "/a/two.yadori" } }, { "name": "x", "input": { "path": "/a/secret.txt" } }] }));
        assert!(access.allows(Path::new("/a/one.yadori")));
        assert!(access.allows(Path::new("/a/two.yadori")));
        assert!(!access.allows(Path::new("/a/secret.txt")));
    }
}
