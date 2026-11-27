//! Dates as properties store them: `YYYY-MM-DD`, `YYYY-MM-DDTHH:MM`, or a `{ start, end }` range, and
//! period titles such as `2026-W48`. Weeks start on Monday.

use chrono::{Datelike, Duration, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DateValue {
    pub start: NaiveDateTime,
    pub end: Option<NaiveDateTime>,
    /// False for a whole day, so the value is written without a time
    pub has_time: bool,
}

impl DateValue {
    pub fn day(date: NaiveDate) -> DateValue {
        return DateValue {
            start: date.and_time(NaiveTime::MIN),
            end: None,
            has_time: false,
        };
    }

    /// The days the value covers, both ends included
    pub fn days(self) -> (NaiveDate, NaiveDate) {
        let start = self.start.date();
        return (
            start,
            self.end.map(|e| e.date()).unwrap_or(start).max(start),
        );
    }

    pub fn to_json(self) -> Value {
        let text = |d: NaiveDateTime| {
            return if self.has_time {
                d.format("%Y-%m-%dT%H:%M").to_string()
            } else {
                d.format("%Y-%m-%d").to_string()
            };
        };
        return match self.end {
            Some(end) => serde_json::json!({ "start": text(self.start), "end": text(end) }),
            None => Value::String(text(self.start)),
        };
    }

    /// Text that sorts and compares like the date, for SQL
    pub fn sort_key(self) -> String {
        return self.start.format("%Y-%m-%dT%H:%M").to_string();
    }
}

pub fn parse_text(text: &str) -> Option<DateValue> {
    let text = text.trim();
    if let Ok(date) = NaiveDate::parse_from_str(text, "%Y-%m-%d") {
        return Some(DateValue::day(date));
    }
    for format in ["%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M"] {
        if let Ok(start) = NaiveDateTime::parse_from_str(text, format) {
            return Some(DateValue {
                start,
                end: None,
                has_time: true,
            });
        }
    }
    return None;
}

/// A date property's value from frontmatter: a date, or a `{ start, end }` range
pub fn from_json(value: &Value) -> Option<DateValue> {
    return match value {
        Value::String(text) => parse_text(text),
        Value::Object(range) => {
            let start = parse_text(range.get("start")?.as_str()?)?;
            let end = range
                .get("end")
                .and_then(|e| e.as_str())
                .and_then(parse_text);
            Some(DateValue {
                end: end.map(|e| e.start),
                has_time: start.has_time || end.is_some_and(|e| e.has_time),
                ..start
            })
        }
        _ => None,
    };
}

/// The days a period title covers: `2026`, `2026-Q4`, `2026-11`, `2026-W48` or `2026-11-27`
pub fn period(title: &str) -> Option<(NaiveDate, NaiveDate)> {
    let title = title.trim();
    let (year_text, rest) = title.split_once('-').unwrap_or((title, ""));
    if year_text.len() != 4 {
        return None;
    }
    let year: i32 = year_text.parse().ok()?;
    if rest.is_empty() {
        return Some((
            NaiveDate::from_ymd_opt(year, 1, 1)?,
            NaiveDate::from_ymd_opt(year, 12, 31)?,
        ));
    }
    if let Some(quarter) = rest.strip_prefix('Q') {
        let q: u32 = quarter.parse().ok().filter(|q| (1..=4).contains(q))?;
        let start = NaiveDate::from_ymd_opt(year, (q - 1) * 3 + 1, 1)?;
        return Some((start, add_months(start, 3)? - Duration::days(1)));
    }
    if let Some(week) = rest.strip_prefix('W') {
        let start = NaiveDate::from_isoywd_opt(year, week.parse().ok()?, chrono::Weekday::Mon)?;
        return Some((start, start + Duration::days(6)));
    }
    if rest.len() == 2 {
        let start = NaiveDate::from_ymd_opt(year, rest.parse().ok()?, 1)?;
        return Some((start, add_months(start, 1)? - Duration::days(1)));
    }
    let day = NaiveDate::parse_from_str(title, "%Y-%m-%d").ok()?;
    return Some((day, day));
}

fn add_months(date: NaiveDate, months: u32) -> Option<NaiveDate> {
    return date.checked_add_months(chrono::Months::new(months));
}

/// The days a relative date filter covers, both ends included
pub fn window(name: &str, today: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
    let monday = today - Duration::days(today.weekday().num_days_from_monday() as i64);
    let month = today.with_day(1)?;
    return Some(match name {
        "today" => (today, today),
        "yesterday" => (today - Duration::days(1), today - Duration::days(1)),
        "tomorrow" => (today + Duration::days(1), today + Duration::days(1)),
        "this_week" => (monday, monday + Duration::days(6)),
        "last_week" => (monday - Duration::days(7), monday - Duration::days(1)),
        "next_week" => (monday + Duration::days(7), monday + Duration::days(13)),
        "this_month" => (month, add_months(month, 1)? - Duration::days(1)),
        "last_month" => (
            month.checked_sub_months(chrono::Months::new(1))?,
            month - Duration::days(1),
        ),
        "past_7_days" => (today - Duration::days(6), today),
        "past_30_days" => (today - Duration::days(29), today),
        "next_7_days" => (today, today + Duration::days(6)),
        "this_year" => (
            today.with_ordinal(1)?,
            NaiveDate::from_ymd_opt(today.year(), 12, 31)?,
        ),
        _ => return None,
    });
}

/// Local date and time of a Unix timestamp in seconds
pub fn from_unix(seconds: i64) -> Option<DateValue> {
    let start = Local.timestamp_opt(seconds, 0).single()?.naive_local();
    return Some(DateValue {
        start,
        end: None,
        has_time: true,
    });
}

/// Formats with Notion's and Moment's tokens: `YYYY`, `MMMM`, `MMM`, `MM`, `M`, `DD`, `D`, `dddd`,
/// `ddd`, `HH`, `mm`, `W` (ISO week). Text in `[brackets]` is kept as written.
pub fn format(date: NaiveDateTime, pattern: &str) -> String {
    const TOKENS: [(&str, &str); 14] = [
        ("YYYY", "%Y"),
        ("YY", "%y"),
        ("MMMM", "%B"),
        ("MMM", "%b"),
        ("MM", "%m"),
        ("M", "%-m"),
        ("DD", "%d"),
        ("D", "%-d"),
        ("dddd", "%A"),
        ("ddd", "%a"),
        ("HH", "%H"),
        ("H", "%-H"),
        ("mm", "%M"),
        ("W", "%-V"),
    ];
    let mut out = String::new();
    let mut rest = pattern;
    'outer: while !rest.is_empty() {
        if let Some(after) = rest.strip_prefix('[') {
            let end = after.find(']').unwrap_or(after.len());
            out.push_str(&after[..end]);
            rest = after.get(end + 1..).unwrap_or("");
            continue;
        }
        for (token, spec) in TOKENS {
            if let Some(after) = rest.strip_prefix(token) {
                out.push_str(&date.format(spec).to_string());
                rest = after;
                continue 'outer;
            }
        }
        let c = rest.chars().next().unwrap_or(' ');
        out.push(c);
        rest = &rest[c.len_utf8()..];
    }
    return out;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> NaiveDate {
        return NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    #[test]
    fn period_titles_cover_their_days() {
        assert_eq!(
            period("2026-W48"),
            Some((day("2026-11-23"), day("2026-11-29")))
        );
        assert_eq!(
            period("2026-Q4"),
            Some((day("2026-10-01"), day("2026-12-31")))
        );
        assert_eq!(
            period("2026-02"),
            Some((day("2026-02-01"), day("2026-02-28")))
        );
        assert_eq!(period("2026"), Some((day("2026-01-01"), day("2026-12-31"))));
        assert_eq!(period("Health"), None);
    }

    #[test]
    fn weeks_start_on_monday() {
        // 27 Nov 2026 is a Friday
        let today = day("2026-11-27");
        assert_eq!(
            window("this_week", today),
            Some((day("2026-11-23"), day("2026-11-29")))
        );
        assert_eq!(
            window("last_week", today),
            Some((day("2026-11-16"), day("2026-11-22")))
        );
        assert_eq!(
            window("past_7_days", today),
            Some((day("2026-11-21"), today))
        );
    }

    #[test]
    fn formats_with_notion_tokens() {
        let date = day("2026-11-27").and_hms_opt(9, 5, 0).unwrap();
        assert_eq!(
            format(date, "dddd, D MMM YYYY [at] HH:mm"),
            "Friday, 27 Nov 2026 at 09:05"
        );
        assert_eq!(format(date, "[W]W"), "W48");
    }
}
