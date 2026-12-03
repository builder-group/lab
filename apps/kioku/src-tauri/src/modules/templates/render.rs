//! A template's text made into a page's: its variable filled in for the day the page is made, its frontmatter as the
//! page's preset properties and its body as the page's body.
//!
//! A template knows what Notion's know of the moment a page is made from it: its day. `{{date:iso}}` is that day,
//! such as 2026-11-27, and a template's @Today is the date mention `@{{date:iso}}`, so it becomes the day the page
//! is made for. Any other variable stays as written.
//!
//! A variable in frontmatter can make the YAML unreadable as written, `Date: {{date:iso}}` reads as a mapping. So
//! frontmatter is read with each variable masked by a plain word, `kioku_format::template`, and its values are filled
//! in after reading.

use crate::modules::templates::periods;
use chrono::NaiveDate;
use kioku_format::frontmatter;
use kioku_format::template::{next_variable, variable_name, Masked};
use serde_json::{Map, Value};

const UNREADABLE: &str =
    "The template's frontmatter can't be read. Fix the YAML at the top of it first.";

/// `text` with `{{date:iso}}` filled in for `day`, and any other variable as written
pub fn render(text: &str, day: NaiveDate) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, variable, after)) = next_variable(rest) {
        out.push_str(before);
        match variable_name(variable) {
            "date:iso" => out.push_str(&periods::iso(day)),
            _ => out.push_str(variable),
        }
        rest = after;
    }
    out.push_str(rest);
    return out;
}

/// A new page's text from a template's: its variable filled in, the frontmatter's properties as presets and the body
/// as the page's body. Comments and the form of the template's frontmatter stay where its values read the same once
/// filled in. A frontmatter that can't be read is an error rather than a page without its properties.
pub fn instantiate(template: &str, day: NaiveDate) -> Result<String, String> {
    let Some(split) = frontmatter::split(template) else {
        return Ok(render(template, day));
    };
    let fill = |original: &str| render(original, day);
    let head = format!("{}{}{}", split.open, split.yaml, split.close);
    let body = render(split.body, day);
    let masked = Masked::new(split.yaml);
    let masked_head = format!("{}{}{}", split.open, masked.text, split.close);
    let presets = frontmatter::read(&masked_head).map_err(|_| UNREADABLE.to_string())?;
    let filled: Map<String, Value> = presets
        .iter()
        .map(|(key, value)| (key.clone(), masked.fill(value, &fill)))
        .collect();
    let rendered = fill(&head);
    if frontmatter::read(&rendered).is_ok_and(|read| read == filled) {
        return Ok(rendered + &body);
    }
    // Such as `Topic: {{topic}}`, a variable Kioku doesn't know, which reads as a mapping unquoted: the values are
    // written in their place
    let changed: Map<String, Value> = filled
        .into_iter()
        .filter(|(key, value)| presets.get(key) != Some(value))
        .collect();
    let written = frontmatter::set(&masked_head, &changed, &[])
        .map_err(|refusal| crate::common::format_words::refusal(refusal, "the template"))?;
    return Ok(masked.unmask(&written, &fill) + &body);
}

/// An existing page titled `title` started from a template, as Notion does when one is picked on an empty page: the
/// template's body, and its presets where the page has no value yet. The page's own frontmatter stays as written.
pub fn start(page: &str, template: &str, day: NaiveDate, title: &str) -> Result<String, String> {
    let made = instantiate(template, day)?;
    let (presets, body) = frontmatter::parse(&made);
    let own = frontmatter::read(page)
        .map_err(|refusal| crate::common::format_words::refusal(refusal, title))?;
    // The template's title is its own, never a preset: the page keeps its title, empty or not
    let set: Map<String, Value> = presets
        .into_iter()
        .filter(|(key, _)| key != kioku_format::title::TITLE_KEY)
        .filter(|(key, _)| {
            return own
                .get(key)
                .is_none_or(|v| v.is_null() || v.as_str() == Some(""));
        })
        .collect();
    let head = match frontmatter::split(page) {
        Some(split) if split.close.ends_with('\n') || body.is_empty() => {
            format!("{}{}{}", split.open, split.yaml, split.close)
        }
        Some(split) => format!("{}{}{}\n", split.open, split.yaml, split.close),
        None => String::new(),
    };
    return frontmatter::set(&(head + body), &set, &[])
        .map_err(|refusal| crate::common::format_words::refusal(refusal, title));
}

#[cfg(test)]
mod tests {
    use super::*;
    use kioku_format::frontmatter;

    fn day(text: &str) -> NaiveDate {
        return NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    #[test]
    fn fills_in_the_day_and_keeps_other_variables_as_written() {
        let text = render(
            "# {{ date:iso }} {{date}} {{week}} {{title}} {{nope}} {{a b}}",
            day("2026-11-27"),
        );
        assert_eq!(
            text,
            "# 2026-11-27 {{date}} {{week}} {{title}} {{nope}} {{a b}}"
        );
        // A template's @Today is a mention of the page's own day
        assert_eq!(
            render("Started @{{date:iso}}.", day("2027-01-01")),
            "Started @2027-01-01."
        );
    }

    #[test]
    fn a_page_keeps_the_templates_frontmatter_and_fills_it_in() {
        let template = "---\n# preset\nArchived: false\nDate: {{date:iso}}\n---\n## Plan\n\nStarted @{{date:iso}}.\n\n```kioku-view\ndatabase: Tracking\nfilter:\n  - property: Day\n    contains: $this\n```\n";
        let page = instantiate(template, day("2026-11-28")).unwrap();
        assert_eq!(
            page,
            "---\n# preset\nArchived: false\nDate: 2026-11-28\n---\n## Plan\n\nStarted @2026-11-28.\n\n```kioku-view\ndatabase: Tracking\nfilter:\n  - property: Day\n    contains: $this\n```\n"
        );
    }

    #[test]
    fn an_unknown_variable_in_frontmatter_is_written_as_text_in_its_place() {
        let page = instantiate(
            "---\nTopic: {{topic}}\nTags: [a, \"{{topic}}\"]\n---\nBody\n",
            day("2026-11-28"),
        )
        .unwrap();
        let (properties, body) = frontmatter::parse(&page);
        assert_eq!(properties["Topic"], serde_json::json!("{{topic}}"));
        assert_eq!(properties["Tags"], serde_json::json!(["a", "{{topic}}"]));
        assert_eq!(body, "Body\n");

        let refused = instantiate("---\nTopic: [open\n---\n", day("2026-11-28")).unwrap_err();
        assert!(refused.contains("frontmatter can't be read"), "{refused}");
    }

    #[test]
    fn starting_a_page_sets_only_the_presets_it_has_no_value_for() {
        let template =
            "---\nStatus: To read\nTags: [Fiction]\nAdded: {{date:iso}}\n---\n## Notes\n";
        let page = "---\nStatus: Reading\nTags: \"\"\n---\n";
        let started = start(page, template, day("2026-11-28"), "Dune").unwrap();
        assert_eq!(
            started,
            "---\nStatus: Reading\nTags: [Fiction]\nAdded: 2026-11-28\n---\n## Notes\n"
        );
        let without = start("", "Plain body\n", day("2026-11-28"), "Dune").unwrap();
        assert_eq!(without, "Plain body\n");
    }
}
