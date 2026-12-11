//! What a page's title and a text property's value share: text with date mentions and page links in it, the words it
//! reads as, and how its mentions are written.

use crate::frontmatter::Refusal;
use chrono::{Datelike, Days as DayCount, NaiveDate};
use kioku_markdown::{
    plain_text, EditInline, EditInlineKind, EditInlineNode, Inline, InlineKind, SerializeError,
};

// MARK: - Words

/// How a title's or a text property's words say its dates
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

/// What `parts` read as in text: their text, a date mention as its date by `days`, and a page link as its label,
/// else as what `link_title` gives for its target, else as its target as written
pub(crate) fn words(
    parts: &[Inline],
    days: Days,
    link_title: impl Fn(&str) -> Option<String>,
) -> String {
    let mut out = String::new();
    for part in parts {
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
                    out.push_str(&plain_text(std::slice::from_ref(part)));
                }
            }
            _ => {}
        }
    }
    out.trim().to_string()
}

/// The targets of the page links among `parts`
pub(crate) fn link_targets(parts: &[Inline]) -> Vec<String> {
    parts
        .iter()
        .filter_map(|part| match &part.kind {
            InlineKind::WikiLink { target, .. } => Some(target.clone()),
            _ => None,
        })
        .collect()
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

/// What of another tool's inline `content` a title or a text property holds: its text, date mentions and page links
/// as they are, every other form, such as bold or code, as its text, and a line break as `line_break`
pub(crate) fn held(content: &[EditInline], line_break: &str) -> Vec<EditInline> {
    let mut out = Vec::new();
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
            EditInlineKind::SoftBreak | EditInlineKind::LineBreak => out.push(text(line_break)),
            EditInlineKind::Emph { children }
            | EditInlineKind::Strong { children }
            | EditInlineKind::Strike { children }
            | EditInlineKind::Underline { children }
            | EditInlineKind::Highlight { children }
            | EditInlineKind::Link { children, .. }
            | EditInlineKind::Span { children, .. } => out.extend(held(children, line_break)),
            _ => {}
        }
    }
    out
}

/// `text` as an inline node
pub(crate) fn text(text: &str) -> EditInline {
    EditInline::Node(Box::new(EditInlineNode {
        span: None,
        kind: EditInlineKind::Text {
            text: text.to_string(),
        },
    }))
}

/// `content` as `serialize` writes it. A mention that `read` would read as text there, as right after a letter, gets
/// a space beside it, so what the editor shows as a mention stays one.
///
/// # Errors
///
/// [`Refusal::Unsafe`] for content that can't be written so that it reads back as itself.
pub(crate) fn write(
    content: &[EditInline],
    serialize: impl Fn(&[EditInline]) -> Result<String, SerializeError>,
    read: impl Fn(&str) -> Vec<Inline>,
) -> Result<String, Refusal> {
    let mentions = content.iter().filter(|node| is_mention(node)).count();
    let reads_back = |written: &String| {
        let found = read(written);
        let found = found
            .iter()
            .filter(|part| matches!(part.kind, InlineKind::Date { .. }));
        found.count() == mentions
    };
    if let Some(written) = serialize(content).ok().filter(reads_back) {
        return Ok(written);
    }
    serialize(&spaced(content))
        .ok()
        .filter(reads_back)
        .ok_or(Refusal::Unsafe)
}

fn is_mention(node: &EditInline) -> bool {
    matches!(node, EditInline::Node(node) if matches!(node.kind, EditInlineKind::Date { .. }))
}

/// `content` with a space where a mention is right beside another one or a character that would be part of its word
fn spaced(content: &[EditInline]) -> Vec<EditInline> {
    let joins = |c: char| c.is_alphanumeric() || "_@./:-\\".contains(c);
    let mut out: Vec<EditInline> = Vec::new();
    for node in content {
        if let Some(before) = out.last() {
            let edge = match (is_mention(before), is_mention(node)) {
                (true, true) => Some('@'),
                // A full stop ends a mention, and one before a letter doesn't
                (true, false) => {
                    text_of(node).and_then(|text| text.trim_start_matches('.').chars().next())
                }
                (false, true) => text_of(before).and_then(|text| text.chars().next_back()),
                (false, false) => None,
            };
            if edge.is_some_and(joins) {
                out.push(text(" "));
            }
        }
        out.push(node.clone());
    }
    out
}

fn text_of(node: &EditInline) -> Option<&str> {
    match node {
        EditInline::Node(node) => match &node.kind {
            EditInlineKind::Text { text } => Some(text),
            _ => None,
        },
        EditInline::Keep(_) => None,
    }
}
