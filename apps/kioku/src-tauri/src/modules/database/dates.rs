//! Dates as properties store them: `YYYY-MM-DD`, `YYYY-MM-DDTHH:MM`, or a `{ start, end }` range, and
//! period titles such as `2026-W48`. Weeks start on Monday.

use chrono::{Datelike, Duration, Local, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Timelike};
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

/// Relative dates `within` takes, in the order the filter editor offers them. The window gets the list as the
/// constant `WINDOWS` and words each name, "past_7_days" as "Past 7 days".
pub const WINDOWS: &[&str] = &[
    "today",
    "yesterday",
    "tomorrow",
    "this_week",
    "last_week",
    "next_week",
    "this_month",
    "last_month",
    "this_quarter",
    "last_quarter",
    "past_7_days",
    "past_30_days",
    "past_90_days",
    "next_7_days",
    "next_30_days",
    "this_year",
    "past_year",
];

/// Days `is`, `after`, `before`, `on_or_after` and `on_or_before` take besides a date, with how many days they are
/// from today. The window gets them as the constant `RELATIVE_DAYS` and counts from the person's own day.
pub const RELATIVE_DAYS: &[(&str, i64)] = &[("today", 0), ("yesterday", -1), ("tomorrow", 1)];

/// The days a relative date filter covers, both ends included
pub fn window(name: &str, today: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
    let monday = today - Duration::days(today.weekday().num_days_from_monday() as i64);
    let month = today.with_day(1)?;
    let quarter = NaiveDate::from_ymd_opt(today.year(), (today.month0() / 3) * 3 + 1, 1)?;
    let days =
        |back: i64, ahead: i64| (today - Duration::days(back), today + Duration::days(ahead));
    return Some(match name {
        "today" | "yesterday" | "tomorrow" => {
            let day = relative_day(name, today)?;
            (day, day)
        }
        "this_week" => (monday, monday + Duration::days(6)),
        "last_week" => (monday - Duration::days(7), monday - Duration::days(1)),
        "next_week" => (monday + Duration::days(7), monday + Duration::days(13)),
        "this_month" => (month, add_months(month, 1)? - Duration::days(1)),
        "last_month" => (
            month.checked_sub_months(chrono::Months::new(1))?,
            month - Duration::days(1),
        ),
        "this_quarter" => (quarter, add_months(quarter, 3)? - Duration::days(1)),
        "last_quarter" => (
            quarter.checked_sub_months(chrono::Months::new(3))?,
            quarter - Duration::days(1),
        ),
        "past_7_days" => days(6, 0),
        "past_30_days" => days(29, 0),
        "past_90_days" => days(89, 0),
        "next_7_days" => days(0, 6),
        "next_30_days" => days(0, 29),
        "this_year" => (
            today.with_ordinal(1)?,
            NaiveDate::from_ymd_opt(today.year(), 12, 31)?,
        ),
        // The day after the same day a year ago, so it covers 365 or 366 days like the other windows
        "past_year" => (
            today.checked_sub_months(chrono::Months::new(12))? + Duration::days(1),
            today,
        ),
        _ => return None,
    });
}

/// `today`, `yesterday` or `tomorrow` as a day, see `RELATIVE_DAYS`
pub fn relative_day(name: &str, today: NaiveDate) -> Option<NaiveDate> {
    let (_, offset) = RELATIVE_DAYS.iter().find(|(day, _)| *day == name)?;
    return Some(today + Duration::days(*offset));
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

/// Formats with the tokens of Notion's `formatDate`, Moment's in English, longest first:
///
/// - years `YYYY`, `YY`, `Y`; quarters `Q`; months `MMMM`, `MMM`, `MM`, `M`
/// - days of the month `DD`, `Do` (1st), `D`, of the year `DDDD`, `DDD`; weekdays `dddd`, `ddd`, `dd`, `d` (0 for
///   Sunday to 6), `E` (1 for Monday to 7)
/// - weeks `WW`, `W` (ISO, from Monday), `ww`, `w` (from Sunday, week 1 holding 1 January)
/// - hours `HH`, `H`, `hh`, `h`; `A` and `a` for AM and PM; minutes `mm`, `m`; seconds `ss`, `s`
/// - `X` and `x`, seconds and milliseconds since 1970
/// - the localized forms `LLLL`, `LLL`, `LL`, `L` (11/29/2026) and `LT`
///
/// Text in `[brackets]` is kept as written, and any other character as it is.
pub fn format(date: NaiveDateTime, pattern: &str) -> String {
    const LOCALIZED: [(&str, &str); 5] = [
        ("LLLL", "dddd, MMMM D, YYYY h:mm A"),
        ("LLL", "MMMM D, YYYY h:mm A"),
        ("LL", "MMMM D, YYYY"),
        ("LT", "h:mm A"),
        ("L", "MM/DD/YYYY"),
    ];
    const TOKENS: [&str; 35] = [
        "YYYY", "YY", "Y", "Q", "MMMM", "MMM", "MM", "M", "DDDD", "DDD", "DD", "Do", "D", "dddd",
        "ddd", "dd", "d", "E", "WW", "W", "ww", "w", "HH", "H", "hh", "h", "A", "a", "mm", "m",
        "ss", "s", "X", "x", "GGGG",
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
        for (token, expansion) in LOCALIZED {
            if let Some(after) = rest.strip_prefix(token) {
                out.push_str(&format(date, expansion));
                rest = after;
                continue 'outer;
            }
        }
        for token in TOKENS {
            if let Some(after) = rest.strip_prefix(token) {
                out.push_str(&token_text(date, token));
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

fn token_text(date: NaiveDateTime, token: &str) -> String {
    let hour12 = match date.hour() % 12 {
        0 => 12,
        h => h,
    };
    let spec = match token {
        "YYYY" | "Y" | "GGGG" => {
            let year = if token == "GGGG" {
                date.iso_week().year()
            } else {
                date.year()
            };
            return year.to_string();
        }
        "YY" => "%y",
        "Q" => return (date.month0() / 3 + 1).to_string(),
        "MMMM" => "%B",
        "MMM" => "%b",
        "MM" => "%m",
        "M" => "%-m",
        "DDDD" => "%j",
        "DDD" => "%-j",
        "DD" => "%d",
        "Do" => return ordinal(date.day()),
        "D" => "%-d",
        "dddd" => "%A",
        "ddd" => "%a",
        "dd" => return date.format("%a").to_string().chars().take(2).collect(),
        "d" => return date.weekday().num_days_from_sunday().to_string(),
        "E" => return date.weekday().number_from_monday().to_string(),
        "WW" => "%V",
        "W" => "%-V",
        "ww" => return format!("{:02}", sunday_week(date.date())),
        "w" => return sunday_week(date.date()).to_string(),
        "HH" => "%H",
        "H" => "%-H",
        "hh" => return format!("{hour12:02}"),
        "h" => return hour12.to_string(),
        "A" => "%p",
        "a" => return date.format("%p").to_string().to_lowercase(),
        "mm" => "%M",
        "m" => return date.minute().to_string(),
        "ss" => "%S",
        "s" => return date.second().to_string(),
        "X" | "x" => {
            let local = Local.from_local_datetime(&date).earliest();
            let ms = local.map(|t| t.timestamp_millis()).unwrap_or(0);
            return if token == "X" {
                (ms / 1000).to_string()
            } else {
                ms.to_string()
            };
        }
        _ => return token.to_string(),
    };
    return date.format(spec).to_string();
}

/// "1st", "2nd", "3rd", "11th"
fn ordinal(n: u32) -> String {
    let suffix = match (n % 10, n % 100) {
        (_, 11..=13) => "th",
        (1, _) => "st",
        (2, _) => "nd",
        (3, _) => "rd",
        _ => "th",
    };
    return format!("{n}{suffix}");
}

/// The week of the year as Moment's English locale counts it: weeks start on Sunday, and week 1 is the one holding
/// 1 January, so the last days of December can be in week 1 of the next year
fn sunday_week(day: NaiveDate) -> u32 {
    let sunday = day - Duration::days(day.weekday().num_days_from_sunday() as i64);
    let saturday = sunday + Duration::days(6);
    if saturday.year() > day.year() {
        return 1;
    }
    let Some(january) = NaiveDate::from_ymd_opt(day.year(), 1, 1) else {
        return 1;
    };
    let first = january - Duration::days(january.weekday().num_days_from_sunday() as i64);
    return ((sunday - first).num_days() / 7 + 1) as u32;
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
    fn quarters_and_longer_windows_cover_their_days() {
        let today = day("2026-11-27");
        assert_eq!(
            window("this_quarter", today),
            Some((day("2026-10-01"), day("2026-12-31")))
        );
        assert_eq!(
            window("last_quarter", day("2026-02-10")),
            Some((day("2025-10-01"), day("2025-12-31")))
        );
        assert_eq!(
            window("next_30_days", today),
            Some((today, day("2026-12-26")))
        );
        assert_eq!(
            window("past_90_days", today),
            Some((day("2026-08-30"), today))
        );
        assert_eq!(window("past_year", today), Some((day("2025-11-28"), today)));
        for name in WINDOWS {
            assert!(window(name, today).is_some(), "{name}");
        }
        assert_eq!(relative_day("tomorrow", today), Some(day("2026-11-28")));
        assert_eq!(relative_day("2026-11-27", today), None);
    }

    #[test]
    fn formats_with_notion_tokens() {
        let date = day("2026-11-27").and_hms_opt(9, 5, 0).unwrap();
        assert_eq!(
            format(date, "dddd, D MMM YYYY [at] HH:mm"),
            "Friday, 27 Nov 2026 at 09:05"
        );
        assert_eq!(format(date, "[W]W"), "W48");
        // 23 Nov 2026 is a Monday
        let monday = day("2026-11-23").and_hms_opt(21, 30, 0).unwrap();
        assert_eq!(format(monday, "d"), "1");
        assert_eq!(format(monday, "L"), "11/23/2026");
        assert_eq!(format(monday, "MMM DD, YYYY"), "Nov 23, 2026");
        assert_eq!(format(monday, "h:mm A"), "9:30 PM");
        assert_eq!(format(monday, "Do [of] MMMM"), "23rd of November");
        // Weeks from Sunday: Sunday 22 Nov starts week 48 of 2026, Saturday 28 Nov ends it
        let week = |text: &str| format(day(text).and_hms_opt(0, 0, 0).unwrap(), "w");
        assert_eq!(week("2026-11-22"), "48");
        assert_eq!(week("2026-11-28"), "48");
        assert_eq!(week("2026-12-31"), "1");
    }
}
