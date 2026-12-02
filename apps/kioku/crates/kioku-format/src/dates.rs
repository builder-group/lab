//! A date property's value as a row stores it, by the format spec's section 7.2: a day `2026-11-30`, a day and time
//! `2026-11-30T09:30`, or a range `{ start, end }` of either. Every writer of a date value, an app's editor or an
//! importer, writes it through [`DateValue::to_json`], or [`written`] for a value handed to it, and every reader reads
//! it through [`from_json`].
//!
//! ```
//! use kioku_format::dates::{self, DateValue};
//! use serde_json::json;
//!
//! let range = dates::from_json(&json!({ "start": "2026-11-30", "end": "2026-12-02T18:00" })).unwrap();
//! assert!(range.has_time);
//! assert_eq!(range.to_json(), json!({ "start": "2026-11-30T00:00", "end": "2026-12-02T18:00" }));
//! assert_eq!(dates::parse_text("2026-11-30").unwrap().to_json(), json!("2026-11-30"));
//! assert_eq!(dates::written(&json!({ "start": "2026-11-30", "end": null })), Some(json!("2026-11-30")));
//! ```

use chrono::{NaiveDate, NaiveDateTime, NaiveTime};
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

    /// As a row stores it: `2026-11-30`, `2026-11-30T09:30` or a `{ start, end }` range, both ends with a time when
    /// either has one. A range whose ends are the same is that one day or moment.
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
                serde_json::json!({ "start": text(self.start), "end": text(end) })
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

/// A date property's value: a date, or a `{ start, end }` range
#[must_use]
pub fn from_json(value: &Value) -> Option<DateValue> {
    match value {
        Value::String(text) => parse_text(text),
        Value::Object(range) => {
            let start = parse_text(range.get("start")?.as_str()?)?;
            let end = range
                .get("end")
                .and_then(Value::as_str)
                .and_then(parse_text);
            Some(DateValue {
                end: end.map(|e| e.start),
                has_time: start.has_time || end.is_some_and(|e| e.has_time),
                ..start
            })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_stored_value_reads_back_as_written() {
        for value in [
            json!("2026-11-30"),
            json!("2026-11-30T09:30"),
            json!({ "start": "2026-11-30", "end": "2026-12-02" }),
        ] {
            assert_eq!(from_json(&value).unwrap().to_json(), value);
        }
        assert_eq!(
            parse_text("2026-11-30T09:30:15").unwrap().to_json(),
            json!("2026-11-30T09:30")
        );
        assert_eq!(from_json(&json!("next week")), None);
    }

    #[test]
    fn a_range_whose_ends_are_the_same_is_written_as_one_day() {
        let same = from_json(&json!({ "start": "2026-11-30", "end": "2026-11-30" })).unwrap();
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
            json!({ "start": "2026-11-30T00:00", "end": "2026-11-30T18:00" })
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
            Some(json!({ "start": "2026-11-30T09:30", "end": "2026-12-02T00:00" }))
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
