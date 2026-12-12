//! `.kiokuapp` files: an app's folder as a zip, which `kioku app pack` makes and a person adds to a workspace by
//! opening the file with Kioku, dropping it on the window or Settings › Apps' Add from file.
//!
//! - **Reading** unpacks the zip into a temporary workspace and checks the app there with `check_app`'s own checks,
//!   so a broken app is refused with what is wrong before anything is written. It answers what the Add app sheet
//!   shows: the app, and beside the workspace's app of the same id, what is new.
//! - **Adding** writes the app's files through `pages::apply` as the person's change, so Changes shows it and Discard
//!   takes it back: a text file as a write from what is there, a new image as restored bytes, and a file the new
//!   version no longer has as a delete. Then it allows the app on this device as it is now: the sheet's Add and allow
//!   is the person's OK.
//!
//! The zip holds the app's files at its top, or in one folder, as Finder's Compress makes it. Hidden files, such as
//! `.DS_Store` and `__MACOSX/`, are left out; a path out of the folder, a link, or more than the limits is refused.

use super::{folder_of, icon::AppIcon, lint};
use kioku_format::apps::{permission_keys, Manifest, MANIFEST};
use serde::Serialize;
use std::collections::BTreeMap;
use std::io::{Cursor, Read, Write};
use std::path::Path;

/// The largest `.kiokuapp` file Kioku reads
pub const MAX_BYTES: u64 = 5 * 1024 * 1024;
/// The most an app's files may hold, unpacked
const MAX_UNPACKED: u64 = 20 * 1024 * 1024;
/// The most files an app may have
const MAX_FILES: usize = 500;

/// The file name's extension
pub const EXTENSION: &str = "kiokuapp";

pub fn too_big() -> String {
    return format!(
        "The file is larger than {} MB, more than an app needs. Leave out large media.",
        MAX_BYTES / 1024 / 1024
    );
}

/// What a `.kiokuapp` holds, as the Add app sheet shows it
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppPackage {
    pub id: String,
    pub manifest: Manifest,
    pub icon: Option<AppIcon>,
    /// Its files, by path in its folder
    pub files: Vec<String>,
    /// The workspace's app of the same id, which adding it updates, `None` for a new app
    pub update: Option<PackageUpdate>,
    /// When each job runs, in the person's words, by name, as its permission line says it
    pub whens: BTreeMap<String, String>,
}

/// What an update changes in the workspace's app of its id
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PackageUpdate {
    /// The version the workspace has
    pub from_version: String,
    /// The permissions, as `permission_keys` writes them, the workspace's app doesn't have
    pub new_permissions: Vec<String>,
    /// The names of blocks, views and jobs it adds, `block:<name>`, `view:<name>` or `job:<name>`
    pub new_parts: Vec<String>,
}

/// The app's files from the zip's bytes, by path in its folder
pub fn unpack(bytes: &[u8]) -> Result<BTreeMap<String, Vec<u8>>, String> {
    if bytes.len() as u64 > MAX_BYTES {
        return Err(too_big());
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| {
        "The file isn't a Kioku app: it isn't a zip of an app's folder.".to_string()
    })?;
    let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut total: u64 = 0;
    for i in 0..zip.len() {
        let mut entry = zip
            .by_index(i)
            .map_err(|e| format!("The file's part {i} doesn't read: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().to_string();
        if name.starts_with('/') || name.split('/').any(|part| part == "..") {
            return Err(format!("{name} isn't a path inside the app's folder."));
        }
        let is_hidden = name
            .split('/')
            .any(|part| part.starts_with('.') || part == "__MACOSX");
        if is_hidden {
            continue;
        }
        if entry.is_symlink() {
            return Err(format!("{name} is a link. An app's files are plain files."));
        }
        if !kioku_format::apps::is_relative_path(&name) {
            return Err(format!("{name} isn't a path inside the app's folder."));
        }
        if files.len() >= MAX_FILES {
            return Err(format!("An app has at most {MAX_FILES} files."));
        }
        total += entry.size();
        if total > MAX_UNPACKED {
            return Err(format!(
                "The app's files hold more than {} MB, more than an app needs.",
                MAX_UNPACKED / 1024 / 1024
            ));
        }
        let mut read = Vec::new();
        (&mut entry)
            .take(MAX_UNPACKED + 1)
            .read_to_end(&mut read)
            .map_err(|e| format!("{name} doesn't read: {e}"))?;
        files.insert(name, read);
    }
    if files.contains_key(MANIFEST) {
        return Ok(files);
    }
    // One folder at the top, as Finder's Compress makes it
    let tops: Vec<&str> = files
        .keys()
        .map(|path| path.split('/').next().unwrap_or_default())
        .collect();
    let top = tops.first().copied().unwrap_or_default().to_string();
    if !top.is_empty()
        && tops.iter().all(|t| *t == top)
        && files.contains_key(&format!("{top}/{MANIFEST}"))
    {
        return Ok(files
            .into_iter()
            .map(|(path, bytes)| (path[top.len() + 1..].to_string(), bytes))
            .collect());
    }
    return Err("The file has no app.yaml, so it isn't a Kioku app.".to_string());
}

/// Reads and checks the app a `.kiokuapp` holds, beside the workspace at `root`
pub fn read(root: &Path, bytes: &[u8]) -> Result<AppPackage, String> {
    let files = unpack(bytes)?;
    let text = String::from_utf8_lossy(&files[MANIFEST]).to_string();
    let id = kioku_format::yaml::to_json(&text)
        .ok()
        .and_then(|doc| doc.get("id").and_then(|id| id.as_str()).map(str::to_string))
        .filter(|id| kioku_markdown::identity(id).is_some() && !id.contains('/'))
        .ok_or_else(|| {
            "The app's app.yaml has no id Kioku reads, such as `id: acme.habits`.".to_string()
        })?;
    // Checked where it would be, in a workspace of its own, by `check_app`'s checks
    let scratch = tempfile::tempdir().map_err(|e| e.to_string())?;
    let folder = folder_of(scratch.path(), &id);
    for (path, bytes) in &files {
        let at = folder.join(path);
        if let Some(parent) = at.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(at, bytes).map_err(|e| e.to_string())?;
    }
    let info = super::info(scratch.path(), &id)
        .ok_or_else(|| "The app's folder doesn't read.".to_string())?;
    let findings = lint::check(scratch.path(), &info);
    if !findings.is_empty() {
        let shown: Vec<String> = findings
            .iter()
            .take(3)
            .map(|f| format!("{}: {}", f.at, f.message))
            .collect();
        let more = findings.len().saturating_sub(3);
        let more = if more > 0 {
            format!(" And {more} more.")
        } else {
            String::new()
        };
        return Err(format!(
            "{} can't be added, since it has problems. {}{more}",
            info.name,
            shown.join(" ")
        ));
    }
    let manifest = info.manifest.clone().unwrap_or_default();
    let update = super::info(root, &id).map(|current| {
        let before = current.manifest.clone().unwrap_or_default();
        let had = permission_keys(&before);
        let parts = |m: &Manifest| -> Vec<String> {
            m.blocks
                .iter()
                .map(|b| format!("block:{}", b.name))
                .chain(m.views.iter().map(|v| format!("view:{}", v.name)))
                .chain(m.jobs.iter().map(|j| format!("job:{}", j.name)))
                .collect()
        };
        let old_parts = parts(&before);
        PackageUpdate {
            from_version: before.version,
            new_permissions: permission_keys(&manifest)
                .into_iter()
                .filter(|key| !had.contains(key))
                .collect(),
            new_parts: parts(&manifest)
                .into_iter()
                .filter(|part| !old_parts.contains(part))
                .collect(),
        }
    });
    return Ok(AppPackage {
        id,
        icon: info.icon.clone(),
        files: files.keys().cloned().collect(),
        update,
        whens: manifest
            .jobs
            .iter()
            .map(|job| (job.name.clone(), super::jobs::when(&manifest, job)))
            .collect(),
        manifest,
    });
}

/// The files in the app folder `folder`, by path in it, hidden ones left out
pub fn collect(folder: &Path, prefix: &str, out: &mut Vec<String>) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let rel = if prefix.is_empty() {
            name
        } else {
            format!("{prefix}/{name}")
        };
        match entry.file_type() {
            Ok(t) if t.is_dir() => collect(&entry.path(), &rel, out),
            Ok(t) if t.is_file() => out.push(rel),
            _ => {}
        }
    }
}

/// The app `id` of the workspace at `root` as a `.kiokuapp`'s bytes: its files at the zip's top, hidden ones left out
pub fn pack(root: &Path, id: &str) -> Result<Vec<u8>, String> {
    let folder = folder_of(root, id);
    if !folder.join(MANIFEST).is_file() {
        return Err(format!("The workspace has no app {id} in .kioku/apps/"));
    }
    let mut paths = Vec::new();
    collect(&folder, "", &mut paths);
    paths.sort();
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .unix_permissions(0o644);
    for path in paths {
        let bytes = std::fs::read(folder.join(&path)).map_err(|e| format!("{path}: {e}"))?;
        zip.start_file(path.as_str(), options)
            .map_err(|e| e.to_string())?;
        zip.write_all(&bytes).map_err(|e| e.to_string())?;
    }
    let bytes = zip.finish().map_err(|e| e.to_string())?.into_inner();
    if bytes.len() as u64 > MAX_BYTES {
        return Err(too_big());
    }
    return Ok(bytes);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::apps::approvals::ApprovalState;
    use crate::modules::testing::opened;
    use std::fs;

    fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (path, bytes) in files {
            zip.start_file(*path, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(bytes).unwrap();
        }
        return zip.finish().unwrap().into_inner();
    }

    const HELLO: &str = crate::modules::apps::tests::HELLO;

    #[test]
    fn packs_an_app_and_adds_it_elsewhere_allowed_then_as_an_update() {
        let from = tempfile::tempdir().unwrap();
        let folder = from.path().join(".kioku/apps/example.hello");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("app.yaml"), HELLO).unwrap();
        fs::write(folder.join("hello.html"), "<p>Hi</p>").unwrap();
        fs::write(folder.join(".DS_Store"), "x").unwrap();
        let bytes = pack(from.path(), "example.hello").unwrap();

        let to = tempfile::tempdir().unwrap();
        opened(to.path());
        let first = read(to.path(), &bytes).unwrap();
        assert_eq!(first.id, "example.hello");
        assert_eq!(first.files, ["app.yaml", "hello.html"]);
        assert!(first.update.is_none());
        super::super::commands::add_package(to.path(), &bytes).unwrap();
        let info = super::super::info(to.path(), "example.hello").unwrap();
        assert_eq!(info.approval.state, ApprovalState::NeedsNothing);
        assert!(to
            .path()
            .join(".kioku/apps/example.hello/hello.html")
            .is_file());
        assert_eq!(
            crate::modules::testing::credits_of(
                &to.path().to_string_lossy(),
                ".kioku/apps/example.hello/hello.html"
            ),
            Some(Vec::new()),
            "the person's change"
        );

        // A new version with a permission and a block more shows them as new
        let wider = HELLO.replace(
            "blocks:\n",
            "permissions:\n  - network: https://api.example.com\n    reason: More.\nblocks:\n",
        );
        let update = zip_of(&[
            ("example.hello/app.yaml", wider.as_bytes()),
            ("example.hello/hello.html", b"<p>Hello</p>"),
            ("__MACOSX/example.hello/._app.yaml", b"x"),
        ]);
        let second = read(to.path(), &update).unwrap();
        let update_of = second.update.unwrap();
        assert_eq!(update_of.from_version, "0.1.0");
        assert_eq!(
            update_of.new_permissions,
            ["network:https://api.example.com"]
        );
        super::super::commands::add_package(to.path(), &update).unwrap();
        let info = super::super::info(to.path(), "example.hello").unwrap();
        assert_eq!(info.approval.state, ApprovalState::Allowed);
    }

    #[test]
    fn refuses_a_file_that_isnt_a_whole_app_with_the_reason() {
        let to = tempfile::tempdir().unwrap();
        opened(to.path());
        let cases: Vec<(Vec<u8>, &str)> = vec![
            (b"not a zip".to_vec(), "isn't a zip"),
            (zip_of(&[("readme.txt", b"hi")]), "no app.yaml"),
            (zip_of(&[("app.yaml", HELLO.as_bytes())]), "hello.html"),
            (zip_of(&[("../app.yaml", HELLO.as_bytes())]), "isn't a path"),
        ];
        for (bytes, says) in cases {
            let refused = read(to.path(), &bytes).unwrap_err();
            assert!(refused.contains(says), "{says}: {refused}");
        }
        assert!(!to.path().join(".kioku/apps/example.hello").exists());
    }
}
