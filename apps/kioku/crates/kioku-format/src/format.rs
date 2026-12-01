//! The `$kioku:` tag that names a format's family and version, by the format spec's "Versions":
//! `$kioku: workspace@1` in `kioku.yaml`, which versions the workspace's pages too, since pages carry no tag, and
//! `$kioku: database@1` in a `database.yaml`. Kioku writes the tag when it creates such a file and reads it tolerantly: an untagged file is
//! the current version, and one in a newer version is read but never written by this build. Every family is at
//! version 1, see `versions`.

use crate::layout::{DATABASE_FILE, SETTINGS_FILE};
use crate::versions::{self, Family};
use yaml_rust2::{Yaml, YamlLoader};

/// The tag's key, first in the file
pub const TAG_KEY: &str = "$kioku";

/// The families of files a tag names, with the version this build reads and writes
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    /// `kioku.yaml` and every page: frontmatter, Markdown and containers
    Workspace,
    /// A `database.yaml`
    Database,
}

impl Format {
    pub fn name(self) -> &'static str {
        return match self {
            Format::Database => "database",
            Format::Workspace => "workspace",
        };
    }

    /// The file that carries the family's tag
    pub fn file(self) -> &'static str {
        return match self {
            Format::Database => DATABASE_FILE,
            Format::Workspace => SETTINGS_FILE,
        };
    }

    /// The version this build reads and writes, from the family's migrations (`versions`)
    pub fn current(self) -> u32 {
        let family = match self {
            Format::Workspace => Family::Workspace,
            Format::Database => Family::Database,
        };
        return versions::current(versions::MIGRATIONS, family);
    }

    /// The tag of `version`, such as `database@1`
    pub fn tag(self, version: u32) -> String {
        return format!("{}@{version}", self.name());
    }

    /// The line a new file of this family starts with, such as `$kioku: database@1`
    pub fn tag_line(self) -> String {
        return format!("{TAG_KEY}: {}\n", self.tag(self.current()));
    }
}

/// What a file's tag says
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tag {
    /// The current version for a file without a tag, or with one this build can't read
    pub version: u32,
    /// Why the tag doesn't read as one of this family, such as `$kioku: workspace@1` in a `database.yaml`
    pub problem: Option<String>,
}

impl Tag {
    /// A version newer than this build knows: read as well as it can be, never written
    pub fn is_newer(&self, current: u32) -> bool {
        return self.version > current;
    }
}

/// Reads the tag of a parsed file, `doc` being its top-level mapping or `Yaml::BadValue` without one
pub fn read(doc: &Yaml, format: Format) -> Tag {
    let current = Tag {
        version: format.current(),
        problem: None,
    };
    let tolerant = |problem: String| Tag {
        version: format.current(),
        problem: Some(problem),
    };
    let text = match &doc[TAG_KEY] {
        Yaml::BadValue | Yaml::Null => return current,
        Yaml::String(text) => text.trim(),
        _ => {
            return tolerant(format!(
                "`{TAG_KEY}:` names the file's format, such as `{TAG_KEY}: {}`; it reads as {}",
                format.tag(1),
                format.tag(format.current())
            ))
        }
    };
    let Some((family, version)) = text.split_once('@') else {
        return tolerant(format!(
            "`{TAG_KEY}: {text}` isn't a format such as {}; it reads as {}",
            format.tag(1),
            format.tag(format.current())
        ));
    };
    if family != format.name() {
        return tolerant(format!(
            "`{TAG_KEY}: {text}` is the tag of another kind of file; a {} has `{TAG_KEY}: {}`",
            format.file(),
            format.tag(format.current())
        ));
    }
    let Ok(version) = version.parse::<u32>() else {
        return tolerant(format!(
            "`{TAG_KEY}: {text}` has no version number; it reads as {}",
            format.tag(format.current())
        ));
    };
    return Tag {
        version,
        problem: None,
    };
}

/// The tag of a file's text: `None` for text that doesn't read as YAML, whose tag can't be known
pub fn read_text(text: &str, format: Format) -> Option<Tag> {
    let docs = YamlLoader::load_from_str(text).ok()?;
    let doc = docs.into_iter().next().unwrap_or(Yaml::BadValue);
    return Some(read(&doc, format));
}

/// Why a file in a newer format can't be changed, for the person and for agents
pub fn newer_message(path: &str, format: Format, version: u32) -> String {
    return format!(
        "{path} is in a newer format, {}, than this version of Kioku reads, so it can't be changed here. Update Kioku to change it.",
        format.tag(version)
    );
}

/// Refuses a write of `text` to `path`, a file of `format`, that this build couldn't read back: the file as it is
/// (`current`) or the new text is in a newer format, or the new text isn't YAML
pub fn check_write(
    format: Format,
    path: &str,
    current: Option<&str>,
    text: &str,
) -> Result<(), String> {
    let first = |text: &str| -> Result<Yaml, String> {
        let docs = YamlLoader::load_from_str(text).map_err(|e| {
            return format!("{path} doesn't read as YAML ({e}), so it was not written. Check its indentation and quotes.");
        })?;
        return Ok(docs.into_iter().next().unwrap_or(Yaml::Null));
    };
    if let Some(current) = current {
        if let Ok(doc) = first(current) {
            let tag = read(&doc, format);
            if tag.is_newer(format.current()) {
                return Err(newer_message(path, format, tag.version));
            }
        }
    }
    let doc = first(text)?;
    if !matches!(doc, Yaml::Hash(_) | Yaml::Null) {
        return Err(format!(
            "{path} holds keys such as `{}`, and this text has none, so it was not written",
            match format {
                Format::Database => "properties:",
                Format::Workspace => "favorites:",
            }
        ));
    }
    let tag = read(&doc, format);
    if tag.is_newer(format.current()) {
        return Err(newer_message(path, format, tag.version));
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tag(text: &str) -> Tag {
        return read_text(text, Format::Database).unwrap();
    }

    #[test]
    fn untagged_is_current_and_a_newer_version_is_told_apart() {
        assert_eq!(tag("properties: []\n").version, Format::Database.current());
        assert_eq!(tag("$kioku: database@1\n").problem, None);
        let newer = tag("$kioku: database@3\n");
        assert!(newer.is_newer(1) && newer.version == 3);
        assert!(tag("$kioku: workspace@1\n")
            .problem
            .unwrap()
            .contains("another kind"));
        assert_eq!(tag("$kioku: database@x\n").version, 1);
        // The old key is any other key
        assert_eq!(tag("kioku: database@9\n").version, 1);
        assert_eq!(Format::Workspace.tag_line(), "$kioku: workspace@1\n");
    }

    #[test]
    fn a_write_in_a_newer_version_is_refused() {
        let check = |text: &str| check_write(Format::Database, "x/database.yaml", None, text);
        assert!(check("$kioku: database@1\nproperties: []\n").is_ok());
        assert!(check("$kioku: database@2\n").unwrap_err().contains("newer"));
        assert!(check("- a\n").is_err());
    }
}
