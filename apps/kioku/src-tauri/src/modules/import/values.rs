//! Property values as Notion exports them on a row page (`Prop: value`), the types they suggest, and how
//! they are written as YAML. The export has no types, so each property's type is inferred from all of
//! its values.

use crate::modules::database::dates::DateValue;
use chrono::{Datelike, NaiveDate, NaiveDateTime, NaiveTime};
use std::collections::BTreeMap;

/// Notion's date formats, as set in its settings, without a time
const DATE_FORMATS: [&str; 5] = ["%B %d, %Y", "%b %d, %Y", "%Y/%m/%d", "%Y-%m-%d", "%d %B %Y"];
const TIME_FORMATS: [&str; 3] = ["%I:%M %p", "%H:%M", "%I %p"];

/// A select has at most this many options, each used twice on average
const MAX_OPTIONS: usize = 30;
const MAX_OPTION_CHARS: usize = 60;
/// Items of a multi-select are shorter than options, since text lists commas too
const MAX_ITEM_CHARS: usize = 40;
/// Up to this many options, one repeated value is enough to call them options
const SMALL_SET: usize = 10;

#[derive(Debug, Clone, PartialEq)]
pub enum Inferred {
    Checkbox,
    Number { format: NumberFormat },
    Date,
    Url,
    Email,
    Phone,
    Select(Vec<String>),
    MultiSelect(Vec<String>),
    Text,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum NumberFormat {
    Plain,
    Percent,
    Currency(&'static str),
}

impl Inferred {
    pub fn type_name(&self) -> &'static str {
        return match self {
            Inferred::Checkbox => "checkbox",
            Inferred::Number { .. } => "number",
            Inferred::Date => "date",
            Inferred::Url => "url",
            Inferred::Email => "email",
            Inferred::Phone => "phone",
            Inferred::Select(_) => "select",
            Inferred::MultiSelect(_) => "multi_select",
            Inferred::Text => "text",
        };
    }
}

// MARK: - Dates

/// A Notion date such as `June 17, 2023`, `June 17, 2023 9:30 AM (GMT+2)` or a range with `→`
pub fn parse_date(text: &str) -> Option<DateValue> {
    let text = text.trim();
    if let Some((start, end)) = text.split_once('→') {
        let start = parse_one_date(start)?;
        let end_text = strip_zone(end);
        // A range within one day writes the end as a time only
        let end = match parse_time(end_text) {
            Some(time) => DateValue {
                start: start.start.date().and_time(time),
                end: None,
                has_time: true,
            },
            None => parse_one_date(end_text)?,
        };
        return Some(DateValue {
            start: start.start,
            end: Some(end.start),
            has_time: start.has_time || end.has_time,
        });
    }
    return parse_one_date(text);
}

fn strip_zone(text: &str) -> &str {
    let text = text.trim();
    // `(GMT+2)`, `(UTC)`, `(CEST)`: Kioku stores local times
    if text.ends_with(')') {
        if let Some(open) = text.rfind(" (") {
            let zone = &text[open + 2..text.len() - 1];
            if !zone.is_empty() && zone.len() <= 12 && !zone.contains(' ') {
                return text[..open].trim();
            }
        }
    }
    return text;
}

fn parse_time(text: &str) -> Option<NaiveTime> {
    let text = text.trim();
    return TIME_FORMATS
        .iter()
        .find_map(|f| NaiveTime::parse_from_str(&text.to_uppercase(), f).ok());
}

/// A date in one of Notion's formats, with a four-digit year: chrono reads `June 2023` as day 20 of
/// the year 23 otherwise
fn parse_day(text: &str) -> Option<NaiveDate> {
    return DATE_FORMATS
        .iter()
        .filter_map(|f| NaiveDate::parse_from_str(text, f).ok())
        .find(|d| d.year() >= 1000);
}

fn parse_one_date(text: &str) -> Option<DateValue> {
    let text = strip_zone(text);
    if let Some(date) = parse_day(text) {
        return Some(DateValue::day(date));
    }
    // The time follows the date after a space; try each split from the right
    let mut split = text.len();
    while let Some(space) = text[..split].rfind(' ') {
        let (date_text, time_text) = (&text[..space], &text[space + 1..]);
        if let (Some(time), Some(date)) = (parse_time(time_text), parse_day(date_text)) {
            return Some(DateValue {
                start: NaiveDateTime::new(date, time),
                end: None,
                has_time: true,
            });
        }
        split = space;
    }
    return None;
}

// MARK: - Numbers and other scalars

/// A number such as `42`, `-3.5`, `1,234.50`, `12%` or `$9.99`, with the format it suggests. Only text
/// that the stored number writes back exactly counts: `01067`, `1.10` and a 20-digit id stay text, since
/// a number would drop their zeros or digits. Currencies may end in zeros, which their format shows again.
pub fn parse_number(text: &str) -> Option<(f64, NumberFormat)> {
    let text = text.trim();
    let (text, currency) = match text.chars().next()? {
        '$' => (&text[1..], Some("USD")),
        '€' => (&text['€'.len_utf8()..], Some("EUR")),
        '£' => (&text['£'.len_utf8()..], Some("GBP")),
        _ => (text, None),
    };
    let (text, is_percent) = match text.strip_suffix('%') {
        Some(rest) => (rest.trim_end(), true),
        None => (text, false),
    };
    let plain = if is_grouped(text) {
        text.replace(',', "")
    } else {
        text.to_string()
    };
    let is_numeric = !plain.is_empty()
        && plain
            .trim_start_matches('-')
            .chars()
            .all(|c| c.is_ascii_digit() || c == '.')
        && plain.matches('.').count() <= 1
        && plain
            .trim_start_matches('-')
            .starts_with(|c: char| c.is_ascii_digit());
    if !is_numeric {
        return None;
    }
    let digits = if currency.is_some() && plain.contains('.') {
        plain
            .trim_end_matches('0')
            .trim_end_matches('.')
            .to_string()
    } else {
        plain
    };
    if is_percent && canonical_decimal(&digits) != digits {
        return None;
    }
    // A percent is stored as a fraction, shifted in the text so `12.5%` is exactly 0.125
    let stored = if is_percent {
        shift_two_places(&digits)
    } else {
        digits
    };
    let value: f64 = stored.parse().ok()?;
    if yaml_number(value) != stored {
        return None;
    }
    return Some(match (is_percent, currency) {
        (true, _) => (value, NumberFormat::Percent),
        (false, Some(code)) => (value, NumberFormat::Currency(code)),
        _ => (value, NumberFormat::Plain),
    });
}

/// `12.5` as `0.125`: a decimal divided by 100, written without extra zeros
fn shift_two_places(text: &str) -> String {
    let (sign, digits) = match text.strip_prefix('-') {
        Some(rest) => ("-", rest),
        None => ("", text),
    };
    let (whole, fraction) = digits.split_once('.').unwrap_or((digits, ""));
    let whole = format!("{whole:0>3}");
    let split = whole.len() - 2;
    let shifted = format!("{}.{}{fraction}", &whole[..split], &whole[split..]);
    let canonical = canonical_decimal(&shifted);
    return if canonical == "0" {
        canonical
    } else {
        format!("{sign}{canonical}")
    };
}

/// A decimal without leading zeros in the whole part and trailing zeros in the fraction
fn canonical_decimal(text: &str) -> String {
    let (sign, digits) = match text.strip_prefix('-') {
        Some(rest) => ("-", rest),
        None => ("", text),
    };
    let (whole, fraction) = digits.split_once('.').unwrap_or((digits, ""));
    let whole = whole.trim_start_matches('0');
    let whole = if whole.is_empty() { "0" } else { whole };
    let fraction = fraction.trim_end_matches('0');
    let body = if fraction.is_empty() {
        whole.to_string()
    } else {
        format!("{whole}.{fraction}")
    };
    return if body == "0" {
        body
    } else {
        format!("{sign}{body}")
    };
}

/// `1,234` or `12,345,678.9`
fn is_grouped(text: &str) -> bool {
    let digits = text.trim_start_matches('-');
    let whole = digits.split('.').next().unwrap_or("");
    let groups: Vec<&str> = whole.split(',').collect();
    return groups.len() > 1
        && (1..=3).contains(&groups[0].len())
        && groups[1..].iter().all(|g| g.len() == 3)
        && whole.chars().all(|c| c.is_ascii_digit() || c == ',');
}

fn is_url(text: &str) -> bool {
    return (text.starts_with("http://") || text.starts_with("https://"))
        && !text.contains(char::is_whitespace);
}

pub fn is_notion_url(text: &str) -> bool {
    let rest = text
        .trim()
        .strip_prefix("https://")
        .or_else(|| text.trim().strip_prefix("http://"));
    return rest.is_some_and(|rest| {
        let host = rest.split('/').next().unwrap_or("");
        return host == "notion.so" || host.ends_with(".notion.so") || host.ends_with("notion.com");
    });
}

fn is_email(text: &str) -> bool {
    let Some((user, domain)) = text.split_once('@') else {
        return false;
    };
    return !user.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && !text.contains(char::is_whitespace)
        && !domain.contains('@');
}

fn is_phone(text: &str) -> bool {
    let digits = text.chars().filter(|c| c.is_ascii_digit()).count();
    return (6..=16).contains(&digits)
        && text
            .chars()
            .all(|c| c.is_ascii_digit() || " +-()./".contains(c))
        && (text.starts_with('+') || text.contains(' ') || text.contains('-'));
}

// MARK: - Links in values

/// One item of a relation value: `Health (../Pillars/Health%201a2b….md)`
#[derive(Debug, Clone, PartialEq)]
pub struct ValueLink {
    pub title: String,
    /// The link's target as written, still URL-encoded; `None` for a title without a link
    pub href: Option<String>,
}

/// The items of a value that lists pages, or `None` when it links none. Titles may hold commas and
/// paths may hold parentheses, so items are found from the links backwards.
pub fn parse_links(value: &str) -> Option<Vec<ValueLink>> {
    let mut items = Vec::new();
    let mut rest_start = 0;
    let mut search_from = 0;
    while let Some(found) = value[search_from..].find(".md)") {
        let close = search_from + found + 3;
        search_from = close + 1;
        let Some(open) = matching_open(value, rest_start, close) else {
            continue;
        };
        let href = &value[open + 1..close];
        if href.contains(char::is_whitespace) || href.is_empty() {
            continue;
        }
        let title = value[rest_start..open]
            .trim()
            .trim_start_matches(',')
            .trim();
        items.push(ValueLink {
            title: title.to_string(),
            href: Some(href.to_string()),
        });
        rest_start = close + 1;
    }
    if items.is_empty() {
        return None;
    }
    let rest = value[rest_start..].trim().trim_start_matches(',').trim();
    for title in rest.split(", ").filter(|t| !t.trim().is_empty()) {
        items.push(ValueLink {
            title: title.trim().to_string(),
            href: None,
        });
    }
    return Some(items);
}

/// The `(` that opens the parenthesis closing at `close`, at or after `from`
fn matching_open(text: &str, from: usize, close: usize) -> Option<usize> {
    let mut depth = 0;
    for (i, c) in text[from..=close].char_indices().rev() {
        match c {
            ')' => depth += 1,
            '(' => {
                depth -= 1;
                if depth == 0 {
                    return Some(from + i);
                }
            }
            _ => {}
        }
    }
    return None;
}

// MARK: - Inference

/// The type that fits every value of a property. Relations are found before, from the links.
pub fn infer(values: &[&str]) -> Inferred {
    let values: Vec<&str> = values
        .iter()
        .map(|v| v.trim())
        .filter(|v| !v.is_empty())
        .collect();
    if values.is_empty() {
        return Inferred::Text;
    }
    if values.iter().all(|v| *v == "Yes" || *v == "No") {
        return Inferred::Checkbox;
    }
    let numbers: Option<Vec<NumberFormat>> = values
        .iter()
        .map(|v| parse_number(v).map(|(_, f)| f))
        .collect();
    if let Some(formats) = numbers {
        let format = if formats.iter().all(|f| *f == NumberFormat::Percent) {
            NumberFormat::Percent
        } else if let Some(NumberFormat::Currency(code)) = formats.first() {
            if formats.iter().all(|f| *f == NumberFormat::Currency(code)) {
                NumberFormat::Currency(code)
            } else {
                NumberFormat::Plain
            }
        } else {
            NumberFormat::Plain
        };
        return Inferred::Number { format };
    }
    if values.iter().all(|v| parse_date(v).is_some()) {
        return Inferred::Date;
    }
    if values.iter().all(|v| is_url(v)) {
        return Inferred::Url;
    }
    if values.iter().all(|v| is_email(v)) {
        return Inferred::Email;
    }
    if values.iter().all(|v| is_phone(v)) {
        return Inferred::Phone;
    }
    let is_short = values
        .iter()
        .all(|v| !v.contains('\n') && v.chars().count() <= MAX_OPTION_CHARS * 3);
    if !is_short {
        return Inferred::Text;
    }
    // A comma list from a small set of options
    if values.iter().any(|v| v.contains(", ")) {
        let mut uses: BTreeMap<String, usize> = BTreeMap::new();
        for value in &values {
            for item in value.split(", ") {
                *uses.entry(item.trim().to_string()).or_default() += 1;
            }
        }
        let mentions: usize = uses.values().sum();
        let is_repeated = uses.values().any(|n| *n >= 2);
        // Few rows repeat options less, so a small set where one repeats counts too
        let is_small_set = uses.len() <= MAX_OPTIONS * 2
            && (uses.len() * 2 <= mentions || (is_repeated && uses.len() <= SMALL_SET))
            && uses.keys().all(|k| k.chars().count() <= MAX_ITEM_CHARS);
        if is_small_set {
            return Inferred::MultiSelect(sorted_options(uses));
        }
    }
    let mut uses: BTreeMap<String, usize> = BTreeMap::new();
    for value in &values {
        *uses.entry(value.to_string()).or_default() += 1;
    }
    let is_repeated = uses.values().any(|n| *n >= 2);
    let is_small_set = uses.len() <= MAX_OPTIONS
        && (uses.len() * 2 <= values.len() || (is_repeated && uses.len() <= SMALL_SET))
        && uses.keys().all(|k| k.chars().count() <= MAX_OPTION_CHARS);
    if is_small_set {
        return Inferred::Select(sorted_options(uses));
    }
    return Inferred::Text;
}

/// Options alphabetically, like Notion lists them when it has no order to go by
fn sorted_options(uses: BTreeMap<String, usize>) -> Vec<String> {
    let mut options: Vec<String> = uses.into_keys().filter(|k| !k.is_empty()).collect();
    options.sort_by_key(|o| crate::modules::files::names::fold(o));
    return options;
}

/// Notion's status property exports like a select. These names suggest one.
pub fn looks_like_status(name: &str, options: &[String]) -> bool {
    let known = [
        "not started",
        "in progress",
        "done",
        "to do",
        "todo",
        "doing",
        "complete",
        "completed",
    ];
    let matches = options
        .iter()
        .filter(|o| known.contains(&o.to_lowercase().as_str()))
        .count();
    return name.to_lowercase().contains("status") || matches >= 2;
}

// MARK: - YAML

/// A string as a YAML scalar: plain when that reads back as the same string, else double-quoted
pub fn yaml_string(text: &str) -> String {
    let reserved = ["true", "false", "null", "~", "yes", "no", "on", "off"];
    let first = text.chars().next();
    let is_plain = first.is_some_and(|c| c.is_alphabetic() || c.is_ascii_digit())
        && !text.ends_with(char::is_whitespace)
        && !text.contains(": ")
        && !text.ends_with(':')
        && !text.contains(" #")
        && !text.contains(|c: char| c.is_control() || "\"'[]{},&*!|>%@`".contains(c))
        && !reserved.contains(&text.to_lowercase().as_str())
        && !reads_as_number(text);
    if is_plain {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\r' => {}
            c if c.is_control() => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    return out;
}

/// Whether some YAML reader could take the text as a number, such as `1067`, `01067`, `0x1F`, `0o17`,
/// `1_000` or `1e5`: digits with only the letters and marks of numbers. Dates match too and are quoted,
/// which reads back as the same text.
fn reads_as_number(text: &str) -> bool {
    let unsigned = text.trim_start_matches(['-', '+']);
    return unsigned.starts_with(|c: char| c.is_ascii_digit() || c == '.')
        && unsigned
            .chars()
            .all(|c| c.is_ascii_hexdigit() || "xXoO_.+-".contains(c));
}

pub fn yaml_number(value: f64) -> String {
    if value.fract() == 0.0 && value.abs() < 1e15 {
        return format!("{}", value as i64);
    }
    // Shortest text that reads back as the same number
    return format!("{value}");
}

/// A date as Kioku stores it: `2023-06-17`, `2023-06-17T09:30` or `{ start, end }`
pub fn yaml_date(date: &DateValue) -> String {
    return match date.to_json() {
        serde_json::Value::String(text) => text,
        serde_json::Value::Object(range) => format!(
            "{{ start: {}, end: {} }}",
            range["start"].as_str().unwrap_or(""),
            range["end"].as_str().unwrap_or("")
        ),
        _ => String::new(),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    fn date(text: &str) -> Option<String> {
        return parse_date(text).map(|d| yaml_date(&d));
    }

    #[test]
    fn parses_notion_dates() {
        assert_eq!(date("June 17, 2023").as_deref(), Some("2023-06-17"));
        assert_eq!(date("June 7, 2023").as_deref(), Some("2023-06-07"));
        assert_eq!(date("Sep 7, 2023").as_deref(), Some("2023-09-07"));
        assert_eq!(
            date("June 17, 2023 9:30 PM (GMT+2)").as_deref(),
            Some("2023-06-17T21:30")
        );
        assert_eq!(
            date("2023/06/17 14:05").as_deref(),
            Some("2023-06-17T14:05")
        );
        assert_eq!(
            date("June 1, 2023 → June 30, 2023").as_deref(),
            Some("{ start: 2023-06-01, end: 2023-06-30 }")
        );
        assert_eq!(
            date("June 1, 2023 9:00 AM → 10:30 AM").as_deref(),
            Some("{ start: 2023-06-01T09:00, end: 2023-06-01T10:30 }")
        );
        assert_eq!(date("June 2023"), None);
        assert_eq!(date("Someday"), None);
    }

    #[test]
    fn parses_numbers() {
        assert_eq!(parse_number("42"), Some((42.0, NumberFormat::Plain)));
        assert_eq!(parse_number("-3.5"), Some((-3.5, NumberFormat::Plain)));
        assert_eq!(parse_number("1,234.5"), Some((1234.5, NumberFormat::Plain)));
        assert_eq!(parse_number("12%"), Some((0.12, NumberFormat::Percent)));
        assert_eq!(
            parse_number("$9.99"),
            Some((9.99, NumberFormat::Currency("USD")))
        );
        assert_eq!(parse_number("1.2.3"), None);
        assert_eq!(parse_number("12 apples"), None);
        assert_eq!(parse_number("1,23"), None);
    }

    #[test]
    fn reads_numbers_only_when_they_write_back_the_same() {
        assert_eq!(parse_number("01067"), None);
        assert_eq!(parse_number("1.10"), None);
        assert_eq!(parse_number("-0"), None);
        assert_eq!(parse_number("12345678901234567890"), None);
        assert_eq!(parse_number("12.50%"), None);
        assert_eq!(
            parse_number("9007199254740991"),
            Some((9007199254740991.0, NumberFormat::Plain))
        );
        assert_eq!(parse_number("12.5%"), Some((0.125, NumberFormat::Percent)));
        assert_eq!(parse_number("5%"), Some((0.05, NumberFormat::Percent)));
        assert_eq!(parse_number("150%"), Some((1.5, NumberFormat::Percent)));
        // A currency's format shows its cents again
        assert_eq!(
            parse_number("$1,234.50"),
            Some((1234.5, NumberFormat::Currency("USD")))
        );
        // One zip code with a leading zero keeps the whole column text
        assert_eq!(infer(&["01067", "10115"]), Inferred::Text);
    }

    #[test]
    fn infers_types_from_all_values() {
        assert_eq!(infer(&["Yes", "No", ""]), Inferred::Checkbox);
        assert_eq!(
            infer(&["1", "2.5"]),
            Inferred::Number {
                format: NumberFormat::Plain
            }
        );
        assert_eq!(
            infer(&["June 1, 2023", "June 1, 2023 → June 3, 2023"]),
            Inferred::Date
        );
        assert_eq!(infer(&["https://a.com", "http://b.org/x"]), Inferred::Url);
        assert_eq!(infer(&["ada@example.com"]), Inferred::Email);
        assert_eq!(infer(&["+49 170 1234567"]), Inferred::Phone);
        assert_eq!(
            infer(&["Active", "Done", "Active", "Active"]),
            Inferred::Select(vec!["Active".into(), "Done".into()])
        );
        assert_eq!(
            infer(&["Run, Read", "Read", "Run", "Read, Sleep"]),
            Inferred::MultiSelect(vec!["Read".into(), "Run".into(), "Sleep".into()])
        );
        // Every value different: notes, not options
        assert_eq!(
            infer(&["Went for a run", "Read a book", "Slept well"]),
            Inferred::Text
        );
        // A few rows that repeat an option
        assert_eq!(
            infer(&["Active", "Active", "Done"]),
            Inferred::Select(vec!["Active".into(), "Done".into()])
        );
        // Two values used once each are too few to call options
        assert_eq!(infer(&["1", "two"]), Inferred::Text);
    }

    #[test]
    fn reads_links_in_values() {
        let value = "Health (../Pillars%20(DB)/Health%201a2b.md), Work, Life (Pillars%20(DB)/Work%20Life%203c4d.md), Unlinked";
        let links = parse_links(value).unwrap();
        assert_eq!(
            links,
            vec![
                ValueLink {
                    title: "Health".into(),
                    href: Some("../Pillars%20(DB)/Health%201a2b.md".into())
                },
                ValueLink {
                    title: "Work, Life".into(),
                    href: Some("Pillars%20(DB)/Work%20Life%203c4d.md".into())
                },
                ValueLink {
                    title: "Unlinked".into(),
                    href: None
                },
            ]
        );
        assert_eq!(parse_links("Just (some) text"), None);
    }

    #[test]
    fn writes_yaml_scalars() {
        assert_eq!(yaml_string("Active"), "Active");
        assert_eq!(yaml_string("*Date"), "\"*Date\"");
        assert_eq!(yaml_string("yes"), "\"yes\"");
        assert_eq!(yaml_string("12"), "\"12\"");
        assert_eq!(yaml_string("a: b"), "\"a: b\"");
        assert_eq!(yaml_string("Line\n\"two\""), "\"Line\\n\\\"two\\\"\"");
        assert_eq!(
            yaml_string("Cycles & Reviews/Daily"),
            "\"Cycles & Reviews/Daily\""
        );
        // YAML reads these as numbers when plain
        for number in [
            "01067", "0x1F", "0o17", "1_000", "1e5", ".inf", "-.inf", "+12", "2026",
        ] {
            assert_eq!(yaml_string(number), format!("\"{number}\""));
        }
        assert_eq!(yaml_string("12 apples"), "12 apples");
        assert_eq!(yaml_string("3D printer"), "3D printer");
        assert_eq!(yaml_number(3.0), "3");
        assert_eq!(yaml_number(0.25), "0.25");
    }
}
