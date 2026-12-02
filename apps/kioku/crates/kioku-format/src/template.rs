//! A template's variables, by the spec's section 7.7 "Templates and repeats": `{{name}}` or `{{name:format}}`, and
//! its frontmatter read with them in it. A variable needs no quotes in frontmatter, where `Date: {{date:iso}}` would
//! read as a mapping, so a reader masks each variable by a plain word first ([`Masked`]) and puts it back after. What
//! a variable fills in to is the app's.
//!
//! ```
//! use kioku_format::{frontmatter, template};
//!
//! let template = "---\nDate: {{date:iso}}\nTerm: {{date}} review\n---\n";
//! let renamed = template::with_variables_masked(template, |text| frontmatter::rename_key(text, "Term", "Span"));
//! assert_eq!(renamed.unwrap(), "---\nDate: {{date:iso}}\nSpan: {{date}} review\n---\n");
//! ```

use crate::frontmatter::{self, Refusal};
use serde_json::Value;

/// A variable's name without its braces and the spaces around it, such as `date:DD.MM` for `{{ date:DD.MM }}`
#[must_use]
pub fn variable_name(variable: &str) -> &str {
    variable
        .strip_prefix("{{")
        .and_then(|v| v.strip_suffix("}}"))
        .unwrap_or(variable)
        .trim()
}

/// The next variable in `text`, as the text before it, the variable with its braces and the text after it. A
/// variable's name is letters, digits and `_`, then optionally `:` and a format of any characters but braces and
/// line breaks, with spaces allowed around it.
///
/// ```
/// use kioku_format::template::next_variable;
///
/// assert_eq!(next_variable("Week {{ week }}!"), Some(("Week ", "{{ week }}", "!")));
/// assert_eq!(next_variable("{{a b}}"), None);
/// ```
#[must_use]
pub fn next_variable(text: &str) -> Option<(&str, &str, &str)> {
    let mut from = 0;
    while let Some(open) = text[from..].find("{{").map(|i| from + i) {
        let inner = &text[open + 2..];
        if let Some(close) = inner.find("}}") {
            let name = inner[..close].trim();
            let (head, format) = name.split_once(':').unwrap_or((name, "x"));
            let is_name = !head.is_empty()
                && head.chars().all(|c| c.is_alphanumeric() || c == '_')
                && !format.trim().is_empty()
                && !format.contains(['{', '\n']);
            if is_name {
                let end = open + 2 + close + 2;
                return Some((&text[..open], &text[open..end], &text[end..]));
            }
        }
        from = open + 2;
    }
    None
}

/// YAML with each variable replaced by a word of its own, which reads as plain text wherever it stands
#[derive(Debug, Clone)]
pub struct Masked {
    /// The YAML with its variables masked
    pub text: String,
    /// The variables as written, by their index in the mask
    variables: Vec<String>,
}

impl Masked {
    /// `yaml` with its variables masked
    #[must_use]
    pub fn new(yaml: &str) -> Masked {
        let mut text = String::with_capacity(yaml.len());
        let mut variables = Vec::new();
        let mut rest = yaml;
        while let Some((before, variable, after)) = next_variable(rest) {
            text.push_str(before);
            text.push_str(&mask(variables.len()));
            variables.push(variable.to_string());
            rest = after;
        }
        text.push_str(rest);
        Masked { text, variables }
    }

    /// Whether the YAML held no variable
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.variables.is_empty()
    }

    /// `text` with each mask replaced by what `put` makes of its variable as written
    #[must_use]
    pub fn unmask(&self, text: &str, put: &dyn Fn(&str) -> String) -> String {
        let mut out = text.to_string();
        for (index, variable) in self.variables.iter().enumerate() {
            out = out.replace(&mask(index), &put(variable));
        }
        out
    }

    /// A value read from the masked YAML, with each mask in its text and keys replaced as [`Masked::unmask`] does
    #[must_use]
    pub fn fill(&self, value: &Value, put: &dyn Fn(&str) -> String) -> Value {
        match value {
            Value::String(text) => Value::String(self.unmask(text, put)),
            Value::Array(items) => Value::Array(items.iter().map(|v| self.fill(v, put)).collect()),
            Value::Object(entries) => Value::Object(
                entries
                    .iter()
                    .map(|(k, v)| (self.unmask(k, put), self.fill(v, put)))
                    .collect(),
            ),
            other => other.clone(),
        }
    }

    /// The variables, as written, whose masks `text` holds
    #[must_use]
    pub fn variables_in(&self, text: &str) -> Vec<&str> {
        self.variables
            .iter()
            .enumerate()
            .filter(|(index, _)| text.contains(&mask(*index)))
            .map(|(_, variable)| variable.as_str())
            .collect()
    }
}

fn mask(index: usize) -> String {
    format!("KIOKUVAR{index}X")
}

/// `change` made to a page's text with the variables in its frontmatter masked, so a template's YAML reads, and put
/// back as written after, such as renaming a property in a template
///
/// # Errors
///
/// What `change` refuses.
pub fn with_variables_masked(
    text: &str,
    change: impl Fn(&str) -> Result<String, Refusal>,
) -> Result<String, Refusal> {
    let Some(split) = frontmatter::split(text) else {
        return change(text);
    };
    let masked = Masked::new(split.yaml);
    if masked.is_empty() {
        return change(text);
    }
    let changed = change(&format!(
        "{}{}{}{}",
        split.open, masked.text, split.close, split.body
    ))?;
    Ok(masked.unmask(&changed, &|variable| variable.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn a_mask_reads_as_plain_text_and_fills_back_in() {
        let masked = Masked::new("Date: {{date:iso}}\nTags: [{{year}}, x]\n");
        assert!(!masked.text.contains("{{"));
        let filled = masked.unmask(&masked.text, &|variable| {
            variable_name(variable).to_uppercase()
        });
        assert_eq!(filled, "Date: DATE:ISO\nTags: [YEAR, x]\n");
        assert_eq!(
            masked.variables_in(&masked.text),
            ["{{date:iso}}", "{{year}}"]
        );
    }
}
