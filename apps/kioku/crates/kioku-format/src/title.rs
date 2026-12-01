//! A page's title and its other names, by the format spec's "Titles" and "Frontmatter". The title is data: `title:`
//! in a page's frontmatter, its Name in a database, and `title:` in a database's `database.yaml`. A page without
//! `title:` takes its title from a leading level-1 heading, as the `kioku-markdown` crate reads it, then from its
//! file name as it is, so a file from another tool reads sensibly (the format's COMPATIBILITY). The index, `kioku
//! mcp` and every write of the app read and write titles here.

use crate::frontmatter::{self, Refusal};
use crate::names;
use kioku_markdown::Document;
use serde_json::{Map, Value};

/// The page's own key that holds its title, and a database's in its `database.yaml`
pub const TITLE_KEY: &str = "title";

/// The page's own key of its other names, which page links match as they match its title
pub const ALIASES_KEY: &str = "aliases";

/// Where a page's title was read from
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    /// `title:`, which a writer changes in place
    Key,
    /// A leading level-1 heading, which moves into `title:` when the title changes
    Heading,
    /// The file name, as a file named by another tool has it
    FileName,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Title {
    /// The title as people see it, `""` for an untitled page, which the window shows as "Untitled"
    pub text: String,
    pub source: Source,
}

/// The title of the page at `path` with `text`: `title:` when the key is there, even empty; else the body's leading
/// level-1 heading; else the file name without `.md`, as it is
pub fn read(path: &str, text: &str) -> Title {
    let (properties, _) = frontmatter::parse(text);
    return of(&properties, &kioku_markdown::parse(text), path);
}

/// `read` for a page whose frontmatter and Markdown the caller parsed already: `properties` its frontmatter's, and
/// `markdown` the page, or its body, as the Markdown engine reads it, whose `title` is its leading level-1 heading
pub fn of(properties: &Map<String, Value>, markdown: &Document, path: &str) -> Title {
    if let Some(value) = properties.get(TITLE_KEY) {
        return Title {
            text: text_of(value),
            source: Source::Key,
        };
    }
    if let Some(heading) = &markdown.title {
        return Title {
            text: heading.text.clone(),
            source: Source::Heading,
        };
    }
    return Title {
        text: names::stem_of(path).to_string(),
        source: Source::FileName,
    };
}

/// A database's title: `title:` of its `database.yaml`, its properties as JSON, else its folder's name as it is
pub fn of_database(settings: &Map<String, Value>, folder: &str) -> String {
    return match settings.get(TITLE_KEY) {
        Some(value) => text_of(value),
        None => names::name_of(folder).to_string(),
    };
}

/// A page's `aliases:`, a list of names or one name, each trimmed, without empty ones
pub fn aliases(properties: &Map<String, Value>) -> Vec<String> {
    let names = match properties.get(ALIASES_KEY) {
        Some(Value::Array(items)) => items.iter().map(text_of).collect(),
        Some(Value::Null) | None => Vec::new(),
        Some(value) => vec![text_of(value)],
    };
    return names
        .into_iter()
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
        .collect();
}

/// A string-typed key's text: a string as it is, a number or `true` as written, nothing for `null`
fn text_of(value: &Value) -> String {
    return match value {
        Value::String(text) => text.clone(),
        Value::Null => String::new(),
        Value::Number(number) => number.to_string(),
        Value::Bool(flag) => flag.to_string(),
        other => other.to_string(),
    };
}

/// `text` with its title set to `title`: `title:` in place, or added, first in a page the writer makes (`is_new`). A
/// title read from a leading heading moves into `title:`, and the heading and the blank lines after it go, since the
/// heading was the title's form: a change of the title, not of a block.
pub fn with_title(text: &str, title: &str, is_new: bool) -> Result<String, Refusal> {
    let document = kioku_markdown::parse(text);
    let Some(heading) = document.title.filter(|_| !is_new) else {
        return with_key(text, title, is_new);
    };
    let mut end = heading.span.1;
    while let Some(rest) = text.get(end..) {
        let line = rest.find('\n').map_or(rest, |at| &rest[..=at]);
        if line.is_empty() || !line.trim().is_empty() {
            break;
        }
        end += line.len();
    }
    let without = format!("{}{}", &text[..heading.span.0], &text[end..]);
    let written = with_key(&without, title, false)?;
    if read("", &written).source != Source::Key {
        return Err(Refusal::Unsafe);
    }
    return Ok(written);
}

/// `text` with `title:` set to `title`, in its place when the page has the key. A page the writer makes gets it as
/// its first key, as a frontmatter written whole is ordered; an existing page gets it at the end of its
/// frontmatter, as any key added to it.
fn with_key(text: &str, title: &str, is_new: bool) -> Result<String, Refusal> {
    let properties = frontmatter::read(text)?;
    if !is_new || properties.contains_key(TITLE_KEY) {
        let mut set = Map::new();
        set.insert(TITLE_KEY.to_string(), Value::String(title.to_string()));
        return frontmatter::set(text, &set, &[]);
    }
    let line = |newline: &str| {
        format!(
            "{TITLE_KEY}: {}{newline}",
            frontmatter::string(title, false)
        )
    };
    let written = match frontmatter::split(text) {
        Some(split) => {
            let newline = if split.open.ends_with("\r\n") {
                "\r\n"
            } else {
                "\n"
            };
            format!(
                "{}{}{}{}{}",
                split.open,
                line(newline),
                split.yaml,
                split.close,
                split.body
            )
        }
        None => {
            let newline = if text.lines().next().is_some_and(|_| text.contains("\r\n")) {
                "\r\n"
            } else {
                "\n"
            };
            let bom = if text.starts_with('\u{feff}') {
                "\u{feff}"
            } else {
                ""
            };
            format!(
                "{bom}---{newline}{}---{newline}{}",
                line(newline),
                &text[bom.len()..]
            )
        }
    };
    let mut expected = properties;
    expected.insert(TITLE_KEY.to_string(), Value::String(title.to_string()));
    let read_back = frontmatter::read(&written).map_err(|_| Refusal::Unsafe)?;
    let is_same_body = frontmatter::parse(&written).1 == frontmatter::parse(text).1;
    if read_back != expected || (frontmatter::split(text).is_some() && !is_same_body) {
        return Err(Refusal::Unsafe);
    }
    return Ok(written);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn properties(text: &str) -> Map<String, Value> {
        return frontmatter::read(text).unwrap();
    }

    #[test]
    fn the_title_is_the_key_then_a_leading_heading_then_the_file_name() {
        assert_eq!(
            read("q1-plan.md", "---\ntitle: \"Q1: plan\"\n---\n# Soil\n"),
            Title {
                text: "Q1: plan".into(),
                source: Source::Key
            }
        );
        assert_eq!(
            read("untitled.md", "---\ntitle: \"\"\n---\n# Soil\n").text,
            ""
        );
        assert_eq!(read("untitled.md", "---\ntitle:\n---\n").text, "");
        assert_eq!(
            read("readme.md", "# Project\n\nInstall with `make`.\n"),
            Title {
                text: "Project".into(),
                source: Source::Heading
            }
        );
        let from_name = read("Garden/Garden plan.md", "Beds\n");
        assert_eq!(
            (from_name.text.as_str(), from_name.source),
            ("Garden plan", Source::FileName)
        );
        // A heading that isn't first, or isn't level 1, is no title
        assert_eq!(
            read("notes.md", "Intro\n\n# Later\n").source,
            Source::FileName
        );
        assert_eq!(read("notes.md", "## Soil\n").source, Source::FileName);
        // A number reads as its text, since the title is a string
        assert_eq!(read("x.md", "---\ntitle: 2026\n---\n").text, "2026");
    }

    #[test]
    fn a_new_title_moves_the_heading_into_title() {
        let readme = "# Project\n\nInstall with `make`.\n";
        assert_eq!(
            with_title(readme, "Project tools", false).unwrap(),
            "---\ntitle: Project tools\n---\nInstall with `make`.\n"
        );
        let with_frontmatter = "---\nicon: 🧰\n---\nProject\n=======\n\nText\n";
        assert_eq!(
            with_title(with_frontmatter, "Tools", false).unwrap(),
            "---\nicon: 🧰\ntitle: Tools\n---\nText\n"
        );
        // A page with `title:` keeps its first heading
        let keyed = "---\ntitle: Old\n---\n# Soil\n";
        assert_eq!(
            with_title(keyed, "New", false).unwrap(),
            "---\ntitle: New\n---\n# Soil\n"
        );
    }

    #[test]
    fn a_database_takes_its_title_from_its_file_else_its_folder() {
        let settings = json!({ "title": "Reading list" });
        assert_eq!(
            of_database(settings.as_object().unwrap(), "reading-list"),
            "Reading list"
        );
        assert_eq!(
            of_database(&Map::new(), "areas/Reading list"),
            "Reading list"
        );
    }

    #[test]
    fn aliases_are_a_list_or_one_name() {
        let list = properties("---\naliases: [GP, \" Plot \", \"\"]\n---\n");
        assert_eq!(aliases(&list), vec!["GP", "Plot"]);
        assert_eq!(aliases(&properties("---\naliases: GP\n---\n")), vec!["GP"]);
        assert!(aliases(&Map::new()).is_empty());
    }

    #[test]
    fn a_new_page_gets_its_title_first_and_an_existing_one_in_place_or_last() {
        assert_eq!(
            with_title("Body\n", "Garden plan", true).unwrap(),
            "---\ntitle: Garden plan\n---\nBody\n"
        );
        assert_eq!(with_title("", "", true).unwrap(), "---\ntitle: \"\"\n---\n");
        // An untitled page's quotes go once it has a title that needs none
        assert_eq!(
            with_title("---\ntitle: \"\"\n---\n", "Plan", false).unwrap(),
            "---\ntitle: Plan\n---\n"
        );
        assert_eq!(
            with_title("---\nStatus: Draft\n---\nBody\n", "Q1: plan", true).unwrap(),
            "---\ntitle: \"Q1: plan\"\nStatus: Draft\n---\nBody\n"
        );
        assert_eq!(
            with_title("---\nStatus: Draft\n---\nBody\n", "Plan", false).unwrap(),
            "---\nStatus: Draft\ntitle: Plan\n---\nBody\n"
        );
        assert_eq!(
            with_title("---\nicon: 🌱\ntitle: Old # by hand\n---\n", "New", false).unwrap(),
            "---\nicon: 🌱\ntitle: New # by hand\n---\n"
        );
        assert_eq!(
            with_title("---\r\nicon: x\r\n---\r\nBody\r\n", "A", true).unwrap(),
            "---\r\ntitle: A\r\nicon: x\r\n---\r\nBody\r\n"
        );
    }
}
