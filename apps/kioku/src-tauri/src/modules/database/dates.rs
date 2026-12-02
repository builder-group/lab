//! Dates as the database engine works with them: period titles such as `2026-W48` and formulas' date formats. Weeks
//! start on Monday. How a row stores a date, and the relative days and periods a filter takes, are the format's,
//! `kioku_format::dates`.

use chrono::{Datelike, Duration, Local, NaiveDate, NaiveDateTime, TimeZone, Timelike};
pub use kioku_format::dates::{
    from_json, parse_text, relative_day, window, DateValue, RELATIVE_DAYS, WINDOWS,
};

/// Text that sorts and compares like the date, for SQL
pub fn sort_key(date: DateValue) -> String {
    return date.start.format("%Y-%m-%dT%H:%M").to_string();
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
