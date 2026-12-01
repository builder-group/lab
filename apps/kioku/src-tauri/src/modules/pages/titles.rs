//! A page's title as the app reads it: `kioku_format::title` with the body's leading heading, the one place the
//! reading of a title meets the Markdown engine. The index, `kioku mcp` and the ops all read titles here.

use kioku_format::frontmatter;
use kioku_format::title::{self, Title};
use serde_json::{Map, Value};

/// The title of the page at `path` with `text`
pub fn read(path: &str, text: &str) -> Title {
    let (properties, body) = frontmatter::parse(text);
    return of(&properties, body, path);
}

/// The title of a page with these properties and this body, at `path`
pub fn of(properties: &Map<String, Value>, body: &str, path: &str) -> Title {
    return title::read(properties, leading_heading(body), path);
}

/// The plain text of the body's first block when it is a level-1 heading, ATX or setext, which SPEC 2.1 rule 2
/// reads as the title of a page without `title:`.
///
/// TODO: Read it through `kioku-markdown`'s leading-heading API once that crate has it, and in `with_title` move
/// such a heading into `title:` when the title changes. Until then a page without `title:` takes its title from its
/// file name, rule 3.
fn leading_heading(_body: &str) -> Option<&str> {
    return None;
}

/// `text` with its title set to `title`: `title:` in place, or added, first in a page the writer makes (`is_new`)
pub fn with_title(text: &str, title: &str, is_new: bool) -> Result<String, frontmatter::Refusal> {
    return title::with_title(text, title, is_new);
}
