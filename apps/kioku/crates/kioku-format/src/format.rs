//! The `$kioku:` tag that names a format's family and version, SPEC section 15: `$kioku: workspace@1` in
//! `kioku.yaml`, which versions the workspace's pages too, since pages carry no tag, and `$kioku: database@1` in a
//! `database.yaml`. Kioku writes the tag when it creates such a file and reads it tolerantly: an untagged file is
//! the current version. A file in an older version is read but not written until the update step moves it to the
//! current one (`update`), and one in a newer version is read but never written by this build.

use crate::layout::{DATABASE_FILE, SETTINGS_FILE};
use yaml_rust2::{Yaml, YamlLoader};

/// The tag's key, first in the file
pub const TAG_KEY: &str = "$kioku";

/// The families of files a tag names, with the version this build reads and writes
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Format {
    /// `kioku.yaml` and every page: frontmatter, Markdown and containers
    Workspace,
    /// A `database.yaml`
    Database,
}

impl Format {
    pub const ALL: [Format; 2] = [Format::Workspace, Format::Database];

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

    /// The version this build reads and writes
    pub fn current(self) -> u32 {
        return 1;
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
    /// A version older than this build's: read, and written only by the update step
    pub fn is_older(&self, current: u32) -> bool {
        return self.version < current;
    }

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

/// Why a file in an older format can't be changed until the workspace's files are updated
pub fn older_message(path: &str, format: Format, version: u32) -> String {
    return format!(
        "{path} is in an older format, {}, than this version of Kioku writes, so it can't be changed until it is updated. Update this workspace's files to change it.",
        format.tag(version)
    );
}

/// Refuses a write of `text` to `path`, a file of `format`, that this build couldn't read back or mustn't write: the
/// file as it is (`current`) or the new text is in a newer format, the new text is in an older one, or it isn't YAML.
/// The update step writes older files through `update`, not through this check.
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
    if tag.is_older(format.current()) {
        return Err(older_message(path, format, tag.version));
    }
    return Ok(());
}

/// `text`, a `database.yaml` or `kioku.yaml`, with its tag set to `format@version`: the `$kioku:` line rewritten in
/// its place, or added as the first line. Every other line stays as written.
pub fn with_tag(text: &str, format: Format, version: u32) -> String {
    let line = format!("{TAG_KEY}: {}", format.tag(version));
    let mut out = String::with_capacity(text.len() + line.len() + 1);
    let mut is_set = false;
    for piece in text.split_inclusive('\n') {
        let is_tag = !is_set
            && piece
                .strip_prefix(TAG_KEY)
                .is_some_and(|rest| rest.trim_start().starts_with(':'));
        if is_tag {
            let eol = if piece.ends_with("\r\n") {
                "\r\n"
            } else if piece.ends_with('\n') {
                "\n"
            } else {
                ""
            };
            // A comment after the tag stays
            let comment = piece
                .find(" #")
                .map(|at| piece[at..].trim_end())
                .unwrap_or("");
            out.push_str(&format!("{line}{comment}{eol}"));
            is_set = true;
        } else {
            out.push_str(piece);
        }
    }
    if !is_set {
        let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
        let bom = if out.starts_with('\u{feff}') {
            "\u{feff}"
        } else {
            ""
        };
        out.insert_str(bom.len(), &format!("{line}{eol}"));
    }
    return out;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tag(text: &str) -> Tag {
        return read_text(text, Format::Database).unwrap();
    }

    #[test]
    fn untagged_is_current_and_older_and_newer_are_told_apart() {
        assert_eq!(tag("properties: []\n").version, Format::Database.current());
        assert_eq!(tag("$kioku: database@1\n").problem, None);
        let newer = tag("$kioku: database@3\n");
        assert!(newer.is_newer(1) && newer.version == 3);
        let older = tag("$kioku: database@1\n");
        assert!(older.is_older(2) && !older.is_older(1));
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
    fn a_tag_is_set_in_its_line_or_added_first() {
        assert_eq!(
            with_tag(
                "$kioku: database@1 # by hand\nproperties: []\n",
                Format::Database,
                2
            ),
            "$kioku: database@2 # by hand\nproperties: []\n"
        );
        assert_eq!(
            with_tag("name: Home\r\n", Format::Workspace, 1),
            "$kioku: workspace@1\r\nname: Home\r\n"
        );
        assert_eq!(with_tag("", Format::Workspace, 1), "$kioku: workspace@1\n");
    }

    #[test]
    fn a_write_in_another_version_is_refused() {
        let check = |text: &str| check_write(Format::Database, "x/database.yaml", None, text);
        assert!(check("$kioku: database@1\nproperties: []\n").is_ok());
        assert!(check("$kioku: database@2\n").unwrap_err().contains("newer"));
        assert!(check("$kioku: database@0\n").unwrap_err().contains("older"));
        assert!(check("- a\n").is_err());
    }
}
