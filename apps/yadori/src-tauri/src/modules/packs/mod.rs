//! Packs on disk: the app's bundled `packs/` and the user's pack folder. This module only reads files; the core
//! validates them, so the desktop app, the CLI and the browser share one path.

pub mod commands;

use crate::environment::configs::app::AppConfig;
use std::path::{Path, PathBuf};
use yadori_core::{build_pack, build_user_pack, settle_pack_loads, PackFile, PackFiles, PackLoad, PackLoadOrigin, ValidationCode, ValidationIssue};

const USER_PACKS_ENV: &str = "YADORI_USER_PACKS";

pub struct PackFolders {
    pub bundled: Option<PathBuf>,
    pub user: Option<PathBuf>,
}

impl PackFolders {
    /// The folders of this binary, from its own build configuration. Works with no window, for the CLI and `yadori mcp`.
    pub fn of_this_binary() -> Self {
        let context = AppConfig::tauri_context();
        return Self::resolve(&context.config().identifier, context.package_info());
    }

    /// Debug builds read the source folder, so an edit to a pack shows on the next load without a rebuild.
    /// `YADORI_USER_PACKS` overrides the user's pack folder, so tests never touch the real one.
    pub fn resolve(identifier: &str, package_info: &tauri::PackageInfo) -> Self {
        let source_folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../packs");
        let bundled = if cfg!(debug_assertions) && source_folder.is_dir() {
            Some(source_folder)
        } else {
            tauri::utils::platform::resource_dir(package_info, &tauri::Env::default()).ok().map(|folder| folder.join("packs"))
        };
        let user = std::env::var_os(USER_PACKS_ENV).map(PathBuf::from).or_else(|| dirs::data_dir().map(|folder| folder.join(identifier).join("packs")));
        return Self { bundled, user };
    }
}

/// Bundled packs first, then the user's, each rejected on its own without stopping the others
pub fn load_all(folders: &PackFolders) -> Vec<PackLoad> {
    let mut loads = Vec::new();
    for (origin, parent) in [(PackLoadOrigin::Bundled, &folders.bundled), (PackLoadOrigin::User, &folders.user)] {
        let Some(parent) = parent else {
            continue;
        };
        for folder in sorted_entries(parent).into_iter().filter(|path| path.is_dir()) {
            loads.push(load_folder(origin, &folder));
        }
    }
    return settle_pack_loads(loads);
}

pub fn load_folder(origin: PackLoadOrigin, folder: &Path) -> PackLoad {
    let build = |files: PackFiles| match origin {
        PackLoadOrigin::Bundled => build_pack(&files),
        PackLoadOrigin::User => build_user_pack(&files),
    };
    let (pack, issues) = match read_files(folder).and_then(build) {
        Ok(pack) => (Some(pack), Vec::new()),
        Err(issues) => (None, issues),
    };
    return PackLoad {
        origin,
        location: folder.display().to_string(),
        pack,
        issues,
    };
}

pub(crate) fn read_files(folder: &Path) -> Result<PackFiles, Vec<ValidationIssue>> {
    let read_required = |name: &str| {
        return std::fs::read_to_string(folder.join(name)).map_err(|error| {
            vec![ValidationIssue {
                code: ValidationCode::MissingFile,
                path: name.to_string(),
                message: error.to_string(),
            }]
        });
    };
    return Ok(PackFiles {
        pack: read_required("pack.json")?,
        port_kinds: read_required("port-kinds.json")?,
        parts: read_folder(folder, "parts", "json")?,
        art: read_folder(folder, "art", "svg")?,
        tables: read_folder(folder, "tables", "json")?,
        rules: read_folder(folder, "rules", "json")?,
        guide: read_folder(folder, "guide", "md")?,
    });
}

fn read_folder(folder: &Path, name: &str, extension: &str) -> Result<Vec<PackFile>, Vec<ValidationIssue>> {
    let mut files = Vec::new();
    for path in sorted_entries(&folder.join(name)) {
        if path.extension().and_then(|value| value.to_str()) != Some(extension) {
            continue;
        }
        let relative = format!("{name}/{}", path.file_name().unwrap_or_default().to_string_lossy());
        let text = std::fs::read_to_string(&path).map_err(|error| {
            vec![ValidationIssue {
                code: ValidationCode::MissingFile,
                path: relative.clone(),
                message: error.to_string(),
            }]
        })?;
        files.push(PackFile { path: relative, text });
    }
    return Ok(files);
}

/// A folder that doesn't exist has no entries: the user's pack folder usually doesn't, at first
fn sorted_entries(folder: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return Vec::new();
    };
    let mut paths: Vec<PathBuf> = entries.filter_map(|entry| entry.ok().map(|entry| entry.path())).collect();
    paths.sort();
    return paths;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app_root() -> PathBuf {
        return Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    }

    #[test]
    fn loads_the_bundled_packs_through_validation() {
        let folders = PackFolders {
            bundled: Some(app_root().join("packs")),
            user: None,
        };
        let loads = load_all(&folders);
        let electrical = loads.iter().find(|load| load.location.ends_with("electrical-eu")).unwrap();
        assert_eq!(electrical.issues, []);
        assert!(!electrical.pack.as_ref().unwrap().parts.is_empty());
    }

    #[test]
    fn a_folder_without_a_manifest_is_rejected_with_a_named_error() {
        let load = load_folder(PackLoadOrigin::User, &app_root().join("docs"));
        assert!(load.pack.is_none());
        assert_eq!(load.issues[0].code, ValidationCode::MissingFile);
    }

    #[test]
    fn a_missing_user_folder_is_empty() {
        let folders = PackFolders {
            bundled: None,
            user: Some(app_root().join("no-such-folder")),
        };
        assert!(load_all(&folders).is_empty());
    }
}
