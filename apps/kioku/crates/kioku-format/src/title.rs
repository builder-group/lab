//! A page's title and its other names, by the format spec's "Titles" and "Frontmatter". The title is data: `title:`
//! in a page's frontmatter, which is its Name in a database. It holds one line of the body's inline syntax, text with
//! date mentions and page links, read and written with `kioku-markdown` as a line of a body is. A page without
//! `title:` takes its title from a leading level-1 heading, as `kioku-markdown` reads it, then from its file name as
//! it is, so a file from another tool reads sensibly (COMPATIBILITY, "Titles").
//!
//! Where a title shows as text, in the sidebar, a tab, a file name or a link by title, it reads as its [`words`].
//!
//! ```
//! use kioku_format::title::{read, words, Days, Source};
//!
//! assert_eq!(read("q1-plan.md", "---\ntitle: \"Q1: plan\"\n---\n# Soil\n").written, "Q1: plan");
//! assert_eq!(read("readme.md", "# Project\n\nInstall it.\n").source, Source::Heading);
//! assert_eq!(read("Garden plan.md", "Beds\n").written, "Garden plan");
//! assert_eq!(words("Notes for @2026-12-03", Days::Written, |_| None), "Notes for 2026-12-03");
//! ```

use crate::frontmatter::{self, Refusal};
use crate::names;
use chrono::{Datelike, Days as DayCount, NaiveDate};
use kioku_markdown::{
    parse_inline, plain_text, serialize_inline, Document, EditInline, EditInlineKind,
    EditInlineNode, Inline, InlineKind, Span,
};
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

/// A page's title and where it was read from
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Title {
    /// The title as `title:` holds it, its inline syntax included, `""` for an untitled page, which a reader shows as
    /// "Untitled". A heading's or file name's text is the title holding that text, see [`escaped`].
    pub written: String,
    /// Where it was read from
    pub source: Source,
}

impl Title {
    /// The title's [`words`], with links read alone
    #[must_use]
    pub fn words(&self, days: Days) -> String {
        words_alone(&self.written, days)
    }
}

/// The title of the page at `path` with `text`: `title:` when the key is there, even empty; else the body's leading
/// level-1 heading; else the file name without `.md`, as it is
#[must_use]
pub fn read(path: &str, text: &str) -> Title {
    let (properties, _) = frontmatter::parse(text);
    of(&properties, &kioku_markdown::parse(text), path)
}

/// [`read`] for a page whose frontmatter and Markdown the caller parsed already: `properties` its frontmatter's, and
/// `markdown` the page, or its body, as `kioku-markdown` reads it, whose `title` is its leading level-1 heading
#[must_use]
pub fn of(properties: &Map<String, Value>, markdown: &Document, path: &str) -> Title {
    if let Some(value) = properties.get(TITLE_KEY) {
        return Title {
            written: text_of(value),
            source: Source::Key,
        };
    }
    if let Some(heading) = markdown
        .leading_heading
        .as_ref()
        .filter(|_| is_heading_title(properties, markdown))
    {
        return Title {
            written: escaped(&heading.text),
            source: Source::Heading,
        };
    }
    Title {
        written: escaped(names::stem_of(path)),
        source: Source::FileName,
    }
}

/// Whether the body's leading level-1 heading is the page's title rather than a block: it is on a page without
/// `title:`, and a caller that shows the page's title shows it there and not as a block. With `title:` it is a
/// heading like any other, and `kioku-markdown` reports it either way. `properties` and `markdown` as in [`of`].
///
/// ```
/// use kioku_format::{frontmatter, title::is_heading_title};
///
/// let readme = "# Project\n\nInstall it.\n";
/// assert!(is_heading_title(&frontmatter::parse(readme).0, &kioku_markdown::parse(readme)));
/// let page = "---\ntitle: Notes\n---\n# Soil\n";
/// assert!(!is_heading_title(&frontmatter::parse(page).0, &kioku_markdown::parse(page)));
/// ```
#[must_use]
pub fn is_heading_title(properties: &Map<String, Value>, markdown: &Document) -> bool {
    markdown.leading_heading.is_some() && !properties.contains_key(TITLE_KEY)
}

/// A page's `aliases:`, a list of names or one name, each trimmed, without empty ones
pub fn aliases(properties: &Map<String, Value>) -> Vec<String> {
    let names = match properties.get(ALIASES_KEY) {
        Some(Value::Array(items)) => items.iter().map(text_of).collect(),
        Some(Value::Null) | None => Vec::new(),
        Some(value) => vec![text_of(value)],
    };
    names
        .into_iter()
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
        .collect()
}

/// A string-typed key's text: a string as it is, a number or `true` as written, nothing for `null`
fn text_of(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Null => String::new(),
        Value::Number(number) => number.to_string(),
        Value::Bool(flag) => flag.to_string(),
        other => other.to_string(),
    }
}

// MARK: - Inline syntax

/// The inline nodes of the title `written`, as `kioku-markdown` reads one line: text, date mentions and page links.
/// Every other form, such as emphasis or code, is text as written, and text next to text is one node.
///
/// ```
/// use kioku_format::title::parts;
/// use kioku_markdown::InlineKind;
///
/// let parts = parts("Notes *draft* for @2026-12-03");
/// assert!(matches!(&parts[0].kind, InlineKind::Text { text } if text == "Notes *draft* for "));
/// assert!(matches!(&parts[1].kind, InlineKind::Date { value, .. } if value == "2026-12-03"));
/// ```
#[must_use]
pub fn parts(written: &str) -> Vec<Inline> {
    let mut out: Vec<Inline> = Vec::new();
    for node in parse_inline(written) {
        let node = match node.kind {
            InlineKind::Text { .. }
            | InlineKind::Date { .. }
            | InlineKind::WikiLink { embed: false, .. } => node,
            _ => Inline {
                span: node.span,
                kind: InlineKind::Text {
                    text: node.span.of(written).to_string(),
                },
            },
        };
        if let (
            Some(Inline {
                span,
                kind: InlineKind::Text { text },
            }),
            InlineKind::Text { text: more },
        ) = (out.last_mut(), &node.kind)
        {
            text.push_str(more);
            *span = Span::new(span.start, node.span.end);
            continue;
        }
        out.push(node);
    }
    out
}

/// The title holding `content`, a title as the window's editor holds it: text, date mentions and page links
///
/// ```
/// use kioku_format::title::write;
///
/// let content: Vec<kioku_markdown::EditInline> =
///     serde_json::from_str(r#"[{"type": "date", "start": "2026-12-03", "end": null}]"#).unwrap();
/// assert_eq!(write(&content).unwrap(), "@2026-12-03");
/// ```
///
/// # Errors
///
/// [`Refusal::Unsafe`] for a node a title doesn't hold, such as emphasis, or one that can't be written so that it
/// reads back as itself.
pub fn write(content: &[EditInline]) -> Result<String, Refusal> {
    let is_title = content.iter().all(|node| match node {
        EditInline::Keep(_) => false,
        EditInline::Node(node) => matches!(
            node.kind,
            EditInlineKind::Text { .. }
                | EditInlineKind::Date { .. }
                | EditInlineKind::WikiLink { embed: false, .. }
        ),
    });
    if !is_title {
        return Err(Refusal::Unsafe);
    }
    let written = serialize_inline(content).map_err(|_| Refusal::Unsafe)?;
    Ok(written.trim().to_string())
}

/// The title holding another tool's inline content, such as a Notion title's rich text: its text, date mentions and
/// page links as they are, and every other form, such as bold or code, as its text, since a title holds no formatting
///
/// ```
/// use kioku_format::title::written_from;
///
/// let content: Vec<kioku_markdown::EditInline> = serde_json::from_str(
///     r#"[{"type": "strong", "children": [{"type": "text", "text": "Notes"}]}, {"type": "text", "text": " for "},
///         {"type": "date", "start": "2026-12-03", "end": null}]"#,
/// )
/// .unwrap();
/// assert_eq!(written_from(&content), "Notes for @2026-12-03");
/// ```
#[must_use]
pub fn written_from(content: &[EditInline]) -> String {
    let mut kept = Vec::new();
    flatten(content, &mut kept);
    write(&kept).unwrap_or_default()
}

/// `content`'s nodes a title holds, and the text of the others
fn flatten(content: &[EditInline], out: &mut Vec<EditInline>) {
    let text = |text: &str| {
        EditInline::Node(Box::new(EditInlineNode {
            span: None,
            kind: EditInlineKind::Text {
                text: text.to_string(),
            },
        }))
    };
    for node in content {
        let EditInline::Node(node) = node else {
            continue;
        };
        match &node.kind {
            EditInlineKind::Text { .. }
            | EditInlineKind::Date { .. }
            | EditInlineKind::WikiLink { embed: false, .. } => {
                out.push(EditInline::Node(Box::new(EditInlineNode {
                    span: None,
                    kind: node.kind.clone(),
                })));
            }
            EditInlineKind::Code { text: code } | EditInlineKind::Math { text: code, .. } => {
                out.push(text(code));
            }
            EditInlineKind::SoftBreak | EditInlineKind::LineBreak => out.push(text(" ")),
            EditInlineKind::Emph { children }
            | EditInlineKind::Strong { children }
            | EditInlineKind::Strike { children }
            | EditInlineKind::Underline { children }
            | EditInlineKind::Highlight { children }
            | EditInlineKind::Link { children, .. }
            | EditInlineKind::Span { children, .. } => flatten(children, out),
            _ => {}
        }
    }
}

/// The title holding `text` as it is, escaped where it would read as a mention, a link or other syntax, as a title
/// typed in a plain field, read from a heading or a file name, or imported, is written
///
/// ```
/// use kioku_format::title::escaped;
///
/// assert_eq!(escaped("Q1: plan"), "Q1: plan");
/// assert_eq!(escaped("@2026-12-03 *draft*"), "\\@2026-12-03 \\*draft\\*");
/// ```
#[must_use]
pub fn escaped(text: &str) -> String {
    let text = text.trim();
    let content = [EditInline::Node(Box::new(EditInlineNode {
        span: None,
        kind: EditInlineKind::Text {
            text: text.to_string(),
        },
    }))];
    serialize_inline(&content).unwrap_or_else(|_| text.to_string())
}

// MARK: - Words

/// How [`words`] says a title's dates
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Days {
    /// As written, `2026-12-03`, a range's ends joined by ` → `: for a file name, a link by title and the title
    /// order, which stay the same as the days pass
    Written,
    /// In words, as the body's mentions show them: Today, Tomorrow or Yesterday near `today`, else "Dec 3, 2026", with
    /// a time "09:30"
    Shown {
        /// The reader's day
        today: NaiveDate,
    },
}

/// What the title `written` reads as in text, by the format spec's "Titles": its text, a date mention as its date by
/// `days`, and a page link as its label, else as the words of the title of the page it names, which `link_title`
/// gives for the link's target, else as its target as written. `link_title` reads the linked page's title with
/// [`words_alone`], so titles that link each other read once.
///
/// ```
/// use kioku_format::title::{words, Days};
/// use chrono::NaiveDate;
///
/// let on = Days::Shown { today: NaiveDate::from_ymd_opt(2026, 12, 3).unwrap() };
/// assert_eq!(words("@2026-12-03", on, |_| None), "Today");
/// assert_eq!(words("Plan for @2026-12-24", on, |_| None), "Plan for Dec 24, 2026");
/// assert_eq!(words("Plan for 2026-12-03", on, |_| None), "Plan for 2026-12-03");
/// assert_eq!(
///     words("Review of [[van/wiring]]", Days::Written, |_| Some("Wiring".into())),
///     "Review of Wiring"
/// );
/// ```
pub fn words(written: &str, days: Days, link_title: impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(written.len());
    for part in parts(written) {
        match &part.kind {
            InlineKind::Text { text } => out.push_str(text),
            InlineKind::Date { start, end, .. } => {
                out.push_str(&date_words(start.as_deref(), end.as_deref(), days));
            }
            InlineKind::WikiLink {
                target, children, ..
            } => {
                let label = plain_text(children);
                if !label.trim().is_empty() {
                    out.push_str(&label);
                } else if let Some(title) = link_title(target) {
                    out.push_str(&title);
                } else {
                    out.push_str(&plain_text(std::slice::from_ref(&part)));
                }
            }
            _ => {}
        }
    }
    out.trim().to_string()
}

/// [`words`] without the pages links name: a link reads as its label or target, as a linked page's title does inside
/// another's
#[must_use]
pub fn words_alone(written: &str, days: Days) -> String {
    words(written, days, |_| None)
}

/// The targets of the page links in the title `written`, which are links of its page, and whose titles its words read
#[must_use]
pub fn link_targets(written: &str) -> Vec<String> {
    if !written.contains("[[") {
        return Vec::new();
    }
    parts(written)
        .into_iter()
        .filter_map(|part| match part.kind {
            InlineKind::WikiLink { target, .. } => Some(target),
            _ => None,
        })
        .collect()
}

/// Whether the title `written` holds a template's mention of the day a page is made from it, `@{{date:iso}}`,
/// Notion's @Today, so a page made from the template is titled by its day
#[must_use]
pub fn has_template_day(written: &str) -> bool {
    parts(written)
        .iter()
        .any(|part| matches!(part.kind, InlineKind::Date { start: None, .. }))
}

const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/// A date mention's words: a template's mention of its day as "Today", else by `days`. Shown, they are the words of
/// the body's mention chip, `dateText` in the relative style in the window's `src/lib/wording.ts`.
fn date_words(start: Option<&str>, end: Option<&str>, days: Days) -> String {
    let Some(start) = start else {
        return "Today".to_string();
    };
    let end = end.filter(|end| *end != start);
    let Days::Shown { today } = days else {
        return match end {
            Some(end) => format!("{start} → {end}"),
            None => start.to_string(),
        };
    };
    match end {
        None => moment_words(start, true, today),
        Some(end) => {
            let is_same_year = start.get(..4) == end.get(..4);
            format!(
                "{} → {}",
                moment_words(start, !is_same_year, today),
                moment_words(end, true, today)
            )
        }
    }
}

/// `2026-12-03T09:30` as "Today 09:30" on that day, else "Dec 3, 2026 09:30", with the year only `with_year`
fn moment_words(value: &str, with_year: bool, today: NaiveDate) -> String {
    let (day, time) = value.split_once('T').unwrap_or((value, ""));
    let Ok(date) = NaiveDate::parse_from_str(day, "%Y-%m-%d") else {
        return value.to_string();
    };
    let near = [
        (Some(today), "Today"),
        (today.checked_add_days(DayCount::new(1)), "Tomorrow"),
        (today.checked_sub_days(DayCount::new(1)), "Yesterday"),
    ]
    .into_iter()
    .find(|(near, _)| *near == Some(date))
    .map(|(_, words)| words.to_string());
    let words = near.unwrap_or_else(|| {
        let month = MONTHS[date.month0() as usize];
        match with_year {
            true => format!("{month} {}, {}", date.day(), date.year()),
            false => format!("{month} {}", date.day()),
        }
    });
    match time {
        "" => words,
        time => format!("{words} {time}"),
    }
}

// MARK: - Writing

/// `text` with its title set to `title`, as `title:` holds it: in place, or added, first in a page the writer makes (`is_new`). A
/// title read from a leading heading moves into `title:`, and the heading and the blank lines after it go, since the
/// heading was the title's form: a change of the title, not of a block.
///
/// ```
/// use kioku_format::title::with_title;
///
/// assert_eq!(with_title("Body\n", "Q1: plan", true).unwrap(), "---\ntitle: \"Q1: plan\"\n---\nBody\n");
/// assert_eq!(
///     with_title("# Project\n\nInstall it.\n", "Tools", false).unwrap(),
///     "---\ntitle: Tools\n---\nInstall it.\n"
/// );
/// ```
///
/// # Errors
///
/// A [`Refusal`] when the frontmatter doesn't read, or the title wouldn't read back as written.
pub fn with_title(text: &str, title: &str, is_new: bool) -> Result<String, Refusal> {
    let has_key = frontmatter::read(text)?.contains_key(TITLE_KEY);
    let document = kioku_markdown::parse(text);
    let Some(heading) = document.leading_heading.filter(|_| !is_new && !has_key) else {
        return with_key(text, title, is_new);
    };
    let mut end = heading.span.end;
    while let Some(rest) = text.get(end..) {
        let line = rest.find('\n').map_or(rest, |at| &rest[..=at]);
        if line.is_empty() || !line.trim().is_empty() {
            break;
        }
        end += line.len();
    }
    let without = format!("{}{}", &text[..heading.span.start], &text[end..]);
    let written = with_key(&without, title, false)?;
    if read("", &written).source != Source::Key {
        return Err(Refusal::Unsafe);
    }
    Ok(written)
}

/// `text` with `title:` set to `title`, in its place when the page has the key. A page the writer makes gets it as
/// its first key, as a frontmatter written whole is ordered; an existing page gets it at the end of its
/// frontmatter, as any key added to it.
fn with_key(text: &str, title: &str, is_new: bool) -> Result<String, Refusal> {
    let value = Value::String(title.to_string());
    if is_new {
        return frontmatter::set_first(text, TITLE_KEY, &value);
    }
    frontmatter::set(text, &Map::from_iter([(TITLE_KEY.to_string(), value)]), &[])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn properties(text: &str) -> Map<String, Value> {
        frontmatter::read(text).unwrap()
    }

    #[test]
    fn the_title_is_the_key_then_a_leading_heading_then_the_file_name() {
        assert_eq!(
            read("q1-plan.md", "---\ntitle: \"Q1: plan\"\n---\n# Soil\n"),
            Title {
                written: "Q1: plan".into(),
                source: Source::Key
            }
        );
        assert_eq!(
            read("untitled.md", "---\ntitle: \"\"\n---\n# Soil\n").written,
            ""
        );
        assert_eq!(read("untitled.md", "---\ntitle:\n---\n").written, "");
        assert_eq!(
            read("readme.md", "# Project\n\nInstall with `make`.\n"),
            Title {
                written: "Project".into(),
                source: Source::Heading
            }
        );
        let from_name = read("Garden/Garden plan.md", "Beds\n");
        assert_eq!(
            (from_name.written.as_str(), from_name.source),
            ("Garden plan", Source::FileName)
        );
        // A heading that isn't first, or isn't level 1, is no title
        assert_eq!(
            read("notes.md", "Intro\n\n# Later\n").source,
            Source::FileName
        );
        assert_eq!(read("notes.md", "## Soil\n").source, Source::FileName);
        // A number reads as its text, since the title is a string
        assert_eq!(read("x.md", "---\ntitle: 2026\n---\n").written, "2026");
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
        // A page with `title:` keeps its first heading, and an empty `title:` counts
        let keyed = "---\ntitle: Old\n---\n# Soil\n";
        assert_eq!(
            with_title(keyed, "New", false).unwrap(),
            "---\ntitle: New\n---\n# Soil\n"
        );
        assert_eq!(
            with_title("---\n\"title\":\n---\n# Soil\n", "New", false).unwrap(),
            "---\n\"title\": New\n---\n# Soil\n"
        );
        // A title YAML 1.1 reads as a date is quoted
        assert_eq!(
            with_title("Body\n", "2026-11-30", true).unwrap(),
            "---\ntitle: \"2026-11-30\"\n---\nBody\n"
        );
        assert_eq!(
            with_title("# 2026-11-30\n\nBody\n", "2026-12-01", false).unwrap(),
            "---\ntitle: \"2026-12-01\"\n---\nBody\n"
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

    fn content(json: &str) -> Vec<EditInline> {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn a_title_with_mentions_and_links_reads_back_byte_for_byte() {
        for written in [
            "@2026-12-03",
            "Notes for @2026-12-03",
            "@2026-12-01/2026-12-05 trip",
            "@2026-12-03T09:30",
            "Review of [[van/wiring]]",
            "[[van/wiring#Fuses|the fuses]] and @{{date:iso}}",
            "\\@2026-12-03 as text",
            "Q1: plan",
            "C# notes",
            "Trip: Lisbon / Porto?",
        ] {
            let page = with_title("", written, true).unwrap();
            assert_eq!(read("page.md", &page).written, written, "{page}");
            let edits: Vec<EditInline> = parts(written)
                .iter()
                .map(|part| {
                    let kind = match &part.kind {
                        InlineKind::Text { text } => EditInlineKind::Text { text: text.clone() },
                        InlineKind::Date { start, end, .. } => EditInlineKind::Date {
                            start: start.clone(),
                            end: end.clone(),
                        },
                        _ => {
                            return serde_json::from_value(serde_json::json!({
                                "type": "wiki_link",
                                "target": part.span.of(written).trim_start_matches("[[").split(['#', '|', ']']).next().unwrap(),
                                "heading": written.contains("#Fuses").then_some("Fuses"),
                                "children": if written.contains('|') { serde_json::json!([{"type": "text", "text": "the fuses"}]) } else { serde_json::json!([]) },
                            }))
                            .unwrap();
                        }
                    };
                    EditInline::Node(Box::new(EditInlineNode { span: None, kind }))
                })
                .collect();
            assert_eq!(write(&edits).unwrap(), written);
        }
    }

    #[test]
    fn a_title_holds_only_text_mentions_and_links() {
        let parts = parts("A *b* `c` [d](e) $f$ ![[g]] [[h]]");
        assert_eq!(parts.len(), 2);
        assert!(
            matches!(&parts[0].kind, InlineKind::Text { text } if text == "A *b* `c` [d](e) $f$ ![[g]] ")
        );
        // Other nodes aren't a title's, so a writer refuses them rather than lose them
        assert_eq!(
            write(&content(
                r#"[{"type": "strong", "children": [{"type": "text", "text": "b"}]}]"#
            )),
            Err(Refusal::Unsafe)
        );
        assert_eq!(escaped("Notes *draft*"), "Notes \\*draft\\*");
        assert_eq!(
            words_alone(&escaped("Notes *draft*"), Days::Written),
            "Notes *draft*"
        );
        // A line that would start a block in a body is text in a title, as written
        for text in ["1. Intro", "# Plans", "- todo", "> quote", "2026-12-03"] {
            assert_eq!(escaped(text), text);
            assert_eq!(words_alone(text, Days::Written), text);
        }
    }

    #[test]
    fn a_titles_words_read_its_mentions_as_dates_and_its_links_as_titles() {
        let today = Days::Shown {
            today: NaiveDate::from_ymd_opt(2026, 12, 3).unwrap(),
        };
        let shown = |written: &str| words_alone(written, today);
        assert_eq!(shown("@2026-12-03"), "Today");
        assert_eq!(shown("@2026-12-04"), "Tomorrow");
        assert_eq!(shown("Notes for @2026-12-02"), "Notes for Yesterday");
        assert_eq!(shown("@2026-12-24T09:30"), "Dec 24, 2026 09:30");
        assert_eq!(shown("@2026-12-01/2026-12-05"), "Dec 1 → Dec 5, 2026");
        assert_eq!(
            shown("@2026-12-30/2027-01-02"),
            "Dec 30, 2026 → Jan 2, 2027"
        );
        assert_eq!(shown("@{{date:iso}}"), "Today");
        // Only a mention reads as a date in words: a day written as text stays as written
        assert_eq!(shown("Plan for 2026-12-04"), "Plan for 2026-12-04");
        assert_eq!(shown("\\@2026-12-04"), "@2026-12-04");
        assert_eq!(shown(""), "");

        let written = |text: &str| words_alone(text, Days::Written);
        assert_eq!(written("@2026-12-03"), "2026-12-03");
        assert_eq!(written("@2026-12-01/2026-12-05"), "2026-12-01 → 2026-12-05");

        // A link reads as its label, the title of the page it names, else its target as written
        let titles = |target: &str| (target == "van/wiring").then(|| "Wiring".to_string());
        assert_eq!(
            words("Fix [[van/wiring]]", Days::Written, titles),
            "Fix Wiring"
        );
        assert_eq!(
            words("Fix [[van/wiring|it]]", Days::Written, titles),
            "Fix it"
        );
        assert_eq!(words("Fix [[gone]]", Days::Written, titles), "Fix gone");
        assert_eq!(
            link_targets("Fix [[van/wiring]] and [[a|b]]"),
            ["van/wiring", "a"]
        );
        assert!(has_template_day("Daily @{{date:iso}}"));
        assert!(!has_template_day("Daily @2026-12-03"));
    }

    #[test]
    fn a_title_that_starts_with_a_mention_or_link_is_quoted() {
        assert_eq!(
            with_title("", "@2026-12-03", true).unwrap(),
            "---\ntitle: \"@2026-12-03\"\n---\n"
        );
        assert_eq!(
            with_title("", "[[van/wiring]] fixes", true).unwrap(),
            "---\ntitle: \"[[van/wiring]] fixes\"\n---\n"
        );
        // YAML reads a mention or link after other words as the same string unquoted
        assert_eq!(
            with_title("", "Notes for @2026-12-03", true).unwrap(),
            "---\ntitle: Notes for @2026-12-03\n---\n"
        );
    }

    #[test]
    fn a_heading_or_file_name_is_a_title_holding_its_text() {
        assert_eq!(read("x.md", "# Notes *draft*\n").written, "Notes draft");
        assert_eq!(read("@2026-12-03.md", "Body\n").written, "\\@2026-12-03");
        assert_eq!(
            read("@2026-12-03.md", "Body\n").words(Days::Written),
            "@2026-12-03"
        );
    }
}
