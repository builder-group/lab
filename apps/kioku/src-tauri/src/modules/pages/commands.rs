//! The app's commands for pages: removing, and renaming or moving with the links and database names that
//! point at them. Both go through `pages::apply`.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::pages::apply::{self, Author, Op};

#[tauri::command(async)]
#[specta::specta]
pub fn remove_path(root_path: String, path: String) -> Result<(), KiokuError> {
    apply::apply_one(&root(&root_path)?, &Author::You, Op::Delete { path })?;
    return Ok(());
}

#[tauri::command(async)]
#[specta::specta]
pub fn rename_path(root_path: String, from: String, to: String) -> Result<(), KiokuError> {
    apply::apply_one(&root(&root_path)?, &Author::You, Op::Rename { from, to })?;
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
    use crate::modules::changes::commands::changes;
    use crate::modules::files::commands::read_text;
    use crate::modules::files::trust;
    use crate::modules::testing::*;

    #[test]
    fn renaming_a_page_rewrites_links_to_it() {
        let (_dir, root) = workspace();
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert_eq!(
            read("Goals/Squat.md"),
            "---\nPillar: \"[[Body]]\"\nTerm: Short\n---\nFor [[Body#Strength]].\n"
        );
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Pillars/Body|my health]] and [[Body]].\n"
        );
        // The rewritten files are the app's own edits, not changes waiting for review
        let outside: Vec<String> = changes(root.clone())
            .unwrap()
            .into_iter()
            .filter(|c| c.change.origin == trust::Origin::Outside)
            .map(|c| c.change.path)
            .collect();
        assert!(outside.is_empty(), "{outside:?}");
    }

    #[test]
    fn a_title_two_pages_share_keeps_links_by_title_outside_relations() {
        let (_dir, root) = workspace();
        write_text(
            root.clone(),
            "Archive/Health.md".into(),
            "Old notes\n".into(),
        )
        .unwrap();
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert!(read("Goals/Squat.md").starts_with("---\nPillar: \"[[Body]]\""));
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Pillars/Body|my health]] and [[Health]].\n"
        );
    }

    #[test]
    fn renaming_leaves_rewritten_outside_changes_for_review() {
        let (dir, root) = workspace();
        let agent = "Felt good, see [[Pillars/Health|my health]] and [[Health]]. Agent was here.\n";
        std::fs::write(dir.path().join("Journal.md"), agent).unwrap();
        std::fs::write(dir.path().join("Goals/Run.md"), "---\nTerm: Agent\n---\n").unwrap();

        let moved = rename_path(root.clone(), "Goals/Run.md".into(), "Goals/Jog.md".into());
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();

        assert_eq!(moved.unwrap_err().kind, ErrorKind::OutsideChanged);
        assert_eq!(
            read_text(root.clone(), "Journal.md".into()).unwrap(),
            "Felt good, see [[Pillars/Body|my health]] and [[Body]]. Agent was here.\n"
        );
        assert_eq!(origin_of(&root, "Journal.md"), Some(trust::Origin::Outside));
        assert_eq!(origin_of(&root, "Goals/Squat.md"), Some(trust::Origin::You));
    }

    #[test]
    fn renaming_a_database_folder_rewrites_what_names_it() {
        let (_dir, root) = workspace();
        let dashboard =
            "# Home\n\n```kioku-view\ndatabase: Pillars # all of them\nview: All\n```\n";
        write_text(root.clone(), "Home.md".into(), dashboard.into()).unwrap();

        rename_path(root.clone(), "Pillars".into(), "Life/Areas".into()).unwrap();

        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert!(read("Goals/database.yaml").contains("    database: Areas\n"));
        assert_eq!(
            read("Home.md"),
            "# Home\n\n```kioku-view\ndatabase: Areas # all of them\nview: All\n```\n"
        );
        assert_eq!(
            read("Journal.md"),
            "Felt good, see [[Life/Areas/Health|my health]] and [[Health]].\n"
        );
        // A link by title still names the moved page, so it stays as written
        assert!(read("Goals/Squat.md").contains("Pillar: \"[[Health]]\""));
        let outside: Vec<String> = changes(root.clone())
            .unwrap()
            .into_iter()
            .filter(|c| c.change.origin == trust::Origin::Outside)
            .map(|c| c.change.path)
            .collect();
        assert!(outside.is_empty(), "{outside:?}");
    }
}
