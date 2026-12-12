//! A date property's value as a row stores it, by the format spec's section 7.2: a day `2026-11-30`, a day and time
//! `2026-11-30T09:30`, or a range `2026-11-30/2026-12-02` of either, as a date mention writes one. A reader also reads
//! a range written `{ start, end }`. Every writer of a date value, an app's editor or an importer, writes it through
//! [`DateValue::to_json`], or [`written`] for a value handed to it, and every reader reads it through [`from_json`].
//!
//! Also the words a date filter takes for a day or a period relative to the reader's day, by the spec's section 7.6:
//! [`RELATIVE_DAYS`], read with [`relative_day`], and [`WINDOWS`], read with [`window`].
//!
//! ```
//! use kioku_format::dates::{self, DateValue};
//! use serde_json::json;
//!
//! let range = dates::from_json(&json!("2026-11-30/2026-12-02T18:00")).unwrap();
//! assert!(range.has_time);
//! assert_eq!(range.to_json(), json!("2026-11-30T00:00/2026-12-02T18:00"));
//! let read = dates::from_json(&json!({ "start": "2026-11-30", "end": "2026-12-02T18:00" }));
//! assert_eq!(read, Some(range));
//! assert_eq!(dates::parse_text("2026-11-30").unwrap().to_json(), json!("2026-11-30"));
//! assert_eq!(dates::written(&json!({ "start": "2026-11-30", "end": null })), Some(json!("2026-11-30")));
//! ```

use chrono::{Datelike, Duration, Months, NaiveDate, NaiveDateTime, NaiveTime};
use serde_json::Value;

/// A date value: a day, a day and a time, or a range of either
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DateValue {
    /// The day, or the range's first day, with its time
    pub start: NaiveDateTime,
    /// A range's end
    pub end: Option<NaiveDateTime>,
    /// False for a whole day, so the value is written without a time
    pub has_time: bool,
}

impl DateValue {
    /// A whole day
    #[must_use]
    pub fn day(date: NaiveDate) -> DateValue {
        DateValue {
            start: date.and_time(NaiveTime::MIN),
            end: None,
            has_time: false,
        }
    }

    /// The days the value covers, both ends included
    #[must_use]
    pub fn days(self) -> (NaiveDate, NaiveDate) {
        let start = self.start.date();
        (start, self.end.map_or(start, |e| e.date()).max(start))
    }

    /// As a row stores it: `2026-11-30`, `2026-11-30T09:30` or a range `2026-11-30/2026-12-02`, both ends with a time
    /// when either has one. A range whose ends are the same is that one day or moment.
    #[must_use]
    pub fn to_json(self) -> Value {
        let text = |d: NaiveDateTime| {
            if self.has_time {
                d.format("%Y-%m-%dT%H:%M").to_string()
            } else {
                d.format("%Y-%m-%d").to_string()
            }
        };
        match self.end {
            Some(end) if end != self.start => {
                Value::String(format!("{}/{}", text(self.start), text(end)))
            }
            _ => Value::String(text(self.start)),
        }
    }
}

/// A date value handed to a writer, such as the date an app's picker chose, as it is written: a `{ start, end }`
/// mapping with nothing else, `end` null or left out for one day, through [`DateValue::to_json`]. `None` for any other
/// value, which isn't a date a writer was handed, or a `start` that isn't a date.
#[must_use]
pub fn written(value: &Value) -> Option<Value> {
    let Value::Object(range) = value else {
        return None;
    };
    if range.keys().any(|key| key != "start" && key != "end") {
        return None;
    }
    if range
        .get("end")
        .is_some_and(|end| !end.is_null() && !end.is_string())
    {
        return None;
    }
    from_json(value).map(DateValue::to_json)
}

/// A day or a day and a time as a row stores it, also with seconds or a space before the time, as other tools write
#[must_use]
pub fn parse_text(text: &str) -> Option<DateValue> {
    let text = text.trim();
    if let Ok(date) = NaiveDate::parse_from_str(text, "%Y-%m-%d") {
        return Some(DateValue::day(date));
    }
    ["%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M"]
        .iter()
        .find_map(|format| NaiveDateTime::parse_from_str(text, format).ok())
        .map(|start| DateValue {
            start,
            end: None,
            has_time: true,
        })
}

/// A date property's value: a date, or a range `start/end`, or `{ start, end }` as it was written before
#[must_use]
pub fn from_json(value: &Value) -> Option<DateValue> {
    match value {
        Value::String(text) => match text.split_once('/') {
            Some((start, end)) => range(parse_text(start)?, Some(parse_text(end)?)),
            None => parse_text(text),
        },
        Value::Object(fields) => {
            let end = fields
                .get("end")
                .and_then(Value::as_str)
                .and_then(parse_text);
            range(parse_text(fields.get("start")?.as_str()?)?, end)
        }
        _ => None,
    }
}

/// The range from `start` to `end`, with a time when either end has one
fn range(start: DateValue, end: Option<DateValue>) -> Option<DateValue> {
    Some(DateValue {
        end: end.map(|e| e.start),
        has_time: start.has_time || end.is_some_and(|e| e.has_time),
        ..start
    })
}

/// Periods `within` takes, relative to the reader's day, in the order a filter offers them: days, the calendar's
/// periods from their first to their last day, and rolling ones, which include the day. Weeks start on Monday and
/// quarters in January, April, July and October.
pub const WINDOWS: &[&str] = &[
    "today",
    "yesterday",
    "tomorrow",
    "this_week",
    "last_week",
    "next_week",
    "this_month",
    "last_month",
    "next_month",
    "this_quarter",
    "last_quarter",
    "next_quarter",
    "this_year",
    "last_year",
    "next_year",
    "past_7_days",
    "past_30_days",
    "past_90_days",
    "past_365_days",
    "next_7_days",
    "next_30_days",
    "next_90_days",
    "next_365_days",
];

/// A day a date filter's `is`, `after`, `before`, `on_or_after` and `on_or_before` take besides a date, as Notion's
/// relative dates: its word, and how many months and then days it is from the reader's day
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "specta", derive(serde::Serialize, specta::Type))]
pub struct RelativeDay {
    /// Its word, such as `one_week_ago`
    pub name: &'static str,
    /// Months from the reader's day, a shorter month's last day for a day it doesn't have
    pub months: i32,
    /// Days from the reader's day, after the months
    pub days: i32,
}

/// The relative days a date filter takes, in the order a filter offers them
pub const RELATIVE_DAYS: &[RelativeDay] = &[
    RelativeDay {
        name: "today",
        months: 0,
        days: 0,
    },
    RelativeDay {
        name: "yesterday",
        months: 0,
        days: -1,
    },
    RelativeDay {
        name: "tomorrow",
        months: 0,
        days: 1,
    },
    RelativeDay {
        name: "one_week_ago",
        months: 0,
        days: -7,
    },
    RelativeDay {
        name: "one_week_from_now",
        months: 0,
        days: 7,
    },
    RelativeDay {
        name: "one_month_ago",
        months: -1,
        days: 0,
    },
    RelativeDay {
        name: "one_month_from_now",
        months: 1,
        days: 0,
    },
];

/// The day a relative day's word names from `today`, see [`RELATIVE_DAYS`]; `None` for another word or a date
///
/// ```
/// use chrono::NaiveDate;
/// use kioku_format::dates::relative_day;
///
/// let day = |text| NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
/// assert_eq!(relative_day("one_month_ago", day("2026-12-02")), Some(day("2026-11-02")));
/// assert_eq!(relative_day("one_month_ago", day("2026-03-31")), Some(day("2026-02-28")));
/// assert_eq!(relative_day("2026-12-02", day("2026-12-02")), None);
/// ```
#[must_use]
pub fn relative_day(name: &str, today: NaiveDate) -> Option<NaiveDate> {
    let relative = RELATIVE_DAYS.iter().find(|day| day.name == name)?;
    let months = Months::new(relative.months.unsigned_abs());
    let moved = if relative.months < 0 {
        today.checked_sub_months(months)?
    } else {
        today.checked_add_months(months)?
    };
    moved.checked_add_signed(Duration::days(i64::from(relative.days)))
}

/// The days a period of [`WINDOWS`] covers from `today`, both ends included; `None` for another word
#[must_use]
pub fn window(name: &str, today: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
    if !WINDOWS.contains(&name) {
        return None;
    }
    if let Some(day) = relative_day(name, today) {
        return Some((day, day));
    }
    let (which, period) = name.split_once('_')?;
    if let Some(days) = period.strip_suffix("_days") {
        let others = Duration::days(days.parse::<i64>().ok()? - 1);
        return Some(match which {
            "past" => (today - others, today),
            _ => (today, today + others),
        });
    }
    let first = match period {
        "week" => today - Duration::days(i64::from(today.weekday().num_days_from_monday())),
        "month" => today.with_day(1)?,
        "quarter" => NaiveDate::from_ymd_opt(today.year(), (today.month0() / 3) * 3 + 1, 1)?,
        _ => NaiveDate::from_ymd_opt(today.year(), 1, 1)?,
    };
    // The first day of the period `n` of them after this one
    let moved = |n: i32| {
        let months = match period {
            "week" => return first.checked_add_signed(Duration::weeks(i64::from(n))),
            "month" => 1,
            "quarter" => 3,
            _ => 12,
        };
        let by = Months::new(n.unsigned_abs() * months);
        if n < 0 {
            first.checked_sub_months(by)
        } else {
            first.checked_add_months(by)
        }
    };
    let n = match which {
        "last" => -1,
        "next" => 1,
        _ => 0,
    };
    Some((moved(n)?, moved(n + 1)? - Duration::days(1)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn day(text: &str) -> NaiveDate {
        NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap()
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
        assert_eq!(
            window("past_365_days", today),
            Some((day("2025-11-28"), today))
        );
        let calendar = [
            ("next_week", "2026-11-30", "2026-12-06"),
            ("last_month", "2026-10-01", "2026-10-31"),
            ("next_month", "2026-12-01", "2026-12-31"),
            ("next_quarter", "2027-01-01", "2027-03-31"),
            ("last_year", "2025-01-01", "2025-12-31"),
            ("this_year", "2026-01-01", "2026-12-31"),
            ("next_year", "2027-01-01", "2027-12-31"),
        ];
        for (name, first, last) in calendar {
            assert_eq!(window(name, today), Some((day(first), day(last))), "{name}");
        }
        assert_eq!(window("past_year", today), None);
        for name in WINDOWS {
            assert!(window(name, today).is_some(), "{name}");
        }
        assert_eq!(relative_day("tomorrow", today), Some(day("2026-11-28")));
        assert_eq!(relative_day("2026-11-27", today), None);
    }

    #[test]
    fn relative_days_count_months_then_days_from_the_readers_day() {
        let today = day("2026-12-02");
        assert_eq!(relative_day("one_week_ago", today), Some(day("2026-11-25")));
        assert_eq!(
            relative_day("one_week_from_now", today),
            Some(day("2026-12-09"))
        );
        assert_eq!(
            relative_day("one_month_ago", today),
            Some(day("2026-11-02"))
        );
        assert_eq!(
            relative_day("one_month_from_now", today),
            Some(day("2027-01-02"))
        );
        // A month without the day takes its last
        assert_eq!(
            relative_day("one_month_from_now", day("2027-01-31")),
            Some(day("2027-02-28"))
        );
        for relative in RELATIVE_DAYS {
            assert!(
                relative_day(relative.name, today).is_some(),
                "{}",
                relative.name
            );
        }
    }

    #[test]
    fn a_stored_value_reads_back_as_written() {
        for value in [
            json!("2026-11-30"),
            json!("2026-11-30T09:30"),
            json!("2026-11-30/2026-12-02"),
            json!("2026-11-30T09:30/2026-12-02T18:00"),
        ] {
            assert_eq!(from_json(&value).unwrap().to_json(), value);
        }
        // A range written as a mapping, as before, is written as a range
        assert_eq!(
            from_json(&json!({ "start": "2026-11-30", "end": "2026-12-02" }))
                .unwrap()
                .to_json(),
            json!("2026-11-30/2026-12-02")
        );
        assert_eq!(from_json(&json!("2026-11-30/soon")), None);
        assert_eq!(
            parse_text("2026-11-30T09:30:15").unwrap().to_json(),
            json!("2026-11-30T09:30")
        );
        assert_eq!(from_json(&json!("next week")), None);
    }

    #[test]
    fn a_range_whose_ends_are_the_same_is_written_as_one_day() {
        let same = from_json(&json!("2026-11-30/2026-11-30")).unwrap();
        assert_eq!(same.to_json(), json!("2026-11-30"));
        let moment = json!({ "start": "2026-11-30T09:30", "end": "2026-11-30T09:30" });
        assert_eq!(
            from_json(&moment).unwrap().to_json(),
            json!("2026-11-30T09:30")
        );
        // A day and a time on that day are different ends
        let day_and_time = json!({ "start": "2026-11-30", "end": "2026-11-30T18:00" });
        assert_eq!(
            from_json(&day_and_time).unwrap().to_json(),
            json!("2026-11-30T00:00/2026-11-30T18:00")
        );
    }

    #[test]
    fn a_date_handed_to_a_writer_is_written_in_the_stored_form() {
        assert_eq!(
            written(&json!({ "start": "2026-11-30", "end": null })),
            Some(json!("2026-11-30"))
        );
        assert_eq!(
            written(&json!({ "start": "2026-11-30" })),
            Some(json!("2026-11-30"))
        );
        // Either end with a time gives both one
        assert_eq!(
            written(&json!({ "start": "2026-11-30 09:30", "end": "2026-12-02" })),
            Some(json!("2026-11-30T09:30/2026-12-02T00:00"))
        );
        assert_eq!(
            written(&json!({ "start": "2026-11-30", "end": "2026-11-30" })),
            Some(json!("2026-11-30"))
        );
        // Anything else isn't a date handed to a writer, and stays as it is
        assert_eq!(written(&json!("2026-11-30")), None);
        assert_eq!(written(&json!({ "start": "soon" })), None);
        assert_eq!(
            written(&json!({ "start": "2026-11-30", "note": "x" })),
            None
        );
        assert_eq!(written(&json!({ "start": "2026-11-30", "end": 3 })), None);
    }
}
