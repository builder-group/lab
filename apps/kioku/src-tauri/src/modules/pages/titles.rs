//! A page's title as the app reads and writes it: `kioku_format::title` with the leading heading `kioku_markdown`
//! reads, the one place the title meets the Markdown engine. The index, `kioku mcp` and the ops all read titles here.

use kioku_format::frontmatter::{self, Refusal};
use kioku_format::title::{self, Source, Title};
use serde_json::{Map, Value};

/// The title of the page at `path` with `text`, SPEC 2.1: `title:`, else a leading level-1 heading, else the file
/// name
pub fn read(path: &str, text: &str) -> Title {
    let (properties, _) = frontmatter::parse(text);
    let document = kioku_markdown::parse(text);
    return of(
        &properties,
        document.title.as_ref().map(|t| t.text.as_str()),
        path,
    );
}

/// The title of a page with these properties at `path`, `heading` being its body's leading level-1 heading as the
/// Markdown engine reads it (`Document::title`)
pub fn of(properties: &Map<String, Value>, heading: Option<&str>, path: &str) -> Title {
    return title::read(properties, heading, path);
}

/// `text` with its title set to `title`: `title:` in place, or added, first in a page the writer makes (`is_new`). A
/// title read from a leading heading moves into `title:`, and the heading and the blank lines after it go, since the
/// heading was the title's form: a change of the title, not of a block (SPEC 2.1, 2.3).
pub fn with_title(text: &str, title: &str, is_new: bool) -> Result<String, Refusal> {
    let document = kioku_markdown::parse(text);
    let Some(heading) = document.title.filter(|_| !is_new) else {
        return title::with_title(text, title, is_new);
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
    let written = title::with_title(&without, title, false)?;
    if read("", &written).source != Source::Key {
        return Err(Refusal::Unsafe);
    }
    return Ok(written);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_leading_heading_is_the_title_of_a_page_without_one() {
        let readme = "# Project\n\nInstall with `make`.\n";
        assert_eq!(
            read("readme.md", readme),
            Title {
                text: "Project".into(),
                source: Source::Heading
            }
        );
        // With `title:` the heading is an ordinary heading
        let keyed = "---\ntitle: Garden plan\n---\n# Soil\n";
        assert_eq!(read("garden-plan.md", keyed).text, "Garden plan");
        // A heading that isn't first, or isn't level 1, is no title
        assert_eq!(
            read("notes.md", "Intro\n\n# Later\n").source,
            Source::FileName
        );
        assert_eq!(read("notes.md", "## Soil\n").source, Source::FileName);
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
}
