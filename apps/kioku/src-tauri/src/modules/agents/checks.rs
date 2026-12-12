//! The checks `kioku mcp` runs on an agent's write before `pages::apply`, against the ways agents damage pages:
//!
//! - [`check_markdown`] refuses a page whose Markdown an agent broke: a container that is never closed, a `:::`
//!   line that closes nothing, a code fence that is never closed, or frontmatter that doesn't read as YAML. Each
//!   problem is found by the Markdown crate's own parse, and frontmatter by `kioku_format`. A problem the page
//!   already had isn't the agent's, so a write that keeps it is allowed.
//! - [`check_removal`] refuses a whole-text write that would remove most of a page, unless the agent says it means
//!   to with `allow_removing`.
//! - [`check_anchors`] refuses a block anchor a write gives a second block of the page, and a synced block written
//!   without one, by the body spec's anchors and synced block. Where an embed leads is `kioku mcp`'s check, as it
//!   needs the workspace.
//! - [`check_row_properties`] refuses values an agent sets on a database row that don't fit the database: a property
//!   it doesn't have, a value of another type, an option it doesn't list, a relation that isn't page links, or a
//!   property Kioku works out itself. The format reads such values as no value or text, so they would be lost quietly.

use crate::common::format_words;
use crate::modules::database::dates;
use crate::modules::database::schema::{Kind as PropertyKind, Schema};
use crate::modules::pages::blocks::SYNCED;
use kioku_format::frontmatter;
use kioku_format::links;
use kioku_format::names::is_page;
use kioku_markdown::{walk, BlockKind};
use serde_json::{Map, Value};
use std::collections::HashMap;
use yaml_rust2::YamlLoader;

/// A whole-text write that would remove this share of a page's text or more is refused without `allow_removing`.
/// Half catches the usual accidents, which lose most of a page: a text cut short, a "rest unchanged" placeholder,
/// a page replaced by only its new part. Reworded paragraphs and a dropped section pass, and show in Changes,
/// where Discard takes them back.
const REMOVING_SHARE: f64 = 0.5;

/// Removing fewer characters than this is never refused, so a short page or a small cut needs no flag. It is about
/// a short paragraph.
const REMOVING_CHARS: usize = 200;

/// At most this many problems are named in a refusal
const NAMED_PROBLEMS: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Kind {
    UnclosedContainer,
    StrayCloser,
    UnclosedFence,
    Frontmatter,
}

/// A problem in a page's Markdown, at its 1-based `line`. `key` is what it is regardless of where, such as the
/// line that opens an unclosed container, so the same problem in an older text is known after lines moved.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Problem {
    kind: Kind,
    line: usize,
    key: String,
    message: String,
}

/// Refuses a page's new `text` when it has Markdown problems that `base`, the text the agent read, didn't have
pub fn check_markdown(path: &str, base: &str, text: &str) -> Result<(), String> {
    if !is_page(path) {
        return Ok(());
    }
    // Each problem of the base excuses one of the same kind and key in the new text
    let mut known: HashMap<(Kind, String), usize> = HashMap::new();
    for problem in problems(base) {
        *known.entry((problem.kind, problem.key)).or_default() += 1;
    }
    let added: Vec<Problem> = problems(text)
        .into_iter()
        .filter(|problem| {
            let left = known
                .get_mut(&(problem.kind, problem.key.clone()))
                .filter(|n| **n > 0);
            return match left {
                Some(n) => {
                    *n -= 1;
                    false
                }
                None => true,
            };
        })
        .collect();
    if added.is_empty() {
        return Ok(());
    }
    let named: Vec<String> = added
        .iter()
        .take(NAMED_PROBLEMS)
        .map(|p| format!("- line {}: {}", p.line, p.message))
        .collect();
    let more = match added.len().saturating_sub(NAMED_PROBLEMS) {
        0 => String::new(),
        n => format!("\n- and {n} more"),
    };
    return Err(format!(
        "{path} would have broken Markdown, so nothing was written. Fix these in what you write and try again:\n{}{more}",
        named.join("\n")
    ));
}

/// The Markdown problems of a page's text, in the order of their lines
fn problems(text: &str) -> Vec<Problem> {
    let mut found = Vec::new();
    if let Some(problem) = frontmatter_problem(text) {
        found.push(problem);
    }
    let document = kioku_markdown::parse(text);
    for block in walk(&document.blocks) {
        let start = block.span.start;
        let opening = first_line(text, start);
        let line = line_of(text, start);
        match &block.kind {
            BlockKind::Container { closed: false, .. } => found.push(Problem {
                kind: Kind::UnclosedContainer,
                line,
                key: opening.to_string(),
                message: format!(
                    "`{opening}` is never closed. Add a line of as many colons after its last block."
                ),
            }),
            BlockKind::Code {
                fenced: true,
                closed: false,
                ..
            }
            | BlockKind::FencedBlock { closed: false, .. } => found.push(Problem {
                kind: Kind::UnclosedFence,
                line,
                key: opening.to_string(),
                message: format!(
                    "the fence {opening} is never closed, so the rest of the page reads as code. Add a closing fence after it."
                ),
            }),
            BlockKind::Paragraph { .. } => found.extend(stray_closers(text, block.span.start, block.span.end)),
            _ => {}
        }
    }
    found.sort_by_key(|p| p.line);
    return found;
}

/// The lines of colons in a paragraph. A line of colons that closes a container is the container's, so one in a
/// paragraph closes nothing and reads as text.
fn stray_closers(text: &str, start: usize, end: usize) -> Vec<Problem> {
    let first = line_of(text, start);
    return text[start..end]
        .lines()
        .enumerate()
        .filter_map(|(i, line)| {
            // A paragraph in a list item or quote carries its indent or `> ` on every line
            let bare = line.trim_start_matches([' ', '\t', '>']).trim_end();
            let is_colons = bare.len() >= 3 && bare.chars().all(|c| c == ':');
            return is_colons.then(|| Problem {
                kind: Kind::StrayCloser,
                line: first + i,
                key: bare.to_string(),
                message: format!(
                    "`{bare}` closes no container and shows as text. Remove it, or open the container it should close. A container around others takes more colons than they have, since a closing line closes every container it fits."
                ),
            });
        })
        .collect();
}

/// The problem of frontmatter that doesn't read as YAML properties, or that is opened and never closed
fn frontmatter_problem(text: &str) -> Option<Problem> {
    let Some(split) = frontmatter::split(text) else {
        return frontmatter::is_opened(text).then(|| Problem {
            kind: Kind::Frontmatter,
            line: 1,
            key: String::new(),
            message: "the page opens frontmatter with `---`, but no `---` line closes it. Close it, or write a rule as `***`."
                .to_string(),
        });
    };
    frontmatter::read(text).err()?;
    // The YAML parser's own line, after the opening `---`
    let (line, reason) = match YamlLoader::load_from_str(split.yaml) {
        Err(e) => (e.marker().line() + 2, e.info().to_string()),
        Ok(_) => (2, "it isn't `key: value` properties".to_string()),
    };
    return Some(Problem {
        kind: Kind::Frontmatter,
        line,
        key: split.yaml.to_string(),
        message: format!("the frontmatter doesn't read as YAML: {reason}."),
    });
}

/// The line starting at `at`, without its line ending or the spaces around it
fn first_line(text: &str, at: usize) -> &str {
    let rest = &text[at..];
    return rest[..rest.find('\n').unwrap_or(rest.len())].trim();
}

/// The 1-based line of byte `at`
fn line_of(text: &str, at: usize) -> usize {
    return text.as_bytes()[..at.min(text.len())]
        .iter()
        .filter(|&&b| b == b'\n')
        .count()
        + 1;
}

/// Refuses a whole-text write of `text` over `base`, the text the agent read, that would remove most of it, unless
/// `allow_removing`. What is removed is the words of `base`, by their characters, that `text` no longer has, in any
/// order: so moving a section removes nothing, and rewording a sentence removes only the words that changed.
pub fn check_removal(
    path: &str,
    base: &str,
    text: &str,
    allow_removing: bool,
) -> Result<(), String> {
    if allow_removing {
        return Ok(());
    }
    let (removed, total) = removed(base, text);
    if removed < REMOVING_CHARS || (removed as f64) < (total as f64) * REMOVING_SHARE {
        return Ok(());
    }
    let share = (removed as f64 / total as f64 * 100.0).round();
    return Err(format!(
        "This would remove {share}% of {path}'s text, so nothing was written. If you mean to remove it, call edit_page again with allow_removing: true. To change only part of the page, use edits."
    ));
}

/// The characters of `base`'s words that `text` doesn't have, and of all of them
fn removed(base: &str, text: &str) -> (usize, usize) {
    let mut kept: HashMap<&str, usize> = HashMap::new();
    for word in text.split_whitespace() {
        *kept.entry(word).or_default() += 1;
    }
    let (mut removed, mut total) = (0, 0);
    for word in base.split_whitespace() {
        let length = word.chars().count();
        total += length;
        match kept.get_mut(word).filter(|n| **n > 0) {
            Some(n) => *n -= 1,
            None => removed += length,
        }
    }
    return (removed, total);
}

/// Refuses a page's new `text` that has an anchor id on more blocks than `base`, the text the agent read, or more
/// synced blocks without an anchor: ids are unique in a page, compared without case, and a synced block is
/// written only with one
pub fn check_anchors(path: &str, base: &str, text: &str) -> Result<(), String> {
    if !is_page(path) {
        return Ok(());
    }
    let counts = |text: &str| {
        let document = kioku_markdown::parse(text);
        let mut ids: HashMap<String, usize> = HashMap::new();
        for id in kioku_markdown::anchor_ids(&document) {
            *ids.entry(id.to_ascii_lowercase()).or_default() += 1;
        }
        let unanchored = walk(&document.blocks)
            .filter(|b| matches!(&b.kind, BlockKind::Container { name, anchor: None, .. } if name == SYNCED))
            .count();
        return (ids, unanchored);
    };
    let (before, unanchored_before) = counts(base);
    let (after, unanchored) = counts(text);
    let mut doubled: Vec<&String> = after
        .iter()
        .filter(|(id, n)| **n > 1 && **n > before.get(*id).copied().unwrap_or(0))
        .map(|(id, _)| id)
        .collect();
    doubled.sort();
    if let Some(id) = doubled.first() {
        return Err(format!(
            "{path} would have the anchor ^{id} on two blocks, so nothing was written. An anchor names one block of its page: give the new one another id, such as ^{id}-2."
        ));
    }
    if unanchored > unanchored_before {
        return Err(format!(
            "{path} would have a synced block without an anchor, so nothing was written. Write it as `:::synced ^id`, the id from its first words, so embeds can show it."
        ));
    }
    return Ok(());
}

/// Refuses `properties` an agent sets on a row of the database `schema` describes where a value doesn't fit its
/// property, naming each and how to write it. Null removes a property, and the page's own keys, such as `icon`, are
/// no properties. A value holding a template's variable, such as `{{date}}`, is left to the template. A name the
/// database doesn't declare is a row's key of its own, which the format keeps, so it passes with a note for the
/// agent's answer, in case it meant one that is.
pub fn check_row_properties(
    schema: &Schema,
    properties: &Map<String, Value>,
) -> Result<Vec<String>, String> {
    let mut problems = Vec::new();
    let mut notes = Vec::new();
    for (name, value) in properties {
        if value.is_null()
            || frontmatter::OWN_KEYS.contains(&name.as_str())
            || frontmatter::is_reserved_key(name)
            || value.as_str().is_some_and(|text| text.contains("{{"))
        {
            continue;
        }
        let Some(property) = schema.property(name) else {
            let settable: Vec<&str> = schema
                .properties
                .iter()
                .filter(|p| is_written(&p.kind))
                .map(|p| p.name.as_str())
                .collect();
            notes.push(format!(
                "{} has no property {name:?}, so it is written as a key of the row's own that no column shows; declare it in its database.yaml to make it one. Its properties: {}.",
                schema.title,
                format_words::listed(&settable, "and")
            ));
            continue;
        };
        if let Some(problem) = value_problem(name, &property.kind, value) {
            problems.push(problem);
        }
    }
    if problems.is_empty() {
        return Ok(notes);
    }
    // Every one, however many, so a single retry can fix them all
    return Err(format!("Nothing was written. {}", problems.join(" ")));
}

/// Whether a row holds values of the property in its frontmatter, rather than Kioku working them out
fn is_written(kind: &PropertyKind) -> bool {
    return !matches!(
        kind,
        PropertyKind::Created
            | PropertyKind::Edited
            | PropertyKind::Reverse { .. }
            | PropertyKind::Rollup { .. }
            | PropertyKind::Formula(_)
    );
}

/// What is wrong with `value` for the property `name` of `kind`, with how to write it, `None` when it fits
fn value_problem(name: &str, kind: &PropertyKind, value: &Value) -> Option<String> {
    let strings = |value: &Value| -> Option<Vec<String>> {
        return match value {
            Value::String(text) => Some(vec![text.clone()]),
            Value::Array(items) => items
                .iter()
                .map(|item| item.as_str().map(str::to_string))
                .collect(),
            _ => None,
        };
    };
    let not_options = |options: &[String], values: &[String]| -> Option<String> {
        let unknown: Vec<&str> = values
            .iter()
            .filter(|v| !options.contains(v))
            .map(String::as_str)
            .collect();
        if unknown.is_empty() {
            return None;
        }
        let quoted: Vec<String> = unknown.iter().map(|v| format!("{v:?}")).collect();
        let listed: Vec<&str> = options.iter().map(String::as_str).collect();
        let options = if listed.is_empty() {
            "it has none yet".to_string()
        } else {
            format!("its options are {}", format_words::listed(&listed, "and"))
        };
        return Some(format!(
            "{} isn't an option of {name}: {options}. Add an option to its database.yaml first to use a new one.",
            format_words::listed(&quoted.iter().map(String::as_str).collect::<Vec<_>>(), "and")
        ));
    };
    match kind {
        PropertyKind::Created | PropertyKind::Edited => Some(format!(
            "{name} is when the row was made or edited, which Kioku keeps itself; leave it out."
        )),
        PropertyKind::Rollup { .. } | PropertyKind::Formula(_) => Some(format!(
            "{name} is worked out by Kioku from the row's other properties; leave it out."
        )),
        PropertyKind::Reverse { database, relation } => Some(format!(
            "{name} lists the rows of {database} whose {relation} links here; set {relation} on those rows instead."
        )),
        PropertyKind::Number if !value.is_number() => Some(format!(
            "{name} is a number: write it as one, such as 7, not {value}."
        )),
        PropertyKind::Checkbox if !value.is_boolean() => Some(format!(
            "{name} is a checkbox: write true or false, not {value}."
        )),
        // A date as a row stores it, or as a picker hands one over, which is written as stored
        PropertyKind::Date if dates::from_json(value).is_none() && dates::written(value).is_none() => {
            Some(format!(
            "{name} is a date: write \"2026-12-14\", \"2026-12-14T09:30\", or a range \"2026-12-14/2026-12-16\", not {value}."
            ))
        }
        PropertyKind::Select(_) | PropertyKind::Status(_) | PropertyKind::MultiSelect(_) => {
            let many = matches!(kind, PropertyKind::MultiSelect(_));
            let Some(values) = strings(value).filter(|_| many || value.is_string()) else {
                let form = if many { "a list of option names" } else { "one option's name" };
                return Some(format!("{name} takes {form}, not {value}."));
            };
            not_options(&kind.options().unwrap_or_default(), &values)
        }
        PropertyKind::Relation { database, .. } => {
            let values = strings(value).unwrap_or_default();
            let is_links = !values.is_empty() || value.as_array().is_some_and(Vec::is_empty);
            if is_links && values.iter().all(|v| links::parse_value(v).is_some()) {
                return None;
            }
            Some(format!(
                "{name} links rows of {database}: write each as a page link by its path, such as [\"[[{database}/row-name]]\"], not {value}."
            ))
        }
        PropertyKind::Files if strings(value).is_none() => Some(format!(
            "{name} takes a path or web address, or a list of them, not {value}."
        )),
        PropertyKind::Text | PropertyKind::Url | PropertyKind::Email | PropertyKind::Phone if value.is_array() || value.is_object() => {
            Some(format!("{name} takes one value, not {value}."))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_an_anchor_on_two_blocks_and_a_synced_block_without_one() {
        let base = "One ^one\n";

        assert!(check_anchors("Plan.md", base, "One ^one\n\nTwo ^two\n").is_ok());
        let doubled = check_anchors("Plan.md", base, "One ^one\n\nTwo ^ONE\n").unwrap_err();
        assert!(doubled.contains("^one on two blocks"), "{doubled}");
        // A page that had the problem may keep it
        assert!(check_anchors("Plan.md", "A ^a\n\nB ^a\n", "A ^a\n\nB ^a\n\nC\n").is_ok());
        let bare = check_anchors("Plan.md", base, ":::synced\n\nText\n\n:::\n").unwrap_err();
        assert!(bare.contains("`:::synced ^id`"), "{bare}");
    }

    fn refusal(base: &str, text: &str) -> String {
        return check_markdown("Plan.md", base, text).unwrap_err();
    }

    #[test]
    fn broken_markdown_is_refused_with_its_line() {
        let toggle = refusal("", "Intro.\n\n:::toggle Packing\n\n- Tent\n");
        assert!(
            toggle.contains("line 3: `:::toggle Packing` is never closed"),
            "{toggle}"
        );
        let stray = refusal("", "Intro.\n\nMore.\n:::\n");
        assert!(
            stray.contains("line 4: `:::` closes no container"),
            "{stray}"
        );
        let code = refusal("", "Intro.\n\n```js\nlet x = 1\n");
        assert!(
            code.contains("line 3: the fence ```js is never closed"),
            "{code}"
        );
        let yaml = refusal("", "---\nStatus: [Done\n---\nIntro.\n");
        assert!(
            yaml.contains("the frontmatter doesn't read as YAML"),
            "{yaml}"
        );
        let open = refusal("", "---\nStatus: Done\nIntro.\n");
        assert!(
            open.contains("line 1: the page opens frontmatter"),
            "{open}"
        );
        // Lines that end in a lone `\r`, as the body's grammar reads them
        let open_cr = refusal("", "---\rStatus: Done\rIntro.\r");
        assert!(
            open_cr.contains("line 1: the page opens frontmatter"),
            "{open_cr}"
        );
        // Inside a list item and a quote too
        let nested = refusal(
            "",
            "- Item\n\n  :::toggle Inner\n\n  Text\n\n> Quoted\n> :::\n",
        );
        assert!(
            nested.contains("line 3: `:::toggle Inner`") && nested.contains("line 8: `:::`"),
            "{nested}"
        );
    }

    #[test]
    fn nesting_that_closes_early_is_refused() {
        // Equal counts: the first closing line closes both toggles, so the second closes nothing
        let equal = refusal("", ":::toggle Outer\n:::toggle Inner\nText\n:::\n:::\n");
        assert!(
            equal.contains("line 5: `:::` closes no container")
                && equal.contains("takes more colons"),
            "{equal}"
        );
        // A code sample's colon line closes the toggle around it, so the code is cut short
        let sample = refusal("", ":::toggle Tip\n\n```md\n:::\n```\n\n:::\n");
        assert!(
            sample.contains("the fence ```md is never closed"),
            "{sample}"
        );
        let raised = ":::::toggle Tip\n\n```md\n::::\n```\n\n:::::\n";
        assert_eq!(check_markdown("Plan.md", "", raised), Ok(()));
    }

    #[test]
    fn well_formed_markdown_passes() {
        let page = "---\nStatus: Done\n---\n::::toggle Outer\n:::toggle Inner\nText\n:::\n::::\n\n```md\n:::\n```\n\n***\n";
        assert_eq!(check_markdown("Plan.md", "", page), Ok(()));
        // YAML files aren't Markdown
        assert_eq!(check_markdown("Books/database.yaml", "", ":::\n"), Ok(()));
    }

    #[test]
    fn problems_the_page_already_had_dont_block_a_write() {
        let base = "---\nStatus: [Done\n---\nStray.\n:::\n\n:::toggle Old\n\nText\n";
        // Lines added above move the old problems, which stay the page's
        let text = base.replace("Stray.", "A new line.\n\nStray, longer.");
        assert_eq!(check_markdown("Plan.md", base, &text), Ok(()));
        // A second stray closer is the agent's
        let more = text.replace("A new line.", "Another.\n:::");
        assert!(refusal(base, &more).contains("`:::` closes no container"));
    }

    #[test]
    fn a_write_that_removes_most_of_a_page_needs_allow_removing() {
        let base = "Tomatoes along the fence, peppers by the shed, and basil in pots on the sill. "
            .repeat(6);
        let cut = "Tomatoes along the fence.\n";
        let refused = check_removal("Garden.md", &base, cut, false).unwrap_err();
        assert!(refused.contains("allow_removing: true"), "{refused}");
        assert!(refused.contains("% of Garden.md"), "{refused}");
        assert_eq!(check_removal("Garden.md", &base, cut, true), Ok(()));
    }

    #[test]
    fn moving_rewording_and_short_pages_are_not_removal() {
        let first = "Tomatoes along the fence, peppers by the shed, and basil in pots. ".repeat(4);
        let second =
            "Water on Sundays and Wednesdays, mulch in May, and turn the compost. ".repeat(4);
        let base = format!("{first}\n\n{second}");
        // Sections swapped, and one word changed
        let moved = format!("{}\n\n{first}", second.replacen("Sundays", "Mondays", 1));
        assert_eq!(check_removal("Garden.md", &base, &moved, false), Ok(()));
        // A dropped section under half the page
        let dropped = format!("{first}\n\n{}", &second[..second.len() / 3]);
        assert_eq!(check_removal("Garden.md", &base, &dropped, false), Ok(()));
        // A short page can be replaced whole
        assert_eq!(
            check_removal("Garden.md", "Tomatoes along the fence.\n", "Peas.\n", false),
            Ok(())
        );
    }

    fn books() -> Schema {
        use crate::modules::database::schema::{Property, StatusGroup};
        let property = |name: &str, kind: PropertyKind| Property {
            name: name.to_string(),
            kind,
        };
        return Schema {
            properties: vec![
                property("Pages", PropertyKind::Number),
                property("Owned", PropertyKind::Checkbox),
                property("Read", PropertyKind::Date),
                property(
                    "Shelf",
                    PropertyKind::Select(vec!["Home".into(), "Office".into()]),
                ),
                property("Tags", PropertyKind::MultiSelect(vec!["Sci-fi".into()])),
                property(
                    "Stage",
                    PropertyKind::Status(vec![("Reading".into(), StatusGroup::Doing)]),
                ),
                property(
                    "Author",
                    PropertyKind::Relation {
                        database: "people".into(),
                        reverse: Some("Books".into()),
                    },
                ),
                property("Score", PropertyKind::Formula(Err("not parsed".into()))),
            ],
            title: "Books".to_string(),
            ..Schema::default()
        };
    }

    #[test]
    fn row_properties_that_fit_the_database_pass() {
        let set = serde_json::json!({
            "Pages": 412,
            "Owned": true,
            "Read": "2026-12-14T09:30/2026-12-16T17:00",
            "Shelf": "Home",
            "Tags": ["Sci-fi"],
            "Stage": "Reading",
            "Author": ["[[people/ursula-le-guin]]"],
            "icon": "📚",
            "Shelf note": null,
        });
        let notes = check_row_properties(&books(), set.as_object().unwrap()).unwrap();
        assert!(notes.is_empty(), "{notes:?}");
        // A template's variable is the template's to fill in
        let template = serde_json::json!({ "Read": "{{date}}" });
        assert!(check_row_properties(&books(), template.as_object().unwrap()).is_ok());
    }

    #[test]
    fn row_properties_that_dont_fit_are_refused_with_how_to_write_them() {
        let refusal = |set: serde_json::Value| {
            return check_row_properties(&books(), set.as_object().unwrap()).unwrap_err();
        };
        let number = refusal(serde_json::json!({ "Pages": "412" }));
        assert!(number.contains("Pages is a number"), "{number}");
        let checkbox = refusal(serde_json::json!({ "Owned": "yes" }));
        assert!(checkbox.contains("true or false"), "{checkbox}");
        let range = refusal(serde_json::json!({ "Read": "2026-12-14 to 2026-12-16" }));
        assert!(range.contains("\"2026-12-14/2026-12-16\""), "{range}");
        let option = refusal(serde_json::json!({ "Stage": "Finished" }));
        assert!(
            option.contains("\"Finished\" isn't an option of Stage: its options are Reading"),
            "{option}"
        );
        let tags = refusal(serde_json::json!({ "Tags": ["Sci-fi", "Poetry"] }));
        assert!(
            tags.contains("\"Poetry\" isn't an option of Tags"),
            "{tags}"
        );
        let link = refusal(serde_json::json!({ "Author": ["Ursula Le Guin"] }));
        assert!(link.contains("[[people/row-name]]"), "{link}");
        let formula = refusal(serde_json::json!({ "Score": 3 }));
        assert!(formula.contains("worked out by Kioku"), "{formula}");
        // Every problem at once, so one retry fixes them all
        let all = refusal(serde_json::json!({
            "Author": "Ursula", "Owned": 1, "Pages": "1", "Read": "soon", "Score": 1, "Shelf": "Attic",
        }));
        for name in ["Author", "Owned", "Pages", "Read", "Score", "Shelf"] {
            assert!(all.contains(name), "{name}: {all}");
        }
    }

    #[test]
    fn a_name_the_database_doesnt_declare_passes_with_a_note() {
        let set = serde_json::json!({ "Rating": 5 });
        let notes = check_row_properties(&books(), set.as_object().unwrap()).unwrap();
        assert_eq!(notes.len(), 1);
        assert!(
            notes[0].contains("Books has no property \"Rating\""),
            "{notes:?}"
        );
    }
}
