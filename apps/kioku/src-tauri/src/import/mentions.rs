//! Notion's date mentions. The export writes one as `@` and the date as Notion shows it: `@December 2, 2026`,
//! `@December 2, 2026 9:30 AM`, `@December 1, 2026 → December 5, 2026`, and near the day of the export
//! `@Today`, `@Yesterday`, `@Tomorrow`, `@Last Monday` or `@Next Friday`. They become Kioku's mentions,
//! `@2026-12-02`, `@2026-12-02T09:30` and `@2026-12-01/2026-12-05`. Relative ones need the day of the export,
//! which only a zip's entries record; without it they stay as written.
//!
//! Daily pages in Notion are often titled with a mention, such as `@December 30, 2023`. Such a page is named by
//! its day, `2023-12-30`, which Kioku shows as the date, like the pages its daily templates make.

use super::values::parse_date;
use chrono::{Datelike, Days, NaiveDate, Weekday};

/// The longest text after `@` that is read as a date, enough for a range with times and a zone
const MAX_LENGTH: usize = 80;

/// Turns the date mentions in text into Kioku's. `today` is the day of the export, for relative ones.
pub fn rewrite_mentions(text: &str, today: Option<NaiveDate>) -> String {
    if !text.contains('@') {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while let Some(at) = text[i..].find('@').map(|at| i + at) {
        out.push_str(&text[i..at]);
        // Like Kioku's mentions, `@` starts a word, so an email stays as written
        let is_word_start = text[..at]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_alphanumeric() && !matches!(c, '@' | '.' | '/' | '-'));
        match mention_at(&text[at + 1..], today).filter(|_| is_word_start) {
            Some((mention, used)) => {
                out.push('@');
                out.push_str(&mention);
                i = at + 1 + used;
            }
            None => {
                out.push('@');
                i = at + 1;
            }
        }
    }
    out.push_str(&text[i..]);
    return out;
}

/// The day a title names when it is only a mention of one, such as `@December 30, 2023`, as `2023-12-30`
pub fn title_day(title: &str, today: Option<NaiveDate>) -> Option<String> {
    let rest = title.trim().strip_prefix('@')?;
    let (mention, used) = mention_at(rest, today)?;
    let is_day = mention.len() == "2023-12-30".len();
    return (used == rest.len() && is_day).then_some(mention);
}

/// The mention at the start of `text`, the text after an `@`, as Kioku writes it, and how many bytes it took
fn mention_at(text: &str, today: Option<NaiveDate>) -> Option<(String, usize)> {
    let (relative, skip) = match today.and_then(|day| relative_day(text, day)) {
        Some((day, length)) => (Some(day.format("%B %-d, %Y").to_string()), length),
        None => (None, 0),
    };
    let rest = &text[skip..];
    // The longest stretch that reads as a date and ends where a word does
    let ends = rest
        .char_indices()
        .map(|(i, _)| i)
        .chain([rest.len()])
        .filter(|&end| end <= MAX_LENGTH)
        .filter(|&end| !rest[end..].starts_with(|c: char| c.is_alphanumeric()))
        .filter(|&end| !rest[..end].ends_with(char::is_whitespace));
    let found = ends.collect::<Vec<_>>().into_iter().rev().find_map(|end| {
        let candidate = match &relative {
            Some(day) => format!("{day}{}", &rest[..end]),
            None => rest[..end].to_string(),
        };
        return parse_date(&candidate).map(|date| (date, skip + end));
    })?;
    let (date, used) = found;
    let written = match date.to_json() {
        serde_json::Value::Object(range) => format!(
            "{}/{}",
            range["start"].as_str().unwrap_or(""),
            range["end"].as_str().unwrap_or("")
        ),
        value => value.as_str().unwrap_or("").to_string(),
    };
    return Some((written, used));
}

/// The day Notion's relative words at the start of `text` mean, and their length: Today, Yesterday and
/// Tomorrow, and Last or Next and a weekday for two to seven days before or after
fn relative_day(text: &str, today: NaiveDate) -> Option<(NaiveDate, usize)> {
    let word_end = |word: &str| -> bool {
        return text.starts_with(word)
            && !text[word.len()..].starts_with(|c: char| c.is_alphanumeric());
    };
    for (word, offset) in [("Today", 0i64), ("Yesterday", -1), ("Tomorrow", 1)] {
        if word_end(word) {
            return Some((
                today.checked_add_signed(chrono::Duration::days(offset))?,
                word.len(),
            ));
        }
    }
    for (prefix, is_next) in [("Last ", false), ("Next ", true)] {
        let Some(rest) = text.strip_prefix(prefix) else {
            continue;
        };
        let name = rest
            .split(|c: char| !c.is_alphabetic())
            .next()
            .unwrap_or("");
        let Ok(weekday) = name.parse::<Weekday>() else {
            continue;
        };
        if name.len() < 6 || !word_end(&format!("{prefix}{name}")) {
            continue;
        }
        let day = (2..=7u64).find_map(|n| {
            let day = if is_next {
                today.checked_add_days(Days::new(n))
            } else {
                today.checked_sub_days(Days::new(n))
            }?;
            return (day.weekday() == weekday).then_some(day);
        })?;
        return Some((day, prefix.len() + name.len()));
    }
    return None;
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The real export's day: a Monday, its `@Today` page dated 31 August 2026
    fn export_day() -> Option<NaiveDate> {
        return NaiveDate::from_ymd_opt(2026, 8, 31);
    }

    #[test]
    fn turns_notion_dates_in_text_into_mentions() {
        let text = "Met on @May 5, 2025 at the café, call @December 2, 2026 9:30 AM, away @June 1, 2023 → June 30, 2023.";
        assert_eq!(
            rewrite_mentions(text, None),
            "Met on @2025-05-05 at the café, call @2026-12-02T09:30, away @2023-06-01/2023-06-30."
        );
        assert_eq!(
            rewrite_mentions("Standup @June 1, 2023 9:00 AM → 10:30 AM (GMT+2)", None),
            "Standup @2023-06-01T09:00/2023-06-01T10:30"
        );
    }

    #[test]
    fn reads_relative_mentions_only_with_the_export_day() {
        let text = "@Today, @Yesterday 9:30 AM, @Tomorrow and @Last Monday or @Next Friday";
        assert_eq!(
            rewrite_mentions(text, export_day()),
            "@2026-08-31, @2026-08-30T09:30, @2026-09-01 and @2026-08-24 or @2026-09-04"
        );
        assert_eq!(rewrite_mentions(text, None), text);
    }

    #[test]
    fn leaves_emails_handles_and_other_text_alone() {
        let text = "me@May 5, 2025 · @benno · @May 2025 · @Todays · @Last Mon · @2026";
        assert_eq!(rewrite_mentions(text, export_day()), text);
    }

    #[test]
    fn names_a_page_titled_with_a_day_by_that_day() {
        assert_eq!(
            title_day("@December 30, 2023", None).as_deref(),
            Some("2023-12-30")
        );
        assert_eq!(
            title_day("@Last Saturday", export_day()).as_deref(),
            Some("2026-08-29")
        );
        assert_eq!(title_day("@Today", None), None);
        assert_eq!(title_day("Review @December 30, 2023", None), None);
        assert_eq!(title_day("@December 2, 2026 9:30 AM", None), None);
    }
}
