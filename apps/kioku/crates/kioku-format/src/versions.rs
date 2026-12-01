//! The format's families and their versions, the format spec's "Versions", in the spirit of versjon: each family's
//! current version follows from its list of migrations, and `migrate` moves a text of an older version to the
//! current one a step at a time, checking each step's output. Pages carry no version of their own: the `workspace` family, tagged
//! in `kioku.yaml`, covers them.
//!
//! Every family is at version 1, so the lists are empty. The update step that runs them over a workspace's files,
//! one explicit step that becomes one version, comes with the first breaking change after release.

/// A family of the format, which one version covers
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Family {
    /// `kioku.yaml` and every page: frontmatter, Markdown and containers
    Workspace,
    /// A `database.yaml`
    Database,
    /// A ` ```kioku-view ` block's YAML
    View,
}

/// One step: a text of `family` at version `from` moved to `from + 1`
#[derive(Clone, Copy)]
pub struct Migration {
    pub family: Family,
    pub from: u32,
    /// The text at the next version. Pure, so every device writes the same bytes.
    pub run: fn(&str) -> Result<String, String>,
    /// Whether a text reads as the next version, which every step's output must
    pub check: fn(&str) -> Result<(), String>,
}

/// This build's migrations, oldest first
pub const MIGRATIONS: &[Migration] = &[];

/// The version this build reads and writes of `family`: 1, and one more for each of its migrations in `migrations`
pub fn current(migrations: &[Migration], family: Family) -> u32 {
    return 1 + migrations.iter().filter(|m| m.family == family).count() as u32;
}

/// `text`, of `family` at version `from`, moved to the current version by each migration from `from` on, each
/// output checked before the next step runs. A version newer than the chain knows is refused, since this build
/// can't read it.
pub fn migrate(
    migrations: &[Migration],
    family: Family,
    from: u32,
    text: &str,
) -> Result<String, String> {
    let current = current(migrations, family);
    if from > current {
        return Err(format!(
            "version {from} is newer than this build's {current}"
        ));
    }
    let mut now = text.to_string();
    for version in from.max(1)..current {
        let step = migrations
            .iter()
            .find(|m| m.family == family && m.from == version)
            .ok_or_else(|| format!("no step from version {version}"))?;
        now = (step.run)(&now).map_err(|e| format!("step from version {version}: {e}"))?;
        (step.check)(&now).map_err(|e| {
            format!(
                "step from version {version} doesn't read as {}: {e}",
                version + 1
            )
        })?;
    }
    return Ok(now);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up step of `view`, the format spec's example: `limit` renamed `page_size`
    fn page_size(text: &str) -> Result<String, String> {
        return Ok(text.replace("limit:", "page_size:"));
    }

    fn has_no_limit(text: &str) -> Result<(), String> {
        return match text.contains("limit:") {
            true => Err("`limit` is gone in this version".to_string()),
            false => Ok(()),
        };
    }

    /// A made-up step that leaves the old form, which its check catches
    fn forgets(text: &str) -> Result<String, String> {
        return Ok(text.to_string());
    }

    #[test]
    fn this_build_is_at_version_one_of_every_family() {
        for family in [Family::Workspace, Family::Database, Family::View] {
            assert_eq!(current(MIGRATIONS, family), 1);
            assert_eq!(migrate(MIGRATIONS, family, 1, "a: 1\n").unwrap(), "a: 1\n");
        }
    }

    #[test]
    fn the_chain_runs_each_step_from_the_texts_version_and_checks_it() {
        let chain = [Migration {
            family: Family::View,
            from: 1,
            run: page_size,
            check: has_no_limit,
        }];
        assert_eq!(current(&chain, Family::View), 2);
        assert_eq!(current(&chain, Family::Database), 1);
        assert_eq!(
            migrate(&chain, Family::View, 1, "database: books\nlimit: 10\n").unwrap(),
            "database: books\npage_size: 10\n"
        );
        // A text at the current version runs no step, and a newer one is refused
        assert_eq!(
            migrate(&chain, Family::View, 2, "limit: 3\n").unwrap(),
            "limit: 3\n"
        );
        assert!(migrate(&chain, Family::View, 3, "").is_err());

        let broken = [Migration {
            family: Family::View,
            from: 1,
            run: forgets,
            check: has_no_limit,
        }];
        let error = migrate(&broken, Family::View, 1, "limit: 10\n").unwrap_err();
        assert!(error.contains("doesn't read as 2"), "{error}");
    }
}
