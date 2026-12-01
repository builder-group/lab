//! The update step, SPEC section 15: the migrations that move a workspace's files from an older version of their
//! format to the current one, one step per family and version, run in order. A step only removes or renames, since
//! adding never changes a version, and an old name never gets a new meaning, so a file without the old form is left
//! as it is.
//!
//! The app runs the chain as one op that becomes one version, "Update this workspace's files", over every file of an
//! older family: the pages and `kioku.yaml` for `workspace`, each `database.yaml` for `database`. Until then such
//! files are read-only. A later naming style, such as a title's own letters for file names, would be a `workspace`
//! step too, renaming files rather than changing their text.
//!
//! Kioku's format is at its first version, so this build's chain has no steps; `Chain::new` builds others, which the
//! tests use to prove the mechanism.

use crate::format::{self, Format};
use crate::names;
use std::collections::BTreeMap;

/// One migration: the files of `format` from version `from` to `from + 1`
#[derive(Clone, Copy)]
pub struct Step {
    pub format: Format,
    pub from: u32,
    /// The file's text in the next version, `None` when it holds nothing of the old form. `path` is the file's,
    /// so a `workspace` step can tell a page from `kioku.yaml`. It is pure: the same text gives the same bytes on
    /// every device.
    pub run: fn(path: &str, text: &str) -> Result<Option<String>, String>,
}

/// The current version of each family and the steps that lead to it
pub struct Chain {
    current: BTreeMap<Format, u32>,
    steps: Vec<Step>,
}

impl Chain {
    /// This build's chain
    pub fn kioku() -> Chain {
        let current = Format::ALL.iter().map(|f| (*f, f.current())).collect();
        return Chain {
            current,
            steps: Vec::new(),
        };
    }

    /// A chain with other current versions and steps. A family's version without a step changes no file but its tag.
    pub fn new(current: &[(Format, u32)], steps: Vec<Step>) -> Chain {
        let mut chain = Chain::kioku();
        chain.current.extend(current.iter().copied());
        chain.steps = steps;
        return chain;
    }

    pub fn current(&self, format: Format) -> u32 {
        return self
            .current
            .get(&format)
            .copied()
            .unwrap_or(format.current());
    }

    /// The family a file belongs to: `database` for a `database.yaml`, `workspace` for a page and `kioku.yaml`,
    /// `None` for any other file, which no step changes
    pub fn family(path: &str) -> Option<Format> {
        if names::is_database_file(path) {
            return Some(Format::Database);
        }
        if names::is_page(path) || path == Format::Workspace.file() {
            return Some(Format::Workspace);
        }
        return None;
    }

    /// The file at `path` with `text`, of `format` at version `from`, moved to the current version: each step from
    /// `from` on in turn, then the new tag when the file is the one that carries it. `None` when nothing changes.
    pub fn update(
        &self,
        format: Format,
        from: u32,
        path: &str,
        text: &str,
    ) -> Result<Option<String>, String> {
        let current = self.current(format);
        if from >= current {
            return Ok(None);
        }
        let mut now = text.to_string();
        for version in from..current {
            let steps = self
                .steps
                .iter()
                .filter(|step| step.format == format && step.from == version);
            for step in steps {
                if let Some(next) = (step.run)(path, &now).map_err(|e| {
                    return format!(
                        "{path} can't be updated from {} to {}: {e}",
                        format.tag(version),
                        format.tag(version + 1)
                    );
                })? {
                    now = next;
                }
            }
        }
        if names::name_of(path) == format.file() {
            now = format::with_tag(&now, format, current);
        }
        return Ok((now != text).then_some(now));
    }

    /// The version jumps an update makes, for the version's message: `workspace@1→2`, one per family that moves
    pub fn jumps(&self, from: &[(Format, u32)]) -> Vec<String> {
        return from
            .iter()
            .filter(|(format, version)| *version < self.current(*format))
            .map(|(format, version)| format!("{}→{}", format.tag(*version), self.current(*format)))
            .collect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frontmatter;

    /// A made-up step 1 to 2 of `database`: views' `limit` renamed `page_size`, the example SPEC 15 gives
    fn page_size(_path: &str, text: &str) -> Result<Option<String>, String> {
        if !text.contains("limit:") {
            return Ok(None);
        }
        return Ok(Some(text.replace("limit:", "page_size:")));
    }

    /// A made-up step 2 to 3 of `database`, which can only run after the first
    fn rows_per_page(_path: &str, text: &str) -> Result<Option<String>, String> {
        return Ok(text
            .contains("page_size:")
            .then(|| text.replace("page_size:", "rows:")));
    }

    /// A made-up step 1 to 2 of `workspace`: a page's `cover_offset` renamed `cover_position`
    fn cover_position(path: &str, text: &str) -> Result<Option<String>, String> {
        if !names::is_page(path) {
            return Ok(None);
        }
        return match frontmatter::rename_key(text, "cover_offset", "cover_position") {
            Ok(next) => Ok((next != text).then_some(next)),
            Err(refusal) => Err(refusal.message(path)),
        };
    }

    fn chain() -> Chain {
        return Chain::new(
            &[(Format::Database, 3), (Format::Workspace, 2)],
            vec![
                Step {
                    format: Format::Database,
                    from: 2,
                    run: rows_per_page,
                },
                Step {
                    format: Format::Database,
                    from: 1,
                    run: page_size,
                },
                Step {
                    format: Format::Workspace,
                    from: 1,
                    run: cover_position,
                },
            ],
        );
    }

    #[test]
    fn this_builds_chain_is_at_version_one_with_nothing_to_update() {
        let chain = Chain::kioku();
        assert_eq!(chain.current(Format::Workspace), 1);
        assert_eq!(
            chain
                .update(Format::Workspace, 1, "notes.md", "Hi\n")
                .unwrap(),
            None
        );
    }

    #[test]
    fn an_older_file_runs_each_step_in_order_and_takes_the_current_tag() {
        let chain = chain();
        let database = "$kioku: database@1\nviews:\n  - name: All\n    limit: 10\n";
        let updated = chain
            .update(Format::Database, 1, "books/database.yaml", database)
            .unwrap()
            .unwrap();
        assert_eq!(
            updated,
            "$kioku: database@3\nviews:\n  - name: All\n    rows: 10\n"
        );
        // From a later version only the later step runs
        let from_two = "$kioku: database@2\nviews:\n  - name: All\n    limit: 10\n";
        assert_eq!(
            chain
                .update(Format::Database, 2, "books/database.yaml", from_two)
                .unwrap()
                .unwrap(),
            "$kioku: database@3\nviews:\n  - name: All\n    limit: 10\n"
        );
        // An update of its own output changes nothing
        assert_eq!(
            chain
                .update(Format::Database, 3, "books/database.yaml", &updated)
                .unwrap(),
            None
        );
    }

    #[test]
    fn a_page_changes_only_when_it_holds_the_old_form_and_kioku_yaml_takes_the_tag() {
        let chain = chain();
        let page = "---\ntitle: Trip\ncover_offset: 0.3\n---\nText\n";
        assert_eq!(
            chain
                .update(Format::Workspace, 1, "trip.md", page)
                .unwrap()
                .unwrap(),
            "---\ntitle: Trip\ncover_position: 0.3\n---\nText\n"
        );
        assert_eq!(
            chain
                .update(Format::Workspace, 1, "notes.md", "---\ntitle: Notes\n---\n")
                .unwrap(),
            None
        );
        // A file without a tag gets one, since the update says which version the workspace is now in
        assert_eq!(
            chain
                .update(Format::Workspace, 1, "kioku.yaml", "name: Home\n")
                .unwrap()
                .unwrap(),
            "$kioku: workspace@2\nname: Home\n"
        );
        assert_eq!(
            chain.jumps(&[(Format::Workspace, 1), (Format::Database, 3)]),
            vec!["workspace@1→2"]
        );
    }

    #[test]
    fn a_step_that_fails_names_the_file_and_the_versions() {
        let chain = chain();
        let broken = "---\ncover_offset: [\n---\n";
        let error = chain
            .update(Format::Workspace, 1, "trip.md", broken)
            .unwrap_err();
        assert!(
            error.contains("trip.md can't be updated from workspace@1 to workspace@2"),
            "{error}"
        );
    }

    #[test]
    fn a_file_belongs_to_its_family() {
        assert_eq!(Chain::family("books/database.yaml"), Some(Format::Database));
        assert_eq!(Chain::family("books/dune.md"), Some(Format::Workspace));
        assert_eq!(Chain::family("kioku.yaml"), Some(Format::Workspace));
        assert_eq!(Chain::family("books/cover.png"), None);
    }
}
