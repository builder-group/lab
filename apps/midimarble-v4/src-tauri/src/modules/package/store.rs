use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const PROJECT_FILE: &str = "project.json";
pub const PREVIOUS_SAVE_FILE: &str = "project.json1";
pub const PACKAGE_EXTENSION: &str = "marble";
const PACKAGE_FOLDERS: [&str; 5] = [
    "audio",
    "assets",
    "renders",
    ".cache",
    ".bridge",
];

#[derive(Debug, thiserror::Error)]
pub enum PackageError {
    #[error("{0} already exists")]
    AlreadyExists(String),
    #[error("{0} isn't a MidiMarble project. Choose a .marble package.")]
    NotAPackage(String),
    #[error("{0} no longer exists. If you moved it, choose it with Open Project…")]
    Gone(String),
    #[error("{name}: {reason}")]
    Io { name: String, reason: String },
}

/// Appends the `.marble` extension when the chosen path does not carry it
pub fn package_path(path: &Path) -> PathBuf {
    if path.extension().and_then(|value| value.to_str()) == Some(PACKAGE_EXTENSION) {
        return path.to_path_buf();
    }
    let mut name = path.as_os_str().to_os_string();
    name.push(".");
    name.push(PACKAGE_EXTENSION);
    return PathBuf::from(name);
}

pub fn create_package(path: &Path, project_json: &str) -> Result<PathBuf, PackageError> {
    let package = package_path(path);
    if package.exists() {
        return Err(PackageError::AlreadyExists(display(&package)));
    }
    for folder in PACKAGE_FOLDERS {
        let folder_path = package.join(folder);
        fs::create_dir_all(&folder_path).map_err(|source| io("create", &folder_path, source))?;
    }
    write_atomic(&package.join(PROJECT_FILE), project_json.as_bytes())?;
    return Ok(package);
}

pub fn read_project(package: &Path) -> Result<String, PackageError> {
    let file = package.join(PROJECT_FILE);
    if !package.exists() {
        return Err(PackageError::Gone(display(package)));
    }
    if !file.is_file() {
        return Err(PackageError::NotAPackage(display(package)));
    }
    return fs::read_to_string(&file).map_err(|source| io("read", &file, source));
}

pub fn save_project(package: &Path, project_json: &str) -> Result<(), PackageError> {
    if !package.join(PROJECT_FILE).is_file() {
        return Err(PackageError::NotAPackage(display(package)));
    }
    // Restore folders a user or sync tool removed, so later writes have a target
    for folder in PACKAGE_FOLDERS {
        let folder_path = package.join(folder);
        fs::create_dir_all(&folder_path).map_err(|source| io("create", &folder_path, source))?;
    }
    return write_atomic(&package.join(PROJECT_FILE), project_json.as_bytes());
}

/// Keeps the project file as it is now beside it, like Blender's `.blend1`, before the first save after opening:
/// autosave overwrites the rest within a second, so this is the way back after a session went wrong
pub fn keep_previous_save(package: &Path) -> Result<(), PackageError> {
    let file = package.join(PROJECT_FILE);
    if !file.is_file() {
        return Err(PackageError::NotAPackage(display(package)));
    }
    let backup = package.join(PREVIOUS_SAVE_FILE);
    fs::copy(&file, &backup).map_err(|source| io("copy", &backup, source))?;
    return Ok(());
}

/// Copies a source file into the package `audio/` folder and returns its package-relative path
pub fn import_source(package: &Path, source: &Path) -> Result<String, PackageError> {
    if !package.join(PROJECT_FILE).is_file() {
        return Err(PackageError::NotAPackage(display(package)));
    }
    let folder = package.join("audio");
    fs::create_dir_all(&folder).map_err(|source| io("create", &folder, source))?;
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("source")
        .to_string();
    let extension = source
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| format!(".{}", value.to_lowercase()))
        .unwrap_or_default();
    let mut name = format!("{}{}", stem, extension);
    let mut index = 2;
    while folder.join(&name).exists() {
        name = format!("{} {}{}", stem, index, extension);
        index += 1;
    }
    let target = folder.join(&name);
    fs::copy(source, &target).map_err(|error| io("copy", source, error))?;
    return Ok(format!("audio/{}", name));
}

/// Moves a package to a new path, such as an unsaved example to where the user saves it. A move to another
/// volume copies the package and then removes the original.
pub fn move_package(from: &Path, to: &Path) -> Result<PathBuf, PackageError> {
    if !from.join(PROJECT_FILE).is_file() {
        return Err(PackageError::NotAPackage(display(from)));
    }
    let target = package_path(to);
    if target.exists() {
        return Err(PackageError::AlreadyExists(display(&target)));
    }
    if fs::rename(from, &target).is_ok() {
        return Ok(target);
    }
    if let Err(error) = copy_dir(from, &target, &[]) {
        let _ = fs::remove_dir_all(&target);
        return Err(error);
    }
    // The whole package is at its new place now, so the move succeeded. Removing the original is tidying: if it stops
    // partway, what's left is a spare copy, and the app opens the complete one instead of a half-deleted original.
    let _ = fs::remove_dir_all(from);
    return Ok(target);
}

/// What Save As leaves out: Blender's runtime mailbox, agents' scratch and logs, caches that rebuild, and render jobs
/// in progress with their frames. Finished films stay.
const NOT_SAVED_AS: &[&str] = &[".bridge", ".cache", "agent/scratch", "agent/runs", "renders/.jobs"];

/// Copies a package to a new path for Save As…, leaving out what `NOT_SAVED_AS` names and unfinished film files
pub fn copy_package(from: &Path, to: &Path) -> Result<PathBuf, PackageError> {
    if !from.join(PROJECT_FILE).is_file() {
        return Err(PackageError::NotAPackage(display(from)));
    }
    let target = package_path(to);
    if target.exists() {
        return Err(PackageError::AlreadyExists(display(&target)));
    }
    if let Err(error) = copy_dir(from, &target, NOT_SAVED_AS) {
        let _ = fs::remove_dir_all(&target);
        return Err(error);
    }
    return Ok(target);
}

/// Copies a folder, skipping the paths in `skip` (relative to `from`, `/`-separated) and unfinished `*.partial.*` files
fn copy_dir(from: &Path, to: &Path, skip: &[&str]) -> Result<(), PackageError> {
    copy_dir_below(from, to, skip, "")
}

fn copy_dir_below(from: &Path, to: &Path, skip: &[&str], relative: &str) -> Result<(), PackageError> {
    fs::create_dir_all(to).map_err(|source| io("create", to, source))?;
    for entry in fs::read_dir(from).map_err(|source| io("read", from, source))? {
        let entry = entry.map_err(|source| io("read", from, source))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let path_here = if relative.is_empty() { name.clone() } else { format!("{}/{}", relative, name) };
        if skip.contains(&path_here.as_str()) || (!skip.is_empty() && name.contains(".partial.")) {
            continue;
        }
        let source_path = entry.path();
        let target_path = to.join(entry.file_name());
        let is_dir = entry
            .file_type()
            .map_err(|source| io("read", &source_path, source))?
            .is_dir();
        if is_dir {
            copy_dir_below(&source_path, &target_path, skip, &path_here)?;
        } else {
            fs::copy(&source_path, &target_path)
                .map_err(|source| io("copy", &source_path, source))?;
        }
    }
    return Ok(());
}

/// Writes through a sibling temporary file and a rename so a crash never leaves a partial file
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), PackageError> {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or_default();
    let temporary = path.with_extension(format!("tmp-{}", nanos));
    let mut file =
        fs::File::create(&temporary).map_err(|source| io("write", &temporary, source))?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|source| io("write", &temporary, source))?;
    fs::rename(&temporary, path).map_err(|source| io("replace", path, source))?;
    return Ok(());
}

/// The system's reason in its own words, without its error number; `action` is for the log
pub(super) fn io(action: &'static str, path: &Path, source: std::io::Error) -> PackageError {
    eprintln!("{action} {}: {source}", path.display());
    let reason = source.to_string();
    return PackageError::Io {
        name: display(path),
        reason: reason.split(" (os error").next().unwrap_or(&reason).to_string(),
    };
}

/// A person knows a file by its name, not its whole path
fn display(path: &Path) -> String {
    return path.file_name().map_or_else(|| path.display().to_string(), |name| name.to_string_lossy().into_owned());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temporary_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "midimarble-package-{}-{}",
            name,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        return root;
    }

    #[test]
    fn creates_reads_and_saves_a_package() {
        let root = temporary_root("roundtrip");
        let package = create_package(&root.join("Song"), "{\"a\":1}").unwrap();
        assert_eq!(package, root.join("Song.marble"));
        assert!(package.join("audio").is_dir());
        assert_eq!(read_project(&package).unwrap(), "{\"a\":1}");
        save_project(&package, "{\"a\":2}").unwrap();
        assert_eq!(read_project(&package).unwrap(), "{\"a\":2}");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn keeps_the_previous_save() {
        let root = temporary_root("previous");
        let package = create_package(&root.join("Song"), "{\"a\":1}").unwrap();
        keep_previous_save(&package).unwrap();
        save_project(&package, "{\"a\":2}").unwrap();
        assert_eq!(fs::read_to_string(package.join(PREVIOUS_SAVE_FILE)).unwrap(), "{\"a\":1}");
        assert_eq!(read_project(&package).unwrap(), "{\"a\":2}");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn opens_a_moved_package() {
        let root = temporary_root("moved");
        let package = create_package(&root.join("Song.marble"), "{}").unwrap();
        let moved = root.join("Elsewhere.marble");
        fs::rename(&package, &moved).unwrap();
        assert_eq!(read_project(&moved).unwrap(), "{}");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn imports_sources_with_unique_names() {
        let root = temporary_root("import");
        let package = create_package(&root.join("Song"), "{}").unwrap();
        let source = root.join("Theme.MID");
        fs::write(&source, b"MThd").unwrap();
        assert_eq!(import_source(&package, &source).unwrap(), "audio/Theme.mid");
        assert_eq!(
            import_source(&package, &source).unwrap(),
            "audio/Theme 2.mid"
        );
        assert_eq!(
            fs::read(package.join("audio/Theme 2.mid")).unwrap(),
            b"MThd"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn moves_a_package_with_its_files() {
        let root = temporary_root("move");
        let package = create_package(&root.join("Jingle Bells"), "{}").unwrap();
        fs::write(package.join("audio/song.mid"), b"MThd").unwrap();
        let moved = move_package(&package, &root.join("Mine")).unwrap();
        assert_eq!(moved, root.join("Mine.marble"));
        assert!(!package.exists());
        assert_eq!(fs::read(moved.join("audio/song.mid")).unwrap(), b"MThd");
        assert_eq!(read_project(&moved).unwrap(), "{}");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_a_move_onto_an_existing_package() {
        let root = temporary_root("move-existing");
        let package = create_package(&root.join("A"), "{}").unwrap();
        create_package(&root.join("B"), "{}").unwrap();
        assert!(matches!(
            move_package(&package, &root.join("B.marble")),
            Err(PackageError::AlreadyExists(_))
        ));
        assert!(package.join(PROJECT_FILE).is_file());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copies_a_package_for_save_as() {
        let root = temporary_root("save-as");
        let package = create_package(&root.join("Jingle Bells"), "{}").unwrap();
        fs::write(package.join("audio/song.mid"), b"MThd").unwrap();
        fs::create_dir_all(package.join(".bridge/outbox")).unwrap();
        fs::create_dir_all(package.join("agent/scratch")).unwrap();
        fs::write(package.join("agent/scratch/try.py"), "x").unwrap();
        fs::create_dir_all(package.join("agent/notes")).unwrap();
        fs::write(package.join("agent/notes/look.md"), "warm").unwrap();
        fs::create_dir_all(package.join("renders/.jobs/1")).unwrap();
        fs::write(package.join("renders/.jobs/1/frame-0001.png"), b"png").unwrap();
        fs::write(package.join("renders/Film.mp4"), b"film").unwrap();
        fs::write(package.join("renders/Film.partial.mp4"), b"half").unwrap();
        fs::create_dir_all(package.join(".cache")).unwrap();
        fs::write(package.join(".cache/waveform.bin"), b"cache").unwrap();
        let copy = copy_package(&package, &root.join("Copy")).unwrap();
        // Finished films come along; caches, render jobs and unfinished films don't
        assert!(copy.join("renders/Film.mp4").is_file());
        assert!(!copy.join("renders/.jobs").exists());
        assert!(!copy.join("renders/Film.partial.mp4").exists());
        assert!(!copy.join(".cache").exists());
        assert_eq!(copy, root.join("Copy.marble"));
        assert!(package.join(PROJECT_FILE).is_file());
        assert_eq!(fs::read(copy.join("audio/song.mid")).unwrap(), b"MThd");
        assert!(!copy.join(".bridge").exists());
        assert!(!copy.join("agent/scratch").exists());
        assert!(copy.join("agent/notes/look.md").is_file());
        assert!(matches!(
            copy_package(&package, &copy),
            Err(PackageError::AlreadyExists(_))
        ));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copies_nested_folders() {
        let root = temporary_root("copy");
        let package = create_package(&root.join("A"), "{}").unwrap();
        fs::write(package.join("assets/item.txt"), b"x").unwrap();
        copy_dir(&package, &root.join("Copy.marble"), &[]).unwrap();
        assert_eq!(
            fs::read(root.join("Copy.marble/assets/item.txt")).unwrap(),
            b"x"
        );
        assert!(root.join("Copy.marble/.bridge").is_dir());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_existing_and_invalid_packages() {
        let root = temporary_root("invalid");
        create_package(&root.join("Song"), "{}").unwrap();
        assert!(matches!(
            create_package(&root.join("Song"), "{}"),
            Err(PackageError::AlreadyExists(_))
        ));
        assert!(matches!(
            read_project(&root),
            Err(PackageError::NotAPackage(_))
        ));
        fs::remove_dir_all(root).unwrap();
    }
}
