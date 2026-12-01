//! How a repeating database names its pages, read from its rows' titles and dates: weeks "23.11 - 29.11" become
//! the repeat's `title: "{{start:DD.MM}} - {{end:DD.MM}}"`, so the pages Kioku makes are named like the person's own.
//!
//! A title is read as runs of digits, letters and other characters. A run of digits or letters that one of the
//! row's dates formats to, such as `29` for the end's `DD`, is that date's token, and every other run is kept as
//! written, such as "KW" or " - ". Rows have one shape when their runs line up with the same text and tokens that
//! can be the same. Marks after the last letter or digit, such as the " <<" of a week still open, "30.11 - 06.12 <<",
//! aren't part of the shape. Naming habits change, so the shape more than half of the latest ten rows share is the
//! one used.

use super::{Period, Rules};
use chrono::NaiveDate;

/// How many of the latest rows are read, more than half of which must share the shape
const LATEST: usize = 10;

/// A row's title with the first and last day of its date
pub struct Row {
    pub title: String,
    pub start: NaiveDate,
    pub end: NaiveDate,
}

/// The `title:` for a repeat by `every` that names its pages like most of the latest rows, `None` when they share
/// no shape or the shape is the one Kioku names such pages by anyway, such as `2026-11-30` for a day
pub fn pattern(rows: &[Row], every: Period, rules: &dyn Rules) -> Option<String> {
    let mut latest: Vec<&Row> = rows.iter().collect();
    latest.sort_by(|a, b| b.start.cmp(&a.start));
    latest.truncate(LATEST);
    let shapes: Vec<Option<Vec<Part>>> =
        latest.iter().map(|row| shape(row, every, rules)).collect();
    let needed = latest.len() / 2 + 1;
    for seed in shapes.iter().flatten() {
        let mut merged = seed.clone();
        let mut count = 0;
        for other in shapes.iter().flatten() {
            if let Some(both) = intersect(&merged, other) {
                merged = both;
                count += 1;
            }
        }
        if count < needed {
            continue;
        }
        let pattern = written(&merged, every);
        let latest_row = latest.first()?;
        let title =
            |template| rules.period_title(template, every, latest_row.start, latest_row.end);
        let is_default = title(None) == title(Some(&pattern));
        return (!is_default).then_some(pattern);
    }
    return None;
}

/// A run of a title: text kept as written, or a token one of the row's dates formats to, with each way it can
fn shape(row: &Row, every: Period, rules: &dyn Rules) -> Option<Vec<Part>> {
    let mut parts = Vec::new();
    let title = row.title.trim_end_matches(|c: char| !c.is_alphanumeric());
    let chars: Vec<char> = title.chars().collect();
    let mut at = 0;
    while at < chars.len() {
        let kind = run_kind(chars[at]);
        let mut end = at + 1;
        while end < chars.len() && run_kind(chars[end]) == kind {
            end += 1;
        }
        let text: String = chars[at..end].iter().collect();
        let tokens = match kind {
            RunKind::Other => Vec::new(),
            _ => tokens_for(&text, row, every, rules),
        };
        match (kind, tokens.is_empty()) {
            // A number no date gives can't be named again
            (RunKind::Digit, true) => return None,
            (_, true) => parts.push(Part::Text(text)),
            (_, false) => parts.push(Part::Token(tokens)),
        }
        at = end;
    }
    return Some(parts);
}

fn tokens_for(text: &str, row: &Row, every: Period, rules: &dyn Rules) -> Vec<(End, &'static str)> {
    let ends: &[End] = match every {
        Period::Day => &[End::Date],
        _ => &[End::Start, End::End],
    };
    let mut out = Vec::new();
    for end in ends {
        let day = match end {
            End::End => row.end,
            _ => row.start,
        };
        for token in TOKENS {
            let template = format!("{{{{date:{token}}}}}");
            let formatted = rules.period_title(Some(&template), Period::Day, day, day);
            if formatted == text {
                out.push((*end, token));
            }
        }
    }
    return out;
}

/// Tokens a title's runs are read as, in the order they are preferred when several fit every row
const TOKENS: [&str; 13] = [
    "DD", "MM", "YYYY", "D", "M", "YY", "WW", "W", "Q", "MMMM", "MMM", "dddd", "ddd",
];

fn intersect(a: &[Part], b: &[Part]) -> Option<Vec<Part>> {
    if a.len() != b.len() {
        return None;
    }
    return a
        .iter()
        .zip(b)
        .map(|pair| match pair {
            (Part::Text(x), Part::Text(y)) if x == y => Some(Part::Text(x.clone())),
            (Part::Token(x), Part::Token(y)) => {
                let both: Vec<(End, &'static str)> =
                    x.iter().filter(|t| y.contains(t)).copied().collect();
                (!both.is_empty()).then_some(Part::Token(both))
            }
            _ => None,
        })
        .collect();
}

/// The shape as a title with variables, a date's tokens and the text between them without letters in one, such
/// as `{{start:DD.MM}}`
fn written(parts: &[Part], every: Period) -> String {
    let mut out = String::new();
    let mut open: Option<(End, String)> = None;
    let mut pending = String::new();
    let close = |out: &mut String, open: &mut Option<(End, String)>| {
        if let Some((end, format)) = open.take() {
            out.push_str(&format!("{{{{{}:{format}}}}}", end.name(every)));
        }
    };
    for part in parts {
        match part {
            Part::Token(tokens) => {
                // A token that fits the date being written stays with it, as "11" in "23.11" for the end's month
                // when the week ends in the month it starts
                let current = open.as_ref().map(|(end, _)| *end);
                let (end, token) = tokens
                    .iter()
                    .find(|(end, _)| Some(*end) == current)
                    .copied()
                    .unwrap_or(tokens[0]);
                match &mut open {
                    Some((current, format)) if *current == end => {
                        format.push_str(&pending);
                        format.push_str(token);
                    }
                    _ => {
                        close(&mut out, &mut open);
                        out.push_str(&pending);
                        open = Some((end, token.to_string()));
                    }
                }
                pending.clear();
            }
            Part::Text(text) if !text.chars().any(char::is_alphabetic) && open.is_some() => {
                pending.push_str(text);
            }
            Part::Text(text) => {
                close(&mut out, &mut open);
                out.push_str(&pending);
                pending.clear();
                out.push_str(text);
            }
        }
    }
    close(&mut out, &mut open);
    out.push_str(&pending);
    return out;
}

#[derive(Debug, Clone, PartialEq)]
enum Part {
    Text(String),
    Token(Vec<(End, &'static str)>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum End {
    Date,
    Start,
    End,
}

impl End {
    fn name(self, every: Period) -> &'static str {
        return match (self, every) {
            (End::Date, _) | (_, Period::Day) => "date",
            (End::Start, _) => "start",
            (End::End, _) => "end",
        };
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RunKind {
    Digit,
    Letter,
    Other,
}

fn run_kind(c: char) -> RunKind {
    return if c.is_ascii_digit() {
        RunKind::Digit
    } else if c.is_alphabetic() {
        RunKind::Letter
    } else {
        RunKind::Other
    };
}

#[cfg(test)]
mod tests {
    use super::super::tests::Stand;
    use super::*;

    fn row(title: &str, start: &str, end: &str) -> Row {
        let day = |text: &str| NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
        return Row {
            title: title.to_string(),
            start: day(start),
            end: day(end),
        };
    }

    #[test]
    fn reads_the_shape_most_of_the_latest_rows_share() {
        // The latest weeks are still marked as open, and an old one was named another way
        let weeks = [
            row("30.11 - 06.12 <<", "2026-11-30", "2026-12-06"),
            row("23.11 - 29.11 <<", "2026-11-23", "2026-11-29"),
            row("16.11 - 22.11", "2026-11-16", "2026-11-22"),
            row("09.11 - 15.11", "2026-11-09", "2026-11-15"),
            row("01.12 - 07.12", "2025-12-01", "2025-12-07"),
            row("Kickoff", "2022-01-03", "2022-01-09"),
        ];
        assert_eq!(
            pattern(&weeks, Period::Week, &Stand).as_deref(),
            Some("{{start:DD.MM}} - {{end:DD.MM}}")
        );
        let months = [
            row("December 2026 <<", "2026-12-01", "2026-12-31"),
            row("November 2026", "2026-11-01", "2026-11-30"),
            row("October 2026", "2026-10-01", "2026-10-31"),
        ];
        assert_eq!(
            pattern(&months, Period::Month, &Stand).as_deref(),
            Some("{{start:MMMM YYYY}}")
        );
        let kw = [
            row("KW 48, 2026", "2026-11-23", "2026-11-29"),
            row("KW 47, 2026", "2026-11-16", "2026-11-22"),
        ];
        assert_eq!(
            pattern(&kw, Period::Week, &Stand).as_deref(),
            Some("KW {{start:WW, YYYY}}")
        );
    }

    #[test]
    fn leaves_titles_without_one_shape_or_with_kiokus_own_names() {
        let mixed = [
            row("Sprint review", "2026-11-23", "2026-11-29"),
            row("23.11 - 29.11", "2026-11-16", "2026-11-22"),
            row("A good week", "2026-11-09", "2026-11-15"),
        ];
        assert_eq!(pattern(&mixed, Period::Week, &Stand), None);
        let days = [
            row("2026-11-30", "2026-11-30", "2026-11-30"),
            row("2026-11-29", "2026-11-29", "2026-11-29"),
        ];
        assert_eq!(pattern(&days, Period::Day, &Stand), None);
    }
}
