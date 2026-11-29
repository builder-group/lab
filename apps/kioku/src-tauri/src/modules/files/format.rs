//! The `kioku:` tag that names the format of the YAML files Kioku reads: `kioku: database@1` in a `database.yaml`
//! and `kioku: workspace@1` in `kioku.yaml`. Kioku writes it when it creates such a file and reads it tolerantly:
//! a file without it is version 1, and a version newer than this build knows is read but never written. There
//! are no migrations; see "Format versions" in `docs/workspace-format.md`.

use crate::modules::files::layout::{DATABASE_FILE, SETTINGS_FILE};
use yaml_rust2::{Yaml, YamlLoader};

/// The tag's key at the top of the file
pub const TAG_KEY: &str = "kioku";

/// The kinds of file a tag names, with the newest version this build reads and writes
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Database,
    Workspace,
}

impl Format {
    pub fn name(self) -> &'static str {
        return match self {
            Format::Database => "database",
            Format::Workspace => "workspace",
        };
    }

    pub fn file(self) -> &'static str {
        return match self {
            Format::Database => DATABASE_FILE,
            Format::Workspace => SETTINGS_FILE,
        };
    }

    pub fn current(self) -> u32 {
        return 1;
    }

    /// The tag a new file of this kind starts with, such as `kioku: database@1`
    pub fn tag_line(self) -> String {
        return format!("{TAG_KEY}: {}@{}\n", self.name(), self.current());
    }
}

/// What a file's tag says
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tag {
    /// 1 for a file without a tag, or with one this build can't read
    pub version: u32,
    /// A version newer than this build knows: the file is shown, never written
    pub is_newer: bool,
    /// Why the tag doesn't read as one of this kind, such as `kioku: workspace@1` in a `database.yaml`
    pub problem: Option<String>,
}

/// Reads the tag of a parsed file, `doc` being its top-level mapping or `Yaml::BadValue` without one
pub fn read(doc: &Yaml, format: Format) -> Tag {
    let tolerant = |problem: String| Tag {
        version: 1,
        is_newer: false,
        problem: Some(problem),
    };
    let value = &doc[TAG_KEY];
    let text = match value {
        Yaml::BadValue | Yaml::Null => {
            return Tag {
                version: 1,
                is_newer: false,
                problem: None,
            }
        }
        Yaml::String(text) => text.trim(),
        _ => {
            return tolerant(format!(
                "`{TAG_KEY}:` names the file's format, such as `{TAG_KEY}: {}@1`; it reads as {}@1",
                format.name(),
                format.name()
            ))
        }
    };
    let Some((kind, version)) = text.split_once('@') else {
        return tolerant(format!(
            "`{TAG_KEY}: {text}` isn't a format such as {}@1; it reads as {}@1",
            format.name(),
            format.name()
        ));
    };
    if kind != format.name() {
        return tolerant(format!(
            "`{TAG_KEY}: {text}` is the tag of another kind of file; a {} has `{TAG_KEY}: {}@1`",
            format.file(),
            format.name()
        ));
    }
    let Ok(version) = version.parse::<u32>() else {
        return tolerant(format!(
            "`{TAG_KEY}: {text}` has no version number; it reads as {}@1",
            format.name()
        ));
    };
    return Tag {
        version: version.max(1),
        is_newer: version > format.current(),
        problem: None,
    };
}

/// Why a file in a newer format can't be changed, for the person and for agents
pub fn newer_message(path: &str, format: Format, version: u32) -> String {
    return format!(
        "{path} is in a newer format, {}@{version}, than this version of Kioku reads, so it can't be changed here. Update Kioku to change it.",
        format.name()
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
            if tag.is_newer {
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
    if tag.is_newer {
        return Err(newer_message(path, format, tag.version));
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tag(text: &str) -> Tag {
        let doc = YamlLoader::load_from_str(text).unwrap().remove(0);
        return read(&doc, Format::Database);
    }

    #[test]
    fn reads_missing_known_and_newer_tags() {
        assert_eq!(tag("properties: []\n").version, 1);
        assert_eq!(tag("kioku: database@1\n").problem, None);
        let newer = tag("kioku: database@3\n");
        assert!(newer.is_newer && newer.version == 3);
        assert!(tag("kioku: workspace@1\n")
            .problem
            .unwrap()
            .contains("another kind"));
        assert!(!tag("kioku: database@x\n").is_newer);
        assert_eq!(Format::Workspace.tag_line(), "kioku: workspace@1\n");
    }
}
