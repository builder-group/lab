pub mod commands;
pub mod fresh;
pub mod media;
pub mod names;
pub mod trust;
pub mod version;
pub mod watcher;

pub use media::{is_image, read_media, Media, Part};

use crate::common::parallel;
use crate::environment::git;
use kioku_format::links::target_for;
use kioku_format::names::{companion, is_page, join, name_of, parent, template_database};
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    /// Path relative to the workspace root, with `/` separators
    pub path: String,
    pub is_dir: bool,
    pub kind: FileKind,
    /// What belongs with a page or folder, whether it is there or not: a page's folder of subpages, `Trips` for
    /// `Trips.md`, or a folder's page, `Trips.md` for `Trips`. Nothing for an attachment.
    pub companion: Option<String>,
    /// A file at the root the sidebar doesn't list, such as `AGENTS.md`, see `HIDDEN_AT_ROOT`
    pub is_hidden: bool,
    /// How a link to a page or database names it between `[[` and `]]`, see `kioku_format::links::target_for`
    pub link: Option<String>,
    /// For one of a database's templates, the database's folder, see `kioku_format::names::template_database`
    pub template_of: Option<String>,
}

/// What a file or folder is to the workspace, by `kioku_format::names`
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum FileKind {
    Page,
    Folder,
    /// A folder holding a `database.yaml`
    Database,
    /// Any other file: an image, a PDF, or one of the format's own files such as a `database.yaml`
    Attachment,
}

impl FileEntry {
    fn new(root: &Path, path: String, is_dir: bool) -> FileEntry {
        let kind = if is_dir && names::is_database(root, &path) {
            FileKind::Database
        } else if is_dir {
            FileKind::Folder
        } else if is_page(&path) {
            FileKind::Page
        } else {
            FileKind::Attachment
        };
        let is_linked = matches!(kind, FileKind::Page | FileKind::Database);
        return FileEntry {
            companion: companion(name_of(&path), is_dir).map(|name| join(parent(&path), &name)),
            is_hidden: is_hidden(&path),
            link: is_linked.then(|| target_for(&path)),
            template_of: template_database(&path)
                .filter(|database| names::is_database(root, database))
                .map(str::to_string),
            path,
            is_dir,
            kind,
        };
    }
}

/// Files at the workspace's root that are for its tools, such as agents' instructions, rather than pages people
/// browse: the sidebar doesn't list them
const HIDDEN_AT_ROOT: &[&str] = &["AGENTS.md", "README.md", "CLAUDE.md"];

/// Whether `path` is one of the files at the root the sidebar doesn't list, see `HIDDEN_AT_ROOT`
fn is_hidden(path: &str) -> bool {
    return HIDDEN_AT_ROOT.contains(&path);
}

/// Files of a workspace that changed: written by this process through `pages::apply`, or seen by the workspace's
/// watcher
#[derive(Debug, Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct FilesChanged {
    /// The workspace as the window opened it
    pub root: String,
    /// Workspace-relative files and folders. A folder's change can be anything below it, and `""` is the whole
    /// workspace, sent when the watcher lost track of single changes.
    pub paths: Vec<String>,
    /// The agent that changed them through `pages::apply`, `None` for the person and for changes the watcher saw
    pub agent: Option<String>,
    /// Seen by the watcher, not written by this process: an agent through `kioku mcp`, another app or git. Whether
    /// a file is an outside change waiting for review is for `changes` to tell.
    pub external: bool,
}

/// Lists every file and folder below `root`, skipping hidden entries such as `.git`
pub fn list(root: &Path) -> Result<Vec<FileEntry>, String> {
    return list_in(root, "");
}

/// Lists every file and folder below `folder`, `""` for the whole workspace, as `list` does
pub fn list_in(root: &Path, folder: &str) -> Result<Vec<FileEntry>, String> {
    let mut entries = Vec::new();
    walk(
        root,
        &relative(root, &root.join(folder)),
        true,
        &mut entries,
    )?;
    entries.sort_by_cached_key(|entry| entry.path.to_lowercase());
    return Ok(entries);
}

/// The files and folders right in `folder`, `""` for the top level, as `list` lists them
pub fn children(root: &Path, folder: &str) -> Result<Vec<FileEntry>, String> {
    let mut entries = Vec::new();
    walk(
        root,
        &relative(root, &root.join(folder)),
        false,
        &mut entries,
    )?;
    return Ok(entries);
}

/// The file or folder at `path` as `list` lists it, `None` when there is none or `list` skips it
pub fn entry(root: &Path, path: &str) -> Option<FileEntry> {
    let meta = fs::symlink_metadata(root.join(path)).ok()?;
    if path.is_empty() || is_hidden_path(path) || meta.file_type().is_symlink() {
        return None;
    }
    return Some(FileEntry::new(root, path.to_string(), meta.is_dir()));
}

// `folder` is workspace-relative, so each entry's path is joined from names rather than taken apart from a full path,
// and the directory's own listing says what each entry is, without a call to the disk per entry
fn walk(root: &Path, folder: &str, deep: bool, out: &mut Vec<FileEntry>) -> Result<(), String> {
    let dir = root.join(folder);
    let read = fs::read_dir(&dir).map_err(|e| format!("Can't read {}: {}", dir.display(), e))?;
    for entry in read.flatten() {
        let Some((name, file_type)) = listed(&entry) else {
            continue;
        };
        let path = join(folder, &name);
        let is_dir = file_type.is_dir();
        if is_dir && deep {
            out.push(FileEntry::new(root, path.clone(), is_dir));
            walk(root, &path, deep, out)?;
        } else {
            out.push(FileEntry::new(root, path, is_dir));
        }
    }
    return Ok(());
}

/// The name and type of a file or folder the workspace shows, `None` for one it skips: a hidden one, and a symlink,
/// since a loop would never end and a link could point outside the workspace
pub fn listed(entry: &fs::DirEntry) -> Option<(String, fs::FileType)> {
    let name = entry.file_name().to_string_lossy().to_string();
    let file_type = entry.file_type().ok()?;
    let is_skipped = name.starts_with('.') || file_type.is_symlink();
    return (!is_skipped).then_some((name, file_type));
}

/// The git blob id of `bytes`, as `git hash-object` names them, worked out without git
pub fn blob_id(bytes: &[u8]) -> String {
    let mut hash = sha1_smol::Sha1::new();
    hash.update(format!("blob {}\0", bytes.len()).as_bytes());
    hash.update(bytes);
    return hash.digest().to_string();
}

pub fn relative(root: &Path, path: &Path) -> String {
    let rel = path.strip_prefix(root).unwrap_or(path);
    return rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join("/");
}

/// Whether `rel` is a hidden file or folder or inside one, such as `.git/config`: git's and other apps' files, whose
/// settings can run commands and which may hold secrets, so Kioku never lists them, opens them for the window or
/// changes them
pub fn is_hidden_path(rel: &str) -> bool {
    return rel.split('/').any(|part| part.starts_with('.'));
}

/// Whether `rel` is `.kioku/apps/` or inside it, the workspace's apps (the format spec's section 12): hidden from the
/// workspace's pages, yet written through `pages::apply` and watched, see `is_app_file`
pub fn is_app_path(rel: &str) -> bool {
    let apps = kioku_format::apps::APPS_FOLDER;
    return rel == apps
        || rel
            .strip_prefix(apps)
            .is_some_and(|rest| rest.starts_with('/'));
}

/// Whether `rel` is a file an app may hold, `.kioku/apps/<id>/<path>`: `<id>` an app's id and `<path>` without a
/// hidden part, `..` or an empty part, so the one hidden folder Kioku writes is exactly the apps'
pub fn is_app_file(rel: &str) -> bool {
    let Some(rest) = rel
        .strip_prefix(kioku_format::apps::APPS_FOLDER)
        .and_then(|rest| rest.strip_prefix('/'))
    else {
        return false;
    };
    let Some((id, path)) = rest.split_once('/') else {
        return false;
    };
    return kioku_markdown::identity(id).is_some_and(|_| !id.contains('@'))
        && kioku_format::apps::is_relative_path(path);
}

/// Whether `rel` is an app's folder, `.kioku/apps/<id>`, which deleting an app removes whole
pub fn is_app_folder(rel: &str) -> bool {
    return rel
        .strip_prefix(kioku_format::apps::APPS_FOLDER)
        .and_then(|rest| rest.strip_prefix('/'))
        .is_some_and(|id| {
            !id.contains('/') && kioku_markdown::identity(id).is_some_and(|_| !id.contains('@'))
        });
}

/// `resolve` for a path the window names to read, which also refuses a hidden one, see `is_hidden_path`
pub fn resolve_shown(root: &Path, rel: &str) -> Result<PathBuf, String> {
    if is_hidden_path(rel) {
        return Err(format!(
            "{rel} is hidden, and Kioku doesn't open hidden files or folders"
        ));
    }
    return resolve(root, rel);
}

/// Resolves a workspace-relative path and refuses paths that leave the workspace
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel_path = Path::new(rel);
    let escapes = rel_path
        .components()
        .any(|c| !matches!(c, Component::Normal(_)));
    if rel.is_empty() || escapes {
        return Err(format!("Path {rel:?} is outside the workspace"));
    }
    let path = root.join(rel_path);
    // A symlink inside the workspace can still lead out of it, also one that points nowhere yet, so no
    // part of the path below the workspace may be one. The workspace folder itself may be a link.
    let mut below = root.to_path_buf();
    for component in rel_path.components() {
        below.push(component);
        let is_link = fs::symlink_metadata(&below).is_ok_and(|m| m.file_type().is_symlink());
        if is_link {
            return Err(format!(
                "{rel} goes through a symbolic link, which Kioku doesn't follow"
            ));
        }
    }
    let existing = path.ancestors().find(|p| p.exists()).unwrap_or(root);
    let inside = match (existing.canonicalize(), root.canonicalize()) {
        (Ok(real), Ok(real_root)) => real.starts_with(real_root),
        _ => false,
    };
    if !inside {
        return Err(format!("Path {rel:?} is outside the workspace"));
    }
    return Ok(path);
}

pub fn read(root: &Path, rel: &str) -> Result<String, String> {
    let path = resolve(root, rel)?;
    return fs::read_to_string(&path).map_err(|e| format!("Can't read {rel}: {e}"));
}

pub fn write(root: &Path, rel: &str, content: &str) -> Result<(), String> {
    return write_bytes(root, rel, content.as_bytes());
}

/// Writes `content` as is, for restoring files that may not be text.
///
/// The bytes go to a hidden file in the same folder, which is synced to the disk and then renamed over the file. So
/// a crash, a power loss or another process reading at any moment finds the file whole, as it was or as it is now,
/// never cut off. The folder isn't synced: after a power loss the rename may be lost, which leaves the old file.
pub fn write_bytes(root: &Path, rel: &str, content: &[u8]) -> Result<(), String> {
    return prepare(root, rel, content, fs::File::sync_all)?.rename();
}

/// `write_bytes` of a file Kioku read as `expected`, `None` for no file. Other apps don't take the workspace's lock, so
/// the file is read again just before the rename, and when another app wrote it since, such as an editor's autosave,
/// nothing is written and the answer is `false`, for the caller to plan its write again from the file as it is now.
pub fn write_bytes_over(
    root: &Path,
    rel: &str,
    content: &[u8],
    expected: Option<&[u8]>,
) -> Result<bool, String> {
    let prepared = prepare(root, rel, content, fs::File::sync_all)?;
    #[cfg(test)]
    faults::before_rename();
    let now = match fs::read(&prepared.target) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => {
            prepared.discard();
            return Err(format!("Can't read {rel}: {e}"));
        }
    };
    if now.as_deref() != expected {
        prepared.discard();
        return Ok(false);
    }
    prepared.rename()?;
    return Ok(true);
}

/// `write_bytes` of many files, for an op that changes many at once, such as a property renamed across a big
/// database. Each file's bytes go to its hidden file and are pushed to the disk, then one full sync empties the disk's
/// own cache for all of them before any is renamed over its file. So each file is whole as `write_bytes` keeps it,
/// for one full sync rather than one per file, which takes milliseconds each on a Mac. Fails with how many files were
/// renamed over theirs by then, for the caller to put back; a failure before the first rename leaves every file as it
/// was.
pub fn write_many(root: &Path, files: &[(&str, &[u8])]) -> Result<(), (usize, String)> {
    let mut prepared = Vec::with_capacity(files.len());
    let mut failed = None;
    // On several threads, since each file is pushed to the disk on its own; nothing shows before the renames
    let steps = parallel::map(
        files,
        |(rel, content)| prepare(root, rel, content, push),
        |(rel, _)| Err(format!("Can't write {rel}")),
    );
    for step in steps {
        match step {
            Ok(step) => prepared.push(step),
            Err(error) => failed = failed.or(Some(error)),
        }
    }
    if let Some(error) = failed {
        prepared.into_iter().for_each(Prepared::discard);
        return Err((0, error));
    }
    if let Some(last) = prepared.last() {
        if let Err(e) = fs::File::open(&last.step).and_then(|file| file.sync_all()) {
            let error = format!("Can't write {}: {e}", last.rel);
            prepared.into_iter().for_each(Prepared::discard);
            return Err((0, error));
        }
    }
    let mut steps = prepared.into_iter();
    let mut renamed = 0;
    while let Some(step) = steps.next() {
        if let Err(error) = step.rename() {
            steps.for_each(Prepared::discard);
            return Err((renamed, error));
        }
        renamed += 1;
    }
    return Ok(());
}

/// Removes the hidden files of writes whose process ended before it renamed them over their files, such as in a
/// crash, from every folder below `root`. A write's file names its process, so one of a process still running, such
/// as another window's or `kioku mcp`'s, stays.
pub fn remove_stale_writes(root: &Path) {
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        let Ok(read) = fs::read_dir(&folder) else {
            continue;
        };
        for entry in read.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            // Links aren't followed, as in `list`
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() && !name.starts_with('.') {
                folders.push(entry.path());
            } else if kind.is_file() && writer_of(&name).is_some_and(|pid| !is_running(pid)) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

/// The process a write's hidden file is of, `.kioku-write-<pid>-<n>`
fn writer_of(name: &str) -> Option<i32> {
    let (pid, _) = name.strip_prefix(git::WRITING_PREFIX)?.split_once('-')?;
    return pid.parse().ok();
}

fn is_running(pid: i32) -> bool {
    // SAFETY: signal 0 sends nothing; it only asks whether the process is there
    if unsafe { libc::kill(pid, 0) } == 0 {
        return true;
    }
    // There, but another user's
    return std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM);
}

/// A file's new bytes in its hidden file, synced by `sync`, waiting to be renamed over it
struct Prepared {
    rel: String,
    step: PathBuf,
    target: PathBuf,
}

impl Prepared {
    fn rename(self) -> Result<(), String> {
        return fs::rename(&self.step, &self.target).map_err(|e| {
            let _ = fs::remove_file(&self.step);
            return format!("Can't write {}: {e}", self.rel);
        });
    }

    fn discard(self) {
        let _ = fs::remove_file(&self.step);
    }
}

fn prepare(
    root: &Path,
    rel: &str,
    content: &[u8],
    sync: impl Fn(&fs::File) -> std::io::Result<()>,
) -> Result<Prepared, String> {
    let path = resolve(root, rel)?;
    let folder = path.parent().unwrap_or(root);
    fs::create_dir_all(folder).map_err(|e| format!("Can't create folder for {rel}: {e}"))?;
    // Short, since the file's own name may be as long as names get. Hidden, so listings and the watcher skip it, and
    // named by `git::WRITING_PREFIX`, so the change list does too.
    let step = folder.join(format!(
        "{}{}-{}",
        git::WRITING_PREFIX,
        std::process::id(),
        WRITES.fetch_add(1, Ordering::Relaxed)
    ));
    // A file written over keeps its name as on disk, which may differ from `rel` in case, and its permissions
    let target = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
    let existing = fs::metadata(&target).ok();
    let written = (|| {
        // A read-only file is refused, as writing it in place is, though the folder would allow the rename
        if existing
            .as_ref()
            .is_some_and(|meta| meta.permissions().readonly())
        {
            return Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied));
        }
        let mut file = fs::File::create(&step)?;
        file.write_all(content)?;
        if let Some(meta) = &existing {
            file.set_permissions(meta.permissions())?;
        }
        return sync(&file);
    })();
    if let Err(e) = written {
        let _ = fs::remove_file(&step);
        return Err(format!("Can't write {rel}: {e}"));
    }
    return Ok(Prepared {
        rel: rel.to_string(),
        step,
        target,
    });
}

/// Pushes a file's bytes to the disk without the full sync that also empties the disk's own cache, see `write_many`
fn push(file: &fs::File) -> std::io::Result<()> {
    use std::os::fd::AsRawFd;
    // SAFETY: the descriptor is the open file's own
    if unsafe { libc::fsync(file.as_raw_fd()) } != 0 {
        return Err(std::io::Error::last_os_error());
    }
    return Ok(());
}

/// What tests make happen inside a write, such as another app writing the file just before the rename
#[cfg(test)]
pub mod faults {
    use std::cell::RefCell;

    thread_local! {
        static BEFORE_RENAME: RefCell<Option<Box<dyn FnOnce()>>> = RefCell::new(None);
    }

    /// Runs `action` once, just before the next rename of `write_bytes_over` on this thread
    pub fn before(action: impl FnOnce() + 'static) {
        BEFORE_RENAME.with_borrow_mut(|before| *before = Some(Box::new(action)));
    }

    pub(super) fn before_rename() {
        if let Some(action) = BEFORE_RENAME.with_borrow_mut(Option::take) {
            action();
        }
    }
}

// Names each write's hidden file apart from other threads' writes
static WRITES: AtomicU64 = AtomicU64::new(0);

pub fn remove(root: &Path, rel: &str) -> Result<(), String> {
    let path = resolve(root, rel)?;
    let result = if path.is_dir() {
        fs::remove_dir_all(&path)
    } else {
        fs::remove_file(&path)
    };
    return result.map_err(|e| format!("Can't remove {rel}: {e}"));
}

/// Lists the files below `rel`, or `rel` itself when it is a file
pub fn files_below(root: &Path, rel: &str) -> Result<Vec<String>, String> {
    let path = resolve(root, rel)?;
    if !path.is_dir() {
        return Ok(vec![rel.to_string()]);
    }
    let mut entries = Vec::new();
    walk(root, &relative(root, &path), true, &mut entries)?;
    return Ok(entries
        .into_iter()
        .filter(|e| !e.is_dir)
        .map(|e| e.path)
        .collect());
}

/// What `files_below` leaves out below the folder `rel`: hidden entries, such as `.obsidian` or a nested repository's
/// `.git`, and links. Each by its path, without what is inside it. macOS's `.DS_Store` doesn't count.
pub fn unlisted_below(root: &Path, rel: &str) -> Result<Vec<String>, String> {
    let path = resolve(root, rel)?;
    let mut found = Vec::new();
    if path.is_dir() {
        unlisted_in(root, &path, &mut found)?;
    }
    found.sort();
    return Ok(found);
}

fn unlisted_in(root: &Path, dir: &Path, out: &mut Vec<String>) -> Result<(), String> {
    let read = fs::read_dir(dir).map_err(|e| format!("Can't read {}: {}", dir.display(), e))?;
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let is_link = entry.file_type().map(|t| t.is_symlink()).unwrap_or(true);
        if name == ".DS_Store" {
            continue;
        }
        if name.starts_with('.') || is_link {
            out.push(relative(root, &entry.path()));
        } else if entry.path().is_dir() {
            unlisted_in(root, &entry.path(), out)?;
        }
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_many_writes_every_file_or_leaves_them_all_as_they_were() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for name in ["A.md", "B.md", "C.md"] {
            fs::write(root.join(name), "before\n").unwrap();
        }
        let mut readonly = fs::metadata(root.join("B.md")).unwrap().permissions();
        readonly.set_readonly(true);
        fs::set_permissions(root.join("B.md"), readonly).unwrap();
        let files: Vec<(&str, &[u8])> = vec![
            ("A.md", b"after\n"),
            ("B.md", b"after\n"),
            ("C.md", b"after\n"),
        ];

        let (renamed, error) = write_many(root, &files).unwrap_err();

        assert_eq!(renamed, 0);
        assert!(error.contains("B.md"), "{error}");
        let mut names: Vec<String> = fs::read_dir(root)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        names.sort();
        assert_eq!(names, ["A.md", "B.md", "C.md"]);
        for name in ["A.md", "B.md", "C.md"] {
            assert_eq!(fs::read_to_string(root.join(name)).unwrap(), "before\n");
        }

        write_many(root, &[("A.md", b"after\n"), ("New/D.md", b"new\n")]).unwrap();
        assert_eq!(fs::read_to_string(root.join("A.md")).unwrap(), "after\n");
        assert_eq!(fs::read_to_string(root.join("New/D.md")).unwrap(), "new\n");
    }

    #[test]
    fn a_write_left_by_a_process_that_ended_is_removed_and_a_running_ones_stays() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let mut ended = std::process::Command::new("true").spawn().unwrap();
        ended.wait().unwrap();
        let ended = ended.id();
        let own = std::process::id();
        fs::create_dir_all(root.join("Trip/Days")).unwrap();
        for path in [
            format!(".kioku-write-{ended}-0"),
            format!("Trip/Days/.kioku-write-{ended}-7"),
            format!("Trip/.kioku-write-{own}-3"),
            "Trip/.kioku-write-notes".to_string(),
            "Trip/Plan.md".to_string(),
        ] {
            fs::write(root.join(path), "x").unwrap();
        }

        remove_stale_writes(root);

        assert!(!root.join(format!(".kioku-write-{ended}-0")).exists());
        assert!(!root
            .join(format!("Trip/Days/.kioku-write-{ended}-7"))
            .exists());
        assert!(root.join(format!("Trip/.kioku-write-{own}-3")).exists());
        assert!(root.join("Trip/.kioku-write-notes").exists());
        assert!(root.join("Trip/Plan.md").exists());
    }

    #[test]
    fn an_entry_names_its_link_and_the_database_a_template_is_of() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for path in [
            "Ideas/garden-plan.md",
            "Books/database.yaml",
            "Books/_templates/review.md",
            "Notes/_templates/draft.md",
        ] {
            write(root, path, "").unwrap();
        }

        let entries = list(root).unwrap();
        let entry = |path: &str| entries.iter().find(|e| e.path == path).unwrap();

        assert_eq!(
            entry("Ideas/garden-plan.md").link.as_deref(),
            Some("Ideas/garden-plan")
        );
        assert_eq!(entry("Books").link.as_deref(), Some("Books"));
        assert_eq!(entry("Ideas").link, None);
        assert_eq!(
            entry("Books/_templates/review.md").template_of.as_deref(),
            Some("Books")
        );
        // A `_templates` folder outside a database holds no templates
        assert_eq!(entry("Notes/_templates/draft.md").template_of, None);
        assert_eq!(entry("Books/_templates").template_of, None);
    }

    #[cfg(unix)]
    #[test]
    fn writes_never_follow_a_symlink_out_of_the_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Notes");
        let outside = dir.path().join("outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();
        // One link points at a file that doesn't exist yet, one at a folder
        std::os::unix::fs::symlink(outside.join("new.md"), root.join("Dangling.md")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("Linked")).unwrap();

        assert!(write(&root, "Dangling.md", "x").is_err());
        assert!(write(&root, "Linked/Page.md", "x").is_err());
        assert!(write_bytes(&root, "Linked/Deeper/Page.md", b"x").is_err());
        assert!(fs::read_dir(&outside).unwrap().next().is_none());
        write(&root, "Plain/Page.md", "fine").unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_write_replaces_the_file_whole_and_keeps_its_name_and_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(root, "Plan.md", "one\n").unwrap();
        fs::set_permissions(root.join("Plan.md"), fs::Permissions::from_mode(0o600)).unwrap();

        // `plan.md` names the same file on a case-insensitive disk such as macOS's
        let is_case_insensitive = root.join("plan.md").exists();
        let rel = if is_case_insensitive {
            "plan.md"
        } else {
            "Plan.md"
        };
        write(root, rel, "two\n").unwrap();

        let names: Vec<String> = fs::read_dir(root)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names, ["Plan.md"]);
        assert_eq!(fs::read_to_string(root.join("Plan.md")).unwrap(), "two\n");
        let mode = fs::metadata(root.join("Plan.md"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);

        // A read-only file, or one in a folder that can't be written, stays as it is
        fs::set_permissions(root.join("Plan.md"), fs::Permissions::from_mode(0o400)).unwrap();
        assert!(write(root, "Plan.md", "three\n").is_err());
        write(root, "Locked/Page.md", "one\n").unwrap();
        fs::set_permissions(root.join("Locked"), fs::Permissions::from_mode(0o500)).unwrap();
        assert!(write(root, "Locked/Page.md", "two\n").is_err());
        fs::set_permissions(root.join("Locked"), fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(fs::read_to_string(root.join("Plan.md")).unwrap(), "two\n");
        assert_eq!(
            fs::read_to_string(root.join("Locked/Page.md")).unwrap(),
            "one\n"
        );
    }

    #[test]
    fn lists_what_each_path_is_with_its_companion() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for path in [
            "README.md",
            "Trips.md",
            "Trips/Lisbon.md",
            "Books/database.yaml",
            "Books/cover.png",
        ] {
            write(root, path, "x\n").unwrap();
        }
        let listed: Vec<(String, FileKind, Option<String>, bool)> = list(root)
            .unwrap()
            .into_iter()
            .map(|e| (e.path, e.kind, e.companion, e.is_hidden))
            .collect();
        let entry = |path: &str, kind, companion: Option<&str>, is_hidden| {
            return (
                path.to_string(),
                kind,
                companion.map(String::from),
                is_hidden,
            );
        };
        assert_eq!(
            listed,
            [
                entry("Books", FileKind::Database, Some("Books.md"), false),
                entry("Books/cover.png", FileKind::Attachment, None, false),
                entry("Books/database.yaml", FileKind::Attachment, None, false),
                entry("README.md", FileKind::Page, Some("README"), true),
                entry("Trips", FileKind::Folder, Some("Trips.md"), false),
                entry("Trips.md", FileKind::Page, Some("Trips"), false),
                entry(
                    "Trips/Lisbon.md",
                    FileKind::Page,
                    Some("Trips/Lisbon"),
                    false
                ),
            ]
        );
    }

    #[test]
    fn names_blobs_like_git() {
        let dir = tempfile::tempdir().unwrap();
        crate::environment::git::run_ok(dir.path(), &["init", "-q"]).unwrap();
        let id = git::store_bytes(dir.path(), b"Hello\n").unwrap();
        assert_eq!(blob_id(b"Hello\n"), id);
    }
}
