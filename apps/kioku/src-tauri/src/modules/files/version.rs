//! The version a workspace's files are in, `format:` of its `kioku.yaml`. One in a version this build doesn't know is
//! shown and never written, see [`check`] and "Versions" in crates/kioku-format/SPEC.md.

use crate::common::KiokuError;
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::versions;
use std::path::Path;

/// Whether a newer Kioku saved the workspace at `root` in a version this build doesn't know
pub fn is_newer(root: &Path) -> bool {
    return std::fs::read_to_string(root.join(SETTINGS_FILE))
        .is_ok_and(|settings| versions::is_newer(&settings));
}

/// Refuses a change of the workspace at `root` while it is in a version this build doesn't know
pub fn check(root: &Path) -> Result<(), KiokuError> {
    if is_newer(root) {
        return Err(KiokuError::invalid(
            "A newer Kioku saved this workspace, so it can't be changed here. Update Kioku to edit.",
        ));
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use crate::environment::git;
    use crate::modules::history::commands::make_version;
    use crate::modules::templates::repeats;
    use crate::modules::testing::{read, workspace, write_text};
    use std::fs;

    #[test]
    fn a_workspace_a_newer_kioku_saved_is_never_written() {
        let (dir, root) = workspace();
        let write = |path: &str, text: &str| write_text(root.clone(), path.into(), text.into());
        write(
            "Journal/database.yaml",
            "templates:\n  repeat:\n    - { template: Daily, every: day }\n",
        )
        .unwrap();
        write("Journal/_templates/Daily.md", "## Plan\n").unwrap();
        write("Plan.md", "One\n").unwrap();
        make_version(root.clone(), None).unwrap();
        fs::write(dir.path().join("kioku.yaml"), "format: 2\n").unwrap();
        let versions = || git::run_ok(dir.path(), &["rev-list", "--count", "HEAD"]).unwrap();
        let before = versions();

        let refused = write("Plan.md", "Two\n").unwrap_err();
        assert!(
            refused.message.contains("Update Kioku"),
            "{}",
            refused.message
        );
        assert!(make_version(root.clone(), None).is_err());
        let now = chrono::Local::now().naive_local();
        let run = repeats::run_repeats(dir.path(), now).unwrap();

        assert_eq!(run.made, Vec::<String>::new());
        assert_eq!(read(&dir, "Plan.md"), "One\n");
        assert_eq!(versions(), before);
    }
}
