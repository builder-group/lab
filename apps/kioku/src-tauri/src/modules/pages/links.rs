//! Wikilinks: `[[Title]]`, `[[Folder/Title]]`, with an optional `#heading` or `|label`. Relations store
//! them in frontmatter and pages write them in text. Edits here change only the link text or the one
//! frontmatter property, so the rest of a file stays byte-identical.

use crate::modules::index::fold_text;
use serde_json::Value;

/// The page a link names: its text up to `#` or `|`, without `.md`
pub fn target(inner: &str) -> &str {
    let end = inner.find(['#', '|']).unwrap_or(inner.len());
    let target = inner[..end].trim();
    return strip_md(target);
}

fn strip_md(text: &str) -> &str {
    return match text.len().checked_sub(3) {
        Some(end) if text.is_char_boundary(end) && text[end..].eq_ignore_ascii_case(".md") => {
            &text[..end]
        }
        _ => text,
    };
}

/// The link target when a whole value is one wikilink, like a relation in frontmatter
pub fn parse_value(text: &str) -> Option<&str> {
    let inner = text.trim().strip_prefix("[[")?.strip_suffix("]]")?;
    if inner.contains("]]") || inner.contains("[[") {
        return None;
    }
    let target = target(inner);
    return if target.is_empty() {
        None
    } else {
        Some(target)
    };
}

/// Link targets in a property value: one link or a list of them
pub fn in_value(value: &Value) -> Vec<String> {
    return match value {
        Value::String(text) => parse_value(text).map(String::from).into_iter().collect(),
        Value::Array(items) => items
            .iter()
            .filter_map(|item| item.as_str().and_then(parse_value).map(String::from))
            .collect(),
        _ => vec![],
    };
}

/// Link targets written in page text
pub fn in_text(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("[[") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("]]") else {
            break;
        };
        let inner = &after[..end];
        if !inner.contains('\n') && !inner.contains("[[") {
            let target = target(inner);
            if !target.is_empty() {
                out.push(target.to_string());
            }
        }
        rest = &after[end + 2..];
    }
    return out;
}

/// The title part of a target, which is what the index matches links by
pub fn title(target: &str) -> &str {
    return target.rsplit('/').next().unwrap_or(target);
}

/// Folded title, the key links are stored under in the index
pub fn key(target: &str) -> String {
    return fold_text(title(target));
}

/// Whether a link target names the page at `path`: by title, and by folder too when it has one
pub fn names(target: &str, path: &str) -> bool {
    let page = strip_md(path);
    let (target_title, page_title) = (title(target), title(page));
    if fold_text(target_title) != fold_text(page_title) {
        return false;
    }
    if !target.contains('/') {
        return true;
    }
    let (target, page) = (fold_text(target), fold_text(page));
    return page == target || page.ends_with(&format!("/{target}"));
}

/// Rewrites every link whose target `rename` maps to a new one, keeping its `#heading` and `|label`.
/// `None` when nothing changed.
pub fn rewrite(text: &str, rename: impl Fn(&str) -> Option<String>) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    let mut changed = false;
    while let Some(start) = rest.find("[[") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("]]") else {
            break;
        };
        let inner = &after[..end];
        out.push_str(&rest[..start + 2]);
        let next = if inner.contains('\n') || inner.contains("[[") {
            None
        } else {
            rename(target(inner))
        };
        match next {
            Some(next) => {
                let suffix = inner.find(['#', '|']).map(|i| &inner[i..]).unwrap_or("");
                out.push_str(&next);
                out.push_str(suffix);
                changed = true;
            }
            None => out.push_str(inner),
        }
        out.push_str("]]");
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    return if changed { Some(out) } else { None };
}

/// Rewrites the values of `database:` lines that `rename` maps to a new database name, keeping each line's
/// indent, quotes and comment. With `in_views`, only top-level keys inside ` ```kioku-view ` blocks count,
/// else every `database:` key in the file, as in a `database.yaml`. `None` when nothing changed.
pub fn rewrite_database_keys(
    text: &str,
    in_views: bool,
    rename: &dyn Fn(&str) -> Option<String>,
) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut fence: Option<&str> = None;
    let mut changed = false;
    for line in text.split_inclusive('\n') {
        let content = line.trim_end_matches(['\n', '\r']);
        let ending = &line[content.len()..];
        let trimmed = content.trim_start();
        if in_views {
            match fence {
                None => {
                    if let Some(rest) = trimmed.strip_prefix("```") {
                        let ticks = trimmed.len() - trimmed.trim_start_matches('`').len();
                        let info = rest.trim_start_matches('`').trim();
                        if info == "kioku-view" {
                            fence = Some(&trimmed[..ticks]);
                        }
                    }
                    out.push_str(line);
                    continue;
                }
                Some(ticks) => {
                    let is_close =
                        trimmed.starts_with(ticks) && trimmed.trim_end().chars().all(|c| c == '`');
                    if is_close {
                        fence = None;
                        out.push_str(line);
                        continue;
                    }
                }
            }
        }
        let next = database_line(content, in_views, rename);
        match next {
            Some(next) => {
                out.push_str(&next);
                out.push_str(ending);
                changed = true;
            }
            None => out.push_str(line),
        }
    }
    return changed.then_some(out);
}

/// One `database: <name>` line with the name renamed, or `None`
fn database_line(
    line: &str,
    is_top_level: bool,
    rename: &dyn Fn(&str) -> Option<String>,
) -> Option<String> {
    let at = line.find("database:")?;
    let lead = &line[..at];
    let is_key = if is_top_level {
        lead.is_empty()
    } else {
        let lead = lead.trim_start();
        lead.is_empty() || lead.trim_end() == "-"
    };
    if !is_key {
        return None;
    }
    let after = &line[at + "database:".len()..];
    if !after.is_empty() && !after.starts_with([' ', '\t']) {
        return None;
    }
    let value_start = after.len() - after.trim_start().len();
    let value_part = &after[value_start..];
    // The value up to its closing quote, or up to a comment
    let (value, quote, rest) = match value_part.chars().next() {
        Some(q @ ('"' | '\'')) => {
            let close = value_part[1..].find(q)? + 1;
            (&value_part[1..close], Some(q), &value_part[close + 1..])
        }
        _ => {
            let end = value_part.find(" #").unwrap_or(value_part.len());
            let value = value_part[..end].trim_end();
            (value, None, &value_part[value.len()..])
        }
    };
    if value.is_empty() {
        return None;
    }
    let next = rename(value)?;
    let is_plain = !next.contains(": ")
        && !next.contains(" #")
        && !next.starts_with(|c: char| "-?:,[]{}#&*!|>'\"%@`".contains(c));
    let written = match quote {
        Some('\'') => format!("'{}'", next.replace('\'', "''")),
        Some(_) => format!("\"{}\"", next.replace('\\', "\\\\").replace('"', "\\\"")),
        None if is_plain => next,
        None => format!("\"{}\"", next.replace('\\', "\\\\").replace('"', "\\\"")),
    };
    return Some(format!(
        "{lead}database:{}{written}{rest}",
        &after[..value_start]
    ));
}

/// Sets a frontmatter property to links, as one quoted link or a list. Every other line is kept as
/// written; no links removes the property.
pub fn set_property(text: &str, property: &str, targets: &[String]) -> String {
    let quote = |s: &str| format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""));
    let key = if property.contains(':')
        || property.contains('#')
        || property.starts_with(['-', '[', '{', '"', '\''])
    {
        quote(property)
    } else {
        property.to_string()
    };
    let block = match targets {
        [] => String::new(),
        [one] => format!("{key}: {}\n", quote(&format!("[[{one}]]"))),
        many => {
            let items: String = many
                .iter()
                .map(|t| format!("  - {}\n", quote(&format!("[[{t}]]"))))
                .collect();
            format!("{key}:\n{items}")
        }
    };
    let newline_len = if text.starts_with("---\r\n") { 5 } else { 4 };
    let has_frontmatter = text.starts_with("---\n") || text.starts_with("---\r\n");
    let close = has_frontmatter
        .then(|| {
            text[newline_len..]
                .find("\n---")
                .map(|i| i + newline_len + 1)
        })
        .flatten();
    let Some(close) = close else {
        return if block.is_empty() {
            text.to_string()
        } else {
            format!("---\n{block}---\n{text}")
        };
    };
    let yaml = &text[newline_len..close];
    let mut lines: Vec<&str> = yaml.split_inclusive('\n').collect();
    let names = [
        format!("{property}:"),
        format!("\"{property}\":"),
        format!("'{property}':"),
    ];
    let start = lines.iter().position(|line| {
        return names.iter().any(|n| {
            line.starts_with(n.as_str())
                && line[n.len()..]
                    .chars()
                    .next()
                    .is_none_or(|c| c.is_whitespace())
        });
    });
    let replacement: Vec<&str> = block.split_inclusive('\n').collect();
    match start {
        Some(start) => {
            // The value continues on indented lines and on `- ` items written at the key's indent
            let mut end = start + 1;
            while end < lines.len()
                && (lines[end].starts_with(' ')
                    || lines[end].starts_with('\t')
                    || lines[end].starts_with("- "))
            {
                end += 1;
            }
            lines.splice(start..end, replacement);
        }
        // The frontmatter always ends with a newline before its closing `---`
        None => lines.extend(replacement),
    }
    return format!(
        "{}{}{}",
        &text[..newline_len],
        lines.concat(),
        &text[close..]
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_links_in_values_and_text() {
        assert_eq!(
            parse_value("[[Pillars/Health.md|Health]]"),
            Some("Pillars/Health")
        );
        assert_eq!(parse_value("see [[Health]]"), None);
        assert_eq!(
            in_text("Met [[Ada]] about [[Projects/Kioku#Plan]] and [[broken\n]]"),
            ["Ada", "Projects/Kioku"]
        );
        assert!(names("Health", "Pillars/Health.md"));
        assert!(names("Pillars/health", "PPV/Pillars/Health.md"));
        assert!(!names("Areas/Health", "Pillars/Health.md"));
    }

    #[test]
    fn rewrites_links_keeping_labels() {
        let text = "Pillar: \"[[Health]]\"\n\nSee [[Health#Sleep]] and [[Health|my health]], not [[Wealth]].\n";
        let next = rewrite(text, |t| (t == "Health").then(|| "Body".to_string())).unwrap();
        assert_eq!(
            next,
            "Pillar: \"[[Body]]\"\n\nSee [[Body#Sleep]] and [[Body|my health]], not [[Wealth]].\n"
        );
        assert_eq!(rewrite(text, |_| None), None);
    }

    #[test]
    fn rewrites_database_keys_keeping_quotes_and_comments() {
        let rename = |name: &str| (name == "Pillars").then(|| "Life/Areas".to_string());
        let yaml = "properties:\n  - name: Pillar\n    type: relation\n    database: Pillars # the areas\n  - name: Also\n    database: 'Pillars'\n  - database: Other\n";
        assert_eq!(
            rewrite_database_keys(yaml, false, &rename).unwrap(),
            "properties:\n  - name: Pillar\n    type: relation\n    database: Life/Areas # the areas\n  - name: Also\n    database: 'Life/Areas'\n  - database: Other\n"
        );
        let page = "database: Pillars\n\n```kioku-view\ndatabase: Pillars\nfilter:\n  - property: Pillar\n    database: Pillars\n```\n";
        assert_eq!(
            rewrite_database_keys(page, true, &rename).unwrap(),
            "database: Pillars\n\n```kioku-view\ndatabase: Life/Areas\nfilter:\n  - property: Pillar\n    database: Pillars\n```\n"
        );
        assert_eq!(rewrite_database_keys("no views\n", true, &rename), None);
    }

    #[test]
    fn sets_one_property_and_keeps_the_rest() {
        let text = "---\nStatus: Active # keep\nPillars:\n  - \"[[Health]]\"\nDate: 2026-11-27\n---\nBody\n";
        let both = set_property(text, "Pillars", &["Health".into(), "Career".into()]);
        assert_eq!(
            both,
            "---\nStatus: Active # keep\nPillars:\n  - \"[[Health]]\"\n  - \"[[Career]]\"\nDate: 2026-11-27\n---\nBody\n"
        );
        let none = set_property(&both, "Pillars", &[]);
        assert_eq!(
            none,
            "---\nStatus: Active # keep\nDate: 2026-11-27\n---\nBody\n"
        );
        assert_eq!(
            set_property(&none, "Pillar", &["Health".into()]),
            "---\nStatus: Active # keep\nDate: 2026-11-27\nPillar: \"[[Health]]\"\n---\nBody\n"
        );
        assert_eq!(
            set_property("Just text\n", "Pillar", &["Health".into()]),
            "---\nPillar: \"[[Health]]\"\n---\nJust text\n"
        );
    }
}
