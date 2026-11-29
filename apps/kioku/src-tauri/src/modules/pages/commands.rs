//! The app's commands for pages: removing, renaming or moving with what belongs to them and what points at them,
//! resolving links, and changing properties. Changes go through `pages::apply`.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::pages::apply::{self, Author, Base, Done, Op, Relocated};
use crate::modules::pages::frontmatter;
use crate::modules::pages::resolve::{self, LinkTarget};
use serde::Deserialize;
use serde_json::{Map, Value};

#[tauri::command(async)]
#[specta::specta]
pub fn remove_path(root_path: String, path: String) -> Result<(), KiokuError> {
    apply::apply_one(&root(&root_path)?, &Author::You, Op::Delete { path })?;
    return Ok(());
}

/// Renames or moves a page or folder to `to` with its folder of subpages and images, its database's templates, its
/// favourites and the links and database names that point at it, as one change, see `pages::rename`. A name a file
/// has there is refused with `createdMeanwhile`, a title the database has with `invalid`.
#[tauri::command(async)]
#[specta::specta]
pub fn rename_path(root_path: String, from: String, to: String) -> Result<Relocated, KiokuError> {
    let op = Op::Rename { from, to };
    return relocated(apply::apply_one(&root(&root_path)?, &Author::You, op)?);
}

/// Moves a page or folder into `folder`, `""` for the top level, like `rename_path` under its own name, or with ` 2`
/// added when that is taken there
#[tauri::command(async)]
#[specta::specta]
pub fn move_path(root_path: String, path: String, folder: String) -> Result<Relocated, KiokuError> {
    let op = Op::Move { from: path, folder };
    return relocated(apply::apply_one(&root(&root_path)?, &Author::You, op)?);
}

fn relocated(done: Done) -> Result<Relocated, KiokuError> {
    return match done {
        Done::Moved(relocated) => Ok(relocated),
        _ => Err(KiokuError::from("Nothing was moved")),
    };
}

/// What each of `links`, as written between the brackets in the page at `from`, names, see `pages::resolve`
#[tauri::command(async)]
#[specta::specta]
pub fn resolve_links(
    root_path: String,
    from: String,
    links: Vec<String>,
) -> Result<Vec<LinkTarget>, KiokuError> {
    return Ok(resolve::resolve_links(&root(&root_path)?, &from, &links)?);
}

/// `text` with the links whose target is `link`'s pointed at the page at `path` as `[[Folder/Title]]`, for picking
/// the page an ambiguous link means
#[tauri::command(async)]
#[specta::specta]
pub fn with_link_pointed(text: String, link: String, path: String) -> Result<String, KiokuError> {
    return Ok(resolve::with_link_pointed(&text, &link, &path));
}

/// Properties to change: values to set, where `null` removes, and names to remove
#[derive(Debug, Clone, Default, Deserialize, specta::Type)]
pub struct PropertyChanges {
    #[serde(default)]
    #[specta(type = std::collections::HashMap<String, specta_typescript::Unknown>)]
    pub set: Map<String, Value>,
    #[serde(default)]
    pub remove: Vec<String>,
}

/// Changes properties in a page's frontmatter, only their lines, and returns the page's text after. `base` is the
/// text the app read: a property an agent changed since to another value is refused with `changedSinceRead`, and
/// other changes since stay. A frontmatter that can't be read is refused with `invalid`.
#[tauri::command(async)]
#[specta::specta]
pub fn set_properties(
    root_path: String,
    path: String,
    changes: PropertyChanges,
    base: String,
) -> Result<String, KiokuError> {
    let op = Op::SetProperties {
        path,
        set: changes.set,
        remove: changes.remove,
        base: Base::Text(base),
    };
    return match apply::apply_one(&root(&root_path)?, &Author::You, op)? {
        Done::Properties { text, .. } => Ok(text),
        _ => Err(KiokuError::from("The properties weren't set")),
    };
}

/// `text` with properties changed like `set_properties` does, for a page not written yet, such as a new row or a
/// page from a template that waits in memory for its first edit
#[tauri::command(async)]
#[specta::specta]
pub fn with_properties(text: String, changes: PropertyChanges) -> Result<String, KiokuError> {
    return frontmatter::set(&text, &changes.set, &changes.remove)
        .map_err(|refusal| KiokuError::invalid(refusal.message("the page")));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
    use crate::modules::changes::commands::changes;
    use crate::modules::files::commands::read_text;
    use crate::modules::files::trust;
    use crate::modules::testing::*;
    use serde_json::json;

    fn props(pairs: &[(&str, Value)]) -> PropertyChanges {
        let set = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect();
        return PropertyChanges {
            set,
            remove: Vec::new(),
        };
    }

    #[test]
    fn setting_properties_keeps_an_agents_write_since_of_other_lines() {
        let (dir, root) = workspace();
        let path = "Goals/Lift.md";
        let row = "---\n# from the template\nTerm: Short\nPillar: \"[[Health]]\"\n---\nNotes\n";
        write_text(root.clone(), path.into(), row.into()).unwrap();
        let by_agent = row
            .replace("[[Health]]", "[[Career]]")
            .replace("Notes", "Notes by the agent");
        agent_writes(dir.path(), "s1", path, &by_agent);

        // Made from the text before the agent's write, it changes only the Term line of the file as it is now
        let set = |changes: PropertyChanges, base: &str| {
            return set_properties(root.clone(), path.into(), changes, base.into());
        };
        let text = set(props(&[("Term", json!("Long"))]), row).unwrap();
        assert_eq!(text, by_agent.replace("Term: Short", "Term: Long"));
        assert_eq!(read(&dir, path), text);

        // The agent changes Term again: setting it from the older text is refused, unless to the agent's value
        agent_writes(dir.path(), "s1", path, &text.replace("Long", "Medium"));
        let refused = set(props(&[("Term", json!("Short"))]), &text).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::ChangedSinceRead);
        assert!(set(props(&[("Term", json!("Medium"))]), &text).is_ok());
        let now = read(&dir, path);
        let remove = PropertyChanges {
            set: Map::new(),
            remove: vec!["Pillar".into()],
        };
        let removed = set(remove, &now).unwrap();
        assert_eq!(
            removed,
            "---\n# from the template\nTerm: Medium\n---\nNotes by the agent\n"
        );
    }

    #[test]
    fn setting_properties_refuses_what_it_cant_write() {
        let (dir, root) = workspace();
        let term = props(&[("Term", json!("Long"))]);
        let broken = "---\nTerm: Short\nAuthor: [Herbert\n---\n";
        write_text(root.clone(), "Goals/Broken.md".into(), broken.into()).unwrap();
        let refused = set_properties(
            root.clone(),
            "Goals/Broken.md".into(),
            term.clone(),
            broken.into(),
        )
        .unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        assert!(
            refused
                .message
                .contains("frontmatter of Broken can't be read"),
            "{}",
            refused.message
        );
        assert_eq!(read(&dir, "Goals/Broken.md"), broken);

        let outside = "---\nTerm: Agent\n---\n";
        std::fs::write(dir.path().join("Goals/Run.md"), outside).unwrap();
        let refused = set_properties(
            root.clone(),
            "Goals/Run.md".into(),
            term.clone(),
            outside.into(),
        )
        .unwrap_err();
        assert_eq!(refused.kind, ErrorKind::OutsideChanged);
        assert_eq!(
            refused.message,
            "Run changed outside Kioku. Review the change first."
        );

        let schema = read(&dir, "Goals/database.yaml");
        let refused = set_properties(root.clone(), "Goals/database.yaml".into(), term, schema);
        assert_eq!(refused.unwrap_err().kind, ErrorKind::Invalid);
    }

    #[test]
    fn a_page_not_written_yet_gets_its_properties_the_same_way() {
        let text = with_properties(
            "Body\n".into(),
            props(&[("Status", json!("Done")), ("Tags", json!(["a", "b"]))]),
        )
        .unwrap();
        assert_eq!(text, "---\nStatus: Done\nTags: [a, b]\n---\nBody\n");
    }

    #[test]
    fn a_rename_leaves_links_in_code_as_written() {
        let (_dir, root) = workspace();
        let page = "See [[Health]], not `[[Health]]`.\n\n```md\n[[Health]]\n```\n";
        let only_code = "Write `[[Health]]` for a link.\n";
        write_text(root.clone(), "Notes.md".into(), page.into()).unwrap();
        write_text(root.clone(), "Help.md".into(), only_code.into()).unwrap();
        rename_path(
            root.clone(),
            "Pillars/Health.md".into(),
            "Pillars/Body.md".into(),
        )
        .unwrap();
        let read = |path: &str| read_text(root.clone(), path.into()).unwrap();
        assert_eq!(
            read("Notes.md"),
            "See [[Body]], not `[[Health]]`.\n\n```md\n[[Health]]\n```\n"
        );
        assert_eq!(read("Help.md"), only_code);
    }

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
