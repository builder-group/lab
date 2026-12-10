//! The format's families and their versions, by the format spec's "Versions".
//!
//! A file names its family and version with a `$kioku:` tag as its first key: `$kioku: workspace@1` in `kioku.yaml`,
//! which versions every page too, since pages carry no tag, and `$kioku: database@1` in a `database.yaml`. A tag is
//! read tolerantly ([`Tag::read`]): an untagged file is the current version, and one in a newer version is read but
//! never written ([`check_write`]).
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
}

impl Family {
    /// The family's name in a tag, `database`
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Family::Workspace => "workspace",
            Family::Database => "database",
        }
    }

    /// The version this build reads and writes
    #[must_use]
    pub fn current(self) -> u32 {
        1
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
}
