//! The format's families and their versions, by the format spec's "Versions".
//!
//! A file names its family and version with a `$kioku:` tag as its first key: `$kioku: workspace@1` in `kioku.yaml`,
//! which versions every page too, since pages carry no tag, and `$kioku: database@1` in a `database.yaml`. A tag is
//! read tolerantly ([`Tag::read`]): an untagged file is the current version, and one in a newer version is read but
//! never written ([`check_write`]).
//!
//! Each family's current version follows from its chain of migrations, and [`migrate`] moves a text of an older
//! version to the current one a step at a time, checking each step's output. Every family is at version 1, so every
//! chain is empty.
//!
//! Kioku's fenced blocks, ` ```kioku-view@1 `, carry their family's version too ([`Family::FENCES`]). This crate owns
//! those versions with the rest, since a version moves only with a migration here; `kioku-markdown` reads and writes
//! a fence's `@N` as grammar and knows no numbers, so a writer of a new block names [`Family::current`].
//!
//! ```
//! use kioku_format::versions::{check_write, Family, Tag, WriteError};
//!
//! assert_eq!(Family::Database.tag_line(), "$kioku: database@1\n");
//! let tag = Tag::read("$kioku: database@3\nproperties: []\n", Family::Database).unwrap();
//! assert!(tag.is_newer());
//! assert!(matches!(
//!     check_write(Family::Database, None, "$kioku: database@3\n"),
//!     Err(WriteError::Newer { version: 3, .. })
//! ));
//! ```

use crate::yaml::{self, YamlError};
use std::error::Error;
use std::fmt;
use yaml_rust2::Yaml;

/// The tag's key, first in the file
pub const TAG_KEY: &str = "$kioku";

/// A family of the format, which one version covers
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[non_exhaustive]
pub enum Family {
    /// `kioku.yaml` and every page: frontmatter, Markdown and containers
    Workspace,
    /// A `database.yaml`
    Database,
    /// A ` ```kioku-view ` block's YAML
    View,
    /// A ` ```kioku-embed ` block's YAML
    Embed,
    /// A ` ```kioku-bookmark ` block's YAML
    Bookmark,
    /// A ` ```kioku-contents ` block's YAML
    Contents,
}

impl Family {
    /// The families of Kioku's fenced blocks, each named after `kioku-` in its fence
    pub const FENCES: &'static [Family] = &[
        Family::View,
        Family::Embed,
        Family::Bookmark,
        Family::Contents,
    ];

    /// The family's name in a tag, `database`, and a fenced block's after `kioku-`, `view`
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Family::Workspace => "workspace",
            Family::Database => "database",
            Family::View => "view",
            Family::Embed => "embed",
            Family::Bookmark => "bookmark",
            Family::Contents => "contents",
        }
    }

    /// The family of the fenced block `kioku-<name>`, `None` for a name Kioku has no block of
    #[must_use]
    pub fn of_fence(name: &str) -> Option<Family> {
        Family::FENCES
            .iter()
            .copied()
            .find(|family| family.name() == name)
    }

    /// The version this build reads and writes: 1, and one more for each of the family's migrations
    #[must_use]
    pub fn current(self) -> u32 {
        current(MIGRATIONS, self)
    }

    /// The tag of `version`, `database@1`
    #[must_use]
    pub fn tag(self, version: u32) -> String {
        format!("{}@{version}", self.name())
    }

    /// The line a new file of this family starts with, `$kioku: database@1`
    #[must_use]
    pub fn tag_line(self) -> String {
        format!("{TAG_KEY}: {}\n", self.tag(self.current()))
    }
}

impl fmt::Display for Family {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.name())
    }
}

// MARK: - Tags

/// What a file's tag says
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tag {
    /// The family the file belongs to, as its place says
    pub family: Family,
    /// The file's version: the current one for a file without a tag, or with one that doesn't read as its family's
    pub version: u32,
    /// Why the tag doesn't read as one of `family`'s, `None` for a good tag or none
    pub problem: Option<TagProblem>,
}

/// Why a `$kioku:` tag doesn't read as a version of its file's family. The file then reads as the current version.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum TagProblem {
    /// The tag's value isn't text, such as a list
    NotText,
    /// The text isn't a family and a version, such as `database`
    NotATag {
        /// The tag as written
        tag: String,
    },
    /// The tag names another family, such as `workspace@1` in a `database.yaml`
    OtherFamily {
        /// The tag as written
        tag: String,
    },
    /// The version isn't a number, such as `database@x`
    NoVersion {
        /// The tag as written
        tag: String,
    },
}

impl fmt::Display for TagProblem {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TagProblem::NotText => write!(f, "`{TAG_KEY}:` isn't text"),
            TagProblem::NotATag { tag } => {
                write!(f, "`{TAG_KEY}: {tag}` isn't a family and a version")
            }
            TagProblem::OtherFamily { tag } => {
                write!(f, "`{TAG_KEY}: {tag}` names another family")
            }
            TagProblem::NoVersion { tag } => {
                write!(f, "`{TAG_KEY}: {tag}` has no version number")
            }
        }
    }
}

impl Tag {
    /// The tag of `text`, a file of `family`: `None` for text that doesn't read as YAML, whose tag can't be known
    #[must_use]
    pub fn read(text: &str, family: Family) -> Option<Tag> {
        let doc = yaml::first(text).ok()?;
        Some(Tag::of(doc.as_ref().unwrap_or(&Yaml::BadValue), family))
    }

    /// The tag of a parsed file, `doc` being its top-level mapping or anything else without one
    fn of(doc: &Yaml, family: Family) -> Tag {
        let tag = |version: u32, problem: Option<TagProblem>| Tag {
            family,
            version,
            problem,
        };
        let current = family.current();
        let text = match doc {
            Yaml::Hash(_) => match &doc[TAG_KEY] {
                Yaml::BadValue | Yaml::Null => return tag(current, None),
                Yaml::String(text) => text.trim(),
                _ => return tag(current, Some(TagProblem::NotText)),
            },
            _ => return tag(current, None),
        };
        let Some((name, version)) = text.split_once('@') else {
            return tag(current, Some(TagProblem::NotATag { tag: text.into() }));
        };
        if name != family.name() {
            return tag(current, Some(TagProblem::OtherFamily { tag: text.into() }));
        }
        match version.parse::<u32>() {
            Ok(version) => tag(version, None),
            Err(_) => tag(current, Some(TagProblem::NoVersion { tag: text.into() })),
        }
    }

    /// Whether the version is newer than this build knows: read as well as it can be, never written
    #[must_use]
    pub fn is_newer(&self) -> bool {
        self.version > self.family.current()
    }
}

/// Why a write of a file of a family is refused
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum WriteError {
    /// The new text doesn't read as YAML
    NotYaml(YamlError),
    /// The new text reads as YAML but isn't a mapping, such as a list
    NotMapping,
    /// The file as it is, or the new text, is in a newer version than this build reads
    Newer {
        /// The file's family
        family: Family,
        /// The newer version
        version: u32,
    },
}

impl fmt::Display for WriteError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            WriteError::NotYaml(error) => write!(f, "the text doesn't read as YAML: {error}"),
            WriteError::NotMapping => f.write_str("the text isn't a YAML mapping"),
            WriteError::Newer { family, version } => write!(
                f,
                "the file is in {}, newer than {} this build reads",
                family.tag(*version),
                family.tag(family.current())
            ),
        }
    }
}

impl Error for WriteError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            WriteError::NotYaml(error) => Some(error),
            _ => None,
        }
    }
}

/// Refuses a write of `text` to a file of `family` that this build couldn't read back: the file as it is (`current`)
/// or the new text is in a newer version, or the new text isn't a YAML mapping. An empty text is a mapping without
/// keys.
///
/// # Errors
///
/// The first [`WriteError`] that applies. A `current` that doesn't read as YAML is no reason to refuse.
pub fn check_write(family: Family, current: Option<&str>, text: &str) -> Result<(), WriteError> {
    if let Some(tag) = current.and_then(|current| Tag::read(current, family)) {
        if tag.is_newer() {
            return Err(WriteError::Newer {
                family,
                version: tag.version,
            });
        }
    }
    let doc = yaml::first(text).map_err(WriteError::NotYaml)?;
    let doc = doc.unwrap_or(Yaml::Null);
    if !matches!(doc, Yaml::Hash(_) | Yaml::Null) {
        return Err(WriteError::NotMapping);
    }
    let tag = Tag::of(&doc, family);
    if tag.is_newer() {
        return Err(WriteError::Newer {
            family,
            version: tag.version,
        });
    }
    Ok(())
}

// MARK: - Migrations

/// One step: a text of `family` at version `from` moved to `from + 1`
#[derive(Debug, Clone, Copy)]
struct Migration {
    family: Family,
    from: u32,
    /// The text at the next version. Pure, so every device writes the same bytes.
    run: fn(&str) -> Result<String, StepError>,
    /// Whether a text reads as the next version, which every step's output must
    check: fn(&str) -> Result<(), StepError>,
}

/// Why a step of a migration failed, in the step's own words
type StepError = Box<dyn Error + Send + Sync>;

/// This build's migrations, oldest first
const MIGRATIONS: &[Migration] = &[];

/// Why a text can't be moved to the current version
#[derive(Debug)]
#[non_exhaustive]
pub enum MigrateError {
    /// The text's version is newer than this build reads
    Newer {
        /// The text's version
        from: u32,
        /// This build's version of the family
        current: u32,
    },
    /// The chain has no step from a version, a bug of this build
    MissingStep {
        /// The version without a step
        from: u32,
    },
    /// A step refused the text
    Step {
        /// The version the step starts from
        from: u32,
        /// The step's reason
        source: StepError,
    },
    /// A step's output doesn't read as the next version, a bug of the step
    Check {
        /// The version the step should have reached
        to: u32,
        /// The check's reason
        source: StepError,
    },
}

impl fmt::Display for MigrateError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MigrateError::Newer { from, current } => {
                write!(f, "version {from} is newer than this build's {current}")
            }
            MigrateError::MissingStep { from } => write!(f, "no step from version {from}"),
            MigrateError::Step { from, source } => {
                write!(f, "the step from version {from} failed: {source}")
            }
            MigrateError::Check { to, source } => {
                write!(
                    f,
                    "the step's output doesn't read as version {to}: {source}"
                )
            }
        }
    }
}

impl Error for MigrateError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            MigrateError::Step { source, .. } | MigrateError::Check { source, .. } => {
                Some(source.as_ref())
            }
            _ => None,
        }
    }
}

/// `text`, of `family` at version `from`, moved to the current version by each migration from `from` on, each
/// output checked before the next step runs. An untagged text is the current version and needs no step.
///
/// # Errors
///
/// [`MigrateError::Newer`] for a version newer than this build reads, and the others when a step fails.
pub fn migrate(family: Family, from: u32, text: &str) -> Result<String, MigrateError> {
    migrate_in(MIGRATIONS, family, from, text)
}

/// The version of `family` that `migrations` reach
fn current(migrations: &[Migration], family: Family) -> u32 {
    let steps = migrations.iter().filter(|m| m.family == family).count();
    1 + u32::try_from(steps).unwrap_or(u32::MAX - 1)
}

/// [`migrate`] over `migrations`
fn migrate_in(
    migrations: &[Migration],
    family: Family,
    from: u32,
    text: &str,
) -> Result<String, MigrateError> {
    let current = current(migrations, family);
    if from > current {
        return Err(MigrateError::Newer { from, current });
    }
    let mut now = text.to_string();
    for version in from.max(1)..current {
        let step = migrations
            .iter()
            .find(|m| m.family == family && m.from == version)
            .ok_or(MigrateError::MissingStep { from: version })?;
        now = (step.run)(&now).map_err(|source| MigrateError::Step {
            from: version,
            source,
        })?;
        (step.check)(&now).map_err(|source| MigrateError::Check {
            to: version + 1,
            source,
        })?;
    }
    Ok(now)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tag(text: &str) -> Tag {
        Tag::read(text, Family::Database).unwrap()
    }

    #[test]
    fn untagged_is_current_and_a_newer_version_is_told_apart() {
        assert_eq!(tag("properties: []\n").version, Family::Database.current());
        assert_eq!(tag("$kioku: database@1\n").problem, None);
        let newer = tag("$kioku: database@3\n");
        assert!(newer.is_newer() && newer.version == 3);
        assert_eq!(
            tag("$kioku: workspace@1\n").problem,
            Some(TagProblem::OtherFamily {
                tag: "workspace@1".into()
            })
        );
        assert_eq!(tag("$kioku: database@x\n").version, 1);
        assert_eq!(tag("$kioku: [a]\n").problem, Some(TagProblem::NotText));
        // The old key is any other key
        assert_eq!(tag("kioku: database@9\n").version, 1);
        assert_eq!(Tag::read("a: [b\n", Family::Database), None);
        assert_eq!(Family::Workspace.tag_line(), "$kioku: workspace@1\n");
    }

    #[test]
    fn a_write_in_a_newer_version_is_refused() {
        let check = |text: &str| check_write(Family::Database, None, text);
        assert!(check("$kioku: database@1\nproperties: []\n").is_ok());
        assert!(check("").is_ok());
        assert_eq!(
            check("$kioku: database@2\n"),
            Err(WriteError::Newer {
                family: Family::Database,
                version: 2
            })
        );
        assert_eq!(check("- a\n"), Err(WriteError::NotMapping));
        assert!(matches!(check("a: [b\n"), Err(WriteError::NotYaml(_))));
        // The file as it is counts too, and one that doesn't read is no reason
        let newer = Some("$kioku: database@2\n");
        assert!(check_write(Family::Database, newer, "properties: []\n").is_err());
        assert!(check_write(Family::Database, Some("a: [b"), "properties: []\n").is_ok());
    }

    /// A made-up step of `view`, the format spec's example: `limit` renamed `page_size`
    fn page_size(text: &str) -> Result<String, StepError> {
        Ok(text.replace("limit:", "page_size:"))
    }

    fn has_no_limit(text: &str) -> Result<(), StepError> {
        match text.contains("limit:") {
            true => Err("`limit` is gone in this version".into()),
            false => Ok(()),
        }
    }

    /// A made-up step that leaves the old form, which its check catches
    fn forgets(text: &str) -> Result<String, StepError> {
        Ok(text.to_string())
    }

    #[test]
    fn this_build_is_at_version_one_of_every_family() {
        for family in [Family::Workspace, Family::Database]
            .iter()
            .chain(Family::FENCES)
        {
            let family = *family;
            assert_eq!(family.current(), 1);
            assert_eq!(migrate(family, 1, "a: 1\n").unwrap(), "a: 1\n");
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
            migrate_in(&chain, Family::View, 1, "database: books\nlimit: 10\n").unwrap(),
            "database: books\npage_size: 10\n"
        );
        // A text at the current version runs no step, and a newer one is refused
        assert_eq!(
            migrate_in(&chain, Family::View, 2, "limit: 3\n").unwrap(),
            "limit: 3\n"
        );
        assert!(matches!(
            migrate_in(&chain, Family::View, 3, ""),
            Err(MigrateError::Newer {
                from: 3,
                current: 2
            })
        ));

        let broken = [Migration {
            family: Family::View,
            from: 1,
            run: forgets,
            check: has_no_limit,
        }];
        let error = migrate_in(&broken, Family::View, 1, "limit: 10\n").unwrap_err();
        assert!(
            matches!(error, MigrateError::Check { to: 2, .. }),
            "{error}"
        );
    }
}
