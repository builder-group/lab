//! A template's text made into a page's: its variables filled in for a day and a title, its frontmatter as the
//! page's preset properties and its body as the page's body.
//!
//! Variables are `{{date}}` (27 November 2026), `{{date:iso}}` (2026-11-27), `{{weekday}}`, `{{week}}` (2026-W48),
//! `{{month}}` (2026-11), `{{quarter}}` (2026-Q4), `{{year}}` and `{{title}}`; unknown ones stay as written. A
//! template's @Today is the date mention `@{{date:iso}}`, so it becomes the day the page is made for.
//!
//! A variable in frontmatter can make the YAML unreadable as written, `Date: {{date:iso}}` reads as a mapping, or
//! once filled in, a title `Plan: Q4` after `Topic: `. So frontmatter is read with each variable masked by a plain
//! word, and its values are filled in after reading. Renames of a property in a template read it the same way.

use crate::modules::pages::frontmatter::{self, Refusal};
use crate::modules::templates::periods;
use chrono::{Datelike, NaiveDate};
use serde_json::{Map, Value};

const UNREADABLE: &str =
    "The template's frontmatter can't be read. Fix the YAML at the top of it first.";

/// `text` with the variables it knows filled in for `day` and `title`
pub fn render(text: &str, day: NaiveDate, title: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, variable, after)) = next_variable(rest) {
        out.push_str(before);
        match value(
            variable.trim_matches(|c| c == '{' || c == '}').trim(),
            day,
            title,
        ) {
            Some(value) => out.push_str(&value),
            None => out.push_str(variable),
        }
        rest = after;
    }
    out.push_str(rest);
    return out;
}

/// A new page's text from a template's: variables filled in, the frontmatter's properties as presets and the body
/// as the page's body. Comments and the form of the template's frontmatter stay where its values read the same once
/// filled in. A frontmatter that can't be read is an error rather than a page without its properties.
pub fn instantiate(template: &str, day: NaiveDate, title: &str) -> Result<String, String> {
    let Some(split) = frontmatter::split(template) else {
        return Ok(render(template, day, title));
    };
    let fill = |original: &str| render(original, day, title);
    let head = format!("{}{}{}", split.open, split.yaml, split.close);
    let body = render(split.body, day, title);
    let masked = Masked::new(split.yaml);
    let masked_head = format!("{}{}{}", split.open, masked.text, split.close);
    let presets = frontmatter::read(&masked_head).map_err(|_| UNREADABLE.to_string())?;
    let filled: Map<String, Value> = presets
        .iter()
        .map(|(key, value)| (key.clone(), masked.fill(value, &fill)))
        .collect();
    let rendered = fill(&head);
    if frontmatter::read(&rendered).is_ok_and(|read| reads_as(&read, &filled)) {
        return Ok(rendered + &body);
    }
    // Such as `Topic: {{title}}` with the title `Plan: Q4`: the filled values are written in their place
    let changed: Map<String, Value> = filled
        .into_iter()
        .filter(|(key, value)| presets.get(key) != Some(value))
        .collect();
    let written = frontmatter::set(&masked_head, &changed, &[])
        .map_err(|refusal| refusal.message("the template"))?;
    return Ok(masked.unmask(&written, &fill) + &body);
}

/// An existing page started from a template, as Notion does when one is picked on an empty page: the template's
/// body, and its presets where the page has no value yet. The page's own frontmatter stays as written.
pub fn start(page: &str, template: &str, day: NaiveDate, title: &str) -> Result<String, String> {
    let made = instantiate(template, day, title)?;
    let (presets, body) = frontmatter::parse(&made);
    let own = frontmatter::read(page).map_err(|refusal| refusal.message(title))?;
    let set: Map<String, Value> = presets
        .into_iter()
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
    return frontmatter::set(&(head + body), &set, &[]).map_err(|refusal| refusal.message(title));
}

/// `change` made to a page's text with the variables in its frontmatter masked, so a template's YAML reads, and
/// put back as written after, such as renaming a property in a template
pub fn with_variables_masked(
    text: &str,
    change: impl Fn(&str) -> Result<String, Refusal>,
) -> Result<String, Refusal> {
    let Some(split) = frontmatter::split(text) else {
        return change(text);
    };
    let masked = Masked::new(split.yaml);
    if masked.originals.is_empty() {
        return change(text);
    }
    let changed = change(&format!(
        "{}{}{}{}",
        split.open, masked.text, split.close, split.body
    ))?;
    return Ok(masked.unmask(&changed, &|original| original.to_string()));
}

// MARK: - Variables

fn value(name: &str, day: NaiveDate, title: &str) -> Option<String> {
    return Some(match name {
        "date" => day.format("%-d %B %Y").to_string(),
        "date:iso" => periods::iso(day),
        "weekday" => day.format("%A").to_string(),
        "week" => periods::iso_week(day),
        "month" => day.format("%Y-%m").to_string(),
        "quarter" => format!("{}-Q{}", day.year(), (day.month() - 1) / 3 + 1),
        "year" => day.year().to_string(),
        "title" => title.to_string(),
        _ => return None,
    });
}

/// The next variable in `text`, as the text before it, the variable with its braces and the text after it. A
/// variable's name is letters, digits, `_` and `:`, with spaces allowed around it.
fn next_variable(text: &str) -> Option<(&str, &str, &str)> {
    let mut from = 0;
    while let Some(open) = text[from..].find("{{").map(|i| from + i) {
        let inner = &text[open + 2..];
        if let Some(close) = inner.find("}}") {
            let name = inner[..close].trim();
            let is_name = !name.is_empty()
                && name
                    .chars()
                    .all(|c| c.is_alphanumeric() || c == '_' || c == ':');
            if is_name {
                let end = open + 2 + close + 2;
                return Some((&text[..open], &text[open..end], &text[end..]));
            }
        }
        from = open + 2;
    }
    return None;
}

/// YAML with each variable replaced by a word of its own, which reads as plain text wherever it stands
struct Masked {
    text: String,
    /// The variables as written, by their index in the mask
    originals: Vec<String>,
}

impl Masked {
    fn new(yaml: &str) -> Masked {
        let mut text = String::with_capacity(yaml.len());
        let mut originals = Vec::new();
        let mut rest = yaml;
        while let Some((before, variable, after)) = next_variable(rest) {
            text.push_str(before);
            text.push_str(&token(originals.len()));
            originals.push(variable.to_string());
            rest = after;
        }
        text.push_str(rest);
        return Masked { text, originals };
    }

    /// `text` with each mask replaced by its variable made by `put`
    fn unmask(&self, text: &str, put: &dyn Fn(&str) -> String) -> String {
        let mut out = text.to_string();
        for (index, original) in self.originals.iter().enumerate() {
            out = out.replace(&token(index), &put(original));
        }
        return out;
    }

    /// A value read from the masked YAML, with its variables filled in
    fn fill(&self, value: &Value, fill: &dyn Fn(&str) -> String) -> Value {
        return match value {
            Value::String(text) => Value::String(self.unmask(text, fill)),
            Value::Array(items) => Value::Array(items.iter().map(|v| self.fill(v, fill)).collect()),
            Value::Object(entries) => Value::Object(
                entries
                    .iter()
                    .map(|(k, v)| (self.unmask(k, fill), self.fill(v, fill)))
                    .collect(),
            ),
            other => other.clone(),
        };
    }
}

fn token(index: usize) -> String {
    return format!("KIOKUVAR{index}X");
}

/// Whether frontmatter read after filling in reads as the values filled in after reading: the same, or a number or
/// `true`/`false` where a variable filled in its text, such as `Year: {{year}}`
fn reads_as(read: &Map<String, Value>, filled: &Map<String, Value>) -> bool {
    return read.len() == filled.len()
        && filled
            .iter()
            .all(|(key, value)| read.get(key).is_some_and(|r| same(r, value)));
}

fn same(read: &Value, filled: &Value) -> bool {
    return match (read, filled) {
        (a, b) if a == b => true,
        (Value::Number(n), Value::String(s)) => n.to_string() == *s,
        (Value::Bool(b), Value::String(s)) => b.to_string() == *s,
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        (Value::Object(a), Value::Object(b)) => reads_as(a, b),
        _ => false,
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::pages::frontmatter;

    fn day(text: &str) -> NaiveDate {
        return NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    #[test]
    fn fills_the_variables_it_knows_and_keeps_others() {
        let date = day("2026-11-27");
        let text = render(
            "# {{weekday}} {{ date:iso }} {{nope}} {{date}} {{week}} {{month}} {{quarter}} {{year}} {{title}} {{a b}}",
            date,
            "Plan",
        );
        assert_eq!(
            text,
            "# Friday 2026-11-27 {{nope}} 27 November 2026 2026-W48 2026-11 2026-Q4 2026 Plan {{a b}}"
        );
        // A template's @Today is a mention of the page's own day
        assert_eq!(
            render("Started @{{date:iso}}.", day("2027-01-01"), ""),
            "Started @2027-01-01."
        );
        assert_eq!(render("{{week}}", day("2027-01-01"), ""), "2026-W53");
    }

    #[test]
    fn a_page_keeps_the_templates_frontmatter_and_fills_it_in() {
        let template = "---\n# preset\nArchived: false\nDate: {{date:iso}}\nTopic: \"{{title}}\"\nYear: {{year}}\n---\n## {{date}}\n\n```kioku-view\ndatabase: Tracking\nfilter:\n  - property: Day\n    contains: this\n```\n";
        let page = instantiate(template, day("2026-11-28"), "Plan").unwrap();
        assert_eq!(
            page,
            "---\n# preset\nArchived: false\nDate: 2026-11-28\nTopic: \"Plan\"\nYear: 2026\n---\n## 28 November 2026\n\n```kioku-view\ndatabase: Tracking\nfilter:\n  - property: Day\n    contains: this\n```\n"
        );
        let (properties, _) = frontmatter::parse(&page);
        assert_eq!(properties["Year"], serde_json::json!(2026));
    }

    #[test]
    fn a_value_that_breaks_the_yaml_once_filled_in_is_written_in_its_place() {
        let date = day("2026-11-28");
        let page = instantiate(
            "---\nTopic: {{title}}\nTags: [a, \"{{title}}\"]\n---\nBody\n",
            date,
            "Plan: Q4 #1",
        )
        .unwrap();
        let (properties, body) = frontmatter::parse(&page);
        assert_eq!(properties["Topic"], serde_json::json!("Plan: Q4 #1"));
        assert_eq!(properties["Tags"], serde_json::json!(["a", "Plan: Q4 #1"]));
        assert_eq!(body, "Body\n");

        let quoted = instantiate("---\nTopic: \"{{title}}\"\n---\n", date, "Say \"hi\"").unwrap();
        assert_eq!(frontmatter::parse(&quoted).0["Topic"], "Say \"hi\"");

        let refused = instantiate("---\nTopic: [open\n---\n", date, "x").unwrap_err();
        assert!(refused.contains("frontmatter can't be read"), "{refused}");
    }

    #[test]
    fn starting_a_page_sets_only_the_presets_it_has_no_value_for() {
        let template = "---\nStatus: To read\nTags: [Fiction]\nAdded: {{date:iso}}\n---\n## Notes on {{title}}\n";
        let page = "---\nStatus: Reading\nTags: \"\"\n---\n";
        let started = start(page, template, day("2026-11-28"), "Dune").unwrap();
        assert_eq!(
            started,
            "---\nStatus: Reading\nTags: [Fiction]\nAdded: 2026-11-28\n---\n## Notes on Dune\n"
        );
        let without = start("", "Plain body\n", day("2026-11-28"), "Dune").unwrap();
        assert_eq!(without, "Plain body\n");
    }

    #[test]
    fn a_rename_reads_frontmatter_with_variables_and_keeps_them() {
        let template = "---\nDate: {{date:iso}}\nTerm: {{date}} review # kept\n---\n{{date}}\n";
        let renamed = with_variables_masked(template, |text| {
            frontmatter::rename_key(text, "Term", "Span")
        })
        .unwrap();
        assert_eq!(
            renamed,
            "---\nDate: {{date:iso}}\nSpan: {{date}} review # kept\n---\n{{date}}\n"
        );
        assert!(frontmatter::rename_key(template, "Term", "Span").is_err());
    }
}
