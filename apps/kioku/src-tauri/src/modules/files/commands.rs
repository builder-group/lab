//! The app's commands for files: listing, reading, writing from a base and adding images. Writes go through
//! `pages::apply`.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::files::{self, FileEntry};
use crate::modules::pages::apply::{self, Author, Base, Done, Merge, Op};
use std::path::Path;

pub use crate::modules::pages::apply::Wrote;

#[tauri::command(async)]
#[specta::specta]
pub fn list_files(root_path: String) -> Result<Vec<FileEntry>, KiokuError> {
    return Ok(files::list(&root(&root_path)?)?);
}

/// A file's text. `NotFound` when there is no file at `path`.
#[tauri::command(async)]
#[specta::specta]
pub fn read_text(root_path: String, path: String) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let file = files::resolve(&root, &path).map_err(KiokuError::invalid)?;
    if !file.is_file() {
        return Err(KiokuError::not_found(format!("No file at {path}")));
    }
    return Ok(files::read(&root, &path)?);
}

/// Writes a file the app read and changed, such as a row with a new cell value. `base` is the text it read, `None`
/// for a file it creates. When the file changed since, such as by an agent's write, the two merge three ways, and
/// the write is refused with `ChangedSinceRead` where both change the same lines. A file with an outside change
/// waiting for review is refused too, since recording the write as the person's would also make that change theirs.
#[tauri::command(async)]
#[specta::specta]
pub fn write_text(
    root_path: String,
    path: String,
    content: String,
    base: Option<String>,
) -> Result<Wrote, KiokuError> {
    return write(&root_path, path, content, base, Merge::Refuse);
}

/// Writes a page's text the person typed from `base`, the text the page last read or wrote. When an agent wrote
/// the file meanwhile, the typing is merged with its write. Where both change the same lines the typing wins, since
/// it is what the person sees, and the answer says so, so the page can tell them.
#[tauri::command(async)]
#[specta::specta]
pub fn save_page(
    root_path: String,
    path: String,
    content: String,
    base: Option<String>,
) -> Result<Wrote, KiokuError> {
    return write(&root_path, path, content, base, Merge::KeepNew);
}

fn write(
    root_path: &str,
    path: String,
    text: String,
    base: Option<String>,
    merge: Merge,
) -> Result<Wrote, KiokuError> {
    let op = Op::Write {
        path,
        text,
        base: base.map(Base::Text).unwrap_or(Base::New),
        merge,
    };
    return match apply::apply_one(&root(root_path)?, &Author::You, op)? {
        Done::Wrote(wrote) => Ok(wrote),
        _ => Ok(Wrote::Written),
    };
}

/// Adds a file to the workspace, such as a page's uploaded icon or cover or a file block's upload, in `folder` under
/// the file's own name, with ` 2` added when that is taken, and returns its path. Pages, YAML and hidden files are
/// refused, since they would be read as pages or settings.
#[tauri::command(async)]
#[specta::specta]
pub fn add_file(
    root_path: String,
    folder: String,
    name: String,
    bytes: Vec<u8>,
) -> Result<String, KiokuError> {
    let op = Op::Add {
        folder,
        name,
        bytes,
    };
    return match apply::apply_one(&root(&root_path)?, &Author::You, op)? {
        Done::Added(path) => Ok(path),
        _ => Err(KiokuError::from("The image wasn't added")),
    };
}

/// Like `add_file` for a file the person picked in the app's file dialog, by its absolute path
#[tauri::command(async)]
#[specta::specta]
pub fn copy_file(root_path: String, folder: String, source: String) -> Result<String, KiokuError> {
    let source = Path::new(&source);
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .ok_or_else(|| KiokuError::invalid(format!("{} isn't a file", source.display())))?;
    if !files::is_image(&name) {
        return Err(KiokuError::invalid(format!(
            "{name} isn't an image. Choose a PNG, JPG, GIF, SVG or WebP file."
        )));
    }
    let bytes = std::fs::read(source).map_err(|e| format!("Can't read {name}: {e}"))?;
    return add_file(root_path, folder, name, bytes);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
    use crate::modules::database::commands::link_row;
    use crate::modules::files::trust;
    use crate::modules::history::agent_edits;
    use crate::modules::testing::write_text;
    use crate::modules::testing::*;

    #[test]
    fn writes_to_a_page_with_an_outside_change_are_refused() {
        let (dir, root) = workspace();
        std::fs::write(dir.path().join("Goals/Run.md"), "---\nTerm: Agent\n---\n").unwrap();

        let write = write_text(root.clone(), "Goals/Run.md".into(), "mine\n".into());
        let link = link_row(
            root.clone(),
            "Goals".into(),
            "Goals/Run.md".into(),
            "Pillar".into(),
            "Pillars/Health.md".into(),
            true,
        );

        assert_eq!(write.unwrap_err().kind, ErrorKind::OutsideChanged);
        assert_eq!(link.unwrap_err().kind, ErrorKind::OutsideChanged);
        assert_eq!(
            read_text(root.clone(), "Goals/Run.md".into()).unwrap(),
            "---\nTerm: Agent\n---\n"
        );
        assert_eq!(
            origin_of(&root, "Goals/Run.md"),
            Some(trust::Origin::Outside)
        );
    }

    #[test]
    fn saving_a_page_merges_with_an_agents_write_since_it_was_read() {
        let (dir, root) = workspace();
        write_text(
            root.clone(),
            "Plan.md".into(),
            "One\n\nTwo\n\nThree\n".into(),
        )
        .unwrap();
        let agent = agent_edits::Agent {
            name: "Claude Code".to_string(),
            session: "s1".to_string(),
        };
        let base = agent_edits::disk_blob(dir.path(), "Plan.md").unwrap();
        let edit = |text: &str| Edit::Text {
            base: base.clone(),
            text: text.to_string(),
        };
        agent_write(
            dir.path(),
            &agent,
            "Plan.md",
            edit("One\n\nTwo\n\nThree by agent\n"),
            "Why",
            None,
        )
        .unwrap();

        // Typed from the text before the agent's write
        let typed = "One typed\n\nTwo\n\nThree\n";
        let before = Some("One\n\nTwo\n\nThree\n".to_string());
        assert_eq!(
            save_page(root.clone(), "Plan.md".into(), typed.into(), before.clone()),
            Ok(Wrote::Merged)
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("Plan.md")).unwrap(),
            "One typed\n\nTwo\n\nThree by agent\n"
        );
        // Where both change the same lines, the typing wins, and the answer says so
        let typed = "One typed\n\nTwo\n\nThree typed\n";
        let before = Some("One typed\n\nTwo\n\nThree\n".to_string());
        assert_eq!(
            save_page(root, "Plan.md".into(), typed.into(), before),
            Ok(Wrote::Replaced)
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("Plan.md")).unwrap(),
            typed
        );
    }

    #[test]
    fn adds_files_next_to_a_page_under_a_free_name() {
        let (dir, root) = workspace();
        let first = add_file(
            root.clone(),
            "Trip".into(),
            "pho/to.PNG".into(),
            b"a".to_vec(),
        );
        assert_eq!(first.unwrap(), "Trip/pho to.png");
        let second = add_file(
            root.clone(),
            "Trip".into(),
            "pho to.png".into(),
            b"b".to_vec(),
        );
        assert_eq!(second.unwrap(), "Trip/pho to 2.png");
        assert_eq!(
            std::fs::read(dir.path().join("Trip/pho to 2.png")).unwrap(),
            b"b"
        );
        // The app wrote it, so it is the person's change, not one to review
        assert_eq!(
            origin_of(&root, "Trip/pho to.png"),
            Some(trust::Origin::You)
        );
        // Any file a file block uploads, but never a page or settings, which would be read as one
        let report = add_file(
            root.clone(),
            "Trip".into(),
            "report.pdf".into(),
            b"x".to_vec(),
        );
        assert_eq!(report.unwrap(), "Trip/report.pdf");
        assert!(add_file(root.clone(), "".into(), "notes.md".into(), b"x".to_vec()).is_err());
        assert!(add_file(
            root.clone(),
            "Trip".into(),
            "database.yaml".into(),
            b"x".to_vec()
        )
        .is_err());
        assert!(add_file(root, "../out".into(), "a.png".into(), b"x".to_vec()).is_err());
    }

    #[test]
    fn a_write_from_an_older_read_merges_with_an_agents_write_or_is_refused() {
        let (dir, root) = saved_plan();
        // The app reads the file, then an agent's write lands before the app writes
        let read_by_app = read(&dir, "Plan.md");
        agent_writes(
            dir.path(),
            "s1",
            "Plan.md",
            "One\n\nTwo\n\nThree\n\nFour by agent\n",
        );

        let wrote = super::write_text(
            root.clone(),
            "Plan.md".into(),
            "One set\n\nTwo\n\nThree\n\nFour\n".into(),
            Some(read_by_app.clone()),
        );
        assert_eq!(wrote, Ok(Wrote::Merged));
        assert_eq!(
            read(&dir, "Plan.md"),
            "One set\n\nTwo\n\nThree\n\nFour by agent\n"
        );

        // The same lines: refused, and the agent's write stays
        let stale = "One set\n\nTwo\n\nThree\n\nFour\n".to_string();
        let wrote = super::write_text(
            root.clone(),
            "Plan.md".into(),
            "One set\n\nTwo\n\nThree\n\nFour by app\n".into(),
            Some(stale),
        );
        assert_eq!(wrote.unwrap_err().kind, ErrorKind::ChangedSinceRead);
        assert_eq!(
            read(&dir, "Plan.md"),
            "One set\n\nTwo\n\nThree\n\nFour by agent\n"
        );

        // A file the app means to create that is there meanwhile, and one deleted since it was read
        let create = super::write_text(root.clone(), "Plan.md".into(), "New\n".into(), None);
        assert_eq!(create.unwrap_err().kind, ErrorKind::CreatedMeanwhile);
        std::fs::remove_file(dir.path().join("Journal.md")).unwrap();
        trust::trust_current(dir.path(), &["Journal.md".to_string()]).unwrap();
        let edit = super::write_text(root, "Journal.md".into(), "x\n".into(), Some("y\n".into()));
        assert_eq!(edit.unwrap_err().kind, ErrorKind::DeletedSinceRead);
    }
}
